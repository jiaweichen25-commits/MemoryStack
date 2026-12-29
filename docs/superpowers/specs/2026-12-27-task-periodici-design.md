# MemoryStack — Task periodici

- Data: 2026-12-27
- Stato: **approvata** dall'utente il 2026-12-27, insieme al mockup `mockup/periodici.html`
- Parte da: `main` a `92fbb89` (1.1 completa). Estende le spec precedenti; dove non concordano, vale questo documento.
- Legenda: **[utente]** = deciso dall'utente · **[proposta]** = proposta, da approvare · **[builder]** = scelta tecnica

## 1. Intento

Parole dell'utente: «un toggle in Più avanti per task periodici che mi avvisa durante la scadenza e va in task, poi la completo e si resetta il testo, ma resta in Più avanti».

Serve per ciò che torna: pagare qualcosa ogni mese, un controllo ogni anno, un ripasso ogni settimana. Oggi l'utente dovrebbe riscrivere la task ogni volta, e ricordarsi quando.

**Parole usate qui.** La **periodica** è la riga che resta in Più avanti. Una **volta** è la sua comparsa in Giornata: si fa, si riporta e si archivia come ogni task.

## 2. Obiettivi

1. La periodica resta sempre in Più avanti, con la sua prossima scadenza. [utente]
2. Il giorno della scadenza arriva un avviso e la task è in Giornata. [utente]
3. Completata, torna da fare alla data dopo, con lo stesso titolo. [utente]
4. Si ripete ogni giorno, settimana, mese, anno, o ogni N di questi. [utente]
5. Ogni volta fatta resta nel suo giorno e in Archivio; aprendo la periodica si legge «Fatta l'ultima volta: 5 gen». [utente]

## 3. Non-obiettivi

- Più giorni nella stessa settimana (lunedì e giovedì): servono due task. [proposta]
- «Il primo lunedì del mese», «l'ultimo giorno lavorativo», una data di fine, un numero massimo di volte.
- Un campo di appunti da svuotare. [utente]
- Statistiche, serie di giorni consecutivi, recupero delle volte saltate. [utente: quelle perse non si recuperano]
- Un'ora diversa per ogni task: vale l'orario degli avvisi delle Impostazioni. [utente]
- Dire nel PDF e nel CSV che una task è periodica.

## 4. Anti-obiettivi (fallimento anche se tutto funziona)

- **Due copie della stessa periodica in Giornata**, in qualunque modo ci si arrivi.
- **La scadenza scivola**: una mensile del 31 che dopo febbraio resta al 28.
- **Un tocco sbagliato sposta la scadenza** e togliere la spunta non la rimette com'era.
- **Un avviso per una volta già fatta**, o nessun avviso il giorno della scadenza.
- **L'aggiornamento perde dati**, o un backup vecchio non si importa più.

## 5. Vincoli

Quelli delle spec precedenti: offline, italiano, un solo utente, Pixel 8a con Android 17. In più: non c'è nessun processo in background. Gli avvisi si programmano prima; la task entra in Giornata quando l'app si apre.

## 6. Approcci considerati

| Approccio | Pro | Contro | Esito |
|---|---|---|---|
| **La periodica e le sue volte sono task diverse.** La periodica resta in Più avanti; ogni volta è una task normale della Giornata, legata alla periodica. | Riporto, spunta, riordino, Archivio, Cestino ed export funzionano già. Eliminata la periodica, lo storico resta da solo. I titoli dello storico restano quelli di allora. | Titolo e categoria vanno tenuti uguali tra la periodica e la volta in corso. | **scelto** [builder] |
| Una task sola, con tante voci nei giorni | Nessuna riga in più | Eliminarla nasconde lo storico; «Riportata» e la spunta nei giorni passati confondono una volta con l'altra; la task sarebbe insieme in Più avanti e in Giornata, cosa che oggi è impossibile | scartato |
| Creare in anticipo le prossime volte | Il futuro si vede | Task in giorni futuri (fuori dal prodotto), copie da correggere a ogni modifica | scartato |

## 7. Comportamento

### 7.1 Il pannello

