// Essais de site/donnees/reseaux.json, reseaux-objets.json et accueil/donnees/reseaux-carte/ (gestionnaires de réseaux routiers), sans dépendance ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-reseaux.mjs
// Les fichiers sont fabriqués par outils/reseaux_gestionnaires.py, outils/reseaux_objets.py et outils/reseaux_carte.py.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const lire = (...p) => JSON.parse(readFileSync(path.join(RACINE, "site", ...p), "utf8"));
const doc = lire("donnees", "reseaux.json");
const perimetres = lire("donnees", "perimetres.json");
const arretes = lire("modules", "arretes", "donnees", "index.json");
const parId = new Map(doc.reseaux.map((r) => [r.id, r]));
const deType = (t) => doc.reseaux.filter((r) => r.type === t);
const simple = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const trouver = (q) => doc.reseaux.filter((r) => [r.nom, r.nomLong, ...r.alias].some((n) => simple(n).includes(simple(q)))).map((r) => r.id);

let n = 0;
const essai = (nom, f) => { f(); n++; console.log("ok", nom); };

essai("le fichier reste petit et cite ses sources", () => {
  assert.ok(statSync(path.join(RACINE, "site", "donnees", "reseaux.json")).size <= 60 * 1024);
  assert.match(doc.version, /^\d{4}-\d\d-\d\d$/);
  assert.ok(doc.sources.length >= 3 && doc.sources.every((s) => s.includes("Licence Ouverte")));
  assert.match(doc.attribution, /IGN/);
  assert.doesNotMatch(JSON.stringify(doc), /OpenStreetMap|@/);
});

essai("chaque réseau a la forme attendue", () => {
  assert.equal(parId.size, doc.reseaux.length, "identifiants uniques");
  const connus = new Set(["type", "id", "nom", "nomLong", "alias", "routes", "km", "kmNumerotees", "pourLaRegion", "communes", "departements", "reseauArretes", "objets", "peu", "objetsDate", "ponts"]);
  for (const r of doc.reseaux) {
    assert.ok(["dir", "region", "departement", "metropole", "autoroute"].includes(r.type), r.id);
    assert.match(r.id, /^[a-zA-Z0-9-]+$/);
    assert.ok(r.nom && r.nomLong && Array.isArray(r.alias), r.id);
    assert.equal(new Set(r.alias).size, r.alias.length, r.id);
    for (const k of Object.keys(r)) assert.ok(connus.has(k), `${r.id} : ${k}`);
    for (const k of ["km", "communes"]) assert.ok(r[k] === null || (Number.isInteger(r[k]) && r[k] > 0), `${r.id} : ${k}`);
    assert.ok(r.departements.length > 0, r.id);
    assert.deepEqual(r.departements, [...new Set(r.departements)].sort(), r.id);
    for (const d of r.departements) assert.ok(perimetres.departements[d], `${r.id} : ${d}`);
    if (r.routes) {
      assert.ok(r.routes.length > 0 && new Set(r.routes).size === r.routes.length, r.id);
      for (const x of r.routes) assert.match(x, /^[AN][1-9]\d{0,3}[A-Z]?$/, r.id);
    } else assert.ok(["departement", "metropole"].includes(r.type), r.id);
  }
});

essai("les listes sont complètes", () => {
  assert.equal(doc.reseaux.filter((r) => /^dir-/.test(r.id)).length, 11, "onze DIR");
  assert.equal(deType("autoroute").length, 22, "22 sociétés sur la page du ministère");
  const couverts = deType("departement").flatMap((r) => r.departements);
  assert.deepEqual([...couverts].sort(), Object.keys(perimetres.departements).sort(), "chaque département une fois");
  for (const r of deType("metropole")) assert.ok(perimetres.epci[r.id.replace("metropole-", "")], r.id);
});

essai("les départements sont ceux que la route traverse", () => {
  for (const [id, deps] of [["arcour", ["45", "89"]], ["atlandes", ["33", "40"]], ["alienor", ["33", "40", "64"]], ["alicorne", ["14", "61"]], ["escota", ["04", "05", "06", "13", "83", "84"]],
    ["dir-mediterranee", ["04", "05", "13", "30", "34", "48", "83", "84"]], ["dir-ouest", ["22", "29", "35", "44", "49", "53", "56"]]])
    assert.deepEqual(parId.get(id).departements, deps, id);
  assert.ok(!parId.get("cofiroute").departements.includes("76") && parId.get("cofiroute").departements.includes("53"));
});

