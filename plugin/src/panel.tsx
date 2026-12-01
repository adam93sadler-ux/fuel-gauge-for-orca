import {
  Box, Button, Callout, EmptyState, Heading, Image, Input, Progress, RelativeTime, Row, Switch, Tab, Tabs, Text,
  atom, plugin, read, set, settings, type PanelContext
} from 'orca'
import { defaultRefreshMinutes, parseRefreshMinutes } from './interval'
import { untilReset } from './display'

type Line = { label: string; percent: number | null; value: string; resetAt: number | null }
type ProviderView = {
  id: string; name: string; logo: boolean; ok: boolean; stale: boolean; reason: string | null
  lastOkAt: number | null; headline: string; lines: Line[]; alsoUsedBy: string[]
}
type Overview = {
  updatedAt: number | null; hover: boolean; hidden: string; chosen: string
  providers: ProviderView[]; quiet: string[]
}

const minutes = atom('')
const ready = atom(false)
const saving = atom(false)
const refreshing = atom(false)
const notice = atom('')
const tab = atom('fuel-gauge.tab', 'usage', { persist: 'plugin' })
// The last overview the worker sent. It stays on screen while a newer one loads, so a refresh
// or a worker restart (such as a plugin update) never blanks the panel.
const usage = atom<Overview | null>(null)
let usageJson = ''
// Reset countdowns are worked out here from each window's reset time, so they stay current
// without asking the worker again; this ticks once a minute while the panel is visible.
const now = atom(Date.now())
const loadFailed = atom(false)
const settingNotice = atom('')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function loadOverview(signal?: AbortSignal): Promise<void> {
  // The worker can be starting or restarting; give it a few tries before calling it a failure.
  for (const delay of [0, 500, 1500, 3000]) {
    if (delay) await wait(delay)
    if (signal?.aborted) return
    try {
      const next = await plugin.request('overview') as unknown as Overview
      const json = JSON.stringify(next)
      // Redraw only when something actually changed.
      if (json !== usageJson) {
        usageJson = json
        set(usage, next)
      }
      if (read(loadFailed)) set(loadFailed, false)
      return
    } catch {
      // Try again.
    }
  }
  if (!signal?.aborted) set(loadFailed, true)
}

export function setup({ subscriptions, signal, visible }: PanelContext): void {
  const tick = setInterval(() => {
    if (read(visible)) set(now, Date.now())
  }, 60_000)
  signal.addEventListener('abort', () => clearInterval(tick))
  const loadInterval = async () => {
    try {
      const value = await settings.get('refreshMinutes')
      if (signal.aborted) return
      set(minutes, String(parseRefreshMinutes(value) ?? defaultRefreshMinutes))
      set(ready, true)
    } catch {
      if (!signal.aborted) set(notice, 'Could not load the refresh interval.')
    }
  }
  subscriptions.push(settings.onDidChange(({ key }) => {
    if (key === 'refreshMinutes') void loadInterval()
    else void loadOverview(signal)
  }), plugin.on('changed', () => { void loadOverview(signal) }))
  void loadInterval()
  void loadOverview(signal)
}

async function save(value: string): Promise<void> {
  if (!read(ready) || read(saving)) return
  const parsed = parseRefreshMinutes(value)
  const interval = parsed ?? defaultRefreshMinutes
  set(saving, true)
  try {
    await settings.set('refreshMinutes', interval)
    set(minutes, String(interval))
    set(notice, parsed === undefined ? 'Invalid interval. Using the 15-minute default.' : 'Interval saved.')
  } catch {
    set(notice, 'Could not save the refresh interval.')
  } finally {
    set(saving, false)
  }
}

async function refreshNow(): Promise<void> {
  if (read(refreshing)) return
  set(refreshing, true)
  try {
    await plugin.request('refresh', undefined, { timeoutMs: 60_000 })
    await loadOverview()
  } catch {
    set(notice, 'Could not refresh Fuel Gauge. It will try again on its next scheduled check.')
  } finally {
    set(refreshing, false)
  }
}

function list(value: string): string[] {
  return value.split(/[\s,]+/).filter(Boolean)
}

async function saveSetting(key: string, value: boolean | string): Promise<void> {
  try {
    await settings.set(key, value)
    set(settingNotice, '')
  } catch {
    set(settingNotice, 'Could not save that setting. Try again, or change it in Settings → Plugins → Fuel Gauge.')
  }
  await loadOverview()
}

function toggle(key: 'hiddenProviders' | 'statusBarProviders', current: string, id: string, on: boolean): Promise<void> {
  const ids = list(current).filter((value) => value !== id)
  return saveSetting(key, (on ? [...ids, id] : ids).join(', '))
}

function Logo({ provider }: { provider: Pick<ProviderView, 'id' | 'name' | 'logo'> }) {
  if (provider.logo) return <Image src={`plugin/assets/logos/${provider.id}.png`} alt={`${provider.name} logo`} size="xs" />
  return (
    <Box width={28} height={28} radius="md" background="muted" align="center" justify="center" shrink={false}>
      <Text weight="semibold" size="sm">{provider.name.slice(0, 1)}</Text>
    </Box>
  )
}

function ProviderHeader({ provider, aside }: { provider: ProviderView; aside?: string }) {
  return (
    <Row gap="sm" align="center" justify="between">
      <Row gap="sm" align="center">
        <Logo provider={provider} />
        <Box gap="none">
          <Text weight="semibold">{provider.name}</Text>
          {provider.alsoUsedBy.length > 0 && (
            <Text size="xs" muted>Also covers {provider.alsoUsedBy.join(', ')}</Text>
          )}
        </Box>
      </Row>
      {aside && <Text size="sm" muted>{aside}</Text>}
    </Row>
  )
}

