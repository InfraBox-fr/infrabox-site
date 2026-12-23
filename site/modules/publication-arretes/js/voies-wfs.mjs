// Voies d'une commune lues dans la BD TOPO de l'IGN par le WFS de la Géoplateforme (23/12/2026), au format des fichiers
// donnees/voies-<insee>.json et avec les règles de outils/preparer_voies.py : tronçons nommés, carrossables (ni sentier,
// ni escalier, ni autoroute, ni « physiquement impossible »), non fictifs, non privés, dont le milieu est dans la
// commune (contour de geo.api.gouv.fr) ; géométrie à 5 décimales simplifiée à environ 1 m.
// Pagination de js/deviation-etat.mjs et de aot/js/carte-donnees.mjs : pages triées, les suivantes deux par deux.
// Pur à l'injection de la lecture près : lire(url, signal) → GeoJSON. Seuls partent le code INSEE et l'emprise.
import { cleVoie } from './regles.mjs';
import { WFS } from './deviation-etat.mjs';

export const PAGE = 5000;
// Au-delà, la page ne charge pas les voies (elle deviendrait lente). Marseille, la plus chargée des communes mesurées le
// 23/12/2026, tient en 15 s et 80 Mo (LISEZ-MOI) : la borne garde la page d’une réponse démesurée.
export const MAX_TRONCONS = 45000;
const PROPS = 'geometrie,cleabs,nature,fictif,prive,acces_vehicule_leger,sens_de_circulation,nom_voie_ban_gauche,nom_voie_ban_droite,nom_collaboratif_gauche,nom_collaboratif_droite,cpx_numero,cpx_classement_administratif,urbain';

export class TropGrande extends Error {}

export const polygonesDe = g => (g?.type === 'MultiPolygon' ? g.coordinates : g?.type === 'Polygon' ? [g.coordinates] : []);
export function empriseDe(polygones) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polygones) for (const [x, y] of p[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b.every(Number.isFinite) ? b : null;
}
// Paris, Lyon et Marseille : les tronçons portent le code de l'arrondissement.
const ARRONDISSEMENTS = { 75056: '751', 69123: '6938', 13055: '132' };
const dansLaCommune = insee => { const a = ARRONDISSEMENTS[insee], x = c => (a ? `${c} LIKE '${a}%'` : `${c}='${insee}'`); return `(${x('insee_commune_gauche')} OR ${x('insee_commune_droite')})`; };
// L'emprise d'abord (indexée), le code INSEE ensuite : par le code seul, le service met une vingtaine de secondes.
export function adresseVoies(insee, b, { start = 0, count = PAGE } = {}) {
  if (!/^\d[\dAB]\d{3}$/.test(insee) || !b?.every(Number.isFinite)) throw new Error('commune ou emprise illisible');
  const q = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:4326',
    TYPENAMES: 'BDTOPO_V3:troncon_de_route', COUNT: String(count), SORTBY: 'cleabs', PROPERTYNAME: PROPS,
    CQL_FILTER: `BBOX(geometrie,${b.map(x => x.toFixed(5)).join(',')},'EPSG:4326') AND ${dansLaCommune(insee)} AND (nom_voie_ban_gauche IS NOT NULL OR nom_collaboratif_gauche IS NOT NULL)` });
  if (start) q.set('STARTINDEX', String(start));
  return `${WFS}?${q}`;
}

