# Passaggio di consegne — Task periodici

Data: 2026-12-27. Segue `handoff-2026-12-26-backup-file.md`.
Per le regole dell'utente e l'ambiente Android vale ancora `handoff-2026-12-11.md`.

## Stato

- **Spec:** `docs/superpowers/specs/2026-12-27-task-periodici-design.md`, approvata dall'utente con il mockup `mockup/periodici.html`.
- **Piano:** `docs/superpowers/plans/2026-12-27-task-periodici.md`, 8 task, fatti tutti.
- **Esecuzione:** inline (`superpowers:executing-plans`), test prima del codice, poi la revisione di tutto il branch da un revisore con il contesto pulito.
- **Branch:** `claude/task-periodici-c9ee69`, partito da `main` a `92fbb89`, unito in `main` il 2026-12-29 senza conflitti. Nessun push.
- **Verifiche:** 1293 test verdi, `npx vue-tsc --noEmit` pulito, APK di debug compilato.
- **Sul Pixel** è installata dal 2026-12-29. Provate dall'utente la comparsa in Giornata, la spunta, «Annulla», «Salta», gli avvisi e «Non disturbare»; i dati di prima ci sono tutti. L'elenco delle prove che restano è in `TODO-v1.1.md`, «Task periodici».

## Cosa c'è di nuovo

- **«Periodica»** nel pannello della task: ogni giorno, settimana, mese, anno, oppure ogni 2-99. La volta dopo si conta dalla scadenza o da quando la si completa.
- **Sta sempre in Più avanti,** e il giorno della scadenza compare da sola in Giornata. Non fatta, si riporta come le altre; se arriva la scadenza dopo, resta una volta sola.
- **La spunta** dice quando torna. «Salta questa volta», «Rimanda a Più avanti» ed «Elimina la periodica» hanno tutte «Annulla».
- **Un avviso** il giorno della scadenza, all'orario delle Impostazioni, anche senza «Importante».
- **Per tutte le task:** il chip «Oggi», l'anno nelle scadenze a più di 6 mesi, «Annulla» e «Salva» fermi in fondo a ogni pannello.
- **Dati:** database alla versione 7, backup schema 10 (legge anche da 1 a 9).

## Come è fatto

La periodica e le sue volte sono task diverse. La periodica sta in Più avanti con `repeat`; ogni volta è una task normale della Giornata con `periodicId`. Così riporto, Archivio, Cestino ed export funzionano come prima. Una volta fatta, saltata o rimandata ha `location: 'past'`: è storico, e non si rilegge a ogni tocco. La volta in corso ha sempre la stessa scadenza della periodica, e non è mai più di una.

| Dove | Cosa |
|---|---|
| `src/core/repeat.ts` | Le date e le parole della ripetizione. Funzioni pure. |
| `src/db/periodics.ts` | Tutte le regole sul database: volta in corso, spunta, salta, accendi, spegni. `repo.ts` le chiama. |
| `src/core/reminders.ts`, `src/platform/reminders.ts` | Gli avvisi: le prossime 14 scadenze di ognuna, al massimo 400 in tutto. |
| `ImportantChannelPlugin.java` | Anche il canale «Periodiche». |
| `src/core/restorePeriodics.ts` | L'unione con un backup: a parità di ripetizione vince la periodica andata più avanti. |
| `src/ui/components/RepeatFields.vue`, `TaskSheet.vue` | Il pannello. |

## Decisioni prese durante l'esecuzione

- **Spuntare una casella già in quello stato non fa niente,** per ogni task: un doppio tocco avrebbe saltato una data.
- **Spostando l'orario degli avvisi più tardi,** dopo che quello di oggi è già arrivato, una periodica ancora da fare avvisa di nuovo al nuovo orario. Costo: un avviso in più quel giorno.
- **«Periodica» accesa solo nel backup** su una task che nell'app è normale: con tutte e due le scelte la task diventa la volta della periodica che arriva, altrimenti ce ne sarebbero due uguali in oggi. Costo: con «Tieni quelli dell'app» quella task torna comunque periodica.
- **I testi dicono «l'8 feb» e «l'11 feb»,** non «il 8».

## Limiti noti

- Se il telefono è spento all'orario dell'avviso, quell'avviso si perde. La task è comunque in Giornata.
- Ad app mai aperta gli avvisi finiscono dopo 14 scadenze, o dopo una sola se si conta da quando la si completa.

## Revisione finale

Nessun difetto critico. Corretti i tre importanti, i primi due con i test:

- togliere la spunta di oggi poteva riprendere la scadenza di una volta fatta in anticipo giorni prima;
- ripristinando un backup con «Metti quelli del backup» si perdevano le spunte di una task diventata periodica dopo il backup, o di una periodica poi eliminata;
- la Giornata rileggeva tutto lo storico delle periodiche: con 5 quotidiane e due anni di storico, da 1,26 s a 5 ms per aggiornamento (Chrome sul computer, dati generati). Un test controlla che le volte fatte diventino storico; i tempi sul Pixel non sono misurati.

**Rimandati allora, corretti il 2026-12-29:** da P1 a P5 in `TODO-v1.1.md`.

**Lasciati come sono:**

- con la stessa ripetizione, una scadenza anticipata a mano nell'app dopo il backup torna quella del backup, più avanti, senza dirlo: è la regola «vince chi è andato più avanti» (spec §8);
- con «Metti quelli del backup» e una ripetizione diversa, tornano da fare anche le volte già fatte (spec §8), come per ogni task normale;
- spegnendo e riaccendendo «Periodica» si perde «Fatta l'ultima volta»;
- ripristinata dal Cestino, il conto «Da N giorni» riparte.
