/**
 * I dati inventati degli screenshot: task, note e file di esempio, niente di vero. Li crea nel database del browser con le funzioni
 * dell'app (src/db/repo.ts), un giorno dopo l'altro, così riporto, periodiche e Archivio nascono come sul telefono.
 * Immagini, PDF, audio e video sono disegnati qui sotto: nessun file di altri.
 * Lo carica scatta.mjs, attraverso il server di sviluppo; niente in src/ lo importa, quindi non entra mai nell'app compilata.
 */
import { createRepo } from '/src/db/repo.ts'
import { SessionDb } from '/src/db/schema.ts'
import { copyToPrivate, documentSource } from '/src/platform/documentFiles.ts'
import { openImage } from '/src/platform/images.ts'
import { openPdf } from '/src/platform/pdf.ts'

/* ---- File di esempio ---- */

/** Un disegno su una tela, come File. */
async function drawing(width, height, draw, type = 'image/png') {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  draw(canvas.getContext('2d'), width, height)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.9))
  return new File([blob], 'disegno', { type })
}

/** Colline al tramonto. */
function hills(c, w, h) {
  const sky = c.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, '#35477d')
  sky.addColorStop(0.45, '#f67280')
  sky.addColorStop(0.7, '#ffcf8f')
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#fff3d6'
  c.beginPath()
  c.arc(w * 0.64, h * 0.5, w * 0.09, 0, 7)
  c.fill()
  ;['#8d5a86', '#5c4677', '#2f2b52'].forEach((color, i) => {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, h)
    for (let x = 0; x <= w; x += 8) c.lineTo(x, h * (0.6 + i * 0.12) + Math.sin(x / (w * 0.13) + i * 2.1) * h * 0.045)
    c.lineTo(w, h)
    c.fill()
  })
}

/** Un grafico a barre con le temperature di una settimana. */
function chart(c, w, h) {
  c.fillStyle = '#fff'
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#1d1b20'
  c.font = `500 ${w * 0.05}px Roboto, sans-serif`
  c.fillText('Temperatura alle 8 (°C)', w * 0.09, h * 0.12)
  c.font = `400 ${w * 0.038}px Roboto, sans-serif`
  c.textAlign = 'center'
  ;[12, 14, 11, 9, 13, 16, 15].forEach((t, i) => {
    const x = w * (0.15 + i * 0.117)
    const top = h * (0.86 - t * 0.04)
    c.fillStyle = t > 13 ? '#e07a3f' : '#4a80c9'
    c.fillRect(x - w * 0.036, top, w * 0.072, h * 0.86 - top)
    c.fillStyle = '#49454f'
    c.fillText(String(t), x, top - h * 0.02)
    c.fillText('LMMGVSD'[i], x, h * 0.92)
  })
}

/** Lo schema di un circuito: pila, interruttore e lampadina. */
function circuit(c, w, h) {
  c.fillStyle = '#f4f8f2'
  c.fillRect(0, 0, w, h)
  c.strokeStyle = '#1b4332'
  c.lineWidth = w * 0.011
  c.strokeRect(w * 0.18, h * 0.28, w * 0.64, h * 0.44)
  c.fillStyle = '#f4f8f2'
  c.fillRect(w * 0.42, h * 0.24, w * 0.16, h * 0.08)
  c.fillRect(w * 0.14, h * 0.45, w * 0.08, h * 0.05)
  const line = (...p) => {
    c.beginPath()
    c.moveTo(p[0] * w, p[1] * h)
    c.lineTo(p[2] * w, p[3] * h)
    c.stroke()
  }
  line(0.42, 0.28, 0.565, 0.225)
  line(0.1, 0.45, 0.26, 0.45)
  line(0.14, 0.5, 0.22, 0.5)
  c.fillStyle = '#ffd766'
  c.beginPath()
  c.arc(w * 0.82, h * 0.5, w * 0.075, 0, 7)
  c.fill()
  c.stroke()
  c.fillStyle = '#1b4332'
  c.font = `500 ${w * 0.042}px Roboto, sans-serif`
  c.textAlign = 'center'
  c.fillText('interruttore', w * 0.5, h * 0.18)
  c.fillText('pila', w * 0.18, h * 0.59)
  c.fillText('lampadina', w * 0.8, h * 0.8)
}

