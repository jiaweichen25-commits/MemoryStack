# Backup dei file — piano di lavoro

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una cartella fuori dall'app, aggiornata con un pulsante, con dentro i file veri e i riservati cifrati da una password; e il ripristino che rimette nell'app quello che manca.

**Architecture:** Il piano (cosa copiare, rinominare, togliere, unire) sono funzioni pure in `src/core/`. Java fa solo operazioni piccole sulla cartella, la cifratura e le chiavi. L'ordine delle operazioni sta in `src/ui/`, fuori dalle schermate, e si prova con una cartella finta in memoria che si può interrompere in ogni punto.

**Tech Stack:** Vue 3 + TypeScript strict · Dexie · Capacitor 9 · Java (SAF, `javax.crypto`, Keystore) · Vitest + happy-dom + fake-indexeddb · JUnit 4 e `com.google.crypto.tink:tink:1.7.0`, solo nei test.

**Spec:** `docs/superpowers/specs/2026-12-26-backup-file-design.md` · **Mockup:** `mockup/backup.html` (testi, misure e stili si riprendono da lì). Chi esegue legge tutti e tre.

## Global Constraints

- **Tutto offline, nessun permesso nuovo, nessuna libreria nuova nell'APK** (Tink solo in `testImplementation`). `src/db/` non chiama `src/platform/`.
- **Database alla versione 6**, `SCHEMA_VERSION` **9**: i backup da 1 a 9 si leggono come prima.
- **Valori:** 200 MB sempre liberi (`FREE_BYTES`) · password almeno 8 caratteri, NFC · PBKDF2-HMAC-SHA256, 600.000 giri, sale 16 byte · chiave 32 byte · pezzi da 1 MB · conferma oltre 10 file, oppure oltre 10 note e task che siano più di un quarto · evidenziato dopo 14 giorni.
- **Password, chiavi, nomi e contenuti mai nei log:** `loggingBehavior: 'none'`; gli errori del plugin portano solo un codice.
- **Mai cancellare un file dell'app.** Mai cancellare o sovrascrivere nella cartella un file che l'app non ha messo.
- **Percorsi di errore senza scritture:** se un'operazione fallisce non si scrive più niente nel diario. Così un errore lascia lo stesso stato dell'app chiusa di colpo, e la prova delle interruzioni vale per tutti e due.
- **Testi esatti:** quelli del §7 della spec e del mockup, copiati lettera per lettera.
- **Ogni file si apre con un commento in italiano**; il `README.md` della cartella si aggiorna **nello stesso commit**. LF ovunque, `DESIGN.md` CRLF.
- Per ogni task si guarda prima il test fallire; alla fine passano `npx vue-tsc --noEmit` e tutta la suite, in tre parti insieme: `npx vitest run tests/core tests/db tests/platform`, `npx vitest run tests/ui --shard=1/2`, `npx vitest run tests/ui --shard=2/2`.
- **Commit:** uno per task, mai `Co-Authored-By` né altre firme di Claude. Mai push né merge. Prove distruttive solo sull'emulatore `STBackupProva`. **Prima di installare qualcosa sul telefono si chiede.**

## Review Focus

1. **Il primo backup si interrompe, la cartella viene spostata e la si sceglie di nuovo:** l'app la riconosce anche senza indice (dal suo id in `.nomedia`) e non lascia doppioni né copie in chiaro dimenticate. → Task 8
2. **Un file eliminato per sempre mentre lo si sta copiando:** non risulta tra quelli non entrati, e la sua copia si toglie. → Task 7
3. **Si esce dall'app mentre c'è il pannello della password o il selettore aperto:** tornando non resta un lavoro «in corso» che blocca gli import. → Task 8
4. **Un file con nome lunghissimo, vuoto dopo la pulizia, o che comincia con un punto:** ha comunque un nome valido e la sua estensione. → Task 2
5. **«File mancante» nell'app, con il file nella cartella:** il ripristino lo rimette anche se la scheda c'è già. → Task 9

## File

| File | Compito |
|---|---|
| `src/ui/busy.ts` (nuovo) | Un lavoro alla volta |
| `src/core/folderPlan.ts` (nuovo) | Nomi, piano, conti e frasi |
| `src/core/folderIndex.ts` (nuovo) | `SessionTracker.json`: divisione tra riservato e no, lettura, unione |
| `src/core/restore.ts` (nuovo) | Cosa manca, cosa è diverso, unione dei dati |
| `src/platform/backupFolder.ts`, `backupFolderPlugin.ts` (nuovi) | La cartella vista da TypeScript |
| `SealedStream.java`, `KeyLock.java` (nuovi) | Formato cifrato e password, solo Java, provati sul computer |
| `FolderKeys.java`, `FolderTree.java`, `BackupFolderPlugin.java` (nuovi) | Keystore, cartella, ponte |
| `src/ui/folderBackup.ts` (nuovo) | Stato condiviso, scelta della cartella, password |
| `src/ui/folderUpdate.ts`, `folderRestore.ts` (nuovi) | I due lavori lunghi |
| `src/ui/passwordSheet.ts`, `restoreSheet.ts`, `components/PasswordSheet.vue`, `RestoreSheet.vue`, `screens/BackupScreen.vue` (nuovi) | Quello che si vede |
| `repo.ts`, `backup.ts`, `model.ts`, `mediaImport.ts`, `SettingsScreen.vue`, `layers.ts`, `App.vue`, `NavDrawer.vue`, `DocumentSheet.vue`, `NoteSheet.vue` | I punti toccati |

