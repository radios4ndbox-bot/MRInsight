// Client Supabase unico per tutta l'app.
//
// Accesso unificato StructuRad: MRInsight (rm.structurad.it), CTomos (tc.structurad.it) e i tool
// dentro di loro usano la stessa sessione, salvata in cookie del dominio .structurad.it.
// Entri in un hub e sei dentro anche negli altri; «Esci» dal profilo esce da tutti.
//   PC: cookie di sessione, spariscono chiudendo il browser (PC di reparto condivisi).
//   Telefono registrato come chiave: cookie persistenti, resta collegato per approvare i QR.
// Fuori da structurad.it (server locale, github.io) vale il comportamento di prima:
// sessionStorage sul PC, localStorage sul telefono chiave, solo per quell'indirizzo.
//
// I cookie viaggiano anche verso GitHub Pages con ogni richiesta ai siti StructuRad:
// è lo stesso server che pubblica il codice delle app, quindi non si aggiunge nessun terzo.

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

export const configurato = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const STORAGE_KEY = 'structurad-auth';
const FLAG_CHIAVE = 'structurad-chiave';
// nomi usati prima dell'accesso unificato (una sessione per hub)
const VECCHIE = [['mrinsight-auth', 'mrinsight.chiave'], ['ctomos-auth', 'ctomos.chiave']];

const DOMINIO = /(^|\.)structurad\.it$/.test(location.hostname) && location.protocol === 'https:' ? 'structurad.it' : null;
/** true se la sessione è condivisa fra gli hub (siti pubblicati su structurad.it). */
export const condiviso = Boolean(DOMINIO);

// ───────────────────────── cookie del dominio, a pezzi ─────────────────────────

const PEZZO = 3000;                       // un cookie regge ~4 KB: la sessione si divide in pezzi
const MAX_PEZZI = 12;
const UN_ANNO = 400 * 24 * 3600;          // massimo accettato dai browser

function cookie() {
  const c = {};
  for (const p of document.cookie.split(';')) {
    const i = p.indexOf('=');
    if (i > 0) c[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  return c;
}

function scriviCookie(nome, valore, persistente) {
  const durata = valore === '' ? '; Max-Age=0' : persistente ? `; Max-Age=${UN_ANNO}` : '';
  document.cookie = `${nome}=${valore}; Domain=${DOMINIO}; Path=/; Secure; SameSite=Lax${durata}`;
}

const chiaveAttiva = () => cookie()[FLAG_CHIAVE] === '1';

const archivioCookie = {
  getItem(k) {
    const c = cookie();
    let s = '';
    for (let i = 0; i < MAX_PEZZI && c[`${k}.${i}`] != null; i++) s += c[`${k}.${i}`];
    try { return s ? decodeURIComponent(s) : null; } catch (_) { return null; }
  },
  setItem(k, v) {
    const testo = encodeURIComponent(v);
    const n = Math.ceil(testo.length / PEZZO);
    const persistente = chiaveAttiva();
    for (let i = 0; i < n; i++) scriviCookie(`${k}.${i}`, testo.slice(i * PEZZO, (i + 1) * PEZZO), persistente);
    const c = cookie();
    for (let i = n; i < MAX_PEZZI; i++) if (c[`${k}.${i}`] != null) scriviCookie(`${k}.${i}`, '', false);
  },
  removeItem(k) {
    const c = cookie();
    for (let i = 0; i < MAX_PEZZI; i++) if (c[`${k}.${i}`] != null) scriviCookie(`${k}.${i}`, '', false);
  },
};

// passaggio dalla sessione del singolo hub a quella condivisa (una volta sola)
if (DOMINIO) {
  try {
    for (const [chiave, flag] of VECCHIE) {
      const telefono = localStorage.getItem(flag) === '1';
      const vecchia = telefono ? localStorage.getItem(chiave) : sessionStorage.getItem(chiave);
      if (vecchia && !archivioCookie.getItem(STORAGE_KEY)) {
        if (telefono) scriviCookie(FLAG_CHIAVE, '1', true);
        archivioCookie.setItem(STORAGE_KEY, vecchia);
      }
      localStorage.removeItem(chiave); localStorage.removeItem(flag); sessionStorage.removeItem(chiave);
    }
  } catch (_) { /* niente */ }
}

/** true se questo browser è il telefono registrato come chiave. */
export const modoChiave = (() => {
  try { return DOMINIO ? chiaveAttiva() : localStorage.getItem(FLAG_CHIAVE) === '1'; } catch (_) { return false; }
})();

function archivio() {
  if (DOMINIO) return archivioCookie;
  return modoChiave ? window.localStorage : window.sessionStorage;
}

/** Indirizzo di un'Edge Function del progetto. */
export const urlFunzione = (nome) => `${SUPABASE_URL}/functions/v1/${nome}`;

export const sb = configurato
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storage: archivio(),
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  })
  : null;

/** true se nel browser c'è una sessione salvata (anche aperta da un altro hub). */
export function sessioneSalvata() {
  try { return Boolean(archivio().getItem(STORAGE_KEY)); } catch (_) { return false; }
}

/** Il browser in uso diventa la chiave: la sessione resta anche chiudendo il browser. */
export function rendiChiave() {
  const salvata = archivio().getItem(STORAGE_KEY);
  if (DOMINIO) {
    scriviCookie(FLAG_CHIAVE, '1', true);
    if (salvata) archivioCookie.setItem(STORAGE_KEY, salvata);   // riscritta come persistente
    return;
  }
  if (salvata) localStorage.setItem(STORAGE_KEY, salvata);
  localStorage.setItem(FLAG_CHIAVE, '1');
  sessionStorage.removeItem(STORAGE_KEY);
}

/** Cancella dal browser ogni traccia dell'accesso (di tutti gli hub). */
export function pulisciAccesso() {
  try {
    if (DOMINIO) {
      for (const k of [STORAGE_KEY, `${STORAGE_KEY}-code-verifier`, `${STORAGE_KEY}-user`]) archivioCookie.removeItem(k);
      scriviCookie(FLAG_CHIAVE, '', false);
    }
    for (const k of [STORAGE_KEY, `${STORAGE_KEY}-code-verifier`, `${STORAGE_KEY}-user`, FLAG_CHIAVE]) {
      localStorage.removeItem(k); sessionStorage.removeItem(k);
    }
  } catch (_) { /* niente */ }
}

/** Messaggi di errore in italiano per i casi più comuni. */
export function messaggioErrore(err) {
  if (!err) return '';
  const m = String(err.message || err).toLowerCase();
  const codice = err.code || '';
  if (codice === 'invalid_credentials' || m.includes('invalid login credentials')) return 'Email o password non corretti.';
  if (codice === 'mfa_verification_failed' || m.includes('invalid totp') || m.includes('invalid mfa')) return 'Codice non valido o scaduto. Controlla che l\'ora del telefono sia automatica.';
  if (codice === 'mfa_challenge_expired' || m.includes('challenge') && m.includes('expired')) return 'Richiesta scaduta: inserisci un nuovo codice.';
  if (err.status === 429 || codice === 'over_request_rate_limit' || m.includes('rate limit')) return 'Troppi tentativi: attendi qualche minuto.';
  if (codice === 'insufficient_aal' || m.includes('aal2')) return 'Serve il secondo fattore per questa operazione.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Supabase non raggiungibile: controlla la rete.';
  if (codice === 'mfa_factor_name_conflict' || m.includes('friendly name')) return 'Esiste già un fattore con questo nome.';
  return err.message || String(err);
}
