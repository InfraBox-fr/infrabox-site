// InfraCarto — mouvements de terrain : ce que les sources publiques disent d'un lieu. La règle, dans cet ordre : 1. déjà recensé ici ;
// 2. dans un plan de prévention ; 3. une source n'a pas répondu ; 4. rien de connu. Un zéro n'est écrit que si la source a répondu.
import * as K from './ecart.mjs';
import { WFS, lireJson } from './lecture.mjs';
import { dateSure } from './textes.mjs';
import { BRANCHE, avisFiche, fermeJusquAu, mouvements } from './georisques.mjs';

export const SOURCES = {
  recenses: 'mouvements de terrain recensés par le BRGM (copie publique de 2024)', montagne: 'événements de montagne de l’ONF (Alpes et Pyrénées)', plans: 'contours des plans de prévention (Géoportail de l’urbanisme)',
};
const B = 'https://services.arcgis.com/d3voDfTFbHOCRwVR/ArcGIS/rest/services/G%C3%A9orisques___Les_mouvements_de_terrain/FeatureServer/8/query';
const C = 'https://services1.arcgis.com/Y4HgaQpzkE7kenlE/arcgis/rest/services/bdrtm/FeatureServer/1/query';
const q = (base, o) => `${base}?${new URLSearchParams(o)}`, MARGE = 120;

/** Les trois adresses pour un carré ou une fenêtre { x0, y0, n, m } ; le plan se demande au point (latitude, puis longitude). */
export function adresses({ x0, y0, n, m }, [px, py] = [x0 + n / 2, y0 + m / 2]) {
  const e = [x0 - MARGE, y0 - MARGE, x0 + n + MARGE, y0 + m + MARGE], [lo, la] = K.versDegres(px, py), commun = { where: '1=1', geometryType: 'esriGeometryEnvelope', spatialRel: 'esriSpatialRelIntersects', outSR: '2154', f: 'json' };
  return {
    recenses: q(B, { ...commun, geometry: [...K.versDegres(e[0], e[1]), ...K.versDegres(e[2], e[3])].map((v) => v.toFixed(6)).join(), inSR: '4326', outFields: 'idMvt,libelleType,dateDebut,libellePrec' }),
    montagne: q(C, { ...commun, geometry: e.join(), inSR: '2154', outFields: 'ev_code,ev_pheno,jour_evt,mois_evt,an_evt,geometry' }),
    plans: q(WFS, { SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: 'wfs_sup:assiette_sup_s', COUNT: '20', OUTPUTFORMAT: 'application/json', PROPERTYNAME: 'nomsuplitt,fichier,typeass', CQL_FILTER: `suptype='pm1' AND INTERSECTS(the_geom,POINT(${la.toFixed(6)} ${lo.toFixed(6)}))` }),
  };
}
const PHENO = { G: 'glissement', P: 'chute de blocs' };
const lisArcgis = (j) => { if (!Array.isArray(j?.features)) throw new Error('réponse inattendue'); return j.features.filter((f) => f.geometry); };
/** Chaque source est lue à son format ; « rayon » : 25 m si le point est placé au mètre, 100 m s'il l'est à quelques dizaines de mètres, sinon il ne compte pas. */
export const LIRE = {
  recenses: (j) => lisArcgis(j).map(({ attributes: a, geometry: g }) => ({ type: String(a.libelleType || 'mouvement de terrain').toLowerCase(), date: a.dateDebut == null ? null : new Date(a.dateDebut).toISOString().slice(0, 10), source: 'BRGM', lieu: [g.x, g.y], rayon: /^M[eè]tre/.test(a.libellePrec || '') ? 25 : /^D[eé]cam/.test(a.libellePrec || '') ? 100 : 0 })),
  montagne: (j) => lisArcgis(j).filter((f) => PHENO[f.attributes.ev_pheno]).map(({ attributes: a, geometry: g }) => ({ type: PHENO[a.ev_pheno], date: [a.an_evt, a.mois_evt?.padStart(2, '0'), a.jour_evt?.padStart(2, '0')].filter(Boolean).join('-') || null, source: 'ONF', lieu: [g.x, g.y], rayon: a.geometry === 'P' ? 25 : 100 })),
  plans: (j) => { if (!Array.isArray(j?.features)) throw new Error('réponse inattendue'); return j.features.map((f) => ({ nom: f.properties.nomsuplitt || '', fichier: f.properties.fichier || '' })); },
};
/**
 * Interroge les trois sources, l'une après l'autre ; null pour celle qui n'a pas répondu. Les mouvements recensés sont lus d'abord à Géorisques
 * (r.direct), tout autour de la fenêtre ; fermé ou muet, la copie publique le remplace et r.avis le dit.
 */
