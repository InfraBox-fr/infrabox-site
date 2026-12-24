// Schémas de principe des routes à chaussées séparées, famille « fermetures, basculements, chantiers mobiles »
// (23/12/2026) : huit plans vus du dessus, DESSINÉS ICI, trait par trait, par InfraCarto. Pur : chaînes SVG, sans
// identifiant ni motif.
//
// Règles suivies (instruction interministérielle sur la signalisation routière, huitième partie) : article 133 (800, 600
// et 200 m avant le biseau, biseau de 150 m, KD8 à 200 m d'un basculement, KD9 rappelé tous les 2 km, flèches lumineuses
// de rabattement), 125 (200 m entre panneaux), 126 (vitesses et paliers), 128 (déviations), 131 (chantiers mobiles).
// Rien n'y est écrit pour les bretelles : ces deux compositions sont les nôtres.
//
// Vitesses de l'arrêté (o.vitesses, dans l'ordre rencontré). Voie fermée, déport : palier puis limite du chantier. Bascule-
// ments : les deux premières avant le biseau, la 3e au point de basculement, la 4e sur la partie à double sens ; une
// valeur absente de l'arrêté n'est pas dessinée. Bretelle de sortie : aucune limite, sauf si l'arrêté en fixe une.
// Bretelle d'accès et chantiers mobiles : aucun panneau de vitesse, quel que soit l'arrêté.
import { t, mat, pictos, PANNEAUX as BASE, COL_R, chaussee, deuxChaussees, bretelle, vehicule, flr, kr41, k16, k8, k5c, cones, barriere,
  zone, ouvrier, circule, carreKD, rang, approcheVoie, prescriptions, finPrescription, trajetBlanc, distance, note, panonceau, PIED_SEPAREES } from './dessin-routes.mjs';
import { avec, comptes, empiler, enSilence, finDeChantier, noter, selon, texte as ecrit } from './releve.mjs';

const GRIS = '#9ca3af', JAUNE = '#facc15', ROUGE = '#dc2626', NOIR = '#111', BLANC = '#fff', ORANGE = '#ea580c';
const BAS = 562;                                                 // départ des trajets, au-dessus du pied
const f = n => +n.toFixed(1);
const ligne = pts => `M${pts.map(p => p.map(f).join(' ')).join(' L')}`;
const texte = (x, y, lignes, ancre = 'start', halo = false) => lignes.map((l, i) => t(x, y + 11 * i, l, { taille: 9, ancre, halo })).join('');
const code = (x, y, txt, ancre = 'start') => t(x, y, txt, { taille: 9, ancre });
const repere = (y1, y2, x) => `<path d="M${x} ${y1} L${x} ${y2} M${x - 4} ${y1} l8 0 M${x - 4} ${y2} l8 0" stroke="#334155" stroke-width="1"/>`;   // distance dont le texte est posé à part
const blanches = (xs, ys) => xs.flatMap(x => ys.map(y => circule(x, y))).join('');
// L'arrêté fixe-t-il lui-même une vitesse ou une interdiction de dépasser ?
const duTexte = o => Array.isArray(o?.vitesses) || typeof o?.vitesse === 'string' || o?.depassement !== undefined;

