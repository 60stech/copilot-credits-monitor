import { UiLanguage, t } from './i18n';
import { usageLabel } from './statusbar';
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
  used?: number | null;
  entitlement?: number | null;
  usedLabel?: string;
  remainingLabel?: string;
  remaining: number | null;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  unlimited?: boolean;
  compact?: boolean;
  language?: UiLanguage;
}

export function completionsProviderLabel(provider: CompletionsProvider, lang: UiLanguage = 'it'): string {
  return provider === 'copilot' ? 'Copilot'
    : provider === 'ollama-cloud' ? 'Ollama cloud'
    : provider === 'ollama-local' ? `Ollama ${t(lang, 'local')}`
    : lang === 'en' ? 'None' : 'Nessuno';
}

export function formatCompletionsIndicator(input: CompletionsIndicatorInput): string {
  if (input.provider === 'none') return `⌨ completions: ${input.language === 'en' ? 'none' : 'nessuno'}`;
  const provider = completionsProviderLabel(input.provider, input.language ?? 'it');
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
  const usage = input.usedLabel ? ` · ${input.usedLabel}` : usageLabel(input.used, input.entitlement, input.language ?? 'it');
  if (input.compact) return `${input.circle} ⌨ ${provider} ${input.planLabel} ${input.percentUsed.toFixed(0)}%${usage}${input.remainingLabel ? ` · ${input.remainingLabel}` : input.remaining === null ? '' : ` · ${input.remaining.toFixed(0)} ${t(input.language ?? 'it', 'remaining')}`}${input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`}${exh}`;
  const remaining = input.remainingLabel ? ` · ${input.remainingLabel}` : input.remaining === null ? '' : ` · ${input.remaining.toFixed(0)} ${t(input.language ?? 'it', 'remaining')}`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  return `${input.circle} ⌨ ${provider} ${input.planLabel} · completions ${input.percentUsed.toFixed(0)}%${usage}${remaining}${trend}${exh}`;
}

export function formatChatIndicator(input: {
  circle: string;
  providerLabel: string;
  planLabel: string;
  model?: string;
  percentUsed: number | null;
  used?: number | null;
  entitlement?: number | null;
  usedLabel?: string;
  trendPercent?: number | null;
  exhaustionShort?: string | null;
  compact?: boolean;
  current?: boolean;
  selectorOnly?: boolean;
  language?: UiLanguage;
}): string {
  const prefix = input.current ? '▶ ' : '';
  const exh = input.exhaustionShort && /^\d{2}\/\d{2}$/.test(input.exhaustionShort) ? ` · 📈 ${input.exhaustionShort}` : '';
  // Selettore chat corrente: solo provider+piano, senza duplicare %/trend
  // gia' mostrati dall'indicatore AI principale cliccabile Modelli/task.
  if (input.selectorOnly) return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel}`;
  if (input.percentUsed === null) {
    return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel}${input.model ? ` · ${input.model}` : ''} · n/d`;
  }
  const usage = input.usedLabel ? ` · ${input.usedLabel}` : usageLabel(input.used, input.entitlement, input.language ?? 'it');
  if (input.compact) return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel} ${input.percentUsed.toFixed(0)}%${usage}${input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`}${exh}`;
  const trend = input.trendPercent === null || input.trendPercent === undefined ? '' : ` · trend ${input.trendPercent.toFixed(0)}%`;
  return `${prefix}${input.circle} 🤖 ${input.providerLabel} ${input.planLabel} ${input.percentUsed.toFixed(0)}%${usage}${trend}${exh}`;
}
