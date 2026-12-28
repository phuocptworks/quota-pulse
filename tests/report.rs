use serde_json::{json, Value};
#[test]
fn report_totals_dedup_and_missing() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir(root.join("sessions")).unwrap();
    std::fs::create_dir(root.join("claude")).unwrap();
    let mut lines = vec![json!({"type":"session_meta","payload":{"id":"fixture"}}).to_string()];
    for (input, output, cache) in [(100, 10, 20), (140, 15, 30), (140, 15, 30)] {
        lines.push(json!({"timestamp":"2026-12-07T18:00:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":input,"output_tokens":output,"cached_input_tokens":cache}}}}).to_string());
    }
    std::fs::write(root.join("sessions/a.jsonl"), lines.join("\n") + "\n").unwrap();
    let args = vec![
        "--from".into(),
        "2026-12-08".into(),
        "--to".into(),
        "2026-12-08".into(),
        "--offset".into(),
        "420".into(),
        "--codex-root".into(),
        root.display().to_string(),
        "--claude-root".into(),
        root.join("claude").display().to_string(),
        // Thiếu dòng này thì test đọc log Antigravity thật trên máy.
        "--anti-root".into(),
        root.join("anti").display().to_string(),
        "--cache".into(),
        root.join("cache/index.json").display().to_string(),
    ];
    for _ in 0..2 {
        let v: Value = serde_json::from_str(&quota_pulse::reports::run(&args).unwrap()).unwrap();
        assert_eq!(v["providers"][1]["tokens"]["total"], 155);
        assert_eq!(v["providers"][1]["tokens"]["cacheRead"], 30);
        assert!(v["providers"][0]["tokens"].is_null());
        assert_eq!(v["diagnostics"]["duplicates"], 1);
    }
}
