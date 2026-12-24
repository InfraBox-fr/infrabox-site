// Schémas de principe des routes à chaussées séparées, famille « fermetures, basculements, chantiers mobiles »
// (23/12/2026) : huit plans vus du dessus, DESSINÉS ICI, trait par trait, par InfraCarto. Pur : chaînes SVG, sans
// identifiant ni motif.
//
// Règles suivies (instruction interministérielle sur la signalisation routière, huitième partie) : article 133 (800, 600
// et 200 m avant le biseau, biseau de 150 m, KD8 à 200 m d'un basculement, KD9 rappelé tous les 2 km, flèches lumineuses
// de rabattement), 125 (200 m entre panneaux), 126 (vitesses et paliers), 128 (déviations), 131 (chantiers mobiles).
// Rien n'y est écrit pour les bretelles : ces deux compositions sont les nôtres.
//
// Vitesses de l'arrêté (o.vitesses, dans l'ordre rencontré). Voie fermée, déport : une à trois, la dernière est celle
// du chantier. Basculements : les premières avant le biseau, puis celle du passage (70 au plus), puis celle de la partie à double sens ;
// une valeur absente de l'arrêté n'est pas dessinée. Bretelle de sortie : aucune limite, sauf si l'arrêté en fixe une.
// Bretelle d'accès et chantiers mobiles : aucun panneau de vitesse, quel que soit l'arrêté.
import { t, mat, pictos, PANNEAUX as BASE, COL_R, chaussee, deuxChaussees, bretelle, vehicule, flr, kr41, k16, k8, k5c, k5cOblique, cones, biseau, signalAuSol, barriere,
  zone, ouvrier, circule, carreKD, rang, approcheVoie, prescriptions, limites, finPrescription, trajetBlanc, distance, note, panonceau, km2, feuxKR2, PIED_SEPAREES, PIED_SEPAREES_SANS_FIN, piedSeparees } from './dessin-routes.mjs';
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
const deportees = (x, y, sens) => carreKD(x, y, (sens > 0 ? [0, 9] : [-1.5, 7]).map(e => { const [bas, haut] = sens > 0 ? [x + e + 3, x + e - 4] : [x + e - 4, x + e + 3]; return pictos.trait(`M${bas} ${y + 10} L${bas} ${y + 4} L${haut} ${y - 4} L${haut} ${y - 9} M${f(haut - 2.6)} ${y - 7} L${haut} ${y - 10} L${f(haut + 2.6)} ${y - 7}`, NOIR, 2.2); }).join('')
  + `<path d="M${x - 12} ${y - 10} l0 20 M${x - 9.4} ${y - 10} l0 20" stroke="${NOIR}" stroke-width=".9"/>`, { l: 32 });
