// Essais de l'outil « Matériel de balisage » (site/modules/materiel/), sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-materiel.mjs
//
//  1. Les dessins : SVG inchangés à l'octet près depuis que chaque panneau dessiné se note (publication-arretes/js/releve.mjs).
//     Un dessin changé exprès : relire l'image, puis  node outils/essais-materiel.mjs --figer
//  2. Comptes faits à la main sur huit schémas des six familles : le compte attendu et sa raison sont écrits ici.
//  3. Catalogue : tout ce qu'un schéma pose a un nom en clair ; chaque ligne de cônes du dessin a son calcul, et l'inverse.
//  4. Quantités : arrondis par excès, longueurs extrêmes, espacements, réglages, nuit, lests, avertissements.
//  5. Plusieurs schémas pour un même fourgon.
//  6. Adresse de la page, lien depuis la rédaction des arrêtés, aller et retour.
//  7. Tableau pour Excel et texte à copier.
//  8. Page, carte de l'accueil, menu ; rien d'extérieur, rien d'interne.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site'), MODULE = path.join(SITE, 'modules', 'materiel'), ARRETES = path.join(SITE, 'modules', 'publication-arretes');
const imp = (d, f) => import(pathToFileURL(path.join(d, 'js', f)).href), lire = (...f) => readFileSync(path.join(...f), 'utf8');
const C = await imp(MODULE, 'calcul.mjs'), P = await imp(MODULE, 'plans.mjs'), L = await imp(MODULE, 'libelles.mjs'), V = await imp(MODULE, 'valeurs.mjs'), A = await imp(MODULE, 'adresse.mjs'), SO = await imp(MODULE, 'sorties.mjs');
const RE = await imp(ARRETES, 'releve.mjs'), LM = await imp(ARRETES, 'lien-materiel.mjs'), SC = await imp(ARRETES, 'schemas-communes.mjs'), SR = await imp(ARRETES, 'schemas-routes.mjs'), BL = await imp(ARRETES, 'bloc-schemas.mjs'), DC = await imp(ARRETES, 'dessin-chantier.mjs');

let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); }
}
const titre = t => console.log('\n' + t);
const IDS = [...P.SCHEMAS.keys()];
const ligne = (c, code, valeur) => (Array.isArray(c) ? c : c.lignes).find(l => l.code === code && (valeur === undefined || l.valeur === valeur));
const q = (id, r, code, valeur) => ligne(C.calculer(id, r), code, valeur)?.quantite ?? 0;

// --- 1 ---------------------------------------------------------------------------------------------------------------------------
titre('1. Les dessins');
const FIGE = path.join(RACINE, 'outils', 'essais-donnees', 'empreintes-schemas-2026-12-24.json');
const OPTIONS = [undefined, {}, { vitesse: '30' }, { vitesse: '50', depassement: true }, { vitesse: '', depassement: false }, { vitesse: '70', depassement: 'pl' }, { vitesses: [], depassement: '' }, { vitesses: ['110', '90'], depassement: 'tous' }, { vitesses: ['90'], depassement: 'pl' }, { vitesses: ['110', '90', '70'], depassement: '' }, { vitesses: ['110', '90', '70', '80'] }, { vitesses: [], depassement: 'tous' }, { vitesses: ['70', '50'] }];
const empreintes = () => Object.fromEntries([['c', SC.SCHEMAS_COMMUNES, SC.svgSchemaCommune], ['r', SR.SCHEMAS_ROUTES, SR.svgSchemaRoute]].flatMap(([k, l, svg]) => l.flatMap(x => OPTIONS.map((o, i) => [`${k} ${x.id} ${i}`, createHash('sha256').update(o ? svg(x.id, o) : svg(x.id)).digest('hex').slice(0, 20)]))));
if (process.argv.includes('--figer')) { writeFileSync(FIGE, JSON.stringify(empreintes()).replace(/","/g, '",\n"') + '\n'); console.log('  empreintes refaites : relisez les dessins changés avant de les garder'); }
const figees = JSON.parse(readFileSync(FIGE, 'utf8'));
const memes = () => { const e = empreintes(); assert.deepEqual(Object.keys(e), Object.keys(figees)); assert.deepEqual(Object.keys(e).filter(k => e[k] !== figees[k]), [], 'dessins changés'); };
essai(`${Object.keys(figees).length} SVG (tous les schémas, ${OPTIONS.length} jeux d'options) identiques à ceux d'avant l'outil`, memes);
essai('un dessin relevé donne le même SVG ; hors relevé, rien n’est noté', () => {
  for (const [id, x] of P.SCHEMAS) { const sans = x.dessin({}); let avec; const n = RE.relever(() => { avec = x.dessin({}); }); assert.equal(avec, sans, id); assert.ok(n.length, id); }
  RE.noter('AK5');                                               // sans relevé en cours : sans effet
  assert.deepEqual(RE.relever(() => {}), []);
});
essai('le relevé se referme même si un dessin échoue', () => {
  assert.throws(() => RE.relever(() => { throw new Error('dessin'); }));
  assert.deepEqual(RE.relever(() => RE.noter('B31')), [{ code: 'B31' }]);
});

