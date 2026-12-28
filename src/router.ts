// Piano router modelli: agenti/modalita' preconfigurate VS Code/Copilot.
// VS Code non offre routing automatico per richiesta da estensione: la scelta
// modello resta all'utente, che seleziona l'agente per categoria task.
// File supportati (docs ufficiali VS Code): .github/agents/*.agent.md con
// frontmatter name/description/model/tools e .github/instructions/*.instructions.md.

import * as fs from 'fs';
import * as path from 'path';
import { ContextPresetName, contextInstructions, copilotIgnoreManagedContent, contextOptimization, estimateContextSaving } from './contextOptimization';

export type RouterPresetName = 'Risparmio' | 'Bilanciato' | 'Qualità';

export interface RouterRule {
  category: string;
  economyModel: string;
  premiumModel: string;
  complexityThreshold: string;
  taskBudgetCredits: number;
  dayBudgetPercent: number;
  behavior85: string;
  behavior95: string;
  behavior110: string;
}

export interface RouterPlan {
  preset: RouterPresetName;
  contextPreset?: ContextPresetName;
  contextSavingText?: string | null;
  templateVersion?: number;
  rules: RouterRule[];
  files: { relativePath: string; content: string; managedContent?: string }[];
  estimatedMonthCredits: number | null;
  note: string;
}

const CATEGORIES = ['Planning', 'Ricerche', 'Programmazione', 'Debug', 'Progettazione'];
export const ROUTER_PROFILE_NAME = 'Router 60s Tech';
export const MANAGED_START = '<!-- copilot-credits-router:start -->';
export const MANAGED_END = '<!-- copilot-credits-router:end -->';

/** Sostituisce solo la sezione gestita, preserva modifiche utente fuori dai marcatori. */
export const IGNORE_MANAGED_START = '# copilot-credits-context:start';
export const IGNORE_MANAGED_END = '# copilot-credits-context:end';
export function mergeManagedSection(existing: string | null, managedContent: string, startMarker = MANAGED_START, endMarker = MANAGED_END): string {
  const section = `${startMarker}
${managedContent.trim()}
${endMarker}
`;
  if (!existing) return section;
  const start = existing.indexOf(startMarker);
  const end = existing.indexOf(endMarker);
  if (start >= 0 && end > start) {
    return existing.slice(0, start) + section + existing.slice(end + endMarker.length).replace(/^\n/, '');
  }
  return existing.trimEnd() + '\n\n' + section;
}

export function routerPreset(name: RouterPresetName, models?: { economy?: string; premium?: string }): RouterRule[] {
  const economy = models?.economy?.trim() || 'Claude Haiku 4.5';
  const premium = models?.premium?.trim() || 'Claude Sonnet 4.5';
  const base: Record<RouterPresetName, { caps: number[]; complexity: string }> = {
    Risparmio: { caps: [15, 15, 35, 40, 30], complexity: 'premium solo dopo 2 tentativi economici falliti o rischio alto' },
    Bilanciato: { caps: [25, 25, 60, 70, 60], complexity: 'premium se task multi-file, architettura o bug non riproducibile' },
    Qualità: { caps: [40, 40, 100, 120, 100], complexity: 'premium ammesso per task complessi dichiarati prima di iniziare' },
  };
  const preset = base[name];
  return CATEGORIES.map((category, i) => ({
    category,
    economyModel: economy,
    premiumModel: premium,
    complexityThreshold: preset.complexity,
    taskBudgetCredits: preset.caps[i],
    dayBudgetPercent: [15, 15, 40, 35, 30][i],
    behavior85: 'oltre 85% mese/trend: solo economico salvo eccezione dichiarata',
    behavior95: 'oltre 95%: stop premium, riassumi contesto, task brevi',
    behavior110: 'oltre 110% budget giorno: soft-lock, sblocco esplicito fino soglia successiva',
  }));
}

function slug(category: string): string {
  return category.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
}

