import { UiLanguage, t } from './i18n';
// Formattazione status bar minimale con piano e trend.
// Default esteso: «● Copilot Pro 62% · 930/1500 usati · oggi 126% · trend 88%»
// Free AI: «● Copilot Free 4% · 8/200 usati · trend 12%»; completions separato.

export type StatusBarFormat = 'esteso' | 'compatto';

/**
 * Priorita' adiacenti e alte: in VS Code valori maggiori stanno piu' a
 * sinistra nello stesso gruppo. L'item principale AI/combinato viene prima
 * di completions, Ollama separato e selettore, cosi' in overflow non deve
 * sparire prima dell'autocompletamento.
 */
export const STATUS_BAR_PRIORITIES = {
  main: 1000,
  completions: 999,
  ollama: 998,
  selector: 997,
} as const;

/** Identita' stabili: VS Code puo' ricordare visibilita'/posizione per id. */
export const STATUS_BAR_IDS = {
  main: 'copilotCredits.status.main',
  completions: 'copilotCredits.status.completions',
  ollama: 'copilotCredits.status.ollama',
  selector: 'copilotCredits.status.selector',
} as const;

export const STATUS_BAR_NAMES = {
  main: 'Copilot Credits',
  completions: 'Copilot Credits completions',
  ollama: 'Copilot Credits Ollama',
  selector: 'Copilot Credits provider chat',
} as const;

export const STATUS_BAR_PLACEHOLDER = '🟢 🤖 Copilot Credits';
export const STATUS_BAR_FALLBACK = '⚪ 🤖 Copilot Credits n/d';

/**
 * Messaggio errore per tooltip senza credenziali o payload grezzi.
 * Mantiene solo tipo/messaggio breve e redige pattern token/chiavi comuni.
 */
export function safeStatusBarError(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? 'errore sconosciuto');
  return raw
    .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:gho|ghp|github_pat|sk|api[_-]?key|token|secret|password)[A-Za-z0-9_\-]*\s*[:=]\s*[^\s,;]+/gi, '[redacted]')
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180) || 'errore sconosciuto';
}

export interface StatusBarInput {
  circle: string;
  planLabel: string;
  monthPercent: number;
  used?: number | null;
  entitlement?: number | null;
  todayPercent: number | null;
  trendPercent: number;
  locked?: boolean;
  format?: StatusBarFormat;
  /** Data breve esaurimento «21/12» o «esauriti», solo trend > 100%; null = non mostrare. */
  exhaustionShort?: string | null;
  completions?: { percentUsed: number; remaining: number; trendPercent: number; exhaustionShort?: string | null } | null;
  language?: UiLanguage;
}

export function planDisplayName(plan: string): string {
  const map: Record<string, string> = {
    auto: 'Auto', free: 'Free', pro: 'Pro', proPlus: 'Pro+', max: 'Max',
    business: 'Business', enterprise: 'Enterprise',
    legacyPro: 'Pro legacy', legacyProPlus: 'Pro+ legacy',
  };
  return map[plan] ?? plan;
}

export function formatUsageAmount(value: number): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function usageLabel(used: number | null | undefined, entitlement: number | null | undefined, language: UiLanguage = 'it'): string {
  if (used === null || used === undefined || entitlement === null || entitlement === undefined) return '';
  if (!Number.isFinite(used) || !Number.isFinite(entitlement) || used < 0 || entitlement <= 0) return '';
  return ` · ${formatUsageAmount(used)}/${formatUsageAmount(entitlement)} ${language === 'en' ? 'used' : 'usati'}`;
}

function exhaustionLabel(short: string | null | undefined): string {
  if (!short) return '';
  // Icona trend solo quando compare una data gg/mm (trend >100 e prima reset);
  // «esauriti» senza data resta senza icona.
  return /^\d{2}\/\d{2}$/.test(short) ? ` · 📈 ${short}` : ` · ${short}`;
}

