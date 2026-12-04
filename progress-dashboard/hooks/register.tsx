import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit, Progress, Step, SubSession, TaskTokens, Usage } from '../types'

const progress = atom({ plugin: 'progress-dashboard', key: 'progress' } as const, null)
const isHidden = atom({ plugin: 'progress-dashboard', key: 'isHidden' } as const, false)
const isOff = atom({ plugin: 'progress-dashboard', key: 'isOff' } as const, false)
const usage = atom({ plugin: 'progress-dashboard', key: 'usage' } as const, null)
const tokens = atom({ plugin: 'progress-dashboard', key: 'tokens' } as const, null)

const TOOL = 'progress_update'
const TOOL_FULL = 'mcp__progress-dashboard__progress_update'

/** The standing rule, added to the system prompt of every chat while the dashboard is on. */
export const RULE = [
  '# Progress dashboard (always on)',
  'The user follows long work by the progress bar above the prompt. In the main chat (never from a subagent), whenever a task',
  'has three or more steps, runs past ~15 minutes, or uses subagents or sub-sessions, keep the bar true with',
  `\`${TOOL_FULL}\`, following the progress-dashboard skill:`,
  '- Start it together with the plan: every step (status done | doing | todo, a weight for its relative size) and an',
  '  honest finish estimate as local HH:MM (`date +%H:%M`; Windows PowerShell `Get-Date -Format HH:mm`),',
  '  based on how long similar steps took in this session.',
  '- Send the whole state again at each step change (in the same message as the call that starts the next step), when',
  '  a subagent or sub-session reports, and when the estimate moves; list each linked sub-session or background agent',
  '  under `sessions` and never invent a result it has not reported.',
  '- Steps that wait on the user (pushes, approvals, payments) stay out of the estimate; name them in `note`.',
  '- The bar also shows the tokens this task has spent and the plan limits; each update returns them. Before a large',
  '  step (many subagents, a long run) with a limit above ~80%, say so and ask first.',
  '- At the end mark every step done and give the time and tokens spent in one line. Skip the bar for one-command',
  '  answers and pure conversation.',
  'The user can turn this off for a chat with /progress off.',
].join('\n')

export function percent(steps: Step[]): number {
  const w = (s: Step) => (s.weight && s.weight > 0 ? s.weight : 1)
  const total = steps.reduce((sum, s) => sum + w(s), 0)
  if (total === 0) return 0
  const done = steps.reduce(
    (sum, s) => sum + (s.status === 'done' ? w(s) : s.status === 'doing' ? w(s) / 2 : 0),
    0,
  )
  return Math.round((done / total) * 100)
}

export function bar(pct: number, width = 24): string {
  const clamped = Math.max(0, Math.min(100, pct))
  const full = Math.round((clamped / 100) * width)
  return '█'.repeat(full) + '░'.repeat(width - full)
}

/** "14:30" from "2026-10-18T14:30", "14:30" or any text; "?" when absent. */
export function clock(value: string | undefined): string {
  if (!value) return '?'
  const m = /(\d{1,2}:\d\d)/.exec(value)
  return m?.[1] ?? value
}

