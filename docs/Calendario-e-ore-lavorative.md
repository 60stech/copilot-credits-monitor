# Calendario e ore lavorative

![Calendario mese corrente con festività, ferie e permessi 1h, 2h e 4h (dati di esempio)](../images/calendar.png)

Il budget crediti non viene diviso per i giorni del calendario, ma per le **ore in cui lavori davvero**. Così weekend, festività, ferie e permessi non falsano media giornaliera, trend e previsione di esaurimento.

## Orario predefinito

- Inizio lavoro: **09:00**
- Pausa: **13:00–14:00**
- Fine lavoro: **18:00**
- Ore lavorabili al giorno: **8**

Puoi cambiare inizio, fine e pausa nelle impostazioni guidate. Esempio: 08:30–17:30 con pausa 13:00–14:00 dà sempre 8 ore; 09:00–17:00 con pausa di un'ora ne dà 7.

## Tipi di giorno nel calendario

Apri **Impostazioni guidate → Calendario mese corrente**, oppure il comando `Copilot Credits: calendario festività/ferie/permessi`. Seleziona un tipo, poi clicca i giorni. Puoi modificare il mese corrente in qualsiasi momento, anche giorni passati e futuri: budget, media, trend, guardrail e previsione esaurimento si ricalcolano subito.

| Tipo | Ore lavorabili | Quando usarlo |
|---|---:|---|
| Giorno lavorativo | orario completo, default 8h | giornata normale |
| Weekend / Non lavorativo | 0h | sabato, domenica o giorno libero |
| Festività | 0h | festa nazionale o locale |
| Ferie | 0h | giornata intera di ferie |
| Permesso | ore residue | permesso parziale, vedi sotto |

## Permesso a ore

Il permesso si indica in ore e si sottrae dalla giornata standard. Non è fisso a 4h: puoi inserire **qualsiasi valore da 0 alle ore della giornata**, intero o decimale (1h, 2h, 1,5h, 4h, 6h...). Nell'immagine:

- Permesso **1h** il 9 dicembre su giornata da 8h → restano **7h** lavorabili.
- Permesso **2h** il 14 dicembre → restano **6h** lavorabili.
- Permesso **4h** il 15 dicembre → restano **4h** lavorabili.
- Permesso **8h** → **0h**, come ferie.

## Orario diverso per un singolo giorno

Ogni giorno può avere inizio, fine e pausa diversi dal predefinito, senza cambiare gli altri giorni. Esempio: un giorno 09:00–15:00 con pausa 13:00–14:00 vale 5 ore; con permesso di 2 ore restano **3 ore lavorabili**. Undo, reset del singolo giorno, reset del mese e storico delle marcature sono disponibili; le marcature sono salvate nelle impostazioni e nel database SQLite locale.

## Esempio numerico completo (immagine sopra)

Dicembre 2026, dati di esempio dichiarati, piano Copilot Pro con **1.500 crediti**:

1. Giorni lunedì–venerdì nel mese: **23**.
2. Festività nei giorni feriali: 8 e 25 dicembre → **−2 giorni**.
3. Ferie: 24 e 31 dicembre → **−2 giorni**.
4. Giornate piene residue: 16 × 8h = **128h**.
5. Permessi: 1h il 9 (restano 7h), 2h il 14 (restano 6h), 4h il 15 (restano 4h) = **17h**.
6. Ore lavorabili totali: 128 + 17 = **145h**.
7. Budget: 1.500 ÷ 145 = **10,34 crediti/ora**, cioè **82,8 crediti** per giornata piena da 8h, **72,4** il giorno con permesso 1h, **62,1** con permesso 2h e **41,4** con permesso 4h.

Se aggiungi un giorno di ferie, le ore scendono e il budget per ora sale: gli stessi crediti si distribuiscono su meno ore. Se invece lavori un sabato e lo marchi lavorativo, le ore salgono e il budget per ora scende.

## Trend orario e previsione esaurimento

Durante la giornata il trend usa le ore lavorative **già trascorse** secondo il tuo orario, pausa esclusa: alle 12:00 con inizio 09:00 sono trascorse 3 ore, non mezza giornata. Fuori orario il trend resta fermo, salvo consumo reale registrato.

La data probabile di esaurimento compare con icona 📈 solo se il trend supera il 100% **e** la data stimata cade prima del reset del piano. Se il trend è entro il 100%, o la data cade dopo il reset, nessuna icona e nessun allarme: resta la normale proiezione di fine periodo.

## Periodo parziale

Se il piano parte a metà mese, il periodo va dalla data di inizio al reset successivo e le ore lavorabili sono solo quelle di quel tratto. Esempio: inizio 10 gennaio, reset 1 febbraio, 15 giorni lavorativi × 8h = 120h; con 1.500 crediti il budget è **12,50 crediti/ora**. La data di inizio si imposta nelle impostazioni; se non è nota, il plugin usa il mese intero e lo dichiara, senza inventare date.

## Mese successivo

Il pulsante di precompilazione propone weekend e festività italiane note del mese successivo solo dopo tua conferma. Le ferie e i permessi li aggiungi tu quando li conosci, anche a mese iniziato.

Vedi anche: [Dashboard e pacing](Dashboard-e-pacing.md) · [Prima configurazione](Prima-configurazione.md) · [Home wiki](Home.md)

## Timezone e lingua

Giorni del calendario = giorni locali nel timezone IANA scelto (`copilotCredits.timeZone`, vuoto=sistema, es. Europe/Rome), DST incluso. Ore lavorative rimanenti fino al reset calcolate sui segmenti orario/pausa/permessi nel timezone; reset Copilot 00:00 UTC = 01:00 Roma inverno, 02:00 ora legale. Lingua Italiano/English con `copilotCredits.language` auto/it/en. Dettagli: [Timezone-e-lingua.md](Timezone-e-lingua.md).

## Vista crediti consumati

Dropdown **Pianificazione / Crediti consumati / Entrambi**. Ogni data: crediti giorno, % budget giornaliero, colore verde ≤85%, arancio >85%, rosso >95%, dato assente dichiarato. Completions Free separate con propria %. Tooltip: provider, task/modello, fonte snapshot delta/CSV/SQLite, stimato se gap. Giorno locale nel timezone IANA, lingua Italiano/English, legenda solo **Permesso**.

![Calendario crediti](../images/calendar-credits.png)
