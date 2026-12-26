// Essais de la ligne « L'État compte … km de voirie communale chez vous » (accueil d'une commune), sans navigateur ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-voirie-comptee.mjs
//
//  1. Données : un fichier par département, communes connues du site, mètres entiers, jamais de zéro, poids.
//  2. Phrase : chiffres, deux années, grand écart, commune séparée, commune sans chiffre.
//  3. Page : cachée au départ, chargée à la demande, aucun service extérieur appelé, liens officiels.
// Le contrôle à la source (réseau) est à part : python3 outils/voirie_comptee/verifier.py
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import * as V from '../site/accueil/voirie-comptee.mjs';
import { depDe } from '../site/accueil/accueil-calcul.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), ACCUEIL = path.join(RACINE, 'site', 'accueil'), DOSSIER = path.join(ACCUEIL, 'donnees', 'voirie');
const lire = (...p) => readFileSync(path.join(...p), 'utf8');
let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
const nu = (s) => s.replace(/\u00a0/g, ' ');
const phrase = (t) => nu(`L’État compte ${t.longueur} de voirie communale chez vous${t.rappel}.`);

console.log('1. Données');
const FICHIERS = readdirSync(DOSSIER).sort(), TOUT = {}, METAS = [];
for (const f of FICHIERS) { const { _meta, ...communes } = JSON.parse(lire(DOSSIER, f)); METAS.push(_meta); for (const [i, v] of Object.entries(communes)) { assert.equal(`${depDe(i)}.json`, f, i); TOUT[i] = v; } }
const META = METAS[0], codes = Object.keys(TOUT);
essai('96 départements de métropole, 34 736 communes, toutes connues du site ; une seule paire d’années qui se suivent', () => {
  assert.equal(FICHIERS.length, 96); assert.equal(codes.length, 34736); assert.ok(!codes.some((i) => /^9[78]/.test(i)), 'outre-mer absent de la table');
  const noms = {}; for (const i of codes) { const d = depDe(i); noms[d] ??= JSON.parse(lire(ACCUEIL, 'donnees', 'territoires', `${d}.json`)).communes; assert.ok(noms[d][i], i); }
  for (const m of METAS) assert.deepEqual(m, META); assert.equal(META.annees[1], META.annees[0] + 1); assert.match(META.maj, /^\d{4}-\d{2}-\d{2}$/); assert.ok(META.source.includes('DGCL'));
});
essai('mètres entiers, jamais zéro ; centre de la commune en France', () => {
  for (const [i, [a, b, lon, lat]] of Object.entries(TOUT)) { assert.ok(Number.isInteger(b) && b > 0 && b < 5e6, i); assert.ok(a === null || (Number.isInteger(a) && a > 0), i); assert.ok(lon > -6 && lon < 10 && lat > 41 && lat < 52, i); }
});
essai('chiffres relevés à la source le 26/12/2026 : Pertuis, Paris, Lyon, Marseille, Strasbourg', () => {
  for (const [i, a, b] of [['84089', 205340, 205922], ['75056', 1774505, 1782042], ['69123', 791924, 792924], ['13055', 2315447, 2316669], ['67482', 877339, 893247]]) assert.deepEqual(TOUT[i].slice(0, 2), [a, b], i);
});
essai('communes séparées le 1er janvier 2025 : pas de chiffre d’avant ; elles seules', () => {
  assert.deepEqual(codes.filter((i) => TOUT[i][0] === null).sort(), ['15031', '15035', '15047', '15141', '15171']);
});
essai('poids : 13 Ko compressés au plus par département', () => {
  for (const f of FICHIERS) assert.ok(gzipSync(readFileSync(path.join(DOSSIER, f))).length < 13 * 1024, f);
});

