import * as vscode from 'vscode';
import { computePacing, usageIndicator, PLAN_CREDITS, dateKey, formatExhaustion, formatExhaustionShort, formatPeriod, formatResetRemaining } from './pacing';
import { resolveTimeZone, dateKeyInTimeZone, toZonedPseudo, timeZoneLabel, isValidTimeZone, COMMON_TIME_ZONES, systemTimeZone } from './timezone';
import { resolveLanguage, t, UiLanguage } from './i18n';
import { fetchQuota, QuotaResult } from './quota';
import { Snapshot, usedOnDay, dailySeries, pruneSnapshots, deltaOnDay, monthAttribution, MonthAttribution, distributeUnattributed, UnattributedMode, snapshotDayKey } from './snapshots';
import { parseUsageCsv, breakdownFromRows, Breakdown, UsageRow } from './csv';
import { buildEstimatedAttribution, EstimatedAttribution, ESTIMATED_SOURCE } from './modelAttribution';
import { fetchOfficialAiUsage } from './githubUsage';
import { renderDashboard, DashboardView } from './dashboard';
import { PlansConfig, fetchRemotePlans, resolveLimit, planLimitChange, resolveOllamaIncludedUsd, getBundledCatalog, eligibleModels } from './plans';
import { aggregateDays, aggregateMonths, historyToCsv, backfillDays, mergeDays, DayUsage } from './history';
import { buildInsights } from './insights';
import { aggregateRouterOutcomes, compareRouterAB, formatRouterABComparison } from './routerOutcomes';
import { CreditsDb } from './db';
import { normalizeTaskCategories, DEFAULT_TASK_CATEGORIES } from './taskCategories';
import { evaluateGuardrail, unlockGuardrail, GuardrailState } from './guardrail';
import { buildCalibration } from './calibration';
import { buildRouterPlan, buildDefaultRouterPlan, previewRouterDiff, applyRouterPlan, rollbackRouterPlan, RouterPresetName, RouterModelOverrides } from './router';
import { ContextPresetName } from './contextOptimization';
import * as fs from 'fs';
import { formatStatusBar, formatFreeIndicators, formatOllamaStatusBar, formatCombinedStatusBar, CompactStatusSegment, STATUS_BAR_PRIORITIES, STATUS_BAR_IDS, STATUS_BAR_NAMES, STATUS_BAR_PLACEHOLDER, STATUS_BAR_FALLBACK, safeStatusBarError, brandTooltipMarkdown, StatusBarFormat } from './statusbar';
import { fetchOllamaCloud, fetchOllamaLocalModels, ollamaBreakdown, ollamaPlanLabel, OllamaResult, ProviderMode } from './ollama';
import { CurrentChatModel, ChatProvider, mapModelToProvider, inferCurrentProvider, formatCurrentProvider, providerLabel, sourceLabel } from './currentProvider';
import { chatTabIdentity, resolveSessionProvider, associateSessionProvider, removeSessionProvider, SessionProviderMap, providerForMode } from './sessionProvider';
import { CompletionsProvider, formatChatIndicator, formatCompletionsIndicator, completionsProviderLabel } from './completionsProvider';
import { AiStatusKind, effectiveOllamaCloudPlan, resolveAiStatusKind } from './statusProvider';
import * as path from 'path';
import * as os from 'os';
import { DayMarks, DayType, MarkChange, PermessoHours, normalizeDayMarks, normalizePermessoHours, normalizeWorkdayHours, validatePermessoHours, dayWeights, nonWorkingDates, applyMark, applyPermessoHours, undoMark, undoPermessoHours, resetMonthMarks, resetMonthPermessoHours, suggestMonthMarks, renderCalendarHtml, CalendarView, italianHolidays, DayCreditUsage, DaySchedules, DaySchedule, normalizeDaySchedules, validateDaySchedule, dayWorkHoursMap } from './calendar';
import { resolveWorkSchedule } from './pacing';

const SNAP_KEY = 'copilotCredits.snapshots';
const BREAKDOWN_KEY = 'copilotCredits.breakdown';
const LAST_QUOTA_KEY = 'copilotCredits.lastQuota';
const REMOTE_PLANS_KEY = 'copilotCredits.remotePlans';
const REMOTE_PLANS_META_KEY = 'copilotCredits.remotePlansMeta';
const HISTORY_DAYS_KEY = 'copilotCredits.historyDays';
const SESSION_CATEGORY_KEY = 'copilotCredits.sessionCategory';
const GUARDRAIL_KEY = 'copilotCredits.guardrailState';
const ROUTER_BACKUP_KEY = 'copilotCredits.routerBackupDir';
const LAST_OLLAMA_KEY = 'copilotCredits.lastOllama';
const OLLAMA_BREAKDOWN_KEY = 'copilotCredits.ollamaBreakdown';
const OLLAMA_GUARDRAIL_KEY = 'copilotCredits.ollamaGuardrailState';
const CURRENT_CHAT_MANUAL_KEY = 'copilotCredits.currentChatManual';
const CURRENT_CHAT_PARTICIPANT_KEY = 'copilotCredits.currentChatParticipant';
const CURRENT_CHAT_LAST_KEY = 'copilotCredits.currentChatLastUsed';
const SESSION_PROVIDER_MAP_KEY = 'copilotCredits.sessionProviderMap';
const OLLAMA_SECRET_KEY = 'copilotCredits.ollamaApiKey';
const LAST_OLLAMA_CLOUD_PLAN_KEY = 'copilotCredits.lastOllamaCloudPlan';
const ROUTER_USER_PROMPT_DISMISSED_KEY = 'copilotCredits.routerUserPromptDismissed';
const PENDING_ESTIMATED_KEY = 'copilotCredits.pendingEstimatedBreakdown';
const GITHUB_PAT_SECRET_KEY = 'copilotCredits.githubPatPlanRead';
const OFFICIAL_SYNC_STATE_KEY = 'copilotCredits.officialSyncState';
const MANUAL_ATTRIBUTION_KEY = 'copilotCredits.manualAttributionToday';

let statusBar: vscode.StatusBarItem;
let completionsStatusBar: vscode.StatusBarItem;
let ollamaStatusBar!: vscode.StatusBarItem;
let currentProviderStatusBar!: vscode.StatusBarItem;
let timer: NodeJS.Timeout | undefined;
let lastQuota: QuotaResult | null = null;
let lastError: string | null = null;
let lastOllama: OllamaResult | null = null;
let ollamaGuardrailAlertedAt = 0;
let alertedLevel = '';
let guardrailAlertedAt = 0;
let creditsDb: CreditsDb | null = null;
const panels = new Map<DashboardView, vscode.WebviewPanel>();
let dbFilePath = '';

function cfg() {
  return vscode.workspace.getConfiguration('copilotCredits');
}
function uiLanguage(): UiLanguage { return resolveLanguage(cfg().get<string>('language', 'auto'), vscode.env.language); }
function uiTimeZone(): string { return resolveTimeZone(cfg().get<string>('timeZone', '')).timeZone; }
function todayKey(): string { return dateKeyInTimeZone(new Date(), uiTimeZone()); }

function classifyOptions(context?: vscode.ExtensionContext) {
  const manualTags = { ...cfg().get<Record<string, string>>('taskCategoryManualTags', {}) };
  const sessionCategory = context?.globalState.get<string | null>(SESSION_CATEGORY_KEY, null);
  if (sessionCategory) manualTags['__current_session__'] = sessionCategory;
  return {
    categories: normalizeTaskCategories(cfg().get<string[]>('taskCategories', [...DEFAULT_TASK_CATEGORIES])),
    keywords: cfg().get<Record<string, string[]>>('taskCategoryKeywords', {}),
    manualTags,
  };
}

function guardrailConfig() {
  return {
    enabled: cfg().get<boolean>('guardrailEnabled', true),
    startPercent: cfg().get<number>('guardrailStartPercent', 100),
    stepPercent: cfg().get<number>('guardrailStepPercent', 10),
    modal: cfg().get<boolean>('guardrailModal', false),
  };
}
function guardrailFor(context: vscode.ExtensionContext, todayPercent: number | null, provider: 'copilot' | 'ollama' = 'copilot') {
  const key = provider === 'ollama' ? OLLAMA_GUARDRAIL_KEY : GUARDRAIL_KEY;
  return evaluateGuardrail(todayPercent, context.globalState.get<GuardrailState | null>(key, null), todayKey(), guardrailConfig());
}
function providerMode(): ProviderMode { return cfg().get<ProviderMode>('provider', 'copilot'); }
function configuredOllamaPlan(): string { return cfg().get<string>('ollamaPlan', 'pro'); }
function effectiveCloudPlan(context: vscode.ExtensionContext): string {
  return effectiveOllamaCloudPlan(configuredOllamaPlan(), context.globalState.get<string | null>(LAST_OLLAMA_CLOUD_PLAN_KEY, null));
}
async function rememberCloudPlan(context: vscode.ExtensionContext, plan: string): Promise<void> {
  if (plan && plan !== 'local') await context.globalState.update(LAST_OLLAMA_CLOUD_PLAN_KEY, plan);
}
function aiStatusKind(context: vscode.ExtensionContext, current = currentChat(context).current): AiStatusKind {
  return resolveAiStatusKind({
    providerMode: providerMode(),
    currentProvider: current.provider,
    currentSource: current.source,
    ollamaPlan: configuredOllamaPlan(),
    copilotQuotaAvailable: Boolean(lastQuota?.premium || lastQuota?.chat || lastQuota?.completions),
    ollamaCloudAvailable: Boolean(ollamaPacing(context, effectiveCloudPlan(context))), currentUpdatedAt: current.updatedAt,
  });
}
function activeChatTab() {
  const tab = vscode.window.tabGroups?.activeTabGroup?.activeTab;
  return chatTabIdentity({ label: tab?.label, viewType: (tab?.input as { viewType?: string } | undefined)?.viewType });
}
function currentChat(context: vscode.ExtensionContext): { current: CurrentChatModel; note: string; sessionKey: string | null } {
  const manualModel = cfg().get<string>('currentChatModelManual', '').trim();
  const manualStored = context.globalState.get<CurrentChatModel | null>(CURRENT_CHAT_MANUAL_KEY, null);
  const manual = manualModel ? { provider: mapModelToProvider({ id: manualModel, name: manualModel, localModels: lastOllama?.localModels ?? [] }), model: manualModel, source: 'manual' as const, updatedAt: new Date().toISOString(), sessionKey: null } : manualStored;
  const inferred = inferCurrentProvider({
    // Ultimo modello Ollama usato = storico, mai inferenza chat corrente.
    lastModel: null,
    routerEconomyModel: providerMode() === 'ollama' ? cfg().get<string>('ollamaRouterEconomyModel', '') : cfg().get<string>('routerEconomyModel', ''),
    providerMode: providerMode(), localModels: lastOllama?.localModels ?? [],
  });
  const resolved = resolveSessionProvider({
    activeTab: activeChatTab(),
    associations: context.globalState.get<SessionProviderMap>(SESSION_PROVIDER_MAP_KEY, {}),
    manual, participant: context.globalState.get<CurrentChatModel | null>(CURRENT_CHAT_PARTICIPANT_KEY, null),
    lastUsed: context.globalState.get<CurrentChatModel | null>(CURRENT_CHAT_LAST_KEY, null), inferred,
    providerMode: providerMode(), copilotQuotaAvailable: Boolean(lastQuota?.premium || lastQuota?.chat || lastQuota?.completions),
  });
  return { current: resolved.current ?? inferred, note: resolved.sourceNote, sessionKey: resolved.sessionKey };
}
function explicitSetting<T>(key: string): T | undefined {
  const inspected = cfg().inspect<T>(key);
  return inspected?.workspaceFolderValue ?? inspected?.workspaceValue ?? inspected?.globalValue;
}
function routerTierModels(useOllama: boolean): RouterModelOverrides {
  const configured = cfg().get<RouterModelOverrides>('routerTierModels', {});
  if (configured && Object.keys(configured).length) return configured;
  // Migrazione non distruttiva: vecchie chiavi restano per rollback. Solo valori
  // esplicitamente impostati dall'utente diventano override; default 0.2.12
  // Haiku/Sonnet 4.5 non bloccano la matrice 0.3.0.
  const economy = explicitSetting<string>(useOllama ? 'ollamaRouterEconomyModel' : 'routerEconomyModel')?.trim();
  const premium = explicitSetting<string>(useOllama ? 'ollamaRouterPremiumModel' : 'routerPremiumModel')?.trim();
  const provider = useOllama ? 'ollama-cloud' : 'copilot';
  const migrated: Record<string, string[]> = {};
  if (economy && !['Claude Haiku 4.5'].includes(economy)) migrated.lightweight = [economy];
  if (premium && !['Claude Sonnet 4.5'].includes(premium)) migrated.powerful = [premium];
  return Object.keys(migrated).length ? { [provider]: migrated } : {};
}
function routerOptionsFor(context: vscode.ExtensionContext, projected = 0) {
  const current = currentChat(context).current;
  const useOllama = providerMode() === 'ollama' || providerForMode(current.provider) === 'ollama';
  const breakdown = useOllama ? context.globalState.get<Breakdown | null>(OLLAMA_BREAKDOWN_KEY, null) : liveCopilotBreakdown(context);
  const workdays = cfg().get<number[]>('workdays', [1,2,3,4,5]);
  const now = new Date(); const totalDays = new Date(now.getFullYear(), now.getMonth()+1, 0).getDate();
  let workdaysInMonth = 0; for (let d=1; d<=totalDays; d++) if (workdays.includes(((new Date(now.getFullYear(),now.getMonth(),d).getDay()+6)%7)+1)) workdaysInMonth++;
  return {
    provider: useOllama ? 'ollama-cloud' as const : 'copilot' as const,
    plan: useOllama ? configuredOllamaPlan() : effectiveCopilotPlan().plan,
    planCredits: useOllama ? null : (cfg().get<number>('creditsOverride',0) || null),
    workdaysInMonth,
    economyModel: useOllama ? cfg().get<string>('ollamaRouterEconomyModel', 'glm-5.3-flash:cloud') : cfg().get<string>('routerEconomyModel', 'MAI Code 2 Flash'),
    premiumModel: useOllama ? cfg().get<string>('ollamaRouterPremiumModel', 'glm-5.3:cloud') : cfg().get<string>('routerPremiumModel', 'Claude Sonnet 5.6'),
    tierModels: routerTierModels(useOllama),
    policyDisabledModels: [...cfg().get<string[]>('routerPolicyDisabledModels', []), ...((remotePlans?.models ?? getBundledCatalog().models).filter(m => m.provider === (useOllama ? 'ollama-cloud' : 'copilot') && (m.exceptionOnly || !eligibleModels(useOllama ? configuredOllamaPlan() : effectiveCopilotPlan().plan, useOllama ? 'ollama-cloud' : 'copilot', remotePlans).some(e => e.id === m.id))).map(m => m.name))],
    catalogVersion: remotePlans?.catalogVersion ?? getBundledCatalog().catalogVersion,
    historicalMonthCredits: breakdown?.total ?? (projected || null),
    contextPreset: cfg().get<ContextPresetName>('contextPreset', cfg().get<RouterPresetName>('routerPreset', 'Bilanciato')),
    includeCopilotIgnore: cfg().get<boolean>('contextExclusionsEnabled', true),
  };
}
function routerPlanFor(context: vscode.ExtensionContext, projected = 0) {
  return buildRouterPlan(cfg().get<RouterPresetName>('routerPreset', 'Bilanciato'), routerOptionsFor(context, projected));
}

let remotePlans: PlansConfig | null = null;
let remotePlansFetchedAt: string | null = null;

function effectiveCopilotPlan(): { plan: string; source: 'manual' | 'account-sku' | 'account-plan' | 'quota-fallback' | 'auto-unknown'; sourceLabel: string } {
  const configured = cfg().get<string>('plan', 'auto');
  if (configured && configured !== 'auto') return { plan: configured, source: 'manual', sourceLabel: 'impostazione manuale' };
  if (lastQuota?.detectedPlan) {
    const source = lastQuota.detectedPlanSource ?? 'account-plan';
    return { plan: lastQuota.detectedPlan, source, sourceLabel: source === 'quota-fallback' ? 'rilevato da quota Free (premium assente, chat ≤200, completions 2000)' : 'rilevato da account GitHub' };
  }
  // Cache pre-0.2.6 senza SKU: stesso fallback prudente Free dagli snapshot.
  const chat = lastQuota?.chat;
  const completions = lastQuota?.completions;
  if (lastQuota?.premium?.sourceBucket === 'chat' && chat && chat.entitlement > 0 && chat.entitlement <= 200 && completions?.entitlement === 2000) {
    return { plan: 'free', source: 'quota-fallback', sourceLabel: 'rilevato da quota Free (premium assente, chat ≤200, completions 2000)' };
  }
  return { plan: 'auto', source: 'auto-unknown', sourceLabel: 'piano account non ancora rilevato' };
}
function effectiveCopilotPlanDisplay(): string { return planDisplayNameForStatus(effectiveCopilotPlan().plan); }

function planEntitlement(quotaEntitlement: number): { entitlement: number; label: string; displayLabel: string; sourceLabel: string } {
  const effective = effectiveCopilotPlan();
  const resolved = resolveLimit({
    plan: effective.plan,
    override: cfg().get<number>('creditsOverride', 0),
    accountEntitlement: quotaEntitlement,
    remote: remotePlans,
    remoteFetchedAt: remotePlansFetchedAt,
  });
  return { entitlement: resolved.value, label: effective.plan, displayLabel: planDisplayNameForStatus(effective.plan), sourceLabel: `${resolved.sourceLabel}; piano ${effective.sourceLabel}` };
}

async function maybeFetchRemotePlans(context: vscode.ExtensionContext): Promise<void> {
  if (!cfg().get<boolean>('remotePlansEnabled', true)) return;
  const meta = context.globalState.get<{ etag: string | null; fetchedAt: string } | null>(REMOTE_PLANS_META_KEY, null);
  const hours = Math.max(1, cfg().get<number>('remotePlansHours', 24));
  if (meta && Date.now() - Date.parse(meta.fetchedAt) < hours * 3600000 && remotePlans) return;
  const url = cfg().get<string>('remotePlansUrl', '');
  if (!url.startsWith('https://')) return;
  const result = await fetchRemotePlans(url, meta?.etag ?? null);
  if (result.notModified) {
    await context.globalState.update(REMOTE_PLANS_META_KEY, { etag: meta?.etag ?? null, fetchedAt: new Date().toISOString() });
    return;
  }
  if (!result.config) return; // fallback: ultimo valore buono in cache, poi bundled
  const change = planLimitChange(remotePlans, result.config, effectiveCopilotPlan().plan);
  remotePlans = result.config;
  remotePlansFetchedAt = new Date().toISOString();
  await context.globalState.update(REMOTE_PLANS_KEY, result.config);
  await context.globalState.update(REMOTE_PLANS_META_KEY, { etag: result.etag, fetchedAt: remotePlansFetchedAt });
  if (change) {
    vscode.window.showInformationMessage(
      `Copilot Credits: limite piano aggiornato da config remota ${change.from} -> ${change.to} crediti/mese. Changelog: https://github.com/60stech/copilot-credits-monitor/blob/main/CHANGELOG.md`
    );
  }
  updateStatusBar(context);
}

async function getToken(): Promise<string | null> {
  // Sessione GitHub di VS Code: il token non viene salvato ne' loggato qui.
  const session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: false });
  return session?.accessToken ?? null;
}


/** Breakdown live mese corrente da SQLite (stime delta + CSV ufficiale riconciliato). */
function liveCopilotBreakdown(context: vscode.ExtensionContext): Breakdown | null {
  const month = todayKey().slice(0, 7);
  const pending = context.globalState.get<EstimatedAttribution[]>(PENDING_ESTIMATED_KEY, [])
    .filter((r) => r.month === month);
  const dbRows = creditsDb?.breakdownRows('copilot', month) ?? [];
  const rows: UsageRow[] = dbRows.map((r) => ({
    date: r.date, model: r.model, task: r.task, credits: r.credits,
    classificationSource: (r.classificationSource as UsageRow['classificationSource']) ?? 'unclassified',
    sourceKind: r.source === ESTIMATED_SOURCE ? 'estimated' : 'official',
    timestamp: r.timestamp ?? undefined,
  }));
  for (const r of pending) {
    if (!dbRows.some((d) => d.timestamp === r.timestamp && d.model === r.model && d.credits === r.credits)) {
      rows.push({ date: r.date, model: r.model, task: r.task, credits: r.credits, classificationSource: r.classificationSource, sourceKind: 'estimated', timestamp: r.timestamp });
    }
  }
  if (!rows.length) return context.globalState.get<Breakdown | null>(BREAKDOWN_KEY, null);
  return breakdownFromRows(rows, 'Stima live da delta refresh (modello/task correnti) + CSV ufficiale riconciliato quando importato');
}

