// Catalogo versionato modelli/prezzi/piani per il Router 60s Tech (0.3.0).
//
// Solo dati: il catalogo remoto (plans.json) viene validato con schema stretto
// prima dell'uso; qualsiasi anomalia -> null e il chiamante usa il fallback
// bundled qui sotto. Nessun codice, URL eseguibile o campo sconosciuto passa.
//
// Regole di prodotto codificate nello schema:
// - niente modelli locali nel catalogo router: Ollama solo modelli ":cloud";
// - Copilot Free/Student sono auto-only: nessun modello nominativo eleggibile;
// - piani legacy annuali: premium requests, la matrice prezzi token non vale;
// - Business/Enterprise: eleggibilita' massima, policy admin puo' restringere;
// - prezzo null = "non dichiarato" dalla fonte, mai zero/gratis.

export type ModelProvider = 'copilot' | 'ollama-cloud';
export type ModelTier = 'lightweight' | 'versatile' | 'powerful';
export type ModelStatus = 'ga' | 'preview' | 'retired';
export type ModelCaution = 'data-policy-review' | 'availability-unverified' | 'cached-price-unverified';
export type ModelSelection = 'auto-only' | 'named' | 'legacy';

export const MODEL_PROVIDERS: readonly ModelProvider[] = ['copilot', 'ollama-cloud'];
export const MODEL_TIERS: readonly ModelTier[] = ['lightweight', 'versatile', 'powerful'];
export const COPILOT_PLAN_IDS = [
  'free', 'student', 'pro', 'proPlus', 'max', 'business', 'enterprise', 'legacyPro', 'legacyProPlus',
] as const;
export const OLLAMA_PLAN_IDS = ['payAsYouGo', 'pro', 'max'] as const;
/** Piani Copilot con selezione nominativa dei modelli del catalogo. */
export const COPILOT_NAMED_PLAN_IDS = ['pro', 'proPlus', 'max', 'business', 'enterprise'] as const;

export interface LongContextPricing {
  /** Soglia token di input oltre la quale valgono questi prezzi. */
  thresholdInputTokens: number;
  input: number | null;
  cachedInput: number | null;
  cacheWrite: number | null;
  output: number | null;
}

/** Prezzi USD per milione di token. null = non dichiarato dalla fonte. */
export interface ModelPricing {
  input: number | null;
  cachedInput: number | null;
  cacheWrite: number | null;
  output: number | null;
  currency: 'USD';
  perTokens: 1000000;
  longContext: LongContextPricing | null;
}

export interface CatalogModel {
  /** Id stabile del catalogo (slug). Non e' necessariamente l'id runtime VS Code. */
  id: string;
  /** Id runtime verificato nel client, se noto; null = usare il nome display. */
  runtimeId: string | null;
  /** Nome display esatto, es. "Claude Sonnet 5.6" o "glm-5.3:cloud". */
  name: string;
  aliases?: string[];
  provider: ModelProvider;
  tier: ModelTier;
  status: ModelStatus;
  /**
   * Piani per cui il modello e' eleggibile. Per provider copilot solo piani
   * nominativi (pro/proPlus/max/business/enterprise); per ollama-cloud solo
   * payAsYouGo/pro/max. Vuoto = non raccomandabile dal router (ritirato o
   * disponibilita' non verificata).
   */
  eligiblePlans: string[];
  pricing: ModelPricing;
  /** Sostituto consigliato (id catalogo) se ritirato/rinominato, altrimenti null. */
  replacementId: string | null;
  /** true = solo eccezione dichiarata, mai default del router. */
  exceptionOnly?: boolean;
  caution?: ModelCaution;
  verifiedAt: string;
  source: string;
}

export interface CopilotPlanConfig {
  aiCredits?: number | null;
  premiumRequests?: number;
  completions?: number;
  perUserPool?: boolean;
  baseCredits?: number;
  flexCredits?: number;
  modelSelection?: ModelSelection;
  policyManaged?: boolean;
}

export interface OllamaPlanConfig {
  priceUsd?: number;
  annualPriceUsd?: number;
  includedUsd?: number | null;
  concurrentRequests?: number;
  unlimited?: boolean;
}

export interface PlansConfig {
  schemaVersion: number;
  catalogVersion?: string;
  updatedAt: string;
  source: string;
  note?: string;
  plans: Record<string, CopilotPlanConfig>;
  ollama?: { source: string; plans: Record<string, OllamaPlanConfig> };
  models?: CatalogModel[];
}

/** Il catalogo completo coincide con la config piani validata (schema v2). */
export type ModelCatalog = PlansConfig & { catalogVersion: string; models: CatalogModel[] };

// ---------------------------------------------------------------------------
// Dati bundled, verificati 29/12/2026 sulle fonti ufficiali in `source`.
// plans.json nel repo contiene gli stessi dati (test di parita' dedicato):
// il file serve la config remota, questa copia e' il fallback offline.
// ---------------------------------------------------------------------------

const VERIFIED_AT = '2026-12-29';
const COPILOT_SOURCE = 'https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing';
const OLLAMA_SOURCE = 'https://ollama.com/pricing';

const PRO_PLANS = ['pro', 'proPlus', 'max', 'business', 'enterprise'];
const PREMIUM_PLANS = ['proPlus', 'max', 'business', 'enterprise'];
/** Haiku 4.5 non e' incluso nel piano Max secondo la tabella piani. */
const PRO_NO_MAX_PLANS = ['pro', 'proPlus', 'business', 'enterprise'];
const OLLAMA_PLANS = ['payAsYouGo', 'pro', 'max'];

function pricing(
  input: number | null,
  cachedInput: number | null,
  cacheWrite: number | null,
  output: number | null,
  longContext: LongContextPricing | null = null,
): ModelPricing {
  return { input, cachedInput, cacheWrite, output, currency: 'USD', perTokens: 1000000, longContext };
}

