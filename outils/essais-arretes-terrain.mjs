// Essais de l'écran « terrain » du module « Arrêtés de voirie » (passe mobile, lot 2, 16/12/2026), sans navigateur ni
// dépendance installée. Lancer depuis la racine du dépôt :  node outils/essais-arretes-terrain.mjs
//
//  1. Distances d'une position à une voie ; voies à moins de 200 m ; arrêtés autour (ordre, plus proche voie).
//  2. Tri de la liste en fiches.
//  3. Période (« du … au … », jours restants), filtres actifs.
//  4. Adresse : lecture et écriture de « arrete= » (fiche partagée), forme de lireAdresse inchangée.
//  5. Sur les relevés publiés : Pertuis, autour du Cours de la République ; tout identifiant d'arrêté fait l'aller-retour.
//  6. La page : syntaxe, éléments cherchés présents, aucun mot interdit, mentions obligatoires, la position n'est ni
//     envoyée ni enregistrée (aucun appel réseau dans l'écran terrain).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { distanceM, voiesProches, arretesAutour, distanceLisible, trier, TRIS, IDS_TRIS, dateDe, periode, joursEntre, compterFiltres, RAYON_AUTOUR_M } from '../site/modules/arretes/js/terrain-calcul.mjs';
import { lireAdresse, lireArrete, ecrireAdresse, IDS_NATURES } from '../site/modules/arretes/js/affichage.mjs';
import { evaluer, ETATS } from '../site/modules/arretes/js/regles.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'arretes');
const DONNEES = path.join(MODULE, 'donnees');
let reussis = 0, echecs = 0, sautes = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}
const sauter = (nom, pourquoi) => { sautes++; console.log(`  --   ${nom} (sauté : ${pourquoi})`); };
const proche = (x, y, tol, msg) => assert.ok(Math.abs(x - y) <= tol, `${msg ?? ''} ${x} ≠ ${y} ± ${tol}`);

// Un degré de latitude ≈ 111 195 m ; à 43,69° N, un degré de longitude ≈ 80 400 m.
const LAT = 43.69, LON = 5.50, M_LAT = 1 / 111195, M_LON = 1 / (111195 * Math.cos(LAT * Math.PI / 180));
const ici = { lat: LAT, lon: LON };
const ligneEO = dNord => ({ type: 'LineString', coordinates: [[LON - 500 * M_LON, LAT + dNord * M_LAT], [LON + 500 * M_LON, LAT + dNord * M_LAT]] });

