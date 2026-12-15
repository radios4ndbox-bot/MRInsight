// MRInsight — motore 3D condiviso (WebGL senza librerie).
// Usato dalla mappa del corpo (fissa, con zoom scenico) e dai modelli dei distretti (interattivi).
//
// creaScena(contenitore, url, opzioni) → { parti, seleziona, evidenzia, inquadra, reimposta, distruggi }
// opzioni: {
//   stile(parte) → { colore:[r,g,b], alpha, rim, trasparente, selezionabile },
//   interattivo: bool  (trascina per ruotare, rotella per lo zoom),
//   vista: { yaw, pitch, distanza }  (distanza in multipli della dimensione del modello),
//   etichetta(parte) → testo mostrato al passaggio,
//   onPassaggio(id), onClic(id)
// }

// Precisione: sui telefoni «mediump» nel fragment shader è un float a 16 bit (massimo ~65.000).
// I modelli sono in millimetri e la camera sta a migliaia di mm: normalize(vPos) elevava al quadrato
// valori ~10^7, andava in overflow e i pixel uscivano NaN/trasparenti (sul PC mediump è a 32 bit).
// Per questo vPos esce dal vertex shader (sempre a 32 bit) già diviso per la dimensione del modello,
// e il fragment shader usa highp dove il telefono lo supporta.
const VS = `
attribute vec3 q; attribute vec3 n;
uniform vec3 uMin; uniform vec3 uExt; uniform mat4 uP; uniform mat4 uV; uniform mat3 uN; uniform float uScala;
varying vec3 vN; varying vec3 vPos;
void main(){
  vec4 p = uV * vec4(uMin + q * uExt, 1.0);
  vPos = p.xyz / uScala; vN = uN * n;
  gl_Position = uP * p;
}`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 uCol; uniform float uAlpha; uniform float uRim;
varying vec3 vN; varying vec3 vPos;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(-vPos);
  if (dot(N, V) < 0.0) N = -N;
  vec3 L = normalize(vec3(0.35, 0.55, 0.75));
  float d = max(dot(N, L), 0.0);
  float d2 = max(dot(N, normalize(vec3(-0.6, 0.2, 0.4))), 0.0) * 0.25;
  float s = pow(max(dot(N, normalize(L + V)), 0.0), 40.0);
  float r = pow(1.0 - max(dot(N, V), 0.0), 2.2);
  vec3 c = uCol * (0.34 + 0.62 * d + d2) + vec3(s * 0.22);
  gl_FragColor = vec4(c + uCol * r * uRim, uAlpha + r * uRim * 0.55);
}`;
const FS_ID = `precision mediump float; uniform vec3 uCol; void main(){ gl_FragColor = vec4(uCol, 1.0); }`;

// ───────── matrici (colonne) ─────────
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
};
const prospettiva = (fov, asp, n, f) => {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
};
const trasla = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const mat3 = (m) => new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
const morbido = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const cache = new Map(); // url → Promise del modello già letto

function leggiModello(buf) {
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'MRIC') throw new Error('modello non valido');
  const lung = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, lung)));
  const base = 8 + lung;
  const ext = header.max.map((m, i) => m - header.min[i]);
  const parti = header.parti.map((p) => {
    const q = new Uint16Array(buf, base + p.voff, p.nv * 3);
    const idx = p.i32 ? new Uint32Array(buf, base + p.ioff, p.ni) : new Uint16Array(buf, base + p.ioff, p.ni);
    const P = new Float32Array(p.nv * 3);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < P.length; k++) {
      const a = k % 3;
      P[k] = header.min[a] + (q[k] / 65535) * ext[a];
      if (P[k] < lo[a]) lo[a] = P[k];
      if (P[k] > hi[a]) hi[a] = P[k];
    }
    const nrm = new Float32Array(p.nv * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
    }
    for (let k = 0; k < nrm.length; k += 3) {
      const l = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]) || 1;
      nrm[k] /= l; nrm[k + 1] /= l; nrm[k + 2] /= l;
    }
    return { ...p, q, idx, nrm, centro: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], dimensione: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) };
  });
  return { header, ext, parti };
}

export function caricaModello(url) {
  const chiave = String(url);
  if (!cache.has(chiave)) {
    // no-cache: il browser riusa la copia locale solo se il server conferma che non è cambiata (ETag)
    cache.set(chiave, fetch(url, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`modello non caricato (HTTP ${r.status})`);
      return r.arrayBuffer();
    }).then(leggiModello).catch((e) => { cache.delete(chiave); throw e; }));
  }
  return cache.get(chiave);
}

export async function creaScena(contenitore, url, opzioni = {}) {
  const { stile, interattivo = false, etichetta: testoEtichetta = (p) => p.nome, onPassaggio = () => {}, onClic = () => {} } = opzioni;

  const canvas = document.createElement('canvas');
  canvas.className = 'corpo3d-canvas';
  const etichetta = document.createElement('div');
  etichetta.className = 'corpo3d-etichetta';
  etichetta.hidden = true;
  contenitore.append(canvas, etichetta);

  const attr = { antialias: true, alpha: true, premultipliedAlpha: false };
  const gl = canvas.getContext('webgl2', attr) || canvas.getContext('webgl', attr);
  if (!gl) { canvas.remove(); etichetta.remove(); throw new Error('WebGL non disponibile'); }
  const ext32 = gl instanceof WebGLRenderingContext ? gl.getExtension('OES_element_index_uint') : true;

  let modello;
  try {
    modello = await caricaModello(url);
  } catch (e) {
    // niente canvas orfani: se il modello non arriva si toglie tutto
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    canvas.remove(); etichetta.remove();
    throw e;
  }
  const { min, max } = modello.header;
  const centro = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const dimensione = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);

  const compila = (vs, fs) => {
    const p = gl.createProgram();
    for (const [tipo, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'q'); gl.bindAttribLocation(p, 1, 'n');
    gl.linkProgram(p);
    const u = {};
    for (const nome of ['uMin', 'uExt', 'uP', 'uV', 'uN', 'uCol', 'uAlpha', 'uRim', 'uScala']) u[nome] = gl.getUniformLocation(p, nome);
    return { p, u };
  };

  const stileBase = (p) => ({ colore: [0.7, 0.75, 0.85], alpha: 1, rim: 0.2, trasparente: false, selezionabile: true, ...(stile ? stile(p) : {}) });
  const parti = modello.parti.map((p, i) => {
    if (p.i32 && !ext32) return null;
    return { ...p, tipo: p.i32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, pickId: i + 1, st: stileBase(p) };
  }).filter(Boolean);
  const perId = new Map(parti.map((p) => [p.id, p]));

  // Risorse sulla GPU: create qui e ricreate se il telefono «perde» il contesto WebGL
  // (iOS e Android lo fanno quando la scheda va in background o manca memoria: senza questo il canvas resta vuoto).
  let progColore, progId, fb, tex, rb, fbW = 0, fbH = 0, perso = false;
  function caricaGPU() {
    progColore = compila(VS, FS);
    progId = compila(VS, FS_ID);
    for (const m of parti) {
      m.vq = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.vq); gl.bufferData(gl.ARRAY_BUFFER, m.q, gl.STATIC_DRAW);
      m.vn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.vn); gl.bufferData(gl.ARRAY_BUFFER, m.nrm, gl.STATIC_DRAW);
      m.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    }
    fb = gl.createFramebuffer(); tex = gl.createTexture(); rb = gl.createRenderbuffer();
    fbW = 0; fbH = 0;
  }
  caricaGPU();
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perso = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    try { caricaGPU(); perso = false; ridisegna = true; } catch (err) { console.error('3D: ripristino non riuscito', err); }
  });

  // ───────── camera ─────────
  const v = opzioni.vista || {};
  const INIZIO = { yaw: v.yaw ?? -0.3, pitch: v.pitch ?? 0.06, dist: dimensione * (v.distanza ?? 2), t: [...centro] };
  const cam = { yaw: INIZIO.yaw, pitch: INIZIO.pitch, dist: INIZIO.dist, t: [...INIZIO.t] };
  let volo = null; // { da, a, t0, durata }
  let passaggio = null, selezione = null, ridisegna = true, anim = 0;

  function vola(a, durata = 1500) {
    volo = { da: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, t: [...cam.t] }, a, t0: performance.now(), durata };
  }
  function passoVolo(ora) {
    if (!volo) return false;
    const k = Math.min(1, (ora - volo.t0) / volo.durata);
    const e = morbido(k);
    const { da, a } = volo;
    cam.yaw = da.yaw + (a.yaw - da.yaw) * e;
    cam.pitch = da.pitch + (a.pitch - da.pitch) * e;
    // la distanza segue una curva più lenta all'inizio: effetto «avvicinamento»
    cam.dist = da.dist + (a.dist - da.dist) * morbido(Math.min(1, k * 1.05));
    for (let i = 0; i < 3; i++) cam.t[i] = da.t[i] + (a.t[i] - da.t[i]) * e;
    if (k >= 1) volo = null;
    return true;
  }

  function preparaFb(w, h) {
    if (w === fbW && h === fbH) return;
    fbW = w; fbH = h;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function matrici() {
    const P = prospettiva(0.5, canvas.width / canvas.height, dimensione * 0.02, dimensione * 10);
    const V = mul(trasla(0, 0, -cam.dist), mul(rotX(cam.pitch), mul(rotY(cam.yaw), trasla(-cam.t[0], -cam.t[1], -cam.t[2]))));
    return { P, V, N: mat3(V) };
  }
  function usa(prog, M) {
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uP, false, M.P);
    gl.uniformMatrix4fv(prog.u.uV, false, M.V);
    if (prog.u.uN) gl.uniformMatrix3fv(prog.u.uN, false, M.N);
    gl.uniform3fv(prog.u.uMin, min);
    gl.uniform3fv(prog.u.uExt, modello.ext);
    gl.uniform1f(prog.u.uScala, dimensione);
  }
  function disegnaMesh(m) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vq);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vn);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.drawElements(gl.TRIANGLES, m.ni, m.tipo, 0);
  }
  const schiarisci = (c, k) => c.map((x) => x + (1 - x) * k);

  function disegna() {
    const M = matrici();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    usa(progColore, M);
    for (const m of parti) {
      if (m.st.trasparente) continue;
      const sel = m.id === selezione, pas = m.id === passaggio;
      gl.uniform3fv(progColore.u.uCol, sel ? (m.st.coloreSelezione || [0.07, 0.23, 0.55]) : pas ? (m.st.colorePassaggio || schiarisci(m.st.colore, 0.35)) : m.st.colore);
      gl.uniform1f(progColore.u.uAlpha, 1);
      gl.uniform1f(progColore.u.uRim, sel || pas ? 0.6 : m.st.rim);
      disegnaMesh(m);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    const trasp = parti.filter((m) => m.st.trasparente).sort((a, b) => (b.st.ordine || 0) - (a.st.ordine || 0));
    for (const m of trasp) {
      const pas = m.id === passaggio && m.st.selezionabile;
      gl.uniform3fv(progColore.u.uCol, pas ? schiarisci(m.st.colore, 0.3) : m.st.colore);
      gl.uniform1f(progColore.u.uAlpha, pas ? Math.min(1, m.st.alpha + 0.3) : m.st.alpha);
      gl.uniform1f(progColore.u.uRim, m.st.rim);
      disegnaMesh(m);
    }
    gl.depthMask(true);
  }

  function leggiId(x, y) {
    if (perso) return null;
    const M = matrici();
    preparaFb(canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    usa(progId, M);
    for (const m of parti) {
      if (!m.st.selezionabile) continue;
      gl.uniform3fv(progId.u.uCol, [m.pickId / 255, 0, 0]);
      disegnaMesh(m);
    }
    const px = new Uint8Array(4);
    gl.readPixels(x, canvas.height - y - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const m = parti.find((p) => p.pickId === px[0] && px[3] > 0);
    return m ? m.id : null;
  }

  function ciclo() {
    // stesso orologio di vola(): il timestamp di requestAnimationFrame può avere un'origine diversa
    const mosso = passoVolo(performance.now());
    if (!perso && (mosso || ridisegna)) { disegna(); ridisegna = false; }
    anim = requestAnimationFrame(ciclo);
  }

  function ridimensiona() {
    const r = contenitore.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    ridisegna = true;
  }
  const ro = new ResizeObserver(ridimensiona);
  ro.observe(contenitore);
  ridimensiona();

  // ───────── interazione ─────────
  const coordinate = (e) => {
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    return { x: Math.round((e.clientX - r.left) * k), y: Math.round((e.clientY - r.top) * k), cx: e.clientX - r.left, cy: e.clientY - r.top };
  };
  function aggiornaPassaggio(e) {
    const c = coordinate(e);
    const id = leggiId(c.x, c.y);
    if (id !== passaggio) { passaggio = id; ridisegna = true; onPassaggio(id); }
    canvas.style.cursor = id ? 'pointer' : (interattivo ? 'grab' : 'default');
    const p = id && perId.get(id);
    etichetta.hidden = !p;
    if (p) {
      etichetta.textContent = testoEtichetta(p);
      etichetta.style.transform = `translate(${c.cx + 14}px, ${c.cy - 10}px)`;
    }
  }

  let trascina = null;
  canvas.addEventListener('pointerdown', (e) => {
    trascina = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, mosso: false };
    if (interattivo) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (trascina && interattivo) {
      const dx = e.clientX - trascina.x, dy = e.clientY - trascina.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) trascina.mosso = true;
      if (trascina.mosso) {
        volo = null;
        cam.yaw = trascina.yaw + dx * 0.008;
        cam.pitch = Math.max(-1.2, Math.min(1.2, trascina.pitch + dy * 0.006));
        ridisegna = true;
        canvas.style.cursor = 'grabbing';
        etichetta.hidden = true;
        return;
      }
    }
    aggiornaPassaggio(e);
  });
  canvas.addEventListener('pointerup', (e) => {
    const t = trascina; trascina = null;
    if (t && !t.mosso) {
      const c = coordinate(e);
      const id = leggiId(c.x, c.y);
      if (id) onClic(id);
    }
    aggiornaPassaggio(e);
  });
  canvas.addEventListener('pointerleave', () => {
    trascina = null;
    if (passaggio) { passaggio = null; ridisegna = true; onPassaggio(null); }
    etichetta.hidden = true;
  });
  if (interattivo) {
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      volo = null;
      cam.dist = Math.max(dimensione * 0.25, Math.min(dimensione * 4, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
      ridisegna = true;
    }, { passive: false });
    canvas.addEventListener('dblclick', () => reimposta());
  }

  /** Volo verso una parte (o verso la vista iniziale con id null). */
  function inquadra(id, { giro = 0.4, inclinazione = 0.1, margine = 3.2, durata = 1600, distanzaMinima = 0.3, mantieniAngolo = false } = {}) {
    const p = id && perId.get(id);
    if (!p) { vola({ ...INIZIO, t: [...INIZIO.t] }, durata); return; }
    vola({
      yaw: mantieniAngolo ? cam.yaw : INIZIO.yaw + giro,
      pitch: mantieniAngolo ? cam.pitch : INIZIO.pitch + inclinazione,
      dist: Math.max(dimensione * distanzaMinima, p.dimensione * margine),
      t: [...p.centro],
    }, durata);
  }
  function reimposta() { selezione = null; ridisegna = true; inquadra(null, { durata: 1200 }); }

  anim = requestAnimationFrame(ciclo);

  return {
    parti: parti.map((p) => ({ id: p.id, nome: p.nome, ruolo: p.ruolo })),
    /** Ricalcola gli stili: fn(parte, stileBase) → modifiche (es. evidenziazioni per le viste negli appunti). */
    stili(fn) { for (const m of parti) { const b = stileBase(m); m.st = { ...b, ...(fn ? fn(m, b) : {}) }; } ridisegna = true; },
    /** Punto di vista corrente, da salvare e riapplicare. */
    vista() { return { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, t: [...cam.t] }; },
    impostaVista(v, durata = 0) {
      if (!v) return;
      // forma salvata dal configuratore: { yaw, pitch, dist, t }
      // forma scritta a mano negli appunti: { yaw, pitch, fuoco: id struttura, margine } oppure { yaw, pitch, distanza }
      const f = v.fuoco && perId.get(v.fuoco);
      const a = {
        yaw: Number.isFinite(+v.yaw) ? +v.yaw : INIZIO.yaw,
        pitch: Number.isFinite(+v.pitch) ? +v.pitch : INIZIO.pitch,
        dist: +v.dist || (f ? Math.max(dimensione * 0.22, f.dimensione * (+v.margine || 2.6)) : (+v.distanza ? dimensione * +v.distanza : INIZIO.dist)),
        t: Array.isArray(v.t) && v.t.length === 3 ? v.t.map(Number) : (f ? [...f.centro] : [...INIZIO.t]),
      };
      if (durata > 0) vola(a, durata);
      else { volo = null; Object.assign(cam, { yaw: a.yaw, pitch: a.pitch, dist: a.dist, t: a.t }); ridisegna = true; }
    },
    /** Immagine PNG della scena alla risoluzione richiesta (sfondo trasparente). */
    istantanea(larghezza, altezza) {
      const ow = canvas.width, oh = canvas.height;
      canvas.width = larghezza; canvas.height = altezza;
      disegna();
      const url = canvas.toDataURL('image/png');
      canvas.width = ow; canvas.height = oh;
      ridisegna = true;
      return url;
    },
    fonte: modello.header.fonte,
    seleziona(id) { selezione = id; ridisegna = true; },
    evidenzia(id) { if (id !== passaggio) { passaggio = id; ridisegna = true; } },
    inquadra,
    reimposta,
    distruggi() {
      cancelAnimationFrame(anim);
      ro.disconnect();
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      canvas.remove(); etichetta.remove();
    },
  };
}
