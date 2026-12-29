/**
 * Rifà gli screenshot della documentazione: `node docs/immagini/scatta.mjs`, dalla radice del progetto.
 * Avvia il server di sviluppo, apre l'app vera in un Chrome (o Edge) senza finestra e con un profilo vuoto, a misura di Pixel 8a,
 * ci mette i dati inventati di dati.js, ferma il calendario al 14 ottobre 2026 e fotografa le schermate in questa cartella.
 * Con dei nomi rifà solo quelli: `node docs/immagini/scatta.mjs giornata menu`. Non serve nessuna libreria in più: comanda il browser
 * con il suo protocollo di debug. Se Chrome non si trova, il suo percorso si mette nella variabile CHROME.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const TODAY = '2026-10-14'
/** Lo schermo di un Pixel 8a: 1080 × 2400 punti veri. */
const SCREEN = { width: 412, height: 915, deviceScaleFactor: 1080 / 412, mobile: true }
const CHROMES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/* ---- Server e browser ---- */

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  // Nel browser la scelta del colore dell'icona non compare: per la foto delle Impostazioni si finge che Android risponda «menta».
  plugins: [{
    name: 'colore-icona',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/src/platform/appIcon.ts')) return
      const before = 'if (!Capacitor.isNativePlatform()) return null'
      if (!code.includes(before)) throw new Error('appIcon.ts è cambiato: la foto delle Impostazioni va sistemata.')
      return { code: code.replace(before, "if (!Capacitor.isNativePlatform()) return 'menta'"), map: null }
    },
  }],
  // Le librerie caricate tardi si preparano subito, o la pagina si ricaricherebbe a metà; nessun aggiornamento a caldo.
  optimizeDeps: { entries: ['index.html', 'src/**/*.{ts,vue}'], include: ['jspdf', 'jspdf-autotable'] },
  server: { port: 5199, hmr: false },
})
await server.listen()
const base = server.resolvedUrls.local[0]

const chrome = CHROMES.find(path => path && existsSync(path))
if (!chrome) throw new Error('Chrome non trovato: metti il suo percorso nella variabile CHROME.')
const profile = mkdtempSync(join(tmpdir(), 'memorystack-foto-'))
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-component-update', '--disable-background-networking', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--lang=it', 'about:blank'])
const endpoint = await new Promise((resolve, reject) => {
  let log = ''
  browser.stderr.on('data', data => {
    log += data
    const found = /ws:\/\/\S+/.exec(log)
    if (found) resolve(found[0])
  })
  browser.on('exit', () => reject(new Error(`Il browser si è chiuso subito.\n${log}`)))
})
const pageUrl = (await (await fetch(`http://${new URL(endpoint).host}/json`)).json()).find(t => t.type === 'page').webSocketDebuggerUrl
const socket = new WebSocket(pageUrl)
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))

let lastId = 0
const waiting = new Map()
socket.addEventListener('message', ({ data }) => {
  const { id, method, params, result, error } = JSON.parse(data)
  if (method === 'Runtime.exceptionThrown') console.warn('Errore nella pagina:', params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
  if (!waiting.has(id)) return
  const { resolve, reject } = waiting.get(id)
  waiting.delete(id)
  error ? reject(new Error(error.message)) : resolve(result)
})
/** Un comando del protocollo di debug. */
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    waiting.set(++lastId, { resolve, reject })
    socket.send(JSON.stringify({ id: lastId, method, params }))
  })
/** Esegue del codice nella pagina e ne aspetta la risposta. */
async function run(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}

/* ---- Gesti ---- */

/** Il centro di un elemento, cercato per testo visibile o per nome accessibile; gli elementi coperti (inert) non contano. */
async function find(text, selector = 'button,label,[role=switch]') {
  for (let tries = 0; tries < 40; tries++) {
    const point = await run(`(() => {
      const wanted = ${JSON.stringify(text)}
      const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => !e.closest('[inert]') && e.offsetParent)
      const words = e => { const c = e.cloneNode(true); c.querySelectorAll('.ms').forEach(i => i.remove()); return c.textContent.trim() }
      const e = all.find(e => e.ariaLabel === wanted || words(e) === wanted) ?? all.find(e => words(e).startsWith(wanted))
      if (!e) return null
      e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const r = e.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })()`)
    if (point) return point
    await pause(100)
  }
  throw new Error(`Non trovo «${text}» sullo schermo.`)
}
const touch = (type, point) => send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
/** Un tocco vero, poi il tempo delle animazioni. */
async function tap(text, selector) {
  const point = await find(text, selector)
  await touch('touchStart', point)
  await touch('touchEnd')
  await pause(700)
}
/** Tiene premuto; con `dy` trascina senza lasciare. */
async function hold(text, selector, dy = 0) {
  const { x, y } = await find(text, selector)
  await touch('touchStart', { x, y })
  await pause(600)
  for (let i = 1; dy && i <= 12; i++) {
    await touch('touchMove', { x, y: y + (dy * i) / 12 })
    await pause(30)
  }
  await pause(500)
}
const release = () => touch('touchEnd').then(() => pause(500))
/** Il pulsante del menù: il suo nome accessibile cambia con il pallino delle scadenze. */
const MENU = '.topbar .icon-btn'
/** Apre una voce del menù. */
async function go(label) {
  await tap('', MENU)
  await tap(label, '.nav-item')
}