essai("un réseau ne traverse pas plus de communes qu'il n'y en a", () => {
  const parDep = {}, communes = new Set(Object.values(perimetres.epci).flatMap((e) => Object.keys(e.communes)));
  assert.ok(![...communes].some((c) => /^(132|751|6938)/.test(c)), "les arrondissements ne sont pas des communes");
  for (const c of communes) { const d = /^9[78]/.test(c) ? c.slice(0, 3) : c.slice(0, 2); parDep[d] = (parDep[d] || 0) + 1; }
  assert.equal(parDep["13"], 119);
  // cinq communes au plus d'écart : les îles sans intercommunalité et les fusions de l'année
  for (const r of doc.reseaux) if (r.communes) assert.ok(r.communes <= r.departements.reduce((s, d) => s + (parDep[d] || 0), 0) + 5, `${r.id} : ${r.communes} communes`);
  assert.ok(parId.get("departement-13").communes <= 119);
  for (const r of deType("metropole")) assert.ok(r.communes <= Object.keys(perimetres.epci[r.id.replace("metropole-", "")].communes).length, r.id);
});

essai("les longueurs suivent les chiffres publiés", () => {
  const somme = (l) => l.reduce((s, r) => s + (r.km || 0), 0);
  const concede = somme(deType("autoroute"));
  assert.ok(concede > 9200 * 0.95 && concede < 9200 * 1.08, `réseau concédé : ${concede} km pour près de 9 200`);
  // chiffres des sites publics des gestionnaires et du ministère, lus le 24/12/2026 : [identifiant, km publiés, écart admis]
  for (const [id, km, tolerance] of [["dir-nord", 1100, 0.05], ["dir-nord-ouest", 1070, 0.05], ["dir-massif-central", 900, 0.05], ["dir-mediterranee", 670, 0.05],
    ["region-auvergne-rhone-alpes", 754, 0.03], ["region-grand-est", 523, 0.03], ["aliae", 88, 0.03],
    ["departement-50", 7780, 0.03], ["departement-33", 6400, 0.03], ["departement-72", 4272, 0.03], ["departement-14", 5620, 0.03], ["departement-38", 4701, 0.03], ["departement-31", 6200, 0.03]]) {
    const r = parId.get(id);
    if (r.km !== null) assert.ok(Math.abs(r.km - km) <= km * tolerance, `${id} : ${r.km} km, publié ${km}`);
  }
});

essai("ce qu'un agent taperait mène au bon réseau", () => {
  for (const [q, id] of [["CD13", "departement-13"], ["conseil départemental 13", "departement-13"], ["bouches du rhone", "departement-13"], ["DIRMED", "dir-mediterranee"],
    ["dir med", "dir-mediterranee"], ["direction interdépartementale des routes méditerranée", "dir-mediterranee"], ["escota", "escota"], ["vinci autoroutes", "escota"],
    ["paris rhin rhone", "aprr"], ["bas-rhin", "departement-67-68"], ["CD2A", "departement-2A-2B"], ["grand lyon", "metropole-200046977"], ["pont de normandie", "cci-seine-estuaire"]])
    assert.ok(trouver(q).includes(id), `${q} → ${trouver(q)}`);
});

essai("les noms de départements ont le bon article", () => {
  for (const [d, nom] of [["13", "Département des Bouches-du-Rhône"], ["84", "Département de Vaucluse"], ["01", "Département de l'Ain"], ["35", "Département d'Ille-et-Vilaine"],
    ["41", "Département de Loir-et-Cher"], ["75", "Ville de Paris"], ["59", "Département du Nord"], ["974", "Département de La Réunion"]])
    assert.equal(deType("departement").find((r) => r.departements.includes(d)).nomLong, nom);
});

essai("les arrêtés relevés existent", () => {
  // Tout DiaLog est hors de git (outils/build/recuperer_arretes_dialog.sh) : sans lui, seule la DIR Méditerranée se vérifie.
  const dialog = path.join(RACINE, "site", "modules", "arretes", "donnees", "dialog", "index.json");
  if (!existsSync(dialog)) { console.log("   (donnees/dialog/ absent : réseaux de DiaLog non vérifiés)"); return; }
  const sirets = new Set([...arretes.reseaux, ...JSON.parse(readFileSync(dialog, "utf8")).organisations].map((a) => a.siret));
  const lies = doc.reseaux.filter((r) => r.reseauArretes);
  assert.ok(lies.length >= 10);
  for (const r of lies) assert.ok(sirets.has(r.reseauArretes), r.id);
  assert.equal(parId.get("dir-mediterranee").reseauArretes, "13000176100365");
});

const carte = await import("../site/accueil/reseau-carte.mjs");
const routiers = doc.reseaux.filter((r) => ["dir", "region", "autoroute"].includes(r.type));
const cartes = new Map(routiers.filter((r) => r.km).map((r) => [r.id, lire("accueil", "donnees", "reseaux-carte", `${r.id}.json`)]));

