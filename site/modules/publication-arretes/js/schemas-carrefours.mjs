// Schémas de principe des communes, famille « rue barrée et carrefours » (23/12/2026) : quatre plans vus du dessus,
// DESSINÉS ICI, trait par trait, par InfraCarto. Pur : renvoie des chaînes SVG, sans identifiant ni motif.
//
// Règles suivies (instruction interministérielle sur la signalisation routière, huitième partie, article 128) :
//   présignalisation KC1 et KD42 ; à l'origine de la déviation KC1 « ROUTE BARRÉE », B0 (barrage tout proche) ou B1
//   (barrage plus loin, ou un seul sens fermé), K8 et KD22 tournés vers la déviation, et KD21 avec le nom de la destination ;
//   à l'origine de la route barrée K2, KC1, B0 ou B1 ; KD43 avant un changement de direction, KD22 à l'endroit où l'on
//   tourne ; KD69 avant le retour sur l'itinéraire habituel ; panneaux permanents contraires : à masquer.
//   KD21 et KD43 sont demandés « en principe » : ils portent l'étoile.
// Sur ces plans, un KD22, un KD21 ou un KD43 posé face à un conducteur qui ne monte pas est tourné comme ce conducteur le voit : sa pointe
// montre ainsi, sur le papier, la rue à prendre. Les autres panneaux restent à l'endroit.
// Distances : d et s (voir le pied de la feuille) ; étoile : panneau que le texte n'exige pas. dessin(o) reçoit les options
// communes ; aucun de ces quatre plans ne porte de limitation de vitesse, o.vitesse n'y change donc rien.
import { t, mat, PANNEAUX as BASE, zone, k8, k5c, cones, barriere, trajet as trajetSeul, distance, note, panonceau } from './dessin-chantier.mjs';
import { comptes, empiler, selon, surUnMat, texte as ecrit } from './releve.mjs';

const SOL = '#9ca3af', BORD = '#57534e', TROTTOIR = '#e7e5e4', JAUNE = '#facc15', ROUGE = '#dc2626', NOIR = '#111', BLANC = '#fff';
const BAS = 568;                                                 // bas de la partie dessinée (le pied commence à 570)
const f = n => +n.toFixed(1);
const ligne = pts => `M${pts.map(p => p.map(f).join(' ')).join(' L')}`;
const tourne = (x, y, angle, s) => `<g transform="rotate(${angle} ${x} ${y})">${s}</g>`;
const texte = (x, y, lignes, ancre = 'start') => lignes.map((l, i) => t(x, y + 11 * i, l, { taille: 9, ancre })).join('');

// Trajet sur un filet blanc : le tireté bleu se perdrait sur le gris de la chaussée à l'impression en noir et blanc
const trajet = pts => `<path d="${ligne(pts)}" stroke="${BLANC}" stroke-width="5" fill="none" stroke-linejoin="round"/>` + trajetSeul(pts);

