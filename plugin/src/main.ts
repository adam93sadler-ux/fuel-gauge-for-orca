import type { OrcaWorkerApi } from 'orca/worker'
import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run } from './adapters/shared'
import { defaultRefreshMinutes, parseRefreshMinutes } from './interval'
import { formatList, hasLogo, sharesAccount, headline, hoverSummary, parseList, providerLines, providerName, quietProviders, reportingProviders, statusText, type Snapshot as Shown } from './display'
import { adapters, inventory, RateLimited, ReadingError, type Usage } from './providers'

const directory = join(homedir(), '.local/share/fuel-gauge')
const latest = join(directory, 'latest.json')
type Provider = string
type Reading = Usage & { setUp: boolean; ok: boolean; lastOkAt: string | null; reason?: string; error: string | null; stale?: boolean }
type Snapshot = { updatedAt: string; refreshMinutes: number; providers: Partial<Record<Provider, Reading>> }

const minuteMs = 60_000
const tooltip = 'Click for the full usage overview and settings'
const displayKeys = new Set(['hoverSummary', 'hiddenProviders', 'statusBarProviders'])
let display = { hover: false, hidden: new Set<string>(), chosen: [] as string[] }
let shown: Shown | null = null
let refreshMinutes = defaultRefreshMinutes
let settingsRevision = 0
let lastRefreshAt: number | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let displayTimer: ReturnType<typeof setInterval> | undefined
let inFlight: Promise<Status> | undefined
let disposed = false
const subscriptions: { dispose(): void }[] = []
// Rate-limited providers are not asked again until `until`; kept in storage across restarts.
type Hold = { until: number; strikes: number }
let holds: Record<string, Hold> | undefined
type Status = { text: string; tone: 'neutral' | 'warning'; tooltip: string }

export default function activate(orca: OrcaWorkerApi): void {
  disposed = false
  subscriptions.push(
    orca.commands.register('fuel-gauge.refresh', () => { void refresh(orca) }),
    orca.commands.register('fuel-gauge.open', openPanel),
    orca.panels.handle('refresh', () => refresh(orca)),
    orca.panels.handle('overview', async () => {
      try {
        // A JSON round trip drops undefined fields, which the panel bridge refuses.
        return JSON.parse(JSON.stringify(await overview()))
      } catch (error) {
        orca.log(`Fuel Gauge could not build the usage overview: ${(error as Error).message}`)
        throw error
      }
    }),
    orca.settings.onDidChange(({ key }) => {
      if (key === 'refreshMinutes') void applySettings(orca)
      if (displayKeys.has(key)) void applyDisplay(orca)
    })
  )
  // Repaints the status bar's age once a minute; it does not fetch anything or touch the panel.
  displayTimer = setInterval(() => { void paintStatus(orca) }, minuteMs)
  void applyDisplay(orca).then(() => applySettings(orca))
}

/** Tells open panels that the snapshot or display settings changed, and only then. */
function notifyPanels(orca: OrcaWorkerApi): void {
  try { orca.panels.post('changed') } catch {}
}

/** Picks up the last snapshot after a restart, so the status bar and panel show it at once. */
async function restore(): Promise<void> {
  if (lastRefreshAt !== undefined) return
  const previous = await readJson(latest).catch(() => null) as Snapshot | null
  const timestamp = typeof previous?.updatedAt === 'string' ? Date.parse(previous.updatedAt) : NaN
  if (lastRefreshAt !== undefined || !Number.isFinite(timestamp)) return
  lastRefreshAt = timestamp
  shown = previous as Shown
}

async function applyDisplay(orca: OrcaWorkerApi): Promise<void> {
  const values = await orca.settings.get().catch(() => ({} as Record<string, unknown>))
  display = {
    hover: values.hoverSummary === true,
    hidden: new Set(parseList(values.hiddenProviders)),
    chosen: parseList(values.statusBarProviders)
  }
  if (lastRefreshAt !== undefined) await paintStatus(orca)
  notifyPanels(orca)
}

