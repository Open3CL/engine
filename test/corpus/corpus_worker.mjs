import { set_bug_for_bug_compat, set_tv_match_optimized_version } from '../../src/utils.js';
import { calcul_3cl } from '../../src/index.js';
import { existsSync, writeFileSync } from 'node:fs';
import enums from '../../src/enums.js';
import { readFileSync } from 'fs';
import { get } from 'lodash-es';
import { parentPort } from 'node:worker_threads';
import { hrtime } from 'node:process';
import {
  DPE_PROPERTIES_TO_CHECK,
  DPE_PROPERTIES_TO_VALIDATE,
  setLoggerOff,
  setLoggerOn
} from './corpus_utils.js';
import { UploadDpeToObjectStorage } from './upload-dpe-to-object-storage.js';
import { parseJsonWithDuplicateKeys } from './parse-json-duplicate-keys.js';

const DIFF_VALUE_THRESHOLD = 5;

/**
 * Préfixe des sorties `ep_conso_5_usages*` à comparer selon le coefficient EP en vigueur à la date
 * d'établissement du DPE : 2,3 avant le 01/01/2026, 1,9 en 2026, 1,7 (sortie principale) ensuite.
 * @param dateEtablissementDpe {string}
 * @return {string|null} préfixe `coeff_x_y_`, ou null pour la sortie principale
 */
export const prefixeCoeffEp = (dateEtablissementDpe) => {
  const date = new Date(dateEtablissementDpe);
  if (date < new Date('2026-01-01')) return 'coeff_2_3_';
  if (date < new Date('2027-01-01')) return 'coeff_1_9_';
  return null;
};

/**
 * Chemin de la propriété de sortie Open3CL à comparer à la propriété du DPE d'origine.
 * @param inputPropertyPath {string}
 * @param prefixe {string|null} cf. prefixeCoeffEp
 * @return {string}
 */
export const outputPropertyPathFor = (inputPropertyPath, prefixe) => {
  if (prefixe && inputPropertyPath.includes('ep_conso_5_usages')) {
    return inputPropertyPath.replace('ep_conso_5_usages', `${prefixe}ep_conso_5_usages`);
  }
  return inputPropertyPath;
};

const dpeStorageClient = new UploadDpeToObjectStorage();

/**
 * Ajout des informations id et label des générateurs ECS et CH dans le fichier de sortie.
 *
 * Pousse TOUJOURS 4 valeurs par type (id/label du générateur de la 1re puis de la 2e
 * installation), vides si l'installation ou le générateur est absent : le CSV est positionnel,
 * une valeur manquante décalerait toutes les colonnes suivantes par rapport à l'en-tête
 * (cf. OUTPUT_CSV_HEADERS). Cas réel : DPE immeuble sans installation ECS
 * (`installation_ecs_collection: ""`).
 *
 * @param inputDpe {FullDpe}
 * @param csvOutputDpe {Array}
 */
export const addGenerateurs = (inputDpe, csvOutputDpe) => {
  ['ecs', 'chauffage'].forEach((type) => {
    const typeGenerateur = `type_generateur_${type === 'ecs' ? 'ecs' : 'ch'}`;
    const generateurCollection = `generateur_${type}_collection`;
    const generateur = `generateur_${type}`;

    const installations =
      inputDpe.logement?.[`installation_${type}_collection`]?.[`installation_${type}`];

    [0, 1].forEach((index) => {
      const generateurId =
        installations?.[index]?.[generateurCollection]?.[generateur]?.[0]?.donnee_entree?.[
          `enum_${typeGenerateur}_id`
        ];

      csvOutputDpe.push(generateurId ?? '');
      csvOutputDpe.push(
        generateurId !== undefined && generateurId !== null
          ? (enums[typeGenerateur]?.[generateurId] ?? '')
          : ''
      );
    });
  });
};

/**
 * @param inputDpe {FullDpe}
 * @param outputDpe {FullDpe}
 * @param inputPropertyPath {string}
 * @param outputPropertyPath {string}
 * @param dpeOutput {any}
 * @return {number}
 */
const getDpeOutputValueDiff = (
  inputDpe,
  outputDpe,
  inputPropertyPath,
  outputPropertyPath,
  dpeOutput
) => {
  let originalValue = parseFloat(get(inputDpe, inputPropertyPath));
  const outputValue = outputDpe ? parseFloat(get(outputDpe, outputPropertyPath)) : undefined;

  if (inputPropertyPath.indexOf('m2') !== -1) {
    originalValue = Math.floor(originalValue);
  }

  const diff =
    originalValue !== 0
      ? Number(((Math.abs(originalValue - outputValue) / originalValue) * 100).toFixed(2))
      : outputValue === 0
        ? 0
        : 100;

  if (dpeOutput) {
    dpeOutput.push(originalValue);
    dpeOutput.push(isNaN(outputValue) ? 'ERROR' : outputValue);
    dpeOutput.push(isNaN(diff) ? 'ERROR' : diff);
  }

  return diff;
};

