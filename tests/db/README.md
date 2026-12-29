# tests/db — test del database

Provano `src/db/repo.ts` su un database finto e nuovo per ogni test (`fake-indexeddb`).

| File | Cosa controlla |
|---|---|
| `helpers.ts` | Strumenti per i test: `freshRepo` crea un database vuoto con l'orologio fissato; `putTask`, `putEntry`, `putNoteRow`, `putDocumentRow`, `putImageRow`, `putAudioRow` e `putVideoRow` scrivono direttamente righe che l'app non saprebbe creare in un passo (giorni passati, task fatte, riportate, note riservate). |
| `documents.test.ts` | Le schede dei PDF, delle immagini, degli audio e dei video, ogni tipo per conto suo: elenco dal più recente e filtrato per categoria, nome tagliato a 80 caratteri, rinomina, Cestino con «Annulla», ripristino, i `fileName` restituiti da `deleteForever` e `purgeTrash`, e l'anteprima di un'immagine o di un video riservati, che l'elenco non porta mai. |
| `migration.test.ts` | L'aggiornamento del database dalla versione 1 alla 2 (categorie e note prendono i valori nuovi, il resto non cambia) e dalla 2 alla 3 (le task diventano non importanti, senza avviso gestito) e dalla 3 alla 4 (nasce la tabella `documents`, vuota, e le categorie non cambiano) e dalla 4 alla 5 (le categorie dei media si dividono tra Leggere, Immagini e Audio) e dalla 5 alla 6 (i file già importati non sono riservati); un database 6 già sul telefono non cambia. |
| `repo-basics.test.ts` | Categorie predefinite, nuove task, Più avanti, lettura di una task. |
| `reminders.test.ts` | Le task per gli avvisi: una per task anche se riportata, «fatta» dalla voce più recente, e `markReminded` che non cambia `updatedAt`. |
| `rollover.test.ts` | Il riporto da ieri, e dopo settimane di assenza direttamente a oggi. |
| `actions.test.ts` | Spunta, riordino, Rimanda, Porta in oggi, Elimina e categorie, ognuno con il suo Annulla. |
| `notes.test.ts` | Note con titolo, categoria e riservate: l'elenco non porta mai il testo di una riservata, che si legge solo con `getNote`. |
| `restore.test.ts` | Unire un backup al database: tutto o niente, impostazioni, Cestino con 30 giorni interi, nessun riporto a sorpresa. |
| `trash.test.ts` | Archivio, Cestino, ripristino, eliminazione dopo 30 giorni, pulizia automatica dell'Archivio. |
| `backup.test.ts` | Export e import del backup, file sbagliati rifiutati senza toccare i dati, backup vecchi aggiornati, documenti del Cestino che ripartono da 30 giorni, file che un backup non conosce, un backup vecchio che non toglie «Riservata» a un file, e `dndPromptShown` che non viaggia con il backup. |
| `live.test.ts` | Le letture dal vivo di Giornata e Più avanti: con più periodiche, ogni riga letta è seguita e la schermata si aggiorna. |
| `periodics.test.ts` | Le task periodiche: quando entrano in Giornata, il riporto, la spunta e la data dopo, cosa succede togliendola, «Annulla» anche dopo la mezzanotte. |
| `periodicHelpers.ts` | Strumenti per quei test: il giorno che si sposta, la fotografia del database, le regole che valgono sempre. |
| `periodics-edit.test.ts` | Portare in oggi, saltare, rimandare, eliminare e ripristinare una periodica; modificarla; accendere e spegnere «Periodica». |
| `periodics-random.test.ts` | Sequenze casuali di azioni e giorni: dopo ogni passo valgono le regole di `periodicHelpers.ts`. |
