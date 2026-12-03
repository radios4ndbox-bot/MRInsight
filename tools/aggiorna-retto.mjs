// Copia il tool ESGAR (repository Tool-beta-RM-Rectal) nella cartella retto/ di MRInsight,
// pubblicata su https://rm.structurad.it/retto/ (stessa origine di MRInsight: accesso StructuRad).
// Uso: node tools/aggiorna-retto.mjs [cartella del tool]
//      (predefinita: ../ESGAR/Tool-beta-RM-Rectal accanto alla cartella MRInsight)
// La fonte resta il repository del tool: qui non si modifica nulla a mano.

import fs from 'node:fs';
import path from 'node:path';

const radice = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const fonte = path.resolve(process.argv[2] || path.join(radice, '..', 'ESGAR', 'Tool-beta-RM-Rectal'));
const destinazione = path.join(radice, 'retto');
const FILE = ['index.html', 'telefono.html', 'manifest.webmanifest'];
const CARTELLE = ['icone'];

if (!fs.existsSync(path.join(fonte, 'index.html'))) {
  console.error(`Tool non trovato in ${fonte}`);
  process.exit(1);
}
fs.rmSync(destinazione, { recursive: true, force: true });
fs.mkdirSync(destinazione, { recursive: true });
for (const f of FILE) fs.copyFileSync(path.join(fonte, f), path.join(destinazione, f));
for (const c of CARTELLE) fs.cpSync(path.join(fonte, c), path.join(destinazione, c), { recursive: true });
const html = fs.readFileSync(path.join(destinazione, 'index.html'), 'utf8');
const versione = (html.match(/const VERSIONE = '([^']*)'/) || [])[1] || '?';
if (!html.includes('suStructurad')) console.warn('Attenzione: questa versione del tool non conosce l\'accesso StructuRad.');
console.log(`retto/ aggiornata dal tool (versione ${versione}): ${FILE.length} file, ${CARTELLE.join(', ')}`);
