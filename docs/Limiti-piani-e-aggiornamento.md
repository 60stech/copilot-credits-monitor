# Limiti piani e aggiornamento automatico
Priorità: override manuale > entitlement account (endpoint quota) > config remota plans.json > valori bundled. plans.json è versionato nel repo con schemaVersion, updatedAt e URL fonte GitHub docs; fetch ogni 24h con ETag, timeout breve, validazione rigida, cache e fallback. Quando GitHub cambia un flex allotment aggiorniamo plans.json: ricevi i nuovi limiti senza reinstallare, con notifica vecchio → nuovo. Disattiva con `remotePlansEnabled: false`. Limite: JSON non firmato; cambio strutturale API = nuova release.
Piani dal 1/6/2026 (1 credito = 0,01 $, reset 1° UTC): Pro 1.500, Pro+ 7.000, Max 20.000, Business 1.900/utente pool, Enterprise 3.900/utente pool, Free allowance non dichiarata + 2.000 completions. Legacy annuali pre-switch: premium requests 300/1.500 fino a rinnovo.

- [Ollama, provider chat corrente e autocompletamento separato](Ollama-e-provider.md)