console.log('1. Distances');
essai('distance à une ligne est-ouest passant à 100 m au nord : 100 m (au mètre près)', () => {
  proche(distanceM(ici, ligneEO(100)), 100, 1);
  proche(distanceM(ici, ligneEO(-37)), 37, 0.5);
});
essai('distance au bout d’un segment quand la projection tombe dehors ; point ; multiligne ; collection', () => {
  const seg = { type: 'LineString', coordinates: [[LON + 300 * M_LON, LAT], [LON + 600 * M_LON, LAT]] };
  proche(distanceM(ici, seg), 300, 1);
  proche(distanceM(ici, { type: 'Point', coordinates: [LON, LAT + 50 * M_LAT] }), 50, 0.5);
  proche(distanceM(ici, { type: 'MultiLineString', coordinates: [ligneEO(400).coordinates, ligneEO(-120).coordinates] }), 120, 1);
  proche(distanceM(ici, { type: 'GeometryCollection', geometries: [ligneEO(90), { type: 'Point', coordinates: [LON, LAT] }] }), 0, 0.01);
});
essai('géométrie absente ou position illisible : Infinity (jamais retenue)', () => {
  assert.equal(distanceM(ici, null), Infinity);
  assert.equal(distanceM(ici, { type: 'Polygone' }), Infinity);
  assert.equal(distanceM({ lat: NaN, lon: 5 }, ligneEO(10)), Infinity);
  assert.equal(distanceM({ lat: 95, lon: 5 }, ligneEO(10)), Infinity);
  assert.equal(distanceM(null, ligneEO(10)), Infinity);
});
const VOIES = {
  a: { nom: 'Rue A', geom: ligneEO(150) }, b: { nom: 'Rue B', geom: ligneEO(-40) }, c: { nom: 'Rue C', geom: ligneEO(250) },
  d: { nom: 'Rue D (non placée)', geom: null }, e: { nom: 'Place E', geom: { type: 'Point', coordinates: [LON + 199 * M_LON, LAT] } },
};
essai(`voies à moins de ${RAYON_AUTOUR_M} m : la plus proche d’abord ; à 250 m et sans géométrie : exclues`, () => {
  assert.equal(RAYON_AUTOUR_M, 200);
  const m = voiesProches(VOIES, ici);
  assert.deepEqual([...m.keys()], ['b', 'a', 'e']);
  proche(m.get('b'), 40, 0.5);
  assert.ok(!m.has('c') && !m.has('d'));
});
essai('voies proches : rayon donné, clés restreintes (voies affichées), position absente', () => {
  assert.deepEqual([...voiesProches(VOIES, ici, 100).keys()], ['b']);
  assert.deepEqual([...voiesProches(VOIES, ici, 200, ['a', 'c', 'zz']).keys()], ['a']);
  assert.equal(voiesProches(VOIES, null).size, 0);
  assert.equal(voiesProches(null, ici).size, 0);
  assert.deepEqual([...voiesProches(VOIES, ici, Infinity).keys()], ['b', 'a', 'e', 'c']);
});
essai('arrêtés autour : distance de leur voie la plus proche, du plus proche au plus loin puis du plus récent', () => {
  const dist = voiesProches(VOIES, ici);
  const A = [
    { id: 1, numero: '1', date: '2026-01-01', voies: [{ cle: 'c' }, { cle: 'a' }] },
    { id: 2, numero: '2', date: '2026-02-01', voies: [{ cle: 'b' }] },
    { id: 3, numero: '3', date: '2026-03-01', voies: [{ cle: 'c' }] },              // trop loin
    { id: 4, numero: '4', date: '2026-04-01', voies: [{ cle: 'd' }] },              // non placée
    { id: 5, numero: '5', date: '2026-05-01', voies: [{ cle: 'a' }] },
    { id: 6, numero: '6', voies: [] },
  ];
  const r = arretesAutour(A, dist);
  assert.deepEqual(r.map(x => x.a.id), [2, 5, 1]);
  assert.equal(r[2].cle, 'a');
  proche(r[2].distance, 150, 1);
  assert.deepEqual(arretesAutour(A, new Map()), []);
});
essai('distance lisible : arrondie à 5 m sous 50 m, à 10 m au-delà ; jamais au mètre', () => {
  assert.equal(distanceLisible(3), 'à moins de 10 m');
  assert.equal(distanceLisible(23), 'à 25 m');
  assert.equal(distanceLisible(147), 'à 150 m');
  assert.equal(distanceLisible(Infinity), '');
});

console.log('2. Tri');
const RANG = { [ETATS.VIVANT]: 0, [ETATS.INCONNU]: 1, [ETATS.ECHU_PRESUME]: 2, [ETATS.ECHU]: 3 };
const L = [
  { id: 'a', numero: '26.DST.9', date: '2026-03-01', etat: ETATS.ECHU, nsig: 0 },
  { id: 'b', numero: '26.DST.10', date: null, date_publication: '2026-05-01', etat: ETATS.VIVANT, nsig: 2 },
  { id: 'c', numero: '26.DST.100', date: null, etat: ETATS.INCONNU, nsig: 1 },
  { id: 'd', numero: '25.DST.4', date: '2025-12-30', etat: ETATS.VIVANT, nsig: 2 },
  { id: 'e', numero: '26.DST.11', debut: '2026-04-01', etat: ETATS.ECHU_PRESUME, nsig: 0 },
];
const ids = l => l.map(a => a.id).join('');
essai('date de tri : date de l’acte, sinon publication, sinon début', () => {
  assert.equal(dateDe(L[0]), '2026-03-01'); assert.equal(dateDe(L[1]), '2026-05-01'); assert.equal(dateDe(L[4]), '2026-04-01'); assert.equal(dateDe(L[2]), '');
});
essai('plus récents d’abord (sans date en dernier) ; plus anciens d’abord ; la liste reçue n’est pas modifiée', () => {
  const copie = ids(L);
  assert.equal(ids(trier(L, 'recents')), 'beadc');
  assert.equal(ids(trier(L, 'anciens')), 'daebc');
  assert.equal(ids(L), copie);
});
essai('n° d’arrêté dans l’ordre naturel (26.DST.9 avant 26.DST.10 avant 26.DST.100)', () => {
  assert.equal(ids(trier(L, 'numero')), 'dabec');
});
essai('état (vivants présumés d’abord), signalements d’abord, puis les plus récents', () => {
  assert.equal(ids(trier(L, 'etat', { rangEtat: RANG })), 'bdcea');
  assert.deepEqual(trier(L, 'signalements').map(a => a.nsig), [2, 2, 1, 0, 0]);
  assert.equal(ids(trier(L, 'signalements')).slice(0, 2), 'bd');                // à égalité, le plus récent d'abord
});
essai('les plus proches d’abord (sans distance : en dernier) ; sans position : plus récents ; tri inconnu : plus récents', () => {
  const d = new Map([['a', 300], ['c', 20], ['e', 120]]);
  assert.equal(ids(trier(L, 'distance', { distances: d })), 'ceabd');
  assert.equal(ids(trier(L, 'distance')), ids(trier(L, 'recents')));
  assert.equal(ids(trier(L, '<script>')), ids(trier(L, 'recents')));
  assert.deepEqual(IDS_TRIS, TRIS.map(t => t.id));
  assert.ok(TRIS.find(t => t.id === 'distance').position);
});