// --- Signes de déviation, dessinés comme dans schemas-carrefours.mjs ----------------------------------------------------
const cartouche = (x, y, l, h) => `<rect x="${x - l / 2}" y="${y - h / 2}" width="${l}" height="${h}" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>`;
const sensInterdit = (x, y, r = 4.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${ROUGE}" stroke="${BLANC}" stroke-width=".8"/><rect x="${x - r * .62}" y="${y - r * .2}" width="${f(r * 1.24)}" height="${f(r * .4)}" fill="${BLANC}"/>`;
const pointe = ([ax, ay], [bx, by], k = 5) => { const a = Math.atan2(by - ay, bx - ax), q = d => [bx - k * Math.cos(a + d), by - k * Math.sin(a + d)]; return ligne([q(.5), [bx, by], q(-.5)]); };
const flecheNoire = pts => `<path d="${ligne(pts)} ${pointe(...pts.slice(-2))}" stroke="${NOIR}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const P = { ...BASE, ...comptes({
  KC1: (x, y, lignes, l = 70) => { const n = lignes.length, h = n > 1 ? 25 : 16; return `<line x1="${x}" y1="${y + h / 2}" x2="${x}" y2="${y + h / 2 + 12}" stroke="#475569" stroke-width="2"/>${cartouche(x, y, l, h)}${lignes.map((s, i) => t(x, y + (n > 1 ? -1.8 + 10 * i : 3), s, { taille: 8, ancre: 'middle', gras: true })).join('')}`; },
  // présignalisation : 'droite' (route barrée devant, déviation à droite) ou 'sortie' (sortie de droite fermée, on continue tout droit)
  KD42: (x, y, cas = 'droite') => `<line x1="${x}" y1="${y + 21}" x2="${x}" y2="${y + 30}" stroke="#475569" stroke-width="2"/>` + cartouche(x, y, 56, 42) + t(x + 7, y - 11, 'Déviation', { taille: 7.5, ancre: 'middle', gras: true })
    + (cas === 'droite'
      ? `<path d="M${x - 17} ${y + 20} L${x - 17} ${y}" stroke="${NOIR}" stroke-width="2.6"/>${flecheNoire([[x - 17, y + 13], [x - 14, y + 7], [x + 14, y - 3]])}${sensInterdit(x - 17, y - 4)}`
      : `<path d="M${x - 18} ${y + 14} L${x - 15} ${y + 9} L${x + 9} ${y + 1}" stroke="${NOIR}" stroke-width="2.6" fill="none"/>${flecheNoire([[x - 18, y + 19], [x - 18, y - 13]])}${sensInterdit(x + 12, y)}`),
  KD21: (x, y, sens = 1) => BASE.KD22(x, y, sens, 'VILLE').replace(mat(x, y), ''),
  KD22: (x, y, sens = 1) => BASE.KD22(x, y, sens).replace(mat(x, y), ''),
  // trajectoires déportées sans traversée : une flèche en S par voie, deux traits à gauche pour le terre-plein
  KD8d: (x, y) => carreKD(x, y, [0, 9].map(e => pictos.trait(`M${x + e + 3} ${y + 10} L${x + e + 3} ${y + 4} L${x + e - 4} ${y - 4} L${x + e - 4} ${y - 9} M${x + e - 6.6} ${y - 7} L${x + e - 4} ${y - 10} L${x + e - 1.4} ${y - 7}`, NOIR, 2.2)).join('')
    + `<path d="M${x - 12} ${y - 10} l0 20 M${x - 9.4} ${y - 10} l0 20" stroke="${NOIR}" stroke-width=".9"/>`, { l: 32 }),
  // une voie traverse le terre-plein (ses deux bouts, en haut et en bas), l'autre continue
  KD8p: (x, y) => carreKD(x, y, pictos.trait(`M${x + 3} ${y + 10} L${x + 3} ${y + 4} L${x - 9} ${y - 4} L${x - 9} ${y - 9} M${x - 11.6} ${y - 7} L${x - 9} ${y - 10} L${x - 6.4} ${y - 7} M${x + 10} ${y + 10} L${x + 10} ${y - 9} M${x + 7.4} ${y - 7} L${x + 10} ${y - 10} L${x + 12.6} ${y - 7}`, NOIR, 2.2)
    + `<path d="M${x - 2.4} ${y - 11} l0 6 M${x + .4} ${y - 11} l0 6 M${x - 5.6} ${y + 5} l0 6 M${x - 2.8} ${y + 5} l0 6" stroke="${NOIR}" stroke-width=".9"/>`, { l: 29 }),
}, { lire: { KC1: (x, y, lignes) => ecrit(lignes) }, alias: { KD8d: 'KD8', KD8p: 'KD8' } }) };
// Colonne de panneaux, code à droite : [[y, code, étiquette, ...arguments]]
const DEMI = { KC1: 39, KD42: 32, KD22: 31, KD21: 31 };
const colonne = (x, liste) => empiler(() => liste.map(([y, c, e = c, ...a]) => selon(e, () => P[c](x, y, ...a)) + code(x + (DEMI[c] || 17), y + 3, e)).join(''));
// Paire B14 et B3 (ou B3a) telle que l'arrêté la donne ; vide s'il n'y en a pas
const paire = (vitesse, b3, etiquette = 'B14') => [vitesse ? ['B14', etiquette, vitesse] : null, b3].filter(Boolean);

// Bords d'une bretelle de dessin-routes.mjs (mêmes courbes) à l'ordonnée Y : [gauche, droit], pour y poser barrages et trajets
function bordsBretelle(xb, y, genre = 'sortie', largeur = 26, ecart = 62) {
  const m = genre === 'sortie' ? 1 : -1, B = (a, u) => a[0] * (1 - u) ** 3 + 3 * a[1] * (1 - u) ** 2 * u + 3 * a[2] * (1 - u) * u * u + a[3] * u ** 3;
  const x = (k, ks, xs) => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const c = (a + b) / 2; if (B(ks, c) < k) a = c; else b = c; } return xb + B(xs, a); };
  return Y => { const k = Math.min(150, m * (y - 35 - Y)); return [k <= 35 ? xb : x(k, [35, 60, 95, 150], [0, 6, ecart, ecart]), x(k, [-35, 0, 50, 150], [0, 10, ecart + largeur, ecart + largeur])].map(f); };
}

// 1. Bretelle de sortie fermée ---------------------------------------------------------------------------------------------
function bretelleSortie(o = {}) {
  const a = chaussee({ x0: 62, voie: 40 }), y = 326, b = bretelle(a.xb, y), bords = bordsBretelle(a.xb, y);
  const p = duTexte(o) ? prescriptions(o, []) : { finale: '', b3: null, fin: '' }, limites = paire(p.finale, o?.depassement === undefined ? null : p.b3);
  const [g1, d1] = bords(b.nez), [g2, d2] = bords(b.nez - 17);
  let s = a.svg + b.svg + blanches([a.v[0]], [500, 330, 120]) + trajetBlanc([[a.v[1], BAS], [a.v[1], 14]]);
  s += k8(g1 + 1, d1 - 1, b.nez, -1) + barriere(g2 + 1, d2 - 1, b.nez - 17) + zone(b.xa + 3, 12, b.xz - 3, b.droit + 4);
  s += code(d1 + 6, b.nez + 5, 'K8') + code(d2 + 5, b.nez - 14, 'K2') + colonne(306, [[b.nez - 6, 'B0']]);
  s += texte(b.xz + 8, 122, ['bretelle', 'fermée']) + texte(b.xz + 8, 26, ['à la sortie suivante :']) + selon('KD22*', () => P.KD22(300, 44)) + code(300, 64, 'KD22*', 'middle');
  s += texte(222, 330, ['panneaux permanents :', 'cette sortie masquée']);
  const rangs = [['KC1', 'KC1*', ['SORTIE FERMÉE']], ['AK5', limites.length ? 'AK5' : 'AK5*'], ...(limites.length ? [null] : []), ['KD42', 'KD42', 'sortie']];
  const y0 = 544, y1 = 388, ys = rangs.map((_, i) => f(y0 - (y0 - y1) * i / (rangs.length - 1)));
  s += rangs.map((r, i) => (r ? colonne(250, [[ys[i], ...r]]) : rang(ys[i], limites, { d: 250, gauche: false }))).join('');
  s += ys.map((u, i) => distance(u, ys[i + 1] ?? y, 'd', 18)).join('');
  return s + (limites.length ? P.B31(204, 70) + code(204, 107, 'B31', 'middle') : '');
}

// 2. Bretelle d'accès fermée --------------------------------------------------------------------------------------------------
function bretelleAcces(_o = {}) {
  const a = chaussee({ x0: 40, voie: 32, bdg: 6, bau: 18, tpc: 14 }), y = 150, b = bretelle(a.xb, y, 'entree', { largeur: 26 }), h = 356;   // h : haut de la route de déviation
  const g = b.xz - 52, d = b.xz;                                  // route ordinaire qui mène à la bretelle : deux voies de 26
  let s = a.svg + b.svg + `<path d="M${g} ${568} L${g} ${h} L360 ${h} L360 ${h + 52} L${d} ${h + 52} L${d} 568 Z" fill="${GRIS}"/><path d="M${g} 568 L${g} ${h} L${b.xa} ${h} M${d} ${h} L360 ${h} M360 ${h + 52} L${d} ${h + 52} L${d} 568" stroke="#57534e" stroke-width="2" fill="none"/>`;
  s += `<path d="M${g + 26} 566 L${g + 26} ${h + 58} M${d + 6} ${h + 26} L358 ${h + 26}" stroke="${BLANC}" stroke-width="1.5" stroke-dasharray="9 8"/>`;
  s += blanches(a.v, [520, 330, 110]) + zone(b.xa + 3, b.droit - 4, b.xz - 3, 306) + barriere(b.xa + 1, b.xz - 1, 322) + k8(b.xa + 1, b.xz - 1, 340, 1);
  s += code(b.xa - 6, 325, 'K2', 'end') + code(b.xa - 6, 343, 'K8', 'end') + texte(b.xa - 6, 288, ['bretelle', 'fermée'], 'end');
  s += trajetBlanc([[d - 13, BAS], [d - 13, h + 39], [350, h + 39]]);
  s += colonne(276, [[206, 'KC1', 'KC1', ['ROUTE BARRÉE']], [238, 'B0'], [290, 'KD22', 'KD22*'], [310, 'KD21']]) + code(276, 332, 'nom de la destination', 'middle');
  s += colonne(272, [[462, 'KD42'], [536, 'KC1', 'KC1*', ['ROUTE BARRÉE']]]) + distance(536, 462, 'd', 344) + distance(462, h + 52, 'd', 344);
  return s + texte(204, 60, ['chaussée principale :', 'aucun panneau']) + texte(204, 122, ['autres arrivées à la bretelle :', 'mêmes panneaux']);
}

// 3. Section fermée, sortie obligatoire ----------------------------------------------------------------------------------------
function coupureSortie(o = {}) {
  const a = chaussee(), y = 226, b = bretelle(a.xb, y), bords = bordsBretelle(a.xb, y), axe = [150, 120, 90, 60, 41].map(u => { const [g, d] = bords(u); return [f((Math.max(g, a.xb + 4) + d) / 2), u]; });
  const m = a.l[1], bas = 334, haut = 284, gore = (a.xb + b.xa) / 2;
  let s = a.svg + b.svg + trajetBlanc([[a.v[1], BAS], [a.v[1], 214], ...axe, [b.x, 8]]);
  s += zone(a.x0 + 3, 10, a.xb - 3, 108) + barriere(a.x0 + 1, a.xb - 1, 122);
  s += cones(a.x0 + 3, bas, m, haut, 6) + k5c(m, 216, 282) + cones(m, 206, a.xb - 2, b.nez + 2, 6) + P.B21a1(a.v[0] - 3, 256) + selon('K8*', () => P.K8c(a.v[0] + 4, 160, 1));
  s += approcheVoie([498, 452, 406, 360], { cote: -1, o });
  s += code(72, 259, 'B21a1', 'end') + code(72, 163, 'K8*', 'end') + code(72, 125, 'K2', 'end') + code(72, 226, 'K5c', 'end') + code(72, 195, 'biseau K5a', 'end') + distance(bas, haut, 'biseau, 150 m', 6)
    + repere(haut, 206, 6) + code(10, 244, '400 m au moins');
  s += empiler(() => P.KC1(gore, 21, ['ROUTE', 'BARRÉE'], 46) + code(gore + 5, 43, 'KC1') + P.B0(gore - 4, 64)) + code(gore + 13, 67, 'B0');
  s += P.KD22(328, 34) + code(328, 54, 'KD22', 'middle') + colonne(COL_R.d + 4, [[266, 'KD42']]);
  return s + selon('KC1*', () => P.KC1(COL_R.d, 541, ['ROUTE BARRÉE', 'SORTIE OBLIGATOIRE'], 94)) + code(COL_R.d + 51, 544, 'KC1*') + distance(266, y, 'd', 344);
}

// --- Basculements : deux chaussées, le sens dévié monte, le sens opposé descend --------------------------------------------------
// Un rang de panneaux à droite (cote 1) ou à gauche (cote -1) de la route ; le premier est le plus près de la chaussée ;
// rep : abscisse où le premier panneau est répété (terre-plein central)
function rangSens(y, liste, { x, cote = 1, plaque = '', dist = '', rep = null }) {
  const un = (x0, [c, e, ...a]) => selon(e + (cote < 0 ? ' ↓' : ''), () => P[c](x0, y, ...a) + (plaque && (c === 'AK5' || c[0] === 'K') ? panonceau(x0, y + 2, plaque, { jaune: true, l: Math.max(28, plaque.length * 4.6) }) : ''));
  const n = liste.length, xt = x + cote * (29 * (n - 1) + 17), ancre = cote > 0 ? 'start' : 'end';
  return liste.map((p, i) => un(x + cote * 29 * i, p)).join('') + (rep === null ? '' : avec({ rep: true }, () => un(rep, liste[0])))
    + liste.map(([, e], i) => code(xt, y - (n > 1 ? 5 : dist ? 1 : -4) + 10 * i, e, ancre)).join('') + (dist ? t(xt, y + (n > 1 ? 16 : 9), dist, { taille: 8, ancre, couleur: '#475569' }) : '');
}
// Vitesses d'un basculement, dans l'ordre rencontré : avant le biseau (palier, limite), au passage d'une chaussée à l'autre (70 au
// plus, art. 126 A), puis sur la partie à double sens si l'arrêté y relève la limite. Une valeur que l'arrêté ne donne pas n'est pas dessinée.
function vitessesBasculement(o = {}) {
  const v = (Array.isArray(o?.vitesses) ? o.vitesses : typeof o?.vitesse === 'string' ? [o.vitesse] : ['110', '90', '70', '80']).map(String).filter(x => /^\d{2,3}$/.test(x));
  const k = v.findIndex((x, i) => i > 0 && Number(x) > Number(v[i - 1])), avant = k < 0 ? [...v] : v.slice(0, k), double = k < 0 ? '' : v[k];
  const bascule = avant.length > 1 && Number(avant.at(-1)) <= 70 ? avant.pop() : '';
  return { ...prescriptions({ ...o, vitesses: avant }), bascule, double, derniere: double || bascule };
}
function basculement(o = {}, partiel = false) {
  const { svg, g, d, tpc } = deuxChaussees({ voie: 22, bau: 8, tpc: 64, x0: 91, ouvertures: [[172, 210], [316, 354]] });
  const v = vitessesBasculement(o), xm = (tpc[0] + tpc[1]) / 2, D = { x: d.xb + 16 }, G = { x: g.xb - 16, cote: -1 }, [ag, ad] = [g.l[1], d.l[1]];
  let s = svg;
  // sens opposé : sa voie de gauche se ferme avant de recevoir le sens dévié
  s += cones(g.xg + 4, 138, ag, 164, 4) + k5c(ag, 170, 366, 14) + k8(ag + 4, g.xg + 5, 178, -1) + t(tpc[0] + 4, 183, 'K8', { taille: 9, halo: true });
  s += repere(138, 164, tpc[0] + 6) + texte(tpc[0] + 3, 111, ['biseau K5a', '150 m'], 'start', true);
  // chaussée fermée : barrage à chevrons, zone de travaux, fin de chantier
  const bord = partiel ? ad - 2 : d.xb - 1;
  s += k8(d.x0 + 1, bord, 326, -1) + zone(d.x0 + 2, 230, bord - 1, 316) + finDeChantier(() => barriere(d.x0 + 1, bord, 220));
  s += partiel ? k5c(ad, 218, 332, 14) : cones(d.xb - 2, 406, ad, 380, 4) + k5c(ad, 332, 376, 14) + repere(406, 380, tpc[1] - 6) + texte(tpc[1] - 12, 376, ['biseau K5a', '150 m'], 'end', true);
  // trajets
  s += trajetBlanc([[d.v[0], BAS], [d.v[0], 352], [g.v[0], 318], [g.v[0], 208], [d.v[0], 174], [d.v[0], 8]]) + (partiel ? trajetBlanc([[d.v[1], BAS], [d.v[1], 8]]) : '') + trajetBlanc([[g.v[1], 6], [g.v[1], BAS]]);
  // sens opposé, de haut en bas
  s += sequence([17, 59, 101, 143], v, { ...G, ferme: -1, rep: xm });
  s += rangSens(200, [['KD9', 'KD9'], ...paire(v.derniere, null)], G) + texte(G.x + 12, 238, ['puis tous', 'les 2 km'], 'end') + (v.fin ? rangSens(398, [['B31', v.fin]], G) + distance(354, 398, 'f', 14) : '');
  // sens dévié, de bas en haut
  if (partiel) {
    const rangs = [[['AK5', 'AK5']], v.palier ? [['B14', 'B14*', v.palier]] : [], paire(v.finale, v.b3), [['KD8p', 'KD8'], ...paire(v.bascule, null)]].filter(r => r.length);
    const ys = rangs.map((_, i) => 372 + 56 * (rangs.length - 1 - i));
    s += rangs.map((r, i) => rangSens(ys[i], r, { ...D, rep: i ? null : xm, plaque: i === rangs.length - 1 ? '200 m' : '' })).join('');
    s += ys.slice(0, -1).map((u, i) => distance(u, ys[i + 1], 'd', tpc[0] + 7)).join('');
  } else s += sequence([540, 498, 456, 414], v, { ...D, ferme: 1, rep: xm }) + rangSens(372, [['KD8', 'KD8', [true], -1], ...paire(v.bascule, null)], { ...D, plaque: '200 m' });
  // sur le terre-plein, à droite des véhicules déviés : double sens, puis annonce du retour
  const auTerrePlein = (y, liste, plaque = '') => liste.map(([c, e, ...a], i) => { const x = xm + 29 * i - 14.5; return selon(e, () => P[c](x, y, ...a) + (plaque && !i ? panonceau(x, y + 2, plaque, { jaune: true, l: 28 }) : '')) + code(x, y + 34, e, 'middle'); }).join('');
  s += auTerrePlein(279, [['KD9', 'KD9'], ...paire(v.double, null)]) + auTerrePlein(228, [['KD8', 'KD8', [true], 1], ...paire(v.double ? v.bascule : '', null)], '200 m');
  return s + (v.fin ? rangSens(126, [['B31', v.fin]], D) + distance(172, 126, 'f', 338) : '')
    + note(d.xb + 6, 223, 'K2 fin de chantier') + note(d.xb + 6, 329, 'K8') + (partiel ? note(d.xb + 6, 276, 'zone de travaux', { px: ad - 6, py: 273 }) : '') + note(60, 296, 'K5c', { px: ag - 3, py: 296, ancre: 'end' })
    + texte(D.x - 10, 40, ['à droite :', 'panneaux du', 'sens dévié']) + texte(G.x + 10, 490, ['à gauche :', 'panneaux du', 'sens opposé'], 'end');
}
// Séquence réglementaire d'une voie fermée (800, 600, 400 et 200 m), pour l'un ou l'autre sens ; ferme : 1 voie de droite, -1 de gauche
function sequence(ys, v, { x, cote = 1, ferme, rep }) {
  const milieu = paire(v.finale, v.b3), kd = ['KD10a', 'KD10a', 2, ferme];
  return rangSens(ys[0], [['AK5', 'AK5']], { x: x + 11 * cote, cote, rep, dist: '800 m', plaque: 'VOIE FERMÉE' })
    + rangSens(ys[1], [kd, ...paire(v.palier, null, 'B14*')], { x, cote, rep, plaque: '600 m' })
    + (milieu.length ? rangSens(ys[2], milieu, { x, cote, dist: '400 m' }) : '') + rangSens(ys[3], [kd], { x, cote, rep, plaque: '200 m' });
}

// 6. Voies déportées, aucune supprimée ----------------------------------------------------------------------------------------
function devoiement(o = {}) {
  const a = chaussee({ x0: 86, bdg: 14, bau: 22 }), p = prescriptions(o), [h1, h2, b2, b1] = [96, 136, 286, 330], n = [89, 126, 163];   // n : lignes des voies déportées
  const jaune = (i, tirets = '') => `<path d="${ligne([[a.l[i], b1], [n[i], b2], [n[i], h2], [a.l[i], h1]])}" stroke="${JAUNE}" stroke-width="2.4" fill="none"${tirets}/>`;
  let s = a.svg + `<rect x="${a.x0}" y="${h1}" width="${a.xb - a.x0}" height="${b1 - h1}" fill="${GRIS}"/>` + jaune(0) + jaune(1, ' stroke-dasharray="10 7"') + jaune(2);
  s += zone(n[2] + 9, h2 + 4, a.xb - 2, b2 - 44) + k16([[a.xb - 2, b1 - 4], [n[2] + 5, b2 - 4], [n[2] + 5, h2 - 4]]) + finDeChantier(() => barriere(n[2] + 11, a.xb, h2 - 8));
  s += [0, 1].map(i => trajetBlanc([[a.v[i], BAS], [a.v[i], b1], [(n[i] + n[i + 1]) / 2, b2], [(n[i] + n[i + 1]) / 2, h2], [a.v[i], h1], [a.v[i], 10]])).join('');
  s += P.K8c(190, b2 - 28, -1);
  s += note(214, b2 - 26, 'K8') + note(214, 296, 'K16 ou K5', { px: n[2] + 20, py: b2 + 12 }) + note(214, (h2 + b2) / 2 - 16, 'zone de travaux', { px: 200, py: (h2 + b2) / 2 - 16 }) + note(214, h2 - 5, 'K2 fin de chantier');
  s += code(64, 206, 'marquage', 'end') + code(64, 217, 'jaune*', 'end') + `<line x1="67" y1="208" x2="${n[0] - 1}" y2="208" stroke="#334155" stroke-width=".8"/>`;
  const rangs = [[['AK5', 'AK5']], [['AK3', 'AK3*'], ...paire(p.palier, null, 'B14*')], paire(p.finale, p.b3), [['KD8d', 'KD8']]].filter(r => r.length);
  const ys = rangs.map((_, i) => 376 + 54 * (rangs.length - 1 - i));
  const signe = (x, y, [c, e, ...x2]) => selon(e, () => P[c](x, y, ...x2));
  s += rangs.map((r, i) => r.map((q, j) => signe(COL_R.d + 29 * j, ys[i], q) + code(COL_R.d + 29 * (r.length - 1) + 19, ys[i] + (r.length > 1 ? -2 : 4) + 11 * j, q[1])).join('')).join('') + avec({ rep: true }, () => P.AK5(COL_R.g, ys[0]));
  s += panonceau(COL_R.d, ys[ys.length - 1] + 2, '200 m', { jaune: true, l: 28 }) + ys.map((y, i) => distance(y, ys[i + 1] ?? b1, 'd', 346)).join('');
  return s + finPrescription(48, o) + (p.fin ? distance(h2 - 8, 48, 'f', 346) : '');
}

// --- Chantiers mobiles -------------------------------------------------------------------------------------------------------------
// Véhicule vu de l'arrière : AK5 à trois feux KR2, feux spéciaux orange, bandes rouges et blanches, rampe KR41
function vuDeLArriere(x, y) {
  noter('KR2', { porte: true });                                 // le véhicule et son AK5 sont comptés avec le plan ; ici, ce que le plan ne montre pas
  const feu = (a, b, r, c) => `<circle cx="${a}" cy="${b}" r="${r}" fill="${c}" stroke="${NOIR}" stroke-width=".8"/>`;
  const bande = (x0, y0, l, h) => { const v = h > l, n = Math.round((v ? h : l) / 6); return Array.from({ length: n }, (_, i) => `<rect x="${f(v ? x0 : x0 + l * i / n)}" y="${f(v ? y0 + h * i / n : y0)}" width="${f(v ? l : l / n)}" height="${f(v ? h / n : h)}" fill="${i % 2 ? BLANC : ROUGE}"/>`).join('') + `<rect x="${x0}" y="${y0}" width="${l}" height="${h}" fill="none" stroke="${NOIR}" stroke-width=".6"/>`; };
  let s = `<path d="M${x} ${y - 36} l0 20" stroke="#475569" stroke-width="4"/>` + [-30, 14].map(e => `<rect x="${x + e}" y="${y + 44}" width="16" height="16" rx="3" fill="${NOIR}"/>`).join('') + `<rect x="${x - 38}" y="${y - 18}" width="76" height="66" rx="3" fill="${ORANGE}" stroke="#7c2d12" stroke-width="1.4"/>`;
  s += bande(x - 36, y - 14, 6, 44) + bande(x + 30, y - 14, 6, 44) + bande(x - 36, y + 34, 32, 7) + bande(x + 4, y + 34, 32, 7) + `<g transform="translate(${x} ${y + 16}) scale(1.7)">${selon('KR41*', () => kr41(0, 0))}</g>`;
  s += [-30, 30].map(e => `<rect x="${x + e - 5}" y="${y - 26}" width="10" height="8" rx="3" fill="#f59e0b" stroke="${NOIR}" stroke-width=".8"/>`).join('');
  s += `<path d="M${x} ${y - 80} L${x + 26} ${y - 34} L${x - 26} ${y - 34} Z" fill="${JAUNE}" stroke="${ROUGE}" stroke-width="5" stroke-linejoin="round"/><g transform="translate(${x} ${y - 47}) scale(1.7)"><circle cx="1" cy="-4" r="2" fill="${NOIR}"/><path d="M-1 -1 l-3 7 M-1 -1 l4 6 M-5 1 l7 -1" stroke="${NOIR}" stroke-width="1.6" fill="none"/></g>`;
  return s + feu(x, y - 80, 5, '#fde047') + feu(x - 26, y - 34, 5, '#fde047') + feu(x + 26, y - 34, 5, '#fde047');
}
const equipier = (x, y) => `<circle cx="${x}" cy="${y}" r="10.5" fill="${BLANC}"/>` + ouvrier(x, y);       // sur un fond blanc : l'orange se perd sur l'enrobé imprimé en gris
const avance = (x, y, h = 40) => `<path d="M${x} ${y} L${x} ${y - h} M${x - 4} ${y - h + 7} L${x} ${y - h} L${x + 4} ${y - h + 7}" stroke="#334155" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

// 7. Sur la bande d'arrêt d'urgence, sans empiéter sur les voies
function mobileBau(_o = {}) {
  const a = chaussee({ x0: 34, voie: 46, bau: 40 }), x = a.xd + 20;
  let s = a.svg + a.v.map(q => trajetBlanc([[q, BAS], [q, 12]])).join('');
  s += `<g transform="translate(${x} 300) scale(1.45)">${vehicule(0, 0, { ak5: true })}</g>` + [[x - 7, 240], [x + 8, 218], [x - 5, 194]].map(q => equipier(...q)).join('') + avance(x, 172);
  s += note(196, 152, 'avance continue') + note(196, 219, 'équipe au travail', { px: x + 15, py: 217 });
  s += `<path d="M${x + 16} 326 L206 356" stroke="#334155" stroke-width=".8"/>` + texte(206, 352, ['véhicule du chantier,', 'vu de l’arrière :']);
  s += vuDeLArriere(262, 460);
  const rappel = (y, py, px, lignes) => `<line x1="318" y1="${y - 3}" x2="${px}" y2="${py}" stroke="#334155" stroke-width=".8"/>` + texte(320, y, lignes);
  s += rappel(396, 402, 277, ['AK5']) + rappel(420, 425, 294, ['3 feux', 'KR2']) + rappel(450, 439, 298, ['feux', 'orange']) + rappel(482, 477, 286, ['KR41*']) + rappel(504, 499, 299, ['bandes']);
  s += texte(196, 540, ['AK5 visible aussi de l’avant']);
  return s + texte(196, 40, ['aucune voie touchée :', 'pas de panneau d’approche exigé']);
}

// 8. Sur la voie de droite : flèches lumineuses de rabattement, sans cônes tant que le chantier avance
function mobileVoie(_o = {}) {
  const a = chaussee({ x0: 100, voie: 44, bau: 30 }), xb = a.xd + 15, [y1, y2, y3, y4] = [494, 340, 190, 70];
  let s = a.svg + trajetBlanc([[a.v[1], BAS], [a.v[1], 440], [a.v[0], 370], [a.v[0], 10]]);
  s += selon('AK5*', () => vehicule(xb, y1, { ak5: true })) + vehicule(a.xd, y2 - 40) + flr(a.xd, y2) + vehicule(a.v[1], y3 - 40) + flr(a.v[1], y3);
  s += vehicule(a.v[1], y4 - 22) + equipier(a.v[1] - 8, y4 + 11) + equipier(a.v[1] + 8, y4 + 28) + avance(a.v[1], 26, 18);
  s += distance(y1, y2, '300 à 600 m', 8) + distance(y2, y3, '150 à 200 m', 8) + distance(y3, y4 + 40, '150 m au plus', 8);
  s += enSilence(() => P.AK5(262, y1 - 4)) + avec({ facultatif: true, porte: true }, () => noter('KR2') || P.KD10a(293, y1 - 4, 2, 1) + panonceau(293, y1 - 2, '… m', { jaune: true, l: 28 })) + [[0, -18], [-14, 7], [14, 7]].map(([u, w]) => `<circle cx="${262 + u}" cy="${y1 + w}" r="2.8" fill="#fde047" stroke="${NOIR}" stroke-width=".7"/>`).join('') + code(312, y1 - 7, 'AK5*') + code(312, y1 + 4, 'KD10a*') + texte(238, y1 + 38, ['portés, AK5 à trois feux KR2']);
  s += note(238, y2 - 8, 'FLR d’avertissement', { px: a.xd + 14, py: y2 - 8 }) + texte(238, y2 + 3, ['à cheval sur la ligne', 'de rive']);
  s += note(238, y3 - 8, 'FLR de position', { px: a.v[1] + 14, py: y3 - 8 }) + texte(238, y3 + 3, ['dans l’axe de la voie']);
  s += note(238, y4 + 10, 'chantier', { px: a.v[1] + 16, py: y4 + 8 }) + texte(238, y4 + 21, ['avance continue :', 'pas de cônes']);
  s += texte(238, 388, ['FLR : flèche lumineuse', 'de rabattement', 'visible à 400 m (route à', '130), 300 m (110) ou', '200 m (90 ou 70) ; jamais', 'par pluie, brouillard,', 'neige ou verglas']);
  return s;
}

const X = { pied: PIED_SEPAREES };
export const SCHEMAS_SEPAREES_FERMETURES = [
  { id: 'bretelle-sortie', titre: 'Bretelle de sortie fermée, la route reste ouverte',
    resume: 'La sortie est barrée ; les usagers, prévenus avant, continuent jusqu’à la sortie suivante.',
    panneaux: ['KC1', 'AK5', 'KD42', 'K8', 'K2', 'B0', 'KD22'], ...X, dessin: bretelleSortie },
  { id: 'bretelle-acces', titre: 'Bretelle d’accès fermée, déviation par la route ordinaire',
    resume: 'L’entrée est barrée ; la déviation est signalée sur la route qui y mène, pas sur la chaussée principale.',
    panneaux: ['KC1', 'KD42', 'K8', 'K2', 'KD21', 'KD22', 'B0'], ...X, dessin: bretelleAcces },
  { id: 'coupure-sortie', titre: 'Section fermée, sortie obligatoire',
    resume: 'La voie de gauche se ferme, puis celle de droite conduit tous les véhicules vers la bretelle de sortie.',
    panneaux: ['KC1', 'AK5', 'KD10a', 'B14', 'B3', 'B21a1', 'K5a', 'K5c', 'KD42', 'K8', 'K2', 'B0', 'KD22'], ...X, dessin: coupureSortie },
  { id: 'basculement', titre: 'Basculement total : une voie par sens sur la même chaussée',
    resume: 'Une chaussée est fermée ; ses véhicules passent sur l’autre, mise à double sens, puis reviennent.',
    panneaux: ['AK5', 'KD10a', 'B14', 'B3', 'K5a', 'K5c', 'KD8', 'K8', 'KD9', 'K2', 'B31'], ...X, dessin: o => basculement(o) },
  { id: 'basculement-partiel', titre: 'Basculement partiel : une voie sur l’autre chaussée, une voie reste',
    resume: 'La voie de gauche contourne le chantier par l’autre chaussée ; la voie de droite continue tout droit.',
    panneaux: ['AK5', 'B14', 'B3', 'KD8', 'K8', 'K5c', 'KD9', 'K2', 'B31', 'KD10a', 'K5a'], ...X, dessin: o => basculement(o, true) },
  { id: 'devoiement', titre: 'Voies déportées et rétrécies, aucune voie supprimée',
    resume: 'Les deux voies restent ouvertes, plus étroites et décalées pour laisser la place au chantier.',
    panneaux: ['AK5', 'AK3', 'B14', 'B3', 'KD8', 'K16', 'K8', 'K2', 'B31'], ...X, dessin: devoiement },
  { id: 'mobile-bau', titre: 'Chantier mobile sur la bande d’arrêt d’urgence',
    resume: 'Le véhicule du chantier porte la signalisation et avance avec l’équipe ; aucune voie n’est touchée.',
    panneaux: ['AK5', 'KR2', 'KR41'], ...X, dessin: mobileBau },
  { id: 'mobile-voie', titre: 'Chantier mobile sur la voie de droite, avec flèches lumineuses',
    resume: 'Deux flèches lumineuses, portées par des véhicules, rabattent la circulation et avancent avec le chantier.',
    panneaux: ['AK5', 'KR2', 'KD10a', 'FLR'], ...X, dessin: mobileVoie },
];
