# Router 60s Tech multi-modello (0.3.0)

Dalla **0.3.0** il Router 60s Tech è un router **cloud a tre livelli**, calibrato sul piano Copilot rilevato. **Nessun modello locale entra nel router**: i livelli sono solo Copilot cloud; Ollama **cloud** è un provider separato e opzionale, scelto esplicitamente dall'utente. (Il monitoraggio di una chat Ollama locale resta una funzione di status/breakdown, ma non è un livello del router e non viene mai proposto come fallback.)

Prezzi, categorie e disponibilità piano sotto sono stati verificati sulle fonti ufficiali GitHub/Ollama il **29/12/2026** e possono cambiare: il catalogo versionato (vedi sotto) è la fonte operativa, questa pagina è la spiegazione.

## I tre livelli

1. **Lightweight** — primo tentativo per task delimitati e verificabili (piano breve, ricerca con fonti, bozza, diff piccolo).
2. **Versatile** — lavoro normale, multi-file moderato, debug riproducibile.
3. **Powerful** — architettura, bug difficili, migrazioni, rischio alto, oppure fallimento verificato dei livelli precedenti.

Il plugin genera **tre agenti VS Code separati** — `Router 60s Tech Lightweight`, `Router 60s Tech Versatile`, `Router 60s Tech Powerful` — più l'entry `Router 60s Tech` che parte da Lightweight. Ogni agente dichiara `model: [preferito, fallback]` (primo disponibile vince) e un **handoff confermato dall'utente** verso il livello superiore: quando il task fallisce o supera il tetto, l'agente propone il passaggio e sei tu a confermarlo. `model-policy: preferred` è il default; `reasoning-effort` viene scritto solo se il catalogo runtime VS Code lo dichiara per quel modello.

**Limite onesto — niente routing automatico per richiesta.** Un'estensione VS Code non può intercettare le richieste Copilot, scegliere il modello al posto tuo a ogni messaggio né forzare un cambio modello a metà chat. VS Code seleziona il primo modello disponibile dell'agente che hai scelto; il cambio livello è un handoff o una tua scelta. Il guardrail resta un soft-lock (avviso + sblocco esplicito), non un blocco tecnico.

## Calibrazione per piano

Priorità di rilevamento piano: **override manuale > entitlement account letto dal plugin > catalogo remoto > default prudente Free/Auto**. Se il piano è sconosciuto, il router si comporta come Free e non raccomanda modelli Powerful premium.

| Piano | Crediti inclusi | Selezione modello | Router 0.3.0 |
|---|---:|---|---|
| Free / Student | allowance AI credits non quantificata in tabella | **Auto model selection only** | nessun nome modello forzato (niente `model:` nominativo nel frontmatter); Auto/Fusion Standard se presente; il plugin ottimizza contesto, pacing, tetti e misura del costo per task riuscito |
| Pro | 1.500/mese (1.000 base + 500 flex) | modelli inclusi | matrice nominativa Lightweight/Versatile; escalation fino a Claude Sonnet 5.6 / Kimi K3.1 Pro / GPT-5.3-Codex; **niente Opus/Fable/Sol/Astra/Carbon** perché non inclusi |
| Pro+ | 7.000/mese (3.900 + 3.100 flex) | premium inclusi | matrice completa con Powerful pieno (Opus 5.5/5.6, GPT-6/6.1/6.2 Sol, Gemini 4 Carbon); Astra/Fable solo eccezione dichiarata, mai default |
| Max | 20.000/mese (10.000 + 10.000 flex) | priorità premium | come Pro+, ma alcuni legacy possono mancare (in tabella Max non include ad esempio Claude Haiku 4.5): il diff del piano router segnala i modelli esclusi; stessi tetti per task, l'abbondanza non deve diventare spreco |
| Business | 1.900/utente/mese in pool condiviso | premium, policy organizzazione | come Pro+ **se l'admin non disabilita modelli**; soglie anche sul pool, non solo sull'utente; overage secondo policy admin |
| Enterprise | 3.900/utente/mese in pool condiviso | priorità premium, policy enterprise | come Business; attenzione a retention/ZDR per alcuni modelli Powerful (es. Claude Fable 5.2, Opus 5.6): l'eleggibilità piano non basta se la policy aziendale li vieta |
| Legacy annuale Pro/Pro+ | premium requests (300/1.500), non AI credits a token | modelli legacy da contratto | la matrice prezzi a token **non si applica**: valgono i moltiplicatori premium request ufficiali legacy; stop a esaurimento richieste salvo policy diversa |

Fine crediti: default **stop al 100% del mese**. L'overage è possibile solo se hai impostato un budget AI credits e dato opt-in esplicito al router; su Free non si assume nessun overage (stop o attesa reset).

## Matrice consigliata (Pro e superiori, policy permissiva)

