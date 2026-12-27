# Task periodici — piano di sviluppo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una task di Più avanti può ripetersi: avvisa il giorno della scadenza, entra in Giornata, e completata torna da fare alla data dopo.

**Architecture:** la periodica è una `Task` in Più avanti con `repeat`; ogni volta è una `Task` normale legata da `periodicId`. Le date sono funzioni pure (`core/repeat.ts`); le regole sul database stanno in un file nuovo (`db/periodics.ts`) attorno a una sola funzione che rimette a posto una periodica, `settle`, e `repo.ts` la chiama. Avvisi, unione ed export leggono gli stessi campi.

**Tech Stack:** Vue 3, TypeScript strict, Dexie 4, Capacitor 9 con `@capacitor/local-notifications` 9.0.1, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-task-periodici-design.md` (approvata). Aspetto: `mockup/periodici.html`.

## Global Constraints

- Offline, italiano, un solo utente. Nessuna dipendenza nuova.
- «Mai due volte in corso» della stessa periodica, da qualunque azione.
- Ogni azione del repository è in un'unica transazione; ogni «Annulla» rimette le righe com'erano.
- Un solo avviso, il giorno della scadenza, all'orario delle Impostazioni; 14 scadenze avanti (1 se si conta dal completamento); al massimo 400 avvisi in tutto.
- Database 7, `SCHEMA_VERSION` 10; i backup da 1 a 9 si leggono ancora.
- Test prima del codice. Ogni file si apre con un commento in italiano su cosa fa; il `README.md` della cartella si aggiorna nello stesso commit. `DESIGN.md` è CRLF, gli altri LF.
- Solo dati inventati. Commit senza firme di Claude. Mai push, unione o installazione sul telefono.

**Verifica di ogni task:** `npx vitest run <file del task>` → PASS, poi `npx vue-tsc --noEmit` → nessun errore.

## Review Focus

1. «Annulla» toccato dopo la mezzanotte, quando il riporto è già passato: resta una volta sola, in oggi (Task 3).
2. App chiusa per tre mesi con una quotidiana: una volta sola, «Scade oggi», nessuna fila di avvisi (Task 3, 5).
3. Due tocchi veloci su «In oggi», «Salta» o sulla casella: il secondo non salta un'altra data e non dà errore (Task 3, 4).
4. Categoria eliminata, o diversa nell'unione, mentre una volta è in corso: periodica e volta restano d'accordo (Task 3, 6).
5. Pannello aperto prima di mezzanotte e salvato dopo, senza toccare la data: la serie non si sposta (Task 4, 7).

## File

| File | Cosa |
|---|---|
| `src/core/repeat.ts` (nuovo) | date e parole della ripetizione |
| `src/db/periodics.ts` (nuovo) | le regole sul database: volta in corso, `settle`, spunta, salta, accendi, spegni |
| `src/ui/components/RepeatFields.vue` (nuovo) | i campi «Ripetizione» e «La volta dopo si conta» |
| `src/core/{model,dates,later,upgrade,reminders,restore}.ts`, `src/core/export/{backup,rows,csv,pdf}.ts` | campi, testi, avvisi, unione, export |
| `src/db/{schema,repo}.ts` | versione 7, chiamate a `periodics` |
| `src/platform/reminders.ts`, `ImportantChannelPlugin.java` | canale «Periodiche», avvisi superati |
| `src/ui/…` | pannello, righe, schermate, pallino, Impostazioni, `styles/base.css` |

---

### Task 1: Le date della ripetizione

**Files:** Create `src/core/repeat.ts`, `tests/core/repeat.test.ts` · Modify `src/core/model.ts`, `src/core/dates.ts`, `tests/core/dates.test.ts`, i due README

**Produces:**
```ts
// model.ts
export interface Repeat { every: number; unit: 'day' | 'week' | 'month' | 'year'; from: 'due' | 'done'; day: number }
// repeat.ts
export type RepeatChoice = Omit<Repeat, 'day'>
export function step(due: DateKey, repeat: Repeat, times: number): DateKey
export function currentDue(t: { due: DateKey | null; repeat: Repeat | null }, today: DateKey): DateKey | null
export function nextDue(due: DateKey, repeat: Repeat, doneOn: DateKey): DateKey
export function upcomingDues(due: DateKey, repeat: Repeat, from: DateKey, n: number): DateKey[]   // da `from` compreso
export function withDay(choice: RepeatChoice, due: DateKey, before: { repeat: Repeat; due: DateKey } | null): Repeat
export function sameRepeat(a: RepeatChoice, b: RepeatChoice): boolean                            // every, unit, from
export function repeatLabel(r: RepeatChoice): string
// dates.ts
export function returnLabel(k: DateKey, today: DateKey): string   // 'oggi', 'domani', 'ven 8', 'il 5 feb'
export function lastDoneLabel(k: DateKey, today: DateKey): string // 'oggi', 'ieri', '5 gen'
```
`withDay`: il giorno voluto è quello di `due`; resta quello di prima solo se `due` è la data che si leggeva, la ripetizione di prima era a mesi o anni, e `due` è un fine mese più corto. `shortDate` aggiunge l'anno oltre 183 giorni.

- [ ] **Step 1: Test**
```ts
// repeat.test.ts — ogni riga di §7.4
test.each([
  ['2027-01-05', 1, 'month', '2027-01-08', '2027-02-05', '2027-02-08'],
  ['2027-01-05', 1, 'month', '2027-01-03', '2027-02-05', '2027-02-03'],
  ['2027-01-05', 1, 'week', '2027-01-14', '2027-01-19', '2027-01-21'],
  ['2027-01-31', 1, 'month', '2027-01-31', '2027-02-28', '2027-02-28'],
  ['2028-02-29', 1, 'year', '2028-02-29', '2029-02-28', '2029-02-28'],
])('%s ogni %i %s, fatta il %s', …)               // nextDue con from 'due' e con from 'done'
test('la mensile del 31 torna al 31 marzo; la 29 febbraio torna al 29 nel 2032')
test('ogni 2 mesi, ogni 3 settimane; a cavallo dell\'ora legale (28 marzo, 31 ottobre 2027)')
test('currentDue: l\'ultima data arrivata; futura resta; \'done\' non cambia; non periodica resta')
test('upcomingDues: 14 date da oggi compreso; con due passata riparte dalla serie')
test('withDay: il 28 feb di una mensile del 31 tiene 31; da settimanale a mensile prende il giorno della data')
test('repeatLabel: «Ogni giorno», «Ogni 2 settimane», «Ogni 3 mesi», «Ogni anno»')
// dates.test.ts
test('shortDate: a 183 giorni senza anno, a 184 con l\'anno'); test('returnLabel e lastDoneLabel')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: le date delle task periodiche`

### Task 2: Campi, database 7 e backup 10

**Files:** Modify `src/core/model.ts`, `src/core/upgrade.ts`, `src/db/schema.ts`, `src/core/export/backup.ts`, `src/db/repo.ts` (`addTask`), `tests/db/{helpers,migration,backup}.test.ts`, `tests/fixtures/sample.ts`, `tests/core/{upgrade,export,restore}.test.ts`

**Produces:** in `Task`: `repeat: Repeat | null`, `periodicId: string | null`, `lastDone: DateKey | null`, `location: 'day' | 'later' | 'past'`; indice `periodicId`; `EntryView.periodic: Task | null` (per ora sempre `null`).

- [ ] **Step 1: Test**
```ts
test('dalla 6 alla 7: repeat, periodicId e lastDone null, il resto uguale; l\'indice periodicId funziona')  // verno 7
test('un backup da 1 a 9 prende i tre campi; uno da 10 li tiene com\'erano; 11 si rifiuta')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS, con tutta la suite. **Step 5: Commit** — `feat: i campi delle task periodiche, database 7 e backup 10`

