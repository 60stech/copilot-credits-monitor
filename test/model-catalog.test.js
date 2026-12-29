// Test catalogo modelli/prezzi/piani Router 0.3.0 (src/modelCatalog.ts).
// Solo dati mock/bundled: nessuna rete, nessun modello locale.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
  validatePlansConfig, parsePlansConfig, parseModelCatalog, getBundledCatalog,
  eligibleModels, modelById, modelByName, modelByIdOrName, isModelEligible,
  planCredits, routerPlanProfile, normalizeRouterPlan,
} = require('../out/modelCatalog');
const plansModule = require('../out/plans');

const clone = (v) => JSON.parse(JSON.stringify(v));
const ids = (models) => models.map((m) => m.id);

test('bundled valido e plans.json identico al bundled (parita)', () => {
  const bundled = getBundledCatalog();
  assert.ok(validatePlansConfig(clone(bundled)));
  assert.ok(parseModelCatalog(clone(bundled)));
  const fromFile = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'plans.json'), 'utf8'));
  assert.deepEqual(fromFile, bundled);
  assert.ok(validatePlansConfig(fromFile));
  assert.deepEqual(plansModule.BUNDLED_PLANS, bundled);
  assert.equal(bundled.schemaVersion, 2);
  assert.match(bundled.catalogVersion, /^\d{4}\.\d{2}\.\d{2}\.\d+$/);
  // API riesportate anche da plans.ts per compatibilita con extension/pacing.
  for (const name of ['validatePlansConfig', 'getBundledCatalog', 'eligibleModels', 'modelById',
    'modelByName', 'isModelEligible', 'planCredits', 'routerPlanProfile', 'resolveLimit',
    'resolveOllamaIncludedUsd', 'planLimitChange', 'fetchRemotePlans']) {
    assert.equal(typeof plansModule[name], 'function', name);
  }
});

