import { healthClient } from '@/core/api';
import type { PaymentMethod } from '@/core/billing/invoice';
import { localDayKey } from '../appointments/scheduling';
import { apiInsurance, dueFrom, isOpenDue, type Due } from '../insurance/insurance-api';
import { daysBetween, type Amounts, type FinanceWatch, type InsurerRow, type ReceivedRow, type UnpaidRow } from './finance-watch';

/**
 * Ce que la caisse surveille (factures à encaisser, assureurs redevables, encaissé du jour), lu sur l'API HEALTH.
 * Même forme que le mode démo (`FinanceWatch`) : les trois blocs du tableau de bord ne savent pas d'où viennent les chiffres.
 * Chaque bloc ne charge que sa part (`part`) : un droit manquant pour l'un n'empêche pas les autres, et aucun faux zéro n'est affiché.
 */
export type WatchPart = 'unpaid' | 'insurers' | 'today';

type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const add = (into: Amounts, currency: string, amount: number): void => { into[currency] = (into[currency] ?? 0) + amount; };

/** Les factures sont lues par pages de 100, jusqu'à 30 pages : au-delà, le total est annoncé comme partiel. */
export const WATCH_PAGE = 100;
export const WATCH_MAX_PAGES = 30;

const METHOD: Record<string, PaymentMethod> = { cash: 'cash', mobile_money: 'mobileMoney', card: 'card', transfer: 'transfer' };

export const emptyWatch = (): FinanceWatch => ({
  unpaid: { count: 0, total: {}, oldest: [] },
  credit: { count: 0, total: {} },
  insurers: { total: {}, disputed: {}, rows: [] },
  today: { count: 0, total: {}, received: [], refunds: {} },
  coveragesPending: 0,
});

/** Factures ouvertes (reste à payer > 0), les plus anciennes d'abord. `today` et `dayOf` sont des jours civils locaux AAAA-MM-JJ. */
export function unpaidFrom(links: readonly Row[], today: string, dayOf: (iso: string) => string = localDayKey, limit = 5): FinanceWatch['unpaid'] {
  const total: Amounts = {};
  const list: UnpaidRow[] = [];
  for (const r of links) {
    if (text(r.status) === 'cancelled') continue;
    const balance = num(r.remaining_minor);
    if (balance <= 0) continue;
    const currency = text(r.currency) || 'USD';
    const created = text(r.created_at);
    list.push({
      invoiceId: text(r.id), number: `#${text(r.id)}`,
      patientName: text(r.patient_name) || (r.patient_id ? `#${text(r.patient_id)}` : ''),
      currency, balance, days: created ? daysBetween(dayOf(created), today) : 0,
    });
    add(total, currency, balance);
  }
  return { count: list.length, total, oldest: list.sort((a, b) => b.days - a.days || b.balance - a.balance).slice(0, limit) };
}

/** Créances ouvertes des organismes (statuts « ouverte » et « partielle »), par organisme et par devise. */
export function insurersFrom(groups: readonly { org: { id: string; name: string }; dues: readonly Due[] }[], limit = 5): FinanceWatch['insurers'] {
  const total: Amounts = {};
  const out: InsurerRow[] = [];
  for (const { org, dues } of groups) {
    const byCurrency = new Map<string, { outstanding: number; links: Set<string> }>();
    for (const d of dues) {
      if (!isOpenDue(d)) continue;
      const slot = byCurrency.get(d.currency) ?? { outstanding: 0, links: new Set<string>() };
      slot.outstanding += d.outstandingMinor;
      slot.links.add(d.linkId);
      byCurrency.set(d.currency, slot);
    }
    for (const [currency, s] of byCurrency) {
      out.push({ organizationId: org.id, name: org.name, currency, outstanding: s.outstanding, disputed: 0, invoices: s.links.size });
      add(total, currency, s.outstanding);
    }
  }
  // L'API ne distingue pas de rejet « contesté » : la ligne correspondante du bloc reste masquée (disputed = 0).
  return { total, disputed: {}, rows: out.sort((a, b) => b.outstanding - a.outstanding).slice(0, limit) };
}

/** Totaux du jour de `GET /billing/payments/summary` (par devise et par mode), remboursements non fournis par l'API. */
export function todayFrom(summary: Row): FinanceWatch['today'] {
  const total: Amounts = {};
  const received: ReceivedRow[] = [];
  for (const c of rows(summary.currencies)) {
    const currency = text(c.currency);
    if (!currency) continue;
    const byMethod = rec(c.by_method);
    for (const [apiMethod, method] of Object.entries(METHOD)) {
      const amount = num(byMethod[apiMethod]);
      if (amount === 0) continue;
      received.push({ method, currency, amount });
      add(total, currency, amount);
    }
  }
  return { count: num(summary.count), total, received: received.sort((a, b) => b.amount - a.amount), refunds: {} };
}

/** Début et fin du jour civil local, en instants ISO (la période demandée à l'API). */
export function todayBounds(now = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

export const financeWatchApi = {
  async read(part: WatchPart): Promise<FinanceWatch> {
    const w = emptyWatch();
    if (part === 'unpaid') {
      const all: Row[] = [];
      let partial = false;
      for (let page = 1; page <= WATCH_MAX_PAGES; page++) {
        const res = await healthClient.get<Row[]>('/billing/links', { params: { status: 'active', per_page: WATCH_PAGE, page } });
        all.push(...rows(res.data));
        if (page >= (res.meta?.lastPage ?? 1)) break;
        if (page === WATCH_MAX_PAGES) partial = true;
      }
      w.unpaid = { ...unpaidFrom(all, localDayKey(new Date())), ...(partial ? { partial: true } : {}) };
    } else if (part === 'insurers') {
      const orgs = (await apiInsurance.organizations()).filter((o) => o.status !== 'inactive').slice(0, 50);
      const groups = await Promise.all(orgs.map(async (org) => {
        const dues: Due[] = [];
        for (const status of ['open', 'partial']) {
          const res = await healthClient.get<Row[]>(`/insurance/organizations/${org.id}/dues`, { params: { status, limit: 500 } });
          dues.push(...rows(res.data).map(dueFrom));
        }
        return { org, dues };
      }));
      w.insurers = insurersFrom(groups);
      // Facultatif : sans le droit de lecture des couvertures, le compteur reste simplement masqué.
      w.coveragesPending = await apiInsurance.coveragePage({ page: 1, perPage: 1, status: 'pending' }).then((r) => r.total, () => 0);
    } else {
      const res = await healthClient.get<Row>('/billing/payments/summary', { params: todayBounds() });
      w.today = todayFrom(rec(res.data));
    }
    return w;
  },
};
