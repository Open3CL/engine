/** @import { GenerateurEcsDI } from './features/dpe/domain/models/installation-ecs.model.js' */
import enums from './enums.js';
import {
  bug_for_bug_compat,
  getVolumeStockageFromDescription,
  requestInput,
  requestInputID,
  Tbase,
  tv,
  tvColumnIDs
} from './utils.js';
import {
  tv_generateur_combustion,
  updateGenerateurCombustion
} from './13.2_generateur_combustion.js';
import { conso_aux_gen } from './15_conso_aux.js';
import { scopOrCop } from './12.4_pac.js';
import getFicheTechnique from './ficheTechnique.js';
import { getChaudiereFioulDefautId } from './13.2_generateur_combustion_chaudiere.js';

/**
 * Type de générateur utilisé pour lire la table des pertes de stockage.
 * La chaudière électrique (118) est présente sur toutes les lignes de la table : le matcher
 * renverrait la première (ballon horizontal). Comme les logiciels et le moteur de référence,
 * on retient la ligne « ballon vertical autres ou inconnue » (69).
 * Tribu : Calcul_installation_ECS.cs - calcul_Rs_elec (tab_Cr_ballon_elec, type de ballon inconnu)
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - pertes de stockage des ballons électriques (tableau Cr)
 * @param {string} typeGenerateurId enum_type_generateur_ecs_id
 * @returns {string}
 */
export function typeGenerateurPertesStockage(typeGenerateurId) {
  return typeGenerateurId === '118' ? '69' : typeGenerateurId;
}

function tv_pertes_stockage(di, de, VsCollectif) {
  let vb;
  const Vs = VsCollectif ? VsCollectif : de.volume_stockage;
  if (Vs <= 100) vb = '≤ 100';
  else if (Vs <= 200) vb = '100 <   ≤ 200';
  else if (Vs <= 300) vb = '200 <   ≤ 300';
  else vb = '> 300';

  let matcher = {
    enum_type_generateur_ecs_id: typeGenerateurPertesStockage(de.enum_type_generateur_ecs_id),
    volume_ballon: vb
  };

  if (bug_for_bug_compat && de.enum_type_generateur_ecs_id === '84') {
    matcher = {
      tv_pertes_stockage_id: de.tv_pertes_stockage_id
    };

    console.error(
      `Le générateur ECS est de type '84 - "système collectif par défaut en abscence d'information : chaudière fioul pénalisante"'.
      On ne connait pas le type précis du générateur ECS permettant de récupérer les pertes de stockages. Utilisations de 
      tv_pertes_stockage_id ${de.tv_pertes_stockage_id} saisi.
      `
    );
  }

  const row = tv('pertes_stockage', matcher);
  if (row) {
    di.cr = Number(row.cr);
    de.tv_pertes_stockage_id = Number(row.tv_pertes_stockage_id);
  } else {
    console.error('!! pas de valeur forfaitaire trouvée pour cr !!');
  }
}

function tv_facteur_couverture_solaire(di, de, zc_id, th) {
  /**
   * 18.4 Facteur de couverture solaire
   * Les facteurs de couverture solaire peuvent être saisi directement quand ils sont connus et peuvent être justifiés.
   */
  if (de.fecs_saisi) {
    di.fecs = de.fecs_saisi;
    return;
  }

  const matcher = {
    enum_zone_climatique_id: zc_id,
    type_installation_solaire:
      enums.type_installation_solaire[de.enum_type_installation_solaire_id],
    type_batiment: th === 'maison' ? 'maison' : 'immeuble'
  };

  const row = tv('facteur_couverture_solaire', matcher);
  if (row) {
    di.fecs = Number(row.facteur_couverture_solaire);
    de.tv_facteur_couverture_solaire_id = Number(row.tv_facteur_couverture_solaire_id);
  } else {
    console.error('!! pas de valeur forfaitaire trouvée pour facteur_couverture_solaire !!');
  }
}

