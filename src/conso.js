/** @import { GenerateurChauffage, GenerateurChauffageDE, GenerateurChauffageDU } from './features/dpe/domain/models/installation-chauffage.model.js' */
/** @import { GenerateurEcs, GenerateurEcsDE, GenerateurEcsDU, InstallationEcs } from './features/dpe/domain/models/installation-ecs.model.js' */
import enums from './enums.js';
import calc_conso_eclairage from './16_conso_eclairage.js';
import tvs from './tv.js';
import { bug_for_bug_compat, tv } from './utils.js';

export const COEFF_EP_2_3 = 2.3;
export const COEFF_EP_1_9 = 1.9;
export const COEFF_EP_1_7 = 1.7;
/**
 * Coefficient de conversion en énergie primaire de l'électricité en vigueur : 1,7 depuis le
 * 01/01/2027 (DPE 2.7).
 * @link {https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054747079}
 */
export const DEFAULT_COEFF_EP = COEFF_EP_1_7;

/**
 * Coeff de chauffage 1.7 au 01/01/2027 (coefficient par défaut)
 * @link {https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054747079}
 */
export const coef_ep = {
  'électricité ch': COEFF_EP_1_7,
  'électricité ecs': COEFF_EP_1_7,
  'électricité fr': COEFF_EP_1_7,
  'électricité éclairage': COEFF_EP_1_7,
  'électricité auxiliaire': COEFF_EP_1_7
};

/**
 * Coeff de chauffage 1.9 du 01/01/2026 au 31/12/2026
 * @link {https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000052134589}
 */
export const coef_ep_1_9 = {
  'électricité ch': COEFF_EP_1_9,
  'électricité ecs': COEFF_EP_1_9,
  'électricité fr': COEFF_EP_1_9,
  'électricité éclairage': COEFF_EP_1_9,
  'électricité auxiliaire': COEFF_EP_1_9
};

/**
 * Coeff de chauffage 2.3 avant le 01/01/2026
 */
export const coef_ep_2_3 = {
  'électricité ch': COEFF_EP_2_3,
  'électricité ecs': COEFF_EP_2_3,
  'électricité fr': COEFF_EP_2_3,
  'électricité éclairage': COEFF_EP_2_3,
  'électricité auxiliaire': COEFF_EP_2_3
};

/**
 * Au 31 mars 2021
 * @link {https://www.legifrance.gouv.fr/download/pdf?id=doxMrRr0wbfJVvtWjfDP4gHzzERt1iX0PtobthCE6A0=}
 */
const coef_ges = {
  'bois – bûches': 0.03,
  'bois – granulés (pellets) ou briquettes': 0.03,
  'bois – plaquettes forestières': 0.024,
  'bois – plaquettes d’industrie': 0.024,
  'gaz naturel': 0.227,
  'fioul domestique': 0.324,
  charbon: 0.385,
  propane: 0.272,
  butane: 0.272,
  gpl: 0.272,
  "électricité d'origine renouvelable utilisée dans le bâtiment": 0,
  'électricité ch': 0.079,
  'électricité ecs': 0.065,
  'électricité fr': 0.064,
  'électricité éclairage': 0.069,
  'électricité auxiliaire': 0.064
};

/**
 * Annexe 7
 * @link {https://www.legifrance.gouv.fr/download/file/doxMrRr0wbfJVvtWjfDP4qE7zNsiFZL-4wqNyqoY-CA=/JOE_TEXTE}
 * @link {https://www.legifrance.gouv.fr/download/pdf?id=7hpbVyq228foxHzNM7WleDImAyXlPNb9zULelSY01V8=}
 */
const coef_cout = {
  'fioul domestique': 0.09142,
  'réseau de chauffage urbain': 0.0787,
  propane: 0.14305,
  butane: 0.20027,
  charbon: 0.02372,
  'bois – granulés (pellets) ou briquettes': 0.05991,
  'bois – bûches': 0.03201,
  'bois – plaquettes forestières': 0.03201,
  'bois – plaquettes d’industrie': 0.03201,
  'gaz naturel': cout_gaz_naturel,
  "électricité d'origine renouvelable utilisée dans le bâtiment": cout_electricite,
  'électricité ch': cout_electricite,
  'électricité ecs': cout_electricite,
  'électricité fr': cout_electricite,
  'électricité éclairage': cout_electricite,
  'électricité auxiliaire': cout_electricite
};

/**
 * Fonction utilitaire pour générer la clef à utiliser pour la table `coef_ges`.
 * Le type_energie 'électricté' nécessite un suffixe : en fonction la destination d'usage,
 * le coefficient est différent.
 *
 * @param type_energie {string} label de l'enum type_energie
 * @param destination {'ch' | 'ecs' | 'éclairage'}
 * @return {string} la clef à utiliser pour récupérer le coefficient depuis la table `coef_ges`
 */
export function getCoefKey(type_energie, destination) {
  if (type_energie === 'électricité') {
    if (!['ch', 'ecs', 'éclairage'].includes(destination)) {
      console.error(`Type d'électricité inconnu: ${destination}`);
    }
    return `électricité ${destination}`;
  }
  return type_energie;
}

function cout_gaz_naturel(cef) {
  if (cef < 5009) return 0.11121 * cef;
  else if (cef < 50055) return 230 + 0.06533 * cef;
  else return 415 + 0.06164 * cef;
}

function cout_electricite(cef) {
  if (cef < 1000) return 0.29007 * cef;
  else if (cef < 2500) return 149 + 0.14066 * cef;
  else if (cef < 5000) return 122 + 0.15176 * cef;
  else if (cef < 15000) return 94 + 0.15735 * cef;
  else return 56 + 0.15989 * cef;
}

/**
 * Date d'entrée en vigueur du barème des prix des énergies mis à jour.
 * Constatée sur les DPE publiés par l'ADEME (dataset dpe03existant) : barème 2021 jusqu'au
 * 30/06/2024, barème mis à jour pour les DPE établis à partir du 01/07/2024 (et toujours en 2026).
 */
export const DATE_BAREME_COUT_2024 = '2024-07-01';

function cout_gaz_naturel_2024(cef) {
  if (cef < 5009) return 0.1312 * cef;
  else if (cef < 50055) return 182 + 0.09488 * cef;
  else return 288 + 0.09274 * cef;
}

function cout_electricite_2024(cef) {
  if (cef < 1000) return 0.34721 * cef;
  else if (cef < 2500) return 158 + 0.18954 * cef;
  else if (cef < 5000) return 158 + 0.18949 * cef;
  else if (cef < 15000) return 119 + 0.19726 * cef;
  else return 78 + 0.20001 * cef;
}

/**
 * Barème des prix des énergies applicable aux DPE établis à partir du 01/07/2024.
 * Mêmes tranches qu'en 2021 ; valeurs calées sur les sorties Tribu (moteur CSTB) et les DPE ADEME.
 */
