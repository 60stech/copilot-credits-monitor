// Formattazione status bar minimale con piano e trend.
// Default esteso: «● Copilot Pro 62% · oggi 126% · trend 88%»
// Free: «● Copilot Free · completions 62% · 760 rimasti · trend 88%»

export type StatusBarFormat = 'esteso' | 'compatto';

export interface StatusBarInput {
  circle: string;
  planLabel: string;
  monthPercent: number;
  todayPercent: number | null;
  trendPercent: number;
  locked?: boolean;
  format?: StatusBarFormat;
  /** Data breve esaurimento «21/12» o «esauriti», solo trend > 100%; null = non mostrare. */
  exhaustionShort?: string | null;
  completions?: { percentUsed: number; remaining: number; trendPercent: number; exhaustionShort?: string | null } | null;
}

export function planDisplayName(plan: string): string {
  const map: Record<string, string> = {
    free: 'Free', pro: 'Pro', proPlus: 'Pro+', max: 'Max',
    business: 'Business', enterprise: 'Enterprise',
    legacyPro: 'Pro legacy', legacyProPlus: 'Pro+ legacy',
  };
  return map[plan] ?? plan;
}

function exhaustionLabel(short: string | null | undefined): string {
  if (!short) return '';
  // Icona trend solo quando compare una data gg/mm (trend >100 e prima reset);
  // «esauriti» senza data resta senza icona.
  return /^\d{2}\/\d{2}$/.test(short) ? ` · 📈 ${short}` : ` · ${short}`;
}

export function formatStatusBar(input: StatusBarInput): string {
  const plan = planDisplayName(input.planLabel);
  const lock = input.locked ? ' · 🔒 soft-lock' : '';
  const exh = exhaustionLabel(input.exhaustionShort);
  if (input.format === 'compatto') {
    return `${input.circle} Copilot ${input.monthPercent.toFixed(0)}%${input.todayPercent === null ? '' : ` · oggi ${input.todayPercent.toFixed(0)}%`}${exh}${lock}`;
  }
  if (plan === 'Free') {
    if (input.completions) {
      return `${input.circle} Copilot Free · completions ${input.completions.percentUsed.toFixed(0)}% · ${input.completions.remaining.toFixed(0)} rimasti · trend ${input.completions.trendPercent.toFixed(0)}%${exhaustionLabel(input.completions.exhaustionShort)}${lock}`;
    }
    return `${input.circle} Copilot Free · completions n/d · trend ${input.trendPercent.toFixed(0)}%${lock}`;
  }
  return `${input.circle} Copilot ${plan} ${input.monthPercent.toFixed(0)}%${input.todayPercent === null ? '' : ` · oggi ${input.todayPercent.toFixed(0)}%`} · trend ${input.trendPercent.toFixed(0)}%${exh}${lock}`;
}

export interface FreeIndicatorsInput {
  modelCircle: string;
  completionsCircle: string;
  modelPercent: number | null;
  modelTrendPercent: number | null;
  completionsPercent: number | null;
  completionsRemaining: number | null;
  completionsTrendPercent: number | null;
  modelExhaustionShort?: string | null;
  completionsExhaustionShort?: string | null;
}
/** Free: due indicatori distinti, colori indipendenti calcolati dal chiamante. */
export function formatFreeIndicators(input: FreeIndicatorsInput): { model: string; completions: string } {
  return {
    model: input.modelPercent === null
      ? `${input.modelCircle} 🤖 modelli n/d`
      : `${input.modelCircle} 🤖 modelli ${input.modelPercent.toFixed(0)}%${input.modelTrendPercent === null ? '' : ` · trend ${input.modelTrendPercent.toFixed(0)}%`}${exhaustionLabel(input.modelExhaustionShort)}`,
    completions: input.completionsPercent === null
      ? `${input.completionsCircle} ⌨ completions n/d`
      : `${input.completionsCircle} ⌨ completions ${input.completionsPercent.toFixed(0)}% · ${(input.completionsRemaining ?? 0).toFixed(0)} rimasti${input.completionsTrendPercent === null ? '' : ` · trend ${input.completionsTrendPercent.toFixed(0)}%`}${exhaustionLabel(input.completionsExhaustionShort)}`,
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
  usedUsd?: number | null;
  local?: boolean;
  locked?: boolean;
  compact?: boolean;
  current?: boolean;
}

export function formatOllamaStatusBar(input: OllamaStatusInput): string {
  const lock = input.locked ? ' · 🔒 soft-lock' : '';
  const exh = exhaustionLabel(input.exhaustionShort);
  const prefix = input.current ? '▶ ' : '';
  if (input.local) return `${prefix}🦙💻 Ollama locale ∞${input.compact ? '' : ' · statistiche dichiarate'}`;
  if (input.monthPercent === null || input.monthPercent === undefined) {
    const used = input.usedUsd !== null && input.usedUsd !== undefined ? ` · $${input.usedUsd.toFixed(2)} usati` : '';
    return `${prefix}${input.circle} 🦙 Ollama ${input.planLabel}${used}${input.compact ? '' : ' · budget n/d'}${lock}`;
  }
  if (input.compact) return `${prefix}${input.circle} 🦙 ${input.monthPercent.toFixed(0)}%${exh}${lock}`;
  const today = input.todayPercent === null || input.todayPercent === undefined ? '' : ` · oggi ${input.todayPercent.toFixed(0)}%`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  const remaining = input.remainingUsd === null || input.remainingUsd === undefined ? '' : ` · $${input.remainingUsd.toFixed(2)} rimasti`;
  return `${prefix}${input.circle} 🦙 Ollama ${input.planLabel} ${input.monthPercent.toFixed(0)}%${today}${trend}${remaining}${exh}${lock}`;
}
