# Copilot Credits Monitor for VS Code

**Privacy & safety contract, up front:** this extension reads your Copilot quota from GitHub's **internal, undocumented** endpoint (`api.github.com/copilot_internal/user`) using your existing VS Code GitHub session. It may change or break without notice. Your token is **never logged, never saved** by this extension. **No telemetry.** Local snapshots store only numbers (date, remaining, entitlement) — never prompt content. Remote plan limits are plain validated JSON data, never remote code. [Italiano](README.it.md) · [Guide PDF (IT)](docs/guida-copilot-credits-monitor.pdf) · [Wiki / docs](docs/Home.md)

![Dashboard (sample data)](images/dashboard.png)

## Install (beginner, step by step)

Requirements: VS Code 1.90+, a GitHub account with Copilot (Free/Pro/Pro+/Max/Business/Enterprise).

1. Download the `.vsix` file from this repo's **Releases** page (if no release exists yet, use the developer build below).
2. In VS Code open **Extensions** (left sidebar), click the `...` menu at the top of the panel, choose **Install from VSIX...** and pick the downloaded file.
   Or from a terminal: `code --install-extension copilot-credits-monitor-0.1.0.vsix`
3. Reload the window when VS Code asks (or Command Palette → *Developer: Reload Window*).
4. Sign in to GitHub inside VS Code with the account that has Copilot (account icon, bottom-left).
5. First setup: plan defaults to **Auto** and is detected from your GitHub account (Free included); only use Command Palette → **Copilot Credits: imposta piano** if you want a manual override. Then check Settings → *Copilot Credits Monitor* for workdays (default Mon–Fri) and holidays.
6. Where to look: the **status bar** (bottom right) defaults to one compact combined item, e.g. `🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗94`, with independent AI/completions circles. Hover for remaining counts, today and full provider/model; click for Dashboard, chat/completions provider selection, settings and refresh.

Update: install the newer `.vsix` the same way, it replaces the old version. Uninstall: Extensions panel → gear icon → Uninstall.

### Developer build

```sh
git clone https://github.com/60stech/copilot-credits-monitor.git
cd copilot-credits-monitor
npm install
npm run compile
npm test
```

Then open the folder in VS Code and press **F5** (Extension Development Host). Node 18+ recommended for building. Package a VSIX with `npx @vscode/vsce package`.

![Status bar (sample data)](images/statusbar.png)
![Modelli e task window (sample data)](images/models-task.png)
![Free completions (sample data)](images/completions-free.png)
![Settings (sample data)](images/settings.png)
![Work calendar: holidays, vacation, 1h/2h/4h leave, credits/hour budget (sample data)](images/calendar.png)

**Work calendar & hours:** credits are paced over your real workable hours (default 09:00-18:00, break 13:00-14:00), not calendar days. Mark holidays, vacation and hourly leave of any length (1h, 2h, 4h or decimals such as 1.5h; e.g. 2h leave leaves 6h of an 8h day) in the current-month calendar, editable any time; budget credits/hour, trend and exhaustion forecast recalculate immediately. Full beginner explanation with numeric example: [Calendario e ore lavorative](docs/Calendario-e-ore-lavorative.md).

## What it shows

