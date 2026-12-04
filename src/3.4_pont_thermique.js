/** @import { BaieVitree } from './features/dpe/domain/models/baie-vitree.model.js' */
/** @import { PontThermiqueDE, PontThermiqueDI } from './features/dpe/domain/models/pont-thermique.model.js' */
import enums from './enums.js';
import { isNil } from 'lodash-es';
import { tv, requestInput, cleanReference, bug_for_bug_compat } from './utils.js';

function defaultValue(type_liaison, pt_di, de) {
  if (pt_di.k === 0) {
    return 0;
  }

  const row = tv('pont_thermique', {
    tv_pont_thermique_id: de.tv_pont_thermique_id
  });

  const k = row ? row.k : pt_di.k;

  /**
   * Si la valeur décrite par tv_pont_thermique_id est différente de celle donnée en valeur intermédiaire
   * et différente de la moitié de celle-ci (prise en compte du facteur pourcentage_valeur_pont_thermique = 0.5 dans les cas où le
   * pt ne sépare pas 2 pièces du même lot) alors on prend la valeur intermédiaire saisie
   */
  if (parseFloat(pt_di.k) !== parseFloat(k) && parseFloat(pt_di.k) !== parseFloat(k) / 2) {
    console.error(
      `Incohérence pour le pont thermique ${de.description}, décrit avec tv_pont_thermique_id = ${de.tv_pont_thermique_id} mais k = ${pt_di.k}.
      tv_pont_thermique_id est ignoré, la valeur k = ${pt_di.k} est conservée`
    );

    return pourcentageValeurPontThermique(type_liaison, de, pt_di.k, pt_di);
  }

  return pourcentageValeurPontThermique(type_liaison, de, k, pt_di);
}

/**
 * Mode bug_for_bug_compat uniquement - pont thermique « menuiserie / mur »
 *
 * Certains logiciels (DPEWIN 3.1.x / 5.1.6, moteur 3cl_tribu_1.4.25.1) exportent une largeur de dormant
 * (ex : 5 cm) sur la menuiserie alors que le tv_pont_thermique_id et le k exportés pour le pont thermique
 * correspondent à la ligne d'une autre largeur de dormant (ex : 10 cm).
 * Normativement la ligne recalculée est la bonne (largeur du dormant « arrondie à la valeur la plus proche »),
 * mais pour rester fidèle au calcul certifié, on reprend la ligne exportée par le DPE si :
 * - elle ne diffère de la ligne recalculée que par la largeur du dormant
 *   (même type de liaison, isolation du mur, type de pose et présence de retour d'isolation),
 * - son k est égal au k exporté dans les données intermédiaires du pont thermique.
 *
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §3.4.5 Menuiserie / mur
 * @see https://github.com/Open3CL/engine/issues/296
 *
 * @param row {object|undefined} ligne de la table pont_thermique recalculée
 * @param tv_id_dpe {string|number|undefined} tv_pont_thermique_id exporté par le DPE
 * @param pt_di {Donnee_intermediaire} données intermédiaires exportées du pont thermique
 * @returns {object|undefined} ligne à utiliser pour le pont thermique
 */
export function ligneDpeSiSeulDormantDiffere(row, tv_id_dpe, pt_di) {
  if (!row || isNil(tv_id_dpe) || isNil(pt_di?.k)) {
    return row;
  }

  const rowDpe = tv('pont_thermique', { tv_pont_thermique_id: tv_id_dpe });

  if (
    rowDpe &&
    String(rowDpe.tv_pont_thermique_id) === String(tv_id_dpe) &&
    rowDpe.enum_type_liaison_id === row.enum_type_liaison_id &&
    rowDpe.largeur_dormant &&
    rowDpe.largeur_dormant !== row.largeur_dormant &&
    rowDpe.isolation_mur === row.isolation_mur &&
    rowDpe.type_pose === row.type_pose &&
    rowDpe.presence_retour_isolation === row.presence_retour_isolation &&
    Number(rowDpe.k) === Number(pt_di.k)
  ) {
    console.warn(
      `Pont thermique menuiserie / mur : reprise de la ligne tv_pont_thermique_id = ${tv_id_dpe} du DPE (largeur de dormant ${rowDpe.largeur_dormant} au lieu de ${row.largeur_dormant})`
    );
    return rowDpe;
  }

  return row;
}