const P = { ...BASE, ...comptes({
  KC1: (x, y, lignes, l = 70) => { const n = lignes.length, h = n > 1 ? 25 : 16; return `<line x1="${x}" y1="${y + h / 2}" x2="${x}" y2="${y + h / 2 + 12}" stroke="#475569" stroke-width="2"/>${cartouche(x, y, l, h)}${lignes.map((s, i) => t(x, y + (n > 1 ? -1.8 + 10 * i : 3), s, { taille: 8, ancre: 'middle', gras: true })).join('')}`; },
  // présignalisation : 'droite' (route barrée devant, déviation à droite) ou 'sortie' (sortie de droite fermée, on continue tout droit) ;
  // la distance est écrite dans un cadre, en bas à droite
  KD42: (x, y, cas = 'droite', dist = '200 m') => `<line x1="${x}" y1="${y + 21}" x2="${x}" y2="${y + 30}" stroke="#475569" stroke-width="2"/>` + cartouche(x, y, 56, 42) + t(x + 7, y - 11, 'Déviation', { taille: 7.5, ancre: 'middle', gras: true }) + `<rect x="${x + 1}" y="${y + 9}" width="25" height="10" fill="none" stroke="${NOIR}" stroke-width=".7"/>` + t(x + 13.5, y + 16.6, dist, { taille: 7, ancre: 'middle', gras: true })
    + (cas === 'droite'
      ? `<path d="M${x - 17} ${y + 20} L${x - 17} ${y}" stroke="${NOIR}" stroke-width="2.6"/>${flecheNoire([[x - 17, y + 13], [x - 14, y + 7], [x + 16, y - 3]])}${sensInterdit(x - 17, y - 4)}`
      : `<path d="M${x - 18} ${y + 14} L${x - 15} ${y + 9} L${x + 9} ${y + 1}" stroke="${NOIR}" stroke-width="2.6" fill="none"/>${flecheNoire([[x - 18, y + 19], [x - 18, y - 13]])}${sensInterdit(x + 12, y)}`),
  KD21: (x, y, sens = 1) => BASE.KD22(x, y, sens, 'VILLE').replace(mat(x, y), ''),
  KD22: (x, y, sens = 1) => BASE.KD22(x, y, sens).replace(mat(x, y), ''),
  // trajectoires déportées sans traversée : une flèche en S par voie, deux traits à gauche pour le terre-plein
  KD8d: (x, y) => deportees(x, y, 1),
  KD8r: (x, y) => deportees(x, y, -1),                           // retour : les mêmes voies reviennent vers la droite
  // une voie traverse le terre-plein (ses deux bouts, en haut et en bas), l'autre continue
  KD8p: (x, y) => carreKD(x, y, pictos.trait(`M${x + 3} ${y + 10} L${x + 3} ${y + 4} L${x - 9} ${y - 4} L${x - 9} ${y - 9} M${x - 11.6} ${y - 7} L${x - 9} ${y - 10} L${x - 6.4} ${y - 7} M${x + 10} ${y + 10} L${x + 10} ${y - 9} M${x + 7.4} ${y - 7} L${x + 10} ${y - 10} L${x + 12.6} ${y - 7}`, NOIR, 2.2)
    + `<path d="M${x - 2.4} ${y - 11} l0 6 M${x + .4} ${y - 11} l0 6 M${x - 5.6} ${y + 5} l0 6 M${x - 2.8} ${y + 5} l0 6" stroke="${NOIR}" stroke-width=".9"/>`, { l: 29 }),
  // retour : la voie déviée revient de l'autre chaussée, l'autre continue
  KD8q: (x, y) => carreKD(x, y, pictos.trait(`M${x - 9} ${y + 10} L${x - 9} ${y + 4} L${x + 3} ${y - 4} L${x + 3} ${y - 9} M${x + .4} ${y - 7} L${x + 3} ${y - 10} L${x + 5.6} ${y - 7} M${x + 10} ${y + 10} L${x + 10} ${y - 9} M${x + 7.4} ${y - 7} L${x + 10} ${y - 10} L${x + 12.6} ${y - 7}`, NOIR, 2.2)
    + `<path d="M${x - 6.6} ${y - 11} l0 6 M${x - 3.8} ${y - 11} l0 6 M${x - 1.4} ${y + 5} l0 6 M${x + 1.4} ${y + 5} l0 6" stroke="${NOIR}" stroke-width=".9"/>`, { l: 29 }),
}, { lire: { KC1: (x, y, lignes) => ecrit(lignes) }, alias: { KD8d: 'KD8', KD8r: 'KD8', KD8p: 'KD8', KD8q: 'KD8' } }) };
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
// AK5 à 400 m et KD42 à 200 m de la sortie. Si l'arrêté fixe une limite ou interdit de dépasser, ses panneaux prennent le rang de
// 400 m et l'AK5, qui les précède toujours (art. 124 A), recule à 600 m ; à 800 m s'il y a trois limites.
function bretelleSortie(o = {}) {
  const a = chaussee({ x0: 62, voie: 40 }), y = 326, b = bretelle(a.xb, y), bords = bordsBretelle(a.xb, y);
  const p = duTexte(o) ? prescriptions(o, []) : { limites: [], b3: null, fin: '' }, [haute, premiere, seconde] = limites(p), prescrits = paire(premiere, o?.depassement === undefined ? null : p.b3);
  const [g1, d1] = bords(b.nez), [g2, d2] = bords(b.nez - 17);
  let s = a.svg + b.svg + blanches([a.v[0]], [500, 330, 120]) + trajetBlanc([[a.v[1], BAS], [a.v[1], 14]]);
  s += cones(a.xd, y + 8, a.xd, b.nez - 6, 8) + texte(204, 306, ['cônes K5a sur la ligne de rive,', 'dès le début de la sortie']) + `<line x1="202" y1="303" x2="${a.xd + 4}" y2="300" stroke="#334155" stroke-width=".8"/>`;
  s += k8(g1 + 1, d1 - 1, b.nez, -1) + barriere(g2 + 1, d2 - 1, b.nez - 17) + zone(b.xa + 3, 12, b.xz - 3, b.droit + 4);
  s += code(d1 + 6, b.nez + 5, 'K8') + code(d2 + 5, b.nez - 14, 'K2') + colonne(306, [[b.nez - 6, 'B0']]);
  s += texte(b.xz + 8, 122, ['bretelle', 'fermée']) + texte(b.xz + 8, 26, ['à la sortie suivante :']) + selon('KD22*', () => P.KD22(300, 44)) + code(300, 64, 'KD22*', 'middle');
  s += texte(222, 340, ['panneaux permanents :', 'cette sortie masquée']);
  const rangs = [['KC1', 'KC1*', ['SORTIE FERMÉE']], ['AK5', 'AK5'], ...(haute ? [paire(haute, null)] : []), ...(prescrits.length ? [prescrits] : []), ['KD42', 'KD42', 'sortie']], n = rangs.length;
  const y0 = 546, y1 = haute ? 380 : 392, ys = rangs.map((_, i) => f(y0 - (y0 - y1) * i / (n - 1)));
  s += rangs.map((r, i) => { const dist = `${200 * (n - i)} m`; return Array.isArray(r[0]) ? rang(ys[i], r, { d: 250, gauche: false, cote: dist }) : r[0] === 'AK5' ? rang(ys[i], [r], { d: 250, gauche: false, cote: dist, feux: 1 }) : r[0] === 'KD42' && seconde ? P.KD42(250, ys[i], 'sortie') : colonne(250, [[ys[i], ...r]]); }).join('');
  if (seconde) s += P.B14(297, ys[n - 1], seconde) + texte(315, ys[n - 1] - 2, ['KD42', 'B14']);           // dernière limite, avec le KD42
  s += ys.map((u, i) => distance(u, ys[i + 1] ?? y, 'd', 18)).join('');
  return s + (prescrits.length ? P.B31(204, 70) + code(204, 107, 'B31', 'middle') : '');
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
  return s + texte(204, 60, ['chaussée principale :', 'aucun panneau']) + texte(204, 104, ['autres arrivées à la bretelle :', 'mêmes panneaux']) + texte(204, 148, ['panneaux permanents contraires :', 'à masquer']);
}