### Task 3: La volta in corso, la spunta e il riporto

**Files:** Create `src/db/periodics.ts`, `tests/db/periodics.test.ts` · Modify `src/db/repo.ts`

**Produces:**
```ts
// periodics.ts: dentro una transazione su tasks ed entries
export function createPeriodics(db: SessionDb, base: { stamp; now(): number; today(): DateKey; nextOpenPosition(d: DateKey): Promise<number> }): {
  of(task: Task): Promise<Task | null>                    // la periodica viva di una volta
  current(periodicId: string): Promise<Task | undefined>  // la volta in corso
  settle(periodicId: string): Promise<void>
  settleAll(): Promise<number>                            // quante voci ha aggiunto in oggi
  tick(p: Task, t: Task, entry: Entry): Promise<DateKey | null>   // la data dopo, se conta come completarla
  untick(p: Task, t: Task, entry: Entry): Promise<void>
  bring(p: Task): Promise<void>; leave(turn: Task): Promise<void>
  tracked(ids: string[], run: () => Promise<void>): Promise<Undo>
}
// repo.ts
setDone(entryId, done): Promise<Undo & { next: DateKey | null }>
addPeriodic(input: NewTask & { due: DateKey; repeat: RepeatChoice }): Promise<{ task: Task; undo: Undo }>
periodicsInDay(): Promise<Set<string>>
```
`settle`, nell'ordine: tra le volte in corso resta quella con il `due` della periodica (se nessuna, la più nuova, e la periodica ne prende il `due`); le altre escono (`'past'`, via la voce di oggi); se non ce n'è e `due` è arrivato, se ne crea una; quella che resta prende titolo, categoria e «Importante» e, se la sua ultima voce è prima di oggi, una voce in oggi con lo stesso `since`. Senza niente da cambiare non scrive niente.
`tracked` confronta le righe delle famiglie prima e dopo, e l'«Annulla» rimette le cambiate, toglie le nuove e chiama `settle`.
`runRollover` chiama `settleAll` anche quando il riporto di oggi è già fatto. `dayEntries` riempie `periodic` per la volta in corso.

