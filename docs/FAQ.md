# Problemi comuni / FAQ
**Status bar vuota / trattino:** nessuna sessione GitHub in VS Code o endpoint quota cambiato. Accedi a GitHub in VS Code, poi **Copilot Credits: aggiorna**.
**Percentuale diversa dal sito GitHub:** l'entitlement account vince; controlla override e piano impostato, e la fonte limiti mostrata in dashboard.
**Oggi % assente:** servono snapshot locali del giorno; si costruisce con i refresh.
**Breakdown modelli:** da 0.2.12 si calcola durante il lavoro: ogni delta crediti tra refresh viene attribuito in stima dichiarata a modello/task correnti noti (sconosciuto = Non classificato) e Modelli e task si aggiorna live. Ufficiale: sync automatico endpoint GitHub AI usage o CSV manuale.
**Completions illimitato:** normale nei piani pagati, fuori meter.
**Cerchio rosso ma % mese bassa:** il colore usa anche il trend fine mese; tooltip e dashboard dicono la metrica determinante. Verde fino a 85%, arancione sopra 85%, rosso sopra 95% sulla peggiore tra attuale e trend.
**Rettangoli modello vuoti:** lavora e fai refresh quota: il delta viene attribuito in stima; senza delta/modello noto resta Non classificato, mai inventato.


## Perché calendario oggi è ≥0,0 ma status dice 11,1 usati?
Gli 11,1 sono usati nel mese prima del primo snapshot/baseline: il plugin non sa a quali giorni appartengono. Calendario mostra coerenza: usati mese 11,1, rilevati oggi, non attribuiti = usati − attribuito noto, decimali preservati, ricalcolo a ogni refresh. Default **Giorni lavorati senza dato**: gli 11,1 vengono ripartiti sui giorni lavorativi trascorsi senza dato, pesati per ore lavorabili (weekend/festivi/ferie esclusi, permessi proporzionali), celle `stimato · dato assente`, somma esatta 11,1. Selettore in calendario o impostazione `copilotCredits.unattributedAttributionMode`: **Data installazione** mette tutto stimato al primo snapshot/installazione; **Oggi** mette tutto a oggi. Pulsante **Attribuisci a oggi** chiede conferma, marca stimato/manuale persistente SQLite/globalState; **Annulla attribuzione** torna alla ripartizione. Dati reali API/CSV/snapshot sostituiscono le stime.

## Il plugin può scaricare CSV/dati ufficiali in automatico?
Sì, prova il sync ufficiale: `GET /users/{username}/settings/billing/ai_credit/usage?year&month` con header `X-GitHub-Api-Version: 2026-03-10`, username da `/user`, prima con sessione GitHub VS Code. Se permesso insufficiente (403), comando **Copilot Credits: imposta PAT GitHub (Plan read, SecretStorage)**: crea fine-grained PAT con permesso account **Plan (read)** soltanto e incollalo nel box VS Code; salvato solo in SecretStorage, mai settings/log/SQLite/chat. Sync periodico default ogni 6 ore (`officialSyncEnabled`/`officialSyncHours`) o manuale **Copilot Credits: sincronizza dati ufficiali GitHub AI usage**. Dati ufficiali per giorno/mese sostituiscono stime/CSV delle date coperte senza doppio conteggio. Limite: endpoint utente solo per Copilot pagato personalmente; Free, licenza org/enterprise, vuoto o 403 vengono dichiarati e resta fallback stima delta + CSV manuale.

## Come scarico il CSV ufficiale GitHub?
GitHub **Settings > Billing > AI usage > Get usage report**, scegli periodo **max 31 giorni**, **Email me the report**: arriva email con link download valido **24h**. Scarica il CSV e in Modelli e task premi **Importa CSV** (o comando **Copilot Credits: importa CSV usage**). L'import sostituisce le stime delta delle date coperte, senza duplicare il totale. Se la pagina **AI usage** è assente per Free/piano non personale, non è un errore del plugin: usa la stima delta automatica durante il lavoro.

## Il guardrail blocca davvero Copilot?
No. È un soft-lock volontario: avviso, stato bloccato e sblocco esplicito. Un'estensione VS Code non può vietare richieste Copilot né cambiare modello automaticamente.

## Come seleziono Router 60s Tech?
Se non lo vedi: comando **«Copilot Credits: installa Router 60s Tech nella selezione agenti»** (conferma, backup se esiste, scrive `~/.copilot/agents/router-60s-tech.agent.md`), poi apri una **nuova** Copilot Chat, selettore agente, scegli **Router 60s Tech**. Alternativa workspace: «Copilot Credits: piano router modelli». Participant chat: `@router60stech`.

