// InfraCarto — mouvements de terrain : les creux, c'est-à-dire les endroits dégagés où le terrain est plus bas sur les dernières photos de
// l'IGN que sur le relevé laser. Le fichier est préparé et relu d'avance (outils/terrain/poser-photos.mjs) ; ici on le lit et on le range.
import * as K from './ecart.mjs';

const lambert = (p) => K.versLambert(p[0], p[1]), COUCHE = /^[A-Z][A-Z0-9_.-]+$/i;
const photo = (p) => (p?.couche && COUCHE.test(p.couche) && /^\d{4}-\d\d-\d\d$/.test(p.date || '') ? { couche: p.couche, date: p.date } : null);
/** Routes d'abord, puis le plus gros volume. */
const ranger = (l) => [...l].sort((a, b) => b.touche - a.touche || Math.abs(b.volume) - Math.abs(a.volume));
const endroit = (z) => ({ zones: [z], principale: z, touche: z.touche, recense: false, classe: 'reste', confiance: z.verdict === 'doute' ? 'faible' : 'bonne', volume: Math.abs(z.volume) });

/**
 * Le fichier préparé, à la forme de la page. derniere : la date des dernières photos ; { sol, tas, doute } : des endroits à montrer ; ecartes : { nombre, raisons: [[raison, nombre], …] },
 * jamais montrés sur la carte ; tous : ceux de la carte, dans l'ordre des listes, qui donne leur numéro.
 */
export function lireCreux(j) {
  const laser = j.laser, zones = (j.features || []).map(({ geometry: g, properties: p }) => ({
    numero: p.id, verdict: p.verdict, sens: 'perte', surface: p.surface_m2, hauteur: p.hauteur_m, incertitude: p.incertitude_m ?? null, volume: p.volume_m3 ?? p.hauteur_m * p.surface_m2,
    contour: (g.type === 'MultiPolygon' ? g.coordinates[0] : g.coordinates).map((a) => a.map(lambert)), centre: lambert(p.centre), touche: !!p.touche_route, route: p.route ? { nom: p.route.nom, distance: p.route.distance_m } : null, chemin: null,
    description: p.description || '', raison: p.raison || '', laser: p.laser || laser, avant: photo(p.photo_avant) || photo(j.photos?.avant), derniere: photo(p.photo_derniere) || photo(j.photos?.derniere),
  })), de = (v) => ranger(zones.filter((z) => z.verdict === v)).map(endroit), compte = new Map();
  for (const z of zones) if (z.verdict === 'erreur') compte.set(z.raison || 'autre raison', (compte.get(z.raison || 'autre raison') || 0) + 1);
  const sol = de('sol'), tas = de('tas'), doute = de('doute');
  return { insee: j.commune.code, nom: j.commune.nom, laser, derniere: photo(j.photos?.derniere)?.date || null, couverture: { surface: j.couverture?.surface_km2 ?? null, visible: j.couverture?.visible_km2 ?? null }, capacite: j.capacite || null, relus: zones.length, sol, tas, doute, tous: [...sol, ...tas, ...doute], ecartes: { nombre: zones.filter((z) => z.verdict === 'erreur').length, raisons: [...compte].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')) } };
}