function tv_k(pt_di, di, de, du, pc_id, logement) {
  const enveloppe = logement.enveloppe;

  const mur_list = enveloppe.mur_collection.mur || [];
  const pb_list = enveloppe.plancher_bas_collection.plancher_bas || [];
  const ph_list = enveloppe.plancher_haut_collection.plancher_haut || [];
  /** @type {BaieVitree[]} **/
  const bv_list = enveloppe.baie_vitree_collection.baie_vitree || [];
  const porte_list = enveloppe.porte_collection.porte || [];

  const type_liaison = requestInput(de, du, 'type_liaison');
  const tv_id_dpe = de.tv_pont_thermique_id;

  if (!de.reference_1) {
    console.warn(`BUG: pas de reference pour le pont thermique ${de.description}...`);
    // on trouve les references grace a la description
    const desc = de.description;
    let desc_1, desc_2;

    if (desc?.match(/(.+) \/ (.+)/)) {
      desc_1 = desc.match(/(.+) \/ (.+)/)[1];
      desc_2 = desc.match(/(.+) \/ (.+)/)[2];
    } else if (desc?.match(/(.+)-(.+)/)) {
      desc_1 = desc.match(/(.+)-(.+)/)[1];
      desc_2 = desc.match(/(.+)-(.+)/)[2];
    } else {
      di.k = defaultValue(type_liaison, pt_di, de);
      console.error(
        `BUG: description '${desc}' non reconnue pour le pont thermique. 
        La valeur de k est prise dans les données intermédiaires du DPE`
      );
      return;
    }

    let ptMur = mur_list.find(
      (mur) =>
        mur.donnee_entree.description?.includes(desc_1) ||
        mur.donnee_entree.description?.includes(desc_2)
    );
    if (ptMur) {
      de.reference_1 = ptMur.donnee_entree.reference;
    } else {
      di.k = defaultValue(type_liaison, pt_di, de);
      console.error(
        `BUG: descriptions '${desc_1}' ou '${desc_2}' du pont thermique non reconnue dans les descriptions des murs. 
        La valeur de k est prise dans les données intermédiaires du DPE`
      );
      return;
    }

    let list_2;
    switch (type_liaison) {
      case 'refend / mur':
        list_2 = null;
        break;
      case 'plancher intermédiaire lourd / mur':
        // TODO
        console.warn(`Pont thermique ${type_liaison} non supporté`);
        break;
      case 'plancher bas / mur':
      case 'plancher haut lourd / mur':
        list_2 = pb_list.concat(ph_list);
        break;
      case 'menuiserie / mur':
        list_2 = bv_list.concat(porte_list);
        break;
    }
    if (list_2) {
      ptMur = list_2.find(
        (men) =>
          men.donnee_entree.description?.includes(desc_2) ||
          men.donnee_entree.description?.includes(desc_1)
      );
      if (ptMur) {
        de.reference_2 = ptMur.donnee_entree.reference;
      } else {
        di.k = defaultValue(type_liaison, pt_di, de);
        console.error(
          `BUG: descriptions '${desc_1}' ou '${desc_2}' du pont thermique non reconnue dans '${type_liaison}'. 
          La valeur de k est prise dans les données intermédiaires du DPE`
        );
        return;
      }
    }
  }

  /**
   * Références du pont thermique nettoyées une seule fois : elles sont confrontées à toutes les
   * parois de plusieurs listes ci-dessous, et `compareReferences` les renettoyait à chaque
   * comparaison. Les affectations de `de.reference_1` / `de.reference_2` ont toutes eu lieu
   * au-dessus, dans le bloc de récupération par description.
   */
  const cleaned_reference_1 = cleanReference(de.reference_1);
  const cleaned_reference_2 = cleanReference(de.reference_2);

  let mur = mur_list.find((mur, murIndex) => {
    const cleaned_mur_reference = cleanReference(mur.donnee_entree.reference);
    if (
      cleaned_mur_reference === cleaned_reference_1 ||
      cleaned_mur_reference === cleaned_reference_2
    ) {
      return true;
    }
    if (bug_for_bug_compat) {
      /**
       * Si on ne trouve pas de mur associé au pont thermique, on vérifie si on trouve une baie vitrée associée
       * au pont thermique et si cette dernière à une reference_paroi qui correspond à un mur existant.
       */
      /** @type {BaieVitree} **/
      const bvPt = bv_list.find((bv) => bv.donnee_entree.reference === de.reference_1);
      if (bvPt && Number(bvPt.donnee_entree.reference_paroi) === murIndex) {
        console.error(
          `Aucun mur trouvé pour le pont thermique, le mur à été retrouvé en recherchant le référence du pont thermique sur les baie vitrée et la variable reference_paroi`
        );
        return true;
      }
    }
    return false;
  });

  const matcher = {
    enum_type_liaison_id: de.enum_type_liaison_id
  };

  const pc = enums.periode_construction[pc_id];

  let type_isolation_mur;

  if (mur) {
    /**
     * 3.4 Calcul des déperditions par les ponts thermiques
     * Les ponts thermiques des parois au niveau des circulations communes ne sont pas pris en compte.
     * 14 - Circulation sans ouverture directe sur l'extérieur
     * 15 - Circulation avec ouverture directe sur l'extérieur
     * 16 - Circulation avec bouche ou gaine de désenfumage ouverte en permanence
     * 17 - Hall d'entrée avec dispositif de fermeture automatique
     * 18 - Hall d'entrée sans dispositif de fermeture automatique
     * 22 - Local non déperditif ( local à usage d'habitation chauffé)
     */
    if (
      mur &&
      ['14', '15', '16', '17', '18', '22'].includes(mur.donnee_entree.enum_type_adjacence_id)
    ) {
      /**
       * Certains ponts thermiques de type 'plancher bas / mur' ou 'plancher haut lourd / mur', bien que sur des circulations doivent être pris en compte
       * Certaines configurations du logement n'étant pas définissable, on doit se baser sur les données décrites dans le DPE
       */
      if (pt_di.k === 0) {
        di.k = 0;
        return;
      }
    }

    type_isolation_mur = requestInput(mur.donnee_entree, mur.donnee_utilisateur, 'type_isolation');

    const pi = requestInput(mur.donnee_entree, mur.donnee_utilisateur, 'periode_isolation') || pc;

    if (type_isolation_mur.includes('inconnu')) {
      if (['avant 1948', '1948-1974'].includes(pi)) type_isolation_mur = 'non isolé';
      else type_isolation_mur = 'iti';
    }

    matcher.isolation_mur = `^${type_isolation_mur}$`;
  } else {
    matcher.isolation_mur = `^iti`;
  }

  switch (type_liaison) {
    case 'plancher bas / mur':
    case 'plancher haut lourd / mur': {
      const plancher_list = ph_list.concat(pb_list);
      const plancher = plancher_list.find((plancher) => {
        const cleaned = cleanReference(plancher.donnee_entree.reference);
        return cleaned === cleaned_reference_1 || cleaned === cleaned_reference_2;
      });
      if (!plancher) {
        di.k = defaultValue(type_liaison, pt_di, de);
        console.error(
          `Impossible de trouver un plancher ayant pour référence '${de.reference_1}' ou '${de.reference_2}'. 
          La valeur de k est prise dans les données intermédiaires du DPE`
        );
        return;
      }

      /**
       * 3.4 Calcul des déperditions par les ponts thermiques (issue #212)
       * « Les ponts thermiques des parois au niveau des circulations communes ne sont pas pris en compte. »
       * La règle porte sur les parois : elle s'applique au plancher de la liaison comme au mur.
       * 14 à 18 - Circulations communes / halls d'entrée
       * 22 - Local non déperditif (local à usage d'habitation chauffé)
       *
       * Ambiguïté : la méthode ne tranche pas explicitement le cas du plancher en adjacence 22 et les moteurs
       * certifiés divergent (3cl-2024.6.1.0 exporte k = 0, Tribu 1.4.25.1 et BBS 2024.6.1.0 conservent la
       * valeur forfaitaire sur les « planchers mitoyens »). Comme pour le mur ci-dessus, on s'appuie sur la
       * valeur du DPE : k = 0 si le DPE a retenu k = 0, sinon la valeur forfaitaire est recalculée.
       */
      if (
        ['14', '15', '16', '17', '18', '22'].includes(
          String(plancher.donnee_entree.enum_type_adjacence_id)
        ) &&
        pt_di.k === 0
      ) {
        di.k = 0;
        return;
      }

      /**
       * 3.4.3 Plancher haut / mur
       * Les ponts thermiques des planchers haut en structure légère sont négligés.
       * type_plancher_haut
       * enum_type_plancher_haut_id
       * 9 - Plafond bois sur solives bois
       * 10 - Plafond bois sous solives bois
       *
       * enum_materiaux_structure_mur_id
       * 5 - Murs en pan de bois sans remplissage tout venant
       * 6 - Murs en pan de bois avec remplissage tout venant
       * 7 - Murs bois (rondin)
       * 16 - Béton cellulaire avant 2013
       * 18 - Murs en ossature bois avec isolant en remplissage ≥ 2006
       * 24 - Murs en ossature bois avec isolant en remplissage 2001-2005
       * 25 - Murs en ossature bois sans remplissage
       * 26 - Murs en ossature bois avec isolant en remplissage <2001
       * 27 - Murs en ossature bois avec remplissage tout venant
       */
      if (
        mur &&
        type_liaison === 'plancher haut lourd / mur' &&
        ([9, 10].includes(parseInt(plancher.donnee_entree.enum_type_plancher_haut_id)) ||
          [5, 6, 7, 16, 18, 24, 25, 26, 27].includes(
            parseInt(mur.donnee_entree.enum_materiaux_structure_mur_id)
          ))
      ) {
        di.k = 0;
        return;
      }

      /**
       * 3.4.1 Mur Plancher bas / mur
       * Seuls les murs et planchers bas constitués d’un matériau lourd (béton, brique, …) sont considérés ici. Pour les autres
       * cas ce pont thermique est pris nul.
       * enum_type_plancher_bas_id
       * 4 - Plancher entre solives bois avec ou sans remplissage
       * 10 - Plancher bois sur solives bois
       *
       * enum_materiaux_structure_mur_id
       * 5 - Murs en pan de bois sans remplissage tout venant
       * 6 - Murs en pan de bois avec remplissage tout venant
       * 7 - Murs bois (rondin)
       * 16 - Béton cellulaire avant 2013
       * 18 - Murs en ossature bois avec isolant en remplissage ≥ 2006
       * 24 - Murs en ossature bois avec isolant en remplissage 2001-2005
       * 25 - Murs en ossature bois sans remplissage
       * 26 - Murs en ossature bois avec isolant en remplissage <2001
       * 27 - Murs en ossature bois avec remplissage tout venant
       */
      if (
        mur &&
        type_liaison === 'plancher bas / mur' &&
        ([4, 10].includes(parseInt(plancher.donnee_entree.enum_type_plancher_bas_id)) ||
          [5, 6, 7, 16, 18, 24, 25, 26, 27].includes(
            parseInt(mur.donnee_entree.enum_materiaux_structure_mur_id)
          ))
      ) {
        di.k = 0;
        return;
      }

      const isolation_plancher = requestInput(
        plancher.donnee_entree,
        plancher.donnee_utilisateur,
        'type_isolation'
      );
      matcher.isolation_plancher = `^${isolation_plancher}$`;
      if (isolation_plancher === 'inconnu') {
        const type_adjacence_plancher = requestInput(
          plancher.donnee_entree,
          plancher.donnee_utilisateur,
          'type_adjacence'
        );

        const pi =
          requestInput(plancher.donnee_entree, plancher.donnee_utilisateur, 'periode_isolation') ||
          pc;

        let cutoff;
        if (type_adjacence_plancher === 'terre-plein') {
          cutoff = ['avant 1948', '1948-1974', '1975-1977', '1978-1982', '1983-1988', '1989-2000'];
        } else cutoff = ['avant 1948', '1948-1974'];

        if (cutoff.includes(pi)) matcher.isolation_plancher = 'non isolé';
        else matcher.isolation_plancher = '^ite$';
      } else if (isolation_plancher === "isolé mais type d'isolation inconnu") {
        matcher.isolation_plancher = '^ite$';
      }
      break;
    }
    case 'plancher intermédiaire lourd / mur':
      // TODO
      console.warn(`Pont thermique ${type_liaison} non supporté`);
      break;
    case 'refend / mur':
      break;
    case 'menuiserie / mur': {
      /**
       * 3.4.5 Menuiserie / mur
       * Les ponts thermiques avec les parois en structure bois (ossature bois, rondin de bois, pans de bois) sont négligés.
       * enum_materiaux_structure_mur_id
       * 5 - Murs en pan de bois sans remplissage tout venant
       * 6 - Murs en pan de bois avec remplissage tout venant
       * 7 - Murs bois (rondin)
       * 18 - Murs en ossature bois avec isolant en remplissage ≥ 2006
       * 24 - Murs en ossature bois avec isolant en remplissage 2001-2005
       * 25 - Murs en ossature bois sans remplissage
       * 26 - Murs en ossature bois avec isolant en remplissage <2001
       * 27 - Murs en ossature bois avec remplissage tout venant
       */
      if (
        mur &&
        ['5', '6', '7', '18', '24', '25', '26', '27'].includes(
          mur.donnee_entree.enum_materiaux_structure_mur_id
        )
      ) {
        di.k = 0;
        return;
      }

      // Si isolation ITR, k = 0.2, pas besoin des informations de la fenêtre
      if (type_isolation_mur === 'itr') {
        break;
      }

      const menuiserie_list = bv_list.concat(porte_list);
      const menuiserie = menuiserie_list.find((men) => {
        const cleaned = cleanReference(men.donnee_entree.reference);
        return cleaned === cleaned_reference_1 || cleaned === cleaned_reference_2;
      });
      if (!menuiserie) {
        di.k = defaultValue(type_liaison, pt_di, de);
        console.error(
          `Impossible de trouver une menuiserie ayant pour référence '${de.reference_1}' ou '${de.reference_2}'. 
          La valeur de k est prise dans les données intermédiaires du DPE`
        );
        return;
      }
      const mde = menuiserie.donnee_entree;
      const mdu = menuiserie.donnee_utilisateur;

      let type_pose = requestInput(mde, mdu, 'type_pose');

      /**
       * Si le type de pose n'est pas connu, on va récupérer l'information grâce à tv_pont_thermique_id
       */
      if (!type_pose) {
        if (bug_for_bug_compat) {
          const tvPontThermique = tv('pont_thermique', {
            tv_pont_thermique_id: de.tv_pont_thermique_id
          });

          console.error(
            `La menuiserie '${mde.description}' n'a pas de type de pose. Récupération de celui-ci à partir de tv_pont_thermique_id`
          );

          if (tvPontThermique) {
            type_pose = tvPontThermique.type_pose;
          } else {
            type_pose = 'tunnel';
          }
        } else {
          type_pose = 'tunnel';
        }
      }

      if (type_pose.includes('sans objet')) {
        type_pose = 'tunnel';
      }

      matcher.type_pose = type_pose;
      matcher.presence_retour_isolation = requestInput(
        mde,
        mdu,
        'presence_retour_isolation',
        'bool'
      );

      matcher.largeur_dormant = requestInput(mde, mdu, 'largeur_dormant', 'float');
    }
  }

  let row = tv('pont_thermique', matcher);

  if (bug_for_bug_compat && type_liaison === 'menuiserie / mur') {
    row = ligneDpeSiSeulDormantDiffere(row, tv_id_dpe, pt_di);
  }

  if (row) {
    di.k = Number(row.k);
    de.tv_pont_thermique_id = Number(row.tv_pont_thermique_id);

    pourcentageValeurPontThermique(type_liaison, de, di, pt_di);
  } else {
    console.error('!! pas de valeur forfaitaire trouvée pour pont_thermique (k) !!');
  }
}

