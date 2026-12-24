// Essais des schémas de signalisation du service routier, État ou département (site/modules/publication-arretes/), sans
// cadriciel ni dépendance. Lancer depuis la racine du dépôt :  node outils/essais-schemas-routes.mjs
//
//  1. Catalogue : contrat de chaque entrée, SVG bien formé et pur, rien hors de la feuille, le bon pied, les panneaux annoncés ; le
//     dessin suit les vitesses et l'interdiction de dépasser de l'acte.
//  2. Propositions d'après les mesures : prudentes, jamais cochées d'office.
//  3. Vitesses et dépassement lus dans l'acte, même à plusieurs séquences ou à deux sens.
//  4. Cocher, décocher ; anciens brouillons et projets, avec les sept identifiants du 18/12/2026.
//  5. Acte et version modifiable (.docx) : une page par schéma, plans inchangés ; rien ne change sans schéma.
//  6. Contrôles : une information, des points à vérifier, jamais un blocage.
//  7. Bloc partagé avec les communes, page, anciens dessins retirés.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { xmlBienForme, pointsDessin, textesDuDessin, porte, petitPNG, lireZip, texteDocument, morceaux } from './aide-essais-schemas.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'publication-arretes');
const imp = f => import(pathToFileURL(path.join(MODULE, 'js', f)).href);
const lire = f => readFileSync(path.join(MODULE, f), 'utf8');
const SR = await imp('schemas-routes.mjs'), M = await imp('modeles.mjs'), PF = await imp('profil.mjs'), PJ = await imp('projet.mjs'), A = await imp('acte.mjs');
const RE = await imp('releve.mjs'), D = await imp('docx.mjs'), Ctl = await imp('controles.mjs'), B = await imp('brouillon.mjs'), P = await imp('personnes.mjs'), E = await imp('exploitation.mjs'), BL = await imp('bloc-schemas.mjs');
const COMMUNE = { insee: '84089', nom: 'Pertuis', departement: 'Vaucluse', tribunal: 'tribunal administratif de Nîmes' };
const JOUR = '2026-12-15', DATE_DOCX = new Date(2026, 11, 15, 10, 30, 0);

let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); }
}
const titre = t => console.log('\n' + t);
const clone = x => JSON.parse(JSON.stringify(x));
// Mots que la maquette ne doit jamais employer (assemblés ici pour que ce fichier ne les contienne pas en clair).
const PROSCRITS = [['ill', 'égal'], ['cad', 'uc'], ['obsol', 'ète']].map(x => x.join(''));

const TOUS = SR.SCHEMAS_ROUTES, IDS = TOUS.map(x => x.id);
const SEPT = ['neutralisation-droite', 'neutralisation-gauche', 'neutralisation-bau', 'bretelle-sortie', 'bretelle-acces', 'coupure-sortie', 'basculement'];
const DROITE = 'voie de droite (voie lente)', GAUCHE = 'voie de gauche (voie rapide)', MEDIANE = 'voie médiane', BAU = 'bande d’arrêt d’urgence';
const mes = (type, valeur = '', precision = '', o = {}) => ({ ...E.nouvelleMesure(type), valeur, precision, ...o });
const seq = (route, sens, mesures, o = {}) => ({ ...E.nouvelleSequence(route, mesures), sens, ...o });
const actes = (route, ...mesures) => ({ sequences: [seq(route, 'deux', mesures)] });
function saisie(sequences, ex = {}, reste = {}) {
  const s = M.nouvelleSaisie('etat-chantier', { numero: 'MAQ-2026-201' });
  Object.assign(s.periode, { debut: '2027-01-11', heure_debut: '08:00', fin: '2027-01-22', heure_fin: '17:00' });
  Object.assign(s.exploitation, { objet: 'les travaux de réfection de la chaussée', routes: [{ route: sequences[0].route, de: 'Ville-Nord', vers: 'Ville-Sud' }], sequences: clone(sequences) }, ex);
  return Object.assign(s, reste);
}
const construire = s => M.construireArrete(s, { commune: null, aujourdhui: JOUR, datesAbroges: new Map() });
const controler = s => Ctl.controler(s, construire(s), { aujourdhui: JOUR, etatReleve: 'pret', releve: { voies: {}, arretes: [] } });
const enJSON = s => PJ.projetVersJSON(s, { etape: 5, commune: COMMUNE });
const relire = t => PJ.lireProjet(t, { commune: COMMUNE });

