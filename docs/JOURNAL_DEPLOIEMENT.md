# CERO HEALTH — Journal de déploiement (à tenir à jour à chaque changement)

Règle : tout changement qui touche l'API, CERO ID CORE ou la base de données est noté ici AVANT d'être oublié.
Ordre général de mise en production : sauvegardes → CORE → API UZISHA/HEALTH → front HEALTH.

## 1. Sauvegardes (avant toute modification de production)
- Dump de la base UZISHA/HEALTH et de la base CORE (`mysqldump`), taille vérifiée.

## 2. CERO ID CORE (backend)
- Appliquer les patchs de `cero-health\backend\patches\` (`git apply --check` puis `git apply`).
- Permissions : `core:add-permission health.dashboard.read … --like=health.patients.read`.
- Catalogues : synchroniser le catalogue, puis
  `core:remove-permission health.catalog.manage --replace-with=health.catalog.drugs,health.catalog.services,health.stock.move`.
- Nouvelles permissions du catalogue : `health.catalog.drugs`, `health.catalog.services`, `health.lab.catalog`, `health.catalog.read`, `health.dashboard.read`.
- Orphelin à traiter : permission CORE `messaging.manage`.

## 3. API UZISHA (module Health)
- Copier les nouveaux fichiers : `robocopy "…\cero-health\backend\app\Modules\Health" "…\uzisha\api\api.uzisha.app\app\Modules\Health" /E /XC /XN /XO /XD Docs`.
- Exécuter dans l'ordre tous les scripts `cero-health\backend\scripts\apply-*.ps1` non encore appliqués en production, dont **`apply-fine-prices.ps1`** (prix fins, 4 décimales, appliqué et testé en test le 26/12/2026).
- Ordre des scripts API : `apply-fine-prices.ps1` → `apply-import-stock.ps1` → `apply-stock-paging.ps1`, puis `apply-supply-no-unit.ps1`, puis **`fix-supply-no-unit.ps1`** (correctif obligatoire du précédent : sans lui, créer une demande donne une erreur 500), puis les tests Health.
- Migrations Health : jamais `php artisan migrate` simple. Uniquement `--path=…` après `--pretend` et une sauvegarde.
- Magasins : routes `PUT /stock-deposits/{id}` et `POST /stock-deposits/{id}/active`, champ `active`.
- Import des médicaments (26/12/2026) : script `apply-import-stock.ps1` (unités unifiées `UnitVocabulary`, famille `nature`, stock initial `quantity`/`unit_cost`/`expiration_date` + `deposit_id`/`reference` sur `POST /catalog-items/import`, `StockDepositService::assertCanReceive`). Aucune migration. Une importation avec quantités exige `health.stock.move` + niveau entry/all/chief sur le dépôt.
- Stock d'un dépôt paginé (26/12/2026) : script **`apply-stock-paging.ps1`** (méthode `StockGateway::depositStockPage`, `GET /stock-deposits/{id}/stock?page=&per_page=&q=` renvoie `data` + `meta`, 25 par page, 100 maximum). Aucune migration. Avant : liste plafonnée à 100 lignes sans avertissement.
- Approvisionnement sans service (27/12/2026) : script **`apply-supply-no-unit.ps1`** (`department_id` facultatif sur `POST /supply-requests` ; sans lui `department_id = 0` et `unit_name = ''` ; un service donné mais inconnu reste refusé `health.supply.unit_invalid`). Aucune migration. Provisoire, en attendant la structure (départements) dans CERO ID CORE.
- Liens services de soins -> structure CORE (28/12/2026) : script **`apply-care-unit-links.ps1`** (7 fichiers, routes `GET/PUT /care-unit-links`, matrice de securite 295) + migration **`2026_12_28_100100_create_health_care_unit_links_table`** (`--pretend` puis `--path=...` sur la base de test faits ; PRODUCTION : sauvegarde, `--pretend`, puis `--path` seulement). `CareUnitLinkTest` : 4 tests OK ; `SecurityMatrixTest` OK.
- Lot 4 — rattachements et recettes par unite (28/12/2026) : scripts **`apply-org-links.ps1`** (routes `org-links`, matrice 297) puis **`apply-structure-revenue.ps1`** (route `structure-revenue`, matrice 298) + migration **`2026_12_28_110100_create_health_org_links_tables`** (tables `health_org_links`, `health_org_groups` ; `--pretend` puis `--path=...` sur la base de test faits ; PRODUCTION : sauvegarde, `--pretend`, puis `--path` seulement). Tests : `OrgLinkTest` 4 OK, `StructureRevenueTest` 8 OK, `SecurityMatrixTest` OK.
- Lot 5 — service demandeur des demandes d'approvisionnement (28/12/2026) : script **`apply-supply-org-unit.ps1`** puis **`apply-supply-org-unit-fix1.ps1`** (retire la règle `prohibited_with`, inexistante dans cette version de Laravel) + migration **`2026_12_28_120100_add_org_unit_to_health_supply_requests`** (colonne `org_unit_id` nullable + index `hsr_org_unit_idx` ; `--pretend` puis `--path=...` sur la base de test faits ; PRODUCTION : sauvegarde, `--pretend`, puis `--path` seulement). Tests : `SupplyTest` 13 OK, `SecurityMatrixTest` OK (298 routes, inchangé).
- Prix fins : champs `price_fine`, `sale_price_fine`, `unit_price_fine`, `unit_fine` (unité fine = centième de cent). Aucune migration de base (colonnes `double` existantes).

## 4. Front HEALTH
- Déployer APRÈS l'API : le front envoie maintenant `price_fine`, une ancienne API le refuse.
- Écrans ajoutés : Catalogues (médicaments/prix, actes/tarifs, examens/prix) ; onglet « Stock pharmacie » retiré en mode API.
- Catalogue des médicaments (mode API) : colonnes Conditionnement et Famille, filtres par famille et par unité, prix au même format.
- Import Excel : famille, unité normalisée, stock initial (quantité, coût d'achat, péremption) vers un dépôt choisi ; chaque import ajoute une NOUVELLE entrée (réimporter double le stock).
- Approvisionnement : « Nouvelle demande » reste grisé si les articles (droit `health.catalog.read`) ou les magasins ne peuvent pas être lus, avec un message rouge qui le dit ; services et fournisseurs sont facultatifs ; le champ « Service demandeur » n'est obligatoire que s'il existe des services.
- Fenêtre « Stock du magasin" (Administration → Magasins) : pagination 25 lignes + recherche différée de 300 ms.
- Démo hors ligne (zip `D:\cero-health-demo-2026-12-22.zip` → `https://demo-health.cerouzisha.com`) : seulement sur demande, le mode démo reste à 2 décimales.

