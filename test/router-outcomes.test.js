// Test esiti task Router 0.3.0: modello puro, aggregazioni, A/B, SQLite.
// Dati mock dichiarati: nessun account reale, nessun prompt/codice nei dati.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  ROUTER_OUTCOME_MIN_SAMPLE, validateRouterOutcome, normalizeRouterOutcome,
  aggregateRouterOutcomes, compareRouterAB, formatRouterOutcomeCell,
  formatRouterABComparison, formatCredits, formatRatePercent,
} = require('../out/routerOutcomes');

function task(overrides = {}) {
  return {
    provider: 'copilot', plan: 'pro', category: 'Debug', tier: 'versatile',
    model: 'GPT-6.1 Terra', attempts: 1, success: true, regression: false,
    credits: 2, timestamp: '2026-12-29T10:00:00.000Z', source: 'manual',
    ...overrides,
  };
}
function tasks(n, overrides = {}) {
  return Array.from({ length: n }, () => task(overrides));
}

test('normalizzazione: alias whitelist, categoria canonica, campi extra scartati (privacy)', () => {
  const outcome = normalizeRouterOutcome({
    provider: 'GitHub Copilot', plan: 'Pro+', category: 'debug', tier: 'premium',
    model: '  Claude   Sonnet 5.6 ', success: true, escalated: true,
    credits: 8, source: 'a/b', timestamp: '2026-12-29T10:00:00Z',
    prompt: 'SEGRETO-PROMPT', code: 'SEGRETO-CODICE', apiKey: 'SEGRETO-CHIAVE',
  });
  assert.equal(outcome.provider, 'copilot');
  assert.equal(outcome.plan, 'proPlus');
  assert.equal(outcome.category, 'Debug');
  assert.equal(outcome.tier, 'powerful');
  assert.equal(outcome.model, 'Claude Sonnet 5.6');
  assert.equal(outcome.escalationCount, 1);
  assert.equal(outcome.attempts, 2); // default: escalation + tentativo iniziale
  assert.equal(outcome.source, 'ab-test');
  assert.deepEqual(Object.keys(outcome).sort(), [
    'attempts', 'category', 'credits', 'durationMs', 'escalated', 'escalationCount',
    'model', 'plan', 'provider', 'regression', 'source', 'success', 'tier', 'timestamp',
  ]);
  assert.ok(!JSON.stringify(outcome).includes('SEGRETO'));
});

test('normalizzazione: ignoti in unknown/Auto, mai testo libero', () => {
  const free = normalizeRouterOutcome({ provider: 'altro', plan: 'piano inventato', tier: 'auto', success: false });
  assert.equal(free.provider, 'unknown');
  assert.equal(free.plan, 'unknown');
  assert.equal(free.model, 'Auto'); // Free: auto model selection, nessun nome forzato
  assert.equal(free.category, 'Altro/Non classificato');
  assert.equal(free.credits, null); // ignoti, non zero
  assert.equal(free.regression, null); // non dichiarato
});

test('validazione: successo obbligatorio, conteggi coerenti, crediti non negativi', () => {
  assert.equal(validateRouterOutcome({}).ok, false);
  assert.match(validateRouterOutcome({}).errors.join(' '), /success obbligatorio/);
  assert.equal(validateRouterOutcome(task({ attempts: 1, escalationCount: 1 })).ok, false);
  assert.equal(validateRouterOutcome(task({ escalated: false, escalationCount: 1, attempts: 2 })).ok, false);
  assert.equal(validateRouterOutcome(task({ credits: -1 })).ok, false);
  assert.equal(validateRouterOutcome(task({ credits: NaN })).ok, false);
  assert.equal(validateRouterOutcome(task({ durationMs: -5 })).ok, false);
  assert.equal(validateRouterOutcome(task({ timestamp: 'non-una-data' })).ok, false);
  assert.equal(validateRouterOutcome(task({ attempts: 1.5 })).ok, false);
  assert.equal(validateRouterOutcome(task()).ok, true);
});

