// MRInsight · Edge Function «accesso-qr»
// Accesso a un PC inquadrando un QR con il telefono registrato come chiave.
//
// Azioni (POST JSON { azione, ... }):
//   crea      PC, senza login        → { id, segreto, codice, scade }
//   stato     PC, con id + segreto   → { stato } oppure { stato:'approvata', token_hash, tipo }
//   conferma  PC, con la nuova sessione + id + segreto → registra la sessione come approvata
//   leggi     telefono (JWT)         → { codice, info, scade }
//   approva   telefono (JWT)         → { ok }
//   rifiuta   telefono (JWT)         → { ok }
//
// La chiave secret è disponibile SOLO qui, come variabile d'ambiente di Supabase:
// non è nel sito né nel repository.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGINI = new Set([
  'https://rm.structurad.it',
  'https://tc.structurad.it',
  'https://radios4ndbox-bot.github.io',
  'http://localhost:5510',
]);
const DURATA_MS = 2 * 60 * 1000;
const MAX_RICHIESTE_MINUTO = 30;

const URL_PROGETTO = Deno.env.get('SUPABASE_URL')!;
const segreti = Deno.env.get('SUPABASE_SECRET_KEYS');
const dizionario = segreti ? JSON.parse(segreti) : {};
const CHIAVE_SECRET: string = dizionario.default ?? Object.values(dizionario)[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_PROGETTO, CHIAVE_SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

function intestazioni(origine: string | null) {
  return {
    'Access-Control-Allow-Origin': origine && ORIGINI.has(origine) ? origine : 'https://rm.structurad.it',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
}

class Errore extends Error {
  constructor(public stato: number, messaggio: string) { super(messaggio); }
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function sha256(testo: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo)));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function uguali(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function payload(jwt: string) {
  return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
}

/** Utente e sessione dal token del chiamante (verificato dal server Auth). */
async function chiamante(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt || jwt.split('.').length !== 3) throw new Errore(401, 'accesso richiesto');
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) throw new Errore(401, 'sessione non valida');
  const p = payload(jwt);
  return { user: data.user, sessionId: p.session_id as string, aal: p.aal as string };
}

/** Il telefono deve essere una chiave registrata e non revocata. */
async function chiave(req: Request) {
  const c = await chiamante(req);
  const { data } = await admin.from('dispositivi')
    .select('id, nome')
    .eq('session_id', c.sessionId)
    .eq('user_id', c.user.id)
    .is('revocato', null)
    .maybeSingle();
  if (!data) throw new Errore(403, 'questo dispositivo non è registrato come chiave');
  return { ...c, dispositivo: data };
}

async function richiestaValida(id: string, segreto: string) {
  if (!UUID.test(id || '') || typeof segreto !== 'string' || segreto.length < 40) throw new Errore(400, 'richiesta non valida');
  const { data } = await admin.from('richieste_accesso').select('*').eq('id', id).maybeSingle();
  if (!data || !uguali(data.segreto_hash, await sha256(segreto))) throw new Errore(404, 'richiesta non trovata');
  return data;
}

// ─────────────────────────── azioni ───────────────────────────

async function crea(corpo: { info?: string }) {
  // pulizia e limite di frequenza (la funzione è pubblica)
  await admin.from('richieste_accesso').delete().lt('creato', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
  const { count } = await admin.from('richieste_accesso')
    .select('id', { count: 'exact', head: true })
    .gt('creato', new Date(Date.now() - 60 * 1000).toISOString());
  if ((count ?? 0) >= MAX_RICHIESTE_MINUTO) throw new Errore(429, 'troppe richieste, riprova tra un minuto');

  const segreto = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const codice = String(10 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90));
  const scade = new Date(Date.now() + DURATA_MS).toISOString();
  const info = String(corpo.info || '').slice(0, 80);
  const { data, error } = await admin.from('richieste_accesso')
    .insert({ segreto_hash: await sha256(segreto), codice, info, scade })
    .select('id')
    .single();
  if (error) throw error;
  return { id: data.id, segreto, codice, scade };
}

