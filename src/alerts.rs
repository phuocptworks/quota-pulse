//! Chỉ tiến trình --watch xét cảnh báo. Popup đọc lịch sử và lưu tùy chọn riêng.
pub mod delivery;
use crate::{AppSettings, Snapshot};
use chrono::{DateTime, Datelike, Local, Timelike};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::PathBuf};

#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Off,
    Hours,
    All,
}

/// Lịch của một thứ. Giữ `start` và `end` ở mọi chế độ để đổi qua lại không mất giờ.
#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
struct Day {
    mode: Mode,
    start: u16,
    end: u16,
}

const QUIET_START: u16 = 22 * 60;
const QUIET_END: u16 = 7 * 60;

/// Bốn trường của bản 0.1.7-rc.3 trở về trước, chỉ đọc để chuyển đổi.
#[derive(Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Legacy {
    quiet: bool,
    quiet_start: u16,
    quiet_end: u16,
    quiet_days: Vec<u8>,
}

impl Default for Legacy {
    fn default() -> Self {
        Self {
            quiet: false,
            quiet_start: QUIET_START,
            quiet_end: QUIET_END,
            quiet_days: vec![],
        }
    }
}

impl Legacy {
    fn migrate(&self) -> (bool, Vec<Day>) {
        let (start, end) = if self.quiet_start == self.quiet_end {
            (QUIET_START, QUIET_END)
        } else {
            (self.quiet_start, self.quiet_end)
        };
        // Chỉ có ngày yên lặng thì các ngày còn lại phải tắt, không được tự im theo giờ.
        let days_only = !self.quiet && self.quiet_days.iter().any(|&d| d < 7);
        let other = if days_only { Mode::Off } else { Mode::Hours };
        let schedule = (0..7)
            .map(|day| Day {
                mode: if self.quiet_days.contains(&day) {
                    Mode::All
                } else {
                    other
                },
                start,
                end,
            })
            .collect();
        (self.quiet || days_only, schedule)
    }
}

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
    surplus: bool,
    low: u8,
    critical: u8,
    windows: Vec<String>,
    cooldown: u16,
    quiet: bool,
    /// Đúng 7 phần tử, 0 là thứ Hai và 6 là Chủ nhật.
    quiet_schedule: Vec<Day>,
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
            surplus: false,
            low: 20,
            critical: 5,
            cooldown: 30,
            quiet: false,
            quiet_schedule: vec![
                Day {
                    mode: Mode::Hours,
                    start: QUIET_START,
                    end: QUIET_END,
                };
                7
            ],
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
            || self.daily_at >= 1440
            || self.quiet_schedule.len() != 7
            || self.quiet_schedule.iter().any(|d| {
                d.start >= 1440
                    || d.end >= 1440
                    || self.quiet && d.mode == Mode::Hours && d.start == d.end
            })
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
    /// File chưa có `quietSchedule` thì dựng lịch từ các trường cũ. Không ghi lại file.
    fn parse(bytes: &[u8]) -> Result<Self, &'static str> {
        let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "config")?;
        let mut prefs = Self::deserialize(&value).map_err(|_| "config")?;
        if value.get("quietSchedule").is_none() {
            let old = Legacy::deserialize(&value).map_err(|_| "config")?;
            (prefs.quiet, prefs.quiet_schedule) = old.migrate();
        }
        Ok(prefs)
    }
    pub fn read() -> Result<Self, &'static str> {
        let prefs = match fs::read(crate::settings_path().with_file_name("alerts.json")) {
            Ok(bytes) => Self::parse(&bytes)?,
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
    /// `day` 0 là thứ Hai. Khoảng qua đêm thuộc về ngày bắt đầu.
    fn muted(&self, day: usize, m: u16) -> bool {
        if !self.quiet || self.quiet_schedule.len() != 7 {
            return false;
        }
        let today = self.quiet_schedule[day % 7];
        let before = self.quiet_schedule[(day + 6) % 7];
        let tail = |d: Day| d.start > d.end && m < d.end;
        let tonight = if today.start < today.end {
            (today.start..today.end).contains(&m)
        } else {
            today.start > today.end && m >= today.start
        };
        today.mode == Mode::All
            || today.mode == Mode::Hours && tonight
            || before.mode == Mode::Hours && tail(before)
            // Sau ngày im cả ngày, phần rạng sáng của lịch hôm nay vẫn im qua nửa đêm.
            || before.mode == Mode::All && today.mode == Mode::Hours && tail(today)
    }
    fn muted_at(&self, at: &DateTime<Local>) -> bool {
        self.muted(
            at.weekday().num_days_from_monday() as usize,
            (at.hour() * 60 + at.minute()) as u16,
        )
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
    #[serde(default)]
    reset_conflict_since: Option<i64>,
    samples: Vec<(i64, f64)>,
    #[serde(default)]
    recovered: Vec<String>,
    sent: BTreeMap<String, u8>,
    #[serde(default)]
    surplus_active: bool,
    #[serde(default)]
    surplus_sent: Vec<String>,
}
enum ResetCheck {
    Normal,
    Quarantined,
    Switched,
}
impl Window {
    // Giữ mốc reset lùi trong CONFLICT_TIMEOUT_SECS như weekly.rs để tránh nhiễu chu kỳ cũ.
    fn check_backwards_reset(&mut self, now: i64, reset: Option<i64>) -> ResetCheck {
        if let (Some(prev), Some(cur)) = (self.reset, reset) {
            if cur < prev.saturating_sub(crate::weekly::RESET_JITTER_SECS) && prev > now {
                let since = *self.reset_conflict_since.get_or_insert(now);
                if now - since < crate::weekly::CONFLICT_TIMEOUT_SECS {
                    return ResetCheck::Quarantined;
                }
                self.reset_conflict_since = None;
                return ResetCheck::Switched;
            }
        }
        self.reset_conflict_since = None;
        ResetCheck::Normal
    }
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
        send: impl FnMut(&str, &str) -> Result<(), &'static str>,
    ) {
        self.tick_with_priority(snapshot, app, cfg, at, true, send);
    }
    fn tick_with_priority(
        &mut self,
        snapshot: &Snapshot,
        app: &AppSettings,
        cfg: &Preferences,
        at: DateTime<Local>,
        relaxed: bool,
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
        let mut surplus_events = Vec::new();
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
                let reset_check = window.check_backwards_reset(now, reset);
                if matches!(reset_check, ResetCheck::Quarantined) {
                    continue;
                }
                let prev_reset = window.reset;
                let observed = window.observe(now, left, reset);
                if w.id == "weekly" {
                    if matches!(reset_check, ResetCheck::Switched)
                        || prev_reset
                            .zip(reset)
                            .is_some_and(|(old, new)| new > old + crate::weekly::RESET_JITTER_SECS)
                    {
                        window.surplus_active = false;
                        window.surplus_sent.clear();
                    }
                    let excess = reset.and_then(|end| {
                        crate::weekly::surplus(window.surplus_active, left, end, now, relaxed)
                    });
                    window.surplus_active = excess.is_some();
                    if let (true, Some(ex), Some(end)) = (cfg.surplus, excess, reset) {
                        let line = if vi {
                            format!(
                                "Quota tuần đang dư · {name} · Dư {:.0}% · Cấp lại {}",
                                ex.round(),
                                clock(end)
                            )
                        } else {
                            format!(
                                "Weekly surplus · {name} · {:.0}% spare · Reset {}",
                                ex.round(),
                                clock(end)
                            )
                        };
                        surplus_events.push((key.clone(), line));
                    }
                }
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
        if cfg.muted_at(&at) {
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
            let pending_surplus: Vec<_> = surplus_events
                .iter()
                .filter(|(key, _)| !self.windows[key].surplus_sent.iter().any(|ch| ch == channel))
                .collect();
            if pending.is_empty() && pending_surplus.is_empty() && !daily && finished.is_empty() {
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
            lines.extend(pending_surplus.iter().map(|e| e.1.clone()));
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
            for (key, _) in pending_surplus {
                self.windows
                    .get_mut(key)
                    .unwrap()
                    .surplus_sent
                    .push(channel.into());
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
    let relaxed = crate::priority::status() == Some(true);
    locked(|state| {
        state.tick_with_priority(
            snapshot,
            &crate::read_settings(),
            &cfg,
            Local::now(),
            relaxed,
            delivery::send,
        );
        Ok(())
    })
}

#[cfg(test)]
mod tests;