/** Riapre l'app da capo. */
async function open() {
  await send('Page.navigate', { url: base })
  await pause(300)
  await find('', MENU)
  await run('document.fonts.ready.then(() => 0)')
  await pause(500)
}
async function shoot(name) {
  // Il cursore che lampeggia farebbe cambiare la foto ogni volta, e l'ultimo pulsante toccato resterebbe evidenziato.
  await run('document.activeElement?.blur()')
  if (!name.includes('trascina')) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: SCREEN.height - 1 })
  await pause(250)
  const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 88 })
  writeFileSync(join(HERE, `${name}.webp`), Buffer.from(data, 'base64'))
  console.log(`${name}.webp`, Math.round(performance.now() / 1000), 's')
  // Quello che la foto ha cambiato si annulla: le altre partono dagli stessi dati.
  if (await run(`!!document.querySelector('.snackbar.show button')`)) await tap('Annulla', '.snackbar button')
}

/* ---- Le foto ---- */

/** Ognuna parte dall'app appena aperta, sulla Giornata, e lascia sullo schermo ciò che va fotografato. */
const PHOTOS = {
  giornata: async () => {},
  'giornata-ieri': () => tap('Mar 13', '[role=tab]'),
  'giornata-fatta': () => tap('Segna come fatta: Innaffiare le piante', '.check'),
  'task-nuova': async () => {
    await tap('Nuova task')
    await send('Input.insertText', { text: 'Preparare lo zaino per la gita' })
    await tap('Casa', '.cat-chip')
    await tap('Domani', '.chip')
  },
  'task-modifica': () => tap('Studiare per la verifica', '.row-main'),
  'categoria-modifica': async () => {
    await tap('Nuova task')
    await hold('Casa', '.cat-chip')
    await release()
  },
  menu: () => tap('', MENU),
  'piu-avanti': () => go('Più avanti'),
  periodica: async () => {
    await go('Più avanti')
    await tap('Pagare la palestra', '.row-main')
  },
  note: () => go('Note'),
  'nota-modifica': async () => {
    await go('Note')
    await tap('Stazione meteo', '.row-main')
  },
  leggere: () => go('Leggere'),
  'leggere-pdf': async () => {
    await go('Leggere')
    await tap('Il pendolo', '.row-main')
    await pause(2000)
  },
  'leggere-schermo-intero': async () => {
    await go('Leggere')
    await tap('Il pendolo', '.row-main')
    await pause(2000)
    await tap('Schermo intero')
    // Il numero di pagina sparisce da solo dopo 2,5 secondi: un tocco lo riporta, quando la pagina è disegnata.
    await pause(3000)
    await tap('', '.full')
  },
  immagini: () => go('Immagini'),
  'immagine-aperta': async () => {
    await go('Immagini')
    await tap('Mappa sulle energie', '.row-main')
    await pause(3000)
    await tap('', '.full')
  },
  'immagine-modifica': async () => {
    await go('Immagini')
    await hold('Schema della lampada', '.row-main')
    // Annullato, non alzato: al rilascio di un tocco simulato arriva anche un clic, che sul telefono dopo una pressione lunga non c'è, e chiuderebbe il pannello.
    await touch('touchCancel')
  },
  audio: async () => {
    await go('Audio')
    await tap('Lezione 2', '.row-main')
    await pause(500)
    await run(`(() => { const r = document.querySelector('.range'); r.value = 512000; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')) })()`)
    await pause(500)
    await tap('Pausa')
  },
  'audio-elenco': async () => {
    await go('Audio')
    await tap('Lezione 2', '.row-main')
    await pause(500)
    await tap('Indietro')
  },
  video: async () => {
    await go('Video')
    await tap('Il pendolo', '.row-main')
    await pause(4000)
    await tap('Pausa')
  },
  archivio: () => go('Archivio'),
  'archivio-giornata': async () => {
    await go('Archivio')
    await tap('Venerdì 9', '.archive-row .row-main')
  },
  cestino: async () => {
    await go('Impostazioni')
    await tap('Apri il Cestino', '.set-row')
  },
  esporta: () => go('Esporta'),
  impostazioni: () => go('Impostazioni'),
  // Per ultima: lasciando la riga, l'ordine della Giornata cambia davvero.
  'giornata-trascina': () => hold('Disegnare il circuito', '.row-main', -150),
}
/** Quelle da rifare anche con il tema scuro, con «-scuro» in fondo al nome. */
const DARK = ['giornata', 'piu-avanti']

try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', SCREEN)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await send('Emulation.setScrollbarsHidden', { hidden: true })
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Rome' })
  await send('Emulation.setLocaleOverride', { locale: 'it-IT' })
  // L'orologio della pagina parte sempre dalle 16:40 del giorno scelto.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ const Real = Date, shift = new Real('${TODAY}T16:40:00+02:00').getTime() - Real.now()
      globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + shift) } static now() { return Real.now() + shift } } }`,
  })
  // Una pagina qualunque del server, senza l'app: i dati devono esserci prima che l'app si apra.
  await send('Page.navigate', { url: `${base}package.json` })
  await pause(1000)
  console.log('Dati inventati:', await run(`import('/docs/immagini/dati.js').then(m => m.fill('${TODAY}'))`))

  const only = process.argv.slice(2)
  const theme = value => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] })
  for (const [name, prepare] of Object.entries(PHOTOS)) {
    for (const [value, suffix] of [['light', ''], ['dark', '-scuro']]) {
      if (value === 'dark' && !DARK.includes(name)) continue
      if (only.length > 0 && !only.includes(name + suffix)) continue
      await theme(value)
      await open()
      await prepare()
      await shoot(name + suffix)
    }
  }
} finally {
  const closed = new Promise(resolve => browser.once('exit', resolve))
  void send('Browser.close').catch(() => {})
  await Promise.race([closed, pause(5000)])
  await server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
