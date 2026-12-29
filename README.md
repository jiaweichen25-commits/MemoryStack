# MemoryStack

App per Android che tiene insieme le task della giornata, le note e i file che ti servono: PDF, immagini, audio e video. Funziona senza internet e senza account: **tutto resta sul telefono**.

**[Guarda la presentazione](https://jiaweichen25-commits.github.io/MemoryStack/)**

| <img src="docs/immagini/giornata.webp" width="200" alt="La Giornata, con le task da fare e quelle completate"> | <img src="docs/immagini/piu-avanti.webp" width="200" alt="Più avanti, con le task divise per categoria"> | <img src="docs/immagini/periodica.webp" width="200" alt="Una task che si ripete ogni mese"> | <img src="docs/immagini/note.webp" width="200" alt="L'elenco delle note"> |
|:---:|:---:|:---:|:---:|
| La giornata | Le cose senza fretta | Una task che si ripete | Le note |
| <img src="docs/immagini/immagini.webp" width="200" alt="L'elenco delle immagini con le anteprime"> | <img src="docs/immagini/leggere-pdf.webp" width="200" alt="Un PDF aperto nell'app"> | <img src="docs/immagini/audio.webp" width="200" alt="Il lettore degli audio"> | <img src="docs/immagini/giornata-scuro.webp" width="200" alt="La Giornata con il tema scuro"> |
| Le immagini | Un PDF | Il lettore audio | Il tema scuro |
| <img src="docs/immagini/menu.webp" width="200" alt="Il menù, con tutte le sezioni dell'app"> | <img src="docs/immagini/categoria-modifica.webp" width="200" alt="Una categoria, con il colore e la forma da scegliere"> | <img src="docs/immagini/video.webp" width="200" alt="Il lettore dei video"> | <img src="docs/immagini/impostazioni.webp" width="200" alt="Le impostazioni, con l'orario degli avvisi e i sei colori dell'icona"> |
| Il menù | Colori e forme a scelta | Il lettore video | Le impostazioni |

*I dati negli screenshot sono inventati.*

## Cosa fa

- **Giornata:** le task di oggi. Quelle non finite passano da sole al giorno dopo.
- **Più avanti:** le cose senza fretta e quelle che si ripetono, come pagare la palestra ogni mese.
- **Avvisi:** il giorno prima per le task importanti, il giorno stesso per quelle che si ripetono.
- **Note, PDF, immagini, audio e video:** divisi per categoria, si aprono dentro l'app.
- **Riservata:** note e file che si aprono solo con l'impronta o il PIN del telefono.
- **Backup:** una copia dei dati e dei file in una cartella scelta da te. Puoi anche esportare in PDF, CSV e JSON.

Come si usa, schermata per schermata: **[la guida](docs/guida.md)**.

## Privacy

- Nessun server, nessun account, nessuna chiamata di rete mentre l'app gira. Anche il backup automatico di Android su Google Drive è spento.
- I dati escono solo quando li esporti o fai un backup.
- Nella cartella di backup le cose riservate sono cifrate con una password scelta da te. Nel **backup JSON** invece è tutto leggibile, riservati compresi.
- «Riservata» è un lucchetto sull'interfaccia: dentro il telefono l'app non cifra i dati.

I dettagli sono nel [documento tecnico](docs/tecnica.md#privacy-e-dati).

## Installare l'app

Serve un telefono con Android 8.0 o più recente. L'app non è sul Play Store: si compila dal computer, con Node.js e Android Studio, e si installa con il debug USB.

```bash
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Gradle vuole `JAVA_HOME` e `ANDROID_HOME`: come impostarle è nel [documento tecnico](docs/tecnica.md#compilare-e-installare).

## Per chi sviluppa

Vue 3 · TypeScript · Dexie (IndexedDB) · Capacitor 9 · Material 3

- [Documento tecnico](docs/tecnica.md): comandi, com'è fatta l'app, cartelle e librerie.
- [Prodotto](PRODUCT.md) e [sistema di design](DESIGN.md).
- [Cosa resta da fare](TODO-v1.1.md).

Fino al 26 dicembre 2026 l'app si chiamava SessionTracker.
