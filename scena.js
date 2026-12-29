/**
 * La seconda sezione: scorrendo passano lunedì, martedì e mercoledì. Le task si spuntano, viene notte, e quelle non finite
 * vanno nel giorno dopo con la loro etichetta. Le regole di etichette e scadenze sono quelle dell'app (docs/guida.md, DESIGN.md).
 * Parte solo se le animazioni non sono ridotte e lo schermo è abbastanza alto: altrimenti restano i tre giorni fermi.
 */

/** Le task inventate degli screenshot. I giorni si contano da lunedì 12 = 0; `nata` è il giorno in cui è stata scritta. */
const TASK = {
  relazione: { categoria: 'studio', nata: 0, scade: 4 },
  libro: { categoria: 'casa', nata: 0, scade: 1 },
  storia: { categoria: 'studio', nata: 0 },
  mensola: { categoria: 'progetti', nata: 0 },
  pile: { categoria: 'casa', nata: 1 },
  tema: { categoria: 'studio', nata: 1 },
  biscotti: { categoria: 'distrazioni', nata: 1 },
  piante: { categoria: 'casa', nata: 2, scade: 2, ripete: 'Ogni 3 giorni' },
  matematica: { categoria: 'studio', nata: 2, scade: 3, importante: true },
  circuito: { categoria: 'progetti', nata: 2 },
}
const CATEGORIE = { studio: ['Studio', 'stella'], progetti: ['Progetti', 'esagono'], distrazioni: ['Distrazioni', 'mezzaluna'], casa: ['Casa', 'rombo'] }
const GIORNI = ['lun 12', 'mar 13', 'mer 14', 'gio 15', 'ven 16']

/** La riga di supporto di una task, nella colonna `giorno`, vista quando oggi è `oggi`. */
function supporto(nome, giorno, oggi, fatta) {
  const { categoria, nata, scade, ripete, importante } = TASK[nome]
  const [scritta, forma] = CATEGORIE[categoria]
  const pezzo = (testo, segno = '', classe = '') => `<span${classe && ` class="${classe}"`}>${segno && `<svg aria-hidden="true"><use href="#${segno}"/></svg>`}${testo}</span>`
  const pezzi = []
  if (importante) pezzi.push(pezzo('Importante', 'importante'))
  if (ripete) pezzi.push(pezzo(ripete, 'ripete'))
  pezzi.push(`<span><svg class="segno ${categoria}" aria-hidden="true"><use href="#${forma}"/></svg>${scritta}</span>`)
  if (scade !== undefined && !fatta) {
    const mancano = scade - oggi
    if (mancano < 0) pezzi.push(pezzo(mancano === -1 ? 'Scaduta ieri' : `Scaduta ${GIORNI[scade]}`, 'passata', 'scaduta'))
    else if (mancano === 0) pezzi.push(pezzo('Scade oggi', 'orologio', 'vicina'))
    else pezzi.push(pezzo(mancano === 1 ? 'Entro domani' : `Entro ${GIORNI[scade]}`, mancano > 2 ? 'data' : 'orologio', mancano > 2 ? '' : 'vicina'))
  }
  if (!fatta && giorno < oggi) pezzi.push(pezzo('Riportata', '', 'riporto'))
  else if (!fatta && nata < giorno) pezzi.push(pezzo(giorno - nata === 1 ? 'Da ieri' : `Da ${giorno - nata} giorni`, '', 'riporto'))
  return pezzi.join('')
}

