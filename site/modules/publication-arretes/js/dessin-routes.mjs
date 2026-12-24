// Boîte à outils des schémas de principe des routes hors agglomération (23/12/2026) : chaussées séparées, bretelles,
// routes bidirectionnelles, véhicules et remorques à flèche lumineuse. Complète dessin-chantier.mjs (panneaux, balisage),
// qu'elle réexporte : une famille de schémas n'importe que ce fichier. DESSINÉ ICI par InfraCarto ; aucune planche d'un
// guide n'est reprise. Pur : renvoie des chaînes SVG.
//
// Feuille : 360 × 600, pied à partir de y 570. Le sens du chantier monte. Panneaux du bord droit : colonne COL_R.d ;
// panneaux répétés sur le terre-plein central, ou du sens opposé : colonne COL_R.g.
import * as C from './dessin-chantier.mjs';
export * from './dessin-chantier.mjs';
import { noter, avec, selon, comptes, enSilence, texte } from './releve.mjs';
const { L, H, t, mat, pictos, PANNEAUX } = C;
const ROUGE = '#dc2626', JAUNE = '#facc15', NOIR = '#111', GRIS = '#9ca3af', HERBE = '#dcfce7';
const BAS = H - 30;

export const COL_R = { g: 26, d: 262 };
const ligne = (x, y1, y2, { tirets = '', e = 1.8, couleur = '#fff' } = {}) => `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${couleur}" stroke-width="${e}"${tirets ? ` stroke-dasharray="${tirets}"` : ''}/>`;

