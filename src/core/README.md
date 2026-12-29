# src/core — la logica pura

Funzioni in TypeScript che non usano né Vue né Capacitor né il database. Ricevono dati e restituiscono dati, quindi si testano da sole (`tests/core/`) e potranno servire anche alla futura versione per PC.

| File | Cosa contiene |
|---|---|
| `dates.ts` | Le date come chiavi `'YYYY-MM-DD'` del giorno locale (mai in UTC), i conti sui giorni (anche con l'ora legale) e tutte le etichette in italiano: tab, titoli, scadenze ("Scade oggi", "Entro lun 14"), riporto ("Da ieri"), ultimo backup, date di note e archivio, momento di un import. |
| `repeat.ts` | Le date delle task periodiche: la data dopo (dalla scadenza o da quando è fatta), la scadenza da mostrare, le prossime per gli avvisi, il giorno del mese che non scivola a fine mese, e come si legge la ripetizione. |
| `audio.ts` | I conti sugli audio: durate scritte e a parole, velocità (giro, limiti e passi), punto calcolato tra due eventi del lettore, regole di «Riascolta piano», playlist di un audio (la sua categoria), estensione e nome di partenza del file copiato, e l'errore di un file che non si può suonare. |
| `folderIndex.ts` | L'indice della cartella di backup: i dati, dove sta ogni file, e i riservati divisi dal resto per essere cifrati. |
| `folderPlan.ts` | Il piano del backup nella cartella: i nomi dei file, cosa c'è già, cosa copiare, rinominare e togliere, i conti e le scritte. |
| `noteLabel.ts` | Come si chiama una nota dove non se ne mostra il testo: Cestino e ripristino. |
| `restore.ts` | Unire un backup ai dati che ci sono: cosa manca, cosa è diverso, e niente dell'app che sparisce. |
| `restorePeriodics.ts` | Le task periodiche nell'unione di un backup: vince il lato andato più avanti, una volta fatta resta fatta, e alla fine c'è al massimo una volta in corso. La chiama `restore.ts`. |
| `restoreText.ts` | Le frasi del ripristino: cosa manca, cosa è diverso, com'è andata. |
| `video.ts` | I conti sui video: se è largo, il fotogramma dell'anteprima, il punto da cui si riparte, lo spazio che serve all'import e come si scrive, nomi di partenza, estensione, e l'errore di un file che non si può riprodurre. |
| `imageFile.ts` | I conti sulle immagini: il formato dai primi byte, il ritaglio quadrato dell'anteprima, il tetto di 100 megapixel, e nomi e frase finale dell'import, con le regole di `importText.ts`. |
| `importText.ts` | Cosa dicono gli import di immagini, audio e video: il nome di partenza di una scheda (quello del file, o la data dell'import se è solo un numero) la frase che chiude un import di più file, quelle dei video che mancano o da ricontrollare, e l'estensione del file copiato. |
| `model.ts` | I tipi dei dati salvati: categoria (delle task, delle note, di Leggere, di Immagini, di Audio o di Video, con colore e forma), task, voce del giorno (la presenza di una task in un giorno), nota (titolo, testo, categoria, riservata), scheda di un documento, che può essere riservata (`PdfDocument`, il PDF di «Leggere»: nome, file, categoria, pagine, pagina raggiunta; `ImageDocument`, l'immagine di «Immagini»: nome, file, categoria, anteprima; `AudioDocument`, l'audio di «Audio»: nome, file, categoria, durata, punto raggiunto, velocità; `VideoDocument`, il video di «Video»: come un audio, con l'anteprima), impostazione; più `EntryView` (voce con task e categoria), `NoteSummary` (nota per l'elenco, senza il testo delle riservate) e `Undo` (la funzione "Annulla"). |
| `pageTurn.ts` | Il conto del gesto per girare pagina: la soglia di un quinto della larghezza, o un colpetto veloce anche più corto (comanda la direzione, non la metà di partenza) e la fascia di 24px ai bordi che è di Android. |
| `pdfRender.ts` | I conti del disegno di una pagina PDF: la scala (densità dello schermo, con un tetto ai pixel del canvas) e la misura che la fa stare tutta dentro lo schermo intero. |
| `serial.ts` | La coda che fa girare un lavoro alla volta: i disegni del lettore, perché PDF.js rifiuta due `render()` insieme sullo stesso canvas. |
| `upgrade.ts` | I valori di partenza per i dati delle versioni vecchie (dalla v1: categorie delle task con la stella, note senza titolo, senza categoria, non riservate; dalla 1.0: task non importanti e senza avviso gestito; dalla 1.1 prima parte: schede dei documenti con i valori di partenza del loro tipo; le categorie condivise dei media divise per sezione), usati dall'aggiornamento del database e dall'import dei backup vecchi. |
| `rollover.ts` | Il piano del riporto: quali task non fatte dell'ultimo giorno passano a oggi, e in che ordine; quali copie sono di troppo se la task era già fatta. |
| `reminders.ts` | Gli avvisi delle task importanti e periodiche: quali programmare (per le importanti il giorno prima della scadenza, all'orario scelto, oppure subito; per le periodiche il giorno di ognuna delle prossime 14 scadenze) e quali scadenze segnare come già avvisate (con il momento dell'avviso, così uno partito non si ripete e uno in attesa non si perde). |
| `later.ts` | I gruppi di Più avanti: per categoria, scadenza più vicina in alto, "Senza categoria" in fondo. |
| `theme.ts` | Il colore dinamico: dal colore dello sfondo del telefono ricava lo schema di Material 3 (le variabili CSS di `tokens.css`), chiaro o scuro. Le categorie, `--warn` ed `--error` restano fisse. Da non confondere con `ui/theme.ts`, che sceglie tra tema chiaro e scuro. |
| `export/` | Backup JSON, CSV e PDF (vedi il README della cartella). |
