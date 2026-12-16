//! Ghi hạn mức còn lại và chênh lệch trong cùng chu kỳ, không ghi nội dung phiên.
use crate::Snapshot;
use rusqlite::{params, Connection};
fn db() -> rusqlite::Result<Connection> {
    let path = crate::snapshot_path().with_file_name("usage.sqlite");
    let db = Connection::open(path)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS readings(provider TEXT,at INTEGER,remaining REAL,PRIMARY KEY(provider,at)); CREATE TABLE IF NOT EXISTS usage(provider TEXT,at INTEGER,used REAL,PRIMARY KEY(provider,at))")?;
    Ok(db)
}
pub fn record(snapshot: &Snapshot) -> rusqlite::Result<()> {
    let mut db = db()?;
    let tx = db.transaction()?;
    let now = chrono::Utc::now().timestamp();
    tx.execute("DELETE FROM usage WHERE at < ?1", [now - 604800])?;
    tx.execute("DELETE FROM readings WHERE at < ?1", [now - 604800])?;
    for (id, p) in &snapshot.provider_quotas {
        if p.stale || p.error.is_some() {
            continue;
        }
        if let Some(t) = p.activity.temp_metrics.quota_trends.get("session") {
            for &(at, remaining) in &t.samples {
                if (now - 604800..=now).contains(&at) && (0.0..=100.0).contains(&remaining) {
                    tx.execute(
                        "INSERT OR IGNORE INTO readings VALUES(?1,?2,?3)",
                        params![id, at, remaining],
                    )?;
                }
            }
            for pair in t.samples.windows(2) {
                let [(a, x), (b, y)] = pair else { continue };
                if b > a && b - a <= 1200 && x >= y && *b <= now && *b >= now - 604800 {
                    tx.execute(
                        "INSERT OR IGNORE INTO usage VALUES(?1,?2,?3)",
                        params![id, b, x - y],
                    )?;
                }
            }
        }
    }
    tx.commit()
}
pub fn series() -> rusqlite::Result<Vec<(String, i64, f64)>> {
    let db = db()?;
    let mut stmt =
        db.prepare("SELECT provider,at,remaining FROM readings WHERE at>=?1 ORDER BY at")?;
    let rows = stmt.query_map([chrono::Utc::now().timestamp() - 604800], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?))
    })?;
    rows.collect()
}
