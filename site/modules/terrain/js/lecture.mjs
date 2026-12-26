// InfraCarto — mouvements de terrain : lire à l'IGN ce qu'il faut pour mesurer un carré. Une lecture à la fois, dans l'ordre qui permet de
// s'arrêter le plus tôt : si l'ancien relevé n'est pas au laser, on ne lit pas les hauteurs. N'y part que l'emprise du carré.
import * as K from './ecart.mjs';
import { lirePng } from './png.mjs';
import { REGLE, cadastreEntier } from './public.mjs';

export const WFS = 'https://data.geopf.fr/wfs/ows';
/** Une lecture qui n'aboutit pas : code « reseau » (pas de réponse) ou « service » (réponse, mais refus ou panne). */
export class Panne extends Error { constructor(code, detail) { super(detail); this.code = code; } }

/** Lit une adresse, avec un seul nouvel essai. Un refus du service (401, 403, 429) n'est pas retenté. */
export async function prendre(url, { fetch: f = globalThis.fetch, signal, delai = 60000, pause = 1500 } = {}) {
  for (let essai = 0; ; essai++) {
    let r; const s = signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(delai)]) : signal || AbortSignal.timeout(delai);
    try { r = await f(url, { signal: s }); if (r.ok) return r.headers.get('content-type')?.includes('xml') ? Promise.reject(new Panne('service', 'réponse inattendue')) : await r.arrayBuffer(); }
    catch (e) { if (signal?.aborted) throw e; if (e instanceof Panne) throw e; r = null; }
    if (r && (r.status < 500 || essai)) throw new Panne('service', `réponse ${r.status}`);
    if (!r && essai) throw new Panne('reseau', 'pas de réponse');
    await new Promise((ok) => setTimeout(ok, pause)); signal?.throwIfAborted();
  }
}
export const lireJson = async (url, o) => { const t = new TextDecoder().decode(await prendre(url, o)); try { return JSON.parse(t); } catch { throw new Panne('service', 'réponse illisible'); } };

