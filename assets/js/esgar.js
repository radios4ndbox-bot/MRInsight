// Accesso StructuRad per il tool ESGAR (RM retto), pubblicato su rm.structurad.it/retto/.
//
// Il tool sta sulla stessa origine di MRInsight: MRInsight gli lascia nel browser
// (localStorage, chiave del tool) una sessione con il profilo dell'account, così il
// tool si apre già con il nome di chi referta, anche in una finestra nuova.
// - si scrive quando si entra in MRInsight (password + secondo fattore) e quando si salva il nome;
// - scade dopo 1 ora senza attività, al massimo dopo 12 ore; l'attività in MRInsight e nel tool la rinnova;
// - si toglie quando si esce da MRInsight (anche per inattività o da un altro dispositivo).
// Il profilo (titolo, nome, cognome) sta nei metadati dell'utente Supabase.
// La sessione non dà diritti sui dati: la protezione dei dati resta la RLS di Supabase.

import { sb } from './sb.js';

const CHIAVE = 'structurad.esgar.sessione';
const ORA = 60 * 60 * 1000;
const MAX = 12 * ORA;
const EVENTI = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
export const TITOLI = ['Dr.', 'Dr.ssa', ''];

let ultimoRinnovo = 0;
let ascolto = false;
let profiloCache = null;

/** Il profilo dell'ultima apertura (per decidere al clic se serve prima il modulo del nome). */
export const profiloNoto = () => profiloCache;

/** Profilo per il tool dai metadati dell'utente, oppure null se manca nome o cognome. */
export function profiloDa(user) {
  if (!user || !user.id) return null;
  const m = user.user_metadata || {};
  const nome = typeof m.nome === 'string' ? m.nome.trim().slice(0, 40) : '';
  const cognome = typeof m.cognome === 'string' ? m.cognome.trim().slice(0, 40) : '';
  if (!nome || !cognome) return null;
  const titolo = TITOLI.includes(m.titolo) ? m.titolo : 'Dr.';
  return { id: `op-${user.id.replace(/-/g, '').slice(0, 12)}`, nome, cognome, titolo };
}

export async function profiloAccount() {
  const { data } = await sb.auth.getSession();
  return profiloDa(data && data.session && data.session.user);
}

export const nomeCortese = (p) => (p.titolo ? `${p.titolo} ${p.cognome}` : `${p.nome} ${p.cognome}`);

function leggi() {
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE) || 'null');
    return s && s.fonte === 'structurad' && s.profilo ? s : null;
  } catch (_) { return null; }
}

function rinnova() {
  const t = Date.now();
  if (t - ultimoRinnovo < 30000) return;
  ultimoRinnovo = t;
  const s = leggi();
  if (!s) return;
  s.scade = Math.min(s.dal + MAX, t + ORA);
  try { localStorage.setItem(CHIAVE, JSON.stringify(s)); } catch (_) { /* niente */ }
}

/** Scrive (o aggiorna) la sessione del tool per l'account entrato. Restituisce il profilo o null. */
export async function apriSessioneEsgar() {
  let p = null;
  try { p = await profiloAccount(); } catch (_) { p = null; }
  profiloCache = p;
  if (!p) { chiudiSessioneEsgar(); return null; }
  const t = Date.now();
  const prima = leggi();
  // stessa persona: si tiene l'inizio, così il massimo di 12 ore vale davvero
  const dal = prima && prima.profilo.id === p.id && prima.scade > t ? prima.dal : t;
  const s = { profilo: p, dispositivo: 'MRInsight', codice: '', fonte: 'structurad', dal, scade: Math.min(dal + MAX, t + ORA) };
  try { localStorage.setItem(CHIAVE, JSON.stringify(s)); } catch (_) { /* niente */ }
  ultimoRinnovo = t;
  if (!ascolto) {
    ascolto = true;
    EVENTI.forEach((ev) => window.addEventListener(ev, rinnova, { passive: true, capture: true }));
  }
  return p;
}

/** All'uscita da MRInsight: il tool, in ogni finestra, esce anche lui. */
export function chiudiSessioneEsgar() {
  profiloCache = null;
  if (ascolto) {
    ascolto = false;
    EVENTI.forEach((ev) => window.removeEventListener(ev, rinnova, { capture: true }));
  }
  if (leggi()) { try { localStorage.removeItem(CHIAVE); } catch (_) { /* niente */ } }
}
