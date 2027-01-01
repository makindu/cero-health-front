/**
 * Recherche dans le menu (fonctions pures) : insensible aux majuscules, accents et apostrophes ; tous les mots tapés doivent se trouver
 * (dans le nom de l'écran ou celui de son groupe) ; les noms qui commencent par la recherche passent en premier.
 */
import { foldSearch } from '@/utils/search';

export interface MenuEntry { id: string; path: string; label: string; group: string }
export interface MenuHit<T extends MenuEntry> { entry: T; /** Parties du nom à mettre en évidence : [début, fin[ dans `label`. */ ranges: [number, number][] }

const foldOne = (ch: string): string =>
  ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'");

/** Texte « plié » (sans accents ni majuscules) avec, pour chaque caractère plié, la position et la longueur du caractère d'origine. */
function fold(text: string): { folded: string; start: number[]; length: number[] } {
  let folded = '';
  const start: number[] = [];
  const length: number[] = [];
  let at = 0;
  for (const ch of text) {
    const f = foldOne(ch);
    for (let k = 0; k < f.length; k += 1) { start.push(at); length.push(ch.length); }
    folded += f;
    at += ch.length;
  }
  return { folded, start, length };
}

const tokensOf = (query: string): string[] => foldSearch(query).split(' ').filter(Boolean);

/** Parties de `text` qui correspondent aux mots de `query` (fusionnées, dans l'ordre). */
export function highlightRanges(text: string, query: string): [number, number][] {
  const tokens = tokensOf(query);
  if (tokens.length === 0) return [];
  const { folded, start, length } = fold(text);
  const found: [number, number][] = [];
  for (const token of tokens) {
    let from = 0;
    for (;;) {
      const i = folded.indexOf(token, from);
      if (i < 0) break;
      const last = i + token.length - 1;
      found.push([start[i]!, start[last]! + length[last]!]);
      from = i + token.length;
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const prev = merged[merged.length - 1];
    if (prev && r[0] <= prev[1]) prev[1] = Math.max(prev[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** 0 : le nom commence par la recherche ; 1 : un mot du nom commence par elle ; 2 : elle est dans le nom ; 3 : seulement dans le groupe. */
function rank(entry: MenuEntry, tokens: string[]): number {
  const label = foldSearch(entry.label);
  const first = tokens[0]!;
  if (label.startsWith(first)) return 0;
  if (label.split(/[\s'’()/-]+/).some((w) => w.startsWith(first))) return 1;
  if (label.includes(first)) return 2;
  return 3;
}

export function searchMenu<T extends MenuEntry>(entries: readonly T[], query: string): MenuHit<T>[] {
  const tokens = tokensOf(query);
  if (tokens.length === 0) return entries.map((entry) => ({ entry, ranges: [] }));
  return entries
    .map((entry, order) => ({ entry, order, hay: foldSearch(`${entry.label} ${entry.group}`) }))
    .filter((x) => tokens.every((t) => x.hay.includes(t)))
    .map((x) => ({ entry: x.entry, order: x.order, score: rank(x.entry, tokens) }))
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((x) => ({ entry: x.entry, ranges: highlightRanges(x.entry.label, query) }));
}