/**
 * @param inputDpe {FullDpe}
 * @param dpeOutputs {object[]}
 */
const runEngineAndVerifyOutput = (inputDpe, dpeOutputs) => {
  /** @type {FullDpe} **/
  let outputDpe;
  let csvOutputDpe = [
    inputDpe.numero_dpe,
    inputDpe.logement.caracteristique_generale.enum_methode_application_dpe_log_id,
    inputDpe.administratif.enum_version_id,
    inputDpe.administratif.diagnostiqueur.version_logiciel,
    inputDpe.administratif.diagnostiqueur.version_moteur_calcul
  ];

  addGenerateurs(inputDpe, csvOutputDpe);

  setLoggerOff(true);
  try {
    /**
     * @type {FullDpe}
     */
    set_bug_for_bug_compat();
    set_tv_match_optimized_version();

    /**
     * Le clone défensif est fait AVANT de démarrer le chronomètre : on mesure le moteur seul,
     * pas la copie de l'entrée — sur un gros DPE elle peut coûter plus cher que le calcul.
     */
    const dpeToCompute = structuredClone(inputDpe);
    const startTime = hrtime.bigint();
    // Analyse du corpus ADEME : reprise des valeurs choisies par le logiciel de saisie (ligne
    // q4pa_conv) pour reproduire les résultats des DPE.
    outputDpe = calcul_3cl(dpeToCompute, { sanitize: true, compat_for_corpus_analysis: true });
    parentPort.postMessage({
      action: 'addDpeElapsedTime',
      elapsedMs: Number(hrtime.bigint() - startTime) / 1e6
    });
  } catch {
    parentPort.postMessage({ action: 'addFailedDpe', dpeCode: inputDpe.numero_dpe });
  }

  if (inputDpe.administratif.enum_modele_dpe_id !== '1') {
    parentPort.postMessage({ action: 'incrementInvalidDpeVersion' });
    return;
  }
  setLoggerOn(true);

  let isValid = true;

  const prefixe = prefixeCoeffEp(inputDpe.administratif.date_etablissement_dpe);

  DPE_PROPERTIES_TO_CHECK.forEach((inputPropertyPath) => {
    const properties = inputPropertyPath.split('.');
    const property = properties[properties.length - 1];
    const outputPropertyPath = outputPropertyPathFor(inputPropertyPath, prefixe);

    const diff = getDpeOutputValueDiff(
      inputDpe,
      outputDpe,
      inputPropertyPath,
      outputPropertyPath,
      csvOutputDpe
    );
    if (diff < DIFF_VALUE_THRESHOLD) {
      parentPort.postMessage({
        action: 'incrementCheckPropertyThreshold',
        property
      });
    }
  });

  DPE_PROPERTIES_TO_VALIDATE.forEach((propertyPath) => {
    const propertySegments = propertyPath.split('#');

    // Si plusieurs champs à valider, au moins un d'entre eux doit être valide
    const isDiffBelowThreshold = propertySegments.some((inputPropertyPath) => {
      const outputPropertyPath = outputPropertyPathFor(inputPropertyPath, prefixe);

      const diff = getDpeOutputValueDiff(
        inputDpe,
        outputDpe,
        inputPropertyPath,
        outputPropertyPath,
        null
      );
      return diff <= DIFF_VALUE_THRESHOLD;
    });

    if (!isDiffBelowThreshold) {
      isValid = false;
    }
  });

  if (isValid) {
    csvOutputDpe.push('OK');
    parentPort.postMessage({ action: 'incrementAllChecksThreshold' });
  } else {
    csvOutputDpe.push('KO');
    parentPort.postMessage({ action: 'addDpeExceedThresholdInList', dpeCode: inputDpe.numero_dpe });
  }

  dpeOutputs.push(csvOutputDpe);
};

const waitFor = (milliseconds) => {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
};

/**
 * @param dpeCode {string}
 * @return {Promise<string>}
 */
/**
 * Les appels ADEME restent séquentiels (par worker) pour respecter DOWNLOAD_DPE_WAIT,
 * même quand plusieurs DPE du chunk sont téléchargés en parallèle.
 * @type {Promise<unknown>}
 */
let ademeQueue = Promise.resolve();

/**
 * @param dpeCode {string}
 * @return {Promise<string>}
 */
const downloadDpeFromAdemeThrottled = (dpeCode) => {
  const download = ademeQueue.then(() => downloadDpeFromAdeme(dpeCode));
  ademeQueue = download.catch(() => {});
  return download;
};

