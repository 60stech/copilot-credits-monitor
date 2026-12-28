# Copilot Credits Monitor per VS Code

**Contratto privacy/sicurezza, in alto:** l'estensione legge la quota Copilot dall'endpoint **interno non documentato** di GitHub (`api.github.com/copilot_internal/user`) usando la sessione GitHub già presente in VS Code. Può cambiare o rompersi senza preavviso. Il token **non viene mai loggato né salvato** dall'estensione. **Nessuna telemetria.** Gli snapshot locali salvano solo numeri (data, rimanenti, entitlement), mai contenuti dei prompt. I limiti piano remoti sono JSON validato, mai codice remoto. [English](README.md) · [Guida PDF](docs/guida-copilot-credits-monitor.pdf) · [Wiki / docs](docs/Home.md)

![Dashboard (dati di esempio)](images/dashboard.png)

## Installazione (principiante, passo passo)

Requisiti: VS Code 1.90+, account GitHub con Copilot (Free/Pro/Pro+/Max/Business/Enterprise).

1. Scarica il file `.vsix` dalla pagina **Releases** di questo repo (se non esiste ancora una release, usa la build sviluppatore sotto).
2. In VS Code apri **Extensions** (barra sinistra), clicca il menu `...` in alto nel pannello, scegli **Install from VSIX...** e seleziona il file scaricato.
   Oppure da terminale: `code --install-extension copilot-credits-monitor-0.1.0.vsix`
3. Ricarica la finestra quando VS Code lo chiede (o Palette comandi → *Developer: Reload Window*).
4. Accedi a GitHub dentro VS Code con l'account che ha Copilot (icona account in basso a sinistra).
5. Prima configurazione: piano default **Auto**, rilevato da account GitHub (Free incluso); usa Palette comandi → **Copilot Credits: imposta piano** solo per override manuale. Poi in Settings → *Copilot Credits Monitor* controlla giorni lavorativi (default lun–ven) e festività.
6. Dove guardare: la **status bar** in basso a destra usa di default un solo item compatto combinato, es. `🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗94`, con cerchi AI/completions indipendenti. Passa sopra per rimasti, oggi e provider/modello completi; clicca per Dashboard, selezione provider chat/completions, impostazioni e refresh.

Aggiornamento: installa il nuovo `.vsix` allo stesso modo, sostituisce la vecchia versione. Disinstallazione: pannello Extensions → icona ingranaggio → Uninstall.

### Build sviluppatore

```sh
git clone https://github.com/60stech/copilot-credits-monitor.git
cd copilot-credits-monitor
npm install
npm run compile
npm test
```

Poi apri la cartella in VS Code e premi **F5** (Extension Development Host). Node 18+ consigliato per la build. VSIX con `npx @vscode/vsce package`.

![Status bar (dati di esempio)](images/statusbar.png)
![Finestra Modelli e task (dati di esempio)](images/models-task.png)
![Autocompletamento Free (dati di esempio)](images/completions-free.png)
![Settings (dati di esempio)](images/settings.png)
![Calendario lavorativo: festività, ferie, permessi 1h/2h/4h, budget crediti/ora (dati di esempio)](images/calendar.png)

**Calendario e ore lavorative:** i crediti si distribuiscono sulle ore lavorabili reali (default 09:00-18:00, pausa 13:00-14:00), non sui giorni di calendario. Marca festività, ferie e permessi di qualsiasi durata (1h, 2h, 4h o decimali come 1,5h; es. permesso 2h lascia 6h su giornata da 8h) nel calendario del mese corrente, modificabile in qualsiasi momento; budget crediti/ora, trend e previsione esaurimento si ricalcolano subito. Spiegazione completa con esempio numerico: [Calendario e ore lavorative](docs/Calendario-e-ore-lavorative.md).

## Cosa mostra

