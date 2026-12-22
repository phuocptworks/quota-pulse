//! Kiểm thử qua API thư viện, chỉ dùng thư mục tạm và CLI giả.
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::{Child, Command};

fn launch(home: &Path, expected: &str) -> Child {
    Command::new(std::env::current_exe().unwrap())
        .env_clear()
        .env("HOME", home)
        .env("PATH", home)
        .env("QP_TEST_EXPECTED", expected)
        .args(["--exact", "isolated_read", "--ignored"])
        .spawn()
        .unwrap()
}

#[test]
#[ignore = "Chỉ chạy từ tiến trình thử với HOME riêng"]
fn isolated_read() {
    let Ok(expected) = std::env::var("QP_TEST_EXPECTED") else {
        return;
    };
    let provider = quota_pulse::providers::antigravity::read();
    if expected == "ok" {
        assert_eq!(provider.error, None);
        assert_eq!(provider.windows.len(), 2);
        assert!(!provider.stale);
    } else {
        assert!(provider.stale && provider.windows.is_empty() && provider.quota_source.is_none());
        assert!(provider.error.unwrap().contains(&expected));
    }
}

fn setup(home: &Path, enabled: bool) {
    fs::create_dir_all(home.join(".config/quota-pulse")).unwrap();
    fs::create_dir_all(home.join(".gemini/config")).unwrap();
    let id = if enabled { "antigravity" } else { "codex" };
    fs::write(
        home.join(".config/quota-pulse/settings.json"),
        serde_json::json!({"enabledProviders":[id]}).to_string(),
    )
    .unwrap();
    let bin = home.join("agy");
    fs::write(&bin,r#"#!/bin/sh
echo called >> "$HOME/calls"
if [ -e "$HOME/verify" ]; then
 echo 'VALIDATION_REQUIRED example.invalid/sensitive-value' >&2
 exit 1
fi
/bin/sleep 0.5
echo '{"command":{"data":{"groups":[{"name":"Gemini Models","buckets":[{"window":"5h","remaining_fraction":0.3},{"window":"weekly","remaining_fraction":0.5}]}]}}}'
"#).unwrap();
    fs::set_permissions(bin, fs::Permissions::from_mode(0o700)).unwrap();
}
#[test]
fn disabled_does_not_launch_cli() {
    let d = tempfile::tempdir().unwrap();
    setup(d.path(), false);
    assert!(launch(d.path(), "đã tắt").wait().unwrap().success());
    assert!(!d.path().join("calls").exists());
}

#[test]
#[ignore = "Cần Bubblewrap và quyền tạo namespace Linux"]
fn interprocess_lock_and_sign_in() {
    let d = tempfile::tempdir().unwrap();
    let h = d.path();
    setup(h, true);
    let count = || fs::read_to_string(h.join("calls")).unwrap().lines().count();
    let readers: Vec<_> = (0..5).map(|_| launch(h, "ok")).collect();
    for mut p in readers {
        assert!(p.wait().unwrap().success());
    }
    assert_eq!(count(), 1);
    fs::write(h.join("verify"), "").unwrap();
    for _ in 0..2 {
        assert!(launch(h, "xác minh").wait().unwrap().success())
    }
    assert_eq!(count(), 2);
    let raw = fs::read_to_string(h.join(".cache/quota-pulse/antigravity/sample.json")).unwrap();
    assert!(!raw.contains("sensitive-value"));
    fs::remove_file(h.join("verify")).unwrap();
    fs::write(h.join(".gemini/antigravity-unified-session"), "").unwrap();
    assert!(launch(h, "ok").wait().unwrap().success());
    assert_eq!(count(), 3);
}
