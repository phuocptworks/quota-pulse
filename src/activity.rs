use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::{Read, Seek, SeekFrom},
    path::Path,
};
mod quota;
mod sessions;
pub(crate) mod trend;
pub use quota::{quota_rates, quota_rates_with_max_age};
pub(crate) use sessions::antigravity_roots;
pub use sessions::{
    apply_session_settings, collect_recent_sessions_for_home, match_live_provider, recent_sessions,
    RecentSession,
};
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct TempMetrics {
    pub cache_hit_percent: Option<f64>,
    pub idle_seconds: Option<u64>,
    pub cold_risk: Option<bool>,
    pub tokens_per_turn: Option<u64>,
    pub tokens_per_hour: Option<f64>,
    pub context_percent: Option<f64>,
    pub observed_at: Option<String>,
    pub sample_seconds: Option<u64>,
    pub quota_burn_per_hour: BTreeMap<String, f64>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub quota_trends: BTreeMap<String, trend::QuotaTrend>,
    pub quota_sample_seconds: Option<u64>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub last_event_at: Option<String>,
    pub age_seconds: Option<u64>,
    pub temp: Option<String>,
    pub source: Option<String>,
    pub context_tokens: Option<u64>,
    #[serde(default)]
    pub temp_metrics: TempMetrics,
}
#[derive(Clone, Debug)]
struct Event {
    at: DateTime<Utc>,
    input: u64,
    cached: Option<u64>,
    output: u64,
    capacity: Option<u64>,
    key: Option<String>,
}
fn event(provider: &str, v: &serde_json::Value) -> Option<Event> {
    let at = DateTime::parse_from_rfc3339(
        v.get("timestamp")
            .or_else(|| v.get("created_at"))?
            .as_str()?,
    )
    .ok()?
    .with_timezone(&Utc);
    let (u, capacity) = match provider {
        "codex" if v["type"] == "event_msg" && v["payload"]["type"] == "token_count" => (
            &v["payload"]["info"]["last_token_usage"],
            v["payload"]["info"]["model_context_window"].as_u64(),
        ),
        "claude" if v["type"] == "assistant" => (&v["message"]["usage"], None),
        "antigravity" if v["type"] == "PLANNER_RESPONSE" => (v, None),
        _ => return None,
    };
    let input = u["input_tokens"].as_u64()?;
    let output = u["output_tokens"].as_u64()?;
    let cached = u[match provider {
        "codex" => "cached_input_tokens",
        "claude" => "cache_read_input_tokens",
        _ => "cache_read_tokens",
    }]
    .as_u64();
    let input = if provider == "codex" {
        input
    } else {
        input
            .checked_add(cached?)?
            .checked_add(if provider == "claude" {
                u["cache_creation_input_tokens"].as_u64()?
            } else {
                0
            })?
    };
    if cached.is_some_and(|c| c > input) {
        return None;
    }
    let key = if provider == "claude" {
        v["message"]["id"].as_str().map(str::to_owned)
    } else if provider == "codex" {
        v["payload"]["info"]["total_token_usage"]
            .as_object()
            .map(|_| v["payload"]["info"]["total_token_usage"].to_string())
    } else {
        v["step_index"].as_u64().map(|s| s.to_string())
    };
    Some(Event {
        at,
        input,
        cached,
        output,
        capacity,
        key,
    })
}
pub fn read_log(provider: &str, path: &Path, now: DateTime<Utc>) -> Activity {
    let mut events = Vec::new();
    if let Ok(mut f) = std::fs::File::open(path) {
        let length = f.metadata().map(|m| m.len()).unwrap_or(0);
        let start = length.saturating_sub(1024 * 1024);
        if f.seek(SeekFrom::Start(start)).is_err() {
            return Activity::default();
        }
        let mut bytes = Vec::new();
        if f.take(1024 * 1024).read_to_end(&mut bytes).is_err() {
            return Activity::default();
        }
        for line in bytes.split(|b| *b == b'\n') {
            if let Ok(v) = serde_json::from_slice(line) {
                if let Some(e) = event(provider, &v) {
                    events.push(e);
                }
            }
        }
    }
    activity_from_events(provider, events, now)
}