- **% mese** dei crediti AI usati, **% di oggi** sul budget giornaliero lavorativo (crediti piano ÷ giorni lavorativi del mese, giorni e festività configurabili), **proiezione fine mese**, **budget giorno ricalcolato** (rimanenti ÷ giorni lavorativi rimasti), **data probabile di esaurimento** con ora locale solo quando il trend fine mese supera il 100% **e** la data calcolata cade prima del reset/scadenza piano dichiarato dall'endpoint (stima al ritmo medio dei giorni lavorativi configurati, festività escluse; trend ≤100% oppure data uguale/successiva al reset: proiezione normale visibile, ma nessun trend/data di esaurimento; già esaurito dichiarato senza data futura), in tooltip, dashboard e Modelli e task; status bar solo icona trend + data `📈 28/12`, testo «previsione esaurimento» solo in tooltip/dashboard/finestre disattivabile con `copilotCredits.showExhaustionInStatusBar`, cerchio colorato dalla metrica peggiore tra % attuale e % trend fine mese: verde fino a 85%, arancione sopra 85%, rosso sopra 95% (soglie configurabili; 85 esatto resta verde, 95 esatto resta arancione). Tooltip e dashboard dicono quale metrica ha determinato il colore.
- **Autocompletamento (completions / next edit suggestions)** dallo snapshot quota: usati/rimanenti/% e pacing se a consumo; **«illimitato»** nei piani pagati (fuori dal meter AI Credits), Free 2.000 completions/mese note. Nessuna percentuale inventata se lo snapshot è illimitato o assente. Idem per lo snapshot chat.
- **Breakdown modelli/task**: l'endpoint quota dà **solo il totale**, non esiste breakdown ufficiale in tempo reale. Importa il CSV del report usage GitHub (*Copilot Credits: importa CSV usage*) per vedere un rettangolo per modello: lunghezza proporzionale ai crediti, colore distinto per modello, segmenti interni proporzionali alle tipologie di task di quel modello (segmenti somma 100% del modello), con legenda, crediti, % totale/piano, righe/richieste e testo accessibile. Senza breakdown la dashboard mostra uno stato vuoto onesto. La serie giornaliera viene dagli snapshot locali. Le stime sono dichiarate, mai presentate come dati ufficiali GitHub.

Piani (dal 1/6/2026, 1 credito AI = 0,01 $, reset il 1° UTC): Pro 1.500/mese, Pro+ 7.000, Max 20.000, Business 1.900/utente pool, Enterprise 3.900/utente pool, Free quota chat/completions da endpoint account (tipicamente 200 chat + 2.000 completions). Piani annuali Pro/Pro+ pre-switch restano a premium requests (300/1.500) fino a rinnovo: usa piano `legacyPro`/`legacyProPlus`.

## Come si aggiornano i limiti dei piani

1. **Prima il tuo account**: l'entitlement restituito dall'endpoint quota è il denominatore. Se GitHub cambia il tuo piano, i numeri seguono l'account senza aggiornare l'estensione.
2. **`plans.json` remoto** in questo repo (versionato, con URL fonte): scaricato ogni 24h di default, con ETag, timeout breve, validazione rigida dello schema, cache con fallback all'ultimo valore buono e poi ai valori bundled. Quando GitHub cambia un flex allotment aggiorniamo `plans.json` e ricevi i nuovi limiti senza reinstallare. Notifica una tantum vecchio → nuovo. Disattivabile con `copilotCredits.remotePlansEnabled: false` (offline/privacy).
3. Priorità: override manuale > entitlement account > config remota > bundled. La dashboard mostra fonte e data dei limiti in uso. Limite dichiarato: il JSON remoto non è firmato; la validazione limita il danno a numeri sbagliati ma plausibili, e l'entitlement del tuo account vince comunque.
4. Un cambio strutturale dell'API GitHub richiederebbe una nuova release dell'estensione.

Guida completa: [docs/Home.md](docs/Home.md) (wiki versionata nel repo).

## Storico, Insights e database SQLite locale

Status bar compatta intelligente di default: un solo item combinato AI+completions con due cerchi indipendenti, tooltip completo e click menu (Dashboard, provider chat, provider completions, impostazioni, refresh); item separati estesi opzionali. Lo storico vive in un file **SQLite** locale nella global storage dell'estensione (`copilot-credits-monitor.sqlite`, via sql.js WASM: nessuna build nativa fragile), mai nel workspace. Percorsi tipici: Windows `%APPDATA%\Code\User\globalStorage\60stech.copilot-credits-monitor\`, macOS `~/Library/Application Support/Code/User/globalStorage/60stech.copilot-credits-monitor/`, Linux `~/.config/Code/User/globalStorage/60stech.copilot-credits-monitor/`. Mese corrente con dettaglio giornaliero; mesi passati compattati in aggregati mensili (dettaglio giornaliero mesi passati configurabile, default 0), snapshot grezzi 7 giorni default, retention 13 mesi. Lo storico parte dall'installazione salvo backfill importando CSV report usage GitHub (dedup su hash file). Comandi: apri cartella dati, export CSV/JSON, cancella storico con conferma. Nessun token, prompt o contenuto codice nel DB; account solo come hash.

