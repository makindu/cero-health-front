# Lot 4 — Recettes par unité de structure, en mode connecté (plan à valider)

Date : 28/12/2026. Statut : **réalisé le 28/12** (étapes A rattachements API, B calcul serveur, C écran connecté). Décisions prises : attribution par rattachement actuel ; famille déduite de la source + nature du catalogue. Reste : tests réels en connecté (écran contre un vrai CORE).

## 1. Ce qui existe (démo locale — la référence métier)
- `org-revenue.ts` (pur) : facturé = lignes nettes des factures non annulées de la période ; encaissé = paiements − remboursements ± contrepassations + règlements d'organismes, répartis sur les lignes de la facture au prorata, **au plus fort reste** (la somme des unités = le total). Par devise, sans conversion. Cumul vers le haut de l'arbre. « Non réparti » pour les lignes sans unité.
- Rattachements (`org-links`) : exception par **prestation**, puis **groupe** de prestations, puis **famille** (8 familles : consultation, laboratory, pharmacy, hospitalization, room, procedure, nursing, consumable) → unité.
- L'unité d'une ligne est celle **enregistrée sur la ligne à la facturation** (instantané) ; à défaut, le rattachement actuel.

## 2. Ce que l'API Uzisha HEALTH contient réellement (constat du 28/12)
- `health_billing_links` : un lien par acte facturé (`source_type` = consultation | lab_order | dispensation | admission_days | insurance_rejection | direct…, `currency`, `total_minor`, `paid_minor`, `status` active/cancelled, `created_at`).
- `health_billing_payments` : paiements (`amount_minor`, `paid_at`) rattachés au lien. **Pas de remboursement ni de contrepassation** dans ces tables.
- `health_billing_line_pricing` (lignes avec `item_code`, `category`, `billable_minor`, `patient_minor`, parts assureur) : **écrite seulement par le calcul d'assurance**. Les autres factures n'ont leurs lignes que dans la facture Uzisha (`service_id`, `total_minor`, via `BillingGateway::getInvoiceLines`), sans code de prestation ni famille.
- Règlements d'organismes : `health_insurance_settlements` / `health_insurance_due_entries` (règlement, rejet, annulation).
- **Aucune unité de structure n'est enregistrée sur les lignes** (pas d'instantané).
- Le rapport journalier existant (`DailyReportService`) répartit déjà les paiements par colonne (consultation, laboratoire, soins, médicaments, hospitalisation) avec le même plus-fort-reste, dans la devise par défaut.

## 3. Conséquence : ce que le calcul serveur peut faire honnêtement
1. **Famille d'une ligne** : déduite de `source_type` et, pour les factures directes/visite, de la nature du catalogue (médicament/consommable/dispositif → pharmacy/consumable ; procédure/autre → procedure). Les familles `room`, `nursing` n'existent que si la source les porte (admission_days → hospitalization). À confirmer.
2. **Attribution** : uniquement par le rattachement ACTUEL (pas d'instantané). Un changement de rattachement déplace donc aussi le passé — à accepter, ou à corriger en enregistrant l'unité sur chaque ligne à la facturation (migration + changement de la facturation : sensible).
3. **Encaissé** : paiements de la période répartis au prorata des lignes (plus fort reste), règlements d'organismes par part d'organisme ; pas de remboursement à traiter (n'existe pas côté API).

## 4. Étapes proposées
- **A. Rattachements côté API** : tables `health_org_links` (kind, key, org_unit_id, unique par établissement) et `health_org_groups` (+ prestations). Routes `GET/PUT /org-links`, droit `health.care-units.manage` en écriture. Même méthode que `care-unit-links` (tout ou rien, tests).
- **B. Service de recettes** `StructureRevenueService` + `GET /structure-revenue?from&to` : par devise, `own`/`total` par unité, `none`, `grand`, `basis`. Droit « rapports ». Période en fuseau de l'établissement.
- **C. Front connecté** : source API pour liens/groupes/recettes ; réactiver le bouton « Rattachements » et l'affichage des recettes en connecté.
- **D. Tests financiers (obligatoires avant production)** : somme des unités = total au centime ; plus fort reste ; facture annulée exclue ; paiement un autre jour ; règlement d'organisme ; plusieurs devises sans conversion ; bornes de période (fuseau) ; unité inconnue de CORE → « non réparti » ; isolation entre établissements ; lecteur sans droit → 403 ; rattachement changé → effet documenté.

## 5. Pourquoi on s'arrête ici
Le plan de la démo suppose des données (code de prestation, famille, unité enregistrée sur la ligne) que l'API **ne conserve pas** pour la plupart des factures. Coder un calcul financier là-dessus sans trancher les points ci-dessous risquerait des recettes fausses, silencieusement.

## 6. Décisions à prendre
1. Familles côté API : accepter la déduction du §3.1 (source + nature du catalogue) pour la première version ?
2. Attribution : rattachement actuel seulement (rapide, le passé bouge si on change) **ou** enregistrer l'unité sur chaque ligne à la facturation (exact, mais touche la facturation) ?
3. Prestations/groupes en exception : garder l'exception par prestation (code de catalogue) — l'API n'a pas de code sur les lignes non assurées ; possible via `service_id` du catalogue. OK ?