async function stato(corpo: { id: string; segreto: string }) {
  const r = await richiestaValida(corpo.id, corpo.segreto);
  if (r.stato === 'attesa' && new Date(r.scade) < new Date()) return { stato: 'scaduta' };
  if (r.stato !== 'approvata') return { stato: r.stato };

  // consegna una sola volta: passaggio atomico approvata → consegnata
  const { data: preso } = await admin.from('richieste_accesso')
    .update({ stato: 'consegnata', consegnata: new Date().toISOString() })
    .eq('id', r.id).eq('stato', 'approvata')
    .select('id').maybeSingle();
  if (!preso) return { stato: 'consegnata' };

  const { data: u } = await admin.auth.admin.getUserById(r.user_id);
  if (!u?.user?.email) throw new Errore(500, 'utente non trovato');
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
  if (error || !link?.properties?.hashed_token) throw new Errore(500, 'impossibile creare la sessione');
  return { stato: 'approvata', token_hash: link.properties.hashed_token, tipo: link.properties.verification_type };
}

async function conferma(req: Request, corpo: { id: string; segreto: string }) {
  const r = await richiestaValida(corpo.id, corpo.segreto);
  const c = await chiamante(req);
  const recente = r.consegnata && Date.now() - new Date(r.consegnata).getTime() < 2 * 60 * 1000;
  if (r.stato !== 'consegnata' || !recente || r.user_id !== c.user.id || !UUID.test(c.sessionId || '')) {
    throw new Errore(403, 'conferma non valida');
  }
  const { data: preso } = await admin.from('richieste_accesso')
    .update({ stato: 'confermata' })
    .eq('id', r.id).eq('stato', 'consegnata')
    .select('id').maybeSingle();
  if (!preso) throw new Errore(409, 'richiesta già usata');
  const { error } = await admin.from('sessioni_approvate').insert({
    session_id: c.sessionId, user_id: c.user.id, dispositivo_id: r.dispositivo_id, info: r.info,
  });
  if (error) throw error;
  return { ok: true };
}

async function leggi(req: Request, corpo: { id: string }) {
  await chiave(req);
  if (!UUID.test(corpo.id || '')) throw new Errore(400, 'richiesta non valida');
  const { data: r } = await admin.from('richieste_accesso').select('codice, info, stato, scade, creato').eq('id', corpo.id).maybeSingle();
  if (!r) throw new Errore(404, 'richiesta non trovata');
  if (r.stato !== 'attesa') return { stato: r.stato };
  if (new Date(r.scade) < new Date()) return { stato: 'scaduta' };
  return { stato: 'attesa', codice: r.codice, info: r.info, scade: r.scade, creato: r.creato };
}

async function decidi(req: Request, corpo: { id: string }, approva: boolean) {
  const k = await chiave(req);
  if (!UUID.test(corpo.id || '')) throw new Errore(400, 'richiesta non valida');
  const { data: preso } = await admin.from('richieste_accesso')
    .update(approva
      ? { stato: 'approvata', user_id: k.user.id, dispositivo_id: k.dispositivo.id }
      : { stato: 'rifiutata' })
    .eq('id', corpo.id).eq('stato', 'attesa').gt('scade', new Date().toISOString())
    .select('id').maybeSingle();
  if (!preso) throw new Errore(410, 'richiesta scaduta o già usata');
  await admin.from('dispositivi').update({ ultimo_uso: new Date().toISOString() }).eq('id', k.dispositivo.id);
  return { ok: true };
}

// ─────────────────────────── server ───────────────────────────

Deno.serve(async (req) => {
  const h = intestazioni(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return new Response(JSON.stringify({ errore: 'metodo non consentito' }), { status: 405, headers: h });
  try {
    const corpo = await req.json().catch(() => ({}));
    let r;
    switch (corpo.azione) {
      case 'crea': r = await crea(corpo); break;
      case 'stato': r = await stato(corpo); break;
      case 'conferma': r = await conferma(req, corpo); break;
      case 'leggi': r = await leggi(req, corpo); break;
      case 'approva': r = await decidi(req, corpo, true); break;
      case 'rifiuta': r = await decidi(req, corpo, false); break;
      default: throw new Errore(400, 'azione sconosciuta');
    }
    return new Response(JSON.stringify(r), { headers: h });
  } catch (e) {
    const stato = e instanceof Errore ? e.stato : 500;
    const messaggio = e instanceof Errore ? e.message : 'errore interno';
    if (!(e instanceof Errore)) console.error(e);
    return new Response(JSON.stringify({ errore: messaggio }), { status: stato, headers: h });
  }
});