test('aggregazione: costo/task riuscito include tentativi falliti ed escalation', () => {
  const rows = [
    ...tasks(6, { credits: 2 }), // successi diretti
    ...tasks(2, { attempts: 2, escalationCount: 1, credits: 8 }), // successi dopo escalation
    ...tasks(2, { attempts: 2, escalationCount: 1, credits: 8, success: false }), // falliti
  ];
  const { total, cells, skippedRows } = aggregateRouterOutcomes(rows);
  assert.equal(skippedRows, 0);
  assert.equal(cells.length, 1);
  const cell = cells[0];
  assert.equal(cell.tasks, 10);
  assert.equal(cell.attempts, 14);
  assert.equal(cell.successes, 8);
  assert.equal(cell.successRate, 0.8);
  assert.equal(cell.escalationRate, 0.4);
  assert.equal(cell.totalCredits, 44); // 6*2 + 2*8 + 2*8: falliti inclusi
  assert.equal(cell.costPerSuccessfulTask, 44 / 8);
  assert.equal(cell.costPerTask, 4.4);
  assert.equal(cell.sampleSufficient, true);
  assert.equal(total.costPerSuccessfulTask, 44 / 8);
});

test('aggregazione: crediti ignoti -> costo null dichiarato, non sottostimato', () => {
  const rows = [...tasks(9), task({ credits: null })];
  const cell = aggregateRouterOutcomes(rows).cells[0];
  assert.equal(cell.creditsKnownTasks, 9);
  assert.equal(cell.creditsCoverage, 0.9);
  assert.equal(cell.costPerSuccessfulTask, null);
  assert.equal(cell.costPerTask, null);
  assert.match(formatRouterOutcomeCell(cell), /n\.d\. crediti\/task riuscito/);
});

test('campione minimo 10: sotto soglia nessuna sufficienza, soglia configurabile', () => {
  assert.equal(ROUTER_OUTCOME_MIN_SAMPLE, 10);
  const nine = aggregateRouterOutcomes(tasks(9)).cells[0];
  assert.equal(nine.sampleSufficient, false);
  assert.match(formatRouterOutcomeCell(nine), /campione insufficiente \(9\/10 task\)/);
  assert.equal(aggregateRouterOutcomes(tasks(9), { minSample: 5 }).cells[0].sampleSufficient, true);
  // righe invalide contate, mai aggregate in silenzio
  const mixed = aggregateRouterOutcomes([...tasks(3), { credits: 1 }]);
  assert.equal(mixed.skippedRows, 1);
  assert.equal(mixed.total.tasks, 3);
});

test('aggregazione: celle separate per tier/modello, groupBy categoria', () => {
  const rows = [
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1 }),
    ...tasks(10, { credits: 4 }),
    ...tasks(5, { category: 'Planning', credits: 1 }),
  ];
  const { cells } = aggregateRouterOutcomes(rows);
  assert.equal(cells.length, 3);
  assert.equal(cells[0].category, 'Debug'); // ordinate per categoria, poi costo
  assert.equal(cells[0].model, 'MAI Code 2 Flash');
  const byCategory = aggregateRouterOutcomes(rows, { groupBy: ['category'] });
  assert.equal(byCategory.cells.length, 2);
  assert.equal(byCategory.cells.find((c) => c.category === 'Debug').tasks, 20);
  assert.equal(byCategory.cells.find((c) => c.category === 'Debug').model, null);
});

test('A/B: raccomanda il piu economico con campione, successi e regressioni ok', () => {
  const rows = [
    // A lightweight: 12 task, 11 successi, 1 regressione, crediti totali 24
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 2 }),
    task({ tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 2, regression: true }),
    task({ tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 2, success: false }),
    // B versatile: 11 task, 10 successi, 1 regressione, crediti totali 66
    ...tasks(9, { credits: 6 }),
    task({ credits: 6, regression: true }),
    task({ credits: 6, success: false }),
  ];
  const cmp = compareRouterAB(rows, {
    category: 'Debug',
    a: { tier: 'lightweight' }, b: { tier: 'versatile' },
  });
  assert.equal(cmp.sufficientSample, true);
  assert.equal(cmp.a.costPerSuccessfulTask, 24 / 11);
  assert.equal(cmp.b.costPerSuccessfulTask, 66 / 10);
  assert.equal(cmp.recommendation, 'a');
  assert.equal(cmp.recommended.model, null); // selettore per tier, modello non fissato
  assert.match(cmp.reasons.join(' '), /Raccomandato lightweight su Debug/);
  assert.ok(cmp.deltas.costPerSuccessfulTaskPercent > 0); // B costa di piu
  assert.match(formatRouterABComparison(cmp), /A\/B Debug/);
});

