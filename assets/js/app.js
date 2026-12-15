// MRInsight — applicazione: accesso con TOTP, RLS, sessione non persistente, area MRI progress.

import { sb, configurato, messaggioErrore, sessioneSalvata, pulisciAccesso } from './sb.js';
import { APP } from './config.js';
import * as auth from './auth.js';
import { inserisciLogo, ICONE, copiaTesto } from './ui.js';
import { apriProgress, salvaInSospeso } from './progress.js';
import * as chiave from './chiave.js';
import * as importazione from './importa.js';
import { apriReports, salvaRefertoInSospeso } from './referti.js';
import { apriBozze, aggiornaContatore } from './bozze.js';
import { apriSessioneEsgar, chiudiSessioneEsgar } from './esgar.js';

const $ = (id) => document.getElementById(id);
const ROTTE_PRIVATE = ['progress', 'reports', 'sketch', 'sicurezza'];
const ROTTA_INIZIALE = 'progress';

const stato = {
  dentro: false,          // sessione aal2 attiva
  registrazione: null,    // { factorId } durante una registrazione in corso
  approva: null,          // id della richiesta QR da approvare (telefono)
};

const idApprovaDaHash = () => (location.hash.match(/^#\/approva\/([0-9a-f-]{36})$/) || [])[1] || null;

// ───────────────────────── utilità di interfaccia ─────────────────────────

function mostraVista(nome) {
  document.querySelectorAll('.vista').forEach((v) => { v.hidden = v.dataset.vista !== nome; });
  const privata = ROTTE_PRIVATE.includes(nome);
  $('navDock').hidden = !privata;
  if (nome !== 'login') chiave.fermaQr();
  $('profilo').hidden = !(privata || nome === 'mfa' || nome === 'registra');
  chiudiMenuProfilo();
  if (privata) aggiornaDock(nome);
  const fuoco = document.querySelector(`.vista[data-vista="${nome}"] input:not([type=hidden])`);
  if (fuoco) setTimeout(() => fuoco.focus(), 60);
}

function aggiornaDock(rotta) {
  const voci = [...document.querySelectorAll('.dock-item')];
  voci.forEach((a) => a.classList.toggle('active', a.dataset.rotta === rotta));
  const attiva = voci.find((a) => a.dataset.rotta === rotta);
  const hl = $('dockHighlight');
  if (!attiva) return;
  requestAnimationFrame(() => {
    hl.style.width = `${attiva.offsetWidth}px`;
    hl.style.transform = `translateX(${attiva.offsetLeft}px)`;
    hl.classList.add('ready');
  });
}

function messaggio(id, testo, tipo = '') {
  const el = $(id);
  el.className = `avviso ${tipo}`.trim();
  el.textContent = testo;
  el.hidden = !testo;
}

let timerToast = null;
function toast(testo, tipo = '') {
  const t = $('toast');
  t.textContent = testo;
  t.className = `toast visibile ${tipo}`.trim();
  clearTimeout(timerToast);
  timerToast = setTimeout(() => { t.className = 'toast'; }, 3200);
}

function scuoti(input) {
  input.classList.remove('errore');
  void input.offsetWidth;
  input.classList.add('errore');
  input.select();
}

const soloCifre = (v) => v.replace(/\D/g, '').slice(0, 6);

function occupato(btn, si) {
  btn.disabled = si;
  btn.dataset.testo ??= btn.textContent;
  btn.textContent = si ? 'Attendere…' : btn.dataset.testo;
}

// ───────────────────────── flusso di accesso ─────────────────────────

/** Decide dove andare in base a sessione e livello di garanzia. */
async function instrada() {
  if (!configurato) return mostraVista('config');
  stato.approva = idApprovaDaHash() || stato.approva;

  const sessione = await auth.sessioneCorrente();
  if (stato.approva) return mostraApprova(stato.approva);
  if (!sessione) return vaiAlLogin();

  const aal = await auth.livello();
  if (aal.currentLevel === 'aal2') return entra();
  // PC entrato con il QR approvato dal telefono
  if (await chiave.accessoForte()) return entra();

  const { verificati } = await auth.fattori();
  if (verificati.length) return mostraMfa(verificati);
  return mostraPrimaRegistrazione();
}

function vaiAlLogin(msg = '', tipo = '') {
  stato.dentro = false;
  if (location.hash) history.replaceState(null, '', location.pathname);
  $('formLogin').reset();
  messaggio('msgLogin', msg, tipo);
  mostraVista('login');
  // su un telefono non ancora registrato il QR non serve: si parte da password + codice
  mostraPannelloLogin(window.matchMedia('(max-width: 720px)').matches ? 'password' : 'qr');
}

function mostraPannelloLogin(quale) {
  $('pannelloQr').hidden = quale !== 'qr';
  $('pannelloPassword').hidden = quale !== 'password';
  if (quale === 'qr') {
    chiave.avviaQr({
      img: $('qrImmagine'), attesa: $('qrAttesa'), codice: $('qrCodice'), stato: $('qrStato'), nuovo: $('btnNuovoQr'),
    }, async () => {
      toast('Accesso approvato dal telefono');
      await instrada();
    });
  } else {
    chiave.fermaQr();
    setTimeout(() => $('inEmail').focus(), 60);
  }
}

// ───────────────────────── telefono: approvazione di un PC ─────────────────────────

async function mostraApprova(id) {
  const conSessione = !!(await auth.sessioneCorrente().catch(() => null));
  mostraVista('approva');
  $('profilo').hidden = true;
  $('dettagliApprova').hidden = true;
  $('subApprova').textContent = 'Controlla che il codice sia lo stesso mostrato sul PC.';
  messaggio('msgApprova', '');
  if (!conSessione || !chiave.modoChiave) {
    messaggio('msgApprova', 'Questo dispositivo non è registrato come chiave. Accedi con email, password e codice, poi in Sicurezza registralo come chiave. Usa il browser che si apre quando inquadri un QR.', 'warn');
    $('lnkHubApprova').textContent = conSessione ? 'Vai all’hub' : 'Accedi';
    return;
  }
  $('lnkHubApprova').textContent = 'Vai all’hub';
  try {
    const r = await chiave.leggiRichiesta(id);
    if (r.stato !== 'attesa') {
      messaggio('msgApprova', r.stato === 'scaduta' ? 'Il QR è scaduto: sul PC ne compare uno nuovo, inquadralo di nuovo.' : 'Questa richiesta è già stata usata.', 'warn');
      return;
    }
    $('codiceApprova').textContent = r.codice;
    const ora = new Date(r.creato).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    $('infoApprova').textContent = `${r.info || 'PC'} · richiesta delle ${ora}`;
    $('dettagliApprova').hidden = false;
  } catch (e) {
    messaggio('msgApprova', e.message || messaggioErrore(e), 'fail');
  }
}

async function suDecisione(approva) {
  const id = stato.approva;
  if (!id) return;
  const btn = approva ? $('btnApprova') : $('btnRifiuta');
  occupato(btn, true);
  try {
    await chiave.decidi(id, approva);
    $('dettagliApprova').hidden = true;
    messaggio('msgApprova', approva ? 'Fatto: il PC sta entrando nell’hub.' : 'Accesso rifiutato.', approva ? 'ok' : '');
    $('subApprova').textContent = approva ? 'Accesso approvato.' : 'Richiesta rifiutata.';
  } catch (e) {
    messaggio('msgApprova', e.message || messaggioErrore(e), 'fail');
  } finally {
    occupato(btn, false);
    stato.approva = null;
    history.replaceState(null, '', `${location.pathname}#/progress`);
  }
}

async function suLogin(ev) {
  ev.preventDefault();
  const email = $('inEmail').value.trim();
  const password = $('inPassword').value;
  if (!email || !password) return messaggio('msgLogin', 'Inserisci email e password.', 'fail');
  const btn = $('btnAccedi');
  occupato(btn, true);
  try {
    await auth.accedi(email, password);
    $('inPassword').value = '';
    await instrada();
  } catch (e) {
    messaggio('msgLogin', messaggioErrore(e), 'fail');
  } finally {
    occupato(btn, false);
  }
}

function mostraMfa(verificati) {
  const sel = $('selFattore');
  sel.replaceChildren(...verificati.map((f) => new Option(f.friendly_name || 'Authenticator', f.id)));
  $('campoFattore').hidden = verificati.length < 2;
  $('inCodice').value = '';
  messaggio('msgMfa', '');
  mostraVista('mfa');
}

async function suMfa(ev) {
  ev.preventDefault();
  const input = $('inCodice');
  const codice = soloCifre(input.value);
  if (codice.length !== 6) return scuoti(input);
  const btn = $('btnVerificaMfa');
  occupato(btn, true);
  try {
    await auth.verificaCodice($('selFattore').value, codice);
    await entra();
  } catch (e) {
    messaggio('msgMfa', messaggioErrore(e), 'fail');
    scuoti(input);
  } finally {
    occupato(btn, false);
  }
}

// ───────────────────────── codice per le impostazioni avanzate ─────────────────────────
//
// Per entrare basta la password (o il QR approvato dal telefono). Il codice dell'app
// authenticator serve solo per le impostazioni avanzate: telefoni chiave, PC, authenticator,
// «Esci da tutti i dispositivi». Una volta verificato vale per il resto della sessione (aal2).
// Il database lo controlla da sé (migrazione 0008): qui si chiede il codice prima di provare.

let codiceInCorso = null;

/** true se la sessione ha già il codice o se lo si inserisce ora; false se si annulla. */
async function secondoFattore(motivo) {
  try {
    const aal = await auth.livello();
    if (aal.currentLevel === 'aal2') return true;
    const { verificati } = await auth.fattori();
    if (!verificati.length) {
      toast('Serve un\'app authenticator: attivala in «App authenticator»', 'fail');
      return false;
    }
    return await chiediCodice(verificati, motivo);
  } catch (e) {
    toast(messaggioErrore(e), 'fail');
    return false;
  }
}

function chiediCodice(verificati, motivo) {
  const d = $('dlgCodice');
  const sel = $('selFattoreAvanzate');
  sel.replaceChildren(...verificati.map((f) => new Option(f.friendly_name || 'Authenticator', f.id)));
  $('campoFattoreAvanzate').hidden = verificati.length < 2;
  $('motivoCodice').textContent = motivo;
  $('inCodiceAvanzate').value = '';
  messaggio('msgCodice', '');
  if (codiceInCorso) codiceInCorso(false);
  d.showModal();
  setTimeout(() => $('inCodiceAvanzate').focus(), 60);
  return new Promise((risolvi) => {
    codiceInCorso = (esito) => {
      codiceInCorso = null;
      if (d.open) d.close();
      risolvi(esito);
    };
  });
}

async function suCodiceAvanzate(ev) {
  ev.preventDefault();
  const input = $('inCodiceAvanzate');
  const codice = soloCifre(input.value);
  if (codice.length !== 6) return scuoti(input);
  const btn = $('btnVerificaAvanzate');
  occupato(btn, true);
  try {
    await auth.verificaCodice($('selFattoreAvanzate').value, codice);
    if (codiceInCorso) codiceInCorso(true);
  } catch (e) {
    messaggio('msgCodice', messaggioErrore(e), 'fail');
    scuoti(input);
  } finally {
    occupato(btn, false);
  }
}

// ───────────────────────── registrazione TOTP ─────────────────────────

/** Monta il modulo QR + codice in un contenitore e risolve quando il fattore è attivo. */
function montaRegistrazione(contenitore, dati, idMessaggio) {
  const nodo = $('tplRegistrazione').content.cloneNode(true);
  nodo.querySelector('[data-qr]').src = dati.qr;
  nodo.querySelector('[data-segreto]').textContent = dati.segreto.replace(/(.{4})/g, '$1 ').trim();
  contenitore.replaceChildren(nodo);

  const input = contenitore.querySelector('[data-codice]');
  const btn = contenitore.querySelector('[data-conferma]');
  contenitore.querySelector('[data-copia-segreto]').addEventListener('click', async () => {
    try { await copiaTesto(dati.segreto); toast('Chiave copiata'); } catch (_) { toast('Copia non riuscita', 'fail'); }
  });

  return new Promise((risolvi) => {
    const conferma = async () => {
      const codice = soloCifre(input.value);
      if (codice.length !== 6) return scuoti(input);
      occupato(btn, true);
      try {
        await auth.confermaRegistrazione(dati.factorId, codice);
        stato.registrazione = null;
        risolvi();
      } catch (e) {
        messaggio(idMessaggio, messaggioErrore(e), 'fail');
        scuoti(input);
      } finally {
        occupato(btn, false);
      }
    };
    btn.addEventListener('click', conferma);
    input.addEventListener('input', () => {
      input.value = soloCifre(input.value);
      if (input.value.length === 6) conferma();
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') conferma(); });
    setTimeout(() => input.focus(), 80);
  });
}

async function mostraPrimaRegistrazione() {
  messaggio('msgRegistra', '');
  mostraVista('registra');
  const cont = document.querySelector('[data-registrazione="primo"]');
  cont.replaceChildren();
  try {
    const dati = await auth.iniziaRegistrazione('Telefono');
    stato.registrazione = { factorId: dati.factorId };
    await montaRegistrazione(cont, dati, 'msgRegistra');
    toast('Secondo fattore attivato');
    await entra();
  } catch (e) {
    messaggio('msgRegistra', messaggioErrore(e), 'fail');
  }
}

// ───────────────────────── area privata ─────────────────────────

async function entra() {
  stato.dentro = true;
  await apriSessioneEsgar();          // il tool ESGAR (retto/) si apre già con il nome dell'account
  await mostraProfilo();
  aggiornaContatore();               // numero di bozze da Sketch da rivedere, nel menu
  if (!ROTTE_PRIVATE.includes(rottaCorrente())) location.hash = `#/${ROTTA_INIZIALE}`;
  else await suRotta();
}

const rottaCorrente = () => (location.hash.match(/^#\/([a-z-]+)/) || [])[1] || '';

async function suRotta() {
  const idApprova = idApprovaDaHash();
  if (idApprova) { stato.approva = idApprova; await mostraApprova(idApprova); return; }
  if (!stato.dentro) return;
  const r = rottaCorrente();
  const rotta = ROTTE_PRIVATE.includes(r) ? r : ROTTA_INIZIALE;
  mostraVista(rotta);
  if (rotta === 'progress') {
    controllaFattori();
    await apriProgress({ toast });
  }
  if (rotta === 'reports') await apriReports({ toast });
  if (rotta === 'sketch') await apriBozze({ toast });
  if (rotta === 'sicurezza') await Promise.all([caricaStato(), caricaFattori(), caricaChiavi(), caricaPc()]);
}

// ───────────────────────── importazione degli appunti ─────────────────────────

let datiImport = null;

async function suFileImporta() {
  const file = $('fileImporta').files[0];
  $('fileImporta').value = '';
  datiImport = null;
  $('btnImporta').hidden = true;
  $('riepilogoImporta').replaceChildren();
  messaggio('msgImporta', '');
  try {
    datiImport = await importazione.leggiFile(file);
    $('riepilogoImporta').replaceChildren(...datiImport.esami.map((e) => {
      const li = document.createElement('li');
      const n = e.pagine.length;
      li.textContent = `${e.titolo} · ${e.nomeZona} · ${n} ${n === 1 ? 'pagina' : 'pagine'} principali`;
      return li;
    }));
    messaggio('msgImporta', `${file.name}: ${datiImport.esami.length} ${datiImport.esami.length === 1 ? 'esame' : 'esami'}, ${datiImport.pagine} pagine di appunti${datiImport.referti ? `, ${datiImport.referti} pre-referti` : ''}. Controlla e premi «Importa».`);
    $('btnImporta').hidden = false;
  } catch (e) {
    messaggio('msgImporta', e.message, 'fail');
  }
}

async function suImporta() {
  if (!datiImport) return;
  const btn = $('btnImporta');
  occupato(btn, true);
  try {
    const r = await importazione.importa(datiImport, (t) => messaggio('msgImporta', `Importazione: ${t}`), { aggiorna: $('chkAggiornaImport').checked });
    messaggio('msgImporta', `Fatto: ${r.esamiNuovi} esami nuovi, ${r.esamiEsistenti} già presenti, ${r.pagine} pagine e ${r.referti} pre-referti aggiunti${r.aggiornate ? `, ${r.aggiornate} aggiornati` : ''}${r.saltate ? `, ${r.saltate} saltati perché già presenti` : ''}. Li trovi in MRI progress e MRI reports.`, 'ok');
    toast('Appunti importati');
    datiImport = null;
    btn.hidden = true;
  } catch (e) {
    messaggio('msgImporta', `Importazione interrotta: ${messaggioErrore(e)}. Le pagine già scritte restano; rilanciando, quelle presenti vengono saltate.`, 'fail');
  } finally {
    occupato(btn, false);
  }
}

// ───────────────────────── telefono come chiave e PC collegati ─────────────────────────

const ICONA_PC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/></svg>';
const quando = (t) => (t ? new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

function rigaElenco({ icona, nome, info, pulsante, onClick }) {
  const li = document.createElement('li');
  li.className = 'fattore';
  li.innerHTML = `<span class="fattore-ico">${icona}</span><span class="fattore-nome"></span><span class="fattore-info"></span>`;
  li.querySelector('.fattore-nome').textContent = nome;
  li.querySelector('.fattore-info').textContent = info;
  if (pulsante) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-rimuovi';
    b.textContent = pulsante;
    b.addEventListener('click', onClick);
    li.appendChild(b);
  }
  return li;
}

async function caricaChiavi() {
  messaggio('msgChiavi', '');
  const lista = $('listaChiavi');
  try {
    const [elenco, mia] = await Promise.all([chiave.elencoChiavi(), chiave.sessioneQuestoDispositivo()]);
    const attive = elenco.filter((d) => !d.revocato);
    lista.replaceChildren(...attive.map((d) => rigaElenco({
      icona: ICONA_TELEFONO,
      nome: d.session_id === mia ? `${d.nome} (questo dispositivo)` : d.nome,
      info: `registrato ${quando(d.creato)} · ultimo uso ${quando(d.ultimo_uso)}`,
      pulsante: 'Revoca',
      onClick: async () => {
        // eslint-disable-next-line no-alert
        if (!window.confirm(`Revocare «${d.nome}»? Non potrà più approvare accessi né leggere i dati.`)) return;
        if (!await secondoFattore(`Revocare la chiave «${d.nome}»`)) return;
        try { await chiave.revocaChiave(d.id); toast('Chiave revocata'); await caricaChiavi(); } catch (e) { messaggio('msgChiavi', messaggioErrore(e), 'fail'); }
      },
    })));
    const b = $('badgeChiavi');
    b.className = `badge ${attive.length ? 'ok' : 'warn'}`;
    b.textContent = attive.length ? `${attive.length} ${attive.length === 1 ? 'chiave' : 'chiavi'}` : 'nessuna';
    const giaChiave = chiave.modoChiave || attive.some((d) => d.session_id === mia);
    $('registraChiave').hidden = giaChiave;
    const nota = $('notaChiave');
    nota.hidden = !giaChiave;
    nota.textContent = 'Questo dispositivo è una chiave: resta collegato e approva i QR.';
  } catch (e) {
    const manca = e && (e.code === 'PGRST205' || e.code === '42P01');
    messaggio('msgChiavi', manca ? 'Database da aggiornare: esegui supabase/migrations/0004_accesso_qr.sql nel SQL Editor.' : messaggioErrore(e), 'fail');
  }
}

async function suRegistraChiave() {
  const btn = $('btnRegistraChiave');
  if (!await secondoFattore('Registrare questo dispositivo come chiave')) return;
  occupato(btn, true);
  try {
    await chiave.registraChiave($('inNomeChiave').value.trim() || 'Telefono');
    toast('Dispositivo registrato come chiave');
    // ricarico: il client Supabase ora usa la sessione persistente
    setTimeout(() => location.reload(), 600);
  } catch (e) {
    messaggio('msgChiavi', messaggioErrore(e), 'fail');
    occupato(btn, false);
  }
}

async function caricaPc() {
  const lista = $('listaPc');
  try {
    const elenco = await chiave.elencoPc();
    const mia = await chiave.sessioneQuestoDispositivo();
    lista.replaceChildren(...elenco.map((p) => rigaElenco({
      icona: ICONA_PC,
      nome: p.session_id === mia ? `${p.info || 'PC'} (questo PC)` : (p.info || 'PC'),
      info: `entrato ${quando(p.creato)} · scade ${quando(p.scade)}`,
      pulsante: 'Chiudi',
      onClick: async () => {
        if (!await secondoFattore(`Chiudere l'accesso di «${p.info || 'PC'}»`)) return;
        try { await chiave.chiudiPc(p.session_id); toast('Accesso del PC chiuso'); await caricaPc(); } catch (e) { toast(messaggioErrore(e), 'fail'); }
      },
    })));
    const b = $('badgePc');
    b.className = 'badge';
    b.textContent = elenco.length ? `${elenco.length} attivi` : 'nessuno';
  } catch (_) {
    lista.replaceChildren();
    $('badgePc').textContent = '—';
  }
}

async function controllaFattori() {
  try {
    const { verificati } = await auth.fattori();
    $('avvisoUnFattore').hidden = verificati.length >= 2;
  } catch (_) { /* non bloccante */ }
}

function rigaControllo(lista, nome, esito, dettaglio) {
  const li = document.createElement('li');
  li.className = `check ${esito}`;
  li.innerHTML = '<span class="ico"></span><span class="nome"></span><span class="tempo"></span><span class="dett"></span>';
  li.querySelector('.ico').innerHTML = ICONE[esito] || '';
  li.querySelector('.nome').textContent = nome;
  li.querySelector('.dett').textContent = dettaglio;
  lista.appendChild(li);
  return esito;
}

async function caricaStato() {
  const lista = $('listaStato');
  lista.replaceChildren();
  const esiti = [];
  const { data: { user } } = await sb.auth.getUser();

  const aal = await auth.livello();
  const forte = await chiave.accessoForte();
  // metodi usati per entrare (campo «amr» del token): password, totp, otp (QR del telefono)
  let metodi = [];
  try {
    const { data: { session } } = await sb.auth.getSession();
    const p = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    metodi = (p.amr || []).map((m) => m.method);
  } catch (_) { metodi = []; }
  const chiaveQui = chiave.modoChiave ? ' · questo dispositivo è la chiave' : '';
  esiti.push(rigaControllo(lista, 'Accesso abilitato', forte ? 'ok' : 'fail',
    !forte ? 'il database non riconosce questa sessione: esci e rientra'
      : aal.currentLevel === 'aal2' ? `password + codice dell'authenticator${chiaveQui}`
        : metodi.includes('password') ? `password${chiaveQui}`
          : 'approvato dal telefono (vale al massimo 12 ore)'));

  const { verificati } = await auth.fattori();
  esiti.push(rigaControllo(lista, 'Dispositivi registrati', verificati.length >= 2 ? 'ok' : 'warn',
    `${verificati.length} ${verificati.length === 1 ? 'dispositivo' : 'dispositivi'}${verificati.length < 2 ? ' — consigliati almeno 2' : ''}`));

  const db = await sb.from('exams').select('id', { count: 'exact', head: true });
  if (db.error) {
    const mancante = ['PGRST205', '42P01'].includes(db.error.code);
    esiti.push(rigaControllo(lista, 'Database', mancante ? 'warn' : 'fail',
      mancante ? 'tabelle assenti: esegui supabase/migrations/0001_schema_rls.sql nel SQL Editor' : messaggioErrore(db.error)));
  } else {
    esiti.push(rigaControllo(lista, 'Database', 'ok', `accesso consentito · ${db.count ?? 0} esami`));
  }

  const st = await sb.storage.from('media').list(user.id, { limit: 1 });
  esiti.push(rigaControllo(lista, 'Storage immagini', st.error ? 'warn' : 'ok',
    st.error ? `bucket «media»: ${messaggioErrore(st.error)}` : 'bucket privato «media» accessibile'));

  const avanzate = await sb.rpc('accesso_avanzato');
  if (avanzate.error) {
    esiti.push(rigaControllo(lista, 'Impostazioni avanzate', 'warn',
      ['PGRST202', '42883'].includes(avanzate.error.code) ? 'database da aggiornare: esegui supabase/migrations/0008_secondo_fattore_solo_avanzate.sql' : messaggioErrore(avanzate.error)));
  } else {
    esiti.push(rigaControllo(lista, 'Impostazioni avanzate', avanzate.data ? 'ok' : 'skip',
      avanzate.data ? 'codice dell\'authenticator verificato in questa sessione' : 'protette: chiedono il codice dell\'authenticator'));
  }

  const b = $('badgeStato');
  const fail = esiti.includes('fail');
  const warn = esiti.includes('warn');
  b.className = `badge ${fail ? 'fail' : warn ? 'warn' : 'ok'}`;
  b.textContent = fail ? 'da correggere' : warn ? 'con avvisi' : 'tutto a posto';
}

// ───────────────────────── sicurezza ─────────────────────────

const ICONA_TELEFONO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>';

async function caricaFattori() {
  messaggio('msgFattori', '');
  const { verificati } = await auth.fattori();
  const lista = $('listaFattori');
  lista.replaceChildren(...verificati.map((f) => {
    const li = document.createElement('li');
    li.className = 'fattore';
    li.innerHTML = `<span class="fattore-ico">${ICONA_TELEFONO}</span><span class="fattore-nome"></span><span class="fattore-info"></span><button class="btn-rimuovi" type="button">Rimuovi</button>`;
    li.querySelector('.fattore-nome').textContent = f.friendly_name || 'Authenticator';
    li.querySelector('.fattore-info').textContent = `registrato il ${new Date(f.created_at).toLocaleDateString('it-IT')}`;
    const btn = li.querySelector('.btn-rimuovi');
    if (verificati.length < 2) {
      btn.disabled = true;
      btn.title = 'Non puoi rimuovere l\'unico dispositivo: aggiungine prima un altro';
    }
    btn.addEventListener('click', () => rimuovi(f));
    return li;
  }));
  const b = $('badgeFattori');
  b.className = `badge ${verificati.length >= 2 ? 'ok' : 'warn'}`;
  b.textContent = `${verificati.length} attivi`;
}

async function rimuovi(f) {
  // eslint-disable-next-line no-alert
  if (!window.confirm(`Rimuovere «${f.friendly_name || 'Authenticator'}»? Non potrai più usarlo per le impostazioni avanzate.`)) return;
  if (!await secondoFattore(`Rimuovere l'authenticator «${f.friendly_name || 'Authenticator'}»`)) return;
  try {
    await auth.rimuoviFattore(f.id);
    toast('Dispositivo rimosso');
    await caricaFattori();
  } catch (e) {
    messaggio('msgFattori', messaggioErrore(e), 'fail');
  }
}

function apriNuovoFattore(si) {
  $('nuovoFattore').hidden = !si;
  $('rigaAggiungi').hidden = si;
  document.querySelector('[data-registrazione="aggiuntivo"]').replaceChildren();
  $('btnAvviaFattore').hidden = false;
  $('inNomeFattore').disabled = false;
  if (si) { $('inNomeFattore').value = ''; $('inNomeFattore').focus(); }
}

async function avviaNuovoFattore() {
  const nome = $('inNomeFattore').value.trim();
  if (!nome) return scuoti($('inNomeFattore'));
  messaggio('msgFattori', '');
  const { verificati } = await auth.fattori().catch(() => ({ verificati: [] }));
  if (verificati.length && !await secondoFattore('Aggiungere un nuovo authenticator')) return;
  try {
    const dati = await auth.iniziaRegistrazione(nome);
    stato.registrazione = { factorId: dati.factorId };
    $('btnAvviaFattore').hidden = true;
    $('inNomeFattore').disabled = true;
    await montaRegistrazione(document.querySelector('[data-registrazione="aggiuntivo"]'), dati, 'msgFattori');
    toast(`«${nome}» attivato`);
    apriNuovoFattore(false);
    await caricaFattori();
  } catch (e) {
    messaggio('msgFattori', messaggioErrore(e), 'fail');
  }
}

async function annullaNuovoFattore() {
  if (stato.registrazione) await auth.annullaRegistrazione(stato.registrazione.factorId);
  stato.registrazione = null;
  apriNuovoFattore(false);
}

// ───────────────────────── uscita ─────────────────────────

async function esci(scope = 'local', motivo = '', chiesto = false) {
  // sul telefono chiave «Esci» lo toglie dalle chiavi: chiedo conferma
  if (chiesto && chiave.modoChiave) {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Uscendo, questo telefono smette di essere la chiave per i PC. Per riattivarlo serviranno di nuovo password e codice. Continuare?')) return;
    try {
      const mia = await chiave.sessioneQuestoDispositivo();
      const elenco = await chiave.elencoChiavi();
      const d = elenco.find((x) => x.session_id === mia && !x.revocato);
      if (d) await chiave.revocaChiave(d.id);
    } catch (_) { /* si esce comunque */ }
  }
  if (stato.registrazione) await auth.annullaRegistrazione(stato.registrazione.factorId);
  stato.registrazione = null;
  // prima di chiudere la sessione salva la pagina di appunti aperta
  if (stato.dentro) { try { await salvaInSospeso(); await salvaRefertoInSospeso(); } catch (_) { /* si esce comunque */ } }
  chiudiSessioneEsgar();
  try {
    await auth.esci(scope);
  } catch (_) { /* la sessione locale è comunque cancellata */ }
  vaiAlLogin(motivo || (scope === 'global' ? 'Sei uscito da tutti i dispositivi.' : 'Sei uscito.'));
}

// ───────────────────────── profilo in alto a destra ─────────────────────────

function chiudiMenuProfilo() {
  const m = $('menuProfilo');
  if (!m || m.hidden) return;
  m.hidden = true;
  $('btnProfilo').setAttribute('aria-expanded', 'false');
}

function apriMenuProfilo() {
  $('menuProfilo').hidden = false;
  $('btnProfilo').setAttribute('aria-expanded', 'true');
  const primo = $('menuProfilo').querySelector('.profilo-voce');
  if (primo) primo.focus();
}

async function mostraProfilo() {
  let user = null;
  try { ({ data: { user } } = await sb.auth.getUser()); } catch (_) { user = null; }
  const m = (user && user.user_metadata) || {};
  const email = (user && user.email) || '';
  const nome = [m.nome, m.cognome].filter(Boolean).join(' ');
  const iniziali = nome ? `${(m.nome || '')[0] || ''}${(m.cognome || '')[0] || ''}` : email.slice(0, 2);
  $('profiloIniziali').textContent = (iniziali || '··').toUpperCase();
  $('profiloNome').textContent = nome ? (m.titolo ? `${m.titolo} ${nome}` : nome) : 'Account StructuRad';
  $('profiloEmail').textContent = email;
}

// ───────────────────────── accesso condiviso fra le metodiche ─────────────────────────
//
// Uscita o ingresso fatti in un altro hub (o in un'altra scheda): quando la scheda torna
// in primo piano si allinea alla sessione salvata nel browser.

let allineamento = null;
function allinea() {
  if (allineamento || document.hidden) return;
  allineamento = (async () => {
    const salvata = sessioneSalvata();
    if (stato.dentro && !salvata) {
      chiudiSessioneEsgar();
      vaiAlLogin('Sei uscito (da questa o da un\'altra metodica StructuRad).');
    } else if (!stato.dentro && salvata && !$('viste').querySelector('[data-vista="login"]').hidden) {
      await instrada();
    }
  })().catch(() => {}).finally(() => { allineamento = null; });
}
document.addEventListener('visibilitychange', allinea);
window.addEventListener('focus', allinea);
setInterval(() => { if (stato.dentro) allinea(); }, 15000);

// ───────────────────────── avvio ─────────────────────────

function collega() {
  $('formLogin').addEventListener('submit', suLogin);
  $('formMfa').addEventListener('submit', suMfa);
  $('inCodice').addEventListener('input', (e) => {
    e.target.value = soloCifre(e.target.value);
    if (e.target.value.length === 6) $('formMfa').requestSubmit();
  });
  $('btnEsci').addEventListener('click', () => { chiudiMenuProfilo(); esci('local', '', true); });
  $('btnProfilo').addEventListener('click', (e) => { e.stopPropagation(); if ($('menuProfilo').hidden) apriMenuProfilo(); else chiudiMenuProfilo(); });
  $('menuProfilo').addEventListener('click', (e) => { if (e.target.closest('a')) chiudiMenuProfilo(); });
  document.addEventListener('click', (e) => { if (!e.target.closest('#profilo')) chiudiMenuProfilo(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('menuProfilo').hidden) { chiudiMenuProfilo(); $('btnProfilo').focus(); } });
  $('btnAggiungiFattore').addEventListener('click', () => apriNuovoFattore(true));
  $('btnAvviaFattore').addEventListener('click', avviaNuovoFattore);
  $('btnAnnullaFattore').addEventListener('click', annullaNuovoFattore);
  $('btnAltriMetodi').addEventListener('click', () => mostraPannelloLogin('password'));
  $('btnTornaQr').addEventListener('click', () => mostraPannelloLogin('qr'));
  $('btnRegistraChiave').addEventListener('click', suRegistraChiave);
  $('formCodiceAvanzate').addEventListener('submit', suCodiceAvanzate);
  $('btnAnnullaCodice').addEventListener('click', () => { if (codiceInCorso) codiceInCorso(false); });
  $('dlgCodice').addEventListener('cancel', () => { if (codiceInCorso) codiceInCorso(false); });
  $('inCodiceAvanzate').addEventListener('input', (e) => {
    e.target.value = soloCifre(e.target.value);
    if (e.target.value.length === 6) $('formCodiceAvanzate').requestSubmit();
  });
  $('btnScegliImporta').addEventListener('click', () => $('fileImporta').click());
  $('fileImporta').addEventListener('change', suFileImporta);
  $('btnImporta').addEventListener('click', suImporta);
  $('btnApprova').addEventListener('click', () => suDecisione(true));
  $('lnkHubApprova').addEventListener('click', (e) => {
    e.preventDefault();
    stato.approva = null;
    history.replaceState(null, '', `${location.pathname}#/progress`);
    instrada();
  });
  $('btnRifiuta').addEventListener('click', () => suDecisione(false));
  $('inNomeFattore').addEventListener('keydown', (e) => { if (e.key === 'Enter') avviaNuovoFattore(); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-azione]');
    if (!a) return;
    if (a.dataset.azione === 'annulla-login' || a.dataset.azione === 'esci-locale') esci('local', '', a.dataset.azione === 'esci-locale');
    if (a.dataset.azione === 'esci-ovunque') {
      // eslint-disable-next-line no-alert
      if (window.confirm('Chiudere tutte le sessioni aperte, su ogni dispositivo? Anche il telefono chiave andrà registrato di nuovo.')) {
        secondoFattore('Uscire da tutti i dispositivi').then((ok) => { if (ok) esci('global', '', true); });
      }
    }
  });
  window.addEventListener('hashchange', suRotta);
  window.addEventListener('resize', () => { if (stato.dentro) aggiornaDock(rottaCorrente() || ROTTA_INIZIALE); });

  if (sb) {
    sb.auth.onAuthStateChange((evento) => {
      // es. token revocato da «Esci da tutti i dispositivi» su un altro PC
      if (evento === 'SIGNED_OUT' && stato.dentro) {
        chiudiSessioneEsgar();
        sessionStorage.clear();
        pulisciAccesso();
        vaiAlLogin('Sessione terminata.');
      }
    });
  }
}

/**
 * Se il browser ha caricato una versione vecchia del sito (cache), ricarica la pagina
 * con un indirizzo nuovo: versione.json si legge sempre dal server, senza cache.
 * Restituisce true se sta ricaricando.
 */
async function controllaVersione() {
  try {
    const r = await fetch('versione.json', { cache: 'no-store' });
    if (!r.ok) return false;
    const { versione } = await r.json();
    if (!versione || versione === APP.versione) return false;
    const chiaveRicarica = 'mrinsight.ricarica';
    if (sessionStorage.getItem(chiaveRicarica) === versione) return false; // già tentato: niente cicli
    sessionStorage.setItem(chiaveRicarica, versione);
    location.replace(`${location.pathname}?v=${encodeURIComponent(versione)}${location.hash}`);
    return true;
  } catch (_) {
    return false; // senza rete si prosegue con quello che c'è
  }
}

/**
 * Sfondo della pagina di accesso: colonne di «STRUCTURAD» in SVG.
 * Ogni lettera è solo contorno: un tratto sottile la percorre disegnandola, poi la cancella;
 * l'effetto scende lungo la colonna lettera dopo lettera, con opacità alternate.
 * Le colonne pari scorrono verso il basso con la parola dritta, le dispari verso l'alto con la parola rovesciata.
 */
function montaSfondoFirma() {
  const NS = 'http://www.w3.org/2000/svg';
  const PAROLA = 'STRUCTURAD';
  const INVERSA = [...PAROLA].reverse().join('');
  const PASSO = 118; // altezza di una lettera nel viewBox
  const RIPETIZIONI = 3; // parole per copia
  const svgColonna = (parola) => {
    const lettere = Array(RIPETIZIONI).fill(parola).join('');
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 100 ${lettere.length * PASSO}`);
    svg.setAttribute('class', 'firma-svg');
    svg.setAttribute('aria-hidden', 'true');
    [...lettere].forEach((c, k) => {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', '50');
      t.setAttribute('y', String((k + 1) * PASSO - 24));
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('class', `firma-lettera onda-${k % 10}`);
      t.textContent = c;
      svg.appendChild(t);
    });
    return svg;
  };
  document.querySelectorAll('[data-sfondo-firma]').forEach((box) => {
    const colonne = [];
    for (let i = 0; i < 7; i++) {
      const col = document.createElement('div');
      col.className = `firma-colonna ${i % 2 ? 'sale' : 'scende'} velocita-${i % 3} sfasata-${i % 4}`;
      // due copie identiche una sotto l'altra: lo scorrimento del 50% torna al punto di partenza senza salti
      col.append(svgColonna(i % 2 ? INVERSA : PAROLA), svgColonna(i % 2 ? INVERSA : PAROLA));
      colonne.push(col);
    }
    box.replaceChildren(...colonne);
  });
}

async function avvia() {
  if (await controllaVersione()) return;
  const v = document.getElementById('versioneSito');
  if (v) v.textContent = APP.versione;
  montaSfondoFirma();
  document.querySelectorAll('[data-logo]').forEach((el) => inserisciLogo(el));
  inserisciLogo($('navLogo'), { disegna: false });
  collega();
  try {
    await instrada();
  } catch (e) {
    vaiAlLogin(messaggioErrore(e), 'fail');
  }
}

avvia();