async function flushPendingEstimated(context: vscode.ExtensionContext): Promise<void> {
  if (!creditsDb) return;
  const pending = context.globalState.get<EstimatedAttribution[]>(PENDING_ESTIMATED_KEY, []);
  if (!pending.length) return;
  const remaining: EstimatedAttribution[] = [];
  for (const r of pending) {
    try { creditsDb.insertEstimatedBreakdown(r, 'copilot'); } catch { remaining.push(r); }
  }
  await context.globalState.update(PENDING_ESTIMATED_KEY, remaining);
}

async function refresh(context: vscode.ExtensionContext, interactive = false): Promise<void> {
  if (providerMode() === 'ollama') {
    await refreshOllama(context, interactive);
    updateStatusBar(context);
    return;
  }
  try {
    const token = await getToken();
    if (!token) {
      lastError = 'Nessuna sessione GitHub in VS Code: accedi a GitHub da VS Code (icona account) e riprova.';
      if (interactive) {
        const session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: true });
        if (!session) throw new Error(lastError);
        return refresh(context, false);
      }
      throw new Error(lastError);
    }
    const quota = await fetchQuota(token);
    lastQuota = quota;
    lastError = null;
    await context.globalState.update(LAST_QUOTA_KEY, quota);
    if (quota.premium) {
      const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
      const prevSnap = snaps.length ? snaps[snaps.length - 1] : null;
      const nowIso = new Date().toISOString();
      // Attribuzione stimata durante il lavoro: delta quota attribuito a
      // modello/task correnti noti; sconosciuto = Non classificato.
      const current = currentChat(context).current;
      const estimated = buildEstimatedAttribution({
        prev: prevSnap,
        curr: { at: nowIso, remaining: quota.premium.remaining, entitlement: quota.premium.entitlement, resetDate: quota.quotaResetDate ?? null },
        current,
        sessionCategory: context.globalState.get<string | null>(SESSION_CATEGORY_KEY, null),
        tabTitle: vscode.window.tabGroups?.activeTabGroup?.activeTab?.label ?? null,
        timeZone: uiTimeZone(),
        classifyOptions: classifyOptions(context),
      });
      if (estimated) {
        if (creditsDb) creditsDb.insertEstimatedBreakdown(estimated, 'copilot');
        else {
          const pending = context.globalState.get<EstimatedAttribution[]>(PENDING_ESTIMATED_KEY, []);
          if (!pending.some((r) => r.attributionKey === estimated.attributionKey)) {
            await context.globalState.update(PENDING_ESTIMATED_KEY, [...pending, estimated].slice(-500));
          }
        }
      }
      await flushPendingEstimated(context);
      snaps.push({ at: nowIso, remaining: quota.premium.remaining, entitlement: quota.premium.entitlement, resetDate: quota.quotaResetDate ?? null });
      const pruned = pruneSnapshots(snaps, 400);
      await context.globalState.update(SNAP_KEY, pruned);
      creditsDb?.insertSnapshot({ timestamp: new Date().toISOString(), plan: effectiveCopilotPlan().plan, quotaType: 'premium', used: Math.max(0, quota.premium.entitlement - quota.premium.remaining), remaining: quota.premium.remaining, entitlement: quota.premium.entitlement, resetDate: quota.quotaResetDate ?? undefined, source: 'endpoint-quota' });
      // Delta giorno locale (timezone configurata; Free: bucket chat in premium).
      // upsertDaily usa MAX: uno 0 del primo snapshot non cancella un delta gia' noto.
      const todayDelta = deltaOnDay(pruned, todayKey(), uiTimeZone());
      if (todayDelta) creditsDb?.upsertDaily(todayKey(), 'premium', todayDelta.credits, 0, 'copilot');
      creditsDb?.compact(new Date(), cfg().get<number>('keepDailyMonths', 0), cfg().get<number>('rawSnapshotDays', 7));
    }
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e);
    dbFilePath = path.join(context.globalStorageUri.fsPath, 'copilot-credits-monitor.sqlite');
  CreditsDb.open(dbFilePath).then((db) => {
    creditsDb = db;
    db.compact(new Date(), cfg().get<number>('keepDailyMonths', 0), cfg().get<number>('rawSnapshotDays', 7));
  }).catch(() => { creditsDb = null; });
  const cached = context.globalState.get<QuotaResult | null>(LAST_QUOTA_KEY, null);
    if (cached) lastQuota = { ...cached, stale: true };
    if (interactive) vscode.window.showWarningMessage(`Copilot Credits: ${lastError}`);
  }
  if (providerMode() === 'both') await refreshOllama(context, interactive);
  updateStatusBar(context);
  void syncOfficialUsage(context).then(() => updateStatusBar(context)).catch(() => undefined);
}

function ollamaEntitlementCents(planOverride?: string): { cents: number; remainingCents: number; usedTodayCents: number | undefined; label: string; sourceLabel: string } {
  const plan = planOverride ?? configuredOllamaPlan();
  const balance = lastOllama?.balance;
  const budgetUsd = cfg().get<number>('ollamaBudgetUsd', 0);
  const resolved = resolveOllamaIncludedUsd({
    plan,
    overrideUsd: cfg().get<number>('ollamaIncludedUsdOverride', 0),
    accountAllowanceUsd: balance?.allowanceUsd ?? null,
    remote: remotePlans,
  });
  const allowanceUsd = resolved.value > 0 ? resolved.value : budgetUsd;
  const includedRemaining = balance?.includedBalanceUsd ?? null;
  const usageUsd = lastOllama?.usage?.totals.usageUsd ?? null;
  let remainingUsd: number;
  if (includedRemaining !== null && resolved.value > 0) remainingUsd = includedRemaining;
  else if (allowanceUsd > 0 && usageUsd !== null) remainingUsd = Math.max(0, allowanceUsd - usageUsd);
  else remainingUsd = balance?.purchasedBalanceUsd ?? 0;
  const today = todayKey();
  const todayBucket = lastOllama?.usage?.buckets.find((b) => b.from.slice(0, 10) === today);
  return {
    cents: Math.round(allowanceUsd * 100),
    remainingCents: Math.round(remainingUsd * 100),
    usedTodayCents: todayBucket?.usageUsd !== null && todayBucket?.usageUsd !== undefined ? todayBucket.usageUsd * 100 : undefined,
    label: plan,
    sourceLabel: resolved.value > 0 ? resolved.sourceLabel : budgetUsd > 0 ? 'budget personale USD' : 'nessun allowance/budget',
  };
}

function ollamaPacing(context: vscode.ExtensionContext, planOverride?: string) {
  const plan = planOverride ?? effectiveCloudPlan(context);
  if (plan === 'local' || !lastOllama?.balance || lastOllama.balance.kind === 'legacy') return null;
  const ent = ollamaEntitlementCents(plan);
  if (ent.cents <= 0) return null;
  const pacing = pacingFor(context, ent.cents, ent.remainingCents, ent.usedTodayCents, {
    resetAt: lastOllama.balance.periodUntil,
    periodStartAt: lastOllama.balance.periodFrom,
  });
  return { pacing, ...ent };
}

async function refreshOllama(context: vscode.ExtensionContext, interactive = false): Promise<void> {
  const configuredPlan = configuredOllamaPlan();
  const plan = effectiveCloudPlan(context);
  const needsCloud = configuredPlan !== 'local'
    || currentChat(context).current.provider === 'ollama-cloud'
    || completionsProvider(context) === 'ollama-cloud';
  let localModels: string[] = [];
  let localError: string | null = null;
  try {
    localModels = await fetchOllamaLocalModels({ baseUrl: cfg().get<string>('ollamaLocalBaseUrl', 'http://localhost:11434') });
  } catch (e) {
    localError = `Server locale Ollama non raggiungibile (${cfg().get<string>('ollamaLocalBaseUrl', 'http://localhost:11434')}): statistiche locali n/d.`;
  }
  if (configuredPlan === 'local' && !needsCloud) {
    lastOllama = { balance: null, usage: null, localModels, fetchedAt: new Date().toISOString(), stale: false, error: null, localError };
    await context.globalState.update(LAST_OLLAMA_KEY, lastOllama);
    return;
  }
  const apiKey = await context.secrets.get(OLLAMA_SECRET_KEY);
  if (!apiKey) {
    const error = 'API key Ollama assente: usa «Copilot Credits: imposta API key Ollama» (SecretStorage VS Code).';
    lastOllama = { balance: lastOllama?.balance ?? null, usage: lastOllama?.usage ?? null, localModels, fetchedAt: lastOllama?.fetchedAt ?? new Date().toISOString(), stale: Boolean(lastOllama), error, localError };
    if (interactive && aiStatusKind(context) === 'ollama-cloud') vscode.window.showWarningMessage(`Copilot Credits: ${error}`);
    return;
  }
  try {
    const cloud = await fetchOllamaCloud(apiKey, { scope: cfg().get<'self' | 'team'>('ollamaScope', 'self') });
    lastOllama = { ...cloud, localModels, fetchedAt: new Date().toISOString(), stale: false, error: null, localError };
    await context.globalState.update(LAST_OLLAMA_KEY, lastOllama);
    const breakdown = ollamaBreakdown(cloud.usage, context.globalState.get<string | null>(SESSION_CATEGORY_KEY, null));
    await context.globalState.update(OLLAMA_BREAKDOWN_KEY, breakdown);
    const ent = ollamaEntitlementCents(effectiveCloudPlan(context));
    if (ent.cents > 0) {
      creditsDb?.insertSnapshot({
        timestamp: new Date().toISOString(), plan, quotaType: 'ollama-credits', provider: 'ollama',
        used: Math.max(0, ent.cents - ent.remainingCents), remaining: ent.remainingCents, entitlement: ent.cents,
        resetDate: cloud.balance.periodUntil ?? undefined, source: 'ollama-api-balance',
      });
    }
    // Storico giornaliero provider separato da bucket usage ufficiali (UTC dichiarato).
    for (const bucket of cloud.usage.buckets) {
      if (bucket.usageUsd === null) continue;
      creditsDb?.upsertDaily(bucket.from.slice(0, 10), 'ollama-credits', bucket.usageUsd * 100, 0, 'ollama');
    }
    creditsDb?.replaceProviderBreakdown('ollama', cloud.usage.buckets.flatMap((bucket) => bucket.groups.filter((g) => g.usageUsd !== null).map((g) => ({
      date: bucket.from.slice(0, 10), model: g.model,
      task: context.globalState.get<string | null>(SESSION_CATEGORY_KEY, null) || 'Altro/Non classificato',
      credits: (g.usageUsd ?? 0) * 100, requests: g.requestCount,
      tokensIn: g.inputTokens ?? undefined, tokensOut: g.outputTokens ?? undefined, tokensCache: g.cachedInputTokens ?? undefined,
      classificationSource: context.globalState.get<string | null>(SESSION_CATEGORY_KEY, null) ? 'manual' : 'unclassified',
    }))), 'ollama-api-usage');
    creditsDb?.compact(new Date(), cfg().get<number>('keepDailyMonths', 0), cfg().get<number>('rawSnapshotDays', 7));
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const cached = context.globalState.get<OllamaResult | null>(LAST_OLLAMA_KEY, null);
    lastOllama = cached ? { ...cached, localModels, stale: true, error, localError } : { balance: null, usage: null, localModels, fetchedAt: new Date().toISOString(), stale: true, error, localError };
    if (interactive) vscode.window.showWarningMessage(`Copilot Credits: ${error}`);
  }
}


function periodStart(context: vscode.ExtensionContext): { date: string | null; source: 'setting' | 'first-snapshot' } {
  const declared = cfg().get<string>('periodStartDate', '').trim();
  if (declared) return { date: declared, source: 'setting' };
  if (cfg().get<boolean>('useFirstSnapshotAsPeriodStart', false)) {
    const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
    if (snaps.length) return { date: snaps[0].at, source: 'first-snapshot' };
  }
  return { date: null, source: 'setting' };
}
function scheduleSettings() {
  return { workStartTime: cfg().get<string>('workStartTime', '09:00'), workEndTime: cfg().get<string>('workEndTime', '18:00'), lunchStartTime: cfg().get<string>('lunchStartTime', '13:00'), lunchEndTime: cfg().get<string>('lunchEndTime', '14:00') };
}
function effectiveWorkdayHours(): number {
  const override = cfg().get<number>('workdayHours', 0);
  return override > 0 ? normalizeWorkdayHours(override) : resolveWorkSchedule(scheduleSettings()).derivedHours;
}
function pacingFor(context: vscode.ExtensionContext, entitlement: number, remaining: number, usedToday?: number, opts: { resetAt?: string | null; periodStartAt?: string | null } = {}) {
  const period = periodStart(context);
  return computePacing({
    entitlement, remaining, now: new Date(),
    workdays: cfg().get<number[]>('workdays', [1, 2, 3, 4, 5]),
    holidays: excludedDates(), dayWeights: dayWeights(dayMarks(), permessoHours(), effectiveWorkdayHours()),
    dayHours: dayWorkHoursMap({ marks: dayMarks(), permessoHours: permessoHours(), schedules: daySchedules(), standardHours: effectiveWorkdayHours(), workdays: cfg().get<number[]>('workdays', [1,2,3,4,5]), holidays: cfg().get<string[]>('holidays', []), from: (() => { const z = toZonedPseudo(new Date(), uiTimeZone()); return new Date(z.getFullYear(), z.getMonth()-3, 1); })(), to: (() => { const z = toZonedPseudo(new Date(), uiTimeZone()); return new Date(z.getFullYear(), z.getMonth()+3, 0); })() }),
    workdayHours: cfg().get<number>('workdayHours', 0),
    ...(daySchedules()[todayKey()] ? { workStartTime: daySchedules()[todayKey()].start, workEndTime: daySchedules()[todayKey()].end, lunchStartTime: daySchedules()[todayKey()].lunchStart ?? '', lunchEndTime: daySchedules()[todayKey()].lunchEnd ?? '' } : scheduleSettings()),
    usedToday, resetAt: opts.resetAt !== undefined ? opts.resetAt : lastQuota?.quotaResetDate ?? null,
    periodStartAt: opts.periodStartAt !== undefined ? opts.periodStartAt : period.date, periodStartSource: period.source,
    timeZone: cfg().get<string>('timeZone', ''), language: uiLanguage(), daySchedules: daySchedules(),
  });
}

function dayMarks(): DayMarks {
  return normalizeDayMarks(cfg().get('dayTypes', {}));
}
function permessoHours(): PermessoHours {
  return normalizePermessoHours(cfg().get('permessoHours', {}), effectiveWorkdayHours());
}
function daySchedules(): DaySchedules { return normalizeDaySchedules(cfg().get('daySchedules', {})); }
async function saveDaySchedules(s: DaySchedules): Promise<void> { await cfg().update('daySchedules', s, vscode.ConfigurationTarget.Global); }
function excludedDates(): string[] {
  return nonWorkingDates(dayMarks(), cfg().get<string[]>('holidays', []), permessoHours(), effectiveWorkdayHours());
}
async function saveDayMarks(marks: DayMarks): Promise<void> {
  await cfg().update('dayTypes', marks, vscode.ConfigurationTarget.Global);
}
async function savePermessoHours(hours: PermessoHours): Promise<void> {
  await cfg().update('permessoHours', hours, vscode.ConfigurationTarget.Global);
}
let calendarPanel: vscode.WebviewPanel | undefined;
let calendarOffset = 0;
let calendarView: CalendarView = 'planning';

function manualAttributionToday(context: vscode.ExtensionContext): number {
  const today = todayKey();
  const fromDb = creditsDb?.manualAttribution(today) ?? 0;
  if (fromDb > 0) return fromDb;
  const stored = context.globalState.get<{ date: string; credits: number } | null>(MANUAL_ATTRIBUTION_KEY, null);
  return stored?.date === today ? Math.max(0, stored.credits) : 0;
}

type MonthAttributionFull = MonthAttribution & { distributed: Record<string, number>; mode: UnattributedMode; distributable: number };
function attributionMode(context: vscode.ExtensionContext): UnattributedMode {
  const stored = context.globalState.get<string | null>('copilotCredits.unattributedAttributionMode', null);
  const mode = stored ?? cfg().get<string>('unattributedAttributionMode', 'worked-absent');
  return mode === 'installation-date' || mode === 'today' ? mode : 'worked-absent';
}
function currentMonthAttribution(context: vscode.ExtensionContext): MonthAttributionFull | null {
  const premium = lastQuota?.premium;
  if (!premium) return null;
  const today = todayKey();
  const month = today.slice(0, 7);
  const usedMonth = Math.max(0, premium.entitlement - premium.remaining);
  const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
  const perDay = new Map<string, number>();
  for (const d of mergeDays(aggregateDays(snaps, uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, []))) {
    if (d.day.startsWith(month)) perDay.set(d.day, Math.max(perDay.get(d.day) ?? 0, d.credits));
  }
  for (const d of creditsDb?.dailyUsageDetailed('copilot') ?? []) {
    if (d.day.startsWith(month)) perDay.set(d.day, Math.max(perDay.get(d.day) ?? 0, d.credits));
  }
  const attributedDays = [...perDay.values()].reduce((sum, v) => sum + v, 0);
  const todayDetected = perDay.get(today) ?? usedOnDay(snaps, today, uiTimeZone()) ?? 0;
  const mode = attributionMode(context);
  const manual = mode === 'today' ? Math.max(manualAttributionToday(context), Math.max(0, usedMonth - attributedDays)) : 0;
  const base = monthAttribution({ usedMonth, attributedDays, todayDetected, manualAttribution: manual, month });
  const distributable = base.unattributedCredits;
  let distributed: Record<string, number> = {};
  if (distributable > 0 && mode === 'installation-date') {
    const firstSnap = [...snaps].sort((a, b) => a.at.localeCompare(b.at))[0];
    const installDate = firstSnap ? snapshotDayKey(firstSnap.at, uiTimeZone()) : today;
    distributed = { [installDate.startsWith(month) ? installDate : today]: distributable };
  } else if (distributable > 0 && mode === 'worked-absent') {
    const zoned = toZonedPseudo(new Date(), uiTimeZone());
    const period = periodStart(context).date;
    const startDay = period && period.slice(0, 7) === month ? Number(period.slice(8, 10)) : 1;
    const marks = dayMarks(); const holidays = new Set([...cfg().get<string[]>('holidays', []), ...Object.keys(italianHolidays(zoned.getFullYear()))]);
    const hoursMap = dayWorkHoursMap({ marks, permessoHours: permessoHours(), schedules: daySchedules(), standardHours: effectiveWorkdayHours(), workdays: cfg().get<number[]>('workdays', [1,2,3,4,5]), holidays: cfg().get<string[]>('holidays', []), from: new Date(zoned.getFullYear(), zoned.getMonth(), 1), to: zoned });
    const todayDelta = deltaOnDay(snaps, today, uiTimeZone());
    const absent: { date: string; weight: number }[] = [];
    for (let d = startDay; d <= zoned.getDate(); d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      const known = perDay.has(date) && date !== today;
      const todayAbsentBaseline = date === today && (!todayDelta || !todayDelta.hasBaseline);
      if (known || (date === today && !todayAbsentBaseline)) continue;
      const dt = new Date(zoned.getFullYear(), zoned.getMonth(), d);
      const iso = dt.getDay() === 0 ? 7 : dt.getDay();
      const type = marks[date];
      let weight = hoursMap[date];
      if (weight === undefined) weight = (!type || type === 'lavorativo') && cfg().get<number[]>('workdays', [1,2,3,4,5]).includes(iso) && !holidays.has(date) ? effectiveWorkdayHours() : 0;
      if (weight > 0) absent.push({ date, weight });
    }
    distributed = distributeUnattributed(distributable, absent);
    if (!Object.keys(distributed).length) distributed = { [today]: distributable };
  }
  const distributedTotal = Object.values(distributed).reduce((sum, v) => sum + v, 0);
  return {
    ...base,
    distributed,
    mode,
    distributable,
    unattributedCredits: Math.max(0, distributable - distributedTotal),
    todayCredits: base.todayCredits + (distributed[today] ?? 0),
    manualAttribution: mode === 'today' ? base.manualAttribution : 0,
  };
}

