# CERO HEALTH — points à reprendre après les tests (créé le 31/12/2026)

Liste tenue pendant les tests du parcours patient (accueil, triage, médecin, caisse). Chaque point dit où en est le sujet.

## 1. Grille de prix par catégorie de patient (privé, abonné, âge, période) — À CONSTRUIRE sur le serveur
- La démo (mode local) sait gérer des règles de prix par catégorie de patient, tranche d'âge (enfant < 16 ans) et période, avec un prix de référence en repli. Code : `modules/tariffs/price-grid.ts`, `tariff-sheet.ts`, `TariffImportDialog.tsx`, onglet Catalogue de l'assurance.
- Le serveur réel n'a qu'UN prix par prestation (`catalog-items`). L'import des examens du laboratoire refuse donc un fichier où une prestation apparaît avec deux prix.
- Fichier réel concerné : `CHP_laboratoire.xlsx` (44 lignes ; Cholestérol HDL, LDL et Total ont une 2e ligne « Abonné » à 15 contre 13,5 en référence — à vérifier : le prix abonné est plus ÉLEVÉ que le prix normal).
- Travail : table des règles de prix côté API, lecture/import, calcul serveur à la création de la facture (finance = critique, tests, migration avec sauvegarde), puis branchement de l'écran.
- En attendant : importer les 41 examens au prix de référence ; garder l'original avec les lignes « Abonné ».

## 2. Onglet « Soins à donner » de la fiche patient — SANS ROUTES côté API
- Message affiché : « Le suivi des soins sera disponible prochainement. »
- Zone « Actes et soins infirmiers (nursing) » : aucune route (ordres d'actes, paiement, administration de soins). Voir `API_CONTRACTS_NEEDED.md`.
- Autres zones sans route : dossiers sociaux, magasins (fiches d'article, mouvements, alarmes).

## 3. Droits à attribuer aux rôles des entreprises réelles (CERO ID CORE)
- `health.staff.read` (« Voir le personnel ») : accueil, infirmier, médecin — sans lui la liste des médecins est vide (403 sur `staff-profiles`).
- Médecin : consultations (voir, rédiger, signer, clôturer) + rendez-vous (voir) ; sans « rédiger » la carte « Ma file d'attente » n'apparaît pas.
- Déjà notés : comptable (valider), caissier (décaisser `health.expenses.disburse`), chefs de service (`health.supply.validate-unit`), `health.deposits.read` / `health.stores.read`.

## 4. Messages du serveur en anglais
- Exemple vu : « The systolic mmhg must be between 40 and 300. » (validation automatique). À traduire côté API HEALTH (libellés de champs en français).

## 5. Prescription : unité de mesure
- L'unité est enregistrée dans la ligne de prescription et imprimée. Elle est reprise de la forme du produit du catalogue quand elle existe.
- À décider : la rendre OBLIGATOIRE quand le produit du catalogue a une forme connue ; vérifier que les produits ont leur forme renseignée.

## 6. Textes techniques visibles par les utilisateurs
- Mentions d'« API », « serveur réel », « démonstration » retirées de 11 textes (fr/en/sw). Rester attentif pendant les tests ; corriger chaque nouvelle phrase technique signalée.

## 7. Corrections d'écran faites pendant ces tests (déjà dans le code)
- Message précis du serveur affiché dans le toast ET en bandeau dans les fenêtres de saisie.
- Constantes du triage reprises dans une fenêtre de 12 h (garde de nuit, passage de minuit).
- Libellé « Description des symptômes » (doublon avec le titre).
- Remplacement de l'unité de prescription au changement de produit.
