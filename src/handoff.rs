//! Đối chiếu mốc agy-dart khi người dùng mở bàn giao. Không trả log, prompt hay lệnh.
use crate::{AppSettings, Snapshot};
use chrono::{DateTime, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use serde_json::Value;
use std::{fs, io::Read, path::Path, time::Duration};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    session_id: String,
    updated_at: DateTime<Utc>,
    files: usize,
    has_test: bool,
    has_build: bool,
    can_resume: bool,
}

fn read_json(path: &Path) -> Option<Value> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.len() > 65536 {
        return None;
    }
    serde_json::from_reader(fs::File::open(path).ok()?.take(65536)).ok()
}

fn tool_available(home: &Path) -> bool {
    let root = home.join(".gemini");
    let tool = root.join("antigravity/mcp/agy-dart_context/ctx_resume.json");
    root.join("config/plugins/agy-dart/context/server.js")
        .is_file()
        && read_json(&tool).is_some_and(|v| {
            v["name"] == "ctx_resume"
                && v.pointer("/parameters/properties/sessionId/type")
                    == Some(&Value::from("string"))
        })
}

fn inspect(
    home: &Path,
    id: &str,
    snapshot: &Snapshot,
    settings: &AppSettings,
    now: DateTime<Utc>,
) -> Option<Checkpoint> {
    let sid = id.strip_prefix("antigravity:")?;
    if settings.privacy_mode
        || !settings
            .enabled_providers
            .iter()
            .any(|p| p == "antigravity")
        || snapshot.schema_version != 1
        || sid.len() != 36
        || !sid.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
    {
        return None;
    }
    let sampled = DateTime::parse_from_rfc3339(&snapshot.updated_at).ok()?;
    if !(0..=crate::max_snapshot_age_secs(settings.refresh_interval_sec))
        .contains(&(now.timestamp() - sampled.timestamp()))
    {
        return None;
    }
    let mut sessions = snapshot.recent_sessions.iter().filter(|s| s.id == id);
    let session = sessions.next()?;
    if sessions.next().is_some() || session.provider != "antigravity" {
        return None;
    }
    let mut roots = crate::activity::antigravity_roots(home)
        .into_iter()
        .filter(|root| {
            root.join(sid)
                .join(".system_generated/logs/transcript.jsonl")
                .is_file()
        });
    let root = roots.next()?;
    if roots.next().is_some() {
        return None;
    }
    let store = home.join(".agy-dart");
    let config = store.join("config.json");
    if config.exists() {
        let cfg = read_json(&config)?;
        if !cfg.is_object() || !cfg["dbPath"].is_null() && cfg["dbPath"] != "" {
            return None;
        }
    }
    let db = store.join("context.db");
    if !fs::symlink_metadata(&db).ok()?.is_file() {
        return None;
    }
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    conn.busy_timeout(Duration::from_millis(150)).ok()?;
    conn.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;")
        .ok()?;
    let (stamp,files,has_test,has_build): (i64,usize,bool,bool) = conn.query_row(
        "SELECT updated_ts, json_array_length(modified_files_json),
         coalesce(json_type(last_test_json)='object',0), coalesce(json_type(last_build_json)='object',0)
         FROM session_checkpoints WHERE session_id=?1 COLLATE BINARY LIMIT 1",
        [sid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    ).ok()?;
    let updated_at = DateTime::from_timestamp_millis(stamp)?;
    let event = DateTime::parse_from_rfc3339(&session.updated_at).ok()?;
    if !(0..=6 * 3600).contains(&(now.timestamp() - updated_at.timestamp()))
        || event.timestamp() - updated_at.timestamp() > 300
    {
        return None;
    }
    // Không giả định tiến trình MCP của Orca dùng chung kho với ứng dụng mặc định.
    let can_resume = root == home.join(".gemini/antigravity/brain")
        && session.host.is_none()
        && tool_available(home);
    Some(Checkpoint {
        session_id: sid.to_owned(),
        updated_at,
        files,
        has_test,
        has_build,
        can_resume,
    })
}

pub fn checkpoint(id: &str) -> Option<Checkpoint> {
    checkpoint_visible(id, false)
}
pub fn checkpoint_visible(id: &str, reveal: bool) -> Option<Checkpoint> {
    let mut settings = crate::read_settings();
    if reveal {
        settings.privacy_mode = false;
    }
    if [
        "AGY_DART_DB_PATH",
        "CONTEXT_MODE_DB_PATH",
        "AGY_DART_CONFIG_PATH",
        "GEMINI_HOME",
    ]
    .iter()
    .any(|k| std::env::var_os(k).is_some())
    {
        return None;
    }
    inspect(
        &crate::home(),
        id,
        &crate::read_snapshot()?,
        &settings,
        Utc::now(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::activity::RecentSession;
    fn touch(path: &Path, body: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }
    #[test]
    fn exact_checkpoint_only() {
        let tmp = tempfile::tempdir().unwrap();
        let h = tmp.path();
        let sid = "9184a355-17cf-41e2-91d2-646636c2dab6";
        let id = format!("antigravity:{sid}");
        let now = Utc::now();
        let mut prefs = AppSettings::default();
        let mut snap = Snapshot {
            antigravity_session: None,
            schema_version: 1,
            updated_at: now.to_rfc3339(),
            provider_quotas: Default::default(),
            recent_sessions: vec![RecentSession {
                id: id.clone(),
                provider: "antigravity".into(),
                updated_at: now.to_rfc3339(),
                ..Default::default()
            }],
        };
        let rel = format!("{sid}/.system_generated/logs/transcript.jsonl");
        touch(&h.join(".gemini/antigravity/brain").join(&rel), "");
        assert!(inspect(h, &id, &snap, &prefs, now).is_none());
        fs::create_dir(h.join(".agy-dart")).unwrap();
        let db = Connection::open(h.join(".agy-dart/context.db")).unwrap();
        db.execute_batch("CREATE TABLE session_checkpoints(session_id TEXT PRIMARY KEY,updated_ts INTEGER,modified_files_json TEXT,last_test_json TEXT,last_build_json TEXT)").unwrap();
        db.execute(
            "INSERT INTO session_checkpoints VALUES ('other',?1,'[]',NULL,NULL)",
            [now.timestamp_millis()],
        )
        .unwrap();
        assert!(inspect(h, &id, &snap, &prefs, now).is_none());
        db.execute(
            "INSERT INTO session_checkpoints VALUES (?1,?2,'[1]',NULL,'{}')",
            rusqlite::params![sid, now.timestamp_millis()],
        )
        .unwrap();
        assert!(!inspect(h, &id, &snap, &prefs, now).unwrap().can_resume);
        touch(
            &h.join(".gemini/config/plugins/agy-dart/context/server.js"),
            "",
        );
        touch(
            &h.join(".gemini/antigravity/mcp/agy-dart_context/ctx_resume.json"),
            r#"{"name":"ctx_resume","parameters":{"properties":{"sessionId":{"type":"string"}}}}"#,
        );
        let cp = inspect(h, &id, &snap, &prefs, now).unwrap();
        assert!(cp.can_resume && cp.has_build && !cp.has_test && cp.files == 1);
        for bad in [
            "codex:1",
            "antigravity:../",
            "antigravity:all",
            "antigravity:00000000-0000-0000-0000-000000000000",
        ] {
            assert!(inspect(h, bad, &snap, &prefs, now).is_none());
        }
        prefs.privacy_mode = true;
        assert!(inspect(h, &id, &snap, &prefs, now).is_none());
        prefs.privacy_mode = false;
        assert!(inspect(h, &id, &snap, &prefs, now + chrono::Duration::hours(1)).is_none());
        snap.recent_sessions[0].host = Some("Orca".into());
        assert!(!inspect(h, &id, &snap, &prefs, now).unwrap().can_resume);
        snap.recent_sessions[0].host = None;
        db.execute(
            "UPDATE session_checkpoints SET updated_ts=updated_ts-301000",
            [],
        )
        .unwrap();
        assert!(inspect(h, &id, &snap, &prefs, now).is_none());
        db.execute(
            "UPDATE session_checkpoints SET updated_ts=updated_ts+301000",
            [],
        )
        .unwrap();
        touch(
            &h.join(".config/orca/agy-sessions/test/brain").join(rel),
            "",
        );
        assert!(inspect(h, &id, &snap, &prefs, now).is_none());
    }
}
