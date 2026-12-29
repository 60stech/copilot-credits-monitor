// Piano router modelli: agenti/modalita' preconfigurate VS Code/Copilot.
// VS Code non offre routing automatico per richiesta da estensione: la scelta
// modello resta all'utente, che seleziona l'agente per categoria task.
// File supportati (docs ufficiali VS Code): .github/agents/*.agent.md con
// frontmatter name/description/model/tools e .github/instructions/*.instructions.md.

import * as fs from 'fs';
import * as path from 'path';
import { ContextPresetName, contextInstructions, copilotIgnoreManagedContent, contextOptimization, estimateContextSaving } from './contextOptimization';

export type RouterPresetName = 'Risparmio' | 'Bilanciato' | 'Qualità';
export type RouterProvider = 'copilot' | 'ollama-cloud';
export type RouterTier = 'lightweight' | 'versatile' | 'powerful';
export type RouterPlanName = 'free'|'student'|'pro'|'proPlus'|'max'|'business'|'enterprise'|'legacyPro'|'legacyProPlus'|'payAsYouGo'|'ollamaPro'|'ollamaMax'|'auto';
export type RouterModelOverrides = Record<string, unknown>;

export interface RouterRule {
  category: string;
  tier: RouterTier;
  initialModels: string[];
  fallbackModels: string[];
  escalationModels: string[];
  economyModel: string;
  premiumModel: string;
  complexityThreshold: string;
  successCriteria: string;
  failureCriteria: string;
  taskBudgetCredits: number;
  dayBudgetPercent: number;
  behavior85: string;
  behavior95: string;
  behavior110: string;
}

export interface RouterPlan {
  preset: RouterPresetName;
  provider: RouterProvider;
  plan: RouterPlanName;
  planLabel: string;
  autoOnly: boolean;
  legacy: boolean;
  catalogVersion?: string | null;
  excludedModels: string[];
  contextPreset?: ContextPresetName;
  contextSavingText?: string | null;
  templateVersion?: number;
  rules: RouterRule[];
  files: { relativePath: string; content: string; managedContent?: string }[];
  estimatedMonthCredits: number | null;
  note: string;
}

export interface RouterOptions {
  provider?: RouterProvider;
  plan?: string;
  planCredits?: number | null;
  workdaysInMonth?: number;
  economyModel?: string;
  premiumModel?: string;
  tierModels?: RouterModelOverrides;
  historicalMonthCredits?: number | null;
  contextPreset?: ContextPresetName;
  includeCopilotIgnore?: boolean;
  catalogVersion?: string | null;
  policyDisabledModels?: string[];
}

const CATEGORIES = ['Planning', 'Ricerche', 'Programmazione', 'Debug', 'Progettazione'];
export const ROUTER_PROFILE_NAME = 'Router 60s Tech';
export const MANAGED_START = '<!-- copilot-credits-router:start -->';
export const MANAGED_END = '<!-- copilot-credits-router:end -->';

