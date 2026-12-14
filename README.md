<p align="center">
  <img src="icons/128x128.png" alt="Quota Pulse icon" width="96" height="96" />
</p>

# Quota Pulse

<p align="center">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

Desktop and Ubuntu Dock monitor for AI coding quotas, token burn, and active agent sessions on **Ubuntu 24.04 (GNOME 46)**. Written in Rust with Tauri 2 and a native GNOME Shell extension.

It tracks **Codex**, **Claude**, and **Antigravity** right next to your Dock so you can check remaining quota, burn rate, cache warmth, and running sessions without opening a terminal.

---

## Installation (Ubuntu 24.04 amd64, GNOME 46)

1. Download [quota-pulse_0.1.4_amd64.deb](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.4/quota-pulse_0.1.4_amd64.deb) and [SHA256SUMS.txt](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.4/SHA256SUMS.txt) into the same folder. Open a terminal there and run:

   ```bash
   sha256sum -c SHA256SUMS.txt && sudo apt install ./quota-pulse_0.1.4_amd64.deb
   echo "$XDG_SESSION_TYPE"
   ```

2. Load the Dock widget according to what `echo "$XDG_SESSION_TYPE"` printed:
   - **`wayland`**: save your work, then log out and log back in when convenient. The popup window still works while you wait.
   - **`x11`**: press `Alt+F2`, type `r`, and hit `Enter`.

3. Open **Quota Pulse** from your app launcher. This starts the background service and enables the Dock widget. Make sure you have installed and signed in to the tools you want to monitor (Codex, Claude Code, or Antigravity CLI `agy`), then pick your providers in **Settings**.

---

## Upgrading (from `0.1.0` to `0.1.3`)

- **If you installed a `.deb` package (`0.1.0` to `0.1.3`):** Run the same `sha256sum` + `sudo apt install` command from Step 1 to upgrade in place. Your existing settings stay intact. Because `0.1.4` changes the Dock widget, run Step 2 afterward so GNOME loads the updated extension.
- **If you built `0.1.0` manually into `~/.local/`:** Remove the old user-space binary and extension first so they do not override the `.deb` files under `/usr/`:

  ```bash
  gnome-extensions disable quota-pulse@local || true
  systemctl --user disable --now quota-pulse.service || true
  rm -rf ~/.local/share/gnome-shell/extensions/quota-pulse@local ~/.local/bin/quota-pulse
  ```

  After that, install `quota-pulse_0.1.4_amd64.deb` and reload GNOME Shell as in Step 1 and Step 2.

---

## Troubleshooting

If the widget does not show up after Step 3, check **Dock Widget: On** in the tray menu and make sure **Quota Pulse** is turned on in the **Extensions** app. You can also check from a terminal:

```bash
gnome-extensions enable quota-pulse@local
gnome-extensions info quota-pulse@local
```

If the popup freezes, click **Restart Quota Pulse** in the tray menu. More details are in [packaging/README.md](packaging/README.md) and [docs/releases/v0.1.4.md](docs/releases/v0.1.4.md). The background service (`quota-pulse.service`) recovers on its own if it stops writing new snapshots, so avoid force-restarting GNOME Shell just to fix the popup.

---

## Features

### Quota Alerts & Forecasts

Configure alerts under **Settings → Alerts**. Alerts keep firing as long as `quota-pulse.service` is running, even when the popup window is closed. Turn on **Launch at Login** in **General** if you want the service running from the start of every session.

| Option | Behavior |
|---|---|
| Desktop, Telegram & Dock colors | Each channel toggles independently (Telegram starts off). The **Test** button bypasses Quiet Hours. |
| Threshold alerts | Defaults are **20%** (low), **5%** (critical), and **0%** (exhausted). Pick Session or Weekly per provider (Codex, Claude, Antigravity). |
| Burn forecast | Estimates when quota will run out and how much to cut back using the last 30 minutes of usage. Needs a known reset time, at least 5 minutes of same-period data, and two quota drops. |
| Quiet Hours & Daily Summary | Off by default. Uses your local system clock and handles overnight windows. Once Quiet Hours end, only alerts that still apply are sent. |
| History | **Settings → History** keeps the last 50 deliveries, including test pings and errors. |

