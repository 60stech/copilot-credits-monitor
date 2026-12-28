const test = require('node:test');
const assert = require('node:assert');
const { computePacing, workdaysOfMonth, formatPeriod } = require('../out/pacing');
const { parseUsageCsv, breakdownFromRows } = require('../out/csv');
const { parseQuotaResponse } = require('../out/quota');
const { usedOnDay } = require('../out/snapshots');

// Dicembre 2026: 1/12 martedi', giorni lavorativi lun-ven = 23.
test('giorni lavorativi dicembre 2026 lun-ven', () => {
  assert.equal(workdaysOfMonth(2026, 11, [1,2,3,4,5], new Set()).length, 23);
});

test('budget giorno base Pro 1500/23', () => {
  const p = computePacing({ entitlement: 1500, remaining: 1500, now: new Date(2026, 11, 1) });
  assert.ok(Math.abs(p.dailyBudgetBase - 1500 / 23) < 0.001);
  assert.equal(p.monthPercent, 0);
  assert.equal(p.isWorkdayToday, true);
});

test('meta mese: percentuale, proiezione, ricalcolato', () => {
  // 16/12/2026 mercoledi', giorni lavorativi trascorsi: 1-4,7-11,14-16 = 12
  const p = computePacing({ entitlement: 1500, remaining: 750, now: new Date(2026, 11, 16, 18), usedToday: 65.2 });
  assert.equal(p.workdaysElapsed, 12);
  assert.equal(p.monthPercent, 50);
  assert.ok(Math.abs(p.projectedMonthEnd - (750 / 12) * 23) < 0.001);
  assert.ok(Math.abs(p.todayPercentOfBase - 100) < 1);
  // rimanenti 750 su 11 giorni rimasti incluso oggi (23-12+1=12? dopo oggi 11, +oggi=12)
  assert.ok(Math.abs(p.dailyBudgetRecalculated - 750 / 11) < 0.001);
});

test('weekend: oggi non lavorativo, budget ricalcolato sui giorni dopo', () => {
  // 26/12/2026 sabato
  const p = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026, 11, 26) });
  assert.equal(p.isWorkdayToday, false);
  assert.equal(p.workdaysRemainingAfterToday, 4); // 28,29,30,31
  assert.ok(Math.abs(p.dailyBudgetRecalculated - 75) < 0.001);
});

test('festivita configurate escluse', () => {
  const p = computePacing({ entitlement: 1500, remaining: 1500, now: new Date(2026, 11, 25), holidays: ['2026-12-25', '2026-12-24'] });
  assert.equal(p.workdaysInMonth, 21);
  assert.equal(p.isWorkdayToday, false);
});

test('primo giorno weekend: proiezione non esplode', () => {
  // 1/8/2026 sabato
  const p = computePacing({ entitlement: 1500, remaining: 1400, now: new Date(2026, 7, 1) });
  assert.equal(p.workdaysElapsed, 0);
  assert.equal(p.projectedMonthEnd, 100);
});

test('ultimo giorno e overage', () => {
  const p = computePacing({ entitlement: 1500, remaining: -50, now: new Date(2026, 11, 31) });
  assert.equal(p.overage, true);
  assert.ok(p.monthPercent > 100);
  assert.equal(p.exhaustionState, 'exhausted');
  assert.equal(p.estimatedExhaustionDate, null);
});

test('esaurimento stimato prima di fine mese', () => {
  // meta mese, usati 1200/1500, ritmo 100/giorno lavorativo, rimanenti 300
  // trend 153% > 100: oggi 16 + 17 + 18, fine giornata del 18
  const p = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026, 11, 16, 18) });
  assert.ok(p.projectedPercent > 100);
  assert.equal(p.exhaustionState, 'estimated');
  assert.equal(p.estimatedExhaustionDate, '2026-12-21');
  assert.equal(p.estimatedExhaustionAt.getHours(), 18);
  assert.equal(p.estimatedExhaustionAt.getMinutes(), 0);
});

test('data probabile esaurimento: solo trend oltre 100, festività e weekend', () => {
  const { formatExhaustion, formatExhaustionShort } = require('../out/pacing');
  // trend <= 100: nessuna data anche con pochi crediti rimasti in assoluto
  const ok = computePacing({ entitlement: 1500, remaining: 750, now: new Date(2026, 11, 16, 18) });
  assert.ok(ok.projectedPercent <= 100);
  assert.equal(ok.exhaustionState, 'none');
  assert.equal(formatExhaustion(ok), null);
  assert.equal(formatExhaustionShort(ok), null);
  // trend esattamente 100: nessuna data
  const exact = computePacing({ entitlement: 2300, remaining: 1100, now: new Date(2026, 11, 16, 18) });
  assert.equal(exact.projectedPercent, 100);
  assert.equal(exact.exhaustionState, 'none');
  // festività 17-18 escluse: 16, 21, 22
  const hol = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026, 11, 16, 18), holidays: ['2026-12-17', '2026-12-18'] });
  assert.equal(hol.estimatedExhaustionDate, '2026-12-23');
  // sabato 19: consumo riparte lunedi 21
  const sat = computePacing({ entitlement: 1500, remaining: 100, now: new Date(2026, 11, 19, 10, 0) });
  assert.equal(sat.estimatedExhaustionDate, '2026-12-21');
  assert.match(formatExhaustion(sat), /📈 previsione esaurimento crediti: lun 21\/12\/2026 ore 18:00 \(UTC \(UTC\+00:00\), ora locale, stima/);
  assert.equal(formatExhaustionShort(sat), '21/12');
  // già esaurito: stato dedicato, nessuna data futura inventata
  const done = computePacing({ entitlement: 1500, remaining: 0, now: new Date(2026, 11, 16, 18) });
  assert.equal(done.exhaustionState, 'exhausted');
  assert.equal(formatExhaustion(done), 'crediti già esauriti');
  assert.equal(formatExhaustionShort(done), 'esauriti');
  // ultimo giorno, trend <= 100: nessuna data oltre il reset
  const beyond = computePacing({ entitlement: 1500, remaining: 50, now: new Date(2026, 11, 31, 23, 0) });
  assert.equal(beyond.exhaustionState, 'none');
  assert.equal(formatExhaustion(beyond), null);
  // Free completions: stesso calcolo, unità completions
  const free = computePacing({ entitlement: 2000, remaining: 400, now: new Date(2026, 11, 16, 18) });
  assert.ok(free.projectedPercent > 100);
  assert.equal(free.estimatedExhaustionDate, '2026-12-21');
  assert.match(formatExhaustion(free, 'completions'), /esaurimento completions: lun 21\/12\/2026/);
});

test('trend esaurimento solo se data stimata prima di reset/scadenza piano', () => {
  const { formatExhaustion, formatExhaustionShort } = require('../out/pacing');
  const base = { entitlement: 1500, remaining: 300, now: new Date(2026, 11, 16, 18) };
  // Senza reset dichiarato: cutoff fine mese, stima 18/12 23:59 mostrata.
  const before = computePacing({ ...base, resetAt: new Date(2026, 11, 22) });
  assert.ok(before.projectedPercent > 100);
  assert.equal(before.exhaustionState, 'estimated');
  assert.equal(before.showExhaustionTrend, true);
  assert.equal(formatExhaustionShort(before), '21/12');
  // Data stimata uguale al reset: non mostrare trend/data di esaurimento.
  const equal = computePacing({ ...base, resetAt: new Date(2026, 11, 21, 18, 0) });
  assert.ok(equal.projectedPercent > 100);
  assert.equal(equal.exhaustionState, 'none');
  assert.equal(equal.showExhaustionTrend, false);
  assert.equal(equal.estimatedExhaustionAt, null);
  assert.equal(formatExhaustion(equal), null);
  assert.equal(formatExhaustionShort(equal), null);
  // Reset prima della data stimata: trend normale resta, allarme/data no.
  const afterReset = computePacing({ ...base, resetAt: new Date(2026, 11, 17, 12) });
  assert.ok(afterReset.projectedPercent > 100);
  assert.equal(afterReset.exhaustionState, 'none');
  assert.equal(afterReset.showExhaustionTrend, false);
  assert.equal(formatExhaustion(afterReset), null);
  // Reset ISO data-only interpretato UTC e usato come cutoff.
  const iso = computePacing({ ...base, resetAt: '2026-12-17' });
  assert.equal(iso.exhaustionState, 'none');
});

test('CSV usage: parsing tollerante e breakdown', () => {
  const csv = 'date,model,feature,ai credits\n2026-12-01,Claude Sonnet,chat,120.5\n2026-12-01,GPT-5,agent,80\n2026-12-02,Claude Sonnet,agent,49.5\n';
  const { rows, warnings } = parseUsageCsv(csv);
  assert.equal(rows.length, 3);
  assert.equal(warnings.length, 0);
  const b = breakdownFromRows(rows, 'test');
  assert.equal(b.total, 250);
  assert.equal(b.byModel[0].name, 'Claude Sonnet');
  assert.ok(Math.abs(b.byModel[0].percent - 68) < 0.001);
  assert.equal(b.byTask[0].name, 'Programmazione'); // agent/chat classificati euristica dichiarata
});

test('CSV senza colonna crediti: warning, zero righe', () => {
  const { rows, warnings } = parseUsageCsv('date,model\n2026-12-01,X\n');
  assert.equal(rows.length, 0);
  assert.ok(warnings.length >= 1);
});

test('quota response parsing', () => {
  const q = parseQuotaResponse({ quota_reset_date: '2027-01-01', quota_snapshots: { premium_interactions: { entitlement: 1500, remaining: 900, percent_remaining: 60 }, completions: { unlimited: true, entitlement: 0, remaining: 0, percent_remaining: 100 } } });
  assert.equal(q.premium.remaining, 900);
  assert.equal(q.completions.unlimited, true);
  assert.equal(q.quotaResetDate, '2027-01-01');
});

test('quota AI Credits: premium has_quota false, bucket vivo chat usato 4%', () => {
  const q = parseQuotaResponse({ quota_reset_date: '2027-01-01', quota_snapshots: {
    premium_interactions: { has_quota: false, entitlement: 0, remaining: 0, quota_remaining: 0, percent_remaining: 0 },
    chat: { has_quota: true, entitlement: 1500, quota_remaining: 1440, percent_remaining: 96, credits_used: 0 },
    completions: { unlimited: true, entitlement: 0, remaining: 0, percent_remaining: 100 },
  } });
  assert.equal(q.premium.sourceBucket, 'chat');
  assert.equal(q.premium.entitlement, 1500);
  assert.equal(q.premium.remaining, 1440);
  assert.equal((q.premium.entitlement - q.premium.remaining) / q.premium.entitlement * 100, 4);
  assert.equal(q.completions.unlimited, true);
});

test('quota: remaining assente usa quota_remaining/percent, mai exhausted inventato', () => {
  const q = parseQuotaResponse({ quota_snapshots: { premium_interactions: { entitlement: 1500, percent_remaining: 96 } } });
  assert.equal(q.premium.remaining, 1440);
});

test('quota Free: access_type_sku vince su copilot_plan individual ambiguo', () => {
  const q = parseQuotaResponse({
    access_type_sku: 'free_limited_copilot', copilot_plan: 'individual', quota_reset_date: '2027-01-01',
    quota_snapshots: {
      premium_interactions: { has_quota: false, entitlement: 0, remaining: 0, percent_remaining: 0 },
      chat: { has_quota: true, entitlement: 200, quota_remaining: 192, percent_remaining: 96 },
      completions: { has_quota: true, entitlement: 2000, quota_remaining: 1900, percent_remaining: 95 },
    },
  });
  assert.equal(q.detectedPlan, 'free');
  assert.equal(q.detectedPlanSource, 'account-sku');
  assert.equal(q.premium.sourceBucket, 'chat');
  assert.equal((q.premium.entitlement - q.premium.remaining) / q.premium.entitlement * 100, 4);
  assert.equal(q.completions.entitlement, 2000);
});

test('quota Free fallback prudente senza SKU e individual non diventa Pro', () => {
  const q = parseQuotaResponse({ copilot_plan: 'individual', quota_snapshots: {
    premium_interactions: { has_quota: false, entitlement: 0, remaining: 0 },
    chat: { has_quota: true, entitlement: 200, quota_remaining: 192 },
    completions: { has_quota: true, entitlement: 2000, quota_remaining: 1900 },
  } });
  assert.equal(q.detectedPlan, 'free');
  assert.equal(q.detectedPlanSource, 'quota-fallback');
  const paid = parseQuotaResponse({ access_type_sku: 'monthly_subscriber_quota', copilot_plan: 'individual', quota_snapshots: {
    premium_interactions: { has_quota: false, entitlement: 0, remaining: 0 },
    chat: { has_quota: true, entitlement: 1500, quota_remaining: 1440 },
    completions: { unlimited: true, entitlement: 0, remaining: 0 },
  } });
  assert.equal(paid.detectedPlan, 'pro');
  assert.equal(parseQuotaResponse({ access_type_sku: 'plus_monthly_subscriber_quota', copilot_plan: 'individual_pro', quota_snapshots: {} }).detectedPlan, 'proPlus');
  assert.equal(parseQuotaResponse({ copilot_plan: 'individual_pro_plus', quota_snapshots: {} }).detectedPlan, 'proPlus');
});

test('snapshot: consumo del giorno', () => {
  const snaps = [
    { at: '2026-12-15T18:00:00.000Z', remaining: 800, entitlement: 1500 },
    { at: '2026-12-16T09:00:00.000Z', remaining: 780, entitlement: 1500 },
    { at: '2026-12-16T17:00:00.000Z', remaining: 720, entitlement: 1500 },
  ];
  assert.equal(usedOnDay(snaps, '2026-12-16'), 80);
  assert.equal(usedOnDay(snaps, '2026-12-17'), null);
});

const { validatePlansConfig, resolveLimit, planLimitChange, BUNDLED_PLANS } = require('../out/plans');
test('plans config valida e invalida', () => {
  assert.ok(validatePlansConfig(JSON.parse(JSON.stringify(BUNDLED_PLANS))));
  assert.equal(validatePlansConfig({ schemaVersion: 2 }), null);
  const bad = JSON.parse(JSON.stringify(BUNDLED_PLANS)); bad.plans.pro.aiCredits = -5;
  assert.equal(validatePlansConfig(bad), null);
  const huge = JSON.parse(JSON.stringify(BUNDLED_PLANS)); huge.plans.pro.aiCredits = 99999999;
  assert.equal(validatePlansConfig(huge), null);
});
test('priorita fonti limiti: override > account > remota > bundled', () => {
  const remote = JSON.parse(JSON.stringify(BUNDLED_PLANS)); remote.plans.pro.aiCredits = 1800; remote.updatedAt = '2026-12-28';
  assert.equal(resolveLimit({ plan: 'pro', override: 500, accountEntitlement: 1500, remote }).source, 'override');
  assert.equal(resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 1500, remote }).value, 1500);
  assert.equal(resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 0, remote }).value, 1800);
  assert.equal(resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 0, remote: null }).value, 1500);
});
test('cambio limite rilevato', () => {
  const remote = JSON.parse(JSON.stringify(BUNDLED_PLANS)); remote.plans.pro.aiCredits = 1800;
  assert.deepEqual(planLimitChange(BUNDLED_PLANS, remote, 'pro'), { from: 1500, to: 1800 });
  assert.equal(planLimitChange(BUNDLED_PLANS, BUNDLED_PLANS, 'pro'), null);
});

