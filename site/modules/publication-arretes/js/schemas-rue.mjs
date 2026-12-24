// Schémas de principe des communes, famille « chaussée et alternats » (23/12/2026) : chantier qui mord sur la voie,
// circulation alternée (panneaux, piquets, feux), rue à sens unique à deux voies. DESSINÉS ICI par InfraCarto avec la
// boîte à outils dessin-chantier.mjs ; aucune planche d'un guide n'est reprise. Pur : renvoie des chaînes SVG.
//
// Règles : IISR, 8e partie, art. 124 (AK5 d'abord ; balisage frontal K8 ou K2 ; biseau de cônes avec B21a ; K2 « fin de
// chantier »), 125 et 132 (distances d, s, f), 126 (vitesse, fin de prescription), 127 (alternats : AK17 avant les feux,
// KC1 avant les piquets, B15 côté chantier), 130 (sens opposé : un AK5 suffit s'il n'est pas gêné).
//
// Le chantier est au même endroit, sur la voie de droite du sens qui monte ; le sens opposé reprend les mêmes hauteurs en
// miroir. dessin({ vitesse, depassement }) : la vitesse écrite dans l'arrêté, '' s'il n'y en a pas (alors ni B14, ni B31 devenu
// inutile) ; depassement : true ou false selon que l'arrêté interdit ou non de dépasser ('pl' : aux poids lourds seulement).
import { COL, rue, poser, t, mat, zone, cones, barriere, distance, k8, k5c, k10, kr11, trajet, note, circule, pictos } from './dessin-chantier.mjs';
import { avec, compte, finDeChantier, selon, surUnMat } from './releve.mjs';

// Hauteurs du sens qui monte : régulation, K8, zone, K2, fin de prescription
const Y = { regle: 378, k8: 352, bas: 342, haut: 222, k2: 212, fin: 146 };
const miroir = y => Y.k8 + Y.k2 - y;
const DROITE = 347;                         // repères de distance du sens qui monte, à droite de ses panneaux
const mention = (x, y, txt, ancre = 'middle') => t(x, y, txt, { taille: 9, ancre, halo: true });
const vitesse = (o = {}) => { const v = String(o?.vitesse ?? '30'); return /^\d{1,3}$/.test(v) ? v : ''; };

// --- Panneaux --------------------------------------------------------------------------------------------------------
// Signes absents de la boîte à outils : KC1 sur deux lignes ; KD10a, une voie en moins (la droite rejoint la gauche)
const kc1 = compte('KC1', (x, y) => `${mat(x, y + 4)}<rect x="${x - 28}" y="${y - 10}" width="56" height="24" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>`
  + ['CIRCULATION', 'ALTERNÉE'].map((l, i) => t(x, y - .5 + 9.5 * i, l, { taille: 7.4, ancre: 'middle', gras: true })).join(''), () => ({ valeur: 'CIRCULATION ALTERNÉE' }));
const kd10a = compte('KD10a', (x, y) => `${mat(x, y)}<rect x="${x - 12}" y="${y - 13}" width="24" height="26" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>`
  + pictos.haut(x - 4, y, '#111', 9, 2.2) + pictos.trait(`M${x + 6} ${y + 9} L${x + 6} ${y + 4} L${x - 4} ${y - 2}`, '#111', 2.2));
function panneau(x, y, code, etiquette, oppose, ...args) {
  const nom = etiquette + (oppose ? ' ↓' : '');
  if (code === 'KC1') { const cx = oppose ? x + 8 : x; return selon(nom, () => kc1(cx, y)) + t(cx + 5, y + 24, nom, { taille: 9 }); }
  if (code === 'KD10a') return selon(nom, () => kd10a(x, y)) + t(x + 17, y + 4, nom, { taille: 9 });
  return poser([[y, code, etiquette, ...args]], x, { oppose });
}
// Annonce d'un sens : liste dans l'ordre rencontré, [code, étiquette, ...arguments] ou deux panneaux sur un même mât
// ([[…], […]], celui du haut d'abord). Rangés depuis le chantier (repère y0) : sans B14, tout se rapproche, sans trou.
const RANG = 52, MAT = 28;
function annonce(liste, y0, { oppose = false, premier = Y.regle + 56 } = {}) {
  const x = oppose ? COL.g : COL.d, place = y => (oppose ? miroir(y) : y);
  const rangs = liste.map((_, i) => premier + RANG * (liste.length - 1 - i));
  const un = (y, [code, etiquette = code, ...args]) => panneau(x, y, code, etiquette, oppose, ...args);
  return liste.map((p, i) => {
    const y = place(rangs[i]);
    if (!Array.isArray(p[0])) return un(y, p);
    const h = oppose ? y : y - MAT;
    return surUnMat(() => un(h, p[0]) + un(h + MAT, p[1]));
  }).join('') + rangs.map((y, i) => cote(y, rangs[i + 1] ?? y0, rangs.length > 1 ? 'd' : 's', oppose)).join('');
}
const cote = (a, b, nom, oppose = false) => (oppose ? distance(miroir(a), miroir(b), nom) : distance(a, b, nom, DROITE));
const fin = (oppose = false, etiquette = 'B31') => panneau(oppose ? COL.g : COL.d, oppose ? miroir(Y.fin) : Y.fin, 'B31', etiquette, oppose) + cote(Y.k2, Y.fin, 'f', oppose);

