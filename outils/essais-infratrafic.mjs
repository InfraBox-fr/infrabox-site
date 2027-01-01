// Essais du module InfraTrafic (site/modules/infratrafic/), sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-infratrafic.mjs  [--sans-pyodide]
// Node ≥ 22.18 (suppression des types des .mts, module.registerHooks).
//
//  1. Fichiers : liste FICHIERS_PYTHON = contenu de py/ ; noyau d'origine à la logique inchangée (arbre syntaxique
//     identique à celui de l'export d'origine, commentaires et docstrings mis à part : quelques mentions internes y
//     ont été retirées) ; copie de Pyodide conforme à pyodide-lock.json et aux empreintes vérifiées par la page ;
//     adresse de la page (bornes, listes, aller-retour) ; état d'accès (bêta ouverte, démonstration demandée, erreur).
//  2. Pyodide sous node, chargé depuis la copie du site (site/modules/infratrafic/pyodide/314.0.8/) avec les étapes du Worker
//     (js/noyau.mjs) : les cinq scénarios de l'épreuve (EPREUVE.md) rendent les empreintes de CPython 3.14.2.
//     Le fichier des scénarios est celui de l'épreuve : INFRATRAFIC_SCENARIOS=<chemin de scenarios.py>
//     (par défaut ../infratrafic-origine/epreuve/scripts/scenarios.py à côté du dépôt ; essais sautés s'il manque).
//  3. Point d'entrée site_infratrafic : relevé d'exemple, proposition, aperçu, calcul des 4 mesures, CSV, PDF, Excel.
//  4. Fonction d'accès netlify/functions/infratrafic-acces.mts, avec un faux @netlify/blobs en mémoire, de fausses
//     variables posées dans ce processus seulement, et un faux prestataire de mail (rien ne part).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, "site", "modules", "infratrafic");
const PYODIDE = path.join(MODULE, "pyodide", "314.0.8") + path.sep;   // version dans le nom du dossier (cache d'un an)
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
// Arbre syntaxique sans docstrings (ast.dump), relevé sur l'export d'origine le 11/12/2026 : la logique du noyau
// est celle de l'origine, seuls des commentaires et docstrings internes ont été retouchés.
const NORMALISEUR_AST = `
import ast, hashlib, json, sys
def norme(src):
    t = ast.parse(src)
    for n in ast.walk(t):
        if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body \\
           and isinstance(n.body[0], ast.Expr) and isinstance(n.body[0].value, ast.Constant) and isinstance(n.body[0].value.value, str):
            n.body = n.body[1:]
    return hashlib.sha256(ast.dump(t, include_attributes=False).encode()).hexdigest()
print(json.dumps({f: norme(open(sys.argv[1] + "/" + f, encoding="utf-8").read()) for f in sys.argv[2:]}))
`;
const ARBRES_ORIGINE = JSON.parse(readFileSync(path.join(RACINE, "outils", "infratrafic-noyau-ast.json"), "utf8"));
const python3 = (() => { try { execFileSync("python3", ["-c", "import ast"]); return true; } catch { return false; } })();
if (python3) {
  await essai("le noyau d'origine garde sa logique : arbre syntaxique identique à l'origine (30 fichiers)", () => {
    const vus = JSON.parse(execFileSync("python3", ["-I", "-c", NORMALISEUR_AST, path.join(MODULE, "py"), ...Object.keys(ORIGINE)], { encoding: "utf8" }));
    assert.deepEqual(Object.keys(ARBRES_ORIGINE).sort(), Object.keys(ORIGINE).sort());
    assert.deepEqual(Object.entries(vus).filter(([f, h]) => ARBRES_ORIGINE[f] !== h).map(([f]) => f), []);
  });
} else sauter("arbre syntaxique du noyau", "python3 absent");
const EXPORT = path.join(RACINE, "..", "infratrafic-origine", "code", "InfraTrafic_code_2026-12-11_v2");
if (existsSync(EXPORT) && python3) {
  await essai("provenance : l'export d'origine a les empreintes relevées, et le même arbre syntaxique", () => {
    assert.deepEqual(Object.entries(ORIGINE).filter(([f, h]) => sha256(readFileSync(path.join(EXPORT, f))) !== h).map(([f]) => f), []);
    assert.deepEqual(JSON.parse(execFileSync("python3", ["-I", "-c", NORMALISEUR_AST, EXPORT, ...Object.keys(ORIGINE)], { encoding: "utf8" })), ARBRES_ORIGINE);
  });
} else sauter("provenance du noyau", "export d'origine absent");
await essai("aucune mention interne dans les fichiers publiés du module", () => {
  const motifs = /PARCOURS\.md|EPREUVE\.md|vigie|InfraTrafic_code_|\bFlask\b|cahier des charges|LISEZ-MOI|outils\/essais/i;
  const fichiers = (d) => readdirSync(d).flatMap((n) => { const p = path.join(d, n); return statSync(p).isDirectory() ? (["donnees", "exemple", "lib", "__pycache__"].includes(n) ? [] : fichiers(p)) : [p]; });
  const touches = fichiers(MODULE).filter((f) => /\.(py|mjs|js|html|css|txt)$/.test(f) && !/pyodide[\\/][\d.]+[\\/]pyodide/.test(f))
    .filter((f) => motifs.test(readFileSync(f, "utf8"))).map((f) => path.relative(MODULE, f));
  assert.deepEqual(touches, []);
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
const E = await import(pathToFileURL(path.join(MODULE, "js", "empreintes.mjs")).href);
await essai("empreintes du moteur notées dans la page = fichiers servis ; roues locales aussi", async () => {
  for (const [f, h] of Object.entries(E.EMPREINTES_MOTEUR)) assert.equal(sha256(readFileSync(PYODIDE + f)), h, f);
  for (const [f, h] of Object.entries(E.EMPREINTES_ROUES)) assert.equal(sha256(readFileSync(path.join(MODULE, "roues", f))), h, f);
  assert.deepEqual(Object.keys(E.EMPREINTES_ROUES).sort(), readdirSync(path.join(MODULE, "roues")).filter((f) => f.endsWith(".whl")).sort());
  const ok = readFileSync(PYODIDE + "pyodide.mjs");
  assert.equal(await E.verifier("pyodide.mjs", ok, E.EMPREINTES_MOTEUR["pyodide.mjs"]), ok);
  const altere = Buffer.concat([ok, Buffer.from("\n// ajout")]);
  await assert.rejects(E.verifier("pyodide.mjs", altere, E.EMPREINTES_MOTEUR["pyodide.mjs"]), /empreinte inattendue/);
});
await essai("le Worker n'exécute que des octets vérifiés, pour le site comme pour le CDN", () => {
  const w = readFileSync(path.join(MODULE, "js", "calcul-worker.mjs"), "utf8");
  assert.match(w, /for \(const s of SOURCES\)[\s\S]*?chargerVerifie\(s\.url\)/);
  assert.ok(!/import\(s\.url/.test(w), "import direct d'une source non vérifiée");
  for (const m of ["createPyodideModule", "stdLibURL", "lockFileContents", "pyodide.asm.wasm"]) assert.ok(w.includes(m), m);
  assert.match(readFileSync(path.join(MODULE, "js", "noyau.mjs"), "utf8"), /verifier\(roue, await lire\("roues\/" \+ roue\), EMPREINTES_ROUES\[roue\]\)/);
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

const A = await import(pathToFileURL(path.join(MODULE, "js", "adresse-page.mjs")).href);
const ETAT_DEFAUT = {
  lieu: null, voie: { type: "route_bidirectionnelle", vitesse: null, sens_unique: false, voies_par_sens: null }, trafic: null,
  reglagesTrafic: { type_jour: "jo", part_sens1: 0.5, pl: null },
  mesure: { type: "feux", debut: "08:00", fin: "17:00", longueur_m: 100, feux: "feux_optimises", vert1: 40, vert2: 40, largeur: "3.00",
    sens: "les_deux", directe_km: 2, deviation_km: 5, vitesse_dev: 70, part_deviee: 100, capacite_critique: 1000, trafic_dev: "moyen",
    voies_neutralisees: 1, voies_basculement: 0, voies_bretelle: 1, capacite_bretelle: 1200, intersection_saturee: false },
  reference: "",
};
const ETAT_VERDUN = { ...structuredClone(ETAT_DEFAUT),
  lieu: { lat: 43.694582, lon: 5.511273, adresse: "Avenue de Verdun 84120 Pertuis", commune: "Pertuis", axe: "" },
  voie: { type: "rue_double_sens", vitesse: null, sens_unique: false, voies_par_sens: null },
  trafic: { mode: "station", station: "cd84-comptages|084.4973.48" } };
await essai("adresse de la page : aller-retour exact (lieu, voie, comptage choisi, travaux, référence)", () => {
  const e = structuredClone(ETAT_VERDUN);
  Object.assign(e.mesure, { type: "deviation", debut: "21:15", fin: "05:45", directe_km: 2.5, deviation_km: 7.2, part_deviee: 80, trafic_dev: "fort" });
  e.reglagesTrafic = { type_jour: "sa", part_sens1: 0.55, pl: 0.042 };
  e.reference = "Arrêté 2026-118";
  const d = A.decoder(A.encoder(e, { etape: 4, mesureChoisie: true }), ETAT_DEFAUT);
  assert.deepEqual(d.etat, e);
  assert.equal(d.etape, 4); assert.equal(d.mesureChoisie, true); assert.deepEqual(d.ignores, []);
});
await essai("réglage changé après le calcul : résultat marqué, fichiers et lien fermés ; ouverts de nouveau si l'on revient aux réglages du calcul", () => {
  const app = readFileSync(path.join(MODULE, "js", "app.mjs"), "utf8"), corps = /const PRODUITS = [\s\S]*?\nfunction majPerime\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  const els = new Map(), $ = (s) => els.get(s) || els.set(s, { hidden: true, disabled: false, textContent: "", classe: false, classList: { toggle: (n, oui) => { els.get(s).classe = oui; } } }).get(s);
  const etat = structuredClone(ETAT_VERDUN), maj = new Function("$", "etat", "reglagesDe", "calcul", `let dernier = null; ${corps}; return { majPerime, calculer: () => { dernier = { reglages: reglagesDe(etat) }; majPerime(); } };`)($, etat, A.reglagesDe);
  const PRODUITS = ["#b-pdf", "#b-xlsx", "#b-csv", "#b-lien"], etatVu = () => [$("#perime").hidden, $('.ecran[data-ecran="4"]').classe, ...PRODUITS.map((s) => $(s).disabled)];
  const valable = [true, false, false, false, false, false], perime = [false, true, true, true, true, true];
  maj.majPerime(); assert.deepEqual(etatVu(), valable, "avant tout calcul : rien");
  maj.calculer(); assert.deepEqual(etatVu(), valable);
  etat.mesure.longueur_m = 200; maj.majPerime(); assert.deepEqual(etatVu(), perime, "longueur changée"); assert.match($("#etat-export").textContent, /relancez le calcul/);
  etat.mesure.longueur_m = 100; maj.majPerime(); assert.deepEqual(etatVu(), valable, "réglages d'avant"); assert.equal($("#etat-export").textContent, "");
  etat.reference = "2026-118"; maj.majPerime(); assert.deepEqual(etatVu(), valable, "la référence ne change aucun chiffre");
  for (const change of [(e) => { e.voie.vitesse = 30; }, (e) => { e.trafic = { mode: "tmja", tmja: 9000 }; }, (e) => { e.reglagesTrafic.type_jour = "sa"; }, (e) => { e.mesure.debut = "09:00"; }, (e) => { e.lieu.lat = 43.7; }]) {
    const e = structuredClone(ETAT_VERDUN); change(e); assert.notEqual(A.reglagesDe(e), A.reglagesDe(ETAT_VERDUN), change.toString());
  }
  // Le lien rouvre exactement les réglages que le résultat a notés.
  assert.equal(A.reglagesDe(A.decoder(A.encoder(ETAT_VERDUN, { etape: 4, mesureChoisie: true }), ETAT_DEFAUT).etat), A.reglagesDe(ETAT_VERDUN));
  assert.match(/function versAdresse\(etape\) \{[\s\S]*?\n\}/.exec(app)[0], /majPerime\(\)/, "tout changement de réglage passe par l'adresse");
  assert.match(app, /const depart = \{ reglages: reglagesDe\(etat\), resume: resumeReglages\(\), reference: etat\.reference \};\s+const r = await moteur\.appeler\("calculer", etatPourPython\(\)\);/);
});
await essai("adresse de la page : les travaux sont écrits à toutes les étapes", () => {
  for (const etape of [1, 2, 3, 4]) {
    const p = new URLSearchParams(A.encoder({ ...structuredClone(ETAT_VERDUN), mesure: { ...ETAT_DEFAUT.mesure, longueur_m: 250 } }, { etape }));
    assert.equal(p.get("L"), "250", `étape ${etape}`);
    assert.equal(p.get("st"), "cd84-comptages|084.4973.48");
  }
});
await essai("adresse de la page : bornes et listes du formulaire (valeur refusée = valeur par défaut)", () => {
  const base = A.encoder(ETAT_VERDUN, { etape: 3 });
  const avec = (k, v) => { const p = new URLSearchParams(base); p.set(k, v); return A.decoder(p.toString(), ETAT_DEFAUT); };
  for (const [k, v, champ] of [["L", "9999", "longueur_m"], ["L", "15", "longueur_m"], ["L", "105", "longueur_m"], ["m", "<script>", "type"],
    ["d", "25:00", "debut"], ["d", "08:07", "debut"], ["v1", "5", "vert1"], ["lg", "1.00", "largeur"], ["vn", "9", "voies_neutralisees"],
    ["vb", "3", "voies_basculement"], ["cb", "99999", "capacite_bretelle"], ["is", "oui", "intersection_saturee"], ["dk", "-1", "directe_km"],
    ["vk", "Infinity", "deviation_km"], ["vd", "300", "vitesse_dev"], ["pd", "0", "part_deviee"], ["cc", "12", "capacite_critique"], ["td", "énorme", "trafic_dev"]]) {
    const d = avec(k, v);
    assert.equal(d.etat.mesure[champ], ETAT_DEFAUT.mesure[champ], `${k}=${v}`);
    assert.ok(d.ignores.includes(k), `${k}=${v} non signalé`);
  }
  assert.equal(avec("voie", "piste").etat.voie.type, ETAT_DEFAUT.voie.type);
  assert.equal(avec("vit", "7").etat.voie.vitesse, null);
  assert.equal(avec("vps", "12").etat.voie.voies_par_sens, null);
  assert.equal(avec("pl", "95").etat.reglagesTrafic.pl, null);
  assert.equal(avec("ps1", "150").etat.reglagesTrafic.part_sens1, 0.5);
  assert.equal(avec("tm", "tmja").etat.trafic, null);                                   // tmja absent
  const t = new URLSearchParams(base); t.set("tm", "tmja"); t.set("tmja", "-5");
  assert.equal(A.decoder(t.toString(), ETAT_DEFAUT).etat.trafic, null);
  const g = new URLSearchParams(base); g.set("tm", "grille"); g.set("g", "1.2.3_4");
  assert.equal(A.decoder(g.toString(), ETAT_DEFAUT).etat.trafic, null);
  assert.equal(A.decoder("lat=abc&lon=5", ETAT_DEFAUT).etat.lieu, null);
  assert.equal(avec("e", "9").etape, 1);
  assert.equal(avec("ref", "x".repeat(500)).etat.reference.length, 80);
});
await essai("état d'accès : ouvert à tous sur la réponse explicite du serveur ou sans fonctions ; démonstration par ?demo=inscription ; sinon erreur (barrière)", async () => {
  const Acc = await import(pathToFileURL(path.join(MODULE, "js", "acces.mjs")).href);
  const avant = globalThis.fetch;
  const repondre = (f) => { globalThis.fetch = f; };
  try {
    repondre(async () => new Response(JSON.stringify({ mode: "ouverte" }), { headers: { "content-type": "application/json" } }));
    assert.deepEqual(await Acc.etatAcces(), { mode: "ouverte" });
    assert.deepEqual(await Acc.etatAcces({ demo: true }), { mode: "demonstration" });
    repondre(async () => new Response(JSON.stringify({ acces: "inscrit" }), { headers: { "content-type": "application/json" } }));
    assert.deepEqual(await Acc.etatAcces(), { mode: "reel", acces: "inscrit" });
    assert.deepEqual(await Acc.etatAcces({ demo: true }), { mode: "reel", acces: "inscrit" }, "le paramètre n'ouvre rien quand le serveur est réglé");
    // copie du site sans fonctions : ouverte, sauf dans un navigateur qui a déjà vu le vrai service
    repondre(async () => new Response("<html>404</html>", { status: 404, headers: { "content-type": "text/html" } }));
    assert.deepEqual(await Acc.etatAcces({ dejaVu: true }), { mode: "erreur" });
    assert.deepEqual(await Acc.etatAcces({ dejaVu: false }), { mode: "ouverte" });
    for (const statut of [403, 429, 502]) {
      repondre(async () => new Response("<html>refus</html>", { status: statut, headers: { "content-type": "text/html" } }));
      assert.deepEqual(await Acc.etatAcces({ dejaVu: false }), { mode: "erreur" }, String(statut));
    }
    repondre(async () => { throw new TypeError("Failed to fetch"); });
    assert.deepEqual(await Acc.etatAcces(), { mode: "erreur" });
    repondre(async () => new Response(JSON.stringify({ erreur: "service_en_preparation" }), { status: 503, headers: { "content-type": "application/json" } }));
    assert.deepEqual(await Acc.etatAcces(), { mode: "erreur" });
  } finally { globalThis.fetch = avant; }
  const app = readFileSync(path.join(MODULE, "js", "app.mjs"), "utf8");
  assert.match(app, /estDemo = a\.mode === "demonstration"/);
  assert.match(app, /if \(a\.mode === "ouverte"\) \{\s+ouvrirParcours\(\);/);
  assert.match(readFileSync(path.join(MODULE, "index.html"), "utf8"), /<div id="parcours" class="cache">/);
});
await essai("page des fondateurs : clé tapée (jamais dans l'adresse), textes posés par textContent", () => {
  const html = readFileSync(path.join(MODULE, "admin.html"), "utf8");
  const js = readFileSync(path.join(MODULE, "js", "admin.mjs"), "utf8");
  assert.match(html, /type="password"/); assert.match(html, /noindex/);
  assert.ok(!/<script>(?!<\/script>)/.test(html), "script en ligne");
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(js), "HTML injecté");
  assert.ok(!/location|searchParams|localStorage|sessionStorage/.test(js), "clé hors de la page");
  assert.match(js, /authorization: "Bearer " \+ cle/);
});

// ════════════════════════════════════════════════════════════════════════
// Les mots de l'écran (js/textes.mjs) : les phrases du moteur redites simplement ; le PDF, l'Excel et le CSV gardent les leurs.
const T = await import(pathToFileURL(path.join(MODULE, "js", "textes.mjs")).href);
await essai("écran : « toute heure de début convient » quand toutes conviennent, sinon le conseil du moteur tel quel", () => {
  const c = (statuts) => statuts.map((statut, i) => ({ debut: i * 30, statut }));
  assert.equal(T.conseilEnClair(c(Array(48).fill("recommande")), "commencez entre 0 h 00 et 23 h 30", "9 h"), "Pour 9 h de travaux, toute heure de début convient : la gêne reste faible, de jour comme de nuit.");
  assert.equal(T.conseilEnClair(c(["limite", ...Array(47).fill("recommande")]), "commencez entre 0 h 30 et 23 h 30", "9 h"), "Pour 9 h de travaux, commencez entre 0 h 30 et 23 h 30.");
});
await essai("écran : ni TMJA réparti « selon le profil de repli », ni note Sétra ; les chiffres restent, une phrase inconnue passe telle quelle", () => {
  for (const [dite, attendue] of [
    ["TMJA 2025 réparti heure par heure selon le profil de repli (note Sétra n° 77), faute de profil horaire observé.", /^$/],
    ["TMJA médian de 44 stations du réseau départemental à moins de 50 km", /^D'après 44 comptages du réseau départemental à moins de 50 km/],
    ["TMJA de 1 200 véh/j hors du domaine de validité de la note Sétra n° 77 (2 500 à 22 000 véh/j) : profil indicatif.", /indicative.*2 500 à 22 000 véhicules par jour.*1 200\.$/],
    ["Sens 1 : la demande dépasse la capacité (127 %).", /^Sens 1 : .*\(127 %\)\.$/],
    ["avec 10 % de trafic en plus : demande supérieure à la capacité (104 %)", /^avec 10 % de trafic en plus : plus de véhicules .*\(104 %\)$/],
  ]) { const t = T.enClair(dite); assert.match(t, attendue); assert.ok(!/TMJA|Sétra|véh\/j|capacité/.test(t), t); }
  assert.equal(T.enClair("Une phrase nouvelle du moteur."), "Une phrase nouvelle du moteur."); assert.deepEqual(T.toutesEnClair(["a", "TMJA réparti heure par heure selon le profil de repli (note Sétra n° 77), faute de profil horaire observé."]), ["a"]);
  assert.equal(T.sourceEnClair("Comptages (Vaucluse) (Licence Ouverte 2.0 (Etalab))"), "Comptages (Vaucluse), Licence Ouverte 2.0 (Etalab)"); assert.equal(T.sourceEnClair("Données AVATAR — Cerema"), "Données AVATAR — Cerema");
  const page = readFileSync(path.join(MODULE, "index.html"), "utf8") + readFileSync(path.join(MODULE, "js", "app.mjs"), "utf8");
  assert.ok(!/le serveur les compresse|source de secours|au pas de 5 minutes/.test(page));
});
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
    assert.equal(a.infos.badge_libelle, a.infos.distance_km > 0.5 ? "Mesuré sur la même route" : "Mesuré ici");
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
  await essai("déviation plus courte ou plus rapide que la route fermée : jamais de temps négatif, un message, pas de vert", () => {
    const dev = (m) => N.calculer(pyodide, etat({ type: "deviation", trafic_dev: "moyen", ...m }));
    for (const [m, motif] of [[{ directe_km: 5, deviation_km: 2 }, /^Vérifiez les deux longueurs : la déviation \(2 km\) est plus courte que le trajet habituel \(5 km\)\. En attendant, le détour est compté pour zéro minute\.$/],
      [{ directe_km: 5, deviation_km: 5.5, vitesse_dev: 130 }, /^Vérifiez la longueur et la vitesse : avec 5,5 km à 130 km\/h/]]) {
      const r = dev(m); assert.ok(r.ok, JSON.stringify(r.erreurs)); const { verdict, chiffres, par_heure } = r.complements;
      assert.match(verdict.a_verifier, motif); assert.equal(r.resultats.avertissements[0], verdict.a_verifier); assert.notEqual(verdict.couleur, "vert"); assert.match(verdict.phrase, /longueur à vérifier/);
      const lignes = Object.fromEntries(r.resultats.parametres.mesure); assert.match(lignes["Itinéraire fermé"], /^5,0 km à 80 km/); assert.match(lignes["Itinéraire de déviation"], m.deviation_km === 2 ? /^2,0 km/ : /^5,5 km/);
      assert.ok(chiffres.perdu_vh >= 0 && r.resultats.global.gene_vh >= 0, `${chiffres.perdu_vh}`); assert.ok(par_heure.flatMap((s) => s.heures).every((h) => h.temps_perdu_vh >= 0)); assert.ok(Math.abs(r.resultats.global.allongement_min) < 0.05);
    }
    const juste = dev({ directe_km: 2, deviation_km: 5 }); assert.equal(juste.complements.verdict.a_verifier, null); assert.ok(juste.resultats.global.allongement_min > 0);
  });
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
  await essai("un seul calcul de la file en voitures (7,5 m par voiture, comme le moteur), repris par l'écran, le PDF et l'Excel", () => {
    const r = N.calculer(pyodide, etat({ longueur_m: 300 }));
    const ch = r.complements.chiffres;
    assert.equal(ch.longueur_voiture_m, 7.5);
    assert.ok(ch.file_m > 0);
    const pic = Math.max(...r.resultats.sens.map((x) => x.indicateurs.file_max_m), ...r.complements.par_heure.flatMap((x) => x.heures.map((h) => h.file_max_m)));
    assert.equal(ch.voitures, Math.max(1, Math.round(pic / 7.5)));
    assert.equal(ch.file_m, Math.round(pic / 10) * 10);
    const textes = JSON.parse(pyodide.runPython(`
import json, note_site, site_infratrafic as _s
from infratrafic_web import note_pdf as N
t = note_site._chiffres(_s._DERNIER["complements"], N._styles())
json.dumps([c.text for ligne in t._cellvalues for c in ligne])`));
    assert.ok(textes.some((x) => x.includes(`environ ${ch.voitures} voitures`)), textes.join(" | "));
    assert.ok(textes.some((x) => x.includes(`${ch.file_m} m`)), textes.join(" | "));
    const app = readFileSync(path.join(MODULE, "js", "app.mjs"), "utf8");
    assert.match(app, /ch\.voitures/); assert.ok(!/fileM \/ 6/.test(app), "second calcul à l'écran");
  });
  await essai("erreur imprévue (valeur d'un mauvais type) : message simple, jamais de trace Python", () => {
    for (const r of [N.calculer(pyodide, etat({ longueur_m: { x: 1 } })), N.calculer(pyodide, { ...etat(), lieu: null }),
      N.apercu(pyodide, { ...etat(), lieu: null }), N.apercu(pyodide, { ...etat(), voie: 3 })]) {
      assert.equal(r.ok, false);
      const texte = r.erreurs.join(" ");
      assert.ok(!/Traceback|File "|Error|line \d/.test(texte), texte);
    }
  });
  await essai("CSV et Excel : une valeur qui commence par = + - @ reste du texte (apostrophe), les nombres négatifs restent des nombres", async () => {
    const e = etat();
    e.lieu = { ...LIEU, adresse: '=HYPERLINK("http://x.invalid","clic")', commune: "+33 Pertuis" };
    e.reference = "@SOMME(A1:A9)";
    assert.ok(N.calculer(pyodide, e).ok);
    const csv = N.tableauCsv(pyodide);
    const champs = csv.split("\n").flatMap((l) => l.split(";")).map((c) => c.replace(/^"|"$/g, ""));
    assert.ok(champs.some((c) => c.startsWith("'+33 Pertuis")), "lieu neutralisé");
    assert.ok(!champs.some((c) => /^[=+@]/.test(c) || /^-(?!\d)/.test(c)), champs.filter((c) => /^[=+@-]/.test(c)).join(" | "));
    assert.equal(pyodide.runPython("import site_infratrafic as _s\n_s.csv_sans_formule('a;-12,5;=1+1;-x;@y\\n')"), "a;-12,5;'=1+1;'-x;'@y\n");
    const x = await N.classeurXlsx(pyodide, lire);
    pyodide.FS.writeFile("/tmp/essai.xlsx", x);
    const debuts = JSON.parse(pyodide.runPython(`
import json, openpyxl
wb = openpyxl.load_workbook("/tmp/essai.xlsx")
vals = [c.value for ws in wb.worksheets for r in ws.iter_rows() for c in r]
json.dumps({"formules": [v for v in vals if isinstance(v, str) and v[:1] in "=+-@"],
            "ref": [v for v in vals if isinstance(v, str) and "SOMME" in v],
            "types": sorted({c.data_type for ws in wb.worksheets for r in ws.iter_rows() for c in r if c.value is not None})})`));
    assert.deepEqual(debuts.formules, []);
    assert.deepEqual(debuts.ref, ["'@SOMME(A1:A9)"]);
    assert.ok(!debuts.types.includes("f"), "cellule de formule");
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
      assert.equal(st.licence.nom, "Données publiques du Cerema (AVATAR)");
      assert.ok(!JSON.stringify(p).match(/non précisée|licence précisée/i), "licence non précisée publiée");
      assert.notEqual(st.profil_horaire, "absent");
      const r = N.calculer(pyodide, { lieu: { lat, lon, adresse: "A1", commune: "", axe: "A1" }, voie: { type: "autoroute" },
        trafic: { mode: "station", station: st.id, type_jour: "jo", part_sens1: 0.5, pl: null },
        mesure: { type: "neutralisation", debut: "21:00", fin: "05:00", voies_neutralisees: 1, sens: "sens1" } });
      assert.ok(r.ok, JSON.stringify(r.erreurs));
      assert.equal(r.complements.trafic.licence, "Données publiques du Cerema (AVATAR)");
      assert.ok(!JSON.stringify(r).match(/non précisée|usage commercial/i));
    });
    // Constat de la relecture du 11/12 : Pertuis, avenue de Verdun, feux 100 m 8 h-17 h, 10 604 véh/j à l'écran, puis
    // 15 852 véh/j une fois la simulation rouverte par son adresse. Les deux comptages proches sont à égalité ou
    // presque (D956 à 2,38 km, D973 à 2,49 km) : tout écart d'état entre la page et son adresse change le comptage.
    // L'adresse porte le comptage choisi et les travaux, et la relecture rend exactement le même calcul.
    await essai("rouvrir l'adresse de la page rend exactement le même résultat (Pertuis, avenue de Verdun)", async () => {
      const idx = JSON.parse(readFileSync(path.join(DONNEES, "index.json"), "utf8"));
      const src = JSON.parse(readFileSync(path.join(DONNEES, "sources.json"), "utf8"));
      const k = Object.fromEntries(idx.champs.map((c, i) => [c, i]));
      const { lat, lon } = ETAT_VERDUN.lieu;
      const lignes = idx.stations.filter((l) => Math.abs(l[k.lat] - lat) < 1 && Math.abs(l[k.lon] - lon) < 1.4);
      const det = { ...JSON.parse(readFileSync(path.join(DONNEES, "dep", "84.json"), "utf8")).stations };
      N.chargerReleve(pyodide, { champs: idx.champs, sources: idx.sources, fiches: Object.fromEntries(src.sources.map((x) => [x.code, x])), lignes, details: det });
      const p = N.proposer(pyodide, { lat, lon, type_voie: "rue_double_sens", axe: "", type_jour: "jo" });
      const ids = p.stations.map((x) => x.id);
      assert.deepEqual(ids.slice(0, 2), ["cd84-comptages|084.4956.18", "cd84-comptages|084.4973.48"], "classement des deux comptages proches");
      const pourPython = (e) => ({ lieu: e.lieu, voie: e.voie, trafic: { ...e.trafic, ...e.reglagesTrafic }, mesure: { ...e.mesure }, reference: e.reference, site: "essai.invalid" });
      for (const station of ids.slice(0, 2)) {
        const e = { ...structuredClone(ETAT_VERDUN), trafic: { mode: "station", station } };
        const r1 = N.calculer(pyodide, pourPython(e));
        const adresse = A.encoder(e, { etape: 4, mesureChoisie: true });
        const d = A.decoder(adresse, ETAT_DEFAUT);
        const r2 = N.calculer(pyodide, pourPython(d.etat));
        assert.ok(r1.ok && r2.ok);
        assert.equal(r2.complements.trafic.tmja_retenu, r1.complements.trafic.tmja_retenu, station);
        assert.deepEqual(r2.complements.chiffres, r1.complements.chiffres, station);
        assert.equal(r2.resultats.global.gene_vh, r1.resultats.global.gene_vh, station);
      }
      // et les deux comptages donnent bien deux résultats différents : c'est le comptage gardé qui fait l'égalité
      const t = ids.slice(0, 2).map((station) => N.calculer(pyodide, pourPython({ ...structuredClone(ETAT_VERDUN), trafic: { mode: "station", station } })).complements.trafic.tmja_retenu);
      assert.notEqual(t[0], t[1]);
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
  // 23/12 : par défaut, l'inscription est limitée aux communes du bêta-test ; ici, l'accès ouvert à tous (la limite est
  // essayée dans outils/essais-beta-pertuis.mjs)
  INFRABOX_COMMUNES_OUVERTES: "toutes",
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
await essai("serveur non réglé : ouvert à tous (bêta ouverte), aucune demande reçue", async () => {
  poser(false);
  assert.deepEqual(await (await appel(null, {}, "GET")).json(), { mode: "ouverte" });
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
  assert.match(MAILS[0].text, /https:\/\/essai\.invalid\/modules\/infratrafic\/admin\.html/);
  assert.ok(!/liste=1|cle|Bearer/i.test(MAILS[0].text), "clé ou API dans le mail");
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
await essai("accorder : lien d'inscription InfraCarto (« verification_manuelle », jeton typé), demande effacée", async () => {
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
await essai("décision prise une seule fois (écriture conditionnelle) : le second « accorder » ne renvoie pas de lien", async () => {
  MAILS.length = 0;
  await appel({ action: "demander", adresse: "double@be-exemple.example.org", description: DESCRIPTION });
  const jeton = decodeURIComponent(MAILS[0].text.match(/#confirmer-demande=(\S+)/)[1]);
  await appel({ action: "confirmer", jeton });
  const id = (await (await appel(null, ADMIN, "GET", "?liste=1")).json()).a_examiner[0].id;
  MAILS.length = 0;
  const [a, b] = await Promise.all([appel({ action: "accorder", id }, ADMIN), appel({ action: "accorder", id }, ADMIN)]);
  assert.ok([a.status, b.status].includes(200));
  assert.ok([a.status, b.status].some((x) => x === 409 || x === 404));
  assert.equal(MAILS.filter((m) => m.to === "double@be-exemple.example.org").length, 1, "un seul lien");
  assert.equal(demandes().size, 0);
});
await essai("purge programmée : demandes non confirmées de plus de 7 jours effacées, chaque nuit", async () => {
  const purge = await import(pathToFileURL(path.join(RACINE, "netlify", "functions", "infratrafic-purge.mts")).href);
  assert.equal(purge.config.schedule, "@daily");
  const store = lib.magasin("infratrafic-demandes");
  const il_y_a = (j) => new Date(Date.now() - j * 24 * 3600_000).toISOString();
  await store.setJSON("vieille", { id: "vieille", adresse: "a@x.example.org", description: DESCRIPTION, demande_le: il_y_a(8), confirmee: false });
  await store.setJSON("recente", { id: "recente", adresse: "b@x.example.org", description: DESCRIPTION, demande_le: il_y_a(2), confirmee: false });
  await store.setJSON("confirmee", { id: "confirmee", adresse: "c@x.example.org", description: DESCRIPTION, demande_le: il_y_a(9), confirmee: true, confirmee_le: il_y_a(8) });
  await purge.default();
  assert.deepEqual([...demandes().keys()].sort(), ["confirmee", "recente"]);
  for (const k of ["confirmee", "recente"]) await store.delete(k);
});
await essai("adresse reconnue par l'Annuaire : inscription InfraCarto ordinaire, pas d'examen", async () => {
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
await essai(`plafond global : ${fonction.PLAFOND_JOUR} demandes par jour, tous demandeurs confondus`, async () => {
  const compteurs = lib.magasin("inventaire-compteurs");
  MAGASINS.get("inventaire-compteurs").clear();
  await compteurs.setJSON("infratrafic-jour", Array.from({ length: fonction.PLAFOND_JOUR }, () => Date.now() - 1000));
  const r = await appel({ action: "demander", adresse: "plafond@exemple-tiers.org", description: DESCRIPTION });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).erreur, "trop_de_demandes");
  MAGASINS.get("inventaire-compteurs").clear();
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
