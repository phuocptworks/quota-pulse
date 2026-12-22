use chrono::{TimeZone, Utc};
use quota_pulse::{
    activity::{quota_rates, read_log},
    Limit, Provider, Snapshot,
};
use serde_json::json;
use std::collections::BTreeMap;
fn now() -> chrono::DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 7, 12, 0, 0).unwrap()
}
fn parse(
    provider: &str,
    records: &[serde_json::Value],
    idle: i64,
) -> quota_pulse::activity::Activity {
    use std::io::Write;
    let mut file = tempfile::NamedTempFile::new().unwrap();
    for v in records {
        writeln!(file, "{v}").unwrap();
    }
    read_log(
        provider,
        file.path(),
        now() + chrono::Duration::seconds(idle),
    )
}
fn anti(at: &str, step: u64) -> serde_json::Value {
    json!({"type":"PLANNER_RESPONSE","created_at":at,"step_index":step,"input_tokens":20,"cache_read_tokens":80,"output_tokens":10})
}
#[test]
fn strict_idle_and_missing() {
    assert_eq!(
        parse("antigravity", &[anti("2026-12-07T11:54:59.500Z", 1)], 0)
            .temp_metrics
            .cold_risk,
        Some(true)
    );
    let record = anti("2026-12-07T12:00:00Z", 1);
    assert_eq!(
        parse("antigravity", &[record.clone()], 300)
            .temp_metrics
            .cold_risk,
        Some(false)
    );
    assert_eq!(
        parse("antigravity", &[record], 301).temp_metrics.cold_risk,
        Some(true)
    );
    let absent = parse("antigravity", &[], 0);
    assert!(absent.temp_metrics.idle_seconds.is_none());
    assert!(absent.temp_metrics.cold_risk.is_none());
    let partial = json!({"type":"PLANNER_RESPONSE","created_at":"2026-12-07T12:00:00Z","input_tokens":20,"output_tokens":10});
    assert!(parse("antigravity", &[partial], 0)
        .temp_metrics
        .tokens_per_turn
        .is_none());
}
#[test]
fn anti_arithmetic_dedupe_and_capacity() {
    let a = anti("2026-12-07T11:59:00Z", 1);
    let b = anti("2026-12-07T12:00:00Z", 2);
    let result = parse("antigravity", &[a, b.clone(), b], 0);
    assert_eq!(result.context_tokens, Some(100));
    assert_eq!(result.temp_metrics.cache_hit_percent, Some(80.0));
    assert_eq!(result.temp_metrics.tokens_per_turn, Some(110));
    assert_eq!(result.temp_metrics.tokens_per_hour, Some(6600.0));
    assert_eq!(result.temp_metrics.sample_seconds, Some(60));
    assert_eq!(result.temp_metrics.context_percent, None);
}
#[test]
fn provider_denominators() {
    let codex = json!({"type":"event_msg","timestamp":"2026-12-07T12:00:00Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":100,"cached_input_tokens":80,"output_tokens":10},"total_token_usage":{"total_tokens":110},"model_context_window":200}}});
    let c = parse("codex", &[codex], 0);
    assert_eq!(c.temp_metrics.cache_hit_percent, Some(80.0));
    assert_eq!(c.temp_metrics.context_percent, Some(50.0));
    assert_eq!(c.temp_metrics.tokens_per_turn, Some(110));
    let claude = json!({"type":"assistant","timestamp":"2026-12-07T12:00:00Z","message":{"id":"synthetic","usage":{"input_tokens":10,"cache_read_input_tokens":80,"cache_creation_input_tokens":10,"output_tokens":10}}});
    let c = parse("claude", &[claude], 0);
    assert_eq!(c.temp_metrics.cache_hit_percent, Some(80.0));
    assert_eq!(c.temp_metrics.tokens_per_turn, Some(110));
    assert_eq!(c.temp_metrics.context_percent, None);
}
#[test]
fn updates_missing_ids_and_capacity_provenance() {
    let first = json!({"type":"assistant","timestamp":"2026-12-07T11:59:00Z","message":{"id":"synthetic","usage":{"input_tokens":10,"cache_read_input_tokens":80,"cache_creation_input_tokens":10,"output_tokens":1}}});
    let mut last = first.clone();
    last["timestamp"] = json!("2026-12-07T12:00:00Z");
    last["message"]["usage"]["output_tokens"] = json!(30);
    let got = parse("claude", &[first, last], 0);
    assert_eq!(got.temp_metrics.tokens_per_turn, Some(130));
    assert_eq!(got.temp_metrics.tokens_per_hour, None);
    for provider in ["codex", "antigravity"] {
        let records:Vec<_>=["2026-12-07T11:59:00Z","2026-12-07T12:00:00Z"].into_iter().map(|at|if provider=="codex" {json!({"type":"event_msg","timestamp":at,"payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":100,"cached_input_tokens":80,"output_tokens":10}}}})} else {json!({"type":"PLANNER_RESPONSE","created_at":at,"input_tokens":20,"cache_read_tokens":80,"output_tokens":10,"context_window":200})}).collect();
        let got = parse(provider, &records, 0);
        assert_eq!(got.temp_metrics.tokens_per_hour, Some(6600.0));
        assert_eq!(got.temp_metrics.context_percent, None);
    }
}
#[test]
fn bounded_tail_and_untyped_or_future_events() {
    use std::io::Write;
    let mut file = tempfile::NamedTempFile::new().unwrap();
    file.write_all(&vec![b'x'; 1024 * 1024 + 64]).unwrap();
    writeln!(file).unwrap();
    writeln!(file, "{}", anti("2026-12-07T12:00:00Z", 1)).unwrap();
    writeln!(file, "{}", anti("2026-12-08T12:00:00Z", 2)).unwrap();
    writeln!(file, "{{}}").unwrap();
    let got = read_log("antigravity", file.path(), now());
    assert_eq!(got.temp_metrics.idle_seconds, Some(0));
    assert_eq!(got.temp_metrics.tokens_per_turn, Some(110));
    assert!(
        read_log("antigravity", &file.path().with_extension("absent"), now())
            .temp_metrics
            .tokens_per_turn
            .is_none()
    );
    let zero = json!({"type":"PLANNER_RESPONSE","created_at":"2026-12-07T12:00:00Z","input_tokens":0,"cache_read_tokens":0,"output_tokens":0});
    let zero = parse("antigravity", &[zero], 0);
    assert_eq!(zero.temp_metrics.tokens_per_turn, Some(0));
    assert_eq!(zero.temp_metrics.cache_hit_percent, None);
}
fn provider(remaining: f64) -> Provider {
    Provider {
        windows: ["session", "weekly"]
            .into_iter()
            .map(|id| Limit {
                id: id.into(),
                percent_remaining: remaining,
                resets_at: Some("2026-12-07T13:00:00Z".into()),
            })
            .collect(),
        stale: false,
        error: None,
        quota_source: Some("cli.usage".into()),
        ..Provider::missing("test", "")
    }
}
#[test]
fn quota_fresh_reset_offline_and_source_gate() {
    let mut previous = Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: "2026-12-07T11:59:00Z".into(),
        provider_quotas: BTreeMap::from([("antigravity".into(), provider(80.0))]),
        recent_sessions: vec![],
    };
    let mut current = provider(79.0);
    assert_eq!(
        quota_rates("antigravity", &current, &previous, now())["session"],
        60.0
    );
    current.stale = true;
    assert!(quota_rates("antigravity", &current, &previous, now()).is_empty());
    current.stale = false;
    current.quota_source = None;
    assert!(quota_rates("antigravity", &current, &previous, now()).is_empty());
    current.quota_source = Some("cli.usage".into());
    current.windows[0].resets_at = Some("2026-12-07T14:00:00Z".into());
    let rates = quota_rates("antigravity", &current, &previous, now());
    assert!(!rates.contains_key("session"));
    assert_eq!(rates.get("weekly"), Some(&60.0));
    current = provider(81.0);
    assert!(quota_rates("antigravity", &current, &previous, now()).is_empty());
    current = provider(79.0);
    previous.updated_at = "2026-12-07T11:56:59Z".into();
    assert!(quota_rates("antigravity", &current, &previous, now()).is_empty());
    previous.provider_quotas.clear();
    assert!(quota_rates("antigravity", &current, &previous, now()).is_empty());
}
#[test]
fn publisher_atomic_monotonic() {
    let dir = tempfile::tempdir().unwrap();
    std::env::set_var("XDG_CACHE_HOME", dir.path());
    let s = Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: now().to_rfc3339(),
        provider_quotas: BTreeMap::new(),
        recent_sessions: vec![],
    };
    quota_pulse::publish(&s).unwrap();
    assert!(quota_pulse::publish(&s).is_err());
    let handles: Vec<_> = (1..12)
        .map(|i| {
            let mut s = s.clone();
            s.updated_at = (now() + chrono::Duration::seconds(i)).to_rfc3339();
            std::thread::spawn(move || {
                let _ = quota_pulse::publish(&s);
            })
        })
        .collect();
    for h in handles {
        h.join().unwrap();
    }
    let final_snapshot: Snapshot =
        serde_json::from_reader(std::fs::File::open(quota_pulse::snapshot_path()).unwrap())
            .unwrap();
    assert!(chrono::DateTime::parse_from_rfc3339(&final_snapshot.updated_at).unwrap() >= now());
    let mut newest = s;
    newest.updated_at = (now() + chrono::Duration::seconds(20)).to_rfc3339();
    quota_pulse::publish(&newest).unwrap();
    std::env::remove_var("XDG_CACHE_HOME");
}
#[test]
#[ignore = "đọc accounting local thật; không xuất nội dung hoặc định danh phiên"]
fn real_local_independent_arithmetic() {
    use std::io::{Read, Seek, SeekFrom};
    let home = std::path::PathBuf::from(std::env::var_os("HOME").unwrap());
    for (id, root) in [
        ("codex", home.join(".codex/sessions")),
        ("claude", home.join(".claude/projects")),
        ("antigravity", home.join(".gemini/antigravity/brain")),
    ] {
        let p = walkdir::WalkDir::new(root)
            .max_depth(8)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|e| {
                e.file_type().is_file()
                    && e.path().extension().is_some_and(|s| s == "jsonl")
                    && (id != "antigravity" || e.file_name() == "transcript.jsonl")
            })
            .max_by_key(|e| e.metadata().unwrap().modified().unwrap())
            .unwrap()
            .into_path();
        let mut f = std::fs::File::open(&p).unwrap();
        f.seek(SeekFrom::Start(
            f.metadata().unwrap().len().saturating_sub(1024 * 1024),
        ))
        .unwrap();
        let mut bytes = Vec::new();
        f.take(1024 * 1024).read_to_end(&mut bytes).unwrap();
        let expected = bytes
            .split(|b| *b == b'\n')
            .rev()
            .filter_map(|l| serde_json::from_slice::<serde_json::Value>(l).ok())
            .find_map(|v| {
                let u = match id {
                    "codex" if v["payload"]["type"] == "token_count" => {
                        v["payload"]["info"]["last_token_usage"].clone()
                    }
                    "claude" if v["type"] == "assistant" => v["message"]["usage"].clone(),
                    "antigravity" if v["type"] == "PLANNER_RESPONSE" => v.clone(),
                    _ => return None,
                };
                let raw = u["input_tokens"].as_u64()?;
                let (cached, denom) = match id {
                    "codex" => (u["cached_input_tokens"].as_u64()?, raw),
                    "claude" => {
                        let c = u["cache_read_input_tokens"].as_u64()?;
                        (c, raw + c + u["cache_creation_input_tokens"].as_u64()?)
                    }
                    _ => {
                        let c = u["cache_read_tokens"].as_u64()?;
                        (c, raw + c)
                    }
                };
                Some((denom, cached, denom + u["output_tokens"].as_u64()?))
            })
            .expect("nguồn phải có accounting");
        let got = read_log(id, &p, Utc::now());
        assert_eq!(got.context_tokens, Some(expected.0));
        assert_eq!(got.temp_metrics.tokens_per_turn, Some(expected.2));
        assert!(
            (got.temp_metrics.cache_hit_percent.unwrap()
                - 100.0 * expected.1 as f64 / expected.0 as f64)
                .abs()
                < 1e-9
        );
        // Tính lại tốc độ trực tiếp từ JSON, không dùng parser production.
        let at_now = Utc::now();
        let mut points = Vec::new();
        let mut keys = std::collections::HashSet::new();
        for v in bytes
            .split(|b| *b == b'\n')
            .rev()
            .filter_map(|l| serde_json::from_slice::<serde_json::Value>(l).ok())
        {
            let (usage, key, stamp) = match id {
                "codex" if v["type"] == "event_msg" && v["payload"]["type"] == "token_count" => (
                    &v["payload"]["info"]["last_token_usage"],
                    v["payload"]["info"]["total_token_usage"].to_string(),
                    &v["timestamp"],
                ),
                "claude" if v["type"] == "assistant" => (
                    &v["message"]["usage"],
                    v["message"]["id"].to_string(),
                    &v["timestamp"],
                ),
                "antigravity" if v["type"] == "PLANNER_RESPONSE" => {
                    (&v, v["step_index"].to_string(), &v["created_at"])
                }
                _ => continue,
            };
            let Some(at) = stamp
                .as_str()
                .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            else {
                continue;
            };
            if at > at_now
                || (at_now - at.with_timezone(&Utc)).num_seconds() > 3600
                || !keys.insert(key)
            {
                continue;
            }
            let Some(input) = usage["input_tokens"].as_u64() else {
                continue;
            };
            let Some(output) = usage["output_tokens"].as_u64() else {
                continue;
            };
            let input = match id {
                "codex" => input,
                "claude" => {
                    input
                        + usage["cache_read_input_tokens"].as_u64().unwrap()
                        + usage["cache_creation_input_tokens"].as_u64().unwrap()
                }
                _ => input + usage["cache_read_tokens"].as_u64().unwrap(),
            };
            points.push((at, input + output));
        }
        points.reverse();
        points.sort_by_key(|p| p.0);
        let seconds = points
            .first()
            .zip(points.last())
            .map(|(a, b)| (b.0 - a.0).num_seconds())
            .filter(|s| *s > 0);
        let expected_rate = seconds
            .map(|s| points.iter().skip(1).map(|p| p.1).sum::<u64>() as f64 * 3600.0 / s as f64);
        assert_eq!(
            read_log(id, &p, at_now).temp_metrics.tokens_per_hour,
            expected_rate
        );
    }
}

