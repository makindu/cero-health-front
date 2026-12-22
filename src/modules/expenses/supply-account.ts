/**
 * Catégorie de dépense affectée aux dépenses créées automatiquement par les approvisionnements reçus (démo hors ligne : réglage gardé sur l'appareil ;
 * connecté : réglage de l'établissement côté serveur, voir docs/contrat-api.md). Vide = la dépense reste « à classer » : un responsable choisit la catégorie.
 */
const KEY = 'health-supply-expense-account-local';

export function readSupplyAccount(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}

export function saveSupplyAccount(accountId: string): void {
  if (accountId === '') localStorage.removeItem(KEY); else localStorage.setItem(KEY, accountId);
}
