# MRInsight · by StructuRad

Hub web personale per la risonanza magnetica: pre-referti, protocolli, appunti e score organizzati per esame.

- **Frontend statico** (GitHub Pages): HTML, CSS e JavaScript senza build.
- **Supabase** per autenticazione, database e immagini.
- **Nessun contenuto privato nel repository**: qui c'è solo il codice. I contenuti stanno in Supabase, protetti da RLS (solo le proprie righe, solo con un accesso valido; il codice dell'authenticator per le impostazioni avanzate).
- **Nessun dato paziente**: si salvano solo modelli generici. Il referto compilato resta nel browser e si copia nel PACS.

## Struttura

```
index.html                 app: accesso, codice per le impostazioni avanzate, area privata
test.html                  diagnostica di rete (fase 1)
assets/css/                stile StructuRad in blu
assets/js/config.js        URL progetto + chiave PUBLISHABLE (pubblici)
assets/js/                 moduli ES
assets/img/                logo StructuRad
assets/models/corpo.bin    avatar maschile (BodyParts3D, CC BY 4.0)
assets/models/corpo-donna.bin  avatar femminile (Human Reference Atlas, NIH, CC BY 4.0)
assets/models/distretti/   modelli 3D dei distretti (BodyParts3D; seno e pelvi-donna: Human Reference Atlas; CC BY 4.0)
vendor/                    supabase-js in copia locale (nessun CDN)
tools/                     script di sviluppo (non pubblicati nel sito)
supabase/migrations/       migrazioni SQL da eseguire nel SQL Editor
supabase/functions/        Edge Function «accesso-qr» (accesso con QR)
.github/workflows/         keep-alive del progetto (piano Free)
```

## Fasi

1. ✅ Pagina di test: sito e Supabase raggiungibili dal PC di reparto
2. ✅ Login con email, password e TOTP; RLS su tutte le tabelle e sullo storage
3. ✅ MRI progress: mappa 3D del corpo (fissa, zoom scenico sulla zona), sezione di ogni distretto con il suo modello 3D, esami per zona
4. ✅ Appunti di ogni esame: pagine e sottopagine con editor a blocchi (testo, titoli, elenchi, checklist, pitfall, nota, tabella, fonti), viste 3D ad alta risoluzione del distretto e immagini dei tuoi casi (ricodificate in WebP senza metadati, bucket privato)
5. ✅ MRI reports: pre-referti modificabili per esame (scelte, misure, sì/no, testo libero) che compongono il testo da copiare nel PACS
6. Collegamenti ⓘ dal pre-referto agli appunti
7. Backup: esportazione completa, immagini comprese
8. ✅ Accesso con QR approvato dal telefono
9. ✅ Secondo fattore solo per le impostazioni avanzate (migrazione 0008)

## Creare il progetto Supabase

