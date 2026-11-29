// MRInsight — formato dei modelli di pre-referto e composizione del testo.
//
// Un modello è { v: 1, tipo: 'referto', blocks: [...] } salvato in pages.content (kind = 'referto').
// Blocchi:
//   sezione { titolo }                                   → riga di titolo nel testo
//   frase   { testo }                                    → testo fisso, sempre presente
//   scelta  { etichetta, multipla, opzioni:[{ nome, frase }], predefinita }  (predefinita: indice o -1)
//   numero  { etichetta, unita, frase }                  → frase con {valore}; vuoto = omessa
//   sino    { etichetta, seSi, seNo, predefinito }
//   testo   { etichetta, frase, righe }                  → frase con {valore}; vuoto = omessa
// Tutto è testo semplice: niente HTML nel modello né nel referto.

export const TIPI_CAMPO = {
  sezione: { nome: 'Sezione', descr: 'Titolo di un paragrafo del referto' },
  frase: { nome: 'Frase fissa', descr: 'Testo sempre presente' },
  scelta: { nome: 'Scelta', descr: 'Opzioni, ognuna con la sua frase' },
  numero: { nome: 'Misura', descr: 'Numero con unità dentro una frase' },
  sino: { nome: 'Sì / No', descr: 'Frase diversa se presente o assente' },
  testo: { nome: 'Testo libero', descr: 'Campo da scrivere al momento' },
};

const nuovoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const t = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').slice(0, max);
const riga = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function bloccoVuoto(type) {
  const b = { id: nuovoId(), type };
  if (type === 'sezione') b.titolo = '';
  if (type === 'frase') b.testo = '';
  if (type === 'scelta') Object.assign(b, { etichetta: '', multipla: false, opzioni: [{ nome: 'Normale', frase: '' }], predefinita: 0 });
  if (type === 'numero') Object.assign(b, { etichetta: '', unita: 'mm', frase: '{valore} mm' });
  if (type === 'sino') Object.assign(b, { etichetta: '', seSi: '', seNo: '', predefinito: false });
  if (type === 'testo') Object.assign(b, { etichetta: '', frase: '{valore}', righe: false });
  return b;
}

/** Ripulisce un modello (da file importato o dal database): tipi noti, solo testo, lunghezze limitate. */
export function normalizza(modello) {
  const blocchi = Array.isArray(modello && modello.blocks) ? modello.blocks.slice(0, 400) : [];
  const out = [];
  for (const b of blocchi) {
    if (!b || !TIPI_CAMPO[b.type]) continue;
    const n = { id: typeof b.id === 'string' && /^[a-z0-9]{4,20}$/i.test(b.id) ? b.id : nuovoId(), type: b.type };
    if (b.type === 'sezione') n.titolo = riga(b.titolo, 120);
    if (b.type === 'frase') n.testo = t(b.testo, 2000);
    if (b.type === 'scelta') {
      n.etichetta = riga(b.etichetta, 120);
      n.multipla = !!b.multipla;
      n.opzioni = (Array.isArray(b.opzioni) ? b.opzioni : []).slice(0, 30).map((o) => ({ nome: riga(o && o.nome, 80), frase: t(o && o.frase, 2000) }));
      if (!n.opzioni.length) n.opzioni = [{ nome: 'Opzione', frase: '' }];
      const p = Number.isInteger(b.predefinita) ? b.predefinita : -1;
      n.predefinita = p >= 0 && p < n.opzioni.length ? p : -1;
    }
    if (b.type === 'numero') { n.etichetta = riga(b.etichetta, 120); n.unita = riga(b.unita, 20); n.frase = t(b.frase, 2000); }
    if (b.type === 'sino') { n.etichetta = riga(b.etichetta, 120); n.seSi = t(b.seSi, 2000); n.seNo = t(b.seNo, 2000); n.predefinito = !!b.predefinito; }
    if (b.type === 'testo') { n.etichetta = riga(b.etichetta, 120); n.frase = t(b.frase, 2000) || '{valore}'; n.righe = !!b.righe; }
    out.push(n);
  }
  return { v: 1, tipo: 'referto', blocks: out };
}

/** Valori iniziali di compilazione dai predefiniti del modello. */
export function valoriIniziali(modello) {
  const v = {};
  for (const b of modello.blocks) {
    if (b.type === 'scelta') v[b.id] = b.predefinita >= 0 ? [b.predefinita] : [];
    if (b.type === 'numero' || b.type === 'testo') v[b.id] = '';
    if (b.type === 'sino') v[b.id] = !!b.predefinito;
  }
  return v;
}

const conValore = (frase, valore) => frase.split('{valore}').join(valore);
const pulisciSpazi = (s) => s.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();

/** Compone il testo del referto: paragrafi separati da una riga vuota, titolo di sezione su una riga a sé. */
export function componi(modello, valori) {
  const paragrafi = [];
  let corrente = { titolo: '', frasi: [] };
  const chiudi = () => {
    const corpo = corrente.frasi.map((f) => f.trim()).filter(Boolean).join(' ');
    if (corpo) paragrafi.push(corrente.titolo ? `${corrente.titolo}\n${corpo}` : corpo);
  };
  for (const b of modello.blocks) {
    const val = valori[b.id];
    if (b.type === 'sezione') { chiudi(); corrente = { titolo: b.titolo, frasi: [] }; continue; }
    if (b.type === 'frase') corrente.frasi.push(b.testo);
    if (b.type === 'scelta') (val || []).forEach((i) => { if (b.opzioni[i]) corrente.frasi.push(b.opzioni[i].frase); });
    if (b.type === 'numero') { const x = String(val ?? '').trim().replace('.', ','); if (x) corrente.frasi.push(conValore(b.frase, x)); }
    if (b.type === 'sino') corrente.frasi.push(val ? b.seSi : b.seNo);
    if (b.type === 'testo') { const x = String(val ?? '').trim(); if (x) corrente.frasi.push(conValore(b.frase, x)); }
  }
  chiudi();
  return pulisciSpazi(paragrafi.join('\n\n'));
}
