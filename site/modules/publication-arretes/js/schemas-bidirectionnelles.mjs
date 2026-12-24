// Schémas de principe des routes à double sens hors agglomération (23/12/2026) : accotement, routes à trois et quatre
// voies, alternat à un carrefour, chantiers mobiles, déviation des poids lourds. DESSINÉS ICI, trait par trait, par
// InfraCarto avec dessin-routes.mjs ; aucune planche d'un guide n'est reprise. Pur : renvoie des chaînes SVG.
//
// Règles : IISR, 8e partie, art. 122 et 131 (chantiers mobiles), 124 (AK5 d'abord, biseau, signalisation frontale), 125
// (distances), 126 (vitesses, fin de prescription), 127 (feux), 128 (déviation d'une catégorie), 130 (accotement, sens
// opposé, route affluente). Le texte ne dit rien de propre aux trois et quatre voies : ces séquences sont composées ici
// (deux B21a dans le biseau, un K8 à sa fin, 50 m vides avant les travaux, un conseil).
//
// Le sens du chantier monte : ses panneaux sont à droite. Ceux du sens opposé sont à gauche, à l'endroit, avec « ↓ ». Un
// signal posé SUR la route pour un conducteur qui ne monte pas est tourné comme ce conducteur le voit : sa flèche montre
// ainsi, sur le papier, le côté où il passe. dessin(o) : voir prescriptions() dans dessin-routes.mjs.
import { t, mat, PANNEAUX, zone, barriere, distance, k8, k5c, k10, kr11, note, circule, panonceau, pictos,
  route, vehicule, ouvrier, flecheLumineuse, kc1, silhouettePL, trajetBlanc, biseau, rang, prescriptions, PIED_BIDIRECTIONNELLES, PIED_BIDIRECTIONNELLES_SANS_FIN, ZONE_VIDE } from './dessin-routes.mjs';
import { avec, compte, enSilence, finDeChantier, noter, selon, surUnMat } from './releve.mjs';

const G = 30, D = 260, COTE_G = 5, COTE_D = 345, NOTE = 246;       // colonnes de panneaux, repères de distance, libellés de droite
const PAS = 52;                                                    // entre deux rangs de panneaux
const GRIS = '#9ca3af', HERBE = '#dcfce7', JAUNE = '#facc15', ROUGE = '#dc2626', NOIR = '#111', BLANC = '#fff', ENCRE = '#334155';

// --- Outils communs ----------------------------------------------------------------------------------------------------
const rect = (x1, y1, x2, y2, fond) => `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="${fond}"/>`;
const tourne = (x, y, angle, s) => `<g transform="rotate(${angle} ${x} ${y})">${s}</g>`;
const agrandi = (x, y, k, s) => `<g transform="translate(${x} ${y}) scale(${k})">${s}</g>`;
const texte = (x, y, lignes, ancre = 'start') => lignes.map((l, i) => t(x, y + 11 * i, l, { taille: 9, ancre })).join('');
const surRoute = (x, y, txt) => t(x, y, txt, { taille: 9, ancre: 'middle', halo: true });
const efface = (x, y1, y2) => rect(x - 3, y1, x + 3, y2, GRIS);          // la ligne blanche, là où les balises sont posées dessus
// Repère de distance dont le texte tient sur plusieurs lignes, à droite du trait ou à sa gauche (ancre 'end')
const cote = (x, y1, y2, lignes, { ancre = 'start', y = (y1 + y2) / 2 } = {}) => distance(y1, y2, '', x) + texte(x + (ancre === 'end' ? -5 : 5), y + 3 - 5.5 * (lignes.length - 1), lignes, ancre);

// Panonceau KM9 (nature du danger) sous un AK5, son code écrit à côté
const km9 = (x, y, txt) => { const l = txt.length * 5.1 + 2; return panonceau(x, y + 2, txt, { jaune: true, l }) + t(x + l / 2 + 4, y + 24, 'KM9', { taille: 9 }); };

// Rangs d'annonce, dans l'ordre rencontré : { p: [[code, étiquette, ...arguments], …], plaque } ; le dernier est à PAS du
// point y0 où commence le chantier : un rang absent ne laisse pas de trou. sens : 1 pour celui qui monte, -1 pour l'opposé.
// Ils se serrent si la feuille manque (trois limites).
function annonce(rangs, y0, { sens = 1, pas = PAS, x = sens > 0 ? D : G, dernier = 'd' } = {}) {
  const e = Math.min(pas, (sens > 0 ? 543 - y0 : y0 - 17) / rangs.length), ys = rangs.map((_, i) => +(y0 + sens * e * (rangs.length - i)).toFixed(1)), trait = sens > 0 ? COTE_D : COTE_G;
  return rangs.map(({ p, plaque = '', dist = '' }, i) => rang(ys[i], p.map(([code, e, ...a]) => [code, e + (sens > 0 ? '' : ' ↓'), ...a]), { d: x, gauche: false, plaque: dist }) + (plaque ? selon(p[0][1], () => km9(x, ys[i], plaque)) : '')
    + (dernier || i < ys.length - 1 ? distance(ys[i], ys[i + 1] ?? y0, i < ys.length - 1 ? 'd' : dernier, trait) : '')).join('');
}
// Fin des prescriptions, à f du bout du chantier
const fin = (p, y0, { sens = 1, x = sens > 0 ? D : G, f = 66, trait = true } = {}) => (p.fin ? rang(y0 - sens * f, [['B31', p.fin + (sens > 0 ? '' : ' ↓')]], { d: x, gauche: false }) + (trait ? distance(y0, y0 - sens * f, 'f', sens > 0 ? COTE_D : COTE_G) : '') : '');