const { aggregateMonths, monthCalendar, backfillDays, mergeDays, historyToCsv } = require('../out/history');
const { buildInsights } = require('../out/insights');
test('storico aggregazione mesi e calendario', () => {
  const days = [{day:'2026-11-30',credits:50},{day:'2026-12-01',credits:60},{day:'2026-12-02',credits:40}];
  const months = aggregateMonths(days);
  assert.equal(months.length, 2); assert.equal(months[1].credits, 100);
  const cal = monthCalendar(days, 2026, 11);
  assert.equal(cal.length, 31); assert.equal(cal[0].credits, 60); assert.equal(cal[2].credits, null);
  assert.ok(historyToCsv(days).includes('2026-12-01,60.00'));
});
test('backfill CSV e merge senza duplicare', () => {
  const back = backfillDays([{date:'2026-10-05T00:00:00Z',credits:30},{date:'2026-10-05',credits:20}]);
  assert.deepEqual(back, [{day:'2026-10-05',credits:50,source:'csv',estimated:false}]);
  assert.equal(mergeDays(back, back).length, 1);
});
test('insights con numeri e simulazione', () => {
  const { computePacing } = require('../out/pacing');
  const pacing = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026,11,16) });
  const breakdown = { total: 1000, rows: 100, source: 'test', byModel: [{name:'Claude Opus',credits:600,percent:60},{name:'Claude Haiku',credits:400,percent:40}], byTask: [{name:'agent',credits:700,percent:70}] };
  const insights = buildInsights({ breakdown, days: [{day:'2026-12-14',credits:200}], pacing, entitlement: 1500 });
  assert.ok(insights.some((i) => i.text.includes('risparmio stimato')));
  assert.ok(insights.some((i) => i.text.includes('Overage previsto')));
  assert.ok(insights.every((i) => i.kind === 'dato' || i.kind === 'stima'));
});

const fs = require('fs'); const os = require('os'); const path = require('path');
const { CreditsDb } = require('../out/db');
test('SQLite schema, inserimento, aggregazioni, dedup, compattazione idempotente', async () => {
  const file = path.join(os.tmpdir(), 'ccm-test-' + Date.now() + '.sqlite');
  const db = await CreditsDb.open(file);
  db.insertSnapshot({ timestamp: '2026-12-16T10:00:00Z', quotaType: 'premium', used: 930, remaining: 570, entitlement: 1500, source: 'test' });
  db.upsertDaily('2026-11-10', 'premium', 60);
  db.upsertDaily('2026-11-11', 'premium', 80);
  db.upsertDaily('2026-12-16', 'premium', 82);
  const csv = 'date,model,feature,credits\n2026-10-05,Claude Sonnet,chat,100\n2026-12-15,GPT-5,agent,50\n';
  const rows = [{date:'2026-10-05',model:'Claude Sonnet',task:'chat',credits:100},{date:'2026-12-15',model:'GPT-5',task:'agent',credits:50}];
  const first = db.importBreakdown(rows, csv, new Date(2026,11,16));
  assert.equal(first.imported, true);
  const second = db.importBreakdown(rows, csv, new Date(2026,11,16));
  assert.equal(second.imported, false); // dedup hash
  const compacted = db.compact(new Date(2026,11,16), 0, 7, 65);
  assert.deepEqual(compacted.monthsCompacted, ['2026-11']);
  const again = db.compact(new Date(2026,11,16), 0, 7, 65);
  assert.deepEqual(again.monthsCompacted, []); // idempotente
  const months = db.monthlyUsage();
  assert.ok(months.some((m) => m.month === '2026-10' && m.credits === 100));
  assert.ok(months.some((m) => m.month === '2026-11' && m.credits === 140));
  assert.ok(months.some((m) => m.month === '2026-12'));
  const daily = db.dailyUsage();
  assert.ok(daily.every((d) => d.day.startsWith('2026-12'))); // dettaglio solo mese corrente
  assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0);
  db.close(); fs.unlinkSync(file);
});

const { usageIndicator, normalizeIndicatorThresholds } = require('../out/pacing');
test('cerchio semaforo: confini esatti 85 verde, 95 arancione', () => {
  assert.equal(usageIndicator(85, 85).color, 'green');
  assert.equal(usageIndicator(85.01, 40).color, 'orange');
  assert.equal(usageIndicator(95, 95).color, 'orange');
  assert.equal(usageIndicator(95.01, 40).color, 'red');
  assert.equal(usageIndicator(40, 84.99).color, 'green');
});
test('cerchio semaforo: colore dalla metrica peggiore attuale/trend', () => {
  const trendWorse = usageIndicator(62, 119);
  assert.equal(trendWorse.color, 'red');
  assert.equal(trendWorse.determinedBy, 'trend');
  assert.equal(trendWorse.worstPercent, 119);
  const currentWorse = usageIndicator(90, 70);
  assert.equal(currentWorse.color, 'orange');
  assert.equal(currentWorse.determinedBy, 'current');
  assert.equal(usageIndicator(50, 90).determinedBy, 'trend');
});
test('cerchio semaforo: soglie configurabili e validazione ordine', () => {
  assert.equal(usageIndicator(76, 20, 75, 90).color, 'orange');
  assert.equal(usageIndicator(91, 20, 75, 90).color, 'red');
  assert.deepEqual(normalizeIndicatorThresholds(95, 85), { orangeAbove: 85, redAbove: 95, resetToDefault: true });
  assert.deepEqual(normalizeIndicatorThresholds(85, 85), { orangeAbove: 85, redAbove: 95, resetToDefault: true });
  assert.deepEqual(normalizeIndicatorThresholds(0, 95), { orangeAbove: 85, redAbove: 95, resetToDefault: true });
  assert.equal(usageIndicator(90, 20, 95, 85).color, 'orange'); // fallback default 85/95
});
test('rettangoli modello: segmenti task sommano 100% per modello', () => {
  const rows = [
    { date: '2026-12-01', model: 'Sonnet', task: 'agent', credits: 300 },
    { date: '2026-12-01', model: 'Sonnet', task: 'chat', credits: 100 },
    { date: '2026-12-02', model: 'Sonnet', task: 'agent', credits: 100 },
    { date: '2026-12-02', model: 'Haiku', task: 'chat', credits: 50 },
    { date: '2026-12-02', model: 'Haiku', task: 'review', credits: 50 },
  ];
  const b = breakdownFromRows(rows, 'test');
  assert.equal(b.byModelTask.length, 2);
  const sonnet = b.byModelTask[0];
  assert.equal(sonnet.name, 'Sonnet');
  assert.equal(sonnet.credits, 500);
  assert.equal(sonnet.requests, 3);
  assert.equal(sonnet.segments.length, 2);
  assert.ok(Math.abs(sonnet.segments.reduce((s, seg) => s + seg.percentOfModel, 0) - 100) < 0.001);
  assert.ok(Math.abs(sonnet.segments.reduce((s, seg) => s + seg.percentOfTotal, 0) - sonnet.percent) < 0.001);
  assert.equal(sonnet.segments[0].task, 'agent'); // breakdownFromRows aggrega categorie gia' classificate
  assert.equal(sonnet.segments[0].requests, 2);
  for (const model of b.byModelTask) {
    assert.ok(Math.abs(model.segments.reduce((s, seg) => s + seg.percentOfModel, 0) - 100) < 0.001);
  }
});
const { classifyTask, DEFAULT_TASK_CATEGORIES } = require('../out/taskCategories');
test('categorie task default Christian', () => {
  assert.deepEqual([...DEFAULT_TASK_CATEGORIES], ['Planning','Ricerche','Programmazione','Debug','Progettazione','Altro/Non classificato']);
});
test('classificazione priorita: tag manuale > CSV > euristica > non classificato', () => {
  assert.deepEqual(classifyTask({ rawTask: 'agent', csvCategory: 'Debug', title: 'ricerca benchmark' }, { manualTags: { agent: 'Planning' } }), { category: 'Planning', source: 'manual' });
  assert.deepEqual(classifyTask({ rawTask: 'agent', csvCategory: 'Progettazione', title: 'fix bug' }), { category: 'Progettazione', source: 'csv' });
  const heuristic = classifyTask({ rawTask: 'chat', title: 'Fix bug stack trace login' });
  assert.equal(heuristic.category, 'Debug');
  assert.equal(heuristic.source, 'heuristic');
  assert.deepEqual(classifyTask({ rawTask: 'code review' }), { category: 'Altro/Non classificato', source: 'unclassified' });
});
test('classificazione euristica categorie e keywords configurabili', () => {
  assert.equal(classifyTask({ title: 'Roadmap sprint e backlog' }).category, 'Planning');
  assert.equal(classifyTask({ title: 'Ricerca e confronto benchmark modelli' }).category, 'Ricerche');
  assert.equal(classifyTask({ title: 'Implementa feature export' }).category, 'Programmazione');
  assert.equal(classifyTask({ title: 'Architettura e diagramma sistema' }).category, 'Progettazione');
  assert.equal(classifyTask({ title: 'Analisi paper arxiv' }, { keywords: { Ricerche: ['arxiv'] } }).category, 'Ricerche');
  assert.equal(classifyTask({ csvCategory: 'research' }).category, 'Ricerche');
});
test('breakdown categorie: matrice task x modello e non classificato', () => {
  const csv = 'date,model,feature,category,credits\n2026-12-01,Sonnet,agent,Programmazione,300\n2026-12-01,GPT-5,agent,Programmazione,100\n2026-12-02,Sonnet,chat,,50\n2026-12-02,Haiku,code review,,50\n';
  const { rows } = parseUsageCsv(csv);
  const b = breakdownFromRows(rows, 'test');
  assert.equal(b.byTaskModel[0].name, 'Programmazione');
  assert.ok(Math.abs(b.byTaskModel[0].segments.reduce((s, seg) => s + seg.percentOfModel, 0) - 100) < 0.001);
  assert.equal(b.unclassifiedPercent, 20); // chat generica + code review senza tag/keyword
  assert.ok(b.classificationBySource.some((c) => c.source === 'csv'));
  assert.ok(b.classificationBySource.some((c) => c.source === 'unclassified'));
});
const { evaluateGuardrail, unlockGuardrail } = require('../out/guardrail');
const { buildCalibration } = require('../out/calibration');
const { buildRouterPlan, previewRouterDiff, applyRouterPlan, rollbackRouterPlan, mergeManagedSection, ROUTER_PROFILE_NAME } = require('../out/router');
const fs2 = require('fs'); const os2 = require('os'); const path2 = require('path');
test('guardrail soft-lock soglie 100/110/120 sblocco e reset giorno', () => {
  let e = evaluateGuardrail(99, null, '2026-12-28', {});
  assert.equal(e.locked, false);
  e = evaluateGuardrail(110, null, '2026-12-28', {});
  assert.equal(e.locked, true); assert.equal(e.lockedAtPercent, 110); assert.equal(e.nextThresholdPercent, 120);
  const unlocked = unlockGuardrail(e);
  e = evaluateGuardrail(115, unlocked, '2026-12-28', {});
  assert.equal(e.locked, false);
  e = evaluateGuardrail(120, unlocked, '2026-12-28', {});
  assert.equal(e.locked, true); assert.equal(e.lockedAtPercent, 120);
  e = evaluateGuardrail(115, unlocked, '2026-12-29', {});
  assert.equal(e.locked, true); assert.equal(e.lockedAtPercent, 110); // reset giorno
  assert.equal(evaluateGuardrail(200, null, '2026-12-28', { enabled: false }).locked, false);
});
test('calibratura costo medio e proiezione economico stima', () => {
  const breakdown = breakdownFromRows([
    { date:'2026-12-01', model:'Sonnet', task:'Planning', credits:100, classificationSource:'csv' },
    { date:'2026-12-01', model:'Sonnet', task:'Debug', credits:200, classificationSource:'csv' },
  ], 'test');
  const c = buildCalibration({ breakdown, entitlement:1500, used:900, workdaysRemainingAfterToday:5, projectedMonthEnd:1600 });
  assert.equal(c.remainingCredits, 600);
  assert.equal(c.dailyBudgetRemaining, 100);
  assert.ok(c.suggestions.some((s) => s.category === 'Planning' && s.avgCreditsPerRequest === 100));
  assert.ok(c.projectedWithEconomyForSimple < c.projectedWithoutChange);
});
test('router 60s Tech preset, sezione gestita, backup rollback', () => {
  assert.equal(ROUTER_PROFILE_NAME, 'Router 60s Tech');
  const plan = buildRouterPlan('Bilanciato', { historicalMonthCredits: 1000 });
  assert.equal(plan.estimatedMonthCredits, 800);
  assert.ok(plan.files[0].content.includes('name: Router 60s Tech'));
  assert.ok(plan.files[0].content.includes('user-invocable: true'));
  assert.ok(plan.files[0].content.includes('Planning'));
  const merged = mergeManagedSection('Mio testo utente\n<!-- copilot-credits-router:start -->\nvecchio\n<!-- copilot-credits-router:end -->\nAltro mio testo\n', 'nuovo piano');
  assert.ok(merged.includes('Mio testo utente') && merged.includes('nuovo piano') && merged.includes('Altro mio testo') && !merged.includes('vecchio'));
  const root = fs2.mkdtempSync(path2.join(os2.tmpdir(), 'router-test-'));
  fs2.mkdirSync(path2.join(root, '.github/agents'), { recursive: true });
  fs2.writeFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'utente prima\n<!-- copilot-credits-router:start -->\nvecchio\n<!-- copilot-credits-router:end -->\nutente dopo\n');
  assert.ok(previewRouterDiff(root, plan).includes('Router 60s Tech'));
  const applied = applyRouterPlan(root, plan, new Date('2026-12-28T12:00:00Z'));
  const content = fs2.readFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'utf8');
  assert.ok(content.includes('utente prima') && content.includes('Piano di router 60s Tech') && content.includes('utente dopo'));
  rollbackRouterPlan(root, applied.backupDir);
  assert.ok(fs2.readFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'utf8').includes('vecchio'));
  assert.equal(fs2.existsSync(path2.join(root, '.github/instructions/copilot-credits-router.instructions.md')), false);
});
const { formatStatusBar } = require('../out/statusbar');
test('status bar piano/trend e Free completions', () => {
  assert.equal(formatStatusBar({ circle:'🟠', planLabel:'pro', monthPercent:62, used:930, entitlement:1500, todayPercent:126, trendPercent:88 }), '🟠 Copilot Pro 62% · 930/1500 usati · oggi 126% · trend 88%');
  assert.equal(formatStatusBar({ circle:'🟢', planLabel:'free', monthPercent:4, used:8, entitlement:200, todayPercent:null, trendPercent:12, completions:{percentUsed:62,remaining:760,trendPercent:88} }), '🟢 🤖 Copilot Free 4% · 8/200 usati · trend 12%');
  assert.equal(formatStatusBar({ circle:'🔴', planLabel:'proPlus', monthPercent:96, used:6720, entitlement:7000, todayPercent:120, trendPercent:130, format:'compatto', locked:true }), '🔴 Copilot Pro+ 96% · 6720/7000 usati · trend 130% · 🔒 soft-lock');
  assert.equal(formatStatusBar({ circle:'⚪', planLabel:'pro', monthPercent:0, used:null, entitlement:null, todayPercent:null, trendPercent:0 }), '⚪ Copilot Pro 0% · trend 0%');
  assert.equal(formatStatusBar({ circle:'🔴', planLabel:'pro', monthPercent:62, todayPercent:126, trendPercent:119, exhaustionShort:'28/12' }), '🔴 Copilot Pro 62% · oggi 126% · trend 119% · 📈 28/12');
  assert.equal(formatStatusBar({ circle:'🔴', planLabel:'pro', monthPercent:62, todayPercent:126, trendPercent:119, format:'compatto', exhaustionShort:'28/12' }), '🔴 Copilot Pro 62% · trend 119% · 📈 28/12');
  assert.equal(formatStatusBar({ circle:'🟢', planLabel:'free', monthPercent:4, todayPercent:20, trendPercent:12, format:'compatto' }), '🟢 Copilot Free 4% · trend 12%');
});
const { formatFreeIndicators } = require('../out/statusbar');
test('Free due indicatori separati e n/d onesto', () => {
  const f = formatFreeIndicators({ modelCircle:'🟠', completionsCircle:'🟢', modelPercent:4, modelUsed:8, modelEntitlement:200, modelTrendPercent:12, completionsPercent:62, completionsUsed:1240, completionsEntitlement:2000, completionsRemaining:760, completionsTrendPercent:88 });
  assert.equal(f.model, '🟠 🤖 Copilot Free 4% · 8/200 usati · trend 12%');
  assert.equal(f.completions, '🟢 ⌨ Copilot Free · completions 62% · 1240/2000 usati · 760 rimasti · trend 88%');
  const nd = formatFreeIndicators({ modelCircle:'⚪', completionsCircle:'⚪', modelPercent:null, modelTrendPercent:null, completionsPercent:null, completionsRemaining:null, completionsTrendPercent:null });
  assert.equal(nd.model, '⚪ 🤖 Copilot Free n/d');
  assert.equal(nd.completions, '⚪ ⌨ Copilot Free · completions n/d');
  const exh = formatFreeIndicators({ modelCircle:'🔴', completionsCircle:'🔴', modelPercent:80, modelTrendPercent:130, completionsPercent:80, completionsRemaining:400, completionsTrendPercent:153, modelExhaustionShort:'21/12', completionsExhaustionShort:'18/12' });
  assert.equal(exh.model, '🔴 🤖 Copilot Free 80% · trend 130% · 📈 21/12');
  assert.equal(exh.completions, '🔴 ⌨ Copilot Free · completions 80% · 400 rimasti · trend 153% · 📈 18/12');
});

