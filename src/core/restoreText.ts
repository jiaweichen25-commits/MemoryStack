/**
 * Le frasi del ripristino da una cartella di backup (spec Backup §7.8): cosa manca all'app, cosa è diverso, com'è andata.
 * Le usano il pannello del ripristino e ui/folderBackup.ts.
 */
import { named } from './importText'
import { sizeLabel } from './video'

/** Cosa manca all'app. `files` sono i file da rimettere, `bytes` quanto pesano. */
export interface Missing {
  files: number
  bytes: number
  notes: number
  tasks: number
}

/** 'a, b e c'. */
export const joined = (parts: string[]): string => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`)

const notesAndTasks = ({ notes, tasks }: Pick<Missing, 'notes' | 'tasks'>): string[] => [
  ...(notes > 0 ? [`${notes} ${notes === 1 ? 'nota' : 'note'}`] : []),
  ...(tasks > 0 ? [`${tasks} task`] : []),
]

/** La frase in cima al pannello; `empty`: l'app è vuota. */
export function missingText(m: Missing, empty: boolean): string {
  const parts = [...(m.files > 0 ? [`${m.files} file (${sizeLabel(m.bytes, 'up')})`] : []), ...notesAndTasks(m)]
  if (parts.length === 0) return "All'app non manca niente."
  if (empty) return `Torna tutto com'era: ${joined(parts)}.`
  return `All'app ${m.files + m.notes + m.tasks === 1 ? 'manca' : 'mancano'} ${joined(parts)}. Quello che c'è già resta.`
}

export const differTitle = (n: number): string => (n === 1 ? '1 elemento è diverso da quello del backup' : `${n} elementi sono diversi da quelli del backup`)

const SHOWN = 3

/** I nomi delle cose diverse: i primi tre, e quante altre. */
export function namesText(names: string[]): string {
  const more = names.length - SHOWN
  const first = names.slice(0, SHOWN).map(n => `«${n}»`)
  return more <= 0 ? joined(first) : `${first.join(', ')} e ${more === 1 ? 'un altro' : `altri ${more}`}`
}

/** Il messaggio finale. `lost`: i file che nella cartella non ci sono o sono rovinati; `sealed`: compresi i riservati. */
export function restoredText(got: Omit<Missing, 'bytes'>, lost: string[], sealed: boolean): string {
  const { files, notes, tasks } = got
  const rest = notesAndTasks(got)
  const what =
    files > 0 ? `${files === 1 ? 'Ripristinato' : 'Ripristinati'} ${files} file` : rest.length > 0 ? `${notes + tasks === 1 || notes === 1 ? 'Ripristinata' : 'Ripristinate'} ${joined(rest)}` : 'Ripristino finito'
  const text = `${what}${sealed ? '' : ', senza i riservati'}.`
  if (lost.length === 0) return text
  return `${text} ${lost.length === 1 ? "1 non c'è o è rovinato" : `${lost.length} non ci sono o sono rovinati`}: ${named(lost, { another: 'un altro', others: 'altri' })}.`
}
