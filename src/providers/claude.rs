mod desktop;

use crate::{activity::Activity, Limit, Provider};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;

const CLAUDE_ACTIVE_INTERVAL_SECS: i64 = 180;
const CLAUDE_IDLE_INTERVAL_SECS: i64 = 600;
const CLAUDE_QUIET_INTERVAL_SECS: i64 = 1800;
const CLAUDE_ACTIVE_IDLE_LIMIT_SECS: u64 = 300;
const CLAUDE_STALE_FALLBACK_MAX_AGE_SECS: i64 = 1800;
const CLAUDE_RETRY_MIN_SECS: i64 = 60;
const CLAUDE_RETRY_MAX_SECS: i64 = 900;
const CLAUDE_FALLBACK_USER_AGENT: &str = "claude-code/2.1.69";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ClaudeCache {
    pub windows: Vec<Limit>,
    pub last_ok_at: Option<i64>,
    pub next_retry_at: Option<i64>,
    pub consecutive_429: u32,
    pub last_error: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PollAction {
    Fetch,
    UseFreshCache,
    SkipBackoff(i64),
}

pub fn parse(value: &Value) -> Vec<Limit> {
    [("session", "five_hour"), ("weekly", "seven_day")]
        .into_iter()
        .filter_map(|(id, key)| {
            let v = value.get(key)?;
            super::limit(
                id,
                v.get("utilization")?.as_f64()?,
                v.get("resets_at")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
            )
        })
        .collect()
}

pub fn parse_retry_after(header_val: Option<&str>) -> Option<i64> {
    let raw = header_val?.trim().parse::<i64>().ok()?;
    Some(raw.clamp(CLAUDE_RETRY_MIN_SECS, CLAUDE_RETRY_MAX_SECS))
}

pub fn backoff_secs(consecutive_429: u32, retry_after: Option<i64>) -> i64 {
    if let Some(secs) = retry_after {
        return secs;
    }
    match consecutive_429 {
        0 | 1 => 180,
        2 => 360,
        3 => 600,
        _ => CLAUDE_RETRY_MAX_SECS,
    }
}

pub fn parse_claude_version(stdout: &str) -> Option<String> {
    let ver = stdout.split_whitespace().next()?;
    let valid = !ver.is_empty()
        && ver.contains('.')
        && ver.chars().all(|c| c.is_ascii_digit() || c == '.');
    valid.then(|| format!("claude-code/{ver}"))
}

fn claude_user_agent() -> &'static str {
    static UA: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    UA.get_or_init(|| {
        std::process::Command::new("claude")
            .arg("--version")
            .output()
            .ok()
            .filter(|out| out.status.success())
            .and_then(|out| String::from_utf8(out.stdout).ok())
            .and_then(|text| parse_claude_version(&text))
            .unwrap_or_else(|| CLAUDE_FALLBACK_USER_AGENT.to_owned())
    })
}

pub fn adaptive_interval_secs(activity: &Activity, last_ok_at: Option<i64>) -> i64 {
    let active = activity.temp.as_deref() == Some("working")
        || activity
            .temp_metrics
            .idle_seconds
            .or(activity.age_seconds)
            .is_some_and(|s| s < CLAUDE_ACTIVE_IDLE_LIMIT_SECS);
    if active {
        return CLAUDE_ACTIVE_INTERVAL_SECS;
    }
    let last_event_ts = activity
        .last_event_at
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt.timestamp());
    match (last_event_ts, last_ok_at) {
        // Không có hoạt động cục bộ mới từ lần lấy trước: giãn tối đa 30 phút.
        (Some(ev), Some(ok)) if ev <= ok => CLAUDE_QUIET_INTERVAL_SECS,
        _ => CLAUDE_IDLE_INTERVAL_SECS,
    }
}

fn any_window_reset(windows: &[Limit], now: i64) -> bool {
    windows.iter().any(|w| {
        w.resets_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .is_some_and(|dt| dt.timestamp() <= now)
    })
}

pub fn decide_action(cache: &ClaudeCache, activity: &Activity, now: i64) -> PollAction {
    if let Some(retry_at) = cache.next_retry_at {
        if now < retry_at {
            return PollAction::SkipBackoff(retry_at);
        }
    }
    if !cache.windows.is_empty() {
        if let Some(last_ok) = cache.last_ok_at {
            let age = now - last_ok;
            if age >= 0 {
                if any_window_reset(&cache.windows, now) && age >= CLAUDE_RETRY_MIN_SECS {
                    return PollAction::Fetch;
                }
                if age < adaptive_interval_secs(activity, Some(last_ok)) {
                    return PollAction::UseFreshCache;
                }
            }
        }
    }
    PollAction::Fetch
}