const { renderDashboard } = require('../out/dashboard');
test('finestra dedicata Modelli e task: categorie, scala piano, giornaliero, storico, Insights', () => {
  const now = new Date();
  const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const breakdown = breakdownFromRows([
    { date: `${prefix}-02`, model: 'Sonnet', task: 'Programmazione', credits: 300, rawTask: 'Programmazione', classificationSource: 'csv' },
    { date: `${prefix}-02`, model: 'Haiku', task: 'Programmazione', credits: 75, rawTask: 'Programmazione', classificationSource: 'csv' },
    { date: `${prefix}-03`, model: 'Sonnet', task: 'Debug', credits: 150, rawTask: 'Debug', classificationSource: 'manual' },
  ], 'CSV test');
  const html = renderDashboard({
    view: 'models', taskCategories: ['Planning','Ricerche','Programmazione','Debug','Progettazione','Altro/Non classificato'],
    planLabel: 'pro', entitlement: 1500, remaining: 975,
    pacing: computePacing({ entitlement: 1500, remaining: 975, now }),
    resetDate: null, fetchedAt: now.toISOString(), stale: false, error: null,
    series: [{ day: `${prefix}-02`, used: 375 }], breakdown, sampleData: true,
    historyDays: [{ day: `${prefix}-02`, credits: 375 }, { day: `${prefix}-03`, credits: 150 }],
    historyMonths: [{ month: '2026-11', credits: 1200, days: 20 }, { month: prefix, credits: 525, days: 2 }],
    insights: [{ kind: 'dato', text: 'Programmazione 375 crediti.' }],
    completions: { entitlement: 2000, remaining: 760, percentRemaining: 38, unlimited: false },
  });
  assert.ok(html.includes('<h1>Modelli e task pro</h1>'));
  for (const category of ['Planning','Ricerche','Programmazione','Debug','Progettazione','Altro/Non classificato']) assert.ok(html.includes(category), category);
  assert.ok(html.includes('width:25.00%')); // 375/1500 piano, non 71% del breakdown
  assert.ok(html.includes('lunghezza in scala sui crediti del piano'));
  assert.ok(html.includes('Crediti consumati ogni giorno'));
  assert.ok(html.includes('Crediti/ora media reale'));
  assert.ok(html.includes('Giorno più costoso'));
  assert.ok(html.includes('Storico uso') && html.includes('vs mese prec.'));
  assert.ok(html.includes('Insights: migliorare il consumo'));
  assert.ok(!html.includes('Autocompletamento (completions / next edit suggestions)</h2>'));
});
test('sezione dedicata autocompletamento Free separata dai modelli', () => {
  const now = new Date();
  const html = renderDashboard({
    view: 'completions', planLabel: 'free', entitlement: 0, remaining: 0,
    pacing: computePacing({ entitlement: 0, remaining: 0, now }),
    resetDate: null, fetchedAt: now.toISOString(), stale: false, error: null,
    series: [], breakdown: null, sampleData: true,
    completions: { entitlement: 2000, remaining: 760, percentRemaining: 38, unlimited: false },
    chat: null,
  });
  assert.ok(html.includes('<h1>Autocompletamento free</h1>'));
  assert.ok(html.includes('icona ⌨ in status bar'));
  assert.ok(html.includes('1240 / 2000') || html.includes('1.240') || html.includes('1240'));
  assert.ok(html.includes('Chat / modelli (snapshot quota separato)'));
  assert.ok(!html.includes('Consumo per tipologia di task'));
});
test('click status bar menu principale e command separati modelli/completions', () => {
  const ext = fs2.readFileSync(path2.join(__dirname, '..', 'src', 'extension.ts'), 'utf8');
  const pkg = JSON.parse(fs2.readFileSync(path2.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(ext.includes("statusBar.command = 'copilotCredits.quickMenu'"));
  assert.ok(ext.includes("completionsStatusBar.command = 'copilotCredits.selectCompletionsProvider'"));
  assert.ok(pkg.contributes.commands.some((c) => c.command === 'copilotCredits.openModels'));
  assert.ok(pkg.contributes.commands.some((c) => c.command === 'copilotCredits.openCompletions'));
});
test('dashboard, Modelli e task e Autocompletamento Free mostrano data probabile esaurimento solo trend oltre 100', () => {
  const pacing = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026, 11, 16, 18) });
  const base = { planLabel: 'pro', entitlement: 1500, remaining: 300, pacing, resetDate: null, fetchedAt: '2026-12-16', stale: false, error: null, series: [], breakdown: null, sampleData: true };
  for (const view of ['dashboard', 'models']) {
    const html = renderDashboard({ ...base, view });
    assert.ok(html.includes('📈 previsione esaurimento crediti: lun 21/12/2026 ore 18:00 (UTC (UTC+00:00), ora locale, stima'), view);
  }
  const calm = renderDashboard({ ...base, view: 'dashboard', remaining: 750, pacing: computePacing({ entitlement: 1500, remaining: 750, now: new Date(2026, 11, 16, 18) }) });
  assert.ok(!calm.includes('📈') && !calm.includes('data probabile esaurimento'));
  const freeHtml = renderDashboard({ view: 'completions', planLabel: 'free', entitlement: 0, remaining: 0,
    pacing: computePacing({ entitlement: 0, remaining: 0, now: new Date() }), resetDate: null, fetchedAt: 'x', stale: false, error: null,
    series: [], breakdown: null, sampleData: true,
    completions: { entitlement: 2000, remaining: 100, percentRemaining: 5, unlimited: false }, chat: null });
  assert.ok(freeHtml.includes('📈 previsione esaurimento completions:'));
  assert.ok(freeHtml.includes('ora locale, stima al ritmo medio dei giorni lavorativi)'));
  // Trend >100 ma esaurimento stimato dopo reset: proiezione normale visibile,
  // nessuna data/allarme esaurimento in dashboard e Modelli e task.
  const afterResetPacing = computePacing({ entitlement: 1500, remaining: 300, now: new Date(2026, 11, 16, 18), resetAt: new Date(2026, 11, 17, 12) });
  for (const view of ['dashboard', 'models']) {
    const html = renderDashboard({ ...base, view, pacing: afterResetPacing, resetDate: '2026-12-17' });
    assert.ok(html.includes('Proiezione fine periodo'), view);
    assert.ok(html.includes('153%'), view);
    assert.ok(!html.includes('data probabile esaurimento'), view);
  }
  const freeAfterReset = renderDashboard({ view: 'completions', planLabel: 'free', entitlement: 0, remaining: 0,
    pacing: computePacing({ entitlement: 0, remaining: 0, now: new Date(2026, 11, 16, 18) }), resetDate: '2026-12-16T19:00:00', fetchedAt: '2026-12-16T18:00:00', stale: false, error: null,
    series: [], breakdown: null, sampleData: true,
    completions: { entitlement: 2000, remaining: 100, percentRemaining: 5, unlimited: false }, chat: null });
  assert.ok(!freeAfterReset.includes('data probabile esaurimento completions'));
});

