//! Công tắc "Ưu tiên quota dư", có hai chế độ.
//! Hook riêng (`quota_priority.py`): file đánh dấu là trạng thái duy nhất, có file là tắt.
//! Hook của app: bật khi ít nhất một agent có mục của app trong file cấu hình.
//! Cả hai chế độ đều không lưu bản riêng trong settings.json.
use crate::hooks::{self, Agent, AgentState, Failure, Paths};
use serde::Serialize;
use std::{ffi::OsStr, fs, io, path::Path, path::PathBuf};

fn marker() -> PathBuf {
    std::env::var_os("QUOTA_PRIORITY_DISABLE_FILE")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::home().join(".config/quota-anchor/priority.disabled"))
}

fn hook_path_from(claude_config_dir: Option<&OsStr>, home: &Path) -> PathBuf {
    claude_config_dir
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".claude"))
        .join("hooks/quota_priority.py")
}

pub(crate) fn hook_path() -> PathBuf {
    hook_path_from(std::env::var_os("CLAUDE_CONFIG_DIR").as_deref(), &crate::home())
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct State {
    pub enabled: bool,
    /// `false` khi máy dùng hook riêng.
    pub builtin: bool,
    pub agents: Vec<AgentState>,
}

fn state_at(hook: &Path, marker: &Path, paths: &Paths) -> Option<State> {
    if hook.is_file() {
        return Some(State {
            enabled: !marker.exists(),
            builtin: false,
            agents: vec![],
        });
    }
    if !paths.helper.is_file() {
        return None;
    }
    let agents = hooks::agents(paths);
    (!agents.is_empty()).then(|| State {
        enabled: agents.iter().any(|a| a.installed),
        builtin: true,
        agents,
    })
}

fn set_marker(marker: &Path, enabled: bool) -> io::Result<()> {
    if enabled {
        return match fs::remove_file(marker) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
    }
    if let Some(dir) = marker.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(marker, "disabled\n")
}

fn set_at(
    hook: &Path,
    marker: &Path,
    paths: &Paths,
    enabled: bool,
    agents: &[Agent],
) -> io::Result<Vec<Failure>> {
    if hook.is_file() {
        set_marker(marker, enabled)?;
        // Dọn mục còn sót của app; lỗi ở bước dọn không làm hỏng công tắc.
        let _ = hooks::remove(paths);
        return Ok(vec![]);
    }
    Ok(if !enabled {
        hooks::remove(paths)
    } else if paths.helper.is_file() {
        hooks::install(paths, agents)
    } else {
        return Err(io::ErrorKind::NotFound.into());
    })
}

/// None khi không dùng được tính năng, giao diện sẽ ẩn nút.
pub fn state() -> Option<State> {
    state_at(&hook_path(), &marker(), &Paths::real())
}

pub fn status() -> Option<bool> {
    state().map(|s| s.enabled)
}

pub fn set(enabled: bool, agents: &[Agent]) -> io::Result<Vec<Failure>> {
    set_at(&hook_path(), &marker(), &Paths::real(), enabled, agents)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(home: &Path) -> Paths {
        let mut paths = Paths::new(home, None, None);
        paths.helper = home.join("agent-hook-v1");
        paths
    }

    fn enabled(hook: &Path, marker: &Path, paths: &Paths) -> Option<bool> {
        state_at(hook, marker, paths).map(|s| s.enabled)
    }

    #[test]
    fn marker_is_the_only_external_state() {
        let dir = tempfile::tempdir().unwrap();
        let hook = dir.path().join("quota_priority.py");
        let marker = dir.path().join("new/quota-anchor/priority.disabled");
        let paths = paths(dir.path());
        assert_eq!(enabled(&hook, &marker, &paths), None);
        fs::write(&hook, "").unwrap();
        assert_eq!(enabled(&hook, &marker, &paths), Some(true));
        set_at(&hook, &marker, &paths, true, &[]).unwrap();
        for _ in 0..2 {
            set_at(&hook, &marker, &paths, false, &[]).unwrap();
            assert_eq!(enabled(&hook, &marker, &paths), Some(false));
        }
        set_at(&hook, &marker, &paths, true, &[]).unwrap();
        assert_eq!(enabled(&hook, &marker, &paths), Some(true));
        // CLI hoặc người dùng tạo file rỗng cũng là tắt.
        fs::write(&marker, "").unwrap();
        assert_eq!(enabled(&hook, &marker, &paths), Some(false));
    }

    #[test]
    fn failed_write_keeps_real_state() {
        let dir = tempfile::tempdir().unwrap();
        let hook = dir.path().join("quota_priority.py");
        fs::write(&hook, "").unwrap();
        let paths = paths(dir.path());
        let blocked = dir.path().join("file");
        fs::write(&blocked, "").unwrap();
        let marker = blocked.join("priority.disabled");
        assert!(set_at(&hook, &marker, &paths, false, &[]).is_err());
        assert_eq!(enabled(&hook, &marker, &paths), Some(true));
        let marker = dir.path().join("priority.disabled");
        fs::create_dir(&marker).unwrap();
        assert!(set_at(&hook, &marker, &paths, true, &[]).is_err());
        assert_eq!(enabled(&hook, &marker, &paths), Some(false));
    }

    #[test]
    fn builtin_and_external_modes() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let hook = home.join(".claude/hooks/quota_priority.py");
        let marker = home.join("priority.disabled");
        let paths = paths(home);
        // Thiếu helper hoặc thiếu thư mục agent thì ẩn.
        fs::create_dir(home.join(".claude")).unwrap();
        assert_eq!(state_at(&hook, &marker, &paths), None);
        assert!(set_at(&hook, &marker, &paths, true, &[Agent::Claude]).is_err());
        assert!(!paths.file(Agent::Claude).exists());
        fs::write(&paths.helper, "").unwrap();
        fs::remove_dir(home.join(".claude")).unwrap();
        assert_eq!(state_at(&hook, &marker, &paths), None);

        fs::create_dir(home.join(".claude")).unwrap();
        fs::create_dir(home.join(".codex")).unwrap();
        // Mặc định tắt, chưa ghi gì trước khi người dùng xác nhận.
        let state = state_at(&hook, &marker, &paths).unwrap();
        assert!(state.builtin && !state.enabled);
        assert_eq!(state.agents.len(), 2);
        assert_eq!(state.agents[0].path, "~/.claude/settings.json");
        assert!(!paths.file(Agent::Claude).exists());
        assert_eq!(
            set_at(&hook, &marker, &paths, true, &[Agent::Codex, Agent::Antigravity]).unwrap(),
            vec![]
        );
        let state = state_at(&hook, &marker, &paths).unwrap();
        assert!(state.enabled);
        assert!(!state.agents[0].installed && state.agents[1].installed);
        assert!(!paths.file(Agent::Claude).exists());
        assert!(!home.join(".gemini").exists());
        // Marker chỉ dành cho hook riêng.
        fs::write(&marker, "").unwrap();
        assert_eq!(enabled(&hook, &marker, &paths), Some(true));

        // Hook riêng xuất hiện: chuyển sang external; đổi công tắc thì dọn mục của app.
        fs::create_dir(hook.parent().unwrap()).unwrap();
        fs::write(&hook, "").unwrap();
        let state = state_at(&hook, &marker, &paths).unwrap();
        assert!(!state.builtin && !state.enabled && state.agents.is_empty());
        set_at(&hook, &marker, &paths, true, &[]).unwrap();
        assert_eq!(enabled(&hook, &marker, &paths), Some(true));
        assert!(!hooks::installed(&paths, Agent::Codex));
    }

    #[test]
    fn hook_path_respects_claude_config_dir() {
        let dir = tempfile::tempdir().unwrap();
        let fake_home = dir.path().join("home");
        let custom_dir = dir.path().join("custom-claude");
        let hook = custom_dir.join("hooks/quota_priority.py");

        assert_eq!(
            hook_path_from(Some(custom_dir.as_os_str()), &fake_home),
            hook
        );
        assert_eq!(
            hook_path_from(Some(OsStr::new("")), &fake_home),
            fake_home.join(".claude/hooks/quota_priority.py")
        );
        assert_eq!(
            hook_path_from(None, &fake_home),
            fake_home.join(".claude/hooks/quota_priority.py")
        );
    }
}
