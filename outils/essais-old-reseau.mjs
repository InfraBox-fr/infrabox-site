// Essais de l'écran « débroussaillement de tout un réseau » (site/modules/debroussaillement/reseau/), sans réseau, sans navigateur, sans dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-old-reseau.mjs
//
//  1. Les données : format, poids, totaux de l'étude, communes, contours.
//  2. Les PR : lecture, écriture, erreurs, départements où la numérotation recommence.
//  3. La sélection : toute la route, morceaux, coupe en deux, recouvrement, bretelles, surfaces sans PR.
//  4. La végétation : absente, partielle, complète (un petit réseau écrit ici, comptes faits à la main).
//  5. L'adresse de la page.
//  6. Les sorties rouvertes : tableur, Google Earth, impression.
//  7. La page, le lien de l'accueil ; rien d'extérieur, rien d'interne.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync, inflateRawSync } from 'node:zlib';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), SITE = path.join(RACINE, 'site'), M = path.join(SITE, 'modules', 'debroussaillement', 'reseau');
const imp = (...f) => import(pathToFileURL(path.join(...f)).href), lire = (...f) => readFileSync(path.join(...f), 'utf8');
const C = await imp(M, 'js', 'calcul.mjs'), A = await imp(M, 'js', 'adresse.mjs'), X = await imp(M, 'js', 'sorties.mjs'), H = await imp(SITE, 'accueil', 'accueil-calcul.mjs');
let reussis = 0, echecs = 0;
async function essai(nom, f) { try { await f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); } }
const titre = (t) => console.log('\n' + t);
const pres = (a, b, ecart, quoi = '') => assert.ok(Math.abs(a - b) <= ecart, `${quoi} ${a} au lieu de ${b} (à ${ecart} près)`);
const L = C.nouvelleLigne, clair = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

const BRUT = JSON.parse(lire(M, 'donnees', 'dir-mediterranee.json'));
/** Les mêmes données, avant tout calcul de végétation : la surface soumise à la largeur de l'arrêté, bâti compris. */
const nu = (json) => ({ ...json, photos: [], routes: json.routes.map((r) => ({ ...r, t: r.t.map((g) => [...g.slice(0, 4), -1, g[5]]) })) });
const R = C.lire(BRUT), N = C.lire(nu(BRUT));
const calculer = (reseau, lignes = []) => { const s = C.selectionner(reseau, lignes), retenues = C.retenir(reseau, s); return { s, retenues, total: C.total(retenues), ha: C.total(retenues).soumis / 1e4 }; };
const contoursDe = (r) => C.lireContours(JSON.parse(lire(M, 'donnees', R.id, `${r}.json`)));

// Un petit réseau : A1 (13), 1 km tout droit vers l'est, PR 0 à 1 ; à droite dix tranches de 1 000 m², à gauche deux ; une bretelle ; 300 m² sans PR.
// N2 : 200 m dans le 05 puis 200 m dans le 04, la numérotation recommence.
const D5 = (m, lat) => Math.round(m / (111320 * Math.cos(lat * Math.PI / 180)) * 1e5);
const ESSAI = {
  format: C.FORMAT, id: 'essai', nom: 'Essai', nomLong: 'Réseau d’essai', calcul: '2026-12-24', sources: 'Source d’essai.', villes: [['Ville', 5.004, 43.001]],
  departements: { 13: { nom: 'Bouches-du-Rhône', largeur: 20 }, '05': { nom: 'Hautes-Alpes', largeur: 5 }, '04': { nom: 'Alpes-de-Haute-Provence', largeur: 5 } }, communes: { 13001: 'Aix', 13002: 'Bouc' },
  photos: ['2025-06-01', '2026-04-16', '2026-04-17'], contours: ['A1'],
  routes: [
    { nom: 'A1', pr: [['13', 0, 0, 1, 950]], etendue: [[0, 1000]], axes: [['I', [500000, 4300000, 0, D5(1000, 43), 0, 1000]]],
      t: [[0, '13', 'D', '13001', 1, [0, 1000, 100, 1, 1000, 0, 1, 1000, 0, 1, 1000, 0, 1, 1000, 0], [100, 50, 0, 400, 100, 50, ...Array(4).fill([0, 0, 0, 1000, 0, 0]).flat()]],
        [0, '13', 'D', '13002', -1, [5, 1000, 0, 1, 1000, 0, 1, 1000, 0, 1, 1000, 0, 1, 1000, 0]],
        [0, '13', 'G', '13001', 2, [2, 500, 0, 1, 500, 0], [0, 0, 500, 0, 0, 0, 0, 500, 0, 0, 0, 0]], [0, '13', '?', '13001', 1, [-1, 300, 0], [0, 0, 0, 0, 0, 0]], [1, '13', 'D', '13001', 0, [4, 800, 800], [800, 0, 0, 0, 0, 0]]] },
    { nom: 'N2', pr: [['05', 0, 0, 1, 100], ['04', 0, 200, 1, 300]], etendue: [[0, 400]], axes: [['I', [510000, 4300000, 0, D5(400, 43), 0, 400]]], t: [[0, '05', 'D', '13001', -1, [0, 100, 0, 1, 100, 0]], [0, '04', 'D', '13001', -1, [2, 100, 0, 1, 100, 0]]] },
    { nom: 'N3', pr: [], etendue: [], axes: [['?', [520000, 4300000, 100, 0]]], t: [[0, '13', '?', '13002', -1, [-1, 700, 0]]] },
  ],
};
const E = C.lire(ESSAI);