// ============================================================================================================
titre('1. Catalogue');
const ATTENDUS = {
  'separees-voies': ['neutralisation-droite', 'neutralisation-gauche', 'neutralisation-bau', 'trois-voies-droite', 'trois-voies-gauche', 'trois-voies-deux-droites', 'trois-voies-deux-gauches', 'neutralisation-fleches', 'droite-echangeur'],
  'separees-fermetures': ['bretelle-sortie', 'bretelle-acces', 'coupure-sortie', 'basculement', 'basculement-partiel', 'devoiement', 'mobile-bau', 'mobile-voie'],
  bidirectionnelles: ['accotement', 'trois-voies-laterale', 'trois-voies-laterale-seule', 'trois-voies-centrale', 'quatre-voies-laterale', 'alternat-carrefour', 'mobile-accotement', 'mobile-voie-bidirectionnelle', 'deviation-poids-lourds'],
  chaussee: ['empietement-leger', 'empietement-fort', 'alternat-panneaux', 'alternat-piquets', 'alternat-feux'],
  carrefours: ['rue-barree-deviation', 'rue-barree-riverains', 'giratoire-entree', 'giratoire-sortie'],
};
const NOUVEAUX = new Set([...ATTENDUS['separees-voies'], ...ATTENDUS['separees-fermetures'], ...ATTENDUS.bidirectionnelles]);
const OPTIONS = [undefined, { vitesses: ['110', '90'], depassement: 'tous' }, { vitesses: ['90'], depassement: 'pl' }, { vitesses: [], depassement: '' }, { vitesses: [], depassement: 'tous' }, { vitesses: ['110', '90', '70'], depassement: '' }, { vitesses: ['110', '90', '70'], depassement: 'tous' }, { vitesses: ['110', '90', '70', '50', '80'], depassement: 'pl' }];
essai('cinq familles, tous les schémas attendus, sans piétons, stationnement ni rue à sens unique ; identifiants et titres uniques', () => {
  assert.deepEqual(Object.fromEntries(SR.FAMILLES_SCHEMAS_ROUTES.map(f => [f.id, f.schemas.map(x => x.id)])), ATTENDUS);
  for (const f of SR.FAMILLES_SCHEMAS_ROUTES) assert.ok(f.titre.length > 5, f.id);
  assert.equal(new Set(IDS).size, IDS.length); assert.equal(new Set(TOUS.map(x => x.titre)).size, IDS.length);
  for (const id of SEPT) assert.ok(SR.schemaRoute(id), id);
  assert.equal(SR.schemaRoute('inconnu'), null); assert.equal(SR.svgSchemaRoute('inconnu'), '');
});
essai('contrat d’une entrée : textes courts et simples, codes, dessin', () => {
  for (const x of TOUS) {
    assert.match(x.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(x.titre.trim() === x.titre && x.titre.length >= 10 && x.titre.length <= 70, `${x.id} : titre de ${x.titre.length} signes`);
    assert.ok(x.resume.trim() === x.resume && x.resume.length >= 20 && x.resume.length <= 120, `${x.id} : résumé de ${x.resume.length} signes`);
    assert.match(x.resume, /[.!]$/, x.id); assert.ok(!/\.\s+\S/.test(x.resume), `${x.id} : une seule phrase`);
    assert.ok(x.panneaux.length && new Set(x.panneaux).size === x.panneaux.length, x.id); assert.equal(typeof x.dessin, 'function');
    for (const t of [x.titre, x.resume]) { assert.ok(!P.contientPersonne(t), t); assert.ok(!PROSCRITS.some(m => t.toLowerCase().includes(m)), t); assert.ok(!/[<>&"]/.test(t), `${x.id} : signe à échapper`); assert.ok(!/cerema|s[ée]tra|manuel du chef/i.test(t), t); }
  }
});
essai('SVG bien formé et pur, avec le bon pied ; dessin toujours le même', () => {
  for (const x of TOUS) for (const o of OPTIONS) {
    const svg = SR.svgSchemaRoute(x.id, o);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 360 600" role="img" aria-label="/, x.id);
    try { xmlBienForme(svg); } catch (e) { throw new Error(`${x.id} : ${e.message}`); }
    assert.equal(svg, SR.svgSchemaRoute(x.id, clone(o ?? { vitesses: [], depassement: '' })), x.id);
    for (const motif of [/\sid=/, /<script/i, /<image/i, /<pattern/i, /<marker/i, /<use/i, /<defs/i, /<style/i, /<foreignObject/i, /<a[\s>]/i, /href/i, /url\(/i, /\son[a-z]+=/i, /undefined|NaN|Infinity|null/]) assert.ok(!motif.test(svg), `${x.id} : ${motif}`);
    assert.ok(svg.length < 60000, `${x.id} : ${svg.length} signes`); assert.match(svg, /Schéma de principe InfraCarto, sans échelle/, x.id);
    if (NOUVEAUX.has(x.id)) assert.ok(x.pied && svg.endsWith(`${x.pied}</svg>`), `${x.id} : pied`);
  }
});
essai('tout le dessin dans la feuille, quelles que soient les vitesses ; textes de 9 px au moins (7 sur un panneau)', () => {
  for (const x of TOUS.filter(y => NOUVEAUX.has(y.id))) for (const o of [...OPTIONS, { vitesse: '50', depassement: true }, { vitesse: '', depassement: false }]) {
    const corps = x.dessin(o), pts = pointsDessin(corps); assert.ok(pts.length > 50, x.id);
    for (const p of pts) assert.ok(p.x >= -0.5 && p.x <= 360.5 && p.y >= -0.5 && p.y <= 570.5, `${x.id} : (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) hors de la feuille, ${p.el}`);
    for (const m of corps.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(m[1]) >= 6.5, `${x.id} : texte de ${m[1]} px`);
  }
});
const dessine = (id, o) => { const t = SR.svgSchemaRoute(id, o); return [...t.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, ' ').trim()); };
essai('chaque panneau annoncé est écrit dans le dessin quand l’acte porte vitesse et interdiction de dépasser', () => {
  for (const x of TOUS.filter(y => NOUVEAUX.has(y.id))) { const t = textesDuDessin(x, { vitesses: ['110', '90'], depassement: 'tous' }); for (const c of x.panneaux) assert.ok(porte(t, c), `${x.id} : ${c} n'est pas écrit`); }
});
essai('le dessin suit l’acte : ni limitation ni interdiction de dépasser qu’il ne prévoit pas ; poids lourds seulement (B3a), dernière vitesse', () => {
  for (const x of TOUS) {
    const rien = dessine(x.id, { vitesses: [], depassement: '' }), pl = dessine(x.id, { vitesses: ['90'], depassement: 'pl' }), tous = dessine(x.id, { vitesses: ['70'], depassement: 'tous' });
    assert.ok(!porte(rien, 'B14') && !porte(rien, 'B3') && !porte(rien, 'B3a'), `${x.id} : panneau que l'acte ne prévoit pas`); assert.ok(!rien.some(y => /^\d{2,3}$/.test(y)), `${x.id} : vitesse`);
    assert.ok(!porte(pl, 'B3'), `${x.id} : B3 pour les seuls poids lourds`); assert.ok(!porte(tous, 'B3a'), x.id);
    if (x.panneaux.includes('B14')) { assert.ok(porte(pl, 'B14') && pl.includes('90'), `${x.id} : 90`); assert.ok(tous.includes('70') && !tous.includes('90'), `${x.id} : 70`); }
    if (x.panneaux.includes('B3')) { assert.ok(porte(pl, 'B3a'), `${x.id} : B3a`); assert.ok(porte(tous, 'B3'), `${x.id} : B3`); }
  }
});
// Panneaux posés, comptés par le dessin lui-même : pose('basculement', o, 'B21a1') ; sans code, tout le relevé
const releve = (id, o) => RE.relever(() => SR.schemaRoute(id).dessin(o)), pose = (id, o, code, f = () => true) => releve(id, o).filter(n => n.code === code && f(n)).length;
const phrase = (id, o) => dessine(id, o).join(' ');
const APPROCHES = ['neutralisation-droite', 'neutralisation-gauche', 'neutralisation-bau', 'trois-voies-droite', 'trois-voies-gauche', 'trois-voies-deux-droites', 'trois-voies-deux-gauches', 'droite-echangeur', 'bretelle-sortie', 'coupure-sortie', 'basculement', 'basculement-partiel', 'devoiement'];
essai('chaussées séparées : trois feux KR2 sur chaque AK5 d’approche, dits « la nuit » (art. 129 A, 133 C)', () => {
  for (const id of APPROCHES) for (const o of OPTIONS) {
    assert.equal(pose(id, o, 'KR2'), pose(id, o, 'AK5'), `${id} : un jeu de trois feux par AK5`); assert.ok(releve(id, o).filter(n => n.code === 'KR2').every(n => n.symbole), `${id} : la liste de matériel les compte à part`);
    assert.match(phrase(id, o), /3 feux KR2, la nuit/, id);
  }
});
essai('flèches B21a : trois par biseau sur chaussées séparées, deux et un K8 sur les routes à trois et quatre voies ; deux par passage d’un basculement (art. 124 B)', () => {
  const fleches = (id, o) => [pose(id, o, 'B21a1'), pose(id, o, 'B21a2')];
  for (const o of OPTIONS) {
    for (const id of ['neutralisation-droite', 'trois-voies-droite', 'droite-echangeur']) assert.deepEqual(fleches(id, o), [0, 3], id);
    for (const id of ['neutralisation-gauche', 'trois-voies-gauche']) assert.deepEqual(fleches(id, o), [3, 0], id);
    assert.deepEqual(fleches('trois-voies-deux-droites', o), [0, 6]); assert.deepEqual(fleches('trois-voies-deux-gauches', o), [6, 0]); assert.deepEqual(fleches('coupure-sortie', o), [6, 0]);
    assert.deepEqual(fleches('basculement', o), [5, 5]); assert.deepEqual(fleches('basculement-partiel', o), [5, 2]);
    for (const id of ['trois-voies-laterale', 'quatre-voies-laterale']) { assert.deepEqual(fleches(id, o), [0, 2], id); assert.equal(pose(id, o, 'K8'), 1, id); }
    assert.deepEqual(fleches('trois-voies-laterale-seule', o), [3, 2]); assert.equal(pose('trois-voies-laterale-seule', o, 'K8'), 1); assert.deepEqual(fleches('trois-voies-centrale', o), [3, 0]); assert.equal(pose('trois-voies-centrale', o, 'K8'), 2);
  }
});
// Limites et interdiction dans l'ordre rencontré par le sens du chantier : { valeur : hauteur sur la feuille }
const places = (id, o) => { const l = [...SR.svgSchemaRoute(id, o).matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>(\d{2,3}|[^<]*)<\/text>/g)]; return v => l.filter(m => m[3] === v).map(m => Number(m[2])); };
essai('voie fermée : première limite à 400 m avec le B3, seconde à 200 m avec le KD10a ; une seule limite : à 400 m', () => {
  for (const id of ['neutralisation-droite', 'neutralisation-gauche', 'trois-voies-droite', 'trois-voies-gauche', 'droite-echangeur', 'coupure-sortie']) {
    const ici = places(id, { vitesses: ['110', '90'], depassement: 'tous' }), pres = Math.max(...ici('200 m')), loin = Math.max(...ici('600 m')), entre = y => y > pres + 20 && y < loin - 20;
    assert.ok(ici('110').some(entre) && ici('400 m').some(entre), `${id} : 110 à 400 m`); assert.ok(ici('90').some(y => Math.abs(y - pres) < 30), `${id} : 90 avec le KD10a de 200 m`); assert.ok(!ici('90').some(entre), `${id} : 90 une seule fois avant le biseau`);
    const seule = places(id, { vitesses: ['90'], depassement: 'tous' }), p1 = Math.max(...seule('200 m')), l1 = Math.max(...seule('600 m')); assert.ok(seule('90').some(y => y > p1 + 20 && y < l1 - 20), `${id} : 90 à 400 m`);
  }
});
essai('trois limites : toutes dessinées, la plus haute la plus loin ; voie fermée : 600 m, 400 m avec le B3, 200 m', () => {
  const V3 = ['110', '90', '70'], o = { vitesses: V3, depassement: 'tous' };
  for (const x of TOUS.filter(y => NOUVEAUX.has(y.id) && y.panneaux.includes('B14'))) {
    const l = releve(x.id, o).filter(n => n.code === 'B14' && !n.sens && !n.facultatif).map(n => n.valeur); for (const v of V3) assert.ok(l.includes(v), `${x.id} : ${v}`);
    if (x.id === 'basculement' || x.id === 'basculement-partiel') continue;     // la dernière y est celle du passage : essai suivant
    const ici = places(x.id, o), [y1, y2, y3] = V3.map(v => Math.max(...ici(v))); assert.ok(y1 > y2 && y2 > y3, `${x.id} : ${y1}, ${y2}, ${y3}`);
    assert.ok(!/Aussi dans/.test(phrase(x.id, o)), x.id);
  }
  for (const id of ['neutralisation-droite', 'neutralisation-gauche', 'trois-voies-droite', 'trois-voies-gauche', 'droite-echangeur', 'coupure-sortie']) {
    const ici = places(id, o), pres = (a, b) => ici(a).some(y => ici(b).some(z => Math.abs(y - z) < 30)); assert.ok(pres('110', '600 m') && pres('90', '400 m') && pres('70', '200 m'), id);
  }
});
essai('toute limite de l’acte est dessinée ou écrite sous le dessin ; aucune ligne de plus quand tout est dessiné', () => {
  for (const x of TOUS) for (const vitesses of [['90'], ['70', '50'], ['110', '90', '70'], ['130', '110', '90', '70'], ['110', '90', '70', '50', '80'], ['110', '90', '80', '70', '50', '90']]) for (const depassement of ['', 'tous']) {
    const rue = !NOUVEAUX.has(x.id), vues = new Set(RE.relever(() => x.dessin(rue ? { vitesse: vitesses.at(-1), depassement: depassement === 'tous' } : { vitesses, depassement })).filter(n => n.code === 'B14' && !n.sens).map(n => n.valeur));
    const ecrit = dessine(x.id, { vitesses, depassement }).find(y => /Aussi dans l’arrêté/.test(y)) || '', manque = [...new Set(vitesses)].filter(v => !vues.has(v)); assert.deepEqual(ecrit.match(/\d{2,3}/g)?.filter(v => v !== '14') || [], manque, `${x.id} ${vitesses}`);
    for (const p of pointsDessin(SR.svgSchemaRoute(x.id, { vitesses, depassement }))) assert.ok(p.x >= -0.5 && p.x <= 360.5 && p.y >= -0.5 && p.y <= 600.5, x.id);
  }
  assert.match(phrase('neutralisation-droite', { vitesses: ['90'], apres: ['110'], depassement: '' }), /Après le chantier, limite de l’arrêté à poser \(B14\) : 110 km\/h\./);
  assert.match(phrase('accotement', { vitesses: ['110', '90', '70', '50'], apres: ['80'], depassement: '' }), /Aussi dans l’arrêté, à poser \(B14\) : 110 km\/h ; après le chantier, 80\./);
});
essai('une vitesse ne vient que de l’acte : passage d’un basculement, bretelle d’entrée, conseil sur les ouvertures courtes', () => {
  const v = (id, o) => releve(id, o).filter(n => n.code === 'B14').map(n => n.valeur).sort().join();
  assert.equal(v('basculement-partiel', { vitesses: ['110', '90', '70', '80'], depassement: '' }), '110,110,70,70,70,80,80,80,90,90', 'même vitesse sur les deux voies (art. 126 A)');
  assert.equal(v('basculement', { vitesses: ['90'], depassement: '' }), '90,90'); assert.equal(v('basculement-partiel', { vitesses: [], depassement: '' }), '');
  assert.equal(v('droite-echangeur', { vitesses: ['90'], depassement: '', bretelle: '70' }), '70,90,90'); assert.equal(v('droite-echangeur', { vitesses: ['90'], depassement: '' }), '90,90,…', 'selon le besoin, sans chiffre'); assert.equal(v('droite-echangeur', { vitesses: [], depassement: '' }), '');
  assert.match(phrase('basculement', { vitesses: ['70'], depassement: '' }), /50 km\/h, après un palier à 70/); assert.ok(!/km\/h/.test(phrase('basculement', { vitesses: [], depassement: '' })));
});
essai('pied : après le B31, reposer la limite locale (art. 126 F) ; les 50 m vides sont un conseil, jamais une règle', () => {
  for (const id of NOUVEAUX) { const x = SR.schemaRoute(id); if (x.panneaux.includes('B31')) assert.match(x.pied, /Après le B31, reposer la limite locale s’il y en avait une\./, id); }
  for (const id of ['neutralisation-droite', 'neutralisation-gauche', 'neutralisation-bau', 'trois-voies-deux-droites', 'trois-voies-deux-gauches', 'neutralisation-fleches', 'coupure-sortie', 'basculement', 'basculement-partiel', 'devoiement', 'trois-voies-laterale', 'trois-voies-laterale-seule', 'trois-voies-centrale', 'quatre-voies-laterale']) assert.match(phrase(id, undefined), /conseil.*50 m|50 m.*conseil/, id);
  for (const id of ['bretelle-acces', 'coupure-sortie']) assert.match(phrase(id, undefined), /panneaux permanents contraires : à masquer/, id);
  for (const id of NOUVEAUX) assert.ok(!/cerema|s[ée]tra|\bguide\b|manuel/i.test(SR.svgSchemaRoute(id)), id);
});

// ============================================================================================================
titre('2. Propositions');
const lit = ex => { const r = SR.propositionsRoute(ex); return [r.proposes, r.variantes]; };
essai('une voie fermée : deux voies par sens proposé, trois voies en variante ; trois voies si le texte le dit', () => {
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE))), [['neutralisation-droite'], ['trois-voies-droite']]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', GAUCHE))), [['neutralisation-gauche'], ['trois-voies-gauche']]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'sur une section à trois voies'))), [['trois-voies-droite'], []]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'section à 2 x 2 voies'))), [['neutralisation-droite'], []]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', MEDIANE))), [[], ['trois-voies-deux-droites', 'trois-voies-deux-gauches']]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'la circulation étant reportée sur la voie de gauche')))[0], ['neutralisation-droite'], 'la voie où l’on circule n’est pas fermée');
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE), mes('neutralisation', GAUCHE)))[0], ['neutralisation-droite', 'neutralisation-gauche']);
});
essai('deux voies fermées : deux biseaux, que l’acte le dise en une mesure ou en deux', () => {
  for (const l of [[mes('neutralisation', DROITE, 'et voie médiane')], [mes('neutralisation', DROITE), mes('neutralisation', MEDIANE)], [mes('neutralisation', DROITE, 'les deux voies de droite')]]) assert.deepEqual(lit(actes('A00', ...l)), [['trois-voies-deux-droites'], []]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', GAUCHE, 'et voie médiane'))), [['trois-voies-deux-gauches'], []]);
});
essai('bande d’arrêt d’urgence ; au même endroit qu’une voie fermée, variante ; flèches lumineuses, échangeur, chantier mobile', () => {
  assert.deepEqual(lit(actes('A00', mes('neutralisation', BAU))), [['neutralisation-bau'], []]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE), mes('neutralisation', BAU))), [['neutralisation-droite'], ['neutralisation-bau', 'trois-voies-droite']]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, '', { pr_de: '10+000', pr_a: '11+000' }), mes('neutralisation', BAU, '', { pr_de: '11+000', pr_a: '12+000' })))[0], ['neutralisation-droite', 'neutralisation-bau']);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', 'bande dérasée de gauche'))), [[], []]);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'par flèches lumineuses de rabattement')))[0], ['neutralisation-fleches']);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'entrée et sortie de l’échangeur n° 00 maintenues')))[0], ['droite-echangeur']);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', DROITE, 'par chantier mobile')))[0], ['mobile-voie']); assert.deepEqual(lit(actes('A00', mes('neutralisation', BAU, 'par chantier mobile')))[0], ['mobile-bau']);
  assert.deepEqual(lit(actes('A00', mes('neutralisation', GAUCHE, 'par chantier mobile')))[0], [], 'dessiné pour la voie de droite');
  assert.deepEqual(lit(actes('RD 00', mes('neutralisation', DROITE, 'par chantier mobile')))[0], ['mobile-voie-bidirectionnelle']);
});
essai('bretelles : la valeur choisie, ou la précision quand l’acte n’écrit qu’elle', () => {
  assert.deepEqual(lit(actes('A00', mes('bretelle', 'de sortie'))), [['bretelle-sortie'], []]); assert.deepEqual(lit(actes('A00', mes('bretelle', 'd’accès'))), [['bretelle-acces'], []]);
  assert.deepEqual(lit(actes('A00', mes('bretelle', 'd’entrée et de sortie'))), [['bretelle-sortie', 'bretelle-acces'], []]); assert.deepEqual(lit(actes('A00', mes('bretelle', 'de sortie', 'bretelle d’accès n° 00'))), [['bretelle-acces'], []]);
  assert.deepEqual(lit(actes('A00', mes('bretelle', 'de sortie', 'bretelle n° 00'))), [[], ['bretelle-sortie', 'bretelle-acces']]);
});
essai('coupure : sortie obligatoire sur voie rapide, route barrée sur une départementale ; passage d’un convoi : rien de proposé', () => {
  assert.deepEqual(lit(actes('A00', mes('coupure'))), [['coupure-sortie'], []]); assert.deepEqual(lit(actes('N000', mes('coupure'))), [['coupure-sortie'], ['rue-barree-deviation']]);
  assert.deepEqual(lit(actes('RD 00', mes('coupure'))), [['rue-barree-deviation'], ['coupure-sortie']]); assert.deepEqual(lit(actes('RD 00', mes('coupure', '', 'sauf riverains')))[0], ['rue-barree-riverains']);
  assert.deepEqual(lit({ ...actes('A00', mes('coupure')), cadre: 'convoi' }), [[], ['coupure-sortie']]); assert.deepEqual(lit(actes('A00', mes('sortie', 'par l’échangeur n° 00')))[0], ['coupure-sortie']);
});
essai('basculement, partiel si le texte le dit ; largeurs réduites et dévoiement, sauf si une voie est fermée', () => {
  assert.deepEqual(lit(actes('A00', mes('basculement'))), [['basculement'], ['basculement-partiel']]);
  for (const p of ['partiel', 'd’une voie', 'de la voie de gauche']) assert.deepEqual(lit(actes('A00', mes('basculement', '', p)))[0], ['basculement-partiel'], p);
  assert.deepEqual(lit(actes('A00', mes('largeur', '3,20 m'), mes('devoiement', 'vers la droite'))), [['devoiement'], []]);
  assert.deepEqual(lit(actes('A00', mes('devoiement', 'vers la droite'), mes('neutralisation', DROITE)))[0], ['neutralisation-droite']);
  assert.deepEqual(lit(actes('RD 00', mes('largeur', '2,80 m')))[0], ['empietement-leger', 'empietement-fort']);
});
essai('alternat selon son type ; voies fermées tour à tour ; carrefour', () => {
  const alt = (v, p = '') => lit(actes('RD 00', mes('alternat', v, p)))[0];
  assert.deepEqual(alt('par feux tricolores'), ['alternat-feux']); assert.deepEqual(alt('par piquets K10'), ['alternat-piquets']); assert.deepEqual(alt('par signaux manuels'), ['alternat-piquets']);
  assert.deepEqual(alt('de la voie de gauche et de la voie de droite', 'par panneaux B15 et C18'), ['alternat-panneaux']); assert.deepEqual(alt('par feux tricolores', 'ou par piquets K10'), ['alternat-piquets', 'alternat-feux']);
  assert.deepEqual(alt('par feux tricolores', 'au droit du carrefour'), ['alternat-carrefour', 'alternat-feux']); assert.deepEqual(alt('de la voie de gauche et de la voie de droite'), ['neutralisation-droite', 'neutralisation-gauche']);
});
essai('tonnage avec une déviation : poids lourds ; sans elle, variante ; une seule voie interdite aux poids lourds : rien', () => {
  const t = mes('tonnage', 19);
  assert.deepEqual(lit({ ...actes('RD 00', t), deviation: 'par la RN 000' }), [['deviation-poids-lourds'], []]); assert.deepEqual(lit({ ...actes('RD 00', t), deviation_carte: { voies: [{ cle: 'x' }] } })[0], ['deviation-poids-lourds']); assert.deepEqual(lit(actes('RD 00', t, mes('substitution', 'S00')))[0], ['deviation-poids-lourds']);
  assert.deepEqual(lit(actes('RD 00', t)), [[], ['deviation-poids-lourds']]); assert.deepEqual(lit({ ...actes('N000', mes('tonnage', 3.5, 'sur la voie de gauche')), deviation: 'x' }), [[], []]);
});
essai('routes bidirectionnelles : accotement, trois et quatre voies si le texte le dit', () => {
  const v = mes('vitesse', 50);
  assert.deepEqual(lit({ ...actes('RD 00', v), objet: 'le fauchage des accotements' })[0], ['accotement']); assert.deepEqual(lit({ ...actes('RD 00', v), objet: 'le fauchage des accotements par chantier mobile' })[0], ['mobile-accotement']); assert.deepEqual(lit({ ...actes('A00', v), objet: 'le fauchage des accotements' }), [[], []]);
  assert.deepEqual(lit(actes('RD 00', mes('neutralisation', DROITE, 'route bidirectionnelle à trois voies'))), [['trois-voies-laterale'], ['trois-voies-laterale-seule']]); assert.deepEqual(lit(actes('RD 00', mes('neutralisation', MEDIANE, 'route bidirectionnelle à trois voies')))[0], ['trois-voies-centrale']);
  assert.deepEqual(lit(actes('N000', mes('neutralisation', DROITE, 'route à quatre voies sans terre-plein')))[0], ['quatre-voies-laterale']);
});
essai('ordre du catalogue, sans doublon, jamais proposé et variante à la fois ; ni mesure ni séquence : rien', () => {
  for (const d of PF.MODELES_DISTRICT) {
    const ex = PF.saisieDistrict(d.id).exploitation, [p, v] = lit(ex);
    for (const l of [p, v]) assert.deepEqual(l, IDS.filter(x => l.includes(x)), d.id); assert.ok(!p.some(x => v.includes(x)), d.id); assert.deepEqual(ex.schemas_joints, [], `${d.id} : rien de coché d'office`);
  }
  for (const ex of [null, {}, { sequences: [] }, { sequences: [{}] }, actes('A00', mes('vitesse', 90), mes('fin'))]) assert.deepEqual(lit(ex), [[], []]);
});