export function buildRouterPlan(
  presetName: RouterPresetName,
  opts: { economyModel?: string; premiumModel?: string; historicalMonthCredits?: number | null; contextPreset?: ContextPresetName; includeCopilotIgnore?: boolean } = {},
): RouterPlan {
  const rules = routerPreset(presetName, { economy: opts.economyModel, premium: opts.premiumModel });
  const economy = rules[0].economyModel;
  const premium = rules[0].premiumModel;
  const contextPreset = opts.contextPreset ?? presetName;
  const contextSaving = estimateContextSaving(contextPreset, opts.historicalMonthCredits);
  const managedBody = `## Piano di router 60s Tech (${presetName})

Classifica ogni richiesta in una categoria: Planning, Ricerche, Programmazione, Debug, Progettazione.
Dichiara categoria e modello consigliato in una riga se il budget e' stretto.

${rules.map((r) => `- **${r.category}**: economico ${r.economyModel}; premium ${r.premiumModel} solo se ${r.complexityThreshold}; tetto task ${r.taskBudgetCredits} crediti stimati; max ${r.dayBudgetPercent}% budget giorno.`).join('\n')}

Escalation premium solo per complessita' dichiarata o errore del tentativo economico, mai di default.
Oltre 85% mese/trend: solo economico salvo eccezione dichiarata.
Oltre 95%: stop premium, contesto minimo, risposte brevi, chiedi conferma prima di task lunghi.
Oltre 110% budget giorno: fermati e chiedi conferma esplicita (soft-lock plugin), poi continua solo fino soglia successiva.
Budget stretto: risposte brevi, niente rilettura file noti, cita file/righe, riassumi contesto invece di incollarlo.
Limite tecnico: la selezione del profilo Router 60s Tech e' dell'utente in VS Code; il cambio modello interno avviene solo se Copilot supporta davvero model/handoff nell'agente selezionato.

${contextInstructions(contextPreset)}`;
  const files = [
    {
      relativePath: '.github/agents/router-60s-tech.agent.md',
      managedContent: managedBody,
      content: `---
name: ${ROUTER_PROFILE_NAME}
description: Piano di router 60s Tech - modello economico per task, premium solo escalation, tetti crediti
model: ${economy}
user-invocable: true
tools: ['read', 'search', 'edit', 'execute']
---

Sei **${ROUTER_PROFILE_NAME}**, il profilo di instradamento modelli selezionabile in VS Code Copilot.
Modello economico preselezionato: ${economy}. Escalation premium manuale: ${premium}.

${MANAGED_START}
${managedBody}
${MANAGED_END}
`,
    },
    {
      relativePath: '.github/instructions/copilot-credits-router.instructions.md',
      managedContent: managedBody,
      content: `---
name: 'Piano di router 60s Tech'
description: 'Budget crediti e scelta modello per categoria task'
applyTo: '**'
---

${MANAGED_START}
${managedBody}
${MANAGED_END}
`,
    },
    ...(opts.includeCopilotIgnore === false ? [] : [{
      relativePath: '.copilotignore',
      managedContent: copilotIgnoreManagedContent(contextPreset),
      content: `${IGNORE_MANAGED_START}
${copilotIgnoreManagedContent(contextPreset)}
${IGNORE_MANAGED_END}
`,
    }]),
  ];
  const factor = presetName === 'Risparmio' ? 0.65 : presetName === 'Bilanciato' ? 0.8 : 0.95;
  return {
    preset: presetName,
    contextPreset,
    contextSavingText: contextSaving?.text ?? contextOptimization(contextPreset).note,
    rules,
    files,
    estimatedMonthCredits: opts.historicalMonthCredits ? Math.round(opts.historicalMonthCredits * factor) : null,
    note: 'Stima mese da storico breakdown con fattore preset dichiarato; non e\' una garanzia. Routing automatico per richiesta non supportato: agenti preconfigurati + scelta utente.',
  };
}

export const DEFAULT_ROUTER_TEMPLATE_VERSION = 1;
export const DEFAULT_ROUTER_TEMPLATE_RELATIVE_PATH = 'templates/router-60s-tech.default.json';

interface DefaultRouterTemplate {
  templateVersion: number;
  preset: RouterPresetName;
  contextPreset?: ContextPresetName;
  rules: RouterRule[];
  files: RouterPlan['files'];
  note: string;
}

