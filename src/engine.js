/** @import { FullDpe } from './features/dpe/domain/models/dpe.model.js' */
import enums from './enums.js';
import calc_deperdition from './3_deperdition.js';
import calc_apport_et_besoin from './apport_et_besoin.js';
import calc_clim from './10_clim.js';
import calc_ecs from './11_ecs.js';
import { conso_aux_distribution_ecs } from './15_conso_aux.js';
import calc_besoin_ch from './9_besoin_ch.js';
import calc_chauffage, { tauxChargeForGenerator } from './9_chauffage.js';
import calc_confort_ete from './2021_04_13_confort_ete.js';
import calc_qualite_isolation from './2021_04_13_qualite_isolation.js';
import calc_conso, {
  classe_bilan_dpe,
  classe_emission_ges,
  coef_ep,
  coef_ep_1_9,
  coef_ep_2_3,
  COEFF_EP_1_9,
  COEFF_EP_2_3,
  seuils_classe_dpe,
  seuils_classe_ges
} from './conso.js';
import {
  add_references,
  bug_for_bug_compat,
  compat_for_corpus_analysis,
  collectionCanBeEmpty,
  containsAnySubstring,
  isEffetJoule,
  set_bug_for_bug_compat,
  set_compat_for_corpus_analysis,
  use_enum_as_string,
  useEnumAsString,
  xmlParser
} from './utils.js';
import { Inertie } from './7_inertie.js';
import getFicheTechnique from './ficheTechnique.js';
import { ProductionENR, ratioProrataPvLogement } from './16.2_production_enr.js';
import DpeSanitizerService from './dpe-sanitizer.service.js';
import { reconstituerRdimDpeGenereImmeuble } from './17.2_rdim_dpe_genere_immeuble.js';
import { prorataChauffageTertiaire } from './17.4_prorata_tertiaire_immeuble.js';
import {
  reconstituerRdimEcsIndividuelleUnique,
  reconstituerRdimEcsIndividuellesMultiples
} from './11_rdim_ecs_individuelle_unique.js';

const LIB_VERSION = 'OPEN3CL_VERSION';

const dpeSanitizerService = new DpeSanitizerService();

function calc_th(map_id) {
  const map = enums.methode_application_dpe_log[map_id];
  if (map.includes('maison')) return 'maison';
  else if (map.includes('appartement')) return 'appartement';
  else if (map.includes('immeuble')) return 'immeuble';
  console.error(`Methode application DPE inconnue ${map_id} ${map}`);
  return null;
}

const inertie = new Inertie();
const productionENR = new ProductionENR();

export function getVersion() {
  return LIB_VERSION;
}

/**
 * Run the engine with a full dpe xml content
 * @param dpeXmlContent {string} A full dpe xml content
 * @param options {{sanitize?: boolean, compat_for_corpus_analysis?: boolean}?} voir `calcul_3cl`
 * @return {FullDpe}
 */
export function calcul_3cl_xml(dpeXmlContent, options) {
  /** @type {{dpe: FullDpe}} **/
  const xmlDpe = xmlParser.parse(dpeXmlContent);
  return calcul_3cl(xmlDpe.dpe, options);
}

/**
 * Run the engine with a javascript plain object dpe
 * @param inputDpe {FullDpe} A full plain object dpe
 * @param options {{sanitize?: boolean, compat_for_corpus_analysis?: boolean}?}
 * - `sanitize` (défaut `true` si `options` est absent) : nettoyage du DPE d'entrée ;
 * - `compat_for_corpus_analysis` (défaut `false`) : reprend les valeurs choisies par le logiciel de
 *   saisie qui contredisent les données d'entrée (ligne q4pa_conv, issues #312 et #294), pour
 *   reproduire les DPE du corpus ADEME. À réserver à l'analyse de corpus : jamais pour le contrôle
 *   d'un DPE ni pour les scénarios de travaux.
 * @return {FullDpe}
 */