function UsageCard({ provider }: { provider: ProviderView }) {
  return (
    <Box border radius="lg" background="card" padding="md" gap="md">
      <ProviderHeader provider={provider} />
      {provider.stale && (
        <Text size="sm" muted>
          Rate limited, so showing the last reading
          {provider.lastOkAt ? <> from <RelativeTime at={provider.lastOkAt} /></> : null}. It tries again later on its own.
        </Text>
      )}
      {!provider.ok && !provider.stale && (
        <Callout tone="warning" title="Not reporting">
          <Text size="sm">
            {provider.reason ? provider.reason[0].toUpperCase() + provider.reason.slice(1) : 'Unknown error'}.{' '}
            {provider.lastOkAt ? <>Last reading <RelativeTime at={provider.lastOkAt} />.</> : null}
          </Text>
        </Callout>
      )}
      {provider.lines.map((line) => line.percent === null ? (
        <Row key={`${line.label}-${line.value}`} justify="between" align="center">
          <Text size="sm" muted>{line.label}</Text>
          <Text weight="semibold">{line.value}</Text>
        </Row>
      ) : (
        <Box key={line.label} gap="xs">
          <Row justify="between" align="center" gap="sm">
            <Text size="sm">{line.label}</Text>
            <Text size="sm" muted>
              {resetText(line)}
            </Text>
          </Row>
          <Progress label={`${provider.name} ${line.label}: ${line.value}`} labelHidden value={line.percent} />
        </Box>
      ))}
    </Box>
  )
}

function resetText(line: Line): string {
  const reset = untilReset(line.resetAt, read(now))
  return reset ? `${line.percent}% · resets in ${reset}` : `${line.percent}%`
}

function OverviewTab({ view }: { view: Overview }) {
  const hidden = list(view.hidden)
  const shown = view.providers.filter((provider) => !hidden.includes(provider.id))
  return (
    <Box gap="md" paddingY="sm">
      <Row justify="between" align="center" gap="sm">
        <Text size="sm" muted>
          {view.updatedAt ? <>Updated <RelativeTime at={view.updatedAt} /></> : 'Not refreshed yet'}
        </Text>
        <Button size="sm" icon="refresh" variant="outline" disabled={read(refreshing)} onPress={refreshNow}>
          {read(refreshing) ? 'Refreshing…' : 'Refresh now'}
        </Button>
      </Row>
      {read(notice) && <Text size="sm">{read(notice)}</Text>}
      {!shown.length && (
        <EmptyState
          icon="gauge"
          title={view.providers.length ? 'All providers are hidden' : 'No usage data yet'}
          description={view.providers.length
            ? 'Turn providers back on in the Settings tab.'
            : 'Fuel Gauge has not read any provider usage yet. Choose Refresh now, or sign in to an agent first.'}
        />
      )}
      {shown.map((provider) => <UsageCard key={provider.id} provider={provider} />)}
    </Box>
  )
}

function SettingsTab({ view }: { view: Overview }) {
  const disabled = !read(ready) || read(saving)
  const hidden = list(view.hidden)
  const chosen = list(view.chosen)
  return (
    <Box gap="md" paddingY="sm">
      <Box border radius="lg" background="card" padding="md" gap="sm">
        <Text weight="semibold">General</Text>
        <Input
          label="Refresh interval (minutes)"
          value={read(minutes)}
          onChange={(value) => set(minutes, value)}
          onSubmit={save}
          disabled={disabled}
        />
        <Row gap="sm" align="center" wrap>
          <Button size="sm" disabled={disabled} onPress={() => save(read(minutes))}>Save interval</Button>
          <Text size="sm" muted>A whole number from 1 to 1440.</Text>
        </Row>
        {read(notice) && <Text size="sm">{read(notice)}</Text>}
        <Switch
          label="Show usage summary on hover"
          checked={view.hover}
          onChange={(checked) => saveSetting('hoverSummary', checked)}
        />
      </Box>
      <Heading level={3}>Providers</Heading>
      {view.providers.map((provider) => (
        <Box key={provider.id} border radius="lg" background="card" padding="md" gap="sm">
          <ProviderHeader provider={provider} />
          <Switch
            label="Show in overview and hover summary"
            checked={!hidden.includes(provider.id)}
            onChange={(checked) => toggle('hiddenProviders', view.hidden, provider.id, !checked)}
          />
          <Switch
            label="Show in status bar"
            checked={chosen.includes(provider.id)}
            onChange={(checked) => toggle('statusBarProviders', view.chosen, provider.id, checked)}
          />
        </Box>
      ))}
      {view.quiet.length > 0 && (
        <Text size="sm" muted>Installed, but no usage data available: {view.quiet.join(', ')}.</Text>
      )}
      {read(settingNotice) && <Callout tone="warning">{read(settingNotice)}</Callout>}
    </Box>
  )
}

export default function Panel() {
  const view = read(usage)
  if (!view) {
    return (
      <Box padding="md">
        {read(loadFailed)
          ? (
            <Callout tone="warning" title="Usage overview unavailable">
              <Text size="sm">Fuel Gauge's background check did not answer. Close and reopen this panel, or check that the plugin is enabled in Settings → Plugins.</Text>
            </Callout>
          )
          : <Text size="sm" muted>Loading usage…</Text>}
      </Box>
    )
  }
  return (
    <Box padding="md">
      <Tabs label="Fuel Gauge" value={read(tab)} onChange={(value) => set(tab, value)}>
        <Tab value="usage" label="Usage" icon="gauge"><OverviewTab view={view} /></Tab>
        <Tab value="settings" label="Settings" icon="settings"><SettingsTab view={view} /></Tab>
      </Tabs>
    </Box>
  )
}