test('periodo parziale acquisto 10 gennaio reset 1 febbraio', () => {
  // Gennaio 2027: 1/1 venerdi, 10/1 domenica, reset 1/2 lunedi.
  // Mese pieno 21 giorni lavorativi; dal 10/1 al reset 15 (11-29 gen lun-ven).
  const p = computePacing({ entitlement: 1500, remaining: 900, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2027-01-10' });
  assert.equal(p.isPartialPeriod, true);
  assert.equal(p.periodWorkdays, 15);
  assert.equal(p.fullPeriodWorkdays, 21);
  assert.equal(p.dailyBudgetBase, 100); // 1500/15, non 1500/21
  assert.equal(p.workdaysElapsed, 8); // 11,12,13,14,15,18,19,20
  assert.equal(p.workdaysRemainingAfterToday, 7);
  assert.equal(p.projectedMonthEnd, 1125); // 600/8*15
  assert.equal(p.projectedPercent, 75);
  assert.ok(formatPeriod(p).includes('periodo parziale 10 gen–1 feb, 120,0 ore lavorative')); assert.equal(p.periodWorkHours,120); assert.equal(p.creditsPerHourBudget,12.5);
});

test('periodo parziale con festivita e weekend esclusi', () => {
  const p = computePacing({ entitlement: 1500, remaining: 1500, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2027-01-10', holidays: ['2027-01-20', '2027-01-21'] });
  assert.equal(p.periodWorkdays, 13);
  assert.equal(p.fullPeriodWorkdays, 19);
  assert.ok(Math.abs(p.dailyBudgetBase - 1500 / 13) < 0.001);
  assert.equal(p.isWorkdayToday, false); // oggi festivita configurata
});

test('inizio sconosciuto: mese pieno e suggerimento setting, niente inventato', () => {
  const p = computePacing({ entitlement: 1500, remaining: 900, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01' });
  assert.equal(p.isPartialPeriod, false);
  assert.equal(p.periodWorkdays, 21);
  assert.ok(Math.abs(p.dailyBudgetBase - 1500 / 21) < 0.001);
  assert.ok(formatPeriod(p).includes('copilotCredits.periodStartDate'));
  // Abbonamento iniziato prima del mese pieno: periodo pieno.
  const old = computePacing({ entitlement: 1500, remaining: 900, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2026-12-10' });
  assert.equal(old.isPartialPeriod, false);
  assert.equal(old.periodWorkdays, 21);
  // Inizio futuro/invalido ignorato e dichiarato.
  const bad = computePacing({ entitlement: 1500, remaining: 900, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2027-01-25' });
  assert.equal(bad.periodStartInvalid, true);
  assert.equal(bad.isPartialPeriod, false);
});

test('trend ed esaurimento sul periodo parziale effettivo', () => {
  // Usati 1000 in 8 giorni lavorativi dal 10/1: ritmo 125/giorno,
  // proiezione 125*15=1875 (125%), restano 500 = 4 giorni lavorativi.
  const p = computePacing({ entitlement: 1500, remaining: 500, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2027-01-10' });
  assert.equal(p.projectedPercent, 125);
  assert.equal(p.exhaustionState, 'estimated');
  assert.equal(p.estimatedExhaustionDate, '2027-01-26'); // dopo orario 20: 21,22,25,26 gen
});

test('dashboard spiega periodo parziale 10 gen-1 feb', () => {
  const pacing = computePacing({ entitlement: 1500, remaining: 900, now: new Date(2027, 0, 20, 18), resetAt: '2027-02-01', periodStartAt: '2027-01-10' });
  const html = renderDashboard({ view: 'dashboard', planLabel: 'pro', entitlement: 1500, remaining: 900, pacing, resetDate: '2027-02-01', fetchedAt: '2027-01-20T12:00:00', stale: false, error: null, series: [], breakdown: null, sampleData: true, periodStartDate: '2027-01-10' });
  assert.ok(html.includes('periodo parziale 10 gen–1 feb, 120,0 ore lavorative'));
  assert.ok(html.includes('Crediti/ora budget 12.50 = 1500 / 120.0h')); assert.ok(html.includes('09:00-18:00, pausa 13:00-14:00'));
});

test('media giorno lavorativo e calendario periodo parziale', () => {
  const p = computePacing({ entitlement: 1500, remaining: 570, now: new Date(2027, 0, 20, 17), resetAt: '2027-02-01', periodStartAt: '2027-01-10' });
  assert.ok(Math.abs(p.avgPerWorkdayElapsed - 930 / 7.875) < 0.001); assert.equal(p.elapsedWorkHours,63); assert.ok(Math.abs(p.creditsPerHourAverage-930/63)<0.001);
  assert.equal(p.calendarDaysElapsed, 11); // 10..20 gennaio inclusi
  assert.ok(Math.abs(p.avgPerCalendarDayElapsed - 930 / 11) < 0.001);
  const { formatTrend } = require('../out/pacing');
  assert.ok(formatTrend(p).includes('media reale 14,76 crediti/ora (930 usati / 63,0 ore lavorative trascorse) x 120,0 ore'));
});

test('delta snapshot giornaliero con gap marcato stimato', () => {
  const { deltaOnDay } = require('../out/snapshots');
  const { aggregateDays } = require('../out/history');
  const snaps = [
    { at: '2027-01-11T09:00:00', remaining: 1500, entitlement: 1500 },
    { at: '2027-01-11T18:00:00', remaining: 1405, entitlement: 1500 },
    { at: '2027-01-14T18:00:00', remaining: 1185, entitlement: 1500 },
  ];
  const first = deltaOnDay(snaps, '2027-01-11');
  assert.equal(first.credits, 95); assert.equal(first.estimated, true); // senza baseline
  const gap = deltaOnDay(snaps, '2027-01-14');
  assert.equal(gap.credits, 220); assert.equal(gap.gapDays, 3); assert.equal(gap.estimated, true);
  assert.equal(deltaOnDay(snaps, '2027-01-12'), null); // giorno assente, non zero inventato
  const days = aggregateDays(snaps);
  assert.equal(days.length, 2); assert.equal(days[1].source, 'snapshot-delta');
});

test('dashboard dettaglio ogni giorno con weekend festivita assenti e media', () => {
  const pacing = computePacing({ entitlement: 1500, remaining: 570, now: new Date(2027, 0, 20, 17), resetAt: '2027-02-01', periodStartAt: '2027-01-10', holidays: ['2027-01-20'] });
  const html = renderDashboard({ view: 'models', planLabel: 'pro', entitlement: 1500, remaining: 570, pacing, resetDate: '2027-02-01', fetchedAt: '2027-01-20T17:00:00', stale: false, error: null, series: [], breakdown: null, sampleData: true, periodStartDate: '2027-01-10', holidays: ['2027-01-20'],
    historyDays: [{ day: '2027-01-11', credits: 95, source: 'snapshot-delta', estimated: false }, { day: '2027-01-14', credits: 220, source: 'snapshot-delta', estimated: true, gapDays: 3 }] });
  assert.ok(html.includes('Crediti consumati ogni giorno'));
  assert.ok(html.includes('2027-01-16 sab'));
  assert.ok(html.includes('weekend/non lavorativo'));
  assert.ok(html.includes('festività/ferie'));
  assert.ok(html.includes('assente: nessuno snapshot'));
  assert.ok(html.includes('snapshot delta stimato (3 giorni senza snapshot)'));
  assert.ok(html.includes('Crediti/ora media reale'));
});

test('calendario marcature ridistribuiscono budget e media trend', () => {
  const { applyMark, nonWorkingDates, resetMonthMarks, suggestMonthMarks, italianHolidays, renderCalendarHtml } = require('../out/calendar');
  let marks = {};
  marks = applyMark(marks, '2027-01-21', 'ferie');
  marks = applyMark(marks, '2027-01-22', 'permesso');
  marks = applyMark(marks, '2027-01-25', 'festivita');
  const base = { entitlement: 1500, remaining: 570, now: new Date(2027, 0, 20, 17), resetAt: '2027-02-01', periodStartAt: '2027-01-10' };
  const before = computePacing(base);
  const after = computePacing({ ...base, holidays: nonWorkingDates(marks) });
  assert.equal(before.periodWorkdays, 15);
  assert.equal(after.periodWorkdays, 12);
  assert.equal(after.dailyBudgetBase, 125); // 1500/12 ridistribuiti
  assert.ok(after.projectedPercent < before.projectedPercent);
  // Marcatura lavorativo esplicita vince su holidays legacy.
  assert.deepEqual(nonWorkingDates({ '2027-01-21': 'lavorativo' }, ['2027-01-21']), []);
  // Reset mese.
  assert.deepEqual(resetMonthMarks(marks, 2027, 0), {});
  // Suggerimenti mese successivo: weekend + festività note, solo proposta.
  const feb = suggestMonthMarks(2027, 1, [1,2,3,4,5]);
  assert.equal(feb['2027-02-06'], 'non-lavorativo'); // sabato
  assert.equal(italianHolidays(2027)['2027-04-25'], 'Liberazione');
  assert.ok(italianHolidays(2027)['2027-03-29']); // Pasquetta 2027
  const html = renderCalendarHtml({ year: 2027, month0: 0, marks, workdays: [1,2,3,4,5], summary: { periodWorkdays: 12, dailyBudgetBase: 125, avgPerWorkdayElapsed: 116.3, projectedPercent: 93, exhaustionText: null }, nonce: 'test', isNextMonth: false });
  assert.ok(html.includes('Calendario gennaio 2027'));
  assert.ok(html.includes('aria-label="21 gennaio 2027: Ferie'));
  assert.ok(html.includes('Ridistribuzione immediata'));
  assert.ok(html.includes('Tab + Invio/Spazio'));
  assert.ok(html.includes('data-current="ferie"'));
  assert.ok(html.includes("b.dataset.current === paint && paint !== 'lavorativo' ? 'lavorativo' : paint"));
});

test('SQLite marcature calendario v4', async () => {
  const { CreditsDb, SCHEMA_VERSION } = require('../out/db');
  assert.equal(SCHEMA_VERSION, 10);
  const db = await CreditsDb.open('/tmp/copilot-calendar-test.sqlite');
  db.saveDayMark('2027-01-21', 'ferie');
  db.saveDayMark('2027-01-22', 'permesso');
  assert.deepEqual(db.listDayMarks(), { '2027-01-21': 'ferie', '2027-01-22': 'permesso' });
  db.saveDayMark('2027-01-21', 'lavorativo');
  assert.deepEqual(db.listDayMarks(), { '2027-01-22': 'permesso' });
  db.clearDayMarksMonth('2027-01-');
  assert.deepEqual(db.listDayMarks(), {});
});

test('calendario anytime giorni passati undo e storico marcature', async () => {
  const { applyMark, undoMark } = require('../out/calendar');
  let marks = applyMark({}, '2027-01-05', 'ferie'); // giorno passato: nessun blocco
  marks = applyMark(marks, '2027-01-05', 'permesso');
  marks = undoMark(marks, { date: '2027-01-05', before: 'ferie', after: 'permesso', at: '2027-01-20T10:00:00' });
  assert.deepEqual(marks, { '2027-01-05': 'ferie' });
  const { CreditsDb } = require('../out/db');
  const db = await CreditsDb.open('/tmp/copilot-calendar-test.sqlite');
  db.logDayMarkChange('2027-01-05', null, 'ferie');
  db.logDayMarkChange('2027-01-05', 'ferie', 'permesso');
  const hist = db.listDayMarkHistory(2);
  assert.equal(hist[0].after, 'permesso'); assert.equal(hist[1].before, null);
});

test('permesso ore peso frazionario e validazione', () => {
  const { dayWeight, validatePermessoHours, normalizePermessoHours, nonWorkingDates, dayWeights, dayTypeLabel } = require('../out/calendar');
  assert.equal(dayWeight('permesso', 1, 8), 0.875);
  assert.equal(dayWeight('permesso', 1.5, 8), 0.8125);
  assert.equal(dayWeight('permesso', 4, 8), 0.5);
  assert.equal(dayWeight('permesso', 2, 8), 0.75);
  assert.equal(dayWeight('permesso', 8, 8), 0);
  assert.equal(dayWeight('ferie', null, 8), 0);
  assert.equal(dayWeight('lavorativo', null, 8), 1);
  assert.equal(validatePermessoHours(9, 8), null);
  assert.equal(validatePermessoHours(-1, 8), null);
  assert.deepEqual(normalizePermessoHours({ '2027-01-22': 4, '2027-01-23': 99 }, 8), { '2027-01-22': 4 });
  assert.deepEqual(nonWorkingDates({ '2027-01-22': 'permesso' }, [], { '2027-01-22': 4 }, 8), []);
  assert.deepEqual(dayWeights({ '2027-01-22': 'permesso' }, { '2027-01-22': 4 }, 8), { '2027-01-22': 0.5 });
  assert.ok(dayTypeLabel('permesso', 4, 8).includes('mezza giornata'));
  assert.ok(dayTypeLabel('permesso', null, 8).includes('vecchia marcatura senza ore'));
});

test('ore lavorative permesso4h periodo parziale e trend orario reale', () => {
  const { dayWeights } = require('../out/calendar');
  const marks = { '2027-01-20': 'permesso' };
  const base = { entitlement: 1500, remaining: 930, resetAt: '2027-02-01', periodStartAt: '2027-01-10', dayWeights: dayWeights(marks, { '2027-01-20': 4 }, 8) };
  const mid = computePacing({ ...base, now: new Date(2027, 0, 20, 12) }); // 9-13 = 3h su 4h lavorabili oggi
  assert.equal(mid.periodWorkHours, 116); // 120 - 4 permesso
  assert.equal(mid.todayWorkHours, 4);
  assert.equal(mid.elapsedWorkHoursToday, 1.5); // frazione orario 3/8 x 4h lavorabili, permesso proporzionale
  assert.equal(mid.elapsedWorkHours, 57.5);
  assert.ok(Math.abs(mid.creditsPerHourAverage - 570 / 57.5) < 0.001);
  assert.ok(Math.abs(mid.projectedMonthEnd - (570 / 57.5) * 116) < 0.001);
  const outside = computePacing({ ...base, now: new Date(2027, 0, 20, 20) });
  assert.equal(outside.elapsedWorkHoursToday, 4);
  assert.equal(outside.outsideWorkSchedule, true);
  const before = computePacing({ ...base, now: new Date(2027, 0, 20, 8) });
  assert.equal(before.elapsedWorkHoursToday, 0);
});

test('orario esplicito default 9-18 pausa13-14 e override giorno', () => {
  const { resolveWorkSchedule, scheduleFraction } = require('../out/pacing');
  const { validateDaySchedule, dayScheduleHours, dayWorkHoursMap } = require('../out/calendar');
  const s = resolveWorkSchedule({});
  assert.equal(s.label, '09:00-18:00, pausa 13:00-14:00'); assert.equal(s.derivedHours, 8);
  assert.equal(scheduleFraction(new Date(2027,0,20,13,30)), 0.5);
  assert.equal(resolveWorkSchedule({ workStartTime: '18:00', workEndTime: '09:00' }).valid, false);
  assert.equal(validateDaySchedule({ start: '10:00', end: '09:00' }), false);
  assert.equal(dayScheduleHours({ start: '09:00', end: '13:00' }), 4);
  const map = dayWorkHoursMap({ marks: { '2027-01-20': 'permesso' }, permessoHours: { '2027-01-20': 2 }, schedules: { '2027-01-20': { start: '09:00', end: '15:00', lunchStart: '13:00', lunchEnd: '14:00' } }, standardHours: 8, workdays: [1,2,3,4,5], from: new Date(2027,0,20), to: new Date(2027,0,20) });
  assert.equal(map['2027-01-20'], 3); // 5h orario -2 permesso
});

test('SQLite permesso ore e orario giorno v7 migrazione vecchia marcatura', async () => {
  const { CreditsDb, SCHEMA_VERSION } = require('../out/db');
  assert.equal(SCHEMA_VERSION, 10);
  const db = await CreditsDb.open('/tmp/copilot-permesso-ore-test.sqlite');
  db.saveDayMark('2027-01-22', 'permesso', 4);
  db.saveDayMark('2027-01-25', 'permesso'); // vecchia senza ore
  assert.deepEqual(db.listPermessoHours(), { '2027-01-22': 4 });
  db.saveDaySchedule('2027-01-22', { start: '09:00', end: '13:00' });
  assert.equal(db.listDaySchedules()['2027-01-22'].end, '13:00');
  db.logDayMarkChange('2027-01-22', null, 'permesso', null, 4, null, { start: '09:00', end: '13:00' });
  assert.equal(db.listDayMarkHistory(1)[0].afterHours, 4);
});

test('ripristino Router 60s Tech predefinito: template, preservazione utente, backup rollback', async () => {
  const { buildDefaultRouterPlan, previewRouterDiff, applyRouterPlan, rollbackRouterPlan, DEFAULT_ROUTER_TEMPLATE_VERSION } = require('../out/router');
  const plan = buildDefaultRouterPlan(process.cwd());
  assert.equal(plan.templateVersion, DEFAULT_ROUTER_TEMPLATE_VERSION);
  assert.equal(plan.preset, 'Bilanciato');
  assert.ok(plan.files[0].content.includes('name: Router 60s Tech'));
  assert.ok(plan.files[0].managedContent.includes('tetto task 60 crediti'));
  const root = fs2.mkdtempSync(path2.join(os2.tmpdir(), 'router-restore-test-'));
  fs2.mkdirSync(path2.join(root, '.github/agents'), { recursive: true });
  fs2.mkdirSync(path2.join(root, '.github/instructions'), { recursive: true });
  fs2.writeFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'MIA NOTA PRIMA\n<!-- copilot-credits-router:start -->\npiano personalizzato vecchio\n<!-- copilot-credits-router:end -->\nMIA NOTA DOPO\n');
  fs2.writeFileSync(path2.join(root, '.github/instructions/copilot-credits-router.instructions.md'), 'Istruzione utente senza marcatori da preservare\n');
  const diff = previewRouterDiff(root, plan);
  assert.ok(diff.includes('Ripristino Router 60s Tech predefinito (template v1)'));
  assert.ok(diff.includes('- piano personalizzato vecchio'));
  const restored = applyRouterPlan(root, plan, new Date('2026-12-28T13:40:00Z'));
  const agent = fs2.readFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'utf8');
  const instructions = fs2.readFileSync(path2.join(root, '.github/instructions/copilot-credits-router.instructions.md'), 'utf8');
  assert.ok(agent.includes('MIA NOTA PRIMA') && agent.includes('MIA NOTA DOPO'));
  assert.ok(agent.includes('Piano di router 60s Tech (Bilanciato)') && !agent.includes('piano personalizzato vecchio'));
  assert.ok(instructions.includes('Istruzione utente senza marcatori da preservare'));
  assert.ok(instructions.includes('Piano di router 60s Tech (Bilanciato)'));
  // Backup contiene versione corrente pre-ripristino; rollback annulla il ripristino.
  assert.ok(fs2.readFileSync(path2.join(restored.backupDir, '.github/agents/router-60s-tech.agent.md'), 'utf8').includes('piano personalizzato vecchio'));
  rollbackRouterPlan(root, restored.backupDir);
  assert.ok(fs2.readFileSync(path2.join(root, '.github/agents/router-60s-tech.agent.md'), 'utf8').includes('piano personalizzato vecchio'));
  assert.equal(fs2.readFileSync(path2.join(root, '.github/instructions/copilot-credits-router.instructions.md'), 'utf8'), 'Istruzione utente senza marcatori da preservare\n');
  const { CreditsDb, SCHEMA_VERSION } = require('../out/db');
  assert.equal(SCHEMA_VERSION, 10);
  const dbFile = path2.join(root, 'test.sqlite');
  const db = await CreditsDb.open(dbFile);
  db.logRouterApplication(plan.preset, restored.backupDir, 'restore-default', plan.templateVersion);
  db.logRouterApplication(plan.preset, restored.backupDir, 'rollback');
  const logs = db.routerApplications();
  assert.equal(logs[0].action, 'restore-default'); assert.equal(logs[0].template_version, 1);
  assert.equal(logs[1].action, 'rollback');
});


test('ottimizzazione contesto chat: preset, limiti task, esclusioni, stima e token reali', () => {
  const { contextOptimization, contextInstructions, copilotIgnoreManagedContent, estimateContextSaving, tokenStats } = require('../out/contextOptimization');
  const { buildRouterPlan, previewRouterDiff, applyRouterPlan, rollbackRouterPlan } = require('../out/router');
  const { parseUsageCsv, breakdownFromRows } = require('../out/csv');
  const savingPreset = contextOptimization('Risparmio');
  const qualityPreset = contextOptimization('Qualità');
  assert.ok(savingPreset.limits.find((l) => l.category === 'Debug').estimatedTokenBudget < qualityPreset.limits.find((l) => l.category === 'Debug').estimatedTokenBudget);
  const instructions = contextInstructions('Bilanciato');
  for (const phrase of ['file rilevanti', 'mai intero repo', 'Riassunto sessione/compaction', 'nuova chat', 'contesto stabile prima del variabile', 'max 8 file', '20.000 token']) {
    assert.ok(instructions.toLowerCase().includes(phrase.toLowerCase()), phrase);
  }
  assert.ok(copilotIgnoreManagedContent('Bilanciato').includes('node_modules/'));
  assert.ok(copilotIgnoreManagedContent('Bilanciato').includes('non e\' un controllo ufficialmente documentato'));
  assert.equal(estimateContextSaving('Bilanciato', 1000).estimatedSavedCredits, 220);
  assert.match(estimateContextSaving('Risparmio', 1000).text, /Stima dichiarata/);
  const parsed = parseUsageCsv('date,model,task,credits,input tokens,output tokens,cache tokens\n2027-01-20,Claude Sonnet,Debug,10,30000,2000,10000\n2027-01-20,Claude Haiku,Planning,2,5000,500,1000');
  assert.equal(parsed.rows[0].inputTokens, 30000);
  const breakdown = breakdownFromRows(parsed.rows, 'test token');
  assert.equal(breakdown.tokenStats.rowsWithTokens, 2);
  assert.match(breakdown.tokenStats.text, /Contesto medio misurato/);
  assert.match(tokenStats([{ inputTokens: undefined }]).text, /non calcolabile/);

  const plan = buildRouterPlan('Bilanciato', { historicalMonthCredits: 1000, contextPreset: 'Risparmio' });
  assert.equal(plan.contextPreset, 'Risparmio');
  assert.equal(plan.files.length, 3);
  assert.equal(plan.files[2].relativePath, '.copilotignore');
  assert.ok(plan.files[0].content.includes('Ottimizzazione contesto chat (Risparmio)'));
  assert.match(plan.contextSavingText, /350 crediti risparmiati/);
  const root = fs2.mkdtempSync(path2.join(os2.tmpdir(), 'context-router-test-'));
  fs2.writeFileSync(path2.join(root, '.copilotignore'), 'mio-pattern/\n# copilot-credits-context:start\nvecchio/\n# copilot-credits-context:end\naltro-mio/\n');
  assert.ok(previewRouterDiff(root, plan).includes('.copilotignore'));
  const applied = applyRouterPlan(root, plan, new Date('2026-12-28T13:40:00Z'));
  const ignore = fs2.readFileSync(path2.join(root, '.copilotignore'), 'utf8');
  assert.ok(ignore.includes('mio-pattern/') && ignore.includes('node_modules/') && ignore.includes('altro-mio/') && !ignore.includes('vecchio/'));
  rollbackRouterPlan(root, applied.backupDir);
  assert.ok(fs2.readFileSync(path2.join(root, '.copilotignore'), 'utf8').includes('vecchio/'));
});

test('icona trend solo con data esaurimento, anche Free completions', () => {
  const { formatStatusBar, formatFreeIndicators } = require('../out/statusbar');
  assert.ok(formatStatusBar({ circle:'🔴', planLabel:'pro', monthPercent:62, todayPercent:82, trendPercent:116, exhaustionShort:'27/01' }).includes('📈 27/01'));
  assert.ok(!formatStatusBar({ circle:'🟢', planLabel:'pro', monthPercent:40, todayPercent:50, trendPercent:80, exhaustionShort:null }).includes('📈'));
  assert.ok(!formatStatusBar({ circle:'🔴', planLabel:'pro', monthPercent:100, todayPercent:120, trendPercent:130, exhaustionShort:'esauriti' }).includes('📈'));
  const free = formatFreeIndicators({ modelCircle:'🟠', completionsCircle:'🔴', modelPercent:88, modelTrendPercent:92, completionsPercent:80, completionsRemaining:400, completionsTrendPercent:150, completionsExhaustionShort:'22/01' });
  assert.ok(!free.model.includes('📈'));
  assert.ok(free.completions.includes('📈 22/01'));
});

test('Ollama balance included e legacy, usage model groups, mock fetch senza esporre key', async () => {
  const { parseOllamaBalance, parseOllamaUsage, fetchOllamaCloud, ollamaBreakdown, parseOllamaLocalTags } = require('../out/ollama');
  const included = parseOllamaBalance({ included: { balance_usd: 42.5, allowance_usd: 60, period: { from: '2026-12-10T00:00:00Z', until: '2027-01-10T00:00:00Z' } }, purchased: { balance_usd: 3 } });
  assert.equal(included.kind, 'included'); assert.equal(included.allowanceUsd, 60); assert.equal(included.periodFrom, '2026-12-10T00:00:00Z');
  const legacy = parseOllamaBalance({ included: { session: { remaining_percent: 75, resets_at: '2026-12-28T18:00:00Z' }, weekly: { remaining_percent: 40, resets_at: '2027-01-04T00:00:00Z' } }, purchased: { balance_usd: 1 } });
  assert.equal(legacy.kind, 'legacy'); assert.equal(legacy.sessionRemainingPercent, 75);
  const usage = parseOllamaUsage({ totals: { request_count: 10, input_tokens: 1000, cached_input_tokens: 200, output_tokens: 500, usage_usd: 1.25, groups: [{ model: 'glm-5.3:cloud', request_count: 7, input_tokens: 700, cached_input_tokens: 100, output_tokens: 300, usage_usd: 1 }], remainder: { request_count: 3, usage_usd: 0.25 } }, buckets: [{ from: '2026-12-28T00:00:00Z', until: '2026-12-29T00:00:00Z', request_count: 10, usage_usd: 1.25, groups: [{ model: 'glm-5.3:cloud', request_count: 7, usage_usd: 1 }] }] });
  assert.equal(usage.totals.usageUsd, 1.25); assert.equal(usage.totals.groups[1].model, '(altri modelli)');
  const rows = ollamaBreakdown(usage);
  assert.equal(rows.byModel[0].credits, 100); assert.equal(rows.byTask[0].name, 'Altro/Non classificato');
  assert.deepEqual(parseOllamaLocalTags({ models: [{ name: 'qwen3:8b' }] }), ['qwen3:8b']);
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => url.includes('/api/balance') ? { included: { balance_usd: 42.5, allowance_usd: 60, period: { from: '2026-12-10T00:00:00Z', until: '2027-01-10T00:00:00Z' } }, purchased: { balance_usd: 0 } } : { totals: { request_count: 1, usage_usd: 0.1 }, buckets: [] } };
  };
  const cloud = await fetchOllamaCloud('secret-test-key', { fetchFn: mockFetch });
  assert.equal(cloud.balance.allowanceUsd, 60);
  assert.match(calls[1].url, /\/api\/usage\?range=30d&group_by=model/);
  assert.equal(calls[0].auth, 'Bearer secret-test-key');
  await assert.rejects(() => fetchOllamaCloud('secret-test-key', { fetchFn: async () => ({ ok: false, status: 429, headers: { get: () => '60' }, json: async () => ({}) }) }), (err) => /429/.test(err.message) && !/secret-test-key/.test(err.message));
});

test('provider corrente mapping, inferenza, switch sessione Copilot Ollama, dropdown statico', () => {
  const fs = require('fs');
  const { mapModelToProvider, inferCurrentProvider } = require('../out/currentProvider');
  const { chatTabIdentity, associateSessionProvider, resolveSessionProvider } = require('../out/sessionProvider');
  assert.equal(mapModelToProvider({ vendor: 'copilot', id: 'gpt-5' }), 'copilot');
  assert.equal(mapModelToProvider({ id: 'glm-5.3:cloud' }), 'ollama-cloud');
  assert.equal(mapModelToProvider({ id: 'qwen3:8b', localModels: ['qwen3:8b'] }), 'ollama-local');
  assert.equal(mapModelToProvider({ id: 'claude-sonnet-4' }), 'unknown');
  assert.equal(inferCurrentProvider({ participant: { provider: 'ollama-cloud', source: 'chat-participant' }, manual: { provider: 'copilot', source: 'manual' } }).provider, 'copilot');
  let map = {};
  const copilotTab = chatTabIdentity({ label: 'Chat Copilot', viewType: 'chat' });
  const ollamaTab = chatTabIdentity({ label: 'Chat Ollama', viewType: 'chat' });
  map = associateSessionProvider(map, copilotTab, { provider: 'copilot', source: 'manual' });
  map = associateSessionProvider(map, ollamaTab, { provider: 'ollama-cloud', source: 'manual' });
  assert.equal(resolveSessionProvider({ associations: map, activeTab: copilotTab }).current.provider, 'copilot');
  assert.equal(resolveSessionProvider({ associations: map, activeTab: ollamaTab }).current.provider, 'ollama-cloud');
  assert.equal(chatTabIdentity({ label: 'README.md', viewType: 'markdown' }).isChatLike, false);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /Automatico chat corrente/); assert.match(ext, /✓ /); assert.match(ext, /dropdown QuickPick/);
  assert.match(ext, /context\.secrets\.get\(OLLAMA_SECRET_KEY\)/); assert.match(ext, /context\.secrets\.store/);
  assert.doesNotMatch(fs.readFileSync('package.json', 'utf8'), /ollamaApiKey.*type.*string/);
});

test('chat e completions provider diversi, esempi Free Ollama Pro e locale Copilot Pro', () => {
  const { formatChatIndicator, formatCompletionsIndicator } = require('../out/completionsProvider');
  assert.equal(formatChatIndicator({ circle: '🟢', providerLabel: 'Ollama cloud', planLabel: 'Pro', percentUsed: 42, usedLabel: '$25.20/$60.00 usati', trendPercent: 70, current: true }), '▶ 🟢 🤖 Ollama cloud Pro 42% · $25.20/$60.00 usati · trend 70%');
  assert.equal(formatCompletionsIndicator({ circle: '🟠', provider: 'copilot', planLabel: 'Free', percentUsed: 88, used: 1760, entitlement: 2000, remaining: 240, trendPercent: 97, exhaustionShort: '30/12' }), '🟠 ⌨ Copilot Free · completions 88% · 1760/2000 usati · 240 rimasti · trend 97% · 📈 30/12');
  assert.equal(formatChatIndicator({ circle: '🟢', providerLabel: 'Copilot', planLabel: 'Pro', percentUsed: 62, used: 930, entitlement: 1500, trendPercent: 80 }), '🟢 🤖 Copilot Pro 62% · 930/1500 usati · trend 80%');
  assert.equal(formatCompletionsIndicator({ circle: '🟢', provider: 'ollama-local', planLabel: 'Locale', percentUsed: null, remaining: null, unlimited: true }), '⌨ Ollama locale Locale · completions ∞');
  assert.equal(formatChatIndicator({ circle: '🟢', providerLabel: 'Copilot', planLabel: 'Free', percentUsed: 4, used: 8, entitlement: 200, trendPercent: 12, compact: true }), '🟢 🤖 Copilot Free 4% · 8/200 usati · trend 12%');
  assert.equal(formatChatIndicator({ circle: '🟢', providerLabel: 'Copilot', planLabel: 'Free', percentUsed: 4, trendPercent: 12, current: true, selectorOnly: true }), '▶ 🟢 🤖 Copilot Free');
  assert.equal(formatCompletionsIndicator({ circle: '🟢', provider: 'copilot', planLabel: 'Free', percentUsed: 62, used: 1240, entitlement: 2000, remaining: 760, trendPercent: 88, compact: true }), '🟢 ⌨ Copilot Free 62% · 1240/2000 usati · 760 rimasti · trend 88%');
  const { formatOllamaStatusBar } = require('../out/statusbar');
  assert.equal(formatOllamaStatusBar({ circle: '🟢', planLabel: 'Pro', monthPercent: 42, usedUsd: 25.2, totalUsd: 60, trendPercent: 70, compact: true }), '🟢 🦙 Ollama Pro 42% · $25.20/$60.00 usati · trend 70%');
  assert.equal(formatOllamaStatusBar({ circle: '🟢', planLabel: 'Pro', monthPercent: 42, usedUsd: 25.2, totalUsd: 60, remainingUsd: 34.8, trendPercent: 70 }), '🟢 🦙 Ollama Pro 42% · $25.20/$60.00 usati · trend 70%');
});

test('completions status obbligatorio percentuale usati totale rimasti trend', () => {
  const { formatCompletionsIndicator } = require('../out/completionsProvider');
  assert.equal(formatCompletionsIndicator({ circle: '🟢', provider: 'copilot', planLabel: 'Free', percentUsed: 62, used: 1240, entitlement: 2000, remaining: 760, trendPercent: 88 }), '🟢 ⌨ Copilot Free · completions 62% · 1240/2000 usati · 760 rimasti · trend 88%');
  assert.equal(formatCompletionsIndicator({ circle: '🟢', provider: 'ollama-cloud', planLabel: 'Pro', percentUsed: 42, usedLabel: '$25.20/$60.00 usati', remainingLabel: '$34.80 rimasti', trendPercent: 70 }), '🟢 ⌨ Ollama cloud Pro · completions 42% · $25.20/$60.00 usati · $34.80 rimasti · trend 70%');
});

test('status compatto combinato: due cerchi indipendenti AI/completions colori diversi', () => {
  const { formatCombinedStatusBar, STATUS_BAR_PRIORITIES } = require('../out/statusbar');
  const { usageIndicator } = require('../out/pacing');
  const circleFor = (actual, trend) => {
    const ind = usageIndicator(actual, trend, 85, 95);
    return ind.color === 'red' ? '🔴' : ind.color === 'orange' ? '🟠' : '🟢';
  };
  // Regola soglie per segmento: max(attuale, trend), 85/95.
  // Il formatter conserva i due cerchi indipendenti calcolati dal chiamante.
  assert.equal(circleFor(4, 12), '🟢');
  assert.equal(circleFor(88, 94), '🟠');
  assert.equal(circleFor(88, 97), '🔴');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '🟢', icon: '🤖', label: 'Free', percentUsed: 4, used: 8, entitlement: 200, trendPercent: 12 },
    completions: { circle: '🟠', icon: '⌨', label: '', percentUsed: 88, used: 1760, entitlement: 2000, trendPercent: 97 },
  }), '🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗97');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '🟢', icon: '🤖', label: 'Pro', percentUsed: 62, used: 930, entitlement: 1500, trendPercent: 88 },
    completions: { circle: '🟢', icon: '⌨', label: '', percentUsed: null, unlimited: true },
  }), '🟢🤖Pro 62% 930/1500↗88 · 🟢⌨∞');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '🟢', icon: '🤖', label: 'Ollama Pro', percentUsed: 42, usedLabel: '$25.20/$60.00', trendPercent: 70 },
    completions: { circle: '🟠', icon: '⌨', label: 'Copilot Free', percentUsed: 88, used: 1760, entitlement: 2000, trendPercent: 94 },
  }), '🟢🤖Ollama 42% 25/60↗70 · 🟠⌨Free 88% 1760/2000↗94');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '🟢', icon: '🤖', label: 'Copilot Pro', percentUsed: 62, used: 930, entitlement: 1500, trendPercent: 88 },
    completions: { circle: '🟢', icon: '⌨', label: 'Ollama locale', percentUsed: null, unlimited: true },
  }), '🟢🤖Pro 62% 930/1500↗88 · 🟢⌨Ollama∞');
  assert.deepEqual(STATUS_BAR_PRIORITIES, { main: 1000, completions: 999, ollama: 998, selector: 997 });
  const fs = require('fs');
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.version, '0.2.12');
  assert.equal(pkg.contributes.configuration.properties['copilotCredits.statusBarFormat'].default, 'compatto');
  assert.match(ext, /function updateCompactStatusBar[\s\S]*currentProviderStatusBar\.hide\(\);[\s\S]*completionsStatusBar\.hide\(\);[\s\S]*ollamaStatusBar\.hide\(\);/);
  assert.match(ext, /statusBar\.command = 'copilotCredits\.quickMenu'/);
  assert.match(ext, /Dashboard dettaglio e storico[\s\S]*Seleziona provider chat corrente[\s\S]*Seleziona provider autocompletamento[\s\S]*Impostazioni guidate[\s\S]*Aggiorna quota \(refresh\)/);
});