function calc_Qgw(di, de, du, ecs_de, th, dpe) {
  const type_stockage_ecs = requestInput(de, du, 'type_stockage_ecs');
  const isInstCollectif = ecs_de.enum_type_installation_id !== '1';
  const ratio = isInstCollectif ? ecs_de.ratio_virtualisation || 1 : 1;

  let Vs = requestInput(de, du, 'volume_stockage', 'float');

  const gen_ecs_elec_ids = tvColumnIDs('pertes_stockage', 'type_generateur_ecs');
  let isElectric = gen_ecs_elec_ids.includes(de.enum_type_generateur_ecs_id);

  /**
   * Application du ratio uniquement pour les installations collectives
   */
  if (isInstCollectif) {
    let fiche = getFicheTechnique(dpe, '8', 'stockage');
    if (fiche) {
      const VsFiche = Number(
        fiche.valeur.toLowerCase().substring(0, fiche.valeur.toLowerCase().indexOf('l')).trim()
      );
      if (!isNaN(VsFiche)) {
        Vs = VsFiche;
      }
    }
    if (!Vs) {
      Vs = Number.parseFloat(Vs) / ratio;
    }
  }
  // stockage
  if (type_stockage_ecs === "abscence de stockage d'ecs (production instantanée)") {
    di.Qgw = 0;
    return;
  }

  if (bug_for_bug_compat) {
    /**
     * Dans certains cas, le volume annoncé pour le ballon est proratisé à l'appartement
     * alors qu'il est d'autres fois affiché pour l'immeuble.
     * le volume étant souvent décrit dans la description, on vérifie si le volume a été proratisé
     */
    const VsFromDescription = getVolumeStockageFromDescription(ecs_de.description);

    if (VsFromDescription === Math.round(Number.parseFloat(Vs) / ratio)) {
      Vs = VsFromDescription;
    }
  }

  /**
   * Si le système ECS est inconnu -> on se base exclusivement sur le type d'énergie
   * enum_type_generateur_ecs_id = 84 - "système collectif par défaut en abscence d'information : chaudière fioul pénalisante"
   */
  if (bug_for_bug_compat && de.enum_type_generateur_ecs_id === '84') {
    isElectric = de.enum_type_energie_id === '1';
  }

  if (isElectric) {
    tv_pertes_stockage(di, de, isInstCollectif ? Vs : undefined);
    di.Qgw = ((8592 * 45) / 24) * Vs * di.cr * ratio;
    delete di.cr;
  } else {
    di.Qgw = 67662 * Vs ** 0.55;
    di.Qgw *= ratio;
  }
}

function type_generateur_ecs(di, de, du, usage_generateur) {
  let type_generateur;
  if (usage_generateur === 'ecs') {
    type_generateur = requestInputID(de, du, 'type_generateur_ecs');
  } else if (usage_generateur === 'chauffage + ecs') {
    const generateur_ecs = enums.type_generateur_ecs;
    const generateur_ch = enums.type_generateur_ch;
    const generateurs_ch_ecs = Object.keys(generateur_ecs).reduce((acc, key) => {
      const gen_ecs = generateur_ecs[key];
      if (Object.values(generateur_ch).includes(gen_ecs)) acc[key] = gen_ecs;
      return acc;
    }, {});
    type_generateur = requestInputID(
      de,
      du,
      'type_generateur_ecs',
      Object.keys(generateurs_ch_ecs)
    );
  } else {
    console.warn("!! usage_generateur n'est pas 'ecs' ou 'chauffage + ecs' !!");
  }
  return type_generateur;
}

/** Rendement de génération d'une chaudière électrique (tv rendement_generation, id 30). */
export const RG_CHAUDIERE_ELECTRIQUE = 0.97;

/**
 * Chauffe-eau gaz / GPL à production instantanée 2001-2015 (types 66 et 113) : la méthode donne
 * Pveil = 100 W, mais le moteur de référence (Tribu, Calcul_generateur.cs, Pveil1 = 0,01 kW pour
 * Pn > 10 kW comme pour Pn ≤ 10 kW) applique 10 W. Les DPE exportent alors pveilleuse = 10 (W) ou
 * 0,01 (kW). Ce cas n'est reproduit qu'en mode bug_for_bug_compat.
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §14.1.1
 * @see https://github.com/Open3CL/engine/issues/289
 */