export async function consulter(g, point, { branche = BRANCHE, jour, ...o } = {}) {
  const a = adresses(g, point), r = { date: new Date().toISOString().slice(0, 10) };
  if (branche) { try { if (fermeJusquAu(jour)) throw new Error('fermé'); r.recenses = await mouvements(K.versDegres(g.x0 + g.n / 2, g.y0 + g.m / 2), Math.hypot(g.n, g.m) / 2 + MARGE, K.versLambert, o); r.direct = true; } catch (e) { if (o.signal?.aborted) throw e; r.avis = avisFiche(jour); } }
  for (const k of Object.keys(SOURCES)) { if (r.direct && k === 'recenses') continue; try { r[k] = LIRE[k](await lireJson(a[k], { ...o, delai: 15000 })); } catch (e) { if (o.signal?.aborted) throw e; r[k] = null; } }
  return r;
}

/** Le nom d'une source, tel qu'elle a été lue cette fois. */
export const nomSource = (k, r) => (k === 'recenses' && r?.direct ? `mouvements de terrain recensés par le BRGM (Géorisques, ministère de la Transition écologique, lu le ${dateFr(r.date)})` : SOURCES[k]);

const SOL = /mouvement|glissement|mvt|\bppr?mt\b|cavit|effondrement|affaissement|[ée]boulement|blocs|argile|s[ée]cheresse|carri[eè]re/i, AUTRE = /inond|\bppri\b|crue|avalanche|incendie|feu|for[eê]t|submersion|littora|technolog|\bpprt\b/i;
/** De quoi parle un plan, d'après son nom : 'sol', 'autre' ou 'inconnu'. */
export const sujetDuPlan = (p) => { const t = `${p.nom} ${p.fichier}`.replace(/_/g, ' '); return SOL.test(t) ? 'sol' : AUTRE.test(t) ? 'autre' : 'inconnu'; };
const dateFr = (d) => String(d).split('-').reverse().join('/');
const entreDeux = (d, dates) => !!(dates && d && d >= dates.avant[0].slice(0, d.length) && d <= dates.apres[1].slice(0, d.length));
/** Ce que les réponses de « consulter » disent de ces zones : { pres : événements assez près, sol : plans qui parlent du sol, flou : un plan au sujet inconnu }. */
export function trouver(zones, r) {
  const l = [zones].flat(), loin = (e) => Math.min(...l.map((z) => K.distanceZone(z, { type: 'LineString', coordinates: [e.lieu, [e.lieu[0] + .01, e.lieu[1]]] })));
  const pres = [...(r.montagne || []), ...(r.recenses || [])].filter((e) => e.rayon && loin(e) <= e.rayon), plans = (r.plans || []).map((p) => ({ ...p, sujet: sujetDuPlan(p) })), sol = plans.filter((p) => p.sujet === 'sol');
  return { pres, sol: [...new Set(sol.map((p) => p.nom || p.fichier))], flou: plans.some((p) => p.sujet === 'inconnu') };
}
export const muettes = (r) => Object.keys(SOURCES).filter((k) => r[k] === null);
/** zones : une zone, ou toutes celles d'un même endroit. r : ce que rend « consulter ». dates : celles des deux relevés. Rend { cas: [1, 2, 3 ou 4], phrases, evenements, panne }. */
export const croiser = (zones, r, dates = null) => dire({ ...trouver(zones, r), panne: muettes(r), date: r.date }, dates);
/** Les phrases ; les mêmes servent pour une commune déjà mesurée (commune.mjs). */
export function dire({ pres = [], sol = [], flou = false, panne = [], date }, dates = null) {
  const cas = [], phrases = [], vus = new Set(), l = pres.map((e) => ({ ...e, entre: entreDeux(e.date, dates) })).sort((a, b) => b.entre - a.entre || (a.date || '').localeCompare(b.date || ''));
  for (const e of l) { const cle = `${e.type}${e.date}${e.quand || ''}`; if (vus.has(cle) || vus.size >= 3) continue; vus.add(cle); phrases.push(`Un mouvement de type « ${e.type} » a déjà été recensé ici (${e.date ? dateSure(e.date) : e.quand || 'date inconnue'}, ${e.source}).`); }
  if (l.length) cas.push(1);
  const entre = new Set(l.filter((e) => e.entre).map((e) => e.date)).size; if (entre) phrases.push(`${entre > 1 ? 'Des dates tombent' : 'Une date tombe'} entre les deux relevés : la mesure peut en garder la trace.`);
  if (sol.length) { cas.push(2); phrases.push(`Ce lieu est dans le périmètre de : ${sol.join(' ; ')}. Son règlement dit ce qui s’applique.`); }
  else if (flou) { cas.push(2); phrases.push('Un plan de prévention couvre ce lieu, mais les données en ligne ne disent pas pour quel risque. À vérifier en mairie.'); }
  if (panne.length) { if (!cas.length) cas.push(3); phrases.push(`Nous n’avons pas pu consulter : ${panne.map((k) => SOURCES[k]).join(', ')} (le ${dateFr(date)}).${cas[0] === 3 ? ' Nous ne pouvons pas dire si ce lieu est déjà connu.' : ''}`); }
  else if (!cas.length) { cas.push(4); phrases.push('Aucune des sources consultées ne parle de ce lieu. Cela ne veut pas dire qu’il est sûr : les inventaires sont incomplets.'); }
  return { cas, phrases, evenements: l, panne };
}