// 3. Section fermée, sortie obligatoire ----------------------------------------------------------------------------------------
function coupureSortie(o = {}) {
  const a = chaussee(), y = 226, b = bretelle(a.xb, y), bords = bordsBretelle(a.xb, y), axe = [150, 120, 90, 60, 41].map(u => { const [g, d] = bords(u); return [f((Math.max(g, a.xb + 4) + d) / 2), u]; });
  const m = a.l[1], bas = 346, haut = 282, second = 214, gore = (a.xb + b.xa) / 2, k2 = 96;
  let s = a.svg + b.svg + trajetBlanc([[a.v[1], BAS], [a.v[1], 222], ...axe, [b.x, 8]]);
  s += zone(a.x0 + 3, 10, a.xb - 3, k2 - 14) + barriere(a.x0 + 1, a.xb - 1, k2);
  s += k5c(m, second + 14, haut - 12) + biseau([a.x0 + 8, bas], [m, haut], 'B21a1') + biseau([m, second], [a.xb - 6, b.nez + 2], 'B21a1', { k: .68, pas: 10 });
  s += approcheVoie([500, 458, 416, 374], { cote: -1, o });
  s += code(72, k2 + 3, 'K2', 'end') + code(72, 253, 'K5c', 'end') + repere(bas, haut, 6) + texte(10, 306, ['3 B21a1', 'biseau K5a', '150 m'])
    + repere(haut, second, 6) + code(10, 238, '400 m au moins') + code(72, 187, 'biseau K5a', 'end') + code(72, 198, 'et 3 B21a1', 'end')
    + `<path d="M84 ${k2 + 6} L84 154 M80 ${k2 + 6} l8 0 M80 154 l8 0" stroke="#334155" stroke-width="1"/>` + texte(78, 116, ['conseil :', '50 m au moins,', 'sans rien', 'ni personne'], 'end');
  s += empiler(() => P.KC1(gore, 21, ['ROUTE', 'BARRÉE'], 46) + code(gore + 5, 43, 'KC1') + P.B0(gore - 4, 64)) + code(gore + 13, 67, 'B0');
  s += P.KD22(328, 34) + code(328, 54, 'KD22', 'middle') + selon('KD21*', () => P.KD21(328, 72)) + code(328, 92, 'KD21*', 'middle') + colonne(COL_R.d + 4, [[266, 'KD42']]);
  s += texte(302, 112, ['virages', 'suivants :', 'KD43*, puis', 'KD22']) + texte(302, 166, ['panneaux', 'permanents', 'contraires :', 'à masquer']);
  return s + selon('KC1*', () => P.KC1(COL_R.d, 545, ['ROUTE BARRÉE', 'SORTIE OBLIGATOIRE'], 94)) + code(COL_R.d + 51, 548, 'KC1*') + distance(266, y, 'd', 344);
}

