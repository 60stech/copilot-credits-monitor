// UI language Italiano/English. Setting: auto (VS Code language) | it | en.
// Default auto: English VS Code -> en, everything else -> it (Christian).

export type UiLanguage = 'it' | 'en';
export function resolveLanguage(setting?: string | null, vscodeLanguage?: string | null): UiLanguage {
  const s = (setting ?? 'auto').trim().toLowerCase();
  if (s === 'it' || s === 'italiano' || s === 'italian') return 'it';
  if (s === 'en' || s === 'english' || s === 'inglese') return 'en';
  return (vscodeLanguage ?? '').toLowerCase().startsWith('en') ? 'en' : 'it';
}
export function localeFor(lang: UiLanguage): string { return lang === 'en' ? 'en-GB' : 'it-IT'; }
export function formatNumber(lang: UiLanguage, value: number, digits = 1): string {
  return new Intl.NumberFormat(localeFor(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

const IT: Record<string, string> = {
  today: 'oggi', trend: 'trend', remaining: 'rimasti', completions: 'completions', models: 'modelli',
  exhausted: 'esauriti', credits: 'crediti', workHoursRemaining: 'ore lavorative rimanenti fino al reset',
  hoursUntilReset: 'ore di calendario fino al reset', resetAt: 'reset piano', timezone: 'timezone',
  systemTimezone: 'timezone di sistema', exhaustionForecast: 'previsione esaurimento',
  alreadyExhausted: 'già esauriti', localTimeEstimate: 'stima al ritmo medio dei giorni lavorativi',
  dashboard: 'Dashboard', modelsAndTasks: 'Modelli e task', autocomplete: 'Autocompletamento',
  settings: 'Impostazioni guidate', calendar: 'Calendario festività/ferie/permessi',
  refresh: 'Aggiorna', importCsv: 'Importa CSV usage', language: 'Lingua interfaccia',
  languageAuto: 'Automatica (lingua VS Code)', italian: 'Italiano', english: 'English',
  chooseTimezone: 'Timezone (IANA) per ore lavorative e reset',
  timezoneSystem: 'Sistema ({tz})', timezoneCustom: 'Altro timezone IANA…',
  invalidTimezone: 'Timezone non valido: usato quello di sistema {tz}.',
  monthPercent: '% mese', todayPercent: '% di oggi sul budget giorno', projected: 'proiezione fine mese',
  dailyBudget: 'budget giorno', perHour: 'crediti/ora', history: 'Storico', insights: 'Insights',
  name: 'Nome', percent: '%', workday: 'Giorno lavorativo', holiday: 'Festività', vacation: 'Ferie',
  leave: 'Permesso', nonWorkday: 'Non lavorativo', save: 'Salva', cancel: 'Annulla',
  currentChatProvider: 'provider chat corrente', completionsProvider: 'provider autocompletamento',
  softLock: 'soft-lock', unlimited: 'illimitato', declaredStats: 'statistiche dichiarate',
  local: 'locale', plan: 'piano', period: 'periodo', partialPeriod: 'periodo parziale', fullPeriod: 'periodo pieno',
  workHours: 'ore lavorative', elapsed: 'trascorse', remainingHours: 'ore rimanenti',
  updated: 'aggiornato', stale: 'dati non aggiornati', sampleData: 'dati di esempio dichiarati',
};
const EN: Record<string, string> = {
  today: 'today', trend: 'trend', remaining: 'left', completions: 'completions', models: 'models',
  exhausted: 'exhausted', credits: 'credits', workHoursRemaining: 'work hours remaining until reset',
  hoursUntilReset: 'calendar hours until reset', resetAt: 'plan reset', timezone: 'timezone',
  systemTimezone: 'system timezone', exhaustionForecast: 'exhaustion forecast',
  alreadyExhausted: 'already exhausted', localTimeEstimate: 'estimate at the average workday pace',
  dashboard: 'Dashboard', modelsAndTasks: 'Models and tasks', autocomplete: 'Autocomplete',
  settings: 'Guided settings', calendar: 'Calendar holidays/vacation/leave',
  refresh: 'Refresh', importCsv: 'Import usage CSV', language: 'Interface language',
  languageAuto: 'Automatic (VS Code language)', italian: 'Italiano', english: 'English',
  chooseTimezone: 'Timezone (IANA) for work hours and reset',
  timezoneSystem: 'System ({tz})', timezoneCustom: 'Other IANA timezone…',
  invalidTimezone: 'Invalid timezone: using system timezone {tz}.',
  monthPercent: 'month %', todayPercent: 'today % of daily budget', projected: 'month-end projection',
  dailyBudget: 'daily budget', perHour: 'credits/hour', history: 'History', insights: 'Insights',
  name: 'Name', percent: '%', workday: 'Workday', holiday: 'Holiday', vacation: 'Vacation',
  leave: 'Leave', nonWorkday: 'Non-workday', save: 'Save', cancel: 'Cancel',
  currentChatProvider: 'current chat provider', completionsProvider: 'autocomplete provider',
  softLock: 'soft-lock', unlimited: 'unlimited', declaredStats: 'declared statistics',
  local: 'local', plan: 'plan', period: 'period', partialPeriod: 'partial period', fullPeriod: 'full period',
  workHours: 'work hours', elapsed: 'elapsed', remainingHours: 'hours remaining',
  updated: 'updated', stale: 'stale data', sampleData: 'declared sample data',
};
export function t(lang: UiLanguage, key: string, vars: Record<string, string | number> = {}): string {
  let s = (lang === 'en' ? EN : IT)[key] ?? IT[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}
export function dictionaryKeys(): string[] { return Object.keys(IT); }
export function missingTranslations(): string[] { return Object.keys(IT).filter((k) => !EN[k]); }
