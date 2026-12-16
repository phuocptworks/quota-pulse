//! Cùng một cửa sổ quan sát cho popup, Dock và cảnh báo.
use crate::{Provider, Snapshot};
use chrono::DateTime;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaTrend {
    pub(crate) samples: Vec<(i64, f64)>,
    pub(crate) depletes_at: Option<i64>,
}

pub(crate) fn estimate(samples: &[(i64, f64)], reset: Option<i64>) -> Option<i64> {
    let (start, first) = *samples.first()?;
    let (now, left) = *samples.last()?;
    let elapsed = now - start;
    if reset? <= now
        || elapsed < 300
        || left <= 0.0
        || first <= left
        || samples.windows(2).filter(|p| p[0].1 > p[1].1).count() < 2
    {
        return None;
    }
    let seconds = (left * elapsed as f64 / (first - left)).ceil() as i64;
    now.checked_add(seconds)
}

fn timestamp(s: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp())
}

pub(crate) fn record(
    id: &str,
    p: &mut Provider,
    previous: Option<&Snapshot>,
    now: i64,
    sampled_at: Option<i64>,
) {
    if !super::quota::valid(id, p) {
        return;
    }
    let at = match &p.quota_sampled_at {
        Some(s) => match timestamp(s) {
            Some(t) if (0..=1800).contains(&(now - t)) => t,
            _ => return,
        },
        None => sampled_at.unwrap_or(now),
    };
    if !(0..=1800).contains(&(now - at)) {
        return;
    }
    let old = previous
        .filter(|s| s.schema_version == 1)
        .and_then(|s| s.provider_quotas.get(id))
        .filter(|q| {
            super::quota::valid(id, q)
                && q.provider_label == p.provider_label
                && q.quota_source == p.quota_source
        });
    for w in &p.windows {
        let reset = w.resets_at.as_deref().and_then(timestamp);
        if w.resets_at.is_some() && !reset.is_some_and(|t| t > now) {
            continue;
        }
        let mut trend = old
            .filter(|q| {
                q.windows
                    .iter()
                    .any(|v| v.id == w.id && v.resets_at == w.resets_at)
            })
            .and_then(|q| q.activity.temp_metrics.quota_trends.get(&w.id))
            .cloned()
            .unwrap_or_default();
        let left = w.percent_remaining;
        let gap = if p.quota_source.as_deref() == Some("desktop") {
            1200
        } else {
            480
        };
        if trend
            .samples
            .last()
            .is_some_and(|&(t, v)| at < t || at - t > gap || left > v || at == t && left != v)
        {
            trend.samples.clear();
        }
        trend
            .samples
            .retain(|&(t, v)| t >= now - 1800 && t < at && (0.0..=100.0).contains(&v));
        trend.samples.push((at, left));
        trend.depletes_at =
            estimate(&trend.samples, reset).filter(|&end| end > now && now - at <= 480);
        p.activity
            .temp_metrics
            .quota_trends
            .insert(w.id.clone(), trend);
    }
}
