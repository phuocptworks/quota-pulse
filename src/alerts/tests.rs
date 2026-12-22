use super::*;
use crate::{Limit, Provider};
use chrono::{Duration, TimeZone};

fn start() -> DateTime<Local> {
    Local.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap()
}

fn sample(t: i64, left: f64) -> Snapshot {
    let at = start() + Duration::seconds(t);
    let reset = start() + Duration::seconds(if t >= 3600 { 7200 } else { 3600 });
    let provider = Provider {
        provider_label: "Không gửi tên hoặc dữ liệu từ phiên".into(),
        windows: vec![Limit {
            id: "session".into(),
            percent_remaining: left,
            resets_at: Some(reset.to_rfc3339()),
        }],
        stale: false,
        error: None,
        quota_source: None,
        quota_sampled_at: None,
        activity: Default::default(),
    };
    Snapshot {
        antigravity_session: None,
        schema_version: 1,
        updated_at: at.to_rfc3339(),
        provider_quotas: BTreeMap::from([("codex".into(), provider)]),
        recent_sessions: vec![],
    }
}
fn tick(s: &mut State, cfg: &Preferences, t: i64, left: f64) {
    s.tick(
        &sample(t, left),
        &AppSettings::default(),
        cfg,
        start() + Duration::seconds(t),
        |_, _| Ok(()),
    );
}

#[test]
fn escalates_once_per_cycle_even_after_restart() {
    let cfg = Preferences::default();
    let mut s = State::default();
    tick(&mut s, &cfg, 0, 20.);
    s = serde_json::from_slice(&serde_json::to_vec(&s).unwrap()).unwrap();
    for (t, v) in [
        (60, 19.),
        (120, 5.),
        (180, 4.),
        (240, 0.),
        (300, 0.),
        (3600, 100.),
        (3660, 98.),
        (3720, 19.),
    ] {
        tick(&mut s, &cfg, t, v);
    }
    let titles: Vec<_> = s
        .history
        .iter()
        .map(|e| e.text.split(" · ").next().unwrap())
        .collect();
    assert_eq!(
        titles,
        [
            "Low quota",
            "Quota restored",
            "Quota exhausted",
            "Critical",
            "Low quota"
        ]
    );
    assert!(s.history.iter().all(|e| !e.text.contains("Không gửi")));
}

#[test]
fn forecast_needs_two_drops_a_reset_and_five_minutes() {
    let cfg = Preferences::default();
    let mut s = State::default();
    for (t, v) in [(0, 100.), (120, 80.), (300, 80.)] {
        tick(&mut s, &cfg, t, v);
    }
    assert!(s.history.is_empty());
    tick(&mut s, &cfg, 360, 70.);
    tick(&mut s, &cfg, 420, 60.);
    assert_eq!(s.history.len(), 1);
    assert!(s.history[0].text.contains("Estimated depletion"));
    for reset in [None, Some(301), Some(3600)] {
        let mut win = Window::default();
        win.observe(0, 100., reset);
        win.observe(120, 99., reset);
        assert_eq!(win.observe(300, 98., reset), None);
    }
    let mut win = Window::default();
    for t in [0, 120, 240, 900] {
        assert_eq!(win.observe(t, 100. - t as f64 / 10., Some(5000)), None);
    }
}

#[test]
fn overnight_mute_and_daily_once() {
    let cfg = Preferences {
        daily: true,
        quiet: true,
        daily_at: 0,
        ..Preferences::default()
    };
    assert!(cfg.muted(1320) && cfg.muted(419) && !cfg.muted(420) && !cfg.muted(1319));
    let mut s = State::default();
    let at = Local.with_ymd_and_hms(2026, 1, 15, 6, 59, 0).unwrap();
    for i in 0..3 {
        let mut snap = sample(0, 10.);
        let now = at + Duration::minutes(i);
        snap.updated_at = now.to_rfc3339();
        s.tick(&snap, &AppSettings::default(), &cfg, now, |_, _| Ok(()));
        assert_eq!(s.history.len(), usize::from(i > 0));
    }
    assert!(s.history[0].text.contains("Daily quota"));
}

