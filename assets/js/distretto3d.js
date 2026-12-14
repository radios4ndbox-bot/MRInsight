// MRInsight — modello 3D di un distretto (ossa, muscoli, tendini, organi), interattivo.
// Modelli: assets/models/distretti/<modello>.bin, ricavati da BodyParts3D (© DBCLS, CC BY 4.0);
// seno e pelvi-donna dal Human Reference Atlas (HuBMAP, NIH, CC BY 4.0).

import { creaScena } from './scena3d.js';
import { APP } from './config.js';

export const CATEGORIE = {
  osso: { nome: 'Ossa', colore: [0.93, 0.90, 0.82] },
  muscolo: { nome: 'Muscoli', colore: [0.80, 0.38, 0.35] },
  superficiale: { nome: 'Muscoli superficiali (semitrasparenti)', colore: [0.84, 0.45, 0.42] },
  tendine: { nome: 'Tendini e dotti', colore: [0.95, 0.89, 0.66] },
  disco: { nome: 'Dischi', colore: [0.55, 0.76, 0.93] },
  organo: { nome: 'Organi', colore: [0.78, 0.47, 0.44] },
  cervello: { nome: 'Encefalo', colore: [0.90, 0.74, 0.72] },
  ventricolo: { nome: 'Spazi liquorali', colore: [0.36, 0.63, 0.96] },
  'vaso-a': { nome: 'Arterie', colore: [0.82, 0.18, 0.18] },
  'vaso-v': { nome: 'Vene', colore: [0.22, 0.38, 0.78] },
  nervo: { nome: 'Nervi e midollo', colore: [0.96, 0.82, 0.30] },
  contesto: { nome: 'Contesto (trasparente)', colore: [0.78, 0.62, 0.62] },
};

// alcuni organi hanno un colore proprio, per riconoscerli a colpo d'occhio
const COLORI_ORGANI = {
  fegato: [0.62, 0.27, 0.22], colecisti: [0.36, 0.62, 0.32], milza: [0.55, 0.24, 0.32], pancreas: [0.94, 0.76, 0.55],
  duodeno: [0.88, 0.62, 0.52], prostata: [0.86, 0.56, 0.50], vescicole: [0.92, 0.78, 0.55], vescica: [0.96, 0.84, 0.52],
  retto: [0.80, 0.50, 0.46], 'rene-destro': [0.66, 0.30, 0.28], 'rene-sinistro': [0.66, 0.30, 0.28], surreni: [0.94, 0.70, 0.30],
  ipofisi: [0.86, 0.50, 0.62],
  // seno
  lobi: [0.92, 0.58, 0.64], capezzolo: [0.76, 0.44, 0.40], grasso: [0.98, 0.84, 0.50],
  // pelvi femminile
  utero: [0.84, 0.46, 0.54], cervice: [0.74, 0.36, 0.48], ovaie: [0.96, 0.74, 0.58], tube: [0.90, 0.60, 0.64], vagina: [0.80, 0.50, 0.56], sigma: [0.80, 0.50, 0.46],
};

// punto di vista iniziale per distretto (lato destro per gli arti: vista antero-laterale)
const VISTE = {
  spalla: { yaw: 2.4, pitch: 0.25, distanza: 1.55 },
  'gomito-polso': { yaw: 0.35, pitch: 0.05, distanza: 2.1 },
  neuro: { yaw: -0.6, pitch: 0.12, distanza: 2.0 },
  rachide: { yaw: 1.3, pitch: 0.02, distanza: 1.9 },
  cuore: { yaw: -0.25, pitch: 0.15, distanza: 2.1 },
  fegato: { yaw: -0.15, pitch: 0.2, distanza: 2.1 },
  pancreas: { yaw: 0, pitch: 0.25, distanza: 2.1 },
  reni: { yaw: 0, pitch: 0.12, distanza: 2.0 },
  pelvi: { yaw: -0.5, pitch: 0.15, distanza: 2.0 },
  anca: { yaw: 0.45, pitch: 0.08, distanza: 2.1 },
  ginocchio: { yaw: 0.6, pitch: 0.06, distanza: 2.1 },
  caviglia: { yaw: 1.1, pitch: 0.15, distanza: 2.6 },
  seno: { yaw: -0.45, pitch: 0.12, distanza: 2.0 },
  'pelvi-donna': { yaw: -0.5, pitch: 0.15, distanza: 2.0 },
};

export function coloreParte(p) {
  return COLORI_ORGANI[p.id] || (CATEGORIE[p.ruolo] || CATEGORIE.organo).colore;
}

export async function montaDistretto3D(contenitore, zona, { onPassaggio = () => {}, onClic = () => {}, vista = null } = {}) {
  const url = new URL(`../models/distretti/${zona}.bin?v=${encodeURIComponent(APP.versione)}`, import.meta.url);
  const scena = await creaScena(contenitore, url, {
    interattivo: true,
    vista: vista || VISTE[zona] || { yaw: 0.4, pitch: 0.1, distanza: 2.1 },
    stile: (p) => {
      if (p.ruolo === 'contesto') return { colore: coloreParte(p), alpha: 0.16, rim: 0.7, trasparente: true, selezionabile: true, ordine: 0 };
      // strato superficiale: si vede attraverso, ma resta selezionabile
      if (p.ruolo === 'superficiale') return { colore: coloreParte(p), alpha: 0.26, rim: 0.55, trasparente: true, selezionabile: true, ordine: 1 };
      return { colore: coloreParte(p), rim: 0.18, coloreSelezione: [0.18, 0.49, 0.88] };
    },
    onPassaggio,
    onClic,
  });
  return scena;
}

/**
 * Stile per isolare una struttura: lei piena e luminosa, le ossa come riferimento appena visibile,
 * tutto il resto un velo quasi invisibile che non intercetta i clic.
 */
export function stileIsolamento(id) {
  return (m, base) => {
    if (m.id === id) return { trasparente: false, alpha: 1, rim: 0.45, selezionabile: true };
    if (m.ruolo === 'osso') return { trasparente: true, alpha: 0.18, rim: 0.4, selezionabile: false, ordine: 1 };
    return { colore: base.colore, trasparente: true, alpha: 0.05, rim: 0.25, selezionabile: false, ordine: 0 };
  };
}