// --- Basculements : deux chaussées, le sens dévié monte, le sens opposé descend --------------------------------------------------
// Un rang de panneaux à droite (cote 1) ou à gauche (cote -1) de la route ; le premier est le plus près de la chaussée ;
// rep : abscisse où le premier panneau est répété (terre-plein central) ; dist : une ligne ou plusieurs sous l'étiquette
function rangSens(y, liste, { x, cote = 1, plaque = '', dist = '', rep = null }) {
  const un = (x0, [c, e, ...a]) => selon(e + (cote < 0 ? ' ↓' : ''), () => P[c](x0, y, ...a) + (c === 'AK5' ? feuxKR2(x0, y) : '') + (c === 'KD9' ? km2(x0, y + 2) : plaque && (c === 'AK5' || c[0] === 'K') ? panonceau(x0, y + 2, plaque, { jaune: true, l: Math.max(28, plaque.length * 4.6) }) : ''));
  const n = liste.length, xt = x + cote * (29 * (n - 1) + (liste[0]?.[0] === 'AK5' || liste[0]?.[0] === 'KD9' ? 21 : /^KD8[dr]$/.test(liste[0]?.[0]) ? 20 : 17)), ancre = cote > 0 ? 'start' : 'end', sous = [].concat(dist).filter(Boolean);
  return liste.map((p, i) => un(x + cote * 29 * i, p)).join('') + (rep === null ? '' : avec({ rep: true }, () => un(rep, liste[0])))
    + liste.map(([, e], i) => code(xt, y - (n > 1 ? 5 : sous.length ? 1 : -4) + 10 * i, e, ancre)).join('') + sous.map((l, i) => t(xt, y + (n > 1 ? 16 : 9) + 8.5 * i, l, { taille: 8, ancre, couleur: '#475569' })).join('');
}
// Vitesses d'un basculement, dans l'ordre rencontré : avant le biseau (trois au plus), au passage d'une chaussée à l'autre (70 au
// plus, art. 126 A), puis sur la partie à double sens si l'arrêté y relève la limite. Une valeur que l'arrêté ne donne pas n'est pas dessinée.
function vitessesBasculement(o = {}, b3 = 'B3') {
  const v = (Array.isArray(o?.vitesses) ? o.vitesses : typeof o?.vitesse === 'string' ? [o.vitesse] : ['110', '90', '70', '80']).map(String).filter((x, i, l) => /^\d{2,3}$/.test(x) && x !== l[i - 1]);
  const k = v.findIndex((x, i) => i > 0 && Number(x) > Number(v[i - 1])), avant = k < 0 ? [...v] : v.slice(0, k), double = k < 0 ? '' : v[k];
  const bascule = avant.length > 1 && Number(avant.at(-1)) <= 70 ? avant.pop() : '';
  return { ...prescriptions({ ...o, vitesses: avant }, undefined, b3), bascule, double, derniere: double || bascule };
}
// Bord d'un passage d'une chaussée à l'autre, de a à b : balises K5c rapprochées ; signaux : places, de 0 à 1, des B21a posés dessus
function bordPassage(a, b, signaux = [], code21 = 'B21a2') {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), en = u => [f(a[0] + (b[0] - a[0]) * u), f(a[1] + (b[1] - a[1]) * u)], r = 12 / long, bornes = [0, ...signaux.flatMap(u => [u - r, u + r]), 1];
  let s = '';
  for (let i = 0; i < bornes.length; i += 2) if (bornes[i + 1] - bornes[i] > .02) s += k5cOblique(en(bornes[i]), en(bornes[i + 1]), Math.max(1, Math.round((bornes[i + 1] - bornes[i]) * long / 12)));
  return s + signaux.map(u => signalAuSol(code21, ...en(u), { k: .5 })).join('');
}
function basculement(o = {}, partiel = false) {
  const { svg, g, d, tpc } = deuxChaussees({ voie: 22, bau: 8, tpc: 64, x0: 91, ouvertures: [[176, 232], [316, 374]] });
  const v = vitessesBasculement(o), xm = (tpc[0] + tpc[1]) / 2, D = { x: d.xb + 16 }, G = { x: g.xb - 16, cote: -1 }, [ag, ad] = [g.l[1], d.l[1]];
  const petit = { k: .46, pas: 8 }, retour = x => 222 - .396 * (x - g.v[0]), aller = x => 366 - .417 * (d.v[0] - x);                 // trajectoire au retour, à l'aller
  let s = svg;
  // sens opposé : sa voie de gauche se ferme avant de recevoir le sens dévié
  s += avec({ sens: 'oppose' }, () => biseau([g.xg - 1, 147], [ag, 186], 'B21a1', { ...petit, angle: 180 })) + k5c(ag, 198, 334, 14) + k8(ag + 4, g.xg + 5, 196, -1) + note(G.x + 12, 181, 'K8', { px: ag + 3, py: 196, ancre: 'end' });
  s += repere(147, 186, tpc[0] + 6) + texte(tpc[0] + 3, 97, ['biseau K5a', '150 m, avec', '3 B21a1 ↓'], 'start', true);
  // chaussée fermée : barrage à chevrons, zone de travaux, fin de chantier
  const bord = partiel ? ad - 2 : d.xb - 1, gauche = partiel ? d.x0 + 2 : ad + 2, k2 = 237;
  s += k8(d.x0 + 1, bord, 335, -1) + zone(gauche, k2 + 9, bord - 1, 296) + finDeChantier(() => barriere(d.x0 + 1, bord, k2));
  s += partiel ? k5c(ad, 206, 346, 14) : biseau([d.xb - 6, 416], [ad, 375], 'B21a2', petit) + repere(416, 375, tpc[1] - 5) + texte(tpc[1] - 9, 382, ['biseau K5a', '150 m, avec', '3 B21a2'], 'end', true);
  // trajets, et les deux bords de chaque passage
  s += trajetBlanc([[d.v[0], BAS], [d.v[0], 366], [g.v[0], 326], [g.v[0], 222], [d.v[0], 184], [d.v[0], 8]]) + (partiel ? trajetBlanc([[d.v[1], BAS], [d.v[1], 8]]) : '') + trajetBlanc([[g.v[1], 6], [g.v[1], BAS]]);
  s += bordPassage([ad - 7, aller(ad - 7) - 13], [tpc[0] - 2, aller(tpc[0] - 2) - 13], [0, .5], 'B21a2') + bordPassage([d.x0 + 2, aller(d.x0 + 2) + 13], [ag + 5, aller(ag + 5) + 13]);
  s += bordPassage([ag + 10, retour(ag + 10) - 13], [d.x0 + 2, retour(d.x0 + 2) - 13], [0, .5], 'B21a1') + bordPassage([tpc[0], retour(tpc[0]) + 13], [ad - 4, retour(ad - 4) + 13]);
  s += t(tpc[1] - 1, 182, '2 B21a1', { taille: 9, ancre: 'end', halo: true });
  // sens opposé, de haut en bas
  s += sequence([20, 61, 102, 143], v, { ...G, ferme: -1, rep: xm });
  s += rangSens(203, [['KD9', 'KD9'], ...paire(v.derniere, null)], { ...G, dist: 'KM2' }) + (v.fin ? rangSens(398, [['B31', v.fin]], G) + distance(346, 398, 'f', 10) : '');
  s += texte(G.x + 12, 246, v.derniere ? ['KD9 et B14', 'rappelés tous les', '2 km, chaque sens'] : ['KD9 rappelé', 'tous les 2 km,', 'chaque sens'], 'end') + note(G.x + 12, 290, 'K5c', { px: ag - 3, py: 287, ancre: 'end' });
  s += texte(4, 306, ['avant les travaux,', 'conseil : 50 m vides', 'au moins']);
  // sens dévié, de bas en haut
  if (partiel) {
    // une seule limite : au rang de 400 m, avec l'interdiction ; deux ou trois : la première avec le KD8 de 600 m, la troisième avec celui de 200 m
    const w = vitessesBasculement(o, 'B3a'), trois = !w.bascule && w.limites.length > 2, pres = w.bascule || (trois ? w.limites[2] : ''), [un, deux] = trois ? w.limites : w.limites.slice(-2);
    const loin = deux || pres ? un : '', milieu = paire(loin ? deux : un, w.b3);
    const rangs = [[[['AK5', 'AK5']], '800 m'], [[['KD8p', 'KD8'], ...paire(loin, null)], '600 m'], [milieu, '400 m'], [[['KD8p', 'KD8'], ...paire(pres, null)], '200 m']].filter(([q]) => q.length);
    const ys = rangs.map((_, i) => 543 - 150 * i / (rangs.length - 1));
    s += rangs.map(([q, m], i) => rangSens(ys[i], q, { ...D, rep: q[0][0] === 'AK5' || q[0][0] === 'KD8p' ? xm : null, ...(q[0][0] === 'KD8p' ? { plaque: m } : { dist: m }) })).join('');
  } else s += sequence([543, 502, 461, 420], v, { ...D, ferme: 1, rep: xm }) + rangSens(379, [['KD8', 'KD8', [true], -1], ...paire(v.bascule, null)], { ...D, plaque: '200 m' });
  // sur le terre-plein, à droite des véhicules déviés : double sens, puis annonce du retour ; leurs codes sont écrits à côté
  const auRetour = v.double ? v.bascule : '';
  const auTerrePlein = (y, liste, plaque) => liste.map(([c, e, ...a], i) => { const x = xm + 29 * i - 14.5; return P[c](x, y, ...a) + (i ? '' : plaque(x)); }).join('');
  s += auTerrePlein(290, [['KD9', 'KD9'], ...paire(v.double, null)], x => km2(x, 292)) + auTerrePlein(248, [['KD8', 'KD8', [true], 1], ...paire(auRetour, null)], x => panonceau(x, 250, '200 m', { jaune: true, l: 28 }));
  const codes = (y, l) => l.filter(Boolean).map((c, i) => t(tpc[1] + 2, y + 10 * i, c, { taille: 9, halo: true })).join('');
  if (partiel) {
    // à droite, pour la voie qui continue : la même limite que la voie déviée (art. 126 A), puis l'annonce du retour
    s += codes(311, ['KD9', 'KM2']) + rangSens(251, [['KD8q', 'KD8'], ...paire(auRetour, null)], { ...D, plaque: '200 m' }) + (v.double ? rangSens(302, [['B14', 'B14', v.double]], { ...D, dist: ['50 à 100 m', 'après le début', 'du chantier'] }) : '');
    s += note(d.xb + 6, 226, 'K2 fin de chantier', { px: bord + 1, py: k2 }) + note(d.xb + 6, 288, 'zone de travaux', { px: bord - 5, py: 285 }) + note(d.xb + 6, 341, 'K8', { px: bord + 1, py: 336 }) + note(d.xb + 6, 358, '2 B21a2', { px: ad + 1, py: 354 });
  } else {
    s += codes(245, ['KD8', auRetour && 'B14']) + codes(283, ['KD9', 'KM2', v.double && 'B14']);
    s += note(d.xb + 6, k2 + 3, 'K2 fin de chantier') + note(d.xb + 6, 273, 'zone de travaux', { px: d.xb - 5, py: 270 }) + note(d.xb + 6, 338, 'K8') + note(d.xb + 6, 358, '2 B21a2', { px: ad + 2, py: 354 });
  }
  return s + (v.fin ? rangSens(116, [['B31', v.fin]], D) + distance(176, 116, 'f', 338) : '') + texte(D.x - 10, 40, ['à droite :', 'panneaux du', 'sens dévié']) + texte(G.x + 10, 446, ['à gauche :', 'panneaux du', 'sens opposé'], 'end')
    + texte(G.x + 12, 494, ['chaque AK5 :', '3 feux KR2, la nuit'], 'end') + (v.finale ? texte(G.x + 12, 526, ['passage de moins', 'de 50 m : 50 km/h,', 'après un palier à 70'], 'end') : '');
}
// Séquence réglementaire d'une voie fermée (800, 600, 400 et 200 m), pour l'un ou l'autre sens ; ferme : 1 voie de droite, -1 de gauche ;
// les limites y ont la même place que dans approcheVoie
function sequence(ys, v, { x, cote = 1, ferme, rep }) {
  const [a600, a400, a200] = limites(v), milieu = paire(a400, v.b3), kd = ['KD10a', 'KD10a', 2, ferme];
  return rangSens(ys[0], [['AK5', 'AK5']], { x: x + 11 * cote, cote, rep, dist: '800 m', plaque: 'VOIE FERMÉE' })
    + rangSens(ys[1], [kd, ...paire(a600, null)], { x, cote, rep, plaque: '600 m' })
    + (milieu.length ? rangSens(ys[2], milieu, { x, cote, dist: '400 m' }) : '') + rangSens(ys[3], [kd, ...paire(a200, null)], { x, cote, rep, plaque: '200 m' });
}