export function calcul_3cl(inputDpe, options) {
  set_bug_for_bug_compat();
  if (!options) options = { sanitize: true };
  set_compat_for_corpus_analysis(options.compat_for_corpus_analysis === true);
  let dpe;
  if (options.sanitize) {
    dpe = dpeSanitizerService.execute(inputDpe);
  } else {
    dpe = inputDpe;
    if (use_enum_as_string) {
      useEnumAsString(inputDpe);
    }
  }
  const modele = enums.modele_dpe[dpe.administratif.enum_modele_dpe_id];
  const dateDpe = dpe.administratif.date_etablissement_dpe;
  const versionLogiciel = dpe.administratif.diagnostiqueur?.version_logiciel;
  if (modele !== 'dpe 3cl 2021 méthode logement') {
    console.error('Moteur dpe non implémenté pour le modèle: ' + modele);
    return null;
  }
  const logement = dpe.logement;

  const cg = logement.caracteristique_generale;
  const map_id = cg.enum_methode_application_dpe_log_id;
  const dpeGenereImmeuble = ['10', '11', '12', '13', '33', '34', '38', '39', '40'].includes(map_id);
  const th = calc_th(map_id);

  if (logement.enveloppe === undefined) {
    console.warn('vide: logement.enveloppe');
    return null;
  } else if (!logement.enveloppe.mur_collection) {
    console.warn('vide: logement.enveloppe.mur_collection');
    return null;
  } else if (
    !logement.enveloppe.plancher_haut_collection ||
    !logement.enveloppe.plancher_haut_collection.plancher_haut.length
  ) {
    /**
     * Vérification si le plancher haut est considéré comme non déperditif et peut donc être vide
     * - Pas de pont thermique ou pas de pont thermique de type murs / plancher haut
     * (enum_type_liaison_id === 1 : liaison 'plancher haut / mur').
     * - Déperdition plancher_haut === 0 (donne probablement sur un autre local chauffé)
     */
    if (collectionCanBeEmpty(logement, 'plancher_haut', 3)) {
      logement.enveloppe.plancher_haut_collection = {
        plancher_haut: []
      };
    } else {
      console.error('plancher_bas_collection should not be empty');
      return null;
    }
  } else if (
    !logement.enveloppe.plancher_bas_collection ||
    !logement.enveloppe.plancher_bas_collection.plancher_bas.length
  ) {
    /**
     * Vérification si le plancher bas est considéré comme non déperditif et peut donc être vide
     * - Pas de pont thermique ou pas de pont thermique de type murs / plancher bas
     * (enum_type_liaison_id === 1 : liaison 'plancher bas / mur').
     * - Déperdition plancher_bas === 0 (donne probablement sur un autre local chauffé)
     */
    if (collectionCanBeEmpty(logement, 'plancher_bas', 1)) {
      logement.enveloppe.plancher_bas_collection = {
        plancher_bas: []
      };
    } else {
      console.error('plancher_bas_collection should not be empty');
      return null;
    }
  }

  add_references(logement.enveloppe);

  dpe.administratif.diagnostiqueur = { version_moteur_calcul: `Open3CL ${getVersion()}` };
  const env = logement.enveloppe;
  let Sh;
  let ShChauffageAndEcs;
  // TODO requestInput Sh
  if (th === 'maison' || th === 'appartement') Sh = cg.surface_habitable_logement;
  else if (th === 'immeuble') Sh = cg.surface_habitable_immeuble;

  /**
   * Certains DPE appartement sont générés à partir des données du DPE immeuble, la surface à prendre en compte est
   * celle de l'immeuble pour les besoins ECS
   * 10 - dpe appartement généré à partir des données DPE immeuble chauffage individuel ecs individuel
   * 11 - dpe appartement généré à partir des données DPE immeuble chauffage collectif ecs individuel
   * 12 - dpe appartement généré à partir des données DPE immeuble chauffage individuel ecs collectif
   * 13 - dpe appartement généré à partir des données DPE immeuble chauffage collectif ecs collectif
   * 15 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage collectif ecs collectif
   * 16 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage individuel ecs collectif
   * 19 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage collectif ecs collectif
   * 20 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage individuel ecs collectif
   * 22 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage individuel ecs individuel
   * 23 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage collectif ecs individuel
   * 24 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage collectif ecs individuel
   * 25 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage individuel ecs individuel
   * 33 - dpe appartement généré à partir des données DPE immeuble chauffage mixte (collectif-individuel) ecs individuel
   * 34 - dpe appartement généré à partir des données DPE immeuble chauffage mixte (collectif-individuel) ecs collectif
   * 38 - dpe appartement généré à partir des données DPE immeuble chauffage mixte (collectif-individuel) ecs mixte (collectif-individuel)
   * 39 - dpe appartement généré à partir des données DPE immeuble chauffage individuel ecs mixte (collectif-individuel)
   * 40 - dpe appartement généré à partir des données DPE immeuble chauffage collectif ecs mixte (collectif-individuel)
   */
  if (
    [
      '10',
      '11',
      '12',
      '13',
      '15',
      '16',
      '19',
      '20',
      '22',
      '23',
      '24',
      '25',
      '33',
      '34',
      '38',
      '39',
      '40'
    ].includes(map_id)
  ) {
    ShChauffageAndEcs = cg.surface_habitable_immeuble;
  } else {
    ShChauffageAndEcs = Sh;
  }

  const zc_id = logement.meteo.enum_zone_climatique_id;
  const ca_id = logement.meteo.enum_classe_altitude_id;

  const instal_ch = logement.installation_chauffage_collection.installation_chauffage;
  const bv_list = env.baie_vitree_collection.baie_vitree;

  bv_list.forEach((baieVitree) => {
    const donneeEntree = baieVitree.donnee_entree;

    // Si pas d'information sur la présence de joint => vérification dans les fiches techniques
    if (donneeEntree.presence_joint === undefined) {
      const orientation = enums.orientation[donneeEntree.enum_orientation_id];
      const typeVitrage = enums.type_vitrage[donneeEntree.enum_type_vitrage_id];
      const typeBaie = enums.type_baie[donneeEntree.enum_type_baie_id];
      const typeMateriauxMenuiserie =
        enums.type_materiaux_menuiserie[donneeEntree.enum_type_materiaux_menuiserie_id];

      const ficheTechnique = getFicheTechnique(dpe, '4', 'joint', [
        orientation,
        typeVitrage,
        typeBaie,
        typeMateriauxMenuiserie
      ]);

      if (ficheTechnique) {
        if (ficheTechnique.valeur.toLowerCase() === 'oui') {
          donneeEntree.presence_joint = 1;
        } else if (ficheTechnique.valeur.toLowerCase() === 'non') {
          donneeEntree.presence_joint = 0;
        } else {
          console.warn(`
            La valeur de la sous-fiche technique pour la présence de joint de la baie vitrée ${baieVitree.donnee_entree.description} est inconnue
          `);
        }
      }
    }
  });

  /**
   * 4 - Calcul des déperditions par renouvellement d’air
   * Les valeurs des coefficients de protection E et F sont différents si plusieurs façades sont exposées ou non
   */
  const ficheTechniqueFacadesExposees = getFicheTechnique(dpe, '10', 'exposées');
  const ficheTechniqueVentilationPost2012 = getFicheTechnique(
    dpe,
    '10',
    'après 2012',
    [],
    'valeur'
  );

  logement.ventilation_collection.ventilation.forEach((ventilation) => {
    ventilation.donnee_entree.ficheTechniqueFacadesExposees = ficheTechniqueFacadesExposees;
    ventilation.donnee_entree.ficheTechniqueVentilationPost2012 = ficheTechniqueVentilationPost2012;
  });

  const deperdition = calc_deperdition(
    cg,
    zc_id,
    th,
    isEffetJoule(instal_ch),
    dpe,
    ShChauffageAndEcs
  );
  const GV = deperdition.deperdition_enveloppe;

  const calculatedInertie = inertie.calculateInertie(env);

  if (calculatedInertie.enum_classe_inertie_id !== env.inertie.enum_classe_inertie_id) {
    console.error(
      `La classe d'inertie du DPE ${env.inertie.enum_classe_inertie_id} est différente 
      de la classe d'inertie calculée ${calculatedInertie.enum_classe_inertie_id}`
    );
  }

  const inertie_id = env.inertie.enum_classe_inertie_id;

  /**
   * Inertie ID
   * 1 - Très lourde
   * 2 - Lourde
   * 3 - Moyenne
   * 4 - Légère
   *
   * Cf. issue #149 : l'utilisation de la variable batiment_materiaux_anciens
   * n'est plus conditionnée par la classe d'inertie ni par le type de logement
   * (maison ou appartement). On considère le bâtiment comme à inertie lourde
   * dès lors que la variable batiment_materiaux_anciens vaut 1.
   */
  const ilpa = logement.meteo.batiment_materiaux_anciens === 1 ? '1' : '0';

  const ecs = logement.installation_ecs_collection.installation_ecs || [];
  /**
   * Immeuble avec une installation ECS individuelle unique décrite pour un logement type
   * (Sh_ecs × nombre_logement ≈ SH, sans rdim) : rdim = nombre_logement.
   * @see https://github.com/Open3CL/engine/issues/288
   */
  reconstituerRdimEcsIndividuelleUnique(th, ecs, cg.surface_habitable_immeuble);
  /**
   * Immeuble avec plusieurs installations ECS individuelles décrites chacune pour un logement type
   * (Σ Sh_i × nombre_logement_i ≈ SH, sans rdim) : rdim_i = nombre_logement_i.
   */
  reconstituerRdimEcsIndividuellesMultiples(th, ecs, cg.surface_habitable_immeuble);
  const Nb_lgt = cg.nombre_appartement || 1;

  /**
   * DPE appartement généré depuis un DPE immeuble : installation individuelle décrite sur la surface
   * de l'immeuble avec un rdim exporté à 1 → reconstitution du rdim implicite, calcul à l'échelle de
   * l'immeuble puis application de la clé de répartition (§ 17.2.2.2.2).
   * @see https://github.com/Open3CL/engine/issues/287
   */
  const rdimReconstitue =
    bug_for_bug_compat && dpeGenereImmeuble
      ? reconstituerRdimDpeGenereImmeuble(cg, instal_ch, ecs)
      : { ch: false, ecs: false };
  // Type de bâtiment pour le besoin / l'ECS (thCalc) et pour le taux de charge (thCh)
  const thCalc = rdimReconstitue.ecs ? 'immeuble' : th;
  const thCh = rdimReconstitue.ch ? 'immeuble' : th;
  const hsp = cg.hsp;
  const clim = logement.climatisation_collection.climatisation || [];
  let apport_et_besoin = calc_apport_et_besoin(
    logement,
    th,
    ecs,
    clim,
    ShChauffageAndEcs,
    Nb_lgt,
    GV,
    ilpa,
    ca_id,
    zc_id
  );

  const bfr = apport_et_besoin.besoin_fr;
  const bfr_dep = apport_et_besoin.besoin_fr_depensier;
  /**
   * DPE appartement généré à partir de l'immeuble : besoin et conso de froid calculés à l'échelle de
   * l'installation (immeuble), puis ramenés au logement au prorata Sh_logement / SH_immeuble, comme le
   * chauffage et l'ECS (Tribu `Calcul_installation_froid.cs` l.62-64, `Calcul_batiment.cs`
   * l.1114-1138).
   * @see https://github.com/Open3CL/engine/issues/303
   */
  const prorataFroid =
    dpeGenereImmeuble && Number(ShChauffageAndEcs) > Number(Sh) && Number(Sh) > 0
      ? Number(Sh) / Number(ShChauffageAndEcs)
      : 1;
  clim.forEach((clim) => calc_clim(clim, bfr, bfr_dep, zc_id, ShChauffageAndEcs, prorataFroid));

  /**
   * La consommation ECS est obtenu pour certains types de DPE par virtualisation des générateurs collectifs en générateurs individuels virtuels
   * 4 - dpe appartement individuel chauffage individuel ecs collectif
   * 5 - dpe appartement individuel chauffage collectif ecs collectif
   * 32 - dpe appartement individuel chauffage mixte (collectif-individuel) ecs collectif
   * 35 - dpe appartement individuel chauffage mixte (collectif-individuel) ecs mixte (collectif-individuel)
   * 36 - dpe appartement individuel chauffage individuel ecs mixte (collectif-individuel)
   * 37 - dpe appartement individuel chauffage collectif ecs mixte (collectif-individuel)
   */
  const virtualisationECS = ['4', '5', '32', '35', '36', '37'].includes(map_id);

  let becs = apport_et_besoin.besoin_ecs;
  let becs_dep = apport_et_besoin.besoin_ecs_depensier;
  let isImmeubleSystemEcsIndividuels = false;
  let isImmeubleMultiEcs = false;

  /**
   * 11.4 Plusieurs systèmes d’ECS (limité à 2 systèmes différents par logement)
   * Les besoins en ECS pour chaque générateur sont / 2
   *
   * Immeuble avec plusieurs installations ECS (collectives ou mixtes) : le besoin est réparti
   * au prorata de la surface habitable desservie par chaque installation (Sh_ecs / Sh immeuble),
   * sans normalisation ni plafonnement (cf. calc_ecs).
   * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §11.4
   * @see Guide Tribu TE-211208 p. 24 ; Moteur_DPE.dll Calcul_batiment.Calcul_Cecs()
   */
  if (ecs.length > 1) {
    // Immeuble avec différents systèmes individuels
    isImmeubleSystemEcsIndividuels =
      thCalc === 'immeuble' && ecs.every((e) => e.donnee_entree.enum_type_installation_id === '1');

    if (thCalc === 'immeuble' && !isImmeubleSystemEcsIndividuels) {
      isImmeubleMultiEcs =
        Number(cg.surface_habitable_immeuble) > 0 &&
        ecs.every((e) => Number(e.donnee_entree.surface_habitable) > 0);

      if (!isImmeubleMultiEcs) {
        console.warn(
          `Immeuble avec plusieurs installations ECS : surface habitable de l'immeuble ou d'une installation ECS absente ou nulle.
          Repli sur la division du besoin ECS par 2 (§11.4).`
        );
      }
    }

    if (!isImmeubleSystemEcsIndividuels && !isImmeubleMultiEcs) {
      becs /= 2;
      becs_dep /= 2;
    }
  }

  ecs.forEach((ecs) => {
    if (bug_for_bug_compat) {
      /**
       * Réalignement si besoin de la variable position_volume_chauffe
       * Si une fiche technique pour cette variable est présente, elle est prise en compte
       * Les valeurs de position_volume_chauffe n'étant pas toujours utilisées de la même manière
       * dans tous les DPEs (parfois 0 = 'Oui', d'autres 0 = 'Non')
       */
      ecs.generateur_ecs_collection.generateur_ecs.forEach((generateur) => {
        if (generateur.donnee_entree.description) {
          const ficheProductionVolumeHabitable = getFicheTechnique(
            dpe,
            '8',
            'hors volume habitable',
            [generateur.donnee_entree.description]
          );

          if (ficheProductionVolumeHabitable) {
            const pvcFicheTechnique = containsAnySubstring(ficheProductionVolumeHabitable.valeur, [
              'hors volume habitable',
              'oui'
            ])
              ? 0
              : 1;

            if (generateur.donnee_entree.position_volume_chauffe !== pvcFicheTechnique) {
              console.error(
                `La valeur de la variable position_volume_chauffe pour le générateur ECS ${generateur.donnee_entree.description} 
                ne correspond pas à celle présente dans la fiche technique "${ficheProductionVolumeHabitable.description}". 
                La valeur de la fiche technique est prise en compte.`
              );

              generateur.donnee_entree.position_volume_chauffe = pvcFicheTechnique;
            }
          }
        }

        /**
         * Si utilisation mixte chauffage + ECS, on compare le type de générateur ECS au générateur de chauffage associé
         * Réalignement si besoin de la donnée. Le type de générateur ECS est quelques fois erroné
         * enum_usage_generateur_id = 3 - chauffage + ecs
         */
        if (generateur.donnee_entree.enum_usage_generateur_id === '3') {
          const referenceGenerateurMixte = generateur.donnee_entree.reference_generateur_mixte;

          if (referenceGenerateurMixte) {
            // Récupération du générateur de chauffage associé à la production ECS
            const generateurMixte = instal_ch
              .flatMap(
                (installation) => installation.generateur_chauffage_collection.generateur_chauffage
              )
              .find(
                (generateurChauffage) =>
                  generateurChauffage.donnee_entree.reference_generateur_mixte ===
                  referenceGenerateurMixte
              );

            if (generateurMixte) {
              const generateurLabel =
                enums.type_generateur_ch[generateurMixte.donnee_entree.enum_type_generateur_ch_id];

              if (generateurLabel) {
                // Récupération s'il existe de l'id du générateur ECS qui a le même libellé que le générateur de chauffage associé
                const newEcsGenerateurId =
                  Object.entries(enums.type_generateur_ecs).find(
                    ([, label]) => label === generateurLabel
                  )?.[0] ?? null;

                if (
                  newEcsGenerateurId &&
                  newEcsGenerateurId !== generateur.donnee_entree.enum_type_generateur_ecs_id
                ) {
                  console.error(
                    `Le type de générateur ECS ${generateur.donnee_entree.description} ne correspond pas à celui 
                  du générateur de chauffage associé "${generateurLabel}". 
                  Le type de générateur de chauffage "${generateurLabel}" est utilisé pour les calculs ECS.`
                  );

                  generateur.donnee_entree.enum_type_generateur_ecs_id = newEcsGenerateurId;
                }
              }
            }
          }
        }
      });
    }
    calc_ecs(
      dpe,
      ecs,
      becs,
      becs_dep,
      GV,
      ca_id,
      zc_id,
      thCalc,
      virtualisationECS,
      dpe.logement.caracteristique_generale.surface_habitable_immeuble,
      dpe.logement.caracteristique_generale.nombre_appartement,
      isImmeubleSystemEcsIndividuels,
      apport_et_besoin.besoin_ecs_par_mois || {},
      isImmeubleMultiEcs
    );

    if (!dpeGenereImmeuble) {
      conso_aux_distribution_ecs(
        ecs,
        ecs.donnee_entree,
        ecs.donnee_intermediaire,
        Sh,
        cg.surface_habitable_immeuble,
        ca_id,
        zc_id,
        apport_et_besoin.nadeq,
        dpe.logement.caracteristique_generale.nombre_niveau_immeuble,
        isImmeubleMultiEcs
      );
    }
  });

  /**
   * 8. Modélisation de l’intermittence
   * En immeuble collectif, le chauffage mixte, c'est-à-dire dont une partie est facturée collectivement et une autre
   * individuellement, est traité au niveau de l’intermittence comme un système collectif avec comptage individuel.
   */
  const ficheTechniqueComptage = getFicheTechnique(dpe, '7', 'Présence comptage');

  const ac = cg.annee_construction;
  // needed for apport_et_besoin
  instal_ch.forEach((ch) => {
    ch.donnee_entree.ficheTechniqueComptage = ficheTechniqueComptage;
    calc_chauffage(
      dpe,
      ch,
      ca_id,
      zc_id,
      inertie_id,
      map_id,
      0,
      0,
      GV,
      ShChauffageAndEcs,
      hsp,
      ac,
      ilpa
    );
  });

  const ets = env.ets_collection.ets;

  const besoin_ch = calc_besoin_ch(
    ilpa,
    ca_id,
    zc_id,
    inertie_id,
    ShChauffageAndEcs,
    GV,
    apport_et_besoin.nadeq,
    ecs,
    instal_ch,
    bv_list,
    ets,
    thCalc,
    dpe.logement.caracteristique_generale.nombre_appartement
  );
  apport_et_besoin = { ...apport_et_besoin, ...besoin_ch };

  const bch = apport_et_besoin.besoin_ch;
  const bch_dep = apport_et_besoin.besoin_ch_depensier;
  const besoin_ch_mois = { ...apport_et_besoin.besoin_ch_mois };
  delete apport_et_besoin.besoin_ch_mois;

  /**
   * 13.2.1.2 Présence d’un ou plusieurs générateurs à combustion indépendants
   * Calcul des taux de charge pour chacun des générateurs de chauffage
   */
  tauxChargeForGenerator(instal_ch, GV, ca_id, zc_id, thCh);

  instal_ch.forEach((ch) => {
    calc_chauffage(
      dpe,
      ch,
      ca_id,
      zc_id,
      inertie_id,
      map_id,
      bch,
      bch_dep,
      GV,
      ShChauffageAndEcs,
      hsp,
      ac,
      ilpa,
      besoin_ch_mois
    );
  });

  const vt_list = logement.ventilation_collection.ventilation;

  let prorataECS = 1;
  let prorataChauffage = 1;

  /**
   * Besoins ECS pour les DPEs avec ECS collectif et répartition proratisés à la surface
   *
   * 15 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage collectif ecs collectif
   * 16 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage individuel ecs collectif
   * 19 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage collectif ecs collectif
   * 20 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage individuel ecs collectif
   * 22 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage individuel ecs individuel
   * 23 - dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement chauffage collectif ecs individuel
   * 24 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage collectif ecs individuel
   * 25 - dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : appartement chauffage individuel ecs individuel
   */
  if (['15', '16', '19', '20', '22', '23', '24', '25'].includes(map_id)) {
    prorataECS = Sh / ShChauffageAndEcs;
  }

  if (
    ['11', '13', '15', '16', '19', '20', '22', '23', '24', '25', /*'33', '34',*/ '40'].includes(
      map_id
    )
  ) {
    prorataChauffage = Sh / ShChauffageAndEcs;
  }

  /**
   * Immeuble avec surface tertiaire desservie par les installations de chauffage : consommation
   * ramenée à la part habitation (convention LICIEL, voir le module).
   */
  prorataChauffage *= prorataChauffageTertiaire(
    th,
    cg,
    versionLogiciel,
    compat_for_corpus_analysis
  );

  /**
   * Appartement : rapport SH_immeuble / SH_logement utilisé pour déterminer la tranche du barème
   * des installations collectives sur la consommation de l'immeuble (voir coefCoutProrata).
   */
  const ratioSurfaceCoutCollectif =
    th === 'appartement' && Number(cg.surface_habitable_immeuble) > Number(Sh) && Number(Sh) > 0
      ? Number(cg.surface_habitable_immeuble) / Number(Sh)
      : 1;

  const conso = calc_conso(
    Sh,
    zc_id,
    ca_id,
    vt_list,
    instal_ch,
    ecs,
    clim,
    prorataECS,
    prorataChauffage,
    dateDpe,
    coef_ep,
    th === 'immeuble' ? Nb_lgt : 1,
    ratioSurfaceCoutCollectif,
    {},
    versionLogiciel
  );

  // Proratisation au logement d'une installation PV d'immeuble (appartement)
  const ratioPv = ratioProrataPvLogement(
    th,
    map_id,
    cg.surface_habitable_logement,
    cg.surface_habitable_immeuble
  );

  const facteursAc = {};
  const production_electricite = productionENR.calculateEnr(
    dpe.logement.production_elec_enr,
    conso,
    Sh,
    th,
    zc_id,
    undefined,
    ratioPv,
    facteursAc
  );

  /**
   * Émissions GES et coût calculés sur les consommations électriques minorées de l'autoconsommation
   * PV (Tribu `Calcul_batiment.cs` l.1188 carbone_total, l.1318 calc_cout.Calcul).
   */
  if (Object.keys(facteursAc).length) {
    const consoNette = calc_conso(
      Sh,
      zc_id,
      ca_id,
      vt_list,
      instal_ch,
      ecs,
      clim,
      prorataECS,
      prorataChauffage,
      dateDpe,
      coef_ep,
      th === 'immeuble' ? Nb_lgt : 1,
      ratioSurfaceCoutCollectif,
      facteursAc,
      versionLogiciel
    );
    conso.emission_ges = consoNette.emission_ges;
    // Ligne électricité de sortie_par_energie nette de l'autoconsommation (issue #34)
    conso.sortie_par_energie_collection = consoNette.sortie_par_energie_collection;
    conso.cout = consoNette.cout;
  }

  const conso1_9 = calc_conso(
    Sh,
    zc_id,
    ca_id,
    vt_list,
    instal_ch,
    ecs,
    clim,
    prorataECS,
    prorataChauffage,
    dateDpe,
    coef_ep_1_9,
    th === 'immeuble' ? Nb_lgt : 1,
    ratioSurfaceCoutCollectif,
    {},
    versionLogiciel
  );

  productionENR.calculateEnr(
    dpe.logement.production_elec_enr,
    conso1_9,
    Sh,
    th,
    zc_id,
    COEFF_EP_1_9,
    ratioPv
  );

  const conso2_3 = calc_conso(
    Sh,
    zc_id,
    ca_id,
    vt_list,
    instal_ch,
    ecs,
    clim,
    prorataECS,
    prorataChauffage,
    dateDpe,
    coef_ep_2_3,
    th === 'immeuble' ? Nb_lgt : 1,
    ratioSurfaceCoutCollectif,
    {},
    versionLogiciel
  );

  productionENR.calculateEnr(
    dpe.logement.production_elec_enr,
    conso2_3,
    Sh,
    th,
    zc_id,
    COEFF_EP_2_3,
    ratioPv
  );

  // get all baie_vitree orientations
  // repli défensif inatteignable : la garde en amont réinitialise plancher_haut_collection
  // à { plancher_haut: [] } (tableau vide truthy), donc plancher_haut est toujours défini
  /* c8 ignore next */
  const ph_list = env.plancher_haut_collection.plancher_haut || [];
  logement.sortie = {
    deperdition,
    apport_et_besoin,
    confort_ete: calc_confort_ete(inertie_id, bv_list, ph_list),
    qualite_isolation: calc_qualite_isolation(env, deperdition),
    production_electricite,
    ...conso
  };

  /**
   * Depuis le 01/01/2027, la sortie principale est calculée avec le coefficient EP 1,7 (#176).
   * Les sorties avec les coefficients antérieurs (2,3 avant 2026, 1,9 en 2026) restent exposées
   * sous un préfixe `coeff_x_y_` pour les DPE établis avant 2027.
   */
  logement.sortie.ep_conso = {
    ...logement.sortie.ep_conso,
    coeff_2_3_classe_bilan_dpe: conso2_3.ep_conso.classe_bilan_dpe,
    coeff_2_3_ep_conso_5_usages: conso2_3.ep_conso.ep_conso_5_usages,
    coeff_2_3_ep_conso_5_usages_m2: conso2_3.ep_conso.ep_conso_5_usages_m2,
    coeff_1_9_classe_bilan_dpe: conso1_9.ep_conso.classe_bilan_dpe,
    coeff_1_9_ep_conso_5_usages: conso1_9.ep_conso.ep_conso_5_usages,
    coeff_1_9_ep_conso_5_usages_m2: conso1_9.ep_conso.ep_conso_5_usages_m2
  };

  /**
   * Champs conservés pour compatibilité ascendante : le coefficient 1,7 étant désormais celui de
   * la sortie principale, `coeff_1_7_*` et `*_2027` en sont des alias (cf. `_2026` lors du
   * passage à 1,9, #132).
   */
  const ep = logement.sortie.ep_conso;
  ep.coeff_1_7_classe_bilan_dpe = ep.classe_bilan_dpe;
  ep.coeff_1_7_ep_conso_5_usages = ep.ep_conso_5_usages;
  ep.coeff_1_7_ep_conso_5_usages_m2 = ep.ep_conso_5_usages_m2;
  ep.classe_bilan_dpe_2027 = ep.classe_bilan_dpe;
  ep.ep_conso_5_usages_2027 = ep.ep_conso_5_usages;
  ep.ep_conso_5_usages_2027_m2 = ep.ep_conso_5_usages_m2;

  return dpe;
}

