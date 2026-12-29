import { apiContext } from '@/core/api/api-context';
import { ApiError } from '@/core/api/types';
import { coreCall, type CoreReply } from '@/core/auth/cero-id';
import { BusinessRuleError } from '../_shared/business-error';
import type { OrgSnapshot, OrgSource } from './org-service';
import type { HeadCandidate, OrgUnit } from './org-rules';

/**
 * Source « CERO ID CORE » de la structure : HEALTH la CONSULTE seulement. La configuration (niveaux, unités, import, modèles)
 * se fait dans CERO ID CORE, car toutes les applications CERO lisent la même structure : rien n'est dupliqué ici.
 * Les identifiants de CORE sont des nombres ; l'interface les manipule en texte.
 */

interface RawUnit { id: number; code: string; name: string; parent_id: number | null; head_user_id: number | null; head?: string | null; is_active: boolean; sort_order: number }

const base = (): string => {
  const facility = apiContext.get().facilityId;
  if (!facility) throw new ApiError('config', 'Aucun établissement actif.', { source: 'id-core' });
  return `/api/v1/enterprises/${encodeURIComponent(facility)}/structure`;
};

const toUnit = (r: RawUnit): OrgUnit => ({
  id: String(r.id), code: r.code, name: r.name, parentId: r.parent_id === null ? null : String(r.parent_id),
  ...(r.head_user_id !== null ? { headId: String(r.head_user_id), head: r.head ?? '' } : {}),
  active: r.is_active, order: r.sort_order,
});

/** Convertit une réponse de CORE en données, ou en erreur de l'interface. */
function unwrap<T>(reply: CoreReply): T {
  const body = (reply.body ?? {}) as { data?: unknown; errors?: Record<string, unknown> };
  if (reply.status >= 200 && reply.status < 300) return body.data as T;
  const problem = typeof body.errors?.problem === 'string' ? body.errors.problem : null;
  if (problem) throw new BusinessRuleError(`structure.${problem}`, {}, reply.status === 409 || reply.status === 404 ? 'conflict' : 'validation');
  const kind = reply.status === 401 ? 'unauthorized' : reply.status === 403 || reply.status === 404 ? 'forbidden' : reply.status === 429 ? 'rate_limited'
    : reply.status >= 500 ? 'server' : 'unknown';
  throw new ApiError(kind, `CERO ID CORE ${reply.status}`, { source: 'id-core', status: reply.status });
}

async function read<T>(path: string): Promise<T> {
  let reply: CoreReply;
  try {
    reply = await coreCall('GET', `${base()}${path}`);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('network', 'CERO ID CORE injoignable.', { source: 'id-core' });
  }
  return unwrap<T>(reply);
}

/** Toute modification passe par CERO ID CORE : l'interface de HEALTH ne la propose pas, et ceci la refuse si on l'appelait quand même. */
const managedInCore = (): never => {
  throw new ApiError('forbidden', 'La structure se configure dans CERO ID CORE.', { source: 'id-core', code: 'managed_in_core' });
};

/** Les unités de l'utilisateur connecté (membre, responsable, et leurs sous-unités) : lisible par tout membre de l'établissement, sans droit sur la structure. */
export async function myOrgUnits(): Promise<{ id: string; name: string; path?: string }[]> {
  const data = await read<{ id: number; name: string; path?: string | null }[]>('/my-units');
  return (data ?? []).map((r) => ({ id: String(r.id), name: r.name, ...(r.path ? { path: r.path } : {}) }));
}

export const apiOrgSource: OrgSource = {
  snapshot: async (): Promise<OrgSnapshot> => {
    const data = await read<{ levels: string[]; units: RawUnit[] }>('');
    return { levels: data.levels ?? [], units: (data.units ?? []).map(toUnit) };
  },
  headCandidates: async (): Promise<HeadCandidate[]> => (await read<{ id: number; name: string }[]>('/head-candidates')).map((h) => ({ id: String(h.id), name: h.name })),
  saveLevels: async () => managedInCore(),
  createUnit: async () => managedInCore(),
  updateUnit: async () => managedInCore(),
  setActive: async () => managedInCore(),
  applyTemplate: async () => managedInCore(),
  importUnits: async () => managedInCore(),
};
