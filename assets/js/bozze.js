// MRInsight — «Da Sketch»: le bozze create con StructuRad Sketch (telefono) per la RM.
// Si rivedono qui, poi si pubblicano come nuova pagina di un esame del distretto
// oppure in fondo a una pagina esistente; «Scarta» rimanda le note allo stato di partenza.
// Tabelle sketch_bozze e sketch_note (migrazioni 0006 e 0007): l'app può leggere le bozze
// e cambiarne solo stato e page_id; il contenuto resta quello creato da Sketch.

import { METODICA } from './config.js';
import { sb, messaggioErrore } from './sb.js';
import { zonaDa } from './zone.js';
import { creaEditor } from './editor.js';
import { elencoPagine, leggiPagina, creaPagina, salvaPagina, creaReferto } from './pagine.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, testo) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (testo != null) e.textContent = testo;
  return e;
};
const esito = ({ data, error }) => { if (error) throw error; return data; };
const quando = (t) => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const nomeZona = (id) => (zonaDa(id) || { nome: id }).nome;
const TIPI_NOTA = { anatomia: 'Anatomia', protocollo: 'Protocollo', segno: 'Segno', pitfall: 'Pitfall', referto: 'Frase da referto' };
const FILTRI = [['da_rivedere', 'Da rivedere'], ['pubblicata', 'Pubblicate'], ['scartata', 'Scartate']];

const st = { bozze: [], filtro: 'da_rivedere', aperta: null, editor: null, avvisa: () => {} };

// ───────────────────────── dati ─────────────────────────

async function leggiBozze() {
  return esito(await sb.from('sketch_bozze')
    .select('id, note_ids, distretto, kind, titolo, content, modello, stato, page_id, created_at')
    .eq('metodica', METODICA)
    .order('created_at', { ascending: false }));
}

const leggiNote = async (ids) => esito(await sb.from('sketch_note').select('id, tipo, testo, created_at').in('id', ids));
const esamiZona = async (zona) => esito(await sb.from('exams').select('id, title, sort').eq('metodica', METODICA).eq('zona', zona)
  .order('sort', { ascending: true }).order('title', { ascending: true }));

async function nuovoEsame(zona, titolo) {
  const base = titolo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'esame';
  const { count } = await sb.from('exams').select('id', { count: 'exact', head: true }).eq('metodica', METODICA).eq('zona', zona);
  const riga = { title: titolo, slug: base, zona, metodica: METODICA, sort: count || 0 };
  let { data, error } = await sb.from('exams').insert(riga).select('id, title').single();
  if (error && error.code === '23505') ({ data, error } = await sb.from('exams').insert({ ...riga, slug: `${base.slice(0, 54)}-${crypto.randomUUID().slice(0, 5)}` }).select('id, title').single());
  return esito({ data, error });
}

async function segna(bozza, stato, pageId = null) {
  esito(await sb.from('sketch_bozze').update({ stato, page_id: pageId }).eq('id', bozza.id).select('id').single());
  const statoNote = stato === 'pubblicata' ? 'pubblicata' : stato === 'scartata' ? 'nota' : 'in_bozza';
  // le note possono essere state cancellate dal telefono: non è un errore
  const { error } = await sb.from('sketch_note').update({ stato: statoNote }).in('id', bozza.note_ids);
  if (error) console.warn('Sketch: stato delle note non aggiornato', error);
  Object.assign(bozza, { stato, page_id: pageId });
}

/** Numero di bozze RM da rivedere (per il contatore nel menu). */
export async function contaDaRivedere() {
  const { count, error } = await sb.from('sketch_bozze').select('id', { count: 'exact', head: true }).eq('metodica', METODICA).eq('stato', 'da_rivedere');
  return error ? null : count || 0;
}

export async function aggiornaContatore() {
  const n = await contaDaRivedere();
  const b = $('badgeSketch');
  if (!b) return;
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : String(n || '');
}

// ───────────────────────── elenco ─────────────────────────

