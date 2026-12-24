// Schémas de principe des routes à chaussées séparées, famille « voies fermées » (23/12/2026) : une voie, deux voies ou la
// bande d'arrêt d'urgence fermées, flèches lumineuses de rabattement, entrée et sortie maintenues. DESSINÉS ICI par
// InfraCarto avec la boîte à outils dessin-routes.mjs ; aucune planche d'un guide n'est reprise. Pur : chaînes SVG.
//
// Règles : IISR, 8e partie, art. 122 B (balisage d'un divergent, d'un convergent), 124 (AK5 d'abord ; biseau de cônes avec
// B21a ; un biseau par voie ; K2 « fin de chantier »), 126 A (vitesses, paliers), 130 C (accotement et bande d'arrêt
// d'urgence), 130 D (usagers d'une bretelle informés), 133 A, B et D (répétition à gauche ; 800, 600 et 200 m ; biseau de
// 150 m ; 400 m entre deux biseaux), 133 F (flèches lumineuses). Composé par nous : la place des B14 et du B3, le nombre de B21a
// (trois par biseau), les 50 m vides avant les travaux (un conseil), et toute la partie « entrée et sortie ».
//
// Signes absents de la boîte à outils, dessinés ici : piquets K5b, panonceau KM9 sur deux lignes, bretelle courte (raccord).
//
// cote : 1, voies fermées à droite (on se rabat vers la gauche : B21a2) ; -1, voies fermées à gauche (B21a1).
import { chaussee, flr, approcheVoie, finPrescription, prescriptions, limites, rang, biseau, kc1, feuxKR2, m9c, trajetBlanc, k8, k5c, cones, barriere, zone, distance, panonceau, t, PANNEAUX, COL_R, PIED_SEPAREES, ZONE_VIDE } from './dessin-routes.mjs';
import { avec, finDeChantier, noter, selon, texte } from './releve.mjs';

const TRAIT = '#334155';
// Mention de 9 px sur une ou plusieurs lignes ; repère : la même, avec un trait de rappel vers (px, py)
const mention = (x, y, lignes, ancre = 'start') => [].concat(lignes).map((l, i) => t(x, y + 10 * i, l, { taille: 9, ancre })).join('');
const repere = (x, y, lignes, px, py, ancre = 'start') => `<line x1="${ancre === 'end' ? x + 2 : x - 2}" y1="${y - 3}" x2="${px}" y2="${py}" stroke="${TRAIT}" stroke-width=".8"/>` + mention(x, y, lignes, ancre);
// Distance au bord droit de la feuille : son texte est à gauche du trait
const coteDroite = (y1, y2, lignes, x = 353) => distance(y1, y2, '', x) + mention(x - 5, (y1 + y2) / 2 + 3 - 5 * (lignes.length - 1), lignes, 'end');
// Les 50 m vides avant les travaux : un repère sur la chaussée fermée et le conseil, plus court dans la marge de gauche
const vide = (y1, y2, x, xt, D, y) => distance(y1, y2, '', x) + mention(xt, y, D ? ZONE_VIDE : ['conseil :', '50 m vides', 'au moins'], D ? 'start' : 'end');
// Nature des travaux, au début du chantier : facultatif (art. 124 A)
const natureTravaux = (x, y) => selon('KC1*', () => kc1(x, y, ['TRAVAUX', 'DE …'], { l: 54 })) + t(x + 31, y + 3, 'KC1*', { taille: 9 });
const coteBiseau = (y1, y2, x, longueur = '150 m') => distance(y1, y2, longueur, x) + t(x + 4, (y1 + y2) / 2 - 7, 'biseau', { taille: 9, couleur: TRAIT });
const contourner = cote => (cote > 0 ? 'B21a2' : 'B21a1');
// Rangs d'approche : sans prescription, le rang de 400 m disparaît et les trois autres se répartissent
const rangs = (o, defaut, ys) => { const p = prescriptions(o, defaut); return p.finale || p.b3 ? ys : [ys[0], (ys[0] + ys[3]) / 2, 0, ys[3]]; };
// Trajectoires : voies ouvertes, tout droit ; voie fermée i, rabattue vers la voie j à la hauteur y
const toutDroit = (x, haut = 14) => trajetBlanc([[x, 558], [x, haut]]);
const rabattu = (c, i, j, y) => trajetBlanc([[c.v[i], 558], [c.v[i], y + 56], [c.v[j] + Math.sign(i - j) * 5, y]]);
// Bande d'arrêt d'urgence, flèches : aucune prescription sans l'arrêté ; s'il en porte une, ses rangs, du plus lointain au plus
// proche, et l'AK5 qui les précède perd son étoile (art. 124 A). b3 : montrer « B3* » si l'arrêté fixe une vitesse sans parler de dépassement
const rangsArrete = (o, b3 = false) => {
  const p = prescriptions(o, []), interdit = o?.depassement === undefined && !(b3 && p.finale) ? null : p.b3, dernier = [p.finale ? ['B14', 'B14', p.finale] : null, interdit].filter(Boolean);
  return [...p.limites.slice(0, -1).map(v => [['B14', 'B14', v]]), ...(dernier.length ? [dernier] : [])];
};

