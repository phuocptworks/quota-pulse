//! Báo cáo usage local; không lưu nội dung hội thoại.
use chrono::{DateTime, Duration, FixedOffset, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{BufRead, BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Mutex,
};
static LOCK: Mutex<()> = Mutex::new(());
#[derive(Clone, Default, Serialize, Deserialize)]
struct Event {
    #[serde(default)]
    model: String,
    provider: String,
    id: String,
    at: String,
    tokens: [u64; 4],
}
#[derive(Default, Serialize, Deserialize)]
struct Indexed {
    #[serde(default)]
    model: String,
    offset: u64,
    inode: u64,
    modified: u128,
    session: String,
    events: Vec<Event>,
    errors: u64,
    pending: bool,
    #[serde(default)]
    boundary: u64,
}
#[derive(Default, Serialize, Deserialize)]
struct Index {
    version: u8,
    files: BTreeMap<String, Indexed>,
}
fn parse(v: Value, s: &mut Indexed, p: &str) {
    if p == "codex" && v["type"] == "turn_context" {
        s.model = v["payload"]["model"]
            .as_str()
            .filter(|m| {
                m.len() <= 96
                    && m.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
            })
            .unwrap_or_default()
            .into();
        return;
    }
    if p == "codex" && v["type"] == "session_meta" {
        s.model.clear();
        if let Some(id) = v["payload"]["id"].as_str() {
            s.session = id.into();
        }
        return;
    }
    if p == "antigravity" {
        if v["type"] != "PLANNER_RESPONSE" {
            return;
        }
        let Some(step) = v["step_index"].as_u64() else {
            s.errors += 1;
            return;
        };
        let Some(at) = v["created_at"]
            .as_str()
            .filter(|t| DateTime::parse_from_rfc3339(t).is_ok())
        else {
            s.errors += 1;
            return;
        };
        let mut tokens = [0; 4];
        for (i, k) in ["input_tokens", "output_tokens", "cache_read_tokens"]
            .iter()
            .enumerate()
        {
            let Some(n) = v[k].as_u64() else {
                s.errors += 1;
                return;
            };
            tokens[i] = n;
        }
        s.events.push(Event {
            model: v
                .pointer("/message/model")
                .or_else(|| v.get("model"))
                .and_then(Value::as_str)
                .filter(|s| {
                    s.len() <= 96
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
                })
                .unwrap_or_default()
                .into(),
            provider: p.into(),
            id: format!("{}:{step}", s.session),
            at: at.into(),
            tokens,
        });
        return;
    }
    let (u, id, keys) = if p == "codex" {
        if v["type"] != "event_msg" || v["payload"]["type"] != "token_count" {
            return;
        }
        (
            &v["payload"]["info"]["total_token_usage"],
            s.session.as_str(),
            [
                "input_tokens",
                "output_tokens",
                "cached_input_tokens",
                "cache_write_input_tokens",
            ],
        )
    } else {
        if v["type"] != "assistant" {
            return;
        }
        (
            &v["message"]["usage"],
            v["message"]["id"].as_str().unwrap_or(""),
            [
                "input_tokens",
                "output_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
            ],
        )
    };
    if u.is_null() {
        return;
    }
    let Some(at) = v["timestamp"]
        .as_str()
        .filter(|t| DateTime::parse_from_rfc3339(t).is_ok())
    else {
        s.errors += 1;
        return;
    };
    if id.is_empty() {
        s.errors += 1;
        return;
    }
    let mut tokens = [0; 4];
    if !u.is_object() || !keys.iter().any(|k| u.get(k).is_some()) {
        s.errors += 1;
        return;
    }
    for (i, k) in keys.iter().enumerate() {
        match u.get(k).and_then(Value::as_u64) {
            Some(n) => tokens[i] = n,
            None if (i >= 2 || p == "claude") && u.get(k).is_none() => (),
            None => {
                s.errors += 1;
                return;
            }
        }
    }
    if p == "codex" && tokens[2] > tokens[0] {
        s.errors += 1;
        return;
    }
    s.events.push(Event {
        model: if p == "codex" {
            s.model.clone()
        } else {
            v.pointer("/message/model")
                .or_else(|| v.get("model"))
                .and_then(Value::as_str)
                .filter(|s| {
                    s.len() <= 96
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
                })
                .unwrap_or_default()
                .into()
        },
        provider: p.into(),
        id: id.into(),
        at: at.into(),
        tokens,
    });
}
fn boundary(path: &Path, offset: u64) -> Result<u64, ()> {
    use std::hash::{Hash, Hasher};
    let mut f = File::open(path).map_err(|_| ())?;
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    for start in [0, offset.saturating_sub(4096)] {
        f.seek(SeekFrom::Start(start)).map_err(|_| ())?;
        let mut bytes = vec![0; (offset - start).min(4096) as usize];
        f.read_exact(&mut bytes).map_err(|_| ())?;
        bytes.hash(&mut hash);
    }
    Ok(hash.finish())
}
fn update(path: &Path, s: &mut Indexed, p: &str) -> Result<(), ()> {
    let m = fs::metadata(path).map_err(|_| ())?;
    let modified = m
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|t| t.as_nanos())
        .unwrap_or(0);
    if s.inode != m.ino()
        || m.len() < s.offset
        || (m.len() == s.offset && s.modified != modified)
        || (m.len() > s.offset && s.offset > 0 && boundary(path, s.offset)? != s.boundary)
    {
        *s = Indexed::default();
    }
    s.inode = m.ino();
    if p == "antigravity" {
        let dir = path.parent().ok_or(())?;
        let session = if dir.ends_with(".system_generated/logs") {
            dir.ancestors().nth(2).ok_or(())?
        } else {
            dir
        };
        s.session = session
            .file_name()
            .ok_or(())?
            .to_string_lossy()
            .into_owned();
    }
    s.modified = modified;
    if m.len() == s.offset {
        return Ok(());
    }
    let mut f = File::open(path).map_err(|_| ())?;
    f.seek(SeekFrom::Start(s.offset)).map_err(|_| ())?;
    let mut r = BufReader::new(f);
    s.pending = false;
    loop {
        let mut line = Vec::new();
        let n = r
            .by_ref()
            .take(8 * 1024 * 1024)
            .read_until(b'\n', &mut line)
            .map_err(|_| ())?;
        if n == 0 {
            break;
        }
        if !line.ends_with(b"\n") {
            if n < 8 * 1024 * 1024 {
                s.pending = true;
                break;
            }
            let mut skipped = n as u64;
            loop {
                let mut chunk = Vec::new();
                let n = r
                    .by_ref()
                    .take(8192)
                    .read_until(b'\n', &mut chunk)
                    .map_err(|_| ())?;
                skipped += n as u64;
                if n == 0 || chunk.ends_with(b"\n") {
                    break;
                }
            }
            s.offset += skipped;
            s.errors += 1;
            continue;
        }
        s.offset += n as u64;
        match serde_json::from_slice(&line) {
            Ok(v) => parse(v, s, p),
            Err(_) => s.errors += 1,
        }
    }
    s.boundary = boundary(path, s.offset)?;
    Ok(())
}
fn root(env: &str, fallback: &str) -> PathBuf {
    std::env::var_os(env)
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::home().join(fallback))
}
fn metrics(p: &str, t: [u64; 4]) -> Value {
    let total = if p == "codex" {
        t[0].saturating_add(t[1])
    } else {
        t.iter().fold(0u64, |a, b| a.saturating_add(*b))
    };
    json!({"input":t[0],"output":t[1],"cacheRead":t[2],"cacheCreation":t[3],"total":total})
}
pub fn run(args: &[String]) -> Result<String, String> {
    aggregate(args, false)
}
pub fn aggregate(args: &[String], chart: bool) -> Result<String, String> {
    let _guard = LOCK.lock().map_err(|_| "Không khóa được báo cáo")?;
    let today = Local::now().date_naive();
    let mut from = today - Duration::days(6);
    let mut to = today;
    let mut offset = Local::now().offset().local_minus_utc() / 60;
    let mut codex = root("CODEX_HOME", ".codex");
    let mut claude = root("CLAUDE_CONFIG_DIR", ".claude").join("projects");
    let mut cache = root("XDG_CACHE_HOME", ".cache").join("quota-pulse/reports-v1.json");
    let mut anti = None;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--help" {
            return Ok("report [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--offset MINUTES] [--codex-root DIR] [--claude-root DIR] [--anti-root DIR] [--cache FILE]. Hai ngày bao gồm; JSON usage local, chi phí chưa xác định.".into());
        }
        let v = args.get(i + 1).ok_or("Thiếu giá trị tùy chọn báo cáo")?;
        match args[i].as_str() {
            "--from" => {
                from = NaiveDate::parse_from_str(v, "%Y-%m-%d")
                    .map_err(|_| "Ngày bắt đầu không hợp lệ")?
            }
            "--to" => {
                to = NaiveDate::parse_from_str(v, "%Y-%m-%d")
                    .map_err(|_| "Ngày kết thúc không hợp lệ")?
            }
            "--offset" => offset = v.parse().map_err(|_| "Múi giờ không hợp lệ")?,
            "--codex-root" => codex = PathBuf::from(v),
            "--claude-root" => claude = PathBuf::from(v),
            "--anti-root" => anti = Some(PathBuf::from(v)),
            "--cache" => cache = PathBuf::from(v),
            _ => return Err("Tùy chọn báo cáo không được hỗ trợ".into()),
        }
        i += 2;
    }
    if to < from || (to - from).num_days() >= 366 {
        return Err("Khoảng ngày phải từ 1 đến 366 ngày".into());
    }
    let zone = FixedOffset::east_opt(offset.checked_mul(60).ok_or("Múi giờ không hợp lệ")?)
        .ok_or("Múi giờ không hợp lệ")?;
    let mut index: Index = File::open(&cache)
        .ok()
        .and_then(|f| serde_json::from_reader(f).ok())
        .unwrap_or_default();
    if index.version != 5 {
        index = Index::default();
        index.version = 5;
    }
    let mut files = BTreeMap::new();
    let mut errors = 0u64;
    let mut source_files = HashMap::<&str, u64>::new();
    let roots = anti.map(|dir| vec![dir]).unwrap_or_else(|| {
        let home = crate::home();
        let mut roots = crate::activity::antigravity_roots(&home);
        roots.push(home.join(".gemini/antigravity-cli/brain"));
        roots
    });
    for (p, dir) in [
        ("codex", codex.join("sessions")),
        ("codex", codex.join("archived_sessions")),
        ("claude", claude),
    ]
    .into_iter()
    .chain(roots.into_iter().map(|dir| ("antigravity", dir)))
    {
        if !dir.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(dir).follow_links(false) {
            let e = match entry {
                Ok(e) => e,
                Err(_) => {
                    errors += 1;
                    continue;
                }
            };
            if !e.file_type().is_file() || e.path().extension().is_none_or(|s| s != "jsonl") {
                continue;
            }
            if p == "antigravity" && e.file_name() != "transcript.jsonl" {
                continue;
            }
            *source_files.entry(p).or_default() += 1;
            let key = format!("{}:{}", p, e.path().display());
            let mut state = index.files.remove(&key).unwrap_or_default();
            if update(e.path(), &mut state, p).is_err() {
                errors += 1;
                state = Indexed::default();
            }
            files.insert(key, state);
        }
    }
    index.files = files;
    let mut events = Vec::new();
    let mut pending = 0;
    for s in index.files.values() {
        events.extend(s.events.clone());
        errors += s.errors;
        pending += u64::from(s.pending);
    }
    let cached = (|| -> Result<(), Box<dyn std::error::Error>> {
        let parent = cache.parent().ok_or("cache")?;
        let existed = parent.exists();
        fs::create_dir_all(parent)?;
        if !existed {
            fs::set_permissions(parent, fs::Permissions::from_mode(0o700))?;
        }
        let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer(tmp.as_file_mut(), &index)?;
        tmp.persist(&cache)?;
        Ok(())
    })()
    .is_ok();
    events.sort_by_key(|e| DateTime::parse_from_rfc3339(&e.at).unwrap());
    let mut merged = BTreeMap::<String, Event>::new();
    let mut seen = HashSet::new();
    let mut previous = HashMap::<String, [u64; 4]>::new();
    let mut accepted = Vec::new();
    let mut duplicates = 0;
    let mut resets = 0;
    for mut e in events {
        if e.provider != "codex" {
            let key = format!("{}:{}", e.provider, e.id);
            if let Some(old) = merged.get_mut(&key) {
                if old.model.is_empty() && !e.model.is_empty() {
                    old.model = e.model;
                }
                for i in 0..4 {
                    old.tokens[i] = old.tokens[i].max(e.tokens[i]);
                }
                duplicates += 1;
            } else {
                merged.insert(key, e);
            }
        } else {
            if !seen.insert((e.id.clone(), e.at.clone(), e.tokens)) {
                duplicates += 1;
                continue;
            }
            let prev = previous.entry(e.id.clone()).or_insert([0; 4]);
            let current = e.tokens;
            if (0..4).any(|i| current[i] < prev[i]) {
                resets += 1;
            } else {
                for i in 0..4 {
                    e.tokens[i] -= prev[i];
                }
            }
            *prev = current;
            accepted.push(e);
        }
    }
    accepted.extend(merged.into_values());
    let mut providers = Vec::new();
    for p in ["claude", "codex", "antigravity"] {
        let mut buckets = BTreeMap::<i64, [u64; 4]>::new();
        let mut models = BTreeMap::<String, [u64; 4]>::new();
        let mut days = BTreeMap::<NaiveDate, ([u64; 4], u64)>::new();
        for e in accepted.iter().filter(|e| e.provider == p) {
            let d = DateTime::parse_from_rfc3339(&e.at)
                .unwrap()
                .with_timezone(&zone)
                .date_naive();
            if d < from || d > to {
                continue;
            }
            if chart {
                let at = DateTime::parse_from_rfc3339(&e.at).unwrap().timestamp();
                let step = if (to - from).num_days() > 8 {
                    3600
                } else {
                    300
                };
                for group in [
                    buckets.entry(at.div_euclid(step) * step).or_default(),
                    models.entry(e.model.clone()).or_default(),
                ] {
                    for (a, b) in group.iter_mut().zip(e.tokens) {
                        *a = a.saturating_add(b);
                    }
                }
            }
            let day = days.entry(d).or_default();
            day.1 += 1;
            for i in 0..4 {
                day.0[i] = day.0[i].saturating_add(e.tokens[i]);
            }
        }
        let mut total = [0u64; 4];
        let mut count = 0;
        let mut daily = Vec::new();
        for n in 0..=(to - from).num_days() {
            let d = from + Duration::days(n);
            let entry = days.get(&d);
            if let Some((t, c)) = entry {
                count += c;
                for i in 0..4 {
                    total[i] = total[i].saturating_add(t[i]);
                }
            }
            daily.push(json!({"date":d.to_string(),"tokens":entry.map(|(t,_)|metrics(p,*t)),"events":entry.map_or(0,|(_,c)|*c)}));
        }
        providers.push(json!({"provider":p,"source":match p{"codex"=>"rollout JSONL","claude"=>"assistant JSONL",_=>"planner transcript JSONL; input + cache read + output"},"sourceFiles":source_files.get(p).copied().unwrap_or(0),"status":if count>0{"partial"}else{"missing"},"partialAttribution":true,"events":count,"tokens":if count>0{Some(metrics(p,total))}else{None},"cost":null,"daily":daily}));
        if chart {
            let row = providers.last_mut().unwrap();
            row["series"] = Value::Array(
                buckets
                    .into_iter()
                    .map(|(at, t)| {
                        let m = metrics(p, t);
                        json!([at, m["total"], m["cacheRead"], m["output"]])
                    })
                    .collect(),
            );
            row["models"] = Value::Array(
                models
                    .into_iter()
                    // Bỏ sự kiện tổng hợp không tiêu hao token khỏi bảng model.
                    .filter(|(_, t)| t.iter().any(|value| *value > 0))
                    .map(|(name, t)| json!([name, metrics(p, t)["total"]]))
                    .collect(),
            );
        }
    }
    serde_json::to_string_pretty(&json!({"schemaVersion":1,"from":from.to_string(),"to":to.to_string(),"offsetMinutes":offset,"providers":providers,"diagnostics":{"readErrors":errors,"pendingLines":pending,"counterResets":resets,"duplicates":duplicates,"cacheWritten":cached},"notice":"Chỉ gồm usage quan sát được; ngày thiếu log là chưa biết. Mốc tích lũy đầu quy vào giờ quan sát. Chi phí chưa có đơn giá xác minh."})).map_err(|_|"Không tạo được báo cáo".into())
}

