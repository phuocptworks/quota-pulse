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
fn get_settings() -> quota_pulse::AppSettings {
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
fn save_settings(
    mut settings: quota_pulse::AppSettings,
) -> Result<quota_pulse::AppSettings, String> {
    settings.show_dock_widget = quota_pulse::read_settings().show_dock_widget;
    let saved =
        quota_pulse::write_settings(&settings).map_err(|_| "Không lưu được cài đặt".to_owned())?;
    let action = if saved.launch_at_login {
        "enable"
    } else {
        "disable"
    };
    let _ = std::process::Command::new("systemctl")
        .args(["--user", action, "quota-pulse.service"])
        .status();
    Ok(saved)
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
    tauri::async_runtime::spawn_blocking(move || quota_pulse::reports::run(&args))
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
fn alert_preferences() -> Result<alerts::Preferences, &'static str> {
    alerts::Preferences::read()
}
#[cfg(feature = "desktop")]
#[tauri::command]
fn save_alerts(prefs: alerts::Preferences) -> Result<(), &'static str> {
    prefs.save()
}
#[cfg(feature = "desktop")]
#[tauri::command]
fn alert_history() -> Result<Vec<alerts::Entry>, &'static str> {
    alerts::history()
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
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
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
            run_report,
            focused_provider,
            get_settings,
            save_settings,
            alert_preferences,
            save_alerts,
            alert_history,
            alert_action
        ])
        .setup(move |app| {
            use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
            use tauri::tray::TrayIconBuilder;

            let window = app.get_webview_window("main").unwrap();
            if let (Ok(toggle_item), Ok(dock_item), Ok(sep), Ok(restart_item), Ok(quit_item)) = (
                MenuItem::with_id(app, "toggle", "Show / Hide Popup", true, None::<&str>),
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
                    &[&toggle_item, &dock_item, &sep, &restart_item, &quit_item],
                ) {
                    let dock_item_handle = dock_item.clone();
                    let mut builder = TrayIconBuilder::with_id("quota-pulse-tray")
                        .menu(&menu)
                        .tooltip("Quota Pulse")
                        .show_menu_on_left_click(true)
                        .on_menu_event(move |app, event| match event.id().as_ref() {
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
                                let handle = dock_item_handle.clone();
                                std::thread::spawn(move || {
                                    let enabled = toggle_dock_extension();
                                    let _ = handle.set_text(dock_menu_label(enabled));
                                });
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
                    let _ = builder.build(app);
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
