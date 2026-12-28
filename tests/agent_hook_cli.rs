// Chạy đúng dòng lệnh ghi vào cấu hình qua /bin/sh, với HOME tạm.
use quota_pulse::hooks::{command, Agent};
use std::{
    fs,
    io::Write,
    os::unix::fs::PermissionsExt,
    path::Path,
    process::{Command, Output, Stdio},
    time::{Duration, Instant},
};

const BINARY: &str = env!("CARGO_BIN_EXE_quota-pulse");

fn run(mut process: Command, home: &Path, input: &[u8]) -> Output {
    let mut child = process
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", home)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    child.wait_with_output().unwrap()
}

fn shell(home: &Path, line: &str, input: &[u8]) -> Output {
    let mut process = Command::new("/bin/sh");
    process.args(["-c", line]);
    run(process, home, input)
}

fn assert_quiet(out: Output, agent: Agent, case: &str) {
    assert_eq!(out.status.code(), Some(0), "{case}");
    let expected = if agent == Agent::Antigravity {
        "{}\n"
    } else {
        ""
    };
    assert_eq!(String::from_utf8_lossy(&out.stdout), expected, "{case}");
    assert!(out.stderr.is_empty(), "{case}");
}

fn script(path: &Path, body: &str) {
    fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn missing_broken_or_failing_helper_is_silent() {
    let dir = tempfile::tempdir().unwrap();
    let helper = dir.path().join("agent-hook-v1");
    let path = helper.to_str().unwrap();
    // Đầu vào lớn hơn bộ đệm pipe: bên ghi không được gặp lỗi.
    let input = vec![b'x'; 512 * 1024];
    for agent in Agent::ALL {
        let line = command(path, agent);
        assert!(line.contains("agent-hook-v1 --hook"));
        let _ = fs::remove_file(&helper);
        assert_quiet(shell(dir.path(), &line, &input), agent, "thiếu helper");
        fs::write(&helper, "không chạy được").unwrap();
        assert_quiet(shell(dir.path(), &line, &input), agent, "không có quyền chạy");
        script(&helper, "cat >/dev/null; echo rác; echo lỗi >&2; exit 7");
        assert_quiet(shell(dir.path(), &line, &input), agent, "helper lỗi");
        script(&helper, "kill -SEGV $$");
        assert_quiet(shell(dir.path(), &line, b"{}"), agent, "helper chết");
        fs::remove_file(&helper).unwrap();
        fs::write(&helper, [0x7f, b'E', b'L', b'F', 0]).unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o755)).unwrap();
        assert_quiet(shell(dir.path(), &line, b"{}"), agent, "binary hỏng");
    }
}

#[test]
fn installed_line_runs_the_real_binary() {
    let dir = tempfile::tempdir().unwrap();
    let helper = dir.path().join("agent-hook-v1");
    std::os::unix::fs::symlink(BINARY, &helper).unwrap();
    let cache = dir.path().join(".cache/quota-pulse");
    fs::create_dir_all(&cache).unwrap();
    let now = chrono::Utc::now();
    let at = |secs: i64| (now + chrono::Duration::seconds(secs)).to_rfc3339();
    let snapshot = serde_json::json!({"schemaVersion":1,"updatedAt":now.to_rfc3339(),
        "providerQuotas":{"antigravity":{"providerLabel":"a","error":null,"stale":false,
            "quotaSampledAt":now.to_rfc3339(),"activity":quota_pulse::activity::Activity::default(),
            "windows":[{"id":"session","percentRemaining":12.0,"resetsAt":at(2400)},
                {"id":"weekly","percentRemaining":50.0,"resetsAt":at(360_000)}]}}});
    fs::write(cache.join("snapshot.json"), snapshot.to_string()).unwrap();
    for agent in Agent::ALL {
        let line = command(helper.to_str().unwrap(), agent);
        let input = match agent {
            Agent::Antigravity => r#"{"hookEventName":"PreInvocation","conversationId":"c"}"#,
            _ => r#"{"hook_event_name":"UserPromptSubmit","session_id":"c"}"#,
        };
        let out = shell(dir.path(), &line, input.as_bytes());
        assert_eq!(out.status.code(), Some(0));
        assert!(out.stderr.is_empty());
        let text = String::from_utf8(out.stdout).unwrap();
        assert!(text.contains("Quota Pulse: "), "{agent:?}: {text}");
        // Lượt sau cùng nội dung thì im.
        assert_quiet(shell(dir.path(), &line, input.as_bytes()), agent, "lặp");
        assert_quiet(shell(dir.path(), &line, b"not json"), agent, "stdin hỏng");
        assert_quiet(shell(dir.path(), &line, &vec![b'{'; 3 << 20]), agent, "stdin lớn");
    }
    // Không tạo DB hay ghi snapshot.
    assert!(!cache.join("usage.sqlite").exists());
    for name in ["nobody", ""] {
        let mut process = Command::new(BINARY);
        process.args(["--hook", name]);
        // Tên lạ thì thoát ngay, không đọc stdin. Ghi vào đó có lúc gặp BrokenPipe nên để trống.
        let out = run(process, dir.path(), b"");
        assert!(out.status.success() && out.stdout.is_empty() && out.stderr.is_empty());
    }
}

#[test]
fn open_stdin_does_not_hang_the_hook() {
    let dir = tempfile::tempdir().unwrap();
    let started = Instant::now();
    let mut child = Command::new(BINARY)
        .args(["--hook", "antigravity"])
        .env("HOME", dir.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    // Giữ stdin mở, không gửi gì.
    let _stdin = child.stdin.take().unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    assert_eq!(out.stdout, b"{}\n");
    assert!(started.elapsed() < Duration::from_secs(2));
}
