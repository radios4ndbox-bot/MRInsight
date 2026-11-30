// Strumento di sviluppo: imposta la versione del sito e impedisce ai browser di usare file vecchi.
// Uso: node tools/versiona.mjs 0.9.0
//
// Fa quattro cose:
//   1. scrive la versione in assets/js/config.js e in versione.json (letto senza cache all'avvio);
//   2. genera in index.html una «import map» che aggiunge ?v=<versione> a ogni modulo di assets/js;
//   3. aggiorna ?v= sullo script principale;
//   4. calcola l'impronta SHA-256 della import map e la mette nella CSP (script-src), senza 'unsafe-inline'.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const radice = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const versione = process.argv[2];
if (!versione || !/^[0-9a-z.\-]+$/i.test(versione)) {
  console.error('Uso: node tools/versiona.mjs <versione>   (es. 0.9.0)');
  process.exit(1);
}
const v = encodeURIComponent(versione);

// 1. config.js e versione.json
const fileConfig = path.join(radice, 'assets/js/config.js');
let config = fs.readFileSync(fileConfig, 'utf8');
config = config.replace(/versione: '[^']*'/, `versione: '${versione}'`);
fs.writeFileSync(fileConfig, config);
fs.writeFileSync(path.join(radice, 'versione.json'), `${JSON.stringify({ versione })}\n`);

// 2. import map
const moduli = fs.readdirSync(path.join(radice, 'assets/js')).filter((f) => f.endsWith('.js')).sort();
const imports = Object.fromEntries(moduli.map((f) => [`./assets/js/${f}`, `./assets/js/${f}?v=${v}`]));
const testoMappa = `\n${JSON.stringify({ imports }, null, 2)}\n`;
const hash = crypto.createHash('sha256').update(testoMappa, 'utf8').digest('base64');

const fileIndex = path.join(radice, 'index.html');
let html = fs.readFileSync(fileIndex, 'utf8');
const blocco = `<!-- import map: generata da tools/versiona.mjs, non modificare a mano -->\n<script type="importmap">${testoMappa}</script>`;
if (/<!-- import map:[\s\S]*?<\/script>/.test(html)) {
  html = html.replace(/<!-- import map:[\s\S]*?<\/script>/, blocco);
} else {
  // prima del primo script, che deve venire dopo la import map
  html = html.replace(/(<script[ >])/, `${blocco}\n$1`);
}

// 3. script principale
html = html.replace(/src="assets\/js\/app\.js(\?v=[^"]*)?"/, `src="assets/js/app.js?v=${v}"`);

// 4. CSP: script-src 'self' + impronta della import map
html = html.replace(/script-src [^;]*;/, `script-src 'self' 'sha256-${hash}';`);
fs.writeFileSync(fileIndex, html);

console.log(`versione ${versione}: ${moduli.length} moduli nella import map, sha256-${hash}`);
