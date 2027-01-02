# Contrats d'API HEALTH nécessaires

> **État au 23/12/2026** : l'API HEALTH existe (273 routes, `backend/app/Modules/Health`). Les sections « Étape 6 » en bas de ce fichier décrivent les contrats **implémentés** ; les tableaux plus haut (phases 3 à 8) sont l'historique des propositions. Voir la section « Raccordement démo ↔ API » en fin de fichier.

Ancien texte : aucun endpoint HEALTH n'existait. Le fichier `src/core/api/contracts/health-endpoints.ts` décrit le
**contrat cible** (cahier des charges fonctionnel §11.2). Ces routes ne sont **pas** déclarées existantes.

Convention : enveloppe `{ success, message, data, meta }` ; erreurs `{ success:false, message, errors, data }` ;
pagination `meta: { page, perPage, total, lastPage }` ; en-tête `x-request-id` renvoyé pour le support.

| Domaine | Endpoints cibles | Phase |
|---|---|---|
| Tableau de bord | `GET /health/reports/dashboard` | 3 |
| Patients | `GET/POST /health/patients`, `GET/PUT /health/patients/{id}` | 3 |
| Rendez-vous | `GET/POST /health/appointments`, `PATCH …/{id}/status` | 4 |
| Consultations | `/health/encounters`, `…/consultations`, `…/diagnoses`, `…/prescriptions` | 4 |
| Prescriptions | `POST /health/prescriptions/{id}/dispense` | 5 |
| Laboratoire | `/health/lab-orders`, `…/results`, `/health/lab-results/{id}/validate` | 5 |
| Hospitalisation | `/health/admissions`, `…/bed-movements`, `…/discharge` | 5 |
| Facturation | `/health/billing/invoices`, `/health/invoices/{id}/payments` | 5 |
| Rapports | `/health/reports/stock`, `/health/reports/finance` | 6 |

