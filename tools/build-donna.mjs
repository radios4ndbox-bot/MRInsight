// Strumento di sviluppo: costruisce l'avatar femminile e i distretti femminili dal Human Reference Atlas.
// NON fa parte del sito. Requisiti: Node ≥ 20, `npm install meshoptimizer` in una cartella di lavoro.
// Dati: 3d-vh-f-united.glb (HRA, 3D Reference Organ Set «United, Female» v1.10, CC BY 4.0)
//   https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb
//
// Uso: node build-donna.mjs <3d-vh-f-united.glb> <assets/models>
//   → corpo-donna.bin, distretti/seno.bin, distretti/pelvi-donna.bin (stesso formato «MRIC» degli altri modelli)
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const [fileGlb, uscita] = process.argv.slice(2);
const FONTE = 'Human Reference Atlas (HuBMAP, NIH), 3D Reference Organ Set United Female v1.10, CC BY 4.0 (modificato: selezionato, semplificato e quantizzato)';

// ───────────────────────── lettura del GLB ─────────────────────────
function apriGlb(file) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + n).toString());
  const binOff = 20 + n + 8;
  const bin = b.subarray(binOff);
  const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
  const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  function acc(i) {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView];
    const [T, sz] = COMP[a.componentType], k = NUM[a.type];
    const stride = bv.byteStride || sz * k;
    const out = new Float64Array(a.count * k);
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const dv = new DataView(bin.buffer, bin.byteOffset);
    const rd = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let e = 0; e < a.count; e++) for (let c = 0; c < k; c++) out[e * k + c] = dv[rd](base + e * stride + c * sz, true);
    return out;
  }
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  function locale(x) {
    if (x.matrix) return x.matrix;
    const [tx, ty, tz] = x.translation || [0, 0, 0], [qx, qy, qz, qw] = x.rotation || [0, 0, 0, 1], [sx, sy, sz] = x.scale || [1, 1, 1];
    return [(1 - 2 * (qy * qy + qz * qz)) * sx, 2 * (qx * qy + qz * qw) * sx, 2 * (qx * qz - qy * qw) * sx, 0,
      2 * (qx * qy - qz * qw) * sy, (1 - 2 * (qx * qx + qz * qz)) * sy, 2 * (qy * qz + qx * qw) * sy, 0,
      2 * (qx * qz + qy * qw) * sz, 2 * (qy * qz - qx * qw) * sz, (1 - 2 * (qx * qx + qy * qy)) * sz, 0, tx, ty, tz, 1];
  }
  const mondo = new Array(j.nodes.length), genitore = new Array(j.nodes.length).fill(-1);
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const visita = (i, M) => { mondo[i] = mul(M, locale(j.nodes[i])); (j.nodes[i].children || []).forEach((c) => { genitore[c] = i; visita(c, mondo[i]); }); };
  j.scenes[j.scene || 0].nodes.forEach((i) => visita(i, I));
  const perNome = new Map(j.nodes.map((x, i) => [x.name, i]));
  /** discendenti (compreso il nodo) con mesh */
  function conMesh(nome) {
    const i = perNome.get(nome); if (i == null) throw new Error(`nodo assente: ${nome}`);
    const out = []; const v = (k) => { if (j.nodes[k].mesh != null) out.push(k); (j.nodes[k].children || []).forEach(v); }; v(i); return out;
  }
  /** mesh di un nodo in coordinate del mondo: { v: [x,y,z...], f: [...] } */
  function mesh(k) {
    const M = mondo[k], v = [], f = [];
    for (const p of j.meshes[j.nodes[k].mesh].primitives) {
      if (p.mode != null && p.mode !== 4) continue;
      const P = acc(p.attributes.POSITION), base = v.length / 3;
      for (let e = 0; e < P.length; e += 3) {
        const x = P[e], y = P[e + 1], z = P[e + 2];
        v.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
      }
      const ind = p.indices != null ? acc(p.indices) : Float64Array.from({ length: P.length / 3 }, (_, q) => q);
      for (const q of ind) f.push(q + base);
    }
    return { v, f };
  }
  return { j, perNome, conMesh, mesh, nome: (k) => j.nodes[k].name };
}

const g = apriGlb(fileGlb);

/** mesh di più nodi (con i discendenti), in mm; un nodo già usato da un'altra parte non si ripete */
function raccogli(nomi, usati, escludi = []) {
  const via = new Set(escludi.flatMap((n) => g.conMesh(n)));
  const out = [];
  for (const n of nomi) {
    for (const k of g.conMesh(n)) {
      if (usati.has(k) || via.has(k)) continue;
      usati.add(k);
      const m = g.mesh(k);
      out.push({ v: m.v.map((x) => x * 1000), f: m.f });
    }
  }
  return out;
}

