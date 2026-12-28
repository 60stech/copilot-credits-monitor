// Stato provider per chat/sessione.
// Limite API VS Code: nessuna API stabile espone id sessione chat generica,
// chat attiva o cambio modello nel picker. Usiamo tab attiva (label/viewType)
// come chiave locale quando sembra una chat. Participant/manuale/ultimo usato
// globali legacy NON provano la chat corrente: valgono solo se associati alla
// stessa tab (participant anche recente) oppure, per manuale esplicito nuovo,
// quando nessuna tab chat e' identificabile. Mai contenuto prompt salvato.

import * as crypto from 'crypto';
import { ChatProvider, CurrentChatModel } from './currentProvider';

export interface ChatTabIdentity {
  key: string;
  label: string;
  viewType: string;
  isChatLike: boolean;
}

export function chatTabIdentity(input: { label?: string | null; viewType?: string | null }): ChatTabIdentity | null {
  const label = (input.label ?? '').trim();
  const viewType = (input.viewType ?? '').trim();
  if (!label && !viewType) return null;
  const hay = `${label} ${viewType}`.toLowerCase();
  const isChatLike = /chat|copilot|ollama|agent|router 60s tech/.test(hay);
  const raw = `${viewType}|${label}`;
  const key = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return { key, label, viewType, isChatLike };
}

export type SessionProviderMap = Record<string, CurrentChatModel>;

/** Participant: prova forte solo subito dopo la richiesta e sulla stessa chat. */
export const PARTICIPANT_FRESH_MS = 30 * 60 * 1000;
/** Senza tab identificabile, participant globale vale solo appena osservato. */
export const PARTICIPANT_UNSCOPED_FRESH_MS = 2 * 60 * 1000;

function ageMs(current: CurrentChatModel, now: Date): number {
  const t = Date.parse(current.updatedAt ?? '');
  return Number.isFinite(t) ? now.getTime() - t : Number.POSITIVE_INFINITY;
}

function isFreshParticipant(current: CurrentChatModel, tab: ChatTabIdentity | null, now: Date): boolean {
  const age = ageMs(current, now);
  if (age < 0) return false;
  return tab ? age <= PARTICIPANT_FRESH_MS : age <= PARTICIPANT_UNSCOPED_FRESH_MS;
}

function scopedToTab(current: CurrentChatModel | null | undefined, tab: ChatTabIdentity | null): boolean {
  return Boolean(current && tab && current.sessionKey === tab.key);
}

