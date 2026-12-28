![Quota Pulse: know before your AI quota runs out. The app warns that Codex may run out 1 hour 40 minutes before reset.](docs/assets/hero-en.png)

# Quota Pulse

<p align="center">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

Desktop and Ubuntu Dock monitor for AI coding quotas, token burn, and active agent sessions on **Ubuntu 24.04 (GNOME 46)**. Written in Rust with Tauri 2 and a native GNOME Shell extension.

It tracks **Codex**, **Claude**, and **Antigravity** right next to your Dock so you can check remaining quota, burn rate, cache warmth, and running sessions without opening a terminal.

![GNOME Dock Widgets with quota and reset times for Codex, Claude and Antigravity on the left and a ticket booking session with cache and token usage on the right](docs/screenshots/dock-en.png)

![Overview shows today's tokens and consumption history above session and weekly limits for three providers. Codex may run out 1 hour 40 minutes before reset.](docs/screenshots/overview-en.png)

*All screenshots use simulated data.*

## At a glance

- **See who can work now.** Session and weekly quota for all three agents sit on your Dock, each with its reset time.
- **Know before you run out.** Forecasts compare your current pace with the next reset and warn you on the desktop or Telegram.
- **Waste less weekly quota.** Overview shows what is about to expire, and an optional hook tells your agents which AI has quota to spare.
- **Move work between AIs.** Handoff turns a session into a brief you review, then paste into another chat.
- **Local by design.** No account, no telemetry. See [what it reads](#data-access-security--privacy).

---

## Installation on Ubuntu 24.04 amd64 (GNOME 46)

> The `main` branch and this guide describe **0.1.7**, which is still a release candidate. The latest published package is **0.1.6**, so some features and screenshots here are newer than the download below. See [what is new in 0.1.7](docs/releases/v0.1.7.md).

[Quota Pulse 0.1.6](https://github.com/phuocptworks/quota-pulse/releases/tag/v0.1.6) isolates Antigravity quota reads from your MCP and plugin configuration, adds the `bubblewrap` dependency, recovers faster after Internet outages, and handles HTTP 429 and account verification more clearly.

Download [quota-pulse_0.1.6_amd64.deb](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.6/quota-pulse_0.1.6_amd64.deb) and [SHA256SUMS.txt](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.6/SHA256SUMS.txt) into the same empty folder. Open a terminal there and follow the instructions below for your installation. If the SHA256 check fails, the installation stops. Download both files again before retrying.

### Upgrading from any earlier version or installing for the first time

1. Verify the package, install it, and check your GNOME session type.

   ```bash
   sha256sum -c SHA256SUMS.txt && sudo apt install ./quota-pulse_0.1.6_amd64.deb
   echo "$XDG_SESSION_TYPE"
   ```

2. The `.deb` includes the Quota Pulse GNOME extension. To load it, follow the instructions for your session. You can skip reloading GNOME Shell when upgrading from 0.1.5.
   - **`wayland`** — Save your work, then log out and back in when convenient. You can use the Quota Pulse popup in the meantime.
   - **`x11`** — Press `Alt+F2`, type `r`, and press `Enter`.

3. Open **Quota Pulse** from the app launcher to start the background service and choose whether to set up the widget. Choose your providers in **Settings** and sign in to the tools you use.
   - **Codex** — Codex CLI
   - **Claude** — [Claude Desktop](#using-claude-desktop-on-linux) or Claude Code
   - **Antigravity** — Antigravity CLI (`agy`)

### Upgrading from 0.1.0 through 0.1.3

- **Installed from a `.deb` package** — Follow steps 1 and 2 under [Installation on Ubuntu 24.04 amd64 (GNOME 46)](#installation-on-ubuntu-2404-amd64-gnome-46). Your settings are preserved. Reload GNOME Shell only for a first installation or an upgrade from 0.1.4 or older; an upgrade from 0.1.5 can skip it.
- **Built 0.1.0 manually under `~/.local/`** — Remove the old manual installation first so it does not override the package files under `/usr/`.

  ```bash
  gnome-extensions disable quota-pulse@local || true
  systemctl --user disable --now quota-pulse.service || true
  rm -rf ~/.local/share/gnome-shell/extensions/quota-pulse@local ~/.local/bin/quota-pulse
  ```

  Then follow all three steps under [Installation on Ubuntu 24.04 amd64 (GNOME 46)](#installation-on-ubuntu-2404-amd64-gnome-46).

---

## Troubleshooting

If the widget does not show up after Step 3, check **Dock Widget: On** in the tray menu and make sure **Quota Pulse** is turned on in the **Extensions** app. You can also check from a terminal:

```bash
gnome-extensions enable quota-pulse@local
gnome-extensions info quota-pulse@local
systemctl --user is-active quota-pulse.service
```

The extension should report `ACTIVE` and the service should return `active`.

If the popup freezes, click **Restart Quota Pulse** in the tray menu. More details are in [packaging/README.md](packaging/README.md) and [the 0.1.6 release notes](https://github.com/phuocptworks/quota-pulse/releases/tag/v0.1.6). The background service (`quota-pulse.service`) recovers on its own if it stops writing new snapshots, so avoid force-restarting GNOME Shell just to fix the popup.

---

## Features

### Overview and settings

| Where | How it works |
|---|---|
| **Overview** | A small chart appears after 3 samples within the last 30 minutes. Forecasts need a known reset time, at least 5 minutes of data and 2 decreases in the same cycle. A source change or long gap starts a new series. |
| **Weekly quota chart** | Under **Quota → Weekly**, view up to 30 days of weekly quota history, scheduled or early reset markers, and providers with spare weekly quota. Switching accounts can also appear as an early reset. |
| **Provider suggestion** | Expand the overview advice. All enabled providers must have fresh session and weekly readings and at least two must be enabled. The app compares each provider’s lower percentage and favors the highest one, excluding providers at the low quota threshold or projected to run out early. It never switches providers automatically. |
| **Privacy** | Hide session details. In Handoff, select **Show handoff only** to review the brief temporarily. It hides again when the window loses focus. |
| **Settings → General** | Choose Auto, Full, Compact or Minimal density. Compact first shows the reset beside 5H/WK, then drops it when space is tight; Dock percentages are whole numbers. Widgets reduce detail to fit. Minimal shows the most constrained limit. Use the primary display, follow the focused window or select a display number. Optionally match the Dock background or turn off hover previews. **Surplus quota first** lets agents know which AI has plenty of weekly quota about to expire. See [Surplus quota first](#surplus-quota-first). When enabled, Overview also shows quota opened near a reset as the reserve gradually shrinks to 3% in the final hour (session) or 24 hours (weekly), with session opening subject to available weekly quota. |
| **Settings → Alerts** | Turn on **Agent finished a turn** to receive provider names and session counts through enabled desktop and Telegram channels. This starts off. The app checks the 10 most recent sessions on refresh, skips times muted by the quiet schedule, and requires a completion event in the log. |

### Surplus quota first

Weekly quota you have not used is lost at the reset. With this switch on, Claude Code, Codex and Antigravity know which AI has plenty of weekly quota about to expire, so you can give it the large tasks first. The app never switches or starts an AI for you.

The switch is under **Settings → General** and is off by default. It appears only when at least one of the three has a configuration folder on this machine.

When you turn it on, pick the AIs and click **Add hook**. The app adds one command (a hook) to these files and leaves your other settings alone:

| Agent | File |
|---|---|
| Claude Code | `~/.claude/settings.json` (or under `$CLAUDE_CONFIG_DIR`) |
| Codex | `~/.codex/hooks.json` (or under `$CODEX_HOME`) |
| Antigravity | `~/.gemini/config/hooks.json` |

Before each change, the app copies the original to `~/.local/share/quota-pulse/hook-backups/` and keeps the latest copy per AI. The hook runs locally, makes no network calls and does not store your messages. Within a chat session it repeats the reminder only when quota changes a lot or after an hour.

**Codex** runs the hook only after you approve it: open Codex, type `/hooks` and approve the Quota Pulse hook.

Turn the switch off before uninstalling the app to remove the added commands. If you forget, a leftover command does nothing.

If `~/.claude/hooks/quota_priority.py` exists, the app uses that hook instead: the switch only toggles `~/.config/quota-anchor/priority.disabled` and applies from the next turn.

### Quota Alerts & Forecasts

Configure alerts under **Settings → Alerts**. Alerts keep firing as long as `quota-pulse.service` is running, even when the popup window is closed. Turn on **Launch at Login** in **General** if you want the service running from the start of every session.

| Option | Behavior |
|---|---|
| Desktop, Telegram & Dock colors | Each channel toggles independently (Telegram starts off). The **Test** button bypasses the quiet schedule. |
| Threshold alerts | Defaults are **20%** (low), **5%** (critical), and **0%** (exhausted). Pick Session or Weekly per provider (Codex, Claude, Antigravity). |
| Burn forecast | Estimates when quota will run out and how much to cut back using the last 30 minutes of usage. Needs a known reset time, at least 5 minutes of same-period data, and two quota drops. |
| Weekly surplus | Off by default. Alerts once per cycle per channel when a provider has spare weekly quota approaching reset. |
| Quiet schedule | Off by default. One master switch for both channels, then a mode for each weekday: **Off**, **Hours** (its own start and end) or **All day**. Uses your local system clock. An overnight range belongs to the day it starts, so Monday 19:00 to 09:00 ends on Tuesday morning. After an **All day** day, an overnight day also stays silent from midnight until its end time. **Copy to other days** applies one day's mode and times to the days you pick. Settings from 0.1.7-rc.3 and earlier are converted to the same muted times and rewritten only when you save. |
| Daily summary | Off by default. Sent once a day at your chosen time, and skipped while quiet. Once quiet time ends, only alerts that still apply are sent. |
| History | **Settings → History** keeps the last 50 deliveries, including test pings and errors. |

Each channel alerts once per escalating threshold in a cycle. Failed deliveries retry after 30 minutes if the alert still holds, while higher-severity alerts go out immediately outside quiet time. You can also enable a notification when quota resets.

To set up Telegram, open **Settings → Alerts → Manage Telegram bot**, paste your bot token and private Chat ID, and click **Connect**. Quota Pulse checks that it is a private chat, saves the token in **GNOME Keyring**, and turns Telegram on. **Check connection** verifies the bot without sending a message, and **Forget bot** unlinks it.

Telegram quota alerts only contain the provider name, quota window, percentage, and forecast or reset time. Prompts, commands, session titles, and project paths are never sent. Non-secret config is stored in `~/.config/quota-pulse/alerts.json`, and delivery history is stored in `~/.local/state/quota-pulse/alerts.json`.

### Dock Widgets

The widget adapts to all four Dock edges. On top and bottom Docks, the Quota and Activity pills sit side by side; hold `Ctrl` and drag one pill onto the other to swap them. For a left or right Dock, including the default Ubuntu Dock, choose where quota shows in **Settings**: **Top bar** (default) puts one number per pinned agent in the GNOME bar, **Bottom bar** shows a single bar with rings, reset times and the active session, and **In the Dock** puts quota rings in the Dock's largest empty gap on the selected display. The rings slide and hide with the Dock. When space runs out, all agents move to the top bar; they return only when there is an extra 24 px of room (scaled for HiDPI). Without a left or right Dock on the selected display, this option uses the top bar. Leaving the choice unset still means **Top bar**.

Inside the Dock, the outer ring shows the 5-hour session and the inner ring shows weekly quota. The bare whole number is the window with the least quota left, marked `W` when it is weekly (`WK` in the top bar). Both rings and the number follow **Left/Used**. Provider colors identify agents, a green dot means running, and quota warnings always include `▲` or `!`. Missing weekly data hides the inner ring; stale or missing readings show an empty track and `—`. Click a ring or press Enter/Space to toggle the app window; hover for the reset time and forecast when hover preview is enabled. Rings cannot be dragged and never show a session title.

- **Quota** shows the percentage used or left and the reset time when there is enough room.
- **Agent Activity** shows the active session, provider, and state.
- **Temp** tracks cache warmth, context size, and Burn.

Choose Graphite Apricot (default), Apricot Warm or Graphite Blue in **Settings**. [Dock Widgets](extension/README.md)

### Desktop window · Compact (560 px) / Full View (854 px)

<details>
<summary>View the Compact layout (560 px)</summary>

<img src="docs/screenshots/compact-en.png" width="560" alt="Compact Overview with token charts at the top, one card per provider, session and weekly limits side by side, and a session timeline" />

</details>

- **Overview** puts all three providers in one view, with session and weekly quota side by side, reset times and a forecast. Click a card for burn rate, Safe Burn, the 30-minute trend and cache. The 1D/7D token chart and consumption history stay open at the top.
- **Settings → Sharing** lets you select one or all sources, a message or JSON and optional forecasts. Review the preview, then copy it into Chat, Work or Cowork. Shared timestamps use UTC. If a source is stale, select a fresh source or wait for a new reading.
- **Handoff** keeps your draft across tabs. Turning on privacy clears the draft from the popup. Save it first if needed.
- **Activity:** Live list of the 10 most recent sessions over the past 6 hours across Codex, Claude, Antigravity Desktop, and Antigravity (Orca). Uses bounded 128 KiB tail reads with `(len, mtime)` caching, `/proc` liveness checks, subagent grouping, and a `Show prompt preview` toggle.
- **Reports:** Token and cache usage summaries from local logs for any 1 to 366 day range (defaults to the last 7 days), shared with `quota-pulse report`.
- **Light and dark:** The sun or moon button in the header switches between the light and dark themes. **Settings → General → Language & appearance** also offers **System** and shows the current mode in its title row.
- **Settings:** Live **English / Vietnamese** switch, theme picker, usage/reset display modes, unfocus behavior (`pinned` defaults to Codex + Claude), split-dock and pacing toggles, editable **Alert & Cache** thresholds (`5m / 75% / 40% / 80% / 20%` defaults + Reset), refresh interval, and Launch at Login (`systemd --user`).

![Reports shows six hours of token usage and seven-day totals by provider.](docs/screenshots/reports-en.png)

### System Tray & Launcher

Closing (`×`) or minimizing (`—`) sends the popup to the Ubuntu AppIndicator tray (`Show / Hide Popup`, `Dock Widget: On / Off`, `Quit`). Opening **Quota Pulse** from the launcher starts `quota-pulse.service`, brings up the popup and asks for your consent before setting up the extension.

---

## Quota for agents

Agents with local command access can run `quota-pulse --agent` before large batches and at checkpoints. It reads the background cache without calling provider APIs or exporting conversations. In chats without command access, paste the preview from **Share quota**.

Version 1 JSON lists enabled sources with fresh data in `quotas` and missing or stale sources in `unavailable`. Each reading has a `sampledAt` timestamp and two entries in `windows`. Zero `percentRemaining` means exhausted. `resetsAt` can be null. Only forecasts before reset include `estimatedDepletionAt`. A missing forecast does not guarantee sufficient quota. Verify destination limits because chat and coding tools may use different accounts or limits.

### Connect over MCP

Register `/usr/bin/quota-pulse --mcp` with a local stdio client. Call `get_quota` with `{}` or `{"provider":"claude"}` before a long task and at checkpoints. The client decides when to call the tool and may send results to its model. See the [setup and status guide](src/mcp.md).

## Continue in another chat

Open **Handoff** or **Activity → Handoff** and select the destination. Review the preview, then copy it into the new chat. **New handoff** starts with a blank note. Use **Show handoff only** when session details are hidden.

![Handoff preview for a ticket booking page, with progress, a mobile test to run and the option to include quota.](docs/screenshots/handoff-en.png)

- **Antigravity on this computer** can resume by ID when a unique local session, the registered agy-dart tool and a recent checkpoint match in the default store. The checkpoint must be at most six hours old and lag activity by at most five minutes. The receiving chat must check access and project identity. Choose an independent brief if it lacks access.
- **Other destinations** including ChatGPT Chat, Work and Claude Cowork receive a standalone brief. Orca sources and unverified sessions use this mode too. With prompt preview enabled, Quota Pulse reads recent local session metadata and up to 2 MiB from the selected Codex, Claude or Antigravity log. It extracts short user and agent excerpts, file names and selected command exit codes when available. A public Codex progress update is labeled as unverified until a final answer arrives. Earlier decisions and risks are hints to verify. No model runs. Missing data stays editable. Import plain text or Markdown (256 KiB, 8,000 characters of notes) for chats without accessible logs.
- **Save .md** writes the preview to a new private file under `~/.local/share/quota-pulse/handoffs/`. Remove it when no longer needed. Select independent mode before saving for another machine. Share any necessary files separately.
- **Check receipt** compares the returned code with the current brief while the dialog stays open. A match alone cannot prove that work resumed. Verify the reply. The old session is always kept.

Review excerpts and imported text for confidential information and unsafe instructions. Masking is best effort. Clipboard history may retain the text. Quota Pulse never sends the brief automatically.

## Data Access, Security & Privacy

| Provider | Quota source | Local activity / report source |
|---|---|---|
| **Codex** | Spawns local `codex app-server` (no token extraction) | Rollout JSONL and `session_index.jsonl` under `~/.codex/` |
| **Claude** | Claude Code OAuth, with local Claude Desktop usage history as a fallback | Session JSONL and `subagents/` under `~/.claude/projects/` |
| **Antigravity** | Runs official CLI `agy -p "/usage" --output-format json` only | Trajectory/brain logs under `~/.gemini/antigravity/brain`, `~/.gemini/antigravity-cli/brain` and `~/.config/orca/agy-sessions/*/brain` |

Quota Pulse has no account system or telemetry. For Claude Code it reads local OAuth credentials from `~/.claude/.credentials.json` (or `$CLAUDE_CONFIG_DIR`) to query `https://api.anthropic.com/api/oauth/usage`. It skips requests once the recorded `expiresAt` has passed and leaves sign-in and renewal to Claude Code.

### Using Claude Desktop on Linux

You can sign in to Claude Desktop alone. When Claude Code is missing, signed out, expired, unavailable or waiting after HTTP 429, Quota Pulse checks the latest sample for the active Desktop organization. **DESKTOP · 14:25** in the popup shows when Desktop recorded the sample. Check **Settings → Usage** in Claude Desktop for current limits. Restarting Quota Pulse preserves the API retry schedule.

Under `$XDG_CONFIG_HOME/Claude` (default `~/.config/Claude`), Quota Pulse uses `lastActiveOrgUuid` from `config.json` to select a sample in `plan-usage-history.json` version 2. This internal format may change. Quota Pulse uses no Desktop cookies and keeps organization IDs out of snapshots.

Desktop typically records samples 15 minutes apart. Quota Pulse accepts samples up to 20 minutes old. These samples support percentage thresholds but lack the reset times needed for depletion forecasts. If no suitable sample exists, API readings up to 30 minutes old can appear as stale, with alerts suppressed.

### Antigravity and activity data

For Antigravity, it only invokes `AGY_CLI_DISABLE_AUTO_UPDATE=true agy -p "/usage" --output-format json`. It works even when the Antigravity app is closed, never touches Google OAuth tokens, never calls Google cloud endpoints directly, and never attaches CDP debuggers (see [docs/antigravity-cli.md](docs/antigravity-cli.md)).

Missing values stay `No data` rather than falling back to `0%`, and snapshots older than `refreshIntervalSec * 2 + 60` seconds are never displayed as current.

Known limits:
- `/proc` liveness checks filter by your UID and match executable basename or `comm` (`codex`, `claude`, `claude-desktop`, `agy`, `antigravity`), so liveness is per provider for Codex and Antigravity. For Claude Code, the app also reads `~/.claude/sessions/<pid>.json` and checks the PID and process start time to get the status of each session. Without that file it falls back to the provider check.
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
node tests/handoff.mjs
node --input-type=module --check < extension/extension.js
node --check extension/model.mjs
node --check ui/app.js
node --check ui/report.js

# Build desktop binary and Debian package (.deb)
./packaging/deb.sh
```

CLI commands:

```bash
quota-pulse --mcp             # Local MCP over stdio
quota-pulse --agent           # Read cached quota only as JSON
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
