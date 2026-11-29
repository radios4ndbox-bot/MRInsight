// MRInsight — accesso con QR: il PC mostra il QR, il telefono registrato come chiave lo approva.
// Il lavoro delicato (creare la sessione del PC) lo fa l'Edge Function «accesso-qr», lato server.

import { sb, urlFunzione, modoChiave, STORAGE_KEY, FLAG_CHIAVE } from './sb.js';
import { SUPABASE_PUBLISHABLE_KEY as SUPABASE_PUBLISHABLE_KEY_ATTIVA } from './config.js';

const INTERVALLO_MS = 2000;
const MAX_RINNOVI = 5; // dopo 5 QR scaduti di fila serve un clic (niente richieste infinite da un PC dimenticato)

class ErroreFunzione extends Error {
  constructor(stato, messaggio) { super(messaggio); this.stato = stato; }
}

async function chiama(azione, dati = {}, token = null) {
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY_ATTIVA };
  if (token) headers.Authorization = `Bearer ${token}`;
  let r;
  try {
    r = await fetch(urlFunzione('accesso-qr'), { method: 'POST', headers, body: JSON.stringify({ azione, ...dati }), credentials: 'omit', cache: 'no-store' });
  } catch (_) {
    throw new ErroreFunzione(0, 'Accesso con QR non disponibile: rete bloccata, oppure la funzione «accesso-qr» non è ancora pubblicata in Supabase. Usa «Altri metodi».');
  }
  let corpo = {};
  try { corpo = await r.json(); } catch (_) { corpo = {}; }
  if (r.status === 404 && !corpo.errore) throw new ErroreFunzione(404, 'Funzione «accesso-qr» non trovata: va pubblicata in Supabase (vedi README).');
  if (!r.ok) throw new ErroreFunzione(r.status, corpo.errore || `errore ${r.status}`);
  return corpo;
}

async function tokenCorrente() {
  const { data } = await sb.auth.getSession();
  return data.session ? data.session.access_token : null;
}

/** Descrizione breve del browser, mostrata sul telefono prima di approvare. */
function descriviBrowser() {
  const ua = navigator.userAgent;
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const so = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) && !/Mobile/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return so ? `${b} su ${so}` : b;
}

// ───────────────────────── PC: QR e attesa ─────────────────────────

let giro = null; // stato del QR in corso

function disegnaQr(img, testo) {
  const qr = window.qrcode(0, 'M');
  qr.addData(testo);
  qr.make();
  img.src = qr.createDataURL(6, 2);
}

/**
 * Mostra il QR nel pannello di login e attende l'approvazione dal telefono.
 * ui: { img, attesa, codice, stato, nuovo }, onEntrato(): chiamata a sessione pronta.
 */
