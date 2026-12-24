// Schémas de principe de la signalisation temporaire : les tout premiers outils de dessin (18/12/2026), pris par la boîte à
// outils des rues (dessin-chantier.mjs), que complète celle des routes (dessin-routes.mjs). Les dessins eux-mêmes sont dans
// les familles (schemas-rue, schemas-separees-voies…) et leurs catalogues : schemas-communes.mjs, schemas-routes.mjs.
// Pur (aucun accès au DOM ni au réseau) : renvoie des chaînes SVG.
//
// DROITS : ces schémas sont DESSINÉS ICI, trait par trait, par InfraCarto, d'après les principes publics de la
// signalisation temporaire (instruction interministérielle sur la signalisation routière, huitième partie). Aucune image
// ni planche d'un guide ou d'un tiers n'est copiée, et les schémas ne portent pas les numéros des schémas des guides. Les
// panneaux sont figurés de façon simplifiée et nommés par leur code (AK5, B14, B31, K8, K5a, K2…).

import { compte, comptes, noter, texte } from './releve.mjs';      // ce que chaque dessin pose, noté en le dessinant

export const L = 360, H = 600;  // viewBox ; la forme « 0 0 L H » est lue par la page pour la conversion en PNG
const POLICE = 'font-family="Arial, Helvetica, sans-serif"';
export const t = (x, y, txt, { taille = 11, ancre = 'start', gras = false, couleur = '#0f172a', halo = false } = {}) =>
  `<text x="${x}" y="${y}" ${POLICE} font-size="${taille}" text-anchor="${ancre}"${gras ? ' font-weight="700"' : ''} fill="${couleur}"${halo ? ' stroke="#fff" stroke-width="3" paint-order="stroke"' : ''}>${txt}</text>`;

// Panneaux, figurés simplement (centre x, y)
export const mat = (x, y) => `<line x1="${x}" y1="${y + 10}" x2="${x}" y2="${y + 26}" stroke="#475569" stroke-width="2"/>`;
export const PANNEAUX = comptes({
  // danger « travaux » : triangle à bord rouge sur fond jaune (signalisation temporaire), silhouette stylisée
  AK5: (x, y) => `${mat(x, y)}<path d="M${x} ${y - 14} L${x + 14} ${y + 11} L${x - 14} ${y + 11} Z" fill="#facc15" stroke="#dc2626" stroke-width="3" stroke-linejoin="round"/>`
    + `<circle cx="${x + 1}" cy="${y - 2}" r="2" fill="#111"/><path d="M${x - 1} ${y + 1} l-3 7 M${x - 1} ${y + 1} l4 6 M${x - 5} ${y + 3} l7 -1" stroke="#111" stroke-width="1.6" fill="none"/>`,
  // limitation de vitesse : disque blanc à couronne rouge
  B14: (x, y, v = '') => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="#fff" stroke="#dc2626" stroke-width="3.5"/>${t(x, y + 4, v, { taille: 10, ancre: 'middle', gras: true })}`,
  // dépassement interdit aux poids lourds : disque à couronne rouge, deux silhouettes
  B3a: (x, y) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="#fff" stroke="#dc2626" stroke-width="3.5"/><rect x="${x - 8}" y="${y - 3}" width="7" height="6" fill="#dc2626"/><rect x="${x + 1}" y="${y - 3}" width="7" height="6" fill="#111"/>`,
  // panneau d'information temporaire (fond jaune), texte libre
  KC: (x, y, txt = '') => `${mat(x, y + 4)}<rect x="${x - 30}" y="${y - 10}" width="60" height="24" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>${t(x, y + 6, txt, { taille: 8, ancre: 'middle', gras: true })}`,
}, { lire: { B14: (x, y, v) => texte(v), KC: (x, y, txt) => texte(txt) }, alias: { KC: 'KC1' } });
// Cônes (K5a) le long d'un segment, n intervalles
export function cones(x1, y1, x2, y2, n) {
  noter('K5a', { symbole: true });
  let s = '';
  for (let i = 0; i <= n; i++) {
    const x = x1 + (x2 - x1) * i / n, y = y1 + (y2 - y1) * i / n;
    s += `<path d="M${x.toFixed(1)} ${(y - 4).toFixed(1)} l3.2 7 l-6.4 0 Z" fill="#d9480f" stroke="#fff" stroke-width=".6"/>`;
  }
  return s;
}
// Barrière (K2) : barre à bandes rouges et blanches
export const barriere = compte('K2', (x1, x2, y) => {
  let s = `<rect x="${x1}" y="${y - 3}" width="${x2 - x1}" height="6" fill="#fff" stroke="#b91c1c" stroke-width="1"/>`;
  for (let x = x1; x < x2 - 6; x += 12) s += `<rect x="${x}" y="${y - 3}" width="6" height="6" fill="#dc2626"/>`;
  return s;
});
// Zone de travaux hachurée. Hachures tracées une à une (pas de motif à identifiant : plusieurs schémas, l'aperçu et
// l'acte imprimé coexistent dans la page, et un motif d'un bloc masqué ne s'affiche pas ailleurs).
function hachures(x1, y1, x2, y2, pas = 9) {
  let d = '';
  for (let k = x1 - (y2 - y1); k < x2; k += pas) {
    // segment de (k, y2) à (k + h, y1), coupé au rectangle
    const h = y2 - y1, ta = Math.max(0, (x1 - k) / h), tb = Math.min(1, (x2 - k) / h);
    if (tb <= ta) continue;
    d += `M${(k + ta * h).toFixed(1)} ${(y2 - ta * h).toFixed(1)}L${(k + tb * h).toFixed(1)} ${(y2 - tb * h).toFixed(1)}`;
  }
  return `<path d="${d}" stroke="#b45309" stroke-width="1.6"/>`;
}
export const zone = (x1, y1, x2, y2) => `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="#fde68a"/>${hachures(x1, y1, x2, y2)}<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="none" stroke="#b45309" stroke-width="1"/>`
  + (x2 - x1 < 45 ? '' : t((x1 + x2) / 2, (y1 + y2) / 2, 'zone de', { taille: 9, ancre: 'middle', couleur: '#7c2d12', halo: true }) + t((x1 + x2) / 2, (y1 + y2) / 2 + 11, 'travaux', { taille: 9, ancre: 'middle', couleur: '#7c2d12', halo: true }));
// Repère de distance sur la marge de gauche
export const distance = (y1, y2, nom, x = 14) => `<path d="M${x} ${y1} L${x} ${y2} M${x - 4} ${y1} L${x + 4} ${y1} M${x - 4} ${y2} L${x + 4} ${y2}" stroke="#334155" stroke-width="1"/>${t(x + 4, (y1 + y2) / 2 + 4, nom, { taille: 10, couleur: '#334155' })}`;