test('catalogo: provider, tier, prezzi, verifiedAt/source su ogni modello', () => {
  const { models } = getBundledCatalog();
  assert.ok(models.length >= 25);
  for (const m of models) {
    assert.ok(['copilot', 'ollama-cloud'].includes(m.provider), m.id);
    assert.ok(['lightweight', 'versatile', 'powerful'].includes(m.tier), m.id);
    assert.equal(m.verifiedAt, '2026-12-29', m.id);
    assert.match(m.source, /^https:\/\//, m.id);
    assert.equal(m.pricing.currency, 'USD', m.id);
    assert.equal(m.pricing.perTokens, 1000000, m.id);
    if (m.provider === 'ollama-cloud') assert.ok(m.id.endsWith(':cloud'), m.id);
    if (m.status !== 'retired') {
      assert.equal(typeof m.pricing.input, 'number', m.id);
      assert.equal(typeof m.pricing.output, 'number', m.id);
    }
  }
  // Prezzi chiave della proposta 29/12/2026.
  assert.deepEqual(
    (({ input, cachedInput, cacheWrite, output }) => ({ input, cachedInput, cacheWrite, output }))(modelById('mai-code-2-flash').pricing),
    { input: 0.05, cachedInput: 0.005, cacheWrite: null, output: 0.25 },
  );
  assert.equal(modelById('mai-code-2').tier, 'powerful');
  assert.equal(modelById('mai-code-2').pricing.input, 0.5);
  // cacheWrite null = non dichiarato, mai zero.
  assert.equal(modelById('gemini-4-hydrogen').pricing.cacheWrite, null);
  // Long-context: soglia e prezzi long dichiarati.
  const haiku55 = modelById('claude-haiku-5-5');
  assert.equal(haiku55.pricing.longContext.thresholdInputTokens, 100000);
  assert.equal(haiku55.pricing.longContext.input, 0.5);
  assert.equal(haiku55.pricing.longContext.output, 2.5);
  const luna6 = modelById('gpt-6-luna');
  assert.equal(luna6.pricing.longContext.thresholdInputTokens, 272000);
  assert.equal(luna6.pricing.longContext.input, 0.2);
  assert.equal(luna6.pricing.longContext.output, 1.0);
});

test('schema stretto: campi sconosciuti/pericolosi e tipi errati rifiutati', () => {
  const base = getBundledCatalog();
  const mutations = [
    (c) => { c.script = 'evil()'; },
    (c) => { c.models[0].command = 'rm -rf'; },
    (c) => { c.models[0].pricing.url = 'https://example.com/x.js'; },
    (c) => { c.plans.pro.aiCredits = '1500'; },
    (c) => { c.plans.pro.extra = 1; },
    (c) => { c.ollama.plans.pro.apiKey = 'secret'; },
    (c) => { c.models[0].tier = 'turbo'; },
    (c) => { c.models[0].provider = 'ollama-local'; },
    (c) => { c.models[0].status = 'beta'; },
    (c) => { c.schemaVersion = 3; },
    (c) => { c.catalogVersion = 'latest'; },
    (c) => { c.updatedAt = '2026-02-30'; },
    (c) => { c.source = 'http://docs.github.com/'; },
    (c) => { c.source = 'javascript:alert(1)'; },
    (c) => { c.models[0].source = 'https://user:pass@example.com/'; },
    (c) => { delete c.plans.student; },
    (c) => { delete c.models; },
    (c) => { c.plans.enterprisePro = { aiCredits: 1 }; },
  ];
  for (const mutate of mutations) {
    const c = clone(base);
    mutate(c);
    assert.equal(validatePlansConfig(c), null, JSON.stringify(Object.keys(c)));
  }
  // Chiave __proto__ da JSON remoto: rifiutata, nessun inquinamento prototipo.
  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(validatePlansConfig(Object.assign(clone(base), polluted)), null);
  const injected = JSON.parse(JSON.stringify(base).replace('{', '{"__proto__":{"polluted":true},'));
  assert.equal(validatePlansConfig(injected), null);
  assert.equal({}.polluted, undefined);
  assert.equal(validatePlansConfig(null), null);
  assert.equal(validatePlansConfig([]), null);
  assert.equal(validatePlansConfig('plans'), null);
  assert.equal(parsePlansConfig({ schemaVersion: 2 }), null);
});

test('schema stretto: numeri negativi/enormi e incoerenze rifiutati', () => {
  const base = getBundledCatalog();
  const mutations = [
    (c) => { c.plans.pro.aiCredits = -5; },
    (c) => { c.plans.pro.aiCredits = 99999999; },
    (c) => { c.plans.pro.aiCredits = 1500.5; },
    (c) => { c.models[0].pricing.input = -0.05; },
    (c) => { c.models[0].pricing.output = 100000; },
    (c) => { c.models[0].pricing.input = Number.POSITIVE_INFINITY; },
    (c) => { c.plans.pro.baseCredits = 1; }, // base+flex != aiCredits
    (c) => { c.plans.free.aiCredits = 100; }, // Free auto-only senza crediti nominativi
    (c) => { c.plans.free.modelSelection = 'named'; },
    (c) => { c.plans.legacyPro.aiCredits = 300; c.plans.legacyPro.modelSelection = 'named'; },
    (c) => { c.plans.business.perUserPool = false; },
    (c) => { c.plans.pro.policyManaged = true; },
    (c) => { c.ollama.plans.pro.includedUsd = -60; },
    (c) => { c.ollama.plans.pro.unlimited = true; },
    (c) => { c.models[1].id = c.models[0].id; }, // id duplicato
    (c) => { c.models[0].eligiblePlans = ['free']; }, // Free mai nominativo
    (c) => { c.models[0].eligiblePlans = ['legacyPro']; },
    (c) => { c.models[0].eligiblePlans = ['pro', 'pro']; },
    (c) => { c.models.find((m) => m.status === 'retired').eligiblePlans = ['pro']; },
    (c) => { c.models.find((m) => m.status === 'retired').replacementId = 'non-esiste'; },
    (c) => { c.models[0].replacementId = c.models[0].id; },
    (c) => { c.models.find((m) => m.id === 'claude-haiku-5-5').pricing.longContext.input = 0.01; }, // long < base
    (c) => { c.models.find((m) => m.id === 'claude-haiku-5-5').pricing.longContext.thresholdInputTokens = 10; },
    (c) => { c.models.find((m) => m.provider === 'ollama-cloud').id = 'glm-5.3'; }, // niente locale
    (c) => { c.models = c.models.filter((m) => m.provider === 'copilot'); }, // provider mancante
  ];
  for (const mutate of mutations) {
    const c = clone(base);
    mutate(c);
    assert.equal(validatePlansConfig(c), null);
  }
});

test('schema v1 legacy normalizzato a v2 con catalogo bundled (fallback)', () => {
  const v1 = {
    schemaVersion: 1,
    updatedAt: '2026-12-28',
    source: 'https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing',
    note: 'vecchia config',
    plans: {
      free: { aiCredits: null, completions: 2000 },
      pro: { aiCredits: 1800 },
      proPlus: { aiCredits: 7000 },
      max: { aiCredits: 20000 },
      business: { aiCredits: 1900, perUserPool: true },
      enterprise: { aiCredits: 3900, perUserPool: true },
      legacyPro: { premiumRequests: 300 },
      legacyProPlus: { premiumRequests: 1500 },
    },
    ollama: {
      source: 'https://ollama.com/pricing',
      plans: {
        payAsYouGo: { priceUsd: 0, includedUsd: 0, concurrentRequests: 3 },
        pro: { priceUsd: 20, annualPriceUsd: 200, includedUsd: 60, concurrentRequests: 3 },
        max: { priceUsd: 100, includedUsd: 300, concurrentRequests: 10 },
        local: { priceUsd: 0, includedUsd: null, unlimited: true },
      },
    },
  };
  const parsed = validatePlansConfig(clone(v1));
  assert.ok(parsed);
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.plans.pro.aiCredits, 1800); // limite remoto v1 rispettato
  assert.equal(parsed.plans.student.modelSelection, 'auto-only'); // innestato da bundled
  assert.ok(parsed.models.length >= 25);
  assert.ok(validatePlansConfig(clone(parsed))); // normalizzazione idempotente
  assert.equal(planCredits('pro', 'copilot', parsed), 1800);
  // Config invalida/assente nelle API pure -> fallback bundled, mai crash.
  assert.deepEqual(ids(eligibleModels('pro', 'copilot', { schemaVersion: 99 })), ids(eligibleModels('pro', 'copilot')));
  assert.deepEqual(ids(eligibleModels('pro', 'copilot', null)), ids(eligibleModels('pro', 'copilot')));
});

