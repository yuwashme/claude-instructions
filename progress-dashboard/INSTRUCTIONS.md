# Progress bar with ETA and token usage: instructions for Claude

Paste this whole file into Claude Code (the CLI, or the Code tab of the Claude desktop app) and say
"set this up for me". Claude does the rest; you only answer its yes/no questions.

---

**Claude, please set up the progress-dashboard mod for me.**

What it is: a Claude Code mod (plugin) that draws a live bar above the prompt during long tasks:

```
Checkout redesign ████████████░░░░░░░░░░░░ 50% · finish ≈ 14:30 · updated 13:12  [Hide]
2/4 steps done · now: Build the new form (≈ 13:40) · then waits for you: deploy
tokens 48k out · 3.0M in (95% cached) · context 41% · 5h 23% · week 9% · ≈$3.20 est.
↳ test runner: running ████░░░░░░ 40% · ≈ 13:50
```

- Line 1: title, % done (weighted by step size), estimated finish as local time, last update.
- Line 2: steps done, the current step and its own ETA, a note (what waits on me).
- Line 3: tokens spent since this task's bar started (main chat and subagents), context-window fill,
  my plan's 5-hour and weekly limits, and the session's cost at API prices (an estimate). It turns
  yellow above 80% of a limit and red above 95%.
- Then one row per sub-session or background agent.
- It also adds a standing rule to every chat's system prompt, so you keep the bar up to date by
  yourself, and a `/progress off | on | hide | show` command.

**Steps**

1. Install it from GitHub. At the Claude Code prompt this is one line:

   ```
   /plugin install progress-dashboard --marketplace yuwashme/claude-instructions
   ```

   (From a shell: `claude plugin install progress-dashboard --marketplace yuwashme/claude-instructions`.)
   Answer `y` to adding the marketplace, then pick the **user** scope so it works in every project.
2. If installing from GitHub fails, build it by hand instead: copy the `progress-dashboard/` folder of
   that repository (https://github.com/yuwashme/claude-instructions) to `~/.claude/skills/progress-dashboard/`
   and start Claude Code with that folder as a plugin folder (`claude --plugin-dir ~/.claude/skills/progress-dashboard`,
   or add it to `CLAUDE_CODE_PLUGIN_DIRS`). Read `hooks/register.tsx` before you run it, and run its
   tests with `claude plugin test ~/.claude/skills/progress-dashboard`.
3. Tell me to start a new chat: the mod loads at session start. In the new chat, check that the tool
   `mcp__progress-dashboard__progress_update` is in your tool list, then show me the bar once with
   a three-step dummy task and clear it.
4. Optional: add this backup line to my `~/.claude/CLAUDE.md`, so the habit holds even if the mod is
   off:

   > For any task with three or more steps, keep the progress bar up to date with
   > `progress_update` (the progress-dashboard skill): every step, an honest finish time as local
   > HH:MM, and tokens spent in the closing line. `/progress off` turns it off for one chat.

**How it gets the numbers** (so you can fix it if the API moves): the mod listens to
`session.measure` (context %, `rateLimits` with `five_hour` / `seven_day`, `cost.usd`) and to
`turn.complete` (each turn's `usage`: input, output, cache-read and cache-write tokens), and sums the
turns from the moment `progress_update` is called with a new title. The ETA is whatever Claude sends
as `eta`; the skill tells Claude to base it on how long similar steps took in the same session.
