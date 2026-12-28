use serde_json::{json, Value};
use std::{fs, io::Write};
fn run(root: &std::path::Path) -> Value {
    let args = [
        "--from",
        "2026-12-07",
        "--to",
        "2026-12-08",
        "--offset",
        "420",
        "--codex-root",
        root.to_str().unwrap(),
        "--claude-root",
        root.join("claude").to_str().unwrap(),
        "--anti-root",
        root.join("anti").to_str().unwrap(),
        "--cache",
        root.join("cache/index.json").to_str().unwrap(),
    ]
    .map(String::from);
    serde_json::from_str(&quota_pulse::reports::run(&args).unwrap()).unwrap()
}
fn event(n: u64, at: &str) -> String {
    json!({"type":"event_msg","timestamp":at,"payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":n,"output_tokens":0}}}}).to_string()+"\n"
}
#[test]
fn append_pending_rotate_reset_and_local_dates() {
    let dir = tempfile::tempdir().unwrap();
    let r = dir.path();
    fs::create_dir(r.join("sessions")).unwrap();
    let f = r.join("sessions/a.jsonl");
    fs::write(
        &f,
        json!({"type":"session_meta","payload":{"id":"sample"}}).to_string()
            + "\n"
            + &event(100, "2026-12-07T16:00:00Z"),
    )
    .unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 100);
    let line = event(150, "2026-12-07T18:00:00Z");
    let split = line.len() / 2;
    let mut out = fs::OpenOptions::new().append(true).open(&f).unwrap();
    out.write_all(&line.as_bytes()[..split]).unwrap();
    assert_eq!(run(r)["diagnostics"]["pendingLines"], 1);
    out.write_all(&line.as_bytes()[split..]).unwrap();
    let v = run(r);
    assert_eq!(v["providers"][1]["daily"][0]["tokens"]["total"], 100);
    assert_eq!(v["providers"][1]["daily"][1]["tokens"]["total"], 50);
    out.write_all(event(20, "2026-12-08T01:00:00Z").as_bytes())
        .unwrap();
    out.write_all(event(100, "2026-12-08T02:00:00Z").as_bytes())
        .unwrap();
    let v = run(r);
    assert_eq!(v["providers"][1]["tokens"]["total"], 250);
    assert_eq!(v["diagnostics"]["counterResets"], 1);
    fs::create_dir(r.join("archived_sessions")).unwrap();
    fs::rename(&f, r.join("archived_sessions/a.jsonl")).unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 250);
    fs::write(
        &f,
        json!({"type":"session_meta","payload":{"id":"new"}}).to_string()
            + "\n"
            + &event(5, "2026-12-08T03:00:00Z"),
    )
    .unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 255);
    fs::remove_file(r.join("archived_sessions/a.jsonl")).unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 5);
    fs::write(
        &f,
        json!({"type":"session_meta","payload":{"id":"new"}}).to_string()
            + "\n"
            + &event(9, "2026-12-08T03:00:00Z"),
    )
    .unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 9);
    // Thu ngắn rồi ghi lớn hơn offset cũ giữa hai lần đọc.
    fs::write(
        &f,
        json!({"type":"session_meta","payload":{"id":"replacement"}}).to_string()
            + "\n"
            + &event(300, "2026-12-08T03:00:00Z"),
    )
    .unwrap();
    assert_eq!(run(r)["providers"][1]["tokens"]["total"], 300);
}
#[test]
fn sparse_claude_and_anti() {
    let dir = tempfile::tempdir().unwrap();
    let r = dir.path();
    fs::create_dir(r.join("claude")).unwrap();
    fs::create_dir(r.join("anti")).unwrap();
    let records = [
        json!({"type":"assistant","timestamp":"2026-12-07T18:00:00Z","message":{"id":"one","usage":{"input_tokens":2,"cache_creation_input_tokens":30,"cache_read_input_tokens":40}}}),
        json!({"type":"assistant","timestamp":"2026-12-07T18:00:01Z","message":{"id":"one","usage":{"output_tokens":8}}}),
        json!({"type":"assistant","timestamp":"2026-12-07T18:00:02Z","message":{"id":"zero","usage":{"input_tokens":0,"output_tokens":0}}}),
        json!({"type":"assistant","timestamp":"2026-12-07T18:00:03Z","message":{"id":"empty","usage":{}}}),
    ];
    fs::write(
        r.join("claude/a.jsonl"),
        records
            .iter()
            .map(|v| v.to_string() + "\n")
            .collect::<String>(),
    )
    .unwrap();
    let a = json!({"type":"PLANNER_RESPONSE","step_index":1,"created_at":"2026-12-07T18:00:00Z","input_tokens":10,"cache_read_tokens":20,"output_tokens":3});
    fs::write(
        r.join("anti/transcript.jsonl"),
        a.to_string() + "\n" + &a.to_string() + "\n",
    )
    .unwrap();
    for _ in 0..2 {
        let v = run(r);
        assert_eq!(v["providers"][0]["tokens"]["total"], 80);
        assert_eq!(v["providers"][0]["events"], 2);
        assert!(v["providers"][0]["daily"][0]["tokens"].is_null());
        assert_eq!(v["providers"][2]["tokens"]["total"], 33);
        assert_eq!(v["providers"][2]["events"], 1);
        assert_eq!(v["diagnostics"]["readErrors"], 1);
    }
}

#[test]
fn anti_default_roots_merge_copies_and_keep_distinct_steps() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path();
    let report = || {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_quota-pulse"))
            .env("HOME", home)
            .env("XDG_CACHE_HOME", home)
            .env("CODEX_HOME", home)
            .env("CLAUDE_CONFIG_DIR", home)
            .args([
                "report",
                "--from",
                "2026-12-28",
                "--to",
                "2026-12-28",
                "--offset",
                "420",
            ])
            .output()
            .unwrap();
        assert!(output.status.success());
        let data: Value = serde_json::from_slice(&output.stdout).unwrap();
        data["providers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["provider"] == "antigravity")
            .unwrap()
            .clone()
    };
    assert!(report()["tokens"].is_null());
    let write = |dir: &str, steps: &[u32]| {
        let logs = home.join(dir).join(".system_generated/logs");
        fs::create_dir_all(&logs).unwrap();
        let mut file = fs::File::create(logs.join("transcript.jsonl")).unwrap();
        for step in steps {
            let row = json!({"type":"PLANNER_RESPONSE","created_at":"2026-12-28T01:00:00Z","step_index":step,"input_tokens":2,"output_tokens":3,"cache_read_tokens":5});
            writeln!(file, "{row}").unwrap();
        }
    };
    write(".gemini/antigravity/brain/a", &[1]);
    assert_eq!(report()["tokens"]["total"], 10);
    write(".gemini/antigravity-cli/brain/a", &[1, 2]);
    write(".config/orca/agy-sessions/profile/brain/b", &[1]);
    for _ in 0..2 {
        let p = report();
        assert_eq!(p["sourceFiles"], 3);
        assert_eq!(p["events"], 3);
        assert_eq!(p["tokens"]["total"], 30);
    }
}
