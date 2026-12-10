// MRInsight · intro di apertura: una pila FLAIR assiale scorre (dai ventricoli al centro semiovale)
// e intanto «StructuRad» compare come una lesione iperintensa: piccoli focolai tenui che crescono
// fetta dopo fetta, a margini sfumati, finché sull'ultima fetta la parola è completa. ≈ 1,8 s.
// Immagini: Radiopaedia, caso rID 153576 (CC BY-NC-SA 3.0), vedi assets/img/intro/README.md.
// La pagina ha una CSP senza stili inline: gli stili si impostano solo da qui con style.setProperty.
(function () {
  'use strict';
  const radice = document.documentElement;
  const el = document.getElementById('introMri');
  if (!el) return;
  if (!radice.classList.contains('con-intro')) { el.remove(); return; }
  try { sessionStorage.setItem('mrinsight.intro', '1'); } catch (e) { /* niente */ }

  const PILA = Array.from({ length: 11 }, (_, i) => `assets/img/intro/flair-${String(i + 1).padStart(2, '0')}.webp`);
  const TESTO = 'StructuRad';
  const DURATA = 1150;   // scorrimento della pila
  const PAUSA = 250;     // ferma sull'ultima fetta
  const USCITA = 350;    // dissolvenza sull'app
  const ridotto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const morbido = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const rallenta = (x) => 1 - Math.pow(1 - x, 2.2);

  const fetta = el.querySelector('.intro-fetta');
  const img = el.querySelector('.intro-fetta img');

  // filtro «lesione»: margini irregolari e sfumati, proporzionati alla grandezza della scritta
  const NS = 'http://www.w3.org/2000/svg';
  const corpo = Math.min(window.innerHeight * 0.92, window.innerWidth * 0.96) * 0.076;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('intro-defs');
  const filtro = document.createElementNS(NS, 'filter');
  Object.entries({ id: 'introLesione', x: '-15%', y: '-40%', width: '130%', height: '180%' }).forEach(([k, v]) => filtro.setAttribute(k, v));
  const turb = document.createElementNS(NS, 'feTurbulence');
  Object.entries({ type: 'fractalNoise', baseFrequency: '.035', numOctaves: '2', seed: String(Math.floor(rnd(0, 99))) }).forEach(([k, v]) => turb.setAttribute(k, v));
  const sposta = document.createElementNS(NS, 'feDisplacementMap');
  Object.entries({ in: 'SourceGraphic', scale: (corpo * 0.12).toFixed(1), xChannelSelector: 'R', yChannelSelector: 'G' }).forEach(([k, v]) => sposta.setAttribute(k, v));
  const sfuma = document.createElementNS(NS, 'feGaussianBlur');
  sfuma.setAttribute('stdDeviation', (corpo * 0.05).toFixed(2));
  filtro.append(turb, sposta, sfuma);
  svg.append(filtro);
  el.prepend(svg);

  // la parola: ogni lettera è un focolaio con un nucleo vicino al suo centro
  const parola = document.createElement('div');
  parola.className = 'intro-parola';
  const ordine = [...TESTO].map((_, i) => ({ i, k: (i % 2) * 0.5 + rnd(0, 0.7) })).sort((x, y) => x.k - y.k);
  const lettere = [];
  ordine.forEach((o, r) => { lettere[o.i] = { da: 0.3 + r * 0.035 + rnd(0, 0.05), o: rnd(0.85, 1) }; });
  const span = [...TESTO].map((c, i) => {
    const s = document.createElement('span');
    s.textContent = c;
    if (i >= 7) s.classList.add('forte');
    s.style.setProperty('--mx', `${rnd(35, 65).toFixed(0)}%`);
    s.style.setProperty('--my', `${rnd(40, 65).toFixed(0)}%`);
    parola.append(s);
    return s;
  });
  fetta.append(parola);

  const cresci = (p) => span.forEach((s, i) => {
    const g = morbido(lettere[i].da, 1, p);
    s.style.setProperty('--gx', `${(2 + g * 118).toFixed(1)}%`);
    s.style.setProperty('--gy', `${(2 + g * 95).toFixed(1)}%`);
    s.style.setProperty('--o', (Math.min(1, g * 2.2) * lettere[i].o).toFixed(3));
  });

  let chiusa = false;
  function chiudi() {
    if (chiusa) return;
    chiusa = true;
    el.classList.add('intro-off');
    setTimeout(() => { el.remove(); radice.classList.remove('con-intro'); }, USCITA + 50);
  }
  // un tocco o un tasto la saltano (il link del credito resta cliccabile)
  el.addEventListener('pointerdown', (e) => { if (!e.target.closest('a')) chiudi(); });
  window.addEventListener('keydown', chiudi, { once: true });

  const pronte = Promise.all(PILA.map((u) => { const i = new Image(); i.src = u; return i.decode().catch(() => {}); }));
  const attesa = new Promise((r) => setTimeout(r, 1500));   // rete lenta: non si aspetta oltre
  Promise.race([pronte.then(() => true), attesa.then(() => false)]).then((ok) => {
    if (chiusa) return;
    if (!ok) { chiudi(); return; }
    if (ridotto) {   // niente scorrimento: l'ultima fetta con la parola, poi via
      img.src = PILA[PILA.length - 1];
      cresci(1);
      fetta.classList.add('intro-on');
      setTimeout(chiudi, 900);
      return;
    }
    img.src = PILA[0];
    fetta.classList.add('intro-on');
    const inizio = performance.now();
    let ultima = 0;
    const passo = (ora) => {
      if (chiusa) return;
      const x = Math.min(1, (ora - inizio) / DURATA);
      const p = rallenta(x);
      const k = Math.min(PILA.length - 1, Math.floor(p * PILA.length));
      if (k !== ultima) { img.src = PILA[k]; ultima = k; }
      cresci(p);
      if (x < 1) requestAnimationFrame(passo);
      else setTimeout(chiudi, PAUSA);
    };
    requestAnimationFrame(passo);
  });
}());