pub fn format_retry_msg(retry_at: i64, now: i64) -> String {
    let mins = ((retry_at - now).max(1) + 59) / 60;
    format!("Claude HTTP 429 · retry in {mins}m")
}

pub fn provider_from_ok(windows: Vec<Limit>) -> Provider {
    Provider {
        provider_label: "Claude".into(),
        windows,
        error: None,
        stale: false,
        quota_source: None,
        quota_sampled_at: None,
        activity: Default::default(),
    }
}

pub fn provider_from_cached_error(cache: &ClaudeCache, err_msg: &str, now: i64) -> Provider {
    let can_fallback = !cache.windows.is_empty()
        && cache
            .last_ok_at
            .is_some_and(|ok| (0..=CLAUDE_STALE_FALLBACK_MAX_AGE_SECS).contains(&(now - ok)));
    if can_fallback {
        Provider {
            provider_label: "Claude".into(),
            windows: cache.windows.clone(),
            error: Some(err_msg.into()),
            stale: true,
            quota_source: Some("cached".into()),
            quota_sampled_at: None,
            activity: Default::default(),
        }
    } else {
        Provider::missing("Claude", err_msg)
    }
}

fn cache_path() -> PathBuf {
    crate::snapshot_path()
        .parent()
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::home().join(".cache/quota-pulse"))
        .join("claude-cache.json")
}

fn read_cache() -> ClaudeCache {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(cache_path()) else {
        return ClaudeCache::default();
    };
    if file.metadata().map(|m| m.len() > 64 * 1024).unwrap_or(true) {
        return ClaudeCache::default();
    }
    serde_json::from_reader(file.take(64 * 1024)).unwrap_or_default()
}

fn write_cache(cache: &ClaudeCache) {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    let path = cache_path();
    let Some(dir) = path.parent() else {
        return;
    };
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    let Ok(mut file) = tempfile::NamedTempFile::new_in(dir) else {
        return;
    };
    if serde_json::to_writer(&mut file, cache).is_err() {
        return;
    }
    if file.flush().is_ok() {
        let _ = file.persist(path);
    }
}

enum FetchOutcome {
    Ok(Vec<Limit>),
    RateLimited { retry_after: Option<i64> },
    Error(String),
}

fn expired(value: &Value, now_ms: i64) -> bool {
    value
        .pointer("/claudeAiOauth/expiresAt")
        .and_then(Value::as_i64)
        .is_some_and(|at| at <= now_ms)
}

fn fetch_live(now_ms: i64) -> FetchOutcome {
    let dir = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::home().join(".claude"));
    let Ok(raw) = std::fs::read(dir.join(".credentials.json")) else {
        return FetchOutcome::Error("No data: thiếu credential Claude".into());
    };
    let Ok(value) = serde_json::from_slice::<Value>(&raw) else {
        return FetchOutcome::Error("No data: credential Claude không hợp lệ".into());
    };
    if expired(&value, now_ms) {
        return FetchOutcome::Error("Phiên Claude Code đã hết hạn".into());
    }
    let Some(token) = value
        .pointer("/claudeAiOauth/accessToken")
        .and_then(Value::as_str)
    else {
        return FetchOutcome::Error("No data: thiếu access token Claude".into());
    };
    let Ok(client) = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(12))
        .build()
    else {
        return FetchOutcome::Error("Lỗi HTTP client".into());
    };
    let Ok(response) = client
        .get("https://api.anthropic.com/api/oauth/usage")
        .bearer_auth(token)
        .header("anthropic-beta", "oauth-2025-04-20")
        // Anthropic's /api/oauth/usage endpoint returns HTTP 429 for non-claude-code User-Agents.
        .header("User-Agent", claude_user_agent())
        .send()
    else {
        return FetchOutcome::Error("No data: lỗi kết nối Claude".into());
    };
    let status = response.status().as_u16();
    if status == 429 {
        let retry_after = parse_retry_after(
            response
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok()),
        );
        return FetchOutcome::RateLimited { retry_after };
    }
    if !response.status().is_success() {
        return FetchOutcome::Error(format!("No data: Claude HTTP {status}"));
    }
    let Ok(body) = response.json::<Value>() else {
        return FetchOutcome::Error("No data: JSON Claude không hợp lệ".into());
    };
    let limits = parse(&body);
    if limits.is_empty() {
        return FetchOutcome::Error("No data: Claude thiếu quota".into());
    }
    FetchOutcome::Ok(limits)
}

