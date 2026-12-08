# Provider Quota Source Contract

`Provider.quota_source` (JSON: `quotaSource`, `#[serde(default)]`) records the actual source of the quota windows in the **current collection sample**.

| Antigravity read outcome | Rust value | Snapshot contract |
|---|---|---|
| Official CLI `agy -p "/usage" --output-format json` succeeded | `Some("cli.usage")` | Both 5-hour (`session`) and weekly (`weekly`) windows for `Gemini Models` present with valid `remaining_fraction` |
| CLI error, timeout, missing window, or invalid payload | `None` | `stale = true`, `windows = []`, `error` populated |

## Compatibility & Burn Rate Rules

1. **Backward compatibility:** Older snapshots missing `quotaSource` or containing `"quotaSource": null` deserialize to `None` without dropping valid windows.
2. **Quota burn rate (`src/activity/quota.rs`):**
   - Antigravity burn rate is computed only when **both** the previous and current snapshots have `quota_source == Some("cli.usage")`, identical `provider_label`, matching window IDs and active `resets_at`, and sample gap within `1..=(refresh_interval_sec * 2 + 60)` seconds.
   - Changing reset cycle, stale samples, or out-of-window gaps return no burn rate rather than fabricating a number.
3. **Independent reports:** Local usage reports (`src/reports/`) read local session logs directly and do not depend on quota snapshots.
