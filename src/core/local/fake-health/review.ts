import { defineCollection, runUnit } from '../unit-of-work';
import { invalid, notFound, ok, paginate, route, type FakeRoute } from './router';

/** Réglage du laboratoire et file « à valider » (médicaments et examens saisis à la volée). */
interface LabSettingsRow { id: string; override: boolean | null; [k: string]: unknown }
interface DrugRow { id: string; name: string; origin: string; needs_review: boolean; uses: number; catalog_item_id: number | null; created_at: string; [k: string]: unknown }
interface ExamRow { id: string; code: string; label: string; is_active: boolean; origin: string; needs_review: boolean; catalog_item_id: number | null; [k: string]: unknown }
interface ItemRow { id: string; generic_name: string; strength: string; nature: string; [k: string]: unknown }

const PLATFORM_RULE = true;
const LAB = defineCollection<LabSettingsRow>('fake-lab-settings', [{ id: 'settings', override: null }]);
const at = '2026-01-01T08:00:00.000Z';
const DRUGS = defineCollection<DrugRow>('fake-drug-names', [
  { id: '1', name: 'Paracetamol 500', origin: 'prescription', needs_review: true, uses: 4, catalog_item_id: null, created_at: at },
  { id: '2', name: 'Amoxicilline sirop', origin: 'prescription', needs_review: true, uses: 2, catalog_item_id: null, created_at: at },
  { id: '3', name: 'Ibuprofène 400 mg', origin: 'catalog', needs_review: false, uses: 9, catalog_item_id: 3, created_at: at },
]);
const EXAMS = defineCollection<ExamRow>('fake-lab-tests', [
  { id: '1', code: 'GE', label: 'Goutte épaisse', is_active: true, origin: 'catalog', needs_review: false, catalog_item_id: null },
  { id: '2', code: 'GLY', label: 'Glycemie a jeun', is_active: true, origin: 'order', needs_review: true, catalog_item_id: null },
  { id: '3', code: 'HB', label: 'Taux hemoglobine', is_active: true, origin: 'order', needs_review: true, catalog_item_id: null },
]);
const ITEMS = defineCollection<ItemRow>('fake-catalog-items', [
  { id: '1', generic_name: 'Paracétamol', strength: '500 mg', nature: 'drug' },
  { id: '2', generic_name: 'Amoxicilline', strength: '250 mg/5 ml', nature: 'drug' },
  { id: '3', generic_name: 'Ibuprofène', strength: '400 mg', nature: 'drug' },
  { id: '4', generic_name: 'Artésunate', strength: '60 mg', nature: 'drug' },
]);

const flag = (v: unknown): boolean => v === true || v === 'true';

export const reviewRoutes: FakeRoute[] = [
  route('GET', '/lab/settings', () => runUnit(async (u) => {
    const o = (await u.list(LAB))[0]?.override ?? null;
    return ok({ require_distinct_validator: o ?? PLATFORM_RULE, default: PLATFORM_RULE, overridden: o !== null });
  })),
  route('PUT', '/lab/settings', ({ body }) => runUnit(async (u) => {
    const v = body.require_distinct_validator;
    if (v !== null && typeof v !== 'boolean') throw invalid('require_distinct_validator', 'Valeur invalide.');
    await u.put(LAB, { id: 'settings', override: v });
    return ok({ require_distinct_validator: v ?? PLATFORM_RULE, default: PLATFORM_RULE, overridden: v !== null });
  })),

  route('GET', '/drug-names', ({ query }) => runUnit(async (u) => paginate((await u.list(DRUGS)).filter((d) => d.needs_review === flag(query.needs_review)), query))),
  route('PATCH', '/drug-names/:id', ({ path, body }) => runUnit(async (u) => {
    if (!(await u.get(DRUGS, path.id!))) throw notFound('Médicament');
    if ('name' in body && String(body.name).trim() === '') throw invalid('name', 'Le nom est obligatoire.');
    return ok(await u.update(DRUGS, path.id!, (x) => ({
      ...x, ...('name' in body ? { name: String(body.name).trim() } : {}), ...('needs_review' in body ? { needs_review: Boolean(body.needs_review) } : {}),
      ...('catalog_item_id' in body ? { catalog_item_id: body.catalog_item_id === null ? null : Number(body.catalog_item_id) } : {}),
    })));
  })),

  route('GET', '/lab-tests', ({ query }) => runUnit(async (u) => {
    const all = await u.list(EXAMS);
    return paginate(query.needs_review === undefined ? all : all.filter((e) => e.needs_review === flag(query.needs_review)), query);
  })),
  route('PATCH', '/lab-tests/:id', ({ path, body }) => runUnit(async (u) => {
    if (!(await u.get(EXAMS, path.id!))) throw notFound('Examen');
    if ('label' in body && String(body.label).trim() === '') throw invalid('label', 'Le nom est obligatoire.');
    return ok(await u.update(EXAMS, path.id!, (x) => ({
      ...x, ...('label' in body ? { label: String(body.label).trim() } : {}), ...('needs_review' in body ? { needs_review: Boolean(body.needs_review) } : {}),
      ...('catalog_item_id' in body ? { catalog_item_id: body.catalog_item_id === null ? null : Number(body.catalog_item_id) } : {}),
    })));
  })),

  route('GET', '/catalog-items', ({ query }) => runUnit(async (u) => {
    const q = String(query.q ?? '').trim().toLowerCase();
    return paginate((await u.list(ITEMS)).filter((i) => q === '' || `${i.generic_name} ${i.strength}`.toLowerCase().includes(q)), query);
  })),
];
