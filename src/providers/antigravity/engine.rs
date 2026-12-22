//! Dùng chung cho --watch và --snapshot. Không chạy lại ngoài môi trường cô lập.
use super::{parse, resolve_agy_binary, MAX_STDOUT_BYTES, TIMEOUT};
use crate::Limit;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Failure {
    Disabled,
    Missing,
    Isolation,
    Busy,
    Timeout,
    Oversize,
    Invalid,
    Verify,
    Rate,
    Network,
    Other,
    Changed,
}
impl Failure {
    pub(super) fn message(self) -> &'static str {
        match self {
            Self::Disabled => "đã tắt nguồn Antigravity",
            Self::Missing => "không tìm thấy CLI agy",
            Self::Isolation => "không thể cô lập MCP, kiểm tra Bubblewrap và quyền namespace",
            Self::Busy => "không thể phối hợp lượt đọc quota Anti",
            Self::Timeout => "agy /usage quá thời gian chờ",
            Self::Oversize => "đầu ra agy vượt giới hạn kích thước",
            Self::Invalid => "dữ liệu quota Anti không hợp lệ",
            Self::Verify => "cần xác minh tài khoản trong Antigravity",
            Self::Rate => "Anti giới hạn lượt gọi, sẽ tự thử lại",
            Self::Network => "lỗi kết nối Anti, sẽ tự thử lại",
            Self::Changed => "phiên Anti vừa thay đổi, chờ mẫu mới",
            Self::Other => "agy /usage thoát lỗi hoặc chưa đăng nhập",
        }
    }
}
type Sample = Result<Vec<Limit>, Failure>;

fn marker() -> Option<SystemTime> {
    fs::metadata(crate::home().join(".gemini/antigravity-unified-session"))
        .ok()?
        .modified()
        .ok()
}
pub(crate) fn session_marker() -> Option<String> {
    let path = crate::home().join(".gemini/antigravity-unified-session");
    match fs::metadata(path) {
        Ok(meta) => meta.modified().ok().map(|m| format!("mtime:{}", nanos(m))),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Some("missing".into()),
        Err(_) => None,
    }
}
pub(crate) fn same_session(previous: Option<&str>, current: Option<&str>) -> bool {
    matches!((previous, current), (Some(a), Some(b)) if a == b)
}
fn nanos(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos() as u64
}

#[derive(Serialize, Deserialize)]
struct Record {
    session: Option<u64>,
    finished: u64,
    retries: u8,
    delay: u64,
    result: Sample,
}
fn cooldown(reason: Option<Failure>, attempt: u8, hint: Option<u64>) -> u64 {
    match reason {
        Some(Failure::Verify) => 900,
        // Mất mạng thường lộ ra dưới dạng Timeout: thử lại mỗi vòng trong khoảng 5 phút đầu,
        // sau đó giãn ra nhưng không quá 240 giây để vẫn hồi phục sớm khi có mạng lại.
        Some(Failure::Timeout) if attempt < 4 => 55,
        Some(Failure::Timeout) => 240,
        Some(Failure::Rate | Failure::Network) => (120u64 << attempt.min(4))
            .min(1800)
            .max(hint.unwrap_or(0).min(86400)),
        _ => 0,
    }
}
fn load(path: &Path) -> Option<Record> {
    let f = File::open(path).ok()?;
    serde_json::from_reader(f.take(8192)).ok()
}
fn save(path: &Path, r: &Record) -> io::Result<()> {
    let mut f = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    serde_json::to_writer(&mut f, r)?;
    f.flush()?;
    f.persist(path)?;
    Ok(())
}
pub(super) fn sample() -> Sample {
    let enabled = crate::read_settings()
        .enabled_providers
        .iter()
        .any(|v| v == "antigravity");
    let dir = crate::snapshot_path().with_file_name("antigravity");
    coordinated(&dir, enabled, marker, || {
        let Some(bin) = resolve_agy_binary() else {
            return (Err(Failure::Missing), None);
        };
        run(&bin, &crate::home(), TIMEOUT)
    })
}