export interface CompactStatusSegment {
  circle: string;
  icon: string;
  /** Provider/piano essenziale; vuoto quando gia' dichiarato dal segmento AI. */
  label?: string;
  percentUsed: number | null;
  used?: number | null;
  entitlement?: number | null;
  /** Alternativa gia' formattata senza parola usati, es. `$25.20/$60.00`. */
  usedLabel?: string;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  unlimited?: boolean;
  unavailableLabel?: string;
}

export const COMPACT_STATUS_MAX_CHARS = 48;

export function visibleStatusLength(text: string): number {
  return Array.from(text).length;
}

function compactLabel(label: string | undefined, aggressive = false): string {
  const raw = (label ?? '').trim().replace(/\s+/g, ' ');
  if (!raw) return '';
  const map: Record<string, string> = {
    'Copilot Free': 'Free', 'Copilot Pro': 'Pro', 'Copilot Pro+': 'Pro+',
    'Copilot Max': 'Max', 'Copilot Business': aggressive ? 'Biz' : 'Business',
    'Copilot Enterprise': aggressive ? 'Ent' : 'Enterprise',
    'Copilot Pro legacy': aggressive ? 'ProL' : 'Pro legacy',
    'Copilot Pro+ legacy': aggressive ? 'Pro+L' : 'Pro+ legacy',
    'Ollama locale': 'Ollama', 'Ollama local': 'Ollama',
    'Ollama Pro': aggressive ? 'Ollama' : 'OllamaPro',
    'Ollama Max': aggressive ? 'Ollama' : 'OllamaMax',
    'Ollama Pay as you go': aggressive ? 'Ollama' : 'OllamaPAYG',
    'stesso budget': aggressive ? '' : 'stesso',
  };
  return map[raw] ?? raw.replace(/^Copilot\s+/, '').replace(/\s+/g, '');
}

function compactUsedLabel(label: string | undefined, aggressive = false): string {
  if (!label) return '';
  const clean = label.trim().replace(/\s+/g, '');
  if (!aggressive) return clean;
  // $25.20/$60.00 -> 25/60 solo se serve rispettare il budget caratteri.
  return clean.replace(/\$/g, '').replace(/(\d+)\.\d+/g, '$1');
}

function formatCompactSegment(segment: CompactStatusSegment, opts: { aggressive?: boolean; includeExhaustion?: boolean } = {}): string {
  const label = compactLabel(segment.label, opts.aggressive);
  const head = `${segment.circle}${segment.icon}${label}`;
  if (segment.unlimited) return `${head}∞`;
  if (segment.percentUsed === null || !Number.isFinite(segment.percentUsed)) {
    return `${head}${label ? ' ' : ''}${segment.unavailableLabel ?? 'n/d'}`;
  }
  const usage = segment.usedLabel
    ? ` ${compactUsedLabel(segment.usedLabel, opts.aggressive)}`
    : segment.used !== null && segment.used !== undefined
      && segment.entitlement !== null && segment.entitlement !== undefined
      && Number.isFinite(segment.used) && Number.isFinite(segment.entitlement)
      && segment.used >= 0 && segment.entitlement > 0
      ? ` ${formatUsageAmount(segment.used)}/${formatUsageAmount(segment.entitlement)}`
      : '';
  const trend = segment.trendPercent === null || segment.trendPercent === undefined || !Number.isFinite(segment.trendPercent)
    ? ''
    : `↗${segment.trendPercent.toFixed(0)}`;
  const exhaustion = opts.includeExhaustion === false || !segment.exhaustionShort
    ? ''
    : /^\d{2}\/\d{2}$/.test(segment.exhaustionShort)
      ? `📈${segment.exhaustionShort}`
      : segment.exhaustionShort;
  return `${head}${label ? ' ' : ''}${segment.percentUsed.toFixed(0)}%${usage}${trend}${exhaustion}`;
}

export function formatCompactStatusSegment(segment: CompactStatusSegment): string {
  return formatCompactSegment(segment);
}

/**
 * Un solo StatusBarItem per AI + completions, budget massimo 48 caratteri
 * visibili per ridurre overflow VS Code dopo il refresh. Due cerchi, %,
 * usati/totale e trend restano; dettagli/provider completi nel tooltip.
 * Se necessario si sacrificano prima data 📈, decimali $ e label lunghe.
 */
