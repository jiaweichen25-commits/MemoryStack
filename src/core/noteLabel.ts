/**
 * Come si chiama una nota dove non se ne può mostrare il testo intero: nel Cestino e nell'elenco di ciò che è diverso da un backup.
 * Lo usano db/repo.ts e core/restore.ts.
 */
import type { Note } from './model'

const NOTE_LABEL_MAX = 40
const RESERVED_LABEL = 'Nota riservata'

/** Il titolo; senza titolo le prime parole, ma mai quelle di una nota riservata. */
export function noteLabel({ title, text, reserved }: Pick<Note, 'title' | 'text' | 'reserved'>): string {
  if (title || reserved) return title || RESERVED_LABEL
  return text.length > NOTE_LABEL_MAX ? `${text.slice(0, NOTE_LABEL_MAX).trimEnd()}…` : text
}
