// Lettura quota dall'endpoint interno usato dalle estensioni esistenti.
// API INTERNA NON DOCUMENTATA GitHub: puo' cambiare o sparire senza preavviso.
// Il token viene dalla sessione GitHub di VS Code, non viene mai loggato ne'
// salvato da questa estensione. Nessuna telemetria.

export interface QuotaSnapshot {
  entitlement: number;
  remaining: number;
  percentRemaining: number;
  unlimited: boolean;
  hasQuota: boolean;
  sourceBucket?: string;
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

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function snap(raw: any, sourceBucket: string): QuotaSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const entitlementRaw = num(raw.entitlement);
  const unlimited = Boolean(raw.unlimited) || entitlementRaw === -1;
  const entitlement = unlimited ? 0 : Math.max(0, entitlementRaw ?? 0);
  const hasQuota = raw.has_quota !== false && (unlimited || entitlement > 0);

  // Forme osservate endpoint interno:
  // - remaining intero troncato e quota_remaining preciso;
  // - credits_used, talvolta 0 anche con quota_remaining coerente;
  // - solo percent_remaining.
  // Mai default remaining=0 se un altro campo dice che resta quota:
  // era il bug "exhausted" con piano usato solo al 4%.
  let remaining = num(raw.quota_remaining);
  if (remaining === null) remaining = num(raw.remaining);
  const creditsUsed = num(raw.credits_used);
  if (remaining === null && creditsUsed !== null && entitlement > 0) {
    remaining = entitlement - creditsUsed;
  }
  const percentRaw = num(raw.percent_remaining);
  if (remaining === null && percentRaw !== null && entitlement > 0) {
    remaining = entitlement * Math.max(0, Math.min(100, percentRaw)) / 100;
  }
  if (remaining === null) remaining = unlimited ? 0 : entitlement;

  const percentRemaining = percentRaw !== null
    ? Math.max(0, Math.min(100, percentRaw))
    : entitlement > 0 ? Math.max(0, Math.min(100, remaining / entitlement * 100)) : unlimited ? 100 : 0;

  return {
    entitlement,
    remaining,
    percentRemaining,
    unlimited,
    hasQuota,
    sourceBucket,
  };
}

function usable(s: QuotaSnapshot | null): s is QuotaSnapshot {
  return Boolean(s && s.hasQuota && (s.unlimited || s.entitlement > 0));
}

export function parseQuotaResponse(json: any, fetchedAt = new Date()): QuotaResult {
  const qs = json?.quota_snapshots ?? {};
  const premiumBucket = snap(qs.premium_interactions, 'premium_interactions');
  const chat = snap(qs.chat, 'chat');
  const completions = snap(qs.completions, 'completions');

  // Nei piani AI Credits/token-based il bucket vivo puo' essere chat,
  // mentre premium_interactions arriva has_quota:false, entitlement:0,
  // remaining:0. Leggerlo come crediti esauriti e' sbagliato: scegli
  // il bucket con quota reale, completions resta separato.
  const premium = usable(premiumBucket) ? premiumBucket : usable(chat) ? chat : null;

  return {
    premium,
    chat,
    completions,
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