---

### Task 1: Un lavoro alla volta, e le impostazioni che restano (I1, M2)

**Files:** Create `src/ui/busy.ts`, `tests/ui/busy.test.ts` · Modify `src/core/model.ts`, `src/core/export/backup.ts`, `src/db/repo.ts`, `src/ui/mediaImport.ts`, `src/ui/components/MediaList.vue`, `src/ui/screens/{Read,Images,Audio,Video,Settings}Screen.vue` · Test `tests/db/backup.test.ts`, `tests/core/export.test.ts`, `tests/ui/settings-export.test.ts`

**Interfaces — Produces:**
```ts
// busy.ts
type Work = 'import' | 'json' | 'backup' | 'restore'
useBusy(): { work: Readonly<Ref<Work | null>>; claim(w: Work): (() => void) | null; text(): string }
// claim: null se c'è già un lavoro; la funzione restituita lo libera, una volta sola.
// text(): import → "Un'importazione è già in corso." · json → "C'è un'importazione di dati in corso." · backup → "C'è un backup in corso." · restore → "C'è un ripristino in corso."
// model.ts
SettingKey += 'folderJournal' | 'lastFolderBackupAt'      // tutt'e due in LOCAL_SETTINGS
```

- [ ] **Step 1: Test**
```ts
test('claim occupa, il secondo riceve null, liberare due volte non toglie il lavoro di un altro')
test('importData tiene le impostazioni locali e sostituisce le altre')          // dndPromptShown, folderJournal, lastFolderBackupAt restano; archiveAutoClean è del backup
test('exportData non porta folderJournal né lastFolderBackupAt')
test('SessionTracker.json scelto da Importa backup si rifiuta')                  // BackupError 'Questo file fa parte di una cartella di backup: usa Backup → Ripristina.'
test('Importa backup con un import di file in corso non parte e lo dice')        // snackbar "Un'importazione è già in corso.", niente dialog
test('con il dialog di Importa backup aperto, un import di file non comincia')   // il lavoro 'json' si prende prima di leggere il file e si libera in finally
```
- [ ] **Step 2:** lanciare i quattro file → FAIL i nuovi.
- [ ] **Step 3: Implementare.** `mediaImport.busy` diventa `computed(() => work.value === 'import')` e gli import prendono `claim('import')`; se è null libera gli originali e mostra `text()`. Le schermate dei media e `MediaList` guardano `work.value !== null` e usano `text()`.
- [ ] **Step 4:** suite e `vue-tsc` → PASS.
- [ ] **Step 5: Commit** — `fix: un import alla volta, e un backup importato non tocca le impostazioni del telefono`

---

### Task 2: Nomi, piano, conti e frasi

**Files:** Create `src/core/folderPlan.ts`, `tests/core/folderPlan.test.ts` · Modify `src/core/importText.ts` (esporta `named`)

**Interfaces — Produces:**
```ts
interface FolderFile { path: string; size: number; modified: number; sha256: string; keyId?: string }   // keyId c'è solo se è cifrato
interface JournalFile extends FolderFile { pending?: true }                                            // pending: percorso segnato prima di creare il file; modified 0, sha256 ''
interface FolderJournal {
  folderId: string; writerId: string; lock: Lock | null
  files: Record<string, JournalFile>          // id della scheda → file nella cartella
  cleanup: FolderFile[]                       // da togliere, dopo l'indice
  sealedData: string | null                   // il file dei dati riservati in uso
  plainNotes: string[]                        // le note in chiaro nell'ultimo indice
  missed: string[]                            // gli id delle schede non entrate l'ultima volta
  interrupted: boolean
}
interface Lock { keyId: string; kdf: 'PBKDF2-HMAC-SHA256'; rounds: number; salt: string; iv: string; key: string }
type Listed = { path: string; size: number; modified: number }

pathKey(path: string): string                                          // NFC + minuscole: due percorsi uguali per Android
filePath(doc: Document, taken: ReadonlySet<string>): string            // 'Leggere/Reti (2).pdf'; taken contiene pathKey
sealedPath(): string                                                   // 'Riservati/<32 esadecimali a caso>.cifrato'
settle(journal: FolderJournal, listed: Listed[]): { files: Record<string, FolderFile>; leftovers: FolderFile[] }
planUpdate(docs: Document[], files: Record<string, FolderFile>, listed: Listed[], keyId: string | null): UpdatePlan
interface UpdatePlan { copy: { doc: Document; path: string; sealed: boolean }[]; rename: { id: string; from: string; to: string }[]; remove: FolderFile[] }
folderCounts(docs: Document[], reservedNoteIds: string[], j: FolderJournal): { fresh: number; toProtect: number; bytes: number }
bigLoss(lost: { files: number; notes: number; tasks: number }, before: { notes: number; tasks: number }): string | null   // la domanda, o null
folderLabel(last: number | null, counts, now: Date): { text: string; stale: boolean }     // 'Ultimo backup: 3 giorni fa · 12 file nuovi · 1 da proteggere'
missedText(names: string[]): string · interruptedText(missing: number, first: boolean): string
```
Regole: `settle` tiene un file solo se è nell'elenco con la stessa grandezza; un `pending`, trovato o no, va in `leftovers` con anche `<path>.parziale`. `planUpdate`: una scheda (anche nel Cestino) già presente e del tipo giusto (cifrata se riservata, con la chiave giusta) non si copia; si rinomina se il nome non è quello voluto, o quello voluto più « (n)»; ogni nome nuovo evita tutto ciò che c'è in `listed` e ciò che è già stato deciso; ciò che nessuna scheda usa va in `remove`, con le copie in chiaro dei riservati per prime.

