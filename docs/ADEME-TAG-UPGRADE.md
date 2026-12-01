# Montée de version du référentiel ADEME (observatoire DPE)

|                                                | Ancien tag                                  | Nouveau tag                                             |
| ---------------------------------------------- | ------------------------------------------- | ------------------------------------------------------- |
| Tag GitLab `observatoire-dpe/observatoire-dpe` | `fix-pont-thermique-et-warning-audit-copro` | `fix-prod_enr_thermodynamique_ecs-et-basse_temperature` |
| Modèle DPE                                     | 9.1.1 (DPE 2.5)                             | 10.1.0 (DPE 2.7)                                        |
| Modèle Audit                                   | 5.2.2 (Audit 2.4)                           | 6.1.0 (Audit 2.6)                                       |
| Date                                           | 2025-06                                     | 2026-11-06                                              |

Le tag est défini dans `src/core/conf/infrastructure/application.config.js` (`ademeRepositoryVersion`).
Les fichiers consommés par Open3CL sont `modele_donnee/enum_tables.xlsx` et `modele_donnee/valeur_tables.xlsx`,
transformés en `src/enums.js` et `src/tv.js` par `npm run assets:sync`.

Ce document récapitule ce qui change entre les deux tags. **Il ne traite pas** des contrôles de cohérence
(`svc_controle_coherence`) ni de l'Audit : il se concentre sur le modèle de données DPE, les énumérations et
les tables de valeurs.

Sources : `modele_donnee/CHANGELOG.md` et `versions.yml` du dépôt ADEME, et diff réel de `src/enums.js` / `src/tv.js`
généré sur les deux tags.

---

## 1. Vue d'ensemble

Entre les deux tags, l'ADEME a publié quatre étapes successives :

1. **DPE 2.6** (oct. 2025) : nouvelle version déclarable et balise d'horodatage.
2. **Corrections 2026** : `conso_fr_depensier`, `besoin_fr` et `conso_fr` peuvent valoir 0 ; nouvel arrêté réseaux de chaleur (`reseau_chaleur_2025`) ; deux tables de documentation.
3. **DPE 2.7** (oct. 2026) : la grosse évolution. Nouvelles données EPBD, nouvelles technologies (commande intelligente des ballons, RCEG, PAC hybride justifiée, régulation prédictive, MTA…), nouvelles catégories d'équipements « à partir de 2027 » et nouvelles valeurs de SCOP/COP.
4. **Correctif 10.1.0** (nov. 2026) : renommage d'une balise de sortie et corrections de correspondances.

D'après le changelog ADEME, **le DPE 2.7 entre en vigueur le 1er janvier 2027**. Le DPE 2.6 reste valide jusqu'au 31 décembre 2026.
Le changelog indique aussi qu'à cette date le facteur d'énergie primaire de l'électricité passe de 1,9 à 1,7. Ce changement
n'apparaît pas dans les tables : il relève du code du moteur.

---

## 2. Versions de DPE (`enum_version_id`)

| Id    | Libellé                                                                                 |
| ----- | --------------------------------------------------------------------------------------- |
| `2.6` | version correspondant au changement du facteur de conversion en EP de l'électricité     |
| `2.7` | version correspondant au changement de PEF élec, à l'EPBD et aux nouvelles technologies |

Plusieurs règles de calcul dépendent désormais de la version du DPE (voir § 5.1, table `scop`).

---

## 3. Modèle de données (XSD)

Les XSD ne sont pas lus par Open3CL, mais ils déterminent les données présentes dans les DPE à calculer.

### 3.1 Nouvelles données EPBD (DPE 2.7)