- **Periodo parziale**: se acquisti a mese iniziato (es. 10 gennaio, reset 1 febbraio da `quota_reset_date`), imposta `copilotCredits.periodStartDate`: crediti pieni divisi sui soli giorni lavorativi dal 10 al reset (Pro 1.500/15 = 100/giorno invece di 71,4). Inizio sconosciuto = mese pieno dichiarato, nessun inizio inventato.
- **Media e dettaglio giornaliero**: media crediti/giorno lavorativo trascorso con formula trend trasparente, media calendario distinta, tabella crediti ogni giorno con weekend/festività, fonte snapshot delta/CSV, assenti dichiarati. Analoghi completions Free.
- **Calendario settings anytime**: mese corrente cliccabile anche giorni passati/futuri, Festività/Ferie/Permesso/Non lavorativo, salvataggio settings + SQLite con storico marcature, undo/reset mese, ridistribuzione immediata budget/media/esaurimento/guardrail. Mese successivo precompilabile su conferma.

Sezione **Insights** con consigli numerati ed etichettati (dato/stima): modello/task più costoso, costo medio per riga report, simulazione risparmio spostando volume premium su modello economico (costi relativi dichiarati), quota premium, giorni sopra budget, burn weekend, overage o crediti inutilizzati previsti. Efficienza contesto/cache solo se esistono dati token; altrimenti la dashboard dice cosa manca.

## Categorie task, guardrail e Router 60s Tech

Le categorie breakdown sono **Planning, Ricerche, Programmazione, Debug, Progettazione, Altro/Non classificato** (configurabili). Classificazione trasparente: tag manuale utente prima, poi categoria/tag esplicito CSV, poi euristica dichiarata su titolo sessione/comandi/parole chiave configurabili, mai contenuto codice salvato. Dashboard mostra % non classificato e fonti; correggi con **Copilot Credits: correggi categoria task** o imposta tag sessione. Rettangoli per categoria task segmentati per modello, vista alternativa per modello segmentata per categoria.

**Il guardrail è un soft-lock.** Un'estensione VS Code non può intercettare/vietare richieste Copilot né cambiare modello automaticamente. A 100/110/120...% del budget giorno (configurabile, modale opzionale) avvisa, segna status bar/dashboard bloccati e richiede sblocco esplicito fino alla soglia successiva. Sblocchi loggati in SQLite, reset il giorno dopo, disattivabile, mai chiusura VS Code/Copilot. L'auto-calibratura impara costo medio per categoria/modello dallo storico importato e suggerisce tetti e modello economico per task semplici, etichettati stima.

**Router 60s Tech** è un profilo custom agent Copilot selezionabile creato/aggiornato da **Copilot Credits: piano router modelli**: anteprima diff, conferma esplicita, backup, rollback, marcatori sezione gestita che preservano modifiche utente fuori sezione. Preset Risparmio, Bilanciato, Qualità. Per usarlo: apri Copilot Chat, scegli agente **Router 60s Tech**, poi scrivi la richiesta. La selezione profilo è tua; il cambio modello interno avviene solo se Copilot supporta davvero `model`/handoff dell'agente. **Ripristino predefinito**: comando/pulsante dashboard/impostazioni guidate **«Ripristina Router 60s Tech predefinito»** riporta le sole sezioni gestite al template originale di installazione versionato (`templates/router-60s-tech.default.json`, incluso nel VSIX): anteprima diff, conferma, backup versione corrente, modifiche utente fuori dai marcatori preservate, annullabile con **rollback piano router**, log in SQLite.

