use crate::{Provider, Snapshot};
use chrono::{DateTime, Utc};
use std::collections::BTreeMap;
pub(super) fn valid(id: &str, p: &Provider) -> bool {
    !p.stale
        && p.error.is_none()
        && !p.windows.is_empty()
        && (id != "antigravity"
            || (p.quota_source.as_deref() == Some("cli.usage")
                && p.windows.len() == 2
                && p.windows.iter().any(|w| w.id == "session")
                && p.windows.iter().any(|w| w.id == "weekly")))
        && p.windows.iter().all(|w| {
            w.percent_remaining.is_finite() && (0.0..=100.0).contains(&w.percent_remaining)
        })
}
pub fn quota_rates(
    id: &str,
    current: &Provider,
    previous: &Snapshot,
    now: DateTime<Utc>,
) -> BTreeMap<String, f64> {
    let max_age = crate::max_snapshot_age_secs(crate::read_settings().refresh_interval_sec);
    quota_rates_with_max_age(id, current, previous, now, max_age)
}
pub fn quota_rates_with_max_age(
    id: &str,
    current: &Provider,
    previous: &Snapshot,
    now: DateTime<Utc>,
    max_age_secs: i64,
) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    let Some(old) = previous.provider_quotas.get(id) else {
        return out;
    };
    if id == "antigravity" && current.provider_label != old.provider_label {
        return out;
    }
    let Ok(at) = DateTime::parse_from_rfc3339(&previous.updated_at) else {
        return out;
    };
    let seconds = (now - at.with_timezone(&Utc)).num_seconds();
    if !(1..=max_age_secs).contains(&seconds) || !valid(id, current) || !valid(id, old) {
        return out;
    }
    for w in &current.windows {
        let Some(reset) = w
            .resets_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        else {
            continue;
        };
        if reset.with_timezone(&Utc) <= now {
            continue;
        }
        if let Some(before) = old
            .windows
            .iter()
            .find(|o| o.id == w.id && o.resets_at == w.resets_at)
        {
            let delta = before.percent_remaining - w.percent_remaining;
            if delta >= 0.0 {
                out.insert(w.id.clone(), delta * 3600.0 / seconds as f64);
            }
        }
    }
    out
}
