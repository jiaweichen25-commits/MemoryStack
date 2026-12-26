# MemoryStack 1.1 — Backup dei file

- Data: 2026-12-26
- Stato: approvata dall'utente il 2026-12-26, insieme al mockup
- Parte da: `main` a `89c93a7`, cioè la v1, gli avvisi, Leggere, Immagini, Audio, Video e «Riservata». È l'ultima parte della 1.1.
- Legenda: **[utente]** = deciso dall'utente · **[proposta]** = proposta, da approvare con questa spec e con il mockup · **[misurato]** = visto in una prova, con il dispositivo indicato · **[documentazione]** = letto nelle pagine ufficiali · **[builder]** = scelta tecnica di chi progetta o costruisce · **[da provare]** = si conferma sul Pixel 8a
- Mockup cliccabile: `mockup/backup.html`.

## 1. Intento

I PDF, le immagini, gli audio e i video vivono solo nella cartella privata dell'app: disinstallandola, o perdendo il telefono, spariscono. Il backup JSON salva le schede ma non i file. L'utente vuole una **cartella vera**, fuori dall'app, che si aggiorna copiando solo quello che manca, con i file apribili anche senza MemoryStack. [utente]

## 2. Obiettivi

1. Una **cartella scelta una volta**, che si aggiorna: ogni volta si copiano solo i file nuovi. [utente]
2. Dentro ci sono **file veri**, con il loro nome, in una sottocartella per sezione. [utente; proposta: le sottocartelle]
3. **Ciò che è riservato è cifrato** con una password dell'utente: file, note, nomi e anteprime. Il resto resta apribile. [utente]
4. Lo avvia **l'utente, con un pulsante**. [utente]
5. Il menù **ricorda** da quanto non si fa e quanti file nuovi mancano. [proposta]
6. Dalla cartella **si ripristina tutto**, su un telefono nuovo o su un'app che ha già dei dati. [proposta: aggiunge quello che manca e chiede prima di sostituire]
7. Un backup interrotto **non rovina quello di prima** e si riprende senza ricopiare tutto.

## 3. Non-obiettivi

