// InfraCarto — mouvements de terrain : les creux, c'est-à-dire les endroits dégagés où le terrain est plus bas sur les dernières photos de
// l'IGN que sur le relevé laser. Le fichier est préparé et relu d'avance (outils/terrain/poser-photos.mjs) ; ici on le lit et on le range.
import * as K from './ecart.mjs';

const lambert = (p) => K.versLambert(p[0], p[1]), COUCHE = /^[A-Z][A-Z0-9_.-]+$/i;
const photo = (p) => (p?.couche && COUCHE.test(p.couche) && /^\d{4}-\d\d-\d\d$/.test(p.date || '') ? { couche: p.couche, date: p.date } : null);
/** Le plus gros volume d'abord : la ligne dit si le creux touche une route. */
const ranger = (l) => [...l].sort((a, b) => Math.abs(b.volume) - Math.abs(a.volume));
/** Un creux fait de plusieurs morceaux garde tous ses anneaux, le plus grand morceau en tête. */
const anneaux = (g) => (g.type === 'MultiPolygon' ? [...g.coordinates].sort((a, b) => b[0].length - a[0].length).flat() : g.coordinates).map((a) => a.map(lambert));
/** « Berge reculée. Déjà visible en juin 2023. » : la première phrase sert de titre dans la liste. */
const titre = (t) => t.split(/\.(?:\s|$)/)[0];
const frequentes = (l) => [...new Set(l)].sort((a, b) => l.filter((x) => x === b).length - l.filter((x) => x === a).length);
const endroit = (z) => ({ zones: [z], principale: z, touche: z.touche, recense: false, classe: 'reste', confiance: z.verdict === 'doute' ? 'faible' : 'bonne', volume: Math.abs(z.volume) });

/**
 * Le fichier préparé, à la forme de la page. dernieres : les dates des dernières photos, de la plus fréquente à la plus rare ; note : ce qu'il faut savoir de ces photos ; relectures : combien de programmes ont relu, l'un sans l'autre ; { sol, tas, doute } : des endroits à montrer ; ecartes : { nombre, raisons: [[raison, nombre], …] },
 * dont le fichier ne dit pas la place ; reserves : combien ne sont pas visibles du public (public.mjs), sans rien d'autre ; tous : ceux de la carte, dans l'ordre des listes, qui donne leur numéro.
 */
export function lireCreux(j) {
  const laser = j.laser, zones = (j.features || []).map(({ geometry: g, properties: p }) => ({
    numero: p.id, verdict: p.verdict, sens: 'perte', surface: p.surface_m2, hauteur: p.hauteur_m, incertitude: p.incertitude_m ?? null, volume: p.volume_m3 ?? p.hauteur_m * p.surface_m2,
    contour: anneaux(g), centre: lambert(p.centre), touche: !!p.touche_route, route: p.route ? { nom: p.route.nom, distance: p.route.distance_m } : null, chemin: null,
    description: p.description || '', titre: titre(p.description || ''), raison: p.raison || '', laser: p.laser || laser, avant: photo(p.photo_avant) || photo(j.photos?.avant), derniere: photo(p.photo_derniere) || photo(j.photos?.derniere),
  })), de = (v) => ranger(zones.filter((z) => z.verdict === v)).map(endroit), ecartes = { nombre: j.ecartes?.nombre || 0, raisons: j.ecartes?.raisons || [] }, reserves = j.reserves || 0;
  const sol = de('sol'), tas = de('tas'), doute = de('doute');
  return { insee: j.commune.code, nom: j.commune.nom, laser, dernieres: frequentes(zones.map((z) => z.derniere?.date).filter(Boolean)), note: j.photos?.note || null, couverture: { surface: j.couverture?.surface_km2 ?? null, visible: j.couverture?.visible_km2 ?? null }, capacite: j.capacite || null, relus: zones.length + ecartes.nombre + reserves, reserves, relectures: j.relectures === 2 ? 2 : 1, sol, tas, doute, tous: [...sol, ...tas, ...doute], ecartes };
}
