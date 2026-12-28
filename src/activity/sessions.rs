use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::UNIX_EPOCH,
};

const MAX_RECENT_SESSIONS: usize = 10;
const MAX_CANDIDATES_PER_PROVIDER: usize = 20;
const RECENT_WINDOW_SECS: u64 = 6 * 3600;
const BUSY_WINDOW_SECS: u64 = 30;
const COLD_RISK_SECS: u64 = 300;
const TAIL_BYTES: u64 = 131_072;
const HEAD_BYTES: usize = 8192;
const MAX_PREVIEW_CHARS: usize = 72;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct RecentSession {
    pub id: String,
    pub provider: String,
    pub title: String,
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<i64>,
    pub status: String,
    pub step: String,
    pub idle_seconds: u64,
    pub updated_at: String,
    pub cache_hit_percent: Option<f64>,
    pub tokens_per_turn: Option<u64>,
    pub tokens_per_hour: Option<f64>,
    pub context_percent: Option<f64>,
    pub cold_risk: bool,
    pub subagent_count: usize,
    pub prompt_preview: Option<String>,
    pub host: Option<String>,
}

#[derive(Clone, Debug)]
struct ParsedSession {
    session_id: String,
    parent_id: Option<String>,
    is_subagent: bool,
    title: Option<String>,
    project: Option<String>,
    model: Option<String>,
    prompt: Option<String>,
    completed_at: Option<i64>,
    last_event_at: Option<DateTime<Utc>>,
    usage: Vec<super::Event>,
    host: Option<String>,
}

#[derive(Clone)]
struct CachedEntry {
    len: u64,
    mtime_ms: u128,
    parsed: ParsedSession,
}

#[derive(Default)]
struct ThreadIndexCache {
    len: u64,
    mtime_ms: u128,
    names: HashMap<String, String>,
}

static PARSE_CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedEntry>>> = OnceLock::new();
static CODEX_INDEX_CACHE: OnceLock<Mutex<ThreadIndexCache>> = OnceLock::new();

fn mtime_ms(meta: &fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn codex_thread_names(home: &Path) -> HashMap<String, String> {
    let base = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"));
    let index_path = base.join("session_index.jsonl");
    let Ok(meta) = fs::metadata(&index_path) else {
        return HashMap::new();
    };
    let len = meta.len();
    let mt = mtime_ms(&meta);

    let cache = CODEX_INDEX_CACHE.get_or_init(|| Mutex::new(ThreadIndexCache::default()));
    if let Ok(guard) = cache.lock() {
        if guard.len == len && guard.mtime_ms == mt && !guard.names.is_empty() {
            return guard.names.clone();
        }
    }

    let mut names = HashMap::new();
    if let Ok(content) = fs::read_to_string(&index_path) {
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
                if let (Some(id), Some(name)) = (
                    v.get("id").and_then(|x| x.as_str()),
                    v.get("thread_name").and_then(|x| x.as_str()),
                ) {
                    let clean = clean_one_line(name, 64);
                    if !id.is_empty() && !clean.is_empty() {
                        names.insert(id.to_owned(), clean);
                    }
                }
            }
        }
    }
    if let Ok(mut guard) = cache.lock() {
        guard.len = len;
        guard.mtime_ms = mt;
        guard.names = names.clone();
    }
    names
}

