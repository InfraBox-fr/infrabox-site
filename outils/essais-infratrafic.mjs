// Essais du module InfraTrafic (site/modules/infratrafic/), sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-infratrafic.mjs  [--sans-pyodide]
// Node ≥ 22.18 (suppression des types des .mts, module.registerHooks).
//
//  1. Fichiers : liste FICHIERS_PYTHON = contenu de py/ ; noyau d'origine copié à l'octet près (empreintes sha256
//     de l'export InfraTrafic_code_2026-12-11_v2) ; copie de Pyodide servie par le site conforme à pyodide-lock.json.
//  2. Pyodide sous node, chargé depuis la copie du site (site/modules/infratrafic/pyodide/) avec les étapes du Worker
//     (js/noyau.mjs) : les cinq scénarios de l'épreuve (EPREUVE.md) rendent les empreintes de CPython 3.14.2.
//     Le fichier des scénarios est celui de l'épreuve : INFRATRAFIC_SCENARIOS=<chemin de scenarios.py>
//     (par défaut ../infratrafic-origine/epreuve/scripts/scenarios.py à côté du dépôt ; essais sautés s'il manque).
//  3. Point d'entrée site_infratrafic : relevé d'exemple, proposition, aperçu, calcul des 4 mesures, CSV, PDF, Excel.
//  4. Fonction d'accès netlify/functions/infratrafic-acces.mts, avec un faux @netlify/blobs en mémoire, de fausses
//     variables posées dans ce processus seulement, et un faux prestataire de mail (rien ne part).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, "site", "modules", "infratrafic");
const PYODIDE = path.join(MODULE, "pyodide") + path.sep;
const SCENARIOS = process.env.INFRATRAFIC_SCENARIOS
  || path.join(RACINE, "..", "infratrafic-origine", "epreuve", "scripts", "scenarios.py");

let reussis = 0, echecs = 0, sautes = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split("\n").slice(0, 6).join("\n       ")}`); }
}
const sauter = (nom, pourquoi) => { sautes++; console.log(`  --   ${nom} (sauté : ${pourquoi})`); };
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// Branche « autoroutes et voies rapides » (réseau structurant), gardée active le 11/12/2026 : trois scénarios de plus,
// bâtis comme ceux de l'épreuve (même _base, même empreinte). Référence CPython 3.14.2 relevée le 11/12/2026 avec
//   node outils/essais-infratrafic.mjs --code-structurant > s.py && python3.14 s.py   (scenarios.py de l'épreuve à côté)
const CODE_STRUCTURANT = `
import hashlib
from infratrafic_web import calcul
from scenarios_epreuve import _base, canonique

def _autoroute(type_mesure, **mesure):
    d = _base("autoroute", type_mesure, 60000, pl=0.12)
    d["mesure"].update(heure_debut="21:00", heure_fin="06:00", sens="sens1", **mesure)
    return d

CAS_STRUCTURANTS = {
    "autoroute_neutralisation": lambda: _autoroute("retrecissement", mode="neutralisation", voies_neutralisees=1),
    "autoroute_basculement": lambda: _autoroute("basculement", voies_basculement=1),
    "autoroute_coupure_bretelle": lambda: _autoroute("coupure_bretelle", voies_bretelle=1, intersection_saturee=True),
}

def empreintes_structurantes():
    return {k: hashlib.sha256(canonique(calcul.executer(f())).encode()).hexdigest()[:16]
            for k, f in CAS_STRUCTURANTS.items()}

if __name__ == "__main__":
    import json
    print(json.dumps(empreintes_structurantes()))
