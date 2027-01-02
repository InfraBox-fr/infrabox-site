// Essais : la page d'un thème de données (retour de Pertuis, 30/12/2026). La carte suit les cases, les trois fichiers disent la même
// chose, les bulles se lisent en français, les points orange respectent leur distance, les petits fichiers sont ceux de l'inventaire.
// Lancer depuis la racine du dépôt :  node outils/essais-themes.mjs      (sans navigateur ni réseau)
//
// Témoins : nombre-carte/ancenis.json (vrais objets d'OpenStreetMap, ODbL) ; les arbres, sans témoin réel, sont inventés pour l'essai.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { kmz as faireKmz } from '../site/modules/debroussaillement/reseau/js/sorties.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), chemin = (...p) => path.join(RACINE, ...p), lire = (...p) => readFileSync(chemin(...p), 'utf8');
const html = lire('site', 'index.html'), TEMOIN = JSON.parse(lire('outils', 'nombre-carte', 'ancenis.json'));
let reussis = 0, echecs = 0;
async function essai(nom, f) { try { await f(); reussis++; console.log(`  ok   ${nom}`); } catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e.stack || e).split('\n').slice(0, 8).join('\n       ')}`); } }
function morceau(debut, fin) { const i = html.indexOf(debut), j = html.indexOf(fin, i + 1); assert.ok(i >= 0 && j > i, `repère introuvable : ${debut}`); return html.slice(i, j); }
/** Le seul fichier d'une archive KMZ. */
function doc(zip) {
  const z = Buffer.from(zip); let p = z.readUInt32LE(z.lastIndexOf(Buffer.from('PK\u0005\u0006')) + 16);
  for (;;) {
    assert.equal(z.readUInt32LE(p), 0x02014b50, 'doc.kml introuvable'); const [m, t, n, x, k, ou] = [z.readUInt16LE(p + 10), z.readUInt32LE(p + 20), z.readUInt16LE(p + 28), z.readUInt16LE(p + 30), z.readUInt16LE(p + 32), z.readUInt32LE(p + 42)];
    if (z.toString('utf8', p + 46, p + 46 + n) === 'doc.kml') { const d = ou + 30 + z.readUInt16LE(ou + 26) + z.readUInt16LE(ou + 28), b = z.subarray(d, d + t); return (m ? inflateRawSync(b) : b).toString('utf8'); }
    p += 46 + n + x + k;
  }
}
/** Un CSV à points-virgules → lignes de cellules. */
function csv(t) {
  const r = [[]]; let c = '', dans = false;
  for (let i = t[0] === '\ufeff' ? 1 : 0; i < t.length; i++) {
    const x = t[i];
    if (dans) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else dans = false; } else c += x; } else if (x === '"') dans = true;
    else if (x === ';') { r.at(-1).push(c); c = ''; } else if (x === '\n') { r.at(-1).push(c.replace(/\r$/, '')); c = ''; r.push([]); } else c += x;
  }
  if (c || r.at(-1).length) r.at(-1).push(c); else r.pop();
  return r;
}
const nu = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---------- La page, sans navigateur : son code, des éléments factices, les réponses de l'API Géo et de nos fichiers ----------
const elements = new Map(); let cases = [], demandes = [];
const faux = (id) => ({ id, innerHTML: '', textContent: '', className: '', value: '', hidden: false, isConnected: true, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], focus() {}, setAttribute() {}, appendChild() {} });
const document = {
  getElementById: (id) => cases.find((c) => c.id === id) || (/^(traits|ajout)-/.test(id) ? null : elements.get(id) || (elements.set(id, faux(id)), elements.get(id))),
  querySelectorAll: (s) => (/^input\[name="sub-/.test(s) ? cases.filter((c) => (/:checked/.test(s) ? c.name && c.checked : true)) : []), querySelector: () => null,
};
const CARRE = { type: 'Polygon', coordinates: [[[-1.3, 47.3], [-1.1, 47.3], [-1.1, 47.45], [-1.3, 47.45], [-1.3, 47.3]]] };
const ARBRES = [
  [1, 'n', 1, { natural: 'tree', species: 'fr:Micocoulier', leaf_type: 'broadleaved', height: '18', name: 'Arbre <img src=x onerror=alert(1)>', denotation: 'valeur_inconnue' }, [-11800000, 473700000]], [1, 'n', 2, { natural: 'tree' }, [-11810000, 473700000]],
  [2, 'w', 3, { natural: 'tree_row' }, [-11820000, 473700000, 1000, 0]], [4, 'w', 4, { leisure: 'park', name: 'Parc ; "central"' }, [-11830000, 473700000, 3000, 0, 0, 3000, -3000, -3000]], [8, 'w', 5, { natural: 'wood' }, { b: [-11850000, 473700000, -11840000, 473710000] }], [8, 'w', 6, { landuse: 'forest' }, { b: [-11870000, 473700000, -11860000, 473710000] }]];
const familles = { ...TEMOIN.familles, arbres: ARBRES };
const ctx = { console, document, encodeURIComponent, setTimeout, clearTimeout, URLSearchParams, AbortController, TextEncoder, performance, location: { search: '', hash: '' }, localStorage: { getItem: () => null, setItem() {} },
  fetch: async (u) => { demandes.push(String(u)); const j = /geo\.api\.gouv\.fr/.test(u) ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: CARRE, properties: { nom: 'Ancenis-Saint-Géréon', code: '44003', centre: { coordinates: [-1.18, 47.37] } } }] }
    : /donnees\/objets\/44\/44003\.json/.test(u) ? { _meta: { format: 1, date: TEMOIN.date, empreintes: Object.fromEntries(Object.keys(familles).map((f) => [f, ctx.OsmPreExtrait.empreinte(ctx.P.SUB_OBJECTS[f])])) }, familles: Object.fromEntries(Object.entries(familles).map(([f, e]) => [f, { n: e.length, e: structuredClone(e) }])) } : null;
    return { ok: !!j, status: j ? 200 : 404, json: async () => j }; } };
ctx.globalThis = ctx; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(lire('site', 'commun', 'objets-en-clair.js'), ctx); vm.runInContext(lire('site', 'commun', 'osm-pre-extrait.js'), ctx);
vm.runInContext(`const IC = () => "", ATTENTE = () => "", getMyCommune = () => "Ancenis", setMyCommune = () => {}, invInseeDuNom = () => null, invAjout = async () => null, INV_DOCUMENTS = [];
  ${/const escHtml = .*/.exec(html)[0]}
  ${morceau('const FOOT_HW', '        // INVENTAIRE:FIN referencement-objets-moteur')}
  renderExportPanel = () => {}; montrerAjout = (key, a) => { AJOUT[key] = a; };
  globalThis.P = { SUB_OBJECTS, OFFICIAL_SUBS, DATA_DETAILS, AFFICHE, MEMOIRE, LAST_EXPORT, montrerObjets, exportTable, geojsonToCsv, exportKml, featureColor, LEGENDS, ORANGE, CERNE, JAUNE, GROUPES_AJOUT, groupeAjout, pointsAjout };`, ctx);
const P = ctx.P, C = ctx.ObjetsEnClair, OSM = Object.keys(P.SUB_OBJECTS);
const ouvrir = (k) => { cases = P.SUB_OBJECTS[k].map((s) => ({ name: `sub-${k}`, value: s.id, checked: true })); if (k === 'signalisation_horizontale') cases.push({ id: `traits-${k}`, value: 'traits', checked: true }); delete P.AFFICHE[k]; elements.clear(); document.getElementById(`commune-input-${k}`).value = 'Ancenis'; };
const cocher = (...ids) => cases.forEach((c) => { c.checked = ids.includes(c.value); });
// la phrase, sans les détails techniques, repliés à l'écran
const montrer = async (k) => { await P.montrerObjets(k); return { objets: P.LAST_EXPORT[k].geojson.features.filter((f) => f.properties.TYPE_ENTITE !== 'Contour communal'), geojson: P.LAST_EXPORT[k].geojson, phrase: document.getElementById(`extraction-status-${k}`).innerHTML.replace(/<div class="tech">[\s\S]*<\/div>/, '').trim() }; };
const PAGES = {}; for (const k of OSM.filter((x) => familles[x])) { ouvrir(k); PAGES[k] = await montrer(k); }

console.log('1. La carte et les fichiers suivent les cases');
await essai('bois seul : les bois, pas un arbre ; ni la carte ni les fichiers n’en gardent un', async () => {
  ouvrir('arbres'); assert.equal((await montrer('arbres')).objets.length, 6);
  cocher('bois'); const { objets, geojson, phrase } = await montrer('arbres');
  assert.equal(objets.map((f) => f.properties.SOUS_OBJET_ID).join(), 'bois,bois'); assert.match(phrase, /<strong>2 objets<\/strong> à Ancenis-Saint-Géréon \(44\), dans OpenStreetMap, données du 16 décembre 2026\./);
  const t = csv(P.geojsonToCsv(geojson)); assert.equal(t.length, 3); assert.ok(t.slice(1).every((l) => l[0] === 'Bois / forêt'));
  assert.equal(P.exportKml('arbres', geojson).split('<Placemark>').length - 1, 2);
});
await essai('chaque case, seule : que des objets de son type, autant que le nombre écrit à côté', async () => {
  for (const k of Object.keys(PAGES)) {
    ouvrir(k); const nombres = {};
    for (const c of cases.map((x) => x.value)) { cocher(c); nombres[c] = (await montrer(k)).objets; }
    const parType = (await ctx.OsmPreExtrait.famille(k, '44003', P.SUB_OBJECTS[k], new Set(P.SUB_OBJECTS[k].map((s) => s.id)), 50000)).preExtrait.parType;
    for (const [c, l] of Object.entries(nombres)) { assert.equal(l.length, parType[c] || 0, `${k} / ${c}`); if (c !== 'traits') assert.ok(l.every((f) => f.properties.SOUS_OBJET_ID === c), `${k} / ${c}`); }
  }
});
await essai('aucune case : une phrase simple, la commune seule, rien à télécharger ; recocher ramène tout', async () => {
  ouvrir('arbres'); await montrer('arbres'); cocher(); const r = await montrer('arbres');
  assert.equal(r.objets.length, 0); assert.match(r.phrase, /Aucune case cochée\./); assert.doesNotMatch(r.phrase, /erreur|Réessayer|Aucun objet/);
  cocher('arbre', 'alignement', 'parc', 'bois'); assert.equal((await montrer('arbres')).objets.length, 6);
});
await essai('cocher ne redemande rien au réseau', async () => {
  ouvrir('panneaux'); await montrer('panneaux'); demandes = []; cocher('stop'); await montrer('panneaux'); cocher('stop', 'feux'); await montrer('panneaux'); assert.deepEqual(demandes, []);
});
await essai('une case ne change pas de commune ; la phrase remplace la liste brute', async () => {
  ouvrir('panneaux'); await montrer('panneaux'); document.getElementById('commune-input-panneaux').value = 'Nantes'; demandes = []; assert.match((await montrer('panneaux')).phrase, /Ancenis/); assert.deepEqual(demandes, []);
  for (const { phrase } of Object.values(PAGES)) { assert.ok(phrase.length < 400, phrase); assert.doesNotMatch(phrase, /Point|LineString|\d\.\d{3}|<li|fr:/); }
  assert.doesNotMatch(html, /Voir la carte et télécharger|extract-btn|rb-exemples/);
});

console.log('2. Trois fichiers, un même contenu');
await essai('Google Earth et Excel : mêmes objets, mêmes colonnes, mêmes valeurs, même source, même licence, même date', async () => {
  for (const [k, { geojson, objets }] of Object.entries(PAGES)) {
    const [tete, ...lignes] = csv(P.geojsonToCsv(geojson)), kml = doc(await faireKmz(P.exportKml(k, geojson))), s = geojson.metadata.sources_et_licence;
    assert.equal(lignes.length, objets.length, k); assert.equal(tete.at(-1), 'GEOMETRIE_WKT');
    const lus = kml.split('<Placemark>').slice(1).map((m) => JSON.stringify([...m.matchAll(/<Data name="([^"]*)"><value>([^<]*)<\/value>/g)].map((x) => [nu(x[1]), nu(x[2])]))).sort();
    const dits = lignes.map((l) => JSON.stringify(tete.slice(0, -1).map((c, i) => [c, l[i]]).filter(([, v]) => v !== ''))).sort();
    assert.deepEqual(lus, dits, k); assert.ok(lignes.every((l) => l[tete.indexOf('SOURCE_LICENCE')] === `${s.producteurs} — ${s.licence}` && l[tete.indexOf('DATE_MAJ_SOURCE')] === '2026-12-16'), k);
    for (const m of [s.producteurs, s.licence, s.page_source, '16 décembre 2026', s.non_affiliation]) assert.ok(nu(nu(kml)).includes(m), `${k} : ${m}`);
    assert.equal((kml.match(/<(Point|LineString|Polygon|MultiGeometry)>/g) || []).length >= objets.length, true, k); assert.doesNotMatch(kml, /undefined|NaN|\[object/);
  }
});
await essai('un fichier KML bien formé, un dossier par type avec son nombre, rien d’exécutable', () => {
  const kml = P.exportKml('arbres', PAGES.arbres.geojson), pile = [];
  for (const m of kml.matchAll(/<(\/?)([A-Za-z]+)[^>]*?(\/?)>/g)) { if (m[1]) assert.equal(pile.pop(), m[2]); else if (!m[3]) pile.push(m[2]); }
  assert.equal(pile.length, 0); assert.deepEqual([...kml.matchAll(/<Folder><name>([^<]*)/g)].map((m) => nu(m[1])), ['Arbre isolé (2)', "Alignement d'arbres (1)", 'Parc / jardin public (1)', 'Bois / forêt (2)']);
  for (const [, d] of kml.matchAll(/<description>([\s\S]*?)<\/description>/g)) assert.doesNotMatch(nu(d), /<(?!\/?(b|br|a)\b)/, 'une étiquette piégée reste du texte');
});
await essai('les noms de colonnes n’ont pas changé', () => {
  for (const c of ['SOUS_OBJET', 'ESSENCE', 'GEOMETRIE', 'ID_SOURCE', 'OSM_TAGS', 'DATE_EXTRACTION']) assert.ok(csv(P.geojsonToCsv(PAGES.arbres.geojson))[0].some((x) => x.startsWith(c)), c);
});

console.log('3. Les bulles, en français');
await essai('ni nom technique, ni « fr: », ni valeur inconnue ou anglaise ; une étiquette piégée est inoffensive', () => {
  for (const [k, { objets }] of Object.entries(PAGES)) for (const f of objets) {
    const fiche = C.fiche(k, f.properties), b = C.bulle(fiche), t = nu(b.replace(/<[^>]+>/g, ' | '));
    assert.doesNotMatch(t, /[A-Z]{3,}_[A-Z]|\bfr:|FR:| \/ [A-Z][a-z]+ \||Non renseigné|undefined|null|\b(yes|no|unknown|marked|asphalt|crossing)\b/, `${k} : ${t}`); assert.ok(fiche.titre && !/[_:]/.test(fiche.titre), fiche.titre);
    assert.doesNotMatch(b, /<img|onerror=[^&]*>|javascript:/i);
  }
  const m = C.fiche('arbres', PAGES.arbres.objets[0].properties); assert.deepEqual(JSON.parse(JSON.stringify(m.lignes)).slice(1, 4), [['Essence', 'Micocoulier'], ['Feuillage', 'feuillu'], ['Hauteur', '18 m']]); assert.ok(!JSON.stringify(m).includes('valeur_inconnue'));
});
await essai('dates, horaires et identifiants : dits en clair, ou tus', () => {
  assert.equal(C.jour('1992-04-01'), '1er avril 1992'); assert.equal(C.jour('26/06/2021'), '26 juin 2021'); assert.equal(C.jour('bientôt'), null);
  const h = (v) => (C.fiche('defibrillateurs', { DISPONIBILITE: v }).lignes.find(([m]) => m === 'Horaires') || [])[1];
  assert.equal(h('24/7'), '24 h sur 24, 7 jours sur 7'); assert.equal(h('Mo-Fr 08:00-18:30; PH off'), 'lundi à vendredi 8 h à 18 h 30 ; jours fériés fermé'); assert.equal(h('Mo-Su off'), undefined); assert.equal(h('Jan-Mar Mo 10:00-12:00'), undefined); assert.equal(h('aux heures de la mairie'), 'aux heures de la mairie');
  assert.ok(!C.fiche('urbanisme', { COUCHE_GPU: 'Servitude I4', CATEGORIE_SUP: 'I4', NOM_SERVITUDE: 'I4_4446_ABC_ass' }).lignes.some(([m]) => m === 'Nom'));
});
await essai('la page n’ouvre pas d’autre bulle, et la légende parle comme elle', () => {
  assert.doesNotMatch(html, /popupHtml/); assert.equal((html.match(/bindPopup\(\(\) => ObjetsEnClair\.bulle\(/g) || []).length, 2);
  for (const [c, l] of Object.values(P.LEGENDS).flat()) { assert.match(c, /^#[0-9a-f]{6}$/); assert.doesNotMatch(l, /PPRN|PPRT|ICPE|SUP|GPU/, l); }
});

console.log('4. Ce qu’InfraCarto ajoute');
await essai('la distance de chaque thème, au mètre près ; un trait d’alignement compte ; le code du panneau aussi', () => {
  const lat = 43.69, x = (m) => Math.round((5.5 + m / (111320 * Math.cos(lat * Math.PI / 180))) * 1e6), inv = (o, champs = ['lon', 'lat']) => ({ champs, objets: o }), y = Math.round(lat * 1e6), noeud = (types) => ({ type: 'node', lon: 5.5, lat, types });
  for (const [k, types] of [['arbres', ['arbre']], ['candelabres', ['candelabre']], ['signalisation_horizontale', ['pieton']], ['panneaux', ['panneau']]]) {
    const d = C.AJOUTS[k], p = [0, d.metres - 0.3, d.metres + 0.3].map((m) => [x(m), y, 'B14']); assert.deepEqual([...C.ajoutes(inv(p, ['lon', 'lat', 'code']), [noeud(types)], d)].map((o) => o[0]), [p[2][0]], k);
    assert.equal(C.ajoutes(inv(p, ['lon', 'lat', 'code']), [], d).length, 3); assert.match(C.phraseAjout(d), new RegExp(`^${d.nom} sans .* à moins de ${d.metres}\u00a0m$`));
  }
  const trait = { type: 'way', types: ['alignement'], geometry: [{ lon: 5.499, lat }, { lon: 5.501, lat }] }; assert.equal(C.ajoutes(inv([[x(0), y + 50]]), [trait], C.AJOUTS.arbres).length, 0, 'à 5,6 m du trait'); assert.equal(C.ajoutes(inv([[x(0), y + 90]]), [trait], C.AJOUTS.arbres).length, 1, 'à 10 m du trait');
  assert.equal(C.ajoutes(inv([[x(0), y]]), [noeud(['bois'])], C.AJOUTS.arbres).length, 1, 'un bois ne cache pas un arbre'); assert.equal(C.ajoutes(inv([[x(0), y]]), [noeud(['velo'])], C.AJOUTS.signalisation_horizontale).length, 1);
  const pan = (code) => C.ajoutes(inv([[x(0), y, code]], ['lon', 'lat', 'code']), [noeud(['stop'])], C.AJOUTS.panneaux).length; assert.deepEqual([pan('AB4'), pan('B14')], [0, 1], 'un stop connu ne cache qu’un stop');
});
await essai('l’écran dit la distance et « à vérifier sur place » ; jamais « sûr » ni « certain » ; l’orange a son cerne', () => {
  const m = morceau('function montrerAjout(', 'function poserAjout('); assert.match(m, /phraseAjout\(ajout\.def\)/); assert.match(m, /Relevé automatique, à vérifier sur place\./); assert.doesNotMatch(m, /certain|\bsûrs?\b/);
  const inv = JSON.parse(lire('site/inventaires/84089/arbres.json')), f = C.ficheInventaire(inv, [5504220, 43694275, 22.6, inv.terrains.indexOf('voirie'), inv.voies.indexOf('Avenue de Verdun')]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.lignes)), [['Hauteur', 'environ 23 m'], ['Terrain (présumé)', 'voirie'], ['Voie la plus proche', 'Avenue de Verdun'], ['Vu', 'entre le 26 juin 2021 et le 17 juillet 2021']]);
  assert.ok(inv.objets.every((o) => o[3] >= 0), 'chaque arbre a son terrain présumé public');
  const rues = lire('site/inventaires/84089/arbres-par-voie.csv').replace(/^\ufeff/, '').trim().split('\r\n').slice(1).map((l) => l.split(';'));
  assert.equal(rues.reduce((t, l) => t + Number(l[1]), 0), inv.nombre, 'le tableau par rue compte tous les arbres, une fois'); assert.ok(rues.every((l) => Number(l[1]) === Number(l[2]) + Number(l[3]) + Number(l[4]))); assert.match(f.notes.join(), /à vérifier sur place/); assert.deepEqual([P.ORANGE, P.CERNE], ['#ea580c', '#431407']);
  const charte = lire('site/commun/charte.css'); assert.ok(charte.includes(`--ch-orange: ${P.ORANGE}; --ch-orange-900: ${P.CERNE};`));
});

console.log('5. Les petits fichiers de l’inventaire');
const { themes, total } = new Function(`${morceau('const INV_CATALOGUE = {', 'const invJson = ')} return INV_CATALOGUE["84089"];`)();
const publie = lire('site/inventaire-pertuis.csv').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean), entete = publie[0], COUCHE = { arbres: 'arbres au bord des voies', candelabres: 'candélabres', signalisation_horizontale: 'passages piétons', panneaux: 'panneaux de police' };
await essai('chaque objet du CSV publié est dans un seul petit fichier : mêmes lignes, mêmes places, même nombre qu’à l’écran', () => {
  const vus = [];
  for (const [k, t] of Object.entries(themes)) {
    const j = JSON.parse(lire('site', `${t.base}.json`)), c = lire('site', `${t.base}.csv`).replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean), kml = doc(readFileSync(chemin('site', `${t.base}.kmz`)));
    assert.equal(c[0], entete); assert.ok(!/_/.test(entete) && /;Latitude;Longitude;Précision de la position;Identifiant;Géométrie \(WKT\)$/.test(entete), 'titres en français, colonnes techniques à la fin'); assert.deepEqual([j.nombre, j.objets.length, c.length - 1, kml.split('<Placemark').length - 1], Array(4).fill(t.nombre), k); vus.push(...c.slice(1));
    assert.ok(c.slice(1).every((l) => l.split(';')[0].replace(/"/g, '').toLowerCase() === COUCHE[k]), k); assert.equal(`${path.basename(t.base)}`, C.AJOUTS[k].fichier);
    // les places : le petit fichier arrondit au millionième de degré (10 cm)
    const [tete, ...lignes] = csv(c.join('\n')), la = tete.findIndex((x) => /^lat/i.test(x)), lo = tete.findIndex((x) => /^longitude/i.test(x)), places = new Set(j.objets.map((o) => `${o[0]} ${o[1]}`)), autour = (x) => [Math.floor(x * 1e6), Math.ceil(x * 1e6)];
    assert.ok(la >= 0 && lo >= 0); for (const l of lignes) assert.ok(autour(+l[lo]).some((a) => autour(+l[la]).some((b) => places.has(`${a} ${b}`))), `${k} : ${l[lo]} ${l[la]}`);
  }
  assert.deepEqual(vus.sort(), publie.slice(1).sort()); assert.equal(vus.length, total);
});
await essai('les tailles écrites sur les boutons sont celles des fichiers ; le fichier de la carte reste léger', () => {
  const dire = (n) => (n < 95000 ? `${Math.round(n / 1000)} Ko` : `${(n / 1e6).toFixed(1).replace('.', ',')} Mo`), poids = (f) => statSync(chemin('site', f)).size;
  for (const [k, t] of Object.entries(themes)) { assert.deepEqual([t.kmz, t.csv], [dire(poids(`${t.base}.kmz`)), dire(poids(`${t.base}.csv`))], k); assert.ok(poids(`${t.base}.json`) < (k === 'arbres' ? 200000 : 150000), k); /* 6 255 arbres : 57 Ko une fois compressés par le serveur */ }
});
await essai('licences : rien d’OpenStreetMap ni d’adresse dans les fichiers InfraCarto ; rien d’InfraCarto dans les fichiers publics', async () => {
  for (const t of Object.values(themes)) for (const x of [lire('site', `${t.base}.json`), lire('site', `${t.base}.csv`), doc(readFileSync(chemin('site', `${t.base}.kmz`)))]) assert.doesNotMatch(x, /openstreetmap|ODbL|mapillary|[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  for (const t of Object.values(themes)) for (const x of [lire('site', `${t.base}.json`), doc(readFileSync(chemin('site', `${t.base}.kmz`)))]) assert.match(x, /Licence Ouverte 2\.0/);
  const f = morceau('function exportTable(', '        // ---------- Panneau d\'aperçu ----------'); assert.doesNotMatch(f, /AJOUT|inventaire/i, 'les exports ne connaissent pas les points orange');
  assert.doesNotMatch(morceau('async function invAjout(', 'function invPlusLoinDansTiroir('), /LAST_EXPORT|saveBlob/);
});
await essai('un inventaire n’est demandé que pour une commune et un thème qui en ont un, en accès libre', async () => {
  const demandes2 = [], f = new Function('ObjetsEnClair', 'enMemoire', 'invEtatServeur', 'invOuverte', 'fetch', `${morceau('const INV_CATALOGUE = {', 'const invJson = ')} ${morceau('async function invAjout(', 'function invPlusLoinDansTiroir(')} return invAjout;`);
  const faire = (ouverte) => f(C, async (_, l) => l(), async () => 'ouverte', () => ouverte, async (u) => { demandes2.push(u); return { ok: true, json: async () => JSON.parse(lire('site', u)) }; });
  assert.equal(await faire(true)('ponts', '84089', { ok: true, elements: [] }), null); assert.equal(await faire(true)('arbres', '13001', { ok: true, elements: [] }), null); assert.equal(await faire(false)('arbres', '84089', { ok: true, elements: [] }), null); assert.deepEqual(demandes2, []);
  const a = await faire(true)('arbres', '84089', { ok: true, elements: [] }); assert.equal(a.objets.length, 6255); assert.deepEqual(demandes2, ['inventaires/84089/arbres.json']);
  for (const p of [{ ok: false, elements: [] }, { ok: true, truncated: true, elements: [] }]) assert.equal((await faire(true)('arbres', '84089', p)).objets, null, 'liste publique absente ou coupée : pas de point orange');
});
await essai('le serveur connaît chacun de ces fichiers, et eux seuls (même règle que l’inventaire entier)', () => {
  const dossier = readdirSync(chemin('site/inventaires/84089')).map((f) => `/inventaires/84089/${f}`).sort(), src = lire('netlify/functions/fichiers-publics.mts'), liste = [.../path: \[([\s\S]*?)\]/.exec(src)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(liste.filter((p) => p.startsWith('/inventaires/')).sort(), dossier); assert.equal(dossier.length, 13); assert.deepEqual(readdirSync(chemin('site/inventaires')).filter((x) => !x.startsWith('.')), ['84089']);
  assert.match(lire('netlify.toml'), /\[functions\."fichiers-publics"\]\n\s*included_files = \[[^\]]*"site\/inventaires\/84089\/\*"/);
});

await essai('arbres : une couleur par groupe, la même sur la carte, dans la légende, dans le texte et dans Google Earth', () => {
  const inv = JSON.parse(lire('site/inventaires/84089/arbres.json')), n = {}; for (const o of inv.objets) { const g = P.groupeAjout('arbres', inv, o); n[g[0]] = (n[g[0]] || 0) + 1; }
  assert.deepEqual(n, { voirie: 3145, terrain: 3110 }); assert.equal(P.GROUPES_AJOUT.arbres.map((g) => g[1]).join(), `${P.ORANGE},${P.JAUNE}`); assert.equal(P.groupeAjout('candelabres', {}, []), null);
  assert.deepEqual([P.pointsAjout('arbres'), P.pointsAjout('panneaux')], ['points orange et jaunes', 'points orange']);
  assert.match(themes.arbres.note, /Orange : 3\s145 sur la voirie\..*Jaune : 3\s110 sur un terrain public\./); assert.ok(lire('site/commun/charte.css').includes(`--ch-jaune: ${P.JAUNE};`)); assert.match(lire('site/rubriques/rubriques.css'), /i\.rb-orange\.rb-jaune \{ background: var\(--ch-jaune\); \}/);
  for (const f of ['site/inventaires/84089/arbres.kmz', 'site/pertuis-multicouches.kmz']) { const k = doc(readFileSync(chemin(f))); assert.deepEqual([k.split('#picto-arbre-voirie<').length - 1, k.split('#picto-arbre-terrain-public<').length - 1], [3145, 3110], f);
    for (const m of k.matchAll(/Terrain présumé : ([^<]+)<br>.*?<styleUrl>#([^<]+)</g)) assert.equal(m[2], m[1] === 'voirie' ? 'picto-arbre-voirie' : 'picto-arbre-terrain-public'); }
});

console.log('6. L’encart et le téléphone');
await essai('l’encart reste dans le thème : ses nombres, ses deux fichiers, l’inventaire complet en lien discret', () => {
  const boite = { innerHTML: '' }, e = (k, vue, ajout, ouvert = true) => { new Function('document', 'AFFICHE', 'AJOUT', 'INV_IA_PAR_FAMILLE', 'INV_ETAT_FAMILLE', 'INV_DOCUMENTS', 'INV_PILOTE', 'invTexteOuvert', 'INV_FORMAT', 'escHtml', 'IC', 'pointsAjout', `${morceau('const INV_CATALOGUE = {', 'const invJson = ')} ${morceau('function invPlusLoinDansTiroir(', 'async function invAllerPlusLoin(')} invPlusLoinDansTiroir(${JSON.stringify(k)});`)(
    { getElementById: () => boite }, { [k]: vue }, { [k]: ajout }, { arbres: { oui: 'arbres', source: 'au laser', note: 'note' }, ponts: { oui: 'ponts', source: 'sur la carte' } }, {}, ['urbanisme'], { nom: 'Pertuis', themes }, () => ouvert, (n) => Number(n).toLocaleString('fr-FR'), String, () => '', P.pointsAjout); return boite.innerHTML; };
  const p = e('arbres', { insee: '84089' }, { def: C.AJOUTS.arbres, objets: Array(2005) }); assert.match(p, /InfraCarto a relevé 6\s255 arbres présumés publics au bord des routes à Pertuis/); assert.match(p, /2\s005 n'ont pas d'arbre connu à moins de 8\sm/); assert.match(p, /présumés publics/); assert.match(p, /pas une preuve de propriété/); assert.match(p, /un arbre de rue sur deux manque/); assert.match(p, /vérifier sur place/); assert.match(p, /ce sont les points orange et jaunes/); assert.match(p, /près d'un sur cinq semblait pousser dans un jardin privé/);
  assert.deepEqual([...p.matchAll(/href="([^"]+)" download="([^"]+)"/g)].map((m) => m.slice(1)), [['inventaires/84089/arbres.kmz', 'releve-infracarto-arbres-pertuis.kmz'], ['inventaires/84089/arbres.csv', 'releve-infracarto-arbres-pertuis.csv'], ['inventaires/84089/arbres-par-voie.csv', 'releve-infracarto-arbres-par-voie-pertuis.csv']]); assert.match(p, /Inventaire complet de Pertuis<\/button> : tous les objets ensemble \(9\s552\)/);
  assert.doesNotMatch(e('arbres', { insee: '84089' }, null), /n'ont pas/); const v = e('arbres', { insee: '84147' }, null); assert.match(v, /Voir l'exemple de Pertuis/); assert.doesNotMatch(v, /download=/); assert.doesNotMatch(e('ponts', { insee: '84089' }, null), /download=|exemple/);
  assert.match(e('grilles_avaloirs', { insee: '84089' }, null), /ne relève pas encore cet objet/); const reel = e('arbres', { insee: '84089' }, null, false); assert.doesNotMatch(reel, /download=/); assert.match(reel, /Voir l'inventaire de ma commune/);
});
await essai('au téléphone, la carte ne passe en plein écran qu’à la demande ; cocher ne fait pas défiler la page', () => {
  const m = lire('site/mobile/site-mobile.mjs'), a = m.slice(m.indexOf('function preparerApercu('), m.indexOf('function pleinEcran('));
  assert.deepEqual([...a.matchAll(/(.*)pleinEcran\((\w+)\)/g)].map((x) => [x[2], /addEventListener/.test(x[1])]), [['false', true], ['true', true], ['false', false]]); assert.doesNotMatch(a, /scrollIntoView/); assert.doesNotMatch(m, /downloadCommuneGeoJSON/);
});
await essai('trois boutons, dans l’ordre : Google Earth, Excel, QGIS ; aucun service extérieur pour les faire', () => {
  const r = morceau('function renderExportPanel(', 'const AJOUT = {}'); assert.deepEqual([...r.matchAll(/downloadExport\('\$\{key\}','(\w+)'\)[^>]*>[^<]*<span>([^<]*)<small>([^<]*)/g)].map((m) => m.slice(1)), [['kmz', 'Pour Google Earth', 'KMZ, rien à installer'], ['csv', 'Pour Excel', 'CSV'], ['geojson', 'Pour QGIS et les SIG', 'GeoJSON']]);
  assert.match(html, /import\("\.\/modules\/debroussaillement\/reseau\/js\/sorties\.mjs"\)/); assert.ok(existsSync(chemin('site/modules/debroussaillement/reseau/js/sorties.mjs')));
});
console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`); process.exit(echecs ? 1 : 0);