fn clean_one_line(raw: &str, max_chars: usize) -> String {
    let mut s = raw.trim();
    // Strip common XML wrapper tags like <USER_REQUEST>...</USER_REQUEST>
    if let Some(idx) = s.find("<USER_REQUEST>") {
        let after = &s[idx + "<USER_REQUEST>".len()..];
        s = after.split("</USER_REQUEST>").next().unwrap_or(after).trim();
    }
    let mut out = String::new();
    let mut prev_ws = false;
    let mut in_tag = false;
    for ch in s.chars() {
        if ch == '<' {
            in_tag = true;
            continue;
        }
        if in_tag {
            if ch == '>' {
                in_tag = false;
            }
            continue;
        }
        if ch.is_control() || ch.is_whitespace() {
            if !prev_ws && !out.is_empty() {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(ch);
            prev_ws = false;
        }
        if out.chars().count() >= max_chars {
            break;
        }
    }
    let trimmed = out.trim().to_owned();
    if trimmed.chars().count() >= max_chars && s.chars().count() > max_chars {
        let cut: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        format!("{}…", cut.trim_end())
    } else {
        trimmed
    }
}

fn basename_of(path_str: &str) -> Option<String> {
    let p = Path::new(path_str.trim());
    let name = p.file_name()?.to_str()?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

fn extract_claude_user_text(msg: &serde_json::Value) -> Option<String> {
    let content = msg.get("content")?;
    if let Some(s) = content.as_str() {
        let cleaned = clean_one_line(s, MAX_PREVIEW_CHARS);
        return (!cleaned.is_empty()).then_some(cleaned);
    }
    if let Some(arr) = content.as_array() {
        for item in arr {
            if item.get("type").and_then(|t| t.as_str()) == Some("text") {
                if let Some(text) = item.get("text").and_then(|t| t.as_str()) {
                    let cleaned = clean_one_line(text, MAX_PREVIEW_CHARS);
                    if !cleaned.is_empty() {
                        return Some(cleaned);
                    }
                }
            }
        }
    }
    None
}

fn extract_codex_user_text(payload: &serde_json::Value) -> Option<String> {
    if let Some(msg) = payload.get("message").and_then(|m| m.as_str()) {
        let cleaned = clean_one_line(msg, MAX_PREVIEW_CHARS);
        if !cleaned.is_empty() {
            return Some(cleaned);
        }
    }
    if let Some(arr) = payload.get("content").and_then(|c| c.as_array()) {
        for item in arr {
            if let Some(text) = item.get("text").and_then(|t| t.as_str()) {
                let cleaned = clean_one_line(text, MAX_PREVIEW_CHARS);
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
    }
    None
}

fn parse_ts(v: &serde_json::Value) -> Option<DateTime<Utc>> {
    let raw = v
        .get("timestamp")
        .or_else(|| v.get("created_at"))
        .and_then(|x| x.as_str())?;
    DateTime::parse_from_rfc3339(raw)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

fn read_head_and_tail(path: &Path) -> Option<(Vec<u8>, Vec<u8>)> {
    let mut f = fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    if len == 0 {
        return None;
    }
    let mut head = Vec::new();
    // session_meta của Codex có thể chứa hướng dẫn dài hơn 8 KiB.
    let head_len = (len as usize).min(HEAD_BYTES);
    head.resize(head_len, 0);
    f.read_exact(&mut head).ok()?;
    if len > HEAD_BYTES as u64 && !head.contains(&b'\n') {
        use std::io::{BufRead, BufReader};
        let rest = (&mut f).take(TAIL_BYTES - HEAD_BYTES as u64);
        BufReader::new(rest).read_until(b'\n', &mut head).ok()?;
    }

    if len <= TAIL_BYTES {
        let mut tail = Vec::new();
        f.seek(SeekFrom::Start(0)).ok()?;
        f.read_to_end(&mut tail).ok()?;
        return Some((head, tail));
    }

    f.seek(SeekFrom::Start(len - TAIL_BYTES)).ok()?;
    let mut tail = Vec::new();
    f.take(TAIL_BYTES).read_to_end(&mut tail).ok()?;
    Some((head, tail))
}

fn turn_finished(provider: &str, v: &serde_json::Value) -> bool {
    match provider {
        "codex" => v["type"] == "event_msg" && v["payload"]["type"] == "task_complete",
        "claude" => {
            v["type"] == "assistant"
                && v["message"]["stop_reason"] == "end_turn"
                && v["isApiErrorMessage"] != true
        }
        "antigravity" => {
            v["type"] == "PLANNER_RESPONSE"
                && v["status"] == "DONE"
                && v["tool_calls"].as_array().is_none_or(Vec::is_empty)
                && v["content"].as_str().is_some_and(|s| !s.trim().is_empty())
        }
        _ => false,
    }
}

fn parse_session_file(provider: &str, path: &Path) -> Option<ParsedSession> {
    let (head, tail) = read_head_and_tail(path)?;
    let fallback_id = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("session")
        .to_owned();

    let mut session_id = fallback_id.clone();
    let mut parent_id: Option<String> = None;
    let mut is_subagent = path
        .components()
        .any(|c| c.as_os_str().to_str() == Some("subagents"));
    let mut title: Option<String> = None;
    let mut project: Option<String> = None;
    let mut model: Option<String> = None;
    let mut prompt: Option<String> = None;
    let mut completed_at = None;
    let mut last_event_at: Option<DateTime<Utc>> = None;
    let mut usage = Vec::new();
    let mut host: Option<String> = None;

    if provider == "antigravity" {
        // Conversation folder is 3 levels above .system_generated/logs/transcript.jsonl
        if let Some(conv) = path
            .parent()
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
        {
            session_id = conv.to_owned();
        }
        if path.to_string_lossy().contains("orca/agy-sessions") {
            host = Some("Orca".to_owned());
        }
    }

    // Parse head for session_meta (Codex) or early cwd
    for line in head.split(|b| *b == b'\n').take(16) {
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(line) else {
            continue;
        };
        if provider == "codex" && v.get("type").and_then(|t| t.as_str()) == Some("session_meta") {
            let payload = &v["payload"];
            if let Some(id) = payload.get("id").and_then(|x| x.as_str()) {
                session_id = id.to_owned();
            }
            if let Some(cwd) = payload.get("cwd").and_then(|x| x.as_str()) {
                project = basename_of(cwd);
            }
            if let Some(pid) = payload
                .pointer("/source/subagent/thread_spawn/parent_thread_id")
                .or_else(|| payload.get("parent_thread_id"))
                .and_then(|x| x.as_str())
            {
                parent_id = Some(pid.to_owned());
                is_subagent = true;
            }
        } else if provider == "claude" {
            if let Some(sid) = v.get("sessionId").and_then(|x| x.as_str()) {
                session_id = sid.to_owned();
            }
            if let Some(cwd) = v.get("cwd").and_then(|x| x.as_str()) {
                project = basename_of(cwd);
            }
            if v.get("isSidechain").and_then(|x| x.as_bool()) == Some(true) {
                is_subagent = true;
            }
        }
    }

    // Parse tail forward so latest values win
    for line in tail.split(|b| *b == b'\n') {
        if line.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(line) else {
            continue;
        };
        // Chỉ báo lượt trả lời đã kết thúc. Tiến trình có thể vẫn đang chạy.
        if turn_finished(provider, &v) {
            completed_at = parse_ts(&v).map(|t| t.timestamp_millis());
        }
        if let Some(ts) = parse_ts(&v) {
            if last_event_at.is_none_or(|prev| ts > prev) {
                last_event_at = Some(ts);
            }
        }

        if let Some(e) = super::event(provider, &v) {
            usage.push(e);
        }
        match provider {
            "codex" => {
                let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
                let payload = &v["payload"];
                match kind {
                    "turn_context" => {
                        if let Some(m) = payload.get("model").and_then(|x| x.as_str()) {
                            model = Some(m.to_owned());
                        }
                        if let Some(cwd) = payload.get("cwd").and_then(|x| x.as_str()) {
                            project = basename_of(cwd).or(project);
                        }
                    }
                    "event_msg" => {
                        let sub = payload.get("type").and_then(|t| t.as_str()).unwrap_or("");
                        if sub == "user_message" {
                            if let Some(p) = extract_codex_user_text(payload) {
                                prompt = Some(p);
                            }
                        }
                    }
                    "response_item" => {
                        if payload.get("type").and_then(|t| t.as_str()) == Some("message")
                            && payload.get("role").and_then(|r| r.as_str()) == Some("user")
                        {
                            if let Some(p) = extract_codex_user_text(payload) {
                                prompt = Some(p);
                            }
                        }
                    }
                    _ => {}
                }
            }
            "claude" => {
                let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if let Some(sid) = v.get("sessionId").and_then(|x| x.as_str()) {
                    session_id = sid.to_owned();
                }
                if let Some(cwd) = v.get("cwd").and_then(|x| x.as_str()) {
                    project = basename_of(cwd).or(project);
                }
                if v.get("isSidechain").and_then(|x| x.as_bool()) == Some(true) {
                    is_subagent = true;
                }
                match kind {
                    "ai-title" => {
                        if let Some(t) = v.get("aiTitle").and_then(|x| x.as_str()) {
                            let clean = clean_one_line(t, 64);
                            if !clean.is_empty() {
                                title = Some(clean);
                            }
                        }
                    }
                    "last-prompt" => {
                        if let Some(p) = v.get("lastPrompt").and_then(|x| x.as_str()) {
                            let clean = clean_one_line(p, MAX_PREVIEW_CHARS);
                            if !clean.is_empty() {
                                prompt = Some(clean);
                            }
                        }
                    }
                    "user" => {
                        if v.get("toolUseResult").is_none() {
                            if let Some(p) = extract_claude_user_text(&v["message"]) {
                                prompt = Some(p);
                            }
                        }
                    }
                    "assistant" => {
                        if let Some(m) = v
                            .pointer("/message/model")
                            .or_else(|| v.get("requestedModel"))
                            .and_then(|x| x.as_str())
                        {
                            model = Some(m.to_owned());
                        }
                    }
                    _ => {}
                }
            }
            "antigravity" => {
                let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
                match kind {
                    "USER_INPUT" => {
                        if let Some(c) = v.get("content").and_then(|x| x.as_str()) {
                            let clean = clean_one_line(c, MAX_PREVIEW_CHARS);
                            if !clean.is_empty() {
                                prompt = Some(clean);
                            }
                        }
                    }
                    "PLANNER_RESPONSE" => {
                        if let Some(m) = v.get("model").and_then(|x| x.as_str()) {
                            model = Some(m.to_owned());
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }

    Some(ParsedSession {
        session_id,
        parent_id,
        is_subagent,
        title,
        project,
        model,
        prompt,
        completed_at,
        last_event_at,
        usage,
        host,
    })
}

fn read_cached_session(provider: &str, path: &Path, meta: &fs::Metadata) -> Option<ParsedSession> {
    let len = meta.len();
    let mt = mtime_ms(meta);
    let cache = PARSE_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(entry) = guard.get(path) {
            if entry.len == len && entry.mtime_ms == mt {
                return Some(entry.parsed.clone());
            }
        }
    }
    let parsed = parse_session_file(provider, path)?;
    if let Ok(mut guard) = cache.lock() {
        if guard.len() > 256 {
            guard.clear();
        }
        guard.insert(
            path.to_path_buf(),
            CachedEntry {
                len,
                mtime_ms: mt,
                parsed: parsed.clone(),
            },
        );
    }
    Some(parsed)
}

pub fn match_live_provider(comm: &str, cmdline: &[u8]) -> Option<&'static str> {
    let comm_l = comm.trim().to_ascii_lowercase();
    let argv0 = cmdline.split(|&b| b == 0).next().unwrap_or(&[]);
    let argv0_str = String::from_utf8_lossy(argv0).to_ascii_lowercase();
    let base = argv0_str.rsplit('/').next().unwrap_or("");
    if comm_l == "codex" || base == "codex" {
        return Some("codex");
    }
    if comm_l == "claude"
        || comm_l == "claude-desktop"
        || base == "claude"
        || base == "claude-desktop"
        || argv0_str.contains("/claude/versions/")
    {
        return Some("claude");
    }
    if comm_l == "antigravity" || comm_l == "agy" || base == "antigravity" || base == "agy" {
        return Some("antigravity");
    }
    None
}

fn live_providers() -> HashSet<&'static str> {
    use std::os::unix::fs::MetadataExt;
    let mut live = HashSet::new();
    let my_uid = fs::metadata("/proc/self").ok().map(|m| m.uid());
    let Ok(entries) = fs::read_dir("/proc") else {
        return live;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(pid) = name.to_str() else {
            continue;
        };
        if !pid.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        if let Some(uid) = my_uid {
            if entry.metadata().ok().map(|m| m.uid()) != Some(uid) {
                continue;
            }
        }
        let comm = fs::read_to_string(entry.path().join("comm")).unwrap_or_default();
        let cmdline = fs::read(entry.path().join("cmdline")).unwrap_or_default();
        if let Some(provider) = match_live_provider(&comm, &cmdline) {
            live.insert(provider);
        }
    }
    live
}

/// Trạng thái từng phiên Claude Code đang mở: mã phiên → đang bận.
/// Claude Code ghi `sessions/<pid>.json` nhưng không xóa khi bị tắt đột ngột, nên chỉ tin
/// mục có PID còn sống và đúng thời điểm khởi động. Trả None khi không có mục nào tin được.
fn claude_registry(dir: &Path, proc_root: &Path) -> Option<HashMap<String, bool>> {
    let mut open = HashMap::new();
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        if path.extension().is_none_or(|e| e != "json")
            || !entry.metadata().is_ok_and(|m| m.is_file() && m.len() <= 65_536)
        {
            continue;
        }
        let Some(v) = fs::read(&path)
            .ok()
            .and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok())
        else {
            continue;
        };
        let (Some(pid), Some(id), Some(start), Some(status)) = (
            v["pid"].as_u64(),
            v["sessionId"].as_str(),
            v["procStart"].as_str(),
            v["status"].as_str(),
        ) else {
            continue;
        };
        // Tên tiến trình có thể chứa dấu ngoặc và khoảng trắng nên cắt sau dấu ")" cuối.
        let stat = fs::read_to_string(proc_root.join(pid.to_string()).join("stat")).ok();
        let alive = stat
            .as_deref()
            .and_then(|s| s.rsplit_once(')'))
            .and_then(|(_, rest)| {
                let mut fields = rest.split_whitespace();
                let state = fields.next()?;
                let started = fields.nth(18)?;
                (!matches!(state, "Z" | "X" | "x") && started == start).then_some(())
            })
            .is_some();
        if alive {
            *open.entry(id.to_owned()).or_insert(false) |= status == "busy";
        }
    }
    (!open.is_empty()).then_some(open)
}

fn collect_recent_files(
    roots: &[PathBuf],
    only_transcript: bool,
    cutoff_ms: u128,
) -> Vec<(u128, PathBuf, fs::Metadata)> {
    let mut found = Vec::new();
    for root in roots {
        if !root.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(root)
            .max_depth(8)
            .into_iter()
            .take(20_000)
            .filter_map(Result::ok)
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                continue;
            }
            if only_transcript && entry.file_name() != "transcript.jsonl" {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                let mt = mtime_ms(&meta);
                if mt >= cutoff_ms {
                    found.push((mt, p.to_path_buf(), meta));
                }
            }
        }
    }
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.truncate(MAX_CANDIDATES_PER_PROVIDER);
    found
}

pub fn antigravity_roots(home: &Path) -> Vec<PathBuf> {
    let mut roots = vec![home.join(".gemini/antigravity/brain")];
    let orca_dir = home.join(".config/orca/agy-sessions");
    if let Ok(entries) = fs::read_dir(orca_dir) {
        for entry in entries.flatten() {
            let brain = entry.path().join("brain");
            if brain.is_dir() {
                roots.push(brain);
            }
        }
    }
    roots
}

pub fn collect_recent_sessions_for_home(
    home: &Path,
    now: DateTime<Utc>,
    live: &HashSet<&'static str>,
) -> Vec<RecentSession> {
    let now_ms = now.timestamp_millis().max(0) as u128;
    let cutoff_ms = now_ms.saturating_sub(RECENT_WINDOW_SECS as u128 * 1000);
    let codex_names = codex_thread_names(home);

    let codex_root = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"))
        .join("sessions");
    let claude_dir = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".claude"));
    let claude_open = claude_registry(&claude_dir.join("sessions"), Path::new("/proc"));
    let claude_root = claude_dir.join("projects");
    let anti_roots = antigravity_roots(home);

    let sources: [(&str, Vec<PathBuf>, bool); 3] = [
        ("codex", vec![codex_root], false),
        ("claude", vec![claude_root], false),
        ("antigravity", anti_roots, true),
    ];

    let mut raw_items: Vec<(String, ParsedSession, DateTime<Utc>)> = Vec::new();
    for (provider, roots, only_transcript) in sources {
        let files = collect_recent_files(&roots, only_transcript, cutoff_ms);
        for (mt, path, meta) in files {
            if let Some(parsed) = read_cached_session(provider, &path, &meta) {
                let fallback_dt =
                    DateTime::from_timestamp_millis(mt as i64).unwrap_or(now);
                let updated = parsed.last_event_at.unwrap_or(fallback_dt);
                raw_items.push((provider.to_owned(), parsed, updated));
            }
        }
    }

    // Group subagents into their parent sessions
    let mut subagent_counts: HashMap<(String, String), usize> = HashMap::new();
    let mut roots_only: Vec<(String, ParsedSession, DateTime<Utc>)> = Vec::new();
    for (provider, parsed, updated) in raw_items {
        if parsed.is_subagent {
            let parent_key = parsed
                .parent_id
                .clone()
                .unwrap_or_else(|| parsed.session_id.clone());
            *subagent_counts.entry((provider, parent_key)).or_insert(0) += 1;
        } else {
            roots_only.push((provider, parsed, updated));
        }
    }

    // Deduplicate by (provider, session_id) keeping the most recently updated entry
    roots_only.sort_by(|a, b| b.2.cmp(&a.2));
    let mut seen_keys = HashSet::new();
    let mut sessions = Vec::new();

    for (provider, parsed, updated) in roots_only {
        let key = (provider.clone(), parsed.session_id.clone());
        if !seen_keys.insert(key.clone()) {
            continue;
        }
        let idle = now.signed_duration_since(updated).num_seconds().max(0) as u64;
        let recent = idle < BUSY_WINDOW_SECS;
        let provider_live = live.contains(provider.as_str());
        let (is_live, busy) = match claude_open.as_ref().filter(|_| provider == "claude") {
            Some(open) => match open.get(&parsed.session_id) {
                Some(&busy) => (true, busy),
                // Phiên vừa ghi log có thể thuộc bản Claude Code chưa có sổ phiên.
                None => (provider_live && recent, recent),
            },
            None => (provider_live, recent),
        };
        // Metadata có thể làm mới mtime của một phiên đã lâu không có lượt nào.
        if idle > RECENT_WINDOW_SECS && !busy {
            continue;
        }
        let cold_risk = idle > COLD_RISK_SECS;

        let (status, step) = if is_live && busy {
            ("working".to_owned(), "Working".to_owned())
        } else if is_live && cold_risk {
            ("cold_risk".to_owned(), "Waiting for next prompt".to_owned())
        } else if is_live {
            ("idle".to_owned(), "Waiting for next prompt".to_owned())
        } else {
            ("completed".to_owned(), "Completed".to_owned())
        };

        // Title priority: thread_name / aiTitle -> project basename -> provider (+ host)
        let default_name = match provider.as_str() {
            "codex" => "Codex".to_owned(),
            "claude" => "Claude".to_owned(),
            _ => match parsed.host.as_deref() {
                Some(h) => format!("Antigravity · {h}"),
                None => "Antigravity".to_owned(),
            },
        };
        let title = if provider == "codex" {
            codex_names
                .get(&parsed.session_id)
                .cloned()
                .or(parsed.project)
                .unwrap_or(default_name)
        } else {
            parsed.title.or(parsed.project).unwrap_or(default_name)
        };

        let subagent_count = subagent_counts.get(&key).copied().unwrap_or(0);
        let metrics = super::activity_from_events(&provider, parsed.usage, now).temp_metrics;
        sessions.push(RecentSession {
            id: format!("{provider}:{}", parsed.session_id),
            provider,
            title,
            completed_at: parsed.completed_at,
            model: parsed.model,
            status,
            step,
            idle_seconds: idle,
            updated_at: updated.to_rfc3339(),
            cache_hit_percent: metrics.cache_hit_percent,
            tokens_per_turn: metrics.tokens_per_turn,
            tokens_per_hour: metrics.tokens_per_hour,
            context_percent: metrics.context_percent,
            cold_risk,
            subagent_count,
            prompt_preview: parsed.prompt,
            host: parsed.host,
        });
    }

    // Sort: active/working first, then most recently updated
    sessions.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "working" => 0,
            "waiting" => 1,
            "idle" => 2,
            "cold_risk" => 3,
            _ => 4,
        };
        rank(&a.status)
            .cmp(&rank(&b.status))
            .then_with(|| a.idle_seconds.cmp(&b.idle_seconds))
    });
    sessions.truncate(MAX_RECENT_SESSIONS);
    sessions
}