export const PVEIL_CHAUFFE_EAU_GAZ_INSTANTANE_TRIBU = 10;
const TYPES_CHAUFFE_EAU_GAZ_INSTANTANE_2001_2015 = ['66', '113'];
const BALLONS_ELECTRIQUES_CATEGORIE_C = ['71', '143'];
const PVEILLEUSES_EXPORTEES_TRIBU = [10, 0.01];

/**
 * Indique si la puissance de veilleuse du générateur doit être ramenée à la valeur Tribu (10 W) :
 * chauffe-eau gaz / GPL instantané 2001-2015, veilleuse de la méthode (100 W) retenue, et
 * pveilleuse exportée par le DPE égale à 10 W ou 0,01 kW.
 * @param typeGenerateurId {string|number} enum_type_generateur_ecs_id
 * @param di {GenerateurEcsDI}
 * @returns {boolean}
 */
export function isPveilChauffeEauGazInstantaneTribu(typeGenerateurId, di) {
  return (
    TYPES_CHAUFFE_EAU_GAZ_INSTANTANE_2001_2015.includes(String(typeGenerateurId)) &&
    di.pveil === 100 &&
    PVEILLEUSES_EXPORTEES_TRIBU.includes(Number(di.pveilleuse))
  );
}

export function rg_chauffe_eau_gaz(di, besoin_ecs) {
  return (
    1 /
    (1 / di.rpn + 1790 * (di.qp0 / (besoin_ecs * 1000)) + 6970 * (di.pveil / (besoin_ecs * 1000)))
  );
}

export function rgrs_chaudiere(di, besoin_ecs) {
  return (
    1 /
    (1 / di.rpn +
      (1790 * di.qp0 + di.Qgw) / (besoin_ecs * 1000) +
      (6970 * 0.5 * di.pveil) / (besoin_ecs * 1000))
  );
}

export function rg_accumulateur_gaz(di, besoin_ecs) {
  return (
    1 /
    (1 / di.rpn +
      (8592 * di.qp0 + di.Qgw) / (besoin_ecs * 1000) +
      (6970 * di.pveil) / (besoin_ecs * 1000))
  );
}

/**
 * Rendements de génération + stockage possibles pour un réseau de chaleur (Tribu
 * Calcul_installation_ECS.cs l. 264-286 : 0,75 si l'équipement réseau est non isolé, sinon 0,9).
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §14.3
 */
const RGS_RESEAU_CHALEUR = [0.75, 0.9];

/**
 * Le moteur de référence choisit 0,75 ou 0,9 à partir de isolation_equipement_reseau, qui n'est pas
 * exporté dans le DPE. Le type de générateur (72 / 73) et reseau_distribution_isole ne le reflètent
 * pas toujours : les logiciels exportent 0,75 pour des types 73 et, pour les générateurs assimilés à un
 * réseau de chaleur (76, multi-bâtiment…), reseau_distribution_isole n'est qu'un proxy.
 * En bug_for_bug_compat, le rendement saisi (0,75 ou 0,9) est donc la seule source fiable.
 *
 * @param {number} rgSaisi rendement_generation_stockage exporté dans le DPE
 * @param {number} rgReseau rendement déduit par Open3CL
 * @returns {boolean} true si le rendement saisi doit remplacer le rendement déduit
 */
export function isRgsReseauChaleurSaisiRepris(rgSaisi, rgReseau) {
  return RGS_RESEAU_CHALEUR.includes(rgSaisi) && rgSaisi !== rgReseau;
}

export function rgrsReseauUrbain(de, ecs_de) {
  /**
   * Le rendement de génération d'un réseau de chaleur dépend de son caractère isolé ou non.
   * D'après la spécification 3CL-DPE, le type de RCU est porté par enum_type_generateur_ecs_id :
   *  - 72 : "Réseau de chaleur non isolé" -> 0.75
   *  - 73 : "Réseau de chaleur isolé"     -> 0.9
   */
  if (de.enum_type_generateur_ecs_id === '73') {
    return 0.9;
  }
  /**
   * Type 72 explicitement non isolé : 0.75, quel que soit reseau_distribution_isole (qui porte sur
   * le réseau de distribution ECS, pas sur l'équipement du réseau de chaleur). Moteur de référence
   * CSTB : Calcul_installation_ECS.cs, isolation_equipement_reseau = installation_non_isoles -> 0.75.
   */
  if (de.enum_type_generateur_ecs_id === '72') {
    return 0.75;
  }
  /**
   * Pour les autres générateurs assimilés à un réseau de chaleur (ex : installation
   * collective multi-bâtiment modélisée comme un réseau de chaleur), on retombe sur
   * l'indicateur reseau_distribution_isole de l'installation ECS s'il est renseigné.
   */
  if (ecs_de && ecs_de.reseau_distribution_isole === 1) {
    return 0.9;
  }
  return 0.75;
}