essai("une carte pour chaque DIR, région et société dont la route est ouverte, et aucune autre", () => {
  assert.deepEqual(readdirSync(path.join(RACINE, "site", "accueil", "donnees", "reseaux-carte")).sort(), [...cartes.keys()].map((id) => `${id}.json`).sort());
  assert.equal(routiers.length, 39);
  for (const [id, f] of cartes) {
    assert.ok(carte.estIdentifiant(id), id);
    assert.ok(gzipSync(JSON.stringify(f)).length < 200 * 1024, `${id} : trop lourd`);
    assert.match(f.sources.osm, /OpenStreetMap, ODbL/); assert.match(f.sources.ign, /Licence Ouverte/);
    for (const d of Object.values(f.dates)) assert.match(d, /^\d{4}-\d\d-\d\d$/);
  }
});

essai("les nombres de l'accueil sont ceux de la carte ; un nombre trop pauvre est mis de côté", () => {
  for (const r of routiers) {
    if (!r.km) { assert.ok(!r.objets, r.id); continue; }
    const f = carte.lire(cartes.get(r.id)), n = (s) => f.objets.filter((o) => o.sorte === s && o.porte !== false).length, tous = { ...r.objets, ...r.peu };
    assert.deepEqual(Object.keys(tous).sort(), ["candelabres", "feux", "panneaux", "passages", "ponts"], r.id);
    for (const [s, v] of Object.entries(tous)) assert.equal(v, n(s), `${r.id} : ${s}`);
    for (const s of ["panneaux", "candelabres"]) assert.equal(s in r.objets, n(s) >= r.km, `${r.id} : ${s}, moins d'un par kilomètre`);
    assert.equal(new Set(f.objets.filter((o) => o.id).map((o) => o.sorte + o.id)).size, f.objets.filter((o) => o.id).length, `${r.id} : un objet compté deux fois`);
  }
});

essai("les objets sont sur leurs routes, et les départements sont ceux du réseau", () => {
  for (const r of routiers.filter((x) => x.km)) {
    const f = carte.lire(cartes.get(r.id)), pts = f.lignes.flat(), b = [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])) - 0.01, Math.max(...pts.map((p) => p[k])) + 0.01]);
    for (const o of f.objets) assert.ok(o.lat > b[0][0] && o.lat < b[0][1] && o.lon > b[1][0] && o.lon < b[1][1], `${r.id} : ${o.sorte} hors du réseau`);
    for (const o of f.objets) if (o.pr) { const m = /^\d+\+\d{3,4} \((\d\d|2[AB])\)$/.exec(o.pr); assert.ok(m, `${r.id} : ${o.pr}`); }
    // la liste des routes laisse de côté les bouts de moins de 100 m, en limite de réseau : deux objets au plus y tombent
    const ailleurs = f.objets.filter((o) => o.route !== "Bretelle" && !r.routes.includes(o.route));
    assert.ok(ailleurs.length <= 2, `${r.id} : ${ailleurs.map((o) => o.route)}`);
  }
});

