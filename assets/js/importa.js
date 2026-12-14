// MRInsight — importazione di appunti da file JSON.
//
// Formato:
// {
//   "formato": "mrinsight-appunti", "v": 1,
//   "esami": [
//     { "zona": "spalla", "titolo": "RM spalla",
//       "pagine": [ { "titolo": "Anatomia", "blocchi": [ ... ], "sottopagine": [ ... ] } ],
//       "referti": [ { "titolo": "Pre-referto RM spalla", "modello": { "blocks": [ ... ] } } ] }
//   ]
// }
// I blocchi hanno lo stesso formato dell'editor. Tutto viene ripulito prima di arrivare al database.
// Se l'esame esiste già (stessa zona e stesso titolo) le pagine si aggiungono, saltando quelle con lo stesso titolo.

import { METODICA } from './config.js';
import { sb } from './sb.js';
import { zonaDa, modelloValido } from './zone.js';
import { TIPI, pulisci, urlSicuro } from './editor.js';
import * as db from './pagine.js';
import { normalizza as normalizzaReferto } from './referto-modello.js';

const MAX_LIVELLI = 3;
const MAX_FILE = 5 * 1024 * 1024;

const nuovoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const testo = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function slug(titolo) {
  const s = titolo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 54).replace(/-+$/, '');
  return s || 'esame';
}

function blocco(b) {
  if (!b || typeof b !== 'object' || !TIPI[b.type]) return null;
  const out = { id: nuovoId(), type: b.type };
  if (b.type === 'tabella') {
    const righe = Array.isArray(b.righe) ? b.righe.slice(0, 60) : [];
    const colonne = Math.min(8, Math.max(1, ...righe.map((r) => (Array.isArray(r) ? r.length : 0))));
    out.righe = righe.map((r) => Array.from({ length: colonne }, (_, i) => pulisci(Array.isArray(r) ? String(r[i] ?? '') : '')));
    if (!out.righe.length) out.righe = [['', ''], ['', '']];
  } else if (b.type !== 'separatore') {
    out.html = pulisci(String(b.html ?? ''));
  }
  if (b.type === 'check') out.fatto = !!b.fatto;
  if (b.type === 'fonte') out.url = urlSicuro(b.url);
  if (b.type === 'vista3d' || b.type === 'immagine') { delete out.html; out.didascalia = pulisci(String(b.didascalia ?? '')); }
  if (b.type === 'vista3d') {
    const slug = (x) => typeof x === 'string' && /^[a-z0-9-]{1,40}$/.test(x);
    out.zona = modelloValido(b.zona) ? b.zona : 'spalla';
    out.evidenzia = (Array.isArray(b.evidenzia) ? b.evidenzia : []).filter(slug).slice(0, 8);
    const v = b.vista && typeof b.vista === 'object' ? b.vista : null;
    if (v) {
      out.vista = {};
      for (const k of ['yaw', 'pitch', 'dist', 'distanza', 'margine']) if (Number.isFinite(+v[k]) && v[k] !== null) out.vista[k] = +v[k];
      if (Array.isArray(v.t) && v.t.length === 3 && v.t.every((x) => Number.isFinite(+x))) out.vista.t = v.t.map(Number);
      if (slug(v.fuoco)) out.vista.fuoco = v.fuoco;
    } else {
      out.vista = null;
    }
  }
  // le immagini caricate stanno nello storage di chi le ha caricate: da un file si importa solo il segnaposto
  if (b.type === 'immagine') out.path = '';
  return out;
}

function pagina(p, livello, conta) {
  if (!p || typeof p !== 'object') throw new Error('pagina non valida');
  const titolo = testo(p.titolo, 160);
  if (!titolo) throw new Error('una pagina non ha titolo');
  conta.pagine += 1;
  const blocchi = (Array.isArray(p.blocchi) ? p.blocchi : []).map(blocco).filter(Boolean);
  const sotto = Array.isArray(p.sottopagine) ? p.sottopagine : [];
  if (sotto.length && livello >= MAX_LIVELLI) throw new Error(`«${titolo}»: al massimo ${MAX_LIVELLI} livelli di pagine`);
  return { titolo, content: { v: 1, blocks: blocchi }, sottopagine: sotto.map((x) => pagina(x, livello + 1, conta)) };
}

