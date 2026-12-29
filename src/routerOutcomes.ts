// Esiti task Router 60s Tech (0.3.0): modello dati puro, aggregazioni e A/B.
//
// Una riga = UN task dichiarato dall'utente (o da un run A/B), non una
// richiesta: `attempts` conta i tentativi totali inclusi quelli falliti e
// quelli di escalation, `credits` e' il costo totale del task inclusi
// tentativi falliti ed escalation. Solo cosi' il costo per task riuscito
// non nasconde il falso risparmio del tentativo economico fallito.
//
// Privacy: qui entrano solo metadati (provider/piano/categoria/tier/modello,
// conteggi, crediti, durata). Mai prompt, codice, titoli sessione o segreti:
// la normalizzazione costruisce un oggetto nuovo con soli campi noti e
// scarta qualsiasi campo extra passato dal chiamante. Provider, piano, tier
// e source sono whitelist con alias dichiarati; valori ignoti diventano
// 'unknown', non testo libero salvato nel DB.

import { canonicalCategory, normalizeTaskCategories, UNCLASSIFIED_CATEGORY } from './taskCategories';

/** Campione minimo per cella prima di qualsiasi raccomandazione automatica. */
export const ROUTER_OUTCOME_MIN_SAMPLE = 10;

/**
 * Tolleranza A/B sul success-rate: il vincitore per costo/task riuscito puo'
 * avere success-rate inferiore al massimo di questi punti (0.05 = 5 punti),
 * perche' il costo per task riuscito incorpora gia' i fallimenti; oltre,
 * tempo umano e revisione rendono il risparmio dubbio. Le regressioni invece
 * non hanno tolleranza: il vincitore non deve averne di piu' (proposta §8.6).
 */
export const ROUTER_AB_SUCCESS_RATE_TOLERANCE = 0.05;

export type RouterTier = 'lightweight' | 'versatile' | 'powerful' | 'auto' | 'unknown';
export type RouterOutcomeProvider = 'copilot' | 'ollama' | 'ollama-cloud' | 'ollama-local' | 'unknown';
export type RouterOutcomeSource = 'manual' | 'ab-test' | 'handoff' | 'import' | 'unknown';
export type RouterOutcomePlan =
  | 'free' | 'student' | 'pro' | 'proPlus' | 'max' | 'business' | 'enterprise'
  | 'legacyPro' | 'legacyProPlus' | 'payAsYouGo' | 'unknown';

/** Input libero da extension/dashboard: viene validato e normalizzato. */
export interface RouterOutcomeInput {
  provider?: string | null;
  plan?: string | null;
  category?: string | null;
  tier?: string | null;
  model?: string | null;
  /** Tentativi totali, inclusi falliti ed escalation. Default: escalationCount+1. */
  attempts?: number | null;
  /** Successo dichiarato dall'utente/run A/B. Obbligatorio: mai inferito. */
  success: boolean;
  escalated?: boolean | null;
  /** Numero di escalation (salti di livello). Default: 1 se escalated, else 0. */
  escalationCount?: number | null;
  /** Regressione dichiarata (test/comportamento). null/assente = non dichiarato. */
  regression?: boolean | null;
  /** Crediti totali del task incl. tentativi falliti/escalation. null = ignoti (≠ 0). */
  credits?: number | null;
  durationMs?: number | null;
  timestamp?: string | number | Date | null;
  source?: string | null;
}

/** Esito normalizzato: soli campi noti, valori in whitelist, timestamp ISO. */
export interface RouterOutcome {
  provider: RouterOutcomeProvider;
  plan: RouterOutcomePlan;
  category: string;
  tier: RouterTier;
  model: string;
  attempts: number;
  success: boolean;
  escalated: boolean;
  escalationCount: number;
  regression: boolean | null;
  credits: number | null;
  durationMs: number | null;
  timestamp: string;
  source: RouterOutcomeSource;
}

