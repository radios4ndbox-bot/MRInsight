// MRInsight — configuratore di una «Vista 3D» degli appunti: scegli distretto, angolo e strutture evidenziate.
// apriConfiguratore({ zona, evidenzia, vista }) → Promise<{ zona, evidenzia, vista } | null>

import { ZONE, MODELLI_EXTRA, modelloValido } from './zone.js';
import { montaDistretto3D } from './distretto3d.js';
import { stileVista, PALETTE, rgb } from './render3d.js';

const MAX_EVIDENZIATE = PALETTE.length;

export function apriConfiguratore(iniziale = {}) {
  return new Promise((risolvi) => {
    let zona = modelloValido(iniziale.zona) ? iniziale.zona : 'spalla';
    let evidenzia = Array.isArray(iniziale.evidenzia) ? [...iniziale.evidenzia] : [];
    let scena = null;
    let primaVolta = true;

    const sfondo = document.createElement('div');
    sfondo.className = 'modale-sfondo';
    sfondo.innerHTML = `
      <div class="modale configuratore" role="dialog" aria-modal="true" aria-label="Configura la vista 3D">
        <div class="modale-testa">
          <h2>Vista 3D</h2>
          <label class="conf-zona"><span>Distretto</span><select></select></label>
          <span class="spacer"></span>
          <button type="button" class="btn" data-az="annulla">Annulla</button>
          <button type="button" class="btn-primary" data-az="usa">Usa questa vista</button>
        </div>
        <div class="conf-corpo">
          <div class="corpo3d conf-modello"><div class="corpo3d-stato">Caricamento del modello…</div>
            <div class="corpo3d-aiuto">trascina per ruotare · rotella per lo zoom · clic su una struttura per evidenziarla</div></div>
          <div class="conf-lato">
            <div class="conf-titolo">Strutture evidenziate <span class="conf-conta"></span></div>
            <div class="conf-elenco"></div>
            <p class="hint">Al massimo ${MAX_EVIDENZIATE}, ognuna con un colore diverso. Le altre restano attenuate.</p>
          </div>
        </div>
      </div>`;
    document.body.appendChild(sfondo);
    const $ = (sel) => sfondo.querySelector(sel);
    const select = $('select');
    [...ZONE, ...MODELLI_EXTRA].forEach((z) => select.appendChild(new Option(z.nome, z.id, false, z.id === zona)));

    function aggiornaElenco() {
      const box = $('.conf-elenco');
      box.replaceChildren();
      if (!scena) return;
      for (const p of scena.parti) {
        const i = evidenzia.indexOf(p.id);
        const l = document.createElement('label');
        l.className = `conf-voce${i >= 0 ? ' attiva' : ''}`;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = i >= 0;
        cb.addEventListener('change', () => commuta(p.id));
        const pal = document.createElement('span');
        pal.className = 'legenda-colore';
        pal.style.background = i >= 0 ? rgb(PALETTE[i % PALETTE.length]) : 'transparent';
        const n = document.createElement('span');
        n.textContent = p.nome;
        l.append(cb, pal, n);
        box.appendChild(l);
      }
      $('.conf-conta').textContent = `${evidenzia.length}/${MAX_EVIDENZIATE}`;
    }

    function commuta(id) {
      const i = evidenzia.indexOf(id);
      if (i >= 0) evidenzia.splice(i, 1);
      else if (evidenzia.length < MAX_EVIDENZIATE) evidenzia.push(id);
      if (scena) scena.stili(stileVista(evidenzia));
      aggiornaElenco();
    }

    async function carica() {
      if (scena) { scena.distruggi(); scena = null; }
      const box = $('.conf-modello');
      box.querySelectorAll('.corpo3d-canvas, .corpo3d-etichetta').forEach((x) => x.remove());
      const stato = box.querySelector('.corpo3d-stato');
      stato.hidden = false;
      stato.textContent = 'Caricamento del modello…';
      try {
        const s = await montaDistretto3D(box, zona, { onClic: (id) => commuta(id) });
        if (!sfondo.isConnected) { s.distruggi(); return; }
        scena = s;
        const validi = new Set(scena.parti.map((p) => p.id));
        evidenzia = evidenzia.filter((id) => validi.has(id));
        scena.stili(stileVista(evidenzia));
        if (primaVolta && iniziale.vista && iniziale.zona === zona) scena.impostaVista(iniziale.vista);
        primaVolta = false;
        stato.hidden = true;
      } catch (e) {
        stato.textContent = `Modello non disponibile (${e.message || e}).`;
      }
      aggiornaElenco();
    }

    function chiudi(esito) {
      if (scena) scena.distruggi();
      sfondo.remove();
      document.removeEventListener('keydown', suTasto);
      risolvi(esito);
    }
    const suTasto = (e) => { if (e.key === 'Escape') chiudi(null); };
    document.addEventListener('keydown', suTasto);

    select.addEventListener('change', () => { zona = select.value; evidenzia = []; carica(); });
    $('[data-az="annulla"]').addEventListener('click', () => chiudi(null));
    $('[data-az="usa"]').addEventListener('click', () => {
      if (!scena) return;
      const v = scena.vista();
      const arrot = (x) => Math.round(x * 1000) / 1000;
      chiudi({ zona, evidenzia: [...evidenzia], vista: { yaw: arrot(v.yaw), pitch: arrot(v.pitch), dist: arrot(v.dist), t: v.t.map(arrot) } });
    });
    sfondo.addEventListener('mousedown', (e) => { if (e.target === sfondo) chiudi(null); });
    carica();
  });
}
