import { describe, expect, it } from 'vitest';
import { revenueFromApi, type RawCurrencyRevenue } from './org-revenue-api';
import type { OrgUnit } from './org-rules';

const unit = (id: string, parentId: string | null): OrgUnit => ({ id, code: id, name: id, parentId, active: true } as unknown as OrgUnit);
const raw = (over: Partial<RawCurrencyRevenue> = {}): RawCurrencyRevenue => ({
  currency: 'USD', own: {}, none: { invoiced: 0, collected: 0 }, grand: { invoiced: 0, collected: 0 }, basis: { live: 0, none: 0 }, ...over,
});

describe('recettes par unité (API)', () => {
  const units = [unit('1', null), unit('2', '1'), unit('3', '1')];

  it('cumule vers le haut et la somme reste égale au total du serveur', () => {
    const r = revenueFromApi([raw({
      own: { '2': { invoiced: 2000, collected: 1000 }, '3': { invoiced: 1000, collected: 500 } },
      none: { invoiced: 300, collected: 100 }, grand: { invoiced: 3300, collected: 1600 }, basis: { live: 3, none: 1 },
    })], units).currencies[0]!;
    expect(r.total['1']).toEqual({ invoiced: 3000, collected: 1500 });
    expect(r.total['2']).toEqual({ invoiced: 2000, collected: 1000 });
    expect(r.grand).toEqual({ invoiced: 3300, collected: 1600 });
    expect(r.basis).toEqual({ snapshot: 0, live: 3, none: 1 });
  });

  it('une unité inconnue de la structure passe en « non réparti » sans rien perdre', () => {
    const r = revenueFromApi([raw({ own: { '2': { invoiced: 500, collected: 200 }, '99': { invoiced: 700, collected: 300 } }, grand: { invoiced: 1200, collected: 500 } })], units).currencies[0]!;
    expect(r.own['99']).toBeUndefined();
    expect(r.none).toEqual({ invoiced: 700, collected: 300 });
    expect(r.grand).toEqual({ invoiced: 1200, collected: 500 });
  });

  it('garde chaque devise séparée, la plus facturée d\'abord', () => {
    const r = revenueFromApi([raw({ currency: 'CDF', own: { '2': { invoiced: 10, collected: 0 } } }), raw({ currency: 'USD', own: { '2': { invoiced: 50, collected: 0 } } })], units);
    expect(r.currencies.map((c) => c.currency)).toEqual(['USD', 'CDF']);
  });

  it('accepte une réponse vide', () => {
    expect(revenueFromApi([], units).currencies).toEqual([]);
  });
});
