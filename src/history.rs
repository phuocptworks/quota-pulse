//! Ghi hạn mức còn lại và chênh lệch trong cùng chu kỳ, không ghi nội dung phiên.
use crate::Snapshot;
use rusqlite::{params, Connection, OptionalExtension};
use std::{path::Path, time::Duration};

const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

pub(crate) fn open_at(path: &Path) -> rusqlite::Result<Connection> {
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        let _ = std::fs::create_dir_all(dir);
    }
    let db = Connection::open(path)?;
    // Giữ nguyên journal_mode mặc định để công cụ khác vẫn đọc trực tiếp được DB.
    db.busy_timeout(BUSY_TIMEOUT)?;
    Ok(db)
}

pub(crate) fn has_table(db: &Connection, name: &str) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |_| Ok(()),
    )
    .optional()
    .map(|row| row.is_some())
}

fn db() -> rusqlite::Result<Connection> {
    let path = crate::snapshot_path().with_file_name("usage.sqlite");
    let db = open_at(&path)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS readings(provider TEXT,at INTEGER,remaining REAL,PRIMARY KEY(provider,at)); CREATE TABLE IF NOT EXISTS usage(provider TEXT,at INTEGER,used REAL,PRIMARY KEY(provider,at))")?;
    crate::weekly::init(&db)?;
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
    crate::weekly::record_tx(&tx, snapshot, now)?;
    tx.commit()
}
pub fn series() -> rusqlite::Result<Vec<(String, i64, f64)>> {
    let path = crate::snapshot_path().with_file_name("usage.sqlite");
    let db = open_at(&path)?;
    if !has_table(&db, "readings")? {
        return Ok(vec![]);
    }
    let mut stmt =
        db.prepare("SELECT provider,at,remaining FROM readings WHERE at>=?1 ORDER BY at")?;
    let rows = stmt.query_map([chrono::Utc::now().timestamp() - 604800], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?))
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn open_at_creates_parent_sets_busy_timeout_and_keeps_journal_mode() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("missing/nested/usage.sqlite");
        let db = open_at(&path).unwrap();
        assert!(path.parent().unwrap().is_dir());

        let timeout: i64 = db
            .query_row("PRAGMA busy_timeout", [], |r| r.get(0))
            .unwrap();
        assert_eq!(timeout, 5000);
        let journal: String = db
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        assert_ne!(journal.to_ascii_lowercase(), "wal");

        // Giữ khóa ghi ngắn trên kết nối 1, kết nối 2 phải chờ được nhờ busy_timeout.
        crate::weekly::init(&db).unwrap();
        let (locked_tx, locked_rx) = mpsc::channel();
        let path_bg = path.clone();
        let handle = std::thread::spawn(move || {
            let mut writer = open_at(&path_bg).unwrap();
            let tx = writer
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .unwrap();
            tx.execute("INSERT INTO weekly VALUES('codex', 100, 80.0, NULL)", [])
                .unwrap();
            locked_tx.send(()).unwrap();
            std::thread::sleep(Duration::from_millis(120));
            tx.commit().unwrap();
        });
        locked_rx.recv().unwrap();
        db.execute("INSERT INTO weekly VALUES('claude', 101, 70.0, NULL)", [])
            .unwrap();
        handle.join().unwrap();
        let count: i64 = db
            .query_row("SELECT COUNT(*) FROM weekly", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 2);
    }
}