console.log('3. Période, filtres');
essai('jours entre deux dates (passage de mois et d’année, années bissextiles)', () => {
  assert.equal(joursEntre('2026-12-16', '2026-12-19'), 3);
  assert.equal(joursEntre('2026-12-31', '2027-01-01'), 1);
  assert.equal(joursEntre('2028-02-28', '2028-03-01'), 2);
  assert.equal(joursEntre('2026-12-16', 'x'), null);
});
essai('période : « du … au … », un seul jour, début seul, fin seule, aucune', () => {
  assert.equal(periode({ debut: '2026-12-02', fin: '2026-12-19' }, '2026-12-16').texte, 'Du 02/12/2026 au 19/12/2026');
  assert.equal(periode({ debut: '2026-12-19', fin: '2026-12-19' }, '2026-12-16').texte, 'Le 19/12/2026');
  assert.equal(periode({ debut: '2026-12-19' }, '2026-12-16').texte, 'À partir du 19/12/2026');
  assert.equal(periode({ fin: '2026-12-19' }, '2026-12-16').texte, 'Jusqu’au 19/12/2026');
  assert.equal(periode({ debut: null, fin: 'bientôt' }, '2026-12-16'), null);
  assert.equal(periode({}, '2026-12-16'), null);
});
essai('période : jours restants, à venir, dernier jour, fin dépassée (constat de calendrier, sans qualifier l’acte)', () => {
  assert.equal(periode({ debut: '2026-12-02', fin: '2026-12-19' }, '2026-12-16').reste, 'encore 3 jours');
  assert.equal(periode({ debut: '2026-12-02', fin: '2026-12-17' }, '2026-12-16').reste, 'encore 1 jour');
  assert.equal(periode({ debut: '2026-12-02', fin: '2026-12-16' }, '2026-12-16').reste, 'dernier jour');
  assert.equal(periode({ debut: '2026-12-19', fin: '2026-12-26' }, '2026-12-16').reste, 'commence dans 3 jours');
  assert.equal(periode({ debut: '2026-11-01', fin: '2026-11-30' }, '2026-12-16').reste, 'date de fin dépassée depuis 16 jours');
  assert.equal(periode({ debut: '2026-11-01' }, '2026-12-16').reste, '');
});
essai('filtres actifs : natures réduites + chaque filtre renseigné, les deux dates pour un', () => {
  assert.equal(compterFiltres(), 0);
  assert.equal(compterFiltres({ texte: '   ' }), 0);
  assert.equal(compterFiltres({ naturesReduites: true, etat: 'inconnu', du: '2026-01-01', au: '2026-02-01', horsVoirie: true }), 4);
});

