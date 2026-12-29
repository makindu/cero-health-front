import { describe, expect, it } from 'vitest';
import { toUiPermissions } from './permission-map';

describe('permissions du catalogue vers l\'interface', () => {
  it('lire le personnel ou les unités de soins n\'ouvre pas le menu Administration', () => {
    const ui = toUiPermissions(['health.staff.read', 'health.care-units.read']);
    expect(ui).not.toContain('health.administration.view');
    expect(ui).toContain('health.staff.read');
  });
  it('gérer le personnel, les unités de soins ou les paramètres ouvre le menu Administration', () => {
    for (const code of ['health.staff.manage', 'health.care-units.manage', 'health.patients.categories']) {
      expect(toUiPermissions([code])).toContain('health.administration.view');
    }
  });
  it('les droits de dépôt et de mouvement de stock ouvrent le menu Stock, pas l\'Administration', () => {
    for (const code of ['health.deposits.read', 'health.deposits.manage', 'health.stock.move']) {
      const ui = toUiPermissions([code]);
      expect(ui).toContain('health.stock.view');
      expect(ui).toContain(code);
      expect(ui).not.toContain('health.administration.view');
    }
    // qui gère les dépôts ou passe des entrées peut aussi les voir (le serveur l'accepte de même)
    expect(toUiPermissions(['health.stock.move'])).toContain('health.deposits.read');
    expect(toUiPermissions(['health.deposits.manage'])).toContain('health.deposits.read');
  });
  it('gérer le personnel donne aussi la gestion des utilisateurs', () => {
    expect(toUiPermissions(['health.staff.manage'])).toContain('health.users.manage');
  });
  it('la caisse ne s\'ouvre que par sa propre permission (jamais déduite de la facturation ni de la trésorerie)', () => {
    for (const code of ['health.billing.read', 'health.billing.invoice', 'health.billing.read-all', 'health.treasury.manage']) {
      expect(toUiPermissions([code])).not.toContain('health.cash.view');
    }
    expect(toUiPermissions(['health.cash.read'])).toContain('health.cash.view');
  });
  it('les capacités d\'assurance financières et d\'enregistrement ont leur propre permission', () => {
    const ui = toUiPermissions(['health.insurance.view']);
    expect(ui).not.toContain('health.insurance.finance');
    expect(ui).not.toContain('health.insurance.register');
    expect(toUiPermissions(['health.insurance.finance'])).toContain('health.insurance.finance');
    expect(toUiPermissions(['health.insurance.register'])).toContain('health.insurance.register');
  });
  it('le tableau de bord a sa propre permission : « Voir les patients » ne l\'ouvre plus', () => {
    expect(toUiPermissions(['health.patients.read'])).not.toContain('health.dashboard.view');
    expect(toUiPermissions(['health.dashboard.read'])).toContain('health.dashboard.view');
    expect(toUiPermissions(['health.dashboard.read'])).not.toContain('health.patients.view');
  });
  it('chaque catalogue a sa permission, et les entrées de stock ne dépendent plus du catalogue', () => {
    expect(toUiPermissions(['health.catalog.drugs'])).toContain('health.pharmacy.catalog');
    expect(toUiPermissions(['health.catalog.drugs'])).not.toContain('health.insurance.catalog');
    expect(toUiPermissions(['health.catalog.services'])).toContain('health.insurance.catalog');
    expect(toUiPermissions(['health.catalog.services'])).not.toContain('health.pharmacy.catalog');
    for (const code of ['health.catalog.drugs', 'health.catalog.services', 'health.catalog.read']) {
      const ui = toUiPermissions([code]);
      expect(ui).not.toContain('health.stock.receive');
      expect(ui).not.toContain('health.stock.adjust');
    }
    expect(toUiPermissions(['health.stock.move'])).toEqual(expect.arrayContaining(['health.stock.receive', 'health.stock.adjust']));
  });
  it('l\'écran Catalogues s\'ouvre par l\'un des trois catalogues, jamais par la simple lecture', () => {
    for (const code of ['health.catalog.drugs', 'health.catalog.services', 'health.lab.catalog']) {
      expect(toUiPermissions([code])).toContain('health.catalogs.view');
    }
    expect(toUiPermissions(['health.catalog.read'])).not.toContain('health.catalogs.view');
    expect(toUiPermissions(['health.lab.catalog'])).not.toContain('health.pharmacy.catalog');
  });
  it('chaque page a sa propre permission : Magasins, Rapports, Activité des services', () => {
    const stores = toUiPermissions(['health.stock.purchase', 'health.stock.consume', 'health.stock.suppliers', 'health.stock.motifs']);
    expect(stores).not.toContain('health.stores.view');
    expect(toUiPermissions(['health.stores.read'])).toContain('health.stores.view');
    expect(toUiPermissions(['health.reports.activity', 'health.audit.read'])).not.toContain('health.reports.view');
    expect(toUiPermissions(['health.reports.read'])).toContain('health.reports.view');
    expect(toUiPermissions(['health.reports.activity'])).toContain('health.reports.activity');
  });
});
