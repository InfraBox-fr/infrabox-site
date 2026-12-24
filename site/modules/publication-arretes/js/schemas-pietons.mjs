// Schémas de principe des communes, famille « piétons, vélos, stationnement » (23/12/2026) : quatre dessins InfraCarto,
// tracés ici avec la boîte à outils (dessin-chantier.mjs). Pur : des chaînes SVG, sans DOM ni réseau, sans identifiant.
// Flèches blanches : véhicules ; pointillés : piétons ou cyclistes. La circulation principale monte ; le chantier est
// toujours du côté droit. Distances : d, ou s quand un seul panneau annonce (voir le pied) ; étoile : facultatif.
// Règles : IISR, 8e partie, art. 124 (AK5 d'abord ; biseau de cônes avec B21a ; K2 « fin de chantier »), 122 (marquage
// provisoire jaune), 132 C (piétons, cyclistes ; 1,40 m). Les dessins 1 à 3 reçoivent la vitesse et l'interdiction de
// dépasser de l'arrêté : B14 et B3 (B3a) s'il les fixe, B31 dès qu'il y a l'un ou l'autre ; rien sinon. Le B3 se pose à côté
// de l'AK3 ; sans AK3, à son propre rang, entre l'AK5 et le B14.
import { t, mat, pictos, PANNEAUX, panneauDepassement, rue, poser, panonceau, k8, k5c, cones, barriere, zone, garde, passage, trajet, circule, distance } from './dessin-chantier.mjs';
import { k16 } from './dessin-routes.mjs';
import { compte, finDeChantier, noter, selon } from './releve.mjs';

const ROUGE = '#dc2626', JAUNE = '#facc15', NOIR = '#111', BLANC = '#fff', CLAIR = '#dcfce7';
const code = (x, y, txt) => t(x, y, txt, { taille: 9 });
const lignes = (x, y, textes) => textes.map((txt, i) => code(x, y + 11 * i, txt)).join('');
const rappel = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#334155" stroke-width=".8"/>`;
const pointilles = (points, couleur = BLANC, motif = '12 12') => `<path d="M${points.map(q => q.join(' ')).join(' L')}" stroke="${couleur}" stroke-width="2" fill="none" stroke-dasharray="${motif}"/>`;

// Vitesse de l'arrêté, en chiffres ; '' : pas de limitation ; absente : 30
const vitesse = o => String(o?.vitesse ?? '30').replace(/\D/g, '');
// Chaîne de distances « d » d'un panneau au suivant, jusqu'au début du chantier
const chaine = (ys, x) => ys.slice(1).map((y, i) => distance(ys[i], y, 'd', x)).join('');

// Deux panneaux au même rang, côte à côte, chacun sur son mât (x1 et x2) ; leur code s'écrit à droite du mât
const paire = (y, x1, x2, un, deux, { oppose = false } = {}) => [[x1, un, ''], [x2, deux, oppose ? ' ↓' : '']].map(([x, [c, nom = c], fleche]) => selon(nom + (oppose ? ' ↓' : ''), () => PANNEAUX[c](x, y)) + code(x + 4, y + 24, nom + fleche)).join('');
const AK3 = ['AK3', 'AK3*'];
const rangAK3 = (y, x, b3, x1, x2, o) => (b3 ? paire(y, x1, x2, AK3, b3, o) : poser([[y, ...AK3]], x, o));

