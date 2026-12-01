/** @import { GenerateurChauffageDE, GenerateurChauffageDI } from './features/dpe/domain/models/installation-chauffage.model.js' */
/** @import { GenerateurEcsDE, GenerateurEcsDI } from './features/dpe/domain/models/installation-ecs.model.js' */
import { requestInputID, tv } from './utils.js';

/**
 * Émetteurs rattachés à la ligne « Planchers / Plafonds » de la table `scop` uniquement à partir
 * du DPE 2.7 (ventilo-convecteurs à eau 46 à 49, murs chauffants 41). Avant, la méthode (§12.4.2,
 * arrêté du 31/03/2021 consolidé au 01/10/2025) ne distingue que « Planchers / Plafonds »
 * (émetteurs 11 à 18) et « Autres » : ces émetteurs relèvent donc de la ligne « autre » (#351).
 */
export const EMETTEURS_PLANCHERS_PLAFONDS_A_PARTIR_DPE_2_7 = ['41', '46', '47', '48', '49'];

/**
 * La table `scop` de l'observatoire DPE 2.7 (effet au 01/01/2027) s'applique-t-elle au DPE ?
 * Critère : `enum_version_id` ≥ 2.7 ; à défaut de version, date d'établissement ≥ 01/01/2027 ;
 * à défaut des deux, la table courante s'applique.
 * @param administratif {{enum_version_id?: string, date_etablissement_dpe?: string}|undefined}
 * @return {boolean}
 */
export function isTableScopDpe27Applicable(administratif) {
  const version = parseFloat(administratif?.enum_version_id);
  if (!isNaN(version)) return version >= 2.7;
  const date = administratif?.date_etablissement_dpe;
  if (date) return String(date) >= '2027-01-01';
  return true;
}

/**
 * Calcul ou récupération des paramètres scop ou cop
 * @param di {GenerateurChauffageDI|GenerateurEcsDI}
 * @param de {GenerateurChauffageDE|GenerateurEcsDE}
 * @param du {Object}
 * @param zc_id {string}
 * @param ed_id {string|null}
 * @param type {'ecs'|'ch'}
 * @param tableScopDpe27 {boolean} règles de la table scop DPE 2.7 applicables (cf. isTableScopDpe27Applicable)
 */
export function scopOrCop(di, de, du, zc_id, ed_id, type, tableScopDpe27 = true) {
  /**
   * Si la méthode de saisie n'est pas "Valeur forfaitaire" mais "caractéristiques saisies"
   * Documentation 3CL : "Pour les installations récentes ou recommandées, les caractéristiques réelles présentées sur les bases
   * de données professionnelles peuvent être utilisées."
   *
   * 6 - caractéristiques saisies à partir de la plaque signalétique ou d'une documentation technique du système thermodynamique : scop/cop/eer
   */
  if (de.enum_methode_saisie_carac_sys_id === '6') {
    di.rg = di.scop || di.cop;
    di.rg_dep = di.scop || di.cop;
  } else {
    tv_scop(di, de, du, zc_id, ed_id, type, tableScopDpe27);
  }
}

function tv_scop(di, de, du, zc_id, ed_id, type, tableScopDpe27) {
  const matcher = {
    enum_zone_climatique_id: zc_id
  };
  matcher[`enum_type_generateur_${type}_id`] = requestInputID(de, du, `type_generateur_${type}`);
  if (
    ed_id &&
    !tableScopDpe27 &&
    EMETTEURS_PLANCHERS_PLAFONDS_A_PARTIR_DPE_2_7.includes(String(ed_id))
  ) {
    // DPE < 2.7 : ventilo-convecteurs / murs chauffants => ligne « autre » (§12.4.2)
    matcher.type_emetteur = '^autre$';
  } else if (ed_id) matcher.enum_type_emission_distribution_id = ed_id;
  const row = tv('scop', matcher);
  if (row) {
    const scop = row.scop_ou_cop;
    di[scop] = Number(row.scop);

    if (de.tv_scop_id && de.tv_scop_id !== Number(row.tv_scop_id)) {
      console.error(`
        Le paramètre ${scop} utilisé par le DPE est erroné. 
        Utilisation de tv_scop_id = ${de.tv_scop_id} alors que devrait être utilisé tv_scop_id = ${row.tv_scop_id} (utilisé dans la suite du calcul) 
      `);
    }

    de.tv_scop_id = Number(row.tv_scop_id);

    // for Ich
    di.rg = di[scop];
    di.rg_dep = di[scop];
  } else {
    console.error('!! pas de valeur forfaitaire trouvée pour scop !!');
  }
}