export interface StoredRouterOutcome extends RouterOutcome { id: number; }

export interface RouterOutcomeValidation {
  ok: boolean;
  outcome: RouterOutcome | null;
  errors: string[];
}

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

const PROVIDER_ALIASES: Record<string, RouterOutcomeProvider> = {
  copilot: 'copilot', 'github-copilot': 'copilot', github: 'copilot',
  ollama: 'ollama', 'ollama-cloud': 'ollama-cloud', 'ollama-local': 'ollama-local',
  'ollama-locale': 'ollama-local', local: 'ollama-local', locale: 'ollama-local',
};

const PLAN_ALIASES: Record<string, RouterOutcomePlan> = {
  free: 'free', student: 'student', pro: 'pro',
  'pro+': 'proPlus', 'pro-plus': 'proPlus', proplus: 'proPlus',
  max: 'max', business: 'business', enterprise: 'enterprise',
  'legacy-pro': 'legacyPro', legacypro: 'legacyPro',
  'legacy-pro+': 'legacyProPlus', 'legacy-pro-plus': 'legacyProPlus', legacyproplus: 'legacyProPlus',
  'pay-as-you-go': 'payAsYouGo', payasyougo: 'payAsYouGo', payg: 'payAsYouGo',
};

const TIER_ALIASES: Record<string, RouterTier> = {
  lightweight: 'lightweight', light: 'lightweight', economy: 'lightweight', economico: 'lightweight',
  versatile: 'versatile', standard: 'versatile', mid: 'versatile',
  powerful: 'powerful', premium: 'powerful',
  auto: 'auto', automatic: 'auto', automatico: 'auto',
};

const SOURCE_ALIASES: Record<string, RouterOutcomeSource> = {
  manual: 'manual', manuale: 'manual', user: 'manual', utente: 'manual',
  'ab-test': 'ab-test', ab: 'ab-test', 'a/b': 'ab-test', test: 'ab-test',
  handoff: 'handoff', import: 'import', csv: 'import', imported: 'import',
};

export function normalizeRouterProvider(value?: string | null): RouterOutcomeProvider {
  return value ? (PROVIDER_ALIASES[slug(value)] ?? 'unknown') : 'unknown';
}
export function normalizeRouterPlan(value?: string | null): RouterOutcomePlan {
  return value ? (PLAN_ALIASES[slug(value)] ?? 'unknown') : 'unknown';
}
export function normalizeRouterTier(value?: string | null): RouterTier {
  return value ? (TIER_ALIASES[slug(value)] ?? 'unknown') : 'unknown';
}
export function normalizeRouterSource(value?: string | null): RouterOutcomeSource {
  return value ? (SOURCE_ALIASES[slug(value)] ?? 'unknown') : 'manual';
}

