// Essais de la lecture des objets OpenStreetMap pré-extraits (site/commun/osm-pre-extrait.js) et du secours Overpass,
// sans navigateur ni réseau : fetch est simulé. Lancer depuis la racine du dépôt :  node outils/essais-osm-pre-extrait.mjs
//
//  1. Les sélecteurs du script d'extraction (outils/releves_nationaux/objets_osm.py) sont ceux de SUB_OBJECTS de la page,
//     dans le même ordre (le masque de chaque élément en dépend), et l'empreinte calculée par la page est la même.
//  2. Un fichier pré-extrait donne les mêmes éléments qu'Overpass (format out geom) : nœud, way, relation, emprise,
//     géométrie, point représentatif, classement en sous-objet.
//  3. Filtre des sous-objets cochés, plafond de 50 000 objets, famille rangée dans un fichier à part.
//  4. Secours : fichier absent, illisible, d'un autre format ou d'autres sélecteurs → null, et la page interroge Overpass
//     (requête simulée, une seule, rien n'est envoyé) ; fichier présent → aucun appel à Overpass.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(path.join(RACINE, 'site', 'index.html'), 'utf8');
const module = readFileSync(path.join(RACINE, 'site', 'commun', 'osm-pre-extrait.js'), 'utf8');
const script = readFileSync(path.join(RACINE, 'outils', 'releves_nationaux', 'objets_osm.py'), 'utf8');

let reussis = 0, echecs = 0;
const file = [];   // essais et titres, joués dans l'ordre à la fin (essais asynchrones)
function essai(nom, f) { file.push({ nom, f }); }
function titre(t) { file.push({ titre: t }); }

// Morceaux de la page, pris tels quels entre deux repères
function morceau(debut, fin) {
  const i = html.indexOf(debut), j = html.indexOf(fin, i + 1);
  assert.ok(i >= 0 && j > i, `repère introuvable : ${debut}`);
  return html.slice(i, j);
}
const codePage = [
  morceau('const FOOT_HW', '// Vues dérivées'),
  morceau('const uniq = arr', 'function getSelectedSubObjects'),
  morceau('const OVERPASS_MAX_ELEMENTS', 'const DATA_DETAILS'),
  morceau('function isAreaTags', '// ---------- API 2 : OpenStreetMap / Nominatim'),
  morceau('function buildOsmFeature', 'function buildFamilySynthesis'),
  morceau('function ringToWkt', 'function downloadExport'),
].join('\n');

function bac(fetchSimule) {
  const ctx = { console: { warn() {}, log() {} }, URL, encodeURIComponent, setTimeout, clearTimeout, AbortController, fetch: fetchSimule };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(module, ctx);
  vm.runInContext(codePage + '\n;globalThis.P = { SUB_OBJECTS, classifySubObject, OVERPASS_MAX_ELEMENTS, overpassGeometry, representativePoint, fetchOverpassFamily, OSM_SELECTORS, uniq, buildOsmFeature, geojsonToCsv };', ctx);
  return ctx;
}
const reponse = (corps, statut = 200) => ({ ok: statut >= 200 && statut < 300, status: statut, json: async () => (typeof corps === 'string' ? JSON.parse(corps) : corps) });

