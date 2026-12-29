# CERO HEALTH — Structure en mode connecté, hébergée par CERO ID CORE (plan)

Décidé le 27/12/2026 : la structure (niveaux + unités) vit **dans CERO ID CORE** ; la page Administration → Structure de HEALTH (organigramme, modèles, import/export, niveaux, rattachements, recettes) doit fonctionner en mode connecté comme en démo. Livraison **par lots**, chacun testé avant le suivant.

## Principes
- La démo reste la référence métier : l'écran ne change pas, seule la SOURCE change (`OrgSource`, interface déjà prévue dans `org-service.ts` pour une seconde implémentation « CORE »).
- Multi-tenant : toute ligne porte `enterprise_id` ; toute route est filtrée par l'entreprise de l'URL ; tests d'isolation obligatoires.
- Permissions et non du code en dur : lecture et écriture passent par des permissions du catalogue CORE.
- Ce qui existe déjà dans CORE n'est pas recopié dans HEALTH (personnel = membres de l'entreprise ; responsable d'une unité = un membre actif).
- Aucun patch CORE appliqué par moi : `.patch` livrés dans `cero-health\backend\patches\`, appliqués par vous avec `git apply --check` puis `git apply`. Migrations CORE : sauvegarde avant, jamais sur la base réelle sans commande de sauvegarde.

## Décisions prises
| Sujet | Décision |
|---|---|
| Lieu de stockage | CERO ID CORE (tables propres à la structure, partagées par toutes les applications de l'entreprise) |
| Lecture | réservée à qui a une permission de lecture de la structure |
| Écriture | propriétaire de l'entreprise + tout membre dont un rôle porte la permission de gestion de la structure |
| Portée de la 1re livraison | toute la page (arbre, niveaux, modèles, import/export, rattachements, recettes), en lots |

## Modèle de données (CORE)
- `org_levels` : `enterprise_id` (unique), `labels` (JSON, 1 à 12 libellés).
- `org_units` : `id`, `enterprise_id`, `code` (unique par entreprise, insensible à la casse), `name`, `parent_id` (même entreprise), `head_user_id` (membre actif de l'entreprise ou vide), `is_active`, `sort_order`, horodatages. Règles reprises de `org-rules.ts` : profondeur ≤ 12, ≤ 2000 unités, pas de cycle, parent actif, pas de désactivation avec enfants actifs.

## Routes CORE (préfixe `/api/v1/enterprises/{id}/structure`)
`GET` (niveaux + unités) · `PUT levels` · `POST units` · `PUT units/{unit}` · `POST units/{unit}/active` · `POST templates/{template}` · `POST import` (tout ou rien, `dry_run`) · `GET export`.
Permissions du catalogue (par application, via `core:add-permission`) : lecture et gestion de la structure.

## Lots
1. **CORE — structure** : migrations, modèles, service de règles (copie de `org-rules.ts`), routes, permissions, tests (règles, isolation entre entreprises, droits lecture/écriture, import tout ou rien). Livré en `.patch`.
2. **Front HEALTH — source API** : implémentation `OrgSource` qui appelle CORE, `STRUCTURE_AVAILABLE` vrai en mode connecté, modèles et import/export identiques à la démo, tests.
3. **Rattachements** (`care-links` : unité ↔ service de soins / magasin / caisse) : stockage côté HEALTH (propre à l'application), clé = identifiant d'unité CORE.
4. **Recettes par unité** : agrégation des factures HEALTH par unité rattachée, périodes, tests financiers (montants entiers, une seule arrondie).
5. **Branchements** : « Service demandeur » de l'approvisionnement lu depuis la structure, puis rendu obligatoire de nouveau ; consommation interne.

## Points à vérifier avant le lot 1
- Quelle connexion de base CORE héberge les tables d'entreprise (`mysql` ou `uzisha`) : les unités doivent suivre les entreprises.
- Comment le front HEALTH s'authentifie auprès de CORE pour ces routes (client `id-core-api.ts` actuel limité à la connexion).
- Où CORE évalue les permissions effectives d'un membre (`AccessDecisionService`) pour la règle « propriétaire + permission ».

## Avancement et décision du 27/12 (soir)

**Décision (corrige le plan initial)** : la structure se CONFIGURE dans CERO ID CORE (niveaux, unités, modèles, import) ; toutes les applications CERO la LISENT. HEALTH la consulte seulement : aucune action d'écriture dans HEALTH connecté (la démo locale garde l'édition pour montrer l'écran).

**Fait**
- Lot 1 (API CORE) : tables `org_levels`, `org_units` (connexion `mysql`), routes `enterprises/{id}/structure…` (OAuth bearer, sans `first.party`), règles pures `StructureRules`, droits par `config/structure.php`. Patch `backend/patches/core-structure-lot1.patch` appliqué ; migration passée sur `cero_id_core_test` ; `EnterpriseStructureTest` : 6 tests, 134 assertions OK.
- Permissions ajoutées au catalogue (base locale) : `health.structure.read`, `health.structure.manage` — sous le code d'application **`CERO_HEALTH`** (pas `HEALTH`).
- Lot 2 (HEALTH, lecture seule) : `org-api-source.ts` (snapshot + candidats responsables, écritures refusées `managed_in_core`), `orgSource` choisit local/API à chaque appel, `coreCall` dans `cero-id.tsx`, onglet Structure visible en connecté sans boutons d'édition, rattachements/recettes masqués en connecté. typecheck, i18n (5810 clés) et tests structure/supply OK.

**À faire**
1. ~~Correction `HEALTH` → `CERO_HEALTH`~~ : faite (6 tests OK).
2. ~~Écran de configuration dans le front CERO ID CORE~~ : fait (voir ci-dessous).
3. Décider si `manage` reste lié à `health.structure.manage` ou devient un droit propre à CORE (la structure est commune à toutes les applications).
4. ~~Lot 3 (rattachements aux services de soins)~~ : fait le 28/12 (voir ci-dessous) ; lot 4 (recettes par unité, tests financiers), lot 5 (« Service demandeur » de l'approvisionnement depuis la structure).
5. Production : migration CORE, `core:add-permission` des deux codes, rôles concernés.

## Avancement du 28/12 (nuit)

- **Front CORE** : la page détails d'une entreprise est organisée en onglets (Général, Monnaies et taux, Caisse, Structure, Messagerie), section mémorisée dans l'adresse (`?section=`). L'onglet Structure est identique à celui de HEALTH : recherche surlignée, vues tableau (paginé 10/25/50), arbre et organigramme (zoom, plein écran, barre d'outils déplaçable, Auto/Étalée/Compacte), menu Configurer (niveaux, modèles, import/export Excel), formulaire d'unité. Code dans `src/structure/` ; logique pure reprise de HEALTH (`org-layout`, `pan-zoom-math`, `match-split`), interface réécrite en CSS pur (pas de Tailwind dans CORE). Patchs : `core-frontend-structure.patch` puis `core-frontend-structure-tabs.patch`, `-fix1`, `-fix2`, `-fix3` (appliqués dans cet ordre).
- **Organigramme** (HEALTH et CORE) : couleurs de référence en variables `--org-*` (clair `#EAF3FA` / cartes blanches ; sombre `#292D32` / cartes `#363C43`), niveaux teal / bleu / violet / orange. Cadrage : part du bord quand l'arbre est plus large que la zone (la racine reste visible).
- **Reste à faire** : masquer les boutons d'édition pour un simple lecteur (CORE doit exposer les droits de l'utilisateur) ; décision `manage` (point 3) ; lots 3, 4, 5.