export function normalizeRouterPlan(provider: RouterProvider, plan?: string): RouterPlanName {
  const raw=(plan||'').trim();
  if(provider==='ollama-cloud') return raw==='max'||raw==='ollamaMax'?'ollamaMax':raw==='payAsYouGo'?'payAsYouGo':'ollamaPro';
  if(['free','student','pro','proPlus','max','business','enterprise','legacyPro','legacyProPlus'].includes(raw)) return raw as RouterPlanName;
  return 'free'; // auto/sconosciuto: prudente, mai premium inventato
}
export function routerPlanCredits(plan:RouterPlanName, override?:number|null):number|null{
  if(override&&override>0)return override;
  return ({pro:1500,proPlus:7000,max:20000,business:1900,enterprise:3900,legacyPro:300,legacyProPlus:1500,ollamaPro:6000,ollamaMax:30000} as Record<string,number>)[plan]??null;
}
function strings(v:unknown):string[]{return Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.trim()).map(x=>(x as string).trim()):typeof v==='string'&&v.trim()?[v.trim()]:[]}
function overrideFor(opts:RouterOptions,plan:RouterPlanName,category:string,tier:RouterTier):string[]{
  const root=opts.tierModels||{}; const prov=root[opts.provider||'copilot'] as any;
  const candidates=[prov?.[plan]?.[category]?.[tier],prov?.[plan]?.[tier],prov?.[category]?.[tier],prov?.[tier],(root as any)[category]?.[tier],(root as any)[tier]];
  for(const c of candidates){const out=strings(c);if(out.length)return out} return [];
}
const PRO_EXCLUDED=/(opus|fable|astra|carbon|neon|\bsol\b)/i;
function eligible(models:string[],plan:RouterPlanName,disabled:string[],excluded:Set<string>):string[]{
  return [...new Set(models)].filter(m=>{
    const bad=disabled.some(d=>d.toLowerCase()===m.toLowerCase())||(plan==='pro'&&PRO_EXCLUDED.test(m))||((plan==='free'||plan==='student')&&m!=='Auto');
    if(bad)excluded.add(m); return !bad;
  });
}
interface MatrixCell{tier:RouterTier;initial:string[];fallback:string[];escalation:string[];success:string;failure:string}
function matrix(provider:RouterProvider,plan:RouterPlanName,preset:RouterPresetName,opts:RouterOptions):MatrixCell[]{
  if(plan==='free'||plan==='student')return CATEGORIES.map((c,i)=>({tier:i<2?'lightweight':i<4?'versatile':'powerful',initial:['Auto'],fallback:[],escalation:[],success:'risultato singolo verificabile con contesto minimo',failure:'se fallisce: fermati, riduci contesto/task o prepara handoff; nessuna escalation nominativa Free'}));
  if(provider==='ollama-cloud'){
    const light=opts.economyModel?.trim()||'glm-5.3-flash:cloud'; const power=opts.premiumModel?.trim()||'glm-5.3:cloud';
    return [
      {tier:'lightweight',initial:[light],fallback:[],escalation:[power],success:'piano verificabile',failure:'requisiti ambigui o impatto architetturale'},
      {tier:'lightweight',initial:[light],fallback:[],escalation:[power],success:'fonti e distinzione fatto/inferenza',failure:'fonti contraddittorie o sintesi critica'},
      {tier:'powerful',initial:[power],fallback:['glm-5.4:cloud'],escalation:[],success:'diff minimo e test mirati verdi',failure:'test rossi dopo una correzione'},
      {tier:'powerful',initial:[power],fallback:['glm-5.4:cloud'],escalation:[],success:'riproduzione, causa radice, fix e regressione',failure:'non riproducibile o due ipotesi fallite'},
      {tier:'powerful',initial:[power],fallback:['glm-5.4:cloud'],escalation:[],success:'alternative, trade-off e decisione reversibile',failure:'sicurezza, dati o migrazione irreversibile'}];
  }
  if(plan==='legacyPro'||plan==='legacyProPlus'){
    const eco=opts.economyModel?.trim()||'Claude Haiku 4.5'; const prem=opts.premiumModel?.trim()||'Claude Sonnet 4.6';
    return CATEGORIES.map((c,i)=>({tier:i<2?'lightweight':i<4?'versatile':'powerful',initial:[i<2?eco:prem],fallback:[],escalation:i<4?[prem]:[],success:'criterio verificabile dichiarato prima',failure:'fallimento verificato o complessità dichiarata; conteggio in premium requests legacy, non prezzi token'}));
  }
  const premiumPlan=['proPlus','max','business','enterprise'].includes(plan);
  const powerful=premiumPlan?['Claude Opus 5.6','GPT-6.1 Sol']:[];
  const quality=preset==='Qualità';
  return [
    {tier:'lightweight',initial:['MAI Code 2 Flash'],fallback:['GPT-6 Luna'],escalation:['GPT-6.1 Terra','Claude Sonnet 5.6'],success:'piano con file, rischi, test e criteri di accettazione',failure:'requisiti ambigui, impatto architetturale o piano non verificabile'},
    {tier:'lightweight',initial:['Claude Haiku 5.5'],fallback:['GPT-6 Luna','MAI Code 2 Flash'],escalation:['Gemini 4 Hydrogen','Claude Sonnet 5.6'],success:'fonti citate, fatto distinto da inferenza',failure:'contesto stimato oltre 100k input, fonti contraddittorie o sintesi critica'},
    {tier:quality?'versatile':'powerful',initial:quality?['GPT-6.1 Terra']:['MAI Code 2'],fallback:quality?['MAI Code 2']:['GPT-6.1 Terra'],escalation:['Claude Sonnet 5.6',...powerful],success:'diff minimo, test mirati verdi, nessuna regressione evidente',failure:'test rossi dopo una correzione, multi-file complesso o API sconosciuta'},
    {tier:'versatile',initial:['GPT-6.1 Terra'],fallback:['MAI Code 2'],escalation:['Claude Sonnet 5.6',...powerful],success:'riproduzione, causa radice, fix e test di regressione',failure:'non riproducibile, concorrenza, log insufficienti o due ipotesi fallite'},
    {tier:'versatile',initial:['Claude Sonnet 5.6'],fallback:['GPT-6.1 Terra'],escalation:powerful,success:'alternative, trade-off, rischi e decisione reversibile',failure:'sicurezza, dati, scala, compliance o migrazione irreversibile'}];
}
export function routerPreset(name:RouterPresetName,models?:{economy?:string;premium?:string},opts:RouterOptions={}):RouterRule[]{
  const provider=opts.provider||'copilot'; const plan=normalizeRouterPlan(provider,opts.plan);
  const caps:Record<RouterPresetName,number[]>={Risparmio:[8,8,25,30,35],Bilanciato:[15,15,45,55,60],Qualità:[25,25,80,100,120]};
  const complexity:Record<RouterPresetName,string>={Risparmio:'Powerful solo rischio alto o dopo 2 fallimenti verificati',Bilanciato:'escalation dopo 1 fallimento verificato o complessità dichiarata',Qualità:'Versatile/Powerful ammessi subito per task complessi dichiarati'};
  const credits=routerPlanCredits(plan,opts.planCredits); const workdays=Math.max(1,opts.workdaysInMonth||22);
  const dayPercents=[15,15,40,35,30]; const excluded=new Set<string>(); const disabled=opts.policyDisabledModels||[];
  const cells=matrix(provider,plan,name,{...opts,economyModel:models?.economy??opts.economyModel,premiumModel:models?.premium??opts.premiumModel});
  return CATEGORIES.map((category,i)=>{
    const cell=cells[i]; const override=overrideFor({...opts,provider},plan,category,cell.tier);
    let initial=eligible(override.length?override:cell.initial,plan,disabled,excluded);
    if(!initial.length)initial=eligible(cell.fallback,plan,disabled,excluded);
    if(!initial.length)initial=plan==='free'||plan==='student'?['Auto']:eligible(cell.escalation,plan,disabled,excluded);
    const fallback=eligible(cell.fallback.filter(m=>!initial.includes(m)),plan,disabled,excluded);
    const escalation=eligible(cell.escalation.filter(m=>!initial.includes(m)),plan,disabled,excluded);
    const proportional=credits?Math.floor(credits/workdays*dayPercents[i]/100):caps[name][i];
    const taskBudgetCredits=Math.max(1,Math.min(caps[name][i],proportional||caps[name][i]));
    return {category,tier:cell.tier,initialModels:initial,fallbackModels:fallback,escalationModels:escalation,economyModel:initial[0]||'Auto',premiumModel:escalation[0]||initial[0]||'Auto',complexityThreshold:complexity[name],successCriteria:cell.success,failureCriteria:cell.failure,taskBudgetCredits,dayBudgetPercent:dayPercents[i],behavior85:'oltre 85% mese/trend: niente Powerful salvo eccezione dichiarata; Lightweight/Versatile e contesto ridotto',behavior95:'oltre 95%: stop escalation, task brevi verificabili, conferma prima di task lunghi',behavior110:'oltre 110% budget giorno: soft-lock, sblocco esplicito fino soglia successiva'};
  });
}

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