export default function calc_gen_ecs(dpe, gen_ecs, ecs_di, ecs_de, GV, ca_id, zc_id, th) {
  const de = gen_ecs.donnee_entree;
  const di = gen_ecs.donnee_intermediaire || {};
  const du = {};

  // Ratio de virtualisation à prendre en compte sur le rendement (17.2.1 Génération d’un DPE à l’appartement)
  de.ratio_virtualisation = ecs_de.ratio_virtualisation || 1;
  de.cle_repartition_ecs = ecs_de.cle_repartition_ecs || 1;

  const besoin_ecs = ecs_di.besoin_ecs;
  const besoin_ecs_dep = ecs_di.besoin_ecs_depensier;

  // Mise à jour du type de générateur si besoin
  updateGenerateurCombustion(dpe, de, 'ecs');

  const usage_generateur = requestInput(de, du, 'usage_generateur');
  const type_generateur_id = type_generateur_ecs(di, de, du, usage_generateur);
  const type_energie = requestInput(de, du, 'type_energie');

  const pac_ids = tvColumnIDs('scop', 'type_generateur_ecs');
  const combustion_ids = tvColumnIDs('generateur_combustion', 'type_generateur_ecs');

  let isCombustionGenerator = combustion_ids.includes(type_generateur_id);
  let isPacGenerator = pac_ids.includes(type_generateur_id);
  /**
   * enum_type_installation_id = 3 => 'installation collective multi-bâtiment : modélisée comme un réseau de chaleur'
   */
  let isReseauChaleur =
    type_energie === 'réseau de chauffage urbain' || ecs_de.enum_type_installation_id === '3';
  let isElectric = type_energie === 'électricité';

  /**
   * Pour le type de générateur ECS 84 - système collectif par défaut en abscence d'information : chaudière fioul pénalisante,
   * détection en fonction des données d'entrées du type de générateur pour calculer les rendements de l'installation
   *
   * Si présence de tv_generateur_combustion_id dans les données d'entrée alors générateur à combustion
   * Si présence de tv_scop_id dans les données d'entrée alors générateur pompe à chaleur
   */
  if (type_generateur_id === '84') {
    if (!isElectric && !isReseauChaleur) {
      if (de.tv_generateur_combustion_id) {
        const row = tv('generateur_combustion', {
          tv_generateur_combustion_id: de.tv_generateur_combustion_id
        });

        if (row) {
          const typeGenerateurEcs = row.enum_type_generateur_ecs_id?.split('|');
          // Chaudière fioul standard datant de la construction du bâtiment (§17.2.1.1)
          const chaudiereFioulDefautId = getChaudiereFioulDefautId(
            dpe,
            'ecs',
            typeGenerateurEcs?.[0]
          );

          if (chaudiereFioulDefautId && typeGenerateurEcs?.includes('84')) {
            // La chaudière fioul par défaut dépend de l'année de construction du bâtiment
            de.enum_type_generateur_ecs_id = chaudiereFioulDefautId;
          } else if (typeGenerateurEcs && typeGenerateurEcs.length) {
            // On prend par défaut le premier type de générateur pour effectuer les calculs de rendement
            de.enum_type_generateur_ecs_id = typeGenerateurEcs[0];
          }
        }

        isCombustionGenerator = true;
      } else if (de.tv_scop_id) {
        isPacGenerator = true;
      }
    }
  }

  calc_Qgw(di, de, du, ecs_de, th, dpe);

  let Iecs, Iecs_dep;

  if (isPacGenerator) {
    scopOrCop(di, de, du, zc_id, null, 'ecs');

    const cop = di.scop || di.cop;
    Iecs = 1 / cop;
    Iecs_dep = 1 / cop;
  } else if (isElectric) {
    const rd = ecs_di.rendement_distribution;
    di.rendement_stockage = 1 / (1 + (di.Qgw * rd) / (besoin_ecs * 1000));
    di.rendement_stockage_depensier = 1 / (1 + (di.Qgw * rd) / (besoin_ecs_dep * 1000));
    const type_generateur = enums.type_generateur_ecs[type_generateur_id];
    // Ballon électrique vertical catégorie C ou 3 étoiles, sans (71) ou avec (143) commande
    // intelligente : identifiants plutôt que libellé (le libellé de 71 change en DPE 2.7, #351).
    if (BALLONS_ELECTRIQUES_CATEGORIE_C.includes(String(type_generateur_id))) {
      di.rendement_stockage *= 1.08;
      di.rendement_stockage_depensier *= 1.08;
    }
    Iecs = 1 / di.rendement_stockage;
    Iecs_dep = 1 / di.rendement_stockage_depensier;
    /**
     * Chaudière électrique : rendement de génération forfaitaire Rg = 0,97 (comme en chauffage).
     * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §11.2 (rendements de génération ECS)
     */
    if (type_generateur === 'chaudière électrique') {
      di.rendement_generation = RG_CHAUDIERE_ELECTRIQUE;
      di.rendement_generation_depensier = RG_CHAUDIERE_ELECTRIQUE;
      Iecs /= RG_CHAUDIERE_ELECTRIQUE;
      Iecs_dep /= RG_CHAUDIERE_ELECTRIQUE;
    }
  } else if (isReseauChaleur) {
    if (bug_for_bug_compat) {
      if (di.rendement_generation_stockage === 0.9 && ecs_de.reseau_distribution_isole === 0) {
        ecs_de.reseau_distribution_isole = 1;
        console.warn(
          `Correction reseau_distribution_isole pour le générateur ECS (1 au lieu de 0 en fonction de la valeur de rendement_generation_stockage saisi)`
        );
      }

      if (di.rendement_generation_stockage === 0.75 && ecs_de.reseau_distribution_isole === 1) {
        console.warn(`
          La variable reseau_distribution_isole pour le générateur ECS ${de.description} n'est pas en accord avec la valeur utilisée par le DPE pour rendement_generation_stockage
        `);
      }
    }

    const rgSaisi = di.rendement_generation_stockage;
    let rgReseau = rgrsReseauUrbain(de, ecs_de);

    if (bug_for_bug_compat && isRgsReseauChaleurSaisiRepris(rgSaisi, rgReseau)) {
      console.warn(
        `Correction rendement_generation_stockage pour le générateur ECS ${de.description} (${rgSaisi} saisi au lieu de ${rgReseau})`
      );
      rgReseau = rgSaisi;
    }

    di.rendement_generation_stockage = rgReseau;
    di.rendement_generation_stockage_depensier = rgReseau;

    Iecs = 1 / di.rendement_generation_stockage;
    Iecs_dep = 1 / di.rendement_generation_stockage_depensier;
  } else if (isCombustionGenerator) {
    const ca = enums.classe_altitude[ca_id];
    const zc = enums.zone_climatique[zc_id];
    const tbase = Tbase[ca][zc.slice(0, 2)];

    const methodeSaisie = parseInt(de.enum_methode_saisie_carac_sys_id);
    // §13.2.2.4 : Pn estimée (si absente) à partir de Pecs (volume de stockage) pour les installations individuelles
    tv_generateur_combustion(dpe, di, de, 'ecs', GV, tbase, methodeSaisie, 1, {
      installationIndividuelle: String(ecs_de.enum_type_installation_id) === '1'
    });

    if (bug_for_bug_compat) {
      if (di.qp0 < 1) {
        di.qp0 *= 1000;
        console.warn(
          `Correction di.qp0 pour le générateur ECS ${de.description}. Passage de la valeur en W`
        );
      }
    }

    /**
     * La puissance de la veilleuse n'est à prendre en compte que si une veilleuse est présente.
     * Présence lue dans la fiche technique du générateur (de.presence_veilleuse, cf.
     * presenceVeilleuse()) ; à défaut, déduite de la valeur intermédiaire pveilleuse du DPE.
     * Tribu : DPE.Core/Calcul_generateur.cs, Pveil1 = 0 si Is_veilleuse != oui.
     * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §14.1
     */
    if (de.presence_veilleuse === 0 || (de.presence_veilleuse !== 1 && !di.pveilleuse)) {
      di.pveil = 0;
    }

    if (bug_for_bug_compat && isPveilChauffeEauGazInstantaneTribu(type_generateur_id, di)) {
      console.warn(
        `Correction pveil pour le générateur ECS ${de.description} : ${PVEIL_CHAUFFE_EAU_GAZ_INSTANTANE_TRIBU} W au lieu de ${di.pveil} W (moteur de référence)`
      );
      di.pveil = PVEIL_CHAUFFE_EAU_GAZ_INSTANTANE_TRIBU;
    }

    const type_generateur = enums.type_generateur_ecs[type_generateur_id];
    if (
      type_generateur.includes('chauffe-eau gaz') ||
      type_generateur.includes('chauffe-eau gpl/propane/butane')
    ) {
      di.rendement_generation = rg_chauffe_eau_gaz(di, besoin_ecs);
      di.rendement_generation_depensier = rg_chauffe_eau_gaz(di, besoin_ecs_dep);
      Iecs = 1 / di.rendement_generation;
      Iecs_dep = 1 / di.rendement_generation_depensier;
    } else if (type_generateur.includes('chaudière')) {
      if (di.Qgw === 0) {
        di.rendement_generation = rgrs_chaudiere(di, besoin_ecs);
        di.rendement_generation_depensier = rgrs_chaudiere(di, besoin_ecs_dep);
        Iecs = 1 / di.rendement_generation;
        Iecs_dep = 1 / di.rendement_generation_depensier;
      } else {
        di.rendement_generation_stockage = rgrs_chaudiere(di, besoin_ecs);
        di.rendement_generation_stockage_depensier = rgrs_chaudiere(di, besoin_ecs_dep);
        Iecs = 1 / di.rendement_generation_stockage;
        Iecs_dep = 1 / di.rendement_generation_stockage_depensier;
      }
    } else if (
      type_generateur.includes('accumulateur gaz') ||
      type_generateur.includes('accumulateur gpl/propane/butane')
    ) {
      // 14.1.3 - Accumulateur gaz
      di.qp0 = (1.5 * di.pn) / 100;

      di.rendement_generation = rg_accumulateur_gaz(di, besoin_ecs);
      di.rendement_generation_depensier = rg_accumulateur_gaz(di, besoin_ecs_dep);
      Iecs = 1 / di.rendement_generation;
      Iecs_dep = 1 / di.rendement_generation_depensier;
    } else {
      console.warn(`!! type_generateur_ecs ${type_generateur} non implémenté !!`);
    }
  } else {
    Iecs = 1;
    Iecs_dep = 1;
  }
  conso_aux_gen(di, de, 'ecs', besoin_ecs, besoin_ecs_dep);

  const rd = ecs_di.rendement_distribution;
  Iecs = Iecs / rd;
  Iecs_dep = Iecs_dep / rd;

  // Système ECS avec solaire (paragraphe 11.3 de la doc Méthode de calcul 3CL-DPE 2021)
  if (ecs_de.enum_type_installation_solaire_id) {
    tv_facteur_couverture_solaire(ecs_di, ecs_de, zc_id, th);

    di.conso_ecs = ecs_di.besoin_ecs * (1 - ecs_di.fecs) * Iecs;
    di.conso_ecs_depensier = ecs_di.besoin_ecs_depensier * (1 - ecs_di.fecs) * Iecs_dep;
  } else {
    di.conso_ecs = besoin_ecs * Iecs;
    di.conso_ecs_depensier = besoin_ecs_dep * Iecs_dep;
  }

  gen_ecs.donnee_intermediaire = di;
  gen_ecs.donnee_utilisateur = du;
}
