// Database SQLite locale nella globalStorageUri dell'estensione.
// Scelta: sql.js (SQLite compilato WASM) con persistenza su file.
// Perche': nessuna build nativa fragile sul PC utente (better-sqlite3 richiede
// binari per piattaforma/Electron), node:sqlite non e' garantito nel runtime
// Electron di VS Code target. Contro: salvataggio esplicito del file a ogni
// scrittura, accettabile per volumi piccoli (snapshot periodici).
// Nessun token, prompt o contenuto codice nel DB. Account solo come hash.

import initSqlJs, { Database } from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  RouterOutcomeInput, StoredRouterOutcome, validateRouterOutcome,
} from './routerOutcomes';

export const SCHEMA_VERSION = 11;

const MIGRATIONS: string[] = [`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL, account_hash TEXT, plan TEXT, quota_type TEXT NOT NULL,
  used REAL, remaining REAL, entitlement REAL, percent_used REAL,
  reset_date TEXT, source TEXT
);
CREATE INDEX IF NOT EXISTS idx_snapshots_ts_type ON snapshots(timestamp, quota_type);
CREATE TABLE IF NOT EXISTS daily_usage (
  date TEXT NOT NULL, quota_type TEXT NOT NULL,
  used_delta REAL NOT NULL DEFAULT 0, completions_delta REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (date, quota_type)
);
CREATE TABLE IF NOT EXISTS monthly_usage (
  month TEXT NOT NULL, quota_type TEXT NOT NULL,
  used_total REAL NOT NULL DEFAULT 0, completions_total REAL NOT NULL DEFAULT 0,
  workdays INTEGER, budget_total REAL, over_budget_days INTEGER,
  PRIMARY KEY (month, quota_type)
);
CREATE TABLE IF NOT EXISTS breakdown (
  date TEXT, month TEXT, model TEXT, task TEXT, credits REAL,
  requests INTEGER, tokens_in INTEGER, tokens_out INTEGER, tokens_cache INTEGER,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_breakdown_month ON breakdown(month);
CREATE TABLE IF NOT EXISTS monthly_breakdown (
  month TEXT NOT NULL, model TEXT, task TEXT, credits REAL,
  requests INTEGER, tokens INTEGER, source TEXT
);
CREATE TABLE IF NOT EXISTS manual_attributions(date TEXT PRIMARY KEY, credits REAL NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS imports (
  file_hash TEXT PRIMARY KEY, imported_at TEXT NOT NULL, rows INTEGER
);
CREATE TABLE IF NOT EXISTS plans_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT, etag TEXT, fetched_at TEXT
);
`,
// v2: categorie task trasparenti. task resta per compatibilita', task_category
// e' la categoria finale, classification_source dice perche'.
`
ALTER TABLE breakdown ADD COLUMN task_category TEXT;
ALTER TABLE breakdown ADD COLUMN classification_source TEXT;
ALTER TABLE monthly_breakdown ADD COLUMN task_category TEXT;
ALTER TABLE monthly_breakdown ADD COLUMN classification_source TEXT;
CREATE TABLE IF NOT EXISTS category_corrections (
  key_hash TEXT PRIMARY KEY, category TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_breakdown_category ON breakdown(task_category);
CREATE INDEX IF NOT EXISTS idx_monthly_breakdown_category ON monthly_breakdown(task_category);
`,
`
CREATE TABLE IF NOT EXISTS guardrail_unlocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL, unlocked_at TEXT NOT NULL,
  threshold_percent REAL NOT NULL, today_percent REAL
);
CREATE TABLE IF NOT EXISTS router_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  applied_at TEXT NOT NULL, preset TEXT NOT NULL, backup_dir TEXT NOT NULL
);
`, `
CREATE TABLE IF NOT EXISTS day_marks (
  date TEXT PRIMARY KEY, day_type TEXT NOT NULL, updated_at TEXT NOT NULL
);
`, `
CREATE TABLE IF NOT EXISTS day_mark_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL, before_type TEXT, after_type TEXT, changed_at TEXT NOT NULL
);
`, `
-- v6: ore permesso. NULL su permesso esistente = vecchia marcatura senza ore, giornata intera dichiarata.
ALTER TABLE day_marks ADD COLUMN permesso_hours REAL;
ALTER TABLE day_mark_history ADD COLUMN before_hours REAL;
ALTER TABLE day_mark_history ADD COLUMN after_hours REAL;
`, `
CREATE TABLE IF NOT EXISTS day_schedules (
  date TEXT PRIMARY KEY, start TEXT NOT NULL, end TEXT NOT NULL,
  lunch_start TEXT, lunch_end TEXT, updated_at TEXT NOT NULL
);
ALTER TABLE day_mark_history ADD COLUMN before_schedule TEXT;
ALTER TABLE day_mark_history ADD COLUMN after_schedule TEXT;
`, `
-- v8: log azioni router (applica/ripristino predefinito/rollback) con versione template.
ALTER TABLE router_applications ADD COLUMN action TEXT NOT NULL DEFAULT 'apply';
ALTER TABLE router_applications ADD COLUMN template_version INTEGER;
`, `
-- v9: provider separato Copilot/Ollama/locale. Dati esistenti = copilot.
ALTER TABLE snapshots ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE daily_usage ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE monthly_usage ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE breakdown ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE monthly_breakdown ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE guardrail_unlocks ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
ALTER TABLE router_applications ADD COLUMN provider TEXT NOT NULL DEFAULT 'copilot';
CREATE INDEX IF NOT EXISTS idx_snapshots_provider ON snapshots(provider,timestamp);
CREATE INDEX IF NOT EXISTS idx_daily_provider ON daily_usage(provider,date);
CREATE INDEX IF NOT EXISTS idx_breakdown_provider ON breakdown(provider,month);
`, `
-- v10: attribuzione stimata live da delta refresh: timestamp e chiave dedupe.
ALTER TABLE breakdown ADD COLUMN timestamp TEXT;
ALTER TABLE breakdown ADD COLUMN attribution_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_breakdown_attribution_key ON breakdown(attribution_key) WHERE attribution_key IS NOT NULL;
ALTER TABLE monthly_breakdown ADD COLUMN timestamp TEXT;
`, `
-- v11: esiti task Router 60s Tech (0.3.0). Una riga = un task dichiarato,
-- attempts/credits includono tentativi falliti ed escalation. Solo metadati:
-- mai prompt, codice, titoli sessione o segreti. Tabella nuova, DB esistenti
-- intatti: la migrazione aggiunge senza toccare le tabelle precedenti.
CREATE TABLE IF NOT EXISTS router_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'unknown',
  plan TEXT NOT NULL DEFAULT 'unknown',
  category TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'unknown',
  model TEXT NOT NULL DEFAULT 'unknown',
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  escalation_count INTEGER NOT NULL DEFAULT 0 CHECK (escalation_count >= 0 AND escalation_count < attempts),
  regression INTEGER CHECK (regression IN (0, 1)),
  credits REAL CHECK (credits IS NULL OR credits >= 0),
  duration_ms REAL CHECK (duration_ms IS NULL OR duration_ms >= 0),
  source TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_router_outcomes_cell ON router_outcomes(category, provider, plan, tier, model);
CREATE INDEX IF NOT EXISTS idx_router_outcomes_ts ON router_outcomes(timestamp);
`];