- [ ] **Step 1: Test** (orologio che il test sposta)
```ts
test('entra il giorno della scadenza, dopo le riportate; una volta sola anche con due riporti insieme')
test('app chiusa tre mesi con una quotidiana: una sola volta, la scadenza mostrata è oggi')            // Review Focus 2
test('settimanale non fatta: il 12 e il 14 resta quella; fatta il 14 torna il 19')
test('spunta: next, lastDone, la volta resta fatta nel suo giorno; Annulla rimette le righe identiche')
test('quotidiana spuntata nella tab di ieri: ieri fatta, oggi una nuova da fare; Annulla torna a una sola')
test('togliere la spunta: in oggi; in un giorno passato senza seguito; in uno con la serie già avanti')   // tabella §7.5
test('due volte fatte nello stesso giorno: tolta una spunta qualunque, da fare torna la più nuova')
test('la stessa volta fatta anche il giorno dopo resta fatta')
test('contando dal completamento: torna dal giorno in cui è fatta, e non cambia finché non la fai')
test('Annulla dopo la mezzanotte: una sola, in oggi')                                                     // Review Focus 1
test('orologio indietro di un giorno: niente si sposta né si duplica')
test('periodica eliminata per sempre: la volta è una task normale, e senza spunta torna in oggi')
test('categoria eliminata: null nella periodica e nella volta')                                           // Review Focus 4
test('due spunte insieme sulla stessa voce: la data avanza una volta sola')                               // Review Focus 3
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: la volta in corso delle periodiche, spunta e annulla`

### Task 4: Portare, saltare, modificare, accendere, spegnere, eliminare

**Files:** Modify `src/db/periodics.ts`, `src/db/repo.ts` · Create `tests/db/periodics-edit.test.ts`, `tests/db/periodics-random.test.ts`

**Produces:**
```ts
periodicFor(taskId: string): Promise<{ periodic: Task | null; turn: Task | null; past: boolean }>  // past: una volta non in corso
skipPeriodic(periodicId: string): Promise<{ next: DateKey; undo: Undo } | null>                   // null: non c'era niente da saltare
bringToday(taskId); moveToLater(taskId, fromDate); deleteTask(taskId, fromDate); restore(item)     // riconoscono periodica e volta
type TaskPatch = Partial<Pick<Task, 'title' | 'categoryId' | 'due' | 'important'>> & { repeat?: RepeatChoice | null }
updateTask(id: string, patch: TaskPatch): Promise<{ next: DateKey; undo: Undo } | null>           // non null: è uscita dalla Giornata
```
`updateTask`: `due` manca quando l'utente non ha toccato la data. Di una volta passata cambia solo titolo e categoria. Accendere e spegnere seguono «Chi tiene l'id» (§8). Spegnendo con «Importante», scadenza oggi e orario passato si segnano `remindedDue` e `remindedAt`. `purgeTrash` toglie dopo 30 giorni le volte `'past'` senza voci.