- [ ] **Step 1: Test**
```ts
test.each([['Analisi: 1/2?', 'Leggere/Analisi_ 1_2_.pdf'], ['..', 'Leggere/_.pdf'], ['.nascosto', 'Leggere/_nascosto.pdf'], ['Reti. ', 'Leggere/Reti.pdf'], ['', 'Leggere/File.pdf']])('il nome %s')
test('un nome lunghissimo resta sotto 200 byte, tiene l\'estensione e non taglia un emoji a metà')
test('doppioni, maiuscole e accenti scritti in due modi prendono (2)')           // 'a','A' → 'a.pdf','A (2).pdf'; 'é' NFC e NFD → (2)
test('un file già nella cartella non si copia, uno tolto o di grandezza diversa sì')
test('una grandezza diversa vuol dire che qualcuno l\'ha cambiato: il suo nome resta occupato e non finisce in remove')
test('rinominato nell\'app → rename; solo le maiuscole, o già con (2) → niente')
test('due che si scambiano il nome passano da (2)')
test('diventato riservato → copia cifrata e in chiaro tra i remove; il contrario → copia in chiaro e cifrato tra i remove')
test('chiave nuova → i cifrati con la vecchia si ricopiano')
test('nel Cestino resta; senza scheda → remove')
test('pending → leftovers con il .parziale')
test('folderCounts conta nuovi, da proteggere (file e note), e non conta tra i nuovi quelli in missed')
test('bigLoss: 10 file no, 11 sì; 11 note su 100 no, 11 su 40 sì; il testo')      // "Dalla cartella verranno tolti 120 file e 34 note che non sono più nell'app."
test('folderLabel e le frasi')   // '1 file nuovo', '2 da proteggere'; stale oltre 14 giorni o mai
                                 // '1 file non è nel backup: «Lezione 3».' · '2 file non sono nel backup: «Lezione 3» e un altro.' · '… e altri 3.'
                                 // 'Backup interrotto: mancano 8 file. Quello di prima è ancora buono.' · 'Backup non finito: manca 1 file.' · 0 → 'Backup interrotto. Quello di prima è ancora buono.' / 'Backup non finito.'
```
- [ ] **Step 2:** `npx vitest run tests/core/folderPlan.test.ts` → FAIL. **Step 3:** implementare. **Step 4:** suite e `vue-tsc` → PASS.
- [ ] **Step 5: Commit** — `feat: il piano del backup, cioè nomi, cosa copiare e cosa togliere`

---

### Task 3: L'indice della cartella

**Files:** Create `src/core/folderIndex.ts`, `tests/core/folderIndex.test.ts`

**Interfaces — Consumes:** `FolderFile`, `Lock` (Task 2), `BackupData`, `parseBackup`. **Produces:**
```ts
const INDEX = 'SessionTracker.json', PARTIAL = 'SessionTracker.json.parziale', README = 'LEGGIMI.txt', MARK = '.nomedia'
interface IndexFile extends FolderFile { was?: string }        // il percorso di prima, se il file è ancora da rinominare
interface FolderIndex { app: 'SessionTracker-cartella'; format: 1; folderId; writerId; exportedAt: number; data: BackupData; files: Record<string, IndexFile>; cleanup: FolderFile[]; lock?: Lock; sealedData?: string }
interface SealedData { data: Pick<BackupData, 'notes' | 'documents'>; files: Record<string, IndexFile>; cleanup: FolderFile[] }
splitIndex(data: BackupData, files, cleanup, ids: { folderId; writerId; lock: Lock | null; sealedData: string | null }): { index: FolderIndex; sealed: SealedData | null }
type ReadIndex = { kind: 'none' } | { kind: 'broken' } | { kind: 'newer' } | { kind: 'ok'; index: FolderIndex }
readIndex(text: string | null): ReadIndex
readSealed(text: string): SealedData                           // BackupError se non è valido
joinIndex(index: FolderIndex, sealed: SealedData | null): { data: BackupData; files: Record<string, IndexFile> }   // passa da parseBackup
readmeText(): string
```
Con un `lock`, `cleanup` sta solo nella parte cifrata. Senza riservati e senza `cleanup` da nascondere, `sealed` è null.

