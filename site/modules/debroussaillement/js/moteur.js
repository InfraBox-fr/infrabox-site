// Moteur de calcul des obligations de débroussaillement le long des voies.
// Pur calcul : ni réseau ni page. Il tourne dans le Web Worker du navigateur et sous node (banc d'essai).
// Géométrie : GEOS compilé en WebAssembly (geos-wasm), en Lambert-93 (EPSG:2154), projection par proj4.
//
// Règles appliquées : CADRE-JURIDIQUE.md, § 7 (R1 à R17), avec les approximations dites dans LISEZ-MOI.md.

import { geojsonToGeosGeom, geosGeomToGeojson } from '../lib/geos-wasm/geos.helpers.esm.js';

export const DEF_L93 = '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 '
  + '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';

export const CATEGORIES = ['autoroute', 'nationale', 'departementale', 'communale', 'chemin_rural', 'voie_ferree',
  'piste_dfci', 'autre'];

export const LIBELLES_CATEGORIES = {
  autoroute: 'Autoroutes',
  nationale: 'Routes nationales',
  departementale: 'Routes départementales',
  communale: 'Voies communales (revêtues, sans classement : déduites)',
  chemin_rural: 'Chemins ruraux (chemins et routes empierrées : déduits)',
  voie_ferree: 'Voies ferrées',
  piste_dfci: 'Pistes DFCI',
  autre: 'Voies privées présumées et autres voies',
};

export const RESPONSABLES = {
  commune: 'Commune (ou intercommunalité)',
  departement: 'Département',
  etat: 'État (DIR)',
  concessionnaire: "Société concessionnaire d'autoroute",
  sncf: 'SNCF Réseau',
  dfci: 'Gestionnaire DFCI (à préciser)',
  proprietaire: 'Propriétaire de la parcelle (lui-même tenu)',
  tiers: 'Propriétaire voisin (rayon de ses constructions)',
  prive_voie: 'Propriétaire de la voie privée (présumé)',
  a_identifier: 'Domaine public non cadastré à identifier',
};
export const RESPONSABLES_PUBLICS_VOIE = ['commune', 'departement', 'etat', 'concessionnaire', 'sncf', 'dfci'];
export const RESPONSABLES_PRIVES = ['proprietaire', 'tiers', 'prive_voie'];

// Largeur de chaussée par défaut, par nature BD TOPO, quand le champ est vide (DONNEES.md, § 2).
export const CHAUSSEE_DEFAUT = {
  'Type autoroutier': 7, 'Bretelle': 4, 'Route à 2 chaussées': 12, 'Route à 1 chaussée': 5,
  'Rond-point': 6, 'Route empierrée': 3, 'Chemin': 2.5,
};
const NATURES_REVETUES = ['Type autoroutier', 'Bretelle', 'Route à 2 chaussées', 'Route à 1 chaussée', 'Rond-point'];
const NATURES_CHEMINS = ['Route empierrée', 'Chemin'];
const FER_EXCLUS = ['Tramway', 'Métro', 'Funiculaire ou crémaillère', 'Transport urbain'];
const PRIORITE = { autoroute: 0, nationale: 1, departementale: 2, voie_ferree: 3, piste_dfci: 4, communale: 5,
  chemin_rural: 6, autre: 7 };
export const PLAFOND_LEGAL_M = 20; // L134-10 : jamais plus de 20 m de part et d'autre de l'emprise
const TUILE = 500;            // tuiles de calcul de 500 m
const PAS_GRILLE = 2;         // grille de partage « au plus proche » : 2 m
const SEUIL_TROU_M2 = 100;    // trou du cadastre en deçà duquel on ne parle pas de « domaine à identifier »
const SEUIL_M2 = 0.01;

export const PARAMS_DEFAUT = {
  largeurs: { autoroute: null, nationale: null, departementale: null, communale: null, chemin_rural: null,
    voie_ferree: null, piste_dfci: null, autre: null },
  rayonConstructions: 50,
  chemins: 'libres',             // 'aucun' | 'libres' | 'tous'
  dfci: true,
  fer: true,
  voiesDansParcellePrivees: true,
  accotement: 0,
  chaussee: { ...CHAUSSEE_DEFAUT },
  sourceConstructions: 'auto',   // 'auto' | 'batiments'
  sourceZonage: 'auto',          // 'auto' | 'reconstruit'
  seuilMassifHa: 0.5,
  geometries: true,              // produire les géométries (carte, exports)
  statsHorsZonage: false,        // statistique des bandes avant zonage (banc d'essai)
};

