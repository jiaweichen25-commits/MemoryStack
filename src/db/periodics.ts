/**
 * Le regole delle task periodiche nel database (spec task periodici §7.3-7.9). La periodica è una riga di Più avanti con `repeat`; ogni sua
 * «volta» è una task normale della Giornata, legata da `periodicId`. La volta **in corso** è quella non eliminata, in Giornata, con la voce
 * più recente da fare: mai più di una per periodica. `settle` rimette a posto una periodica qualunque cosa sia successa, e tutte le azioni
 * finiscono lì. Lo usa solo repo.ts: tutto, tranne l'«Annulla», va chiamato dentro una transazione su tasks ed entries.
 */
import { type DateKey, fromKey } from '../core/dates'
import type { Entry, Repeat, Task, Undo } from '../core/model'
import { currentDue, nextDue, type RepeatChoice, sameRepeat, withDay } from '../core/repeat'
import { surplusCopies } from '../core/rollover'
import type { SessionDb } from './schema'

/** Una periodica: ha sempre una ripetizione e una scadenza. */
export type Periodic = Task & { repeat: Repeat; due: DateKey }

/** Ciò che si cambia dal pannello di una task; `due` manca se l'utente non ha toccato la data. */
export type Fields = Partial<Pick<Task, 'title' | 'categoryId' | 'due' | 'important'>>
/** La volta è uscita dalla Giornata: quando torna, e come annullare. */
export type Moved = { next: DateKey; undo: Undo } | null

interface Base {
  stamp(): { id: string; createdAt: number; updatedAt: number; deletedAt: null }
  now(): number
  today(): DateKey
  /** Il posto dopo l'ultima voce da fare di un giorno. */
  nextOpenPosition(date: DateKey): Promise<number>
  /** Riporta in oggi una task rimasta da fare in un giorno passato. */
  carryToToday(taskId: string): Promise<string | null>
}

const alive = <T extends { deletedAt: number | null }>(r: T | undefined): r is T => !!r && r.deletedAt === null
export const isPeriodic = (t: Task | undefined): t is Periodic => alive(t) && t.repeat !== null && t.due !== null

/** Tra alcune volte, quelle in corso, ognuna con la sua voce più recente: sono ancora in Giornata e quella voce è da fare. `entries`: le loro voci. */
export function openAmong(turns: Task[], entries: Entry[]): Array<{ task: Task; latest: Entry }> {
  const latest = new Map<string, Entry>()
  for (const e of entries) if (alive(e) && e.date > (latest.get(e.taskId)?.date ?? '')) latest.set(e.taskId, e)
  return turns.flatMap(task => {
    const entry = latest.get(task.id)
    return alive(task) && task.location === 'day' && entry && !entry.done ? [{ task, latest: entry }] : []
  })
}

