import { UiLanguage, t } from './i18n';
// Calendario settings: marcature giorno e ridistribuzione crediti.
// Tipi non lavorativi esclusi dai giorni lavorativi del periodo effettivo:
// budget giorno, media trend, esaurimento e guardrail si ricalcolano subito.

export type DayType = 'lavorativo' | 'festivita' | 'ferie' | 'permesso' | 'non-lavorativo';
export const DAY_TYPES: DayType[] = ['lavorativo', 'festivita', 'ferie', 'permesso', 'non-lavorativo'];
export const DAY_TYPE_LABELS: Record<DayType, string> = {
  lavorativo: 'Giorno lavorativo',
  festivita: 'Festività',
  ferie: 'Ferie',
  permesso: 'Permesso',
  'non-lavorativo': 'Non lavorativo',
};
export type DayMarks = Record<string, DayType>;
/** Ore di permesso per data. Assente su un permesso = vecchia marcatura senza ore: giornata intera dichiarata. */
export type PermessoHours = Record<string, number>;
export const DEFAULT_WORKDAY_HOURS = 8;

export function normalizeWorkdayHours(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= 24 ? n : DEFAULT_WORKDAY_HOURS;
}
/** Valida ore permesso: finite, 0..ore giornata standard. null = invalido. */
export function validatePermessoHours(hours: unknown, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): number | null {
  const standard = normalizeWorkdayHours(workdayHours);
  if (hours === null || hours === undefined || hours === '') return null;
  const n = Number(hours);
  return Number.isFinite(n) && n >= 0 && n <= standard ? n : null;
}
export function normalizePermessoHours(raw: unknown, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): PermessoHours {
  const out: PermessoHours = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [date, hours] of Object.entries(raw as Record<string, unknown>)) {
    const valid = validatePermessoHours(hours, workdayHours);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && valid !== null) out[date] = valid;
  }
  return out;
}
/** Peso lavorativo: lavorativo 1, ferie/festivita/non lavorativo 0, permesso 1 - ore/standard (4/8=0,5). Permesso senza ore = 0 giornata intera. */
export function dayWeight(type: DayType, permessoHours?: number | null, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): number {
  if (type === 'lavorativo') return 1;
  if (type !== 'permesso') return 0;
  const standard = normalizeWorkdayHours(workdayHours);
  const valid = validatePermessoHours(permessoHours, standard);
  return valid === null ? 0 : 1 - valid / standard;
}
export function isLegacyFullDayPermesso(marks: DayMarks, hours: PermessoHours, date: string): boolean {
  return marks[date] === 'permesso' && validatePermessoHours(hours[date]) === null;
}
/** Pesi frazionari da passare al pacing: solo permessi parziali (0<peso<1 o peso 0 con ore=standard). */
export function dayWeights(marks: DayMarks, hours: PermessoHours = {}, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [date, type] of Object.entries(marks)) {
    if (type === 'permesso' && validatePermessoHours(hours[date], workdayHours) !== null) out[date] = dayWeight(type, hours[date], workdayHours);
  }
  return out;
}
export function formatHours(hours: number): string { return Number.isInteger(hours) ? String(hours) : String(hours).replace('.', ','); }
export function dayTypeLabel(type: DayType, hours?: number | null, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): string {
  if (type !== 'permesso') return DAY_TYPE_LABELS[type];
  const standard = normalizeWorkdayHours(workdayHours);
  const valid = validatePermessoHours(hours, standard);
  if (valid === null) return 'Permesso giornata intera (vecchia marcatura senza ore)';
  const weight = dayWeight(type, valid, standard).toFixed(2).replace('.', ',');
  return `Permesso ${formatHours(valid)}h su ${formatHours(standard)}h · peso ${weight}${valid * 2 === standard ? ' (mezza giornata lavorabile)' : ''}`;
}

export function normalizeDayMarks(raw: unknown): DayMarks {
  const out: DayMarks = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [date, type] of Object.entries(raw as Record<string, unknown>)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && DAY_TYPES.includes(type as DayType)) out[date] = type as DayType;
  }
  return out;
}