// --- 2 ---------------------------------------------------------------------------------------------------------------------------
titre('2. Comptes à la main');
// « AK5 2 » : deux ; « B14:70 +2 » : deux « selon le besoin » ; « KD22 8+1 » : huit, et un selon le besoin. Séparés par « , » suivi d'une espace.
const attendu = t => Object.fromEntries(t.split(', ').map(x => x.match(/^([^: ]+)(?::(.+))? (\d+)?(?:\+(\d+))?$/)).map(([, c, v = '', a = 0, b = 0]) => [`${c}|${v}`, [Number(a), Number(b)]]).sort());
const COMPTES = [
  ['alternat-feux', { vitesses: '50' }, 'rue : trois panneaux d’approche et une fin par sens, un feu par sens ; hors ville, un KC1 à côté de chaque AK5 ; une K8 devant, une K2 derrière',
    'AK5 2, KC1:CIRCULATION ALTERNÉE +2, AK17 2, B14:50 2, B31 2, KR11 2, K8:2,50 m 1, K2:1,75 m 1'],
  ['trottoir-protege', { vitesses: '30' }, 'piétons : approche dans les deux sens, une seule flèche B21a2 (le sens d’en face n’a rien à contourner) ; K2 : une à chaque bout du trottoir fermé (1,50 m, donc une barrière chacune) et une en fin de chantier',
    'AK5 2, AK3 +2, B14:30 2, B31 2, B21a2 1, K8:2 m 1, K2:1,75 m 3'],
  ['rue-barree-deviation', {}, 'déviation : le dessin montre un sens et écrit « autre sens : mêmes panneaux » : tout est doublé, sauf les barrages, dessinés aux deux bouts. Un sens : KD42, KD22 au départ puis à trois changements de direction, KC1 sur B0, et selon le besoin KC1 d’annonce, KD21 (destination) sous la première flèche, KD43 avant chacun des trois changements de direction et KD69. Une K2 et une K8 à chaque bout, comme dessiné ; pour fermer 6 m, 4 K2 de 1,75 m (3,43 au-dessus) à chaque bout, donc 6 de plus selon le besoin',
    'KC1:ROUTE BARRÉE 2+2, B0 2, KD42 2, KD21 +2, KD22 8, KD43 +6, KD69 +2, K2:1,75 m 2+6, K8:2,50 m 2'],
  ['alternat-carrefour', {}, 'route : trois accès, chacun avec AK5, AK17, B14 50 et son feu ; B14 70 sur la seule route principale ; fin B31 dans les deux sens de la route, et sur la branche pour ceux qui y sortent ; K2 : une face à la branche, une en fin de chantier',
    'AK5 3, AK17 3, B14:50 3, B14:70 2, B31 3, KR11 3, K8:2,50 m 1, K2:1,75 m 2'],
  ['neutralisation-droite', {}, 'voie rapide : AK5 et ses deux KD10a répétés à gauche avec leurs plaques ; les limites de vitesse à droite seulement ; trois B21a2 dans le biseau ; la nature des travaux (KC1) selon le besoin ; une seule K2, en fin de chantier',
    'AK5 2, KM9:VOIE FERMÉE 2, KD10a 4, KM1:600 m 2, KM1:200 m 2, KC1:TRAVAUX DE … +1, B14:110 1, B14:90 1, B3 +1, B21a2 3, B31 1, K2:2,45 m 1'],
  ['basculement', {}, 'basculement : les deux sens sont dessinés, chacun avec AK5 et deux KD10a répétés sur le terre-plein (4 AK5, 8 KD10a). KD8 à l’aller et au retour, tous deux avec une plaque 200 m (4 + 2 = 6) et un B14 70. KD9, sa plaque de longueur et B14 80 dans chaque sens. Flèches : trois par biseau et deux par passage, B21a2 pour aller à gauche (3 + 2), B21a1 pour le sens opposé et au retour (3 + 2). K8 : une sur la voie de 3,50 m, trois sur la chaussée de 10 m',
    'AK5 4, KM9:VOIE FERMÉE 4, KD10a 8, KM1:600 m 4, KM1:200 m 6, KD8 2, KD9 2, KM2:↑ … km ↑ 2, B21a1 5, B21a2 5, B14:110 2, B14:90 2, B14:70 2, B14:80 2, B3 +2, B31 2, K8:2,70 m 4, K2:2,45 m 1'],
  ['bretelle-acces', { tournants: 3 }, 'bretelle : « autres arrivées : mêmes panneaux », donc deux annonces KD42 et deux flèches KD21, plus une KD21 à chacun des trois changements de direction ; un seul barrage, une K2 et une K8. Pour fermer 5 m : 3 K2 de 2,45 m (2,04 au-dessus), donc 2 de plus selon le besoin',
    'KC1:ROUTE BARRÉE 1+2, B0 1, KD42 2, KD21 5, KD22 +2, K2:2,45 m 1+2, K8:2,70 m 1'],
  ['mobile-voie', {}, 'chantier mobile : trois véhicules et leurs deux flèches lumineuses ; celui du chantier porte un AK5 à trois feux KR2 ; un quatrième selon le besoin, qui porte AK5, KD10a, sa plaque et trois feux KR2. Rien au sol',
    'AK5 1+1, KD10a +1, KM1:… m +1, KR2 3+3, FLR 2, vehicule 3+1'],
];
const CALCULES = new Set(['K5a', 'K5b', 'K5c', 'K16', 'garde', 'rampe', 'marquage', 'telecommande']);
for (const [id, r, pourquoi, liste] of COMPTES) essai(`${id} : ${pourquoi}`, () => {
  const l = C.calculer(id, r).lignes.filter(x => x.groupe !== 'supports' && !CALCULES.has(x.code));
  const vus = {};                                                 // K2 : une ligne pour signaler la fermeture, une pour fermer toute la largeur
  for (const x of l) { const k = `${x.code}|${x.valeur.replace(/\u00a0/g, ' ')}`, [a, b] = vus[k] || [0, 0]; vus[k] = [a + x.quantite, b + x.plus]; }
  assert.deepEqual(Object.fromEntries(Object.entries(vus).sort()), attendu(liste));
});
essai('huit schémas, six familles', () => { assert.equal(COMPTES.length, 8); assert.equal(new Set(COMPTES.map(([id]) => P.SCHEMAS.get(id).famille)).size, 6); });
essai('sens, changements de direction et arrivées se règlent', () => {
  assert.equal(q('rue-barree-deviation', { sens: 1 }, 'KD42'), 1); assert.equal(q('rue-barree-deviation', { sens: 1 }, 'K2'), 2, 'une à chaque bout, quel que soit le nombre de sens');
  assert.equal(q('rue-barree-deviation', { tournants: 5 }, 'KD22'), 12); assert.equal(q('rue-barree-deviation', { tournants: 0 }, 'KD22'), 8, 'jamais moins que le dessin');
  assert.equal(q('bretelle-acces', { rues: 1, tournants: 0 }, 'KD21'), 1);
});
essai('une rue qui débouche dans un alternat : son AK5, son feu et l’annonce du feu', () => {
  const c = C.calculer('alternat-feux', { rues: 1 });
  assert.deepEqual(['AK5', 'AK17', 'KR11', 'B14'].map(x => ligne(c, x).quantite), [3, 3, 3, 2]);
  assert.equal(ligne(C.calculer('alternat-piquets', { rues: 1 }), 'agent').quantite, 3);
});