/** Template predefinito/originale di installazione, versionato e incluso nel VSIX. */
export function buildDefaultRouterPlan(extensionRoot?: string): RouterPlan {
  const candidates = [
    extensionRoot ? path.join(extensionRoot, DEFAULT_ROUTER_TEMPLATE_RELATIVE_PATH) : '',
    path.join(__dirname, '..', DEFAULT_ROUTER_TEMPLATE_RELATIVE_PATH),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const template = JSON.parse(fs.readFileSync(candidate, 'utf8')) as DefaultRouterTemplate;
    if (template.templateVersion !== DEFAULT_ROUTER_TEMPLATE_VERSION || !Array.isArray(template.files) || template.files.length < 2) {
      throw new Error(`Template Router 60s Tech non valido o versione non supportata: ${candidate}`);
    }
    return {
      preset: template.preset,
      contextPreset: template.contextPreset ?? template.preset,
      templateVersion: template.templateVersion,
      rules: template.rules,
      files: template.files,
      estimatedMonthCredits: null,
      note: template.note,
    };
  }
  // Fallback identico ai default di installazione se il file template manca.
  return { ...buildRouterPlan('Bilanciato'), templateVersion: DEFAULT_ROUTER_TEMPLATE_VERSION };
}

export function finalRouterContent(existing: string | null, file: RouterPlan['files'][number]): string {
  // Ripristino/applicazione toccano solo la sezione gestita: tutto cio' che
  // l'utente ha scritto fuori dai marcatori (o in un file senza marcatori)
  // viene preservato.
  if (existing && existing.trim() && file.managedContent) {
    return file.relativePath === '.copilotignore'
      ? mergeManagedSection(existing, file.managedContent, IGNORE_MANAGED_START, IGNORE_MANAGED_END)
      : mergeManagedSection(existing, file.managedContent);
  }
  return file.content;
}

/** Diff leggibile anteprima: righe aggiunte/rimosse per file, senza applicare. */
export function previewRouterDiff(workspaceRoot: string, plan: RouterPlan): string {
  const chunks: string[] = [`${plan.templateVersion ? `Ripristino Router 60s Tech predefinito (template v${plan.templateVersion})` : `Piano router ${plan.preset}`}: ${plan.files.length} file, solo sezioni gestite, modifiche utente fuori marcatori preservate. ${plan.note}`];
  for (const file of plan.files) {
    const target = path.join(workspaceRoot, file.relativePath);
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    const finalContent = finalRouterContent(existing, file);
    if (existing === finalContent) {
      chunks.push(`\n=== ${file.relativePath} (invariato) ===`);
      continue;
    }
    chunks.push(`\n=== ${file.relativePath} (${existing === null ? 'nuovo file' : 'modifica, backup prima'}) ===`);
    const oldLines = new Set((existing ?? '').split('\n'));
    for (const line of finalContent.split('\n')) {
      if (!oldLines.has(line)) chunks.push(`+ ${line}`);
    }
    if (existing !== null) {
      const newLines = new Set(finalContent.split('\n'));
      for (const line of existing.split('\n')) if (!newLines.has(line)) chunks.push(`- ${line}`);
    }
  }
  return chunks.join('\n');
}

export interface RouterApplyResult {
  backupDir: string;
  written: string[];
}

/** Applica solo dopo conferma chiamante. Backup completo prima di scrivere. */
export function applyRouterPlan(workspaceRoot: string, plan: RouterPlan, now = new Date()): RouterApplyResult {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(workspaceRoot, '.copilot-credits-backup', stamp);
  fs.mkdirSync(backupDir, { recursive: true });
  const manifest: { relativePath: string; existed: boolean }[] = [];
  for (const file of plan.files) {
    const target = path.join(workspaceRoot, file.relativePath);
    const existed = fs.existsSync(target);
    manifest.push({ relativePath: file.relativePath, existed });
    if (existed) {
      const backupTarget = path.join(backupDir, file.relativePath);
      fs.mkdirSync(path.dirname(backupTarget), { recursive: true });
      fs.copyFileSync(target, backupTarget);
    }
  }
  fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const written: string[] = [];
  for (const file of plan.files) {
    const target = path.join(workspaceRoot, file.relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    fs.writeFileSync(target, finalRouterContent(existing, file));
    written.push(file.relativePath);
  }
  return { backupDir, written };
}

/** Rollback: ripristina backup, elimina file creati dal piano. */
export function rollbackRouterPlan(workspaceRoot: string, backupDir: string): string[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8')) as { relativePath: string; existed: boolean }[];
  const restored: string[] = [];
  for (const entry of manifest) {
    const target = path.join(workspaceRoot, entry.relativePath);
    if (entry.existed) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(backupDir, entry.relativePath), target);
    } else if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
    restored.push(entry.relativePath);
  }
  return restored;
}
