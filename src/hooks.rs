//! Cài và gỡ hook nhắc quota trong file cấu hình của agent.
//! File cấu hình là nguồn trạng thái duy nhất, không lưu bản riêng trong settings.json.
use serde::Serialize;
use serde_json::{json, ser::PrettyFormatter, Map, Value};
use std::{
    ffi::OsStr,
    fs,
    io::{self, Read, Write},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
};

/// Liên kết cứng tới binary, chỉ bản hiểu `--hook` mới cung cấp đường dẫn này.
pub const HELPER: &str = "/usr/lib/quota-pulse/agent-hook-v1";
const MARK: &str = "agent-hook-v1 --hook";
const NAMED_KEY: &str = "quota-pulse";
const MAX_CONFIG: u64 = 8 * 1024 * 1024;
const TRIES: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
}

impl Agent {
    pub const ALL: [Agent; 3] = [Agent::Claude, Agent::Codex, Agent::Antigravity];

    pub fn id(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Antigravity => "antigravity",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "Claude Code",
            Agent::Codex => "Codex",
            Agent::Antigravity => "Antigravity",
        }
    }

    pub fn parse(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|a| a.id() == id)
    }
}

#[derive(Clone, Debug)]
pub struct Paths {
    pub home: PathBuf,
    pub claude_dir: PathBuf,
    pub codex_dir: PathBuf,
    pub helper: PathBuf,
    pub backups: PathBuf,
}

impl Paths {
    pub fn new(home: &Path, claude_dir: Option<&OsStr>, codex_dir: Option<&OsStr>) -> Self {
        let pick = |value: Option<&OsStr>, fallback: &str| {
            value
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(fallback))
        };
        Self {
            home: home.into(),
            claude_dir: pick(claude_dir, ".claude"),
            codex_dir: pick(codex_dir, ".codex"),
            helper: HELPER.into(),
            backups: home.join(".local/share/quota-pulse/hook-backups"),
        }
    }

    pub fn real() -> Self {
        Self::new(
            &crate::home(),
            std::env::var_os("CLAUDE_CONFIG_DIR").as_deref(),
            std::env::var_os("CODEX_HOME").as_deref(),
        )
    }

    pub fn dir(&self, agent: Agent) -> PathBuf {
        match agent {
            Agent::Claude => self.claude_dir.clone(),
            Agent::Codex => self.codex_dir.clone(),
            Agent::Antigravity => self.home.join(".gemini/config"),
        }
    }

    pub fn file(&self, agent: Agent) -> PathBuf {
        self.dir(agent).join(match agent {
            Agent::Claude => "settings.json",
            Agent::Codex | Agent::Antigravity => "hooks.json",
        })
    }

    pub fn detected(&self) -> impl Iterator<Item = Agent> + '_ {
        Agent::ALL.into_iter().filter(|a| self.dir(*a).is_dir())
    }

    fn short(&self, path: &Path) -> String {
        match path.strip_prefix(&self.home) {
            Ok(rest) => format!("~/{}", rest.display()),
            Err(_) => path.display().to_string(),
        }
    }
}

