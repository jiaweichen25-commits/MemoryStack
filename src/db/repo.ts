/**
 * Il repository: l'unico punto da cui l'app legge e scrive i dati (Dexie, su IndexedDB), con le regole di ogni azione:
 * riporto, spunta, riordino, Più avanti, Cestino, Archivio, backup. Le azioni annullabili restituiscono il loro Undo.
 * Lo crea main.ts; l'interfaccia lo prende con useRepo() (ui/repo.ts).
 */
import type { Table } from 'dexie'
import { addDays, type DateKey, longDate, monthsBefore, todayKey } from '../core/dates'
import { type BackupData, LOCAL_SETTINGS, portableSettings, SCHEMA_VERSION } from '../core/export/backup'
import { noteLabel } from '../core/noteLabel'
import { isEmpty, merge, type Take, type Tables } from '../core/restore'
import type { AudioDocument, Category, CategoryKind, ColorIndex, Document, DocumentKind, DocumentOf, Entry, EntryView, ImageDocument, Note, NoteSummary, PdfDocument, SettingKey, Shape, Task, Undo, VideoDocument } from '../core/model'
import { DEFAULT_REMINDER_TIME, momentOn, type ReminderTask } from '../core/reminders'
import { type RepeatChoice, withDay } from '../core/repeat'
import { planRollover, surplusCopies } from '../core/rollover'
import { createPeriodics, type Fields, type Moved, isPeriodic, openAmong } from './periodics'
import type { SessionDb } from './schema'

/** Una riga del Cestino: una task, una nota, un documento (PDF, immagine, audio o video) o una giornata intera. */
export interface TrashItem {
  kind: 'task' | 'note' | 'document' | 'day'
  /** L'id del record, oppure la data per una giornata intera. */
  id: string
  label: string
  /** Che documento è, solo con `kind: 'document'`: decide icona ed etichetta della riga. */
  documentKind?: DocumentKind
  deletedAt: number
}

/** La pulizia automatica dell'Archivio: spenta, oppure giornate più vecchie di 1 mese, 3 mesi o 1 anno. */
export type ArchiveAutoClean = 'off' | '1m' | '3m' | '1y'

const DAY_MS = 86_400_000
/** Dopo 30 giorni nel Cestino un elemento si elimina per sempre. */
const TRASH_DAYS = 30
/** Il nome di un documento si taglia qui: è un'etichetta, e l'elenco non deve diventare illeggibile per un nome di file assurdo. */
const DOCUMENT_NAME_MAX = 80
/** I mesi di ogni scelta della pulizia automatica; 0 = spenta. */
const AUTO_CLEAN_MONTHS: Record<ArchiveAutoClean, number> = { off: 0, '1m': 1, '3m': 3, '1y': 12 }

/** Una nota come la compila il pannello: titolo ('' se manca), testo, categoria e riservata; titolo e testo senza spazi in testa e in coda. */
export interface NewNote {
  title: string
  text: string
  categoryId: string | null
  reserved: boolean
}

/** Una nuova task come la compila il pannello, con l'interruttore «Importante». */
export interface NewTask {
  title: string
  categoryId: string | null
  due: DateKey | null
  important: boolean
}

/** Una nuova task periodica: ha sempre una scadenza e una ripetizione. */
export interface NewPeriodic extends NewTask {
  due: DateKey
  repeat: RepeatChoice
}

/** Quello che la scheda di un file appena importato ha in comune: il nome mostrato, il file nella cartella privata, quanto occupa, la categoria e se è riservato. */
interface NewDocumentBase {
  /** L'id, quando chi importa l'ha già deciso per dare il nome al file (`<id>.pdf`); altrimenti lo genera il repository. */
  id?: string
  name: string
  fileName: string
  size: number
  categoryId: string | null
  reserved: boolean
}
/** Un PDF appena importato, con le sue pagine. */
export type NewPdf = NewDocumentBase & Pick<PdfDocument, 'kind' | 'pageCount'>
/** Un'immagine appena importata, con la sua anteprima. */
export type NewImage = NewDocumentBase & Pick<ImageDocument, 'kind' | 'thumb'>
/** Un audio appena importato, con la sua durata; punto e velocità li mette il repository. */
export type NewAudio = NewDocumentBase & Pick<AudioDocument, 'kind' | 'durationMs'>
/** Un video appena importato, con anteprima e durata; punto e velocità li mette il repository. */
export type NewVideo = NewDocumentBase & Pick<VideoDocument, 'kind' | 'thumb' | 'durationMs'>
export type NewDocument = NewPdf | NewImage | NewAudio | NewVideo

/** Una nuova categoria come la compila il pannello della categoria: tipo, nome, colore e forma. */
export interface NewCategory {
  name: string
  kind: CategoryKind
  colorIndex: ColorIndex
  shape: Shape
}

/** Dove va una nuova task: in un giorno o in "Più avanti". */
export type Where = { day: DateKey } | 'later'

/** Le categorie create al primo avvio, con il loro colore. */
const DEFAULT_CATEGORIES: ReadonlyArray<[string, ColorIndex]> = [
  ['Studio', 1],
  ['Progetti', 2],
  ['Distrazioni', 3],
]

/** Vero se il record c'è e non è eliminato; per TypeScript esclude anche undefined. */
const alive = <T extends { deletedAt: number | null }>(r: T | undefined): r is T => !!r && r.deletedAt === null