- [ ] **Step 1: Test**
```ts
test('nel testo dell\'indice non c\'è niente di riservato')   // JSON.stringify(index) non contiene titolo, testo, nome, anteprima, id o fileName riservati, nemmeno di quelli nel Cestino, né in files né in cleanup
test('split e join ridanno gli stessi dati')                 // toEqual, a meno dell'ordine
test('join senza la parte cifrata ha solo il resto')
test.each(['', 'null', '{"app":"altro"}', '{"app":"SessionTracker-cartella","format":1}', testo tagliato a metà])('%s → broken')
test('format 2, o data di uno schema più nuovo → newer')
test('un indice con data di schema 8 esce alla 9')
test('un percorso con .., una barra di troppo o fuori dalle cinque cartelle → broken')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: l'indice della cartella, con i riservati a parte`

---

### Task 4: Unire un backup ai dati dell'app

**Files:** Create `src/core/restore.ts`, `tests/core/restore.test.ts` · Modify `src/db/repo.ts` · Test `tests/db/restore.test.ts`

**Interfaces — Produces:**
```ts
type Tables = Pick<BackupData, 'categories' | 'tasks' | 'entries' | 'notes' | 'documents'>
isEmpty(app: Tables): boolean                                   // nessuna task, nota o scheda, nemmeno nel Cestino
compare(app: Tables, backup: Tables): { missing: { notes: number; tasks: number; documents: number }; differ: string[] }   // differ: i nomi, una volta sola; una nota senza titolo → le prime parole, riservata → 'Nota riservata'
merge(app: Tables, backup: Tables, take: 'app' | 'backup', now: number): Tables          // tutto ciò che deve esserci alla fine
// repo
isEmpty(): Promise<boolean>
mergeBackup(data: BackupData, take: 'app' | 'backup'): Promise<void>                      // una transazione sola; legge le righe lì dentro
allDocuments(): Promise<Document[]>                                                      // anche nel Cestino
```
Regole (spec §7.8): i campi confrontati sono titolo, testo, nome, categoria, scadenza, importante, spunta, «Riservata», e nome/colore/forma delle categorie; «diverso» solo se prendere quello del backup cambierebbe qualcosa e la riga nell'app non è nel Cestino. `merge` non toglie mai una riga dell'app, con una sola eccezione: ad app vuota una categoria con lo stesso nome e tipo di una del backup lascia il posto a quella. Altrimenti la categoria omonima viva dell'app prende il posto dell'id del backup; quelle nuove vanno in fondo. Una riga che torna nel Cestino ha `deletedAt = now`; le voci eliminate che il Cestino non mostra (né `trashedAsDay` né con il `deletedAt` della loro task) non tornano. Una voce non torna se l'app ne ha una viva per la stessa task e lo stesso giorno, o se la sua task non c'è da nessuna parte; le posizioni vanno dopo quelle che ci sono. Ad app vuota `mergeBackup` scrive anche le impostazioni del backup, tenendo quelle locali.

- [ ] **Step 1: Test**
```ts
test('app vuota: torna tutto com\'era, categorie comprese')             // toEqual, a meno del Cestino; una categoria creata a mano nell'app resta
test('app con dati: entra solo ciò che manca, il resto non cambia')
test('diversi: con "app" non cambia niente, con "backup" cambiano solo i campi confrontati')   // lastPage, lastPositionMs, remindedAt, createdAt dell'app restano
test('solo lastPage, lastPositionMs o updatedAt diversi → differ vuoto')
test('vivo nell\'app e nel Cestino del backup → resta vivo, con "app" e con "backup"')
test('nel Cestino dell\'app e vivo nel backup → resta nel Cestino')
test('eliminato per sempre → torna; nel Cestino del backup → torna con 30 giorni interi')  // purgeTrash subito dopo: count 0
test('ripristinare dal Cestino una task tornata non risveglia le copie nascoste')
test('categoria omonima non raddoppia, e chi la usava nel backup passa a quella')
test('un file o una nota riservati nell\'app lo restano con "backup"')
test('una task non finita di dieci giorni fa torna nel suo giorno e non compare oggi, nemmeno dopo runRollover')
test('mergeBackup due volte di fila non cambia più niente')
test('se una scrittura fallisce non cambia niente')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: unire un backup ai dati che ci sono`

---

### Task 5: Il formato cifrato e la password, in Java

