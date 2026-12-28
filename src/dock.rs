use gio::glib::{self, ToVariant, Variant};
use std::{collections::HashMap, fs, io, path::Path};

const UUID: &str = "quota-pulse@local";
const DIR: &str = "gnome-shell/extensions/quota-pulse@local";
const INTERFACE: &str = "org.gnome.Shell.Extensions";
const FILES: &[(&str, &[u8])] = &[
    (
        "metadata.json",
        include_bytes!("../extension/metadata.json"),
    ),
    ("extension.js", include_bytes!("../extension/extension.js")),
    ("model.mjs", include_bytes!("../extension/model.mjs")),
    ("draw.mjs", include_bytes!("../extension/draw.mjs")),
    ("quick.mjs", include_bytes!("../extension/quick.mjs")),
    (
        "stylesheet.css",
        include_bytes!("../extension/stylesheet.css"),
    ),
];

fn call(method: &str, args: Option<&Variant>) -> Option<Variant> {
    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
    bus.call_sync(
        Some(INTERFACE),
        "/org/gnome/Shell/Extensions",
        INTERFACE,
        method,
        args,
        None,
        gio::DBusCallFlags::NONE,
        2500,
        gio::Cancellable::NONE,
    )
    .ok()
}

fn on_disk(path: &Path) -> &'static str {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => "missing",
        Ok(_) if FILES.iter().all(|(name, _)| path.join(name).is_file()) => {
            if std::env::var("XDG_SESSION_TYPE").as_deref() == Ok("x11") {
                "reload"
            } else {
                "relogin"
            }
        }
        _ => "incomplete",
    }
}

fn unsupported_desktop(desktop: &str) -> bool {
    !desktop.is_empty() && !desktop.split(':').any(|d| d.eq_ignore_ascii_case("gnome"))
}

pub fn status() -> &'static str {
    type Info = HashMap<String, Variant>;
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    if unsupported_desktop(&desktop) {
        return "unsupported";
    }
    let Some(extensions) = call("ListExtensions", None)
        .and_then(|reply| reply.child_value(0).get::<HashMap<String, Info>>())
    else {
        return if desktop.is_empty() {
            "unsupported"
        } else {
            "unknown"
        };
    };
    let state = |uuid: &str| {
        let value = extensions.get(uuid)?.get("state")?;
        value
            .get::<f64>()
            .or_else(|| value.get::<u32>().map(f64::from))
    };
    match state(UUID) {
        None if extensions.contains_key(UUID) => "unknown",
        None => std::iter::once(glib::user_data_dir())
            .chain(glib::system_data_dirs())
            .chain([std::path::PathBuf::from("/usr/share")])
            .map(|base| on_disk(&base.join(DIR)))
            .find(|s| *s != "missing")
            .unwrap_or("missing"),
        Some(1.0)
            if state("ubuntu-dock@ubuntu.com") == Some(1.0)
                || state("dash-to-dock@micxgx.gmail.com") == Some(1.0) =>
        {
            "active"
        }
        Some(1.0) => "standalone",
        Some(2.0 | 6.0) => "disabled",
        _ => "error",
    }
}

fn install(base: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    let target = base.join(DIR);
    let parent = target.parent().unwrap();
    fs::create_dir_all(parent)?;
    let stage = tempfile::tempdir_in(parent)?;
    for (name, bytes) in FILES {
        fs::write(stage.path().join(name), bytes)?;
    }
    // Không ghi đè bản có sẵn, kể cả khi hai cửa sổ cùng cài.
    renameat_with(CWD, stage.path(), CWD, &target, RenameFlags::NOREPLACE)?;
    Ok(())
}

pub fn setup(action: &str) -> &'static str {
    // Kiểm tra lại sau khi người dùng xác nhận. Không tự bật bản vừa cài.
    match (action, status()) {
        ("install", "missing") => {
            if install(&glib::user_data_dir()).is_err() {
                return "install_failed";
            }
        }
        ("enable", "disabled") => {
            call("EnableExtension", Some(&(UUID,).to_variant()));
        }
        (_, current) => return current,
    }
    status()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_detection() {
        for desktop in ["GNOME", "ubuntu:GNOME", "", "gnome"] {
            assert!(!unsupported_desktop(desktop));
        }
        for desktop in ["KDE", "XFCE", "ubuntu"] {
            assert!(unsupported_desktop(desktop));
        }
    }

    #[test]
    fn existing_symlink_is_never_replaced() {
        let base = tempfile::tempdir().unwrap();
        let target = base.path().join(DIR);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink("absent", &target).unwrap();
        assert_eq!(on_disk(&target), "incomplete");
        assert!(install(base.path()).is_err());
        assert_eq!(fs::read_link(target).unwrap(), Path::new("absent"));
    }

    // Module mới mà quên thêm vào FILES thì extension cài từ app không tải được.
    #[test]
    fn installer_carries_every_extension_file() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("extension");
        for entry in fs::read_dir(dir).unwrap() {
            let name = entry.unwrap().file_name().into_string().unwrap();
            assert!(
                name == "README.md" || FILES.iter().any(|(file, _)| *file == name),
                "{name}"
            );
        }
    }

    #[test]
    fn local_copy_is_complete_and_never_overwritten() {
        let base = tempfile::tempdir().unwrap();
        let path = base.path().join(DIR);
        assert_eq!(on_disk(&path), "missing");
        install(base.path()).unwrap();
        assert!(matches!(on_disk(&path), "reload" | "relogin"));
        for (name, bytes) in FILES {
            assert_eq!(fs::read(path.join(name)).unwrap(), *bytes);
        }
        fs::write(path.join("extension.js"), "custom").unwrap();
        fs::remove_file(path.join("model.mjs")).unwrap();
        assert_eq!(on_disk(&path), "incomplete");
        assert!(install(base.path()).is_err());
        assert_eq!(
            fs::read_to_string(path.join("extension.js")).unwrap(),
            "custom"
        );
    }
}
