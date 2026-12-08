//! Đọc quota Antigravity qua CLI chính thức `agy -p "/usage" --output-format json`.
use crate::{Limit, Provider};
use chrono::DateTime;
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(15);
const MAX_STDOUT_BYTES: u64 = 128 * 1024;
const EPOCH_SENTINEL_FLOOR_SECS: i64 = 86_400;

pub fn read() -> Provider {
    // Không giữ mẫu cũ: mỗi lần lỗi đều tạo Provider mới với windows rỗng.
    match fetch() {
        Ok(windows) => {
            let mut provider = Provider::missing("Antigravity · Gemini Models", "");
            provider.windows = windows;
            provider.error = None;
            provider.stale = false;
            provider.quota_source = Some("cli.usage".into());
            provider
        }
        Err(reason) => Provider::missing("Antigravity", &format!("No data: {reason}")),
    }
}

pub fn parse(raw: &str) -> Result<Vec<Limit>, String> {
    let value: Value =
        serde_json::from_str(raw).map_err(|_| "JSON từ agy /usage không hợp lệ".to_owned())?;
    if let Some(status) = value.get("status").and_then(Value::as_str) {
        if !status.eq_ignore_ascii_case("SUCCESS") {
            return Err("agy /usage trả trạng thái lỗi".into());
        }
    }
    let groups = value
        .pointer("/command/data/groups")
        .and_then(Value::as_array)
        .ok_or_else(|| "agy /usage thiếu command.data.groups".to_owned())?;

    let mut matched = groups.iter().filter(|group| {
        group
            .get("name")
            .and_then(Value::as_str)
            .is_some_and(|name| name.trim().eq_ignore_ascii_case("Gemini Models"))
    });
    let gemini = matched
        .next()
        .ok_or_else(|| "agy /usage thiếu nhóm Gemini Models".to_owned())?;
    if matched.next().is_some() {
        return Err("agy /usage trùng nhóm Gemini Models".into());
    }

    let buckets = gemini
        .get("buckets")
        .and_then(Value::as_array)
        .ok_or_else(|| "nhóm Gemini Models thiếu buckets".to_owned())?;

    let mut session: Option<Limit> = None;
    let mut weekly: Option<Limit> = None;

    for bucket in buckets {
        let window_kind = bucket.get("window").and_then(Value::as_str);
        let bucket_id = bucket.get("id").and_then(Value::as_str);
        let slot = match (window_kind, bucket_id) {
            (Some("5h"), _) | (_, Some("gemini-5h")) => &mut session,
            (Some("weekly"), _) | (_, Some("gemini-weekly")) => &mut weekly,
            _ => continue,
        };
        if slot.is_some() {
            return Err("agy /usage trùng cửa sổ quota Gemini Models".into());
        }
        let fraction = bucket
            .get("remaining_fraction")
            .and_then(Value::as_f64)
            .ok_or_else(|| "bucket thiếu remaining_fraction".to_owned())?;
        if !fraction.is_finite() || !(0.0..=1.0).contains(&fraction) {
            return Err("remaining_fraction nằm ngoài khoảng [0, 1]".into());
        }
        let resets_at = parse_reset_time(bucket.get("reset_time").and_then(Value::as_str))?;
        let id = if matches!(window_kind, Some("5h")) || matches!(bucket_id, Some("gemini-5h")) {
            "session"
        } else {
            "weekly"
        };
        *slot = Some(Limit {
            id: id.into(),
            percent_remaining: (fraction * 100.0).clamp(0.0, 100.0),
            resets_at,
        });
    }

    let session = session.ok_or_else(|| "thiếu cửa sổ 5 giờ của Gemini Models".to_owned())?;
    let weekly = weekly.ok_or_else(|| "thiếu cửa sổ tuần của Gemini Models".to_owned())?;
    Ok(vec![session, weekly])
}

fn parse_reset_time(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let parsed = DateTime::parse_from_rfc3339(text)
        .map_err(|_| "reset_time không phải RFC3339 hợp lệ".to_owned())?;
    if parsed.timestamp() <= EPOCH_SENTINEL_FLOOR_SECS {
        return Ok(None);
    }
    Ok(Some(parsed.to_utc().to_rfc3339()))
}

