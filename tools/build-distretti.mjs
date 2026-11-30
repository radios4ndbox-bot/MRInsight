// Strumento di sviluppo: costruisce assets/models/distretti/<zona>.bin da BodyParts3D 4.0.
// NON fa parte del sito. Requisiti: Node ≥ 20, `npm install meshoptimizer` in una cartella di lavoro.
// Dati (https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html, CC BY 4.0):
//   isa_BP3D_4.0_obj_99.zip + isa_element_parts.txt, partof_BP3D_4.0_obj_99.zip + partof_element_parts.txt
//
// Uso: node build-distretti.mjs <cartella OBJ isa> <isa_element_parts.txt> <cartella OBJ partof> <partof_element_parts.txt> <cartella di uscita> [zona]

import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const [dirIsa, fileIsa, dirPartof, filePartof, uscita, soloZona] = process.argv.slice(2);

// concetto → file FJ (unione dei due alberi)
const perNome = new Map();
for (const f of [fileIsa, filePartof]) {
  for (const riga of fs.readFileSync(f, 'utf8').split(/\r?\n/).slice(1)) {
    const [, nome, fj] = riga.split('\t');
    if (!fj) continue;
    if (!perNome.has(nome)) perNome.set(nome, new Set());
    perNome.get(nome).add(fj);
  }
}
const fileObj = (fj) => [path.join(dirIsa, `${fj}.obj`), path.join(dirPartof, `${fj}.obj`)].find((p) => fs.existsSync(p));

/** File FJ dei concetti il cui nome corrisponde esattamente a uno dei nomi o delle regex. */
function trova(criteri) {
  const out = new Set();
  for (const c of criteri) {
    for (const [nome, fj] of perNome) {
      if (typeof c === 'string' ? nome === c : c.test(nome)) fj.forEach((x) => out.add(x));
    }
  }
  return [...out];
}

