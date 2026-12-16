//! Chỉ tiến trình --watch xét cảnh báo. Popup đọc lịch sử và lưu tùy chọn riêng.
pub mod delivery;
use crate::{AppSettings, Snapshot};
use chrono::{DateTime, Local, Timelike};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::PathBuf};

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    pub desktop: bool,
    pub telegram: bool,
    dock: bool,
    forecast: bool,
    agent_done: bool,
    exhausted: bool,
    recovery: bool,
    low: u8,
    critical: u8,
    windows: Vec<String>,
    cooldown: u16,
    quiet: bool,
    quiet_start: u16,
    quiet_end: u16,
    daily: bool,
    daily_at: u16,
    pub language: String,
}

const PROVIDERS: [(&str, &str); 3] = [
    ("codex", "Codex"),
    ("claude", "Claude"),
    ("antigravity", "Antigravity"),
];

impl Default for Preferences {
    fn default() -> Self {
        Self {
            desktop: true,
            telegram: false,
            dock: true,
            forecast: true,
            agent_done: false,
            exhausted: true,
            recovery: true,
            low: 20,
            critical: 5,
            cooldown: 30,
            quiet: false,
            quiet_start: 22 * 60,
            quiet_end: 7 * 60,
            daily: false,
            daily_at: 18 * 60,
            language: "auto".into(),
            windows: PROVIDERS
                .iter()
                .flat_map(|(id, _)| [format!("{id}/session"), format!("{id}/weekly")])
                .collect(),
        }
    }
}

impl Preferences {
    fn validate(&self) -> Result<(), &'static str> {
        if !(2..=90).contains(&self.low)
            || self.critical == 0
            || self.critical >= self.low
            || !(1..=1440).contains(&self.cooldown)
            || self.quiet_start >= 1440
            || self.quiet_end >= 1440
            || self.daily_at >= 1440
            || self.quiet && self.quiet_start == self.quiet_end
            || !matches!(self.language.as_str(), "auto" | "en" | "vi")
            || self
                .windows
                .iter()
                .any(|w| !Self::default().windows.contains(w))
        {
            return Err("range");
        }
        Ok(())
    }
    pub fn read() -> Result<Self, &'static str> {
        let prefs = match fs::read(crate::settings_path().with_file_name("alerts.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "config")?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let low = crate::read_settings().low_quota_percent.max(2);
                Self {
                    low,
                    critical: 5.min(low - 1),
                    ..Self::default()
                }
            }
            Err(_) => return Err("config"),
        };
        prefs.validate()?;
        Ok(prefs)
    }
    pub fn save(&self) -> Result<(), &'static str> {
        self.validate()?;
        write(crate::settings_path().with_file_name("alerts.json"), self)
    }
    fn muted(&self, m: u16) -> bool {
        self.quiet
            && if self.quiet_start < self.quiet_end {
                (self.quiet_start..self.quiet_end).contains(&m)
            } else {
                m >= self.quiet_start || m < self.quiet_end
            }
    }
    fn vi(&self, app: &AppSettings) -> bool {
        self.language == "vi" || self.language == "auto" && app.language == "vi"
    }
}

fn write(path: PathBuf, value: &impl Serialize) -> Result<(), &'static str> {
    let dir = path.parent().unwrap();
    fs::create_dir_all(dir).map_err(|_| "disk")?;
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|_| "disk")?;
    serde_json::to_writer_pretty(&mut file, value).map_err(|_| "disk")?;
    file.persist(path).map_err(|_| "disk")?;
    Ok(())
}

#[derive(Default, Serialize, Deserialize)]
struct Window {
    reset: Option<i64>,
    samples: Vec<(i64, f64)>,
    #[serde(default)]
    recovered: Vec<String>,
    sent: BTreeMap<String, u8>,
}
impl Window {
    fn observe(&mut self, now: i64, left: f64, reset: Option<i64>) -> Option<i64> {
        let prev = self.samples.last().copied();
        let advanced = self
            .reset
            .is_some_and(|old| old <= now && reset.is_none_or(|r| r > old));
        let refill = prev.is_some_and(|(_, p)| {
            left > p && (advanced || left >= 99.0 && p < 95.0 && self.reset.is_none())
        });
        if advanced || refill {
            *self = Self {
                recovered: if refill {
                    self.sent.keys().cloned().collect()
                } else {
                    vec![]
                },
                ..Self::default()
            };
        }
        if prev.is_some_and(|(t, p)| now - t > 480 || now <= t || left > p)
            || self
                .reset
                .zip(reset)
                .is_some_and(|(a, b)| a.abs_diff(b) > 120)
        {
            self.samples.clear();
        }
        self.reset = reset.or(self.reset);
        self.samples.retain(|(t, _)| now - *t <= 1800);
        self.samples.push((now, left));
        let end = crate::activity::trend::estimate(&self.samples, reset)?;
        (end < reset?).then_some(end - now)
    }
}