// Chỉ chia sẻ mẫu thành công với yêu cầu đã bắt đầu trước khi lấy xong mẫu đó.
fn coordinated(
    dir: &Path,
    enabled: bool,
    session: impl Fn() -> Option<SystemTime>,
    fetch: impl FnOnce() -> (Sample, Option<u64>),
) -> Sample {
    let start = Instant::now();
    let requested = nanos(SystemTime::now());
    let path = dir.join("sample.json");
    if !enabled && !dir.exists() {
        return Err(Failure::Disabled);
    }
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
        .map_err(|_| Failure::Busy)?;
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(dir.join("lock"))
        .map_err(|_| Failure::Busy)?;
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(fs::TryLockError::WouldBlock) if start.elapsed() < TIMEOUT => {
                std::thread::sleep(Duration::from_millis(25))
            }
            _ => return Err(Failure::Busy),
        }
    }
    if !enabled {
        let _ = fs::remove_file(path);
        return Err(Failure::Disabled);
    }
    let epoch = session().map(nanos);
    let now = nanos(SystemTime::now());
    let old = load(&path).filter(|r| r.session == epoch && r.finished <= now);
    if let Some(r) = &old {
        let age = now - r.finished;
        if (r.finished >= requested && age <= TIMEOUT.as_nanos() as u64)
            || (r.result.is_err() && age / 1_000_000_000 < r.delay.min(86400))
        {
            return r.result.clone();
        }
    }
    let (mut result, hint) = fetch();
    if session().map(nanos) != epoch {
        result = Err(Failure::Changed)
    }
    let reason = result.as_ref().err().copied();
    let retries = old
        .filter(|r| reason.is_some() && r.result.as_ref().err().copied() == reason)
        .map_or(0, |r| r.retries.saturating_add(1));
    let record = Record {
        session: epoch,
        finished: nanos(SystemTime::now()),
        retries,
        delay: cooldown(reason, retries, hint),
        result,
    };
    save(&path, &record).map_err(|_| Failure::Busy)?;
    record.result
}

fn classify(bytes: &[u8]) -> (Failure, Option<u64>) {
    let s = String::from_utf8_lossy(bytes).to_ascii_lowercase();
    if s.contains("validation_required") || s.contains("verify your account to continue") {
        return (Failure::Verify, None);
    }
    let status_429 = s.lines().any(|line| {
        let line = line.trim();
        line == "429"
            || line.starts_with("429 ")
            || [
                "http 429",
                "http/1.1 429",
                "http/2 429",
                "status: 429",
                "status 429",
                "code: 429",
                "code 429",
            ]
            .iter()
            .any(|prefix| {
                line.match_indices(prefix).any(|(at, _)| {
                    (at == 0 || line[..at].ends_with([' ', ':']))
                        && line[at + prefix.len()..]
                            .chars()
                            .next()
                            .is_none_or(|c| !c.is_ascii_alphanumeric() && c != '.')
                })
            })
    }) || serde_json::from_slice::<serde_json::Value>(bytes)
        .ok()
        .is_some_and(|v| {
            [
                "/code",
                "/status",
                "/status_code",
                "/error/code",
                "/error/status",
            ]
            .iter()
            .any(|key| {
                v.pointer(key)
                    .is_some_and(|v| v.as_u64() == Some(429) || v.as_str() == Some("429"))
            })
        });
    if status_429 || s.contains("too many requests") || s.contains("rate_limit_exceeded") {
        let hint = s
            .lines()
            .find_map(|l| l.trim().strip_prefix("retry-after:")?.trim().parse().ok());
        return (Failure::Rate, hint);
    }
    if [
        "connection refused",
        "connection reset",
        "network is unreachable",
        "timed out",
        "no such host",
        "temporary failure in name resolution",
    ]
    .iter()
    .any(|m| s.contains(m))
    {
        return (Failure::Network, None);
    }
    if s.starts_with("bwrap:") {
        return (Failure::Isolation, None);
    }
    (Failure::Other, None)
}