#[test]
fn recent_sessions_reads_all_three_providers_and_groups_subagents() {
    use std::collections::HashSet;
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let now_ts = chrono::Utc::now();
    let t_live = (now_ts - chrono::Duration::seconds(10)).to_rfc3339();
    let t_cold = (now_ts - chrono::Duration::seconds(600)).to_rfc3339();

    // 1. Codex session + session_index.jsonl (cold_risk)
    std::fs::create_dir_all(home.join(".codex/sessions/2026/12/08")).unwrap();
    std::fs::write(
        home.join(".codex/session_index.jsonl"),
        format!("{{\"id\":\"codex-1\",\"thread_name\":\"Refactor Quota Engine\",\"updated_at\":\"{t_cold}\"}}\n"),
    )
    .unwrap();
    std::fs::write(
        home.join(".codex/sessions/2026/12/08/rollout-1.jsonl"),
        [
            json!({"timestamp": t_cold, "type":"session_meta", "payload":{"id":"codex-1","cwd":"/work/quota-pulse"}}).to_string(),
            json!({"timestamp": t_cold, "type":"turn_context", "payload":{"model":"gpt-5.4","cwd":"/work/quota-pulse"}}).to_string(),
            json!({"timestamp": t_cold, "type":"event_msg", "payload":{"type":"user_message","message":"Check burn rate calculation"}}).to_string(),
            json!({"timestamp": t_cold, "type":"event_msg", "payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":50}}}}).to_string(),
        ]
        .join("\n")
            + "\n",
    )
    .unwrap();

    // 2. Claude session + 1 subagent (working)
    std::fs::create_dir_all(home.join(".claude/projects/proj/subagents")).unwrap();
    std::fs::write(
        home.join(".claude/projects/proj/main.jsonl"),
        [
            json!({"timestamp": t_live, "type":"ai-title", "aiTitle":"Platform Auth Review", "sessionId":"cl-1"}).to_string(),
            json!({"timestamp": t_live, "type":"last-prompt", "lastPrompt":"Audit middleware tokens", "sessionId":"cl-1"}).to_string(),
            json!({"timestamp": t_live, "type":"assistant", "sessionId":"cl-1", "cwd":"/work/platform", "message":{"model":"claude-sonnet-4-6","usage":{"input_tokens":100,"cache_read_input_tokens":900,"cache_creation_input_tokens":0,"output_tokens":40}}}).to_string(),
        ]
        .join("\n")
            + "\n",
    )
    .unwrap();
    std::fs::write(
        home.join(".claude/projects/proj/subagents/sub1.jsonl"),
        json!({"timestamp": t_live, "type":"assistant", "isSidechain":true, "sessionId":"cl-1", "message":{"model":"claude-haiku"}}).to_string()
            + "\n",
    )
    .unwrap();

    // 3. Antigravity Orca session (working)
    let orca_logs = home.join(".config/orca/agy-sessions/sess1/brain/conv-42/.system_generated/logs");
    std::fs::create_dir_all(&orca_logs).unwrap();
    std::fs::write(
        orca_logs.join("transcript.jsonl"),
        [
            json!({"created_at": t_live, "type":"USER_INPUT", "content":"<USER_REQUEST>\nBuild activity feed\n</USER_REQUEST>"}).to_string(),
            json!({"created_at": t_live, "type":"PLANNER_RESPONSE", "model":"gemini-4-neon", "input_tokens":200, "cache_read_tokens":800, "output_tokens":50}).to_string(),
        ]
        .join("\n")
            + "\n",
    )
    .unwrap();

    let live = HashSet::from(["codex", "claude", "antigravity"]);
    let mut items = quota_pulse::activity::collect_recent_sessions_for_home(home, now_ts, &live);
    assert_eq!(items.len(), 3);

    let cl = items.iter().find(|s| s.provider == "claude").unwrap();
    assert_eq!(cl.title, "Platform Auth Review");
    assert_eq!(cl.status, "working");
    assert_eq!(cl.subagent_count, 1);
    assert_eq!(cl.prompt_preview.as_deref(), Some("Audit middleware tokens"));
    assert_eq!(cl.cache_hit_percent, Some(90.0));
    assert_eq!(cl.tokens_per_turn, Some(1040));

    let ag = items.iter().find(|s| s.provider == "antigravity").unwrap();
    assert_eq!(ag.host.as_deref(), Some("Orca"));
    assert_eq!(ag.prompt_preview.as_deref(), Some("Build activity feed"));
    assert_eq!(ag.cache_hit_percent, Some(80.0));
    assert_eq!(ag.tokens_per_turn, Some(1050));

    let cx = items.iter().find(|s| s.provider == "codex").unwrap();
    assert_eq!(cx.title, "Refactor Quota Engine");
    assert_eq!(cx.status, "cold_risk");
    assert!(cx.cold_risk);
    assert_eq!(cx.cache_hit_percent, Some(80.0));

    // A2: disabling prompt preview clears all prompt_preview entries before output
    quota_pulse::activity::apply_session_settings(&mut items, 300, false);
    assert!(items.iter().all(|s| s.prompt_preview.is_none()));
}