function calendarUsage(context: vscode.ExtensionContext, budget: number | null): Record<string, DayCreditUsage> {
  const out: Record<string, DayCreditUsage> = {};
  const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
  const days = mergeDays(aggregateDays(snaps, uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, []));
  for (const d of days) out[d.day] = {
    date: d.day, credits: d.credits, budget,
    source: d.source === 'csv' ? 'CSV' : 'snapshot delta', estimated: d.estimated,
    providerDetails: 'Copilot', unattributedCredits: d.unattributedCredits ?? 0, lowerBound: d.lowerBound,
  };
  for (const provider of ['copilot', 'ollama']) {
    for (const d of creditsDb?.dailyUsageDetailed(provider) ?? []) {
      const cur = out[d.day] ?? { date: d.day, credits: 0, budget };
      if (provider === 'ollama') {
        cur.credits = (cur.credits ?? 0) + d.credits;
        cur.providerDetails = [cur.providerDetails, 'Ollama'].filter(Boolean).join(', ');
      } else if (!out[d.day]) {
        cur.credits = d.credits;
      } else if (d.credits > (cur.credits ?? 0)) {
        // SQLite/CSV puo' correggere un delta snapshot parziale, ma uno 0
        // SQLite non sovrascrive mai un delta snapshot corretto.
        cur.credits = d.credits;
        if (d.credits > 0) { cur.unattributedCredits = 0; cur.lowerBound = false; }
      }
      if (d.completions) cur.completions = Math.max(cur.completions ?? 0, d.completions);
      cur.source = [cur.source, 'SQLite'].filter(Boolean).join('+');
      out[d.day] = cur;
    }
    const tasks = new Map<string, string[]>();
    for (const r of creditsDb?.dailyBreakdown(provider) ?? []) {
      const a = tasks.get(r.day) ?? [];
      a.push(`${provider} ${r.task}/${r.model} ${r.credits.toFixed(1)}`);
      tasks.set(r.day, a);
    }
    for (const [day, a] of tasks) {
      const cur = out[day] ?? { date: day, credits: null, budget };
      cur.taskDetails = [cur.taskDetails, ...a.slice(0, 6)].filter(Boolean).join('; ');
      out[day] = cur;
    }
  }
  const coherence = currentMonthAttribution(context);
  if (coherence) {
    const today = todayKey();
    for (const [date, share] of Object.entries(coherence.distributed)) {
      const cur = out[date] ?? { date, credits: 0, budget, source: 'snapshot delta', estimated: true, providerDetails: 'Copilot' };
      cur.credits = (date === today ? coherence.todayDetected : (cur.credits ?? 0)) + share;
      cur.estimated = true;
      cur.lowerBound = false;
      cur.unattributedCredits = 0;
      cur.estimatedLabel = coherence.mode === 'installation-date' ? 'stimato · data installazione' : 'stimato · dato assente';
      cur.source = [cur.source, cur.estimatedLabel].filter(Boolean).join('+');
      out[date] = cur;
    }
    const cur = out[today] ?? { date: today, credits: coherence.todayCredits, budget, source: 'snapshot delta', estimated: true, providerDetails: 'Copilot' };
    if (!coherence.distributed[today]) cur.credits = coherence.todayCredits;
    cur.unattributedCredits = coherence.unattributedCredits;
    cur.lowerBound = coherence.unattributedCredits > 0;
    cur.estimated = cur.estimated || coherence.unattributedCredits > 0 || coherence.manualAttribution > 0 || coherence.distributable > 0;
    if (coherence.manualAttribution > 0) { cur.source = [cur.source, 'attribuzione manuale stimata a oggi'].filter(Boolean).join('+'); cur.estimatedLabel = 'stimato · attribuito a oggi'; }
    out[today] = cur;
  }
  const comp = lastQuota?.completions;
  const compBudget = comp && !comp.unlimited && comp.entitlement ? comp.entitlement / Math.max(1, currentPacing(context)?.pacing.periodWorkdays ?? 22) : null;
  for (const u of Object.values(out)) u.completionsBudget = compBudget;
  return out;
}
const markUndoStack: MarkChange[] = [];
function openCalendar(context: vscode.ExtensionContext, refreshQuota = true): void {
  if (!calendarPanel) {
    calendarPanel = vscode.window.createWebviewPanel('copilotCredits.calendar', t(uiLanguage(), 'calendar'), vscode.ViewColumn.One, { enableScripts: true });
    calendarPanel.onDidDispose(() => { calendarPanel = undefined; });
    calendarPanel.webview.onDidReceiveMessage(async (msg: { type: string; mode?: string; view?: CalendarView; date?: string; dayType?: DayType; offset?: number; permessoHours?: number | null; workdayHours?: number; schedule?: DaySchedule }) => {
      const now = new Date();
      const zonedNow = toZonedPseudo(now, uiTimeZone()); const shown = new Date(zonedNow.getFullYear(), zonedNow.getMonth() + calendarOffset, 1);
      if (msg.type === 'attributionMode' && msg.mode) {
        const mode = msg.mode === 'installation-date' || msg.mode === 'today' ? msg.mode : 'worked-absent';
        await context.globalState.update('copilotCredits.unattributedAttributionMode', mode);
        await cfg().update('unattributedAttributionMode', mode, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`Copilot Credits: attribuzione non attribuiti: ${mode === 'worked-absent' ? 'giorni lavorati senza dato' : mode === 'installation-date' ? 'data installazione' : 'oggi'} (stimato, somma mese esatta).`);
      } else if (msg.type === 'attributeUnattributedToday') {
        const coherence = currentMonthAttribution(context);
        if (!coherence || coherence.distributable <= 0) { vscode.window.showInformationMessage('Copilot Credits: nessun credito non attribuito da assegnare a oggi.'); return; }
        const amount = coherence.distributable;
        const confirm = await vscode.window.showWarningMessage(
          `Attribuire a oggi ${amount.toFixed(1)} crediti non attribuiti? Marcatura stimata/manuale persistente: potrebbero essere di giorni precedenti. Oggi diventera' ${(coherence.todayCredits + amount).toFixed(1)} e i non attribuiti 0. Puoi annullare dal calendario.`,
          { modal: true }, 'Attribuisci a oggi');
        if (confirm !== 'Attribuisci a oggi') return;
        const totalManual = manualAttributionToday(context) + amount;
        await context.globalState.update('copilotCredits.unattributedAttributionMode', 'today');
        await cfg().update('unattributedAttributionMode', 'today', vscode.ConfigurationTarget.Global);
        await context.globalState.update(MANUAL_ATTRIBUTION_KEY, { date: todayKey(), credits: totalManual });
        creditsDb?.saveManualAttribution(todayKey(), totalManual);
        vscode.window.showInformationMessage(`Copilot Credits: ${amount.toFixed(1)} crediti attribuiti a oggi (stimato/manuale).`);
      } else if (msg.type === 'undoAttributionToday') {
        await context.globalState.update('copilotCredits.unattributedAttributionMode', 'worked-absent');
        await cfg().update('unattributedAttributionMode', 'worked-absent', vscode.ConfigurationTarget.Global);
        await context.globalState.update(MANUAL_ATTRIBUTION_KEY, null);
        creditsDb?.saveManualAttribution(todayKey(), null);
        vscode.window.showInformationMessage('Copilot Credits: attribuzione manuale a oggi annullata.');
      }
      else if (msg.type === 'calendarView' && msg.view) { calendarView=msg.view; await context.globalState.update('copilotCredits.calendarView',calendarView); }
      else if (msg.type === 'month') calendarOffset = msg.offset === 1 ? 1 : 0;
      else if ((msg.type === 'daySchedule' || msg.type === 'resetDaySchedule') && msg.date) {
        const beforeSchedule = daySchedules()[msg.date] ?? null;
        const afterSchedule = msg.type === 'resetDaySchedule' ? null : msg.schedule ?? null;
        if (afterSchedule && !validateDaySchedule(afterSchedule)) { vscode.window.showWarningMessage('Copilot Credits: orario giorno invalido, fine dopo inizio e pausa dentro orario.'); return; }
        const next = { ...daySchedules() };
        if (afterSchedule) next[msg.date] = afterSchedule; else delete next[msg.date];
        await saveDaySchedules(next);
        creditsDb?.saveDaySchedule(msg.date, afterSchedule);
        const permesso = msg.permessoHours ?? 0;
        if (msg.type === 'daySchedule' && permesso > 0) {
          const standard = effectiveWorkdayHours();
          const hours = validatePermessoHours(permesso, standard);
          if (hours === null) { vscode.window.showWarningMessage(`Copilot Credits: ore permesso invalide, da 0 a ${standard}.`); return; }
          await saveDayMarks(applyMark(dayMarks(), msg.date, 'permesso'));
          await savePermessoHours(applyPermessoHours(permessoHours(), msg.date, 'permesso', hours));
          creditsDb?.saveDayMark(msg.date, 'permesso', hours);
        }
        creditsDb?.logDayMarkChange(msg.date, dayMarks()[msg.date] ?? null, dayMarks()[msg.date] ?? null, permessoHours()[msg.date] ?? null, permessoHours()[msg.date] ?? null, beforeSchedule, afterSchedule);
        markUndoStack.push({ date: msg.date, before: dayMarks()[msg.date] ?? null, after: dayMarks()[msg.date] ?? null, beforeHours: permessoHours()[msg.date] ?? null, afterHours: permessoHours()[msg.date] ?? null, beforeSchedule, afterSchedule, at: new Date().toISOString() });
      }
      else if (msg.type === 'workdayHours' && msg.workdayHours !== undefined) {
        if (!Number.isFinite(msg.workdayHours) || msg.workdayHours <= 0 || msg.workdayHours > 24) { vscode.window.showWarningMessage('Copilot Credits: ore giornata invalide, valore maggiore di 0 e massimo 24.'); return; }
        await cfg().update('workdayHours', msg.workdayHours, vscode.ConfigurationTarget.Global);
      } else if (msg.type === 'mark' && msg.date && msg.dayType) {
        // Nessun blocco: modificabile anytime, giorni passati/futuri inclusi.
        const standard = effectiveWorkdayHours();
        const hours = msg.dayType === 'permesso' ? validatePermessoHours(msg.permessoHours, standard) : null;
        if (msg.dayType === 'permesso' && hours === null) { vscode.window.showWarningMessage(`Copilot Credits: ore permesso invalide, inserisci da 0 a ${standard} ore.`); return; }
        const before = dayMarks()[msg.date] ?? null;
        const beforeHours = before === 'permesso' ? permessoHours()[msg.date] ?? null : null;
        const after = msg.dayType === 'lavorativo' ? null : msg.dayType;
        await saveDayMarks(applyMark(dayMarks(), msg.date, msg.dayType));
        await savePermessoHours(applyPermessoHours(permessoHours(), msg.date, msg.dayType, hours));
        creditsDb?.saveDayMark(msg.date, msg.dayType, hours);
        creditsDb?.logDayMarkChange(msg.date, before, after, beforeHours, hours);
        markUndoStack.push({ date: msg.date, before, after, beforeHours, afterHours: hours, at: new Date().toISOString() });
      } else if (msg.type === 'undo') {
        const change = markUndoStack.pop();
        if (change) {
          await saveDayMarks(undoMark(dayMarks(), change));
          await savePermessoHours(undoPermessoHours(permessoHours(), change));
          creditsDb?.saveDayMark(change.date, change.before ?? 'lavorativo', change.beforeHours ?? null);
          const nextSchedules = { ...daySchedules() };
          if (change.beforeSchedule) nextSchedules[change.date] = change.beforeSchedule; else if (change.afterSchedule) delete nextSchedules[change.date];
          await saveDaySchedules(nextSchedules);
          creditsDb?.saveDaySchedule(change.date, change.beforeSchedule ?? null);
          creditsDb?.logDayMarkChange(change.date, change.after, change.before, change.afterHours ?? null, change.beforeHours ?? null, change.afterSchedule ?? null, change.beforeSchedule ?? null);
        }
      } else if (msg.type === 'resetMonth') {
        const confirm = await vscode.window.showWarningMessage('Azzerare le marcature di questo mese?', { modal: true }, 'Azzera');
        if (confirm !== 'Azzera') return;
        await saveDayMarks(resetMonthMarks(dayMarks(), shown.getFullYear(), shown.getMonth()));
        await savePermessoHours(resetMonthPermessoHours(permessoHours(), shown.getFullYear(), shown.getMonth()));
        await saveDaySchedules(Object.fromEntries(Object.entries(daySchedules()).filter(([d]) => !d.startsWith(`${shown.getFullYear()}-${String(shown.getMonth()+1).padStart(2,'0')}-`))));
        creditsDb?.clearDayMarksMonth(`${shown.getFullYear()}-${String(shown.getMonth() + 1).padStart(2, '0')}-`);
      } else if (msg.type === 'applySuggestions') {
        const suggested = suggestMonthMarks(shown.getFullYear(), shown.getMonth(), cfg().get<number[]>('workdays', [1,2,3,4,5]));
        const confirm = await vscode.window.showWarningMessage(
          `Precompilare ${Object.keys(suggested).length} giorni del mese successivo con weekend e festività italiane note? Le marcature esistenti restano.`,
          { modal: true }, 'Precompila');
        if (confirm !== 'Precompila') return;
        const merged = { ...suggested, ...dayMarks() };
        await saveDayMarks(merged);
        for (const [date, type] of Object.entries(suggested)) if (!dayMarks()[date]) creditsDb?.saveDayMark(date, type);
      }
      updateStatusBar(context); // ricalcolo immediato + rerender calendario aperto, stessa vista/mese
    });
  }
  renderCalendarPanel(context);
  calendarPanel.reveal(vscode.ViewColumn.One);
  // Apertura calendario: refresh quota; a fine refresh updateStatusBar
  // ri-renderizza il pannello aperto con consumo oggi aggiornato.
  if (refreshQuota) void refresh(context);
}

function renderCalendarPanel(context: vscode.ExtensionContext): void {
  if (!calendarPanel) return;
  const now = new Date();
  const zonedNow = toZonedPseudo(now, uiTimeZone()); const shown = new Date(zonedNow.getFullYear(), zonedNow.getMonth() + calendarOffset, 1);
  const cur = currentPacing(context);
  calendarPanel.webview.html = renderCalendarHtml({
    year: shown.getFullYear(), month0: shown.getMonth(), marks: dayMarks(), permessoHours: permessoHours(), workdayHours: effectiveWorkdayHours(), daySchedules: daySchedules(),
    workdays: cfg().get<number[]>('workdays', [1, 2, 3, 4, 5]),
    summary: cur ? {
      ...(currentMonthAttribution(context) ? {
        monthUsedCredits: currentMonthAttribution(context)!.usedMonth,
        todayDetectedCredits: currentMonthAttribution(context)!.todayDetected,
        todayCredits: currentMonthAttribution(context)!.todayCredits,
        unattributedCredits: currentMonthAttribution(context)!.unattributedCredits,
        manualAttributionCredits: currentMonthAttribution(context)!.manualAttribution, distributedCredits: currentMonthAttribution(context)!.distributable, attributionMode: currentMonthAttribution(context)!.mode,
      } : {}),
      periodWorkdays: cur.pacing.periodWorkdays,
      dailyBudgetBase: cur.pacing.dailyBudgetBase,
      avgPerWorkdayElapsed: cur.pacing.avgPerWorkdayElapsed,
      projectedPercent: cur.pacing.projectedPercent,
      exhaustionText: formatExhaustion(cur.pacing),
    } : null,
    nonce: Math.random().toString(36).slice(2),
    isNextMonth: calendarOffset === 1,
    canUndo: markUndoStack.length > 0, language: uiLanguage(), timeZoneLabel: timeZoneLabel(uiTimeZone()),
    history: (creditsDb?.listDayMarkHistory(12) ?? []) as MarkChange[], view: context.globalState.get<CalendarView>('copilotCredits.calendarView',calendarView), usage: calendarUsage(context,cur?.pacing.dailyBudgetBase??null), orangeAbove: cfg().get<number>('warnAtPercent',85), redAbove: cfg().get<number>('alertAtPercent',95),
  });
}

function currentPacing(context: vscode.ExtensionContext) {
  const premium = lastQuota?.premium;
  if (!premium) return null;
  const { entitlement, label, displayLabel, sourceLabel } = planEntitlement(premium.entitlement);
  const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
  const usedToday = usedOnDay(snaps, todayKey(), uiTimeZone()) ?? undefined;
  const pacing = pacingFor(context, entitlement, premium.remaining, usedToday);
  return { pacing, entitlement, label, displayLabel, sourceLabel, remaining: premium.remaining, snaps };
}

function statusBarFormat(): StatusBarFormat {
  return cfg().get<StatusBarFormat>('statusBarFormat', 'compatto');
}

type StatusColor = 'green' | 'orange' | 'red' | 'unknown';
interface StatusSegmentBundle {
  segment: CompactStatusSegment;
  tooltip: string;
  color: StatusColor;
  locked: boolean;
}

function pacingStatus(pacing: { monthPercent: number; projectedPercent: number } | null | undefined): { circle: string; color: StatusColor; indicator: ReturnType<typeof usageIndicator> | null } {
  if (!pacing) return { circle: '⚪', color: 'unknown', indicator: null };
  // Cerchio indipendente per segmento: soglie 85/95 sulla metrica peggiore
  // tra percentuale attuale e trend/proiezione fine mese.
  const indicator = usageIndicator(pacing.monthPercent, pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95));
  return {
    circle: indicator.color === 'red' ? '🔴' : indicator.color === 'orange' ? '🟠' : '🟢',
    color: indicator.color,
    indicator,
  };
}

function maybeAlertCopilot(context: vscode.ExtensionContext, cur: ReturnType<typeof currentPacing>): void {
  if (!cur) return;
  const { pacing } = cur;
  const indicator = usageIndicator(pacing.monthPercent, pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95));
  const colorName = indicator.color === 'red' ? 'rosso' : indicator.color === 'orange' ? 'arancione' : 'verde';
  const determiningMetric = indicator.determinedBy === 'trend'
    ? `trend fine mese ${pacing.projectedPercent.toFixed(1)}%`
    : `percentuale attuale ${pacing.monthPercent.toFixed(1)}%`;
  if (indicator.color !== 'green' && alertedLevel !== indicator.color) {
    alertedLevel = indicator.color;
    vscode.window.showWarningMessage(
      `Copilot Credits: cerchio ${colorName} per ${determiningMetric} (attuale ${pacing.monthPercent.toFixed(0)}%, trend ${pacing.projectedPercent.toFixed(0)}%). Budget giorno ricalcolato ${pacing.dailyBudgetRecalculated.toFixed(1)} crediti.`
    );
  }
  if (indicator.color === 'green') alertedLevel = '';
  const guardrail = guardrailFor(context, pacing.todayPercentOfBase);
  if (guardrail.locked && guardrail.lockedAtPercent !== null && guardrailAlertedAt !== guardrail.lockedAtPercent) {
    guardrailAlertedAt = guardrail.lockedAtPercent;
    const modal = guardrailConfig().modal;
    void vscode.window.showWarningMessage(guardrail.message, { modal }, 'Sblocca fino prossima soglia').then(async (choice) => {
      if (choice === 'Sblocca fino prossima soglia') await unlockGuardrailCommand(context);
    });
  }
  if (!guardrail.locked) guardrailAlertedAt = 0;
}

function maybeAlertOllama(context: vscode.ExtensionContext, op: ReturnType<typeof ollamaPacing>): void {
  if (!op) return;
  const guardrail = guardrailFor(context, op.pacing.todayPercentOfBase, 'ollama');
  if (guardrail.locked && guardrail.lockedAtPercent !== null && ollamaGuardrailAlertedAt !== guardrail.lockedAtPercent) {
    ollamaGuardrailAlertedAt = guardrail.lockedAtPercent;
    void vscode.window.showWarningMessage(`Ollama: ${guardrail.message}`, { modal: guardrailConfig().modal }, 'Sblocca fino prossima soglia').then(async (choice) => {
      if (choice === 'Sblocca fino prossima soglia') await unlockGuardrailCommand(context, 'ollama');
    });
  }
  if (!guardrail.locked) ollamaGuardrailAlertedAt = 0;
}