#[derive(Serialize, Deserialize)]
pub struct Entry {
    at: i64,
    channel: String,
    text: String,
    error: Option<String>,
}
#[derive(Default, Serialize, Deserialize)]
struct State {
    #[serde(default)]
    last_agent_check: Option<i64>,
    windows: BTreeMap<String, Window>,
    daily: BTreeMap<String, String>,
    retry_after: BTreeMap<String, (i64, u8)>,
    history: Vec<Entry>,
}

fn state_path() -> PathBuf {
    std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::home().join(".local/state"))
        .join("quota-pulse/alerts.json")
}
fn read_state() -> Result<State, &'static str> {
    match fs::read(state_path()) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "disk"),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(State::default()),
        Err(_) => Err("disk"),
    }
}
pub fn history() -> Result<Vec<Entry>, &'static str> {
    Ok(read_state()?.history)
}
fn locked<T>(f: impl FnOnce(&mut State) -> Result<T, &'static str>) -> Result<T, &'static str> {
    let path = state_path();
    fs::create_dir_all(path.parent().unwrap()).map_err(|_| "disk")?;
    let guard = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(path.with_extension("lock"))
        .map_err(|_| "disk")?;
    guard.try_lock().map_err(|_| "busy")?;
    let mut state = read_state()?;
    let out = f(&mut state);
    write(path, &state)?;
    out
}

pub fn test(channel: &str) -> Result<(), &'static str> {
    let vi = Preferences::read()?.vi(&crate::read_settings());
    let text = if vi {
        "Tin nhắn kiểm tra. Kênh thông báo đã hoạt động."
    } else {
        "Test notification. This channel is working."
    };
    locked(|s| s.deliver(Local::now().timestamp(), channel, text, delivery::send))
}