export function formatCombinedStatusBar(input: {
  ai: CompactStatusSegment;
  completions: CompactStatusSegment;
  locked?: boolean;
}): string {
  const variants = [
    { aggressive: false, includeExhaustion: true, separator: ' · ', lock: input.locked ? '🔒' : '' },
    { aggressive: false, includeExhaustion: false, separator: ' · ', lock: input.locked ? '🔒' : '' },
    { aggressive: true, includeExhaustion: false, separator: ' · ', lock: input.locked ? '🔒' : '' },
    { aggressive: true, includeExhaustion: false, separator: '·', lock: input.locked ? '🔒' : '' },
    { aggressive: true, includeExhaustion: false, separator: '·', lock: '' },
  ];
  for (const v of variants) {
    const text = `${formatCompactSegment(input.ai, v)}${v.separator}${formatCompactSegment(input.completions, v)}${v.lock}`;
    if (visibleStatusLength(text) <= COMPACT_STATUS_MAX_CHARS) return text;
  }
  // Ultimo fallback deterministico: niente label, ma cerchi/%/usati/trend restano.
  const bare = (segment: CompactStatusSegment) => formatCompactSegment({ ...segment, label: '' }, { aggressive: true, includeExhaustion: false });
  return `${bare(input.ai)}·${bare(input.completions)}`;
}

export function formatStatusBar(input: StatusBarInput): string {
  const plan = planDisplayName(input.planLabel);
  const lock = input.locked ? ' · 🔒 soft-lock' : '';
  const exh = exhaustionLabel(input.exhaustionShort);
  const usage = usageLabel(input.used, input.entitlement, input.language ?? 'it');
  if (input.format === 'compatto') {
    // Compatto ma mai senza proiezione: piano + % mese + trend fine mese.
    // "oggi" resta nel tooltip per evitare troncamenti.
    return `${input.circle} Copilot ${plan} ${input.monthPercent.toFixed(0)}%${usage} · trend ${input.trendPercent.toFixed(0)}%${exh}${lock}`;
  }
  if (plan === 'Free') {
    // Indicatore AI Free: percentuale chat/modelli + trend. Completions
    // ha il suo indicatore ⌨ separato, non sostituisce l'AI.
    return `${input.circle} 🤖 Copilot Free ${input.monthPercent.toFixed(0)}%${usage} · trend ${input.trendPercent.toFixed(0)}%${exh}${lock}`;
  }
  return `${input.circle} Copilot ${plan} ${input.monthPercent.toFixed(0)}%${usage}${input.todayPercent === null ? '' : ` · ${t(input.language ?? 'it', 'today')} ${input.todayPercent.toFixed(0)}%`} · trend ${input.trendPercent.toFixed(0)}%${exh}${lock}`;
}

export interface FreeIndicatorsInput {
  modelCircle: string;
  completionsCircle: string;
  modelPercent: number | null;
  modelUsed?: number | null;
  modelEntitlement?: number | null;
  modelTrendPercent: number | null;
  completionsPercent: number | null;
  completionsUsed?: number | null;
  completionsEntitlement?: number | null;
  completionsRemaining: number | null;
  completionsTrendPercent: number | null;
  modelExhaustionShort?: string | null;
  completionsExhaustionShort?: string | null;
  language?: UiLanguage;
}
/** Free: due indicatori distinti, colori indipendenti calcolati dal chiamante. */
export function formatFreeIndicators(input: FreeIndicatorsInput): { model: string; completions: string } {
  return {
    model: input.modelPercent === null
      ? `${input.modelCircle} 🤖 Copilot Free n/d`
      : `${input.modelCircle} 🤖 Copilot Free ${input.modelPercent.toFixed(0)}%${usageLabel(input.modelUsed, input.modelEntitlement, input.language ?? 'it')}${input.modelTrendPercent === null ? '' : ` · trend ${input.modelTrendPercent.toFixed(0)}%`}${exhaustionLabel(input.modelExhaustionShort)}`,
    completions: input.completionsPercent === null
      ? `${input.completionsCircle} ⌨ Copilot Free · completions n/d`
      : `${input.completionsCircle} ⌨ Copilot Free · completions ${input.completionsPercent.toFixed(0)}%${usageLabel(input.completionsUsed, input.completionsEntitlement, input.language ?? 'it')} · ${(input.completionsRemaining ?? 0).toFixed(0)} ${t(input.language ?? 'it', 'remaining')}${input.completionsTrendPercent === null ? '' : ` · trend ${input.completionsTrendPercent.toFixed(0)}%`}${exhaustionLabel(input.completionsExhaustionShort)}`,
  };
}