## Lot 3 — rattachements des services de soins (28/12, nuit)

- **API HEALTH** : table `health_care_unit_links` (service de soins ↔ id d'unité CORE, sans clé étrangère vers CORE ; uniques par établissement sur le service et sur l'unité). Routes `GET /care-unit-links` et `PUT /care-unit-links` (corps `changes[{care_unit_id, org_unit_id|null}]`, tout ou rien, 500 max). Droits : lecture comme la liste des services, écriture `health.care-units.manage`. Les services ne sont jamais renommés ni supprimés.
- **Front HEALTH** : en connecté, `care-links-store` lit/écrit via l'API après contrôle des unités (existence, actives, une unité pour un seul service) avec la structure lue dans CORE. Colonne « Unité de structure » et bandeau de rapprochement visibles en connecté.
- **Non fait** : le renommage des mouvements d'activité par l'unité liée reste local (démo) ; groupes de prestations et recettes par unité = lot 4.

## Lot 4 — recettes par unité (28/12, matin)

- Fait : rattachements côté API (`org-links`), calcul serveur des recettes (`structure-revenue`) avec 8 tests financiers, branchement du front connecté. Détails et règles : `PLAN_LOT4_RECETTES_PAR_UNITE.md` et `API_CONTRACTS_NEEDED.md`.
- Limites connues : attribution par rattachement actuel (changer un rattachement déplace aussi le passé) ; familles `room` et `nursing` non reconnues côté API ; pas de remboursement/contrepassation côté API ; « Résultat par service » (dépenses) reste local.
- Reste : rien dans le plan (lot 5 réalisé ci-dessous).

## Lot 5 — service demandeur depuis la structure (28/12, midi)

- Fait : colonne `org_unit_id` sur les demandes ; l'écran envoie l'unité CORE et son nom (copie d'affichage, 150 caractères) ; liste des unités = structure CORE active quand CORE est configuré, sinon départements de l'API ; champ obligatoire tant que la liste n'est pas vide ; la dépense née de la réception suit le lien unité → service de soins.
- Limites : le nom copié sur une demande ne suit pas un renommage ultérieur de l'unité ; l'obligation est portée par l'écran, pas par le serveur ; anciennes demandes gardent leur département.
- Non vérifié : écran connecté contre un vrai CORE.

## Lot 6 — membres des unités et règle « on demande pour son service » (28/12, après-midi)

- Fait : membres rattachés aux unités dans CORE (plusieurs unités possibles ; le responsable compte d'office ; un membre agit pour les sous-unités) ; panneau « Membres » (ajout, retrait, accès hérité) réservé à « Gérer la structure » ; route `my-units` ; `access/decide` renvoie `org_unit_ids` ; l'API HEALTH refuse (403 `unit_forbidden`) une demande pour une unité qui n'est pas celle de l'utilisateur, sauf droit « demander pour tous » ; l'écran ne propose que ses unités.
- Limites : une unité désactivée ne donne plus d'accès ; l'accès hérité est calculé, pas stocké ; `health.structure.read` n'est plus requis pour les demandeurs.
- Reste à décider : circuit de validation par le chef de service (étape « chef d'unité » avant la vérification, préréglages pour petites structures, suppléant en cas d'absence) — 3 questions en attente.
- Non vérifié : de bout en bout contre un vrai CORE.