function copilotModel(partial: Partial<CatalogModel> & Pick<CatalogModel, 'id' | 'name' | 'tier' | 'eligiblePlans' | 'pricing'>): CatalogModel {
  return {
    runtimeId: null,
    provider: 'copilot',
    status: 'ga',
    replacementId: null,
    verifiedAt: VERIFIED_AT,
    source: COPILOT_SOURCE,
    ...partial,
  };
}

function ollamaModel(partial: Partial<CatalogModel> & Pick<CatalogModel, 'id' | 'tier' | 'pricing'>): CatalogModel {
  return {
    runtimeId: partial.id,
    name: partial.id,
    provider: 'ollama-cloud',
    status: 'ga',
    eligiblePlans: [...OLLAMA_PLANS],
    replacementId: null,
    verifiedAt: VERIFIED_AT,
    source: OLLAMA_SOURCE,
    ...partial,
  };
}

const BUNDLED_MODELS: CatalogModel[] = [
  // --- Copilot Lightweight ---
  copilotModel({
    id: 'mai-code-2-flash', name: 'MAI Code 2 Flash', tier: 'lightweight',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(0.05, 0.005, null, 0.25),
  }),
  copilotModel({
    id: 'gpt-6-luna', name: 'GPT-6 Luna', tier: 'lightweight',
    eligiblePlans: [...PRO_PLANS],
    pricing: pricing(0.10, 0.01, 0.125, 0.50, {
      thresholdInputTokens: 272000, input: 0.20, cachedInput: null, cacheWrite: null, output: 1.00,
    }),
  }),
  copilotModel({
    id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', aliases: ['Haiku 5.5'], tier: 'lightweight',
    eligiblePlans: [...PRO_PLANS],
    pricing: pricing(0.10, 0.01, 0.125, 0.50, {
      thresholdInputTokens: 100000, input: 0.50, cachedInput: null, cacheWrite: null, output: 2.50,
    }),
  }),
  copilotModel({
    id: 'gpt-5-6-luna', name: 'GPT-5.6 Luna', tier: 'lightweight',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(0.20, 0.02, 0.25, 1.20),
  }),
  copilotModel({
    // A listino, ma disponibilita' client/piano VS Code non verificata:
    // nessun piano eleggibile finche' non viene confermata.
    id: 'gpt-5-4-nano', name: 'GPT-5.4 nano', tier: 'lightweight',
    eligiblePlans: [], caution: 'availability-unverified',
    pricing: pricing(0.20, 0.02, null, 1.25),
  }),
  // --- Copilot Versatile ---
  copilotModel({
    id: 'gpt-6-1-terra', name: 'GPT-6.1 Terra', tier: 'versatile',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(1.00, 0.05, 1.25, 5.00),
  }),
  copilotModel({
    id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', aliases: ['Haiku 4.5'], tier: 'versatile',
    eligiblePlans: [...PRO_NO_MAX_PLANS], pricing: pricing(1.00, 0.10, 1.25, 5.00),
  }),
  copilotModel({
    id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', tier: 'versatile',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(1.50, 0.075, null, 7.50),
  }),
  copilotModel({
    id: 'gemini-4-helium', name: 'Gemini 4 Helium', tier: 'versatile',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(1.50, 0.075, null, 7.50),
  }),
  copilotModel({
    id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', aliases: ['Sonnet 5.5'], tier: 'versatile',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(2.00, 0.10, 2.50, 10.00),
  }),
  copilotModel({
    id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', aliases: ['Sonnet 5.6'], tier: 'versatile',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(2.00, 0.10, 2.50, 10.00),
  }),
  // --- Copilot Powerful ---
  copilotModel({
    // Categoria Powerful a prezzo basso: candidato da validare con A/B,
    // categoria e prezzo non provano il success-rate.
    id: 'mai-code-2', name: 'MAI Code 2', tier: 'powerful',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(0.50, 0.025, null, 2.50),
  }),
  copilotModel({
    id: 'gpt-5-3-codex', name: 'GPT-5.3-Codex', tier: 'powerful',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(1.75, 0.175, null, 14.00),
  }),
  copilotModel({
    id: 'kimi-k3-1-pro', name: 'Kimi K3.1 Pro', tier: 'powerful',
    eligiblePlans: [...PRO_PLANS], pricing: pricing(2.00, 0.20, null, 10.00),
  }),
  // Prezzo cached dei Sol non attribuito con certezza alla singola versione
  // nella verifica 29/12/2026 (0,20 o 0,10): resta null = non dichiarato.
  copilotModel({
    id: 'gpt-6-sol', name: 'GPT-6 Sol', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], caution: 'cached-price-unverified',
    pricing: pricing(2.00, null, 2.50, 10.00),
  }),
  copilotModel({
    id: 'gpt-6-1-sol', name: 'GPT-6.1 Sol', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], caution: 'cached-price-unverified',
    pricing: pricing(2.00, null, 2.50, 10.00),
  }),
  copilotModel({
    id: 'gpt-6-2-sol', name: 'GPT-6.2 Sol', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], caution: 'cached-price-unverified',
    pricing: pricing(2.00, null, 2.50, 10.00),
  }),
  copilotModel({
    id: 'claude-opus-5-5', name: 'Claude Opus 5.5', aliases: ['Opus 5.5'], tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], pricing: pricing(4.00, 0.20, 5.00, 20.00),
  }),
  copilotModel({
    id: 'claude-opus-5-6', name: 'Claude Opus 5.6', aliases: ['Opus 5.6'], tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], pricing: pricing(4.00, 0.20, 5.00, 20.00),
  }),
  copilotModel({
    id: 'gpt-5-6-sol', name: 'GPT-5.6 Sol', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], pricing: pricing(4.00, 0.40, 5.00, 20.00),
  }),
  copilotModel({
    id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], pricing: pricing(4.00, 0.20, null, 20.00),
  }),
  copilotModel({
    id: 'gpt-6-2-astra', name: 'GPT-6.2 Astra', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], exceptionOnly: true,
    pricing: pricing(8.00, 0.40, 10.00, 40.00),
  }),
  copilotModel({
    id: 'gpt-6-3-astra', name: 'GPT-6.3 Astra', tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], exceptionOnly: true,
    pricing: pricing(8.00, 0.40, 10.00, 40.00),
  }),
  copilotModel({
    id: 'claude-fable-5-2', name: 'Claude Fable 5.2', aliases: ['Fable 5.2'], tier: 'powerful',
    eligiblePlans: [...PREMIUM_PLANS], exceptionOnly: true, caution: 'data-policy-review',
    pricing: pricing(8.00, 0.20, 10.00, 40.00),
  }),
  // --- Ritirati noti (per migrazione dei vecchi default) ---
  copilotModel({
    // Assente dal listino verificato 29/12/2026: era il vecchio default premium.
    id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', aliases: ['Sonnet 4.5'], tier: 'versatile',
    status: 'retired', eligiblePlans: [], replacementId: 'claude-sonnet-5-6',
    pricing: pricing(null, null, null, null),
  }),
  // --- Ollama cloud (provider separato, solo :cloud, niente locale) ---
  ollamaModel({
    id: 'glm-5.3-flash:cloud', tier: 'lightweight',
    pricing: pricing(0.15, 0.03, null, 0.50),
  }),
  ollamaModel({
    id: 'glm-5.3:cloud', tier: 'powerful',
    pricing: pricing(1.40, 0.26, null, 4.40),
  }),
  ollamaModel({
    id: 'glm-5.4:cloud', tier: 'powerful',
    pricing: pricing(1.40, 0.26, null, 4.40),
  }),
];