function copilotAiSegment(context: vscode.ExtensionContext, label?: string): StatusSegmentBundle {
  const cur = currentPacing(context);
  const plan = effectiveCopilotPlanDisplay();
  if (!cur) {
    return {
      segment: { circle: '⚪', icon: '🤖', label: label ?? `Copilot ${plan}`, percentUsed: null },
      tooltip: `AI Copilot ${plan}: quota non ancora letta o snapshot assente, n/d dichiarato.${lastError ? ` ${lastError}` : ''}`,
      color: 'unknown', locked: false,
    };
  }
  const { pacing } = cur;
  const status = pacingStatus(pacing);
  const guardrail = guardrailFor(context, pacing.todayPercentOfBase);
  const remaining = Math.max(0, cur.entitlement - pacing.used);
  const today = pacing.todayPercentOfBase === null ? 'oggi n/d' : `oggi ${pacing.todayPercentOfBase.toFixed(1)}% del budget giorno`;
  return {
    segment: {
      circle: status.circle, icon: '🤖', label: label ?? `Copilot ${cur.displayLabel}`,
      percentUsed: pacing.monthPercent, used: pacing.used, entitlement: cur.entitlement,
      trendPercent: pacing.projectedPercent,
      exhaustionShort: cfg().get<boolean>('showExhaustionInStatusBar', true) ? formatExhaustionShort(pacing) : null,
    },
    tooltip: `AI Copilot ${cur.displayLabel}: ${pacing.monthPercent.toFixed(1)}% mese, ${pacing.used.toFixed(0)}/${cur.entitlement.toFixed(0)} usati, ${remaining.toFixed(0)} rimasti, ${today}, trend fine mese ${pacing.projectedPercent.toFixed(1)}%. Cerchio AI indipendente soglie ${status.indicator?.orangeAbove ?? 85}/${status.indicator?.redAbove ?? 95} su max(attuale, trend). ${guardrail.message} Fonte limiti: ${cur.sourceLabel}. ${formatPeriod(pacing)}. ${formatResetRemaining(pacing)}.${formatExhaustion(pacing) ? ' ' + formatExhaustion(pacing) + '.' : ''}${lastQuota?.stale ? ' Dati non freschi.' : ''}`,
    color: status.color, locked: guardrail.locked,
  };
}

function ollamaLocalAiSegment(label?: string): StatusSegmentBundle {
  return {
    segment: { circle: '🟢', icon: '🤖', label: label ?? 'Ollama locale', percentUsed: null, unlimited: true },
    tooltip: `AI Ollama locale: illimitato, statistiche dichiarate, nessun budget cloud. Modelli locali: ${lastOllama?.localModels.join(', ') || 'n/d'}.${lastOllama?.localError ? ` ${lastOllama.localError}` : ''}`,
    color: 'green', locked: false,
  };
}

function ollamaCloudAiSegment(context: vscode.ExtensionContext, label?: string): StatusSegmentBundle {
  const plan = effectiveCloudPlan(context);
  const planLabel = ollamaPlanLabel(plan);
  const op = ollamaPacing(context, plan);
  if (!op) {
    const usedUsd = lastOllama?.usage?.totals.usageUsd ?? null;
    return {
      segment: { circle: '⚪', icon: '🤖', label: label ?? `Ollama ${planLabel}`, percentUsed: null, unavailableLabel: usedUsd === null ? 'n/d' : `$${usedUsd.toFixed(2)}` },
      tooltip: `AI Ollama cloud ${planLabel}: budget n/d dichiarato${usedUsd === null ? '' : `, $${usedUsd.toFixed(2)} usati`}. ${lastOllama?.error ?? 'Balance/budget non disponibile: imposta API key Ollama in SecretStorage o un budget personale.'} Il segmento completions resta visibile con il suo cerchio indipendente.`,
      color: 'unknown', locked: false,
    };
  }
  const status = pacingStatus(op.pacing);
  const guardrail = guardrailFor(context, op.pacing.todayPercentOfBase, 'ollama');
  const today = op.pacing.todayPercentOfBase === null ? 'oggi n/d' : `oggi ${op.pacing.todayPercentOfBase.toFixed(1)}% del budget giorno`;
  return {
    segment: {
      circle: status.circle, icon: '🤖', label: label ?? `Ollama ${planLabel}`,
      percentUsed: op.pacing.monthPercent,
      usedLabel: `$${(op.pacing.used / 100).toFixed(2)}/$${(op.cents / 100).toFixed(2)}`,
      trendPercent: op.pacing.projectedPercent,
      exhaustionShort: cfg().get<boolean>('showExhaustionInStatusBar', true) ? formatExhaustionShort(op.pacing) : null,
    },
    tooltip: `AI Ollama cloud ${planLabel}: ${op.pacing.monthPercent.toFixed(1)}% periodo, $${(op.pacing.used / 100).toFixed(2)}/$${(op.cents / 100).toFixed(2)} usati, $${(op.remainingCents / 100).toFixed(2)} rimasti, ${today}, trend fine periodo ${op.pacing.projectedPercent.toFixed(1)}%. Cerchio AI indipendente soglie ${status.indicator?.orangeAbove ?? 85}/${status.indicator?.redAbove ?? 95} su max(attuale, trend). ${guardrail.message} Fonte limiti: ${op.sourceLabel}; reset periodo ${lastOllama?.balance?.periodUntil ?? 'n/d'} UTC. ${formatResetRemaining(op.pacing)}.${formatExhaustion(op.pacing, 'crediti Ollama') ? ' ' + formatExhaustion(op.pacing, 'crediti Ollama') + '.' : ''}`,
    color: status.color, locked: guardrail.locked,
  };
}

function ollamaAiSegment(context: vscode.ExtensionContext, kind: AiStatusKind, label?: string): StatusSegmentBundle {
  return kind === 'ollama-local' ? ollamaLocalAiSegment(label) : ollamaCloudAiSegment(context, label);
}

function completionsSegment(context: vscode.ExtensionContext, aiKind: AiStatusKind): StatusSegmentBundle {
  const provider = completionsProvider(context);
  const showExh = cfg().get<boolean>('showExhaustionInStatusBar', true);
  if (provider === 'none') {
    return {
      segment: { circle: '⚪', icon: '⌨', label: '', percentUsed: null, unavailableLabel: uiLanguage() === 'en' ? 'none' : 'nessuno' },
      tooltip: 'Autocompletamento: nessuno selezionato nel monitor. Il selettore del plugin non instrada le completions di VS Code.',
      color: 'unknown', locked: false,
    };
  }
  if (provider === 'ollama-local') {
    return {
      segment: { circle: '🟢', icon: '⌨', label: aiKind === 'ollama-local' ? '' : 'Ollama locale', percentUsed: null, unlimited: true },
      tooltip: 'Autocompletamento Ollama locale: illimitato, statistiche dichiarate. Provider completions globale/workspace, separato da AI chat.',
      color: 'green', locked: false,
    };
  }
  if (provider === 'ollama-cloud') {
    const cloudPlan = effectiveCloudPlan(context);
    const planLabel = ollamaPlanLabel(cloudPlan);
    const op = ollamaPacing(context, cloudPlan);
    if (!op) {
      return {
        segment: { circle: '⚪', icon: '⌨', label: `Ollama ${planLabel}`, percentUsed: null },
        tooltip: `Autocompletamento Ollama cloud ${planLabel}: percentuale n/d dichiarata. API usage non separa completions da chat. ${lastOllama?.error ?? ''}`,
        color: 'unknown', locked: false,
      };
    }
    const status = pacingStatus(op.pacing);
    return {
      segment: {
        circle: status.circle, icon: '⌨', label: aiKind === 'ollama-cloud' ? 'stesso budget' : `Ollama ${planLabel}`,
        percentUsed: op.pacing.monthPercent,
        usedLabel: `$${(op.pacing.used / 100).toFixed(2)}/$${(op.cents / 100).toFixed(2)}`,
        trendPercent: op.pacing.projectedPercent,
        exhaustionShort: showExh ? formatExhaustionShort(op.pacing) : null,
      },
      tooltip: `Autocompletamento Ollama cloud ${planLabel}: ${op.pacing.monthPercent.toFixed(1)}%, $${(op.pacing.used / 100).toFixed(2)}/$${(op.cents / 100).toFixed(2)} usati, $${(op.remainingCents / 100).toFixed(2)} rimasti, trend ${op.pacing.projectedPercent.toFixed(1)}%. Cerchio completions indipendente soglie ${status.indicator?.orangeAbove ?? 85}/${status.indicator?.redAbove ?? 95} su max(attuale, trend). API usage non separa completions da chat, dichiarato.`,
      color: status.color, locked: false,
    };
  }
  const plan = effectiveCopilotPlanDisplay();
  const snap = lastQuota?.completions;
  const pacing = snap && !snap.unlimited && snap.entitlement > 0 ? pacingFor(context, snap.entitlement, snap.remaining) : null;
  if (snap?.unlimited || (snap && snap.entitlement <= 0)) {
    return {
      segment: { circle: '🟢', icon: '⌨', label: aiKind === 'copilot' ? '' : `Copilot ${plan}`, percentUsed: null, unlimited: true },
      tooltip: `Autocompletamento Copilot ${plan}: illimitato secondo snapshot, fuori dal meter AI Credits.`,
      color: 'green', locked: false,
    };
  }
  if (!snap || !pacing) {
    return {
      segment: { circle: '⚪', icon: '⌨', label: aiKind === 'copilot' ? '' : `Copilot ${plan}`, percentUsed: null },
      tooltip: `Autocompletamento Copilot ${plan}: snapshot assente, n/d dichiarato, nessuna percentuale inventata.`,
      color: 'unknown', locked: false,
    };
  }
  const status = pacingStatus(pacing);
  return {
    segment: {
      circle: status.circle, icon: '⌨', label: aiKind === 'copilot' ? '' : `Copilot ${plan}`,
      percentUsed: pacing.monthPercent, used: pacing.used, entitlement: snap.entitlement,
      trendPercent: pacing.projectedPercent,
      exhaustionShort: showExh ? formatExhaustionShort(pacing) : null,
    },
    tooltip: `Autocompletamento Copilot ${plan}: ${pacing.monthPercent.toFixed(1)}% mese, ${pacing.used.toFixed(0)}/${snap.entitlement.toFixed(0)} usati, ${snap.remaining.toFixed(0)} rimasti, trend fine mese ${pacing.projectedPercent.toFixed(1)}%. Cerchio completions indipendente soglie ${status.indicator?.orangeAbove ?? 85}/${status.indicator?.redAbove ?? 95} su max(attuale, trend).${formatExhaustion(pacing, 'completions') ? ' ' + formatExhaustion(pacing, 'completions') + '.' : ''} Provider completions separato da AI chat, globale/workspace.`,
    color: status.color, locked: false,
  };
}

function worstStatusColor(a: StatusColor, b: StatusColor): StatusColor {
  const rank: Record<StatusColor, number> = { unknown: 0, green: 1, orange: 2, red: 3 };
  return rank[a] >= rank[b] ? a : b;
}

function updateCompactStatusBar(context: vscode.ExtensionContext): void {
  // Un solo item visibile: niente selettore provider, completions o Ollama
  // separati che possano rubare spazio e far sparire il segmento AI.
  currentProviderStatusBar.hide();
  completionsStatusBar.hide();
  ollamaStatusBar.hide();

  const { current, note } = currentChat(context);
  const kind = aiStatusKind(context, current);
  const completionProvider = completionsProvider(context);
  const bothCopilot = kind === 'copilot' && completionProvider === 'copilot';
  const ai = kind === 'copilot'
    ? copilotAiSegment(context, bothCopilot ? effectiveCopilotPlanDisplay() : undefined)
    : ollamaAiSegment(context, kind);
  // Completions sempre presente come secondo segmento/cerchio, anche se
  // il budget Ollama cloud e' n/d.
  const completions = completionsSegment(context, kind);

  statusBar.text = formatCombinedStatusBar({ ai: ai.segment, completions: completions.segment, locked: ai.locked || completions.locked });
  const worst = worstStatusColor(ai.color, completions.color);
  statusBar.color = worst === 'red' ? '#e5534b' : worst === 'orange' ? '#f0883e' : worst === 'green' ? '#3fb950' : undefined;
  statusBar.command = 'copilotCredits.quickMenu';
  setMainStatusTooltip(`${ai.tooltip}\n${completions.tooltip}\nChat corrente: ${providerLabel(current.provider)}${current.model ? ` · ${current.model}` : ''} (${note}); ${sourceLabel(current.source)}). Click: menu Dashboard, provider chat, provider completions, impostazioni, refresh.`);
  statusBar.show();

  if (kind === 'ollama-cloud') maybeAlertOllama(context, ollamaPacing(context, effectiveCloudPlan(context)));
  else if (kind === 'copilot') maybeAlertCopilot(context, currentPacing(context));
}

function updateCurrentProviderStatusBar(context: vscode.ExtensionContext): void {
  // Compatto: mai selettore duplicato. Esteso: selettore solo se l'utente
  // sceglie esplicitamente entrambi-uguali; provider chat resta nel menu.
  if (statusBarFormat() === 'compatto' || cfg().get<string>('currentChatProviderDisplay', 'evidenzia-altro-compatto') !== 'entrambi-uguali') {
    currentProviderStatusBar.hide();
    return;
  }
  const { current, note } = currentChat(context);
  const kind = aiStatusKind(context, current);
  const copilot = currentPacing(context);
  const ollama = kind === 'ollama-cloud' ? ollamaPacing(context, effectiveCloudPlan(context)) : null;
  const pacing = kind === 'ollama-cloud' ? ollama?.pacing : kind === 'copilot' ? copilot?.pacing : null;
  const resolvedProviderLabel = kind === 'ollama-local' ? 'Ollama locale' : kind === 'ollama-cloud' ? 'Ollama cloud' : 'Copilot';
  const planLabel = kind === 'ollama-local' ? '∞' : kind === 'ollama-cloud' ? ollamaPlanLabel(effectiveCloudPlan(context)) : effectiveCopilotPlanDisplay();
  const ind = pacing ? usageIndicator(pacing.monthPercent, pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95)) : null;
  const circle = kind === 'ollama-local' ? '🟢' : !ind ? '⚪' : ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
  currentProviderStatusBar.text = current.provider === 'unknown' && kind === 'copilot' && !copilot
    ? formatCurrentProvider(current, true)
    : formatChatIndicator({ language: uiLanguage(),
      circle, providerLabel: resolvedProviderLabel, planLabel, model: current.model,
      percentUsed: pacing?.monthPercent ?? null, trendPercent: pacing?.projectedPercent ?? null,
      exhaustionShort: cfg().get<boolean>('showExhaustionInStatusBar', true) && pacing ? formatExhaustionShort(pacing) : null,
      current: true, selectorOnly: true,
    });
  currentProviderStatusBar.tooltip = `Provider chat corrente: ${providerLabel(current.provider)}${current.model ? ` · modello ${current.model}` : ''}. Fonte: ${note}; ${sourceLabel(current.source)}. Click: dropdown QuickPick Copilot/Ollama Pro/Ollama locale/Automatico chat corrente, associazione per chat. VS Code status bar non ha dropdown nativo: QuickPick ancorato al comando. API VS Code non espone chat generica attiva o modello picker; rilevamento reale solo richiesta al participant @router60stech.`;
  currentProviderStatusBar.command = 'copilotCredits.selectCurrentChatProvider';
  currentProviderStatusBar.show();
}

function planDisplayNameForStatus(plan: string): string {
  const map: Record<string, string> = { auto: 'Auto', free: 'Free', pro: 'Pro', proPlus: 'Pro+', max: 'Max', business: 'Business', enterprise: 'Enterprise', legacyPro: 'Pro legacy', legacyProPlus: 'Pro+ legacy' };
  return map[plan] ?? plan;
}

function completionsProvider(context: vscode.ExtensionContext): CompletionsProvider {
  const workspaceChoice = context.workspaceState.get<CompletionsProvider | null>('copilotCredits.completionsProviderWorkspace', null);
  if (cfg().get<string>('completionsScope', 'global') === 'workspace' && workspaceChoice) return workspaceChoice;
  return cfg().get<CompletionsProvider>('completionsProvider', 'copilot');
}

function updateCompletionsIndicator(context: vscode.ExtensionContext): void {
  const provider = completionsProvider(context);
  const initialSnap = lastQuota?.completions;
  const meteredCopilot = Boolean(initialSnap && !initialSnap.unlimited && initialSnap.entitlement > 0);
  const shouldShowExtended = aiStatusKind(context) !== 'copilot'
    || provider !== 'copilot'
    || effectiveCopilotPlan().plan === 'free'
    || meteredCopilot
    || cfg().get<boolean>('showCompletionsStatusBar', false);
  if (statusBarFormat() === 'compatto' || !shouldShowExtended) {
    completionsStatusBar.hide();
    return;
  }
  const showExh = cfg().get<boolean>('showExhaustionInStatusBar', true);
  completionsStatusBar.command = 'copilotCredits.selectCompletionsProvider';
  if (provider === 'ollama-local' || provider === 'none') {
    completionsStatusBar.text = formatCompletionsIndicator({ language: uiLanguage(), circle: '🟢', provider, planLabel: 'Locale', percentUsed: null, remaining: null, unlimited: provider === 'ollama-local' });
    completionsStatusBar.tooltip = provider === 'none'
      ? 'Autocompletamento: nessuno selezionato. Click: dropdown provider completions separato da AI chat.'
      : 'Autocompletamento Ollama locale: illimitato, statistiche dichiarate. Provider completions globale/workspace, non per singola chat. Click: dropdown separato.';
    completionsStatusBar.show();
    return;
  }
  if (provider === 'ollama-cloud') {
    const cloudPlan = effectiveCloudPlan(context);
    const op = ollamaPacing(context, cloudPlan);
    const ind = op ? usageIndicator(op.pacing.monthPercent, op.pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95)) : null;
    const circle = !ind ? '⚪' : ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
    completionsStatusBar.text = formatCompletionsIndicator({ language: uiLanguage(),
      circle, provider, planLabel: ollamaPlanLabel(cloudPlan),
      percentUsed: op?.pacing.monthPercent ?? null, usedLabel: op ? `$${(op.pacing.used/100).toFixed(2)}/$${(op.cents/100).toFixed(2)} usati` : undefined, remainingLabel: op ? `$${(op.remainingCents/100).toFixed(2)} rimasti` : undefined, remaining: null,
      trendPercent: op?.pacing.projectedPercent ?? null,
      exhaustionShort: showExh && op ? formatExhaustionShort(op.pacing) : null,
    });
    completionsStatusBar.tooltip = op ? `Autocompletamento Ollama cloud: $${(op.pacing.used/100).toFixed(2)}/$${(op.cents/100).toFixed(2)} usati, trend ${op.pacing.projectedPercent.toFixed(1)}%. Percentuale dal budget crediti Ollama, API usage non separa completions da chat, dichiarato. Colore/trend indipendenti da AI chat. Click: dropdown completions globale/workspace.` : 'Autocompletamento Ollama cloud: percentuale dal budget crediti Ollama, API usage non separa completions da chat, dichiarato. Colore/trend indipendenti da AI chat. Click: dropdown completions globale/workspace.';
    completionsStatusBar.show();
    return;
  }
  const snap = lastQuota?.completions;
  const pacing = snap && !snap.unlimited && snap.entitlement > 0 ? pacingFor(context, snap.entitlement, snap.remaining) : null;
  const ind = pacing ? usageIndicator(pacing.monthPercent, pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95)) : null;
  const circle = !ind ? '⚪' : ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
  completionsStatusBar.text = formatCompletionsIndicator({ language: uiLanguage(),
    circle, provider, planLabel: effectiveCopilotPlanDisplay(),
    percentUsed: pacing?.monthPercent ?? null, used: pacing?.used ?? null, entitlement: snap && pacing ? snap.entitlement : null, remaining: snap && pacing ? snap.remaining : null,
    trendPercent: pacing?.projectedPercent ?? null,
    exhaustionShort: showExh && pacing ? formatExhaustionShort(pacing) : null,
    unlimited: Boolean(snap?.unlimited || (snap && snap.entitlement <= 0)),
  });
  completionsStatusBar.tooltip = pacing && snap
    ? `Autocompletamento Copilot ${effectiveCopilotPlanDisplay()}: ${pacing.monthPercent.toFixed(1)}%, ${pacing.used.toFixed(0)}/${snap.entitlement.toFixed(0)} usati, ${snap.remaining.toFixed(0)} rimasti, trend ${pacing.projectedPercent.toFixed(1)}%.${formatExhaustion(pacing, 'completions') ? ' ' + formatExhaustion(pacing, 'completions') + '.' : ''} Provider completions separato da AI chat, globale/workspace. Click: dropdown completions.`
    : 'Autocompletamento Copilot: illimitato o snapshot assente n/d dichiarato. Provider separato da AI chat. Click: dropdown completions.';
  completionsStatusBar.show();
}


