import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { ApiError } from '@/core/api/types';
import { matchRoute, type FakeRoute } from './router';
import { expenseRoutes } from './expenses';
import { fxRoutes } from './fx';
import { fundRoutes } from './funds';
import { referenceRoutes } from './reference';
import { hospitalRoutes } from './hospital';
import { reviewRoutes } from './review';
import { settingsRoutes } from './settings';
import { reportRoutes } from './reports';

const ROUTES: readonly FakeRoute[] = [...expenseRoutes, ...fxRoutes, ...fundRoutes, ...referenceRoutes, ...settingsRoutes, ...reviewRoutes, ...hospitalRoutes, ...reportRoutes];

function bodyOf(data: unknown): Record<string, unknown> {
  if (typeof data === 'string' && data !== '') {
    try { const v: unknown = JSON.parse(data); return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}; } catch { return {}; }
  }
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

function headersOf(config: InternalAxiosRequestConfig): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = config.headers as unknown as { toJSON?: () => Record<string, unknown> } | undefined;
  for (const [k, v] of Object.entries(raw?.toJSON?.() ?? {})) if (typeof v === 'string') out[k.toLowerCase()] = v;
  return out;
}

/** Adaptateur axios du mode local : répond à la place du réseau, avec le format de l'API HEALTH. */
export async function fakeHealthAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const method = (config.method ?? 'get').toUpperCase();
  const [rawPath = '', qs = ''] = (config.url ?? '').split('?');
  const path = `/${rawPath.replace(/^\/+|\/+$/g, '')}`;
  const query: Record<string, unknown> = { ...Object.fromEntries(new URLSearchParams(qs)), ...((config.params as Record<string, unknown> | undefined) ?? {}) };

  const hit = matchRoute(ROUTES, method, path);
  if (!hit) {
    // Fonction pas encore disponible hors ligne : refus clair, jamais de requête réseau.
    throw new ApiError('not_found', `Fonction non disponible en mode local : ${method} ${path}`, { source: 'health', status: 404 });
  }
  const result = await hit.route.handler({ method, path: hit.params, query, body: bodyOf(config.data), headers: headersOf(config) });
  return { data: { data: result.data, ...(result.meta ? { meta: result.meta } : {}) }, status: method === 'POST' ? 201 : 200, statusText: 'OK', headers: {}, config, request: {} };
}