const BUNDLED_CATALOG: ModelCatalog = {
  schemaVersion: 2,
  catalogVersion: '2026.12.29.1',
  updatedAt: VERIFIED_AT,
  source: COPILOT_SOURCE,
  note: 'Prezzi USD per milione di token; null = non dichiarato dalla fonte, mai gratis. '
    + 'Free/Student auto-only, legacy a premium requests. Business/Enterprise: eleggibilita massima, policy admin puo restringere. '
    + 'Ollama solo modelli :cloud nel router; piano local resta solo per il monitoraggio esistente.',
  plans: {
    free: { aiCredits: null, completions: 2000, modelSelection: 'auto-only' },
    student: { aiCredits: null, modelSelection: 'auto-only' },
    pro: { aiCredits: 1500, baseCredits: 1000, flexCredits: 500, modelSelection: 'named' },
    proPlus: { aiCredits: 7000, baseCredits: 3900, flexCredits: 3100, modelSelection: 'named' },
    max: { aiCredits: 20000, baseCredits: 10000, flexCredits: 10000, modelSelection: 'named' },
    business: { aiCredits: 1900, perUserPool: true, modelSelection: 'named', policyManaged: true },
    enterprise: { aiCredits: 3900, perUserPool: true, modelSelection: 'named', policyManaged: true },
    legacyPro: { premiumRequests: 300, modelSelection: 'legacy' },
    legacyProPlus: { premiumRequests: 1500, modelSelection: 'legacy' },
  },
  ollama: {
    source: OLLAMA_SOURCE,
    plans: {
      payAsYouGo: { priceUsd: 0, includedUsd: 0, concurrentRequests: 3 },
      pro: { priceUsd: 20, annualPriceUsd: 200, includedUsd: 60, concurrentRequests: 3 },
      max: { priceUsd: 100, includedUsd: 300, concurrentRequests: 10 },
      local: { priceUsd: 0, includedUsd: null, unlimited: true },
    },
  },
  models: BUNDLED_MODELS,
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Copia profonda del catalogo bundled (fallback offline). */
export function getBundledCatalog(): ModelCatalog {
  return clone(BUNDLED_CATALOG);
}

// ---------------------------------------------------------------------------
// Validazione stretta della config remota. Solo dati JSON: chiavi sconosciute,
// tipi errati, numeri negativi/enormi, URL non https e campi pericolosi
// (script, command, __proto__, ...) fanno rifiutare l'intera config.
// Schema v1 (solo limiti piano, senza catalogo) viene normalizzato a v2
// innestando il catalogo bundled, per compatibilita' con cache/remote vecchi.
// ---------------------------------------------------------------------------

const MAX_CREDITS = 1000000;
const MAX_PRICE_USD_PER_MTOK = 1000;
const MAX_MODELS = 500;
const ID_PATTERN = /^[a-z0-9][a-z0-9._:-]*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  // Solo oggetti plain da JSON: prototipi manomessi/classi vengono rifiutati.
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[], required: readonly string[] = []): boolean {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) return false;
  }
  for (const key of required) {
    if (!(key in obj)) return false;
  }
  return true;
}

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_PATTERN.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 300) return false;
  try {
    const url = new URL(v);
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isBoundedString(v: unknown, maxLength: number): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLength && !/[\u0000-\u001f\u007f<>]/.test(v);
}

function isNumberInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function isIntInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

function isPrice(v: unknown): v is number | null {
  return v === null || isNumberInRange(v, 0, MAX_PRICE_USD_PER_MTOK);
}