// --- Une voie fermée, à droite ou à gauche, sur deux ou trois voies -----------------------------------------------------
// b3 : l'interdiction montrée quand l'arrêté n'en parle pas ; s'il reste deux voies, elle ne vise que les poids lourds
function voieFermee({ n = 2, cote = 1, gauche = true, defaut = ['110', '90'], b3 = 'B3' } = {}) {
  const Y = { pied: 334, tete: 242, bas: 192, haut: 102, k2: 91, fin: 40 }, D = cote > 0;
  const c = chaussee(n > 2 ? { n, voie: 34, x0: 84 } : { n, voie: 46, x0: 88 });
  const i = D ? n - 1 : 0, j = i - cote, a = D ? c.l[i] + 3.5 : c.l[1] - 3.5, bord = D ? c.xb - 3 : c.x0 + 3;       // a : ligne des balises
  const [x1, x2] = [Math.min(a, bord), Math.max(a, bord)], xn = D ? c.xb + 14 : c.xt - 6, ancre = D ? 'start' : 'end', xc = D ? 12 : c.xb + 22;
  return o => c.svg
    + c.v.map((x, k) => (k === i ? '' : toutDroit(x))).join('') + rabattu(c, i, j, Y.pied + 14)
    + zone(x1 + 5, Y.haut, x2 - 1, Y.bas) + k5c(a, Y.haut - 4, Y.tete - 14) + biseau([bord - cote * 5, Y.pied], [a, Y.tete], contourner(cote)) + finDeChantier(() => barriere(x1, x2, Y.k2))
    + repere(xn, Y.k2 + 3, D ? 'K2 fin de chantier' : ['K2 fin de', 'chantier'], bord + cote * 2, Y.k2, ancre) + natureTravaux(COL_R.d + 8, 146)
    + (x2 - x1 - 6 < 45 ? repere(xn, 152, ['zone de', 'travaux'], bord + cote * -6, 149, ancre) : '')
    + repere(xn, Y.bas + 8, 'balises K5c', a + cote * 3, Y.bas + 5, ancre) + vide(Y.tete, Y.bas, D ? c.xb + 7 : c.x0 + 14, xn, D, Y.bas + (D ? 25 : 21))
    + repere(xn, (Y.pied + Y.tete) / 2 + 3, D ? [`3 ${contourner(cote)} : au début,`, 'au milieu, à la fin'] : [`3 ${contourner(cote)}`], (bord + a) / 2 + cote * 8, (Y.pied + Y.tete) / 2, ancre)
    + repere(xn, Y.pied - 17, 'cônes K5a', bord - cote * 15, Y.pied - 19, ancre)
    + coteBiseau(Y.pied, Y.tete, xc) + (gauche ? '' : mention(8, 470, ['panneaux', 'répétés à', 'gauche si', 'besoin']))
    + approcheVoie(rangs(o, defaut, [541, 484, 427, 370]), { n, cote, o, gauche, defaut, b3 })
    + suite(o, defaut, Y, xc);
}
// Fin de prescription et sa distance f, comptée depuis le K2
const suite = (o, defaut, Y, xc) => (prescriptions(o, defaut).fin ? finPrescription(Y.fin, o, { defaut }) + distance(Y.k2, Y.fin, 'f', xc) : '');