export function createPeriodics(db: SessionDb, { stamp, now, today, nextOpenPosition, carryToToday }: Base) {
  /** La periodica con quell'id; null se non c'è, è nel Cestino o non si ripete più. */
  async function get(id: string | null): Promise<Periodic | null> {
    const task = id === null ? undefined : await db.tasks.get(id)
    return isPeriodic(task) ? task : null
  }

  /** La periodica di cui `task` è una volta, se c'è ancora. */
  const of = (task: Task): Promise<Periodic | null> => get(task.periodicId)

  /** Le voci non eliminate di una task, dalla più recente. */
  const entriesOf = async (taskId: string): Promise<Entry[]> =>
    (await db.entries.where('taskId').equals(taskId).toArray()).filter(alive).sort((a, b) => b.date.localeCompare(a.date))

  /** Le volte in corso, ognuna con la sua voce più recente: di regola una o nessuna. */
  async function openTurns(periodicId: string): Promise<Array<{ task: Task; latest: Entry }>> {
    const turns = (await db.tasks.where('periodicId').equals(periodicId).toArray()).filter(t => alive(t) && t.location === 'day')
    return openAmong(turns, await db.entries.where('taskId').anyOf(turns.map(t => t.id)).toArray())
  }

  /** La volta in corso di una periodica. */
  const current = async (periodicId: string): Promise<Task | undefined> => (await openTurns(periodicId))[0]?.task

  /** Aggiunge una voce da fare in oggi, in fondo. */
  async function addToToday(taskId: string, since: DateKey): Promise<void> {
    const date = today()
    await db.entries.add({ ...stamp(), taskId, date, position: await nextOpenPosition(date), done: false, doneAt: null, since })
  }

  /** Una volta lascia la Giornata: la sua voce di oggi se ne va, e nei giorni passati resta scritta come non fatta. */
  async function leave(turn: Task): Promise<void> {
    const t = now()
    const open = (await entriesOf(turn.id)).filter(e => !e.done && e.date >= today())
    await db.entries.bulkPut(open.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
    await db.tasks.put({ ...turn, location: 'past', updatedAt: t })
  }

  /** Porta la periodica in Giornata, con una volta nuova. */
  async function bring(p: Periodic): Promise<void> {
    const turn: Task = { ...stamp(), title: p.title, categoryId: p.categoryId, due: p.due, location: 'day', important: p.important, remindedDue: null, remindedAt: null, repeat: null, periodicId: p.id, lastDone: p.lastDone }
    await db.tasks.add(turn)
    await addToToday(turn.id, today())
  }

  /**
   * Rimette a posto una periodica; se lo è già non scrive niente. Resta una volta in corso sola: quella con la scadenza della periodica,
   * o la più nuova, di cui la periodica prende la scadenza. Se non ce n'è e la scadenza è arrivata, ne crea una. Quella che resta ha titolo,
   * categoria e «Importante» della periodica, e una voce in oggi. Restituisce quante voci ha aggiunto.
   */
  async function settle(periodicId: string): Promise<number> {
    const p = await get(periodicId)
    if (!p) return 0
    const open = (await openTurns(p.id)).sort((a, b) => (b.task.due ?? '').localeCompare(a.task.due ?? ''))
    const kept = open.find(o => o.task.due === p.due) ?? open[0]
    for (const o of open) if (o !== kept) await leave(o.task)
    if (!kept) {
      if (p.due > today()) return 0
      await bring(p)
      return 1
    }
    const { task, latest } = kept
    if (task.due !== null && task.due !== p.due) await db.tasks.put({ ...p, due: task.due, updatedAt: now() })
    if (task.title !== p.title || task.categoryId !== p.categoryId || task.important !== p.important) {
      await db.tasks.put({ ...task, title: p.title, categoryId: p.categoryId, important: p.important, updatedAt: now() })
    }
    if (latest.date >= today()) return 0
    await addToToday(task.id, latest.since)
    return 1
  }

  /** Tutte le periodiche, dalla scadenza più vecchia: quelle arrivate entrano in Giornata. Restituisce quante voci ha aggiunto. */
  async function settleAll(): Promise<number> {
    const all = (await db.tasks.where('location').equals('later').toArray()).filter(isPeriodic)
    all.sort((a, b) => a.due.localeCompare(b.due) || a.createdAt - b.createdAt)
    let added = 0
    for (const p of all) added += await settle(p.id)
    return added
  }

  /** `turn` diventa la volta in corso, al posto di un'altra, e la periodica ne riprende la scadenza. */
  async function makeCurrent(p: Periodic, turn: Task): Promise<void> {
    for (const o of await openTurns(p.id)) if (o.task.id !== turn.id) await leave(o.task)
    if (turn.location !== 'day') await db.tasks.put({ ...turn, location: 'day', updatedAt: now() })
    await db.tasks.update(p.id, { due: turn.due ?? p.due, updatedAt: now() })
  }

  /** Com'è la periodica dopo che la volta con scadenza `due` è stata fatta il giorno `date`. */
  const afterDone = (p: Periodic, due: DateKey, date: DateKey): Pick<Periodic, 'due' | 'repeat'> => ({
    due: nextDue(due, p.repeat, date),
    // Contando dal completamento, il giorno del mese voluto è quello in cui è stata fatta.
    repeat: p.repeat.from === 'done' ? { ...p.repeat, day: fromKey(date).getDate() } : p.repeat,
  })

  /**
   * Spunta la voce di una volta. Conta come completarla se è quella in corso, o una tolta dalla Giornata la cui scadenza è ancora da fare:
   * allora la periodica passa alla data dopo, che restituisce. Altrimenti cambia solo quel giorno, e restituisce null.
   */
  async function tick(p: Periodic, turn: Task, entry: Entry): Promise<DateKey | null> {
    const t = now()
    const entries = await entriesOf(turn.id)
    const counts = !entries[0].done && turn.due === p.due
    if (counts) await makeCurrent(p, turn)
    const later = entries.filter(e => !e.done && e.date > entry.date)
    await db.entries.put({ ...entry, done: true, doneAt: t, updatedAt: t })
    await db.entries.bulkPut(later.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
    // Una volta fatta è storico: così cercare quella in corso non costa di più con gli anni.
    if (counts) await db.tasks.update(turn.id, { location: 'past', updatedAt: t })
    const lastDone = p.lastDone !== null && p.lastDone > entry.date ? p.lastDone : entry.date
    if (!counts) {
      await db.tasks.update(p.id, { lastDone, updatedAt: t })
      return null
    }
    const next = afterDone(p, p.due, entry.date)
    await db.tasks.update(p.id, { ...next, lastDone, updatedAt: t })
    await settle(p.id)
    return next.due
  }

  /**
   * Il giorno `date` non è più spuntato per una volta: la periodica e le volte che lo avevano come «ultima volta» prendono l'ultimo giorno
   * ancora spuntato fino ad allora. `before` è l'ultima volta che si sapeva prima di quella tolta: più indietro non serve guardare.
   */
  async function forget(p: Periodic, date: DateKey, before: DateKey | null): Promise<void> {
    const turns = await db.tasks.where('periodicId').equals(p.id).toArray()
    const ids = new Set(turns.map(t => t.id))
    const known = before !== null && before <= date ? before : null
    // Contano anche le giornate mandate nel Cestino dalla pulizia dell'Archivio: la volta era stata fatta.
    const done = (await db.entries.where('date').between(known ?? '', date, false, true).toArray()).filter(
      e => e.done && ids.has(e.taskId) && (e.deletedAt === null || e.trashedAsDay),
    )
    const periodic = await db.tasks.get(p.id)
    for (const row of periodic ? [periodic, ...turns] : turns) {
      if (row.lastDone !== date) continue
      // Una volta non può essere stata fatta prima di sé stessa.
      const left = done.filter(e => e.taskId !== row.id).reduce((max, e) => (max === null || e.date > max ? e.date : max), known)
      if (left !== date) await db.tasks.update(row.id, { lastDone: left, updatedAt: now() })
    }
  }

  /**
   * Toglie la spunta alla voce di una volta (spec §7.5). In oggi ce n'è di nuovo una da fare; in un giorno passato torna in oggi solo se
   * la serie non è andata avanti, cioè se la scadenza della periodica è ancora quella che quella spunta aveva prodotto. Se la stessa volta
   * è spuntata anche in un altro giorno, resta fatta.
   */
  async function untick(p: Periodic, turn: Task, entry: Entry): Promise<void> {
    const t = now()
    const advanced = turn.due === null || p.due !== nextDue(turn.due, p.repeat, entry.date)
    await db.entries.put({ ...entry, done: false, doneAt: null, position: await nextOpenPosition(entry.date), updatedAt: t })
    const entries = await entriesOf(turn.id)
    const surplus = surplusCopies(entries, entry.since)
    if (entries[0].done) {
      // Fatta in un giorno dopo.
    } else if (surplus.length) {
      await forget(p, entry.date, turn.lastDone)
      // Se quel giorno è stata fatta anche un'altra volta, la data dopo viene da quella.
      const another = (await db.tasks.get(p.id))?.lastDone === entry.date
      await doneBefore(p, turn, surplus, entries[surplus.length].date, advanced || another)
    } else if (entry.date < today() && advanced) await db.tasks.put({ ...turn, location: 'past', updatedAt: t })
    else await makeCurrent((await get(p.id)) ?? p, await swapWithNewer(p, turn, entry))
    // Dopo lo scambio di swapWithNewer, e prima di settle, che dà alla volta nuova l'«ultima volta» della periodica.
    await forget(p, entry.date, turn.lastDone)
    await settle(p.id)
  }

  /**
   * La spunta appena tolta era di troppo: la volta era già fatta il giorno `date`. Le copie dopo (`surplus`) se ne vanno, come quando si
   * spunta, e la data dopo si conta da quel giorno, se la serie non è andata avanti (`advanced`).
   */
  async function doneBefore(p: Periodic, turn: Task, surplus: Entry[], date: DateKey, advanced: boolean): Promise<void> {
    const t = now()
    await db.entries.bulkPut(surplus.map(e => ({ ...e, deletedAt: t, updatedAt: t })))
    if (advanced || turn.due === null) return
    const next = afterDone(p, turn.due, date)
    const open = await current(p.id)
    if (open) await db.tasks.update(open.id, { due: next.due, updatedAt: t })
    await db.tasks.update(p.id, { ...next, updatedAt: t })
  }

  /**
   * Se lo stesso giorno, dopo `turn`, ne è stata fatta un'altra, da fare torna l'ultima fatta: le due volte si scambiano scadenza e «ultima
   * volta». `entry` è la voce a cui si toglie la spunta, com'era prima. Le volte fatte in altri giorni non c'entrano, qualunque scadenza abbiano.
   */
  async function swapWithNewer(p: Periodic, turn: Task, entry: Entry): Promise<Task> {
    /** Quale viene dopo: l'ora della spunta e, a parità, la scadenza. */
    const after = (a: { at: number | null; due: DateKey | null }, b: typeof a): number => (a.at ?? 0) - (b.at ?? 0) || (a.due ?? '').localeCompare(b.due ?? '')
    const sameDay = (await db.entries.where('date').equals(entry.date).toArray()).filter(e => alive(e) && e.done && e.taskId !== turn.id)
    const others = (await db.tasks.bulkGet(sameDay.map(e => e.taskId))).flatMap((o, i) =>
      alive(o) && o.periodicId === p.id ? [{ task: o, at: sameDay[i].doneAt, due: o.due }] : [],
    )
    const newest = others.filter(o => after(o, { at: entry.doneAt, due: turn.due }) > 0).sort((a, b) => after(b, a))[0]?.task
    if (!newest) return turn
    const swapped = { ...turn, due: newest.due, lastDone: newest.lastDone, updatedAt: now() }
    await db.tasks.bulkPut([swapped, { ...newest, due: turn.due, lastDone: turn.lastDone, updatedAt: now() }])
    return swapped
  }

  /**
   * Le righe di alcune task e delle loro volte, con le voci di quelle task, delle volte ancora in Giornata e di `also`: le voci delle altre
   * volte sono storico, e nessuna azione le tocca senza nominarle. `moving` sono le task di cui ci sono le voci.
   */
  async function family(ids: string[], also: string[] = []): Promise<{ tasks: Task[]; entries: Entry[]; moving: string[] }> {
    const tasks = new Map([...(await db.tasks.bulkGet(ids)).filter(t => t !== undefined), ...(await db.tasks.where('periodicId').anyOf(ids).toArray())].map(t => [t.id, t]))
    const moving = [...new Set([...ids, ...also, ...[...tasks.values()].filter(t => t.location === 'day').map(t => t.id)])]
    return { tasks: [...tasks.values()], entries: await db.entries.where('taskId').anyOf(moving).toArray(), moving }
  }

  /**
   * Esegue `run`, che tocca solo le task `ids`, le loro volte in corso e le task che restituisce, e prepara l'«Annulla»: rimette com'erano le righe
   * cambiate, toglie quelle nate con l'azione, e riporta in oggi ciò che è da fare, perché intanto può essere passata la mezzanotte.
   */
  async function tracked(ids: string[], run: () => Promise<string[] | void>): Promise<Undo> {
    const before = await family(ids)
    const all = [...new Set([...ids, ...((await run()) ?? [])])]
    const after = await family(all, before.moving)
    const changed = <T extends { id: string }>(old: T[], rows: T[]): T[] => {
      const now = new Map(rows.map(r => [r.id, JSON.stringify(r)]))
      return old.filter(r => now.get(r.id) !== JSON.stringify(r))
    }
    const born = <T extends { id: string }>(old: T[], rows: T[]): string[] => {
      const known = new Set(old.map(r => r.id))
      return rows.filter(r => !known.has(r.id)).map(r => r.id)
    }
    const tasks = changed(before.tasks, after.tasks)
    const entries = changed(before.entries, after.entries)
    const [newTasks, newEntries] = [born(before.tasks, after.tasks), born(before.entries, after.entries)]
    return () =>
      db.transaction('rw', db.tasks, db.entries, async () => {
        await db.tasks.bulkPut(tasks)
        await db.entries.bulkPut(entries)
        await db.entries.bulkDelete(newEntries)
        // Con una periodica nata qui se ne vanno anche le volte arrivate dopo.
        const gone = [...newTasks, ...(await db.tasks.where('periodicId').anyOf(newTasks).primaryKeys())]
        await db.tasks.bulkDelete(gone)
        await db.entries.where('taskId').anyOf(gone).delete()
        for (const id of all) await settle(id)
        // Le task che erano normali: quelle delle periodiche le ha già riportate settle.
        for (const id of all) await carryToToday(id)
      })
  }

  /** «Salta questa volta»: solo una scaduta o che scade oggi. La periodica passa alla data dopo come se fosse fatta oggi, senza toccare «ultima volta». */
  async function skip(p: Periodic): Promise<Moved> {
    const turn = await current(p.id)
    if (!turn || p.due > today()) return null
    const next = nextDue(p.due, p.repeat, today())
    const undo = await tracked([p.id], async () => {
      await leave(turn)
      await db.tasks.put({ ...p, due: next, updatedAt: now() })
    })
    return { next, undo }
  }

  /** «Rimanda a Più avanti» della volta portata in anticipo: esce, e la scadenza resta. Una scaduta si salta, non si rimanda. */
  async function postpone(p: Periodic, turn: Task): Promise<Undo> {
    return p.due <= today() ? async () => {} : tracked([p.id], () => leave(turn))
  }

  /** Nel Cestino ci va solo la periodica; la volta in corso esce da oggi e le altre restano. */
  const remove = (p: Periodic): Promise<Undo> =>
    tracked([p.id], async () => {
      const turn = await current(p.id)
      if (turn) await leave(turn)
      const t = now()
      await db.tasks.put({ ...p, deletedAt: t, updatedAt: t })
    })

  /** Cambia la periodica e la volta in corso con lei (spec §7.8). Non null se la volta era scaduta e la data nuova, futura, la porta fuori dalla Giornata. */
  async function edit(p: Periodic, fields: Fields, choice: RepeatChoice = p.repeat): Promise<Moved> {
    const shown = currentDue(p, today()) ?? p.due
    const due = fields.due ?? shown
    const moves = due !== shown
    const changed = moves || !sameRepeat(choice, p.repeat)
    const next: Periodic = { ...p, ...fields, due: p.due, updatedAt: now(), ...(changed && { due, repeat: withDay(choice, due, { repeat: p.repeat, due: shown }) }) }
    const turn = await current(p.id)
    const leaves = turn !== undefined && moves && p.due <= today() && due > today()
    const undo = await tracked([p.id], async () => {
      await db.tasks.put(next)
      if (turn && leaves) await leave(turn)
      else if (turn && turn.due !== next.due) await db.tasks.put({ ...turn, due: next.due, updatedAt: now() })
      await settle(p.id)
    })
    return leaves ? { next: due, undo } : null
  }

  /**
   * Accende «Periodica» su una task (spec §7.9). Senza voci nei giorni è la riga stessa a diventare la periodica; altrimenti la task diventa
   * una volta e la periodica è una riga nuova. Una task già fatta conta come prima volta.
   */
  async function turnOn(task: Task, fields: Fields, choice: RepeatChoice): Promise<Moved> {
    const due = fields.due ?? task.due ?? today()
    const repeat = withDay(choice, due, null)
    const t = now()
    const latest = (await entriesOf(task.id))[0]
    const asPeriodic = { ...task, ...fields, due, repeat, location: 'later' as const, periodicId: null, lastDone: null, remindedDue: null, remindedAt: null, updatedAt: t }
    if (!latest) {
      await db.tasks.put(asPeriodic)
      await settle(task.id)
      return null
    }
    const p: Periodic = { ...asPeriodic, ...stamp() }
    if (task.location === 'day' && latest.done) {
      p.lastDone = latest.date
      if (due <= latest.date) p.due = nextDue(due, repeat, latest.date)
    }
    const turn: Task = { ...task, ...fields, due, periodicId: p.id, lastDone: null, location: task.location === 'later' || latest.done ? 'past' : task.location, updatedAt: t }
    const leaves = turn.location === 'day' && !latest.done && due > today()
    const undo = await tracked([task.id], async () => {
      await db.tasks.bulkPut([p, turn])
      if (leaves) await leave(turn)
      await settle(p.id)
      return [p.id]
    })
    return leaves ? { next: due, undo } : null
  }

  /**
   * Spegne «Periodica»: resta la riga della periodica, come task normale, con le voci della volta in corso; la riga di quella volta si toglie.
   * `remindedOn` dice, per una scadenza, a che ora è già arrivato il suo avviso (o null).
   */
  async function turnOff(p: Periodic, fields: Fields, remindedOn: (due: DateKey | null) => number | null): Promise<void> {
    const turn = await current(p.id)
    const task: Task = { ...p, due: currentDue(p, today()), ...fields, repeat: null, lastDone: null, location: turn ? 'day' : 'later', updatedAt: now() }
    const at = task.important ? remindedOn(task.due) : null
    await db.tasks.put({ ...task, remindedDue: at === null ? null : task.due, remindedAt: at })
    if (!turn) return
    await db.entries.where('taskId').equals(turn.id).modify({ taskId: p.id })
    await db.tasks.delete(turn.id)
  }

  return { get, of, current, bring, settle, settleAll, tick, untick, tracked, skip, postpone, remove, edit, turnOn, turnOff }
}
