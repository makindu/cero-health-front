import { defineCollection, runUnit } from '../unit-of-work';
import { BASE_CURRENCY, currentUser, userNumber } from './store';
import { invalid, ok, route, type FakeRoute } from './router';

/** Réglages de facturation (un seul document), dépôts de stock et restrictions de rapports par service. */
interface SettingsRow { id: string; default_deposit_id: number | null; currency: string; consultation_validity_days: number; [k: string]: unknown }
interface DepositRow { id: string; name: string; description: string; members_count: number; chief_name: string; my_level: string; [k: string]: unknown }
interface ScopeRow { id: string; user_id: number; care_unit_ids: number[]; [k: string]: unknown }

const SETTINGS = defineCollection<SettingsRow>('fake-billing-settings', [{ id: 'settings', default_deposit_id: null, currency: BASE_CURRENCY, consultation_validity_days: 1 }]);
const DEPOSITS = defineCollection<DepositRow>('fake-stock-deposits', [
  { id: '1', name: 'Pharmacie centrale', description: 'Médicaments et produits pharmaceutiques', members_count: 2, chief_name: 'Pharmacien', my_level: 'chief' },
  { id: '2', name: 'Dépôt consommables', description: 'Gants, seringues, compresses', members_count: 1, chief_name: 'Responsable hospitalisation', my_level: 'all' },
]);
const SCOPES = defineCollection<ScopeRow>('fake-report-scopes');

export const settingsRoutes: FakeRoute[] = [
  route('GET', '/billing/settings', () => runUnit(async (u) => ok((await u.list(SETTINGS))[0]))),
  route('PUT', '/billing/settings', ({ body }) => runUnit(async (u) => {
    const current = (await u.list(SETTINGS))[0]!;
    const patch: Partial<SettingsRow> = {};
    if ('consultation_validity_days' in body) {
      const days = Number(body.consultation_validity_days);
      if (!Number.isInteger(days) || days < 1 || days > 365) throw invalid('consultation_validity_days', 'La validité doit être de 1 à 365 jours.');
      patch.consultation_validity_days = days;
    }
    if ('default_deposit_id' in body) {
      const id = body.default_deposit_id === null ? null : Number(body.default_deposit_id);
      if (id !== null && !(await u.list(DEPOSITS)).some((d) => d.id === String(id))) throw invalid('default_deposit_id', 'Dépôt inconnu.');
      patch.default_deposit_id = id;
    }
    return ok(await u.update(SETTINGS, current.id, (x) => ({ ...x, ...patch })));
  })),

  route('GET', '/stock-deposits', () => runUnit(async (u) => ok(await u.list(DEPOSITS)))),

  route('GET', '/report-scopes/me', () => runUnit(async (u) => {
    const mine = (await u.list(SCOPES)).find((s) => s.user_id === userNumber(currentUser()) && s.care_unit_ids.length > 0);
    return ok({ restricted: Boolean(mine), care_unit_ids: mine?.care_unit_ids ?? [] });
  })),
  route('GET', '/report-scopes', () => runUnit(async (u) => ok((await u.list(SCOPES)).filter((s) => s.care_unit_ids.length > 0).map((s) => ({ user_id: s.user_id, care_unit_ids: s.care_unit_ids }))))),
  route('PUT', '/report-scopes/:userId', ({ path, body }) => runUnit(async (u) => {
    const userId = Number(path.userId);
    const ids = Array.isArray(body.care_unit_ids) ? body.care_unit_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    const id = `scope-${userId}`;
    const existing = await u.get(SCOPES, id);
    // Liste vide = plus de restriction : la ligne est vidée (le serveur réel la supprime).
    const row: ScopeRow = { id, user_id: userId, care_unit_ids: ids };
    if (existing || ids.length > 0) await u.put(SCOPES, row);
    return ok({ user_id: userId, care_unit_ids: ids });
  })),
];
