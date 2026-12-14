// MRInsight — mappa 3D del corpo: fissa, con zoom scenico sulla zona scelta.
// Avatar: uomo = assets/models/corpo.bin da BodyParts3D (© DBCLS, CC BY 4.0);
//         donna = assets/models/corpo-donna.bin dal Human Reference Atlas (HuBMAP, NIH, CC BY 4.0).
//
// montaCorpo3D(contenitore, { avatar, onZona, onPassaggio }) → { seleziona, evidenzia, reimposta, distruggi, zone, avatar }

import { creaScena } from './scena3d.js';
import { APP } from './config.js';
import { AVATAR } from './zone.js';

const urlModello = (avatar) => new URL(`../models/${AVATAR[avatar].file}?v=${encodeURIComponent(APP.versione)}`, import.meta.url);

const STILE = {
  pelle: { colore: [0.18, 0.49, 0.88], alpha: 0.05, rim: 0.8, trasparente: true, selezionabile: false, ordine: 0 },
  scheletro: { colore: [0.80, 0.84, 0.90], alpha: 0.42, rim: 0.25, trasparente: true, selezionabile: false, ordine: 1 },
  zona: { colore: [0.62, 0.71, 0.87], rim: 0.2, colorePassaggio: [0.18, 0.49, 0.88], coloreSelezione: [0.07, 0.23, 0.55] },
};

export async function montaCorpo3D(contenitore, { avatar = 'uomo', onZona = () => {}, onPassaggio = () => {} } = {}) {
  if (!AVATAR[avatar]) avatar = 'uomo';
  const scena = await creaScena(contenitore, urlModello(avatar), {
    stile: (p) => STILE[p.ruolo] || STILE.zona,
    interattivo: false,
    vista: { yaw: -0.3, pitch: 0.06, distanza: 2.2 },
    onPassaggio,
    onClic: (id) => onZona(id),
  });

  const ids = new Set(scena.parti.filter((p) => p.ruolo === 'zona').map((p) => p.id));
  return {
    avatar,
    zone: scena.parti.filter((p) => p.ruolo === 'zona'),
    /** true se la zona c'è in questo avatar */
    haZona: (id) => ids.has(id),
    fonte: scena.fonte,
    /** Seleziona una zona con zoom scenico e leggera rotazione; null torna alla vista intera. */
    seleziona(id) {
      scena.seleziona(id);
      scena.inquadra(id, { giro: 0.45, inclinazione: 0.12, margine: 3.4, distanzaMinima: 0.55, durata: 1700 });
    },
    evidenzia: scena.evidenzia,
    reimposta: () => { scena.seleziona(null); scena.inquadra(null, { durata: 1300 }); },
    distruggi: scena.distruggi,
  };
}
