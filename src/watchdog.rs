//! Chỉ báo còn hoạt động sau khi đã ghi được một mẫu mới.
//! systemd vẫn phát hiện được cả trường hợp luồng thu thập bị kẹt.
use std::io;
use std::os::linux::net::SocketAddrExt;
use std::os::unix::net::{SocketAddr, UnixDatagram};

pub fn published(interval: u64) {
    let Some(path) = std::env::var_os("NOTIFY_SOCKET") else {
        return;
    };
    // Mốc hết hạn trùng với tuổi tối đa mà popup chấp nhận.
    let timeout = quota_pulse::max_snapshot_age_secs(interval);
    if let Err(err) = ping(path.as_encoded_bytes(), timeout) {
        eprintln!("Không gửi được tín hiệu cho systemd: {err}");
    }
}

fn ping(path: &[u8], seconds: i64) -> io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let address = if let Some(name) = path.strip_prefix(b"@") {
        SocketAddr::from_abstract_name(name)?
    } else {
        SocketAddr::from_pathname(std::ffi::OsStr::from_bytes(path))?
    };
    let socket = UnixDatagram::unbound()?;
    socket.set_nonblocking(true)?;
    let message = format!("WATCHDOG_USEC={}\nWATCHDOG=1", seconds * 1_000_000);
    socket.send_to_addr(message.as_bytes(), &address)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeout_matches_snapshot_and_supports_systemd_sockets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("notify");
        let socket = UnixDatagram::bind(&path).unwrap();
        socket.set_nonblocking(true).unwrap();
        for (interval, secs) in [(60, 180), (120, 300), (180, 420)] {
            ping(
                path.as_os_str().as_encoded_bytes(),
                quota_pulse::max_snapshot_age_secs(interval),
            )
            .unwrap();
            let mut data = [0; 64];
            let n = socket.recv(&mut data).unwrap();
            assert_eq!(
                &data[..n],
                format!("WATCHDOG_USEC={secs}000000\nWATCHDOG=1").as_bytes()
            );
        }
        let name = format!("qp-test-{}", std::process::id());
        let abstract_socket =
            UnixDatagram::bind_addr(&SocketAddr::from_abstract_name(name.as_bytes()).unwrap())
                .unwrap();
        abstract_socket.set_nonblocking(true).unwrap();
        ping(format!("@{name}").as_bytes(), 180).unwrap();
        assert!(abstract_socket.recv(&mut [0; 64]).unwrap() > 0);
    }
}