/** Date da escludere dai giorni lavorativi: marcature non lavorative. */
export function nonWorkingDates(marks: DayMarks, holidays: string[] = [], permessoHours: PermessoHours = {}, workdayHours: unknown = DEFAULT_WORKDAY_HOURS): string[] {
  const set = new Set(holidays);
  for (const [date, type] of Object.entries(marks)) {
    // Permesso parziale resta giorno lavorativo pesato, non escluso.
    if (type !== 'lavorativo' && dayWeight(type, permessoHours[date], workdayHours) === 0) set.add(date);
  }
  // Marcatura lavorativo esplicita vince sulla vecchia lista holidays.
  for (const [date, type] of Object.entries(marks)) if (type === 'lavorativo') set.delete(date);
  return [...set].sort();
}

export function applyMark(marks: DayMarks, date: string, type: DayType): DayMarks {
  const next = { ...marks };
  if (type === 'lavorativo') delete next[date]; // default: nessuna marcatura
  else next[date] = type;
  return next;
}

export function resetMonthMarks(marks: DayMarks, year: number, month0: number): DayMarks {
  const prefix = `${year}-${String(month0 + 1).padStart(2, '0')}-`;
  return Object.fromEntries(Object.entries(marks).filter(([d]) => !d.startsWith(prefix)));
}
export function resetMonthPermessoHours(hours: PermessoHours, year: number, month0: number): PermessoHours {
  const prefix = `${year}-${String(month0 + 1).padStart(2, '0')}-`;
  return Object.fromEntries(Object.entries(hours).filter(([d]) => !d.startsWith(prefix)));
}
/** Applica/rimuove ore permesso coerenti col tipo: solo permesso con ore valide le conserva. */
export function applyPermessoHours(hours: PermessoHours, date: string, type: DayType, permessoHours?: number | null): PermessoHours {
  const next = { ...hours };
  if (type === 'permesso' && permessoHours !== null && permessoHours !== undefined) next[date] = permessoHours;
  else delete next[date];
  return next;
}