function disegnaFiltri() {
  const box = $('filtriBozze');
  box.replaceChildren(...FILTRI.map(([id, nome]) => {
    const n = st.bozze.filter((b) => b.stato === id).length;
    const b = el('button', `bozze-filtro${st.filtro === id ? ' attivo' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(st.filtro === id));
    b.append(el('span', null, nome), el('span', 'bozze-filtro-n', String(n)));
    b.addEventListener('click', () => { st.filtro = id; disegnaElenco(); });
    return b;
  }));
}

function disegnaElenco() {
  disegnaFiltri();
  const lista = $('elencoBozze');
  const voci = st.bozze.filter((b) => b.stato === st.filtro);
  $('bozzeVuote').hidden = voci.length > 0;
  $('bozzeVuote').textContent = st.filtro === 'da_rivedere'
    ? 'Nessuna bozza da rivedere. Le crei dal telefono con StructuRad Sketch: «Crea bozza» su una o più note RM.'
    : 'Nessuna bozza qui.';
  lista.replaceChildren(...voci.map((b) => {
    const a = el('button', `bozza-voce${st.aperta && st.aperta.id === b.id ? ' attiva' : ''}`);
    a.type = 'button';
    a.append(el('span', 'bozza-voce-titolo', b.titolo),
      el('span', 'bozza-voce-info', `${nomeZona(b.distretto)} · ${b.note_ids.length} ${b.note_ids.length === 1 ? 'nota' : 'note'} · ${quando(b.created_at)}`));
    a.addEventListener('click', () => apri(b));
    return a;
  }));
}

// ───────────────────────── bozza aperta ─────────────────────────

function messaggio(testo, tipo = '') {
  const m = $('msgBozza');
  m.hidden = !testo;
  m.className = `avviso ${tipo}`;
  m.textContent = testo;
}

async function apri(bozza) {
  st.aperta = bozza;
  disegnaElenco();
  if (st.editor) { st.editor.distruggi(); st.editor = null; }
  $('bozzaVuota').hidden = true;
  $('bozzaAperta').hidden = false;
  messaggio('');
  $('titoloBozza').textContent = bozza.titolo;
  const tipo = bozza.kind === 'referto' ? 'pre-referto' : bozza.kind === 'protocollo' ? 'protocollo' : 'appunti';
  $('infoBozza').textContent = `${nomeZona(bozza.distretto)} · ${tipo} · creata il ${quando(bozza.created_at)}${bozza.modello === 'manuale' ? ' con l\'app Claude' : ` con ${bozza.modello}`}`;

  // anteprima con l'editor delle pagine, in sola lettura
  st.editor = creaEditor($('anteprimaBozza'), { contenuto: bozza.content, contesto: { zona: bozza.distretto } });
  $('anteprimaBozza').querySelectorAll('[contenteditable]').forEach((n) => { n.contentEditable = 'false'; });

  // azioni secondo lo stato
  const daRivedere = bozza.stato === 'da_rivedere';
  $('azioniBozza').hidden = !daRivedere;
  $('statoBozza').hidden = daRivedere;
  if (!daRivedere) {
    const s = $('statoBozza');
    s.replaceChildren();
    if (bozza.stato === 'pubblicata') {
      s.append(el('span', null, 'Pubblicata. '));
      if (bozza.page_id) {
        const link = el('a', 'btn-link', 'Apri la pagina');
        link.href = '#';
        link.addEventListener('click', (e) => { e.preventDefault(); vaiAllaPagina(bozza.page_id, bozza.kind); });
        s.append(link);
      }
    } else {
      s.append(el('span', null, 'Scartata. '));
      const rip = el('button', 'btn-link', 'Rimettila tra quelle da rivedere');
      rip.type = 'button';
      rip.addEventListener('click', () => azione(rip, async () => { await segna(bozza, 'da_rivedere'); st.avvisa('Bozza ripristinata'); }));
      s.append(rip);
    }
  }
  if (daRivedere) await preparaDestinazione(bozza);

  // note di partenza, per confronto
  const box = $('noteBozza');
  box.replaceChildren(el('li', 'hint', 'Caricamento delle note…'));
  try {
    const note = await leggiNote(bozza.note_ids);
    if (st.aperta !== bozza) return;
    box.replaceChildren(...(note.length ? note : []).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => {
      const li = el('li', 'nota-sketch');
      li.append(el('span', 'nota-sketch-info', `${n.tipo ? `${TIPI_NOTA[n.tipo] || n.tipo} · ` : ''}${quando(n.created_at)}`), el('p', 'nota-sketch-testo', n.testo));
      return li;
    }));
    if (!note.length) box.replaceChildren(el('li', 'hint', 'Le note di partenza sono state eliminate dal telefono.'));
  } catch (e) {
    box.replaceChildren(el('li', 'hint', `Note non lette: ${messaggioErrore(e)}`));
  }
}

const NUOVO = '__nuovo__';

async function preparaDestinazione(bozza) {
  const selEsame = $('selEsameBozza');
  const selPagina = $('selPaginaBozza');
  const referto = bozza.kind === 'referto';
  $('modoAggiungi').disabled = referto;
  $('lblModoAggiungi').title = referto ? 'Un pre-referto si pubblica sempre come pagina a sé in MRI reports' : '';
  if (referto) $('modoNuova').checked = true;
  selEsame.replaceChildren(el('option', null, 'Caricamento…'));
  try {
    const esami = await esamiZona(bozza.distretto);
    if (st.aperta !== bozza) return;
    const proposto = `RM ${nomeZona(bozza.distretto).toLowerCase()} — da Sketch`;
    selEsame.replaceChildren(...esami.map((e) => { const o = el('option', null, e.title); o.value = e.id; return o; }));
    const o = el('option', null, `+ Nuovo esame «${proposto}»`);
    o.value = NUOVO;
    o.dataset.titolo = proposto;
    selEsame.appendChild(o);
    selEsame.value = esami.length ? esami[0].id : NUOVO;
  } catch (e) {
    messaggio(messaggioErrore(e), 'fail');
  }
  await aggiornaPagine();
}

async function aggiornaPagine() {
  const aggiungi = $('modoAggiungi').checked;
  const selPagina = $('selPaginaBozza');
  $('campoPaginaBozza').hidden = !aggiungi;
  if (!aggiungi) return;
  const examId = $('selEsameBozza').value;
  if (!examId || examId === NUOVO) {
    selPagina.replaceChildren(el('option', null, 'L\'esame nuovo non ha ancora pagine'));
    selPagina.disabled = true;
    return;
  }
  selPagina.disabled = false;
  selPagina.replaceChildren(el('option', null, 'Caricamento…'));
  const pagine = await elencoPagine(examId);
  // titolo con rientro per le sottopagine
  const figli = new Map();
  pagine.forEach((p) => { const k = p.parent_id || ''; if (!figli.has(k)) figli.set(k, []); figli.get(k).push(p); });
  const opzioni = [];
  const visita = (k, livello) => (figli.get(k) || []).forEach((p) => {
    const o = el('option', null, `${'  '.repeat(livello)}${livello ? '↳ ' : ''}${p.title}`);
    o.value = p.id;
    opzioni.push(o);
    visita(p.id, livello + 1);
  });
  visita('', 0);
  selPagina.replaceChildren(...(opzioni.length ? opzioni : [el('option', null, 'Questo esame non ha pagine')]));
  selPagina.disabled = !opzioni.length;
}

function vaiAllaPagina(pageId, kind, examId = null, zona = null) {
  if (kind === 'referto') { location.hash = '#/reports'; return; }
  if (examId && zona) { location.hash = `#/progress/${zona}/${examId}/${pageId}`; return; }
  sb.from('pages').select('id, exam_id, exams(zona)').eq('id', pageId).maybeSingle().then(({ data }) => {
    if (data && data.exams) location.hash = `#/progress/${data.exams.zona}/${data.exam_id}/${pageId}`;
    else st.avvisa('La pagina non esiste più', 'fail');
  });
}

async function azione(btn, fn) {
  const tutti = [...document.querySelectorAll('#bozzaAperta button, #bozzaAperta select, #bozzaAperta input')];
  tutti.forEach((b) => { b.disabled = true; });
  messaggio('');
  try {
    await fn();
    disegnaElenco();
    await aggiornaContatore();
    if (st.aperta) await apri(st.aperta);
  } catch (e) {
    messaggio(messaggioErrore(e), 'fail');
  } finally {
    tutti.forEach((b) => { b.disabled = false; });
    if (st.aperta && st.aperta.kind === 'referto') $('modoAggiungi').disabled = true;
  }
}

async function pubblica() {
  const bozza = st.aperta;
  if (!bozza || bozza.stato !== 'da_rivedere') return;
  await azione($('btnPubblicaBozza'), async () => {
    const contenuto = st.editor.get();
    const sel = $('selEsameBozza');
    let examId = sel.value;
    if (examId === NUOVO) examId = (await nuovoEsame(bozza.distretto, sel.selectedOptions[0].dataset.titolo)).id;

    if ($('modoAggiungi').checked && bozza.kind !== 'referto') {
      const pageId = $('selPaginaBozza').value;
      const pagina = await leggiPagina(pageId);
      if (!pagina) throw new Error('La pagina scelta non esiste più.');
      const blocchi = [...((pagina.content && pagina.content.blocks) || []), { type: 'separatore' },
        { type: 'titolo', html: bozza.titolo.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) }, ...contenuto.blocks];
      await salvaPagina(pageId, { content: { v: 1, blocks: blocchi } });
      await segna(bozza, 'pubblicata', pageId);
      st.avvisa(`Aggiunta in fondo a «${pagina.title}»`);
      vaiAllaPagina(pageId, bozza.kind, examId, bozza.distretto);
      return;
    }
    if (bozza.kind === 'referto') {
      const r = await creaReferto({ examId, title: bozza.titolo, content: contenuto });
      await segna(bozza, 'pubblicata', r.id);
      st.avvisa('Pre-referto creato in MRI reports');
      vaiAllaPagina(r.id, 'referto');
      return;
    }
    const esistenti = await elencoPagine(examId);
    const p = await creaPagina({ examId, title: bozza.titolo, sort: esistenti.filter((x) => !x.parent_id).length, content: contenuto });
    await segna(bozza, 'pubblicata', p.id);
    st.avvisa('Pagina creata: ora puoi rifinirla');
    vaiAllaPagina(p.id, bozza.kind, examId, bozza.distretto);
  });
}

async function scarta() {
  const bozza = st.aperta;
  if (!bozza) return;
  // eslint-disable-next-line no-alert
  if (!window.confirm(`Scartare «${bozza.titolo}»? Le note tornano tra quelle da usare in Sketch; la bozza resta in «Scartate».`)) return;
  await azione($('btnScartaBozza'), async () => { await segna(bozza, 'scartata'); st.avvisa('Bozza scartata'); });
}

// ───────────────────────── ingresso ─────────────────────────

let collegato = false;
function collega() {
  if (collegato) return;
  collegato = true;
  $('btnPubblicaBozza').addEventListener('click', pubblica);
  $('btnScartaBozza').addEventListener('click', scarta);
  $('selEsameBozza').addEventListener('change', () => aggiornaPagine().catch((e) => messaggio(messaggioErrore(e), 'fail')));
  for (const id of ['modoNuova', 'modoAggiungi']) $(id).addEventListener('change', () => aggiornaPagine().catch((e) => messaggio(messaggioErrore(e), 'fail')));
}

export async function apriBozze({ toast }) {
  st.avvisa = toast;
  collega();
  $('bozzaAperta').hidden = !st.aperta;
  $('bozzaVuota').hidden = Boolean(st.aperta);
  try {
    st.bozze = await leggiBozze();
  } catch (e) {
    st.bozze = [];
    const manca = e.code === '42P01' || /sketch_bozze/.test(e.message || '');
    toast(manca ? 'Tabelle di Sketch mancanti: esegui le migrazioni 0006 e 0007' : messaggioErrore(e), 'fail');
  }
  if (st.aperta) st.aperta = st.bozze.find((b) => b.id === st.aperta.id) || null;
  disegnaElenco();
  if (st.aperta) await apri(st.aperta);
  else { $('bozzaAperta').hidden = true; $('bozzaVuota').hidden = false; }
  aggiornaContatore();
}