test('A/B: campione insufficiente -> nessuna raccomandazione anche se costa meno', () => {
  const rows = [
    ...tasks(9, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 0.2 }),
    ...tasks(15, { credits: 6 }),
  ];
  const cmp = compareRouterAB(rows, { category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' } });
  assert.equal(cmp.sufficientSample, false);
  assert.equal(cmp.recommendation, null);
  assert.match(cmp.reasons.join(' '), /Campione insufficiente su Debug: A 9\/10 task, B 15\/10/);
});

test('A/B: regressioni superiori o non dichiarate bloccano la raccomandazione', () => {
  const cheaperWithRegressions = [
    ...tasks(7, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1 }),
    ...tasks(3, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1, regression: true }),
    ...tasks(10, { credits: 5 }),
  ];
  const blocked = compareRouterAB(cheaperWithRegressions, {
    category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' },
  });
  assert.equal(blocked.recommendation, null);
  assert.match(blocked.reasons.join(' '), /piu' regressioni \(30% contro 0%\)/);

  const undeclared = [
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1, regression: null }),
    ...tasks(10, { credits: 5 }),
  ];
  const noData = compareRouterAB(undeclared, {
    category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' },
  });
  assert.equal(noData.recommendation, null);
  assert.match(noData.reasons.join(' '), /regressioni non dichiarate su 10\/10 task/);
});

test('A/B: success-rate molto inferiore blocca anche con costo/task riuscito minore', () => {
  const rows = [
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1 }),
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1, success: false }),
    ...tasks(19, { credits: 3 }),
    task({ credits: 3, success: false }),
  ];
  const cmp = compareRouterAB(rows, { category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' } });
  assert.equal(cmp.a.costPerSuccessfulTask, 2);
  assert.ok(cmp.a.costPerSuccessfulTask < cmp.b.costPerSuccessfulTask);
  assert.equal(cmp.recommendation, null);
  assert.match(cmp.reasons.join(' '), /riesce molto meno \(50% contro 95%/);
});

test('A/B: provider diversi, celle sovrapposte e pareggio non raccomandano', () => {
  const crossProvider = compareRouterAB([
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1 }),
    ...tasks(10, { provider: 'ollama-cloud', plan: 'pro', credits: 1 }),
  ], { category: 'Debug', a: { provider: 'copilot' }, b: { provider: 'ollama-cloud' } });
  assert.equal(crossProvider.recommendation, null);
  assert.match(crossProvider.reasons.join(' '), /Provider diversi/);

  const overlap = compareRouterAB(tasks(20), {
    category: 'Debug', a: { tier: 'versatile' }, b: { model: 'GPT-6.1 Terra' },
  });
  assert.equal(overlap.recommendation, null);
  assert.match(overlap.reasons.join(' '), /sovrapposte/);

  const tie = compareRouterAB([
    ...tasks(10, { tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 2 }),
    ...tasks(10, { credits: 2 }),
  ], { category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' } });
  assert.equal(tie.recommendation, null);
  assert.match(tie.reasons.join(' '), /Pareggio/);

  // altra categoria non entra nel confronto
  const otherCategory = compareRouterAB([
    ...tasks(10, { category: 'Planning', tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 1 }),
    ...tasks(10, { credits: 5 }),
  ], { category: 'Debug', a: { tier: 'lightweight' }, b: { tier: 'versatile' } });
  assert.equal(otherCategory.a.tasks, 0);
  assert.equal(otherCategory.recommendation, null);
});

test('format helpers: virgola italiana, n.d. per ignoti', () => {
  assert.equal(formatCredits(5.5), '5,5');
  assert.equal(formatCredits(null), 'n.d.');
  assert.equal(formatRatePercent(0.8), '80%');
  assert.equal(formatRatePercent(null), 'n.d.');
});

test('SQLite: record/rows/wrapper, filtri, persistenza, privacy, clearHistory', async () => {
  const { CreditsDb, SCHEMA_VERSION, recordRouterOutcome, routerOutcomeRows } = require('../out/db');
  assert.equal(SCHEMA_VERSION, 11);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'router-outcomes-'));
  const file = path.join(dir, 'credits.sqlite');
  const db = await CreditsDb.open(file);
  const stored = recordRouterOutcome(db, { ...task(), prompt: 'SEGRETO-PROMPT' });
  assert.ok(stored.id >= 1);
  db.recordRouterOutcome(task({ tier: 'lightweight', model: 'MAI Code 2 Flash', credits: 0.2, success: false, attempts: 2, escalationCount: 1 }));
  assert.throws(() => db.recordRouterOutcome({ credits: 1 }), /Esito router non valido/);

  const all = routerOutcomeRows(db);
  assert.equal(all.length, 2);
  assert.equal(all[0].model, 'GPT-6.1 Terra');
  assert.equal(all[1].escalated, true);
  assert.equal(db.routerOutcomeRows({ tier: 'lightweight' }).length, 1);
  assert.equal(db.routerOutcomeRows({ category: 'Planning' }).length, 0);
  assert.ok(!db.exportJson().includes('SEGRETO-PROMPT'));
  assert.ok(db.exportJson().includes('router_outcomes'));
  db.close();

  const reopened = await CreditsDb.open(file);
  assert.equal(reopened.routerOutcomeRows().length, 2);
  // aggregazione diretta sulle righe DB, come fara' la dashboard
  const agg = aggregateRouterOutcomes(reopened.routerOutcomeRows());
  assert.equal(agg.total.tasks, 2);
  reopened.clearHistory();
  assert.equal(reopened.routerOutcomeRows().length, 0);
  reopened.close();
});