| Balise                         | Emplacement                          | Statut DPE logement               |
| ------------------------------ | ------------------------------------ | --------------------------------- |
| `basse_temperature`            | `emetteur_chauffage/donnee_entree`   | obligatoire (facultative en neuf) |
| `flexibilite_reseau`           | `caracteristique_generale`           | obligatoire (logement et neuf)    |
| `chauffage_duree_vie_restante` | `generateur_chauffage/donnee_entree` | optionnelle depuis 10.1.0         |
| `clim_duree_vie_restante`      | `climatisation/donnee_entree`        | optionnelle depuis 10.1.0         |
| `production_enr` (bloc)        | `sortie`                             | obligatoire                       |
| `mention_a0`                   | `sortie`                             | obligatoire                       |

Le bloc `production_enr` contient `prod_enr_pv`, `prod_enr_solaire_thermique`, `prod_enr_chaleur_ambiante_pac`,
`prod_enr_geothermie_pac`, `prod_enr_thermodynamique_ecs`, `prod_enr_rcfu`, `prod_enr_bois`, `prod_enr_totale`
et `prod_enr_pourcentage`.

Correctif 10.1.0 :

- la balise `prod_enr_chaleur_ambiante_cet` est **renommée** `prod_enr_thermodynamique_ecs` (modification bloquante) ;
- en DPE neuf, `basse_temperature` est **déplacée** du niveau installation au niveau émetteur, comme pour le DPE existant.

### 3.2 Nouvelles technologies (DPE 2.7, saisie optionnelle)

| Technologie                                             | Nouvelles balises                                                                                                                     | Où                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Commande intelligente des ballons électriques (SCF)** | `enum_methode_saisie_scf_id`, `scf_saisi` (entrée), `scf` (intermédiaire)                                                             | `generateur_ecs`         |
| **RCEG** (récupération de chaleur sur eaux grises)      | `presence_rceg`, `enum_methode_saisie_rceg_id`, `fech_saisi`, `ftrans_saisi` (entrée), `fecs_rceg`, `besoin_ecs_rceg` (intermédiaire) | `installation_ecs`       |
| **PAC hybride : couverture justifiée**                  | `enum_methode_saisie_couv_pac_hyb_id`, `couverture_pac_hybride_saisi`                                                                 | `installation_chauffage` |
| **Puissance moyenne de ventilation justifiée**          | `enum_methode_saisie_pvent_moy_id`                                                                                                    | `ventilation`            |
| **Réseau de froid urbain**                              | `identifiant_reseau_chaleur`, `date_arrete_reseau_chaleur`                                                                            | `climatisation`          |

Bornes fixées par le correctif 10.1.0 :

