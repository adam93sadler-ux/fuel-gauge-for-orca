# Changelog

## Unreleased

- Repository moved to github.com/adamski93/fuel-gauge-for-orca (the GitHub account was renamed from adam93sadler-ux). Installing from GitHub now gives the plugin ID `adamski93.fuel-gauge`; anyone who installed under the old name should uninstall `adam93sadler-ux.fuel-gauge` and reinstall with `orca plugin install adamski93/fuel-gauge-for-orca`. See the README.

## 0.4.0 - 2026-12-01

Fuel Gauge now shows the usage it reads. It used to keep the status bar minimal because Orca showed usage itself; Orca's built-in usage display has since stopped showing Antigravity, and it doesn't show every provider Fuel Gauge reads.

- Clicking Fuel Gauge in the status bar now opens a designed usage panel. The **Usage** tab shows a card per provider with its logo, a bar for every usage window (percent used and time until reset) and balances. The **Settings** tab holds the refresh interval, the hover setting and a card per provider with its switches.
- Every provider card shows the provider's own logo (from Lobe Icons, MIT), bundled with the plugin; agents with no openly licensed logo get a lettered tile. See NOTICE.md.
- Added a one-line usage summary on hover, such as `Claude 5h 25% · wk 60% | Codex wk 70%`. Every percent names its window. Off by default; turn it on in Settings.
- Added **Show in status bar**: pick providers to add to the status bar text with their most-used windows. Nothing is selected by default.
- Each provider can be hidden from the panel and hover summary.
- The panel keeps showing the last overview while Fuel Gauge refreshes or restarts, and retries before it reports a problem.
- Fewer calls to provider usage endpoints: restarting Orca or the plugin, or changing the interval, no longer checks early (the next check stays one interval after the last), and Claude Agent Teams reuses Claude's reading instead of asking the same endpoint again. Its usage appears on the Claude card.
- When a provider rate limits Fuel Gauge, it backs off (Retry-After when given, else 15 minutes doubling to 1 hour, remembered across restarts) and keeps showing the last good reading, marked as old. The snapshot still marks that provider as not reporting, so the skill's routing is unchanged.
- The panel only redraws when the snapshot or settings change; reset countdowns tick once a minute while it is visible.
- Install straight from GitHub: `orca-plugin.json` now sits at the top of the repository (its code stays in `plugin/`), so `orca plugin install adamski93/fuel-gauge-for-orca` and pasting the GitHub link into **Settings → Plugins → Install plugin** work. A downloaded copy installs with `orca plugin install .` from its main folder; `./plugin` no longer works. Clicking the status bar item opens the panel whatever key Orca installed the plugin under.
- Docs: rewrote the install instructions as numbered steps for newcomers, with a troubleshooting list.
- Upgrading from 0.3.0: uninstall the old copy, install from the new source and approve the new fingerprint (see the README).

## 0.3.0

- Added a refresh interval of 1 to 1440 whole minutes for all providers, with a 15-minute default. Change it from the status bar controls or Orca plugin settings. The status bar controls also include **Refresh now**.
- During heavy testing, fixed polling missed allowances running out in time and some jobs stopped on usage limits. Shorter intervals help during heavy sessions, and longer intervals fit light use.

## 0.2.0

Detect every Orca agent, report unknown allowances explicitly and add experimental Gemini, Cursor, Kimi, ZCode, Amp and Hermes readers. Claude Agent Teams shares the Claude account reader.

## 0.1.0

Initial public release with four provider readers, status-bar refresh, local usage snapshots and the companion routing skill.
