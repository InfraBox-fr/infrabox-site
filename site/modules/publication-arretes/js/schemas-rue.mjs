// Schémas de principe des communes, famille « chaussée et alternats » (23/12/2026) : chantier qui mord sur la voie,
// circulation alternée (panneaux, piquets, feux), rue à sens unique à deux voies. DESSINÉS ICI par InfraCarto avec la
// boîte à outils dessin-chantier.mjs ; aucune planche d'un guide n'est reprise. Pur : renvoie des chaînes SVG.
//
// Règles : IISR, 8e partie, art. 124 (AK5 d'abord ; balisage frontal K8 ou K2 ; biseau de cônes avec B21a ; K2 « fin de
// chantier »), 125 et 132 (distances d, s, f), 126 (vitesse, fin de prescription), 127 (alternats : AK17 avant les feux,
// KC1 avant les piquets, B15 côté chantier), 130 (sens opposé : un AK5 suffit s'il n'est pas gêné) ; 4e partie, art. 64.
//
// Le chantier est au même endroit, sur la voie de droite du sens qui monte ; le sens opposé reprend les mêmes hauteurs en
// miroir. dessin({ vitesse, depassement }) : la vitesse écrite dans l'arrêté, '' s'il n'y en a pas ; depassement : true ou
// false selon que l'arrêté interdit ou non de dépasser ('pl' : aux poids lourds seulement). Le B3 se pose à côté du panneau
// de deuxième rang ; sans lui, à son propre rang, entre l'AK5 et le B14. Un B31 ferme le chantier dès qu'il y a un B14 ou un B3.
import { COL, PANNEAUX, panneauDepassement, rue, t, mat, zone, cones, barriere, distance, k8, k5c, k10, kr11, trajet, note, circule, pictos } from './dessin-chantier.mjs';
import { avec, compte, finDeChantier, selon } from './releve.mjs';

// Hauteurs du sens qui monte : régulation, K8, zone, K2, fin de prescription ; ALTERNE : passage alterné, dont les points
// d'arrêt sont reculés du K8 et du K2
const Y = { regle: 378, k8: 352, bas: 342, haut: 222, k2: 212, fin: 146 };
const ALTERNE = { front: 340, bas: 330, haut: 234, k2: 224 };
const miroir = y => Y.k8 + Y.k2 - y;
const DROITE = 347, GAUCHE = 8;             // repères de distance : à droite des panneaux du sens qui monte, à gauche des autres
const mention = (x, y, txt, ancre = 'middle') => t(x, y, txt, { taille: 9, ancre, halo: true });
const lignes = (x, y, textes) => textes.map((txt, i) => mention(x, y + 11 * i, txt, 'start')).join('');
const vitesse = (o = {}) => { const v = String(o?.vitesse ?? '30'); return /^\d{1,3}$/.test(v) ? v : ''; };

// --- Panneaux --------------------------------------------------------------------------------------------------------
// Signes absents de la boîte à outils : KC1 sur deux lignes ; KD10a, une voie en moins (la droite rejoint la gauche)
const kc1 = compte('KC1', (x, y) => `${mat(x, y + 4)}<rect x="${x - 28}" y="${y - 10}" width="56" height="24" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>`
  + ['CIRCULATION', 'ALTERNÉE'].map((l, i) => t(x, y - .5 + 9.5 * i, l, { taille: 7.4, ancre: 'middle', gras: true })).join(''), () => ({ valeur: 'CIRCULATION ALTERNÉE' }));
const kd10a = compte('KD10a', (x, y) => `${mat(x, y)}<rect x="${x - 12}" y="${y - 13}" width="24" height="26" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>`
  + pictos.haut(x - 4, y, '#111', 9, 2.2) + pictos.trait(`M${x + 6} ${y + 9} L${x + 6} ${y + 4} L${x - 4} ${y - 2}`, '#111', 2.2));