**Ottimizzazione contesto chat** (`copilotCredits.contextPreset`: Risparmio/Bilanciato/Qualità, anche da impostazioni guidate): il Router 60s Tech riceve regole di contesto minimo sufficiente — riassunto sessione, solo file rilevanti, mai intero repo di default, limiti file/righe/token stimati per task (es. Bilanciato Debug: max 8 file, 350 righe/file, circa 20.000 token, riassunto max 20 righe), contesto stabile prima del variabile per riuso cache, nuova chat a cambio task, compaction con decisioni/file aperti/errori/prossimi passi. Esclusioni file grandi/binari/generati proposte in `.copilotignore` solo dentro anteprima diff con conferma, backup e rollback; avviso onesto: `.copilotignore` non è un controllo ufficialmente documentato da GitHub, le content exclusion ufficiali sono impostazioni enterprise/organization/repository Business/Enterprise e non sono supportate in Edit/Agent mode VS Code, quindi non usarlo come garanzia di esclusione o sicurezza. Dashboard e Insights mostrano risparmio contesto stimato dichiarato (Risparmio -35%, Bilanciato -22%, Qualità -12% token contesto: esempio Bilanciato su 1.000 crediti ≈ 220 risparmiati, stima non misura) e, se il CSV contiene colonne token input/output/cache, contesto medio reale input+cache, cache media e massimo; senza token dice cosa manca.

![Selezione Router 60s Tech](images/router-60s-tech.png)

Status bar default **compatto intelligente**: un solo item combinato AI+completions, senza selettore/completions/Ollama separati che possano causare overflow. Esempio Free `🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗94`; Pro `🟢🤖Pro 62% 930/1500↗88 · 🟢⌨∞`. **Due cerchi indipendenti**: colore AI e colore completions calcolati separatamente con soglie 85/95 su max(percentuale attuale, trend). Rimasti completions, oggi, provider/modello completi, fonti e reset sono nel tooltip completo. Click item: menu Dashboard, seleziona provider chat, seleziona provider completions, impostazioni, refresh. Provider diversi restano essenziali nel testo, es. `🟢🤖Ollama 42% 25/60↗70 · 🟠⌨Free 88% 1760/2000↗94`. Formato **esteso** opzionale (`copilotCredits.statusBarFormat=esteso`): item separati AI/completions, priorita' adiacenti main 1000 > completions 999 > Ollama 998 > selettore 997, selettore nascosto salvo `currentChatProviderDisplay=entrambi-uguali`; completions pagato illimitato separato solo con `showCompletionsStatusBar`. Piano default `auto` rilevato da account GitHub; entitlement assente/illimitato: nessun usati/totale inventato.

**Ollama locale vs cloud (0.2.9):** una chat Ollama locale corrente mostra sempre `🟢 🤖 Ollama locale ∞`, anche se il piano cloud salvato è Pro; mai `Ollama Pro budget n/d`. Esempio con completions Copilot Free: `🟢🤖Ollama∞ · 🟠⌨Free 88% 1760/2000↗94`. Ollama cloud esplicito senza API key/balance mostra `⚪ 🤖 Ollama Pro n/d` dichiarato e mantiene segmento completions/secondo cerchio. In Entrambi/sconosciuto, inferenza cloud debole senza balance non sostituisce quota Copilot disponibile. Selezionare chat locale preserva piano cloud salvato.

**Fail-safe visibilità status bar (0.2.10):** id/name stabili, placeholder immediato `🟢 🤖 Copilot Credits` in attivazione prima di DB/refresh e aggiornamento protetto. In caso di errore l'item resta visibile come `⚪ 🤖 Copilot Credits n/d` con tooltip sanitizzato. Se non lo vedi: click destro sulla status bar VS Code e riabilita **Copilot Credits**, poi `Developer: Reload Window`; il comando `Copilot Credits: apri dashboard` distingue attivazione estensione da item nascosto/overflow.

**Brand 60s Tech (0.2.10):** logo 60 vero come icona estensione e contenitore Activity Bar **60s Tech Credits** con azioni Dashboard/Impostazioni/Calendario/Aggiorna; hover Activity Bar mostra il nome. Il testo status bar VS Code non accetta PNG custom (solo codicon/emoji), quindi il logo non è nel testo compatto; hover status usa MarkdownString con logo SVG statico data URI, titolo testuale **60s Tech Credits** come fallback, poi dettagli AI/completions.