// ============================================================================================================
titre('3. Vitesses et dépassement lus dans l’acte');
const opt = (id, ...sequences) => SR.optionsSchemaRoute(id, { sequences });
essai('vitesses de la séquence dans l’ordre écrit, jusqu’à la plus basse ; aucune : tableau vide', () => {
  const n = mes('neutralisation', DROITE);
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [mes('vitesse', 110), mes('vitesse', 90), n])), { vitesses: ['110', '90'], depassement: '' });
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [mes('vitesse', 90), mes('vitesse', 70), n, mes('vitesse', 110)])), { vitesses: ['90', '70'], depassement: '', apres: ['110'] }, 'la limite relevée après le chantier n’est pas la sienne');
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [n])), { vitesses: [], depassement: '' });
  for (const v of ['', 0, null, 'abc', 90.5]) assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [n, mes('vitesse', v)])).vitesses, [], String(v));
});
essai('dépassement : tous les véhicules l’emporte sur poids lourds', () => {
  const n = mes('neutralisation', DROITE);
  assert.equal(opt('neutralisation-droite', seq('A00', 'deux', [n, mes('depassement', 3.5)])).depassement, 'pl');
  assert.equal(opt('neutralisation-droite', seq('A00', 'deux', [n, mes('depassement', 3.5), mes('depassement_tous')])).depassement, 'tous');
});
essai('Basculement : la limite relevée entre les deux passages est gardée, et chaque valeur va à sa place', () => {
  const q = seq('A7', 'deux', [mes('vitesse', 110), mes('vitesse', 90), mes('vitesse', 70), mes('vitesse', 80), mes('basculement')]);
  assert.deepEqual(opt('basculement', q).vitesses, ['110', '90', '70', '80']);
  assert.deepEqual(opt('neutralisation-droite', q).vitesses, ['110', '90', '70']);
  const compte = (v, x) => (SR.svgSchemaRoute('basculement', { vitesses: v, depassement: '' }).match(new RegExp(`>${x}<`, 'g')) || []).length;
  assert.deepEqual([110, 90, 70, 80].map(x => compte(['110', '90', '70', '80'], x)), [2, 2, 2, 2]);     // un B14 par sens, ou par passage
  assert.deepEqual([90, 70, 80].map(x => compte(['90', '70'], x)), [2, 2, 0]);
  assert.deepEqual([90, 70, 80].map(x => compte(['90'], x)), [2, 0, 0]);
});
essai('entrée laissée ouverte : la limite écrite pour la bretelle va à la bretelle, pas à la route ; aucun autre schéma ne la prend', () => {
  const n = mes('neutralisation', DROITE, 'entrée et sortie de l’échangeur n° 00 maintenues'), q = p => seq('A00', 'deux', [mes('vitesse', 110), mes('vitesse', 90), mes('vitesse', 70, p), n]);
  for (const p of ['sur la bretelle d’entrée', 'bretelle d’accès n° 00', 'pour les bretelles', 'sur la voie d’insertion']) {
    assert.deepEqual(opt('droite-echangeur', q(p)), { vitesses: ['110', '90'], depassement: '', bretelle: '70' }, p); assert.deepEqual(opt('neutralisation-droite', q(p)), { vitesses: ['110', '90'], depassement: '' }, p);
  }
  for (const p of ['', 'y compris les bretelles', 'au droit du chantier']) assert.deepEqual(opt('droite-echangeur', q(p)), { vitesses: ['110', '90', '70'], depassement: '' }, p);
  assert.deepEqual(opt('droite-echangeur', seq('A00', 'deux', [n])), { vitesses: [], depassement: '' });
});
essai('plusieurs séquences : celle qui fait proposer le schéma ; à défaut la première qui a une vitesse, sur la même route', () => {
  const g = mes('neutralisation', GAUCHE), d = mes('neutralisation', DROITE), v = x => mes('vitesse', x);
  const deux = [seq('A00', 'pr-croissants', [d, v(90)]), seq('A00', 'pr-decroissants', [g, v(70), mes('depassement_tous')])];
  assert.deepEqual(opt('neutralisation-droite', ...deux), { vitesses: ['90'], depassement: '' }); assert.deepEqual(opt('neutralisation-gauche', ...deux), { vitesses: ['70'], depassement: 'tous' });
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [v(110)]), seq('A00', 'pr-croissants', [d])).vitesses, ['110'], 'limite générale de l’acte');
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'pr-decroissants', [v(70)]), seq('A00', 'pr-croissants', [d]), seq('A00', 'pr-croissants', [v(90)])).vitesses, ['90'], 'le même sens d’abord');
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'pr-decroissants', [v(70)]), seq('A00', 'pr-croissants', [d])).vitesses, ['70']);
  assert.deepEqual(opt('neutralisation-droite', seq('N000', 'deux', [v(50)]), seq('A00', 'deux', [d])).vitesses, [], 'pas celle d’une autre route');
  assert.deepEqual(opt('neutralisation-droite', seq('A00', 'deux', [d]), seq('A00', 'deux', [d, v(90)])).vitesses, ['90']);
  assert.deepEqual(opt('giratoire-entree', seq('RD 00', 'deux', [mes('coupure')]), seq('RD 01', 'deux', [v(50), mes('depassement', 3.5)])), { vitesses: ['50'], depassement: 'pl' }, 'choisi à la main');
  assert.deepEqual(SR.optionsSchemaRoute('neutralisation-droite', null), { vitesses: [], depassement: '' });
});