Règles : chaque endpoint vérifie permission **et** appartenance à l'établissement côté serveur ; les actions
sensibles (consultation d'un dossier, validation, annulation) sont journalisées ; le mécanisme de transmission de
l'établissement actif reste à définir (voir `CERO_ID_CORE_QUESTIONS.md` §5).

Tant qu'un endpoint n'existe pas, l'écran correspondant affiche un état « en préparation » ou des données
**fictives clairement étiquetées** ; aucune opération simulée n'est présentée comme réelle.


## Ajouts de la phase 3 (contrats PROPOSÉS, à valider avec l'équipe backend)

Les écrans de la phase 3 consomment les routes ci-dessous via `createResourceService` (voir
`src/core/api/contracts/health-endpoints.ts`, bloc « AJOUTS PHASE 3 »). Aucune n'est déclarée existante : tant
qu'elles manquent, l'écran affiche « Service non configuré » (ou des données fictives étiquetées en mode aperçu).

| Domaine | Lecture | Commandes (POST `{collection}/{id}/{action}`) |
|---|---|---|
| Dossiers médicaux | `GET /health/medical-records` | accès journalisé côté serveur |
| Consultations | `GET /health/consultations` | `close` |
| Soins infirmiers | `GET /health/triage`, `POST …/{id}/vitals` | `start`, `complete` |
| Lits | `GET /health/beds` | `assign`, `mark-ready` |
| Prescriptions | `GET /health/prescriptions` | `dispense`, `cancel` |
| Laboratoire | `GET /health/lab-orders` | `collect`, `validate` |
| Caisse | `GET/POST /health/cash/transactions` | `close` |
| Audit | `GET /health/audit` (lecture seule, non modifiable) | — |
| Administration | `/health/administration/services`, `/facility`, `/users` (ID CORE) | — |
| Rapports | `POST /health/reports/run` | — |

Les comptes utilisateurs, rôles et mots de passe restent gérés par CERO ID CORE (voir `CERO_ID_CORE_QUESTIONS.md`).
La matrice de rôles affichée dans l'administration est une **proposition illustrative**, non appliquée.

## Ajouts « Patients » et « Rendez-vous / Accueil » (contrats PROPOSÉS)

Aucune de ces routes n'est déclarée existante ; les écrans passent par `createResourceService` et affichent
« Service non configuré » (ou des données fictives étiquetées en mode aperçu) tant qu'elles manquent.

| Besoin | Contrat cible proposé | Remarque serveur |
|---|---|---|
| Filtre par date d'inscription | `GET /health/patients?registeredFrom=AAAA-MM-JJ&registeredTo=AAAA-MM-JJ` | bornes incluses |
| Recherche de doublons | `GET /health/patients?search=<téléphone ou n° de dossier>` | la recherche doit couvrir `phone` et `fileNumber` ; la comparaison exacte est faite côté interface |
| Modification | `PUT /health/patients/{id}` | permission `health.patients.update` |
| Fusion | `POST /health/patients/{conservé}/merge { duplicateIds, reason }` | permission `health.patients.merge`, journalisée |
| Export Excel / PDF | aucun endpoint : fichier généré dans le navigateur depuis `GET /health/patients` (filtres courants, plafond 5 000 lignes) | la permission `health.patients.export` doit être revérifiée ; la traçabilité de l'export est à prévoir côté API |
| Calendrier | `GET /health/appointments?from=AAAA-MM-JJ&to=AAAA-MM-JJ&per_page=500` | jours dans le fuseau de l'établissement |
| Créneau d'un praticien | `GET /health/appointments?from&to&practitioner=` | confort d'interface uniquement |
| Création / report | `POST /health/appointments`, `POST /health/appointments/{id}/reschedule { startsAt, reason, note }` | **doit répondre 409 si le praticien a déjà un rendez-vous qui chevauche** (l'interface affiche le conflit) |
| Annulation | `POST /health/appointments/{id}/cancel { reason, note }` | motif obligatoire |
| Accueil | `POST /health/appointments/{id}/check-in`, `…/wait`, `…/start`, `…/complete`, `…/no-show`, `…/confirm` | permissions `appointments.check-in`, `.update`, `.cancel` |
| Historique | champ `history[] { type, at, by, reason?, from? }` dans le rendez-vous | produit par le serveur (utilisateur authentifié, jamais saisi par le navigateur) |
| Praticiens | à définir : l'interface déduit pour l'instant les praticiens des rendez-vous chargés | liste à fournir par CERO ID CORE (voir `CERO_ID_CORE_QUESTIONS.md`) |

Nouveaux statuts de rendez-vous : `scheduled, confirmed, arrived, waiting, inProgress, done, cancelled, noShow`.

Compléments : modification d'un rendez-vous `PUT /health/appointments/{id}` (409 si chevauchement, historique `updated` produit par le serveur) ;
historiques d'un patient via les listes existantes filtrées `?patientId=` sur `/health/consultations`, `/health/prescriptions`, `/health/admissions` ;
le numéro de dossier doit être unique par établissement (3 à 30 caractères : lettres, chiffres, `. _ / -`) et le serveur doit refuser un doublon exact.


## Accueil sans rendez-vous (proposition)
- `POST /health/triage` avec `{ patient, reason, priority, source: "walkIn" }` : enregistre l'arrivée et la place en file de triage.
- `POST /health/appointments` avec `walkIn: true` et `service` : crée une prise en charge immédiate dans un service.
- Règle attendue côté serveur : une priorité immediate / veryUrgent / urgent doit passer par le triage (le frontend le contrôle seulement par confort).

## Consultation médicale — contrats proposés (aucun n'existe aujourd'hui)

Le frontend n'appelle ces routes que lorsque l'API HEALTH est configurée ; en démonstration rien n'est envoyé ni présenté comme enregistré.
Les routes déjà déclarées dans `health-endpoints.ts` (`/health/consultations`, `/health/consultations/{id}/diagnoses`, `/health/consultations/{id}/prescriptions`) sont conservées.

| Besoin | Route proposée | Remarques |
|---|---|---|
| Créer une consultation | `POST /health/consultations` | `patientId`, `service`, `practitionerId`, `appointmentId` ou `origin = walkIn`, `triageEntryId` facultatif |
| Lire / enregistrer le dossier clinique | `GET`/`PUT /health/consultation-records/{consultationId}` (`POST` si inexistant) | Corps `{ draft }` : voir `ConsultationDraft` (`consultations/clinical/model.ts`). Contenus riches = JSON Tiptap, jamais du HTML. Le serveur doit **refuser** toute écriture si la consultation est signée/clôturée (sauf addendum) et **attribuer** auteur et date. |
| Contexte clinique du patient | `GET /health/patients/{id}/clinical-context` | Antécédents en vigueur, allergies actives, dernières constantes |
| Antécédents (niveau patient) | `GET /health/patients/{id}/antecedents`, `POST` (nouvelle entrée ou révision avec `supersedes`) | Aucune suppression ni écrasement : chaque révision crée une entrée ; origine `declared`/`observed` ; auteur, date, source |
| Vérification des antécédents | `POST /health/consultations/{id}/antecedent-verifications` | Date, auteur, `unchanged`, `changedIds` |
| Constantes du triage | `GET /health/triage/{entryId}/vitals` | Date, heure, auteur de chaque relevé ; le frontend n'invente aucune valeur |
| Diagnostics | `GET`/`POST /health/consultations/{id}/diagnoses`, `POST …/diagnoses/{diagId}/changes` | Historique complet des changements de statut/type ; jamais de suppression ; référentiel CIM-10 contrôlé : `GET /health/reference/icd10?search=` |
| Demandes d'examens / prescriptions | `POST /health/lab-orders`, `POST /health/prescriptions` avec `consultationId` | Créés dans leurs modules, liés à la consultation (pas de doublon) |
| Statuts et signature | `POST /health/consultations/{id}/{start,await-results,submit,sign,close}` | `sign` exige la permission `health.consultations.sign` et rejette si diagnostic principal, motif ou conclusion manquent |
| Addenda | `POST /health/consultations/{id}/addenda` | Autorisé uniquement après signature ; texte, auteur, date |
| Historique des modifications | `GET /health/consultations/{id}/revisions` | Produit par le serveur (source de vérité) |
| Modèles de rédaction | `GET`/`POST`/`PUT /health/consultation-templates` | `scope = personal | facility`, `target`, `content` (JSON), favoris ; les modèles communs de l'application sont dans le code |

Règles côté serveur attendues : séparation des données administratives et médicales (permission `medical-records.view` pour lire), traçabilité des lectures sensibles, assainissement du contenu riche à l'enregistrement (le frontend le fait aussi à l'affichage).

## Mode local → API (note d'architecture, Phase 1)
Les `Repository<T>` locaux définissent le contrat cible : `list`, `get`, `insert` (409 si l'identifiant existe), `update` avec
version attendue (409 en cas de conflit), journal d'audit (acteur, établissement, avant/après, motif). Une implémentation API
remplacera la fabrique de repositories sans changer les pages. Les contrats détaillés (factures avec instantané des règles,
paiements, contrepassations, créances assureur, couvertures, abonnements, séjours/lits) seront ajoutés phase par phase.

## Phase 2 — accueil et patients (règles à reproduire côté API)
- `POST /health/patients` : 409 si le numéro de dossier normalisé existe (établissement) ; numéro généré côté serveur si absent ; date de naissance non future.
- `POST /health/patients/{id}/merge` : motif obligatoire ; doublons désactivés (`mergedInto`), références (rendez-vous, triage, factures…) rattachées au dossier conservé ; jamais de suppression.
- `POST /health/appointments` : 409 si chevauchement praticien ou patient ; `walkIn=true` ⇒ statut `arrived`, refusé (422) si urgence ≥ « urgente » sans triage.
- `POST /health/appointments/{id}/{confirm|check-in|wait|start|complete|no-show|cancel|reschedule}` : transitions autorisées uniquement selon le tableau de PHASE2_RECEPTION.md ; motif requis pour cancel/reschedule ; journal (acteur, date, motif, ancien créneau).
- `POST /health/triage/{id}/{start-triage|send-to-care|transfer|discharge}` ; `POST /health/triage/{id}/vitals` ; `GET /health/triage/{id}/vitals` (lecture non encore définie).

## Phase 3 — finance (propositions à valider avec le backend)
- Catalogue `GET/PUT /health/catalog-items` (tarif privé, catégorie, actif). Organismes `/health/organizations`, contrats `/health/contracts` (règles : prestation > catégorie > général ; taux en points de base sur tarif négocié ; franchise, plafonds, quotas, autorisation préalable ; drapeaux de coordination).
- Couvertures `/health/patient-coverages` : création **toujours « pending »** ; `POST …/{id}/validate|reject|suspend` (acteur, date, note → historique). Autorisations préalables `POST /health/authorizations` (référence de l'organisme obligatoire).
- Abonnements `/health/subscriptions`. Validité des frais : `GET/POST /health/consultation-fee-config` (historique, date d'effet ≥ aujourd'hui), `GET /health/consultation-fees?patientId=`, `POST …/exempt` (motif obligatoire, permission dédiée).
- **Tarification côté serveur** : `POST /health/pricing/preview` renvoie le même détail que le moteur local (lignes, parts, justification codée, instantané des règles). Le serveur doit refaire le calcul à la création de la facture (le client ne fait pas foi).
- Factures `POST /health/billing/invoices` (lignes + `source{module,ref}` unique, `episodeId`) ; grand livre `POST /health/billing/invoices/{id}/{payments|reversals|refunds|cancel|credit|settlements|rejections}` ; **clé d'idempotence obligatoire** sur les paiements ; montants en unités mineures (entiers) + devise ; le statut est **calculé** par le serveur.
- Numérotation `FAC-AAAA-NNNNNN` continue par établissement/année, attribuée côté serveur.
- Écritures atomiques facture + grand livre + validité des frais (transaction).

## Phase 5 — laboratoire et prescriptions (propositions)
- `POST /health/laboratory/orders` crée **la demande et la facture dans la même transaction** (lignes = examens du catalogue, `source{module:'laboratory', ref:'<orderId>:<code>'}` unique, `episodeId` = consultation). Réponse : demande + facture.
- `POST …/orders/{id}/{collect|start|results|reopen|validate|amend|cancel}` ; `collect` refusé (409) tant que la part patient n'est pas soldée, sauf crédit autorisé ou exception (`POST …/payment-exception`, permission dédiée, motif obligatoire). `amend` conserve l'historique. `cancel` : avant prélèvement seulement ; annule la facture non payée, sinon marque « remboursement en attente ».
- Valeurs de résultat : texte libre saisi par le laborantin (valeur, unité, plage de référence, interprétation, commentaire) — le serveur ne les génère jamais.
- `POST /health/prescriptions` (lignes : produit, quantité entière > 0, posologie, fréquence, durée, instructions) ; `POST …/{id}/{validate|cancel}` (motif pour cancel). Dispensation = ressource distincte (Phase 6).

## Phase 6 — pharmacie (propositions)
- `POST /health/pharmacy/dispensations` : crée la dispensation **et la facture** (source `pharmacy:<id>:<ligne>`) dans la même transaction ; refuse (422/409) hors prescription validée, quantité > reste, produit hors catalogue pharmacie, stock utilisable insuffisant.
- `POST …/dispensations/{id}/dispense` : vérifie le paiement (ou crédit/exception), attribue les lots **côté serveur** (FEFO, hors périmés), écrit les mouvements, passe la prescription à `dispensed` — atomique. `POST …/{id}/cancel` avant remise (motif). `POST …/{id}/payment-exception` (permission dédiée, motif).
- Stock : `GET /health/pharmacy/stock`, `POST …/lots` (réception), `POST …/lots/{id}/adjust` (motif, jamais négatif), `GET …/movements`. À aligner avec CERO UZISHA (source de vérité du stock) : routes inconnues à ce jour.

## Phase 7 — hospitalisation (propositions)
- `GET /health/rooms`, `GET /health/beds` (état, `admissionId`). `POST /health/admissions` (patientId, bedId, motif, médecin référent, sortie prévue, consultationId) : **transaction unique** admission + occupation du lit ; 409 si lit non libre ou patient déjà hospitalisé (verrou/contrainte d'unicité côté base : un `bedId` actif par admission, un `patientId` actif).
- `POST …/admissions/{id}/transfer` (bedId, motif), `…/cancel` (motif), `…/discharge-request` et `…/discharge-request/revoke`. `POST /health/beds/{id}/{ready|maintenance}` (motif pour maintenance). Libération d'un lit toujours via « nettoyage ».

## Phase 8 — compte hospitalier (propositions)
- `GET /health/admissions/{id}/account` : factures, totaux (facturé, part patient, encaissé, dû patient, dû organismes), jours à facturer.
- `POST …/admissions/{id}/room-days` : crée la facture des jours manquants (source `room:<admission>:<jour>`, unique côté base) et marque les jours — transaction unique, idempotent.
- `POST …/admissions/{id}/discharge` (issue, note, `exceptionReason?`) : vérifie jours facturés + solde, ferme le séjour et met le lit en nettoyage — transaction unique ; 409 `room_days_unbilled` / `balance_due`; exception réservée à une permission dédiée, auditée côté serveur. Calendrier civil : fuseau de l'établissement (CERO ID CORE).

---

## Étape 6 — Lot D : Maintenance (contrat PROPOSÉ, code écrit côté `backend/app/Modules/Health`)

Référentiel d'unité : **département Uzisha existant** (`department_id`) — aucune nouvelle colonne sur les services de soins.
Permissions : `health.maintenance.read` (voir), `health.maintenance.record` (saisir, modifier, annuler, ajouter un type).
Base : `/api/health/v1`, en-tête `X-Enterprise-Id` ; `enterprise_id`, `id`, `number` interdits dans le corps.

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/maintenance/types` | types actifs (les 3 d'origine `preventive`, `corrective`, `inspection` sont créés au premier appel) |
| POST | `/maintenance/types` `{name}` | ajoute un type ; 422 si même nom (accents/casse/ponctuation ignorés) |
| GET | `/maintenance?from&to&department_id&type_id&with_cancelled&per_page` | liste paginée, plus récentes d'abord |
| POST | `/maintenance` | crée : `{day, department_id, place?, equipment, type_id, intervention, technician, is_external?}` → 201, `number` = `MT-AAAA-000001` |
| PUT | `/maintenance/{id}` | modifie (mêmes champs) ; 422 si annulée |
| POST | `/maintenance/{id}/cancel` `{reason}` | annule (motif obligatoire), l'historique reste |

Réponse : `{id, number, day, department_id, unit_name, place, equipment, type_id, type_name, intervention, technician, is_external, created_by, cancelled: null | {at, by, reason}, created_at, updated_at}` — `unit_name` et `type_name` sont figés à l'enregistrement.
Règles serveur : jour pas dans le futur ; département de l'établissement actif ; type actif ; annulation unique ; audit `maintenance.created|updated|cancelled`.
Correspondance frontend : `unitId` ↔ `department_id`, `kind` ↔ `type_id`, `external` ↔ `is_external`, `cancelled.reason` ↔ `cancelled.reason`. Le rapport (groupé par service, totaux par type) reste calculé côté client à partir de la liste.
Écart connu : en démo, `unitId` vient de la Structure (texte) ; en API ce sera l'id numérique du département — l'adaptateur API du module doit convertir.

## Étape 6 — Compléments dépenses / caisse (implémentés et testés)

- **Visibilité** : sans `health.expenses.read-all`, on voit seulement les dépenses qu'on a saisies ou celles payées par une de ses caisses ; avec `health.expenses.validate`, aussi les dépenses en attente sans caisse. Les totaux (`/expenses/summary`) suivent la même visibilité. Un rôle personnalisé qui voyait tout doit recevoir `health.expenses.read-all`.
- **Caisse choisie à la validation** : `POST /expenses/{id}/validate` accepte `fund_id` (facultatif) quand la dépense n'a pas de caisse. Une seule caisse dans la devise : prise d'office ; plusieurs : `fund_id` obligatoire (422 `health.fund.required`) ; caisse d'un autre : 422 `health.fund.invalid`. Une dépense qui porte déjà sa caisse ignore ce champ.
- **Date par défaut** : le jour local de l'établissement (fuseau de configuration), plus l'UTC.
- **Non repris** : le contrôle « solde insuffisant » à la saisie de la démo n'a pas d'équivalent (la clôture de caisse agrège les dépenses par jour et par caisse ; elles ne débitent pas le registre à la saisie). Décision à prendre avec le métier.
- **Reste à faire** : `health.expenses.classify` (classer une dépense par service) — traité avec le lot B.

## Étape 6 — Lot A : Approvisionnement (contrat IMPLÉMENTÉ, tests `SupplyTest`)

Droits : `health.supply.read`, `request` (ses dépôts), `request-all` (tout dépôt), `check`, `approve`, `receive`. Un droit par étape ; ni le vérificateur ni l'approbateur ne sont le demandeur, et ce sont deux personnes différentes (403 `health.supply.self_validation` / `same_validator`).
Visibilité : `check`, `approve` ou `receive` voient toutes les demandes ; sinon seulement les siennes (404 sinon).

| Route | Droit | Rôle |
|---|---|---|
| `GET /supply-requests` (`status`, `department_id`, `deposit_id`, `from`, `to`, `q`, `per_page`) | read | liste paginée |
| `POST /supply-requests` | request / request-all | `{deposit_id, department_id, subject, needed_by?, lines:[{catalog_item_id, quantity, unit_price_minor?}]}` → 201 |
| `GET /supply-requests/{id}` | read | détail (lignes + historique des étapes) |
| `POST /supply-requests/{id}/check` | check | `{lines:[{catalog_item_id, granted (0 = refusée), unit_price_minor?}], note?}` : TOUTES les lignes, au moins une accordée |
| `POST /supply-requests/{id}/approve` | approve | `{authorized_minor?, note?}` : chaque ligne accordée a un prix ; autorisé ≥ total estimé (défaut = total) |
| `POST /supply-requests/{id}/reject` | check (étape 1) ou approve (étape 2) | `{reason}` obligatoire |
| `POST /supply-requests/{id}/cancel` | demandeur ou approve | `{reason}` obligatoire, tant que rien n'est reçu |
| `POST /supply-requests/{id}/receive` | receive | `{lot_number, reference?, supplier_name?, account_id?, lines:[{catalog_item_id, quantity, unit_cost_minor, expires_at?}]}` |

Statuts : `submitted → checked → approved → received`, ou `rejected` / `cancelled`.
Correspondances démo → API : `unitId` ↔ `department_id` (nom figé dans `unit_name`) ; `toStoreId` ↔ `deposit_id` (dépôt Uzisha) ; `itemId` ↔ `catalog_item_id` ; `requested/granted/estimate/received/unitCost` ↔ `requested/granted/unit_price_minor/received/unit_cost_minor` ; `created/checked/approved/received/closed` ↔ `steps[]` (`stage`, `by_name`, `at`, `note`).
Réception : l'entrée de stock réutilise celle qui existe (le réceptionnaire doit être membre du dépôt avec le niveau `entry`, `all` ou `chief`), puis, si le montant reçu est > 0, crée une dépense **en attente, sans caisse** (`account_id` obligatoire alors) dont le validateur choisit la caisse. Le montant reçu ne dépasse jamais le montant autorisé (422 `over_authorized`) ni les quantités accordées. Montants en unités mineures (2 décimales) de la devise par défaut de l'établissement.
Écarts avec la démo : le fournisseur est un **texte libre** (`supplier_name`) jusqu'au lot B ; pas de route « setup » (articles = `catalog-items`, dépôts = `stock-deposits`, services = unités de soins/départements) ; quantités en unité de base du stock ; sans `request-all`, on demande seulement pour un dépôt dont on est membre (le service demandeur reste libre).

## Étape 6 — Lot B : Stock (fournisseurs, motifs, achats, consommations internes, classement des dépenses)

Base `/api/health/v1`, en-tête `X-Enterprise-Id`. Montants en unités mineures (2 décimales) de la devise par défaut de l'établissement. Erreurs : `{success:false, code, message}`.

**Permissions** : `health.stock.purchase` (enregistrer des achats), `health.stock.consume` (consommations internes), `health.stock.suppliers` (gérer les fournisseurs), `health.stock.motifs` (gérer les motifs), `health.expenses.classify` (classer une dépense). Les listes (fournisseurs, motifs) sont lisibles par quiconque touche au stock (`health.deposits.read`, `health.stock.move`, ou l'un des droits ci-dessus). Le niveau sur le dépôt reste contrôlé : achat = `entry`/`all`/`chief` ; consommation = `withdraw`/`all`/`chief`.

| Route | Rôle | Corps / filtres | Réponse |
|---|---|---|---|
| `GET suppliers?active=` | liste | — | `{data:[{id,name,phone,note,active}]}` |
| `POST suppliers` | créer | `name`(2–150), `phone?`, `note?` | 201 ; 422 si le nom existe déjà (sans accents/casse) |
| `PUT suppliers/{id}` | modifier | idem | 200 |
| `POST suppliers/{id}/active` | (dés)activer | `active:boolean` | 200 — jamais de suppression |
| `GET consumption-motifs` | liste | — | `{data:[{id,code,name,kind,builtin,active,ceiling:{amount_minor,period}\|null}]}` ; les 4 motifs d'origine (`care`,`service`,`staff`,`other`) sont créés à la première lecture |
| `POST consumption-motifs` | créer | `name`, `kind`(patient\|service\|staff\|other), `ceiling_minor?`, `ceiling_period?`(day\|week\|month) | 201 |
| `PUT consumption-motifs/{id}` | modifier | `name`, `ceiling_minor?`, `ceiling_period?` (`kind` interdit : la nature ne change jamais) | 200 |
| `POST consumption-motifs/{id}/active` | (dés)activer | `active` | 200 |
| `GET purchases?deposit_id&supplier_id&from&to&per_page` | registre | — | `{data:[achat sans lignes], meta}` |
| `GET purchases/{id}` | détail | — | achat avec `lines` |
| `POST purchases` (Idempotency-Key) | entrée groupée, tout ou rien | `deposit_id`, `supplier_id?`, `lot_number`(≤40), `reference?`, `note?`, `lines:[{catalog_item_id, quantity, unit_cost_minor?, expires_at?}]` | 201 `{id, number:"AC-2026-000001", deposit_name, supplier_name, lot_number, currency, total_minor, received_on, lines:[{catalog_item_id,label,unit,quantity,unit_cost_minor,total_minor,expires_at}]}` |
| `GET internal-consumptions?deposit_id&motif_id&staff_id&patient_id&catalog_item_id&kind&from&to` | registre | — | `{data:[…], meta}` |
| `POST internal-consumptions` (Idempotency-Key) | sortie FEFO | `deposit_id`, `catalog_item_id`, `quantity`(unité de base), `motif_id`, + bénéficiaire selon le motif : `patient_id` (patient) / `department_id` (service) / `staff_id` (personnel) ; `note?` | 201 `{id, day, quantity, value_minor\|null, motif_name, kind, patient_name, staff_name, unit_name, …}` |
| `POST expenses/{id}/classify` | classer une dépense | `care_unit_id` (présent, entier ou `null` pour détacher) | 200 ressource dépense ; 422 `health.expense.unit_invalid` ; 409 si annulée |

**Codes d'erreur** : `health.purchase.supplier_invalid`, `health.purchase.item_duplicate`, `health.purchase.currency_missing`, `health.deposit.no_entry_right` (403), `health.consumption.no_withdraw_right` (403), `health.consumption.motif_unknown|motif_inactive`, `health.consumption.beneficiary_required` (422), `health.consumption.item_invalid`, `health.consumption.insufficient_stock` (409, `usable`/`requested`), `health.consumption.ceiling_exceeded` (422), `health.consumption.ceiling_needs_cost` (422).

**Règles** : l'achat passe par l'entrée de stock existante (mêmes droits et unités) ; l'unité d'une ligne est celle de l'article (base, ou unité dérivée). La consommation interne refuse les unités dérivées : utiliser l'article principal. La valeur d'une consommation est au prix de revient des lots consommés (`null` si un lot n'a pas de prix). Le plafond (motif « personnel » uniquement) se compte par agent sur la période en cours (jour, semaine commençant le lundi, mois), avant la sortie.

**Écarts avec la démo** : l'identifiant d'un fournisseur ou d'un motif est numérique côté API ; le lieu d'une consommation « service » est un `department_id` (référentiel Uzisha) ; pas de contrôle de solde à l'entrée.

## Étape 6 — Lot C : Activité et clôtures mensuelles

Base `/api/health/v1`, en-tête `X-Enterprise-Id`. Permissions : `health.reports.activity` (lire : mouvements, résultat, clôtures, aperçu, modèle) et `health.reports.close` (clôturer, régler le modèle). Les clés des réponses reprennent celles de la démo (camelCase) pour que les écrans et exports restent les mêmes. Montants en unités mineures.

| Route | Rôle | Corps / filtres | Réponse |
|---|---|---|---|
| `GET activity/movements?from&to&granularity=day\|week\|month` | mouvements des malades | période ≤ 366 jours | `{data:{rows:[{period,service,admissions,discharges,deceased,referrals,againstAdvice,transfersIn,transfersOut,ambulatory}], totals:{…}, byService:[{service,counts}]}}` |
| `GET activity/result?from&to` | résultat par service | idem | `{data:{currencies:[{currency, rows:[{unitId,name,code,depth,invoiced,collected,expenses,net}], none:{…}, grand:{…}}], pendingExpenses}}` |
| `GET month-closures` | clôtures faites, la plus récente d'abord | — | `{data:[clôture]}` |
| `GET month-closures/preview?month=AAAA-MM` | chiffres tels qu'ils seraient figés, sans rien enregistrer | — | `{data:clôture}` |
| `GET month-closures/{AAAA-MM}` | une clôture | — | `{data:clôture}` ; 404 si absente |
| `POST month-closures` (Idempotency-Key) | clôturer | `month`, `note?` (≤ 2000, devient la partie « observations ») | 201 `{data:clôture}` |
| `GET closure-template` | modèle de présentation de l'établissement | — | `{data:{version:1, sections:[{id,enabled,title?,isNew?}]}}` ; défaut : toutes les parties activées |
| `PUT closure-template` | régler le modèle | `sections:[{id,enabled,title?(≤80)}]` | 200 modèle effectif (parties inconnues ou en double ignorées ; parties du produit non citées ajoutées en fin, masquées) |
| `DELETE closure-template` | revenir au modèle par défaut | — | 200 modèle par défaut |

`clôture` = `{id:"AAAA-MM", month, closedAt (ISO), closedBy, closedById, schema, note, sections:{idPartie:{v, data}}}`. Parties (id stable, `v` = version de la forme) : `keyFigures`, `patientTotals`, `expensesByCategory`, `supply`, `consumption`, `movementsDetail`, `resultByService`, `maintenance`, `observations`. Les chiffres sont calculés UNE fois, à la clôture, puis figés (enregistrement en ajout seul). Une partie ajoutée plus tard n'apparaît pas dans les anciennes clôtures ; une version plus récente que celle que l'écran sait lire doit être signalée sans bloquer le reste.

**Règles** : le mois doit être terminé (422 `health.closure.month_not_over`) ; aucune dépense « à valider » dans le mois (422 `health.closure.pending_expenses`, `count`) ; mois déjà clôturé (409 `health.closure.already_closed`) ; mois invalide (422 `health.closure.bad_month`) ; période trop longue (422 `health.activity.range_too_long`). Une fois le mois clôturé, ses dépenses ne peuvent plus être créées, validées, annulées ni classées (409 `health.closure.month_closed`).

**Sources des chiffres** : mouvements = admissions, séjours (transferts entre services de soins) et sorties (`home`/`other` = sortie simple, `transferred_out` = référé, `against_advice`, `deceased`) ; passages ambulatoires = consultations non brouillon d'un patient non hospitalisé ce jour-là. Résultat = facturé (factures créées dans la période) et encaissé (paiements de la période) moins dépenses VALIDÉES (date de la dépense). Synthèse = dépenses validées par compte, approvisionnements (créés/réceptionnés/refusés/annulés), consommations internes (lot B). Jours en fuseau local de l'établissement.

**Écarts avec la démo** : « service » = **service de soins** (unité de soins) de l'API, et non l'arbre d'unités de structure (`depth` toujours 0, pas de cumul parent/enfant) ; une facture est rattachée au service de sa consultation ou de son hospitalisation, les autres (laboratoire, pharmacie, consommations, ventes directes) sont dans `none` (« non réparti ») ; le modèle de présentation est un réglage de l'établissement côté serveur (plus d'enregistrement local) ; les libellés des services (clés `generalMedicine`, etc. de la démo) deviennent les noms des services de soins.

## Étape 6 — Lot E : Magasins (transferts, inventaires, droits par magasin) — 24/12/2026

Tests : `StoreTransferTest` (9), `StoreInventoryTest` (7), `SecurityMatrixTest` (291 routes). Tables : `health_store_transfers`, `…_transfer_lines`, `…_transfer_lots`, `health_store_member_rights`, `health_store_inventories`, `…_inventory_lines`. Quantités entières (FEFO). Toutes les routes : permission de menu `health.stores.read` + **droit par magasin** vérifié par le service.

Droits par magasin (`stock-deposits/{id}/…`) : base donnée par le niveau Uzisha (`entry` → `receive`, `withdraw` → `issue`, `all` / `chief` → tous), plus droits fins posés par HEALTH : `transfer`, `validateTransfer`, `receiveTransfer`, `count`, `validateCount` (et `receive`, `issue`).

| Route | Rôle |
|---|---|
| `GET stock-deposits/{id}/rights` | membres, niveau, droits fins et base (liste pour `health.stores.read` ou `health.deposits.manage`) |
| `PUT stock-deposits/{id}/rights` | remplace les droits fins `{members:[{user_id,rights[]}]}` (`health.deposits.manage`) |
| `GET stock-deposits/{id}/my-rights` | droits effectifs de l'utilisateur sur ce magasin |
| `GET/POST store-transfers`, `GET store-transfers/{id}` | liste (magasins de l'utilisateur), demande `{from_deposit_id,to_deposit_id,note,lines[{catalog_item_id,quantity}]}` (droit `transfer` sur l'origine) |
| `POST store-transfers/{id}/validate` | droit `validateTransfer` sur l'origine ; pas sa propre demande sauf chef/« tous » ; sortie FEFO lot par lot ; 409 `insufficient_stock` sinon |
| `POST …/reject`, `POST …/cancel` | motif obligatoire ; annuler un transfert en route le remet dans les mêmes lots (valideur seulement) |
| `POST …/receive` | droit `receiveTransfer` sur la destination ; `lines[{catalog_item_id,quantity,reason?}]`, reçu ≤ envoyé, motif obligatoire en cas de manque ; chaque lot entre avec sa péremption et son coût |
| `GET/POST store-inventories`, `GET …/{id}` | ouverture (droit `count`) : photographie des lots, un seul inventaire en cours par magasin |
| `PUT store-inventories/{id}/count` | brouillon `{counts[{line_id,counted,reason}], added[{catalog_item_id,batch_number,expiration_date,counted,reason}]}` |
| `POST …/submit` | tout compté, chaque écart expliqué |
| `POST …/validate` | droit `validateCount` ; pas son propre comptage sauf chef/« tous » ; écart appliqué au stock actuel (manque = sortie du lot, surplus = entrée) ; 409 si un lot ne contient plus assez ; rien n'est appliqué |
| `POST …/cancel` | motif obligatoire, sans toucher au stock |

Écarts avec la démo : un surplus sur un lot existant entre comme **nouveau lot** (même péremption et même coût) ; pas de réglages d'alarme/maximum ; les droits `receive`/`issue` suivent encore le niveau Uzisha (pas de surcharge fine).

## Permissions dédiées (principe : une capacité = une permission du catalogue CORE) — 23/12/2026

Aucun écran ni aucune route ne décide avec un « ou » de plusieurs droits sans rapport. Trois permissions ont été ajoutées au catalogue de CERO HEALTH :

| Permission | Capacité | Où elle est testée |
|---|---|---|
| `health.cash.read` | Voir les encaissements et les totaux de la caisse | API : `GET /billing/payments`, `GET /billing/payments/summary` (`BillingPolicy::viewTakings`) · UI : menu Caisse, bloc « Encaissé aujourd'hui » |
| `health.insurance.finance` | Voir les créances, règlements et relevés des organismes | API : `/insurance/organizations/{id}/dues|settlements|statement` (`InsurancePolicy::viewFinance`) · UI : onglet « Créances et règlements », bloc « Créances assureurs » |
| `health.insurance.register` | Enregistrer la couverture d'un patient au guichet (toujours « en attente ») | API : `POST /patients/{id}/insurance-coverages` (`InsurancePolicy::register`) · UI : bouton « Ajouter une couverture » |

Une page = une permission (ajoutées le 23/12/2026) :

| Permission | Page / capacité | État de l'API |
|---|---|---|
| `health.stores.read` | Menu Magasins (n'est plus déduit de `stock.purchase`, `stock.consume`, `stock.suppliers`, `stock.motifs`) | les routes de stock gardent leurs propres permissions |
| `health.reports.read` | Menu Rapports (n'est plus déduit de `reports.activity` ni de `audit.read`) | chaque rapport garde la permission de sa donnée |
| `health.reports.activity` | Menu Activité des services uniquement | `ActivityPolicy` |
| `health.social-cases.read` / `.request` / `.investigate` / `.decide` | Cas sociaux (voir, signaler, enquêter, décider) | **implémenté** (voir « Cas sociaux » ci-dessous) |

Règles : `permission-map.ts` ne fabrique plus de droit d'écran à partir d'un autre droit pour la caisse ; les rôles types (`core:seed-health-roles`) et `core:add-permission --roles=` fixent seulement le point de départ, l'administrateur coche ensuite ce qu'il veut dans CORE.

## Raccordement démo ↔ API (état au 23/12/2026)

Principe : chaque module garde son service local (démo hors ligne) et reçoit un adaptateur `*-api.ts` de même forme ; un fichier `*-source.ts` choisit l'un ou l'autre (`referenceFromApi()`). Les écrans ne changent pas.

| Module | Adaptateur | État |
|---|---|---|
| Maintenance (lot D) | `maintenance/maintenance-api.ts` | raccordé |
| Magasins : fournisseurs, motifs (lot B) | `stores/stores-api.ts` | raccordé |
| Magasins : achats, consommations internes (lot B) | `stores/stock-ops-api.ts`, `ApiStockPanels.tsx` | raccordé (écrans réduits) |
| Magasins : magasins, transferts, inventaires, droits par magasin (lot E) | `stores/transfers-api.ts`, `inventories-api.ts`, `ApiTransfersPanel.tsx`, `ApiInventoriesPanel.tsx`, `StoreRightsPanel.tsx` | raccordé |
| Approvisionnement (lot A) | `supply/supply-api.ts` | raccordé |
| Activité, résultat, clôtures, modèle (lot C) | `activity/activity-api.ts` | raccordé |
| Classement des dépenses par service | `expenses/expenses-api.ts` → `setCareUnit` | raccordé |
| Droits | `core/auth/permission-map.ts` | correspondances ajoutées (maintenance, approvisionnement, stock, activité) |
| Tableau de bord : factures à encaisser, assureurs redevables, encaissé du jour | `finance/finance-watch-api.ts` | raccordé (routes existantes) |
| Tableau de bord : lots à surveiller | `stores/stores-watch-api.ts` | raccordé (nouvelle route `GET /stock-watch/expiry`, test `StockWatchTest`) |
| Tableau de bord : à faire dans mes magasins | `dashboard/StoresTodo.tsx` | raccordé sur les demandes d'approvisionnement (à vérifier / approuver / réceptionner) |

Écarts connus (côté interface, sans nouvelle route) :
- Maintenance : l'API ne publie pas de liste de départements ; on propose ceux auxquels un service de soins actif est rattaché.
- Approvisionnement : quantités entières seulement ; liste d'articles chargée jusqu'à 1000 ; dépôts proposés non filtrés par appartenance (le serveur refuse).
- Activité : « service » = service de soins (pas d'arbre de structure) ; factures hors consultation/hospitalisation en « non réparti ».
- Tableau de bord, factures à encaisser : le total porte sur les 3000 factures ouvertes les plus récentes au plus (mention « total partiel » au-delà) ; le numéro de facture n'existe pas côté API (affiché `#identifiant`) ; pas de crédit autorisé (ligne masquée).
- Tableau de bord, assureurs redevables : l'API ne distingue pas les rejets « contestés » (mention masquée).
- Tableau de bord, encaissé du jour : pas de remboursements (ligne masquée) ; le « jour » suit l'horloge de l'appareil.
- Tableau de bord, lots à surveiller : quantité sans unité ; au-delà de 2000 lots concernés les compteurs sont tronqués (drapeau `truncated` renvoyé, pas encore affiché).
- Tableau de bord, « à faire dans mes magasins » : en mode API il compte des demandes d'approvisionnement, faute de transferts et d'inventaires.
- Le swahili des nouveaux textes est à faire relire.

## Magasins, import du catalogue et prix fins (IMPLÉMENTÉS et testés) — 26/12/2026

| Route | Rôle |
|---|---|
| `PUT stock-deposits/{id}` | renomme un magasin `{name, description}` (`health.deposits.manage`) |
| `POST stock-deposits/{id}/active` | active / désactive `{active:bool}` ; refus s'il reste un transfert ou un inventaire ouvert |
| `GET stock-deposits/{id}/stock?q=&page=&per_page=` | stock **paginé** (articles à quantité > 0, triés par nom). `per_page` 25 par défaut, 100 maximum ; réponse `data` + `meta{current_page, per_page, total, last_page}`. Chaque ligne : `service_id, name, available` (unité de base), `per_pack, pack_label, base_label` |
| `POST stock-deposits/{id}/entries` | entrée de stock (`health.stock.move` + niveau entry/all/chief). Écrit un mouvement avec `quantity_before`, `quantity`, `quantity_after` |
| `POST catalog-items/import` | import tout-ou-rien, `dry_run` possible. Par ligne : `code, label, price_minor` ou `price_fine`, `unit_label`, `per_pack`, `base_unit_label`, `nature` (`medication|consumable|medical_device|procedure|other`), et stock initial : `quantity` (entier ≥ 1, en unité indiquée), `unit_cost`, `expiration_date`. Au niveau de la requête : `deposit_id`, `reference`. Réponse : `created, updated, unchanged, stock_entries`, et `stock_entry` par ligne. Erreurs : `quantity_required, quantity_invalid, quantity_too_large, quantity_inactive, cost_invalid, expiration_invalid`, code `health.pharmacy.import_deposit_required` (422) si des quantités sont envoyées sans dépôt |

`POST supply-requests` : `department_id` FACULTATIF (27/12/2026) ; absent → `department_id = 0`, `unit_name = ''` ; fourni mais inconnu → 422 `health.supply.unit_invalid`. Provisoire jusqu'à la structure CORE.

Noms d'unités : normalisés côté API par `UnitVocabulary` (ex. « ces », « co », « cp » → Comprimé), identique au front.
Prix fins : `price_fine`, `sale_price_fine`, `unit_price_fine`, `unit_fine` = centièmes d'unité mineure (0,0357 $ = 357) ; seul le total d'une ligne est arrondi, une fois. Colonnes `double`, aucune migration.
Permissions utilisées : `health.catalog.drugs`, `health.catalog.services`, `health.catalog.read`, `health.stock.move`, `health.deposits.read`, `health.deposits.manage`, `health.dashboard.read`, `health.lab.catalog`.

## Liens services de soins → structure CERO ID CORE (IMPLÉMENTÉS et testés) — 28/12/2026

| Route | Droit | Rôle |
|---|---|---|
| `GET /care-unit-links` | `health.care-units.read` (ou lecteurs des services) | `data[]` = `{care_unit_id, org_unit_id}` de l'établissement actif |
| `PUT /care-unit-links` | `health.care-units.manage` | corps `{changes:[{care_unit_id, org_unit_id|null}]}` (500 max) ; `null` retire le lien ; tout ou rien ; 422 si une unité de structure est donnée à deux services ou si le service est inconnu ; réponse = liens à jour + `meta.applied` |

`org_unit_id` est l'identifiant d'unité de CERO ID CORE (autre base : pas de clé étrangère). L'existence et l'état de l'unité sont contrôlés par l'écran avec la structure lue dans CORE.

## Rattachements et recettes par unité de structure (IMPLÉMENTÉS et testés) — 28/12/2026

| Route | Droit | Rôle |
|---|---|---|
| `GET /org-links` | lecture des services (`health.care-units.read`) | `data` = `{links:[{kind,key,org_unit_id}], groups:[{code,name,active,item_keys[]}]}` ; `kind` = family \| group \| item ; `key` = famille, code du groupe ou identifiant de l'article du catalogue |
| `PUT /org-links` | `health.care-units.manage` | corps `{changes:[{kind,key,org_unit_id|null}], groups?:[{code,name,active,item_keys[]}]}` ; tout ou rien ; 422 si noms de groupes actifs en double, prestation dans deux groupes actifs, rattachement à un groupe inconnu/inactif ; réponse = état à jour + `meta.applied` |
| `GET /structure-revenue?from&to` | droit du rapport journalier (`health.billing.read-all` ou `health.treasury.manage`) ; **403 si l'utilisateur est limité à certains services** | `data.currencies[]` = `{currency, own:{<org_unit_id>:{invoiced,collected}}, none, grand, basis:{live,none}}`, par devise, sans conversion ; 93 jours maximum |

Règles : priorité prestation > groupe > famille ; famille déduite de la source de la facture (consultation, examen, dispensation, jours de chambre/part rejetée → hospitalisation) ou de la nature du catalogue (médicament → pharmacy, consommable/dispositif → consumable, sinon procedure) ; facturé = lignes des factures non annulées créées dans la période ; encaissé = paiements + règlements d'organismes de la période, répartis au plus fort reste (somme exacte). Attribution par rattachement ACTUEL (aucun instantané enregistré sur les lignes). Le cumul vers le haut se fait à l'écran avec l'arbre CORE.

## Service demandeur des demandes d'approvisionnement depuis la structure CORE (IMPLÉMENTÉ et testé) — 28/12/2026

`POST /supply-requests` accepte `org_unit_id` (identifiant de l'unité de structure CORE) avec `unit_name` (nom affiché, 150 caractères au plus, obligatoire si `org_unit_id` est envoyé). `org_unit_id` et `department_id` ensemble sont refusés (422 `unit_invalid`). Lecture : `org_unit_id` ajouté à la ressource. À la réception, la dépense créée prend le service de soins lié à l'unité (table `health_care_unit_links`) ; sans lien, aucun service. Le caractère obligatoire est imposé par l'écran (dès que la structure CORE est configurée) ; le serveur refuse seulement les demandes incohérentes. Anciennes demandes : `department_id` conservé.

## Membres des unités de structure (CERO ID CORE) et règle « on demande pour son service » (28/12)

**Dans CORE** (la structure n'est configurée qu'à cet endroit) : table `org_unit_members` (enterprise_id, org_unit_id, user_id ; unicité sur le trio). Un utilisateur peut appartenir à plusieurs unités ; le responsable (`head_user_id`) compte d'office comme membre ; un membre d'une unité agit aussi pour ses sous-unités (descente de l'arbre ; unités actives seulement).

| Route CORE | Droit | Rôle |
|---|---|---|
| `GET /api/v1/enterprises/{id}/structure/my-units` | membre de l'entreprise | unités de l'utilisateur (membre, responsable, descendants) : `[{id, code, name, parent_id, path}]` |
| `GET /api/v1/enterprises/{id}/structure/units/{unit}/members` | `health.structure.read` | `members` (explicites + responsable) et `inherited` (accès hérité des unités parentes) |
| `POST …/units/{unit}/members` | `health.structure.manage` | ajoute un membre (idempotent ; refuse unité inactive ou utilisateur inconnu) |
| `DELETE …/units/{unit}/members/{user}` | `health.structure.manage` | retire un membre (idempotent) |

`POST /api/v1/access/decide` renvoie en plus `org_unit_ids` (liste d'identifiants ; `null` si CORE ne sait pas le dire).

**Dans l'API HEALTH** : `CeroAccessClient` lit `org_unit_ids` (entiers uniquement), `CeroGuard` le place dans `ActingUnits` pour la requête. À la création d'une demande d'approvisionnement avec `org_unit_id` : sans le droit `health.supply.request-all`, l'unité doit figurer dans la liste de l'utilisateur, sinon **403 `health.supply.unit_forbidden`**. Liste absente (`null`) = refus (jamais « autorisé par défaut ») ; liste vide = aucune unité. Le chemin par `department_id` et le droit « demander pour tous » ne sont pas concernés.

**Écran HEALTH** : sans « demander pour tous », « Service demandeur » = `my-units` (aucun droit sur la structure requis) ; avec, la structure complète. Sans aucune unité : message « Vous n'appartenez à aucun service… » et demande bloquée.

## Prix particuliers par categorie, age et periode (IMPLEMENTE et teste) — 31/12/2026 (migration `100100`)
- Regles de prix (`health_price_rules`) rattachees a un examen ou a une prestation par son CODE ; import `POST /price-rules/import` (lignes « Enfant » : categorie patient, age, periode de validite). Cote front, un enfant a moins de 16 ans.
- Resolution a la facturation (`PriceRuleService::resolve`, branchee sur `BillingService::invoiceLines`). Les codes sont retrouves : d'abord les examens de laboratoire, puis les prestations importees (code du catalogue dans l'article UZISHA, `code_manuel`). Tests : `PriceRuleTest` (9).

## Actes et soins prescrits (IMPLEMENTE et teste) — 31/12/2026 (migrations `100200`, `100300`)
- Routes : `GET act-catalog` (prestations actives de nature `procedure`), `GET act-orders`, `POST act-orders` (`health.idempotent`), `POST act-orders/{order}/cancel`, `POST act-orders/{order}/administrations`.
- Permissions : catalogue et liste `health.prescriptions.read` ; creation et annulation `health.prescriptions.write` ; administration `health.triage.record`.
- Regles : la prescription cree sa facture dans la meme transaction (prix selon le patient) ; annulation refusee si un acte est donne (`health.act.already_given`) ou paye ; administration refusee tant que le paiement n'est pas regle (`health.act.payment_required`, etats paid / waived / unpaid / invoiceCancelled) et au-dela de la quantite prescrite (`health.act.exceeds_prescription`).
- « Soins a donner » : les administrations de medicaments et d'actes sont fusionnees, champ `kind` = `rx` | `act`, `order_id`. Tests : `ActOrderTest` (6), `CareAdministrationTest` (4).
- Non couvert : actes en hospitalisation (visites), etat « credit ».

## Fiche technique, examens composes et plages de reference (IMPLEMENTE et teste) — 31/12/2026 (migrations `100400`, `100500`)
**Route unique** : `PUT /lab-tests/{labTest}/spec` (droit `health.lab.catalog`, throttle `clinical_write`). Corps :
`{ unit, low, high, ref_text, components: [ids], ranges?: [ { sex: M|F|null, age_min, age_max, age_unit: days|months|years, context, low, high, ref_text } ] }`.
- `components` est obligatoire (tableau, vide = examen simple). `ranges` absent = plages inchangees ; `[]` = toutes supprimees. Un examen compose n'a ni bornes ni plages propres : ses parametres portent les leurs.
- `GET /lab-tests` renvoie par examen : `unit`, `ref_low`, `ref_high`, `ref_text`, `components` (ids), `ranges` (`id`, `sex`, `age_min`, `age_max`, `age_unit`, `context`, `low`, `high`, `ref_text`, `label`).
- Codes d'erreur (422) : `health.lab.spec_bounds_order`, `spec_composite_has_range`, `spec_duplicate_component`, `spec_self_component`, `spec_is_component_of_other`, `spec_component_not_lab`, `spec_component_is_composite` ; plages : `range_too_many` (20), `range_no_condition`, `range_empty`, `range_bounds_order`, `range_age_unit`, `range_age_order`, `range_duplicate`.
- Demande d'examens (`POST /lab-orders`) : un examen compose donne UNE ligne groupe (`is_group: true`, facturee une seule fois, sans valeur) puis une ligne par parametre (`parent_code`). Les lignes de demande portent : `unit`, `reference_range` (texte), `ref_low`, `ref_high`, `ref_label` (conditions de la plage appliquee, ex. « Femme »), `alternatives` (situations proposees : `context`, `label`, `low`, `high`, `ref_text`, `reference_range`). Tout est FIGE a la creation de la demande.
- Choix de la plage pour un parametre (`LabRangeService`) : parmi les plages dont le sexe et l'age (calcule a la date de la demande) correspondent au patient, la plus precise l'emporte : sexe + age > age seul > sexe seul > plage de la fiche. Une plage avec `context` n'est jamais appliquee seule : elle est proposee dans `alternatives` si son sexe et son age correspondent.
- Erreurs a la demande : `health.lab.component_duplicate` (examen demande seul et dans un compose), `health.lab.test_inactive`, `health.lab.group_has_no_value` (valeur saisie sur une ligne groupe).
- Saisie (`PUT /lab-orders/{id}/results`) : valeurs sur les parametres seulement ; la demande passe a « saisi » quand tous les parametres ont une valeur ; le `flag` (normal / abnormal) est enregistre tel qu'envoye.
- Facturation : seule la ligne groupe (ou l'examen simple) est facturee ; les parametres (`parent_line_id`) ne le sont pas.
- Tests : `LabSpecTest` (7), `LabRangeTest` (7), `LaboratoryTest` (12), `BillingTest`. Routes : 313.

## Cas sociaux (IMPLEMENTE et teste) — 01/01/2027 (migration `2027_01_01_100000`), temps reel 02/01/2027
Tables `health_social_cases`, `health_social_case_events`. Statuts : requested → investigating → approved | rejected → closed.
Routes (9, toutes sous le contexte entreprise `X-Enterprise-Id`) :
- `GET social-cases` (liste), `GET social-cases/report` (suivi par periode + montants pris en charge par devise), `GET social-cases/patients`, `GET social-cases/options` (organismes ACTIFS avec contrat ACTIF pour la decision).
- `POST social-cases` (demande, idempotente), `POST social-cases/{case}/start` (debut d'enquete), `PUT social-cases/{case}/investigation` (enquete et recommandation), `POST social-cases/{case}/decision` (accord ou refus), `POST social-cases/{case}/close` (cloture).
- Permissions : lecture `health.social-cases.read` ; demande `.request` ; enquete `.investigate` ; decision et cloture `.decide`.
- Un accord cree une couverture (`insurance`, type `social`, numero de police = numero du cas) sur l'organisme choisi et fixe la categorie du patient ; les actes suivants sont alors factures au fonds social (facture a 0 cote patient).
- Temps reel : `ChangeFeed` emet des signaux pour `SocialCase` et `SocialCaseEvent` (lecture `health.social-cases.read`) ; le front invalide les requetes `social-cases` (`live-sync.ts`).
- Tests : `SocialCaseTest`, `SocialCaseLiveTest`, `SecurityMatrixTest` (ROUTE_COUNT 322).

## Facturation : nom de l'acte et etat « pris en charge » — 02/01/2027
- `GET` des liens de facturation : champ `detail` = libelle du premier acte prescrit, suivi de « (+N) » s'il y en a d'autres (aucune migration).
- Front : une facture dont le total est 0 s'affiche « Pris en charge » (etat `covered`), sauf si elle est annulee.

## Ce qui manque encore côté API (nouveaux lots à décider)

| Zone (démo) | Manque |
|---|---|
| Magasins : fiches d'article, mouvements, réglages d'alarme et de maximum | aucune route (transferts, inventaires et droits par magasin : voir « Lot E » ci-dessus) |
| Actes et soins infirmiers (`nursing`) | aucune route : ordres d'actes, paiement, administration de soins |
| Recettes par unité de structure (lot 4) | pas de route ; les liens services → unités existent (`care-unit-links`) |
| Liste des départements Uzisha | aucune route de lecture (existence seulement) |
| Contrôle de solde à l'entrée | aucun équivalent |
| Tableau de bord : remboursements du jour, crédits autorisés, rejets contestés des assureurs | aucun équivalent (lignes masquées en mode API) |