#[cfg(test)]
mod model_tests {
    use super::*;
    const AT: &str = "2026-12-16T01:00:00Z";
    #[test]
    fn codex_turn_survives_index_reload() {
        let mut s = Indexed::default();
        parse(
            json!({"type":"session_meta","payload":{"id":"sample"}}),
            &mut s,
            "codex",
        );
        let event = json!({"timestamp":AT,"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":8,"output_tokens":1}}}});
        for model in ["example-1", "example-2"] {
            parse(
                json!({"type":"turn_context","payload":{"model":model}}),
                &mut s,
                "codex",
            );
            s = serde_json::from_value(serde_json::to_value(&s).unwrap()).unwrap();
            parse(event.clone(), &mut s, "codex");
            assert_eq!(s.events.last().unwrap().model, model);
        }
    }
    #[test]
    fn claude_message_model() {
        let mut s = Indexed::default();
        parse(
            json!({"type":"assistant","timestamp":AT,"message":{"model":"example-a","id":"a","usage":{"input_tokens":6}}}),
            &mut s,
            "claude",
        );
        assert_eq!(s.events[0].model, "example-a");
    }
    #[test]
    fn antigravity_step_model() {
        let mut s = Indexed::default();
        parse(
            json!({"type":"PLANNER_RESPONSE","created_at":AT,"model":"example-b","step_index":1,"input_tokens":6,"output_tokens":1,"cache_read_tokens":0}),
            &mut s,
            "antigravity",
        );
        assert_eq!(s.events[0].model, "example-b");
    }
}