const SIGNES = { ...PANNEAUX, KC1: kc1, KD10a: kd10a };
const signe = (x, y, code, nom, ...args) => selon(nom, () => SIGNES[code](x, y, ...args));
function panneau(x, y, code, etiquette, oppose, ...args) {
  const nom = etiquette + (oppose ? ' ↓' : ''), large = code === 'KC1', cx = large && oppose ? x + 8 : x;
  return signe(cx, y, code, nom, ...args) + (large ? t(cx + 5, y + 24, nom, { taille: 9 }) : t(x + 17, y + 4, nom, { taille: 9 }));
}
// Deux panneaux au même rang, côte à côte, chacun sur son mât ; leur code s'écrit à droite du mât
function paire(y, deux, oppose) {
  const l = deux.map(([code]) => (code === 'KC1' ? 56 : 28)), large = l[0] + l[1] > 56;
  let x = oppose ? (large ? 15 : 20) : (large ? 246 : 250);
  return deux.map(([code, etiquette = code, ...args], i) => {
    const cx = x + l[i] / 2, fleche = oppose ? ' ↓' : '';
    x += l[i] + (large ? 3 : oppose ? 8 : 12);
    return signe(cx, y, code, etiquette + fleche, ...args) + t(cx + 4, y + 24, etiquette + (i ? fleche : ''), { taille: 9 });
  }).join('');
}
// Annonce d'un sens : liste dans l'ordre rencontré, [code, étiquette, ...arguments] ou deux panneaux côte à côte
// ([[…], […]]). Rangés depuis le chantier (repère y0) : sans B14, tout se rapproche, sans trou.
const RANG = 52, PREMIER = Y.regle + 56;
function annonce(liste, y0, { oppose = false, premier = PREMIER } = {}) {
  const x = oppose ? COL.g : COL.d, place = y => (oppose ? miroir(y) : y);
  const rangs = liste.map((_, i) => premier + RANG * (liste.length - 1 - i));
  return liste.map((p, i) => {
    if (Array.isArray(p[0])) return paire(place(rangs[i]), p, oppose);
    const [code, etiquette = code, ...args] = p;
    return panneau(x, place(rangs[i]), code, etiquette, oppose, ...args);
  }).join('') + rangs.map((y, i) => cote(y, rangs[i + 1] ?? y0, rangs.length > 1 ? 'd' : 's', oppose)).join('');
}
const cote = (a, b, nom, oppose = false) => (oppose ? distance(miroir(a), miroir(b), nom, GAUCHE) : distance(a, b, nom, DROITE));
const repere = (y1, y2, x) => `<path d="M${x} ${y1} L${x} ${y2} M${x - 4} ${y1} L${x + 4} ${y1} M${x - 4} ${y2} L${x + 4} ${y2}" stroke="#334155" stroke-width="1"/>`;
const fin = (oppose = false, etiquette = 'B31', k2 = Y.k2) => panneau(oppose ? COL.g : COL.d, oppose ? miroir(Y.fin) : Y.fin, 'B31', etiquette, oppose) + cote(k2, Y.fin, 'f', oppose);
// Le B3 à côté du panneau de deuxième rang ; le B14, s'il y en a un, à son propre rang
const avecB3 = (p, b3) => (b3 ? [p, b3] : p);
const b14 = v => (v ? [['B14', 'B14', v]] : []);

// --- Chantier et rue ---------------------------------------------------------------------------------------------------
// Chantier sur la voie de droite, à partir de l'abscisse x : K5c le long, K2 à la fin, K8 devant ; yK5c : hauteur de la note K5c
function chantier(r, x, { bas = Y.bas, haut = Y.haut, k2 = Y.k2, front = Y.k8, yK5c = null } = {}) {
  const bord = r.xd - 1, milieu = (haut + bas) / 2, yk = yK5c ?? milieu;
  return zone(x + 4, haut, bord - 1, bas) + k5c(x, haut - 2, bas + 4) + finDeChantier(() => barriere(x, bord, k2))
    + k8(x, bord, front, -1) + note(246, front + 3, 'K8', { px: bord + 2, py: front })
    + note(246, k2 + 3, 'K2 fin de chantier', { px: bord + 2, py: k2 })
    + note(246, milieu + 3, 'zone de travaux', { px: bord - 5, py: milieu }) + note(86, yk + 3, 'K5c', { px: x - 3, py: yk, ancre: 'end' });
}
// Rue dont l'axe s'interrompt de y1 à y2, là où les balises K5c sont posées dessus
function rueCoupee(y1, y2) {
  const r = rue({ axe: 'aucun' });
  const axe = [[0, y1], [y2, 570]].map(([a, b]) => `<line x1="${r.xm}" y1="${a}" x2="${r.xm}" y2="${b}" stroke="#fff" stroke-width="1.8" stroke-dasharray="12 12"/>`).join('');
  return { ...r, svg: r.svg + axe };
}

