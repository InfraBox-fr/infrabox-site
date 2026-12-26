// InfraCarto — mouvements de terrain : une commune entière, déjà mesurée. Lit le fichier préparé (GeoJSON, degrés) et le rend à la même
// forme qu'une mesure en direct : la liste, la carte et la fiche ne font pas de différence.
import * as K from './ecart.mjs';
import { grouper, rang, ranger } from './mesure.mjs';
import { dire, muettes, trouver } from './croisement.mjs';

const CODES = [['bati-neuf', /entré dans la carte/], ['bati', /bâtiment/], ['carriere', /carrière/], ['eau', /eau|rivière/], ['champ', /parcelle/], ['route', /route/]];
const lambert = (p) => K.versLambert(p[0], p[1]);
export const codeIndice = (t) => CODES.find(([, r]) => r.test(t))?.[0] || null;

/** { insee, nom, date, moteur, couverture, consultees, ici, reserves, zones, groupes }. « reserves » : combien d'endroits le fichier ne contient pas, parce qu'ils ne sont pas visibles du public (public.mjs). */
export function lireSortie(j) {
  const c = j.couverture || {}, dalles = (c.dalles || []).map((d) => { const [x, y] = lambert(d.coin); return { x: Math.round(x), y: Math.round(y), decalage: d.decalage_m ?? 0 }; });
  const zones = (j.features || []).map(({ geometry: g, properties: p }) => {
    const contour = (g.type === 'MultiPolygon' ? g.coordinates[0] : g.coordinates).map((a) => a.map(lambert)), centre = lambert(p.centre), d = dalles.find((k) => centre[0] >= k.x - 1 && centre[0] < k.x + 999.5 && centre[1] >= k.y - 1 && centre[1] < k.y + 999.5);
    return { numero: p.id, sens: p.sens, surface: p.surface_m2, hauteur: p.hauteur_m, hauteurMax: p.hauteur_max_m, incertitude: p.incertitude_m, volume: p.volume_m3, pente: (p.pente_pct || 0) / 100, altitude: p.altitude_m ?? 0, contour, centre,
      dates: { avant: p.avant, apres: p.apres }, melanges: !!p.vols_melanges, classe: p.classe, indices: (p.indices || []).map((t) => ({ code: codeIndice(t), texte: t })), gainPlusBas: p.gain_plus_bas || undefined, touche: p.touche_route ?? p.classe === 'route',
      route: p.route ? { nom: p.route.nom, distance: p.route.distance_m } : null, chemin: p.chemin ? { nom: p.chemin.nom, distance: p.chemin.distance_m } : null, croisement: p.croisement || null, recense: !!p.croisement?.cas.includes(1), confiance: p.confiance ?? null, decalage: d?.decalage ?? null, coupee: false };
  });
  return { insee: j.commune.code, nom: j.commune.nom, date: j.calcul?.date, moteur: j.calcul?.moteur, couverture: { surface: c.surface_km2, comparee: c.comparee_km2, mesuree: c.bien_mesuree_km2 }, consultees: j.sources_consultees || null, ici: j.ici || null, reserves: j.reserves || 0, zones: ranger(zones), groupes: grouper(zones) };
}
/**
 * Ce que l'on sait d'un endroit déjà mesuré : le fichier de la commune (ONF, plans de prévention) et « r », ce que « consulter » vient de
 * répondre. Le fichier ne contient rien du BRGM : si sa base ne répond pas, on le dit, on n'écrit jamais « rien de recensé ».
 */
