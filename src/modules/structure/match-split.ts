/** Découpe un texte en morceaux « trouvé / non trouvé » pour la mise en évidence d'une recherche (accents et casse ignorés, comme la recherche). */
export interface Piece { text: string; hit: boolean }

const foldChar = (c: string): string => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function splitMatch(text: string, query: string): Piece[] {
  const needle = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  if (needle === '' || text === '') return [{ text, hit: false }];
  let folded = '';
  const origin: number[] = []; // position dans le texte replié -> position dans le texte d'origine
  for (let i = 0; i < text.length; i += 1) {
    const f = foldChar(text.charAt(i));
    for (let k = 0; k < f.length; k += 1) origin.push(i);
    folded += f;
  }
  const out: Piece[] = [];
  let from = 0;
  let search = 0;
  for (;;) {
    const at = folded.indexOf(needle, search);
    if (at < 0) break;
    const start = Math.max(from, origin[at] as number);
    const end = (origin[at + needle.length - 1] as number) + 1;
    if (start > from) out.push({ text: text.slice(from, start), hit: false });
    if (end > start) out.push({ text: text.slice(start, end), hit: true });
    from = Math.max(from, end);
    search = at + needle.length;
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false });
  return out.length > 0 ? out : [{ text, hit: false }];
}
