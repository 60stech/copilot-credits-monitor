const { computePacing } = require('../out/pacing');
const { renderDashboard } = require('../out/dashboard');
const { breakdownFromRows } = require('../out/csv');
const { evaluateGuardrail } = require('../out/guardrail');
const { buildCalibration } = require('../out/calibration');
const { buildRouterPlan } = require('../out/router');
const fs = require('fs');
const pacing = computePacing({ entitlement: 1500, remaining: 570, now: new Date(2027,0,20,17), usedToday: 82, resetAt: '2027-02-01', periodStartAt: '2027-01-10' });
const series = [95,120,110,130,105,140,115,115].map((used,i)=>({day:['2027-01-11','2027-01-12','2027-01-13','2027-01-14','2027-01-15','2027-01-18','2027-01-19','2027-01-20'][i],used}));
const sampleBreakdown = breakdownFromRows([
  ['Claude Sonnet','Programmazione',260],['GPT-5','Programmazione',90],['Claude Haiku','Programmazione',30],
  ['Claude Sonnet','Debug',120],['GPT-5','Debug',70],['Claude Haiku','Debug',20],
  ['GPT-5','Progettazione',70],['Claude Sonnet','Progettazione',60],['Claude Haiku','Progettazione',20],
  ['Claude Sonnet','Planning',50],['GPT-5','Planning',30],['Claude Haiku','Planning',30],
  ['Claude Haiku','Ricerche',40],['Claude Sonnet','Ricerche',12],['GPT-5','Ricerche',8],
  ['Claude Sonnet','Altro/Non classificato',10],['Claude Haiku','Altro/Non classificato',10]
 ].map(([model,task,credits],i)=>({date:'2027-01-20',model,task,credits,rawTask:task,classificationSource:i%5===0?'manual':i%3===0?'csv':'heuristic'})), 'CSV report usage GitHub importato manualmente (esempio)');
const sampleData = { planLabel:'pro · limiti: account GitHub (endpoint quota)', entitlement:1500, remaining:570, pacing, resetDate:'2027-02-01', periodStartDate:'2027-01-10', fetchedAt:'2027-01-20T17:00:00', stale:false, error:null, series,
 breakdown: sampleBreakdown,
 calibration: buildCalibration({ breakdown:sampleBreakdown, entitlement:1500, used:930, workdaysRemainingAfterToday:7, projectedMonthEnd:1744 }),
 routerPlan: buildRouterPlan('Bilanciato', { provider:'copilot', plan:'pro', historicalMonthCredits:930, contextPreset:'Bilanciato' }),
 sampleData:true,
 historyDays: series.map(s=>({day:s.day,credits:s.used,source:'snapshot-delta',estimated:false,gapDays:1})), historyMonths:[{month:'2026-11',credits:1340,days:21},{month:'2026-12',credits:1420,days:23},{month:'2027-01',credits:930,days:8}],
 insights:[{kind:'dato',text:'Modello piu costoso: Claude Sonnet, 512 crediti (55% del totale importato).'},{kind:'stima',text:'Se il volume Sonnet girasse su modello economico, risparmio stimato 341 crediti (37% del totale): prova sui task brevi.'},{kind:'stima',text:'Overage previsto a fine periodo: 244 crediti oltre il piano al ritmo attuale. Budget da rispettare: 71.3 crediti/giorno lavorativo.'},{kind:'stima',text:'Stima contesto Bilanciato: -22% token contesto su base 930 crediti = circa 205 crediti risparmiati. File rilevanti solo, riassunto sessione/compaction, nuova chat a cambio task.'},{kind:'dato',text:'Giorni sopra il budget giornaliero base (100.0 crediti, periodo parziale 10 gen–1 feb): 6 su 8 giorni con dati.'}],
 completions:{entitlement:0,remaining:0,percentRemaining:100,unlimited:true}, chat:{entitlement:0,remaining:0,percentRemaining:100,unlimited:true}, workdays:[1,2,3,4,5], holidays:[] };