**Provider chat corrente + calendario oggi (0.2.11):** memorie globali stale Ollama da participant/manuale/ultimo usato non vincono più su una chat diversa o sconosciuta. Le associazioni valgono solo per la tab chat identificata; il participant scade dopo 30 minuti sulla stessa tab (2 minuti senza tab), il manuale Copilot per la chat corrente persiste, **Automatico** pulisce lo stato stale di quella chat e **Copilot Credits: reset associazioni provider chat** azzera tutte le associazioni. Modalità provider Copilot forza Copilot; Entrambi/sconosciuto con quota Copilot disponibile usa default Copilot, mai `Ollama Pro n/d` stale. Ollama esplicito recente/manuale sulla stessa chat resta Ollama. Apertura calendario/dashboard forza refresh quota e ogni refresh/update status ri-renderizza calendario/dashboard aperti senza chiuderli o perdere vista/mese calendario. Consumo calendario di oggi = delta remaining dall'ultimo snapshot del giorno precedente nel timezone configurato (Free: bucket chat vivo). Senza baseline, il primo snapshot di oggi è il punto di partenza: cali successivi mostrati come `≥` stimati rilevati e crediti già usati prima del primo snapshot mostrati separatamente come non attribuiti, invece di uno zero secco fuorviante (es. primo snapshot 192/200, poi 190: `≥2` rilevati oggi + `8` non attribuiti prima del primo snapshot). SQLite daily usa MAX: uno zero non sovrascrive un delta noto.



Free compatto: segmenti 🤖 AI e ⌨ completions nello stesso item, cerchi 85/95 indipendenti e tooltip completo con rimasti. Free esteso: due item separati, AI con priorita' maggiore di completions. Quota modelli non dichiarata/snapshot assente = `n/d`, mai percentuale inventata. Data probabile esaurimento solo quando trend >100% e data calcolata prima del reset/scadenza piano; al reset o dopo, nessuna data.

## Guida principiante: ore lavorative, permesso e trend orario

Il calcolo primario è in **ore lavorative**, i giorni pesati sono vista secondaria.

- **Orario default dichiarato, modificabile**: lavoro `09:00-18:00`, pausa `13:00-14:00`, quindi giornata **8 ore**. Non è assunto universale: cambia `workStartTime`, `workEndTime`, `lunchStartTime`, `lunchEndTime` nelle impostazioni guidate o Settings. Fine deve essere dopo inizio; pausa vuota = nessuna pausa. Ore giornata derivata da orario meno pausa, oppure override dichiarato `workdayHours`.
- **Periodo parziale**: acquisto 10 gennaio, reset 1 febbraio. Giorni lavorativi 15, ore periodo 15 × 8 = **120 ore**. Piano Pro 1.500 crediti: budget **12,50 crediti/ora**. Mese pieno sarebbe 21 × 8 = 168 ore e 8,93 crediti/ora.
- **Permesso a ore**: qualsiasi valore 0..giornata standard, intero o decimale: permesso 1h lascia 7h, 2h lascia 6h, 4h lascia 4h (mezza giornata, peso 0,5). Se nel periodo parziale c'è un permesso 4h, ore periodo 120 − 4 = **116 ore**, budget 1.500 ÷ 116 = **12,93 crediti/ora**. Permesso 2h = 6 ore lavorabili, 8h = 0. Ore invalide fuori 0..giornata standard rifiutate. Vecchie marcature permesso senza ore = giornata intera dichiarata.
- **Calendario anytime e override giorno**: ogni giorno del mese corrente è modificabile, anche passato/futuro: festività/ferie peso 0, permesso ore, oppure orario singolo giorno inizio/fine/pausa diverso dal default ereditato. Esempio giorno 09:00-15:00 pausa 13:00-14:00 = 5 ore, meno permesso 2h = **3 ore lavorabili**. Undo, reset giorno/mese e storico marcature; ricalcolo immediato.
- **Crediti/ora budget e media reale**: budget = crediti piano ÷ ore periodo. Media reale = crediti usati ÷ ore lavorative effettivamente trascorse. Esempio usati 930 dopo 63 ore trascorse: media **14,76 crediti/ora**, trend = 14,76 × 120 ore ≈ **1.771 crediti**.
- **Trend orario reale**: a ogni refresh usa le ore trascorse oggi secondo orario e pausa, non giornata intera. Alle 12:00 con 09:00-18:00 pausa 13:00-14:00 sono trascorse 3 ore su 8. Grafico andamento orario da snapshot refresh e media mobile ultime ore lavorative dichiarate. Fuori orario trend fermo salvo consumo reale registrato.
- **Tabella consumi giorno**: dashboard e Modelli e task mostrano ogni giorno tipo, ore lavorabili, crediti consumati, % budget del giorno e fonte snapshot/CSV; giorni senza snapshot assenti dichiarati.
- **Data esaurimento**: mostrata solo se trend oltre 100% **e** data calcolata prima del reset/scadenza piano. Se cade al reset o dopo, vedi proiezione normale ma nessuna data/allarme esaurimento.

