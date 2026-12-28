// Lettura quota dall'endpoint interno usato dalle estensioni esistenti.
// API INTERNA NON DOCUMENTATA GitHub: puo' cambiare o sparire senza preavviso.
// Il token viene dalla sessione GitHub di VS Code, non viene mai loggato ne'
// salvato da questa estensione. Nessuna telemetria.

export interface QuotaSnapshot {
  entitlement: number;
  remaining: number;
  percentRemaining: number;
  unlimited: boolean;
}

export interface QuotaResult {
  premium: QuotaSnapshot | null;
  chat: QuotaSnapshot | null;
  completions: QuotaSnapshot | null;
  quotaResetDate: string | null;
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}

function snap(raw: any): QuotaSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    entitlement: Number(raw.entitlement ?? 0),
    remaining: Number(raw.remaining ?? 0),
    percentRemaining: Number(raw.percent_remaining ?? 0),
    unlimited: Boolean(raw.unlimited),
  };
}

export function parseQuotaResponse(json: any, fetchedAt = new Date()): QuotaResult {
  const qs = json?.quota_snapshots ?? {};
  return {
    premium: snap(qs.premium_interactions),
    chat: snap(qs.chat),
    completions: snap(qs.completions),
    quotaResetDate: json?.quota_reset_date ?? json?.quota_reset_date_utc ?? null,
    fetchedAt: fetchedAt.toISOString(),
    stale: false,
    error: null,
  };
}

export async function fetchQuota(accessToken: string): Promise<QuotaResult> {
  const res = await fetch('https://api.github.com/copilot_internal/user', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': 'copilot-credits-monitor-vscode',
    },
  });
  if (!res.ok) {
    // Mai includere token o corpo grezzo potenzialmente sensibile nel messaggio.
    throw new Error(`Endpoint quota GitHub: HTTP ${res.status}. Sessione scaduta o API interna cambiata.`);
  }
  const json = await res.json();
  return parseQuotaResponse(json);
}
