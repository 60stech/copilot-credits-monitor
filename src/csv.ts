// Parsing tollerante del report usage GitHub (Get usage report, CSV).
// Colonne cercate per nome, senza assumere un formato rigido.

import { classifyTask, ClassifyOptions, ClassificationSource, UNCLASSIFIED_CATEGORY } from './taskCategories';
import { tokenStats, TokenStats } from './contextOptimization';

export interface UsageRow {
  date: string;
  model: string;
  /** Categoria task finale: Planning, Ricerche, Programmazione, Debug, Progettazione, Altro/Non classificato. */
  task: string;
  credits: number;
  /** Task grezzo originale dal CSV, es. agent/chat/code review. */
  rawTask?: string;
  classificationSource?: ClassificationSource;
  matchedKeyword?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  /** Provenienza riga: stima delta refresh, CSV ufficiale, API Ollama, locale dichiarato. */
  sourceKind?: 'estimated' | 'official' | 'ollama-api' | 'local-declared';
  /** Timestamp rilevazione (stime live), ISO. */
  timestamp?: string;
}

export interface BreakdownSegment {
  task: string;
  credits: number;
  /** Percentuale dentro il modello: i segmenti di un modello sommano 100. */
  percentOfModel: number;
  /** Percentuale sul totale breakdown. */
  percentOfTotal: number;
  /** Righe report aggregate nel segmento (proxy richieste, se una riga = una richiesta). */
  requests: number;
}

export interface ModelBreakdown {
  name: string;
  credits: number;
  /** Percentuale sul totale breakdown. */
  percent: number;
  requests: number;
  segments: BreakdownSegment[];
}

export interface Breakdown {
  total: number;
  byModel: { name: string; credits: number; percent: number }[];
  byTask: { name: string; credits: number; percent: number }[];
  /** Matrice modello x categoria task per i rettangoli segmentati. Assente nei breakdown salvati da versioni vecchie. */
  byModelTask?: ModelBreakdown[];
  /** Matrice categoria task x modello: rettangolo per task, segmenti modelli. */
  byTaskModel?: ModelBreakdown[];
  /** Percentuale crediti in Altro/Non classificato. */
  unclassifiedPercent?: number;
  /** Crediti per fonte di classificazione: manual/csv/heuristic/unclassified. */
  classificationBySource?: { source: ClassificationSource; credits: number; percent: number }[];
  rows: number;
  source: string;
  /** Crediti stimati da delta refresh vs ufficiali CSV/API, dichiarati separati. */
  estimatedCredits?: number;
  officialCredits?: number;
  sourceBreakdown?: { source: string; credits: number; percent: number; rows: number }[];
  /** Ultimo aggiornamento righe (timestamp stime/import), ISO. */
  updatedAt?: string | null;
  /** Statistiche contesto/cache solo se CSV contiene token reali. */
  tokenStats?: TokenStats;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else cur += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const MODEL_KEYS = ['model', 'modello', 'sku', 'product'];
const TASK_KEYS = ['task', 'feature', 'operation', 'type', 'tipo', 'surface'];
const CREDIT_KEYS = ['credits', 'ai credits', 'crediti', 'quantity', 'units', 'amount', 'usage'];
const DATE_KEYS = ['date', 'data', 'day', 'timestamp'];
const CATEGORY_KEYS = ['task category', 'category', 'categoria', 'tag', 'manual tag'];
const TITLE_KEYS = ['session title', 'title', 'titolo', 'session', 'sessione'];
const COMMAND_KEYS = ['command', 'comando', 'slash command'];
const INPUT_TOKEN_KEYS = ['input tokens', 'input_tokens', 'prompt tokens', 'token input', 'input'];
const OUTPUT_TOKEN_KEYS = ['output tokens', 'output_tokens', 'completion tokens', 'token output', 'output'];
const CACHE_TOKEN_KEYS = ['cache tokens', 'cache_tokens', 'cached tokens', 'cache read', 'token cache', 'cache'];

function findColumn(headers: string[], keys: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const k of keys) {
    const idx = lower.findIndex((h) => h === k || h.includes(k));
    if (idx >= 0) return idx;
  }
  return -1;
}

export function parseUsageCsv(text: string, classifyOptions: ClassifyOptions = {}): { rows: UsageRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { rows: [], warnings: ['CSV vuoto o senza righe dati.'] };
  const headers = splitCsvLine(lines[0]);
  const iModel = findColumn(headers, MODEL_KEYS);
  const iTask = findColumn(headers, TASK_KEYS);
  const iCredits = findColumn(headers, CREDIT_KEYS);
  const iDate = findColumn(headers, DATE_KEYS);
  const iCategory = findColumn(headers, CATEGORY_KEYS);
  const iTitle = findColumn(headers, TITLE_KEYS);
  const iCommand = findColumn(headers, COMMAND_KEYS);
  const iInputTokens = findColumn(headers, INPUT_TOKEN_KEYS);
  const iOutputTokens = findColumn(headers, OUTPUT_TOKEN_KEYS);
  const iCacheTokens = findColumn(headers, CACHE_TOKEN_KEYS);
  const num = (idx: number, cells: string[]) => { const v = idx >= 0 ? parseFloat(String(cells[idx] ?? '').replace(/[^0-9.,-]/g, '').replace(',', '.')) : NaN; return Number.isFinite(v) ? v : undefined; };
  if (iCredits < 0) warnings.push('Colonna crediti non trovata: controlla le intestazioni del CSV.');
  if (iModel < 0) warnings.push('Colonna modello non trovata: breakdown per modello non disponibile.');
  if (iTask < 0) warnings.push('Colonna task/feature non trovata: breakdown per task non disponibile.');

  const rows: UsageRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const credits = iCredits >= 0 ? parseFloat(String(cells[iCredits] ?? '').replace(',', '.')) : NaN;
    if (!Number.isFinite(credits)) continue;
    const rawTask = iTask >= 0 && cells[iTask] ? cells[iTask] : '';
    const title = iTitle >= 0 ? cells[iTitle] ?? '' : '';
    const classification = classifyTask({
      rawTask,
      csvCategory: iCategory >= 0 ? cells[iCategory] ?? '' : '',
      title,
      command: iCommand >= 0 ? cells[iCommand] ?? '' : '',
      sessionKey: title,
    }, classifyOptions);
    rows.push({
      sourceKind: 'official',
      date: iDate >= 0 ? cells[iDate] ?? '' : '',
      model: iModel >= 0 && cells[iModel] ? cells[iModel] : '(modello non indicato)',
      task: classification.category,
      credits,
      rawTask: rawTask || undefined,
      classificationSource: classification.source,
      matchedKeyword: classification.matchedKeyword,
      inputTokens: num(iInputTokens, cells),
      outputTokens: num(iOutputTokens, cells),
      cacheTokens: num(iCacheTokens, cells),
    });
  }
  if (!rows.length) warnings.push('Nessuna riga con crediti numerici leggibile.');
  return { rows, warnings };
}