const coef_cout_2024 = {
  'fioul domestique': 0.14821,
  'réseau de chauffage urbain': 0.08921,
  propane: 0.15672,
  gpl: 0.15672,
  butane: 0.23429,
  charbon: 0.02787,
  'bois – granulés (pellets) ou briquettes': 0.09897,
  'bois – bûches': 0.042,
  'bois – plaquettes forestières': 0.042,
  'bois – plaquettes d’industrie': 0.042,
  'gaz naturel': cout_gaz_naturel_2024,
  "électricité d'origine renouvelable utilisée dans le bâtiment": cout_electricite_2024,
  'électricité ch': cout_electricite_2024,
  'électricité ecs': cout_electricite_2024,
  'électricité fr': cout_electricite_2024,
  'électricité éclairage': cout_electricite_2024,
  'électricité auxiliaire': cout_electricite_2024
};

/**
 * Sélection du barème des prix des énergies selon la date d'établissement du DPE.
 * @param dateDpe {string} date d'établissement du DPE (AAAA-MM-JJ)
 * @returns {object} barème 2021 (Annexe 7) avant le 01/07/2024, barème mis à jour ensuite
 */
export function getCoefCout(dateDpe) {
  return new Date(dateDpe) >= new Date(DATE_BAREME_COUT_2024) ? coef_cout_2024 : coef_cout;
}

/** Clé (symbole) portant le barème des générateurs d'installations collectives d'un immeuble. */
const COUT_COLLECTIF = Symbol('cout_collectif');

/** Énergies dont le coût suit un barème par tranches, regroupées par énergie facturée. */
const ENERGIES_A_TRANCHES = {
  'électricité ch': 'électricité',
  'électricité ecs': 'électricité',
  'électricité fr': 'électricité',
  'électricité éclairage': 'électricité',
  'électricité auxiliaire': 'électricité',
  "électricité d'origine renouvelable utilisée dans le bâtiment": 'électricité renouvelable',
  'gaz naturel': 'gaz naturel'
};

/**
 * Table « masque » : consommation conservée pour les clés du groupe, annulée pour les autres.
 * Permet de totaliser la consommation d'une énergie avec les fonctions d'agrégation existantes.
 * @param groupe {string} énergie facturée (valeur de ENERGIES_A_TRANCHES)
 * @returns {object}
 */
export function masqueEnergie(groupe) {
  const cles = Object.values(enums.type_energie)
    .filter((label) => label !== 'électricité')
    .concat(Object.keys(ENERGIES_A_TRANCHES));
  return Object.fromEntries(
    cles.map((cle) => [cle, ENERGIES_A_TRANCHES[cle] === groupe ? (c) => c : () => 0])
  );
}

/**
 * Barème « prix moyen » pour les DPE établis à partir du 01/07/2024 (constaté sur Tribu et sur
 * les DPE publiés par l'ADEME) : pour l'électricité et le gaz naturel, la tranche est déterminée
 * sur la consommation annuelle TOTALE de l'énergie (tous usages) et le coût est réparti entre les
 * postes au prorata de leur consommation.
 * Immeuble : consommation des usages individuels rapportée au logement (N × f(C / N)) ;
 * chauffage / ECS des installations collectives tarifés sur leur total (f(C)).
 * Appartement desservi par une installation collective : la tranche est déterminée sur la
 * consommation de l'immeuble extrapolée (C × SH_immeuble / SH_logement) et le coût ramené au
 * logement : f(C × k) / k avec k = SH_immeuble / SH_logement (moteur de référence CSTB :
 * DPE.Core Calcul_cout.cs l.133-136 et l.152-154, appelé avec SH_batiment / SH par
 * Calcul_batiment.cs l.1318). Vérifié sur 927 / 1000 DPE ADEME appartement gaz collectif 2026.
 *
 * @param base {object} barème (prix unitaires et fonctions par tranches)
 * @param consoGroupe {function(object): {total: number, collectif: number}} consommations EF
 * @param nbLogements {number} nombre de logements (1 hors immeuble)
 * @param genCollectifs {Set} générateurs de chauffage / ECS d'installations collectives
 * @param ratioSurfaceCollectif {number} SH_immeuble / SH_logement pour un appartement (1 sinon)
 * @returns {object}
 */
export function coefCoutProrata(
  base,
  consoGroupe,
  nbLogements,
  genCollectifs,
  ratioSurfaceCollectif = 1
) {
  const coef = { ...base };
  const coefCollectif = { ...base };
  const k = ratioSurfaceCollectif > 1 ? ratioSurfaceCollectif : 1;
  new Set(Object.values(ENERGIES_A_TRANCHES)).forEach((groupe) => {
    const { total, collectif } = consoGroupe(masqueEnergie(groupe));
    const individuel = total - collectif;
    Object.keys(ENERGIES_A_TRANCHES)
      .filter((cle) => ENERGIES_A_TRANCHES[cle] === groupe)
      .forEach((cle) => {
        const f = base[cle];
        const prix = individuel > 0 ? (nbLogements * f(individuel / nbLogements)) / individuel : 0;
        const prixCollectif = collectif > 0 ? f(collectif * k) / (collectif * k) : 0;
        coef[cle] = (c) => prix * c;
        coefCollectif[cle] = (c) => prixCollectif * c;
      });
  });
  coef[COUT_COLLECTIF] = { generateurs: genCollectifs, coef: coefCollectif };
  return coef;
}

/** Barème d'un générateur : barème collectif s'il appartient à une installation collective. */
function coefPourGenerateur(coef, gen) {
  const collectif = coef?.[COUT_COLLECTIF];
  return collectif?.generateurs.has(gen) ? collectif.coef : coef;
}

/**
 * Part d'appoint individuel (40 % du besoin, §9.1.6) de la consommation d'un convecteur
 * bi-jonction, mémorisée par conso_ch (9_conso_ch.js) ; 0 pour les autres générateurs.
 * @param gen {GenerateurChauffage}
 * @param field {'conso_ch'|'conso_ch_depensier'}
 * @returns {number}
 */
export function appointBijonction(gen, field) {
  const du = /** @type {GenerateurChauffageDU} */ (gen.donnee_utilisateur || {});
  const appoint =
    field === 'conso_ch_depensier'
      ? du.conso_ch_appoint_bijonction_depensier
      : du.conso_ch_appoint_bijonction;
  return appoint || 0;
}