// --- Chaussée d'un seul sens (voie rapide) ---------------------------------------------------------------------------
// n voies de `voie` ; de gauche à droite : terre-plein (tpc), bande dérasée (bdg), voies, bande d'arrêt d'urgence (bau).
// Renvoie le dessin et les abscisses : xt (bord du terre-plein), x0 (bord gauche de l'enrobé), xg (rive gauche),
// v[i] (milieu de la voie i, 0 = la plus à gauche), l[i] (ligne à gauche de la voie i ; l[n] = rive droite), xb (bord droit).
export function chaussee({ x0 = 92, n = 2, voie = 42, bdg = 7, bau = 24, tpc = 16, y1 = 0, y2 = BAS } = {}) {
  const xg = x0 + bdg, l = Array.from({ length: n + 1 }, (_, i) => xg + voie * i), xd = l[n], xb = xd + bau, h = y2 - y1;
  let s = tpc ? `<rect x="${x0 - tpc}" y="${y1}" width="${tpc}" height="${h}" fill="${HERBE}"/>${ligne(x0 - tpc / 2, y1, y2, { couleur: '#64748b', e: 1.6 })}` : '';
  s += `<rect x="${x0}" y="${y1}" width="${xb - x0}" height="${h}" fill="${GRIS}"/>` + ligne(xg, y1, y2) + ligne(xd, y1, y2, { tirets: '26 7' });
  for (let i = 1; i < n; i++) s += ligne(l[i], y1, y2, { tirets: '10 16' });
  return { svg: s, xt: x0 - tpc, x0, xg, l, v: l.slice(0, n).map(x => x + voie / 2), xd, xb, voie };
}
// --- Deux chaussées et leur terre-plein, avec interruptions ouvertes (basculement) -----------------------------------
// ouvertures : [[y1, y2], …] ; g : chaussée du sens opposé (descend), d : chaussée du sens du chantier (monte)
export function deuxChaussees({ n = 2, voie = 34, bau = 16, tpc = 26, ouvertures = [], x0 = 0 } = {}) {
  const largeur = 5 + voie * n + bau, debut = x0 || (L - 2 * largeur - tpc) / 2 - 6;
  const d = chaussee({ x0: debut + largeur + tpc, n, voie, bdg: 5, bau, tpc: 0 }), m = debut + largeur;       // m : bord droit de la chaussée opposée
  const l = Array.from({ length: n + 1 }, (_, i) => m - 5 - voie * i), g = { x0: debut, xg: l[0], l, v: l.slice(0, n).map(x => x - voie / 2), xd: l[n], xb: debut, xt: m, voie };
  let s = `<rect x="${debut}" y="0" width="${largeur}" height="${BAS}" fill="${GRIS}"/>` + ligne(l[0], 0, BAS) + ligne(l[n], 0, BAS, { tirets: '26 7' });
  for (let i = 1; i < n; i++) s += ligne(l[i], 0, BAS, { tirets: '10 16' });
  s += `<rect x="${m}" y="0" width="${tpc}" height="${BAS}" fill="${HERBE}"/>${ligne(m + tpc / 2, 0, BAS, { couleur: '#64748b', e: 1.6 })}`;
  s += ouvertures.map(([a, b]) => `<rect x="${m - 1}" y="${a}" width="${tpc + 2}" height="${b - a}" fill="${GRIS}"/>`).join('');
  return { svg: s + d.svg, g, d, tpc: [m, m + tpc] };       // g.v[0] : voie la plus proche du terre-plein, comme d.v[0]
}
// --- Bretelles, raccordées au bord droit xb ----------------------------------------------------------------------------
// sortie : quitte la chaussée entre y et y - 70, puis s'écarte vers le haut ; entrée : arrive du bas et s'insère au même endroit
export function bretelle(xb, y, genre = 'sortie', { largeur = 26, ecart = 62, fond = GRIS } = {}) {
  const m = genre === 'sortie' ? 1 : -1, y2 = genre === 'sortie' ? 0 : BAS, Y = k => y - 35 - m * k;       // m : miroir vertical
  const bordD = `M${xb} ${Y(-35)} C ${xb + 10} ${Y(0)}, ${xb + ecart + largeur} ${Y(50)}, ${xb + ecart + largeur} ${Y(150)}`, xa = xb + ecart;
  const s = `<path d="${bordD} L${xb + ecart + largeur} ${y2} L${xa} ${y2} L${xa} ${Y(150)} C ${xa} ${Y(95)}, ${xb + 6} ${Y(60)}, ${xb} ${Y(35)} Z" fill="${fond}"/>`;
  return { svg: s, x: xa + largeur / 2, xa, xz: xa + largeur, nez: Y(35), debut: Y(-35), droit: Y(150) };     // axe de la partie droite, ses bords, ordonnées utiles
}
// --- Route à double sens, avec accotements (n voies au total) ------------------------------------------------------------
// axes : pour chaque ligne intérieure, 'tirets' | 'continue' | 'mixte'
export function route({ x0 = 112, n = 2, voie = 44, accotement = 22, axes = [], y1 = 0, y2 = BAS } = {}) {
  const l = Array.from({ length: n + 1 }, (_, i) => x0 + voie * i), xd = l[n], h = y2 - y1;
  let s = [x0 - accotement, xd].map(x => `<rect x="${x}" y="${y1}" width="${accotement}" height="${h}" fill="${HERBE}"/>`).join('');
  s += `<rect x="${x0 - 3}" y="${y1}" width="${xd - x0 + 6}" height="${h}" fill="${GRIS}"/>` + [x0, xd].map(x => ligne(x, y1, y2, { tirets: '12 8', e: 1.5 })).join('');
  for (let i = 1; i < n; i++) {
    const a = axes[i - 1] || 'tirets';
    s += a === 'mixte' ? ligne(l[i] - 1.6, y1, y2, { e: 1.4 }) + ligne(l[i] + 1.6, y1, y2, { e: 1.4, tirets: '10 16' }) : ligne(l[i], y1, y2, { tirets: a === 'continue' ? '' : '10 16' });
  }
  return { svg: s, xg: x0, xd, l, v: l.slice(0, n).map(x => x + voie / 2), ag: [x0 - accotement, x0], ad: [xd, xd + accotement], voie };
}

