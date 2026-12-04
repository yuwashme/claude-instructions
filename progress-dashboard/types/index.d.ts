export type StepStatus = 'done' | 'doing' | 'todo'
export type Step = { name: string; status: StepStatus; weight?: number; eta?: string }
export type SubSession = { name: string; status: string; pct?: number; eta?: string }
export type Progress = {
  title: string
  eta?: string
  note?: string
  steps: Step[]
  sessions?: SubSession[]
  updatedAt: number
}

/** One plan limit window: `five_hour`, `seven_day` or a gateway's `spend_limit`. */
export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** The session's live figures, refreshed after every turn. */
export type Usage = {
  /** How full the context window is, 0-100. */
  contextPct?: number
  limits: Limit[]
  /** The session's cost at API list prices: an estimate, not a bill. */
  costUsd?: number
}

/** Tokens spent since the current bar was started (main chat and subagents). */
export type TaskTokens = {
  since: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  turns: number
}

declare module 'claude-code' {
  interface PluginState {
    'progress-dashboard': {
      progress: Progress | null
      isHidden: boolean
      isOff: boolean
      usage: Usage | null
      tokens: TaskTokens | null
    }
  }
}
