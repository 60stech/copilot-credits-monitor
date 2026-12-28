// Insights azionabili con regole trasparenti: ogni consiglio ha un numero.
// Etichette: 'dato' = misurato, 'stima' = calcolato con ipotesi dichiarate.

import { Breakdown } from './csv';
import { DayUsage } from './history';
import { Pacing } from './pacing';
import { ContextPresetName, estimateContextSaving } from './contextOptimization';

export interface Insight { kind: 'dato' | 'stima'; text: string; }

// Prezzi relativi indicativi per simulazione (dichiarati, aggiornabili in plans.json in futuro).
// Unita': crediti per volume equivalente, normalizzati sul modello economico = 1.
export const MODEL_RELATIVE_COST: Record<string, number> = {
  haiku: 1, mini: 1, flash: 1, sonnet: 3, gpt: 3, opus: 9, pro: 6,
};

function relativeCost(model: string): number | null {
  const m = model.toLowerCase();
  for (const [k, v] of Object.entries(MODEL_RELATIVE_COST)) if (m.includes(k)) return v;
  return null;
}

export function buildInsights(opts: {
  breakdown: Breakdown | null;
  days: DayUsage[];
  pacing: Pacing;
  entitlement: number;
  contextPreset?: ContextPresetName;
}): Insight[] {
  const out: Insight[] = [];
  const { breakdown, days, pacing, entitlement } = opts;

  if (breakdown && breakdown.total > 0) {
    const top = breakdown.byModel[0];
    if (top) out.push({ kind: 'dato', text: `Modello piu' costoso: ${top.name}, ${top.credits.toFixed(0)} crediti (${top.percent.toFixed(0)}% del totale importato).` });
    const topTask = breakdown.byTask[0];
    if (topTask) out.push({ kind: 'dato', text: `Categoria task piu' costosa: ${topTask.name}, ${topTask.credits.toFixed(0)} crediti (${topTask.percent.toFixed(0)}%).` });
    if ((breakdown.unclassifiedPercent ?? 0) >= 10) {
      out.push({ kind: 'dato', text: `Non classificato al ${(breakdown.unclassifiedPercent ?? 0).toFixed(0)}%: correggi le categorie con tag manuale o aggiungi parole chiave, altrimenti i rettangoli per task sottostimano Planning/Ricerche/Programmazione/Debug/Progettazione.` });
    }
    const lightCategories = breakdown.byTask.filter((t) => ['Planning', 'Ricerche'].includes(t.name)).reduce((sum, t) => sum + t.percent, 0);
    if (lightCategories >= 25) {
      out.push({ kind: 'stima', text: `Planning+Ricerche assorbono il ${lightCategories.toFixed(0)}% dei crediti: sono le categorie piu' adatte a modelli economici o riassunti brevi, riservando i premium a Debug/Progettazione difficili.` });
    }
    if (breakdown.rows > 0) out.push({ kind: 'dato', text: `Costo medio per riga del report: ${(breakdown.total / breakdown.rows).toFixed(1)} crediti su ${breakdown.rows} righe.` });
    // Simulazione: stesso volume del modello top premium con modello economico (costo relativo 1).
    if (top) {
      const rel = relativeCost(top.name);
      if (rel && rel > 1) {
        const simulated = top.credits / rel;
        const saving = top.credits - simulated;
        out.push({ kind: 'stima', text: `Se il volume di ${top.name} (${top.credits.toFixed(0)} crediti, costo relativo dichiarato ${rel}x) fosse girato su un modello economico, costo stimato ${simulated.toFixed(0)} crediti: risparmio stimato ${saving.toFixed(0)} crediti (${((saving / breakdown.total) * 100).toFixed(0)}% del totale). Qualita' non garantita: prova sui task brevi/ripetitivi.` });
      }
    }
    const premiumShare = breakdown.byModel
      .filter((m) => (relativeCost(m.name) ?? 0) >= 6)
      .reduce((s, m) => s + m.percent, 0);
    if (premiumShare >= 25) {
      out.push({ kind: 'stima', text: `Il ${premiumShare.toFixed(0)}% dei crediti va a modelli premium (costo relativo >=6x): riservali a design/review difficili, sposta task brevi su modelli economici.` });
    }
  } else {
    out.push({ kind: 'dato', text: 'Breakdown modelli/task assente: importa il CSV del report usage GitHub per sbloccare costo per modello, simulazione risparmio e quota premium.' });
  }

  if (days.length) {
    const sorted = [...days].sort((a, b) => b.credits - a.credits);
    out.push({ kind: 'dato', text: `Giorno piu' costoso: ${sorted[0].day} con ${sorted[0].credits.toFixed(0)} crediti.` });
    const over = days.filter((d) => d.credits > pacing.dailyBudgetBase).length;
    out.push({ kind: 'dato', text: `Giorni sopra il budget giornaliero base (${pacing.dailyBudgetBase.toFixed(1)} crediti): ${over} su ${days.length} giorni con dati.` });
    const weekend = days.filter((d) => [0, 6].includes(new Date(d.day + 'T12:00:00').getDay()));
    const weekendCredits = weekend.reduce((s, d) => s + d.credits, 0);
    if (weekendCredits > 0) out.push({ kind: 'dato', text: `Consumo weekend: ${weekendCredits.toFixed(0)} crediti in ${weekend.length} giorni, fuori dal budget lavorativo pianificato.` });
  } else {
    out.push({ kind: 'dato', text: 'Storico giornaliero vuoto: parte dall\'installazione con gli snapshot automatici, oppure importa il CSV report per il backfill.' });
  }

  if (entitlement > 0) {
    if (pacing.projectedMonthEnd > entitlement) {
      out.push({ kind: 'stima', text: `Overage previsto a fine mese: ${(pacing.projectedMonthEnd - entitlement).toFixed(0)} crediti oltre il piano al ritmo attuale. Budget da rispettare: ${pacing.dailyBudgetRecalculated.toFixed(1)} crediti/giorno lavorativo.` });
    } else if (pacing.workdaysElapsed > 5) {
      const unused = entitlement - pacing.projectedMonthEnd;
      if (unused > entitlement * 0.2) out.push({ kind: 'stima', text: `A fine mese resterebbero circa ${unused.toFixed(0)} crediti inutilizzati (${((unused / entitlement) * 100).toFixed(0)}% del piano): puoi permetterti modelli piu' forti sui task difficili o un piano inferiore al rinnovo.` });
    }
  }
  const contextPreset = opts.contextPreset ?? 'Bilanciato';
  const saving = estimateContextSaving(contextPreset, breakdown?.total ?? pacing.projectedMonthEnd);
  if (saving) out.push({ kind: 'stima', text: saving.text + ' Leve: file rilevanti solo, niente intero repo, riassunto sessione/compaction, nuova chat a cambio task, contesto stabile prima del variabile.' });
  if (breakdown?.tokenStats) {
    out.push({ kind: breakdown.tokenStats.rowsWithTokens ? 'dato' : 'dato', text: breakdown.tokenStats.text });
  } else {
    out.push({ kind: 'dato', text: 'Efficienza contesto/cache: non calcolabile senza token input/output/cache nel CSV; importa un report con colonne token, qui non inventiamo numeri.' });
  }
  return out;
}
