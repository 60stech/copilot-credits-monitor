// Attribuzione automatica stimata dei crediti Copilot durante il lavoro.
// L'endpoint quota fornisce solo il totale: a ogni refresh il calo di
// remaining viene attribuito al modello/task correnti noti in quel momento.
// E' una stima dichiarata (source stima-delta-refresh), mai dato ufficiale:
// il CSV usage GitHub la riconcilia/sostituisce per le date coperte.

import { classifyTask, ClassifyOptions, ClassificationSource, UNCLASSIFIED_CATEGORY } from './taskCategories';
import { snapshotDayKey } from './snapshots';

export const ESTIMATED_SOURCE = 'stima-delta-refresh';
export const UNCLASSIFIED_MODEL = 'Non classificato';

export interface AttributionSnapshot {
  at: string;
  remaining: number;
  entitlement: number;
  resetDate?: string | null;
}

export interface EstimatedAttribution {
  date: string;
  month: string;
  timestamp: string;
  model: string;
  task: string;
  credits: number;
  classificationSource: ClassificationSource;
  /** Chiave dedupe stabile dello stesso intervallo refresh. */
  attributionKey: string;
  source: typeof ESTIMATED_SOURCE;
}

export interface CurrentModelInfo {
  provider?: string | null;
  model?: string | null;
  source?: string | null;
}

/**
 * Delta crediti tra due snapshot quota. null se non attribuibile:
 * primo snapshot, reset (remaining risale o resetDate cambia),
 * entitlement cambiato, delta zero/negativo. Mai inventare.
 */
export function refreshDeltaCredits(prev: AttributionSnapshot | null | undefined, curr: AttributionSnapshot): number | null {
  if (!prev) return null;
  if (!Number.isFinite(prev.remaining) || !Number.isFinite(curr.remaining)) return null;
  if (prev.entitlement !== curr.entitlement) return null;
  if (prev.resetDate && curr.resetDate && prev.resetDate !== curr.resetDate) return null;
  const delta = prev.remaining - curr.remaining;
  if (delta <= 0) return null;
  return delta;
}

/**
 * Modello a cui attribuire il delta Copilot: solo se la chat corrente e'
 * Copilot con modello noto (participant Router, associazione manuale o
 * modello dichiarato). Provider sconosciuto o chat Ollama: il delta e'
 * Copilot ma il modello non e' provato -> Non classificato, mai inventato.
 */
export function attributionModel(current: CurrentModelInfo | null | undefined): string {
  const model = (current?.model ?? '').trim();
  if (!model) return UNCLASSIFIED_MODEL;
  if (current?.provider && current.provider !== 'copilot') return UNCLASSIFIED_MODEL;
  const generic = ['copilot', 'github copilot', 'provider n/d', 'ollama cloud', 'ollama locale', 'unknown'];
  if (generic.includes(model.toLowerCase())) return UNCLASSIFIED_MODEL;
  return model;
}

export function buildEstimatedAttribution(opts: {
  prev: AttributionSnapshot | null | undefined;
  curr: AttributionSnapshot;
  current?: CurrentModelInfo | null;
  sessionCategory?: string | null;
  tabTitle?: string | null;
  timeZone?: string;
  classifyOptions?: ClassifyOptions;
}): EstimatedAttribution | null {
  const credits = refreshDeltaCredits(opts.prev, opts.curr);
  if (credits === null || !opts.prev) return null;
  const date = snapshotDayKey(opts.curr.at, opts.timeZone);
  const classification = classifyTask({
    sessionKey: '__current_session__',
    title: opts.tabTitle ?? '',
    rawTask: '',
  }, {
    ...opts.classifyOptions,
    manualTags: {
      ...(opts.classifyOptions?.manualTags ?? {}),
      ...(opts.sessionCategory ? { __current_session__: opts.sessionCategory } : {}),
    },
  });
  const model = attributionModel(opts.current);
  return {
    date,
    month: date.slice(0, 7),
    timestamp: opts.curr.at,
    model,
    task: classification.category || UNCLASSIFIED_CATEGORY,
    credits,
    classificationSource: classification.source,
    attributionKey: [opts.prev.at, opts.curr.at, opts.prev.remaining, opts.curr.remaining, opts.curr.entitlement, opts.curr.resetDate ?? ''].join('|'),
    source: ESTIMATED_SOURCE,
  };
}