/** Nome modello: solo caratteri da nome modello, max 120. Mai testo libero lungo. */
export function normalizeRouterModel(value?: string | null, tier: RouterTier = 'unknown'): string {
  const clean = (value ?? '')
    .replace(/[^\p{L}\p{N} .\-_:/+()]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim();
  if (clean) return clean;
  return tier === 'auto' ? 'Auto' : 'unknown';
}

export interface NormalizeRouterOutcomeOptions {
  /** Categorie configurate; default le cinque router + Altro/Non classificato. */
  categories?: string[] | null;
  /** Istante da usare se timestamp assente (test/iniezione). */
  now?: Date;
}

/**
 * Valida e normalizza un esito. Errori dichiarati, nessun aggiustamento
 * silenzioso dei conteggi: attempts deve includere le escalation
 * (attempts >= escalationCount + 1), crediti/durata negativi o NaN sono
 * errori, crediti assenti restano null (ignoti, non zero).
 */
export function validateRouterOutcome(
  input: RouterOutcomeInput,
  options: NormalizeRouterOutcomeOptions = {},
): RouterOutcomeValidation {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, outcome: null, errors: ['Esito assente o non oggetto.'] };
  }
  if (typeof input.success !== 'boolean') {
    errors.push('success obbligatorio e booleano: il successo va dichiarato, non inferito.');
  }
  if (input.regression !== undefined && input.regression !== null && typeof input.regression !== 'boolean') {
    errors.push('regression deve essere booleano oppure null (non dichiarato).');
  }

  const escalationCount = input.escalationCount ?? (input.escalated ? 1 : 0);
  const attempts = input.attempts ?? (escalationCount + 1);
  if (!Number.isInteger(attempts) || attempts < 1) {
    errors.push('attempts deve essere un intero >= 1 (tentativi totali incl. falliti ed escalation).');
  }
  if (!Number.isInteger(escalationCount) || escalationCount < 0) {
    errors.push('escalationCount deve essere un intero >= 0.');
  } else if (Number.isInteger(attempts) && attempts >= 1 && escalationCount > attempts - 1) {
    errors.push('escalationCount deve essere < attempts: ogni escalation e\' un tentativo in piu\'.');
  }
  if (input.escalated === false && escalationCount > 0) {
    errors.push('escalated=false in conflitto con escalationCount > 0.');
  }
  if (input.escalated === true && escalationCount === 0) {
    errors.push('escalated=true richiede escalationCount >= 1.');
  }

  const credits = input.credits ?? null;
  if (credits !== null && (!Number.isFinite(credits) || credits < 0)) {
    errors.push('credits deve essere un numero finito >= 0, oppure null se ignoto.');
  }
  const durationMs = input.durationMs ?? null;
  if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) {
    errors.push('durationMs deve essere un numero finito >= 0, oppure null se ignota.');
  }

  let timestamp: string | null = null;
  if (input.timestamp === undefined || input.timestamp === null) {
    timestamp = (options.now ?? new Date()).toISOString();
  } else {
    const parsed = input.timestamp instanceof Date ? input.timestamp : new Date(input.timestamp);
    if (Number.isNaN(parsed.getTime())) errors.push('timestamp non valido.');
    else timestamp = parsed.toISOString();
  }

  if (errors.length) return { ok: false, outcome: null, errors };

  const tier = normalizeRouterTier(input.tier);
  const categories = normalizeTaskCategories(options.categories);
  const category = canonicalCategory(input.category, categories) ?? UNCLASSIFIED_CATEGORY;
  return {
    ok: true,
    errors: [],
    outcome: {
      provider: normalizeRouterProvider(input.provider),
      plan: normalizeRouterPlan(input.plan),
      category,
      tier,
      model: normalizeRouterModel(input.model, tier),
      attempts,
      success: input.success,
      escalated: escalationCount > 0,
      escalationCount,
      regression: input.regression ?? null,
      credits,
      durationMs,
      timestamp: timestamp as string,
      source: normalizeRouterSource(input.source),
    },
  };
}

/** Come validateRouterOutcome, ma restituisce solo l'esito o null. */
export function normalizeRouterOutcome(
  input: RouterOutcomeInput,
  options: NormalizeRouterOutcomeOptions = {},
): RouterOutcome | null {
  return validateRouterOutcome(input, options).outcome;
}

// --- Aggregazioni -----------------------------------------------------------

export type RouterOutcomeGroupKey = 'provider' | 'plan' | 'category' | 'tier' | 'model';