## 5. Vérifications avant et après
- API : tests Health (nouveaux : FinePricingTest, FinePriceBillingTest, FinePriceImportTest, UzishaFinePriceTest, UnitVocabularyTest, PharmacyImportStockTest, UzishaImportStockTest, StockDepositPagingTest + régression). Tous passés en test le 26/12/2026.
- Front : `pnpm typecheck; pnpm check:i18n; pnpm vitest run`.
- Navigateur : import `CHP_medicaments.xlsx` (352 produits, 0 erreur) ; facture 10 / 100 / 1 comprimé ; import de `CHP_medicaments_stock_initial_TEST.xlsx` (quantités de test, à ne PAS importer en production) puis contrôle du stock du dépôt ; pagination du stock.
- Base : chaque entrée de stock importée écrit un mouvement `stock_history_controllers` avec `quantity_before`, `quantity`, `quantity_after` (vérifié le 26/12/2026 : avant 0, après = quantité).

## 6. Limites connues
- Un seul comprimé dont le prix arrondit à 0 cent ne peut pas être facturé seul (« Le total de la facture doit être positif »).
- L'API ne met pas à jour la `nature` (famille) d'un produit déjà existant lors d'un import (seulement à la création).
- Le formulaire « Ajouter un médicament » n'a pas encore de champ Famille ni de normalisation d'unité côté front.
- L'aperçu d'import affiche les prix avec le format de l'aperçu (2 à 3 décimales), différent de la liste.
- Demandes d'approvisionnement créées sans service : elles restent sans nom de service (code 0) même après la mise en place de la structure CORE ; la dépense créée à la réception n'a alors pas d'unité de soins.
- Reçu : l'affichage du prix unitaire fin sur les lignes de facture n'est pas encore fait.

## 7. Documents à mettre à jour
- `frontend/docs/API_CONTRACTS_NEEDED.md` : nouvelles routes, permissions, champs de prix fins.
- Documentation CORE : nouvelles permissions.

## 8. Reste à faire (hors déploiement immédiat)
- Structure (départements/services) dans CERO ID CORE : puis rendre le service demandeur obligatoire de nouveau et relier les demandes ; relecture swahili des nouvelles clés ; test des permissions de Catalogues avec un compte logistique ; test du mode connecté des Magasins ; colonne « Entreprises » dans l'admin CORE ; masquer les magasins inactifs dans les listes de choix.