function updateOllamaStatusBar(context: vscode.ExtensionContext): void {
  const mode = providerMode();
  const current = currentChat(context).current;
  const kind = aiStatusKind(context, current);
  // Compatto: un solo item combinato. Esteso: se il segmento AI principale
  // e' gia' Ollama locale/cloud, niente duplicato separato. L'item separato
  // resta solo come altro provider in modalita' Entrambi con main Copilot.
  if (statusBarFormat() === 'compatto' || kind !== 'copilot' || mode !== 'both') { ollamaStatusBar.hide(); return; }
  const display = cfg().get<string>('currentChatProviderDisplay', 'evidenzia-altro-compatto');
  if (display === 'evidenzia-altro-nascosto') { ollamaStatusBar.hide(); return; }
  const compactOther = display === 'evidenzia-altro-compatto';
  const showExh = cfg().get<boolean>('showExhaustionInStatusBar', true);
  if (configuredOllamaPlan() === 'local') {
    ollamaStatusBar.text = '🟢 🤖 Ollama locale ∞';
    ollamaStatusBar.color = '#3fb950';
    ollamaStatusBar.tooltip = `Altro provider Ollama locale: illimitato, statistiche dichiarate, nessun budget cloud. Modelli: ${lastOllama?.localModels.join(', ') || 'n/d'}. Click: dettaglio Ollama.`;
    ollamaStatusBar.show(); return;
  }
  const cloudPlan = effectiveCloudPlan(context);
  const op = ollamaPacing(context, cloudPlan);
  // Inferenza debole/altro provider cloud senza balance: non mostrare un
  // separato "Ollama Pro budget n/d" che ruba spazio a Copilot+completions.
  if (!op) { ollamaStatusBar.hide(); return; }
  const ind = usageIndicator(op.pacing.monthPercent, op.pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95));
  const circle = ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
  const guardrail = guardrailFor(context, op.pacing.todayPercentOfBase, 'ollama');
  ollamaStatusBar.text = formatOllamaStatusBar({ language: uiLanguage(),
    circle, planLabel: ollamaPlanLabel(cloudPlan), monthPercent: op.pacing.monthPercent,
    todayPercent: op.pacing.todayPercentOfBase, trendPercent: op.pacing.projectedPercent,
    exhaustionShort: showExh ? formatExhaustionShort(op.pacing) : null,
    remainingUsd: op.remainingCents / 100, usedUsd: op.pacing.used / 100, totalUsd: op.cents / 100, locked: guardrail.locked, compact: compactOther, current: false,
  });
  ollamaStatusBar.color = ind.color === 'red' ? '#e5534b' : ind.color === 'orange' ? '#f0883e' : '#3fb950';
  ollamaStatusBar.tooltip = `Altro provider Ollama cloud ${ollamaPlanLabel(cloudPlan)} (fonte limiti: ${op.sourceLabel}). ${guardrail.message} Usati $${(op.pacing.used/100).toFixed(2)}/$${(op.cents/100).toFixed(2)}, trend ${op.pacing.projectedPercent.toFixed(1)}%, reset periodo ${lastOllama?.balance?.periodUntil ?? 'n/d'} UTC. ${formatResetRemaining(op.pacing)}.${formatExhaustion(op.pacing, 'crediti Ollama') ? ' ' + formatExhaustion(op.pacing, 'crediti Ollama') + '.' : ''} API key solo SecretStorage. Click: dettaglio Ollama.`;
  ollamaStatusBar.show();
  maybeAlertOllama(context, op);
}

function setMainStatusTooltip(details: string): void {
  const md = new vscode.MarkdownString(brandTooltipMarkdown(details));
  md.supportHtml = true;
  md.isTrusted = false;
  statusBar.tooltip = md;
}

function showStatusBarFallback(error: unknown): void {
  // Fail-safe: un errore di calcolo/provider non deve far sparire l'item.
  // Nascondi solo i secondari potenzialmente stale; il main resta visibile.
  try { completionsStatusBar?.hide(); } catch { /* item non ancora creato */ }
  try { ollamaStatusBar?.hide(); } catch { /* item non ancora creato */ }
  try { currentProviderStatusBar?.hide(); } catch { /* item non ancora creato */ }
  if (!statusBar) return;
  statusBar.text = STATUS_BAR_FALLBACK;
  statusBar.color = undefined;
  statusBar.command = 'copilotCredits.quickMenu';
  setMainStatusTooltip(`Copilot Credits: aggiornamento status bar non riuscito (${safeStatusBarError(error)}). Click: menu Dashboard/impostazioni/refresh. Se non vedi l'item, click destro sulla status bar e riabilita "Copilot Credits"); poi Developer: Reload Window.`);
  statusBar.show();
}

let rerenderingOpenPanels = false;
function rerenderOpenPanels(context: vscode.ExtensionContext): void {
  if (rerenderingOpenPanels) return;
  rerenderingOpenPanels = true;
  try {
    // Calendario/dashboard aperti seguono status bar/refresh senza chiudersi
    // e senza perdere vista o mese selezionato (stato in calendarOffset/view).
    if (calendarPanel) renderCalendarPanel(context);
    for (const [view, panel] of panels) renderDashboardPanel(context, view, panel);
  } catch { /* pannello chiuso durante rerender: status bar resta prioritaria */ }
  finally { rerenderingOpenPanels = false; }
}

function updateStatusBar(context: vscode.ExtensionContext): void {
  try {
    updateStatusBarUnsafe(context);
    rerenderOpenPanels(context);
    // Invariante finale in entrambi i formati: il main non resta mai nascosto.
    statusBar.show();
  } catch (error) {
    showStatusBarFallback(error);
  }
}

function updateStatusBarUnsafe(context: vscode.ExtensionContext): void {
  if (statusBarFormat() === 'compatto') {
    updateCompactStatusBar(context);
    return;
  }

  // Esteso: item separati ma senza duplicazioni di default. Priorita'
  // adiacenti main > completions > Ollama > selettore: AI viene prima.
  updateCurrentProviderStatusBar(context);
  updateOllamaStatusBar(context);
  updateCompletionsIndicator(context);
  const current = currentChat(context).current;
  const kind = aiStatusKind(context, current);
  statusBar.command = 'copilotCredits.quickMenu';
  if (kind !== 'copilot') {
    const ai = ollamaAiSegment(context, kind);
    const plan = effectiveCloudPlan(context);
    const op = kind === 'ollama-cloud' ? ollamaPacing(context, plan) : null;
    if (kind === 'ollama-local') {
      statusBar.text = '🟢 🤖 Ollama locale ∞';
    } else if (op) {
      const guardrail = guardrailFor(context, op.pacing.todayPercentOfBase, 'ollama');
      statusBar.text = formatOllamaStatusBar({
        language: uiLanguage(), circle: ai.segment.circle, planLabel: ollamaPlanLabel(plan),
        monthPercent: op.pacing.monthPercent, todayPercent: op.pacing.todayPercentOfBase,
        trendPercent: op.pacing.projectedPercent,
        exhaustionShort: cfg().get<boolean>('showExhaustionInStatusBar', true) ? formatExhaustionShort(op.pacing) : null,
        remainingUsd: op.remainingCents / 100, usedUsd: op.pacing.used / 100, totalUsd: op.cents / 100,
        locked: guardrail.locked, current: current.provider === 'ollama-cloud',
      });
    } else {
      statusBar.text = `⚪ 🤖 Ollama ${ollamaPlanLabel(plan)} n/d`;
    }
    statusBar.color = ai.color === 'red' ? '#e5534b' : ai.color === 'orange' ? '#f0883e' : ai.color === 'green' ? '#3fb950' : undefined;
    setMainStatusTooltip(`${ai.tooltip}\nClick: menu Dashboard, provider chat, provider completions, impostazioni, refresh.`);
    statusBar.show();
    maybeAlertOllama(context, op);
    return;
  }

  const cur = currentPacing(context);
  if (!cur) {
    statusBar.text = '$(copilot) crediti: —';
    setMainStatusTooltip(`${lastError ?? 'Quota Copilot non ancora letta.'} Click: menu Dashboard, provider chat, provider completions, impostazioni, refresh.`);
    statusBar.show();
    return;
  }
  const { pacing } = cur;
  const indicator = usageIndicator(pacing.monthPercent, pacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95));
  const circle = indicator.color === 'red' ? '🔴' : indicator.color === 'orange' ? '🟠' : '🟢';
  const colorName = indicator.color === 'red' ? 'rosso' : indicator.color === 'orange' ? 'arancione' : 'verde';
  const determiningMetric = indicator.determinedBy === 'trend'
    ? `trend fine mese ${pacing.projectedPercent.toFixed(1)}%`
    : `percentuale attuale ${pacing.monthPercent.toFixed(1)}%`;
  const guardrail = guardrailFor(context, pacing.todayPercentOfBase);
  const compSnap = lastQuota?.completions;
  const compPacing = compSnap && !compSnap.unlimited && compSnap.entitlement > 0
    ? pacingFor(context, compSnap.entitlement, compSnap.remaining)
    : null;
  const showExh = cfg().get<boolean>('showExhaustionInStatusBar', true);
  statusBar.text = formatStatusBar({ language: uiLanguage(),
    circle,
    exhaustionShort: showExh ? formatExhaustionShort(pacing) : null,
    planLabel: cur.label,
    monthPercent: pacing.monthPercent, used: pacing.used, entitlement: cur.entitlement,
    todayPercent: pacing.todayPercentOfBase,
    trendPercent: pacing.projectedPercent,
    locked: guardrail.locked,
    format: 'esteso',
    completions: compSnap && compPacing ? { percentUsed: compPacing.monthPercent, remaining: compSnap.remaining, trendPercent: compPacing.projectedPercent, exhaustionShort: showExh ? formatExhaustionShort(compPacing) : null } : null,
  });
  if (providerForMode(current.provider) === 'copilot') statusBar.text = `▶ ${statusBar.text}`;
  statusBar.color = indicator.color === 'red' ? '#e5534b' : indicator.color === 'orange' ? '#f0883e' : '#3fb950';
  // Free: due icone separate modelli/chat e completions, colori 85/95 indipendenti.
  const isFree = cur.label === 'free';
  if (isFree) {
    const chatSnap = lastQuota?.chat;
    const chatPacing = chatSnap && !chatSnap.unlimited && chatSnap.entitlement > 0
      ? pacingFor(context, chatSnap.entitlement, chatSnap.remaining)
      : null;
    const modelIndicator = chatPacing ? usageIndicator(chatPacing.monthPercent, chatPacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95)) : null;
    const compIndicator = compPacing ? usageIndicator(compPacing.monthPercent, compPacing.projectedPercent, cfg().get('warnAtPercent', 85), cfg().get('alertAtPercent', 95)) : null;
    const circleFor = (ind: typeof modelIndicator) => !ind ? '⚪' : ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
    const free = formatFreeIndicators({ language: uiLanguage(),
      modelCircle: circleFor(modelIndicator),
      completionsCircle: circleFor(compIndicator),
      modelPercent: chatPacing?.monthPercent ?? null, modelUsed: chatPacing?.used ?? null, modelEntitlement: chatSnap && chatPacing ? chatSnap.entitlement : null,
      modelTrendPercent: chatPacing?.projectedPercent ?? null,
      completionsPercent: compPacing?.monthPercent ?? null, completionsUsed: compPacing?.used ?? null, completionsEntitlement: compSnap && compPacing ? compSnap.entitlement : null,
      completionsRemaining: compSnap && compPacing ? compSnap.remaining : null,
      completionsTrendPercent: compPacing?.projectedPercent ?? null,
      modelExhaustionShort: showExh && chatPacing ? formatExhaustionShort(chatPacing) : null,
      completionsExhaustionShort: showExh && compPacing ? formatExhaustionShort(compPacing) : null,
    });
    statusBar.text = free.model;
    setMainStatusTooltip(chatPacing
      ? `Modelli/chat Copilot Free: ${chatPacing.monthPercent.toFixed(1)}% mese, ${chatPacing.used.toFixed(0)}/${chatSnap?.entitlement.toFixed(0)} usati, trend ${chatPacing.projectedPercent.toFixed(1)}%, cerchio dalla metrica peggiore soglie 85/95.${formatExhaustion(chatPacing, 'crediti modelli') ? ' ' + formatExhaustion(chatPacing, 'crediti modelli') + '.' : ''} Piano Free, fonte limiti: ${cur.sourceLabel}. Click: menu Dashboard, provider chat, provider completions, impostazioni, refresh.`
      : 'Modelli/chat Copilot Free: quota modelli non dichiarata o snapshot chat assente, percentuale n/d, nessuna percentuale inventata. Click: menu Dashboard, provider chat, provider completions, impostazioni, refresh.');
    if (completionsProvider(context) === 'copilot') {
      completionsStatusBar.text = free.completions;
      completionsStatusBar.tooltip = compPacing && compSnap
        ? `Autocompletamento Copilot Free: ${compPacing.monthPercent.toFixed(1)}% mese, ${compPacing.used.toFixed(0)}/${compSnap.entitlement.toFixed(0)} usati, ${compSnap.remaining.toFixed(0)} rimasti, trend ${compPacing.projectedPercent.toFixed(1)}%, cerchio completions indipendente soglie ${compIndicator?.orangeAbove ?? 85}/${compIndicator?.redAbove ?? 95} su max(attuale, trend).${formatExhaustion(compPacing, 'completions') ? ' ' + formatExhaustion(compPacing, 'completions') + '.' : ''} Click: seleziona provider completions o apri dettaglio dal menu.`
        : 'Autocompletamento Copilot Free: snapshot completions assente, n/d dichiarato. Click: seleziona provider completions o apri dettaglio dal menu.';
      completionsStatusBar.command = 'copilotCredits.selectCompletionsProvider';
      completionsStatusBar.show();
    }
  }
  const comp = lastQuota?.completions;
  const compText = !comp ? 'completions: snapshot assente' : comp.unlimited || comp.entitlement <= 0 ? 'completions: illimitato' : `completions: ${(comp.entitlement - comp.remaining).toFixed(0)}/${comp.entitlement.toFixed(0)}`;
  if (!isFree) setMainStatusTooltip(`Piano Copilot ${cur.displayLabel} (fonte limiti: ${cur.sourceLabel}). ${guardrail.message} Cerchio AI ${colorName}: determinato da ${determiningMetric}, la metrica peggiore tra attuale ${pacing.monthPercent.toFixed(1)}% e trend ${pacing.projectedPercent.toFixed(1)}%. Soglie: arancione sopra ${indicator.orangeAbove}%, rosso sopra ${indicator.redAbove}%. ${compText} · Usati ${pacing.used.toFixed(0)}/${cur.entitlement.toFixed(0)} crediti · budget giorno ricalcolato ${pacing.dailyBudgetRecalculated.toFixed(1)}. ${formatPeriod(pacing)}. ${formatResetRemaining(pacing)}.${formatExhaustion(pacing) ? ' ' + formatExhaustion(pacing) + '.' : ''}${lastQuota?.stale ? ' Dati non freschi.' : ''} Click: menu Dashboard, provider chat, provider completions, impostazioni, refresh.`);
  statusBar.show();
  maybeAlertCopilot(context, cur);
}

function ollamaDashboardData(context: vscode.ExtensionContext) {
  const current = currentChat(context);
  const kind = aiStatusKind(context, current.current);
  const op = kind === 'ollama-local' ? null : ollamaPacing(context, effectiveCloudPlan(context));
  return {
    providerMode: providerMode(),
    ollama: lastOllama,
    ollamaPlan: kind === 'ollama-local' ? 'local' : effectiveCloudPlan(context),
    ollamaPacing: op?.pacing ?? null,
    ollamaEntitlementCents: op?.cents ?? 0,
    ollamaBreakdown: context.globalState.get<Breakdown | null>(OLLAMA_BREAKDOWN_KEY, null),
    ollamaGuardrail: guardrailFor(context, op?.pacing.todayPercentOfBase ?? null, 'ollama'),
    ollamaHistoryDays: (creditsDb?.dailyUsage('ollama') ?? []).map((d) => ({ ...d, source: 'snapshot-delta' as const, estimated: false })),
    ollamaHistoryMonths: creditsDb?.monthlyUsage('ollama') ?? [],
    currentChat: current.current,
    currentChatNote: current.note,
  };
}


function openDashboard(context: vscode.ExtensionContext, view: DashboardView = 'dashboard', refreshQuota = true): void {
  const titles: Record<DashboardView, string> = { dashboard: 'Copilot Credits', models: t(uiLanguage(), 'modelsAndTasks'), completions: t(uiLanguage(), 'autocomplete'), ollama: 'Ollama' };
  let panel = panels.get(view);
  if (panel) panel.reveal(vscode.ViewColumn.One);
  else {
    panel = vscode.window.createWebviewPanel(`copilotCredits.${view}`, titles[view], vscode.ViewColumn.One, { enableScripts: false, enableCommandUris: true });
    panels.set(view, panel);
    panel.onDidDispose(() => panels.delete(view));
  }
  renderDashboardPanel(context, view, panel);
  if (refreshQuota) void refresh(context);
}

function renderDashboardPanel(context: vscode.ExtensionContext, view: DashboardView, panel: vscode.WebviewPanel): void {
  const cur = currentPacing(context);
  if (!cur) {
    panel.webview.html = renderDashboard({
      view, taskCategories: classifyOptions(context).categories,
      planLabel: effectiveCopilotPlanDisplay(), entitlement: 0, remaining: 0,
      pacing: computePacing({ entitlement: 0, remaining: 0, now: new Date(), timeZone: cfg().get<string>('timeZone', ''), language: uiLanguage() }), language: uiLanguage(), timeZone: uiTimeZone(),
      resetDate: null, fetchedAt: new Date().toISOString(), stale: true,
      error: lastError ?? 'Quota non letta: esegui «Copilot Credits: aggiorna».',
      series: [], breakdown: liveCopilotBreakdown(context), sampleData: false, completions: lastQuota?.completions ?? null, chat: lastQuota?.chat ?? null, workdays: cfg().get<number[]>('workdays', [1,2,3,4,5]), holidays: excludedDates(), dayTypes: dayMarks(), permessoHours: permessoHours(), workdayHours: effectiveWorkdayHours(), schedule: scheduleSettings(), daySchedules: daySchedules(), snapshots: context.globalState.get<Snapshot[]>(SNAP_KEY, []), movingAverageWorkHours: cfg().get<number>('movingAverageWorkHours', 8), periodStartDate: periodStart(context).date, periodStartSource: periodStart(context).source, orangeAbovePercent: cfg().get<number>('warnAtPercent', 85), redAbovePercent: cfg().get<number>('alertAtPercent', 95), ...ollamaDashboardData(context), officialSyncStatus: context.globalState.get<OfficialSyncState | null>(OFFICIAL_SYNC_STATE_KEY, null)?.message ?? null,
    });
    return;
  }
  panel.webview.html = renderDashboard({
    view, taskCategories: classifyOptions(context).categories,
    planLabel: `${cur.displayLabel} · limiti: ${cur.sourceLabel}`,
    entitlement: cur.entitlement,
    remaining: cur.remaining,
    pacing: cur.pacing,
    resetDate: lastQuota?.quotaResetDate ?? null,
    fetchedAt: lastQuota?.fetchedAt ?? new Date().toISOString(),
    stale: Boolean(lastQuota?.stale),
    error: lastError,
    series: dailySeries(cur.snaps, uiTimeZone()),
    breakdown: liveCopilotBreakdown(context),
    sampleData: false,
    completions: lastQuota?.completions ?? null,
    chat: lastQuota?.chat ?? null,
    workdays: cfg().get<number[]>('workdays', [1, 2, 3, 4, 5]),
    holidays: excludedDates(), dayTypes: dayMarks(), permessoHours: permessoHours(), workdayHours: effectiveWorkdayHours(), schedule: scheduleSettings(), daySchedules: daySchedules(), snapshots: context.globalState.get<Snapshot[]>(SNAP_KEY, []), movingAverageWorkHours: cfg().get<number>('movingAverageWorkHours', 8),
    periodStartDate: periodStart(context).date, periodStartSource: periodStart(context).source,
    historyDays: mergeDays(aggregateDays(cur.snaps,uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, [])),
    historyMonths: aggregateMonths(mergeDays(aggregateDays(cur.snaps,uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, []))),
    insights: buildInsights({ routerOutcomes: creditsDb?.routerOutcomeRows() ?? [], contextPreset: cfg().get<ContextPresetName>('contextPreset', 'Bilanciato'), breakdown: liveCopilotBreakdown(context), days: mergeDays(aggregateDays(cur.snaps,uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, [])), pacing: cur.pacing, entitlement: cur.entitlement }),
    orangeAbovePercent: cfg().get<number>('warnAtPercent', 85), redAbovePercent: cfg().get<number>('alertAtPercent', 95),
    guardrail: guardrailFor(context, cur.pacing.todayPercentOfBase),
    calibration: buildCalibration({ breakdown: liveCopilotBreakdown(context), entitlement: cur.entitlement, used: cur.pacing.used, workdaysRemainingAfterToday: cur.pacing.workdaysRemainingAfterToday, todayWeight: cur.pacing.todayWeight * (1 - cur.pacing.todayScheduleFraction), projectedMonthEnd: cur.pacing.projectedMonthEnd }),
    routerPlan: routerPlanFor(context, cur.pacing.projectedMonthEnd), routerOutcomes: aggregateRouterOutcomes(creditsDb?.routerOutcomeRows() ?? []).cells.map(c=>({category:c.category??"Non classificato",tier:c.tier??"unknown",model:c.model??"unknown",attempts:c.tasks,successes:c.successes,escalations:c.escalations,credits:c.totalCredits??0,creditsPerSuccess:c.costPerSuccessfulTask,successRate:c.successRate,sampleSufficient:c.sampleSufficient})), routerAB: routerABSummary(context), language: uiLanguage(), timeZone: uiTimeZone(), ...ollamaDashboardData(context), officialSyncStatus: context.globalState.get<OfficialSyncState | null>(OFFICIAL_SYNC_STATE_KEY, null)?.message ?? null,
  });
}