if (typeof document !== 'undefined') {
  const radice = document.documentElement
  const sezione = document.querySelector('.giornate')
  const scena = sezione.querySelector('.scena')
  const cielo = sezione.querySelector('.cielo')
  const tab = sezione.querySelector('.tab')
  const giorni = sezione.querySelector('.giorni')
  const righe = [...giorni.children].flatMap((articolo, giorno) =>
    [...articolo.querySelectorAll('li')].map(el => ({ el, giorno, nome: el.dataset.task, finira: el.classList.contains('fatta'), note: el.querySelector('small') })))
  const fermo = righe.map(r => r.note.innerHTML)

  // I tempi della scena, dall'inizio (0) alla fine (10) dello scorrimento
  const NOTTI = [2.3, 6.3] // quando finisce lunedì e quando finisce martedì
  const VIAGGIO = 1.6
  const SPUNTE = { storia: 0.7, mensola: 1.2, tema: 4.7, biscotti: 5.2 }

  const tra = (a, b, t) => Math.min(1, Math.max(0, (t - a) / (b - a)))
  const morbido = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

  function disegna() {
    const r = sezione.getBoundingClientRect()
    const t = 10 * tra(0, r.height - innerHeight, -r.top)
    const oggi = NOTTI.filter(n => t >= n).length
    const passaggio = NOTTI.map(n => morbido(tra(n, n + VIAGGIO, t)))
    const x = passaggio[0] + passaggio[1]
    const largo = giorni.firstElementChild.offsetWidth

    const inViaggio = NOTTI.findIndex(n => t >= n && t < n + VIAGGIO)
    scena.classList.toggle('notte', NOTTI.some(n => t >= n - 0.1 && t < n + VIAGGIO - 0.15))
    // Il sole tramonta prima della notte e sorge alla fine; la luna fa il suo arco mentre le righe passano
    const buio = Math.max(...NOTTI.map(n => Math.min(tra(n - 0.6, n, t), 1 - tra(n + VIAGGIO - 0.2, n + VIAGGIO + 0.4, t))))
    cielo.style.setProperty('--su', (1 - buio).toFixed(4))
    cielo.style.setProperty('--alta', (inViaggio < 0 ? 0 : Math.sin(Math.PI * passaggio[inViaggio])).toFixed(4))
    for (const el of [cielo, tab, giorni]) el.style.setProperty('--x', x.toFixed(4))
    ;[...tab.querySelectorAll('span')].forEach((s, i) => s.classList.toggle('oggi', i === Math.round(x)))

    for (const riga of righe) {
      const { el, giorno, nome, finira } = riga
      const arrivata = TASK[nome].nata < giorno
      const fatta = finira && t >= SPUNTE[nome]
      el.classList.toggle('fatta', fatta)
      // Quelle riportate ci sono da quando comincia la notte; quelle nuove si scrivono la mattina
      el.classList.toggle('futura', giorno > 0 && t < NOTTI[giorno - 1] + (arrivata ? 0 : VIAGGIO))
      el.classList.toggle('riportata', arrivata)
      if (arrivata) {
        const p = passaggio[giorno - 1]
        el.classList.toggle('in-viaggio', p > 0.002 && p < 0.998)
        el.style.setProperty('--dx', ((p - 1) * largo).toFixed(1))
        el.style.setProperty('--dy', '0')
      }
      const stato = `${Math.max(oggi, giorno)}${fatta}`
      if (riga.stato !== stato) {
        riga.stato = stato
        riga.note.innerHTML = supporto(nome, giorno, Math.max(oggi, giorno), fatta)
      }
    }
  }

  let attesa = 0
  const chiedi = () => (attesa ||= requestAnimationFrame(() => { attesa = 0; disegna() }))

  const puo = matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 600px)')
  function scegli() {
    radice.classList.toggle('in-moto', puo.matches)
    if (puo.matches) {
      addEventListener('scroll', chiedi, { passive: true })
      addEventListener('resize', chiedi)
      disegna()
    } else {
      removeEventListener('scroll', chiedi)
      removeEventListener('resize', chiedi)
      scena.classList.remove('notte')
      righe.forEach((riga, i) => {
        riga.el.classList.remove('futura', 'riportata', 'in-viaggio')
        riga.el.classList.toggle('fatta', riga.finira)
        riga.note.innerHTML = fermo[i]
        riga.stato = undefined
      })
    }
  }
  puo.addEventListener('change', scegli)
  scegli()
}
