const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildRouterPlan, buildDefaultRouterPlan, routerPreset, applyRouterPlan, rollbackRouterPlan } = require('../out/router');

test('Free e piano sconosciuto: Auto-only, nessun model nominativo, 4 agenti', () => {
  for (const plan of ['free', 'student', 'auto', 'unknown']) {
    const p = buildRouterPlan('Bilanciato', { provider: 'copilot', plan });
    assert.equal(p.autoOnly, true);
    assert.equal(p.files.filter(f => f.relativePath.includes('/agents/')).length, 4);
    for (const f of p.files) assert.doesNotMatch(f.content, /^model:/m);
    assert.match(p.files[0].content, /handoffs:/);
    assert.match(p.files[0].content, /send: false/);
  }
});

test('Pro: matrice tre livelli, niente premium esclusi, tetti proporzionati', () => {
  const p = buildRouterPlan('Bilanciato', { provider: 'copilot', plan: 'pro', workdaysInMonth: 22 });
  assert.deepEqual(p.rules.map(r => r.tier), ['lightweight','lightweight','powerful','versatile','versatile']);
  assert.equal(p.rules[0].initialModels[0], 'MAI Code 2 Flash');
  assert.equal(p.rules[2].initialModels[0], 'MAI Code 2');
  assert.equal(p.rules[2].taskBudgetCredits, 27);
  const all = p.files.map(f => f.content).join('\n');
  assert.doesNotMatch(all, /model:.*(Opus|Fable|Astra|Carbon|Sol)/);
  assert.ok(p.excludedModels.includes('Claude Opus 5.6'));
});

test('Pro+/Business/Enterprise: Powerful eleggibile, policy disabled esclusa', () => {
  for (const plan of ['proPlus','max','business','enterprise']) {
    const p = buildRouterPlan('Bilanciato', { plan, policyDisabledModels: ['Claude Opus 5.6'] });
    assert.ok(p.rules.some(r => r.escalationModels.includes('GPT-6.1 Sol')));
    assert.ok(!p.rules.some(r => [...r.initialModels,...r.fallbackModels,...r.escalationModels].includes('Claude Opus 5.6')));
  }
});

test('Legacy: premium requests, non prezzi token', () => {
  const p = buildRouterPlan('Bilanciato', { plan: 'legacyPro' });
  assert.equal(p.legacy, true);
  assert.match(p.files[0].content, /premium requests/);
  assert.match(p.note, /premium requests/);
});

test('Ollama cloud separato, niente locale', () => {
  const p = buildRouterPlan('Bilanciato', { provider: 'ollama-cloud', plan: 'pro' });
  assert.equal(p.plan, 'ollamaPro');
  assert.ok(p.rules.every(r => [...r.initialModels,...r.fallbackModels,...r.escalationModels].every(m => m.endsWith(':cloud'))));
});

test('Override tierModels per piano/categoria e fallback array', () => {
  const p = buildRouterPlan('Bilanciato', { plan: 'pro', tierModels: { copilot: { pro: { Debug: { versatile: ['Custom Versatile', 'GPT-6.1 Terra'] } } } } });
  assert.deepEqual(p.rules[3].initialModels, ['Custom Versatile', 'GPT-6.1 Terra']);
  assert.match(p.files.find(f => f.relativePath.includes('versatile')).content, /model: \["GPT-6\.1 Terra", "Claude Sonnet 5\.6", "Custom Versatile"\]|model: \[.*"Custom Versatile"/);
});

test('Template v2 default Free e apply/rollback quattro agenti', () => {
  const def = buildDefaultRouterPlan(path.join(__dirname, '..'));
  assert.equal(def.templateVersion, 2);
  assert.equal(def.autoOnly, true);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'router03-'));
  const p = buildRouterPlan('Bilanciato', { plan: 'pro' });
  const applied = applyRouterPlan(root, p);
  assert.equal(applied.written.filter(x => x.includes('/agents/')).length, 4);
  const restored = rollbackRouterPlan(root, applied.backupDir);
  assert.equal(restored.length, p.files.length);
  assert.equal(fs.existsSync(path.join(root, '.github/agents/router-60s-tech.agent.md')), false);
});

test('Preset caps proposal', () => {
  assert.deepEqual(routerPreset('Risparmio', {}, { plan: 'max' }).map(r => r.taskBudgetCredits), [8,8,25,30,35]);
  assert.deepEqual(routerPreset('Qualità', {}, { plan: 'max' }).map(r => r.taskBudgetCredits), [25,25,80,100,120]);
});
