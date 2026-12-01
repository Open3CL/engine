import { requestInput, requestInputID } from './utils.js';

const pvent_moy_maison = {
  'simple flux auto': {
    0: 65,
    1: 35
  },
  'simple flux hygro': {
    0: 50,
    1: 15
  },
  'double flux': {
    0: 80,
    1: 35
  }
};

const pvent_immeuble = {
  'simple flux auto': {
    0: 0.46,
    1: 0.25
  },
  'simple flux hygro': {
    0: 0.46,
    1: 0.25
  },
  'double flux': {
    0: 1.1,
    1: 0.6
  }
};

/**
 * Ratio du temps d'utilisation du mode mécanique d'une ventilation hybride (valeurs tabulées).
 * Les valeurs arrondies de la méthode sont appliquées telles quelles (et non 14/168 ou 28/168),
 * comme dans le moteur de référence (Calcul_ventilation.cs, Calcul_Paux : 0,083 / 0,167).
 * @see Methode_de_calcul_3CL_DPE_2021-338.pdf - §5, page 42
 */
export const RATIO_HYBRIDE_INDIVIDUEL = 0.083;
export const RATIO_HYBRIDE_COLLECTIF = 0.167;

/**
 * 5 - Calcul des consommations d’auxiliaires de ventilation
 * Retourne le coefficient en fonction du type d'habitation et du type de ventilation
 * @param {string} th Type d'habitation (maison ou autre)
 * @param {boolean} hybride Ventilation hybride ou pas
 *
 * @return {number}
 */
function getCoefficient(th, hybride) {
  if (!hybride) {
    return 1;
  }
  return th === 'maison' ? RATIO_HYBRIDE_INDIVIDUEL : RATIO_HYBRIDE_COLLECTIF;
}

/**
 * Familles de ventilation par `enum_type_ventilation_id` (et non par libellé : les libellés de
 * `enum_tables.xlsx` évoluent d'une version de l'observatoire à l'autre, cf. #351).
 */
const VENTILATIONS_SANS_AUXILIAIRE = [1, 2, 25, 34, 35, 36, 37, 38];
const VENTILATIONS_HYBRIDES = [26, 27, 28, 29, 30, 31];
const VENTILATIONS_SIMPLE_FLUX_AUTO = [3, 4, 5, 6, 10, 11, 12, 32, 33];
const VENTILATIONS_SIMPLE_FLUX_HYGRO = [7, 8, 9, 13, 14, 15, 16, 17, 18];
const VENTILATIONS_DOUBLE_FLUX = [19, 20, 21, 22, 23, 24];

export default function calc_pvent(di, de, du, th) {
  const typeVentilationId = Number(requestInputID(de, du, 'type_ventilation'));
  let post_2012 = requestInput(de, du, 'ventilation_post_2012', 'bool');

  // can't calculate without these
  if (!typeVentilationId || post_2012 === undefined) return;

  let hybride = false;
  let type;
  if (VENTILATIONS_SANS_AUXILIAIRE.includes(typeVentilationId)) {
    di.conso_auxiliaire_ventilation = 0;
    return;
  } else if (VENTILATIONS_HYBRIDES.includes(typeVentilationId)) {
    hybride = true;
    post_2012 = 0;
    /**
     * @see Methode_de_calcul_3CL_DPE_2021-338.pdf, pages 41-42
     * Les consommations d’auxiliaires pour une VMC hybride correspondent aux consommations d’une VMC
     * classique autoréglable de 2001 à 2012 multipliées par le ratio du temps d’utilisation
     */
    type = 'simple flux auto';
  } else if (VENTILATIONS_SIMPLE_FLUX_AUTO.includes(typeVentilationId)) {
    type = 'simple flux auto';
  } else if (VENTILATIONS_SIMPLE_FLUX_HYGRO.includes(typeVentilationId)) {
    type = 'simple flux hygro';
  } else if (VENTILATIONS_DOUBLE_FLUX.includes(typeVentilationId)) {
    type = 'double flux';
  } else {
    console.warn('type_ventilation inconnu:', typeVentilationId);
    return;
  }

  const coef = getCoefficient(th, hybride);
  if (th === 'maison') {
    di.pvent_moy = pvent_moy_maison[type][post_2012] * coef;
  } else {
    const pvent = pvent_immeuble[type][post_2012];
    const sv = requestInput(de, du, 'surface_ventile', 'float');
    di.pvent_moy = pvent * di.qvarep_conv * sv * coef;
  }
  di.conso_auxiliaire_ventilation = 8.76 * di.pvent_moy;
}
