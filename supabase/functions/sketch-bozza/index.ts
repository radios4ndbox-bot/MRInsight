// StructuRad Sketch · Edge Function «sketch-bozza»
// Trasforma una o più note scritte in reparto in una bozza nel formato delle pagine di MRInsight.
//
// POST JSON { note_ids: [uuid, ...], ignora_controllo?: boolean }
//   → { bozza: { id, titolo, kind, content, ... } }
//
// Regole:
//   • chi chiama deve avere una sessione con secondo fattore (public.accesso_forte());
//   • le note si leggono con il token di chi chiama, quindi passano dalla RLS;
//   • 1–10 note, stessa metodica e stesso distretto;
//   • al massimo MAX_BOZZE_GIORNO bozze nelle ultime 24 ore;
//   • niente dati dei pazienti: il testo viene controllato prima di inviarlo a Claude;
//   • la bozza la scrive la funzione con la chiave secret (l'app non può creare bozze).
//
// Segreti (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY   chiave della Console di Anthropic (solo qui, mai nel sito)
// SUPABASE_URL e le chiavi del progetto le fornisce Supabase da solo.

import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk';

const MODELLO = 'claude-sonnet-5-5';
const MAX_BOZZE_GIORNO = 50;
const MAX_NOTE = 10;

const ORIGINI = new Set([
  'https://sketch.structurad.it',
  'https://radios4ndbox-bot.github.io',
  'http://localhost:5520',
]);

const URL_PROGETTO = Deno.env.get('SUPABASE_URL')!;
const segreti = Deno.env.get('SUPABASE_SECRET_KEYS');
const dizSegreti = segreti ? JSON.parse(segreti) : {};
const CHIAVE_SECRET: string = dizSegreti.default ?? Object.values(dizSegreti)[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const pubbliche = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
const dizPubbliche = pubbliche ? JSON.parse(pubbliche) : {};
const CHIAVE_PUBBLICA: string = dizPubbliche.default ?? Object.values(dizPubbliche)[0] ?? Deno.env.get('SUPABASE_ANON_KEY')!;

const admin = createClient(URL_PROGETTO, CHIAVE_SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
const claude = new Anthropic(); // legge ANTHROPIC_API_KEY

const METODICHE: Record<string, string> = {
  rm: 'Risonanza magnetica',
  tc: 'Tomografia computerizzata',
  us: 'Ecografia',
  rx: 'Radiologia tradizionale',
};
// distretti RM: gli stessi di assets/js/zone.js
const DISTRETTI: Record<string, string> = {
  neuro: 'Neuro', rachide: 'Rachide', spalla: 'Spalla', 'gomito-polso': 'Gomito, polso e mano',
  cuore: 'Cuore', fegato: 'Fegato e vie biliari', pancreas: 'Pancreas', reni: 'Reni', pelvi: 'Pelvi',
  anca: 'Anca', ginocchio: 'Ginocchio', caviglia: 'Caviglia e piede',
};
const TIPI_BLOCCO = ['titolo', 'sottotitolo', 'testo', 'puntato', 'nota', 'pitfall', 'tabella', 'check'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class Errore extends Error {
  constructor(public stato: number, messaggio: string, public codice?: string) { super(messaggio); }
}

function intestazioni(origine: string | null) {
  return {
    'Access-Control-Allow-Origin': origine && ORIGINI.has(origine) ? origine : 'https://sketch.structurad.it',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
}

// ─────────────────────────── dati dei pazienti ───────────────────────────
// Rete di sicurezza, non garanzia. Lo stesso controllo c'è nell'app.
const SOSPETTI: [RegExp, string][] = [
  [/\b\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{4}|\d{2})\b/, 'una data completa'],
  [/\d{6,}/, 'un numero lungo (numero d\'accesso o identificativo)'],
  [/\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/i, 'un codice fiscale'],
  [/\b([Pp]aziente|[Pp]z\.?|[Ss]ig\.?(ra)?|[Ss]ignor[ae]?)\s+[A-ZÀ-Ý][a-zà-ÿ]+/, 'un nome dopo «paziente» o «sig.»'],
];
function datiSospetti(testo: string): string[] {
  return SOSPETTI.filter(([re]) => re.test(testo)).map(([, nome]) => nome);
}

// ─────────────────────────── Claude ───────────────────────────

const SISTEMA = `Sei l'assistente di un medico radiologo che usa StructuRad, una raccolta personale di appunti di refertazione divisi per metodica e distretto.
Ricevi una o più note scritte di fretta in reparto e le trasformi in una bozza di pagina di appunti, che il medico rivedrà e pubblicherà.

Come scrivere:
- Italiano, registro tecnico da radiologo, frasi brevi. Stile da appunti di refertazione, non da libro di testo.
- Usa SOLO il contenuto delle note. Puoi riordinarlo, raggrupparlo, dare titoli e completare la terminologia, ma non aggiungere fatti, valori numerici, cut-off, classificazioni o riferimenti bibliografici che nelle note non ci sono.
- Se una nota è ambigua o incompleta, o se un'informazione andrebbe verificata, aggiungi un blocco "nota" che inizia con "Da verificare:" e dice cosa controllare.
- Le insidie diagnostiche vanno in blocchi "pitfall"; i punti da controllare durante la lettura in blocchi "check"; i confronti in un blocco "tabella" (prima riga = intestazioni, al massimo 8 colonne).
- Non scrivere mai dati di pazienti. Se nelle note ce ne fossero, omettili.

Formato della risposta:
- "titolo": breve, senza il nome del distretto se è ovvio (es. "Lesioni della cuffia dei rotatori").
- "kind": "protocollo" se le note parlano soprattutto di tecnica, sequenze o parametri di acquisizione; altrimenti "appunti".
- "blocchi": in ordine di lettura. Ogni blocco ha "type", "testo" e "righe".
  - per "tabella": "righe" contiene le righe della tabella e "testo" è una stringa vuota;
  - per tutti gli altri tipi: "testo" contiene il testo semplice (niente HTML, niente Markdown) e "righe" è un array vuoto.
  - "titolo" e "sottotitolo" dividono la pagina in sezioni; "puntato" è una voce di elenco; "testo" un paragrafo.`;

const SCHEMA = {
  type: 'object',
  properties: {
    titolo: { type: 'string' },
    kind: { type: 'string', enum: ['appunti', 'protocollo'] },
    blocchi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...TIPI_BLOCCO] },
          testo: { type: 'string' },
          righe: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        },
        required: ['type', 'testo', 'righe'],
        additionalProperties: false,
      },
    },
  },
  required: ['titolo', 'kind', 'blocchi'],
  additionalProperties: false,
};

