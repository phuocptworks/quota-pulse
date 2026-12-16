//! Trích dữ kiện cục bộ theo yêu cầu. Không lưu nội dung vào snapshot định kỳ.
use crate::{AppSettings, Snapshot};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

#[derive(Default, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Brief {
    request: String,
    response: String,
    progress: String,
    previous: bool,
    decision: String,
    blocker: String,
    next: String,
    files: Vec<String>,
    checks: Vec<String>,
    updated_at: String,
}

fn roots(home: &Path, provider: &str) -> Vec<PathBuf> {
    match provider {
        "codex" => vec![std::env::var_os("CODEX_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".codex"))
            .join("sessions")],
        "claude" => vec![std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".claude"))
            .join("projects")],
        "antigravity" => crate::activity::antigravity_roots(home),
        _ => vec![],
    }
}

fn codex_id(path: &Path) -> Option<String> {
    use std::io::{BufRead, BufReader};
    let file = fs::File::open(path).ok()?;
    let mut line = Vec::new();
    BufReader::new(file.take(512 * 1024))
        .read_until(b'\n', &mut line)
        .ok()?;
    let v: Value = serde_json::from_slice(&line).ok()?;
    if v["type"] != "session_meta" {
        return None;
    }
    Some(v["payload"]["id"].as_str()?.to_owned())
}

fn locate(roots: &[PathBuf], provider: &str, sid: &str) -> Option<PathBuf> {
    if sid.len() != 36
        || !sid.bytes().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
    {
        return None;
    }
    let mut found = None;
    for root in roots {
        if !root.is_dir() {
            continue;
        }
        let name = format!("{sid}.jsonl");
        let mut files = walkdir::WalkDir::new(root)
            .follow_root_links(false)
            .max_depth(8)
            .into_iter();
        for entry in files.by_ref().take(20000).flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let p = entry.path();
            let leaf = entry.file_name().to_str().unwrap_or("");
            let valid = match provider {
                "antigravity" => {
                    p == root
                        .join(sid)
                        .join(".system_generated/logs/transcript.jsonl")
                }
                "codex" => {
                    (leaf == name || (leaf.starts_with("rollout-") && leaf.ends_with(".jsonl")))
                        && entry
                            .metadata()
                            .ok()?
                            .modified()
                            .ok()?
                            .elapsed()
                            .ok()?
                            .as_secs()
                            <= 21600
                        && codex_id(p).as_deref() == Some(sid)
                }
                "claude" => leaf == name && !p.components().any(|c| c.as_os_str() == "subagents"),
                _ => false,
            };
            if valid && found.replace(p.to_owned()).is_some() {
                return None;
            }
        }
        if files.next().is_some() {
            return None;
        }
    }
    found
}

fn excerpt(raw: &str, limit: usize) -> String {
    let raw = raw
        .split_once("<USER_REQUEST>")
        .map(|(_, x)| x.split("</USER_REQUEST>").next().unwrap_or(""))
        .unwrap_or(raw)
        .trim();
    if raw.starts_with(['<', '{', '['])
        || raw.starts_with("# AGENTS.md")
        || raw.contains("PRIVATE KEY")
    {
        return String::new();
    }
    let mut text = String::new();
    for line in raw.lines().take(40) {
        let line = line.trim();
        if line.starts_with("```") || line.starts_with("~~~") {
            break;
        }
        if line.is_empty() || line.starts_with('<') {
            continue;
        }
        let lower = line.to_lowercase();
        if [
            "password",
            "secret",
            "token=",
            "api_key",
            "bearer ",
            "authorization:",
            "sk-",
            "github_pat_",
            "ghp_",
            "cookie:",
            "ctx_resume",
            "@",
            "/home/",
        ]
        .iter()
        .any(|k| lower.contains(k))
        {
            continue;
        }
        if !text.is_empty() {
            text.push('\n')
        }
        text.extend(line.chars().take(limit + 1));
        if text.chars().count() > limit {
            return text.chars().take(limit).chain(['…']).collect();
        }
    }
    text
}