function validatePricing(raw: unknown, status: ModelStatus): boolean {
  if (!isRecord(raw)) return false;
  const fields = ['input', 'cachedInput', 'cacheWrite', 'output', 'currency', 'perTokens', 'longContext'];
  if (!hasOnlyKeys(raw, fields, fields)) return false;
  if (raw.currency !== 'USD' || raw.perTokens !== 1000000) return false;
  for (const field of ['input', 'cachedInput', 'cacheWrite', 'output']) {
    if (!isPrice(raw[field])) return false;
  }
  // Un modello raccomandabile deve avere prezzo input/output dichiarato.
  if (status !== 'retired' && (raw.input === null || raw.output === null)) return false;
  if (typeof raw.cachedInput === 'number' && typeof raw.input === 'number' && raw.cachedInput > raw.input) return false;
  if (raw.longContext === null) return true;
  const long = raw.longContext;
  if (!isRecord(long)) return false;
  const longFields = ['thresholdInputTokens', 'input', 'cachedInput', 'cacheWrite', 'output'];
  if (!hasOnlyKeys(long, longFields, longFields)) return false;
  if (!isIntInRange(long.thresholdInputTokens, 1000, 10000000)) return false;
  for (const field of ['input', 'cachedInput', 'cacheWrite', 'output']) {
    if (!isPrice(long[field])) return false;
  }
  if (typeof long.cachedInput === 'number' && typeof long.input === 'number' && long.cachedInput > long.input) return false;
  // Il long-context non puo' costare meno del tier default.
  if (typeof long.input === 'number' && typeof raw.input === 'number' && long.input < raw.input) return false;
  if (typeof long.output === 'number' && typeof raw.output === 'number' && long.output < raw.output) return false;
  return true;
}

function validateModels(raw: unknown): boolean {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MODELS) return false;
  const fields = [
    'id', 'runtimeId', 'name', 'aliases', 'provider', 'tier', 'status',
    'eligiblePlans', 'pricing', 'replacementId', 'exceptionOnly', 'caution', 'verifiedAt', 'source',
  ];
  const required = [
    'id', 'runtimeId', 'name', 'provider', 'tier', 'status',
    'eligiblePlans', 'pricing', 'replacementId', 'verifiedAt', 'source',
  ];
  const ids = new Set<string>();
  const namesByProvider = new Set<string>();
  let copilotCount = 0;
  let ollamaCount = 0;
  for (let i = 0; i < raw.length; i++) {
    if (!(i in raw)) return false;
    const m = raw[i];
    if (!isRecord(m) || !hasOnlyKeys(m, fields, required)) return false;
    if (typeof m.id !== 'string' || m.id.length > 80 || !ID_PATTERN.test(m.id)) return false;
    if (ids.has(m.id)) return false;
    ids.add(m.id);
    if (m.runtimeId !== null && (typeof m.runtimeId !== 'string' || m.runtimeId.length > 120 || !ID_PATTERN.test(m.runtimeId))) return false;
    if (!isBoundedString(m.name, 80)) return false;
    if (m.aliases !== undefined) {
      if (!Array.isArray(m.aliases) || m.aliases.length > 8) return false;
      const seen = new Set<string>();
      for (const alias of m.aliases) {
        if (!isBoundedString(alias, 80) || seen.has(alias.toLowerCase())) return false;
        seen.add(alias.toLowerCase());
      }
    }
    if (m.provider !== 'copilot' && m.provider !== 'ollama-cloud') return false;
    if (!MODEL_TIERS.includes(m.tier as ModelTier)) return false;
    if (m.status !== 'ga' && m.status !== 'preview' && m.status !== 'retired') return false;
    const nameKey = `${m.provider}:${(m.name as string).toLowerCase()}`;
    if (namesByProvider.has(nameKey)) return false;
    namesByProvider.add(nameKey);
    for (const alias of (m.aliases as string[] | undefined) ?? []) {
      const aliasKey = `${m.provider}:${alias.toLowerCase()}`;
      if (namesByProvider.has(aliasKey)) return false;
      namesByProvider.add(aliasKey);
    }
    if (!Array.isArray(m.eligiblePlans) || m.eligiblePlans.length > 9) return false;
    const allowedPlans: readonly string[] = m.provider === 'copilot' ? COPILOT_NAMED_PLAN_IDS : OLLAMA_PLAN_IDS;
    const seenPlans = new Set<string>();
    for (const plan of m.eligiblePlans) {
      if (typeof plan !== 'string' || !allowedPlans.includes(plan) || seenPlans.has(plan)) return false;
      seenPlans.add(plan);
    }
    if (m.status === 'retired' && m.eligiblePlans.length > 0) return false;
    if (m.provider === 'ollama-cloud') {
      ollamaCount++;
      // Niente locale nel catalogo router: solo modelli cloud.
      if (!m.id.endsWith(':cloud') || !(m.name as string).endsWith(':cloud')) return false;
      if (typeof m.runtimeId === 'string' && !m.runtimeId.endsWith(':cloud')) return false;
    } else {
      copilotCount++;
      if (m.id.endsWith(':cloud') || (m.name as string).endsWith(':cloud')) return false;
    }
    if (!validatePricing(m.pricing, m.status as ModelStatus)) return false;
    if (m.replacementId !== null && (typeof m.replacementId !== 'string' || !ID_PATTERN.test(m.replacementId))) return false;
    if (m.exceptionOnly !== undefined && typeof m.exceptionOnly !== 'boolean') return false;
    if (m.caution !== undefined
      && m.caution !== 'data-policy-review'
      && m.caution !== 'availability-unverified'
      && m.caution !== 'cached-price-unverified') return false;
    if (!isValidDate(m.verifiedAt) || !isHttpsUrl(m.source)) return false;
  }
  if (copilotCount === 0 || ollamaCount === 0) return false;
  // Sostituti: devono esistere, stesso provider, non ritirati, non se stessi.
  const byId = new Map((raw as CatalogModel[]).map((m) => [m.id, m]));
  for (const m of raw as CatalogModel[]) {
    if (m.replacementId === null) continue;
    const replacement = byId.get(m.replacementId);
    if (!replacement || replacement.id === m.id) return false;
    if (replacement.provider !== m.provider || replacement.status === 'retired') return false;
  }
  return true;
}