export interface RouterOutcomeCell {
  key: string;
  provider: string | null;
  plan: string | null;
  category: string | null;
  tier: string | null;
  model: string | null;
  /** Task dichiarati nella cella (unita' del campione minimo). */
  tasks: number;
  attempts: number;
  successes: number;
  failures: number;
  /** successes / tasks, null se tasks = 0. */
  successRate: number | null;
  escalatedTasks: number;
  escalations: number;
  /** Task con almeno una escalation / tasks. */
  escalationRate: number | null;
  avgAttempts: number | null;
  /** Somma crediti dei soli task con crediti noti. */
  totalCredits: number;
  creditsKnownTasks: number;
  /** creditsKnownTasks / tasks (0..1). */
  creditsCoverage: number;
  /**
   * Crediti totali (incl. tentativi falliti ed escalation) / task riusciti.
   * Null se successes = 0 o se anche un solo task ha crediti ignoti:
   * un rapporto parziale sottostimerebbe il costo vero.
   */
  costPerSuccessfulTask: number | null;
  /** Come sopra ma diviso per tutti i task; stessa regola di copertura. */
  costPerTask: number | null;
  avgDurationMs: number | null;
  durationKnownTasks: number;
  regressions: number;
  regressionDeclaredTasks: number;
  /** regressionDeclaredTasks / tasks (0..1). */
  regressionCoverage: number;
  /** regressions / task con regressione dichiarata, null se nessuno. */
  regressionRate: number | null;
  minSample: number;
  /** tasks >= minSample: sotto, nessuna raccomandazione automatica. */
  sampleSufficient: boolean;
}

export interface RouterOutcomeAggregate {
  minSample: number;
  groupBy: RouterOutcomeGroupKey[];
  /** Aggregato su tutte le righe valide, senza raggruppamento. */
  total: RouterOutcomeCell;
  cells: RouterOutcomeCell[];
  /** Righe scartate perche' non valide (mai conteggiate in silenzio). */
  skippedRows: number;
}

export interface AggregateRouterOutcomesOptions {
  minSample?: number;
  /** Default: provider+piano+categoria+tier+modello (tabella dashboard §8.5). */
  groupBy?: RouterOutcomeGroupKey[];
  categories?: string[] | null;
}

const DEFAULT_GROUP_BY: RouterOutcomeGroupKey[] = ['provider', 'plan', 'category', 'tier', 'model'];

function summarize(
  rows: RouterOutcome[],
  identity: Pick<RouterOutcomeCell, 'key' | 'provider' | 'plan' | 'category' | 'tier' | 'model'>,
  minSample: number,
): RouterOutcomeCell {
  const tasks = rows.length;
  const successes = rows.filter((r) => r.success).length;
  const escalatedTasks = rows.filter((r) => r.escalated).length;
  const creditsKnown = rows.filter((r) => r.credits !== null);
  const totalCredits = creditsKnown.reduce((s, r) => s + (r.credits as number), 0);
  const creditsCoverage = tasks ? creditsKnown.length / tasks : 0;
  const durations = rows.filter((r) => r.durationMs !== null);
  const regressionDeclared = rows.filter((r) => r.regression !== null);
  const regressions = regressionDeclared.filter((r) => r.regression).length;
  const fullCredits = tasks > 0 && creditsCoverage === 1;
  return {
    ...identity,
    tasks,
    attempts: rows.reduce((s, r) => s + r.attempts, 0),
    successes,
    failures: tasks - successes,
    successRate: tasks ? successes / tasks : null,
    escalatedTasks,
    escalations: rows.reduce((s, r) => s + r.escalationCount, 0),
    escalationRate: tasks ? escalatedTasks / tasks : null,
    avgAttempts: tasks ? rows.reduce((s, r) => s + r.attempts, 0) / tasks : null,
    totalCredits,
    creditsKnownTasks: creditsKnown.length,
    creditsCoverage,
    costPerSuccessfulTask: fullCredits && successes > 0 ? totalCredits / successes : null,
    costPerTask: fullCredits ? totalCredits / tasks : null,
    avgDurationMs: durations.length
      ? durations.reduce((s, r) => s + (r.durationMs as number), 0) / durations.length
      : null,
    durationKnownTasks: durations.length,
    regressions,
    regressionDeclaredTasks: regressionDeclared.length,
    regressionCoverage: tasks ? regressionDeclared.length / tasks : 0,
    regressionRate: regressionDeclared.length ? regressions / regressionDeclared.length : null,
    minSample,
    sampleSufficient: tasks >= minSample,
  };
}