impl Brief {
    fn signals(&mut self, msg: &str) {
        for line in msg.lines() {
            let line = line.trim_start_matches(['-', '*', ' ', '#']).trim();
            let lower = line.to_lowercase();
            let field = if ["decision:", "decided ", "quyết định", "đã chốt", "chốt "]
                .iter()
                .any(|p| lower.starts_with(p))
            {
                &mut self.decision
            } else if [
                "blocked ",
                "blocker:",
                "risk:",
                "vướng ",
                "rủi ro",
                "chưa thể",
                "đang chờ",
            ]
            .iter()
            .any(|p| lower.starts_with(p))
            {
                &mut self.blocker
            } else if ["next:", "next step", "bước tiếp", "việc tiếp", "tiếp theo"]
                .iter()
                .any(|p| lower.starts_with(p))
            {
                &mut self.next
            } else {
                continue;
            };
            *field = line.chars().take(220).collect();
        }
    }
    fn user(&mut self, s: &str) {
        self.progress.clear();
        let msg = excerpt(s, 550);
        if !msg.is_empty() {
            self.next.clear();
            self.signals(&msg);
            self.request = msg;
            self.previous = !self.response.is_empty();
        }
    }
    fn answer(&mut self, s: &str) {
        self.progress.clear();
        let msg = excerpt(s, 950);
        if !msg.is_empty() {
            self.signals(&msg);
            self.response = msg;
            self.previous = false;
        }
    }
    fn file(&mut self, path: &str) {
        if let Some(name) = Path::new(path).file_name().and_then(|s| s.to_str()) {
            if name.len() <= 90
                && !name.starts_with('.')
                && name
                    .chars()
                    .all(|c| c.is_alphanumeric() || "._-".contains(c))
                && !self.files.iter().any(|x| x == name)
            {
                self.files.push(name.to_owned());
                if self.files.len() > 5 {
                    self.files.remove(0);
                }
            }
        }
    }
    fn event(&mut self, provider: &str, v: &Value) {
        let typ = v["type"].as_str().unwrap_or("");
        let p = &v["payload"];
        let string = |v: &Value| v.as_str().unwrap_or("").to_owned();
        match (provider, typ) {
            ("codex", "event_msg") => match p["type"].as_str().unwrap_or("") {
                "user_message" => self.user(&string(&p["message"])),
                "task_complete" => self.answer(&string(&p["last_agent_message"])),
                "patch_apply_end" if p["success"] == true => {
                    if let Some(paths) = p["changes"].as_object() {
                        for path in paths.keys() {
                            self.file(path)
                        }
                    }
                }
                "exec_command_end" => {
                    if let (Some(cmd), Some(code)) =
                        (p["command"].as_array(), p["exit_code"].as_i64())
                    {
                        let words = cmd.iter().filter_map(Value::as_str).collect::<Vec<_>>();
                        let label = match words.as_slice() {
                            ["cargo", "test", ..] => "cargo test",
                            ["cargo", "build", ..] => "cargo build",
                            ["npm", "test", ..] => "npm test",
                            ["pytest", ..] => "pytest",
                            ["node", "--test", ..] => "node --test",
                            _ => return,
                        };
                        self.checks.push(format!("{label} · exit {code}"));
                        if self.checks.len() > 3 {
                            self.checks.remove(0);
                        }
                    }
                }
                _ => (),
            },
            ("codex", "response_item")
                if p["type"] == "message"
                    && p["role"] == "assistant"
                    && p["phase"] == "commentary" =>
            {
                // Chỉ dùng cập nhật công khai, tách khỏi kết quả cuối.
                if let Some(parts) = p["content"].as_array() {
                    for block in parts {
                        if block["type"] == "output_text" {
                            self.progress = excerpt(&string(&block["text"]), 450);
                        }
                    }
                }
            }
            ("codex", "response_item")
                if p["type"] == "message"
                    && (p["role"] == "user" || p["phase"] == "final_answer") =>
            {
                if let Some(parts) = p["content"].as_array() {
                    for block in parts {
                        if p["role"] == "user" && block["type"] == "input_text" {
                            self.user(&string(&block["text"]))
                        } else if p["role"] == "assistant" && block["type"] == "output_text" {
                            self.answer(&string(&block["text"]))
                        }
                    }
                }
            }
            ("claude", "user" | "assistant")
                if v["isMeta"] != true
                    && v["isSidechain"] != true
                    && v["isApiErrorMessage"] != true =>
            {
                let content = &v["message"]["content"];
                if typ == "user" && content.is_string() {
                    self.user(&string(content))
                }
                if let Some(blocks) = content.as_array() {
                    for b in blocks {
                        if b["type"] == "text" {
                            if typ == "user" {
                                self.user(&string(&b["text"]))
                            } else if v["message"]["stop_reason"] != "tool_use" {
                                self.answer(&string(&b["text"]))
                            }
                        } else if b["type"] == "tool_use"
                            && matches!(b["name"].as_str(), Some("Edit" | "Read" | "Write"))
                        {
                            self.file(&string(&b["input"]["file_path"]))
                        }
                    }
                }
            }
            ("antigravity", "USER_INPUT") => self.user(&string(&v["content"])),
            ("antigravity", "PLANNER_RESPONSE")
                if v["status"] == "DONE"
                    && v["tool_calls"].as_array().is_none_or(Vec::is_empty) =>
            {
                self.answer(&string(&v["content"]))
            }
            _ => (),
        }
    }
}