// --- Chantier et rue ---------------------------------------------------------------------------------------------------
// Chantier sur la voie de droite, à partir de l'abscisse x : K5c le long, K2 à la fin, K8 devant (sauf biseau)
function chantier(r, x, { bas = Y.bas, haut = Y.haut, k2 = Y.k2, front = Y.k8 } = {}) {
  const bord = r.xd - 1, milieu = (haut + bas) / 2;
  return zone(x + 4, haut, bord - 1, bas) + k5c(x, haut - 2, bas + 4) + finDeChantier(() => barriere(x, bord, k2))
    + (front ? k8(x, bord, front, -1) + note(246, front + 3, 'K8', { px: bord + 2, py: front }) : '')
    + note(246, k2 + 3, 'K2 fin de chantier', { px: bord + 2, py: k2 })
    + note(246, milieu + 3, 'zone de travaux', { px: bord - 5, py: milieu }) + note(86, milieu + 3, 'K5c', { px: x - 3, py: milieu, ancre: 'end' });
}
// Rue dont l'axe s'interrompt de y1 à y2, là où les balises K5c sont posées dessus
function rueCoupee(y1, y2) {
  const r = rue({ axe: 'aucun' });
  const axe = [[0, y1], [y2, 570]].map(([a, b]) => `<line x1="${r.xm}" y1="${a}" x2="${r.xm}" y2="${b}" stroke="#fff" stroke-width="1.8" stroke-dasharray="12 12"/>`).join('');
  return { ...r, svg: r.svg + axe };
}

// --- Le chantier mord sur la voie, on se croise encore ---------------------------------------------------------------
function empietementLeger(o) {
  const r = rue(), x = r.xd - 20, v = vitesse(o);
  return r.svg + chantier(r, x)
    + trajet([[190, 556], [190, 400], [180, 366], [180, 200], [190, 166], [190, 14]]) + trajet([[142, 14], [142, 556]])
    + annonce([['AK5'], ['AK3', 'AK3*'], ...(v ? [['B14', 'B14', v]] : [])], Y.k8) + (v ? fin() + fin(true) : '')
    + annonce([['AK5'], ...(v ? [['B14', 'B14', v]] : [])], Y.k8, { oppose: true, premier: Y.regle + 56 + (v ? 0 : RANG) });   // la limite vaut dans les deux sens
}
function empietementFort(o) {
  const r = rue(), x = r.xd - 38, v = vitesse(o), d = o?.depassement;
  // B3 : posé si l'arrêté interdit de dépasser, absent s'il ne le fait pas, « selon le besoin » si on ne le sait pas ;
  // 'pl' (service routier) : l'interdiction ne vise que les poids lourds, B3a
  const b3 = d === false ? null : d === 'pl' ? ['B3a', 'B3a'] : ['B3', d ? 'B3' : 'B3*'], b14 = v ? ['B14', 'B14', v] : null;
  const prescriptions = b14 && b3 ? [[b14, b3]] : [b14 || b3].filter(Boolean);
  const liste = [['AK5'], ['AK3', 'AK3*'], ...prescriptions];
  const sens = oppose => annonce(liste, Y.k8, { oppose }) + (prescriptions.length ? fin(oppose, v || d ? 'B31' : 'B31*') : '');
  return r.svg + chantier(r, x)
    + trajet([[190, 556], [190, 410], [160, 366], [160, 200], [190, 156], [190, 14]]) + trajet([[142, 14], [142, 170], [134, 200], [134, 366], [142, 396], [142, 556]])
    + sens(false) + sens(true);
}

// --- Circulation alternée : un dessin, trois régulations --------------------------------------------------------------
// deuxieme : panneau du deuxième rang ; regle(r) : ce qui règle le passage, à l'entrée du passage dans les trois schémas.
// Le sens gêné par le chantier attend, l'autre passe : c'est la règle du B15 et du C18, et un moment du cycle ailleurs.
function alternat(o, deuxieme, regle) {
  const r = rueCoupee(Y.k2 - 8, Y.k8 + 8), v = vitesse(o);
  const liste = [['AK5'], deuxieme, ...(v ? [['B14', 'B14', v]] : [])];
  const sens = oppose => annonce(liste, Y.regle, { oppose }) + (v ? fin(oppose) : '');
  return r.svg + chantier(r, r.xm + 2)
    + trajet([[142, 22], [142, 556]]) + mention(142, 15, 'passe') + trajet([[190, 556], [190, 394]]) + mention(190, 383, 'attend')
    + sens(false) + sens(true) + regle(r);
}
const parPanneaux = () => panneau(COL.d, Y.regle, 'B15', 'B15', false) + panneau(COL.g, miroir(Y.regle), 'C18', 'C18', true);
// Feux ou agents au bord de la chaussée, agrandis (ils sont le sujet du schéma), leur couleur écrite en toutes lettres
// pour l'impression en noir et blanc ; k : grossissement ; droite, gauche : écart au bord de la chaussée
const auBord = (signe, code, k, droite, gauche) => {
  const un = (x, y, couleur) => `<g transform="translate(${x} ${y}) scale(${k})">${signe(0, 0, couleur)}</g>`;
  return r => un(r.td0 + droite, Y.regle, 'rouge') + note(246, Y.regle + 6, `${code} rouge`)
    + avec({ sens: 'oppose' }, () => un(r.tg1 - gauche, miroir(Y.regle), 'vert')) + note(88, miroir(Y.regle) + 4, `${code} vert ↓`, { ancre: 'end' });
};