**Files:** Create `android/app/src/main/java/com/sessiontracker/app/SealedStream.java`, `KeyLock.java`, `android/app/src/test/java/com/sessiontracker/app/SealedStreamTest.java`, `KeyLockTest.java` · Modify `android/app/build.gradle` (`testImplementation "com.google.crypto.tink:tink:1.7.0"`), `android/README.md`

**Interfaces — Produces:**
```java
final class SealedStream {            // Tink AES256-GCM-HKDF, segmenti di 1 << 20 byte
  static OutputStream seal(byte[] key, String name, OutputStream out) throws GeneralSecurityException, IOException   // close() chiude l'ultimo pezzo
  static InputStream open(byte[] key, String name, InputStream in)                                                   // IOException se un pezzo non torna; mai byte non verificati
  static long sealedSize(long plain)
}
final class KeyLock {                 // campi: keyId, rounds, salt, iv, key (byte[])
  static final int ROUNDS = 600_000
  static byte[] newKey(); static KeyLock close(byte[] master, String keyId, char[] password)
  byte[] open(char[] password) throws GeneralSecurityException                                                       // AEADBadTagException: password sbagliata
}
```
Formato: `Header = 40 (1 byte) || sale (32) || prefisso (7)`; `chiave del file = HKDF-SHA256(ikm = key, salt = sale, info = name UTF-8, 32 byte)`; `IV_i = prefisso || i (4 byte, big-endian) || ultimo (1/0)`; il primo pezzo in chiaro è lungo al massimo `2^20 − 40 − 16`, gli altri `2^20 − 16`. `KeyLock` usa `keyId` come dato associato.

- [ ] **Step 1: Test**
```java
@Test tinkApreQuelloCheScriviamo()  // 0, 1, 1048519, 1048520, 1048521, 1048520 + 1048560, + 1, 5 MB: con AesGcmHkdfStreaming(key, "HmacSha256", 32, 1 << 20, 0)
@Test noiApriamoQuelloCheScriveTink()
@Test unByteCambiatoOvunqueNonSiApre() · pezziScambiatiTagliatiOTolti() · unAltroNomeNonSiApre() · unAltraChiave()
@Test sealedSizeTorna()
@Test passwordGiustaESbagliata() · accentiScrittiInDueModi()      // "perché" NFC e NFD aprono lo stesso
```
- [ ] **Step 2:** `cd android && ./gradlew testDebugUnitTest --tests '*SealedStreamTest' --tests '*KeyLockTest'` → FAIL (non compila). **Step 3:** implementare. **Step 4:** PASS.
- [ ] **Step 5: Commit** — `feat: i file riservati si cifrano nel formato di Tink`

---

### Task 6: La cartella, tra Android e TypeScript

**Files:** Create `FolderKeys.java`, `FolderTree.java`, `BackupFolderPlugin.java`, `src/platform/backupFolderPlugin.ts`, `src/platform/backupFolder.ts`, `tests/platform/backupFolder.test.ts`, `android/app/src/test/java/com/sessiontracker/app/FolderTreeTest.java` · Modify `MainActivity.java`, `capacitor.config.ts`, `src/platform/README.md`, `android/README.md`