test('Free/Student auto-only e piano sconosciuto prudente', () => {
  for (const plan of ['free', 'student']) {
    assert.deepEqual(eligibleModels(plan, 'copilot'), []);
    const profile = routerPlanProfile(plan, 'copilot');
    assert.equal(profile.autoOnly, true);
    assert.equal(profile.namedModels, false);
    assert.equal(profile.modelSelection, 'auto-only');
    assert.equal(profile.credits, null);
    assert.deepEqual(profile.eligibleModelIds, []);
  }
  assert.equal(routerPlanProfile('free').completions, 2000);
  assert.equal(isModelEligible('mai-code-2-flash', 'free'), false);
  const unknown = routerPlanProfile('piano-inventato');
  assert.equal(unknown.known, false);
  assert.equal(unknown.autoOnly, true);
  assert.deepEqual(eligibleModels('piano-inventato'), []);
  assert.equal(planCredits('piano-inventato'), null);
});

test('eleggibilita per piano Copilot: Pro limitato, premium pieno, Max senza Haiku 4.5', () => {
  const pro = ids(eligibleModels('pro', 'copilot'));
  for (const id of ['mai-code-2-flash', 'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5-6-luna',
    'mai-code-2', 'gpt-6-1-terra', 'claude-haiku-4-5', 'gemini-4-hydrogen', 'gemini-4-helium',
    'claude-sonnet-5-5', 'claude-sonnet-5-6', 'kimi-k3-1-pro', 'gpt-5-3-codex']) {
    assert.ok(pro.includes(id), `pro deve includere ${id}`);
  }
  for (const id of ['claude-opus-5-5', 'claude-opus-5-6', 'gpt-6-sol', 'gpt-6-1-sol', 'gpt-6-2-sol',
    'gpt-5-6-sol', 'gemini-4-carbon', 'gpt-6-2-astra', 'gpt-6-3-astra', 'claude-fable-5-2',
    'gpt-5-4-nano', 'claude-sonnet-4-5']) {
    assert.ok(!pro.includes(id), `pro non deve includere ${id}`);
  }
  const proPlus = ids(eligibleModels('proPlus', 'copilot'));
  assert.ok(proPlus.includes('claude-opus-5-6'));
  assert.ok(proPlus.includes('gpt-6-1-sol'));
  assert.ok(proPlus.includes('claude-haiku-4-5'));
  const max = ids(eligibleModels('max', 'copilot'));
  assert.ok(max.includes('claude-opus-5-6'));
  assert.ok(!max.includes('claude-haiku-4-5')); // legacy assente su Max
  // Eccezioni marcate ed escludibili.
  const profile = routerPlanProfile('proPlus');
  assert.deepEqual(profile.exceptionModelIds.sort(), ['claude-fable-5-2', 'gpt-6-2-astra', 'gpt-6-3-astra']);
  assert.ok(!profile.tiers.powerful.includes('gpt-6-3-astra'));
  assert.ok(!ids(eligibleModels('proPlus', 'copilot', null, { includeExceptionOnly: false })).includes('claude-fable-5-2'));
  assert.equal(isModelEligible('Claude Opus 5.6', 'pro'), false);
  assert.equal(isModelEligible('Claude Opus 5.6', 'Pro+'), true);
  assert.equal(isModelEligible('glm-5.3:cloud', 'proPlus', 'copilot'), false); // provider diverso
});