const PLAN_FIELDS = [
  'aiCredits', 'premiumRequests', 'completions', 'perUserPool',
  'baseCredits', 'flexCredits', 'modelSelection', 'policyManaged',
] as const;

function expectedSelection(planId: string): ModelSelection {
  if (planId === 'free' || planId === 'student') return 'auto-only';
  if (planId === 'legacyPro' || planId === 'legacyProPlus') return 'legacy';
  return 'named';
}

function validateCopilotPlan(planId: string, raw: unknown, schemaVersion: number): boolean {
  if (!isRecord(raw) || !hasOnlyKeys(raw, PLAN_FIELDS)) return false;
  const selection = expectedSelection(planId);
  if (schemaVersion === 2 && raw.modelSelection !== selection) return false;
  if (raw.modelSelection !== undefined && raw.modelSelection !== selection) return false;
  if (selection === 'auto-only') {
    if ('aiCredits' in raw && raw.aiCredits !== null) return false;
    if ('premiumRequests' in raw) return false;
  } else if (selection === 'legacy') {
    if (!isIntInRange(raw.premiumRequests, 1, MAX_CREDITS)) return false;
    if ('aiCredits' in raw && raw.aiCredits !== null) return false;
  } else {
    if (!isIntInRange(raw.aiCredits, 1, MAX_CREDITS)) return false;
    if ('premiumRequests' in raw) return false;
  }
  if ('completions' in raw) {
    if (selection !== 'auto-only' || !isIntInRange(raw.completions, 1, MAX_CREDITS)) return false;
  }
  const hasBase = 'baseCredits' in raw;
  const hasFlex = 'flexCredits' in raw;
  if (hasBase !== hasFlex) return false;
  if (hasBase) {
    if (selection !== 'named' || planId === 'business' || planId === 'enterprise') return false;
    if (!isIntInRange(raw.baseCredits, 0, MAX_CREDITS) || !isIntInRange(raw.flexCredits, 0, MAX_CREDITS)) return false;
    if ((raw.baseCredits as number) + (raw.flexCredits as number) !== raw.aiCredits) return false;
  }
  const pooled = planId === 'business' || planId === 'enterprise';
  if ('perUserPool' in raw && typeof raw.perUserPool !== 'boolean') return false;
  if ('policyManaged' in raw && typeof raw.policyManaged !== 'boolean') return false;
  if (schemaVersion === 2) {
    if (pooled && (raw.perUserPool !== true || raw.policyManaged !== true)) return false;
    if (!pooled && (raw.perUserPool === true || raw.policyManaged === true)) return false;
  }
  return true;
}

function validateOllama(raw: unknown, schemaVersion: number): boolean {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ['source', 'plans'], ['source', 'plans'])) return false;
  if (!isHttpsUrl(raw.source) || !isRecord(raw.plans)) return false;
  // 'local' resta solo per il monitoraggio esistente, fuori dal catalogo router.
  if (!hasOnlyKeys(raw.plans, ['payAsYouGo', 'pro', 'max', 'local'])) return false;
  const requiredPlans = schemaVersion === 2 ? ['payAsYouGo', 'pro', 'max'] : ['pro', 'max'];
  for (const key of requiredPlans) {
    if (!(key in raw.plans)) return false;
  }
  const fields = ['priceUsd', 'annualPriceUsd', 'includedUsd', 'concurrentRequests', 'unlimited'];
  for (const [key, value] of Object.entries(raw.plans)) {
    if (!isRecord(value) || !hasOnlyKeys(value, fields)) return false;
    for (const field of ['priceUsd', 'annualPriceUsd', 'includedUsd']) {
      if (field in value && value[field] !== null && !isNumberInRange(value[field], 0, MAX_CREDITS)) return false;
    }
    if ('concurrentRequests' in value && !isIntInRange(value.concurrentRequests, 0, 1000)) return false;
    if ('unlimited' in value && typeof value.unlimited !== 'boolean') return false;
    if (key === 'local') {
      if (value.unlimited !== true) return false;
      if ('includedUsd' in value && value.includedUsd !== null) return false;
    } else if (value.unlimited === true) {
      return false;
    }
    if ((key === 'pro' || key === 'max') && !isNumberInRange(value.includedUsd, 0.01, MAX_CREDITS)) return false;
    if (key === 'payAsYouGo' && schemaVersion === 2 && !isNumberInRange(value.includedUsd, 0, MAX_CREDITS)) return false;
  }
  return true;
}

/**
 * Validazione rigida della config piani/catalogo remota.
 * Ritorna una copia normalizzata (schema v2) o null se qualcosa non torna:
 * in quel caso il chiamante usa il fallback bundled.
 */