1. Su [supabase.com](https://supabase.com) attiva l'**MFA sul tuo account Supabase** (Account → Security) e salva i recovery codes: servono per rientrare se perdi il telefono.
2. **New project**: nome `MRInsight`, regione **Central EU (Frankfurt)**. Salva la password del database in un password manager.
3. **Authentication → Sign In / Providers**: lascia attivo Email e **disattiva "Allow new users to sign up"**.
4. **Authentication → Users → Add user → Create new user**: inserisci la tua email e una password lunga, con conferma automatica. La creazione dalla dashboard funziona anche con la registrazione disattivata.
5. **Project Settings → API Keys**: copia **Project URL** e **Publishable key** (`sb_publishable_…`). La chiave secret non va mai copiata nel sito.
6. Apri `test.html`, incolla i due valori e premi **Verifica connessione**. Se tutto è verde, inseriscili in `assets/js/config.js`.

## Fase 2: database e accesso

1. In Supabase apri **SQL Editor → New query**, incolla tutto il contenuto di `supabase/migrations/0001_schema_rls.sql` e premi **Run**. Il risultato atteso è "Success. No rows returned".
2. Inserisci URL e chiave publishable in `assets/js/config.js`, poi pubblica.
3. Apri il sito e accedi con email e password. Al primo accesso MRInsight chiede di registrare l'app authenticator: inquadri il QR e inserisci il codice.
4. Vai in **Sicurezza → Aggiungi dispositivo** e registra un **secondo** dispositivo, per esempio un tablet o un secondo telefono. In alternativa stampa la chiave mostrata sotto il QR e conservala in un luogo sicuro.
5. In **Esami → Stato dell'accesso** tutte le voci devono essere verdi, tranne *Impostazioni avanzate*, che resta grigia finché non si inserisce il codice.
6. **Actions → Keep-alive Supabase → Run workflow**: verifica che il ping funzioni.

### Migrazione 0002: zone degli esami

In **SQL Editor → New query** incolla `supabase/migrations/0002_zone_esami.sql` e premi **Run**. Aggiunge la zona anatomica agli esami; le policy RLS restano quelle della 0001.

### Migrazione 0003: pagine di appunti

Incolla `supabase/migrations/0003_pagine_appunti.sql` nel SQL Editor e premi **Run**. Aggiunge le sottopagine e una regola che impedisce di agganciare una pagina a un esame o a una pagina altrui. La cronologia salva una versione al massimo ogni 10 minuti (le ultime 50 per pagina).

### Fase 7: accesso con QR dal telefono

**1. Database.** Nel SQL Editor incolla `supabase/migrations/0004_accesso_qr.sql` e premi **Run**, poi fai lo stesso con `0005_permessi_funzione.sql` (permessi della funzione).

**2. Edge Function.** In Supabase apri **Edge Functions → Deploy a new function → Via Editor**:
- nome: `accesso-qr` (esattamente così);
- cancella il codice di esempio, incolla tutto `supabase/functions/accesso-qr/index.ts` e premi **Deploy function**.

La funzione usa la chiave secret che Supabase le fornisce da solo come variabile d'ambiente: non va copiata da nessuna parte. Se il PC mostra un errore 401 «Invalid JWT», nelle impostazioni della funzione disattiva la verifica JWT (la funzione controlla da sé chi la chiama).

**3. Registra il telefono come chiave** (una volta sola):
1. sul telefono apri il sito **nel browser che si apre quando inquadri un QR** (Safari su iPhone, di solito Chrome su Android);
2. accedi con email e password;
3. **Sicurezza → Telefono come chiave → Registra questo dispositivo come chiave**, poi il codice dell'app authenticator.

Da quel momento il telefono resta collegato. Proteggilo con il blocco schermo: è la tua chiave.

**4. Accesso dal PC.** Apri il sito: compare un QR con un codice di 2 cifre. Inquadralo con la fotocamera del telefono, controlla che il codice coincida e premi **Approva**. Il PC entra da solo.

Come funziona:
- il QR contiene solo l'identificativo della richiesta; il segreto per ritirare la sessione resta nel PC che l'ha creata;
- l'Edge Function verifica che chi approva sia un telefono registrato e non revocato, poi crea per il PC una sessione nuova e la registra in `sessioni_approvate`;
- l'accesso di un PC approvato dal telefono vale al massimo 12 ore, e finisce prima chiudendo il browser o con «Esci»;
- in **Sicurezza** vedi i PC collegati (con «Chiudi») e le chiavi (con «Revoca»); una chiave revocata non approva più e non legge più i dati;
- email e password restano come metodo alternativo («Altri metodi»); per registrare un nuovo telefono serve anche il codice dell'app authenticator.

### Migrazione 0010: zona seno

Incolla `supabase/migrations/0010_zona_seno.sql` nel SQL Editor e premi **Run** prima di creare esami nella zona **Seno**: aggiunge `seno` alle zone ammesse. La mappa ha l'interruttore **Uomo / Donna**: il seno c'è solo nell'avatar femminile (sceglierlo dall'elenco passa da solo alla donna) e la pelvi mostra prostata o utero e ovaie secondo l'avatar.

### Migrazione 0009: metodica degli esami (CTomos)