titre('1. Sélecteurs du script = sélecteurs de la page');
const ctx0 = bac(async () => reponse({}, 404));
const SUB_OBJECTS_VM = ctx0.P.SUB_OBJECTS;
const SUB_OBJECTS = SUB_OBJECTS_VM;   // (objets du bac : comparer leurs copies JSON, autre « realm »)
const copie = (x) => JSON.parse(JSON.stringify(x));
// Sous-objets du script : ("id", [('sélecteur', …), …]) famille par famille, dans l'ordre du fichier
function sousObjetsDuScript() {
  const r = {};
  const corps = script.slice(script.indexOf('SOUS_OBJETS = {'), script.indexOf('FAMILLES = list(SOUS_OBJETS)'));
  let fam = null;
  for (const l of corps.split('\n')) {
    const mf = l.match(/^ {4}"([a-z_]+)": \[/);
    if (mf) { fam = mf[1]; r[fam] = []; continue; }
    const ms = l.match(/^\s+\("([a-z-]+)", \[/);
    if (ms) r[fam].push({ id: ms[1], selectors: [] });
    for (const m of l.matchAll(/\('((?:node|way|relation|nwr)\[[^']*)'/g)) r[fam][r[fam].length - 1].selectors.push(m[1]);
  }
  return r;
}
const duScript = sousObjetsDuScript();
essai('mêmes familles, mêmes sous-objets dans le même ordre', () => {
  assert.deepEqual(Object.keys(duScript), copie(Object.keys(SUB_OBJECTS)));
  for (const fam of Object.keys(SUB_OBJECTS)) assert.deepEqual(duScript[fam].map(s => s.id), copie(SUB_OBJECTS[fam].map(s => s.id)), fam);
});
essai('mêmes sélecteurs, texte exact', () => {
  for (const fam of Object.keys(SUB_OBJECTS)) for (const [k, s] of SUB_OBJECTS[fam].entries()) assert.deepEqual(duScript[fam][k].selectors, copie(s.selectors), `${fam}/${s.id}`);
});
essai('empreintes : même calcul que le script (valeurs écrites par objets_osm.py le 17/12/2026)', () => {
  // python -c "from objets_osm import empreinte, FAMILLES; print({f: empreinte(f) for f in FAMILLES})"
  const PYTHON = { candelabres: '7a96e375', arbres: 'dfe5bca7', poubelles_bancs: 'a22e5b6c', ponts: 'e589a70c', panneaux: '7067351c',
    bouches_incendie: '698727e2', grilles_avaloirs: 'c11872ea', signalisation_horizontale: 'f83cf42c' };
  // Si SUB_OBJECTS change, ces valeurs changent : il faut alors refaire la pré-extraction (la page ignore les anciens fichiers).
  for (const [fam, h] of Object.entries(PYTHON)) assert.equal(ctx0.OsmPreExtrait.empreinte(SUB_OBJECTS[fam]), h, fam);
});

// Un fichier de commune fabriqué : un nœud, une way fermée (parc), une relation (bois), un élément pris par deux sous-objets
const E = (o) => ctx0.OsmPreExtrait.empreinte(SUB_OBJECTS[o]);
const way = [55012345, 437012345, 100, 0, 0, 100, -100, 0, 0, -100];       // carré fermé de 5 points
const fichierCommune = () => ({
  _meta: { format: 1, commune: '84089', date: '2026-12-16T21:21:18Z', source: 'extraits Geofabrik', extrait: 'provence-alpes-cote-d-azur-latest.osm.pbf',
    mentions: '© contributeurs OpenStreetMap, ODbL 1.0', empreintes: Object.fromEntries(Object.keys(SUB_OBJECTS).map(f => [f, E(f)])) },
  familles: {
    arbres: { n: 3, e: [
      [1, 'n', 11, { natural: 'tree', genus: 'Platanus' }, [55000001, 437000002]],
      [4, 'w', 22, { leisure: 'park', name: 'Parc' }, way],
      [8, 'r', 33, { type: 'multipolygon', landuse: 'forest' }, { b: [55000000, 437000000, 55001000, 437002000], l: [way] }],
    ] },
    candelabres: { n: 2, e: [
      [3, 'n', 44, { highway: 'street_lamp', light_source: 'lantern' }, [55100000, 437100000]],
      [2, 'n', 45, { light_source: 'floodlight' }, [55100001, 437100001]],
    ] },
    panneaux: { n: 0, e: [] },
    ponts: { n: 1, fichier: '84089-ponts.json' },
  },
});
const fichierPonts = { _meta: { format: 1 }, e: [[1, 'w', 66, { bridge: 'yes', highway: 'primary' }, [55000000, 437000000, 10, 10]]] };

function serveur(routes, journal = []) {
  return async (url, init) => {
    journal.push({ url: String(url), methode: (init && init.method) || 'GET' });
    const r = routes[String(url)];
    if (r instanceof Error) throw r;
    return r === undefined ? reponse('Not found', 404) : reponse(r);
  };
}
const ROUTES = () => ({ 'donnees/objets/84/84089.json': fichierCommune(), 'donnees/objets/84/84089-ponts.json': fichierPonts });
const tous = (fam) => new Set(SUB_OBJECTS[fam].map(s => s.id));

titre('2. Le fichier donne les éléments d\'Overpass');
essai('nœud, way et relation au format out geom', async () => {
  const c = bac(serveur(ROUTES()));
  const r = await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000);
  assert.equal(r.ok, true); assert.equal(r.mode, 'fichier pré-extrait'); assert.equal(r.truncated, false);
  assert.equal(r.osmBase, '2026-12-16T21:21:18Z');
  const [n, w, rel] = r.elements;
  assert.deepEqual(JSON.parse(JSON.stringify(n)), { type: 'node', id: 11, lat: 43.7000002, lon: 5.5000001, tags: { natural: 'tree', genus: 'Platanus' } });
  assert.equal(w.type, 'way'); assert.equal(w.geometry.length, 5);
  assert.deepEqual(JSON.parse(JSON.stringify(w.geometry[1])), { lat: 43.7012345, lon: 5.5012445 });
  assert.deepEqual(JSON.parse(JSON.stringify(w.bounds)), { minlat: 43.7012345, minlon: 5.5012345, maxlat: 43.7012445, maxlon: 5.5012445 });
  assert.equal(rel.type, 'relation'); assert.equal(rel.members[0].role, 'outer');
  assert.deepEqual(JSON.parse(JSON.stringify(rel.bounds)), { minlat: 43.7, minlon: 5.5, maxlat: 43.7002, maxlon: 5.5001 });
});
essai('même géométrie, même point et même sous-objet qu\'une réponse Overpass équivalente', async () => {
  const c = bac(serveur(ROUTES()));
  const r = await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000);
  // Ce qu'Overpass renvoie pour les mêmes objets (out geom : bounds + geometry ; relation : members avec geometry)
  const pts = [[5.5012345, 43.7012345], [5.5012445, 43.7012345], [5.5012445, 43.7012445], [5.5012345, 43.7012445], [5.5012345, 43.7012345]].map(([lon, lat]) => ({ lat, lon }));
  const ov = [
    { type: 'node', id: 11, lat: 43.7000002, lon: 5.5000001, tags: { natural: 'tree', genus: 'Platanus' } },
    { type: 'way', id: 22, bounds: { minlat: 43.7012345, minlon: 5.5012345, maxlat: 43.7012445, maxlon: 5.5012445 }, geometry: pts, tags: { leisure: 'park', name: 'Parc' } },
    { type: 'relation', id: 33, bounds: { minlat: 43.7, minlon: 5.5, maxlat: 43.7002, maxlon: 5.5001 }, members: [{ type: 'way', ref: 1, role: 'outer', geometry: pts }], tags: { type: 'multipolygon', landuse: 'forest' } },
  ];
  const P = c.P, j = (x) => JSON.stringify(x);
  r.elements.forEach((el, k) => {
    assert.equal(j(P.overpassGeometry(el)), j(P.overpassGeometry(ov[k])), `géométrie ${el.type}`);
    assert.equal(j(P.representativePoint(el)), j(P.representativePoint(ov[k])), `point ${el.type}`);
    assert.equal(P.classifySubObject(P.SUB_OBJECTS.arbres, el.tags).id, P.classifySubObject(P.SUB_OBJECTS.arbres, ov[k].tags).id);
  });
  assert.equal(P.overpassGeometry(r.elements[1]).type, 'Polygon');
  assert.equal(P.overpassGeometry(r.elements[2]).type, 'MultiLineString');
});

essai('bois réduit à son emprise : un point, celui qu\'Overpass donnerait, accepté par l\'aperçu et les exports', async () => {
  const routes = ROUTES();
  routes['donnees/objets/84/84089.json'].familles.arbres.e = [
    [8, 'w', 77, { landuse: 'forest' }, { b: [55012345, 437012345, 55012445, 437012445] }],
    [8, 'r', 33, { type: 'multipolygon', natural: 'wood', name: 'Bois' }, { b: [55000000, 437000000, 55001000, 437002000] }],
  ];
  const c = bac(serveur(routes));
  const r = await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000);
  const P = c.P, j = (x) => JSON.stringify(x);
  const pts = [[5.5012345, 43.7012345], [5.5012445, 43.7012345], [5.5012445, 43.7012445], [5.5012345, 43.7012345]].map(([lon, lat]) => ({ lat, lon }));
  const enDirect = [
    { type: 'way', id: 77, bounds: { minlat: 43.7012345, minlon: 5.5012345, maxlat: 43.7012445, maxlon: 5.5012445 }, geometry: pts, tags: { landuse: 'forest' } },
    { type: 'relation', id: 33, bounds: { minlat: 43.7, minlon: 5.5, maxlat: 43.7002, maxlon: 5.5001 }, members: [{ type: 'way', role: 'outer', geometry: pts }], tags: { type: 'multipolygon', natural: 'wood', name: 'Bois' } },
  ];
  const features = r.elements.map((el, k) => {
    const g = P.overpassGeometry(el), pt = P.representativePoint(el);
    assert.equal(g.type, 'Point');
    assert.equal(j(pt), j(P.representativePoint(enDirect[k])), 'même point représentatif (LATITUDE, LONGITUDE)');
    assert.equal(j(g.coordinates), j(pt));
    assert.equal(P.classifySubObject(P.SUB_OBJECTS.arbres, el.tags).id, 'bois');
    return P.buildOsmFeature(g, pt, { ID_ARBRE: `ARB_${el.id}` }, `${el.type}/${el.id}`, 'OpenStreetMap', el.tags, {});
  });
  assert.equal(features[0].properties.GEOMETRIE, 'Point'); assert.equal(features[0].properties.URL_OSM, 'https://www.openstreetmap.org/way/77');
  const csv = P.geojsonToCsv({ type: 'FeatureCollection', metadata: {}, features });
  assert.match(csv, /;POINT \(5\.5012395\d* 43\.7012395/); assert.match(csv, /landuse=forest/);   // même calcul qu'en direct : centre de l'emprise
  JSON.stringify({ type: 'FeatureCollection', features });   // GeoJSON sérialisable
});

titre('3. Sous-objets cochés, plafond, fichier à part');
essai('seuls les éléments pris par un sous-objet coché (masque)', async () => {
  const c = bac(serveur(ROUTES()));
  const r = await c.OsmPreExtrait.famille('candelabres', '84089', SUB_OBJECTS.candelabres, new Set(['projecteur']), 50000);
  assert.deepEqual(r.elements.map(e => e.id), [44, 45]);   // 44 : lampadaire ET source lumineuse, comme dans la réponse d'Overpass
  const r2 = await c.OsmPreExtrait.famille('candelabres', '84089', SUB_OBJECTS.candelabres, new Set(['candelabre']), 50000);
  assert.deepEqual(r2.elements.map(e => e.id), [44]);
  const r3 = await c.OsmPreExtrait.famille('panneaux', '84089', SUB_OBJECTS.panneaux, tous('panneaux'), 50000);
  assert.equal(r3.ok, true); assert.equal(r3.elements.length, 0);   // zéro objet est un résultat, pas un manque
});
essai('plafond : 50 000 au plus, « tronqué » comme en direct', async () => {
  const routes = ROUTES();
  routes['donnees/objets/84/84089.json'].familles.arbres.e = Array.from({ length: 6 }, (_, k) => [1, 'n', k + 1, { natural: 'tree' }, [55000000, 437000000]]);
  const c = bac(serveur(routes));
  const r = await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 5);
  assert.equal(r.elements.length, 5); assert.equal(r.truncated, true);
  const r2 = await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 7);
  assert.equal(r2.truncated, false);
});
essai('famille rangée à part : lue dans son fichier, le fichier de la commune lu une fois', async () => {
  const journal = [];
  const c = bac(serveur(ROUTES(), journal));
  const r = await c.OsmPreExtrait.famille('ponts', '84089', SUB_OBJECTS.ponts, tous('ponts'), 50000);
  assert.deepEqual(r.elements.map(e => e.id), [66]);
  await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000);
  assert.deepEqual(journal.map(x => x.url), ['donnees/objets/84/84089.json', 'donnees/objets/84/84089-ponts.json']);
});
essai('départements : Corse et outre-mer', () => {
  assert.equal(ctx0.OsmPreExtrait.depDe('2A004'), '2A'); assert.equal(ctx0.OsmPreExtrait.depDe('97411'), '974'); assert.equal(ctx0.OsmPreExtrait.depDe('75056'), '75');
  assert.equal(ctx0.OsmPreExtrait.dateFr('2026-12-16T21:21:18Z'), '16 décembre 2026');
});

