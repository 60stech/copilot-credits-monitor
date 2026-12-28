// Snapshot locali periodici: serie giornaliera reale del consumo totale.
// Salvati solo numeri (data, remaining, entitlement), nessun contenuto.

export interface Snapshot {
  at: string; // ISO
  remaining: number;
  entitlement: number;
  resetDate?: string | null;
}

export function snapshotDayKey(at: string, timeZone?: string): string {
  const d = new Date(at); if(timeZone&&Number.isFinite(d.getTime())){try{const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const g=(t:string)=>parts.find(x=>x.type===t)?.value;return `${g('year')}-${g('month')}-${g('day')}`}catch{}}
  if (!Number.isFinite(d.getTime())) return at.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface DayDelta {
  day: string;
  credits: number;
  /** true se delta copre giorni senza snapshot o manca baseline: attribuzione stimata. */
  estimated: boolean;
  /** Giorni di calendario coperti dal delta (1 = solo quel giorno). */
  gapDays: number;
  source: 'snapshot-delta';
  /** Crediti gia' usati prima del primo snapshot del periodo, non attribuibili a un giorno. */
  unattributedCredits: number;
  /** true se manca baseline precedente: credits e' solo delta rilevato dal primo snapshot del giorno (≥). */
  lowerBound: boolean;
  hasBaseline: boolean;
}

export function deltaOnDay(snapshots: Snapshot[], dayKey: string, timeZone?: string): DayDelta | null {
  // Consumo = calo remaining tra ultimo snapshot precedente e ultimo del
  // giorno (data locale). Gap >1 giorno: consumo dei giorni senza snapshot
  // attribuito al giorno di rilevazione e marcato stimato, mai spalmato.
  const sorted = [...snapshots].sort((a, b) => a.at.localeCompare(b.at));
  const ofDay = sorted.filter((s) => snapshotDayKey(s.at,timeZone) === dayKey);
  if (!ofDay.length) return null;
  const before = sorted.filter((s) => snapshotDayKey(s.at,timeZone) < dayKey).pop();
  const hasBaseline = Boolean(before && before.entitlement === ofDay[0].entitlement);
  const start = hasBaseline ? before!.remaining : ofDay[0].remaining;
  const end = ofDay[ofDay.length - 1].remaining;
  const gapDays = hasBaseline
    ? Math.max(1, Math.round((Date.parse(`${dayKey}T00:00:00`) - Date.parse(`${snapshotDayKey(before!.at,timeZone)}T00:00:00`)) / 86400000))
    : 1;
  const unattributedCredits = hasBaseline ? 0 : Math.max(0, ofDay[0].entitlement - ofDay[0].remaining);
  return { day: dayKey, credits: Math.max(0, start - end), estimated: !hasBaseline || gapDays > 1, gapDays, source: 'snapshot-delta', unattributedCredits, lowerBound: !hasBaseline, hasBaseline };
}

export function usedOnDay(snapshots: Snapshot[], dayKey: string, timeZone?: string): number | null {
  return deltaOnDay(snapshots, dayKey, timeZone)?.credits ?? null;
}

export function dailySeries(snapshots: Snapshot[], timeZone?: string): { day: string; used: number }[] {
  const days = [...new Set(snapshots.map((s) => snapshotDayKey(s.at,timeZone)))].sort();
  return days
    .map((day) => ({ day, used: usedOnDay(snapshots, day, timeZone) ?? 0 }))
    .filter((d) => d.used > 0 || true);
}

export function pruneSnapshots(snapshots: Snapshot[], keepDays = 120, now = new Date()): Snapshot[] {
  const cutoff = new Date(now.getTime() - keepDays * 86400000).toISOString();
  return snapshots.filter((s) => s.at >= cutoff).slice(-5000);
}

export interface MonthAttribution {
  month: string;
  usedMonth: number;
  attributedDays: number;
  todayDetected: number;
  manualAttribution: number;
  todayCredits: number;
  unattributedCredits: number;
}

/**
 * Coerenza mese: usati mese (entitlement-remaining, decimali preservati)
 * = attribuito ai giorni + attribuzione manuale a oggi + non attribuiti.
 * Esempio Free: used 11.1, primo snapshot remaining 188.9, oggi rilevati 0
 * -> non attribuiti 11.1; poi remaining 186.9 -> oggi >=2.0, non attr. 9.1.
 * Con attribuzione manuale 11.1: oggi 11.1, non attribuiti 0; refresh con
 * delta 2 somma senza duplicare: oggi 13.1.
 */
export function monthAttribution(opts: {
  usedMonth: number;
  attributedDays: number;
  todayDetected: number;
  manualAttribution?: number;
  month: string;
}): MonthAttribution {
  const usedMonth = Math.max(0, opts.usedMonth);
  const attributedDays = Math.max(0, opts.attributedDays);
  const manualRaw = Math.max(0, opts.manualAttribution ?? 0);
  // Se CSV/API attribuiscono poi quei crediti a giorni reali, la manuale
  // si riduce da sola: mai doppio conteggio.
  const manualAttribution = Math.min(manualRaw, Math.max(0, usedMonth - attributedDays));
  const unattributedCredits = Math.max(0, usedMonth - attributedDays - manualAttribution);
  return {
    month: opts.month,
    usedMonth,
    attributedDays,
    todayDetected: Math.max(0, opts.todayDetected),
    manualAttribution,
    todayCredits: Math.max(0, opts.todayDetected) + manualAttribution,
    unattributedCredits,
  };
}

export type UnattributedMode = 'worked-absent' | 'installation-date' | 'today';

/** Ripartisce total sui giorni pesati, somma esatta (ultimo giorno resto). */
export function distributeUnattributed(total: number, days: { date: string; weight: number }[]): Record<string, number> {
  const eligible = days.filter((d) => d.weight > 0);
  const out: Record<string, number> = {};
  if (total <= 0 || !eligible.length) return out;
  const weightSum = eligible.reduce((sum, d) => sum + d.weight, 0);
  let assigned = 0;
  eligible.forEach((d, i) => {
    const share = i === eligible.length - 1 ? total - assigned : total * d.weight / weightSum;
    out[d.date] = share;
    assigned += share;
  });
  return out;
}
