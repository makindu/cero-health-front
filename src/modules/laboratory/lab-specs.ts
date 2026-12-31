/**
 * Fiches techniques des examens (fonctions pures) : unité, valeurs de référence, composition.
 * Aucune valeur de référence n'est jamais inventée : elles sont saisies par le laboratoire (rien n'est prérempli).
 * Un examen COMPOSÉ (ex. hémogramme) est facturé une seule fois ; ses composants donnent les paramètres à saisir.
 */
import type { LabFlag } from './lab-rules';
import type { LabRangeRow } from './lab-ranges';

export interface LabSpec {
  /** Identifiant de l'élément de catalogue (examen de laboratoire). */
  itemId: string;
  unit: string;
  /** Bornes numériques (inclusives). Vide = pas de borne. */
  low: number | null;
  high: number | null;
  /** Texte libre de référence (ex. « Négatif ») quand il n'y a pas de bornes numériques. */
  refText: string;
  /** Composants (identifiants d'éléments de catalogue) : non vide = examen composé. */
  components: string[];
  /** Plages conditionnelles (sexe, âge, contexte) : serveur seulement. */
  ranges?: LabRangeRow[];
  updatedAt?: string;
  updatedBy?: string;
}

/** Un paramètre à saisir pour un examen (copie figée au moment de la demande). */
export interface LabPart {
  code: string;
  label: string;
  itemId: string;
  unit: string;
  low: number | null;
  high: number | null;
  refText: string;
  /** Conditions de la plage appliquée à ce patient (ex. « Femme »), figées à la demande. */
  refLabel?: string;
  /** Situations particulières proposées à la saisie (ex. grossesse) : jamais appliquées d'office. */
  alternatives?: LabPartAlternative[];
}

export interface LabPartAlternative { context: string; label: string; referenceRange: string }

export type SpecProblem = 'boundsOrder' | 'boundInvalid' | 'selfComponent' | 'componentNotLab' | 'componentIsComposite' | 'isComponentOfOther' | 'duplicateComponent' | 'compositeHasRange';

export const emptySpec = (itemId: string): LabSpec => ({ itemId, unit: '', low: null, high: null, refText: '', components: [] });
export const isComposite = (s: Pick<LabSpec, 'components'> | undefined): boolean => Boolean(s && s.components.length > 0);

/** Lit un nombre saisi (virgule ou point). Renvoie null si ce n'est pas un nombre simple. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Lit un texte de valeurs de référence : « 4,0 - 10,0 », « 4–10 », « < 5 », « > 3 », « ≤ 7 », « ≥ 2 ». Sinon null (texte libre). */
export function parseRangeText(text: string): { low: number | null; high: number | null } | null {
  const t = text.trim().replace(/\s+/g, ' ');
  const num = '([+-]?\\d+(?:[.,]\\d+)?)';
  const between = new RegExp(`^${num}\\s*(?:-|–|—|à|a)\\s*${num}(?:\\s*\\D.*)?$`, 'i').exec(t);
  if (between) { const lo = parseNumber(between[1]!), hi = parseNumber(between[2]!); return lo !== null && hi !== null && lo <= hi ? { low: lo, high: hi } : null; }
  const upper = new RegExp(`^(?:<|≤|<=)\\s*${num}(?:\\s*\\D.*)?$`).exec(t);
  if (upper) { const hi = parseNumber(upper[1]!); return hi === null ? null : { low: null, high: hi }; }
  const lower = new RegExp(`^(?:>|≥|>=)\\s*${num}(?:\\s*\\D.*)?$`).exec(t);
  if (lower) { const lo = parseNumber(lower[1]!); return lo === null ? null : { low: lo, high: null }; }
  return null;
}

/** Texte lisible des valeurs de référence d'un paramètre. */
export function rangeLabel(p: Pick<LabPart, 'low' | 'high' | 'refText'>): string {
  const n = (x: number): string => String(x).replace('.', ',');
  if (p.low !== null && p.high !== null) return `${n(p.low)} – ${n(p.high)}`;
  if (p.low !== null) return `≥ ${n(p.low)}`;
  if (p.high !== null) return `≤ ${n(p.high)}`;
  return p.refText.trim();
}

export function checkSpec(spec: LabSpec, ctx: { labItemIds: ReadonlySet<string>; others: readonly LabSpec[] }): SpecProblem | null {
  if ((spec.low !== null && !Number.isFinite(spec.low)) || (spec.high !== null && !Number.isFinite(spec.high))) return 'boundInvalid';
  if (spec.low !== null && spec.high !== null && spec.low > spec.high) return 'boundsOrder';
  if (spec.components.length > 0) {
    if (spec.low !== null || spec.high !== null) return 'compositeHasRange';
    if (new Set(spec.components).size !== spec.components.length) return 'duplicateComponent';
    for (const c of spec.components) {
      if (c === spec.itemId) return 'selfComponent';
      if (!ctx.labItemIds.has(c)) return 'componentNotLab';
      if (isComposite(ctx.others.find((o) => o.itemId === c))) return 'componentIsComposite';
    }
  }
  return null;
}

/** Un examen qui sert de composant ne peut pas devenir lui-même composé (une seule profondeur). */
export function usedAsComponent(itemId: string, specs: readonly LabSpec[]): boolean {
  return specs.some((s) => s.itemId !== itemId && s.components.includes(itemId));
}

/** Paramètres à saisir pour un examen : ses composants s'il est composé, sinon lui-même. */
export function partsFor(item: { id: string; code: string; label: string }, specs: readonly LabSpec[], catalog: readonly { id: string; code: string; label: string }[]): LabPart[] {
  const spec = specs.find((s) => s.itemId === item.id);
  const make = (it: { id: string; code: string; label: string }): LabPart => {
    const s = specs.find((x) => x.itemId === it.id);
    return { code: it.code, label: it.label, itemId: it.id, unit: s?.unit ?? '', low: s?.low ?? null, high: s?.high ?? null, refText: s?.refText ?? '' };
  };
  if (!spec || !isComposite(spec)) return [make(item)];
  return spec.components.map((id) => catalog.find((c) => c.id === id)).filter((c): c is { id: string; code: string; label: string } => Boolean(c)).map(make);
}

export type Verdict = { kind: 'none' } | { kind: 'notNumber' } | { kind: 'ok'; flag: LabFlag; direction?: 'low' | 'high' };

/**
 * Compare la valeur saisie aux valeurs de référence du paramètre.
 * Bornes numériques connues : la valeur doit être un nombre ; hors bornes = anormal (avec le sens) ; dans les bornes = normal.
 * Sans bornes : aucune interprétation automatique (le laborantin précise lui-même).
 */
export function evaluate(value: string, part: Pick<LabPart, 'low' | 'high'>): Verdict {
  if (value.trim() === '' || (part.low === null && part.high === null)) return { kind: 'none' };
  const n = parseNumber(value);
  if (n === null) return { kind: 'notNumber' };
  if (part.low !== null && n < part.low) return { kind: 'ok', flag: 'abnormal', direction: 'low' };
  if (part.high !== null && n > part.high) return { kind: 'ok', flag: 'abnormal', direction: 'high' };
  return { kind: 'ok', flag: 'normal' };
}

/** Bornes effectives d'un paramètre : celles de la fiche, sinon celles lues dans le texte de référence saisi par le laborantin. */
export function effectiveBounds(part: Pick<LabPart, 'low' | 'high'>, typedRange: string): { low: number | null; high: number | null } {
  if (part.low !== null || part.high !== null) return { low: part.low, high: part.high };
  return parseRangeText(typedRange) ?? { low: null, high: null };
}
