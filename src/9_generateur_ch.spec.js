import { beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * Dépendances mockées pour isoler `9_generateur_ch.js` :
 * - `enums` : libellés des types de générateurs (ch / ecs) ;
 * - `utils` : `requestInput` / `requestInputID` (accès aux données d'entrée),
 *   `tv` (tables de valeurs) et `tvColumnIDs` (listes d'ids par colonne) ;
 * - `15_conso_aux` : consommations d'auxiliaires (génération / distribution) ;
 * - `9_conso_ch` : `conso_ch` (délégation finale) ;
 * - `13.2_generateur_combustion_ch` / `12.4_pac` / `13.2_generateur_combustion` :
 *   calculs spécialisés (combustion / PAC) pilotés par des espions.
 *
 * On vérifie la logique d'aiguillage propre au module (type de générateur,
 * récupération d'énergie, auxiliaires, parois anciennes) sans dépendre des
 * données réelles des tables.
 */
vi.mock('./enums.js', () => ({
  default: {
    type_generateur_ch: {
      1: 'chaudière gaz',
      2: 'générateur à air chaud',
      5: 'chaudière fioul',
      10: 'pac air/eau'
    },
    type_generateur_ecs: {
      1: 'chaudière gaz'
    }
  }
}));

vi.mock('./utils.js', () => ({
  set_bug_for_bug_compat: vi.fn(),
  requestInput: vi.fn(),
  requestInputID: vi.fn(),
  tv: vi.fn(),
  tvColumnIDs: vi.fn()
}));

vi.mock('./15_conso_aux.js', () => ({
  conso_aux_distribution_ch: vi.fn(),
  conso_aux_gen: vi.fn()
}));

vi.mock('./9_conso_ch.js', () => ({
  conso_ch: vi.fn()
}));

vi.mock('./13.2_generateur_combustion_ch.js', () => ({
  calc_generateur_combustion_ch: vi.fn()
}));

vi.mock('./12.4_pac.js', () => ({
  scopOrCop: vi.fn(),
  isTableScopDpe27Applicable: vi.fn((administratif) => administratif?.enum_version_id === '2.7')
}));

vi.mock('./13.2_generateur_combustion.js', () => ({
  updateGenerateurCombustion: vi.fn()
}));

vi.mock('./13.2_generateur_combustion_chaudiere.js', () => ({
  getChaudiereFioulDefautId: vi.fn()
}));

const {
  calc_Qrec_gen_j,
  calc_Qrec_gen_ecs_j,
  isGenerateurEcsSeulRecuperable,
  type_generateur_ch,
  checkForGeneratorType,
  calc_generateur_ch,
  hasConsoForAuxDistribution,
  hasEmetteurAerauliqueLie
} = await import('./9_generateur_ch.js');
const { requestInput, requestInputID, tv, tvColumnIDs } = await import('./utils.js');
const { conso_aux_distribution_ch, conso_aux_gen } = await import('./15_conso_aux.js');
const { conso_ch } = await import('./9_conso_ch.js');
const { calc_generateur_combustion_ch } = await import('./13.2_generateur_combustion_ch.js');
const { scopOrCop, isTableScopDpe27Applicable } = await import('./12.4_pac.js');
const { updateGenerateurCombustion } = await import('./13.2_generateur_combustion.js');
const { getChaudiereFioulDefautId } = await import('./13.2_generateur_combustion_chaudiere.js');

beforeEach(() => {
  vi.mocked(requestInput).mockReset();
  vi.mocked(requestInputID).mockReset();
  vi.mocked(tv).mockReset();
  vi.mocked(tvColumnIDs).mockReset();
  vi.mocked(conso_aux_distribution_ch).mockReset();
  vi.mocked(conso_aux_gen).mockReset();
  vi.mocked(conso_ch).mockReset();
  vi.mocked(calc_generateur_combustion_ch).mockReset();
  vi.mocked(scopOrCop).mockReset();
  vi.mocked(updateGenerateurCombustion).mockReset();
});

/**
 * 9.1.1 Pertes récupérées de génération pour le chauffage (Qrec_gen)
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §9.1.1
 */
describe('calc_Qrec_gen_j - pertes de génération récupérées', () => {
  /** Générateur minimal en volume chauffé, non "air chaud". */
  function generateur(overridesDe = {}, di = { pn: 10000, qp0: 100 }) {
    return {
      donnee_entree: {
        position_volume_chauffe: 1,
        enum_type_generateur_ch_id: '1',
        presence_ventouse: 0,
        ...overridesDe
      },
      donnee_intermediaire: di
    };
  }

  test('générateur hors volume chauffé : aucune récupération', () => {
    const gen = generateur({ position_volume_chauffe: 0 });
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBe(0);
  });

  test('générateur à air chaud : aucune récupération', () => {
    const gen = generateur({ enum_type_generateur_ch_id: '2' });
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBe(0);
  });

  test('usage chauffage (sans ventouse, Cper = 0.5) : Dperj plafonné aux pertes de chauffage', () => {
    vi.mocked(requestInput).mockReturnValue('chauffage');
    const gen = generateur();
    // 0.48 * 0.5 * 100 * min(50, 1.3*1000/(0.3*10000)) = 24 * 0.4333.. = 10.4
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBeCloseTo(10.4, 9);
  });

  test('présence de ventouse : Cper = 0.75 augmente la récupération', () => {
    vi.mocked(requestInput).mockReturnValue('chauffage');
    const gen = generateur({ presence_ventouse: 1 });
    // 0.48 * 0.75 * 100 * 0.4333.. = 15.6
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBeCloseTo(15.6, 9);
  });

  test('usage ecs : pertes proportionnelles au nombre d’heures de référence', () => {
    vi.mocked(requestInput).mockReturnValue('ecs');
    const gen = generateur();
    // 0.48 * 0.5 * 100 * (50*1790/8760)
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBeCloseTo(245.20547945205482, 9);
  });

  test('usage chauffage + ecs : cumul plafonné au nombre d’heures de référence', () => {
    vi.mocked(requestInput).mockReturnValue('chauffage + ecs');
    const gen = generateur();
    // min(50, 0.4333.. + 10.2168..) => 10.6502..
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBeCloseTo(255.6054794520548, 9);
  });

  test('usage inconnu : Dperj indéfini => récupération nulle (|| 0)', () => {
    vi.mocked(requestInput).mockReturnValue('autre');
    const gen = generateur();
    expect(calc_Qrec_gen_j(gen, 50, 1000)).toBe(0);
  });
});

/**
 * 9.1.1 Pertes récupérées de génération pour le chauffage : générateur de la collection ECS
 * assurant l'ECS uniquement (issue #153).
 * Dperj = Nrefj * 1790 / 8760 ; Qgen_rec_j = 0,48 * Cper * Qp0 * Dperj
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §9.1.1
 */
describe('calc_Qrec_gen_ecs_j / isGenerateurEcsSeulRecuperable - générateur ECS seul', () => {
  /** Générateur ECS seul (usage 2), en volume chauffé, avec Qp0 = 100 W. */
  function generateurEcs(overridesDe = {}, di = { qp0: 100 }) {
    return {
      donnee_entree: {
        position_volume_chauffe: 1,
        enum_usage_generateur_id: '2',
        presence_ventouse: 0,
        ...overridesDe
      },
      donnee_intermediaire: di
    };
  }

  test('ECS seul, sans ventouse (Cper = 0.5) : 0.48 * 0.5 * Qp0 * Nref * 1790 / 8760', () => {
    // 0.48 * 0.5 * 100 * (50 * 1790 / 8760) = 245.205479452...
    expect(calc_Qrec_gen_ecs_j(generateurEcs(), 50)).toBeCloseTo(245.20547945205482, 9);
  });

  test('ECS seul, avec ventouse (Cper = 0.75)', () => {
    // 0.48 * 0.75 * 100 * (50 * 1790 / 8760) = 367.808219178...
    const gen = generateurEcs({ presence_ventouse: 1 });
    expect(calc_Qrec_gen_ecs_j(gen, 50)).toBeCloseTo(367.8082191780822, 9);
  });

  test('la récupération est indépendante du besoin de chauffage et proportionnelle à Nref', () => {
    const gen = generateurEcs();
    expect(calc_Qrec_gen_ecs_j(gen, 100)).toBeCloseTo(2 * calc_Qrec_gen_ecs_j(gen, 50), 9);
  });

  test('générateur hors volume chauffé : aucune récupération', () => {
    const gen = generateurEcs({ position_volume_chauffe: 0 });
    expect(isGenerateurEcsSeulRecuperable(gen)).toBe(false);
    expect(calc_Qrec_gen_ecs_j(gen, 50)).toBe(0);
  });

  test('position en volume chauffé non renseignée : aucune récupération', () => {
    const gen = generateurEcs({ position_volume_chauffe: undefined });
    expect(calc_Qrec_gen_ecs_j(gen, 50)).toBe(0);
  });

  test("usage 'chauffage + ecs' : exclu (déjà compté dans la collection chauffage)", () => {
    const gen = generateurEcs({ enum_usage_generateur_id: '3' });
    expect(isGenerateurEcsSeulRecuperable(gen)).toBe(false);
    expect(calc_Qrec_gen_ecs_j(gen, 50)).toBe(0);
  });

  test('Qp0 nul ou absent : aucune récupération', () => {
    expect(calc_Qrec_gen_ecs_j(generateurEcs({}, { qp0: 0 }), 50)).toBe(0);
    expect(calc_Qrec_gen_ecs_j(generateurEcs({}, null), 50)).toBe(0);
    expect(isGenerateurEcsSeulRecuperable({})).toBe(false);
  });

  test('identifiants numériques acceptés (usage 2, position 1)', () => {
    const gen = generateurEcs({ enum_usage_generateur_id: 2, position_volume_chauffe: '1' });
    expect(isGenerateurEcsSeulRecuperable(gen)).toBe(true);
  });
});

/**
 * Détermination du type de générateur exploitable pour un usage donné.
 */
describe('type_generateur_ch - sélection du type selon l’usage', () => {
  test('usage chauffage : renvoie directement le type saisi', () => {
    vi.mocked(requestInputID).mockReturnValue('5');
    expect(type_generateur_ch({}, {}, {}, 'chauffage')).toBe('5');
    expect(requestInputID).toHaveBeenCalledWith({}, {}, 'type_generateur_ch');
  });

  test('usage chauffage + ecs : restreint aux types communs chauffage/ECS', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    const res = type_generateur_ch({}, {}, {}, 'chauffage + ecs');
    expect(res).toBe('1');
    // seul le type '1' (chaudière gaz) est commun aux deux enums
    expect(vi.mocked(requestInputID).mock.calls[0][3]).toEqual(['1']);
  });

  test('usage non géré : avertissement et retour indéfini', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(type_generateur_ch({}, {}, {}, 'refroidissement')).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

/**
 * checkForGeneratorType : classification combustion / PAC, cas particulier 119.
 */
describe('checkForGeneratorType - classification du générateur', () => {
  beforeEach(() => {
    vi.mocked(tvColumnIDs).mockImplementation((file) =>
      file === 'generateur_combustion' ? ['5', '119'] : ['10']
    );
    vi.mocked(requestInput).mockReturnValue('chauffage');
  });

  test('générateur à combustion', () => {
    vi.mocked(requestInputID).mockReturnValue('5');
    const de = {};
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(du.isCombustionGenerator).toBe(true);
    expect(du.isPacGenerator).toBe(false);
    expect(updateGenerateurCombustion).toHaveBeenCalledWith({}, de, 'ch');
  });

  test('pompe à chaleur', () => {
    vi.mocked(requestInputID).mockReturnValue('10');
    const du = {};
    checkForGeneratorType({}, {}, {}, du);
    expect(du.isPacGenerator).toBe(true);
    expect(du.isCombustionGenerator).toBe(false);
  });

  test('générateur ni combustion ni PAC', () => {
    vi.mocked(requestInputID).mockReturnValue('99');
    const du = {};
    checkForGeneratorType({}, {}, {}, du);
    expect(du.isPacGenerator).toBe(false);
    expect(du.isCombustionGenerator).toBe(false);
  });

  test('cas 119 avec tv_generateur_combustion_id : premier type de combustion adopté', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: '7|8' });
    const de = { tv_generateur_combustion_id: 42 };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(de.enum_type_generateur_ch_id).toBe('7');
    expect(du.isCombustionGenerator).toBe(true);
    expect(du.isPacGenerator).toBe(false);
  });

  test('cas 119 avec tv_generateur_combustion_id mais ligne sans type : combustion sans réécriture', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: undefined });
    const de = { tv_generateur_combustion_id: 42 };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(de.enum_type_generateur_ch_id).toBeUndefined();
    expect(du.isCombustionGenerator).toBe(true);
  });

  test('cas 119 avec tv_generateur_combustion_id mais aucune ligne trouvée', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue(null);
    const de = { tv_generateur_combustion_id: 42 };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(du.isCombustionGenerator).toBe(true);
  });

  test('cas 119 avec tv_scop_id : classé comme PAC', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    const de = { tv_scop_id: 7 };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(du.isPacGenerator).toBe(true);
    expect(du.isCombustionGenerator).toBe(false);
  });

  test('cas 119 par défaut : rendement de génération, premier type adopté', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: '9|10' });
    const de = { tv_rendement_generation_id: 3 };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(de.enum_type_generateur_ch_id).toBe('9');
    expect(du.isPacGenerator).toBe(false);
    expect(du.isCombustionGenerator).toBe(false);
  });

  test('cas 119 par défaut sans ligne de rendement : aucune réécriture', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue(null);
    const de = { tv_rendement_generation_id: 3, enum_type_generateur_ch_id: '119' };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(de.enum_type_generateur_ch_id).toBe('119');
  });

  test('cas 119 par défaut avec ligne de rendement sans type de générateur : aucune réécriture', () => {
    vi.mocked(requestInputID).mockReturnValue('119');
    vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: undefined });
    const de = { tv_rendement_generation_id: 3, enum_type_generateur_ch_id: '119' };
    const du = {};
    checkForGeneratorType({}, de, {}, du);
    expect(de.enum_type_generateur_ch_id).toBe('119');
    expect(du.isPacGenerator).toBe(false);
    expect(du.isCombustionGenerator).toBe(false);
  });

  /**
   * Chaudière fioul par défaut : chaudière standard datant de la construction du bâtiment.
   * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §17.2.1.1
   */
  describe('cas 119 : chaudière fioul par défaut selon l’année de construction', () => {
    beforeEach(() => {
      vi.mocked(getChaudiereFioulDefautId).mockReset();
      vi.mocked(requestInputID).mockReturnValue('119');
    });

    test('ligne combustion compatible 119 : chaudière de la période de construction retenue', () => {
      vi.mocked(getChaudiereFioulDefautId).mockReturnValue('79');
      vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: '75|119' });
      const dpe = { logement: {} };
      const de = { tv_generateur_combustion_id: 16 };
      const du = {};
      checkForGeneratorType(dpe, de, {}, du);

      expect(getChaudiereFioulDefautId).toHaveBeenCalledWith(dpe, 'ch', '75');
      // 79 au lieu du premier type de la ligne (75)
      expect(de.enum_type_generateur_ch_id).toBe('79');
      expect(du.isCombustionGenerator).toBe(true);
    });

    test('ligne combustion non compatible 119 (générateur décrit) : premier type conservé', () => {
      vi.mocked(getChaudiereFioulDefautId).mockReturnValue('79');
      vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: '97|139' });
      const de = { tv_generateur_combustion_id: 13 };
      checkForGeneratorType({}, de, {}, {});
      expect(de.enum_type_generateur_ch_id).toBe('97');
    });

    test('année de construction inconnue : premier type de la ligne conservé', () => {
      vi.mocked(getChaudiereFioulDefautId).mockReturnValue(undefined);
      vi.mocked(tv).mockReturnValue({ enum_type_generateur_ch_id: '75|119' });
      const de = { tv_generateur_combustion_id: 16 };
      checkForGeneratorType({}, de, {}, {});
      expect(de.enum_type_generateur_ch_id).toBe('75');
    });
  });
});