test('Business/Enterprise: pool condiviso e policy admin da verificare a runtime', () => {
  for (const [plan, credits] of [['business', 1900], ['enterprise', 3900]]) {
    const profile = routerPlanProfile(plan);
    assert.equal(profile.credits, credits);
    assert.equal(profile.perUserPool, true);
    assert.equal(profile.policyManaged, true);
    assert.equal(profile.requiresRuntimePolicyCheck, true);
    assert.equal(profile.namedModels, true);
    assert.deepEqual(ids(eligibleModels(plan)), ids(eligibleModels('proPlus')));
  }
  assert.equal(routerPlanProfile('pro').requiresRuntimePolicyCheck, false);
});

test('legacy: premium requests, matrice token non applicabile, nessun modello catalogo', () => {
  assert.deepEqual(eligibleModels('legacyPro'), []);
  assert.deepEqual(eligibleModels('legacyProPlus'), []);
  const profile = routerPlanProfile('legacyPro');
  assert.equal(profile.billing, 'premium-requests');
  assert.equal(profile.modelSelection, 'legacy');
  assert.equal(profile.tokenPricingApplies, false);
  assert.equal(profile.premiumRequests, 300);
  assert.equal(profile.credits, null);
  assert.equal(planCredits('legacyPro'), 300);
  assert.equal(planCredits('legacyProPlus'), 1500);
  assert.equal(isModelEligible('claude-sonnet-5-6', 'legacyProPlus'), false);
});

test('Ollama cloud separato: payg/pro/max, solo :cloud, crediti USD distinti', () => {
  for (const plan of ['payg', 'payAsYouGo', 'pro', 'max', 'ollamaPro', 'ollamaMax']) {
    const models = eligibleModels(plan, plan.startsWith('ollama') ? undefined : 'ollama-cloud');
    assert.ok(models.length >= 3, plan);
    assert.ok(models.every((m) => m.provider === 'ollama-cloud' && m.id.endsWith(':cloud')), plan);
  }
  assert.deepEqual(ids(eligibleModels('payg', 'ollama-cloud')).sort(),
    ['glm-5.3-flash:cloud', 'glm-5.3:cloud', 'glm-5.4:cloud']);
  assert.equal(modelById('glm-5.3-flash:cloud').tier, 'lightweight');
  assert.equal(modelById('glm-5.3:cloud').pricing.input, 1.4);
  // Stesso nome piano, provider diversi: valori separati, mai sommati.
  assert.equal(planCredits('pro', 'copilot'), 1500);
  assert.equal(planCredits('pro', 'ollama-cloud'), 60);
  assert.equal(planCredits('max', 'ollama-cloud'), 300);
  assert.equal(planCredits('payg'), 0);
  const profile = routerPlanProfile('pro', 'ollama-cloud');
  assert.equal(profile.billing, 'ollama-usd');
  assert.equal(profile.includedUsd, 60);
  assert.equal(profile.priceUsd, 20);
  assert.deepEqual(profile.tiers.lightweight, ['glm-5.3-flash:cloud']);
  assert.deepEqual(profile.tiers.versatile, []); // nessun versatile inventato
  // Locale fuori dal router anche se resta nel monitoraggio piani.
  assert.deepEqual(eligibleModels('local', 'ollama-cloud'), []);
  assert.equal(routerPlanProfile('local', 'ollama-cloud').known, false);
  assert.equal(isModelEligible('glm-5.3:cloud', 'max', 'ollama-cloud'), true);
  assert.equal(isModelEligible('glm-5.3:cloud', 'max', 'copilot'), false);
});

