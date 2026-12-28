// Calcoli di pacing puri, senza dipendenze VS Code: testabili da soli.

export interface PacingInput {
  /** Crediti inclusi nel piano per il mese (entitlement). */
  entitlement: number;
  /** Crediti rimanenti secondo l'endpoint quota. */
  remaining: number;
  /** Data/ora corrente (locale). Il reset quota e' il 1 del mese UTC. */
  now: Date;
  /** Giorni lavorativi ISO: 1=lun ... 7=dom. Default [1,2,3,4,5]. */
  workdays?: number[];
  /** Festivita' configurate, formato YYYY-MM-DD (data locale). */
  holidays?: string[];
  /** Consumo di oggi in crediti, se noto dagli snapshot locali. */
  usedToday?: number;
  /** Reset/scadenza piano dall'endpoint quota (Date, ISO o YYYY-MM-DD UTC). */
  resetAt?: Date | string | null;
  /**
   * Inizio periodo crediti dichiarato (acquisto/abbonamento o primo snapshot
   * dichiarato dall'utente), Date/ISO/YYYY-MM-DD locale. Se cade dopo
   * l'inizio del mese pieno che termina al reset, il periodo e' parziale:
   * i crediti pieni si dividono sui soli giorni lavorativi da quel giorno
   * al reset. Assente/invalido = mese pieno, nessun inizio inventato.
   */
  periodStartAt?: Date | string | null;
  /** Fonte dell'inizio dichiarato, per spiegarla in dashboard/tooltip. */
  periodStartSource?: 'setting' | 'first-snapshot';
  /** Pesi lavorativi frazionari per data (permesso parziale: 4h/8=0,5). */
  dayWeights?: Record<string, number>;
  dayHours?: Record<string, number>;
  /** Ore giornata standard configurabile, default 8: base calcolo in ore. */
  workdayHours?: number;
  /** Orario lavoro configurabile per trend orario reale. Default dichiarato 9-18, pausa 13-14 disattivabile con lunchStart=lunchEnd. */
  workStartTime?: string; workEndTime?: string; lunchStartTime?: string; lunchEndTime?: string;
}