Incolla `supabase/migrations/0009_metodica_tc.sql` nel SQL Editor e premi **Run**, **prima** di pubblicare questa versione di MRInsight: da qui in poi l'app chiede solo gli esami con metodica `'rm'`.
- [CTomos](https://github.com/radios4ndbox-bot/CTomos) (tc.structurad.it), l'hub TC, usa questo stesso progetto: stesso account, stessi telefoni-chiave, stesso authenticator. I suoi esami hanno metodica `'tc'` e qui non compaiono, e viceversa.
- Gli esami già presenti diventano `'rm'`. Si aggiungono le zone `collo`, `torace` e `vasi`, usate da CTomos.
- Dopo la migrazione ripubblica l'Edge Function `accesso-qr`: ora ammette anche `https://tc.structurad.it`.

### Migrazione 0008: secondo fattore solo per le impostazioni avanzate

Incolla `supabase/migrations/0008_secondo_fattore_solo_avanzate.sql` nel SQL Editor e premi **Run**.
- **Per entrare** (MRInsight, Sketch, tool ESGAR) bastano email e password, oppure il QR approvato dal telefono.
- **Il codice dell'app authenticator** si chiede solo per le impostazioni avanzate, in **Sicurezza**: registrare o revocare un telefono chiave, chiudere l'accesso di un PC, aggiungere o rimuovere un authenticator, «Esci da tutti i dispositivi». Una volta inserito vale per il resto della sessione.
- Il database lo controlla da sé: con la sola password le modifiche a chiavi e PC vengono rifiutate (`private.secondo_fattore_verificato()`, `public.accesso_avanzato()`).
- Prima di eseguire la 0008 le app continuano a chiedere il codice all'ingresso, come prima.

### Migrazione 0006: StructuRad Sketch

Incolla `supabase/migrations/0006_sketch.sql` nel SQL Editor e premi **Run**. Crea le tabelle `sketch_note` (le note scritte in reparto con l'app Sketch) e `sketch_bozze` (le bozze create da Claude, da rivedere e pubblicare qui). Stesse protezioni delle altre tabelle: solo le proprie righe e solo con un accesso valido. Le bozze le crea solo l'Edge Function `sketch-bozza`; da qui si può solo cambiarne lo stato, collegarle alla pagina pubblicata o eliminarle.

**Migrazione 0007: bozze a mano.** Incolla `supabase/migrations/0007_sketch_bozze_manuali.sql` e premi **Run**. Permette all'app Sketch di salvare le bozze ottenute con il copia e incolla nell'app Claude (fase 1, senza API e senza costi), ma solo con `modello = 'manuale'`.

**Edge Function `sketch-bozza`** (fase 2, facoltativa: bozze automatiche con Claude Sonnet 5.5 tramite API, a pagamento sulla Console di Anthropic; oggi non pubblicata):
1. Nella Console di Anthropic crea una chiave API; in Supabase apri **Edge Functions → Secrets** e aggiungi `ANTHROPIC_API_KEY` con quel valore. La chiave sta solo lì: mai nel sito né nel repository.
2. **Edge Functions → Deploy a new function → Via Editor**, nome `sketch-bozza`, incolla tutto `supabase/functions/sketch-bozza/index.ts` e premi **Deploy function**. Qui la verifica JWT resta **attiva**: la funzione accetta solo utenti collegati.
3. Limiti: da 1 a 10 note dello stesso distretto per bozza, 50 bozze ogni 24 ore. Prima di chiamare Claude controlla che il testo non sembri contenere dati di pazienti (date complete, numeri lunghi, codici fiscali, nomi dopo «paziente» o «sig.»).

### Strumenti esterni

In **MRI reports → Strumenti** (e nella sezione del distretto Pelvi) c'è **RM retto · ESGAR**, il tool `Tool-beta-RM-Rectal`, che si apre **a pagina intera** su `https://rm.structurad.it/retto/`. L'elenco è in `assets/js/config.js` (`STRUMENTI`).

La cartella `retto/` è una **copia** del repository del tool: non si modifica a mano. Per aggiornarla, dopo aver aggiornato il tool:
```
node tools/aggiorna-retto.mjs          # copia index.html, telefono.html, manifest e icone da ../ESGAR/Tool-beta-RM-Rectal
node tools/versiona.mjs <versione>
```

**Accesso automatico** (`accessoStructuRad: true` in `STRUMENTI`, codice in `assets/js/esgar.js`): il tool entra da solo, senza il QR del telefono, anche in una finestra nuova.
- Il profilo (titolo, nome, cognome) sta nei metadati dell'account Supabase (`user_metadata`). Se manca, il clic sul tool apre prima un piccolo modulo; l'icona accanto al tool («Nome sui referti») lo modifica.
- Il tool sta sulla stessa origine di MRInsight: quando si entra in MRInsight MRInsight scrive in `localStorage` la sessione del tool (`structurad.esgar.sessione`, `fonte: 'structurad'`) con il profilo; il tool la legge in ogni finestra. L'id del profilo è fisso: `op-` + i primi 12 caratteri dell'id dell'account.
- La sessione del tool vale finché è attivo l'accesso unificato StructuRad, al massimo 12 ore, e si toglie quando si esce da MRInsight o da CTomos (o da un altro dispositivo): il tool esce in ogni finestra.
- Non dà i diritti di amministratore del tool (servono ancora il telefono e il suo codice dispositivo) e non dà accesso ai dati: quelli restano protetti dalla RLS.
- Il tool sulla stessa origine può leggere i dati del browser di MRInsight: è accettabile perché è codice dell'autore, senza script esterni, ma ogni aggiornamento della copia va fatto solo dal repository del tool.

### Immagini negli appunti

- **Vista 3D**: immagine generata nel browser dal modello del distretto (1800 px), con le strutture scelte evidenziate e la legenda. «Configura vista» apre il modello per scegliere angolo e strutture.
- **Immagine**: scegli un file o incollalo con Ctrl+V. Viene ridisegnata e ricodificata in WebP (lato massimo 2560 px), cosa che elimina EXIF e ogni altro metadato, poi salvata nel bucket privato `media` nella cartella del tuo utente. Si vede tramite indirizzi firmati validi un'ora.
- **Attenzione**: il testo scritto dentro l'immagine (nome, ID, data) non viene tolto. Ritaglialo prima di caricarla.

### Come funziona la protezione

- Ogni tabella ha due policy:
  - una **permissiva**: solo le righe con `user_id = auth.uid()`;
  - una **restrittiva**: solo con un accesso valido (`private.is_strong_auth()`).
- Senza login il database non restituisce né accetta nulla.
- Lo stesso vale per il bucket privato `media`: i file sono in `<user_id>/…`.
- Il controllo è in un'unica funzione, `private.is_strong_auth()` (dalla 0008): accetta le sessioni entrate con la password (campo `amr` del token) e quelle dei PC approvati dal telefono, non chiuse e non scadute; mai quelle di una chiave revocata.
- Le impostazioni avanzate (revocare o eliminare una chiave, chiudere un PC) hanno una policy restrittiva in più: solo con `aal2`, cioè password più codice dell'authenticator. Registrare un telefono come chiave chiede `aal2` dalla 0004.
- Il ruolo `anon` non ha accesso a nessuna tabella. Dal browser senza login si possono chiamare solo `ping()`, che restituisce l'ora, e l'Edge Function `accesso-qr` per creare una richiesta di accesso (massimo 30 al minuto).
- Supabase non permette di registrare un nuovo fattore con la sola password se ne esiste già uno verificato.

### Recupero dell'accesso

| Situazione | Cosa fare |
|---|---|
| Telefono perso, secondo dispositivo disponibile | Accedi con il secondo dispositivo, poi Sicurezza → rimuovi quello perso e registra il nuovo telefono. |
| Nessun dispositivo, ma hai la chiave stampata | Aggiungila a una nuova app authenticator: genera gli stessi codici. |
| Nessun dispositivo e nessuna chiave | Accedi a supabase.com (usa i recovery codes dell'account se serve) → SQL Editor → `delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'TUA_EMAIL');`. Al login successivo registri un nuovo fattore. Fallo subito dopo aver eseguito la query. |
| Password dimenticata | SQL Editor → `update auth.users set encrypted_password = extensions.crypt('NUOVA_PASSWORD', extensions.gen_salt('bf')) where email = 'TUA_EMAIL';`. Il reset via email arriverà in una fase successiva. |

## Intro di apertura

All'apertura una pila FLAIR assiale scorre per circa un secondo, dai ventricoli al centro semiovale, e intanto «StructuRad» compare come una lesione iperintensa: piccoli focolai a margini sfumati che crescono fetta dopo fetta. Dura circa 1,8 secondi.

- Compare una volta per sessione del browser. Non compare dopo una ricarica, con «indietro» o tornando da ESGAR.
- Un tocco o un tasto la saltano.
- Con «riduci movimento» attivo nel sistema si vede solo l'ultima fetta, ferma, per meno di un secondo.
- Se le immagini non arrivano entro 1,5 secondi, l'intro si chiude da sola.
- Codice: `assets/js/intro-avvio.js` (nel `<head>`: decide prima del primo disegno), `assets/js/intro.js` e `assets/css/intro.css`. La CSP non ammette stili inline, per cui gli stili si impostano solo da JavaScript.
- Immagini: `assets/img/intro/`, 11 fette WebP, circa 85 kB in tutto. Vengono da Radiopaedia con licenza CC BY-NC-SA 3.0; l'intro mostra il credito con il link al caso (dettagli nel README della cartella).

## Accesso unificato StructuRad

MRInsight (rm.structurad.it), CTomos (tc.structurad.it) e il tool ESGAR usano **un solo accesso**: entri in un hub e sei dentro anche negli altri.

- La sessione Supabase sta nei cookie `structurad-auth.0`, `.1`, … del dominio `.structurad.it` (`Secure`, `SameSite=Lax`), divisa in pezzi da 3000 caratteri (`assets/js/sb.js`). Fuori da structurad.it (server locale, github.io) resta il comportamento di prima, solo per quell'indirizzo.
- **PC:** cookie di sessione, spariscono chiudendo il browser. Nessun logout per inattività.
- **Telefono chiave:** cookie persistenti (400 giorni) più `structurad-chiave=1`: resta collegato e approva i QR di MRInsight e di CTomos.
- **Esci** (menu del profilo in alto a destra) chiude la sessione e cancella i cookie: si esce da tutte le metodiche. Le altre schede se ne accorgono tornando in primo piano (o entro 15 secondi); una scheda ferma sull'accesso entra da sola se nel frattempo hai fatto l'accesso altrove.
- Le sessioni salvate prima dell'accesso unificato (`mrinsight-auth`, `ctomos-auth`) passano da sole nei cookie al primo caricamento. Il telefono chiave registrato su rm.structurad.it diventa chiave per tutte le metodiche appena apri rm.structurad.it sul telefono.
- I cookie viaggiano con le richieste ai siti StructuRad, serviti da GitHub Pages: lo stesso server che pubblica il codice delle app.

## Nuova versione (cache dei browser)

Prima di ogni pubblicazione: `node tools/versiona.mjs 0.9.1` (con il numero nuovo). Lo strumento aggiunge `?v=<versione>` a tutti i moduli tramite una import map, aggiorna l'impronta nella CSP e scrive `versione.json`. All'apertura il sito legge `versione.json` senza cache e, se la pagina caricata è più vecchia, si ricarica da solo una volta.

## Pubblicare su GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
L'indirizzo è **https://rm.structurad.it/** (diagnostica su `https://rm.structurad.it/test.html`); il vecchio `https://radios4ndbox-bot.github.io/MRInsight/` reindirizza lì. Il portale StructuRad, con le altre metodiche, è su **https://structurad.it/** (repository separato).

### Dominio structurad.it e sottodominio rm

1. Presso Aruba, nei DNS di `structurad.it`:

   | Tipo | Nome | Valore | A cosa serve |
   |---|---|---|---|
   | A | @ | 185.199.108.153 | portale |
   | A | @ | 185.199.109.153 | portale |
   | A | @ | 185.199.110.153 | portale |
   | A | @ | 185.199.111.153 | portale |
   | AAAA | @ | 2606:50c0:8000::153 | portale |
   | AAAA | @ | 2606:50c0:8001::153 | portale |
   | AAAA | @ | 2606:50c0:8002::153 | portale |
   | AAAA | @ | 2606:50c0:8003::153 | portale |
   | CNAME | www | radios4ndbox-bot.github.io | portale |
   | CNAME | rm | radios4ndbox-bot.github.io | MRInsight |

   Togli i record A/AAAA o di «parcheggio» già presenti su `@` e `www`. I sottodomini non costano nulla.
2. Consigliato: GitHub → foto profilo → **Settings → Pages → Add a domain** → `structurad.it`, e aggiungi ai DNS il record TXT indicato (protegge anche i sottodomini).
3. Quando i DNS sono attivi: repository **MRInsight → Settings → Pages → Custom domain** → `rm.structurad.it` → Save, poi **Enforce HTTPS**. Nel repository del portale lo stesso con `structurad.it`.
4. In Supabase ripubblica la funzione `accesso-qr` (contiene `rm.structurad.it` tra le origini ammesse).
5. Registra di nuovo il telefono come chiave aprendo **rm.structurad.it**: la sessione del telefono è legata all'indirizzo del sito.

## Piano Free di Supabase

- Il progetto va in pausa **dopo 1 settimana di inattività**. Si riattiva con un clic dalla dashboard.
- Il piano Free **non ha backup automatici**: l'esportazione della fase 6 è il tuo backup.
- Non c'è logout per inattività: si esce con «Esci» dal profilo in alto a destra o chiudendo il browser.

## Licenze

`vendor/supabase-js-*.umd.js` è distribuito con licenza MIT (vedi `vendor/supabase-js.LICENSE`).
`vendor/qrcode-generator-1.4.4.js` (Kazuhiko Arase) è distribuito con licenza MIT (vedi `vendor/qrcode-generator.LICENSE`).
Il modello 3D `assets/models/corpo.bin` è ricavato da BodyParts3D, © The Database Center for Life Science, licenza CC BY 4.0; l'avatar femminile (`corpo-donna.bin`), il seno e la pelvi femminile dal Human Reference Atlas (HuBMAP, NIH), licenza CC BY 4.0 (dettagli in `assets/models/ATTRIBUTION.md`).
Le fette FLAIR dell'intro (`assets/img/intro/`) sono del caso Radiopaedia rID 153576 (Mohd Radhwan Bin Abidin), licenza CC BY-NC-SA 3.0, ridimensionate e convertite in WebP: le versioni modificate restano sotto la stessa licenza.
Il logo StructuRad appartiene all'autore.
