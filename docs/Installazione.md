# Installazione
Requisiti: VS Code 1.90+, account GitHub con Copilot (Free/Student/Pro/Pro+/Max/Business/Enterprise). Versione corrente **0.3.0**.
Vie di installazione, in ordine:
1. **VSIX da Releases**: scarica `copilot-credits-monitor-0.3.0.vsix`, poi Extensions → menu `...` → **Install from VSIX...** e seleziona il file.
2. **Terminale**: `code --install-extension copilot-credits-monitor-0.3.0.vsix`.
3. **Build sviluppatore**: clone del repo, `npm install`, `npm run compile`, `npm test`, F5 (Extension Development Host); VSIX con `npx @vscode/vsce package`.
Poi ricarica la finestra e accedi a GitHub in VS Code con l'account Copilot (sessione derivata, nessun token da incollare). Piano default **Auto** rilevato dall'account.
Aggiornamento: installa il nuovo VSIX sopra, storico e settings conservati (migrazione router 0.2.x → 0.3.0 automatica, vecchie chiavi conservate per rollback). Disinstallazione: Extensions → ingranaggio → Uninstall.
Verifica reale su Free dopo l'installazione 0.3.0: checklist in [Router multi-modello](Router-multi-modello.md#installazione-030-e-verifica-reale-su-free-checklist).
