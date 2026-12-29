/**
 * Traduction des permissions du catalogue CERO CEPATEC (ce que l'administrateur attribue)
 * vers les codes utilisés par l'interface de CERO HEALTH.
 *
 * Une permission du catalogue peut ouvrir plusieurs codes de l'interface. Le propriétaire d'une
 * entreprise reçoit déjà toutes les permissions du catalogue côté serveur : le calcul reste donc
 * identique pour tous. Ceci n'est qu'un confort d'affichage : l'API revérifie toujours.
 */
const MAP: Record<string, readonly string[]> = {
  'health.patients.read': ['health.patients.view'],
  // Une page = une permission : le tableau de bord (et le flux des patients) s'ouvre par « health.dashboard.read », plus par « Voir les patients ».
  'health.dashboard.read': ['health.dashboard.view'],
  'health.patients.create': ['health.patients.create'],
  'health.patients.update': ['health.patients.update'],
  'health.patients.merge': ['health.patients.merge'],
  'health.appointments.read': ['health.appointments.view'],
  'health.appointments.manage': ['health.appointments.create', 'health.appointments.update', 'health.appointments.cancel'],
  'health.appointments.check-in': ['health.appointments.check-in'],
  'health.triage.read': ['health.nursing.view'],
  'health.triage.record': ['health.nursing.record'],
  'health.triage.validate-care': ['health.nursing.validateCare'],
  'health.consultations.read': ['health.consultations.view'],
  'health.consultations.write': ['health.consultations.create', 'health.consultations.update'],
  'health.consultations.sign': ['health.consultations.sign'],
  'health.consultations.close': ['health.consultations.close'],
  'health.medical-records.read': ['health.medical-records.view'],
  'health.prescriptions.read': ['health.prescriptions.view'],
  'health.prescriptions.write': ['health.prescriptions.create'],
  'health.prescriptions.validate': ['health.prescriptions.validate'],
  'health.lab.read': ['health.laboratory.view'],
  'health.lab.order': ['health.laboratory.order'],
  'health.lab.collect': ['health.laboratory.collect'],
  'health.lab.result': ['health.laboratory.results.enter'],
  'health.lab.validate': ['health.laboratory.results.validate'],
  'health.lab.validate-own': ['health.laboratory.results.validate-own'],
  'health.pharmacy.read': ['health.pharmacy.view', 'health.stock.view'],
  'health.pharmacy.dispense': ['health.pharmacy.dispense', 'health.prescriptions.dispense'],
  'health.pharmacy.exception': ['health.pharmacy.exception'],
  'health.admissions.read': ['health.admissions.view'],
  'health.admissions.manage': ['health.admissions.create'],
  'health.admissions.decide': ['health.admissions.decide'],
  'health.beds.manage': ['health.beds.assign'],
  'health.discharge.approve': ['health.discharges.validate'],
  // Une capacité = une permission : voir la caisse (encaissements, totaux du jour) est « health.cash.read », jamais déduit d'un autre droit.
  'health.billing.read': ['health.billing.view'],
  'health.cash.read': ['health.cash.view'],
  'health.billing.invoice': ['health.billing.create', 'health.billing.pay', 'health.cash.record'],
  'health.billing.discount': ['health.billing.exempt'],
  'health.billing.read-all': ['health.billing.viewAll'],
  'health.billing.exception': ['health.billing.credit', 'health.laboratory.exception', 'health.discharges.exception'],
  'health.billing.manage': ['health.billing.refund', 'health.billing.cancel', 'health.billing.reverse', 'health.billing.settle', 'health.billing.configure', 'health.cash.close'],
  'health.insurance.view': ['health.insurance.view'],
  'health.insurance.manage': ['health.insurance.manage'],
  'health.insurance.validate': ['health.insurance.validate'],
  'health.insurance.authorize': ['health.insurance.authorize'],
  'health.insurance.settle': ['health.insurance.settle'],
  // Lire le personnel ou les unités de soins sert aux listes (médecin prescripteur, nom du service) : cela n'ouvre PAS le menu Administration.
  // Le menu Administration s'ouvre pour qui peut gérer le personnel, les unités de soins ou les paramètres.
  'health.staff.manage': ['health.users.manage', 'health.administration.view'],
  'health.care-units.manage': ['health.services.manage', 'health.administration.view'],
  // Structure de l'entreprise (CERO ID CORE) : lire ou gérer ouvre l'Administration, où se trouve l'onglet Structure.
  'health.structure.read': ['health.structure.read', 'health.administration.view'],
  'health.structure.manage': ['health.structure.manage', 'health.structure.read', 'health.administration.view'],
  // Les dépôts et leurs entrées vivent dans la page Stock : leurs droits ouvrent ce menu, pas l'Administration.
  'health.deposits.read': ['health.stock.view'],
  'health.deposits.manage': ['health.stock.view', 'health.deposits.read'],
  // Entrées et ajustements de stock : droit de mouvement de stock, plus lié au catalogue.
  'health.stock.move': ['health.stock.view', 'health.deposits.read', 'health.stock.receive', 'health.stock.adjust'],
  'health.audit.read': ['health.audit.view'],
  // Choisir, par utilisateur, les services dont il voit les rapports financiers.
  'health.reports.scope.manage': ['health.reports.scope', 'health.administration.view'],
  'health.treasury.manage': ['health.treasury.manage'],
  'health.cash.assign': ['health.cash.assign'],
  'health.exchange-rates.manage': ['health.exchange-rates.manage'],
  'health.social-cases.read': ['health.social-cases.view'],
  'health.social-cases.request': ['health.social-cases.request'],
  'health.social-cases.investigate': ['health.social-cases.investigate'],
  'health.social-cases.decide': ['health.social-cases.decide'],
  'health.patients.categories': ['health.settings.manage', 'health.administration.view'],
  'health.visits.read': ['health.visits.view'],
  'health.lab.catalog': ['health.laboratory.catalog', 'health.catalogs.view'],
  // Un catalogue = une permission : médicaments et prix, actes et tarifs (les examens ont « health.lab.catalog »).
  // Chacune ouvre aussi l'écran « Catalogues », avec un onglet par catalogue géré.
  'health.catalog.drugs': ['health.pharmacy.catalog', 'health.catalogs.view'],
  'health.catalog.services': ['health.insurance.catalog', 'health.catalogs.view'],
  'health.medical-records.export': ['health.patients.export'],
  'health.expenses.read': ['health.expenses.view'],
  'health.expenses.create': ['health.expenses.create'],
  'health.expenses.validate': ['health.expenses.validate'],
  'health.expenses.cancel': ['health.expenses.cancel'],
  // Étape 6 : maintenance, approvisionnement, stock (lots A à D). Les codes serveur restent valables tels quels ; on ajoute ceux que l'interface teste sous un autre nom.
  'health.maintenance.read': ['health.maintenance.view'],
  'health.supply.read': ['health.supply.view'],
  'health.supply.request-all': ['health.supply.request', 'health.supply.requestAll'],
  // Une page = une permission : Magasins s'ouvre par « health.stores.read », Rapports par « health.reports.read », Activité des services par « health.reports.activity ».
  'health.stores.read': ['health.stores.view'],
  'health.reports.read': ['health.reports.view'],
};

/** Codes de l'interface déduits des permissions du serveur (sans doublon). */
export function toUiPermissions(serverCodes: readonly string[]): string[] {
  const out = new Set<string>();
  for (const code of serverCodes) {
    // Les codes déjà au format de l'interface restent valables.
    out.add(code);
    for (const mapped of MAP[code] ?? []) out.add(mapped);
  }
  return [...out];
}
