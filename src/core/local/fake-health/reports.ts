import { admissionsRef } from '@/modules/hospitalization/collections';
import { runUnit } from '../unit-of-work';
import { ok, route, type FakeRoute } from './router';

/**
 * Rapports du mode local : comptages et totaux de l'établissement sur une période, calculés sur les données de CET appareil.
 * Même format que l'API réelle (sections → colonnes → lignes), donc le même écran. Aucune donnée clinique.
 */
type Cell = string | number;
interface Section { key: string; columns: string[]; rows: Record<string, Cell>[] }

const WARD_LABEL: Record<string, string> = {
  generalMedicine: 'Médecine générale', pediatrics: 'Pédiatrie', maternity: 'Maternité', emergency: 'Urgences', surgery: 'Chirurgie',
  gynecology: 'Gynécologie', dentistry: 'Dentisterie', ophthalmology: 'Ophtalmologie', cardiology: 'Cardiologie',
};
const unitLabel = (key: string): string => WARD_LABEL[key] ?? key;

const dayOf = (iso: string | undefined): string => {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const within = (iso: string | undefined, from: string, to: string): boolean => {
  const k = dayOf(iso);
  return k !== '' && k >= from && k <= to;
};

function tally<T>(rows: readonly T[], key: (r: T) => string): Record<string, Cell>[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  return [...m].map(([k, count]) => ({ key: k, count }));
}
const byDay = (rows: readonly { day: string }[]): Record<string, Cell>[] => tally(rows, (r) => r.day).sort((a, b) => String(a.key).localeCompare(String(b.key)));
const section = (key: string, columns: string[], rows: Record<string, Cell>[]): Section => ({ key, columns, rows });
const sorted = (rows: Record<string, Cell>[]): Record<string, Cell>[] => [...rows].sort((a, b) => Number(b.count) - Number(a.count));

const APPOINTMENT_STATUS: Record<string, string> = { inProgress: 'inConsultation', done: 'completed', waiting: 'arrived' };
const LAB_STATUS: Record<string, string> = { resultEntered: 'resultsEntered' };
const METHOD: Record<string, string> = { mobileMoney: 'mobile_money' };

async function load() {
  const { appointmentRepo } = await import('@/modules/appointments/data');
  const { patientRepo } = await import('@/modules/patients/data');
  const { labOrdersRef } = await import('@/modules/laboratory/lab-service');
  const { invoicesRef, ledgerRef } = await import('@/modules/finance/collections');
  const [appointments, patients] = await Promise.all([appointmentRepo.list(), patientRepo.list()]);
  const { labs, admissions, invoices, ledger } = await runUnit(async (u) => ({
    labs: await u.list(labOrdersRef), admissions: await u.list(admissionsRef), invoices: await u.list(invoicesRef), ledger: await u.list(ledgerRef),
  }));
  return { appointments, patients, labs, admissions, invoices, ledger };
}

type Data = Awaited<ReturnType<typeof load>>;

function build(report: string, d: Data, from: string, to: string): Section[] {
  const appts = d.appointments.filter((a) => within(a.startsAt, from, to));
  const labs = d.labs.filter((l) => within(l.requestedAt, from, to));
  const adms = d.admissions.filter((a) => within(a.admittedAt, from, to));

  if (report === 'appointments') {
    return [
      section('summary', ['key', 'count'], [{ key: 'total', count: appts.length }, { key: 'walkIn', count: appts.filter((a) => a.walkIn).length }]),
      section('byStatus', ['key', 'count'], sorted(tally(appts, (a) => APPOINTMENT_STATUS[a.status] ?? a.status))),
      section('byUnit', ['key', 'count'], sorted(tally(appts, (a) => a.serviceLabel || unitLabel(a.service)))),
      section('byDay', ['key', 'count'], byDay(appts.map((a) => ({ day: dayOf(a.startsAt) })))),
    ];
  }
  if (report === 'laboratory') {
    const validated = labs.filter((l) => l.validation?.at);
    const mins = validated.map((l) => (Date.parse(l.validation!.at) - Date.parse(l.requestedAt)) / 60000).filter((n) => Number.isFinite(n) && n >= 0);
    const avg = mins.length > 0 ? Math.round(mins.reduce((s, n) => s + n, 0) / mins.length) : 0;
    return [
      section('summary', ['key', 'count'], [{ key: 'total', count: labs.length }, ...(mins.length > 0 ? [{ key: 'avgMinutes', count: avg }] : [])]),
      section('byStatus', ['key', 'count'], sorted(tally(labs, (l) => LAB_STATUS[l.status] ?? l.status))),
      section('byPriority', ['key', 'count'], sorted(tally(labs, (l) => l.priority))),
      section('byDay', ['key', 'count'], byDay(labs.map((l) => ({ day: dayOf(l.requestedAt) })))),
    ];
  }
  if (report === 'hospitalization') {
    return [
      section('summary', ['key', 'count'], [{ key: 'total', count: adms.length }]),
      section('byStatus', ['key', 'count'], sorted(tally(adms, (a) => a.status))),
      section('byUnit', ['key', 'count'], sorted(tally(adms, (a) => a.wardName || unitLabel(a.ward)))),
      section('byDay', ['key', 'count'], byDay(adms.map((a) => ({ day: dayOf(a.admittedAt) })))),
    ];
  }
  if (report === 'finance') {
    const invs = d.invoices.filter((i) => within(i.createdAt, from, to) && i.status !== 'cancelled' && i.status !== 'draft');
    const paidOf = (id: string, currency: string): number =>
      d.ledger.filter((e) => e.invoiceId === id && e.currency === currency).reduce((s, e) => s + (e.kind === 'payment' ? e.amount : e.kind === 'refund' || e.kind === 'reversal' ? -e.amount : 0), 0);
    const currencies = [...new Set(invs.map((i) => i.currency))];
    const invoiceRows = currencies.map((currency) => {
      const mine = invs.filter((i) => i.currency === currency);
      return { currency, count: mine.length, total_minor: mine.reduce((s, i) => s + i.totals.patient, 0), paid_minor: mine.reduce((s, i) => s + paidOf(i.id, currency), 0) };
    });
    const pays = d.ledger.filter((e) => e.kind === 'payment' && within(e.at, from, to));
    const keys = [...new Set(pays.map((p) => `${METHOD[p.method ?? ''] ?? p.method ?? 'cash'}|${p.currency}`))];
    const payRows = keys.map((k) => {
      const [method = 'cash', currency = 'USD'] = k.split('|');
      const mine = pays.filter((p) => (METHOD[p.method ?? ''] ?? p.method ?? 'cash') === method && p.currency === currency);
      return { method, currency, count: mine.length, amount_minor: mine.reduce((s, p) => s + p.amount, 0) };
    });
    return [
      section('invoices', ['currency', 'count', 'total_minor', 'paid_minor'], invoiceRows),
      section('payments', ['method', 'currency', 'count', 'amount_minor'], payRows),
    ];
  }
  // activity
  return [
    section('summary', ['key', 'count'], [
      { key: 'patients', count: d.patients.filter((p) => within(p.registeredAt, from, to)).length },
      { key: 'appointments', count: appts.length },
      { key: 'labOrders', count: labs.length },
      { key: 'admissions', count: adms.length },
    ]),
    section('byDay', ['key', 'count'], byDay(appts.map((a) => ({ day: dayOf(a.startsAt) })))),
  ];
}

const KNOWN = new Set(['activity', 'appointments', 'laboratory', 'hospitalization', 'finance']);

export const reportRoutes: FakeRoute[] = [
  route('GET', '/reports/:report', ({ path, query }) => {
    const report = KNOWN.has(path.report ?? '') ? String(path.report) : 'activity';
    const from = String(query.from ?? '');
    const to = String(query.to ?? '');
    return load().then((d) => ok({ report, from, to, sections: build(report, d, from, to) }));
  }),
];
