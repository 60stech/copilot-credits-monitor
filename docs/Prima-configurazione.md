# Prima configurazione
Piano default **Auto** rilevato dall'account GitHub (Free incluso); Palette comandi → **Copilot Credits: imposta piano** solo per override manuale. Router 0.3.0: comando **Copilot Credits: piano router modelli** genera i tre agenti cloud Lightweight/Versatile/Powerful calibrati sul piano (Free/Student: Auto only, nessun nome modello forzato; nessun modello locale), con diff/conferma/backup/rollback. Override livelli in `copilotCredits.routerTierModels`; chiavi 0.2.x `routerEconomyModel`/`routerPremiumModel` migrano da sole e restano per rollback. Catalogo modelli bundled, remoto opzionale disattivabile con `remotePlansEnabled: false`. Dettaglio: [Router multi-modello](Router-multi-modello.md). Settings → Copilot Credits Monitor: `workdays` default [1,2,3,4,5] lun-ven, `holidays` date YYYY-MM-DD da escludere, `creditsOverride` per budget personale/pool, soglie cerchio `warnAtPercent`/`alertAtPercent` default 85/95 (arancione sopra 85, rosso sopra 95, metrica peggiore tra attuale e trend; rosso deve essere maggiore di arancione), `refreshMinutes`. Status bar in basso a destra; click icona modelli apre Modelli e task; Free ⌨ apre Autocompletamento.

Acquisto a mese iniziato: imposta `periodStartDate` (data acquisto) nelle impostazioni guidate per il periodo parziale fino al reset. Calendario festività/ferie/permessi dalle impostazioni guidate: marcature salvate in settings/SQLite, crediti giornalieri ridistribuiti subito.

Orario lavoro default dichiarato 09:00-18:00, pausa 13:00-14:00, giornata 8h: modificabile nelle impostazioni guidate, anche override per singolo giorno nel calendario. Permesso si indica in ore.

## Timezone e lingua

Impostazioni guidate: scegli timezone IANA (vuoto=sistema, es. Europe/Rome) e lingua Italiano/English (auto=VS Code). Vedi [Timezone-e-lingua.md](Timezone-e-lingua.md).