fn activity_from_events(provider: &str, mut events: Vec<Event>, now: DateTime<Utc>) -> Activity {
    // Một lượt có thể được ghi nhiều lần. Giữ bản cuối cùng hợp lệ theo thứ tự log.
    let mut seen = std::collections::HashSet::new();
    events.reverse();
    events.retain(|e| e.at <= now && e.key.as_ref().is_none_or(|key| seen.insert(key.clone())));
    events.reverse();
    events.sort_by_key(|e| e.at);
    let Some(last) = events.last() else {
        return Activity::default();
    };
    let idle = (now - last.at).num_seconds() as u64;
    let recent: Vec<_> = events
        .iter()
        .filter(|e| (now - e.at).num_seconds() <= 3600)
        .collect();
    let span = recent
        .first()
        .zip(recent.last())
        .map(|(a, b)| (b.at - a.at).num_seconds())
        .filter(|s| *s > 0);
    let rate = span.and_then(|s| {
        recent
            .iter()
            .skip(1)
            .try_fold(0u64, |n, e| n.checked_add(e.input)?.checked_add(e.output))
            .map(|n| n as f64 * 3600.0 / s as f64)
    });
    Activity {
        last_event_at: Some(last.at.to_rfc3339()),
        age_seconds: Some(idle),
        temp: None,
        source: Some(format!("{provider}: typed accounting events local")),
        context_tokens: Some(last.input),
        temp_metrics: TempMetrics {
            cache_hit_percent: last
                .cached
                .filter(|_| last.input > 0)
                .map(|c| c as f64 * 100.0 / last.input as f64),
            idle_seconds: Some(idle),
            cold_risk: Some(now - last.at > chrono::Duration::seconds(300)),
            tokens_per_turn: last.input.checked_add(last.output),
            tokens_per_hour: rate,
            context_percent: last
                .capacity
                .filter(|c| *c > 0 && last.input <= *c)
                .map(|c| last.input as f64 * 100.0 / c as f64),
            observed_at: Some(last.at.to_rfc3339()),
            sample_seconds: span.map(|s| s as u64),
            quota_burn_per_hour: BTreeMap::new(),
            quota_trends: BTreeMap::new(),
            quota_sample_seconds: None,
        },
    }
}
/// File mới ghi nhất chưa chắc có lượt mới nhất, vì đóng một phiên cũ cũng ghi thêm metadata.
/// Đọc lần lượt theo mtime và dừng khi các file còn lại không thể mới hơn lượt đã thấy.
fn latest_activity(
    provider: &str,
    mut files: Vec<(std::time::SystemTime, std::path::PathBuf)>,
    now: DateTime<Utc>,
) -> Activity {
    const MAX_FILES: usize = 16;
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    let mut best: Option<(DateTime<Utc>, Activity)> = None;
    for (modified, path) in files.into_iter().take(MAX_FILES) {
        // Chừa 2 giây cho sai số giữa mtime và timestamp trong log.
        let limit = DateTime::<Utc>::from(modified) + chrono::Duration::seconds(2);
        if best.as_ref().is_some_and(|(at, _)| *at >= limit) {
            break;
        }
        let act = read_log(provider, &path, now);
        let Some(at) = act
            .last_event_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|t| t.with_timezone(&Utc))
        else {
            continue;
        };
        if best.as_ref().is_none_or(|(b, _)| at > *b) {
            best = Some((at, act));
        }
    }
    best.map(|(_, act)| act).unwrap_or_default()
}

