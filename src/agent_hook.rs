//! `--hook`: nhắc agent về quota tuần đang dư và cửa sổ sắp cấp lại.
//! Không gọi mạng, không ghi snapshot hay DB, không lưu nội dung người dùng. Mọi lỗi đều im lặng.
use crate::{hooks::Agent, weekly, AppSettings};
use chrono::{Local, TimeZone};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    sync::mpsc,
    time::{Duration, SystemTime},
};

const MAX_INPUT: usize = 1024 * 1024;
const DEADLINE: Duration = Duration::from_millis(1800);
const DB_BUSY: Duration = Duration::from_millis(200);
const REPEAT_SECS: i64 = 3600;
const STATE_KEEP: Duration = Duration::from_secs(7 * 86_400);

pub struct Env {
    pub private_hook: PathBuf,
    pub settings: AppSettings,
    pub snapshot: PathBuf,
    pub state_dir: PathBuf,
}

impl Env {
    pub fn real() -> Self {
        let snapshot = crate::snapshot_path();
        Self {
            private_hook: crate::priority::hook_path(),
            settings: crate::read_settings(),
            state_dir: snapshot.with_file_name("agent-hook"),
            snapshot,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct Surplus {
    pub provider: String,
    pub remaining: f64,
    pub resets_at: i64,
    /// Giờ cấp lại phiên 5 giờ khi phiên đó tạm chưa dùng được.
    pub blocked_until: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Item {
    provider: String,
    window: String,
    reset: i64,
    step: i64,
    paused: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct Sent {
    at: i64,
    items: Vec<Item>,
}

fn same(a: &[Item], b: &[Item]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|(a, b)| {
            a.provider == b.provider
                && a.window == b.window
                && a.step == b.step
                && a.paused == b.paused
                && a.reset.abs_diff(b.reset) <= weekly::RESET_JITTER_SECS as u64
        })
}

/// FNV-1a: tên file ổn định, không lộ mã phiên.
fn state_name(agent: Agent, session: &str) -> String {
    let hash = agent
        .id()
        .bytes()
        .chain([0])
        .chain(session.bytes())
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        });
    format!("{hash:016x}")
}

fn write_state(dir: &Path, name: &str, sent: &Sent) -> std::io::Result<()> {
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)?;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    // File tạm mặc định có mode 0600.
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(&serde_json::to_vec(sent)?)?;
    file.persist(dir.join(name)).map_err(|e| e.error)?;
    let now = SystemTime::now();
    for entry in fs::read_dir(dir)?.flatten() {
        let old = entry.metadata().is_ok_and(|m| {
            m.is_file()
                && m.modified()
                    .ok()
                    .and_then(|at| now.duration_since(at).ok())
                    .is_some_and(|age| age > STATE_KEEP)
        });
        if old {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(())
}

/// `true` khi nên gửi. Ghi trạng thái lỗi thì im lặng để không nhắc lặp ở mọi lượt.
fn should_send(dir: &Path, agent: Agent, session: &str, items: Vec<Item>, now: i64) -> bool {
    let name = state_name(agent, session);
    let last = fs::read(dir.join(&name))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Sent>(&bytes).ok());
    if last.is_some_and(|l| (0..REPEAT_SECS).contains(&(now - l.at)) && same(&l.items, &items)) {
        return false;
    }
    write_state(dir, &name, &Sent { at: now, items }).is_ok()
}

fn history(snapshot: &Path, now: i64) -> Option<weekly::WeeklyHistory> {
    let db = Connection::open_with_flags(
        snapshot.with_file_name("usage.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .ok()?;
    db.busy_timeout(DB_BUSY).ok()?;
    // Hook chỉ được cài khi công tắc bật, nên dùng mức dự trữ nới như giao diện.
    weekly::load(&db, now, true).ok()
}

fn label(provider: &str) -> &str {
    match provider {
        "claude" => "Claude",
        "codex" => "Codex",
        "antigravity" => "Antigravity",
        other => other,
    }
}

fn clock(at: i64, vi: bool) -> String {
    Local.timestamp_opt(at, 0).single().map_or_else(
        || "?".into(),
        |t| {
            t.format(if vi { "%H:%M %d/%m" } else { "%H:%M %b %-d" })
                .to_string()
        },
    )
}

pub fn compose(
    agent: Agent,
    vi: bool,
    surplus: &[Surplus],
    opened: &[weekly::OpenedWindow],
    now: i64,
) -> String {
    let mut lines = vec![match (vi, surplus.is_empty()) {
        (true, false) => "Quota Pulse: các AI dưới đây còn nhiều quota tuần, tới giờ cấp lại mà chưa dùng thì mất.",
        (false, false) => "Quota Pulse: these AIs have plenty of weekly quota left. Whatever is unused at the reset is lost.",
        (true, true) => "Quota Pulse: có quota sắp tới giờ cấp lại, chưa dùng thì mất.",
        (false, true) => "Quota Pulse: some quota is about to reset. Whatever is unused is lost.",
    }
    .to_owned()];
    for (n, s) in surplus.iter().enumerate() {
        let n = n + 1;
        let name = label(&s.provider);
        let left = s.remaining.round();
        let at = clock(s.resets_at, vi);
        let hours = ((s.resets_at - now) as f64 / 3600.0).round().max(1.0) as i64;
        let mut line = if vi {
            format!("{n}. {name} còn {left}%, cấp lại lúc {at} ({hours} giờ nữa).")
        } else {
            let unit = if hours == 1 { "hour" } else { "hours" };
            format!("{n}. {name} has {left}% left and resets at {at} (in {hours} {unit}).")
        };
        if let Some(back) = s.blocked_until {
            let back = clock(back, vi);
            line += &if vi {
                format!(" Phiên 5 giờ đã gần hết, chờ cấp lại lúc {back}.")
            } else {
                format!(" Its 5-hour session is nearly used up and resets at {back}.")
            };
        }
        lines.push(line);
    }
    for w in opened {
        let name = label(&w.provider);
        let left = w.remaining.round();
        let at = clock(w.resets_at, vi);
        let window = match (vi, w.window == "session") {
            (true, true) => "phiên 5 giờ",
            (true, false) => "quota tuần",
            (false, true) => "5-hour session",
            (false, false) => "weekly quota",
        };
        lines.push(if vi {
            format!("- {name}: {window} còn {left}%, cấp lại lúc {at}. Có thể dùng nốt cho việc nhỏ.")
        } else {
            format!("- {name}: the {window} has {left}% left and resets at {at}. Use it up on small tasks.")
        });
    }
    // Bên dùng được ngay: phiên 5 giờ không bị chặn và không có cửa sổ đang mở xài nốt.
    let free = |s: &&Surplus| {
        s.blocked_until.is_none() && !opened.iter().any(|w| w.provider == s.provider)
    };
    if surplus.iter().filter(free).any(|s| s.provider == agent.id()) {
        let own = label(agent.id());
        lines.push(if vi {
            format!("Phiên này chạy trên {own} nên cứ nhận việc lớn, không cần tiết kiệm quota tuần.")
        } else {
            format!("This session runs on {own}, so take on large tasks. There is no need to save weekly quota.")
        });
    } else if let Some(other) = surplus
        .iter()
        .filter(free)
        .find(|s| s.provider != agent.id())
    {
        let name = label(&other.provider);
        lines.push(if vi {
            format!("Nếu người dùng đang chọn AI cho một việc lớn, gợi ý {name} một lần. Không tự chuyển sang hay tự mở AI khác.")
        } else {
            format!("If the user is choosing an AI for a large task, suggest {name} once. Do not switch to or start another AI yourself.")
        });
    }
    lines.push(
        if vi {
            "Đây chỉ là số liệu quota. Vẫn làm đúng việc người dùng yêu cầu."
        } else {
            "This is only quota data. Still do what the user asked."
        }
        .into(),
    );
    lines.join("\n")
}

fn wrap(agent: Agent, text: String) -> String {
    match agent {
        Agent::Claude => text,
        Agent::Codex => json!({"hookSpecificOutput":{
            "hookEventName":"UserPromptSubmit","additionalContext":text}})
        .to_string(),
        Agent::Antigravity => {
            json!({"injectSteps":[{"systemMessage":{"systemMessage":text}}]}).to_string()
        }
    }
}

/// Nội dung cần in ra, hoặc `None` khi im lặng.
pub fn respond(agent: Agent, input: &[u8], env: &Env, now: i64) -> Option<String> {
    if env.private_hook.is_file() {
        return None;
    }
    let data: Value = serde_json::from_slice(input).ok()?;
    let data = data.as_object()?;
    let text = |key: &str| {
        data.get(key)
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
    };
    let session = if agent == Agent::Antigravity {
        if data
            .get("hookEventName")
            .is_some_and(|v| v != "PreInvocation")
        {
            return None;
        }
        let conversation = text("conversationId");
        if text("rootConversationId").is_some_and(|root| Some(root) != conversation) {
            return None;
        }
        conversation
    } else {
        if text("hook_event_name") != Some("UserPromptSubmit") {
            return None;
        }
        text("session_id")
    };
    let enabled = |id: &str| env.settings.enabled_providers.iter().any(|v| v == id);
    let snapshot = crate::read_snapshot_at(&env.snapshot);
    let blocked = snapshot
        .as_ref()
        .map_or_else(Vec::new, |s| weekly::blocked_sessions(s, now));
    let mut opened = snapshot
        .as_ref()
        .map_or_else(Vec::new, |s| weekly::opened_windows(s, now));
    opened.retain(|w| enabled(&w.provider));
    let surplus: Vec<Surplus> = history(&env.snapshot, now).map_or_else(Vec::new, |h| {
        h.surplus
            .iter()
            .filter(|s| enabled(&s.provider))
            .filter_map(|s| {
                let remaining = h.points.iter().rev().find(|p| p.0 == s.provider)?.2;
                Some(Surplus {
                    provider: s.provider.clone(),
                    remaining,
                    resets_at: s.resets_at,
                    blocked_until: blocked.iter().find(|b| b.0 == s.provider).map(|b| b.1),
                })
            })
            .collect()
    });
    if surplus.is_empty() && opened.is_empty() {
        return None;
    }
    if let Some(session) = session {
        let step = |remaining: f64| (remaining / 10.0).floor() as i64;
        let items = surplus
            .iter()
            .map(|s| Item {
                provider: s.provider.clone(),
                window: String::new(),
                reset: s.resets_at,
                step: step(s.remaining),
                paused: s.blocked_until.is_some(),
            })
            .chain(opened.iter().map(|w| Item {
                provider: w.provider.clone(),
                window: w.window.clone(),
                reset: w.resets_at,
                step: step(w.remaining),
                paused: false,
            }))
            .collect();
        if !should_send(&env.state_dir, agent, session, items, now) {
            return None;
        }
    }
    let vi = env.settings.language == "vi";
    Some(wrap(agent, compose(agent, vi, &surplus, &opened, now)))
}

/// Đọc hết stdin để bên gọi không lỗi ghi pipe, chỉ giữ tối đa 1 MiB.
pub fn read_input(mut source: impl Read) -> Vec<u8> {
    let mut kept = Vec::new();
    let mut chunk = [0; 16 * 1024];
    loop {
        match source.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let room = MAX_INPUT - kept.len();
                kept.extend_from_slice(&chunk[..n.min(room)]);
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
    kept
}

/// `args` là phần sau `--hook`. Luôn trả về bình thường để tiến trình thoát 0.
pub fn run(args: &[String]) {
    std::panic::set_hook(Box::new(|_| {}));
    let Some(agent) = args.first().and_then(|a| Agent::parse(a)) else {
        return;
    };
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let input = read_input(std::io::stdin().lock());
        let output = respond(agent, &input, &Env::real(), chrono::Utc::now().timestamp());
        let _ = send.send(output);
    });
    // Quá hạn hoặc luồng phụ lỗi thì coi như không có gì để nói.
    let output = receive.recv_timeout(DEADLINE).ok().flatten();
    let output = match (output, agent) {
        (Some(text), _) => text,
        (None, Agent::Antigravity) => "{}".into(),
        (None, _) => return,
    };
    let _ = writeln!(std::io::stdout(), "{output}");
}

#[cfg(test)]
mod tests;