- **Month %** of AI Credits used, **today %** of the daily workday budget (plan credits ÷ workdays in the month, configurable days and holidays), **month-end projection**, **recalculated daily budget** (remaining ÷ workdays left), **probable exhaustion date/time** (local time) only when the month-end trend exceeds 100% **and** the calculated date falls before the plan reset/expiry reported by the endpoint (estimate at the average configured-workday pace, holidays excluded; trend ≤100% or a date on/after reset keeps the normal projection visible but shows no exhaustion trend/date; already-exhausted is stated without an invented future date), in tooltip, dashboard and Models & tasks; short status-bar date `📈 28/12` can be disabled with `copilotCredits.showExhaustionInStatusBar`, a coloured circle driven by the worse of current month % and month-end trend %: green up to 85%, orange above 85%, red above 95% (thresholds configurable, exact 85 stays green and exact 95 stays orange). Tooltip and dashboard say which metric set the colour.
- **Completions / next edit suggestions** section from the quota snapshot: used/remaining/% and pacing when metered; **"unlimited"** on paid plans (outside the AI Credits meter), Free has 2,000 completions/month. No percentage is invented when the snapshot says unlimited or is absent. Same for the chat snapshot.
- **Model/task breakdown**: the quota endpoint returns **only the total** — there is no official real-time breakdown. Import GitHub's usage report CSV (*Copilot Credits: importa CSV usage*) to see one rectangle per model: length proportional to credits, distinct colour per model, inner segments proportional to that model's task types (segments sum to 100% of the model), with legend, credits, % of total/plan, rows/requests and accessible text. Without a breakdown the dashboard shows an honest empty state. Daily series comes from local snapshots. Estimates are labelled as such, never presented as official GitHub data.

Plans (from 2026-06-01, 1 AI Credit = $0.01, reset on the 1st UTC): Pro 1,500/month, Pro+ 7,000, Max 20,000, Business 1,900/user pooled, Enterprise 3,900/user pooled, Free chat/completions quota comes from the account endpoint (typically 200 chat + 2,000 completions). Annual Pro/Pro+ plans from before the switch stay on premium requests (300/1,500) until renewal: use the `legacyPro`/`legacyProPlus` plan setting.

## How plan limits stay up to date

1. **Your account first**: the entitlement returned by the quota endpoint is the denominator. If GitHub changes your plan, the numbers follow your account with no extension update.
2. **Remote `plans.json`** in this repo (versioned, with source URL): fetched every 24h by default, ETag-aware, short timeout, strict schema validation, cached with fallback to the last good value, then to bundled values. When GitHub changes a flex allotment we update `plans.json` and you get the new limits without reinstalling. A one-time notice shows old → new. Disable with `copilotCredits.remotePlansEnabled: false` (offline/privacy).
3. Priority: manual override > account entitlement > remote config > bundled. The dashboard shows the source and date of the limits in use. Known limit: the remote JSON is not signed; validation bounds the damage to wrong-but-plausible numbers, and your account entitlement still wins.
4. A structural API change by GitHub would need a new extension release.

Full guide: [docs/Home.md](docs/Home.md) (versioned wiki in this repo).

## History, Insights and local SQLite database