function yamlList(models:string[]):string{return `[${models.map(m=>JSON.stringify(m)).join(', ')}]`}
function agentFile(name:string,description:string,models:string[],handoffs:{label:string;agent:string;prompt:string}[],managedBody:string,autoOnly:boolean){
  const modelLine=autoOnly||!models.length||models[0]==='Auto'?'':`model: ${yamlList(models)}\n`;
  const handoffText=handoffs.length?`handoffs:\n${handoffs.map(h=>`  - label: ${JSON.stringify(h.label)}\n    agent: ${JSON.stringify(h.agent)}\n    prompt: ${JSON.stringify(h.prompt)}\n    send: false`).join('\n')}\n`:'';
  return `---\nname: ${name}\ndescription: ${description}\n${modelLine}${handoffText}user-invocable: true\ntools: ['read', 'search', 'edit', 'execute']\n---\n\nSei **${name}**. ${autoOnly?'Piano Free/Student o sconosciuto: usa Auto model selection, nessun modello nominativo forzato.':'Usa il primo modello disponibile nella lista; fallback ed escalation sono confermati dall utente, mai routing automatico per richiesta.'}\n\n${MANAGED_START}\n${managedBody}\n${MANAGED_END}\n`;
}
export function buildRouterPlan(presetName:RouterPresetName,opts:RouterOptions={}):RouterPlan{
  const provider=opts.provider||'copilot'; const plan=normalizeRouterPlan(provider,opts.plan);
  const rules=routerPreset(presetName,{economy:opts.economyModel,premium:opts.premiumModel},opts);
  const autoOnly=plan==='free'||plan==='student'; const legacy=plan==='legacyPro'||plan==='legacyProPlus';
  const planLabel=provider==='ollama-cloud'?`Ollama cloud ${plan==='ollamaMax'?'Max':plan==='payAsYouGo'?'Pay as you go':'Pro'}`:`Copilot ${plan}`;
  const excluded=new Set<string>(); const disabled=opts.policyDisabledModels||[];
  // Ricalcola esclusi noti per diff/dashboard senza raccomandare modelli non inclusi.
  if(plan==='pro')for(const m of ['Claude Opus 5.6','GPT-6.1 Sol','Claude Fable 5.2','GPT-6.3 Astra','Gemini 4 Carbon'])excluded.add(m);
  for(const m of disabled)excluded.add(m);
  const contextPreset=opts.contextPreset??presetName; const contextSaving=estimateContextSaving(contextPreset,opts.historicalMonthCredits);
  const unit=legacy?'premium requests legacy':provider==='ollama-cloud'?'crediti Ollama stimati (USD/100)':'crediti AI stimati';
  const managedBody=`## Piano di router 60s Tech (${presetName}) — ${planLabel}

Router cloud a tre livelli, senza modelli locali: Lightweight primo tentativo verificabile, Versatile lavoro normale/debug riproducibile, Powerful architettura/rischio alto/fallimento livelli precedenti.
${autoOnly?'Free/Student/piano sconosciuto: Auto model selection only; nessun nome modello forzato. Ottimizza contesto, pacing, tetti e costo per task riuscito.':legacy?'Piano legacy annuale: conteggio in premium requests e moltiplicatori legacy, non prezzi token AI credits.':'Matrice nominativa limitata ai modelli eleggibili per il piano; Business/Enterprise restano soggetti a policy admin.'}
Classifica ogni richiesta: Planning, Ricerche, Programmazione, Debug, Progettazione. Dichiara categoria, livello, modello e criterio di successo se il budget è stretto.

${rules.map(r=>`- **${r.category}** (${r.tier}): iniziale ${r.initialModels.join(' → ')||'Auto'}${r.fallbackModels.length?`; fallback ${r.fallbackModels.join(' → ')}`:''}${r.escalationModels.length?`; escalation confermata ${r.escalationModels.join(' → ')}`:''}; successo: ${r.successCriteria}; sali se ${r.failureCriteria}; tetto task ${r.taskBudgetCredits} ${unit}; max ${r.dayBudgetPercent}% budget giorno.`).join('\n')}

Regola costo: misura crediti per task riuscito includendo tentativi falliti ed escalation; sotto 10 task per cella il campione è insufficiente e nessuna promozione automatica.
Oltre 85% mese/trend: niente Powerful salvo eccezione dichiarata.
Oltre 95%: stop escalation, contesto minimo, task brevi, conferma prima di task lunghi.
Oltre 100% mese: stop di default; overage solo con budget e opt-in espliciti.
Oltre 110% budget giorno: fermati e chiedi conferma esplicita (soft-lock plugin).
Limite tecnico: VS Code usa il primo modello disponibile dell agente scelto; handoff e cambio livello richiedono conferma utente. Nessun routing automatico per richiesta è promesso.

${contextInstructions(contextPreset)}`;
  const tierModels=(tier:RouterTier)=>[...new Set(rules.filter(r=>r.tier===tier).flatMap(r=>[...r.initialModels,...r.fallbackModels]))].filter(m=>m!=='Auto');
  const light=tierModels('lightweight'); const versatile=tierModels('versatile'); const powerful=[...new Set([...tierModels('powerful'),...rules.flatMap(r=>r.escalationModels)])].filter(m=>m!=='Auto');
  const files=[
    {relativePath:'.github/agents/router-60s-tech.agent.md',managedContent:managedBody,content:agentFile(ROUTER_PROFILE_NAME,'Router cloud 60s Tech calibrato per piano - Lightweight, Versatile, Powerful',light.length?light:versatile,[{label:'Escalation Versatile',agent:'Router 60s Tech Versatile',prompt:'Continua questo task al livello Versatile, dichiarando perché il livello precedente non basta e il criterio di successo.'},{label:'Escalation Powerful',agent:'Router 60s Tech Powerful',prompt:'Continua questo task al livello Powerful solo per rischio alto o fallimento verificato, dichiarando tetto e criterio di successo.'}],managedBody,autoOnly)},
    {relativePath:'.github/agents/router-60s-tech-lightweight.agent.md',managedContent:managedBody,content:agentFile('Router 60s Tech Lightweight','Primo tentativo cloud economico e verificabile',light,[{label:'Escalation Versatile',agent:'Router 60s Tech Versatile',prompt:'Escalation confermata a Versatile: continua dal contesto e dichiara fallimento o complessità.'}],managedBody,autoOnly)},
    {relativePath:'.github/agents/router-60s-tech-versatile.agent.md',managedContent:managedBody,content:agentFile('Router 60s Tech Versatile','Lavoro normale e debug riproducibile',versatile.length?versatile:powerful,[{label:'Escalation Powerful',agent:'Router 60s Tech Powerful',prompt:'Escalation confermata a Powerful: continua dal contesto e dichiara rischio o fallimento verificato.'}],managedBody,autoOnly)},
    {relativePath:'.github/agents/router-60s-tech-powerful.agent.md',managedContent:managedBody,content:agentFile('Router 60s Tech Powerful','Architettura, rischio alto o escalation confermata',powerful,[],managedBody,autoOnly)},
    {relativePath:'.github/instructions/copilot-credits-router.instructions.md',managedContent:managedBody,content:`---\nname: 'Piano di router 60s Tech'\ndescription: 'Budget crediti e scelta modello cloud per piano e categoria task'\napplyTo: '**'\n---\n\n${MANAGED_START}\n${managedBody}\n${MANAGED_END}\n`},
    ...(opts.includeCopilotIgnore===false?[]:[{relativePath:'.copilotignore',managedContent:copilotIgnoreManagedContent(contextPreset),content:`${IGNORE_MANAGED_START}\n${copilotIgnoreManagedContent(contextPreset)}\n${IGNORE_MANAGED_END}\n`}])];
  const factor=presetName==='Risparmio'?0.65:presetName==='Bilanciato'?0.8:0.95;
  return {preset:presetName,provider,plan,planLabel,autoOnly,legacy,catalogVersion:opts.catalogVersion??null,excludedModels:[...excluded],contextPreset,contextSavingText:contextSaving?.text??contextOptimization(contextPreset).note,rules,files,estimatedMonthCredits:opts.historicalMonthCredits?Math.round(opts.historicalMonthCredits*factor):null,note:`Router 0.3.0 cloud tre livelli calibrato ${planLabel}; niente locale. ${autoOnly?'Free Auto-only.':legacy?'Legacy in premium requests.':'Modelli limitati al piano/policy.'} Routing automatico per richiesta non supportato: agenti per livello + handoff confermato.`};
}

