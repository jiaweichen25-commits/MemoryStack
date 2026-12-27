# src/ui — l'interfaccia

L'interfaccia in Vue 3 (`<script setup>` con TypeScript). Le sottocartelle contengono i pezzi visibili; i file qui accanto sono la logica condivisa dell'interfaccia.

| File o cartella | Cosa contiene |
|---|---|
| `screens/` | Le schermate intere: Giornata, Più avanti, Note, Archivio, Esporta, Backup, Impostazioni, Cestino. |
| `components/` | I pezzi riusati dalle schermate: righe, liste, tab, menù, pannelli, dialog, snackbar. |
| `busy.ts` | Un lavoro lungo alla volta: import di file, import dei dati, backup e ripristino si escludono, e chi non può cominciare dice perché. |
| `bootstrap.ts` | I passi dell'avvio, uno dopo l'altro: categorie predefinite, pulizia del Cestino, riporto, pulizia dell'Archivio (il riporto prima, così le task non finite non finiscono nel Cestino), e la cancellazione dei file dei PDF che il Cestino ha appena svuotato. |
| `repo.ts` | Rende il repository del database disponibile a tutti i componenti (`useRepo()`). |
| `layers.ts` | La pila dei livelli aperti (menù, pannello, pannello della categoria, dialog, schermate): Indietro chiude sempre quello in cima. |
| `reserved.ts` | Le regole di «Riservata», uguali per note, PDF, immagini e audio: impronta o PIN (una richiesta alla volta), schermo protetto finché almeno una cosa aperta lo vuole, e la regola del minuto. |
| `snackbar.ts` | Il messaggio in basso ("Task eliminata"), con "Annulla", che sparisce dopo 4,5 secondi. |
| `sheets.ts` | Quale pannello dal basso è aperto (task, nota, documento, «Nuova immagine» o «Nuovo audio», che rispondono all'import con nome e categoria) e il pannello della categoria, che si apre sopra e restituisce l'id della categoria creata. |
| `confirm.ts` | Le richieste di conferma (`await ask(testo, sì, no)`), mostrate dal dialog in `App.vue`. |
| `reminderSync.ts` | Il ricalcolo degli avvisi delle task importanti e periodiche: ogni volta che cambiano le task o l'orario degli avvisi, e al ritorno in primo piano, riprogramma tutto; toccare un avviso riporta alla Giornata. Lo avvia `App.vue`. |
| `useLiveQuery.ts` | Legge dal database e si aggiorna da solo quando i dati cambiano. |
| `useDayClock.ts` | Il giorno di oggi: cambia a mezzanotte e quando riapri l'app, e fa partire il riporto. |
| `useDaySwipe.ts` | Lo scorrimento di lato sulla giornata per cambiare giorno. |
| `folderBackup.ts` | Il backup nella cartella, uno per tutta l'app: quale cartella è e se risponde, il lavoro in corso, la scelta, la password, la scritta del menù, e l'avviso se qualcosa di già copiato diventa riservato. |
| `folderRestore.ts` | Il ripristino da una cartella: cosa manca, i dati in un colpo solo, poi i file uno alla volta, e la cartella che diventa quella dell'app. Dall'app non cancella mai niente. |
| `folderUpdate.ts` | «Aggiorna backup»: porta nella cartella i file che mancano, poi i riservati cifrati, poi l'indice, e solo alla fine rinomina e toglie. Fermandosi in qualunque punto la cartella resta buona. |
| `passwordSheet.ts` | Il pannello della password del backup: ne fa creare una nuova o chiede quella di prima; chiuderlo in qualunque modo vale come «Annulla». |
| `restoreSheet.ts` | Il pannello del ripristino: mostra cosa farebbe e torna la scelta, o null se si rinuncia. |
| `mediaImport.ts` | L'import di PDF, immagini e audio e i file presenti nella cartella privata, fuori dalle schermate: una copia continua anche uscendo. Cancella i file che nessuna scheda nomina, ma non quelli in corso di copia. Per i video controlla lo spazio prima di cominciare, l'originale prima di copiarlo e la copia prima di farne una scheda, e si può annullare. |
| `reader.ts` | Quale PDF sta leggendo il lettore: `open(id)` apre il livello 'reader' su quel PDF. |
| `viewer.ts` | Quali immagini sta scorrendo lo schermo intero e da quale parte: `open(items, start, reserved)` le fissa e apre il livello 'viewer'. |
| `watching.ts` | Quale video si sta guardando: `open(doc)` lo imposta e apre il livello 'watch'. |
| `useVideoPlayback.ts` | La riproduzione di un video: comanda il `<video>`, ne salva punto e velocità nella scheda, e tiene le regole (2× tenendo premuto, «Riascolta piano», trascinare la barra, fermarsi uscendo dall'app, staccando le cuffie o quando riparte un audio). |
| `player.ts` | L'audio caricato, condiviso da tutta l'app: stato, playlist e comandi. È l'unico che parla con il lettore (`platform/audioPlayer.ts`) e che riporta nelle schede i punti raggiunti; un audio riservato fuori dall'app si chiama «Audio riservato», e se non suona si chiude dopo più di un minuto; `usePlayerSync()` lo avvia da `App.vue`. |
| `usePosition.ts` | Il punto dell'audio che scorre mentre suona, calcolato senza chiederlo di continuo al lettore. |
| `usePinchZoom.ts` | Lo zoom con due dita attorno al punto che tengono: nell'elenco delle pagine del lettore e nello schermo intero. |
| `useLongPress.ts` | La pressione lunga su una riga di elenco: apre il pannello di quella riga. Non si annulla su `pointercancel`; solo se il dito si sposta davvero o se la lista scorre. |
| `usePageTurn.ts` | Il gesto che gira pagina a schermo intero: parte dentro la pagina, cattura il puntatore, dà `dx` e `side` per muovere la pagina e la freccia, e un secondo dito lo annulla. Lo ascolta tutto lo schermo intero, comandi compresi. |
| `useFlip.ts` | L'animazione delle righe che scivolano al loro nuovo posto (tecnica FLIP). |
| `theme.ts` | Il tema chiaro o scuro: segue il telefono finché non ne scegli uno con il pulsante della Giornata, poi ricorda la scelta. |
| `shapes.ts` | Le forme del segno di una categoria: il disegno (glifo Material Symbols o tracciato), il nome letto a voce e quali si possono scegliere. |
| `appLogo.ts` | Il disegno dell'icona dell'app, per le anteprime nelle Impostazioni. |
| `motion.ts` | Le curve di animazione di DESIGN.md e `play()`, che non anima nulla se il telefono chiede di ridurre le animazioni. |

Lo stato condiviso (livelli, snackbar, pannelli, conferme) vive in moduli unici per tutta l'app. Si legge in sola lettura e si cambia solo con le loro funzioni (`open`, `close`, `show`, `ask`…).
