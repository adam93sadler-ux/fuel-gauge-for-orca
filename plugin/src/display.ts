// Turns a Fuel Gauge snapshot into what Orca shows: the hover summary, the status bar text and
// the overview panel's cards. Everything is driven by the windows and balances each reader
// put in latest.json, so a provider that adds or renames a window shows up without changes here.

export type Window = { name: string; usedPercent: number; resetsAt: string | null; minutes?: number }
export type Balance = { currency: string; total: number }
export type Reading = {
  windows: Window[]; balances?: Balance[]; setUp: boolean; ok: boolean
  lastOkAt: string | null; reason?: string; error: string | null
  /** Set when `windows` are the last good reading, kept while the provider is rate limited. */
  stale?: boolean
}
export type Snapshot = { updatedAt: string; refreshMinutes: number; providers: Partial<Record<string, Reading>> }

// Orca's limits for a status bar item (plugin-status-bar-item-contribution in Orca 1.4.248+).
export const maxStatusText = 64
export const maxTooltip = 256

const names: Record<string, string> = {
  amp: 'Amp', antigravity: 'Antigravity', aug: 'Augment', claude: 'Claude', 'claude-agent-teams': 'Claude Agent Teams',
  codex: 'Codex', copilot: 'GitHub Copilot', cursor: 'Cursor', deepseek: 'DeepSeek', dsh: 'DeepSeek Harness',
  gemini: 'Gemini', hermes: 'Hermes', kilo: 'Kilo Code', kimi: 'Kimi', 'mimo-code': 'MiMo Code',
  'mistral-vibe': 'Mistral Vibe', omp: 'OMP', opencode2: 'OpenCode 2', 'qoder-cn': 'Qoder CN', rovo: 'Rovo Dev', zcode: 'ZCode'
}
const shortNames: Record<string, string> = {
  antigravity: 'AG', claude: 'Claude', 'claude-agent-teams': 'Teams', codex: 'Codex',
  deepseek: 'DS', gemini: 'Gemini', zcode: 'ZCode'
}

// Bundled tiles in plugin/assets/logos (see NOTICE.md): the provider's own mark where an openly
// licensed one exists, else a lettered tile.
const logos = new Set([
  'amp', 'ante', 'antigravity', 'aug', 'autohand', 'claude', 'claude-agent-teams', 'cline',
  'codebuddy', 'codebuff', 'codex', 'command-code', 'continue', 'copilot', 'crush', 'cursor',
  'deepseek', 'devin', 'droid', 'dsh', 'freebuff', 'gemini', 'goose', 'grok', 'hermes', 'jcode',
  'kilo', 'kimi', 'kiro', 'mimo-code', 'mistral-vibe', 'muse', 'omp', 'openclaude', 'openclaw',
  'opencode', 'opencode2', 'pi', 'prime-agent', 'qoder', 'qoder-cn', 'qwen-code', 'rovo', 'trae',
  'zcode'
])

export function hasLogo(id: string): boolean {
  return logos.has(id)
}

export function providerName(id: string): string {
  return names[id] ?? id.split(/[-_]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(' ')
}

function shortName(id: string): string {
  return shortNames[id] ?? providerName(id).replace(/\s+/g, '').slice(0, 5)
}

export function parseList(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return Array.from(new Set(value.toLowerCase().split(/[\s,]+/).filter(Boolean)))
}

export function formatList(ids: Iterable<string>): string {
  return Array.from(new Set(ids)).join(', ')
}

// Providers that read another provider's account; shown once, under the account's own name.
export const sharesAccount: Record<string, string> = { 'claude-agent-teams': 'claude' }

/** Providers worth showing: set up, not ignored (ignored ones never reach the snapshot), and
 *  reporting now or reported before. Installation-only providers have nothing to show. */
export function reportingProviders(snapshot: Snapshot | null): [string, Reading][] {
  const providers = snapshot?.providers ?? {}
  return Object.entries(providers)
    .filter((entry): entry is [string, Reading] => !!entry[1] && entry[1].setUp && (entry[1].ok || !!entry[1].lastOkAt))
    .filter(([id]) => !(sharesAccount[id] && providers[sharesAccount[id]]?.setUp))
}

export function quietProviders(snapshot: Snapshot | null): string[] {
  return Object.entries(snapshot?.providers ?? {})
    .filter(([, reading]) => reading && reading.setUp && !reading.ok && !reading.lastOkAt)
    .map(([id]) => id)
}

export function percent(value: number): string {
  if (value > 0 && value < 1) return '<1%'
  return `${Math.round(value)}%`
}

export function money(balance: Balance): string {
  const total = balance.total.toFixed(2)
  const symbol: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CNY: '¥' }
  return symbol[balance.currency] ? `${symbol[balance.currency]}${total}` : `${total} ${balance.currency}`
}

