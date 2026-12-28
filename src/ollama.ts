// Provider Ollama Cloud + locale.
// API ufficiali: GET https://ollama.com/api/balance e
// GET https://ollama.com/api/usage?range=30d&group_by=model
// Docs verificate 2026-12-28: docs.ollama.com/api/balance,
// docs.ollama.com/api/cloud-usage, ollama.com/pricing.
// La API key vive solo in VS Code SecretStorage (extension.ts): mai settings,
// mai log, mai SQLite, mai globalState. Qui arriva solo come parametro fetch.

import { Breakdown, breakdownFromRows, UsageRow } from './csv';

export type OllamaPlan = 'payAsYouGo' | 'pro' | 'max' | 'local' | 'legacy';
export type ProviderMode = 'copilot' | 'ollama' | 'both';

export interface OllamaBalance {
  kind: 'included' | 'legacy' | 'purchased-only';
  includedBalanceUsd: number | null;
  allowanceUsd: number | null;
  periodFrom: string | null;
  periodUntil: string | null;
  purchasedBalanceUsd: number;
  sessionRemainingPercent: number | null;
  sessionResetsAt: string | null;
  weeklyRemainingPercent: number | null;
  weeklyResetsAt: string | null;
}

export interface OllamaUsageGroup {
  model: string;
  requestCount: number;
  usageUsd: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
}

export interface OllamaUsageBucket {
  from: string;
  until: string;
  partial: boolean;
  requestCount: number;
  usageUsd: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  groups: OllamaUsageGroup[];
}

export interface OllamaUsage {
  range: string;
  scope: string;
  granularity: string;
  from: string;
  until: string;
  totals: Omit<OllamaUsageBucket, 'from' | 'until' | 'partial'>;
  buckets: OllamaUsageBucket[];
}

