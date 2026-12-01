# ![Fuel Gauge for Orca — Route each tier to the provider with room.](docs/hero.svg)

Fuel Gauge pairs an Orca status-bar plugin with an agent skill. The plugin reads provider allowances and reset times. When an orchestrating agent assigns a job, the skill helps it find a model at the requested tier on a provider with enough room to finish. Use subscriptions before their allowances reset and save metered APIs for last.

![Provider readings flow through the plugin and local snapshot into the routing skill](docs/architecture.svg)

## Adaptive routing

The orchestrator chooses the tier. The skill compares usage windows, recent burn rate and upcoming resets across eligible subscriptions. For example, a Strong job can move from Codex to Claude when the Codex window is nearly spent. If no subscription can carry the job at its tier, the orchestrator presents the options to the owner before downgrading or spending money. The skill's model table is illustrative and should be updated for your account.

![Strong job moves from a nearly exhausted Codex window to Claude, with the API held in reserve](docs/tier-routing.svg)

The matrix shows four providers as an example. Fuel Gauge knows all **45 agents Orca can launch**: it detects which are installed, reads usage wherever the provider exposes it, and lists the rest as installed with no usage data. See [Supported providers](#supported-providers) and [docs/providers.md](docs/providers.md).

## Supported providers

| Provider | How billed | What Fuel Gauge can read | Status |
|---|---|---|---|
| claude | Subscription or API | ✓ OAuth windows | tested |
| claude-agent-teams | Shared Claude account | ✓ Shared Claude windows | experimental |
| codebuddy | Free or subscription credits | — Installation only | experimental |
| openclaude | Selected model backend | — Installation only | experimental |
| codex | ChatGPT plan or API | ✓ ChatGPT windows | tested |
| autohand | Plan credits | — Installation only | experimental |
| ante | Local inference or selected backend | — Installation only | experimental |
| trae | Free access or selected backend | — Installation only | experimental |
| opencode | Selected backend (hosted or local) | — Installation only | experimental |
| opencode2 | Selected backend (hosted or local) | — Installation only | experimental |
| mimo-code | Token plan or API | — Installation only | experimental |
| pi | Selected backend (hosted or local) | — Installation only | experimental |
| omp | Selected backend (hosted or local) | — Installation only | experimental |
| prime-agent | Inference API or selected backend | — Installation only | experimental |
| qoder | Plan or credits | — Installation only | experimental |
| qoder-cn | Plan or credits | — Installation only | experimental |
| gemini | Google plan or API | ~ Google OAuth quota buckets | experimental |
| antigravity | Google plan | ✓ Model pools | tested |
| aider | Selected backend (hosted or local) | — Installation only | experimental |
| goose | Selected backend (hosted or local) | — Installation only | experimental |
| amp | Plan or credits | ~ Free allowance and individual credit balance | experimental |
| kilo | Selected backend (hosted or local) | — Installation only | experimental |
| kiro | Plan or credits | — Installation only | experimental |
| crush | Selected backend (hosted or local) | — Installation only | experimental |
| aug | Plan or credits | — Installation only | experimental |
| cline | Selected backend (hosted or local) | — Installation only | experimental |
| freebuff | Free tier | — Installation only | experimental |
| codebuff | Plan or credits | — Installation only | experimental |
| command-code | Monthly model credits | — Installation only | experimental |
| continue | Selected backend (hosted or local) | — Installation only | experimental |
| cursor | Plan or credits | ~ File-backed CLI monthly usage | experimental |
| droid | Plan or credits | — Installation only | experimental |
| kimi | Plan or credits | ~ Managed OAuth quota | experimental |
| mistral-vibe | Plan or API | — Installation only | experimental |
| qwen-code | Selected model backend | — Installation only | experimental |
| rovo | Plan or credits | — Installation only | experimental |
| hermes | Selected backend (hosted or local) | ~ Default-profile Codex | experimental |
| openclaw | Selected backend (hosted or local) | — Installation only | experimental |
| copilot | Plan or credits | — Installation only | experimental |
| grok | Grok plan or API | — Installation only | experimental |
| muse | API token usage | — Installation only | experimental |
| dsh | API balance | ✓ DeepSeek balance | tested |
| zcode | Coding plan or API | ~ Legacy Coding Plan quota | experimental |
| devin | Plan or credits | — Installation only | experimental |
| jcode | Subscription or selected backend | — Installation only | experimental |

[Detection and account sources](docs/providers.md)

## Install

You'll copy a few commands into a terminal. No coding needed. The easiest place to run them is a terminal inside Orca. Keep Orca open while you do.

### 1. Check your Orca version

You need **Orca 1.4.248 or newer**. To check, run:

```sh
orca --version
```

If your terminal can't find `orca`, see [Troubleshooting install](#troubleshooting-install).

### 2. Download the code

If you have Git, run these two lines:

```sh
git clone https://github.com/adam93sadler-ux/fuel-gauge-for-orca.git
cd fuel-gauge-for-orca
```

No Git? Open the [GitHub page](https://github.com/adam93sadler-ux/fuel-gauge-for-orca), click the green **Code** button, then **Download ZIP**. Unzip it, then use `cd` in your terminal to go into the unzipped folder (usually called `fuel-gauge-for-orca-main`). It's the folder that has `plugin` and `skill` inside it.

Put the folder somewhere you can keep it. You'll need it again for updates, and the optional skill in step 6 runs from it.

### 3. Run the install command

From that folder, run:

```sh
orca plugin install ./plugin
```

**It has to point at the `plugin` folder.** The main project folder won't work, and neither will the GitHub web address. Orca looks for a file called `orca-plugin.json` (the plugin's description file), and that file is inside `plugin`.

### 4. Approve it (this is what actually installs it)

**Nothing is installed yet.** The first run only shows you what the plugin will be allowed to do, followed by a code called a fingerprint. Part of the output looks like this:

```text
local.fuel-gauge 0.3.0 needs approval before it can run.
Approving Fuel Gauge (local.fuel-gauge 0.3.0) grants:
- Runs its own code in a separate Node.js process on the Orca host, with your user account’s access to that machine.
...
Fingerprint: ap1-0123456789abcdef0123456789abcdef
```

This access is called "trusted-worker". It means the plugin runs with the same access to your computer as you have, so only approve code you trust. Read [Privacy and limitations](#privacy-and-limitations) to see how it uses your logins before you decide.

If you're happy, run the command again and add `--approve` followed by **your** fingerprint:

```sh
orca plugin install ./plugin --approve ap1-0123456789abcdef0123456789abcdef
```

The code above is only an example and won't work for you. Copy the one Orca printed. The output also ends with the full approval command, ready to copy.

To check that it worked, run `orca plugin list`. You should see `local.fuel-gauge` marked `running`, and **Fuel Gauge** in Orca's status bar.

**Prefer clicking?** In Orca, go to **Settings → Plugins**, choose **Install plugin**, open the **Local folder** tab and enter the full path to the `plugin` folder. Read what Orca shows you before you confirm. If the plugin isn't running afterwards, enable it on the same Plugins page.

### 5. Turn it on, if it's disabled

Skip this if the plugin is already running. If it's disabled, run:

```sh
orca plugin enable local.fuel-gauge
```

This also takes two runs. Copy the fingerprint from this output (don't assume the one from step 4 still works), then run:

```sh
orca plugin enable local.fuel-gauge --approve <fingerprint>
```

Replace `<fingerprint>`, including the `<` and `>`, with the code Orca printed.

### 6. Optional: add the companion skill

The plugin works without this. The skill helps your AI agent choose a provider that still has room for the next job. These commands are for macOS and Linux, and the skill needs Bash and Python 3.

Still in the `fuel-gauge-for-orca` folder, link the skill into your agent's skills folder. For an agent using the shared skills folder:

```sh
mkdir -p ~/.agents/skills
ln -s "$PWD/skill" ~/.agents/skills/fuel-gauge
```

If your agent uses a different skills folder, use that one in both commands. Claude Code, for example, uses `~/.claude/skills`.

This creates a shortcut, not a copy, so don't move or delete the downloaded folder. To see a reading yourself, run `./skill/scripts/read-usage.sh`.

### Troubleshooting install

- **`orca` isn't found, or something else opens.** Try a terminal inside Orca. For other terminals, register the command in Orca's Settings, under **Command line**. On Linux the registered command is `orca-ide`, so type that in place of `orca`. (On Linux, plain `orca` may be the GNOME screen reader, a different program.)
- **"is not an installable plugin: unreadable orca-plugin.json", or "Could not download … unreadable orca-plugin.json".** You pointed Orca at the wrong place, such as the main folder, the `skill` folder or the GitHub address. Go into the downloaded folder and run `orca plugin install ./plugin`.
- **"is not a folder on the Orca host".** Your terminal is probably in the wrong place. `cd` into the downloaded folder (the one containing `plugin` and `skill`) and try again. If you ran `cd plugin`, go back up with `cd ..`.
- **I ran the command, but nothing happened.** You've probably only done the first run. "needs approval" is expected. Run it again with `--approve` and your fingerprint, as in step 4.
- **My fingerprint is rejected.** A fingerprint only works for the exact plugin files and access it was made for. Run the command again without `--approve`, then use the new code.
- **Orca says plugins are turned off (`plugin_system_disabled`).** In **Settings → Plugins**, click **Turn on plugins**, then try again.
- **Orca is too old, or `orca plugin` isn't recognised.** Check `orca --version`. If it's below 1.4.248, update Orca and try again.
- **How do I update?** If you used Git, go into the folder and run `git pull`. If you used the ZIP, download it again and replace your old folder with the new one, keeping the same name and location. Then run `orca plugin install ./plugin` again. If Orca asks for approval, review the access and run it again with the **new** fingerprint. Expect this when the plugin's files or contributions (such as its panels and commands) have changed.

## Configuration

![Status bar examples showing a recent refresh and an inactive gauge](docs/status-bar.svg)

Click **Fuel Gauge** in the status bar to open its controls. The minutes field shows the current interval. Enter a whole number from 1 to 1440 and choose **Save interval** or press Enter. Invalid input uses the 15-minute default. Choose **Refresh now** to check all providers immediately, or use **Fuel Gauge: Refresh now** from the command palette.

The same setting is available in Orca under **Settings → Plugins → Fuel Gauge**. Changes take effect immediately and apply to every provider.

During heavy testing, fixed polling missed allowances running out in time and some jobs stopped on usage limits. Use a shorter interval for heavy sessions and a longer one for light use. The default is 15 minutes.

The bar becomes inactive after 1.5 refresh intervals. Its age describes the last snapshot write. Check each provider’s status for individual failures.

To skip providers, create a JSON array at `~/.local/share/fuel-gauge/ignored-providers.json`, for example `["antigravity", "deepseek"]`. Remove an ID to resume collection.

## Snapshot format

The plugin atomically replaces `~/.local/share/fuel-gauge/latest.json`. This fictional snapshot has one configured provider. Percentages measure usage consumed and reset timestamps use UTC.

```json
{
  "updatedAt": "2026-01-01T10:00:00Z",
  "refreshMinutes": 15,
  "providers": {
    "codex": {
      "setUp": true, "ok": true, "lastOkAt": "2026-01-01T10:00:00Z", "error": null,
      "windows": [{"name": "5h", "usedPercent": 23, "resetsAt": "2026-01-01T12:00:00Z", "minutes": 300}]
    }
  }
}
```

Balance readings include a `balances` array of currency and total pairs. A failed reading includes an error and the last successful timestamp if known. Ignored providers are omitted.

## Privacy and limitations

The plugin uses local logins. Direct authenticated requests go only to the corresponding provider host and reject redirects. Antigravity delegates to the local provider CLI. Some usage endpoints are unofficial and may change. A missing login, incompatible CLI or changed response can leave a provider without a reading. The skill keeps up to 500 local history entries and tracks providers that stop reporting. Treat snapshots, balances and transcripts as private. See [Security](SECURITY.md).

## FAQ

**Does the plugin launch jobs?** The orchestrating agent makes the routing decision. The status bar collects readings and supports manual refresh.

**Can the skill run without the plugin?** When a snapshot is absent or older than twice its refresh interval, the reader checks local Codex session logs and Claude limit rejections. Antigravity quota and DeepSeek balance then require an owner-supplied reading.

## Contributing and license

See [contributing guidelines](CONTRIBUTING.md) and the [changelog](CHANGELOG.md). Released under the [MIT License](LICENSE).