// --- Trois voies, deux fermées : un biseau par voie, 400 m au moins entre les deux ---------------------------------------
// Avant le premier biseau, deux voies restent : première limite (ou les deux premières, s'il y en a trois) et interdiction aux poids
// lourds. À sa fin, 400 m avant le second : dernière limite, et B3 pour tous si l'arrêté laisse le choix ; une interdiction qu'il fixe est posée une fois, dès le début.
function deuxVoiesFermees({ cote = 1, defaut = ['110', '90'] } = {}) {
  const Y = { pied: 376, tete: 308, rang: 303, kd: 253, pied2: 222, tete2: 154, bas: 118, haut: 76, k2: 66, fin: 26 }, D = cote > 0;
  const c = chaussee({ n: 3, voie: 34, x0: 84 }), [i, m, j] = D ? [2, 1, 0] : [0, 1, 2];
  const a1 = D ? c.l[2] + 3.5 : c.l[1] - 3.5, a2 = D ? c.l[1] + 3.5 : c.l[2] - 3.5, bord = D ? c.xb - 3 : c.x0 + 3;
  const [x1, x2] = [Math.min(a2, bord), Math.max(a2, bord)], xn = D ? c.xb + 12 : c.xt - 6, ancre = D ? 'start' : 'end', B = contourner(cote);
  return o => {
    const p = prescriptions(o, defaut, 'B3a'), [haute, premiere, seconde] = limites(p), libre = o?.depassement === undefined;
    const suivant = [seconde ? ['B14', 'B14', seconde] : null, libre ? ['B3', 'B3*'] : null].filter(Boolean);
    const ys = rangs(o, defaut, [543, 498, 453, 408]);
    const milieu = [premiere ? ['B14', 'B14', premiere] : null, p.b3].filter(Boolean), kd = ['KD10a', 'KD10a', 3, cote];
    return c.svg
      + toutDroit(c.v[j]) + rabattu(c, m, j, Y.pied2 + 12) + rabattu(c, i, m, Y.pied + 12)
      + zone(x1 + 5, Y.haut, x2 - 1, Y.bas) + k5c(a1, Y.pied2 + 14, Y.tete - 12) + k5c(a2, Y.haut - 4, Y.tete2 - 12) + finDeChantier(() => barriere(x1, x2, Y.k2))
      + biseau([bord - cote * 5, Y.pied], [a1, Y.tete], B, { k: .68, pas: 10 }) + biseau([a1, Y.pied2], [a2, Y.tete2], B, { k: .68, pas: 10 })
      + repere(xn, Y.k2 + 3, D ? 'K2 fin de chantier' : ['K2 fin de', 'chantier'], bord + cote * 2, Y.k2, ancre) + natureTravaux(COL_R.d + 8, 95)
      + repere(xn, Y.bas + 13, 'balises K5c', a2 + cote * 3, Y.bas + 10, ancre) + vide(Y.tete2, Y.bas, D ? c.xb + 5 : c.x0 + 12, xn, D, Y.bas + (D ? 29 : 25))
      + repere(xn, (Y.pied2 + Y.tete2) / 2 + 3, `3 ${B}`, (a1 + a2) / 2 + cote * 8, (Y.pied2 + Y.tete2) / 2, ancre)
      + repere(xn, (Y.pied + Y.tete) / 2 + 3, `3 ${B}`, (bord + a1) / 2 + cote * 7, (Y.pied + Y.tete) / 2, ancre)
      + repere(xn, Y.pied - 12, 'cônes K5a', bord - cote * 14, Y.pied - 14, ancre)
      + coteDroite(Y.pied, Y.tete, ['biseau', '150 m']) + coteDroite(Y.tete, Y.pied2, ['400 m', 'au moins']) + coteDroite(Y.pied2, Y.tete2, ['biseau', '150 m'])
      + rang(ys[0], [['AK5', 'AK5']], { cote: '800 m', plaque: 'VOIE FERMÉE', feux: 1 }) + rang(ys[1], [kd, ...(haute ? [['B14', 'B14', haute]] : [])], { plaque: '600 m' }) + (milieu.length ? rang(ys[2], milieu, { gauche: false, cote: '400 m' }) : '') + rang(ys[3], [kd], { plaque: '200 m' })
      + (suivant.length ? rang(Y.rang, suivant, { gauche: false }) : '') + rang(Y.kd, [['KD10a', 'KD10a', 2, cote]], { plaque: '200 m' })
      + (p.fin ? finPrescription(Y.fin, o, { defaut }) + distance(Y.k2, Y.fin, 'f', D ? 12 : 233) : '');
  };
}