/**
 * 15 Consommations d'auxiliaires de distribution : générateurs concernés.
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §15
 */
describe('hasConsoForAuxDistribution - éligibilité aux auxiliaires de distribution', () => {
  test('générateurs éligibles (chacune des plages)', () => {
    expect(hasConsoForAuxDistribution(110)).toBe(true); // >= 106
    expect(hasConsoForAuxDistribution(60)).toBe(true); // 55..97
    expect(hasConsoForAuxDistribution(50)).toBe(true); // 48..52
    expect(hasConsoForAuxDistribution(10)).toBe(true); // 4..19
  });

  test('identifiant transmis en chaîne (format DPE) : mêmes règles, air chaud 48 à 52 inclus', () => {
    // Autotest CSTB APP1-0-2 : générateur à air chaud (50) => Tribu Caux_dist_ch = 173,76 kWh
    expect(hasConsoForAuxDistribution('50')).toBe(true);
    expect(hasConsoForAuxDistribution('48')).toBe(true);
    expect(hasConsoForAuxDistribution('52')).toBe(true);
    expect(hasConsoForAuxDistribution('110')).toBe(true);
    expect(hasConsoForAuxDistribution('53')).toBe(false);
    expect(hasConsoForAuxDistribution('3')).toBe(false);
  });

  test('générateurs exclus (PAC air/air, poêles, radiateurs, effet joule)', () => {
    expect(hasConsoForAuxDistribution(3)).toBe(false);
    expect(hasConsoForAuxDistribution(20)).toBe(false);
    expect(hasConsoForAuxDistribution(53)).toBe(false);
    expect(hasConsoForAuxDistribution(100)).toBe(false);
  });
});

