// MRInsight — immagini degli appunti nel bucket privato «media».
//
// Ogni immagine viene ridisegnata su un canvas e ricodificata in WebP (o JPEG se WebP non c'è):
// così spariscono EXIF, date, dispositivo e qualsiasi altro metadato del file originale.
// ATTENZIONE: il testo «impresso» nell'immagine (nome, ID, data sullo screenshot) NON viene tolto: va ritagliato prima.

import { sb } from './sb.js';

const LATO_MAX = 2560;      // alta risoluzione, ma entro i 10 MB del bucket
const QUALITA = 0.92;
const TIPI = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']);

async function utente() {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Sessione scaduta: accedi di nuovo.');
  return data.session.user.id;
}

function decodifica(file) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Immagine non leggibile.')); };
    img.src = url;
  });
}

const comeBlob = (canvas, tipo) => new Promise((ok) => canvas.toBlob(ok, tipo, QUALITA));

/** Ricodifica e carica. Restituisce { path, w, h }. */
export async function caricaImmagine(file, { examId = null } = {}) {
  if (!file || !TIPI.has(file.type)) throw new Error('Formato non supportato: usa PNG, JPEG o WebP.');
  if (file.size > 40 * 1024 * 1024) throw new Error('Immagine troppo grande (massimo 40 MB prima della compressione).');
  const img = await decodifica(file);
  const k = Math.min(1, LATO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  let blob = await comeBlob(c, 'image/webp');
  let mime = 'image/webp';
  if (!blob || blob.type !== 'image/webp') { blob = await comeBlob(c, 'image/jpeg'); mime = 'image/jpeg'; }
  if (!blob) throw new Error('Conversione dell\'immagine non riuscita.');

  const uid = await utente();
  const path = `${uid}/${crypto.randomUUID()}.${mime === 'image/webp' ? 'webp' : 'jpg'}`;
  const up = await sb.storage.from('media').upload(path, blob, { contentType: mime, upsert: false, cacheControl: '3600' });
  if (up.error) throw up.error;
  const { error } = await sb.from('media').insert({ storage_path: path, mime, bytes: blob.size, width: w, height: h, exam_id: examId });
  if (error) {
    await sb.storage.from('media').remove([path]);
    throw error;
  }
  return { path, w, h };
}

// indirizzi firmati (il bucket è privato): validi 1 ora, ne tengo una copia per 50 minuti
const firmati = new Map();
export async function urlImmagine(path) {
  const c = firmati.get(path);
  if (c && c.scade > Date.now()) return c.url;
  const { data, error } = await sb.storage.from('media').createSignedUrl(path, 3600);
  if (error) throw error;
  firmati.set(path, { url: data.signedUrl, scade: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

/** Visualizzatore a schermo intero. */
export function apriLightbox(src, didascalia = '') {
  const s = document.createElement('div');
  s.className = 'lightbox';
  const img = document.createElement('img');
  img.src = src;
  img.alt = didascalia || 'Immagine';
  s.appendChild(img);
  if (didascalia) { const p = document.createElement('p'); p.textContent = didascalia; s.appendChild(p); }
  const chiudi = () => { s.remove(); document.removeEventListener('keydown', tasto); };
  const tasto = (e) => { if (e.key === 'Escape') chiudi(); };
  s.addEventListener('click', chiudi);
  document.addEventListener('keydown', tasto);
  document.body.appendChild(s);
}