test('planCredits e profili piani Copilot', () => {
  assert.equal(planCredits('free'), null);
  assert.equal(planCredits('student'), null);
  assert.equal(planCredits('pro'), 1500);
  assert.equal(planCredits('Pro+'), 7000);
  assert.equal(planCredits('max'), 20000);
  assert.equal(planCredits('business'), 1900);
  assert.equal(planCredits('enterprise'), 3900);
  const pro = routerPlanProfile('pro');
  assert.equal(pro.baseCredits, 1000);
  assert.equal(pro.flexCredits, 500);
  assert.equal(pro.billing, 'ai-credits');
  assert.ok(pro.tiers.lightweight.includes('mai-code-2-flash'));
  assert.ok(pro.tiers.versatile.includes('claude-sonnet-5-6'));
  assert.ok(pro.tiers.powerful.includes('mai-code-2'));
  assert.ok(!pro.tiers.powerful.includes('claude-opus-5-6'));
});

test('lookup per id/nome/alias e sostituto del ritirato Sonnet 4.5', () => {
  assert.equal(modelById('claude-sonnet-5-6').name, 'Claude Sonnet 5.6');
  assert.equal(modelById('CLAUDE-SONNET-5-6').name, 'Claude Sonnet 5.6');
  assert.equal(modelByName('claude sonnet 5.6').id, 'claude-sonnet-5-6');
  assert.equal(modelByName('Sonnet 5.6').id, 'claude-sonnet-5-6');
  assert.equal(modelByIdOrName('Haiku 4.5').id, 'claude-haiku-4-5');
  assert.equal(modelByIdOrName('glm-5.4:cloud').provider, 'ollama-cloud');
  assert.equal(modelById('modello-inventato'), null);
  assert.equal(modelByName(''), null);
  const retired = modelByName('Claude Sonnet 4.5');
  assert.equal(retired.status, 'retired');
  assert.equal(retired.replacementId, 'claude-sonnet-5-6');
  assert.equal(modelById(retired.replacementId).status, 'ga');
  assert.equal(isModelEligible('claude-sonnet-4-5', 'proPlus'), false);
});

test('normalizzazione nomi piano e isolamento dalle mutazioni', () => {
  assert.deepEqual(normalizeRouterPlan('Pro+'), { plan: 'proPlus', provider: 'copilot', known: true });
  assert.deepEqual(normalizeRouterPlan('legacy-pro'), { plan: 'legacyPro', provider: 'copilot', known: true });
  assert.deepEqual(normalizeRouterPlan('payg'), { plan: 'payAsYouGo', provider: 'ollama-cloud', known: true });
  assert.deepEqual(normalizeRouterPlan('pro', 'ollama-cloud'), { plan: 'pro', provider: 'ollama-cloud', known: true });
  assert.equal(normalizeRouterPlan('business', 'ollama-cloud').known, false);
  const catalog = getBundledCatalog();
  catalog.models[0].pricing.input = 999;
  catalog.plans.pro.aiCredits = 1;
  assert.equal(modelById('mai-code-2-flash').pricing.input, 0.05);
  assert.equal(planCredits('pro'), 1500);
  const eligible = eligibleModels('pro');
  eligible[0].eligiblePlans.length = 0;
  assert.ok(eligibleModels('pro').length > 0);
  assert.equal(isModelEligible('mai-code-2-flash', 'pro'), true);
});

test('compatibilita resolveLimit/resolveOllamaIncludedUsd con schema v2', () => {
  const remote = clone(getBundledCatalog());
  remote.plans.pro.aiCredits = 1800;
  remote.plans.pro.baseCredits = 1300; // base+flex resta coerente
  assert.ok(validatePlansConfig(remote));
  assert.equal(plansModule.resolveLimit({ plan: 'pro', override: 500, accountEntitlement: 1500, remote }).source, 'override');
  assert.equal(plansModule.resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 1500, remote }).value, 1500);
  assert.equal(plansModule.resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 0, remote }).value, 1800);
  assert.equal(plansModule.resolveLimit({ plan: 'pro', override: 0, accountEntitlement: 0, remote: null }).value, 1500);
  assert.equal(plansModule.resolveLimit({ plan: 'legacyPro', override: 0, accountEntitlement: 0, remote: null }).value, 300);
  assert.equal(plansModule.resolveOllamaIncludedUsd({ plan: 'pro', overrideUsd: 0, accountAllowanceUsd: null, remote: null }).value, 60);
  assert.deepEqual(plansModule.planLimitChange(getBundledCatalog(), remote, 'pro'), { from: 1500, to: 1800 });
});
