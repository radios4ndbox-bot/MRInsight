// MRInsight — area MRI progress: mappa del corpo, sezione del distretto, esami e appunti.
//
// Percorsi:
//   #/progress                        mappa del corpo
//   #/progress/<zona>                 mappa con zoom sulla zona e pannello esami
//   #/progress/<zona>/distretto       sezione dedicata al distretto (modello 3D, esami, strutture)
//   #/progress/<zona>/<esame>[/<pag>] appunti di un esame

import { sb, messaggioErrore } from './sb.js';
import { ZONE, zonaDa, AVATAR, MODELLI_EXTRA, avatarScelto, scegliAvatar, modelloZona, fonteModello } from './zone.js';
import { apriEsame, salvaInSospeso } from './esame.js';
import { STRUMENTI, METODICA } from './config.js';
import { collegaStrumento } from './referti.js';

export { salvaInSospeso };

const $ = (id) => document.getElementById(id);
const ICONA_CESTINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>';

let corpo = null;          // mappa 3D del corpo (null se non disponibile)
let preparato = false;
let zonaAttiva = null;
let avatar = avatarScelto();  // 'uomo' | 'donna', ricordato nel browser
let avvisa = () => {};
const distretto = { zona: null, modello: null, scena: null, caricamento: null, selezione: null, modulo: null, appunti: new Map() };

const vaiA = (h) => { if (location.hash !== h) location.hash = h; };
const vai = (id) => vaiA(id ? `#/progress/${id}` : '#/progress');
const vaiDistretto = (id) => vaiA(`#/progress/${id}/distretto`);

function leggiHash() {
  const [, , zona, terzo, pagina] = location.hash.split('/');
  const uuid = /^[0-9a-f-]{36}$/;
  return {
    zona: zonaDa(zona) ? zona : null,
    distretto: terzo === 'distretto',
    esame: uuid.test(terzo || '') ? terzo : null,
    pagina: uuid.test(pagina || '') ? pagina : null,
  };
}

function mostraSottovista(quale) {
  $('progressMappa').hidden = quale !== 'mappa';
  $('progressDistretto').hidden = quale !== 'distretto';
  $('progressEsame').hidden = quale !== 'esame';
}

function slug(titolo) {
  const s = titolo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return s || 'esame';
}

// ───────────────────────── elenco degli esami (riusato da mappa e distretto) ─────────────────────────