export function validatePlansConfig(raw: unknown): PlansConfig | null {
  if (!isRecord(raw)) return null;
  const topFields = ['schemaVersion', 'catalogVersion', 'updatedAt', 'source', 'note', 'plans', 'ollama', 'models'];
  if (!hasOnlyKeys(raw, topFields, ['schemaVersion', 'updatedAt', 'source', 'plans'])) return null;
  if (raw.schemaVersion !== 1 && raw.schemaVersion !== 2) return null;
  const schemaVersion = raw.schemaVersion;
  if (!isValidDate(raw.updatedAt) || !isHttpsUrl(raw.source)) return null;
  if (raw.note !== undefined && !isBoundedString(raw.note, 500)) return null;
  if (!isRecord(raw.plans) || !hasOnlyKeys(raw.plans, COPILOT_PLAN_IDS)) return null;
  const requiredPlans = schemaVersion === 2
    ? [...COPILOT_PLAN_IDS]
    : ['pro', 'proPlus', 'max', 'business', 'enterprise'];
  for (const planId of requiredPlans) {
    if (!(planId in raw.plans)) return null;
  }
  for (const [planId, plan] of Object.entries(raw.plans)) {
    if (!validateCopilotPlan(planId, plan, schemaVersion)) return null;
  }
  if (schemaVersion === 2) {
    if (typeof raw.catalogVersion !== 'string' || !/^\d{4}\.\d{2}\.\d{2}\.\d+$/.test(raw.catalogVersion)) return null;
    if (!validateOllama(raw.ollama, schemaVersion)) return null;
    if (!validateModels(raw.models)) return null;
    return clone(raw) as unknown as PlansConfig;
  }
  // Schema v1: niente catalogo misto, ollama opzionale.
  if ('catalogVersion' in raw || 'models' in raw) return null;
  if (raw.ollama !== undefined && !validateOllama(raw.ollama, schemaVersion)) return null;
  const bundled = getBundledCatalog();
  const mergedPlans: Record<string, CopilotPlanConfig> = {};
  for (const planId of COPILOT_PLAN_IDS) {
    mergedPlans[planId] = { ...bundled.plans[planId], ...(raw.plans[planId] as CopilotPlanConfig | undefined) };
    // La v1 non conosce base/flex: se il limite remoto differisce dal bundled,
    // la ripartizione bundled non e' piu' coerente e va rimossa, cosi' la
    // config normalizzata resta valida anche ri-validata come v2.
    const merged = mergedPlans[planId];
    if (typeof merged.baseCredits === 'number' && typeof merged.flexCredits === 'number'
      && merged.baseCredits + merged.flexCredits !== merged.aiCredits) {
      delete merged.baseCredits;
      delete merged.flexCredits;
    }
  }
  const remoteOllama = raw.ollama as PlansConfig['ollama'];
  const mergedOllamaPlans: Record<string, OllamaPlanConfig> = {};
  for (const key of ['payAsYouGo', 'pro', 'max', 'local']) {
    mergedOllamaPlans[key] = { ...bundled.ollama?.plans[key], ...remoteOllama?.plans[key] };
  }
  return {
    schemaVersion: 2,
    catalogVersion: bundled.catalogVersion,
    updatedAt: raw.updatedAt,
    source: raw.source,
    ...(raw.note !== undefined ? { note: raw.note } : {}),
    plans: mergedPlans,
    ollama: { source: remoteOllama?.source ?? bundled.ollama?.source ?? OLLAMA_SOURCE, plans: mergedOllamaPlans },
    models: bundled.models,
  };
}

/** Alias esplicito di validatePlansConfig (parse + validazione + normalizzazione). */
export function parsePlansConfig(raw: unknown): PlansConfig | null {
  return validatePlansConfig(raw);
}

/** Alias: il catalogo modelli viaggia dentro la stessa config versionata. */
export function parseModelCatalog(raw: unknown): ModelCatalog | null {
  const config = validatePlansConfig(raw);
  return config && config.catalogVersion && config.models ? (config as ModelCatalog) : null;
}

// ---------------------------------------------------------------------------
// API pure di lettura. `config` opzionale: se assente o non valida si usa il
// catalogo bundled (fallback). I risultati sono copie: mutarli non altera
// il catalogo.
// ---------------------------------------------------------------------------

function resolveCatalog(config?: PlansConfig | null): ModelCatalog {
  if (config) {
    const validated = parseModelCatalog(config);
    if (validated) return validated;
  }
  return getBundledCatalog();
}

export interface NormalizedPlan {
  /** Id piano normalizzato, oppure 'unknown' se non riconosciuto. */
  plan: string;
  provider: ModelProvider;
  known: boolean;
}

function normalizeProvider(provider?: string | null): ModelProvider | null {
  if (provider === undefined || provider === null || provider === 'copilot') return 'copilot';
  if (provider === 'ollama-cloud' || provider === 'ollama') return 'ollama-cloud';
  return null;
}

/**
 * Normalizza nomi piano liberi ("Pro+", "legacy-pro", "payg", "ollamaPro", ...)
 * in id catalogo + provider. Piano sconosciuto -> known=false (profilo prudente).
 */
