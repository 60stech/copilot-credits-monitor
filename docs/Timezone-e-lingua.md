# Timezone e lingua / Timezone and language

![Calendario timezone](../images/calendar.png)
![Settings timezone lingua](../images/settings.png)

## Italiano

- **Timezone IANA configurabile**: impostazioni guidate → *Timezone IANA ore/reset*, oppure setting `copilotCredits.timeZone` (es. `Europe/Rome`). Vuoto = timezone di sistema; invalido = sistema, dichiarato in dashboard/tooltip.
- Orario lavoro, pausa, calendario (giorno locale), trend orario e data/ora esaurimento 📈 sono nel timezone scelto, con **DST/ora legale** automatica.
- **Reset Copilot**: 00:00 UTC il 1° del mese = **01:00 Europe/Rome in inverno, 02:00 con ora legale**. Dashboard e tooltip status bar mostrano timezone, reset convertito, **ore lavorative rimanenti fino al reset** (segmenti orario/pausa/permessi/festività, cap al reset anche a metà giornata) e ore di calendario.
- **Reset Ollama**: periodo da `/api/balance` convertito nello stesso timezone; ore rimanenti calcolate fino a quell'istante.
- Esempio: 28/12/2026 14:17 Europe/Rome, orario 9–18 pausa 13–14, reset 1/1/2027 01:00 Roma → restano 3,7h il 28 + 8h il 29, 30, 31 = **27,7 ore lavorative**.
- **Lingua Italiano/English**: impostazioni guidate → *Lingua interfaccia*, oppure `copilotCredits.language`: `auto` (default, lingua VS Code: inglese → English, altrimenti Italiano), `it`, `en`. Status bar, dashboard, settings guidate, calendario e notifiche principali tradotti; date/numeri nel locale coerente (`it-IT` / `en-GB`) e nel timezone scelto.

## English

- **Configurable IANA timezone**: guided settings → *Timezone*, or `copilotCredits.timeZone` (e.g. `Europe/Rome`). Empty = system timezone; invalid = system, declared in dashboard/tooltip.
- Work schedule, lunch break, calendar (local day), hourly trend and exhaustion date/time 📈 use the chosen timezone, with automatic **DST**.
- **Copilot reset**: 00:00 UTC on the 1st = **01:00 Europe/Rome in winter, 02:00 in daylight saving**. Dashboard and status-bar tooltip show timezone, converted reset, **work hours remaining until reset** (schedule/break/leave/holiday segments, capped at reset even mid-day) and calendar hours.
- **Ollama reset**: `/api/balance` period converted to the same timezone.
- **Italiano/English language**: `copilotCredits.language`: `auto` (default, VS Code language), `it`, `en`. Status bar, dashboard, guided settings, calendar and main notifications translated; locale-aware dates/numbers (`it-IT` / `en-GB`) in the chosen timezone.
