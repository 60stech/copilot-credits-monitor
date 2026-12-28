import { ChatProvider, CurrentProviderSource } from './currentProvider';

// Scelta del segmento AI in status bar.
// Ollama locale e Ollama cloud sono provider diversi: il piano cloud
// configurato (default Pro) non deve trasformare una chat locale in
// "Ollama Pro budget n/d". Viceversa una chat cloud esplicita resta cloud
// anche se ollamaPlan vale local: si usa l'ultimo piano cloud salvato.

export type AiStatusKind = 'copilot' | 'ollama-local' | 'ollama-cloud';

export function effectiveOllamaCloudPlan(
  configuredPlan: string | null | undefined,
  savedCloudPlan: string | null | undefined,
): string {
  if (configuredPlan && configuredPlan !== 'local') return configuredPlan;
  if (savedCloudPlan && savedCloudPlan !== 'local') return savedCloudPlan;
  return 'pro';
}

export function isWeakOllamaCloudInference(source: CurrentProviderSource | string | null | undefined): boolean {
  return source === 'inferred-last-model'
    || source === 'inferred-settings'
    || source === 'unknown'
    || !source;
}

export function resolveAiStatusKind(input: {
  providerMode?: string | null;
  currentProvider: ChatProvider;
  currentSource?: CurrentProviderSource | string | null;
  ollamaPlan?: string | null;
  copilotQuotaAvailable?: boolean;
  ollamaCloudAvailable?: boolean;
  currentUpdatedAt?: string | null;
  now?: Date;
}): AiStatusKind {
  const mode = input.providerMode ?? 'copilot';
  if (mode === 'copilot') return 'copilot';

  // Chat locale identificata/selezionata: sempre locale illimitato,
  // indipendentemente dal piano cloud salvato in ollamaPlan.
  if (input.currentProvider === 'ollama-local') return 'ollama-local';
  if (input.currentProvider === 'copilot') return 'copilot';

  if (input.currentProvider === 'ollama-cloud') {
    // provider=Ollama + piano locale: l'inferenza da settings che produce
    // ollama-cloud e' un artefatto, l'intenzione configurata e' locale.
    // Una selezione manuale/participant cloud resta invece cloud.
    if (mode === 'ollama' && input.ollamaPlan === 'local' && input.currentSource === 'inferred-settings') {
      return 'ollama-local';
    }
    // In Entrambi (o mode sconosciuto) un'inferenza debole cloud senza
    // balance/budget non deve sostituire una quota Copilot reale con
    // "Ollama Pro n/d". Se il cloud ha dati reali, o la scelta e'
    // manuale/participant, il segmento cloud resta visibile.
    const participantStale = input.currentSource === 'chat-participant'
      && (!input.currentUpdatedAt || !Number.isFinite(Date.parse(input.currentUpdatedAt))
        || (input.now ?? new Date()).getTime() - Date.parse(input.currentUpdatedAt) > 30 * 60 * 1000);
    if (mode !== 'ollama'
      && (isWeakOllamaCloudInference(input.currentSource) || participantStale)
      && input.copilotQuotaAvailable
      && !input.ollamaCloudAvailable) {
      return 'copilot';
    }
    return 'ollama-cloud';
  }

  // Provider chat sconosciuto: solo la modalita' Ollama esplicita puo'
  // scegliere Ollama; Entrambi/sconosciuto restano su Copilot se presente,
  // senza inventare un budget Ollama Pro n/d.
  if (mode === 'ollama') return input.ollamaPlan === 'local' ? 'ollama-local' : 'ollama-cloud';
  return 'copilot';
}
