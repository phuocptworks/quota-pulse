use crate::Provider;
use serde_json::Value;
pub fn parse(value: &Value) -> Vec<crate::Limit> {
    [("session", "five_hour"), ("weekly", "seven_day")]
        .into_iter()
        .filter_map(|(id, key)| {
            let v = value.get(key)?;
            super::limit(
                id,
                v.get("utilization")?.as_f64()?,
                v.get("resets_at")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
            )
        })
        .collect()
}
pub fn read() -> Provider {
    let result = (|| -> Result<Vec<crate::Limit>, String> {
        let dir = std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| crate::home().join(".claude"));
        let raw = std::fs::read(dir.join(".credentials.json"))
            .map_err(|_| "No data: thiếu credential Claude")?;
        let value: Value =
            serde_json::from_slice(&raw).map_err(|_| "No data: credential Claude không hợp lệ")?;
        let token = value
            .pointer("/claudeAiOauth/accessToken")
            .and_then(Value::as_str)
            .ok_or("No data: thiếu access token Claude")?;
        let response = reqwest::blocking::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(12))
            .build()
            .map_err(|_| "Lỗi HTTP client")?
            .get("https://api.anthropic.com/api/oauth/usage")
            .bearer_auth(token)
            .header("anthropic-beta", "oauth-2025-04-20")
            // Anthropic's /api/oauth/usage endpoint returns HTTP 429 for non-claude-code User-Agents.
            .header("User-Agent", "claude-code/2.1.69")
            .send()
            .map_err(|_| "No data: lỗi kết nối Claude")?;
        if !response.status().is_success() {
            return Err(format!(
                "No data: Claude HTTP {}",
                response.status().as_u16()
            ));
        }
        let body: Value = response
            .json()
            .map_err(|_| "No data: JSON Claude không hợp lệ")?;
        let limits = parse(&body);
        if limits.is_empty() {
            return Err("No data: Claude thiếu quota".into());
        }
        Ok(limits)
    })();
    match result {
        Ok(windows) => Provider {
            windows,
            stale: false,
            error: None,
            ..Provider::missing("Claude", "")
        },
        Err(e) => Provider::missing("Claude", &e),
    }
}