function creaElencoEsami(ids) {
  const el = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, $(id)]));
  let zona = null;
  let turno = 0;

  const messaggio = (testo, tipo = '') => {
    el.msg.className = `avviso ${tipo}`.trim();
    el.msg.textContent = testo;
    el.msg.hidden = !testo;
  };

  function riga(esame, i) {
    const li = document.createElement('li');
    li.className = 'esame';
    li.style.animationDelay = `${i * 40}ms`;
    li.innerHTML = '<button type="button" class="esame-apri"><span class="esame-titolo"></span><span class="esame-info">apri gli appunti</span></button><button type="button" class="esame-elimina" title="Elimina esame"></button>';
    li.querySelector('.esame-titolo').textContent = esame.title;
    li.querySelector('.esame-elimina').innerHTML = ICONA_CESTINO;
    li.querySelector('.esame-elimina').setAttribute('aria-label', `Elimina ${esame.title}`);
    li.querySelector('.esame-apri').addEventListener('click', () => vaiA(`#/progress/${zona}/${esame.id}`));
    li.querySelector('.esame-elimina').addEventListener('click', () => elimina(esame));
    return li;
  }

  async function carica(id) {
    zona = id;
    const mio = ++turno;
    el.lista.classList.add('in-caricamento');
    messaggio('');
    const z = zonaDa(id);
    if (z) el.input.placeholder = z.esempio;
    const { data, error } = await sb.from('exams')
      .select('id, title, sort')
      .eq('metodica', METODICA)
      .eq('zona', id)
      .order('sort', { ascending: true })
      .order('title', { ascending: true });
    if (mio !== turno) return;
    el.lista.classList.remove('in-caricamento');
    el.lista.replaceChildren();
    if (error) {
      const manca = error.code === '42703' || /zona/.test(error.message || '');
      messaggio(manca ? 'Database da aggiornare: esegui supabase/migrations/0002_zone_esami.sql nel SQL Editor di Supabase, poi ricarica.' : messaggioErrore(error), 'fail');
      el.vuoti.hidden = true;
      return;
    }
    el.vuoti.hidden = data.length > 0;
    data.forEach((esame, i) => el.lista.appendChild(riga(esame, i)));
  }

  async function crea(ev) {
    ev.preventDefault();
    const titolo = el.input.value.trim().replace(/\s+/g, ' ');
    if (!titolo) { messaggio('Scrivi il nome dell\'esame.', 'warn'); el.input.focus(); return; }
    if (!zona) return;
    el.btn.disabled = true;
    messaggio('');
    try {
      let r = { title: titolo, slug: slug(titolo), zona, metodica: METODICA, sort: el.lista.children.length };
      let { error } = await sb.from('exams').insert(r);
      if (error && error.code === '23505') {
        r = { ...r, slug: `${r.slug.slice(0, 54)}-${crypto.randomUUID().slice(0, 5)}` };
        ({ error } = await sb.from('exams').insert(r));
      }
      if (error) throw error;
      el.input.value = '';
      avvisa(`«${titolo}» aggiunto`);
      await carica(zona);
    } catch (e) {
      messaggio(e.code === '42703' ? 'Database da aggiornare: esegui supabase/migrations/0002_zone_esami.sql nel SQL Editor.' : messaggioErrore(e), 'fail');
    } finally {
      el.btn.disabled = false;
    }
  }

  async function elimina(esame) {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Eliminare «${esame.title}»? Verranno cancellate anche le sue pagine di appunti.`)) return;
    const { error } = await sb.from('exams').delete().eq('id', esame.id);
    if (error) { messaggio(messaggioErrore(error), 'fail'); return; }
    avvisa(`«${esame.title}» eliminato`);
    await carica(zona);
  }

  el.form.addEventListener('submit', crea);
  return { carica };
}

let elencoMappa = null;
let elencoDistretto = null;

// ───────────────────────── mappa del corpo ─────────────────────────

function segnaAvatar(box, a) {
  box.querySelectorAll('[data-avatar]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.avatar === a)));
}

let montaggio = 0;
async function montaMappa() {
  const stato = $('statoMappa');
  const turno = ++montaggio;
  segnaAvatar($('switchAvatar'), avatar);
  $('fonteMappa').textContent = AVATAR[avatar].fonte;
  if (corpo) { corpo.distruggi(); corpo = null; }
  $('mappaCorpo').querySelectorAll('.corpo3d-canvas, .corpo3d-etichetta').forEach((x) => x.remove());
  $('mappaCorpo').classList.remove('senza-3d');
  stato.hidden = false;
  stato.textContent = 'Caricamento del modello…';
  try {
    const { montaCorpo3D } = await import('./corpo3d.js');
    const c = await montaCorpo3D($('mappaCorpo'), {
      avatar,
      onZona: (id) => vai(id),
      onPassaggio: (id) => evidenziaChip(id),
    });
    if (turno !== montaggio) { c.distruggi(); return; } // nel frattempo si è cambiato avatar
    corpo = c;
    stato.hidden = true;
    if (zonaAttiva) corpo.seleziona(zonaAttiva);
  } catch (e) {
    corpo = null;
    $('mappaCorpo').classList.add('senza-3d');
    stato.textContent = `Mappa 3D non disponibile su questo PC (${e && e.message ? e.message : e}). Usa l'elenco delle zone.`;
  }
}

function disegnaChips() {
  const box = $('elencoZone');
  box.replaceChildren(...ZONE.map((z, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'zona-chip';
    b.dataset.zona = z.id;
    b.innerHTML = '<span class="zona-num"></span><span class="zona-nome"></span><svg class="zona-freccia" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
    b.querySelector('.zona-num').textContent = String(i + 1).padStart(2, '0');
    b.querySelector('.zona-nome').textContent = z.nome;
    b.title = `Apri la sezione ${z.nome}`;
    b.addEventListener('click', () => vaiDistretto(z.id));
    b.addEventListener('pointerenter', () => corpo && corpo.evidenzia(z.id));
    b.addEventListener('pointerleave', () => corpo && corpo.evidenzia(null));
    return b;
  }));
}

function evidenziaChip(id) {
  document.querySelectorAll('.zona-chip').forEach((b) => b.classList.toggle('evidenziata', b.dataset.zona === id));
}

/** Cambia l'avatar della mappa (e dei distretti con due modelli, come la pelvi). */
async function cambiaAvatar(a) {
  if (a === avatar) return;
  avatar = a;
  scegliAvatar(a);
  await montaMappa();
}