export const DEFAULT_ROUTER_TEMPLATE_VERSION = 2;
export const DEFAULT_ROUTER_TEMPLATE_RELATIVE_PATH = 'templates/router-60s-tech.default.json';

interface DefaultRouterTemplate {
  templateVersion: number;
  preset: RouterPresetName;
  provider?: RouterProvider;
  plan?: RouterPlanName;
  planLabel?: string;
  autoOnly?: boolean;
  legacy?: boolean;
  excludedModels?: string[];
  contextPreset?: ContextPresetName;
  rules: RouterRule[];
  files: RouterPlan['files'];
  note: string;
}

/** Template predefinito/originale di installazione, versionato e incluso nel VSIX. */
export function buildDefaultRouterPlan(extensionRoot?: string, opts: RouterOptions = {}): RouterPlan {
  if (opts.provider || opts.plan || opts.tierModels) return { ...buildRouterPlan('Bilanciato', opts), templateVersion: DEFAULT_ROUTER_TEMPLATE_VERSION };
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
      provider: template.provider ?? 'copilot',
      plan: template.plan ?? 'free',
      planLabel: template.planLabel ?? 'Copilot free',
      autoOnly: template.autoOnly ?? true,
      legacy: template.legacy ?? false,
      excludedModels: template.excludedModels ?? [],
      contextPreset: template.contextPreset ?? template.preset,
      templateVersion: template.templateVersion,
      rules: template.rules,
      files: template.files,
      estimatedMonthCredits: null,
      note: template.note,
    };
  }
  // Fallback identico ai default di installazione se il file template manca.
  return { ...buildRouterPlan('Bilanciato', { provider: 'copilot', plan: 'free' }), templateVersion: DEFAULT_ROUTER_TEMPLATE_VERSION };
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
