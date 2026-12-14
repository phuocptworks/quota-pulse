use crate::Provider;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
pub fn parse(value: &Value) -> Vec<crate::Limit> {
    [("session", "primary"), ("weekly", "secondary")]
        .into_iter()
        .filter_map(|(id, key)| {
            let v = value.get(key)?;
            let reset = v
                .get("resetsAt")
                .and_then(Value::as_i64)
                .and_then(|n| chrono::DateTime::from_timestamp(n, 0))
                .map(|t| t.to_rfc3339());
            super::limit(id, v.get("usedPercent")?.as_f64()?, reset)
        })
        .collect()
}
pub fn read() -> Provider {
    let result = fetch();
    match result {
        Ok(windows) => Provider {
            windows,
            stale: false,
            error: None,
            ..Provider::missing("Codex", "")
        },
        Err(e) => Provider::missing("Codex", &e),
    }
}
fn fetch() -> Result<Vec<crate::Limit>, String> {
    let mut child = Command::new("codex")
        .arg("app-server")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "No data: không chạy được Codex app-server")?;
    let mut stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if tx.send(v).is_err() {
                    break;
                }
            }
        }
    });
    let result = (|| {
        let mut send =
            |v: Value| writeln!(stdin, "{v}").map_err(|_| "No data: app-server pipe".to_owned());
        send(
            json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"quota_pulse","version":env!("CARGO_PKG_VERSION")}}}),
        )?;
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(18);
        loop {
            let v = rx
                .recv_timeout(deadline.saturating_duration_since(std::time::Instant::now()))
                .map_err(|_| "No data: app-server timeout")?;
            if v["id"] == 1 {
                if v.get("error").is_some() {
                    return Err("No data: app-server initialize thất bại".into());
                }
                send(json!({"method":"initialized"}))?;
                send(json!({"id":2,"method":"account/rateLimits/read","params":null}))?;
            }
            if v["id"] == 2 {
                let limits = parse(&v["result"]["rateLimits"]);
                if limits.is_empty() {
                    return Err("No data: app-server thiếu quota hoặc chưa đăng nhập".into());
                }
                return Ok(limits);
            }
        }
    })();
    drop(stdin);
    let _ = child.kill();
    let _ = child.wait();
    result
}
