use super::*;
use std::os::unix::fs::PermissionsExt;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Barrier,
};

fn fixture() -> String {
    serde_json::json!({"status":"SUCCESS","command":{"data":{"groups":[{"name":"Gemini Models","buckets":[{"window":"5h","remaining_fraction":0},{"window":"weekly","remaining_fraction":1}]}]}}}).to_string()
}

#[test]
fn settings_preserve_existing_choices() {
    for i in [60, 120, 180] {
        let s: crate::AppSettings =
            serde_json::from_value(serde_json::json!({"refreshIntervalSec":i})).unwrap();
        assert_eq!(s.sanitized().refresh_interval_sec, i);
    }
    assert_eq!(crate::AppSettings::default().refresh_interval_sec, 60);
}

#[test]
fn distinguishes_errors_and_limits_retries() {
    assert_eq!(classify(b"403 PERMISSION_DENIED").0, Failure::Other);
    assert_eq!(classify(b"403 VALIDATION_REQUIRED").0, Failure::Verify);
    assert_eq!(
        classify(b"Verify your account to continue.").0,
        Failure::Verify
    );
    assert_eq!(
        classify(b"HTTP 429\nRetry-After: 760"),
        (Failure::Rate, Some(760))
    );
    assert_eq!(classify(b"connection reset").0, Failure::Network);
    assert_eq!(classify(b"code 1429").0, Failure::Other);
    assert_eq!(cooldown(Some(Failure::Rate), 0, Some(760)), 760);
    assert_eq!(cooldown(Some(Failure::Rate), 0, None), 120);
    assert_eq!(cooldown(Some(Failure::Network), 1, None), 240);
    assert_eq!(cooldown(Some(Failure::Timeout), 255, None), 240);
    assert_eq!(cooldown(None, 255, None), 0);
}

#[test]
fn verification_pause_session_switch_disable_and_recovery() {
    let dir = tempfile::tempdir().unwrap();
    let d = dir.path();
    let first = || Some(UNIX_EPOCH);
    let next = || Some(UNIX_EPOCH + Duration::from_secs(1));
    let blocked = || (Err(Failure::Verify), None);
    assert_eq!(
        coordinated(d, true, first, blocked).unwrap_err(),
        Failure::Verify
    );
    assert_eq!(
        coordinated(d, true, first, || panic!()).unwrap_err(),
        Failure::Verify
    );
    let success = || (Ok(parse(&fixture()).unwrap()), None);
    assert!(coordinated(d, true, next, success).is_ok());
    assert_eq!(
        coordinated(d, true, next, blocked).unwrap_err(),
        Failure::Verify
    );
    assert_eq!(
        coordinated(d, false, next, || panic!()).unwrap_err(),
        Failure::Disabled
    );
    assert!(!d.join("sample.json").exists());
    assert!(coordinated(d, true, next, success).is_ok());
    let calls = AtomicUsize::new(0);
    assert_eq!(
        coordinated(
            d,
            true,
            || if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                first()
            } else {
                next()
            },
            success
        )
        .unwrap_err(),
        Failure::Changed
    );
}

#[test]
fn backoff_expires_and_resets_after_success() {
    let root = tempfile::tempdir().unwrap();
    let d = root.path();
    let path = d.join("sample.json");
    fs::write(&path, b"bad").unwrap();
    for delay in [120, 240, 480, 960, 1800, 1800] {
        assert_eq!(
            coordinated(d, true, || None, || (Err(Failure::Rate), None)).unwrap_err(),
            Failure::Rate
        );
        let mut r = load(&path).unwrap();
        assert_eq!(r.delay, delay);
        assert_eq!(
            coordinated(d, true, || None, || panic!()).unwrap_err(),
            Failure::Rate
        );
        r.finished -= delay * 1_000_000_000;
        save(&path, &r).unwrap();
    }
    assert!(coordinated(d, true, || None, || (Ok(parse(&fixture()).unwrap()), None)).is_ok());
    assert_eq!(load(&path).unwrap().delay, 0);
}

#[test]
fn concurrent_requests_share_only_the_inflight_sample() {
    let dir = tempfile::tempdir().unwrap();
    let d = dir.path();
    let calls = AtomicUsize::new(0);
    let barrier = Barrier::new(8);
    std::thread::scope(|s| {
        for _ in 0..8 {
            s.spawn(|| {
                barrier.wait();
                let r = coordinated(
                    d,
                    true,
                    || None,
                    || {
                        calls.fetch_add(1, Ordering::SeqCst);
                        std::thread::sleep(Duration::from_millis(200));
                        (Ok(parse(&fixture()).unwrap()), None)
                    },
                )
                .unwrap();
                assert_eq!(r.len(), 2)
            });
        }
    });
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(
        coordinated(d, true, || None, || (Err(Failure::Other), None)).unwrap_err(),
        Failure::Other
    );
}