/** Les objets de la carte autour du carré : ce que « temoins », dans le moteur, sait lire. */
export const OBJETS = {
  troncon_de_route: { type: 'BDTOPO_V3:troncon_de_route', champs: 'cleabs,nature,prive,fictif,cpx_numero,cpx_gestionnaire,cpx_classement_administratif,nom_collaboratif_gauche,largeur_de_chaussee,position_par_rapport_au_sol,geometrie', marge: 60 },
  batiment: { type: 'BDTOPO_V3:batiment', champs: 'cleabs,date_d_apparition,date_creation,geometrie', marge: REGLE.batiment },
  surface_hydrographique: { type: 'BDTOPO_V3:surface_hydrographique', champs: 'cleabs,nature,geometrie', marge: 20 },
  plan_d_eau: { type: 'BDTOPO_V3:plan_d_eau', champs: 'cleabs,nature,geometrie', marge: 20 },
  troncon_hydrographique: { type: 'BDTOPO_V3:troncon_hydrographique', champs: 'cleabs,nature,fictif,cpx_toponyme_de_cours_d_eau,geometrie', marge: REGLE.riviere },
  zone_d_activite_ou_d_interet: { type: 'BDTOPO_V3:zone_d_activite_ou_d_interet', champs: 'cleabs,nature,nature_detaillee,geometrie', marge: 0 },
  parcelles: { type: 'RPG.LATEST:parcelles_graphiques', champs: 'code_cultu,geom', geom: 'geom', marge: 0 },
};
/** Le cadastre, lu en dernier : il dit à qui est le sol, donc ce qui peut être montré (public.mjs). */
export const CADASTRE = { type: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', champs: 'geom,idu', geom: 'geom', marge: 20, max: 5000 };
export function adresseObjets(nom, { x0, y0, n, m }) {
  const c = nom === 'cadastre' ? CADASTRE : OBJETS[nom], b = [x0 - c.marge, y0 - c.marge, x0 + n + c.marge, y0 + m + c.marge];
  return `${WFS}?${new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: c.type, COUNT: String(c.max || 2000), OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:2154', PROPERTYNAME: c.champs, CQL_FILTER: `BBOX(${c.geom || 'geometrie'},${b.join(',')},'EPSG:2154')` })}`;
}
const objets = (j) => (j.features || []).filter((f) => f.geometry).map((f) => ({ p: f.properties, g: f.geometry }));
const hauteurs = (b, N) => { if (b.byteLength !== 4 * N) throw new Panne('service', 'relevé incomplet'); return new Float32Array(b); };
const pixels = async (b, g, sens) => { const i = await lirePng(b); if (i.n !== g.n || i.m !== g.m) throw new Panne('service', 'image incomplète'); return sens(i.px, i.pas); };

/** Les étapes que voit la personne qui attend ; « part » : la place de chacune dans la barre. */
export const ETAPES = [
  { cle: 'source', part: .06 }, { cle: 'avant', part: .3 }, { cle: 'apres', part: .3 }, { cle: 'carte', part: .28 }, { cle: 'calcul', part: .06 },
];
/**
 * Lit tout ce qu'il faut pour un carré { x0, y0, n, m }. « etape(cle, part) » est appelé à chaque avancée.
 * Rend { arret: 'sans-lidar' } si l'ancien relevé n'est pas au laser, sinon l'entrée du moteur (sans les dates).
 */
export async function lireCarre(g, { etape = () => {}, ...o } = {}) {
  const N = g.n * g.m, a = K.adresses(g.x0, g.y0, g.n, g.m), t = K.temoin(g.x0, g.y0, g.n, g.m);
  etape('source', 0); const lidar = await pixels(await prendre(a.source, o), g, K.estLidar); let laser = 0; for (const v of lidar) laser += v;
  if (laser < N / 2) return { arret: 'sans-lidar', laser: laser / N };
  etape('source', .5); const distance = await pixels(await prendre(a.distance, o), g, K.rangDistance);
  etape('avant', 0); const avant = hauteurs(await prendre(a.avant, o), N);
  etape('avant', .85); const haute = hauteurs(await prendre(t.url, o), t.nc * t.nl);
  etape('apres', 0); const apres = hauteurs(await prendre(a.apres, o), N), topo = {}, noms = Object.keys(OBJETS);
  for (const [i, nom] of noms.entries()) { etape('carte', i / noms.length); topo[nom] = objets(await lireJson(adresseObjets(nom, g), o)); }
  etape('carte', .9); const arbres = await lireArbres(g, topo.batiment, o);
  etape('carte', .95); const cadastre = await lireCadastre(g, o);
  return { ...g, avant, apres, distance, lidar, laser: laser / N, edition: K.memeEdition(avant, g, t, haute), topo, arbres, cadastre };
}
/** Où sont les arbres ; undefined si le service ne répond pas : la mesure se fait quand même, et la page dit qu'elle ne sait pas. Une hauteur qui manque par endroits : le moteur s'en charge. */
async function lireArbres(g, batiments, o) {
  const h = K.hauteurs(g.x0, g.y0, g.n, g.m); try { return K.masqueArbres(hauteurs(await prendre(h.url, { ...o, delai: 20000 }), h.nc * h.nl), g, h, batiments); } catch (e) { if (o.signal?.aborted) throw e; return undefined; }
}
/** Les parcelles autour du carré ; null si le service ne répond pas, ou si la liste est vide ou coupée : on ne sait plus à qui est le sol, donc rien n'est montré autour. */
async function lireCadastre(g, o) {
  try { const j = await lireJson(adresseObjets('cadastre', g), { ...o, delai: 20000 }); return cadastreEntier(j, CADASTRE.max) ? objets(j) : null; } catch (e) { if (o.signal?.aborted) throw e; return null; }
}
/** Les deux relevés seuls, sur une petite fenêtre : pour le profil d'une zone déjà mesurée. */
export async function lireHauteurs(g, o = {}) {
  const N = g.n * g.m, a = K.adresses(g.x0, g.y0, g.n, g.m), avant = hauteurs(await prendre(a.avant, o), N); return { ...g, avant, apres: hauteurs(await prendre(a.apres, o), N) };
}