/** What the overview panel draws: every set-up provider with its windows, plus the display settings. */
async function overview() {
  await restore()
  return {
    updatedAt: shown?.updatedAt ? Date.parse(shown.updatedAt) : null,
    hover: display.hover,
    hidden: formatList(display.hidden),
    chosen: formatList(display.chosen),
    providers: reportingProviders(shown).map(([id, reading]) => ({
      id, name: providerName(id), logo: hasLogo(id), ok: reading.ok, stale: !!reading.stale,
      reason: reading.ok ? null : reading.reason ?? reading.error ?? 'unknown error',
      lastOkAt: reading.lastOkAt ? Date.parse(reading.lastOkAt) : null,
      headline: headline(reading), lines: providerLines(reading),
      // Agents that read this account (Claude Agent Teams uses Claude's) share its card.
      alsoUsedBy: Object.keys(sharesAccount)
        .filter((other) => sharesAccount[other] === id && shown?.providers?.[other]).map(providerName)
    })),
    quiet: quietProviders(shown).map(providerName)
  }
}

async function openPanel(_args: unknown, { signal }: { signal: AbortSignal }): Promise<void> {
  // The worker API has no panel opener. Use the local Orca CLI with this install's key, which is
  // the folder Orca installed it under (plugins/<publisher>.fuel-gauge/<content hash>/...), so it
  // works for a folder install (local.fuel-gauge) and a GitHub install alike.
  const installedKey = fileURLToPath(import.meta.url).split(sep).reverse().find((part: string) => part.endsWith('.fuel-gauge'))
  const key = installedKey ?? 'local.fuel-gauge'
  const args = ['plugin', 'open', key, '--panel', 'overview', '--environment', 'local', '--json']
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const bundledCli = resources && join(resources, 'app.asar.unpacked', 'out', 'cli', 'index.js')
  const options = { signal, timeout: 5000, windowsHide: true }
  if (bundledCli && await access(bundledCli).then(() => true, () => false)) {
    await run(process.execPath, [bundledCli, ...args], {
      ...options,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
  } else {
    await run(process.env.ORCA_CLI_COMMAND || (process.platform === 'linux' ? 'orca-ide' : 'orca'), args, options)
  }
}

async function applySettings(orca: OrcaWorkerApi): Promise<void> {
  const revision = ++settingsRevision
  const value = await orca.settings.get('refreshMinutes').catch(() => undefined)
  if (disposed || revision !== settingsRevision) return
  refreshMinutes = parseRefreshMinutes(value) ?? defaultRefreshMinutes
  clearTimeout(refreshTimer)
  if (inFlight) {
    void paintStatus(orca)
    await inFlight
  }
  await restore()
  if (disposed || revision !== settingsRevision) return
  // A restart or a new interval does not fetch early: the next check stays one interval after
  // the last one, so reinstalling or reopening Orca never adds calls to the providers.
  const due = lastRefreshAt === undefined ? 0 : lastRefreshAt + refreshMinutes * minuteMs - Date.now()
  if (due <= 0) {
    void refresh(orca)
    return
  }
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => { void refresh(orca) }, due)
  await paintStatus(orca)
  notifyPanels(orca)
}

export async function deactivate(): Promise<void> {
  disposed = true
  clearTimeout(refreshTimer)
  clearInterval(displayTimer)
  for (const subscription of subscriptions.splice(0)) subscription.dispose()
  await inFlight
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

function waitText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / minuteMs))
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`
}

/** The last good windows and balances, kept on a rate-limited reading so they stay visible.
 *  `ok` stays false, so the skill still treats the provider as not reporting. */
function heldReading(previous: Reading | undefined, setUp: boolean, lastOkAt: string | null, reason: string): Reading {
  const keep = previous && (previous.windows.length || previous.balances?.length)
  return {
    windows: keep ? previous.windows : [],
    ...(keep && previous.balances ? { balances: previous.balances } : {}),
    reason, setUp, ok: false, lastOkAt, error: reason,
    ...(keep ? { stale: true } : {})
  }
}

async function readProvider(
  id: string, adapter: ReturnType<typeof adapters>[string], previous: Reading | undefined, lastOkAt: string | null
): Promise<Reading | undefined> {
  const hold = holds?.[id]
  const now = Date.now()
  if (hold && hold.until > now) {
    return heldReading(previous, previous?.setUp ?? true, lastOkAt,
      `usage endpoint is rate limiting requests; next try in ${waitText(hold.until - now)}`)
  }
  let setUp = true
  try {
    const query = await adapter.detect()
    if (!query) {
      setUp = false
      if (!lastOkAt) return
      throw new ReadingError('local login no longer found')
    }
    const reading = await query()
    if (!reading.windows.length && !reading.balances?.length) throw new ReadingError('no quota or balance in the reply')
    if (holds) delete holds[id]
    return { ...reading, setUp, ok: true, lastOkAt: new Date().toISOString(), error: null }
  } catch (error) {
    if (error instanceof RateLimited) {
      // Back off: Retry-After when given, else 15 minutes doubling up to 1 hour. Anthropic's
      // usage endpoint limits short bursts (Orca's own usage display polls it with the same login),
      // so the next normal check usually succeeds.
      const strikes = (hold?.strikes ?? 0) + 1
      const wait = Math.max(minuteMs, error.retryAfterMs ?? Math.min(15 * minuteMs * 2 ** (strikes - 1), 60 * minuteMs))
      holds = { ...holds, [id]: { until: now + wait, strikes } }
      return heldReading(previous, setUp, lastOkAt, `${error.message}; next try in ${waitText(wait)}`)
    }
    const reason = error instanceof ReadingError ? error.message : 'unable to read usage'
    return { reason, setUp, ok: false, windows: [], lastOkAt,
      error: reason }
  }
}

async function writeSnapshot(snapshot: Snapshot): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = join(directory, `.latest-${randomUUID()}.tmp`)
  try {
    await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    await rename(temp, latest)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

function refresh(orca: OrcaWorkerApi): Promise<Status> {
  if (inFlight) return inFlight
  clearTimeout(refreshTimer)
  inFlight = refreshOnce(orca)
  return inFlight
}

async function refreshOnce(orca: OrcaWorkerApi): Promise<Status> {
  try {
    const previous = await readJson(latest) as Snapshot | null
    holds ??= (await orca.storage.get('holds').catch(() => null) ?? {}) as Record<string, Hold>
    const ignoreFile = await readJson(join(directory, 'ignored-providers.json'))
    const ignored = new Set(Array.isArray(ignoreFile) ? ignoreFile : [])
    const state = (await orca.storage.get('lastOkAt').catch(() => null) ?? {}) as Partial<Record<Provider, string>>
    const installed = await inventory()
    const providers = adapters(installed)
    const ids = Object.keys(providers).filter((id) => !ignored.has(id))
    const readings = await Promise.all(ids.filter((id) => !sharesAccount[id]).map(async (id) =>
      [id, await readProvider(id, providers[id], previous?.providers?.[id],
        previous?.providers?.[id]?.lastOkAt ?? state[id] ?? null)] as const
    ))
    const snapshot: Snapshot = { updatedAt: new Date().toISOString(), refreshMinutes, providers: {} }
    for (const [id, reading] of readings) {
      if (!reading) continue
      snapshot.providers[id] = reading
      if (reading.lastOkAt) state[id] = reading.lastOkAt
    }
    // Claude Agent Teams uses the Claude login, so it reuses Claude's reading instead of asking
    // the same usage endpoint twice.
    for (const id of ids) {
      const source = sharesAccount[id] && snapshot.providers[sharesAccount[id]]
      if (source && installed.has(id)) snapshot.providers[id] = { ...source }
    }
    if (!disposed) {
      await writeSnapshot(snapshot)
      lastRefreshAt = Date.parse(snapshot.updatedAt)
      shown = snapshot as Shown
      await orca.storage.set('lastOkAt', state).catch(() => {})
      await orca.storage.set('holds', holds).catch(() => {})
      notifyPanels(orca)
    }
  } catch {
    orca.log('Fuel Gauge could not refresh the shared snapshot.')
  }
  try {
    return await paintStatus(orca)
  } finally {
    inFlight = undefined
    if (!disposed) refreshTimer = setTimeout(() => { void refresh(orca) }, refreshMinutes * minuteMs)
  }
}

function formatAge(ageMs: number): string {
  const minutes = Math.floor(ageMs / minuteMs)
  if (minutes === 0) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function currentStatus(): Status {
  const age = lastRefreshAt === undefined ? undefined : Math.max(0, Date.now() - lastRefreshAt)
  const active = age !== undefined && age <= 1.5 * refreshMinutes * minuteMs
  const label = age === undefined ? 'inactive' : active ? formatAge(age) : `inactive (${formatAge(age)})`
  return {
    text: statusText(shown, display.chosen, label),
    tone: active ? 'neutral' : 'warning',
    tooltip: display.hover ? hoverSummary(shown, display.hidden, 'Click for full overview') : tooltip
  }
}

async function paintStatus(orca: OrcaWorkerApi): Promise<Status> {
  const status = currentStatus()
  try {
    if (!disposed) {
      await orca.host.call('statusBar.update', { id: 'fuel-gauge', ...status })
    }
  } catch {
    orca.log('Fuel Gauge could not update the status bar.')
  }
  return status
}