console.log('2. Phrase');
essai('longueur : une décimale, espace des milliers, mètres sous un kilomètre', () => {
  for (const [m, t] of [[205922, '205,9 km'], [1782042, '1 782,0 km'], [16994, '17,0 km'], [1000, '1,0 km'], [999, '999 m'], [50, '50 m']]) assert.equal(nu(V.longueurFr(m)), t);
});
essai('Pertuis, mot pour mot', () => {
  const t = V.textes(META, TOUT['84089']);
  assert.equal(phrase(t), 'L’État compte 205,9 km de voirie communale chez vous (205,3 km en 2025).');
  assert.ok(nu(t.detail[0]).startsWith('205 922 m au 1er janvier 2026, 205 340 m un an plus tôt : ')); assert.ok(t.detail[1].includes('pas une mesure d’InfraCarto'));
});
essai('même longueur à l’arrondi : « comme en 2025 »', () => assert.equal(nu(V.textes(META, [4583, 4583, 1, 45]).rappel), ' (comme en 2025)'));
essai('écart de 10 % ou plus, en hausse ou en baisse : la phrase ne compare plus, le détail garde les deux chiffres', () => {
  for (const v of [[1000, 1100, 1, 45], [1000, 900, 1, 45], [1093, 148, 9, 42]]) { const t = V.textes(META, v); assert.equal(t.rappel, ''); assert.match(nu(t.detail[0]), /un an plus tôt/); assert.match(t.detail[0], /Un tel écart vient d’ordinaire de cette carte/); }
  const t = V.textes(META, [1000, 1099, 1, 45]); assert.notEqual(t.rappel, ''); assert.ok(!/Un tel écart/.test(t.detail[0]));
});
essai('année d’avant inconnue : ni comparaison, ni « null », ni zéro', () => {
  const t = V.textes(META, TOUT['15141']); assert.equal(phrase(t), 'L’État compte 22,3 km de voirie communale chez vous.'); assert.ok(!/null|NaN|undefined|plus tôt/.test(t.detail.join(' ')));
});
essai('commune sans chiffre : pas de ligne', () => {
  for (const i of ['97411', '09034', '26274']) assert.equal(V.textes(META, TOUT[i]), null, i);
  for (const v of [null, undefined, [], [5, 0, 1, 1], [5, null, 1, 1]]) assert.equal(V.textes(META, v), null);
});
essai('aucune commune ne lit une phrase abîmée ; jamais de gain ni de perte d’argent', () => {
  for (const i of codes) { const t = V.textes(META, TOUT[i]), s = `${phrase(t)} ${t.detail.join(' ')}`; assert.ok(!/null|NaN|undefined|\b0 m\b| 0,0/.test(nu(s)), i); assert.ok(!/perd|gagn|€|euro/i.test(s), i); }
});

console.log('3. Page');
const html = lire(RACINE, 'site', 'index.html'), mjs = lire(ACCUEIL, 'accueil.mjs'), module = lire(ACCUEIL, 'voirie-comptee.mjs');
essai('la ligne est dans le groupe « Données », cachée tant qu’elle n’a pas de chiffre', () => {
  assert.match(html, /id="acc-l-donnees"><\/ul>[\s\S]{0,250}<details class="acc-voirie" id="acc-voirie" hidden><summary><span id="acc-voirie-phrase"><\/span><\/summary><div id="acc-voirie-detail"><\/div><\/details>/);
});
essai('chargée à la demande, à l’ouverture d’une collectivité ; rien ne l’attend', () => {
  assert.match(mjs, /import\('\.\/voirie-comptee\.mjs'\)\.then\([^\n]*\.catch\(\(\) => \{\}\)/); assert.ok(!/^import .*voirie-comptee/m.test(mjs)); assert.ok(!html.includes('voirie-comptee.mjs"'));
});
essai('outre-mer : aucun fichier demandé pour rien', () => { assert.match(module, /HORS_TABLE = \/\^9\[78\]\//); assert.match(module, /if \(!code \|\| HORS_TABLE\.test\(code\)\) return;/); });
essai('aucun appel à un service extérieur ; aucun HTML fabriqué', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|innerHTML|insertAdjacentHTML|localStorage|cookie/.test(module)); assert.deepEqual([...module.matchAll(/lire\(`([^`]+)`\)/g)].map((m) => m[1]), ['accueil/donnees/voirie/${depDe(code)}.json']);
});
essai('liens officiels : carte de l’année, centrée sur la commune ; mode d’emploi ; source', () => {
  const u = new URL(V.textes(META, TOUT['84089']).carte); assert.equal(u.host, 'cartes.gouv.fr'); assert.equal(u.searchParams.get('c'), `${TOUT['84089'][2]},${TOUT['84089'][3]}`);
  assert.ok(u.searchParams.get('l').includes(`DGF_${META.annees[1]}-voirie-retenue-communes$`)); assert.deepEqual([...new Set(module.match(/https?:\/\/[\w.-]+/g))].sort(), ['https://cartes.gouv.fr', 'https://data.geopf.fr', 'https://data.ofgl.fr']);
  assert.match(module, /target: '_blank', rel: 'noopener'/);
});
essai('rien d’interne, aucune adresse électronique', () => {
  const t = module + ['preparer.py', 'verifier.py', 'LISEZ-MOI.md'].map((f) => lire(RACINE, 'outils', 'voirie_comptee', f)).join('');
  assert.ok(!/fondateur|directeur|ergonome|[\w.]+@[\w-]+\.\w/i.test(t));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