export function resolveSessionProvider(opts: {
  activeTab?: ChatTabIdentity | null;
  associations?: SessionProviderMap;
  manual?: CurrentChatModel | null;
  participant?: CurrentChatModel | null;
  lastUsed?: CurrentChatModel | null;
  inferred?: CurrentChatModel | null;
  providerMode?: string | null;
  copilotQuotaAvailable?: boolean;
  now?: Date;
}): { current: CurrentChatModel | null; sessionKey: string | null; sourceNote: string } {
  const now = opts.now ?? new Date();
  const tab = opts.activeTab?.isChatLike ? opts.activeTab : null;
  const mode = opts.providerMode ?? 'both';

  // Modalita' Copilot esplicita: forza Copilot, anche con associazioni o
  // memorie Ollama stale ancora salvate da versioni precedenti.
  if (mode === 'copilot') {
    return {
      current: { provider: 'copilot', model: 'Copilot', source: 'inferred-settings', updatedAt: now.toISOString(), sessionKey: tab?.key ?? null },
      sessionKey: tab?.key ?? null,
      sourceNote: 'modalità provider Copilot (forza Copilot, memorie Ollama ignorate)',
    };
  }

  // 1) Associazione esatta alla tab attiva. Manuale persiste; participant
  // scade, perche' nella stessa tab l'utente puo' cambiare modello picker.
  const associated = tab ? opts.associations?.[tab.key] : undefined;
  if (tab && associated && associated.provider !== 'unknown') {
    if (associated.source !== 'chat-participant' || isFreshParticipant(associated, tab, now)) {
      return {
        current: { ...associated, sessionKey: tab.key },
        sessionKey: tab.key,
        sourceNote: associated.source === 'manual'
          ? `associazione manuale chat «${tab.label}» (tab attiva VS Code)`
          : `participant recente sulla chat «${tab.label}»`,
      };
    }
    // Participant associato ma scaduto: cade nel default sotto, non resta Ollama.
  }

  // 2) Manuale esplicito della stessa chat. Se nessuna tab e' identificabile,
  // un manuale nuovo con sessionKey null esplicito resta la scelta corrente;
  // un manuale legacy Ollama senza sessionKey viene invece ignorato quando
  // esiste quota Copilot, perche' puo' essere stale di un'altra chat.
  const manual = opts.manual;
  if (manual && manual.provider !== 'unknown') {
    if (scopedToTab(manual, tab)) {
      return { current: manual, sessionKey: tab!.key, sourceNote: `selezione manuale per chat «${tab!.label}»` };
    }
    if (!tab && manual.sessionKey === null) {
      return { current: manual, sessionKey: null, sourceNote: 'selezione manuale utente (chat non identificabile)' };
    }
    if (!tab && manual.provider === 'copilot') {
      return { current: manual, sessionKey: null, sourceNote: 'selezione manuale Copilot' };
    }
    // Tab diversa o manuale legacy Ollama: non vince sulla chat corrente.
  }

  // 3) Participant solo stessa chat e recente; senza tab solo appena osservato.
  const participant = opts.participant;
  if (participant && participant.provider !== 'unknown') {
    if (scopedToTab(participant, tab) && isFreshParticipant(participant, tab, now)) {
      return { current: participant, sessionKey: tab!.key, sourceNote: 'rilevato da richiesta recente al participant Router 60s Tech sulla stessa chat' };
    }
    if (!tab && participant.sessionKey === null && isFreshParticipant(participant, null, now)) {
      return { current: participant, sessionKey: null, sourceNote: 'rilevato da richiesta appena fatta al participant Router 60s Tech' };
    }
  }

  // 4) lastUsed e' storico, mai prova della chat corrente: ignorato qui.

  // 5) Inferenza settings solo in modalita' Ollama esplicita. In Entrambi/
  // sconosciuto con quota Copilot disponibile il default sicuro e' Copilot,
  // mai Ollama Pro n/d da memoria/inferenza debole.
  if (mode === 'ollama' && opts.inferred && opts.inferred.provider !== 'unknown') {
    return { current: opts.inferred, sessionKey: tab?.key ?? null, sourceNote: 'inferenza dichiarata da settings Ollama' };
  }
  if (mode !== 'ollama' && opts.copilotQuotaAvailable) {
    return {
      current: { provider: 'copilot', model: 'Copilot', source: 'inferred-settings', updatedAt: now.toISOString(), sessionKey: tab?.key ?? null },
      sessionKey: tab?.key ?? null,
      sourceNote: 'default Copilot: nessuna associazione valida per questa chat, memorie Ollama stale ignorate',
    };
  }
  if (opts.inferred && opts.inferred.provider !== 'unknown' && opts.inferred.provider === 'copilot') {
    return { current: opts.inferred, sessionKey: tab?.key ?? null, sourceNote: 'inferenza dichiarata da settings' };
  }
  return { current: null, sessionKey: tab?.key ?? null, sourceNote: 'provider chat non identificabile da API VS Code; associazioni stale ignorate' };
}

export function associateSessionProvider(
  associations: SessionProviderMap,
  tab: ChatTabIdentity,
  current: CurrentChatModel,
): SessionProviderMap {
  return { ...associations, [tab.key]: { ...current, sessionKey: tab.key } };
}

export function removeSessionProvider(
  associations: SessionProviderMap,
  tab: ChatTabIdentity | null | undefined,
): SessionProviderMap {
  if (!tab) return { ...associations };
  const next = { ...associations };
  delete next[tab.key];
  return next;
}

export function switchSessionProvider(
  associations: SessionProviderMap,
  tabs: ChatTabIdentity[],
  activeKey: string,
): CurrentChatModel | null {
  const tab = tabs.find((t) => t.key === activeKey && t.isChatLike);
  return tab ? associations[tab.key] ?? null : null;
}

export function providerForMode(provider: ChatProvider): 'copilot' | 'ollama' | null {
  if (provider === 'copilot') return 'copilot';
  if (provider === 'ollama-cloud' || provider === 'ollama-local') return 'ollama';
  return null;
}
