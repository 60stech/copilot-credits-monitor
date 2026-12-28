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

export function formatCompactStatusSegment(segment: CompactStatusSegment): string {
  const label = segment.label?.trim() ? ` ${segment.label.trim()}` : '';
  const head = `${segment.circle} ${segment.icon}${label}`;
  if (segment.unlimited) return `${head} ∞`;
  if (segment.percentUsed === null || !Number.isFinite(segment.percentUsed)) {
    return `${head} ${segment.unavailableLabel ?? 'n/d'}`;
  }
  const usage = segment.usedLabel
    ? ` ${segment.usedLabel}`
    : segment.used !== null && segment.used !== undefined
      && segment.entitlement !== null && segment.entitlement !== undefined
      && Number.isFinite(segment.used) && Number.isFinite(segment.entitlement)
      && segment.used >= 0 && segment.entitlement > 0
      ? ` ${formatUsageAmount(segment.used)}/${formatUsageAmount(segment.entitlement)}`
      : '';
  const trend = segment.trendPercent === null || segment.trendPercent === undefined || !Number.isFinite(segment.trendPercent)
    ? ''
    : ` ↗${segment.trendPercent.toFixed(0)}%`;
  const exhaustion = segment.exhaustionShort && /^\d{2}\/\d{2}$/.test(segment.exhaustionShort)
    ? ` 📈${segment.exhaustionShort}`
    : segment.exhaustionShort ? ` ${segment.exhaustionShort}` : '';
  return `${head} ${segment.percentUsed.toFixed(0)}%${usage}${trend}${exhaustion}`;
}

/**
 * Un solo StatusBarItem per AI + completions. Rimasti, oggi, provider/modello
 * completi e fonti restano nel tooltip: il testo visibile contiene solo
 * percentuale, usati/totale e trend di entrambi i segmenti.
 */
export function formatCombinedStatusBar(input: {
  ai: CompactStatusSegment;
  completions: CompactStatusSegment;
  locked?: boolean;
}): string {
  return `${formatCompactStatusSegment(input.ai)} · ${formatCompactStatusSegment(input.completions)}${input.locked ? ' 🔒' : ''}`;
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
