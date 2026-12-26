// InfraCarto — mouvements de terrain : ce que l'on sait d'avance des deux relevés, par commune et par dalle d'un kilomètre.
// Fichiers du site (donnees/communes, donnees/dalles), préparés par outils/terrain/preparer.py depuis les fiches de l'IGN.
export const COMPARABLE = 0, MEME_VOL = 1, SANS_LASER = 2, EN_PARTIE = 3, PAS_ENCORE = 4, DATE_INCONNUE = 5, SANS_FICHE = -1;
export const COTE = 401;                        // un carré de 400 m : 401 mailles d'un mètre
const ORIGINE = Date.UTC(2000, 0, 1);

export const departement = (insee) => String(insee).slice(0, String(insee).startsWith('97') ? 3 : 2);
const iso = (jours) => new Date(ORIGINE + jours * 864e5).toISOString().slice(0, 10);

/** Le fichier d'un département, prêt à être interrogé : une case par dalle, du nord-ouest au sud-est. */
export function lireDalles(j) {
  const g = new Int16Array(j.l * j.h).fill(-1); let i = 0;
  for (const s of j.g.split(',')) { const [n, c] = s.split('.'), k = parseInt(n, 36); if (c !== undefined) g.fill(parseInt(c, 36), i, i + k); i += k; }
  if (i !== g.length) throw new Error('dalles illisibles');
  const cas = j.cas.map(([a, b, c, d, etat]) => ({ etat, avant: b === null ? null : [iso(a), iso(b)], apres: c === null ? null : [iso(c), iso(d)] }));
  return { x: j.x, y: j.y, l: j.l, h: j.h, g, cas };
}
/** La dalle (en kilomètres, coin sud-ouest) : { etat, avant, apres } ; « sans fiche » hors du département. */
export function dalleKm(D, X, Y) {
  const c = X - D.x, l = D.h - 1 - (Y - D.y), rang = c < 0 || l < 0 || c >= D.l || l >= D.h ? -1 : D.g[l * D.l + c];
  return rang < 0 ? { etat: SANS_FICHE, avant: null, apres: null, rang: -1 } : { ...D.cas[rang], rang };
}
export const dalleDe = (D, x, y) => dalleKm(D, Math.floor(x / 1000), Math.floor(y / 1000));

const AN = 366 * 864e5, ecartJours = (a, b) => Math.abs(Date.parse(a) - Date.parse(b));
const proches = (a, b) => a.etat === b.etat && (!a.avant || !a.apres || !b.avant || !b.apres ? a.rang === b.rang : [[a.avant, b.avant], [a.apres, b.apres]].every(([p, q]) => ecartJours(p[0], q[0]) < AN && ecartJours(p[1], q[1]) < AN));
const reunit = (l, cle) => (l.every((d) => d[cle]) ? [l.map((d) => d[cle][0]).sort()[0], l.map((d) => d[cle][1]).sort().at(-1)] : null);
/**
 * Le carré à mesurer autour d'un point (Lambert 93), au pas de 10 m, et les dates des deux relevés. Si une dalle voisine a été survolée à
 * plus d'un an d'écart, ou si l'on ne peut pas y comparer, le carré reste dans la dalle du point : on ne mélange pas deux époques.
 */
export function carre(D, x, y, cote = COTE) {
  const demi = (cote - 1) / 2, ici = dalleDe(D, x, y), X = Math.floor(x / 1000) * 1000, Y = Math.floor(y / 1000) * 1000;
  let x0 = Math.round((x - demi) / 10) * 10, y0 = Math.round((y - demi) / 10) * 10;
  const coins = () => [[x0, y0], [x0 + cote - 1, y0], [x0, y0 + cote - 1], [x0 + cote - 1, y0 + cote - 1]].map(([a, b]) => dalleDe(D, a, b));
  let l = coins();
  if (!l.every((d) => proches(ici, d))) { x0 = Math.max(X, Math.min(X + 1000 - cote, x0)); y0 = Math.max(Y, Math.min(Y + 1000 - cote, y0)); l = coins(); }
  return { x0, y0, n: cote, m: cote, dalle: { ...ici, avant: reunit(l, 'avant'), apres: reunit(l, 'apres') } };
}
/** Les dates que lit le moteur ; null si l'ancien relevé servi en ligne n'est pas celui de la fiche. */
export const datesDe = (dalle) => (dalle.avant && dalle.apres && dalle.etat !== DATE_INCONNUE ? { avant: dalle.avant, apres: dalle.apres } : null);
/** Ce qui empêche de mesurer, connu avant toute lecture ; null si l'on peut essayer. */
export const empeche = (dalle) => ({ [MEME_VOL]: 'meme-vol', [SANS_LASER]: 'sans-lidar', [PAS_ENCORE]: 'pas-encore', [DATE_INCONNUE]: 'dates', [SANS_FICHE]: 'sans-fiche' }[dalle.etat] ?? null);
/** Les dalles qui touchent une emprise [x0, y0, x1, y1] : pour griser sur la carte celles où l'on ne peut pas comparer. */
export function dallesDans(D, [x0, y0, x1, y1]) {
  const l = []; for (let X = Math.floor(x0 / 1000); X * 1000 < x1; X++) for (let Y = Math.floor(y0 / 1000); Y * 1000 < y1; Y++) l.push({ X, Y, ...dalleKm(D, X, Y) }); return l;
}