export function connuDe(sortie, groupe, dates, r) {
  const f = groupe.zones.map((z) => z.croisement).filter(Boolean), c = sortie.consultees || {}, direct = trouver(groupe.zones, r), onf = direct.pres.some((e) => e.source === 'ONF');
  const garde = onf ? [] : f.flatMap((x) => x.evenements || []).map((e) => ({ type: e.type, date: /^\d{4}/.test(e.date || '') ? e.date : null, source: 'ONF' }));   // la réponse en direct est plus précise ; sinon, ce que le fichier a gardé
  const panne = muettes(r).filter((k) => !((k === 'montagne' && c.onf_rtm) || (k === 'plans' && c.contours_de_plans)));
  return dire({ pres: [...direct.pres, ...garde], sol: direct.sol, flou: direct.flou || (r.plans === null && f.some((x) => x.cas.includes(2))), panne, date: r.date }, dates);
}
/** Les cinq listes de la page, dans l'ordre de « rang » ; « expliqueRoute » et « arbresRoute » : combien de la dernière, et de celle des arbres, touchent aussi une route. */
export function listes(groupes) {
  const l = [[], [], [], [], [], []]; for (const g of groupes) l[rang(g)].push(g); return { route: l[0], recense: l[1], inconnu: l[2], arbres: l[3], explique: [...l[4], ...l[5]], expliqueRoute: l[4].length, arbresRoute: l[3].filter((g) => g.touche).length };
}
const auBord = (z, p) => K.distanceZone(z, { type: 'LineString', coordinates: [p, [p[0] + .01, p[1]]] });
const ecart = (z, p) => Math.hypot(z.centre[0] - p[0], z.centre[1] - p[1]);
/** La zone de cet endroit que l'on a touchée (Lambert 93) : celle qui contient le point (si deux se recouvrent, celle dont le centre est le plus près), sinon la plus proche, à 15 m près ; null s'il n'y en a pas. */
export const zoneA = (groupe, p) => groupe.zones.filter((z) => K.dedans(p, z.contour)).sort((a, b) => ecart(a, p) - ecart(b, p))[0] || groupe.zones.map((z) => [auBord(z, p), z]).filter(([d]) => d <= 15).sort((a, b) => a[0] - b[0])[0]?.[1] || null;
/** L'endroit déjà mesuré à cette place ; « dedans » : seulement si le point est dans une de ses zones. */
export function endroitA(groupes, p, { dedans = false } = {}) {
  const la = groupes.find((g) => g.zones.some((z) => K.dedans(p, z.contour))); if (la || dedans) return la || null;
  return groupes.map((g) => [Math.min(...g.zones.map((z) => auBord(z, p))), g]).filter(([d]) => d <= 15).sort((a, b) => a[0] - b[0])[0]?.[1] || null;
}
/** Le même endroit, vu depuis la zone touchée : c'est elle que la fiche décrit, les autres viennent sous « Au même endroit ». */
export const depuis = (groupe, zone) => (!zone || zone === groupe.principale || !groupe.zones.includes(zone) ? groupe : { ...groupe, principale: zone, zones: [zone, ...groupe.zones.filter((z) => z !== zone)] });
/** Le point à mettre dans un lien, en degrés à 5 décimales : le centre de la zone, ou le point de la zone le plus proche si elle est courbe. Le lien rouvre ainsi la même zone. */
export function lieuDe(zone) {
  const arrondi = (p) => K.versDegres(...p).map((v) => +v.toFixed(5)), bon = (p) => K.dedans(K.versLambert(...arrondi(p)), zone.contour), [cx, cy] = zone.centre; if (bon(zone.centre)) return arrondi(zone.centre);
  const xs = zone.contour[0].map((p) => p[0]), ys = zone.contour[0].map((p) => p[1]), l = []; for (let x = Math.min(...xs) + .5; x < Math.max(...xs); x++) for (let y = Math.min(...ys) + .5; y < Math.max(...ys); y++) l.push([x, y]);
  return arrondi(l.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy)).find(bon) || zone.centre);
}
/** La petite fenêtre à relire pour tracer le profil d'un endroit déjà mesuré : 60 m autour, 400 m au plus. */
export function fenetreProfil(groupe) {
  const p = groupe.zones.flatMap((z) => z.contour[0]), [cx, cy] = groupe.principale.centre, d = Math.min(200, Math.ceil(Math.max(...p.map((q) => Math.max(Math.abs(q[0] - cx), Math.abs(q[1] - cy)))) + 60)), x0 = Math.round(cx) - d, y0 = Math.round(cy) - d; return { x0, y0, n: 2 * d + 1, m: 2 * d + 1 };
}
/**
 * Parmi les zones que le public ne voit pas, celle que l'on vient de toucher du doigt : la seule que l'on montre, à cette personne seulement.
 * « autour » : à défaut, la plus proche à moins de 10 m, car un doigt ou un GPS ne tombe pas juste ; pas quand le doigt est dans une zone montrée à tous.
 */
const DOIGT = 10;
export function toucheeA(cachees, p, autour) {
  const l = cachees || [], dans = l.filter((z) => K.dedans(p, z.contour)).sort((a, b) => a.surface - b.surface)[0]; if (dans || !autour) return dans || null;
  return l.map((z) => [K.distanceZone(z, { type: 'LineString', coordinates: [p, [p[0] + .01, p[1]]] }), z]).filter(([d]) => d <= DOIGT).sort((a, b) => a[0] - b[0])[0]?.[1] || null;
}