test('Ollama locale vs cloud 0.2.9: plan pro, cloud n/d completions, unknown fallback Copilot', () => {
  const { resolveAiStatusKind, effectiveOllamaCloudPlan } = require('../out/statusProvider');
  const { formatCombinedStatusBar } = require('../out/statusbar');
  const fs = require('fs');

  // Chat locale selezionata/rilevata con ollamaPlan=pro: mai Pro/budget n/d.
  assert.equal(resolveAiStatusKind({ providerMode: 'both', currentProvider: 'ollama-local', currentSource: 'manual', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: false }), 'ollama-local');
  assert.equal(resolveAiStatusKind({ providerMode: 'ollama', currentProvider: 'ollama-local', currentSource: 'chat-participant', ollamaPlan: 'pro' }), 'ollama-local');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '🟢', icon: '🤖', label: 'Ollama locale', percentUsed: null, unlimited: true },
    completions: { circle: '🟠', icon: '⌨', label: 'Copilot Free', percentUsed: 88, used: 1760, entitlement: 2000, trendPercent: 94 },
  }), '🟢🤖Ollama∞ · 🟠⌨Free 88% 1760/2000↗94');

  // Cloud esplicito senza API key/balance: n/d dichiarato, completions resta secondo cerchio.
  assert.equal(resolveAiStatusKind({ providerMode: 'both', currentProvider: 'ollama-cloud', currentSource: 'manual', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: false }), 'ollama-cloud');
  assert.equal(formatCombinedStatusBar({
    ai: { circle: '⚪', icon: '🤖', label: 'Ollama Pro', percentUsed: null, unavailableLabel: 'n/d' },
    completions: { circle: '🟢', icon: '⌨', label: 'Copilot Free', percentUsed: 62, used: 1240, entitlement: 2000, trendPercent: 88 },
  }), '⚪🤖OllamaPro n/d · 🟢⌨Free 62% 1240/2000↗88');

  // Entrambi/unknown o inferenza debole cloud: quota Copilot reale vince su Pro n/d.
  assert.equal(resolveAiStatusKind({ providerMode: 'both', currentProvider: 'unknown', currentSource: 'unknown', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: false }), 'copilot');
  assert.equal(resolveAiStatusKind({ providerMode: 'both', currentProvider: 'ollama-cloud', currentSource: 'inferred-last-model', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: false }), 'copilot');
  assert.equal(resolveAiStatusKind({ providerMode: 'unknown', currentProvider: 'ollama-cloud', currentSource: 'inferred-settings', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: false }), 'copilot');
  // Se cloud ha balance reale, anche inferenza debole puo' mostrarlo.
  assert.equal(resolveAiStatusKind({ providerMode: 'both', currentProvider: 'ollama-cloud', currentSource: 'inferred-last-model', ollamaPlan: 'pro', copilotQuotaAvailable: true, ollamaCloudAvailable: true }), 'ollama-cloud');
  // Modalita' Ollama + piano locale: inferenza settings non diventa cloud.
  assert.equal(resolveAiStatusKind({ providerMode: 'ollama', currentProvider: 'ollama-cloud', currentSource: 'inferred-settings', ollamaPlan: 'local' }), 'ollama-local');
  assert.equal(resolveAiStatusKind({ providerMode: 'ollama', currentProvider: 'unknown', currentSource: 'unknown', ollamaPlan: 'local' }), 'ollama-local');

  // Piano cloud preservato: config local usa ultimo cloud salvato, default Pro.
  assert.equal(effectiveOllamaCloudPlan('pro', 'max'), 'pro');
  assert.equal(effectiveOllamaCloudPlan('local', 'max'), 'max');
  assert.equal(effectiveOllamaCloudPlan('local', null), 'pro');

  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /function ollamaLocalAiSegment[\s\S]*label: label \?\? 'Ollama locale'[\s\S]*unlimited: true/);
  assert.match(ext, /statusBar\.text = '🟢 🤖 Ollama locale ∞'/);
  assert.match(ext, /const shouldShowExtended = aiStatusKind\(context\) !== 'copilot'/);
  assert.match(ext, /selected\.provider === 'ollama-local'[\s\S]*rememberCloudPlan\(context, configuredOllamaPlan\(\)\)/);
  assert.doesNotMatch(ext, /selected\.provider === 'ollama-local'\) await cfg\(\)\.update\('ollamaPlan', 'local'/);
  assert.match(ext, /selected\.provider === 'ollama-cloud'[\s\S]*const restored = effectiveCloudPlan\(context\)/);
});