/** Crea il repository su un database. `clock` dà l'ora attuale: nell'app è quella vera, nei test è fissa. */
export function createRepo(db: SessionDb, clock: () => Date) {
  const now = () => clock().getTime()
  /** I campi comuni di un record nuovo: id univoco, date, nessuna eliminazione. */
  const stamp = () => {
    const t = now()
    return { id: crypto.randomUUID(), createdAt: t, updatedAt: t, deletedAt: null }
  }

  /** Le regole delle task periodiche (db/periodics.ts). */
  const periodics = createPeriodics(db, { stamp, now, today: () => todayKey(clock()), nextOpenPosition, carryToToday })

  /** Tutte le righe, impostazioni a parte. */
  const tables = async (): Promise<Tables> => ({
    categories: await db.categories.toArray(),
    tasks: await db.tasks.toArray(),
    entries: await db.entries.toArray(),
    notes: await db.notes.toArray(),
    documents: await db.documents.toArray(),
  })

  /** Il posto dopo l'ultima voce da fare di un giorno. */
  async function nextOpenPosition(date: DateKey): Promise<number> {
    const open = (await db.entries.where('date').equals(date).toArray()).filter(e => alive(e) && !e.done)
    return open.reduce((max, e) => Math.max(max, e.position), -1) + 1
  }

  /**
   * Riporta in oggi una task rimasta da fare in un giorno passato: succede quando si toglie la spunta o si aggiunge
   * una task in una tab di ieri dopo il riporto del giorno, o quando si ripristina dal Cestino. Il riporto gira una
   * volta al giorno e guarda solo l'ultimo giorno, quindi da solo non la porterebbe più avanti.
   * Se la task è della giornata e la sua voce più recente è da fare e prima di oggi, entra in fondo alle da fare di oggi,
   * con lo stesso `since`. Restituisce l'id della voce creata, o null se non serviva. Va chiamata dentro una transazione
   * su tasks ed entries.
   */
  async function carryToToday(taskId: string): Promise<string | null> {
    const task = await db.tasks.get(taskId)
    const today = todayKey(clock())
    const latest = (await db.entries.where('taskId').equals(taskId).toArray())
      .filter(alive)
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!alive(task) || task.location !== 'day' || !latest || latest.done || latest.date >= today) return null
    const position = await nextOpenPosition(today)
    const entry: Entry = { ...stamp(), taskId, date: today, position, done: false, doneAt: null, since: latest.since }
    await db.entries.add(entry)
    return entry.id
  }

  /** La task, se esiste e non è eliminata; altrimenti un errore. */
  async function liveTask(taskId: string): Promise<Task> {
    const task = await db.tasks.get(taskId)
    if (!alive(task)) throw new Error(`Task ${taskId} not found`)
    return task
  }

  /** Le voci da fare di una task da un giorno in poi: le copie che uno spostamento o un'eliminazione tolgono. */
  async function openEntriesFrom(taskId: string, fromDate: DateKey): Promise<Entry[]> {
    return (await db.entries.where('taskId').equals(taskId).toArray()).filter(e => alive(e) && !e.done && e.date >= fromDate)
  }

  /**
   * L'Undo rimette le righe esattamente com'erano prima dell'azione e toglie quelle che l'azione ha creato. Se intanto è passata la
   * mezzanotte, una task che torna da fare arriva anche in oggi.
   */
  function undoFor(before: { tasks?: Task[]; entries?: Entry[]; createdEntryIds?: string[] }): Undo {
    return async () => {
      await db.transaction('rw', db.tasks, db.entries, async () => {
        if (before.createdEntryIds?.length) await db.entries.bulkDelete(before.createdEntryIds)
        if (before.tasks?.length) await db.tasks.bulkPut(before.tasks)
        if (before.entries?.length) await db.entries.bulkPut(before.entries)
        for (const id of new Set([...(before.tasks ?? []).map(t => t.id), ...(before.entries ?? []).map(e => e.taskId)])) await carryToToday(id)
      })
    }
  }

  /** Il Cestino: task e note eliminate, e le giornate intere mandate via dalla pulizia automatica dell'Archivio; dalla più recente. */
  async function trash(): Promise<TrashItem[]> {
    const tasks: TrashItem[] = (await db.tasks.toArray())
      .filter(t => t.deletedAt !== null)
      .map(t => ({ kind: 'task', id: t.id, label: t.title, deletedAt: t.deletedAt as number }))
    const notes: TrashItem[] = (await db.notes.toArray())
      .filter(n => n.deletedAt !== null)
      .map(n => ({ kind: 'note', id: n.id, label: noteLabel(n), deletedAt: n.deletedAt as number }))
    const documents: TrashItem[] = (await db.documents.toArray())
      .filter(d => d.deletedAt !== null)
      .map(d => ({ kind: 'document', documentKind: d.kind, id: d.id, label: d.name, deletedAt: d.deletedAt as number }))
    // Una giornata compare una volta sola, con l'eliminazione più recente tra le sue voci.
    const days = new Map<DateKey, number>()
    for (const e of await db.entries.toArray()) {
      if (e.trashedAsDay && e.deletedAt !== null) days.set(e.date, Math.max(days.get(e.date) ?? 0, e.deletedAt))
    }
    const dayItems: TrashItem[] = [...days].map(([date, deletedAt]) => ({ kind: 'day', id: date, label: `Giornata di ${longDate(date)}`, deletedAt }))
    return [...tasks, ...notes, ...documents, ...dayItems].sort((a, b) => b.deletedAt - a.deletedAt)
  }

  /** Le voci di una giornata finita nel Cestino come giornata intera. */
  async function trashedDayEntries(date: DateKey): Promise<Entry[]> {
    return (await db.entries.where('date').equals(date).toArray()).filter(e => e.trashedAsDay && e.deletedAt !== null)
  }

  /**
   * Elimina per sempre un elemento del Cestino: una task con tutte le sue voci, una nota, un documento, o le voci di una giornata.
   * Restituisce i `fileName` dei documenti spariti: il file vero lo cancella chi chiama (platform/documentFiles.ts),
   * perché il repository non tocca il filesystem.
   */
  async function deleteForever(item: TrashItem): Promise<string[]> {
    return db.transaction('rw', db.tasks, db.entries, db.notes, db.documents, async () => {
      if (item.kind === 'task') {
        await db.tasks.delete(item.id)
        await db.entries.where('taskId').equals(item.id).delete()
      } else if (item.kind === 'note') {
        await db.notes.delete(item.id)
      } else if (item.kind === 'document') {
        const doc = await db.documents.get(item.id)
        await db.documents.delete(item.id)
        return doc ? [doc.fileName] : []
      } else {
        const entries = await trashedDayEntries(item.id)
        await db.entries.bulkDelete(entries.map(e => e.id))
        // Le task che vivevano solo in quella giornata resterebbero nel database senza comparire da nessuna parte: vanno via anche loro.
        // Quelle nel Cestino come task restano: le gestisce la loro voce del Cestino.
        for (const taskId of new Set(entries.map(e => e.taskId))) {
          const task = await db.tasks.get(taskId)
          const left = await db.entries.where('taskId').equals(taskId).count()
          if (alive(task) && task.location !== 'later' && left === 0) await db.tasks.delete(taskId)
        }
      }
      return []
    })
  }

  return {
    /** Il giorno di oggi secondo l'orologio. */
    today: (): DateKey => todayKey(clock()),

    /** L'ora attuale secondo l'orologio: quella vera nell'app, fissa nei test. */
    now: (): Date => clock(),

    /** Al primo avvio crea le categorie predefinite. Conta anche quelle eliminate: se l'utente le toglie tutte, non ricompaiono. */
    async ensureDefaults(): Promise<void> {
      await db.transaction('rw', db.categories, async () => {
        if ((await db.categories.count()) > 0) return
        await db.categories.bulkAdd(
          DEFAULT_CATEGORIES.map(([name, colorIndex], order) => ({ ...stamp(), kind: 'task' as const, name, colorIndex, shape: 'star' as const, order })),
        )
      })
    },

    /** Le categorie non eliminate di un tipo (delle task, delle note, di Leggere…), in ordine. */
    async categories(kind: CategoryKind): Promise<Category[]> {
      return (await db.categories.where('kind').equals(kind).sortBy('order')).filter(alive)
    },

    /** Una categoria di qualunque tipo; undefined se non c'è o è eliminata. */
    async getCategory(id: string): Promise<Category | undefined> {
      const category = await db.categories.get(id)
      return category && alive(category) ? category : undefined
    },

    /** Crea una task: in un giorno, in fondo alle da fare, oppure in "Più avanti". */
    async addTask(input: NewTask, where: Where): Promise<Task> {
      const task: Task = {
        ...stamp(),
        title: input.title,
        categoryId: input.categoryId,
        due: input.due,
        location: where === 'later' ? 'later' : 'day',
        important: input.important,
        remindedDue: null,
        remindedAt: null,
        repeat: null,
        periodicId: null,
        lastDone: null,
      }
      await db.transaction('rw', db.tasks, db.entries, async () => {
        await db.tasks.add(task)
        if (where === 'later') return
        const position = await nextOpenPosition(where.day)
        await db.entries.add({ ...stamp(), taskId: task.id, date: where.day, position, done: false, doneAt: null, since: where.day })
        // Aggiunta da fare in un giorno passato (tab di ieri, o pannello rimasto aperto oltre la mezzanotte): arriva anche in oggi.
        await carryToToday(task.id)
      })
      return task
    },

    /** Crea una task periodica: resta in "Più avanti", e se scade oggi o prima entra anche in Giornata. */
    async addPeriodic({ title, categoryId, due, important, repeat }: NewPeriodic): Promise<{ task: Task; undo: Undo }> {
      const task: Task = { ...stamp(), title, categoryId, due, location: 'later', important, remindedDue: null, remindedAt: null, repeat: withDay(repeat, due, null), periodicId: null, lastDone: null }
      const undo = await db.transaction('rw', db.tasks, db.entries, async () =>
        periodics.tracked([task.id], async () => {
          await db.tasks.add(task)
          await periodics.settle(task.id)
        }),
      )
      return { task, undo }
    },

    /** Gli id delle periodiche che hanno una volta in corso, cioè già in Giornata. La legge Più avanti dal vivo: letture in blocco (ui/useLiveQuery.ts). */
    async periodicsInDay(): Promise<Set<string>> {
      const ids = (await db.tasks.where('location').equals('later').toArray()).filter(isPeriodic).map(t => t.id)
      const turns = (await db.tasks.where('periodicId').anyOf(ids).toArray()).filter(t => alive(t) && t.location === 'day')
      const entries = await db.entries.where('taskId').anyOf(turns.map(t => t.id)).toArray()
      return new Set(openAmong(turns, entries).flatMap(o => o.task.periodicId ?? []))
    },

    /** La task, se esiste e non è eliminata. */
    async getTask(id: string): Promise<Task | undefined> {
      const task = await db.tasks.get(id)
      return alive(task) ? task : undefined
    },

    /**
     * Cambia titolo, categoria, scadenza, «Importante» o ripetizione di una task (`repeat`: null spegne «Periodica», mancante non la tocca).
     * Da una periodica o dalla sua volta in corso si cambiano tutte e due; una volta già fatta o tolta cambia solo titolo e categoria.
     * `due` va passata solo se l'utente ha toccato la data. Il risultato non è null se la task è uscita dalla Giornata.
     */
    async updateTask(id: string, { repeat, ...fields }: Fields & { repeat?: RepeatChoice | null }): Promise<Moved> {
      return db.transaction('rw', db.tasks, db.entries, db.settings, async () => {
        const task = await db.tasks.get(id)
        if (!task) return null
        const p = (await periodics.get(id)) ?? (await periodics.of(task))
        if (p && p.id !== id && (await periodics.current(p.id))?.id !== id) {
          const { title = task.title, categoryId = task.categoryId } = fields
          await db.tasks.put({ ...task, title, categoryId, updatedAt: now() })
          return null
        }
        if (p && repeat === null) {
          const time = (await db.settings.get('reminderTime'))?.value
          await periodics.turnOff(p, fields, due => {
            const at = due === todayKey(clock()) ? +momentOn(due, typeof time === 'string' ? time : DEFAULT_REMINDER_TIME) : null
            return at !== null && at <= now() ? at : null
          })
          return null
        }
        if (p) return periodics.edit(p, fields, repeat ?? undefined)
        if (repeat) return periodics.turnOn(task, fields, repeat)
        await db.tasks.put({ ...task, ...fields, updatedAt: now() })
        return null
      })
    },

    /**
     * Che posto ha una task tra le periodiche: `periodic`, se è una periodica o la sua volta in corso, e `turn`, la volta in corso se c'è.
     * `past`: è una volta già fatta o tolta di una periodica che c'è ancora.
     */
    async periodicFor(taskId: string): Promise<{ periodic: Task | null; turn: Task | null; past: boolean }> {
      const task = await db.tasks.get(taskId)
      const periodic = alive(task) ? ((await periodics.get(taskId)) ?? (await periodics.of(task))) : null
      if (!periodic) return { periodic: null, turn: null, past: false }
      const turn = (await periodics.current(periodic.id)) ?? null
      return periodic.id === taskId || turn?.id === taskId ? { periodic, turn, past: false } : { periodic: null, turn: null, past: true }
    },

    /** «Salta questa volta»: la volta esce dalla Giornata e la periodica passa alla data dopo. Null se non c'era niente da saltare. */
    async skipPeriodic(periodicId: string): Promise<Moved> {
      return db.transaction('rw', db.tasks, db.entries, async () => {
        const p = await periodics.get(periodicId)
        return p ? periodics.skip(p) : null
      })
    },

    /**
     * Le voci di un giorno: prima le da fare, per posizione, poi le fatte, dalla spuntata più di recente.
     * La Giornata la legge dal vivo: le letture sono in blocco, mai una per riga (ui/useLiveQuery.ts).
     */
    async dayEntries(date: DateKey): Promise<EntryView[]> {
      const entries = (await db.entries.where('date').equals(date).toArray()).filter(alive)
      const tasks = new Map((await db.tasks.bulkGet(entries.map(e => e.taskId))).filter(alive).map(t => [t.id, t]))
      const categories = new Map((await db.categories.toArray()).filter(alive).map(c => [c.id, c]))
      // Le task che hanno una voce anche in un giorno dopo: nei giorni passati la riga mostra "Riportata".
      const laterDays = (await db.entries.where('date').above(date).toArray()).filter(alive)
      const carried = new Set(laterDays.map(e => e.taskId))
      // Le volte in corso, con la loro periodica: si cercano solo tra le righe da fare, perché quelle fatte non la mostrano.
      const maybe = [...new Set(entries.filter(e => !e.done).map(e => e.taskId))].flatMap(id => tasks.get(id) ?? []).filter(t => t.periodicId !== null)
      const rows = new Map((await db.tasks.bulkGet(maybe.map(t => t.periodicId!))).filter(isPeriodic).map(p => [p.id, p]))
      const copies = await db.entries.where('taskId').anyOf(maybe.map(t => t.id)).toArray()
      const openTurns = new Map(openAmong(maybe, copies).map(o => [o.task.id, rows.get(o.task.periodicId!)]))
      const views: EntryView[] = entries.flatMap(e => {
        const task = tasks.get(e.taskId)
        if (!task) return []
        const category = task.categoryId ? (categories.get(task.categoryId) ?? null) : null
        return [{ ...e, task, category, carriedForward: carried.has(e.taskId), periodic: openTurns.get(e.taskId) ?? null }]
      })
      const open = views.filter(v => !v.done).sort((a, b) => a.position - b.position)
      const done = views.filter(v => v.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
      return [...open, ...done]
    },

    /**
     * Le task non eliminate, una per task, con quello che serve al calcolo degli avvisi (core/reminders.ts).
     * Una task della Giornata è fatta se la sua voce non eliminata più recente è fatta, o se non ha più voci; in Più avanti non si spunta.
     * Per una periodica c'è solo la sua riga: le volte mancano, tranne quelle rimaste senza periodica, che sono task come le altre.
     */
    async reminderTasks(): Promise<ReminderTask[]> {
      const tasks = (await db.tasks.toArray()).filter(alive)
      const latest = new Map<string, Entry>()
      for (const e of await db.entries.toArray()) {
        if (!alive(e)) continue
        const seen = latest.get(e.taskId)
        if (!seen || e.date > seen.date) latest.set(e.taskId, e)
      }
      const periodicIds = new Set(tasks.filter(t => t.repeat).map(t => t.id))
      return tasks.filter(t => t.periodicId === null || !periodicIds.has(t.periodicId)).map(t => {
        const entry = latest.get(t.id)
        const done = t.location === 'past' || (t.location === 'day' && (!entry || entry.done))
        return { id: t.id, title: t.title, due: t.due, important: t.important, done, remindedDue: t.remindedDue, remindedAt: t.remindedAt, repeat: t.repeat }
      })
    },

    /** Segna la scadenza avvisata di alcune task e il momento del loro avviso. Non tocca updatedAt: non è una modifica dell'utente. */
    async markReminded(items: Array<{ taskId: string; due: DateKey; at: number }>): Promise<void> {
      await db.transaction('rw', db.tasks, async () => {
        for (const { taskId, due, at } of items) await db.tasks.update(taskId, { remindedDue: due, remindedAt: at })
      })
    },

    /** Le task di "Più avanti", non eliminate. */
    async laterTasks(): Promise<Task[]> {
      return (await db.tasks.where('location').equals('later').toArray()).filter(alive)
    },

    /**
     * Il riporto: porta in oggi le task non fatte di ieri, prima di quelle già aggiunte oggi.
     * L'"ultimo giorno" è il più recente registrato prima di oggi, così dopo una lunga assenza si arriva dritti a oggi.
     * Gira una volta al giorno (lastRolloverDate). Poi, ogni volta, le task periodiche scadute entrano in Giornata: rifarlo non cambia niente.
     * Restituisce quante voci ha creato.
     */
    async runRollover(): Promise<number> {
      const today = todayKey(clock())
      return db.transaction('rw', db.entries, db.tasks, db.settings, async () => {
        const last = await db.settings.get('lastRolloverDate')
        if (last?.value === today) return periodics.settleAll()
        const before = (await db.entries.where('date').below(today).toArray()).filter(alive)
        let created = 0
        if (before.length > 0) {
          const lastDay = before.reduce((max, e) => (e.date > max ? e.date : max), before[0].date)
          const lastDayEntries = before.filter(e => e.date === lastDay)
          const todayEntries = (await db.entries.where('date').equals(today).toArray()).filter(alive)
          const tasks = (await db.tasks.bulkGet([...new Set(lastDayEntries.map(e => e.taskId))])).filter(alive)
          const live = new Set(tasks.filter(t => t.location === 'day').map(t => t.id))
          const plan = planRollover(lastDayEntries, todayEntries, live)
          if (plan.length > 0) {
            const t = now()
            // Le voci già in oggi scendono di plan.length posti; quelle riportate prendono i posti in cima.
            await db.entries.bulkPut(todayEntries.map(e => ({ ...e, position: e.position + plan.length, updatedAt: t })))
            await db.entries.bulkAdd(
              plan.map((p, position) => ({ ...stamp(), taskId: p.taskId, date: today, position, done: false, doneAt: null, since: p.since })),
            )
            created = plan.length
          }
        }
        await db.settings.put({ key: 'lastRolloverDate', value: today })
        return created + (await periodics.settleAll())
      })
    },

    /**
     * Spuntare porta la voce in cima a "Completate". Spuntare in un giorno passato toglie anche le copie
     * riportate nei giorni dopo, perché la task è stata fatta davvero quel giorno. Togliere la spunta la manda in fondo alle da fare.
     * Completare una periodica la porta alla data dopo (db/periodics.ts): `next` è quella data, e null in ogni altro caso.
     */
    async setDone(entryId: string, done: boolean): Promise<Undo & { next: DateKey | null }> {
      return db.transaction('rw', db.tasks, db.entries, async () => {
        const entry = await db.entries.get(entryId)
        const answer = (undo: Undo, next: DateKey | null = null) => Object.assign(undo, { next })
        // Un secondo tocco sulla stessa casella non fa niente: una periodica salterebbe un'altra data, o la riga può essere già sparita.
        if (entry?.done === done) return answer(async () => {})
        if (!alive(entry)) throw new Error(`Entry ${entryId} not found`)
        const task = await db.tasks.get(entry.taskId)
        const periodic = alive(task) ? await periodics.of(task) : null
        if (alive(task) && periodic) {
          let next: DateKey | null = null
          const undo = await periodics.tracked([periodic.id, task.id], async () => {
            if (done) next = await periodics.tick(periodic, task, entry)
            else await periodics.untick(periodic, task, entry)
          })
          return answer(undo, next)
        }
        const t = now()
        if (!done) {
          const position = await nextOpenPosition(entry.date)
          await db.entries.put({ ...entry, done: false, doneAt: null, position, updatedAt: t })
          // Fatta ieri, ma spuntata oggi per sbaglio: vale la spunta di ieri, e le copie dopo se ne vanno.
          const copies = (await db.entries.where('taskId').equals(entry.taskId).toArray()).filter(alive).sort((a, b) => b.date.localeCompare(a.date))
          const surplus = surplusCopies(copies, entry.since)
          if (surplus.length) {
            await db.entries.bulkPut(surplus.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
            return answer(undoFor({ entries: [...surplus.filter(e => e.id !== entry.id), entry] }))
          }
          // La volta di una periodica che non c'è più è una task come le altre.
          const orphan = alive(task) && task.location === 'past' ? [task] : []
          await db.tasks.bulkPut(orphan.map(o => ({ ...o, location: 'day' as const, updatedAt: t })))
          // Tolta la spunta in un giorno passato, la task torna anche in oggi; Annulla toglie anche quella copia.
          const created = await carryToToday(entry.taskId)
          return answer(undoFor({ tasks: orphan, entries: [entry], createdEntryIds: created ? [created] : [] }))
        }
        const laterCopies = (await db.entries.where('taskId').equals(entry.taskId).toArray()).filter(
          e => alive(e) && !e.done && e.date > entry.date,
        )
        await db.entries.put({ ...entry, done: true, doneAt: t, updatedAt: t })
        await db.entries.bulkPut(laterCopies.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
        return answer(undoFor({ entries: [entry, ...laterCopies] }))
      })
    },

    /** Sposta una voce da fare al posto `toIndex` tra le da fare del suo giorno; le posizioni diventano 0…n−1. */
    async reorder(date: DateKey, entryId: string, toIndex: number): Promise<void> {
      await db.transaction('rw', db.entries, async () => {
        const open = (await db.entries.where('date').equals(date).toArray())
          .filter(e => alive(e) && !e.done)
          .sort((a, b) => a.position - b.position)
        const from = open.findIndex(e => e.id === entryId)
        if (from < 0) return
        const [moved] = open.splice(from, 1)
        open.splice(Math.max(0, Math.min(toIndex, open.length)), 0, moved)
        const t = now()
        await db.entries.bulkPut(open.map((e, position) => ({ ...e, position, updatedAt: t })))
      })
    },

    /** "Rimanda a Più avanti": la task lascia le liste dei giorni da `fromDate` in poi; le voci fatte e i giorni prima restano come storico. */
    async moveToLater(taskId: string, fromDate: DateKey): Promise<Undo> {
      return db.transaction('rw', db.tasks, db.entries, async () => {
        const task = await liveTask(taskId)
        const p = await periodics.of(task)
        if (p) return periodics.postpone(p, task)
        const open = await openEntriesFrom(taskId, fromDate)
        const t = now()
        // La volta di una periodica che non c'è più diventa una task di Più avanti come le altre.
        await db.tasks.put({ ...task, location: 'later', periodicId: null, updatedAt: t })
        await db.entries.bulkPut(open.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
        return undoFor({ tasks: [task], entries: open })
      })
    },

    /** "Porta in oggi": la task entra in oggi in fondo alle da fare, e il conto del riporto riparte da oggi. Null se c'era già. */
    async bringToday(taskId: string): Promise<Undo | null> {
      const today = todayKey(clock())
      return db.transaction('rw', db.tasks, db.entries, async () => {
        const task = await liveTask(taskId)
        // Un secondo tocco (doppio tocco su "In oggi") trova la task già fuori da Più avanti: non fa niente.
        if (task.location !== 'later') return null
        // Una periodica resta in Più avanti: in oggi arriva una sua volta, se non c'è già.
        const periodic = await periodics.get(taskId)
        if (periodic) return (await periodics.current(taskId)) ? null : periodics.tracked([taskId], () => periodics.bring(periodic))
        const position = await nextOpenPosition(today)
        const entry: Entry = { ...stamp(), taskId, date: today, position, done: false, doneAt: null, since: today }
        await db.tasks.put({ ...task, location: 'day', updatedAt: now() })
        await db.entries.add(entry)
        return undoFor({ tasks: [task], createdEntryIds: [entry.id] })
      })
    },

    /** Eliminazione morbida: la task e le sue voci da fare da `fromDate` in poi hanno lo stesso deletedAt, così il Cestino le ripristina insieme. `fromDate` è null quando si elimina da "Più avanti". */
    async deleteTask(taskId: string, fromDate: DateKey | null): Promise<Undo> {
      return db.transaction('rw', db.tasks, db.entries, async () => {
        const task = await liveTask(taskId)
        // Dalla periodica o dalla sua volta in corso si elimina la periodica; una volta già fatta si elimina da sola.
        const p = (await periodics.get(taskId)) ?? (await periodics.of(task))
        if (p && (p.id === taskId || (await periodics.current(p.id))?.id === taskId)) return periodics.remove(p)
        const open = fromDate === null ? [] : await openEntriesFrom(taskId, fromDate)
        const t = now()
        await db.tasks.put({ ...task, deletedAt: t, updatedAt: t })
        await db.entries.bulkPut(open.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
        return undoFor({ tasks: [task], entries: open })
      })
    },

    /** Una nuova categoria, in fondo all'elenco del suo tipo; colore e forma li sceglie l'utente. */
    async addCategory(input: NewCategory): Promise<Category> {
      return db.transaction('rw', db.categories, async () => {
        const same = (await db.categories.where('kind').equals(input.kind).toArray()).filter(alive)
        const order = same.reduce((max, c) => Math.max(max, c.order), -1) + 1
        const category: Category = { ...stamp(), ...input, order }
        await db.categories.add(category)
        return category
      })
    },

    /** Cambia nome, colore o forma di una categoria. */
    async updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'colorIndex' | 'shape'>>): Promise<void> {
      await db.categories.update(id, { ...patch, updatedAt: now() })
    },

    /** La categoria se ne va; ciò che ce l'aveva — task, note o documenti, secondo il tipo della categoria — resta, senza categoria. */
    async deleteCategory(id: string): Promise<void> {
      await db.transaction('rw', db.categories, db.tasks, db.notes, db.documents, async () => {
        const category = await db.categories.get(id)
        if (!category) return
        const t = now()
        await db.categories.update(id, { deletedAt: t, updatedAt: t })
        if (category.kind === 'note') {
          const notes = await db.notes.where('categoryId').equals(id).toArray()
          await db.notes.bulkPut(notes.map(note => ({ ...note, categoryId: null, updatedAt: t })))
        } else if (category.kind === 'task') {
          const tasks = await db.tasks.where('categoryId').equals(id).toArray()
          await db.tasks.bulkPut(tasks.map(task => ({ ...task, categoryId: null, updatedAt: t })))
        } else {
          const documents = await db.documents.where('categoryId').equals(id).toArray()
          await db.documents.bulkPut(documents.map(doc => ({ ...doc, categoryId: null, updatedAt: t })))
        }
      })
    },

    /** I giorni più vecchi delle tre tab che hanno ancora qualcosa da mostrare, dal più recente. */
    async archiveDays(): Promise<DateKey[]> {
      const firstTab = addDays(todayKey(clock()), -2)
      const entries = (await db.entries.where('date').below(firstTab).toArray()).filter(alive)
      const liveTasks = new Set((await db.tasks.bulkGet([...new Set(entries.map(e => e.taskId))])).filter(alive).map(t => t.id))
      return [...new Set(entries.filter(e => liveTasks.has(e.taskId)).map(e => e.date))].sort().reverse()
    },

    /** La lista dell'Archivio in una sola lettura: ogni giorno più vecchio delle tab, con quante task fatte e non fatte. */
    async archiveSummary(): Promise<Array<{ date: DateKey; done: number; open: number }>> {
      const firstTab = addDays(todayKey(clock()), -2)
      const entries = (await db.entries.where('date').below(firstTab).toArray()).filter(alive)
      const liveTasks = new Set((await db.tasks.bulkGet([...new Set(entries.map(e => e.taskId))])).filter(alive).map(t => t.id))
      const days = new Map<DateKey, { done: number; open: number }>()
      for (const e of entries) {
        if (!liveTasks.has(e.taskId)) continue
        const count = days.get(e.date) ?? { done: 0, open: 0 }
        if (e.done) count.done++
        else count.open++
        days.set(e.date, count)
      }
      return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, count]) => ({ date, ...count }))
    },

    /** Le note non eliminate, dalla più recente, pronte per l'elenco: il testo di una nota riservata non esce da qui. */
    async notes(): Promise<NoteSummary[]> {
      return (await db.notes.orderBy('createdAt').reverse().toArray()).filter(alive).map(({ text, ...rest }) => ({ ...rest, preview: rest.reserved ? '' : text }))
    },

    /** Gli id di tutte le note riservate, anche nel Cestino: per il conto di ciò che nella cartella di backup è ancora da proteggere. */
    async reservedNoteIds(): Promise<string[]> {
      return (await db.notes.toArray()).filter(n => n.reserved).map(n => n.id)
    },

    /** Una nota intera, se non è eliminata. Per una nota riservata l'interfaccia la chiede solo dopo impronta o PIN. */
    async getNote(id: string): Promise<Note | undefined> {
      const note = await db.notes.get(id)
      return alive(note) ? note : undefined
    },

    async addNote(input: NewNote): Promise<Note> {
      const note: Note = { ...stamp(), ...input }
      await db.notes.add(note)
      return note
    },

    async updateNote(id: string, input: NewNote): Promise<void> {
      await db.notes.update(id, { ...input, updatedAt: now() })
    },

    /** Manda la nota nel Cestino; l'Undo la rimette com'era. */
    async deleteNote(id: string): Promise<Undo> {
      const note = await db.notes.get(id)
      if (!alive(note)) throw new Error(`Note ${id} not found`)
      const t = now()
      await db.notes.put({ ...note, deletedAt: t, updatedAt: t })
      return async () => {
        await db.notes.put(note)
      }
    },

    /**
     * Le schede di un tipo (PDF, immagini, audio o video) non eliminate, dalla più recente importata. Il tipo si chiede sempre:
     * dimenticarlo farebbe comparire le immagini in Leggere, e così invece è un errore di compilazione.
     * L'anteprima di un'immagine o di un video riservati non esce da qui: c'è solo nella scheda intera (getDocument).
     * `categoryId` non passato = tutte; una categoria = solo quelle; `null` = solo quelle senza categoria.
     */
    async documents<K extends DocumentKind>(kind: K, categoryId?: string | null): Promise<DocumentOf<K>[]> {
      const all = (await db.documents.orderBy('createdAt').reverse().toArray())
        .filter((d): d is DocumentOf<K> => alive(d) && d.kind === kind)
        .map(d => ('thumb' in d && d.reserved ? { ...d, thumb: null } : d))
      return categoryId === undefined ? all : all.filter(d => d.categoryId === categoryId)
    },

    /**
     * I `fileName` di tutte le schede, di ogni tipo, anche di quelle nel Cestino: un file nel Cestino non è orfano,
     * perché la scheda si può ancora ripristinare. Serve a riconoscere i file che nessuna scheda nomina più.
     */
    async documentFileNames(): Promise<string[]> {
      return (await db.documents.toArray()).map(d => d.fileName)
    },

    /** La scheda di un documento, se non è eliminata. Per uno riservato l'interfaccia la chiede solo dopo impronta o PIN. */
    async getDocument(id: string): Promise<Document | undefined> {
      const doc = await db.documents.get(id)
      return alive(doc) ? doc : undefined
    },

    /**
     * Crea la scheda di un file appena copiato nella cartella privata. Il nome si taglia a 80 caratteri; il file lo nomina
     * chi chiama, a partire dall'id. `after` è il `createdAt` della scheda che deve restare sotto: chi importa più immagini
     * insieme lo passa, così due schede nate nello stesso millisecondo non si scambiano di posto.
     */
    async addDocument(input: NewDocument, after = 0): Promise<Document> {
      const base = stamp()
      const common = { ...base, id: input.id ?? base.id, name: input.name.slice(0, DOCUMENT_NAME_MAX), createdAt: Math.max(base.createdAt, after + 1) }
      const doc: Document =
        input.kind === 'pdf' ? { ...input, ...common, lastPage: 1 }
        : input.kind === 'audio' || input.kind === 'video' ? { ...input, ...common, lastPositionMs: 0, speed: 1 }
        : { ...input, ...common }
      await db.documents.add(doc)
      return doc
    },

    /**
     * Cambia nome, categoria, «Riservata», pagina raggiunta (di un PDF), punto raggiunto o velocità (di un audio o di un video). Il nome si taglia come all'import.
     * Vale anche per una scheda nel Cestino; una che non esiste più si ignora.
     */
    async updateDocument(
      id: string,
      patch: Partial<Pick<PdfDocument, 'name' | 'categoryId' | 'reserved' | 'lastPage'> & Pick<AudioDocument, 'lastPositionMs' | 'speed'>>,
    ): Promise<void> {
      const name = patch.name === undefined ? {} : { name: patch.name.slice(0, DOCUMENT_NAME_MAX) }
      await db.documents.update(id, { ...patch, ...name, updatedAt: now() })
    },

    /** Manda il documento nel Cestino; il file vero resta finché il Cestino non si svuota. L'Undo rimette la scheda com'era. */
    async deleteDocument(id: string): Promise<Undo> {
      const doc = await db.documents.get(id)
      if (!alive(doc)) throw new Error(`Document ${id} not found`)
      const t = now()
      await db.documents.put({ ...doc, deletedAt: t, updatedAt: t })
      return async () => {
        await db.documents.put(doc)
      }
    },

    trash,

    /** Ripristina un elemento del Cestino. Per una task tornano anche le voci eliminate insieme a lei (stesso deletedAt); per una giornata, tutte le sue voci. */
    async restore(item: TrashItem): Promise<void> {
      await db.transaction('rw', db.tasks, db.entries, db.notes, db.documents, async () => {
        const t = now()
        if (item.kind === 'task') {
          await db.tasks.update(item.id, { deletedAt: null, updatedAt: t })
          const sameAction = (await db.entries.where('taskId').equals(item.id).toArray()).filter(e => e.deletedAt === item.deletedAt)
          await db.entries.bulkPut(sameAction.map(e => ({ ...e, deletedAt: null, updatedAt: t })))
          // Una periodica, o una sua volta, si rimette a posto da sé: se la scadenza è arrivata rientra in Giornata.
          const task = await db.tasks.get(item.id)
          const p = (await periodics.get(item.id)) ?? (task ? await periodics.of(task) : null)
          if (p) await periodics.settle(p.id)
          // Eliminata in un giorno passato, la task tornerebbe solo lì: torna anche in oggi, se era ancora da fare.
          else await carryToToday(item.id)
        } else if (item.kind === 'note') {
          await db.notes.update(item.id, { deletedAt: null, updatedAt: t })
        } else if (item.kind === 'document') {
          await db.documents.update(item.id, { deletedAt: null, updatedAt: t })
        } else {
          const entries = await trashedDayEntries(item.id)
          await db.entries.bulkPut(entries.map(e => ({ ...e, deletedAt: null, trashedAsDay: false, keptFromAutoClean: true, updatedAt: t })))
        }
      })
    },

    deleteForever,

    /**
     * Elimina per sempre ciò che sta nel Cestino da più di 30 giorni, e gli avanzi nascosti delle azioni passate.
     * Restituisce quanti elementi del Cestino ha eliminato e i `fileName` dei documenti spariti, da cancellare da chi chiama.
     */
    async purgeTrash(): Promise<{ count: number; fileNames: string[] }> {
      const cutoff = now() - TRASH_DAYS * DAY_MS
      const expired = (await trash()).filter(i => i.deletedAt < cutoff)
      const fileNames: string[] = []
      for (const item of expired) fileNames.push(...(await deleteForever(item)))
      // Avanzi: voci eliminate che il Cestino non mostra, per esempio le copie tolte da una spunta o da "Rimanda a Più avanti".
      const entries = await db.entries.toArray()
      const leftovers = new Set(entries.filter(e => e.deletedAt !== null && e.deletedAt < cutoff && !e.trashedAsDay).map(e => e.id))
      await db.entries.bulkDelete([...leftovers])
      // Avanzi delle periodiche: le volte fatte o tolte dalla Giornata che non hanno più nessun giorno.
      const used = new Set(entries.filter(e => !leftovers.has(e.id)).map(e => e.taskId))
      const empty = (await db.tasks.where('location').equals('past').toArray()).filter(t => alive(t) && t.updatedAt < cutoff && !used.has(t.id))
      await db.tasks.bulkDelete(empty.map(t => t.id))
      return { count: expired.length, fileNames }
    },

    /** Con l'opzione accesa, le giornate archiviate più vecchie di 1, 3 o 12 mesi vanno nel Cestino come giornate intere. Restituisce quante sono. */
    async applyArchiveAutoClean(): Promise<number> {
      const mode = await db.settings.get('archiveAutoClean')
      const months = AUTO_CLEAN_MONTHS[(mode?.value as ArchiveAutoClean | undefined) ?? 'off']
      if (!months) return 0
      const cutoff = monthsBefore(todayKey(clock()), months)
      return db.transaction('rw', db.entries, async () => {
        // Le giornate che l'utente ha ripristinato dal Cestino restano: le ha volute tenere.
        const old = (await db.entries.where('date').below(cutoff).toArray()).filter(e => alive(e) && !e.keptFromAutoClean)
        const t = now()
        await db.entries.bulkPut(old.map(e => ({ ...e, deletedAt: t, updatedAt: t, trashedAsDay: true })))
        return new Set(old.map(e => e.date)).size
      })
    },

    /** Tutti i dati per il backup, record eliminati compresi, così importandolo torna tutto esattamente com'era. Le impostazioni che restano sul telefono non ci sono. */
    async exportData(): Promise<BackupData> {
      return {
        app: 'MemoryStack',
        schemaVersion: SCHEMA_VERSION,
        exportedAt: now(),
        ...(await tables()),
        settings: portableSettings(await db.settings.toArray()),
      }
    },

    /** I file che l'import di `data` lascerebbe senza scheda, e che quindi si cancellerebbero: servono a dirlo prima di chiedere conferma. Non cambia niente. */
    async filesLostBy(data: BackupData): Promise<string[]> {
      const nominati = new Set(data.documents.map(d => d.fileName))
      return (await db.documents.toArray()).map(d => d.fileName).filter(f => !nominati.has(f))
    },

    /**
     * Sostituisce tutti i dati con quelli del backup, in un'unica transazione: o cambia tutto o non cambia niente.
     * Restituisce i `fileName` dei documenti che nessuna scheda nomina più: i file veri li cancella chi chiama (platform/documentFiles.ts),
     * perché il repository non tocca il filesystem. Si guarda dopo aver scritto, non prima: un backup rifatto sullo stesso
     * telefono nomina ancora gli stessi file, e nessun documento deve andare perso.
     * I documenti che nel backup sono nel Cestino ripartono da 30 giorni interi: con la data di allora la pulizia che segue
     * l'import cancellerebbe subito il file di un documento che intanto era stato ripristinato (spec Immagini §8).
     * Le impostazioni che restano sul telefono (LOCAL_SETTINGS) non si toccano: tra loro c'è la cartella di backup.
     * Un file che su questo telefono è riservato lo resta, anche se il backup è più vecchio: il file è già qui, e si aprirebbe senza impronta.
     */
    async importData(data: BackupData): Promise<string[]> {
      return db.transaction('rw', [db.categories, db.tasks, db.entries, db.notes, db.documents, db.settings], async () => {
        const present = await db.documents.toArray()
        const prima = present.map(d => d.fileName)
        const riservati = new Set(present.filter(d => d.reserved).map(d => d.fileName))
        await Promise.all([db.categories.clear(), db.tasks.clear(), db.entries.clear(), db.notes.clear(), db.documents.clear()])
        await db.settings.filter(s => !LOCAL_SETTINGS.includes(s.key)).delete()
        await db.categories.bulkAdd(data.categories)
        await db.tasks.bulkAdd(data.tasks)
        await db.entries.bulkAdd(data.entries)
        await db.notes.bulkAdd(data.notes)
        const t = now()
        await db.documents.bulkAdd(data.documents.map(d => ({ ...d, deletedAt: d.deletedAt === null ? null : t, reserved: d.reserved || riservati.has(d.fileName) })))
        await db.settings.bulkAdd(portableSettings(data.settings))
        const nominati = new Set(data.documents.map(d => d.fileName))
        return prima.filter(f => !nominati.has(f))
      })
    },

    /** Vero se nell'app non c'è niente da perdere (core/restore.ts). */
    async isEmpty(): Promise<boolean> {
      return isEmpty(await tables())
    },

    /** Tutte le schede, anche quelle nel Cestino: il loro file resta, e quindi sta nel backup. */
    async allDocuments(): Promise<Document[]> {
      return db.documents.toArray()
    },

    /** Vero se una scheda è riservata, anche nel Cestino; undefined se non esiste più. */
    async isReserved(id: string): Promise<boolean | undefined> {
      return (await db.documents.get(id))?.reserved
    },

    /**
     * Unisce un backup ai dati che ci sono (core/restore.ts), in un'unica transazione: o entra tutto o non cambia niente. Dove le due versioni
     * sono diverse vale quella di `take`. Le impostazioni del backup entrano solo ad app vuota, e mai quelle che restano sul telefono.
     */
    async mergeBackup(data: BackupData, take: Take): Promise<void> {
      await db.transaction('rw', [db.categories, db.tasks, db.entries, db.notes, db.documents, db.settings], async () => {
        const before = await tables()
        const after = merge(before, data, take, now())
        if (isEmpty(before)) await db.settings.bulkPut(portableSettings(data.settings))
        // Si scrive solo ciò che cambia: le anteprime di tutte le schede pesano.
        const write = async <T extends { id: string }>(table: Table<T, string>, old: T[], rows: T[]) => {
          const same = new Set(old)
          const kept = new Set(rows.map(r => r.id))
          await table.bulkDelete(old.filter(r => !kept.has(r.id)).map(r => r.id))
          await table.bulkPut(rows.filter(r => !same.has(r)))
        }
        await write(db.categories, before.categories, after.categories)
        await write(db.tasks, before.tasks, after.tasks)
        await write(db.entries, before.entries, after.entries)
        await write(db.notes, before.notes, after.notes)
        await write(db.documents, before.documents, after.documents)
      })
    },

    /** Segna l'ora dell'ultimo backup JSON, da cui nasce la scritta "Ultimo backup". */
    async markBackup(): Promise<void> {
      await db.settings.put({ key: 'lastBackupAt', value: now() })
    },

    /** Legge un'impostazione; `fallback` se non è mai stata salvata. */
    async getSetting<T>(key: SettingKey, fallback: T): Promise<T> {
      const setting = await db.settings.get(key)
      return setting === undefined ? fallback : (setting.value as T)
    },

    async setSetting(key: SettingKey, value: unknown): Promise<void> {
      await db.settings.put({ key, value })
    },
  }
}

/** Il tipo del repository, ricavato da ciò che createRepo restituisce. */
export type Repo = ReturnType<typeof createRepo>
