//! Khởi động lại trong phiên người dùng. Không gửi tín hiệu tới GNOME Shell.
use std::io::{self, Read, Write};
use std::os::unix::net::UnixStream;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::Manager;

static RESTARTING: AtomicBool = AtomicBool::new(false);

// Gói cài mới gọi lệnh này. Không mở popup nếu người dùng đã thoát app.
pub fn upgrade_popup() -> io::Result<()> {
    let mut stream = match UnixStream::connect(super::socket_path()) {
        Ok(stream) => stream,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused
            ) =>
        {
            return Ok(())
        }
        Err(error) => return Err(error),
    };
    stream.set_read_timeout(Some(Duration::from_secs(4)))?;
    stream.write_all(b"upgrade")?;
    let mut ack = [0; 2];
    stream.read_exact(&mut ack)?;
    if &ack == b"ok" {
        Ok(())
    } else {
        Err(io::Error::other("Popup chưa hỗ trợ cập nhật"))
    }
}

fn notify(message: &str) {
    eprintln!("{message}");
    let _ = Command::new("notify-send")
        .args(["Quota Pulse", message])
        .status();
}

fn launch(app: &tauri::AppHandle) -> io::Result<()> {
    let visible = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    // current_exe() có hậu tố " (deleted)" khi dpkg vừa thay binary.
    let path = std::env::current_exe()?;
    let binary = path.with_file_name("quota-pulse");
    Command::new(binary)
        .arg(if visible {
            "--relaunch"
        } else {
            "--relaunch-hidden"
        })
        .spawn()?;
    Ok(())
}

fn restart_components() -> io::Result<()> {
    // Chỉ điều khiển dịch vụ đi kèm bản cài, không đụng vào desktop khi chạy bản dev.
    let exe = std::env::current_exe()?;
    let lib = exe
        .parent()
        .filter(|dir| dir.ends_with("lib/quota-pulse"))
        .ok_or_else(|| io::Error::other("Thiếu launcher của gói .deb"))?;
    let launcher = lib.join("../../bin/quota-pulse");
    let status = Command::new(launcher)
        .arg("--restart-components")
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(io::Error::other("Lỗi khởi động lại"))
    }
}

pub fn requested(app: tauri::AppHandle, mut upgrade: Option<UnixStream>) {
    if RESTARTING.swap(true, Ordering::AcqRel) {
        return;
    }
    std::thread::spawn(move || {
        if upgrade.is_none() && restart_components().is_err() {
            notify("Không thể khởi động lại đầy đủ dịch vụ và widget. Hãy kiểm tra Quota Pulse.");
        }
        match launch(&app) {
            Ok(()) => {
                if let Some(socket) = upgrade.as_mut() {
                    let _ = socket.write_all(b"ok");
                }
                app.exit(0);
            }
            Err(_) => {
                RESTARTING.store(false, Ordering::Release);
                notify("Không mở được bản Quota Pulse mới. Ứng dụng hiện tại vẫn chạy.");
            }
        }
    });
}