- [ ] **Step 1: Test** — uno per riga di §7.6-7.9, ognuno con il suo «Annulla»:
```ts
test('«In oggi» in anticipo; il secondo tocco non fa niente'); test('salta: data dopo, lastDone uguale; il secondo tocco → null')
test('rimanda: esce, la scadenza resta, e quel giorno torna'); test('una volta rimandata, spuntata ieri, conta come fatta')
test('elimina: una riga nel Cestino, storico intatto; ripristina → di nuovo in Giornata se scaduta')
test('eliminata per sempre: le volte fatte restano')
test('titolo e categoria: periodica e volta in corso, non le fatte'); test('data futura: la volta scaduta esce, quella portata resta')
test('solo il titolo di una mensile del 31 che scade il 28 feb: poi torna il 31 marzo')
test('solo il titolo, salvato dopo mezzanotte: la serie non si sposta')                                   // Review Focus 5
test('ripetizione cambiata: la prossima è quella che si leggeva')
test('accesa: da Più avanti; in Giornata con data di oggi e futura; su una già fatta; su una con storico')
test('spenta: una task sola, con le voci della volta in corso; importante con orario passato è già avvisata')
test('pulizia: le volte senza voci spariscono dopo 30 giorni')
// periodics-random.test.ts: 5 semi × 200 passi tra spunta, togli, salta, rimanda, in oggi, modifica, elimina e ripristina, Annulla, passa 1-3 giorni;
// dopo ogni passo: mai due in corso, mai scaduta senza volta in oggi, mai `due` diversi tra le due
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: saltare, modificare, accendere e spegnere una periodica`

### Task 5: Gli avvisi

**Files:** Modify `src/core/reminders.ts`, `src/platform/reminders.ts`, `src/ui/reminderSync.ts`, `src/db/repo.ts` (`reminderTasks`), `ImportantChannelPlugin.java`, `tests/core/reminders.test.ts`, `tests/platform/reminders.test.ts`, `tests/db/reminders.test.ts`, `tests/ui/reminders.test.ts`

**Produces:** `ReminderTask.repeat: Repeat | null`; `PlannedReminder.channel: 'important' | 'periodic'` e `.periodic: boolean`; `periodicReminderId(taskId, due): number`; `PERIODIC_CHANNEL = 'periodic'`, `MAX_REMINDERS = 400`, `PERIODIC_AHEAD = 14`.
Le periodiche si programmano con `extra: { periodic: true }`. Quelle già comparse si trovano con `getAll({ state: 'TRIGGERED' })` e, se non sono in `keep`, si tolgono con `removeDeliveredNotificationsById`. Prima `schedule`, poi `cancel` dei soli id non più in elenco.