export function breakdownFromRows(rows: UsageRow[], source: string): Breakdown {
  const total = rows.reduce((s, r) => s + r.credits, 0);
  const agg = (key: 'model' | 'task') => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(r[key], (map.get(r[key]) ?? 0) + r.credits);
    return [...map.entries()]
      .map(([name, credits]) => ({ name, credits, percent: total > 0 ? (credits / total) * 100 : 0 }))
      .sort((a, b) => b.credits - a.credits);
  };
  const matrix = (outerKey: 'model' | 'task', innerKey: 'model' | 'task'): ModelBreakdown[] => {
    const outerMap = new Map<string, { credits: number; requests: number; inner: Map<string, { credits: number; requests: number }> }>();
    for (const r of rows) {
      let outer = outerMap.get(r[outerKey]);
      if (!outer) { outer = { credits: 0, requests: 0, inner: new Map() }; outerMap.set(r[outerKey], outer); }
      outer.credits += r.credits;
      outer.requests += 1;
      const segment = outer.inner.get(r[innerKey]) ?? { credits: 0, requests: 0 };
      segment.credits += r.credits;
      segment.requests += 1;
      outer.inner.set(r[innerKey], segment);
    }
    return [...outerMap.entries()]
      .map(([name, outer]) => ({
        name,
        credits: outer.credits,
        percent: total > 0 ? (outer.credits / total) * 100 : 0,
        requests: outer.requests,
        segments: [...outer.inner.entries()]
          .map(([task, segment]) => ({
            task,
            credits: segment.credits,
            percentOfModel: outer.credits > 0 ? (segment.credits / outer.credits) * 100 : 0,
            percentOfTotal: total > 0 ? (segment.credits / total) * 100 : 0,
            requests: segment.requests,
          }))
          .sort((a, b) => b.credits - a.credits),
      }))
      .sort((a, b) => b.credits - a.credits);
  };
  const byModelTask = matrix('model', 'task');
  const byTaskModel = matrix('task', 'model');
  const sourceMap = new Map<ClassificationSource, number>();
  for (const r of rows) {
    const source = r.classificationSource ?? 'unclassified';
    sourceMap.set(source, (sourceMap.get(source) ?? 0) + r.credits);
  }
  const classificationBySource = [...sourceMap.entries()]
    .map(([source, credits]) => ({ source, credits, percent: total > 0 ? (credits / total) * 100 : 0 }))
    .sort((a, b) => b.credits - a.credits);
  const unclassifiedCredits = rows.filter((r) => r.task === UNCLASSIFIED_CATEGORY).reduce((sum, r) => sum + r.credits, 0);
  const sourceKindMap = new Map<string, { credits: number; rows: number }>();
  for (const r of rows) {
    const kind = r.sourceKind ?? 'official';
    const cur = sourceKindMap.get(kind) ?? { credits: 0, rows: 0 };
    cur.credits += r.credits; cur.rows += 1;
    sourceKindMap.set(kind, cur);
  }
  const sourceLabels: Record<string, string> = {
    estimated: 'stimato (delta refresh)',
    official: 'ufficiale (CSV GitHub)',
    'ollama-api': 'ufficiale (API Ollama)',
    'local-declared': 'locale dichiarato',
  };
  const sourceBreakdown = [...sourceKindMap.entries()]
    .map(([kind, v]) => ({ source: sourceLabels[kind] ?? kind, credits: v.credits, percent: total > 0 ? (v.credits / total) * 100 : 0, rows: v.rows }))
    .sort((a, b) => b.credits - a.credits);
  const timestamps = rows.map((r) => r.timestamp).filter(Boolean).sort() as string[];
  return {
    estimatedCredits: sourceKindMap.get('estimated')?.credits ?? 0,
    officialCredits: (sourceKindMap.get('official')?.credits ?? 0) + (sourceKindMap.get('ollama-api')?.credits ?? 0),
    sourceBreakdown,
    updatedAt: timestamps.length ? timestamps[timestamps.length - 1] : null,
    total,
    byModel: agg('model'),
    byTask: agg('task'),
    byModelTask,
    byTaskModel,
    unclassifiedPercent: total > 0 ? (unclassifiedCredits / total) * 100 : 0,
    classificationBySource,
    rows: rows.length,
    source,
    tokenStats: tokenStats(rows),
  };
}