// ============================================================================================================
titre('4. Choix, anciens brouillons et projets');
essai('cocher, décocher : trois au plus pour un ajout, ordre du catalogue ; un acte qui en porte davantage se rouvre et se décoche', () => {
  let ex = { schemas_joints: [] };
  for (const id of ['basculement', 'neutralisation-droite', 'devoiement']) ex = { schemas_joints: SR.basculerSchemaRoute(ex, id, true) };
  assert.deepEqual(ex.schemas_joints, ['neutralisation-droite', 'basculement', 'devoiement']); assert.equal(SR.basculerSchemaRoute(ex, 'accotement', true), null, 'le quatrième est refusé'); assert.equal(SR.basculerSchemaRoute({}, 'inconnu', true), null);
  assert.deepEqual(SR.basculerSchemaRoute(ex, 'basculement', false), ['neutralisation-droite', 'devoiement']);
  const sept = { schemas_joints: SEPT.slice() };
  assert.deepEqual(SR.schemasRouteJoints(sept), SEPT); assert.equal(SR.basculerSchemaRoute(sept, 'devoiement', true), null); assert.deepEqual(SR.basculerSchemaRoute(sept, 'basculement', false), SEPT.slice(0, 6), 'décocher n’en retire qu’un');
  for (const l of [undefined, null, 'x', [null, 5, 'inconnu']]) assert.deepEqual(SR.schemasRouteJoints({ schemas_joints: l }), []);
});
const ANCIEN = () => saisie([seq('A00', 'pr-croissants', [mes('neutralisation', DROITE), mes('vitesse', 90)])], { schemas_joints: SEPT.slice() });
essai('ancien brouillon et ancien projet, avec les sept identifiants : rouverts sans perte, sept pages dans l’annexe', () => {
  const s = ANCIEN(), stock = { getItem: () => JSON.stringify(s) }, b = B.lireBrouillon(stock);
  assert.deepEqual(b.exploitation.schemas_joints, SEPT);
  const r = relire(enJSON(s)); assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie.exploitation.schemas_joints, SEPT); assert.deepEqual(r.saisie, clone(s));
  for (const x of [b, r.saisie]) { const k = A.contenuActe(construire(x)); assert.deepEqual(k.annexe_schemas.schemas.map(y => y.id), SEPT); assert.ok(k.annexe_schemas.schemas.every(y => y.svg.startsWith('<svg'))); }
  assert.ok(!controler(s).some(c => c.niveau === 'bloquant' && /sch[ée]ma/i.test(c.message)));
});
essai('projet : schéma inconnu, en double, plus de sept ou autre forme refusés ; un schéma nouveau est accepté', () => {
  const avec = l => { const j = JSON.parse(enJSON(ANCIEN())); j.saisie.exploitation.schemas_joints = l; return relire(JSON.stringify(j)); };
  for (const l of [['inconnu'], ['basculement', 'basculement'], [...SEPT, 'devoiement'], 'basculement', [5], ['trottoir-protege'], ['sens-unique-voie']]) assert.equal(avec(l).ok, false, JSON.stringify(l));
  for (const id of IDS) assert.ok(avec([id]).ok, id);
});