fn run(bin: &Path, home: &Path, timeout: Duration) -> (Sample, Option<u64>) {
    run_with_sandbox(bin, home, timeout, Path::new("/usr/bin/bwrap"))
}

fn run_with_sandbox(
    bin: &Path,
    home: &Path,
    timeout: Duration,
    sandbox: &Path,
) -> (Sample, Option<u64>) {
    let mut retry = None;
    let result = (|| {
        let work = tempfile::tempdir().map_err(|_| Failure::Isolation)?;
        let config = home.join(".gemini/config");
        let bin = bin.canonicalize().map_err(|_| Failure::Missing)?;
        if !home.is_absolute() || !home.join(".gemini").is_dir() {
            return Err(Failure::Isolation);
        }
        let mut cmd = Command::new(sandbox);
        cmd.args([
            "--die-with-parent",
            "--unshare-pid",
            "--bind",
            "/",
            "/",
            "--dev",
            "/dev",
            "--proc",
            "/proc",
            "--tmpfs",
        ])
        .arg(config)
        .arg("--chdir")
        .arg(work.path())
        .arg("--")
        .arg(bin)
        .args(["-p", "/usage", "--output-format", "json"])
        .env("HOME", home)
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .env("BROWSER", "/bin/false")
        .env_remove("ANTIGRAVITY_CONFIG_REL_DIR")
        .env_remove("PWD")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
        let (mut out, mut err) = (vec![], vec![]);
        let ok = match capture(cmd, timeout, &mut out, &mut err) {
            Err(Failure::Timeout) => {
                // CLI treo sau khi đã báo 429 hoặc cần xác minh: giữ đúng lý do và thời gian chờ.
                for bytes in [&err, &out] {
                    if let (reason @ (Failure::Verify | Failure::Rate), hint) = classify(bytes) {
                        retry = hint;
                        return Err(reason);
                    }
                }
                return Err(Failure::Timeout);
            }
            done => done?,
        };
        if ok {
            if let Ok(windows) = parse(std::str::from_utf8(&out).map_err(|_| Failure::Invalid)?) {
                return Ok(windows);
            }
        }
        let (mut reason, mut hint) = classify(&err);
        if reason == Failure::Other {
            (reason, hint) = classify(&out);
        }
        retry = hint;
        Err(if ok && reason == Failure::Other {
            Failure::Invalid
        } else {
            reason
        })
    })();
    (result, retry)
}

// Đọc hai pipe không chặn. EOF sớm không được bỏ qua hạn chờ tiến trình.
fn drain(pipe: &mut impl Read, buf: &mut Vec<u8>) -> Result<bool, Failure> {
    let mut block = [0u8; 8192];
    loop {
        match pipe.read(&mut block) {
            Ok(0) => return Ok(true),
            Ok(n) if buf.len() + n <= MAX_STDOUT_BYTES as usize => {
                buf.extend_from_slice(&block[..n])
            }
            Ok(_) => return Err(Failure::Oversize),
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => return Ok(false),
            Err(_) => return Err(Failure::Other),
        }
    }
}
fn capture(
    mut cmd: Command,
    timeout: Duration,
    out: &mut Vec<u8>,
    err: &mut Vec<u8>,
) -> Result<bool, Failure> {
    use rustix::fs::{fcntl_setfl, OFlags};
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|_| Failure::Isolation)?;
    let result = (|| {
        let mut stdout = child.stdout.take().ok_or(Failure::Other)?;
        let mut stderr = child.stderr.take().ok_or(Failure::Other)?;
        fcntl_setfl(&stdout, OFlags::NONBLOCK).map_err(|_| Failure::Other)?;
        fcntl_setfl(&stderr, OFlags::NONBLOCK).map_err(|_| Failure::Other)?;
        loop {
            if started.elapsed() >= timeout {
                return Err(Failure::Timeout);
            }
            let a = drain(&mut stdout, out)?;
            let b = drain(&mut stderr, err)?;
            if a && b {
                if let Some(status) = child.try_wait().map_err(|_| Failure::Other)? {
                    return Ok(status.success());
                }
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

#[cfg(test)]
mod tests;