## Router 0.3.0: perché su Free non vedo nomi modello? E i modelli locali?
Perché Free/Student è **Auto model selection only**: forzare nomi modello sarebbe una falsa promessa, quindi il generatore omette `model:` nominativo e il diff lo spiega; ottimizzi contesto, pacing, tetti e costo per task riuscito. Da Pro in su trovi la matrice Lightweight/Versatile/Powerful calibrata sul piano (Pro senza Opus/Fable/Sol/Astra/Carbon non inclusi; Business/Enterprise salvo policy admin/retention; legacy a premium requests). **Nessun modello locale entra nel router**: solo Copilot cloud e, se lo selezioni tu, Ollama cloud separato con budget proprio. Tre agenti per livello più entry Router, handoff confermato da te, niente routing automatico per richiesta. Catalogo bundled + remoto opzionale validato con fallback, disattivabile con `remotePlansEnabled: false`; migrazione settings 0.2.x automatica con rollback. Dettaglio e checklist verifica Free: [Router multi-modello](Router-multi-modello.md).

## Come ripristino il Router 60s Tech predefinito/originale?
Comando «Copilot Credits: ripristina Router 60s Tech predefinito» (anche pulsante dashboard e impostazioni guidate): anteprima diff, conferma, backup versione corrente, ripristino sole sezioni gestite dal template versionato incluso nel VSIX, modifiche fuori marcatori preservate. Annulla con «Copilot Credits: rollback piano router».

Status bar default **compatto intelligente**: un solo item combinato AI+completions, senza selettore/completions/Ollama separati che possano causare overflow. Esempio Free `🟢🤖Free 4% 8/200↗12 · 🟠⌨88% 1760/2000↗94`; Pro `🟢🤖Pro 62% 930/1500↗88 · 🟢⌨∞`. **Due cerchi indipendenti**: colore AI e colore completions calcolati separatamente con soglie 85/95 su max(percentuale attuale, trend). Rimasti completions, oggi, provider/modello completi, fonti e reset sono nel tooltip completo. Click item: menu Dashboard, seleziona provider chat, seleziona provider completions, impostazioni, refresh. Provider diversi restano essenziali nel testo, es. `🟢🤖Ollama 42% 25/60↗70 · 🟠⌨Free 88% 1760/2000↗94`. Formato **esteso** opzionale (`copilotCredits.statusBarFormat=esteso`): item separati AI/completions, priorita' adiacenti main 1000 > completions 999 > Ollama 998 > selettore 997, selettore nascosto salvo `currentChatProviderDisplay=entrambi-uguali`; completions pagato illimitato separato solo con `showCompletionsStatusBar`. Piano default `auto` rilevato da account GitHub; entitlement assente/illimitato: nessun usati/totale inventato.

Free compatto: segmenti 🤖 AI e ⌨ completions nello stesso item, cerchi 85/95 indipendenti e tooltip completo con rimasti. Free esteso: due item separati, AI con priorita' maggiore di completions. Quota modelli non dichiarata/snapshot assente = `n/d`, mai percentuale inventata. Data probabile esaurimento solo quando trend >100% e data calcolata prima del reset/scadenza piano; al reset o dopo, nessuna data.

**Dove vedo task, storico e Insights?** Clicca item combinato in status bar → **Dashboard** oppure **Modelli e task** / **Autocompletamento** dal menu. Nello stesso menu selezioni provider chat, provider completions, impostazioni e refresh.

**Comprato il 10 gennaio, reset 1 febbraio?** I crediti pieni si dividono sulle sole giornate fino al reset se imposti `periodStartDate`: Pro 1.500/15 giorni lavorativi = 100/giorno. Senza data inizio il plugin usa il mese pieno e lo dichiara.

**Ferie o permesso a metà mese?** Calendario nelle impostazioni guidate: marca i giorni, budget e media si ridistribuiscono subito.

**Permesso 4 ore?** Su giornata 8h è mezza giornata lavorabile: ore periodo ridotte di 4, budget crediti/ora ricalcolato subito. Orario default 09:00-18:00 pausa 13:00-14:00 modificabile.

## Come ottimizzo il contesto chat?

Impostazioni guidate → «Ottimizzazione contesto chat» oppure comando piano router: scegli preset Risparmio/Bilanciato/Qualità, guarda anteprima diff, conferma. Il Router 60s Tech userà file rilevanti, limiti token per task, riassunto/compaction e nuova chat a cambio task. Le esclusioni `.copilotignore` sono proposte con backup/rollback ma non sono controllo ufficiale GitHub.