// --- Le chantier mord sur la voie, on se croise encore ---------------------------------------------------------------
function empietementLeger(o) {
  const r = rue(), x = r.xd - 20, v = vitesse(o), b3 = panneauDepassement(o);
  const enFace = [['AK5'], ...(b3 ? [b3] : []), ...b14(v)];       // la limite et l'interdiction valent dans les deux sens
  return r.svg + chantier(r, x)
    + trajet([[190, 556], [190, 400], [180, 366], [180, 200], [190, 166], [190, 14]]) + trajet([[142, 14], [142, 556]])
    + annonce([['AK5'], avecB3(['AK3', 'AK3*'], b3), ...b14(v)], Y.k8) + annonce(enFace, Y.k8, { oppose: true, premier: PREMIER + (enFace.length > 1 ? 0 : RANG) })
    + (v || b3 ? fin() + fin(true) : '');
}
function empietementFort(o) {
  const r = rue(), x = r.xd - 38, v = vitesse(o), pied = 396, b3 = panneauDepassement(o, ['B3', 'B3*']);      // sans arrêté : « selon le besoin »
  const debut = [['AK5'], avecB3(['AK3', 'AK3*'], b3)], b6d = ['B6d', 'B6d*'];
  const fins = v || b3 ? [false, true].map(oppose => fin(oppose, v || o?.depassement ? 'B31' : 'B31*')).join('') : '';
  return r.svg + chantier(r, x) + cones(r.xd - 4, pied, x + 2, 366, 4) + mention(246, 377, 'biseau K5a,', 'start') + mention(246, 388, '15 m au moins en ville', 'start')
    + `<line x1="244" y1="374" x2="193" y2="377" stroke="#334155" stroke-width=".8"/>`
    + trajet([[190, 556], [190, 436], [160, 382], [160, 200], [190, 156], [190, 14]]) + trajet([[142, 14], [142, 170], [134, 200], [134, 366], [142, 396], [142, 556]])
    + annonce([...debut, ...b14(v)], pied) + annonce([...debut, v ? [...b14(v), b6d] : b6d], Y.k8, { oppose: true }) + fins
    + lignes(22, 169, ['B6d* ou B6a1*,', 'selon l’arrêté']);
}

// --- Circulation alternée : un dessin, trois régulations --------------------------------------------------------------
// deuxieme : panneau du deuxième rang ; regle(r) : ce qui règle le passage, à l'entrée du passage dans les trois schémas.
// Le sens gêné par le chantier attend, l'autre passe : c'est la règle du B15 et du C18, et un moment du cycle ailleurs.
// legende : conditions d'emploi ; recul : distance en ville du dernier panneau à l'agent ou au feu ; premier : panneau(x) de premier rang.
function alternat(o, deuxieme, regle, { legende = [], recul = false, premier = ['AK5'] } = {}) {
  const a = ALTERNE, r = rueCoupee(a.k2 - 8, a.front + 8), v = vitesse(o), b3 = panneauDepassement(o);
  const sens = oppose => annonce([premier, avecB3(deuxieme, b3), ...b14(v)], Y.regle, { oppose }) + (v || b3 ? fin(oppose, 'B31', a.k2) : '');
  return r.svg + chantier(r, r.xm + 2, { ...a, yK5c: 244 })
    + trajet([[142, 22], [142, 556]]) + mention(142, 15, 'passe') + trajet([[190, 556], [190, 394]]) + mention(190, 383, 'attend')
    + sens(false) + sens(true) + regle(r)
    + repere(Y.regle, a.front, DROITE) + mention(342, 359, 'hors ville, 30 m', 'end') + repere(miroir(Y.regle), a.k2, GAUCHE) + lignes(recul ? 20 : 46, 208, ['hors ville,', '30 m'])
    + (recul ? mention(342, 411, 'en ville, 20 m au moins', 'end') + lignes(20, 167, ['en ville,', '20 m au moins']) : '')
    + lignes(4, 266, legende);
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
  const pied = 384, tete = 300, front = 288, haut = 164, k2 = 154, f = 88, v = vitesse(o), b3 = panneauDepassement(o);      // biseau de pied à tete, K8, puis zone jusqu'à haut
  const r = rueCoupee(k2 - 8, tete + 8), x = r.xm + 2, bord = r.xd - 1, xm = (bord - 3 + x) / 2, ym = (pied + tete) / 2;
  const b21 = (y, px) => `<line x1="${px}" y1="${y}" x2="279" y2="${y}" stroke="#334155" stroke-width=".8"/>` + panneau(COL.d, y, 'B21a2', 'B21a2', false);
  return r.svg + cones(bord - 3, pied, x, tete, 6) + chantier(r, x, { bas: front - 10, haut, k2, front })
    + trajet([[142, 556], [142, 14]]) + trajet([[190, 556], [190, 450], [146, 380]]) + circule(190, 60)
    + b21(pied, bord + 2) + b21(ym, xm + 5)
    + repere(tete, pied, 14) + lignes(20, 332, ['biseau K5a :', '15 m au moins,', '30 m à 70 km/h'])
    + note(86, 418, 'rabattement', { px: 163, py: 415, ancre: 'end' }) + note(86, 63, 'sens unique', { px: 138, py: 60, ancre: 'end' })
    + lignes(8, 484, ['annonce répétée', 'à gauche :', 'souhaitable'])
    + annonce([['AK5'], avecB3(['KD10a', 'KD10a*'], b3), ...b14(v)], pied, { premier: pied + 50 })
    + (v || b3 ? panneau(COL.d, f, 'B31', 'B31', false) + cote(k2, f, 'f') : '');
}