/// Lệnh ghi vào cấu hình. Helper thiếu hoặc lỗi thì im lặng, luôn thoát 0.
/// `helper` là đường dẫn không chứa khoảng trắng hay dấu nháy.
pub fn command(helper: &str, agent: Agent) -> String {
    let id = agent.id();
    // Vẫn đọc hết stdin khi không chạy helper để agent không gặp lỗi ghi pipe.
    let body = match agent {
        Agent::Antigravity => format!(
            r#"if [ -x {helper} ] && o=$({helper} --hook {id}) && [ -n "$o" ]; then printf "%s\n" "$o"; else cat >/dev/null; printf "{{}}\n"; fi"#
        ),
        _ => format!(
            r#"if [ -x {helper} ]; then o=$({helper} --hook {id}) && [ -n "$o" ] && printf "%s\n" "$o"; else cat >/dev/null; fi"#
        ),
    };
    format!("/bin/sh -c 'exec 2>/dev/null; {body}; exit 0'")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reason {
    /// Không phải JSON hợp lệ hoặc sai kiểu ở chỗ cần sửa.
    Invalid,
    /// Không đọc, ghi hoặc sao lưu được.
    Write,
    /// Chương trình khác đổi file liên tục.
    Changed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Failure {
    pub agent: &'static str,
    pub name: &'static str,
    pub reason: Reason,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AgentState {
    pub id: &'static str,
    pub name: &'static str,
    pub path: String,
    pub installed: bool,
}

#[derive(Clone, Copy)]
enum Op<'a> {
    Install(&'a str),
    Remove,
}

fn is_ours(handler: &Value) -> bool {
    handler
        .get("command")
        .and_then(Value::as_str)
        .is_some_and(|c| c.contains(MARK))
}

fn handler(command: &str) -> Value {
    json!({"type":"command","command":command,"timeout":5})
}

fn refresh(handler: &mut Value, command: &str) {
    if let Some(entry) = handler.as_object_mut() {
        entry.insert("type".into(), json!("command"));
        entry.insert("command".into(), json!(command));
        entry.insert("timeout".into(), json!(5));
    }
}

fn object(value: &mut Value) -> Result<&mut Map<String, Value>, Reason> {
    value.as_object_mut().ok_or(Reason::Invalid)
}

/// Claude Code và Codex: `hooks.UserPromptSubmit[].hooks[]`.
/// `keep_positions` giữ nhóm rỗng khi phía sau còn nhóm khác, vì Codex tin hook theo chỉ số.
fn edit_grouped(doc: &mut Value, op: Op, keep_positions: bool) -> Result<(), Reason> {
    let root = object(doc)?;
    let hooks = match (root.get_mut("hooks"), op) {
        (Some(value), _) => object(value)?,
        (None, Op::Remove) => return Ok(()),
        (None, Op::Install(_)) => object(root.entry("hooks").or_insert_with(|| json!({})))?,
    };
    let list = match (hooks.get_mut("UserPromptSubmit"), op) {
        (Some(value), _) => value.as_array_mut().ok_or(Reason::Invalid)?,
        (None, Op::Remove) => return Ok(()),
        (None, Op::Install(_)) => hooks
            .entry("UserPromptSubmit")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or(Reason::Invalid)?,
    };
    // Cài: cập nhật tại chỗ mục đầu tiên, các mục trùng phía sau bị gỡ.
    let mut kept = false;
    let mut extra = Vec::new();
    for (g, group) in list.iter_mut().enumerate() {
        let Some(items) = group.get_mut("hooks").and_then(Value::as_array_mut) else {
            continue;
        };
        for (h, item) in items.iter_mut().enumerate() {
            if !is_ours(item) {
                continue;
            }
            match op {
                Op::Install(command) if !kept => {
                    refresh(item, command);
                    kept = true;
                }
                _ => extra.push((g, h)),
            }
        }
    }
    let removed = !extra.is_empty();
    for &(g, h) in extra.iter().rev() {
        let Some(items) = list[g].get_mut("hooks").and_then(Value::as_array_mut) else {
            continue;
        };
        items.remove(h);
        if items.is_empty() && !(keep_positions && g + 1 < list.len()) {
            list.remove(g);
        }
    }
    match op {
        Op::Install(command) if !kept => list.push(json!({"hooks":[handler(command)]})),
        Op::Remove if removed && list.is_empty() => {
            hooks.shift_remove("UserPromptSubmit");
            if hooks.is_empty() {
                root.shift_remove("hooks");
            }
        }
        _ => {}
    }
    Ok(())
}

/// Antigravity: `<tên>.PreInvocation[]`, khối của app tên `quota-pulse`.
fn edit_named(doc: &mut Value, op: Op) -> Result<(), Reason> {
    let root = object(doc)?;
    let mut kept = false;
    let mut emptied = Vec::new();
    for (name, entry) in root.iter_mut() {
        let Some(entry) = entry.as_object_mut() else {
            continue;
        };
        let Some(items) = entry.get_mut("PreInvocation").and_then(Value::as_array_mut) else {
            continue;
        };
        let before = items.len();
        let mut mine = false;
        items.retain_mut(|item| {
            if !is_ours(item) {
                return true;
            }
            match op {
                Op::Install(command) if !kept => {
                    refresh(item, command);
                    kept = true;
                    mine = true;
                    true
                }
                _ => false,
            }
        });
        let changed = items.len() != before;
        let empty = items.is_empty();
        if mine {
            // Người dùng tắt khối này trong Antigravity thì bật lại khi họ bật công tắc.
            if name == NAMED_KEY {
                entry.shift_remove("enabled");
            }
        } else if changed && empty {
            entry.shift_remove("PreInvocation");
            if entry.is_empty() || (name == NAMED_KEY && entry.keys().all(|k| k == "enabled")) {
                emptied.push(name.clone());
            }
        }
    }
    for name in emptied {
        root.shift_remove(&name);
    }
    if let Op::Install(command) = op {
        if !kept {
            let entry = object(root.entry(NAMED_KEY).or_insert_with(|| json!({})))?;
            entry.shift_remove("enabled");
            entry
                .entry("PreInvocation")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or(Reason::Invalid)?
                .push(handler(command));
        }
    }
    Ok(())
}

fn apply(agent: Agent, doc: &mut Value, op: Op) -> Result<(), Reason> {
    match agent {
        Agent::Claude => edit_grouped(doc, op, false),
        Agent::Codex => edit_grouped(doc, op, true),
        Agent::Antigravity => edit_named(doc, op),
    }
}

fn has_entry(agent: Agent, doc: &Value) -> bool {
    match agent {
        Agent::Claude | Agent::Codex => doc
            .pointer("/hooks/UserPromptSubmit")
            .and_then(Value::as_array)
            .is_some_and(|groups| {
                groups.iter().any(|g| {
                    g.get("hooks")
                        .and_then(Value::as_array)
                        .is_some_and(|items| items.iter().any(is_ours))
                })
            }),
        Agent::Antigravity => doc.as_object().is_some_and(|root| {
            root.values().any(|entry| {
                entry.get("enabled") != Some(&Value::Bool(false))
                    && entry
                        .get("PreInvocation")
                        .and_then(Value::as_array)
                        .is_some_and(|items| items.iter().any(is_ours))
            })
        }),
    }
}

/// Đọc file cấu hình. `Ok(None)` khi file chưa có.
fn load(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    if !file.metadata()?.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_CONFIG + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_CONFIG {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(Some(bytes))
}

pub fn installed(paths: &Paths, agent: Agent) -> bool {
    load(&paths.file(agent))
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .is_some_and(|doc| has_entry(agent, &doc))
}

/// Giữ kiểu thụt lề, khoảng trắng cuối file và kiểu xuống dòng của bản gốc.
fn render(doc: &Value, original: Option<&[u8]>) -> Result<Vec<u8>, Reason> {
    let text = original
        .and_then(|bytes| std::str::from_utf8(bytes).ok())
        .unwrap_or("");
    let body = text.trim();
    let mut out = Vec::new();
    if !body.contains('\n') && body.len() > 2 {
        serde_json::to_writer(&mut out, doc).map_err(|_| Reason::Write)?;
    } else {
        let indent = text
            .lines()
            .find_map(|line| {
                let rest = line.trim_start_matches([' ', '\t']);
                (rest.len() < line.len() && !rest.trim().is_empty())
                    .then(|| &line[..line.len() - rest.len()])
            })
            .unwrap_or("  ");
        let formatter = PrettyFormatter::with_indent(indent.as_bytes());
        let mut serializer = serde_json::Serializer::with_formatter(&mut out, formatter);
        doc.serialize(&mut serializer).map_err(|_| Reason::Write)?;
    }
    if text.contains("\r\n") {
        out = String::from_utf8(out)
            .map_err(|_| Reason::Write)?
            .replace('\n', "\r\n")
            .into_bytes();
    }
    let tail = if original.is_some() {
        &text[text.trim_end().len()..]
    } else {
        "\n"
    };
    out.extend_from_slice(tail.as_bytes());
    Ok(out)
}

fn write_temp(dir: &Path, bytes: &[u8], mode: u32) -> io::Result<tempfile::NamedTempFile> {
    let mut file = tempfile::Builder::new()
        .prefix(".quota-pulse-")
        .tempfile_in(dir)?;
    file.write_all(bytes)?;
    file.as_file()
        .set_permissions(fs::Permissions::from_mode(mode))?;
    file.as_file().sync_all()?;
    Ok(file)
}

fn backup(paths: &Paths, agent: Agent, bytes: &[u8]) -> io::Result<()> {
    let dir = &paths.backups;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)?;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    let name = paths.file(agent);
    let name = name.file_name().and_then(OsStr::to_str).unwrap_or("config");
    write_temp(dir, bytes, 0o600)?
        .persist(dir.join(format!("{}-{name}", agent.id())))
        .map_err(|e| e.error)?;
    Ok(())
}

/// Đường dẫn thật để ghi: theo symlink, không thay symlink bằng file thường.
fn resolve(path: &Path) -> Result<(PathBuf, bool), Reason> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => fs::canonicalize(path)
            .map(|target| (target, true))
            .map_err(|_| Reason::Write),
        Ok(_) => Ok((path.into(), false)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok((path.into(), false)),
        Err(_) => Err(Reason::Write),
    }
}

fn edit(paths: &Paths, agent: Agent, op: Op, before_commit: &mut dyn FnMut()) -> Result<(), Reason> {
    for _ in 0..TRIES {
        let (target, linked) = resolve(&paths.file(agent))?;
        let original = load(&target).map_err(|_| Reason::Write)?;
        if matches!(op, Op::Remove) {
            // Không có lệnh của app thì không đụng tới file, kể cả khi file đó đang hỏng.
            let ours = original
                .as_deref()
                .is_some_and(|b| b.windows(MARK.len()).any(|w| w == MARK.as_bytes()));
            if !ours {
                return Ok(());
            }
        }
        let before: Value = match original.as_deref() {
            Some(bytes) => serde_json::from_slice(bytes).map_err(|_| Reason::Invalid)?,
            None => json!({}),
        };
        let mut doc = before.clone();
        apply(agent, &mut doc, op)?;
        if doc == before {
            return Ok(());
        }
        let mode = match original {
            Some(_) => {
                fs::metadata(&target)
                    .map_err(|_| Reason::Write)?
                    .permissions()
                    .mode()
                    & 0o7777
            }
            None => 0o600,
        };
        if let Some(bytes) = original.as_deref() {
            backup(paths, agent, bytes).map_err(|_| Reason::Write)?;
        }
        let dir = target.parent().ok_or(Reason::Write)?;
        // File chỉ còn `{}` sau khi gỡ nghĩa là nội dung chỉ có mục của app.
        let delete =
            matches!(op, Op::Remove) && !linked && doc.as_object().is_some_and(Map::is_empty);
        let temp = if delete {
            None
        } else {
            let bytes = render(&doc, original.as_deref())?;
            Some(write_temp(dir, &bytes, mode).map_err(|_| Reason::Write)?)
        };
        before_commit();
        if load(&target).map_err(|_| Reason::Write)? != original {
            continue;
        }
        match temp {
            None => fs::remove_file(&target).map_err(|_| Reason::Write)?,
            Some(temp) if original.is_none() => {
                if let Err(e) = temp.persist_noclobber(&target) {
                    if e.error.kind() == io::ErrorKind::AlreadyExists {
                        continue;
                    }
                    return Err(Reason::Write);
                }
            }
            Some(temp) => {
                temp.persist(&target).map_err(|_| Reason::Write)?;
            }
        }
        let _ = fs::File::open(dir).and_then(|d| d.sync_all());
        return Ok(());
    }
    Err(Reason::Changed)
}

fn each(paths: &Paths, agents: impl Iterator<Item = Agent>, op: Option<&str>) -> Vec<Failure> {
    agents
        .filter_map(|agent| {
            let op = match op {
                Some(helper) => {
                    let command = command(helper, agent);
                    edit(paths, agent, Op::Install(&command), &mut || {})
                }
                None => edit(paths, agent, Op::Remove, &mut || {}),
            };
            op.err().map(|reason| Failure {
                agent: agent.id(),
                name: agent.name(),
                reason,
            })
        })
        .collect()
}

/// Thêm hook cho các agent được chọn và đang có thư mục cấu hình. Lỗi một bên không dừng bên khác.
pub fn install(paths: &Paths, agents: &[Agent]) -> Vec<Failure> {
    let chosen = paths.detected().filter(|a| agents.contains(a));
    each(paths, chosen, Some(&paths.helper.to_string_lossy()))
}

/// Gỡ hook khỏi mọi agent.
pub fn remove(paths: &Paths) -> Vec<Failure> {
    each(paths, Agent::ALL.into_iter(), None)
}

pub fn agents(paths: &Paths) -> Vec<AgentState> {
    paths
        .detected()
        .map(|agent| AgentState {
            id: agent.id(),
            name: agent.name(),
            path: paths.short(&paths.file(agent)),
            installed: installed(paths, agent),
        })
        .collect()
}

#[cfg(test)]
mod tests;
