// Snapshot locali periodici: serie giornaliera reale del consumo totale.
// Salvati solo numeri (data, remaining, entitlement), nessun contenuto.

export interface Snapshot {
  at: string; // ISO
  remaining: number;
  entitlement: number;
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
