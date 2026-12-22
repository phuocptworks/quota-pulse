use chrono::{Duration, Utc};
use quota_pulse::{activity::quota_rates, Provider, Snapshot};
use serde_json::json;
use std::collections::BTreeMap;

#[test]
fn serialized_source_is_optional_and_preserves_windows() {
    let legacy = json!({
        "providerLabel": "Gemini Models",
        "windows": [{"id":"weekly","percentRemaining":0.0}],
        "stale":false, "activity":{}
    });
    let provider: Provider = serde_json::from_value(legacy.clone()).unwrap();
    assert!(provider.quota_source.is_none());
    for source in [
        None,
        Some("cli.usage"),
    ] {
        let mut data = legacy.clone();
        data["quotaSource"] = json!(source);
        let parsed: Provider = serde_json::from_value(data).unwrap();
        assert_eq!(parsed.windows[0].percent_remaining, 0.0);
        assert_eq!(parsed.quota_source.as_deref(), source);
        assert_eq!(
            serde_json::to_value(parsed).unwrap()["quotaSource"],
            json!(source)
        );
    }
}

#[test]
fn burn_requires_two_complete_cli_usage_samples_from_one_group() {
    let now = Utc::now();
    let reset = (now + Duration::hours(1)).to_rfc3339();
    let sample: Provider = serde_json::from_value(json!({
        "providerLabel":"Gemini Models", "windows":[
            {"id":"session","percentRemaining":80.0,"resetsAt":reset},
            {"id":"weekly","percentRemaining":90.0,"resetsAt":reset}
        ], "quotaSource":"cli.usage","activity":{}, "stale":false
    }))
    .unwrap();
    let previous = |p| Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: (now - Duration::minutes(1)).to_rfc3339(),
        provider_quotas: BTreeMap::from([("antigravity".into(), p)]),
        recent_sessions: vec![],
    };
    let mut current = sample.clone();
    current.windows[0].percent_remaining = 79.0;
    assert_eq!(
        quota_rates("antigravity", &current, &previous(sample.clone()), now)["session"],
        60.0
    );
    assert_eq!(
        quota_rates("antigravity", &current, &previous(sample.clone()), now)["weekly"],
        0.0
    );
    for source in [
        None,
        Some("cdp.ui"),
        Some("cdp.userStatus"),
        Some("other"),
    ] {
        let mut other = sample.clone();
        other.quota_source = source.map(str::to_owned);
        assert!(quota_rates("antigravity", &other, &previous(sample.clone()), now).is_empty());
        assert!(quota_rates("antigravity", &current, &previous(other), now).is_empty());
    }
    let mut different = sample.clone();
    different.provider_label = "Other pool".into();
    assert!(quota_rates("antigravity", &different, &previous(sample.clone()), now).is_empty());
    current.windows.pop();
    assert!(quota_rates("antigravity", &current, &previous(sample), now).is_empty());
}
