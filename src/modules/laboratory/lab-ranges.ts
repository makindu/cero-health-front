/**
 * Valeurs de référence conditionnelles d'un examen (fonctions pures) : selon le sexe, l'âge du patient et un contexte facultatif (grossesse, altitude…).
 * Le serveur choisit la plage la plus précise à la demande et la fige sur la ligne ; les plages « contexte » ne s'appliquent jamais seules :
 * elles sont proposées au laborantin à la saisie. Rien n'est jamais proposé comme résultat.
 */
import { effectiveBounds, evaluate, parseNumber, parseRangeText, rangeLabel, type LabPart } from './lab-specs';
import type { LabResultValue } from './lab-rules';

export type RangeSex = '' | 'M' | 'F';
export type AgeUnit = 'days' | 'months' | 'years';

/** Une plage conditionnelle telle que saisie dans l'éditeur (textes de formulaire). */
export interface LabRangeRow { sex: RangeSex; ageMin: string; ageMax: string; ageUnit: AgeUnit; context: string; low: string; high: string; refText: string }

export const AGE_UNITS: readonly AgeUnit[] = ['days', 'months', 'years'];
export const emptyRange = (): LabRangeRow => ({ sex: '', ageMin: '', ageMax: '', ageUnit: 'years', context: '', low: '', high: '', refText: '' });

type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const dec = (v: unknown): string => text(v).replace('.', ',');

export function rangeRowFromApi(r: Row): LabRangeRow {
  const unit = text(r.age_unit);
  return {
    sex: r.sex === 'M' || r.sex === 'F' ? r.sex : '',
    ageMin: text(r.age_min), ageMax: text(r.age_max),
    ageUnit: (AGE_UNITS as readonly string[]).includes(unit) ? (unit as AgeUnit) : 'years',
    context: text(r.context), low: dec(r.low), high: dec(r.high), refText: text(r.ref_text),
  };
}

const intOrNull = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const numOrNull = (s: string): number | null => (s.trim() === '' ? null : parseNumber(s));

export function rangeRowToWire(r: LabRangeRow): Row {
  const min = intOrNull(r.ageMin);
  const max = intOrNull(r.ageMax);
  return {
    sex: r.sex || null,
    age_min: min, age_max: max, age_unit: min !== null || max !== null ? r.ageUnit : null,
    context: r.context.trim() || null,
    low: numOrNull(r.low), high: numOrNull(r.high), ref_text: r.refText.trim() || null,
  };
}

export type RangeProblem = 'noCondition' | 'empty' | 'bounds' | 'ageInvalid' | 'ageOrder' | 'duplicate';

/** Problème de chaque plage (null = correcte), avec les mêmes règles que le serveur. */
export function rangeProblems(rows: readonly LabRangeRow[]): (RangeProblem | null)[] {
  const seen = new Set<string>();
  return rows.map((r) => {
    const minBad = r.ageMin.trim() !== '' && intOrNull(r.ageMin) === null;
    const maxBad = r.ageMax.trim() !== '' && intOrNull(r.ageMax) === null;
    if (minBad || maxBad) return 'ageInvalid';
    const min = intOrNull(r.ageMin);
    const max = intOrNull(r.ageMax);
    if (min !== null && max !== null && min >= max) return 'ageOrder';
    if (!r.sex && min === null && max === null && r.context.trim() === '') return 'noCondition';
    const lowBad = r.low.trim() !== '' && numOrNull(r.low) === null;
    const highBad = r.high.trim() !== '' && numOrNull(r.high) === null;
    const lo = numOrNull(r.low);
    const hi = numOrNull(r.high);
    if (lowBad || highBad || (lo !== null && hi !== null && lo > hi)) return 'bounds';
    if (lo === null && hi === null && r.refText.trim() === '') return 'empty';
    const key = [r.sex, min, max, min !== null || max !== null ? r.ageUnit : '', r.context.trim().toLowerCase()].join('|');
    if (seen.has(key)) return 'duplicate';
    seen.add(key);
    return null;
  });
}

/** Bornes à utiliser à la saisie : le texte de référence tapé (ou choisi dans les situations proposées) l'emporte s'il diffère de la plage figée. */
export function boundsFor(part: Pick<LabPart, 'low' | 'high' | 'refText'>, typedRange: string): { low: number | null; high: number | null } {
  const typed = typedRange.trim();
  if (typed !== '' && typed !== rangeLabel(part)) {
    const parsed = parseRangeText(typed);
    if (parsed) return parsed;
  }
  return effectiveBounds(part, typedRange);
}

/** Valeur saisie avec son indicateur normal / anormal, calculé sur la plage réellement retenue. Le serveur enregistre l'indicateur envoyé. */
export function flagFor(part: LabPart | undefined, v: LabResultValue): LabResultValue {
  if (!part || v.value.trim() === '') return v;
  const verdict = evaluate(v.value, boundsFor(part, v.referenceRange));
  return { ...v, flag: verdict.kind === 'ok' ? verdict.flag : 'unspecified' };
}