async function mostraZona(id) {
  zonaAttiva = id;
  const z = zonaDa(id);
  // il seno c'è solo nell'avatar femminile
  if (z && z.avatar && z.avatar !== avatar) await cambiaAvatar(z.avatar);
  else if (corpo) corpo.seleziona(id);
  $('titoloZona').textContent = z ? z.nome : 'Zone';
  $('numZona').textContent = z ? String(ZONE.indexOf(z) + 1).padStart(2, '0') : '—';
  $('elencoZone').hidden = !!z;
  $('dettaglioZona').hidden = !z;
  $('btnTutteZone').hidden = !z;
  if (z) await elencoMappa.carica(id);
}

// ───────────────────────── sezione del distretto ─────────────────────────

function disegnaLegenda(scena, CATEGORIE, coloreParte) {
  const box = $('legendaDistretto');
  const gruppi = new Map();
  for (const p of scena.parti) {
    if (!gruppi.has(p.ruolo)) gruppi.set(p.ruolo, []);
    gruppi.get(p.ruolo).push(p);
  }
  const blocchi = [];
  for (const [ruolo, parti] of gruppi) {
    const g = document.createElement('div');
    g.className = 'legenda-gruppo';
    const t = document.createElement('div');
    t.className = 'legenda-titolo';
    t.textContent = (CATEGORIE[ruolo] || { nome: ruolo }).nome;
    g.appendChild(t);
    for (const p of parti) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'legenda-voce';
      b.dataset.id = p.id;
      const pallino = document.createElement('span');
      pallino.className = 'legenda-colore';
      const c = coloreParte(p).map((x) => Math.round(x * 255));
      pallino.style.background = `rgb(${c.join(',')})`;
      const n = document.createElement('span');
      n.textContent = p.nome;
      b.append(pallino, n);
      b.addEventListener('pointerenter', () => scena.evidenzia(p.id));
      b.addEventListener('pointerleave', () => scena.evidenzia(null));
      b.addEventListener('click', () => scegliStruttura(p.id));
      g.appendChild(b);
    }
    blocchi.push(g);
  }
  box.replaceChildren(...blocchi);
  $('badgeStrutture').textContent = `${scena.parti.length}`;
}

function scegliStruttura(id) {
  const s = distretto.scena;
  if (!s) return;
  const nuova = id && distretto.selezione !== id && s.parti.some((p) => p.id === id) ? id : null;
  distretto.selezione = nuova;
  // isolamento: la struttura scelta piena, il resto un velo che non copre e non intercetta i clic
  s.stili(nuova && distretto.modulo ? distretto.modulo.stileIsolamento(nuova) : null);
  s.seleziona(null);
  if (nuova) s.inquadra(nuova, { margine: 3.3, distanzaMinima: 0.15, durata: 1100, mantieniAngolo: true });
  else s.inquadra(null, { durata: 1000 });
  document.querySelectorAll('.legenda-voce').forEach((b) => b.classList.toggle('attiva', b.dataset.id === nuova));
  const parte = nuova && s.parti.find((p) => p.id === nuova);
  $('btnIsolata').hidden = !parte;
  if (parte) {
    $('nomeIsolata').textContent = parte.nome;
    const c = distretto.modulo.coloreParte(parte).map((x) => Math.round(x * 255));
    $('btnIsolata').querySelector('.isolata-pallino').style.background = `rgb(${c.join(',')})`;
  }
  mostraAppuntiStruttura(parte || null);
}

// ───────────────────────── «Dagli appunti»: dove si parla della struttura scelta ─────────────────────────

const testoDaHtml = (html) => {
  const d = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  return (d.body.textContent || '').replace(/\s+/g, ' ').trim();
};

/** Varianti del nome da cercare: «Arteria circonflessa omerale posteriore» → anche «circonflessa omerale posteriore». */
function terminiRicerca(nome) {
  const pieno = nome.toLowerCase().split('(')[0].split(',')[0].trim();
  const senzaPrefisso = pieno.replace(/^(arteria|arterie|vena|vene|muscolo|muscoli|tendine)\s+/, '').replace(/\s+e rami.*$/, '').trim();
  return [...new Set([pieno, senzaPrefisso].filter((t) => t.length >= 4))];
}

function testoBlocco(b) {
  if (b.type === 'tabella') return (b.righe || []).map((r) => r.map(testoDaHtml).join(' · ')).join(' | ');
  if (b.type === 'vista3d' || b.type === 'immagine') return testoDaHtml(b.didascalia);
  if (b.type === 'fonte') return testoDaHtml(b.html);
  return testoDaHtml(b.html);
}