// --- Véhicules et signaux lumineux (vus du dessus ; l'avant est en haut) ----------------------------------------------------
// Flèche lumineuse seule (face à l'usager qui monte) : sens -1 vers la gauche, 1 vers la droite, 0 : deux sens (croix de feux)
export function flecheLumineuse(x, y, sens = -1, k = 1) {
  noter('KR42');
  const p = (dx, dy) => `<circle cx="${(x + dx * k).toFixed(1)}" cy="${(y + dy * k).toFixed(1)}" r="${(1.5 * k).toFixed(2)}" fill="${JAUNE}"/>`;
  const pts = sens ? [[-7, 0], [-3.5, 0], [0, 0], [3.5, 0], [7, 0], [-4, -3.6], [-4, 3.6]].map(([a, b]) => [a * -sens, b]) : [[-6, -4], [6, -4], [-3, -2], [3, -2], [0, 0], [-3, 2], [3, 2], [-6, 4], [6, 4]];
  return `<rect x="${x - 11 * k}" y="${y - 7 * k}" width="${22 * k}" height="${14 * k}" rx="2" fill="${NOIR}"/>${pts.map(q => p(...q)).join('')}`;
}
// Fourgon ou camion de chantier, 20 × 34 ; fleche : sens de la flèche lumineuse portée à l'arrière (null : aucune) ; ak5 : panneau porté
export function vehicule(x, y, { fleche = null, ak5 = false, couleur = '#ea580c' } = {}) {
  noter('vehicule'); if (ak5) noter('AK5', { porte: true });
  let s = `<rect x="${x - 10}" y="${y - 17}" width="20" height="34" rx="3" fill="${couleur}" stroke="#7c2d12" stroke-width="1"/><rect x="${x - 7.5}" y="${y - 13}" width="15" height="6" rx="1.5" fill="#e0f2fe"/>`;
  s += [-8, -2, 4].map(dx => `<rect x="${x + dx}" y="${y + 13}" width="4" height="3.4" fill="${dx === -2 ? '#fff' : ROUGE}"/>`).join('');
  if (fleche !== null) s += avec({ porte: true }, () => flecheLumineuse(x, y + 4, fleche, .82));
  if (ak5) s += `<path d="M${x} ${y - 4} l6.5 11 l-13 0 Z" fill="${JAUNE}" stroke="${ROUGE}" stroke-width="1.8" stroke-linejoin="round"/>`;
  return s;
}
// Personne à pied sur le chantier (vue simplifiée)
export const ouvrier = (x, y) => pictos.pieton(x, y, '#ea580c', 1.1);

// --- Panneaux larges -----------------------------------------------------------------------------------------------------
// KC1 : fond jaune, une à trois lignes ; l'étiquette est à poser par l'appelant (hauteur : 12 + 9,5 par ligne)
export function kc1(x, y, lignes, { l = 60 } = {}) {
  noter('KC1', texte(lignes));
  const q = [].concat(lignes), h = 7 + 9.5 * q.length;
  return `${`<line x1="${x}" y1="${y + h / 2}" x2="${x}" y2="${y + h / 2 + 14}" stroke="#475569" stroke-width="2"/>`}<rect x="${x - l / 2}" y="${y - h / 2}" width="${l}" height="${h}" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>`
    + q.map((txt, i) => t(x, y - h / 2 + 10.6 + 9.5 * i, txt, { taille: 7.4, ancre: 'middle', gras: true })).join('');
}
export const hauteurKC1 = n => 7 + 9.5 * n;
// Remorque ou panneau : support générique d'un signal carré à fond jaune (KD) ; dedans : traits noirs
export const carreKD = (x, y, dedans, { l = 26, h = 28 } = {}) => `${mat(x, y + 2)}<rect x="${x - l / 2}" y="${y - h / 2}" width="${l}" height="${h}" rx="2" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>${dedans}`;
// Panneaux d'un même rang, à droite et répétés sur le terre-plein : poses = [[y, code, étiquette, ...args]]
export const desDeuxCotes = (poses, { d = COL_R.d, g = COL_R.g } = {}) => C.poser(poses, d) + poses.map(([y, code, e = code, ...a]) => selon(e, () => avec({ rep: true }, () => PANNEAUX[code](g, y, ...a)))).join('');

