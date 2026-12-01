import { beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * `requestInput` / `requestInputID` sont mockés en simples passe-plats : ils retournent la valeur
 * portée par les données d'entrée `de` pour le champ demandé. Cela isole `calc_pvent` de `utils`.
 */
vi.mock('./utils.js', () => ({
  set_bug_for_bug_compat: vi.fn(),
  requestInput: (de, du, field) => de[field],
  requestInputID: (de, du, field) => de[`enum_${field}_id`]
}));

const {
  default: calc_pvent,
  RATIO_HYBRIDE_INDIVIDUEL,
  RATIO_HYBRIDE_COLLECTIF
} = await import('./5_conso_ventilation.js');

/**
 * 5. Consommation des auxiliaires de ventilation
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §5, pages 41-42
 */
describe('calc_pvent - consommation des auxiliaires de ventilation', () => {
  let di;
  let du;

  beforeEach(() => {
    di = {};
    du = {};
  });

  test('ne calcule rien si le type de ventilation est indéfini', () => {
    calc_pvent(di, { ventilation_post_2012: 0 }, du, 'maison');
    expect(di).toEqual({});
  });

  test('ne calcule rien si ventilation_post_2012 est indéfini', () => {
    calc_pvent(di, { enum_type_ventilation_id: '25' }, du, 'maison');
    expect(di).toEqual({});
  });

  test('type de ventilation inconnu : aucun calcul, sans erreur', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    calc_pvent(di, { enum_type_ventilation_id: '99', ventilation_post_2012: 0 }, du, 'maison');
    expect(di).toEqual({});
    expect(warn).toHaveBeenCalledWith('type_ventilation inconnu:', 99);
    warn.mockRestore();
  });

  test('ventilation naturelle : consommation nulle', () => {
    const de = { enum_type_ventilation_id: '25', ventilation_post_2012: 0 };
    calc_pvent(di, de, du, 'maison');
    expect(di.conso_auxiliaire_ventilation).toBe(0);
  });

  test('accepte un identifiant numérique', () => {
    calc_pvent(di, { enum_type_ventilation_id: 6, ventilation_post_2012: 1 }, du, 'maison');
    expect(di.pvent_moy).toBe(35);
  });

  test('maison, VMC simple flux auto après 2012 (6) : Pvent = 35 W', () => {
    const de = { enum_type_ventilation_id: '6', ventilation_post_2012: 1 };
    calc_pvent(di, de, du, 'maison');
    // pvent_moy_maison['simple flux auto'][1] * coef(non hybride = 1) = 35
    expect(di.pvent_moy).toBe(35);
    expect(di.conso_auxiliaire_ventilation).toBeCloseTo(8.76 * 35, 10);
  });

  test('maison, VMC double flux sans échangeur avant 2013 (23) : Pvent = 80 W', () => {
    const de = { enum_type_ventilation_id: '23', ventilation_post_2012: 0 };
    calc_pvent(di, de, du, 'maison');
    expect(di.pvent_moy).toBe(80);
  });

  test("maison, ventilation hybride (28) : ratio de temps d'utilisation tabulé (0,083)", () => {
    const de = { enum_type_ventilation_id: '28', ventilation_post_2012: 1 };
    calc_pvent(di, de, du, 'maison');
    // hybride => type 'simple flux auto', post_2012 forcé à 0, coef = 0,083 (valeur tabulée §5 p.42)
    expect(di.pvent_moy).toBeCloseTo(65 * 0.083, 10);
  });

  test('immeuble, VMC double flux (21) : Pvent proratisé au débit et à la surface ventilée', () => {
    di.qvarep_conv = 2;
    const de = { enum_type_ventilation_id: '21', ventilation_post_2012: 0, surface_ventile: 50 };
    calc_pvent(di, de, du, 'immeuble');
    // pvent_immeuble['double flux'][0] * qvarep_conv * surface_ventile * coef(1) = 1.1 * 2 * 50
    expect(di.pvent_moy).toBeCloseTo(1.1 * 2 * 50, 10);
    expect(di.conso_auxiliaire_ventilation).toBeCloseTo(8.76 * 110, 10);
  });

  test("immeuble, ventilation hybride (27) : ratio de temps d'utilisation collectif tabulé (0,167)", () => {
    // Branche `th !== 'maison'` du ratio hybride (0,167 au lieu de 0,083)
    di.qvarep_conv = 2;
    const de = { enum_type_ventilation_id: '27', ventilation_post_2012: 1, surface_ventile: 50 };
    calc_pvent(di, de, du, 'immeuble');
    // hybride => type 'simple flux auto', post_2012 forcé à 0 => pvent_immeuble = 0.46
    expect(di.pvent_moy).toBeCloseTo(0.46 * 2 * 50 * 0.167, 10);
  });

  test('ventilation hybride : ratios tabulés de la méthode, pas 14/168 ni 28/168', () => {
    // @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §5 page 42 (Collectif 0,167 / individuel 0,083)
    expect(RATIO_HYBRIDE_INDIVIDUEL).toBe(0.083);
    expect(RATIO_HYBRIDE_COLLECTIF).toBe(0.167);
    expect(RATIO_HYBRIDE_INDIVIDUEL).not.toBeCloseTo(14 / 168, 4);
    expect(RATIO_HYBRIDE_COLLECTIF).not.toBeCloseTo(28 / 168, 4);
  });

  test('appartement, ventilation hybride : ratio collectif (0,167) et consommation = 8,76 × Pvent', () => {
    // Valeur de référence : autotest CSTB APP4-0-13 (hybride, Qvarep 1,17, Sh 96 m²) =>
    // Pventmoy Tribu = 0,46 × 1,17 × 96 × 0,167 = 8,6284224 W
    di.qvarep_conv = 1.17;
    const de = { enum_type_ventilation_id: '28', ventilation_post_2012: 1, surface_ventile: 96 };
    calc_pvent(di, de, du, 'appartement');
    expect(di.pvent_moy).toBeCloseTo(8.6284224, 9);
    expect(di.conso_auxiliaire_ventilation).toBeCloseTo(8.76 * 8.6284224, 9);
  });
});

