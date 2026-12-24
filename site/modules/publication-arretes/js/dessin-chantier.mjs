// Boîte à outils des schémas de principe des communes (23/12/2026) : rue, trottoirs, panneaux et balisage, DESSINÉS ICI,
// trait par trait, par InfraCarto. Aucune planche ni image d'un guide n'est reprise. Pur : renvoie des chaînes SVG.
//
// Feuille : 0 0 360 600 (L, H de schemas.mjs), le bas (à partir de y 570) est réservé au pied. La circulation du sens
// principal va du bas vers le haut ; le sens opposé descend. Panneaux du sens principal : colonne de droite (COL.d) ;
// panneaux du sens opposé : colonne de gauche (COL.g), dessinés à l'endroit, avec une flèche « ↓ ».
import { L, H, t, mat, PANNEAUX as BASE, cones, barriere, zone, distance } from './schemas.mjs';
import { noter, comptes, selon, texte } from './releve.mjs';
export { L, H, t, mat, cones, barriere, zone, distance };

export const COL = { g: 40, d: 292 };
export const RUE = { x0: 118, voie: 48, trottoir: 26 };       // rue à deux voies : chaussée de 118 à 214
const ROUGE = '#dc2626', BLEU = '#1d4ed8', JAUNE = '#facc15', NOIR = '#111', BLANC = '#fff';

// --- Panneaux (centre x, y ; rayon 12 environ) ---------------------------------------------------------------------
const triangle = (x, y, dedans, fond = JAUNE) => `${mat(x, y)}<path d="M${x} ${y - 14} L${x + 14} ${y + 11} L${x - 14} ${y + 11} Z" fill="${fond}" stroke="${ROUGE}" stroke-width="3" stroke-linejoin="round"/>${dedans}`;
const disque = (x, y, dedans, { fond = BLANC, bord = ROUGE } = {}) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="${fond}" stroke="${bord}" stroke-width="3.5"/>${dedans}`;
const carre = (x, y, dedans, fond = BLEU) => `${mat(x, y)}<rect x="${x - 12}" y="${y - 12}" width="24" height="24" rx="2" fill="${fond}" stroke="#fff" stroke-width="1"/>${dedans}`;
const trait = (d, couleur, e = 2) => `<path d="${d}" stroke="${couleur}" stroke-width="${e}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const haut = (x, y, c, h = 7, e = 2.2) => trait(`M${x} ${y + h} L${x} ${y - h} M${x - 3} ${y - h + 4} L${x} ${y - h} L${x + 3} ${y - h + 4}`, c, e);
const bas = (x, y, c, h = 7, e = 2.2) => trait(`M${x} ${y - h} L${x} ${y + h} M${x - 3} ${y + h - 4} L${x} ${y + h} L${x + 3} ${y + h - 4}`, c, e);
const pieton = (x, y, c = NOIR, k = 1) => `<circle cx="${x}" cy="${y - 6 * k}" r="${1.9 * k}" fill="${c}"/>${trait(`M${x} ${y - 4 * k} L${x} ${y + 1 * k} L${x - 3 * k} ${y + 7 * k} M${x} ${y + 1 * k} L${x + 3 * k} ${y + 7 * k} M${x - 3.5 * k} ${y - 1 * k} L${x + 3.5 * k} ${y - 2 * k}`, c, 1.6 * k)}`;
const velo = (x, y, c = NOIR, k = 1) => `<circle cx="${x - 4.5 * k}" cy="${y + 2 * k}" r="${3 * k}" fill="none" stroke="${c}" stroke-width="${1.3 * k}"/><circle cx="${x + 4.5 * k}" cy="${y + 2 * k}" r="${3 * k}" fill="none" stroke="${c}" stroke-width="${1.3 * k}"/>${trait(`M${x - 4.5 * k} ${y + 2 * k} L${x - 1 * k} ${y - 3 * k} L${x + 3 * k} ${y - 3 * k} L${x} ${y + 2 * k} Z M${x + 4.5 * k} ${y + 2 * k} L${x + 2.5 * k} ${y - 5 * k}`, c, 1.2 * k)}`;
export const pictos = { pieton, velo, haut, bas, trait };