titre('4. Secours Overpass (réseau simulé)');
const REPONSE_OVERPASS = { osm3s: { timestamp_osm_base: '2026-12-17T10:00:00Z' }, elements: [{ type: 'area', id: 3600102478 }, { type: 'node', id: 44, lat: 43.71, lon: 5.51, tags: { highway: 'street_lamp' } }] };
// Reproduit l'enchaînement de la page : pré-extrait d'abord, Overpass seulement à défaut
async function extraire(c, key, insee) {
  const P = c.P, subs = P.SUB_OBJECTS[key];
  const pre = await c.OsmPreExtrait.famille(key, insee, subs, tous(key), P.OVERPASS_MAX_ELEMENTS);
  return pre || await P.fetchOverpassFamily(key, insee, '43.6,5.4,43.8,5.6', P.uniq(subs.flatMap(s => s.selectors)), { attentes: [0] });
}
for (const [cas, routes] of [
  ['fichier absent (404)', {}],
  ['réseau en échec', { 'donnees/objets/84/84089.json': new TypeError('Failed to fetch') }],
  ['JSON illisible', { 'donnees/objets/84/84089.json': '{"_meta":' }],
  ['autre format', { 'donnees/objets/84/84089.json': { ...fichierCommune(), _meta: { ...fichierCommune()._meta, format: 2 } } }],
  ['sélecteurs changés depuis l\'extraction (empreinte)', { 'donnees/objets/84/84089.json': { ...fichierCommune(), _meta: { ...fichierCommune()._meta, empreintes: { candelabres: '00000000' } } } }],
  ['famille absente du fichier', { 'donnees/objets/84/84089.json': { ...fichierCommune(), familles: {} } }],
]) {
  essai(`${cas} → Overpass, une seule requête`, async () => {
    const journal = [];
    const reseau = serveur(routes, journal);
    const c = bac(async (url, init) => {
      if (String(url).includes('overpass')) { journal.push({ url: String(url), methode: init.method, corps: init.body }); return reponse(REPONSE_OVERPASS); }
      return reseau(url, init);
    });
    const r = await extraire(c, 'candelabres', '84089');
    assert.equal(r.ok, true); assert.equal(r.mode, 'zone administrative INSEE'); assert.equal(r.preExtrait, undefined);
    assert.deepEqual(r.elements.map(e => e.id), [44]);
    const appels = journal.filter(x => x.url.includes('overpass'));
    assert.equal(appels.length, 1); assert.equal(appels[0].methode, 'POST');
    assert.match(decodeURIComponent(appels[0].corps), /area\["ref:INSEE"="84089"\]/);
  });
}
essai('fichier présent → aucun appel à Overpass', async () => {
  const journal = [];
  const c = bac(async (url, init) => { journal.push(String(url)); return (ROUTES()[String(url)] ? reponse(ROUTES()[String(url)]) : reponse('', 404)); });
  const r = await extraire(c, 'candelabres', '84089');
  assert.equal(r.preExtrait.date, '2026-12-16T21:21:18Z');
  assert.ok(!journal.some(u => u.includes('overpass')));
});
essai('après un échec de lecture, le fichier est redemandé la fois suivante', async () => {
  let n = 0;
  const c = bac(async (url) => { n++; if (n === 1) throw new TypeError('Failed to fetch'); return reponse(ROUTES()[String(url)] || '', ROUTES()[String(url)] ? 200 : 404); });
  assert.equal(await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000), null);
  assert.equal((await c.OsmPreExtrait.famille('arbres', '84089', SUB_OBJECTS.arbres, tous('arbres'), 50000)).ok, true);
});
essai('la page lit le fichier avant Overpass et l\'annonce par sa date', () => {
  const i = html.indexOf('OsmPreExtrait.famille(key, codeInsee'), j = html.indexOf('const ov = pre || await fetchOverpassFamily(');
  assert.ok(i > 0 && j > i);
  assert.match(html, /<script src="commun\/osm-pre-extrait\.js"><\/script>\s*<script>\s*const CONFIG_APP_NAME/);
  assert.match(html, /données OpenStreetMap du \$\{OsmPreExtrait\.dateFr\(pre\.preExtrait\.date\)\}/);
});