#[test]
fn session_temp_stays_with_the_indexed_thread() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join(".codex");
    let logs = root.join("sessions");
    std::fs::create_dir_all(&logs).unwrap();
    let now = Utc::now();
    let first = (now - chrono::Duration::seconds(61)).to_rfc3339();
    let last = (now - chrono::Duration::seconds(1)).to_rfc3339();
    let index = json!({"id":"thread-a", "thread_name":"Dock layout"});
    std::fs::write(root.join("session_index.jsonl"), index.to_string()).unwrap();
    let record = |time: &str, cached: u64, output: u64| {
        json!({"timestamp":time, "type":"event_msg", "payload":{"type":"token_count",
            "info":{"model_context_window":200,"last_token_usage":{
                "input_tokens":100,"cached_input_tokens":cached,"output_tokens":output
            }}}}).to_string()
    };
    let header = json!({"type":"session_meta","payload":{"id":"thread-a","instructions":"x".repeat(23000)}});
    std::fs::write(
        logs.join("a.jsonl"),
        [header.to_string(), record(&first, 0, 5), record(&last, 98, 10)].join("\n"),
    )
    .unwrap();
    std::fs::write(logs.join("b.jsonl"), record(&first, 25, 50)).unwrap();
    let live = std::collections::HashSet::from(["codex"]);
    let items = quota_pulse::activity::collect_recent_sessions_for_home(dir.path(), now, &live);
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].title, "Dock layout");
    assert_eq!(items[0].status, "working");
    assert_eq!(items[0].cache_hit_percent, Some(98.0));
    assert_eq!(items[0].context_percent, Some(50.0));
    assert_eq!(items[0].tokens_per_turn, Some(110));
    assert_eq!(items[0].tokens_per_hour, Some(6600.0));
    assert_eq!(items[1].tokens_per_turn, Some(150));
    assert_eq!(items[1].cache_hit_percent, Some(25.0));
    assert_eq!(items[1].tokens_per_hour, None);
    let encoded = serde_json::to_value(&items[0]).unwrap();
    assert_eq!(encoded["tokensPerTurn"], 110);
    assert_eq!(encoded["tokensPerHour"], 6600.0);
    assert_eq!(encoded["contextPercent"], 50.0);
}