function hhmmNow(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 950, 4.3k, 48k, 2.9M */
export function fmtTokens(n: number): string {
  if (n < 1_000) return String(Math.round(n))
  if (n < 10_000) return `${(n / 1_000).toFixed(1)}k`
  if (n < 1_000_000) return `${Math.round(n / 1_000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

type TokenCounts = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

export function startTokens(now: number): TaskTokens {
  return { since: now, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 }
}

/** Adds one finished turn's token counts to the task total. */
export function addTurn(t: TaskTokens, u: TokenCounts | undefined): TaskTokens {
  if (!u) return t
  return {
    since: t.since,
    input: t.input + (u.input_tokens ?? 0),
    output: t.output + (u.output_tokens ?? 0),
    cacheRead: t.cacheRead + (u.cache_read_input_tokens ?? 0),
    cacheWrite: t.cacheWrite + (u.cache_creation_input_tokens ?? 0),
    turns: t.turns + 1,
  }
}

type Measure = {
  context?: { percent?: number }
  rateLimits?: Limit[]
  cost?: { usd: number }
}

export function fromMeasure(m: Measure): Usage {
  return {
    contextPct: m.context?.percent,
    limits: (m.rateLimits ?? []).map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })),
    costUsd: m.cost?.usd,
  }
}

const LIMIT_LABEL: Record<string, string> = { five_hour: '5h', seven_day: 'week', spend_limit: 'spend' }

/** "tokens 48k out · 3.0M in (95% cached) · context 41% · 5h 23% · week 9% · ≈$3.20 est." */
export function tokenLine(t: TaskTokens | null, u: Usage | null): string {
  const parts: string[] = []
  if (t && t.turns > 0) {
    const allIn = t.input + t.cacheRead + t.cacheWrite
    const cached = allIn > 0 ? Math.round((t.cacheRead / allIn) * 100) : 0
    parts.push(`tokens ${fmtTokens(t.output)} out · ${fmtTokens(allIn)} in (${cached}% cached)`)
  }
  if (u?.contextPct !== undefined) parts.push(`context ${Math.round(u.contextPct)}%`)
  for (const l of u?.limits ?? []) parts.push(`${LIMIT_LABEL[l.kind] ?? l.kind} ${Math.round(l.percentUsed)}%`)
  if (u?.costUsd !== undefined && u.costUsd > 0) parts.push(`≈$${u.costUsd.toFixed(2)} est.`)
  return parts.join(' · ')
}

function highestLimit(u: Usage | null): number {
  return Math.max(0, ...(u?.limits ?? []).map(l => l.percentUsed))
}

export type Layout = { isOneLine: boolean; barWidth: number; stats: string }

/**
 * Fits the top row to the band's width in cells. Wide: title, a 24-cell bar and the full figures on one line.
 * Narrow (the desktop app's side-by-side view): the title gets its own line, the bar shrinks to fit beside the
 * figures, and "updated" drops when even that does not fit.
 */
export function layout(title: string, pct: number, eta: string, updated: string, cols: number): Layout {
  const full = `${pct}% · finish ≈ ${eta} · updated ${updated}`
  const HIDE = 8
  if (title.length + 1 + 24 + 1 + full.length + HIDE <= cols) return { isOneLine: true, barWidth: 24, stats: full }
  const stats = 10 + 1 + full.length <= cols ? full : `${pct}% · finish ≈ ${eta}`
  const barWidth = Math.max(6, Math.min(24, cols - stats.length - 1))
  return { isOneLine: false, barWidth, stats }
}

const STATUSES = ['done', 'doing', 'todo']

/** Checks and normalises the tool's input; returns an error text or the progress. */
export function parse(input: Record<string, unknown>, now: number): Progress | string {
  if (input.clear === true) return { title: '', steps: [], updatedAt: now }
  if (typeof input.title !== 'string' || input.title.trim() === '') return 'title is required'
  if (!Array.isArray(input.steps) || input.steps.length === 0) return 'steps must be a non-empty array'
  const steps: Step[] = []
  for (const raw of input.steps as Record<string, unknown>[]) {
    if (typeof raw?.name !== 'string' || !STATUSES.includes(String(raw.status))) {
      return 'each step needs name and status (done | doing | todo)'
    }
    steps.push({
      name: raw.name,
      status: raw.status as Step['status'],
      weight: typeof raw.weight === 'number' ? raw.weight : undefined,
      eta: typeof raw.eta === 'string' ? raw.eta : undefined,
    })
  }
  const sessions: SubSession[] = Array.isArray(input.sessions)
    ? (input.sessions as Record<string, unknown>[])
        .filter(s => typeof s?.name === 'string')
        .map(s => ({
          name: String(s.name),
          status: typeof s.status === 'string' ? s.status : '',
          pct: typeof s.pct === 'number' ? s.pct : undefined,
          eta: typeof s.eta === 'string' ? s.eta : undefined,
        }))
    : []
  return {
    title: input.title,
    eta: typeof input.eta === 'string' ? input.eta : undefined,
    note: typeof input.note === 'string' ? input.note : undefined,
    steps,
    sessions,
    updatedAt: now,
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: TOOL,
      isDeferred: false,
      description:
        'Show or update the progress bar above the prompt (the progress-dashboard skill). ' +
        'Send the WHOLE state each time: title, steps (name, status done|doing|todo, optional weight = relative size, optional eta "HH:MM"), ' +
        'eta (estimated finish of everything, "HH:MM" local time), optional note, optional sessions (linked sub-sessions: name, status, pct, eta). ' +
        'Call it when a multi-step task starts, at each step change, and when estimates move. A new title starts a new token count. ' +
        'The result says the tokens spent on this task and the plan limits. { clear: true } removes the bar.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          eta: { type: 'string', description: 'Estimated finish of the whole task, HH:MM local' },
          note: { type: 'string' },
          clear: { type: 'boolean' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                status: { type: 'string', enum: ['done', 'doing', 'todo'] },
                weight: { type: 'number' },
                eta: { type: 'string' },
              },
              required: ['name', 'status'],
            },
          },
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                status: { type: 'string' },
                pct: { type: 'number' },
                eta: { type: 'string' },
              },
              required: ['name', 'status'],
            },
          },
        },
      },
    })
    await $.command.register({
      name: 'progress',
      description: 'Progress dashboard: /progress off | on | hide | show (no argument: status)',
      argumentHint: 'off | on | hide | show',
    })
    const u = await $.session.usage()
    await update($, usage, () => fromMeasure(u))
    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!e.tools.includes(TOOL_FULL) || (await read($, isOff))) return composed
    return {
      sections: [...composed.sections, { id: 'progress-dashboard:rule', text: RULE, scope: 'session' as const }],
    }
  })

  // Context fill, plan limits and the cost estimate, pushed after every turn.
  on('session.measure', async ($, e, next) => {
    await update($, usage, () => fromMeasure(e))
    return next(e)
  })

  // Every finished turn (the main chat's and each subagent's) adds to the task's tokens while a bar is up.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if ((await read($, progress)) !== null) {
      await update($, tokens, t => (t ? addTurn(t, e.usage) : t))
    }
    return result
  })

  on('command.run', { command: 'progress' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') {
      await update($, isOff, () => true)
      await update($, isHidden, () => true)
      return { text: 'Progress dashboard off for this chat: the rule is dropped and the bar hidden. /progress on brings both back.' }
    }
    if (arg === 'on') {
      await update($, isOff, () => false)
      await update($, isHidden, () => false)
      return { text: 'Progress dashboard on for this chat.' }
    }
    if (arg === 'hide' || arg === 'show') {
      await update($, isHidden, () => arg === 'hide')
      return { text: arg === 'hide' ? 'Bar hidden (the rule stays on).' : 'Bar shown.' }
    }
    const p = await read($, progress)
    const off = await read($, isOff)
    const line = tokenLine(await read($, tokens), await read($, usage))
    return {
      text: off
        ? 'Progress dashboard is off for this chat (/progress on).'
        : p
          ? `${p.title}: ${percent(p.steps)}% done, finish ≈ ${clock(p.eta)}.${line ? ` ${line}` : ''}`
          : `Progress dashboard is on; no bar yet in this chat.${line ? ` ${line}` : ''}`,
    }
  })

  on('tool.call', { tool: 'mcp__progress-dashboard__progress_update' }, async ($, e) => {
    if (e.agentId) return { deny: 'progress_update: only the main chat updates the progress bar; report progress to it instead.' }
    if (await read($, isOff)) return { deny: 'progress_update: the dashboard is off in this chat (/progress on).' }
    const now = await $.clock.now()
    const parsed = parse(e as unknown as Record<string, unknown>, now)
    if (typeof parsed === 'string') return { deny: `progress_update: ${parsed}` }
    if (parsed.steps.length === 0) {
      await update($, progress, () => null)
      await update($, tokens, () => null)
      return { result: 'Progress bar cleared.' }
    }
    const before = await read($, progress)
    if (before === null || before.title !== parsed.title) await update($, tokens, () => startTokens(now))
    await update($, progress, () => parsed)
    await update($, isHidden, () => false)
    const line = tokenLine(await read($, tokens), await read($, usage))
    return {
      result: `Progress bar updated: ${percent(parsed.steps)}% done, finish ≈ ${clock(parsed.eta)}.${line ? ` ${line}` : ''}`,
    }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'progress_update: the progress bar could not be updated.' }))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const p = await read($, progress)
    if (e.props.hasSurvey || p === null || (await read($, isHidden))) {
      return next(e)
    }
    const { Box, Text, Button } = $.ui.resolve(e)
    const pct = percent(p.steps)
    const doing = p.steps.find(s => s.status === 'doing')
    const doneCount = p.steps.filter(s => s.status === 'done').length
    const u = await read($, usage)
    const line = tokenLine(await read($, tokens), u)
    const peak = highestLimit(u)

    const fit = layout(p.title, pct, clock(p.eta), hhmmNow(p.updatedAt), e.props.bodyColumns || 80)
    const hide = <Button key="hide" label="Hide" onPress={() => update($, isHidden, () => true)} />

    return (
      <Box flexDirection="column">
        {fit.isOneLine ? (
          <Box>
            <Text bold>{p.title} </Text>
            <Text color="green">{bar(pct, fit.barWidth)}</Text>
            <Text> {fit.stats} </Text>
            {hide}
          </Box>
        ) : (
          <Box flexDirection="column">
            <Box>
              <Box flexShrink={1}>
                <Text bold wrap="truncate-end">{p.title} </Text>
              </Box>
              {hide}
            </Box>
            <Box>
              <Text color="green">{bar(pct, fit.barWidth)}</Text>
              <Text wrap="truncate-end"> {fit.stats}</Text>
            </Box>
          </Box>
        )}
        <Text dimColor>
          {doneCount}/{p.steps.length} steps done
          {doing ? ` · now: ${doing.name}${doing.eta ? ` (≈ ${clock(doing.eta)})` : ''}` : ''}
          {p.note ? ` · ${p.note}` : ''}
        </Text>
        {line ? (
          peak >= 80 ? (
            <Text color={peak >= 95 ? 'red' : 'yellow'}>{line}</Text>
          ) : (
            <Text dimColor>{line}</Text>
          )
        ) : null}
        {(p.sessions ?? []).map(s => (
          <Text key={s.name} dimColor>
            ↳ {s.name}: {s.status}
            {s.pct !== undefined ? ` ${bar(s.pct, 10)} ${s.pct}%` : ''}
            {s.eta ? ` · ≈ ${clock(s.eta)}` : ''}
          </Text>
        ))}
      </Box>
    )
  })
}