export const PANNEAUX = { ...BASE, ...comptes({                 // de BASE : AK5, B14 (x, y, valeur), KC (x, y, texte)
  // fin de toutes les interdictions : disque blanc, listel noir, une barre noire
  B31: (x, y) => disque(x, y, trait(`M${x - 7.5} ${y + 7.5} L${x + 7.5} ${y - 7.5}`, NOIR, 4), { bord: NOIR }).replace('stroke-width="3.5"', 'stroke-width="1.5"'),
  AK3: (x, y) => triangle(x, y, trait(`M${x - 5} ${y + 8} L${x - 5} ${y + 3} L${x - 2} ${y - 1} L${x - 2} ${y - 5} M${x + 5} ${y + 8} L${x + 5} ${y + 3} L${x + 2} ${y - 1} L${x + 2} ${y - 5}`, NOIR, 1.8)),
  AK14: (x, y) => triangle(x, y, `<rect x="${x - 1.4}" y="${y - 6}" width="2.8" height="9" rx="1" fill="${NOIR}"/><circle cx="${x}" cy="${y + 6.5}" r="1.7" fill="${NOIR}"/>`),
  AK17: (x, y) => triangle(x, y, `<circle cx="${x}" cy="${y - 4}" r="2.3" fill="${ROUGE}"/><circle cx="${x}" cy="${y + 1.4}" r="2.3" fill="#f59e0b"/><circle cx="${x}" cy="${y + 6.8}" r="2.3" fill="#16a34a"/>`),
  B0: (x, y) => disque(x, y, ''),
  B1: (x, y) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="13" fill="${ROUGE}"/><rect x="${x - 8}" y="${y - 2.5}" width="16" height="5" fill="${BLANC}"/>`,
  B3: (x, y) => disque(x, y, `<rect x="${x - 7.5}" y="${y - 2.5}" width="6.5" height="5" rx="1.5" fill="${ROUGE}"/><rect x="${x + 1}" y="${y - 2.5}" width="6.5" height="5" rx="1.5" fill="${NOIR}"/>`),
  // aux poids lourds : camion rouge vu de l'arrière, voiture noire plus petite
  B3a: (x, y) => disque(x, y, `<rect x="${x - 7.5}" y="${y - 5.5}" width="6.5" height="9" fill="${ROUGE}"/><path d="M${x - 6.5} ${y + 4.4} l1.4 0 M${x - 3.2} ${y + 4.4} l1.4 0" stroke="${ROUGE}" stroke-width="2"/><rect x="${x + 1}" y="${y - 1.5}" width="6.5" height="5" rx="1.5" fill="${NOIR}"/>`),
  B6a1: (x, y) => disque(x, y, trait(`M${x - 7.5} ${y - 7.5} L${x + 7.5} ${y + 7.5}`, ROUGE, 3), { fond: BLEU }),
  B6d: (x, y) => disque(x, y, trait(`M${x - 7.5} ${y - 7.5} L${x + 7.5} ${y + 7.5} M${x + 7.5} ${y - 7.5} L${x - 7.5} ${y + 7.5}`, ROUGE, 3), { fond: BLEU }),
  B15: (x, y) => disque(x, y, bas(x - 3.6, y, NOIR, 6, 2.6) + haut(x + 3.6, y, ROUGE, 6, 2)),          // céder : flèche rouge = son sens
  C18: (x, y) => carre(x, y, bas(x - 4.5, y, ROUGE, 6.5, 2) + haut(x + 3.5, y, BLANC, 7.5, 3.2)),       // priorité : flèche blanche = son sens
  B21a1: (x, y) => disque(x, y, trait(`M${x - 5} ${y - 5} L${x + 5} ${y + 5} M${x + 5} ${y - 1} L${x + 5} ${y + 5} L${x - 1} ${y + 5}`, BLANC, 2.4), { fond: BLEU, bord: BLEU }),  // par la droite
  B21a2: (x, y) => disque(x, y, trait(`M${x + 5} ${y - 5} L${x - 5} ${y + 5} M${x - 5} ${y - 1} L${x - 5} ${y + 5} L${x + 1} ${y + 5}`, BLANC, 2.4), { fond: BLEU, bord: BLEU }),  // par la gauche
  C20a: (x, y) => carre(x, y, `<path d="M${x} ${y - 8} L${x + 9} ${y + 8} L${x - 9} ${y + 8} Z" fill="${BLANC}"/>${pieton(x, y + 1.5, NOIR, .75)}`),
  C113: (x, y) => carre(x, y, velo(x, y, BLANC)),
  B22b: (x, y) => disque(x, y, pieton(x, y, BLANC), { fond: BLEU, bord: BLEU }),
  // panneau directionnel temporaire (fond jaune, pointe vers la droite : sens 1, vers la gauche : sens -1)
  KD22: (x, y, sens = 1, txt = 'Déviation') => `${mat(x, y)}<path d="M${x - 24 * sens} ${y - 8} L${x + 18 * sens} ${y - 8} L${x + 28 * sens} ${y} L${x + 18 * sens} ${y + 8} L${x - 24 * sens} ${y + 8} Z" fill="${JAUNE}" stroke="${NOIR}" stroke-width="1"/>${t(x - 2 * sens, y + 3, txt, { taille: 7.5, ancre: 'middle', gras: true })}`,
}) };
// Panonceau sous un panneau (posé 20 sous son centre), fond blanc ou jaune (panneau temporaire) ; son code se lit dans son texte
const codePanonceau = (txt, jaune) => (jaune ? (/^(\d+|…) m$/.test(txt) ? 'KM1' : 'KM9') : /\d m$/.test(txt) ? 'M1' : / t$/.test(txt) ? 'M4f' : /^SAUF/.test(txt) ? 'M9z' : 'M6f');
export const panonceau = (x, y, txt, { jaune = false, l = 40 } = {}) => noter(codePanonceau(txt, jaune), texte(txt)) || `<rect x="${x - l / 2}" y="${y + 13}" width="${l}" height="11" rx="1.5" fill="${jaune ? JAUNE : BLANC}" stroke="${NOIR}" stroke-width=".8"/>${t(x, y + 21, txt, { taille: 7, ancre: 'middle', gras: true })}`;

// Pose d'une colonne de panneaux : [[y, code, étiquette, ...arguments du panneau]], du bas vers le haut ou l'inverse.
// Étiquette sous 9 px à droite du panneau (colonne de gauche : à droite aussi, 18 px plus loin). sens : 'opposé' ajoute « ↓ ».
export function poser(liste, x = COL.d, { oppose = false } = {}) {
  return liste.map(([y, code, etiquette = code, ...args]) => {
    const large = code === 'KC' || code === 'KD22';
    return selon(etiquette + (oppose ? ' ↓' : ''), () => PANNEAUX[code](x, y, ...args)) + t(x + (large ? 0 : 17), large ? y + 41 : y + 4, `${etiquette}${oppose ? ' ↓' : ''}`, { taille: 9, ancre: large ? 'middle' : 'start' });
  }).join('');
}

// --- Rue -----------------------------------------------------------------------------------------------------------
// n voies de 48, trottoirs de 26 ; axe : 'discontinu' | 'aucun' ; renvoie le dessin et les abscisses utiles :
//   tg0, tg1 (trottoir gauche) ; xg, xm, xd (bord gauche, axe, bord droit de la chaussée) ; td0, td1 (trottoir droit)
export function rue({ x0 = RUE.x0, n = 2, y1 = 0, y2 = H - 30, axe = 'discontinu', trottoirs = true } = {}) {
  const xg = x0, xd = x0 + RUE.voie * n, h = y2 - y1, w = RUE.trottoir;
  let s = '';
  if (trottoirs) s += [xg - w, xd].map(x => `<rect x="${x}" y="${y1}" width="${w}" height="${h}" fill="#e7e5e4"/>`).join('');
  s += `<rect x="${xg}" y="${y1}" width="${xd - xg}" height="${h}" fill="#9ca3af"/>`;
  s += [xg, xd].map(x => `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#57534e" stroke-width="2"/>`).join('');
  if (axe !== 'aucun') for (let i = 1; i < n; i++) s += `<line x1="${xg + RUE.voie * i}" y1="${y1}" x2="${xg + RUE.voie * i}" y2="${y2}" stroke="#fff" stroke-width="1.8" stroke-dasharray="12 12"/>`;
  return { svg: s, tg0: xg - w, tg1: xg, xg, xm: xg + RUE.voie, xd, td0: xd, td1: xd + w };
}
// Flèche de circulation au sol (blanche), montante ou descendante, centrée
export const circule = (x, y, vers = 'haut') => (vers === 'haut' ? haut : bas)(x, y, '#fff', 13, 2.6);
// Trajectoire (véhicules : bleu ; piétons : vert ; cyclistes : violet), avec pointe
export const COULEURS = { vehicules: '#2563eb', pietons: '#15803d', cyclistes: '#7c3aed' };
export const trajet = (points, qui = 'vehicules') => {   // points : [[x, y], …] ; pointe dessinée, sans marqueur à identifiant
  const [a, b] = points.slice(-2), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), p = k => `${(b[0] - 7 * Math.cos(ang + k)).toFixed(1)} ${(b[1] - 7 * Math.sin(ang + k)).toFixed(1)}`;
  return `<path d="M${points.map(q => q.join(' ')).join(' L')}" stroke="${COULEURS[qui]}" stroke-width="2.4" fill="none" stroke-dasharray="6 4" stroke-linejoin="round"/><path d="M${p(.45)} L${b[0]} ${b[1]} L${p(-.45)}" stroke="${COULEURS[qui]}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
};

// --- Balisage --------------------------------------------------------------------------------------------------------
// K8 : barrage à chevrons, x1 à x2, chevrons vers la gauche (-1) ou la droite (1) : côté où l'usager doit passer
export function k8(x1, x2, y, sens = -1) {
  noter('K8');
  let s = `<rect x="${x1}" y="${y - 4}" width="${x2 - x1}" height="8" fill="#fff" stroke="${ROUGE}" stroke-width="1"/>`;
  for (let x = x1 + 4; x <= x2 - 7; x += 8) s += `<path d="M${sens < 0 ? x + 4 : x} ${y - 3} l${sens * 4} 3 l${-sens * 4} 3" stroke="${ROUGE}" stroke-width="2.2" fill="none"/>`;
  return s;
}
// K5c : balises d'alignement (vues du dessus : tirets rouges et blancs) le long d'une verticale
export function k5c(x, y1, y2, pas = 16) {
  noter('K5c', { symbole: true });
  let s = '';
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2) - 6; y += pas) s += `<rect x="${x - 2}" y="${y}" width="4" height="9" fill="${ROUGE}"/><rect x="${x - 2}" y="${y + 3}" width="4" height="3" fill="#fff"/>`;
  return s;
}
// Barrière de protection des piétons, le long d'une verticale (x) ou d'une horizontale
export const garde = (x1, y1, x2, y2) => noter('garde', { symbole: true }) || `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#b91c1c" stroke-width="3"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 4"/>`;
// Agent avec piquet mobile K10 : face verte (passez) ou rouge (arrêtez)
export const k10 = (x, y, face = 'vert') => noter('K10') || `${pieton(x - 3, y, '#ea580c', 1.1)}<line x1="${x + 6}" y1="${y - 2}" x2="${x + 6}" y2="${y + 8}" stroke="#334155" stroke-width="1.4"/><circle cx="${x + 6}" cy="${y - 7}" r="5" fill="${face === 'vert' ? '#16a34a' : ROUGE}" stroke="#fff" stroke-width="1"/>${face === 'vert' ? '' : `<rect x="${x + 3}" y="${y - 8}" width="6" height="2" fill="#fff"/>`}`;
// Feux de chantier KR11 (trois couleurs) ; allume : 'vert' | 'rouge'
export const kr11 = (x, y, allume = 'rouge') => noter('KR11') || `<line x1="${x}" y1="${y + 10}" x2="${x}" y2="${y + 22}" stroke="#475569" stroke-width="2"/><rect x="${x - 5}" y="${y - 13}" width="10" height="24" rx="2" fill="${NOIR}"/><circle cx="${x}" cy="${y - 8.5}" r="2.9" fill="${allume === 'rouge' ? '#ef4444' : '#450a0a'}"/><circle cx="${x}" cy="${y - 1}" r="2.9" fill="#451a03"/><circle cx="${x}" cy="${y + 6.5}" r="2.9" fill="${allume === 'vert' ? '#22c55e' : '#052e16'}"/>`;
// Passage piéton (bandes), de x1 à x2, centré en y ; provisoire : bandes jaunes
export function passage(x1, x2, y, { provisoire = false, h = 18 } = {}) {
  if (provisoire) noter('passage', { symbole: true });
  let s = '';
  for (let x = x1 + 4; x < x2 - 4; x += 10) s += `<rect x="${x}" y="${y - h / 2}" width="5" height="${h}" fill="${provisoire ? JAUNE : BLANC}"/>`;
  return s;
}
// Repère du dessin : libellé court sur fond clair, avec un trait de rappel facultatif vers (px, py)
export const note = (x, y, txt, { px = null, py = null, ancre = 'start' } = {}) => (px === null ? '' : `<line x1="${x}" y1="${y - 3}" x2="${px}" y2="${py}" stroke="#334155" stroke-width=".8"/>`) + t(x, y, txt, { taille: 9, ancre, halo: true });

// Interdiction de dépasser, telle que l'arrêté l'écrit : B3 pour tous, B3a si elle ne vise que les poids lourds ('pl'), rien (null)
// s'il n'interdit pas ; inconnu : ce que le schéma montre quand on ne sait pas (catalogue, sans arrêté)
export const panneauDepassement = (o, inconnu = null) => { const d = o?.depassement; return d === undefined ? inconnu : d === 'pl' ? ['B3a'] : d ? ['B3'] : null; };

// Distances des schémas (IISR, 8e partie, art. 125 et 132) : d entre deux panneaux et du dernier panneau au chantier ;
// s quand un seul panneau annonce le chantier ; f du chantier au panneau de fin de prescription.
const LIGNES_PIED = ['Schéma de principe InfraCarto, sans échelle, à adapter au site. * : selon le besoin.',
  'En ville : d, 10 m min. ; s (un seul panneau), 30 m min. Ailleurs : d, 100 m env. (déviation, 200 m) ;',
  's, 150 m env. ; f, quelques dizaines de m. D’après l’instruction interministérielle (IISR), 8e partie.'];
// Le B31 lève aussi la limite qui valait avant le chantier (art. 126 F) : le pied le rappelle dès qu'un B31 est dessiné
const LIGNES_PIED_B31 = ['Schéma de principe InfraCarto, sans échelle, à adapter, d’après l’IISR, 8e partie. * : selon le besoin.',
  'En ville : d, 10 m min. ; s (un seul panneau), 30 m min. Ailleurs : d, 100 m env. ; s, 150 m env.',
  'f, quelques dizaines de mètres. Après le B31, reposer la limite locale s’il y en avait une.'];
// Pied de feuille : fond blanc et trois lignes de 7,4 au plus ; un schéma de route a le sien (js/dessin-routes.mjs)
export const pied = lignes => `<rect x="0" y="${H - 30}" width="${L}" height="30" fill="#fff"/>${lignes.map((x, i) => t(5, H - 21.5 + 9.4 * i, x, { taille: 7.4, couleur: '#334155' })).join('')}`;
export const PIED = pied(LIGNES_PIED), PIED_B31 = pied(LIGNES_PIED_B31);
export const feuille = (titre, corps, bas = />B31[^a-z0-9]/.test(corps) ? PIED_B31 : PIED) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="${String(titre).replace(/"/g, '&quot;')}"><rect width="${L}" height="${H}" fill="#fff"/>${corps}${bas}</svg>`;