#[test]
fn failed_channel_retries_alone_and_escalates_immediately() {
    let cfg = Preferences {
        telegram: true,
        cooldown: 5,
        ..Preferences::default()
    };
    let mut s = State::default();
    let mut calls = Vec::new();
    for (t, v) in [(0, 10.), (60, 9.), (120, 5.), (180, 4.), (420, 3.)] {
        s.tick(
            &sample(t, v),
            &AppSettings::default(),
            &cfg,
            start() + Duration::seconds(t),
            |ch, _| {
                calls.push((t, ch.to_string()));
                if ch == "telegram" && t < 420 {
                    Err("network")
                } else {
                    Ok(())
                }
            },
        );
    }
    assert_eq!(
        calls,
        [
            (0, "desktop".into()),
            (0, "telegram".into()),
            (120, "desktop".into()),
            (120, "telegram".into()),
            (420, "telegram".into())
        ]
    );
    assert!(s.history[0].error.is_none());
    assert_eq!(s.history[1].error.as_deref(), Some("network"));
}

#[test]
fn filters_bad_or_disabled_data() {
    for mode in 0..9 {
        let mut snap = sample(0, 2.);
        let p = snap.provider_quotas.get_mut("codex").unwrap();
        let mut cfg = Preferences::default();
        match mode {
            0 => p.stale = true,
            1 => p.error = Some("error".into()),
            2 => p.windows[0].percent_remaining = f64::NAN,
            3 => p.windows[0].resets_at = Some(start().to_rfc3339()),
            4 => p.windows[0].resets_at = Some("bad".into()),
            5 => cfg.windows = vec!["codex/weekly".into()],
            6 => cfg.desktop = false,
            7 => snap.updated_at = (start() - Duration::hours(1)).to_rfc3339(),
            _ => snap.updated_at = (start() + Duration::hours(1)).to_rfc3339(),
        }
        State::default().tick(&snap, &AppSettings::default(), &cfg, start(), |_, _| {
            panic!("mode {mode}")
        });
    }
}

#[test]
fn preferences_and_bounded_history() {
    assert!(Preferences {
        critical: 20,
        ..Preferences::default()
    }
    .validate()
    .is_err());
    assert!(Preferences {
        quiet: true,
        quiet_end: 1320,
        ..Preferences::default()
    }
    .validate()
    .is_err());
    let mut s = State::default();
    for t in 0..60 {
        s.deliver(t, "desktop", "test", |_, _| Ok(())).unwrap();
    }
    assert_eq!(s.history.len(), 50);
    assert_eq!(s.history[0].at, 59);
}

#[test]
fn desktop_thresholds_once_without_forecast_or_reset() {
    let cfg = Preferences {
        telegram: true,
        ..Preferences::default()
    };
    let mut state = State::default();
    let mut sent = Vec::new();
    for (t, left) in [(0, 90.), (180, 60.), (360, 30.), (540, 18.), (600, 18.)] {
        let mut s = sample(t, left);
        let mut p = s.provider_quotas.remove("codex").unwrap();
        p.windows[0].resets_at = None;
        p.quota_source = Some("desktop".into());
        p.quota_sampled_at = Some(s.updated_at.clone());
        s.provider_quotas.insert("claude".into(), p);
        state.tick(
            &s,
            &AppSettings::default(),
            &cfg,
            start() + Duration::seconds(t),
            |channel, text| {
                assert!(text.contains("Low quota") && text.contains("Claude"));
                assert!(!text.contains("Estimated depletion") && !text.contains("Reset"));
                sent.push(channel.to_owned());
                Ok(())
            },
        );
    }
    assert_eq!(sent, ["desktop", "telegram"]);
}

