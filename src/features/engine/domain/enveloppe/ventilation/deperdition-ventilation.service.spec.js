import { beforeEach, describe, expect, test, vi } from 'vitest';

/** `bug_for_bug_compat` et `compat_for_corpus_analysis` (utils.js) pilotés par le test. */
const state = vi.hoisted(() => ({ bug: false, compat: false }));
vi.mock('../../../../../utils.js', async (importOriginal) => ({
  ...(await importOriginal()),
  get bug_for_bug_compat() {
    return state.bug;
  },
  get compat_for_corpus_analysis() {
    return state.compat;
  }
}));

const { DeperditionVentilationService } = await import('./deperdition-ventilation.service.js');

/**
 * Tests unitaires isolés du calcul de Q4Paconv (`DeperditionVentilationService.q4paConv`).
 * Le store des tables de valeurs est remplacé par un double de test.
 *
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §4
 */

/** @type {DeperditionVentilationService} */
let service;
let tvStore;

const ctx = { enumPeriodeConstructionId: '1', typeHabitation: 'APPARTEMENT' };

describe('DeperditionVentilationService.q4paConv', () => {
  beforeEach(() => {
    tvStore = {
      getQ4paConv: vi.fn().mockReturnValue({ q4pa_conv: '4.6' }),
      getQ4paConvById: vi.fn()
    };
    service = new DeperditionVentilationService(tvStore);
    state.bug = false;
    state.compat = false;
  });

  test('Q4Pa mesuré saisi : utilisé directement', () => {
    expect(service.q4paConv({ q4pa_conv_saisi: 1.7 }, ctx, 0, 100, 0, 10, true)).toBe(1.7);
    expect(tvStore.getQ4paConv).not.toHaveBeenCalled();
  });

  test('avant 1948, menuiseries majoritairement avec joints : ligne « avec joints »', () => {
    service.q4paConv({}, ctx, 0, 100, 8, 2, false);
    expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', '1');
  });

  test('avant 1948, menuiseries sans joint : ligne sans critère de joints', () => {
    service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 0, 100, 0, 10, false);
    expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', undefined);
  });

  describe('presence_joint non exporté (issue #294)', () => {
    test('hors bug_for_bug_compat : la ligne du DPE est ignorée', () => {
      state.bug = false;
      state.compat = true;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '1' });

      service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 0, 100, 0, 10, true);

      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', undefined);
    });

    test('par défaut (sans compat_for_corpus_analysis) : la ligne du DPE est ignorée', () => {
      state.bug = true;
      state.compat = false;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '1' });

      service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 0, 100, 0, 10, true);

      expect(tvStore.getQ4paConvById).not.toHaveBeenCalled();
      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', undefined);
    });

    test('compat_for_corpus_analysis et ligne DPE « avec joints » : joints repris', () => {
      state.bug = true;
      state.compat = true;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '1' });

      service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 0, 100, 0, 10, true);

      expect(tvStore.getQ4paConvById).toHaveBeenCalledWith(12);
      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', '1');
    });

    test('compat_for_corpus_analysis mais presence_joint renseigné : pas de reprise', () => {
      state.bug = true;
      state.compat = true;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '1' });

      service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 0, 100, 0, 10, false);

      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', undefined);
    });

    test('compat_for_corpus_analysis et ligne DPE sans joints : pas de reprise', () => {
      state.bug = true;
      state.compat = true;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '' });

      service.q4paConv({ tv_q4pa_conv_id: 1 }, ctx, 0, 100, 0, 10, true);

      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '0', undefined);
    });

    test('surfaces majoritairement isolées : le critère des joints ne s’applique pas', () => {
      state.bug = true;
      state.compat = true;
      tvStore.getQ4paConvById.mockReturnValue({ presence_joints_menuiserie: '1' });

      service.q4paConv({ tv_q4pa_conv_id: 12 }, ctx, 100, 0, 0, 10, true);

      expect(tvStore.getQ4paConvById).not.toHaveBeenCalled();
      expect(tvStore.getQ4paConv).toHaveBeenCalledWith('1', 'APPARTEMENT', '1', undefined);
    });
  });
});

/**
 * Débits conventionnels lus dans la table `debits_ventilation`.
 * Depuis l'observatoire DPE 2.7, l'aération par ouverture des fenêtres porte son débit dans
 * `qvaerat_conv` (et `qvarep_conv` = 0) : le débit extrait retenu est la somme des deux (#351).
 */
describe('DeperditionVentilationService.debitsVentilation', () => {
  beforeEach(() => {
    tvStore = { getDebitsVentilation: vi.fn() };
    service = new DeperditionVentilationService(tvStore);
  });

  test('table historique (sans qvaerat_conv) : qvarep_conv inchangé', () => {
    tvStore.getDebitsVentilation.mockReturnValue({
      qvarep_conv: '1.2',
      qvasouf_conv: '0',
      smea_conv: '0'
    });
    expect(service.debitsVentilation('1')).toEqual({
      qvarep_conv: 1.2,
      qvasouf_conv: 0,
      smea_conv: 0
    });
  });

  test('aération par ouverture des fenêtres (DPE 2.7) : qvarep_conv + qvaerat_conv', () => {
    tvStore.getDebitsVentilation.mockReturnValue({
      qvarep_conv: '0',
      qvaerat_conv: '1.2',
      qvasouf_conv: '0',
      smea_conv: '0'
    });
    expect(service.debitsVentilation('1').qvarep_conv).toBe(1.2);
    expect(tvStore.getDebitsVentilation).toHaveBeenCalledWith('1');
  });

  test('ventilation mécanique (DPE 2.7) : qvaerat_conv nul, qvarep_conv inchangé', () => {
    tvStore.getDebitsVentilation.mockReturnValue({
      qvarep_conv: '1.5',
      qvaerat_conv: '0',
      qvasouf_conv: '1.2',
      smea_conv: '3'
    });
    expect(service.debitsVentilation('6')).toEqual({
      qvarep_conv: 1.5,
      qvasouf_conv: 1.2,
      smea_conv: 3
    });
  });
});
