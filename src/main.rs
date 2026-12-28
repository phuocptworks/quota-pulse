#[cfg(feature = "desktop")]
mod dock;
mod mcp;
#[cfg(feature = "desktop")]
mod restart;
mod watchdog;
use quota_pulse::{alerts, collect, publish};
#[cfg(feature = "desktop")]
use tauri::Manager;
#[cfg(feature = "desktop")]
fn is_dock_enabled() -> bool {
    quota_pulse::read_settings().show_dock_widget
}
#[cfg(feature = "desktop")]
fn dock_menu_label(enabled: bool) -> &'static str {
    if enabled {
        "Dock Widget: On"
    } else {
        "Dock Widget: Off"
    }
}
#[cfg(feature = "desktop")]
fn toggle_dock_extension() -> bool {
    let mut settings = quota_pulse::read_settings();
    settings.show_dock_widget = !settings.show_dock_widget;
    match quota_pulse::write_settings(&settings) {
        Ok(saved) => saved.show_dock_widget,
        Err(_) => quota_pulse::read_settings().show_dock_widget,
    }
}
#[cfg(feature = "desktop")]
fn show_popup(window: &tauri::WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn window_layout(
    window: tauri::WebviewWindow,
    width: u32,
    height: u32,
    position: Option<(i32, i32)>,
) {
    use tauri::{LogicalSize, LogicalUnit, PhysicalPosition, WindowSizeConstraints};
    let _ = window.unmaximize();
    let mut display = window.current_monitor().ok().flatten();
    let mut anchor = window.outer_position().ok();
    if let Some((x, y)) = position {
        if let Ok(monitors) = window.available_monitors() {
            if let Some(m) = monitors.into_iter().find(|m| {
                let p = m.position();
                let s = m.size();
                x >= p.x
                    && y >= p.y
                    && x.saturating_add(240) <= p.x + s.width as i32
                    && y.saturating_add(160) <= p.y + s.height as i32
            }) {
                display = Some(m);
                anchor = Some(PhysicalPosition::new(x, y));
            }
        }
    }
    let Some(m) = display else { return };
    let size = m.size().to_logical::<u32>(m.scale_factor());
    // Chuyển kích thước cũ sang đúng chế độ và khóa riêng chiều ngang.
    let width = if width >= 850 && size.width >= 854 { 854 } else { 560 };
    let fixed = Some(LogicalUnit(width).into());
    let _ = window.set_size_constraints(WindowSizeConstraints {
        min_width: fixed,
        max_width: fixed,
        min_height: Some(LogicalUnit(460).into()),
        max_height: None,
    });
    let target = LogicalSize::new(
        width,
        height.max(460).min(size.height.saturating_sub(80)),
    );
    let _ = window.set_size(target);
    if let Some(pos) = anchor {
        let origin = m.position();
        let requested = target.to_physical::<u32>(m.scale_factor());
        let right = origin.x + m.size().width.saturating_sub(requested.width) as i32;
        let bottom = origin.y + m.size().height.saturating_sub(requested.height + 40) as i32;
        let _ = window.set_position(PhysicalPosition::new(
            pos.x.clamp(origin.x, right),
            pos.y.clamp(origin.y, bottom),
        ));
    }
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn geometry(window: tauri::WebviewWindow) -> Option<(i32, i32, bool)> {
    let p = window.outer_position().ok()?;
    Some((p.x, p.y, window.is_maximized().ok()?))
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn quota_history() -> Result<Vec<(String, i64, f64)>, String> {
    tauri::async_runtime::spawn_blocking(quota_pulse::history::series)
        .await
        .map_err(|_| "Không đọc được lịch sử".to_string())?
        .map_err(|_| "Không đọc được lịch sử".to_string())
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn weekly_history() -> Result<quota_pulse::weekly::WeeklyHistory, String> {
    tauri::async_runtime::spawn_blocking(quota_pulse::weekly::series)
        .await
        .map_err(|_| "Không đọc được lịch sử tuần".to_string())?
        .map_err(|_| "Không đọc được lịch sử tuần".to_string())
}
#[cfg(feature = "desktop")]
#[tauri::command]
fn monitor_count(window: tauri::WebviewWindow) -> usize {
    window.available_monitors().map_or(1, |m| m.len())
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn dock_status() -> &'static str {
    tauri::async_runtime::spawn_blocking(dock::status)
        .await
        .unwrap_or("unknown")
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn setup_dock(action: String) -> &'static str {
    tauri::async_runtime::spawn_blocking(move || dock::setup(&action))
        .await
        .unwrap_or("unknown")
}

#[cfg(feature = "desktop")]
fn load_settings() -> quota_pulse::AppSettings {
    let mut s = quota_pulse::read_settings();
    if let Ok(out) = std::process::Command::new("systemctl")
        .args(["--user", "is-enabled", "quota-pulse.service"])
        .output()
    {
        s.launch_at_login = out.status.success();
    }
    s
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn get_settings() -> quota_pulse::AppSettings {
    tauri::async_runtime::spawn_blocking(load_settings)
        .await
        .unwrap_or_else(|_| quota_pulse::read_settings())
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn save_settings(
    mut settings: quota_pulse::AppSettings,
) -> Result<quota_pulse::AppSettings, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let previous = load_settings();
        settings.show_dock_widget = previous.show_dock_widget;
        let saved = quota_pulse::write_settings(&settings)
            .map_err(|_| "Không lưu được cài đặt".to_owned())?;
        if previous.launch_at_login == saved.launch_at_login {
            return Ok(saved);
        }
        let action = if saved.launch_at_login {
            "enable"
        } else {
            "disable"
        };
        let _ = std::process::Command::new("systemctl")
            .args(["--user", action, "quota-pulse.service"])
            .status();
        Ok(saved)
    })
    .await
    .map_err(|_| "Không lưu được cài đặt".to_owned())?
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn priority_status() -> Option<quota_pulse::priority::State> {
    tauri::async_runtime::spawn_blocking(quota_pulse::priority::state)
        .await
        .ok()
        .flatten()
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn last_call() -> Vec<quota_pulse::weekly::OpenedWindow> {
    tauri::async_runtime::spawn_blocking(|| {
        if quota_pulse::priority::status() != Some(true) {
            return vec![];
        }
        quota_pulse::read_snapshot().map_or_else(Vec::new, |saved| {
            quota_pulse::weekly::opened_windows(&saved, chrono::Utc::now().timestamp())
        })
    })
    .await
    .unwrap_or_default()
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn set_priority(
    enabled: bool,
    agents: Option<Vec<String>>,
) -> Result<Vec<quota_pulse::hooks::Failure>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let agents: Vec<_> = agents
            .unwrap_or_default()
            .iter()
            .filter_map(|id| quota_pulse::hooks::Agent::parse(id))
            .collect();
        quota_pulse::priority::set(enabled, &agents)
    })
        .await
        .map_err(|_| "Không đổi được công tắc ưu tiên".to_string())?
        .map_err(|_| "Không đổi được công tắc ưu tiên".to_string())
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn focused_provider() -> Option<String> {
    let runtime = std::path::PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR")?);
    let saved = std::fs::read_to_string(runtime.join("quota-pulse-dock/current-provider")).ok()?;
    let provider = saved.trim();
    matches!(provider, "claude" | "codex" | "antigravity").then(|| provider.to_owned())
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn run_report(args: Vec<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || quota_pulse::reports::aggregate(&args, true))
        .await
        .map_err(|_| "Lỗi luồng báo cáo".to_owned())?
}
#[cfg(feature = "desktop")]
fn socket_path() -> std::path::PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| quota_pulse::home().join(".cache/quota-pulse"))
        .join("quota-pulse.sock")
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn handoff_draft(id: String, reveal: Option<bool>) -> Option<quota_pulse::brief::Brief> {
    tauri::async_runtime::spawn_blocking(move || {
        quota_pulse::brief::draft_visible(&id, reveal.unwrap_or(false))
    })
    .await
    .ok()
    .flatten()
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn save_brief(body: String, reveal: Option<bool>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        quota_pulse::brief::save_visible(&body, reveal.unwrap_or(false))
    })
    .await
    .ok()
    .flatten()
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn handoff_checkpoint(
    id: String,
    reveal: Option<bool>,
) -> Option<quota_pulse::handoff::Checkpoint> {
    tauri::async_runtime::spawn_blocking(move || {
        quota_pulse::handoff::checkpoint_visible(&id, reveal.unwrap_or(false))
    })
    .await
    .ok()
    .flatten()
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn snapshot() -> Result<quota_pulse::Snapshot, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let saved = quota_pulse::read_snapshot().ok_or("Đang chờ dữ liệu từ tiến trình nền")?;
        let timestamp = chrono::DateTime::parse_from_rfc3339(&saved.updated_at)
            .map_err(|_| "Thời điểm lấy mẫu không hợp lệ")?;
        let age = chrono::Utc::now()
            .signed_duration_since(timestamp)
            .num_seconds();
        let max_age =
            quota_pulse::max_snapshot_age_secs(quota_pulse::read_settings().refresh_interval_sec);
        if saved.schema_version != 1 || !(0..=max_age).contains(&age) {
            return Err("Snapshot is stale. Waiting for background refresh.".to_owned());
        }
        Ok(saved)
    })
    .await
    .map_err(|_| "Lỗi luồng snapshot".to_owned())?
}
#[cfg(feature = "desktop")]
fn popup_listener(
    command: &str,
) -> std::io::Result<Option<(std::fs::File, std::os::unix::net::UnixListener)>> {
    use std::io::Write;
    use std::os::unix::{
        fs::PermissionsExt,
        net::{UnixListener, UnixStream},
    };

    let path = socket_path();
    std::fs::create_dir_all(path.parent().unwrap())?;
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path.with_extension("lock"))?;
    // Popup thay thế phải đợi tiến trình cũ nhả khóa, tránh gửi lệnh cho chính nó.
    if command.starts_with("relaunch") {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
        loop {
            match lock.try_lock() {
                Ok(()) => break,
                Err(std::fs::TryLockError::WouldBlock) if std::time::Instant::now() < deadline => {
                    std::thread::sleep(std::time::Duration::from_millis(40));
                }
                Err(e) => return Err(e.into()),
            }
        }
    } else {
        match lock.try_lock() {
            Ok(()) => {}
            Err(std::fs::TryLockError::WouldBlock) => {
                // Tiến trình đầu đã giữ khóa nhưng có thể đang tạo socket.
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
                loop {
                    match UnixStream::connect(&path) {
                        Ok(mut socket) => {
                            socket.write_all(command.as_bytes())?;
                            return Ok(None);
                        }
                        Err(error) if std::time::Instant::now() >= deadline => return Err(error),
                        Err(_) => std::thread::sleep(std::time::Duration::from_millis(20)),
                    }
                }
            }
            Err(std::fs::TryLockError::Error(error)) => return Err(error),
        }
    }
    if command == "hide" {
        return Ok(None);
    }
    match std::fs::remove_file(&path) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    let listener = UnixListener::bind(&path)?;
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
    Ok(Some((lock, listener)))
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn alert_preferences() -> Result<alerts::Preferences, &'static str> {
    tauri::async_runtime::spawn_blocking(alerts::Preferences::read)
        .await
        .map_err(|_| "busy")?
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn save_alerts(prefs: alerts::Preferences) -> Result<(), &'static str> {
    tauri::async_runtime::spawn_blocking(move || prefs.save())
        .await
        .map_err(|_| "busy")?
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn alert_history() -> Result<Vec<alerts::Entry>, &'static str> {
    tauri::async_runtime::spawn_blocking(alerts::history)
        .await
        .map_err(|_| "busy")?
}
#[cfg(feature = "desktop")]
#[tauri::command]
async fn alert_action(
    action: String,
    token: Option<String>,
    chat: Option<String>,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || match action.as_str() {
        "desktop" | "telegram" => alerts::test(&action).map(|_| serde_json::Value::Null),
        _ => alerts::delivery::manage(
            &action,
            token.as_deref().unwrap_or_default(),
            chat.as_deref().unwrap_or_default(),
        ),
    })
    .await
    .map_err(|_| "busy".to_owned())?
    .map_err(str::to_owned)
}
#[cfg(any(feature = "desktop", test))]
fn tray_rows(data: &serde_json::Value, vi: bool, used: bool) -> Vec<String> {
    let word = match (vi, used) {
        (true, true) => "đã dùng",
        (true, false) => "còn",
        (false, true) => "used",
        _ => "left",
    };
    let mut rows = Vec::new();
    for (id, name) in [
        ("codex", "Codex"),
        ("claude", "Claude"),
        ("antigravity", "Anti"),
    ] {
        let Some(q) = data["quotas"]
            .as_array()
            .and_then(|qs| qs.iter().find(|q| q["provider"] == id))
        else {
            continue;
        };
        let pct = |key: &str| {
            q["windows"]
                .as_array()
                .and_then(|ws| ws.iter().find(|w| w["id"] == key))
                .and_then(|w| w["percentRemaining"].as_f64())
                .map(|n| {
                    let n = if used { 100.0 - n } else { n };
                    format!("{}% {word}", (n * 100.0).round() / 100.0)
                })
                .unwrap_or_else(|| "—".into())
        };
        rows.push(format!(
            "{name} · 5H {} · {} {}",
            pct("session"),
            if vi { "Tuần" } else { "Week" },
            pct("weekly")
        ));
    }
    if rows.is_empty() {
        rows.push(
            if vi {
                "Chưa có số liệu mới"
            } else {
                "No fresh readings"
            }
            .into(),
        )
    }
    rows
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn initial_action() -> Option<String> {
    let arg = std::env::args().nth(1)?;
    match arg.as_str() {
        "--show-popup" if !quota_pulse::settings_path()
            .with_file_name(".extension-enabled-once").exists() => Some("offer-dock".into()),
        "--quick-copy" | "--quick-pass" | "--quick-refresh" | "--quick-privacy" => {
            Some(arg[8..].to_owned())
        }
        _ => None,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // Hook của agent chạy trước mọi mã giao diện.
    if args.first().is_some_and(|arg| arg == "--hook") {
        quota_pulse::agent_hook::run(&args[1..]);
        return;
    }
    if args.first().is_some_and(|arg| arg == "--mcp") {
        if mcp::run().is_err() {
            std::process::exit(1);
        }
        return;
    }
    if args.first().is_some_and(|arg| arg == "--agent") {
        let output = quota_pulse::agent::export(
            quota_pulse::read_snapshot().as_ref(),
            &quota_pulse::read_settings(),
            chrono::Utc::now(),
        );
        println!("{output}");
        return;
    }
    if let Some(action @ ("--test-desktop" | "--test-telegram" | "--check-telegram")) =
        args.first().map(String::as_str)
    {
        let result = match action {
            "--check-telegram" => alerts::delivery::manage("check", "", "").map(|_| ()),
            "--test-desktop" => alerts::test("desktop"),
            _ => alerts::test("telegram"),
        };
        if let Err(code) = result {
            eprintln!("Không hoàn thành thao tác thông báo ({code})");
            std::process::exit(1);
        }
        println!("Thành công");
        return;
    }
    if args.first().is_some_and(|s| s == "report") {
        match quota_pulse::reports::run(&args[1..]) {
            Ok(s) => println!("{s}"),
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(2)
            }
        }
        return;
    }
    if args
        .first()
        .is_some_and(|s| s == "--snapshot" || s == "--watch")
    {
        loop {
            let s = collect();
            let result = publish(&s);
            let sleep_sec = quota_pulse::read_settings().refresh_interval_sec;
            if let Err(e) = result {
                if args[0] != "--watch" || e.kind() != std::io::ErrorKind::WouldBlock {
                    eprintln!("Không ghi được snapshot: {e}");
                    std::process::exit(1)
                }
            } else if args[0] == "--watch" {
                watchdog::published(sleep_sec);
                if quota_pulse::history::record(&s).is_err() {
                    eprintln!("Không ghi được lịch sử hạn mức");
                }
                if let Err(code) = alerts::process(&s) {
                    eprintln!("Không xử lý được cảnh báo ({code})");
                }
            } else {
                println!("{}", serde_json::to_string(&s).unwrap());
            }
            if args[0] != "--watch" {
                return;
            }
            std::thread::sleep(std::time::Duration::from_secs(sleep_sec));
        }
    }
    #[cfg(feature = "desktop")]
    let hidden = args.first().is_some_and(|s| s == "--relaunch-hidden");
    #[cfg(feature = "desktop")]
    let (_instance_lock, listener) = {
        let command = match args.first().map(String::as_str) {
            Some("--upgrade-popup") => {
                if restart::upgrade_popup().is_err() {
                    std::process::exit(1);
                }
                return;
            }
            Some("--relaunch" | "--relaunch-hidden") => "relaunch",
            Some("--quick-copy") => "copy",
            Some("--quick-pass") => "pass",
            Some("--quick-refresh") => "refresh",
            Some("--quick-privacy") => "privacy",
            Some("--hide-popup") => "hide",
            Some("--toggle-popup") => "toggle",
            _ => "show",
        };
        match popup_listener(command) {
            Ok(Some(instance)) => instance,
            Ok(None) => return,
            Err(error) => {
                eprintln!("Không mở được popup: {error}");
                std::process::exit(1);
            }
        }
    };
    #[cfg(feature = "desktop")]
    let mut context = tauri::generate_context!();
    #[cfg(feature = "desktop")]
    if hidden {
        context.config_mut().app.windows[0].visible = false;
    }
    #[cfg(feature = "desktop")]
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            snapshot,
            handoff_checkpoint,
            handoff_draft,
            save_brief,
            run_report,
            focused_provider,
            monitor_count,
            dock_status,
            setup_dock,
            window_layout,
            geometry,
            quota_history,
            weekly_history,
            initial_action,
            get_settings,
            save_settings,
            priority_status,
            last_call,
            set_priority,
            alert_preferences,
            save_alerts,
            alert_history,
            alert_action
        ])
        .setup(move |app| {
            use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
            use tauri::tray::TrayIconBuilder;

            let window = app.get_webview_window("main").unwrap();
            let vi = quota_pulse::read_settings().language == "vi";
            let act = |id: &str, en: &str, vn: &str| {
                MenuItem::with_id(app, id, if vi { vn } else { en }, true, None::<&str>)
            };
            let reading = MenuItem::with_id(app, "reading", "Quota Pulse", false, None::<&str>)?;
            let copy = act("copy", "Copy quota", "Sao chép quota")?;
            let pass = act("pass", "Prepare handoff", "Chuẩn bị bàn giao")?;
            let refresh = act("refresh", "Refresh readings", "Làm mới số liệu")?;
            let privacy = act(
                "privacy",
                "Show / hide session details",
                "Hiện / ẩn chi tiết phiên",
            )?;
            let settings = act("settings", "Settings", "Cài đặt")?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let readings_end = PredefinedMenuItem::separator(app)?;
            if let (Ok(toggle_item), Ok(dock_item), Ok(sep), Ok(restart_item), Ok(quit_item)) = (
                MenuItem::with_id(
                    app,
                    "toggle",
                    if vi {
                        "Mở / ẩn Quota Pulse"
                    } else {
                        "Show / hide Quota Pulse"
                    },
                    true,
                    None::<&str>,
                ),
                MenuItem::with_id(
                    app,
                    "dock",
                    dock_menu_label(is_dock_enabled()),
                    true,
                    None::<&str>,
                ),
                PredefinedMenuItem::separator(app),
                MenuItem::with_id(app, "restart", "Restart Quota Pulse", true, None::<&str>),
                MenuItem::with_id(app, "quit", "Quit", true, None::<&str>),
            ) {
                if let Ok(menu) = Menu::with_items(
                    app,
                    &[
                        &reading,
                        &readings_end,
                        &toggle_item,
                        &copy,
                        &pass,
                        &refresh,
                        &privacy,
                        &settings,
                        &sep2,
                        &dock_item,
                        &sep,
                        &restart_item,
                        &quit_item,
                    ],
                ) {
                    let labels = [
                        (
                            toggle_item.clone(),
                            "Show / hide Quota Pulse",
                            "Mở / ẩn Quota Pulse",
                        ),
                        (copy.clone(), "Copy quota", "Sao chép quota"),
                        (pass.clone(), "Prepare handoff", "Chuẩn bị bàn giao"),
                        (refresh.clone(), "Refresh readings", "Làm mới số liệu"),
                        (
                            privacy.clone(),
                            "Show / hide session details",
                            "Hiện / ẩn chi tiết phiên",
                        ),
                        (settings.clone(), "Settings", "Cài đặt"),
                        (
                            restart_item.clone(),
                            "Restart Quota Pulse",
                            "Khởi động lại Quota Pulse",
                        ),
                        (quit_item.clone(), "Quit", "Thoát"),
                    ];
                    let dock_label = dock_item.clone();
                    let row_menu = menu.clone();
                    let items = [
                        reading,
                        MenuItem::with_id(app, "reading2", "", false, None::<&str>)?,
                        MenuItem::with_id(app, "reading3", "", false, None::<&str>)?,
                    ];
                    std::thread::spawn(move || {
                        let mut last = None;
                        let mut last_rows = Vec::new();
                        let mut count = 1;
                        loop {
                            let prefs = quota_pulse::read_settings();
                            let vi = prefs.language == "vi";
                            let on = prefs.show_dock_widget;
                            if last != Some((vi, on)) {
                                for (item, en, vn) in &labels {
                                    if item.set_text(if vi { *vn } else { *en }).is_err() {
                                        return;
                                    }
                                }
                                let _ = dock_label.set_text(if vi {
                                    if on {
                                        "Widget Dock bật"
                                    } else {
                                        "Widget Dock tắt"
                                    }
                                } else {
                                    dock_menu_label(on)
                                });
                                last = Some((vi, on));
                            }
                            let snapshot = quota_pulse::read_snapshot();
                            let data = quota_pulse::agent::export(
                                snapshot.as_ref(),
                                &prefs,
                                chrono::Utc::now(),
                            );
                            let rows = tray_rows(&data, vi, prefs.usage_display == "used");
                            if rows != last_rows {
                                while count > rows.len() {
                                    count -= 1;
                                    if row_menu.remove(&items[count]).is_err() {
                                        return;
                                    }
                                }
                                for (i, text) in rows.iter().enumerate() {
                                    if items[i].set_text(text).is_err() {
                                        return;
                                    }
                                    if i >= count {
                                        if row_menu.insert(&items[i], i).is_err() {
                                            return;
                                        }
                                        count += 1;
                                    }
                                }
                                last_rows = rows;
                            }
                            std::thread::sleep(std::time::Duration::from_secs(2));
                        }
                    });
                    let mut builder = TrayIconBuilder::with_id("quota-pulse-tray")
                        .menu(&menu)
                        .tooltip("Quota Pulse")
                        .show_menu_on_left_click(true)
                        .on_menu_event(move |app, event| match event.id().as_ref() {
                            "copy" | "pass" | "refresh" | "privacy" | "settings" => {
                                if let Some(win) = app.get_webview_window("main") {
                                    let id = event.id().as_ref();
                                    if id != "refresh" {
                                        show_popup(&win);
                                    }
                                    let _ = win.eval(format!("window.quickAction?.('{id}')"));
                                }
                            }
                            "toggle" => {
                                if let Some(win) = app.get_webview_window("main") {
                                    if win.is_visible().unwrap_or(false)
                                        && !win.is_minimized().unwrap_or(false)
                                    {
                                        let _ = win.hide();
                                    } else {
                                        show_popup(&win);
                                    }
                                }
                            }
                            "dock" => {
                                std::thread::spawn(toggle_dock_extension);
                            }
                            "restart" => restart::requested(app.clone(), None),
                            "quit" => {
                                app.exit(0);
                            }
                            _ => {}
                        });
                    if let Some(icon) = app.default_window_icon().cloned() {
                        builder = builder.icon(icon);
                    }
                    let tray = builder.build(app)?;
                    let fallback = tray.clone();
                    // GNOME trả tên D-Bus khi tắt extension hoặc khi Shell dừng.
                    gio::bus_watch_name(
                        gio::BusType::Session,
                        "local.quota.Pulse.QuickActions",
                        gio::BusNameWatcherFlags::NONE,
                        move |_, _, _| {
                            let _ = tray.set_visible(false);
                        },
                        move |_, _| {
                            let _ = fallback.set_visible(true);
                        },
                    );
                }
            }

            std::thread::spawn(move || {
                use std::io::Read;
                for mut stream in listener.incoming().flatten() {
                    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(1)));
                    let mut bytes = [0; 16];
                    if let Ok(n) = stream.read(&mut bytes) {
                        let command = std::str::from_utf8(&bytes[..n]).unwrap_or("");
                        if command == "upgrade" {
                            restart::requested(window.app_handle().clone(), Some(stream));
                        } else if matches!(command, "copy" | "pass" | "refresh" | "privacy") {
                            if matches!(command, "pass" | "copy") {
                                show_popup(&window)
                            }
                            let _ = window.eval(format!("window.quickAction?.('{command}')"));
                        } else if command == "hide"
                            || (command == "toggle"
                                && window.is_visible().unwrap_or(false)
                                && !window.is_minimized().unwrap_or(false))
                        {
                            let _ = window.hide();
                        } else if command == "show" || command == "toggle" {
                            show_popup(&window);
                        }
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            tauri::WindowEvent::Focused(false) => {
                if window.is_minimized().unwrap_or(false) {
                    let _ = window.hide();
                }
            }
            _ => {}
        })
        .run(context)
        .expect("Không mở được widget");
}

#[test]
fn tray_uses_preference_without_changing_export() {
    let data = serde_json::json!({"quotas":[{"provider":"codex","windows":[{"id":"weekly","percentRemaining":61},{"id":"session","percentRemaining":12}]}]});
    assert_eq!(
        tray_rows(&data, true, true),
        ["Codex · 5H 88% đã dùng · Tuần 39% đã dùng"]
    );
    assert_eq!(
        tray_rows(&data, false, false),
        ["Codex · 5H 12% left · Week 61% left"]
    );
}