pub fn read(provider: &str) -> Activity {
    let home = crate::home();
    let roots: Vec<std::path::PathBuf> = match provider {
        "codex" => vec![std::env::var_os("CODEX_HOME")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| home.join(".codex"))
            .join("sessions")],
        "claude" => vec![std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| home.join(".claude"))
            .join("projects")],
        "antigravity" => sessions::antigravity_roots(&home),
        _ => return Activity::default(),
    };
    let mut files = Vec::new();
    for path in roots {
        if !path.exists() {
            continue;
        }
        let entries: Vec<_> = walkdir::WalkDir::new(path)
            .max_depth(8)
            .into_iter()
            .take(20001)
            .collect();
        if entries.len() > 20000 {
            continue;
        }
        files.extend(
            entries
                .into_iter()
                .filter_map(Result::ok)
                .filter(|e| {
                    e.file_type().is_file()
                        && e.path().extension().is_some_and(|s| s == "jsonl")
                        && (provider != "antigravity" || e.file_name() == "transcript.jsonl")
                })
                .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.into_path()))),
        );
    }
    let mut act = latest_activity(provider, files, Utc::now());
    if let Some(idle) = act.temp_metrics.idle_seconds {
        let cold_secs = crate::read_settings().cold_risk_minutes * 60;
        act.temp_metrics.cold_risk = Some(idle > cold_secs);
    }
    act
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;
    use std::path::PathBuf;

    fn log(
        dir: &Path,
        name: &str,
        now: DateTime<Utc>,
        event_age: Option<i64>,
        write_age: i64,
    ) -> (std::time::SystemTime, PathBuf) {
        let path = dir.join(name);
        let mut text = String::new();
        if let Some(age) = event_age {
            let at = (now - Duration::seconds(age)).to_rfc3339();
            text = serde_json::json!({"type":"assistant","timestamp":at,"message":{"id":name,"usage":{
                "input_tokens":1,"output_tokens":1,"cache_read_input_tokens":0,"cache_creation_input_tokens":0}}})
            .to_string();
        }
        text.push_str("\n{\"type\":\"last-prompt\"}\n");
        std::fs::write(&path, text).unwrap();
        ((now - Duration::seconds(write_age)).into(), path)
    }

    fn idle(files: Vec<(std::time::SystemTime, PathBuf)>, now: DateTime<Utc>) -> Option<u64> {
        latest_activity("claude", files, now)
            .temp_metrics
            .idle_seconds
    }

    #[test]
    fn closing_old_sessions_does_not_hide_the_active_one() {
        let dir = tempfile::tempdir().unwrap();
        let now = Utc::now();
        // Ca 12:15 ngày 23/12/2026: phiên cũ được ghi metadata sau lượt của phiên đang chạy.
        let mut files = vec![
            log(dir.path(), "active", now, Some(90), 84),
            log(dir.path(), "closed", now, Some(2100), 18),
        ];
        assert_eq!(idle(files.clone(), now), Some(90));
        for i in 0..8 {
            files.push(log(dir.path(), &format!("old{i}"), now, Some(5000), 10));
        }
        files.push(log(dir.path(), "empty", now, None, 5));
        assert_eq!(idle(files, now), Some(90));
    }

    #[test]
    fn stops_once_no_file_can_be_newer() {
        let dir = tempfile::tempdir().unwrap();
        let now = Utc::now();
        let newest = log(dir.path(), "newest", now, Some(10), 9);
        // Nội dung mâu thuẫn với mtime để lộ ra nếu file này vẫn bị đọc.
        let unread = log(dir.path(), "unread", now, Some(1), 60);
        assert_eq!(idle(vec![unread, newest], now), Some(10));
        // Sát mốc thì vẫn đọc cả hai.
        let a = log(dir.path(), "a", now, Some(10), 10);
        let b = log(dir.path(), "b", now, Some(9), 11);
        assert_eq!(idle(vec![a, b], now), Some(9));
        assert_eq!(idle(vec![log(dir.path(), "none", now, None, 1)], now), None);
        assert_eq!(idle(vec![], now), None);
    }
}