async function unlockGuardrailCommand(context: vscode.ExtensionContext, provider: 'copilot' | 'ollama' = 'copilot'): Promise<void> {
  const cur = provider === 'ollama' ? ollamaPacing(context) : currentPacing(context);
  const evaluation = guardrailFor(context, cur?.pacing.todayPercentOfBase ?? null, provider);
  if (!evaluation.locked || evaluation.lockedAtPercent === null) {
    vscode.window.showInformationMessage(`Copilot Credits: ${evaluation.message}`);
    return;
  }
  const confirm = await vscode.window.showWarningMessage(
    `Sbloccare il soft-lock a ${evaluation.lockedAtPercent}%? Potrai continuare fino al prossimo blocco ${evaluation.nextThresholdPercent}% del budget giorno. Copilot non era bloccato tecnicamente: questo e' un controllo volontario.`,
    { modal: true }, 'Sblocca');
  if (confirm !== 'Sblocca') return;
  await context.globalState.update(provider === 'ollama' ? OLLAMA_GUARDRAIL_KEY : GUARDRAIL_KEY, unlockGuardrail(evaluation));
  creditsDb?.logGuardrailUnlock(evaluation.state.date, evaluation.lockedAtPercent, evaluation.todayPercent, provider);
  updateStatusBar(context);
  vscode.window.showInformationMessage(`Copilot Credits: sbloccato fino al prossimo blocco ${evaluation.nextThresholdPercent}%. Reset automatico domani.`);
}


function routerUserAgentPath(): string {
  return path.join(os.homedir(), '.copilot', 'agents', 'router-60s-tech.agent.md');
}

async function installRouterUserAgentCommand(context: vscode.ExtensionContext): Promise<void> {
  const plan = routerPlanFor(context);
  const agentFiles = plan.files.filter(f => f.relativePath.startsWith('.github/agents/'));
  const dir = path.dirname(routerUserAgentPath());
  const existing = agentFiles.filter(f => fs.existsSync(path.join(dir, path.basename(f.relativePath))));
  const confirm = await vscode.window.showWarningMessage(
    `${existing.length ? 'Aggiornare' : 'Installare'} Router 60s Tech (${plan.planLabel}, 4 agenti Lightweight/Versatile/Powerful+entry) per tutti i workspace in ${dir}? ${plan.autoOnly ? 'Free Auto-only: nessun modello nominativo forzato. ' : ''}Dopo l'installazione apri una nuova Copilot Chat e seleziona «Router 60s Tech».${existing.length ? ' I file esistenti vengono salvati come backup .bak con timestamp.' : ''}`,
    { modal: true }, existing.length ? 'Aggiorna con backup' : 'Installa Router');
  if (!confirm) return;
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const file of agentFiles) {
    const target = path.join(dir, path.basename(file.relativePath));
    if (fs.existsSync(target)) fs.copyFileSync(target, `${target}.bak-${stamp}`);
    fs.writeFileSync(target, file.content, 'utf8');
  }
  await context.globalState.update(ROUTER_USER_PROMPT_DISMISSED_KEY, true);
  vscode.window.showInformationMessage(`Copilot Credits: Router 60s Tech ${plan.planLabel} installato (${agentFiles.length} agenti) in ${dir}. Apri una nuova Copilot Chat: selettore agente → Router 60s Tech.`);
}

async function maybePromptRouterUserAgent(context: vscode.ExtensionContext): Promise<void> {
  if (fs.existsSync(routerUserAgentPath())) return;
  if (context.globalState.get<boolean>(ROUTER_USER_PROMPT_DISMISSED_KEY, false)) return;
  const choice = await vscode.window.showInformationMessage(
    'Router 60s Tech non è ancora nella selezione agenti: va installato una volta in ~/.copilot/agents. Vuoi installarlo per tutti i workspace?',
    'Installa Router', 'Non ora', 'Non chiedere più');
  if (choice === 'Installa Router') await installRouterUserAgentCommand(context);
  else if (choice === 'Non chiedere più') await context.globalState.update(ROUTER_USER_PROMPT_DISMISSED_KEY, true);
}

async function routerPlanCommand(context: vscode.ExtensionContext): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) { vscode.window.showWarningMessage('Copilot Credits: apri una cartella workspace per creare il profilo Router 60s Tech.'); return; }
  const root = folders[0].uri.fsPath;
  const preset = await vscode.window.showQuickPick(['Risparmio', 'Bilanciato', 'Qualità'], { title: 'Preset Piano di router 60s Tech' });
  if (!preset) return;
  await cfg().update('routerPreset', preset, vscode.ConfigurationTarget.Global);
  const contextPreset = await vscode.window.showQuickPick(['Risparmio', 'Bilanciato', 'Qualità'], { title: 'Preset ottimizzazione contesto chat (file rilevanti, limiti token, compaction)' });
  if (!contextPreset) return;
  await cfg().update('contextPreset', contextPreset, vscode.ConfigurationTarget.Global);
  const plan = routerPlanFor(context);
  const diff = previewRouterDiff(root, plan);
  const doc = await vscode.workspace.openTextDocument({ language: 'diff', content: diff });
  await vscode.window.showTextDocument(doc, { preview: true });
  const confirm = await vscode.window.showWarningMessage(
    `Applicare Piano di router 60s Tech (${preset}, contesto ${contextPreset})? Crea/aggiorna 4 agenti Router 60s Tech calibrati sul piano, istruzioni contesto ed esclusioni proposte .copilotignore (avviso: non controllo ufficiale GitHub), solo sezione gestita con marcatori, backup prima. Selezione profilo e cambio modello restano tuoi se Copilot non li automatizza.`,
    { modal: true }, 'Applica con backup');
  if (confirm !== 'Applica con backup') return;
  const result = applyRouterPlan(root, plan);
  await context.globalState.update(ROUTER_BACKUP_KEY, result.backupDir);
  creditsDb?.logRouterApplication(preset, result.backupDir, 'apply', null, providerMode() === 'ollama' || providerForMode(currentChat(context).current.provider) === 'ollama' ? 'ollama' : 'copilot');
  vscode.window.showInformationMessage(`Copilot Credits: Router 60s Tech applicato (${result.written.join(', ')}). Backup: ${result.backupDir}. In Copilot Chat seleziona agente «Router 60s Tech».`);
}

async function routerRestoreDefaultCommand(context: vscode.ExtensionContext): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) { vscode.window.showWarningMessage('Copilot Credits: apri una cartella workspace per ripristinare il Router 60s Tech predefinito.'); return; }
  const root = folders[0].uri.fsPath;
  const plan = buildDefaultRouterPlan(context.extensionPath, routerOptionsFor(context));
  const diff = previewRouterDiff(root, plan);
  const doc = await vscode.workspace.openTextDocument({ language: 'diff', content: diff });
  await vscode.window.showTextDocument(doc, { preview: true });
  const confirm = await vscode.window.showWarningMessage(
    `Ripristinare Router 60s Tech predefinito/originale di installazione (template v${plan.templateVersion})? Backup della versione corrente prima, ripristina solo le sezioni gestite, preserva modifiche utente fuori dai marcatori. Annullabile con rollback router.`,
    { modal: true }, 'Ripristina con backup');
  if (confirm !== 'Ripristina con backup') return;
  const result = applyRouterPlan(root, plan);
  await context.globalState.update(ROUTER_BACKUP_KEY, result.backupDir);
  creditsDb?.logRouterApplication(plan.preset, result.backupDir, 'restore-default', plan.templateVersion ?? null);
  vscode.window.showInformationMessage(`Copilot Credits: Router 60s Tech predefinito ripristinato (${result.written.join(', ')}). Backup versione corrente: ${result.backupDir}. Per annullare: «Copilot Credits: rollback piano router».`);
}

function routerABSummary(context: vscode.ExtensionContext): string | null {
  const rows = creditsDb?.routerOutcomeRows() ?? [];
  if (!rows.length) return 'nessun esito registrato; campione insufficiente, nessuna raccomandazione.';
  const categories = [...new Set(rows.map(r => r.category))];
  const lines: string[] = [];
  for (const category of categories) {
    const cells = aggregateRouterOutcomes(rows.filter(r => r.category === category)).cells;
    if (cells.length < 2) { lines.push(`${category}: una sola cella, A/B non possibile.`); continue; }
    const sorted = [...cells].sort((a,b)=>(a.costPerSuccessfulTask??Infinity)-(b.costPerSuccessfulTask??Infinity));
    const cmp = compareRouterAB(rows, { category, a:{provider:sorted[0].provider,plan:sorted[0].plan,tier:sorted[0].tier,model:sorted[0].model}, b:{provider:sorted[1].provider,plan:sorted[1].plan,tier:sorted[1].tier,model:sorted[1].model}, aLabel:`${sorted[0].tier}/${sorted[0].model}`, bLabel:`${sorted[1].tier}/${sorted[1].model}` });
    lines.push(formatRouterABComparison(cmp));
  }
  return lines.join(' ');
}
async function routerRecordOutcomeCommand(context: vscode.ExtensionContext): Promise<void> {
  if (!creditsDb) { vscode.window.showWarningMessage('Copilot Credits: database non disponibile, esito Router non registrato.'); return; }
  const plan = routerPlanFor(context);
  const category = await vscode.window.showQuickPick(plan.rules.map(r=>r.category), { title: 'Esito Router: categoria task' }); if (!category) return;
  const rule = plan.rules.find(r=>r.category===category)!;
  const tier = await vscode.window.showQuickPick(['lightweight','versatile','powerful','auto'], { title: 'Esito Router: livello usato', placeHolder: `consigliato ${rule.tier}` }); if (!tier) return;
  const model = await vscode.window.showInputBox({ title: 'Esito Router: modello usato', value: plan.autoOnly ? 'Auto' : rule.initialModels[0], prompt: 'Nome modello dichiarato; nessun prompt/codice viene salvato.' }); if (model === undefined) return;
  const successPick = await vscode.window.showQuickPick(['Riuscito','Fallito'], { title: 'Esito Router: successo dichiarato' }); if (!successPick) return;
  const attemptsText = await vscode.window.showInputBox({ title: 'Tentativi totali inclusi falliti ed escalation', value: '1', validateInput: v => /^[1-9]\d*$/.test(v.trim()) ? null : 'Intero >= 1' }); if (!attemptsText) return;
  const escalationText = await vscode.window.showInputBox({ title: 'Numero escalation di livello', value: '0', validateInput: v => /^\d+$/.test(v.trim()) && Number(v) < Number(attemptsText) ? null : 'Intero >=0 e minore dei tentativi' }); if (escalationText === undefined) return;
  const creditsText = await vscode.window.showInputBox({ title: 'Crediti totali task inclusi falliti/escalation (vuoto = ignoti)', value: '', validateInput: v => !v.trim() || Number.isFinite(Number(v.replace(',','.'))) && Number(v.replace(',','.'))>=0 ? null : 'Numero >=0 oppure vuoto' }); if (creditsText === undefined) return;
  const regressionPick = await vscode.window.showQuickPick(['Non dichiarato','Nessuna regressione','Regressione'], { title: 'Regressione dichiarata' }); if (!regressionPick) return;
  try {
    creditsDb.recordRouterOutcome({ provider: plan.provider, plan: plan.plan, category, tier, model, attempts: Number(attemptsText), success: successPick==='Riuscito', escalationCount: Number(escalationText), credits: creditsText.trim() ? Number(creditsText.replace(',','.')) : null, regression: regressionPick==='Non dichiarato' ? null : regressionPick==='Regressione', source: 'manual' });
  } catch (e) { vscode.window.showErrorMessage(`Copilot Credits: esito Router non valido: ${e instanceof Error ? e.message : String(e)}`); return; }
  vscode.window.showInformationMessage('Copilot Credits: esito Router registrato. Dashboard aggiornata con costo/task riuscito e campione.');
  openDashboard(context, 'dashboard');
}
async function routerABReportCommand(context: vscode.ExtensionContext): Promise<void> {
  const summary = routerABSummary(context) ?? 'Nessun dato A/B.';
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: `# Router 60s Tech — report A/B\n\n${summary}\n\nRegola: raccomandazione solo con almeno 10 task per cella, costo/task riuscito calcolabile, regressioni dichiarate e non superiori, success-rate entro tolleranza dichiarata. Crediti Copilot e Ollama non sono confrontati tra provider.\n` });
  await vscode.window.showTextDocument(doc, { preview: true });
}

async function routerRollbackCommand(context: vscode.ExtensionContext): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  const backupDir = context.globalState.get<string | null>(ROUTER_BACKUP_KEY, null);
  if (!folders?.length || !backupDir || !fs.existsSync(backupDir)) {
    vscode.window.showWarningMessage('Copilot Credits: nessun backup router noto per rollback.');
    return;
  }
  const confirm = await vscode.window.showWarningMessage(`Rollback Piano di router 60s Tech da backup ${backupDir}?`, { modal: true }, 'Rollback');
  if (confirm !== 'Rollback') return;
  const restored = rollbackRouterPlan(folders[0].uri.fsPath, backupDir);
  creditsDb?.logRouterApplication(cfg().get<string>('routerPreset', 'Bilanciato'), backupDir, 'rollback');
  vscode.window.showInformationMessage(`Copilot Credits: rollback router completato (${restored.join(', ')}).`);
}

async function importCsv(context: vscode.ExtensionContext): Promise<void> {
  const picked = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { CSV: ['csv'] }, title: 'Report usage GitHub (CSV)' });
  if (!picked?.length) return;
  const bytes = await vscode.workspace.fs.readFile(picked[0]);
  const csvText = Buffer.from(bytes).toString('utf8');
  const { rows, warnings } = parseUsageCsv(csvText, classifyOptions(context));
  if (!rows.length) {
    vscode.window.showErrorMessage(`Copilot Credits: ${warnings.join(' ')}`);
    return;
  }
  const breakdown = breakdownFromRows(rows, 'CSV report usage GitHub importato manualmente');
  await context.globalState.update(BREAKDOWN_KEY, breakdown);
  const backfilled = mergeDays(context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, []), backfillDays(rows));
  await context.globalState.update(HISTORY_DAYS_KEY, backfilled);
  const dbImport = creditsDb?.importBreakdown(rows, csvText);
  if (dbImport && !dbImport.imported) vscode.window.showInformationMessage('Copilot Credits: CSV gia importato in precedenza (dedup su hash file), nessuna duplicazione.');
  const live = liveCopilotBreakdown(context);
  if (live) await context.globalState.update(BREAKDOWN_KEY, live);
  vscode.window.showInformationMessage(`Copilot Credits: importate ${rows.length} righe CSV ufficiali, ${breakdown.total.toFixed(1)} crediti. Stime delta delle date coperte sostituite, nessun doppio conteggio.${warnings.length ? ' ' + warnings.join(' ') : ''}`);
  openDashboard(context, 'models');
}

