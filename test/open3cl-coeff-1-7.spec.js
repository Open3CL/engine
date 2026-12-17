import { describe, expect, test } from 'vitest';
import { getAdemeFileJsonOrDownload, CORPUS_ANALYSIS_OPTIONS } from './test-helpers.js';
import { calcul_3cl } from '../src/index.js';

/**
 * Coefficient de conversion en énergie primaire de l'électricité : 1,7 au 01/01/2027 (#176).
 * La sortie principale est calculée avec 1,7 ; les sorties à 1,9 (DPE 2026) et 2,3 (avant 2026)
 * restent exposées sous les préfixes `coeff_1_9_` et `coeff_2_3_`.
 * @link {https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054747079}
 */
describe('Open3cl coefficient EP 1,7 effectif (janvier 2027)', () => {
  // Valeurs de référence de régression (sortie principale à 1,7 / sortie à 1,9 / classe à 2,3) :
  // identiques aux anciennes sorties `coeff_1_7_*` et à l'ancienne sortie principale (1,9).
  test.each([
    ['2369E2791083C', 'F', 37081.88236029857, 351, 'F', 41444.456755627805, 392, 'G'],
    ['2513E1166911W', 'B', 4071.2875971857534, 87, 'B', 4550.262608619372, 97, 'C'],
    ['2528E1249844E', 'A', 2051.846404327853, 33, 'A', 2293.2400989546586, 37, 'A'],
    ['2464E1799476F', 'E', 34070.02628956188, 256, 'E', 37084.065631412544, 278, 'E']
  ])(
    'dpe %s : sortie principale à 1,7, sortie 1,9 et 2,3 préfixées',
    async (code, classe17, ep17, m2_17, classe19, ep19, m2_19, classe23) => {
      const inputDpe = await getAdemeFileJsonOrDownload(code);
      const outputDpe = calcul_3cl(structuredClone(inputDpe), CORPUS_ANALYSIS_OPTIONS);
      const ep = outputDpe.logement.sortie.ep_conso;

      expect(ep.classe_bilan_dpe).toBe(classe17);
      expect(ep.ep_conso_5_usages).toBeCloseTo(ep17, 6);
      expect(ep.ep_conso_5_usages_m2).toBe(m2_17);

      expect(ep.coeff_1_9_classe_bilan_dpe).toBe(classe19);
      expect(ep.coeff_1_9_ep_conso_5_usages).toBeCloseTo(ep19, 6);
      expect(ep.coeff_1_9_ep_conso_5_usages_m2).toBe(m2_19);

      expect(ep.coeff_2_3_classe_bilan_dpe).toBe(classe23);

      // Coefficient plus faible => conso EP plus faible
      expect(ep.ep_conso_5_usages).toBeLessThan(ep.coeff_1_9_ep_conso_5_usages);
      expect(ep.coeff_1_9_ep_conso_5_usages).toBeLessThan(ep.coeff_2_3_ep_conso_5_usages);

      // Compatibilité ascendante : alias de la sortie principale
      expect(ep.coeff_1_7_ep_conso_5_usages).toBe(ep.ep_conso_5_usages);
      expect(ep.coeff_1_7_ep_conso_5_usages_m2).toBe(ep.ep_conso_5_usages_m2);
      expect(ep.coeff_1_7_classe_bilan_dpe).toBe(ep.classe_bilan_dpe);
      expect(ep.ep_conso_5_usages_2027).toBe(ep.ep_conso_5_usages);
      expect(ep.ep_conso_5_usages_2027_m2).toBe(ep.ep_conso_5_usages_m2);
      expect(ep.classe_bilan_dpe_2027).toBe(ep.classe_bilan_dpe);
    }
  );
});