// categorie: osso, muscolo, tendine, disco, organo, cervello, ventricolo, vaso-a, vaso-v, nervo, contesto
const D = 'right';
const DISTRETTI = {
  spalla: {
    // modello dettagliato: tutte le strutture BodyParts3D della regione (BodyParts3D non ha nervi periferici,
    // legamenti della spalla né tendini separati dai muscoli)
    budget: 190000,
    ritaglio: { ancore: [`${D} scapula`, `${D} clavicle`], margine: [70, 90, 120] },
    voci: [
      // ossa
      ['scapola', 'Scapola', 'osso', [`${D} scapula`]],
      ['clavicola', 'Clavicola', 'osso', [`${D} clavicle`]],
      ['omero', 'Omero', 'osso', [`${D} humerus`]],
      ['coste', 'Prime coste', 'contesto', [`${D} first rib`, `${D} second rib`, `${D} third rib`]],
      // cuffia dei rotatori
      ['sovraspinato', 'Sovraspinato', 'muscolo', [`${D} supraspinatus`]],
      ['sottospinato', 'Sottospinato', 'muscolo', [`${D} infraspinatus muscle`]],
      ['piccolo-rotondo', 'Piccolo rotondo', 'muscolo', [`${D} teres minor`]],
      ['sottoscapolare', 'Sottoscapolare', 'muscolo', [`${D} subscapularis`]],
      // braccio e cingolo, strato profondo
      ['grande-rotondo', 'Grande rotondo', 'muscolo', [`${D} teres major`]],
      ['bicipite-lungo', 'Capo lungo del bicipite', 'muscolo', [`long head of ${D} biceps brachii`]],
      ['bicipite-breve', 'Capo breve del bicipite', 'muscolo', [`short head of ${D} biceps brachii`]],
      ['coracobrachiale', 'Coracobrachiale', 'muscolo', [`${D} coracobrachialis`]],
      ['tricipite-lungo', 'Capo lungo del tricipite', 'muscolo', [`long head of ${D} triceps brachii`]],
      ['tricipite-laterale', 'Capo laterale del tricipite', 'muscolo', [`lateral head of ${D} triceps brachii`]],
      ['tricipite-mediale', 'Capo mediale del tricipite', 'muscolo', [`medial head of ${D} triceps brachii`]],
      ['brachiale', 'Brachiale', 'muscolo', [`${D} brachialis`]],
      ['piccolo-pettorale', 'Piccolo pettorale', 'muscolo', [`${D} pectoralis minor`]],
      ['succlavio', 'Succlavio', 'muscolo', [`${D} subclavius`]],
      ['dentato-anteriore', 'Dentato anteriore', 'muscolo', [`${D} serratus anterior`]],
      ['elevatore-scapola', 'Elevatore della scapola', 'muscolo', [`${D} levator scapulae`]],
      ['romboide-maggiore', 'Romboide maggiore', 'muscolo', [`${D} rhomboid major`]],
      ['romboide-minore', 'Romboide minore', 'muscolo', [`${D} rhomboid minor`]],
      ['omoioideo', 'Omoioideo', 'muscolo', [`${D} omohyoid`]],
      // strato superficiale (semitrasparente)
      ['deltoide-anteriore', 'Deltoide, fascio anteriore (clavicolare)', 'superficiale', [`clavicular part of ${D} deltoid`]],
      ['deltoide', 'Deltoide, fascio medio (acromiale)', 'superficiale', [`acromial part of ${D} deltoid`]],
      ['deltoide-posteriore', 'Deltoide, fascio posteriore (spinale)', 'superficiale', [`spinal part of ${D} deltoid`]],
      ['grande-pettorale-clavicolare', 'Grande pettorale, fascio clavicolare', 'superficiale', [`clavicular part of ${D} pectoralis major`]],
      ['grande-pettorale-sternocostale', 'Grande pettorale, fascio sternocostale', 'superficiale', [`sternocostal part of ${D} pectoralis major`]],
      ['trapezio-discendente', 'Trapezio, fascio discendente', 'superficiale', [`descending part of ${D} trapezius`]],
      ['trapezio-trasverso', 'Trapezio, fascio trasverso', 'superficiale', [`transverse part of ${D} trapezius`]],
      ['trapezio-ascendente', 'Trapezio, fascio ascendente', 'superficiale', [`ascending part of ${D} trapezius`]],
      // arterie
      ['a-brachiale-profonda', 'Arteria brachiale profonda e rami collaterali', 'vaso-a', [`${D} deep brachial artery`, `radial collateral branch of ${D} deep brachial artery`, `middle collateral branch of ${D} deep brachial artery`]],
      ['a-circonflessa-anteriore', 'Arteria circonflessa omerale anteriore', 'vaso-a', [`${D} anterior circumflex humeral artery`]],
      ['a-circonflessa-posteriore', 'Arteria circonflessa omerale posteriore', 'vaso-a', [`${D} posterior circumflex humeral artery`]],
      ['a-soprascapolare', 'Arteria soprascapolare', 'vaso-a', [`${D} suprascapular artery`]],
      ['a-circonflessa-scapola', 'Arteria circonflessa della scapola', 'vaso-a', [`${D} circumflex scapular artery`]],
      ['a-toracodorsale', 'Arteria toracodorsale', 'vaso-a', [`${D} thoracodorsal artery`]],
      ['a-sottoscapolare', 'Arteria sottoscapolare', 'vaso-a', [`${D} subscapular artery`]],
      ['a-toracoacromiale', 'Arteria toracoacromiale e rami (acromiale, deltoideo, pettorale)', 'vaso-a', [`${D} thoraco-acromial artery`, `trunk of ${D} thoraco-acromial artery`, `acromial branch of ${D} thoraco-acromial artery`, `deltoid branch of ${D} thoraco-acromial artery`, `pectoral branch of ${D} thoraco-acromial artery`]],
      ['a-toracica-laterale', 'Arteria toracica laterale', 'vaso-a', [`${D} lateral thoracic artery`]],
      ['a-scapolare-dorsale', 'Arteria scapolare dorsale', 'vaso-a', [`${D} dorsal scapular artery`]],
      ['a-cervicale-trasversa', 'Arterie cervicale trasversa e superficiale', 'vaso-a', [`${D} transverse cervical artery`, `${D} superficial cervical artery`]],
      ['tronco-tireocervicale', 'Tronco tireocervicale', 'vaso-a', [`${D} thyrocervical trunk`]],
      ['a-brachiale', 'Arteria brachiale', 'vaso-a', [`${D} brachial artery`]],
      ['a-ascellare', 'Arteria ascellare', 'vaso-a', [`${D} axillary artery`]],
      ['a-succlavia', 'Arteria succlavia', 'vaso-a', [`${D} subclavian artery`], { soloNome: true }],
      // vene
      ['v-cefalica', 'Vena cefalica', 'vaso-v', [`${D} cephalic vein`]],
      ['v-basilica', 'Vena basilica', 'vaso-v', [`${D} basilic vein`]],
      ['v-brachiale', 'Vena brachiale', 'vaso-v', [`${D} medial brachial vein`]],
      ['v-circonflessa-anteriore', 'Vena circonflessa omerale anteriore', 'vaso-v', [`${D} anterior circumflex humeral vein`]],
      ['v-soprascapolare', 'Vena soprascapolare', 'vaso-v', [`${D} suprascapular vein`]],
      ['v-sottoscapolare', 'Vena sottoscapolare', 'vaso-v', [`${D} subscapular vein`]],
      ['v-circonflessa-scapola', 'Vena circonflessa della scapola', 'vaso-v', [`${D} circumflex scapular vein`]],
      ['v-toracodorsale', 'Vena toracodorsale', 'vaso-v', [`${D} thoracodorsal vein`]],
      ['v-toracica-laterale', 'Vena toracica laterale', 'vaso-v', [`${D} lateral thoracic vein`]],
      ['v-ascellare', 'Vena ascellare', 'vaso-v', [`${D} axillary vein`]],
      ['v-succlavia', 'Vena succlavia', 'vaso-v', [`${D} subclavian vein`]],
    ],
  },
  'gomito-polso': {
    budget: 90000,
    ritaglio: { ancore: [`${D} radius`, `${D} ulna`, /^right (first|second|third|fourth|fifth) metacarpal bone$/], margine: [40, 160, 60] },
    voci: [
      ['omero', 'Omero (distale)', 'osso', [`${D} humerus`]],
      ['radio', 'Radio', 'osso', [`${D} radius`]],
      ['ulna', 'Ulna', 'osso', [`${D} ulna`]],
      ['scafoide', 'Scafoide', 'osso', [`${D} scaphoid`]],
      ['semilunare', 'Semilunare', 'osso', [`${D} lunate`]],
      ['piramidale', 'Piramidale', 'osso', [`${D} triquetral`]],
      ['pisiforme', 'Pisiforme', 'osso', [`${D} pisiform`]],
      ['trapezio', 'Trapezio', 'osso', [`${D} trapezium`]],
      ['trapezoide', 'Trapezoide', 'osso', [`${D} trapezoid`]],
      ['capitato', 'Capitato', 'osso', [`${D} capitate`]],
      ['uncinato', 'Uncinato', 'osso', [`${D} hamate`]],
      ['metacarpi', 'Metacarpi', 'osso', [/^right (first|second|third|fourth|fifth) metacarpal bone$/]],
      ['falangi', 'Falangi', 'osso', [/phalanx of right (thumb|index finger|middle finger|ring finger|little finger)$/]],
      ['brachiale', 'Brachiale', 'muscolo', [`${D} brachialis`]],
      ['anconeo', 'Anconeo', 'muscolo', [`${D} anconeus`]],
    ],
  },
  neuro: {
    budget: 90000,
    voci: [
      ['talamo', 'Talamo', 'cervello', ['left thalamus', 'right thalamus']],
      ['caudato', 'Nucleo caudato', 'cervello', ['left caudate nucleus', 'right caudate nucleus']],
      ['putamen', 'Putamen', 'cervello', ['left putamen', 'right putamen']],
      ['pallido', 'Globo pallido', 'cervello', ['left globus pallidus', 'right globus pallidus', 'globus pallidus']],
      ['ippocampo', 'Ippocampo', 'cervello', ['left hippocampus', 'right hippocampus']],
      ['amigdala', 'Amigdala', 'cervello', ['left amygdala', 'right amygdala', 'amygdala']],
      ['ventricoli-laterali', 'Ventricoli laterali', 'ventricolo', ['left lateral ventricle', 'right lateral ventricle', 'lateral ventricle']],
      ['terzo-ventricolo', 'Terzo ventricolo', 'ventricolo', ['third ventricle']],
      ['quarto-ventricolo', 'Quarto ventricolo', 'ventricolo', ['fourth ventricle']],
      ['corpo-calloso', 'Corpo calloso', 'cervello', ['corpus callosum']],
      ['fornice', 'Fornice', 'cervello', ['left fornix of forebrain', 'right fornix of forebrain', 'fornix of forebrain']],
      ['ipofisi', 'Ipofisi', 'organo', ['pituitary gland']],
      ['mesencefalo', 'Mesencefalo', 'cervello', ['midbrain']],
      ['ponte', 'Ponte', 'cervello', ['pons']],
      ['bulbo', 'Bulbo', 'cervello', ['medulla oblongata']],
      ['cervelletto', 'Cervelletto', 'cervello', ['cerebellum']],
      ['emisferi', 'Emisferi cerebrali', 'contesto', ['brain']],
    ],
  },
  rachide: {
    budget: 100000,
    voci: [
      ['cervicali', 'Vertebre cervicali', 'osso', ['cervical vertebra']],
      ['dorsali', 'Vertebre dorsali', 'osso', ['thoracic vertebra']],
      ['lombari', 'Vertebre lombari', 'osso', ['lumbar vertebra']],
      ['sacro', 'Sacro', 'osso', ['sacrum']],
      ['dischi', 'Dischi intervertebrali', 'disco', ['intervertebral disk']],
      ['midollo', 'Midollo spinale', 'nervo', ['spinal cord']],
    ],
  },
  cuore: {
    budget: 90000,
    voci: [
      ['ventricolo-sinistro', 'Ventricolo sinistro', 'organo', ['left ventricle']],
      ['ventricolo-destro', 'Ventricolo destro', 'organo', ['right ventricle']],
      ['atrio-sinistro', 'Atrio sinistro', 'organo', ['left atrium']],
      ['atrio-destro', 'Atrio destro', 'organo', ['right atrium']],
      ['aorta', 'Aorta', 'vaso-a', ['ascending aorta', 'arch of aorta', 'descending thoracic aorta']],
      ['tronco-polmonare', 'Tronco polmonare', 'vaso-v', ['pulmonary trunk']],
      ['vena-cava-superiore', 'Vena cava superiore', 'vaso-v', ['superior vena cava']],
      ['coronarie', 'Arterie coronarie', 'vaso-a', [/coronary artery$/, /branch of (left|right) coronary artery$/, /interventricular branch of left coronary artery$/]],
      ['cuore', 'Cuore (altre strutture)', 'contesto', ['heart']],
    ],
  },
  fegato: {
    budget: 80000,
    voci: [
      ['fegato', 'Fegato', 'organo', ['liver']],
      ['colecisti', 'Colecisti', 'organo', ['gallbladder']],
      ['porta', 'Vena porta', 'vaso-v', ['hepatic portal vein', 'portal vein', 'left portal vein', 'right portal vein']],
      ['sovraepatiche', 'Vene sovraepatiche', 'vaso-v', ['hepatic vein']],
      ['cava-inferiore', 'Vena cava inferiore', 'vaso-v', ['inferior vena cava']],
      ['vie-biliari', 'Vie biliari', 'tendine', ['common hepatic duct', 'common bile duct']],
      ['duodeno', 'Duodeno', 'contesto', ['duodenum']],
      ['stomaco', 'Stomaco', 'contesto', ['stomach']],
    ],
  },
  pancreas: {
    budget: 80000,
    voci: [
      ['pancreas', 'Pancreas', 'organo', ['pancreas']],
      ['milza', 'Milza', 'organo', ['spleen']],
      ['duodeno', 'Duodeno', 'organo', ['duodenum']],
      ['tripode', 'Tripode celiaco', 'vaso-a', ['celiac trunk']],
      ['mesenterica-sup', 'Arteria mesenterica superiore', 'vaso-a', ['superior mesenteric artery']],
      ['vena-splenica', 'Vena splenica', 'vaso-v', ['splenic vein']],
      ['vena-mesenterica', 'Vena mesenterica superiore', 'vaso-v', ['superior mesenteric vein']],
      ['porta', 'Vena porta', 'vaso-v', ['hepatic portal vein', 'portal vein']],
      ['aorta', 'Aorta addominale', 'vaso-a', ['abdominal aorta']],
      ['stomaco', 'Stomaco', 'contesto', ['stomach']],
    ],
  },
  reni: {
    budget: 80000,
    voci: [
      ['rene-destro', 'Rene destro', 'organo', ['right kidney']],
      ['rene-sinistro', 'Rene sinistro', 'organo', ['left kidney']],
      ['ureteri', 'Ureteri', 'tendine', ['left ureter', 'right ureter']],
      ['surreni', 'Ghiandole surrenali', 'organo', ['left adrenal gland', 'right adrenal gland']],
      ['arterie-renali', 'Arterie renali', 'vaso-a', ['left renal artery', 'right renal artery']],
      ['vene-renali', 'Vene renali', 'vaso-v', ['left renal vein', 'right renal vein']],
      ['aorta', 'Aorta addominale', 'vaso-a', ['abdominal aorta']],
      ['cava-inferiore', 'Vena cava inferiore', 'vaso-v', ['inferior vena cava']],
      ['psoas', 'Muscoli psoas', 'contesto', ['left psoas major', 'right psoas major']],
    ],
  },
  pelvi: {
    budget: 90000,
    voci: [
      ['prostata', 'Prostata', 'organo', ['prostate']],
      ['vescicole', 'Vescicole seminali', 'organo', ['seminal vesicle', 'left seminal vesicle', 'right seminal vesicle']],
      ['vescica', 'Vescica', 'organo', ['urinary bladder']],
      ['retto', 'Retto', 'organo', ['rectum']],
      ['otturatori', 'Otturatori interni', 'muscolo', ['left obturator internus', 'right obturator internus']],
      ['piriformi', 'Piriformi', 'muscolo', ['left piriformis', 'right piriformis']],
      ['bacino', 'Bacino', 'contesto', ['left hip bone', 'right hip bone', 'sacrum']],
    ],
  },
  anca: {
    budget: 90000,
    ritaglio: { ancore: [`${D} hip bone`], margine: [40, 60, 160] },
    voci: [
      ['osso-iliaco', 'Osso iliaco', 'osso', [`${D} hip bone`]],
      ['femore', 'Femore (prossimale)', 'osso', [`${D} femur`]],
      ['sacro', 'Sacro', 'osso', ['sacrum']],
      ['ileopsoas', 'Ileopsoas', 'muscolo', [`${D} psoas major`, `${D} iliacus`]],
      ['gluteo-medio', 'Gluteo medio', 'muscolo', [`${D} gluteus medius`]],
      ['gluteo-minimo', 'Gluteo minimo', 'muscolo', [`${D} gluteus minimus`]],
      ['piriforme', 'Piriforme', 'muscolo', [`${D} piriformis`]],
      ['otturatore-interno', 'Otturatore interno', 'muscolo', [`${D} obturator internus`]],
      ['quadrato-femore', 'Quadrato del femore', 'muscolo', [`${D} quadratus femoris`]],
      ['retto-femorale', 'Retto femorale', 'muscolo', [`${D} rectus femoris`]],
      ['sartorio', 'Sartorio', 'muscolo', [`${D} sartorius`]],
      ['gluteo-massimo', 'Grande gluteo', 'contesto', [`${D} gluteus maximus`]],
    ],
  },
  ginocchio: {
    budget: 90000,
    ritaglio: { ancore: [`${D} patella`], margine: [90, 90, 170] },
    voci: [
      ['femore', 'Femore (distale)', 'osso', [`${D} femur`]],
      ['tibia', 'Tibia (prossimale)', 'osso', [`${D} tibia`]],
      ['fibula', 'Fibula (prossimale)', 'osso', [`${D} fibula`]],
      ['rotula', 'Rotula', 'osso', [`${D} patella`]],
      ['retto-femorale', 'Retto femorale', 'muscolo', [`${D} rectus femoris`]],
      ['vasto-mediale', 'Vasto mediale', 'muscolo', [`${D} vastus medialis`]],
      ['vasto-laterale', 'Vasto laterale', 'muscolo', [`${D} vastus lateralis`]],
      ['vasto-intermedio', 'Vasto intermedio', 'muscolo', [`${D} vastus intermedius`]],
      ['semimembranoso', 'Semimembranoso', 'muscolo', [`${D} semimembranosus`]],
      ['semitendinoso', 'Semitendinoso', 'muscolo', [`${D} semitendinosus`]],
      ['bicipite-femorale', 'Bicipite femorale', 'muscolo', [/^(long|short) head of right biceps femoris$/, `${D} biceps femoris`]],
      ['gracile', 'Gracile', 'muscolo', [`${D} gracilis`]],
      ['sartorio', 'Sartorio', 'muscolo', [`${D} sartorius`]],
      ['gastrocnemio', 'Gastrocnemio', 'muscolo', [`lateral head of ${D} gastrocnemius`, `medial head of ${D} gastrocnemius`]],
      ['popliteo', 'Popliteo', 'muscolo', [`${D} popliteus`]],
    ],
  },
  caviglia: {
    budget: 90000,
    ritaglio: { ancore: [`${D} talus`, `${D} calcaneus`, /^right (first|second|third|fourth|fifth) metatarsal bone$/], margine: [40, 40, 140] },
    voci: [
      ['tibia', 'Tibia (distale)', 'osso', [`${D} tibia`]],
      ['fibula', 'Fibula (distale)', 'osso', [`${D} fibula`]],
      ['astragalo', 'Astragalo', 'osso', [`${D} talus`]],
      ['calcagno', 'Calcagno', 'osso', [`${D} calcaneus`]],
      ['navicolare', 'Navicolare', 'osso', ['navicular bone of right foot']],
      ['cuboide', 'Cuboide', 'osso', [`${D} cuboid bone`]],
      ['cuneiformi', 'Cuneiformi', 'osso', [/^right (medial|intermediate|lateral) cuneiform/]],
      ['metatarsi', 'Metatarsi', 'osso', [/^right (first|second|third|fourth|fifth) metatarsal bone$/]],
      ['falangi', 'Falangi', 'osso', [/phalanx of right (big toe|second toe|third toe|fourth toe|little toe)$/]],
      ['achille', 'Tendine d\'Achille', 'tendine', [`${D} calcaneal tendon`]],
      ['tibiale-posteriore', 'Tibiale posteriore', 'muscolo', [`${D} tibialis posterior`]],
      ['tibiale-anteriore', 'Tibiale anteriore', 'muscolo', [`${D} tibialis anterior`]],
      ['peroneo-lungo', 'Peroneo lungo', 'muscolo', [`${D} fibularis longus`]],
      ['peroneo-breve', 'Peroneo breve', 'muscolo', [`${D} fibularis brevis`]],
      ['flessore-alluce', 'Flessore lungo dell\'alluce', 'muscolo', [`${D} flexor hallucis longus`]],
      ['estensore-dita', 'Estensore lungo delle dita', 'muscolo', [`${D} extensor digitorum longus`]],
      ['soleo', 'Soleo', 'contesto', [`${D} soleus`]],
    ],
  },
};