// 6. Voies déportées, aucune supprimée ----------------------------------------------------------------------------------------
// AK5 à 1 000 m, KD8 à 800 et 400 m, AK3 à 200 m ; première limite à 600 m avec l'interdiction, dernière à 200 m avec l'AK3 ; s'il y en a
// trois, la deuxième est avec le KD8 de 400 m
function devoiement(o = {}) {
  const a = chaussee({ x0: 86, bdg: 14, bau: 22 }), p = prescriptions(o, undefined, 'B3a'), [premiere, deuxieme, derniere] = p.limites.length > 2 ? p.limites : [p.limites[0], '', p.limites[1]], [h1, h2, b2, b1] = [92, 132, 282, 326], n = [89, 126, 163];   // n : lignes des voies déportées
  const jaune = (i, tirets = '') => `<path d="${ligne([[a.l[i], b1], [n[i], b2], [n[i], h2], [a.l[i], h1]])}" stroke="${JAUNE}" stroke-width="2.4" fill="none"${tirets}/>`;
  let s = a.svg + `<rect x="${a.x0}" y="${h1}" width="${a.xb - a.x0}" height="${b1 - h1}" fill="${GRIS}"/>` + jaune(0) + jaune(1, ' stroke-dasharray="10 7"') + jaune(2);
  s += zone(n[2] + 9, h2 + 6, a.xb - 2, b2 - 66) + k16([[a.xb - 2, b1 - 4], [n[2] + 5, b2 - 4], [n[2] + 5, h2 - 4]]) + finDeChantier(() => barriere(n[2] + 11, a.xb, h2 - 6));
  s += [0, 1].map(i => trajetBlanc([[a.v[i], BAS], [a.v[i], b1], [(n[i] + n[i + 1]) / 2, b2], [(n[i] + n[i + 1]) / 2, h2], [a.v[i], h1], [a.v[i], 10]])).join('');
  s += P.K8c(190, b2 - 22, -1);
  s += note(214, b2 - 8, 'K8', { px: 203, py: b2 - 18 }) + texte(222, b2 - 37, ['conseil : 50 m au moins,', 'sans rien ni personne']) + repere(b2 - 26, b2 - 66, 214) + note(214, b2 + 14, 'K16, ou cônes K5a', { px: n[2] + 18, py: b2 + 11 }) + texte(214, b2 + 25, ['avec 3 B21a2']) + note(214, 212, 'zone de travaux', { px: 200, py: 209 }) + note(214, h2 - 3, 'K2 fin de chantier');
  s += texte(64, 190, ['marquage', 'jaune*'], 'end') + `<line x1="67" y1="192" x2="${n[0] - 1}" y2="192" stroke="#334155" stroke-width=".8"/>`;
  s += texte(64, b2 + 10, ['50 m de long', 'par mètre', 'de décalage'], 'end') + repere(b1, b2, 74);
  // retour : deux B21a1 à gauche des voies, KD8 200 m avant
  s += [.12, .88].map(u => signalAuSol('B21a1', f(n[0] - 13 + (a.l[0] - n[0]) * u), f(h2 - (h2 - h1) * u), { k: .6 })).join('') + texte(62, 109, ['2 B21a1'], 'end');
  s += rangSens(172, [['KD8r', 'KD8']], { x: COL_R.d, plaque: '200 m' });
  const milieu = paire(premiere, p.b3), rangs = [[[['AK5', 'AK5']], '1 000 m'], [[['KD8d', 'KD8']], '800 m'], [milieu, '600 m'], [[['KD8d', 'KD8'], ...paire(deuxieme, null)], '400 m'], [[['AK3', 'AK3'], ...paire(derniere, null)], '200 m']].filter(([q]) => q.length);
  const ys = rangs.map((_, i) => 543 - 182 * i / (rangs.length - 1));
  s += rangs.map(([q, m], i) => rangSens(ys[i], q, { x: COL_R.d, rep: q[0][0][0] === 'B' ? null : COL_R.g, ...(q[0][0] === 'KD8d' ? { plaque: m } : { dist: i ? m : [m, '3 feux KR2, la nuit'] }) })).join('');
  if (o?.depassement === undefined) s += texte(6, ys[2] - 10, ['B3a si la voie', 'de gauche', 'fait moins de', '3,20 m']);
  return s + finPrescription(44, o) + (p.fin ? distance(h2 - 6, 44, 'f', 346) : '');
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
  s += vehicule(a.v[1], y4 - 22, { ak5: true }) + equipier(a.v[1] - 8, y4 + 11) + equipier(a.v[1] + 8, y4 + 28) + avance(a.v[1], 26, 18);
  avec({ porte: true }, () => noter('KR2'));
  s += [[0, -5], [-7, 7], [7, 7]].map(([u, w]) => `<circle cx="${a.v[1] + u}" cy="${y4 - 22 + w}" r="2.2" fill="#fde047" stroke="${NOIR}" stroke-width=".7"/>`).join('') + note(238, y4 - 24, 'AK5 à trois feux KR2', { px: a.v[1] + 13, py: y4 - 24 }) + texte(238, y4 - 13, ['à l’arrière du véhicule']);
  s += distance(y1, y2, '300 à 600 m', 8) + distance(y2, y3, '150 à 200 m', 8) + distance(y3, y4 + 40, '50 à 150 m', 8) + texte(13, 171, ['50 m vides :', 'un conseil']);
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
    panneaux: ['KC1', 'AK5', 'KD42', 'K5a', 'K8', 'K2', 'B0', 'KD22'], pied: piedSeparees('de la sortie'), dessin: bretelleSortie },
  { id: 'bretelle-acces', titre: 'Bretelle d’accès fermée, déviation par la route ordinaire',
    resume: 'L’entrée est barrée ; la déviation est signalée sur la route qui y mène, pas sur la chaussée principale.',
    panneaux: ['KC1', 'KD42', 'K8', 'K2', 'KD21', 'KD22', 'B0'], pied: PIED_SEPAREES_SANS_FIN, dessin: bretelleAcces },
  { id: 'coupure-sortie', titre: 'Section fermée, sortie obligatoire',
    resume: 'La voie de gauche se ferme, puis celle de droite conduit tous les véhicules vers la bretelle de sortie.',
    panneaux: ['KC1', 'AK5', 'KD10a', 'B14', 'B3', 'B21a1', 'K5a', 'K5c', 'KD42', 'K2', 'B0', 'KD22', 'KD21'], pied: PIED_SEPAREES_SANS_FIN, dessin: coupureSortie },
  { id: 'basculement', titre: 'Basculement total : une voie par sens sur la même chaussée',
    resume: 'Une chaussée est fermée ; ses véhicules passent sur l’autre, mise à double sens, puis reviennent.',
    panneaux: ['AK5', 'KD10a', 'B14', 'B3', 'K5a', 'B21a2', 'B21a1', 'K5c', 'KD8', 'K8', 'KD9', 'KM2', 'K2', 'B31'], ...X, dessin: o => basculement(o) },
  { id: 'basculement-partiel', titre: 'Basculement partiel : une voie sur l’autre chaussée, une voie reste',
    resume: 'La voie de gauche contourne le chantier par l’autre chaussée ; la voie de droite continue tout droit.',
    panneaux: ['AK5', 'KD8', 'B14', 'B3', 'B21a2', 'B21a1', 'K5c', 'K8', 'KD9', 'KM2', 'K2', 'B31', 'KD10a', 'K5a'], pied: piedSeparees('du passage ou du biseau'), dessin: o => basculement(o, true) },
  { id: 'devoiement', titre: 'Voies déportées et rétrécies, aucune voie supprimée',
    resume: 'Les deux voies restent ouvertes, plus étroites et décalées pour laisser la place au chantier.',
    panneaux: ['AK5', 'KD8', 'B14', 'B3', 'AK3', 'K16', 'K8', 'B21a1', 'K2', 'B31'], pied: piedSeparees('du déport'), dessin: devoiement },
  { id: 'mobile-bau', titre: 'Chantier mobile sur la bande d’arrêt d’urgence',
    resume: 'Le véhicule du chantier porte la signalisation et avance avec l’équipe ; aucune voie n’est touchée.',
    panneaux: ['AK5', 'KR2', 'KR41'], pied: PIED_SEPAREES_SANS_FIN, dessin: mobileBau },
  { id: 'mobile-voie', titre: 'Chantier mobile sur la voie de droite, avec flèches lumineuses',
    resume: 'Deux flèches lumineuses, portées par des véhicules, rabattent la circulation et avancent avec le chantier.',
    panneaux: ['AK5', 'KR2', 'KD10a', 'FLR'], pied: PIED_SEPAREES_SANS_FIN, dessin: mobileVoie },
];