export interface Pacing {
  used: number;
  /** Percentuale mese consumata 0..100+ (puo' superare 100 in overage). */
  monthPercent: number;
  workdaysInMonth: number;
  /** Giorni lavorativi trascorsi includendo oggi se lavorativo. */
  workdaysElapsed: number;
  /** Giorni lavorativi rimasti dopo oggi (oggi escluso). */
  workdaysRemainingAfterToday: number;
  isWorkdayToday: boolean;
  /** Budget giornaliero base: entitlement / giorni lavorativi del mese. */
  dailyBudgetBase: number;
  /** Budget ricalcolato: remaining / giorni lavorativi rimasti (incluso oggi se lavorativo). */
  dailyBudgetRecalculated: number;
  /** Percentuale del budget giornaliero base consumata oggi, se usedToday noto. */
  todayPercentOfBase: number | null;
  /** Proiezione fine mese lineare sui giorni lavorativi trascorsi. */
  projectedMonthEnd: number;
  projectedPercent: number;
  /**
   * Stato esaurimento: 'estimated' solo se trend fine mese > 100% e la data
   * calcolata cade strettamente prima di reset/scadenza piano (default:
   * fine mese); 'exhausted' se remaining <= 0 (momento ignoto); 'none' se
   * trend <= 100% o stima uguale/successiva al reset: nessun allarme/data.
   */
  exhaustionState: 'none' | 'estimated' | 'exhausted';
  /** Data/ora locale stimata di esaurimento, solo con exhaustionState='estimated'. */
  estimatedExhaustionAt: Date | null;
  /** Compatibilita': data stimata YYYY-MM-DD o null. */
  estimatedExhaustionDate: string | null;
  /** Reset/scadenza usato come cutoff, o fine mese se endpoint non lo dichiara. */
  exhaustionCutoffAt: Date;
  /** true solo se mostrare trend/data di esaurimento: stima prima del cutoff. */
  showExhaustionTrend: boolean;
  overage: boolean;
  /** Inizio effettivo del periodo crediti (locale, mezzanotte). */
  periodStartAt: Date;
  /** Reset/scadenza che chiude il periodo (= exhaustionCutoffAt). */
  periodEndAt: Date;
  /** Giorni lavorativi del periodo effettivo (parziale o pieno). */
  periodWorkdays: number;
  /** Giorni lavorativi del mese pieno fino allo stesso reset. */
  fullPeriodWorkdays: number;
  /** true se inizio dichiarato dopo l'inizio del mese pieno. */
  isPartialPeriod: boolean;
  /** Fonte inizio: setting, primo snapshot dichiarato, o mese pieno assunto. */
  periodStartSource: 'setting' | 'first-snapshot' | 'full-month';
  /** true se un inizio dichiarato era invalido/futuro: usato mese pieno. */
  periodStartInvalid: boolean;
  /** Media crediti per giorno lavorativo trascorso del periodo effettivo. */
  avgPerWorkdayElapsed: number;
  /** Media crediti per giorno di calendario trascorso (weekend inclusi). */
  avgPerCalendarDayElapsed: number;
  /** Giorni di calendario trascorsi nel periodo, oggi incluso. */
  calendarDaysElapsed: number;
  /** Ore giornata standard usata. */
  workdayHours: number;
  /** Ore lavorative periodo: giorni pesati x ore standard (festivita/ferie intere e ore permesso gia sottratte nei pesi). */
  periodWorkHours: number;
  fullPeriodWorkHours: number;
  elapsedWorkHours: number;
  remainingWorkHoursAfterToday: number;
  todayWorkHours: number;
  todayWeight: number;
  dailyBudgetToday: number;
  /** Crediti/ora budget base e media reale. */
  creditsPerHourBudget: number;
  creditsPerHourAverage: number;
  /** Frazione orario lavoro oggi trascorsa 0..1, pausa esclusa. */
  todayScheduleFraction: number;
  elapsedWorkHoursToday: number;
  remainingWorkHoursToday: number;
  outsideWorkSchedule: boolean;
  workScheduleLabel: string;
  workScheduleValid: boolean;
}

function isoDay(d: Date): number {
  const day = d.getDay(); // 0=dom
  return day === 0 ? 7 : day;
}

