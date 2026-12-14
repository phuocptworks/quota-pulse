//! Chạy binary bằng HOME tạm, không gọi CLI hay dịch vụ của người dùng.
use serde_json::{json, Value};
use std::{fs, path::Path, process::Command};

fn snapshot(root: &Path) -> Value {
    let out = Command::new(env!("CARGO_BIN_EXE_quota-pulse"))
        .env_clear()
        .env("HOME", root)
        .env("PATH", root.join("empty"))
        .env("XDG_CONFIG_HOME", root.join("config"))
        .arg("--snapshot")
        .output()
        .unwrap();
    assert!(out.status.success());
    serde_json::from_slice::<Value>(&out.stdout).unwrap()["providerQuotas"]["claude"].take()
}

#[test]
fn desktop_without_cli_then_during_persisted_backoff() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let dir = root.join("config/Claude");
    fs::create_dir_all(&dir).unwrap();
    let now = chrono::Utc::now();
    fs::write(dir.join("config.json"), r#"{"lastActiveOrgUuid":"active"}"#).unwrap();
    let history = dir.join("plan-usage-history.json");
    let update = |used| {
        fs::write(
            &history,
            json!({"version":2,"samples":[
                {"org":"active","t":now.timestamp_millis(),"u":{"fh":used,"sd":15}}
            ]})
            .to_string(),
        )
        .unwrap();
    };
    update(18);
    let p = snapshot(root);
    assert_eq!(p["quotaSource"], "desktop");
    assert_eq!(p["windows"][0]["percentRemaining"], 82.0);
    assert!(p["windows"][0]["resetsAt"].is_null());
    assert_eq!(p["stale"], false);
    assert!(p["error"].is_null());

    let cache = root.join(".cache/quota-pulse/claude-cache.json");
    let cached = json!({
        "nextRetryAt":now.timestamp()+600,"consecutive429":3,
        "lastOkAt":now.timestamp()-900,
        "windows":[{"id":"session","percentRemaining":99.0,"resetsAt":null}]
    });
    fs::write(&cache, cached.to_string()).unwrap();
    update(25);
    let p = snapshot(root);
    assert_eq!(p["quotaSource"], "desktop");
    assert_eq!(p["windows"][0]["percentRemaining"], 75.0);
    assert_eq!(fs::read_to_string(&cache).unwrap(), cached.to_string());

    fs::write(&history, "{").unwrap();
    let fallback = snapshot(root);
    assert_eq!(fallback["quotaSource"], "cached");
    assert_eq!(fallback["stale"], true);
    assert!(fallback["error"].as_str().unwrap().contains("429"));
}

#[test]
fn expired_cli_skips_network_and_valid_api_cache_keeps_reset() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    fs::create_dir_all(root.join(".claude")).unwrap();
    fs::write(
        root.join(".claude/.credentials.json"),
        r#"{"claudeAiOauth":{"expiresAt":1}}"#,
    )
    .unwrap();
    let p = snapshot(root);
    assert!(p["windows"].as_array().unwrap().is_empty());
    assert!(p["error"].as_str().unwrap().contains("hết hạn"));

    let now = chrono::Utc::now();
    let reset = (now + chrono::Duration::hours(1)).to_rfc3339();
    let cache = root.join(".cache/quota-pulse/claude-cache.json");
    fs::write(
        cache,
        json!({
            "lastOkAt":now.timestamp(),
            "windows":[{"id":"session","percentRemaining":80.0,"resetsAt":reset}]
        })
        .to_string(),
    )
    .unwrap();
    let p = snapshot(root);
    assert_eq!(p["windows"][0]["resetsAt"], reset);
    assert!(p["quotaSampledAt"].is_null());
    assert_eq!(p["stale"], false);
}
