## 0.2.11 — 2026-12-28

- Fix chat Copilot mostrata come **Ollama Pro**: participant/manuale/ultimo usato globali stale non vincono più su chat diversa/sconosciuta. Associazioni solo tab chat identificata; participant scade 30 minuti stessa tab (2 minuti senza tab); manuale Copilot chat corrente persiste; Automatico pulisce stale della chat; nuovo comando/menu **Reset associazioni provider**. Modalità Copilot forza Copilot; Entrambi/sconosciuto con quota Copilot disponibile default Copilot. Ollama esplicito recente/manuale stessa chat resta Ollama.
- Fix calendario consumo oggi sempre 0: apertura calendario/dashboard forza refresh quota; ogni refresh/update status ri-renderizza pannelli aperti senza chiuderli o perdere vista/mese. Oggi = delta remaining da ultimo snapshot giorno precedente nel timezone configurato (Free bucket chat). Senza baseline: primo snapshot oggi come partenza, delta successivi `≥` stimati e crediti pre-snapshot separati come **non attribuiti prima del primo snapshot** (192/200 poi 190 = `≥2` oggi + `8` non attribuiti). SQLite daily MAX: zero non sovrascrive delta noto.

## 0.2.10 — 2026-12-28
- Icona **60s Tech** vera come icona estensione (`media/icon.png`, logo 60) e contenitore Activity Bar **60s Tech Credits** (`media/activity.svg`) con vista Azioni: Dashboard, Impostazioni, Calendario, Aggiorna quota; hover Activity Bar mostra il nome. Limite VS Code: testo status bar non accetta PNG custom, solo codicon/emoji, quindi logo non è nel testo compatto; hover status bar usa `MarkdownString` con logo SVG statico data URI + titolo testuale **60s Tech Credits** e dettagli AI/completions escapati.
- Compatto davvero corto, budget massimo **48 caratteri visibili**, per evitare che l'item compaia all'avvio e sparisca in overflow quando il testo si allunga dopo refresh: es. `🟢🤖Free 4% 8/200↗12 · 🟠⌨62% 1240/2000↗88`, Ollama locale + Copilot `🟢🤖Ollama∞ · 🟠⌨Free 88% 1760/2000↗94`. Due cerchi, percentuale, usati/totale e trend restano; provider completi/data esaurimento restano nel tooltip e vengono abbreviati/omessi nel testo solo se serve rispettare il budget.
- Fail-safe visibilità status bar: item con **id/name stabili**, placeholder immediato `🟢 🤖 Copilot Credits` mostrato in `activate` prima di DB/cache/refresh/calcoli e wrapper `try/catch` attorno all'aggiornamento compatto/esteso. In caso di errore resta visibile `⚪ 🤖 Copilot Credits n/d` con tooltip errore sanitizzato (niente token/chiavi/payload), invece di sparire silenziosamente.
- Troubleshooting: se l'item non si vede, click destro sulla status bar e riabilita **Copilot Credits**, poi `Developer: Reload Window`; comando `Copilot Credits: apri dashboard` distingue attivazione estensione da item nascosto/overflow.

## 0.2.9 — 2026-12-28
- Fix Ollama locale mostrato come **Ollama Pro budget n/d**: segmento AI compatto/esteso distingue sempre `ollama-local` da `ollama-cloud`. Chat locale corrente mostra `🟢 🤖 Ollama locale ∞` anche con `ollamaPlan=pro`; esempio `🟢 🤖 Ollama locale ∞ · 🟠 ⌨ Copilot Free 88% 1760/2000 ↗94%`.
- Ollama cloud esplicito senza API key/balance mostra n/d dichiarato (`⚪ 🤖 Ollama Pro n/d`) mantenendo sempre segmento completions e secondo cerchio indipendente, anche in formato esteso.
- Provider Entrambi/sconosciuto: inferenza cloud debole senza balance non sostituisce quota Copilot disponibile con Ollama Pro n/d. Selezionare chat Ollama locale preserva piano cloud salvato; riselezionare cloud lo ripristina.