// Prescriptions de l'arrêté. siDemande : l'interdiction de dépasser n'est dessinée que si l'arrêté la porte. Une limite
// dessinée se pose : c'est l'arrêté qui la fixe.
const lire = (o, defaut, siDemande = false) => prescriptions(siDemande ? { ...o, depassement: o?.depassement ?? '' } : o, defaut);
// Un rang par limite, de la plus lointaine à la plus proche ; l'interdiction accompagne la deuxième, ou la seule
const prescrits = p => { const l = p.limites.map(v => [['B14', 'B14', v]]); if (p.b3) (l[1] || l[0] || l[l.push([]) - 1]).push(p.b3); return l.map(q => ({ p: q })); };
// Un signe à annoncer, puis les limites : s'il y en a deux ou trois, la première est à côté de lui
const signePuis = (signe, p) => { const [premier, ...suite] = prescrits(p); return p.limites.length > 1 ? [{ p: [signe, ...premier.p] }, ...suite] : [{ p: [signe] }, ...prescrits(p)]; };

// Routes à trois et quatre voies : AK5, puis le panneau de la voie fermée avec l'interdiction, puis la limite seule. S'il y a deux
// ou trois limites, la première accompagne le panneau et l'interdiction rejoint la deuxième : deux panneaux au plus par rang.
const approche = (signe, p) => [{ p: [['AK5', 'AK5']] }, ...(p.limites.length > 1 ? signePuis(signe, p) : [{ p: [signe, ...(p.b3 ? [p.b3] : [])] }, ...prescrits({ ...p, b3: null })])];
// Les 50 m vides avant les travaux, à droite de la route
const vide = (y1, y2, y = (y1 + y2) / 2 - 2) => distance(y1, y2, '', NOTE + 2) + texte(NOTE + 9, y, ZONE_VIDE);