## Historique
- 28/12/2026 (matin) : lot 4 — API : rattachements famille/groupe/prestation -> unite CORE (`/org-links`) et calcul serveur des recettes par unite (`/structure-revenue`, par devise, plus fort reste, attribution par rattachement actuel) ; front HEALTH : sources API, bouton Rattachements et Recettes actifs en connecte. Tests : API 4 + 8 OK, front structure 14 fichiers / 80 tests OK, typecheck OK. Non verifie : ecran en connecte contre un vrai CORE ; affichage de l'erreur 403 pour un utilisateur limite a certains services.
- 28/12/2026 : lot 3 (rattachement des services de soins aux unites de la structure CORE) — API : table `health_care_unit_links`, routes `care-unit-links` (lecture = droit de lecture des services, ecriture = `health.care-units.manage`, tout ou rien, une unite pour un seul service) ; front HEALTH : source API des liens, colonne et bandeau de rapprochement visibles aussi en connecte. Tests : API 4 OK, front structure 12 fichiers / 72 tests OK, typecheck OK. Non verifie : ecran en connecte contre un vrai CORE.
- 28/12/2026 : structure d'entreprise dans CERO ID CORE — API (migration `2026_12_27_100000_create_enterprise_structure_tables`, routes `enterprises/{id}/structure`, patch `core-structure-lot1.patch`) ; front CORE (patchs `core-frontend-structure*.patch`, à appliquer dans l'ordre : structure, structure-tabs, fix1, fix2, fix3) ; front HEALTH en lecture seule. PRODUCTION : sauvegarder la base CORE, lancer la migration avec `--path` (jamais `migrate` seul pour les tables Health), puis `php artisan core:add-permission` pour `health.structure.read` et `health.structure.manage` (application `CERO_HEALTH`), et attribuer ces droits aux rôles concernés.
- 27/12/2026 : approvisionnement — bouton « Nouvelle demande » expliqué quand il est grisé ; service demandeur facultatif tant que la structure CORE n'existe pas (scripts `apply-supply-no-unit.ps1` + `fix-supply-no-unit.ps1` appliqués ; SupplyTest 10 tests OK ; front supply 12 tests OK).
- 26/12/2026 : stock d'un dépôt paginé (API + écran), testé en navigateur (pagination et recherche OK).
- 26/12/2026 : catalogue — colonnes Conditionnement/Famille, filtres famille et unité ; import avec stock initial testé en navigateur (352 entrées, mouvements corrects).
- 26/12/2026 : import — familles, unités unifiées côté front ET API, stock initial vers un dépôt choisi (appliqué et testé).
- 26/12/2026 : prix fins (API appliquée en test, tests API OK ; front livré, vérifications front en cours).
- 28/12/2026 (midi) : lot 5 — API : `org_unit_id` + `unit_name` sur les demandes d'approvisionnement, dépense liée au service de soins via le lien de l'unité ; front HEALTH : « Service demandeur » = unités de la structure CORE en connecté. Tests : API 13 OK, front supply 2 fichiers / 13 tests OK, typecheck OK, i18n OK. Non verifie : ecran en connecte contre un vrai CORE.
- 28/12/2026 (après-midi) : membres des unités dans CERO ID CORE (patches `core-structure-members-lot1`, `-fix1`, `-fix2` ; front `core-frontend-structure-members`, `…-fix1` icônes du tableau, `core-frontend-structure-tree-icons`, `core-frontend-structure-views-fix1` replis par vue, `core-frontend-structure-chart-height`, `core-frontend-sidebar-collapse` + `-fix1` menu réductible) ; API HEALTH : script `apply-supply-unit-membership.ps1` (refus 403 `unit_forbidden`) ; front HEALTH : « Service demandeur » = ses unités (`my-units`), messagerie sans `ensureReference`. Tests : CORE membres 7 OK (148 assertions), structure 6 OK ; API SupplyTest 15 OK, CeroOrgUnitsTest 4 OK, CeroAuth + SecurityMatrix 20 OK ; HEALTH front 95 tests OK, i18n 5814 clés ; CORE front typecheck + 20 tests OK. Non vérifié : `access/decide` renvoyant `org_unit_ids` de bout en bout avec un jeton réel ; panneau « Membres » et écran « Service demandeur » contre un vrai CORE.
- **PRODUCTION — migrations en attente (rien n'est encore déployé)** : HEALTH `2026_12_28_100100`, `2026_12_28_110100`, `2026_12_28_120100` ; CORE `2026_12_28_130000_create_org_unit_members_table`. Pour chacune : sauvegarder la base, `php artisan migrate --pretend --path=…`, puis `migrate --path=…` (jamais `migrate` seul pour les tables Health). **Ordre de déploiement : CORE (migration + back + front) → API HEALTH (script puis code) → front HEALTH.** Une API HEALTH déployée avant CORE refuserait toute demande avec unité (liste `null` = refus).