function dansAnneau(x, y, a) {
  let dedans = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    const [xi, yi] = a[i], [xj, yj] = a[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
export const dansContour = (x, y, polygones) => polygones.some(p => dansAnneau(x, y, p[0]) && !p.slice(1).some(t => dansAnneau(x, y, t)));

// Douglas-Peucker en mètres (approximation locale), extrémités gardées.
export function simplifierMetres(pts, tol = 1) {
  if (pts.length < 3) return pts;
  const kx = 111320 * Math.cos(pts[0][1] * Math.PI / 180), ky = 110540;
  const dist = (p, a, b) => {
    const ax = a[0] * kx, ay = a[1] * ky, dx = b[0] * kx - ax, dy = b[1] * ky - ay, px = p[0] * kx, py = p[1] * ky;
    if (!dx && !dy) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };
  const garder = pts.map((_, i) => i === 0 || i === pts.length - 1), pile = [[0, pts.length - 1]];
  while (pile.length) {
    const [i, j] = pile.pop();
    let dmax = 0, k = -1;
    for (let m = i + 1; m < j; m++) { const d = dist(pts[m], pts[i], pts[j]); if (d > dmax) { dmax = d; k = m; } }
    if (k > 0 && dmax > tol) { garder[k] = true; pile.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => garder[i]);
}

const EXCLUS = new Set(['Sentier', 'Escalier', 'Type autoroutier']);
const SENS = { 'Double sens': 'double', 'Sens direct': 'direct', 'Sens inverse': 'inverse' };
const majuscules = s => s === s.toUpperCase() && s !== s.toLowerCase();

// Assembleur : ajouter(features) autant de fois que de pages, puis document(). releve : pour relier les voies citées.
export function assembleur(polygones, releve = null) {
  const voies = new Map(), troncons = {};
  const alias = new Map();
  for (const [k, v] of Object.entries(releve?.voies || {})) if (v?.rattachement === 'BD TOPO') {
    const c = cleVoie(v.nom);
    if (!alias.has(c)) alias.set(c, new Set());
    alias.get(c).add(k);
  }
  function ajouter(features) {
    for (const f of features || []) {
      const p = f?.properties, g = f?.geometry;
      if (!p || g?.type !== 'LineString' || p.fictif || p.prive || EXCLUS.has(p.nature) || p.acces_vehicule_leger === 'Physiquement impossible') continue;
      let nom = String(p.nom_voie_ban_gauche || p.nom_collaboratif_gauche || '').slice(0, 200);
      if (nom === nom.toLowerCase()) nom = nom.toUpperCase();  // « rue gambetta » : mis en forme par la page, comme les noms en capitales
      const k = nom && cleVoie(nom);
      if (!k || k === '__proto__') continue;
      let pts = g.coordinates.map(([x, y]) => [Number(Number(x).toFixed(5)), Number(Number(y).toFixed(5))]);
      if (pts.length < 2 || !pts.every(q => q.every(Number.isFinite))) continue;
      const m = pts[Math.floor(pts.length / 2)];
      if (!dansContour(m[0], m[1], polygones)) continue;
      const id = String(p.cleabs || '').replace('TRONROUT', '') || `t${Object.keys(troncons).length}`;
      if (Object.hasOwn(troncons, id)) continue;
      pts = simplifierMetres(pts);
      pts = pts.filter((q, i) => !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);
      if (pts.length < 2) continue;
      troncons[id] = { v: k, s: SENS[p.sens_de_circulation] || 'inconnu', c: pts };
      if (!voies.has(k)) voies.set(k, { nom, classement: new Map(), urbain: 0, n: 0, numero: null, troncons: [], alias: new Set() });
      const e = voies.get(k);
      if (majuscules(e.nom) && !majuscules(nom)) e.nom = nom;
      const cl = p.cpx_classement_administratif || 'Sans objet';
      e.classement.set(cl, (e.classement.get(cl) || 0) + 1);
      e.urbain += p.urbain ? 1 : 0; e.n++;
      if (p.cpx_numero && !e.numero) e.numero = String(p.cpx_numero).slice(0, 20);
      e.troncons.push(id);
      if (alias.size) {
        const autres = [p.nom_collaboratif_gauche, p.nom_collaboratif_droite, p.nom_voie_ban_gauche, p.nom_voie_ban_droite];
        const r = /^([DN])(\d+\w?)$/.exec(p.cpx_numero || '');
        if (r) autres.push(`${r[1] === 'D' ? 'RD' : 'RN'} ${r[2]}`);
        for (const n of autres) for (const kr of (n && alias.get(cleVoie(n))) || []) e.alias.add(kr);
      }
    }
  }
  function document(commune, collecte = '') {
    const sortie = {};
    for (const k of [...voies.keys()].sort()) {
      const e = voies.get(k);
      sortie[k] = { nom: e.nom, classement: [...e.classement].reduce((a, b) => (b[1] > a[1] ? b : a))[0], urbain: Math.round(e.urbain / e.n * 100) / 100, troncons: e.troncons,
        ...(e.numero ? { numero: e.numero } : {}), ...(e.alias.size ? { cles_releve: [...e.alias].sort() } : {}) };
    }
    return { format: 'infrabox-voies/0.1 (provisoire, maquette)', commune: { insee: commune.insee, nom: commune.nom },
      source: { nom: 'BD TOPO (IGN), tronçons de route', licence: 'Licence Ouverte 2.0', mention: '© IGN — BD TOPO, Licence Ouverte 2.0', collecte, note: 'Lu par la page dans le WFS de la Géoplateforme.' },
      voies: sortie, troncons };
  }
  return { ajouter, document, nombre: () => Object.keys(troncons).length };
}

/**
 * Toutes les voies d'une commune. lire(url, signal) → GeoJSON ; contour : géométrie GeoJSON ;
 * avancement({ recus, total }) à chaque page ; ceder() : rend la main au navigateur entre deux pages.
 */
export async function chargerVoiesCommune(commune, contour, { lire, releve = null, signal, avancement = () => {}, ceder = () => Promise.resolve(), max = MAX_TRONCONS, collecte = '' }) {
  const polygones = polygonesDe(contour), b = empriseDe(polygones);
  if (!b) throw new Error('contour de la commune illisible');
  const premiere = await lire(adresseVoies(commune.insee, b), signal);
  const annonce = Number(premiere?.numberMatched), total = Number.isFinite(annonce) ? annonce : premiere.features.length;
  if (total > max) throw new TropGrande(`${total} tronçons de voie`);
  const A = assembleur(polygones, releve);
  let recus = premiere.features.length;
  A.ajouter(premiere.features);
  avancement({ recus, total });
  const debuts = [];
  for (let s = PAGE; s < total; s += PAGE) debuts.push(s);
  let k = 0;
  // les pages se rangent dans l'ordre de leur demande : le résultat ne dépend pas de l'ordre des réponses
  const pages = new Array(debuts.length);
  await Promise.all([0, 1].map(async () => {
    while (k < debuts.length) {
      const i = k++;
      const d = await lire(adresseVoies(commune.insee, b, { start: debuts[i] }), signal);
      pages[i] = d.features; recus += d.features.length;
      avancement({ recus: Math.min(recus, total), total });
    }
  }));
  for (const p of pages) { await ceder(); A.ajouter(p); }
  // Réponse tronquée : des voies manqueraient sans qu'on le sache.
  if (recus < total) throw new Error(`réponse incomplète (${recus} tronçons sur ${total})`);
  if (!A.nombre()) throw new Error('aucune voie nommée trouvée pour cette commune');
  return A.document(commune, collecte);
}