fn read(path: &Path, provider: &str, sid: &str, now: DateTime<Utc>) -> Option<Brief> {
    let mut f = fs::File::open(path).ok()?;
    let meta = f.metadata().ok()?;
    let stamp: DateTime<Utc> = meta.modified().ok()?.into();
    if !(0..=21600).contains(&(now - stamp).num_seconds()) {
        return None;
    }
    let mut result = Brief {
        updated_at: stamp.to_rfc3339(),
        ..Default::default()
    };
    let start = meta.len().saturating_sub(2 * 1024 * 1024);
    f.seek(SeekFrom::Start(start)).ok()?;
    let mut buf = Vec::new();
    Read::by_ref(&mut f)
        .take(meta.len() - start)
        .read_to_end(&mut buf)
        .ok()?;
    for line in buf.split(|x| *x == b'\n').skip(usize::from(start > 0)) {
        if line.len() > 512 * 1024 {
            continue;
        }
        let Ok(v) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if provider == "claude" && v["sessionId"].as_str() != Some(sid) {
            continue;
        }
        if provider == "codex" && v["type"] == "session_meta" && v["payload"]["id"] != sid {
            return None;
        }
        result.event(provider, &v)
    }
    if result.request.is_empty()
        && result.response.is_empty()
        && result.progress.is_empty()
        && result.files.is_empty()
        && result.checks.is_empty()
    {
        return None;
    }
    Some(result)
}

fn eligible<'a>(
    id: &str,
    snap: &'a Snapshot,
    prefs: &AppSettings,
    now: DateTime<Utc>,
) -> Option<&'a str> {
    let age = now.timestamp()
        - DateTime::parse_from_rfc3339(&snap.updated_at)
            .ok()?
            .timestamp();
    if prefs.privacy_mode
        || !prefs.show_prompt_preview
        || snap.schema_version != 1
        || !(0..=crate::max_snapshot_age_secs(prefs.refresh_interval_sec)).contains(&age)
    {
        return None;
    }
    let mut sessions = snap.recent_sessions.iter().filter(|s| s.id == id);
    let s = sessions.next()?;
    if sessions.next().is_some()
        || !prefs.enabled_providers.contains(&s.provider)
        || id.split_once(':')?.0 != s.provider
    {
        return None;
    }
    Some(&s.provider)
}

pub fn draft(id: &str) -> Option<Brief> {
    draft_visible(id, false)
}
pub fn draft_visible(id: &str, reveal: bool) -> Option<Brief> {
    let mut settings = crate::read_settings();
    if reveal {
        settings.privacy_mode = false;
    }
    let snap = crate::read_snapshot()?;
    let now = Utc::now();
    let provider = eligible(id, &snap, &settings, now)?;
    let sid = id.split_once(':')?.1;
    let path = locate(&roots(&crate::home(), provider), provider, sid)?;
    read(&path, provider, sid, now)
}