async function setPlan(): Promise<void> {
  const configured = cfg().get<string>('plan', 'auto');
  const effective = effectiveCopilotPlan();
  const plans = [
    { label: `${configured === 'auto' ? '✓ ' : ''}Auto — rileva da account GitHub (consigliato)`, id: 'auto', description: `effettivo ora: Copilot ${planDisplayNameForStatus(effective.plan)} (${effective.sourceLabel})` },
    { label: `${configured === 'free' ? '✓ ' : ''}Free (manuale)`, id: 'free' },
    { label: `${configured === 'pro' ? '✓ ' : ''}Pro (manuale)`, id: 'pro' },
    { label: `${configured === 'proPlus' ? '✓ ' : ''}Pro+ (manuale)`, id: 'proPlus' },
    { label: `${configured === 'max' ? '✓ ' : ''}Max (manuale)`, id: 'max' },
    { label: `${configured === 'business' ? '✓ ' : ''}Business (manuale)`, id: 'business' },
    { label: `${configured === 'enterprise' ? '✓ ' : ''}Enterprise (manuale)`, id: 'enterprise' },
    { label: `${configured === 'legacyPro' ? '✓ ' : ''}Pro legacy (manuale)`, id: 'legacyPro' },
    { label: `${configured === 'legacyProPlus' ? '✓ ' : ''}Pro+ legacy (manuale)`, id: 'legacyProPlus' },
  ];
  const picked = await vscode.window.showQuickPick(plans, { title: 'Piano GitHub Copilot' });
  if (!picked) return;
  await cfg().update('plan', picked.id, vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(picked.id === 'auto'
    ? `Copilot Credits: piano Auto, rilevato Copilot ${effectiveCopilotPlanDisplay()} da account/quota.`
    : `Copilot Credits: piano manuale ${planDisplayNameForStatus(picked.id)} rispettato. L'entitlement dell'endpoint quota ha comunque precedenza sui limiti.`);
}


async function setStatusBarFormatCommand(context: vscode.ExtensionContext): Promise<void> {
  const choice = await vscode.window.showQuickPick([
    { label: `${statusBarFormat() === 'compatto' ? '✓ ' : ''}Compatto combinato — un item AI+completions, due cerchi indipendenti (consigliato)`, id: 'compatto' as StatusBarFormat },
    { label: `${statusBarFormat() === 'esteso' ? '✓ ' : ''}Esteso — item separati AI/completions`, id: 'esteso' as StatusBarFormat },
  ], { title: 'Formato status bar' });
  if (!choice) return;
  await cfg().update('statusBarFormat', choice.id, vscode.ConfigurationTarget.Global);
  updateStatusBar(context);
  vscode.window.showInformationMessage(`Copilot Credits: status bar ${choice.id}.`);
}

async function quickMenu(context: vscode.ExtensionContext): Promise<void> {
  const picked = await vscode.window.showQuickPick([
    { label: '$(graph) Dashboard dettaglio e storico', id: 'dash' },
    { label: '🔽 Seleziona provider chat corrente', id: 'currentProvider' },
    { label: '⌨ Seleziona provider autocompletamento', id: 'completionsProvider' },
    { label: '$(settings-gear) Impostazioni guidate', id: 'settings' },
    { label: '$(refresh) Aggiorna quota (refresh)', id: 'refresh' },
    { label: `📏 Formato status bar compatto/esteso (attuale ${statusBarFormat()})`, id: 'statusBarFormat' },
    { label: '$(robot) Modelli e task (finestra dedicata)', id: 'models' },
    { label: '$(keyboard) Autocompletamento (sezione dedicata)', id: 'completions' },
    { label: '🦙 Ollama dettaglio cloud/locale', id: 'ollama' },
    { label: '🔀 Provider monitorato Copilot/Ollama/Entrambi', id: 'provider' },
    { label: '$(key) API key Ollama SecretStorage', id: 'ollamaKey' },
    { label: '$(calendar) Calendario festività/ferie/permessi', id: 'calendar' },
    { label: '$(gear) Settings VS Code (estensione)', id: 'vssettings' },
    { label: '$(cloud-upload) Importa CSV usage / backfill storico', id: 'csv' },
    { label: '$(sync) Sincronizza dati ufficiali GitHub AI usage', id: 'officialSync' },
    { label: '$(key) PAT GitHub Plan read (SecretStorage)', id: 'githubPat' },
    { label: '$(tag) Imposta categoria sessione', id: 'sessionCategory' },
    { label: '$(edit) Correggi categoria task', id: 'correctCategory' },
    { label: '$(unlock) Sblocca guardrail', id: 'unlock' },
    { label: '$(split-horizontal) Piano router 60s Tech', id: 'router' },
    { label: '$(discard) Ripristina Router 60s Tech predefinito', id: 'routerRestoreDefault' },
    { label: '$(cloud-download) Esporta storico CSV', id: 'export' },
  ], { title: 'Copilot Credits' });
  if (!picked) return;
  if (picked.id === 'dash') openDashboard(context);
  else if (picked.id === 'models') openDashboard(context, 'models');
  else if (picked.id === 'completions') openDashboard(context, 'completions');
  else if (picked.id === 'ollama') openDashboard(context, 'ollama');
  else if (picked.id === 'provider') await setProviderCommand(context);
  else if (picked.id === 'currentProvider') await selectCurrentChatProviderCommand(context);
  else if (picked.id === 'statusBarFormat') await setStatusBarFormatCommand(context);
  else if (picked.id === 'completionsProvider') await selectCompletionsProviderCommand(context);
  else if (picked.id === 'ollamaKey') await setOllamaApiKeyCommand(context);
  else if (picked.id === 'settings') await guidedSettings(context);
  else if (picked.id === 'context') {
    const contextPreset = await vscode.window.showQuickPick(['Risparmio', 'Bilanciato', 'Qualità'], { title: 'Preset contesto chat: limiti file/righe/token, riassunto, compaction' });
    if (contextPreset) await cfg().update('contextPreset', contextPreset, vscode.ConfigurationTarget.Global);
    const exclusions = await vscode.window.showQuickPick(['Proponi esclusioni .copilotignore con diff (avviso non ufficiale)', 'Non proporre .copilotignore'], { title: 'Esclusioni file grandi/binari/generati' });
    if (exclusions) await cfg().update('contextExclusionsEnabled', exclusions.startsWith('Proponi'), vscode.ConfigurationTarget.Global);
    const apply = await vscode.window.showInformationMessage('Copilot Credits: preset contesto salvato. Applicarlo al Router 60s Tech con anteprima diff, conferma e backup?', 'Applica router');
    if (apply === 'Applica router') await routerPlanCommand(context);
  }
  else if (picked.id === 'routerRestoreDefault') await routerRestoreDefaultCommand(context);
  else if (picked.id === 'calendar') openCalendar(context);
  else if (picked.id === 'vssettings') await vscode.commands.executeCommand('workbench.action.openSettings', 'copilotCredits');
  else if (picked.id === 'refresh') await refresh(context, true);
  else if (picked.id === 'csv') await importCsv(context);
  else if (picked.id === 'officialSync') { await syncOfficialUsage(context, true, true); updateStatusBar(context); }
  else if (picked.id === 'githubPat') await setGitHubPatCommand(context);
  else if (picked.id === 'sessionCategory') await setSessionCategory(context);
  else if (picked.id === 'correctCategory') await correctCategory(context);
  else if (picked.id === 'unlock') await unlockGuardrailCommand(context);
  else if (picked.id === 'router') await routerPlanCommand(context);
  else if (picked.id === 'routerRestoreDefault') await routerRestoreDefaultCommand(context);
  else if (picked.id === 'export') await exportHistory(context);
}

async function guidedSettings(context: vscode.ExtensionContext): Promise<void> {
  const picked = await vscode.window.showQuickPick([
    { label: 'Provider Copilot/Ollama/Entrambi', id: 'provider' },
    { label: 'Piano Copilot', id: 'plan' },
    { label: 'Piano Ollama Pro/Max/Pay as you go/locale + API key', id: 'ollamaPlan' },
    { label: 'Provider/modello chat corrente (dropdown QuickPick)', id: 'currentProvider' },
    { label: `Formato status bar compatto combinato/esteso (attuale ${statusBarFormat()})`, id: 'statusBarFormat' },
    { label: 'Giorni lavorativi (lun-ven / lun-sab / tutti)', id: 'workdays' },
    { label: 'Calendario mese corrente: festività/ferie/permessi', id: 'calendar' },
    { label: 'Orario lavoro inizio/fine e pausa', id: 'schedule' },
    { label: `Timezone IANA ore/reset (attuale ${uiTimeZone()})`, id: 'timezone' },
    { label: `Lingua interfaccia Italiano/English (attuale ${uiLanguage()})`, id: 'language' },
    { label: 'Aggiungi festivita (YYYY-MM-DD)', id: 'holiday' },
    { label: 'Data inizio periodo/acquisto (periodo parziale)', id: 'periodStart' },
    { label: 'Soglie cerchio arancione/rosso % (default 85/95)', id: 'thresholds' },
    { label: 'Refresh automatico (minuti)', id: 'refresh' },
    { label: 'Config remota limiti piani on/off', id: 'remote' },
    { label: 'Ottimizzazione contesto chat: preset ed esclusioni', id: 'context' },
    { label: 'Ripristina Router 60s Tech predefinito', id: 'routerRestoreDefault' },
    { label: 'Apri Settings VS Code complete', id: 'all' },
  ], { title: 'Impostazioni guidate Copilot Credits' });
  if (!picked) return;
  if (picked.id === 'timezone') {
    const lang = uiLanguage();
    const choice = await vscode.window.showQuickPick([
      { label: t(lang, 'timezoneSystem', { tz: systemTimeZone() }), id: '' },
      ...COMMON_TIME_ZONES.map((tz) => ({ label: tz, id: tz })),
      { label: t(lang, 'timezoneCustom'), id: '__custom__' },
    ], { title: t(lang, 'chooseTimezone') });
    if (choice) {
      let value = choice.id;
      if (value === '__custom__') {
        const input = await vscode.window.showInputBox({ prompt: 'Timezone IANA, es. Europe/Rome', validateInput: (v) => isValidTimeZone(v.trim()) ? null : 'Timezone IANA non valido' });
        if (input === undefined) return;
        value = input.trim();
      }
      await cfg().update('timeZone', value, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`Copilot Credits: timezone ${timeZoneLabel(uiTimeZone())}. ${lang === 'en' ? 'Work hours and reset recalculated.' : 'Ore lavorative e reset ricalcolati.'}`);
    }
  }
  else if (picked.id === 'language') {
    const lang = uiLanguage();
    const choice = await vscode.window.showQuickPick([
      { label: t(lang, 'languageAuto'), id: 'auto' },
      { label: 'Italiano', id: 'it' },
      { label: 'English', id: 'en' },
    ], { title: t(lang, 'language') });
    if (choice) {
      await cfg().update('language', choice.id, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(choice.id === 'en' ? 'Copilot Credits: interface language English.' : 'Copilot Credits: lingua interfaccia Italiano.');
    }
  }
  else if (picked.id === 'schedule') {
    const askTime = async (prompt: string, key: string, allowEmpty = false) => {
      const value = await vscode.window.showInputBox({ prompt, value: cfg().get<string>(key, ''), validateInput: (v) => (allowEmpty && v.trim() === '') || /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? null : 'Formato HH:MM' });
      if (value !== undefined) await cfg().update(key, value.trim(), vscode.ConfigurationTarget.Global);
      return value;
    };
    await askTime('Inizio lavoro HH:MM (default dichiarato 09:00)', 'workStartTime');
    await askTime('Fine lavoro HH:MM, dopo inizio (default dichiarato 18:00)', 'workEndTime');
    await askTime('Inizio pausa HH:MM, vuoto = nessuna pausa', 'lunchStartTime', true);
    await askTime('Fine pausa HH:MM, vuoto = nessuna pausa', 'lunchEndTime', true);
    const schedule = resolveWorkSchedule(scheduleSettings());
    if (!schedule.valid) vscode.window.showWarningMessage('Copilot Credits: orario invalido, fine deve essere dopo inizio e pausa dentro orario. Usati default dichiarati finche non correggi.');
    else vscode.window.showInformationMessage(`Copilot Credits: orario ${schedule.label}; ore giornata derivata ${schedule.derivedHours}h${cfg().get<number>('workdayHours', 0) > 0 ? `, override dichiarato ${cfg().get<number>('workdayHours', 0)}h` : ''}.`);
  }
  else if (picked.id === 'routerRestoreDefault') await routerRestoreDefaultCommand(context);
  else if (picked.id === 'calendar') openCalendar(context);
  else if (picked.id === 'provider') await setProviderCommand(context);
  else if (picked.id === 'currentProvider') await selectCurrentChatProviderCommand(context);
  else if (picked.id === 'statusBarFormat') await setStatusBarFormatCommand(context);
  else if (picked.id === 'ollamaPlan') {
    const plan = await vscode.window.showQuickPick([
      { label: 'Pro — 20$/mese o 200$/anno, 60$ crediti/mese', id: 'pro' },
      { label: 'Max — 100$/mese, 300$ crediti/mese', id: 'max' },
      { label: 'Pay as you go — 0$, a token', id: 'payAsYouGo' },
      { label: 'Locale — illimitato', id: 'local' },
      { label: 'Legacy — limiti sessione/settimana', id: 'legacy' },
    ], { title: 'Piano Ollama' });
    if (plan) {
      if (plan.id === 'local') await rememberCloudPlan(context, configuredOllamaPlan());
      else await rememberCloudPlan(context, plan.id);
      await cfg().update('ollamaPlan', plan.id, vscode.ConfigurationTarget.Global);
    }
    if (plan && plan.id !== 'local') {
      const keyChoice = await vscode.window.showQuickPick(['Imposta API key Ollama in SecretStorage', 'Salta'], { title: 'API key Ollama' });
      if (keyChoice?.startsWith('Imposta')) await setOllamaApiKeyCommand(context);
    }
    await refresh(context, true);
  }
  else if (picked.id === 'plan') await setPlan();
  else if (picked.id === 'workdays') {
    const choice = await vscode.window.showQuickPick(['Lun-Ven', 'Lun-Sab', 'Tutti i giorni'], { title: 'Giorni lavorativi' });
    if (choice) await cfg().update('workdays', choice === 'Lun-Ven' ? [1,2,3,4,5] : choice === 'Lun-Sab' ? [1,2,3,4,5,6] : [1,2,3,4,5,6,7], vscode.ConfigurationTarget.Global);
  } else if (picked.id === 'holiday') {
    const value = await vscode.window.showInputBox({ prompt: 'Festivita YYYY-MM-DD', validateInput: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? null : 'Formato YYYY-MM-DD' });
    if (value) await cfg().update('holidays', [...cfg().get<string[]>('holidays', []), value], vscode.ConfigurationTarget.Global);
  } else if (picked.id === 'periodStart') {
    const value = await vscode.window.showInputBox({
      prompt: 'Data acquisto/inizio periodo YYYY-MM-DD (es. 2027-01-10, reset 1 feb): crediti divisi sulle sole giornate fino al reset. Vuoto = mese pieno.',
      value: cfg().get<string>('periodStartDate', ''),
      validateInput: (v) => v.trim() === '' || /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? null : 'Formato YYYY-MM-DD o vuoto',
    });
    if (value !== undefined) await cfg().update('periodStartDate', value.trim(), vscode.ConfigurationTarget.Global);
  } else if (picked.id === 'thresholds') {
    const value = await vscode.window.showInputBox({
      prompt: 'Soglie cerchio arancione,rosso in % (es. 85,95). Arancione sopra la prima, rosso sopra la seconda.',
      validateInput: (v) => {
        const parts = v.split(',').map((s) => Number(s.trim()));
        return parts.length === 2 && parts.every((n) => Number.isFinite(n) && n > 0) && parts[1] > parts[0]
          ? null
          : 'Inserisci due numeri con soglia rossa maggiore di quella arancione, es. 85,95.';
      },
    });
    const parts = (value ?? '').split(',').map((s) => Number(s.trim()));
    if (parts.length === 2 && parts.every((n) => Number.isFinite(n) && n > 0) && parts[1] > parts[0]) {
      await cfg().update('warnAtPercent', parts[0], vscode.ConfigurationTarget.Global);
      await cfg().update('alertAtPercent', parts[1], vscode.ConfigurationTarget.Global);
    } else if (value !== undefined) {
      vscode.window.showWarningMessage('Copilot Credits: soglie non salvate. La soglia rossa deve essere maggiore di quella arancione (default 85,95).');
    }
  } else if (picked.id === 'refresh') {
    const value = await vscode.window.showInputBox({ prompt: 'Minuti tra refresh automatici' });
    const n = Number(value);
    if (n >= 1) await cfg().update('refreshMinutes', n, vscode.ConfigurationTarget.Global);
  } else if (picked.id === 'remote') {
    const choice = await vscode.window.showQuickPick(['Attiva (plans.json dal repo)', 'Disattiva (offline/privacy)'], { title: 'Config remota limiti' });
    if (choice) await cfg().update('remotePlansEnabled', choice.startsWith('Attiva'), vscode.ConfigurationTarget.Global);
  } else if (picked.id === 'all') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'copilotCredits');
  }
  updateStatusBar(context);
}

async function setSessionCategory(context: vscode.ExtensionContext): Promise<void> {
  const categories = normalizeTaskCategories(cfg().get<string[]>('taskCategories', [...DEFAULT_TASK_CATEGORIES]));
  const picked = await vscode.window.showQuickPick(categories, { title: 'Categoria task sessione corrente (tag manuale prioritario)' });
  if (!picked) return;
  await context.globalState.update(SESSION_CATEGORY_KEY, picked);
  vscode.window.showInformationMessage(`Copilot Credits: sessione taggata ${picked}. Il tag manuale ha priorita' su CSV ed euristica nei prossimi import/classificazioni.`);
}

async function correctCategory(context: vscode.ExtensionContext): Promise<void> {
  const key = await vscode.window.showInputBox({
    prompt: 'Chiave da correggere: titolo sessione, task grezzo CSV (es. code review) o categoria attuale',
    placeHolder: 'code review',
  });
  if (!key) return;
  const categories = normalizeTaskCategories(cfg().get<string[]>('taskCategories', [...DEFAULT_TASK_CATEGORIES]));
  const picked = await vscode.window.showQuickPick(categories, { title: `Categoria corretta per «${key}»` });
  if (!picked) return;
  const manualTags = { ...cfg().get<Record<string, string>>('taskCategoryManualTags', {}), [key]: picked };
  await cfg().update('taskCategoryManualTags', manualTags, vscode.ConfigurationTarget.Global);
  creditsDb?.saveCategoryCorrection(key, picked);
  vscode.window.showInformationMessage(`Copilot Credits: «${key}» sara' classificato ${picked} (tag manuale prioritario). Reimporta il CSV per ricalcolare il breakdown gia' importato.`);
}

async function exportHistory(context: vscode.ExtensionContext): Promise<void> {
  const snaps = context.globalState.get<Snapshot[]>(SNAP_KEY, []);
  const days = mergeDays(aggregateDays(snaps,uiTimeZone()), context.globalState.get<DayUsage[]>(HISTORY_DAYS_KEY, []));
  const target = await vscode.window.showSaveDialog({ filters: { CSV: ['csv'] }, defaultUri: vscode.Uri.file('copilot-credits-storico.csv') });
  if (!target) return;
  await vscode.workspace.fs.writeFile(target, Buffer.from(historyToCsv(days), 'utf8'));
  vscode.window.showInformationMessage(`Copilot Credits: storico esportato (${days.length} giorni).`);
}

async function setProviderCommand(context: vscode.ExtensionContext): Promise<void> {
  const picked = await vscode.window.showQuickPick([
    { label: '$(copilot) Copilot', id: 'copilot' as ProviderMode, description: providerMode() === 'copilot' ? '✓ corrente' : '' },
    { label: '🦙 Ollama cloud/locale', id: 'ollama' as ProviderMode, description: providerMode() === 'ollama' ? '✓ corrente' : '' },
    { label: '🤖+🦙 Entrambi', id: 'both' as ProviderMode, description: providerMode() === 'both' ? '✓ corrente' : 'icone separate' },
  ], { title: 'Provider monitorato' });
  if (!picked) return;
  await cfg().update('provider', picked.id, vscode.ConfigurationTarget.Global);
  await refresh(context, true);
}


interface OfficialSyncState { at: string; status: string; message: string; }
let officialSyncRunning = false;

async function syncOfficialUsage(context: vscode.ExtensionContext, interactive = false, force = false): Promise<void> {
  if (officialSyncRunning) return;
  if (!force && !cfg().get<boolean>('officialSyncEnabled', true)) return;
  const hours = Math.max(1, cfg().get<number>('officialSyncHours', 6));
  const prev = context.globalState.get<OfficialSyncState | null>(OFFICIAL_SYNC_STATE_KEY, null);
  if (!force && prev && Date.now() - Date.parse(prev.at) < hours * 3600000) return;
  officialSyncRunning = true;
  try {
    // 1) sessione GitHub VS Code; 2) PAT SecretStorage se sessione 403/vuota.
    const sessionToken = await getToken();
    let result = sessionToken ? await fetchOfficialAiUsage({ token: sessionToken }) : null;
    if (!result || result.status === 'forbidden' || result.status === 'empty' || result.status === 'error') {
      const pat = await context.secrets.get(GITHUB_PAT_SECRET_KEY);
      if (pat) {
        const patResult = await fetchOfficialAiUsage({ token: pat });
        if (patResult.status === 'ok' || !result) result = patResult;
        else if (result.status !== 'ok') result = patResult;
      }
    }
    if (!result) {
      result = { status: 'error', rows: [], message: 'Nessuna sessione GitHub VS Code e nessun PAT SecretStorage. Fallback: stima delta + CSV manuale.' };
    }
    if (result.status === 'ok' && result.rows.length) {
      const month = todayKey().slice(0, 7);
      creditsDb?.replaceOfficialApiBreakdown(month, result.rows);
      const live = liveCopilotBreakdown(context);
      if (live) await context.globalState.update(BREAKDOWN_KEY, live);
    }
    await context.globalState.update(OFFICIAL_SYNC_STATE_KEY, { at: new Date().toISOString(), status: result.status, message: result.message } satisfies OfficialSyncState);
    if (interactive) {
      if (result.status === 'ok') vscode.window.showInformationMessage(`Copilot Credits: ${result.message}`);
      else vscode.window.showWarningMessage(`Copilot Credits: ${result.message} Comando guidato: «Copilot Credits: imposta PAT GitHub (Plan read, SecretStorage)».`);
    }
  } finally {
    officialSyncRunning = false;
  }
}

async function setGitHubPatCommand(context: vscode.ExtensionContext): Promise<void> {
  const choice = await vscode.window.showInformationMessage(
    'Crea un fine-grained PAT GitHub con permesso account «Plan» (read) soltanto, poi incollalo qui: salvato solo in VS Code SecretStorage, mai settings/log/SQLite/chat.',
    'Apri creazione PAT GitHub', 'Ho già il PAT');
  if (!choice) return;
  if (choice.startsWith('Apri')) {
    await vscode.env.openExternal(vscode.Uri.parse('https://github.com/settings/personal-access-tokens/new'));
  }
  const pat = await vscode.window.showInputBox({
    prompt: 'Fine-grained PAT GitHub con permesso account Plan (read). Salvato solo in SecretStorage VS Code.',
    password: true, ignoreFocusOut: true,
    validateInput: (v) => v.trim().length >= 20 ? null : 'PAT troppo corto',
  });
  if (!pat) return;
  await context.secrets.store(GITHUB_PAT_SECRET_KEY, pat.trim());
  vscode.window.showInformationMessage('Copilot Credits: PAT GitHub salvato in SecretStorage. Avvio sync ufficiale.');
  await syncOfficialUsage(context, true, true);
  updateStatusBar(context);
}