/**
 * Calcul du facteur de prise en compte du pont thermique
 *
 * 3.4.4 Refend / mur
 * Lorsque le refend ne sépare pas deux volumes du même lot faisant l’objet du DPE, il faut prendre en compte dans les
 * calculs seulement la moitié de la valeur tabulée ci-dessus.
 *
 * 3.4.2 Plancher intermédiaire / mur
 * Lorsque le plancher intermédiaire ne sépare pas deux niveaux du lot faisant l’objet du DPE, il faut prendre en compte
 * dans les calculs seulement la moitié de la valeur tabulée ci-dessus
 *
 * Par défaut on prend 0.5 si la valeur n'est pas spécifiée, qu'il n'y a qu'un seul étage au logement.
 * Si la valeur k calculée est égale au à celle spécifiée, le facteur est déjà pris en compte
 *
 * @param type_liaison {string} type de liaison du pont thermique en cours d'étude
 * @param de {PontThermiqueDE} données d'entrée du pont thermique en cours d'étude
 * @param k {string} valeur calculée pour k
 * @param pt_di {PontThermiqueDI} données intermédiaires du pont thermique en cours d'étude
 */
function pourcentageValeurPontThermique(type_liaison, de, k, pt_di) {
  if (
    !de.pourcentage_valeur_pont_thermique &&
    (type_liaison === 'refend / mur' || type_liaison === 'plancher intermédiaire lourd / mur') &&
    (parseFloat(k) !== parseFloat(pt_di.k) || pt_di.k > 1)
  ) {
    de.pourcentage_valeur_pont_thermique = 0.5;
    console.warn(
      `Le pont thermique ${de.description} n'a aucune valeur pour pourcentage_valeur_pont_thermique.
      Le bien n'ayant qu'un seul étage, on prend 0.5 dans la suite du calcul car ce pont thermique ne sépare pas deux niveaux du lot`
    );
  }

  return k;
}