test('SQLite: migrazione DB esistente v10 -> v11 senza perdere dati', async () => {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs({
    locateFile: (f) => path.join(path.dirname(require.resolve('sql.js')), f),
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'router-outcomes-mig-'));
  const file = path.join(dir, 'credits.sqlite');
  const legacy = new SQL.Database();
  legacy.run("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)");
  legacy.run("INSERT INTO meta(key,value) VALUES('schema_version','10')");
  legacy.run('CREATE TABLE existing_data (note TEXT)');
  legacy.run("INSERT INTO existing_data(note) VALUES('dato preesistente')");
  fs.writeFileSync(file, Buffer.from(legacy.export()));
  legacy.close();

  const { CreditsDb } = require('../out/db');
  const db = await CreditsDb.open(file);
  assert.equal(db.query("SELECT value FROM meta WHERE key='schema_version'")[0].value, '11');
  assert.equal(db.query('SELECT note FROM existing_data')[0].note, 'dato preesistente');
  const stored = db.recordRouterOutcome(task());
  assert.equal(db.routerOutcomeRows().length, 1);
  assert.equal(stored.category, 'Debug');
  db.close();
});

test('insights: integrazione esiti router senza rompere export/comportamento', () => {
  const insights = require('../out/insights');
  assert.equal(typeof insights.buildInsights, 'function');
  assert.equal(typeof insights.aggregateRouterOutcomes, 'function');
  assert.equal(typeof insights.compareRouterAB, 'function');
  assert.equal(insights.ROUTER_OUTCOME_MIN_SAMPLE, 10);

  const { computePacing } = require('../out/pacing');
  const pacing = computePacing({ entitlement: 1500, remaining: 1500, now: new Date(2026, 11, 1) });
  const base = { breakdown: null, days: [], pacing, entitlement: 1500 };

  const without = insights.buildInsights(base);
  assert.ok(!without.some((i) => i.text.includes('task dichiarati')));

  const empty = insights.buildInsights({ ...base, routerOutcomes: [] });
  assert.ok(empty.some((i) => i.text.includes('Esiti task router assenti')));

  const rows = [
    ...tasks(6, { credits: 2 }),
    ...tasks(4, { attempts: 2, escalationCount: 1, credits: 8, success: false }),
  ];
  const withRows = insights.buildInsights({ ...base, routerOutcomes: rows });
  const router = withRows.filter((i) => i.text.includes('Router') || i.text.includes('cella'));
  assert.ok(router.some((i) => i.text.includes('10 task dichiarati, successi 60%, escalation 40%')));
  assert.ok(router.some((i) => i.text.includes('crediti/task riuscito')));
});