// --- Signes ajoutés à la boîte à outils ------------------------------------------------------------------------------
const cartouche = (x, y, l, h) => `<rect x="${x - l / 2}" y="${y - h / 2}" width="${l}" height="${h}" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>`;
const sensInterdit = (x, y, r = 4.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${ROUGE}" stroke="${BLANC}" stroke-width=".8"/><rect x="${x - r * .62}" y="${y - r * .2}" width="${f(r * 1.24)}" height="${f(r * .4)}" fill="${BLANC}"/>`;
const pointe = ([ax, ay], [bx, by], k = 6) => { const a = Math.atan2(by - ay, bx - ax), q = d => [bx - k * Math.cos(a + d), by - k * Math.sin(a + d)]; return ligne([q(.5), [bx, by], q(-.5)]); };
const flecheNoire = pts => `<path d="${ligne(pts)} ${pointe(...pts.slice(-2), 5)}" stroke="${NOIR}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const PANNEAUX = { ...BASE, ...comptes({
  KC1: (x, y, ...l) => `${mat(x, y)}${cartouche(x, y, 70, l.length > 1 ? 24 : 16)}${l.map((s, i) => t(x, y + (l.length > 1 ? -1.5 + 10 * i : 3), s, { taille: 8, ancre: 'middle', gras: true })).join('')}`,
  // présignalisation de déviation : 'droite' (rue barrée devant, déviation à droite) ou 'giratoire' (sortie de droite barrée, déviation en face)
  KD42: (x, y, cas = 'droite') => `<line x1="${x}" y1="${y + 21}" x2="${x}" y2="${y + 30}" stroke="#475569" stroke-width="2"/>` + cartouche(x, y, 56, 42) + t(x + 7, y - 11, 'Déviation', { taille: 7.5, ancre: 'middle', gras: true })
    + `<rect x="${x + 5}" y="${y + 8.5}" width="19" height="9.5" fill="${JAUNE}" stroke="${NOIR}" stroke-width=".7"/>${t(x + 14.5, y + 16, '… m', { taille: 7, ancre: 'middle', gras: true })}`      // distance au carrefour
    + (cas === 'droite'
      ? `<path d="M${x - 17} ${y + 20} L${x - 17} ${y}" stroke="${NOIR}" stroke-width="2.6"/>${flecheNoire([[x - 17, y + 13], [x - 14, y + 7], [x + 14, y - 3]])}${sensInterdit(x - 17, y - 4)}`
      : `<circle cx="${x - 14}" cy="${y + 3}" r="6" fill="none" stroke="${NOIR}" stroke-width="2.6"/><path d="M${x - 14} ${y + 20} L${x - 14} ${y + 9} M${x - 8} ${y + 3} L${x + 2} ${y + 3}" stroke="${NOIR}" stroke-width="2.6"/>${sensInterdit(x + 6, y + 2)}`
        + flecheNoire([[x - 14, y - 3], [x - 14, y - 11]])),
  KD69: (x, y) => cartouche(x, y, 74, 15) + t(x, y + 3, 'Fin de déviation', { taille: 8, ancre: 'middle', gras: true }),
  // le KD22 de la boîte, sans mât (panneau tourné ou posé au ras d'un trottoir)
  KD22: (x, y, sens = 1) => BASE.KD22(x, y, sens).replace(mat(x, y), ''),
  // le même avec le nom de la destination
  KD21: (x, y, sens = 1) => BASE.KD22(x, y, sens, 'VILLE').replace(mat(x, y), ''),
  // annonce du changement de direction : plaque sans pointe, flèche vers la droite (1) ou la gauche (-1)
  KD43: (x, y, sens = 1) => cartouche(x, y, 62, 15) + t(x - 9 * sens, y + 3, 'Déviation', { taille: 7.5, ancre: 'middle', gras: true }) + flecheNoire([[x + 14 * sens, y + 3.5], [x + 27 * sens, y - 3.5]]),
}, { lire: { KC1: (x, y, ...l) => ecrit(l) } }) };
// Colonne de panneaux, code à droite : [[y, code, étiquette, ...arguments]]
const DEMI = { KC1: 39, KD42: 32, KD22: 31, KD21: 31, KD69: 41 };
const colonne = (x, liste) => empiler(() => liste.map(([y, code, etiquette = code, ...a]) => selon(etiquette, () => PANNEAUX[code](x, y, ...a)) + t(x + (DEMI[code] || 18), y + 3, etiquette, { taille: 9 })).join(''));
// Premier virage de la déviation : la flèche KD22 et, dessous, sur le même support, la destination KD21*
const depart = (x, y, etiquette = 'KD22') => surUnMat(() => colonne(x, [[y, 'KD22', etiquette], [y + 19, 'KD21', 'KD21*']]));

// --- Rues droites vues du dessus --------------------------------------------------------------------------------------
// rues : [x1, y1, x2, y2, trottoir] ; plus haute que large : rue verticale. Les bords s'effacent d'eux-mêmes aux carrefours.
function reseau(rues) {
  const bande = (plus, couleur) => rues.map(([x1, y1, x2, y2, w]) => {
    const e = plus === 'trottoir' ? w : plus, v = y2 - y1 > x2 - x1;
    return `<rect x="${v ? x1 - e : x1}" y="${v ? y1 : y1 - e}" width="${x2 - x1 + (v ? 2 * e : 0)}" height="${y2 - y1 + (v ? 0 : 2 * e)}" fill="${couleur}"/>`;
  }).join('');
  return bande('trottoir', TROTTOIR) + bande(1.6, BORD) + bande(0, SOL);
}
const axe = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${BLANC}" stroke-width="1.5" stroke-dasharray="9 8"/>`;
const masquer = (x, y) => texte(x, y, ['panneaux permanents', 'contraires : à masquer']);
const distanceH = (x1, x2, y, nom) => `<path d="M${x1} ${y} L${x2} ${y} M${x1} ${y - 4} L${x1} ${y + 4} M${x2} ${y - 4} L${x2} ${y + 4}" stroke="#334155" stroke-width="1"/>${t((x1 + x2) / 2, y - 4, nom, { taille: 10, ancre: 'middle', couleur: '#334155' })}`;

// 1. Rue barrée au carrefour, tour du pâté de maisons (sert aussi à une manifestation ou à un marché : aucun signe de chantier)
function rueBarreeDeviation(_o = {}) {
  let s = reseau([[70, 0, 114, BAS, 8], [242, 106, 286, BAS, 8], [70, 106, 360, 150, 8], [70, 370, 286, 414, 8]]);
  s += axe(92, 4, 92, 98) + axe(92, 422, 92, BAS) + axe(264, 160, 264, 362) + axe(264, 422, 264, BAS) + axe(124, 128, 234, 128) + axe(294, 128, 360, 128) + axe(124, 392, 234, 392);
  s += zone(73, 190, 111, 326) + texte(57, 254, ['section', 'fermée'], 'end');
  // barrages aux deux bouts de la section fermée
  s += k8(71, 113, 357, 1) + barriere(70.5, 113.5, 342) + t(57, 361, 'K8', { taille: 9, ancre: 'end' }) + t(57, 346, 'K2', { taille: 9, ancre: 'end' });
  s += k8(71, 113, 163, 1) + barriere(70.5, 113.5, 178) + t(57, 167, 'K8', { taille: 9, ancre: 'end' }) + t(57, 182, 'K2', { taille: 9, ancre: 'end' }) + texte(126, 176, ['autre sens : mêmes', 'panneaux, trajet inverse']);
  s += trajet([[103, 560], [103, 403], [275, 403], [275, 117], [103, 117], [103, 12]]);
  s += colonne(163, [[260, 'KC1', 'KC1', 'ROUTE BARRÉE'], [290, 'B0']]) + depart(163, 328);
  s += colonne(160, [[476, 'KD42'], [540, 'KC1', 'KC1*', 'ROUTE BARRÉE']]);
  // les trois changements de direction suivants : KD43 avant, KD22 à l'endroit où l'on tourne, posés face au conducteur
  s += tourne(228, 458, 90, selon('KD43*', () => PANNEAUX.KD43(228, 458, -1))) + t(237, 502, 'KD43*', { taille: 9, ancre: 'end' });
  s += selon('KD43*', () => PANNEAUX.KD43(326, 190, -1)) + t(326, 177, 'KD43*', { taille: 9, ancre: 'middle' });
  s += tourne(225, 62, -90, selon('KD43*', () => PANNEAUX.KD43(225, 62, 1))) + t(225, 24, 'KD43*', { taille: 9, ancre: 'middle' });
  s += tourne(312, 392, 90, PANNEAUX.KD22(312, 392, -1)) + t(312, 434, 'KD22', { taille: 9, ancre: 'middle' });
  s += PANNEAUX.KD22(271, 84, -1) + t(271, 71, 'KD22', { taille: 9, ancre: 'middle' });
  s += tourne(44, 128, -90, PANNEAUX.KD22(44, 128, 1)) + t(44, 94, 'KD22', { taille: 9, ancre: 'middle' });
  s += selon('KD69*', () => PANNEAUX.KD69(172, 84)) + t(172, 71, 'KD69*', { taille: 9, ancre: 'middle' }) + distanceH(114, 172, 50, 'd');
  s += texte(299, 236, ['itinéraire', 'de déviation']) + texte(299, 276, ['panneaux', 'permanents', 'contraires :', 'à masquer']);
  return s + distance(540, 476, 'd', 30) + distance(476, 414, 'd', 30);
}

// 2. Rue barrée plus loin que le carrefour : riverains et secours entrent et ressortent du même côté
function rueBarreeRiverains(_o = {}) {
  let s = reseau([[118, 0, 214, BAS, 20], [0, 404, 360, 452, 10]]);
  s += axe(166, 4, 166, 30) + axe(166, 160, 166, 380) + axe(166, 462, 166, BAS) + axe(4, 428, 98, 428) + axe(230, 428, 358, 428);
  s += barriere(119, 213, 38) + zone(122, 52, 210, 122) + barriere(119, 213, 142) + t(92, 146, 'K2', { taille: 9, ancre: 'end' }) + t(92, 42, 'K2', { taille: 9, ancre: 'end' });
  s += texte(4, 58, ['autre côté : mêmes', 'panneaux']);
  s += selon('K8*', () => k8(148, 184, 390, 1)) + t(92, 394, 'K8*', { taille: 9, ancre: 'end' });
  s += trajet([[199, 398], [199, 180], [133, 180], [133, 398]]) + trajet([[190, 560], [190, 440], [350, 440]]);
  s += note(36, 282, 'riverains', { px: 131, py: 279 }) + texte(36, 293, ['et secours']) + masquer(4, 336);
  s += colonne(286, [[104, 'KC1', 'KC1', 'ROUTE BARRÉE'], [140, 'B0'], [206, 'AK5', 'AK5*'], [264, 'KC1', 'KC1', 'ROUTE BARRÉE', 'à … m'], [302, 'B1']]) + depart(286, 352, 'KD22*') + panonceau(286, 303, 'SAUF RIVERAINS', { l: 68 });
  s += colonne(286, [[490, 'KD42', 'KD42*'], [540, 'KC1', 'KC1*', 'ROUTE BARRÉE']]);
  return s + distance(540, 490, 'd', 40) + distance(490, 452, 'd', 40) + distance(206, 142, 'd', 40);
}

// --- Giratoire à quatre branches --------------------------------------------------------------------------------------
// Branches : 0 en bas, 1 à droite, 2 en haut, 3 à gauche. Repère d'une branche : u, écart à son axe (positif du côté où
// l'on ENTRE dans l'anneau, à main droite du conducteur qui arrive), v, éloignement du centre. L'angle d'un point de
// l'anneau part de la branche du bas et croît dans le sens de circulation : bas, droite, haut, gauche (antihoraire).
function giratoire(cx, cy, bouts, { R = 84, r = 40, h = 28, ouvertes = [0, 1, 2, 3], fleches = [45, 135, 225, 315] } = {}) {
  const tour = ([x, y], k) => (k ? tour([y, -x], k - 1) : [x, y]);
  const p = (k, u, v) => { const [x, y] = tour([u, v], k); return [f(cx + x), f(cy + y)]; };
  const surCercle = (o, rayon) => [f(cx + rayon * Math.sin(o * Math.PI / 180)), f(cy + rayon * Math.cos(o * Math.PI / 180))];
  const arc = (a, b, rayon = (R + r) / 2) => { const n = Math.round(Math.abs(b - a) / 5); return Array.from({ length: n + 1 }, (_, i) => surCercle(a + (b - a) * i / n, rayon)); };
  const evase = (A, C, B) => [0, .2, .4, .6, .8, 1].map(q => A.map((_, i) => (1 - q) ** 2 * A[i] + 2 * q * (1 - q) * C[i] + q * q * B[i]));
  // bord de l'angle entre la branche k et la suivante : droite, raccord, anneau, raccord, droite
  const local = o => [R * Math.sin(o * Math.PI / 180), R * Math.cos(o * Math.PI / 180)];
  const angle = [...evase([h, 116], [h, 88], local(36)), ...[40, 45, 50].map(local), ...evase(local(54), [88, h], [116, h])];
  const bord = k => [p(k, h, bouts[k]), ...angle.map(q => p(k, ...q)), p((k + 1) % 4, -h, bouts[(k + 1) % 4])];
  const bords = [0, 1, 2, 3].map(bord), trace = (c, e) => bords.map(b => `<path d="${ligne(b)}" stroke="${c}" stroke-width="${e}" fill="none"/>`).join('');
  const blanche = pts => `<path d="${ligne(pts)} ${pointe(...pts.slice(-2))}" stroke="${BLANC}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  let s = trace(TROTTOIR, 18) + `<path d="${ligne(bords.flat())} Z" fill="${SOL}"/>` + trace(BORD, 2);
  s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${TROTTOIR}" stroke="${BORD}" stroke-width="2"/>`;
  for (const k of [0, 1, 2, 3]) {
    s += `<path d="${ligne([p(k, -7, R + 8), p(k, 7, R + 8), p(k, 0, R + 44)])} Z" fill="${TROTTOIR}" stroke="${BORD}" stroke-width="1.4" stroke-linejoin="round"/>`;
    const [a, b] = [p(k, 0, R + 52), p(k, 0, bouts[k])]; s += axe(...a, ...b);
    if (ouvertes.includes(k)) s += `<path d="${ligne(arc(90 * k + 5, 90 * k + 27, R + 1))}" stroke="${BLANC}" stroke-width="3.4" stroke-dasharray="4.5 3" fill="none"/>`;   // cédez-le-passage
  }
  for (const a of fleches) s += blanche(arc(a - 12, a + 12));
  return { svg: s, p, arc, blanche };
}

// 3. Giratoire, entrée du bas fermée : les véhicules de cette branche sont déviés avant le chantier, le reste circule
function giratoireEntree(_o = {}) {
  const cx = 170, cy = 165, g = giratoire(cx, cy, [BAS - cy, 360 - cx, cy, cx], { ouvertes: [1, 2, 3] });
  let s = g.svg;
  // rue latérale empruntée par la déviation, raccordée à droite de la branche du bas
  s += `<rect x="199" y="403" width="161" height="60" fill="${TROTTOIR}"/><rect x="196" y="412" width="164" height="42" fill="${SOL}"/><path d="M198 412 L360 412 M198 454 L360 454" stroke="${BORD}" stroke-width="2"/>` + axe(210, 433, 355, 433);
  s += [[1, 14, 168, 118], [2, 14, 150, 112], [3, 14, 158, 118]].map(([k, u, v1, v2]) => g.blanche([g.p(k, u, v1), g.p(k, u, v2)]) + g.blanche([g.p(k, -u, v2), g.p(k, -u, v1)])).join('');
  s += g.blanche([[156, 285], [156, 325]]) + g.blanche([[156, 500], [156, 540]]);
  // chantier dans la voie d'entrée : cônes au bord de l'anneau, balises le long de la voie de sortie, barrage en amont
  s += cones(...g.p(0, 11, 92), ...g.p(0, 30, 86), 2) + zone(175, 290, 195, 354) + k5c(170, 300, 392) + barriere(173, 197, 367) + k8(173, 197, 385, 1);
  s += note(222, 290, 'zone de travaux', { px: 190, py: 306 }) + t(213, 270, 'K5a', { taille: 9 }) + t(213, 370, 'K2', { taille: 9 }) + t(213, 388, 'K8', { taille: 9 }) + t(130, 350, 'K5c', { taille: 9, ancre: 'end' });
  s += trajet([[184, 560], [184, 444], [352, 444]]);
  s += colonne(284, [[307, 'KC1', 'KC1', 'ROUTE BARRÉE'], [336, 'B1']]) + depart(284, 370) + colonne(284, [[487, 'KD42'], [541, 'AK5']]);
  // approche des trois autres branches
  s += colonne(88, [[30, 'AK5', 'AK5 ↓']]) + colonne(24, [[228, 'AK5', 'AK5 →']]) + colonne(312, [[92, 'AK5', 'AK5 ←']]);
  s += distanceH(24, 86, 270, 's') + distanceH(254, 312, 60, 's') + distance(30, 81, 's', 58) + texte(6, 306, ['les autres mouvements', 'continuent']) + masquer(6, 390);
  return s + distance(541, 487, 'd', 100) + distance(487, 454, 'd', 100);
}

// 4. Giratoire, sortie de droite fermée : on continue dans l'anneau et on sort à la branche suivante
function giratoireSortie(_o = {}) {
  const cx = 140, cy = 240, g = giratoire(cx, cy, [BAS - cy, 360 - cx, cy, cx], { fleches: [225, 315] });
  let s = g.svg;
  s += [[1, 14, 206, 154], [2, 14, 170, 125], [3, 14, 128, 104], [0, 14, 250, 200]].map(([k, u, v1, v2]) => (k ? g.blanche([g.p(k, u, v1), g.p(k, u, v2)]) : '') + (k === 1 || k === 2 ? '' : g.blanche([g.p(k, -u, v2), g.p(k, -u, v1)]))).join('');
  // chantier dans la voie de sortie : K8 et K2 en travers de la sortie, balises le long de la voie d'entrée
  const [bx, by] = g.p(1, -18.5, 98), [kx, ky] = g.p(1, -16, 112);
  s += tourne(bx, by, 90, k8(bx - 9.5, bx + 9.5, by, -1)) + tourne(kx, ky, 90, barriere(kx - 10.5, kx + 10.5, ky));
  s += tourne(304, cy + 15, 90, zone(293, cy - 25, 315, cy + 55)) + tourne(300, cy, 90, k5c(300, cy - 50, cy + 30));
  s += t(bx, 292, 'K8', { taille: 9, ancre: 'middle' }) + t(kx + 3, 292, 'K2', { taille: 9, ancre: 'middle' }) + t(276, 292, 'zone de travaux', { taille: 9 }) + note(270, 202, 'K5c', { px: 283, py: cy - 3, ancre: 'end' });
  s += trajet([[cx + 14, 560], [cx + 14, cy + 90], ...g.arc(50, 130), [cx + 14, cy - 90], [cx + 14, 12]]);
  s += colonne(286, [[326, 'KC1', 'KC1', 'ROUTE BARRÉE'], [358, 'B1']]);
  s += surUnMat(() => tourne(78, 128, -90, PANNEAUX.KD22(78, 128, 1)) + tourne(58, 128, -90, selon('KD21*', () => PANNEAUX.KD21(58, 128, 1)))) + t(80, 96, 'KD22', { taille: 9, ancre: 'middle' }) + t(58, 164, 'KD21*', { taille: 9, ancre: 'middle' });
  s += colonne(230, [[450, 'KD42', 'KD42', 'giratoire'], [530, 'AK5']]);
  s += colonne(60, [[30, 'AK5', 'AK5 ↓']]) + colonne(24, [[306, 'AK5', 'AK5 →']]) + colonne(312, [[170, 'AK5', 'AK5 ←']]);
  s += t(202, 494, 'KD42* aux autres entrées', { taille: 9 }) + texte(180, 60, ['déviation par la', 'branche suivante']) + masquer(180, 90) + distanceH(24, 56, 348, 's') + distanceH(224, 312, 146, 's') + distance(30, 156, 's', 26);
  return s + distance(530, 450, 'd', 80) + distance(450, cy + 84, 'd', 80);
}

export const SCHEMAS_CARREFOURS = [
  { id: 'rue-barree-deviation', titre: 'Rue barrée et déviation par les rues voisines',
    resume: 'La rue est fermée au carrefour ; des flèches guident les véhicules autour du pâté de maisons.',
    panneaux: ['KC1', 'KD42', 'B0', 'KD22', 'KD21', 'K8', 'K2', 'KD43', 'KD69'],
    propose: modele => ['trav-barree', 'manif', 'marche'].includes(modele), dessin: rueBarreeDeviation },
  { id: 'rue-barree-riverains', titre: 'Rue barrée, accès maintenu pour les riverains et les secours',
    resume: 'La circulation est déviée ; riverains et secours vont jusqu’au barrage et ressortent du même côté.',
    panneaux: ['KC1', 'KD42', 'B1', 'KD22', 'KD21', 'K8', 'AK5', 'B0', 'K2'],
    propose: modele => modele === 'trav-barree', dessin: rueBarreeRiverains },
  { id: 'giratoire-entree', titre: 'Giratoire : une entrée fermée par le chantier',
    resume: 'Cette branche est déviée, le reste circule ; schéma à faire valider par le gestionnaire de la voie.',
    panneaux: ['AK5', 'KD42', 'KC1', 'B1', 'KD22', 'KD21', 'K8', 'K2', 'K5c', 'K5a'],
    propose: () => false, dessin: giratoireEntree },
  { id: 'giratoire-sortie', titre: 'Giratoire : une sortie fermée, déviation par la branche suivante',
    resume: 'On sort à la branche suivante ; schéma à faire valider par le gestionnaire de la voie.',
    panneaux: ['AK5', 'KD42', 'KC1', 'B1', 'K8', 'K2', 'K5c', 'KD22', 'KD21'],
    propose: () => false, dessin: giratoireSortie },
];
