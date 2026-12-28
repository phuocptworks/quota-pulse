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
    assert!(cfg.muted(3, 1320) && cfg.muted(3, 419) && !cfg.muted(3, 420) && !cfg.muted(3, 1319));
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
        quiet_schedule: every_day(1320, 1320),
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
    cfg.quiet_schedule = every_day(720, 724);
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
fn side_dock_stays_unset_until_chosen() {
    let save = |raw: &str| {
        let s: AppSettings = serde_json::from_str(raw).unwrap();
        serde_json::to_value(s.sanitized()).unwrap()
    };
    assert!(save("{}").get("sideDock").is_none());
    assert!(save(r#"{"sideDock":"left"}"#).get("sideDock").is_none());
    assert!(save(r#"{"sideDock":null}"#).get("sideDock").is_none());
    for v in ["dock", "top", "bottom"] {
        assert_eq!(save(&format!(r#"{{"sideDock":"{v}"}}"#))["sideDock"], v);
    }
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
    assert!(!cfg.muted(3, 420));
    assert!(!cfg.muted(3, 1319));
    let cfg = Preferences { quiet: true, quiet_schedule: every_day(600, 660), ..Preferences::default() };
    assert!(!cfg.muted(3, 599) && cfg.muted(3, 600) && cfg.muted(3, 659) && !cfg.muted(3, 660));
}

fn every_day(start: u16, end: u16) -> Vec<Day> {
    vec![Day { mode: Mode::Hours, start, end }; 7]
}

/// Lịch 7 ngày đang tắt hết, chỉ đặt các ngày được liệt kê (0 là thứ Hai).
fn week(days: &[(usize, Mode, u16, u16)]) -> Preferences {
    let mut schedule = vec![Day { mode: Mode::Off, start: 1320, end: 420 }; 7];
    for &(day, mode, start, end) in days {
        schedule[day] = Day { mode, start, end };
    }
    Preferences { quiet: true, quiet_schedule: schedule, ..Preferences::default() }
}

#[test]
fn quiet_all_day_mutes_both_channels_and_daily_summary() {
    let cfg = Preferences::parse(br#"{"telegram":true,"daily":true,"dailyAt":0,"quietDays":[5,6]}"#).unwrap();
    assert!(cfg.validate().is_ok());

    // 16/01/2026 là thứ Sáu. T7 và CN im trọn ngày, thứ Sáu và thứ Hai vẫn gửi cả hai kênh.
    let mut state = State::default();
    for (day, hour, minute, sent) in [
        (16, 23, 59, 2), (17, 0, 0, 0), (17, 12, 0, 0), (18, 23, 59, 0), (19, 0, 0, 2),
    ] {
        let now = Local.with_ymd_and_hms(2026, 1, day, hour, minute, 0).unwrap();
        let mut snap = sample(0, 1.);
        snap.updated_at = now.to_rfc3339();
        snap.provider_quotas.get_mut("codex").unwrap().windows[0].resets_at =
            Some((now + Duration::hours(1)).to_rfc3339());
        let mut count = 0;
        state.tick(&snap, &AppSettings::default(), &cfg, now, |_, _| {
            count += 1;
            Ok(())
        });
        assert_eq!(count, sent, "{now}");
    }
}

#[test]
fn quiet_schedule_boundaries() {
    // Luật 1: cả ngày.
    let all = week(&[(2, Mode::All, 600, 660)]);
    assert!(all.muted(2, 0) && all.muted(2, 1439) && !all.muted(1, 1439) && !all.muted(3, 0));

    // Luật 2: khoảng trong ngày, gồm đầu và không gồm cuối.
    let day = week(&[(2, Mode::Hours, 600, 660)]);
    assert!(!day.muted(2, 599) && day.muted(2, 600) && day.muted(2, 659) && !day.muted(2, 660));
    assert!(!day.muted(3, 600));

    // Luật 3 và 4: qua đêm thuộc ngày bắt đầu.
    let night = week(&[(2, Mode::Hours, 1320, 420)]);
    assert!(!night.muted(2, 0) && !night.muted(2, 419) && !night.muted(2, 1319));
    assert!(night.muted(2, 1320) && night.muted(2, 1439));
    assert!(night.muted(3, 0) && night.muted(3, 419) && !night.muted(3, 420) && !night.muted(3, 1320));

    // Đuôi đêm hôm trước vẫn áp dụng khi hôm nay tắt hoặc theo giờ khác.
    let mixed = week(&[(2, Mode::Hours, 1320, 420), (3, Mode::Hours, 600, 660)]);
    assert!(mixed.muted(3, 419) && !mixed.muted(3, 420) && mixed.muted(3, 600));

    // Luật 5: sau ngày im cả ngày, lịch qua đêm hôm nay che luôn phần rạng sáng.
    let after = week(&[(6, Mode::All, 0, 0), (0, Mode::Hours, 1320, 420)]);
    assert!(after.muted(6, 1439) && after.muted(0, 0) && after.muted(0, 419) && !after.muted(0, 420));
    let same_day = week(&[(6, Mode::All, 0, 0), (0, Mode::Hours, 600, 660)]);
    assert!(!same_day.muted(0, 0) && same_day.muted(0, 600));
    assert!(!week(&[(6, Mode::All, 0, 0)]).muted(0, 0));

    // Chủ nhật tràn sang thứ Hai.
    let sunday = week(&[(6, Mode::Hours, 1380, 60)]);
    assert!(sunday.muted(6, 1380) && sunday.muted(0, 59) && !sunday.muted(0, 60) && !sunday.muted(6, 59));

    // Công tắc chính tắt thì không im.
    let off = Preferences { quiet: false, ..all };
    assert!(!off.muted(2, 0));

    // muted_at đổi đúng ngày lịch sang chỉ số 0 = thứ Hai. 18/01/2026 là Chủ nhật.
    let at = |d, h| Local.with_ymd_and_hms(2026, 1, d, h, 0, 0).unwrap();
    assert!(sunday.muted_at(&at(18, 23)) && sunday.muted_at(&at(19, 0)) && !sunday.muted_at(&at(19, 1)));
}

#[test]
fn quiet_schedule_validation() {
    let range = |p: Preferences| assert_eq!(p.validate(), Err("range"));
    let with = |quiet, quiet_schedule| Preferences { quiet, quiet_schedule, ..Preferences::default() };
    assert!(Preferences::default().validate().is_ok());
    assert!(!Preferences::default().quiet);
    assert_eq!(Preferences::default().quiet_schedule, every_day(1320, 420));
    range(with(false, every_day(1320, 420)[..6].to_vec()));
    range(with(false, vec![every_day(1320, 420)[0]; 8]));
    range(with(false, every_day(1440, 420)));
    range(with(false, every_day(1320, 1440)));
    range(with(true, every_day(600, 600)));
    // Giờ trùng chỉ bị chặn ở chế độ theo giờ và khi công tắc đang bật.
    assert!(with(false, every_day(600, 600)).validate().is_ok());
    for mode in [Mode::Off, Mode::All] {
        assert!(with(true, vec![Day { mode, start: 600, end: 600 }; 7]).validate().is_ok());
    }
    let wrong = br#"{"quietSchedule":[{"mode":"later","start":1,"end":2}]}"#;
    assert!(Preferences::parse(wrong).is_err());
}

#[test]
fn legacy_quiet_fields_migrate_to_the_same_muted_minutes() {
    // Luật của 0.1.7-rc.3: ngày nằm trong quietDays, hoặc quiet và giờ khớp khoảng hằng ngày.
    let rc3 = |quiet: bool, start: u16, end: u16, days: &[u8], day: u8, m: u16| {
        days.contains(&day)
            || quiet
                && if start < end {
                    (start..end).contains(&m)
                } else {
                    m >= start || m < end
                }
    };
    let cases: [(bool, u16, u16, &[u8]); 9] = [
        (true, 1140, 540, &[5, 6]), // cấu hình đang dùng
        (true, 600, 660, &[]),      // khoảng trong ngày
        (true, 600, 660, &[0, 6]),
        (true, 1320, 420, &[]),
        (true, 1320, 420, &[6]),
        (false, 1320, 420, &[5, 6]), // chỉ có ngày
        (false, 1140, 540, &[0, 1, 2, 3, 4, 5, 6]),
        (false, 1320, 420, &[]), // tắt hết
        (false, 600, 600, &[]),
    ];
    for (quiet, start, end, days) in cases {
        let old = serde_json::json!({"quiet": quiet, "quietStart": start, "quietEnd": end, "quietDays": days});
        let cfg = Preferences::parse(old.to_string().as_bytes()).unwrap();
        assert!(cfg.validate().is_ok(), "{old}");
        assert_eq!(cfg.quiet, quiet || !days.is_empty(), "{old}");
        for day in 0..7u8 {
            for m in 0..1440 {
                assert_eq!(cfg.muted(day.into(), m), rc3(quiet, start, end, days, day, m), "{old} day {day} minute {m}");
            }
        }
        // Lưu lại chỉ còn trường mới và đọc ra cùng một lịch.
        let saved = serde_json::to_value(&cfg).unwrap();
        for key in ["quietStart", "quietEnd", "quietDays"] {
            assert!(saved.get(key).is_none(), "{key}");
        }
        assert_eq!(saved["quietSchedule"].as_array().unwrap().len(), 7);
        let again = Preferences::parse(saved.to_string().as_bytes()).unwrap();
        assert_eq!((again.quiet, again.quiet_schedule), (cfg.quiet, cfg.quiet_schedule));
    }
}

#[test]
fn legacy_quiet_defaults_and_new_schedule_wins() {
    let empty = Preferences::parse(br#"{"desktop":true}"#).unwrap();
    assert!(!empty.quiet);
    assert_eq!(empty.quiet_schedule, every_day(1320, 420));
    // Chỉ có công tắc cũ thì dùng giờ mặc định. Hai mốc cũ trùng nhau cũng vậy.
    for old in [r#"{"quiet":true}"#, r#"{"quiet":true,"quietStart":600,"quietEnd":600}"#] {
        let cfg = Preferences::parse(old.as_bytes()).unwrap();
        assert!(cfg.quiet && cfg.validate().is_ok());
        assert_eq!(cfg.quiet_schedule, every_day(1320, 420));
    }
    // Đã có quietSchedule thì bỏ qua các trường cũ còn sót.
    let mut both = serde_json::to_value(Preferences::default()).unwrap();
    both["quietDays"] = serde_json::json!([0]);
    let cfg = Preferences::parse(both.to_string().as_bytes()).unwrap();
    assert!(!cfg.quiet);
    assert_eq!(cfg.quiet_schedule, every_day(1320, 420));
}

#[test]
fn surplus_alert_default_off_once_per_cycle_persists_retries_and_reads_legacy() {
    assert!(!Preferences::default().surplus);

    // Đọc được cấu hình và state cũ không có trường surplus.
    let old_cfg: Preferences = serde_json::from_str(r#"{"desktop":true,"low":20,"critical":5}"#).unwrap();
    assert!(!old_cfg.surplus);
    let old_state: State = serde_json::from_str(
        r#"{"windows":{"antigravity/weekly":{"reset":null,"samples":[],"sent":{}}},"daily":{},"retry_after":{},"history":[]}"#,
    )
    .unwrap();
    assert!(!old_state.windows["antigravity/weekly"].surplus_active);
    assert!(old_state.windows["antigravity/weekly"].surplus_sent.is_empty());

    let weekly_snap = |t: i64, left: f64, reset_offset: i64, session_left: Option<f64>| {
        let at = start() + Duration::seconds(t);
        let reset = start() + Duration::seconds(reset_offset);
        let mut windows = vec![Limit {
            id: "weekly".into(),
            percent_remaining: left,
            resets_at: Some(reset.to_rfc3339()),
        }];
        if let Some(s_left) = session_left {
            windows.push(Limit {
                id: "session".into(),
                percent_remaining: s_left,
                resets_at: Some((at + Duration::hours(4)).to_rfc3339()),
            });
        }
        let anti = Provider {
            provider_label: "Antigravity".into(),
            windows,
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
            provider_quotas: BTreeMap::from([("antigravity".into(), anti)]),
            recent_sessions: vec![],
        }
    };

    // Đang dư nhưng tùy chọn tắt -> không gửi và không ghi là đã báo.
    let mut state = State::default();
    let off_cfg = Preferences {
        telegram: true,
        ..Preferences::default()
    };
    state.tick(
        &weekly_snap(0, 70.0, 30 * 3600, None),
        &AppSettings::default(),
        &off_cfg,
        start(),
        |_, _| panic!("Không gửi báo dư khi tùy chọn tắt"),
    );
    assert!(state.windows["antigravity/weekly"].surplus_sent.is_empty());

    // Bật tùy chọn: desktop gửi thành công, telegram lỗi -> thử lại sau cooldown, desktop không gửi lại.
    let cfg = Preferences {
        surplus: true,
        telegram: true,
        cooldown: 5,
        ..Preferences::default()
    };
    let mut calls = Vec::new();
    for (t, left) in [(60, 70.0), (120, 70.0), (420, 70.0)] {
        state.tick(
            &weekly_snap(t, left, 30 * 3600, None),
            &AppSettings::default(),
            &cfg,
            start() + Duration::seconds(t),
            |ch, text| {
                calls.push((t, ch.to_string(), text.to_string()));
                if ch == "telegram" && t < 420 {
                    Err("network")
                } else {
                    Ok(())
                }
            },
        );
    }
    assert_eq!(calls.len(), 3);
    assert_eq!((calls[0].0, calls[0].1.as_str()), (60, "desktop"));
    assert_eq!((calls[1].0, calls[1].1.as_str()), (60, "telegram"));
    assert_eq!((calls[2].0, calls[2].1.as_str()), (420, "telegram"));
    assert!(calls[0].2.starts_with("Weekly surplus · Antigravity · ") && calls[0].2.contains("% spare · Reset "));

    // Lưu và đọc lại state -> không gửi lặp trong cùng chu kỳ.
    state = serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    state.tick(
        &weekly_snap(480, 69.5, 30 * 3600, None),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(480),
        |_, _| panic!("Không gửi lặp sau khi lưu và đọc lại state"),
    );
    // Không đụng sent của cảnh báo khác; cảnh báo thấp của cửa sổ khác vẫn chạy bình thường.
    assert!(state.windows["antigravity/weekly"].sent.is_empty());
    let mut low_fired = Vec::new();
    state.tick(
        &weekly_snap(540, 69.5, 30 * 3600, Some(10.0)),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(540),
        |ch, text| {
            low_fired.push((ch.to_string(), text.to_string()));
            Ok(())
        },
    );
    assert_eq!(low_fired.len(), 2);
    assert!(low_fired.iter().all(|(_, text)| text.contains("Low quota") && !text.contains("Weekly surplus")));

    // Giờ yên lặng hoãn báo dư và gửi khi hết giờ yên lặng.
    let mut quiet_state = State::default();
    let quiet_cfg = Preferences {
        surplus: true,
        quiet: true,
        quiet_schedule: every_day(12 * 60, 12 * 60 + 5),
        ..Preferences::default()
    };
    quiet_state.tick(
        &weekly_snap(0, 70.0, 30 * 3600, None),
        &AppSettings::default(),
        &quiet_cfg,
        start(),
        |_, _| panic!("Không gửi báo dư trong giờ yên lặng"),
    );
    assert!(quiet_state.windows["antigravity/weekly"].surplus_sent.is_empty());
    let mut after_quiet = 0;
    quiet_state.tick(
        &weekly_snap(300, 70.0, 30 * 3600, None),
        &AppSettings::default(),
        &quiet_cfg,
        start() + Duration::seconds(300),
        |_, text| {
            assert!(text.contains("Weekly surplus"));
            after_quiet += 1;
            Ok(())
        },
    );
    assert_eq!(after_quiet, 1);

    // Chu kỳ mới + tiếng Việt -> báo lại với đúng định dạng vi.
    let mut vi_cfg = cfg.clone();
    vi_cfg.language = "vi".into();
    vi_cfg.telegram = false;
    let next_t = 30 * 3600 + 60;
    let next_reset = next_t + 30 * 3600;
    let mut vi_text = String::new();
    state.tick(
        &weekly_snap(next_t, 70.0, next_reset, None),
        &AppSettings::default(),
        &vi_cfg,
        start() + Duration::seconds(next_t),
        |ch, text| {
            assert_eq!(ch, "desktop");
            vi_text = text.to_string();
            Ok(())
        },
    );
    assert!(
        vi_text.starts_with("Quota tuần đang dư · Antigravity · Dư ")
            && vi_text.contains("% · Cấp lại ")
    );
}

#[test]
fn surplus_alert_respects_priority_switch_and_holds_backwards_reset() {
    let weekly_snap = |t: i64, left: f64, reset_offset: i64| {
        let at = start() + Duration::seconds(t);
        let reset = start() + Duration::seconds(reset_offset);
        let anti = Provider {
            provider_label: "Antigravity".into(),
            windows: vec![Limit {
                id: "weekly".into(),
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
            provider_quotas: BTreeMap::from([("antigravity".into(), anti)]),
            recent_sessions: vec![],
        }
    };
    let cfg = Preferences {
        surplus: true,
        ..Preferences::default()
    };

    // Công tắc ưu tiên tắt -> giữ dự trữ cố định 10%, không báo dư ở 7,2h / 28%.
    let mut fixed_state = State::default();
    fixed_state.tick_with_priority(
        &weekly_snap(0, 28.0, 25_920),
        &AppSettings::default(),
        &cfg,
        start(),
        false,
        |_, _| panic!("Không báo dư khi công tắc ưu tiên tắt"),
    );
    let mut relaxed_sent = 0;
    fixed_state.tick_with_priority(
        &weekly_snap(60, 28.0, 25_920 + 60),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(60),
        true,
        |_, text| {
            assert!(text.contains("Weekly surplus"));
            relaxed_sent += 1;
            Ok(())
        },
    );
    assert_eq!(relaxed_sent, 1);

    // Nhiễu resets_at lùi một nhịp không được gây báo lặp khi T_cur quay lại.
    let mut state = State::default();
    let t_cur = 30 * 3600;
    let t_old = 10 * 3600;
    let mut count = 0;
    state.tick(
        &weekly_snap(0, 70.0, t_cur),
        &AppSettings::default(),
        &cfg,
        start(),
        |_, _| {
            count += 1;
            Ok(())
        },
    );
    assert_eq!(count, 1);
    // Nhịp lỗi trả T_old trong < 1800s -> bị cách ly, giữ nguyên reset T_cur.
    state.tick(
        &weekly_snap(600, 95.0, t_old),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(600),
        |_, _| panic!("Không báo dư trên nhịp nhiễu resets_at lùi"),
    );
    state.tick(
        &weekly_snap(1200, 70.0, t_cur),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(1200),
        |_, _| panic!("Không gửi lặp cảnh báo dư trong cùng chu kỳ"),
    );

    // Xung đột kéo dài đủ CONFLICT_TIMEOUT_SECS (1800s) -> nhận thế hệ mới và báo lại 1 lần.
    state.tick(
        &weekly_snap(2000, 70.0, t_old),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(2000),
        |_, _| panic!("Chưa đủ 1800s vẫn cách ly"),
    );
    state.tick(
        &weekly_snap(2000 + crate::weekly::CONFLICT_TIMEOUT_SECS - 1, 70.0, t_old),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(2000 + crate::weekly::CONFLICT_TIMEOUT_SECS - 1),
        |_, _| panic!("1799s vẫn cách ly"),
    );
    state.tick(
        &weekly_snap(2000 + crate::weekly::CONFLICT_TIMEOUT_SECS, 70.0, t_old),
        &AppSettings::default(),
        &cfg,
        start() + Duration::seconds(2000 + crate::weekly::CONFLICT_TIMEOUT_SECS),
        |_, text| {
            assert!(text.contains("Weekly surplus"));
            count += 1;
            Ok(())
        },
    );
    assert_eq!(count, 2);
}
