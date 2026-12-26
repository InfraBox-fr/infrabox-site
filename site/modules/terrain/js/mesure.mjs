// InfraCarto — mouvements de terrain : du carré lu à une réponse. Le moteur (ecart.mjs) mesure ; ici, on lui prépare ses surfaces stables
// et l'eau, on relit ses refus, et on tire le profil de chaque zone. Fonctions pures : aucun réseau, aucun affichage.
import * as K from './ecart.mjs';
import { OBJETS } from './lecture.mjs';
import { trier } from './public.mjs';

export const PART_MIN = 0.25;                   // en dessous, trop peu de points au sol dans l'ancien relevé pour dire « pas de changement »
const TALUS = 10;                               // mètres depuis le bord de la chaussée : la zone touche la route ou son talus
const polygones = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const lignes = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);

/** Routes (surfaces qui ne devraient pas bouger) et eau (surfaces qu'on ne compare pas), dessinées sur la grille comme le fait la mesure de référence. */
export function masques(g, topo = {}) {
  const stable = new Uint8Array(g.n * g.m), exclu = new Uint8Array(g.n * g.m);
  for (const r of topo.troncon_de_route || []) if (String(r.p.nature).startsWith('Route') && +r.p.position_par_rapport_au_sol === 0) for (const l of lignes(r.g)) K.trace(stable, g, l, Math.max(1.5, (r.p.largeur_de_chaussee || 4) / 2 - 0.5));
  for (const r of [...(topo.surface_hydrographique || []), ...(topo.plan_d_eau || [])]) for (const p of polygones(r.g)) K.remplit(exclu, g, p);
  return { stable, exclu };
}

/** Ce que la carte explique déjà : un bâtiment, l'eau, un champ, une carrière. */
export const EXPLIQUE = new Set(['construction', 'eau', 'champ', 'carriere']);
/** L'ordre des listes : 0 contre une route ou son talus ; 1 un mouvement y est déjà recensé ; 2 sans cause connue ; 3 sous les arbres, moins sûr ; 4 et 5 la carte l'explique déjà (contre une route, puis ailleurs). */
export const rang = (z) => (z.recense ? (z.touche ? 0 : 1) : EXPLIQUE.has(z.classe) ? (z.touche ? 4 : 5) : z.confiance === 'faible' ? 3 : z.touche ? 0 : 2);
/** À rang égal, le plus gros volume d'abord. */
export const ranger = (zones) => [...zones].sort((a, b) => rang(a) - rang(b) || Math.abs(b.volume) - Math.abs(a.volume));

/**
 * La réponse pour un carré. e : l'entrée du moteur (lecture.mjs), avec « dates ». Rend toujours un « etat » :
 *   'zones' (au moins une), 'rien' (mesuré, rien de net), 'refus' (avec les codes des raisons).
 * Avec « alentours » (public.mjs), « zones » ne garde que celles que le public peut voir ; les autres vont dans « cachees », que la page garde
 * en mémoire pour répondre à qui touche lui-même l'endroit, et dont elle ne montre sinon que le nombre.
 */