/**
 * Retourne les classes calculées ges dpe.
 * @param dpe {FullDpe}
 * @returns {{dpeClass: string, gesClass: string}}
 */
export function get_classe_ges_dpe(dpe) {
  const zc_id = dpe.logement.meteo.enum_zone_climatique_id;
  const ca_id = dpe.logement.meteo.enum_classe_altitude_id;
  const th = calc_th(dpe.logement.caracteristique_generale.enum_methode_application_dpe_log_id);

  let Sh;
  if (th === 'maison' || th === 'appartement')
    Sh = dpe.logement.caracteristique_generale.surface_habitable_logement;
  else if (th === 'immeuble') Sh = dpe.logement.caracteristique_generale.surface_habitable_immeuble;

  return {
    dpeClass: classe_bilan_dpe(dpe.logement.sortie.ep_conso.ep_conso_5_usages_m2, zc_id, ca_id, Sh),
    gesClass: classe_emission_ges(
      dpe.logement.sortie.emission_ges.emission_ges_5_usages_m2,
      zc_id,
      ca_id,
      Sh
    )
  };
}

/**
 * Seuils des classes énergie (DPE) et climat (GES) applicables à un logement.
 *
 * Pour chaque étiquette, la valeur associée à une classe (A à F) est sa borne haute exclue :
 * `valeur < seuils.A` => A, …, `valeur >= seuils.F` => G. Unités : kWhEP/m².an (DPE) et
 * kgCO2eq/m².an (GES).
 *
 * - Seuils E/F relevés en zone de montagne (h1b, h1c, h2d à plus de 800 m).
 * - Logements de moins de 40 m² : seuils de la table des petites surfaces, interpolés
 *   linéairement entre les deux surfaces entières qui encadrent la surface habitable.
 *
 * @see arrêté du 31 mars 2021 et arrêté JORFTEXT000049446315 (logements < 40 m²)
 *
 * @param zone_climatique_id {number|string} enum_zone_climatique_id (1 = h1a … 8 = h3)
 * @param classe_altitude_id {number|string} enum_classe_altitude_id (1 = < 400 m, 2 = 400-800 m, 3 = > 800 m)
 * @param surface_habitable {number|string} surface habitable (m²) du logement (ou de l'immeuble)
 * @returns {{dpe: Record<'A'|'B'|'C'|'D'|'E'|'F', number>, ges: Record<'A'|'B'|'C'|'D'|'E'|'F', number>}}
 */
