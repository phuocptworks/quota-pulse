<p align="center">
  <img src="icons/128x128.png" alt="Quota Pulse icon" width="96" height="96" />
</p>

# Quota Pulse

At-a-glance AI coding quota, session telemetry, and agent activity monitor for **Ubuntu 24.04 (GNOME 46)** — built with Rust, Tauri 2, and a native GNOME Shell extension.

Tracks **Codex**, **Claude**, and **Antigravity** side by side with the Ubuntu Dock so you can check remaining quota, burn pacing, cache warmth, and active agent sessions without opening a terminal.

---

### Cài đặt trên Ubuntu 24.04 amd64, GNOME 46

1. Tải [gói Quota Pulse 0.1.3](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.3/quota-pulse_0.1.3_amd64.deb) và [SHA256SUMS.txt](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.3/SHA256SUMS.txt) vào cùng thư mục. Mở Terminal tại đó rồi chạy hai dòng sau.

   ```bash
   sha256sum -c SHA256SUMS.txt && sudo apt install ./quota-pulse_0.1.3_amd64.deb
   echo "$XDG_SESSION_TYPE"
   ```

2. **Nạp widget lần đầu** theo kết quả của dòng thứ hai.
   - **`wayland`** — Lưu công việc rồi đăng xuất và đăng nhập lại khi thuận tiện. Trong lúc chờ, vẫn có thể mở cửa sổ Quota Pulse.
   - **`x11`** — Nhấn `Alt+F2`, gõ `r` rồi nhấn `Enter`.
3. **Mở Quota Pulse** từ danh sách ứng dụng để khởi động dịch vụ và bật widget. Chỉ cần cài và đăng nhập các công cụ muốn theo dõi, gồm Codex, Claude Code hoặc Antigravity CLI (`agy`). Có thể chọn provider trong Settings.

### Nâng cấp và khắc phục sự cố

- **Nâng từ 0.1.2** bằng cùng lệnh cài đặt. Bản 0.1.3 thay đổi widget, nên cần làm bước 2 để thấy giao diện mới. Các thiết lập riêng được giữ lại.
- **Chưa thấy widget** sau bước 3 thì kiểm tra **Dock Widget: On** trong menu khay và bật **Quota Pulse** trong **Extensions**. Có thể bật bằng `gnome-extensions enable quota-pulse@local` rồi kiểm tra bằng `gnome-extensions info quota-pulse@local`.
- **Ứng dụng bị treo** thì chọn **Restart Quota Pulse** trong menu khay. Xem [cách khôi phục dịch vụ](packaging/README.md) và [ghi chú phát hành 0.1.3](docs/releases/v0.1.3.md).
- **Dịch vụ nền** có thể tự phục hồi khi ngừng ghi dữ liệu mới. Tránh buộc dừng GNOME Shell hoặc nạp lại toàn bộ extension để xử lý lỗi ứng dụng.

---

## Features

### Widget Ubuntu Dock

- **Tự căn ở bốn cạnh.** Khi Dock nằm ngang, hai khung ở trái và phải. Khi Dock nằm dọc, hai khung ở trên và dưới, rê chuột để mở rộng. Giữ `Ctrl` và kéo một khung sang đầu kia để đổi chỗ.
- **Quota** hiển thị hạn mức và thời gian đặt lại khi đủ chỗ. **Agent Activity** hiển thị tên phiên, provider và trạng thái. **Temp** theo dõi mức sử dụng cache, dung lượng context và Burn của chính phiên đó.
- **Tùy chỉnh** trong Settings với ba giao diện `obsidian`, `warm` và `paper`. Có thể bật hoặc ẩn widget từ menu khay. Xem [chi tiết bố trí và cách tính Burn](extension/README.md).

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

### Gỡ cài đặt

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
node --input-type=module --check < extension/extension.js
node --check extension/model.mjs
node --check ui/app.js
node --check ui/report.js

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
