// InfraCarto — mouvements de terrain : ce que le public peut voir. Une seule règle, la même pour une mesure en direct (mesure.mjs) et pour les
// fichiers préparés (outils/terrain/). Un endroit est montré s'il touche une route, une rue ou un chemin public, ou s'il est pour moitié au
// moins sur un terrain public. Sinon, ou dans le doute, seul leur nombre est donné. Fonctions pures : aucun réseau, aucun affichage.
//
// À qui est le sol ? Comme sur la carte du domaine public du site (modules/aot) : le cadastre dit ce qui est une parcelle, le fichier de la
// DGFiP dit lesquelles sont à une personne publique, et une rue ou un chemin public n'est, le plus souvent, pas cadastré.
import * as K from './ecart.mjs';
import { classeRoute, largeur } from '../../aot/js/carte-regles.mjs';

export const REGLE = Object.freeze({
  marge: 2,            // m, ajoutés de chaque côté de la chaussée : l'accotement ou le trottoir, et le décalage habituel (1 à 2 m) entre la carte et le cadastre
  contact: 5,          // m² de la zone dans cette emprise : moins, c'est un frôlement
  moitie: .5,          // part de la zone sur un terrain public, quand elle ne touche pas de route
  prive: .2,           // au-delà de cette part sur des parcelles privées…
  batiment: 50,        // … un bâtiment à moins de 50 m fait craindre un jardin ou une cour : on ne montre pas
  colle: 10,           // m : un bâtiment aussi près, même sur un terrain public (logements, école), et on ne montre pas non plus…
  chaussee: .5, dedans: 1,        // … sauf si la moitié de la zone est dans l'emprise même de la route : alors, seul un bâtiment dans la zone (1 m) la cache
  ruisseau: 10,        // m : un sol non cadastré le long d'un ruisseau n'est pas forcément public (les riverains en ont souvent le lit)
  riviere: 100,        // m depuis l'axe d'une rivière de l'État : son lit, s'il n'est pas cadastré
  couloirs: Object.freeze({ 'route-etat': 40, 'route-departement': 25 }), couloir: 10,      // m depuis l'axe : jusqu'où un sol non cadastré est encore celui de la route
});
/** Les rivières que nous tenons pour domaine de l'État, d'après les textes cités (le classement lui-même reste à relire) ; toute autre rivière est « dans le doute ». « ouest » : longitude au-delà de laquelle elle ne l'est plus. */
export const RIVIERES = Object.freeze([
  { nom: 'la Durance', departements: ['13', '84'] },             // domaine public fluvial concédé au syndicat de la vallée (délibération de Jouques, 9/11/2023, et son plan)
  { nom: 'l\'Arve', departements: ['74'], ouest: 6.7 },          // domaniale en aval du Bon Nant, à Passy (guide du riverain du bassin de l'Arve, 2018)
]);
/** Le cadastre lu autour d'un carré est inutilisable s'il est vide ou coupé : une parcelle manquante passerait pour une rue. */
export const cadastreEntier = (j, max) => Array.isArray(j?.features) && j.features.length > 0 && j.features.length < max && !(j.numberMatched > j.features.length);

const polygones = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []), lignes = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const BOITES = new WeakMap();
function boite(g) {
  if (BOITES.has(g)) return BOITES.get(g); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const l of [...lignes(g), ...polygones(g).flat()]) for (const [x, y] of l) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } const r = [a, b, c, d]; BOITES.set(g, r); return r;
}
/** Les objets d'une liste à moins de « m » mètres d'un cadre. */
export const autour = (liste, [a, b, c, d], m) => (liste || []).filter((o) => { const q = boite(o.g); return q[0] <= c + m && q[2] >= a - m && q[1] <= d + m && q[3] >= b - m; });
export const cadreDe = (zone) => boite({ type: 'Polygon', coordinates: zone.contour });
const auSol = (o) => o.p.position_par_rapport_au_sol == null || +o.p.position_par_rapport_au_sol === 0;

/**
 * zone : { contour } en Lambert 93. alentours : { departement, troncon_de_route, batiment, cadastre, troncon_hydrographique, surface_hydrographique,
 * plan_d_eau }, chacun une liste { p, g } ; une parcelle publique porte p.publique. cadastre absent (null) : on ne sait pas, donc rien n'est montré.
 * Rend { visible, raison } : 'route', 'terrain public' ou 'riviere' ; sinon 'prive', 'habitation' ou 'inconnu'.
 */
