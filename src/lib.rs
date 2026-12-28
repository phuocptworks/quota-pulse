pub mod activity;
pub mod agent;
pub mod agent_hook;
pub mod alerts;
pub mod brief;
pub mod handoff;
pub mod history;
pub mod hooks;
pub mod priority;
pub mod providers;
pub mod reports;
pub mod weekly;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    pub id: String,
    pub percent_remaining: f64,
    pub resets_at: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub provider_label: String,
    pub windows: Vec<Limit>,
    pub error: Option<String>,
    pub stale: bool,
    #[serde(default)]
    pub quota_source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_sampled_at: Option<String>,
    pub activity: activity::Activity,
}
impl Provider {
    pub fn missing(label: &str, error: &str) -> Self {
        Self {
            provider_label: label.into(),
            windows: vec![],
            error: Some(error.into()),
            stale: true,
            quota_source: None,
            quota_sampled_at: None,
            activity: Default::default(),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub schema_version: u32,
    pub updated_at: String,
    pub provider_quotas: BTreeMap<String, Provider>,
    #[serde(default)]
    pub recent_sessions: Vec<activity::RecentSession>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub antigravity_session: Option<String>,
}
pub fn home() -> PathBuf {
    std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir)
}
pub fn max_snapshot_age_secs(refresh_interval_sec: u64) -> i64 {
    (refresh_interval_sec.clamp(60, 180) * 2 + 60) as i64
}
pub fn collect() -> Snapshot {
    let now = chrono::Utc::now();
    let claude_activity = activity::read("claude");
    let mut providers: BTreeMap<String, Provider> = BTreeMap::new();
    providers.insert("codex".into(), providers::codex::read());
    let (claude, api_time) = providers::claude::read_sample(&claude_activity, now);
    providers.insert("claude".into(), claude);
    let anti_session = read_settings()
        .enabled_providers
        .iter()
        .any(|id| id == "antigravity")
        .then(providers::antigravity::session_marker)
        .flatten();
    providers.insert("antigravity".into(), providers::antigravity::read());
    let anti_session = anti_session
        .filter(|before| providers::antigravity::session_marker().as_ref() == Some(before));
    let previous = read_snapshot();
    for (id, provider) in &mut providers {
        provider.activity = if id == "claude" {
            claude_activity.clone()
        } else {
            activity::read(id)
        };
        let sampled_at = if id == "claude" { api_time } else { None };
        let prior = previous.as_ref().filter(|snapshot| {
            id != "antigravity"
                || providers::antigravity::same_session(
                    snapshot.antigravity_session.as_deref(),
                    anti_session.as_deref(),
                )
        });
        activity::trend::record(id, provider, prior, now.timestamp(), sampled_at);
        if let Some(previous) = prior {
            provider.activity.temp_metrics.quota_burn_per_hour =
                activity::quota_rates(id, provider, previous, now);
            if !provider
                .activity
                .temp_metrics
                .quota_burn_per_hour
                .is_empty()
            {
                provider.activity.temp_metrics.quota_sample_seconds =
                    chrono::DateTime::parse_from_rfc3339(&previous.updated_at)
                        .ok()
                        .map(|at| (now - at.with_timezone(&chrono::Utc)).num_seconds() as u64);
            }
        }
    }
    Snapshot {
        schema_version: 1,
        updated_at: now.to_rfc3339(),
        provider_quotas: providers,
        recent_sessions: activity::recent_sessions(),
        antigravity_session: anti_session,
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub schema_version: u32,
    pub language: String,
    pub theme: String,
    pub appearance: String,
    pub dock_density: String,
    pub dock_monitor: String,
    /// Dạng hiển thị khi Dock ở cạnh trái hoặc phải: `dock`, `top` hoặc `bottom`.
    /// Bỏ trống khi người dùng chưa chọn, để đổi được mặc định ở bản sau.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side_dock: Option<String>,
    pub sync_dock_theme: bool,
    pub hover_preview: bool,
    pub privacy_mode: bool,
    pub usage_display: String,
    pub reset_display: String,
    pub unfocus_mode: String,
    pub pinned_providers: Vec<String>,
    pub enabled_providers: Vec<String>,
    pub split_dock: bool,
    pub quota_side: String,
    pub right_widget_mode: String,
    pub show_pacing: bool,
    pub show_prompt_preview: bool,
    pub show_dock_widget: bool,
    pub cold_risk_minutes: u64,
    pub warm_cache_percent: u8,
    pub cold_cache_percent: u8,
    pub context_warn_percent: u8,
    pub low_quota_percent: u8,
    pub refresh_interval_sec: u64,
    pub launch_at_login: bool,
}
impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: 1,
            language: "en".into(),
            theme: "obsidian".into(),
            appearance: "dark".into(),
            dock_density: "auto".into(),
            dock_monitor: "primary".into(),
            side_dock: None,
            sync_dock_theme: false,
            hover_preview: true,
            privacy_mode: false,
            usage_display: "left".into(),
            reset_display: "countdown".into(),
            unfocus_mode: "pinned".into(),
            pinned_providers: vec!["codex".into(), "claude".into()],
            enabled_providers: vec!["codex".into(), "claude".into(), "antigravity".into()],
            split_dock: true,
            quota_side: "left".into(),
            right_widget_mode: "activity".into(),
            show_pacing: true,
            show_prompt_preview: true,
            show_dock_widget: true,
            cold_risk_minutes: 5,
            warm_cache_percent: 75,
            cold_cache_percent: 40,
            context_warn_percent: 80,
            low_quota_percent: 20,
            refresh_interval_sec: 60,
            launch_at_login: false,
        }
    }
}
impl AppSettings {
    pub fn sanitized(mut self) -> Self {
        self.schema_version = 1;
        if !matches!(self.language.as_str(), "en" | "vi") {
            self.language = "en".into();
        }
        if self.theme == "paper" {
            self.theme = "obsidian".into();
            self.appearance = "light".into();
        }
        if !matches!(self.appearance.as_str(), "light" | "dark" | "system") {
            self.appearance = "dark".into();
        }
        if !matches!(self.theme.as_str(), "obsidian" | "warm" | "blue") {
            self.theme = "obsidian".into();
        }
        if !matches!(
            self.dock_density.as_str(),
            "auto" | "full" | "compact" | "minimal"
        ) {
            self.dock_density = "auto".into();
        }
        if !matches!(self.dock_monitor.as_str(), "primary" | "focus")
            && !self
                .dock_monitor
                .parse::<u8>()
                .is_ok_and(|v| v > 0 && v.to_string() == self.dock_monitor)
        {
            self.dock_monitor = "primary".into();
        }
        self.side_dock = self
            .side_dock
            .filter(|v| matches!(v.as_str(), "dock" | "top" | "bottom"));
        if !matches!(self.usage_display.as_str(), "left" | "used") {
            self.usage_display = "left".into();
        }
        if !matches!(self.reset_display.as_str(), "countdown" | "clock") {
            self.reset_display = "countdown".into();
        }
        if !matches!(self.unfocus_mode.as_str(), "pinned" | "collapse" | "last") {
            self.unfocus_mode = "pinned".into();
        }
        if !matches!(self.quota_side.as_str(), "left" | "right") {
            self.quota_side = "left".into();
        }
        if !matches!(self.right_widget_mode.as_str(), "activity" | "temp") {
            self.right_widget_mode = "activity".into();
        }
        self.cold_risk_minutes = self.cold_risk_minutes.clamp(1, 1440);
        self.warm_cache_percent = self.warm_cache_percent.clamp(1, 100);
        self.cold_cache_percent = self
            .cold_cache_percent
            .min(self.warm_cache_percent.saturating_sub(1));
        self.context_warn_percent = self.context_warn_percent.clamp(10, 100);
        self.low_quota_percent = self.low_quota_percent.clamp(1, 90);
        self.refresh_interval_sec = match self.refresh_interval_sec {
            120 => 120,
            180 => 180,
            _ => 60,
        };
        let valid_ids = ["codex", "claude", "antigravity"];
        let clean_list = |items: Vec<String>| -> Vec<String> {
            let mut out = Vec::new();
            for item in items {
                if valid_ids.contains(&item.as_str()) && !out.contains(&item) {
                    out.push(item);
                }
            }
            out
        };
        self.enabled_providers = clean_list(self.enabled_providers);
        if self.enabled_providers.is_empty() {
            self.enabled_providers = vec!["codex".into(), "claude".into(), "antigravity".into()];
        }
        self.pinned_providers = clean_list(self.pinned_providers)
            .into_iter()
            .filter(|id| self.enabled_providers.contains(id))
            .collect();
        if self.pinned_providers.is_empty() {
            self.pinned_providers = vec![self.enabled_providers[0].clone()];
        }
        self
    }
}
pub fn settings_path() -> PathBuf {
    std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home().join(".config"))
        .join("quota-pulse/settings.json")
}
pub fn read_settings() -> AppSettings {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(settings_path()) else {
        return AppSettings::default();
    };
    if file.metadata().map(|m| m.len() > 64 * 1024).unwrap_or(true) {
        return AppSettings::default();
    }
    serde_json::from_reader::<_, AppSettings>(file.take(64 * 1024))
        .map(AppSettings::sanitized)
        .unwrap_or_default()
}
pub fn write_settings(settings: &AppSettings) -> std::io::Result<AppSettings> {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    let clean = settings.clone().sanitized();
    let path = settings_path();
    let dir = path.parent().unwrap();
    std::fs::create_dir_all(dir)?;
    let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer_pretty(&mut file, &clean)?;
    file.flush()?;
    file.persist(path).map_err(|e| e.error)?;
    Ok(clean)
}
pub fn snapshot_path() -> PathBuf {
    std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home().join(".cache"))
        .join("quota-pulse/snapshot.json")
}
pub fn publish(snapshot: &Snapshot) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::fd::AsRawFd;
    let current = chrono::DateTime::parse_from_rfc3339(&snapshot.updated_at).map_err(|_| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "timestamp snapshot không hợp lệ",
        )
    })?;
    let path = snapshot_path();
    let dir = path.parent().unwrap();
    std::fs::create_dir_all(dir)?;
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    }
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path.with_extension("lock"))?;
    unsafe extern "C" {
        fn flock(fd: i32, operation: i32) -> i32;
    }
    // Linux flock nhả khóa khi file đóng, kể cả process bị dừng bất ngờ.
    if unsafe { flock(lock.as_raw_fd(), 2 | 4) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    if let Some(old) = read_snapshot() {
        let previous = chrono::DateTime::parse_from_rfc3339(&old.updated_at).ok();
        if previous.is_some_and(|previous| current <= previous) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::WouldBlock,
                "snapshot không mới hơn cache",
            ));
        }
    }
    let mut file = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    serde_json::to_writer(&mut file, snapshot)?;
    file.flush()?;
    file.persist(path).map_err(|e| e.error)?;
    Ok(())
}
pub fn read_snapshot() -> Option<Snapshot> {
    read_snapshot_at(&snapshot_path())
}
pub fn read_snapshot_at(path: &std::path::Path) -> Option<Snapshot> {
    use std::io::Read;
    let file = std::fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > 1024 * 1024 {
        return None;
    }
    serde_json::from_reader(file.take(1024 * 1024)).ok()
}