/** Nome inglese scritto nell'intestazione del file OBJ (il nome della singola struttura, non del concetto composto). */
function nomeObj(fj) {
  const testa = fs.readFileSync(fileObj(fj), 'utf8').slice(0, 2000);
  const m = testa.match(/# English name : (.*)/);
  return m ? m[1].trim().toLowerCase() : '';
}

function leggiObj(fj) {
  const testo = fs.readFileSync(fileObj(fj), 'utf8');
  const v = [], f = [];
  for (const r of testo.split('\n')) {
    if (r.startsWith('v ')) { const p = r.split(/\s+/); v.push(+p[1], +p[2], +p[3]); } // mm, Z verso l'alto
    else if (r.startsWith('f ')) {
      const p = r.trim().split(/\s+/).slice(1).map((x) => parseInt(x, 10) - 1);
      for (let i = 1; i + 1 < p.length; i++) f.push(p[0], p[i], p[i + 1]);
    }
  }
  return { v, f };
}

function riquadro(fjs) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const fj of fjs) {
    const { v } = leggiObj(fj);
    for (let k = 0; k < v.length; k++) { const a = k % 3; if (v[k] < lo[a]) lo[a] = v[k]; if (v[k] > hi[a]) hi[a] = v[k]; }
  }
  return { lo, hi };
}

