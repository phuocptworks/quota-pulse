//! Chỉ xuất các trường quota cho agent. Không gọi provider, không ghi snapshot.
use crate::{max_snapshot_age_secs, AppSettings, Provider, Snapshot};
use chrono::{DateTime, Utc};
use serde_json::{json, Value};

fn timestamp(text: &str) -> Option<i64> {
    Some(DateTime::parse_from_rfc3339(text).ok()?.timestamp())
}

fn reading(id: &str, p: &Provider, updated: &str, now: i64) -> Option<Value> {
    let sampled = match p.quota_sampled_at.as_deref() {
        Some(at) => timestamp(at)?,
        None => p
            .activity
            .temp_metrics
            .quota_trends
            .get("session")
            .and_then(|t| t.samples.last())
            .map(|s| s.0)
            .unwrap_or(timestamp(updated)?),
    };
    let ttl = if p.quota_source.as_deref() == Some("desktop") {
        1200
    } else {
        480
    };
    if p.stale || p.error.is_some() || !(0..=ttl).contains(&(now - sampled)) {
        return None;
    }
    let mut windows = Vec::new();
    for key in ["session", "weekly"] {
        let w = p.windows.iter().find(|w| w.id == key)?;
        if !(0.0..=100.0).contains(&w.percent_remaining) {
            return None;
        }
        let reset = match &w.resets_at {
            Some(text) => Some(timestamp(text).filter(|&t| t > now)?),
            None => None,
        };
        let mut limit = json!({"id":key,"percentRemaining":w.percent_remaining,
            "resetsAt":reset.and_then(|t| DateTime::from_timestamp(t,0))});
        if let Some(end) = p
            .activity
            .temp_metrics
            .quota_trends
            .get(key)
            .and_then(|trend| trend.depletes_at)
            .filter(|&t| t > now && reset.is_some_and(|r| t < r) && w.percent_remaining > 0.0)
        {
            limit["estimatedDepletionAt"] = json!(DateTime::from_timestamp(end, 0));
        }
        windows.push(limit);
    }
    Some(json!({"provider":id,"sampledAt":DateTime::from_timestamp(sampled,0),"windows":windows}))
}

pub fn export(saved: Option<&Snapshot>, settings: &AppSettings, now: DateTime<Utc>) -> Value {
    let now = now.timestamp();
    let ttl = max_snapshot_age_secs(settings.refresh_interval_sec);
    let fresh = saved.filter(|s| {
        s.schema_version == 1
            && timestamp(&s.updated_at).is_some_and(|t| (0..=ttl).contains(&(now - t)))
    });
    let mut quotas = Vec::new();
    let mut unavailable = Vec::new();
    for id in ["codex", "claude", "antigravity"] {
        if !settings.enabled_providers.iter().any(|v| v == id) {
            continue;
        }
        match fresh.and_then(|s| reading(id, s.provider_quotas.get(id)?, &s.updated_at, now)) {
            Some(row) => quotas.push(row),
            None => unavailable.push(id),
        }
    }
    json!({"schemaVersion":1,"quotas":quotas,"unavailable":unavailable})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowlist_and_freshness() {
        let now = Utc::now();
        let mut p = Provider::missing("PRIVATE", "PRIVATE");
        p.error = None;
        p.stale = false;
        for key in ["session", "weekly"] {
            p.windows.push(crate::Limit {
                id: key.into(),
                percent_remaining: 0.0,
                resets_at: None,
            });
        }
        let mut s = Snapshot {
            antigravity_session: None,
            schema_version: 1,
            updated_at: now.to_rfc3339(),
            recent_sessions: vec![],
            provider_quotas: [("codex".into(), p.clone()), ("claude".into(), p)].into(),
        };
        let cfg = AppSettings {
            enabled_providers: vec!["codex".into(), "antigravity".into()],
            ..Default::default()
        };
        let out = export(Some(&s), &cfg, now);
        assert_eq!(out["quotas"].as_array().unwrap().len(), 1);
        assert_eq!(out["quotas"][0]["windows"][0]["percentRemaining"], 0.0);
        assert_eq!(out["unavailable"], json!(["antigravity"]));
        assert!(!out.to_string().contains("PRIVATE"));
        assert_eq!(
            export(Some(&s), &cfg, now + chrono::Duration::hours(1))["quotas"],
            json!([])
        );
        s.provider_quotas.get_mut("codex").unwrap().windows[0].resets_at = Some(now.to_rfc3339());
        assert_eq!(export(Some(&s), &cfg, now)["quotas"], json!([]));
    }
}