await MeshoptSimplifier.ready;
function semplifica(P, I, obiettivo) {
  if (I.length <= obiettivo) return I;
  let [S] = MeshoptSimplifier.simplify(I, P, 3, obiettivo, 0.08, []);
  if (S.length > obiettivo * 1.15) [S] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, obiettivo, 1);
  return S;
}

/** parti: [{ id, nome, ruolo, mesh, budget }] → file MRIC */
function scrivi(dest, parti, extra = {}) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const ris = parti.map((p) => {
    const tri = p.mesh.reduce((s, m) => s + m.f.length / 3, 0);
    const ratio = Math.min(1, p.budget / tri);
    const pos = [], idx = [];
    for (const m of p.mesh) {
      const P0 = new Float32Array(m.v), I0 = new Uint32Array(m.f);
      const S0 = semplifica(P0, I0, Math.max(36, Math.floor((m.f.length / 3) * ratio) * 3));
      const base = pos.length / 3, mappa = new Map();
      for (const i of S0) {
        if (!mappa.has(i)) { mappa.set(i, pos.length / 3 - base); pos.push(P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]); }
        idx.push(base + mappa.get(i));
      }
    }
    for (let k = 0; k < pos.length; k++) { const a = k % 3; if (pos[k] < lo[a]) lo[a] = pos[k]; if (pos[k] > hi[a]) hi[a] = pos[k]; }
    console.log(`  ${p.id.padEnd(18)} ${String(p.mesh.length).padStart(4)} mesh ${String(tri).padStart(8)} → ${String(idx.length / 3).padStart(6)} tri`);
    return { p, v: pos, i: Uint32Array.from(idx) };
  });
  const blocchi = [];
  let off = 0;
  const out = ris.map(({ p, v, i }) => {
    const nv = v.length / 3;
    const q = new Uint16Array(v.length);
    for (let k = 0; k < v.length; k++) { const a = k % 3; q[k] = Math.round(((v[k] - lo[a]) / (hi[a] - lo[a] || 1)) * 65535); }
    const i32 = nv > 65535;
    const ind = i32 ? i : Uint16Array.from(i);
    const voff = off; blocchi.push(Buffer.from(q.buffer)); off += q.byteLength;
    if (off % 4) { const pad = 4 - (off % 4); blocchi.push(Buffer.alloc(pad)); off += pad; }
    const ioff = off; blocchi.push(Buffer.from(ind.buffer, ind.byteOffset, ind.byteLength)); off += ind.byteLength;
    if (off % 4) { const pad = 4 - (off % 4); blocchi.push(Buffer.alloc(pad)); off += pad; }
    return { id: p.id, nome: p.nome, ruolo: p.ruolo, nv, ni: i.length, i32, voff, ioff };
  });
  const header = { v: 1, ...extra, fonte: FONTE, unita: 'mm', min: lo, max: hi, parti: out };
  let hj = Buffer.from(JSON.stringify(header), 'utf8');
  if (hj.length % 4) hj = Buffer.concat([hj, Buffer.alloc(4 - (hj.length % 4), 0x20)]);
  const testa = Buffer.alloc(8); testa.write('MRIC', 0, 'ascii'); testa.writeUInt32LE(hj.length, 4);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.concat([testa, hj, ...blocchi]));
  console.log(`  → ${dest}: ${(fs.statSync(dest).size / 1024).toFixed(0)} KB, ${out.reduce((s, p) => s + p.ni / 3, 0)} triangoli\n`);
}

const LR = (n) => [`${n}_L`, `${n}_R`];

// ───────────────────────── avatar: mappa del corpo ─────────────────────────
// stesse zone dell'avatar maschile, più il seno; spalla, gomito-polso e caviglia non ci sono nel modello HRA
{
  console.log('=== corpo-donna');
  const usati = new Set();
  const zone = [
    ['neuro', 'Neuro', ['Allen_brain'], 7000],
    ['rachide', 'Rachide', ['VH_F_vertebra'], 7000],
    ['seno', 'Seno', [...LR('VH_F_fat'), ...LR('VH_F_nipple'), ...LR('VH_F_areola')], 5000],
    ['cuore', 'Cuore', ['VH_F_cardiac_chamber'], 4000],
    ['fegato', 'Fegato e vie biliari', ['VH_F_capsule_of_the_liver', 'VH_F_gallbladder_'], 4000],
    ['pancreas', 'Pancreas', ['VH_F_pancreas'], 1500],
    ['reni', 'Reni', LR('VH_F_kidney_capsule'), 2000],
    ['pelvi', 'Pelvi', ['VH_F_uterus', 'VH_F_ovary', 'VH_F_fallopian_tube', 'VH_F_vagina', 'VH_F_urinary_bladder', 'VH_F_rectum'], 3000],
    ['anca', 'Anca', ['VH_F_ilium_compact_bone', ...LR('VH_F_femur')], 4000],
    ['ginocchio', 'Ginocchio', [...LR('VH_F_patella'), ...LR('VH_F_tibia'), ...LR('VH_F_fibula')], 3500],
  ];
  const parti = zone.map(([id, nome, nodi, budget]) => ({ id, nome, ruolo: 'zona', mesh: raccogli(nodi, usati), budget }));
  parti.unshift(
    { id: 'pelle', nome: 'Pelle', ruolo: 'pelle', mesh: raccogli(['VH_F_skin'], usati), budget: 30000 },
    { id: 'scheletro', nome: 'Scheletro', ruolo: 'scheletro', mesh: raccogli(['VH_F_sternum', 'VH_F_manubrium', 'VH_F_sacrum', 'VH_F_coccyx'], usati), budget: 6000 },
  );
  scrivi(path.join(uscita, 'corpo-donna.bin'), parti, { avatar: 'donna' });
}

