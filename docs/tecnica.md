<!-- La parte tecnica: compilare, sviluppare, com'è fatta l'app, cartelle, file e librerie. L'uso dell'app è in guida.md, la presentazione nel README.md della radice. -->

# MemoryStack: documento tecnico

Per chi vuole compilare l'app o lavorarci. Come si usa è nella [guida](guida.md).

[Compilare e installare](#compilare-e-installare) · [Sviluppo](#sviluppo) · [Come è fatta](#come-è-fatta) · [Privacy e dati](#privacy-e-dati) · [Cartelle](#cartelle) · [File nella radice](#file-nella-radice) · [Librerie](#librerie)

## Compilare e installare

Non è sul Play Store: l'APK si compila e si installa dal PC con il debug USB.

Servono Node.js, Android Studio (per il JDK e l'Android SDK) e un telefono con Android 8.0 o più recente.

```bash
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug        # crea app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Gradle vuole il JDK di Android Studio: `JAVA_HOME` deve puntare alla sua cartella `jbr` e `ANDROID_HOME` all'Android SDK. I dettagli sono in [`android/README.md`](../android/README.md).

## Sviluppo

| Comando | Cosa fa |
|---|---|
| `npm install` | Installa le librerie (cartella `node_modules/`). |
| `npm run dev` | Avvia l'app nel browser su `http://localhost:5173`, con i dati vuoti. |
| `npm test` | Esegue tutti i test automatici (Vitest). |
| `npx vue-tsc --noEmit` | Controlla i tipi TypeScript, anche nei file `.vue`. |
| `npm run build` | Controlla i tipi e crea la versione finale in `dist/`. |
| `npx cap sync android` | Copia `dist/` e i plugin nel progetto Android. |

Nel browser le funzioni del telefono hanno una versione di ripiego: i file si scaricano invece di passare dal menù Condividi, i contenuti riservati si aprono senza impronta; gli avvisi, la cartella di backup e il colore dell'icona non esistono.

Ogni cartella ha un `README.md` che spiega a cosa serve, e ogni file si apre con un commento che dice cosa fa.

## Come è fatta

L'app è divisa in quattro livelli. Ognuno usa solo quelli sotto di sé.

1. **`src/core/`**: la logica pura, in TypeScript senza Vue: date in italiano, riporto, gruppi di Più avanti, export, aggiornamento dei dati vecchi.
2. **`src/db/`**: il database sul telefono (IndexedDB, tramite Dexie): categorie, task, voci del giorno, note, le schede dei PDF, delle immagini, degli audio e dei video (`documents`) e le impostazioni. Ogni modifica passa dal "repository" `repo.ts`, che per le azioni annullabili restituisce anche la funzione "Annulla". Non tocca mai i file: restituisce i nomi dei file da cancellare a chi lo chiama.
3. **`src/platform/`**: ciò che cambia tra telefono e browser: tasto Indietro, file e condivisione, i file dei PDF, delle immagini, degli audio e dei video nella cartella privata, le anteprime, il lettore degli audio, PDF.js, lo schermo intero e il suo orientamento, colore dinamico, barre di sistema, impronta o PIN, pausa e ripresa dell'app.
4. **`src/ui/`**: l'interfaccia in Vue: schermate, componenti e piccoli "store" condivisi (livelli aperti, snackbar, pannelli, conferme).

All'avvio `src/main.ts` crea il repository e lo prepara (categorie predefinite, pulizia del Cestino, riporto). Poi monta `src/App.vue`, che mostra la giornata e apre sopra di essa le altre schermate, il menù e i pannelli.

Sette plugin Android sono scritti a mano, in `android/app/src/main/java/com/memorystack/app/`: `DynamicColorPlugin` (il colore dello sfondo del telefono), `DeviceLockPlugin` (impronta o PIN, schermo protetto), `ImportantChannelPlugin` (i canali degli avvisi: quello delle task importanti, anche con «Non disturbare», e quello delle periodiche), `AudioPlayerPlugin` (l'ascolto, che continua a schermo spento grazie al servizio `AudioService`), `VideoPlugin` (sceglie e copia i video, gira lo schermo, sente le cuffie; i file li serve alla pagina `VideoFiles`, anche oltre 2 GB), `BackupFolderPlugin` (la cartella di backup: copia i file nei due versi e cifra quelli riservati) e `AppIconPlugin` (il colore dello sfondo dell'icona dell'app).

## Privacy e dati

- Nessun server, nessun account, nessuna chiamata di rete mentre l'app gira: caratteri, icone e PDF.js (il suo worker compreso) sono inclusi nell'APK.
- Il backup automatico di Android su Google Drive è spento (`android:allowBackup="false"`).
- I dati escono dall'app solo con l'export e con il backup, che avvii tu. Nella cartella di backup tutto è leggibile tranne i contenuti riservati, che sono cifrati (AES-256, con una chiave a caso chiusa dalla password). Il backup JSON contiene tutto in chiaro, contenuti riservati compresi, e per crearlo l'app chiede l'impronta se ce ne sono. I file dei PDF, delle immagini, degli audio e dei video **non** ci finiscono, solo le schede e le anteprime: su un altro telefono le righe compaiono con «File mancante» e i file tornano reimportandoli o ripristinando la cartella di backup.
- «Riservata» è un lucchetto sull'interfaccia, non una cifratura: dentro il telefono i dati restano in IndexedDB e i file nella cartella privata dell'app.
- L'app importa una **copia**: l'originale di un file riservato resta nella galleria o in Download, finché non lo cancelli tu.

## Cartelle

| Cartella | Cosa contiene |
|---|---|
| `src/` | Il codice dell'app. |
| `tests/` | I test automatici. |
| `docs/` | La guida, questo documento, gli screenshot, e poi spec, brief, piani di lavoro e passaggi di consegne. |
| `android/` | Il progetto Android generato da Capacitor, da cui nasce l'APK. |
| `mockup/` | Il mockup HTML cliccabile: riferimento per aspetto, testi e comportamento. |
| `.impeccable/` | I token di design in JSON e le note dello strumento di design. |
| `dist/`, `node_modules/` | Generate da `npm run build` e da `npm install`; non sono nel repository. |

## File nella radice

- `README.md`: la presentazione dell'app.
- `package.json`: nome, versione (mostrata in Impostazioni → Informazioni), script npm e librerie. È JSON puro, quindi non può contenere commenti: le librerie sono spiegate qui sotto.
- `package-lock.json`: le versioni esatte installate, scritte da npm. Non si modifica a mano.
- `vite.config.ts`: configurazione di Vite (build e dev server) e di Vitest (test).
- `capacitor.config.ts`: nome e identificativo dell'app Android, e la cartella del sito da impacchettare.
- `tsconfig.json`: regole di TypeScript.
- `index.html`: la pagina che carica l'app.
- `PRODUCT.md` e `DESIGN.md`: descrizione del prodotto e sistema di design (colori, caratteri, forme, movimento).
- `TODO-v1.1.md`: cosa resta da fare, da provare sul telefono e da correggere.
- `.gitignore`: cosa git non deve salvare.

## Librerie

- **App:** `vue` (interfaccia); `dexie` (database IndexedDB); `@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/local-notifications`, `@capacitor/share` e `@capacitor/text-zoom` (l'app Android e le sue funzioni: tasto Indietro, pausa e ripresa, file, avvisi, menù Condividi, dimensione del testo); `@material/material-color-utilities` (colore dinamico); `vue-draggable-plus` (riordino tenendo premuto); `jspdf` e `jspdf-autotable` (export in PDF); `pdfjs-dist` (lettura dei PDF in «Leggere», caricato solo quando serve: con il worker e i decodificatori delle scansioni fa crescere l'APK di circa 1 MB); `@fontsource/roboto` e `material-symbols` (carattere e icone, inclusi nell'app: nessun download da internet). Nella parte Android c'è anche **Media3** di Google (`media3-exoplayer` e `media3-session`), che suona gli audio a schermo spento: circa 3,5 MB in più nell'APK di debug.
- **Android:** `androidx.biometric` (la richiesta di sistema per impronta o PIN); `tink` di Google solo nei test Java, per controllare il formato dei file cifrati: nell'app non entra.
- **Sviluppo:** `vite` e `@vitejs/plugin-vue` (build); `typescript` e `vue-tsc` (tipi); `vitest`, `@vue/test-utils`, `happy-dom` e `fake-indexeddb` (test senza browser né telefono); `@capacitor/cli` (comandi `npx cap`); `@types/node`.