fn fake(home: &Path, script: &str, timeout: Duration) -> (Sample, Option<u64>) {
    let bin = home.join("agy");
    fs::write(&bin, format!("#!/bin/sh\nset -eu\n{script}\n")).unwrap();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
    run(&bin, home, timeout)
}

#[test]
fn no_unsandboxed_fallback() {
    let d = tempfile::tempdir().unwrap();
    let h = d.path();
    fs::create_dir_all(h.join(".gemini/config")).unwrap();
    let bin = h.join("agy");
    fs::write(&bin, "#!/bin/sh\necho called > \"$HOME/undesired\"\n").unwrap();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
    // CLI và HOME đều hợp lệ; chỉ đường dẫn sandbox cố ý không tồn tại.
    let sandbox = h.join("missing-bwrap");
    assert!(!sandbox.exists());
    let r = run_with_sandbox(&bin, h, TIMEOUT, &sandbox);
    assert_eq!(r.0.unwrap_err(), Failure::Isolation);
    assert!(!h.join("undesired").exists());
    // Đối chứng: CLI giả thực sự chạy được và để lại dấu nếu bị gọi trực tiếp.
    assert!(Command::new(&bin)
        .env("HOME", h)
        .status()
        .unwrap()
        .success());
    assert!(h.join("undesired").exists());
}