function semplifica(P, I, obiettivo) {
  if (I.length <= obiettivo) return I;
  let [S] = MeshoptSimplifier.simplify(I, P, 3, obiettivo, 0.08, []);
  if (S.length > obiettivo * 1.15) [S] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, obiettivo, 1);
  return S;
}

await MeshoptSimplifier.ready;
fs.mkdirSync(uscita, { recursive: true });

for (const [zona, spec] of Object.entries(DISTRETTI)) {
  if (soloZona && zona !== soloZona) continue;
  console.log(`\n=== ${zona}`);
  // ritaglio: riquadro attorno alle ancore, allargato del margine (mm)
  let box = null;
  if (spec.ritaglio) {
    const r = riquadro(trova(spec.ritaglio.ancore));
    box = { lo: r.lo.map((x, i) => x - spec.ritaglio.margine[i]), hi: r.hi.map((x, i) => x + spec.ritaglio.margine[i]) };
  }
  const usati = new Set();
  const voci = [];
  for (const [id, nome, categoria, criteri, opz = {}] of spec.voci) {
    let fjs = trova(criteri).filter((fj) => !usati.has(fj) && fileObj(fj));
    // soloNome: solo i file della struttura in sé, non i rami compresi nel concetto composto
    if (opz.soloNome) fjs = fjs.filter((fj) => criteri.includes(nomeObj(fj)));
    fjs.forEach((x) => usati.add(x));
    if (!fjs.length) { console.log(`  ! ${id}: nessun file`); continue; }
    const mesh = fjs.map((fj) => {
      const m = leggiObj(fj);
      if (!box) return m;
      const f = [];
      for (let t = 0; t < m.f.length; t += 3) {
        let dentro = true;
        for (let a = 0; a < 3 && dentro; a++) {
          const c = (m.v[m.f[t] * 3 + a] + m.v[m.f[t + 1] * 3 + a] + m.v[m.f[t + 2] * 3 + a]) / 3;
          if (c < box.lo[a] || c > box.hi[a]) dentro = false;
        }
        if (dentro) f.push(m.f[t], m.f[t + 1], m.f[t + 2]);
      }
      return { v: m.v, f };
    }).filter((m) => m.f.length);
    const tri = mesh.reduce((s, m) => s + m.f.length / 3, 0);
    if (!tri) { console.log(`  ! ${id}: fuori dal ritaglio`); continue; }
    voci.push({ id, nome, categoria, mesh, tri, file: fjs.length });
  }
  const totale = voci.reduce((s, v) => s + v.tri, 0);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const risultati = [];
  for (const voce of voci) {
    const ratio = Math.min(1, spec.budget / totale);
    const pos = [], idx = [];
    for (const m of voce.mesh) {
      const P0 = new Float32Array(m.v), I0 = new Uint32Array(m.f);
      const S0 = semplifica(P0, I0, Math.max(60, Math.floor((m.f.length / 3) * Math.max(ratio, 300 / voce.tri)) * 3));
      const base = pos.length / 3;
      const mappa = new Map();
      for (const i of S0) {
        if (!mappa.has(i)) { mappa.set(i, pos.length / 3 - base); pos.push(P0[i * 3], P0[i * 3 + 2], -P0[i * 3 + 1]); } // Z-su → Y-su
        idx.push(base + mappa.get(i));
      }
    }
    for (let k = 0; k < pos.length; k++) { const a = k % 3; if (pos[k] < lo[a]) lo[a] = pos[k]; if (pos[k] > hi[a]) hi[a] = pos[k]; }
    risultati.push({ voce, v: pos, i: Uint32Array.from(idx) });
    console.log(`  ${voce.id.padEnd(22)} ${String(voce.file).padStart(3)} file ${String(voce.tri).padStart(7)} → ${String(idx.length / 3).padStart(6)} tri`);
  }

  const blocchi = [];
  let off = 0;
  const parti = risultati.map(({ voce, v, i }) => {
    const nv = v.length / 3;
    const q = new Uint16Array(v.length);
    for (let k = 0; k < v.length; k++) { const a = k % 3; q[k] = Math.round(((v[k] - lo[a]) / (hi[a] - lo[a] || 1)) * 65535); }
    const i32 = nv > 65535;
    const ind = i32 ? i : Uint16Array.from(i);
    const voff = off; blocchi.push(Buffer.from(q.buffer)); off += q.byteLength;
    if (off % 4) { const pad = 4 - (off % 4); blocchi.push(Buffer.alloc(pad)); off += pad; }
    const ioff = off; blocchi.push(Buffer.from(ind.buffer, ind.byteOffset, ind.byteLength)); off += ind.byteLength;
    if (off % 4) { const pad = 4 - (off % 4); blocchi.push(Buffer.alloc(pad)); off += pad; }
    return { id: voce.id, nome: voce.nome, ruolo: voce.categoria, nv, ni: i.length, i32, voff, ioff };
  });
  const header = { v: 1, zona, fonte: 'BodyParts3D, © The Database Center for Life Science, CC BY 4.0 (modificato: selezionato, ritagliato, semplificato e quantizzato)', unita: 'mm', min: lo, max: hi, parti };
  let hj = Buffer.from(JSON.stringify(header), 'utf8');
  if (hj.length % 4) hj = Buffer.concat([hj, Buffer.alloc(4 - (hj.length % 4), 0x20)]);
  const testa = Buffer.alloc(8); testa.write('MRIC', 0, 'ascii'); testa.writeUInt32LE(hj.length, 4);
  const dest = path.join(uscita, `${zona}.bin`);
  fs.writeFileSync(dest, Buffer.concat([testa, hj, ...blocchi]));
  console.log(`  → ${dest}: ${(fs.statSync(dest).size / 1024).toFixed(0)} KB, ${parti.reduce((s, p) => s + p.ni / 3, 0)} triangoli`);
}
