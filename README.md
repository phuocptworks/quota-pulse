<p align="center">
  <img src="icons/128x128.png" alt="Quota Pulse icon" width="96" height="96" />
</p>

# Quota Pulse

At-a-glance AI coding quota, session telemetry, and agent activity monitor for **Ubuntu 24.04 (GNOME 46)** — built with Rust, Tauri 2, and a native GNOME Shell extension.

Tracks **Codex**, **Claude**, and **Antigravity** side by side with the Ubuntu Dock so you can check remaining quota, burn pacing, cache warmth, and active agent sessions without opening a terminal.

---

## Features (v1)

### Split GNOME Dock Widget
- **Dual-panel dock layout:** Places **Quota** on one side of Ubuntu Dock (with pacing marker `│`) and **Agent Activity / Temp** on the other; hold `Ctrl` and drag to swap sides.
- **Wide-screen aware:** Automatically expands on 27"+ displays to show full labels and side-by-side `Activity | Temp` panels without abbreviations.
- **Agent Activity badges:** Highlights the most active session (`⬡` Codex, `✳` Claude, `✦` Antigravity) with status-colored borders (`WORKING`, `COLD-RISK`, `DONE`), idle time, optional prompt preview, and subagent count (`▸N`).
- **3 built-in themes:** `obsidian`, `warm`, and `paper`, synced live to the GNOME extension via `Gio.FileMonitor`.
- **Instant visibility toggle:** Hide or show the dock panels in 0 ms from the system tray (`Dock Widget: On / Off`) without reloading or disabling GNOME Shell extensions.

### Vertical Desktop Popup (`400×680`, resizable)
- **Overview:** Hero SVG Token Donut (`1D` / `7D` switch) plus 3 stacked provider cards with pacing forecast (`+X% ahead` / `-X% behind` / `on pace`) and expandable 3×2 **Temp** metric accordions (cache warmth & hit rate, idle & 5-minute cold-risk, `tokens/turn`, `tokens/hr`, context %, `pp/hr` quota burn).
- **Activity:** Live top-10 recent sessions from the past 6 hours across Codex, Claude, Antigravity Desktop, and Antigravity (Orca), using bounded 128 KiB tail reads with `(len, mtime)` caching, `/proc` liveness checks, subagent grouping, and a privacy toggle (`Show prompt preview` — when disabled, prompt text is stripped in Rust before writing `snapshot.json`).
- **Reports:** Local-log token and cache usage reports for any inclusive date range (1–366 days, default last 7 local days), computed directly in Rust and shared with the CLI (`quota-pulse report`).
- **Settings:** Live **English (default) / Vietnamese** language switch, theme picker, usage/reset display modes, unfocus behavior (`pinned` default: Codex + Claude), split-dock and pacing toggles, customizable numeric **Alert & Cache** thresholds (cold-risk window `1–1440 min`, warm cache `≥ %`, cold cache `< %`, context warning `≥ %`, low quota `< %`, defaults `5m / 75% / 40% / 80% / 20%` + one-click Reset), refresh interval, and Launch at Login (`systemd --user`).

### System Tray & Single Launcher
- **Minimize & Close to Tray:** Both Close (`×`) and Minimize (`—`) hide the popup cleanly to the Ubuntu AppIndicator top bar tray (`Show / Hide Popup`, `Dock Widget: On / Off`, `Quit`).
- **One-click launch:** Opening **Quota Pulse** starts `quota-pulse.service`, enables `quota-pulse@local` if needed, and opens the popup.

---

## Data Access, Security Boundaries & Privacy

| Provider | Quota source | Local activity / report source |
|---|---|---|
| **Codex** | Spawns local `codex app-server` (no token extraction) | Local rollout JSONL & `session_index.jsonl` under `~/.codex/` |
| **Claude** | Reads local OAuth access token from `~/.claude/.credentials.json` (or `$CLAUDE_CONFIG_DIR`) and calls `https://api.anthropic.com/api/oauth/usage` | Local session JSONL & `subagents/` under `~/.claude/projects/` |
| **Antigravity** | Runs official CLI `agy -p "/usage" --output-format json` only | Local trajectory/brain logs under `~/.gemini/antigravity/brain` and `~/.config/orca/agy-sessions/*/brain` |