// --- Panneaux des routes (IISR, 8e partie, annexes ; images officielles de septembre 2025) ----------------------------------
const trait = pictos.trait, BLANC = '#fff';
const pointe = (x, y, dx, dy, k = 4) => {   // pointe de flèche en (x, y), venant de la direction (dx, dy)
  const a = Math.atan2(dy, dx), q = s => `${(x - k * Math.cos(a + s)).toFixed(1)} ${(y - k * Math.sin(a + s)).toFixed(1)}`;
  return `M${q(.6)} L${x} ${y} L${q(-.6)}`;
};
const camion = (x, y, c, k = 1) => `<rect x="${x - 1 * k}" y="${y - 4 * k}" width="${8 * k}" height="${7 * k}" fill="${c}"/><path d="M${x - 1.8 * k} ${y - 2.4 * k} l${-3 * k} 0 l${-2.2 * k} ${2.6 * k} l0 ${2.8 * k} l${5.2 * k} 0 Z" fill="${c}"/>${[-4.4, 1.6, 5].map(d => `<circle cx="${x + d * k}" cy="${y + 4 * k}" r="${1.5 * k}" fill="${c}"/>`).join('')}`;
const disque = (x, y, dedans) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="${BLANC}" stroke="${ROUGE}" stroke-width="3.5"/>${dedans}`;
Object.assign(PANNEAUX, comptes({
  // une voie supprimée : n voies avant, la branche sans pointe du côté fermé (cote : 1 droite, -1 gauche) rejoint sa voisine
  KD10a: (x, y, n = 2, cote = 1) => {
    const pas = n > 2 ? 7 : 9, m = n - 1, bord = x - cote * (m * pas) / 2 * 1, xs = Array.from({ length: m }, (_, i) => bord + cote * pas * i);
    const der = xs[m - 1], br = der + cote * pas;
    return carreKD(x, y, xs.map(a => trait(`M${a} ${y + 10} L${a} ${y - 9} ${pointe(a, y - 10, 0, -1)}`, NOIR, 2.2)).join('') + trait(`M${br} ${y + 10} L${br} ${y + 4} L${der} ${y - 3}`, NOIR, 2.2));
  },
  // affectation des voies, trajectoire déviée : flèches en S ; traverse : pour chaque voie, passe-t-elle sur l'autre chaussée ?
  // (« voie » : elle change de voie sur la même chaussée, sans terre-plein) ; sens -1 à gauche
  KD8: (x, y, traverse = [true], sens = -1) => {
    const n = traverse.length, pas = n > 1 ? 9 : 0;
    const s = traverse.map((oui, i) => {
      const b = x - sens * (oui ? 5 : 0) + (i - (n - 1) / 2) * pas, h = oui ? b + sens * (n > 1 ? 8 : 10) : b;
      return trait(`M${b} ${y + 10} L${b} ${y + 4} L${h} ${y - 4} L${h} ${y - 9} ${pointe(h, y - 10, 0, -1)}`, NOIR, 2.2);
    }).join('');
    const u = (cy, h) => `<path d="M${x - 1.4} ${cy} l0 ${h} M${x + 1.4} ${cy} l0 ${h}" stroke="${NOIR}" stroke-width=".9"/>`;       // bouts du terre-plein, en haut et en bas
    return carreKD(x, y, s + (traverse[0] === true && n === 1 ? u(y - 11, 5) + u(y + 6, 5) : ''));
  },
  // circulation à double sens sur une chaussée : bas = voies du sens opposé (à gauche), haut = voies du sens de l'usager
  KD9: (x, y, b = 1, h = 1) => {
    const n = b + h, pas = n > 2 ? 7 : 10, x0 = x - (n - 1) * pas / 2;
    return carreKD(x, y, Array.from({ length: n }, (_, i) => { const a = x0 + i * pas; return i < b ? trait(`M${a} ${y - 5} L${a} ${y + 9} ${pointe(a, y + 10, 0, 1)}`, NOIR, 2.2) : trait(`M${a} ${y + 10} L${a} ${y - 9} ${pointe(a, y - 10, 0, -1)}`, NOIR, 2.2); }).join(''));
  },
  // dépassement interdit aux poids lourds : camion rouge vu de l'arrière, voiture noire plus petite
  B3a: (x, y) => disque(x, y, `<rect x="${x - 7.5}" y="${y - 5.5}" width="6.5" height="9" fill="${ROUGE}"/><path d="M${x - 6.5} ${y + 4.4} l1.4 0 M${x - 3.2} ${y + 4.4} l1.4 0" stroke="${ROUGE}" stroke-width="2"/><rect x="${x + 1}" y="${y - 1.5}" width="6.5" height="5" rx="1.5" fill="${NOIR}"/>`),
  // céder le passage à l'insertion : triangle blanc à bord rouge, pointe en bas
  AB3a: (x, y) => `${mat(x, y)}<path d="M${x - 14} ${y - 10} L${x + 14} ${y - 10} L${x} ${y + 14} Z" fill="${BLANC}" stroke="${ROUGE}" stroke-width="3" stroke-linejoin="round"/>`,
  // accès interdit aux véhicules de marchandises : camion noir, cabine à gauche
  B8: (x, y) => disque(x, y, camion(x - .5, y, NOIR, .95)),
  // K8 à un chevron, sur support (signalisation de position) : sens -1 vers la gauche
  K8c: (x, y, sens = -1) => `${mat(x, y)}<rect x="${x - 12}" y="${y - 12}" width="24" height="24" fill="${BLANC}" stroke="${NOIR}" stroke-width=".8"/><path d="M${x - 4.5 * sens} ${y - 8} l${8 * sens} 8 l${-8 * sens} 8" stroke="${ROUGE}" stroke-width="5" fill="none"/>`,
}));
export const silhouettePL = camion;
// Panonceau dont le code ne se lit pas dans son texte : KM2 (longueur, jaune, sous un KD9), M9c (blanc, sous un AB3a)
const plaqueDe = (code, x, y, txt, o) => noter(code, texte(txt)) || enSilence(() => C.panonceau(x, y, txt, o));
export const km2 = (x, y, txt = '… km') => plaqueDe('KM2', x, y, `↑ ${txt} ↑`, { jaune: true, l: 42 });
export const m9c = (x, y) => plaqueDe('M9c', x, y, 'CÉDEZ LE PASSAGE', { l: 78 });
// Trois feux KR2, un à chaque sommet du premier AK5 rencontré (art. 129 A et 133 C). Ils ne se posent que la nuit : l'outil
// « Matériel de balisage » les compte lui-même quand on lui dit que le balisage reste la nuit ; d'où « symbole ».
export const feuxKR2 = (x, y, mentions = { symbole: true }) => noter('KR2', mentions) || [[0, -16], [-15, 12], [15, 12]].map(([dx, dy]) => `<circle cx="${x + dx}" cy="${y + dy}" r="3" fill="#fde047" stroke="${NOIR}" stroke-width="1"/>`).join('');

// Dispositifs lumineux, vus de face (l'usager qui monte). KR43 : 13 points, tige oblique, pointe EN BAS du côté où se déporter.
export function kr43(x, y, sens = -1, k = 1, allumee = true) {
  const px = x + sens * 6 * k, py = y + 6 * k, pts = [[px, py]];
  for (let i = 1; i <= 6; i++) pts.push([px - sens * 2.1 * i * k, py - 2.1 * i * k]);
  for (let i = 1; i <= 3; i++) pts.push([px, py - 3 * i * k], [px - sens * 3 * i * k, py]);
  return pts.map(([a, b]) => `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="${(1.25 * k).toFixed(2)}" fill="${allumee ? JAUNE : '#475569'}"/>`).join('');
}
// FLR (flèche lumineuse de rabattement) : cadre rouge et blanc, deux feux en haut, KR43, B21a dessous ; 24 × 42, centrée en (x, y)
export function flr(x, y, sens = -1) {
  noter('FLR');
  const h = 42, l = 24, y0 = y - h / 2;
  return `<rect x="${x - l / 2}" y="${y0}" width="${l}" height="${h}" rx="1.5" fill="#1f2937" stroke="${ROUGE}" stroke-width="2.6"/><rect x="${x - l / 2}" y="${y0}" width="${l}" height="${h}" rx="1.5" fill="none" stroke="${BLANC}" stroke-width="2.6" stroke-dasharray="4 4"/>`
    + `<circle cx="${x - 6}" cy="${y0 + 5}" r="2" fill="#fde047"/><circle cx="${x + 6}" cy="${y0 + 5}" r="2" fill="#fde047"/>` + kr43(x, y0 + 16, sens, .85)
    + `<circle cx="${x}" cy="${y0 + 33}" r="6.5" fill="#1d4ed8" stroke="${BLANC}" stroke-width=".8"/>${trait(`M${x - sens * 2.8} ${y0 + 30.2} L${x + sens * 2.8} ${y0 + 35.8} M${x + sens * 2.8} ${y0 + 32.4} l0 3.4 l${-sens * 3.4} 0`, BLANC, 1.5)}`;
}
// KR41 : rampe de disques jaunes, sur fond sombre
export const kr41 = (x, y) => noter('KR41', { porte: true }) || `<rect x="${x - 13}" y="${y - 4}" width="26" height="8" rx="1.5" fill="${NOIR}"/>${[-9, -4.5, 0, 4.5, 9].map(d => `<circle cx="${x + d}" cy="${y}" r="1.7" fill="${JAUNE}"/>`).join('')}`;
// K16 : séparateur modulaire (blocs rouges et blancs, sans vide), le long d'une ligne brisée
export const k16 = points => { noter('K16', { symbole: true }); const d = `M${points.map(p => p.join(' ')).join(' L')}`; return `<path d="${d}" stroke="${ROUGE}" stroke-width="4" fill="none"/><path d="${d}" stroke="${BLANC}" stroke-width="4" fill="none" stroke-dasharray="8 8"/>`; };
// Biseau, de a (début) à b (fin) : cônes K5a et, posés sur leur ligne, les B21a (art. 124 B). parts : leurs places, de 0 à 1 ;
// k : leur échelle ; pas : entre deux cônes ; angle : 180 pour le sens qui descend (le signal est vu comme son conducteur le voit).
export function biseau(a, b, code, { parts = [0, .5, 1], k = .75, pas = 11, angle = 0 } = {}) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), en = u => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], r = (13.75 * k + 4.5) / long;
  let s = '', de = 0;
  for (const u of [...parts, null]) {                              // les cônes occupent ce que les panneaux laissent libre
    const jusque = u === null ? 1 : u - r;
    if (jusque <= de + .02 && u && de) s += C.cones(...en((jusque + de) / 2), ...en((jusque + de) / 2), 1);                 // deux panneaux serrés : un cône entre eux
    else if (jusque - de > .02) s += C.cones(...en(de), ...en(jusque), Math.max(1, Math.round((jusque - de) * long / pas)));
    if (u !== null) de = u + r;
  }
  return s + parts.map(u => signalAuSol(code, ...en(u), { k, angle })).join('');
}
// B21a posé sur la chaussée, sans son pied
export const signalAuSol = (code, x, y, { k = .75, angle = 0 } = {}) => `<g transform="translate(${+x.toFixed(1)} ${+y.toFixed(1)})${angle ? ` rotate(${angle})` : ''} scale(${k})">${PANNEAUX[code](0, 0).replace(mat(0, 0), '')}</g>`;
// Balises K5c rapprochées le long d'une oblique, de a à b (bord d'un passage d'une chaussée à l'autre)
export function k5cOblique(a, b, n) {
  noter('K5c', { symbole: true });
  return Array.from({ length: n + 1 }, (_, i) => { const x = +(a[0] + (b[0] - a[0]) * i / n).toFixed(1), y = +(a[1] + (b[1] - a[1]) * i / n).toFixed(1); return `<rect x="${x - 2}" y="${y - 4.5}" width="4" height="9" fill="${ROUGE}"/><rect x="${x - 2}" y="${y - 1.5}" width="4" height="3" fill="${BLANC}"/>`; }).join('');
}
// Trajectoire sur un filet blanc : le tireté se voit aussi sur l'enrobé imprimé en gris
export const trajetBlanc = (pts, qui) => `<path d="M${pts.map(p => p.join(' ')).join(' L')}" stroke="${BLANC}" stroke-width="5" fill="none" stroke-linejoin="round"/>${C.trajet(pts, qui)}`;

// --- Ce que le schéma prend à l'arrêté ---------------------------------------------------------------------------------------
// o.vitesses : limites dans l'ordre rencontré, en texte (['110', '90', '70']) ; la dernière est celle du chantier ; [] : aucune.
// Trois se dessinent (art. 126 A : trois paliers au plus) ; une quatrième, plus lointaine, est écrite par svgSchemaRoute.
// o.depassement : 'tous' (B3), 'pl' (B3a), '' (aucune interdiction) ; absent : « selon le besoin » (B3*).
// Un acte de commune donne o.vitesse ('50', ou '' : aucune) et o.depassement (true, false) : compris de la même façon.
// b3Defaut : le panneau montré quand l'acte ne dit rien du dépassement (« B3 », ou « B3a » s'il reste deux voies).
export function prescriptions(o = {}, defaut = ['110', '90'], b3Defaut = 'B3') {
  const lues = Array.isArray(o?.vitesses) ? o.vitesses : typeof o?.vitesse === 'string' ? [o.vitesse] : defaut;
  const v = lues.map(String).filter((x, i, l) => /^\d{2,3}$/.test(x) && x !== l[i - 1]).slice(-3), dep = o?.depassement === true ? 'tous' : o?.depassement === false ? '' : o?.depassement;
  const b3 = dep === undefined ? [b3Defaut, `${b3Defaut}*`] : dep === 'tous' ? ['B3', 'B3'] : dep === 'pl' ? ['B3a', 'B3a'] : null;
  return { limites: v, finale: v.at(-1) || '', b3, fin: v.length ? 'B31' : b3 ? (dep ? 'B31' : 'B31*') : '' };
}
// Rang de panneaux : rang(y, [[code, étiquette, ...args], …], {…}) ; un ou deux panneaux côte à côte, répétés à gauche si gauche.
// plaque : texte du panonceau jaune du premier panneau (KM) ; cote : distance écrite dessous l'étiquette (« 600 m », ou des lignes) ;
// feux : trois feux KR2 sur le premier panneau ; feux: 2 les annonce sur deux lignes.
const LA_NUIT = [[], ['3 feux KR2, la nuit'], ['3 feux KR2,', 'la nuit']];
export function rang(y, liste, { d = COL_R.d, g = COL_R.g, gauche = true, plaque = '', cote = '', feux = 0 } = {}) {
  const pose = (x0, l) => l.map(([code, e, ...a], i) => selon(e, () => PANNEAUX[code](x0 + 29 * i, y, ...a))).join('') + (feux ? selon(l[0][1], () => feuxKR2(x0, y)) : '') + (plaque ? selon(l[0][1], () => C.panonceau(x0, y + 2, plaque, { jaune: true, l: Math.max(28, plaque.length * 4.6) })) : '');
  const xt = d + 29 * (liste.length - 1) + (feux ? 21 : 17), petites = [...[].concat(cote).filter(Boolean), ...LA_NUIT[Number(feux)]], n = liste.length;
  const haut = y + (n > 1 ? -5 : petites.length ? 8 - 7 * petites.length : 4);
  return pose(d, liste) + (gauche ? avec({ rep: true }, () => pose(g, liste.slice(0, 1))) : '')      // seul le premier panneau est répété à gauche
    + liste.map(([, e], i) => t(xt, haut + 10 * i, e, { taille: 9 })).join('') + petites.map((x, i) => t(xt, haut + 10 * (n - 1) + (n > 1 ? 11 : 8) + 8.5 * i, x, { taille: 8, couleur: '#475569' })).join('');
}
// Séquence réglementaire d'une voie supprimée (art. 133 B et D) : AK5 à 800 m, KD10a à 600 et 200 m du début du biseau. Le texte ne fixe
// pas la place des limites. Une : à 400 m, avec le B3. Une seconde, plus basse : avec le KD10a de 200 m. S'il y en a trois, la plus haute est
// avec le KD10a de 600 m.
// nature : panonceau KM9, exigé sous l'AK5 (nature du danger). ys : ordonnées des quatre rangs, du plus lointain au plus proche ; n : voies avant le biseau ; cote : 1 voie de droite, -1 de gauche.
export const limites = ({ limites: [a = '', b = '', c = ''] }) => (c ? [a, b, c] : ['', a, b]);             // à 600, 400 et 200 m
export function approcheVoie(ys, { n = 2, cote = 1, o = {}, gauche = true, defaut, b3, nature = 'VOIE FERMÉE', feux = 1 } = {}) {
  const p = prescriptions(o, defaut, b3), [a600, a400, a200] = limites(p), b14 = v => (v ? [['B14', 'B14', v]] : []), milieu = [...b14(a400), ...(p.b3 ? [p.b3] : [])], kd = ['KD10a', 'KD10a', n, cote];
  return rang(ys[0], [['AK5', 'AK5']], { gauche, cote: '800 m', plaque: nature, feux })
    + rang(ys[1], [kd, ...b14(a600)], { gauche, plaque: '600 m' })
    + (milieu.length ? rang(ys[2], milieu, { gauche: false, cote: '400 m' }) : '')
    + rang(ys[3], [kd, ...b14(a200)], { gauche, plaque: '200 m' });
}
export const finPrescription = (y, o, { defaut, d = COL_R.d } = {}) => { const f = prescriptions(o, defaut).fin; return f ? C.poser([[y, 'B31', f]], d) : ''; };
// Entre le biseau (ou la flèche) et les travaux : un conseil, que l'instruction n'écrit pas
export const ZONE_VIDE = ['conseil : 50 m au moins,', 'sans rien ni personne'];

// --- Pieds de feuille ----------------------------------------------------------------------------------------------------------
const TETE = 'Schéma de principe InfraCarto, sans échelle, à adapter au site. * : selon le besoin.', TEXTE = 'Instruction interministérielle (IISR), 8e partie.';
const APRES_B31 = 'Après le B31, reposer la limite locale s’il y en avait une.';      // art. 126 F et 133 E
export const piedSeparees = (depuis = 'du biseau') => C.pied([TETE, `Distances comptées avant le début ${depuis}. d : 200 m environ ; f : 50 à 100 m.`, `${APRES_B31} ${TEXTE}`]);
export const PIED_SEPAREES = piedSeparees();
// Schéma sans B31, quel que soit l'arrêté
export const PIED_SEPAREES_SANS_FIN = C.pied([TETE, 'Distances approchées, comptées avant le début du biseau. d : 200 m ; f : quelques dizaines de m.',
  'D’après l’instruction interministérielle (IISR), 8e partie, articles 130 à 133.']);
const BIDIRECTIONNELLES = 'd : 100 m environ (déviation : 200 m) ; s, un seul panneau : 150 m environ ; f : quelques dizaines de m.';
export const PIED_BIDIRECTIONNELLES = C.pied([TETE, BIDIRECTIONNELLES, `Biseau : 1/30 à 1/40. ${APRES_B31} IISR, 8e partie.`]);
export const PIED_BIDIRECTIONNELLES_SANS_FIN = C.pied([TETE, BIDIRECTIONNELLES, 'Biseau : 1/30 à 1/40. D’après l’instruction interministérielle (IISR), 8e partie.']);
