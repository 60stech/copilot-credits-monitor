// Timezone IANA utilities (no dependencies): Intl does DST rules.
// A "pseudo" Date is a local Date whose wall-clock fields equal the wall
// clock in the chosen timezone; calendar arithmetic can then reuse the
// existing local-date code, and pseudo -> instant converts back exactly.

export function systemTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }); return true; } catch { return false; }
}
/** Empty/invalid setting = system timezone; never invents a zone. */
export function resolveTimeZone(setting?: string | null): { timeZone: string; source: 'setting' | 'system'; invalid: boolean } {
  const raw = (setting ?? '').trim();
  if (!raw) return { timeZone: systemTimeZone(), source: 'system', invalid: false };
  if (isValidTimeZone(raw)) return { timeZone: raw, source: 'setting', invalid: false };
  return { timeZone: systemTimeZone(), source: 'system', invalid: true };
}
export interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number; second: number; }
export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') };
}
/** Instant -> pseudo Date with the timezone wall-clock fields. */
export function toZonedPseudo(instant: Date, timeZone: string): Date {
  const p = zonedParts(instant, timeZone);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, instant.getMilliseconds());
}
function offsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}
/** Wall-clock fields in timeZone -> real instant (DST aware, iterated). */
export function zonedWallToInstant(year: number, month0: number, day: number, hour = 0, minute = 0, second = 0, timeZone = 'UTC'): Date {
  const guessUtc = Date.UTC(year, month0, day, hour, minute, second);
  let instant = guessUtc - offsetMs(new Date(guessUtc), timeZone);
  // Re-check offset at the candidate instant (transition boundaries).
  instant = guessUtc - offsetMs(new Date(instant), timeZone);
  return new Date(instant);
}
/** Pseudo Date (wall fields) -> real instant in timeZone. */
export function pseudoToInstant(pseudo: Date, timeZone: string): Date {
  const base = zonedWallToInstant(pseudo.getFullYear(), pseudo.getMonth(), pseudo.getDate(), pseudo.getHours(), pseudo.getMinutes(), pseudo.getSeconds(), timeZone);
  return new Date(base.getTime() + pseudo.getMilliseconds());
}
export function dateKeyInTimeZone(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
/** e.g. "Europe/Rome (UTC+01:00)" at the given instant (DST aware). */
export function timeZoneLabel(timeZone: string, at: Date = new Date()): string {
  const off = offsetMs(at, timeZone) / 60000;
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  return `${timeZone} (UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')})`;
}
export function formatInTimeZone(instant: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
}
export const COMMON_TIME_ZONES = ['Europe/Rome', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