// --- 3 ---------------------------------------------------------------------------------------------------------------------------
titre('3. Catalogue');
essai('40 schémas, un plan chacun, tous ceux des communes et des routes', () => {
  assert.deepEqual(Object.keys(P.PLANS).sort(), [...IDS].sort());
  assert.deepEqual([...IDS].sort(), [...new Set([...SC.SCHEMAS_COMMUNES, ...SR.SCHEMAS_ROUTES].map(x => x.id))].sort()); assert.equal(IDS.length, 40);
});
essai('chaque ligne : un nom en clair, un nombre entier, une explication, un statut connu', () => {
  for (const id of IDS) for (const r of [{}, { nuit: '1', longueur: 4321, rues: 2, gamme: 'petite', long: 'K5a', reserve: 3 }]) for (const l of C.calculer(id, r).lignes) {
    const ici = `${id} ${l.code}`;
    assert.ok(L.CODES[l.code], ici); assert.ok(!/undefined|null|NaN|« »/.test(JSON.stringify(l)), `${ici} ${JSON.stringify(l)}`);
    assert.ok(Number.isInteger(l.quantite) && Number.isInteger(l.plus) && l.quantite + l.plus > 0, ici);
    assert.ok(l.detail || l.detailPlus, `${ici} : sans explication`); assert.ok(l.detail.length + l.detailPlus.length < 280, `${ici} : ${l.detail} ${l.detailPlus}`);
    assert.ok(V.STATUTS[l.statut], ici); if (['regle', 'usage', 'fabricant'].includes(l.statut)) assert.ok(l.source, `${ici} : une règle ou un usage cite sa source`);
    if (!L.CODES[l.code].sansCode) assert.match(l.libelle, /^[A-Z]+\d*[a-z]?\d? : [^ ]/, ici); else assert.match(l.libelle, /^[A-ZÀ-Þ]/, ici);
  }
});
essai('rien de ce que pose un dessin n’est oublié, quelles que soient les options', () => {
  for (const [id, x] of P.SCHEMAS) for (const o of OPTIONS.filter(Boolean)) for (const n of RE.relever(() => x.dessin(o))) assert.ok(n.symbole || L.CODES[n.code], `${id} : ${n.code}`);
});
essai('cônes, balises, séparateurs et piquets dessinés ↔ lignes calculées', () => {
  for (const [id, x] of P.SCHEMAS) {
    const dessines = new Set(RE.relever(() => x.dessin({})).filter(n => n.symbole).map(n => n.code)), p = P.PLANS[id];
    // la ligne « le long du chantier » laisse le choix : ce que montre le dessin doit en faire partie
    const calcules = new Set((p.lignes || []).map(l => (l.code === 'long' ? [...dessines].find(c => c !== 'K5a' && p.long.includes(c)) : l.code)));
    for (const c of ['K5a', 'K5b', 'K5c', 'K16']) assert.equal(calcules.has(c), dessines.has(c), `${id} : ${c}`);
  }
});
essai('sans réglage, l’outil compte le dessin par défaut', () => {
  for (const id of IDS) { const v = P.PLANS[id].vitesses[0]; const a = RE.relever(() => P.SCHEMAS.get(id).dessin({})), b = RE.relever(() => P.SCHEMAS.get(id).dessin(C.optionsDessin(id, C.reglagesDe(id, {})))); const t = l => l.filter(n => n.code === 'B14' && !n.facultatif).map(n => n.valeur).sort().join(); if (v) assert.equal(t(b), t(a), id); }
});
essai('ordre : panneaux, supports, balisage, feux ; travaux AK5 en tête', () => {
  for (const id of IDS) { const g = C.calculer(id, { nuit: true }).lignes.map(l => L.ORDRE_GROUPES.indexOf(l.groupe)); assert.deepEqual(g, [...g].sort((a, b) => a - b), id); }
  assert.equal(C.calculer('basculement').lignes[0].libelle, 'AK5 : travaux');
});

