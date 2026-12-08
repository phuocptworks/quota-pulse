use quota_pulse::providers::{claude, codex};
use serde_json::json;
#[test]
fn codex_remaining_and_missing() {
    let q = codex::parse(&json!({"primary":{"usedPercent":23,"resetsAt":1800000000}}));
    assert_eq!(q[0].percent_remaining, 77.0);
    assert_eq!(q.len(), 1);
    assert!(codex::parse(&json!({"primary":{"usedPercent":123}})).is_empty());
    assert!(codex::parse(&json!({})).is_empty());
}
#[test]
fn claude_zero_is_real() {
    let q = claude::parse(&json!({"five_hour":{"utilization":100}}));
    assert_eq!(q[0].percent_remaining, 0.0);
    assert!(claude::parse(&json!({"five_hour":null})).is_empty());
}
