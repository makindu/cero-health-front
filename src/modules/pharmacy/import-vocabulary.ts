/**
 * Vocabulaire des tableaux de médicaments : une même unité s'écrit de plusieurs façons dans les fichiers de terrain
 * (« ces », « cés », « co » = comprimé ; « Amp » et « amp » = ampoule). Sans normalisation, chacune devient une unité
 * différente dans le catalogue. Ici : un seul nom par unité, et la lecture de la colonne « Famille ».
 */

export type ImportNature = 'medication' | 'consumable' | 'medical_device';

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Nom unique de chaque unité courante ; les formes (sans accents, sans ponctuation) rangées sous leur nom. */
const UNITS: Record<string, readonly string[]> = {
  Comprimé: ['ces', 'co', 'cp', 'cpr', 'comp', 'comprime', 'comprimes', 'tab', 'tabs', 'tablet', 'tablets'],
  Ampoule: ['amp', 'amps', 'ampoule', 'ampoules'],
  Flacon: ['fl', 'flacon', 'flacons', 'flc'],
  Capsule: ['caps', 'capsule', 'capsules', 'gelule', 'gelules'],
  Pièce: ['piece', 'pieces', 'pce', 'pc', 'pcs'],
  Boîte: ['boite', 'boites', 'bt', 'bte'],
  Litre: ['l', 'litre', 'litres'],
  Sirop: ['surop', 'sirop', 'sirops'],
  Sachet: ['sachet', 'sachets'],
  Tube: ['tube', 'tubes'],
  Rouleau: ['rouleau', 'rouleaux'],
  Kit: ['kit', 'kits'],
  Ovule: ['ovule', 'ovules'],
  Kg: ['kg', 'kilo', 'kilos'],
  Stick: ['stick', 'sticks'],
  Tige: ['tige', 'tiges'],
  Pommade: ['pommade', 'pommades'],
};
const UNIT_OF = new Map<string, string>(Object.entries(UNITS).flatMap(([name, forms]) => forms.map((f) => [f, name] as const)));

/**
 * Nom unique d'une unité. Une forme connue devient son nom (« cés » → « Comprimé ») ; une forme inconnue ou chiffrée
 * (« 30 cés », « 100ml ») est gardée telle qu'écrite, sans devinette, seulement nettoyée des espaces.
 */
export function canonicalUnit(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  return UNIT_OF.get(fold(text)) ?? text;
}

const NATURES: Record<ImportNature, readonly string[]> = {
  medication: ['medicament', 'medicaments', 'medication', 'medicine', 'drug', 'pharmacie', 'produitpharmaceutique'],
  consumable: ['consommable', 'consommables', 'consumable', 'fourniture', 'fournitures', 'materielconsommable'],
  medical_device: ['dispositifmedical', 'dispositifsmedicaux', 'dispositif', 'materielmedical', 'materiel', 'appareil', 'medicaldevice', 'device'],
};
const NATURE_OF = new Map<string, ImportNature>((Object.entries(NATURES) as [ImportNature, readonly string[]][]).flatMap(([n, forms]) => forms.map((f) => [f, n] as const)));

/** Nature d'un produit d'après la colonne « Famille » ; `undefined` si la valeur est inconnue (la ligne est alors refusée). */
export function natureOf(raw: string): ImportNature | undefined {
  return NATURE_OF.get(fold(raw));
}