// --- Signes absents de la boîte à outils, dans le même style ---------------------------------------------------------
// B9a : accès interdit aux piétons (disque blanc à couronne rouge, silhouette noire, sans barre)
const b9a = compte('B9a', (x, y) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="${BLANC}" stroke="${ROUGE}" stroke-width="3.5"/>${pictos.pieton(x, y, NOIR, .95)}`);
// KC1 sur deux lignes (information, fond jaune)
const kc1 = compte('KC1', (x, y, l1, l2) => `${mat(x, y + 5)}<rect x="${x - 38}" y="${y - 14}" width="76" height="28" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>${t(x, y - 2, l1, { taille: 8, ancre: 'middle', gras: true })}${t(x, y + 9, l2, { taille: 8, ancre: 'middle', gras: true })}`, (x, y, l1, l2) => ({ valeur: `${l1} ${l2}` }));
// Rampe d'accès entre trottoir et chaussée (plan incliné vu du dessus)
const rampe = (x1, x2, y, h = 20) => noter('rampe') || `<rect x="${x1}" y="${y - h / 2}" width="${x2 - x1}" height="${h}" fill="${BLANC}" stroke="${NOIR}" stroke-width="1"/>${[1, 2, 3].map(i => `<line x1="${x1 + (x2 - x1) * i / 4}" y1="${y - h / 2}" x2="${x1 + (x2 - x1) * i / 4}" y2="${y + h / 2}" stroke="${NOIR}" stroke-width=".6"/>`).join('')}`;
// Bande d'éveil : plots podotactiles au bord du trottoir, devant la traversée
const eveil = (x, y, h = 20) => `<rect x="${x}" y="${y - h / 2}" width="8" height="${h}" fill="${BLANC}" stroke="${NOIR}" stroke-width=".8"/>${[-7.5, -2.5, 2.5, 7.5].flatMap(d => [2.4, 5.6].map(e => `<circle cx="${x + e}" cy="${y + d}" r="1" fill="${NOIR}"/>`)).join('')}`;
const passageProvisoire = (x1, x2, y) => passage(x1, x2, y, { provisoire: true }).replaceAll('/>', ` stroke="${NOIR}" stroke-width=".8"/>`);
// Panonceaux M8a (flèche vers le haut : l'interdiction commence) et M8b (vers le bas : elle finit), sous celui des dates
const panonceauFleche = (x, y, sens) => noter(sens === 'haut' ? 'M8a' : 'M8b', { facultatif: true }) || `<rect x="${x - 9}" y="${y}" width="18" height="14" rx="1.5" fill="${BLANC}" stroke="${NOIR}" stroke-width=".8"/>${(sens === 'haut' ? pictos.haut : pictos.bas)(x, y + 7, NOIR, 4.5, 1.6)}`;
// Véhicule en stationnement, vu du dessus
const voiture = (x, y) => `<rect x="${x - 9}" y="${y - 17}" width="18" height="34" rx="5" fill="#475569"/><rect x="${x - 6.5}" y="${y - 9}" width="13" height="6" rx="1.5" fill="#e2e8f0"/><rect x="${x - 6.5}" y="${y + 7}" width="13" height="4" rx="1.5" fill="#e2e8f0"/>`;

// 1. Trottoir pris par le chantier : couloir piéton sur la chaussée, de niveau avec le trottoir, fermé côté circulation
// et côté travaux (art. 132 C 3)
function trottoirProtege(o) {
  const v = vitesse(o), b3 = panneauDepassement(o), r = rue({ axe: 'aucun' });               // chaussée 118 à 214, trottoir droit 214 à 240
  // chantier, biseaux compris, de y1 (en haut) à y2 (en bas) ; couloir de c1 à c2
  const [y1, y2] = v || b3 ? [149, 413] : [120, 430], c1 = y1 + 45, c2 = y2 - 58, m = (c1 + c2) / 2;
  let s = r.svg + pointilles([[r.xm, 570], [r.xm, y2 + 4]]) + pointilles([[r.xm, y1 - 4], [r.xm, 0]]);
  // couloir : fond clair, sans bordure à franchir aux deux entrées, barrières des deux côtés et aux deux bouts
  s += `<path d="M190 ${c1} H240 V${c1 + 27} H213 V${c2 - 27} H240 V${c2} H190 Z" fill="${CLAIR}"/>`;
  s += zone(216, c1 + 46, 239, c2 - 43) + barriere(215, 240, c1 + 36) + barriere(215, 240, c2 - 33);
  s += garde(189, c1, 189, c2) + garde(189, c2, 215, c2) + garde(189, c1, 215, c1) + garde(213, c1 + 32, 213, c2 - 29);
  s += k5c(183, c1 + 1, c2 + 4) + k8(186, 213, y2 - 46, -1) + finDeChantier(() => barriere(186, 213, y1 + 36)) + cones(211, y2, 185, y2 - 32, 4) + cones(185, y1 + 26, 211, y1, 3);
  s += trajet([[227, 556], [227, c2 - 13], [201, c2 - 13], [201, m + 20]], 'pietons') + pictos.pieton(201, m + 1, NOIR, 1.3) + trajet([[201, m - 17], [201, c1 + 14], [227, c1 + 14], [227, 40]], 'pietons');
  s += circule(190, 510) + circule(167, m) + circule(190, 60) + circule(134, m, 'bas') + circule(142, 60, 'bas') + circule(142, 510, 'bas');
  // panneaux : sens du chantier à droite, sens opposé à gauche (la chaussée est rétrécie pour les deux)
  const ys = v ? [542, 499, 456, y2] : [540, 485, y2], yo = v ? [20, 63, 106, y1] : [24, 72, y1], b31 = v || b3;
  s += poser([[ys[0], 'AK5'], [y2, 'B21a2'], ...(v ? [[ys[2], 'B14', 'B14', v]] : []), ...(b31 ? [[y1 - 64, 'B31']] : [])]) + rangAK3(ys[1], 292, b3, 264, 304) + rappel(216, y2, 277, y2) + chaine(ys, 344);
  s += poser([[yo[0], 'AK5'], ...(v ? [[yo[2], 'B14', 'B14', v]] : []), ...(b31 ? [[y2 + 64, 'B31']] : [])], 40, { oppose: true }) + rangAK3(yo[1], 40, b3, 34, 70, { oppose: true }) + chaine(yo, b3 ? 8 : 12);
  if (b31) s += distance(y1 - 64, y1, 'f', 344) + distance(y2, y2 + 64, 'f', b3 ? 8 : 12);
  s += rappel(250, y2 - 21, 199, y2 - 18) + code(252, y2 - 18, 'biseau K5a') + rappel(250, y2 - 46, 214, y2 - 46) + code(252, y2 - 43, 'K8');
  s += rappel(250, c2 - 33, 241, c2 - 33) + code(252, c2 - 30, 'K2') + rappel(250, c2 - 13, 236, c2 - 13) + lignes(252, c2 - 11, ['de niveau avec', 'le trottoir']);
  s += rappel(250, c1 + 14, 236, c1 + 14) + lignes(252, c1 + 15, ['de niveau avec', 'le trottoir']) + rappel(250, c1 + 36, 241, c1 + 37) + code(252, c1 + 41, 'K2');
  s += rappel(250, m + 1, 232, m + 1) + code(252, m + 4, 'zone de travaux') + rappel(250, y1 + 34, 214, y1 + 36) + code(252, y1 + 37, 'K2 fin de chantier');
  s += code(4, m + 28, 'couloir piéton,') + t(4, m + 39, '1,40 m au moins,', { taille: 9, gras: true }) + lignes(4, m + 50, ['entre barrières', 'stables, balises', 'K5c côté', 'circulation']) + rappel(68, m + 25, 187, m + 40);
  return s;
}

// 2. Trottoir fermé : les piétons traversent, longent le trottoir d'en face et retraversent
function trottoirEnFace(o) {
  const v = vitesse(o), b3 = panneauDepassement(o), r = rue();
  // yp : passage provisoire ; ye : passage existant, remonté quand trois panneaux annoncent le chantier ; annonces des deux sens
  const approche = [['AK5'], ...(b3 ? [b3] : []), ...(v ? [['B14', 'B14', v]] : [])], n = approche.length;
  const yp = n > 1 ? 172 : 128, ye = n > 2 ? 392 : 432, m = (yp + ye) / 2, yk = n > 1 ? ye + 20 : 468;      // yk : KC1 du sens principal
  const ys = [[], [534], [542, 500], [542, 501, 460]][n], yo = [[], [34], [26, 72], [20, 61, 102]][n], rangs = l => approche.map((p, i) => [l[i], ...p]);
  let s = r.svg + passage(r.xg, r.xd, ye) + passageProvisoire(r.xg + 12, r.xd - 12, yp);
  s += rampe(r.xg + 1, r.xg + 12, yp) + rampe(r.xd - 12, r.xd - 1, yp) + eveil(r.xg - 10, yp) + eveil(r.xd + 2, yp);
  s += zone(216, yp + 79, 239, ye - 82) + garde(211, yp + 72, 211, ye - 75) + garde(211, yp + 72, 240, yp + 72) + garde(211, ye - 75, 240, ye - 75);
  s += barriere(215, 240, ye - 24) + barriere(215, 240, yp + 32);
  s += trajet([[227, 556], [227, ye], [105, ye], [105, m + 20]], 'pietons') + pictos.pieton(105, m + 1, NOIR, 1.3) + trajet([[105, m - 18], [105, yp], [227, yp], [227, 24]], 'pietons');
  s += circule(142, m, 'bas') + circule(190, m);
  s += poser([...rangs(ys), [yp - 28, 'C20a', 'C20a*'], ...(n > 1 ? [[30, 'B31']] : [])]);
  s += poser([...rangs(yo), [yp - 26, 'C20a', 'C20a*'], ...(n > 1 ? [[ye + 76, 'B31']] : [])], 40, { oppose: true });
  s += selon('KC1*', () => kc1(296, yk, 'PIÉTONS', 'PASSEZ EN FACE')) + code(302, yk + 27, 'KC1*') + selon('B9a*', () => b9a(292, ye - 40)) + code(309, ye - 36, 'B9a*');
  s += selon('KC1* ↓', () => kc1(296, yp - 78, 'PIÉTONS', 'PASSEZ EN FACE')) + code(302, yp - 51, 'KC1* ↓') + selon('B9a* ↓', () => b9a(292, yp + 16)) + code(309, yp + 20, 'B9a* ↓');
  s += rappel(240, ye - 24, 291, ye - 24) + code(252, ye - 28, 'K2') + rappel(240, yp + 32, 291, yp + 32) + code(252, yp + 28, 'K2');
  s += n > 1 ? chaine([...ys, ye + 11], 344) + chaine([...yo, yp - 11], 12) + distance(yp - 11, 30, 'f', 344) + distance(ye + 11, ye + 76, 'f', 12) : distance(ys[0], ye + 11, 's', 344) + distance(yo[0], yp - 11, 's', 12);
  s += rappel(250, m - 3, 232, m - 3) + code(252, m, 'zone de travaux') + rappel(250, ye - 94, 213, ye - 94) + code(252, ye - 91, 'barrières');
  s += lignes(4, yp + 26, ['passage provisoire', 'jaune, avec rampes ;', 'bandes d’éveil aux', 'deux bouts']) + rappel(83, yp + 22, 129, yp + 9) + code(4, ye - 14, 'passage existant') + rappel(74, ye - 17, 122, ye - 6);
  s += lignes(4, m + 6, ['cheminement', 'continu sur le', 'trottoir d’en face']) + rappel(60, m + 2, 98, m + 2);
  return s;
}

// 3. Bande cyclable neutralisée : bande provisoire prise sur la voie, si la place existe, séparée des véhicules (art. 132 C 4.2,
// qui admet aussi le marquage seul)
function bandeCyclable(o) {
  const v = vitesse(o), b3 = panneauDepassement(o), b31 = v || b3, r = rue({ x0: 100, n: 3, axe: 'aucun' });   // chaussée 100 à 244 : 54 + 64 + bande cyclable de 26
  const y1 = 138, y2 = b31 ? 413 : 430, m = (200 + y2 - 74) / 2;    // chantier, biseaux compris, de y1 (en haut) à y2 (en bas)
  let s = r.svg + pointilles([[154, 570], [154, 0]]) + pointilles([[218, 570], [218, y2 + 10]], BLANC, '7 5') + pointilles([[218, 100], [218, 0]], BLANC, '7 5');
  s += zone(222, 200, 243, y2 - 74) + k5c(219, 186, y2 - 52) + k8(222, 244, y2 - 44, -1) + finDeChantier(() => barriere(222, 244, 186)) + cones(241, y2, 222, y2 - 32, 3) + cones(222, y1 + 36, 241, y1, 3);
  s += k16([[218, y2 + 10], [193, y2 - 32], [193, 144], [218, 100]]);
  s += pictos.velo(231, 540, BLANC, 1.1) + trajet([[231, 522], [231, y2 + 18], [206, y2 - 30], [206, m + 25]], 'cyclistes') + pictos.velo(206, m + 6, NOIR, 1.1) + trajet([[206, m - 12], [206, 142], [231, 94], [231, 58]], 'cyclistes') + pictos.velo(231, 38, BLANC, 1.1);
  s += circule(186, 510) + circule(174, 230) + circule(186, 50) + circule(127, 50, 'bas') + circule(127, 230, 'bas') + circule(127, 510, 'bas');
  const ys = v ? [542, 499, 456, y2] : [540, 485, y2], enFace = [['AK5'], ...(b3 ? [b3] : []), ...(v ? [['B14', 'B14', v]] : [])], yo = [[], [30], [30, 84], [20, 61, 102]][enFace.length];
  s += poser([[ys[0], 'AK5'], [y2, 'B21a2'], ...(v ? [[ys[2], 'B14', 'B14', v]] : []), ...(b31 ? [[66, 'B31']] : [])], 294) + rangAK3(ys[1], 294, b3, 286, 322) + rappel(245, y2, 279, y2) + chaine(ys, 345);
  s += poser([...enFace.map((p, i) => [yo[i], ...p]), ...(b31 ? [[y2 + 64, 'B31']] : [])], 30, { oppose: true });
  s += b31 ? chaine([...yo, y1], 8) + distance(66, y1, 'f', 345) + distance(y2, y2 + 64, 'f', 8) : distance(30, y1, 's', 8);
  s += rappel(274, y2 - 22, 235, y2 - 15) + code(276, y2 - 20, 'biseau K5a') + rappel(274, y2 - 44, 245, y2 - 44) + code(276, y2 - 41, 'K8') + rappel(274, y2 - 63, 222, y2 - 63) + code(276, y2 - 60, 'K5c');
  s += rappel(274, 186, 245, 186) + code(276, 189, 'K2 fin de chantier') + rappel(274, m, 236, m) + code(276, m + 3, 'zone de travaux');
  s += lignes(4, m - 14, ['bande cyclable', 'provisoire,']) + t(4, m + 8, '1,20 m au moins,', { taille: 9, gras: true }) + lignes(4, m + 19, ['séparateurs', 'K16 ou balises', 'K5c lestées ;', 'marquage jaune', 'en plus*']) + rappel(56, m + 16, 191, m + 34);
  return s;
}

// 4. Places réservées : l'interdiction commence et finit aux deux panneaux ; le trottoir reste libre
function stationnementInterdit() {
  const r = rue({ x0: 100, n: 3, axe: 'aucun' });                // chaussée 100 à 244 : 58 + 58 + stationnement de 28
  let s = r.svg + pointilles([[158, 570], [158, 0]]) + `<line x1="216" y1="0" x2="216" y2="570" stroke="${BLANC}" stroke-width="1.6"/>`;
  for (let y = 0; y <= 570; y += 45) s += `<line x1="216" y1="${y}" x2="244" y2="${y}" stroke="${BLANC}" stroke-width="1.6"/>`;
  s += [67, 112, 427, 517].map(y => voiture(230, y)).join('');
  s += zone(222, 199, 243, 341) + barriere(219, 243, 351) + barriere(219, 243, 189) + cones(216, 357, 216, 184, 8);
  s += trajet([[257, 556], [257, 24]], 'pietons') + circule(187, 450) + circule(187, 100) + circule(129, 450, 'bas') + circule(129, 100, 'bas');
  const bout = (y, sens, txt) => poser([[y, 'B6a1', '']], 304) + code(321, y - 2, 'B6a1') + code(321, y + 9, 'ou B6d') + panonceau(304, y, 'du … au …', { l: 46 }) + panonceauFleche(304, y + 25, sens) + lignes(316, y + 35, txt);
  s += rappel(244, 360, 290, 360) + bout(360, 'haut', ['M8a*', 'début']) + rappel(244, 180, 290, 180) + bout(180, 'bas', ['M8b*', 'fin']);
  s += rappel(274, 263, 236, 263) + lignes(276, 266, ['places réservées :', 'benne,', 'échafaudage', 'ou engin']) + rappel(274, 467, 260, 467) + code(276, 470, 'trottoir libre');
  s += lignes(4, 266, ['barrières K2', 'et cônes K5a']) + rappel(60, 263, 211, 268);
  return s;
}

export const SCHEMAS_PIETONS = [
  { id: 'trottoir-protege', titre: 'Chantier sur le trottoir, couloir piéton protégé sur la chaussée',
    resume: 'Les piétons restent du même côté, entre des barrières ; la circulation continue sur la largeur restante.',
    panneaux: ['AK5', 'AK3', 'B14', 'B21a2', 'K5a', 'K8', 'K5c', 'K2', 'B31'],
    propose: (modele, p) => modele === 'pietons' || (modele === 'trav-neutralisee' && (p?.neutralisation || 'retrecie') === 'retrecie'),
    dessin: trottoirProtege },
  { id: 'trottoir-en-face', titre: 'Trottoir fermé, les piétons passent en face',
    resume: 'La solution quand on ne peut pas garder les piétons du même côté : ils traversent avant et après le chantier.',
    panneaux: ['AK5', 'B14', 'KC1', 'B9a', 'K2', 'C20a', 'B31'],
    propose: modele => modele === 'pietons',
    dessin: trottoirEnFace },
  { id: 'bande-cyclable', titre: 'Bande cyclable occupée par le chantier, bande provisoire à côté',
    resume: 'Si la place existe, une bande provisoire, séparée des véhicules, guide les cyclistes le long du chantier.',
    panneaux: ['AK5', 'AK3', 'B14', 'B21a2', 'K5a', 'K8', 'K5c', 'K16', 'K2', 'B31'],
    propose: () => false,
    dessin: bandeCyclable },
  { id: 'stationnement-interdit', titre: 'Places de stationnement réservées pour un chantier',
    resume: 'Un panneau daté à chaque bout réserve les places pour une benne, un échafaudage ou un engin ; le trottoir reste libre.',
    panneaux: ['B6a1', 'M8a', 'K2', 'K5a', 'M8b'],
    propose: (modele, p) => modele === 'trav-stationnement' || ((modele === 'manif' || modele === 'marche') && p?.stationnement !== false),
    dessin: stationnementInterdit },
];