/**
 * 15.2 Réseau aéraulique (émetteur 5) rattaché au générateur : auxiliaires de distribution calculés
 * quel que soit le générateur, comme le moteur de référence (#291).
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §15.2
 */
describe('hasEmetteurAerauliqueLie - réseau aéraulique rattaché au générateur', () => {
  const em = (ed, lien) => ({
    donnee_entree: {
      enum_type_emission_distribution_id: ed,
      enum_lien_generateur_emetteur_id: lien
    }
  });

  test('émetteur 5 seul : rattaché au générateur quel que soit le lien', () => {
    expect(
      hasEmetteurAerauliqueLie([em('5', '2')], { enum_lien_generateur_emetteur_id: '1' })
    ).toBe(true);
  });

  test('identifiant numérique ou chaîne : même règle', () => {
    expect(hasEmetteurAerauliqueLie([em(5)], {})).toBe(true);
  });

  test('émetteur 5 parmi plusieurs : rattaché si même lien générateur/émetteur', () => {
    const de = { enum_lien_generateur_emetteur_id: '1' };
    expect(hasEmetteurAerauliqueLie([em('1', '2'), em('5', '1')], de)).toBe(true);
  });

  test('émetteur 5 relié à un autre générateur : non rattaché', () => {
    const de = { enum_lien_generateur_emetteur_id: '1' };
    expect(hasEmetteurAerauliqueLie([em('1', '1'), em('5', '2')], de)).toBe(false);
  });

  test('aucun émetteur aéraulique ou liste absente : faux', () => {
    expect(hasEmetteurAerauliqueLie([em('1'), em('3')], {})).toBe(false);
    expect(hasEmetteurAerauliqueLie([em('4')], {})).toBe(false);
    expect(hasEmetteurAerauliqueLie([], {})).toBe(false);
    expect(hasEmetteurAerauliqueLie(undefined, {})).toBe(false);
  });
});