// --- Signes absents de la boîte à outils ----------------------------------------------------------------------------------
// K5b : piquets à bandes rouges et blanches, vus de face, le long d'une ligne
const k5b = (points) => noter('K5b', { symbole: true }) || points.map(([x, y]) => `<ellipse cx="${x}" cy="${y + 6}" rx="3.6" ry="1.4" fill="#475569"/>${rect(x - 1.7, y - 7, x + 1.7, y + 6, BLANC)}${[-7, -1.8, 3.4].map(d => rect(x - 1.7, y + d, x + 1.7, y + d + 2.6, ROUGE)).join('')}`).join('');
// AK5 à trois feux KR2, tel que l'engin le porte : vue agrandie, seul le jeu de feux se compte (l'AK5 l'est avec l'engin)
const ak5Feux = (x, y) => noter('KR2', { porte: true }) || enSilence(() => PANNEAUX.AK5(x, y)).replace(mat(x, y), '') + [[0, -17], [-16, 12], [16, 12]].map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="3.6" fill="#fde047" stroke="${NOIR}" stroke-width="1"/>`).join('');
const camion = (x, y, sens, k = 1) => `<g transform="translate(${x} ${y}) scale(${-sens * k} ${k})">${silhouettePL(0, 0, NOIR)}</g>`;        // il roule dans le sens de la flèche
const plaqueKD = (x, y, l, h) => `<rect x="${x - l / 2}" y="${y - h / 2}" width="${l}" height="${h}" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>`;
const mention = (x, y) => t(x, y, 'Déviation', { taille: 7.5, ancre: 'middle', gras: true });
// KD22b : pointe vers la droite (1) ou la gauche (-1) ; KD43b : sans pointe, flèche dessinée
const kd22b = (x, y, sens) => noter('KD22b') || `<path d="M${x - 35 * sens} ${y - 8} L${x + 26 * sens} ${y - 8} L${x + 36 * sens} ${y} L${x + 26 * sens} ${y + 8} L${x - 35 * sens} ${y + 8} Z" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>${camion(x - 25 * sens, y, sens, .9)}${mention(x + 4 * sens, y + 3)}`;
const kd43b = (x, y, sens) => noter('KD43b') || plaqueKD(x, y, 72, 16) + camion(x - 6 * sens - 21 * sens, y, sens, .85) + mention(x, y + 3) + pictos.trait(`M${x + 20 * sens} ${y + 3} L${x + 32 * sens} ${y - 3} M${x + 27 * sens} ${y - 4.5} L${x + 32 * sens} ${y - 3} L${x + 29.4 * sens} ${y + 1.6}`, NOIR, 2.2);
// KD42b : la route continue, interdite aux poids lourds (encart B8) ; leur déviation part à droite
const b8Encart = (x, y) => `<circle cx="${x}" cy="${y}" r="8" fill="${BLANC}" stroke="${ROUGE}" stroke-width="2.2"/>${silhouettePL(x - .4, y, NOIR, .6)}`;
const kd42b = (x, y) => noter('KD42b') || `<line x1="${x}" y1="${y + 24}" x2="${x}" y2="${y + 32}" stroke="#475569" stroke-width="2"/>${plaqueKD(x, y, 76, 48)}${pictos.trait(`M${x - 25} ${y + 22} L${x - 25} ${y - 2} M${x - 25} ${y + 15} L${x - 20} ${y + 10} L${x + 28} ${y + 4} M${x + 22} ${y + .6} L${x + 28} ${y + 4} L${x + 23.4} ${y + 8.6}`, NOIR, 2.6)}${b8Encart(x - 25, y - 12)}${camion(x - 7.5, y - 12, 1, .95)}${mention(x + 19, y - 9)}`;

// --- 1. Chantier sur accotement -----------------------------------------------------------------------------------------------
function accotement(o) {
  const r = route({ x0: 104, voie: 42, accotement: 34 }), [a, b] = r.ad, p = lire(o, [], true), x = 268;
  const tete = 342, k2 = 164, chantier = prescrits(p);
  // sans prescription, un seul panneau de danger annonce le chantier, et il reste facultatif ; avec une prescription, il est exigé
  const danger = { p: [['AK5', chantier.length ? 'AK5' : 'AK5*']], plaque: 'SUR ACCOTEMENT' };
  const rangs = [danger, ...chantier], pas = [56, 56, 48, 39.5][chantier.length], haut = tete + pas * rangs.length;
  let s = r.svg + zone(a + 10, 178, b - 3, 316) + k5b([[b - 4, tete], [b - 13, tete - 9], [a + 8, tete - 18], ...[0, 1, 2, 3, 4, 5, 6].map(i => [a + 5, 306 - 21 * i])]) + selon('K2*', () => finDeChantier(() => barriere(a + 2, b - 1, k2)));
  s += trajetBlanc([[r.v[1], 556], [r.v[1], 14]]) + trajetBlanc([[r.v[0], 14], [r.v[0], 556]]);
  s += note(NOTE, k2 + 3, 'K2* fin de chantier', { px: b, py: k2 }) + note(NOTE, 219, 'K5b', { px: a + 8, py: 216 }) + note(NOTE, 261, 'zone de travaux', { px: b - 8, py: 258 });
  s += annonce(rangs, tete, { x, pas, dernier: chantier.length ? 'd' : 's' });
  s += selon('KC1*', () => kc1(x, haut + pas, ['TRAVAUX', 'DU … AU …'])) + t(x + 34, haut + pas + 3, 'KC1*', { taille: 9 }) + distance(haut + pas, haut, 'd', COTE_D);
  return s + fin(p, k2, { x }) + texte(4, 250, ['sens opposé :', 'aucun panneau']);
}

// --- 2 et 4. Voie de droite fermée, sur une route à trois voies (deux dans ce sens) ou à quatre voies -------------------------------
function voieLaterale(o, n) {
  const r = route(n === 3 ? { x0: 122, n, voie: 34, accotement: 14, axes: ['continue', 'tirets'] } : { x0: 116, n, voie: 28, accotement: 12, axes: ['tirets', 'continue', 'tirets'] });
  const p = lire(o, ['70']), x = r.l[n - 1], bord = r.xd - 1, pied = 384, tete = 312, barrage = 303, bas = 252, k2 = 160, m = 216;
  let s = r.svg + efface(x, k2 - 6, tete + 3) + zone(x + 5, 174, bord - 1, bas) + k5c(x, 172, barrage - 8) + k8(x, bord, barrage, -1) + biseau([bord - 2, pied], [x, tete], 'B21a2', { parts: [0, .5], k: .68, pas: 10 }) + finDeChantier(() => barriere(x, bord, k2));
  s += r.v.slice(0, n - 2).map(v => trajetBlanc([[v, 14], [v, 556]])).join('') + trajetBlanc([[r.v[n - 2], 556], [r.v[n - 2], 14]]);
  s += trajetBlanc([[r.v[n - 1], 556], [r.v[n - 1], 468], [r.v[n - 2] + 6, 404]]) + circule(r.v[n - 1], 60);
  s += note(NOTE, k2 + 3, 'K2 fin de chantier', { px: bord + 1, py: k2 }) + note(NOTE, m + 3, 'zone de travaux', { px: bord - 6, py: m }) + vide(barrage - 6, bas) + note(NOTE, barrage + 9, 'K8', { px: bord + 1, py: barrage + 1 });
  s += note(NOTE, 341, 'K5a', { px: x + 10, py: 330 }) + note(NOTE, 366, '2 B21a2', { px: (x + bord) / 2 + 10, py: 352 });
  s += note(92, m + 3, 'K5c', { px: x - 3, py: m, ancre: 'end' }) + note(92, 439, 'rabattement', { px: r.v[n - 1] - 13, py: 436, ancre: 'end' }) + distance(pied, tete, 'biseau', 50);
  s += annonce(approche(['KD10a', 'KD10a', 2, 1], p), pied);
  return s + fin(p, k2) + annonce([{ p: [['AK5', 'AK5']] }], k2, { sens: -1, pas: 118, dernier: 's' });
}

// --- 2 bis. Voie de droite fermée du côté qui n'a qu'une voie : ce sens passe sur la voie centrale, retirée à l'autre sens -------------
// Marquage temporaire : jaune, continu ; le filet sombre le garde lisible sur l'enrobé imprimé en gris.
const axeJaune = points => { noter('marquage', { symbole: true }); const d = `M${points.map(q => q.join(' ')).join(' L')}`; return [['#44403c', 5], [JAUNE, 3]].map(([c, e]) => `<path d="${d}" stroke="${c}" stroke-width="${e}" fill="none" stroke-linejoin="round"/>`).join(''); };
// Au bout du chantier, un biseau de cônes ramène ce sens dans sa voie, avant celui qui ferme la voie centrale à l'autre sens.
function voieLateraleSeule(o) {
  const r = route({ x0: 128, n: 3, voie: 34, accotement: 10, axes: ['tirets', 'continue'] }), p = lire(o, ['70']), [, a, b] = r.l, [v0, v1, v2] = r.v, bord = r.xd - 1;
  const pied = 392, tete = 338, barrage = 329, bas = 290, k2 = 246, axe1 = 446, axe2 = 384;       // biseau du chantier, K8, travaux, K2 ; axe provisoire
  const retour = [230, 196], piedO = 146, hautO = 180;                                          // retour dans la voie ; biseau de l'autre sens, plus loin
  let s = r.svg + efface(b, piedO - 2, axe1) + efface(a, retour[1], axe2) + zone(b + 5, k2 + 11, bord - 1, bas) + k5c(b, k2 + 8, barrage - 7) + k8(b, bord, barrage, -1) + biseau([bord - 2, pied], [b, tete], 'B21a2', { parts: [0, .5], k: .62, pas: 9 }) + finDeChantier(() => barriere(b, bord, k2));
  s += axeJaune([[b, axe1], [a, axe2], [a, retour[0] + 8]]) + biseau([a, retour[0]], [b - 3, retour[1]], 'B21a1', { parts: [.42], k: .62, pas: 9 });
  s += avec({ sens: 'oppose' }, () => biseau([b - 3, piedO], [a, hautO], 'B21a1', { parts: [0, .55], k: .62, pas: 9, angle: 180 }));
  s += trajetBlanc([[v2, 556], [v2, 438], [v1, 374], [v1, 238], [v2, 186], [v2, 14]]) + trajetBlanc([[v0, 14], [v0, 556]]) + trajetBlanc([[v1, 14], [v1, 58], [v0 + 6, 118]]) + circule(v1, 520, 'bas');
  s += note(NOTE, k2 + 3, 'K2 fin de chantier', { px: bord + 1, py: k2 }) + note(NOTE, 271, 'zone de travaux', { px: bord - 6, py: 268 }) + vide(barrage - 5, bas) + note(NOTE, barrage + 9, 'K8', { px: bord + 1, py: barrage + 1 }) + note(NOTE, 357, 'K5a', { px: b + 9, py: 352 }) + note(NOTE, 376, '2 B21a2', { px: (b + bord) / 2 + 9, py: 367 });
  s += texte(NOTE, 200, ['retour : cônes K5a,', '50 à 100 m, et B21a1']) + `<line x1="${NOTE}" y1="197" x2="${b - 1}" y2="201" stroke="${ENCRE}" stroke-width=".8"/>`;
  s += note(102, 157, '2 B21a1 ↓', { px: b - 14, py: piedO + 2, ancre: 'end' }) + note(102, 183, 'K5a', { px: a + 4, py: 172, ancre: 'end' });
  s += note(102, 279, 'axe provisoire jaune', { px: a - 3, py: 276, ancre: 'end' }) + note(102, 315, 'K5c', { px: b - 3, py: 312, ancre: 'end' });
  s += distance(pied, tete, 'biseau', 42) + distance(piedO, hautO, 'biseau', 22);
  s += annonce(approche(['KD8', 'KD8', ['voie'], -1], p).map((q, i, l) => (i === 1 ? { ...q, dist: `${100 * (l.length - 1)} m` } : q)), pied, { pas: 49 }) + (p.fin ? rang(piedO - 48, [['B31', p.fin]], { d: D, gauche: false }) + distance(piedO, piedO - 48, '50 m', 322) : '');
  return s + annonce(approche(['KD10a', 'KD10a', 2, -1], p), piedO, { sens: -1, pas: 43 }) + fin(p, axe1, { sens: -1, f: 60 });
}

// --- 3. Voie centrale fermée : les deux sens passent à droite du chantier -----------------------------------------------------------
function voieCentrale(o) {
  const r = route({ x0: 122, n: 3, voie: 34, accotement: 14, axes: ['continue', 'tirets'] }), p = lire(o, ['70']), [, a, b] = r.l, c = r.v[1];
  const pied = 390, tete = 322, barrage = 313, k2bas = 278, haut = 222, k2 = 212, front = 166, B21 = () => PANNEAUX.B21a1(0, 0).replace(mat(0, 0), '');
  let s = r.svg + efface(a, front - 6, tete) + efface(b, front - 6, tete) + zone(a + 5, haut + 1, b - 5, k2bas - 10) + k5c(a, front + 10, barrage - 8) + k5c(b, front + 10, barrage - 8);
  s += biseau([a + 2, pied], [b, tete], 'B21a1', { parts: [0, .5], k: .68, pas: 10 }) + k8(a, b, barrage, 1) + finDeChantier(() => barriere(a, b, k2bas) + barriere(a, b, k2)) + k8(a, b, front, -1);
  s += trajetBlanc([[r.v[0], 14], [r.v[0], 556]]) + trajetBlanc([[r.v[2], 556], [r.v[2], 14]]) + trajetBlanc([[c, 556], [c, 468], [r.v[2] - 6, 404]]) + circule(c, 60);
  s += agrandi(c, front - 18, .8, tourne(0, 0, 180, avec({ sens: 'oppose' }, B21)));
  s += note(NOTE, 376, '2 B21a1', { px: (a + b) / 2 + 10, py: 358 }) + note(NOTE, 348, 'K5a', { px: b - 6, py: 339 }) + note(NOTE, barrage + 9, 'K8', { px: b + 1, py: barrage + 1 }) + note(NOTE, k2 + 3, 'K2 fin de chantier', { px: b + 1, py: k2 });
  s += note(NOTE, 249, 'zone de travaux', { px: b - 9, py: 246 }) + vide(barrage - 6, k2bas) + note(NOTE, 193, 'K5c', { px: b + 3, py: 190 });
  s += note(102, front - 15, 'B21a1 ↓', { px: c - 11, py: front - 18, ancre: 'end' }) + note(102, front + 3, 'K8 ↓', { px: a - 1, py: front, ancre: 'end' });
  s += texte(102, 188, ['conseil :', '50 m vides'], 'end') + distance(front + 6, k2 - 6, '', 110) + note(102, 246, 'K5c', { px: a - 3, py: 243, ancre: 'end' }) + note(102, k2bas + 3, 'K2 fin de chantier ↓', { px: a - 1, py: k2bas, ancre: 'end' });
  s += distance(pied, tete, 'biseau', 74);
  s += annonce(approche(['KD10a', 'KD10a', 2, -1], p), pied, { pas: 51 }) + fin(p, k2);
  return s + annonce(approche(['AK3', 'AK3'], p), front, { sens: -1, pas: 48 }) + fin(p, k2bas, { sens: -1 });
}

// --- 5. Alternat par feux au droit d'un carrefour ---------------------------------------------------------------------------------------
// La branche affluente débouche sur la voie restée libre : elle a son feu, ses panneaux, et un barrage en face d'elle.
function alternatCarrefour(o) {
  const r = route({ x0: 132, voie: 40, accotement: 16 }), p = lire(o, ['70', '50'], true), x = r.l[1], bord = r.xd - 1, [v0, v1] = r.v;
  const y = 306, feu = 398, front = 372, k2 = 202, b1 = 222, b2 = 262, m = (b1 + b2) / 2, oppose = 176;                    // y : panneaux de la route affluente, sous la branche, à la droite du conducteur
  let s = r.svg + rect(0, b1 - 10, r.ag[1] - 3, b2 + 10, HERBE) + rect(0, b1, r.xg + 3, b2, GRIS) + `<line x1="4" y1="${m}" x2="104" y2="${m}" stroke="${BLANC}" stroke-width="1.8" stroke-dasharray="10 8"/>`;
  s += efface(x, k2 - 6, front + 6) + zone(x + 6, k2 + 11, bord - 1, front - 10) + k5c(x + 1, k2 + 7, b1 - 3) + k5c(x + 1, b2 + 4, front - 5) + tourne(x + 1, m, 90, barriere(x + 1 - 20, x + 1 + 20, m)) + finDeChantier(() => barriere(x, bord, k2)) + k8(x, bord, front, -1);
  s += trajetBlanc([[v0, 24], [v0, 556]]) + surRoute(v0, 15, 'passe') + trajetBlanc([[v1, 556], [v1, 416]]) + surRoute(v1, 405, 'attend') + trajetBlanc([[4, m + 11], [74, m + 11]]) + surRoute(95, m + 14, 'attend');
  const un = (a, b, couleur) => agrandi(a, b, 1.25, kr11(0, 0, couleur));
  s += un(r.ad[1] + 6, feu, 'rouge') + note(NOTE, feu + 4, 'KR11 rouge') + avec({ sens: 'oppose' }, () => un(r.ag[0] - 7, oppose, 'vert')) + note(97, oppose - 9, 'KR11 vert ↓', { ancre: 'end' });
  s += avec({ sens: 'autre' }, () => un(103, y, 'rouge')) + texte(103, y + 38, ['KR11', 'rouge →'], 'middle');
  s += note(NOTE, front + 3, 'K8', { px: bord + 1, py: front }) + note(NOTE, k2 + 3, 'K2 fin de chantier', { px: bord + 1, py: k2 }) + note(NOTE, m + 3, 'K2 face à la branche', { px: x + 5, py: m }) + note(NOTE, 319, 'zone de travaux', { px: bord - 6, py: 316 }) + note(NOTE, 289, 'K5c', { px: x + 4, py: 286 });
  const arrive = [['AK17', 'AK17 →'], ...(p.finale ? [['B14', 'B14 →', p.finale]] : [])];
  s += selon('AK5 →', () => PANNEAUX.AK5(18, y)) + t(18, y + 36, 'AK5 →', { taille: 9, ancre: 'middle' }) + surUnMat(() => arrive.map(([c, e, ...a], i) => selon(e, () => PANNEAUX[c](60, y + 29 * i, ...a))).join('')) + texte(60, y + 36 + 29 * (arrive.length - 1), arrive.map(q => q[1]), 'middle');
  s += `<path d="M18 282 L103 282 M18 278 L18 286 M60 278 L60 286 M103 278 L103 286" stroke="${ENCRE}" stroke-width="1"/>` + [39, 85].map(a => t(a, 294, 'd', { taille: 10, ancre: 'middle', couleur: ENCRE })).join('');
  const annonces = [{ p: [['AK5', 'AK5']] }, ...signePuis(['AK17', 'AK17'], p)];
  s += distance(feu, front, '', COTE_D) + t(COTE_D - 4, (feu + front) / 2 + 4, '30 m', { taille: 10, ancre: 'end', couleur: ENCRE }) + distance(k2, oppose, '30 m', COTE_G);
  // ceux qui quittent la route par la branche y trouvent la fin des prescriptions, à leur droite
  if (p.fin) s += rang(194, [['B31', `${p.fin} ←`]], { d: 52, gauche: false, cote: '50 m' });
  return s + annonce(annonces, feu, { pas: 48 }) + annonce(annonces, oppose, { sens: -1, pas: 50 }) + fin(p, k2) + fin(p, front, { sens: -1, f: 60 });
}

// --- 6 et 7. Chantiers mobiles : l'engin porte la signalisation ------------------------------------------------------------------------------
// Un arrêté qui limite la vitesse ou le dépassement ajoute ses panneaux aux deux bouts de la section, précédés d'un AK5.
const engin = (x, y) => agrandi(x, y, 1.4, vehicule(0, 0, { ak5: true }));
const SOL = 540;                                                    // le premier de ces panneaux, en bas de la feuille
const section = (p, x, ak5) => { const l = prescrits(p), pas = l.length > 2 ? 42 : PAS; return l.length ? annonce([{ p: [['AK5', 'AK5']], ...ak5 }, ...l], SOL - pas * (l.length + 1), { x, pas, dernier: '' }) : ''; };

function mobileAccotement(o) {
  const r = route({ x0: 104, voie: 42, accotement: 36 }), c = (r.ad[0] + r.ad[1]) / 2, p = lire(o, [], true), y = 300, x = 272;
  let s = r.svg + trajetBlanc([[r.v[1], 556], [r.v[1], 14]]) + trajetBlanc([[r.v[0], 14], [r.v[0], 556]]);
  s += engin(c, y) + ouvrier(c, 246) + pictos.trait(`M${c} 222 L${c} 176 M${c - 5} 183 L${c} 176 L${c + 5} 183`, ENCRE, 2.4);
  s += note(236, 196, 'le chantier avance') + `<line x1="${c + 15}" y1="${y}" x2="${x - 20}" y2="${y}" stroke="${ENCRE}" stroke-width=".8"/>` + ak5Feux(x, y - 2);
  s += texte(236, y + 32, ['sur l’engin : AK5', 'à trois feux KR2, visible', 'de l’avant et de l’arrière']) + texte(4, y - 4, ['sens opposé :', 'aucun panneau']);
  return s + section(p, x) + fin(p, 100, { x, trait: false });
}

function mobileVoie(o) {
  const r = route({ x0: 112, voie: 42, accotement: 30 }), [v0, v1] = r.v, c = (r.ad[0] + r.ad[1]) / 2, p = lire(o, [], true), y = 228, x = 264, avant = 84, arriere = 388;
  let s = r.svg + trajetBlanc([[v0, 24], [v0, 556]]) + surRoute(v0, 15, 'passe') + trajetBlanc([[v1, 556], [v1, 304]]) + surRoute(v1, 293, 'attend');
  s += engin(v1, y) + circule(v1, 170) + selon('véhicule d’accompagnement* ↓', () => vehicule(c, avant, { ak5: true })) + selon('véhicule d’accompagnement*', () => vehicule(c, arriere, { ak5: true }));
  s += agrandi(c, 284, 1.15, selon('K10*', () => k10(0, 0, 'rouge'))) + note(236, 288, 'K10* rouge') + agrandi(r.ag[0] + 11, 172, 1.15, selon('K10* ↓', () => k10(0, 0, 'vert'))) + note(78, 176, 'K10* vert ↓', { ancre: 'end' });
  s += `<line x1="${v1 + 15}" y1="${y - 8}" x2="${x - 18}" y2="${y - 8}" stroke="${ENCRE}" stroke-width=".8"/>` + ak5Feux(x, y - 12) + agrandi(x, y + 19, 1.1, avec({ facultatif: true, porte: true }, () => flecheLumineuse(0, 0, -1))) + texte(x + 23, y - 12, ['AK5 à trois', 'feux KR2']) + t(x + 23, y + 22, 'KR42*', { taille: 9 });
  s += texte(236, 178, ['sur l’engin :']) + note(236, 163, 'l’engin avance', { px: v1 + 6, py: 160 });
  s += texte(236, avant - 2, ['véhicule', 'd’accompagnement* ↓']) + texte(236, arriere - 2, ['véhicule', 'd’accompagnement*']);
  s += cote(12, avant, y - 24, ['moins de', '300 m'], { y: 128 }) + cote(12, y + 24, arriere, ['moins de', '300 m']);
  const seul = !prescrits(p).length, sol = seul ? 506 : SOL;
  s += seul ? rang(sol, [['AK5', 'AK5*']], { d: x, gauche: false }) + selon('AK5*', () => km9(x, sol, 'CHANTIER MOBILE')) : section(p, x, { plaque: 'CHANTIER MOBILE' });
  return s + cote(COTE_D, y + 24, sol, ['150 à', '500 m'], { ancre: 'end', y: 332 }) + fin(p, 100, { x, trait: false });
}

// --- 8. Déviation des poids lourds ---------------------------------------------------------------------------------------------------------------
// Ni K2, ni B0, ni « ROUTE BARRÉE » : la route reste ouverte aux autres. Aucune limite de vitesse n'est dessinée, quelle que soit o.
function deviationPoidsLourds(_o = {}) {
  const routes = [[64, 0, 104, 568], [230, 96, 270, 568], [64, 96, 360, 136], [64, 336, 270, 376]];
  let s = routes.map(([a, b, c, d]) => (d - b > c - a ? rect(a - 8, b, c + 8, d, HERBE) : rect(a - 8, b - 8, c + (c < 360 ? 8 : 0), d + 8, HERBE))).join('') + routes.map(q => rect(...q, GRIS)).join('');
  const axe = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${BLANC}" stroke-width="1.6" stroke-dasharray="10 9"/>`;
  s += axe(84, 4, 84, 88) + axe(84, 144, 84, 328) + axe(84, 384, 84, 566) + axe(250, 144, 250, 328) + axe(250, 384, 250, 566) + axe(112, 116, 222, 116) + axe(278, 116, 358, 116) + axe(112, 356, 222, 356);
  s += trajetBlanc([[94, 560], [94, 366], [260, 366], [260, 106], [94, 106], [94, 12]]) + circule(94, 300) + circule(94, 200) + circule(74, 250, 'bas') + circule(74, 170, 'bas');
  s += texte(52, 240, ['section', 'interdite aux', 'poids lourds'], 'end') + note(116, 209, 'autres véhicules', { px: 99, py: 206 }) + texte(116, 160, ['autre sens : mêmes', 'panneaux, trajet inverse']) + texte(284, 270, ['itinéraire', 'des poids', 'lourds']);
  // présignalisation
  s += selon('KC1*', () => kc1(152, 540, ['DÉVIATION', 'POIDS LOURDS'], { l: 66 })) + t(194, 543, 'KC1*', { taille: 9 }) + kd42b(151, 474) + t(192, 477, 'KD42b', { taille: 9 });
  s += rang(412, [['B8', 'B8*']], { d: 152, gauche: false }) + selon('B8*', () => panonceau(152, 413, '200 m', { l: 30 })) + t(171, 434, 'M1', { taille: 9 });
  s += distance(540, 474, 'd', 28) + distance(474, 412, 'd', 28) + distance(412, 376, 'd', 28);
  // entrée de la section interdite, et l'autre bout
  s += PANNEAUX.B8(158, 244) + t(175, 247, 'B8', { taille: 9 }) + selon('M4f*', () => panonceau(158, 245, '… t', { l: 26 })) + t(175, 267, 'M4f*', { taille: 9 }) + selon('M9z*', () => panonceau(158, 258, 'SAUF DESSERTE LOCALE', { l: 96 })) + t(158, 292, 'M9z*', { taille: 9, ancre: 'middle' });
  s += kd22b(154, 312, 1) + t(193, 315, 'KD22b', { taille: 9 }) + selon('B8 ↓', () => PANNEAUX.B8(28, 168)) + t(28, 206, 'B8 ↓', { taille: 9, ancre: 'middle' });
  // jalonnement, chaque signal face au conducteur
  s += tourne(297, 366, 90, kd22b(297, 366, -1)) + t(297, 416, 'KD22b', { taille: 9, ancre: 'middle' }) + kd43b(319, 222, -1) + t(319, 209, 'KD43b', { taille: 9, ancre: 'middle' });
  s += kd22b(250, 66, -1) + t(250, 53, 'KD22b', { taille: 9, ancre: 'middle' }) + tourne(40, 106, -90, kd22b(40, 106, 1)) + t(40, 64, 'KD22b', { taille: 9, ancre: 'middle' });
  s += compte('KD69', plaqueKD, () => ({ facultatif: true }))(158, 66, 74, 15) + t(158, 69, 'Fin de déviation', { taille: 8, ancre: 'middle', gras: true }) + t(158, 53, 'KD69*', { taille: 9, ancre: 'middle' });
  return s + `<path d="M104 34 L158 34 M104 30 L104 38 M158 30 L158 38" stroke="${ENCRE}" stroke-width="1"/>` + t(131, 27, '100 à 200 m', { taille: 9, ancre: 'middle', couleur: ENCRE });
}