export class CreditsDb {
  private constructor(private db: Database, private filePath: string) {}

  static async open(filePath: string): Promise<CreditsDb> {
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.join(path.dirname(require.resolve('sql.js')), file),
    });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    const db = existing ? new SQL.Database(existing) : new SQL.Database();
    const instance = new CreditsDb(db, filePath);
    instance.migrate();
    instance.save();
    return instance;
  }

  private migrate(): void {
    const rows = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'");
    let version = 0;
    if (rows.length) {
      const v = this.db.exec("SELECT value FROM meta WHERE key='schema_version'");
      if (v.length && v[0].values.length) version = Number(v[0].values[0][0] ?? 0);
    }
    for (let i = version; i < MIGRATIONS.length; i++) this.db.run(MIGRATIONS[i]);
    this.db.run("INSERT OR REPLACE INTO meta(key,value) VALUES('schema_version',?)", [String(SCHEMA_VERSION)]);
  }

  save(): void {
    fs.writeFileSync(this.filePath, Buffer.from(this.db.export()));
  }

  insertSnapshot(s: { timestamp: string; accountHash?: string; plan?: string; quotaType: string; used: number; remaining: number; entitlement: number; resetDate?: string; source: string; provider?: string }): void {
    const percent = s.entitlement > 0 ? (s.used / s.entitlement) * 100 : null;
    this.db.run(
      'INSERT INTO snapshots(timestamp,account_hash,plan,quota_type,used,remaining,entitlement,percent_used,reset_date,source,provider) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [s.timestamp, s.accountHash ?? null, s.plan ?? null, s.quotaType, s.used, s.remaining, s.entitlement, percent, s.resetDate ?? null, s.source, s.provider ?? 'copilot']
    );
    this.save();
  }

  upsertDaily(date: string, quotaType: string, usedDelta: number, completionsDelta = 0, provider = 'copilot'): void {
    this.db.run(
      `INSERT INTO daily_usage(date,quota_type,used_delta,completions_delta,provider) VALUES(?,?,?,?,?)
       ON CONFLICT(date,quota_type) DO UPDATE SET used_delta=MAX(daily_usage.used_delta, excluded.used_delta), completions_delta=MAX(daily_usage.completions_delta, excluded.completions_delta)`,
      [date, quotaType, usedDelta, completionsDelta, provider]
    );
    this.save();
  }

  /**
   * Import CSV ufficiale con dedup su hash file. Riconciliazione: le stime
   * delta-refresh delle date/mesi coperti dal CSV vengono sostituite dai
   * dati ufficiali, mai sommate (niente doppio conteggio totale/giorni).
   * Mesi passati -> aggregato mensile, mese corrente -> giornaliero.
   */
  importBreakdown(rows: { date: string; model: string; task: string; credits: number; classificationSource?: string }[], fileContent: string, now = new Date(), provider = 'copilot'): { imported: boolean; rows: number } {
    const hash = crypto.createHash('sha256').update(fileContent).digest('hex');
    const seen = this.db.exec('SELECT file_hash FROM imports WHERE file_hash=?', [hash]);
    if (seen.length && seen[0].values.length) return { imported: false, rows: 0 };
    const currentMonth = now.toISOString().slice(0, 7);
    const quotaType = provider === 'copilot' ? 'premium' : `${provider}-credits`;
    const csvDates = new Set<string>();
    const csvMonths = new Set<string>();
    const perDate = new Map<string, number>();
    const perMonth = new Map<string, number>();
    for (const r of rows) {
      const m = r.date.match(/(\d{4}-\d{2}-\d{2})/);
      const month = m ? m[1].slice(0, 7) : currentMonth;
      csvMonths.add(month);
      perMonth.set(month, (perMonth.get(month) ?? 0) + r.credits);
      if (m) { csvDates.add(m[1]); perDate.set(m[1], (perDate.get(m[1]) ?? 0) + r.credits); }
    }
    // Sostituisci stime coperte: giornaliere per data, mensili per mese passato.
    for (const date of csvDates) {
      this.db.run("DELETE FROM breakdown WHERE provider=? AND source='stima-delta-refresh' AND date=?", [provider, date]);
    }
    for (const month of csvMonths) {
      if (month < currentMonth) {
        const est = this.query<{ total: number | null }>(
          "SELECT SUM(credits) AS total FROM monthly_breakdown WHERE provider=? AND month=? AND source='stima-delta-refresh'", [provider, month]);
        const estimatedTotal = est[0]?.total ?? 0;
        this.db.run("DELETE FROM monthly_breakdown WHERE provider=? AND month=? AND source='stima-delta-refresh'", [provider, month]);
        if (estimatedTotal > 0) {
          this.db.run('UPDATE monthly_usage SET used_total=MAX(0, used_total-?) WHERE month=? AND quota_type=? AND provider=?',
            [estimatedTotal, month, quotaType, provider]);
        }
      }
    }
    for (const r of rows) {
      const m = r.date.match(/(\d{4}-\d{2}-\d{2})/);
      const month = m ? m[1].slice(0, 7) : currentMonth;
      if (month < currentMonth) {
        this.db.run('INSERT INTO monthly_breakdown(month,model,task,credits,requests,tokens,source,task_category,classification_source,provider,timestamp) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          [month, r.model, r.task, r.credits, null, null, 'csv-import', r.task, r.classificationSource ?? 'unclassified', provider, now.toISOString()]);
      } else {
        this.db.run('INSERT INTO breakdown(date,month,model,task,credits,source,task_category,classification_source,provider,timestamp) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [m ? m[1] : null, month, r.model, r.task, r.credits, 'csv-import', r.task, r.classificationSource ?? 'unclassified', provider, now.toISOString()]);
      }
    }
    // Totali giorno/mese ufficiali: MAX col delta snapshot noto, mai somma doppia.
    for (const [date, total] of perDate) {
      if (date.slice(0, 7) >= currentMonth) this.upsertDailyMaxQuiet(date, quotaType, total, provider);
    }
    for (const [month, total] of perMonth) {
      if (month < currentMonth) {
        this.db.run(
          `INSERT INTO monthly_usage(month,quota_type,used_total,provider) VALUES(?,?,?,?)
           ON CONFLICT(month,quota_type) DO UPDATE SET used_total=MAX(monthly_usage.used_total, excluded.used_total)`,
          [month, quotaType, total, provider]);
      }
    }
    this.db.run('INSERT INTO imports(file_hash,imported_at,rows) VALUES(?,?,?)', [hash, now.toISOString(), rows.length]);
    this.save();
    return { imported: true, rows: rows.length };
  }

  /** Stima live da delta refresh: dedupe su attribution_key, stesso refresh mai due volte. */
  insertEstimatedBreakdown(r: { date: string; month: string; timestamp: string; model: string; task: string; credits: number; classificationSource?: string; attributionKey: string }, provider = 'copilot'): boolean {
    const before = this.query<{ n: number }>('SELECT COUNT(*) AS n FROM breakdown WHERE attribution_key=?', [r.attributionKey]);
    if ((before[0]?.n ?? 0) > 0) return false;
    this.db.run(
      `INSERT OR IGNORE INTO breakdown(date,month,model,task,credits,source,task_category,classification_source,provider,timestamp,attribution_key)
       VALUES(?,?,?,?,?,'stima-delta-refresh',?,?,?,?,?)`,
      [r.date, r.month, r.model, r.task, r.credits, r.task, r.classificationSource ?? 'unclassified', provider, r.timestamp, r.attributionKey]);
    this.save();
    return true;
  }


  /**
   * Sync ufficiale API GitHub: sostituisce righe API precedenti del mese e
   * stime/CSV delle date coperte, senza duplicare totale. Daily = MAX.
   */
  replaceOfficialApiBreakdown(month: string, rows: { date: string; model: string; task: string; credits: number; inputTokens?: number; outputTokens?: number; cacheTokens?: number; classificationSource?: string }[], now = new Date(), provider = 'copilot'): void {
    const dates = [...new Set(rows.map((r) => r.date))];
    this.db.run("DELETE FROM breakdown WHERE provider=? AND month=? AND source='github-api-ufficiale'", [provider, month]);
    for (const date of dates) {
      this.db.run("DELETE FROM breakdown WHERE provider=? AND date=? AND source IN ('stima-delta-refresh','csv-import')", [provider, date]);
    }
    const perDate = new Map<string, number>();
    for (const r of rows) {
      perDate.set(r.date, (perDate.get(r.date) ?? 0) + r.credits);
      this.db.run(
        `INSERT INTO breakdown(date,month,model,task,credits,tokens_in,tokens_out,tokens_cache,source,task_category,classification_source,provider,timestamp)
         VALUES(?,?,?,?,?,?,?,?, 'github-api-ufficiale',?,?,?,?)`,
        [r.date, month, r.model, r.task, r.credits, r.inputTokens ?? null, r.outputTokens ?? null, r.cacheTokens ?? null,
         r.task, r.classificationSource ?? 'unclassified', provider, now.toISOString()]);
    }
    const quotaType = provider === 'copilot' ? 'premium' : `${provider}-credits`;
    for (const [date, total] of perDate) this.upsertDailyMaxQuiet(date, quotaType, total, provider);
    this.save();
  }


  saveManualAttribution(date: string, credits: number | null): void {
    if (credits === null || credits <= 0) this.db.run('DELETE FROM manual_attributions WHERE date=?', [date]);
    else this.db.run('INSERT INTO manual_attributions(date,credits,created_at) VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET credits=excluded.credits, created_at=excluded.created_at', [date, credits, new Date().toISOString()]);
    this.save();
  }
  manualAttribution(date: string): number {
    const rows = this.query('SELECT credits FROM manual_attributions WHERE date=?', [date]);
    return Number(rows[0]?.credits ?? 0);
  }

  /** Righe breakdown mese (stime + ufficiali) per dashboard live. */
  breakdownRows(provider = 'copilot', month?: string): { date: string; model: string; task: string; credits: number; source: string; timestamp: string | null; classificationSource: string | null }[] {
    const rows = month
      ? this.query<any>('SELECT date,model,task,credits,source,timestamp,classification_source FROM breakdown WHERE provider=? AND month=? ORDER BY timestamp,date', [provider, month])
      : this.query<any>('SELECT date,model,task,credits,source,timestamp,classification_source FROM breakdown WHERE provider=? ORDER BY timestamp,date', [provider]);
    return rows.map((r) => ({ date: r.date, model: r.model, task: r.task, credits: r.credits, source: r.source, timestamp: r.timestamp ?? null, classificationSource: r.classification_source ?? null }));
  }

  private upsertDailyMaxQuiet(date: string, quotaType: string, total: number, provider = 'copilot'): void {
    this.db.run(
      `INSERT INTO daily_usage(date,quota_type,used_delta,provider) VALUES(?,?,?,?)
       ON CONFLICT(date,quota_type) DO UPDATE SET used_delta=MAX(daily_usage.used_delta, excluded.used_delta)`,
      [date, quotaType, total, provider]);
  }

  /**
   * Compattazione: daily_usage solo mese corrente (+ N mesi dettaglio configurati,
   * default 0 oltre corrente). Mesi passati aggregati in monthly_usage e
   * monthly_breakdown, poi dettaglio eliminato. Idempotente.
   * Snapshot grezzi: conservati rawSnapshotDays giorni (default 7).
   */
  compact(now = new Date(), keepDailyMonths = 0, rawSnapshotDays = 7, dailyBudget = 0): { monthsCompacted: string[] } {
    const currentMonth = now.toISOString().slice(0, 7);
    // Mese soglia dettaglio: corrente meno keepDailyMonths
    const thresholdDate = new Date(now.getFullYear(), now.getMonth() - keepDailyMonths, 1);
    const thresholdMonth = thresholdDate.toISOString().slice(0, 7);
    const months = this.query<{ month: string }>(
      "SELECT DISTINCT substr(date,1,7) AS month FROM daily_usage WHERE substr(date,1,7) < ? ORDER BY month", [thresholdMonth]);
    const compacted: string[] = [];
    for (const { month } of months) {
      if (month >= currentMonth && keepDailyMonths === 0) continue;
      const agg = this.query<{ quota_type: string; provider: string; total: number; comp: number; days: number; over: number }>(
        `SELECT quota_type, provider, SUM(used_delta) AS total, SUM(completions_delta) AS comp, COUNT(*) AS days,
                SUM(CASE WHEN ? > 0 AND used_delta > ? THEN 1 ELSE 0 END) AS over
         FROM daily_usage WHERE substr(date,1,7)=? GROUP BY quota_type, provider`, [dailyBudget, dailyBudget, month]);
      for (const a of agg) {
        this.db.run(
          `INSERT INTO monthly_usage(month,quota_type,used_total,completions_total,workdays,budget_total,over_budget_days,provider)
           VALUES(?,?,?,?,?,?,?,?)
           ON CONFLICT(month,quota_type) DO UPDATE SET used_total=excluded.used_total,
             completions_total=excluded.completions_total, over_budget_days=excluded.over_budget_days`,
          [month, a.quota_type, a.total, a.comp, a.days, dailyBudget > 0 ? dailyBudget * a.days : null, a.over, a.provider ?? 'copilot']);
      }
      // breakdown giornaliero del mese -> monthly_breakdown aggregato, poi elimina
      const bd = this.query<{ model: string; task: string; task_category: string | null; classification_source: string | null; credits: number; source: string; provider: string }>(
        'SELECT model, task, task_category, classification_source, SUM(credits) AS credits, source, provider FROM breakdown WHERE month=? GROUP BY model, task, task_category, classification_source, source, provider', [month]);
      if (bd.length) {
        // Preserva la fonte (stima vs CSV): serve alla riconciliazione CSV.
        this.db.run('DELETE FROM monthly_breakdown WHERE month=? AND source=?', [month, 'compacted']);
        for (const b of bd) {
          this.db.run('DELETE FROM monthly_breakdown WHERE month=? AND model=? AND task=? AND source=? AND provider=?',
            [month, b.model, b.task, b.source, b.provider ?? 'copilot']);
          this.db.run('INSERT INTO monthly_breakdown(month,model,task,credits,source,task_category,classification_source,provider) VALUES(?,?,?,?,?,?,?,?)',
            [month, b.model, b.task, b.credits, b.source, b.task_category ?? b.task, b.classification_source ?? 'unclassified', b.provider ?? 'copilot']);
        }
        this.db.run('DELETE FROM breakdown WHERE month=?', [month]);
      }
      this.db.run("DELETE FROM daily_usage WHERE substr(date,1,7)=?", [month]);
      compacted.push(month);
    }
    const cutoff = new Date(now.getTime() - rawSnapshotDays * 86400000).toISOString();
    this.db.run('DELETE FROM snapshots WHERE timestamp < ?', [cutoff]);
    this.save();
    return { monthsCompacted: compacted };
  }

  query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as never[]);
    const out: T[] = [];
    while (stmt.step()) out.push(stmt.getAsObject() as T);
    stmt.free();
    return out;
  }

  dailyUsage(provider = 'copilot'): { day: string; credits: number }[] {
    return this.query<{ date: string; used_delta: number }>(
      "SELECT date, used_delta FROM daily_usage WHERE provider=? ORDER BY date", [provider])
      .map((r) => ({ day: r.date, credits: r.used_delta }));
  }

  dailyUsageDetailed(provider='copilot'):{day:string;credits:number;completions:number|null;budget:number|null}[]{return this.query<any>("SELECT date,used_delta,completions_delta,NULL AS budget_day FROM daily_usage WHERE provider=? ORDER BY date",[provider]).map(r=>({day:r.date,credits:r.used_delta,completions:r.completions_delta,budget:r.budget_day}))}
  dailyBreakdown(provider='copilot'):{day:string;model:string;task:string;credits:number;source:string}[]{return this.query<any>("SELECT date,model,task,credits,source FROM breakdown WHERE provider=? ORDER BY date,credits DESC",[provider]).map(r=>({day:r.date,model:r.model,task:r.task,credits:r.credits,source:r.source}))}
  monthlyUsage(provider = 'copilot'): { month: string; credits: number; days: number }[] {
    const monthly = this.query<{ month: string; used_total: number; workdays: number | null }>(
      "SELECT month, used_total, workdays FROM monthly_usage WHERE provider=? ORDER BY month", [provider])
      .map((r) => ({ month: r.month, credits: r.used_total, days: r.workdays ?? 0 }));
    const current = this.query<{ month: string; total: number; days: number }>(
      "SELECT substr(date,1,7) AS month, SUM(used_delta) AS total, COUNT(*) AS days FROM daily_usage WHERE provider=? GROUP BY month ORDER BY month", [provider])
      .map((r) => ({ month: r.month, credits: r.total, days: r.days }));
    const map = new Map<string, { month: string; credits: number; days: number }>();
    for (const m of [...monthly, ...current]) map.set(m.month, m);
    return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
  }

  /** Correzione manuale categoria: salvata solo come hash della chiave, mai titolo/prompt. */
  saveCategoryCorrection(key: string, category: string): void {
    const keyHash = crypto.createHash('sha256').update(key.trim().toLowerCase()).digest('hex');
    this.db.run('INSERT OR REPLACE INTO category_corrections(key_hash,category,updated_at) VALUES(?,?,?)',
      [keyHash, category, new Date().toISOString()]);
    this.save();
  }

  saveDayMark(date: string, dayType: string, permessoHours: number | null = null): void {
    if (dayType === 'lavorativo') this.db.run('DELETE FROM day_marks WHERE date=?', [date]);
    else this.db.run('INSERT OR REPLACE INTO day_marks(date,day_type,updated_at,permesso_hours) VALUES(?,?,?,?)', [date, dayType, new Date().toISOString(), dayType === 'permesso' ? permessoHours : null]);
    this.save();
  }
  listDayMarks(): Record<string, string> {
    const rows = this.query<{ date: string; day_type: string }>('SELECT date, day_type FROM day_marks ORDER BY date');
    return Object.fromEntries(rows.map((r) => [r.date, r.day_type]));
  }
  listPermessoHours(): Record<string, number> {
    const rows = this.query<{ date: string; permesso_hours: number }>("SELECT date, permesso_hours FROM day_marks WHERE day_type='permesso' AND permesso_hours IS NOT NULL ORDER BY date");
    return Object.fromEntries(rows.map((r) => [r.date, r.permesso_hours]));
  }
  logDayMarkChange(date: string, before: string | null, after: string | null, beforeHours: number | null = null, afterHours: number | null = null, beforeSchedule: unknown = null, afterSchedule: unknown = null): void {
    this.db.run('INSERT INTO day_mark_history(date,before_type,after_type,changed_at,before_hours,after_hours,before_schedule,after_schedule) VALUES(?,?,?,?,?,?,?,?)',
      [date, before, after, new Date().toISOString(), beforeHours, afterHours, beforeSchedule ? JSON.stringify(beforeSchedule) : null, afterSchedule ? JSON.stringify(afterSchedule) : null]);
    this.save();
  }
  listDayMarkHistory(limit = 50): { date: string; before: string | null; after: string | null; beforeHours: number | null; afterHours: number | null; at: string }[] {
    return this.query<{ date: string; before_type: string | null; after_type: string | null; before_hours: number | null; after_hours: number | null; changed_at: string }>(
      'SELECT date, before_type, after_type, before_hours, after_hours, changed_at FROM day_mark_history ORDER BY id DESC LIMIT ?', [limit])
      .map((r) => ({ date: r.date, before: r.before_type, after: r.after_type, beforeHours: r.before_hours, afterHours: r.after_hours, at: r.changed_at }));
  }
  clearDayMarksMonth(prefix: string): void {
    this.db.run('DELETE FROM day_marks WHERE date LIKE ?', [`${prefix}%`]);
    this.db.run('DELETE FROM day_schedules WHERE date LIKE ?', [`${prefix}%`]);
    this.save();
  }

  saveDaySchedule(date: string, schedule: { start: string; end: string; lunchStart?: string; lunchEnd?: string } | null): void {
    if (!schedule) this.db.run('DELETE FROM day_schedules WHERE date=?', [date]);
    else this.db.run('INSERT OR REPLACE INTO day_schedules(date,start,end,lunch_start,lunch_end,updated_at) VALUES(?,?,?,?,?,?)', [date, schedule.start, schedule.end, schedule.lunchStart ?? null, schedule.lunchEnd ?? null, new Date().toISOString()]);
    this.save();
  }
  listDaySchedules(): Record<string, { start: string; end: string; lunchStart?: string; lunchEnd?: string }> {
    const rows = this.query<{ date: string; start: string; end: string; lunch_start: string | null; lunch_end: string | null }>('SELECT * FROM day_schedules ORDER BY date');
    return Object.fromEntries(rows.map((r) => [r.date, { start: r.start, end: r.end, lunchStart: r.lunch_start ?? undefined, lunchEnd: r.lunch_end ?? undefined }]));
  }
  logGuardrailUnlock(date: string, thresholdPercent: number, todayPercent: number | null, provider = 'copilot'): void {
    this.db.run('INSERT INTO guardrail_unlocks(date,unlocked_at,threshold_percent,today_percent,provider) VALUES(?,?,?,?,?)',
      [date, new Date().toISOString(), thresholdPercent, todayPercent, provider]);
    this.save();
  }

  guardrailUnlocks(): { date: string; threshold_percent: number; today_percent: number | null }[] {
    return this.query('SELECT date, threshold_percent, today_percent, provider FROM guardrail_unlocks ORDER BY id');
  }

  logRouterApplication(preset: string, backupDir: string, action: 'apply' | 'restore-default' | 'rollback' = 'apply', templateVersion: number | null = null, provider = 'copilot'): void {
    this.db.run('INSERT INTO router_applications(applied_at,preset,backup_dir,action,template_version,provider) VALUES(?,?,?,?,?,?)',
      [new Date().toISOString(), preset, backupDir, action, templateVersion, provider]);
    this.save();
  }

  routerApplications(): { applied_at: string; preset: string; backup_dir: string; action: string; template_version: number | null }[] {
    return this.query('SELECT applied_at, preset, backup_dir, action, template_version, provider FROM router_applications ORDER BY id');
  }

  replaceProviderBreakdown(provider: string, rows: { date: string; model: string; task: string; credits: number; requests?: number; tokensIn?: number; tokensOut?: number; tokensCache?: number; classificationSource?: string }[], source: string): void {
    this.db.run('DELETE FROM breakdown WHERE provider=? AND source=?', [provider, source]);
    for (const r of rows) {
      const month = r.date.slice(0, 7);
      this.db.run('INSERT INTO breakdown(date,month,model,task,credits,requests,tokens_in,tokens_out,tokens_cache,source,task_category,classification_source,provider) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [r.date, month, r.model, r.task, r.credits, r.requests ?? null, r.tokensIn ?? null, r.tokensOut ?? null, r.tokensCache ?? null, source, r.task, r.classificationSource ?? 'unclassified', provider]);
    }
    this.save();
  }

  categorySummary(): { category: string; credits: number; classification_source: string }[] {
    return this.query(
      `SELECT COALESCE(task_category, task, 'Altro/Non classificato') AS category,
              COALESCE(classification_source, 'unclassified') AS classification_source,
              SUM(credits) AS credits
       FROM monthly_breakdown GROUP BY category, classification_source ORDER BY credits DESC`);
  }


  /**
   * Registra un esito task router (successo dichiarato, mai inferito).
   * Valida/normalizza con routerOutcomes: campi extra (prompt/codice/segreti)
   * vengono scartati, provider/piano/tier/source sono whitelist.
   * Lancia Error con i motivi se l'esito non e' valido: niente righe mezze.
   */
  recordRouterOutcome(input: RouterOutcomeInput): StoredRouterOutcome {
    const { ok, outcome, errors } = validateRouterOutcome(input);
    if (!ok || !outcome) throw new Error(`Esito router non valido: ${errors.join(' ')}`);
    this.db.run(
      `INSERT INTO router_outcomes(timestamp,provider,plan,category,tier,model,attempts,success,escalation_count,regression,credits,duration_ms,source)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [outcome.timestamp, outcome.provider, outcome.plan, outcome.category, outcome.tier, outcome.model,
       outcome.attempts, outcome.success ? 1 : 0, outcome.escalationCount,
       outcome.regression === null ? null : outcome.regression ? 1 : 0,
       outcome.credits, outcome.durationMs, outcome.source]);
    const idRows = this.query<{ id: number }>('SELECT last_insert_rowid() AS id');
    this.save();
    return { ...outcome, id: Number(idRows[0]?.id ?? 0) };
  }

  /** Esiti router per dashboard/aggregazioni, dal piu' vecchio al piu' recente. */
  routerOutcomeRows(filter: {
    provider?: string; plan?: string; category?: string; tier?: string;
    model?: string; source?: string; since?: string; until?: string; limit?: number;
  } = {}): StoredRouterOutcome[] {
    const where: string[] = [];
    const params: unknown[] = [];
    const eq = (column: string, value?: string): void => {
      if (value) { where.push(`${column}=?`); params.push(value); }
    };
    eq('provider', filter.provider); eq('plan', filter.plan);
    eq('category', filter.category); eq('tier', filter.tier);
    eq('model', filter.model); eq('source', filter.source);
    if (filter.since) { where.push('timestamp>=?'); params.push(filter.since); }
    if (filter.until) { where.push('timestamp<=?'); params.push(filter.until); }
    const limit = Math.min(50000, Math.max(1, Math.floor(filter.limit ?? 10000)));
    const rows = this.query<any>(
      `SELECT id,timestamp,provider,plan,category,tier,model,attempts,success,escalation_count,regression,credits,duration_ms,source
       FROM router_outcomes ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY timestamp, id LIMIT ?`, [...params, limit]);
    return rows.map((r) => ({
      id: r.id, timestamp: r.timestamp, provider: r.provider, plan: r.plan,
      category: r.category, tier: r.tier, model: r.model, attempts: r.attempts,
      success: r.success === 1, escalated: r.escalation_count > 0,
      escalationCount: r.escalation_count,
      regression: r.regression === null ? null : r.regression === 1,
      credits: r.credits ?? null, durationMs: r.duration_ms ?? null, source: r.source,
    }));
  }

  exportJson(): string {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      daily_usage: this.query('SELECT * FROM daily_usage ORDER BY date'),
      monthly_usage: this.query('SELECT * FROM monthly_usage ORDER BY month'),
      monthly_breakdown: this.query('SELECT * FROM monthly_breakdown ORDER BY month'),
      router_outcomes: this.query('SELECT * FROM router_outcomes ORDER BY timestamp, id'),
    }, null, 2);
  }

  clearHistory(): void {
    for (const t of ['snapshots', 'daily_usage', 'monthly_usage', 'breakdown', 'monthly_breakdown', 'imports', 'category_corrections', 'guardrail_unlocks', 'router_applications', 'router_outcomes']) {
      this.db.run(`DELETE FROM ${t}`);
    }
    this.save();
  }

  close(): void { this.save(); this.db.close(); }
}

export function accountHash(accountId: string): string {
  return crypto.createHash('sha256').update(accountId).digest('hex').slice(0, 16);
}

/** Wrapper funzionale per extension/dashboard: registra un esito task router. */
export function recordRouterOutcome(db: CreditsDb, input: RouterOutcomeInput): StoredRouterOutcome {
  return db.recordRouterOutcome(input);
}

/** Wrapper funzionale per extension/dashboard: legge gli esiti task router. */
export function routerOutcomeRows(
  db: CreditsDb,
  filter: Parameters<CreditsDb['routerOutcomeRows']>[0] = {},
): StoredRouterOutcome[] {
  return db.routerOutcomeRows(filter);
}
