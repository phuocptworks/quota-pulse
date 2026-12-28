use super::*;
use chrono::DateTime;

const HOUR: i64 = 3600;

fn rfc(at: i64) -> String {
    DateTime::from_timestamp(at, 0).unwrap().to_rfc3339()
}

/// `(nguồn, phiên còn %, phiên cấp lại sau giây, tuần còn %, tuần cấp lại sau giây)`.
type Source = (&'static str, f64, i64, f64, i64);

const SURPLUS: [Source; 2] = [
    ("claude", 80.0, 3 * HOUR, 60.0, 28 * HOUR),
    ("codex", 5.0, 2 * HOUR, 80.0, 65 * HOUR),
];
/// Antigravity còn 12% phiên, 40 phút nữa cấp lại: đang mở xài nốt.
const OPENED: Source = ("antigravity", 12.0, 2400, 50.0, 100 * HOUR);

struct Box_ {
    _dir: tempfile::TempDir,
    env: Env,
    now: i64,
}

fn sandbox(sources: &[Source]) -> Box_ {
    let dir = tempfile::tempdir().unwrap();
    let now = chrono::Utc::now().timestamp();
    let env = Env {
        private_hook: dir.path().join("quota_priority.py"),
        settings: AppSettings::default(),
        snapshot: dir.path().join("snapshot.json"),
        state_dir: dir.path().join("agent-hook"),
    };
    let sandbox = Box_ {
        _dir: dir,
        env,
        now,
    };
    sandbox.write(sources, now);
    sandbox
}

impl Box_ {
    fn write(&self, sources: &[Source], sampled: i64) {
        let providers: serde_json::Map<String, Value> = sources
            .iter()
            .map(|&(id, session, session_in, weekly, week_in)| {
                let window = |kind: &str, pct: f64, secs: i64| {
                    json!({"id":kind,"percentRemaining":pct,"resetsAt":rfc(self.now + secs)})
                };
                let provider = json!({"providerLabel":id,"error":null,"stale":false,
                    "quotaSampledAt":rfc(sampled),"activity":crate::activity::Activity::default(),
                    "windows":[window("session", session, session_in), window("weekly", weekly, week_in)]});
                (id.to_owned(), provider)
            })
            .collect();
        let snapshot = json!({"schemaVersion":1,"updatedAt":rfc(sampled),"providerQuotas":providers});
        fs::write(&self.env.snapshot, snapshot.to_string()).unwrap();
        let db = Connection::open(self.env.snapshot.with_file_name("usage.sqlite")).unwrap();
        weekly::init(&db).unwrap();
        db.execute("DELETE FROM weekly", []).unwrap();
        for &(id, _, _, remaining, week_in) in sources {
            db.execute(
                "INSERT INTO weekly VALUES(?1,?2,?3,?4)",
                rusqlite::params![id, sampled, remaining, self.now + week_in],
            )
            .unwrap();
        }
    }

    fn ask(&self, agent: Agent, input: Value) -> Option<String> {
        respond(agent, input.to_string().as_bytes(), &self.env, self.now)
    }
}

fn event(agent: Agent, session: &str) -> Value {
    match agent {
        Agent::Antigravity => json!({"hookEventName":"PreInvocation","conversationId":session,
            "invocationNum":0,"lastUserInput":"BÍ MẬT"}),
        _ => json!({"hook_event_name":"UserPromptSubmit","session_id":session,"prompt":"BÍ MẬT"}),
    }
}

fn text_of(agent: Agent, output: &str) -> String {
    let value: Value = match agent {
        Agent::Claude => return output.into(),
        _ => serde_json::from_str(output).unwrap(),
    };
    match agent {
        Agent::Codex => {
            assert_eq!(value["hookSpecificOutput"]["hookEventName"], "UserPromptSubmit");
            value["hookSpecificOutput"]["additionalContext"]
                .as_str()
                .unwrap()
                .into()
        }
        _ => {
            assert_eq!(value.as_object().unwrap().len(), 1);
            value["injectSteps"][0]["systemMessage"]["systemMessage"]
                .as_str()
                .unwrap()
                .into()
        }
    }
}

#[test]
fn output_shapes_and_both_languages() {
    let mut box_ = sandbox(&[SURPLUS[0], SURPLUS[1], OPENED]);
    for (language, vi) in [("vi", true), ("en", false)] {
        box_.env.settings.language = language.into();
        for agent in Agent::ALL {
            let session = format!("{language}-{}", agent.id());
            let out = box_.ask(agent, event(agent, &session)).unwrap();
            let text = text_of(agent, &out);
            assert!(text.starts_with("Quota Pulse: "), "{text}");
            assert!(!text.contains("BÍ MẬT"));
            let lines: Vec<_> = text.lines().collect();
            assert_eq!(lines.len(), 6, "{text}");
            // Thứ tự theo giờ cấp lại.
            assert!(lines[1].starts_with("1. Claude") && lines[2].starts_with("2. Codex"));
            let at = clock(box_.now + 28 * HOUR, vi);
            assert!(lines[1].contains(&at) && lines[1].contains("60%") && lines[1].contains("28"));
            assert!(!lines[1].contains(if vi { "Phiên" } else { "session" }));
            assert!(lines[2].contains(&clock(box_.now + 2 * HOUR, vi)));
            assert!(lines[2].contains(if vi { "Phiên 5 giờ đã gần hết" } else { "5-hour session is nearly used up" }));
            assert!(lines[3].starts_with("- Antigravity") && lines[3].contains("12%"));
            // Codex hết phiên, Antigravity không nằm trong danh sách dư: cả hai nhận lời gợi ý.
            let here = agent == Agent::Claude;
            let advice = match (vi, here) {
                (true, true) => "nên cứ nhận việc lớn",
                (false, true) => "so take on large tasks",
                (true, false) => "gợi ý Claude một lần",
                (false, false) => "suggest Claude once",
            };
            assert!(lines[4].contains(advice), "{text}");
            for word in ["PROTOCOL", "picker", "model", "Worker", "Phước"] {
                assert!(!text.contains(word), "{word}");
            }
            println!("--- {language} {}\n{text}", agent.id());
        }
    }
    advice_skips_blocked_and_opened();
}

fn advice_skips_blocked_and_opened() {
    let row = |provider: &str, blocked: bool| Surplus {
        provider: provider.into(),
        remaining: 60.0,
        resets_at: 100 * HOUR,
        blocked_until: blocked.then_some(HOUR),
    };
    let window = |provider: &str| weekly::OpenedWindow {
        provider: provider.into(),
        window: "session".into(),
        remaining: 12.0,
        reserve: 10.0,
        resets_at: HOUR,
    };
    let en = |agent, surplus: &[Surplus], opened: &[weekly::OpenedWindow]| {
        compose(agent, false, surplus, opened, 0)
    };
    let fine = "so take on large tasks";
    // Bên đang chạy hết phiên, còn bên khác dùng được.
    let text = en(Agent::Claude, &[row("claude", true), row("codex", false)], &[]);
    assert!(text.starts_with("Quota Pulse: these AIs have plenty of weekly quota left. Whatever is unused at the reset is lost."));
    assert!(!text.contains(fine) && text.contains("suggest Codex once"), "{text}");
    // Bên đầu hết phiên, gợi ý bên thứ hai; danh sách giữ thứ tự.
    let text = en(Agent::Antigravity, &[row("claude", true), row("codex", false)], &[]);
    assert!(text.contains("1. Claude") && text.contains("2. Codex"));
    assert!(text.contains("suggest Codex once"), "{text}");
    // Tất cả hết phiên: bỏ câu khuyên.
    let all = [row("claude", true), row("codex", true)];
    for agent in Agent::ALL {
        let text = en(agent, &all, &[]);
        assert!(!text.contains(fine) && !text.contains("suggest"), "{text}");
        assert_eq!(text.lines().count(), 4, "{text}");
    }
    // Bên đang chạy có phiên mở xài nốt.
    let two = [row("claude", false), row("codex", false)];
    let text = en(Agent::Claude, &two, &[window("claude")]);
    assert!(!text.contains(fine) && text.contains("suggest Codex once"), "{text}");
    let text = en(Agent::Claude, &two[..1], &[window("claude")]);
    assert!(!text.contains(fine) && !text.contains("suggest"), "{text}");
}

#[test]
fn only_opened_window_and_disabled_providers() {
    let mut box_ = sandbox(&[OPENED]);
    box_.env.settings.language = "vi".into();
    let text = box_.ask(Agent::Claude, event(Agent::Claude, "a")).unwrap();
    assert_eq!(text.lines().count(), 3, "{text}");
    assert!(text.starts_with("Quota Pulse: có quota sắp tới giờ cấp lại, chưa dùng thì mất."));
    println!("--- chỉ cửa sổ mở\n{text}");
    box_.env.settings.enabled_providers = vec!["claude".into()];
    assert_eq!(box_.ask(Agent::Claude, event(Agent::Claude, "b")), None);
    box_.write(&[SURPLUS[0], SURPLUS[1], OPENED], box_.now);
    box_.env.settings.enabled_providers = vec!["codex".into()];
    let text = box_.ask(Agent::Claude, event(Agent::Claude, "c")).unwrap();
    assert!(text.contains("1. Codex") && !text.contains("Claude còn") && !text.contains("Antigravity"));
}

#[test]
fn silent_cases() {
    let box_ = sandbox(&SURPLUS);
    let claude = Agent::Claude;
    for input in [
        json!({"hook_event_name":"PreToolUse","session_id":"s"}),
        json!({"session_id":"s"}),
        json!([]),
        json!("x"),
        json!({"hook_event_name":5}),
    ] {
        assert_eq!(box_.ask(claude, input.clone()), None, "{input}");
        assert_eq!(box_.ask(Agent::Codex, input), None);
    }
    for input in [
        json!({"hookEventName":"Stop","conversationId":"c"}),
        json!({"hookEventName":"SessionStart","conversationId":"c"}),
        json!({"hookEventName":"PreInvocation","conversationId":"c","rootConversationId":"r"}),
    ] {
        assert_eq!(box_.ask(Agent::Antigravity, input.clone()), None, "{input}");
    }
    assert!(!box_.env.state_dir.exists());
    assert!(box_
        .ask(Agent::Antigravity, json!({"hookEventName":"PreInvocation",
            "conversationId":"r","rootConversationId":"r"}))
        .is_some());
    for bad in [&b""[..], b"{", b"\xff\xfe", b"null"] {
        assert_eq!(respond(claude, bad, &box_.env, box_.now), None);
    }
    // Hook riêng của máy còn thì hook của app im.
    fs::write(&box_.env.private_hook, "").unwrap();
    assert_eq!(box_.ask(claude, event(claude, "s")), None);
    fs::remove_file(&box_.env.private_hook).unwrap();
    // Không có gì dư hay mở.
    box_.write(&[("claude", 80.0, HOUR, 20.0, 100 * HOUR)], box_.now);
    assert_eq!(box_.ask(claude, event(claude, "t")), None);
}

#[test]
fn huge_input_is_drained_and_capped() {
    let box_ = sandbox(&SURPLUS);
    let mut input = json!({"hook_event_name":"UserPromptSubmit","session_id":"s",
        "prompt":"a".repeat(3 * MAX_INPUT)})
    .to_string()
    .into_bytes();
    let mut source = std::io::Cursor::new(&input);
    let kept = read_input(&mut source);
    assert_eq!(kept.len(), MAX_INPUT);
    assert_eq!(source.position() as usize, input.len());
    assert_eq!(respond(Agent::Claude, &kept, &box_.env, box_.now), None);
    input.truncate(10);
    assert_eq!(read_input(&input[..]), input);
}

#[test]
fn missing_locked_database_and_stale_snapshot() {
    let box_ = sandbox(&[SURPLUS[0], OPENED]);
    let claude = Agent::Claude;
    let db_path = box_.env.snapshot.with_file_name("usage.sqlite");
    // DB đang bị khóa ghi: vẫn còn dòng cửa sổ mở từ snapshot, không treo.
    let writer = Connection::open(&db_path).unwrap();
    writer.execute_batch("BEGIN EXCLUSIVE").unwrap();
    let started = std::time::Instant::now();
    let text = box_.ask(claude, event(claude, "locked")).unwrap();
    assert!(started.elapsed() < Duration::from_secs(1));
    assert!(!text.contains("1. ") && text.contains("- Antigravity"), "{text}");
    drop(writer);
    fs::remove_file(&db_path).unwrap();
    let text = box_.ask(claude, event(claude, "missing")).unwrap();
    assert!(!text.contains("1. "));
    assert!(!db_path.exists(), "đường đọc không được tạo DB");
    fs::write(&db_path, "không phải sqlite").unwrap();
    assert!(box_.ask(claude, event(claude, "corrupt")).is_some());
    fs::remove_file(&db_path).unwrap();
    // Snapshot quá 15 phút: không còn cửa sổ mở. DB quá 30 phút: không còn quota dư.
    box_.write(&[SURPLUS[0], OPENED], box_.now - 1000);
    let text = box_.ask(claude, event(claude, "old-snapshot")).unwrap();
    assert!(text.contains("1. Claude") && !text.contains("- Antigravity"));
    box_.write(&[SURPLUS[0], OPENED], box_.now - 1900);
    assert_eq!(box_.ask(claude, event(claude, "old")), None);
    fs::remove_file(&box_.env.snapshot).unwrap();
    assert_eq!(box_.ask(claude, event(claude, "none")), None);
}

#[test]
fn repeats_only_on_change_or_after_an_hour() {
    let mut box_ = sandbox(&SURPLUS);
    let claude = Agent::Claude;
    let start = box_.now;
    let send = |b: &Box_| b.ask(claude, event(claude, "phiên")).is_some();
    assert!(send(&box_));
    assert!(!send(&box_));
    // Agent khác hay phiên khác là lần đầu của nó.
    assert!(box_.ask(Agent::Codex, event(Agent::Codex, "phiên")).is_some());
    assert!(box_.ask(claude, event(claude, "khác")).is_some());
    // Lệch nhẹ: cùng bậc 10 điểm, giờ cấp lại trong sai số.
    let (claude_row, codex_row) = (SURPLUS[0], SURPLUS[1]);
    box_.write(&[(claude_row.0, 80.0, 3 * HOUR, 61.5, 28 * HOUR + 200), codex_row], start);
    assert!(!send(&box_));
    // Đổi bậc.
    box_.write(&[(claude_row.0, 80.0, 3 * HOUR, 59.0, 28 * HOUR), codex_row], start);
    assert!(send(&box_));
    assert!(!send(&box_));
    // Giờ cấp lại đổi quá sai số.
    box_.write(&[(claude_row.0, 80.0, 3 * HOUR, 59.0, 29 * HOUR), codex_row], start);
    assert!(send(&box_));
    // Phiên chuyển sang tạm dừng.
    box_.write(&[(claude_row.0, 2.0, 3 * HOUR, 59.0, 29 * HOUR), codex_row], start);
    assert!(send(&box_));
    // Thứ hạng đổi (bớt một nguồn).
    box_.write(&[codex_row], start);
    assert!(send(&box_));
    assert!(!send(&box_));
    // Qua 60 phút thì nhắc lại.
    box_.now = start + 3599;
    box_.write(&[codex_row], box_.now);
    box_.write(&[("codex", 5.0, 2 * HOUR - 3599, 80.0, 65 * HOUR - 3599)], box_.now);
    assert!(!send(&box_));
    box_.now = start + 3600;
    box_.write(&[("codex", 5.0, 2 * HOUR - 3600, 80.0, 65 * HOUR - 3600)], box_.now);
    assert!(send(&box_));
    // Không có mã phiên thì lần nào cũng gửi.
    for _ in 0..2 {
        assert!(box_
            .ask(claude, json!({"hook_event_name":"UserPromptSubmit"}))
            .is_some());
    }
}

#[test]
fn state_files_are_private_hashed_and_expire() {
    use std::os::unix::fs::MetadataExt;
    let box_ = sandbox(&SURPLUS);
    let dir = &box_.env.state_dir;
    fs::create_dir(dir).unwrap();
    let old = dir.join("cu");
    fs::write(&old, "{}").unwrap();
    fs::File::options()
        .write(true)
        .open(&old)
        .unwrap()
        .set_modified(SystemTime::now() - Duration::from_secs(8 * 86_400))
        .unwrap();
    let session = "../../nguy hiểm";
    assert!(box_.ask(Agent::Claude, event(Agent::Claude, session)).is_some());
    assert!(!old.exists());
    let files: Vec<_> = fs::read_dir(dir).unwrap().flatten().collect();
    assert_eq!(files.len(), 1);
    let name = files[0].file_name().into_string().unwrap();
    assert_eq!(name, state_name(Agent::Claude, session));
    assert!(name.len() == 16 && name.bytes().all(|b| b.is_ascii_hexdigit()));
    assert_eq!(files[0].metadata().unwrap().mode() & 0o777, 0o600);
    assert_eq!(fs::metadata(dir).unwrap().mode() & 0o777, 0o700);
    assert!(!fs::read_to_string(files[0].path()).unwrap().contains("BÍ MẬT"));
    // Không ghi được trạng thái thì im, tránh nhắc lại ở mọi lượt.
    fs::remove_dir_all(dir).unwrap();
    fs::write(dir, "").unwrap();
    assert_eq!(box_.ask(Agent::Claude, event(Agent::Claude, "x")), None);
}

#[test]
fn hook_never_writes_quota_data() {
    let box_ = sandbox(&SURPLUS);
    let files = [
        box_.env.snapshot.clone(),
        box_.env.snapshot.with_file_name("usage.sqlite"),
    ];
    let before: Vec<_> = files.iter().map(|f| fs::read(f).unwrap()).collect();
    assert!(box_.ask(Agent::Claude, event(Agent::Claude, "s")).is_some());
    let after: Vec<_> = files.iter().map(|f| fs::read(f).unwrap()).collect();
    assert!(before == after);
}