Smart compact status bar by default: one combined AI+completions item with two independent circles, complete tooltip and click menu (Dashboard, chat provider, completions provider, settings, refresh); extended separate items remain optional. History lives in a local **SQLite** file in the extension global storage (`copilot-credits-monitor.sqlite`, via sql.js WASM: no fragile native builds), never in your workspace. Typical paths: Windows `%APPDATA%\Code\User\globalStorage\60stech.copilot-credits-monitor\`, macOS `~/Library/Application Support/Code/User/globalStorage/60stech.copilot-credits-monitor/`, Linux `~/.config/Code/User/globalStorage/60stech.copilot-credits-monitor/`. Current month keeps daily detail; past months are compacted into monthly aggregates (daily detail for past months configurable, default 0), raw snapshots kept 7 days by default, retention 13 months. History starts at install unless you backfill by importing GitHub usage CSV reports (deduplicated by file hash). Commands: open data folder, export CSV/JSON, clear history with confirmation. No token, prompt or code content in the DB; account stored only as hash.

- **Partial period**: bought mid-month (e.g. 10 Jan, reset 1 Feb from `quota_reset_date`)? Set `copilotCredits.periodStartDate`: full credits are divided over workdays from purchase to reset only (Pro example 1,500/15 = 100/day instead of 1,500/21 = 71.4). Unknown start = full month plus a settings hint, never invented.
- **Daily average and detail**: dashboard and Models & tasks show average credits per elapsed workday of the effective period (drives the trend, transparent formula), separate calendar average, daily budget and a per-day current-month table with weekends/holidays, snapshot-delta/CSV source and absent days declared. Same for Free completions.
- **Settings calendar**: guided settings → clickable current-month calendar (keyboard Tab + Enter/Space) to mark Holiday/Vacation/Leave/Non-working; saved to settings + SQLite with immediate redistribution of daily budget, trend average, exhaustion date and guardrail. Next month can be prefilled on confirmation with weekends and known Italian holidays.

**Insights** section gives numbered, labelled recommendations (data vs estimate): costliest model/task, average cost per report row, saving simulation if premium-model volume ran on an economy model (declared relative costs), premium share, days over budget, weekend burn, projected overage or unused credits. Context/cache efficiency is only computed if token data exists; otherwise the dashboard says what is missing.

## Task categories, guardrail and Router 60s Tech

Task breakdown categories are **Planning, Ricerche, Programmazione, Debug, Progettazione, Altro/Non classificato** (configurable). Classification is transparent: manual user tag first, then explicit CSV category/tag, then declared heuristics on session title/commands/configurable keywords, never saved code content. Dashboard shows unclassified % and classification sources; correct with **Copilot Credits: correggi categoria task** or set the session tag. Rectangles are per task category segmented by model, with an alternative per-model view segmented by category.

**Guardrail is a soft-lock.** A VS Code extension cannot intercept/forbid Copilot requests or switch models automatically. At 100/110/120...% of the daily budget (configurable, modal optional) it warns, marks status bar/dashboard locked, and requires explicit unlock until the next threshold. Unlocks are logged in SQLite, reset next day, feature can be disabled, VS Code/Copilot are never closed. Calibration learns average credits per category/model from imported history and suggests caps and economy-model use for simple tasks, labelled as estimates.

**Router 60s Tech** is a selectable Copilot custom-agent profile created/updated by **Copilot Credits: piano router modelli**: preview diff, explicit confirmation, backup, rollback, managed-section markers preserving user edits outside the section. Presets: Risparmio, Bilanciato, Qualità. To use it: open Copilot Chat, choose agent **Router 60s Tech**, then write the request. Profile selection is yours; internal model switching happens only if Copilot truly supports the agent `model`/handoff behaviour. **Restore default**: command/dashboard button/guided settings **«Ripristina Router 60s Tech predefinito»** resets only the managed sections to the versioned original install template (`templates/router-60s-tech.default.json`, included in the VSIX): preview diff, confirmation, backup of the current version, user edits outside the markers preserved, undoable via **rollback piano router**, logged in SQLite.

**Chat context optimization** (`copilotCredits.contextPreset`: Risparmio/Bilanciato/Qualità, also in guided settings): Router 60s Tech gets minimum-sufficient-context rules — session summary, relevant files only, never the whole repo by default, per-task file/line/estimated-token limits (e.g. Bilanciato Debug: max 8 files, 350 lines/file, about 20,000 tokens, summary max 20 lines), stable context before variable context for cache reuse, new chat when the task changes, compaction with decisions/open files/errors/next steps. Large/binary/generated-file exclusions are proposed in `.copilotignore` only inside the diff preview with confirmation, backup and rollback; honest warning: `.copilotignore` is not an officially documented GitHub control, official content exclusions are enterprise/organization/repository settings for Business/Enterprise and are not supported in VS Code Edit/Agent mode, so do not use it as an exclusion or security guarantee. Dashboard and Insights show declared estimated context savings (Risparmio -35%, Bilanciato -22%, Qualità -12% context tokens: Bilanciato on 1,000 credits ≈ 220 saved, estimate not measurement) and, if the CSV has input/output/cache token columns, measured average input+cache context, average cache and maximum; without tokens it says what is missing.

![Router 60s Tech selection](images/router-60s-tech.png)

Status bar default is **smart compact**: one combined AI+completions item, with no separate selector/completions/Ollama items competing for space. Free example `🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗94`; Pro `🟢🤖Pro 62% 930/1500↗88 · 🟢⌨∞`. **Two independent circles**: AI and completions colours are calculated separately with 85/95 thresholds on max(current percent, trend). Remaining completions, today, full provider/model, sources and reset stay in the complete tooltip. Click the item for Dashboard, select chat provider, select completions provider, settings and refresh. Different providers stay essential in text, e.g. `🟢🤖Ollama 42% 25/60↗70 · 🟠⌨Free 88% 1760/2000↗94`. Optional **extended** format (`copilotCredits.statusBarFormat=esteso`): separate AI/completions items, adjacent priorities main 1000 > completions 999 > Ollama 998 > selector 997, selector hidden unless `currentChatProviderDisplay=entrambi-uguali`; paid unlimited completions separate only with `showCompletionsStatusBar`. Plan defaults to `auto` detected from the GitHub account; missing/unlimited entitlement never invents used/total.

**Ollama local vs cloud (0.2.9):** a current local Ollama chat always shows `🟢 🤖 Ollama locale ∞`, even if the saved cloud plan is Pro; it never becomes `Ollama Pro budget n/d`. Example with Copilot Free completions: `🟢🤖Ollama∞ · 🟠⌨Free 88% 1760/2000↗94`. Explicit Ollama cloud without API key/balance shows declared `⚪ 🤖 Ollama Pro n/d` and keeps the completions segment/second circle. In Both/unknown mode, weak cloud inference without balance does not replace an available Copilot quota. Selecting a local chat preserves the saved cloud plan.

**Status bar visibility fail-safe (0.2.10):** stable item id/name, immediate placeholder `🟢 🤖 Copilot Credits` during activation before DB/refresh, and a protected update path. On error the item stays visible as `⚪ 🤖 Copilot Credits n/d` with a sanitized tooltip. If you cannot see it, right-click the VS Code status bar and re-enable **Copilot Credits**, then run `Developer: Reload Window`; `Copilot Credits: apri dashboard` / Open Dashboard distinguishes extension activation from a hidden/overflow item.

**60s Tech brand (0.2.10):** real 60 logo as extension icon and an Activity Bar container **60s Tech Credits** with Dashboard/Settings/Calendar/Refresh actions; Activity Bar hover shows the name. VS Code status-bar text cannot embed a custom PNG (codicons/emoji only), so the logo is not in the compact text; status hover uses a MarkdownString with a static SVG data-URI logo, textual **60s Tech Credits** title fallback, then AI/completions details.

**Current-chat provider + calendar today (0.2.11):** stale global participant/manual/last-used Ollama memories no longer override a different or unknown chat. Associations apply only to the identified chat tab; participant evidence expires after 30 minutes on that tab (2 minutes unscoped), manual Copilot for the current chat persists, **Automatic** clears stale state for that chat, and **Copilot Credits: reset associazioni provider chat** clears all associations. Copilot provider mode forces Copilot; Both/unknown with an available Copilot quota defaults to Copilot, never stale `Ollama Pro n/d`. Explicit recent/manual Ollama on the same chat still shows Ollama. Opening the calendar/dashboard forces a quota refresh, and every refresh/status update re-renders open calendar/dashboard panels without closing them or losing calendar view/month. Today's calendar usage is the remaining delta from the previous day's last snapshot in the configured timezone (Free uses the live chat bucket). With no baseline, the first snapshot today is the starting point: later drops show as `≥` estimated detected usage, and credits already used before that first snapshot are shown separately as unattributed instead of a misleading plain zero (e.g. first snapshot 192/200, later 190: `≥2` detected today + `8` unattributed before the first snapshot). SQLite daily usage uses max, so a zero never overwrites a known delta.



Free compact: 🤖 AI and ⌨ completions segments in the same item, independent 85/95 circles and a complete tooltip with remaining counts. Free extended: two separate items, AI prioritised before completions. Undeclared model quota/missing snapshot = `n/d`, never an invented percentage. Probable exhaustion date only when trend >100% and the estimated date is before plan reset/expiry; at/after reset, no date.

## Beginner guide: work hours, leave hours and hourly trend

Primary calculation is in **work hours**; weighted days are a secondary view. Declared editable defaults: work `09:00-18:00`, lunch `13:00-14:00`, **8-hour** day. Partial period example: bought Jan 10, reset Feb 1, 15 workdays × 8 = **120 hours**, Pro 1,500 credits = **12.50 credits/hour**. A 4-hour leave on an 8-hour day is half a workable day: period becomes 116 hours, budget **12.93/hour**. Calendar is editable anytime, including per-day start/end/lunch override, undo/reset/history. Budget credits/hour = plan credits ÷ period hours; real average = used ÷ elapsed work hours; trend = average/hour × period hours, updated each refresh using today's elapsed scheduled hours. Daily table shows workable hours and credits per day. Exhaustion date only when trend >100% and estimated date is before plan reset.

## Ollama, current-chat provider and separate completions

Selectable provider **Copilot / Ollama / Both**. Official Ollama APIs: `GET https://ollama.com/api/balance` and `GET https://ollama.com/api/usage?range=30d&group_by=model` with a Bearer API key; new usage may be delayed, rate limit 10 requests/minute. **API key only in VS Code SecretStorage**, never settings, logs, SQLite or globalState. Updatable `plans.json`: Pay as you go $0 per-token, Pro $20/month or $200/year with $60 monthly usage credits, Max $100/month with $300, local unlimited with declared statistics. Included-credit reset follows the `/api/balance` period/subscription-start day, including annual plans, not the 1st. Legacy session/weekly remaining percentages are shown without inventing an allowance. Pay as you go without `ollamaBudgetUsd` shows spend/purchased balance and no invented percentage.

