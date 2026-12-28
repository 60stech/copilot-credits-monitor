// Provider/modello chat corrente.
// Limite API VS Code: selectChatModels elenca modelli disponibili, non quello
// selezionato nella chat generica. ChatRequest.model esiste solo quando
// l'utente invoca il nostro chat participant. Altrove: selezione manuale o
// inferenza dichiarata, mai rilevamento finto.

export type ChatProvider = 'copilot' | 'ollama-cloud' | 'ollama-local' | 'unknown';
export type CurrentProviderSource = 'chat-participant' | 'manual' | 'inferred-settings' | 'inferred-last-model' | 'unknown';

export interface CurrentChatModel {
  provider: ChatProvider;
  model: string;
  vendor?: string;
  family?: string;
  source: CurrentProviderSource;
  updatedAt: string;
  /** Chiave hash della tab/chat osservata; null/assente = globale legacy non affidabile. */
  sessionKey?: string | null;
}

export function mapModelToProvider(input: {
  vendor?: string | null;
  family?: string | null;
  id?: string | null;
  name?: string | null;
  localModels?: string[];
}): ChatProvider {
  const vendor = (input.vendor ?? '').toLowerCase();
  const text = `${input.vendor ?? ''} ${input.family ?? ''} ${input.id ?? ''} ${input.name ?? ''}`.toLowerCase();
  const model = (input.id ?? input.name ?? '').toLowerCase();
  if (vendor === 'copilot' || vendor.includes('github-copilot') || text.includes('copilot')) return 'copilot';
  if (vendor.includes('ollama') || text.includes('ollama')) {
    return /:cloud\b|cloud/.test(text) ? 'ollama-cloud' : 'ollama-local';
  }
  if (/:cloud\b/.test(model)) return 'ollama-cloud';
  const local = (input.localModels ?? []).map((m) => m.toLowerCase());
  if (model && local.some((m) => m === model || m.replace(/:latest$/, '') === model.replace(/:latest$/, ''))) return 'ollama-local';
  // Nomi modello generici (Claude/GPT/Gemini) non provano il provider:
  // possono arrivare da Copilot, Ollama cloud o endpoint custom.
  return 'unknown';
}

export function providerLabel(provider: ChatProvider): string {
  return provider === 'copilot' ? 'Copilot'
    : provider === 'ollama-cloud' ? 'Ollama cloud'
    : provider === 'ollama-local' ? 'Ollama locale'
    : 'Provider n/d';
}

export function providerIcon(provider: ChatProvider): string {
  return provider === 'copilot' ? '🤖' : provider === 'ollama-cloud' ? '🦙☁' : provider === 'ollama-local' ? '🦙💻' : '❔';
}

export function sourceLabel(source: CurrentProviderSource): string {
  return source === 'chat-participant' ? 'rilevato da richiesta al participant Router 60s Tech'
    : source === 'manual' ? 'selezione manuale utente'
    : source === 'inferred-settings' ? 'inferenza dichiarata da settings/router'
    : source === 'inferred-last-model' ? 'inferenza dichiarata da ultimo modello usato'
    : 'non rilevabile da API VS Code nella chat generica';
}

export function formatCurrentProvider(current: CurrentChatModel | null, compact = false): string {
  if (!current || current.provider === 'unknown') return compact ? '❔ chat n/d' : '❔ Chat: provider n/d';
  const model = current.model && current.model !== providerLabel(current.provider) ? ` · ${current.model}` : '';
  return compact
    ? `${providerIcon(current.provider)} ${providerLabel(current.provider)}${model}`
    : `${providerIcon(current.provider)} Chat: ${providerLabel(current.provider)}${model}`;
}

export function inferCurrentProvider(opts: {
  manual?: CurrentChatModel | null;
  participant?: CurrentChatModel | null;
  lastModel?: string | null;
  routerEconomyModel?: string | null;
  providerMode?: string;
  localModels?: string[];
  now?: Date;
}): CurrentChatModel {
  const now = (opts.now ?? new Date()).toISOString();
  // La modalita' Copilot e' una scelta esplicita: nessuna memoria Ollama
  // (participant/manuale/ultimo modello) puo' sostituirla in status bar.
  if (opts.providerMode === 'copilot') {
    return { provider: 'copilot', model: opts.routerEconomyModel || 'Copilot', source: 'inferred-settings', updatedAt: now };
  }
  // Manuale esplicito vince su participant: quest'ultimo puo' appartenere
  // a una chat precedente e non prova il modello della chat corrente.
  if (opts.manual && opts.manual.provider !== 'unknown') return opts.manual;
  if (opts.participant && opts.participant.provider !== 'unknown') return opts.participant;
  // L'ultimo modello Ollama usato e' solo storico: in Entrambi/sconosciuto
  // non deve trasformare una chat Copilot/ignota in Ollama Pro.
  if (opts.providerMode === 'ollama' && opts.lastModel) {
    const provider = mapModelToProvider({ id: opts.lastModel, name: opts.lastModel, localModels: opts.localModels });
    if (provider !== 'unknown') return { provider, model: opts.lastModel, source: 'inferred-last-model', updatedAt: now };
  }
  if (opts.providerMode === 'ollama') {
    return { provider: 'ollama-cloud', model: opts.routerEconomyModel || 'Ollama cloud', source: 'inferred-settings', updatedAt: now };
  }
  return { provider: 'unknown', model: '', source: 'unknown', updatedAt: now };
}
