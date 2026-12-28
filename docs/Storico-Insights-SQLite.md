# Storico, Insights e SQLite
Status bar minimale, click icona modelli apre Modelli e task dedicato; Free ⌨ apre Autocompletamento dedicato; menu/settings da navigazione/Palette. Storico in SQLite locale globalStorageUri (sql.js WASM, nessuna build nativa), file copilot-credits-monitor.sqlite. Mese corrente dettaglio giornaliero, mesi passati aggregati mensili (monthly_usage/monthly_breakdown), snapshot grezzi 7 giorni default, retention 13 mesi, dettaglio giornaliero mesi passati configurabile default 0. Storico dall'installazione salvo backfill CSV report con dedup hash. Export CSV/JSON, apri cartella dati, cancella storico con conferma. Nessun token/prompt/codice nel DB, account solo hash.
Insights: consigli con numero, etichetta dato/stima, simulazione risparmio modello economico con costi relativi dichiarati, giorni sopra budget, weekend, overage/inutilizzati previsti; contesto/cache solo con dati token reali.

Statistiche giornaliere mese corrente, storico mesi passati aggregati con confronto e Insights sono anche nella finestra dedicata **Modelli e task** dal click icona modelli.

Insights contesto: risparmio stimato dichiarato per preset contesto e, con colonne token CSV input/output/cache, contesto medio reale input+cache, cache media e massimo; senza token, cosa manca dichiarato.