pub fn read() -> Provider {
    read_with_activity(&crate::activity::read("claude"), Utc::now())
}

pub fn read_with_activity(activity: &Activity, now_dt: DateTime<Utc>) -> Provider {
    read_sample(activity, now_dt).0
}

pub(crate) fn read_sample(activity: &Activity, now_dt: DateTime<Utc>) -> (Provider, Option<i64>) {
    let now = now_dt.timestamp();
    let mut cache = read_cache();
    let result = match decide_action(&cache, activity, now) {
        PollAction::SkipBackoff(retry_at) => {
            let msg = format_retry_msg(retry_at, now);
            provider_from_cached_error(&cache, &msg, now)
        }
        PollAction::UseFreshCache => provider_from_ok(cache.windows.clone()),
        PollAction::Fetch => match fetch_live(now_dt.timestamp_millis()) {
            FetchOutcome::Ok(limits) => {
                cache.windows = limits.clone();
                cache.last_ok_at = Some(now);
                cache.next_retry_at = None;
                cache.consecutive_429 = 0;
                cache.last_error = None;
                write_cache(&cache);
                provider_from_ok(limits)
            }
            FetchOutcome::RateLimited { retry_after } => {
                cache.consecutive_429 = cache.consecutive_429.saturating_add(1);
                let wait = backoff_secs(cache.consecutive_429, retry_after);
                let retry_at = now + wait;
                let msg = format_retry_msg(retry_at, now);
                cache.next_retry_at = Some(retry_at);
                cache.last_error = Some(msg.clone());
                write_cache(&cache);
                provider_from_cached_error(&cache, &msg, now)
            }
            FetchOutcome::Error(err) => {
                if cache.last_error.as_deref() != Some(&err) {
                    cache.last_error = Some(err.clone());
                    write_cache(&cache);
                }
                provider_from_cached_error(&cache, &err, now)
            }
        },
    };
    // Vẫn giữ lịch thử lại của API. Mỗi lần cập nhật đều có thể nhận mẫu
    // Desktop mới, kể cả lúc API đang chờ sau 429 hoặc chưa cài CLI.
    if result.stale {
        if let Some(local) = desktop::read(now_dt.timestamp_millis()) {
            return (local, None);
        }
    }
    (result, cache.last_ok_at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::activity::TempMetrics;

    fn sample_window(resets_at: &str) -> Limit {
        Limit {
            id: "session".into(),
            percent_remaining: 72.0,
            resets_at: Some(resets_at.into()),
        }
    }

    fn activity(working: bool, idle_seconds: Option<u64>, last_event_at: Option<String>) -> Activity {
        Activity {
            last_event_at,
            temp: working.then(|| "working".into()),
            temp_metrics: TempMetrics {
                idle_seconds,
                ..Default::default()
            },
            ..Default::default()
        }
    }

    #[test]
    fn parses_claude_cli_user_agent() {
        assert_eq!(
            parse_claude_version("2.1.346 (Claude Code)\n").as_deref(),
            Some("claude-code/2.1.346")
        );
        assert_eq!(parse_claude_version("unknown"), None);
    }

    #[test]
    fn adaptive_interval_and_reset_trigger() {
        let now = 1_700_000_000;
        let future = DateTime::from_timestamp(now + 3600, 0).unwrap().to_rfc3339();
        let past = DateTime::from_timestamp(now - 10, 0).unwrap().to_rfc3339();
        let ev_before_ok = DateTime::from_timestamp(now - 400, 0).unwrap().to_rfc3339();
        let ev_after_ok = DateTime::from_timestamp(now - 100, 0).unwrap().to_rfc3339();

        // Active (< 5m idle): 180s interval
        let cache = ClaudeCache {
            windows: vec![sample_window(&future)],
            last_ok_at: Some(now - 150),
            ..Default::default()
        };
        assert_eq!(
            decide_action(&cache, &activity(true, Some(10), Some(ev_after_ok.clone())), now),
            PollAction::UseFreshCache
        );
        let older_active = ClaudeCache {
            last_ok_at: Some(now - 180),
            ..cache.clone()
        };
        assert_eq!(
            decide_action(&older_active, &activity(true, Some(10), Some(ev_after_ok.clone())), now),
            PollAction::Fetch
        );

        // Idle (>= 5m) with new local event after last_ok: 600s interval
        let idle_after_new = ClaudeCache {
            windows: vec![sample_window(&future)],
            last_ok_at: Some(now - 450),
            ..Default::default()
        };
        assert_eq!(
            decide_action(&idle_after_new, &activity(false, Some(400), Some(ev_after_ok)), now),
            PollAction::UseFreshCache
        );
        let idle_600 = ClaudeCache {
            last_ok_at: Some(now - 600),
            ..idle_after_new
        };
        assert_eq!(
            decide_action(&idle_600, &activity(false, Some(400), None), now),
            PollAction::Fetch
        );

        // Quiet: idle >= 5m AND no new local event since last_ok -> 1800s interval
        let quiet_cache = ClaudeCache {
            windows: vec![sample_window(&future)],
            last_ok_at: Some(now - 350),
            ..Default::default()
        };
        assert_eq!(
            decide_action(&quiet_cache, &activity(false, Some(400), Some(ev_before_ok.clone())), now),
            PollAction::UseFreshCache
        );
        let ev_quiet = DateTime::from_timestamp(now - 2000, 0).unwrap().to_rfc3339();
        let quiet_1700 = ClaudeCache {
            last_ok_at: Some(now - 1700),
            ..quiet_cache.clone()
        };
        assert_eq!(
            decide_action(&quiet_1700, &activity(false, Some(2000), Some(ev_quiet)), now),
            PollAction::UseFreshCache
        );

        // Reset due overrides quiet interval once age >= 60s
        let reset_due = ClaudeCache {
            windows: vec![sample_window(&past)],
            last_ok_at: Some(now - 65),
            ..Default::default()
        };
        assert_eq!(
            decide_action(&reset_due, &activity(false, Some(600), None), now),
            PollAction::Fetch
        );
    }

    #[test]
    fn backoff_and_retry_after_bounds() {
        assert_eq!(parse_retry_after(Some("15")), Some(60));
        assert_eq!(parse_retry_after(Some("240")), Some(240));
        assert_eq!(parse_retry_after(Some("5000")), Some(900));
        assert_eq!(parse_retry_after(Some("invalid")), None);

        assert_eq!(backoff_secs(1, None), 180);
        assert_eq!(backoff_secs(2, None), 360);
        assert_eq!(backoff_secs(3, None), 600);
        assert_eq!(backoff_secs(4, None), 900);
        assert_eq!(backoff_secs(1, Some(240)), 240);

        let now = 1_700_000_000;
        let cache = ClaudeCache {
            next_retry_at: Some(now + 125),
            ..Default::default()
        };
        assert_eq!(
            decide_action(&cache, &activity(true, Some(5), None), now),
            PollAction::SkipBackoff(now + 125)
        );
        assert_eq!(
            decide_action(&cache, &activity(true, Some(5), None), now + 125),
            PollAction::Fetch
        );
    }

    #[test]
    fn cached_fallback_preserves_recent_windows_and_expires_old() {
        let now = 1_700_000_000;
        let future = DateTime::from_timestamp(now + 3600, 0).unwrap().to_rfc3339();
        let fresh_cache = ClaudeCache {
            windows: vec![sample_window(&future)],
            last_ok_at: Some(now - 300),
            ..Default::default()
        };
        let p = provider_from_cached_error(&fresh_cache, "Claude HTTP 429 · retry in 3m", now);
        assert!(p.stale);
        assert_eq!(p.windows.len(), 1);
        assert_eq!(p.quota_source.as_deref(), Some("cached"));
        assert_eq!(p.error.as_deref(), Some("Claude HTTP 429 · retry in 3m"));

        let expired_cache = ClaudeCache {
            last_ok_at: Some(now - 1801),
            ..fresh_cache
        };
        let missing = provider_from_cached_error(&expired_cache, "Claude HTTP 429 · retry in 3m", now);
        assert!(missing.stale);
        assert!(missing.windows.is_empty());
        assert_eq!(missing.error.as_deref(), Some("Claude HTTP 429 · retry in 3m"));
    }
}