export default function calc_pont_thermique(pt, pc_id, logement) {
  const de = pt.donnee_entree;
  const di = {};
  const du = {};

  const methode_saisie_pont_thermique = parseInt(de.enum_methode_saisie_pont_thermique_id);

  /**
   * Si la valeur de k est directement saisie, prendre cette valeur
   * enum_methode_saisie_pont_thermique_id
   * 1 - valeur forfaitaire
   * 2 - valeur justifiée saisie à partir des documents justificatifs autorisés
   * 3 - saisie direct k depuis rset/rsee( etude rt2012/re2020)
   */
  if (methode_saisie_pont_thermique === 1) {
    tv_k(pt.donnee_intermediaire, di, de, du, pc_id, logement);
  } else if (methode_saisie_pont_thermique === 2 || methode_saisie_pont_thermique === 3) {
    if (!isNil(de.k_saisi)) {
      di.k = de.k_saisi;
    } else {
      console.error(
        `Aucune valeur de k_saisi pour le pont thermique '${pt.donnee_entree.reference}' alors que la donnée est saisie`
      );
    }
  } else {
    console.error('methode_saisie_pont_thermique non reconnu:' + methode_saisie_pont_thermique);
  }

  pt.donnee_utilisateur = du;
  pt.donnee_intermediaire = di;
}