// --- Bande d'arrêt d'urgence fermée : ni voie supprimée, ni prescription en principe (art. 130 C) ---------------------------
// Piquets K5b, le long d'une verticale : plus fins que les balises K5c
const k5b = (x, y1, y2, pas = 15) => { noter('K5b', { symbole: true }); let s = ''; for (let y = y1; y <= y2; y += pas) s += `<rect x="${x - 1.5}" y="${y - 9}" width="3" height="10" fill="#dc2626"/><rect x="${x - 1.5}" y="${y - 6.5}" width="3" height="2.6" fill="#fff"/><ellipse cx="${x}" cy="${y + 1.6}" rx="3.4" ry="1.5" fill="#1f2937"/>`; return s; };
// Panonceau KM9 sur deux lignes, sous un AK5 centré en (x, y)
const km9 = (x, y, lignes) => noter('KM9', texte(lignes)) || `<rect x="${x - 30}" y="${y + 15}" width="60" height="19" rx="1.5" fill="#facc15" stroke="#111" stroke-width=".8"/>${lignes.map((l, i) => t(x, y + 22.6 + 8 * i, l, { taille: 7, ancre: 'middle', gras: true })).join('')}`;
function bandeFermee(o) {
  const Y = { pied: 372, tete: 300, bas: 250, haut: 126, k2: 114, fin: 52 }, c = chaussee({ voie: 42, bau: 38, x0: 88 }), a = c.xd + 5, bord = c.xb - 3;
  const lus = rangsArrete(o), l = [[['AK5', lus.length ? 'AK5' : 'AK5*']], ...lus];
  const ys = { 1: [500], 2: [526, 440], 3: [530, 472, 416], 4: [533, 482, 435, 388] }[l.length];
  return c.svg + toutDroit(c.v[0]) + toutDroit(c.v[1])
    + cones(bord, Y.pied, a, Y.tete, 6) + zone(a + 5, Y.haut, bord, Y.bas) + k5b(a, Y.haut + 4, Y.tete - 8) + selon('K2*', () => finDeChantier(() => barriere(a, bord, Y.k2)))
    + repere(c.xb + 14, Y.k2 + 3, 'K2* fin de chantier', bord + 2, Y.k2) + repere(c.xb + 14, 206, 'zone de travaux', bord - 3, 203) + natureTravaux(COL_R.d + 10, 160)
    + repere(c.xb + 14, Y.bas + 8, 'piquets K5b', a + 4, Y.bas + 5) + vide(Y.tete, Y.bas, c.xb + 7, c.xb + 14, true, Y.bas + 25) + repere(c.xb + 14, Y.pied - 22, 'cônes K5a', bord - 6, Y.pied - 20)
    + distance(Y.pied, Y.tete, '50 m', 12) + t(16, (Y.pied + Y.tete) / 2 - 7, 'biseau', { taille: 9, couleur: TRAIT }) + t(16, (Y.pied + Y.tete) / 2 + 14, 'au moins', { taille: 9, couleur: TRAIT })
    + l.map((q, i) => rang(ys[i], q, { gauche: false, cote: `${200 * (l.length - i)} m`, feux: i ? 0 : 1 })).join('') + selon(l[0][0][1], () => km9(COL_R.d, ys[0], ['BANDE D’ARRÊT', 'FERMÉE']))
    + (lus.length ? suite(o, [], Y, 12) : '');
}