export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isWorkday(d: Date, workdays: number[], holidays: Set<string>): boolean {
  return workdays.includes(isoDay(d)) && !holidays.has(dateKey(d));
}
export function normalizeWorkdayHours(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= 24 ? n : 8;
}
/** Peso giorno: override permesso parziale, altrimenti lavorativo 1 / escluso 0. */
export function weightOfDay(d: Date, workdays: number[], holidays: Set<string>, dayWeights: Record<string, number> = {}, dayHours: Record<string, number> = {}, standardHours = 8): number {
  const hoursOverride = dayHours[dateKey(d)];
  if (hoursOverride !== undefined) return Number.isFinite(hoursOverride) ? Math.max(0, hoursOverride) / normalizeWorkdayHours(standardHours) : 0;
  const override = dayWeights[dateKey(d)];
  if (override !== undefined) return Number.isFinite(override) ? Math.min(1, Math.max(0, override)) : 0;
  return isWorkday(d, workdays, holidays) ? 1 : 0;
}
export function weightedWorkdaysBetween(start: Date, endExclusive: Date, workdays: number[], holidays: Set<string>, dayWeights: Record<string, number> = {}, dayHours: Record<string, number> = {}, standardHours = 8): number {
  let total = 0;
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor < endExclusive) { total += weightOfDay(cursor, workdays, holidays, dayWeights, dayHours, standardHours); cursor.setDate(cursor.getDate() + 1); }
  return total;
}
export function formatWeightedDays(n: number): string { return n.toFixed(2).replace('.', ','); }
function clampHour(v: unknown, fallback: number): number { const n=Number(v); return Number.isFinite(n)&&n>=0&&n<=24?n:fallback; }
export function parseTimeToHours(value: string | undefined, fallback: number | null): number | null {
  if (!value || !value.trim()) return fallback;
  const m=value.trim().match(/^(\d{1,2}):(\d{2})$/); if(!m) return fallback;
  const h=Number(m[1]), min=Number(m[2]); return h<=24&&min<60&&(h<24||min===0)?h+min/60:fallback;
}
export interface WorkSchedule { start:number; end:number; lunchStart:number|null; lunchEnd:number|null; derivedHours:number; valid:boolean; label:string; }
/** Orario esplicito configurabile, default dichiarati 09:00-18:00 pausa 13:00-14:00, non universali. */
export function resolveWorkSchedule(input:{workStartTime?:string;workEndTime?:string;lunchStartTime?:string;lunchEndTime?:string}): WorkSchedule {
  const start=parseTimeToHours(input.workStartTime,9)??9;
  const end=parseTimeToHours(input.workEndTime,18)??18;
  const lunchStart=parseTimeToHours(input.lunchStartTime,13);
  const lunchEnd=parseTimeToHours(input.lunchEndTime,14);
  const valid=end>start && (lunchStart===null&&lunchEnd===null || (lunchStart!==null&&lunchEnd!==null&&lunchEnd>lunchStart&&lunchStart>=start&&lunchEnd<=end));
  const pause=valid&&lunchStart!==null&&lunchEnd!==null?lunchEnd-lunchStart:0;
  const fmt=(h:number)=>`${String(Math.floor(h)).padStart(2,'0')}:${String(Math.round((h%1)*60)).padStart(2,'0')}`;
  return {start,end,lunchStart:valid?lunchStart:null,lunchEnd:valid?lunchEnd:null,derivedHours:valid?end-start-pause:8,valid,
    label:`${fmt(start)}-${fmt(end)}${valid&&lunchStart!==null&&lunchEnd!==null?`, pausa ${fmt(lunchStart)}-${fmt(lunchEnd)}`:', nessuna pausa'}${valid?'':' (orario invalido: fine deve essere dopo inizio, usati default dichiarati)'}`};
}
/** Minuti programmati trascorsi/rimasti oggi, pausa esclusa. Fuori orario: frazione 0 prima, 1 dopo. */
export function scheduleFraction(now: Date, startHour=9, endHour=18, lunchStart: number|null=13, lunchEnd: number|null=14): number {
  const start=clampHour(startHour,9), end=clampHour(endHour,18);
  if (end<=start) return 1;
  const ls=lunchStart===null?start:clampHour(lunchStart,13), le=lunchEnd===null?ls:clampHour(lunchEnd,14);
  const pauseStart=Math.max(start,Math.min(end,ls)), pauseEnd=Math.max(pauseStart,Math.min(end,le));
  const total=(end-start)-(pauseEnd-pauseStart);
  if (total<=0) return 1;
  const t=now.getHours()+now.getMinutes()/60+now.getSeconds()/3600;
  let elapsed=Math.max(0,Math.min(end,t)-start);
  elapsed-=Math.max(0,Math.min(pauseEnd,t)-pauseStart);
  return Math.min(1,Math.max(0,elapsed/total));
}

export function workdaysOfMonth(year: number, month0: number, workdays: number[], holidays: Set<string>): Date[] {
  const out: Date[] = [];
  const days = new Date(year, month0 + 1, 0).getDate();
  for (let d = 1; d <= days; d++) {
    const date = new Date(year, month0, d);
    if (isWorkday(date, workdays, holidays)) out.push(date);
  }
  return out;
}

function parseResetAt(value: Date | string | null | undefined, now: Date): Date | null {
  if (!value) return null;
  let parsed: Date;
  if (value instanceof Date) parsed = new Date(value.getTime());
  else if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) parsed = new Date(`${value.trim()}T00:00:00.000Z`);
  else parsed = new Date(value);
  // Reset passato/non valido = dato stale: fallback al reset mensile noto.
  return Number.isFinite(parsed.getTime()) && parsed > now ? parsed : null;
}