const pied = PIED_BIDIRECTIONNELLES, sansFin = PIED_BIDIRECTIONNELLES_SANS_FIN;
export const SCHEMAS_BIDIRECTIONNELLES = [
  { id: 'accotement', titre: 'Chantier sur l’accotement, la chaussée reste libre',
    resume: 'Les véhicules gardent leurs voies ; seul le sens qui longe le chantier est averti.',
    panneaux: ['KC1', 'AK5', 'KM9', 'K5b', 'K2'], pied, dessin: accotement },
  { id: 'trois-voies-laterale', titre: 'Route à trois voies, voie de droite fermée du côté à deux voies',
    resume: 'Le sens du chantier garde la voie centrale ; l’autre sens garde sa voie.',
    panneaux: ['AK5', 'KD10a', 'B3', 'B14', 'B21a2', 'K5a', 'K8', 'K5c', 'K2', 'B31'], pied, dessin: o => voieLaterale(o, 3) },
  { id: 'trois-voies-laterale-seule', titre: 'Route à trois voies, voie de droite fermée du côté à une seule voie',
    resume: 'Le sens du chantier passe sur la voie centrale ; l’autre sens, qui avait deux voies, n’en garde qu’une.',
    panneaux: ['AK5', 'KD8', 'KD10a', 'B3', 'B14', 'B21a2', 'B21a1', 'K5a', 'K8', 'K5c', 'K2', 'B31'], pied, dessin: voieLateraleSeule },
  { id: 'trois-voies-centrale', titre: 'Route à trois voies, voie centrale fermée',
    resume: 'Chaque sens garde sa voie de droite et laisse le chantier à sa gauche.',
    panneaux: ['AK5', 'KD10a', 'AK3', 'B3', 'B14', 'B21a1', 'K5a', 'K8', 'K5c', 'K2', 'B31'], pied, dessin: voieCentrale },
  { id: 'quatre-voies-laterale', titre: 'Route à quatre voies sans terre-plein, voie de droite fermée',
    resume: 'On se rabat sur la voie de gauche de son sens ; l’autre sens garde ses deux voies.',
    panneaux: ['AK5', 'KD10a', 'B3', 'B14', 'B21a2', 'K5a', 'K8', 'K5c', 'K2', 'B31'], pied, dessin: o => voieLaterale(o, 4) },
  { id: 'alternat-carrefour', titre: 'Circulation alternée par feux au droit d’un carrefour',
    resume: 'Chaque sens et la route affluente ont leur feu ; un seul des trois passe à la fois.',
    panneaux: ['AK5', 'AK17', 'B14', 'KR11', 'K8', 'K5c', 'K2', 'B31'], pied, dessin: alternatCarrefour },
  { id: 'mobile-accotement', titre: 'Chantier mobile sur l’accotement',
    resume: 'L’engin porte la signalisation et avance avec le chantier ; les deux voies restent libres.',
    panneaux: ['AK5', 'KR2'], pied, dessin: mobileAccotement },
  { id: 'mobile-voie-bidirectionnelle', titre: 'Chantier mobile qui occupe une voie',
    resume: 'L’engin porte la signalisation ; au besoin, deux agents font passer un sens, puis l’autre.',
    panneaux: ['AK5', 'KM9', 'K10', 'KR2', 'KR42'], pied, dessin: mobileVoie },
  { id: 'deviation-poids-lourds', titre: 'Déviation des poids lourds, route ouverte aux autres véhicules',
    resume: 'Les poids lourds quittent la route au carrefour et la retrouvent plus loin ; les autres continuent.',
    panneaux: ['KC1', 'KD42b', 'B8', 'M1', 'KD22b', 'M4f', 'M9z', 'KD43b', 'KD69'], pied: sansFin, dessin: deviationPoidsLourds },
];