test('timezone Europe/Rome: reset Copilot UTC convertito e ore lavorative rimanenti', () => {
  const { formatResetRemaining } = require('../out/pacing');
  // 28/12/2026 14:17 Roma (13:17 UTC), reset 1/1/2027 00:00 UTC = 01:00 Roma.
  const p = computePacing({ entitlement: 1500, remaining: 750, now: new Date('2026-12-28T13:17:00Z'), resetAt: '2027-01-01', timeZone: 'Europe/Rome', language: 'it' });
  assert.equal(p.timeZone, 'Europe/Rome');
  assert.match(p.resetLocalLabel, /01\/01\/2027.*01:00/);
  // 28/12 restano 14:17-18 pausa finita = 3,72h; 29,30,31 pieni 8h = 27,72h.
  assert.ok(Math.abs(p.remainingWorkHoursUntilReset - (3 + 43/60 + 24)) < 0.02, String(p.remainingWorkHoursUntilReset));
  assert.match(formatResetRemaining(p), /Europe\/Rome \(UTC\+01:00\).*ore lavorative rimanenti fino al reset/);
});

test('timezone DST: ora legale Roma offset +02 e giorno locale diverso da UTC', () => {
  const { dateKeyInTimeZone, zonedWallToInstant, timeZoneLabel } = require('../out/timezone');
  assert.match(timeZoneLabel('Europe/Rome', new Date('2026-07-01T00:00:00Z')), /UTC\+02:00/);
  assert.match(timeZoneLabel('Europe/Rome', new Date('2026-01-01T00:00:00Z')), /UTC\+01:00/);
  // 31/12 23:30 UTC = 1/1 00:30 Roma: giorno calendario locale 2027-01-01.
  assert.equal(dateKeyInTimeZone(new Date('2026-12-31T23:30:00Z'), 'Europe/Rome'), '2027-01-01');
  // Reset 1/7 00:00 UTC = 02:00 Roma ora legale.
  const p = computePacing({ entitlement: 1500, remaining: 750, now: new Date('2026-06-30T10:00:00Z'), resetAt: '2026-07-01', timeZone: 'Europe/Rome' });
  assert.match(p.resetLocalLabel, /01\/07\/2026.*02:00/);
  // Wall 9:00 nel giorno salto DST 29/3/2026 Roma = 07:00 UTC.
  assert.equal(zonedWallToInstant(2026, 2, 29, 9, 0, 0, 'Europe/Rome').toISOString(), '2026-03-29T07:00:00.000Z');
  // Timezone invalido: sistema dichiarato, nessun crash.
  const bad = computePacing({ entitlement: 1500, remaining: 750, now: new Date('2026-12-28T13:17:00Z'), timeZone: 'Marte/Olympus' });
  assert.equal(bad.timeZoneInvalid, true);
});

test('ore rimanenti cap reset a meta giornata Ollama e permesso', () => {
  const { workHoursBetweenInstants, resolveWorkSchedule } = require('../out/pacing');
  // Lun 28/12/2026 10:00 Roma -> reset 12:00 Roma stesso giorno: 2h.
  const h = workHoursBetweenInstants(new Date('2026-12-28T09:00:00Z'), new Date('2026-12-28T11:00:00Z'), 'Europe/Rome', [1,2,3,4,5], new Set(), {}, {}, 8, resolveWorkSchedule({}), {});
  assert.ok(Math.abs(h - 2) < 0.001);
  // Permesso 4h (dayHours 4): proporzionale, 1h sulle 2.
  const hp = workHoursBetweenInstants(new Date('2026-12-28T09:00:00Z'), new Date('2026-12-28T11:00:00Z'), 'Europe/Rome', [1,2,3,4,5], new Set(), {}, { '2026-12-28': 4 }, 8, resolveWorkSchedule({}), {});
  assert.ok(Math.abs(hp - 1) < 0.001);
});

test('i18n Italiano/English: risoluzione, dizionario completo, dashboard/status EN', () => {
  const { resolveLanguage, t, missingTranslations, formatNumber } = require('../out/i18n');
  assert.equal(resolveLanguage('auto', 'en'), 'en');
  assert.equal(resolveLanguage('auto', 'it'), 'it');
  assert.equal(resolveLanguage('auto', 'fr'), 'it');
  assert.equal(resolveLanguage('en', 'it'), 'en');
  assert.equal(resolveLanguage('it', 'en'), 'it');
  assert.deepEqual(missingTranslations(), []);
  assert.equal(t('en', 'workHoursRemaining'), 'work hours remaining until reset');
  assert.equal(formatNumber('it', 12345.5, 1), '12.345,5');
  assert.equal(formatNumber('en', 12345.5, 1), '12,345.5');
  const { renderDashboard } = require('../out/dashboard');
  const pacing = computePacing({ entitlement: 1500, remaining: 300, now: new Date('2026-12-16T17:00:00Z'), timeZone: 'Europe/Rome', language: 'en' });
  const html = renderDashboard({ view: 'dashboard', planLabel: 'pro', entitlement: 1500, remaining: 300, pacing, resetDate: '2027-01-01', fetchedAt: '2026-12-16T17:00:00Z', stale: false, error: null, series: [], breakdown: null, sampleData: true, language: 'en', timeZone: 'Europe/Rome' });
  assert.ok(html.includes('lang="en"') && html.includes('work hours remaining until reset') && html.includes('Europe/Rome'));
  const { formatStatusBar } = require('../out/statusbar');
  assert.match(formatStatusBar({ circle: '🟢', planLabel: 'pro', monthPercent: 62, todayPercent: 126, trendPercent: 88, language: 'en' }), /today 126%/);
  assert.match(formatStatusBar({ circle: '🟢', planLabel: 'pro', monthPercent: 62, todayPercent: 126, trendPercent: 88, language: 'it' }), /oggi 126%/);
});

test('calendario dropdown pianificazione crediti entrambi colori budget assente completions', () => {
  const { renderCalendarHtml, usageColor, usagePercent } = require('../out/calendar');
  assert.equal(usagePercent(85,100),85); assert.equal(usageColor(85),'#3fb950');
  assert.equal(usageColor(86),'#d29922'); assert.equal(usageColor(95),'#d29922'); assert.equal(usageColor(96),'#f85149'); assert.equal(usageColor(null),'#6e7681');
  const usage={'2026-12-15':{date:'2026-12-15',credits:96,budget:100,completions:120,completionsBudget:100,source:'CSV+SQLite',providerDetails:'Copilot, Ollama',taskDetails:'Debug/sonnet 50'}};
  const html=renderCalendarHtml({year:2026,month0:11,marks:{'2026-12-15':'permesso'},permessoHours:{'2026-12-15':2},workdays:[1,2,3,4,5],summary:null,nonce:'x',isNextMonth:false,view:'both',usage,language:'en',timeZoneLabel:'Europe/Rome'});
  assert.match(html,/Calendar view/); assert.match(html,/Credits consumed/); assert.match(html,/Both/); assert.match(html,/96\.0 credits · 96%/); assert.match(html,/120 completions · 120%/); assert.match(html,/data absent/); assert.match(html,/Copilot, Ollama/); assert.match(html,/Debug\/sonnet/); assert.match(html,/Leave<\/span>/); assert.doesNotMatch(html,/Leave 4h<\/span>/);
});


