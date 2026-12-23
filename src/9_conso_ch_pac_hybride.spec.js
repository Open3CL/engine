import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { calcul_3cl } from './engine.js';

/**
 * Issue #345 : PAC hybride en configuration 8 (chaudière en relève de PAC).
 * Le partage du besoin (0,8 / 0,2) est appliqué par le prorata de zone dans `9_chauffage.js` ;
 * il ne doit pas être cumulé avec le coefficient `coef_ch` de la configuration.
 * Test d'intégration sur la fixture du DPE 2595E0377407M (valeur publiée : 3432,8 kWh).
 */
describe('PAC hybride en relève de chaudière (cfg 8) - conso_ch', () => {
  test('le besoin est réparti une seule fois entre PAC et chaudière', () => {
    const dpe = JSON.parse(
      readFileSync(new URL('../test/fixtures/2595E0377407M.json', import.meta.url), 'utf8')
    );
    const res = calcul_3cl(dpe);
    const inst = res.logement.installation_chauffage_collection.installation_chauffage[0];
    const [pac, chaudiere] = inst.generateur_chauffage_collection.generateur_chauffage.map(
      (g) => g.donnee_intermediaire.conso_ch
    );

    // Valeurs de régression : PAC = 0,8 / SCOP, chaudière = 0,2 / rendement
    expect(pac).toBeCloseTo(2047.34, 1);
    expect(chaudiere).toBeCloseTo(1385.53, 1);
    expect(inst.donnee_intermediaire.conso_ch).toBeCloseTo(3432.87, 1);
  });
});