/** Una mappa concettuale. */
function mindMap(c, w, h) {
  c.fillStyle = '#fffaf0'
  c.fillRect(0, 0, w, h)
  const nodes = [['Energia', 0.5, 0.48, '#6750a4'], ['Sole', 0.22, 0.2, '#c75d00'], ['Vento', 0.78, 0.2, '#1a73e8'], ['Acqua', 0.2, 0.78, '#00796b'], ['Terra', 0.8, 0.78, '#2e7d32']]
  c.strokeStyle = '#b8b0a2'
  c.lineWidth = w * 0.008
  for (const [, x, y] of nodes.slice(1)) {
    c.beginPath()
    c.moveTo(w * 0.5, h * 0.48)
    c.lineTo(w * x, h * y)
    c.stroke()
  }
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = `500 ${w * 0.05}px Roboto, sans-serif`
  for (const [text, x, y, color] of nodes) {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(w * x - w * 0.14, h * y - w * 0.06, w * 0.28, w * 0.12, w * 0.06)
    c.fill()
    c.fillStyle = '#fff'
    c.fillText(text, w * x, h * y)
  }
}

/** Una dispensa di `pages` pagine, con testo e un disegno del pendolo. */
async function pdf(title, sections, pages) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF()
  for (let p = 0; p < pages; p++) {
    if (p > 0) doc.addPage()
    const [heading, text] = sections[p % sections.length]
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(120).text(title, 20, 18).text(String(p + 1), 190, 18, { align: 'right' })
    doc.setFont('helvetica', 'bold').setFontSize(22).setTextColor(40).text(`${p + 1}. ${heading}`, 20, 36)
    doc.setFont('helvetica', 'normal').setFontSize(13)
    const lines = doc.splitTextToSize(text, 170)
    doc.text(lines, 20, 50, { lineHeightFactor: 1.5 })
    const y = 62 + lines.length * 7
    doc.setDrawColor(60).setLineWidth(0.8).line(75, y, 135, y)
    doc.setLineWidth(0.4).line(105, y, 105, y + 70).line(105, y, 140, y + 60)
    doc.setFillColor(103, 80, 164).circle(140, y + 60, 6, 'F')
    doc.setFontSize(11).text('filo di lunghezza L', 130, y + 28).text('Figura: il pendolo semplice', 105, y + 86, { align: 'center' })
  }
  return new File([doc.output('blob')], 'dispensa.pdf', { type: 'application/pdf' })
}

/** Un audio di prova: un suono basso e regolare, lungo `seconds`. WAV a 8 bit, 4000 campioni al secondo. */
function tone(seconds) {
  const rate = 4000
  const n = seconds * rate
  const bytes = new Uint8Array(44 + n)
  const view = new DataView(bytes.buffer)
  const word = (at, s) => [...s].forEach((ch, i) => (bytes[at + i] = ch.charCodeAt(0)))
  word(0, 'RIFF')
  view.setUint32(4, 36 + n, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  word(36, 'data')
  view.setUint32(40, n, true)
  for (let i = 0; i < n; i++) bytes[44 + i] = 128 + 20 * Math.sin((i * 2 * Math.PI * 220) / rate)
  return new File([bytes], 'audio.wav', { type: 'audio/wav' })
}

/** Un pendolo che oscilla, registrato dalla tela per `seconds` secondi veri. */
async function film(seconds) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
  const c = canvas.getContext('2d')
  const start = performance.now()
  const draw = () => {
    const angle = 0.6 * Math.cos((performance.now() - start) / 450)
    c.fillStyle = '#dfe9f3'
    c.fillRect(0, 0, 1280, 720)
    c.fillStyle = '#b08968'
    c.fillRect(0, 600, 1280, 120)
    c.fillRect(440, 70, 400, 24)
    c.strokeStyle = '#333'
    c.lineWidth = 5
    const x = 640 + 420 * Math.sin(angle)
    const y = 94 + 420 * Math.cos(angle)
    c.beginPath()
    c.moveTo(640, 94)
    c.lineTo(x, y)
    c.stroke()
    c.fillStyle = '#6750a4'
    c.beginPath()
    c.arc(x, y, 44, 0, 7)
    c.fill()
  }
  draw()
  const timer = setInterval(draw, 33)
  const type = 'video/mp4;codecs=avc1.42E01F'
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: MediaRecorder.isTypeSupported(type) ? type : 'video/webm' })
  const parts = []
  recorder.ondataavailable = e => parts.push(e.data)
  const stopped = new Promise(resolve => (recorder.onstop = resolve))
  recorder.start()
  await new Promise(resolve => setTimeout(resolve, seconds * 1000))
  recorder.stop()
  await stopped
  clearInterval(timer)
  return new File(parts, 'video', { type: recorder.mimeType })
}