## Perché vedo 📈 prima della data esaurimento?

È l'icona trend: compare solo quando compare la data, trend >100% e data prima del reset, anche completions Free: `📈 gg/mm`.

- [Ollama, provider chat corrente e autocompletamento separato](Ollama-e-provider.md)

**Timezone e lingua?** `copilotCredits.timeZone` IANA vuoto=sistema (Europe/Rome: reset Copilot 01:00 inverno/02:00 ora legale, ore lavorative rimanenti fino al reset in dashboard/tooltip); `copilotCredits.language` auto/it/en. [Dettagli](Timezone-e-lingua.md).


## Perché vedo Ollama Pro budget n/d se uso Ollama locale?
Dalla **0.2.9** non deve succedere: chat Ollama locale corrente mostra `🟢 🤖 Ollama locale ∞` anche se `ollamaPlan=pro`, perché locale e cloud sono provider distinti e selezionare la chat locale preserva il piano cloud salvato. `⚪ 🤖 Ollama Pro n/d` compare solo per chat Ollama cloud esplicita senza API key/balance/budget; in quel caso il segmento completions con secondo cerchio resta visibile. In Entrambi, se il provider chat è sconosciuto o inferito debolmente come cloud senza balance e la quota Copilot è disponibile, la status resta su Copilot invece di sostituirla con Ollama Pro n/d.


## Non vedo più la status bar Copilot Credits, cosa faccio?
Dalla **0.2.10** l'estensione mostra subito in attivazione il placeholder `🟢 🤖 Copilot Credits` (id/name stabili) prima di DB/refresh, e se l'aggiornamento compatto/esteso fallisce lascia visibile `⚪ 🤖 Copilot Credits n/d` con errore sanitizzato nel tooltip. Se comunque non vedi l'item:

1. **Click destro sulla status bar** di VS Code e riabilita **Copilot Credits** (VS Code può ricordare item nascosti o nasconderli in overflow).
2. `Ctrl+Shift+P` → **Developer: Reload Window**.
3. `Ctrl+Shift+P` → **Copilot Credits: apri dashboard**: se la dashboard si apre, l'estensione è attiva e il problema è visibilità/overflow dell'item; se il comando manca o fallisce, controlla che l'estensione sia installata/abilitata e ricarica la finestra.


## Dove vedo icona/logo 60s Tech?
Il logo 60 è icona dell'estensione e contenitore **60s Tech Credits** nella Activity Bar (hover col nome, vista Azioni con Dashboard/Impostazioni/Calendario/Aggiorna quota). Nel testo status bar VS Code non si può inserire un PNG custom: sono ammessi solo codicon/emoji, quindi il compatto resta testuale per non sparire in overflow. Passando il mouse sulla status bar, hover Markdown mostra logo 60s Tech statico, titolo **60s Tech Credits** e dettagli AI/completions.


## La chat usa Copilot ma la status bar dice Ollama Pro, cosa faccio?
Dalla **0.2.11** non deve succedere per memorie stale: participant/manuale/ultimo usato Ollama di un'altra chat vengono ignorati, il participant scade (30 minuti stessa tab, 2 minuti senza tab identificabile), modalità Copilot forza Copilot ed Entrambi/sconosciuto con quota Copilot disponibile resta su Copilot. Se hai associato manualmente quella chat a Ollama, seleziona **Copilot** per la chat corrente oppure **Automatico chat corrente**; per azzerare tutto usa **Copilot Credits: reset associazioni provider chat**. Ollama esplicito recente/manuale sulla stessa chat continua a mostrare Ollama.

## Perché il calendario segna 0 crediti oggi se ho già usato crediti?
Dalla **0.2.11** apertura calendario/dashboard forza refresh quota e i pannelli aperti si aggiornano a ogni refresh insieme alla status bar, senza perdere vista/mese. Il consumo di oggi è il calo di `remaining` dall'ultimo snapshot del giorno precedente nel timezone configurato (nel Free il bucket vivo è chat). Se manca la baseline perché il primo snapshot è di oggi, il calendario non inventa l'attribuzione: mostra il delta rilevato dal primo snapshot come `≥` stimato e separatamente i crediti già usati prima del primo snapshot come **non attribuiti**. Esempio Free 200: primo snapshot oggi remaining 192 e poi 190 = `≥2` rilevati oggi + `8` non attribuiti prima del primo snapshot; con snapshot ieri remaining 200 e oggi 192 = `8` oggi con baseline.