// --- 4 ---------------------------------------------------------------------------------------------------------------------------
titre('4. Quantités');
essai('arrondi par excès, sans cône de trop quand la division tombe juste', () => {
  assert.deepEqual([0, 0.01, 1, 0.3 / 0.1, 7.5, 1.1 * 3 / 1.1].map(C.excès), [0, 1, 1, 3, 8, 3]);
  // 150 m à 20 m : 7,5 → 8 intervalles, plus 1 ; 50 m de zone libre + 600 m à 20 m : 32,5 → 33 ; 9 + 33 = 42 cônes, ou 9 cônes et 33 balises
  assert.equal(q('neutralisation-droite', { longueur: 600 }, 'K5a'), 42);
  assert.deepEqual(['K5a', 'K5c'].map(c => q('neutralisation-droite', { longueur: 600, long: 'K5c' }, c)), [9, 33]);
  assert.equal(q('alternat-feux', { longueur: 120 }, 'K5a'), 13); assert.equal(q('alternat-feux', { longueur: 121 }, 'K5a'), 14);
});
essai('50 m vides avant les travaux : comptés aussi sur les routes à trois et quatre voies, aux deux bouts pour la voie centrale', () => {
  const k = (id, longueur = 200) => ligne(C.calculer(id, { longueur }), 'K5a'), biseau = 8;             // 105 m à 15 m, plus 1
  for (const id of ['trois-voies-laterale', 'quatre-voies-laterale']) { assert.equal(k(id).quantite, biseau + 17, `${id} : 250 m à 15 m`); assert.match(k(id).detail, /250\sm le long du chantier, dont 50\sm de zone libre avant/); assert.equal(k(id, 0).quantite, biseau, id); }
  assert.equal(k('trois-voies-laterale-seule').quantite, 3 * biseau + 17); assert.equal(q('trois-voies-laterale-seule', { longueur: 200 }, 'marquage'), 355, '105 + 50 + 200 m');
  assert.equal(k('trois-voies-centrale').quantite, biseau + 2 * 20, '300 m à 15 m, de chaque côté'); assert.match(k('trois-voies-centrale').detail, /300\sm, dont 100\sm de zone libre aux deux bouts, de chaque côté/);
});
essai('ouvertures : 150 m par côté pour une entrée ou une sortie, 50 m pour le passage d’un basculement', () => {
  assert.equal(q('droite-echangeur', { longueur: 800 }, 'K5a'), 9 + 43 + 4 * 9); assert.match(ligne(C.calculer('droite-echangeur'), 'K5a').detail, /sur 150\sm, plus 1, de chaque côté de l’entrée et de la sortie/);
  for (const id of ['basculement', 'basculement-partiel']) assert.match(C.calculer(id).lignes.map(l => l.detail).join(' '), /sur 50\sm, plus 1/, id);
});
essai('rappel tous les 2 km : l’interdiction qui vaut au droit du chantier, dans chaque sens', () => {
  const n = (id, c, depassement) => { const l = ligne(C.calculer(id, { longueur: 5000, depassement }), c); return l ? l.quantite + l.plus : 0; };
  for (const id of ['trois-voies-deux-droites', 'trois-voies-deux-gauches']) assert.deepEqual([n(id, 'B3'), n(id, 'B3a')], [3, 1], `${id} : une seule voie reste, B3`);
  assert.deepEqual([n('basculement-partiel', 'B3'), n('basculement-partiel', 'B3a')], [3, 3], 'B3 en face, B3a dans le sens dévié'); assert.deepEqual([n('basculement-partiel', 'B3', 'pl'), n('basculement-partiel', 'B3a', 'pl')], [0, 6]);
});
essai('longueurs extrêmes : 0, 5 m, 10 km', () => {
  assert.equal(q('neutralisation-droite', { longueur: 0 }, 'K5a'), 9, 'le biseau reste'); assert.equal(q('alternat-feux', { longueur: 0 }, 'K5a'), 0);
  assert.equal(q('neutralisation-droite', { longueur: 5 }, 'K5a'), 12, '9 pour le biseau, 3 sur 55 m à 20 m'); assert.equal(q('alternat-feux', { longueur: 5 }, 'K5a'), 2, 'un à chaque bout');
  const c = C.calculer('neutralisation-droite', { longueur: 10000, long: 'K5c' });
  assert.equal(ligne(c, 'K5c').quantite, 503, '10 050 m à 20 m'); assert.equal(ligne(c, 'B14', '90').quantite, 5, 'un rappel tous les 2 km : à 2, 4, 6 et 8 km'); assert.equal(ligne(c, 'B3').plus, 5);
  assert.equal(q('basculement', { longueur: 10000 }, 'KD9'), 10, 'dans les deux sens'); assert.equal(q('neutralisation-droite', { longueur: 2000 }, 'B14', '90'), 1, 'aucun rappel jusqu’à 2 km');
  for (const id of IDS) for (const longueur of [0, 5, 10000]) assert.ok(C.calculer(id, { longueur }).lignes.length, id);
});
essai('réglages illisibles ou hors bornes : la valeur proposée, ou la borne', () => {
  const r = C.reglagesDe('alternat-feux', { longueur: 'abc', espacement: '0', largeur: -4, rues: 1e9, gamme: '__proto__', long: 'K99', vitesses: '<b>', nuit: 'oui' });
  assert.deepEqual([r.longueur, r.espacement, r.largeur, r.rues, r.gamme, r.long, r.vitesses, r.nuit], [100, 1, 0.5, 30, 'normale', 'K5a', '', false]);
  assert.equal(C.reglagesDe('alternat-feux', { longueur: 1e12 }).longueur, C.LONGUEUR_MAX); assert.equal(C.calculer('inconnu'), null);
});
essai('espacement proposé : 20 m sur voie rapide, puis plus serré ; le même dans le biseau ; jamais une règle', () => {
  const e = (id, vitesses) => { const r = C.reglagesDe(id, { vitesses }); assert.equal(r.espacementBiseau, r.espacement); return r.espacement; };
  assert.deepEqual([e('neutralisation-droite', '110,90'), e('neutralisation-droite', '70'), e('trois-voies-laterale', '70'), e('alternat-feux', '50'), e('alternat-feux', '70')], [20, 15, 15, 10, 15]);
  assert.deepEqual(V.PALIERS.map(p => p.valeur), [20, 15, 10, 5]);
  for (const p of V.PALIERS) assert.ok(['terrain', 'equipe'].includes(p.statut));
});
essai('espacement changé : la quantité, l’explication et le statut suivent ; le biseau peut se régler à part', () => {
  const l = ligne(C.calculer('neutralisation-droite', { longueur: 600, espacement: 13, long: 'K5c' }), 'K5a');
  assert.deepEqual([l.quantite, l.detail.replace(/\u00a0/g, ' '), l.statut], [13, '1 tous les 13 m sur 150 m de biseau, plus 1', 'reglage']);
  const c = C.calculer('neutralisation-droite', { longueur: 600, espacementBiseau: 10, long: 'K5c' }); assert.equal(ligne(c, 'K5a').quantite, 16); assert.equal(ligne(c, 'K5c').quantite, 33);
});
essai('cônes : 75 cm partout, dit dans la ligne ; aucune réserve d’office', () => {
  assert.equal(ligne(C.calculer('neutralisation-droite'), 'K5a').libelle, 'K5a : cônes de 75 cm');
  assert.equal(q('alternat-feux', {}, 'K5a'), 11, '100 m à 10 m, plus 1'); assert.equal(q('alternat-feux', { reserve: 6 }, 'K5a'), 17);
});
essai('supports : un par panneau, un pour deux l’un sous l’autre, rien pour une plaque ni pour un véhicule', () => {
  // 2 AK5 + 4 KD10a + 2 B14 + 1 B31 + 3 B21a2 = 12 ; les 6 plaques n’ajoutent rien ; B3 et KC1 selon le besoin
  const s = ligne(C.calculer('neutralisation-droite'), 'support'); assert.deepEqual([s.quantite, s.plus], [12, 2]);
  assert.equal(q('alternat-carrefour', {}, 'support'), 13, '14 panneaux, dont B14 sous AK17 à la branche'); assert.equal(q('mobile-voie', {}, 'support'), 0);
});
essai('rue, bretelle ou chaussée fermée : une K2 et une K8 au plus par barrage, comme sur le dessin ; fermer toute la largeur vient « selon le besoin »', () => {
  const fermes = IDS.filter(id => P.PLANS[id].fermer);
  assert.deepEqual(fermes, ['rue-barree-deviation', 'rue-barree-riverains', 'giratoire-entree', 'giratoire-sortie', 'bretelle-sortie', 'bretelle-acces', 'coupure-sortie']);
  for (const id of fermes) for (const largeur of [undefined, 1, 30]) {
    const c = C.calculer(id, { largeur }), dessin = RE.relever(() => P.SCHEMAS.get(id).dessin({}));
    for (const code of ['K2', 'K8']) assert.equal(c.lignes.filter(l => l.code === code).reduce((s, l) => s + l.quantite, 0), dessin.filter(n => n.code === code && !n.facultatif).length, `${id} ${code} ${largeur}`);
  }
  const plein = (id, r) => C.calculer(id, r).lignes.find(l => /fermer toute la largeur/.test(l.libelle));
  assert.deepEqual([plein('rue-barree-deviation').quantite, plein('rue-barree-deviation').plus, plein('rue-barree-deviation').statut], [0, 6, 'equipe']); assert.match(plein('rue-barree-deviation').detailPlus, /^6\sm à chaque bout, pour une tranchée ouverte/);
  assert.equal(plein('coupure-sortie').plus, 4, '10 m : 5 K2 de 2,45 m, dont une déjà comptée'); assert.equal(plein('rue-barree-deviation', { largeur: 1.75 }), undefined, 'une seule K2 suffit : rien en plus');
  for (const id of IDS.filter(id => !fermes.includes(id))) assert.equal(plein(id), undefined, id);
  assert.equal(q('stationnement-interdit', {}, 'K2'), 2); assert.equal(q('trottoir-en-face', {}, 'K2'), 2);
});
essai('blocs de lest : deux par panneau, deux par pied de barrière, le poids en dessous ; un grand panneau reste à demander', () => {
  const l = r => C.calculer('neutralisation-droite', { longueur: 500, ...r }), c = l({}), b = ligne(c, 'blocPanneau'), t = x => x.replace(/\u00a0/g, ' ');
  assert.deepEqual([b.libelle, b.quantite, b.plus, b.unite, t(b.detail), b.statut], ['Blocs de lest : 2 par panneau', 24, 4, '', '672 kg en tout : 12 panneaux, 28 kg le bloc', 'terrain']);
  assert.equal(ligne(c, 'lestInconnu'), undefined, 'KC1 « TRAVAUX DE … » : petit format, deux blocs');
  const pied = ligne(c, 'blocPied'); assert.deepEqual([pied.quantite, t(pied.detail), pied.statut], [4, '112 kg en tout : 2 pieds, 28 kg le bloc', 'terrain']);
  assert.equal(ligne(c, 'lestTotal').quantite, 784, 'panneaux et K2 ; un cône porte son lest'); assert.equal(q('neutralisation-droite', { longueur: 500, long: 'K5c' }, 'lestTotal'), 784 + 28 * 28, 'et les socles des 28 balises');
  const x = l({ blocs: '3', blocsPied: 1, poidsBloc: 15 }); assert.deepEqual([ligne(x, 'blocPanneau').quantite, ligne(x, 'blocPied').quantite, ligne(x, 'lestTotal').quantite], [36, 2, 570]); assert.equal(ligne(x, 'blocPanneau').statut, 'reglage'); assert.match(ligne(x, 'blocPanneau').libelle, /3 par panneau/);
  assert.equal(ligne(l({ blocs: 0 }), 'blocPanneau'), undefined);
  const d = C.calculer('rue-barree-deviation'); assert.deepEqual([ligne(d, 'blocPanneau').quantite, ligne(d, 'blocPanneau').plus], [24, 20], '2 B0, 2 petits KC1, 8 flèches KD22 ; 2 KD21, 6 KD43 et 2 KD69 selon le besoin'); for (const y of [/KD42/, /KC1 \(grand\)/]) assert.match(ligne(d, 'lestInconnu').libelle, y); assert.doesNotMatch(ligne(d, 'lestInconnu').libelle, /KD22|KD69/);
  assert.match(ligne(d, 'lestInconnu').detail, /à demander au fournisseur/); assert.equal(q('mobile-voie', {}, 'lestTotal'), 0);
});
essai('blocs de lest : une seule phrase dit d’en mettre plus par grand vent ou en grande gamme, et jusqu’où', () => {
  const dit = c => [...new Set(c.flatMap(x => x.aussi))].filter(x => /blocs de lest/.test(x));
  const l = dit([C.calculer('neutralisation-droite'), C.calculer('alternat-feux')]); assert.equal(l.length, 1); assert.match(l[0], /Par grand vent ou en grande gamme, mettez plus de blocs de lest : .*108\skg par panneau et 144\skg par barrière/);
  assert.deepEqual(dit([C.calculer('mobile-voie')]), []);
});
essai('le long du chantier : des cônes au départ, sauf le couloir piéton et les basculements, où les balises séparent des usagers ; un schéma qui montre autre chose le dit', () => {
  const avec = IDS.filter(id => P.PLANS[id].long); assert.deepEqual(avec, IDS.filter(id => RE.relever(() => P.SCHEMAS.get(id).dessin({})).some(n => ['K5c', 'K16'].includes(n.code))), 'le choix existe là où le dessin montre des balises ou des séparateurs');
  assert.deepEqual(avec.filter(id => C.reglagesDe(id).long !== 'K5a'), ['trottoir-protege', 'basculement', 'basculement-partiel']); assert.match(P.SCHEMAS.get('trottoir-protege').dessin({}), /K5c côté/);
  for (const id of IDS) for (const long of [undefined, 'K5a', 'K5c', 'K16']) { const c = C.calculer(id, { long }), vu = RE.relever(() => P.SCHEMAS.get(id).dessin({})).find(n => ['K5c', 'K16'].includes(n.code))?.code; assert.equal(c.dessine !== '', !!P.PLANS[id].long && vu !== c.reglages.long, `${id} ${long} ${c.dessine}`); }
  assert.equal(C.calculer('neutralisation-droite').dessine, 'Le schéma montre des balises K5c ; la liste compte des cônes à la place.'); assert.match(C.calculer('devoiement').dessine, /séparateurs K16/);
  assert.equal(q('accotement', {}, 'K5a'), 0, 'accotement : piquets K5b (art. 130 C)'); assert.ok(q('accotement', {}, 'K5b') > 0); assert.ok(q('neutralisation-bau', {}, 'K5b') > 0);
});
essai('une seule étiquette à l’écran et sur l’imprimé ; statuts et sources dans le tableau et dans le repli', () => {
  const c = C.calculer('neutralisation-droite', { nuit: '1', longueur: 5000 }), s = SO.sourcesDites([c], c.lignes), t = SO.csv([c], c.lignes);
  assert.ok(SO.aRegler({ statut: 'equipe' })); for (const x of ['schema', 'regle', 'usage', 'fabricant', 'terrain', 'reglage']) assert.ok(!SO.aRegler({ statut: x }), x);
  for (const x of ['usage courant', 'règle officielle', 'valeur haute d’un fabricant', 'usage de terrain']) assert.ok(t.includes(`;${x};`), x);
  for (const l of c.lignes) assert.ok(!/usage courant|règle officielle/.test(`${l.detail} ${l.detailPlus}`), l.libelle);
  assert.equal(new Set(s.map(([, k]) => k)).size, s.length, 'une ligne par source'); assert.ok(s.some(([n, k]) => /Longueur du biseau/.test(n) && /règle officielle.*133 D/.test(k)), JSON.stringify(s)); assert.ok(s.some(([n]) => /panneaux en rappel/i.test(n)));
});
essai('la nuit change la liste ; de jour au départ', () => {
  const j = C.calculer('neutralisation-droite'), n = C.calculer('neutralisation-droite', { nuit: '1' });
  assert.equal(j.reglages.nuit, false); assert.equal(ligne(j, 'KR2'), undefined); assert.equal(ligne(n, 'KR2').quantite, 6, 'trois par AK5'); assert.equal(ligne(n, 'biseauFeux').quantite, 10);
  assert.match(n.aussi.join(), /classe 2/); assert.doesNotMatch(j.aussi.join(), /classe 2/); assert.match(C.calculer('alternat-piquets', { nuit: '1' }).alertes.join(), /K10/);
});
essai('plafonds d’alternat : un avertissement au-delà, jamais un blocage', () => {
  for (const [id, max] of [['alternat-panneaux', 50], ['alternat-feux', 500], ['alternat-piquets', 1200], ['alternat-carrefour', 500]]) {
    assert.deepEqual(C.calculer(id, { longueur: max }).alertes, [], id); const c = C.calculer(id, { longueur: max + 1 }); assert.equal(c.alertes.length, 1, id); assert.ok(c.lignes.length > 5);
  }
});
essai('seuls les réglages qui changent la liste se montrent', () => {
  const u = (id, r) => Object.entries(C.reglagesUtiles(id, r)).filter(([, v]) => v).map(([k]) => k);
  assert.ok(!u('mobile-voie').some(k => ['longueur', 'espacement', 'largeur', 'biseau', 'gamme'].includes(k)), u('mobile-voie').join());
  assert.ok(!u('neutralisation-droite').includes('largeur')); for (const id of ['trottoir-en-face', 'stationnement-interdit']) assert.ok(!u(id).includes('largeur'), id); assert.ok(!u('mobile-voie').some(k => /bloc/i.test(k))); assert.ok(u('rue-barree-deviation').includes('tournants')); assert.ok(!u('rue-barree-deviation').includes('espacement'));
});
essai('valeurs : une règle cite un article de l’instruction ; un usage cite sa source', () => {
  for (const [k, v] of Object.entries(V.VALEURS)) { assert.ok(V.STATUTS[v.statut], k); if (v.statut === 'regle') assert.match(v.source, /IISR.*art\. \d/, k); if (v.statut === 'usage' || v.statut === 'fabricant') assert.ok(v.source, k); if (v.statut === 'equipe') assert.equal(v.source, '', k); }
});