## Ollama, provider chat corrente e autocompletamento separato

Provider selezionabile **Copilot / Ollama / Entrambi**. Ollama ufficiale: `GET https://ollama.com/api/balance` e `GET https://ollama.com/api/usage?range=30d&group_by=model` con Bearer API key; nuovo usage può apparire in ritardo, rate limit 10 richieste/minuto. **API key solo VS Code SecretStorage**: comando «imposta API key Ollama», mai settings, log, SQLite o globalState. Piani in `plans.json` aggiornabile: Pay as you go 0 $ a token, Pro 20 $/mese o 200 $/anno con 60 $ crediti uso/mese, Max 100 $/mese con 300 $, locale illimitato con statistiche dichiarate. Reset crediti inclusi secondo periodo `/api/balance`, giorno inizio abbonamento anche annuale, non 1° del mese. Legacy sessione/settimana percentuali residue mostrate senza inventare allowance. Pay as you go senza `ollamaBudgetUsd`: spesa/saldo acquistato, nessuna percentuale inventata.

Status compatta: **🤖 chat/AI** e **⌨ completions** sono due segmenti nello stesso item, cerchi/trend 📈 indipendenti e tooltip unico completo. Esempi: chat Ollama Pro + completions Copilot Free; chat Copilot Pro + completions Ollama locale ∞. Clicca item combinato e scegli provider chat o provider completions dal menu; ambito completions globale/workspace, non per singola chat. Formato esteso separa gli item e nasconde selettore salvo attivazione esplicita. VS Code status bar non ha dropdown nativo: QuickPick ancorato al comando, dichiarato.

Più chat: associazione per tab chat attiva quando identificabile, switch Copilot↔Ollama aggiornando segmento AI compatto su cambio tab/editor. Limite API dichiarato: VS Code non espone id sessione chat generica, chat attiva generica o cambio modello picker; rilevamento reale solo richiesta al participant **Router 60s Tech** (`request.model`), altrimenti associazione manuale, ultimo usato o inferenza settings/modello, sempre etichettata, mai finta. Nel compatto nessun selettore/altro provider separato; in esteso selettore solo con `entrambi-uguali`.

Pacing ore lavorative/calendario/permessi, trend 📈 data solo se trend >100% e prima reset, task/modelli (API Ollama non fornisce task: Altro/Non classificato salvo tag manuale), guardrail separato, Router 60s Tech con modelli Ollama configurabili, storico SQLite schema v9 provider separato Copilot/Ollama. Mock test API, nessun account reale usato nei test.
![Dettaglio Ollama (dati di esempio)](images/ollama.png)

## Timezone e lingua (0.2.1)

Timezone IANA configurabile (`copilotCredits.timeZone`, vuoto = sistema, es. `Europe/Rome`): orario lavoro, calendario giorno locale, trend orario, esaurimento 📈 e **ore lavorative rimanenti fino al reset** in quel timezone con DST/ora legale. Reset Copilot 00:00 UTC = 01:00 Roma inverno / 02:00 ora legale; periodo Ollama balance convertito uguale. Dashboard/tooltip mostrano timezone, reset convertito e ore rimanenti. Lingua Italiano/English (`copilotCredits.language`: `auto` VS Code, `it`, `en`), date/numeri locale coerenti. Vedi [docs/Timezone-e-lingua.md](docs/Timezone-e-lingua.md).

**Vista calendario crediti (0.2.5):** dropdown Pianificazione / Crediti consumati / Entrambi. Ogni data mostra crediti e % budget giornaliero, verde ≤85%, arancio >85%, rosso >95%, assente dichiarato, completions Free separate, tooltip provider/task/fonte. Dati snapshot delta, CSV e SQLite, giorno locale nel timezone configurato.

![Calendario crediti](images/calendar-credits.png)
