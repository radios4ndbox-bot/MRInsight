// MRInsight — viste 3D per gli appunti: immagini ad alta risoluzione generate dal modello del distretto.
//
// spec = { zona, evidenzia: [id struttura, ...], vista: { yaw, pitch, dist, t } | { yaw, pitch, fuoco, margine } }
// renderVista(spec) → { url (PNG), legenda: [{ nome, colore: 'rgb(...)' }] }
// Le immagini si generano nel browser (nessun file da caricare), una alla volta, e restano in memoria.

import { montaDistretto3D } from './distretto3d.js';

export const PALETTE = [
  [0.12, 0.45, 0.95], [0.96, 0.55, 0.10], [0.15, 0.68, 0.40], [0.60, 0.30, 0.85],
  [0.92, 0.24, 0.45], [0.06, 0.68, 0.74], [0.85, 0.72, 0.08], [0.45, 0.30, 0.18],
];
const GRIGIO = [0.86, 0.88, 0.92];
const mescola = (a, b, k) => a.map((x, i) => x * (1 - k) + b[i] * k);
export const rgb = (c) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;

/** Stile delle parti per una vista: le evidenziate con colori distinti, le altre attenuate. */
export function stileVista(evidenzia) {
  const ids = Array.isArray(evidenzia) ? evidenzia : [];
  return (m, base) => {
    const i = ids.indexOf(m.id);
    if (i >= 0) return { colore: PALETTE[i % PALETTE.length], rim: 0.35, trasparente: false, alpha: 1 };
    if (!ids.length) return {};
    // ossa: riferimento opaco ma attenuato; parti molli non evidenziate: velo trasparente, così non coprono vasi e strutture profonde
    if (m.ruolo === 'osso') return { colore: mescola(base.colore, GRIGIO, 0.5), rim: 0.12, trasparente: false, alpha: 1 };
    return { colore: mescola(base.colore, GRIGIO, 0.55), rim: 0.5, trasparente: true, alpha: m.ruolo === 'contesto' ? 0.08 : 0.13, ordine: 0 };
  };
}

const cache = new Map();
let coda = Promise.resolve();

export function renderVista(spec, { larghezza = 1800, altezza = 1125 } = {}) {
  const chiave = JSON.stringify([spec.zona, spec.evidenzia || [], spec.vista || null, larghezza, altezza]);
  if (cache.has(chiave)) return cache.get(chiave);
  const lavoro = coda.then(async () => {
    const box = document.createElement('div');
    box.className = 'render3d-fuori';
    document.body.appendChild(box);
    let scena = null;
    try {
      scena = await montaDistretto3D(box, spec.zona);
      scena.stili(stileVista(spec.evidenzia));
      scena.impostaVista(spec.vista || null);
      const url = scena.istantanea(larghezza, altezza);
      const nomi = new Map(scena.parti.map((p) => [p.id, p.nome]));
      const legenda = (spec.evidenzia || []).filter((id) => nomi.has(id)).map((id, i) => ({ nome: nomi.get(id), colore: rgb(PALETTE[i % PALETTE.length]) }));
      return { url, legenda };
    } finally {
      if (scena) scena.distruggi();
      box.remove();
    }
  });
  coda = lavoro.catch(() => {});
  cache.set(chiave, lavoro);
  lavoro.catch(() => cache.delete(chiave));
  return lavoro;
}