- **Interruttore «Periodica»** sotto la scadenza e sopra «Importante», nel pannello della task: in Più avanti [utente] e in Giornata [proposta].
- **Acceso**, compaiono sotto:
  - **Ripetizione:** i chip `Giorno` `Settimana` `Mese` `Anno` `Ogni…`, uno scelto (di partenza `Mese`). `Ogni…` apre un numero da 2 a 99 con − e +, e l'unità: giorni, settimane, mesi, anni. [utente: scelte; proposta: forma]
  - **La volta dopo si conta:** `Dalla scadenza` (di partenza) o `Da quando la completo`. [utente]
  - Una riga che fa l'esempio con le scelte del momento: «Se la completi oggi, torna il 5 feb». [proposta]
- **Una periodica ha sempre una scadenza.** Accendendo l'interruttore senza scadenza, diventa oggi, e si vede dal chip scelto; finché è periodica la scadenza si cambia ma non si toglie. L'etichetta diventa «Prossima scadenza». [proposta]
- **Chip «Oggi»** tra le scadenze, prima di «Domani», per tutte le task. Era tra le migliorie consigliate. [proposta]
- **Permesso:** accendendo «Periodica» l'app chiede quello delle notifiche, se manca. Negato: l'interruttore resta acceso e compare «Notifiche spente: attivale per ricevere l'avviso», come per «Importante». [proposta]
- **«Annulla» e «Salva»** restano fermi in fondo al pannello mentre il resto scorre: con i campi nuovi non ci starebbe più tutto. [proposta]
- **«Fatta l'ultima volta: 5 gen»** sotto il titolo del pannello; prima della prima volta non c'è niente. [utente]

### 7.2 Le righe

- **Più avanti:** la periodica sta nel gruppo della sua categoria, ordinata per scadenza come le altre. Riga di supporto: `[campanella] Importante · [repeat] Ogni mese · Entro 5 feb`.
- **Se la volta è già in Giornata**, al posto di «In oggi» c'è la scritta «In giornata», che non si tocca. [proposta]
- **Giornata:** la riga della volta ha `[repeat] Ogni mese` dopo «Importante» e prima della categoria. Fatta, tiene solo la categoria, come ogni task. [proposta]
- **Anno nelle date lontane:** una scadenza a più di 6 mesi si scrive con l'anno («Entro 27 dic 2027»), per tutte le task. Senza, un'annuale appena fatta sembrerebbe scadere subito. [proposta]

### 7.3 Quando entra in Giornata

- Il giorno della scadenza, all'apertura dell'app o a mezzanotte se è aperta, dopo le task riportate. Se l'app si apre giorni dopo, entra quel giorno, con la scadenza passata in rosso. [utente]
- **Non fatta**, passa al giorno dopo con il riporto di sempre («Da ieri»). [utente]
- **Se arriva la scadenza dopo e la volta è ancora lì**, resta quella sola, e la sua scadenza diventa la nuova. Vale solo contando dalla scadenza: contando dal completamento, la data dopo non esiste finché non la fai. [utente: una sola; proposta: il resto]
  - Settimanale del 5 gennaio, non fatta: il 12 la riga dice «Da 7 giorni · Scade oggi», il 14 «Da 9 giorni · Scaduta lun 12».
- **«In oggi»** la porta in Giornata prima del tempo; in Più avanti resta, con la stessa scadenza. Non fatta, si riporta ogni giorno come le altre, anche prima della scadenza. [proposta]

### 7.4 Completarla

- **La data dopo**, contando dalla scadenza: la prima data della serie che viene **dopo** sia la scadenza sia il giorno in cui l'hai fatta. Contando dal completamento: il giorno in cui l'hai fatta più l'intervallo. [utente]

| Scadenza | Fatta | Dalla scadenza | Da quando la completo |
|---|---|---|---|
| 5 gen, ogni mese | 8 gen | 5 feb | 8 feb |
| 5 gen, ogni mese | 3 gen, in anticipo | 5 feb | 3 feb |
| 5 gen, ogni settimana | 14 gen | 19 gen | 21 gen |
| 31 gen, ogni mese | 31 gen | 28 feb, poi 31 mar | 28 feb |
| 29 feb 2028, ogni anno | 29 feb 2028 | 28 feb 2029 … 29 feb 2032 | 28 feb 2029 |