fn clock(sec: i64) -> String {
    DateTime::from_timestamp(sec, 0)
        .unwrap()
        .with_timezone(&Local)
        .format("%d/%m %H:%M")
        .to_string()
}
impl State {
    fn deliver(
        &mut self,
        now: i64,
        channel: &str,
        text: &str,
        send: impl FnOnce(&str, &str) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        let result = send(channel, text);
        self.history.insert(
            0,
            Entry {
                at: now,
                channel: channel.into(),
                text: text.into(),
                error: result.err().map(String::from),
            },
        );
        self.history.truncate(50);
        result
    }
    fn tick(
        &mut self,
        snapshot: &Snapshot,
        app: &AppSettings,
        cfg: &Preferences,
        at: DateTime<Local>,
        mut send: impl FnMut(&str, &str) -> Result<(), &'static str>,
    ) {
        let now = at.timestamp();
        let Ok(updated) = DateTime::parse_from_rfc3339(&snapshot.updated_at) else {
            return;
        };
        if snapshot.schema_version != 1
            || !(0..=crate::max_snapshot_age_secs(app.refresh_interval_sec))
                .contains(&(now - updated.timestamp()))
        {
            return;
        }
        let minute = (at.hour() * 60 + at.minute()) as u16;
        let day = at.date_naive().to_string();
        let vi = cfg.vi(app);
        let tr = |en: &'static str, vn: &'static str| if vi { vn } else { en };
        let mut events = Vec::new();
        let mut digest = Vec::new();
        for (id, name) in PROVIDERS {
            let Some(p) = snapshot.provider_quotas.get(id) else {
                continue;
            };
            if p.stale || p.error.is_some() || !app.enabled_providers.iter().any(|v| v == id) {
                continue;
            }
            for w in &p.windows {
                let key = format!("{id}/{}", w.id);
                let left = w.percent_remaining;
                if !cfg.windows.contains(&key) || !(0.0..=100.0).contains(&left) {
                    continue;
                }
                let reset = match &w.resets_at {
                    Some(s) => match DateTime::parse_from_rfc3339(s) {
                        Ok(t) if t.timestamp() > now => Some(t.timestamp()),
                        _ => continue,
                    },
                    None => None,
                };
                let window = self.windows.entry(key.clone()).or_default();
                let observed = window.observe(now, left, reset);
                let eta = match p.activity.temp_metrics.quota_trends.get(&w.id) {
                    Some(trend) => trend
                        .depletes_at
                        .filter(|&t| t > now && reset.is_some_and(|r| t < r))
                        .map(|t| t - now),
                    None => observed,
                };
                let period = if w.id == "session" {
                    tr("Session", "Phiên")
                } else {
                    tr("Weekly", "Tuần")
                };
                let label = format!("{name} · {period} · {} {left:.1}%", tr("Remaining", "Còn"));
                digest.push(label.clone());
                let (rank, title) = if left == 0.0 {
                    if !cfg.exhausted {
                        continue;
                    }
                    (5, tr("Quota exhausted", "Đã hết quota"))
                } else if left <= cfg.critical as f64 {
                    (4, tr("Critical", "Sắp hết quota"))
                } else if left <= cfg.low as f64 {
                    (3, tr("Low quota", "Quota thấp"))
                } else if cfg.forecast && eta.is_some() {
                    (
                        2,
                        tr("May run out before reset", "Có thể hết trước khi cấp lại"),
                    )
                } else if cfg.recovery && !window.recovered.is_empty() {
                    (1, tr("Quota restored", "Đã cấp lại quota"))
                } else {
                    continue;
                };
                let mut line = format!("{title} · {label}");
                if cfg.forecast {
                    if let (Some(seconds), Some(end)) = (eta, reset) {
                        let cut = (100.0 * (1.0 - seconds as f64 / (end - now) as f64))
                            .ceil()
                            .clamp(1.0, 100.0);
                        line.push_str(&format!(
                            "\n{} {} · {} {cut:.0}%",
                            tr("Estimated depletion", "Dự kiến hết"),
                            clock(now + seconds),
                            tr("Reduce pace by", "Giảm tốc độ dùng")
                        ));
                    }
                }
                if let Some(end) = reset {
                    line.push_str(&format!(" · {} {}", tr("Reset", "Cấp lại"), clock(end)));
                }
                events.push((key, rank, line));
            }
        }
        // Mốc của lần lấy mẫu trước, tránh phát lại các phiên cũ sau khi mở app.
        let until = updated.timestamp_millis();
        let last = self.last_agent_check;
        self.last_agent_check = cfg.agent_done.then_some(until);
        let mut finished = Vec::new();
        if let Some(since) = last.filter(|t| {
            cfg.agent_done
                && (1..=crate::max_snapshot_age_secs(app.refresh_interval_sec) * 1000)
                    .contains(&(until - t))
        }) {
            for (id, name) in PROVIDERS {
                if !app.enabled_providers.iter().any(|v| v == id) {
                    continue;
                }
                let count = snapshot
                    .recent_sessions
                    .iter()
                    .filter(|s| {
                        s.provider == id && s.completed_at.is_some_and(|t| t > since && t <= until)
                    })
                    .count();
                if count > 0 {
                    finished.push(if vi {
                        format!("{name} · {count} phiên vừa trả lời xong")
                    } else if count == 1 {
                        format!("{name} · 1 session finished a turn")
                    } else {
                        format!("{name} · {count} sessions finished a turn")
                    });
                }
            }
        }
        if cfg.muted(minute) {
            return;
        }
        for (channel, active) in [("desktop", cfg.desktop), ("telegram", cfg.telegram)] {
            if !active {
                continue;
            }
            let daily = cfg.daily
                && !digest.is_empty()
                && minute >= cfg.daily_at
                && self.daily.get(channel) != Some(&day);
            let pending: Vec<_> = events
                .iter()
                .filter(|(key, rank, _)| {
                    let w = &self.windows[key];
                    (*rank != 1 || w.recovered.iter().any(|ch| ch == channel))
                        && w.sent.get(channel).copied().unwrap_or(0) < *rank
                })
                .collect();
            if pending.is_empty() && !daily && finished.is_empty() {
                continue;
            }
            let level = pending.iter().map(|e| e.1).max().unwrap_or(0);
            if self
                .retry_after
                .get(channel)
                .is_some_and(|&(until, rank)| until > now && level <= rank)
            {
                continue;
            }
            let mut lines: Vec<_> = pending.iter().map(|e| e.2.clone()).collect();
            lines.extend(finished.iter().cloned());
            if daily {
                lines.push(format!(
                    "{}\n{}",
                    tr("Daily quota", "Tổng hợp trong ngày"),
                    digest.join("\n")
                ));
            }
            if self
                .deliver(now, channel, &lines.join("\n\n"), &mut send)
                .is_err()
            {
                self.retry_after
                    .insert(channel.into(), (now + 60 * cfg.cooldown as i64, level));
                continue;
            }
            self.retry_after.remove(channel);
            for (key, rank, _) in pending {
                self.windows
                    .get_mut(key)
                    .unwrap()
                    .sent
                    .insert(channel.into(), *rank);
            }
            if daily {
                self.daily.insert(channel.into(), day.clone());
            }
        }
    }
}

pub fn process(snapshot: &Snapshot) -> Result<(), &'static str> {
    let cfg = Preferences::read()?;
    if !cfg.desktop && !cfg.telegram {
        return Ok(());
    }
    locked(|state| {
        state.tick(
            snapshot,
            &crate::read_settings(),
            &cfg,
            Local::now(),
            delivery::send,
        );
        Ok(())
    })
}

#[cfg(test)]
mod tests;
