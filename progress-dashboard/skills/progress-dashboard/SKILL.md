---
name: progress-dashboard
description: Keep a live progress bar above the prompt (steps, % done, estimated finish time, linked sub-sessions, tokens spent and plan limits) with the progress_update tool. Use by default in every chat that has multi-step work (three or more steps, more than ~15 minutes, or any subagents / sub-sessions), and whenever the user asks for progress, an ETA, "how long", token usage, or the dashboard / progress bar.
---

# Progress dashboard

The user follows long work by a bar above the prompt, not by reading every message. The
progress-dashboard mod draws that bar and gives you the tool `mcp__progress-dashboard__progress_update`.
The bar only knows what you send it, so keeping it true is part of the task. The token line under it
fills itself: tokens this task has spent, context fill, plan limits and a cost estimate.

## When

- **Start**: as soon as a task has a plan of three or more steps, call `progress_update` with every
  step and a first finish estimate. A new `title` starts a new token count.
- **Each step change**: in the same message as the call that starts the next step, send the new state.
- **When estimates move**: a subagent reports, a step runs long, a blocker appears.
- **Sub-sessions and background agents**: list each under `sessions` (name, status, rough `pct`,
  `eta`) and refresh it when it reports. Never invent a result you have not seen; say "running".
- **End**: mark all steps done; in the closing message say the time and tokens spent in one line.
  Send `{ "clear": true }` only when the user says so or a new unrelated task starts.
- Skip it for one-command answers and pure conversation.

## What to send (always the whole state)

```json
{
  "title": "Checkout redesign",
  "eta": "14:30",
  "note": "then waits for you: deploy",
  "steps": [
    { "name": "Read the current flow", "status": "done", "weight": 1 },
    { "name": "Build the new form", "status": "doing", "weight": 5, "eta": "13:40" },
    { "name": "Tests + screenshots", "status": "todo", "weight": 3 }
  ],
  "sessions": [ { "name": "test runner", "status": "running", "pct": 40, "eta": "13:50" } ]
}
```

- `status`: `done`, `doing` (exactly one while working), `todo`.
- `weight`: relative size. % done = done weights + half the current one.
- Times are **local HH:MM** (now: `date +%H:%M`, or `Get-Date -Format HH:mm` in Windows PowerShell).
  Title at most ~40 characters.

## Estimating honestly

- Base step estimates on what this session has measured (how long similar steps took here; a
  subagent's duration), not on hopes. Add the remaining steps' estimates to now.
- Steps that wait on the user (pushes, approvals, payments) are not counted in `eta`; name them in `note`.
- If the estimate slips by more than ~20%, update the bar and say why in one line.
- Each update's result returns the tokens spent so far and the plan limits (`5h`, `week`). Use the
  tokens per finished step to judge what the rest will cost. If a limit is above ~80% before a large
  step (many subagents, a long run), say so and ask first.
- The `$` figure is an estimate at API list prices; on a subscription it is not a bill.

## If the tool is missing

The mod loads at session start. If `progress_update` is not in the tool list, carry on without it
and mention once that a new chat will show the bar.
