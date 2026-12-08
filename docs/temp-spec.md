# Temp & Agent Activity Specification

**Temp** summarizes local session warmth/coldness and burn pace alongside quota on the GNOME dock and in the Popup `Overview` accordion.

## Metrics & Thresholds

| Metric | Meaning |
|---|---|
| `cacheHitPercent` | Prompt cache read ratio from observed local accounting events |
| `idleSeconds` | Seconds since the most recent observed local accounting event |
| `coldRisk` | `true` when `idleSeconds > coldRiskMinutes * 60` (default `5` minutes, configurable `1–1440`) |
| `WARM` / `COLD` state | `WARM` when `cacheHitPercent >= warmCachePercent` (default `75%`); `COLD` when `< coldCachePercent` (default `40%`) |
| `tokensPerTurn` / `tokensPerHour` | Observed token volume per turn and hourly rate over the sample span |
| `contextPercent` | Current context usage % when a valid capacity denominator is present (warning highlight at `>= contextWarnPercent`, default `80%`) |
| `quotaBurnPerHour` | Quota percentage points per hour (`pp/hr`), computed only from two valid samples in the same reset window |

## Sources & Boundaries

- **Codex:** Local rollout JSONL under `~/.codex/sessions`; quota via `codex app-server`.
- **Claude:** Local JSONL under `~/.claude/projects`; quota via `~/.claude/.credentials.json` → `https://api.anthropic.com/api/oauth/usage`.
- **Antigravity:** Local trajectory/brain `transcript.jsonl` under `~/.gemini/antigravity/brain` and `~/.config/orca/agy-sessions/*/brain`; quota strictly via official CLI `agy -p "/usage" --output-format json`.
- Missing fields always render as `No data` / `—` and are never coerced to `0`.