// ============================================================================================================
titre('5. Acte et version modifiable');
const PLAN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="1" height="1"/></svg>';
const BASE = [seq('A00', 'pr-croissants', [mes('neutralisation', DROITE), mes('vitesse', 110), mes('vitesse', 90), mes('depassement', 3.5)]), seq('A00', 'pr-decroissants', [mes('neutralisation', GAUCHE), mes('vitesse', 70)])];
essai('annexe : une page par schéma, après les plans qui ne changent pas ; légende, titres, dessins de l’acte', () => {
  const deux = ['neutralisation-droite', 'neutralisation-gauche'], a = construire(saisie(BASE, { schemas_joints: deux })), sans = construire(saisie(BASE)), plans = { planEtat: PLAN, planDeviation: PLAN };
  const k = A.contenuActe(a, plans), k0 = A.contenuActe(sans, plans), h = A.rendreActe(a, plans);
  assert.deepEqual(k.annexe, k0.annexe); assert.equal(k.annexe_schemas.titre, 'Annexe : schémas de signalisation'); assert.ok(!('annexe_schemas' in k0));
  assert.deepEqual(k.annexe_schemas.schemas.map(x => x.titre), deux.map((id, i) => `Schéma ${i + 1} : ${SR.schemaRoute(id).titre}`));
  assert.equal(k.annexe_schemas.schemas[0].svg, SR.svgSchemaRoute(deux[0], { vitesses: ['110', '90'], depassement: 'pl' })); assert.equal(k.annexe_schemas.schemas[1].svg, SR.svgSchemaRoute(deux[1], { vitesses: ['70'], depassement: '' }));
  for (const mot of [/InfraCarto/, /instruction interministérielle/, /huitième partie/, /sans échelle/, /à adapter au site par le service/]) assert.match(k.annexe_schemas.legende, mot);
  assert.equal((h.match(/<figure class="acte-schema pleine">/g) || []).length, 2); assert.equal((h.match(/<figure class="acte-schema">/g) || []).length, 2); assert.equal((h.match(/<section class="acte-annexe acte-schemas">/g) || []).length, 1);
  assert.ok(h.lastIndexOf('acte-schema pleine') < h.indexOf('acte-annexe acte-schemas'), 'les plans d’abord');
  assert.match(construire(saisie(BASE, { schemas_joints: deux })).articles.find(x => x.intitule === 'Signalisation').texte, /aux schémas de principe annexés au présent arrêté/);
  const un = A.contenuActe(construire(saisie(BASE, { schemas_joints: [deux[0]], schemas: 'CF 00' }))); assert.equal(un.annexe, null); assert.equal(un.annexe_schemas.titre, 'Annexe : schéma de signalisation'); assert.match(un.annexe_schemas.legende, /^Schéma de principe dessiné .*\(CF 00\) : joints par le service\.$/);
});
essai('sans schéma joint, l’acte ne dépend pas du catalogue : ni options, ni annexe de plus', () => {
  for (const d of PF.MODELES_DISTRICT) for (const plans of [{}, { planEtat: PLAN }]) {
    const s = PF.saisieDistrict(d.id), avant = clone(s); delete avant.exploitation.schemas_joints;
    const rendu = x => A.rendreActe(construire(x), plans) + D.documentXML(construire(x), plans);
    assert.equal(rendu(s), rendu(avant), d.id); assert.ok(!('options_schemas' in construire(s)) && !('annexe_schemas' in A.contenuActe(construire(s), plans)), d.id); assert.ok(!/acte-schemas/.test(rendu(s)));
  }
});
essai('.docx : plans pleine largeur puis un schéma de 12 × 20 cm par page, même texte que l’acte ; une image manque : aucune, mention et titres', () => {
  const a = construire(saisie(BASE, { schemas_joints: ['neutralisation-droite', 'neutralisation-gauche', 'devoiement'] })), png = petitPNG(), plan = { png, largeur: 1280, hauteur: 800 }, img = { png, largeur: 1000, hauteur: 1667 };
  const o = { planEtat: PLAN, planDeviation: PLAN, date: DATE_DOCX }, schemas = [plan, plan, img, img, img], partie = (z, n) => new TextDecoder().decode(z.get(n));
  const z = lireZip(D.docxDeLActe(a, { ...o, schemas })), doc = partie(z, 'word/document.xml'); xmlBienForme(doc);
  assert.deepEqual([...z.keys()].filter(n => n.startsWith('word/media/')), [1, 2, 3, 4, 5].map(i => `word/media/schema-${i}.png`)); assert.deepEqual([...doc.matchAll(/r:embed="(\w+)"/g)].map(m => m[1]), [1, 2, 3, 4, 5].map(i => `rIdSchema${i}`));
  const ids = [...doc.matchAll(/<wp:docPr id="(\d+)"/g)].map(m => m[1]); assert.equal(new Set(ids).size, 5);
  const t = [...doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map(m => [m[1] / 360000, m[2] / 360000]); assert.ok(t.slice(0, 2).every(x => x[0] > 17)); assert.ok(t.slice(2).every(x => Math.abs(x[0] - 12) < 0.01 && x[1] === 20), JSON.stringify(t));
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, o))));
  for (const manque of [null, schemas.slice(0, 4), [plan, null, img, img, img]]) {
    const z2 = lireZip(D.docxDeLActe(a, { ...o, schemas: manque })), d2 = partie(z2, 'word/document.xml'); xmlBienForme(d2); assert.ok(!/<w:drawing>/.test(d2)); assert.match(d2, /Schémas de principe joints au présent arrêté \(3\), images non insérées/); assert.match(d2, /Plans de situation et de la déviation joints/);
    assert.deepEqual(morceaux(texteDocument(d2)), morceaux(A.lignesActe(A.contenuActe(a, o), { image: false })));
  }
});

