import { expect, test } from 'claude-code/testing'

import { RULE, addTurn, layout, bar, clock, fmtTokens, fromMeasure, parse, percent, startTokens, tokenLine } from './register'

test('percent counts done steps whole and the current one as half', async () => {
  expect(
    percent([
      { name: 'a', status: 'done', weight: 2 },
      { name: 'b', status: 'doing', weight: 4 },
      { name: 'c', status: 'todo', weight: 4 },
    ]),
  ).toBe(40)
  expect(percent([{ name: 'a', status: 'done' }, { name: 'b', status: 'todo' }])).toBe(50)
  expect(bar(50, 10)).toBe('█████░░░░░')
  expect(bar(140, 4)).toBe('████')
})

test('clock reads HH:MM out of an ISO time or plain text', async () => {
  expect(clock('2026-10-18T14:30')).toBe('14:30')
  expect(clock('9:05')).toBe('9:05')
  expect(clock(undefined)).toBe('?')
})

test('parse refuses bad input and keeps good input', async () => {
  expect(parse({ steps: [] }, 0)).toBe('title is required')
  expect(parse({ title: 'x', steps: [{ name: 'a', status: 'busy' }] }, 0)).toBe(
    'each step needs name and status (done | doing | todo)',
  )
  const ok = parse(
    { title: 'Stage B', eta: '14:30', steps: [{ name: 'B0', status: 'done' }], sessions: [{ name: 'tests', status: 'running', pct: 30 }] },
    5,
  )
  expect(typeof ok).toBe('object')
  if (typeof ok === 'object') {
    expect(ok.sessions?.[0].pct).toBe(30)
    expect(ok.updatedAt).toBe(5)
  }
  const cleared = parse({ clear: true }, 1)
  expect(typeof cleared === 'object' && cleared.steps.length).toBe(0)
})

test('token counts format short', async () => {
  expect(fmtTokens(950)).toBe('950')
  expect(fmtTokens(4_321)).toBe('4.3k')
  expect(fmtTokens(48_200)).toBe('48k')
  expect(fmtTokens(2_940_000)).toBe('2.9M')
})

test('turns add up into the task total', async () => {
  let t = startTokens(100)
  t = addTurn(t, { input_tokens: 1_000, output_tokens: 500, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0 })
  t = addTurn(t, { input_tokens: 0, output_tokens: 250, cache_read_input_tokens: 0, cache_creation_input_tokens: 2_000 })
  t = addTurn(t, undefined)
  expect(t.output).toBe(750)
  expect(t.input).toBe(1_000)
  expect(t.cacheRead).toBe(9_000)
  expect(t.cacheWrite).toBe(2_000)
  expect(t.turns).toBe(2)
  expect(t.since).toBe(100)
})

test('the token line shows task tokens, context, limits and the cost estimate', async () => {
  const usage = fromMeasure({
    context: { tokens: 82_000, window: 200_000, percent: 41 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23 },
      { kind: 'seven_day', percentUsed: 8.5 },
    ],
    cost: { usd: 3.2 },
  })
  const tokens = { since: 0, input: 100_000, output: 48_000, cacheRead: 2_800_000, cacheWrite: 50_000, turns: 9 }
  expect(tokenLine(tokens, usage)).toBe('tokens 48k out · 3.0M in (95% cached) · context 41% · 5h 23% · week 9% · ≈$3.20 est.')
  expect(tokenLine(null, null)).toBe('')
  expect(tokenLine(null, { limits: [], contextPct: 12 })).toBe('context 12%')
})

test('the rule names the full tool, the main-chat limit, tokens and the off switch', async () => {
  expect(RULE).toContain('`mcp__progress-dashboard__progress_update`')
  expect(RULE).toContain('never from a subagent')
  expect(RULE).toContain('tokens')
  expect(RULE).toContain('/progress off')
  expect(RULE.split('\n').length).toBeGreaterThan(5)
})

test('the top row fits the band: one line when wide, title above a shorter bar when narrow', async () => {
  expect(layout('Progress bar for friends', 100, '22:55', '22:21', 120)).toEqual({
    isOneLine: true,
    barWidth: 24,
    stats: '100% · finish ≈ 22:55 · updated 22:21',
  })
  const mid = layout('Progress bar for friends', 100, '22:55', '22:21', 60)
  expect(mid.isOneLine).toBe(false)
  expect(mid.stats).toBe('100% · finish ≈ 22:55 · updated 22:21')
  expect(mid.barWidth + 1 + mid.stats.length).toBeLessThanOrEqual(60)
  const narrow = layout('Progress bar for friends', 100, '22:55', '22:21', 36)
  expect(narrow.stats).toBe('100% · finish ≈ 22:55')
  expect(narrow.barWidth + 1 + narrow.stats.length).toBeLessThanOrEqual(36)
  expect(layout('x', 5, '9:00', '8:00', 10).barWidth).toBe(6)
})