export function mesurer(e) {
  const r = K.ecart({ ...e, ...masques(e, e.topo) }), base = { x0: e.x0, y0: e.y0, n: e.n, m: e.m, dates: e.dates, avertissements: r.refus.avertissements.map((a) => a.code) };
  if (!r.refus.ok) return { ...base, etat: 'refus', raisons: r.refus.raisons.map((a) => a.code), zones: [] };
  let sur = 0; for (let i = 0; i < r.champs.mesure.length; i++) if (r.champs.mesure[i] && (!e.distance || e.distance[i] <= 1)) sur++;
  const part = sur / (e.n * e.m), zones = r.zones.map((z) => {
    const c = K.temoins(z, e.topo || {}, e.dates), bord = Math.min(...z.contour[0].flatMap(([x, y]) => [x - e.x0, y - e.y0, e.x0 + e.n - x, e.y0 + e.m - y])) + OBJETS.troncon_de_route.marge;
    const route = c.route && { ...c.route, sure: c.route.distance <= bord, ...gestion(e.topo, c.route.nom) };          // « sure » : aucune autre ne peut être plus près, hors de ce qui a été lu
    return { ...z, classe: c.classe, indices: c.indices, route, chemin: c.chemin, touche: !!c.route && c.route.distance - (c.route.largeur || 4) / 2 <= TALUS };
  });
  const { visibles, cachees } = e.alentours ? trier(zones, e.alentours) : { visibles: zones, cachees: [] };
  for (const z of zones) z.profil = profil(e, z, r.decalage.valeur);
  for (const g of grouper(visibles)) if (g.zones.length > 1) g.principale.profil = profil(e, g.principale, r.decalage.valeur, g.zones);
  const motifs = {}; for (const z of r.ecartees || []) motifs[z.motif] = (motifs[z.motif] || 0) + 1;
  const l = ranger(visibles), caches = ranger(cachees);
  if (!zones.length && part < PART_MIN) return { ...base, etat: 'refus', raisons: ['peu-mesure'], part, zones: [], ecartees: motifs };
  return { ...base, etat: zones.length ? 'zones' : 'rien', part, decalage: r.decalage, zones: l, cachees: caches, ecartees: motifs };
}
const gestion = (topo, nom) => { const o = (topo?.troncon_de_route || []).find((r) => r.p.cpx_numero && r.p.cpx_numero === nom); return { classement: o?.p.cpx_classement_administratif || null, gestionnaire: o?.p.cpx_gestionnaire || null }; };

// ---------------------------------------------------------------- le profil : une coupe du terrain, avant et après
const lit = (t, g, x, y) => {                   // entre quatre mailles ; NaN si l'une manque
  const c = x - g.x0, l = g.y0 + g.m - 1 - y, a = Math.floor(l), b = Math.floor(c); if (a < 0 || b < 0 || a >= g.m - 1 || b >= g.n - 1) return NaN;
  const u = l - a, w = c - b, k = a * g.n + b, q = [t[k], t[k + 1], t[k + g.n], t[k + g.n + 1]]; return q.some((v) => !(v > -90)) ? NaN : (1 - u) * ((1 - w) * q[0] + w * q[1]) + u * ((1 - w) * q[2] + w * q[3]);
};
/** Sens de la coupe : de la perte vers les gains situés plus bas au même endroit, sinon dans la pente, sinon dans la longueur de la zone. */
export function sensDeCoupe(zone, apres, g, groupe = []) {
  const bas = zone.sens === 'perte' ? groupe.filter((z) => z.sens === 'gain' && z.altitude < zone.altitude - 1) : [];
  if (bas.length) { const v = bas.reduce((t, z) => t + Math.abs(z.volume), 0), c = [0, 1].map((i) => bas.reduce((t, z) => t + z.centre[i] * Math.abs(z.volume), 0) / v); return [c[0] - zone.centre[0], c[1] - zone.centre[1]]; }
  let sx = 0, sy = 0, k = 0; const A = zone.contour[0], xs = A.map((p) => p[0]), ys = A.map((p) => p[1]);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 2) {
    if (!K.dedans([x, y], zone.contour)) continue; const [a, b, c, d] = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([u, v]) => lit(apres, g, x + u, y + v)); if ([a, b, c, d].some(Number.isNaN)) continue; sx += (b - a) / 4; sy += (d - c) / 4; k++; }
  if (k && Math.hypot(sx, sy) / k > .08) return [sx, sy];
  let loin = [1, 0], max = 0; for (const p of A) for (const q of A) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > max) { max = d; loin = [q[0] - p[0], q[1] - p[1]]; } } return loin;
}
/**
 * { a, b, pas, avant, apres } : la coupe du terrain qui passe par le centre de la zone, de a à b (Lambert 93), une hauteur tous les « pas »
 * mètres. L'ancien relevé est recalé en hauteur sur le nouveau, comme dans la mesure. null si la coupe sort des relevés.
 */