## 0.2.8 — 2026-12-28
- Fix overflow status bar: formato default ora **compatto intelligente** con **un solo item combinato AI+completions**, niente selettore provider/completions/Ollama separati visibili. Esempi: Free `🟢 🤖 Free 4% 8/200 ↗12% · 🟠 ⌨ 88% 1760/2000 ↗94%`, Pro `🟢 🤖 Pro 62% 930/1500 ↗88% · 🟢 ⌨ ∞`, provider diversi `🟢 🤖 Ollama Pro 42% $25.20/$60.00 ↗70% · 🟠 ⌨ Copilot Free 88% 1760/2000 ↗94%`.
- **Due cerchi indipendenti** anche nel combinato: colore AI e colore completions calcolati separatamente con soglie 85/95 su max(percentuale attuale, trend). Rimasti completions, oggi, provider/modello completi, fonti/reset nel tooltip completo. Click item principale: menu Dashboard, seleziona provider chat, seleziona provider completions, impostazioni, refresh.
- Formato **esteso** resta opzionale con item separati, priorita' adiacenti main 1000 > completions 999 > Ollama 998 > selettore 997; selettore nascosto salvo `currentChatProviderDisplay=entrambi-uguali`, completions pagato illimitato separato solo con `showCompletionsStatusBar`, niente richiami duplicati che riaccendono item nascosti.

## 0.2.7 — 2026-12-28
- Status bar AI principale/Free mostra crediti o richieste usati/totale quando entitlement noto: es. `🤖 Copilot Free 4% · 8/200 usati · trend 12%`, Pro `62% · 930/1500 usati · trend 88%`; compatto altro provider incluso. Entitlement assente/illimitato: nessun valore inventato.
- Completions obbligatoriamente percentuale + usati/totale + rimasti + trend quando noti: es. `⌨ Copilot Free · completions 62% · 1240/2000 usati · 760 rimasti · trend 88%`, anche formato compatto. Ollama cloud AI/completions mostra `$ usati/$ totale` e rimasti in completions.

## 0.2.6 — 2026-12-28
- Fix piano Free mostrato come Pro: `copilotCredits.plan` default `auto`, rilevamento da `access_type_sku`/`copilot_plan` account GitHub (`free_limited_copilot` → Free; `copilot_plan: individual` ambiguo non diventa Pro), fallback prudente Free se premium assente + chat ≤200 + completions 2000. Piano manuale diverso da `auto` rispettato; label AI/completions/dashboard usano piano effettivo.
- Status bar AI sempre percentuale mese + trend/proiezione fine mese, anche formato compatto e indicatore compatto altro provider: es. `🤖 Copilot Free 4% · trend 12%`, completions separato `⌨ Copilot Free · completions … · trend …`. Selettore chat corrente solo provider+piano per evitare duplicazioni/troncamenti; click/menu invariati.

## 0.2.5 — 2026-12-28
- Router 60s Tech visibile nella selezione agenti: prompt una tantum e comando «installa Router 60s Tech nella selezione agenti» scrivono con conferma/backup `~/.copilot/agents/router-60s-tech.agent.md` per tutti i workspace; poi nuova Copilot Chat → selettore agente → Router 60s Tech. Participant `@router60stech` resta alternativa.

## 0.2.4 — 2026-12-28
- Calendario: cliccare di nuovo un giorno già marcato con lo stesso tipo (es. Vacation/Ferie) lo riporta a Workday/Giorno lavorativo. Resta possibile selezionare Giorno lavorativo e cliccare il giorno.

## 0.2.3 — 2026-12-28
- Fix bug “exhausted” con piano usato solo al 4%: nei piani AI Credits il bucket vivo può essere `chat`, mentre `premium_interactions` arriva `has_quota:false`, entitlement/remaining 0. Il plugin ora sceglie il bucket con quota reale, usa `quota_remaining` preciso e fallback `percent_remaining`, completions resta separato.

## 0.2.2 — 2026-12-28
- Calendario dropdown Pianificazione/Crediti consumati/Entrambi, crediti data e % budget colore 85/95, assente, completions Free, tooltip provider/task/fonte snapshot/CSV/SQLite, IT/EN timezone.

## 0.2.1 — 2026-12-28
- Timezone IANA configurabile (`copilotCredits.timeZone`, vuoto=sistema): orario/calendario giorno locale/trend/esaurimento nel timezone con DST, reset Copilot UTC e periodo Ollama convertiti, ore lavorative rimanenti fino al reset in dashboard/tooltip. Lingua Italiano/English (`copilotCredits.language` auto/it/en), date/numeri locale coerenti.

