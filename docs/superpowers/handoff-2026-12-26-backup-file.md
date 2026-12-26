# Passaggio di consegne — 1.1, «Backup dei file»

Data: 2026-12-26. Segue `handoff-2026-12-25-video.md`. È l'ultima parte della 1.1.
Per le regole dell'utente e l'ambiente Android vale ancora `handoff-2026-12-11.md`.

## Stato

- **Spec:** `docs/superpowers/specs/2026-12-26-backup-file-design.md`, approvata dall'utente con il mockup `mockup/backup.html`.
- **Piano:** `docs/superpowers/plans/2026-12-26-backup-file.md`, 10 task, fatti tutti.
- **Esecuzione:** inline (`superpowers:executing-plans`), test prima del codice, poi la revisione di tutto il branch da un revisore con il contesto pulito.
- **Branch:** `claude/backup-file-2f5a99`, partito da `main` a `89c93a7`, unito in `main` e caricato su GitHub il 26 dicembre 2026.
- **Verifiche:** 1148 test verdi, `npx vue-tsc --noEmit` pulito, 15 test Java verdi, APK di debug compilato.
- **Sul Pixel sono provati** il primo backup (impronta, password e una nota riservata) e il ripristino di un PDF di prova. Le altre prove, con in fondo quella sui dati veri, sono in `TODO-v1.1.md`, «Backup dei file (1.1 ultima parte)».

## Il nome nuovo

Il 2026-12-26 l'utente ha cambiato il nome dell'app da SessionTracker a **MemoryStack**, dappertutto: anche il codice Android (`com.memorystack.app`), il pacchetto Java, il database, la cartella e l'indice del backup, i documenti vecchi e i loro nomi.

- Per Android è un'altra app: si installa accanto a quella di prima, vuota.
- I JSON di SessionTracker si importano ancora (`OLD_APP` in `src/core/export/backup.ts`).
- Restano con il nome di prima, perché è quello vero: la cartella del progetto sul computer, i vecchi branch e le app di prova. La repo su GitHub si chiama MemoryStack dal 2026-12-26.

## Cosa c'è di nuovo

- **Voce «Backup»** nel menù, sotto «Esporta». La scritta «Ultimo backup» passa lì, con quanti file mancano e quante cose sono da proteggere.
- **Una cartella scelta una volta,** con i file veri divisi in Leggere, Immagini, Audio e Video. «Aggiorna backup» copia solo quelli nuovi.
- **I riservati cifrati** in `Riservati/`, con nomi a caso: file, schede, anteprime e note. La password si sceglie al primo che serve, dopo l'impronta, e poi non si richiede.
- **Ripristina:** aggiunge quello che manca e non cancella mai niente. Per ciò che è diverso si sceglie una volta sola chi vince.
- **Un lavoro alla volta** tra import, backup, ripristino e import del JSON. Chiude I1.
- **L'import di un JSON** non cancella più le impostazioni che restano sul telefono. Chiude M2.
- **Dati:** database sempre alla versione 6, JSON sempre schema 9.

## Come è fatto

| Dove | Cosa |
|---|---|
| `src/core/folderPlan.ts` | I nomi, il diario, cosa copiare, rinominare e togliere. Funzioni pure. |
| `src/core/folderIndex.ts` | L'indice `MemoryStack.json` e la parte riservata, separate. |
| `src/core/restore.ts`, `restoreText.ts` | Unire un backup ai dati che ci sono, e le frasi. |
| `src/ui/folderUpdate.ts` | L'aggiornamento, nell'ordine che lascia la cartella sempre buona. |
| `src/ui/folderRestore.ts` | Il ripristino: prima i dati, poi i file. |
| `src/ui/folderBackup.ts` | Lo stato, la scelta della cartella, la password, i messaggi. |
| `src/ui/busy.ts` | Un lavoro alla volta. |
| `android/.../BackupFolderPlugin.java`, `FolderTree.java` | La cartella su Android. |
| `android/.../SealedStream.java`, `KeyLock.java`, `FolderKeys.java` | Il formato di Tink, la password, la chiave nel Keystore. |
| `tests/ui/folder-crash.test.ts` | L'aggiornamento interrotto prima, durante e dopo ogni operazione, anche due volte di fila. |