test('status bar fail-safe visibilita placeholder id nomi errore sanitizzato', () => {
  const fs = require('fs');
  const { STATUS_BAR_IDS, STATUS_BAR_NAMES, STATUS_BAR_PLACEHOLDER, STATUS_BAR_FALLBACK, STATUS_BAR_PRIORITIES, safeStatusBarError } = require('../out/statusbar');
  assert.deepEqual(STATUS_BAR_IDS, {
    main: 'copilotCredits.status.main',
    completions: 'copilotCredits.status.completions',
    ollama: 'copilotCredits.status.ollama',
    selector: 'copilotCredits.status.selector',
  });
  assert.equal(STATUS_BAR_NAMES.main, 'Copilot Credits');
  assert.equal(STATUS_BAR_PLACEHOLDER, '🟢 🤖 Copilot Credits');
  assert.equal(STATUS_BAR_FALLBACK, '⚪ 🤖 Copilot Credits n/d');
  assert.ok(STATUS_BAR_PRIORITIES.main > STATUS_BAR_PRIORITIES.completions);
  const safe = safeStatusBarError(new Error('Bearer abcdefghijklmnopqrstuvwxyz0123456789 token=segreto123'));
  assert.doesNotMatch(safe, /abcdefghijklmnopqrstuvwxyz|segreto123/);
  assert.match(safe, /redacted/);

  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  // Placeholder mostrato in activate prima di DB, cache, update e refresh.
  const activate = ext.slice(ext.indexOf('export function activate'));
  assert.ok(activate.indexOf('statusBar.text = STATUS_BAR_PLACEHOLDER') < activate.indexOf('CreditsDb.open'));
  assert.ok(activate.indexOf('statusBar.show()') < activate.indexOf('updateStatusBar(context);\n  remotePlans'));
  assert.match(ext, /createStatusBarItem\(STATUS_BAR_IDS\.main, vscode\.StatusBarAlignment\.Right, STATUS_BAR_PRIORITIES\.main\)/);
  assert.match(ext, /createStatusBarItem\(STATUS_BAR_IDS\.completions, vscode\.StatusBarAlignment\.Right, STATUS_BAR_PRIORITIES\.completions\)/);
  assert.match(ext, /statusBar\.name = STATUS_BAR_NAMES\.main/);
  // Wrapper fail-safe per compatto ed esteso: errore -> fallback visibile.
  assert.match(ext, /function updateStatusBar\(context: vscode\.ExtensionContext\): void \{\s+try \{\s+updateStatusBarUnsafe\(context\);\s+rerenderOpenPanels\(context\);\s+\/\/ Invariante finale[\s\S]*?statusBar\.show\(\);\s+\} catch \(error\) \{\s+showStatusBarFallback\(error\);/);
  assert.match(ext, /function showStatusBarFallback\(error: unknown\)[\s\S]*statusBar\.text = STATUS_BAR_FALLBACK[\s\S]*safeStatusBarError\(error\)[\s\S]*statusBar\.show\(\)/);
  assert.doesNotMatch(ext, /statusBar\.hide\(\)/);
});


test('status compatto budget massimo 48 caratteri casi reali e peggiori', () => {
  const { formatCombinedStatusBar, visibleStatusLength, COMPACT_STATUS_MAX_CHARS } = require('../out/statusbar');
  const cases = [
    [{ circle:'🟢',icon:'🤖',label:'Free',percentUsed:4,used:8,entitlement:200,trendPercent:12 },{ circle:'🟠',icon:'⌨',label:'',percentUsed:62,used:1240,entitlement:2000,trendPercent:88 }],
    [{ circle:'🟢',icon:'🤖',label:'Pro',percentUsed:62,used:930,entitlement:1500,trendPercent:88 },{ circle:'🟢',icon:'⌨',label:'',percentUsed:null,unlimited:true }],
    [{ circle:'🟢',icon:'🤖',label:'Ollama locale',percentUsed:null,unlimited:true },{ circle:'🟠',icon:'⌨',label:'Copilot Free',percentUsed:88,used:1760,entitlement:2000,trendPercent:94 }],
    [{ circle:'🟢',icon:'🤖',label:'Ollama Pro',percentUsed:42,usedLabel:'$25.20/$60.00',trendPercent:70 },{ circle:'🟠',icon:'⌨',label:'Copilot Free',percentUsed:88,used:1760,entitlement:2000,trendPercent:94 }],
    [{ circle:'🔴',icon:'🤖',label:'Copilot Max',percentUsed:100,used:20000,entitlement:20000,trendPercent:100,exhaustionShort:'28/12' },{ circle:'🔴',icon:'⌨',label:'Copilot Free',percentUsed:100,used:2000,entitlement:2000,trendPercent:100,exhaustionShort:'28/12' }],
    [{ circle:'🔴',icon:'🤖',label:'Ollama Pay as you go',percentUsed:100,usedLabel:'$300.00/$300.00',trendPercent:100,exhaustionShort:'28/12' },{ circle:'🔴',icon:'⌨',label:'Copilot Enterprise',percentUsed:100,used:3900,entitlement:3900,trendPercent:100,exhaustionShort:'28/12' }],
  ];
  for (const [ai, completions] of cases) {
    const text = formatCombinedStatusBar({ ai, completions, locked: true });
    assert.ok(visibleStatusLength(text) <= COMPACT_STATUS_MAX_CHARS, `${visibleStatusLength(text)} ${text}`);
    assert.match(text, /🤖/); assert.match(text, /⌨/);
  }
  assert.equal(formatCombinedStatusBar({ ai: cases[0][0], completions: cases[0][1] }), '🟢🤖Free 4% 8/200↗12 · 🟠⌨62% 1240/2000↗88');
  assert.equal(formatCombinedStatusBar({ ai: cases[2][0], completions: cases[2][1] }), '🟢🤖Ollama∞ · 🟠⌨Free 88% 1760/2000↗94');
});


test('brand 60s Tech icona activity bar hover tooltip azioni', () => {
  const fs = require('fs');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.icon, 'media/icon.png');
  assert.ok(fs.statSync('media/icon.png').size > 10000);
  assert.ok(fs.readFileSync('media/activity.svg', 'utf8').includes('>60</text>'));
  const container = pkg.contributes.viewsContainers.activitybar[0];
  assert.deepEqual(container, { id: 'copilotCredits', title: '60s Tech Credits', icon: 'media/activity.svg' });
  assert.equal(pkg.contributes.views.copilotCredits[0].id, 'copilotCredits.actions');
  assert.equal(pkg.contributes.views.copilotCredits[0].contextualTitle, '60s Tech Credits');
  assert.match(pkg.contributes.viewsWelcome[0].contents, /60s Tech Credits[\s\S]*command:copilotCredits\.openDashboard[\s\S]*command:copilotCredits\.openSettings[\s\S]*command:copilotCredits\.openCalendar/);
  const { brandTooltipMarkdown, BRAND_LOGO_DATA_URI } = require('../out/statusbar');
  assert.match(BRAND_LOGO_DATA_URI, /^data:image\/svg\+xml;base64,/);
  const hover = brandTooltipMarkdown('AI <b>Free</b>\nCompletions & trend');
  assert.match(hover, /<img src="data:image\/svg\+xml;base64,[^"]+" width="42" height="42" alt="60s Tech"> \*\*60s Tech Credits\*\*/);
  assert.match(hover, /AI &lt;b&gt;Free&lt;\/b&gt;<br>Completions &amp; trend/);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /new vscode\.MarkdownString\(brandTooltipMarkdown\(details\)\)[\s\S]*md\.supportHtml = true;[\s\S]*md\.isTrusted = false;[\s\S]*statusBar\.tooltip = md;/);
  assert.match(ext, /class BrandActionsProvider[\s\S]*Dashboard[\s\S]*Impostazioni[\s\S]*Calendario/);
  assert.match(ext, /registerTreeDataProvider\('copilotCredits\.actions', new BrandActionsProvider\(\)\)/);
  assert.doesNotMatch(ext, /statusBar\.hide\(\)/);
});