## 0.2.0 — 2026-12-28
- Ollama Pro/Max/Pay as you go/locale, API ufficiali balance/usage, SecretStorage, reset periodo abbonamento, provider Copilot/Ollama/Entrambi, status 🤖 chat e ⌨ completions separati provider+piano, dropdown QuickPick separati, associazione chat/switch, limite API VS Code dichiarato, SQLite v9 provider separato, mock test.

- Ottimizzazione contesto chat Router 60s Tech/settings: preset Risparmio/Bilanciato/Qualità, riassunto sessione, file rilevanti solo, niente intero repo, limiti file/righe/token per task, contesto stabile prima del variabile, nuova chat a cambio task, compaction decisioni/file/errori, esclusioni grandi/binari/generati proposte `.copilotignore` con diff/conferma/backup/rollback e avviso non ufficiale GitHub, dashboard/Insights risparmio stimato dichiarato e contesto medio da token CSV reali. Icona 📈 prima data esaurimento solo quando data compare (trend >100 e prima reset), anche completions Free, status bar/dashboard/finestre/tooltip.
# Changelog

- Ripristino Router 60s Tech predefinito/originale di installazione: comando, pulsante dashboard e voce impostazioni guidate/menu rapido; template versionato `templates/router-60s-tech.default.json` incluso nel VSIX, anteprima diff, conferma, backup versione corrente, sole sezioni gestite ripristinate, modifiche utente fuori marcatori preservate, rollback annulla ripristino, log SQLite v8.

- Periodo parziale da `periodStartDate` (acquisto 10 gen, reset 1 feb: crediti pieni sui soli giorni lavorativi fino al reset), media crediti/giorno lavorativo con formula trend trasparente e media calendario distinta, tabella crediti consumati ogni giorno con weekend/festività/fonte snapshot delta o CSV e assenti dichiarati, calendario settings cliccabile festività/ferie/permessi con salvataggio settings/SQLite, ridistribuzione immediata e precompilazione mese successivo su conferma.
## 0.1.0 — 2026-12-28
- Data probabile di esaurimento crediti solo quando trend fine mese >100% e data calcolata prima di reset/scadenza piano (uguale/successiva: nessun trend/data di esaurimento, proiezione normale visibile): data/ora locale stimata in tooltip, dashboard e Modelli e task, data breve configurabile in status bar; stessa logica per completions Free in icona ⌨/tooltip, dashboard e Autocompletamento. Trend ≤100% nessuna data, già esaurito dichiarato.
- Click icona modelli apre finestra dedicata Modelli e task (task, rettangoli in scala piano, giornaliero mese corrente, storico aggregato, Insights); click ⌨ Free apre Autocompletamento dedicato. Command separati e navigazione finestre.
- Cerchio colore status bar/dashboard dalla metrica peggiore tra % attuale e trend fine mese: verde fino a 85%, arancione sopra 85%, rosso sopra 95%, soglie configurabili validate. Immagine status bar ingrandita leggibile da telefono. Dashboard con rettangoli per modello segmentati per tipologia task, legenda e valori accessibili.
- Prima versione: status bar mese/oggi, dashboard pacing giorni lavorativi, proiezione, budget ricalcolato, sezione completions/chat, breakdown modelli/task da CSV usage, config remota plans.json con fallback, snapshot locali giornalieri.
- Categorie task Planning/Ricerche/Programmazione/Debug/Progettazione/Altro con classificazione trasparente, rettangoli task×modello e toggle modelli×task, SQLite task_category.
- Guardrail soft-lock 100/110/120 con sblocco esplicito/log/reset, auto-calibratura costi medi e tetti suggeriti.
- Piano di router 60s Tech: profilo selezionabile Router 60s Tech, preset, diff/conferma/backup/rollback, sezione gestita.

Free: due icone separate in status bar, 🤖 modelli/chat e ⌨ completions, colori 85/95 indipendenti, tooltip separati, click 🤖 apre Modelli e task dedicato, click ⌨ apre Autocompletamento dedicato. Quota modelli non dichiarata/snapshot assente = `n/d`, mai percentuale inventata. Piani pagati: completions illimitato nascosto salvo `copilotCredits.showCompletionsStatusBar`.

- Calcolo primario in ore lavorative: orario esplicito 09:00-18:00 pausa 13:00-14:00 default modificabile, permesso a ore (4h/8 mezza giornata), calendario anytime con override orario singolo giorno, crediti/ora budget/media, trend orario reale da snapshot refresh, tabella ore/crediti giorno, guida principiante con esempi numerici.