// --- Flèches lumineuses de rabattement : elles remplacent l'approche et le biseau (art. 133 F) -------------------------------
// Ici, les trois feux de l'AK5 servent de jour comme de nuit : comptés
function fleches(o) {
  const Y = { flr1: 392, flr2: 284, bas: 214, haut: 122, k2: 111, fin: 46 }, c = chaussee({ voie: 46, x0: 88 }), a = c.l[1] + 3.5, bord = c.xb - 3, d = COL_R.d;
  const l = rangsArrete(o, true), ys = { 0: [500], 1: [526, 462], 2: [540, 494, 448], 3: [541, 503, 466, 429] }[l.length];
  return c.svg + toutDroit(c.v[0]) + trajetBlanc([[c.v[1], 558], [c.v[1], 424], [c.v[0] + 5, 336]])
    + flr(c.xd, Y.flr1, -1) + flr(c.v[1], Y.flr2, -1)
    + cones(a, Y.flr2 + 18, a, Y.haut, 9) + zone(a + 5, Y.haut, bord, Y.bas) + finDeChantier(() => barriere(a, bord, Y.k2))
    + repere(c.xb + 14, Y.k2 + 3, 'K2 fin de chantier', bord + 2, Y.k2) + repere(c.xb + 14, Y.bas + 23, 'cônes K5a', a + 4, Y.bas + 20)
    + repere(c.xb + 14, Y.flr2, ['FLR de position,', 'dans l’axe de la voie'], c.v[1] + 14, Y.flr2 - 3)
    + repere(c.xb + 14, Y.flr1 - 2, ['FLR d’avertissement,', 'à cheval sur la bande de rive'], c.xd + 14, Y.flr1 - 5)
    + `<rect x="${c.xb + 11}" y="143" width="${356 - c.xb - 11}" height="47" rx="3" fill="#fff" stroke="${TRAIT}" stroke-width="1"/>` + t(c.xb + 17, 155, 'Moins de 24 heures', { taille: 9, gras: true }) + mention(c.xb + 17, 169, ['Interdit par brouillard,', 'pluie, neige ou verglas'])
    + distance(Y.flr1, Y.flr2, '150 à', 12) + t(16, (Y.flr1 + Y.flr2) / 2 + 15, '200 m', { taille: 10, couleur: TRAIT }) + distance(Y.flr2, Y.bas, '50 à', 12) + t(16, (Y.flr2 + Y.bas) / 2 + 15, '150 m', { taille: 10, couleur: TRAIT }) + mention(8, Y.bas - 26, ['50 m vides :', 'un conseil'])
    + selon(l.length ? 'AK5' : 'AK5*', () => PANNEAUX.AK5(d - 22, ys[0]) + feuxKR2(d - 22, ys[0], {})) + selon('KD10a*', () => PANNEAUX.KD10a(d + 12, ys[0], 2, 1) + panonceau(d + 12, ys[0] + 2, '300 m', { jaune: true, l: 28 }))
    + mention(d + 32, ys[0] - 9, [l.length ? 'AK5' : 'AK5*', 'KD10a*']) + t(d + 32, ys[0] + 11, '300 à 600 m', { taille: 8, couleur: '#475569' }) + t(d + 32, ys[0] + 20, 'avant la 1re FLR', { taille: 8, couleur: '#475569' }) + l.map((q, i) => rang(ys[i + 1], q, { gauche: false })).join('')
    + (l.length ? suite(o, [], Y, 12) : '');
}