export function untilReset(resetsAt: string | number | null, now = Date.now()): string | undefined {
  const at = typeof resetsAt === 'number' ? resetsAt : resetsAt ? Date.parse(resetsAt) : NaN
  if (!Number.isFinite(at) || at <= now) return
  const minutes = Math.max(1, Math.round((at - now) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`
  const days = Math.floor(hours / 24)
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`
}


export type Line = { label: string; percent: number | null; value: string; resetAt: number | null }

/** Every window and balance a provider reports (or last reported, when held), for the panel's
 *  bars. Reset times go as timestamps so the panel can count down without asking again. */
export function providerLines(reading: Reading): Line[] {
  return [
    ...reading.windows.map((window) => {
      const resetAt = window.resetsAt ? Date.parse(window.resetsAt) : NaN
      return {
        label: window.name, percent: Math.round(window.usedPercent),
        value: `${percent(window.usedPercent)} used`, resetAt: Number.isFinite(resetAt) ? resetAt : null
      }
    }),
    ...(reading.balances ?? []).map((balance) => ({ label: 'Balance', percent: null, value: money(balance), resetAt: null }))
  ]
}

function hasData(reading: Reading): boolean {
  return reading.windows.length > 0 || !!reading.balances?.length
}

/** The most constraining figure: highest % used, else the first balance. */
export function headline(reading: Reading): string {
  if (!hasData(reading)) return '?'
  if (reading.windows.length) return percent(Math.max(...reading.windows.map((window) => window.usedPercent)))
  const balance = reading.balances?.[0]
  return balance ? money(balance) : '?'
}

// Words in a window's name that only say how long it lasts ("5h", "weekly", "week").
const lengthWord = /^(\d+\s*[mhdw]|\d+\s*(min|mins|minutes?|hours?|days?|weeks?|months?)|hourly|daily|day|weekly|week|monthly|month|yearly|year|annual)$/i

/** A short label for how long a window lasts, from its length in minutes when the reader gave
 *  one (300 → 5h, 10080 → wk, 43200 → mo), else from the length word in its name. */
function lengthLabel(window: Window): string {
  const minutes = window.minutes
  if (minutes && minutes > 0) {
    if (minutes >= 40_320 && minutes <= 44_640) return 'mo'
    if (minutes % 10_080 === 0) return minutes === 10_080 ? 'wk' : `${minutes / 10_080}w`
    if (minutes % 1_440 === 0) return minutes === 1_440 ? 'day' : `${minutes / 1_440}d`
    if (minutes % 60 === 0) return `${minutes / 60}h`
    return `${minutes}m`
  }
  const word = window.name.split(/\s+/).reverse().find((part) => lengthWord.test(part))?.toLowerCase()
  if (!word) return ''
  if (/^(weekly|week)$/.test(word)) return 'wk'
  if (/^(monthly|month)$/.test(word)) return 'mo'
  if (/^(daily|day)$/.test(word)) return 'day'
  if (/^hourly$/.test(word)) return '1h'
  return word.replace(/\s+/g, '')
}

/** What sets a window apart from the provider's other windows of the same length, shortened:
 *  "Gemini Models weekly" → "Gemini", "Claude and GPT models 5h" → "Claude/GPT". */
function qualifier(window: Window): string {
  const rest = window.name.split(/\s+/).filter((part) => !lengthWord.test(part)).join(' ')
  const short = rest.replace(/\bmodels?\b/gi, '').replace(/\s+and\s+/gi, '/').replace(/\s+/g, ' ').trim()
  return short.length > 12 ? short.split(' ')[0] : short
}

/** "5h", "wk", or "Gemini wk" when another window of this provider has the same length. */
export function windowLabel(window: Window, all: Window[]): string {
  const length = lengthLabel(window)
  const clash = all.some((other) => other !== window && lengthLabel(other) === length)
  const extra = clash || !length ? qualifier(window) : ''
  return [extra, length].filter(Boolean).join(' ') || window.name
}

type Entry = { id: string; reading: Reading; windows: Window[] }

type Variant = { name: (id: string) => string; wrap: (body: string[], dropped: number) => string }

/** Lays providers out as "Claude 5h 25% · wk 60%", fitting `limit` characters. Each variant (full
 *  names, then shorter ones) first drops the least-used windows, never their labels; only when no
 *  variant fits are whole providers left off with "+N". */
function compact(providers: [string, Reading][], limit: number, variants: Variant[]): string | undefined {
  const entries: Entry[] = providers.map(([id, reading]) => ({ id, reading, windows: reading.windows }))
  const describe = (entry: Entry, name: (id: string) => string, keep: Set<Window>) => {
    if (!hasData(entry.reading)) return `${name(entry.id)} not reporting`
    const windows = entry.windows.filter((window) => keep.has(window))
      .map((window) => `${windowLabel(window, entry.windows)} ${percent(window.usedPercent)}`)
    const balances = (entry.reading.balances ?? []).map(money)
    const old = entry.reading.ok ? '' : ' (old)'
    return `${name(entry.id)} ${[...windows, ...balances].join(' · ') || 'no data'}${old}`
  }
  for (let count = entries.length; count > 0; count--) {
    for (const { name, wrap } of variants) {
      const shown = entries.slice(0, count)
      const keep = new Set(shown.flatMap((entry) => entry.windows))
      // Least-used windows go first; each provider keeps at least its most-used one.
      const droppable = shown.flatMap((entry) =>
        [...entry.windows].sort((a, b) => b.usedPercent - a.usedPercent).slice(1)
      ).sort((a, b) => a.usedPercent - b.usedPercent)
      for (let index = 0; ; index++) {
        const text = wrap(shown.map((entry) => describe(entry, name, keep)), entries.length - count)
        if (text.length <= limit) return text
        if (index >= droppable.length) break
        keep.delete(droppable[index])
      }
    }
  }
}

/** One line for the status bar tooltip, which Orca draws as plain text of up to 256 characters. */
export function hoverSummary(snapshot: Snapshot | null, hidden: Set<string>, footer: string): string {
  const providers = reportingProviders(snapshot).filter(([id]) => !hidden.has(id))
  if (!providers.length) return `No usage data to show yet · ${footer}`
  const wrap = (body: string[], dropped: number) => [...body, ...(dropped ? [`+${dropped} more`] : []), footer].join(' | ')
  return compact(providers, maxTooltip, [{ name: providerName, wrap }, { name: shortName, wrap }]) ?? footer
}

/** "Fuel Gauge · Antigravity Gemini wk 55% · 3m ago", fitted to Orca's 64 characters. */
export function statusText(snapshot: Snapshot | null, chosen: string[], age: string): string {
  const providers = chosen.flatMap((id) => {
    const reading = snapshot?.providers?.[id]
    return reading ? [[id, reading] as [string, Reading]] : []
  })
  if (!providers.length) return `Fuel Gauge · ${age}`
  const join = (prefix: boolean) => (body: string[], dropped: number) =>
    [...(prefix ? ['Fuel Gauge'] : []), ...body, ...(dropped ? [`+${dropped}`] : []), age].join(' · ')
  return compact(providers, maxStatusText, [
    { name: providerName, wrap: join(true) }, { name: shortName, wrap: join(true) }, { name: shortName, wrap: join(false) }
  ]) ?? `Fuel Gauge · ${age}`.slice(0, maxStatusText)
}