async function setOllamaApiKeyCommand(context: vscode.ExtensionContext): Promise<void> {
  const key = await vscode.window.showInputBox({
    prompt: 'API key Ollama: salvata solo in VS Code SecretStorage, mai settings/log/SQLite',
    password: true, ignoreFocusOut: true,
    validateInput: (v) => v.trim().length >= 8 ? null : 'API key troppo corta',
  });
  if (!key) return;
  await context.secrets.store(OLLAMA_SECRET_KEY, key.trim());
  vscode.window.showInformationMessage('Copilot Credits: API key Ollama salvata in SecretStorage VS Code.');
  await refreshOllama(context, true);
  updateStatusBar(context);
}

async function selectCurrentChatProviderCommand(context: vscode.ExtensionContext): Promise<void> {
  // VS Code status bar non ha dropdown nativo: QuickPick ancorato al comando.
  const tab = activeChatTab();
  const { current, note } = currentChat(context);
  const check = (provider: ChatProvider | 'auto') => {
    if (provider === 'auto') return current.source === 'chat-participant' || current.source === 'inferred-settings' || current.source === 'inferred-last-model' ? '✓ ' : '';
    return current.provider === provider ? '✓ ' : '';
  };
  type Item = vscode.QuickPickItem & { id: string; provider?: ChatProvider; model?: string };
  const items: Item[] = [
    { label: `${check('copilot')}🤖 Copilot`, id: 'copilot', provider: 'copilot', model: cfg().get<string>('routerEconomyModel', 'Copilot'), description: tab?.isChatLike ? `associa chat «${tab.label}»` : 'selezione manuale' },
    { label: `${check('ollama-cloud')}🦙☁ Ollama Pro/cloud`, id: 'ollama-cloud', provider: 'ollama-cloud', model: cfg().get<string>('ollamaRouterEconomyModel', 'glm-5.3-flash:cloud'), description: tab?.isChatLike ? `associa chat «${tab.label}»` : 'selezione manuale' },
    { label: `${check('ollama-local')}🦙💻 Ollama locale`, id: 'ollama-local', provider: 'ollama-local', model: lastOllama?.localModels[0] ?? 'modello locale', description: 'illimitato, statistiche dichiarate' },
    { label: `${check('auto')}🔄 Automatico chat corrente`, id: 'auto', description: 'pulisce manuale/participant/associazione stale di questa chat' },
    { label: '🧹 Reset associazioni provider', id: 'reset-associations', description: 'cancella tutte le associazioni chat/provider e memorie stale' },
    { label: '🔎 Scegli modello disponibile VS Code…', id: 'models', description: 'elenco selectChatModels, non prova selezione picker' },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    title: `Provider chat corrente — ${formatCurrentProvider(current)} (${note})`,
    placeHolder: 'Dropdown QuickPick: VS Code status bar non ha dropdown nativo',
  });
  if (!picked) return;
  if (picked.id === 'auto') {
    await resetCurrentChatProvider(context, tab, false);
    return;
  }
  if (picked.id === 'reset-associations') {
    await resetCurrentChatProvider(context, tab, true);
    return;
  }
  if (picked.id === 'models') {
    // Azione utente: selectChatModels elenca disponibili, non selezionato picker.
    const models = await vscode.lm.selectChatModels({});
    if (!models.length) { vscode.window.showWarningMessage('Copilot Credits: nessun modello disponibile da selectChatModels.'); return; }
    const modelPick = await vscode.window.showQuickPick(models.map((m) => ({
      label: `${mapModelToProvider({ vendor: m.vendor, family: m.family, id: m.id, name: m.name, localModels: lastOllama?.localModels ?? [] }) === current.provider && m.name === current.model ? '✓ ' : ''}${m.name}`,
      description: `${m.vendor} · ${m.family} · ${m.id}`,
      model: m,
    })), { title: 'Modello chat corrente dichiarato manualmente (elenco disponibili VS Code)' });
    if (!modelPick) return;
    const m = modelPick.model;
    const selected: CurrentChatModel = {
      provider: mapModelToProvider({ vendor: m.vendor, family: m.family, id: m.id, name: m.name, localModels: lastOllama?.localModels ?? [] }),
      model: m.name, vendor: m.vendor, family: m.family, source: 'manual', updatedAt: new Date().toISOString(),
    };
    await saveCurrentChatSelection(context, selected, tab);
    return;
  }
  if (picked.provider) {
    const selected: CurrentChatModel = { provider: picked.provider, model: picked.model ?? providerLabel(picked.provider), source: 'manual', updatedAt: new Date().toISOString() };
    await saveCurrentChatSelection(context, selected, tab);
  }
}

async function resetCurrentChatProvider(context: vscode.ExtensionContext, tab = activeChatTab(), allAssociations = false): Promise<void> {
  await context.globalState.update(CURRENT_CHAT_MANUAL_KEY, null);
  await context.globalState.update(CURRENT_CHAT_PARTICIPANT_KEY, null);
  await context.globalState.update(CURRENT_CHAT_LAST_KEY, null);
  await cfg().update('currentChatModelManual', '', vscode.ConfigurationTarget.Global);
  const map = allAssociations ? {} : removeSessionProvider(context.globalState.get<SessionProviderMap>(SESSION_PROVIDER_MAP_KEY, {}), tab?.isChatLike ? tab : null);
  await context.globalState.update(SESSION_PROVIDER_MAP_KEY, map);
  updateStatusBar(context);
  vscode.window.showInformationMessage(allAssociations ? 'Copilot Credits: associazioni provider azzerate.' : 'Copilot Credits: provider chat corrente rimesso in Automatico, memorie stale pulite.');
}

async function saveCurrentChatSelection(context: vscode.ExtensionContext, selected: CurrentChatModel, tab = activeChatTab()): Promise<void> {
  const scoped: CurrentChatModel = { ...selected, sessionKey: tab?.isChatLike ? tab.key : null };
  await context.globalState.update(CURRENT_CHAT_MANUAL_KEY, scoped);
  // Manuale esplicito supersede participant/ultimo usato stale di altre chat.
  await context.globalState.update(CURRENT_CHAT_PARTICIPANT_KEY, null);
  await context.globalState.update(CURRENT_CHAT_LAST_KEY, null);
  selected = scoped;
  if (tab?.isChatLike) {
    const map = associateSessionProvider(context.globalState.get<SessionProviderMap>(SESSION_PROVIDER_MAP_KEY, {}), tab, selected);
    await context.globalState.update(SESSION_PROVIDER_MAP_KEY, map);
  }
  if (selected.provider === 'ollama-cloud') {
    const restored = effectiveCloudPlan(context);
    await rememberCloudPlan(context, restored);
    await cfg().update('ollamaPlan', restored, vscode.ConfigurationTarget.Global);
  }
  if (selected.provider === 'ollama-local') {
    // Non sovrascrivere ollamaPlan: una chat locale non cancella il piano
    // cloud salvato (es. Pro). Il segmento AI usa il provider corrente.
    await rememberCloudPlan(context, configuredOllamaPlan());
  }
  updateStatusBar(context);
  vscode.window.showInformationMessage(`Copilot Credits: chat corrente ${formatCurrentProvider(selected)}${tab?.isChatLike ? ` associata a «${tab.label}»` : ''}.`);
}


async function selectCompletionsProviderCommand(context: vscode.ExtensionContext): Promise<void> {
  const current = completionsProvider(context);
  const scope = cfg().get<string>('completionsScope', 'global');
  type Item = vscode.QuickPickItem & { id: CompletionsProvider | 'scope-global' | 'scope-workspace' | 'detail' };
  const check = (provider: CompletionsProvider) => current === provider ? '✓ ' : '';
  const picked = await vscode.window.showQuickPick<Item>([
    { label: `${check('copilot')}⌨ Copilot ${effectiveCopilotPlanDisplay()}`, id: 'copilot', description: 'completions Copilot, separato da AI chat' },
    { label: `${check('ollama-cloud')}⌨ Ollama cloud ${ollamaPlanLabel(effectiveCloudPlan(context))}`, id: 'ollama-cloud', description: 'budget crediti Ollama, API non separa completions' },
    { label: `${check('ollama-local')}⌨ Ollama locale ∞`, id: 'ollama-local', description: 'illimitato, statistiche dichiarate' },
    { label: `${check('none')}⌨ Nessuno`, id: 'none' },
    { label: `${scope === 'global' ? '✓ ' : ''}🌐 Ambito globale`, id: 'scope-global' },
    { label: `${scope === 'workspace' ? '✓ ' : ''}🗂 Ambito workspace`, id: 'scope-workspace', description: 'scelta salvata per workspace corrente' },
    { label: '📊 Dettaglio autocompletamento', id: 'detail' },
  ], { title: `Provider autocompletamento — ${completionsProviderLabel(current)} (${scope})`, placeHolder: 'Dropdown QuickPick separato da AI chat; VS Code status bar non ha dropdown nativo' });
  if (!picked) return;
  if (picked.id === 'detail') { openDashboard(context, 'completions'); return; }
  if (picked.id === 'scope-global' || picked.id === 'scope-workspace') {
    await cfg().update('completionsScope', picked.id === 'scope-global' ? 'global' : 'workspace', vscode.ConfigurationTarget.Global);
    if (picked.id === 'scope-workspace') await context.workspaceState.update('copilotCredits.completionsProviderWorkspace', current);
    updateStatusBar(context);
    return;
  }
  const provider = picked.id as CompletionsProvider;
  if (scope === 'workspace') await context.workspaceState.update('copilotCredits.completionsProviderWorkspace', provider);
  else await cfg().update('completionsProvider', provider, vscode.ConfigurationTarget.Global);
  updateStatusBar(context);
  vscode.window.showInformationMessage(`Copilot Credits: autocompletamento ${completionsProviderLabel(provider)} (${scope}), separato da AI chat.`);
}



class BrandActionsProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem { return item; }
  getChildren(): vscode.TreeItem[] {
    const action = (label: string, command: string, icon: string, tooltip: string): vscode.TreeItem => {
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
      item.command = { command, title: label };
      item.iconPath = new vscode.ThemeIcon(icon);
      item.tooltip = tooltip;
      return item;
    };
    return [
      action('Dashboard', 'copilotCredits.openDashboard', 'dashboard', '60s Tech Credits: apri dashboard'),
      action('Impostazioni', 'copilotCredits.openSettings', 'settings-gear', '60s Tech Credits: impostazioni guidate'),
      action('Calendario', 'copilotCredits.openCalendar', 'calendar', '60s Tech Credits: calendario festività/ferie/permessi'),
      action('Aggiorna quota', 'copilotCredits.refresh', 'refresh', '60s Tech Credits: aggiorna quota'),
    ];
  }
}

export function activate(context: vscode.ExtensionContext): void {
  // Placeholder immediato, prima di DB/cache/refresh/calcoli: se qualcosa
  // fallisce dopo, l'utente vede comunque che l'estensione si e' attivata.
  statusBar = vscode.window.createStatusBarItem(STATUS_BAR_IDS.main, vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITIES.main);
  statusBar.name = STATUS_BAR_NAMES.main;
  statusBar.text = STATUS_BAR_PLACEHOLDER;
  setMainStatusTooltip('Copilot Credits: avvio in corso. Click: menu Dashboard, provider, impostazioni, refresh.');
  statusBar.command = 'copilotCredits.quickMenu';
  statusBar.show();
  completionsStatusBar = vscode.window.createStatusBarItem(STATUS_BAR_IDS.completions, vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITIES.completions);
  completionsStatusBar.name = STATUS_BAR_NAMES.completions;
  completionsStatusBar.command = 'copilotCredits.selectCompletionsProvider';
  ollamaStatusBar = vscode.window.createStatusBarItem(STATUS_BAR_IDS.ollama, vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITIES.ollama);
  ollamaStatusBar.name = STATUS_BAR_NAMES.ollama;
  ollamaStatusBar.command = 'copilotCredits.openOllama';
  currentProviderStatusBar = vscode.window.createStatusBarItem(STATUS_BAR_IDS.selector, vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITIES.selector);
  currentProviderStatusBar.name = STATUS_BAR_NAMES.selector;
  currentProviderStatusBar.command = 'copilotCredits.selectCurrentChatProvider';
  context.subscriptions.push(statusBar, completionsStatusBar, ollamaStatusBar, currentProviderStatusBar, vscode.window.registerTreeDataProvider('copilotCredits.actions', new BrandActionsProvider()));
  void rememberCloudPlan(context, configuredOllamaPlan());
  context.subscriptions.push(
    vscode.commands.registerCommand('copilotCredits.refresh', () => refresh(context, true)),
    vscode.commands.registerCommand('copilotCredits.openDashboard', () => openDashboard(context)),
    vscode.commands.registerCommand('copilotCredits.openOllama', () => openDashboard(context, 'ollama')),
    vscode.commands.registerCommand('copilotCredits.setProvider', () => setProviderCommand(context)),
    vscode.commands.registerCommand('copilotCredits.setOllamaApiKey', () => setOllamaApiKeyCommand(context)),
    vscode.commands.registerCommand('copilotCredits.clearOllamaApiKey', async () => { await context.secrets.delete(OLLAMA_SECRET_KEY); vscode.window.showInformationMessage('Copilot Credits: API key Ollama rimossa da SecretStorage.'); await refreshOllama(context, true); updateStatusBar(context); }),
    vscode.commands.registerCommand('copilotCredits.selectCurrentChatProvider', () => selectCurrentChatProviderCommand(context)),
    vscode.commands.registerCommand('copilotCredits.associateChatProvider', () => selectCurrentChatProviderCommand(context)),
    vscode.commands.registerCommand('copilotCredits.selectCompletionsProvider', () => selectCompletionsProviderCommand(context)),
    vscode.commands.registerCommand('copilotCredits.resetChatProviderAssociations', () => resetCurrentChatProvider(context, activeChatTab(), true)),
    vscode.commands.registerCommand('copilotCredits.openModels', () => openDashboard(context, 'models')),
    vscode.commands.registerCommand('copilotCredits.openCompletions', () => openDashboard(context, 'completions')),
    vscode.commands.registerCommand('copilotCredits.importCsv', () => importCsv(context)),
    vscode.commands.registerCommand('copilotCredits.syncOfficialUsage', async () => { await syncOfficialUsage(context, true, true); updateStatusBar(context); }),
    vscode.commands.registerCommand('copilotCredits.setGitHubPat', () => setGitHubPatCommand(context)),
    vscode.commands.registerCommand('copilotCredits.clearGitHubPat', async () => { await context.secrets.delete(GITHUB_PAT_SECRET_KEY); vscode.window.showInformationMessage('Copilot Credits: PAT GitHub rimosso da SecretStorage.'); }),
    vscode.commands.registerCommand('copilotCredits.setPlan', () => setPlan()),
    vscode.commands.registerCommand('copilotCredits.quickMenu', () => quickMenu(context)),
    vscode.commands.registerCommand('copilotCredits.openSettings', () => guidedSettings(context)),
    vscode.commands.registerCommand('copilotCredits.openCalendar', () => openCalendar(context)),
    vscode.commands.registerCommand('copilotCredits.exportHistory', () => exportHistory(context)),
    vscode.commands.registerCommand('copilotCredits.setSessionCategory', () => setSessionCategory(context)),
    vscode.commands.registerCommand('copilotCredits.correctCategory', () => correctCategory(context)),
    vscode.commands.registerCommand('copilotCredits.unlockGuardrail', () => unlockGuardrailCommand(context)),
    vscode.commands.registerCommand('copilotCredits.installRouterUserAgent', () => installRouterUserAgentCommand(context)),
    vscode.commands.registerCommand('copilotCredits.routerPlan', () => routerPlanCommand(context)),
    vscode.commands.registerCommand('copilotCredits.routerRollback', () => routerRollbackCommand(context)),
    vscode.commands.registerCommand('copilotCredits.routerRecordOutcome', () => routerRecordOutcomeCommand(context)),
    vscode.commands.registerCommand('copilotCredits.routerABReport', () => routerABReportCommand(context)),
    vscode.commands.registerCommand('copilotCredits.routerRestoreDefault', () => routerRestoreDefaultCommand(context)),
    vscode.commands.registerCommand('copilotCredits.openDataFolder', async () => {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(dbFilePath));
    }),
    vscode.commands.registerCommand('copilotCredits.clearHistory', async () => {
      const confirm = await vscode.window.showWarningMessage('Cancellare tutto lo storico locale Copilot Credits (SQLite e snapshot)?', { modal: true }, 'Cancella');
      if (confirm !== 'Cancella') return;
      creditsDb?.clearHistory();
      await context.globalState.update(SNAP_KEY, []);
      await context.globalState.update(HISTORY_DAYS_KEY, []);
      await context.globalState.update(OLLAMA_BREAKDOWN_KEY, null);
      vscode.window.showInformationMessage('Copilot Credits: storico cancellato.');
    }),
    vscode.commands.registerCommand('copilotCredits.exportJson', async () => {
      if (!creditsDb) { vscode.window.showWarningMessage('Copilot Credits: database non disponibile.'); return; }
      const target = await vscode.window.showSaveDialog({ filters: { JSON: ['json'] }, defaultUri: vscode.Uri.file('copilot-credits-storico.json') });
      if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(creditsDb.exportJson(), 'utf8'));
    }),
    vscode.window.onDidChangeActiveTextEditor(() => updateStatusBar(context)),
    vscode.window.tabGroups.onDidChangeTabs(() => updateStatusBar(context)),
    vscode.window.tabGroups.onDidChangeTabGroups(() => updateStatusBar(context)),
    vscode.chat.createChatParticipant('copilot-credits.router60stech', async (request, _chatContext, stream) => {
      const model = request.model;
      const selected: CurrentChatModel = {
        provider: mapModelToProvider({ vendor: model.vendor, family: model.family, id: model.id, name: model.name, localModels: lastOllama?.localModels ?? [] }),
        model: model.name, vendor: model.vendor, family: model.family, source: 'chat-participant', updatedAt: new Date().toISOString(),
      };
      const tab = activeChatTab();
      selected.sessionKey = tab?.isChatLike ? tab.key : null;
      await context.globalState.update(CURRENT_CHAT_PARTICIPANT_KEY, selected);
      await context.globalState.update(CURRENT_CHAT_LAST_KEY, null);
      if (tab?.isChatLike && selected.provider !== 'unknown') {
        await context.globalState.update(SESSION_PROVIDER_MAP_KEY, associateSessionProvider(context.globalState.get<SessionProviderMap>(SESSION_PROVIDER_MAP_KEY, {}), tab, selected));
      }
      updateStatusBar(context);
      stream.markdown(`**Router 60s Tech** — provider rilevato da questa richiesta: **${formatCurrentProvider(selected)}** (${model.vendor}/${model.family}).\n\nClassifica task Planning/Ricerche/Programmazione/Debug/Progettazione, tre livelli cloud calibrati sul piano, Free Auto-only, handoff confermato, contesto minimo, stop/conferma oltre 85/95/110%. Status bar aggiornata per questa chat quando identificabile; API VS Code non espone modello picker della chat generica.`);
      return {};
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('copilotCredits')) { scheduleTimer(context); updateStatusBar(context); }
    })
  );
  dbFilePath = path.join(context.globalStorageUri.fsPath, 'copilot-credits-monitor.sqlite');
  CreditsDb.open(dbFilePath).then((db) => {
    creditsDb = db;
    db.compact(new Date(), cfg().get<number>('keepDailyMonths', 0), cfg().get<number>('rawSnapshotDays', 7));
  }).catch(() => { creditsDb = null; });
  const cached = context.globalState.get<QuotaResult | null>(LAST_QUOTA_KEY, null);
  if (cached) lastQuota = { ...cached, stale: true };
  const cachedOllama = context.globalState.get<OllamaResult | null>(LAST_OLLAMA_KEY, null);
  if (cachedOllama) lastOllama = { ...cachedOllama, stale: true };
  updateStatusBar(context);
  remotePlans = context.globalState.get<PlansConfig | null>(REMOTE_PLANS_KEY, null);
  void refresh(context);
  void maybeFetchRemotePlans(context);
  scheduleTimer(context);
  void maybePromptRouterUserAgent(context);
}

function scheduleTimer(context: vscode.ExtensionContext): void {
  if (timer) clearInterval(timer);
  const minutes = Math.max(1, cfg().get<number>('refreshMinutes', 15));
  timer = setInterval(() => void refresh(context), minutes * 60000);
}

export function deactivate(): void {
  if (timer) clearInterval(timer);
}