/** Normalizza righe in ingresso (DB o input liberi), contando gli scarti. */
function validRows(
  rows: readonly RouterOutcomeInput[],
  categories?: string[] | null,
): { valid: RouterOutcome[]; skipped: number } {
  const valid: RouterOutcome[] = [];
  let skipped = 0;
  for (const row of rows ?? []) {
    const outcome = normalizeRouterOutcome(row, { categories });
    if (outcome) valid.push(outcome);
    else skipped++;
  }
  return { valid, skipped };
}

/**
 * Aggrega esiti per cella provider/piano/categoria/tier/modello.
 * Costo/task riuscito include crediti di tentativi falliti ed escalation
 * (sono nel totale del task). Sotto minSample task la cella e' marcata
 * sampleSufficient=false: i numeri restano visibili, la raccomandazione no.
 */
export function aggregateRouterOutcomes(
  rows: readonly RouterOutcomeInput[],
  options: AggregateRouterOutcomesOptions = {},
): RouterOutcomeAggregate {
  const minSample = Math.max(1, Math.floor(options.minSample ?? ROUTER_OUTCOME_MIN_SAMPLE));
  const groupBy = options.groupBy?.length ? [...new Set(options.groupBy)] : [...DEFAULT_GROUP_BY];
  const { valid, skipped } = validRows(rows, options.categories);

  const groups = new Map<string, { identity: Pick<RouterOutcomeCell, 'key' | 'provider' | 'plan' | 'category' | 'tier' | 'model'>; rows: RouterOutcome[] }>();
  for (const row of valid) {
    const identity = {
      key: groupBy.map((k) => row[k]).join('|'),
      provider: groupBy.includes('provider') ? row.provider : null,
      plan: groupBy.includes('plan') ? row.plan : null,
      category: groupBy.includes('category') ? row.category : null,
      tier: groupBy.includes('tier') ? row.tier : null,
      model: groupBy.includes('model') ? row.model : null,
    };
    const group = groups.get(identity.key) ?? { identity, rows: [] };
    group.rows.push(row);
    groups.set(identity.key, group);
  }

  const cells = [...groups.values()]
    .map((g) => summarize(g.rows, g.identity, minSample))
    .sort((a, b) =>
      (a.category ?? '').localeCompare(b.category ?? '')
      || (a.costPerSuccessfulTask ?? Number.POSITIVE_INFINITY) - (b.costPerSuccessfulTask ?? Number.POSITIVE_INFINITY)
      || b.tasks - a.tasks
      || a.key.localeCompare(b.key));

  return {
    minSample,
    groupBy,
    total: summarize(valid, { key: 'totale', provider: null, plan: null, category: null, tier: null, model: null }, minSample),
    cells,
    skippedRows: skipped,
  };
}

// --- Confronto A/B ----------------------------------------------------------

/** Selettore di cella A/B: campi assenti = qualsiasi valore. */
export interface RouterOutcomeSelector {
  provider?: string | null;
  plan?: string | null;
  tier?: string | null;
  model?: string | null;
}

export interface RouterABComparison {
  category: string;
  minSample: number;
  aLabel: string;
  bLabel: string;
  a: RouterOutcomeCell;
  b: RouterOutcomeCell;
  sufficientSample: boolean;
  /** 'a' | 'b' solo con campione sufficiente e regole regressioni/successi ok. */
  recommendation: 'a' | 'b' | null;
  recommended: RouterOutcomeCell | null;
  /** Motivi leggibili: perche' raccomanda, o perche' non puo' farlo. */
  reasons: string[];
  deltas: {
    /** (B-A)/A in % sul costo/task riuscito; negativo = B piu' economico. */
    costPerSuccessfulTaskPercent: number | null;
    successRatePoints: number | null;
    escalationRatePoints: number | null;
    regressionRatePoints: number | null;
  };
  skippedRows: number;
}