console.log('4. Adresse de la fiche (arrete=)');
essai('lire « arrete= » ; absent, vide ou mal formé : null', () => {
  assert.equal(lireArrete('#insee=84089&arrete=docman-3652'), 'docman-3652');
  assert.equal(lireArrete('insee=13060&arrete=pagepdf-5bcb7ed57142'), 'pagepdf-5bcb7ed57142');
  assert.equal(lireArrete('#arrete=dialog-019e97e4-638a&insee=13015'), 'dialog-019e97e4-638a');
  assert.equal(lireArrete('#insee=84089'), null);
  assert.equal(lireArrete('#arrete='), null);
  assert.equal(lireArrete('#arrete=%3Cscript%3E'), null);
  assert.equal(lireArrete(`#arrete=${'x'.repeat(101)}`), null);
  assert.equal(lireArrete(undefined), null);
});
essai('écrire « arrete= » en dernier, après la commune et les natures ; identifiant mal formé : omis', () => {
  assert.equal(ecrireAdresse({ insee: '84089', arrete: 'docman-3652' }), '#insee=84089&arrete=docman-3652');
  assert.equal(ecrireAdresse({ insee: '84089', natures: new Set(['vitesse']), arrete: 'docman-3652' }), '#insee=84089&natures=vitesse&arrete=docman-3652');
  assert.equal(ecrireAdresse({ insee: '84089', natures: new Set(IDS_NATURES), arrete: null }), '#insee=84089');
  assert.equal(ecrireAdresse({ insee: '84089', arrete: 'a b"<' }), '#insee=84089');
});
essai('lireAdresse garde sa forme { insee, natures } quand la fiche est dans l’adresse', () => {
  assert.deepEqual(lireAdresse('#insee=84089&arrete=docman-3652'), { insee: '84089', natures: null });
  assert.deepEqual([...lireAdresse('#insee=84089&natures=vitesse&arrete=docman-3652').natures], ['vitesse']);
});

console.log('5. Relevés publiés');
const index = existsSync(path.join(DONNEES, 'index.json')) ? JSON.parse(readFileSync(path.join(DONNEES, 'index.json'), 'utf8')) : null;
if (index) {
  essai('tout identifiant d’arrêté publié fait l’aller-retour par l’adresse (lien partagé)', () => {
    let n = 0;
    for (const c of index.communes) for (const a of JSON.parse(readFileSync(path.join(DONNEES, c.fichier), 'utf8')).arretes) {
      assert.equal(lireArrete(ecrireAdresse({ insee: c.insee, arrete: a.id })), a.id, a.id); n++;
    }
    assert.ok(n > 300, `${n} arrêtés`);
  });
} else sauter('aller-retour des identifiants', 'index.json absent');
if (index?.communes.some(c => c.insee === '84089')) {
  const pertuis = JSON.parse(readFileSync(path.join(DONNEES, '84089.json'), 'utf8'));
  essai('Pertuis, sur le Cours de la République : la voie à moins de 5 m, toutes à moins de 200 m, arrêtés autour', () => {
    const pos = { lat: 43.69305, lon: 5.50113 };                         // premier point de la voie tracée
    const m = voiesProches(pertuis.voies, pos);
    assert.equal([...m.keys()][0], 'cours republique');
    assert.ok(m.get('cours republique') < 5, m.get('cours republique'));
    assert.ok(m.size >= 5 && m.size < 80, `${m.size} voies`);
    for (const [k, d] of m) { assert.ok(d <= 200, k); assert.ok(pertuis.voies[k].geom, k); }
    const e = evaluer(pertuis, { aujourdhui: '2026-12-16' });
    const autour = arretesAutour(e.arretes, m);
    assert.ok(autour.length >= 20, `${autour.length}`);
    assert.ok(autour.every((x, i) => !i || autour[i - 1].distance <= x.distance));
    // Contrôle indépendant : chaque arrêté retenu a une voie dans le rayon ; chaque arrêté écarté n'en a aucune.
    for (const a of e.arretes) assert.equal(autour.some(x => x.a.id === a.id), (a.voies || []).some(v => m.has(v.cle)), a.numero);
  });
  essai('Pertuis, à 3 km au sud (hors de la ville) : aucune voie à moins de 200 m', () => {
    assert.equal(voiesProches(pertuis.voies, { lat: 43.66, lon: 5.52 }).size, 0);
  });
} else sauter('Pertuis', '84089.json absent');