// 5. Facultatif : un vrai fichier produit par objets_osm.py, dans site/donnees/objets/ ou dans le dossier OBJETS_OSM
//    (OBJETS_OSM=<sortie de l'assemblage> node outils/essais-osm-pre-extrait.mjs)
const DOSSIER_OBJETS = process.env.OBJETS_OSM || path.join(RACINE, 'site', 'donnees', 'objets');
const vrai = path.join(DOSSIER_OBJETS, '84', '84089.json');
if (existsSync(vrai)) {
  titre('5. Fichier réel de Pertuis (présent dans la copie)');
  essai('Pertuis : chaque famille se lit, sous-objets reconnus', async () => {
    const corps = readFileSync(vrai, 'utf8');
    const c = bac(async (url) => { const f = path.join(DOSSIER_OBJETS, String(url).replace(/^donnees\/objets\//, '')); return existsSync(f) ? reponse(readFileSync(f, 'utf8')) : reponse('', 404); });
    for (const fam of Object.keys(SUB_OBJECTS)) {
      const r = await c.OsmPreExtrait.famille(fam, '84089', SUB_OBJECTS[fam], tous(fam), 50000);
      assert.ok(r && r.ok, fam);
      for (const el of r.elements) assert.ok(c.P.classifySubObject(SUB_OBJECTS[fam], el.tags), `${fam} ${el.type}/${el.id}`);
    }
    assert.ok(JSON.parse(corps)._meta.mentions.includes('ODbL'));
  });
}

for (const x of file) {
  if (x.titre) { console.log(x.titre); continue; }
  try { await x.f(); reussis++; console.log(`  ok   ${x.nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${x.nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