- `scf_saisi` et `scf` : 0,35 au maximum (la commande intelligente réduit le besoin d'ECS de 35 % au plus) ;
- `fech_saisi` : 0,7 au maximum (efficacité de l'échangeur RCEG).

### 3.3 Autres restrictions

- `identifiant_reseau_chaleur` doit respecter le format `[0-9]{4}C` pour un réseau de chaleur (chauffage, ECS) et `[0-9]{4}F` pour un réseau de froid.
- `nombre_niveau_logement` est limité à 9.
- `conso_fr_depensier`, `besoin_fr` et `conso_fr` peuvent valoir 0 (configurations avec très peu d'apports solaires).
- Ajout de la balise optionnelle `horodatage_historisation` dans `administratif` (DPE 2.6).

### 3.4 Valeurs qui ne sont plus acceptées pour un nouveau DPE

Ces valeurs restent dans les tables pour pouvoir recalculer les anciens DPE, mais le XSD les refuse désormais :

| Donnée                              | Valeurs interdites                     | Remplacées par        |
| ----------------------------------- | -------------------------------------- | --------------------- |
| `enum_type_installation_solaire_id` | 2 et 3 (ECS solaire seule < / > 5 ans) | 5 (ECS solaire seule) |
| `tv_facteur_couverture_solaire_id`  | 9 à 24, 33 à 48                        | 49 à 72               |
| `tv_seer_id`                        | 3 et 6 (« à partir de 2015 »)          | 7 et 8                |

---

## 4. Énumérations (`enum_tables.xlsx` → `src/enums.js`)

### 4.1 Nouvelles énumérations

| Énumération                   | Valeurs                                                                    |
| ----------------------------- | -------------------------------------------------------------------------- |
| `methode_saisie_scf`          | 1 valeur forfaitaire ; 2 document justificatif                             |
| `methode_saisie_rceg`         | 1 valeur forfaitaire ; 2 document justificatif                             |
| `methode_saisie_couv_pac_hyb` | 1 valeur forfaitaire ; 2 document justificatif                             |
| `methode_saisie_pvent_moy`    | 1 valeur forfaitaire ; 2 plaque signalétique / doc technique ; 3 RSET/RSEE |

### 4.2 Nouvelles valeurs dans les énumérations existantes

| Énumération                       | Nouveaux ids | Signification                                                                                         |
| --------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| `type_generateur_ch`              | 172 à 176    | PAC air/air, air/eau, eau/eau, eau glycolée/eau, géothermique **installées à partir de 2027**         |
|                                   | 178 à 181    | les mêmes, en partie PAC d'une PAC hybride                                                            |
|                                   | 177, 182     | chaudière bois granulés **à condensation après 2024** (seule / partie chaudière d'une PAC hybride)    |
|                                   | 183, 184     | chaudière bois granulés **sans condensation après 2024** (seule / partie chaudière d'une PAC hybride) |
| `type_generateur_ecs`             | 135 à 138    | CET air ambiant, air extérieur, air extrait et PAC double service **à partir de 2027**                |
|                                   | 139, 144     | chaudière bois granulés à condensation après 2024 (seule / partie chaudière PAC hybride)              |
|                                   | 145, 146     | chaudière bois granulés sans condensation après 2024                                                  |
|                                   | 140 à 143    | ballons électriques à accumulation **avec commande intelligente** (pendants de 68 à 71)               |
| `equipement_intermittence`        | 8            | algorithme de régulation prédictif du chauffage                                                       |
| `bouclage_reseau_ecs`             | 4            | réseau d'ECS avec module thermique d'appartement (MTA)                                                |
| `periode_installation_ecs_thermo` | 4            | à partir de 2027                                                                                      |
| `type_installation_solaire`       | 5            | ECS solaire seule (remplace 2 et 3, voir § 3.4)                                                       |

Règles associées dans `type_generateur_ecs` :

- ids 68 à 71 (sans commande intelligente) : `enum_methode_saisie_scf_id`, `scf_saisi` et `scf` interdits ;
- ids 140 à 143 (avec commande intelligente) : `enum_methode_saisie_scf_id` et `scf` obligatoires.

### 4.3 Libellés modifiés (ids inchangés)

⚠️ Tout code qui teste un **libellé** au lieu d'un **id** casse avec ces changements.

**Fermeture des périodes ouvertes** : ce qui était « après 2017 » ou « à partir de 2015 » devient « … et 2026 »,
puisque de nouvelles catégories 2027 existent.

| Énumération                       | Id                 | Avant                                                                     | Après                                    |
| --------------------------------- | ------------------ | ------------------------------------------------------------------------- | ---------------------------------------- |
| `type_generateur_ch`              | 3                  | pac air/air installée à partir de 2015                                    | pac air/air installée entre 2015 et 2026 |
|                                   | 7, 11, 15, 19      | pac air/eau, eau/eau, eau glycolée/eau, géothermique installée après 2017 | … installée entre 2017 et 2026           |
|                                   | 147, 164, 167, 170 | PAC hybride, partie PAC … après 2017                                      | … entre 2017 et 2026                     |
|                                   | 74, 153            | chaudière bois granulés après 2019                                        | chaudière bois granulés 2020-2024        |
| `type_generateur_ecs`             | 3, 6, 9, 12        | CET / PAC double service après 2014                                       | … 2015-2026                              |
|                                   | 34, 125            | chaudière bois granulés après 2019                                        | chaudière bois granulés 2020-2024        |
|                                   | 68 à 71            | ballon électrique à accumulation …                                        | … **sans commande intelligente**         |
| `periode_installation_ecs_thermo` | 3                  | a partir de 2015                                                          | 2015-2026                                |
| `type_ventilation`                | 1                  | ventilation par ouverture des fenêtres                                    | **aération** par ouverture des fenêtres  |

**Nettoyage typographique** (doubles espaces supprimés) :

- `type_ventilation` 10, 13, 26, 29 (« avant 2001 » → « avant 2001 ») ;
- `methode_saisie_u` 2, 6, 9 ;
- `inclinaison_pv` 2, 3.

---

## 5. Tables de valeurs (`valeur_tables.xlsx` → `src/tv.js`)

| Table                               | Lignes avant → après | Nature du changement                                                   |
| ----------------------------------- | -------------------- | ---------------------------------------------------------------------- |
| `scop`                              | 88 → 112             | 24 nouvelles lignes 2027 ; **émetteurs reclassés** ; libellés          |
| `debits_ventilation`                | 38 → 38              | **nouvelle colonne `qvaerat_conv`** ; ligne 1 modifiée                 |
| `seer`                              | 6 → 8                | 2 nouvelles valeurs « à partir de 2015 »                               |
| `facteur_couverture_solaire`        | 48 → 72              | 24 nouvelles lignes (ECS solaire seule, chauffage solaire en immeuble) |
| `intermittence`                     | 188 → 228            | 40 coefficients I0 pour la régulation prédictive                       |
| `rendement_distribution_ecs`        | 8 → 9                | ligne MTA (`rd = 0,74`)                                                |
| `generateur_combustion`             | 93 → 97              | 4 lignes bois granulés à condensation ; lignes 65 à 68 étendues        |
| `pertes_stockage`                   | 16 → 16              | ids ballons 140 à 143 ajoutés                                          |
| `rendement_emission`                | 7 → 7                | ids générateurs 172 à 184 ajoutés                                      |
| `rendement_regulation`              | 15 → 15              | ids générateurs 172 à 184 ajoutés                                      |
| `coef_masque_lointain_non_homogene` | 20 → 20              | nouvelle colonne descriptive `hauteur_alpha`                           |
| `reseau_chaleur_2025`               | 1086 → 1086          | `taux_enr` passe en fraction ; colonnes retirées                       |
| `reseau_chaleur_2024`               | 1032 → 1032          | colonne `titre_v` retirée                                              |
| `pecs_combustion`                   | nouvelle (4)         | documentation de la méthode                                            |
| `pn_generateur_combustion`          | nouvelle (18)        | documentation de la méthode                                            |

### 5.1 `scop` : le changement qui a le plus d'impact

**a) Reclassement des émetteurs (lignes existantes).** Sur 32 lignes « Planchers / Plafonds » des PAC à eau,
la liste des émetteurs passe de `11 à 18` à `11 à 18 | 41 | 46 | 47 | 48 | 49`. Concrètement, les **ventilo-convecteurs
à eau** (46 à 49) et les **murs chauffants** (41) prennent désormais le SCOP des planchers chauffants, plus favorable,
au lieu de la ligne « autre ».

Exemple : une PAC air/eau 2017-2026 en zone H1/H2 avec ventilo-convecteurs passe d'un SCOP de 2,8 à 3,2,
soit une consommation de chauffage environ 12,5 % plus basse.

L'ADEME rattache ce changement au DPE 2.7. Il **n'est pas rétroactif** : pour un DPE de version antérieure à 2.7
(ou, faute de version, établi avant le 01/01/2027), il faut garder l'ancienne affectation, sinon les DPE existants
avec ventilo-convecteurs ressortent faux. C'est l'avis d'Olivier, et c'est ce que fait la PR #352.

**b) Nouvelles lignes 2027 (ids 89 à 112).**

| Générateur (à partir de 2027)   | H1/H2 « autre » | H1/H2 planchers… | H3 « autre » | H3 planchers… |
| ------------------------------- | --------------- | ---------------- | ------------ | ------------- |
| PAC air/air (172)               | 3,2             | –                | 3,4          | –             |
| PAC air/eau (173, 178)          | 2,9             | 3,4              | 3,4          | 4,2           |
| PAC eau/eau (174, 179)          | 3,1             | 3,5              | 3,7          | 4,4           |
| PAC eau glycolée/eau (175, 180) | 3,1             | 3,5              | 3,7          | 4,4           |
| PAC géothermique (176, 181)     | 3,1             | 3,5              | 3,7          | 4,4           |

« Planchers… » = planchers / plafonds chauffants (11 à 18), ventilo-convecteurs à eau (46 à 49) et murs chauffants (41).

| Générateur ECS (à partir de 2027)      | COP H1/H2 | COP H3 |
| -------------------------------------- | --------- | ------ |
| CET air extérieur / ambiant (135, 136) | 2,7       | 3,0    |
| CET air extrait (137)                  | 3,0       | 3,1    |
| PAC double service (138)               | 2,8       | 3,1    |

**c) Libellés** : « à partir de 2015 / après 2017 » devient « entre 2015 / 2017 et 2026 » sur 24 lignes.
La colonne `enum_type_emission_ditribution_id` est corrigée en `enum_type_emission_distribution_id`.

### 5.2 `debits_ventilation` : nouvelle colonne `qvaerat_conv`

L'ADEME distingue désormais le débit d'**aération** (ouverture des fenêtres) du débit de **renouvellement d'air** :

| Ligne                                     | Avant               | Après                                   |
| ----------------------------------------- | ------------------- | --------------------------------------- |
| 1 « Aération par ouverture des fenêtres » | `qvarep_conv = 1,2` | `qvarep_conv = 0`, `qvaerat_conv = 1,2` |
| 2 à 38                                    | –                   | `qvaerat_conv = 0`                      |

Si on lit seulement `qvarep_conv`, les logements sans ventilation mécanique ont soudain un débit nul, donc
des déperditions par renouvellement d'air nulles. Le débit total à retenir est `qvarep_conv + qvaerat_conv`,
qui reste égal à 1,2 pour la ligne 1.

### 5.3 `seer` : valeurs « à partir de 2015 » mises à jour

| Zone  | Ancienne ligne (interdite)  | Nouvelle ligne              |
| ----- | --------------------------- | --------------------------- |
| H1/H2 | id 3 : SEER 6,7 / EER 6,365 | id 7 : SEER 7,5 / EER 7,125 |
| H3    | id 6 : SEER 7,5 / EER 7,125 | id 8 : SEER 6,7 / EER 6,365 |

Les valeurs H1/H2 et H3 sont en fait **inversées** par rapport à l'ancienne table. Les anciennes lignes restent
présentes pour recalculer les DPE déjà établis.

### 5.4 `facteur_couverture_solaire`

24 nouvelles lignes (ids 49 à 72) :

- **ECS solaire seule** (`enum_type_installation_solaire_id = 5`), en maison et en immeuble, par zone climatique. Elle remplace les catégories « sup 5 ans » et « inf 5 ans » ;
- **chauffage solaire (seul ou combiné) en immeuble**, qui n'existait jusqu'ici que pour la maison.

### 5.5 Autres tables de calcul

- **`intermittence`** : 40 nouveaux coefficients I0 (ids 189 à 228) pour `enum_equipement_intermittence_id = 8` (régulation prédictive), déclinés par configuration.
- **`rendement_distribution_ecs`** : id 9, installation collective, réseau isolé sans bouclage avec MTA, `rd = 0,74`.
- **`generateur_combustion`** :
  - lignes 65 à 68, rebaptisées « Chaudière bois granulés 2020-2024 et sans condensation après 2024 » : elles couvrent aussi les nouveaux ids ch 183 et 184, et ECS 145 et 146 ;
  - nouvelles lignes 94 à 97, « Chaudière bois granulés à condensation après 2024 » (ch 177 et 182, ECS 139 et 144) : `rpn = 91 + 2·log10(Pn)`, `rpint = 100` ou `101 + 2·log10(Pn)` selon la puissance, et 96 / 104 au-delà de 70 kW.
- **`pertes_stockage`** : les ballons avec commande intelligente (140 à 143) reprennent les pertes de leurs équivalents sans commande (68 à 71).
- **`rendement_emission`** et **`rendement_regulation`** : les nouveaux générateurs (172 à 184) sont ajoutés aux lignes existantes. Les coefficients ne changent pas.

### 5.6 Réseaux de chaleur

- `arrete_reseau_chaleur.json` : l'arrêté de 2025 (table `reseau_chaleur_2024`) prend fin le 01/09/2026. Il est remplacé par l'**arrêté du 25 avril 2026** (table `reseau_chaleur_2025`, application au 25/05/2026, [JORFTEXT000053957370](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053957370)).
- `reseau_chaleur_2025` : mêmes 1086 réseaux, mais avec des changements de format :
  - `taux_enr` passe d'un **pourcentage à une fraction** (`23.3` → `0.233`), et les valeurs vides deviennent `ND` ;
  - colonnes `departement` et `titre_v` supprimées ;
  - 66 réseaux changent de statut `nouveau_reseau_2024_2025` ;
  - `contenu_co2` : 196 valeurs passent de `0.0` à `0`, sans changement de valeur ;
  - une correction de nom (« MONTREUI » → « MONTREUIL »).
- `reseau_chaleur_2024` : seule la colonne `titre_v` est supprimée.

### 5.7 Tables documentaires (non utilisées en calcul)

- `pecs_combustion` : expressions des pertes de stockage selon le volume (4 lignes).
- `pn_generateur_combustion` : puissance nominale selon la puissance de dimensionnement et le type de chaudière (18 lignes).

---

## 6. Ce que cela implique pour Open3CL

| Changement ADEME                                                            | Risque si rien n'est fait                                                        | Adaptation                                                                  |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Libellés d'énumérations modifiés                                            | Branches de code non atteintes quand on teste un libellé (ventilation, ballons…) | Router sur les `enum_*_id` au lieu des libellés                             |
| `debits_ventilation.qvaerat_conv`                                           | Déperditions par renouvellement d'air nulles pour l'aération par fenêtres        | Sommer `qvarep_conv + qvaerat_conv`                                         |
| Ballons 140 à 143                                                           | Catégorie C avec commande intelligente non reconnue                              | Traiter 71 et 143 ensemble                                                  |
| `scop` : émetteurs 41 et 46 à 49 reclassés                                  | SCOP trop favorable sur les DPE antérieurs à 2.7                                 | Ancienne affectation si version < 2.7                                       |
| Nouveaux ids 2027 (PAC, CET, bois)                                          | Aucun sur les DPE existants                                                      | Pris en charge par les tables                                               |
| `reseau_chaleur_2025.taux_enr` en fraction                                  | Facteur 100 si le taux est lu                                                    | À vérifier si le moteur l'utilise un jour (ce n'est pas le cas aujourd'hui) |
| PEF électricité 1,9 → 1,7 (DPE 2.7)                                         | Étiquettes fausses pour les DPE 2.7                                              | Hors tables : à traiter dans le moteur, ticket dédié                        |
| Nouvelles technologies (SCF, RCEG, PAC hybride, régulation prédictive, MTA) | Données ignorées dans les DPE 2.7                                                | Fonctionnalités à implémenter, ticket dédié                                 |

Validation corpus de la PR #352 (≈ 89 000 DPE) : les 9 corpus donnent exactement les mêmes taux de réussite que `main`,
sans nouveau DPE en échec.