/**
 * calc_generateur_ch : aiguillage du rendement puis délégations.
 */
describe('calc_generateur_ch - orchestration du calcul générateur', () => {
  /** dpe avec un mur non ancien, inertie légère => parois anciennes = false. */
  function dpeSimple() {
    return {
      logement: {
        enveloppe: {
          inertie: { enum_classe_inertie_id: '3' },
          mur_collection: {
            mur: [
              {
                donnee_intermediaire: { b: 1 },
                donnee_entree: { enum_materiaux_structure_mur_id: '1' }
              }
            ]
          }
        }
      }
    };
  }

  function generateur(de = {}, du = {}, di = {}) {
    return {
      donnee_entree: { enum_type_generateur_ch_id: '1', ...de },
      donnee_utilisateur: du,
      donnee_intermediaire: di
    };
  }

  const emetteur = (lien) => ({
    donnee_entree: {
      enum_lien_generateur_emetteur_id: lien,
      enum_type_emission_distribution_id: 'ed1'
    }
  });

  function appel(gen, em_ch, dpe = dpeSimple()) {
    calc_generateur_ch(
      dpe,
      gen,
      0,
      em_ch,
      'installation de chauffage simple',
      1000,
      2000,
      150,
      100,
      2.5,
      1,
      1,
      0,
      -9.5,
      {},
      100,
      [gen]
    );
  }

  test('PAC avec un unique émetteur : scopOrCop appelé sur cet émetteur', () => {
    const gen = generateur({}, { isPacGenerator: true });
    appel(gen, [emetteur('1')]);
    expect(scopOrCop).toHaveBeenCalledWith(
      gen.donnee_intermediaire,
      gen.donnee_entree,
      gen.donnee_utilisateur,
      1,
      'ed1',
      'ch',
      false
    );
    // délégations finales
    expect(conso_aux_gen).toHaveBeenCalled();
    expect(conso_ch).toHaveBeenCalled();
  });

  test('PAC : la version du DPE détermine la table scop appliquée (#351)', () => {
    const gen = generateur({}, { isPacGenerator: true });
    const dpe = dpeSimple();
    dpe.administratif = { enum_version_id: '2.7' };
    appel(gen, [emetteur('1')], dpe);
    expect(isTableScopDpe27Applicable).toHaveBeenCalledWith(dpe.administratif);
    expect(scopOrCop.mock.calls[0][6]).toBe(true);
  });

  test('PAC avec plusieurs émetteurs : sélection par lien générateur/émetteur', () => {
    vi.mocked(requestInputID).mockReturnValue('2');
    const gen = generateur({}, { isPacGenerator: true });
    appel(gen, [emetteur('1'), emetteur('2')]);
    // l'émetteur de lien '2' est retenu (enum_type_emission_distribution_id = 'ed1')
    expect(scopOrCop).toHaveBeenCalled();
    expect(scopOrCop.mock.calls[0][4]).toBe('ed1');
  });

  test('PAC sans émetteur correspondant : repli sur scop/cop saisis', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(requestInputID).mockReturnValue('inconnu');
    const gen = generateur({ description: 'PAC' }, { isPacGenerator: true }, { scop: 3.2 });
    appel(gen, [emetteur('1'), emetteur('2')]);
    expect(scopOrCop).not.toHaveBeenCalled();
    expect(gen.donnee_intermediaire.rg).toBe(3.2);
    expect(gen.donnee_intermediaire.rg_dep).toBe(3.2);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  test('PAC sans émetteur ni scop : repli sur le cop saisi', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(requestInputID).mockReturnValue('inconnu');
    const gen = generateur({ description: 'PAC' }, { isPacGenerator: true }, { cop: 2.7 });
    appel(gen, [emetteur('1'), emetteur('2')]);
    expect(gen.donnee_intermediaire.rg).toBe(2.7);
    expect(gen.donnee_intermediaire.rg_dep).toBe(2.7);
    err.mockRestore();
  });

  test('générateur à combustion : délégué à calc_generateur_combustion_ch', () => {
    const gen = generateur({}, { isCombustionGenerator: true });
    appel(gen, [emetteur('1')]);
    expect(calc_generateur_combustion_ch).toHaveBeenCalled();
  });

  test('générateur standard : rendement de génération lu en table', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue({ rg: '0.85', tv_rendement_generation_id: '77' });
    const gen = generateur();
    appel(gen, [emetteur('1')]);
    expect(gen.donnee_intermediaire.rendement_generation).toBe(0.85);
    expect(gen.donnee_intermediaire.rg).toBe(0.85);
    expect(gen.donnee_entree.tv_rendement_generation_id).toBe(77);
  });

  test('générateur standard sans ligne de rendement : message d’erreur', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue(null);
    const gen = generateur();
    appel(gen, [emetteur('1')]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  test('générateur éligible aux auxiliaires de distribution : conso_aux_distribution_ch appelé', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue({ rg: '0.9', tv_rendement_generation_id: '1' });
    const gen = generateur({ enum_type_generateur_ch_id: '110' });
    appel(gen, [emetteur('1')]);
    expect(conso_aux_distribution_ch).toHaveBeenCalled();
  });

  test('générateur non éligible aux auxiliaires de distribution : conso_aux_distribution_ch ignoré', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue({ rg: '0.9', tv_rendement_generation_id: '1' });
    const gen = generateur({ enum_type_generateur_ch_id: '100' });
    appel(gen, [emetteur('1')]);
    expect(conso_aux_distribution_ch).not.toHaveBeenCalled();
  });

  /**
   * PAC air/air (non éligible par son type) reliée à un réseau aéraulique : auxiliaires calculés (#291).
   * @see https://github.com/Open3CL/engine/issues/291
   */
  test('PAC air/air sur réseau aéraulique (émetteur 5) : conso_aux_distribution_ch appelé', () => {
    const gen = generateur({ enum_type_generateur_ch_id: '3' }, { isPacGenerator: true });
    const em = { donnee_entree: { enum_type_emission_distribution_id: '5' } };
    appel(gen, [em]);
    expect(conso_aux_distribution_ch).toHaveBeenCalledWith(
      [em],
      gen.donnee_entree,
      gen.donnee_intermediaire,
      gen.donnee_utilisateur,
      100,
      1,
      1,
      0,
      150
    );
  });

  test('PAC air/air sur émetteur non aéraulique : conso_aux_distribution_ch ignoré', () => {
    const gen = generateur({ enum_type_generateur_ch_id: '3' }, { isPacGenerator: true });
    appel(gen, [{ donnee_entree: { enum_type_emission_distribution_id: '1' } }]);
    expect(conso_aux_distribution_ch).not.toHaveBeenCalled();
  });

  test('bâtiment à parois anciennes et inertie lourde transmis à conso_ch', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue({ rg: '0.9', tv_rendement_generation_id: '1' });
    const gen = generateur();
    const dpe = {
      logement: {
        enveloppe: {
          inertie: { enum_classe_inertie_id: '1' }, // inertie lourde
          mur_collection: {
            mur: [
              {
                donnee_intermediaire: { b: 1 },
                donnee_entree: { enum_materiaux_structure_mur_id: '2' } // matériau ancien
              },
              {
                // mur avec b = 0 => ignoré dans le décompte
                donnee_intermediaire: { b: 0 },
                donnee_entree: { enum_materiaux_structure_mur_id: '1' }
              }
            ]
          }
        }
      }
    };
    appel(gen, [emetteur('1')], dpe);
    // paroi_ancienne (13e argument) transmis à conso_ch
    expect(vi.mocked(conso_ch).mock.calls[0][12]).toBe(true);
  });

  test('générateur sans données utilisateur/intermédiaire initiales : valeurs par défaut', () => {
    vi.mocked(requestInputID).mockReturnValue('1');
    vi.mocked(tv).mockReturnValue({ rg: '0.9', tv_rendement_generation_id: '1' });
    const gen = {
      donnee_entree: { enum_type_generateur_ch_id: '1' }
    };
    appel(gen, [emetteur('1')]);
    expect(gen.donnee_intermediaire).toBeDefined();
    expect(gen.donnee_utilisateur).toBeDefined();
  });
});