Each channel alerts once per escalating threshold in a cycle. Failed deliveries retry after 30 minutes if the alert still holds, while higher-severity alerts go out immediately outside Quiet Hours. You can also enable a notification when quota resets.

To set up Telegram, open **Settings → Alerts → Manage Telegram bot**, paste your bot token and private Chat ID, and click **Connect**. Quota Pulse checks that it is a private chat, saves the token in **GNOME Keyring**, and turns Telegram on. **Check connection** verifies the bot without sending a message, and **Forget bot** unlinks it.

Telegram messages only contain the provider name, quota window, percentage, and forecast or reset time. Prompts, commands, session titles, and project paths are never sent. Non-secret config is stored in `~/.config/quota-pulse/alerts.json`, and delivery history is stored in `~/.local/state/quota-pulse/alerts.json`.

### Ubuntu Dock Widget

The widget adapts to all four Dock edges. On top and bottom Docks, the Quota and Activity pills sit side by side; on left and right Docks, they stack vertically and expand on hover. Hold `Ctrl` and drag one pill onto the other to swap them.

- **Quota** shows remaining percentage and reset time when there is enough room.
- **Agent Activity** shows the active session, provider, and state.
- **Temp** tracks cache warmth, context size, and Burn.

You can switch between `obsidian`, `warm`, and `paper` themes in **Settings**, or hide the widget from the tray menu. Layout rules and Burn math are documented in [extension/README.md](extension/README.md).

### Desktop Popup (`400×680`, resizable)

- **Overview:** `1D` / `7D` token donut chart plus three provider cards with pacing (`+X% ahead`, `-X% behind`, `on pace`) and expandable 3×2 **Temp** sections (cache warmth and hit rate, idle time, 5-minute cold-risk, `tokens/turn`, `tokens/hr`, context %, and `pp/hr` burn).
- **Activity:** Live list of the 10 most recent sessions over the past 6 hours across Codex, Claude, Antigravity Desktop, and Antigravity (Orca). Uses bounded 128 KiB tail reads with `(len, mtime)` caching, `/proc` liveness checks, subagent grouping, and a `Show prompt preview` toggle.
- **Reports:** Token and cache usage summaries from local logs for any 1 to 366 day range (defaults to the last 7 days), shared with `quota-pulse report`.
- **Settings:** Live **English / Vietnamese** switch, theme picker, usage/reset display modes, unfocus behavior (`pinned` defaults to Codex + Claude), split-dock and pacing toggles, editable **Alert & Cache** thresholds (`5m / 75% / 40% / 80% / 20%` defaults + Reset), refresh interval, and Launch at Login (`systemd --user`).

### System Tray & Launcher

Closing (`×`) or minimizing (`—`) sends the popup to the Ubuntu AppIndicator tray (`Show / Hide Popup`, `Dock Widget: On / Off`, `Quit`). Opening **Quota Pulse** from the launcher starts `quota-pulse.service`, enables `quota-pulse@local` if needed, and brings up the popup.

---

## Data Access, Security & Privacy

| Provider | Quota source | Local activity / report source |
|---|---|---|
| **Codex** | Spawns local `codex app-server` (no token extraction) | Rollout JSONL and `session_index.jsonl` under `~/.codex/` |
| **Claude** | Claude Code OAuth, with local Claude Desktop usage history as a fallback | Session JSONL and `subagents/` under `~/.claude/projects/` |
| **Antigravity** | Runs official CLI `agy -p "/usage" --output-format json` only | Trajectory/brain logs under `~/.gemini/antigravity/brain` and `~/.config/orca/agy-sessions/*/brain` |