`;
if (process.argv.includes("--code-structurant")) {
  console.log("import sys; sys.path[:0] = [" + JSON.stringify(path.join(MODULE, "py")) + ", " + JSON.stringify(path.dirname(SCENARIOS)) + "]\n"
    + "import importlib, scenarios; sys.modules['scenarios_epreuve'] = scenarios\n" + CODE_STRUCTURANT);
  process.exit(0);
}
const EMPREINTES_STRUCTURANTES = {
  autoroute_neutralisation: "c0e478bac301787a", autoroute_basculement: "760908342fdb3073", autoroute_coupure_bretelle: "c92e2dd2f122210c",
};

// ════════════════════════════════════════════════════════════════════════
console.log("1. Fichiers du module");

// Empreintes des fichiers d'origine (export InfraTrafic_code_2026-12-11_v2, relevées le 11/12/2026).
const ORIGINE = {
  "infratrafic/__init__.py": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "infratrafic/calculations/__init__.py": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "infratrafic/calculations/alternat.py": "ea1e04f9ab5ee7715a1ce3e1f2013a4cc55299bf434e649ae1f2052e3c72a397",
  "infratrafic/calculations/carrefour.py": "8c75ec85831a5e5a117d374998a98190aeb58d39122fb98faa16592025cddd64",
  "infratrafic/calculations/commun.py": "38f01ddd97efee92a141e4782f1a0e68ab0a544584353347d5477b2ff243e9d9",
  "infratrafic/calculations/deviation.py": "0e1a31480cba039dcc7ad4767a3a8a323fea6ce7e7baef03718974c937e78ea5",
  "infratrafic/calculations/fenetre.py": "f380099688e99c87ca3b9360f969c35d1260e1a1a68b0147ef4679709785fbd7",
  "infratrafic/calculations/file_attente.py": "8492c76679953e1559de70cce49a73fbb182bb3b0f38b9659c44660dfdb9e2e6",
  "infratrafic/calculations/moteur.py": "e317f1f49892567e8d0dab34694d122b65279673070210ee5ad8e2b5c981e42a",
  "infratrafic/calculations/moteur_phases.py": "4ce2329853963905be70c5c7fdb9dacdd8dfbf93604b1eebec1e7a00ee6d8ac1",
  "infratrafic/calculations/moteur_serie.py": "ce9b5c27c896e749e60f312e3829ded887075785ad10fcc548bdfa7e6648a2d8",
  "infratrafic/models/__init__.py": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "infratrafic/models/alternat.py": "061419df4d1eab034ad77cd845c2bbd8c54a17ad39ccb6418d48824b731402bc",
  "infratrafic/models/infrastructure.py": "092dfbf4f3c18b9f9435245379b546557071fbf4b0f914b9e072faef646ac9fe",
  "infratrafic/models/restriction.py": "a3b41afbb0c1d656b876d1b4ab02c5a9a845d41cd263aa630320e5f0fa052e52",
  "infratrafic/models/resultats.py": "48478edd8fc1490d1fca26141ef131ba969b12a63d49f9f28977c19753a227ce",
  "infratrafic/models/temps.py": "1056757340f5e7bef821e2a66b8e2153ed52ce4f96d97247aa71c3a9e8ba215a",
  "infratrafic/models/trafic.py": "a4d4e3289a593d1bb5605f9387d2f9464954e698d9fcc2487a87e1f7486d328a",
  "infratrafic/services/__init__.py": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "infratrafic/services/description.py": "847da9bffc65c5e80d542fa8b3969a5737e3fcb2f222ac253651c2b54582dd30",
  "infratrafic_donnees/__init__.py": "1ccd1950e50c3f141e5e3a1b12bf3dd9d2fc259486223bc7a3cff8c4aba45c33",
  "infratrafic_donnees/contrat.py": "425ce1e411399b27cf88245bcc5b4267669df36117dfa61749fba08307ebafd8",
  "infratrafic_donnees/geo.py": "d452f19f807cabbc15b1affbe7bf8494a2e316c8b307323164cba1c399d662e8",
  "infratrafic_donnees/pivot.py": "7936ac7c5b43f842cd2c798c92b9c50db971d22dfbbe1fd41ab6f3aac270744e",
  "infratrafic_web/calcul.py": "5e7c50322e51f4c082249cf23fc6e60dabd089a829b29db785351f779eb28c4a",
  "infratrafic_web/export_csv.py": "8e1d759276450c6ef42d9a45a4a91748ad596b4aec444a38938f0c133ebcb853",
  "infratrafic_web/note_pdf.py": "a150645d9fa4b306392a070810d93d9b91f7c536d541633fe1c66eb9553f1524",
  "infratrafic_web/profils.py": "9f19572818a520724b18b6bdc1f855a37d56d138bc74b6a58de4c8ec2396a451",
  "infratrafic_web/scenario.py": "84384b9997ba9b5ac5c61639bb60132441539e9b893d1a26cacb1043cfd3c0b6",
  "infratrafic_web/stations.py": "db11aa941fa7f9f1374423cfc76762eca13db9928b34856c32eda2032bb76213",
};
// Bouchons et ajouts propres au site (la seule adaptation, documentée dans py/site_infratrafic.py).
const PROPRES = ["classeur.py", "infratrafic_web/__init__.py", "infratrafic_web/catalogue.py", "infratrafic_web/collecte.py",
  "infratrafic_web/config.py", "infratrafic_web/depot.py", "note_site.py", "site_infratrafic.py"];

function listerPy(dossier, prefixe = "") {
  return readdirSync(dossier).flatMap((n) => {
    const p = path.join(dossier, n);
    if (statSync(p).isDirectory()) return n === "__pycache__" ? [] : listerPy(p, prefixe + n + "/");
    return n.endsWith(".py") ? [prefixe + n] : [];
  });
}
const { FICHIERS_PYTHON } = await import(pathToFileURL(path.join(MODULE, "js", "fichiers-python.mjs")).href);

await essai("FICHIERS_PYTHON (js/fichiers-python.mjs) = les fichiers .py de py/", () => {
  assert.deepEqual([...FICHIERS_PYTHON].sort(), listerPy(path.join(MODULE, "py")).sort());
});
await essai("py/ = noyau d'origine + bouchons et ajouts propres au site, rien d'autre", () => {
  assert.deepEqual(listerPy(path.join(MODULE, "py")).sort(), [...Object.keys(ORIGINE), ...PROPRES].sort());
});
await essai("le code d'origine est copié à l'octet près (30 fichiers)", () => {
  const ecarts = Object.entries(ORIGINE).filter(([f, h]) => sha256(readFileSync(path.join(MODULE, "py", f))) !== h).map(([f]) => f);
  assert.deepEqual(ecarts, []);
});
await essai("copie de Pyodide 314.0.8 : version, et roues conformes à pyodide-lock.json", () => {
  const lock = JSON.parse(readFileSync(PYODIDE + "pyodide-lock.json", "utf8"));
  assert.equal(lock.info.python, "3.14.2");
  assert.match(readFileSync(PYODIDE + "pyodide.mjs", "utf8"), /314\.0\.8/);
  const roues = readdirSync(PYODIDE).filter((f) => f.endsWith(".whl"));
  assert.ok(roues.length >= 3, "roues de micropip, pillow, charset-normalizer");
  for (const r of roues) {
    const p = Object.values(lock.packages).find((x) => x.file_name === r);
    assert.ok(p, r + " absent du lock");
    assert.equal(sha256(readFileSync(PYODIDE + r)), p.sha256, r);
  }
  for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"]) assert.ok(existsSync(PYODIDE + f), f);
});
await essai("le Worker prend Pyodide sur le site d'abord, le CDN épinglé ensuite", () => {
  const w = readFileSync(path.join(MODULE, "js", "calcul-worker.mjs"), "utf8");
  assert.ok(w.indexOf('nom: "site"') < w.indexOf('nom: "cdn"'));
  assert.match(readFileSync(path.join(MODULE, "js", "noyau.mjs"), "utf8"), /cdn\.jsdelivr\.net\/pyodide\/v\$\{VERSION_PYODIDE\}/);
});

await essai("comptages : la page lit l'index des départements proches, jamais l'index national entier", async () => {
  if (!existsSync(path.join(MODULE, "donnees", "index-dep", "departements.json"))) throw new Error("donnees/index-dep/ absent");
  const lus = [];
  const fetchAvant = globalThis.fetch;
  globalThis.fetch = async (url) => {
    lus.push(String(url).slice(pathToFileURL(MODULE).href.length + 1));
    const f = fileURLToPath(String(url));
    return existsSync(f) ? new Response(readFileSync(f)) : new Response("", { status: 404 });
  };
  try {
    const D = await import(pathToFileURL(path.join(MODULE, "js", "donnees.mjs")).href);
    const r = await D.releveAutour(pathToFileURL(MODULE + path.sep).href, 43.6946, 5.5016);   // Pertuis
    assert.equal(r.exemple, false);
    assert.ok(!lus.includes("donnees/index.json"), "index national chargé");
    assert.ok(lus.includes("donnees/index-dep/84.json") && lus.includes("donnees/index-dep/13.json"));
    assert.ok(!lus.includes("donnees/index-dep/14.json"), "Calvados chargé pour Pertuis");
    assert.ok(r.releve.lignes.length > 100);
    assert.ok((r.releve.details["cd84-comptages"] || []).length > 0, "détail du Vaucluse");
  } finally { globalThis.fetch = fetchAvant; }
});

// ════════════════════════════════════════════════════════════════════════
console.log("2. Moteur dans Pyodide sous node (cinq scénarios de l'épreuve)");

// Empreintes de référence : CPython 3.14.2 (epreuve/resultats/cpython3142.json), identiques sous Pyodide.
const EMPREINTES = {
  alternat_feux: "160fa037cc94d98d", alternat_piquets_k10: "d1abe8b371502d54", voie_retrecie: "598cb627837e4683",
  deviation: "d67ec4bab035aa81", fenetre_horaire: "7314419c2b05bcf3",
};

const lire = async (p) => { const b = await readFile(path.join(MODULE, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
let pyodide = null, N = null;

if (process.argv.includes("--sans-pyodide")) {
  sauter("Pyodide", "--sans-pyodide");
} else {
  await essai("Pyodide se charge depuis la copie du site et le noyau s'installe (étapes du Worker)", async () => {
    const { loadPyodide } = await import(pathToFileURL(PYODIDE + "pyodide.mjs").href);
    pyodide = await loadPyodide({ indexURL: PYODIDE, packageBaseUrl: PYODIDE, stdout: () => {}, stderr: () => {} });
    assert.equal(pyodide.version, "314.0.8");
    N = await import(pathToFileURL(path.join(MODULE, "js", "noyau.mjs")).href);
    await N.installerNoyau(pyodide, lire);
  });
  if (pyodide && existsSync(SCENARIOS)) {
    await essai("les 5 scénarios rendent les empreintes de CPython, au bit près", async () => {
      pyodide.FS.writeFile("/home/pyodide/infratrafic/scenarios_epreuve.py", readFileSync(SCENARIOS));
      const r = JSON.parse(pyodide.runPython("import json, scenarios_epreuve as e\njson.dumps({k: v['empreinte'] for k, v in e.jouer(1)['cas'].items()})"));
      assert.deepEqual(r, EMPREINTES);
    });
    await essai("autoroutes et voies rapides : 3 scénarios rendent les empreintes de CPython", async () => {
      pyodide.FS.writeFile("/home/pyodide/infratrafic/scenarios_structurants.py", CODE_STRUCTURANT);
      const r = JSON.parse(pyodide.runPython("import json, scenarios_structurants as s\njson.dumps(s.empreintes_structurantes())"));
      assert.deepEqual(r, EMPREINTES_STRUCTURANTES);
    });
  } else if (pyodide) sauter("empreintes des 5 scénarios", `scénarios introuvables (${SCENARIOS})`);
}

// ════════════════════════════════════════════════════════════════════════
console.log("3. Point d'entrée du site (relevé d'exemple autour de Pertuis)");

if (pyodide) {
  const ex = path.join(MODULE, "exemple");
  const index = JSON.parse(readFileSync(path.join(ex, "index.json"), "utf8"));
  const sources = JSON.parse(readFileSync(path.join(ex, "sources.json"), "utf8"));
  const details = {};
  for (const f of readdirSync(path.join(ex, "dep"))) {
    for (const [c, l] of Object.entries(JSON.parse(readFileSync(path.join(ex, "dep", f), "utf8")).stations)) (details[c] ||= []).push(...l);
  }
  const LIEU = { lat: 43.6946, lon: 5.5016, adresse: "Pertuis", commune: "Pertuis", axe: "D973" };
  let station = null;
  await essai("relevé chargé, comptage proposé sur le même axe avec le badge « Mesuré ici »", () => {
    N.chargerReleve(pyodide, { champs: index.champs, sources: index.sources, fiches: Object.fromEntries(sources.sources.map((s) => [s.code, s])), lignes: index.stations, details });
    const p = N.proposer(pyodide, { lat: LIEU.lat, lon: LIEU.lon, type_voie: "route_bidirectionnelle", axe: "D973", type_jour: "jo" });
    station = p.stations[0];
    assert.equal(station.axe, "D973");
    assert.equal(station.badge, "ici");
    assert.ok(p.repli_secours && p.repli_secours.tmja > 0, "repli par typologie disponible");
  });
  const etat = (mesure, trafic) => ({ lieu: LIEU, voie: { type: "route_bidirectionnelle" },
    trafic: trafic || { mode: "station", station: station.id, type_jour: "jo", part_sens1: 0.5, pl: null },
    mesure: { type: "feux", debut: "08:00", fin: "17:00", longueur_m: 100, ...mesure }, reference: "2026-001", site: "essai.invalid" });
  await essai("aperçu du trafic : 24 débits par sens, badge", () => {
    const a = N.apercu(pyodide, etat());
    assert.ok(a.ok); assert.equal(a.sens.length, 2); assert.equal(a.sens[0].length, 24); assert.equal(a.infos.badge, "ici");
  });
  for (const [nom, m] of [["feux", {}], ["k10", { type: "k10" }], ["retrecie", { type: "retrecie", largeur: "2.80" }], ["deviation", { type: "deviation", trafic_dev: "moyen" }]]) {
    await essai(`calcul « ${nom} » : verdict, 24 heures par sens, temps perdu horaire = gene_vh`, () => {
      const r = N.calculer(pyodide, etat({ type: "feux", ...m }));
      assert.ok(r.ok, JSON.stringify(r.erreurs));
      const c = r.complements;
      assert.ok(["vert", "orange", "rouge"].includes(c.verdict.couleur));
      assert.equal(c.par_heure[0].heures.length, 24);
      const somme = c.par_heure.flatMap((s) => s.heures).reduce((a, h) => a + h.temps_perdu_vh, 0);
      assert.ok(Math.abs(somme - (r.resultats.global.gene_vh || 0)) < 0.2, `${somme} contre ${r.resultats.global.gene_vh}`);
      assert.ok(c.limites.length >= 4 && c.limites.length <= 5);
      assert.match(c.conseil, /^(commencez|aucune)/);
    });
  }
  await essai("autoroute : voie fermée, basculement, bretelle ; 2 voies fermées sur 2 refusé", () => {
    const e = (m) => ({ lieu: LIEU, voie: { type: "autoroute", voies_par_sens: 2 }, trafic: { mode: "tmja", tmja: 60000, type_jour: "jo", part_sens1: 0.5, pl: null },
      mesure: { debut: "21:00", fin: "06:00", sens: "sens1", ...m } });
    for (const m of [{ type: "neutralisation", voies_neutralisees: 1 }, { type: "basculement" }, { type: "bretelle", voies_bretelle: 1 }]) {
      const r = N.calculer(pyodide, e(m));
      assert.ok(r.ok, JSON.stringify(r.erreurs));
    }
    assert.equal(N.calculer(pyodide, e({ type: "neutralisation", voies_neutralisees: 2 })).ok, false);
  });
  await essai("trafic indiqué par l'usager et repli par typologie", () => {
    const a = N.calculer(pyodide, etat({}, { mode: "tmja", tmja: 6800, type_jour: "jo", part_sens1: 0.5, pl: 0.05 }));
    assert.equal(a.complements.trafic.badge, "saisi");
    const b = N.calculer(pyodide, etat({}, { mode: "repli", type_jour: "jo", part_sens1: 0.5, pl: null }));
    assert.equal(b.complements.trafic.badge, "estime");
    assert.match(b.complements.verdict.phrase, /trafic estimé/);
  });
  await essai("erreur rendue proprement, sans exception (mode de trafic inconnu)", () => {
    const r = N.calculer(pyodide, etat({}, { mode: "inconnu", type_jour: "jo", part_sens1: 0.5, pl: null }));
    assert.equal(r.ok, false); assert.ok(r.erreurs.length);
  });
  await essai("CSV d'origine du dernier calcul", () => {
    N.calculer(pyodide, etat());
    assert.match(N.tableauCsv(pyodide), /;/);
  });
  await essai("note PDF (ReportLab en roue locale, Pillow de Pyodide) : 4 pages au plus", async () => {
    const pdf = await N.notePdf(pyodide, lire, "essai.invalid");
    const texte = Buffer.from(pdf).toString("latin1");
    assert.equal(texte.slice(0, 5), "%PDF-");
    const pages = Number((texte.match(/\/Count (\d+)/) || [])[1]);
    assert.ok(pages >= 2 && pages <= 4, `${pages} pages`);
  });
  await essai("classeur Excel (openpyxl en roue locale)", async () => {
    const x = await N.classeurXlsx(pyodide, lire);
    assert.equal(Buffer.from(x.slice(0, 2)).toString(), "PK");
    assert.ok(x.length > 5000);
  });
  // Le relevé national (site/modules/infratrafic/donnees/, produit à part) quand il est là : un point AVATAR.
  const DONNEES = path.join(MODULE, "donnees");
  if (existsSync(path.join(DONNEES, "index.json"))) {
    await essai("relevé national : comptage AVATAR proposé sur l'A1 avec son profil horaire et sa mention", () => {
      const idx = JSON.parse(readFileSync(path.join(DONNEES, "index.json"), "utf8"));
      const src = JSON.parse(readFileSync(path.join(DONNEES, "sources.json"), "utf8"));
      const k = Object.fromEntries(idx.champs.map((c, i) => [c, i]));
      const [lat, lon] = [46.2539, 6.1396];
      const lignes = idx.stations.filter((l) => Math.abs(l[k.lat] - lat) < 1 && Math.abs(l[k.lon] - lon) < 1.4);
      const det = JSON.parse(readFileSync(path.join(DONNEES, "dep", "01.json"), "utf8")).stations;
      N.chargerReleve(pyodide, { champs: idx.champs, sources: idx.sources, fiches: Object.fromEntries(src.sources.map((x) => [x.code, x])), lignes, details: det });
      const p = N.proposer(pyodide, { lat, lon, type_voie: "autoroute", axe: "A1", type_jour: "jo" });
      const st = p.stations[0];
      assert.equal(st.source, "avatar");
      assert.equal(st.mention, "Données AVATAR — Cerema");
      assert.notEqual(st.profil_horaire, "absent");
      const r = N.calculer(pyodide, { lieu: { lat, lon, adresse: "A1", commune: "", axe: "A1" }, voie: { type: "autoroute" },
        trafic: { mode: "station", station: st.id, type_jour: "jo", part_sens1: 0.5, pl: null },
        mesure: { type: "neutralisation", debut: "21:00", fin: "05:00", voies_neutralisees: 1, sens: "sens1" } });
      assert.ok(r.ok, JSON.stringify(r.erreurs));
    });
  } else sauter("relevé national", "donnees/index.json absent");
} else sauter("point d'entrée", "Pyodide non chargé");

// ════════════════════════════════════════════════════════════════════════
console.log("4. Fonction d'accès (netlify/functions/infratrafic-acces.mts)");

// Faux @netlify/blobs en mémoire, avec l'écriture conditionnelle de Netlify Blobs (getWithMetadata → etag ; setJSON
// avec onlyIfMatch / onlyIfNew → {modified}), comme le banc outils/essais-perimetres.mjs.
const MAGASINS = new Map(), ETAGS = new Map();
globalThis.__magasins_essai = (nom) => {
  if (!MAGASINS.has(nom)) MAGASINS.set(nom, new Map());
  const m = MAGASINS.get(nom);
  const tag = (k) => ETAGS.get(nom + "\u0000" + k);
  const poser = (k, v) => { m.set(k, v); ETAGS.set(nom + "\u0000" + k, String(Math.random())); };
  return {
    async get(k, o) { if (!m.has(k)) return null; const v = m.get(k); return o?.type === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k) { return m.has(k) ? { data: JSON.parse(m.get(k)), etag: tag(k), metadata: {} } : null; },
    async setJSON(k, v, o = {}) {
      if (o.onlyIfMatch && tag(k) !== o.onlyIfMatch) return { modified: false };
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      poser(k, JSON.stringify(v)); return { modified: true, etag: tag(k) };
    },
    async delete(k) { m.delete(k); },
    async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
  };
};
registerHooks({
  resolve(specifier, contexte, suivant) {
    if (specifier === "@netlify/blobs") return { url: "data:text/javascript,export const getStore = (o) => globalThis.__magasins_essai(o.name);", shortCircuit: true };
    if (specifier === "@netlify/functions") return { url: "data:text/javascript,export {};", shortCircuit: true };
    return suivant(specifier, contexte);
  },
});
const demandes = () => MAGASINS.get("infratrafic-demandes") || new Map();

// Fausses variables, dans ce processus seulement ; faux prestataire de mail (fetch intercepté, rien ne part).
const VARIABLES = {
  INFRABOX_CLE_SIGNATURE: "cle-essai-signature", INFRABOX_SEL_EMPREINTES: "sel-essai", INFRABOX_URL_SITE: "https://essai.invalid",
  INFRABOX_CLE_ADMIN: "cle-essai-admin", INFRABOX_NOTIFICATIONS_INTERNES: "fondateurs@essai.invalid",
  INFRABOX_MAIL_API_URL: "https://mail.essai.invalid/envoi", INFRABOX_MAIL_API_CLE: "x", INFRABOX_EXPEDITEUR: "infrabox@essai.invalid",
};
const MAILS = [];
const fetchOrigine = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://mail.essai.invalid")) { MAILS.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); }
  throw new Error(`appel réseau inattendu : ${url}`);
};
// Tout ce que la fonction écrit au journal (log et error) est capté : l'adresse ne doit jamais y paraître.
const JOURNAL = [];
const [logOrigine, errOrigine] = [console.log, console.error];
const capter = (f) => async () => {
  console.log = (...a) => JOURNAL.push(a.join(" ")); console.error = (...a) => JOURNAL.push(a.join(" "));
  try { await f(); } finally { console.log = logOrigine; console.error = errOrigine; }
};
const poser = (oui) => { for (const [k, v] of Object.entries(VARIABLES)) { if (oui) process.env[k] = v; else delete process.env[k]; } };

const fonction = await import(pathToFileURL(path.join(RACINE, "netlify", "functions", "infratrafic-acces.mts")).href);
const lib = await import(pathToFileURL(path.join(RACINE, "netlify", "lib", "inventaire.mts")).href);
const appel = (corps, entetes = {}, methode = "POST", requete = "") =>
  fonction.default(new Request("https://essai.invalid/api/inventaire/infratrafic" + requete, {
    method: methode, headers: { "content-type": "application/json", ...entetes }, body: methode === "POST" ? JSON.stringify(corps) : undefined,
  }), { ip: "192.0.2.1" });
const ADMIN = { authorization: "Bearer cle-essai-admin" };
const DESCRIPTION = "Bureau d'études de voirie, nous préparons les arrêtés de circulation de trois communes.";
const ADRESSE = "contact@be-exemple.example.org";
const inscrit = (id, adresse, extra = {}) => ({ id, adresse, inscrit_le: "2026-12-01T00:00:00.000Z", derniere_action: "2026-12-01T00:00:00.000Z",
  preuve: { regle: "domaine", fiche_annuaire: "f1", lue_le: "2026-12-01" }, prospection_refusee: true, historique: [], en_attente: [], droits: [], ...extra });

await essai("chemin sous /api/inventaire (le cookie de session y est limité)", () => {
  assert.equal(fonction.config.path, "/api/inventaire/infratrafic");
});
await essai("serveur non réglé : mode démonstration, aucune demande reçue", async () => {
  poser(false);
  assert.deepEqual(await (await appel(null, {}, "GET")).json(), { mode: "demonstration" });
  assert.equal((await appel({ action: "demander", adresse: "a@b.fr", description: DESCRIPTION })).status, 503);
});
poser(true);
await lib.magasin("inventaire-annuaire").setJSON("index", {
  lu_le: "2026-12-11T00:00:00.000Z", version: 2, domaines: { "mairie-exemple.example.org": ["f1"] }, adresses: {},
  fiches: { f1: { nom: "Mairie - Exemple", categorie: "mairie", types: ["mairie"], insee: ["99001"] } },
});
await essai("tout inscrit actif a accès, quel que soit son périmètre ; suspendu ou faux cookie : non", async () => {
  assert.deepEqual(await (await appel(null, {}, "GET")).json(), { acces: "non_inscrit" });
  const store = lib.magasin("inventaire-inscrits");
  await store.setJSON("i1", inscrit("i1", "voirie@mairie-exemple.example.org", { droits: [] }));   // aucun droit : accès quand même
  await store.setJSON("i2", inscrit("i2", "routes@departement.example.org", { revalidation: { envoyee_le: "2026-11-01", suspendu_le: "2026-12-01" } }));
  const cookie = (id) => lib.cookieDeSession(id).split(";")[0];
  assert.deepEqual(await (await appel(null, { cookie: cookie("i1") }, "GET")).json(), { acces: "inscrit" });
  assert.deepEqual(await (await appel(null, { cookie: cookie("i2") }, "GET")).json(), { acces: "suspendu" });
  assert.deepEqual(await (await appel(null, { cookie: cookie("i1").slice(0, -3) + "abc" }, "GET")).json(), { acces: "non_inscrit" });
  // un jeton d'un autre type (confirmation) posé en cookie n'ouvre rien
  const autre = lib.signer({ typ: "confirmation", id: "i1", exp: Date.now() + 60000 });
  assert.deepEqual(await (await appel(null, { cookie: `infrabox_inventaire=${autre}` }, "GET")).json(), { acces: "non_inscrit" });
});
await essai("description obligatoire (30 caractères au moins) et adresse valide", async () => {
  assert.equal((await (await appel({ action: "demander", adresse: "be@exemple.org", description: "trop court" })).json()).erreur, "description_requise");
  assert.equal((await (await appel({ action: "demander", adresse: "pas-une-adresse", description: DESCRIPTION })).json()).erreur, "adresse_invalide");
});
let lienConfirmation = null;
await essai("demande hors Annuaire : rangée non confirmée, lien typé envoyé, adresse jamais journalisée", capter(async () => {
  MAILS.length = 0;
  const r = await appel({ action: "demander", adresse: "Contact@BE-Exemple.example.org", description: DESCRIPTION });
  assert.equal(r.status, 202);
  const ds = [...demandes().values()].map((x) => JSON.parse(x));
  assert.equal(ds.length, 1);
  assert.equal(ds[0].confirmee, false);
  assert.equal(ds[0].adresse, ADRESSE);
  assert.equal(MAILS.length, 1);
  assert.equal(MAILS[0].to, ADRESSE);
  lienConfirmation = decodeURIComponent(MAILS[0].text.match(/#confirmer-demande=(\S+)/)[1]);
  assert.equal(JSON.parse(Buffer.from(lienConfirmation.split(".")[0], "base64url")).typ, "demande_infratrafic");
  assert.ok(!JOURNAL.some((l) => /be-exemple/i.test(l)), "adresse dans le journal");
}));
await essai("champ piège rempli : réponse muette, rien rangé", async () => {
  const avant = demandes().size;
  await appel({ action: "demander", adresse: "robot@exemple.org", description: DESCRIPTION, piege: "x" });
  assert.equal(demandes().size, avant);
});
await essai("confirmation : jeton d'un autre type refusé ; puis à examiner, fondateurs prévenus sans l'adresse, une fois", async () => {
  const autre = lib.signer({ typ: "confirmation", id: [...demandes().keys()][0], exp: Date.now() + 60000 });
  assert.equal((await (await appel({ action: "confirmer", jeton: autre })).json()).erreur, "lien_expire_ou_invalide");
  MAILS.length = 0;
  assert.equal((await (await appel({ action: "confirmer", jeton: lienConfirmation })).json()).statut, "a_examiner");
  assert.equal((await (await appel({ action: "confirmer", jeton: lienConfirmation })).json()).statut, "a_examiner");
  assert.equal(MAILS.length, 1, "une seule notification");
  assert.equal(MAILS[0].to, "fondateurs@essai.invalid");
  assert.match(MAILS[0].subject, /InfraTrafic/);
  assert.match(MAILS[0].text, /\/api\/inventaire\/infratrafic\?liste=1/);
  assert.ok(!/be-exemple/i.test(MAILS[0].subject + MAILS[0].text));
  assert.equal((await (await appel({ action: "confirmer", jeton: "faux.jeton" })).json()).erreur, "lien_expire_ou_invalide");
});
await essai("liste et décision réservées à la clé d'administration", async () => {
  assert.equal((await appel(null, {}, "GET", "?liste=1")).status, 401);
  assert.equal((await appel(null, { authorization: "Bearer mauvaise" }, "GET", "?liste=1")).status, 401);
  const l = await (await appel(null, ADMIN, "GET", "?liste=1")).json();
  assert.equal(l.a_examiner.length, 1);
  assert.equal(l.a_examiner[0].description, DESCRIPTION);
  assert.equal((await appel({ action: "accorder", id: l.a_examiner[0].id })).status, 401);
});
await essai("accorder : lien d'inscription InfraBox (« verification_manuelle », jeton typé), demande effacée", async () => {
  MAILS.length = 0;
  const l = await (await appel(null, ADMIN, "GET", "?liste=1")).json();
  const r = await (await appel({ action: "accorder", id: l.a_examiner[0].id, verifie_par: "MC" }, ADMIN)).json();
  assert.equal(r.statut, "lien_envoye");
  assert.equal(MAILS[0].to, ADRESSE);
  const jeton = decodeURIComponent(MAILS[0].text.match(/#inventaire-confirmer=(\S+)/)[1]);
  const c = lib.verifier(jeton, ["confirmation"]);
  assert.equal(c.regle, "verification_manuelle");
  assert.equal(c.verifie_par, "MC");
  assert.deepEqual(c.perimetres, []);
  assert.equal(demandes().size, 0);
});
await essai("adresse reconnue par l'Annuaire : inscription InfraBox ordinaire, pas d'examen", async () => {
  MAILS.length = 0;
  const r = await (await appel({ action: "demander", adresse: "voirie@mairie-exemple.example.org", description: DESCRIPTION })).json();
  assert.equal(r.statut, "inscription_envoyee");
  const c = lib.verifier(decodeURIComponent(MAILS[0].text.match(/#inventaire-confirmer=(\S+)/)[1]), ["confirmation"]);
  assert.equal(c.regle, "domaine");
  assert.equal(demandes().size, 0);
});
await essai("limite : 3 demandes par adresse et par jour", async () => {
  const corps = { action: "demander", adresse: "limite@exemple.org", description: DESCRIPTION };
  for (let i = 0; i < 3; i++) assert.notEqual((await appel(corps)).status, 429);
  assert.equal((await appel(corps)).status, 429);
});
await essai("erreur interne : 503 « service_en_preparation », sans pile ni nom de variable au client ni adresse au journal", capter(async () => {
  delete process.env.INFRABOX_MAIL_API_CLE;   // l'envoi du mail échoue sur une variable manquante
  try {
    const r = await appel({ action: "demander", adresse: "erreur@exemple-autre.org", description: DESCRIPTION });
    assert.equal(r.status, 503);
    const texte = await r.text();
    assert.equal(JSON.parse(texte).erreur, "service_en_preparation");
    assert.ok(!/INFRABOX|at |\.mts/.test(texte), texte);
    assert.ok(!JOURNAL.some((l) => /exemple-autre/i.test(l)), "adresse dans le journal");
  } finally { process.env.INFRABOX_MAIL_API_CLE = VARIABLES.INFRABOX_MAIL_API_CLE; }
}));
globalThis.fetch = fetchOrigine;
poser(false);

console.log(`\n${reussis} réussis, ${echecs} en échec, ${sautes} sautés`);
process.exit(echecs ? 1 : 0);
