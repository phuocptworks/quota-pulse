//! Chỉ chuyển số liệu quota đã định dạng. Không trả bí mật hoặc URL lỗi cho WebView.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::Write,
    process::{Command, Stdio},
    time::Duration,
};

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize, Serialize)]
struct Destination {
    token: String,
    chat: i64,
}

fn keyring(action: &str, secret: Option<&Destination>) -> Result<Vec<u8>> {
    let mut cmd = Command::new("/usr/bin/timeout");
    cmd.args(["8", "/usr/bin/secret-tool", action]);
    if secret.is_some() {
        cmd.arg("--label=Quota Pulse Telegram");
    }
    let mut child = cmd
        .args(["application", "quota-pulse", "purpose", "telegram"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "keyring")?;
    if let Some(mut input) = child.stdin.take() {
        if let Some(value) = secret {
            input
                .write_all(&serde_json::to_vec(value).map_err(|_| "keyring")?)
                .map_err(|_| "keyring")?;
        }
    }
    let output = child.wait_with_output().map_err(|_| "keyring")?;
    if !output.status.success() {
        return Err("keyring");
    }
    Ok(output.stdout)
}

impl Destination {
    fn new(token: &str, chat: &str) -> Result<Self> {
        let dest = Self {
            token: token.trim().to_string(),
            chat: chat.trim().parse().map_err(|_| "private")?,
        };
        dest.validate()?;
        Ok(dest)
    }
    fn validate(&self) -> Result<()> {
        if self.chat <= 0 {
            return Err("private");
        }
        let (id, key) = self.token.split_once(':').ok_or("invalid")?;
        if id.is_empty()
            || !id.bytes().all(|b| b.is_ascii_digit())
            || !(20..=128).contains(&key.len())
            || !key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        {
            return Err("invalid");
        }
        Ok(())
    }
    fn lookup() -> Result<Self> {
        let dest: Self =
            serde_json::from_slice(&keyring("lookup", None)?).map_err(|_| "keyring")?;
        dest.validate()?;
        Ok(dest)
    }
    fn request(&self, method: &str, body: Value) -> Result<Value> {
        let resp = reqwest::blocking::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .map_err(|_| "network")?
            .post(format!(
                "https://api.telegram.org/bot{}/{method}",
                self.token
            ))
            .json(&body)
            .send()
            .map_err(|_| "network")?;
        let answer: Value = resp.json().map_err(|_| "network")?;
        if answer["ok"] != true {
            return Err("telegram");
        }
        Ok(answer)
    }
    fn verify(&self) -> Result<()> {
        let result = self.request("getChat", json!({"chat_id":self.chat}))?;
        if result["result"]["type"] != "private" || result["result"]["id"] != self.chat {
            return Err("private");
        }
        Ok(())
    }
    fn save(self) -> Result<()> {
        self.verify()?;
        keyring("store", Some(&self))?;
        Ok(())
    }
}

pub fn manage(action: &str, token: &str, chat: &str) -> Result<Value> {
    match action {
        "status" => return Ok(json!({"stored": Destination::lookup().is_ok()})),
        "save" => Destination::new(token, chat)?.save()?,
        "check" => Destination::lookup()?.verify()?,
        "forget" => {
            keyring("clear", None)?;
        }
        _ => return Err("invalid"),
    }
    Ok(Value::Null)
}

pub(super) fn send(channel: &str, text: &str) -> Result<()> {
    match channel {
        "desktop" => {
            let status = Command::new("/usr/bin/timeout")
                .args([
                    "4",
                    "/usr/bin/notify-send",
                    "--app-name=Quota Pulse",
                    "--icon=quota-pulse",
                    "Quota Pulse",
                    text,
                ])
                .stderr(Stdio::null())
                .status()
                .map_err(|_| "desktop")?;
            if !status.success() {
                return Err("desktop");
            }
        }
        "telegram" => {
            let dest = Destination::lookup()?;
            let answer = dest.request(
                "sendMessage",
                json!({"chat_id":dest.chat,"text":format!("Quota Pulse\n{text}")}),
            )?;
            if answer["result"]["chat"]["id"] != dest.chat
                || answer["result"]["message_id"].as_i64().is_none()
            {
                return Err("telegram");
            }
        }
        _ => return Err("invalid"),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_manual_private_destination() {
        let key = "a".repeat(30);
        let input = format!("1:{key}");
        assert!(Destination::new(&input, "1").is_ok());
        assert!(Destination::new(&format!("1:/{key}"), "1").is_err());
        assert!(Destination::new(&input, "-1").is_err());
        assert!(Destination::new(&input, "abc").is_err());
    }
}