- Un file unico, il backup automatico, la nuvola. [utente; la nuvola: l'app è tutta offline]
- Più cartelle tenute aggiornate insieme, versioni vecchie dei file, compressione.
- Cancellare in modo irrecuperabile una copia in chiaro: si cancella e basta (§7.6).
- Continuare con l'app chiusa: se Android la chiude, si riprende la volta dopo.
- Un programma per il computer che apra i file cifrati. Il formato però è pubblico (§9), quindi resta possibile.
- Cambiare «Esporta»: JSON, CSV e PDF restano come sono. [proposta]

## 4. Anti-obiettivi (fallimento anche se tutto funziona)

- **Qualcosa di riservato si legge nella cartella senza password:** un file, una nota, un nome, un'anteprima.
- **Un'app vuota o appena reinstallata svuota la cartella** al primo «Aggiorna».
- **Un ripristino fa sparire qualcosa** che nell'app c'era.
- **Un backup a metà sembra completo**, oppure rende illeggibile quello di prima.
- **Un file non è nel backup e nessuno lo dice.**
- L'app cancella dalla cartella un file che non ha messo lei.
- Password, chiavi o contenuti finiscono nei log.
- I backup JSON vecchi (versioni 1-9) non si importano più.

## 5. Vincoli e prove

Prove fatte con un'app da buttare su un **emulatore** (Android 15). Sul Pixel (Android 17) vanno ripetute quelle segnate. Un'immagine di Android 17 per l'emulatore non è installata.

| Cosa | Esito |
|---|---|
| Cartelle che il selettore rifiuta | la radice della memoria, la radice delle schede SD «affidabili», `Download` [documentazione]. `Download` ha «Use this folder» spento e «Create new folder» acceso; `Documents` e una sottocartella di `Download` vanno bene [misurato, emulatore] |
| Il permesso dura | sì, anche dopo un riavvio [misurato, emulatore] |
| Cartella spostata o cancellata | il permesso risulta ancora, ma la cartella non c'è: ogni accesso fallisce. Rimessa dov'era, torna a funzionare senza chiedere niente [misurato, emulatore] |
| Nome già usato | Android ne sceglie un altro da solo, e **rovina l'estensione**: `A.PDF` accanto a `a.pdf` diventa `A.PDF (1)`. Vale anche rinominando [misurato, emulatore]. I nomi unici li decide quindi l'app |
| Maiuscole e accenti | `a.pdf` e `A.PDF` sono lo stesso nome, e così `é` scritta in due modi [misurato, emulatore] |
| Caratteri non ammessi | `: ? " * < > \| / \` diventano `_`; i nomi troppo lunghi si accorciano nel mezzo [misurato, emulatore] |
| `.nomedia` | si crea [misurato, emulatore]; vale anche per le sottocartelle [documentazione] |
| Spazio libero dove sta la cartella | si legge dalla cartella stessa [misurato, emulatore] |
| Copiare 1 GB | 7,4 s in chiaro, 13,5 s calcolando anche l'impronta SHA-256, circa 10 s calcolandola e cifrando (la seconda misura risente di quello che c'era intorno) [misurato, emulatore; da provare] |
| Tanti file piccoli | circa 0,1 s l'uno: 500 in 52 s [misurato, emulatore; da provare] |
| Password in chiave, 600.000 giri | 6,9 s [misurato, emulatore; da provare] |
| Schermo spento, o un'altra app davanti | la copia va avanti per tutti i 40-50 s provati [misurato, emulatore; da provare per più tempo] |
| Log | con l'APK di debug, quello che sta sul telefono, Capacitor scrive nel log di Android **tutto ciò che la pagina passa a un plugin**: ci finirebbe la password [letto nel codice, `Bridge.java`] |

Restano validi: tutto offline; `src/db/` non chiama mai `src/platform/`; Java solo dove Android non lascia alternative.

## 6. Approcci considerati

### Come si cifra

| Approccio | Pro | Contro | Esito |
|---|---|---|---|
| **A. Il formato pubblico di Tink per i file grandi** (AES-256-GCM a pezzi da 1 MB, chiave per file con HKDF), scritto con la cifratura di Android e verificato nei test contro Tink stesso | Niente di inventato; pezzi tolti, spostati o tagliati si scoprono; l'APK non cresce; chi ha la password può aprire i file anche con Tink, senza l'app | Circa 120 righe nostre, da provare bene | **scelto** [builder] |
| B. La libreria Tink dentro l'app | Nessuna riga nostra | 3,5 MB di libreria, e l'APK di debug non la riduce | scartato; resta nei test |
| C. Un solo AES-GCM per tutto il file | Il più semplice | Android tiene tutto in memoria fino alla verifica finale: con un video da 2 GB l'app si chiude | scartato |
| D. ZIP o PDF con password | Si aprono ovunque | I nomi restano visibili, o servono librerie | scartato |

### Quando si chiede la password

| Approccio | Esito |
|---|---|
| **Una volta, quando si crea; poi la chiave resta sul telefono,** protetta dal Keystore di Android | **scelto** [builder]: aggiornare è un tocco solo. Chi ha in mano il telefono sbloccato non ci guadagna niente: i file riservati sono già dentro l'app, dietro l'impronta, e la chiave non si può mostrare né copiare |
| A ogni backup | scartata: più tocchi, e una password scritta sempre finisce corta |

### Come si riconosce un file già copiato

| Approccio | Esito |
|---|---|
| **Un indice nella cartella** (id della scheda → percorso, grandezza, impronta SHA-256), con una copia nell'app | **scelto** [builder]: regge i nomi cambiati e i doppioni; un file importato non cambia mai contenuto, quindi bastano id e grandezza |
| Confrontare nomi e date | scartato: due file possono avere lo stesso nome, e uno rinominato si ricopierebbe |

## 7. Comportamento

### 7.1 Dove sta

Una voce **«Backup»** nel menù, sotto «Esporta», con l'icona `folder_copy`, due cartelle: quella con la nuvola farebbe pensare a internet. [proposta] La scritta «Ultimo backup» passa da «Esporta» a questa voce:

- senza cartella dice quello che dice oggi, cioè la data dell'ultimo JSON («Nessun backup ancora», «Ultimo backup: 3 giorni fa»);
- con la cartella vale la cartella: «Ultimo backup: 3 giorni fa · 12 file nuovi». Resta evidenziata dopo 14 giorni, come oggi;
- mentre lavora: «Backup in corso… 40%».

Dentro «Esporta» la riga del JSON continua a dire quando è stato fatto l'ultimo JSON.

### 7.2 La cartella

L'app crea dentro la cartella scelta una sua cartella **`MemoryStack`** e lavora solo lì. Vale anche se quella scelta è nuova e vuota, per esempio «Backup»: diventa `Backup/MemoryStack`. Usa invece proprio quella scelta, senza un doppione dentro, solo se contiene già un backup o ha «MemoryStack» nel nome (richiesta dell'utente dopo la prima prova sul Pixel). Dopo la scelta una snackbar dice dove: «Il backup andrà nella cartella MemoryStack, in Documenti.», anche se è la stessa di prima; se era sparita, «Cartella ritrovata.»

```
MemoryStack/
  LEGGIMI.txt              cos'è, cosa non toccare
  .nomedia                 niente doppioni nella Galleria
  MemoryStack.json      dati non riservati e indice dei file in chiaro
  Leggere/                 Dispensa reti.pdf …
  Immagini/                Lavagna.jpg …
  Audio/                   …
  Video/                   …
  Riservati/               8f3a…c1.cifrato …
```

- **Nomi:** quello che si legge nell'app più l'estensione. I caratteri non ammessi diventano `_`. Due uguali: «Lezione.pdf», «Lezione (2).pdf». Maiuscole e accenti non bastano a distinguerli. [proposta]
- **Rinominato nell'app:** al backup dopo si rinomina anche lì, senza ricopiarlo. [builder]
- **I file nel Cestino** restano nella cartella; eliminati per sempre, spariscono al backup dopo. [proposta]
- **I file che l'app non ha messo lei non si toccano mai.** Vale anche per un suo file che qualcuno ha cambiato, per esempio un PDF annotato dal computer: prima di cancellare o sostituire l'app controlla grandezza e data, e se la data è diversa anche l'impronta. Se non è più il suo lo lascia dov'è, e rimette l'originale con un altro nome. [builder]
- **Un file che nell'app manca** («File mancante») ma nella cartella c'è, lì resta. [builder]

### 7.3 La prima volta

1. Schermata «Backup», vuota: «Una copia fuori dall'app», «Scegli una cartella: dentro trovi i tuoi file, che si aprono anche senza MemoryStack.» Pulsanti **«Scegli la cartella»** e **«Ripristina da un backup»**.
2. Si apre il selettore di Android. Mostra solo le cartelle del telefono e delle chiavette collegate, non quelle in rete. [builder]
3. **La cartella contiene già un backup di un'altra installazione** (telefono nuovo, app reinstallata): l'app non ci scrive sopra. «Qui c'è già un backup del 20 dicembre 2026, con 214 file.» **«Ripristina»** o **«Scegli un'altra cartella»**. [proposta: così un'app vuota non può svuotarlo] Lo stesso se nella cartella ha scritto per ultimo un altro telefono, per esempio con una chiavetta usata da due.
4. **La cartella contiene un backup che non si legge:** l'app non ci scrive sopra. Rovinato: «I dati di questo backup sono rovinati. I file non riservati si aprono dal gestore file.» Fatto da un'app più nuova: «Questo backup è di una versione più recente: aggiorna l'app.» Si sceglie un'altra cartella. Se a rovinarsi è la cartella in uso, il telefono ha tutto per rifarla: il file rovinato si mette da parte con un altro nome e si riscrive. [builder]
5. Poi c'è **«Aggiorna backup»**, che la prima volta copia tutto.
6. Se la cartella è nella memoria del telefono, una riga lo ricorda: «È su questo telefono: copiala ogni tanto sul computer. Se perdi il telefono, perdi anche lei.» E tutto occupa il doppio. [proposta]

### 7.4 La password

- **Si chiede al primo backup in cui c'è qualcosa di riservato,** non prima. Chi non ha niente di riservato non la vede. [proposta]
- Pannello «Password per i contenuti riservati»: due campi, l'occhio per vederla, almeno 8 caratteri. Prima chiede l'**impronta**: se no, chi trova il telefono sbloccato metterebbe una password sua e si porterebbe via i riservati. Testo: «Senza password questi file non si aprono più, e nessuno può recuperarla: scrivila in un posto sicuro.» [proposta]
- **«Annulla» ferma il backup:** non si salta il riservato in silenzio. [builder]
- **Dimenticata, ma il telefono funziona:** «Cambia password» chiede l'impronta, non quella vecchia. Vale subito e anche per i file già cifrati, senza rifarli; se la cartella non si raggiunge non cambia niente, e lo dice. [builder] Limite: chi ha una **copia vecchia** della cartella la apre ancora con la password di prima.
- Mentre il pannello è aperto niente screenshot. [builder]
- Se il telefono perde la chiave (per esempio dopo un trasferimento a un telefono nuovo) si richiede la password una volta. Se non la si ricorda, **«Non la ricordo»**: con l'impronta se ne crea una nuova e i riservati si ricopiano tutti, dall'app. [builder]

### 7.5 «Aggiorna backup»

1. **Prima di cominciare** controlla: cartella raggiungibile, nessun import in corso, spazio. «Spazio insufficiente: servono 1,8 GB, liberi 900 MB.», con 200 MB lasciati liberi come per i video. [proposta]
2. **Se farebbe sparire molto,** lo chiede: «Dalla cartella verranno tolti 120 file e 34 note che non sono più nell'app.» **«Togli»** o **«Annulla»**. Succede per esempio dopo aver importato un backup vecchio. Molto vuol dire più di 10 file, oppure più di 10 tra note e task che siano anche più di un quarto di quelle nel backup. [builder]
   **Se l'app è vuota** e nella cartella c'è un backup, l'aggiornamento non parte proprio: «L'app è vuota, ma nella cartella c'è un backup del 23 dicembre 2026, con 9 file.» **«Ripristina»** o **«Annulla»**. [builder]
   **Guarda cosa c'è davvero nella cartella,** ogni volta: un file conta come copiato solo se è al suo posto e della grandezza giusta. Uno cancellato a mano si ricopia. [builder]
3. **Avanzamento** nella schermata: «Copio «Lezione 3»…», «5 di 12», la barra, **«Annulla»**. Di un file riservato si legge «un file riservato». Si può uscire dalla schermata e usare l'app. Lo schermo non si spegne finché si resta nella schermata. [builder]
4. Intanto **non si importano file né backup:** «C'è un backup in corso.» E al contrario, con un import in corso il backup non parte. [builder]
5. **Alla fine:** «Backup aggiornato.» La schermata dice «Ultimo backup: oggi» e «Tutti i file sono nella cartella.»
6. **Quello che non è entrato si dice per nome,** e la scritta resta nella schermata, non solo in un messaggio che sparisce: «2 file non sono nel backup: «Lezione 3» e un altro.» Il backup vale lo stesso per gli altri. [proposta] Un file riservato si nomina, perché il nome si legge già negli elenchi.
7. **Le modifiche fatte mentre copia entrano:** i dati si scrivono per ultimi, com'è l'app in quel momento. Se intanto è arrivato un file, o uno è diventato riservato, prima si copia anche quello. [builder]

**Interruzioni.** Annulla, spazio finito, cartella sparita, app chiusa: i dati e l'indice si scrivono solo alla fine, quindi **il backup di prima resta valido**, con la sua data. La schermata dice «Backup interrotto: mancano 8 file. Quello di prima è ancora buono.», o la prima volta «Backup non finito: mancano 8 file.» Rifacendolo si riparte dai file che mancano. [proposta]

### 7.6 Riservato e non riservato

- **Un file diventa riservato dopo essere stato copiato:** al backup dopo entra cifrato e **la copia in chiaro si cancella**, con il nome e l'anteprima che stavano nei dati. Fino ad allora in chiaro ci resta, quindi si dice subito, salvando: «Nella cartella di backup resta in chiaro fino al prossimo aggiornamento.» La schermata conta: «1 da proteggere». Vale anche per le note. [proposta]
- **Il contrario:** entra in chiaro, e poi si toglie il cifrato.
- La copia in chiaro si cancella come qualunque file: con strumenti da laboratorio, o in una copia della cartella fatta prima, si potrebbe ritrovare. [limite accettato]
- **Dai file cifrati si capisce solo** quanti sono, quanto pesano e quando sono stati scritti. [limite accettato]
- Restano in chiaro le categorie, anche se le usa solo qualcosa di riservato. [limite accettato]

### 7.7 Se la cartella non risponde

| Caso | Cosa si legge |
|---|---|
| Spostata, cancellata, chiavetta tolta | «La cartella non si trova. Rimettila dov'era, o sceglila di nuovo.» |
| Permesso tolto dalle Impostazioni | «L'app non può più usare la cartella: sceglila di nuovo.» |

Il pulsante diventa «Scegli la cartella». Scegliendo **la stessa cartella**, anche in un posto nuovo, l'app la riconosce e continua da dov'era. Scegliendone una vuota si copia tutto. [builder]

### 7.8 Ripristinare

Da «Backup» → **«Ripristina»** (la cartella in uso) o **«Ripristina da un backup»** (se ne sceglie una).

1. **Riepilogo:** «Backup del 20 dicembre 2026», quanti file, note e task, e **cosa manca all'app**. Se ci sono riservati e il telefono non ha la chiave, il campo della password. «Password sbagliata.» non tocca niente.
2. **Senza password** si può scegliere **«Ripristina senza i riservati»**: il resto non deve andare perso con lei. In quel caso la cartella non diventa quella dell'app, così un aggiornamento non cancella i cifrati. [proposta]
3. **App vuota** (nessuna task, nota o file, nemmeno nel Cestino): torna tutto com'era.
4. **App con dati:** si aggiunge ciò che manca. Se qualcosa c'è in tutti e due ma è diverso, si chiede: «3 elementi sono diversi da quelli del backup», con i nomi. **«Tieni quelli dell'app»** (già scelto) o **«Metti quelli del backup»**. [proposta]
   - Diverso vuol dire testo, nome, categoria, data, spunta, «Riservata». Non contano pagina e punto a cui si era arrivati, avvisi già dati e date di modifica. [builder]
   - **Ciò che nell'app è vivo non finisce mai nel Cestino,** anche se nel backup c'era. Ciò che torna nel Cestino ha di nuovo 30 giorni. [builder]
   - Le task non finite di giorni passati tornano nel loro giorno, non su oggi. Nell'app vuota invece vale il riporto di sempre. [builder]
   - Ciò che era stato eliminato per sempre torna: per l'app è qualcosa che manca.
   - Una categoria con lo stesso nome e la stessa sezione non si raddoppia. [builder]
   - Un file o una nota che sul telefono è riservato lo resta. [i file: come già per il JSON]
   - Le impostazioni restano quelle dell'app.
5. **Spazio** controllato prima, sul telefono.
6. **Ordine:** prima i dati, in un colpo solo, poi i file uno alla volta. Un file si copia a parte, si controlla con la sua impronta e solo allora va al suo posto. **Dall'app non si cancella mai niente.** [builder]
7. **Interrotto, o con file che mancano o sono rovinati:** le schede ci sono e dicono «File mancante». Il messaggio li conta: «Ripristinati 210 file. 4 non ci sono o sono rovinati: «Lezione 3» e altri 3.» Rifacendolo si completa. [proposta]
8. Alla fine, se l'app non aveva una cartella sua, quella diventa la sua cartella, con la sua password. Se ne aveva già una, resta quella: la password dell'altra serve solo per questo ripristino. Con una password mai usata su quel telefono si chiede prima l'impronta, per lo stesso motivo del §7.4: se è negata si ripristina, ma la cartella non diventa la sua. [builder]
9. **Riservati rovinati o spariti:** con la password giusta lo dice, «I riservati di questo backup sono rovinati: si può ripristinare solo il resto.», e si ripristina il resto. [builder]

L'audio in ascolto si ferma durante la scrittura dei dati, come nell'import di oggi.

**Il file `MemoryStack.json` scelto da «Importa backup»** non si importa, perché gli mancano i riservati: «Questo file fa parte di una cartella di backup: usa Backup → Ripristina.» [builder]

### 7.9 Correzioni che servono qui

- **I1** (`TODO-v1.1.md`): «Importa backup» non comincia con un import di file, un backup o un ripristino in corso, e nessun import comincia finché lui non ha finito.
- **M2:** importare un backup JSON non cancella più le impostazioni che restano sul telefono. Senza questa correzione l'app dimenticherebbe la cartella.

## 8. Dati

- **`MemoryStack.json`:** `app: 'MemoryStack-cartella'` (così le versioni di oggi lo rifiutano invece di importarlo a metà), `format: 1`, `folderId`, `writerId` (l'installazione che ci ha scritto per ultima: se è un'altra vale il §7.3.3), `exportedAt`, `data` (un backup JSON normale, schema 9, **senza** note e schede riservate), `files` (id → percorso, percorso precedente se è appena cambiato, grandezza, data del file, SHA-256) e, se c'è una password, `lock`.
- **`lock`:** algoritmo, giri e sale della password, la chiave principale chiusa, il nome del file con i dati riservati.
- **`.nomedia`** contiene il `folderId`: così un primo backup interrotto, che non ha ancora l'indice, si riconosce anche se la cartella cambia posto. Sul Pixel (Android 17) non è affidabile: Android ci riscrive il percorso della cartella [misurato]; vedi B7 in `TODO-v1.1.md`.
- **I dati riservati** (`Riservati/<nome a caso>.cifrato`): note riservate, schede riservate con anteprime, il loro indice, e le copie in chiaro ancora da cancellare. I nomi dei file cifrati sono a caso, senza legami con l'id.
- **Il diario dell'app** (impostazione `folderJournal`, resta sul telefono): cosa è già nella cartella, file per file. Il percorso si segna **prima** di creare il file e si conferma dopo: così una copia in chiaro rimasta da un'interruzione si riconosce e si può togliere. Serve a non ricopiare dopo un'interruzione, a sapere cosa togliere e a contare i file nuovi per il menù. Tiene anche il `lock`, salvato **prima** di scrivere il primo file cifrato: senza, il backup non finisce. Il `lock` buono è quello del diario; cambiando password, quello nuovo si segna prima (`pendingLock`) e poi va nella cartella. Se nella cartella torna una sua copia vecchia, i file che il diario non conosce si tolgono: possono essere copie in chiaro di qualcosa che adesso è riservato. Se il diario manca, la cartella si tratta come quella di un'altra installazione, e il ripristino lo rifà dall'indice.
- **`lastFolderBackupAt`,** anche lei locale. `lastBackupAt` resta del JSON.
- **Sul telefono, in Java:** l'indirizzo della cartella e la chiave principale chiusa dal Keystore, con il suo nome (`keyId`), che la lega al `lock` giusto. Indirizzo e chiave non passano mai dalla pagina.
- **`SCHEMA_VERSION` resta 9 e il database resta alla versione 6:** nessuna scheda cambia. I backup da 1 a 9 si leggono come prima; anche `data` passa da `parseBackup`, quindi una cartella vecchia si leggerà con le app future.

## 9. Architettura

### La cifratura [builder]

- **Dalla password alla chiave:** PBKDF2 con HMAC-SHA256, sale a caso da 16 byte, **600.000 giri**, il numero consigliato da OWASP. La password si normalizza (NFC), così gli accenti valgono sempre uguale.
- **Chiave principale:** 32 byte a caso, creata una volta, chiusa con AES-256-GCM dalla chiave della password. Cambiare password richiude solo lei. Password sbagliata: la verifica fallisce, e non si è toccato niente.
- **Sul telefono** la chiave principale è chiusa anche da una chiave del Keystore di Android, che non si può estrarre.
- **Ogni file:** formato «AES-GCM-HKDF streaming» di Tink, chiave da 256 bit, pezzi da 1 MB; come dato associato il nome del file cifrato, così due file scambiati si scoprono.
- **Log:** `loggingBehavior: 'none'` in `capacitor.config.ts`. Costo: spariscono dal log di Android anche i messaggi della pagina; restano nella console di Chrome collegata al telefono. Nei messaggi d'errore del plugin mai nomi, password o contenuti.

### Come si scrive senza rovinare

0. Se il backup di prima si era fermato mentre scriveva l'indice, per prima cosa si finisce quel passaggio: l'unica copia buona non si riapre mai in scrittura.
1. Ogni file si copia come `nome.parziale`, si porta davvero sul disco, si controlla la grandezza e si rinomina.
2. Finiti i file, i dati riservati vanno in un file cifrato con un nome nuovo.
3. `MemoryStack.json.parziale`, poi via il vecchio, poi il nome giusto. Chi legge e trova solo il `.parziale` lo usa: il vecchio si toglie solo quando il nuovo è completo.
4. **Solo ora** si rinomina e si cancella ciò che non serve più, copie in chiaro dei riservati per prime, e ognuna solo se la copia che la sostituisce è già nell'indice. Se ci si ferma qui, finisce il backup dopo. Un nome ancora occupato non si riusa nello stesso giro: due file che si scambiano il nome passano da «(2)».

### I pezzi

- **Android:**
  - `BackupFolderPlugin.java`: il ponte. Scelta, stato, elenco, copia nei due versi con avanzamento e annullamento, rinomina, cancella, testi, password;
  - `FolderTree.java`: le operazioni sulla cartella, con i percorsi al posto degli indirizzi di Android. Rifiuta nomi con `/` o `..`;
  - `SealedStream.java`: il formato cifrato. Solo Java, con i suoi test sul computer;
  - `KeyLock.java`: password e chiave principale, anche lei solo Java; `FolderKeys.java`: il Keystore.
- **`src/core/folderPlan.ts` e `folderIndex.ts`,** funzioni pure: nomi, piano (cosa copiare, rinominare, togliere), conti per il menù; lettura e scrittura dell'indice, divisione tra riservato e no.
- **`src/core/restore.ts`,** funzioni pure: cosa manca, cosa è diverso, come si uniscono due insiemi di dati.
- **`src/platform/backupFolder.ts`:** il plugin visto da TypeScript. Nel browser la cartella non c'è: la schermata dice «Si usa dal telefono.»
- **`src/ui/folderBackup.ts`, `folderUpdate.ts`, `folderRestore.ts`:** stato, backup e ripristino, fuori dalla schermata perché continuano uscendo.
- **`src/ui/screens/BackupScreen.vue`,** `components/PasswordSheet.vue`, `components/RestoreSheet.vue`; il livello `backup`.
- **`src/ui/busy.ts`:** un solo lavoro alla volta tra import di file, import JSON, backup e ripristino.
- **`src/db/repo.ts`:** l'unione dei dati in una transazione sola; `importData` tiene le impostazioni locali.

## 10. Test

- **TypeScript:** nomi (doppioni, maiuscole, accenti, caratteri vietati, lunghezza, scambio di nomi); piano (nuovo, rinominato, riservato e ritorno, eliminato, nel Cestino, mancante nell'app, grandezza diversa, diario perso); **nessun nome, testo o anteprima riservati nel JSON in chiaro**; indice rotto, a metà, più nuovo; unione (app vuota, con dati, diversi, categorie uguali, eliminati, riservati); backup 1-9 ancora letti; impostazioni locali tenute.
- **Interfaccia,** con una cartella finta in memoria: prima volta, password, annulla in ogni punto, spazio, cartella sparita, cartella di un'altra installazione, molti file da togliere, file non copiati, modifiche durante la copia (anche un file che diventa riservato), app svuotata, due cartelle con due password, file cambiati o cancellati a mano nella cartella, import e backup che si escludono, ripristino in tutti i casi del §7.8, scritte del menù.
- **Interruzione in ogni punto della scrittura,** anche due di fila: per ogni operazione, fermarsi lì, e controllare che la cartella si ripristini e che il backup dopo la sistemi.
- **Java, sul computer:** il formato cifrato letto e scritto anche da Tink; pezzi tolti, spostati, tagliati, un byte cambiato; file vuoto e lunghezze ai bordi dei pezzi; password sbagliata, con accenti.
- **Emulatore, con dati generati:** giro completo con disinstallazione e ripristino, file oltre 2 GB, disco pieno, app chiusa a metà, cartella spostata, permesso tolto, password cercata nel log.
- **Sul Pixel:** le righe [da provare], una chiavetta USB, la Galleria senza doppioni, e la prova con i dati veri: la decide l'utente, dopo una copia dei dati dell'app sul computer.

## 11. Lasciato al builder

- Se sul Pixel la password ci mette più di 3 secondi, mostrare «Controllo la password…» con la rotella; i giri non si abbassano.
- Come dividere le schermate in componenti.
