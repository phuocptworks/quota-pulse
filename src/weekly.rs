//! Lịch sử quota tuần, phát hiện mốc cấp lại và tính quota dư theo ADR-023.
use crate::Snapshot;
use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use std::collections::BTreeMap;

pub const RETENTION_SECS: i64 = 35 * 86_400;
pub const RESET_JITTER_SECS: i64 = 300;
pub const FUTURE_JITTER_SECS: i64 = 60;
pub const CONFLICT_TIMEOUT_SECS: i64 = 1800;
pub const RECORD_INTERVAL_SECS: i64 = 600;
pub const RECORD_DELTA_PCT: f64 = 0.5;
pub const REFILL_DELTA_PCT: f64 = 1.0;
pub const SURPLUS_MAX_AGE_SECS: i64 = 1800;

// Các ngưỡng ADR-023 dùng chung cho giao diện và cảnh báo nền.
const MIN_HOURS_LEFT: f64 = 0.5;
const ENTER_MAX_HOURS_LEFT: f64 = 72.0;
const WEEKLY_RESERVE_PCT: f64 = 10.0;
const WEEK_HOURS: f64 = 168.0;
const ENTER_MIN_USABLE: f64 = 20.0;
const ENTER_MIN_EXCESS: f64 = 20.0;
const STAY_MIN_USABLE: f64 = 10.0;
const STAY_MIN_EXCESS: f64 = 10.0;
const EPS: f64 = 1e-9;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    pub at: i64,
    pub remaining: f64,
    pub resets_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetMark {
    pub provider: String,
    pub at: i64,
    pub early: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Surplus {
    pub provider: String,
    pub excess: f64,
    pub resets_at: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyHistory {
    pub points: Vec<(String, i64, f64)>,
    pub resets: Vec<ResetMark>,
    pub surplus: Vec<Surplus>,
}

pub fn init(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS weekly(provider TEXT,at INTEGER,remaining REAL,resets_at INTEGER,PRIMARY KEY(provider,at))",
    )
}

fn reset_changed(a: Option<i64>, b: Option<i64>) -> bool {
    match (a, b) {
        (None, None) => false,
        (Some(x), Some(y)) => x.abs_diff(y) > RESET_JITTER_SECS as u64,
        _ => true,
    }
}

fn should_record(
    latest: Option<(i64, f64, Option<i64>)>,
    at: i64,
    remaining: f64,
    resets_at: Option<i64>,
) -> bool {
    let Some((last_at, last_rem, last_reset)) = latest else {
        return true;
    };
    if at <= last_at {
        return false;
    }
    (remaining - last_rem).abs() >= RECORD_DELTA_PCT - EPS
        || reset_changed(last_reset, resets_at)
        || at - last_at >= RECORD_INTERVAL_SECS
}

pub fn record_tx(tx: &Transaction<'_>, snapshot: &Snapshot, now: i64) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM weekly WHERE at < ?1", [now - RETENTION_SECS])?;
    for (id, p) in &snapshot.provider_quotas {
        if p.stale || p.error.is_some() {
            continue;
        }
        let Some(&(at, remaining)) = p
            .activity
            .temp_metrics
            .quota_trends
            .get("weekly")
            .and_then(|t| t.samples.last())
        else {
            continue;
        };
        if !(now - RETENTION_SECS..=now).contains(&at) || !(0.0..=100.0).contains(&remaining) {
            continue;
        }
        let resets_at = p
            .windows
            .iter()
            .find(|w| w.id == "weekly")
            .and_then(|w| w.resets_at.as_deref())
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.timestamp());
        let latest: Option<(i64, f64, Option<i64>)> = tx
            .query_row(
                "SELECT at, remaining, resets_at FROM weekly WHERE provider = ?1 AND at <= ?2 ORDER BY at DESC LIMIT 1",
                params![id, now + FUTURE_JITTER_SECS],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if should_record(latest, at, remaining, resets_at) {
            tx.execute(
                "INSERT OR IGNORE INTO weekly(provider,at,remaining,resets_at) VALUES(?1,?2,?3,?4)",
                params![id, at, remaining, resets_at],
            )?;
        }
    }
    Ok(())
}

pub fn reserve_week(hours_left: f64) -> f64 {
    if hours_left > 24.0 {
        10.0
    } else {
        (10.0 * hours_left / 24.0).max(3.0)
    }
}

pub fn reserve_session(minutes_left: f64) -> f64 {
    if minutes_left > 60.0 {
        15.0
    } else {
        (15.0 * minutes_left / 60.0).max(3.0)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedWindow {
    pub provider: String,
    pub window: String,
    pub remaining: f64,
    pub reserve: f64,
    pub resets_at: i64,
}

fn provider_sample_fresh(p: &crate::Provider, now: i64) -> bool {
    if let Some(raw) = p.quota_sampled_at.as_deref() {
        return DateTime::parse_from_rfc3339(raw)
            .ok()
            .is_some_and(|d| (0..=900).contains(&(now - d.timestamp())));
    }
    let times: Vec<i64> = ["session", "weekly"]
        .into_iter()
        .filter_map(|k| p.activity.temp_metrics.quota_trends.get(k))
        .filter_map(|t| t.samples.last().map(|&(at, _)| at))
        .collect();
    !times.is_empty() && times.iter().all(|&at| (0..=900).contains(&(now - at)))
}

/// Các nguồn còn hiệu lực trong snapshot: snapshot mới, mẫu mới, không lỗi.
fn fresh_providers(snapshot: &Snapshot, now: i64) -> Vec<(&String, &crate::Provider)> {
    let updated = DateTime::parse_from_rfc3339(&snapshot.updated_at)
        .ok()
        .map(|d| d.timestamp());
    if snapshot.schema_version != 1 || !updated.is_some_and(|at| (0..=900).contains(&(now - at))) {
        return vec![];
    }
    snapshot
        .provider_quotas
        .iter()
        .filter(|(_, p)| !p.stale && p.error.is_none() && provider_sample_fresh(p, now))
        .collect()
}

/// Nguồn có phiên 5 giờ tạm chưa dùng được (còn không quá mức dự trữ) và giờ cấp lại phiên đó.
pub fn blocked_sessions(snapshot: &Snapshot, now: i64) -> Vec<(String, i64)> {
    fresh_providers(snapshot, now)
        .into_iter()
        .filter_map(|(id, p)| {
            let w = p.windows.iter().find(|w| w.id == "session")?;
            let at = DateTime::parse_from_rfc3339(w.resets_at.as_deref()?)
                .ok()?
                .timestamp();
            let left = at - now;
            ((0.0..=100.0).contains(&w.percent_remaining)
                && left > 0
                && left <= 5 * 3600 + 300
                && w.percent_remaining <= reserve_session(left as f64 / 60.0))
            .then(|| (id.clone(), at))
        })
        .collect()
}

pub fn opened_windows(snapshot: &Snapshot, now: i64) -> Vec<OpenedWindow> {
    let mut opened = Vec::new();
    for (id, p) in fresh_providers(snapshot, now) {
        let valid_remaining = |w: &&crate::Limit| (0.0..=100.0).contains(&w.percent_remaining);
        let reset = |w: &crate::Limit, max_secs: i64| {
            let at = DateTime::parse_from_rfc3339(w.resets_at.as_deref()?)
                .ok()?
                .timestamp();
            (at > now && at - now <= max_secs).then_some(at)
        };
        let weekly = p
            .windows
            .iter()
            .find(|w| w.id == "weekly")
            .filter(valid_remaining);
        let week_allows = weekly.is_some_and(|w| {
            w.percent_remaining > 20.0
                || reset(w, 8 * 86400).is_some_and(|at| {
                    let hours = (at - now) as f64 / 3600.0;
                    hours <= 24.0 && w.percent_remaining > reserve_week(hours)
                })
        });
        for (kind, fixed, max_secs) in [
            ("session", 15.0, 5 * 3600 + 300),
            ("weekly", WEEKLY_RESERVE_PCT, 8 * 86400),
        ] {
            let Some(w) = p
                .windows
                .iter()
                .find(|w| w.id == kind)
                .filter(valid_remaining)
            else {
                continue;
            };
            let Some(at) = reset(w, max_secs) else {
                continue;
            };
            let reserve = if kind == "session" {
                reserve_session((at - now) as f64 / 60.0)
            } else {
                reserve_week((at - now) as f64 / 3600.0)
            };
            if w.percent_remaining <= fixed
                && w.percent_remaining > reserve
                && (kind != "session" || week_allows)
            {
                opened.push(OpenedWindow {
                    provider: id.clone(),
                    window: kind.into(),
                    remaining: w.percent_remaining,
                    reserve,
                    resets_at: at,
                });
            }
        }
    }
    opened
}

pub fn surplus(was: bool, remaining: f64, resets_at: i64, now: i64, relaxed: bool) -> Option<f64> {
    if !(0.0..=100.0).contains(&remaining) {
        return None;
    }
    let hours_left = (resets_at - now) as f64 / 3600.0;
    let reserve = if relaxed {
        reserve_week(hours_left)
    } else {
        WEEKLY_RESERVE_PCT
    };
    let usable = (remaining - reserve).max(0.0);
    let excess = usable - hours_left * 100.0 / WEEK_HOURS;
    let active = if was {
        hours_left > MIN_HOURS_LEFT
            && usable >= STAY_MIN_USABLE - EPS
            && excess >= STAY_MIN_EXCESS - EPS
    } else {
        hours_left > MIN_HOURS_LEFT
            && hours_left <= ENTER_MAX_HOURS_LEFT + EPS
            && usable >= ENTER_MIN_USABLE - EPS
            && excess >= ENTER_MIN_EXCESS - EPS
    };
    active.then_some(excess)
}

fn filter_rows(rows: &[Row]) -> Vec<Row> {
    let mut accepted = Vec::new();
    let mut last_reset: Option<i64> = None;
    let mut conflict_since: Option<i64> = None;
    for &row in rows {
        // Bỏ mẫu chu kỳ cũ bị nguồn trả lại; chỉ nhận thế hệ mới khi xung đột kéo dài đủ 30 phút.
        if let (Some(prev), Some(cur)) = (last_reset, row.resets_at) {
            if cur < prev.saturating_sub(RESET_JITTER_SECS) && prev > row.at {
                let since = *conflict_since.get_or_insert(row.at);
                if row.at - since < CONFLICT_TIMEOUT_SECS {
                    continue;
                }
                conflict_since = None;
                last_reset = Some(cur);
                accepted.push(row);
                continue;
            }
        }
        conflict_since = None;
        if row.resets_at.is_some() {
            last_reset = row.resets_at;
        }
        accepted.push(row);
    }
    accepted
}

pub fn analyze(rows: &[(String, i64, f64, Option<i64>)], now: i64, relaxed: bool) -> WeeklyHistory {
    let mut by_provider: BTreeMap<String, Vec<Row>> = BTreeMap::new();
    for (provider, at, remaining, resets_at) in rows {
        if !(0.0..=100.0).contains(remaining) || *at > now + FUTURE_JITTER_SECS {
            continue;
        }
        by_provider.entry(provider.clone()).or_default().push(Row {
            at: *at,
            remaining: *remaining,
            resets_at: *resets_at,
        });
    }

    let mut points = Vec::new();
    let mut resets = Vec::new();
    let mut surplus_list = Vec::new();

    for (provider, mut list) in by_provider {
        list.sort_by_key(|r| r.at);
        let accepted = filter_rows(&list);
        for row in &accepted {
            points.push((provider.clone(), row.at, row.remaining));
        }
        for win in accepted.windows(3) {
            let [a, b, c] = win else { continue };
            if b.remaining - a.remaining >= REFILL_DELTA_PCT - EPS
                && c.remaining >= a.remaining + REFILL_DELTA_PCT - EPS
            {
                let early = a.resets_at.is_some_and(|r| r > b.at + RESET_JITTER_SECS);
                resets.push(ResetMark {
                    provider: provider.clone(),
                    at: b.at,
                    early,
                });
            }
        }
        if let Some(last) = accepted.last() {
            if last.at <= now + FUTURE_JITTER_SECS && now - last.at <= SURPLUS_MAX_AGE_SECS {
                if let Some(cur_reset) = last.resets_at {
                    let mut was = false;
                    let mut cycle_reset: Option<i64> = None;
                    for row in &accepted {
                        let Some(rr) = row.resets_at else { continue };
                        if cycle_reset
                            .is_some_and(|prev| prev.abs_diff(rr) > RESET_JITTER_SECS as u64)
                        {
                            was = false;
                            cycle_reset = Some(rr);
                        } else if cycle_reset.is_none() {
                            cycle_reset = Some(rr);
                        }
                        was = surplus(was, row.remaining, rr, row.at, relaxed).is_some();
                    }
                    if let Some(excess) = surplus(was, last.remaining, cur_reset, now, relaxed) {
                        surplus_list.push(Surplus {
                            provider: provider.clone(),
                            excess,
                            resets_at: cur_reset,
                        });
                    }
                }
            }
        }
    }

    points.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    resets.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.provider.cmp(&b.provider)));
    surplus_list.sort_by(|a, b| {
        a.resets_at
            .cmp(&b.resets_at)
            .then_with(|| a.provider.cmp(&b.provider))
    });

    WeeklyHistory {
        points,
        resets,
        surplus: surplus_list,
    }
}

pub fn load(db: &Connection, now: i64, relaxed: bool) -> rusqlite::Result<WeeklyHistory> {
    if !crate::history::has_table(db, "weekly")? {
        return Ok(WeeklyHistory::default());
    }
    let mut stmt = db.prepare(
        "SELECT provider, at, remaining, resets_at FROM weekly WHERE at >= ?1 AND at <= ?2 ORDER BY at",
    )?;
    let rows: Vec<_> = stmt
        .query_map(params![now - RETENTION_SECS, now + FUTURE_JITTER_SECS], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(analyze(&rows, now, relaxed))
}

pub fn series() -> rusqlite::Result<WeeklyHistory> {
    let path = crate::snapshot_path().with_file_name("usage.sqlite");
    let db = crate::history::open_at(&path)?;
    load(
        &db,
        chrono::Utc::now().timestamp(),
        crate::priority::status() == Some(true),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{activity::trend::QuotaTrend, Limit, Provider};
    use chrono::Utc;

    fn snapshot_with(
        provider: &str,
        sample: (i64, f64),
        resets_at: Option<i64>,
        stale: bool,
        error: Option<&str>,
    ) -> Snapshot {
        let mut p = Provider {
            provider_label: provider.into(),
            windows: vec![Limit {
                id: "weekly".into(),
                percent_remaining: sample.1,
                resets_at: resets_at
                    .map(|t| DateTime::from_timestamp(t, 0).unwrap().to_rfc3339()),
            }],
            error: error.map(String::from),
            stale,
            quota_source: None,
            quota_sampled_at: None,
            activity: Default::default(),
        };
        p.activity.temp_metrics.quota_trends.insert(
            "weekly".into(),
            QuotaTrend {
                samples: vec![sample],
                depletes_at: None,
            },
        );
        Snapshot {
            schema_version: 1,
            updated_at: Utc::now().to_rfc3339(),
            provider_quotas: BTreeMap::from([(provider.into(), p)]),
            recent_sessions: vec![],
            antigravity_session: None,
        }
    }

    fn opening_snapshot(
        now: i64,
        session: f64,
        weekly: f64,
        session_secs: i64,
        week_secs: i64,
    ) -> Snapshot {
        let mut snap = snapshot_with("claude", (now, weekly), Some(now + week_secs), false, None);
        snap.updated_at = DateTime::from_timestamp(now, 0).unwrap().to_rfc3339();
        snap.provider_quotas
            .get_mut("claude")
            .unwrap()
            .windows
            .insert(
                0,
                Limit {
                    id: "session".into(),
                    percent_remaining: session,
                    resets_at: Some(
                        DateTime::from_timestamp(now + session_secs, 0)
                            .unwrap()
                            .to_rfc3339(),
                    ),
                },
            );
        snap
    }

    #[test]
    fn relaxed_reserve_boundaries() {
        for (minutes, expected) in [
            (61.0, 15.0),
            (60.0, 15.0),
            (40.0, 10.0),
            (20.0, 5.0),
            (12.0, 3.0),
            (5.0, 3.0),
        ] {
            assert!((reserve_session(minutes) - expected).abs() < EPS);
        }
        for (hours, expected) in [
            (25.0, 10.0),
            (24.0, 10.0),
            (12.0, 5.0),
            (7.2, 3.0),
            (1.0, 3.0),
        ] {
            assert!((reserve_week(hours) - expected).abs() < EPS);
        }
    }

    #[test]
    fn opening_fixed_relaxed_and_weekly_gates() {
        let now = 1_760_000_000;
        let run = |session, weekly, ss, ws| {
            opened_windows(&opening_snapshot(now, session, weekly, ss, ws), now)
        };
        let out = run(10.0, 30.0, 1800, 172800);
        assert_eq!(out.len(), 1);
        assert_eq!(
            out[0],
            OpenedWindow {
                provider: "claude".into(),
                window: "session".into(),
                remaining: 10.0,
                reserve: 7.5,
                resets_at: now + 1800
            }
        );
        assert_eq!(
            serde_json::to_value(&out[0]).unwrap()["resetsAt"],
            now + 1800
        );
        assert!(run(15.01, 30.0, 1800, 172800).is_empty());
        assert_eq!(run(15.0, 30.0, 1800, 172800).len(), 1);
        assert!(run(7.5, 30.0, 1800, 172800).is_empty());
        assert!(run(3.0, 30.0, 300, 172800).is_empty());
        assert!(run(15.0, 30.0, 3600, 172800).is_empty());
        assert!(run(15.0, 30.0, 3601, 172800).is_empty());
        assert!(run(10.0, 20.0, 1800, 172800).is_empty());
        assert_eq!(run(10.0, 20.01, 1800, 172800).len(), 1);
        assert_eq!(run(10.0, 20.0, 1800, 86400).len(), 1);
        assert!(run(10.0, 20.0, 1800, 86401).is_empty());
        assert_eq!(run(10.0, 6.0, 1800, 43200).len(), 2);
        assert!(run(10.0, 5.0, 1800, 43200).is_empty());
        assert!(run(10.0, 3.0, 1800, 3600).is_empty());
        assert_eq!(run(50.0, 10.0, 1800, 43200)[0].window, "weekly");
        assert!(run(50.0, 10.01, 1800, 43200).is_empty());
        assert!(run(50.0, 10.0, 1800, 86400).is_empty());
        assert!(run(50.0, 10.0, 1800, 86401).is_empty());
        let mut snap = opening_snapshot(now, 10.0, 30.0, 1800, 172800);
        snap.provider_quotas
            .get_mut("claude")
            .unwrap()
            .windows
            .retain(|w| w.id != "weekly");
        assert!(opened_windows(&snap, now).is_empty());
        let mut snap = opening_snapshot(now, 10.0, 6.0, 1800, 43200);
        snap.provider_quotas
            .get_mut("claude")
            .unwrap()
            .windows
            .retain(|w| w.id != "session");
        assert_eq!(opened_windows(&snap, now).len(), 1);
    }

    #[test]
    fn opening_rejects_invalid_data_and_reset_bounds() {
        let now = 1_760_000_000;
        let base = opening_snapshot(now, 10.0, 6.0, 1800, 43200);
        for age in [-1, 901] {
            assert!(opened_windows(&base, now + age).is_empty());
        }
        assert_eq!(opened_windows(&base, now + 900).len(), 2);
        for at in ["invalid", ""] {
            let mut snap = base.clone();
            snap.updated_at = at.into();
            assert!(opened_windows(&snap, now).is_empty());
        }
        let mut snap = base.clone();
        snap.schema_version = 2;
        assert!(opened_windows(&snap, now).is_empty());
        let mut snap = base.clone();
        snap.provider_quotas.clear();
        assert!(opened_windows(&snap, now).is_empty());
        for (stale, error) in [(true, None), (false, Some("failed"))] {
            let mut snap = base.clone();
            let p = snap.provider_quotas.get_mut("claude").unwrap();
            p.stale = stale;
            p.error = error.map(String::from);
            assert!(opened_windows(&snap, now).is_empty());
        }
        for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -0.1, 100.1] {
            let mut snap = base.clone();
            for w in &mut snap.provider_quotas.get_mut("claude").unwrap().windows {
                w.percent_remaining = value;
            }
            assert!(opened_windows(&snap, now).is_empty());
        }
        for resets_at in [
            None,
            Some("invalid".into()),
            Some(DateTime::from_timestamp(now, 0).unwrap().to_rfc3339()),
            Some(DateTime::from_timestamp(now - 1, 0).unwrap().to_rfc3339()),
        ] {
            let mut snap = base.clone();
            for w in &mut snap.provider_quotas.get_mut("claude").unwrap().windows {
                w.resets_at = resets_at.clone();
            }
            assert!(opened_windows(&snap, now).is_empty());
        }
        let mut snap = opening_snapshot(now, 10.0, 6.0, 5 * 3600 + 301, 8 * 86400 + 1);
        assert!(opened_windows(&snap, now).is_empty());
        // Reset đúng giới hạn vẫn hợp lệ nhưng chưa được nới dự trữ.
        snap = opening_snapshot(now, 10.0, 6.0, 5 * 3600 + 300, 8 * 86400);
        assert!(opened_windows(&snap, now).is_empty());
        let mut snap = base.clone();
        snap.provider_quotas
            .get_mut("claude")
            .unwrap()
            .windows
            .clear();
        assert!(opened_windows(&snap, now).is_empty());
    }

    fn count_rows(db: &Connection) -> i64 {
        db.query_row("SELECT COUNT(*) FROM weekly", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn recording_rules_and_retention() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Connection::open(dir.path().join("usage.sqlite")).unwrap();
        init(&db).unwrap();

        let base = 1_760_000_000_i64;
        let reset = base + 500_000;

        // Dòng quá hạn 35 ngày sẽ bị dọn khi ghi.
        db.execute(
            "INSERT INTO weekly VALUES('codex', ?1, 90.0, ?2)",
            params![base - RETENTION_SECS - 1, reset],
        )
        .unwrap();

        let rec = |db: &mut Connection, snap: &Snapshot, now: i64| {
            let tx = db.transaction().unwrap();
            record_tx(&tx, snap, now).unwrap();
            tx.commit().unwrap();
        };

        // Mẫu stale, error, tương lai và ngoài 0..=100 đều bị bỏ; dòng quá 35 ngày vẫn được dọn.
        rec(&mut db, &snapshot_with("codex", (base, 80.0), Some(reset), true, None), base);
        assert_eq!(count_rows(&db), 0);
        rec(&mut db, &snapshot_with("codex", (base, 80.0), Some(reset), false, Some("err")), base);
        rec(&mut db, &snapshot_with("codex", (base + 1, 80.0), Some(reset), false, None), base);
        rec(&mut db, &snapshot_with("codex", (base, -0.1), Some(reset), false, None), base);
        rec(&mut db, &snapshot_with("codex", (base, 100.1), Some(reset), false, None), base);
        assert_eq!(count_rows(&db), 0);

        // Chưa có dòng nào -> ghi (kể cả resets_at NULL).
        rec(&mut db, &snapshot_with("codex", (base, 80.0), None, false, None), base);
        assert_eq!(count_rows(&db), 1);

        // at không mới hơn -> bỏ.
        rec(&mut db, &snapshot_with("codex", (base, 50.0), Some(reset), false, None), base);
        assert_eq!(count_rows(&db), 1);

        // NULL đổi thành có giá trị -> ghi.
        rec(&mut db, &snapshot_with("codex", (base + 60, 80.0), Some(reset), false, None), base + 60);
        assert_eq!(count_rows(&db), 2);

        // Đổi nhỏ (<0.5), reset lệch <=300s, cách <600s -> bỏ.
        rec(&mut db, &snapshot_with("codex", (base + 120, 79.6), Some(reset + 300), false, None), base + 120);
        assert_eq!(count_rows(&db), 2);

        // remaining lệch đúng 0.5 -> ghi.
        rec(&mut db, &snapshot_with("codex", (base + 180, 79.5), Some(reset), false, None), base + 180);
        assert_eq!(count_rows(&db), 3);

        // resets_at lệch 301s -> ghi.
        rec(&mut db, &snapshot_with("codex", (base + 240, 79.5), Some(reset + 301), false, None), base + 240);
        assert_eq!(count_rows(&db), 4);

        // Đã cách đúng 600s -> ghi dù giá trị không đổi.
        rec(&mut db, &snapshot_with("codex", (base + 840, 79.5), Some(reset + 301), false, None), base + 840);
        assert_eq!(count_rows(&db), 5);

        // Dòng cách đúng 35 ngày được giữ, cũ hơn 1 giây bị xóa.
        let later = base + RETENTION_SECS;
        rec(&mut db, &snapshot_with("claude", (later, 70.0), Some(later + 1000), false, None), later);
        let kept_base: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM weekly WHERE provider = 'codex' AND at = ?1",
                [base],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(kept_base, 1);

        rec(&mut db, &snapshot_with("claude", (later + 1, 69.0), Some(later + 1000), false, None), later + 1);
        let dropped_base: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM weekly WHERE provider = 'codex' AND at = ?1",
                [base],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dropped_base, 0);
    }

    #[test]
    fn filters_stale_cycle_and_accepts_account_switch_after_1800s() {
        let t0 = 1_760_000_000_i64;
        let old_reset = t0 + 10_000;
        let cur_reset = t0 + 500_000;

        // Mẫu cũ của chu kỳ trước tạm thời xuất hiện rồi quay lại -> bị bỏ, không tạo mốc cấp lại.
        let glitch_rows = vec![
            ("codex".into(), t0, 80.0, Some(cur_reset)),
            ("codex".into(), t0 + 600, 20.0, Some(old_reset)),
            ("codex".into(), t0 + 1200, 79.0, Some(cur_reset)),
            ("codex".into(), t0 + 1800, 78.0, Some(cur_reset)),
        ];
        let out = analyze(&glitch_rows, t0 + 1800, true);
        assert_eq!(out.points.len(), 3);
        assert!(out.resets.is_empty());

        // Xung đột liên tục 1799s vẫn bỏ, tới 1800s mới nhận thế hệ mới (đổi tài khoản).
        let switch_rows = vec![
            ("codex".into(), t0, 30.0, Some(cur_reset)),
            ("codex".into(), t0 + 600, 90.0, Some(old_reset)),
            ("codex".into(), t0 + 2399, 89.0, Some(old_reset)),
            ("codex".into(), t0 + 2400, 88.0, Some(old_reset)),
            ("codex".into(), t0 + 3000, 87.0, Some(old_reset)),
        ];
        let out = analyze(&switch_rows, t0 + 3000, true);
        assert_eq!(
            out.points,
            vec![
                ("codex".into(), t0, 30.0),
                ("codex".into(), t0 + 2400, 88.0),
                ("codex".into(), t0 + 3000, 87.0),
            ]
        );
        assert_eq!(
            out.resets,
            vec![ResetMark {
                provider: "codex".into(),
                at: t0 + 2400,
                early: true,
            }]
        );
    }

    #[test]
    fn reset_marks_early_ontime_and_unconfirmed() {
        let t0 = 1_760_000_000_i64;
        // 1) Cấp lại sớm: A.resets_at > B.at + 300 và có C xác nhận.
        // 2) Đúng hạn: A.resets_at <= B.at + 300 (biên đúng bằng +300 là đúng hạn).
        // 3) Dòng cuối tăng nhưng chưa có C -> chưa báo.
        // 4) Bật tăng một nhịp rồi tụt về mức cũ -> không tạo mốc.
        let rows = vec![
            ("codex".into(), t0, 40.0, Some(t0 + 2100)),
            ("codex".into(), t0 + 600, 41.0, Some(t0 + 2100)), // tăng đúng 1.0, A.resets_at = t0+2100 > t0+900 -> sớm
            ("codex".into(), t0 + 1200, 41.0, Some(t0 + 2100)), // xác nhận C >= 41.0
            ("codex".into(), t0 + 1800, 90.0, Some(t0 + 50_000)), // A.resets_at = t0+2100 == B.at+300 -> đúng hạn
            ("codex".into(), t0 + 2400, 89.0, Some(t0 + 50_000)), // xác nhận
            ("codex".into(), t0 + 3000, 95.0, Some(t0 + 50_000)), // tăng nhưng dòng tiếp tụt về 89.5 < 90
            ("codex".into(), t0 + 3600, 89.5, Some(t0 + 50_000)),
            ("codex".into(), t0 + 4200, 99.0, Some(t0 + 50_000)), // dòng cuối chưa có C
        ];
        let out = analyze(&rows, t0 + 4200, true);
        assert_eq!(
            out.resets,
            vec![
                ResetMark {
                    provider: "codex".into(),
                    at: t0 + 600,
                    early: true,
                },
                ResetMark {
                    provider: "codex".into(),
                    at: t0 + 1800,
                    early: false,
                },
            ]
        );
    }

    #[test]
    fn surplus_enter_and_stay_boundaries() {
        let now = 1_760_000_000_i64;
        // hours_left = 0.5 -> không vào và không giữ.
        assert_eq!(surplus(false, 100.0, now + 1800, now, true), None);
        assert_eq!(surplus(true, 100.0, now + 1800, now, true), None);
        // hours_left > 0.5 (1801s) -> vào được.
        assert!(surplus(false, 100.0, now + 1801, now, true).is_some());

        // Biên 72h: <= 72h vào được nếu excess >= 20; > 72h không vào được.
        // Ở 72h: 72 * 100 / 168 = 42.857142857..., cần usable >= 62.857142857... -> remaining >= 72.857142857...
        let need_72h = 10.0 + 20.0 + 72.0 * 100.0 / 168.0;
        assert!(surplus(false, need_72h, now + 72 * 3600, now, true).is_some());
        assert_eq!(surplus(false, need_72h - 0.01, now + 72 * 3600, now, true), None);
        assert_eq!(surplus(false, 100.0, now + 72 * 3600 + 1, now, true), None);

        // Ở 16.8h, dự trữ 7: remaining=27 -> usable=20, excess=10 nên chưa vào.
        // Chọn hours_left = 1.68h (6048s -> time_share = 1.0%):
        // Dự trữ max(3, 10*1.68/24)=3; remaining=24 -> usable=21, excess=20.
        // remaining=23.9 -> usable=20.9, excess=19.9 -> không vào.
        assert!(surplus(false, 24.0, now + 6048, now, true).is_some());
        assert_eq!(surplus(false, 23.9, now + 6048, now, true), None);

        // Kiểm tra biên usable=20 tách biệt với excess: không thể có excess>=20 khi usable<20 vì hours_left>0.
        // Kiểm tra biên giữ (was = true): usable >= 10 và excess >= 10, không giới hạn 72h.
        // Ở 16.8h (60480s -> time_share = 10%):
        // Dự trữ 10*16.8/24=7; remaining=27 -> usable=20, excess=10.
        // remaining=26.9 -> usable=19.9, excess=9.9 -> thoát.
        assert!(surplus(true, 27.0, now + 60_480, now, true).is_some());
        assert_eq!(surplus(true, 26.9, now + 60_480, now, true), None);
        // Ở 80h với remaining=100 (usable=90, excess=90-47.62=42.38): đang dư thì vẫn giữ.
        assert!(surplus(true, 100.0, now + 80 * 3600, now, true).is_some());
        // Ở 1.68h, dự trữ 3 và time_share=1: remaining=14 -> usable=11, excess=10; 12.9 -> usable=9.9.
        assert!(surplus(true, 14.0, now + 6048, now, true).is_some());
        assert_eq!(surplus(true, 12.9, now + 6048, now, true), None);
    }

    #[test]
    fn ui_surplus_hysteresis_and_staleness() {
        let now = 1_760_000_000_i64;
        let reset = now + 16_800 * 36 / 10; // 16.8h = 60480s -> time_share = 10%
        // Dòng trước đã vào dư (remaining=50), dòng cuối giảm còn remaining=30.5 (dự trữ hiện tại 10*16.8/24=7, usable=23.5, excess=13.5 ở now) -> giữ nhờ hysteresis.
        let rows = vec![
            ("antigravity".into(), now - 3600, 50.0, Some(reset)),
            ("antigravity".into(), now - 1800, 30.5, Some(reset)),
        ];
        let out = analyze(&rows, now, true);
        assert_eq!(out.surplus.len(), 1);
        assert_eq!(out.surplus[0].provider, "antigravity");
        assert!((out.surplus[0].excess - 13.5).abs() < 1e-6);

        // Dòng cuối cũ hơn 1800 giây -> bỏ.
        let stale = analyze(&rows, now + 1, true);
        assert!(stale.surplus.is_empty());
    }

    #[test]
    fn opening_checks_per_provider_sample_age_and_unknown_uses_fixed_floors() {
        let now = 1_760_000_000_i64;
        let mut snap = opening_snapshot(now, 10.0, 30.0, 1800, 172_800);
        // Claude cache yên lặng đã cũ 20 phút, snapshot.updated_at vẫn mới.
        snap.provider_quotas
            .get_mut("claude")
            .unwrap()
            .activity
            .temp_metrics
            .quota_trends
            .insert(
                "weekly".into(),
                QuotaTrend {
                    samples: vec![(now - 1200, 30.0)],
                    depletes_at: None,
                },
            );
        // Thêm Codex mới 60 giây: chỉ Codex được mở.
        let mut codex = opening_snapshot(now, 10.0, 30.0, 1800, 172_800)
            .provider_quotas
            .remove("claude")
            .unwrap();
        codex.provider_label = "Codex".into();
        codex
            .activity
            .temp_metrics
            .quota_trends
            .get_mut("weekly")
            .unwrap()
            .samples = vec![(now - 60, 30.0)];
        snap.provider_quotas.insert("codex".into(), codex);
        let out = opened_windows(&snap, now);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].provider, "codex");

        // Không rõ thời điểm lấy mẫu -> dùng ngưỡng cố định (không mở).
        let mut unknown = opening_snapshot(now, 10.0, 6.0, 1800, 43_200);
        unknown
            .provider_quotas
            .get_mut("claude")
            .unwrap()
            .activity
            .temp_metrics
            .quota_trends
            .clear();
        assert!(opened_windows(&unknown, now).is_empty());

        // Biên 900s / 901s theo quota_sampled_at của từng nguồn.
        unknown.provider_quotas.get_mut("claude").unwrap().quota_sampled_at =
            Some(DateTime::from_timestamp(now - 900, 0).unwrap().to_rfc3339());
        assert_eq!(opened_windows(&unknown, now).len(), 2);
        unknown.provider_quotas.get_mut("claude").unwrap().quota_sampled_at =
            Some(DateTime::from_timestamp(now - 901, 0).unwrap().to_rfc3339());
        assert!(opened_windows(&unknown, now).is_empty());
        unknown.provider_quotas.get_mut("claude").unwrap().quota_sampled_at =
            Some("bad-ts".into());
        assert!(opened_windows(&unknown, now).is_empty());
    }

    #[test]
    fn future_rows_are_ignored_without_deleting_history() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("usage.sqlite");
        let mut db = crate::history::open_at(&path).unwrap();
        // DB chưa có bảng weekly vẫn đọc ra rỗng, không lỗi.
        assert_eq!(load(&db, 1_760_000_000, true).unwrap(), WeeklyHistory::default());
        init(&db).unwrap();

        let now = 1_760_000_000_i64;
        let reset = now + 24 * 3600;
        let future_at = now + 7 * 3600;
        // Ghi sẵn 1 dòng ở tương lai (ví dụ lệch đồng hồ +7h).
        db.execute(
            "INSERT INTO weekly VALUES('codex', ?1, 20.0, ?2)",
            params![future_at, reset],
        )
        .unwrap();

        // Khi đồng hồ lùi về now, vẫn ghi được mẫu mới và không xóa dòng tương lai.
        let snap = snapshot_with("codex", (now, 80.0), Some(reset), false, None);
        let tx = db.transaction().unwrap();
        record_tx(&tx, &snap, now).unwrap();
        tx.commit().unwrap();
        assert_eq!(count_rows(&db), 2);
        let future_kept: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM weekly WHERE provider = 'codex' AND at = ?1",
                [future_at],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(future_kept, 1);

        // load() và analyze() bỏ qua dòng quá now + jitter nên báo dư không bị ẩn.
        let out = load(&db, now, true).unwrap();
        assert_eq!(out.points, vec![("codex".into(), now, 80.0)]);
        assert_eq!(out.surplus.len(), 1);
        assert_eq!(out.surplus[0].provider, "codex");
    }

    #[test]
    fn surplus_uses_fixed_reserve_when_priority_disabled() {
        let now = 1_760_000_000_i64;
        // Còn 7,2 giờ và 28% quota tuần: dự trữ nới 3% -> dư; dự trữ cố định 10% -> không dư.
        let reset = now + 25_920;
        assert!(surplus(false, 28.0, reset, now, true).is_some());
        assert_eq!(surplus(false, 28.0, reset, now, false), None);

        let rows = vec![("claude".into(), now - 60, 28.0, Some(reset))];
        assert_eq!(analyze(&rows, now, true).surplus.len(), 1);
        assert!(analyze(&rows, now, false).surplus.is_empty());
    }
}