export function normalizeRouterPlan(plan: string, provider?: string | null): NormalizedPlan {
  const normalizedProvider = normalizeProvider(provider);
  if (!normalizedProvider || typeof plan !== 'string') {
    return { plan: 'unknown', provider: 'copilot', known: false };
  }
  const key = plan.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const aliases: Record<string, NormalizedPlan> = {
    free: { plan: 'free', provider: 'copilot', known: true },
    student: { plan: 'student', provider: 'copilot', known: true },
    pro: { plan: 'pro', provider: normalizedProvider, known: true },
    'pro+': { plan: 'proPlus', provider: 'copilot', known: true },
    proplus: { plan: 'proPlus', provider: 'copilot', known: true },
    'pro-plus': { plan: 'proPlus', provider: 'copilot', known: true },
    max: { plan: 'max', provider: normalizedProvider, known: true },
    business: { plan: 'business', provider: 'copilot', known: true },
    enterprise: { plan: 'enterprise', provider: 'copilot', known: true },
    legacypro: { plan: 'legacyPro', provider: 'copilot', known: true },
    'legacy-pro': { plan: 'legacyPro', provider: 'copilot', known: true },
    legacyproplus: { plan: 'legacyProPlus', provider: 'copilot', known: true },
    'legacy-proplus': { plan: 'legacyProPlus', provider: 'copilot', known: true },
    'legacy-pro-plus': { plan: 'legacyProPlus', provider: 'copilot', known: true },
    'legacy-pro+': { plan: 'legacyProPlus', provider: 'copilot', known: true },
    payg: { plan: 'payAsYouGo', provider: 'ollama-cloud', known: true },
    payasyougo: { plan: 'payAsYouGo', provider: 'ollama-cloud', known: true },
    'pay-as-you-go': { plan: 'payAsYouGo', provider: 'ollama-cloud', known: true },
    ollamapro: { plan: 'pro', provider: 'ollama-cloud', known: true },
    'ollama-pro': { plan: 'pro', provider: 'ollama-cloud', known: true },
    ollamamax: { plan: 'max', provider: 'ollama-cloud', known: true },
    'ollama-max': { plan: 'max', provider: 'ollama-cloud', known: true },
  };
  // Gli id canonici camelCase arrivano gia' normalizzati dal plugin.
  if ((COPILOT_PLAN_IDS as readonly string[]).includes(plan) && normalizedProvider === 'copilot') {
    return { plan, provider: 'copilot', known: true };
  }
  if ((OLLAMA_PLAN_IDS as readonly string[]).includes(plan) && normalizedProvider === 'ollama-cloud') {
    return { plan, provider: 'ollama-cloud', known: true };
  }
  const found = aliases[key];
  if (!found) return { plan: 'unknown', provider: normalizedProvider, known: false };
  // Un piano Copilot nominativo richiesto sul provider Ollama (o viceversa)
  // non e' lo stesso piano: pro/max esistono in entrambi e restano separati.
  if (found.provider !== normalizedProvider && !(key === 'pro' || key === 'max')) {
    if (provider !== undefined && provider !== null) {
      return { plan: 'unknown', provider: normalizedProvider, known: false };
    }
  }
  return found;
}

function findModel(catalog: ModelCatalog, idOrName: string): CatalogModel | null {
  if (typeof idOrName !== 'string' || idOrName.trim().length === 0) return null;
  const needle = idOrName.trim().toLowerCase();
  const models = catalog.models;
  return (
    models.find((m) => m.id.toLowerCase() === needle)
    ?? models.find((m) => m.runtimeId !== null && m.runtimeId.toLowerCase() === needle)
    ?? models.find((m) => m.name.toLowerCase() === needle)
    ?? models.find((m) => (m.aliases ?? []).some((a) => a.toLowerCase() === needle))
    ?? null
  );
}

/** Modello per id catalogo (o runtimeId), copie incluse ritirati. */
export function modelById(id: string, config?: PlansConfig | null): CatalogModel | null {
  const catalog = resolveCatalog(config);
  const needle = typeof id === 'string' ? id.trim().toLowerCase() : '';
  const found = catalog.models.find(
    (m) => m.id.toLowerCase() === needle || (m.runtimeId !== null && m.runtimeId.toLowerCase() === needle),
  );
  return found ? clone(found) : null;
}

/** Modello per nome display o alias, case-insensitive. */
export function modelByName(name: string, config?: PlansConfig | null): CatalogModel | null {
  const found = findModel(resolveCatalog(config), name);
  return found ? clone(found) : null;
}

/** Modello per id, runtimeId, nome display o alias. */
export function modelByIdOrName(idOrName: string, config?: PlansConfig | null): CatalogModel | null {
  return modelByName(idOrName, config);
}

export interface EligibleModelsOptions {
  includePreview?: boolean;
  includeExceptionOnly?: boolean;
}

/**
 * Modelli nominativi eleggibili per piano/provider, in ordine di catalogo.
 * Free/Student/legacy/sconosciuto/locale -> lista vuota (auto-only o fuori
 * matrice token). I modelli exceptionOnly sono inclusi ma marcati, salvo
 * includeExceptionOnly=false.
 */
export function eligibleModels(
  plan: string,
  provider?: string | null,
  config?: PlansConfig | null,
  options?: EligibleModelsOptions,
): CatalogModel[] {
  const normalized = normalizeRouterPlan(plan, provider);
  if (!normalized.known) return [];
  const catalog = resolveCatalog(config);
  return catalog.models
    .filter((m) => m.provider === normalized.provider)
    .filter((m) => m.status === 'ga' || (options?.includePreview === true && m.status === 'preview'))
    .filter((m) => options?.includeExceptionOnly !== false || m.exceptionOnly !== true)
    .filter((m) => m.eligiblePlans.includes(normalized.plan))
    .map((m) => clone(m));
}

/** true se il modello (id o nome) e' eleggibile per piano/provider. */
export function isModelEligible(
  modelIdOrName: string,
  plan: string,
  provider?: string | null,
  config?: PlansConfig | null,
): boolean {
  const normalized = normalizeRouterPlan(plan, provider);
  if (!normalized.known) return false;
  const catalog = resolveCatalog(config);
  const model = findModel(catalog, modelIdOrName);
  if (!model || model.provider !== normalized.provider || model.status === 'retired') return false;
  return model.eligiblePlans.includes(normalized.plan);
}

/**
 * Limite mensile del piano: AI credits Copilot, premium requests per i
 * legacy, USD inclusi per Ollama. null = allowance non quantificata
 * (Free/Student) o piano sconosciuto.
 */