function parsePeriodStart(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  let parsed: Date;
  if (value instanceof Date) parsed = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  else if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-').map(Number);
    parsed = new Date(y, m - 1, d);
    if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) return null;
  } else {
    const raw = new Date(value);
    if (!Number.isFinite(raw.getTime())) return null;
    parsed = new Date(raw.getFullYear(), raw.getMonth(), raw.getDate());
  }
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/** Giorni lavorativi in [start, endExclusive) per data locale. */
export function workdaysBetween(start: Date, endExclusive: Date, workdays: number[], holidays: Set<string>): Date[] {
  const out: Date[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor < endExclusive) {
    if (isWorkday(cursor, workdays, holidays)) out.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

export function computePacing(input: PacingInput): Pacing {
  const workdays = input.workdays && input.workdays.length ? input.workdays : [1, 2, 3, 4, 5];
  const holidays = new Set(input.holidays ?? []);
  const now = input.now;
  const entitlement = Math.max(0, input.entitlement);
  const remaining = input.remaining;
  const used = Math.max(0, entitlement - remaining);

  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const resetCutoffAt = parseResetAt(input.resetAt, now) ?? monthEnd;
  // Il reset reale e' il 1 del mese: chiude il periodo. Un cutoff a meta'
  // mese senza inizio dichiarato resta solo confine di visualizzazione
  // esaurimento: proiezione e budget restano sul mese pieno.
  const periodEndAt = resetCutoffAt.getDate() === 1 || parsePeriodStart(input.periodStartAt) ? resetCutoffAt : monthEnd;
  // Mese pieno che termina al reset: reset 1 feb -> inizio pieno 1 gen.
  // Cutoff personalizzato a meta' mese: periodo = mese corrente fino al cutoff.
  const fullPeriodStart = periodEndAt.getDate() === 1
    ? new Date(periodEndAt.getFullYear(), periodEndAt.getMonth() - 1, 1)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const declaredStart = parsePeriodStart(input.periodStartAt);
  const periodStartInvalid = Boolean(input.periodStartAt) && (!declaredStart || declaredStart > now || declaredStart >= periodEndAt);
  // Inizio prima del mese pieno (abbonamento vecchio) = periodo pieno;
  // inizio dentro il mese (acquisto il 10) = periodo parziale.
  const periodStartAt = !periodStartInvalid && declaredStart && declaredStart > fullPeriodStart ? declaredStart : fullPeriodStart;
  const isPartialPeriod = periodStartAt > fullPeriodStart;
  const periodStartSource: Pacing['periodStartSource'] = isPartialPeriod ? (input.periodStartSource ?? 'setting') : 'full-month';
  const dayWeights = input.dayWeights ?? {};
  const schedule = resolveWorkSchedule(input);
  const workdayHours = input.workdayHours && input.workdayHours > 0 ? normalizeWorkdayHours(input.workdayHours) : schedule.derivedHours;
  const dayHours = input.dayHours ?? {};
  const total = weightedWorkdaysBetween(periodStartAt, periodEndAt, workdays, holidays, dayWeights, dayHours, workdayHours);
  const fullPeriodWorkdays = weightedWorkdaysBetween(fullPeriodStart, periodEndAt, workdays, holidays, dayWeights, dayHours, workdayHours);
  const monthWorkdaysCount = weightedWorkdaysBetween(new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1), workdays, holidays, dayWeights, dayHours, workdayHours);
  const todayKey = dateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const elapsedFullDays = weightedWorkdaysBetween(periodStartAt, tomorrow, workdays, holidays, dayWeights, dayHours, workdayHours);
  const remainingAfterToday = weightedWorkdaysBetween(tomorrow, periodEndAt, workdays, holidays, dayWeights, dayHours, workdayHours);
  const todayWeight = now >= periodStartAt && now < periodEndAt ? weightOfDay(now, workdays, holidays, dayWeights, dayHours, workdayHours) : 0;
  const workdayToday = todayWeight > 0;
  const todayScheduleFraction = workdayToday ? scheduleFraction(now, schedule.start, schedule.end, schedule.lunchStart, schedule.lunchEnd) : 0;
  const elapsed = elapsedFullDays - todayWeight + todayWeight * todayScheduleFraction;
  const outsideWorkSchedule = workdayToday && (todayScheduleFraction <= 0 || todayScheduleFraction >= 1);

  const dailyBudgetBase = total > 0 ? entitlement / total : entitlement;
  const divisorRecalc = remainingAfterToday + todayWeight * (1 - todayScheduleFraction);
  const dailyBudgetRecalculated = divisorRecalc > 0 ? Math.max(0, remaining) / divisorRecalc : Math.max(0, remaining);

  // Proiezione: ritmo medio per giorno lavorativo trascorso. Se nessun giorno
  // lavorativo trascorso (mese iniziato di weekend), ritmo non stimabile:
  // proiezione = consumo attuale.
  const calendarElapsed = Math.max(0, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - periodStartAt.getTime()) / 86400000) + 1);
  const projected = elapsed > 0 ? (used / elapsed) * total : used;

  // Esaurimento probabile: solo se il trend fine mese supera il 100%.
  // Ritmo = crediti medi per giorno lavorativo trascorso; il consumo futuro
  // e' modellato uniforme nelle giornate lavorative configurate (festivita'
  // escluse): oggi conta per la frazione di giornata rimasta, i giorni
  // successivi per intero, i non lavorativi non consumano. L'ora risultante
  // e' quindi un'interpolazione dichiarata come stima, in ora locale.
  const projectedPercent = entitlement > 0 ? (projected / entitlement) * 100 : 0;
  const exhaustionCutoffAt = resetCutoffAt;
  let exhaustionState: Pacing['exhaustionState'] = 'none';
  let exhaustionAt: Date | null = null;
  if (entitlement > 0 && remaining <= 0) {
    exhaustionState = 'exhausted';
  } else if (projectedPercent > 100 && elapsed > 0 && used > 0 && remaining > 0) {
    const perWorkday = used / elapsed;
    let creditsLeft = remaining;
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    while (cursor < exhaustionCutoffAt && creditsLeft > 0) {
      const isToday = dateKey(cursor) === todayKey;
      const dayWeight = weightOfDay(cursor, workdays, holidays, dayWeights, dayHours, workdayHours);
      if (dayWeight > 0) {
        const segmentStart = isToday ? now : new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), Math.floor(schedule.start), Math.round((schedule.start % 1) * 60));
        const segmentEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), Math.floor(schedule.end), Math.round((schedule.end % 1) * 60));
        const fraction = isToday ? 1 - todayScheduleFraction : 1;
        const capacity = perWorkday * dayWeight * fraction;
        if (capacity >= creditsLeft && capacity > 0) {
          const ms = segmentStart.getTime() + (creditsLeft / capacity) * (segmentEnd.getTime() - segmentStart.getTime());
          let at = new Date(ms);
          // Esattamente a mezzanotte = fine della giornata lavorativa prima.
          if (at.getHours() === 0 && at.getMinutes() === 0 && at.getSeconds() === 0) at = new Date(at.getTime() - 60000);
          // Confine stretto: uguale o dopo reset/scadenza = non mostrare.
          if (at < exhaustionCutoffAt && at >= now) { exhaustionState = 'estimated'; exhaustionAt = at; }
          creditsLeft = 0;
          break;
        }
        creditsLeft -= capacity;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    // Se creditsLeft resta > 0 al cutoff, la stima cade al reset o dopo:
    // nessun trend/data di esaurimento (exhaustionState resta 'none').
  }

  return {
    used,
    monthPercent: entitlement > 0 ? (used / entitlement) * 100 : 0,
    workdaysInMonth: monthWorkdaysCount,
    workdaysElapsed: elapsed,
    workdaysRemainingAfterToday: remainingAfterToday,
    isWorkdayToday: workdayToday,
    dailyBudgetBase,
    dailyBudgetRecalculated,
    todayPercentOfBase:
      input.usedToday !== undefined && dailyBudgetBase > 0 && todayWeight > 0
        ? (input.usedToday / (dailyBudgetBase * todayWeight)) * 100
        : null,
    projectedMonthEnd: projected,
    projectedPercent,
    exhaustionState,
    estimatedExhaustionAt: exhaustionAt,
    estimatedExhaustionDate: exhaustionAt ? dateKey(exhaustionAt) : null,
    exhaustionCutoffAt,
    showExhaustionTrend: exhaustionState === 'estimated',
    overage: remaining < 0 || used > entitlement,
    periodStartAt,
    periodEndAt,
    periodWorkdays: total,
    fullPeriodWorkdays,
    isPartialPeriod,
    periodStartSource,
    periodStartInvalid,
    avgPerWorkdayElapsed: elapsed > 0 ? used / elapsed : 0,
    avgPerCalendarDayElapsed: calendarElapsed > 0 ? used / calendarElapsed : 0,
    calendarDaysElapsed: calendarElapsed,
    workdayHours,
    periodWorkHours: total * workdayHours,
    fullPeriodWorkHours: fullPeriodWorkdays * workdayHours,
    elapsedWorkHours: elapsed * workdayHours,
    remainingWorkHoursAfterToday: remainingAfterToday * workdayHours,
    todayWorkHours: todayWeight * workdayHours,
    todayWeight,
    dailyBudgetToday: dailyBudgetBase * todayWeight,
    creditsPerHourBudget: total * workdayHours > 0 ? entitlement / (total * workdayHours) : 0,
    creditsPerHourAverage: elapsed * workdayHours > 0 ? used / (elapsed * workdayHours) : 0,
    todayScheduleFraction,
    elapsedWorkHoursToday: todayWeight * workdayHours * todayScheduleFraction,
    remainingWorkHoursToday: todayWeight * workdayHours * (1 - todayScheduleFraction),
    outsideWorkSchedule,
    workScheduleLabel: schedule.label,
    workScheduleValid: schedule.valid,
  };
}