export function visibleDuPublic(zone, alentours, r = REGLE) {
  const non = (raison) => ({ visible: false, raison }), { cadastre, departement } = alentours, c = cadreDe(zone), bord = 16;
  const g = { x0: Math.floor(c[0]) - bord, y0: Math.floor(c[1]) - bord }; g.n = Math.ceil(c[2]) + bord + 1 - g.x0; g.m = Math.ceil(c[3]) + bord + 1 - g.y0;
  const masque = () => new Uint8Array(g.n * g.m); if (!cadastre) return non('inconnu'); const parcelles = autour(cadastre, c, bord), nu = !parcelles.length;       // « nu » : aucune parcelle tout près ; au milieu d'une rivière, c'est normal ; ailleurs, le cadastre a peut-être un trou
  const moi = masque(), parcelle = masque(), publique = masque(), voirie = masque(), eau = masque(), riviere = masque();
  K.remplit(moi, g, zone.contour);
  for (const o of parcelles) for (const a of polygones(o.g)) K.remplit(parcelle, g, a);
  for (const o of parcelles) if (o.p.publique) for (const a of polygones(o.g)) K.remplit(publique, g, a);

  // Les cours d'eau : le lit d'une rivière de l'État est public ; le long d'un autre, on ne sait pas.
  const [lon] = K.versDegres((c[0] + c[2]) / 2, (c[1] + c[3]) / 2), del = (o) => RIVIERES.some((v) => v.nom === o.p.cpx_toponyme_de_cours_d_eau && v.departements.includes(departement) && !(lon > v.ouest));
  for (const o of autour(alentours.troncon_hydrographique, c, r.riviere)) for (const l of lignes(o.g)) if (del(o)) K.trace(riviere, g, l, r.riviere); else if (!o.p.fictif) K.trace(eau, g, l, r.ruisseau);
  for (const o of [...autour(alentours.surface_hydrographique, c, bord), ...autour(alentours.plan_d_eau, c, bord)]) for (const a of polygones(o.g)) K.remplit(eau, g, a);

  // Les routes : classées (autoroute, nationale, départementale), elles sont publiques ; les autres, si leur axe n'est pas chez un particulier.
  let contact = 0; const emprise = masque();
  for (const o of autour(alentours.troncon_de_route, c, 60)) {
    const classe = classeRoute(o.p); if (!classe || !auSol(o)) continue; const demi = largeur(o.p) / 2, L = lignes(o.g), etat = r.couloirs[classe.categorie];
    if (!etat) { if (nu) continue; const axe = masque(); for (const l of L) K.trace(axe, g, l, .7); let n = 0, chez = 0; for (let i = 0; i < axe.length; i++) if (axe[i]) { n++; if (parcelle[i] && !publique[i]) chez++; } if (!n || chez > n / 2) continue; }
    for (const l of L) { K.trace(emprise, g, l, demi + r.marge); K.trace(voirie, g, l, Math.max(demi + r.marge, etat || r.couloir)); }
  }
  let total = 0, chezEux = 0, commun = 0, lit = 0;
  for (let i = 0; i < moi.length; i++) if (moi[i]) { total++; if (emprise[i]) contact++; if (parcelle[i] && !publique[i]) chezEux++; else if (publique[i] || emprise[i]) commun++; else if (riviere[i]) { commun++; lit++; } else if (voirie[i] && !eau[i] && !nu) commun++; }
  if (!total) return non('inconnu');
  const route = contact >= r.contact, assez = commun >= r.moitie * total; if (!route && !assez) return non(chezEux > total / 2 ? 'prive' : 'inconnu');
  const loin = chezEux > r.prive * total ? r.batiment : contact >= r.chaussee * total ? r.dedans : r.colle;
  if (autour(alentours.batiment, c, loin).some((o) => K.distanceZone(zone, o.g) <= loin)) return non('habitation');
  return { visible: true, raison: route ? 'route' : lit > commun / 2 ? 'riviere' : 'terrain public' };
}
/** Ce que la règle demande, à partir d'un carré lu (lecture.mjs) et de la liste des parcelles publiques de la commune ; sans cette liste, la règle est seulement plus sévère. */
export function alentoursDe({ topo, cadastre }, departement, publiques) { const s = new Set(publiques || []); return { ...topo, departement, cadastre: cadastre && cadastre.map((o) => ({ g: o.g, p: { idu: o.p.idu, publique: s.has(o.p.idu) } })) }; }
/** Sépare des zones : { visibles, cachees }. */
export function trier(zones, alentours) { const visibles = [], cachees = []; for (const z of zones) (visibleDuPublic(z, alentours).visible ? visibles : cachees).push(z); return { visibles, cachees }; }
