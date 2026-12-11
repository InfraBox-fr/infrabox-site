// Web Worker de TYPE MODULE (Pyodide 314 refuse les Workers classiques, EPREUVE.md § 1).
// Pyodide 314.0.8 est pris d'abord sur le site lui-même (../pyodide/), puis sur le CDN jsDelivr (même version) ;
// le code Python du module vient du site. Le calcul tourne ici : la page ne fige jamais.
// Messages : {id, action, args} → {id, ok, valeur | erreur, code} ; pendant le chargement : {etape, source}.
// Codes d'erreur courts (affichés à l'usager pour son service informatique, voir js/diagnostic.mjs) :
//   IT-WASM    WebAssembly absent ou interdit dans ce navigateur
//   IT-MOTEUR  aucune source n'a livré le moteur (pyodide.mjs, .wasm, bibliothèque Python)
//   IT-NOYAU   le code Python d'InfraTrafic n'a pas pu être lu sur le site
//   IT-EXPORT  les bibliothèques du PDF ou de l'Excel n'ont pas pu être téléchargées
import * as N from "./noyau.mjs";

const base = new URL("../", self.location.href).href;           // dossier du module
const SOURCES = [
  { nom: "site", url: base + "pyodide/" },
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
      const { loadPyodide } = await import(s.url + "pyodide.mjs");
      const py = await loadPyodide({ indexURL: s.url, packageBaseUrl: s.url });
      sourceRetenue = s.nom;
      return py;
    } catch (e) {
      echecs.push(`${s.nom} : ${String((e && e.message) || e).slice(0, 200)}`);
    }
  }
  const wasm = echecs.some((m) => /wasm|WebAssembly|CompileError|LinkError/i.test(m));
  throw new ErreurCodee(wasm ? "IT-WASM" : "IT-MOTEUR", echecs.join(" | "));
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
    if (/fetch|network|Failed to load|HTTP/i.test(String(e && e.message))) throw new ErreurCodee("IT-EXPORT", e.message);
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
    self.postMessage({ id, ok: false, code: (e && e.code) || "", erreur: String((e && e.message) || e).slice(-1500) });
  }
};
