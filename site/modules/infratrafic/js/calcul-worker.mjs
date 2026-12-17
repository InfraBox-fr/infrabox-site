// Web Worker de TYPE MODULE (Pyodide 314 refuse les Workers classiques).
// Pyodide 314.0.8 est pris d'abord sur le site lui-même (../pyodide/314.0.8/ : la version est dans le nom du dossier,
// que les navigateurs gardent un an, voir netlify.toml), puis sur le CDN jsDelivr (même version) ;
// le code Python du module vient du site. Le calcul tourne ici : la page ne fige jamais.
// Messages : {id, action, args} → {id, ok, valeur | erreur, code} ; pendant le chargement : {etape, source}.
// Codes d'erreur courts (affichés à l'usager pour son service informatique, voir js/diagnostic.mjs) :
//   IT-WASM    WebAssembly absent ou interdit dans ce navigateur
//   IT-MOTEUR  aucune source n'a livré le moteur (pyodide.mjs, .wasm, bibliothèque Python)
//   IT-NOYAU   le code Python d'InfraTrafic n'a pas pu être lu sur le site
//   IT-EXPORT  les bibliothèques du PDF ou de l'Excel n'ont pas pu être téléchargées
import * as N from "./noyau.mjs";
import { EMPREINTES_MOTEUR, verifier } from "./empreintes.mjs";

const base = new URL("../", self.location.href).href;           // dossier du module
const SOURCES = [
  { nom: "site", url: base + "pyodide/" + N.VERSION_PYODIDE + "/" },
  { nom: "cdn", url: N.CDN_PYODIDE },
];

class ErreurCodee extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const lire = async (p) => {
  let r;
  try { r = await fetch(base + p); } catch (e) { throw new ErreurCodee("IT-NOYAU", `${p} : ${e.message}`); }
  if (!r.ok) throw new ErreurCodee("IT-NOYAU", `${p} : HTTP ${r.status}`);
  return r.arrayBuffer();
};
let pyodide = null;
let pret = null;
let sourceRetenue = null;

async function chargerPyodide() {
  if (typeof WebAssembly !== "object") throw new ErreurCodee("IT-WASM", "WebAssembly absent");
  const echecs = [];
  for (const s of SOURCES) {
    self.postMessage({ etape: "Téléchargement du moteur de calcul…", source: s.nom });
    try {
      const py = await chargerVerifie(s.url);
      sourceRetenue = s.nom;
      return py;
    } catch (e) {
      echecs.push(`${s.nom} : ${String((e && e.message) || e).slice(0, 200)}`);
    }
  }
  const wasm = echecs.some((m) => /wasm|WebAssembly|CompileError|LinkError/i.test(m));
  throw new ErreurCodee(wasm ? "IT-WASM" : "IT-MOTEUR", echecs.join(" | "));
}

// Chaque fichier du moteur est téléchargé, vérifié (js/empreintes.mjs), puis donné à Pyodide depuis la mémoire :
// pyodide.mjs et pyodide.asm.mjs par des URL blob:, la bibliothèque standard par une URL blob:, le fichier de
// verrouillage par son contenu, et le .wasm en répondant à la seule requête de Pyodide pour ce fichier.
// Rien de ce que le navigateur exécute ne vient donc d'un octet non vérifié.
async function chargerVerifie(url) {
  const octets = {};
  await Promise.all(Object.entries(EMPREINTES_MOTEUR).map(async ([nom, attendue]) => {
    const r = await fetch(url + nom);
    if (!r.ok) throw new Error(`${nom} : HTTP ${r.status}`);
    octets[nom] = await verifier(nom, await r.arrayBuffer(), attendue);
  }));
  const blob = (nom, type) => URL.createObjectURL(new Blob([octets[nom]], { type }));
  const { loadPyodide } = await import(blob("pyodide.mjs", "text/javascript"));
  const createPyodideModule = (await import(blob("pyodide.asm.mjs", "text/javascript"))).default;
  const urlWasm = url + "pyodide.asm.wasm";
  const fetchOrigine = self.fetch;
  self.fetch = (u, ...a) => (String(u) === urlWasm
    ? Promise.resolve(new Response(octets["pyodide.asm.wasm"], { headers: { "Content-Type": "application/wasm" } }))
    : fetchOrigine(u, ...a));
  try {
    return await loadPyodide({
      indexURL: url, packageBaseUrl: url, createPyodideModule,
      stdLibURL: blob("python_stdlib.zip", "application/zip"),
      lockFileContents: JSON.parse(new TextDecoder().decode(octets["pyodide-lock.json"])),
    });
  } finally {
    self.fetch = fetchOrigine;
  }
}

function preparer() {
  pret ||= (async () => {
    const t0 = performance.now();
    pyodide = await chargerPyodide();
    self.postMessage({ etape: "Installation du moteur InfraTrafic…", source: sourceRetenue });
    const r = await N.installerNoyau(pyodide, lire);
    return { ...r, total_ms: performance.now() - t0, source: sourceRetenue,
             python: pyodide.runPython("import sys; sys.version.split()[0]"), pyodide: pyodide.version };
  })();
  pret.catch(() => { pret = null; });   // un nouvel essai reste possible
  return pret;
}

const exporter = (f) => async (a) => {
  try { return await f(a); } catch (e) {
    if (/fetch|network|Failed to load|HTTP|empreinte/i.test(String(e && e.message))) throw new ErreurCodee("IT-EXPORT", e.message);
    throw e;
  }
};

const ACTIONS = {
  preparer: () => preparer(),
  releve: (a) => N.chargerReleve(pyodide, a),
  proposer: (a) => N.proposer(pyodide, a),
  apercu: (a) => N.apercu(pyodide, a),
  calculer: (a) => {
    const r = N.calculer(pyodide, a);
    if (r.ok) N.preparerPdf(pyodide, lire).catch(() => {});   // ReportLab en tâche de fond après le 1er calcul
    return r;
  },
  csv: () => N.tableauCsv(pyodide),
  pdf: exporter((a) => N.notePdf(pyodide, lire, a && a.site)),
  xlsx: exporter(() => N.classeurXlsx(pyodide, lire)),
};

self.onmessage = async (ev) => {
  const { id, action, args } = ev.data || {};
  try {
    if (action !== "preparer") await preparer();
    const valeur = await ACTIONS[action](args);
    const transfert = valeur instanceof Uint8Array ? [valeur.buffer] : [];
    self.postMessage({ id, ok: true, valeur }, transfert);
  } catch (e) {
    const detail = String((e && e.message) || e);
    if (e && e.code) self.postMessage({ id, ok: false, code: e.code, erreur: detail.slice(-1500) });
    else {
      // Erreur Python imprévue : la trace reste dans la console, l'usager lit une phrase simple.
      console.error("InfraTrafic,", action, ":", detail);
      self.postMessage({ id, ok: false, code: "", erreur: "Ces réglages n'ont pas pu être traités. Vérifiez les valeurs saisies, ou repartez d'une nouvelle simulation." });
    }
  }
};