/**
 * Couverture exhaustive des `enum_type_ventilation_id` (1 à 38). Le routage se fait sur
 * l'identifiant et non sur le libellé, qui varie selon les versions de l'observatoire (#351) :
 * naturelle => conso nulle, sinon simple flux auto / hygro / double flux.
 */
describe('calc_pvent - routage de tous les types de ventilation', () => {
  // 1 aération par ouverture des fenêtres, 2 entrées d'air hautes et basses, 25 naturelle par
  // conduit, 34 naturelle par conduit hygro, 35 à 38 puits climatiques
  const naturelles = ['1', '2', '25', '34', '35', '36', '37', '38'];

  test.each(naturelles)('ventilation naturelle (%s) : consommation nulle', (id) => {
    const di = {};
    calc_pvent(di, { enum_type_ventilation_id: id, ventilation_post_2012: 0 }, {}, 'maison');
    expect(di.conso_auxiliaire_ventilation).toBe(0);
    expect(di.pvent_moy).toBeUndefined();
  });

  // 26 à 28 hybrides, 29 à 31 hybrides avec entrées d'air hygro
  const hybrides = ['26', '27', '28', '29', '30', '31'];

  test.each(hybrides)(
    'ventilation hybride (%s) : simple flux auto avec ratio 0,083 (maison)',
    (id) => {
      const di = {};
      // Même avec ventilation_post_2012 = 1, l'hybride force post_2012 = 0 (=> 65 W)
      calc_pvent(di, { enum_type_ventilation_id: id, ventilation_post_2012: 1 }, {}, 'maison');
      expect(di.pvent_moy).toBeCloseTo(65 * 0.083, 10);
    }
  );

  // 3 à 6 vmc sf auto réglable, 10 à 12 vmc sf gaz, 32 et 33 ventilation mécanique sur conduit existant
  const simpleFluxAuto = ['3', '4', '5', '6', '10', '11', '12', '32', '33'];

  test.each(simpleFluxAuto)('simple flux auto (%s) : 65 W (maison, avant 2012)', (id) => {
    const di = {};
    calc_pvent(di, { enum_type_ventilation_id: id, ventilation_post_2012: 0 }, {}, 'maison');
    expect(di.pvent_moy).toBe(65);
  });

  // 7 à 9 vmc sf hygro a, 13 à 15 vmc sf hygro b, 16 à 18 vmc basse pression
  const simpleFluxHygro = ['7', '8', '9', '13', '14', '15', '16', '17', '18'];

  test.each(simpleFluxHygro)('simple flux hygro (%s) : 50 W (maison, avant 2012)', (id) => {
    const di = {};
    calc_pvent(di, { enum_type_ventilation_id: id, ventilation_post_2012: 0 }, {}, 'maison');
    expect(di.pvent_moy).toBe(50);
  });

  // 19 à 24 vmc double flux
  const doubleFlux = ['19', '20', '21', '22', '23', '24'];

  test.each(doubleFlux)('double flux (%s) : 80 W (maison, avant 2012)', (id) => {
    const di = {};
    calc_pvent(di, { enum_type_ventilation_id: id, ventilation_post_2012: 0 }, {}, 'maison');
    expect(di.pvent_moy).toBe(80);
  });

  test('les 38 identifiants sont tous routés', () => {
    const tous = [...naturelles, ...hybrides, ...simpleFluxAuto, ...simpleFluxHygro, ...doubleFlux];
    expect(tous.map(Number).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 38 }, (_, i) => i + 1)
    );
  });
});