essai("la carte dit ce qu'elle montre, et les fichiers à télécharger portent leur licence", () => {
  const ce = carte.lire(cartes.get("dir-centre-est")), plat = (l) => l.join(" ").replace(/\u00a0/g, " ");
  assert.match(plat(carte.phrases(ce, "ponts")), /^\d+ ponts portent vos routes \([\d ]+ tabliers\)\. \d+ autres passent au-dessus, en gris/);
  const escota = carte.lire(cartes.get("escota"));
  assert.match(plat(carte.phrases(escota, "ponts", "A8")), /^\d+ ponts portent l’A8 \(/); assert.match(plat(carte.phrases(ce, "ponts", "N7")), /portent la N7 \(/); assert.match(plat(carte.phrases(escota, "panneaux", "A8")), /notés par des bénévoles sur l’A8\./);
  assert.match(plat(carte.phrases(ce, "panneaux")), /trop peu pour un inventaire : votre réseau fait 1 010 km/);
  assert.doesNotMatch(plat(carte.phrases(carte.lire(cartes.get("dir-ile-de-france")), "panneaux")), /trop peu/);
  for (const [famille, licence] of [["ponts", /Licence Ouverte/], ["panneaux", /ODbL/], ["signalisation_horizontale", /ODbL/]]) {
    const g = carte.geojson(ce, famille), une = carte.routesDe(ce, famille)[0];
    assert.match(g.metadata.sources_et_licence.licence, licence); assert.equal(g.features.length, carte.objetsDe(ce, famille).length);
    assert.ok(carte.geojson(ce, famille, une).features.every((x) => x.properties.ROUTE === une));
  }
  for (const r of routiers) assert.equal(carte.adresseDuReseau(r.id), `#${r.type}=${r.id}`);
  assert.ok(!carte.estIdentifiant("13055") && !carte.estIdentifiant("../x") && !carte.estIdentifiant("2A004"));
});

essai("les ponts suivent les chiffres publiés, qui comptent chaque tablier", () => {
  // DIR Nord-Ouest 768 ponts, DIR Nord 1 224 (sites publics) : la BD TOPO ignore les petits ouvrages, jamais l'inverse
  for (const [id, publie] of [["dir-nord-ouest", 768], ["dir-nord", 1224]]) {
    const n = carte.lire(cartes.get(id)).objets.filter((o) => o.sorte === "ponts" && o.porte).reduce((s, o) => s + o.tabliers, 0);
    assert.ok(n > publie * 0.8 && n <= publie * 1.05, `${id} : ${n} tabliers, publié ${publie}`);
  }
});

const DOSSIER = path.join(RACINE, "site", "accueil", "donnees", "ponts-departements"), departements = Object.assign({}, ...deType("departement").map((r) => r.ponts || {}));
const ponts = new Map(Object.keys(departements).map((d) => [d, carte.lire(lire("accueil", "donnees", "ponts-departements", `${d}.json`))]));

essai("les ponts des départements : un fichier pour chacun sauf Paris, léger, et le nombre de l'accueil est celui de la carte", () => {
  assert.deepEqual(readdirSync(DOSSIER).sort(), [...ponts.keys()].map((d) => `${d}.json`).sort());
  const tous = Object.keys(perimetres.departements).filter((d) => !ponts.has(d));
  assert.deepEqual(tous, ["75"], "Paris n'a pas de départementale");
  const poids = [...ponts.keys()].map((d) => statSync(path.join(DOSSIER, `${d}.json`)).size);
  assert.ok(poids.reduce((x, y) => x + y, 0) <= 10 * 1024 * 1024 && Math.max(...poids) <= 400 * 1024, `${Math.max(...poids)}`);
  for (const [d, f] of ponts) {
    assert.equal(f.id, `departement-${d}`); assert.equal(f.objets.length, departements[d], d); assert.ok(departements[d] > 30, d);
    assert.ok(f.objets.every((o) => o.sorte === "ponts" && o.porte && o.longueur >= 1 && o.tabliers >= 1), d);
    assert.equal(new Set(f.objets.map((o) => `${o.lat} ${o.lon}`)).size, f.objets.length, `${d} : un pont compté deux fois`);
    for (const o of f.objets) if (o.pr) assert.match(o.pr, /^\d+\+\d{3,4}$/, d);
    const r = deType("departement").find((x) => x.departements.includes(d));
    assert.ok(r && carte.adresseDuReseau(f.id) === `#departement=${d}` && carte.estIdentifiant(f.id), d);
  }
});

essai("la carte d'un département : ses ponts seulement, la phrase sur la ville, la licence de l'IGN", () => {
  const f = ponts.get("84"), plat = carte.phrases(f, "ponts").join(" ").replace(/\u00a0/g, " "), g = carte.geojson(f, "ponts");
  assert.match(plat, /^[\d ]+ ponts portent vos routes \([\d ]+ tabliers\)\. En ville, une départementale est souvent entretenue par la commune\. Relevé de l’IGN, à compléter : .*environ un petit pont sur cinq.* Points de repère calculés/);
  assert.match(carte.phrases(ponts.get("92"), "ponts").join(" "), /Sans points de repère/);
  assert.doesNotMatch(plat, /au-dessus|DIR Nord/);
  assert.deepEqual(carte.famillesDe(f.id), ["ponts"]); assert.equal(carte.famillesDe("escota").length, 4);
  assert.equal(g.metadata.sources_et_licence.licence, "Licence Ouverte 2.0"); assert.equal(g.features.length, departements["84"]);
  const une = carte.routesDe(f, "ponts")[0]; assert.match(une, /^D\d/); assert.ok(carte.geojson(f, "ponts", une).features.every((x) => x.properties.ROUTE === une));
});

const objets = path.join(RACINE, "site", "donnees", "reseaux-objets.json");
if (existsSync(objets)) essai("les objets par réseau : petits, entiers, rattachés à un réseau connu", () => {
  assert.ok(statSync(objets).size <= 10 * 1024);
  const o = lire("donnees", "reseaux-objets.json");
  assert.doesNotMatch(JSON.stringify(o), /OpenStreetMap/);
  for (const [id, x] of Object.entries(o.reseaux)) {
    assert.ok(parId.has(id), id);
    assert.deepEqual(Object.keys(x), ["pointsDeRepere", "echangeurs", "aires", "ponts"], id);
    for (const v of Object.values(x)) assert.ok(Number.isInteger(v) && v >= 0, id);
    // une borne par kilomètre environ
    const km = parId.get(id).km;
    if (km > 40) assert.ok(x.pointsDeRepere > km * 0.85 && x.pointsDeRepere < km * 1.25, `${id} : ${x.pointsDeRepere} points de repère pour ${km} km`);
  }
});

console.log(`${n} essais réussis`);