pub fn apply_session_settings(
    sessions: &mut [RecentSession],
    cold_secs: u64,
    show_prompt_preview: bool,
) {
    for s in sessions {
        s.cold_risk = s.idle_seconds > cold_secs;
        if s.status == "idle" && s.cold_risk {
            s.status = "cold_risk".to_owned();
        } else if s.status == "cold_risk" && !s.cold_risk {
            s.status = "idle".to_owned();
        }
        if !show_prompt_preview {
            s.prompt_preview = None;
        }
    }
}

pub fn recent_sessions() -> Vec<RecentSession> {
    let home = crate::home();
    let live = live_providers();
    let settings = crate::read_settings();
    let cold_secs = settings.cold_risk_minutes * 60;
    let mut sessions = collect_recent_sessions_for_home(&home, Utc::now(), &live);
    apply_session_settings(&mut sessions, cold_secs, settings.show_prompt_preview);
    sessions
}

#[cfg(test)]
mod completion_tests {
    use super::turn_finished;
    use serde_json::json;

    #[test]
    fn completion_needs_an_explicit_final_response() {
        for (provider, finished, pending) in [
            ("codex", json!({"type":"event_msg","payload":{"type":"task_complete"}}),
             json!({"type":"event_msg","payload":{"type":"task_started"}})),
            ("claude", json!({"type":"assistant","message":{"stop_reason":"end_turn"}}),
             json!({"type":"assistant","message":{"stop_reason":"tool_use"}})),
            ("antigravity", json!({"type":"PLANNER_RESPONSE","status":"DONE","content":"Ok"}),
             json!({"type":"PLANNER_RESPONSE","status":"DONE","tool_calls":[{}],"content":"Ok"})),
        ] {
            assert!(turn_finished(provider, &finished));
            assert!(!turn_finished(provider, &pending));
        }
    }
}