// ---------------------------------------------------------------------------------------------------------------
// Outils GEOS
// ---------------------------------------------------------------------------------------------------------------
function outilsGeos(geos) {
  const M = geos.Module;
  const pD = M._malloc(8);
  const erreurs = { n: 0 };
  const vide = g => !g || geos.GEOSisEmpty(g) === 1;
  const aire = g => { if (!g) return 0; geos.GEOSArea(g, pD); return M.getValue(pD, 'double'); };
  const longueur = g => { if (!g) return 0; geos.GEOSLength(g, pD); return M.getValue(pD, 'double'); };
  const detruire = (...gs) => { for (const g of gs) if (g) geos.GEOSGeom_destroy(g); };
  const videPoly = () => geos.GEOSGeom_createEmptyPolygon();
  const clone = g => geos.GEOSGeom_clone(g);
  const depuis = gj => geojsonToGeosGeom(gj, geos);
  const versGJ = g => (vide(g) ? null : geosGeomToGeojson(g, geos));
  const valide = g => {
    if (!g || geos.GEOSisValid(g) === 1) return g;
    const v = geos.GEOSMakeValid(g);
    if (!v) return g;
    geos.GEOSGeom_destroy(g);
    return v;
  };
  // Les collections prennent possession des géométries qu'on leur donne.
  const collection = ptrs => {
    const arr = M._malloc(4 * ptrs.length);
    ptrs.forEach((p, i) => M.setValue(arr + 4 * i, p, 'i32'));
    const c = geos.GEOSGeom_createCollection(7, arr, ptrs.length);
    M._free(arr);
    return c;
  };
  // Union : consomme les géométries, sauf si garder = true.
  const unir = (ptrs, garder = false) => {
    const l = ptrs.filter(Boolean);
    if (!l.length) return videPoly();
    if (l.length === 1) return garder ? clone(l[0]) : l[0];
    const c = collection(garder ? l.map(clone) : l);
    let u = geos.GEOSUnaryUnion(c);
    if (!u) u = geos.GEOSUnaryUnionPrec(c, 0.001);
    geos.GEOSGeom_destroy(c);
    if (!u) { erreurs.n++; return videPoly(); }
    return u;
  };
  const op = (f, fPrec) => (a, b) => {
    if (!a || !b) return videPoly();
    let r = f(a, b);
    if (!r) r = fPrec(a, b, 0.001);
    if (!r) { erreurs.n++; return videPoly(); }
    return r;
  };
  const inter = op(geos.GEOSIntersection, geos.GEOSIntersectionPrec);
  const diff = op(geos.GEOSDifference, geos.GEOSDifferencePrec);
  const tampon = (g, d) => geos.GEOSBuffer(g, d, 4);
  const rect = (x0, y0, x1, y1) => depuis({ type: 'Polygon',
    coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
  const env = g => {
    geos.GEOSGeom_getXMin(g, pD); const x0 = M.getValue(pD, 'double');
    geos.GEOSGeom_getYMin(g, pD); const y0 = M.getValue(pD, 'double');
    geos.GEOSGeom_getXMax(g, pD); const x1 = M.getValue(pD, 'double');
    geos.GEOSGeom_getYMax(g, pD); const y1 = M.getValue(pD, 'double');
    return [x0, y0, x1, y1];
  };
  const intersecte = (a, b) => geos.GEOSIntersects(a, b) === 1;
  const parties = g => {
    const n = geos.GEOSGetNumGeometries(g);
    const l = [];
    for (let i = 0; i < n; i++) l.push(geos.GEOSGetGeometryN(g, i));
    return l;
  };
  const pointInterieur = g => {
    const p = geos.GEOSPointOnSurface(g);
    geos.GEOSGeomGetX(p, pD); const x = M.getValue(pD, 'double');
    geos.GEOSGeomGetY(p, pD); const y = M.getValue(pD, 'double');
    return { p, x, y };
  };
  const point = (x, y) => geos.GEOSGeom_createPointFromXY(x, y);
  const xy = pt => {
    geos.GEOSGeomGetX(pt, pD); const x = M.getValue(pD, 'double');
    geos.GEOSGeomGetY(pt, pD); const y = M.getValue(pD, 'double');
    return { x, y };
  };
  return { geos, vide, aire, longueur, detruire, videPoly, clone, depuis, versGJ, valide, unir, inter, diff, tampon,
    rect, env, intersecte, parties, pointInterieur, point, erreurs, xy };
}

const recouvre = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const elargir = (e, d) => [e[0] - d, e[1] - d, e[2] + d, e[3] + d];

// Polygones d'un GeoJSON quelconque (on écarte les points et lignes résiduels des découpes).
function polygonesDe(gj) {
  if (!gj) return [];
  if (gj.type === 'Polygon') return [gj.coordinates];
  if (gj.type === 'MultiPolygon') return gj.coordinates;
  if (gj.type === 'GeometryCollection') return gj.geometries.flatMap(polygonesDe);
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Index de segments (distance au plus proche, en JavaScript pur, pour la grille de partage)
// ---------------------------------------------------------------------------------------------------------------
class IndexSegments {
  constructor(taille = 32) { this.t = taille; this.parCle = new Map(); }
  ajouter(cle, coords, demi) {
    let cases = this.parCle.get(cle);
    if (!cases) this.parCle.set(cle, cases = new Map());
    for (let i = 0; i < coords.length - 1; i++) {
      const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
      const s = [x1, y1, x2, y2, demi];
      const i0 = Math.floor(Math.min(x1, x2) / this.t), i1 = Math.floor(Math.max(x1, x2) / this.t);
      const j0 = Math.floor(Math.min(y1, y2) / this.t), j1 = Math.floor(Math.max(y1, y2) / this.t);
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
        const k = a * 1e6 + b;
        let l = cases.get(k); if (!l) cases.set(k, l = []); l.push(s);
      }
    }
  }
  // Distance du point au bord de chaussée le plus proche (axe moins demi-largeur) de la voie « cle ».
  distance(x, y, cle, rayon = 64) {
    const cases = this.parCle.get(cle);
    if (!cases) return Infinity;
    const r = Math.ceil(rayon / this.t), i = Math.floor(x / this.t), j = Math.floor(y / this.t);
    let best = Infinity;
    for (let a = i - r; a <= i + r; a++) for (let b = j - r; b <= j + r; b++) {
      const l = cases.get(a * 1e6 + b);
      if (!l) continue;
      for (const s of l) {
        const d = distSeg(x, y, s[0], s[1], s[2], s[3]) - s[4];
        if (d < best) best = d;
      }
    }
    return Math.max(0, best);
  }
}

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = x1 + t * dx - px, ey = y1 + t * dy - py;
  return Math.sqrt(ex * ex + ey * ey);
}

// Distance d'un point à un ensemble de polygones (0 dedans).
function distPolygones(x, y, polys) {
  let best = Infinity;
  for (const poly of polys) {
    let dedans = false;
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
        const d = distSeg(x, y, xi, yi, xj, yj);
        if (d < best) best = d;
      }
    }
    if (dedans) return 0;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Classement d'un tronçon de route : catégorie de l'arrêté et gestionnaire présumé
// ---------------------------------------------------------------------------------------------------------------
export function classerRoute(p, params, nomCommune) {
  if (p.etat_de_l_objet !== 'En service' || p.fictif === true) return null;
  if (p.position_par_rapport_au_sol === '-1') return null; // tunnels
  const n = p.nature;
  if (!NATURES_REVETUES.includes(n) && !NATURES_CHEMINS.includes(n)) return null; // sentiers, escaliers, bacs…
  const cl = p.cpx_classement_administratif || '';
  const g = (p.cpx_gestionnaire || '').trim();
  const estEtat = /\bDIR\b|DIR[A-Z]|[ÉE]tat|Direction interd/i.test(g);
  const estEpci = /M[ée]tropole|Communaut|Agglom|Territoire/i.test(g);
  if (/Autoroute/.test(cl) || (n === 'Type autoroutier' && !/D[ée]partementale|Nationale/.test(cl))) {
    if (estEtat || (!g && p.acces_vehicule_leger !== 'À péage')) return { cat: 'autoroute', resp: 'etat', gest: g || 'État (DIR)' };
    return { cat: 'autoroute', resp: 'concessionnaire', gest: g || 'Concessionnaire non renseigné' };
  }
  if (/Nationale/.test(cl)) {
    if (!g || estEtat) return { cat: 'nationale', resp: 'etat', gest: g || 'État (DIR)' };
    if (estEpci) return { cat: 'nationale', resp: 'commune', gest: g };
    return { cat: 'nationale', resp: 'departement', gest: g };
  }
  if (/D[ée]partementale/.test(cl)) {
    if (estEpci) return { cat: 'departementale', resp: 'commune', gest: g };
    return { cat: 'departementale', resp: 'departement', gest: g || 'Département' };
  }
  if (/DFCI/.test(cl) || p.piste_dfci === true) {
    if (!params.dfci) return null;
    return { cat: 'piste_dfci', resp: 'dfci', gest: g || 'Gestionnaire DFCI non renseigné' };
  }
  if (p.acces_vehicule_leger === 'Restreint aux ayants droit') {
    return { cat: 'autre', resp: 'prive_voie', gest: 'Voies privées (accès restreint aux ayants droit)' };
  }
  if (NATURES_REVETUES.includes(n)) return { cat: 'communale', resp: 'commune', gest: nomCommune };
  if (params.chemins === 'aucun') return null;
  if (params.chemins === 'libres' && p.acces_vehicule_leger !== 'Libre') return null;
  return { cat: 'chemin_rural', resp: 'commune', gest: nomCommune };
}

// ---------------------------------------------------------------------------------------------------------------
// Le calcul
// ---------------------------------------------------------------------------------------------------------------
export async function calculer({ geos, proj4, donnees, params: p0, commune, progres = () => {} }) {
  const params = { ...PARAMS_DEFAUT, ...p0, chaussee: { ...CHAUSSEE_DEFAUT, ...(p0?.chaussee || {}) } };
  const G = outilsGeos(geos);
  const { vide, aire, detruire, unir, inter, diff, tampon, rect, env, intersecte } = G;
  const T0 = Date.now();
  const temps = {};
  let tEt = T0;
  const top = nom => { const t = Date.now(); temps[nom] = t - tEt; tEt = t; };
  const avert = [...(donnees.avertissements || [])];
  const pause = () => new Promise(r => setTimeout(r, 0));

  proj4.defs('EPSG:2154', DEF_L93);
  const P = proj4('EPSG:4326', 'EPSG:2154');
  const projeter = c => (typeof c[0] === 'number' ? P.forward([c[0], c[1]]) : c.map(projeter));
  const deprojeter = c => (typeof c[0] === 'number'
    ? P.inverse([c[0], c[1]]).map(v => Math.round(v * 1e7) / 1e7) : c.map(deprojeter));
  const geomL93 = gj => ({ type: gj.type, coordinates: projeter(gj.coordinates) });

  // --- La commune ------------------------------------------------------------------------------------------
  progres({ etape: 'preparation', pct: 0, message: 'Projection en Lambert-93' });
  const C = G.valide(G.depuis(geomL93(donnees.commune.geometry)));
  const envC = env(C);
  const surfaceCommune = aire(C);
  const x0 = Math.floor(envC[0] / TUILE) * TUILE, y0 = Math.floor(envC[1] / TUILE) * TUILE;
  const nx = Math.ceil((envC[2] - x0) / TUILE), ny = Math.ceil((envC[3] - y0) / TUILE);
  const idTuile = (i, j) => j * nx + i;
  const rectTuile = t => { const i = t % nx, j = Math.floor(t / nx); return [x0 + i * TUILE, y0 + j * TUILE, x0 + (i + 1) * TUILE, y0 + (j + 1) * TUILE]; };
  const tuilesDe = e => {
    const l = [];
    const i0 = Math.max(0, Math.floor((e[0] - x0) / TUILE)), i1 = Math.min(nx - 1, Math.floor((e[2] - x0) / TUILE));
    const j0 = Math.max(0, Math.floor((e[1] - y0) / TUILE)), j1 = Math.min(ny - 1, Math.floor((e[3] - y0) / TUILE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) l.push(idTuile(i, j));
    return l;
  };
  // Découpe récursive d'une grande géométrie en tuiles (coût en n log n, et non n × nombre de tuiles).
  const tuiler = geom => {
    const res = new Map();
    const rec = (g, i0, i1, j0, j1, possede) => {
      if (vide(g)) { if (possede) detruire(g); return; }
      if (i1 - i0 === 1 && j1 - j0 === 1) { res.set(idTuile(i0, j0), possede ? g : G.clone(g)); return; }
      const moities = [];
      if (i1 - i0 >= j1 - j0) { const m = (i0 + i1) >> 1; moities.push([i0, m, j0, j1], [m, i1, j0, j1]); } else { const m = (j0 + j1) >> 1; moities.push([i0, i1, j0, m], [i0, i1, m, j1]); }
      for (const [a, b, c, d] of moities) {
        const r = rect(x0 + a * TUILE, y0 + c * TUILE, x0 + b * TUILE, y0 + d * TUILE);
        const s = inter(g, r);
        detruire(r);
        rec(s, a, b, c, d, true);
      }
      if (possede) detruire(g);
    };
    rec(geom, 0, nx, 0, ny, false);
    return res;
  };
  top('commune');

  // --- R2-R3 : la zone soumise Z ---------------------------------------------------------------------------
  progres({ etape: 'preparation', pct: 10, message: 'Zone soumise (zonage des OLD) découpée sur la commune' });
  let sourceZonage = 'national';
  let Z;
  const envMarge = elargir(envC, 50);
  if (donnees.zonage && donnees.zonage.length) {
    // Piège : le zonage 2 d'un département peut être un seul polygone géant : on le découpe d'abord
    // sur l'emprise de la commune (GEOSClipByRect), puis on le recoupe avec le contour.
    const morceaux = [];
    for (const f of donnees.zonage) {
      if (f.properties && f.properties.zonage !== undefined && Number(f.properties.zonage) !== 2) continue;
      if (!f.geometry) continue;
      const g = G.depuis(geomL93(f.geometry));
      let c = geos.GEOSClipByRect(g, ...envMarge);
      detruire(g);
      if (!c || vide(c)) { detruire(c); continue; }
      morceaux.push(G.valide(c));
    }
    Z = unir(morceaux);
  } else if (donnees.foret && donnees.foret.length) {
    // Reconstruction (dernier recours) : formations de la BD Forêt v2, massifs au-dessus du seuil, + 200 m.
    sourceZonage = 'reconstruit';
    const formations = donnees.foret.filter(f => f.geometry).map(f => G.valide(G.depuis(geomL93(f.geometry))));
    const M = unir(formations);
    const gardes = G.parties(M).filter(m => aire(m) >= params.seuilMassifHa * 1e4).map(G.clone);
    detruire(M);
    const Mf = unir(gardes);
    Z = tampon(Mf, 200);
    detruire(Mf);
    avert.push(`Zonage RECONSTRUIT à partir de la BD Forêt v2 (massifs de ${params.seuilMassifHa} ha et plus, `
      + "+ 200 m) : c'est une estimation, pas le zonage de l'arrêté. Landes, maquis et garrigues hors BD Forêt "
      + 'sont manqués ; les massifs coupés par le bord de l’emprise sont sous-estimés.');
  } else {
    Z = G.videPoly();
    if (donnees.zonageCouvert === false) {
      sourceZonage = 'absent';
      avert.push("Le département n'est pas dans le zonage national des OLD de l'IGN et aucune donnée de "
        + 'reconstruction n’a été reçue.');
    } else sourceZonage = 'national';
  }
  const CZ = inter(C, Z);
  detruire(Z);
  const zonageHa = aire(CZ) / 1e4;
  top('zonage');
  if (zonageHa < 0.01) {
    return resultatVide({ commune, surfaceCommune, sourceZonage, avert, temps, T0,
      message: sourceZonage === 'absent'
        ? "Pas de zonage des OLD disponible pour ce département : le calcul ne peut pas situer les bois et forêts."
        : "Aucune surface de la commune n'est dans le zonage des OLD (bois et forêts et 200 m autour) : "
          + 'pas de bande de débroussaillement le long des voies.' });
  }
  const tCZ = tuiler(CZ);
  const tC = tuiler(C);
  await pause();

  // --- Les parcelles -----------------------------------------------------------------------------------------
  progres({ etape: 'preparation', pct: 25, message: 'Parcelles cadastrales' });
  const parcelles = [];
  const parcelleParIdu = new Map();
  const parcellesParTuile = new Map();
  for (const f of donnees.parcelles || []) {
    if (!f.geometry) continue;
    const pr = f.properties || {};
    const gjL = geomL93(f.geometry);
    const g = G.valide(G.depuis(gjL));
    const e = env(g);
    const idu = pr.idu || pr.id;
    const enr = { idu, section: pr.section, numero: pr.numero, contenance: pr.contenance, g, e,
      polys: polygonesDe(gjL), wgs: f.geometry, zoneU: false };
    parcelles.push(enr);
    parcelleParIdu.set(idu, enr);
    for (const t of tuilesDe(e)) { let l = parcellesParTuile.get(t); if (!l) parcellesParTuile.set(t, l = []); l.push(enr); }
  }
  const Ptout = unir(parcelles.map(x => x.g), true);
  top('parcelles');
  await pause();

  // Le point est-il dans une parcelle ? (déduction « voie dans une parcelle = voie privée »)
  const dansParcelle = (x, y) => {
    const t = idTuile(Math.floor((x - x0) / TUILE), Math.floor((y - y0) / TUILE));
    const l = parcellesParTuile.get(t);
    if (!l) return null;
    let res = null;
    const pt = G.point(x, y);
    for (const pa of l) {
      if (x < pa.e[0] || x > pa.e[2] || y < pa.e[1] || y > pa.e[3]) continue;
      if (geos.GEOSIntersects(pa.g, pt) === 1) { res = pa; break; }
    }
    detruire(pt);
    return res;
  };

  // --- Zones U du PLU (R8) -----------------------------------------------------------------------------------
  let sourcePlu = 'gpu';
  if (donnees.plu && donnees.plu.ok) {
    const zonesU = donnees.plu.features.filter(f => f.properties && f.properties.typezone === 'U' && f.geometry)
      .map(f => G.valide(G.depuis(geomL93(f.geometry))));
    if (zonesU.length) {
      const U = unir(zonesU);
      const prepU = geos.GEOSPrepare(U);
      for (const pa of parcelles) {
        const { p, } = G.pointInterieur(pa.g);
        pa.zoneU = geos.GEOSPreparedContains(prepU, p) === 1;
        detruire(p);
      }
      geos.GEOSPreparedGeom_destroy(prepU);
      detruire(U);
    } else if (!donnees.plu.features.length) {
      sourcePlu = 'aucun document';
      avert.push("Aucun zonage de PLU publié sur le Géoportail de l'urbanisme pour cette commune "
        + '(RNU, carte communale ou PLU non versé) : la règle de la zone U (L134-6 3°) n’est pas appliquée.');
    }
  } else {
    sourcePlu = 'indisponible';
  }
  top('plu');

  // --- Les voies ---------------------------------------------------------------------------------------------
  progres({ etape: 'preparation', pct: 40, message: 'Classement des voies' });
  const nomCommune = commune?.nom || 'Commune';
  const troncons = [];
  const ignores = {};        // km écartés faute de largeur, par catégorie
  const kmCat = {}, kmSansLargeur = {}, kmNature = {};
  const idx = new IndexSegments();
  const prepC = geos.GEOSPrepare(C);
  const longueurDansCommune = gl => {
    if (geos.GEOSPreparedContains(prepC, gl) === 1) return G.longueur(gl);
    if (geos.GEOSPreparedIntersects(prepC, gl) !== 1) return 0;
    const i = inter(gl, C); const l = G.longueur(i); detruire(i); return l;
  };
  const lignes = gj => (gj.type === 'LineString' ? [gj.coordinates] : gj.type === 'MultiLineString' ? gj.coordinates : []);
  const cles = new Map();          // clé -> { cle, cat, resp, gest }
  const enrCle = (cat, resp, gest) => {
    const cle = `${cat}|${gest}`;
    if (!cles.has(cle)) cles.set(cle, { cle, cat, resp, gest });
    return cle;
  };
  const enveloppeC = elargir(envC, 60);
  let nbVoiesPrivees = 0, kmVoiesPrivees = 0;

  const ajouterTroncon = (f, cl, demi, absent, nature) => {
    const gjL = geomL93(f.geometry);
    const ls = lignes(gjL);
    if (!ls.length) return;
    let e = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of ls) for (const [x, y] of l) { if (x < e[0]) e[0] = x; if (y < e[1]) e[1] = y; if (x > e[2]) e[2] = x; if (y > e[3]) e[3] = y; }
    if (!recouvre(e, enveloppeC)) return;
    const gl = G.depuis(gjL);
    // Un tronçon hors commune mais proche est gardé : sa bande peut déborder chez nous (km non comptés).
    const km = longueurDansCommune(gl) / 1000;
    let { cat, resp, gest } = cl;
    // Déduction : une voie sans classement dont l'axe est dans une parcelle est tenue pour privée.
    if (params.voiesDansParcellePrivees && (cat === 'communale' || cat === 'chemin_rural')) {
      let dedans = 0;
      for (const fr of [0.25, 0.5, 0.75]) {
        const pt = geos.GEOSInterpolateNormalized(gl, fr);
        const { x, y } = G.xy(pt);
        detruire(pt);
        const pa = dansParcelle(x, y);
        if (pa) dedans++;
      }
      if (dedans >= 2) {
        cat = 'autre'; resp = 'prive_voie'; gest = 'Voies privées présumées (dans une parcelle)';
        nbVoiesPrivees++; kmVoiesPrivees += km;
      }
    }
    kmCat[cat] = (kmCat[cat] || 0) + km;
    kmNature[nature] = (kmNature[nature] || 0) + km;
    if (absent) kmSansLargeur[cat] = (kmSansLargeur[cat] || 0) + km;
    const L0 = params.largeurs[cat];
    if (L0 === null || L0 === undefined || L0 === '' || Number.isNaN(Number(L0))) {
      ignores[cat] = (ignores[cat] || 0) + km;
      detruire(gl);
      return;
    }
    const L = Math.min(Number(L0), PLAFOND_LEGAL_M);
    const cle = enrCle(cat, resp, gest);
    const portee = demi + Number(params.accotement || 0) + L;
    for (const l of ls) idx.ajouter(cle, l, demi);
    troncons.push({ g: gl, cle, cat, demi, portee, e: elargir(e, portee + 1) });
  };

  for (const f of donnees.routes || []) {
    if (!f.geometry) continue;
    const pr = f.properties || {};
    const cl = classerRoute(pr, params, nomCommune);
    if (!cl) continue;
    const absent = !(Number(pr.largeur_de_chaussee) > 0);
    const larg = absent ? Number(params.chaussee[pr.nature] ?? CHAUSSEE_DEFAUT[pr.nature] ?? 4) : Number(pr.largeur_de_chaussee);
    ajouterTroncon(f, cl, larg / 2, absent, pr.nature);
  }
  for (const f of donnees.fer || []) {
    if (!params.fer || !f.geometry) continue;
    const pr = f.properties || {};
    if (pr.etat_de_l_objet !== 'En service' || pr.position_par_rapport_au_sol === '-1') continue;
    if (FER_EXCLUS.includes(pr.nature)) continue;
    const n = Math.max(1, Number(pr.nombre_de_voies) || 1);
    // Demi-largeur jusqu'au rail extérieur : 0,72 m pour une voie, + 1,8 m par voie de plus (entraxe ≈ 3,6 m).
    ajouterTroncon(f, { cat: 'voie_ferree', resp: 'sncf', gest: 'SNCF Réseau (présumé)' }, 0.72 + (n - 1) * 1.8,
      true, `Voie ferrée (${pr.nature})`);
  }
  for (const [cat, km] of Object.entries(ignores)) {
    if (km > 0.05) avert.push(`${LIBELLES_CATEGORIES[cat]} : ${km.toFixed(1)} km sans largeur d'arrêté connue, `
      + 'non calculés. Saisissez la largeur dans les paramètres pour les inclure.');
  }
  if (nbVoiesPrivees) avert.push(`${nbVoiesPrivees} tronçons (${kmVoiesPrivees.toFixed(1)} km) sans classement ont leur axe `
    + 'dans une parcelle : ils sont tenus pour des voies privées. C’est une déduction (calage BD TOPO / cadastre, '
    + 'chemins ruraux cadastrés).');
  const troncParTuile = new Map();
  for (const tr of troncons) for (const t of tuilesDe(tr.e)) { let l = troncParTuile.get(t); if (!l) troncParTuile.set(t, l = []); l.push(tr); }
  top('voies');
  await pause();

  // --- Domaine non cadastré : trous du cadastre, routiers ou « à identifier » (R15) -----------------------
  progres({ etape: 'preparation', pct: 55, message: 'Trous du cadastre (domaine public)' });
  const H = diff(C, Ptout);
  const nonCadastreHa = aire(H) / 1e4;
  const axes = unir(troncons.map(t => G.clone(t.g)));
  const prepAxes = geos.GEOSPrepare(axes);
  const aIdentifier = [];
  for (const comp of G.parties(H)) {
    const a = aire(comp);
    if (a < SEUIL_TROU_M2) continue;
    if (geos.GEOSPreparedIntersects(prepAxes, comp) !== 1) aIdentifier.push(G.clone(comp));
  }
  const AI = unir(aIdentifier);
  const tAI = vide(AI) ? new Map() : tuiler(AI);
  const tP = tuiler(Ptout);
  top('domaine_public');
  await pause();

  // --- Les obligations des propriétaires (R6, R8) : couche bêta de l'IGN, ou bâtiments de la BD TOPO ---------
  progres({ etape: 'preparation', pct: 70, message: 'Rayons autour des constructions' });
  const obligations = [];   // { id, idpar:Set, g, e, origine: polys L93, source }
  let sourceConstr = donnees.constructions?.source || 'aucune';
  if (sourceConstr === 'beta') {
    if (Number(params.rayonConstructions) !== 50) avert.push('La couche bêta de l’IGN applique 50 m autour des '
      + 'constructions ; pour un autre rayon, choisissez le calcul par les bâtiments de la BD TOPO.');
    for (const f of donnees.constructions.features) {
      if (!f.geometry) continue;
      const pr = f.properties || {};
      const g = G.valide(G.depuis(geomL93(f.geometry)));
      if (vide(g)) { detruire(g); continue; }
      const idpar = new Set(String(pr.idpar || '').split(',').map(s => s.trim()).filter(Boolean));
      const origine = [...idpar].flatMap(i => parcelleParIdu.get(i)?.polys || []);
      obligations.push({ id: pr.resp_old || `beta${obligations.length}`, idpar, g, e: env(g), origine,
        source: pr.source || 'IGN bêta' });
    }
  } else if (sourceConstr === 'batiments') {
    const R = Number(params.rayonConstructions) || 50;
    const prepCZ = geos.GEOSPrepare(CZ);
    const parHote = new Map();
    for (const f of donnees.constructions.features) {
      const pr = f.properties || {};
      if (!f.geometry || pr.etat_de_l_objet !== 'En service' || pr.construction_legere === true) continue;
      const gjL = geomL93(f.geometry);
      const g = G.valide(G.depuis(gjL));
      const z = tampon(g, R);
      if (geos.GEOSPreparedIntersects(prepCZ, z) !== 1) { detruire(g, z); continue; }
      const { p, x, y } = G.pointInterieur(g);
      detruire(p);
      const hote = dansParcelle(x, y);
      const cle = hote ? hote.idu : `hors:${pr.cleabs}`;
      let h = parHote.get(cle);
      if (!h) parHote.set(cle, h = { zones: [], polys: hote ? hote.polys : [], idpar: new Set(hote ? [hote.idu] : []) });
      h.zones.push(z);
      if (!hote) h.polys.push(...polygonesDe(gjL));
      detruire(g);
    }
    geos.GEOSPreparedGeom_destroy(prepCZ);
    for (const [cle, h] of parHote) {
      const u = unir(h.zones);
      const g = inter(u, CZ);
      detruire(u);
      if (vide(g)) { detruire(g); continue; }
      obligations.push({ id: `bat:${cle}`, idpar: h.idpar, g, e: env(g), origine: h.polys, source: 'BD TOPO bâtiments' });
    }
    avert.push(`Rayons de ${R} m calculés autour des bâtiments de la BD TOPO (constructions légères écartées) : `
      + 'la couche bêta de l’IGN, plus fine (RNB, installations), n’a pas été utilisée.');
  }
  const oblParTuile = new Map();
  for (const o of obligations) for (const t of tuilesDe(o.e)) { let l = oblParTuile.get(t); if (!l) oblParTuile.set(t, l = []); l.push(o); }
  top('constructions');
  await pause();

  // --- Calcul par tuile : bandes, partage public / parcelles, attribution (R4, R11 à R15) -------------------
  const totaux = {};            // resp -> m²
  const croise = {};            // resp -> cat -> m²
  const parGestionnaire = {};   // clé -> m²
  const statsCat = {};          // cat -> { bande_m2, public_m2, parcelles_m2 }
  const parRegle = {};
  const enrParcelles = new Map();
  const morceauxCarte = [];     // GeoJSON WGS84
  let bandesHorsChaussee = 0, bandesZone = 0, publicM2 = 0, aIdentM2 = 0, parcellesM2 = 0;
  let celluleGrille = 0, piecesGrille = 0;

  const enrParcelle = pa => {
    let r = enrParcelles.get(pa.idu);
    if (!r) enrParcelles.set(pa.idu, r = { pa, m2: {}, total: 0, gest: new Set(), regles: new Set(), voisins: new Set() });
    return r;
  };

  // Les tuiles du zonage ; avec statsHorsZonage, aussi celles hors zonage (pour la seule statistique des bandes).
  const tuilesAFaire = [...(params.statsHorsZonage ? tC : tCZ).keys()].filter(t => troncParTuile.has(t));
  const chrono = { bandes: 0, public: 0, parcelles: 0, grille: 0, carte: 0 };
  let tc = Date.now();
  const lap = k => { const n = Date.now(); chrono[k] += n - tc; tc = n; };
  let fait = 0;
  for (const t of tuilesAFaire) {
    const czT = tCZ.get(t) || null;
    const trs = troncParTuile.get(t);
    tc = Date.now();
    const rt = rectTuile(t);
    const R = rect(...rt);
    const carte = new Map(); // `${resp}|${cat}` -> [geom]
    const ajouter = (resp, cat, g, regle, m2, parc, cle, voisin) => {
      if (m2 < SEUIL_M2) { detruire(g); return; }
      totaux[resp] = (totaux[resp] || 0) + m2;
      (croise[resp] ||= {})[cat] = ((croise[resp] || {})[cat] || 0) + m2;
      parRegle[regle] = (parRegle[regle] || 0) + m2;
      if (cle && RESPONSABLES_PUBLICS_VOIE.concat('prive_voie').includes(resp)) parGestionnaire[cle] = (parGestionnaire[cle] || 0) + m2;
      if (parc) {
        const r = enrParcelle(parc);
        r.m2[resp] = (r.m2[resp] || 0) + m2;
        r.regles.add(regle);
        if (cle && resp !== 'proprietaire' && resp !== 'tiers') r.gest.add(cles.get(cle).gest);
        if (voisin) voisin.forEach(v => r.voisins.add(v));
      }
      if (params.geometries && g) { const k = `${resp}|${cat}|${regle}`; let l = carte.get(k); if (!l) carte.set(k, l = []); l.push(g); } else detruire(g);
    };

    // 1. Chaussées (retirées) et bandes par clé (catégorie + gestionnaire)
    const CH = unir(trs.map(x => tampon(x.g, x.demi)));
    const parCle = new Map();
    for (const x of trs) { let l = parCle.get(x.cle); if (!l) parCle.set(x.cle, l = []); l.push(x); }
    const Bk = new Map();
    const avantZone = [];
    for (const [cle, l] of parCle) {
      const U = unir(l.map(x => tampon(x.g, x.portee)));
      const U2 = inter(U, R); detruire(U);
      const Bnz = diff(U2, CH); detruire(U2);
      avantZone.push(Bnz);
      if (!czT) continue;
      const b = inter(Bnz, czT);
      if (vide(b) || aire(b) < SEUIL_M2) { detruire(b); continue; }
      Bk.set(cle, { g: b, e: env(b), cat: cles.get(cle).cat });
    }
    const cT = tC.get(t);
    if (cT) { const u = unir(avantZone); const i = inter(u, cT); bandesHorsChaussee += aire(i); detruire(u, i); } else detruire(...avantZone);
    detruire(CH);
    lap('bandes');
    if (!Bk.size) { detruire(R); fait++; continue; }
    for (const [, v] of Bk) { const c = (statsCat[v.cat] ||= { bande_m2: 0, public_m2: 0, parcelles_m2: 0 }); c.bande_m2 += aire(v.g); }
    const BT = unir([...Bk.values()].map(v => v.g), true);
    bandesZone += aire(BT);
    const prepBT = geos.GEOSPrepare(BT);
    const envBT = env(BT);
    const catDe = cle => cles.get(cle).cat;
    // Une voie privée présumée appartient au propriétaire des parcelles qu'elle traverse (R13 sur ces parcelles).
    const axesPrives = trs.filter(x => cles.get(x.cle).resp === 'prive_voie').map(x => G.clone(x.g));
    const AP = axesPrives.length ? unir(axesPrives) : null;
    const prepAP = AP ? geos.GEOSPrepare(AP) : null;
    const respDe = (cle, parc) => {
      const c = cles.get(cle);
      if (c.resp === 'prive_voie' && parc && parc.porteVoiePrivee) return 'proprietaire';
      return c.resp;
    };

    // Attribution d'une région couverte par plusieurs obligations (arrangement, puis grille au plus proche).
    const attribuer = (obls, parc, regleSeule) => {
      // obls : [{ type: 'voie', cle, g } | { type: 'tiers', o, g }]
      let pieces = [];
      obls.forEach((ob, k) => {
        let reste = G.clone(ob.g);
        const nouvelles = [];
        for (const pc of pieces) {
          if (!intersecte(pc.g, ob.g)) { nouvelles.push(pc); continue; }
          const a = inter(pc.g, ob.g), d = diff(pc.g, ob.g);
          if (aire(a) >= SEUIL_M2) nouvelles.push({ g: a, ids: [...pc.ids, k] }); else detruire(a);
          if (aire(d) >= SEUIL_M2) nouvelles.push({ g: d, ids: pc.ids }); else detruire(d);
          const r2 = diff(reste, pc.g); detruire(reste); reste = r2;
          detruire(pc.g);
        }
        if (aire(reste) >= SEUIL_M2) nouvelles.push({ g: reste, ids: [k] }); else detruire(reste);
        pieces = nouvelles;
      });
      for (const pc of pieces) {
        const a = aire(pc.g);
        if (pc.ids.length === 1) { donner(obls[pc.ids[0]], pc.g, a, parc, regleSeule); continue; }
        // Plusieurs obligations : chacune prend les parties les plus proches de son origine (L131-13 al. 2).
        piecesGrille++;
        const cands = pc.ids.map(k => obls[k]);
        const dist = cands.map(ob => (ob.type === 'voie'
          ? (x, y) => idx.distance(x, y, ob.cle)
          : (ob.o.origine.length ? (x, y) => distPolygones(x, y, ob.o.origine) : () => Infinity)));
        const tg = Date.now();
        const parts = partager(pc.g, dist);
        chrono.grille += Date.now() - tg; tc += Date.now() - tg;
        parts.forEach((pt, k) => { if (pt.m2 > 0) donner(cands[k], pt.g, a * pt.part, parc, 'R14'); else detruire(pt.g); });
        detruire(pc.g);
      }
    };
    const donner = (ob, g, m2, parc, regle) => {
      if (ob.type === 'voie') {
        const resp = respDe(ob.cle, parc);
        ajouter(resp, catDe(ob.cle), g, resp === 'proprietaire' ? 'R13' : regle, m2, parc, ob.cle);
      }
      else ajouter('tiers', ob.cat, g, regle, m2, parc, null, ob.o.idpar);
    };
    // Partage d'une pièce sur une grille de 2 m : chaque cellule va à l'origine la plus proche.
    const partager = (g, dist) => {
      const polys = polygonesDe(G.versGJ(g));
      const n = dist.length;
      const comptes = new Float64Array(n);
      const runs = Array.from({ length: n }, () => []);
      let ex = [Infinity, Infinity, -Infinity, -Infinity];
      const aretes = [];
      for (const poly of polys) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
        const [xa, ya] = ring[i], [xb, yb] = ring[i + 1];
        aretes.push([xa, ya, xb, yb]);
        if (xa < ex[0]) ex[0] = xa; if (ya < ex[1]) ex[1] = ya; if (xa > ex[2]) ex[2] = xa; if (ya > ex[3]) ex[3] = ya;
      }
      const S = PAS_GRILLE, h = S / 2;
      for (let y = Math.floor(ex[1] / S) * S + h; y < ex[3]; y += S) {
        const xs = [];
        for (const [xa, ya, xb, yb] of aretes) if ((ya <= y) !== (yb <= y)) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya));
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          let lab = -1, debut = 0, dernier = 0;
          for (let x = Math.ceil((xs[k] - h) / S) * S + h; x < xs[k + 1]; x += S) {
            let best = 0, bd = Infinity;
            for (let c = 0; c < n; c++) { const d = dist[c](x, y); if (d < bd) { bd = d; best = c; } }
            comptes[best]++; celluleGrille++;
            if (best !== lab) { if (lab >= 0) runs[lab].push([debut - h, y - h, dernier + h, y + h]); lab = best; debut = x; }
            dernier = x;
          }
          if (lab >= 0) runs[lab].push([debut - h, y - h, dernier + h, y + h]);
        }
      }
      const total = comptes.reduce((a, b) => a + b, 0);
      if (total === 0) {
        // Pièce plus fine que la grille : elle va entière à l'origine la plus proche de son point intérieur.
        const { p, x, y } = G.pointInterieur(g); detruire(p);
        let best = 0, bd = Infinity;
        for (let c = 0; c < n; c++) { const d = dist[c](x, y); if (d < bd) { bd = d; best = c; } }
        return dist.map((_, c) => ({ part: c === best ? 1 : 0, m2: c === best ? 1 : 0, g: c === best ? G.clone(g) : null }));
      }
      const gagnants = [...comptes].filter(v => v > 0).length;
      return dist.map((_, c) => {
        if (!comptes[c]) return { part: 0, m2: 0, g: null };
        if (gagnants === 1) return { part: 1, m2: 1, g: G.clone(g) };
        let geom = null;
        if (params.geometries) {
          const u = unir(runs[c].map(r => rect(...r)));
          geom = inter(u, g); detruire(u);
        }
        return { part: comptes[c] / total, m2: comptes[c], g: geom };
      });
    };

    // 2. Domaine non cadastré de la tuile
    const pT = tP.get(t);
    let PUB = pT ? diff(BT, pT) : G.clone(BT);
    const aPub = aire(PUB);
    publicM2 += aPub;
    if (aPub >= SEUIL_M2) {
      const aiT = tAI.get(t);
      if (aiT && intersecte(PUB, aiT)) {
        const ai = inter(PUB, aiT);
        const m2 = aire(ai);
        aIdentM2 += m2;
        ajouter('a_identifier', 'autre', ai, 'R15', m2, null, null);
        const r2 = diff(PUB, aiT); detruire(PUB); PUB = r2;
      }
      const obls = [];
      for (const [cle, v] of Bk) {
        if (!intersecte(v.g, PUB)) continue;
        const g = inter(v.g, PUB);
        const m2 = aire(g);
        if (m2 < SEUIL_M2) { detruire(g); continue; }
        statsCat[v.cat].public_m2 += m2;
        obls.push({ type: 'voie', cle, g });
      }
      if (obls.length === 1) donner(obls[0], obls[0].g, aire(obls[0].g), null, 'R15');
      else if (obls.length) { attribuer(obls, null, 'R15'); obls.forEach(o => detruire(o.g)); }
    }
    detruire(PUB);

    lap('public');
    // 3. Les parcelles de la tuile
    const obT = oblParTuile.get(t) || [];
    for (const pa of parcellesParTuile.get(t) || []) {
      if (!recouvre(pa.e, envBT) || !recouvre(pa.e, rt)) continue;
      if (geos.GEOSPreparedIntersects(prepBT, pa.g) !== 1) continue;
      const bP = inter(BT, pa.g);
      const a = aire(bP);
      if (a < SEUIL_M2) { detruire(bP); continue; }
      pa.porteVoiePrivee = !!prepAP && geos.GEOSPreparedIntersects(prepAP, pa.g) === 1;
      parcellesM2 += a;
      const rec = enrParcelle(pa);
      rec.total += a;
      const clesP = [];
      for (const [cle, v] of Bk) if (recouvre(v.e, pa.e) && intersecte(v.g, bP)) clesP.push(cle);
      clesP.sort((u, v) => PRIORITE[catDe(u)] - PRIORITE[catDe(v)]);
      const catDom = clesP.length ? catDe(clesP[0]) : 'autre';
      // R8 : parcelle en zone U : son propriétaire est tenu sur tout son terrain.
      if (pa.zoneU) { ajouter('proprietaire', catDom, bP, 'R8', a, pa, null); continue; }
      // R13 : là où le propriétaire est lui-même tenu (rayon de ses propres constructions), la surface est à lui.
      const propres = [], tiers = [];
      for (const o of obT) {
        if (!recouvre(o.e, pa.e)) continue;
        (o.idpar.has(pa.idu) ? propres : tiers).push(o);
      }
      let reste = bP;
      if (propres.length) {
        const morceaux = propres.filter(o => intersecte(o.g, bP)).map(o => inter(o.g, bP));
        if (morceaux.length) {
          const own = unir(morceaux);
          const m2 = aire(own);
          if (m2 >= SEUIL_M2) {
            reste = diff(bP, own);
            detruire(bP);
            ajouter('proprietaire', catDom, own, 'R13', m2, pa, null);
          } else detruire(own);
        }
      }
      const ar = aire(reste);
      if (ar < SEUIL_M2) { detruire(reste); continue; }
      // Obligations restantes : les voies, et les rayons des constructions voisines (tiers non tenu).
      const obls = [];
      for (const cle of clesP) {
        const v = Bk.get(cle);
        if (!intersecte(v.g, reste)) continue;
        if (clesP.length === 1) obls.push({ type: 'voie', cle, g: G.clone(reste) });
        else { const g = inter(v.g, reste); if (aire(g) >= SEUIL_M2) obls.push({ type: 'voie', cle, g }); else detruire(g); }
      }
      for (const o of tiers) {
        if (!intersecte(o.g, reste)) continue;
        const g = inter(o.g, reste);
        if (aire(g) >= SEUIL_M2) obls.push({ type: 'tiers', o, g, cat: catDom }); else detruire(g);
      }
      if (obls.length === 1 && obls[0].type === 'voie') donner(obls[0], obls[0].g, ar, pa, 'R11');
      else if (obls.length) { attribuer(obls, pa, 'R11'); obls.forEach(o => detruire(o.g)); }
      detruire(reste);
    }
    geos.GEOSPreparedGeom_destroy(prepBT);
    if (prepAP) { geos.GEOSPreparedGeom_destroy(prepAP); detruire(AP); }
    detruire(BT, R);
    for (const [, v] of Bk) detruire(v.g);

    lap('parcelles');
    // 4. Géométries de la tuile pour la carte
    if (params.geometries) {
      for (const [k, l] of carte) {
        const [resp, cat, regle] = k.split('|');
        const u = unir(l);
        const s = geos.GEOSTopologyPreserveSimplify(u, 0.2) || G.clone(u);
        const polys = polygonesDe(G.versGJ(s));
        const m2 = aire(u);
        detruire(u, s);
        if (!polys.length) continue;
        morceauxCarte.push({ type: 'Feature', properties: { responsable: resp, categorie: cat, regle, m2: Math.round(m2) },
          geometry: { type: 'MultiPolygon', coordinates: deprojeter(polys) } });
      }
    }
    lap('carte');
    fait++;
    if (fait % 4 === 0 || fait === tuilesAFaire.length) {
      progres({ etape: 'calcul', pct: Math.round((100 * fait) / tuilesAFaire.length),
        message: `Tuile ${fait} sur ${tuilesAFaire.length}` });
      await pause();
    }
  }
  top('tuiles');
  temps.detail_tuiles = chrono;

  // --- Résultats ------------------------------------------------------------------------------------------
  const listeParcelles = [];
  let touchees = 0, touchees10 = 0;
  for (const [, r] of enrParcelles) {
    if (r.total < 1) continue;
    touchees++; if (r.total >= 10) touchees10++;
    const m = r.m2;
    const gest = RESPONSABLES_PUBLICS_VOIE.reduce((s, k) => s + (m[k] || 0), 0);
    listeParcelles.push({
      idu: r.pa.idu, section: r.pa.section, numero: r.pa.numero, contenance: r.pa.contenance,
      zoneU: r.pa.zoneU,
      m2_total: r.total,
      m2_gestionnaire: gest,
      m2_proprietaire: m.proprietaire || 0,
      m2_voisin: m.tiers || 0,
      m2_voie_privee: m.prive_voie || 0,
      par_responsable: m,
      gestionnaires: [...r.gest].join(' ; '),
      regles: [...r.regles].sort().join(', '),
      parcelles_voisines_origine: [...r.voisins].slice(0, 12).join(', '),
      geometry: r.pa.wgs,
    });
  }
  listeParcelles.sort((a, b) => (a.section || '').localeCompare(b.section || '') || Number(a.numero) - Number(b.numero));
  const ha = v => Math.round((v / 1e4) * 100) / 100;
  const r1 = v => Math.round(v * 10) / 10;
  const gestionnaires = [...cles.values()].map(c => ({ ...c, libelle_resp: RESPONSABLES[c.resp],
    ha: ha(parGestionnaire[c.cle] || 0) })).filter(c => c.ha > 0).sort((a, b) => b.ha - a.ha);
  if (G.erreurs.n) avert.push(`${G.erreurs.n} opérations géométriques ont échoué même en précision réduite : `
    + 'quelques surfaces peuvent manquer.');
  temps.total = Date.now() - T0;
  progres({ etape: 'calcul', pct: 100, message: 'Calcul terminé' });

  return {
    vide: false,
    commune: { ...commune, surface_ha: ha(surfaceCommune) },
    sources: { zonage: sourceZonage, constructions: sourceConstr, plu: sourcePlu },
    avertissements: avert,
    stats: {
      km_par_categorie: Object.fromEntries(Object.entries(kmCat).map(([k, v]) => [k, r1(v)])),
      km_sans_largeur_chaussee: Object.fromEntries(Object.entries(kmSansLargeur).map(([k, v]) => [k, r1(v)])),
      km_par_nature: Object.fromEntries(Object.entries(kmNature).map(([k, v]) => [k, r1(v)])),
      km_non_calcules_faute_de_largeur: Object.fromEntries(Object.entries(ignores).map(([k, v]) => [k, r1(v)])),
      km_total: r1(Object.values(kmCat).reduce((a, b) => a + b, 0)),
      zonage_ha: ha(zonageHa * 1e4),
      non_cadastre_ha: ha(nonCadastreHa * 1e4),
      bandes_hors_chaussee_ha: ha(bandesHorsChaussee),
      bandes_dans_zonage_ha: ha(bandesZone),
      domaine_public_ha: ha(publicM2),
      domaine_a_identifier_ha: ha(aIdentM2),
      parcelles_ha: ha(parcellesM2),
      parcelles_touchees: touchees,
      parcelles_touchees_10m2: touchees10,
      parcelles_commune: parcelles.length,
      par_categorie: Object.fromEntries(Object.entries(statsCat).map(([k, v]) => [k,
        { ha: ha(v.bande_m2), public_ha: ha(v.public_m2), parcelles_ha: ha(v.bande_m2 - v.public_m2) }])),
      pieces_partagees_grille: piecesGrille,
      cellules_grille: celluleGrille,
    },
    totaux: {
      par_responsable_ha: Object.fromEntries(Object.entries(totaux).map(([k, v]) => [k, ha(v)])),
      croise_ha: Object.fromEntries(Object.entries(croise).map(([k, o]) => [k,
        Object.fromEntries(Object.entries(o).map(([c, v]) => [c, ha(v)]))])),
      par_regle_ha: Object.fromEntries(Object.entries(parRegle).map(([k, v]) => [k, ha(v)])),
      gestionnaires,
    },
    parcelles: listeParcelles,
    carte: { type: 'FeatureCollection', features: morceauxCarte },
    temps,
  };
}

function resultatVide({ commune, surfaceCommune, sourceZonage, avert, temps, T0, message }) {
  temps.total = Date.now() - T0;
  return { vide: true, message, commune: { ...commune, surface_ha: Math.round(surfaceCommune / 100) / 100 },
    sources: { zonage: sourceZonage }, avertissements: avert, stats: {}, totaux: { par_responsable_ha: {}, croise_ha: {},
      par_regle_ha: {}, gestionnaires: [] }, parcelles: [], carte: { type: 'FeatureCollection', features: [] }, temps };
}