export function planCredits(plan: string, provider?: string | null, config?: PlansConfig | null): number | null;
export function planCredits(plan: string, config?: PlansConfig | null): number | null;
export function planCredits(
  plan: string,
  providerOrConfig?: string | PlansConfig | null,
  maybeConfig?: PlansConfig | null,
): number | null {
  const provider = typeof providerOrConfig === 'string' ? providerOrConfig : undefined;
  const config = typeof providerOrConfig === 'object' && providerOrConfig !== null ? providerOrConfig : maybeConfig;
  const normalized = normalizeRouterPlan(plan, provider);
  if (!normalized.known) return null;
  const catalog = resolveCatalog(config);
  if (normalized.provider === 'ollama-cloud') {
    const included = catalog.ollama?.plans[normalized.plan]?.includedUsd;
    return typeof included === 'number' ? included : null;
  }
  const planConfig = catalog.plans[normalized.plan];
  if (!planConfig) return null;
  if (typeof planConfig.aiCredits === 'number') return planConfig.aiCredits;
  if (typeof planConfig.premiumRequests === 'number') return planConfig.premiumRequests;
  return null;
}

export interface RouterPlanProfile {
  /** Id piano normalizzato, 'unknown' se non riconosciuto. */
  plan: string;
  provider: ModelProvider;
  known: boolean;
  billing: 'ai-credits' | 'premium-requests' | 'allowance' | 'ollama-usd' | 'unknown';
  modelSelection: ModelSelection | 'provider-catalog' | 'unknown';
  /** true = niente modelli nominativi nel frontmatter (Free/Student/sconosciuto). */
  autoOnly: boolean;
  namedModels: boolean;
  /** false per legacy: i prezzi token del catalogo non si applicano. */
  tokenPricingApplies: boolean;
  credits: number | null;
  premiumRequests: number | null;
  completions: number | null;
  baseCredits: number | null;
  flexCredits: number | null;
  perUserPool: boolean;
  policyManaged: boolean;
  /** Business/Enterprise: verificare a runtime che l'admin non abbia disabilitato modelli. */
  requiresRuntimePolicyCheck: boolean;
  /** Solo Ollama: USD di uso inclusi nel piano. */
  includedUsd: number | null;
  priceUsd: number | null;
  eligibleModelIds: string[];
  exceptionModelIds: string[];
  tiers: Record<ModelTier, string[]>;
  catalogVersion: string;
  updatedAt: string;
  source: string;
}

/**
 * Profilo router del piano: selezione modelli consentita, crediti, pool/policy
 * e modelli eleggibili per livello. Piano sconosciuto -> profilo prudente
 * auto-only senza modelli nominativi.
 */
export function routerPlanProfile(
  plan: string,
  provider?: string | null,
  config?: PlansConfig | null,
): RouterPlanProfile {
  const catalog = resolveCatalog(config);
  const normalized = normalizeRouterPlan(plan, provider);
  const eligible = normalized.known
    ? eligibleModels(normalized.plan, normalized.provider, catalog)
    : [];
  const tiers: Record<ModelTier, string[]> = { lightweight: [], versatile: [], powerful: [] };
  for (const model of eligible) {
    if (model.exceptionOnly !== true) tiers[model.tier].push(model.id);
  }
  const base: RouterPlanProfile = {
    plan: normalized.plan,
    provider: normalized.provider,
    known: normalized.known,
    billing: 'unknown',
    modelSelection: 'unknown',
    autoOnly: true,
    namedModels: false,
    tokenPricingApplies: false,
    credits: null,
    premiumRequests: null,
    completions: null,
    baseCredits: null,
    flexCredits: null,
    perUserPool: false,
    policyManaged: false,
    requiresRuntimePolicyCheck: false,
    includedUsd: null,
    priceUsd: null,
    eligibleModelIds: eligible.map((m) => m.id),
    exceptionModelIds: eligible.filter((m) => m.exceptionOnly === true).map((m) => m.id),
    tiers,
    catalogVersion: catalog.catalogVersion,
    updatedAt: catalog.updatedAt,
    source: normalized.provider === 'ollama-cloud' ? (catalog.ollama?.source ?? catalog.source) : catalog.source,
  };
  if (!normalized.known) return base;
  if (normalized.provider === 'ollama-cloud') {
    const ollamaPlan = catalog.ollama?.plans[normalized.plan];
    return {
      ...base,
      billing: 'ollama-usd',
      modelSelection: 'provider-catalog',
      autoOnly: false,
      namedModels: eligible.length > 0,
      tokenPricingApplies: true,
      credits: typeof ollamaPlan?.includedUsd === 'number' ? ollamaPlan.includedUsd : null,
      includedUsd: typeof ollamaPlan?.includedUsd === 'number' ? ollamaPlan.includedUsd : null,
      priceUsd: typeof ollamaPlan?.priceUsd === 'number' ? ollamaPlan.priceUsd : null,
    };
  }
  const planConfig = catalog.plans[normalized.plan];
  const selection = planConfig?.modelSelection ?? expectedSelection(normalized.plan);
  return {
    ...base,
    billing: selection === 'legacy' ? 'premium-requests' : selection === 'auto-only' ? 'allowance' : 'ai-credits',
    modelSelection: selection,
    autoOnly: selection === 'auto-only',
    namedModels: selection === 'named' && eligible.length > 0,
    tokenPricingApplies: selection === 'named',
    credits: typeof planConfig?.aiCredits === 'number' ? planConfig.aiCredits : null,
    premiumRequests: typeof planConfig?.premiumRequests === 'number' ? planConfig.premiumRequests : null,
    completions: typeof planConfig?.completions === 'number' ? planConfig.completions : null,
    baseCredits: typeof planConfig?.baseCredits === 'number' ? planConfig.baseCredits : null,
    flexCredits: typeof planConfig?.flexCredits === 'number' ? planConfig.flexCredits : null,
    perUserPool: planConfig?.perUserPool === true,
    policyManaged: planConfig?.policyManaged === true,
    requiresRuntimePolicyCheck: planConfig?.policyManaged === true,
  };
}