function easterSunday(year: number): Date {
  // Algoritmo di Computus (Meeus/Jones/Butcher).
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function key(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Festività nazionali italiane note: date fisse + Lunedì dell'Angelo. */
export function italianHolidays(year: number): Record<string, string> {
  const fixed: Record<string, string> = {
    [`${year}-01-01`]: 'Capodanno', [`${year}-01-06`]: 'Epifania',
    [`${year}-04-25`]: 'Liberazione', [`${year}-05-01`]: 'Festa del lavoro',
    [`${year}-06-02`]: 'Festa della Repubblica', [`${year}-08-15`]: 'Ferragosto',
    [`${year}-11-01`]: 'Ognissanti', [`${year}-12-08`]: 'Immacolata',
    [`${year}-12-25`]: 'Natale', [`${year}-12-26`]: 'Santo Stefano',
  };
  const pasquetta = easterSunday(year); pasquetta.setDate(pasquetta.getDate() + 1);
  fixed[key(pasquetta)] = "Lunedì dell'Angelo";
  return fixed;
}

/**
 * Suggerimenti mese: weekend fuori dai giorni lavorativi configurati =
 * non-lavorativo, festività italiane note = festivita. Solo proposta:
 * si applica con conferma utente, mai in automatico.
 */
export function suggestMonthMarks(year: number, month0: number, workdays: number[]): DayMarks {
  const holidays = italianHolidays(year);
  const out: DayMarks = {};
  const total = new Date(year, month0 + 1, 0).getDate();
  for (let d = 1; d <= total; d++) {
    const date = new Date(year, month0, d);
    const iso = date.getDay() === 0 ? 7 : date.getDay();
    if (holidays[key(date)]) out[key(date)] = 'festivita';
    else if (!workdays.includes(iso)) out[key(date)] = 'non-lavorativo';
  }
  return out;
}

const MONTHS_IT = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const COLORS: Record<DayType, string> = {
  lavorativo: '#1f6feb', festivita: '#d29922', ferie: '#3fb950', permesso: '#d946ef', 'non-lavorativo': '#6e7681',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export type CalendarView='planning'|'credits'|'both';
export interface DayCreditUsage{date:string;credits:number|null;completions?:number|null;budget?:number|null;completionsBudget?:number|null;source?:string;estimated?:boolean;providerDetails?:string;taskDetails?:string;unattributedCredits?:number;lowerBound?:boolean;estimatedLabel?:string}
export function usagePercent(credits:number|null|undefined,budget:number|null|undefined):number|null{return credits==null||!budget||budget<=0?null:credits/budget*100}
export function usageColor(percent:number|null,orangeAbove=85,redAbove=95):string{return percent===null?'#6e7681':percent>redAbove?'#f85149':percent>orangeAbove?'#d29922':'#3fb950'}
export interface CalendarSummary {
  monthUsedCredits?: number;
  todayDetectedCredits?: number;
  todayCredits?: number;
  unattributedCredits?: number;
  manualAttributionCredits?: number;
  distributedCredits?: number;
  attributionMode?: string;
  periodWorkdays: number;
  dailyBudgetBase: number;
  avgPerWorkdayElapsed: number;
  projectedPercent: number;
  exhaustionText: string | null;
}

/** Pannello calendario cliccabile, accessibile da tastiera (button nativi). */
export function renderCalendarHtml(opts: {
  year: number; month0: number; marks: DayMarks; workdays: number[]; permessoHours?: PermessoHours; workdayHours?: number; daySchedules?: DaySchedules;
  summary: CalendarSummary | null; nonce: string; isNextMonth: boolean; history?: MarkChange[]; canUndo?: boolean; language?: UiLanguage; timeZoneLabel?: string; view?: CalendarView; usage?: Record<string,DayCreditUsage>; orangeAbove?: number; redAbove?: number;
}): string {
  const { year, month0, marks, workdays } = opts;
  const permessoHours = opts.permessoHours ?? {};
  const workdayHours = normalizeWorkdayHours(opts.workdayHours);
  const daySchedules = opts.daySchedules ?? {};
  const holidays = italianHolidays(year);
  const first = new Date(year, month0, 1);
  const lead = (first.getDay() + 6) % 7; // lunedi' prima colonna
  const total = new Date(year, month0 + 1, 0).getDate();
  const cells: string[] = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let d = 1; d <= total; d++) {
    const date = new Date(year, month0, d);
    const k = key(date);
    const iso = date.getDay() === 0 ? 7 : date.getDay();
    const type: DayType = marks[k] ?? (workdays.includes(iso) ? 'lavorativo' : 'non-lavorativo');
    const lang0=opts.language??'it'; const view0=opts.view??'planning'; const u=opts.usage?.[k]; const pct=usagePercent(u?.credits,u?.budget); const cpct=usagePercent(u?.completions,u?.completionsBudget);
    const unattributed=u?.unattributedCredits??0; const creditText=!u||u.credits===null?`— ${t(lang0,'absent')}`:`${u.lowerBound?'≥':''}${u.credits.toFixed(1).replace('.',lang0==='it'?',':'.')} ${t(lang0,'credits')}${pct===null?'':` · ${pct.toFixed(0)}%`}${unattributed>0?`<br>+${unattributed.toFixed(1).replace('.',lang0==='it'?',':'.')} ${lang0==='en'?'unattributed before first snapshot':'non attribuiti prima del primo snapshot'}`:''}${u.estimatedLabel?`<br>${u.estimatedLabel}`:''}`;
    const compText=u?.completions==null?'':`<br>⌨ ${u.completions.toFixed(0)} ${t(lang0,'completions')}${cpct===null?'':` · ${cpct.toFixed(0)}%`}`;
    const detail=u?` ${t(lang0,'creditsConsumed')}: ${u.credits===null?t(lang0,'absent'):`${u.lowerBound?'≥':''}${u.credits.toFixed(1)} rilevati`}${unattributed>0?`, ${unattributed.toFixed(1)} non attribuiti prima del primo snapshot`:''}${pct===null?'':`, ${t(lang0,'dailyBudgetUse')} ${pct.toFixed(1)}%`}${u.completions==null?'':`, ${t(lang0,'completions')} ${u.completions}`}${u.source?`, ${t(lang0,'source')} ${u.source}`:''}${u.estimated?` (${t(lang0,'estimated')})`:''}${u.providerDetails?`. ${t(lang0,'provider')}: ${u.providerDetails}`:''}${u.taskDetails?`. ${t(lang0,'task')}: ${u.taskDetails}`:''}.`:` ${t(lang0,'creditsConsumed')}: ${t(lang0,'absent')}.`;
    const label = `${d} ${MONTHS_IT[month0]} ${year}: ${dayTypeLabel(type, permessoHours[k], workdayHours)}, ${dayScheduleLabel(daySchedules[k])}${holidays[k] ? ` (${holidays[k]})` : ''}.${detail} ${view0==='credits'?'':lang0==='en'?'Activate to apply selected type.':'Attiva per applicare il tipo selezionato.'}`;
    const color=view0==='planning'?COLORS[type]:usageColor(pct,opts.orangeAbove??85,opts.redAbove??95);
    const safeCreditText=creditText.split('<br>').map(esc).join('<br>'); const body=view0==='planning'?`${esc(dayTypeLabel(type, permessoHours[k], workdayHours))}${daySchedules[k] ? `<br>${esc(daySchedules[k].start)}-${esc(daySchedules[k].end)}` : ''}`:view0==='credits'?`${safeCreditText}${compText}`:`${esc(dayTypeLabel(type, permessoHours[k], workdayHours))}<br><b>${safeCreditText}</b>${compText}`;
    cells.push(`<button type="button" class="day" data-date="${k}" data-current="${type}" aria-label="${esc(label)}" title="${esc(label)}" style="border-color:${color};background:${color}33"><strong>${d}</strong><small>${body}</small></button>`);
  }
  const toolbar = DAY_TYPES.map((t) =>
    `<button type="button" class="paint" data-type="${t}" aria-pressed="${t === 'ferie'}" style="border-color:${COLORS[t]}">${DAY_TYPE_LABELS[t]}</button>`).join('');
  const s = opts.summary;
  const lang = opts.language ?? 'it';
  const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${opts.nonce}';">
<style>body{font-family:var(--vscode-font-family,system-ui,sans-serif);color:var(--vscode-foreground,#e6edf3);background:var(--vscode-editor-background,#0d1117);padding:20px;max-width:880px;margin:0 auto}
h1{font-size:20px;text-transform:capitalize}input{color:inherit;background:rgba(128,128,128,.12);border:1px solid rgba(128,128,128,.5);border-radius:7px;padding:7px;width:76px}.muted{opacity:.78;font-size:13.5px;line-height:1.5}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}button{cursor:pointer;color:inherit;background:rgba(128,128,128,.12);border:2px solid rgba(128,128,128,.4);border-radius:9px;padding:8px 12px;font:inherit}
button:focus-visible{outline:3px solid #4da3ff;outline-offset:2px}.paint[aria-pressed="true"]{background:rgba(77,163,255,.28);font-weight:700}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:7px}.dow{text-align:center;font-size:12px;opacity:.75;text-transform:uppercase}
.day{min-height:76px;display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left}.day strong{font-size:19px}.day small{font-size:11.5px;line-height:1.25}
.summary{border:1px solid rgba(128,128,128,.35);border-radius:10px;padding:13px 15px;margin:16px 0;font-size:14px;line-height:1.55}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;margin:10px 0}.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px}select{color:inherit;background:rgba(128,128,128,.12);border:1px solid rgba(128,128,128,.5);border-radius:7px;padding:7px}.nav{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}</style></head><body>
<h1>${lang === 'en' ? 'Calendar' : 'Calendario'} ${MONTHS_IT[month0]} ${year}</h1>${opts.timeZoneLabel ? `<p class="muted">${t(lang, 'timezone')}: ${esc(opts.timeZoneLabel)} · ${lang === 'en' ? 'calendar days are local days in this timezone' : 'i giorni del calendario sono giorni locali in questo timezone'}</p>` : ''}
<div class="toolbar"><label>${t(lang,'calendarView')} <select id="calendarView" aria-label="${t(lang,'calendarView')}"><option value="planning" ${(opts.view??'planning')==='planning'?'selected':''}>${t(lang,'planning')}</option><option value="credits" ${opts.view==='credits'?'selected':''}>${t(lang,'creditsConsumed')}</option><option value="both" ${opts.view==='both'?'selected':''}>${t(lang,'both')}</option></select></label></div>
<div class="legend" aria-label="Legenda">${DAY_TYPES.map((x)=>`<span><i style="background:${COLORS[x]}"></i>${lang==='en'?t(lang,x==='lavorativo'?'workday':x==='festivita'?'holiday':x==='ferie'?'vacation':x==='permesso'?'leave':'nonWorkday'):DAY_TYPE_LABELS[x]}</span>`).join('')}<span><i style="background:#3fb950"></i>≤${opts.orangeAbove??85}%</span><span><i style="background:#d29922"></i>&gt;${opts.orangeAbove??85}%</span><span><i style="background:#f85149"></i>&gt;${opts.redAbove??95}%</span><span><i style="background:#6e7681"></i>${t(lang,'absent')}</span></div>
<p class="muted">Seleziona un tipo, poi clicca i giorni (o Tab + Invio/Spazio). Clicca di nuovo un giorno già marcato con lo stesso tipo per tornare a Giorno lavorativo; oppure seleziona Giorno lavorativo e clicca il giorno. Festività, ferie e non lavorativi peso 0, lavorativo peso 1. Permesso: indica le ore, peso = 1 - ore/ore giornata standard (qualsiasi ora: 1h lascia 7h, 2h lascia 6h, 4h lascia 4h su giornata da 8h); vecchie marcature permesso senza ore = giornata intera dichiarata. Giorni lavorativi pesati decimali ridistribuiscono subito budget giorno, media trend, data esaurimento e guardrail. Salvataggio in settings e SQLite.</p>
${s && s.monthUsedCredits !== undefined ? `<div class="summary" aria-live="polite"><strong>Coerenza crediti mese:</strong> usati mese ${s.monthUsedCredits.toFixed(1).replace('.', lang==='it'?',':'.')} · rilevati oggi ${s.unattributedCredits && s.unattributedCredits > 0 ? '≥' : ''}${(s.todayDetectedCredits ?? 0).toFixed(1).replace('.', lang==='it'?',':'.')}${s.manualAttributionCredits && s.manualAttributionCredits > 0 ? ` · attribuiti manualmente a oggi (stimato/manuale) ${s.manualAttributionCredits.toFixed(1).replace('.', lang==='it'?',':'.')} · oggi totale ${(s.todayCredits ?? 0).toFixed(1).replace('.', lang==='it'?',':'.')}` : ''} · non attribuiti ${(s.unattributedCredits ?? 0).toFixed(1).replace('.', lang==='it'?',':'.')}. I non attribuiti sono crediti usati prima del primo snapshot/baseline. Default: ripartiti sui giorni lavorati senza dato, pesati per ore lavorabili (weekend/festivi/ferie esclusi, permessi proporzionali), celle marcate stimato · dato assente, somma esatta totale mese. Alternative: tutto alla data installazione/primo snapshot, oppure tutto a oggi. <label>Attribuzione non attribuiti <select id="attributionMode" aria-label="Attribuzione crediti non attribuiti"><option value="worked-absent" ${s.attributionMode==='worked-absent'||!s.attributionMode?'selected':''}>Giorni lavorati senza dato</option><option value="installation-date" ${s.attributionMode==='installation-date'?'selected':''}>Data installazione</option><option value="today" ${s.attributionMode==='today'?'selected':''}>Oggi</option></select></label> <button type="button" id="attributeToday">Attribuisci a oggi</button> ${s.manualAttributionCredits && s.manualAttributionCredits > 0 ? '<button type="button" id="undoAttribution">Annulla attribuzione a oggi</button>' : ''}</div>` : ''}
<div class="toolbar"><label>Ore permesso <input id="permessoHours" type="number" min="0" max="${workdayHours}" step="0.5" value="4" aria-label="Ore di permesso da applicare"></label>
<label>Ore giornata standard <input id="workdayHours" type="number" min="0.5" max="24" step="0.5" value="${workdayHours}" aria-label="Ore giornata standard"></label>
<button type="button" id="saveWorkdayHours">Salva ore giornata</button><span id="hoursError" role="alert"></span></div>
<div class="toolbar" role="group" aria-label="Tipo giorno da applicare">${toolbar}</div>
<div class="cal" aria-label="Calendario ${MONTHS_IT[month0]} ${year}">${['lun','mar','mer','gio','ven','sab','dom'].map((d) => `<span class="dow">${d}</span>`).join('')}${cells.join('')}</div>
${s ? `<div class="summary" aria-live="polite"><strong>Ridistribuzione immediata:</strong> ${s.periodWorkdays.toFixed(2).replace('.', ',')} giorni lavorativi pesati nel periodo effettivo · budget giorno base ${s.dailyBudgetBase.toFixed(1)} crediti · media trend ${s.avgPerWorkdayElapsed.toFixed(1)} crediti/giorno lavorativo · proiezione ${s.projectedPercent.toFixed(1)}%${s.exhaustionText ? ` · ${esc(s.exhaustionText)}` : ''}</div>` : '<p class="muted">Quota non ancora letta: marcature salvate comunque, ricalcolo appena arriva la quota.</p>'}
<h2>Orario singolo giorno</h2>
<p class="muted">Ogni giorno modificabile: override inizio/fine/pausa e ore permesso, default ereditato 09:00-18:00 pausa 13:00-14:00 (8h). Ricalcolo ore/trend immediato, undo e reset giorno/mese, storico marcature.</p>
<div class="toolbar">
<label>Data <input id="schedDate" type="date" aria-label="Data override orario"></label>
<label>Inizio <input id="schedStart" type="time" value="09:00"></label>
<label>Fine <input id="schedEnd" type="time" value="18:00"></label>
<label>Pausa inizio <input id="schedLunchStart" type="time" value="13:00"></label>
<label>Pausa fine <input id="schedLunchEnd" type="time" value="14:00"></label>
<label>Permesso ore <input id="schedPermesso" type="number" min="0" step="0.5" value="0"></label>
<button type="button" id="saveSchedule">Salva orario giorno</button>
<button type="button" id="resetSchedule">Reset orario giorno</button>
</div>
<div class="nav">
<button type="button" id="prev">Mese corrente</button>
<button type="button" id="next">Mese successivo</button>
${opts.isNextMonth ? '<button type="button" id="suggest">Precompila weekend e festività note (conferma)</button>' : ''}
<button type="button" id="undo" ${opts.canUndo ? '' : 'disabled'}>Annulla ultima modifica</button>
<button type="button" id="reset">Azzera marcature del mese</button>
</div>
${opts.history?.length ? '<h2>Storico marcature</h2><ul>' + opts.history.slice(0, 12).map((h) => '<li>' + esc(h.at.slice(0, 16).replace('T', ' ')) + ' · ' + esc(h.date) + ': ' + esc(h.before ? dayTypeLabel(h.before, h.beforeHours, workdayHours) : 'nessuna') + ' → ' + esc(h.after ? dayTypeLabel(h.after, h.afterHours, workdayHours) : 'nessuna') + '</li>').join('') + '</ul>' : ''}
<p class="muted">Modificabile in qualsiasi momento, anche giorni passati e futuri del mese corrente: ricalcolo immediato, undo e reset mese disponibili. Mese successivo: precompilazione solo su conferma, weekend dai giorni lavorativi configurati e festività nazionali italiane note (date fisse e Lunedì dell'Angelo); ferie e permessi li marchi tu.</p>
<script nonce="${opts.nonce}">
const vscode = acquireVsCodeApi();
let paint = 'ferie'; const viewMode=document.getElementById('calendarView').value; document.getElementById('calendarView').addEventListener('change',(e)=>vscode.postMessage({type:'calendarView',view:e.target.value}));
document.querySelectorAll('.paint').forEach((b) => b.addEventListener('click', () => {
  paint = b.dataset.type;
  document.querySelectorAll('.paint').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
document.querySelectorAll('.day').forEach((b) => b.addEventListener('click', () => { if(viewMode==='credits') return;
  const standard = Number(document.getElementById('workdayHours').value);
  const hours = Number(document.getElementById('permessoHours').value);
  const error = document.getElementById('hoursError');
  const nextType = b.dataset.current === paint && paint !== 'lavorativo' ? 'lavorativo' : paint;
  if (nextType === 'permesso' && (!Number.isFinite(hours) || !Number.isFinite(standard) || standard <= 0 || hours < 0 || hours > standard)) {
    error.textContent = 'Ore permesso invalide: inserisci un valore da 0 alle ore giornata standard.';
    return;
  }
  error.textContent = '';
  vscode.postMessage({ type: 'mark', date: b.dataset.date, dayType: nextType, permessoHours: nextType === 'permesso' ? hours : null, workdayHours: standard });
}));
document.getElementById('attributeToday')?.addEventListener('click', () => vscode.postMessage({ type: 'attributeUnattributedToday' }));
document.getElementById('attributionMode')?.addEventListener('change', (e) => vscode.postMessage({ type: 'attributionMode', mode: e.target.value }));
document.getElementById('undoAttribution')?.addEventListener('click', () => vscode.postMessage({ type: 'undoAttributionToday' }));
document.getElementById('saveWorkdayHours').addEventListener('click', () => {
  const standard = Number(document.getElementById('workdayHours').value);
  if (!Number.isFinite(standard) || standard <= 0 || standard > 24) { document.getElementById('hoursError').textContent = 'Ore giornata invalide: valore maggiore di 0 e massimo 24.'; return; }
  vscode.postMessage({ type: 'workdayHours', workdayHours: standard });
});
document.getElementById('prev').addEventListener('click', () => vscode.postMessage({ type: 'month', offset: 0 }));
document.getElementById('next').addEventListener('click', () => vscode.postMessage({ type: 'month', offset: 1 }));
document.getElementById('reset').addEventListener('click', () => vscode.postMessage({ type: 'resetMonth' }));
document.getElementById('undo').addEventListener('click', () => vscode.postMessage({ type: 'undo' }));
document.getElementById('saveSchedule').addEventListener('click', () => {
  const date=document.getElementById('schedDate').value;
  const schedule={start:document.getElementById('schedStart').value,end:document.getElementById('schedEnd').value,lunchStart:document.getElementById('schedLunchStart').value||undefined,lunchEnd:document.getElementById('schedLunchEnd').value||undefined};
  const permesso=Number(document.getElementById('schedPermesso').value);
  if(!date||!schedule.start||!schedule.end||schedule.end<=schedule.start){document.getElementById('hoursError').textContent='Orario giorno invalido: data richiesta e fine dopo inizio.';return;}
  vscode.postMessage({type:'daySchedule',date,schedule,permessoHours:permesso});
});
document.getElementById('resetSchedule').addEventListener('click', () => {
  const date=document.getElementById('schedDate').value;
  if(date) vscode.postMessage({type:'resetDaySchedule',date});
});
const suggest = document.getElementById('suggest');
if (suggest) suggest.addEventListener('click', () => vscode.postMessage({ type: 'applySuggestions' }));
</script></body></html>`;
  if (lang !== 'en') return html;
  return html.split('Giorno lavorativo').join('Workday').split('Festività').join('Holiday').split('Ferie').join('Vacation').split('Permesso').join('Leave').split('Non lavorativo').join('Non-workday').split('Ore permesso').join('Leave hours').split('Ore giornata standard').join('Standard workday hours').split('Salva ore giornata').join('Save workday hours').split('Orario singolo giorno').join('Single-day schedule').split('Mese corrente').join('Current month').split('Mese successivo').join('Next month').split('Annulla ultima modifica').join('Undo last change').split('Azzera marcature del mese').join('Clear month marks').split('Storico marcature').join('Mark history');
}

export interface MarkChange { date: string; before: DayType | null; after: DayType | null; beforeHours?: number | null; afterHours?: number | null; beforeSchedule?: DaySchedule | null; afterSchedule?: DaySchedule | null; at: string; }

/** Undo ultima marcatura: ripristina tipo precedente (null = nessuna). */
export function undoMark(marks: DayMarks, change: MarkChange): DayMarks {
  const next = { ...marks };
  if (!change.before || change.before === 'lavorativo') delete next[change.date];
  else next[change.date] = change.before;
  return next;
}

/** Undo ore permesso coerente con undoMark. */
export function undoPermessoHours(hours: PermessoHours, change: MarkChange): PermessoHours {
  return applyPermessoHours(hours, change.date, change.before ?? 'lavorativo', change.beforeHours ?? null);
}

export interface DaySchedule { start: string; end: string; lunchStart?: string; lunchEnd?: string; }
export type DaySchedules = Record<string, DaySchedule>;
function timeHours(v: string | undefined): number | null {
  if (!v) return null; const m=v.match(/^(\d{1,2}):(\d{2})$/); if(!m) return null;
  const h=Number(m[1]), min=Number(m[2]); return h<=24&&min<60?h+min/60:null;
}
export function validateDaySchedule(s: DaySchedule): boolean {
  const start=timeHours(s.start), end=timeHours(s.end);
  if (start===null||end===null||end<=start) return false;
  const ls=timeHours(s.lunchStart), le=timeHours(s.lunchEnd);
  if ((s.lunchStart||s.lunchEnd) && (ls===null||le===null||le<=ls||ls<start||le>end)) return false;
  return true;
}
export function dayScheduleHours(s: DaySchedule): number {
  if (!validateDaySchedule(s)) return 0;
  const pause=(timeHours(s.lunchEnd)??0)-(timeHours(s.lunchStart)??0);
  return (timeHours(s.end)??0)-(timeHours(s.start)??0)-Math.max(0,pause);
}
export function normalizeDaySchedules(raw: unknown): DaySchedules {
  const out: DaySchedules={}; if(!raw||typeof raw!=='object') return out;
  for(const [date,s] of Object.entries(raw as Record<string,unknown>)){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!s||typeof s!=='object') continue;
    const v=s as DaySchedule; if(validateDaySchedule(v)) out[date]={start:v.start,end:v.end,lunchStart:v.lunchStart||undefined,lunchEnd:v.lunchEnd||undefined};
  } return out;
}
/** Ore lavorabili per data: override orario giorno - permesso; ferie/festivita/non lavorativo 0; weekend 0 salvo override esplicito. */
export function dayWorkHoursMap(opts:{marks:DayMarks;permessoHours?:PermessoHours;schedules?:DaySchedules;standardHours:number;workdays:number[];holidays?:string[];from:Date;to:Date}): Record<string,number> {
  const out:Record<string,number>={}; const holidays=new Set(opts.holidays??[]);
  const cursor=new Date(opts.from.getFullYear(),opts.from.getMonth(),opts.from.getDate());
  while(cursor<=opts.to){
    const k=key(cursor), iso=cursor.getDay()===0?7:cursor.getDay(), type=opts.marks[k];
    const schedule=opts.schedules?.[k];
    let hours=0;
    if(type && type!=='lavorativo' && type!=='permesso') hours=0;
    else if(schedule) hours=Math.max(0,dayScheduleHours(schedule)-(type==='permesso'?(validatePermessoHours(opts.permessoHours?.[k],opts.standardHours)??dayScheduleHours(schedule)):0));
    else if(type==='permesso') hours=dayWeight(type,opts.permessoHours?.[k],opts.standardHours)*opts.standardHours;
    else if(opts.workdays.includes(iso)&&!holidays.has(k)) hours=opts.standardHours;
    if(schedule||type==='permesso') out[k]=hours;
    cursor.setDate(cursor.getDate()+1);
  } return out;
}
export function dayScheduleLabel(s?: DaySchedule): string {
  return s?`${s.start}-${s.end}${s.lunchStart&&s.lunchEnd?`, pausa ${s.lunchStart}-${s.lunchEnd}`:', nessuna pausa'} (${formatHours(dayScheduleHours(s))}h)`:'orario ereditato 09:00-18:00, pausa 13:00-14:00 (8h)';
}