- **Data access & privacy:** Quota Pulse runs locally and has no account, cloud backend, analytics, or usage telemetry of its own. For Claude, sign in once with Claude Code (`claude`); Quota Pulse reuses the local credentials maintained by the CLI (`~/.claude/.credentials.json`, or `$CLAUDE_CONFIG_DIR` when set) in memory only to query subscription limits (`https://api.anthropic.com/api/oauth/usage`, sending `User-Agent: claude-code/2.1.69` because the endpoint returns HTTP 429 for other agents) and never logs, caches, or uploads credentials. Background `--watch` mode prints nothing to stdout/systemd journal on success.
- **Antigravity boundary:** Uses only the official `agy` CLI (`AGY_CLI_DISABLE_AUTO_UPDATE=true agy -p "/usage" --output-format json`), works even when the Antigravity desktop app is closed or minimized, never reads Google OAuth tokens, never calls Google cloud endpoints directly, and never attaches CDP debuggers. See [docs/antigravity-cli.md](docs/antigravity-cli.md).
- **Honest missing states:** `No data` means no valid sample was observed — never coerced to `0%`, and stale snapshots (older than `refreshIntervalSec * 2 + 60` seconds) are never shown as fresh.
- **Known limits:**
  - Process liveness via `/proc` is filtered to the current user's UID and matched on executable basename / `comm` (`codex`, `claude`, `claude-desktop`, `agy`, `antigravity`), so liveness is detected **per provider**, not per individual session.
  - On very large session trees (>20,000 files), bounded directory traversal may skip deeper folders.

---

## Installation (Ubuntu 24.04 amd64 · GNOME 46)

### Install from `.deb`

```bash
sudo apt install -y ./target/package/quota-pulse_0.1.2_amd64.deb
```

On a **first-ever** install, log out and log back in (after saving your work) so GNOME Shell discovers `/usr/share/gnome-shell/extensions/quota-pulse@local`, then launch **Quota Pulse** from the Application Grid.

> **GNOME safety note:** Never force-reload all extensions or kill GNOME Shell programmatically to test changes. On X11, you may manually reload GNOME Shell with `Alt+F2` → `r` → `Enter` when convenient.

### Khởi động lại và nâng cấp từ 0.1.2

- **Restart Quota Pulse** trong menu khay khởi động lại ứng dụng, dịch vụ nền và thử khởi tạo lại widget đang hoạt động. Popup giữ trạng thái hiện hoặc ẩn.
- **Tự phục hồi** dùng watchdog của systemd khi ngừng ghi dữ liệu mới, kể cả khi popup đã đóng.
- **Cập nhật bằng cùng gói .deb** chỉ nhắc nạp lại GNOME khi nội dung widget thay đổi và extension đang hoạt động. Nếu đang mở popup phiên bản trước 0.1.2, chọn **Quit** rồi mở lại một lần khi có thông báo.

Xem [cơ chế khôi phục và kiểm tra gói cài](packaging/README.md).

### Uninstall

```bash
gnome-extensions disable quota-pulse@local || true
systemctl --user disable --now quota-pulse.service || true
sudo apt remove -y quota-pulse
```

---

## Build & Test from Source

Requirements: Ubuntu 24.04 (`libgtk-3-dev`, `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `desktop-file-utils`), Rust toolchain, and Node.js (for extension model tests).

```bash
# Rust unit & contract tests (headless)
cargo test --locked --no-default-features -j 2

# GNOME extension model & JS syntax checks
node tests/model.mjs
node --check extension/extension.js extension/model.mjs ui/app.js ui/report.js

# Build desktop binary and Debian package (.deb)
./packaging/deb.sh
```

CLI helpers:

```bash
quota-pulse --snapshot        # Print one live JSON snapshot
quota-pulse --watch           # Run background publisher loop
quota-pulse report            # Print 7-day local usage report
```

---

## Architecture & Docs

- `src/` — Rust core (`lib.rs`, `main.rs`, `providers/`, `activity/`, `reports/`).
- `ui/` — Tauri 2 webview popup (`index.html`, `style.css`, `app.js`, `report.js`).
- `extension/` — GNOME Shell 46 extension (`extension.js`, `model.mjs`, `stylesheet.css`, `metadata.json`).
- `packaging/` — Debian `.deb` builder (`deb.sh`), launcher (`installed-launcher.sh`), `systemd --user` unit, and `.desktop` entry.
- `icons/` — Custom transparent PNG icon set (`32` to `512px` + Tauri `icon.png`).
- Specs: [docs/provider-contract.md](docs/provider-contract.md), [docs/antigravity-cli.md](docs/antigravity-cli.md), [docs/temp-spec.md](docs/temp-spec.md), [docs/report-spec.md](docs/report-spec.md).

---

## Credits & License

- **License:** [MIT](LICENSE).
- **Acknowledgements (design & pattern inspiration only; no third-party code bundled):**
  - Agent Activity Feed tail-reading, `(len, mtime)` caching, and subagent grouping inspired by [zioder/TaskbarQuota](https://github.com/zioder/TaskbarQuota) (MIT).
  - Usage report layout inspired by `aqua5230/usage` (AGPL-3.0).
  - Official `agy -p "/usage" --output-format json` probe pattern inspired by `agy-dart`.
  - Original desktop quota monitor concept inspired by `OpenQuota`.