console.log('6. La page');
const lire = f => readFileSync(path.join(MODULE, f), 'utf8');
const INTERDITS = /ill[ée]gal|caduc|obsol[èe]te/i;
essai('les scripts de l’écran terrain se lisent sans erreur de syntaxe (node --check)', () => {
  for (const f of ['terrain.mjs', 'terrain-calcul.mjs']) execFileSync(process.execPath, ['--check', path.join(MODULE, 'js', f)]);
  execFileSync(process.execPath, ['--check', path.join(RACINE, 'site', 'commun', 'mobile.js')]);
});
essai('écran terrain : aucun mot « illégal », « caduc », « obsolète »', () => {
  for (const f of ['js/terrain.mjs', 'js/terrain-calcul.mjs', 'css/terrain.css', 'index.html']) assert.doesNotMatch(lire(f), INTERDITS, f);
});
essai('chaque élément cherché par terrain.mjs existe (index.html ou gabarit du script)', () => {
  const html = lire('index.html'), js = lire('js/terrain.mjs');
  const idsCherches = new Set([...js.matchAll(/\$\('#([\w-]+)/g)].map(m => m[1]));
  assert.ok(idsCherches.size > 15, [...idsCherches].join(' '));
  for (const id of idsCherches) assert.ok(html.includes(`id="${id}"`) || js.includes(`id="${id}"`), `#${id} introuvable`);
  for (const id of ['f-etat', 'f-type', 'f-mesure', 'f-fiab', 'f-du', 'f-au', 'f-signal', 'f-texte', 'f-hors-voirie', 'b-csv-confirm', 'carte', 'fiche'])
    assert.ok(html.includes(`id="${id}"`), `#${id} (champ de la page employé par l’écran terrain)`);
  for (const f of html.matchAll(/data-ib-ouvre="([\w-]+)"/g)) assert.ok(html.includes(`id="${f[1]}"`) || js.includes(`id="${f[1]}"`), `feuille #${f[1]}`);
});
essai('mentions obligatoires présentes à l’écran terrain (aperçu, liste, fiche, aide) et lien vers l’acte dans la fiche', () => {
  const js = lire('js/terrain.mjs'), html = lire('index.html');
  const terrainHtml = html.slice(html.indexOf('<div id="terrain"'));
  assert.ok(terrainHtml.includes('Aide à la décision, à vérifier.') && terrainHtml.includes("Seule l'autorité compétente peut\n      abroger ou modifier un arrêté ; seul l'arrêté fait foi."));
  assert.ok((js.match(/Aide à la décision, à vérifier/g) || []).length >= 3);
  assert.ok((js.match(/seul l'arrêté fait foi/g) || []).length >= 3);
  assert.match(js, /Seule l'autorité compétente peut abroger ou modifier un arrêté ; seul l'arrêté fait foi/);
  assert.match(js, /Ouvrir l’acte officiel \(PDF\)/);
  assert.match(js, /Lien vers l’acte non fourni par la source/);
});
essai('la position ne quitte pas le navigateur : aucun appel réseau ni stockage de la position dans l’écran terrain', () => {
  const js = lire('js/terrain.mjs') + lire('js/terrain-calcul.mjs');
  assert.doesNotMatch(js, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.sendBeacon|import\s*\(/);
  assert.doesNotMatch(js, /watchPosition/);                                   // une position par geste, pas de suivi
  const ecritures = [...js.matchAll(/(?:localStorage|sessionStorage)\.setItem\(([^,]+),/g)].map(m => m[1].trim());
  assert.deepEqual(ecritures.sort(), ['CLE_COMMUNE', 'k']);                    // dernière commune ; préférence d'affichage
  assert.match(js, /getCurrentPosition\(/);
  const partage = js.slice(js.indexOf('async function partager'), js.indexOf('function annoncer'));
  assert.ok(partage.length > 200);
  assert.doesNotMatch(partage, /POSITION/);                                   // le lien partagé ne porte pas la position
});
essai('le socle commun expose la pastille d’onglet', () => {
  const m = readFileSync(path.join(RACINE, 'site', 'commun', 'mobile.js'), 'utf8');
  assert.match(m, /ouvrirFeuille, fermerFeuille, pastille/);
  assert.match(lire('js/terrain.mjs'), /InfraBoxMobile\?\.pastille\?\.\('arretes'/);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