export interface OllamaStatusInput {
  circle: string;
  planLabel: string;
  monthPercent: number | null;
  todayPercent?: number | null;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  remainingUsd?: number | null;
  totalUsd?: number | null;
  usedUsd?: number | null;
  local?: boolean;
  locked?: boolean;
  compact?: boolean;
  current?: boolean;
  language?: UiLanguage;
}

export function formatOllamaStatusBar(input: OllamaStatusInput): string {
  const lock = input.locked ? ' · 🔒 soft-lock' : '';
  const exh = exhaustionLabel(input.exhaustionShort);
  const prefix = input.current ? '▶ ' : '';
  if (input.local) return `${prefix}🦙💻 Ollama ${t(input.language ?? 'it', 'local')} ∞${input.compact ? '' : ` · ${t(input.language ?? 'it', 'declaredStats')}`}`;
  if (input.monthPercent === null || input.monthPercent === undefined) {
    const used = input.usedUsd !== null && input.usedUsd !== undefined ? ` · $${input.usedUsd.toFixed(2)} usati` : '';
    return `${prefix}${input.circle} 🦙 Ollama ${input.planLabel}${used}${input.compact ? '' : ' · budget n/d'}${lock}`;
  }
  const usageUsd = input.usedUsd !== null && input.usedUsd !== undefined && input.totalUsd !== null && input.totalUsd !== undefined && Number.isFinite(input.usedUsd) && Number.isFinite(input.totalUsd) && input.usedUsd >= 0 && input.totalUsd > 0
    ? ` · $${input.usedUsd.toFixed(2)}/$${input.totalUsd.toFixed(2)} ${input.language === 'en' ? 'used' : 'usati'}` : '';
  if (input.compact) return `${prefix}${input.circle} 🦙 Ollama ${input.planLabel} ${input.monthPercent.toFixed(0)}%${usageUsd}${input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`}${exh}${lock}`;
  const today = input.todayPercent === null || input.todayPercent === undefined ? '' : ` · ${t(input.language ?? 'it', 'today')} ${input.todayPercent.toFixed(0)}%`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  const remaining = input.remainingUsd === null || input.remainingUsd === undefined ? '' : ` · $${input.remainingUsd.toFixed(2)} ${t(input.language ?? 'it', 'remaining')}`;
  return `${prefix}${input.circle} 🦙 Ollama ${input.planLabel} ${input.monthPercent.toFixed(0)}%${usageUsd}${today}${trend}${usageUsd ? '' : remaining}${exh}${lock}`;
}


/** Logo 60s Tech statico per hover: SVG data URI, nessuno script/risorsa esterna. */
export const BRAND_LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42" viewBox="0 0 42 42"><rect width="42" height="42" rx="9" fill="#0647b8"/><circle cx="21" cy="21" r="15" fill="none" stroke="#19d7ff" stroke-width="3"/><text x="21" y="26" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#19d7ff">60</text></svg>';
export const BRAND_LOGO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(BRAND_LOGO_SVG, 'utf8').toString('base64')}`;

function escapeTooltipHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Hover brand: logo + titolo testuale sempre presente come fallback.
 * Dettagli escapati perche' il MarkdownString abilita HTML solo per l'img statico.
 */
export function brandTooltipMarkdown(details: string): string {
  const safe = escapeTooltipHtml(details.trim()).replace(/\n/g, '<br>');
  return `<img src="${BRAND_LOGO_DATA_URI}" width="42" height="42" alt="60s Tech"> **60s Tech Credits**<br><br>${safe}`;
}