#[test]
#[ignore = "Cần Bubblewrap và quyền tạo namespace Linux"]
fn sandbox_and_process_lifetime() {
    let d = tempfile::tempdir().unwrap();
    let h = d.path();
    let cfg = h.join(".gemini/config");
    fs::create_dir_all(cfg.join("plugins/example")).unwrap();
    fs::write(cfg.join("mcp_config.json"), b"private").unwrap();
    let script = format!(
        r#"test ! -e "$HOME/.gemini/config/mcp_config.json"
test ! -e "$HOME/.gemini/config/plugins/example"
test "$BROWSER" = /bin/false
test "$1" = -p
test "$2" = /usage
test -z "$(ls -A)"
echo '{}'"#,
        fixture()
    );
    let r = fake(h, &script, TIMEOUT).0.unwrap();
    let decimal = fixture().replace("remaining_fraction\":0", "remaining_fraction\":0.429");
    assert!(fake(h, &format!("echo '{decimal}'"), TIMEOUT).0.is_ok());
    assert_eq!(r[0].percent_remaining, 0.);
    assert_eq!(r[1].percent_remaining, 100.);
    assert_eq!(fs::read(cfg.join("mcp_config.json")).unwrap(), b"private");
    for (cmd, expected) in [
        ("exec 1>&- 2>&-; sleep 9", Failure::Timeout),
        ("(sleep 1; touch \"$HOME/leak\") & wait", Failure::Timeout),
        ("head -c 131073 /dev/zero", Failure::Oversize),
        ("head -c 131073 /dev/zero >&2", Failure::Oversize),
        (
            "echo 'VALIDATION_REQUIRED https://example.invalid/secret' >&2; exit 1",
            Failure::Verify,
        ),
        ("echo 429 >&2;exit 1", Failure::Rate),
        ("echo bad", Failure::Invalid),
        (r#"echo '{"remaining_fraction":0.429}'"#, Failure::Invalid),
        (
            r#"echo '{"remaining_fraction":0.429}'; echo 'HTTP 429' >&2; exit 1"#,
            Failure::Rate,
        ),
        (
            r#"echo '{"remaining_fraction":0.429}'; echo VALIDATION_REQUIRED >&2"#,
            Failure::Verify,
        ),
        (r#"echo '{"error":{"code":429}}'"#, Failure::Rate),
        // Treo sau khi đã báo lý do: giữ 429 và xác minh, lỗi kết nối vẫn là Timeout.
        ("echo 'HTTP 429' >&2; sleep 9", Failure::Rate),
        ("echo 'HTTP 429'; sleep 9", Failure::Rate),
        ("echo VALIDATION_REQUIRED >&2; sleep 9", Failure::Verify),
        ("echo 'connection reset' >&2; sleep 9", Failure::Timeout),
        (
            r#"echo '{"remaining_fraction":0.429}'; sleep 9"#,
            Failure::Timeout,
        ),
    ] {
        let started = Instant::now();
        let (r, _) = fake(h, cmd, Duration::from_millis(450));
        assert_eq!(r.unwrap_err(), expected, "{cmd}");
        assert!(started.elapsed() < Duration::from_secs(2));
    }
    let hung = "printf 'HTTP 429\\nRetry-After: 355\\n' >&2; sleep 9";
    let (r, hint) = fake(h, hung, Duration::from_millis(450));
    assert_eq!((r.unwrap_err(), hint), (Failure::Rate, Some(355)));
    std::thread::sleep(Duration::from_secs(1));
    assert!(!h.join("leak").exists());
}

#[test]
#[ignore = "Chạy tăng tốc với 1.440 lượt CLI giả, cần Bubblewrap"]
fn accelerated_polling() {
    let root = tempfile::tempdir().unwrap();
    let h = root.path();
    fs::create_dir_all(h.join(".gemini/config")).unwrap();
    let script = format!("echo '{}'", fixture());
    let bin = h.join("agy");
    fake(h, &script, TIMEOUT).0.unwrap();
    let d = h.join("state");
    let fds = || fs::read_dir("/proc/self/fd").unwrap().count();
    let before = fds();
    let mut launches = 0;
    for _ in 0..1440 {
        let r = coordinated(
            &d,
            true,
            || None,
            || {
                launches += 1;
                run(&bin, h, TIMEOUT)
            },
        )
        .unwrap();
        assert_eq!(r.len(), 2);
    }
    assert_eq!(launches, 1440);
    assert_eq!(fs::read_dir(d).unwrap().count(), 2);
    assert!(fds() <= before + 1);
}

#[test]
fn session_identity_transitions_are_conservative() {
    for (before, after, expected) in [
        (Some("mtime:1"), Some("missing"), false),
        (Some("missing"), Some("mtime:1"), false),
        (Some("mtime:1"), Some("mtime:2"), false),
        (Some("mtime:2"), Some("mtime:1"), false),
        (Some("mtime:1"), Some("mtime:1"), true),
        (Some("missing"), Some("missing"), true),
        (None, Some("missing"), false),
        (None, None, false),
        (Some("mtime:1"), None, false),
    ] {
        assert_eq!(
            same_session(before, after),
            expected,
            "{before:?} -> {after:?}"
        );
    }
}

#[test]
fn timeout_cooldown_at_sixty_second_polling() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("sample.json");
    assert_eq!(
        coordinated(root.path(), true, || None, || (Err(Failure::Timeout), None)).unwrap_err(),
        Failure::Timeout
    );
    let mut r = load(&path).unwrap();
    assert_eq!(r.delay, 55);
    r.finished -= 54 * 1_000_000_000;
    save(&path, &r).unwrap();
    assert_eq!(
        coordinated(
            root.path(),
            true,
            || None,
            || panic!("Không gọi lại ở mốc 54 giây")
        )
        .unwrap_err(),
        Failure::Timeout
    );
    r.finished -= 1 * 1_000_000_000;
    save(&path, &r).unwrap();
    assert!(coordinated(
        root.path(),
        true,
        || None,
        || (Ok(parse(&fixture()).unwrap()), None)
    )
    .is_ok());
    assert_eq!(load(&path).unwrap().delay, 0);
}

#[test]
fn rate_classification_does_not_treat_quota_numbers_as_status() {
    for text in [
        "0.429",
        "{\"remaining_fraction\":0.429}",
        "{\"remaining_fraction\":429}",
        "HTTP 429.5",
        "code 1429",
    ] {
        assert_eq!(classify(text.as_bytes()).0, Failure::Other, "{text}");
    }
    for text in [
        "429",
        "HTTP 429",
        "request failed: HTTP 429",
        "HTTP/1.1 429 Too Many Requests",
        "{\"error\":{\"code\":429}}",
        "rate_limit_exceeded",
    ] {
        assert_eq!(classify(text.as_bytes()).0, Failure::Rate, "{text}");
    }
}

#[test]
fn timeout_backoff_contract() {
    for (attempt, delay) in [55, 55, 55, 55, 240, 240].into_iter().enumerate() {
        assert_eq!(cooldown(Some(Failure::Timeout), attempt as u8, None), delay);
    }
    assert_eq!(cooldown(Some(Failure::Timeout), 0, Some(999)), 55);
    assert_eq!(cooldown(Some(Failure::Rate), 0, Some(999)), 999);
    assert_eq!(cooldown(Some(Failure::Network), 0, None), 120);
    assert_eq!(cooldown(Some(Failure::Verify), 0, None), 900);
}

#[test]
fn timeout_repeated_and_reset() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("sample.json");
    for (i, delay) in [55, 55, 55, 55, 240, 240].into_iter().enumerate() {
        assert_eq!(
            coordinated(root.path(), true, || None, || (Err(Failure::Timeout), None)).unwrap_err(),
            Failure::Timeout
        );
        let mut r = load(&path).unwrap();
        assert_eq!((r.retries, r.delay), (i as u8, delay));
        r.finished -= (delay - 1) * 1_000_000_000;
        save(&path, &r).unwrap();
        assert_eq!(
            coordinated(root.path(), true, || None, || panic!("Cooldown chưa hết")).unwrap_err(),
            Failure::Timeout
        );
        r.finished -= 1_000_000_000;
        save(&path, &r).unwrap();
    }
    assert!(coordinated(
        root.path(),
        true,
        || None,
        || (Ok(parse(&fixture()).unwrap()), None)
    )
    .is_ok());
    assert_eq!(load(&path).unwrap().retries, 0);
    coordinated(root.path(), true, || None, || (Err(Failure::Timeout), None)).unwrap_err();
    assert_eq!(load(&path).unwrap().delay, 55);
}