export function get_seuils_classes(zone_climatique_id, classe_altitude_id, surface_habitable) {
  return {
    dpe: seuils_classe_dpe(zone_climatique_id, classe_altitude_id, surface_habitable),
    ges: seuils_classe_ges(zone_climatique_id, classe_altitude_id, surface_habitable)
  };
}

/**
 * Projection au coefficient EP 1,7 (01/01/2027) d'un DPE dont la sortie a été calculée avec le
 * coefficient 1,9 (DPE établi en 2026). Les sorties d'Open3CL étant désormais calculées
 * directement avec le coefficient 1,7, cette projection ne s'applique pas à elles.
 *
 * {@link https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054747079}
 *
 * @param dpe {FullDpe} DPE dont la sortie `ep_conso` est exprimée avec le coefficient 1,9
 * @returns {{ep_conso_5_usages_2027: number; ep_conso_5_usages_m2_2027: number; classe_bilan_dpe_2027: string}}
 */
export function get_conso_coeff_1_7_2027(dpe) {
  const coeff = get_conso_with_coeff(dpe, 0.7 / 0.9);
  return {
    classe_bilan_dpe_2027: coeff.classe_bilan_dpe,
    ep_conso_5_usages_m2_2027: coeff.ep_conso_5_usages_m2,
    ep_conso_5_usages_2027: coeff.ep_conso_5_usages
  };
}

