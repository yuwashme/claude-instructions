# Claude instructions

Small Claude Code add-ons and instructions to share with friends.

## progress-dashboard

A live progress bar above the Claude Code prompt for long tasks: steps, % done, estimated finish
time, sub-sessions, and the tokens and plan limits the task has used. Claude keeps it up to date by
itself.

```
Checkout redesign ████████████░░░░░░░░░░░░ 50% · finish ≈ 14:30 · updated 13:12  [Hide]
2/4 steps done · now: Build the new form (≈ 13:40) · then waits for you: deploy
tokens 48k out · 3.0M in (95% cached) · context 41% · 5h 23% · week 9% · ≈$3.20 est.
```

**Easiest:** paste [progress-dashboard/INSTRUCTIONS.md](progress-dashboard/INSTRUCTIONS.md) into
Claude Code and say "set this up for me".

**Or install it yourself.** At the prompt of a Claude Code session:

```
/plugin install progress-dashboard --marketplace yuwashme/claude-instructions
```

Answer `y` to add the marketplace, then choose a scope (user = every project). From a shell:

```bash
claude plugin install progress-dashboard --marketplace yuwashme/claude-instructions
```

Start a new chat afterwards. `/progress off | on | hide | show` controls it per chat.

The cost figure is a client-side estimate at API list prices; on a Pro or Max plan it is not what you pay.

Source: [progress-dashboard/hooks/register.tsx](progress-dashboard/hooks/register.tsx), tests in
`hooks/progress.test.ts` (`claude plugin test progress-dashboard`).