// --- Rue à sens unique à deux voies : la voie de droite est fermée -----------------------------------------------------
function sensUniqueVoie(o) {
  const pied = 384, tete = 300, haut = 164, k2 = 154, f = 88, v = vitesse(o);      // biseau de pied à tete, puis zone jusqu'à haut
  const r = rueCoupee(k2 - 8, tete + 8), x = r.xm + 2, bord = r.xd - 1;
  return r.svg + cones(bord - 3, pied, x, tete, 6) + chantier(r, x, { bas: tete - 14, haut, k2, front: 0 })
    + trajet([[142, 556], [142, 14]]) + trajet([[190, 556], [190, 450], [146, 380]]) + circule(190, 60)
    + `<line x1="${bord + 2}" y1="${pied}" x2="279" y2="${pied}" stroke="#334155" stroke-width=".8"/>` + panneau(COL.d, pied, 'B21a2', 'B21a2', false)
    + note(246, 331, 'K5a', { px: 187, py: 328 }) + distance(pied, tete, 'biseau', 50)
    + note(86, 418, 'rabattement', { px: 163, py: 415, ancre: 'end' }) + note(86, 63, 'sens unique', { px: 138, py: 60, ancre: 'end' })
    + mention(8, 484, 'panneaux répétés', 'start') + mention(8, 495, 'à gauche si besoin', 'start')
    + annonce([['AK5'], ['KD10a', 'KD10a*'], ...(v ? [['B14', 'B14', v]] : [])], pied, { premier: pied + 50 })
    + (v ? panneau(COL.d, f, 'B31', 'B31', false) + cote(k2, f, 'f') : '');
}

const retrecie = (modele, p) => modele === 'trav-neutralisee' && (!p?.neutralisation || p.neutralisation === 'retrecie');
const alterne = (...valeurs) => (modele, p) => modele === 'trav-alternee' && valeurs.includes(p?.regulation || '');

export const SCHEMAS_RUE = [
  { id: 'empietement-leger', titre: 'Chantier qui mord un peu sur la voie : on se croise encore',
    resume: 'À choisir si les véhicules se croisent encore sans gêne, chacun dans sa voie.',
    panneaux: ['AK5', 'AK3', 'B14', 'K8', 'K5c', 'K2', 'B31'], propose: retrecie, dessin: empietementLeger },
  { id: 'empietement-fort', titre: 'Chantier qui prend presque toute une voie : croisement difficile',
    resume: 'À choisir si l’on se croise encore, mais avec peine ; si c’est impossible, prendre une circulation alternée.',
    panneaux: ['AK5', 'AK3', 'B14', 'B3', 'K8', 'K5c', 'K2', 'B31'], propose: retrecie, dessin: empietementFort },
  { id: 'alternat-panneaux', titre: 'Circulation alternée par panneaux de priorité',
    resume: 'Une seule voie reste libre ; le sens gêné par le chantier cède le passage à l’autre.',
    panneaux: ['AK5', 'AK3', 'B14', 'B15', 'C18', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('priorite'), dessin: o => alternat(o, ['AK3', 'AK3*'], parPanneaux) },
  { id: 'alternat-piquets', titre: 'Circulation alternée par deux agents munis de piquets',
    resume: 'Une seule voie reste libre ; un agent à chaque bout fait passer un sens, puis l’autre.',
    panneaux: ['AK5', 'KC1', 'B14', 'K10', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('piquets'), dessin: o => alternat(o, ['KC1'], auBord(k10, 'K10', 1.15, 10, 14.5)) },
  { id: 'alternat-feux', titre: 'Circulation alternée par feux de chantier',
    resume: 'Une seule voie reste libre ; les feux donnent le passage à un sens, puis à l’autre.',
    panneaux: ['AK5', 'AK17', 'B14', 'KR11', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('feux', ''), dessin: o => alternat(o, ['AK17'], auBord(kr11, 'KR11', 1.25, 9, 9)) },
  { id: 'sens-unique-voie', titre: 'Rue à sens unique à deux voies : une voie fermée',
    resume: 'Dessiné pour la voie de droite ; pour la voie de gauche, le retourner et poser un B21a1 au lieu du B21a2.',
    panneaux: ['AK5', 'KD10a', 'B14', 'B21a2', 'K5a', 'K5c', 'K2', 'B31'], propose: (modele, p) => modele === 'trav-neutralisee' && ['droite', 'gauche'].includes(p?.neutralisation), dessin: sensUniqueVoie },
];