Compact status shows **🤖 chat/AI** and **⌨ completions** as two segments in one item, with independent circles/trend 📈 and one complete tooltip. Examples: Ollama Pro chat + Copilot Free completions; Copilot Pro chat + local Ollama completions ∞. Click the combined item, then choose chat provider or completions provider from the menu; completions scope remains global/workspace, not per chat. Extended format separates the items and hides the selector unless explicitly enabled. VS Code status bar has no native dropdown: command-anchored QuickPick, declared.

Multiple chats use active chat-tab association when identifiable and switch Copilot↔Ollama on tab/editor change. Declared API limit: VS Code does not expose a generic chat session id, generic active chat or picker model change; real detection only from a **Router 60s Tech** participant request (`request.model`), otherwise manual association, last used or settings/model inference, always labelled, never faked. Other provider compact/hidden is configurable. Work-hour/calendar/leave pacing, 📈 date only when trend >100% and before reset, task/model breakdown (Ollama API provides no task: Other/Unclassified unless manual tag), separate guardrail, Router 60s Tech with configurable Ollama models, SQLite schema v9 provider-separated history. Mock API tests, no real account in tests.
![Ollama detail (sample data)](images/ollama.png)

## Timezone and language (0.2.1)

Configurable IANA timezone (`copilotCredits.timeZone`, empty = system, e.g. `Europe/Rome`): work schedule, calendar local day, hourly trend, exhaustion 📈 and **work hours remaining until reset** in that timezone with DST. Copilot reset 00:00 UTC = 01:00 Rome winter / 02:00 daylight saving; Ollama balance period converted the same way. Dashboard/status tooltip show timezone, converted reset and remaining work hours. Interface language Italiano/English (`copilotCredits.language`: `auto` VS Code, `it`, `en`), locale-aware dates/numbers. See [docs/Timezone-e-lingua.md](docs/Timezone-e-lingua.md).

**Calendar credits view (0.2.5):** dropdown Planning / Credits consumed / Both. Each date shows credits and % of daily budget, green ≤85%, orange >85%, red >95%, absent declared, Free completions separate, tooltip provider/task/source. Data from snapshot delta, CSV and SQLite, local day in configured timezone.

![Calendar credits view](images/calendar-credits.png)
