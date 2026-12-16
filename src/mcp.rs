//! MCP qua stdio. Mỗi yêu cầu đọc lại cùng dữ liệu đã lọc như --agent.
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};

const MAX_FRAME: u64 = 65536;
const VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const TOOL: &str = "get_quota";

fn tool() -> Value {
    json!({
        "name": TOOL,
        "description":"Read local AI quota before large tasks and at checkpoints. Session and weekly percentages are remaining. Save progress if low, exhausted or estimated to run out before reset. Unavailable sources and missing forecasts are unknown. Verify account limits before switching.",
        "inputSchema":{"type":"object","properties":{
            "provider":{"type":"string","enum":["codex","claude","antigravity"],"description":"Omit for all enabled sources."}
        },"additionalProperties":false},
        "annotations":{"readOnlyHint":true,"destructiveHint":false,"openWorldHint":false,"idempotentHint":true}
    })
}

fn reading(provider: Option<&str>) -> Value {
    let mut settings = quota_pulse::read_settings();
    if let Some(id) = provider {
        settings.enabled_providers.retain(|v| v == id);
    }
    let mut out = quota_pulse::agent::export(
        quota_pulse::read_snapshot().as_ref(),
        &settings,
        chrono::Utc::now(),
    );
    for item in out["quotas"].as_array_mut().unwrap() {
        let limits = item["windows"].as_array().unwrap();
        let minimum = limits
            .iter()
            .filter_map(|w| w["percentRemaining"].as_f64())
            .fold(100., f64::min);
        item["status"] = json!(if minimum == 0. {
            "exhausted"
        } else if limits
            .iter()
            .any(|w| w.get("estimatedDepletionAt").is_some())
        {
            "at_risk"
        } else if minimum <= f64::from(settings.low_quota_percent) {
            "low"
        } else {
            "above_threshold"
        });
    }
    if let Some(id) = provider.filter(|_| settings.enabled_providers.is_empty()) {
        out["unavailable"] = json!([id]);
    }
    out
}

fn error(id: &Value, code: i32, message: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})
}

#[derive(Default)]
struct Server {
    version: Option<&'static str>,
    ready: bool,
}

impl Server {
    fn handle(&mut self, msg: Value) -> Option<Value> {
        let id = &msg["id"];
        let Some(method) = msg["method"].as_str().filter(|_| msg["jsonrpc"] == "2.0") else {
            return Some(error(&Value::Null, -32600, "Invalid request"));
        };
        if msg.get("id").is_none() {
            if method == "notifications/initialized" && self.version.is_some() {
                self.ready = true;
            }
            return None;
        }
        if !(id.is_string() || id.is_i64() || id.is_u64()) {
            return Some(error(&Value::Null, -32600, "Invalid id"));
        }
        let bad = || Some(error(id, -32602, "Invalid parameters"));
        if msg.get("params").is_some_and(|p| !p.is_object()) {
            return bad();
        }
        let params = &msg["params"];
        let result = match method {
            "ping" => json!({}),
            "initialize" if self.version.is_none() => {
                let Some(requested) = params["protocolVersion"].as_str() else {
                    return bad();
                };
                let version = VERSIONS
                    .into_iter()
                    .find(|v| *v == requested)
                    .unwrap_or(VERSIONS[0]);
                self.version = Some(version);
                json!({"protocolVersion":version,"capabilities":{"tools":{}},
                    "serverInfo":{"name":"quota-pulse","version":env!("CARGO_PKG_VERSION")}})
            }
            _ if !self.ready => return Some(error(id, -32002, "Not initialized")),
            "tools/list" => json!({"tools":[tool()]}),
            "tools/call" => {
                if params["name"] != TOOL {
                    return bad();
                }
                let args = &params["arguments"];
                if params.get("arguments").is_some()
                    && !args
                        .as_object()
                        .is_some_and(|o| o.keys().all(|k| k == "provider"))
                {
                    return bad();
                }
                let provider = args["provider"].as_str();
                if args.get("provider").is_some()
                    && !matches!(provider, Some("codex" | "claude" | "antigravity"))
                {
                    return bad();
                }
                let out = reading(provider);
                let mut reply =
                    json!({"content":[{"type":"text","text":out.to_string()}],"isError":false});
                if self.version >= Some("2025-06-18") {
                    reply["structuredContent"] = out;
                }
                reply
            }
            _ => return Some(error(id, -32601, "Method not found")),
        };
        Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
    }
}