export type IndicatorColor = 'green' | 'orange' | 'red';

export interface Indicator {
  color: IndicatorColor;
  /** Metrica peggiore tra percentuale attuale e trend fine mese. */
  worstPercent: number;
  /** Quale metrica ha determinato il colore. */
  determinedBy: 'current' | 'trend';
  orangeAbove: number;
  redAbove: number;
  /** true se le soglie configurate erano invalide e sono stati usati i default 85/95. */
  thresholdsResetToDefault: boolean;
}

/**
 * Valida le soglie del cerchio: numeri finiti, 0 < arancione < rosso.
 * Se invalide, torna ai default richiesti: arancione sopra 85, rosso sopra 95.
 */
export function normalizeIndicatorThresholds(orangeAbove: number, redAbove: number): { orangeAbove: number; redAbove: number; resetToDefault: boolean } {
  if (Number.isFinite(orangeAbove) && Number.isFinite(redAbove) && orangeAbove > 0 && redAbove > orangeAbove) {
    return { orangeAbove, redAbove, resetToDefault: false };
  }
  return { orangeAbove: 85, redAbove: 95, resetToDefault: true };
}

/**
 * Cerchio semaforo: colore dalla metrica peggiore tra % attuale del mese
 * e % trend/proiezione fine mese. Rosso se peggiore > soglia rossa,
 * arancione se > soglia arancione, altrimenti verde. Quindi con i default
 * 85 esatto e' verde e 95 esatto e' arancione.
 */