const downloadDpeFromAdeme = (dpeCode) => {
  if (!process.env.ADEME_API_CLIENT_ID) {
    throw new Error('Environment variable ADEME_API_CLIENT_ID not set');
  }
  if (!process.env.ADEME_API_CLIENT_SECRET) {
    throw new Error('Environment variable ADEME_API_CLIENT_SECRET not set');
  }
  return waitFor(process.env.DOWNLOAD_DPE_WAIT || 1000).then(() => {
    return fetch(`https://api-externe.ademe.fr/api/v1/pub/dpe/${dpeCode}`, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        client_id: process.env.ADEME_API_CLIENT_ID,
        client_secret: process.env.ADEME_API_CLIENT_SECRET
      }
    }).then(async (resp) => {
      if (resp.status !== 200) {
        /** @type {{message: string}} **/
        const errorPayload = await resp.json();
        throw new Error(
          `Could not retrieve DPE: ${dpeCode}, code: ${resp.status}, reason: ${errorPayload.message}`
        );
      }
      return resp.text();
    });
  });
};

const downloadDpe = async (dpeCode, dpeFilePath) => {
  // Try to download from object storage
  let dpeFileContent = await dpeStorageClient.getFile(dpeCode);
  if (!dpeFileContent) {
    // Then try to download from ademe
    dpeFileContent = await downloadDpeFromAdemeThrottled(dpeCode);

    // Then write the downloaded file into object storage (no need to wait for it)
    dpeStorageClient.writeFile(dpeCode, dpeFileContent);
  }

  // Cache locally so the next runs read from disk instead of the network.
  // Les clés dupliquées de l'API ADEME sont normalisées en tableaux avant écriture.
  try {
    dpeFileContent = JSON.stringify(parseJsonWithDuplicateKeys(dpeFileContent));
    writeFileSync(dpeFilePath, dpeFileContent, { encoding: 'utf8' });
  } catch (error) {
    console.error(`Http response is not a valid dpe json format for ${dpeCode}`, error.message);
  }
  return dpeFileContent;
};

/**
 * @param dpeCode {string}
 * @param dpesFilePath {string}
 * @return {Promise<string>}
 */
const readOrDownloadDpe = async (dpeCode, dpesFilePath) => {
  const filePath = `${dpesFilePath}/${dpeCode}.json`;
  if (!existsSync(filePath)) {
    return await downloadDpe(dpeCode, filePath);
  } else {
    return Promise.resolve(readFileSync(filePath, { encoding: 'utf8' }));
  }
};

/**
 * Nombre de DPE d'un chunk lus / téléchargés en parallèle dans un même worker.
 * Le calcul moteur reste synchrone : le parallélisme porte sur les I/O (disque, object storage).
 */
const DPE_CONCURRENCY = Number(process.env.DPE_CONCURRENCY) || 20;

/**
 * @param data {{dpeCode: string}}
 * @param dpesToExclude {string[]}
 * @param dpesFilePath {string}
 * @return {Promise<any[]>}
 */
const processDpe = async (data, dpesToExclude, dpesFilePath) => {
  const dpeOutputs = [];
  try {
    /** @type {string} **/
    const dpeJsonContent = await readOrDownloadDpe(data.dpeCode, dpesFilePath).then((result) => {
      parentPort.postMessage({ action: 'fileProcessed' });
      return result;
    });

    /**
     * Les fichiers issus de l'API ADEME répètent la clé de chaque élément d'une collection :
     * JSON.parse n'en garderait que le dernier.
     * @type {FullDpe}
     */
    let dpe = parseJsonWithDuplicateKeys(dpeJsonContent);
    if (dpe.dpe) {
      dpe = dpe.dpe;
    }
    if (dpe.administratif.enum_version_id !== '1.1') {
      parentPort.postMessage({ action: 'incrementTotalReport' });

      if (dpesToExclude.includes(dpe.numero_dpe)) {
        parentPort.postMessage({ action: 'incrementExcludedDpe' });
        console.log(`Exclusion du DPE ${dpe.numero_dpe}.`);
      } else {
        runEngineAndVerifyOutput(dpe, dpeOutputs);
      }
    } else {
      parentPort.postMessage({ action: 'incrementInvalidDpeVersion' });
    }
  } catch (ex) {
    console.error(ex);
    parentPort.postMessage({ action: 'decrementTotalReport' });
    dpeOutputs.push([data.dpeCode, 'true']);
  }
  return dpeOutputs;
};

/**
 *
 * @param chunk {{dpeCode: string}[]}
 * @param dpesToExclude {string[]}
 * @param dpesFilePath {string}
 * @return {Promise<any[]>}
 */
export default async function ({ chunk, dpesToExclude, dpesFilePath = [] }) {
  // Résultats indexés par position pour conserver l'ordre du chunk dans le rapport
  /** @type {any[][]} **/
  const results = new Array(chunk.length);
  let next = 0;

  const lanes = Array.from({ length: Math.min(DPE_CONCURRENCY, chunk.length) }, async () => {
    while (next < chunk.length) {
      const index = next++;
      results[index] = await processDpe(chunk[index], dpesToExclude, dpesFilePath);
    }
  });
  await Promise.all(lanes);

  return results.flat();
}