export interface CompareRouterABOptions {
  category: string;
  a: RouterOutcomeSelector;
  b: RouterOutcomeSelector;
  aLabel?: string;
  bLabel?: string;
  minSample?: number;
  successRateTolerance?: number;
  categories?: string[] | null;
}

function selectorLabel(selector: RouterOutcomeSelector, fallback: string): string {
  const parts = [
    selector.tier ? normalizeRouterTier(selector.tier) : null,
    selector.model ? normalizeRouterModel(selector.model) : null,
    selector.provider ? normalizeRouterProvider(selector.provider) : null,
    selector.plan ? normalizeRouterPlan(selector.plan) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : fallback;
}

function matchesSelector(row: RouterOutcome, selector: RouterOutcomeSelector): boolean {
  if (selector.provider && row.provider !== normalizeRouterProvider(selector.provider)) return false;
  if (selector.plan && row.plan !== normalizeRouterPlan(selector.plan)) return false;
  if (selector.tier && row.tier !== normalizeRouterTier(selector.tier)) return false;
  if (selector.model && row.model.toLowerCase() !== normalizeRouterModel(selector.model).toLowerCase()) return false;
  return true;
}

function selectorIdentity(
  selector: RouterOutcomeSelector,
  category: string,
  key: string,
): Pick<RouterOutcomeCell, 'key' | 'provider' | 'plan' | 'category' | 'tier' | 'model'> {
  return {
    key,
    provider: selector.provider ? normalizeRouterProvider(selector.provider) : null,
    plan: selector.plan ? normalizeRouterPlan(selector.plan) : null,
    category,
    tier: selector.tier ? normalizeRouterTier(selector.tier) : null,
    model: selector.model ? normalizeRouterModel(selector.model) : null,
  };
}

/**
 * Confronta due celle della STESSA categoria (es. lightweight vs versatile
 * su Debug). Raccomanda solo se: entrambe >= minSample task, costo/task
 * riuscito calcolabile per entrambe (crediti noti su tutti i task, almeno
 * un successo), regressioni dichiarate su tutti i task e non superiori nel
 * vincitore, success-rate del vincitore non inferiore oltre la tolleranza,
 * stesso provider (crediti Copilot e Ollama non sono la stessa valuta),
 * celle non sovrapposte. Altrimenti recommendation=null e reasons spiega.
 */
export function compareRouterAB(
  rows: readonly RouterOutcomeInput[],
  options: CompareRouterABOptions,
): RouterABComparison {
  const minSample = Math.max(1, Math.floor(options.minSample ?? ROUTER_OUTCOME_MIN_SAMPLE));
  const tolerance = options.successRateTolerance ?? ROUTER_AB_SUCCESS_RATE_TOLERANCE;
  const categories = normalizeTaskCategories(options.categories);
  const category = canonicalCategory(options.category, categories) ?? (options.category?.trim() || UNCLASSIFIED_CATEGORY);
  const aLabel = options.aLabel ?? selectorLabel(options.a, 'A');
  const bLabel = options.bLabel ?? selectorLabel(options.b, 'B');

  const { valid, skipped } = validRows(rows, options.categories);
  const inCategory = valid.filter((r) => r.category === category);
  const aRows = inCategory.filter((r) => matchesSelector(r, options.a));
  const bRows = inCategory.filter((r) => matchesSelector(r, options.b));
  const overlap = aRows.some((r) => bRows.includes(r));

  const a = summarize(aRows, selectorIdentity(options.a, category, `A:${aLabel}`), minSample);
  const b = summarize(bRows, selectorIdentity(options.b, category, `B:${bLabel}`), minSample);
  const sufficientSample = a.sampleSufficient && b.sampleSufficient;

  const reasons: string[] = [];
  let recommendation: 'a' | 'b' | null = null;

  if (overlap) {
    reasons.push('Celle A e B sovrapposte: gli stessi task cadono in entrambe, confronto non valido.');
  }
  if (!sufficientSample) {
    reasons.push(
      `Campione insufficiente su ${category}: A ${a.tasks}/${minSample} task, B ${b.tasks}/${minSample}. Nessuna raccomandazione automatica sotto ${minSample} task per cella.`,
    );
  }
  const providers = new Set([...aRows, ...bRows].map((r) => r.provider));
  const mixedProvider = providers.size > 1;
  if (mixedProvider) {
    reasons.push('Provider diversi tra le celle: crediti Copilot e Ollama non sono confrontabili come stessa valuta, nessuna raccomandazione.');
  }
  for (const [label, cell] of [[aLabel, a], [bLabel, b]] as const) {
    if (cell.tasks > 0 && cell.creditsCoverage < 1) {
      reasons.push(`${label}: crediti ignoti su ${cell.tasks - cell.creditsKnownTasks}/${cell.tasks} task, costo/task riuscito non calcolabile senza sottostimarlo.`);
    } else if (cell.tasks > 0 && cell.successes === 0) {
      reasons.push(`${label}: nessun task riuscito, costo/task riuscito non definito.`);
    }
    if (cell.tasks > 0 && cell.regressionCoverage < 1) {
      reasons.push(`${label}: regressioni non dichiarate su ${cell.tasks - cell.regressionDeclaredTasks}/${cell.tasks} task, non si puo' escludere che il risparmio costi regressioni.`);
    }
  }

  const comparable = !overlap && sufficientSample && !mixedProvider
    && a.costPerSuccessfulTask !== null && b.costPerSuccessfulTask !== null
    && a.regressionCoverage === 1 && b.regressionCoverage === 1;

  if (comparable) {
    const costA = a.costPerSuccessfulTask as number;
    const costB = b.costPerSuccessfulTask as number;
    if (Math.abs(costA - costB) < 1e-9) {
      reasons.push(`Pareggio sul costo/task riuscito (${formatCredits(costA)} crediti): nessuna raccomandazione, scegli per successi/regressioni o raccogli altri task.`);
    } else {
      const winnerIsA = costA < costB;
      const winner = winnerIsA ? a : b;
      const loser = winnerIsA ? b : a;
      const winnerLabel = winnerIsA ? aLabel : bLabel;
      const loserLabel = winnerIsA ? bLabel : aLabel;
      const regressionOk = (winner.regressionRate ?? 0) <= (loser.regressionRate ?? 0);
      const successOk = (winner.successRate ?? 0) >= (loser.successRate ?? 0) - tolerance;
      if (!regressionOk) {
        reasons.push(
          `${winnerLabel} costa meno per task riuscito (${formatCredits(winner.costPerSuccessfulTask)} contro ${formatCredits(loser.costPerSuccessfulTask)} crediti) ma ha piu' regressioni (${formatRatePercent(winner.regressionRate)} contro ${formatRatePercent(loser.regressionRate)}): non raccomandato.`,
        );
      }
      if (!successOk) {
        reasons.push(
          `${winnerLabel} costa meno per task riuscito ma riesce molto meno (${formatRatePercent(winner.successRate)} contro ${formatRatePercent(loser.successRate)}, oltre la tolleranza di ${Math.round(tolerance * 100)} punti): non raccomandato, il tempo umano non e' nei crediti.`,
        );
      }
      if (regressionOk && successOk) {
        recommendation = winnerIsA ? 'a' : 'b';
        const saving = loser.costPerSuccessfulTask
          ? (1 - (winner.costPerSuccessfulTask as number) / loser.costPerSuccessfulTask) * 100
          : 0;
        reasons.push(
          `Raccomandato ${winnerLabel} su ${category}: ${formatCredits(winner.costPerSuccessfulTask)} crediti/task riuscito contro ${formatCredits(loser.costPerSuccessfulTask)} di ${loserLabel} (-${saving.toFixed(0)}%), successi ${formatRatePercent(winner.successRate)} contro ${formatRatePercent(loser.successRate)}, escalation ${formatRatePercent(winner.escalationRate)} contro ${formatRatePercent(loser.escalationRate)}, regressioni ${formatRatePercent(winner.regressionRate)} contro ${formatRatePercent(loser.regressionRate)}, campione ${winner.tasks} e ${loser.tasks} task.`,
        );
      }
    }
  }

  const points = (x: number | null, y: number | null): number | null =>
    x === null || y === null ? null : (y - x) * 100;
  return {
    category,
    minSample,
    aLabel,
    bLabel,
    a,
    b,
    sufficientSample,
    recommendation,
    recommended: recommendation === 'a' ? a : recommendation === 'b' ? b : null,
    reasons,
    deltas: {
      costPerSuccessfulTaskPercent:
        a.costPerSuccessfulTask !== null && b.costPerSuccessfulTask !== null && a.costPerSuccessfulTask > 0
          ? ((b.costPerSuccessfulTask - a.costPerSuccessfulTask) / a.costPerSuccessfulTask) * 100
          : null,
      successRatePoints: points(a.successRate, b.successRate),
      escalationRatePoints: points(a.escalationRate, b.escalationRate),
      regressionRatePoints: points(a.regressionRate, b.regressionRate),
    },
    skippedRows: skipped,
  };
}

// --- Formattazione per dashboard ---------------------------------------------

const creditsFormat = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });

