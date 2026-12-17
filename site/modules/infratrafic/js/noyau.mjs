// Étapes Python communes au Worker du navigateur (calcul-worker.mjs) et aux essais du module.
// `pyodide` est déjà chargé ; `lire(chemin)` rend un ArrayBuffer d'un fichier du module.
import { FICHIERS_PYTHON } from "./fichiers-python.mjs";
import { EMPREINTES_ROUES, verifier } from "./empreintes.mjs";

export const VERSION_PYODIDE = "314.0.8";
// Pyodide est servi d'abord par le site lui-même (pyodide/<version>/, même domaine que la page : un réseau de mairie qui ouvre
// la page ouvre aussi le moteur), puis, à défaut, par le CDN jsDelivr à la même version épinglée.
export const CDN_PYODIDE = `https://cdn.jsdelivr.net/pyodide/v${VERSION_PYODIDE}/full/`;
const DOSSIER = "/home/pyodide/infratrafic";

// Roues servies avec le module (ni l'une ni l'autre n'est dans la distribution Pyodide).
const ROUE_REPORTLAB = "reportlab-5.1.3-py3-none-any.whl";
const ROUES_OPENPYXL = ["et_xmlfile-2.0.0-py3-none-any.whl", "openpyxl-3.1.5-py2.py3-none-any.whl"];

/** Écrit le code Python du module dans Pyodide et importe le point d'entrée. */
export async function installerNoyau(pyodide, lire) {
  const t0 = performance.now();
  const contenus = await Promise.all(FICHIERS_PYTHON.map((f) => lire("py/" + f)));
  FICHIERS_PYTHON.forEach((f, i) => {
    const chemin = `${DOSSIER}/${f}`;
    pyodide.FS.mkdirTree(chemin.slice(0, chemin.lastIndexOf("/")));
    pyodide.FS.writeFile(chemin, new Uint8Array(contenus[i]));
  });
  await pyodide.runPythonAsync(`import sys\nif ${JSON.stringify(DOSSIER)} not in sys.path: sys.path.insert(0, ${JSON.stringify(DOSSIER)})\nimport site_infratrafic`);
  return { noyau_ms: performance.now() - t0 };
}

function appelTexte(pyodide, expression, entree) {
  pyodide.globals.set("_entree_js", entree);
  try {
    return pyodide.runPython(`import site_infratrafic as _s\n${expression}`);
  } finally {
    pyodide.globals.delete("_entree_js");
  }
}

/** Le relevé (lignes de l'index, détails départementaux, fiches des sources) → catalogue Python. */
export function chargerReleve(pyodide, releve) {
  return JSON.parse(appelTexte(pyodide, "import json\njson.dumps(_s.charger_releve(json.loads(_entree_js)))", JSON.stringify(releve)));
}

/** Comptages proches classés par stations.stations_proches (code d'origine). */
export function proposer(pyodide, { lat, lon, type_voie, axe, type_jour }) {
  return JSON.parse(appelTexte(pyodide,
    "import json\n_a = json.loads(_entree_js)\njson.dumps(_s.proposer(_a['lat'], _a['lon'], _a['type_voie'], _a['axe'], _a['type_jour']), ensure_ascii=False)",
    JSON.stringify({ lat, lon, type_voie, axe: axe || "", type_jour: type_jour || "jo" })));
}

/** Calcul complet : {ok, donnees, resultats, complements} ou {ok: false, erreurs}. */
export function calculer(pyodide, etat) {
  return JSON.parse(appelTexte(pyodide, "_s.calculer_json(_entree_js)", JSON.stringify(etat)));
}

/** Trafic retenu à l'étape 2 : {ok, sens: [[24], [24]], infos}. */
export function apercu(pyodide, etat) {
  return JSON.parse(appelTexte(pyodide, "_s.apercu_json(_entree_js)", JSON.stringify(etat)));
}

export function tableauCsv(pyodide) {
  return pyodide.runPython("import site_infratrafic as _s\n_s.tableau_csv()");
}

async function installerRoues(pyodide, lire, roues, paquets) {
  await pyodide.loadPackage(["micropip", ...paquets]);
  for (const roue of roues) {
    pyodide.FS.writeFile("/tmp/" + roue, new Uint8Array(await verifier(roue, await lire("roues/" + roue), EMPREINTES_ROUES[roue])));
  }
  // deps=False : ReportLab 5.1.3 réclame Pillow ≥ 13, Pyodide fournit Pillow 12.2.
  await pyodide.runPythonAsync(`import micropip\nfor _r in ${JSON.stringify(roues)}:\n    await micropip.install("emfs:/tmp/" + _r, deps=False)`);
}

let reportlabPret = null, openpyxlPret = null;

/** ReportLab (roue servie avec le module) + Pillow et charset-normalizer de Pyodide. Une fois. */
export function preparerPdf(pyodide, lire) {
  reportlabPret ||= installerRoues(pyodide, lire, [ROUE_REPORTLAB], ["pillow", "charset-normalizer"])
    .then(() => pyodide.runPythonAsync("import note_site"));
  return reportlabPret;
}

/** openpyxl et et_xmlfile (roues servies avec le module). Une fois. */
export function preparerExcel(pyodide, lire) {
  openpyxlPret ||= installerRoues(pyodide, lire, ROUES_OPENPYXL, [])
    .then(() => pyodide.runPythonAsync("import classeur"));
  return openpyxlPret;
}

function octets(pyodide, expression, site) {
  pyodide.globals.set("_site_js", site || "");
  const r = pyodide.runPython(`import site_infratrafic as _s\n_s._DERNIER["etat"]["site"] = _site_js\n${expression}`);
  try {
    return r.toJs();
  } finally {
    r.destroy();
    pyodide.globals.delete("_site_js");
  }
}

/** Note PDF allégée du dernier calcul (Uint8Array). `site` : adresse du site imprimée en pied de page. */
export async function notePdf(pyodide, lire, site) {
  await preparerPdf(pyodide, lire);
  return octets(pyodide, "_s.note_pdf()", site);
}

/** Classeur Excel du dernier calcul (Uint8Array). */
export async function classeurXlsx(pyodide, lire) {
  await preparerExcel(pyodide, lire);
  return octets(pyodide, "_s.classeur()", "");
}