Modelli e prezzi (USD per milione di token input/output, tier default, 29/12/2026): MAI Code 2 Flash 0,05/0,25 · GPT-6 Luna 0,10/0,50 · Claude Haiku 5.5 0,10/0,50 fino a 100k input, poi 0,50/2,50 · MAI Code 2 0,50/2,50 (categoria GitHub Powerful a prezzo basso: candidato da validare con A/B, la categoria non prova la qualità) · GPT-6.1 Terra 1,00/5,00 · Claude Haiku 4.5 1,00/5,00 (Versatile, non più «economico» di default) · Gemini 4 Hydrogen/Helium 1,50/7,50 · Claude Sonnet 5.6 2,00/10,00 · Kimi K3.1 Pro 2,00/10,00 · GPT-5.3-Codex 1,75/14,00 · GPT-6.1 Sol e Claude Opus 5.6 per i piani premium. **Claude Sonnet 4.5 non compare più nel listino verificato**: non è un default 0.3.0 e va trattato come potenzialmente ritirato.

| Categoria | Iniziale | Fallback stesso livello | Escalation |
|---|---|---|---|
| Planning | MAI Code 2 Flash | GPT-6 Luna | GPT-6.1 Terra, poi Sonnet 5.6 |
| Ricerche | Claude Haiku 5.5 se input stimato ≤100k, altrimenti GPT-6 Luna | MAI Code 2 Flash | Gemini 4 Hydrogen o Sonnet 5.6 |
| Programmazione | MAI Code 2 | GPT-6.1 Terra | Sonnet 5.6; piani premium: GPT-6.1 Sol o Opus 5.6 |
| Debug | GPT-6.1 Terra | MAI Code 2 | Sonnet 5.6; piani premium: Opus 5.6 / GPT-6.1 Sol |
| Progettazione | Claude Sonnet 5.6 | GPT-6.1 Terra | piani premium: Opus 5.6 o GPT-6.1 Sol; Astra/Fable solo eccezione |

Su **Free/Student/piano sconosciuto** la matrice nominativa non esiste: Planning/Ricerche/Programmazione in Auto con contesto minimo e richiesta singola verificabile; Debug in Auto con riproduzione/log già ridotti, e se fallisce ci si ferma e si prepara un handoff invece di bruciare allowance; Progettazione in Auto solo come bozza, la decisione importante aspetta un piano con modello scelto o una revisione umana.

## Preset, tetti e soglie

Preset Risparmio/Bilanciato/Qualità cambiano tetti task e regola di escalation, non la struttura a tre livelli. Tetto task = `min(tetto categoria preset, crediti mese piano / giorni lavorativi mese × quota categoria giorno)` con quote giorno Planning 15%, Ricerche 15%, Programmazione 40%, Debug 35%, Progettazione 30%.

| Preset | Planning | Ricerche | Programmazione | Debug | Progettazione | Escalation |
|---|---:|---:|---:|---:|---:|---|
| Risparmio | 8 | 8 | 25 | 30 | 35 | Powerful solo rischio alto o 2 fallimenti |
| Bilanciato | 15 | 15 | 45 | 55 | 60 | dopo 1 fallimento verificato o complessità dichiarata |
| Qualità | 25 | 25 | 80 | 100 | 120 | Versatile/Powerful subito per task complessi dichiarati |

Esempio: Pro con 22 giorni lavorativi ≈ 68 crediti/giorno, quindi Programmazione Bilanciato = min(45, 68×40%) ≈ **27 crediti/task**; su Max vincola il tetto assoluto. Soglie: **85%** niente Powerful salvo eccezione dichiarata; **95%** stop escalation e conferma prima di Programmazione/Debug/Progettazione; **110% budget giorno** soft-lock con sblocco esplicito loggato; **100% mese** stop salvo overage opt-in (Business/Enterprise: avviso pool condiviso).

## Ollama cloud: provider separato

Solo cloud, solo se lo selezioni tu. Lightweight `glm-5.3-flash:cloud` (input 0,15, cached 0,03, output 0,50 USD/1M token verificati 29/12/2026) per Planning/Ricerche/bozze; Powerful `glm-5.3:cloud` o `glm-5.4:cloud` (1,40 / 0,26 / 4,40) per Programmazione/Debug/Progettazione; Versatile da catalogo Ollama cloud con tools, scelto da te, solo se l'A/B mostra un vantaggio. Budget Ollama separato: la dashboard mostra USD stimati e crediti provider distinti, **mai sommati** ai crediti Copilot come se fossero la stessa valuta. Piani Ollama verificati: pay-as-you-go a token; Pro con 60 USD/mese di crediti uso inclusi; Max 100 USD/mese con 300 USD di crediti uso inclusi.

## Catalogo modelli: bundled, remoto opzionale, fallback, disattivazione

