// Storico locale: snapshot persistenti 13 mesi, aggregazioni giorno/mese.
// Lo storico parte dall'installazione, salvo backfill da import CSV report.

import { Snapshot, deltaOnDay, snapshotDayKey } from './snapshots';

export interface DayUsage { day: string; credits: number; source?: 'snapshot-delta' | 'csv'; estimated?: boolean; gapDays?: number; unattributedCredits?: number; lowerBound?: boolean; hasBaseline?: boolean; }
export interface MonthUsage { month: string; credits: number; days: number; }

export function aggregateDays(snapshots: Snapshot[], timeZone?: string): DayUsage[] {
  const days = [...new Set(snapshots.map((s) => snapshotDayKey(s.at,timeZone)))].sort();
  return days.map((day) => {
    const delta = deltaOnDay(snapshots, day, timeZone);
    return { day, credits: delta?.credits ?? 0, source: 'snapshot-delta' as const, estimated: delta?.estimated ?? true, gapDays: delta?.gapDays ?? 1, unattributedCredits: delta?.unattributedCredits ?? 0, lowerBound: delta?.lowerBound ?? true, hasBaseline: delta?.hasBaseline ?? false };
  });
}

export function aggregateMonths(days: DayUsage[]): MonthUsage[] {
  const map = new Map<string, MonthUsage>();
  for (const d of days) {
    const month = d.day.slice(0, 7);
    const cur = map.get(month) ?? { month, credits: 0, days: 0 };
    cur.credits += d.credits; cur.days += 1;
    map.set(month, cur);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function monthCalendar(days: DayUsage[], year: number, month0: number): { day: string; credits: number | null }[] {
  const byDay = new Map(days.map((d) => [d.day, d.credits]));
  const total = new Date(year, month0 + 1, 0).getDate();
  const out = [];
  for (let d = 1; d <= total; d++) {
    const key = `${year}-${String(month0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    out.push({ day: key, credits: byDay.has(key) ? byDay.get(key)! : null });
  }
  return out;
}

export function historyToCsv(days: DayUsage[]): string {
  return ['date,credits', ...days.map((d) => `${d.day},${d.credits.toFixed(2)}`)].join('\n') + '\n';
}

/** Backfill da righe CSV report: somma crediti per giorno (date ISO o parseabile). */
export function backfillDays(rows: { date: string; credits: number }[]): DayUsage[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const m = r.date.match(/(\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    map.set(m[1], (map.get(m[1]) ?? 0) + r.credits);
  }
  return [...map.entries()].map(([day, credits]) => ({ day, credits, source: 'csv' as const, estimated: false })).sort((a, b) => a.day.localeCompare(b.day));
}

export function mergeDays(a: DayUsage[], b: DayUsage[]): DayUsage[] {
  const map = new Map<string, DayUsage>();
  for (const d of [...a, ...b]) {
    const cur = map.get(d.day);
    // CSV report vince sullo snapshot stimato e azzera i non attribuiti;
    // tra snapshot vince il delta maggiore, mai uno 0 che cancella un delta.
    if (!cur || (d.source === 'csv' && cur.source !== 'csv')) map.set(d.day, d.source === 'csv' ? { ...d, unattributedCredits: 0, lowerBound: false, hasBaseline: true } : d);
    else if (d.source === cur.source && d.credits > cur.credits) map.set(d.day, d);
    else if (d.source === cur.source && (d.unattributedCredits ?? 0) > (cur.unattributedCredits ?? 0)) map.set(d.day, { ...cur, unattributedCredits: d.unattributedCredits, lowerBound: cur.lowerBound || d.lowerBound });
  }
  return [...map.values()].sort((x, y) => x.day.localeCompare(y.day));
}