// --- 5 ---------------------------------------------------------------------------------------------------------------------------
titre('5. Un seul fourgon');
essai('les quantités s’additionnent, chaque schéma garde sa part', () => {
  const a = C.calculer('neutralisation-droite', { longueur: 600 }), b = C.calculer('trottoir-protege', { longueur: 30 }), t = C.additionner([a, b]);
  for (const l of t.filter(x => x.code !== 'lestInconnu')) for (const k of ['quantite', 'plus']) assert.equal(l[k], [a, b].reduce((s, c) => s + (c.lignes.find(x => x.cle === l.cle)?.[k] || 0), 0), l.libelle);
  assert.equal(ligne(t, 'AK5').detail, 'A : 2 ; B : 2'); assert.equal(ligne(t, 'blocPanneau').detail.replace(/\u00a0/g, ' '), `A : 24 + 4 selon le besoin ; B : ${ligne(b, 'blocPanneau').quantite} + 4 selon le besoin ; ${C.fr(28 * ligne(t, 'blocPanneau').quantite).replace(/\u00a0/g, ' ')} kg en tout`);
  assert.equal(ligne(t, 'KM9').detail, 'A : 1 à droite, 1 répété à gauche');
  assert.deepEqual(t, C.trier(t)); assert.equal(ligne(t, 'K5a').statut, 'terrain'); assert.equal(ligne(C.additionner([a, C.calculer('trottoir-protege', { longueur: 30, espacement: 7 })]), 'K5a').statut, 'reglage', 'deux statuts : le moins sûr des deux');
});
essai('un seul schéma : la liste telle quelle ; une seule ligne pour tous les lests à demander', () => {
  const a = C.calculer('basculement'); assert.equal(C.additionner([a]), a.lignes);
  assert.equal(C.additionner([a, C.calculer('rue-barree-deviation')]).filter(l => l.code === 'lestInconnu').length, 1);
});