**Interfaces — Produces** (`where`: `'mine'` la cartella dell'app, `'picked'` quella appena scelta):
```ts
type Where = 'mine' | 'picked'
interface Place { name: string; onPhone: boolean; inside: boolean }          // inside: SessionTracker sta dentro `name`
class FolderError extends Error { code: 'MISSING' | 'DENIED' | 'NO_SPACE' | 'CANCELLED' | 'NOT_FOUND' | 'DAMAGED' | 'WRONG_PASSWORD' | 'NO_KEY' | 'FAILED' }
const backupFolder: {
  available(): boolean                                                        // falso nel browser
  pick(): Promise<Place | null>
  adopt(): Promise<void>                                                      // la 'picked' diventa 'mine': permesso duraturo, SessionTracker/ creata; lascia il permesso di quella di prima
  mine(): Promise<{ place: Place; state: 'ok' | 'missing' | 'denied' } | null>
  list(where: Where): Promise<Listed[]>
  readText(where: Where, path: string): Promise<string | null>               // null se non c'è
  writeText(path: string, text: string): Promise<void>                        // crea o riscrive, e porta sul disco
  sealText(path: string, text: string, keyId: string): Promise<FolderFile>
  openText(where: Where, path: string, keyId: string): Promise<string>
  copyIn(fileName: string, path: string, keyId: string | null, onProgress: (f: number) => void): Promise<FolderFile>        // path.parziale → sync → grandezza → path
  copyOut(where: Where, file: FolderFile, fileName: string, onProgress): Promise<void>                                     // files/restore/ → impronta → documents/; se c'è già non lo tocca
  rename(from: string, to: string): Promise<FolderFile['path']>
  remove(file: FolderFile): Promise<boolean>                                  // falso se non è più quello che abbiamo scritto: resta lì
  cancel(): Promise<void>
  freeSpace(): Promise<{ folder: number | null; phone: number }>
  newKey(password: string): Promise<Lock>                                     // la crea e la tiene sul telefono
  hasKey(keyId: string): Promise<boolean>
  changePassword(keyId: string, password: string): Promise<Lock>
  unlock(lock: Lock, password: string): Promise<void>                         // WRONG_PASSWORD; la tiene solo in memoria
  keepKey(keyId: string): Promise<void>                                       // da memoria a telefono, chiusa dal Keystore
  keepAwake(on: boolean): Promise<void>
}
```
Java: un solo thread per il plugin; `FolderTree` tiene una mappa percorso → documento, rifatta da `list`, e rifiuta percorsi che non siano `nome` o `cartella/nome`, o con `..`; `remove` cancella se la grandezza torna e la data è quella scritta, altrimenti guarda l'impronta (per i cifrati basta la grandezza); un file già sparito vale come tolto. `pick` usa `ACTION_OPEN_DOCUMENT_TREE` con `EXTRA_LOCAL_ONLY`. Il telefono tiene **una** chiave.

- [ ] **Step 1: Test**
```ts
test('ogni codice del plugin diventa FolderError con lo stesso codice, uno sconosciuto FAILED')
test('l\'avanzamento arriva solo per il suo percorso, e l\'ascolto si toglie anche se fallisce')
test('nel browser available è falso e mine risponde null')
test('capacitor.config ha loggingBehavior none')
```
```java
@Test percorsiAmmessi() // "a.pdf", "Leggere/a.pdf" sì; "", "/a", "a/", "a/b/c", "../a", "Leggere/..", "a\\b" no
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS, e `./gradlew assembleDebug` compila.
- [ ] **Step 5: Commit** — `feat: la cartella di backup e le sue chiavi, su Android`

---

### Task 7: «Aggiorna backup», che si può interrompere ovunque

**Files:** Create `src/ui/folderUpdate.ts`, `tests/ui/fakeFolder.ts`, `tests/ui/folder-update.test.ts`, `tests/ui/folder-crash.test.ts`

**Interfaces — Consumes:** Task 2, 3, 4, 6. **Produces:**
```ts
loadIndex(where: Where): Promise<ReadIndex>            // solo 'mine' finisce prima un cambio di indice rimasto a metà
writeIndex(text: string): Promise<void>                // .parziale → via il vecchio → nome giusto
type UpdateResult =
  | { kind: 'done'; missed: string[] } | { kind: 'stopped'; why: 'cancelled' | 'space' | 'missing' | 'denied' | 'failed' }
  | { kind: 'noRoom'; text: string } | { kind: 'foreign'; index: FolderIndex } | { kind: 'emptyApp'; index: FolderIndex } | { kind: 'newer' }
  | { kind: 'declined' }                                 // «Annulla» a una domanda: non è cambiato niente
interface UpdateHooks { confirmLoss(text: string): Promise<boolean>; password(lock: Lock | null): Promise<Lock | null>; progress(p: { text: string; count: string; fraction: number }): void; signal: AbortSignal }
updateFolder(repo: Repo, folder: typeof backupFolder, hooks: UpdateHooks): Promise<UpdateResult>
// fakeFolder.ts: la stessa interfaccia di backupFolder in memoria, con i nomi che si scontrano come su Android;
// die(n, 'before' | 'after') fa fallire l'operazione n (prima o dopo averla fatta) e tutte le successive
```
Ordine: stato e indice → app vuota, altra installazione → elenco e `settle` → `leftovers` via → piano → perdita → password → spazio → `interrupted: true` → una copia alla volta (segnata `pending`, poi confermata) → si rifà il piano con i dati di adesso finché non c'è più niente da copiare oltre a ciò che è fallito → dati riservati in un file nuovo → diario con `cleanup` e `rename` → indice → rinomine → cancellazioni → diario finale e `lastFolderBackupAt`. Un file che non si copia (`NOT_FOUND`, `FAILED`) va in `missed` e si continua; `MISSING`, `DENIED`, `NO_SPACE`, `CANCELLED` fermano. L'audio in ascolto riporta prima il suo punto (`player.collect`). I testi: `Copio «Lezione 3»…`, `Copio un file riservato…`, `5 di 12`.

- [ ] **Step 1: Test di `folder-update`**
```ts
test('la prima volta: file nelle sottocartelle, LEGGIMI, .nomedia, indice; i riservati solo cifrati')
test('la seconda volta non copia niente')                                   // copyIn mai chiamata
test('rinominato, eliminato per sempre, nel Cestino, diventato riservato, tornato in chiaro')
test('nessun testo riservato in nessun file in chiaro della cartella')     // si cerca in tutti i contenuti e in tutti i nomi
test('il lock è nel diario prima del primo file cifrato')
test('password annullata → declined, e nella cartella non è cambiato niente')
test('chiave persa dal telefono → si chiede la password con il lock di prima')
test('spazio: conta solo ciò che si copia, più 200 MB')
test('tolti più di 10 file → si chiede; no → niente cambia')
test('app vuota e cartella con un backup → emptyApp; diario mancante o altro writerId → foreign; format 2 → newer')
test('un file che non si copia finisce in missed per nome, gli altri entrano, la data cambia')
test('File mancante nell\'app ma nella cartella: ci resta; da nessuna parte: missed')
test('aggiunto, rinominato o reso riservato durante la copia: è giusto nell\'indice finale')
test('eliminato per sempre mentre lo si copia: non è in missed e la copia sparisce')       // Review Focus 2
test('un file della cartella cambiato a mano resta, e l\'originale torna con (2)')
test('un file estraneo non si tocca mai')
test('indice rovinato nella propria cartella: si mette da parte e si riscrive')            // 'SessionTracker (rovinato).json'
```
- [ ] **Step 2: Test di `folder-crash`** — uno scenario con tutto insieme (nuovo, rinominato, eliminato, reso riservato, riservato già cifrato, nota riservata): si contano le operazioni N; per ogni n da 1 a N, `before` e `after`, e per un campione di coppie (n, m) di due interruzioni di fila:
```ts
// 1. la cartella si legge e contiene per intero lo stato di prima o quello nuovo (ogni file dell'indice c'è, a `path` o a `was`)
// 2. l'aggiornamento dopo, senza interruzioni, finisce 'done' e la cartella è identica a quella di un giro mai interrotto (nomi cifrati a parte)
// 3. nessuna copia in chiaro di un riservato, nessun .parziale
```
- [ ] **Steps 3-5:** FAIL → implementare → PASS.
- [ ] **Step 6: Commit** — `feat: aggiornare la cartella, che resta buona se ci si ferma a metà`

---

### Task 8: La schermata, la cartella, la password, il menù

**Files:** Create `src/ui/folderBackup.ts`, `src/ui/passwordSheet.ts`, `src/ui/components/PasswordSheet.vue`, `src/ui/screens/BackupScreen.vue`, `tests/ui/backup-screen.test.ts`, `tests/ui/backup-password.test.ts` · Modify `layers.ts` (`'backup'` destinazione e schermata, `'passwordSheet'` livello), `App.vue`, `NavDrawer.vue`, `DocumentSheet.vue`, `NoteSheet.vue`, `src/styles/` se serve, i README

**Interfaces — Produces:**
```ts
useFolderBackup(): {
  place: Ref<Place | null>; problem: Ref<string | null>; needsFolder: Ref<boolean>; job: Ref<{ title: string; text: string; count: string; fraction: number } | null>
  menu: ComputedRef<{ text: string; stale: boolean }>; counts; journal; last
  refresh(repo): Promise<void>; choose(repo): Promise<void>; update(repo): Promise<void>; cancel(): void; changePassword(repo): Promise<void>
}
warnIfPlain(repo: Repo, id: string): Promise<void>      // «Nella cartella di backup resta in chiaro fino al prossimo aggiornamento.»
usePasswordSheet(): { request; open(mode: 'create' | 'change' | 'enter'): Promise<string | 'forgot' | null>; … }
```
`choose`: nessun indice e `.nomedia` con il nostro `folderId` → è la nostra; vuota → id nuovo, diario nuovo che tiene il `lock`; nostra (stesso `folderId` e `writerId`) → si continua; di altri → dialog «Ripristina» / «Scegli un'altra»; rovinata o più nuova → i messaggi del §7.3. `writerId` nasce con il primo diario. La creazione della password chiede prima `askUnlock('Proteggi i contenuti riservati del backup')`, il cambio `askUnlock('Cambia la password del backup')`. Il cambio riscrive subito l'indice con il nuovo `lock`; se la cartella non risponde non cambia niente.

- [ ] **Step 1: Test**
```ts
test('dal menù si apre Backup; la scritta sta lì e non più sotto Esporta')
test('senza cartella la scritta è quella del JSON; con la cartella «Ultimo backup: … · 2 file nuovi»; durante «Backup in corso… 40%»')
test('prima volta: Scegli la cartella → Aggiorna backup → avanzamento → «Backup aggiornato.»')
test('selettore annullato: non cambia niente')
test('primo riservato: impronta, poi password; negata o annullata il backup non parte')
test('password: 7 caratteri, diverse, uguali; l\'occhio; schermo protetto finché è aperto')
test('chiave persa: si chiede quella di prima, «Password sbagliata.»; «Non la ricordo» → impronta, password nuova, riservati ricopiati')
test('cambia password: la nuova apre, la vecchia no; cartella sparita → non cambia')
test('annulla a metà, spazio, cartella sparita, permesso tolto, file non entrati: la scritta resta uscendo e rientrando')
test('cartella ritrovata in un altro posto: continua senza ricopiare')
test('primo backup interrotto, cartella spostata e riscelta: nessun doppione')            // Review Focus 1
test('cartella di un\'altra installazione: non ci scrive; vuota: ricomincia da zero, stessa password')
test('uscendo mentre copia si continua; un import non parte e dice perché; e al contrario')
test('chiuso il pannello o il selettore in qualunque modo, il lavoro si libera')            // Review Focus 3
test('un file o una nota già nella cartella, resi riservati: snackbar e «1 da proteggere»; mai copiati: niente')
test('nel browser: «Si usa dal telefono.»')
```
- [ ] **Steps 2-4:** FAIL → implementare (markup e stili dal mockup) → PASS.
- [ ] **Step 5: Commit** — `feat: la schermata Backup, con la password e il promemoria nel menù`

---

### Task 9: Ripristinare

**Files:** Create `src/ui/folderRestore.ts`, `src/ui/restoreSheet.ts`, `src/ui/components/RestoreSheet.vue`, `tests/ui/folder-restore.test.ts` · Modify `folderBackup.ts` (`restore(repo, where)`), `mediaImport.ts` (`landedFile(fileName)`), `layers.ts` (`'restoreSheet'`), `App.vue`, `BackupScreen.vue`

**Interfaces — Consumes:** `loadIndex`, `joinIndex`, `compare`, `repo.mergeBackup`, `backupFolder.copyOut`, `player.suspend`, `bootstrap`. **Produces:**
```ts
restoreFolder(repo, folder, where, choice: { sealed: boolean; take: 'app' | 'backup' }, hooks): Promise<{ kind: 'done'; files: number; notes: number; tasks: number; lost: string[] } | { kind: 'stopped'; why; files: number } | { kind: 'noRoom'; text } | { kind: 'failed' }>
```
Ordine: spazio sul telefono → audio fermo → `mergeBackup` → `bootstrap` → audio di nuovo libero → per ogni scheda del database con un file nell'indice e senza file nell'app, `copyOut` → adozione. Si adotta se l'app non ha una cartella, o se è la sua in cui ha scritto un altro telefono, e solo se i riservati sono compresi o non ce ne sono: diario rifatto dall'indice, `keepKey`, indice riscritto con il nostro `writerId`.

- [ ] **Step 1: Test**
```ts
test('telefono nuovo: password sbagliata, poi giusta; torna tutto, file compresi; la cartella diventa la sua e il backup dopo non copia niente')
test('senza i riservati: il resto torna, la cartella non è adottata')
test('app con dati: riepilogo, nomi dei diversi, «Tieni quelli dell\'app» già scelto; con «Metti» cambiano')
test('la scheda c\'è ma il file manca: torna')                                             // Review Focus 5
test('un file già nell\'app non si tocca')
test('file rovinato o assente nella cartella: «File mancante» e il messaggio con i nomi')  // 'Ripristinati 210 file. 4 non ci sono o sono rovinati: «Lezione 3» e altri 3.'
test('un file con il percorso di prima (was) si trova')
test('interrotto a metà: rifacendolo si completa; dall\'app non si cancella niente')       // deleteDocuments mai chiamata con file nominati
test('spazio insufficiente: niente cambia')
test('due cartelle con due password: ripristinare dalla seconda non cambia chiave né cartella')
test('il vecchio telefono, dopo l\'adozione, trova «altra installazione»')
test('app vuota con la sua cartella piena: da Aggiorna si passa a Ripristina')
test('backup annullato o fallito → il lavoro si libera')
```
- [ ] **Steps 2-4:** FAIL → implementare → PASS. **Step 5: Commit** — `feat: ripristinare dalla cartella di backup`

---

### Task 10: Prove sull'emulatore, documenti, APK

**Files:** `README.md` delle cartelle toccate, `PRODUCT.md`, `DESIGN.md` (CRLF), `.impeccable/design.json`, `android/README.md`, `TODO-v1.1.md`, `docs/superpowers/handoff-2026-12-26-backup-file.md`, i README di `specs/`, `plans/`, `mockup/`

- [ ] **Step 1:** `npm run build && npx cap sync android && (cd android && ./gradlew testDebugUnitTest assembleDebug)` → BUILD SUCCESSFUL.
- [ ] **Step 2:** su `STBackupProva`, con dati generati, le prove del §10 della spec: giro completo con disinstallazione e ripristino (impronte dei file uguali prima e dopo), file oltre 2 GB, disco pieno, `am force-stop` a metà copia, cartella spostata, permesso tolto, password e nomi riservati cercati in `logcat` e nella cartella (zero risultati), un cifrato aperto sul computer con Tink. Ogni esito va nel passaggio di consegne; ciò che non si è potuto provare è scritto come tale.
- [ ] **Step 3:** revisione di tutto il branch da un revisore a contesto pulito; correzioni con il loro test.
- [ ] **Step 4:** documenti, `TODO-v1.1.md` con le prove sul Pixel (in fondo quella sui dati veri, con prima la copia dei dati sul computer), I1 e M2 chiusi.
- [ ] **Step 5:** suite, `vue-tsc`, APK. **Commit** — `docs: passaggio di consegne del backup dei file`
