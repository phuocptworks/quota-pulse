# Local Usage Report Specification (v1)

Local usage reports (`quota-pulse report` CLI and Popup **Reports** tab) compute observed token and cache totals directly from local provider logs in Rust. Report layout was inspired by the README of `aqua5230/usage` (no code copied).

## Log Sources & Counting Rules

- **Codex:** Reads JSONL under `$CODEX_HOME/sessions` (default `~/.codex/sessions`) and `archived_sessions`. Tracks cumulative `token_count` (`info.total_token_usage`) per session; input already includes cached input and output includes reasoning output (not double-counted). Counts positive deltas between milestones, starts a new segment on counter reset, and deduplicates identical milestones.
- **Claude:** Reads JSONL recursively under `$CLAUDE_CONFIG_DIR/projects` (default `~/.claude/projects`). Accepts `type=assistant` entries with valid `message.usage` and `message.id`, merging repeated blocks per message by taking per-field maximums (`input + cache_creation + cache_read + output`).
- **Antigravity:** Reads `transcript.jsonl` under `~/.gemini/antigravity/brain`, `~/.gemini/antigravity-cli/brain`, and `~/.config/orca/agy-sessions/*/brain` (skip absent directories; `--anti-root DIR` replaces these defaults), accepting `type=PLANNER_RESPONSE` with `input_tokens`, `cache_read_tokens`, and `output_tokens` keyed by `(session_id, step_index)`. The session ID is the folder above `.system_generated/logs` or the direct transcript directory name for flat logs. Copies share one event per step. Missing data displays as — and leaves gaps in token charts. Recorded zeroes remain 0.

## Date Range, Attribution & Privacy

- **Range:** Inclusive `--from YYYY-MM-DD --to YYYY-MM-DD --offset MINUTES` (1–366 days, default last 7 local days using fixed local UTC offset). Days without events return `null` (unknown), distinct from observed `0`.
- **Partial attribution:** All totals reflect only locally observable logs and carry `partialAttribution`; cost is always `null` (not an invoice).
- **Incremental cache & security:** Streams line-by-line without storing conversation text. Cache index stores only offsets, IDs, timestamps, and counters with file mode `0600` inside `0700` directories. Inode changes, truncation, or fingerprint mismatches trigger a clean re-read.