fn resolve_agy_binary() -> Option<PathBuf> {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("agy");
            if is_executable(&candidate) {
                return Some(candidate);
            }
        }
    }
    let fallbacks = [
        crate::home().join(".local/bin/agy"),
        PathBuf::from("/usr/local/bin/agy"),
    ];
    fallbacks.into_iter().find(|p| is_executable(p))
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && (meta.permissions().mode() & 0o111 != 0))
        .unwrap_or(false)
}

fn fetch() -> Result<Vec<Limit>, String> {
    let bin = resolve_agy_binary()
        .ok_or_else(|| "không tìm thấy CLI agy trong PATH hoặc ~/.local/bin".to_owned())?;
    let mut child = Command::new(bin)
        .args(["-p", "/usage", "--output-format", "json"])
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "không chạy được CLI agy".to_owned())?;

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| "không đọc được stdout của agy".to_owned())?;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let res = stdout
            .by_ref()
            .take(MAX_STDOUT_BYTES + 1)
            .read_to_end(&mut buf)
            .map(|_| buf);
        let _ = tx.send(res);
    });

    let bytes = match rx.recv_timeout(TIMEOUT) {
        Ok(Ok(data)) => data,
        Ok(Err(_)) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("lỗi đọc stdout từ agy /usage".into());
        }
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("agy /usage quá thời gian chờ".into());
        }
    };

    let status = child
        .wait()
        .map_err(|_| "không lấy được mã thoát của agy".to_owned())?;
    if !status.success() {
        return Err("agy /usage thoát lỗi hoặc chưa đăng nhập".into());
    }
    if bytes.len() as u64 > MAX_STDOUT_BYTES {
        return Err("đầu ra agy /usage vượt giới hạn kích thước".into());
    }
    let text = String::from_utf8(bytes)
        .map_err(|_| "đầu ra agy /usage không phải UTF-8 hợp lệ".to_owned())?;
    parse(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_json(five_h: f64, weekly: f64, reset_5h: &str, reset_weekly: &str) -> String {
        serde_json::json!({
            "conversation_id": "",
            "status": "SUCCESS",
            "command": {
                "name": "usage",
                "data": {
                    "groups": [
                        {
                            "name": "Gemini Models",
                            "buckets": [
                                {
                                    "id": "gemini-weekly",
                                    "window": "weekly",
                                    "remaining_fraction": weekly,
                                    "reset_time": reset_weekly
                                },
                                {
                                    "id": "gemini-5h",
                                    "window": "5h",
                                    "remaining_fraction": five_h,
                                    "reset_time": reset_5h
                                }
                            ]
                        },
                        {
                            "name": "Claude and GPT models",
                            "buckets": [
                                {
                                    "id": "3p-weekly",
                                    "window": "weekly",
                                    "remaining_fraction": 1.0,
                                    "reset_time": "1970-01-01T00:00:00Z"
                                }
                            ]
                        }
                    ]
                }
            }
        })
        .to_string()
    }

    #[test]
    fn parses_gemini_windows_and_preserves_zero_and_rfc3339() {
        let raw = sample_json(
            0.0,
            0.7679694,
            "1970-01-01T00:00:00Z",
            "2026-12-13T01:01:04Z",
        );
        let windows = parse(&raw).unwrap();
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[0].id, "session");
        assert_eq!(windows[0].percent_remaining, 0.0);
        assert_eq!(windows[0].resets_at, None);
        assert_eq!(windows[1].id, "weekly");
        assert!((windows[1].percent_remaining - 76.79694).abs() < 1e-4);
        assert_eq!(
            windows[1].resets_at.as_deref(),
            Some("2026-12-13T01:01:04+00:00")
        );
    }

    #[test]
    fn rejects_invalid_status_out_of_range_and_missing_window() {
        assert!(parse(r#"{"status":"ERROR","command":{"data":{"groups":[]}}}"#).is_err());
        let bad_frac = sample_json(1.2, 0.5, "2026-12-08T06:29:53Z", "2026-12-13T01:01:04Z");
        assert!(parse(&bad_frac).is_err());
        let missing_5h = serde_json::json!({
            "status": "SUCCESS",
            "command": {
                "data": {
                    "groups": [{
                        "name": "Gemini Models",
                        "buckets": [{
                            "id": "gemini-weekly",
                            "window": "weekly",
                            "remaining_fraction": 0.8,
                            "reset_time": "2026-12-13T01:01:04Z"
                        }]
                    }]
                }
            }
        })
        .to_string();
        assert!(parse(&missing_5h).is_err());
    }
}