async function appuntiDellaZona(zona) {
  if (distretto.appunti.has(zona)) return distretto.appunti.get(zona);
  const lavoro = (async () => {
    const { data: esami, error } = await sb.from('exams').select('id, title').eq('metodica', METODICA).eq('zona', zona);
    if (error) throw error;
    if (!esami.length) return [];
    const { data: pagine, error: e2 } = await sb.from('pages')
      .select('id, title, exam_id, content')
      .in('exam_id', esami.map((x) => x.id))
      .eq('kind', 'appunti');
    if (e2) throw e2;
    const nomi = new Map(esami.map((x) => [x.id, x.title]));
    return pagine.map((p) => ({ ...p, esame: nomi.get(p.exam_id) || '' }));
  })();
  distretto.appunti.set(zona, lavoro);
  lavoro.catch(() => distretto.appunti.delete(zona));
  return lavoro;
}

function frammento(testo, termine) {
  const i = testo.toLowerCase().indexOf(termine);
  const da = Math.max(0, i - 70);
  const a = Math.min(testo.length, i + termine.length + 110);
  const li = document.createElement('span');
  li.append(document.createTextNode(`${da > 0 ? '…' : ''}${testo.slice(da, i)}`));
  const m = document.createElement('mark');
  m.textContent = testo.slice(i, i + termine.length);
  li.append(m, document.createTextNode(`${testo.slice(i + termine.length, a)}${a < testo.length ? '…' : ''}`));
  return li;
}

async function mostraAppuntiStruttura(parte) {
  const card = $('cardAppuntiStruttura');
  const lista = $('listaAppuntiStruttura');
  if (!parte) { card.hidden = true; return; }
  const zona = distretto.zona;
  card.hidden = false;
  $('titoloAppuntiStruttura').textContent = `${parte.nome} negli appunti`;
  $('badgeAppuntiStruttura').textContent = '…';
  lista.replaceChildren();
  let pagine;
  try {
    pagine = await appuntiDellaZona(zona);
  } catch (e) {
    lista.replaceChildren(Object.assign(document.createElement('li'), { className: 'hint', textContent: messaggioErrore(e) }));
    return;
  }
  if (distretto.selezione !== parte.id) return; // nel frattempo è cambiata la scelta
  const termini = terminiRicerca(parte.nome);
  const risultati = [];
  for (const p of pagine) {
    const blocchi = (p.content && Array.isArray(p.content.blocks)) ? p.content.blocks : [];
    for (const b of blocchi) {
      const inVista = b.type === 'vista3d' && Array.isArray(b.evidenzia) && b.evidenzia.includes(parte.id);
      const testo = testoBlocco(b);
      const basso = testo.toLowerCase();
      const termine = termini.find((t) => basso.includes(t));
      if (!termine && !inVista) continue;
      risultati.push({ p, b, testo, termine, inVista });
      if (risultati.length >= 12) break;
    }
    if (risultati.length >= 12) break;
  }
  $('badgeAppuntiStruttura').textContent = risultati.length ? `${risultati.length}${risultati.length >= 12 ? '+' : ''}` : '0';
  if (!risultati.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = pagine.length ? 'Negli appunti di questo distretto non si parla ancora di questa struttura.' : 'Questo distretto non ha ancora appunti.';
    lista.replaceChildren(li);
    return;
  }
  lista.replaceChildren(...risultati.map(({ p, b, testo, termine, inVista }) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'appunti-risultato';
    a.href = `#/progress/${zona}/${p.exam_id}/${p.id}`;
    const t = document.createElement('span');
    t.className = 'appunti-pagina';
    t.textContent = `${p.esame} › ${p.title}${inVista ? ' · vista 3D' : ''}`;
    const f = document.createElement('span');
    f.className = 'appunti-frammento';
    if (termine) f.appendChild(frammento(testo, termine));
    else f.textContent = testo || 'Vista 3D con la struttura evidenziata';
    a.append(t, f);
    li.appendChild(a);
    return li;
  }));
}

function evidenziaVoce(id) {
  document.querySelectorAll('.legenda-voce').forEach((b) => b.classList.toggle('evidenziata', b.dataset.id === id));
}

