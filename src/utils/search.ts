/**
 * Recherche « tolérante » : sans tenir compte des majuscules, des accents, des différentes apostrophes (’ ‘ ´ `) ni des espaces multiples.
 * « hemogramme », « Hémogramme » et « HÉMOGRAMME » se trouvent mutuellement ; « d’urine » et « d'urine » aussi.
 */
export const foldSearch = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .replace(/\s+/g, ' ').trim();

/** Tous les mots tapés doivent se trouver (dans n'importe quel ordre) dans l'un des champs. Recherche vide = tout. */
export function matchesSearch(query: string, ...fields: readonly (string | number | null | undefined)[]): boolean {
  const tokens = foldSearch(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = foldSearch(fields.map((f) => (f === null || f === undefined ? '' : String(f))).join(' '));
  return tokens.every((t) => hay.includes(t));
}
