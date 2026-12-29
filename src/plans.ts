// Config remota versionata dei limiti piano e del catalogo modelli
// (plans.json nel repo, schema e dati bundled in modelCatalog.ts).
// Solo dati JSON validati, mai codice remoto. Priorita' valori:
// override manuale > entitlement account > config remota > bundled.

import { getBundledCatalog, validatePlansConfig } from './modelCatalog';
import type { PlansConfig } from './modelCatalog';

export type {
  CatalogModel,
  CopilotPlanConfig,
  EligibleModelsOptions,
  LongContextPricing,
  ModelCatalog,
  ModelCaution,
  ModelPricing,
  ModelProvider,
  ModelSelection,
  ModelStatus,
  ModelTier,
  NormalizedPlan,
  OllamaPlanConfig,
  PlansConfig,
  RouterPlanProfile,
} from './modelCatalog';

export {
  COPILOT_NAMED_PLAN_IDS,
  COPILOT_PLAN_IDS,
  MODEL_PROVIDERS,
  MODEL_TIERS,
  OLLAMA_PLAN_IDS,
  eligibleModels,
  getBundledCatalog,
  isModelEligible,
  modelById,
  modelByIdOrName,
  modelByName,
  normalizeRouterPlan,
  parseModelCatalog,
  parsePlansConfig,
  planCredits,
  routerPlanProfile,
  validatePlansConfig,
} from './modelCatalog';

/** Catalogo/limiti bundled: fallback offline identico a plans.json nel repo. */
export const BUNDLED_PLANS: PlansConfig = getBundledCatalog();

export interface ResolvedLimit {
  value: number;
  source: 'override' | 'account' | 'remote' | 'bundled';
  sourceLabel: string;
}

export function resolveOllamaIncludedUsd(opts: { plan: string; overrideUsd: number; accountAllowanceUsd: number | null; remote: PlansConfig | null }): ResolvedLimit {
  if (opts.overrideUsd > 0) return { value: opts.overrideUsd, source: 'override', sourceLabel: 'override manuale USD' };
  if (opts.accountAllowanceUsd !== null && opts.accountAllowanceUsd > 0) return { value: opts.accountAllowanceUsd, source: 'account', sourceLabel: 'account Ollama (/api/balance)' };
  const remoteVal = opts.remote?.ollama?.plans[opts.plan]?.includedUsd;
  if (opts.remote && typeof remoteVal === 'number' && remoteVal > 0) return { value: remoteVal, source: 'remote', sourceLabel: `config remota ${opts.remote.updatedAt}` };
  const bundledVal = BUNDLED_PLANS.ollama?.plans[opts.plan]?.includedUsd;
  return { value: typeof bundledVal === 'number' ? bundledVal : 0, source: 'bundled', sourceLabel: `bundled ${BUNDLED_PLANS.updatedAt}` };
}

export function resolveLimit(opts: {
  plan: string;
  override: number;
  accountEntitlement: number;
  remote: PlansConfig | null;
  remoteFetchedAt?: string | null;
}): ResolvedLimit {
  if (opts.override > 0) return { value: opts.override, source: 'override', sourceLabel: 'override manuale' };
  if (opts.accountEntitlement > 0) return { value: opts.accountEntitlement, source: 'account', sourceLabel: 'account GitHub (endpoint quota)' };
  const remoteVal = opts.remote?.plans[opts.plan]?.aiCredits ?? opts.remote?.plans[opts.plan]?.premiumRequests;
  if (opts.remote && typeof remoteVal === 'number' && remoteVal > 0) {
    return { value: remoteVal, source: 'remote', sourceLabel: `config remota ${opts.remote.updatedAt}` };
  }
  const bundledVal = BUNDLED_PLANS.plans[opts.plan]?.aiCredits ?? BUNDLED_PLANS.plans[opts.plan]?.premiumRequests;
  return { value: typeof bundledVal === 'number' ? bundledVal : 0, source: 'bundled', sourceLabel: `bundled ${BUNDLED_PLANS.updatedAt}` };
}

/** Rileva cambio limite del piano selezionato tra due config. */
export function planLimitChange(oldCfg: PlansConfig | null, newCfg: PlansConfig, plan: string): { from: number; to: number } | null {
  const from = oldCfg?.plans[plan]?.aiCredits ?? oldCfg?.plans[plan]?.premiumRequests;
  const to = newCfg.plans[plan]?.aiCredits ?? newCfg.plans[plan]?.premiumRequests;
  if (typeof from === 'number' && typeof to === 'number' && from !== to) return { from, to };
  return null;
}

export interface RemoteFetchResult {
  config: PlansConfig | null;
  etag: string | null;
  notModified: boolean;
  error: string | null;
}

export async function fetchRemotePlans(url: string, etag: string | null, timeoutMs = 5000): Promise<RemoteFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (etag) headers['If-None-Match'] = etag;
    const res = await fetch(url, { headers, signal: controller.signal });
    if (res.status === 304) return { config: null, etag, notModified: true, error: null };
    if (!res.ok) return { config: null, etag, notModified: false, error: `HTTP ${res.status}` };
    const json = await res.json();
    const config = validatePlansConfig(json);
    if (!config) return { config: null, etag, notModified: false, error: 'Config remota non valida: ignorata, uso fallback.' };
    return { config, etag: res.headers.get('etag'), notModified: false, error: null };
  } catch (e) {
    return { config: null, etag, notModified: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}