// --- Voie de droite fermée, une entrée puis une sortie restent ouvertes ---------------------------------------------------------
// Bretelle raccordée au bord droit xb, de yNez (pointe de l'îlot) à yLoin ; sa partie droite va de yv à yFin. Dessinée ici : celle de la
// boîte à outils est trop haute pour en loger deux. axe : points du milieu, de la partie droite vers la chaussée.
function raccord(xb, yNez, yLoin, { xa, l = 24, yv, yFin }) {
  const courbe = (y, x) => [[x, yv], [x, yv + (y - yv) * .5], [xb + 8, y + (yv - y) * .3], [xb, y]], g = courbe(yNez, xa), d = courbe(yLoin, xa + l);
  const pt = (c, u) => [0, 1].map(k => (1 - u) ** 3 * c[0][k] + 3 * (1 - u) ** 2 * u * c[1][k] + 3 * (1 - u) * u * u * c[2][k] + u ** 3 * c[3][k]);
  const axe = Array.from({ length: 13 }, (_, i) => { const [p, q] = [pt(g, i / 12), pt(d, i / 12)]; return [0, 1].map(k => +((p[k] + q[k]) / 2).toFixed(1)); });
  const c = q => `C ${q.slice(1).map(z => z.map(v => v.toFixed(1)).join(' ')).join(', ')}`;
  return { svg: `<path d="M${xa} ${yFin} L${xa} ${yv} ${c(g)} L${xb} ${yLoin} ${c([...d].reverse())} L${xa + l} ${yFin} Z" fill="#9ca3af"/>`, axe };
}
// Sur la bretelle d'entrée, dans l'ordre : AK5, B3 si la route en a un (art. 130 D), limite propre à la bretelle, puis AB3a à
// l'insertion. Cette limite n'est chiffrée que si l'arrêté la fixe (o.bretelle) ; sans aucune limite dans l'arrêté, elle n'est pas montrée.
function entreeEtSortie(o) {
  const defaut = ['110', '90'], c = chaussee({ x0: 64, voie: 32, bdg: 5, bau: 16, tpc: 10 }), a = c.l[1] + 3.5, bord = c.xb - 2, d = 176, xg = 50, p = prescriptions(o, defaut), RB = 316;
  const Y = { pied: 400, tete: 344, k2: 48, fin: 17 }, ys = rangs(o, defaut, [543, p.limites.length > 2 ? 494 : 500, p.limites.length > 2 ? 455 : 458, 416]), rampe = { xa: 262, l: 24 };
  const E = { bas: 298, haut: 250, nez: 328, loin: 280 }, S = { bas: 184, haut: 138, nez: 104, loin: 150 };          // ouvertures : bas et haut sur la ligne des balises ; nez et loin au bord droit
  const entrant = raccord(c.xb, E.nez, E.loin, { ...rampe, yv: 438, yFin: 570 }), sortant = raccord(c.xb, S.nez, S.loin, { xa: 238, l: 24, yv: 22, yFin: 0 });
  const troncon = (bas, haut, k) => zone(a + 5, haut, bord, bas) + k8(a, bord, k, -1);
  const limiteBretelle = o?.bretelle ? ['B14', 'B14', o.bretelle] : p.finale ? ['B14', 'B14*', '…'] : null, bretelle = [p.b3 ? [p.b3] : null, limiteBretelle ? [limiteBretelle] : null].filter(Boolean);
  const reperes = [['K2 fin de', Y.k2, a - 1], ['K8', 96, a - 1], ['K5c', 211, a - 3], ['K8', 242, a - 1], ['cônes K5a', E.bas, a - 4], ['3 B21a2', Y.tete, a - 11]];
  return c.svg + entrant.svg + sortant.svg
    + toutDroit(c.v[0]) + rabattu(c, 1, 0, Y.pied + 11)
    + trajetBlanc([[rampe.xa + 12, 558], ...entrant.axe.slice(0, -1), [c.v[0] + 5, 250]]) + trajetBlanc([[c.v[0] + 5, 182], ...sortant.axe.slice(0, -1).reverse(), [250, 8]])
    + k5c(a, E.bas + 6, Y.tete - 12) + biseau([bord - 3, Y.pied], [a, Y.tete], 'B21a2', { k: .66, pas: 9 })
    + cones(a, E.bas, bord, E.nez, 3) + cones(a, E.haut, bord, E.loin, 3) + k5c(a, S.bas + 8, E.haut - 6) + troncon(230, 192, 242)
    + cones(a, S.bas, bord, S.loin, 3) + cones(a, S.haut, bord, S.nez, 3) + k5c(a, Y.k2 + 6, S.haut - 6) + troncon(88, 56, 96) + finDeChantier(() => barriere(a, bord, Y.k2))
    + `<g transform="translate(${d - COL_R.d} 0)">${approcheVoie(ys, { o, gauche: false, defaut, feux: 2 })}${finPrescription(Y.fin, o, { defaut })}</g>`
    + avec({ rep: true }, () => PANNEAUX.AK5(COL_R.g, ys[0]) + feuxKR2(COL_R.g, ys[0]) + panonceau(COL_R.g, ys[0] + 2, 'VOIE FERMÉE', { jaune: true, l: 50.6 }) + [[ys[1], '600 m'], [ys[3], '200 m']].map(([y, m]) => PANNEAUX.KD10a(COL_R.g, y, 2, 1) + panonceau(COL_R.g, y + 2, m, { jaune: true, l: 28 })).join(''))
    + avec({ sens: 'autre' }, () => rang(ys[0], [['AK5', 'AK5']], { d: RB, gauche: false }) + feuxKR2(RB, ys[0]) + bretelle.map((l, i) => rang(ys[0] - 53 * (i + 1), l, { d: RB, gauche: false, cote: l[0][0] === 'B14' ? ['150 m', 'avant'] : '' })).join('')
      + PANNEAUX.AB3a(248, 306) + m9c(248, 308) + t(266, 309, 'AB3a', { taille: 9 }) + t(290, 330, 'M9c', { taille: 9 }))
    + (p.finale ? rang(262, [['B14', 'B14', p.finale]], { d: 176, gauche: false }) : '')
    + coteBiseau(Y.pied, Y.tete, 12) + (p.fin ? distance(Y.k2, Y.fin, 'f', 156) : '')
    + reperes.map(([l, y, x]) => repere(xg, y + 3, l, x, y, 'end')).join('') + mention(xg, Y.k2 + 13, 'chantier', 'end')
    + repere(170, 216, 'zone de travaux', bord - 5, 213) + mention(178, 158, ['150 m, à adapter']) + t(178, 147, 'sortie ouverte', { taille: 10, gras: true }) + mention(256, 270, ['150 m, à adapter']) + t(256, 259, 'entrée ouverte', { taille: 10, gras: true });
}