- **Il giorno in cui l'hai fatta** è quello della tab in cui la spunti.
- **Snackbar** dopo la spunta: «Fatta. Torna il 5 feb» («domani», «ven 1»), con «Annulla». [proposta]
- **Spunta nella tab di ieri o dell'altro ieri:** la copia riportata in oggi sparisce, come per ogni task. Se la data dopo è già arrivata, oggi compare la volta nuova. Una quotidiana fatta ieri e spuntata stamattina: ieri è fatta, quella di oggi è da fare. [proposta]
- **Spuntare in un giorno passato una volta tolta dalla Giornata** (saltata, rimandata, sostituita): [proposta]
  - se la sua scadenza è ancora quella da fare della periodica, conta come completarla, e un'eventuale altra volta in corso esce dalla Giornata;
  - altrimenti cambia solo quel giorno. In tutti e due i casi «Fatta l'ultima volta» prende la data più recente.

### 7.5 Annullare

«Annulla» rimette tutto com'era: spunta, scadenza, «ultima volta», volta nuova. Togliere la spunta, anche molto dopo, segue tre regole: [proposta]

| Tolgo la spunta… | Succede |
|---|---|
| nella tab di **oggi** | in oggi ce n'è di nuovo una da fare, e la periodica riprende la sua scadenza. La volta dopo, se era già comparsa, sparisce |
| in un **giorno passato**, e da allora la serie non è andata avanti | torna da fare e si riporta in oggi, al posto della volta dopo se era già comparsa |
| in un **giorno passato**, e la serie è già andata avanti (fatta, saltata o cambiata dopo) | è «non fatta» in quel giorno, e basta: niente torna in oggi, la scadenza non cambia |

- «La serie non è andata avanti» vuol dire: la scadenza della periodica è ancora quella che quella spunta aveva prodotto.
- **Due volte fatte nello stesso giorno** (quella scaduta e quella dopo, portata in anticipo): qualunque spunta si tolga in oggi, da fare torna **l'ultima fatta**. Le due volte si scambiano scadenza e «ultima volta».
- Se la stessa volta risulta fatta anche in un giorno dopo, resta fatta: cambia solo il giorno toccato.
- Se risulta fatta anche in un giorno **prima** (fatta ieri, ma spuntata oggi per sbaglio), vale quello: la riga di oggi sparisce e la data dopo si conta da quel giorno. Non vale per una spunta di prima che la task fosse riportata in oggi: lì è da rifare. [approvato il 2026-12-29, anche per le task normali]
- «Fatta l'ultima volta» si ricalcola sempre dalle spunte rimaste.
- Una volta che torna in corso prende titolo, categoria e «Importante» di adesso dalla periodica.

### 7.6 Toglierla dalla Giornata

Dal pannello della volta in corso, al posto di «Rimanda a Più avanti»: [proposta]
- **È scaduta o scade oggi → «Salta questa volta»**, con la doppia freccia avanti (`keyboard_double_arrow_right`) [utente]**.** Esce dalla Giornata e la periodica passa alla data dopo, come se l'avessi fatta oggi, ma «Fatta l'ultima volta» non cambia. Snackbar «Saltata. Torna il 5 feb» con «Annulla».
- **L'avevi portata tu in anticipo → «Rimanda a Più avanti».** Esce dalla Giornata e la scadenza resta: tornerà quel giorno.
- **«Elimina la periodica»** la manda nel Cestino, come da Più avanti, con la volta di oggi. Snackbar «Periodica eliminata» con «Annulla».

Nei giorni passati in cui non è stata fatta resta scritta come non fatta.

**Una volta già fatta o saltata**, aperta da una tab, ha un pannello ridotto: titolo, categoria, «Elimina», e «Fa parte di una periodica. Ripetizione e scadenza si cambiano da Più avanti.» Ciò che si cambia lì vale solo per quella volta.

### 7.7 Eliminare e ripristinare