/**
 * 15.1 Auxiliaires de génération : Caux_g = Paux_g × Bch_générateur / Pn, avec le besoin
 * effectivement couvert par le générateur (retourné par conso_ch : part de relève, de base ou
 * d'appoint) et non le besoin de toute l'installation.
 * Autotest CSTB APP5-0-5 : chaudière fioul en relève de PAC (part 0,2), Tribu Qaux_ch = 2,13 kWh.
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §15.1
 */
describe('calc_generateur_ch - besoin couvert transmis aux auxiliaires de génération', () => {
  const dpe = {
    logement: {
      enveloppe: { inertie: { enum_classe_inertie_id: '3' }, mur_collection: { mur: [] } }
    }
  };

  function appel(gen, bch, bchDep) {
    calc_generateur_ch(
      dpe,
      gen,
      1,
      [{ donnee_entree: { enum_lien_generateur_emetteur_id: '1' } }],
      'installation de chauffage avec chaudière en relève de pac',
      bch,
      bchDep,
      150,
      100,
      2.5,
      1,
      1,
      0,
      -9.5,
      {},
      100,
      [gen]
    );
  }

  test('relève : besoin couvert (part 0,2) et dépensier au même prorata', () => {
    vi.mocked(conso_ch).mockReturnValue(200);
    const gen = { donnee_entree: { enum_type_generateur_ch_id: '1' }, donnee_intermediaire: {} };
    appel(gen, 1000, 1500);
    expect(conso_aux_gen).toHaveBeenCalledWith(
      gen.donnee_intermediaire,
      gen.donnee_entree,
      'ch',
      200,
      300
    );
    // les auxiliaires de génération sont calculés après la consommation du générateur
    expect(vi.mocked(conso_ch).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(conso_aux_gen).mock.invocationCallOrder[0]
    );
  });

  test('conso_ch sans besoin couvert retourné : repli sur le besoin transmis', () => {
    vi.mocked(conso_ch).mockReturnValue(undefined);
    const gen = { donnee_entree: { enum_type_generateur_ch_id: '1' }, donnee_intermediaire: {} };
    appel(gen, 1000, 1500);
    expect(vi.mocked(conso_aux_gen).mock.calls[0].slice(2)).toEqual(['ch', 1000, 1500]);
  });

  test('besoin nul : besoin dépensier nul (pas de division par zéro)', () => {
    vi.mocked(conso_ch).mockReturnValue(0);
    const gen = { donnee_entree: { enum_type_generateur_ch_id: '1' }, donnee_intermediaire: {} };
    appel(gen, 0, 0);
    expect(vi.mocked(conso_aux_gen).mock.calls[0].slice(2)).toEqual(['ch', 0, 0]);
  });
});
