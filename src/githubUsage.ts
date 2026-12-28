// Sync ufficiale usage AI credits GitHub (REST billing).
// Endpoint utente: GET /users/{username}/settings/billing/ai_credit/usage
// Header X-GitHub-Api-Version: 2026-03-10. Fine-grained PAT: permesso
// account "Plan" (read). Solo piani Copilot pagati personalmente:
// Free/org/enterprise possono dare 403/vuoto -> fallback dichiarato
// stima delta refresh + CSV manuale. Token mai loggato/salvato qui.

export const GITHUB_API_VERSION = '2026-03-10';
export const OFFICIAL_API_SOURCE = 'github-api-ufficiale';

export interface OfficialUsageRow {
  date: string;
  model: string;
  task: string;
  credits: number;
  product?: string;
  sku?: string;
  grossAmount?: number;
  netAmount?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  classificationSource: 'unclassified';
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function parseAiCreditUsage(json: unknown, date: string): OfficialUsageRow[] {
  const items = (json as { usageItems?: unknown[] })?.usageItems;
  if (!Array.isArray(items)) return [];
  const rows: OfficialUsageRow[] = [];
  for (const raw of items) {
    const item = raw as Record<string, unknown>;
    // grossQuantity = crediti consumati inclusi nel piano; netQuantity puo'
    // essere solo overage dopo sconto. Per breakdown consumo usa gross.
    const credits = num(item.grossQuantity) ?? num(item.quantity) ?? num(item.netQuantity) ?? 0;
    if (credits <= 0) continue;
    const cacheRead = num(item.tokenCacheRead) ?? 0;
    const cacheWrite = num(item.tokenCacheWrite) ?? 0;
    rows.push({
      date,
      model: String(item.model ?? item.sku ?? item.product ?? 'Non classificato'),
      task: 'Altro/Non classificato',
      credits,
      product: item.product ? String(item.product) : undefined,
      sku: item.sku ? String(item.sku) : undefined,
      grossAmount: num(item.grossAmount),
      netAmount: num(item.netAmount),
      inputTokens: num(item.tokenInput),
      outputTokens: num(item.tokenOutput),
      cacheTokens: cacheRead + cacheWrite > 0 ? cacheRead + cacheWrite : undefined,
      classificationSource: 'unclassified',
    });
  }
  return rows;
}

export interface OfficialSyncResult {
  status: 'ok' | 'empty' | 'forbidden' | 'error';
  rows: OfficialUsageRow[];
  message: string;
  username?: string;
}

async function getJson(fetchFn: FetchLike, url: string, token: string): Promise<{ status: number; json: unknown }> {
  const res = await fetchFn(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': 'copilot-credits-monitor-vscode',
    },
  });
  let json: unknown = null;
  try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
}

/**
 * Sync mese corrente per giorno (query day= per ogni giorno trascorso):
 * prima una chiamata mese per verificare permesso/dati, poi i giorni.
 * 403/vuoto dichiarati, nessuna eccezione con token nel messaggio.
 */
export async function fetchOfficialAiUsage(opts: {
  token: string;
  now?: Date;
  fetchFn?: FetchLike;
  baseUrl?: string;
}): Promise<OfficialSyncResult> {
  const fetchFn = opts.fetchFn ?? (fetch as unknown as FetchLike);
  const base = (opts.baseUrl ?? 'https://api.github.com').replace(/\/$/, '');
  const now = opts.now ?? new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  try {
    const userRes = await getJson(fetchFn, `${base}/user`, opts.token);
    if (userRes.status === 401 || userRes.status === 403) {
      return { status: 'forbidden', rows: [], message: `GitHub API ${userRes.status}: sessione/PAT senza permesso account Plan (read) o token non valido. Fallback: stima delta + CSV manuale.` };
    }
    const username = String((userRes.json as { login?: string })?.login ?? '');
    if (!username) return { status: 'error', rows: [], message: 'GitHub API: username da /user non disponibile. Fallback: stima delta + CSV manuale.' };
    const monthUrl = `${base}/users/${encodeURIComponent(username)}/settings/billing/ai_credit/usage?year=${year}&month=${month}`;
    const monthRes = await getJson(fetchFn, monthUrl, opts.token);
    if (monthRes.status === 403 || monthRes.status === 404) {
      return { status: 'forbidden', rows: [], username, message: `Endpoint ufficiale AI usage ${monthRes.status}: permesso Plan (read) assente, piano Free o licenza org/enterprise non personale. Fallback: stima delta + CSV manuale.` };
    }
    if (monthRes.status !== 200) {
      return { status: 'error', rows: [], username, message: `Endpoint ufficiale AI usage HTTP ${monthRes.status}. Fallback: stima delta + CSV manuale.` };
    }
    const monthRows = parseAiCreditUsage(monthRes.json, `${year}-${String(month).padStart(2, '0')}-01`);
    if (!monthRows.length) {
      return { status: 'empty', rows: [], username, message: 'Endpoint ufficiale AI usage vuoto per il mese (Free, nessun consumo fatturato personale o dati non ancora disponibili). Fallback: stima delta + CSV manuale.' };
    }
    const rows: OfficialUsageRow[] = [];
    const today = now.getDate();
    for (let day = 1; day <= today; day++) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayRes = await getJson(fetchFn, `${monthUrl}&day=${day}`, opts.token);
      if (dayRes.status !== 200) continue;
      rows.push(...parseAiCreditUsage(dayRes.json, date));
    }
    // Se le query per giorno non danno righe, usa aggregato mese datato 01
    // dichiarato come aggregato, mai spalmato sui giorni.
    const finalRows = rows.length ? rows : monthRows;
    return {
      status: 'ok',
      rows: finalRows,
      username,
      message: `Sync ufficiale GitHub AI usage: ${finalRows.length} righe modello, ${finalRows.reduce((s, r) => s + r.credits, 0).toFixed(1)} crediti mese.`,
    };
  } catch {
    return { status: 'error', rows: [], message: 'Sync ufficiale GitHub AI usage non riuscito (rete/API). Fallback: stima delta + CSV manuale.' };
  }
}