- **Eliminando la periodica, le volte già fatte restano** nei loro giorni e in Archivio. [proposta già detta all'utente]
- **Nel Cestino** c'è una riga sola, la periodica. La volta in corso esce da oggi e non va nel Cestino; i giorni passati in cui era riportata restano. Ripristinata la periodica, torna in Più avanti; se la scadenza è arrivata, rientra anche in Giornata.
- **Cancellata per sempre**, le volte fatte restano come task normali. Lo stesso vale per una volta a cui si toglie la spunta quando la periodica non c'è più: torna da fare come una task normale.
- **Pulizia automatica dell'Archivio:** manda via le giornate vecchie come oggi. «Fatta l'ultima volta» resta, perché è scritta sulla periodica.

### 7.8 Modificarla

- Il pannello è lo stesso, aperto da Più avanti o dalla volta in corso: si cambia la periodica, e la volta in corso con lei. [proposta]
- **Titolo e categoria:** cambiano nella periodica e nella volta in corso, anche nei giorni in cui è stata riportata. Le volte già fatte tengono quelli di allora. [proposta]
- **Scadenza:** la serie riparte dalla nuova data. Se la volta era in Giornata perché scaduta e la data nuova è futura, esce dalla Giornata. Se l'avevi portata tu, resta. [proposta]
- **Ripetizione:** la prossima scadenza resta quella che si legge; cambia ciò che viene dopo.
- **Salvare senza toccare scadenza e ripetizione non sposta niente**, nemmeno il giorno del mese: una mensile del 31 che ora scade il 28 febbraio torna al 31 marzo anche dopo aver corretto il titolo. [builder]

### 7.9 Accendere e spegnere «Periodica»

- **Accesa su una task di Più avanti:** resta lì; se scade oggi o prima, entra anche in Giornata.
- **Accesa su una task della Giornata, da fare:** compare anche in Più avanti. In Giornata resta, al suo posto, se scade oggi o prima; se la scadenza è futura ne esce, con la snackbar «In Più avanti: torna ven 1». [proposta]
- **Accesa su una task già fatta:** quella conta come prima volta. Con la scadenza a oggi, la prossima è già la data dopo. [proposta]
- **Una periodica nuova creata dalla Giornata** segue la stessa regola: con la scadenza futura sta solo in Più avanti, e la stessa snackbar lo dice. La tab da cui si crea non conta. [proposta]
- **Spenta:** resta una sola task normale, con la sua scadenza: in Giornata se la volta era lì, altrimenti in Più avanti. Le volte fatte restano. [proposta]

### 7.10 Avvisi

- **Quando:** il giorno della scadenza, all'orario degli avvisi, sempre. [utente] **Uno solo**, anche con «Importante»: l'avviso del giorno prima resta solo per le task non periodiche. [utente, 2026-12-27]
- **Testo:** «Scade oggi», sotto il titolo della task. Un tocco apre la Giornata.
- **Senza «Importante»** l'avviso rispetta «Non disturbare»; con «Importante» può scavalcarlo, se autorizzato. Il dialog di «Non disturbare» compare quindi solo accendendo «Importante». [proposta già detta all'utente]
- **Un secondo canale di Android, «Periodiche»**, con suono e comparsa in alto, senza il permesso di scavalcare. Le periodiche importanti usano il canale «Importante», la cui descrizione diventa «Avvisi delle task importanti».
- **Se l'app resta chiusa:** contando dalla scadenza sono già programmati gli avvisi delle prossime **14** scadenze (due settimane per una quotidiana, più di un anno per una mensile), e si rinnovano a ogni apertura. Contando dal completamento ce n'è uno solo. [proposta]
- **Un orario già passato non si recupera:** una periodica creata alle 15 con scadenza oggi è già in Giornata, e l'avviso comincia dalla volta dopo. [proposta]
- **Limite: telefono spento all'orario dell'avviso.** Quell'avviso si perde: il plugin, dopo il riavvio, rimette solo quelli futuri. La task si trova comunque in Giornata aprendo l'app, e l'avviso della scadenza dopo arriva. [proposta]
- **Avvisi già comparsi nella tendina:** quelli di giorni passati, o di una volta non più da fare, spariscono quando l'app ricalcola gli avvisi. Una quotidiana non ne accumula una fila. [proposta]
- **Spenta «Periodica» su una task importante** che scade oggi, a orario passato: non arriva un secondo avviso.
- **Fatta, saltata, eliminata o spenta:** i suoi avvisi non arrivano. Fatta in anticipo, non arriva quello della scadenza originale.
- **Impostazioni:** sotto «Orario degli avvisi» si legge «Il giorno prima per le importanti, il giorno stesso per le periodiche».

### 7.11 Pallino delle scadenze

