//! Kiểm tra nhiều lượt gọi trên cùng kết nối, chỉ dùng dữ liệu giả lập.
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
};

#[test]
fn reads_latest_snapshot_without_session_data() {
    let home = tempfile::tempdir().unwrap();
    let cache = home.path().join(".cache/quota-pulse");
    fs::create_dir_all(&cache).unwrap();
    let file = cache.join("snapshot.json");
    let mut child = Command::new(env!("CARGO_BIN_EXE_quota-pulse"))
        .arg("--mcp")
        .env_clear()
        .env("HOME", home.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let mut rpc = |msg: Value| {
        writeln!(input, "{msg}").unwrap();
        if msg.get("id").is_none() {
            return Value::Null;
        }
        let mut line = String::new();
        output.read_line(&mut line).unwrap();
        assert!(!line.contains("PRIVATE"));
        let reply: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(reply["id"], msg["id"]);
        reply["result"].clone()
    };
    let init = rpc(
        json!({"jsonrpc":"2.0","method":"initialize","id":1,"params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}),
    );
    assert!(init["capabilities"]["tools"].is_object());
    rpc(json!({"jsonrpc":"2.0","method":"notifications/initialized"}));
    let mut get = |id: u32| {
        let reply = rpc(
            json!({"jsonrpc":"2.0","method":"tools/call","id":id,"params":{"name":"get_quota","arguments":{"provider":"codex"}}}),
        );
        let data: Value =
            serde_json::from_str(reply["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(data, reply["structuredContent"]);
        data
    };
    assert_eq!(get(2)["unavailable"], json!(["codex"]));
    let now = chrono::Utc::now();
    let mut s = json!({"schemaVersion":1,"updatedAt":now,"providerQuotas":{"codex":{
        "providerLabel":"PRIVATE","activity":{"source":"PRIVATE"},"stale":false,
        "windows":[{"id":"session","percentRemaining":8},{"id":"weekly","percentRemaining":75}]
    }}});
    fs::write(&file, s.to_string()).unwrap();
    assert_eq!(get(3)["quotas"][0]["status"], "low");
    s["providerQuotas"]["codex"]["windows"][0]["percentRemaining"] = json!(0);
    fs::write(&file, s.to_string()).unwrap();
    assert_eq!(get(4)["quotas"][0]["status"], "exhausted");
    s["updatedAt"] = json!(now - chrono::Duration::hours(1));
    fs::write(&file, s.to_string()).unwrap();
    assert_eq!(get(5)["quotas"], json!([]));
    assert_eq!(fs::read_to_string(file).unwrap(), s.to_string());
    drop(input);
    assert!(child.wait().unwrap().success());
}
