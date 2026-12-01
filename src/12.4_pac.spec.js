import { beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * Dépendances mockées pour isoler `scopOrCop` :
 * - `tv` : accès à la table `scop` (on contrôle la ligne retournée) ;
 * - `requestInputID` : simple passe-plat renvoyant l'identifiant demandé et le recopiant.
 * Le comportement de ces utilitaires n'est pas testé ici, seulement la logique du module.
 */
vi.mock('./utils.js', () => ({
  set_bug_for_bug_compat: vi.fn(),
  tv: vi.fn(),
  requestInputID: vi.fn((de, du, field) => {
    const enumName = `enum_${field}_id`;
    du[enumName] = de[enumName];
    return de[enumName];
  })
}));

const { scopOrCop, isTableScopDpe27Applicable, EMETTEURS_PLANCHERS_PLAFONDS_A_PARTIR_DPE_2_7 } =
  await import('./12.4_pac.js');
const { tv, requestInputID } = await import('./utils.js');

beforeEach(() => {
  vi.mocked(tv).mockReset();
  vi.mocked(requestInputID).mockClear();
});

/**
 * 12.4 - Détermination du SCOP / COP des pompes à chaleur.
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §12.4
 */
describe('scopOrCop - méthode de saisie "caractéristiques saisies" (id 6)', () => {
  test('SCOP renseigné : rg et rg_dep prennent la valeur du SCOP sans accès à la table', () => {
    const di = { scop: 3.5 };
    const de = { enum_methode_saisie_carac_sys_id: '6' };
    scopOrCop(di, de, {}, 'zc', null, 'ch');
    expect(di.rg).toBe(3.5);
    expect(di.rg_dep).toBe(3.5);
    expect(tv).not.toHaveBeenCalled();
  });

  test('SCOP absent : repli sur le COP', () => {
    const di = { cop: 2.8 };
    const de = { enum_methode_saisie_carac_sys_id: '6' };
    scopOrCop(di, de, {}, 'zc', null, 'ch');
    expect(di.rg).toBe(2.8);
    expect(di.rg_dep).toBe(2.8);
  });
});

describe('scopOrCop - valeur forfaitaire (table scop)', () => {
  test('matcher sans identifiant d’émission : zone climatique + type de générateur', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '4.2', tv_scop_id: '15' });
    const di = {};
    const de = { enum_type_generateur_ch_id: '160' };

    scopOrCop(di, de, {}, 'h1a', null, 'ch');

    expect(tv).toHaveBeenCalledWith('scop', {
      enum_zone_climatique_id: 'h1a',
      enum_type_generateur_ch_id: '160'
    });
    expect(di.scop).toBe(4.2);
    expect(di.rg).toBe(4.2);
    expect(di.rg_dep).toBe(4.2);
    expect(de.tv_scop_id).toBe(15);
  });

  test('identifiant d’émission fourni : ajouté au matcher', () => {
    tv.mockReturnValue({ scop_ou_cop: 'cop', scop: '3.1', tv_scop_id: '20' });
    const di = {};
    const de = { enum_type_generateur_ecs_id: '10' };

    scopOrCop(di, de, {}, 'h2b', '5', 'ecs');

    expect(tv).toHaveBeenCalledWith('scop', {
      enum_zone_climatique_id: 'h2b',
      enum_type_generateur_ecs_id: '10',
      enum_type_emission_distribution_id: '5'
    });
    // scop_ou_cop vaut 'cop' : la valeur est stockée sous di.cop
    expect(di.cop).toBe(3.1);
    expect(di.rg).toBe(3.1);
  });

  test('tv_scop_id du DPE différent de celui de la table : avertissement mais valeur de la table utilisée', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '4.2', tv_scop_id: '15' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // tv_scop_id renseigné (18) et différent de celui de la ligne (15)
    const di = {};
    const de = { enum_type_generateur_ch_id: '160', tv_scop_id: 18 };

    scopOrCop(di, de, {}, 'h1a', null, 'ch');

    expect(errorSpy).toHaveBeenCalledTimes(1);
    // la valeur de la table prime : tv_scop_id est corrigé
    expect(de.tv_scop_id).toBe(15);
    expect(di.rg).toBe(4.2);
    errorSpy.mockRestore();
  });

  test('tv_scop_id du DPE identique à celui de la table : pas d’avertissement', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '4.2', tv_scop_id: '15' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const di = {};
    const de = { enum_type_generateur_ch_id: '160', tv_scop_id: 15 };

    scopOrCop(di, de, {}, 'h1a', null, 'ch');

    expect(errorSpy).not.toHaveBeenCalled();
    expect(de.tv_scop_id).toBe(15);
    errorSpy.mockRestore();
  });

  test('aucune ligne trouvée : ni rg ni rg_dep ne sont définis', () => {
    tv.mockReturnValue(null);
    const di = {};
    const de = { enum_type_generateur_ch_id: '160' };

    scopOrCop(di, de, {}, 'h1a', null, 'ch');

    expect(di.rg).toBeUndefined();
    expect(di.rg_dep).toBeUndefined();
  });
});

