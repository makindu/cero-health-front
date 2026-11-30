import { healthClient } from '@/core/api';

type Row = Record<string, unknown>;
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});

/** Alerte de fin d'abonnement calculée par CERO CEPATEC (jaune = « warning », rouge = « danger »). */
export interface SubscriptionAlert {
  level: 'warning' | 'danger';
  code: 'ending' | 'expired' | 'grace';
  daysLeft: number;
  trial: boolean;
  endsAt: string | null;
  accessUntil: string | null;
}

export function parseAlert(raw: unknown): SubscriptionAlert | null {
  const a = rec(raw);
  if (a.level !== 'warning' && a.level !== 'danger') return null;
  const code = a.code === 'expired' || a.code === 'grace' ? a.code : 'ending';
  return {
    level: a.level,
    code,
    daysLeft: Number.isFinite(Number(a.days_left)) ? Number(a.days_left) : 0,
    trial: a.trial === true,
    endsAt: typeof a.ends_at === 'string' ? a.ends_at : null,
    accessUntil: typeof a.access_until === 'string' ? a.access_until : null,
  };
}

export const apiSubscription = {
  /** Alerte de l'établissement actif ; null = rien à signaler. */
  alert: async (): Promise<SubscriptionAlert | null> => parseAlert(rec((await healthClient.get<Row>('/subscription-alert')).data).alert),
};

/** Clé de traduction et valeurs de la phrase à afficher. */
export function alertMessage(a: SubscriptionAlert, date: (iso: string | null) => string): { key: string; values: Record<string, string | number> } {
  if (a.code === 'grace') return { key: 'subscription.grace', values: { date: date(a.accessUntil) } };
  if (a.code === 'expired') return { key: 'subscription.expired', values: {} };
  const base = a.trial ? 'subscription.trial' : 'subscription.ending';
  if (a.daysLeft <= 0) return { key: `${base}.today`, values: {} };
  if (a.daysLeft === 1) return { key: `${base}.tomorrow`, values: {} };
  return { key: `${base}.days`, values: { date: date(a.endsAt), days: a.daysLeft } };
}

/** Le jaune peut être masqué pour la journée ; le rouge reste affiché. */
export const canHide = (a: SubscriptionAlert): boolean => a.level === 'warning';