// ─── 1 ───
titre('1. Les données');
await essai('format, poids du premier affichage : 0,3 Mo au plus', () => {
  assert.equal(BRUT.format, 'infracarto-old-reseau/1'); assert.throws(() => C.lire({ format: 'autre' }));
  const premier = [['index.html'], ['css', 'reseau.css'], ['donnees', 'dir-mediterranee.json'], ['js', 'app.mjs'], ['js', 'calcul.mjs'], ['js', 'adresse.mjs'], ['js', 'carte.mjs'], ['..', 'lib', 'leaflet-1.9.4', 'leaflet.js'], ['..', 'lib', 'leaflet-1.9.4', 'leaflet.css'], ['..', '..', '..', 'commun', 'mobile.js'], ['..', '..', '..', 'commun', 'mobile.css'], ['..', '..', '..', 'commun', 'charte.js'], ['..', '..', '..', 'commun', 'charte.css']];
  const donnees = statSync(path.join(M, 'donnees', 'dir-mediterranee.json')).size, envoye = premier.reduce((s, f) => s + gzipSync(readFileSync(path.join(M, ...f))).length, 0);
  assert.ok(donnees <= 300 * 1024, `données : ${donnees}`); assert.ok(envoye <= 300 * 1024, `envoyé, compressé : ${envoye}`);
});
await essai('un fichier de données par réseau annoncé, et l’accueil annonce les mêmes', () => {
  const la = readdirSync(path.join(M, 'donnees')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual([...A.RESEAUX].sort(), la); assert.deepEqual([...H.OLD_RESEAUX].sort(), la);
  for (const id of la) { const x = JSON.parse(lire(M, 'donnees', `${id}.json`)); assert.equal(x.id, id); assert.deepEqual(readdirSync(path.join(M, 'donnees', id)).map((f) => f.slice(0, -5)).sort(), [...x.contours].sort()); }
});
await essai('totaux de l’étude au bord de l’enrobé, avant retrait du bâti : réseau 494,8 ha, A51 24,2 et N296 7,1', () => {
  pres(calculer(N).ha, 494.82, 0.05, 'réseau'); pres(calculer(N, [L('A51')]).ha, 18.00 + 6.24, 0.02, 'A51'); pres(calculer(N, [L('N296')]).ha, 3.64 + 3.43, 0.02, 'N296'); pres(calculer(N, [L('A51'), L('N296')]).ha, 24.24 + 7.07, 0.03, 'A51 et N296');
  pres(calculer(N, [L('A51', { bretelles: false }), L('N296', { bretelles: false })]).ha, 18.00 + 3.64, 0.02, 'sans bretelles');
});
await essai('le bâti et le revêtu ne font que baisser la surface soumise ; à traiter ≤ soumise, tranche par tranche', () => {
  for (const [nom, r] of R.routes) { const n = N.routes.get(nom); assert.ok(r.m2 <= n.m2, nom); for (const t of r.tranches) { assert.ok(t.soumis >= 0 && t.traiter >= 0 && t.arbres >= 0 && t.traiter <= t.soumis && t.riverains <= Math.max(t.soumis, t.riverains * !t.mesure), `${nom} ${t.hm}`); assert.equal(t.mesure ? t.traiter + t.rien + t.agricole : t.soumis, t.soumis); } }
});
await essai('chaque surface a son département, chaque commune son nom ; toutes les routes sont dans une liste', () => {
  for (const r of R.routes.values()) for (const t of r.tranches) { assert.ok(R.departements[t.dep]?.largeur, `${r.nom} ${t.dep}`); assert.ok(!t.com || R.communes[t.com], t.com); }
  assert.equal(R.soumises.length + R.sans.length, R.routes.size); assert.deepEqual(R.contours.filter((r) => !R.soumises.includes(r)), []);
});
await essai('contours dessinés : proches des surfaces comptées, au total (5 %) et route par route au-dessus de 2 ha (15 %)', () => {
  let dessine = 0, compte = 0; for (const r of R.contours) { const n = R.routes.get(r).tranches.filter((t) => t.hm >= 0).reduce((s, t) => s + t.soumis, 0), a = contoursDe(r).reduce((s, c) => s + C.aire(c), 0); dessine += a; compte += n; if (n > 2e4) pres(a / n, 1, 0.15, r); } pres(dessine / compte, 1, 0.05, 'total');
});

// ─── 2 ───
titre('2. Les PR');
await essai('« 5+300 », « 5 », « PR 5 + 300 » se lisent ; le reste, non', () => {
  assert.deepEqual(['5+300', '5', ' PR 5 + 300 ', 'pr12', '5+3'].map(C.lirePR), [{ n: 5, d: 300 }, { n: 5, d: 0 }, { n: 5, d: 300 }, { n: 12, d: 0 }, { n: 5, d: 3 }]);
  for (const t of ['', 'abc', '5,3', '5-300', '+300', '5+', '5+12345', null]) assert.equal(C.lirePR(t), null, String(t)); assert.equal(C.ecrirePR(5, 30), '5+030');
});
await essai('un PR écrit par la page se relit au même endroit, sur toutes les routes', () => {
  for (const r of R.routes.values()) for (const [a, b] of r.etendue) for (let x = Math.max(a, r.pr[0]?.a ?? 0); r.pr.length && x < b; x += 137) { const p = C.nomPR(r, x), q = C.abscisse(r, p.texte, r.deps.length > 1 ? p.dep : ''); assert.ok(!q.erreur, `${r.nom} ${p.texte} ${q.erreur}`); pres(q.a, x, 1, `${r.nom} ${p.texte}`); }
});
await essai('erreurs simples : route inconnue, PR absent, illisible, trop loin, inversés, au même endroit', () => {
  const e = (l) => C.verifier(R, l), t = (l) => clair(e(l).erreur || '');
  assert.equal(t(L('A99')), 'La route A99 n’est pas dans ce réseau.'); assert.match(t(L('A51', { debut: '40', fin: '41' })), /^Le PR 40 n’est pas sur votre partie de l’A51\. L’A51 va du PR 0 au PR \d+/);
  assert.match(t(L('A51', { debut: 'abc' })), /^« abc » n’est pas un PR\. Écrivez 5\+300, ou 5\.$/); assert.match(t(L('A51', { debut: '5+1500', fin: '9' })), /^5\+1500 dépasse le PR 6, qui est [\d ]+ m après le PR 5\.$/);
  assert.deepEqual([e(L('A51', { debut: '9', fin: '5' })).inverses, e(L('A51', { debut: '9', fin: '5' })).champ], [true, 'debut']); assert.match(t(L('A51', { debut: '5', fin: '5' })), /même endroit/); assert.equal(e(L('A51', { debut: '5', fin: '40' })).champ, 'fin');
  assert.match(t(L('N3', { debut: '1' })) || C.verifier(E, L('N3', { debut: '1' })).erreur, /pas (connus|dans ce réseau)/);
});
await essai('numérotation qui recommence : le département est demandé, puis suivi', () => {
  const v = (a, da, b, db) => C.verifier(E, L('N2', { debut: a, fin: b, depDebut: da, depFin: db }));
  assert.match(v('1', '', '1', '04').erreur, /plusieurs départements/); assert.deepEqual(v('1', '05', '1', '04'), { a: 100, b: 300 }); assert.equal(calculer(E, [L('N2', { debut: '1', fin: '1', depDebut: '05', depFin: '04' })]).total.soumis, 200);
  assert.equal(clair(C.etendueFr(E.routes.get('N2'), E.departements)), 'du PR 0 au PR 1+100 dans les Hautes-Alpes, du PR 0 au PR 1+100 dans les Alpes-de-Haute-Provence');
});

// ─── 3 ───
titre('3. La sélection');
await essai('sans choix : tout le réseau ; chaque route une à une redonne le total ; par route et par commune aussi', () => {
  const t = calculer(R), s = [...R.routes.keys()].reduce((x, r) => x + calculer(R, [L(r)]).total.soumis, 0); pres(s, t.total.soumis, 1, 'routes');
  for (const m of ['soumis', 'traiter', 'riverains']) { pres(C.parRoutes(R, t.s, t.retenues).reduce((x, r) => x + r.total[m], 0), t.total[m], 1, m); pres(C.parCommunes(R, t.retenues).reduce((x, r) => x + r.total[m], 0), t.total[m], 1, m); pres(C.morceaux(R, t.s, t.retenues).reduce((x, r) => x + r.total[m], 0), t.total[m], 1, m); }
});
await essai('une route coupée en deux morceaux redonne la route, où que l’on coupe', () => {
  for (const r of R.routes.values()) if (r.pr.length && r.tranches.length) for (const part of [0.13, 0.5, 0.777]) {
    const p = C.nomPR(r, r.min + part * (r.max - r.min)), dep = r.deps.length > 1 ? p.dep : ''; if (C.abscisse(r, p.texte, dep).erreur) continue;
    const deux = calculer(R, [L(r.nom, { fin: p.texte, depFin: dep }), L(r.nom, { debut: p.texte, depDebut: dep })]), une = calculer(R, [L(r.nom)]);
    for (const m of ['soumis', 'traiter', 'riverains', 'herbe']) pres(deux.total[m], une.total[m], 1, `${r.nom} ${p.texte} ${m}`); assert.deepEqual(deux.s.doubles, []);
  }
});
await essai('deux morceaux qui se recouvrent : la partie commune comptée une fois, et c’est dit', () => {
  const x = calculer(R, [L('A51', { debut: '2', fin: '8' }), L('A51', { debut: '5', fin: '12' })]); pres(x.total.soumis, calculer(R, [L('A51', { debut: '2', fin: '12' })]).total.soumis, 1); assert.deepEqual(x.s.doubles, ['A51']);
});
await essai('comptes à la main : prorata d’une tranche coupée, bretelles, surfaces sans PR', () => {
  const brut = C.lire(nu(ESSAI)), n = (...l) => calculer(brut, l).total.soumis;
  assert.equal(n(L('A1')), 10000 + 1000 + 300 + 800); assert.equal(n(L('A1', { bretelles: false })), 11300); assert.equal(n(L('A1', { debut: '0+150', fin: '0+300' })), 500 + 1000 + 500, 'une demi-tranche, une entière, une à gauche'); assert.equal(n(L('A1', { debut: '0+400', fin: '0+500' })), 1000 + 800);
  assert.equal(n(L('A1', { debut: '0+400', fin: '0+500', bretelles: false })), 1000); assert.equal(n(L('N3')), 700, 'route sans PR : entière'); assert.equal(n(), 12100 + 400 + 700);
  assert.equal(n(L('A1', { debut: '0', fin: '1+050' })), n(L('A1')), 'du premier au dernier PR : c’est toute la route, surfaces sans PR comprises');
});
await essai('une ligne en erreur n’est pas comptée et n’arrête pas les autres', () => { const x = calculer(R, [L('A51'), L('A55', { debut: '12', fin: '5' }), L('A99')]); pres(x.total.soumis, calculer(R, [L('A51')]).total.soumis, 0.5); assert.deepEqual([...x.s.routes.keys()], ['A51']); assert.equal(calculer(R, [L('A99')]).total.soumis, 0); });
await essai('morceaux : coupés aux PR choisis, écrits au mètre ; la carte a leur tracé', () => {
  const x = calculer(E, [L('A1', { debut: '0+150', fin: '0+350' })]), ms = C.morceaux(E, x.s, x.retenues); assert.deepEqual(ms.map((m) => [m.cote, m.debut, m.fin, m.longueur]), [['D', '0+150', '0+350', 200], ['G', '0+200', '0+350', 150]]);
  const t = C.trace(E.routes.get('A1'), ms[0])[0]; pres((t.at(-1)[1] - t[0][1]) * 111320 * Math.cos(43 * Math.PI / 180), 200, 2, 'longueur tracée');
  const deux = calculer(E, [L('A1', { fin: '0+300' }), L('A1', { debut: '0+500' })]); assert.deepEqual(C.morceaux(E, deux.s, deux.retenues).filter((m) => m.cote === 'D' && !m.br).map((m) => [m.debut, m.fin]), [['0', '0+300'], ['0+500', '1+050']]);
});
await essai('contours coupés aux PR : les deux moitiés redonnent l’ensemble', () => {
  for (const nom of ['A51', 'N85', 'A55'].filter((r) => R.contours.includes(r))) {
    const r = R.routes.get(nom), l = contoursDe(nom), p = C.nomPR(r, (r.min + r.max) / 2 + 37), dep = r.deps.length > 1 ? p.dep : '', a = (lignes) => C.contoursRetenus(R, C.selectionner(R, lignes), nom, l).reduce((s, c) => s + C.aire(c), 0);
    const un = a([L(nom)]), deux = a([L(nom, { fin: p.texte, depFin: dep })]) + a([L(nom, { debut: p.texte, depDebut: dep })]); pres(deux, un, 0.002 * un, nom);
  }
});

// ─── 4 ───
titre('4. La végétation');
await essai('absente : rien n’est écrit à la place de « à traiter »', () => {
  const x = calculer(C.lire(nu(BRUT))); assert.equal(C.etatVegetation(x.total), 'absent'); assert.equal(C.traiterFr(x.total), null); assert.equal(x.total.traiter, 0);
  const f = X.feuilles(N, x.s, [], ''); assert.ok(!f.some((q) => (q.tete || []).some((t) => /À traiter|Herbe/.test(t)))); assert.match(X.impression(N, x.s, [], ''), /en préparation/); assert.ok(!/<th class="n">À traiter/.test(X.impression(N, x.s, [], '')));
});
await essai('partielle : la surface regardée est dite à côté de « à traiter », partout', () => {
  const x = calculer(E, [L('A1')]); assert.equal(C.etatVegetation(x.total), 'partiel'); assert.equal(x.total.mesure, 900 + 4000 + 1000 + 300); assert.equal(C.traiterFr(x.total, 2).sur, 'sur 0,62 regardés');
  const f = X.feuilles(E, x.s, [L('A1')], ''); assert.ok(f[1].tete.includes('Regardée sur photo (ha)')); assert.match(X.impression(E, x.s, [L('A1')], ''), /sur 0,62 regardés/);
  assert.ok(calculer(E, [L('N2')]).total.mesure === 0 && C.traiterFr(calculer(E, [L('N2')]).total) === null, 'une route pas encore regardée : rien, pas zéro');
});
await essai('complète, comptes à la main : le bâti sort de la surface soumise ; herbe, broussaille, arbres et sol nu gardé font « à traiter »', () => {
  const x = calculer(E, [L('A1', { fin: '0+100', bretelles: false })]).total; assert.equal(C.etatVegetation(x), 'complet');
  assert.deepEqual([x.soumis, x.traiter, x.herbe, x.broussaille, x.nu, x.arbres, x.rien, x.agricole, x.riverains], [900, 850, 400, 100, 50, 300, 50, 0, 100]); assert.deepEqual([...x.photos], ['2026-04-16']);
  const g = calculer(E, [L('A1', { debut: '0+400', fin: '0+500' })]).total; assert.deepEqual([g.soumis, g.traiter], [1000, 1000], 'une bretelle toute en enrobé disparaît');
  assert.ok(C.NATURES.filter((n) => n.traiter).map((n) => n.id).join() === 'herbe,broussaille,arbres,nu');
});
await essai('l’herbe reste dans « à traiter » ; dessous, la part de broussaille et d’arbres ; « rien de visible » est à confirmer sur place', () => {
  const l = [L('A1', { fin: '0+100', bretelles: false })], x = calculer(E, l); assert.equal(C.ligneux(x.total), 400); assert.equal(clair(C.dontFr(x.total)), 'dont 0,04 ha de broussaille et d’arbres');
  const f = X.feuilles(E, x.s, l, '')[0].lignes; assert.deepEqual(f.find((r) => /broussaille et arbres ensemble/.test(r[0]))[1], 0.04); assert.ok(f.some((r) => r[0] === 'Rien de visible, à confirmer sur place (ha)'));
  assert.match(clair(X.impression(E, x.s, l, '')), /à traiter, dont 0,04 ha de broussaille et d’arbres, sur/); assert.match(clair(X.kml(E, x.s, l, '', new Map())), /dont 0,04 ha de broussaille et d’arbres/);
  const page = lire(M, 'js', 'app.mjs'); assert.match(page, /dire\('dont', `\$\{C\.dontFr\(TOTAL\)\}\.`\)/); assert.match(page, /La bande part du bord de l’enrobé/); assert.ok(!/Rien de visible(?!, à confirmer sur place| »)/.test(lire(M, 'js', 'calcul.mjs') + lire(M, 'js', 'sorties.mjs') + page)); assert.ok(!page.includes('@@'));
});
await essai('dates des photos, nombres et mots', () => {
  assert.equal(C.photosFr(['2026-04-17', '2026-04-16']), 'photos des 16 et 17 avril 2026'); assert.equal(C.photosFr(['2025-06-01']), 'photo du 1er juin 2025'); assert.equal(C.photosFr(['2025-06-01', '2026-04-16']), 'photos du 1er juin 2025 et du 16 avril 2026'); assert.match(C.photosFr(['2024-07-04', '2024-07-09', '2025-06-11', '2026-04-16']), /^photos prises du 4 juillet 2024 au 16 avril 2026$/); assert.equal(C.photosFr([]), '');
  assert.deepEqual([4776700, 321000, 400, 30, 0].map((v) => clair(C.ha(v))), ['478', '32,1', '0,04', '< 0,01', '0,0']);
});

// ─── 5 ───
titre('5. L’adresse');
await essai('aller et retour ; caractères sûrs ; un PR mal écrit garde son erreur', () => {
  const l = [L('A51'), L('A55', { debut: '5+300', fin: '12', bretelles: false }), L('N85', { debut: '35', fin: '20', depDebut: '05', depFin: '04' }), L('A7', { fin: '9' })], a = A.ecrireAdresse({ reseau: 'dir-mediterranee', lignes: l, nom: 'Secteur nord & été' });
  assert.match(a, /^#[\w\-=&,~.%]+$/); assert.deepEqual(A.lireAdresse(a), { reseau: 'dir-mediterranee', lignes: l, nom: 'Secteur nord & été' });
  for (const faux of ['abc', '5,3', '!!', '1234']) { const r = A.lireAdresse(A.ecrireAdresse({ reseau: 'x', lignes: [L('A51', { debut: faux, fin: '12' })] })).lignes[0]; assert.ok(C.verifier(R, r).erreur, `« ${faux} » ne doit pas devenir « depuis le début »`); }
});
await essai('adresse abîmée ou étrangère : rien de cassé', () => { assert.deepEqual(A.lireAdresse(''), { reseau: null, lignes: [], nom: '' }); assert.deepEqual(A.lireAdresse('#reseau=../../x&routes=<b>,%E0%A4%A&nom=%').lignes, []); assert.equal(A.lireAdresse('#reseau=../x').reseau, null); });

// ─── 6 ───
titre('6. Les sorties rouvertes');
function ouvrir(o) {                                      // une archive zip relue par son répertoire central
  const v = new DataView(o.buffer, o.byteOffset, o.length), fin = o.length - 22, r = {}; assert.equal(v.getUint32(fin, true), 0x06054b50); let p = v.getUint32(fin + 16, true);
  for (let i = 0; i < v.getUint16(fin + 10, true); i++) { const n = v.getUint16(p + 28, true), nom = new TextDecoder().decode(o.subarray(p + 46, p + 46 + n)), debut = v.getUint32(p + 42, true), d = debut + 30 + v.getUint16(debut + 26, true) + v.getUint16(debut + 28, true), t = o.subarray(d, d + v.getUint32(p + 20, true)); r[nom] = (v.getUint16(p + 10, true) ? inflateRawSync(t) : Buffer.from(t)).toString('utf8'); assert.equal(Buffer.byteLength(r[nom]), v.getUint32(p + 24, true)); p += 46 + n; }
  return r;
}
const bienFerme = (xml) => { const pile = []; for (const [, f, n, auto] of xml.replace(/<\?.*?\?>/g, '').matchAll(/<(\/?)([\w:]+)(?:\s[^<>]*?)?(\/?)>/g)) { if (f) assert.equal(pile.pop(), n); else if (!auto) pile.push(n); } assert.equal(pile.length, 0); };
const CHOIX = [L('A51'), L('N296')], choisi = calculer(R, CHOIX), veg = C.etatVegetation(choisi.total);
await essai('tableur : quatre feuilles, totaux justes, sélection, dates, source et phrase', async () => {
  const f = ouvrir(await X.tableur(X.feuilles(R, choisi.s, CHOIX, 'Secteur <Aix> & co'))); Object.values(f).forEach(bienFerme); assert.deepEqual([...f['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['Résumé', 'Par route', 'Par morceau', 'Par commune']);
  const resume = f['xl/worksheets/sheet1.xml']; for (const t of ['Secteur &lt;Aix&gt; &amp; co', 'A51, toute la route, avec les bretelles', C.PHRASE, 'Calcul du 24 décembre 2026', 'Licence Ouverte 2.0', ...(veg === 'absent' ? [] : [C.photosFr(choisi.total.photos)])]) assert.ok(resume.includes(t), t);
  for (const [n, col] of [[2, 'C'], [3, 'H'], [4, 'D']]) {
    const x = f[`xl/worksheets/sheet${n}.xml`], v = [...x.matchAll(new RegExp(`<c r="${col}(\\d+)"[^>]*>(<f>[^<]*</f>)?<v>([\\d.]+)</v>`, 'g'))], somme = v.filter((m) => !m[2]).reduce((s, m) => s + +m[3], 0), tot = v.find((m) => m[2]); assert.ok(x.includes('Surface soumise (ha)')); pres(+tot[3], somme, 0.006, `feuille ${n}`); pres(+tot[3], choisi.ha, 0.02 * v.length ** 0.5, `feuille ${n}`);
  }
});
await essai('Google Earth : une fiche par morceau, contours fermés, phrase, dates et source ; une route limitée est coupée', async () => {
  const lignes = [L('A51', { debut: '5', fin: '7+500' })], s = C.selectionner(R, lignes), k = ouvrir(await X.kmz(X.kml(R, s, lignes, 'Essai & co', new Map([['A51', contoursDe('A51')]]))))['doc.kml']; bienFerme(k);
  for (const t of ['Débroussaillement · Essai &amp; co', 'A51, du PR 5 au PR 7+500, avec les bretelles', C.PHRASE, 'Calcul du 24 décembre 2026', 'Licence Ouverte 2.0']) assert.ok(k.includes(t), t);
  const r = R.routes.get('A51'), [a, b] = s.routes.get('A51').voie[0]; let n = 0;
  for (const [, c] of k.matchAll(/<coordinates>([^<]+)/g)) { const p = c.split(' ').map((x) => x.split(',').map(Number)); assert.deepEqual(p[0], p.at(-1)); assert.ok(p.length >= 4); for (const [x, y] of p) { const q = C.abscisseDe(r, x, y); assert.ok(q > a - 3 && q < b + 3, `${q} hors de ${a} à ${b}`); n++; } } assert.ok(n > 50);
  assert.equal((k.match(/<Placemark>/g) || []).length, X.rangerContours(R, s, new Map([['A51', contoursDe('A51')]])).objets.length); for (const p of k.split('<Placemark>').slice(1)) assert.ok(p.includes('même là où rien n’est visible'));
});
await essai('impression : titre, sélection, phrase, dates, source, carte, tableaux ; une saisie ne passe pas en balise', () => {
  const h = X.impression(R, choisi.s, CHOIX, '<img src=x onerror=1>'); for (const t of ['&lt;img', C.PHRASE, 'A51, toute la route, avec les bretelles', 'Calcul du 24 décembre 2026', 'Licence Ouverte 2.0', '<svg', 'Par route', 'Par morceau', 'Par commune', 'Aix-en-Provence']) assert.ok(h.includes(t), t); assert.ok(!h.includes('<img')); assert.ok(!/NaN|undefined|null/.test(h));
  assert.ok(!X.impression(R, calculer(R).s, [], '').includes('Par morceau'), 'tout le réseau : le détail reste dans le tableur'); assert.equal(X.nomFichier('Secteur d’Aix / été'), 'debroussaillement-secteur-d-aix-ete');
});

await essai('une réserve écrite pour un département suit ce département, à l’écran et dans les fichiers ; aucune aujourd’hui : la bande part partout du bord de l’enrobé', () => {
  const avis = (E, l) => X.entete(E, l, '', C.total(C.retenir(E, C.selectionner(E, l)))).avis;
  assert.ok(!Object.values(R.departements).some((d) => d.reserve)); assert.match(avis(R, []), /^Aide à préparer/); assert.match(lire(M, 'js', 'app.mjs'), /La bande part du bord de l’enrobé/);
  const douteux = { ...R, departements: { ...R.departements, '05': { ...R.departements['05'], reserve: 'Réserve d’essai.' } } };
  assert.match(avis(douteux, []), /^Réserve d’essai\. Aide à préparer/); assert.match(avis(douteux, [C.nouvelleLigne('N94')]), /Réserve/); assert.ok(!avis(douteux, [C.nouvelleLigne('A55')]).includes('Réserve'));
  assert.match(lire(M, 'js', 'app.mjs'), /C\.reserves\(R, TOTAL\)/); assert.match(lire(M, 'index.html'), /id="reserve"/);
});

// ─── 7 ───
titre('7. La page et l’accueil');
const html = lire(M, 'index.html'), app = lire(M, 'js', 'app.mjs'), css = lire(M, 'css', 'reseau.css'), tout = [html, css, ...['app', 'calcul', 'adresse', 'carte', 'sorties'].map((f) => lire(M, 'js', `${f}.mjs`))].join('\n');
await essai('accueil : la DIR calculée ouvre cet écran ; les autres réseaux gardent le choix de la commune', () => {
  const ligne = (ici, reseau) => H.entrees({ ici, reseau, traversees: { 13001: 'Aix-en-Provence', 69266: 'Villeurbanne' } }).applications.find((x) => x.id === 'debroussaillement');
  const m = ligne({ type: 'dir', code: 'dir-mediterranee', nom: 'DIR Méditerranée' }, { id: 'dir-mediterranee', departements: ['13'], routes: [] }); assert.equal(m.href, 'modules/debroussaillement/reseau/#reseau=dir-mediterranee'); assert.ok(!m.choix); assert.ok(existsSync(path.join(SITE, m.href.split('#')[0], 'index.html')));
  const c = ligne({ type: 'dir', code: 'dir-centre-est', nom: 'DIR Centre-Est' }, { id: 'dir-centre-est', departements: ['26'], routes: [] }); assert.ok(c.choix); assert.ok(!/reseau/.test(c.href)); const p = ligne({ type: 'commune', code: '13001', nom: 'Aix-en-Provence' }, null); assert.equal(p.href, 'modules/debroussaillement/#insee=13001');
});
await essai('chaque élément cherché par le programme est dans la page ; chaque champ a son nom', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])); for (const [, id] of app.matchAll(/(?:\$|dire)\('([a-z-]+)'[),]/g)) assert.ok(ids.has(id) || new RegExp(`id: '${id}'`).test(app), id);
  assert.match(html, /<label for="nom">/); assert.match(app, /el\('label', \{ for: `\$\{id\}-\$\{champ\}`/); assert.match(app, /'aria-label': `Département du/); assert.match(app, /role: 'alert'/); assert.match(app, /'aria-invalid', 'true'/); for (const [, r] of html.matchAll(/aria-(?:labelledby|controls)="([^"]+)"/g)) assert.ok(ids.has(r), r);
});
await essai('icônes de l’onglet, socle du téléphone, menu, calcul par commune à un geste', () => { for (const t of ['favicon.svg', 'apple-touch-icon.png', 'commun/mobile.css', 'commun/mobile.js', 'data-item="debroussaillement"', '<a class="lien-commune" href="../">']) assert.ok(html.includes(t), t); for (const [, f] of html.matchAll(/(?:href|src)="([^"#]+)"/g)) if (!f.endsWith('/')) assert.ok(existsSync(path.join(M, f)), f); });
await essai('mots décidés : « surface soumise », « à traiter » ; jamais « non faite » ni « dispensé »', () => { assert.ok(tout.includes('surface soumise') && tout.includes('À traiter')); assert.ok(!/non[ -]faite?s?\b|dispensé|centres? d[’']entretien/i.test(tout)); assert.equal(C.PHRASE, 'L’obligation porte sur toute la bande, même là où rien n’est visible.'); });
await essai('rien d’extérieur, sauf le fond de carte de l’IGN ; rien d’interne', () => {
  const hotes = [...tout.matchAll(/https?:\/\/([\w.-]+)/g)].map((m) => m[1]).filter((h) => !['www.w3.org', 'schemas.openxmlformats.org', 'www.opengis.net'].includes(h)); assert.deepEqual([...new Set(hotes)], ['data.geopf.fr']);
  const outils = ['reperage.py', 'preparer.py', 'retraits.py', 'dir-mediterranee.json'].map((f) => lire(RACINE, 'outils', 'reseau_old', f)).join('\n'); assert.ok(!/fondateur|directeur|collègue|ergonome|[\w.]+@[\w-]+\.\w|\/Users\/|\/private\//i.test(tout + outils + lire(M, 'LISEZ-MOI.md') + lire(RACINE, 'outils', 'essais-old-reseau.mjs').replace(/assert\.ok\(!\/fondateur.*$/m, '')));
});
await essai('aucun texte sous 12 px à l’écran, champs à 16 px', () => { for (const [, n] of css.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g)) assert.ok(+n >= 12, `${n}px`); assert.match(css, /\.prs input[^}]*font-size: 16px/); });

await essai('charte : en-tête commun, aucune couleur hors de la charte sauf celles de la carte ; en jaune, le nombre et le bouton principal', () => {
  assert.match(html, /<header class="ch-page">[\s\S]*?data-ch-menu="applications"[\s\S]*?data-ch-tuile="debroussaillement"[\s\S]*?<\/header>\s*<script src="\.\.\/\.\.\/\.\.\/commun\/charte\.js"><\/script>/); assert.match(html, /name="theme-color" content="#0f172a"/);
  const jetons = new Set([...readFileSync(path.join(SITE, 'commun', 'charte.css'), 'utf8').matchAll(/--ch-[a-z0-9-]+: *(#[0-9a-f]{3,6})\b/g)].map((m) => m[1])), carte = [...css.matchAll(/--(?:bande|n-[a-z]+): *(#[0-9a-f]{6})/g)].map((m) => m[1]); assert.equal(carte.length, 7);
  const ecran = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/:root \{[^}]*\}/, '').split('@media print')[0]; for (const [c] of ecran.matchAll(/#[0-9a-f]{3,8}\b/gi)) assert.ok(jetons.has(c) || c === '#fff', c);
  for (const [, sel, r] of ecran.matchAll(/([^{}]+)\{([^{}]*var\(--ch-jaune\)[^{}]*)\}/g)) assert.match(sel, /\.grand b|\.actions \.principal|\.nuit :focus-visible|\.sur-photo \.trait\.bande/, sel + r);
  for (const [, c] of (html + app).matchAll(/class(?:="|: ')([^"']+)/g)) for (const x of c.split(' ')) assert.ok(!['b1', 'b2', 'onglets', 'cadre', 'logo'].includes(x), `ancienne classe : ${x}`);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