fs.writeFileSync('/tmp/dashboard-sample.html', renderDashboard(sampleData));
fs.writeFileSync('/tmp/models-task-sample.html', renderDashboard({ ...sampleData, view:'models', taskCategories:['Planning','Ricerche','Programmazione','Debug','Progettazione','Altro/Non classificato'] }));
fs.writeFileSync('/tmp/completions-sample.html', renderDashboard({ ...sampleData, view:'completions', planLabel:'free', entitlement:0, remaining:0, completions:{entitlement:2000,remaining:400,percentRemaining:20,unlimited:false}, chat:null }));
fs.writeFileSync('/tmp/statusbar-sample.html', `<!DOCTYPE html><html><body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0d1117;color:#e6edf3">
<div style="padding:36px 36px 28px">
<div style="font-size:40px;font-weight:750;margin-bottom:10px">Status bar minimale — ingrandimento</div>
<div style="font-size:29px;line-height:1.4;color:#c9d1d9">In basso a destra in VS Code. Il cerchio usa la metrica peggiore tra percentuale attuale e trend fine mese.</div>
</div>
<div style="background:#161b22;border-top:1px solid #30363d;border-bottom:1px solid #30363d;padding:34px 30px">
<div style="display:flex;justify-content:space-between;align-items:center;background:#007acc;color:#fff;border-radius:14px;padding:30px 26px;box-shadow:0 10px 30px rgba(0,0,0,.35)">
<span style="font-size:28px;font-weight:600">main</span>
<span style="font-size:37px;font-weight:800;white-space:nowrap;letter-spacing:.01em"><span style="display:inline-block;width:40px;height:40px;border-radius:50%;background:#e5534b;box-shadow:0 0 0 4px rgba(255,255,255,.9);vertical-align:-4px;margin-right:14px"></span>Copilot Pro 62% · oggi 82% · trend 116% · 📈 27/01</span>
<span style="font-size:26px;white-space:nowrap">Ln 42</span>
</div>
</div>
<div style="padding:32px 36px 40px;font-size:31px;line-height:1.55">
<div><span style="color:#3fb950;font-size:40px">●</span> Verde: attuale e trend fino a 85%</div>
<div><span style="color:#f0883e;font-size:40px">●</span> Arancione: una delle due sopra 85%</div>
<div><span style="color:#e5534b;font-size:40px">●</span> Rosso: una delle due sopra 95% — qui trend 119%</div>
<div style="margin-top:18px;color:#c9d1d9">Tooltip: cerchio rosso determinato dal trend fine periodo 116,3% (attuale 62,0%). Periodo parziale 10 gen–1 feb, 15 giorni lavorativi: budget base 100 crediti/giorno. 📈 previsione esaurimento crediti: mer 27/01/2027 ore 14:40 (ora locale, stima). Click icona modelli: finestra dedicata Modelli e task. Free: click ⌨ apre Autocompletamento dedicato.</div>
<div style="margin-top:14px;font-size:23px;color:#a8b3bf">Free due icone cliccabili: 🟠 🤖 modelli 88% → Modelli e task &nbsp;|&nbsp; 🔴 ⌨ completions 80% · 400 rimasti · trend 150% · 📈 22/01 → Autocompletamento<br>DATI DI ESEMPIO · completions illimitato · usati 930/1500 · budget ricalcolato 71,3</div>
</div></body></html>`);
fs.writeFileSync('/tmp/settings-sample.html', `<!DOCTYPE html><html><body style="margin:0;font-family:system-ui;background:#0d1117;color:#e6edf3;padding:28px;max-width:760px"><h2 style="font-size:18px">Settings — Copilot Credits Monitor (esempio)</h2>${[['plan','pro — Pro 1.500 crediti/mese'],['workdays','[1, 2, 3, 4, 5]  lun-ven'],['holidays','["2026-12-25", "2026-12-26"]'],['creditsOverride','0 = automatico'],['periodStartDate','2027-01-10 — periodo parziale: 1.500 crediti / 15 giorni lavorativi fino al reset 1 feb'],['refreshMinutes','15'],['warnAtPercent / alertAtPercent','85 / 95 — cerchio arancione sopra 85, rosso sopra 95'],['showExhaustionInStatusBar','true — 📈 gg/mm solo se trend >100 e data prima del reset'],['contextPreset','Bilanciato — file rilevanti, limiti token/task, compaction'],['contextExclusionsEnabled','true — propone .copilotignore con diff, avviso non ufficiale'],['remotePlansEnabled','true — plans.json dal repo, ogni 24h'],['retentionMonths / keepDailyMonths','13 / 0 — mesi passati aggregati']].map(([k,v])=>`<div style="border-bottom:1px solid #30363d;padding:12px 0"><div style="font-size:13px;opacity:.75">copilotCredits.${k}</div><div style="background:#161b22;border:1px solid #30363d;border-radius:6px;padding:8px 10px;margin-top:6px">${v}</div></div>`).join('')}</body></html>`);
console.log('html ok');

fs.writeFileSync('/tmp/router-sample.html', `<!DOCTYPE html><html><body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0d1117;color:#e6edf3">
<div style="padding:38px">
<div style="font-size:37px;font-weight:800;white-space:nowrap;line-height:1.1">Seleziona Router 60s Tech</div>
<div style="font-size:25px;color:#9fb3c8;margin:12px 0 30px">In Copilot Chat scegli l'agente, poi scrivi la richiesta</div>
<div style="background:#161b22;border:1px solid #30363d;border-radius:18px;padding:26px">
<div style="font-size:24px;color:#9fb3c8;margin-bottom:14px">Copilot Chat · Agente</div>
<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:26px">
<span style="border:1px solid #30363d;border-radius:999px;padding:12px 18px">Ask</span>
<span style="border:1px solid #30363d;border-radius:999px;padding:12px 18px">Agent</span>
<span style="background:#d946ef;color:white;font-weight:800;border-radius:999px;padding:12px 20px">Router 60s Tech</span>
</div>
<div style="margin-top:26px;background:#0d1117;border:1px solid #30363d;border-radius:14px;padding:20px;font-size:27px">Debug: errore login, livello Versatile, tetto 27 crediti Pro</div>
<div style="margin-top:20px;font-size:24px;line-height:1.45;color:#c9d1d9">Lightweight → Versatile → Powerful · handoff confermato · stop oltre 85/95/110</div>
</div>
<div style="font-size:23px;color:#9fb3c8;margin-top:26px">La selezione profilo è tua: nessun routing automatico per richiesta.</div>
</div></body></html>`);