/**
 * Calcul de la nouvelle conso suite à la modification du coefficient pour le chauffage électrique
 *
 * @param dpe {FullDpe}
 * @param coeff {number}
 * @returns {{ep_conso_5_usages: number; ep_conso_5_usages_m2: number; classe_bilan_dpe: string}}
 */
function get_conso_with_coeff(dpe, coeff) {
  const zc_id = dpe.logement.meteo.enum_zone_climatique_id;
  const ca_id = dpe.logement.meteo.enum_classe_altitude_id;
  const th = calc_th(dpe.logement.caracteristique_generale.enum_methode_application_dpe_log_id);

  const ep_conso_5_usages =
    coeff *
      (Number(dpe.logement.sortie.ep_conso.ep_conso_5_usages) -
        Number(dpe.logement.sortie.ef_conso.conso_5_usages)) +
    Number(dpe.logement.sortie.ef_conso.conso_5_usages);

  let Sh;
  if (th === 'maison' || th === 'appartement')
    Sh = Number(dpe.logement.caracteristique_generale.surface_habitable_logement);
  else if (th === 'immeuble')
    Sh = Number(dpe.logement.caracteristique_generale.surface_habitable_immeuble);

  const ep_conso_5_usages_m2 = Math.floor(ep_conso_5_usages / Sh);
  const classe_dpe = classe_bilan_dpe(ep_conso_5_usages_m2, zc_id, ca_id, Sh);

  return { classe_bilan_dpe: classe_dpe, ep_conso_5_usages_m2, ep_conso_5_usages };
}