**La regola da non rompere:** i file prima, i riservati poi, l'indice per ultimo; solo dopo si toglie e si rinomina. Il diario si scrive prima di creare un file. Sui percorsi d'errore non si scrive niente.

## Provato sull'emulatore (Android 15, app vera, dati generati)

- **Giro completo:** backup, app disinstallata, reinstallata, ripristinata. Le impronte dei file sono uguali; password sbagliata, non cambia niente.
- **Un file da 2,3 GB,** copiato nella cartella e ripristinato.
- **App uccisa a metà copia** (1,5 GB): resta un `.parziale`, il backup di prima è buono, il giro dopo lo toglie e completa.
- **App uccisa a metà ripristino:** rifacendolo si completa, e del pezzo rimasto non resta niente.
- **Disco pieno** prima di cominciare e a metà copia: messaggio giusto, nessun avanzo.
- **Cartella spostata e scelta di nuovo:** riconosciuta, niente ricopiato. **Permesso tolto:** lo dice, e riscegliendola continua.
- **Password cambiata,** poi i file cifrati aperti sul computer con Tink, la password nuova e l'indice.
- **Nomi, testi riservati e password** cercati nel log di Android, nei file leggibili della cartella e, la password, nei dati dell'app: zero risultati.
- **Schermate** in chiaro, e ripristino anche in scuro.

**Non provati da nessuna parte:** chiavetta USB, backup lungo a schermo spento o in secondo piano, tempi sul Pixel, migliaia di file.

## Crescita dell'APK (debug)

Contenuto compresso: da 15.350.658 a 15.393.135 byte, **circa 42 KB in più**. Nessuna libreria nuova nell'app; Tink serve solo ai test.

## Revisione finale

Due difetti critici e cinque importanti, tutti corretti con un test che prima falliva:

- **C1:** dopo due interruzioni di fila, l'aggiornamento toglieva una copia buona e diceva che c'era tutto. I test non lo vedevano perché i file finti non avevano la grandezza vera.
- **C2:** rimettendo una copia vecchia della cartella, un file diventato riservato nel frattempo restava in chiaro.
- **I1:** ripristinando un backup con la password di un altro, quella diventava la password dell'app senza impronta.
- **I2:** un solo file cifrato che non si apre fermava tutto il ripristino.
- **I3:** app chiusa mentre la cartella diventava la sua: non si usava più.
- **I4:** una copia vecchia della cartella riportava la password di prima.
- **I5:** con i riservati rovinati il pannello si chiudeva senza dire niente.

**Rimandati:** B1-B6 in `TODO-v1.1.md`.

## Decisioni prese durante l'esecuzione

- **I nomi nella cartella** vengono da quelli dell'app; se due sono uguali, «(2)». I cifrati hanno nomi a caso.
- **Dove spec e mockup hanno parole diverse** vale il mockup, che l'utente ha provato.
- **«Non la ricordo»** crea una chiave nuova e ricopia subito i riservati.
- **Il pannello della password** si chiude dopo un minuto fuori dall'app, come tutto ciò che è riservato.
- **Se con la password compaiono altre cose diverse,** il pannello resta aperto e le mostra.
- **Con una password mai usata su quel telefono** serve l'impronta prima che la cartella diventi la sua.
- **Senza i riservati, o se sono rovinati,** la cartella non diventa quella dell'app: il primo aggiornamento li toglierebbe.
- **Un indice rovinato si mette da parte,** non si cancella: può contenere note diventate riservate dopo.
- **Se il telefono si perde proprio durante un aggiornamento,** nella cartella può restare un file di troppo.
