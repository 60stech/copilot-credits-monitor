// Autocompletamento separato da AI chat: provider puo differire.
// Esempi: chat Ollama Pro + completions Copilot Free; chat Copilot Pro +
// completions Ollama locale illimitato. Associazione chat solo per AI chat;
// completions e globale/workspace, non per singola chat.

export type CompletionsProvider = 'copilot' | 'ollama-cloud' | 'ollama-local' | 'none';

export interface CompletionsIndicatorInput {
  circle: string;
  provider: CompletionsProvider;
  planLabel: string;
  percentUsed: number | null;
  remaining: number | null;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  unlimited?: boolean;
  compact?: boolean;
}

export function completionsProviderLabel(provider: CompletionsProvider): string {
  return provider === 'copilot' ? 'Copilot'
    : provider === 'ollama-cloud' ? 'Ollama cloud'
    : provider === 'ollama-local' ? 'Ollama locale'
    : 'Nessuno';
}

export function formatCompletionsIndicator(input: CompletionsIndicatorInput): string {
  if (input.provider === 'none') return '⌨ completions: nessuno';
  const provider = completionsProviderLabel(input.provider);
  if (input.unlimited || input.provider === 'ollama-local') {
    return input.compact
      ? `⌨ ${provider} ∞`
      : `⌨ ${provider} ${input.planLabel} · completions ∞`;
  }
  if (input.percentUsed === null) {
    return `⌨ ${provider} ${input.planLabel} · completions n/d`;
  }
  const exh = input.exhaustionShort && /^\d{2}\/\d{2}$/.test(input.exhaustionShort)
    ? ` · 📈 ${input.exhaustionShort}`
    : input.exhaustionShort ? ` · ${input.exhaustionShort}` : '';
  if (input.compact) return `${input.circle} ⌨ ${provider} ${input.percentUsed.toFixed(0)}%${exh}`;
  const remaining = input.remaining === null ? '' : ` · ${input.remaining.toFixed(0)} rimasti`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  return `${input.circle} ⌨ ${provider} ${input.planLabel} · completions ${input.percentUsed.toFixed(0)}%${remaining}${trend}${exh}`;
}

export function formatChatIndicator(input: {
  circle: string;
  providerLabel: string;
  planLabel: string;
  model?: string;
  percentUsed: number | null;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  compact?: boolean;
  current?: boolean;
}): string {
  const prefix = input.current ? '▶ ' : '';
  const exh = input.exhaustionShort && /^\d{2}\/\d{2}$/.test(input.exhaustionShort) ? ` · 📈 ${input.exhaustionShort}` : '';
  if (input.percentUsed === null) {
    return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel}${input.model ? ` · ${input.model}` : ''} · n/d`;
  }
  if (input.compact) return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.percentUsed.toFixed(0)}%${exh}`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel} ${input.percentUsed.toFixed(0)}%${trend}${exh}`;
}
