# docs/immagini — gli screenshot della documentazione

Le immagini di `README.md` e di `docs/guida.md`, in WebP, 1080 × 2400 punti come lo schermo di un Pixel 8a. **I dati sono inventati** e i file di esempio (immagini, PDF, audio, video) li disegna lo script: niente viene da un telefono vero.

| File | Cosa contiene |
|---|---|
| `scatta.mjs` | Apre l'app vera nel browser e rifà gli screenshot. |
| `dati.js` | I dati inventati. Non entra nell'app compilata: niente in `src/` lo importa. |
| `*.webp` | Gli screenshot, con il nome della schermata; `-scuro` è il tema scuro. |

Per rifarli, dalla radice del progetto, con le librerie installate (`npm install`) e Chrome o Edge sul computer:

```bash
node docs/immagini/scatta.mjs                  # tutti, circa due minuti
node docs/immagini/scatta.mjs giornata menu    # solo alcuni
```

Una foto nuova si aggiunge a `PHOTOS`, in `scatta.mjs`. Quelle con il tema scuro si chiedono per nome: `giornata-scuro`.

**Cosa cambia dal telefono:** mancano le barre di Android, i colori sono quelli di riserva (sul telefono, da Android 12, seguono lo sfondo) e non si vedono impronta, avvisi, menù Condividi, notifica dell'audio e cartella di backup: nel browser non ci sono, e la guida li spiega a parole. Nemmeno il colore dell'icona c'è: lo script lo fa comparire solo per `impostazioni.webp`.
