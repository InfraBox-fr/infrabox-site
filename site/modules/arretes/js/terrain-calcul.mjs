// Module « Arrêtés de voirie », écran « terrain » du téléphone (passe mobile, lot 2, 16/12/2026) : ce qui se calcule.
// Pur (aucun accès au DOM, au réseau ni au stockage) : la page (terrain.mjs) et les essais (outils/essais-arretes-terrain.mjs)
// l'emploient tels quels.
//
//  1. Distances : d'une position à la géométrie d'une voie (GeoJSON WGS84), en mètres ; voies à moins de 200 m ;
//     arrêtés qui portent sur ces voies, du plus proche au plus loin. La position est donnée par l'appelant et n'est
//     gardée nulle part ici.
//  2. Tri de la liste en fiches.
//  3. Période d'un arrêté (« du … au … », jours restants), filtres actifs.

// ---------------------------------------------------------------------------------------------------------------
// 1. Distances
// ---------------------------------------------------------------------------------------------------------------
export const RAYON_AUTOUR_M = 200;
const R_TERRE = 6371008.8;
const rad = x => x * Math.PI / 180;

// Projection plane locale autour de (lat0, lon0), en mètres : à l'échelle de quelques centaines de mètres, l'écart avec
// la distance sur la sphère est négligeable (moins de 0,1 % à 1 km).
function projeteur(lat0, lon0) {
  const ky = R_TERRE * Math.PI / 180, kx = ky * Math.cos(rad(lat0));
  return c => [(c[0] - lon0) * kx, (c[1] - lat0) * ky];
}
// Distance du point (0, 0) au segment [a, b] (coordonnées projetées).
function auSegment(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2)) : 0;
  return Math.hypot(a[0] + t * dx, a[1] + t * dy);
}
function aLaLigne(coords, proj) {
  const c = (coords || []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(proj);
  if (!c.length) return Infinity;
  if (c.length === 1) return Math.hypot(c[0][0], c[0][1]);
  let m = Infinity;
  for (let i = 1; i < c.length; i++) m = Math.min(m, auSegment(c[i - 1], c[i]));
  return m;
}
function aLaGeometrie(g, proj) {
  if (!g || typeof g !== 'object') return Infinity;
  switch (g.type) {
    case 'Point': return aLaLigne([g.coordinates], proj);
    case 'MultiPoint': return Math.min(Infinity, ...(g.coordinates || []).map(p => aLaLigne([p], proj)));
    case 'LineString': return aLaLigne(g.coordinates, proj);
    case 'MultiLineString': case 'Polygon': return Math.min(Infinity, ...(g.coordinates || []).map(l => aLaLigne(l, proj)));
    case 'MultiPolygon': return Math.min(Infinity, ...(g.coordinates || []).flat().map(l => aLaLigne(l, proj)));
    case 'GeometryCollection': return Math.min(Infinity, ...(g.geometries || []).map(x => aLaGeometrie(x, proj)));
    default: return Infinity;
  }
}
const positionValide = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// Distance en mètres de la position { lat, lon } à une géométrie GeoJSON ; Infinity si l'une manque.
export function distanceM(position, geom) {
  if (!positionValide(position)) return Infinity;
  return aLaGeometrie(geom, projeteur(position.lat, position.lon));
}

// Voies dont la géométrie passe à moins de `rayon` mètres : Map clé → distance (m), de la plus proche à la plus loin.
// voies : l'objet doc.voies (clé → { nom, geom, … }) ; cles : facultatif, les seules clés à considérer (voies affichées).
// Les voies sans géométrie (non placées) ne sont jamais retenues.
export function voiesProches(voies, position, rayon = RAYON_AUTOUR_M, cles = null) {
  const r = [];
  if (!positionValide(position) || !voies) return new Map();
  const proj = projeteur(position.lat, position.lon);
  for (const k of cles || Object.keys(voies)) {
    const g = voies[k]?.geom;
    if (!g) continue;
    const d = aLaGeometrie(g, proj);
    if (d <= rayon) r.push([k, d]);
  }
  r.sort((x, y) => x[1] - y[1] || String(x[0]).localeCompare(String(y[0])));
  return new Map(r);
}

// Arrêtés qui portent sur au moins une des voies proches : [{ a, distance, cle }] (cle = la voie la plus proche de
// l'arrêté), du plus proche au plus loin, puis du plus récent au plus ancien.
export function arretesAutour(arretes, distances) {
  const r = [];
  for (const a of arretes || []) {
    let best = null;
    for (const v of a.voies || []) {
      const d = distances.get(v.cle);
      if (d !== undefined && (!best || d < best.distance)) best = { cle: v.cle, distance: d };
    }
    if (best) r.push({ a, ...best });
  }
  return r.sort((x, y) => x.distance - y.distance || compareRecents(x.a, y.a));
}

// Distance lisible : « à 40 m », arrondie à 10 m (5 m sous 50 m) ; jamais plus précise que la position.
export function distanceLisible(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 10) return 'à moins de 10 m';
  const pas = m < 50 ? 5 : 10;
  return `à ${Math.round(m / pas) * pas} m`;
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Tri
// ---------------------------------------------------------------------------------------------------------------
export const TRIS = Object.freeze([
  { id: 'recents', libelle: 'Plus récents d’abord' },
  { id: 'anciens', libelle: 'Plus anciens d’abord' },
  { id: 'numero', libelle: 'N° d’arrêté' },
  { id: 'etat', libelle: 'Par état' },
  { id: 'signalements', libelle: 'Signalements d’abord' },
  { id: 'distance', libelle: 'Les plus proches d’abord', position: true },
]);
export const IDS_TRIS = Object.freeze(TRIS.map(t => t.id));
// Date de tri : date de l'acte, sinon date de publication, sinon début.
export const dateDe = a => a?.date || a?.date_publication || a?.debut || '';
const num = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
function compareRecents(a, b) {
  const x = dateDe(a), y = dateDe(b);
  if (x !== y) { if (!x) return 1; if (!y) return -1; return x < y ? 1 : -1; }   // sans date : en dernier
  return num.compare(String(b?.numero ?? ''), String(a?.numero ?? ''));
}
// Trie une COPIE de la liste. ctx : { rangEtat: { état → rang }, distances: Map id d'arrêté → mètres }.
// Un tri inconnu vaut « recents » ; « distance » sans distances aussi.
export function trier(liste, cle, ctx = {}) {
  const l = [...(liste || [])];
  const rang = a => ctx.rangEtat?.[a.etat] ?? 99;
  const dist = a => ctx.distances?.get(a.id) ?? Infinity;
  let f;
  switch (cle) {
    case 'anciens': f = (a, b) => { const x = dateDe(a), y = dateDe(b); if (x !== y) { if (!x) return 1; if (!y) return -1; return x < y ? -1 : 1; } return num.compare(String(a.numero ?? ''), String(b.numero ?? '')); }; break;
    case 'numero': f = (a, b) => num.compare(String(a.numero ?? ''), String(b.numero ?? '')) || compareRecents(a, b); break;
    case 'etat': f = (a, b) => rang(a) - rang(b) || compareRecents(a, b); break;
    case 'signalements': f = (a, b) => (b.nsig || 0) - (a.nsig || 0) || compareRecents(a, b); break;
    case 'distance': f = ctx.distances?.size ? (a, b) => dist(a) - dist(b) || compareRecents(a, b) : compareRecents; break;
    default: f = compareRecents;
  }
  return l.sort(f);
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Période, filtres
// ---------------------------------------------------------------------------------------------------------------
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const frDate = iso => String(iso).split('-').reverse().join('/');
export function joursEntre(de, a) {
  if (!ISO.test(de || '') || !ISO.test(a || '')) return null;
  return Math.round((Date.UTC(...a.split('-').map((x, i) => +x - (i === 1 ? 1 : 0))) - Date.UTC(...de.split('-').map((x, i) => +x - (i === 1 ? 1 : 0)))) / 86400000);
}
const jours = n => `${n} jour${n > 1 ? 's' : ''}`;
// { texte, reste } : « Du 02/12/2026 au 19/12/2026 », « encore 3 jours » ; null sans début ni fin lisibles.
// Le « reste » est un constat de calendrier sur les dates relevées, pas un état de l'acte.
export function periode(a, aujourdhui) {
  const d = ISO.test(a?.debut || '') ? a.debut : null, f = ISO.test(a?.fin || '') ? a.fin : null;
  if (!d && !f) return null;
  const texte = d && f ? (d === f ? `Le ${frDate(d)}` : `Du ${frDate(d)} au ${frDate(f)}`) : d ? `À partir du ${frDate(d)}` : `Jusqu’au ${frDate(f)}`;
  let reste = '';
  if (ISO.test(aujourdhui || '')) {
    if (d && aujourdhui < d) reste = `commence dans ${jours(joursEntre(aujourdhui, d))}`;
    else if (f && aujourdhui > f) reste = `date de fin dépassée depuis ${jours(joursEntre(f, aujourdhui))}`;
    else if (f) { const n = joursEntre(aujourdhui, f); reste = n === 0 ? 'dernier jour' : `encore ${jours(n)}`; }
  }
  return { texte, reste };
}
// Nombre de filtres actifs, pour la pastille du bouton « Filtres » : natures (si toutes ne sont pas cochées) + chaque
// filtre de la liste renseigné (les deux dates comptent pour un).
// `echus` : vue réseau, arrêtés échus montrés (ils sont masqués par défaut) : compte comme un filtre changé.
export function compterFiltres({ naturesReduites = false, etat = '', type = '', mesure = '', fiab = '', du = '', au = '', signal = '', texte = '', horsVoirie = false, echus = false, organisation = '' } = {}) {
  return [naturesReduites, etat, type, mesure, fiab, du || au, signal, String(texte).trim(), horsVoirie, echus, organisation].filter(Boolean).length;
}