export function avviaQr(ui, onEntrato) {
  fermaQr();
  const mio = { attivo: true, rinnovi: 0, timer: null };
  giro = mio;

  const stato = (t, tipo = '') => { ui.stato.textContent = t; ui.stato.className = `qr-stato ${tipo}`.trim(); };

  async function nuovo() {
    if (!mio.attivo) return;
    ui.nuovo.hidden = true;
    ui.img.hidden = true;
    ui.attesa.hidden = false;
    ui.attesa.textContent = 'Preparazione…';
    ui.codice.textContent = '··';
    stato('');
    try {
      const r = await chiama('crea', { info: descriviBrowser() });
      if (!mio.attivo) return;
      mio.richiesta = r;
      const url = `${location.origin}${location.pathname}#/approva/${r.id}`;
      disegnaQr(ui.img, url);
      ui.img.hidden = false;
      ui.attesa.hidden = true;
      ui.codice.textContent = r.codice;
      stato('In attesa dell\'approvazione dal telefono…');
      mio.timer = setTimeout(controlla, INTERVALLO_MS);
    } catch (e) {
      ui.attesa.textContent = 'QR non disponibile';
      stato(e.message, 'fail');
      ui.nuovo.hidden = false;
    }
  }

  async function controlla() {
    if (!mio.attivo || !mio.richiesta) return;
    const { id, segreto } = mio.richiesta;
    try {
      const r = await chiama('stato', { id, segreto });
      if (!mio.attivo) return;
      if (r.stato === 'approvata') {
        stato('Approvato: accesso in corso…', 'ok');
        await entra(r, id, segreto);
        return;
      }
      if (r.stato === 'scaduta') {
        mio.rinnovi += 1;
        if (mio.rinnovi >= MAX_RINNOVI) {
          ui.img.hidden = true; ui.attesa.hidden = false; ui.attesa.textContent = 'QR scaduto';
          stato('Il QR è scaduto.');
          ui.nuovo.hidden = false;
          return;
        }
        nuovo();
        return;
      }
      if (r.stato === 'rifiutata') {
        ui.img.hidden = true; ui.attesa.hidden = false; ui.attesa.textContent = 'Rifiutato';
        stato('Accesso rifiutato dal telefono.', 'fail');
        ui.nuovo.hidden = false;
        return;
      }
      mio.timer = setTimeout(controlla, INTERVALLO_MS);
    } catch (e) {
      if (!mio.attivo) return;
      stato(`${e.message} · riprovo…`, 'fail');
      mio.timer = setTimeout(controlla, INTERVALLO_MS * 2);
    }
  }

  async function entra(r, id, segreto) {
    let { data, error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
    if (error && r.tipo && r.tipo !== 'email') ({ data, error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: r.tipo }));
    if (error || !data.session) {
      stato(`Accesso non riuscito: ${error ? error.message : 'nessuna sessione'}`, 'fail');
      ui.nuovo.hidden = false;
      return;
    }
    try {
      await chiama('conferma', { id, segreto }, data.session.access_token);
    } catch (e) {
      await sb.auth.signOut({ scope: 'local' });
      sessionStorage.clear();
      stato(`Accesso non confermato: ${e.message}`, 'fail');
      ui.nuovo.hidden = false;
      return;
    }
    fermaQr();
    onEntrato();
  }

  ui.nuovo.onclick = () => { mio.rinnovi = 0; nuovo(); };
  nuovo();
}

export function fermaQr() {
  if (!giro) return;
  giro.attivo = false;
  clearTimeout(giro.timer);
  giro = null;
}

// ───────────────────────── telefono: approvazione ─────────────────────────

export async function leggiRichiesta(id) {
  return chiama('leggi', { id }, await tokenCorrente());
}

export async function decidi(id, approva) {
  return chiama(approva ? 'approva' : 'rifiuta', { id }, await tokenCorrente());
}

// ───────────────────────── telefono: registrazione come chiave ─────────────────────────

function sessionIdCorrente(session) {
  try { return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id; } catch (_) { return null; }
}

export { modoChiave };

/** Registra il browser in uso come chiave e sposta la sessione in localStorage. */
export async function registraChiave(nome) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nessuna sessione attiva.');
  const sid = sessionIdCorrente(data.session);
  if (!sid) throw new Error('Sessione senza identificativo.');
  const { error } = await sb.from('dispositivi').insert({ session_id: sid, nome: nome || 'Telefono' });
  if (error) throw error;
  const salvata = sessionStorage.getItem(STORAGE_KEY);
  if (salvata) localStorage.setItem(STORAGE_KEY, salvata);
  localStorage.setItem(FLAG_CHIAVE, '1');
  sessionStorage.removeItem(STORAGE_KEY);
}

export async function sessioneQuestoDispositivo() {
  const { data } = await sb.auth.getSession();
  return data.session ? sessionIdCorrente(data.session) : null;
}

export async function elencoChiavi() {
  const { data, error } = await sb.from('dispositivi').select('id, nome, session_id, creato, ultimo_uso, revocato').order('creato', { ascending: false });
  if (error) throw error;
  return data;
}

export async function revocaChiave(id) {
  const { error } = await sb.from('dispositivi').update({ revocato: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function elencoPc() {
  const { data, error } = await sb.from('sessioni_approvate').select('session_id, info, creato, scade').gt('scade', new Date().toISOString()).order('creato', { ascending: false });
  if (error) throw error;
  return data;
}

export async function chiudiPc(sessionId) {
  const { error } = await sb.from('sessioni_approvate').delete().eq('session_id', sessionId);
  if (error) throw error;
}

/** true se la sessione corrente può leggere i dati (aal2 oppure PC approvato). */
export async function accessoForte() {
  const { data, error } = await sb.rpc('accesso_forte');
  if (error) return false;
  return data === true;
}
