// Zone anatomiche della mappa (MRI progress).
// Gli id coincidono con le parti degli avatar (assets/models/corpo.bin e corpo-donna.bin) e con il vincolo
// exams_zona_valida (migrazioni 0002, 0009, 0010).

export const ZONE = [
  { id: 'neuro', nome: 'Neuro', esempio: 'RM encefalo' },
  { id: 'rachide', nome: 'Rachide', esempio: 'RM rachide lombare' },
  { id: 'spalla', nome: 'Spalla', esempio: 'RM spalla' },
  { id: 'gomito-polso', nome: 'Gomito, polso e mano', esempio: 'RM polso' },
  { id: 'seno', nome: 'Seno', esempio: 'RM mammella', avatar: 'donna' },
  { id: 'cuore', nome: 'Cuore', esempio: 'RM cardiaca' },
  { id: 'fegato', nome: 'Fegato e vie biliari', esempio: 'RM fegato' },
  { id: 'pancreas', nome: 'Pancreas', esempio: 'RM pancreas' },
  { id: 'reni', nome: 'Reni', esempio: 'RM renale' },
  { id: 'pelvi', nome: 'Pelvi', esempio: 'RM prostata' },
  { id: 'anca', nome: 'Anca', esempio: 'RM anca' },
  { id: 'ginocchio', nome: 'Ginocchio', esempio: 'RM ginocchio' },
  { id: 'caviglia', nome: 'Caviglia e piede', esempio: 'RM caviglia' },
];

export const zonaDa = (id) => ZONE.find((z) => z.id === id) || null;

// ───────── avatar: uomo (BodyParts3D) e donna (Human Reference Atlas) ─────────

export const AVATAR = {
  uomo: { nome: 'Uomo', file: 'corpo.bin', fonte: 'Modello: BodyParts3D © DBCLS · CC BY 4.0' },
  donna: { nome: 'Donna', file: 'corpo-donna.bin', fonte: 'Modello: Human Reference Atlas (NIH) · CC BY 4.0' },
};
const CHIAVE_AVATAR = 'mrinsight.avatar';
export function avatarScelto() {
  try { return localStorage.getItem(CHIAVE_AVATAR) === 'donna' ? 'donna' : 'uomo'; } catch (_) { return 'uomo'; }
}
export function scegliAvatar(a) {
  try { localStorage.setItem(CHIAVE_AVATAR, a === 'donna' ? 'donna' : 'uomo'); } catch (_) { /* niente */ }
}

// modelli 3D dei distretti che non sono una zona: le varianti femminili
export const MODELLI_EXTRA = [{ id: 'pelvi-donna', nome: 'Pelvi femminile', zona: 'pelvi' }];
/** true se l'id è un modello di distretto (una zona o una variante). */
export const modelloValido = (id) => Boolean(zonaDa(id) || MODELLI_EXTRA.some((m) => m.id === id));
/** Modello del distretto da mostrare per una zona con l'avatar scelto. */
export function modelloZona(zona, avatar = avatarScelto()) {
  const v = MODELLI_EXTRA.find((m) => m.zona === zona);
  return v && avatar === 'donna' ? v.id : zona;
}
/** Fonte del modello di un distretto, per la didascalia. */
export const fonteModello = (modello) => (modello === 'seno' || /-donna$/.test(modello) ? AVATAR.donna.fonte : AVATAR.uomo.fonte);