- [ ] **Step 1: Test**
```ts
test('14 avvisi «Scade oggi» all\'orario, anche senza Importante; 1 contando dal completamento; nessun mark')
test('Importante cambia canale e non il numero'); test('fatta in anticipo: niente per la scadenza di prima')
test('orario di oggi passato: niente avviso; id in keep solo se la volta è da fare')
test('tre mesi di assenza: le prossime 14 da oggi')                                                       // Review Focus 2
test('più di 400: i più vicini'); test('due date della stessa periodica hanno id diversi')
test('la volta non ha avvisi suoi; con la periodica nel Cestino o spenta sì')
test('schedule prima di cancel; non cancella gli id riprogrammati')
test('dalla tendina spariscono le periodiche superate, non le importanti normali')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. Java: `createPeriodicChannel()` («Periodiche», HIGH, vibrazione, senza bypass) accanto all'altro; descrizione «Avvisi delle task importanti». **Step 5: Commit** — `feat: gli avvisi delle task periodiche`

### Task 6: Unione dei backup ed export

**Files:** Modify `src/core/restore.ts`, `src/core/export/{rows,csv,pdf}.ts`, `src/db/repo.ts` (`mergeBackup`), `tests/core/{restore,export}.test.ts`, `tests/db/restore.test.ts`

**Produces:** `dayRows(data, today)`, `laterRows(data, today)`; `merge` e `compare` con le firme di prima. `compare` elenca ciò che cambia tra `merge(…, 'app')` e `merge(…, 'backup')`, con il nome della periodica al posto di quello delle sue volte.

- [ ] **Step 1: Test**
```ts
test('stessa ripetizione, backup più avanti: scadenza, ultima volta e fatte vengono da lì, con tutte e due le scelte; differ vuoto')
test('stessa ripetizione, backup più indietro: niente torna da fare, con tutte e due le scelte')
test('ripetizione diversa: con «app» non cambia niente; con «backup» arrivano ripetizione, scadenza e ultima volta; differ ha un nome solo')
test('accesa solo nel backup, o solo nell\'app: dopo l\'unione nessuna task invisibile e nessuna voce sulla periodica')
test('volta che manca, periodica presente o nel Cestino: entra come storico, senza voce di oggi')
test('mai due in corso dopo unione e avvio'); test('le volte prendono la categoria mappata')               // Review Focus 4
test('importa un JSON con una periodica scaduta: dopo l\'avvio è in Giornata')
test('CSV: periodica e volta in corso con la scadenza mostrata, le fatte con la loro')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: le periodiche nei backup e negli export`

### Task 7: L'interfaccia

**Files:** Create `src/ui/components/RepeatFields.vue`, `tests/ui/periodic.test.ts` · Modify `TaskSheet.vue`, `DueChips.vue`, `TaskRow.vue`, `LaterScreen.vue`, `DayScreen.vue`, `App.vue`, `SettingsScreen.vue`, `src/styles/base.css`, i test che contano i chip

**Produces:** `RepeatFields` con `v-model: RepeatChoice` e prop `example: string`. `DueChips` con prop `required` (un secondo tocco non toglie la data).
Testi, posti e misure: quelli del mockup. «Salta questa volta» usa `keyboard_double_arrow_right`. Più avanti ordina e colora per `currentDue`.

- [ ] **Step 1: Test**
```ts
test('nuova periodica da Più avanti: interruttore, scadenza oggi, Mese; salvata → riga «Ogni mese», «In giornata», e in Giornata')
test('«Ogni…»: 2-99, unità, esempio «Se la completi oggi, torna il 5 feb»'); test('la scadenza di una periodica non si toglie')
test('spunta → «Fatta. Torna il …», Annulla rimette'); test('«Salta questa volta» e «Rimanda a Più avanti» secondo la scadenza')
test('una task normale non ha mai «Salta questa volta»'); test('volta già fatta: pannello ridotto'); test('«Fatta l\'ultima volta: …» solo se c\'è')
test('data futura dalla Giornata: «In Più avanti: torna …» con Annulla')
test('notifiche negate: «Notifiche spente», l\'interruttore resta acceso; nessun dialog di «Non disturbare» senza Importante')
test('salvare dopo mezzanotte senza toccare la data non la manda')                                        // Review Focus 5
test('il pallino non si accende per una periodica'); test('chip «Oggi» per tutte le task'); test('testo delle Impostazioni')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS; poi l'app nel browser accanto al mockup, chiaro e scuro, 412 px. **Step 5: Commit** — `feat: l'interfaccia delle task periodiche`

### Task 8: Revisione, documenti, APK

- [ ] **Step 1:** revisione di tutto il ramo da un revisore a contesto pulito; correzioni, ognuna con il suo test.
- [ ] **Step 2:** `docs/superpowers/handoff-<data>-task-periodici.md`, `TODO-v1.1.md` con le prove sul Pixel (§10), `README.md`, `DESIGN.md`, `PRODUCT.md`, i README delle cartelle.
- [ ] **Step 3:** `npx vitest run --shard=N/3 --maxWorkers=3` (N da 1 a 3) e `npx vue-tsc --noEmit` → tutto verde; `npm run build && npx cap sync android && (cd android && ./gradlew assembleDebug)` → BUILD SUCCESSFUL. **Commit** — `docs: passaggio di consegne dei task periodici`