export function usageIndicator(monthPercent: number, projectedPercent: number, orangeAbove = 85, redAbove = 95): Indicator {
  const thresholds = normalizeIndicatorThresholds(orangeAbove, redAbove);
  const current = Number.isFinite(monthPercent) ? monthPercent : 0;
  const trend = Number.isFinite(projectedPercent) ? projectedPercent : 0;
  const determinedBy = trend > current ? 'trend' : 'current';
  const worstPercent = Math.max(current, trend);
  const color: IndicatorColor = worstPercent > thresholds.redAbove ? 'red' : worstPercent > thresholds.orangeAbove ? 'orange' : 'green';
  return {
    color,
    worstPercent,
    determinedBy,
    orangeAbove: thresholds.orangeAbove,
    redAbove: thresholds.redAbove,
    thresholdsResetToDefault: thresholds.resetToDefault,
  };
}

/** Compatibilita' con il vecchio nome: ora arancione sostituisce il giallo. */
export function trafficLight(monthPercent: number, projectedPercent: number, warnAt = 85, alertAt = 95): IndicatorColor {
  return usageIndicator(monthPercent, projectedPercent, warnAt, alertAt).color;
}

export const PLAN_CREDITS: Record<string, number | null> = {
  free: null, // allowance AI Credits non dichiarata; 2.000 completions/mese
  pro: 1500,
  proPlus: 7000,
  max: 20000,
  business: 1900, // per utente, pool organizzazione
  enterprise: 3900, // per utente, pool organizzazione
  legacyPro: 300, // premium requests, piani annuali pre-switch fino a rinnovo
  legacyProPlus: 1500,
};