Il catalogo modelli/prezzi/piani è **versionato e bundled nel VSIX**, con aggiornamento remoto opzionale tramite `plans.json` (`models[]`: id runtime, display name, provider, categoria, prezzi input/cache/output/cache-write, soglia long-context, piani eleggibili, stato GA/ritirato, sostituto consigliato, data verifica). Regole:

- **Solo dati, mai codice remoto**: schema stretto validato, valori fuori intervallo rifiutati, timeout breve, ETag.
- **Fallback in cascata**: remoto valido → cache dell'ultimo catalogo buono → catalogo bundled. Se il remoto è invalido o irraggiungibile, il router continua con bundled/cache e la dashboard dichiara fonte e data del catalogo in uso.
- **Disattivabile**: con `copilotCredits.remotePlansEnabled: false` niente fetch (offline/privacy), resta il catalogo bundled.
- **Limite dichiarato**: il JSON remoto non è firmato; la validazione limita il danno a numeri sbagliati ma plausibili, e l'entitlement del tuo account vince comunque sul denominatore crediti.
- **Nome display ≠ id runtime**: nel frontmatter `model:` entrano solo nomi/id verificati dal catalogo runtime VS Code; un nome non verificato resta suggerimento testuale, mai forzato. Contesto/tool non dichiarati dal runtime vengono mostrati come «non dichiarato», non inventati.

## Settings, migrazione e rollback

Nuovo setting `copilotCredits.routerTierModels` (override per provider/piano/categoria/livello). Migrazione automatica dalle chiavi 0.2.x, **senza cancellarle** (restano per il rollback): `routerEconomyModel` → livello iniziale Lightweight/Versatile, `routerPremiumModel` → Powerful; gli equivalenti Ollama migrano a Lightweight/Powerful **cloud**. Template agenti v2 versionato (`templates/router-60s-tech.default.json`): applicazione sempre con anteprima diff (che evidenzia piano rilevato e modelli esclusi perché non inclusi o vietati da policy), conferma esplicita, backup in `.copilot-credits-backup/`, sezioni gestite con marcatori che preservano le tue modifiche fuori sezione, **rollback** con comando dedicato e ripristino predefinito annullabile. Se l'entitlement dice Free, il generatore omette `model:` nominativo e spiega perché nel diff.

## Dashboard: costo per task riuscito e A/B a campione

La dashboard/Insights 0.3.0 misura ciò che conta: per categoria/modello/piano, tentativi, successi dichiarati, escalation, crediti totali e **crediti per task riuscito** (non per richiesta: un tentativo economico che fallisce e scala può costare più del diretto). Sotto **10 task per cella** la dashboard scrive «campione insufficiente» e non raccomanda nulla. Il comando A/B guidato ripete lo stesso set di task per categoria con stessi prompt/contesto/test su Lightweight vs Versatile vs Powerful: un modello viene promosso a default solo se il costo per task riuscito è minore **e** le regressioni non sono superiori. Tempo medio mostrato solo se disponibile; mai inventato.

## Privacy e sicurezza

Catalogo e piani remoti sono JSON validato, mai codice; fetch disattivabile. Token GitHub dalla sessione VS Code, mai loggato né salvato; PAT Plan (read) e API key Ollama solo in SecretStorage. SQLite locale con soli numeri (crediti, categorie, esiti dichiarati), mai prompt o codice; account solo come hash. Nessuna telemetria. Business/Enterprise: policy admin e retention possono disabilitare modelli anche se il piano li include — il router tratta la tabella come eleggibilità massima, non garanzia runtime, e lo dichiara nel diff.

## Installazione 0.3.0 e verifica reale su Free (checklist)

Installa `copilot-credits-monitor-0.3.0.vsix` da Releases (Extensions → `...` → **Install from VSIX...**) oppure `code --install-extension copilot-credits-monitor-0.3.0.vsix`, poi ricarica la finestra. Checklist di verifica reale su account **Free**:

1. Status bar mostra piano **Free** (non Pro) e completions separate con cerchi indipendenti.
2. Comando piano router: il diff dichiara piano Free/Auto e **non** contiene `model:` con nomi modello; nessun modello locale proposto.
3. In Copilot Chat compaiono `Router 60s Tech` e i tre agenti per livello; una richiesta breve con l'entry Router risponde in Auto.
4. Handoff verso il livello superiore chiede conferma, non cambia modello da solo.
5. Dashboard dichiara fonte/data catalogo; disattivando `remotePlansEnabled` il router continua con il catalogo bundled.
6. Rollback piano router ripristina la versione precedente; le modifiche fuori dai marcatori restano intatte.

Se un punto fallisce, non è un problema del tuo account: segnala versione VSIX, piano rilevato e testo del diff (senza token/chiavi).