test('0.2.11 provider stale: participant/manual/last altra chat non vincono su Copilot', () => {
  const fs = require('fs');
  const { chatTabIdentity, associateSessionProvider, resolveSessionProvider } = require('../out/sessionProvider');
  const { resolveAiStatusKind } = require('../out/statusProvider');
  const now = new Date('2026-12-28T18:00:00Z');
  const copilotTab = chatTabIdentity({ label: 'Chat Copilot', viewType: 'chat' });
  const ollamaTab = chatTabIdentity({ label: 'Chat Ollama', viewType: 'chat' });
  const oldParticipant = { provider: 'ollama-cloud', model: 'glm:cloud', source: 'chat-participant', updatedAt: '2026-12-28T10:00:00Z', sessionKey: ollamaTab.key };
  // Participant vecchio/altra tab + quota Copilot -> Copilot.
  assert.equal(resolveSessionProvider({ activeTab: copilotTab, participant: oldParticipant, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  assert.equal(resolveSessionProvider({ activeTab: null, participant: { ...oldParticipant, sessionKey: null }, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  // Manuale Copilot stessa chat vince participant Ollama stale.
  const manualCopilot = { provider: 'copilot', model: 'Copilot', source: 'manual', updatedAt: now.toISOString(), sessionKey: copilotTab.key };
  assert.equal(resolveSessionProvider({ activeTab: copilotTab, manual: manualCopilot, participant: oldParticipant, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  // Manuale/last Ollama legacy globale non vince su tab diversa.
  assert.equal(resolveSessionProvider({ activeTab: copilotTab, manual: { provider: 'ollama-cloud', source: 'manual', updatedAt: now.toISOString() }, lastUsed: oldParticipant, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  // Modalita' Copilot forza Copilot anche con associazione Ollama stessa tab.
  let map = associateSessionProvider({}, copilotTab, { provider: 'ollama-cloud', source: 'manual', updatedAt: now.toISOString() });
  assert.equal(resolveSessionProvider({ activeTab: copilotTab, associations: map, providerMode: 'copilot', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  assert.equal(resolveAiStatusKind({ providerMode: 'copilot', currentProvider: 'ollama-cloud', currentSource: 'manual', copilotQuotaAvailable: true }), 'copilot');
  // Both/unknown + quota Copilot -> Copilot, mai Ollama Pro n/d.
  assert.equal(resolveSessionProvider({ activeTab: copilotTab, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'copilot');
  // Ollama esplicito recente/manual stessa chat resta Ollama.
  map = associateSessionProvider({}, ollamaTab, { provider: 'ollama-cloud', source: 'manual', updatedAt: now.toISOString() });
  assert.equal(resolveSessionProvider({ activeTab: ollamaTab, associations: map, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'ollama-cloud');
  const recentParticipant = { provider: 'ollama-cloud', source: 'chat-participant', updatedAt: '2026-12-28T17:50:00Z', sessionKey: ollamaTab.key };
  assert.equal(resolveSessionProvider({ activeTab: ollamaTab, participant: recentParticipant, providerMode: 'both', copilotQuotaAvailable: true, now }).current.provider, 'ollama-cloud');
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /resetChatProviderAssociations/);
  assert.match(ext, /Reset associazioni provider/);
  assert.match(ext, /selected\.sessionKey = tab\?\.isChatLike \? tab\.key : null/);
});

test('0.2.11 calendario oggi: baseline, primo snapshot, non attribuiti, timezone Roma', () => {
  const fs = require('fs');
  const { deltaOnDay } = require('../out/snapshots');
  const { aggregateDays } = require('../out/history');
  const { renderCalendarHtml } = require('../out/calendar');
  const tz = 'Europe/Rome';
  // Primo snapshot oggi: usato mese 8, delta rilevato 0 + 8 non attribuiti.
  let d = deltaOnDay([{ at: '2026-12-28T17:00:00Z', remaining: 192, entitlement: 200 }], '2026-12-28', tz);
  assert.deepEqual([d.credits, d.unattributedCredits, d.lowerBound, d.estimated], [0, 8, true, true]);
  // Snapshot ieri remaining 200, oggi 192 -> oggi 8 con baseline.
  d = deltaOnDay([
    { at: '2026-12-27T17:00:00Z', remaining: 200, entitlement: 200 },
    { at: '2026-12-28T17:00:00Z', remaining: 192, entitlement: 200 },
  ], '2026-12-28', tz);
  assert.deepEqual([d.credits, d.unattributedCredits, d.lowerBound, d.estimated], [8, 0, false, false]);
  // Primo oggi 192 poi 190 -> oggi >=2 stimato + 8 non attribuiti.
  d = deltaOnDay([
    { at: '2026-12-28T09:00:00Z', remaining: 192, entitlement: 200 },
    { at: '2026-12-28T17:00:00Z', remaining: 190, entitlement: 200 },
  ], '2026-12-28', tz);
  assert.deepEqual([d.credits, d.unattributedCredits, d.lowerBound, d.estimated], [2, 8, true, true]);
  // Timezone: 23:30Z = 00:30 Roma giorno successivo.
  const days = aggregateDays([{ at: '2026-12-28T23:30:00Z', remaining: 192, entitlement: 200 }], tz);
  assert.equal(days[0].day, '2026-12-29'); assert.equal(days[0].unattributedCredits, 8);
  const html = renderCalendarHtml({ year: 2026, month0: 11, marks: {}, workdays: [1,2,3,4,5], summary: null, nonce: 'x', isNextMonth: false, view: 'credits', usage: { '2026-12-28': { date: '2026-12-28', credits: 2, budget: 10, estimated: true, lowerBound: true, unattributedCredits: 8, source: 'snapshot delta' } } });
  assert.match(html, /≥2,0 crediti/);
  assert.match(html, /\+8,0 non attribuiti prima del primo snapshot/);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  const db = fs.readFileSync('src/db.ts', 'utf8');
  assert.match(ext, /deltaOnDay\(pruned, todayKey\(\), uiTimeZone\(\)\)/);
  assert.match(ext, /usedOnDay\(snaps, todayKey\(\), uiTimeZone\(\)\)/);
  assert.match(db, /used_delta=MAX\(daily_usage\.used_delta, excluded\.used_delta\)/);
});

test('0.2.11 refresh aggiorna calendario/dashboard aperti senza perdere vista/mese', () => {
  const fs = require('fs');
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /function openCalendar\(context: vscode\.ExtensionContext, refreshQuota = true\)/);
  assert.match(ext, /if \(refreshQuota\) void refresh\(context\);/);
  assert.match(ext, /function rerenderOpenPanels[\s\S]*if \(calendarPanel\) renderCalendarPanel\(context\);[\s\S]*for \(const \[view, panel\] of panels\) renderDashboardPanel\(context, view, panel\);/);
  assert.match(ext, /function updateStatusBar[\s\S]*updateStatusBarUnsafe\(context\);\s*rerenderOpenPanels\(context\);/);
  assert.match(ext, /calendarOffset/);
  assert.match(ext, /copilotCredits\.calendarView/);
});

test('0.2.12 attribuzione stimata delta refresh modello noto/sconosciuto/reset', () => {
  const { buildEstimatedAttribution, refreshDeltaCredits } = require('../out/modelAttribution');
  const prev = { at: '2026-12-28T17:00:00Z', remaining: 192, entitlement: 200, resetDate: '2027-01-01' };
  const curr = { at: '2026-12-28T17:15:00Z', remaining: 190, entitlement: 200, resetDate: '2027-01-01' };
  const known = buildEstimatedAttribution({ prev, curr, current: { provider: 'copilot', model: 'Claude Sonnet 4.5', source: 'chat-participant' }, sessionCategory: 'Debug', timeZone: 'Europe/Rome' });
  assert.deepEqual([known.credits, known.model, known.task, known.date, known.source], [2, 'Claude Sonnet 4.5', 'Debug', '2026-12-28', 'stima-delta-refresh']);
  const unknown = buildEstimatedAttribution({ prev, curr, current: { provider: 'unknown', model: '' }, timeZone: 'Europe/Rome' });
  assert.deepEqual([unknown.model, unknown.task], ['Non classificato', 'Altro/Non classificato']);
  const ollamaChat = buildEstimatedAttribution({ prev, curr, current: { provider: 'ollama-local', model: 'qwen3:8b' }, timeZone: 'Europe/Rome' });
  assert.equal(ollamaChat.model, 'Non classificato');
  // Reset / entitlement change / primo snapshot / delta zero: nessuna attribuzione inventata.
  assert.equal(refreshDeltaCredits(prev, { ...curr, remaining: 200 }), null);
  assert.equal(refreshDeltaCredits(prev, { ...curr, resetDate: '2027-02-01' }), null);
  assert.equal(refreshDeltaCredits(prev, { ...curr, entitlement: 1500, remaining: 1490 }), null);
  assert.equal(refreshDeltaCredits(null, curr), null);
  assert.equal(refreshDeltaCredits(prev, { ...curr, remaining: 192 }), null);
});

test('0.2.12 SQLite stime dedupe, CSV/API riconciliano senza doppio conteggio', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { CreditsDb } = require('../out/db');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-0212-'));
  const db = await CreditsDb.open(path.join(dir, 'test.sqlite'));
  const est = { date: '2026-12-28', month: '2026-12', timestamp: '2026-12-28T17:15:00Z', model: 'Claude Sonnet 4.5', task: 'Debug', credits: 2, classificationSource: 'manual', attributionKey: 'k1' };
  assert.equal(db.insertEstimatedBreakdown(est), true);
  assert.equal(db.insertEstimatedBreakdown(est), false);
  assert.equal(db.breakdownRows('copilot', '2026-12').length, 1);
  // CSV ufficiale stessa data sostituisce stima: totale 8, non 10.
  const csv = 'date,model,task,credits\n2026-12-28,GPT-5,Programmazione,8\n';
  const rows = [{ date: '2026-12-28', model: 'GPT-5', task: 'Programmazione', credits: 8, classificationSource: 'csv' }];
  assert.equal(db.importBreakdown(rows, csv, new Date('2026-12-28T18:00:00Z')).imported, true);
  let live = db.breakdownRows('copilot', '2026-12');
  assert.deepEqual(live.map((r) => [r.model, r.credits, r.source]), [['GPT-5', 8, 'csv-import']]);
  assert.equal(db.dailyUsage('copilot').find((d) => d.day === '2026-12-28').credits, 8);
  // Reimport stesso file dedupe hash.
  assert.equal(db.importBreakdown(rows, csv, new Date('2026-12-28T18:00:00Z')).imported, false);
  // API ufficiale sostituisce CSV/stime data coperta, totale non duplicato.
  db.replaceOfficialApiBreakdown('2026-12', [{ date: '2026-12-28', model: 'GPT-5', task: 'Altro/Non classificato', credits: 9, inputTokens: 300, outputTokens: 120, cacheTokens: 100 }], new Date('2026-12-28T19:00:00Z'));
  live = db.breakdownRows('copilot', '2026-12');
  assert.deepEqual(live.map((r) => [r.model, r.credits, r.source]), [['GPT-5', 9, 'github-api-ufficiale']]);
  assert.equal(db.dailyUsage('copilot').find((d) => d.day === '2026-12-28').credits, 9);
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('0.2.12 sync ufficiale mock API, 403 e vuoto dichiarati', async () => {
  const { fetchOfficialAiUsage, parseAiCreditUsage } = require('../out/githubUsage');
  const item = { product: 'Copilot AI Credits', sku: 'AI Credit', model: 'GPT-5', unitType: 'ai-credits', grossQuantity: 100, grossAmount: 1, netQuantity: 0, netAmount: 0, tokenInput: 300, tokenOutput: 120, tokenCacheRead: 80, tokenCacheWrite: 20 };
  assert.deepEqual(parseAiCreditUsage({ usageItems: [item] }, '2026-12-28').map((r) => [r.model, r.credits, r.inputTokens, r.cacheTokens]), [['GPT-5', 100, 300, 100]]);
  const seen = [];
  const okFetch = async (url, init) => {
    seen.push([url, init.headers['X-GitHub-Api-Version']]);
    if (url.endsWith('/user')) return { ok: true, status: 200, json: async () => ({ login: 'christian' }) };
    if (url.includes('day=28')) return { ok: true, status: 200, json: async () => ({ usageItems: [item] }) };
    if (url.includes('day=')) return { ok: true, status: 200, json: async () => ({ usageItems: [] }) };
    return { ok: true, status: 200, json: async () => ({ usageItems: [item] }) };
  };
  const ok = await fetchOfficialAiUsage({ token: 'test-token', now: new Date(2026, 11, 28), fetchFn: okFetch });
  assert.equal(ok.status, 'ok'); assert.equal(ok.rows.length, 1); assert.equal(ok.rows[0].date, '2026-12-28');
  assert.ok(seen.every(([, v]) => v === '2026-03-10'));
  assert.ok(seen.some(([u]) => u.includes('/users/christian/settings/billing/ai_credit/usage?year=2026&month=12')));
  const forbidden = await fetchOfficialAiUsage({ token: 'x', now: new Date(2026, 11, 28), fetchFn: async (url) => url.endsWith('/user')
    ? { ok: true, status: 200, json: async () => ({ login: 'christian' }) }
    : { ok: false, status: 403, json: async () => ({ message: 'forbidden' }) } });
  assert.equal(forbidden.status, 'forbidden'); assert.match(forbidden.message, /Plan \(read\)|Free/);
  const empty = await fetchOfficialAiUsage({ token: 'x', now: new Date(2026, 11, 28), fetchFn: async (url) => url.endsWith('/user')
    ? { ok: true, status: 200, json: async () => ({ login: 'christian' }) }
    : { ok: true, status: 200, json: async () => ({ usageItems: [] }) } });
  assert.equal(empty.status, 'empty'); assert.match(empty.message, /vuoto|Free/);
});

test('0.2.12 dashboard Modelli live stimato/ufficiale, istruzioni CSV e sync', () => {
  const fs = require('fs');
  const { breakdownFromRows } = require('../out/csv');
  const { renderDashboard } = require('../out/dashboard');
  const { computePacing } = require('../out/pacing');
  const breakdown = breakdownFromRows([
    { date: '2026-12-28', model: 'Claude Sonnet 4.5', task: 'Debug', credits: 2, sourceKind: 'estimated', timestamp: '2026-12-28T17:15:00Z' },
    { date: '2026-12-27', model: 'GPT-5', task: 'Altro/Non classificato', credits: 8, sourceKind: 'official', timestamp: '2026-12-28T18:00:00Z' },
  ], 'live');
  assert.deepEqual([breakdown.estimatedCredits, breakdown.officialCredits, breakdown.updatedAt], [2, 8, '2026-12-28T18:00:00Z']);
  const html = renderDashboard({
    view: 'models', planLabel: 'Free', entitlement: 200, remaining: 190,
    pacing: computePacing({ entitlement: 200, remaining: 190, now: new Date(2026, 11, 28, 18) }),
    resetDate: '2027-01-01', fetchedAt: '2026-12-28T17:15:00Z', stale: false, error: null,
    series: [], breakdown, sampleData: false, officialSyncStatus: 'Endpoint ufficiale vuoto Free: fallback stima delta.',
  });
  assert.match(html, /stimato \(delta refresh\) 2\.0 crediti/);
  assert.match(html, /ufficiale \(CSV GitHub\) 8\.0 crediti/);
  assert.match(html, /ultimo aggiornamento breakdown/);
  assert.match(html, /Settings &gt; Billing/);
  assert.match(html, /AI usage/);
  assert.match(html, /Get usage report/);
  assert.match(html, /Email me the report/);
  assert.match(html, /max 31 giorni/);
  assert.match(html, /valido 24h/);
  assert.match(html, /command:copilotCredits\.importCsv/);
  assert.match(html, /command:copilotCredits\.syncOfficialUsage/);
  assert.match(html, /command:copilotCredits\.setGitHubPat/);
  assert.match(html, /assente per Free/);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /liveCopilotBreakdown\(context\)/);
  assert.match(ext, /syncOfficialUsage\(context\)\.then\(\(\) => updateStatusBar\(context\)\)/);
  assert.match(ext, /GITHUB_PAT_SECRET_KEY/);
  assert.doesNotMatch(ext, /cfg\(\)\.update\('githubPat'/);
});

test('0.2.12 coerenza calendario 11.1 usati, oggi >=0.0, non attribuiti 11.1', () => {
  const { monthAttribution, deltaOnDay } = require('../out/snapshots');
  const { renderCalendarHtml } = require('../out/calendar');
  // Primo snapshot remaining 188.9/200: delta oggi 0, usati mese 11.1.
  let d = deltaOnDay([{ at: '2026-12-28T17:00:00Z', remaining: 188.9, entitlement: 200 }], '2026-12-28', 'Europe/Rome');
  assert.equal(d.credits, 0); assert.ok(Math.abs(d.unattributedCredits - 11.1) < 1e-9);
  let a = monthAttribution({ usedMonth: 11.1, attributedDays: 0, todayDetected: 0, month: '2026-12' });
  assert.deepEqual([a.usedMonth, a.todayDetected, a.unattributedCredits], [11.1, 0, 11.1]);
  // Poi remaining 186.9: oggi >=2.0, non attribuiti 9.1.
  d = deltaOnDay([
    { at: '2026-12-28T17:00:00Z', remaining: 188.9, entitlement: 200 },
    { at: '2026-12-28T17:15:00Z', remaining: 186.9, entitlement: 200 },
  ], '2026-12-28', 'Europe/Rome');
  assert.equal(d.credits, 2);
  // Formula somma esatta: usati 13.1 - attribuiti noti 2 = 11.1 da ripartire
  // (i 2 rilevati oggi sono aggiuntivi rispetto agli 11.1 pre-snapshot).
  a = monthAttribution({ usedMonth: 13.1, attributedDays: 2, todayDetected: 2, month: '2026-12' });
  assert.ok(Math.abs(a.unattributedCredits - 11.1) < 1e-9);
  const html = renderCalendarHtml({ year: 2026, month0: 11, marks: {}, workdays: [1,2,3,4,5], nonce: 'x', isNextMonth: false, view: 'credits',
    summary: { monthUsedCredits: 11.1, todayDetectedCredits: 0, todayCredits: 0, unattributedCredits: 0, distributedCredits: 11.1, attributionMode: 'worked-absent', manualAttributionCredits: 0, periodWorkdays: 22, dailyBudgetBase: 9.1, avgPerWorkdayElapsed: 0, projectedPercent: 5.6, exhaustionText: null },
    usage: { '2026-12-28': { date: '2026-12-28', credits: 0, budget: 9.1, estimated: true, lowerBound: true, unattributedCredits: 11.1, source: 'snapshot delta' } } });
  assert.match(html, /usati mese 11,1/);
  assert.match(html, /rilevati oggi 0,0/);
  assert.match(html, /non attribuiti 0,0/);
  assert.match(html, /Giorni lavorati senza dato/);
  assert.match(html, /Data installazione/);
  assert.match(html, /Attribuisci a oggi/);
  assert.match(html, /attributeUnattributedToday/);
});

test('0.2.12 attribuisci a oggi 11.1, refresh somma delta, annulla, persistenza SQLite', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { monthAttribution } = require('../out/snapshots');
  const { renderCalendarHtml } = require('../out/calendar');
  const { CreditsDb } = require('../out/db');
  // Dopo scelta: oggi=11.1 unattributed=0.
  let a = monthAttribution({ usedMonth: 11.1, attributedDays: 0, todayDetected: 0, manualAttribution: 11.1, month: '2026-12' });
  assert.deepEqual([a.todayCredits, a.unattributedCredits], [11.1, 0]);
  // Refresh delta 2 (used 13.1, detected 2): oggi 13.1, nessun duplicato.
  a = monthAttribution({ usedMonth: 13.1, attributedDays: 2, todayDetected: 2, manualAttribution: 11.1, month: '2026-12' });
  assert.ok(Math.abs(a.todayCredits - 13.1) < 1e-9); assert.equal(a.unattributedCredits, 0);
  // Se CSV/API attribuiscono poi 11.1 a giorni reali, manuale si azzera.
  a = monthAttribution({ usedMonth: 13.1, attributedDays: 13.1, todayDetected: 2, manualAttribution: 11.1, month: '2026-12' });
  assert.deepEqual([a.manualAttribution, a.todayCredits, a.unattributedCredits], [0, 2, 0]);
  const html = renderCalendarHtml({ year: 2026, month0: 11, marks: {}, workdays: [1,2,3,4,5], nonce: 'x', isNextMonth: false, view: 'credits',
    summary: { monthUsedCredits: 11.1, todayDetectedCredits: 0, todayCredits: 11.1, unattributedCredits: 0, manualAttributionCredits: 11.1, periodWorkdays: 22, dailyBudgetBase: 9.1, avgPerWorkdayElapsed: 0, projectedPercent: 5.6, exhaustionText: null },
    usage: { '2026-12-28': { date: '2026-12-28', credits: 11.1, budget: 9.1, estimated: true, lowerBound: false, unattributedCredits: 0, source: 'snapshot delta+attribuzione manuale stimata a oggi' } } });
  assert.match(html, /attribuiti manualmente a oggi \(stimato\/manuale\) 11,1/);
  assert.match(html, /Annulla attribuzione a oggi/);
  assert.match(html, /undoAttributionToday/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-manual-'));
  const db = await CreditsDb.open(path.join(dir, 'test.sqlite'));
  db.saveManualAttribution('2026-12-28', 11.1);
  assert.equal(db.manualAttribution('2026-12-28'), 11.1);
  db.saveManualAttribution('2026-12-28', null);
  assert.equal(db.manualAttribution('2026-12-28'), 0);
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(ext, /attributeUnattributedToday[\s\S]*showWarningMessage[\s\S]*Attribuisci a oggi/);
  assert.match(ext, /MANUAL_ATTRIBUTION_KEY/);
  assert.match(ext, /saveManualAttribution\(todayKey\(\), totalManual\)/);
  assert.match(ext, /rerenderOpenPanels\(context\)/);
});

test('0.2.12 ripartizione non attribuiti giorni assenti pesi ore esclusioni somma esatta', () => {
  const fs = require('fs');
  const { distributeUnattributed } = require('../out/snapshots');
  const { dayWorkHoursMap } = require('../out/calendar');
  // 11.1 su 3 giorni assenti pesi 8/8/4 (permesso 4h): somma esatta 11.1.
  const dist = distributeUnattributed(11.1, [
    { date: '2026-12-21', weight: 8 }, { date: '2026-12-22', weight: 8 }, { date: '2026-12-23', weight: 4 },
  ]);
  assert.ok(Math.abs(Object.values(dist).reduce((a, b) => a + b, 0) - 11.1) < 1e-9);
  assert.ok(Math.abs(dist['2026-12-21'] - 4.44) < 1e-9);
  assert.ok(Math.abs(dist['2026-12-23'] - 2.22) < 1e-9);
  // Esclusioni: weekend/festivo/ferie peso 0, permesso proporzionale.
  const hours = dayWorkHoursMap({
    marks: { '2026-12-24': 'ferie', '2026-12-25': 'festivita', '2026-12-28': 'permesso' },
    permessoHours: { '2026-12-28': 4 }, schedules: {}, standardHours: 8,
    workdays: [1,2,3,4,5], holidays: ['2026-12-25'],
    from: new Date(2026, 11, 24), to: new Date(2026, 11, 28),
  });
  assert.equal(hours['2026-12-28'], 4);
  const eligible = distributeUnattributed(11.1, [
    { date: '2026-12-24', weight: 0 }, { date: '2026-12-25', weight: 0 },
    { date: '2026-12-26', weight: 0 }, { date: '2026-12-28', weight: hours['2026-12-28'] },
  ]);
  assert.deepEqual(Object.keys(eligible), ['2026-12-28']);
  assert.equal(eligible['2026-12-28'], 11.1);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  const cal = fs.readFileSync('src/calendar.ts', 'utf8');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.match(ext, /worked-absent/); assert.match(ext, /installation-date/);
  assert.match(ext, /stimato · dato assente/);
  assert.match(ext, /unattributedAttributionMode/);
  assert.match(cal, /Giorni lavorati senza dato/);
  assert.match(cal, /Data installazione/);
  assert.equal(pkg.contributes.configuration.properties['copilotCredits.unattributedAttributionMode'].default, 'worked-absent');
});