const retrecie = (modele, p) => modele === 'trav-neutralisee' && (!p?.neutralisation || p.neutralisation === 'retrecie');
const alterne = (...valeurs) => (modele, p) => modele === 'trav-alternee' && valeurs.includes(p?.regulation || '');

export const SCHEMAS_RUE = [
  { id: 'empietement-leger', titre: 'Chantier qui mord un peu sur la voie : on se croise encore',
    resume: 'À choisir si les véhicules se croisent encore sans gêne, chacun dans sa voie.',
    panneaux: ['AK5', 'AK3', 'B14', 'K8', 'K5c', 'K2', 'B31'], propose: retrecie, dessin: empietementLeger },
  { id: 'empietement-fort', titre: 'Chantier qui prend presque toute une voie : croisement difficile',
    resume: 'À choisir si l’on se croise encore, mais avec peine ; si c’est impossible, prendre une circulation alternée.',
    panneaux: ['AK5', 'AK3', 'B3', 'B14', 'K5a', 'K8', 'K5c', 'K2', 'B31', 'B6d'], propose: retrecie, dessin: empietementFort },
  { id: 'alternat-panneaux', titre: 'Circulation alternée par panneaux de priorité',
    resume: 'Une seule voie reste libre ; le sens gêné par le chantier cède le passage à l’autre.',
    panneaux: ['AK5', 'AK3', 'B14', 'B15', 'C18', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('priorite'), dessin: o => alternat(o, ['AK3', 'AK3*'], parPanneaux, { legende: ['50 m au plus,', 'moins de 100', 'véhicules par heure,', 'passage visible', 'en entier'] }) },
  { id: 'alternat-piquets', titre: 'Circulation alternée par deux agents munis de piquets',
    resume: 'Une seule voie reste libre ; un agent à chaque bout fait passer un sens, puis l’autre.',
    panneaux: ['AK5', 'KC1', 'B14', 'K10', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('piquets'), dessin: o => alternat(o, ['KC1'], auBord(k10, 'K10', 1.15, 10, 14.5), { recul: true, legende: ['de jour,', 'par bonne visibilité'] }) },
  { id: 'alternat-feux', titre: 'Circulation alternée par feux de chantier',
    resume: 'Une seule voie reste libre ; les feux donnent le passage à un sens, puis à l’autre.',
    panneaux: ['AK5', 'KC1', 'AK17', 'B14', 'KR11', 'K8', 'K5c', 'K2', 'B31'], propose: alterne('feux', ''), dessin: o => alternat(o, ['AK17'], auBord(kr11, 'KR11', 1.25, 9, 9), { recul: true, premier: [['AK5'], ['KC1', 'KC1*']], legende: ['KC1* : hors ville'] }) },
  { id: 'sens-unique-voie', titre: 'Rue à sens unique à deux voies : une voie fermée',
    resume: 'Pour la voie de gauche, retourner chantier, biseau, K8 et dessin du KD10a, poser des B21a1 ; l’annonce reste à droite.',
    panneaux: ['AK5', 'KD10a', 'B14', 'B21a2', 'K5a', 'K8', 'K5c', 'K2', 'B31'], propose: (modele, p) => modele === 'trav-neutralisee' && ['droite', 'gauche'].includes(p?.neutralisation), dessin: sensUniqueVoie },
];
