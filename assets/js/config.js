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

export const APP = {
  nome: 'MRInsight',
  firma: 'by StructuRad',
  versione: '0.9.6',
};

// Strumenti esterni integrati in MRI reports (si aprono in un riquadro dentro MRInsight).
// Devono funzionare tutto nel browser, senza raccogliere dati: l'indirizzo va anche nella CSP (frame-src) di index.html.
export const STRUMENTI = [
  {
    id: 'esgar-retto',
    nome: 'RM retto · ESGAR',
    descr: 'Referto strutturato del carcinoma del retto (staging e restaging) secondo le raccomandazioni ESGAR.',
    zona: 'pelvi',
    url: 'https://radios4ndbox-bot.github.io/Tool-beta-RM-Rectal/',
    // il tool riceve il profilo dell'account (nome, cognome, titolo) ed entra senza telefono
    accessoStructuRad: true,
  },
];