fn serve<R: BufRead>(
    mut server: Server,
    mut input: R,
    mut output: impl Write,
    before_read: impl Fn(&Server, &R) -> io::Result<()>,
) -> io::Result<()> {
    let mut buf = Vec::new();
    loop {
        before_read(&server, &input)?;
        buf.clear();
        let n = Read::by_ref(&mut input)
            .take(MAX_FRAME + 1)
            .read_until(b'\n', &mut buf)?;
        if n == 0 {
            return Ok(());
        }
        let reply = if n as u64 > MAX_FRAME {
            if !buf.ends_with(b"\n") {
                input.skip_until(b'\n')?;
            }
            Some(error(&Value::Null, -32600, "Request too large"))
        } else {
            match serde_json::from_slice(&buf) {
                Ok(msg) => server.handle(msg),
                Err(_) => Some(error(&Value::Null, -32700, "Parse error")),
            }
        };
        if let Some(response) = reply {
            writeln!(output, "{response}")?;
            output.flush()?;
        }
    }
}

// dpkg thay inode khi nâng cấp. Chỉ nạp lại ở ranh giới giữa hai yêu cầu,
// khi toàn bộ phản hồi đã ghi ra và không còn byte nào trong bộ đệm đọc.
fn reload_target() -> Option<std::path::PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    if dir != std::path::Path::new("/usr/lib/quota-pulse") {
        return None;
    }
    Some(dir.join("quota-pulse"))
}

pub fn run() -> io::Result<()> {
    use rustix::event::{poll, PollFd, PollFlags};
    use std::os::unix::{fs::MetadataExt, process::CommandExt};

    let mut server = Server::default();
    let mut args = std::env::args().skip(2);
    if args.next().as_deref() == Some("--resume-v1") {
        let version = args.next();
        server.version = VERSIONS
            .into_iter()
            .find(|v| Some(*v) == version.as_deref());
        server.ready = server.version.is_some();
    }
    let target = reload_target();
    let running = std::fs::metadata("/proc/self/exe").ok();
    // Đọc trực tiếp fd 0 để kiểm soát toàn bộ phần đọc trước của BufReader.
    let stdin = io::stdin();
    use std::os::fd::AsFd;
    let reader = io::BufReader::new(std::fs::File::from(stdin.as_fd().try_clone_to_owned()?));
    serve(server, reader, io::stdout().lock(), |state, input| {
        let (Some(path), Some(old), Some(version)) = (&target, &running, state.version) else {
            return Ok(());
        };
        if !state.ready || !input.buffer().is_empty() {
            return Ok(());
        }
        // Chờ dữ liệu trước khi kiểm tra để lần gọi đầu tiên sau cập nhật nhận bản mới.
        let mut fds = [PollFd::new(input.get_ref(), PollFlags::IN)];
        loop {
            match poll(&mut fds, None) {
                Err(rustix::io::Errno::INTR) => continue,
                result => {
                    result?;
                    break;
                }
            }
        }
        if !fds[0].revents().contains(PollFlags::IN) {
            return Ok(());
        }
        if let (Ok(new), Ok(marker)) = (
            std::fs::symlink_metadata(path),
            std::fs::symlink_metadata(path.with_file_name("mcp-resume-v1")),
        ) {
            if new.is_file()
                && (new.dev(), new.ino()) == (marker.dev(), marker.ino())
                && new.uid() == old.uid()
                && new.mode() & 0o022 == 0
                && (new.dev(), new.ino()) != (old.dev(), old.ino())
            {
                // exec giữ PID và stdio. Nếu file tạm thiếu hoặc exec lỗi, tiếp tục bản cũ.
                let _ = std::process::Command::new(path)
                    .args(["--mcp", "--resume-v1", version])
                    .exec();
            }
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn negotiation_and_validation() {
        let mut server = Server::default();
        let request = |method: &str, params: Value| json!({"jsonrpc":"2.0","id":"a","method":method,"params":params});
        assert!(server.handle(request("tools/list", json!({}))).unwrap()["error"].is_object());
        assert_eq!(
            server
                .handle(request("initialize", json!({"protocolVersion":"future"})))
                .unwrap()["result"]["protocolVersion"],
            VERSIONS[0]
        );
        assert!(server
            .handle(json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
            .is_none());
        assert_eq!(
            server.handle(request("tools/list", json!({}))).unwrap()["result"]["tools"][0]["name"],
            TOOL
        );
        for args in [
            json!({"provider":"PRIVATE"}),
            json!({"path":"PRIVATE"}),
            json!(null),
        ] {
            let out = server
                .handle(request("tools/call", json!({"name":TOOL,"arguments":args})))
                .unwrap();
            assert_eq!(out["error"]["code"], -32602);
            assert!(!out.to_string().contains("PRIVATE"));
        }
    }
    #[test]
    fn recover_after_invalid_frames() {
        let mut out = vec![];
        let input = format!(
            "{{\n{}\n{{\"jsonrpc\":\"2.0\",\"method\":\"ping\",\"id\":0}}\n",
            "x".repeat(70000)
        );
        serve(Server::default(), input.as_bytes(), &mut out, |_, _| Ok(())).unwrap();
        let lines: Vec<Value> = out
            .split(|b| *b == b'\n')
            .filter_map(|v| serde_json::from_slice(v).ok())
            .collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[2]["result"], json!({}));
    }
}