#[cfg(test)]
mod registry_tests {
    use super::*;
    use serde_json::json;

    fn own_start() -> String {
        let stat = fs::read_to_string("/proc/self/stat").unwrap();
        stat.rsplit_once(')').unwrap().1.split_whitespace().nth(19).unwrap().to_owned()
    }
    fn entry(dir: &Path, file: &str, id: &str, pid: u32, start: &str, status: &str) {
        fs::create_dir_all(dir).unwrap();
        let v = json!({"pid":pid,"sessionId":id,"procStart":start,"status":status});
        fs::write(dir.join(file), v.to_string()).unwrap();
    }

    #[test]
    fn stale_or_reused_pids_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let (me, start) = (std::process::id(), own_start());
        entry(dir.path(), "1.json", "reused", me, "1", "busy");
        entry(dir.path(), "2.json", "dead", u32::MAX, &start, "busy");
        fs::write(dir.path().join("3.json"), "{").unwrap();
        fs::write(dir.path().join("4.key"), "x").unwrap();
        assert!(claude_registry(dir.path(), Path::new("/proc")).is_none());
        assert!(claude_registry(&dir.path().join("none"), Path::new("/proc")).is_none());
        entry(dir.path(), "5.json", "open", me, &start, "idle");
        let open = claude_registry(dir.path(), Path::new("/proc")).unwrap();
        assert_eq!(open, HashMap::from([("open".to_owned(), false)]));
    }

    #[test]
    fn process_names_with_brackets_are_parsed() {
        let dir = tempfile::tempdir().unwrap();
        let proc_root = dir.path().join("proc");
        fs::create_dir_all(proc_root.join("7")).unwrap();
        let rest = (3..=52).map(|n| n.to_string()).collect::<Vec<_>>().join(" ");
        fs::write(proc_root.join("7/stat"), format!("7 (a) b (c) {rest}")).unwrap();
        entry(&dir.path().join("s"), "7.json", "a", 7, "22", "busy");
        let open = claude_registry(&dir.path().join("s"), &proc_root).unwrap();
        assert!(open["a"]);
    }

    #[test]
    fn zombie_and_dead_processes_are_closed() {
        let dir = tempfile::tempdir().unwrap();
        let proc_root = dir.path().join("proc");
        let tail = (4..=52).map(|n| n.to_string()).collect::<Vec<_>>().join(" ");
        for (pid, state, id) in [(11, "Z", "zombie"), (12, "X", "dead"), (13, "x", "dead_lower")] {
            fs::create_dir_all(proc_root.join(pid.to_string())).unwrap();
            fs::write(
                proc_root.join(format!("{pid}/stat")),
                format!("{pid} (claude) {state} {tail}"),
            )
            .unwrap();
            entry(&dir.path().join("s"), &format!("{pid}.json"), id, pid, "22", "busy");
        }
        assert!(claude_registry(&dir.path().join("s"), &proc_root).is_none());

        fs::create_dir_all(proc_root.join("14")).unwrap();
        fs::write(proc_root.join("14/stat"), format!("14 (claude) S {tail}")).unwrap();
        entry(&dir.path().join("s"), "14.json", "alive", 14, "22", "busy");
        let open = claude_registry(&dir.path().join("s"), &proc_root).unwrap();
        assert_eq!(open, HashMap::from([("alive".to_owned(), true)]));
    }

    #[test]
    fn each_claude_session_gets_its_own_status() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let now = Utc::now();
        let logs = home.join(".claude/projects/p");
        fs::create_dir_all(&logs).unwrap();
        for (id, ago) in [("busy", 200), ("idle", 5), ("cold", 900), ("closed", 60), ("older", 5), ("stale", 30_000)] {
            let at = (now - chrono::Duration::seconds(ago)).to_rfc3339();
            let v = json!({"timestamp":at,"type":"assistant","sessionId":id,"message":{"model":"claude-x"}});
            fs::write(logs.join(format!("{id}.jsonl")), v.to_string() + "\n").unwrap();
        }
        let live = HashSet::from(["claude"]);
        let status = || -> HashMap<String, String> {
            collect_recent_sessions_for_home(home, now, &live)
                .into_iter()
                .map(|s| (s.id["claude:".len()..].to_owned(), s.status))
                .collect()
        };
        // Chưa có sổ phiên: giữ cách suy đoán theo tiến trình như trước.
        let before = status();
        assert_eq!((before["busy"].as_str(), before["closed"].as_str()), ("idle", "idle"));

        let reg = home.join(".claude/sessions");
        for (n, id, st) in [("1", "busy", "busy"), ("2", "idle", "idle"), ("3", "cold", "idle")] {
            entry(&reg, &format!("{n}.json"), id, std::process::id(), &own_start(), st);
        }
        let after = status();
        assert!(!after.contains_key("stale"));
        for (id, want) in [("busy", "working"), ("idle", "idle"), ("cold", "cold_risk"),
                           ("closed", "completed"), ("older", "working")] {
            assert_eq!(after[id], want, "{id}");
        }
    }
}