pub fn save(body: &str) -> Option<String> {
    save_visible(body, false)
}
pub fn save_visible(body: &str, reveal: bool) -> Option<String> {
    if (!reveal && crate::read_settings().privacy_mode)
        || body.trim().is_empty()
        || body.len() > 65536
    {
        return None;
    }
    let dir = crate::home().join(".local/share/quota-pulse/handoffs");
    fs::create_dir_all(&dir).ok()?;
    let mut f = tempfile::Builder::new()
        .prefix("brief-")
        .suffix(".md")
        .tempfile_in(&dir)
        .ok()?;
    f.write_all(body.as_bytes()).ok()?;
    f.flush().ok()?;
    let (_, path) = f.keep().ok()?;
    Some(path.file_name()?.to_str()?.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn public_progress_is_provisional() {
        let mut b = Brief::default();
        let update = |role: &str, phase: &str, kind: &str| {
            json!({
                "type":"response_item", "payload":{"type":"message","role":role,"phase":phase,
                "content":[{"type":kind,"text":"Đang kiểm tra"}]}
            })
        };
        for item in [
            update("developer", "commentary", "output_text"),
            update("assistant", "analysis", "output_text"),
            update("assistant", "commentary", "input_text"),
        ] {
            b.event("codex", &item);
        }
        assert!(b.progress.is_empty());
        let item = update("assistant", "commentary", "output_text");
        b.event("codex", &item);
        assert_eq!(b.progress, "Đang kiểm tra");
        assert!(b.response.is_empty());
        b.user("Việc mới");
        assert!(b.progress.is_empty());
        b.event("codex", &item);
        b.answer("Đã xong");
        assert!(b.progress.is_empty());
    }

    #[test]
    fn only_visible_events() {
        let mut b = Brief::default();
        b.event(
            "codex",
            &json!({"type":"event_msg","payload":{"type":"user_message","message":"Rà đơn hàng"}}),
        );
        b.event("codex",&json!({"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Quyết định giữ đơn cũ\nBước tiếp theo kiểm tra số lượng"}}));
        b.event("codex",&json!({"type":"event_msg","payload":{"type":"exec_command_end","command":["cargo","test"],"exit_code":1,"output":"PRIVATE"}}));
        b.event(
            "codex",
            &json!({"type":"response_item","payload":{"type":"reasoning","text":"PRIVATE"}}),
        );
        assert!(b.decision.contains("giữ đơn") && b.next.contains("số lượng") && !b.previous);
        b.event(
            "codex",
            &json!({"type":"event_msg","payload":{"type":"user_message","message":"Rà thêm giá"}}),
        );
        assert!(b.previous && b.next.is_empty() && b.checks == ["cargo test · exit 1"]);
        assert!(!format!("{b:?}").contains("PRIVATE"));
        b.event("claude",&json!({"type":"assistant","message":{"content":[{"type":"thinking","text":"PRIVATE"},{"type":"text","text":"Đã rà giá"},{"type":"tool_use","name":"Read","input":{"file_path":"/PRIVATE/price.csv"}}]}}));
        assert_eq!(b.response, "Đã rà giá");
        assert_eq!(b.files, ["price.csv"]);
        b.event(
            "antigravity",
            &json!({"type":"USER_INPUT","content":"<USER_REQUEST>Đối chiếu</USER_REQUEST>PRIVATE"}),
        );
        assert_eq!(b.request, "Đối chiếu");
        assert!(!format!("{b:?}").contains("PRIVATE"));
    }

    #[test]
    fn fork_uses_metadata() {
        let tmp = tempfile::tempdir().unwrap();
        let id = "9184a355-17cf-41e2-91d2-646636c2dab6";
        let roots = [tmp.path().to_owned()];
        let file = tmp.path().join("rollout-fork.jsonl");
        fs::write(
            &file,
            json!({"type":"session_meta","payload":{"id":id}}).to_string(),
        )
        .unwrap();
        assert_eq!(locate(&roots, "codex", id), Some(file.clone()));
        fs::copy(&file, tmp.path().join("rollout-duplicate.jsonl")).unwrap();
        assert!(locate(&roots, "codex", id).is_none());
    }

    #[test]
    fn exact_source() {
        let tmp = tempfile::tempdir().unwrap();
        let id = "9184a355-17cf-41e2-91d2-646636c2dab6";
        let roots = [tmp.path().to_owned()];
        let file = tmp.path().join(format!("{id}.jsonl"));
        fs::write(
            &file,
            r#"{"type":"user","sessionId":"other","message":{"content":"PRIVATE"}}"#,
        )
        .unwrap();
        assert_eq!(locate(&roots, "claude", id), Some(file.clone()));
        assert!(read(&file, "claude", id, Utc::now()).is_none());
        fs::create_dir(tmp.path().join("other")).unwrap();
        fs::copy(
            &file,
            tmp.path().join("other").join(file.file_name().unwrap()),
        )
        .unwrap();
        assert!(locate(&roots, "claude", id).is_none());
        assert!(locate(&roots, "claude", "../").is_none());
        assert!(excerpt("bearer PRIVATE\npassword = PRIVATE", 20).is_empty());
    }

    #[test]
    #[ignore = "Chỉ chạy trên máy cá nhân, chỉ in số lượng"]
    fn local_counts() {
        let s = crate::read_snapshot().unwrap();
        let mut success = 0;
        for item in &s.recent_sessions {
            if let Some(b) = draft(&item.id) {
                eprintln!(
                    "{} request={} response={} files={} checks={}",
                    item.provider,
                    !b.request.is_empty(),
                    !b.response.is_empty(),
                    b.files.len(),
                    b.checks.len()
                );
                success += 1;
            }
        }
        eprintln!("matched={}/{}", success, s.recent_sessions.len());
        assert!(success > 0);
    }
}