Quota Pulse has no account system or telemetry. For Claude Code it reads local OAuth credentials from `~/.claude/.credentials.json` (or `$CLAUDE_CONFIG_DIR`) to query `https://api.anthropic.com/api/oauth/usage`. It skips requests once the recorded `expiresAt` has passed and leaves sign-in and renewal to Claude Code.

### Using Claude Desktop on Linux (source builds after v0.1.4)

You can sign in to Claude Desktop alone. When Claude Code is missing, signed out, expired, unavailable or waiting after HTTP 429, Quota Pulse checks the latest sample for the active Desktop organization. **DESKTOP · 14:25** in the popup shows when Desktop recorded the sample. Check **Settings → Usage** in Claude for current limits. Restarting Quota Pulse preserves the API retry schedule.

Under `$XDG_CONFIG_HOME/Claude` (default `~/.config/Claude`), Quota Pulse uses `lastActiveOrgUuid` from `config.json` to select a sample in `plan-usage-history.json` version 2. This internal format may change. Quota Pulse uses no Desktop cookies and keeps organization IDs out of snapshots.

Desktop typically records samples 15 minutes apart. Quota Pulse accepts samples up to 20 minutes old. These samples support percentage thresholds but lack the reset times needed for depletion forecasts. If no suitable sample exists, API readings up to 30 minutes old can appear as stale, with alerts suppressed.

### Antigravity and activity data

For Antigravity, it only invokes `AGY_CLI_DISABLE_AUTO_UPDATE=true agy -p "/usage" --output-format json`. It works even when the Antigravity app is closed, never touches Google OAuth tokens, never calls Google cloud endpoints directly, and never attaches CDP debuggers (see [docs/antigravity-cli.md](docs/antigravity-cli.md)).

Missing values stay `No data` rather than falling back to `0%`, and snapshots older than `refreshIntervalSec * 2 + 60` seconds are never displayed as current.

Known limits:
- `/proc` liveness checks filter by your UID and match executable basename or `comm` (`codex`, `claude`, `claude-desktop`, `agy`, `antigravity`), so liveness is per provider rather than per individual session.
- Directory traversal caps at 20,000 files to keep scans fast.

---

## Uninstall

```bash
gnome-extensions disable quota-pulse@local || true
systemctl --user disable --now quota-pulse.service || true
sudo apt remove -y quota-pulse
```

---

## Build & Test from Source

Requires Ubuntu 24.04 (`libgtk-3-dev`, `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `desktop-file-utils`), Rust, and Node.js.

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

CLI commands:

```bash
quota-pulse --snapshot        # Print one live JSON snapshot
quota-pulse --watch           # Run background publisher loop
quota-pulse report            # Print 7-day local usage report
```

---

## Project Layout & Specs

- `src/`: Rust core (`lib.rs`, `main.rs`, `providers/`, `activity/`, `reports/`).
- `ui/`: Tauri 2 popup (`index.html`, `style.css`, `app.js`, `report.js`).
- `extension/`: GNOME Shell 46 extension (`extension.js`, `model.mjs`, `stylesheet.css`, `metadata.json`).
- `packaging/`: `.deb` build script (`deb.sh`), launcher (`installed-launcher.sh`), `systemd --user` unit, and `.desktop` entry.
- `icons/`: Transparent PNG icons (`32` to `512px` + `icon.png`).
- Specs: [docs/provider-contract.md](docs/provider-contract.md), [docs/antigravity-cli.md](docs/antigravity-cli.md), [docs/temp-spec.md](docs/temp-spec.md), [docs/report-spec.md](docs/report-spec.md).

---

## Credits & License

- **License:** [MIT](LICENSE)
- **Inspiration (design patterns only, no third-party code bundled):**
  - Tail-reading, `(len, mtime)` caching, and subagent grouping inspired by [zioder/TaskbarQuota](https://github.com/zioder/TaskbarQuota) (MIT).
  - Usage report layout inspired by `aqua5230/usage` (AGPL-3.0).
  - `agy -p "/usage" --output-format json` probe pattern inspired by `agy-dart`.
  - Original desktop quota monitor concept inspired by `OpenQuota`.