export interface OllamaResult {
  balance: OllamaBalance | null;
  usage: OllamaUsage | null;
  localModels: string[];
  fetchedAt: string;
  stale: boolean;
  error: string | null;
  localError: string | null;
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function parseOllamaBalance(json: any): OllamaBalance {
  const included = json?.included ?? {};
  const purchased = num(json?.purchased?.balance_usd) ?? 0;
  if (included.session || included.weekly) {
    return {
      kind: 'legacy',
      includedBalanceUsd: null,
      allowanceUsd: null,
      periodFrom: null,
      periodUntil: str(included.weekly?.resets_at),
      purchasedBalanceUsd: purchased,
      sessionRemainingPercent: num(included.session?.remaining_percent),
      sessionResetsAt: str(included.session?.resets_at),
      weeklyRemainingPercent: num(included.weekly?.remaining_percent),
      weeklyResetsAt: str(included.weekly?.resets_at),
    };
  }
  const balance = num(included.balance_usd);
  const allowance = num(included.allowance_usd);
  return {
    kind: balance !== null && allowance !== null && allowance > 0 ? 'included' : 'purchased-only',
    includedBalanceUsd: balance,
    allowanceUsd: allowance,
    periodFrom: str(included.period?.from),
    periodUntil: str(included.period?.until),
    purchasedBalanceUsd: purchased,
    sessionRemainingPercent: null,
    sessionResetsAt: null,
    weeklyRemainingPercent: null,
    weeklyResetsAt: null,
  };
}

function parseGroup(raw: any): OllamaUsageGroup {
  return {
    model: str(raw?.model) ?? '(modello non indicato)',
    requestCount: num(raw?.request_count) ?? 0,
    usageUsd: num(raw?.usage_usd),
    inputTokens: num(raw?.input_tokens),
    cachedInputTokens: num(raw?.cached_input_tokens),
    outputTokens: num(raw?.output_tokens),
  };
}
function parseBucket(raw: any): OllamaUsageBucket {
  const groups = Array.isArray(raw?.groups) ? raw.groups.map(parseGroup) : [];
  const remainder = raw?.remainder ? [parseGroup({ ...raw.remainder, model: '(altri modelli)' })] : [];
  return {
    from: str(raw?.from) ?? '',
    until: str(raw?.until) ?? '',
    partial: Boolean(raw?.partial),
    requestCount: num(raw?.request_count) ?? 0,
    usageUsd: num(raw?.usage_usd),
    inputTokens: num(raw?.input_tokens),
    cachedInputTokens: num(raw?.cached_input_tokens),
    outputTokens: num(raw?.output_tokens),
    groups: [...groups, ...remainder],
  };
}

export function parseOllamaUsage(json: any): OllamaUsage {
  const totalsRaw = json?.totals ?? {};
  const totalsBucket = parseBucket({ ...totalsRaw, from: json?.from, until: json?.until });
  const { from: _f, until: _u, partial: _p, ...totals } = totalsBucket;
  return {
    range: str(json?.range) ?? '30d',
    scope: str(json?.scope) ?? 'self',
    granularity: str(json?.granularity) ?? 'day',
    from: str(json?.from) ?? '',
    until: str(json?.until) ?? '',
    totals,
    buckets: Array.isArray(json?.buckets) ? json.buckets.map(parseBucket) : [],
  };
}

export function parseOllamaLocalTags(json: any): string[] {
  if (!Array.isArray(json?.models)) return [];
  return json.models.map((m: any) => str(m?.name) ?? str(m?.model)).filter((x: string | null): x is string => Boolean(x));
}

async function getJson(fetchFn: FetchLike, url: string, apiKey: string | null, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'copilot-credits-monitor-vscode' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetchFn(url, { headers, signal: controller.signal });
    if (!res.ok) {
      const retry = res.headers.get('retry-after');
      // Mai chiave o corpo grezzo nel messaggio.
      throw new Error(`Ollama API HTTP ${res.status}${retry ? `, riprova tra ${retry}s` : ''}.`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOllamaCloud(
  apiKey: string,
  opts: { fetchFn?: FetchLike; baseUrl?: string; timeoutMs?: number; scope?: 'self' | 'team' } = {},
): Promise<{ balance: OllamaBalance; usage: OllamaUsage }> {
  const fetchFn = opts.fetchFn ?? (fetch as unknown as FetchLike);
  const base = (opts.baseUrl ?? 'https://ollama.com').replace(/\/$/, '');
  const timeoutMs = opts.timeoutMs ?? 8000;
  const balanceJson = await getJson(fetchFn, `${base}/api/balance`, apiKey, timeoutMs);
  const usageJson = await getJson(
    fetchFn,
    `${base}/api/usage?range=30d&group_by=model&scope=${opts.scope ?? 'self'}`,
    apiKey,
    timeoutMs,
  );
  return { balance: parseOllamaBalance(balanceJson), usage: parseOllamaUsage(usageJson) };
}

export async function fetchOllamaLocalModels(
  opts: { fetchFn?: FetchLike; baseUrl?: string; timeoutMs?: number } = {},
): Promise<string[]> {
  const fetchFn = opts.fetchFn ?? (fetch as unknown as FetchLike);
  const base = (opts.baseUrl ?? 'http://localhost:11434').replace(/\/$/, '');
  const json = await getJson(fetchFn, `${base}/api/tags`, null, opts.timeoutMs ?? 3000);
  return parseOllamaLocalTags(json);
}

/**
 * Breakdown modelli/task da usage API ufficiale.
 * Unita' numerica: centesimi di dollaro (1 unita' = 0,01 $), cosi' le scale
 * esistenti crediti/piano restano confrontabili. L'API non fornisce task:
 * categoria Altro/Non classificato salvo tag sessione manuale dichiarato.
 */
export function ollamaBreakdown(usage: OllamaUsage, sessionCategory?: string | null): Breakdown {
  const rows: UsageRow[] = [];
  for (const bucket of usage.buckets) {
    const date = bucket.from.slice(0, 10);
    if (bucket.groups.length) {
      for (const g of bucket.groups) {
        if (g.usageUsd === null) continue;
        rows.push({
          date,
          model: g.model,
          task: sessionCategory || 'Altro/Non classificato',
          credits: g.usageUsd * 100,
          rawTask: 'ollama-cloud', sourceKind: 'ollama-api',
          classificationSource: sessionCategory ? 'manual' : 'unclassified',
          inputTokens: g.inputTokens ?? undefined,
          outputTokens: g.outputTokens ?? undefined,
          cacheTokens: g.cachedInputTokens ?? undefined,
        });
      }
    } else if (bucket.usageUsd !== null && bucket.usageUsd > 0) {
      rows.push({
        date,
        model: '(modelli non separati)',
        task: sessionCategory || 'Altro/Non classificato',
        credits: bucket.usageUsd * 100,
        rawTask: 'ollama-cloud', sourceKind: 'ollama-api',
        classificationSource: sessionCategory ? 'manual' : 'unclassified',
        inputTokens: bucket.inputTokens ?? undefined,
        outputTokens: bucket.outputTokens ?? undefined,
        cacheTokens: bucket.cachedInputTokens ?? undefined,
      });
    }
  }
  return breakdownFromRows(rows, 'Ollama API ufficiale /api/usage?range=30d&group_by=model (unita: centesimi $, task non fornito dall API)');
}

export function ollamaPlanLabel(plan: string): string {
  const map: Record<string, string> = {
    payAsYouGo: 'Pay as you go', pro: 'Pro', max: 'Max', local: 'Locale', legacy: 'Legacy',
  };
  return map[plan] ?? plan;
}
