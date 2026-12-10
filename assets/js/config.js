// Configurazione pubblica di MRInsight.
//
// Qui vanno SOLO due valori pubblici, che finiscono comunque nel browser:
//   - l'URL del progetto Supabase (https://<ref>.supabase.co)
//   - la chiave PUBLISHABLE (sb_publishable_...)
//
// MAI la chiave secret (sb_secret_...) né la legacy service_role:
// scavalcano la RLS e darebbero accesso completo ai dati.
// La sicurezza dei contenuti dipende dalla RLS + secondo fattore (aal2), non da questi valori.

export const SUPABASE_URL = 'https://dtciqxgfewjgtbsgfmsh.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_AQsLs05zBJt1h9anRyaHDQ_p98taGfC';

// Metodica di questo hub: il database è condiviso con gli altri hub StructuRad
// (migrazione 0009): ogni esame appartiene a una sola metodica.
export const METODICA = 'rm';

export const APP = {
  nome: 'MRInsight',
  firma: 'by StructuRad',
  versione: '0.10.0',
};

// Strumenti esterni di MRI reports: si aprono a pagina intera, nella stessa scheda.
// ESGAR è una copia del repository Tool-beta-RM-Rectal nella cartella retto/ (tools/aggiorna-retto.mjs).
export const STRUMENTI = [
  {
    id: 'esgar-retto',
    nome: 'RM retto · ESGAR',
    descr: 'Referto strutturato del carcinoma del retto (staging e restaging) secondo le raccomandazioni ESGAR.',
    zona: 'pelvi',
    url: './retto/',
    // il tool entra con il profilo dell'account (nome, cognome, titolo), senza telefono: vedi esgar.js
    accessoStructuRad: true,
  },
];