const WEEKDAYS_IT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

/** Data breve per status bar: «21/12». */
export function formatExhaustionShort(p: Pacing): string | null {
  if (p.exhaustionState === 'exhausted') return 'esauriti';
  if (!p.estimatedExhaustionAt) return null;
  const d = p.estimatedExhaustionAt;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Testo completo data probabile esaurimento, ora locale, stima dichiarata.
 * null se trend <= 100% o stima uguale/successiva a reset/scadenza piano.
 */
export function formatExhaustion(p: Pacing, unit = 'crediti'): string | null {
  if (p.exhaustionState === 'exhausted') return `${unit} già esauriti`;
  if (!p.estimatedExhaustionAt) return null;
  const d = p.estimatedExhaustionAt;
  const date = `${WEEKDAYS_IT[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `📈 previsione esaurimento ${unit}: ${date} ore ${time} (ora locale, stima al ritmo medio dei giorni lavorativi)`;
}

const MONTHS_IT_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** «10 gen» da una data locale. */
export function formatDayShort(d: Date): string {
  return `${d.getDate()} ${MONTHS_IT_SHORT[d.getMonth()]}`;
}

/**
 * Spiegazione periodo crediti: parziale con inizio dichiarato, oppure
 * mese pieno assunto con suggerimento setting se inizio sconosciuto.
 */
export function formatPeriod(p: Pacing): string {
  const range = `${formatDayShort(p.periodStartAt)}–${formatDayShort(p.periodEndAt)}`;
  if (p.isPartialPeriod) {
    const source = p.periodStartSource === 'first-snapshot' ? 'primo snapshot dichiarato' : 'inizio dichiarato nelle impostazioni';
    return `periodo parziale ${range}, ${p.periodWorkHours.toFixed(1).replace('.', ',')} ore lavorative (${formatWeightedDays(p.periodWorkdays)} giorni pesati x ${p.workdayHours}h; mese pieno ${p.fullPeriodWorkHours.toFixed(1).replace('.', ',')} ore; ${source}): crediti pieni divisi sulle sole ore dal ${formatDayShort(p.periodStartAt)} al reset`;
  }
  const invalid = p.periodStartInvalid ? ' Data inizio dichiarata invalida o futura, ignorata.' : '';
  return `periodo pieno ${range}, ${p.periodWorkHours.toFixed(1).replace('.', ',')} ore lavorative (${formatWeightedDays(p.periodWorkdays)} giorni pesati x ${p.workdayHours}h).${invalid} Se hai acquistato a mese iniziato, imposta copilotCredits.periodStartDate (es. data acquisto) per dividere i crediti sulle sole ore fino al reset`;
}

/** Formula trend trasparente: media giorno lavorativo x giorni periodo. */
export function formatTrend(p: Pacing, unit = 'crediti'): string {
  return `trend = media reale ${p.creditsPerHourAverage.toFixed(2).replace('.', ',')} ${unit}/ora (${p.used.toFixed(0)} usati / ${p.elapsedWorkHours.toFixed(1).replace('.', ',')} ore lavorative trascorse) x ${p.periodWorkHours.toFixed(1).replace('.', ',')} ore lavorative del periodo = ${p.projectedMonthEnd.toFixed(0)} ${unit} (${p.projectedPercent.toFixed(1)}%); vista secondaria giorni pesati: media ${p.avgPerWorkdayElapsed.toFixed(1)} ${unit}/giorno pesato, ${formatWeightedDays(p.workdaysElapsed)}/${formatWeightedDays(p.periodWorkdays)} giorni; media calendario distinta ${p.avgPerCalendarDayElapsed.toFixed(1)} ${unit}/giorno su ${p.calendarDaysElapsed} giorni`;
}