type Uscita = {
  titolo: string;
  kind: 'appunti' | 'protocollo';
  blocchi: { type: typeof TIPI_BLOCCO[number]; testo: string; righe: string[][] }[];
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pulito = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const nuovoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

/** Converte l'uscita di Claude nei blocchi delle pagine di MRInsight (stesso formato dell'editor). */
function blocchiMRInsight(u: Uscita) {
  const out: Record<string, unknown>[] = [];
  for (const b of u.blocchi.slice(0, 120)) {
    if (!TIPI_BLOCCO.includes(b.type)) continue;
    if (b.type === 'tabella') {
      const righe = (Array.isArray(b.righe) ? b.righe : []).slice(0, 60).filter(Array.isArray);
      if (!righe.length) continue;
      const colonne = Math.min(8, Math.max(1, ...righe.map((r) => r.length)));
      out.push({
        id: nuovoId(), type: 'tabella',
        righe: righe.map((r) => Array.from({ length: colonne }, (_, i) => escapeHtml(pulito(r[i], 500)))),
      });
      continue;
    }
    const testo = pulito(b.testo, 2000);
    if (!testo) continue;
    const blocco: Record<string, unknown> = { id: nuovoId(), type: b.type, html: escapeHtml(testo) };
    if (b.type === 'check') blocco.fatto = false;
    out.push(blocco);
  }
  return out;
}

async function chiediBozza(note: { tipo: string | null; testo: string; created_at: string }[], metodica: string, distretto: string) {
  const elenco = note.map((n, i) =>
    `Nota ${i + 1}${n.tipo ? ` (tipo: ${n.tipo})` : ''}:\n${n.testo}`).join('\n\n');
  const richiesta = `Metodica: ${METODICHE[metodica] ?? metodica}\nDistretto: ${DISTRETTI[distretto] ?? distretto}\n\n${elenco}`;

  const risposta = await claude.beta.messages.create({
    model: MODELLO,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SISTEMA,
    messages: [{ role: 'user', content: richiesta }],
  });

  if (risposta.stop_reason === 'refusal') throw new Errore(422, 'Claude non ha voluto creare questa bozza: riformula la nota.', 'rifiuto');
  if (risposta.stop_reason === 'max_tokens') throw new Errore(502, 'La bozza è venuta troppo lunga: prova con meno note.', 'troppo_lunga');

  const testo = risposta.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
  let uscita: Uscita;
  try {
    uscita = JSON.parse(testo);
  } catch {
    throw new Errore(502, 'Risposta di Claude non leggibile: riprova.', 'formato');
  }
  if (!uscita || !Array.isArray(uscita.blocchi)) throw new Errore(502, 'Risposta di Claude non valida: riprova.', 'formato');

  return {
    uscita,
    modello: risposta.model,
    tokenIn: risposta.usage?.input_tokens ?? null,
    tokenOut: risposta.usage?.output_tokens ?? null,
  };
}

// ─────────────────────────── richiesta ───────────────────────────

async function creaBozza(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt || jwt.split('.').length !== 3) throw new Errore(401, 'accesso richiesto');

  // client con il token di chi chiama: tutto passa dalla RLS
  const utente = createClient(URL_PROGETTO, CHIAVE_PUBBLICA, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: chi, error: errUtente } = await utente.auth.getUser(jwt);
  if (errUtente || !chi?.user) throw new Errore(401, 'sessione non valida');
  const { data: forte } = await utente.rpc('accesso_forte');
  if (forte !== true) throw new Errore(403, 'serve un accesso con secondo fattore');
  const uid = chi.user.id;

  let corpo: { note_ids?: unknown; ignora_controllo?: unknown };
  try { corpo = await req.json(); } catch { throw new Errore(400, 'richiesta non valida'); }
  const ids = Array.isArray(corpo.note_ids) ? [...new Set(corpo.note_ids.map(String))] : [];
  if (!ids.length || ids.length > MAX_NOTE || !ids.every((x) => UUID.test(x))) {
    throw new Errore(400, `scegli da 1 a ${MAX_NOTE} note`);
  }

  // limite giornaliero
  const { count } = await admin.from('sketch_bozze')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .gt('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
  if ((count ?? 0) >= MAX_BOZZE_GIORNO) throw new Errore(429, `Hai raggiunto il limite di ${MAX_BOZZE_GIORNO} bozze in 24 ore.`, 'limite');

  // note dell'utente (RLS)
  const { data: note, error: errNote } = await utente.from('sketch_note')
    .select('id, metodica, distretto, tipo, testo, stato, created_at')
    .in('id', ids)
    .order('created_at');
  if (errNote) throw new Errore(500, 'impossibile leggere le note');
  if (!note || note.length !== ids.length) throw new Errore(404, 'alcune note non esistono');
  if (note.some((n) => n.stato === 'archiviata' || n.stato === 'pubblicata')) throw new Errore(409, 'alcune note sono già pubblicate o archiviate');
  const { metodica, distretto } = note[0];
  if (note.some((n) => n.metodica !== metodica || n.distretto !== distretto)) {
    throw new Errore(400, 'le note devono essere della stessa metodica e dello stesso distretto');
  }

  // dati dei pazienti
  if (corpo.ignora_controllo !== true) {
    const sospetti = datiSospetti(note.map((n) => n.testo).join('\n'));
    if (sospetti.length) {
      throw new Errore(422, `Il testo sembra contenere ${sospetti.join(', ')}. Controlla che non siano dati di pazienti.`, 'dati_sospetti');
    }
  }

  const { uscita, modello, tokenIn, tokenOut } = await chiediBozza(note, metodica, distretto);
  const blocchi = blocchiMRInsight(uscita);
  if (!blocchi.length) throw new Errore(502, 'La bozza è vuota: riprova.', 'vuota');

  const { data: bozza, error: errBozza } = await admin.from('sketch_bozze')
    .insert({
      user_id: uid,
      note_ids: note.map((n) => n.id),
      metodica,
      distretto,
      kind: uscita.kind === 'protocollo' ? 'protocollo' : 'appunti',
      titolo: pulito(uscita.titolo, 160) || 'Bozza senza titolo',
      content: { v: 1, blocks: blocchi },
      modello,
      token_in: tokenIn,
      token_out: tokenOut,
    })
    .select('id, note_ids, metodica, distretto, kind, titolo, content, modello, stato, created_at')
    .single();
  if (errBozza) throw new Errore(500, 'impossibile salvare la bozza');

  await utente.from('sketch_note').update({ stato: 'in_bozza' }).in('id', bozza.note_ids);
  return { bozza };
}

Deno.serve(async (req) => {
  const h = intestazioni(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return new Response(JSON.stringify({ errore: 'metodo non ammesso' }), { status: 405, headers: h });
  try {
    return new Response(JSON.stringify(await creaBozza(req)), { headers: h });
  } catch (e) {
    if (e instanceof Errore) {
      return new Response(JSON.stringify({ errore: e.message, codice: e.codice }), { status: e.stato, headers: h });
    }
    if (e instanceof Anthropic.RateLimitError) {
      return new Response(JSON.stringify({ errore: 'Claude è occupato: riprova tra poco.', codice: 'claude_occupato' }), { status: 503, headers: h });
    }
    if (e instanceof Anthropic.AuthenticationError) {
      console.error('chiave Anthropic non valida');
      return new Response(JSON.stringify({ errore: 'Chiave di Claude non valida o mancante.', codice: 'chiave' }), { status: 500, headers: h });
    }
    if (e instanceof Anthropic.APIError) {
      console.error('errore API Claude', e.status);
      return new Response(JSON.stringify({ errore: 'Claude non risponde: riprova.', codice: 'claude' }), { status: 502, headers: h });
    }
    console.error(e);
    return new Response(JSON.stringify({ errore: 'errore interno' }), { status: 500, headers: h });
  }
});