const entree = (id, titre, resume, panneaux, dessin) => ({ id, titre, resume, panneaux, pied: PIED_SEPAREES, dessin: (o = {}) => dessin(o || {}) });
const codes = cote => ['AK5', 'KD10a', 'B14', 'B3', 'K5a', contourner(cote), 'K5c', 'K2', 'B31'];

export const SCHEMAS_SEPAREES_VOIES = [
  entree('neutralisation-droite', 'Deux voies par sens : voie de droite fermée', 'Les véhicules se rabattent sur la voie de gauche, sur 150 m ; les panneaux d’annonce sont répétés à gauche.',
    codes(1), voieFermee({ cote: 1 })),
  entree('neutralisation-gauche', 'Deux voies par sens : voie de gauche fermée', 'Les véhicules se rabattent sur la voie de droite, sur 150 m ; les panneaux d’annonce sont répétés à gauche.',
    codes(-1), voieFermee({ cote: -1 })),
  entree('neutralisation-bau', 'Bande d’arrêt d’urgence fermée', 'Toutes les voies restent ouvertes ; en principe, ni limitation de vitesse ni interdiction de dépasser.',
    ['AK5', 'K5a', 'K5b', 'K2'], bandeFermee),
  entree('trois-voies-droite', 'Trois voies par sens : voie de droite fermée', 'Deux voies restent ouvertes ; les véhicules de la voie de droite se rabattent vers la gauche, sur 150 m.',
    codes(1), voieFermee({ n: 3, cote: 1, gauche: false, defaut: ['110'], b3: 'B3a' })),
  entree('trois-voies-gauche', 'Trois voies par sens : voie de gauche fermée', 'Deux voies restent ouvertes ; les véhicules de la voie de gauche se rabattent vers la droite, sur 150 m.',
    codes(-1), voieFermee({ n: 3, cote: -1, defaut: ['110'], b3: 'B3a' })),
  entree('trois-voies-deux-droites', 'Trois voies par sens : les deux voies de droite fermées', 'Une seule voie reste ouverte, à gauche ; un biseau par voie fermée, avec 400 m au moins entre les deux.',
    codes(1), deuxVoiesFermees({ cote: 1 })),
  entree('trois-voies-deux-gauches', 'Trois voies par sens : les deux voies de gauche fermées', 'Une seule voie reste ouverte, à droite ; un biseau par voie fermée, avec 400 m au moins entre les deux.',
    codes(-1), deuxVoiesFermees({ cote: -1 })),
  entree('neutralisation-fleches', 'Voie de droite fermée par flèches lumineuses, moins de 24 heures', 'Deux flèches lumineuses de rabattement remplacent l’annonce et le biseau, pour un chantier de moins de 24 heures.',
    ['AK5', 'KD10a', 'FLR', 'K5a', 'K2'], fleches),
  entree('droite-echangeur', 'Voie de droite fermée, entrée et sortie maintenues', 'La voie fermée s’ouvre au droit de l’entrée puis de la sortie, qui restent utilisables par des passages balisés.',
    ['AK5', 'KD10a', 'B14', 'B3', 'K5a', 'B21a2', 'K5c', 'K8', 'K2', 'B31'], entreeEtSortie),
];