export function profil(g, zone, decalage, groupe = []) {
  let [ux, uy] = sensDeCoupe(zone, g.apres, g, groupe); const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
  const [cx, cy] = zone.centre, points = [zone, ...groupe].flatMap((z) => z.contour[0]).filter((p) => zone.contour[0].includes(p) || Math.abs((p[0] - cx) * uy - (p[1] - cy) * ux) < 25);
  const t = points.map((p) => (p[0] - cx) * ux + (p[1] - cy) * uy), d0 = Math.min(...t), d1 = Math.max(...t), marge = Math.max(12, (d1 - d0) * .15), pas = Math.max(1, Math.ceil((d1 - d0 + 2 * marge) / 300)), P = [];
  for (let d = -Math.ceil((marge - d0) / pas) * pas; d <= d1 + marge; d += pas) { const x = cx + ux * d, y = cy + uy * d, p = lit(g.avant, g, x, y), q = lit(g.apres, g, x, y); P.push(Number.isNaN(p) || Number.isNaN(q) ? null : [x, y, p + decalage, q, d]); }
  let i = P.findIndex((p) => p && p[4] >= 0), j = i; if (i < 0) return null; while (P[i - 1]) i--; while (P[j + 1]) j++;               // d'un seul tenant autour du centre
  const l = P.slice(i, j + 1); return l.length > 5 ? { a: l[0].slice(0, 2), b: l.at(-1).slice(0, 2), pas, avant: l.map((p) => +p[2].toFixed(2)), apres: l.map((p) => +p[3].toFixed(2)) } : null;
}

// ---------------------------------------------------------------- un endroit : les zones à moins de 25 m l'une de l'autre
export const VOISINES = 25;
const boite = (z) => { const A = z.contour[0]; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of A) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
/** Un endroit n'est rangé « sous les arbres » que si aucune de ses zones sans explication n'est à découvert. « bonne » veut seulement dire « pas sous les arbres », jamais « changement prouvé » : la page n'emploie pas ce mot. */
const confianceDe = (l) => { const libres = l.filter((z) => !EXPLIQUE.has(z.classe)), c = (libres.length ? libres : l).map((z) => z.confiance ?? null); return c.includes('bonne') ? 'bonne' : c.includes('faible') ? 'faible' : null; };
/** On va sur place à un endroit, pas à un contour : les zones voisines sont réunies, dans l'ordre de « ranger ». { zones, principale, touche, classe }. */
export function grouper(zones) {
  const B = zones.map(boite), chef = zones.map((_, i) => i), tete = (i) => { while (chef[i] !== i) i = chef[i]; return i; };
  for (let i = 0; i < zones.length; i++) for (let j = 0; j < i; j++) {
    if (tete(i) === tete(j) || B[i][0] - B[j][2] > VOISINES || B[j][0] - B[i][2] > VOISINES || B[i][1] - B[j][3] > VOISINES || B[j][1] - B[i][3] > VOISINES) continue;
    if (K.distanceZone(zones[i], { type: 'Polygon', coordinates: zones[j].contour }) <= VOISINES) chef[Math.max(tete(i), tete(j))] = Math.min(tete(i), tete(j));
  }
  const par = new Map(); zones.forEach((z, i) => { const t = tete(i); if (!par.has(t)) par.set(t, []); par.get(t).push(z); });
  const groupes = [...par.values()].map((l) => {
    const touche = l.some((z) => z.touche), libres = l.filter((z) => !EXPLIQUE.has(z.classe)), choix = touche ? l.filter((z) => z.touche) : libres.length ? libres : l, gros = Math.max(...choix.map((z) => Math.abs(z.volume)));
    const principale = choix.filter((z) => z.gainPlusBas && Math.abs(z.volume) >= gros / 3).sort((a, b) => Math.abs(b.volume) - Math.abs(a.volume))[0] || choix.find((z) => Math.abs(z.volume) === gros);
    return { zones: [principale, ...l.filter((z) => z !== principale)], principale, touche, recense: l.some((z) => z.recense), classe: principale.classe, confiance: confianceDe(l), volume: l.reduce((t, z) => t + Math.abs(z.volume), 0) };
  });
  return ranger(groupes);
}