// ============================================================================================================
titre('6. Contrôles');
const vus = (s, id) => controler(s).filter(c => c.id === id || c.id.startsWith(`${id}-`));
essai('schémas proposés, rien de joint ni cité : une information à l’étape 5 ; elle part dès qu’un schéma est joint', () => {
  const [c] = vus(saisie(BASE), 'etat-schemas'); assert.equal(c.niveau, 'information'); assert.equal(c.etape, 5); for (const id of ['neutralisation-droite', 'neutralisation-gauche']) assert.ok(c.message.includes(`« ${SR.schemaRoute(id).titre} »`)); assert.ok(!c.message.includes(SR.schemaRoute('trois-voies-droite').titre), 'pas les variantes');
  assert.equal(vus(saisie(BASE, { schemas_joints: ['devoiement'] }), 'etat-schemas').length, 0); assert.equal(vus(saisie(BASE, { schemas: 'CF 00' }), 'etat-schemas').length, 0); assert.equal(vus(saisie(BASE, {}, { type: 'permanent' }), 'etat-schemas').length, 0);
});
const contredit = (id, ex) => SR.schemaRouteInadapte(id, ex);
essai('schéma joint qui contredit l’acte : « à vérifier », avec ce que l’acte prévoit', () => {
  const s = saisie([BASE[0]], { schemas_joints: ['neutralisation-gauche'] }), [c] = vus(s, 'schema-inadapte'); assert.equal(c.niveau, 'à vérifier'); assert.equal(c.etape, 5);
  assert.equal(c.message, `Le schéma joint « ${SR.schemaRoute('neutralisation-gauche').titre} » ne semble pas aller avec cet arrêté, qui ferme la voie de droite. Vérifiez-le, ou décochez-le.`);
  const droite = actes('A00', mes('neutralisation', DROITE)), alt = v => actes('RD 00', mes('alternat', v));
  assert.equal(contredit('trois-voies-deux-droites', droite), 'ferme la voie de droite'); assert.equal(contredit('neutralisation-droite', actes('A00', mes('neutralisation', DROITE, 'et voie médiane'))), 'ferme les deux voies de droite'); assert.equal(contredit('neutralisation-bau', droite), 'ferme la voie de droite');
  assert.equal(contredit('alternat-piquets', alt('par feux tricolores')), 'prévoit une circulation alternée par feux'); assert.equal(contredit('alternat-feux', alt('par piquets K10')), 'prévoit une circulation alternée par piquets'); assert.equal(contredit('alternat-feux', droite), 'ne prévoit pas de circulation alternée');
  assert.equal(contredit('bretelle-sortie', actes('A00', mes('bretelle', 'd’accès'))), 'ferme une bretelle d’accès'); assert.equal(contredit('basculement', actes('A00', mes('basculement', '', 'partiel'))), 'prévoit un basculement partiel'); assert.equal(contredit('basculement', droite), 'ne prévoit pas de basculement');
  assert.equal(contredit('coupure-sortie', droite), 'ne coupe pas la circulation'); assert.equal(contredit('deviation-poids-lourds', droite), 'ne prévoit pas d’interdiction aux poids lourds');
});
essai('jamais signalé : un schéma proposé ou en variante, un acte sans mesure ou en texte libre, une voie fermée avant un basculement', () => {
  const cas = [...PF.MODELES_DISTRICT.map(d => PF.saisieDistrict(d.id).exploitation), actes('A00', mes('neutralisation', DROITE)), actes('RD 00', mes('alternat', 'par feux tricolores')), actes('A00', mes('bretelle', 'de sortie', 'bretelle n° 00'))];
  for (const ex of cas) for (const id of lit(ex).flat()) assert.equal(contredit(id, ex), '', id);
  for (const id of IDS) { assert.equal(contredit(id, { sequences: [] }), '', id); assert.equal(contredit(id, actes('A00', mes('neutralisation', DROITE), mes('libre', '', 'la voie de gauche est fermée la nuit'))), '', id); }
  assert.equal(contredit('neutralisation-gauche', actes('A00', mes('basculement'), mes('neutralisation', DROITE))), ''); assert.equal(contredit('giratoire-entree', actes('RD 00', mes('coupure'))), '');
});
essai('basculement sans limite de 70 au plus : « à vérifier » avec l’article, sans rien imposer ; rien si une limite suffit', () => {
  const id = 'etat-basculement-vitesse', b = (...m) => vus(saisie([seq('A00', 'pr-croissants', [...m, mes('basculement')])]), id), v = (x, p) => mes('vitesse', x, p);
  for (const l of [[], [v(110), v(90)], [v(90), v(80)], [v(90), v(70, 'sur la bretelle d’entrée')]]) { const c = b(...l); assert.equal(c.length, 1); assert.equal(c[0].niveau, 'à vérifier'); assert.equal(c[0].etape, 4); assert.match(c[0].message, /^Séquence 1 : basculement .*70 km\/h au plus .*art\. 126 A/); }
  assert.equal(vus(saisie([seq('A00', 'pr-croissants', [v(90), mes('basculement', '', 'partiel')])]), id).length, 1, 'partiel');
  for (const l of [[v(110), v(90), v(70)], [v(90), v(50), v(80)], [v(90), mes('libre', '', 'la vitesse est limitée à 70 km/h au point de basculement')]]) assert.equal(b(...l).length, 0);
  assert.equal(vus(saisie([seq('A00', 'pr-croissants', [v(110)]), seq('A00', 'pr-croissants', [mes('basculement')]), seq('A00', 'pr-croissants', [v(70)])]), id).length, 0, 'fixée par une autre séquence du même sens');
  assert.equal(vus(saisie([seq('A00', 'pr-croissants', [mes('basculement')]), seq('A00', 'pr-decroissants', [v(70)])]), id).length, 1, 'l’autre sens ne passe pas d’une chaussée à l’autre');
  assert.equal(vus(saisie(BASE), id).length, 0); assert.equal(vus(saisie([seq('A00', 'deux', [mes('basculement')])], {}, { type: 'permanent' }), id).length, 0);
  for (const d of PF.MODELES_DISTRICT) assert.deepEqual(SR.basculementsSansLimite(PF.saisieDistrict(d.id).exploitation), [], d.id);
});
essai('schéma « entrée ouverte » joint sans limite sur la bretelle : « à vérifier » ; rien si l’acte la fixe, ou s’il ne limite aucune vitesse', () => {
  const id = 'schema-bretelle-vitesse', n = mes('neutralisation', DROITE), c = (l, joints = ['droite-echangeur']) => vus(saisie([seq('A00', 'deux', [...l, n])], { schemas_joints: joints }), id);
  const [x] = c([mes('vitesse', 90)]); assert.equal(x.niveau, 'à vérifier'); assert.match(x.message, /limite sur la bretelle d’entrée : à fixer ou à retirer du schéma/); assert.match(x.message, /art\. 130 D/); assert.ok(phrase('droite-echangeur', opt('droite-echangeur', seq('A00', 'deux', [mes('vitesse', 90), n]))).includes('…'), 'le dessin garde « … »');
  assert.equal(c([mes('vitesse', 90), mes('vitesse', 50, 'sur la bretelle d’entrée')]).length, 0); assert.equal(c([]).length, 0); assert.equal(c([mes('vitesse', 90)], ['neutralisation-droite']).length, 0);
});
essai('jamais un blocage : aucun schéma joint n’ajoute de point bloquant', () => {
  const bloquants = s => controler(s).filter(c => c.niveau === 'bloquant').map(c => c.id), avant = bloquants(saisie(BASE));
  for (const id of IDS) assert.deepEqual(bloquants(saisie(BASE, { schemas_joints: [id] })), avant, id);
});

