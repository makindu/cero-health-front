import { ApiError } from '@/core/api/types';

/**
 * Faux serveur HEALTH du mode local : mêmes URL, mêmes champs (snake_case) et mêmes erreurs que l'API réelle,
 * mais les données vivent sur CET appareil (IndexedDB). Les écrans ne savent pas qu'ils parlent à un faux serveur.
 * Tout ce qui est ici est FICTIF (formation / démonstration) : rien n'est envoyé nulle part.
 */
export interface FakeRequest {
  method: string;
  /** Segments « :nom » de l'URL. */
  path: Record<string, string>;
  query: Record<string, unknown>;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}
export interface FakeMeta { current_page: number; per_page: number; total: number; last_page: number }
export interface FakeResponse { data: unknown; meta?: FakeMeta }
export type FakeHandler = (req: FakeRequest) => Promise<FakeResponse> | FakeResponse;
export interface FakeRoute { method: string; pattern: RegExp; keys: string[]; handler: FakeHandler }

export function route(method: string, template: string, handler: FakeHandler): FakeRoute {
  const keys: string[] = [];
  const source = template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:([A-Za-z]+)/g, (_m, key: string) => {
    keys.push(key);
    return '([^/]+)';
  });
  return { method: method.toUpperCase(), pattern: new RegExp(`^${source}$`), keys, handler };
}

export function matchRoute(routes: readonly FakeRoute[], method: string, path: string): { route: FakeRoute; params: Record<string, string> } | null {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.pattern.exec(path);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1] ?? ''); });
    return { route: r, params };
  }
  return null;
}

export const ok = (data: unknown): FakeResponse => ({ data });

export function paginate<T>(rows: readonly T[], query: Record<string, unknown>): FakeResponse {
  const perPage = Math.min(Math.max(Number(query.per_page) || 25, 1), 200);
  const total = rows.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(Number(query.page) || 1, 1), lastPage);
  return { data: rows.slice((page - 1) * perPage, page * perPage), meta: { current_page: page, per_page: perPage, total, last_page: lastPage } };
}

const fail = (kind: 'validation' | 'not_found' | 'conflict' | 'forbidden', status: number, message: string, fieldErrors?: Record<string, string[]>) =>
  new ApiError(kind, message, { source: 'health', status, fieldErrors });

/** Refus 422 comme Laravel : message + erreurs par champ. */
export const invalid = (field: string, message: string): ApiError => fail('validation', 422, message, { [field]: [message] });
export const notFound = (what: string): ApiError => fail('not_found', 404, `${what} introuvable`);
export const forbidden = (message: string): ApiError => fail('forbidden', 403, message);
export const conflict = (message: string): ApiError => fail('conflict', 409, message);

export function newId(prefix: string): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  return `${prefix}-${c?.randomUUID ? c.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`;
}

export const todayIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
