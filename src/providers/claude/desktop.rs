//! Claude Desktop ghi phần trăm đã dùng theo tổ chức, không có mốc reset.
use crate::{providers::limit, Provider};
use serde::Deserialize;
use serde_json::Value;
use std::{io::Read, path::Path};

const MAX_BYTES: u64 = 1024 * 1024;
// Desktop thường ghi mẫu mỗi 15 phút. Chừa thêm 5 phút nếu ghi chậm.
const MAX_AGE_MS: i64 = 20 * 60 * 1000;

#[derive(Deserialize)]
struct DesktopConfig {
    #[serde(rename = "lastActiveOrgUuid")]
    active_org: String,
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return None;
    }
    let file = std::fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > MAX_BYTES {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

pub(super) fn read(now_ms: i64) -> Option<Provider> {
    let root = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| crate::home().join(".config"));
    read_from(&root.join("Claude"), now_ms)
}

fn read_from(dir: &Path, now_ms: i64) -> Option<Provider> {
    let config: DesktopConfig = read_json(&dir.join("config.json"))?;
    let history: Value = read_json(&dir.join("plan-usage-history.json"))?;
    parse(&history, &config.active_org, now_ms)
}

fn parse(history: &Value, org: &str, now_ms: i64) -> Option<Provider> {
    if org.trim().is_empty() || history["version"].as_u64()? != 2 {
        return None;
    }
    // Chỉ dùng một mẫu, không ghép tuần từ tài khoản hoặc thời điểm khác.
    let (at, sample) = history["samples"]
        .as_array()?
        .iter()
        .filter(|s| s["org"].as_str() == Some(org))
        .filter_map(|s| Some((s["t"].as_i64()?, s)))
        .filter(|(t, _)| (0..=MAX_AGE_MS).contains(&now_ms.saturating_sub(*t)))
        .max_by_key(|(t, _)| *t)?;
    let windows: Vec<_> = [("session", "fh"), ("weekly", "sd")]
        .into_iter()
        .filter_map(|(id, key)| limit(id, sample["u"][key].as_f64()?, None))
        .collect();
    if windows.is_empty() {
        return None;
    }
    Some(Provider {
        quota_source: Some("desktop".into()),
        quota_sampled_at: Some(chrono::DateTime::from_timestamp_millis(at)?.to_rfc3339()),
        ..super::provider_from_ok(windows)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    const NOW: i64 = 1_800_000_000_000;

    #[test]
    fn newest_active_org_only_and_no_private_fields() {
        let history = json!({"version":2,"samples":[
            {"org":"other","t":NOW,"u":{"fh":99,"sd":100}},
            {"org":"active-org","t":NOW-10,"u":{"fh":9,"sd":13.5,"so":100}},
            {"org":"active-org","t":NOW-20,"u":{"fh":77,"sd":88}},
            {"org":"active-org","t":NOW+1,"u":{"fh":100}}
        ]});
        let p = parse(&history, "active-org", NOW).unwrap();
        assert_eq!(p.quota_source.as_deref(), Some("desktop"));
        assert_eq!(p.windows.len(), 2);
        assert_eq!(p.windows[0].percent_remaining, 91.);
        assert_eq!(p.windows[1].percent_remaining, 86.5);
        assert!(p.windows.iter().all(|w| w.resets_at.is_none()));
        assert!(!p.stale && p.error.is_none());
        assert_eq!(
            chrono::DateTime::parse_from_rfc3339(p.quota_sampled_at.as_ref().unwrap())
                .unwrap()
                .timestamp_millis(),
            NOW - 10
        );
        assert!(!serde_json::to_string(&p).unwrap().contains("active-org"));
        assert!(parse(&history, "missing", NOW).is_none());
        assert!(parse(&history, "", NOW).is_none());
    }

    #[test]
    fn partial_and_boundary_samples() {
        let mut history = json!({"version":2,"samples":[
            {"org":"org","t":NOW-1,"u":{"fh":33,"sd":77}},
            {"org":"org","t":NOW,"u":{"fh":101,"sd":0}}
        ]});
        let p = parse(&history, "org", NOW + MAX_AGE_MS).unwrap();
        assert_eq!(p.windows.len(), 1);
        assert_eq!(p.windows[0].id, "weekly");
        assert_eq!(p.windows[0].percent_remaining, 100.);
        assert!(parse(&history, "org", NOW + MAX_AGE_MS + 1).is_none());
        assert!(parse(&history, "org", NOW - 2).is_none());
        history["samples"][1]["u"] = json!({"fh":100,"sd":null});
        let p = parse(&history, "org", NOW).unwrap();
        assert_eq!(p.windows[0].percent_remaining, 0.);
        history["samples"][1]["u"] = json!({"fh":-1,"sd":"13"});
        assert!(parse(&history, "org", NOW).is_none());
        history["version"] = json!(3);
        assert!(parse(&history, "org", NOW - 1).is_none());
    }

    #[test]
    fn missing_partial_oversize_and_org_switch() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let config = dir.join("config.json");
        let history = dir.join("plan-usage-history.json");
        let read = || read_from(dir, NOW);
        assert!(read().is_none());
        fs::write(&config, r#"{"lastActiveOrgUuid":"a"}"#).unwrap();
        fs::write(&history, "{").unwrap();
        assert!(read().is_none());
        fs::write(
            &history,
            json!({"version":2,"samples":[{"org":"a","t":NOW,"u":{"fh":7}}]}).to_string(),
        )
        .unwrap();
        assert!(read().is_some());
        fs::write(&config, r#"{"lastActiveOrgUuid":"b"}"#).unwrap();
        assert!(read().is_none());
        fs::write(&config, r#"{"lastActiveOrgUuid":"a"}"#).unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(&history)
            .unwrap()
            .set_len(MAX_BYTES + 1)
            .unwrap();
        assert!(read().is_none());
    }
}