async function mostraDistretto(id) {
  const z = zonaDa(id);
  $('titoloDistretto').textContent = z.nome;
  const strumenti = STRUMENTI.filter((s) => s.zona === id);
  $('cardStrumentiDistretto').hidden = !strumenti.length;
  $('listaStrumentiDistretto').replaceChildren(...strumenti.map((s) => {
    const a = document.createElement('a');
    a.className = 'strumento-link';
    collegaStrumento(a, s);
    const n = document.createElement('span'); n.className = 'strumento-link-nome'; n.textContent = s.nome;
    const d = document.createElement('span'); d.className = 'strumento-link-descr'; d.textContent = s.descr;
    a.append(n, d);
    return a;
  }));
  elencoDistretto.carica(id);
  // pelvi: modello maschile o femminile secondo l'avatar; seno: solo femminile
  const varianti = MODELLI_EXTRA.some((m) => m.zona === id);
  $('switchAvatarDistretto').hidden = !varianti;
  segnaAvatar($('switchAvatarDistretto'), avatar);
  const modello = modelloZona(id, avatar);
  $('fonteDistretto').textContent = fonteModello(modello);
  if (distretto.zona === id && distretto.modello === modello) return;
  distretto.zona = id;
  distretto.modello = modello;
  distretto.selezione = null;
  $('btnIsolata').hidden = true;
  $('cardAppuntiStruttura').hidden = true;
  if (distretto.scena) { distretto.scena.distruggi(); distretto.scena = null; }
  $('legendaDistretto').replaceChildren();
  $('badgeStrutture').textContent = '—';
  const stato = $('statoDistretto');
  stato.hidden = false;
  stato.textContent = 'Caricamento del modello…';
  $('modelloDistretto').classList.remove('senza-3d');
  $('modelloDistretto').querySelectorAll('.corpo3d-canvas, .corpo3d-etichetta').forEach((x) => x.remove());
  try {
    const mod = await import('./distretto3d.js');
    distretto.modulo = mod;
    const scena = await mod.montaDistretto3D($('modelloDistretto'), modello, {
      onPassaggio: (p) => evidenziaVoce(p),
      onClic: (p) => scegliStruttura(p),
    });
    if (distretto.modello !== modello) { scena.distruggi(); return; } // nel frattempo si è cambiato distretto
    distretto.scena = scena;
    stato.hidden = true;
    disegnaLegenda(scena, mod.CATEGORIE, mod.coloreParte);
  } catch (e) {
    distretto.zona = null; distretto.modello = null; // al prossimo ingresso si riprova
    $('modelloDistretto').classList.add('senza-3d');
    stato.textContent = `Modello 3D non disponibile su questo PC (${e && e.message ? e.message : e}).`;
  }
}

// ───────────────────────── ingresso ─────────────────────────

export async function apriProgress({ toast }) {
  avvisa = toast;
  if (!preparato) {
    preparato = true;
    elencoMappa = creaElencoEsami({ lista: 'listaEsami', vuoti: 'esamiVuoti', msg: 'msgEsami', form: 'formEsame', input: 'inTitoloEsame', btn: 'btnCreaEsame' });
    elencoDistretto = creaElencoEsami({ lista: 'listaEsamiD', vuoti: 'esamiVuotiD', msg: 'msgEsamiD', form: 'formEsameD', input: 'inTitoloEsameD', btn: 'btnCreaEsameD' });
    disegnaChips();
    $('btnTutteZone').addEventListener('click', () => vai(null));
    $('btnVistaIniziale').addEventListener('click', () => vai(null));
    $('btnApriDistretto').addEventListener('click', () => zonaAttiva && vaiDistretto(zonaAttiva));
    $('btnVistaDistretto').addEventListener('click', () => scegliStruttura(null));
    $('btnIsolata').addEventListener('click', () => scegliStruttura(null));
    $('switchAvatar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-avatar]');
      if (b) cambiaAvatar(b.dataset.avatar);
    });
    $('switchAvatarDistretto').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-avatar]');
      if (!b || b.dataset.avatar === avatar) return;
      await cambiaAvatar(b.dataset.avatar);
      if (distretto.zona) await mostraDistretto(distretto.zona);
    });
    montaMappa();
  }
  const h = leggiHash();
  if (h.esame) {
    mostraSottovista('esame');
    try {
      await apriEsame({ examId: h.esame, pageId: h.pagina, toast });
    } catch (e) {
      const manca = e && (e.code === '42703' || /parent_id/.test(e.message || ''));
      toast(manca ? 'Database da aggiornare: esegui supabase/migrations/0003_pagine_appunti.sql nel SQL Editor.' : messaggioErrore(e), 'fail');
    }
    return;
  }
  await salvaInSospeso();
  if (h.distretto && h.zona) {
    mostraSottovista('distretto');
    await mostraDistretto(h.zona);
    return;
  }
  mostraSottovista('mappa');
  await mostraZona(h.zona);
}
