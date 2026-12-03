// MRInsight — area MRI reports: pre-referti per esame, compilazione e modifica del modello.
//
// Percorsi: #/reports (elenco) · #/reports/<id pre-referto>
// Si salva SOLO il modello. I valori compilati restano in memoria in questa scheda e non vanno al database.

import { sb, messaggioErrore } from './sb.js';
import { ZONE, zonaDa } from './zone.js';
import { copiaTesto } from './ui.js';
import { STRUMENTI } from './config.js';
import * as inattivita from './inattivita.js';
import * as db from './pagine.js';
import { TIPI_CAMPO, bloccoVuoto, normalizza, valoriIniziali, componi } from './referto-modello.js';

const $ = (id) => document.getElementById(id);
const RITARDO_MS = 1000;
const ICONE = {
  piu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  referto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>',
  su: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  giu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  copia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  cestino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>',
};

const st = {
  preparato: false,
  avvisa: () => {},
  esami: [],
  referti: [],
  aperto: null,          // { id, exam_id, title, modello }
  valori: {},
  cacheValori: new Map(),// id referto → valori (solo in memoria, per questa scheda)
  modo: 'compila',
  sporco: false,
  versione: 0,
  timer: null,
  salvando: null,
};

const idDaHash = () => (location.hash.match(/^#\/reports\/([0-9a-f-]{36})$/) || [])[1] || null;
const strumentoDaHash = () => (location.hash.match(/^#\/reports\/strumento\/([a-z0-9-]+)$/) || [])[1] || null;
const vai = (id) => { const h = id ? `#/reports/${id}` : '#/reports'; if (location.hash !== h) location.hash = h; };
const ora = () => new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
function stato(testo, tipo = '') { const el = $('statoReferto'); el.textContent = testo; el.className = `stato-salvataggio ${tipo}`.trim(); }
function el(tag, classe, testo) { const e = document.createElement(tag); if (classe) e.className = classe; if (testo !== undefined) e.textContent = testo; return e; }

// ───────────────────────── salvataggio del modello ─────────────────────────

function segnaModifica() {
  st.sporco = true;
  st.versione += 1;
  stato('Modifiche non salvate', 'attesa');
  clearTimeout(st.timer);
  st.timer = setTimeout(() => { salva(); }, RITARDO_MS);
}

async function salva() {
  clearTimeout(st.timer);
  if (st.salvando) await st.salvando;
  if (!st.sporco || !st.aperto) return true;
  const { id } = st.aperto;
  const versione = st.versione;
  const title = ($('titoloReferto').textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Pre-referto';
  stato('Salvataggio…', 'attesa');
  st.salvando = (async () => {
    try {
      await db.salvaPagina(id, { title, content: st.aperto.modello });
      st.aperto.title = title;
      const r = st.referti.find((x) => x.id === id);
      if (r) r.title = title;
      if (st.versione === versione) { st.sporco = false; stato(`Modello salvato alle ${ora()}`, 'ok'); }
      return true;
    } catch (e) {
      stato(`Non salvato: ${messaggioErrore(e)} · riprovo tra poco`, 'fail');
      st.timer = setTimeout(() => { salva(); }, 5000);
      return false;
    } finally {
      st.salvando = null;
    }
  })();
  const ok = await st.salvando;
  if (ok && st.sporco) return salva();
  return ok;
}

export async function salvaRefertoInSospeso() { return st.sporco ? salva() : true; }
window.addEventListener('beforeunload', (e) => { if (st.sporco) { salva(); e.preventDefault(); e.returnValue = ''; } });

// ───────────────────────── elenco a sinistra ─────────────────────────

// ───────────────────────── strumenti esterni (es. RM retto · ESGAR) ─────────────────────────

let strumentoAperto = null;
let timerAttivitaStrumento = null;

// ── accesso automatico: il tool nel riquadro riceve il profilo dell'account ──
// Il profilo (titolo, nome, cognome) sta nei metadati dell'utente Supabase. Il tool
// chiede l'accesso con «esgar:pronto»; rispondo solo al riquadro aperto e solo
// all'origine del tool. L'id del profilo è fisso e deriva dall'id dell'account.
const TITOLI_PROFILO = ['Dr.', 'Dr.ssa', ''];
let profiloAccount = null;          // { id, nome, cognome, titolo } oppure null

const origineDi = (url) => { try { return new URL(url).origin; } catch (_) { return ''; } };
const strumentoCorrente = () => STRUMENTI.find((x) => x.id === strumentoAperto) || null;

async function leggiProfilo() {
  const { data } = await sb.auth.getSession();
  const u = data && data.session && data.session.user;
  if (!u) return null;
  const m = u.user_metadata || {};
  const nome = typeof m.nome === 'string' ? m.nome.trim() : '';
  const cognome = typeof m.cognome === 'string' ? m.cognome.trim() : '';
  const titolo = TITOLI_PROFILO.includes(m.titolo) ? m.titolo : 'Dr.';
  if (!nome || !cognome) return null;
  return { id: `op-${u.id.replace(/-/g, '').slice(0, 12)}`, nome, cognome, titolo };
}

const nomeCortese = (p) => (p.titolo ? `${p.titolo} ${p.cognome}` : `${p.nome} ${p.cognome}`);

function inviaAccesso() {
  const s = strumentoCorrente();
  const cornice = $('corniceStrumento');
  if (!s || !s.accessoStructuRad || !profiloAccount || !cornice.contentWindow) return;
  cornice.contentWindow.postMessage({ tipo: 'structurad:accesso', app: 'MRInsight', profilo: profiloAccount }, origineDi(s.url));
}

window.addEventListener('message', (e) => {
  const s = strumentoCorrente();
  const cornice = $('corniceStrumento');
  if (!s || !s.accessoStructuRad || !cornice || e.source !== cornice.contentWindow || e.origin !== origineDi(s.url)) return;
  if (e.data && e.data.tipo === 'esgar:pronto') inviaAccesso();
});

function mostraFormProfilo(apri, puoAnnullare = false) {
  const f = $('formProfiloStrumento');
  f.hidden = !apri;
  $('msgProfiloStrumento').hidden = true;
  $('btnAnnullaProfilo').hidden = !puoAnnullare;
  if (!apri) return;
  const p = profiloAccount;
  $('selTitoloProfilo').value = p ? p.titolo : 'Dr.';
  $('inNomeProfilo').value = p ? p.nome : '';
  $('inCognomeProfilo').value = p ? p.cognome : '';
  setTimeout(() => $('inNomeProfilo').focus(), 50);
}

function disegnaChi() {
  const s = strumentoCorrente();
  const visibile = !!(s && s.accessoStructuRad && profiloAccount && $('formProfiloStrumento').hidden);
  $('chiStrumento').hidden = !visibile;
  if (visibile) $('nomeStrumento').textContent = nomeCortese(profiloAccount);
}

/** Carica il tool nel riquadro; con l'accesso automatico solo quando c'è il profilo. */
function caricaCornice(s, forza = false) {
  const cornice = $('corniceStrumento');
  const pronto = !s.accessoStructuRad || !!profiloAccount;
  $('boxCorniceStrumento').hidden = !pronto;
  if (!pronto) return;
  if (forza || cornice.dataset.strumento !== s.id) {
    cornice.dataset.strumento = s.id;
    cornice.src = s.url;
  }
}

async function salvaProfilo(ev) {
  ev.preventDefault();
  const nome = $('inNomeProfilo').value.trim().replace(/\s+/g, ' ');
  const cognome = $('inCognomeProfilo').value.trim().replace(/\s+/g, ' ');
  const titolo = $('selTitoloProfilo').value;
  const msg = $('msgProfiloStrumento');
  if (!nome || !cognome) {
    msg.textContent = 'Scrivi nome e cognome.';
    msg.className = 'avviso fail'; msg.hidden = false;
    return;
  }
  const btn = $('btnSalvaProfilo');
  btn.disabled = true;
  try {
    const { error } = await sb.auth.updateUser({ data: { nome, cognome, titolo: TITOLI_PROFILO.includes(titolo) ? titolo : '' } });
    if (error) throw error;
    profiloAccount = await leggiProfilo();
    mostraFormProfilo(false);
    const s = strumentoCorrente();
    if (s) {
      const cornice = $('corniceStrumento');
      if (cornice.dataset.strumento === s.id && cornice.src) inviaAccesso();   // il tool è già aperto: aggiorno il nome
      caricaCornice(s);
    }
    disegnaChi();
    st.avvisa('Nome salvato');
  } catch (e) {
    msg.textContent = messaggioErrore(e);
    msg.className = 'avviso fail'; msg.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

/** All'uscita da MRInsight: il tool esce e il riquadro si svuota (anche un referto a metà). */
export function chiudiStrumentiPerUscita() {
  const cornice = document.getElementById('corniceStrumento');
  if (!cornice) return;
  const s = STRUMENTI.find((x) => x.id === cornice.dataset.strumento);
  try { if (s && cornice.contentWindow) cornice.contentWindow.postMessage({ tipo: 'structurad:esci' }, origineDi(s.url)); } catch (_) { /* niente */ }
  cornice.removeAttribute('src');
  delete cornice.dataset.strumento;
  profiloAccount = null;
  strumentoAperto = null;
  clearInterval(timerAttivitaStrumento);
}

function disegnaStrumenti() {
  const box = $('elencoStrumenti');
  if (!STRUMENTI.length) { box.replaceChildren(); return; }
  const titolo = el('div', 'referti-zona-nome', 'Strumenti');
  box.replaceChildren(titolo, ...STRUMENTI.map((s) => {
    const a = el('a', `albero-voce referti-voce strumento-voce${strumentoAperto === s.id ? ' attiva' : ''}`);
    a.href = `#/reports/strumento/${s.id}`;
    a.innerHTML = '<span class="albero-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></span>';
    a.appendChild(el('span', 'albero-titolo', s.nome));
    return a;
  }));
}

function chiudiStrumento() {
  strumentoAperto = null;
  clearInterval(timerAttivitaStrumento);
  $('strumentoAperto').hidden = true;
}

async function mostraStrumento(id) {
  const s = STRUMENTI.find((x) => x.id === id);
  if (!s) { vai(null); return; }
  $('refertoVuoto').hidden = true;
  $('refertoAperto').hidden = true;
  $('strumentoAperto').hidden = false;
  $('titoloStrumento').textContent = s.nome;
  $('descrStrumento').textContent = s.descr;
  $('lnkStrumentoNuova').href = s.url;
  const box = $('bricioleStrumento');
  box.replaceChildren();
  const z = zonaDa(s.zona);
  [['MRI reports', '#/reports'], ...(z ? [[z.nome, `#/progress/${z.id}/distretto`]] : []), [s.nome, null]].forEach(([t, h], i) => {
    if (i) box.appendChild(el('span', 'briciole-sep', '/'));
    if (h) { const a = el('a', '', t); a.href = h; box.appendChild(a); } else box.appendChild(el('span', '', t));
  });
  const cornice = $('corniceStrumento');
  strumentoAperto = id;
  if (s.accessoStructuRad) {
    try { profiloAccount = await leggiProfilo(); } catch (_) { profiloAccount = null; }
    if (strumentoAperto !== id) return;                  // nel frattempo si è andati altrove
    if (!profiloAccount) mostraFormProfilo(true);
    else if (!$('formProfiloStrumento').hidden && $('btnAnnullaProfilo').hidden) mostraFormProfilo(false);
  } else {
    mostraFormProfilo(false);
  }
  caricaCornice(s);
  disegnaChi();
  // il lavoro dentro il riquadro non arriva alla pagina: finché il riquadro ha il fuoco conta come attività
  clearInterval(timerAttivitaStrumento);
  timerAttivitaStrumento = setInterval(() => {
    if (document.activeElement === cornice && document.visibilityState === 'visible') inattivita.registraAttivita();
  }, 10000);
  disegnaStrumenti();
  disegnaElenco();
}

function disegnaElenco() {
  const box = $('elencoReferti');
  const blocchi = [];
  for (const z of ZONE) {
    const esami = st.esami.filter((e) => e.zona === z.id);
    if (!esami.length) continue;
    const g = el('div', 'referti-zona');
    g.appendChild(el('div', 'referti-zona-nome', z.nome));
    for (const e of esami) {
      const riga = el('div', 'albero-voce referti-esame');
      const nome = el('span', 'albero-link referti-esame-nome', e.title);
      const piu = el('button', 'albero-azione');
      piu.type = 'button';
      piu.title = `Nuovo pre-referto per ${e.title}`;
      piu.setAttribute('aria-label', piu.title);
      piu.innerHTML = ICONE.piu;
      piu.addEventListener('click', () => nuovo(e));
      const az = el('span', 'albero-azioni referti-azioni');
      az.appendChild(piu);
      riga.append(nome, az);
      g.appendChild(riga);
      for (const r of st.referti.filter((x) => x.exam_id === e.id)) {
        const a = el('a', `albero-voce referti-voce${st.aperto && st.aperto.id === r.id ? ' attiva' : ''}`);
        a.href = `#/reports/${r.id}`;
        a.innerHTML = `<span class="albero-ico">${ICONE.referto}</span>`;
        a.appendChild(el('span', 'albero-titolo', r.title || 'Pre-referto'));
        g.appendChild(a);
      }
    }
    blocchi.push(g);
  }
  box.replaceChildren(...blocchi);
  $('refertiVuoti').hidden = st.esami.length > 0;
}

async function caricaElenco() {
  [st.esami, st.referti] = await Promise.all([db.elencoEsami(), db.elencoReferti()]);
  disegnaElenco();
}

async function nuovo(esame) {
  try {
    const sort = st.referti.filter((r) => r.exam_id === esame.id).length;
    const content = normalizza({ blocks: [bloccoVuoto('sezione'), bloccoVuoto('scelta')] });
    content.blocks[0].titolo = 'Reperti';
    content.blocks[1].etichetta = 'Primo campo';
    content.blocks[1].opzioni = [{ nome: 'Normale', frase: 'Reperto nei limiti della norma.' }];
    const r = await db.creaReferto({ examId: esame.id, title: `Pre-referto ${esame.title}`, sort, content });
    st.referti.push(r);
    st.modo = 'modifica';
    vai(r.id);
  } catch (e) {
    st.avvisa(messaggioErrore(e), 'fail');
  }
}

// ───────────────────────── compilazione ─────────────────────────

function aggiornaTesto() {
  if (!st.aperto) return;
  const testo = componi(st.aperto.modello, st.valori);
  const pre = $('testoReferto');
  pre.textContent = testo || 'Il testo compare qui mentre compili i campi.';
  pre.classList.toggle('vuoto', !testo);
}

function etichettaCampo(testo) { return el('div', 'campo-etichetta', testo || 'Campo senza nome'); }

function disegnaCompilazione() {
  const box = $('campiReferto');
  const { modello } = st.aperto;
  const nodi = [];
  for (const b of modello.blocks) {
    if (b.type === 'sezione') { nodi.push(el('h3', 'campo-sezione', b.titolo || 'Sezione')); continue; }
    if (b.type === 'frase') { if (b.testo.trim()) nodi.push(el('p', 'campo-fisso', b.testo)); continue; }
    const c = el('div', `campo campo-${b.type}`);
    if (b.type === 'scelta') {
      c.appendChild(etichettaCampo(b.etichetta));
      const opz = el('div', 'campo-opzioni');
      b.opzioni.forEach((o, i) => {
        const btn = el('button', 'opzione', o.nome || `Opzione ${i + 1}`);
        btn.type = 'button';
        const attiva = () => (st.valori[b.id] || []).includes(i);
        btn.setAttribute('aria-pressed', String(attiva()));
        btn.title = o.frase || '(nessuna frase)';
        btn.addEventListener('click', () => {
          const sel = new Set(st.valori[b.id] || []);
          if (b.multipla) { if (sel.has(i)) sel.delete(i); else sel.add(i); } else if (sel.has(i)) sel.clear(); else { sel.clear(); sel.add(i); }
          st.valori[b.id] = [...sel].sort((x, y) => x - y);
          opz.querySelectorAll('.opzione').forEach((x, k) => x.setAttribute('aria-pressed', String(st.valori[b.id].includes(k))));
          aggiornaTesto();
        });
        opz.appendChild(btn);
      });
      c.appendChild(opz);
    }
    if (b.type === 'numero') {
      c.appendChild(etichettaCampo(b.etichetta));
      const r = el('div', 'campo-misura');
      const inp = el('input');
      inp.type = 'text';
      inp.inputMode = 'decimal';
      inp.value = st.valori[b.id] || '';
      inp.placeholder = '—';
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/[^0-9.,]/g, ''); st.valori[b.id] = inp.value; aggiornaTesto(); });
      r.append(inp, el('span', 'campo-unita', b.unita || ''));
      c.appendChild(r);
    }
    if (b.type === 'sino') {
      const lab = el('label', 'campo-sino');
      const inp = el('input');
      inp.type = 'checkbox';
      inp.checked = !!st.valori[b.id];
      inp.addEventListener('change', () => { st.valori[b.id] = inp.checked; aggiornaTesto(); });
      lab.append(inp, el('span', 'interruttore'), el('span', 'campo-etichetta', b.etichetta || 'Campo senza nome'));
      c.appendChild(lab);
    }
    if (b.type === 'testo') {
      c.appendChild(etichettaCampo(b.etichetta));
      const inp = el(b.righe ? 'textarea' : 'input');
      if (!b.righe) inp.type = 'text';
      else inp.rows = 3;
      inp.value = st.valori[b.id] || '';
      inp.addEventListener('input', () => { st.valori[b.id] = inp.value; aggiornaTesto(); });
      c.appendChild(inp);
    }
    nodi.push(c);
  }
  if (!nodi.length) nodi.push(el('p', 'hint', 'Il modello è vuoto: passa a «Modifica modello» per aggiungere i campi.'));
  box.replaceChildren(...nodi);
  aggiornaTesto();
}

// ───────────────────────── modifica del modello ─────────────────────────

function campoInput(etichetta, valore, onInput, { area = false, segnaposto = '', righe = 2 } = {}) {
  const l = el('label', 'mod-campo');
  l.appendChild(el('span', 'mod-lab', etichetta));
  const i = el(area ? 'textarea' : 'input');
  if (area) i.rows = righe; else i.type = 'text';
  i.value = valore || '';
  i.placeholder = segnaposto;
  i.addEventListener('input', () => { onInput(i.value); segnaModifica(); });
  l.appendChild(i);
  return l;
}

function disegnaEditor() {
  const box = $('editorModello');
  const { modello } = st.aperto;
  const blocchi = modello.blocks;
  const sposta = (i, d) => { const j = i + d; if (j < 0 || j >= blocchi.length) return; [blocchi[i], blocchi[j]] = [blocchi[j], blocchi[i]]; segnaModifica(); disegnaEditor(); };

  box.replaceChildren(...blocchi.map((b, i) => {
    const card = el('div', `mod-blocco mod-${b.type}`);
    const testa = el('div', 'mod-testa');
    testa.appendChild(el('span', 'mod-tipo', TIPI_CAMPO[b.type].nome));
    const azioni = el('span', 'mod-azioni');
    for (const [ico, titolo, fn] of [
      ['su', 'Sposta su', () => sposta(i, -1)],
      ['giu', 'Sposta giù', () => sposta(i, 1)],
      ['copia', 'Duplica', () => { const c = JSON.parse(JSON.stringify(b)); c.id = bloccoVuoto(b.type).id; blocchi.splice(i + 1, 0, c); segnaModifica(); disegnaEditor(); }],
      ['cestino', 'Elimina', () => { blocchi.splice(i, 1); delete st.valori[b.id]; segnaModifica(); disegnaEditor(); }],
    ]) {
      const btn = el('button', `mod-azione${ico === 'cestino' ? ' pericolo' : ''}`);
      btn.type = 'button';
      btn.title = titolo;
      btn.setAttribute('aria-label', titolo);
      btn.innerHTML = ICONE[ico];
      btn.addEventListener('click', fn);
      azioni.appendChild(btn);
    }
    testa.appendChild(azioni);
    card.appendChild(testa);

    const corpo = el('div', 'mod-corpo');
    if (b.type === 'sezione') corpo.appendChild(campoInput('Titolo della sezione nel referto', b.titolo, (v) => { b.titolo = v; }, { segnaposto: 'Cuffia dei rotatori' }));
    if (b.type === 'frase') corpo.appendChild(campoInput('Testo fisso', b.testo, (v) => { b.testo = v; }, { area: true }));
    if (b.type !== 'sezione' && b.type !== 'frase') corpo.appendChild(campoInput('Etichetta del campo', b.etichetta, (v) => { b.etichetta = v; }, { segnaposto: 'Sovraspinato' }));
    if (b.type === 'scelta') {
      const tab = el('div', 'mod-opzioni');
      const ridisegna = () => { tab.replaceChildren(...b.opzioni.map((o, k) => rigaOpzione(b, o, k, ridisegna))); };
      ridisegna();
      corpo.appendChild(tab);
      const piedi = el('div', 'mod-piedi');
      const agg = el('button', 'btn', '+ Opzione');
      agg.type = 'button';
      agg.addEventListener('click', () => { b.opzioni.push({ nome: '', frase: '' }); segnaModifica(); ridisegna(); });
      const multi = el('label', 'mod-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = b.multipla;
      cb.addEventListener('change', () => { b.multipla = cb.checked; segnaModifica(); });
      multi.append(cb, document.createTextNode(' scelta multipla'));
      piedi.append(agg, multi);
      corpo.appendChild(piedi);
    }
    if (b.type === 'numero') {
      const r = el('div', 'mod-riga');
      r.append(campoInput('Unità', b.unita, (v) => { b.unita = v; }, { segnaposto: 'mm' }), campoInput('Frase ({valore} = numero)', b.frase, (v) => { b.frase = v; }, { segnaposto: 'La lesione misura {valore} mm.' }));
      corpo.appendChild(r);
    }
    if (b.type === 'sino') {
      corpo.append(campoInput('Frase se SÌ', b.seSi, (v) => { b.seSi = v; }, { area: true }), campoInput('Frase se NO (può restare vuota)', b.seNo, (v) => { b.seNo = v; }, { area: true }));
      const l = el('label', 'mod-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = b.predefinito;
      cb.addEventListener('change', () => { b.predefinito = cb.checked; segnaModifica(); });
      l.append(cb, document.createTextNode(' attivo all\'apertura'));
      corpo.appendChild(l);
    }
    if (b.type === 'testo') {
      corpo.appendChild(campoInput('Frase ({valore} = testo scritto)', b.frase, (v) => { b.frase = v; }, { segnaposto: '{valore}' }));
      const l = el('label', 'mod-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = b.righe;
      cb.addEventListener('change', () => { b.righe = cb.checked; segnaModifica(); });
      l.append(cb, document.createTextNode(' più righe'));
      corpo.appendChild(l);
    }
    card.appendChild(corpo);
    return card;
  }));
}

function rigaOpzione(b, o, k, ridisegna) {
  const r = el('div', 'mod-opzione');
  const pred = el('input');
  pred.type = 'radio';
  pred.name = `pred-${b.id}`;
  pred.checked = b.predefinita === k;
  pred.title = 'Scelta predefinita all\'apertura';
  pred.addEventListener('click', () => { b.predefinita = b.predefinita === k ? -1 : k; pred.checked = b.predefinita === k; segnaModifica(); });
  const nome = el('input'); nome.type = 'text'; nome.value = o.nome; nome.placeholder = 'Nome (es. Tendinosi)';
  nome.addEventListener('input', () => { o.nome = nome.value; segnaModifica(); });
  const frase = el('textarea'); frase.rows = 2; frase.value = o.frase; frase.placeholder = 'Frase che entra nel referto';
  frase.addEventListener('input', () => { o.frase = frase.value; segnaModifica(); });
  const via = el('button', 'mod-azione pericolo'); via.type = 'button'; via.title = 'Elimina opzione'; via.innerHTML = ICONE.cestino;
  via.addEventListener('click', () => {
    if (b.opzioni.length <= 1) return;
    b.opzioni.splice(k, 1);
    if (b.predefinita === k) b.predefinita = -1; else if (b.predefinita > k) b.predefinita -= 1;
    delete st.valori[b.id];
    segnaModifica();
    ridisegna();
  });
  r.append(pred, nome, frase, via);
  return r;
}

function disegnaAggiungi() {
  $('aggiungiCampi').replaceChildren(...Object.entries(TIPI_CAMPO).map(([k, v]) => {
    const b = el('button', 'btn aggiungi-campo');
    b.type = 'button';
    b.innerHTML = ICONE.piu;
    b.appendChild(document.createTextNode(v.nome));
    b.title = v.descr;
    b.addEventListener('click', () => {
      const nuovo = bloccoVuoto(k);
      st.aperto.modello.blocks.push(nuovo);
      segnaModifica();
      disegnaEditor();
      const ultimo = $('editorModello').lastElementChild;
      if (ultimo) { ultimo.scrollIntoView({ behavior: 'smooth', block: 'center' }); const i = ultimo.querySelector('input, textarea'); if (i) i.focus({ preventScroll: true }); }
    });
    return b;
  }));
}

// ───────────────────────── modo e apertura ─────────────────────────

function impostaModo(modo) {
  st.modo = modo;
  $('modoReferto').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.modo === modo));
  $('compilaReferto').hidden = modo !== 'compila';
  $('modificaReferto').hidden = modo !== 'modifica';
  const titolo = $('titoloReferto');
  titolo.contentEditable = modo === 'modifica' ? 'true' : 'false';
  if (modo === 'compila') {
    // i campi tolti o aggiunti nel modello: i valori si riallineano senza perdere quelli compilati
    const base = valoriIniziali(st.aperto.modello);
    for (const k of Object.keys(base)) if (k in st.valori) base[k] = st.valori[k];
    st.valori = base;
    st.cacheValori.set(st.aperto.id, st.valori);
    disegnaCompilazione();
  } else {
    disegnaEditor();
  }
}

function briciole() {
  const box = $('bricioleReferto');
  box.replaceChildren();
  const esame = st.esami.find((e) => e.id === st.aperto.exam_id);
  const z = esame && zonaDa(esame.zona);
  const pezzi = [['MRI reports', '#/reports']];
  if (z) pezzi.push([z.nome, `#/progress/${z.id}/distretto`]);
  if (esame) pezzi.push([esame.title, `#/progress/${esame.zona}/${esame.id}`]);
  pezzi.forEach(([t, h], i) => {
    if (i) box.appendChild(el('span', 'briciole-sep', '/'));
    const a = el('a', '', t); a.href = h; box.appendChild(a);
  });
}

async function apri(id) {
  await salvaRefertoInSospeso();
  if (st.aperto && st.aperto.id === id) { disegnaElenco(); return; }
  st.aperto = null;
  $('refertoVuoto').hidden = true;
  $('refertoAperto').hidden = false;
  $('refertoAperto').classList.add('in-caricamento');
  try {
    const p = await db.leggiPagina(id);
    if (!p) { st.avvisa('Pre-referto non trovato', 'fail'); vai(null); return; }
    const r = st.referti.find((x) => x.id === id);
    st.aperto = { id: p.id, exam_id: r ? r.exam_id : null, title: p.title, modello: normalizza(p.content) };
    if (!st.aperto.exam_id) { const tutti = await db.elencoReferti(); const x = tutti.find((y) => y.id === id); st.aperto.exam_id = x && x.exam_id; }
    st.valori = st.cacheValori.get(id) || valoriIniziali(st.aperto.modello);
    st.cacheValori.set(id, st.valori);
    st.sporco = false;
    $('titoloReferto').textContent = p.title;
    stato(`Modello salvato · ${new Date(p.updated_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, 'ok');
    briciole();
    impostaModo(st.modo);
  } catch (e) {
    st.avvisa(messaggioErrore(e), 'fail');
  } finally {
    $('refertoAperto').classList.remove('in-caricamento');
  }
  disegnaElenco();
}

function prepara() {
  st.preparato = true;
  $('formProfiloStrumento').addEventListener('submit', salvaProfilo);
  $('btnNomeStrumento').addEventListener('click', () => { mostraFormProfilo(true, true); disegnaChi(); });
  $('btnAnnullaProfilo').addEventListener('click', () => { mostraFormProfilo(false); disegnaChi(); });
  $('modoReferto').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && st.aperto) impostaModo(b.dataset.modo); });
  $('btnCopiaReferto').addEventListener('click', async () => {
    const t = componi(st.aperto.modello, st.valori);
    if (!t) { st.avvisa('Il referto è vuoto', 'fail'); return; }
    try { await copiaTesto(t); st.avvisa('Referto copiato: incollalo nel PACS'); } catch (_) { st.avvisa('Copia non riuscita', 'fail'); }
  });
  $('btnAzzeraReferto').addEventListener('click', () => {
    st.valori = valoriIniziali(st.aperto.modello);
    st.cacheValori.set(st.aperto.id, st.valori);
    disegnaCompilazione();
  });
  $('btnEliminaReferto').addEventListener('click', async () => {
    if (!st.aperto) return;
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Eliminare il pre-referto «${st.aperto.title}»? Non si può annullare.`)) return;
    try {
      st.sporco = false; clearTimeout(st.timer);
      await db.eliminaPagina(st.aperto.id);
      st.referti = st.referti.filter((r) => r.id !== st.aperto.id);
      st.cacheValori.delete(st.aperto.id);
      st.aperto = null;
      st.avvisa('Pre-referto eliminato');
      vai(null);
    } catch (e) { st.avvisa(messaggioErrore(e), 'fail'); }
  });
  const titolo = $('titoloReferto');
  titolo.addEventListener('input', () => { if (st.modo === 'modifica') segnaModifica(); });
  titolo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); titolo.blur(); } });
  titolo.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s+/g, ' ')); });
  disegnaAggiungi();
}

export async function apriReports({ toast }) {
  st.avvisa = toast;
  if (!st.preparato) prepara();
  disegnaStrumenti();
  const idStrumento = strumentoDaHash();
  if (idStrumento) {
    await salvaRefertoInSospeso();
    st.aperto = null;
    mostraStrumento(idStrumento);
    caricaElenco().then(disegnaElenco).catch(() => {});
    return;
  }
  chiudiStrumento();
  try {
    await caricaElenco();
  } catch (e) {
    toast(messaggioErrore(e), 'fail');
    return;
  }
  disegnaStrumenti();
  const id = idDaHash();
  if (id) { await apri(id); return; }
  await salvaRefertoInSospeso();
  st.aperto = null;
  $('refertoAperto').hidden = true;
  $('refertoVuoto').hidden = false;
  disegnaElenco();
}
