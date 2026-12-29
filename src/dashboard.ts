import { Pacing, usageIndicator, Indicator, formatExhaustion, formatPeriod, formatTrend, formatResetRemaining, isWorkday, dateKey } from './pacing';
import { UiLanguage, t, formatNumber, localeFor } from './i18n';
import { formatInTimeZone, toZonedPseudo } from './timezone';
import { Breakdown } from './csv';
import { QuotaSnapshot } from './quota';
import { computePacing } from './pacing';
import { DayUsage, MonthUsage, monthCalendar } from './history';
import { Insight } from './insights';
import { GuardrailEvaluation } from './guardrail';
import { Calibration } from './calibration';
import { RouterPlan } from './router';
import { dayTypeLabel, dayWeights, dayWorkHoursMap, DayMarks, DaySchedules, PermessoHours } from './calendar';
import { Snapshot } from './snapshots';
import { OllamaResult, ollamaPlanLabel } from './ollama';
import { CurrentChatModel, formatCurrentProvider, sourceLabel } from './currentProvider';

export type DashboardView = 'dashboard' | 'models' | 'completions' | 'ollama';

export interface DashboardData {
  view?: DashboardView;
  taskCategories?: string[];
  planLabel: string;
  entitlement: number;
  remaining: number;
  pacing: Pacing;
  resetDate: string | null;
  fetchedAt: string;
  stale: boolean;
  error: string | null;
  series: { day: string; used: number }[];
  breakdown: Breakdown | null;
  sampleData: boolean;
  completions?: QuotaSnapshot | null;
  chat?: QuotaSnapshot | null;
  workdays?: number[];
  holidays?: string[];
  periodStartDate?: string | null;
  periodStartSource?: 'setting' | 'first-snapshot';
  dayTypes?: Record<string, string>;
  permessoHours?: PermessoHours;
  workdayHours?: number;
  schedule?: { workStartTime?: string; workEndTime?: string; lunchStartTime?: string; lunchEndTime?: string };
  daySchedules?: DaySchedules;
  snapshots?: Snapshot[];
  movingAverageWorkHours?: number;
  historyDays?: DayUsage[];
  historyMonths?: MonthUsage[];
  insights?: Insight[];
  orangeAbovePercent?: number;
  redAbovePercent?: number;
  guardrail?: GuardrailEvaluation | null;
  calibration?: Calibration | null;
  routerPlan?: RouterPlan | null;
  routerOutcomes?: { category: string; tier: string; model: string; attempts: number; successes: number; escalations: number; credits: number; creditsPerSuccess: number | null; successRate: number | null; sampleSufficient: boolean }[];
  routerAB?: string | null;
  providerMode?: string;
  ollama?: OllamaResult | null;
  ollamaPlan?: string;
  ollamaPacing?: Pacing | null;
  ollamaEntitlementCents?: number;
  ollamaBreakdown?: Breakdown | null;
  ollamaGuardrail?: GuardrailEvaluation | null;
  ollamaHistoryDays?: DayUsage[];
  ollamaHistoryMonths?: MonthUsage[];
  currentChat?: CurrentChatModel | null;
  currentChatNote?: string;
  officialSyncStatus?: string | null;
  language?: UiLanguage;
  timeZone?: string;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function bar(percent: number, color: string): string {
  const w = Math.min(100, Math.max(0, percent));
  return `<div class="bar"><div class="fill" style="width:${w.toFixed(1)}%;background:${color}"></div></div>`;
}

function table(title: string, rows: { name: string; credits: number; percent: number }[]): string {
  if (!rows.length) return '';
  const body = rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${r.credits.toFixed(1)}</td><td class="num">${r.percent.toFixed(1)}%</td><td class="barcell">${bar(r.percent, '#4da3ff')}</td></tr>`).join('');
  return `<h2>${esc(title)}</h2><table><thead><tr><th>Nome</th><th class="num">Crediti</th><th class="num">%</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
}



const MODEL_COLORS = ['#4da3ff', '#d946ef', '#34d399', '#f59e0b', '#f87171', '#a78bfa', '#22d3ee', '#facc15'];
const CATEGORY_COLORS: Record<string, string> = {
  Programmazione: '#22d3ee',
  Debug: '#ef4444',
  Progettazione: '#d946ef',
  Planning: '#f59e0b',
  Ricerche: '#34d399',
  'Altro/Non classificato': '#64748b',
};
const SEGMENT_OPACITY = [1, 0.72, 0.5, 0.36, 0.26, 0.18];

type RectangleGroup = {
  name: string;
  credits: number;
  percent: number;
  requests: number;
  segments: { task: string; credits: number; percentOfModel: number; percentOfTotal: number; requests: number }[];
};

function rectangleRows(d: DashboardData, groups: RectangleGroup[], outerLabel: string, segmentLabel: string, colorFor: (name: string, index: number) => string): string {
  return groups.map((group, groupIndex) => {
    const baseColor = colorFor(group.name, groupIndex);
    const planPercent = d.entitlement > 0 ? (group.credits / d.entitlement) * 100 : 0;
    const segments = group.segments.map((seg, segmentIndex) => {
      const opacity = SEGMENT_OPACITY[Math.min(segmentIndex, SEGMENT_OPACITY.length - 1)];
      const label = `${group.name}, ${seg.task}: ${seg.credits.toFixed(1)} crediti, ${seg.percentOfModel.toFixed(1)}% di ${group.name}, ${seg.percentOfTotal.toFixed(1)}% del totale${seg.requests ? `, ${seg.requests} righe/richieste` : ''}`;
      const shortLabel = seg.percentOfModel >= 16 ? `${seg.task} ${seg.percentOfModel.toFixed(0)}%` : seg.percentOfModel >= 9 ? seg.task : '';
      return `<div class="model-segment" role="img" aria-label="${esc(label)}" title="${esc(label)}" style="width:${Math.max(0, Math.min(100, seg.percentOfModel)).toFixed(2)}%;background:${baseColor};opacity:${opacity}"><span>${esc(shortLabel)}</span></div>`;
    }).join('');
    const segmentText = group.segments.map((seg) => `${esc(seg.task)} ${seg.credits.toFixed(1)} crediti (${seg.percentOfModel.toFixed(1)}% di ${esc(group.name)}${seg.requests ? `, ${seg.requests} righe/richieste` : ''})`).join(' · ');
    return `<div class="model-rect-row">
      <div class="model-rect-head"><span class="dot" style="background:${baseColor}"></span><strong>${esc(group.name)}</strong><span class="muted">${group.credits.toFixed(1)} crediti · ${group.percent.toFixed(1)}% del totale · ${planPercent.toFixed(1)}% del piano${group.requests ? ` · ${group.requests} righe/richieste` : ''}</span></div>
      <div class="model-track-wrap"><div class="model-track" role="img" aria-label="${esc(`${outerLabel} ${group.name}: ${group.credits.toFixed(1)} crediti, ${group.percent.toFixed(1)}% del totale, ${planPercent.toFixed(1)}% del piano. Segmenti ${segmentLabel}: ${group.segments.map((seg) => `${seg.task} ${seg.percentOfModel.toFixed(1)}%`).join(', ')}`)}" style="width:${Math.max(group.credits > 0 ? 3 : 0, Math.min(100, planPercent)).toFixed(2)}%">${segments}</div></div>
      <div class="muted model-segment-text">${segmentText}</div>
    </div>`;
  }).join('');
}


function officialDataInstructions(d: DashboardData): string {
  return `<div class="warn"><strong>Dati ufficiali modelli:</strong> sync automatico prova endpoint GitHub AI usage con sessione VS Code; se permesso insufficiente usa comando <a href="command:copilotCredits.setGitHubPat">imposta PAT GitHub (Plan read)</a> (solo SecretStorage) poi <a href="command:copilotCredits.syncOfficialUsage">Sincronizza dati ufficiali</a>. ${d.officialSyncStatus ? esc(d.officialSyncStatus) + ' ' : ''}CSV manuale: GitHub <a href="https://github.com/settings/billing">Settings &gt; Billing</a> &gt; <strong>AI usage</strong> &gt; <strong>Get usage report</strong> &gt; periodo max 31 giorni &gt; <strong>Email me the report</strong>; link email valido 24h. Scarica CSV poi <a href="command:copilotCredits.importCsv"><strong>Importa CSV</strong></a> nel plugin. Se pagina AI usage assente per Free/piano non personale, dichiarato: resta stima delta automatica.</div>`;
}

function breakdownRectangles(d: DashboardData): string {
  const breakdown = d.breakdown;
  if (!breakdown) {
    return `<h2>Consumo per tipologia di task</h2><p class="muted">Nessun breakdown ancora: da ora il plugin attribuisce automaticamente in stima ogni delta crediti tra refresh a modello/task correnti noti (sconosciuto = Non classificato). Lavora e aggiorna quota per vederlo crescere qui, live a ogni refresh.</p>${officialDataInstructions(d)}`;
  }
  const fallbackGroups = (rows: { name: string; credits: number; percent: number }[], segmentName: string): RectangleGroup[] => rows.map((m) => ({
    name: m.name, credits: m.credits, percent: m.percent, requests: 0,
    segments: [{ task: segmentName, credits: m.credits, percentOfModel: 100, percentOfTotal: m.percent, requests: 0 }],
  }));
  const taskGroups = breakdown.byTaskModel?.length ? breakdown.byTaskModel : fallbackGroups(breakdown.byTask, 'modelli non separati (reimporta CSV)');
  const modelGroups = breakdown.byModelTask?.length ? breakdown.byModelTask : fallbackGroups(breakdown.byModel, 'task non separati (reimporta CSV)');
  for (const category of d.taskCategories ?? []) {
    if (!taskGroups.some((g) => g.name === category)) taskGroups.push({ name: category, credits: 0, percent: 0, requests: 0, segments: [] });
  }
  const modelNames = [...new Set(taskGroups.flatMap((g) => g.segments.map((seg) => seg.task)))];
  const categoryNames = [...new Set(modelGroups.flatMap((g) => g.segments.map((seg) => seg.task)))];
  const sourceLabels: Record<string, string> = { manual: 'tag manuale', csv: 'categoria CSV', heuristic: 'euristica titolo/comandi', unclassified: 'non classificato' };
  const classificationText = breakdown.classificationBySource?.length
    ? breakdown.classificationBySource.map((c) => `${sourceLabels[c.source] ?? c.source} ${c.percent.toFixed(1)}%`).join(' · ')
    : 'fonte classificazione non registrata (reimporta CSV)';
  const unclassified = breakdown.unclassifiedPercent ?? 0;
  const fallbackNote = breakdown.byTaskModel?.length && breakdown.byModelTask?.length ? '' : '<p class="muted">Breakdown salvato da una versione precedente senza matrice completa: reimporta il CSV per separare categorie e modelli.</p>';
  const sourceSummary = breakdown.sourceBreakdown?.length
    ? breakdown.sourceBreakdown.map((x) => `${esc(x.source)} ${x.credits.toFixed(1)} crediti (${x.percent.toFixed(1)}%)`).join(' · ')
    : esc(breakdown.source);
  const updated = breakdown.updatedAt ? ` · ultimo aggiornamento breakdown ${esc(breakdown.updatedAt)}` : '';
  return `<h2>Consumo per tipologia di task</h2>
  <p class="muted"><strong>Fonti:</strong> ${sourceSummary}${updated}. Stima delta = attribuzione automatica durante il lavoro, non ufficiale; CSV/API GitHub = ufficiale e sostituisce le stime delle date coperte senza doppio conteggio.</p>
  ${officialDataInstructions(d)}
  <p class="muted">Rettangolo = categoria task (Planning, Ricerche, Programmazione, Debug, Progettazione, Altro/Non classificato), lunghezza in scala sui crediti del piano (larghezza piena = 100% del piano), segmenti = modelli dentro quella categoria (somma 100% della categoria). Classificazione trasparente: tag manuale utente prima, poi categoria CSV, poi euristica dichiarata su titolo sessione/comandi/parole chiave configurabili, mai contenuto codice salvato. <strong>Non classificato: ${unclassified.toFixed(1)}%</strong> · fonti: ${esc(classificationText)}. Correggi con «Copilot Credits: correggi categoria task» o imposta il tag sessione.</p>
  <div class="legend"><strong>Modelli nei segmenti:</strong> ${modelNames.map((name) => `<span class="legend-item">${esc(name)}</span>`).join('')}</div>
  ${rectangleRows(d, taskGroups, 'Categoria', 'modelli', (name, index) => CATEGORY_COLORS[name] ?? MODEL_COLORS[index % MODEL_COLORS.length])}
  <details class="view-toggle"><summary>Vista alternativa: rettangoli per modello, segmentati per categoria task</summary>
  <div class="legend"><strong>Categorie nei segmenti:</strong> ${categoryNames.map((name) => `<span class="legend-item">${esc(name)}</span>`).join('')}</div>
  ${rectangleRows(d, modelGroups, 'Modello', 'categorie task', (_name, index) => MODEL_COLORS[index % MODEL_COLORS.length])}
  </details>${fallbackNote}`;
}

function indicatorColor(ind: Indicator): string { return ind.color === 'red' ? '#e5534b' : ind.color === 'orange' ? '#f0883e' : '#3fb950'; }
function indicatorExplanation(ind: Indicator, currentPercent: number, trendPercent: number): string {
  const metric = ind.determinedBy === 'trend' ? `trend fine mese ${trendPercent.toFixed(1)}%` : `percentuale attuale ${currentPercent.toFixed(1)}%`;
  const colorName = ind.color === 'red' ? 'rosso' : ind.color === 'orange' ? 'arancione' : 'verde';
  return `Cerchio ${colorName}: determinato da ${metric}, la metrica peggiore tra attuale ${currentPercent.toFixed(1)}% e trend ${trendPercent.toFixed(1)}%. Soglie: arancione sopra ${ind.orangeAbove}%, rosso sopra ${ind.redAbove}%.`;
}
function quotaSection(title: string, snap: QuotaSnapshot | null | undefined, workdays: number[], holidays: string[], note: string, orangeAbove = 85, redAbove = 95, unit = 'crediti', now = new Date(), resetDate: string | null = null, periodStartDate: string | null = null, periodStartSource: 'setting' | 'first-snapshot' = 'setting', extra: { dayTypes?: Record<string,string>; permessoHours?: PermessoHours; workdayHours?: number; schedule?: DashboardData['schedule']; daySchedules?: DaySchedules; holidaysRaw?: string[]; timeZone?: string; language?: UiLanguage } = {}): string {
  if (!snap) return `<h2>${esc(title)}</h2><p class="muted">Snapshot non presente nella risposta dell'endpoint quota: nessun dato da mostrare, nessuna percentuale inventata. ${esc(note)}</p>`;
  if (snap.unlimited || snap.entitlement <= 0) return `<h2>${esc(title)}</h2><p><strong>Illimitato</strong> secondo lo snapshot dell'endpoint quota. ${esc(note)}</p>`;
  const std = extra.workdayHours ?? 8;
  const dayHours = dayWorkHoursMap({ marks: (extra.dayTypes ?? {}) as DayMarks, permessoHours: extra.permessoHours, schedules: extra.daySchedules, standardHours: std, workdays, holidays: extra.holidaysRaw ?? holidays, from: new Date(now.getFullYear(), now.getMonth()-2, 1), to: new Date(now.getFullYear(), now.getMonth()+2, 0) });
  const todaySched = extra.daySchedules?.[dateKey(now)];
  const sched = todaySched ? { workStartTime: todaySched.start, workEndTime: todaySched.end, lunchStartTime: todaySched.lunchStart ?? '', lunchEndTime: todaySched.lunchEnd ?? '' } : extra.schedule;
  const p = computePacing({ entitlement: snap.entitlement, remaining: snap.remaining, now, workdays, holidays, dayWeights: dayWeights((extra.dayTypes ?? {}) as DayMarks, extra.permessoHours, std), dayHours, workdayHours: extra.workdayHours, ...sched, resetAt: resetDate, periodStartAt: periodStartDate, periodStartSource, timeZone: extra.timeZone, language: extra.language, daySchedules: extra.daySchedules });
  const ind = usageIndicator(p.monthPercent, p.projectedPercent, orangeAbove, redAbove);
  const color = indicatorColor(ind);
  return `<h2><span class="dot" style="background:${color}" title="${esc(indicatorExplanation(ind, p.monthPercent, p.projectedPercent))}"></span>${esc(title)}</h2><p class="muted">${esc(indicatorExplanation(ind, p.monthPercent, p.projectedPercent))}</p><div class="cards">
  <div class="card"><div class="lab">Mese</div><div class="big">${p.monthPercent.toFixed(1)}%</div>${bar(p.monthPercent, color)}<div class="muted">usati ${p.used.toFixed(0)} / ${snap.entitlement.toFixed(0)} · rimanenti ${snap.remaining.toFixed(0)}</div></div>
  <div class="card"><div class="lab">Ore lavorative periodo</div><div class="big">${p.periodWorkHours.toFixed(1)}h</div><div class="muted">trascorse ${p.elapsedWorkHours.toFixed(1)}h · rimaste ${(p.remainingWorkHoursToday+p.remainingWorkHoursAfterToday).toFixed(1)}h · orario ${esc(p.workScheduleLabel)} · vista secondaria ${p.periodWorkdays.toFixed(2)} giorni pesati</div></div>
  <div class="card"><div class="lab">Crediti/ora budget · media reale</div><div class="big">${p.creditsPerHourBudget.toFixed(2)} · ${p.creditsPerHourAverage.toFixed(2)}</div><div class="muted">${unit}/ora · oggi ${p.elapsedWorkHoursToday.toFixed(1)}/${p.todayWorkHours.toFixed(1)}h trascorse${p.outsideWorkSchedule ? " · fuori orario: trend fermo salvo consumo reale" : ""}</div></div>
  <div class="card"><div class="lab">Proiezione fine periodo</div><div class="big">${p.projectedPercent.toFixed(0)}%</div><div class="muted">${p.projectedMonthEnd.toFixed(0)} al ritmo attuale${formatExhaustion(p, unit) ? ` · <strong>${esc(formatExhaustion(p, unit) as string)}</strong>` : ''}</div></div>
  </div><p class="muted">${esc(formatPeriod(p))}. ${esc(formatTrend(p, unit))}.</p><p class="muted">${esc(note)}</p>`;
}


function guardrailSection(d: DashboardData): string {
  const g = d.guardrail;
  const c = d.calibration;
  const r = d.routerPlan;
  let html = '<h2>Guardrail crediti e auto-calibratura</h2>';
  html += '<p class="muted">Limite tecnico onesto: un\'estensione VS Code non puo\' intercettare/vietare richieste Copilot ne\' cambiare modello automaticamente. Soft-lock = avviso, stato bloccato e sblocco esplicito fino alla soglia successiva; mai chiusura VS Code/Copilot.</p>';
  if (g) html += `<div class="indicator"><span class="dot" style="background:${g.locked ? '#e5534b' : '#3fb950'}"></span><span>${esc(g.message)}</span></div>`;
  if (c) {
    html += `<p class="muted">${esc(c.note)} Residuo ${c.remainingCredits.toFixed(0)} crediti su ${c.workdaysRemaining} giorni lavorativi inclusi oggi: budget residuo ${c.dailyBudgetRemaining.toFixed(1)}/giorno. Proiezione senza cambio ${c.projectedWithoutChange.toFixed(0)}, con economico su Planning/Ricerche ${c.projectedWithEconomyForSimple.toFixed(0)} (stima).</p>`;
    if (c.suggestions.length) html += `<ul>${c.suggestions.map((x) => `<li><strong>${esc(x.category)}</strong>: costo medio ${x.avgCreditsPerRequest === null ? 'n/d' : x.avgCreditsPerRequest.toFixed(1) + ' crediti/riga'} (${x.requests} righe), tetto suggerito ${x.suggestedCapCredits} crediti/giorno. ${esc(x.advice)}</li>`).join('')}</ul>`;
  }
  if (r) {
    html += `<h2>Piano di router 60s Tech (${esc(r.preset)})</h2><p class="muted">Profilo selezionabile in VS Code: <strong>Router 60s Tech</strong>. ${esc(r.note)}${r.estimatedMonthCredits ? ` Stima mese da storico: ${r.estimatedMonthCredits} crediti.` : ''} Preset contesto chat: <strong>${esc(r.contextPreset ?? r.preset)}</strong> (file rilevanti solo, limiti righe/token per task, riassunto sessione/compaction, nuova chat a cambio task, contesto stabile prima del variabile, esclusioni file grandi/binari/generati proposte in .copilotignore con avviso non ufficiale). ${r.contextSavingText ? esc(r.contextSavingText) : ''} Applica/aggiorna con «Copilot Credits: piano router modelli» (anteprima diff, conferma, backup, rollback, sezione gestita con marcatori, mai scrittura senza conferma).</p><p><a class="navitem" href="command:copilotCredits.installRouterUserAgent">Installa Router 60s Tech nella selezione agenti</a> <a class="navitem" href="command:copilotCredits.routerPlan">Applica solo workspace</a> <a class="navitem" href="command:copilotCredits.routerRestoreDefault">Ripristina Router 60s Tech predefinito</a></p><p class="muted">Ripristino originale di installazione: anteprima diff, conferma, backup versione corrente, solo sezioni gestite, modifiche fuori marcatori preservate, annullabile con rollback.</p>`;
    html += `<p class="muted">Piano router: <strong>${esc(r.planLabel)}</strong>${r.autoOnly ? ' · Auto model selection only, nessun modello forzato' : ''}${r.legacy ? ' · premium requests legacy, non prezzi token' : ''}${r.catalogVersion ? ` · catalogo ${esc(r.catalogVersion)}` : ' · catalogo bundled'}${r.excludedModels.length ? ` · esclusi per piano/policy: ${esc(r.excludedModels.join(', '))}` : ''}. Comandi: <a class="navitem" href="command:copilotCredits.routerRecordOutcome">registra esito task</a> <a class="navitem" href="command:copilotCredits.routerABReport">report A/B costo/task riuscito</a></p>`;
    html += `<table><thead><tr><th>Task</th><th>Livello</th><th>Iniziale → fallback</th><th>Escalation confermata</th><th class="num">Tetto task</th><th class="num">% giorno</th></tr></thead><tbody>${r.rules.map((x) => `<tr><td>${esc(x.category)}</td><td>${esc(x.tier)}</td><td>${esc([...x.initialModels, ...x.fallbackModels].join(' → ') || 'Auto')}</td><td>${esc(x.escalationModels.join(' → ') || '—')}</td><td class="num">${x.taskBudgetCredits}</td><td class="num">${x.dayBudgetPercent}%</td></tr>`).join('')}</tbody></table>`;
    const outcomes = d.routerOutcomes ?? [];
    html += '<h3>Router: costo per task riuscito</h3>';
    if (!outcomes.length) html += '<p class="muted">Nessun esito Router registrato: usa «registra esito task». Sotto 10 task per cella campione insufficiente, nessuna raccomandazione automatica.</p>';
    else html += `<table><thead><tr><th>Categoria</th><th>Livello/modello</th><th class="num">Task</th><th class="num">Successi</th><th class="num">Escalation</th><th class="num">Crediti/task riuscito</th><th>Campione</th></tr></thead><tbody>${outcomes.map((x) => `<tr><td>${esc(x.category)}</td><td>${esc(x.tier)} · ${esc(x.model)}</td><td class="num">${x.attempts}</td><td class="num">${x.successes}${x.successRate === null ? '' : ` (${(x.successRate*100).toFixed(0)}%)`}</td><td class="num">${x.escalations}</td><td class="num">${x.creditsPerSuccess === null ? 'n/d' : x.creditsPerSuccess.toFixed(1)}</td><td>${x.sampleSufficient ? 'sufficiente' : 'insufficiente (<10)'}</td></tr>`).join('')}</tbody></table>`;
    if (d.routerAB) html += `<p class="muted">A/B: ${esc(d.routerAB)}</p>`;
  }
  return html;
}

function historySection(d: DashboardData): string {
  const days = d.historyDays ?? []; const months = d.historyMonths ?? [];
  const now = new Date();
  const cal = monthCalendar(days, now.getFullYear(), now.getMonth());
  const max = Math.max(1, ...cal.map((c) => c.credits ?? 0));
  const cells = cal.map((c) => `<div class="day" title="${esc(c.day)}: ${c.credits === null ? 'nessun dato' : c.credits.toFixed(0) + ' crediti'}" style="background:rgba(77,163,255,${c.credits === null ? 0.05 : (0.15 + 0.85 * (c.credits / max)).toFixed(2)})">${esc(c.day.slice(8))}<br><small>${c.credits === null ? '—' : c.credits.toFixed(0)}</small></div>`).join('');
  const monthRows = months.map((m, i) => {
    const prev = months[i - 1];
    const delta = prev && prev.credits > 0 ? ` (${(((m.credits - prev.credits) / prev.credits) * 100).toFixed(0)}% vs mese prec.)` : '';
    return `<tr><td>${esc(m.month)}</td><td class="num">${m.credits.toFixed(0)}</td><td class="num">${m.days}</td><td>${esc(delta)}</td></tr>`;
  }).join('');
  return `<h2>Storico uso</h2><p class="muted">Lo storico parte dall'installazione (snapshot locali, conservati 13 mesi), salvo backfill da import CSV report GitHub. Calendario mese corrente, crediti per giorno:</p><div class="cal">${cells}</div>${months.length ? `<table><thead><tr><th>Mese</th><th class="num">Crediti</th><th class="num">Giorni con dati</th><th>Confronto</th></tr></thead><tbody>${monthRows}</tbody></table>` : '<p class="muted">Nessun mese nello storico ancora.</p>'}`;
}
function insightsSection(d: DashboardData): string {
  const items = d.insights ?? [];
  if (!items.length) return '<h2>Insights: migliorare il consumo</h2><p class="muted">Dati insufficienti per Insights numerici: importa il CSV usage o accumula snapshot locali; nessun consiglio inventato.</p>';
  return `<h2>Insights: migliorare il consumo</h2><ul>${items.map((i) => `<li><strong>[${esc(i.kind)}]</strong> ${esc(i.text)}</li>`).join('')}</ul>`;
}


function viewNav(active: DashboardView): string {
  const item = (view: DashboardView, command: string, label: string) => `<a class="navitem${active === view ? ' active' : ''}" href="command:${command}">${label}</a>`;
  return `<nav class="viewnav" aria-label="Viste Copilot Credits">${item('dashboard', 'copilotCredits.openDashboard', 'Dashboard')}${item('models', 'copilotCredits.openModels', 'Modelli e task')}${item('completions', 'copilotCredits.openCompletions', 'Autocompletamento')}${item('ollama', 'copilotCredits.openOllama', 'Ollama')}${item('dashboard', 'copilotCredits.quickMenu', 'Menu / settings')}</nav>`;
}

function currentMonthDailyStats(d: DashboardData): string {
  const now = Number.isNaN(Date.parse(d.fetchedAt)) ? new Date() : new Date(d.fetchedAt);
  const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-`;
  const byDay = new Map((d.historyDays ?? []).filter((x) => x.day.startsWith(prefix)).map((x) => [x.day, x]));
  const days = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const workdays = d.workdays ?? [1,2,3,4,5]; const holidays = new Set(d.holidays ?? []);
  const weekday = ['dom','lun','mar','mer','gio','ven','sab'];
  const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const rows: string[] = [];
  for (let dayNum = 1; dayNum <= totalDays; dayNum++) {
    const date = new Date(now.getFullYear(), now.getMonth(), dayNum);
    const key = dateKey(date); const usage = byDay.get(key);
    const markLabels: Record<string,string> = { festivita:'festività', ferie:'ferie', permesso:'permesso', 'non-lavorativo':'non lavorativo', lavorativo:'lavorativo' };
    const rawType = d.dayTypes?.[key];
    const type = rawType ? dayTypeLabel(rawType as never, d.permessoHours?.[key], d.pacing.workdayHours) : holidays.has(key) ? 'festività/ferie' : isWorkday(date, workdays, holidays) ? 'lavorativo' : 'weekend/non lavorativo';
    const dayHoursMap = dayWorkHoursMap({ marks: (d.dayTypes ?? {}) as DayMarks, permessoHours: d.permessoHours, schedules: d.daySchedules, standardHours: d.pacing.workdayHours, workdays, holidays: d.holidays ?? [], from: date, to: date });
    const workHours = dayHoursMap[key] ?? (isWorkday(date, workdays, holidays) ? d.pacing.workdayHours : 0);
    const dayBudget = d.pacing.creditsPerHourBudget * workHours;
    const future = key > dateKey(now);
    const credits = usage ? usage.credits.toFixed(1) : '—';
    const source = usage
      ? usage.source === 'csv' ? 'CSV report' : usage.estimated ? `snapshot delta stimato${usage.gapDays && usage.gapDays > 1 ? ` (${usage.gapDays} giorni senza snapshot)` : ' (senza baseline)'}` : 'snapshot delta'
      : future ? 'futuro' : 'assente: nessuno snapshot';
    rows.push(`<tr><td>${esc(key)} ${weekday[date.getDay()]}</td><td>${esc(type)}${d.daySchedules?.[key] ? ` · orario ${esc(d.daySchedules[key].start)}-${esc(d.daySchedules[key].end)}` : ''}</td><td class="num">${workHours.toFixed(1)}h</td><td class="num">${credits}</td><td class="num">${usage && dayBudget > 0 ? (usage.credits / dayBudget * 100).toFixed(0) + '%' : 'n/d'}</td><td>${esc(source)}</td></tr>`);
  }
  const total = days.reduce((sum, x) => sum + x.credits, 0);
  const max = days.length ? days.reduce((best, x) => x.credits > best.credits ? x : best, days[0]) : null;
  const over = days.filter((x) => x.credits > d.pacing.dailyBudgetBase).length;
  return `<h2>Crediti consumati ogni giorno — mese corrente</h2>
  <p class="muted">Media trend corretta: <strong>${d.pacing.creditsPerHourAverage.toFixed(2)} crediti/ora lavorativa trascorsa</strong> (${d.pacing.elapsedWorkHours.toFixed(1)}h su ${d.pacing.periodWorkHours.toFixed(1)}h periodo, orario ${esc(d.pacing.workScheduleLabel)}); vista secondaria ${d.pacing.avgPerWorkdayElapsed.toFixed(1)} crediti/giorno pesato. ${esc(formatTrend(d.pacing))}. Storico giornaliero da delta snapshot locali: giorni senza snapshot dichiarati assenti; delta che copre un gap marcato stimato e attribuito al giorno di rilevazione, mai spalmato. CSV report = fonte esatta per giorno.</p>
  <div class="cards">
  <div class="card"><div class="lab">Totale giorni con dati</div><div class="big">${total.toFixed(0)}</div><div class="muted">crediti in ${days.length} giorni</div></div>
  <div class="card"><div class="lab">Crediti/ora media reale</div><div class="big">${d.pacing.creditsPerHourAverage.toFixed(2)}</div><div class="muted">trend = media/ora x ore periodo · budget ${d.pacing.creditsPerHourBudget.toFixed(2)}/ora</div></div>
  <div class="card"><div class="lab">Giorno più costoso</div><div class="big">${max ? max.credits.toFixed(0) : '—'}</div><div class="muted">${max ? esc(max.day) : 'nessun dato'}</div></div>
  <div class="card"><div class="lab">Giorni sopra budget base</div><div class="big">${over}/${days.length}</div><div class="muted">budget base ${d.pacing.dailyBudgetBase.toFixed(1)} crediti/giorno lavorativo</div></div></div>
  <details class="view-toggle" open><summary>Dettaglio giorno per giorno mese corrente (weekend e festività inclusi)</summary><table><thead><tr><th>Giorno</th><th>Tipo</th><th class="num">Ore lavorabili</th><th class="num">Crediti consumati</th><th class="num">% budget base</th><th>Fonte</th></tr></thead><tbody>${rows.join('')}</tbody></table></details>`;
}


function hourlySection(d: DashboardData): string {
  const snaps=[...(d.snapshots??[])].sort((a,b)=>a.at.localeCompare(b.at));
  if(snaps.length<2) return '<h2>Andamento orario crediti/ora</h2><p class="muted">Snapshot orari insufficienti: a ogni refresh viene registrato uno snapshot; il grafico crediti/ora lavorativa si costruisce con i refresh.</p>';
  const now=Number.isNaN(Date.parse(d.fetchedAt))?new Date():new Date(d.fetchedAt);
  const todayKey=dateKey(now);
  const points:{label:string;perHour:number}[]=[];
  for(let i=1;i<snaps.length;i++){
    const prev=snaps[i-1], cur=snaps[i]; const delta=Math.max(0,prev.remaining-cur.remaining);
    const hours=Math.max(0.05,(Date.parse(cur.at)-Date.parse(prev.at))/3600000);
    if(cur.at.slice(0,10)===todayKey || points.length<24) points.push({label:cur.at.slice(5,16).replace('T',' '),perHour:delta/hours});
  }
  const shown=points.slice(-24); const max=Math.max(1,...shown.map(x=>x.perHour));
  const windowHours=d.movingAverageWorkHours??8;
  const cutoff=now.getTime()-windowHours*3600000*1.5;
  let deltaSum=0; for(let i=1;i<snaps.length;i++){ if(Date.parse(snaps[i].at)>=cutoff) deltaSum+=Math.max(0,snaps[i-1].remaining-snaps[i].remaining); }
  const moving=deltaSum/windowHours;
  return `<h2>Andamento orario crediti/ora</h2><p class="muted">Snapshot a ogni refresh, orario configurato ${esc(d.pacing.workScheduleLabel)}. Trend aggiornato sulle ore lavorative effettivamente trascorse oggi (${d.pacing.elapsedWorkHoursToday.toFixed(1)}/${d.pacing.todayWorkHours.toFixed(1)}h), non giornata intera. Media mobile ultime ${windowHours} ore lavorative dichiarate: <strong>${moving.toFixed(2)} crediti/ora</strong> (stima da snapshot locali, finestra approssimata fuori orario). Fuori orario trend fermo salvo consumo reale registrato.</p><div class="chart">${shown.map(x=>`<div class="col" title="${esc(x.label)}: ${x.perHour.toFixed(2)} crediti/ora"><div class="colfill" style="height:${Math.max(2,x.perHour/max*100).toFixed(0)}%"></div><span>${esc(x.label.slice(-5))}</span></div>`).join('')}</div>`;
}

function ollamaSection(d: DashboardData): string {
  const o = d.ollama;
  const plan = ollamaPlanLabel(d.ollamaPlan ?? 'pro');
  let html = `<h2>🦙 Ollama ${esc(plan)} — cloud e locale</h2>`;
  html += '<p class="muted">API ufficiali Ollama: <code>/api/balance</code> per crediti inclusi/acquistati e periodo reset, <code>/api/usage?range=30d&amp;group_by=model</code> per richieste, token e costo per modello. API key solo in VS Code SecretStorage, mai settings/log/SQLite. Pro 20 $/mese o 200 $/anno con 60 $ crediti uso/mese; Max 100 $/mese con 300 $; Pay as you go 0 $ a token; reset crediti inclusi il giorno di inizio abbonamento secondo periodo balance API, anche annuale. Locale illimitato.</p>';
  if (!o) return html + '<p class="muted">Ollama non ancora letto: imposta API key con «Copilot Credits: imposta API key Ollama» oppure piano locale, poi aggiorna.</p>';
  if (o.error) html += `<div class="warn">Ollama cloud: ${esc(o.error)}</div>`;
  const b = o.balance;
  const p = d.ollamaPacing;
  if (b?.kind === 'legacy') {
    html += `<div class="cards"><div class="card"><div class="lab">Sessione legacy</div><div class="big">${b.sessionRemainingPercent === null ? 'n/d' : (100-b.sessionRemainingPercent).toFixed(0)+'%'}</div><div class="muted">usato · reset ${esc(b.sessionResetsAt ?? 'n/d')}</div></div><div class="card"><div class="lab">Settimana legacy</div><div class="big">${b.weeklyRemainingPercent === null ? 'n/d' : (100-b.weeklyRemainingPercent).toFixed(0)+'%'}</div><div class="muted">usato · reset ${esc(b.weeklyResetsAt ?? 'n/d')}</div></div><div class="card"><div class="lab">Crediti acquistati</div><div class="big">$${b.purchasedBalanceUsd.toFixed(2)}</div><div class="muted">solo non scaduti</div></div></div>`;
  } else if (p && b) {
    const ind = usageIndicator(p.monthPercent, p.projectedPercent, d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95);
    const color = indicatorColor(ind);
    html += `<div class="indicator"><span class="dot" style="background:${color}"></span><span>${esc(indicatorExplanation(ind, p.monthPercent, p.projectedPercent))}</span></div>
    <div class="cards">
    <div class="card"><div class="lab">Periodo Ollama</div><div class="big">${p.monthPercent.toFixed(1)}%</div>${bar(p.monthPercent,color)}<div class="muted">usati $${(p.used/100).toFixed(2)} / $${((d.ollamaEntitlementCents??0)/100).toFixed(2)} · inclusi rimasti $${(b.includedBalanceUsd ?? 0).toFixed(2)} · acquistati $${b.purchasedBalanceUsd.toFixed(2)}</div></div>
    <div class="card"><div class="lab">Oggi vs budget giorno</div><div class="big">${p.todayPercentOfBase === null ? '—' : p.todayPercentOfBase.toFixed(0)+'%'}</div><div class="muted">budget oggi $${(p.dailyBudgetToday/100).toFixed(2)} su ${p.todayWorkHours.toFixed(1)}h, calendario/permessi inclusi</div></div>
    <div class="card"><div class="lab">Trend fine periodo</div><div class="big">${p.projectedPercent.toFixed(0)}%</div><div class="muted">$${(p.projectedMonthEnd/100).toFixed(2)} · ${esc(formatTrend(p,'centesimi $'))}${formatExhaustion(p,'crediti Ollama') ? `<br><strong>${esc(formatExhaustion(p,'crediti Ollama') as string)}</strong>` : ''}</div></div>
    <div class="card"><div class="lab">$/ora budget · media</div><div class="big">${(p.creditsPerHourBudget/100).toFixed(3)} · ${(p.creditsPerHourAverage/100).toFixed(3)}</div><div class="muted">ore periodo ${p.periodWorkHours.toFixed(1)}h, trascorse ${p.elapsedWorkHours.toFixed(1)}h, orario ${esc(p.workScheduleLabel)}</div></div>
    </div><p class="muted">${esc(formatPeriod(p))}. Reset/scadenza periodo: ${esc(b.periodUntil ?? 'n/d')} UTC, inizio periodo ${esc(b.periodFrom ?? 'n/d')} UTC. Data 📈 solo trend oltre 100% e prima del reset.</p>`;
  } else if (b) {
    html += `<p>Crediti acquistati rimasti: <strong>$${b.purchasedBalanceUsd.toFixed(2)}</strong>. Nessun allowance incluso leggibile: Pay as you go senza budget personale mostra spesa, nessuna percentuale inventata. Imposta <code>ollamaBudgetUsd</code> per pacing/guardrail.</p>`;
  }
  if (o.usage) {
    const u=o.usage;
    html += `<h2>Usage Ollama ultimi 30 giorni</h2><p class="muted">Richieste ${u.totals.requestCount} · costo ${u.totals.usageUsd === null ? 'n/d legacy' : '$'+u.totals.usageUsd.toFixed(4)} · token input ${u.totals.inputTokens ?? 'n/d'} · cache ${u.totals.cachedInputTokens ?? 'n/d'} · output ${u.totals.outputTokens ?? 'n/d'}. Nuovo usage puo apparire con ritardo secondo docs Ollama.</p>`;
    if (u.totals.groups.length) html += `<table><thead><tr><th>Modello</th><th class="num">Richieste</th><th class="num">Costo $</th><th class="num">Token in/cache/out</th></tr></thead><tbody>${u.totals.groups.map(g=>`<tr><td>${esc(g.model)}</td><td class="num">${g.requestCount}</td><td class="num">${g.usageUsd === null ? 'n/d' : g.usageUsd.toFixed(4)}</td><td class="num">${g.inputTokens ?? 'n/d'} / ${g.cachedInputTokens ?? 'n/d'} / ${g.outputTokens ?? 'n/d'}</td></tr>`).join('')}</tbody></table>`;
    const days=u.buckets.filter(x=>x.usageUsd!==null);
    if(days.length) html += `<details class="view-toggle"><summary>Consumo Ollama giorno per giorno (bucket UTC API)</summary><table><thead><tr><th>Giorno UTC</th><th class="num">Richieste</th><th class="num">Costo $</th></tr></thead><tbody>${days.map(x=>`<tr><td>${esc(x.from.slice(0,10))}${x.partial?' parziale':''}</td><td class="num">${x.requestCount}</td><td class="num">${(x.usageUsd??0).toFixed(4)}</td></tr>`).join('')}</tbody></table></details>`;
  }
  if (d.ollamaBreakdown) {
    const saved=d.breakdown; const savedEnt=d.entitlement;
    // Riusa rettangoli task/modelli con unita centesimi $ e scala allowance Ollama.
    const clone={...d,breakdown:d.ollamaBreakdown,entitlement:d.ollamaEntitlementCents ?? savedEnt};
    html += breakdownRectangles(clone).replaceAll('crediti','centesimi $');
    html += `<p class="muted">Task Ollama: API usage non fornisce categoria task, quindi Altro/Non classificato salvo tag sessione manuale dichiarato. Modelli da group_by=model ufficiale.</p>`;
  }
  if (d.ollamaGuardrail) html += `<p class="muted">Guardrail Ollama separato: ${esc(d.ollamaGuardrail.message)} Soft-lock dichiarato, non blocca tecnicamente Ollama/Copilot.</p>`;
  if ((d.ollamaHistoryMonths??[]).length) html += `<h2>Storico Ollama separato</h2><table><thead><tr><th>Mese</th><th class="num">Centesimi $</th><th class="num">Giorni</th></tr></thead><tbody>${(d.ollamaHistoryMonths??[]).map(m=>`<tr><td>${esc(m.month)}</td><td class="num">${m.credits.toFixed(0)}</td><td class="num">${m.days}</td></tr>`).join('')}</tbody></table>`;
  html += `<h2>Ollama locale illimitato</h2><p class="muted">${o.localModels.length ? `Modelli locali rilevati da /api/tags: ${o.localModels.map(esc).join(', ')}.` : 'Nessun modello locale rilevato o server locale non raggiungibile.'} ${o.localError ? esc(o.localError) : ''} Locale: nessuna quota, statistiche solo dichiarate da usage/import/tag sessione, nessun costo cloud inventato.</p>`;
  return html;
}


function completionsDedicated(d: DashboardData): string {
  const now = Number.isNaN(Date.parse(d.fetchedAt)) ? new Date() : new Date(d.fetchedAt);
  return `<p class="muted">Finestra dedicata all'autocompletamento: nel piano Free questa è la sezione aperta dal click sull'icona ⌨ in status bar, separata dall'icona 🤖 modelli/chat. Colori 85/95 indipendenti.</p>
  ${quotaSection('Autocompletamento (completions / next edit suggestions)', d.completions, d.workdays ?? [1,2,3,4,5], d.holidays ?? [], 'Nei piani pagati completions e next edit suggestions sono illimitate e fuori dal meter AI Credits; nel Free sono note 2.000 completions/mese. Se lo snapshot dice illimitato o è assente, non viene calcolata nessuna percentuale.', d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95, 'completions', now, d.resetDate, d.periodStartDate ?? null, d.periodStartSource ?? 'setting', { dayTypes: d.dayTypes, permessoHours: d.permessoHours, workdayHours: d.workdayHours, schedule: d.schedule, daySchedules: d.daySchedules, holidaysRaw: d.holidays, timeZone: d.timeZone ?? d.pacing.timeZone, language: d.language ?? d.pacing.language })}
  ${quotaSection('Chat / modelli (snapshot quota separato)', d.chat, d.workdays ?? [1,2,3,4,5], d.holidays ?? [], 'Contatore modelli/chat separato dalle completions: aprilo in dettaglio dalla vista Modelli e task.', d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95, 'crediti modelli', now, d.resetDate, d.periodStartDate ?? null, d.periodStartSource ?? 'setting', { dayTypes: d.dayTypes, permessoHours: d.permessoHours, workdayHours: d.workdayHours, schedule: d.schedule, daySchedules: d.daySchedules, holidaysRaw: d.holidays, timeZone: d.timeZone ?? d.pacing.timeZone, language: d.language ?? d.pacing.language })}`;
}

const EN_REPLACEMENTS: [string, string][] = [
  ['Modelli e task','Models and tasks'],['Autocompletamento','Autocomplete'],['crediti e locale','credits and local'],
  ['Aggiornato','Updated'],['dati non freschi: ultimo valore noto','stale data: last known value'],['DATI DI ESEMPIO','SAMPLE DATA'],
  ['Budget giorno ricalcolato','Recalculated daily budget'],['crediti/giorno pesato per arrivare al reset','weighted credits/day to reach reset'],
  ['ore lavorative rimanenti fino al reset','work hours remaining until reset'],['Consumo giornaliero (snapshot locali)','Daily usage (local snapshots)'],
  ['Consumo per tipologia di task','Usage by task type'],['Storico uso','Usage history'],['Insights: migliorare il consumo','Insights: improve usage'],
  ['Crediti consumati ogni giorno — mese corrente','Credits used each day — current month'],['Andamento orario crediti/ora','Hourly credits/hour trend'],
  ['Guardrail crediti e auto-calibratura','Credit guardrail and auto-calibration'],['Piano di router 60s Tech','Router 60s Tech plan'],
  ['Per modello','By model'],['Per categoria task','By task category'],['Nome','Name'],['Crediti','Credits'],
  ['Proiezione fine periodo','Period-end projection'],['Illimitato','Unlimited'],['locale illimitato','local unlimited'],
  ['ore lavorative','work hours'],['crediti/ora','credits/hour'],['giorno lavorativo','workday'],['giorni lavorativi','workdays'],
  ['festività','holiday'],['ferie','vacation'],['permesso','leave'],['lavorativo','workday'],['weekend/non lavorativo','weekend/non-workday'],
  ['Completions e next edit suggestions sono fuori dal meter nei piani pagati.','Completions and next edit suggestions are outside the meter on paid plans.'],
  ['Endpoint quota interno non documentato: puo','Undocumented internal quota endpoint: may'],
];
export function localizeHtml(html: string, lang: UiLanguage): string {
  if (lang !== 'en') return html;
  let out = html.replace('<html lang="it">', '<html lang="en">');
  for (const [it, en] of EN_REPLACEMENTS) out = out.split(it).join(en);
  return out;
}
export function renderDashboard(d: DashboardData): string {
  const p = d.pacing;
  const now = Number.isNaN(Date.parse(d.fetchedAt)) ? new Date() : new Date(d.fetchedAt);
  const ind = usageIndicator(p.monthPercent, p.projectedPercent, d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95);
  const monthColor = indicatorColor(ind);
  const todayPct = p.todayPercentOfBase;
  const todayColor = todayPct === null ? '#8b949e' : todayPct >= 150 ? '#e5534b' : todayPct >= 100 ? '#d29922' : '#3fb950';
  const maxDay = Math.max(1, ...d.series.map((s) => s.used));
  const chart = d.series.length
    ? `<div class="chart">${d.series.map((s) => `<div class="col" title="${esc(s.day)}: ${s.used.toFixed(1)} crediti"><div class="colfill" style="height:${Math.max(2, (s.used / maxDay) * 100).toFixed(0)}%"></div><span>${esc(s.day.slice(8))}</span></div>`).join('')}</div>`
    : '<p class="muted">Nessuno snapshot locale ancora: la serie giornaliera si costruisce con i refresh.</p>';

  const html = `<!DOCTYPE html><html lang="${(d.language ?? p.language) === 'en' ? 'en' : 'it'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<style>
body{font-family:var(--vscode-font-family,system-ui,sans-serif);color:var(--vscode-foreground,#e6edf3);background:var(--vscode-editor-background,#0d1117);padding:20px;max-width:880px;margin:0 auto}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}
.muted{opacity:.75;font-size:13px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0}
.card{border:1px solid var(--vscode-panel-border,#30363d);border-radius:10px;padding:14px}
.card .big{font-size:26px;font-weight:700}.card .lab{font-size:12px;opacity:.75;text-transform:uppercase;letter-spacing:.04em}
.bar{height:12px;background:rgba(128,128,128,.25);border-radius:6px;overflow:hidden;margin:8px 0}
.fill{height:100%;border-radius:6px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:6px 8px;border-bottom:1px solid rgba(128,128,128,.2);text-align:left}
.num{text-align:right}.barcell{width:34%}
.chart{display:flex;align-items:flex-end;gap:4px;height:120px;border-bottom:1px solid rgba(128,128,128,.3);padding-top:8px}
.col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}
.colfill{width:70%;background:#4da3ff;border-radius:3px 3px 0 0;min-height:2px}
.col span{font-size:10px;opacity:.7;margin-top:4px}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:10px 0}.day{border-radius:6px;padding:6px 2px;text-align:center;font-size:12px}.day small{opacity:.85}ul{font-size:13.5px;line-height:1.55;padding-left:18px}
.dot{display:inline-block;width:14px;height:14px;border-radius:50%;margin-right:8px;vertical-align:-1px;box-shadow:0 0 0 2px rgba(128,128,128,.25)}
.indicator{display:flex;align-items:center;gap:10px;border:1px solid var(--vscode-panel-border,#30363d);border-radius:10px;padding:12px 14px;margin:14px 0;font-size:13.5px}.indicator .dot{width:20px;height:20px;flex:0 0 auto;margin:0}
.legend{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12.5px;margin:10px 0}.legend-item{border:1px solid rgba(128,128,128,.35);border-radius:999px;padding:3px 9px}
.model-rect-row{margin:16px 0}.model-rect-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:7px}.model-rect-head .dot{margin:0}
.model-track-wrap{background:rgba(128,128,128,.14);border-radius:9px}.view-toggle{margin:18px 0;border:1px solid rgba(128,128,128,.3);border-radius:10px;padding:12px 14px}.view-toggle summary{cursor:pointer;font-weight:700}.model-track{display:flex;height:38px;min-width:120px;background:rgba(128,128,128,.18);border:1px solid rgba(128,128,128,.35);border-radius:9px;overflow:hidden}
.model-segment{height:100%;min-width:2px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:11.5px;font-weight:650;text-shadow:0 1px 2px rgba(0,0,0,.55);border-right:2px solid rgba(13,17,23,.65);box-sizing:border-box;overflow:hidden;white-space:nowrap}
.model-segment:last-child{border-right:0}.model-segment span{padding:0 5px;overflow:hidden;text-overflow:ellipsis}
.model-segment-text{margin-top:6px;line-height:1.45}
.viewnav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}.navitem{color:var(--vscode-textLink-foreground,#4da3ff);border:1px solid rgba(128,128,128,.35);border-radius:999px;padding:6px 12px;text-decoration:none;font-size:13px}.navitem.active{font-weight:700;border-color:currentColor;background:rgba(77,163,255,.14)}
.warn{border:1px solid #f0883e;border-radius:8px;padding:10px 12px;font-size:13px;margin:12px 0}
</style></head><body>
<h1>${d.view === 'models' ? 'Modelli e task' : d.view === 'completions' ? 'Autocompletamento' : d.view === 'ollama' ? 'Ollama — crediti e locale' : 'Copilot / Ollama — crediti'} ${esc(d.planLabel)}</h1>
<p class="muted">${esc(formatResetRemaining(p))}</p>
<p class="muted">Aggiornato ${esc(Number.isNaN(Date.parse(d.fetchedAt)) ? d.fetchedAt : formatInTimeZone(new Date(d.fetchedAt), p.timeZone, localeFor(p.language)))}${d.stale ? ' (dati non freschi: ultimo valore noto)' : ''}${d.resetDate ? ` · reset ${esc(d.resetDate)}` : ''}${d.sampleData ? ' · <strong>DATI DI ESEMPIO</strong>' : ''}</p>
${viewNav(d.view ?? 'dashboard')}
${d.currentChat ? `<div class="indicator"><span>${esc(formatCurrentProvider(d.currentChat))}</span><span class="muted">${esc(d.currentChatNote ?? sourceLabel(d.currentChat.source))}. Click indicatore provider in status bar: QuickPick/dropdown ancorato comando (VS Code status bar non ha dropdown nativo).</span></div>` : ''}
${d.error ? `<div class="warn">${esc(d.error)}</div>` : ''}
${d.view === 'completions' ? completionsDedicated(d) : d.view === 'ollama' ? ollamaSection(d) : `
<div class="indicator"><span class="dot" style="background:${monthColor}"></span><span>${esc(indicatorExplanation(ind, p.monthPercent, p.projectedPercent))}</span></div>
<div class="warn">${esc(formatPeriod(p))}. Ore lavorative periodo ${p.periodWorkHours.toFixed(1)}h, trascorse ${p.elapsedWorkHours.toFixed(1)}h, rimaste ${(p.remainingWorkHoursToday+p.remainingWorkHoursAfterToday).toFixed(1)}h. Orario configurato ${esc(p.workScheduleLabel)} (default dichiarati modificabili). Crediti/ora budget ${p.creditsPerHourBudget.toFixed(2)} = ${d.entitlement.toFixed(0)} / ${p.periodWorkHours.toFixed(1)}h; vista secondaria ${p.periodWorkdays.toFixed(2)} giorni pesati.</div>
<div class="cards">
<div class="card"><div class="lab">Mese</div><div class="big">${p.monthPercent.toFixed(1)}%</div>${bar(p.monthPercent, monthColor)}<div class="muted">${p.used.toFixed(0)} / ${d.entitlement.toFixed(0)} crediti · rimanenti ${d.remaining.toFixed(0)}</div></div>
<div class="card"><div class="lab">Oggi vs budget giorno</div><div class="big">${todayPct === null ? '—' : todayPct.toFixed(0) + '%'}</div>${bar(todayPct ?? 0, todayColor)}<div class="muted">budget oggi ${p.dailyBudgetToday.toFixed(1)} crediti su ${p.todayWorkHours.toFixed(1)}h lavorabili, trascorse ${p.elapsedWorkHoursToday.toFixed(1)}h${p.outsideWorkSchedule ? ' · fuori orario: trend fermo salvo consumo reale registrato' : ''}</div></div>
<div class="card"><div class="lab">Proiezione fine periodo</div><div class="big">${p.projectedPercent.toFixed(0)}%</div><div class="muted">${p.projectedMonthEnd.toFixed(0)} crediti · ${esc(formatTrend(p))}${formatExhaustion(p) ? `<br><strong>${esc(formatExhaustion(p) as string)}</strong>` : ''}</div></div>
<div class="card"><div class="lab">Crediti/ora media reale</div><div class="big">${p.creditsPerHourAverage.toFixed(2)}</div><div class="muted">budget ${p.creditsPerHourBudget.toFixed(2)}/ora · ore trascorse ${p.elapsedWorkHours.toFixed(1)}/${p.periodWorkHours.toFixed(1)}h · vista secondaria ${p.avgPerWorkdayElapsed.toFixed(1)}/giorno pesato</div></div>
<div class="card"><div class="lab">Budget giorno ricalcolato</div><div class="big">${p.dailyBudgetRecalculated.toFixed(1)}</div><div class="muted">crediti/giorno pesato per arrivare al reset (${formatNumber(p.language, p.remainingWorkHoursUntilReset, 1)} ore lavorative rimanenti fino al reset, timezone ${esc(p.timeZoneLabel)})${formatExhaustion(p) ? ` · ${esc(formatExhaustion(p) as string)}` : ''}</div></div>
</div>
<h2>Consumo giornaliero (snapshot locali)</h2>${chart}${hourlySection(d)}
${breakdownRectangles(d)}
${d.breakdown ? `<p class="muted">Breakdown da: ${esc(d.breakdown.source)} · ${d.breakdown.rows} righe · totale ${d.breakdown.total.toFixed(1)} crediti. Stime delta dichiarate; ufficiali solo CSV/API GitHub.</p>${table('Per modello', d.breakdown.byModel)}${table('Per categoria task', d.breakdown.byTask)}` : ''}
${currentMonthDailyStats(d)}
${d.ollama ? ollamaSection(d) : ''}
${guardrailSection(d)}
${historySection(d)}
${insightsSection(d)}
${d.view === 'models' ? '' : `${quotaSection('Autocompletamento (completions / next edit suggestions)', d.completions, d.workdays ?? [1,2,3,4,5], d.holidays ?? [], 'Nei piani pagati completions e next edit suggestions sono illimitate e fuori dal meter AI Credits; nel Free sono note 2.000 completions/mese. Se lo snapshot dice illimitato, non viene calcolata nessuna percentuale.', d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95, 'completions', now, d.resetDate, d.periodStartDate ?? null, d.periodStartSource ?? 'setting', { dayTypes: d.dayTypes, permessoHours: d.permessoHours, workdayHours: d.workdayHours, schedule: d.schedule, daySchedules: d.daySchedules, holidaysRaw: d.holidays, timeZone: d.timeZone ?? d.pacing.timeZone, language: d.language ?? d.pacing.language })}
${quotaSection('Chat (snapshot quota)', d.chat, d.workdays ?? [1,2,3,4,5], d.holidays ?? [], 'Snapshot chat dell endpoint quota, se presente: puo essere illimitato o assente a seconda del piano.', d.orangeAbovePercent ?? 85, d.redAbovePercent ?? 95, 'crediti modelli', now, d.resetDate, d.periodStartDate ?? null, d.periodStartSource ?? 'setting', { dayTypes: d.dayTypes, permessoHours: d.permessoHours, workdayHours: d.workdayHours, schedule: d.schedule, daySchedules: d.daySchedules, holidaysRaw: d.holidays, timeZone: d.timeZone ?? d.pacing.timeZone, language: d.language ?? d.pacing.language })}`}
`}
<p class="muted">Completions e next edit suggestions sono fuori dal meter nei piani pagati. 1 credito AI = 0,01 $. Endpoint quota interno non documentato: puo' cambiare senza preavviso.</p>
</body></html>`;
  return localizeHtml(html, d.language ?? p.language);
}
