import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { civilDay } from '../structure/periods';
import { normalizeClosure } from './closure-normalize';
import { CLOSURE_SCHEMA, closuresRef, type MonthClosure } from './closure-ref';
import { computeSections, pendingExpensesOf } from './closure-sections';
import { movementReport, SERVICE_ORDER } from './movement-rules';
import { movements } from './movement-service';
import { results } from './result-service';
import { summaries } from './summary-service';

const refuse = (code: string, params: Record<string, string | number> = {}): never => { throw new BusinessRuleError(`activity.${code}`, params, 'validation'); };

/** Premier et dernier jour (AAAA-MM-JJ) d'un mois AAAA-MM. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: `${month}-01`, to: civilDay(new Date(y, m, 0)) };
}

/**
 * Clôture mensuelle (mode local) : le mois doit être terminé et sans dépense « à valider » ; les chiffres de chaque partie sont alors
 * enregistrés une fois pour toutes. Ensuite, les dépenses de ce mois ne peuvent plus être créées, validées ni annulées.
 */
async function build(month: string, observations?: string): Promise<MonthClosure> {
  const range = monthRange(month);
  const [events, result, summary, maintenance] = await Promise.all([movements.events(), results.report(range), summaries.month(range), summaries.maintenance(range)]);
  const report = movementReport(events, range.from, range.to, 'month', SERVICE_ORDER);
  return { id: month, month, closedAt: '', closedBy: '', closedById: '', schema: CLOSURE_SCHEMA, sections: computeSections({ movements: report, result, summary, maintenance, ...(observations ? { observations } : {}) }) };
}

export const closures = {
  async list(): Promise<MonthClosure[]> {
    assertPermission(PERMISSIONS.reports.activity);
    const rows = await runUnit((u) => u.list(closuresRef));
    return rows.map(normalizeClosure).filter((c): c is MonthClosure => c !== null).sort((a, b) => b.month.localeCompare(a.month));
  },

  /** Aperçu d'une clôture : les chiffres tels qu'ils seraient figés maintenant, sans rien enregistrer. */
  async preview(month: string): Promise<MonthClosure> {
    assertPermission(PERMISSIONS.reports.activity);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return refuse('badMonth');
    return { ...(await build(month)), closedAt: new Date().toISOString() };
  },

  async close(input: { month: string; note?: string }): Promise<MonthClosure> {
    assertPermission(PERMISSIONS.reports.close);
    const { month } = input;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return refuse('badMonth');
    if (month >= civilDay(new Date()).slice(0, 7)) return refuse('monthNotOver');
    const built = await build(month, input.note);
    const pending = pendingExpensesOf(built);
    if (pending > 0) return refuse('pendingExpenses', { count: pending });
    return runUnit(async (u) => {
      if (await u.get(closuresRef, month)) return refuse('alreadyClosed');
      const row: MonthClosure = { ...built, closedAt: u.now.toISOString(), closedBy: u.ctx.actor.name, closedById: u.ctx.actor.id, ...(input.note?.trim() ? { note: input.note.trim() } : {}) };
      await u.insert(closuresRef, { ...row });
      return row;
    });
  },
};
