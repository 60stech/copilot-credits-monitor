# Breakdown modelli/task e import CSV
L'endpoint quota fornisce solo il totale, NON il breakdown per modello/task. Fonti dichiarate: 1) snapshot locali periodici per la serie giornaliera reale; 2) import CSV del report usage GitHub (Get usage report) con parsing tollerante delle colonne modello/task/crediti; 3) eventuali stime da log locali sono marcate come stime, mai dati ufficiali. Comando: **Copilot Credits: importa CSV usage**.

## Rettangoli per modello
In dashboard ogni modello ha un rettangolo con colore distinto: lunghezza proporzionale ai crediti sul totale breakdown, valori crediti, % totale, % piano e righe/richieste. Dentro ogni rettangolo, i segmenti sono le tipologie di task di quel modello, larghezza proporzionale ai crediti del segmento e somma 100% del modello. Legenda task sopra i rettangoli; tooltip e testo sotto ogni rettangolo riportano segmento, crediti, % modello/totale e righe/richieste, anche per accessibilità. Senza breakdown importato, stato vuoto onesto: importa il CSV usage. Breakdown salvati da versioni vecchie senza matrice modello×task mostrano un unico segmento e chiedono reimport CSV per separare i task.

## Categorie task Christian

Default: Planning, Ricerche, Programmazione, Debug, Progettazione, Altro/Non classificato. Configurabili con `copilotCredits.taskCategories`; parole chiave aggiuntive `taskCategoryKeywords`; tag manuali prioritari `taskCategoryManualTags`. Priorità: tag manuale utente/sessione > categoria/tag CSV > euristica titolo sessione/comandi/task grezzo > Altro/Non classificato. Mai contenuto codice salvato. Dashboard: rettangoli per categoria segmentati per modello, toggle vista modelli segmentati per categoria, % non classificato e fonti classificazione. Correggi con «Copilot Credits: correggi categoria task»; reimporta CSV per ricalcolare breakdown già importato. SQLite schema v2+: `task_category`, `classification_source`, correzioni salvate solo come hash chiave.

La finestra dedicata **Modelli e task** si apre cliccando l’icona modelli in status bar. Rettangoli task segmentati per modello in scala crediti piano, statistiche giornaliere mese corrente, storico aggregato e Insights nella stessa finestra.
