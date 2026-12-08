#[test]
#[ignore = "Đọc trực tiếp từ CLI agy -p /usage trên máy hiện tại"]
fn live_antigravity_cli_usage() {
    let provider = quota_pulse::providers::antigravity::read();
    assert!(!provider.stale, "provider stale: {:?}", provider.error);
    assert_eq!(provider.error, None);
    assert_eq!(provider.quota_source.as_deref(), Some("cli.usage"));
    assert_eq!(provider.windows.len(), 2);
    assert_eq!(provider.windows[0].id, "session");
    assert_eq!(provider.windows[1].id, "weekly");
    for w in &provider.windows {
        assert!(
            w.percent_remaining.is_finite() && (0.0..=100.0).contains(&w.percent_remaining),
            "invalid percent for {}: {}",
            w.id,
            w.percent_remaining
        );
    }
    println!("{}", serde_json::to_string_pretty(&provider).unwrap());
}