/**
 * Coût du chauffage d'un convecteur bi-jonction d'une installation collective : la base est
 * facturée en électricité collective (tranche de l'installation collective), l'appoint
 * individuel en électricité individuelle (tranche du logement).
 * Moteur de référence CSTB : DPE.Core Calcul_batiment.cs l.861-872 (base Cch1 → conso_elec_coll_ch
 * si l'installation n'est pas individuelle) et l.912-915 (Cch_appoint_elec → conso_elec_indiv_ch),
 * Calcul_cout.cs l.149-172 (tarification séparée collectif / individuel).
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §9.1.6 (convecteurs bi-jonction)
 *
 * @param coef {object} barème issu de coefCoutProrata
 * @param gen {GenerateurChauffage}
 * @param typeEnergie {string}
 * @param conso {number} consommation du générateur (base + appoint)
 * @param field {'conso_ch'|'conso_ch_depensier'}
 * @returns {number|null} coût, ou null si la règle ne s'applique pas
 */
export function coutBijonction(coef, gen, typeEnergie, conso, field) {
  const collectif = coef?.[COUT_COLLECTIF];
  const appoint = appointBijonction(gen, field);
  if (!collectif?.generateurs.has(gen) || appoint <= 0) return null;
  return (
    getConso(collectif.coef, typeEnergie, conso - appoint) + getConso(coef, typeEnergie, appoint)
  );
}

function getConso(coef, type_energie, conso) {
  // is coef is a function, execute it
  if (!coef) return conso;
  const coef_val = coef[type_energie];
  if (typeof coef_val === 'function') {
    const val = coef_val(conso);
    return val;
  }
  // Un coefficient nul est une valeur légitime (ex. réseau de chaleur à contenu CO2 nul) :
  // seul un coefficient absent conserve la consommation telle quelle.
  if (Number.isFinite(coef_val)) return coef_val * conso;
  return conso;
}

/**
 * Arrêtés « réseaux de chaleur » et table de valeurs associée (modèle de données de l'observatoire
 * DPE, `modele_donnee/arrete_reseau_chaleur.json`). Le nom de la table ne correspond pas à l'année
 * de l'arrêté (ex. l'arrêté du 05/07/2024 publie la table `reseau_chaleur_2023`).
 * Chaque arrêté remplace l'annexe 7 de l'arrêté du 15/09/2006 et entre en vigueur un mois après
 * sa publication au JO (arrêté du 30/03/2026 : JO du 25/04/2026, applicable au 25/05/2026).
 * - date_arrete : valeur attendue dans `date_arrete_reseau_chaleur` ;
 * - date_application : date à partir de laquelle l'arrêté s'applique (DPE sans date d'arrêté).
 */
export const ARRETES_RESEAU_CHALEUR = [
  { table: 'reseau_chaleur_2020', date_arrete: '2020-10-12', date_application: '2020-10-17' },
  { table: 'reseau_chaleur_2021', date_arrete: '2021-10-21', date_application: '2022-01-18' },
  { table: 'reseau_chaleur_2022', date_arrete: '2023-03-16', date_application: '2023-04-16' },
  { table: 'reseau_chaleur_2023', date_arrete: '2024-07-05', date_application: '2024-08-09' },
  { table: 'reseau_chaleur_2024', date_arrete: '2025-04-11', date_application: '2025-05-26' },
  { table: 'reseau_chaleur_2025', date_arrete: '2026-03-30', date_application: '2026-05-25' }
];

/**
 * Facteur « AUTRES RESEAUX DE CHALEUR » (réseau non répertorié ou inconnu), kgCO2/kWh.
 * 0,385 dans les arrêtés des 21/10/2021, 16/03/2023, 05/07/2024, 11/04/2025 et 30/03/2026 : cette
 * ligne peut être utilisée quel que soit le réseau ; le cas échéant, seule elle s'applique (art. 2 de
 * l'arrêté du 21/10/2021, puis annexe 7 § IV). L'arrêté du 12/10/2020 ne contient pas cette ligne.
 */
export const COEF_GES_AUTRES_RESEAUX_CHALEUR = 0.385;

/**
 * Normalise une date (chaîne ISO ou Date) au format AAAA-MM-JJ, null si invalide.
 * @param date {string|Date|undefined}
 * @returns {string|null}
 */