/** Crediti con virgola italiana, max 2 decimali; null = 'n.d.'. */
export function formatCredits(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? 'n.d.'
    : creditsFormat.format(value);
}

/** Rate 0..1 come percentuale intera; null = 'n.d.'. */
export function formatRatePercent(rate: number | null | undefined): string {
  return rate === null || rate === undefined || !Number.isFinite(rate)
    ? 'n.d.'
    : `${Math.round(rate * 100)}%`;
}

/** Riga dashboard per una cella: numeri misurati + stato campione. */
export function formatRouterOutcomeCell(cell: RouterOutcomeCell): string {
  const identity = [cell.category, cell.tier, cell.model,
    cell.provider ? `${cell.provider}${cell.plan ? `/${cell.plan}` : ''}` : null]
    .filter(Boolean).join(' · ');
  const base = `${identity || 'Totale'}: ${cell.tasks} task, successi ${formatRatePercent(cell.successRate)}, `
    + `escalation ${formatRatePercent(cell.escalationRate)}, `
    + `${formatCredits(cell.costPerSuccessfulTask)} crediti/task riuscito`;
  if (!cell.sampleSufficient) {
    return `${base} — campione insufficiente (${cell.tasks}/${cell.minSample} task), nessuna raccomandazione automatica.`;
  }
  const regression = cell.regressionCoverage === 1
    ? `, regressioni ${formatRatePercent(cell.regressionRate)}`
    : `, regressioni dichiarate ${cell.regressionDeclaredTasks}/${cell.tasks} task`;
  const duration = cell.avgDurationMs !== null
    ? `, durata media ${Math.round(cell.avgDurationMs / 1000)}s su ${cell.durationKnownTasks} task`
    : '';
  return `${base}${regression}${duration}.`;
}

/** Testo pronto per dashboard del confronto A/B, motivi inclusi. */
export function formatRouterABComparison(comparison: RouterABComparison): string {
  const lines = [
    `A/B ${comparison.category}: A ${comparison.aLabel} contro B ${comparison.bLabel} (campione minimo ${comparison.minSample} task/cella).`,
    `A — ${formatRouterOutcomeCell(comparison.a)}`,
    `B — ${formatRouterOutcomeCell(comparison.b)}`,
    ...comparison.reasons,
  ];
  return lines.join('\n');
}