// --- 6 ---------------------------------------------------------------------------------------------------------------------------
titre('6. Adresse et lien');
essai('l’adresse rouvre la même liste, pour tous les schémas et tous les réglages', () => {
  for (const id of IDS) for (const r of [{}, { longueur: '37,5'.replace(',', '.'), vitesses: '', nuit: true, largeur: 4.5, sens: 1, tournants: 7, rues: 2, long: 'K5c', gamme: 'petite', espacement: 7, espacementBiseau: 4, biseau: 80, reserve: 5, blocs: 3, blocsPied: 2, poidsBloc: 15, depassement: 'pl' }]) {
    const a = A.ecrireAdresse([{ schema: id, ...r }]), b = A.lireAdresse(a); assert.equal(b.length, 1, a);
    assert.deepEqual(C.calculer(id, b[0]), C.calculer(id, r), a); assert.equal(A.ecrireAdresse(b), a);
  }
});
essai('forme courte et lisible ; trois schémas au plus, sans doublon ; ce qui est inconnu est laissé', () => {
  assert.equal(A.ecrireAdresse([{ schema: 'neutralisation-droite', longueur: 600 }]), '#schema=neutralisation-droite&longueur=600&vitesses=110,90');
  assert.deepEqual(A.lireAdresse('#schema=alternat-feux&nom=x&longueur=9&schema=faux&longueur=3&schema=alternat-feux').map(b => ({ ...b })), [{ schema: 'alternat-feux', longueur: '9' }]);
  assert.equal(A.lireAdresse(`#${IDS.slice(0, 5).map(i => `schema=${i}`).join('&')}`).length, 3); assert.deepEqual(A.lireAdresse(''), []); assert.deepEqual(A.lireAdresse('#%%%'), []);
  assert.deepEqual(A.lireAdresse('#schema=alternat-feux&lest=40').map(b => ({ ...b })), [{ schema: 'alternat-feux' }], 'ancien réglage en kilos : laissé, la liste s’ouvre');
});
essai('depuis un arrêté : les panneaux de l’outil sont ceux du schéma joint, vitesses et dépassement compris', () => {
  const cas = [...SC.SCHEMAS_COMMUNES.flatMap(x => [{ vitesse: '30', depassement: true }, { vitesse: '', depassement: false }].map(o => [x, o, SC.svgSchemaCommune(x.id, o)])), ...SR.SCHEMAS_ROUTES.flatMap(x => [{ vitesses: ['110', '90'], depassement: 'tous' }, { vitesses: ['70'], depassement: 'pl' }, { vitesses: [], depassement: '' }].map(o => [x, o, SR.svgSchemaRoute(x.id, o)]))];
  for (const [x, o, joint] of cas) {
    const [b] = A.lireAdresse(LM.adresseMateriel([LM.blocMateriel(x.id, o)], '../materiel/').replace('../materiel/', '')), r = C.reglagesDe(x.id, b);
    const s = P.SCHEMAS.get(x.id); const corps = s.dessin(C.optionsDessin(x.id, r));
    // une limite que le schéma ne montre pas est écrite dessous : même dessin, une ligne de plus
    assert.ok(DC.feuille(s.titre, corps, s.pied) === joint || (joint.includes(corps) && /Aussi dans l’arrêté, à poser \(B14\) : \d/.test(joint)), `${x.id} ${JSON.stringify(o)}`);
  }
});
essai('bloc des schémas : lien discret, à jour quand on coche, vide sans schéma joint, absent si la page ne le demande pas', () => {
  const x = SC.SCHEMAS_COMMUNES[0], faire = avec => {
    const ecoutes = {}, message = {}, lien = {}, zone = { innerHTML: '', contains: () => true, querySelector: s => ({ '.schemas-message': message, '.schemas-materiel': zone.innerHTML.includes('schemas-materiel') ? lien : null })[s] ?? null }, joints = [];
    const b = BL.blocSchemas({ querySelector: () => zone, addEventListener: (t, f) => { ecoutes[t] = f; } }, '#z', { familles: SC.FAMILLES_SCHEMAS, svg: () => '', cle: () => '', etat: () => ({ proposes: [x.id], joints }), basculer: (id, c) => { if (c) joints.push(id); else joints.splice(joints.indexOf(id), 1); return true; },
      ...(avec ? { materiel: () => (joints.length ? LM.adresseMateriel(joints.map(id => LM.blocMateriel(id, { vitesse: '30', depassement: false })), '../materiel/') : '') } : {}) });
    b.rendre(true); return { zone, lien, cocher: checked => ecoutes.input({ target: { dataset: { schema: x.id }, checked, closest: () => null } }) };
  };
  const { zone, lien, cocher } = faire(true); assert.doesNotMatch(zone.innerHTML, /Voir le matériel/);
  cocher(true); assert.match(lien.innerHTML, /Voir le matériel à prévoir/); assert.ok(lien.innerHTML.includes(`href="../materiel/#schema=${x.id}&amp;vitesses=30&amp;depassement=non"`), lien.innerHTML); assert.match(lien.innerHTML, /rel="noopener"/);
  cocher(false); assert.equal(lien.innerHTML, ''); assert.ok(!faire(false).zone.innerHTML.includes('schemas-materiel'));
  const app = lire(ARRETES, 'js', 'app.mjs'); assert.equal((app.match(/materiel: \(\) => lienMateriel\(/g) || []).length, 2, 'communes et routes');
});

// --- 7 ---------------------------------------------------------------------------------------------------------------------------
titre('7. Tableau et texte');
const CALCULS = [C.calculer('rue-barree-deviation', { nuit: '1' }), C.calculer('neutralisation-droite', { longueur: 5000 })], TOTAL = C.additionner(CALCULS);
essai('CSV : accents, points-virgules, virgules, fins de ligne ; autant de colonnes partout ; aucune formule', () => {
  const t = SO.csv(CALCULS, TOTAL); assert.ok(t.startsWith('\ufeffGroupe;Matériel;Quantité;')); assert.ok(t.endsWith('\r\n')); assert.ok(!/[^\r]\n/.test(t)); assert.ok(!/[\u00a0\u202f]/.test(t), 'espaces simples');
  const lire1 = l => [...`;${l}`.matchAll(/;(?:"((?:[^"]|"")*)"|([^;]*))/g)].map(m => (m[1] ?? m[2]).replace(/""/g, '"')), rangs = t.slice(1).split('\r\n').map(lire1);
  for (const r of rangs.slice(0, TOTAL.length + 1)) assert.equal(r.length, 8, r.join('|'));
  for (const c of rangs.flat()) assert.ok(!/^[=+\-@]/.test(c), c);
  assert.equal(rangs[1][1], 'AK5 : travaux'); assert.equal(rangs[1][2], '2'); assert.ok(rangs.some(r => r[1]?.includes(CALCULS[1].titre)));
  assert.equal(SO.nomDeFichier(CALCULS), 'materiel-rue-barree-deviation+neutralisation-droite.csv');
});
essai('texte à copier : la quantité d’abord, « selon le besoin » en toutes lettres, la phrase de prudence', () => {
  const t = SO.texte([CALCULS[1]], CALCULS[1].lignes);
  assert.match(t, /\n- 2 {2}AK5 : travaux\n/); assert.match(t, /\n- selon le besoin : 3 {2}B3 : interdiction de dépasser\n/); assert.ok(t.endsWith(SO.AIDE)); assert.match(SO.texte(CALCULS, TOTAL), /à demander au fournisseur/);
});

// --- 8 ---------------------------------------------------------------------------------------------------------------------------
titre('8. Page, carte, menu');
const PAGE = lire(MODULE, 'index.html'), APP = lire(MODULE, 'js', 'app.mjs'), CSS = lire(MODULE, 'css', 'module.css');
essai('tous les modules chargés sont demandés dès l’en-tête, et eux seuls', () => {
  const vus = new Set(), suivre = f => { if (vus.has(f)) return; vus.add(f); for (const [, d] of readFileSync(f, 'utf8').matchAll(/^(?:import|export)\b[^'"\n]*from '(\.[^']+)'/gm)) suivre(path.resolve(path.dirname(f), d)); };
  suivre(path.join(MODULE, 'js', 'app.mjs'));
  const demandes = [...PAGE.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(([, h]) => path.resolve(MODULE, h));
  assert.deepEqual(demandes.sort(), [...vus].sort()); for (const f of vus) assert.ok(existsSync(f), f);
});
essai('chaque zone employée par le script existe dans la page', () => {
  const crees = new Set();
  for (const [, id] of APP.matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(PAGE.includes(`id="${id}"`) || crees.has(id), id);
  for (const [, id] of APP.matchAll(/b\.id === '([\w-]+)'/g)) assert.ok(PAGE.includes(`id="${id}"`), id);
});
essai('rien d’extérieur, rien d’envoyé ; la phrase de prudence est sur la page', () => {
  assert.ok(!/https?:/.test(PAGE + CSS)); for (const f of readdirSync(path.join(MODULE, 'js'))) assert.ok(!/https?:|fetch\(|XMLHttp|sendBeacon/.test(lire(MODULE, 'js', f)), f);
  assert.match(PAGE, /Une aide au chargement, à ajuster par le responsable du chantier/); assert.ok(!/<script(?![^>]*src=)/.test(PAGE), 'pas de script en ligne');
});
essai('aucun service, aucune marque, aucune adresse dans l’outil', () => {
  const tout = [PAGE, CSS, ...readdirSync(path.join(MODULE, 'js')).map(f => lire(MODULE, 'js', f))].join('\n');
  assert.doesNotMatch(tout, /@[a-z]+\.[a-z]|\bDIR[A-Z]*\b|[Mm]anuel du chef|Girod|[Pp]lasto|Sétra|C[Ee][Rr][Ee][Mm][Aa]/);
});
essai('carte de l’accueil parmi les outils gratuits, et menu « Plus »', () => {
  const h = lire(SITE, 'index.html'), i = h.indexOf('<!-- MATERIEL:DEBUT'), j = h.indexOf('<!-- MATERIEL:FIN -->'), k = h.indexOf('INFRATRAFIC:DEBUT outils gratuits');
  assert.ok(k > 0 && i > k && j > i && h.indexOf('INFRATRAFIC:FIN', k) > j, 'dans la zone des outils gratuits'); assert.match(h.slice(i, j), /href="modules\/materiel\/"/);
  assert.match(lire(SITE, 'commun', 'charte.js'), /id: 'materiel'.*href: 'modules\/materiel\/'/); assert.match(PAGE, /data-item="materiel"/);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
