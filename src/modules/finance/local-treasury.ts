import { decimalsOf } from '@/core/money/money';
import type { LedgerEntry, PaymentMethod } from '@/core/billing/invoice';
import type { Unit } from '@/core/local/unit-of-work';
import { addMove, balanceOf, BASE_CURRENCY, currentUser, FUNDS, FX, MOVES, userNumber, type FundRow } from '@/core/local/fake-health/store';
import { latestRates } from '@/core/local/fake-health/fx';
import { BusinessRuleError } from '../_shared/business-error';
import type { CashTrace, TreasuryPort } from './finance-service';

/**
 * Pont entre la facturation locale et les caisses du faux serveur (démonstration hors ligne).
 * Règles : toute opération d'argent passe par UNE caisse du caissier connecté ; sans caisse dans la devise, l'opération est refusée ;
 * avec plusieurs caisses dans la devise, le choix est obligatoire ; chaque opération écrit dans le livre de caisse.
 * Seuls les ESPÈCES modifient le solde de la caisse ; mobile money, carte et virement sont écrits dans le livre mais hors solde.
 */
const refuse = (code: string, params: Record<string, string | number> = {}): never => { throw new BusinessRuleError(`billing.${code}`, params, 'validation'); };

async function pickFund(u: Unit, currency: string, fundId?: string): Promise<FundRow> {
  const mine = (await u.list(FUNDS)).filter((f) => f.user_id === userNumber(currentUser()) && f.currency === currency);
  if (mine.length === 0) return refuse('noFund', { currency });
  if (fundId) return mine.find((f) => f.id === fundId) ?? refuse('fundForbidden');
  if (mine.length > 1) return refuse('fundRequired', { currency });
  return mine[0]!;
}

/** Montant converti au taux configuré (la devise de base vaut 1, les autres « N pour 1 devise de base »). */
export async function convertAtConfiguredRate(u: Unit, minor: number, from: string, to: string, day: string): Promise<number> {
  if (from === to) return minor;
  const rates = latestRates(await u.list(FX), day);
  const rateOf = (c: string): number => (c === BASE_CURRENCY ? 1 : Number(rates.get(c)?.rate));
  const rf = rateOf(from);
  const rt = rateOf(to);
  if (!(rf > 0) || !(rt > 0)) return refuse('noRate', { from, to });
  return Math.round(((minor / 10 ** decimalsOf(from)) / rf) * rt * 10 ** decimalsOf(to));
}

const counted = (method: PaymentMethod | undefined): boolean => method === undefined || method === 'cash';

async function exitFrom(u: Unit, fund: FundRow, minor: number, method: PaymentMethod | undefined, motif: string, day: string): Promise<void> {
  if (counted(method) && balanceOf(await u.list(MOVES), fund.id) < minor) refuse('fundInsufficient', { fund: fund.description });
  await addMove(u, fund.id, 'exit', minor, motif, day, { method: method ?? 'cash', counted: counted(method) });
}

export const localTreasury: TreasuryPort = {
  async receive(u, i): Promise<CashTrace> {
    const tenderCurrency = i.tenderCurrency || i.currency;
    const fund = await pickFund(u, tenderCurrency, i.fundId);
    const tenderMinor = await convertAtConfiguredRate(u, i.amount, i.currency, tenderCurrency, i.day);
    if (tenderMinor <= 0) refuse('amountInvalid');
    await addMove(u, fund.id, 'entry', tenderMinor, i.motif, i.day, { method: i.method, counted: counted(i.method) });
    return { fundId: fund.id, tenderCurrency, tenderMinor };
  },

  async payOut(u, i): Promise<CashTrace> {
    const fund = await pickFund(u, i.currency, i.fundId);
    await exitFrom(u, fund, i.amount, i.method, i.motif, i.day);
    return { fundId: fund.id, tenderCurrency: i.currency, tenderMinor: i.amount };
  },

  /** Contrepassation : l'écriture inverse est faite dans LA caisse d'origine (jamais dans une autre). */
  async undo(u, original: LedgerEntry, motif, day): Promise<void> {
    if (!original.fundId || !original.tenderMinor) return;
    const fund = (await u.list(FUNDS)).find((f) => f.id === original.fundId);
    if (!fund) return;
    if (original.kind === 'refund') await addMove(u, fund.id, 'entry', original.tenderMinor, motif, day, { method: original.method ?? 'cash', counted: counted(original.method) });
    else await exitFrom(u, fund, original.tenderMinor, original.method, motif, day);
  },
};