#[test]
fn trends_follow_actual_samples_and_do_not_cross_resets_or_sources() {
    fn point(t: i64, left: f64, previous: Option<&Snapshot>, sampled: i64) -> Snapshot {
        let mut s = sample(t, left);
        let p = s.provider_quotas.get_mut("codex").unwrap();
        crate::activity::trend::record(
            "codex",
            p,
            previous,
            start().timestamp() + t,
            Some(start().timestamp() + sampled),
        );
        s
    }
    fn trend(s: &Snapshot) -> serde_json::Value {
        serde_json::to_value(&s.provider_quotas["codex"].activity.temp_metrics).unwrap()
            ["quotaTrends"]["session"]
            .clone()
    }
    let a = point(0, 100., None, 0);
    let b = point(150, 90., Some(&a), 150);
    let cached = point(240, 90., Some(&b), 150);
    assert_eq!(trend(&cached)["samples"].as_array().unwrap().len(), 2);
    assert!(trend(&cached)["depletesAt"].is_null());
    let mut c = point(300, 80., Some(&cached), 300);
    assert_eq!(trend(&c)["depletesAt"], start().timestamp() + 1500);
    for next in [
        point(360, 85., Some(&c), 360),
        point(850, 70., Some(&c), 850),
        point(3600, 70., Some(&c), 3600),
    ] {
        assert_eq!(trend(&next)["samples"].as_array().unwrap().len(), 1);
        assert!(trend(&next)["depletesAt"].is_null());
    }
    c.provider_quotas.get_mut("codex").unwrap().quota_source = Some("other".into());
    assert!(trend(&point(360, 70., Some(&c), 360))["depletesAt"].is_null());
    let slow = point(150, 99., Some(&a), 150);
    let slow = point(300, 98., Some(&slow), 300);
    assert!(trend(&slow)["depletesAt"].as_i64().unwrap() > start().timestamp() + 3600);
    let mut state = State::default();
    state.tick(
        &slow,
        &AppSettings::default(),
        &Preferences::default(),
        start() + Duration::seconds(300),
        |_, _| panic!("Không báo sớm khi đủ tới lúc cấp lại"),
    );
    assert!(state.history.is_empty());
}

#[test]
fn completion_only_counts_new_turns_and_never_sends_session_text() {
    let mut state = State::default();
    let mut cfg = Preferences {
        agent_done: true,
        telegram: true,
        ..Default::default()
    };
    let run = |s: &mut State, cfg: &Preferences, t: i64, done: i64| {
        let mut snap = sample(t, 80.);
        snap.recent_sessions.push(crate::activity::RecentSession {
            provider: "codex".into(),
            title: "private project".into(),
            prompt_preview: Some("private prompt".into()),
            completed_at: Some((start() + Duration::seconds(done)).timestamp_millis()),
            ..Default::default()
        });
        s.tick(
            &snap,
            &AppSettings::default(),
            cfg,
            start() + Duration::seconds(t),
            |_, _| Ok(()),
        );
    };
    run(&mut state, &cfg, 0, -20);
    assert!(state.history.is_empty());
    run(&mut state, &cfg, 60, 40);
    state = serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    run(&mut state, &cfg, 120, 40);
    assert_eq!(state.history.len(), 2);
    assert!(state
        .history
        .iter()
        .all(|e| e.text.contains("Codex") && !e.text.contains("private")));
    cfg.quiet = true;
    cfg.quiet_start = 720;
    cfg.quiet_end = 724;
    run(&mut state, &cfg, 180, 160);
    run(&mut state, &cfg, 240, 160);
    run(&mut state, &cfg, 900, 870);
    assert_eq!(state.history.len(), 2);
    cfg.agent_done = false;
    run(&mut state, &cfg, 960, 940);
    assert_eq!(state.history.len(), 2);
}

#[test]
fn legacy_settings_and_invalid_monitor_fall_back_safely() {
    let old: AppSettings = serde_json::from_str(r#"{"language":"vi"}"#).unwrap();
    assert_eq!(old.dock_monitor, "primary");
    assert!(old.hover_preview && !old.sync_dock_theme && !old.privacy_mode);
    let settings: AppSettings =
        serde_json::from_str(r#"{"dockMonitor":"-1","dockDensity":"huge"}"#).unwrap();
    assert_eq!(settings.sanitized(), AppSettings::default());
    assert!(!Preferences::default().agent_done);
}

#[test]
fn quiet_hours_blocks_automatic_desktop_even_critical() {
    let cfg = Preferences { quiet: true, desktop: true, telegram: true, ..Preferences::default() };
    for (hour, minute) in [(22,0), (23,59), (0,0), (6,59)] {
        let now = Local.with_ymd_and_hms(2026,1,15,hour,minute,0).unwrap();
        let mut snap = sample(0, 1.);
        snap.updated_at = now.to_rfc3339();
        State::default().tick(&snap, &AppSettings::default(), &cfg, now, |_,_| panic!("Không gửi tự động trong Quiet hours"));
    }
    assert!(!cfg.muted(420));
    assert!(!cfg.muted(1319));
    let cfg = Preferences { quiet: true, quiet_start: 600, quiet_end: 660, ..Preferences::default() };
    assert!(!cfg.muted(599) && cfg.muted(600) && cfg.muted(659) && !cfg.muted(660));
}