#[test]
fn liveness_matcher_uses_uid_and_argv0_basename_only() {
    use quota_pulse::activity::match_live_provider;
    assert_eq!(match_live_provider("cat", b"cat\0/home/u/.claude/x"), None);
    assert_eq!(match_live_provider("orca", b"/usr/bin/orca\0--app"), None);
    assert_eq!(
        match_live_provider("ls", b"ls\0/home/u/.gemini/antigravity"),
        None
    );
    assert_eq!(
        match_live_provider("codex", b"/usr/local/bin/codex\0app-server"),
        Some("codex")
    );
    assert_eq!(
        match_live_provider("claude", b"/home/u/.local/bin/claude\0--print"),
        Some("claude")
    );
    assert_eq!(
        match_live_provider("agy", b"/home/u/.local/bin/agy\0acp"),
        Some("antigravity")
    );
    assert_eq!(
        match_live_provider("antigravity", b"/opt/antigravity/antigravity\0--no-sandbox"),
        Some("antigravity")
    );
}

#[test]
fn quota_rates_respects_dynamic_refresh_interval_window() {
    let now = Utc.with_ymd_and_hms(2026, 12, 8, 12, 0, 0).unwrap();
    let reset = Some((now + chrono::Duration::hours(2)).to_rfc3339());
    let mk_provider = |pct: f64| Provider {
        provider_label: "Codex".into(),
        windows: vec![Limit {
            id: "session".into(),
            percent_remaining: pct,
            resets_at: reset.clone(),
        }],
        error: None,
        stale: false,
        quota_source: None,
        quota_sampled_at: None,
        activity: Default::default(),
    };
    let prev_230 = Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: (now - chrono::Duration::seconds(230)).to_rfc3339(),
        provider_quotas: BTreeMap::from([("codex".into(), mk_provider(80.0))]),
        recent_sessions: vec![],
    };
    let cur = mk_provider(78.0);
    let max_age_180 = quota_pulse::max_snapshot_age_secs(180);
    assert_eq!(max_age_180, 420);
    let rates = quota_pulse::activity::quota_rates_with_max_age(
        "codex",
        &cur,
        &prev_230,
        now,
        max_age_180,
    );
    assert!(rates.get("session").is_some_and(|v| *v > 0.0));

    let prev_430 = Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: (now - chrono::Duration::seconds(430)).to_rfc3339(),
        provider_quotas: BTreeMap::from([("codex".into(), mk_provider(80.0))]),
        recent_sessions: vec![],
    };
    assert!(quota_pulse::activity::quota_rates_with_max_age(
        "codex",
        &cur,
        &prev_430,
        now,
        max_age_180,
    )
    .is_empty());
}
