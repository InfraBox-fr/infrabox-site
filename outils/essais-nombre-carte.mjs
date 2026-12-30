// Essais : le nombre annoncé et la carte ouverte depuis ce nombre disent la même chose, commune par commune.
// Lancer depuis la racine du dépôt :  node outils/essais-nombre-carte.mjs      (sans navigateur ni réseau)
//
// Le nombre suit les règles de outils/releves_nationaux/comptes_osm.py ; la carte, les cases cochées de la page (SUB_OBJECTS).
// Avant le 24/12/2026, la carte cochait tout : 17 panneaux et feux annoncés à Ancenis, 556 affichés.
// Témoin : nombre-carte/ancenis.json, les vrais objets de la commune, réduits aux étiquettes utiles (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as C from '../site/accueil/accueil-calcul.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), lire = (...p) => readFileSync(path.join(RACINE, ...p), 'utf8');
const html = lire('site', 'index.html'), comptes = lire('outils', 'releves_nationaux', 'comptes_osm.py'), TEMOIN = JSON.parse(lire('outils', 'nombre-carte', 'ancenis.json'));
let reussis = 0, echecs = 0;
async function essai(nom, f) { try { await f(); reussis++; console.log(`  ok   ${nom}`); } catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e.stack || e).split('\n').slice(0, 8).join('\n       ')}`); } }
function morceau(debut, fin) { const i = html.indexOf(debut), j = html.indexOf(fin, i + 1); assert.ok(i >= 0 && j > i, `repère introuvable : ${debut}`); return html.slice(i, j); }

// La page, en vrai : ses types, ses cases (imitées), sa lecture du fichier de la commune.
let cases = [];
const label = { querySelector: () => ({ checked: true }), classList: { toggle() {} } };
const document = { getElementById: (id) => cases.find((c) => c.id === id) || null, querySelectorAll: (s) => (/^label/.test(s) ? [label] : cases.filter((c) => (/:checked$/.test(s) ? c.name && c.checked : true))) };
const fichier = (S) => ({ _meta: { format: 1, date: TEMOIN.date, empreintes: Object.fromEntries(Object.keys(S).map((f) => [f, ctx.OsmPreExtrait.empreinte(S[f])])) }, familles: Object.fromEntries(Object.entries(TEMOIN.familles).map(([f, e]) => [f, { n: e.length, e }])) });
const ctx = { console, document, encodeURIComponent, fetch: async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(fichier(ctx.P.SUB_OBJECTS))) }) };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(`const AFFICHE = {}; ${lire('site', 'commun', 'objets-en-clair.js')}`, ctx); vm.runInContext(lire('site', 'commun', 'osm-pre-extrait.js'), ctx);
vm.runInContext(`${morceau('const FOOT_HW', 'function subObjectPickerHtml')}\nfunction subsFor(k) { return SUB_OBJECTS[k]; } function nominatimEnabled() { return false; }\n;globalThis.P = { SUB_OBJECTS, TYPES_COMPTES, COMPTES_DE, cocherTypesComptes, casesCochees, typerObjets, objetsCoches, toggleAllSubObjects };`, ctx);
const { SUB_OBJECTS, TYPES_COMPTES, COMPTES_DE } = ctx.P, plat = (x) => JSON.parse(JSON.stringify(x));
/** Ouvre le tiroir : une case par type, toutes cochées, comme subObjectPickerHtml. */
const ouvrir = (famille) => { cases = SUB_OBJECTS[famille].map((s) => ({ name: `sub-${famille}`, value: s.id, checked: true })); if (famille === 'signalisation_horizontale') cases.push({ id: `traits-${famille}`, value: 'traits', checked: true }); };
/** Les objets que la carte montre avec les cases du moment (même suite d'actions que montrerObjets : tout est lu une fois, les cases trient). */
async function montrer(famille) {
  const r = await ctx.OsmPreExtrait.famille(famille, '44003', SUB_OBJECTS[famille], new Set(SUB_OBJECTS[famille].map((s) => s.id)), 50000);
  ctx.P.typerObjets(famille, r.elements);
  return { parType: r.preExtrait.parType, objets: ctx.P.objetsCoches(famille, r.elements, ctx.P.casesCochees(famille)).map(([e]) => e) };
}
// Le compte de comptes_osm.py, en clair. « deux » : objets comptés deux fois (un passage sur un plateau est aussi un ralentisseur).
function compterTemoin() {
  const n = {}, plus = (k) => { n[k] = (n[k] || 0) + 1; }, vus = new Set(); let deux = {};
  for (const [f, l] of Object.entries(TEMOIN.familles)) for (const [, type, id, t] of l) {
    if (vus.has(type + id)) continue; vus.add(type + id);
    const noeud = type === 'n', hw = t.highway, mm = t.man_made, k = [], panneau = 'traffic_sign' in t;
    if (noeud) { if (panneau || hw === 'stop' || hw === 'give_way') k.push('panneaux'); if ((hw === 'stop' || hw === 'give_way') && !panneau) k.push('panneaux_carrefours'); if (hw === 'street_lamp' || mm === 'street_lamp') k.push('candelabres'); if (hw === 'crossing') k.push('passages'); if (hw === 'traffic_signals') k.push('feux'); }
    if ('traffic_calming' in t) k.push('ralentisseurs'); if (['bench', 'waste_basket'].includes(t.amenity)) k.push('bancs'); if (t.emergency === 'fire_hydrant') k.push('incendie'); if (['manhole', 'storm_drain'].includes(mm) || (noeud && 'manhole' in t)) k.push('avaloirs');
    k.forEach(plus); if (k.includes('passages') && k.includes('ralentisseurs')) deux.signalisation_horizontale = (deux.signalisation_horizontale || 0) + 1; if (k.includes('panneaux') && k.includes('feux')) deux.panneaux = (deux.panneaux || 0) + 1;
  }
  return { n, deux };
}
const { n: osm, deux } = compterTemoin(), familles = C.OBJETS.filter((o) => !o.sansNombre && o.id !== 'arbres');

await essai('les règles du compte n’ont pas changé (sinon : revoir TYPES_COMPTES dans la page, puis l’empreinte ici)', () => {
  const regles = comptes.slice(comptes.indexOf('def objets_noeud'), comptes.indexOf('def compter_fichier'));
  assert.equal(createHash('sha256').update(regles).digest('hex').slice(0, 16), 'aa40b842023de394');
});
await essai('chaque nombre de l’accueil a ses types, et ils existent', () => {
  const tous = new Set(Object.values(SUB_OBJECTS).flat().map((s) => s.id));
  for (const [k, l] of Object.entries(TYPES_COMPTES)) for (const t of l) assert.ok(tous.has(t), `${k} : ${t}`);
  for (const o of C.OBJETS.filter((x) => !x.sansNombre)) assert.deepEqual(plat(COMPTES_DE[o.id]), o.cles, o.id);
  assert.ok(!COMPTES_DE.ponts, 'les ponts n’ont pas de nombre : tout reste coché');
});
await essai('ouverte depuis le nombre, la carte montre ce nombre', async () => {
  for (const o of familles) {
    ouvrir(o.id); ctx.P.cocherTypesComptes(o.id);
    const { objets } = await montrer(o.id), nombre = C.compter(osm, o);
    console.log(`         ${o.id} : annoncé ${nombre}, affiché ${objets.length}${deux[o.id] ? `, ${deux[o.id]} compté(s) deux fois` : ''}`);
    assert.equal(objets.length, nombre - (deux[o.id] || 0), o.id);
  }
});
await essai('Ancenis, panneaux et feux : plus jamais 556 pour 17', async () => {
  ouvrir('panneaux'); assert.ok((await montrer('panneaux')).objets.length > 500, 'toutes cases cochées');
  ctx.P.cocherTypesComptes('panneaux'); assert.ok((await montrer('panneaux')).objets.length < 30);
});
await essai('les autres types restent proposés, décochés, avec leur nombre : celui qu’on voit en les cochant seuls', async () => {
  for (const o of familles) {
    ouvrir(o.id); ctx.P.cocherTypesComptes(o.id); assert.ok(cases.some((c) => c.checked) && cases.length === SUB_OBJECTS[o.id].length + (o.id === 'signalisation_horizontale' ? 1 : 0));
    for (const s of SUB_OBJECTS[o.id]) { for (const c of cases) c.checked = c.value === s.id; const { parType, objets } = await montrer(o.id); assert.equal(objets.length, parType[s.id], `${o.id}, ${s.id}`); }
  }
  ouvrir('signalisation_horizontale'); const { parType } = await montrer('signalisation_horizontale'); assert.ok(parType.traits > 0, 'les traits de passage piéton ont leur nombre');
});
await essai('« Ma commune » : la ligne touchée ne coche que son nombre à elle', async () => {
  for (const [famille, l, cles] of [['panneaux', ['feux'], ['feux']], ['panneaux', ['panneaux', 'panneaux_carrefours'], ['panneaux']], ['signalisation_horizontale', ['passages'], ['passages']], ['signalisation_horizontale', ['ralentisseurs'], ['ralentisseurs']]]) {
    ouvrir(famille); ctx.P.cocherTypesComptes(famille, l); assert.equal((await montrer(famille)).objets.length, cles.reduce((s, k) => s + (osm[k] || 0), 0), l.join());
  }
  assert.match(html, /invOuvrirObjet\('\$\{o\.famille\}', \['\$\{o\.id\}'/); const o = morceau('function invOuvrirObjet(', 'function invRetourParcours');
  assert.match(o, /toggleDataDrawer\(famille\);[\s\S]*cocherTypesComptes\(famille, comptes\);[\s\S]*i\.value = INV_COMMUNE\.nom/); assert.ok(!/await|setTimeout|montrerObjets/.test(o));
  assert.match(morceau('function toggleDataDrawer(', 'const AFFICHE = {}'), /setTimeout\(\(\) => \{[^}]*montrerObjets\(key\); \}, 0\)/, 'les cases d’abord, la carte ensuite : elle attend le tour suivant');
});
await essai('« Tout cocher » remet tout, traits compris', async () => {
  ouvrir('signalisation_horizontale'); ctx.P.cocherTypesComptes('signalisation_horizontale'); ctx.P.toggleAllSubObjects('signalisation_horizontale', true); assert.ok(cases.every((c) => c.checked));
});
console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`); process.exit(echecs ? 1 : 0);