/* ---- I dati ---- */

/** Riempie il database. `today` è il giorno degli screenshot ('YYYY-MM-DD'), un mercoledì. */
export async function fill(today) {
  let clock = new Date()
  const repo = createRepo(new SessionDb(), () => clock)
  /** Porta l'orologio a `back` giorni prima di oggi. */
  const at = (back, time) => {
    const [y, m, d] = today.split('-').map(Number)
    const [h, min] = time.split(':').map(Number)
    clock = new Date(y, m - 1, d - back, h, min)
  }
  /** Il giorno a `n` giorni da oggi. */
  const day = n => {
    const [y, m, d] = today.split('-').map(Number)
    const k = new Date(y, m - 1, d + n)
    return `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`
  }

  at(12, '08:00')
  await repo.ensureDefaults()
  const [study, projects, fun] = await repo.categories('task')
  await repo.updateCategory(projects.id, { shape: 'hexagon' })
  await repo.updateCategory(fun.id, { shape: 'moon' })
  const home = await repo.addCategory({ kind: 'task', name: 'Casa', colorIndex: 10, shape: 'diamond' })

  const task = (title, category, where, { due = null, important = false } = {}) =>
    repo.addTask({ title, categoryId: category?.id ?? null, due: due === null ? null : day(due), important }, where === 'later' ? 'later' : { day: day(where) })
  /** Spunta una task nel giorno `n`. */
  const tick = async (title, n) => {
    const entry = (await repo.dayEntries(day(n))).find(e => e.task.title === title)
    await repo.setDone(entry.id, true)
  }
  const every = (title, category, due, repeat, important = false) =>
    repo.addPeriodic({ title, categoryId: category.id, due: day(due), important, repeat: { from: 'due', ...repeat } })

  // I giorni dell'Archivio: [giorni fa, [titolo, categoria, fatta]…]. Quelle non fatte passano da sole al giorno dopo.
  const past = [
    [6, [['Esercizi sulle equazioni', study], ['Riordinare la libreria', home], ['Finire il puzzle', fun]]],
    [5, [['Riassunto di geografia', study], ['Levigare la mensola', projects]]],
    [4, [['Fare la spesa', home], ['Partita a scacchi', fun]]],
    [3, [['Ripassare i verbi irregolari', study]]],
  ]
  for (const [back, list] of past) {
    at(back, '09:00')
    await repo.runRollover()
    for (const [title, category] of list) await task(title, category, -back)
    clock = new Date(clock.getTime() + 8 * 3600_000)
    for (const e of await repo.dayEntries(day(-back))) if (e.task.title !== 'Finire il puzzle' || back < 5) await repo.setDone(e.id, true)
  }

  at(2, '08:10')
  await repo.runRollover()
  await task('Relazione di fisica sul pendolo', study, -2, { due: 2 })
  await task('Restituire il libro in biblioteca', home, -2, { due: -1 })
  await task('Schema di storia: il Congresso di Vienna', study, -2)
  await task('Dipingere la mensola', projects, -2)
  at(2, '18:30')
  await tick('Schema di storia: il Congresso di Vienna', -2)
  at(2, '19:00')
  await tick('Dipingere la mensola', -2)

  at(1, '08:05')
  await repo.runRollover()
  await task('Tema di italiano', study, -1)
  await task('Provare la ricetta dei biscotti', fun, -1)
  await task('Comprare le pile per la bilancia', home, -1)
  at(1, '19:00')
  await tick('Tema di italiano', -1)
  at(1, '19:05')
  await tick('Provare la ricetta dei biscotti', -1)

  // Più avanti, con le periodiche.
  at(1, '19:10')
  await task('Tesina sulle energie rinnovabili', study, 'later', { due: 29 })
  await every('Ripasso di inglese', study, 3, { every: 1, unit: 'week' })
  await task('Stazione meteo fatta in casa', projects, 'later')
  await task('Rinnovare la tessera della biblioteca', home, 'later', { due: 14, important: true })
  await every('Pagare la palestra', home, 18, { every: 1, unit: 'month' })
  await every('Innaffiare le piante', home, 0, { every: 3, unit: 'day', from: 'done' })
  await task('Imparare a suonare l’ukulele', fun, 'later')

  at(0, '08:00')
  await repo.runRollover()
  await task('Studiare per la verifica di matematica', study, 0, { due: 1, important: true })
  await task('Disegnare il circuito della lampada', projects, 0)
  await task('Leggere il capitolo 5 di scienze', study, 0)
  await task('Appendere la mensola', projects, 0)
  at(0, '15:20')
  await tick('Leggere il capitolo 5 di scienze', 0)
  at(0, '16:05')
  await tick('Appendere la mensola', 0)

  // Note.
  const category = (kind, name, colorIndex, shape) => repo.addCategory({ kind, name, colorIndex, shape })
  const [school, ideas, recipes] = [await category('note', 'Scuola', 2, 'star'), await category('note', 'Idee', 9, 'bolt'), await category('note', 'Ricette', 5, 'heart')]
  const note = (title, text, c, reserved = false) => repo.addNote({ title, text, categoryId: c?.id ?? null, reserved })
  at(9, '18:00')
  await note('Biscotti al limone', '250 g di farina, 100 g di burro, 1 uovo, la scorza di un limone. In forno a 180° per 12 minuti.', recipes)
  at(6, '17:30')
  await note('', 'Il pendolo più lungo oscilla più piano: provare con tre fili diversi e misurare 10 oscillazioni.', school)
  at(4, '21:15')
  await note('Diario di ottobre', 'Una pagina di diario inventata.', ideas, true)
  at(1, '16:40')
  await note('Stazione meteo', 'Sensore di temperatura fuori dalla finestra, una lettura ogni ora, grafico della settimana.', ideas)
  at(0, '10:20')
  await note('Domande per la lezione di scienze', 'Perché le foglie cambiano colore? Dove va la clorofilla in autunno?', school)

  // File. `kind` dice di che sezione sono.
  const store = async (kind, file, ext, name, c, fields, reserved = false) => {
    const id = crypto.randomUUID()
    const fileName = `${id}.${ext}`
    await copyToPrivate(file, fileName, () => {})
    return repo.addDocument({ id, kind, name, fileName, size: file.size, categoryId: c?.id ?? null, reserved, ...(await fields(fileName)) })
  }

  const handouts = await category('pdf', 'Dispense', 1, 'hexagon')
  const manuals = await category('pdf', 'Istruzioni', 3, 'diamond')
  const physics = [
    ['Il pendolo semplice', 'Un pendolo semplice è una massa appesa a un filo leggero che non si allunga. Se la si sposta di poco e la si lascia andare, oscilla avanti e indietro attorno alla posizione di riposo.'],
    ['Il periodo', 'Il periodo è il tempo di un’oscillazione completa. Per angoli piccoli dipende solo dalla lunghezza del filo e dalla gravità: la massa non conta.'],
    ['La misura', 'Per misurare bene il periodo conviene cronometrare dieci oscillazioni e dividere per dieci: l’errore del cronometro si divide per dieci anche lui.'],
  ]
  const pages = async fileName => {
    const opened = await openPdf(await documentSource(fileName))
    const { pageCount } = opened
    opened.close()
    return { pageCount }
  }
  at(8, '15:00')
  await store('pdf', await pdf('Montaggio della mensola', [['Gli attrezzi', 'Servono un metro, una matita, una livella, quattro viti e un cacciavite.']], 4), 'pdf', 'Montaggio della mensola', manuals, pages)
  at(3, '15:00')
  await store('pdf', await pdf('Ripasso di scienze', [['Le foglie', 'In autunno la clorofilla si consuma e si vedono gli altri colori della foglia.']], 9), 'pdf', 'Ripasso di scienze', handouts, pages)
  at(2, '15:00')
  await store('pdf', await pdf('Il pendolo: dispensa di fisica', physics, 12), 'pdf', 'Il pendolo, dispensa di fisica', handouts, pages)

  const shots = await category('image', 'Scuola', 7, 'star')
  const photos = await category('image', 'Foto', 5, 'heart')
  const image = async (name, c, file, reserved) => {
    const { format, thumb } = await openImage(file)
    return store('image', file, format, name, c, async () => ({ thumb }), reserved)
  }
  at(7, '12:00')
  await image('Colline al tramonto', photos, await drawing(1200, 900, hills, 'image/jpeg'))
  at(5, '12:00')
  await image('Pagina del diario', null, await drawing(900, 1200, mindMap), true)
  at(3, '12:00')
  await image('Mappa sulle energie', shots, await drawing(1080, 1080, mindMap))
  at(1, '12:00')
  await image('Schema della lampada', shots, await drawing(1080, 1080, circuit))
  at(0, '12:00')
  await image('Temperature della settimana', shots, await drawing(1200, 900, chart))

  const lessons = await category('audio', 'Lezioni', 11, 'semicircle')
  const audio = (name, c, seconds, reserved) => store('audio', tone(seconds), 'wav', name, c, async () => ({ durationMs: seconds * 1000 }), reserved)
  at(6, '14:00')
  await audio('Lezione 1, il suono', lessons, 1124)
  at(4, '14:00')
  await audio('Appunto a voce', null, 47, true)
  at(3, '14:00')
  await audio('Lezione 2, le onde', lessons, 1378)
  at(1, '14:00')
  await audio('Lezione 3, l’eco', lessons, 956)

  const takes = await category('video', 'Esperimenti', 4, 'bolt')
  at(2, '14:30')
  const { checkVideo } = await import('/src/platform/videos.ts')
  // Si registra in tempo reale, da solo: con altro lavoro in corso ogni tanto il file esce rovinato. Se capita, si rifà.
  let movie, info
  for (let tries = 1; !info; tries++) {
    movie = await film(6)
    info = await checkVideo(URL.createObjectURL(movie), { seekHalf: false, waitMs: 10_000 }).catch(err => {
      if (tries === 3) throw err
    })
  }
  await store('video', movie, movie.type.includes('mp4') ? 'mp4' : 'webm', 'Il pendolo che oscilla', takes, async () => info)

  // Il Cestino: roba creata apposta ed eliminata subito.
  at(5, '18:00')
  await repo.deleteNote((await note('Lista per il campeggio', 'Torcia, borraccia, giacca a vento.', ideas)).id)
  at(4, '18:00')
  await repo.deleteTask((await task('Ordinare i colori', fun, 'later')).id, null)
  at(2, '18:00')
  await repo.deleteDocument((await image('Colline, prova', photos, await drawing(600, 450, hills, 'image/jpeg'))).id)

  at(3, '20:00')
  await repo.markBackup()
  return { video: movie.type, durationMs: info.durationMs }
}