// ───────────────────────── distretti ─────────────────────────
const DISTRETTI = {
  seno: {
    budget: 110000,
    voci: [
      ['lobi', 'Lobi ghiandolari', 'organo', LR('VH_F_mammary_lobes')],
      ['dotti', 'Dotti galattofori', 'tendine', LR('VH_F_main_lactiferous_ducts')],
      ['seni-galattofori', 'Seni galattofori', 'tendine', LR('VH_F_main_lactiferous_sinuses')],
      ['capezzolo', 'Capezzolo e areola', 'organo', [...LR('VH_F_nipple'), ...LR('VH_F_areola'), ...LR('VH_F_areolar_tubercles')]],
      ['legamenti-cooper', 'Legamenti sospensori (di Cooper)', 'tendine', LR('VH_F_suspensory_ligaments')],
      ['sterno', 'Sterno', 'osso', ['VH_F_sternum', 'VH_F_manubrium']],
      ['grasso', 'Tessuto adiposo', 'contesto', LR('VH_F_fat'), { budget: 14000 }],
    ],
  },
  'pelvi-donna': {
    budget: 90000,
    voci: [
      ['utero', 'Utero', 'organo', ['VH_F_body_of_uterus', 'VH_F_fundus_of_uterus', 'VH_F_cornua', 'VH_F_lower_uterine_segment', 'VH_F_posterior_wall_of_uterus', 'VH_F_anterior_wall_of_uterus', 'VH_F_abdominal_ostium_of_uterine_tube']],
      ['cervice', 'Cervice', 'organo', ['VH_F_cervix']],
      ['ovaie', 'Ovaie', 'organo', ['VH_F_ovary']],
      ['tube', 'Tube uterine', 'organo', ['VH_F_fallopian_tube']],
      ['vagina', 'Vagina', 'organo', ['VH_F_vagina']],
      ['legamenti-utero', 'Legamenti di utero e ovaie', 'tendine', ['VH_F_round_ligament_of_uterus', 'VH_F_uterosacral_ligament', 'VH_F_cardinal_ligament_of_uterus', 'VH_F_suspensory_ligament_of_ovary', 'VH_F_ovarian_ligament']],
      ['vescica', 'Vescica', 'organo', ['VH_F_urinary_bladder']],
      ['retto', 'Retto', 'organo', ['VH_F_rectum']],
      ['sigma', 'Sigma', 'organo', ['VH_F_sigmoid_colon']],
      ['bacino', 'Bacino', 'contesto', ['VH_F_ilium_compact_bone', 'VH_F_sacrum', 'VH_F_coccyx']],
    ],
  },
};
for (const [zona, spec] of Object.entries(DISTRETTI)) {
  console.log(`=== ${zona}`);
  const usati = new Set();
  const voci = spec.voci.map(([id, nome, ruolo, nodi, opz = {}]) => ({ id, nome, ruolo, mesh: raccogli(nodi, usati), fisso: opz.budget }));
  // le voci con un budget fisso (contesto) non pesano sulle altre
  const libero = spec.budget - voci.reduce((s, v) => s + (v.fisso || 0), 0);
  const tot = voci.filter((v) => !v.fisso).reduce((s, v) => s + v.mesh.reduce((t, m) => t + m.f.length / 3, 0), 0);
  const ratio = Math.min(1, libero / tot);
  scrivi(path.join(uscita, 'distretti', `${zona}.bin`), voci.map((v) => {
    const tri = v.mesh.reduce((t, m) => t + m.f.length / 3, 0);
    return { ...v, budget: v.fisso || Math.max(tri * ratio, Math.min(tri, 300)) };
  }), { zona });
}