function isoDate(date) {
  if (typeof date !== 'string' && !(date instanceof Date)) return null;
  const d = new Date(date);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * Index (dans ARRETES_RESEAU_CHALEUR) de l'arrêté réseau de chaleur utilisé par le générateur :
 * - `date_arrete_reseau_chaleur` renseignée : dernier arrêté publié à cette date ou avant ;
 * - sinon : dernier arrêté applicable à la date d'établissement du DPE ;
 * - date antérieure au premier arrêté ou illisible : premier arrêté.
 * @param dateArrete {string|undefined} date_arrete_reseau_chaleur du générateur
 * @param dateDpe {string|undefined} date d'établissement du DPE
 * @returns {number}
 */
export function indexArreteReseauChaleur(dateArrete, dateDpe) {
  const arrete = isoDate(dateArrete);
  const ref = arrete ?? isoDate(dateDpe);
  const champ = arrete ? 'date_arrete' : 'date_application';
  let index = 0;
  if (ref) {
    ARRETES_RESEAU_CHALEUR.forEach((a, i) => {
      if (a[champ] <= ref) index = i;
    });
  }
  return index;
}

/**
 * Contenu CO2 d'un réseau de chaleur répertorié (kgCO2/kWh).
 *
 * Le facteur réglementaire est le contenu CO2 en analyse de cycle de vie (`contenu_co2_acv`) de la
 * table publiée par l'arrêté utilisé. Si l'identifiant n'y figure pas (réseau retiré d'un arrêté plus
 * récent), on retient la table antérieure la plus récente qui le contient. Réseau introuvable :
 * facteur « autres réseaux de chaleur » (0,385).
 *
 * Mode bug_for_bug_compat : avec l'arrêté du 05/07/2024 (table reseau_chaleur_2023), LICIEL
 * transmet au moteur le contenu CO2 hors ACV (`contenu_co2`) : 1 226/1 234 générateurs LICIEL des
 * corpus immeuble, alors que DPEWIN, Pleiades et 4.1.1 exportent la valeur ACV (ex. réseau 6403C
 * de Pau : 0,047 au lieu de 0,061).
 *
 * @param identifiant_reseau {string}
 * @param dateArrete {string|undefined}
 * @param dateDpe {string|undefined}
 * @param versionLogiciel {string|undefined} administratif.diagnostiqueur.version_logiciel
 * @returns {number}
 */
export function getContenuCo2ReseauChaleur(
  identifiant_reseau,
  dateArrete,
  dateDpe,
  versionLogiciel
) {
  const index = indexArreteReseauChaleur(dateArrete, dateDpe);

  for (let i = index; i >= 0; i--) {
    const { table } = ARRETES_RESEAU_CHALEUR[i];
    const row = tv(table, { identifiant_reseau });
    if (row) {
      const contenuHorsAcv =
        bug_for_bug_compat &&
        table === 'reseau_chaleur_2023' &&
        /liciel/i.test(versionLogiciel || '');
      return Number(contenuHorsAcv ? row.contenu_co2 : row.contenu_co2_acv);
    }
  }

  console.error(
    `Aucun coefficient GES trouvé pour le réseau de chaleur ${identifiant_reseau} : valeur « autres réseaux de chaleur » ${COEF_GES_AUTRES_RESEAUX_CHALEUR}`
  );
  return COEF_GES_AUTRES_RESEAUX_CHALEUR;
}

/**
 * Générateurs « chaudière(s) <énergie> multi bâtiment modélisée(s) comme un réseau de chaleur »
 * (enum_type_generateur_ch_id 109-111, enum_type_generateur_ecs_id 74-76) : énergie réellement
 * consommée par les chaudières, dont le facteur d'émission s'applique à la place du facteur
 * « autres réseaux de chaleur ».
 *
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §17.3 p.118 : « l'installation de chauffage est
 * traitée comme un réseau de chaleur local. Les émissions de gaz à effet de serre seront calculées
 * à partir des énergies consommées réellement par les générateurs. »
 * Tribu (Calcul_batiment.cs l.1189) applique `contenu_CO2_RCU_ch`, transmis par le logiciel : LICIEL
 * et Pleiades y placent le facteur de l'énergie des chaudières (« Taux CO2 fonction du système réel »).
 * Le bois retient 0,03 (bûches / granulés), valeur exportée par la majorité des DPE LICIEL.
 * Les PAC multi-bâtiment (112 / 77) ne sont volontairement pas couvertes et gardent 0,385
 * (« autres réseaux de chaleur ») : Tribu n'a ni défaut ni table pour elles, le facteur vient du
 * logiciel (`contenu_CO2_RCU_ch`, DPE.DataClasses/batiment.cs l.49). Sur les 44 DPE LICIEL en
 * énergie 8 des corpus, 13 facteurs implicites distincts (0,227, 0, 0,09, 0,079, 0,104, 0,385…) ;
 * 0,079 (électricité ch) n'en concerne que 5, et 0,079 comme 0,385 sortent du même moteur
 * (tribu 1.4.25.1). Passer à 0,079 (PR #281, non fusionnée) gagnait 3 DPE et en cassait 2
 * reproduits à l'identique (2394E2631674Y, 2549E3380026B).
 */
const ENERGIE_MULTI_BATIMENT = {
  ch: { 109: 'bois – bûches', 110: 'fioul domestique', 111: 'gaz naturel' },
  ecs: { 74: 'bois – bûches', 75: 'fioul domestique', 76: 'gaz naturel' }
};

/**
 * Récupération du coefficient d'émission GES pour le générateur
 * @param gen_ch {GenerateurChauffage|GenerateurEcs}
 * @param suffix {'ch'|'ecs'}
 * @param dateDpe {string} date d'établissement du DPE
 * @param versionLogiciel {string} version du logiciel de saisie
 * @returns {number}
 */
function getGesCoeffForGenerateur(gen_ch, suffix, dateDpe, versionLogiciel) {
  const typeEnergie = getTypeEnergie(gen_ch.donnee_entree, suffix);

  /**
   * Cas spécifique des réseaux de chaleur urbain qui ont des coefficients différents en fonction de réseau de distribution
   */
  if (typeEnergie === 'réseau de chauffage urbain') {
    const { identifiant_reseau_chaleur, date_arrete_reseau_chaleur } = gen_ch.donnee_entree;

    if (identifiant_reseau_chaleur) {
      return getContenuCo2ReseauChaleur(
        identifiant_reseau_chaleur,
        date_arrete_reseau_chaleur,
        dateDpe,
        versionLogiciel
      );
    }
    // Chaudière(s) multi bâtiment sans identifiant : facteur de l'énergie des chaudières (§17.3)
    const typeGenerateur = gen_ch.donnee_entree[`enum_type_generateur_${suffix}_id`];
    const energieMultiBatiment = ENERGIE_MULTI_BATIMENT[suffix][typeGenerateur];
    if (energieMultiBatiment) return coef_ges[energieMultiBatiment];
    // Prendre la valeur pour "AUTRES RESEAUX DE CHALEUR"
    return COEF_GES_AUTRES_RESEAUX_CHALEUR;
  }

  return coef_ges[typeEnergie] ?? 1;
}

export default function calc_conso(
  Sh,
  zc_id,
  ca_id,
  vt,
  ch,
  ecs,
  fr,
  prorataECS,
  prorataChauffage,
  dateDpe,
  coeffEp,
  nbLogements = 1,
  ratioSurfaceCollectif = 1,
  facteursAc = {},
  versionLogiciel = undefined
) {
  const gen_ch = ch.reduce((acc, ch) => {
    const generateur_chauffage = ch.generateur_chauffage_collection.generateur_chauffage;
    generateur_chauffage.forEach((value) => {
      // S'il existe une clé de repartition de chauffage, utilisation de celle-ci pour répartir la conso chauffage collectif à l'appartement
      if (ch.donnee_entree.cle_repartition_ch === 1) {
        value.donnee_entree.cle_repartition_ch = prorataChauffage;
      } else {
        value.donnee_entree.cle_repartition_ch =
          ch.donnee_entree.cle_repartition_ch || prorataChauffage;
      }
      value.donnee_entree.enum_methode_calcul_conso_id =
        ch.donnee_entree.enum_methode_calcul_conso_id;
      value.donnee_entree.enum_type_installation_id = ch.donnee_entree.enum_type_installation_id;
      /** @type {GenerateurChauffageDU} */ (
        value.donnee_utilisateur = value.donnee_utilisateur || {}
      ).coeffEmissionGes = getGesCoeffForGenerateur(value, 'ch', dateDpe, versionLogiciel);
    });
    return acc.concat(generateur_chauffage);
  }, []);

  ecs = Array.isArray(ecs) ? ecs : [];

  const gen_ecs = ecs.reduce((acc, ecs) => {
    const generateur_ecs = ecs.generateur_ecs_collection.generateur_ecs;
    if (prorataECS === 1) {
      // S'il existe une clé de repartition ECS, utilisation de celle-ci pour répartir la conso ECS collective à l'appartement
      generateur_ecs.forEach((value) => {
        value.donnee_entree.cle_repartition_ecs =
          (ecs.donnee_entree.cle_repartition_ecs || 1) * getRdimEcs(ecs);
        /** @type {GenerateurEcsDU} */ (
          value.donnee_utilisateur = value.donnee_utilisateur || {}
        ).coeffEmissionGes = getGesCoeffForGenerateur(value, 'ecs', dateDpe, versionLogiciel);
      });
    }
    return acc.concat(generateur_ecs);
  }, []);

  /**
   * Coût : le moteur de référence ne minore de l'autoconsommation PV que le chauffage, l'ECS et les
   * auxiliaires de génération / distribution ; l'éclairage, le froid et la ventilation sont tarifés
   * bruts (Tribu `Calcul_batiment.cs` l.1318 : num31 = Ceclairage1, conso_elec_*_fr,
   * conso_elec_*_vent passés sans déduction à calc_cout.Calcul).
   */
  const facteursAcCout = { ...facteursAc, eclairage: 1, fr: 1, ventilation: 1 };

  /**
   * Barème des coûts : barème 2021 (par poste) avant le 01/07/2024 ; ensuite barème mis à jour
   * avec tranche déterminée sur la consommation totale de l'énergie (voir coefCoutProrata).
   */
  const coefCout = () => {
    const base = getCoefCout(dateDpe);
    if (base === coef_cout) return coef_cout;
    const genCollectifs = new Set();
    if (nbLogements > 1 || ratioSurfaceCollectif > 1) {
      gen_ch
        .filter((g) => g.donnee_entree.enum_type_installation_id !== '1')
        .forEach((g) => genCollectifs.add(g));
      ecs
        .filter((inst) => (inst.donnee_entree.enum_type_installation_id ?? '1') !== '1')
        .forEach((inst) =>
          inst.generateur_ecs_collection.generateur_ecs.forEach((g) => genCollectifs.add(g))
        );
    }
    /**
     * Convecteurs bi-jonction d'une installation non individuelle : base toujours facturée en
     * électricité collective, même sans extrapolation à l'immeuble (Tribu : SH_total = SH).
     */
    gen_ch
      .filter(
        (g) =>
          g.donnee_entree.enum_type_installation_id !== '1' && appointBijonction(g, 'conso_ch') > 0
      )
      .forEach((g) => genCollectifs.add(g));
    const consoGroupe = (masque) => {
      const tot = calc_conso_pond(
        Sh,
        zc_id,
        vt,
        gen_ch,
        gen_ecs,
        fr,
        'c',
        masque,
        prorataECS,
        prorataChauffage,
        ecs,
        facteursAcCout
      );
      const coll = calc_conso_pond(
        0,
        zc_id,
        [],
        gen_ch.filter((g) => genCollectifs.has(g)),
        gen_ecs.filter((g) => genCollectifs.has(g)),
        [],
        'c',
        masque,
        prorataECS,
        prorataChauffage,
        [],
        facteursAcCout
      );
      // Appoint individuel des convecteurs bi-jonction : tarifé en individuel (voir coutBijonction)
      const appointIndividuel = gen_ch
        .filter((g) => genCollectifs.has(g))
        .reduce(
          (acc, g) =>
            acc +
            getConso(
              masque,
              getTypeEnergie(g.donnee_entree, 'ch'),
              appointBijonction(g, 'conso_ch')
            ) *
              g.donnee_entree.cle_repartition_ch,
          0
        );
      return { total: tot.c_5_usages, collectif: coll.c_ch + coll.c_ecs - appointIndividuel };
    };
    return coefCoutProrata(base, consoGroupe, nbLogements, genCollectifs, ratioSurfaceCollectif);
  };

  const ret = {
    ef_conso: calc_conso_pond(
      Sh,
      zc_id,
      vt,
      gen_ch,
      gen_ecs,
      fr,
      'conso',
      null,
      prorataECS,
      prorataChauffage,
      ecs
    ),
    ep_conso: calc_conso_pond(
      Sh,
      zc_id,
      vt,
      gen_ch,
      gen_ecs,
      fr,
      'ep_conso',
      coeffEp,
      prorataECS,
      prorataChauffage,
      ecs
    ),
    emission_ges: calc_conso_pond(
      Sh,
      zc_id,
      vt,
      gen_ch,
      gen_ecs,
      fr,
      'emission_ges',
      coef_ges,
      prorataECS,
      prorataChauffage,
      ecs,
      facteursAc
    ),
    cout: calc_conso_pond(
      Sh,
      zc_id,
      vt,
      gen_ch,
      gen_ecs,
      fr,
      'cout',
      coefCout(),
      prorataECS,
      prorataChauffage,
      ecs,
      facteursAcCout
    )
  };
  ret.ep_conso.classe_bilan_dpe = classe_bilan_dpe(
    ret.ep_conso.ep_conso_5_usages_m2,
    zc_id,
    ca_id,
    Sh
  );
  ret.emission_ges.classe_emission_ges = classe_emission_ges(
    ret.emission_ges.emission_ges_5_usages_m2,
    zc_id,
    ca_id,
    Sh
  );

  const energie_ids = [];
  // find all type_energies in gen_ch and gen_ecs
  gen_ch.forEach((gen_ch) => {
    const id = gen_ch.donnee_entree.enum_type_energie_id;
    if (!energie_ids.includes(id)) energie_ids.push(id);
  });
  gen_ecs.forEach((gen_ecs) => {
    const id = gen_ecs.donnee_entree.enum_type_energie_id;
    if (!energie_ids.includes(id)) energie_ids.push(id);
  });
  if (!energie_ids.includes('1')) energie_ids.push('1');
  // calculate calc_conso_pond for each energy type
  ret.sortie_par_energie_collection = {};
  ret.sortie_par_energie_collection.sortie_par_energie = energie_ids.reduce((acc, energie_id) => {
    const type_energie = enums.type_energie[energie_id];
    const gen_ch_en = gen_ch.filter(
      (gen_ch) => gen_ch.donnee_entree.enum_type_energie_id === energie_id
    );
    const gen_ecs_en = gen_ecs.filter(
      (gen_ecs) => gen_ecs.donnee_entree.enum_type_energie_id === energie_id
    );

    if (type_energie === 'électricité') {
      acc.push({
        ...sortieElectricite(
          Sh,
          zc_id,
          vt,
          gen_ch,
          gen_ecs,
          gen_ch_en,
          gen_ecs_en,
          fr,
          ecs,
          prorataECS,
          prorataChauffage,
          facteursAc
        ),
        enum_type_energie_id: energie_id
      });
      return acc;
    }

    const conso_en = calc_conso_pond(
      Sh,
      zc_id,
      [],
      gen_ch_en,
      gen_ecs_en,
      [],
      '',
      null,
      prorataECS,
      prorataChauffage,
      []
    );
    acc.push({
      conso_ch: conso_en._ch,
      conso_ecs: conso_en._ecs,
      // Énergie non électrique : chauffage + ECS uniquement, l'éclairage, le froid et les
      // auxiliaires étant électriques (portés par la ligne électricité)
      conso_5_usages: conso_en._ch + conso_en._ecs,
      emission_ges_ch: conso_en._ch * coef_ges[getCoefKey(type_energie, 'ch')],
      emission_ges_ecs: conso_en._ecs * coef_ges[getCoefKey(type_energie, 'ecs')],
      enum_type_energie_id: energie_id
    });
    const ligne = acc[acc.length - 1];
    ligne.emission_ges_5_usages = ligne.emission_ges_ch + ligne.emission_ges_ecs;
    return acc;
  }, []);
  return ret;
}

/**
 * Ligne « électricité » de sortie_par_energie (issue #34).
 *
 * - Chauffage et ECS : générateurs électriques uniquement.
 * - Auxiliaires (génération et distribution ch/ecs, ventilation) : toujours électriques, quelle
 *   que soit l'énergie du générateur (§15, §16.2 : « consommation annuelle d'électricité pour les
 *   auxiliaires »), donc rattachés à l'électricité pour tous les générateurs.
 * - Éclairage et froid électrique (un réseau de froid relève d'une autre énergie).
 * - Émissions : coefficient GES propre à chaque usage (ch 0,079, ecs 0,065, fr 0,064,
 *   éclairage 0,069, auxiliaires 0,064), aucun coefficient « électricité » global n'existant.
 * - facteursAc : consommations nettes de l'autoconsommation PV par usage (arrêté DPE habitation
 *   §3.a, méthode §16.2) ; vide pour le calcul brut servant au taux de couverture PV.
 *
 * @return {{conso_ch: number, conso_ecs: number, conso_5_usages: number, emission_ges_ch: number, emission_ges_ecs: number, emission_ges_5_usages: number}}
 */
export function sortieElectricite(
  Sh,
  zc_id,
  vt,
  gen_ch,
  gen_ecs,
  gen_ch_elec,
  gen_ecs_elec,
  fr,
  ecs,
  prorataECS,
  prorataChauffage,
  facteursAc = {}
) {
  const fr_elec = fr.filter((f) => getTypeEnergie(f.donnee_entree, 'fr') === 'électricité fr');
  const postes = (coef) => {
    const usages = calc_conso_pond(
      Sh,
      zc_id,
      [],
      gen_ch_elec,
      gen_ecs_elec,
      [],
      '',
      coef,
      prorataECS,
      prorataChauffage,
      [],
      facteursAc
    );
    const communs = calc_conso_pond(
      Sh,
      zc_id,
      vt,
      gen_ch,
      gen_ecs,
      fr_elec,
      '',
      coef,
      prorataECS,
      prorataChauffage,
      ecs,
      facteursAc
    );
    return {
      ch: usages._ch,
      ecs: usages._ecs,
      total:
        usages._ch + usages._ecs + communs._fr + communs._totale_auxiliaire + communs._eclairage
    };
  };
  const conso = postes(null);
  const ges = postes(coef_ges);
  return {
    conso_ch: conso.ch,
    conso_ecs: conso.ecs,
    conso_5_usages: conso.total,
    emission_ges_ch: ges.ch,
    emission_ges_ecs: ges.ecs,
    emission_ges_5_usages: ges.total
  };
}

/**
 * Seuils de classe DPE / GES pour une surface habitable donnée (logements de moins de 40 m²).
 *
 * Les tables `dpe_class_limit` / `ges_class_limit` donnent les seuils pour chaque surface entière.
 * Pour une surface non entière, les seuils sont interpolés linéairement entre les deux surfaces
 * entières qui l'encadrent (arrêté JORFTEXT000049446315, logements < 40 m²) au lieu d'arrondir la
 * surface. Surface entière, ou hors de la plage tabulée : ligne de la surface arrondie (comportement
 * historique). Surface absente ou non numérique : aucun seuil (valeurs par défaut).
 *
 * @param table {Record<number, Record<string, number>>} seuils par surface entière
 * @param Sh {number|string|undefined} surface habitable (m²)
 * @returns {Record<string, number>}
 */
export function seuilsClasseSurface(table, Sh) {
  const surface = Number(Sh);
  if (!table || Sh == null || !Number.isFinite(surface)) return {};

  const surfaceBasse = Math.floor(surface);
  const ligneBasse = table[surfaceBasse];
  const ligneHaute = table[surfaceBasse + 1];

  if (surface === surfaceBasse || !ligneBasse || !ligneHaute) {
    return table[Math.round(surface)] ?? {};
  }

  const t = surface - surfaceBasse;
  return Object.fromEntries(
    Object.entries(ligneBasse).map(([classe, seuilBas]) => {
      const seuilHaut = ligneHaute[classe] ?? seuilBas;
      return [classe, seuilBas + (seuilHaut - seuilBas) * t];
    })
  );
}

/** Classes à seuil, dans l'ordre (la classe G n'a pas de seuil haut). */
export const CLASSES_A_SEUIL = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Seuils par défaut (logements de 40 m² et plus), en kWhEP/m².an pour le DPE et en
 * kgCO2eq/m².an pour le GES. Les seuils E/F sont relevés en zone de montagne
 * (zones h1b, h1c, h2d à plus de 800 m d'altitude).
 */
export const SEUILS_CLASSE_DEFAUT = {
  dpe: {
    standard: { A: 70, B: 110, C: 180, D: 250, E: 330, F: 420 },
    montagne: { A: 70, B: 110, C: 180, D: 250, E: 390, F: 500 }
  },
  ges: {
    standard: { A: 6, B: 11, C: 30, D: 50, E: 70, F: 100 },
    montagne: { A: 6, B: 11, C: 30, D: 50, E: 80, F: 110 }
  }
};

const ZONES_MONTAGNE = ['h1b', 'h1c', 'h2d'];

/**
 * Seuils de classe (A à F) d'une étiquette pour une zone climatique, une classe d'altitude et une
 * surface habitable : seuils par défaut (standard ou montagne), remplacés classe par classe par
 * ceux de la table des petites surfaces (< 40 m², interpolés) quand elle en fournit.
 *
 * @param etiquette {'dpe'|'ges'}
 * @param zc_id {number|string} enum_zone_climatique_id
 * @param ca_id {number|string} enum_classe_altitude_id
 * @param Sh {number|string|undefined} surface habitable (m²)
 * @returns {{A: number, B: number, C: number, D: number, E: number, F: number}}
 */
function seuilsClasse(etiquette, zc_id, ca_id, Sh) {
  const ca = enums.classe_altitude[ca_id];
  const zc = enums.zone_climatique[zc_id];
  const montagne = ZONES_MONTAGNE.includes(zc) && ca === 'supérieur à 800m';
  const defaut = SEUILS_CLASSE_DEFAUT[etiquette][montagne ? 'montagne' : 'standard'];
  const table = etiquette === 'dpe' ? tvs.dpe_class_limit : tvs.ges_class_limit;
  const cut = seuilsClasseSurface(table?.[ca], Sh);

  return Object.fromEntries(
    CLASSES_A_SEUIL.map((classe) => [classe, cut[classe] ?? defaut[classe]])
  );
}

/**
 * Seuils de l'étiquette énergie (DPE), en kWhEP/m².an : la valeur d'une classe est la borne
 * haute exclue (conso < seuil A => A, …, conso >= seuil F => G).
 * @see arrêté du 31 mars 2021 (seuils) et arrêté JORFTEXT000049446315 (logements < 40 m²)
 *
 * @param zc_id {number|string} enum_zone_climatique_id
 * @param ca_id {number|string} enum_classe_altitude_id
 * @param Sh {number|string|undefined} surface habitable (m²)
 */
export function seuils_classe_dpe(zc_id, ca_id, Sh) {
  return seuilsClasse('dpe', zc_id, ca_id, Sh);
}

/**
 * Seuils de l'étiquette climat (GES), en kgCO2eq/m².an (mêmes conventions que
 * {@link seuils_classe_dpe}).
 *
 * @param zc_id {number|string} enum_zone_climatique_id
 * @param ca_id {number|string} enum_classe_altitude_id
 * @param Sh {number|string|undefined} surface habitable (m²)
 */
export function seuils_classe_ges(zc_id, ca_id, Sh) {
  return seuilsClasse('ges', zc_id, ca_id, Sh);
}

/**
 * Classe correspondant à une valeur pour des seuils donnés.
 * @param valeur {number|null|undefined}
 * @param seuils {Record<string, number>}
 * @returns {string|null}
 */
export function classeSelonSeuils(valeur, seuils) {
  if (valeur == null) return null;
  return CLASSES_A_SEUIL.find((classe) => valeur < seuils[classe]) ?? 'G';
}

export function classe_bilan_dpe(ep_conso_5_usages_m2, zc_id, ca_id, Sh) {
  return classeSelonSeuils(ep_conso_5_usages_m2, seuils_classe_dpe(zc_id, ca_id, Sh));
}

export function classe_emission_ges(emission_ges_5_usages_m2, zc_id, ca_id, Sh) {
  return classeSelonSeuils(emission_ges_5_usages_m2, seuils_classe_ges(zc_id, ca_id, Sh));
}

/**
 Calcul de la consommation globale d'ECS
 * @param gen_ecs {GenerateurEcs[]}
 * @param field {string}
 * @param coef {number}
 * @param prorataECS {number}
 * @param prefix {string}
 * @param facteurAc {number} part non autoconsommée (PV) de l'ECS électrique (1 sans PV)
 * @returns {number}
 */
function getEcsConso(gen_ecs, field, coef, prorataECS, prefix, facteurAc = 1) {
  return gen_ecs.reduce((acc, gen_ecs) => {
    const typeEnergie = getTypeEnergie(gen_ecs.donnee_entree, 'ecs');
    const conso =
      gen_ecs.donnee_intermediaire[field] * (typeEnergie === 'électricité ecs' ? facteurAc : 1);

    let coeffConsoEcs = { ...coefPourGenerateur(coef, gen_ecs) };

    if (prefix === 'emission_ges') {
      coeffConsoEcs[typeEnergie] = gen_ecs.donnee_utilisateur.coeffEmissionGes;
    }

    return (
      acc +
      getConso(coeffConsoEcs, typeEnergie, conso) *
        (gen_ecs.donnee_entree.cle_repartition_ecs || prorataECS)
    );
  }, 0);
}

/**
 * Rdim appliqué à la consommation d'une installation ECS lors de l'agrégation. Il vaut 1 lorsque le
 * besoin n'a pas été divisé par rdim (installation ECS collective en immeuble, cf. 11_ecs.js
 * isRdimEcsNeutralise), afin de rester cohérent avec le besoin calculé.
 * @see Moteur_DPE.dll Calcul_batiment.cs l.1067 (conso × Rdim, Rdim = 1 transmis en collectif)
 * @param inst {InstallationEcs}
 * @returns {number}
 */
export function getRdimEcs(inst) {
  if (inst.donnee_intermediaire?.rdim_neutralise) return 1;
  return Number(inst.donnee_entree.rdim) || 1;
}

/**
 * Consommation des auxiliaires de génération ECS (circulateurs des générateurs).
 * Le besoin d'une installation dimensionnée (rdim > 1) est exprimé par unité : comme la
 * consommation ECS (cle_repartition_ecs × rdim), les auxiliaires de génération sont multipliés
 * par le rdim de l'installation lorsque la conso est calculée à l'échelle du DPE (prorataECS = 1).
 * @see Moteur_DPE.dll Calcul_batiment.cs l.660 (Qcirc_ecs1 += Qcirc × Rdim)
 * @param ecs {InstallationEcs[]}
 * @param field {string} conso_auxiliaire_generation_ecs[_depensier]
 * @param coef {object}
 * @param prorataECS {number}
 * @param facteurAc {number} part non autoconsommée (PV) des auxiliaires de génération ECS
 * @returns {number}
 */
export function getAuxGenerationEcs(ecs, field, coef, prorataECS, facteurAc = 1) {
  return ecs.reduce((acc, inst) => {
    const rdim = prorataECS === 1 ? getRdimEcs(inst) : 1;
    return inst.generateur_ecs_collection.generateur_ecs.reduce((acc2, gen) => {
      const conso = (gen.donnee_intermediaire[field] || 0) * rdim * facteurAc;
      return acc2 + getConso(coef, 'électricité auxiliaire', conso);
    }, acc);
  }, 0);
}

/**
 * Calcul de la consommation globale de chauffage
 * @param gen_ch {GenerateurChauffage[]}
 * @param field {'conso_ch'|'conso_ch_depensier'}
 * @param coef {number}
 * @param prorataChauffage {number}
 * @param prefix {string}
 * @param facteurAc {number} part non autoconsommée (PV) du chauffage électrique (1 sans PV)
 * @returns {number}
 */
function getChauffageConso(gen_ch, field, coef, prorataChauffage, prefix, facteurAc = 1) {
  return gen_ch.reduce((acc, gen_ch) => {
    const typeEnergie = getTypeEnergie(gen_ch.donnee_entree, 'ch');
    const conso =
      gen_ch.donnee_intermediaire[field] * (typeEnergie === 'électricité ch' ? facteurAc : 1);

    // La clé de répartition n'est utilisée que dans le cadre des chauffages collectifs, ou d'un
    // chauffage individuel calculé à l'échelle de l'immeuble (rdim reconstitué, § 17.2.2.2.2)
    const repartition =
      gen_ch.donnee_entree.enum_type_installation_id !== '1' ||
      gen_ch.donnee_entree.rdim_reconstitue
        ? gen_ch.donnee_entree.cle_repartition_ch || prorataChauffage
        : prorataChauffage;

    const coutBij = coutBijonction(coef, gen_ch, typeEnergie, conso, field);
    if (coutBij !== null) return acc + coutBij * repartition;

    let coeffConsoChauffage = { ...coefPourGenerateur(coef, gen_ch) };

    if (prefix === 'emission_ges') {
      coeffConsoChauffage[typeEnergie] = gen_ch.donnee_utilisateur.coeffEmissionGes;
    }

    return acc + getConso(coeffConsoChauffage, typeEnergie, conso) * repartition;
  }, 0);
}

/**
 * Part du logement dans la consommation de froid d'une installation (1 par défaut), positionnée par
 * calc_clim pour les DPE appartement générés à partir de l'immeuble (issue #303).
 * @param fr {object} climatisation
 * @return {number}
 */
export function prorataFroidLogement(fr) {
  return fr.donnee_utilisateur?.prorata_logement ?? 1;
}

function calc_conso_pond(
  Sh,
  zc_id,
  vt_list,
  gen_ch,
  gen_ecs,
  fr_list,
  prefix,
  coef,
  prorataECS,
  prorataChauffage,
  ecs_installations,
  facteursAc = {}
) {
  const fAc = (poste) => facteursAc[poste] ?? 1;
  const ret = {};
  ret.auxiliaire_ventilation = vt_list.reduce((acc, vt) => {
    let conso = (vt.donnee_intermediaire.conso_auxiliaire_ventilation || 0) * fAc('ventilation');

    if (vt.donnee_entree.cle_repartition_ventilation) {
      conso *= vt.donnee_entree.cle_repartition_ventilation;
    }

    return acc + getConso(coef, 'électricité auxiliaire', conso);
  }, 0);

  const conso_eclairage = calc_conso_eclairage(zc_id) * Sh;
  ret.eclairage = getConso(coef, 'électricité éclairage', conso_eclairage * fAc('eclairage'));

  // aux ch
  ret.auxiliaire_generation_ch = gen_ch.reduce((acc, gen_ch) => {
    const conso =
      (gen_ch.donnee_intermediaire.conso_auxiliaire_generation_ch || 0) *
      fAc('auxiliaire_generation_ch') *
      (gen_ch.donnee_entree.rdim_reconstitue
        ? gen_ch.donnee_entree.cle_repartition_ch || prorataChauffage
        : 1);
    return acc + getConso(coef, 'électricité auxiliaire', conso);
  }, 0);

  ret.auxiliaire_generation_ch_depensier = gen_ch.reduce((acc, gen_ch) => {
    const conso = gen_ch.donnee_intermediaire.conso_auxiliaire_generation_ch_depensier || 0;
    return acc + getConso(coef, 'électricité auxiliaire', conso);
  }, 0);

  ret.auxiliaire_distribution_ch = gen_ch.reduce((acc, gen_ch) => {
    let conso =
      (gen_ch.donnee_intermediaire.conso_auxiliaire_distribution_ch || 0) *
      fAc('auxiliaire_distribution_ch');

    /**
     * enum_methode_calcul_conso_id
     * 2 : 'installation collective rapportée à un logement : cas générateur à combustion virtuel ou ecs collective virtuelle'
     */
    if (
      ['2', '4'].includes(gen_ch.donnee_entree.enum_methode_calcul_conso_id) &&
      gen_ch.donnee_entree.cle_repartition_ch
    ) {
      conso *= gen_ch.donnee_entree.cle_repartition_ch;
    }

    return acc + getConso(coef, 'électricité auxiliaire', conso);
  }, 0);

  ret.ch = getChauffageConso(gen_ch, 'conso_ch', coef, prorataChauffage, prefix, fAc('ch'));

  ret.ch_depensier = getChauffageConso(
    gen_ch,
    'conso_ch_depensier',
    coef,
    prorataChauffage,
    prefix
  );

  ret.auxiliaire_generation_ecs = getAuxGenerationEcs(
    ecs_installations,
    'conso_auxiliaire_generation_ecs',
    coef,
    prorataECS,
    fAc('auxiliaire_generation_ecs')
  );

  ret.auxiliaire_generation_ecs_depensier = getAuxGenerationEcs(
    ecs_installations,
    'conso_auxiliaire_generation_ecs_depensier',
    coef,
    prorataECS
  );

  ret.auxiliaire_distribution_ecs = ecs_installations.reduce((acc, inst) => {
    const conso =
      (inst.donnee_intermediaire.conso_auxiliaire_distribution_ecs || 0) *
      fAc('auxiliaire_distribution_ecs');
    return acc + getConso(coef, 'électricité auxiliaire', conso);
  }, 0);

  ret.ecs = getEcsConso(gen_ecs, 'conso_ecs', coef, prorataECS, prefix, fAc('ecs'));

  ret.ecs_depensier = getEcsConso(gen_ecs, 'conso_ecs_depensier', coef, prorataECS, prefix);

  ret.fr = fr_list.reduce((acc, fr) => {
    const typeEnergie = getTypeEnergie(fr.donnee_entree, 'fr');
    const conso =
      fr.donnee_intermediaire.conso_fr *
      prorataFroidLogement(fr) *
      (typeEnergie === 'électricité fr' ? fAc('fr') : 1);

    return acc + getConso(coef, typeEnergie, conso);
  }, 0);

  ret.fr_depensier = fr_list.reduce((acc, fr) => {
    const conso = fr.donnee_intermediaire.conso_fr_depensier * prorataFroidLogement(fr);
    const typeEnergie = getTypeEnergie(fr.donnee_entree, 'fr');

    return acc + getConso(coef, typeEnergie, conso);
  }, 0);

  let tot_aux;
  if (prefix === 'cout') tot_aux = 'total_auxiliaire';
  else tot_aux = 'totale_auxiliaire';
  ret[tot_aux] =
    ret.auxiliaire_ventilation +
    ret.auxiliaire_generation_ch +
    ret.auxiliaire_generation_ecs +
    ret.auxiliaire_distribution_ch +
    ret.auxiliaire_distribution_ecs;
  ret['5_usages'] = ret.ch + ret.ecs + ret.fr + ret[tot_aux] + ret.eclairage;
  if (prefix !== 'cout') ret['5_usages_m2'] = Math.floor(ret['5_usages'] / Sh);

  // add prefix_ to all ret keys
  Object.keys(ret).forEach((key) => {
    ret[`${prefix}_${key}`] = ret[key];
    delete ret[key];
  });
  return ret;
}

/**
 * Retourne le type d'énergie utilisé.
 * 1 - Electricité par défaut si la donnée n'est pas définie
 * @param donneeEntree {GenerateurChauffageDE|GenerateurEcsDE}
 * @param suffix {string} Suffix à ajouter au type électricité
 * @return {string}
 */
function getTypeEnergie(donneeEntree, suffix) {
  let type_energie = enums.type_energie[donneeEntree.enum_type_energie_id || 1];

  if (type_energie === 'électricité') type_energie = `électricité ${suffix}`;

  return type_energie;
}
