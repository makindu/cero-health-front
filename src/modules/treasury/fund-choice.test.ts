import { describe, expect, it } from 'vitest';
import { fundArg, resolveFund, type FundChoice } from './fund-choice';
import type { FundBalance } from './treasury-api';

const fund = (id: string, currency: string, over: Partial<FundBalance> = {}): FundBalance => ({ id, userId: '1', userName: 'Alice', currency, balanceMinor: 0, description: `Caisse ${id}`, isDefault: false, ...over });

describe('choix de la caisse', () => {
  it('ne demande rien avec zéro ou une seule caisse dans la devise', () => {
    expect(resolveFund([], 'USD').value).toBe('');
    expect(resolveFund([fund('1', 'USD'), fund('2', 'CDF')], 'USD')).toMatchObject({ value: '' });
    expect(resolveFund([fund('1', 'USD'), fund('2', 'CDF')], 'USD').funds).toHaveLength(1);
  });

  it('présélectionne la caisse par défaut quand il y en a plusieurs dans la devise', () => {
    const all = [fund('1', 'USD'), fund('2', 'USD', { isDefault: true }), fund('3', 'CDF')];
    expect(resolveFund(all, 'USD').value).toBe('2');
    expect(resolveFund(all, 'USD').funds.map((f) => f.id)).toEqual(['1', '2']);
  });

  it('garde la caisse choisie si elle existe, sinon revient à la caisse par défaut', () => {
    const all = [fund('1', 'USD', { isDefault: true }), fund('2', 'USD')];
    expect(resolveFund(all, 'USD', '2').value).toBe('2');
    expect(resolveFund(all, 'USD', '99').value).toBe('1');
    expect(resolveFund([fund('5', 'USD'), fund('6', 'USD')], 'USD').value).toBe('5');   // aucune par défaut : la première
  });

  it('ajoute la caisse à l\'appel d\'API seulement quand un choix existe', () => {
    const base: FundChoice = { currency: 'USD', funds: [], needs: false, value: '', fundId: undefined, set: () => undefined };
    expect(fundArg(base)).toEqual([]);
    expect(fundArg({ ...base, needs: true, value: '12', fundId: '12' })).toEqual(['12']);
  });
});