/**
 * Table `scop` de l'observatoire DPE 2.7 (effet au 01/01/2027) : les ventilo-convecteurs à eau
 * (46 à 49) et murs chauffants (41) rejoignent la ligne « Planchers / Plafonds ». Pour un DPE
 * antérieur, la méthode ne connaît que « Planchers / Plafonds » (émetteurs 11 à 18) et « Autres ».
 * Verdict Olivier (#351) : pas de rétroactivité, critère enum_version_id puis date d'établissement.
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §12.4.2 (arrêté du 31/03/2021 consolidé au 01/10/2025)
 */
describe('isTableScopDpe27Applicable', () => {
  test.each([
    [{ enum_version_id: '2.4', date_etablissement_dpe: '2025-02-18' }, false],
    [{ enum_version_id: '2.6', date_etablissement_dpe: '2027-02-01' }, false],
    [{ enum_version_id: '2.7', date_etablissement_dpe: '2026-12-31' }, true],
    [{ enum_version_id: '3.0' }, true],
    [{ date_etablissement_dpe: '2026-12-31' }, false],
    [{ date_etablissement_dpe: '2027-01-01' }, true],
    [{}, true],
    [undefined, true]
  ])('%j => %s', (administratif, attendu) => {
    expect(isTableScopDpe27Applicable(administratif)).toBe(attendu);
  });
});

describe('scopOrCop - émetteurs rattachés aux planchers / plafonds en DPE 2.7 (#351)', () => {
  test('liste des émetteurs concernés', () => {
    expect(EMETTEURS_PLANCHERS_PLAFONDS_A_PARTIR_DPE_2_7).toEqual(['41', '46', '47', '48', '49']);
  });

  test.each(['41', '46', '47', '48', '49'])(
    'DPE < 2.7, émetteur %s : ligne « autre » de la table scop',
    (ed_id) => {
      tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '2.8', tv_scop_id: '10' });
      const di = {};
      const de = { enum_type_generateur_ch_id: '7' };

      scopOrCop(di, de, {}, '1', ed_id, 'ch', false);

      expect(tv).toHaveBeenCalledWith('scop', {
        enum_zone_climatique_id: '1',
        enum_type_generateur_ch_id: '7',
        type_emetteur: '^autre$'
      });
      expect(di.scop).toBe(2.8);
      expect(de.tv_scop_id).toBe(10);
    }
  );

  test('DPE ≥ 2.7, émetteur 47 : identifiant d’émission conservé (nouvelle table)', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '3.2', tv_scop_id: '14' });
    const di = {};
    const de = { enum_type_generateur_ch_id: '7' };

    scopOrCop(di, de, {}, '1', '47', 'ch', true);

    expect(tv).toHaveBeenCalledWith('scop', {
      enum_zone_climatique_id: '1',
      enum_type_generateur_ch_id: '7',
      enum_type_emission_distribution_id: '47'
    });
    expect(di.scop).toBe(3.2);
  });

  test('DPE < 2.7, plancher chauffant (13) : identifiant d’émission conservé', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '3.2', tv_scop_id: '14' });
    const di = {};
    const de = { enum_type_generateur_ch_id: '7' };

    scopOrCop(di, de, {}, '1', '13', 'ch', false);

    expect(tv).toHaveBeenCalledWith('scop', {
      enum_zone_climatique_id: '1',
      enum_type_generateur_ch_id: '7',
      enum_type_emission_distribution_id: '13'
    });
  });

  test('par défaut (paramètre absent) : nouvelle table', () => {
    tv.mockReturnValue({ scop_ou_cop: 'scop', scop: '3.2', tv_scop_id: '14' });
    scopOrCop({}, { enum_type_generateur_ch_id: '7' }, {}, '1', '47', 'ch');
    expect(tv.mock.calls[0][1].enum_type_emission_distribution_id).toBe('47');
  });
});