// ============================================================================================================
titre('7. Bloc partagé, page, anciens dessins');
// Page factice : de quoi remplir le bloc et toucher une case, sans navigateur
function bloc(joints, d = {}) {
  const ecoutes = {}, etat = { joints }, zone = { innerHTML: '', contains: () => true, message: { textContent: '' }, querySelector: q => (q === '.schemas-message' ? zone.message : null) };
  const parent = { querySelector: () => zone, addEventListener: (t, f) => { ecoutes[t] = f; } }, ex = { ...actes('A00', mes('neutralisation', DROITE)), schemas_joints: joints };
  const b = BL.blocSchemas(parent, '#x', { familles: SR.FAMILLES_SCHEMAS_ROUTES, svg: id => SR.svgSchemaRoute(id, SR.optionsSchemaRoute(id, ex)), cle: () => '', etat: () => ({ ...SR.propositionsRoute(ex), joints: ex.schemas_joints }),
    basculer: (id, coche) => { const l = SR.basculerSchemaRoute(ex, id, coche); if (!l) return false; ex.schemas_joints = l; return true; }, ...d });
  const toucher = (id, checked) => { const t = { dataset: { schema: id }, checked, refus: '', closest: () => ({ insertAdjacentHTML: (_, h) => { t.refus = h; } }) }; ecoutes.input({ target: t }); return t; };
  return { b, zone, ex, etat, toucher };
}
essai('bloc : proposé, variante et joints en vue, badges ; les autres par famille, dessinés à l’ouverture ; rien de coché d’office', () => {
  const { b, zone } = bloc([]); b.rendre(true); const h = zone.innerHTML, avant = h.slice(0, h.indexOf('<h4>'));
  xmlBienForme(`<div>${h.replace(/<input ([^>]*?)(?: checked)? ?>/g, '<input $1/>').replace(/ open>/g, '>').replace(/ >/g, '>')}</div>`);
  assert.deepEqual([...avant.matchAll(/data-schema="([\w-]+)"/g)].map(m => m[1]), ['neutralisation-droite', 'trois-voies-droite']); assert.match(avant, /<span class="marque-schema">· proposé<\/span>/); assert.match(avant, /<span class="marque-schema">· variante<\/span>/); assert.ok(!/checked/.test(h));
  assert.equal((h.match(/<details class="schemas-famille"/g) || []).length, 5); assert.equal((h.match(/<svg/g) || []).length, 2, 'les familles repliées ne sont pas dessinées');
  assert.ok(SR.FAMILLES_SCHEMAS_ROUTES.every(f => h.includes(f.titre)));
});
essai('bloc : au quatrième schéma, refus sous la case ; un acte qui en porte sept les garde et le dit', () => {
  const { b, zone, ex, toucher } = bloc([]); b.rendre(true);
  for (const id of ['neutralisation-droite', 'devoiement', 'basculement']) assert.equal(toucher(id, true).refus, ''); assert.equal(zone.message.textContent, '3 schémas joints à l’arrêté.');
  const t = toucher('accotement', true); assert.equal(t.checked, false); assert.match(t.refus, /role="alert">Trois schémas au plus par arrêté : décochez-en un pour choisir celui-ci\./); assert.equal(ex.schemas_joints.length, 3);
  const sept = bloc(SEPT.slice()); sept.b.rendre(true); assert.equal((sept.zone.innerHTML.match(/ checked>/g) || []).length, 7); assert.match(sept.zone.innerHTML, /7 schémas joints à l’arrêté : tous sont gardés\./); assert.match(sept.toucher('devoiement', true).refus, /décochez-en 5 pour/); assert.deepEqual(sept.ex.schemas_joints, SEPT);
  sept.toucher('basculement', false); assert.equal(sept.ex.schemas_joints.length, 6);
});
essai('page : modules préchargés entre marqueurs ; étape 5 et étape 4 passent par le même bloc', () => {
  const page = lire('index.html'), app = lire('js/app.mjs'), b = /<!-- schemas-routes -->([\s\S]*?)<!-- \/schemas-routes -->/.exec(page)[1];
  for (const f of ['bloc-schemas', 'schemas-routes', 'dessin-routes', 'schemas-separees-voies', 'schemas-separees-fermetures', 'schemas-bidirectionnelles']) assert.ok(b.includes(`<link rel="modulepreload" href="js/${f}.mjs">`), f);
  assert.equal((app.match(/= blocSchemas\(/g) || []).length, 2); assert.match(app, /SR\.svgSchemaRoute\(id, SR\.optionsSchemaRoute\(id, S\.exploitation\)\)/); assert.match(app, /id="schemas-route-choix"/); assert.match(app, /BLOC_ROUTE\.rendre\(true\)/);
  assert.match(app, /cle: id => JSON\.stringify\(SR\.optionsSchemaRoute\(id, S\.exploitation\)\)/, 'tout ce qui change le dessin le fait redessiner');
});
essai('anciens dessins retirés : schemas.mjs ne garde que les outils pris par dessin-chantier.mjs ; droits rappelés', () => {
  const src = lire('js/schemas.mjs'); assert.ok(!/SCHEMAS\b|dessin:|neutralisation|basculement/.test(src.replace(/^\s*\/\/.*$/gm, '')));
  for (const f of readdirSync(path.join(MODULE, 'js')).filter(x => x.endsWith('.mjs') && x !== 'dessin-chantier.mjs')) assert.ok(!/from '\.\/schemas\.mjs'/.test(lire(`js/${f}`)), f);
  for (const f of ['schemas', 'schemas-separees-voies', 'schemas-separees-fermetures', 'schemas-bidirectionnelles']) { assert.ok(existsSync(path.join(MODULE, 'js', `${f}.mjs`))); assert.match(lire(`js/${f}.mjs`), /DESSINÉS ICI/, f); }
  assert.match(lire('js/schemas-routes.mjs'), /DROITS/);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s).`);
process.exit(echecs ? 1 : 0);
