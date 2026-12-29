/**
 * Il movimento delle sezioni 3-6. Ogni elemento con `data-moto` riceve `--p`, da 0 (appena entrato) a 1 (al suo posto): il resto
 * lo fa stile.css. Il calendario della terza sezione ha invece una scena sua: un salto alla volta, da una data alla successiva.
 * Come scena.js, parte solo se le animazioni non sono ridotte e lo schermo è abbastanza alto; altrimenti si vede tutto già al suo posto.
 */
{
  const sezione = document.querySelector('.ritorni')
  const calendario = sezione.querySelector('.calendario')
  const avviso = sezione.querySelector('.avviso')
  const scritta = avviso.querySelector('span')
  const segni = [...calendario.querySelectorAll('[data-segno]')]
  const mobili = [...document.querySelectorAll('[data-moto]')]
  const pendolo = document.querySelector('.pendolo')
  const nota = document.querySelector('.nota')
  const ultima = scritta.textContent

  const limita = t => Math.min(1, Math.max(0, t))
  const morbido = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

  // In ogni passo il segno salta (fino a SALTO), si posa e poi viene spuntato (da SPUNTA)
  const SALTO = 0.5
  const SPUNTA = 0.68

  function disegnaCalendario() {
    const r = sezione.getBoundingClientRect()
    // Il primo segno è già al suo posto, e l'ultimo resta un po' a vista
    const t = SALTO + (segni.length - SALTO) * limita(-r.top / (r.height - innerHeight) * 1.04)
    const ora = Math.min(segni.length - 1, Math.floor(t))
    const passo = Math.min(t, segni.length) - ora
    segni.forEach((el, i) => {
      const viva = i === ora
      const saltata = el.classList.contains('saltata')
      el.classList.toggle('viva', viva)
      el.classList.toggle('passata', i < ora)
      el.classList.toggle('arrivata', viva && passo >= SALTO * 0.9)
      el.classList.toggle('spuntata', viva && !saltata && passo >= SPUNTA)
      if (!viva) return
      const p = morbido(limita(passo / SALTO))
      // La palestra non viene dalle piante: scende da sopra
      const prima = segni[i - 1]
      const palestra = el.classList.contains('palestra')
      const dx = prima && !palestra ? prima.offsetLeft - el.offsetLeft : 0
      const dy = prima && !palestra ? prima.offsetTop - el.offsetTop : -innerHeight
      const arco = palestra || !prima ? 0 : Math.sin(Math.PI * p) * el.offsetHeight * 0.6
      el.style.setProperty('--dx', prima ? ((1 - p) * dx).toFixed(1) : 0)
      el.style.setProperty('--dy', prima ? ((1 - p) * dy - arco).toFixed(1) : 0)
    })
    const testo = segni[ora].dataset.torna
    avviso.classList.toggle('via', !testo || passo < SPUNTA)
    if (testo && passo >= SPUNTA) scritta.textContent = testo
  }

  function disegna() {
    disegnaCalendario()
    // Prima si leggono tutte le posizioni, poi si scrive: `--p` cambia solo la grandezza disegnata, non lo spazio occupato
    const posti = mobili.map(el => (el.tagName === 'svg' ? el.parentElement : el).getBoundingClientRect())
    mobili.forEach((el, i) => {
      const { top, height } = posti[i]
      const p = limita((innerHeight * 0.95 - top) / (innerHeight * 0.45 + Math.min(height, innerHeight) * 0.4))
      el.style.setProperty('--p', p.toFixed(4))
    })
    nota.classList.toggle('spenta', +nota.style.getPropertyValue('--p') < 0.37)
    pendolo.style.setProperty('--angolo', (30 * Math.cos(posti[3].top / 90)).toFixed(2))
  }

  let attesa = 0
  const chiedi = () => (attesa ||= requestAnimationFrame(() => { attesa = 0; disegna() }))

  const puo = matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 600px)')
  function scegli() {
    if (puo.matches) {
      addEventListener('scroll', chiedi, { passive: true })
      addEventListener('resize', chiedi)
      disegna()
      return
    }
    removeEventListener('scroll', chiedi)
    removeEventListener('resize', chiedi)
    for (const el of segni) el.classList.remove('viva', 'passata', 'arrivata', 'spuntata')
    for (const el of mobili) el.style.removeProperty('--p')
    pendolo.style.removeProperty('--angolo')
    nota.classList.remove('spenta')
    avviso.classList.remove('via')
    scritta.textContent = ultima
  }
  puo.addEventListener('change', scegli)
  scegli()
}