Le periodiche **non accendono mai** il pallino rosso sul menù e su Più avanti. Serve a ricordare ciò che aspetta in Più avanti; una periodica arriva in Giornata da sola, e una quotidiana lo terrebbe sempre acceso. [proposta]

### 7.12 Mezzanotte, ora legale, orologio

- **Mezzanotte con l'app aperta:** prima il riporto, poi entrano le periodiche del giorno nuovo.
- **Ora legale:** si contano giorni di calendario, mai millisecondi; l'orario dell'avviso è quello locale di quel giorno.
- **Telefono portato indietro di un giorno:** niente si sposta né si duplica.

## 8. Dati

**Task**, tre campi nuovi e un valore in più:

```ts
interface Repeat {
  every: number                              // 1…99
  unit: 'day' | 'week' | 'month' | 'year'
  from: 'due' | 'done'                       // da dove si conta la volta dopo
  day: number                                // il giorno del mese voluto, 1…31: la mensile del 31 torna al 31 dopo febbraio
}
repeat: Repeat | null        // non null: è una periodica (location 'later')
periodicId: string | null     // l'id della periodica di cui questa è una volta
lastDone: DateKey | null     // periodica: l'ultima volta fatta. Volta: quella prima di lei, per tornare indietro
location: 'day' | 'later' | 'past'
```

- **`location: 'past'`:** una volta che non è più da fare (saltata, rimandata, sostituita): restano solo i suoi giorni passati. Il riporto la ignora e non sta in Più avanti.
- **Chi tiene l'id** accendendo e spegnendo (§7.9), perché storico e backup restino coerenti:
  - accesa su una task senza voci nei giorni: la riga stessa diventa la periodica;
  - accesa su una task con voci: quella diventa la volta, e la periodica è una riga nuova;
  - spenta: resta la riga della periodica, che riceve le voci della volta in corso; la riga della volta si toglie.
- **`due` della periodica** è la scadenza della volta da fare; non si riscrive quando passa la scadenza dopo. Quella da mostrare si calcola (§9). La volta in corso ha sempre lo stesso `due`.
- **La volta in corso** di una periodica: non eliminata, `location: 'day'`, con la voce più recente da fare. **Mai più di una.**
- **Database:** versione 7, con l'indice `periodicId`. Le task di prima ricevono `repeat: null`, `periodicId: null`, `lastDone: null` (`core/upgrade.ts`).
- **Backup JSON e cartella:** `SCHEMA_VERSION` 10; si leggono ancora tutti quelli da 1 a 9.
- **Importare un JSON:** sostituisce tutto; dopo, le periodiche scadute entrano in Giornata.
- **Ripristino dalla cartella (unione):**
  - **vince la più avanti:** se la ripetizione è uguale, scadenza e ultima volta vengono sempre dal lato andato più avanti, e una volta fatta da una parte resta fatta. Un backup vecchio non fa rifare ciò che è già fatto; [proposta]
  - la scelta tra le due versioni riguarda titolo, categoria, «Importante» e ripetizione. Se la ripetizione è diversa, la versione scelta porta con sé anche scadenza e ultima volta; `repeat` e `location` si prendono sempre insieme;
  - una differenza solo di avanzamento non si segnala tra le cose diverse;
  - una volta che manca nell'app entra solo come storico, se la sua periodica nell'app c'è già, anche nel Cestino: non rientra nella Giornata di oggi;
  - se dopo l'unione ce n'è più d'una in corso, vale quella con la scadenza della periodica; le altre diventano `'past'`, senza la voce di oggi;
  - nell'elenco delle cose diverse, una periodica e le sue volte sono un nome solo.
- **PDF e CSV:** stesse colonne. In Più avanti e per la volta in corso, la scadenza è quella mostrata nell'app; le volte fatte hanno quella della loro volta.
- **Pulizia:** insieme agli avanzi del Cestino spariscono, dopo 30 giorni, le volte `'past'` rimaste senza nessuna voce.

## 9. Architettura

- **`src/core/repeat.ts`** (nuovo), funzioni pure, senza database:
  - `step(due, repeat, k)`: la data k intervalli dopo; mesi e anni si fermano a fine mese e ripartono da `day`;
  - `currentDue(task, today)`: la scadenza da mostrare, cioè l'ultima data della serie già arrivata, o `due` se è futura;
  - `nextDue(due, repeat, doneOn)`: la data dopo (§7.4);
  - `upcomingDues(task, from, n)`: le prossime n, per gli avvisi;
  - `repeatLabel(repeat)`: «Ogni mese», «Ogni 2 settimane».