/** Legge e controlla il file. Restituisce i dati ripuliti e un riepilogo. */
export async function leggiFile(file) {
  if (!file) throw new Error('Nessun file scelto.');
  if (file.size > MAX_FILE) throw new Error('File troppo grande (massimo 5 MB).');
  let dati;
  try { dati = JSON.parse(await file.text()); } catch (_) { throw new Error('Il file non è un JSON valido.'); }
  if (!dati || dati.formato !== 'mrinsight-appunti' || dati.v !== 1 || !Array.isArray(dati.esami)) {
    throw new Error('Formato non riconosciuto: atteso un file di appunti MRInsight.');
  }
  const conta = { pagine: 0, referti: 0 };
  const esami = dati.esami.map((e) => {
    const zona = zonaDa(e.zona);
    if (!zona) throw new Error(`Zona sconosciuta: «${e.zona}».`);
    const titolo = testo(e.titolo, 120);
    if (!titolo) throw new Error('Un esame non ha titolo.');
    const referti = (Array.isArray(e.referti) ? e.referti : []).map((r) => {
      const t = testo(r && r.titolo, 160);
      if (!t) throw new Error('Un pre-referto non ha titolo.');
      conta.referti += 1;
      return { titolo: t, content: normalizzaReferto(r.modello) };
    });
    return { zona: zona.id, nomeZona: zona.nome, titolo, pagine: (Array.isArray(e.pagine) ? e.pagine : []).map((p) => pagina(p, 1, conta)), referti };
  });
  if (!esami.length) throw new Error('Il file non contiene esami.');
  return { esami, pagine: conta.pagine, referti: conta.referti };
}

async function esameEsistente(zona, titolo) {
  const { data, error } = await sb.from('exams').select('id').eq('metodica', METODICA).eq('zona', zona).eq('title', titolo).limit(1);
  if (error) throw error;
  return data[0] || null;
}

async function creaEsame(zona, titolo) {
  const { count } = await sb.from('exams').select('id', { count: 'exact', head: true }).eq('metodica', METODICA).eq('zona', zona);
  let riga = { title: titolo, slug: slug(titolo), zona, metodica: METODICA, sort: count || 0 };
  let { data, error } = await sb.from('exams').insert(riga).select('id').single();
  if (error && error.code === '23505') {
    riga = { ...riga, slug: `${riga.slug}-${crypto.randomUUID().slice(0, 5)}` };
    ({ data, error } = await sb.from('exams').insert(riga).select('id').single());
  }
  if (error) throw error;
  return data;
}

/** Scrive i dati nel database. onPasso(testo) riceve l'avanzamento. */
export async function importa(dati, onPasso = () => {}, { aggiorna = false } = {}) {
  const esito = { esamiNuovi: 0, esamiEsistenti: 0, pagine: 0, referti: 0, saltate: 0, aggiornate: 0 };
  for (const e of dati.esami) {
    onPasso(`${e.titolo}…`);
    let esame = await esameEsistente(e.zona, e.titolo);
    if (esame) esito.esamiEsistenti += 1;
    else { esame = await creaEsame(e.zona, e.titolo); esito.esamiNuovi += 1; }

    const esistenti = await db.elencoPagine(esame.id);
    const scrivi = async (pagine, parentId) => {
      const fratelli = esistenti.filter((p) => (p.parent_id || null) === parentId);
      let sort = fratelli.length;
      for (const p of pagine) {
        const gia = fratelli.find((f) => f.title === p.titolo);
        if (gia && aggiorna) {
          onPasso(`${e.titolo} › ${p.titolo} (aggiornamento)`);
          await db.salvaPagina(gia.id, { content: p.content });
          esito.aggiornate += 1;
          if (p.sottopagine.length) await scrivi(p.sottopagine, gia.id);
          continue;
        }
        if (gia) { esito.saltate += 1; continue; }
        onPasso(`${e.titolo} › ${p.titolo}`);
        const nuova = await db.creaPagina({ examId: esame.id, parentId, title: p.titolo, sort: sort++, content: p.content });
        esito.pagine += 1;
        if (p.sottopagine.length) await scrivi(p.sottopagine, nuova.id);
      }
    };
    await scrivi(e.pagine, null);

    if (e.referti.length) {
      const presenti = (await db.elencoReferti()).filter((r) => r.exam_id === esame.id);
      let sort = presenti.length;
      for (const r of e.referti) {
        const gia = presenti.find((x) => x.title === r.titolo);
        if (gia && aggiorna) { await db.salvaPagina(gia.id, { content: r.content }); esito.aggiornate += 1; continue; }
        if (gia) { esito.saltate += 1; continue; }
        onPasso(`${e.titolo} › ${r.titolo}`);
        await db.creaReferto({ examId: esame.id, title: r.titolo, sort: sort++, content: r.content });
        esito.referti += 1;
      }
    }
  }
  return esito;
}