- **`src/db/repo.ts`:**
  - `placePeriodics()`, dentro `runRollover` ma **ogni volta**, non solo la prima del giorno: per ogni periodica con `due` arrivato si assicura che ci sia una volta in corso, e a **ogni** volta in corso, anche non ancora scaduta, dà una voce in oggi. Ripeterla non fa niente;
  - ripristinare dal Cestino passa da qui: se una volta in corso c'è già, resta quella e la periodica ne prende il `due`;
  - la stessa regola, per una sola periodica, dentro ogni azione che può farla scadere: salvare, spuntare in un giorno passato;
  - `setDone`, `bringToday`, `deleteTask`, `restore` riconoscono periodica e volta; nuova `skipPeriodic`; ogni azione è in un'unica transazione, e il suo «Annulla» rimette le righe com'erano;
  - `dayEntries` dà a ogni voce la sua periodica (`periodic: Task | null`), solo per la volta in corso;
  - `reminderTasks` esclude una volta solo se la sua periodica c'è, non è nel Cestino e ha ancora `repeat`: per lei parla la periodica. Altrimenti la volta è una task normale, con i suoi avvisi.
- **`src/core/reminders.ts`:** `PlannedReminder` prende il canale; per le periodiche una lista di avvisi futuri, senza `remindedDue`. Spegnendo «Periodica» con la scadenza a oggi e l'orario passato si segnano `remindedDue` e `remindedAt`, così non ne parte un altro. Un avviso di oggi il cui orario è appena passato resta tra quelli da non cancellare, se la volta è ancora da fare. Un id per periodica e data. In tutto non più di 400 avvisi, i più vicini (Android ne ammette 500).
- **`src/platform/reminders.ts`:** prima programma gli avvisi nuovi (lo stesso id sostituisce il vecchio), poi cancella solo gli id non più in elenco: se il ricalcolo si interrompe non resta mai senza avvisi. Toglie dalla tendina quelli superati con `removeDeliveredNotificationsById`.
- **`src/core/restore.ts`:** le regole di §8.
- **Android:** `ImportantChannelPlugin` crea anche il canale «Periodiche» (`periodic`).
- **`src/ui`:** un componente per la ripetizione (`RepeatFields.vue`), `TaskSheet`, `DueChips`, `TaskRow`, `LaterScreen`, `DayScreen`, `App.vue` (pallino), testo delle Impostazioni.

## 10. Test

- **Date:** la tabella di §7.4; 30, 31 e 29 febbraio su più anni; ogni 2 mesi e ogni 3 settimane; assenze lunghe; cambio dell'ora.
- **Repository:** ogni riga di §7.3–7.9, ognuna con il suo «Annulla» che riporta le righe identiche; con sequenze casuali di azioni e giorni, dopo ogni passo: mai due volte in corso, mai una periodica scaduta senza la sua volta in oggi, mai una scadenza diversa tra le due (le stesse tre prove già passate sul mockup).
- **Avvisi:** 14 date, «Importante» cambia canale e non il numero, fatta in anticipo, saltata, orario passato, spenta dopo l'orario, avvisi superati tolti dalla tendina, ricalcolo un attimo dopo l'orario, tetto di 400.
- **Dati:** database dalla 6 alla 7; backup da 1 a 9; unione con la periodica più avanti o più indietro nel backup, con ripetizione uguale e diversa, e con «Periodica» accesa o spenta da un lato solo.
- **Interfaccia:** pannello, righe, snackbar, pallino, pannello ridotto.
- **Sul telefono:** avviso all'orario con l'app chiusa; la quotidiana per due giorni senza aprire l'app; «Non disturbare» con e senza «Importante»; dopo un riavvio; aggiornamento sopra i dati veri.

## 11. Lasciato al builder

- Dove si mette di preciso la voce della volta nuova quando prende il posto di un'altra.
- Come si confrontano due ripetizioni nell'unione.
- L'aspetto esatto del numero con − e +, nei limiti del mockup.
