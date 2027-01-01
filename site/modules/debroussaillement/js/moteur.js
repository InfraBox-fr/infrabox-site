// Moteur de calcul des obligations de débroussaillement le long des voies.
// Pur calcul : ni réseau ni page. Il tourne dans le Web Worker du navigateur et sous node (banc d'essai).
// Géométrie : GEOS compilé en WebAssembly (geos-wasm), en Lambert-93 (EPSG:2154), projection par proj4.
//
// Règles appliquées : CADRE-JURIDIQUE.md, § 7 (R1 à R17), avec les approximations dites dans LISEZ-MOI.md.

import { geojsonToGeosGeom, geosGeomToGeojson } from '../lib/geos-wasm-3.1.1/geos.helpers.esm.js';
import { rattacherBretelles, proprietesRattachees, bretelleSansGestionnaire } from './bretelles.js';
import { terrePleins, estChausseeSeparee, ECART_MAX } from './chaussees-separees.js';
import { domaineDesParcelles, estASaRoute } from './domaine-voirie.js';
import { nomDeVoie, communeDe } from './noms-de-voies.js';
import { DEBORDS_MESURES, DEBORD_MAX, TYPES_DEBORD, typeDeDebord, departAuBord, morceauxDuProfil } from './bord-enrobe.js';

export const DEF_L93 = '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 '
  + '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';

// Catégories des arrêtés. Les sept premières, plus les voies privées et les bretelles, sont branchées sur les tronçons
// de la BD TOPO ; les quatre dernières sont des objets que la BD TOPO ne distingue pas : gardées pour mémoire.
// (L'ancienne catégorie fourre-tout « autre » n'existe plus : elle ne voulait pas dire la même chose d'un arrêté à l'autre.)
export const CATEGORIES = ['autoroute', 'nationale', 'departementale', 'communale', 'chemin_rural', 'voie_ferree',
  'piste_dfci', 'voie_privee_acces', 'voie_privee_ouverte', 'bretelle',
  'coupure_combustible', 'route_forestiere', 'autre_voie_publique', 'aire_stationnement'];
export const CATEGORIES_SANS_TRONCON = ['coupure_combustible', 'route_forestiere', 'autre_voie_publique',
  'aire_stationnement'];

export const LIBELLES_CATEGORIES = {
  autoroute: 'Autoroutes',
  nationale: 'Routes nationales',
  departementale: 'Routes départementales',
  communale: 'Voies communales (revêtues, sans classement : déduites)',
  chemin_rural: 'Chemins ruraux (chemins et routes empierrées : déduits)',
  voie_ferree: 'Voies ferrées',
  piste_dfci: 'Pistes DFCI',
  voie_privee_acces: 'Voies privées d’accès aux constructions (non ouvertes au public)',
  voie_privee_ouverte: 'Voies privées ouvertes à la circulation publique',
  bretelle: 'Bretelles et diffuseurs',
  coupure_combustible: 'Axes de coupure de combustible (non calculés : absents de la BD TOPO)',
  route_forestiere: 'Routes forestières ou métropolitaines (non calculées : non distinguées)',
  autre_voie_publique: 'Autres voies ouvertes au public (non calculées : non distinguées)',
  aire_stationnement: 'Aires de stationnement (non calculées)',
  non_cadastre: 'Terrain sans parcelle, à confirmer',
};

export const RESPONSABLES = {
  commune: 'Commune (ou intercommunalité)',
  commune_voisine: 'Commune voisine, pour ses propres voies',
  departement: 'Département',
  etat: 'État (DIR)',
  concessionnaire: "Société concessionnaire d'autoroute",
  sncf: 'SNCF Réseau',
  dfci: 'Gestionnaire DFCI (à préciser)',
  a_confirmer: 'Bretelle : gestionnaire à confirmer',
  proprietaire: 'Propriétaire de la parcelle (lui-même tenu)',
  tiers: 'Propriétaire voisin (rayon de ses constructions)',
  desservi: 'Propriétaire de la construction desservie (voie privée d’accès)',
  prive_voie: 'Propriétaire de la voie privée ouverte au public (présumé)',
  a_identifier: 'Terrain sans parcelle : gestionnaire à confirmer',
};
export const RESPONSABLES_PUBLICS_VOIE = ['commune', 'commune_voisine', 'departement', 'etat', 'concessionnaire', 'sncf', 'dfci', 'a_confirmer'];
export const RESPONSABLES_PRIVES = ['proprietaire', 'tiers', 'desservi', 'prive_voie'];

// Largeur de chaussée par défaut, par nature BD TOPO, quand le champ est vide (DONNEES.md, § 2).
export const CHAUSSEE_DEFAUT = {
  'Type autoroutier': 7, 'Bretelle': 4, 'Route à 2 chaussées': 12, 'Route à 1 chaussée': 5,
  'Rond-point': 6, 'Route empierrée': 3, 'Chemin': 2.5,
};
const NATURES_REVETUES = ['Type autoroutier', 'Bretelle', 'Route à 2 chaussées', 'Route à 1 chaussée', 'Rond-point'];
const NATURES_CHEMINS = ['Route empierrée', 'Chemin'];
const FER_EXCLUS = ['Tramway', 'Métro', 'Funiculaire ou crémaillère', 'Transport urbain', 'Voie de service'];
const PRIORITE = { autoroute: 0, bretelle: 1, nationale: 2, departementale: 3, voie_ferree: 4, piste_dfci: 5,
  communale: 6, chemin_rural: 7, voie_privee_ouverte: 8, voie_privee_acces: 9 };
// Le gestionnaire d'une voie, pour comparer deux voies voisines : le même, qu'il soit connu par la table ou par contact.
const SUFFIXE_CONTACT = ' (bretelles rattachées par contact, à confirmer)';
const gestionnaireDe = c => `${c.resp}|${String(c.gest || '').replace(SUFFIXE_CONTACT, '')}`;
// Largeur appliquée aux tronçons d'une catégorie. Une bretelle dont on ne connaît pas la route prend, sans largeur propre
// dans l'arrêté, celle des voies communales : c'est la catégorie « autres voies ouvertes » des arrêtés, la plus prudente.
export const categorieDeLargeur = (cat, largeurs) => (cat === 'bretelle' && (largeurs?.bretelle === null || largeurs?.bretelle === undefined)
  ? 'communale' : cat);
export const largeurAppliquee = (cat, largeurs) => largeurs?.[categorieDeLargeur(cat, largeurs)] ?? null;
export const PLAFOND_LEGAL_M = 20; // L134-10 : jamais plus de 20 m de part et d'autre de l'emprise
const TUILE = 500;            // tuiles de calcul de 500 m
const PAS_GRILLE = 2;         // grille de partage « au plus proche » : 2 m
const SEUIL_TROU_M2 = 100;    // trou du cadastre en deçà duquel le terrain sans parcelle reste à la voie
const SEUIL_M2 = 0.01;
export const REGLE_DOMAINE = 'R13 bis';   // parcelle de l'État ou de la société d'autoroute, au bord de sa propre route
export const MENTION_DOMAINE = 'Parcelle au nom de l’État ou de la société d’autoroute, service à confirmer';

// Bornes des saisies (I8) : une valeur hors bornes est refusée, jamais corrigée en silence.
export const BORNES = {
  largeur: [0, PLAFOND_LEGAL_M],   // m de part et d'autre, plafond légal L134-10
  accotement: [0, 5],              // m
  debord: [0, DEBORD_MAX],         // m d'enrobé au-delà de la chaussée de la BD TOPO
  chaussee: [0.5, 40],             // m (une chaussée nulle ou négative n'a pas de sens)
  rayon: [50, 200],                // m : 50 m par la loi, 100 m par arrêté du maire, 200 m au plus (Seveso)
  seuilMassifHa: [0, 1000],
  margeEmprise: [0, 20],           // m au-delà du bord de chaussée et de l'accotement
};

// Accotement par défaut, quand l'arrêté mesure depuis la plate-forme ou l'accotement stabilisé (I6) : la bande commence à
// cette distance du bord de chaussée BD TOPO, et l'accotement lui-même n'est pas compté (« 20 m de profondeur de part et
// d'autre du bord de la voie (chaussée et accotement stabilisé) »). 1 m : accotement courant des routes de campagne ;
// réglable de 0 à 5 m.
export const ACCOTEMENT_DEFAUT = 1;
// Emprise présumée d'une voie dans le non-cadastré (R15, I5) : chaussée + accotement + cette marge (fossé, talus).
export const MARGE_EMPRISE_DEFAUT = 5;

export const PARAMS_DEFAUT = {
  largeurs: Object.fromEntries(CATEGORIES.map(c => [c, null])),
  references: {},                // cat -> 'chaussee' | 'plateforme' | 'rail' | 'non_precise' (lu dans l'arrêté)
  bornes: {},                    // cat -> true si la bande s'arrête au domaine public (non-cadastré)
  rayonConstructions: 50,
  chemins: 'libres',             // 'aucun' | 'libres' | 'tous'
  dfci: true,
  fer: true,
  voiesDansParcellePrivees: true,
  comparer: true,                // calcule aussi l'autre hypothèse sur les voies dans une parcelle (I1)
  accotement: ACCOTEMENT_DEFAUT,
  debords: { ...DEBORDS_MESURES },  // m d'enrobé au-delà de la chaussée de la BD TOPO, par type de route ; null : pas mesuré
  margeEmprise: MARGE_EMPRISE_DEFAUT,
  chaussee: { ...CHAUSSEE_DEFAUT },
  batiments: 'auto',             // emprise des bâtiments : 'auto' (retirée si elle pèse moins de 5 Mo) | 'oui' (toujours) | 'non'
  sourceConstructions: 'auto',   // 'auto' | 'batiments'
  sourceZonage: 'auto',          // 'auto' | 'reconstruit'
  seuilMassifHa: 0.5,
  geometries: true,              // produire les géométries (carte, exports)
  etiquettes: false,             // écrire la route et la parcelle sur chaque morceau de la carte (calcul de tout un réseau)
  statsHorsZonage: false,        // statistique des bandes avant zonage (banc d'essai)
};

// Largeur de l'arrêté pour une catégorie, compte tenu du niveau de zone choisi (sensibilité du massif…, I3).
export function largeurArrete(fiche, cat, niveau) {
  if (!fiche || !fiche.largeurs || !fiche.largeurs[cat]) return null;
  const z = fiche.zones;
  if (z && niveau) {
    const n = (z.niveaux || []).find(x => x.id === niveau);
    if (n && Object.prototype.hasOwnProperty.call(n.largeurs || {}, cat)) return n.largeurs[cat];
  }
  return fiche.largeurs[cat].largeur_m ?? null;
}
export function niveauRequis(fiche) {
  return !!(fiche && fiche.zones && !fiche.zones.defaut && (fiche.zones.niveaux || []).length);
}

// Paramètres d'une fiche d'arrêté : largeurs (au niveau de zone donné), références de mesure, bornes.
export function parametresDeFiche(fiche, { niveau = null } = {}) {
  const niv = niveau || fiche?.zones?.defaut || null;
  const largeurs = {}, references = {}, bornes = {};
  for (const c of CATEGORIES) {
    largeurs[c] = largeurArrete(fiche, c, niv);
    const l = fiche?.largeurs?.[c];
    if (l?.reference) references[c] = l.reference;
    if (l?.borne === 'domaine_public') bornes[c] = true;
  }
  if (niveauRequis(fiche) && !niv) {
    throw new Error(`Le département ${fiche.dep} fixe des largeurs selon la zone (${fiche.zones.libelle}) : `
      + `choisissez un niveau (${fiche.zones.niveaux.map(n => n.id).join(', ')}).`);
  }
  if (niv && fiche?.zones && !fiche.zones.niveaux.some(n => n.id === niv)) throw new Error(`Niveau de zone inconnu : ${niv}`);
  return { largeurs, references, bornes, niveau: niv };
}

// Contrôle des paramètres (I8). Rend la liste des refus, en clair ; vide si tout est dans les bornes.
export function validerParams(p) {
  const err = [];
  const dans = (v, [a, b]) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  for (const [c, v] of Object.entries(p.largeurs || {})) {
    if (v === null || v === undefined) continue;
    if (!dans(v, BORNES.largeur)) err.push(`${LIBELLES_CATEGORIES[c] || c} : largeur ${v} m refusée (entre 0 et 20 m)`);
  }
  if (!dans(Number(p.accotement ?? 0), BORNES.accotement)) err.push(`Accotement ${p.accotement} m refusé (entre 0 et 5 m)`);
  for (const [t, v] of Object.entries(p.debords || {})) {
    if (v !== null && v !== undefined && !dans(v, BORNES.debord)) err.push(`Débord d’enrobé « ${TYPES_DEBORD[t] || t} » : ${v} m refusé (entre 0 et ${DEBORD_MAX} m)`);
  }
  if (!dans(Number(p.margeEmprise ?? MARGE_EMPRISE_DEFAUT), BORNES.margeEmprise)) err.push(`Marge d’emprise ${p.margeEmprise} m refusée (entre 0 et 20 m)`);
  for (const [n, v] of Object.entries(p.chaussee || {})) {
    if (!dans(Number(v), BORNES.chaussee)) err.push(`Chaussée « ${n} » : ${v} m refusée (entre 0,5 et 40 m)`);
  }
  if (!dans(Number(p.rayonConstructions ?? 50), BORNES.rayon)) err.push(`Rayon ${p.rayonConstructions} m refusé (entre 50 et 200 m)`);
  if (!dans(Number(p.seuilMassifHa ?? 0.5), BORNES.seuilMassifHa)) err.push(`Seuil des massifs ${p.seuilMassifHa} ha refusé (entre 0 et 1 000 ha)`);
  return err;
}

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
  // Bouts plats (I2) : la bande s'arrête au bout de la voie ; joints ronds aux sommets.
  const tamponPlat = (g, d) => geos.GEOSBufferWithStyle(g, d, 4, 2, 1, 5);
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
    tamponPlat, rect, env, intersecte, parties, pointInterieur, point, erreurs, xy };
}

const MAX_RECTANGLES = 40;   // une adresse de requête ne peut pas grandir sans fin
/** Cases [i, j] → rectangles pleins [i0, j0, i1, j1] : suites sur une ligne, puis suites pareilles d'une ligne à l'autre. */
export function enRectangles(cases) {
  const lignesDe = new Map();
  for (const [i, j] of cases) { let l = lignesDe.get(j); if (!l) lignesDe.set(j, l = new Set()); l.add(i); }
  const finis = []; let ouverts = [];
  for (const j of [...lignesDe.keys()].sort((a, b) => a - b)) {
    const is = [...lignesDe.get(j)].sort((a, b) => a - b), suites = [];
    for (const i of is) { const d = suites[suites.length - 1]; if (d && d[1] === i - 1) d[1] = i; else suites.push([i, i]); }
    const suivants = [];
    for (const [a, b] of suites) {
      const r = ouverts.find(o => o[0] === a && o[2] === b && o[3] === j - 1);
      if (r) { r[3] = j; suivants.push(r); } else suivants.push([a, j, b, j]);
    }
    finis.push(...ouverts.filter(o => !suivants.includes(o))); ouverts = suivants;
  }
  return [...finis, ...ouverts];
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
export function classerRoute(p, params, commune) {
  if (p.etat_de_l_objet !== 'En service' || p.fictif === true) return null;
  if (p.position_par_rapport_au_sol === '-1') return null; // tunnels
  const n = p.nature;
  if (!NATURES_REVETUES.includes(n) && !NATURES_CHEMINS.includes(n)) return null; // sentiers, escaliers, bacs…
  const acces = p.acces_vehicule_leger || '';
  // M5 : une voie revêtue physiquement fermée aux véhicules (rue piétonne, voie barrée) n'est pas une voie ouverte.
  if (acces === 'Physiquement impossible' && NATURES_REVETUES.includes(n)) return null;
  const nomCommune = typeof commune === 'string' ? commune : (commune?.nom || 'Commune');
  const insee = typeof commune === 'string' ? null : commune?.insee;
  const cl = p.cpx_classement_administratif || '';
  const g = (p.cpx_gestionnaire || '').trim();
  // M2 : « DIR » en capitales (DIRMed, DIR Est…), pas « Direction des routes du Département ».
  const estEtat = /\bDIR\b|\bDIR[A-Z]/.test(g) || /[ÉE]tat\b|Direction interd/i.test(g);
  const estEpci = /M[ée]tropole|Communaut|Agglom|Territoire/i.test(g);
  const peage = /^[AÀ] péage$/i.test(acces); // M1 : la BD TOPO écrit « A péage », sans accent
  if (/Autoroute/.test(cl) || (n === 'Type autoroutier' && !/D[ée]partementale|Nationale/.test(cl))) {
    const cat = n === 'Bretelle' && params.largeurs?.bretelle !== null && params.largeurs?.bretelle !== undefined
      ? 'bretelle' : 'autoroute';
    if (estEtat || (!g && !peage)) return { cat, resp: 'etat', gest: g || 'État (DIR)' };
    return { cat, resp: 'concessionnaire', gest: g || 'Concessionnaire non renseigné' };
  }
  if (/Nationale/.test(cl)) {
    // Corse : les routes « T » (classées « Nationale » dans la BD TOPO) sont à la Collectivité de Corse, jamais à l'État.
    if (!g && /^2[AB]/.test(p.insee_commune_gauche || p.insee_commune_droite || insee || '')) return { cat: 'nationale', resp: 'departement', gest: 'Collectivité de Corse' };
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
  // Bretelle dont on ne connaît ni la route ni le gestionnaire : jamais « commune » par défaut.
  if (bretelleSansGestionnaire(p) && acces !== 'Restreint aux ayants droit' && p.prive !== true) {
    return { cat: 'bretelle', resp: 'a_confirmer', gest: 'Bretelles sans gestionnaire connu' };
  }
  // Voies sans classement : communale (revêtue) ou chemin rural (chemin, route empierrée), sauf voie privée.
  const restreint = acces === 'Restreint aux ayants droit';
  const cat = NATURES_REVETUES.includes(n) ? 'communale' : 'chemin_rural';
  if (cat === 'chemin_rural' && !restreint) {
    if (params.chemins === 'aucun') return null;
    if (params.chemins === 'libres' && acces !== 'Libre') return null;
  }
  // M3 : voie d'une commune voisine (les deux côtés hors de la commune calculée) : elle est à cette commune, nommée si on la
  // connaît. Sa bande peut déborder chez nous, mais elle n'est ni dans le total ni dans les courriers de la commune calculée.
  const gC = communeDe(p.insee_commune_gauche), dC = communeDe(p.insee_commune_droite);
  const voisine = insee && gC && dC && gC !== insee && dC !== insee;
  const nomVoisine = c => commune?.voisines?.[c] || `Commune voisine (INSEE ${c})`;
  const gest = voisine ? [...new Set([gC, dC])].map(nomVoisine).join(' / ') : nomCommune;
  // Statut privé : BD TOPO (champ « prive », M4) ou accès restreint aux ayants droit. La déduction « axe dans une
  // parcelle » se fait plus loin, selon l'hypothèse retenue.
  return { cat, resp: voisine ? 'commune_voisine' : 'commune', gest, prive: restreint ? 'restreint' : (p.prive === true ? 'bdtopo' : null),
    ouvert: acces === 'Libre' };
}

// Étiquettes d'un morceau de carte : gestionnaire et route de la voie, numéro de la parcelle.
function etiquette(cles, suite) {
  const [cle, idu] = suite.split('\t'), c = cles.get(cle);
  return { ...(c ? { gestionnaire: c.gest } : {}), ...(c?.route ? { route: c.route.numero, bretelle: c.route.bretelle } : {}), ...(idu ? { idu } : {}) };
}

export async function calculer({ geos, proj4, donnees, params: p0, commune, progres = () => {} }) {
  const params = { ...PARAMS_DEFAUT, ...p0, chaussee: { ...CHAUSSEE_DEFAUT, ...(p0?.chaussee || {}) },
    largeurs: { ...PARAMS_DEFAUT.largeurs, ...(p0?.largeurs || {}) }, debords: { ...PARAMS_DEFAUT.debords, ...(p0?.debords || {}) } };
  const refus = validerParams(params);
  if (refus.length) throw new Error(`Paramètres refusés : ${refus.join(' ; ')}.`);
  const G = outilsGeos(geos);
  const { vide, aire, detruire, unir, inter, diff, tampon, tamponPlat, rect, env, intersecte } = G;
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
  progres({ etape: 'preparation', pct: 0, message: 'Mise en place des données' });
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
  progres({ etape: 'preparation', pct: 10, message: 'Zone soumise, découpée sur la commune' });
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
    // M6 : les formations herbacées (LA6) ne sont pas des bois ni des landes ligneuses.
    const formations = donnees.foret.filter(f => f.geometry && !/^LA6/.test(f.properties?.code_tfv || ''))
      .map(f => G.valide(G.depuis(geomL93(f.geometry))));
    const M = unir(formations);
    const gardes = G.parties(M).filter(m => aire(m) >= params.seuilMassifHa * 1e4).map(G.clone);
    detruire(M);
    const Mf = unir(gardes);
    Z = tampon(Mf, 200);
    detruire(Mf);
    avert.push(`Zone soumise ESTIMÉE d’après la carte des forêts de l’IGN (massifs de ${String(params.seuilMassifHa).replace('.', ',')} ha et plus, `
      + "avec 200 m autour) : ce n'est pas la zone de l'arrêté. Les landes, maquis et garrigues absents de cette carte "
      + 'sont manqués ; les massifs à cheval sur le bord de la commune sont sous-estimés.');
  } else {
    Z = G.videPoly();
    if (donnees.zonageCouvert === false) {
      sourceZonage = 'absent';
      avert.push("Le département n'est pas dans la carte nationale des zones soumises (IGN), et aucune donnée pour les "
        + 'estimer n’a été reçue.');
    } else sourceZonage = 'national';
  }
  if (donnees.zonageErreur) {
    detruire(Z);
    return resultatVide({ commune, surfaceCommune, sourceZonage: 'indisponible', avert, temps, T0,
      message: `La carte nationale des zones soumises (IGN) n'a pas répondu (${donnees.zonageErreur}). Relancez le calcul dans quelques `
        + 'minutes, ou choisissez « Estimation d’après la carte des forêts » dans les réglages avancés (section 4) : '
        + 'ce n’est pas la zone de l’arrêté.' });
  }
  const CZ = inter(C, Z);
  detruire(Z);
  const zonageHa = aire(CZ) / 1e4;
  // Le zonage sur la commune, pour la carte et les exports (simplifié à 1 m).
  let zonageCarte = null;
  if (params.geometries && zonageHa >= 0.01) {
    const s1 = geos.GEOSTopologyPreserveSimplify(CZ, 1) || G.clone(CZ);
    const polys = polygonesDe(G.versGJ(s1));
    detruire(s1);
    if (polys.length) zonageCarte = { type: 'MultiPolygon', coordinates: deprojeter(polys) };
  }
  top('zonage');
  if (zonageHa < 0.01) {
    return resultatVide({ commune, surfaceCommune, sourceZonage, avert, temps, T0,
      message: sourceZonage === 'absent'
        ? "La zone soumise n'est pas disponible pour ce département : le calcul ne peut pas situer les bois et forêts."
        : "Aucune surface de la commune n'est dans la zone soumise (bois et forêts, et 200 m autour) : "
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
      avert.push("Aucune zone de PLU publiée sur le Géoportail de l'urbanisme pour cette commune "
        + '(pas de PLU, carte communale ou PLU non déposé) : la règle de la zone U (L134-6 3°) n’est pas appliquée.');
    }
  } else {
    sourcePlu = 'indisponible';
  }
  top('plu');

  // --- Les obligations des propriétaires (R6, R8) : couche bêta de l'IGN, ou bâtiments de la BD TOPO ---------
  // (avant les voies : une voie privée d'accès n'a de bande que si elle dessert une construction, R7)
  progres({ etape: 'preparation', pct: 35, message: 'Terrains autour des constructions' });
  const obligations = [];   // { id, idpar:Set, g, e, origine: polys L93, source }
  const sourceConstr = donnees.constructions?.source || 'aucune';
  if (sourceConstr === 'beta') {
    if (Number(params.rayonConstructions) !== 50) avert.push('Les zones dessinées par l’IGN font 50 m autour des '
      + 'constructions, pas le rayon que vous avez saisi. Pour l’appliquer, choisissez « Calcul autour des bâtiments » dans les réglages avancés (section 4).');
    for (const f of donnees.constructions.features) {
      if (!f.geometry) continue;
      const pr = f.properties || {};
      const g = G.valide(G.depuis(geomL93(f.geometry)));
      if (vide(g)) { detruire(g); continue; }
      const idpar = new Set(String(pr.idpar || '').split(',').map(x => x.trim()).filter(Boolean));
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
    avert.push(`Les ${R} m autour des constructions sont calculés d’après les bâtiments de la carte de l’IGN, sans les constructions légères. `
      + 'Les zones déjà dessinées par l’IGN, plus précises, n’ont pas été utilisées.');
  }
  const oblParTuile = new Map();
  for (const o of obligations) for (const t of tuilesDe(o.e)) { let l = oblParTuile.get(t); if (!l) oblParTuile.set(t, l = []); l.push(o); }
  top('constructions');
  await pause();

  // --- Parcelles au nom de l'État ou d'une société d'autoroute (si le département est préparé) ---------------------
  const domaines = domaineDesParcelles(donnees.domaineRoutier);

  // --- Les voies : classement une fois pour toutes (les deux hypothèses partent de là) ------------------------
  progres({ etape: 'preparation', pct: 45, message: 'Classement des voies' });
  const nomCommune = commune?.nom || 'Commune';
  const prepC = geos.GEOSPrepare(C);
  const longueurDansCommune = gl => {
    if (geos.GEOSPreparedContains(prepC, gl) === 1) return G.longueur(gl);
    if (geos.GEOSPreparedIntersects(prepC, gl) !== 1) return 0;
    const i = inter(gl, C); const l = G.longueur(i); detruire(i); return l;
  };
  const lignes = gj => (gj.type === 'LineString' ? [gj.coordinates] : gj.type === 'MultiLineString' ? gj.coordinates : []);
  const enveloppeC = elargir(envC, 60);
  const base = [];   // tronçons classés : { gl, ls, e, demi, km, nature, absent, cl, dansParc }
  const catLargeur = cat => categorieDeLargeur(cat, params.largeurs);
  const accotementDe = cat => (params.references?.[catLargeur(cat)] === 'plateforme' ? Number(params.accotement || 0) : 0);
  const demiEmprise = b => b.demi + departAuBord(b.debordMax, params.accotement) + Number(params.margeEmprise ?? MARGE_EMPRISE_DEFAUT);
  // bord : { debord, profil } (bord-enrobe.js) ; route : { numero, bretelle, id }
  const ajouterBase = (f, cl, demi, absent, nature, nom = '', bord = { debord: 0, profil: null }, route = null) => {
    const gjL = geomL93(f.geometry);
    const ls = lignes(gjL);
    if (!ls.length) return;
    const e = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of ls) for (const [x, y] of l) { if (x < e[0]) e[0] = x; if (y < e[1]) e[1] = y; if (x > e[2]) e[2] = x; if (y > e[3]) e[3] = y; }
    if (!recouvre(e, enveloppeC)) return;
    const gl = G.depuis(gjL);
    // Un tronçon hors commune mais proche est gardé : sa bande peut déborder chez nous (km non comptés).
    const km = longueurDansCommune(gl) / 1000;
    let dansParc = false;
    // Déduction « axe dans une parcelle » (deux points sur trois), pour les seules voies sans classement ni statut.
    if ((cl.cat === 'communale' || cl.cat === 'chemin_rural') && !cl.prive) {
      let dedans = 0;
      for (const fr of [0.25, 0.5, 0.75]) {
        const pt = geos.GEOSInterpolateNormalized(gl, fr);
        const { x, y } = G.xy(pt);
        detruire(pt);
        if (dansParcelle(x, y)) dedans++;
      }
      dansParc = dedans >= 2;
    }
    const bouts = ls.map(l => [l[0], l[l.length - 1]]).flat().map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`);
    const debordMax = bord.profil ? Math.max(...bord.profil.flatMap(([, , g, d]) => [g, d]), bord.debord) : bord.debord;
    base.push({ nom, gl, ls, e, demi, km, nature, absent, cl, dansParc, bouts, id: base.length, debord: bord.debord, profil: bord.profil, debordMax, route });
  };
  // Bretelles sans gestionnaire : rattachées à la route qu'elles desservent (table du ministère, puis contact).
  const bretelles = rattacherBretelles(donnees.routes, donnees.bretelles, projeter);
  const separees = [];   // chaussées séparées, pour le terre-plein central
  const kmDebord = {};   // km de la commune par type de route dont le bord de l'enrobé est connu
  for (const f of donnees.routes || []) {
    if (!f.geometry) continue;
    const rattachement = bretelles.parTroncon.get(f.properties?.cleabs);
    const pr = proprietesRattachees(f.properties || {}, rattachement);
    const cl = classerRoute(pr, params, commune ? { ...commune, voisines: donnees.nomsCommunes } : nomCommune);
    if (!cl) continue;
    const absent = !(Number(pr.largeur_de_chaussee) > 0);
    const larg = absent ? Number(params.chaussee[pr.nature] ?? CHAUSSEE_DEFAUT[pr.nature] ?? 4) : Number(pr.largeur_de_chaussee);
    if (rattachement?.mode === 'contact') cl.gest += SUFFIXE_CONTACT;
    const type = typeDeDebord({ nature: pr.nature, classement: pr.cpx_classement_administratif }), profil = donnees.bordsMesures?.[pr.cleabs] || null;
    ajouterBase(f, cl, larg / 2, absent, pr.nature, cl.resp === 'commune' ? nomDeVoie(pr, commune?.insee) : '',
      { debord: Number(type && params.debords[type]) || 0, profil }, { numero: String(pr.cpx_numero || '').split('/')[0].trim(), bretelle: pr.nature === 'Bretelle', id: pr.cleabs, sol: pr.position_par_rapport_au_sol, urbain: pr.urbain === true, inverse: pr.sens_de_circulation === 'Sens inverse', type });
    if (type && base.length && base[base.length - 1].route?.id === pr.cleabs) kmDebord[type] = (kmDebord[type] || 0) + base[base.length - 1].km;
    if (estChausseeSeparee(pr)) separees.push({ ls: lignes(geomL93(f.geometry)), route: String(pr.cpx_numero || ''), inverse: pr.sens_de_circulation === 'Sens inverse' });
  }
  const kmBretelles = { table: 0, contact: 0, aucun: 0 };   // sur la commune seule
  for (const f of donnees.routes || []) {
    const r = bretelles.parTroncon.get(f.properties?.cleabs);
    if (!r) continue;
    const gl = G.depuis(geomL93(f.geometry)); kmBretelles[r.mode] += longueurDansCommune(gl) / 1000; detruire(gl);
  }
  // Terre-plein central, par tuile : retiré des bandes comme la chaussée.
  const terrePleinParTuile = new Map();
  for (const quads of terrePleins(separees)) {
    if (!quads.length) continue;
    const g = G.valide(unir(quads.map(q => G.valide(G.depuis({ type: 'Polygon', coordinates: [q] })))));
    const e = env(g), tp = { g, e };
    for (const t of tuilesDe(e)) { let l = terrePleinParTuile.get(t); if (!l) terrePleinParTuile.set(t, l = []); l.push(tp); }
  }
  // Rectangles (longitude, latitude) qui couvrent les carrés de 250 m où une voie calculée passe dans la zone soumise ;
  // carrés plus grands s'il en faut trop pour une seule demande.
  const carresDesBandes = () => {
    const vus = new Map();   // carré de 250 m → dans la zone ?
    const pas = TUILE / 2, cote = 2 * nx;
    for (const b of base) {
      const L = largeurAppliquee(b.cl.cat, params.largeurs);
      if (!(Number(L) > 0) && !b.cl.prive && !b.dansParc) continue;
      const m = b.demi + departAuBord(b.debordMax, accotementDe(b.cl.cat)) + PLAFOND_LEGAL_M;
      for (const l of b.ls) for (let k = 0; k + 1 < l.length; k++) {
        const [xa, ya] = l[k], [xb, yb] = l[k + 1];
        for (let i = Math.floor((Math.min(xa, xb) - m - x0) / pas); i <= Math.floor((Math.max(xa, xb) + m - x0) / pas); i++) {
          for (let j = Math.floor((Math.min(ya, yb) - m - y0) / pas); j <= Math.floor((Math.max(ya, yb) + m - y0) / pas); j++) {
            if (i < 0 || j < 0 || i >= cote || vus.has(j * cote + i)) continue;
            const z = tCZ.get(Math.floor(j / 2) * nx + Math.floor(i / 2));
            let dedans = false;
            if (z) { const r = rect(x0 + i * pas, y0 + j * pas, x0 + (i + 1) * pas, y0 + (j + 1) * pas); dedans = intersecte(r, z); detruire(r); }
            vus.set(j * cote + i, dedans);
          }
        }
      }
    }
    const pleins = [...vus].filter(([, d]) => d).map(([c]) => [c % cote, Math.floor(c / cote)]);
    let rects = [];
    for (const f of [1, 2, 4, 8, 16, 1e6]) {
      rects = enRectangles(pleins.map(([i, j]) => [Math.floor(i / f), Math.floor(j / f)]))
        .map(([i0, j0, i1, j1]) => [x0 + i0 * f * pas, y0 + j0 * f * pas, x0 + (i1 + 1) * f * pas, y0 + (j1 + 1) * f * pas]);
      if (rects.length <= MAX_RECTANGLES) break;
    }
    const env4 = [envC[0], envC[1], envC[2], envC[3]];
    return rects.map(r => {
      const b = [Math.max(r[0], env4[0] - 60), Math.max(r[1], env4[1] - 60), Math.min(r[2], env4[2] + 60), Math.min(r[3], env4[3] + 60)];
      const c = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(deprojeter);
      return { ouest: Math.min(...c.map(p => p[0])), est: Math.max(...c.map(p => p[0])), sud: Math.min(...c.map(p => p[1])), nord: Math.max(...c.map(p => p[1])) };
    });
  };
  for (const f of donnees.fer || []) {
    if (!params.fer || !f.geometry) continue;
    const pr = f.properties || {};
    if (pr.etat_de_l_objet !== 'En service' || pr.position_par_rapport_au_sol === '-1') continue;
    if (FER_EXCLUS.includes(pr.nature)) continue; // M7 : voies de service écartées (voies non circulées)
    const n = Math.max(1, Number(pr.nombre_de_voies) || 1);
    // Demi-largeur jusqu'au rail extérieur : 0,72 m pour une voie, + 1,8 m par voie de plus (entraxe ≈ 3,6 m).
    ajouterBase(f, { cat: 'voie_ferree', resp: 'sncf', gest: 'SNCF Réseau (présumé)' }, 0.72 + (n - 1) * 1.8,
      true, `Voie ferrée (${pr.nature})`);
  }
  // Emprise présumée de chaque voie classée (pour le non-cadastré, R15) : indexée par tuile.
  const empParTuile = new Map();
  for (const b of base) {
    b.demiEmp = demiEmprise(b);
    for (const t of tuilesDe(elargir(b.e, b.demiEmp + 1))) { let l = empParTuile.get(t); if (!l) empParTuile.set(t, l = []); l.push(b); }
  }
  // --- Emprise des bâtiments : rien à débroussailler dessous. Déjà là si les rayons sont calculés par les bâtiments ; sinon
  // demandés ici, pour les seuls carrés où une bande croise la zone soumise. -----------------------------------------------
  const batiParTuile = new Map();
  const batiments = { etat: 'comptes', nombre: 0, mo: null };
  {
    let l = null;
    if (sourceConstr === 'batiments') l = donnees.constructions.features.filter(f => f.properties?.etat_de_l_objet === 'En service');
    else if (params.batiments !== 'non' && donnees.chargerBatiments) {
      progres({ etape: 'preparation', pct: 50, message: 'Bâtiments au bord des voies' });
      try {
        const r = await donnees.chargerBatiments(carresDesBandes(), params.batiments === 'oui');
        batiments.mo = r.mo;
        if (r.tropLourd) batiments.etat = 'trop_lourds'; else l = r.features;
      } catch (e) { batiments.etat = 'indisponibles'; batiments.erreur = e.message; }
    }
    if (l) {
      batiments.etat = 'retires'; batiments.nombre = l.length;
      for (const f of l) {
        if (!f.geometry) continue;
        const g = G.valide(G.depuis(geomL93(f.geometry))), b = { g, e: env(g) };
        for (const t of tuilesDe(b.e)) { let q = batiParTuile.get(t); if (!q) batiParTuile.set(t, q = []); q.push(b); }
      }
    }
  }
  top('batiments');
  const nbDeduites = base.filter(b => b.dansParc).length;
  const kmDeduites = base.filter(b => b.dansParc).reduce((s, b) => s + b.km, 0);
  top('voies');
  await pause();

  // --- Domaine non cadastré (R15) : les petits trous du cadastre (< 100 m²) sont des défauts de calage -------
  progres({ etape: 'preparation', pct: 55, message: 'Terrains sans parcelle (domaine public)' });
  const H = diff(C, Ptout);
  const nonCadastreHa = aire(H) / 1e4;
  const petits = G.parties(H).filter(c => aire(c) < SEUIL_TROU_M2).map(G.clone);
  const PT = unir(petits);
  const tPetits = vide(PT) ? new Map() : tuiler(PT);
  detruire(H);
  const tP = tuiler(Ptout);
  top('domaine_public');
  await pause();

  // --- Une hypothèse : voies sans classement dans une parcelle présumées privées (true) ou communales (false) --
  const evaluer = async (hypPrivees, { geometries, pct0 = 0, pct1 = 100 }) => {
    const troncons = [];
    const ignores = {};        // km écartés faute de largeur, par catégorie
    const kmCat = {}, kmSansLargeur = {}, kmNature = {};
    const idx = new IndexSegments();
    const cles = new Map();          // clé -> { cle, cat, resp, gest, obl? }
    const enrCle = (cle, cat, resp, gest, obl, route = null) => { if (!cles.has(cle)) cles.set(cle, { cle, cat, resp, gest, obl, route }); return cle; };
    const vp = { ouvertes_km: 0, fermees_km: 0, fermees_desservantes_km: 0, fermees_sans_construction_km: 0,
      deduites_troncons: 0, deduites_km: 0 };

    // 1. Statut de chaque tronçon selon l'hypothèse
    const fiches = base.map(b => {
      let { cat, resp, gest } = b.cl;
      let statut = 'public';
      const prive = b.cl.prive || (hypPrivees && b.dansParc ? 'deduite' : null);
      if (prive) {
        statut = b.cl.ouvert && prive !== 'restreint' ? 'prive_ouvert' : 'prive_ferme';
        if (prive === 'deduite') { vp.deduites_troncons++; vp.deduites_km += b.km; }
      }
      if (statut === 'prive_ouvert') {
        // R4 et R16 : une voie privée ouverte à la circulation publique suit la règle des voies ouvertes ;
        // l'obligé est son propriétaire. Largeur propre si l'arrêté en donne une, sinon celle de sa catégorie.
        if (params.largeurs.voie_privee_ouverte !== null && params.largeurs.voie_privee_ouverte !== undefined) cat = 'voie_privee_ouverte';
        resp = 'prive_voie'; gest = 'Voies privées ouvertes au public (propriétaire de la voie, présumé)';
        vp.ouvertes_km += b.km;
      } else if (statut === 'prive_ferme') {
        cat = 'voie_privee_acces'; resp = 'desservi'; gest = 'Propriétaires des constructions desservies';
        vp.fermees_km += b.km;
      }
      return { b, cat, resp, gest, statut };
    });

    // 2. Composantes connexes des voies privées (même statut), par leurs extrémités communes
    const composante = (statut) => {
      const parent = new Map();
      const trouver = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
      const joindre = (a, b2) => { const ra = trouver(a), rb = trouver(b2); if (ra !== rb) parent.set(ra, rb); };
      const ids = new Map();
      for (const f of fiches) {
        if (f.statut !== statut) continue;
        const k0 = `t${f.b.id}`;
        if (!parent.has(k0)) parent.set(k0, k0);
        for (const n of f.b.bouts) { if (!parent.has(n)) parent.set(n, n); joindre(k0, n); }
      }
      for (const f of fiches) if (f.statut === statut) ids.set(f, trouver(`t${f.b.id}`));
      return ids;
    };
    const compOuvertes = composante('prive_ouvert');
    for (const [f, c] of compOuvertes) f.cle = `prive_ouvert|${c}`;
    // R7 : une voie privée non ouverte n'a de bande que si elle dessert une construction ; obligé = le propriétaire
    // de cette construction. Construction desservie = celle dont la zone des 50 m touche la voie (la plus proche
    // de l'axe), étendue à toute la composante de voies privées qui y mène.
    const compFermees = composante('prive_ferme');
    const parComp = new Map();
    for (const [f, c] of compFermees) {
      let l = parComp.get(c); if (!l) parComp.set(c, l = []); l.push(f);
      const cands = [];
      for (const t of tuilesDe(f.b.e)) for (const o of oblParTuile.get(t) || []) {
        if (cands.includes(o) || !recouvre(o.e, f.b.e) || !intersecte(o.g, f.b.gl)) continue;
        cands.push(o);
      }
      if (cands.length) {
        const pt = geos.GEOSInterpolateNormalized(f.b.gl, 0.5); const { x, y } = G.xy(pt); detruire(pt);
        cands.sort((u, v) => (u.origine.length ? distPolygones(x, y, u.origine) : 1e9) - (v.origine.length ? distPolygones(x, y, v.origine) : 1e9));
        f.obl = cands[0];
      }
    }
    for (const [, l] of parComp) {
      const compte = new Map();
      for (const f of l) if (f.obl) compte.set(f.obl, (compte.get(f.obl) || 0) + 1);
      const majo = [...compte.entries()].sort((u, v) => v[1] - u[1])[0]?.[0] || null;
      for (const f of l) {
        if (!f.obl) f.obl = majo;
        if (f.obl) { f.cle = `voie_privee_acces|${f.obl.id}`; vp.fermees_desservantes_km += f.b.km; } else vp.fermees_sans_construction_km += f.b.km;
      }
    }

    // 3. Bandes : largeur de l'arrêté, plafonnée ; nœuds partagés par deux tronçons de même catégorie (bouts ronds)
    const noeudsCat = new Map();
    for (const f of fiches) {
      if (f.statut === 'prive_ferme' && !f.obl) continue;
      for (const n of f.b.bouts) { const k = `${f.cat}|${n}`; noeudsCat.set(k, (noeudsCat.get(k) || 0) + 1); }
    }
    for (const f of fiches) {
      const { b, cat } = f;
      kmCat[cat] = (kmCat[cat] || 0) + b.km;
      kmNature[b.nature] = (kmNature[b.nature] || 0) + b.km;
      if (b.absent) kmSansLargeur[cat] = (kmSansLargeur[cat] || 0) + b.km;
      if (f.statut === 'prive_ferme' && !f.obl) continue; // R7 : ne dessert aucune construction, pas de bande
      const L0 = largeurAppliquee(cat, params.largeurs);
      if (L0 === null || L0 === undefined || L0 === '' || Number.isNaN(Number(L0))) {
        ignores[cat] = (ignores[cat] || 0) + b.km;
        continue;
      }
      const L = Math.min(Number(L0), PLAFOND_LEGAL_M);
      const route = params.etiquettes && b.route?.numero && !f.cle ? b.route : null;   // une ligne par route, et ses bretelles à part
      const cle = enrCle(f.cle || `${cat}|${f.gest}${route ? `|${route.numero}|${route.bretelle ? 1 : 0}` : ''}`, cat, f.resp, f.gest, f.obl || null, route);
      if (L <= 0) continue; // largeur nulle : gabarit seul, pas de bande
      // Départ : bord de l'enrobé, ou de l'accotement si l'arrêté mesure de là et qu'il est plus loin.
      const acc = accotementDe(cat), depart = b.demi + departAuBord(b.debord, acc), portee = depart + L;
      const morceaux = b.profil ? morceauxDuProfil(b.ls, b.profil, b.demi, acc, b.debord) : null;
      if (morceaux) for (const m of morceaux) idx.ajouter(cle, m.l, m.bord);
      else for (const l of b.ls) idx.ajouter(cle, l, b.demi + b.debord);
      // Les extrémités partagées avec un tronçon de même catégorie gardent un joint rond (pas de brèche aux
      // jonctions) ; les extrémités libres (impasse, fin de chemin, passage à une voie exclue) sont plates (I2).
      const partage = c => (noeudsCat.get(`${cat}|${c[0].toFixed(2)},${c[1].toFixed(2)}`) || 0) >= 2;
      const noeuds = [];
      if (!morceaux) b.ls.forEach(l => { for (const c of [l[0], l[l.length - 1]]) if (partage(c)) noeuds.push(c); });
      else {
        // Enrobé mesuré : un tampon par morceau, l'axe décalé au milieu des deux départs.
        const bouts = b.ls.map(l => [l[0], l[l.length - 1]]); let n = 0;
        for (const m of morceaux) {
          m.g = G.depuis({ type: 'LineString', coordinates: m.l }); m.portee = m.depart + L; m.noeuds = [];
          if (m.debut && partage(bouts[n][0])) m.noeuds.push(m.l[0]);
          if (m.fin) { if (partage(bouts[n][1])) m.noeuds.push(m.l[m.l.length - 1]); n++; }
        }
      }
      const large = b.demi + departAuBord(b.debordMax, acc) + L;
      troncons.push({ g: b.gl, nom: b.nom, cle, cat, depart, portee: morceaux ? large : portee, noeuds, morceaux, e: elargir(b.e, large + 1) });
    }
    const troncParTuile = new Map();
    for (const tr of troncons) for (const t of tuilesDe(tr.e)) { let l = troncParTuile.get(t); if (!l) troncParTuile.set(t, l = []); l.push(tr); }
    const bandeTroncon = x => {
      const parts = [];
      for (const m of x.morceaux || [x]) {
        parts.push(tamponPlat(m.g, m.portee));
        for (const [cx, cy] of m.noeuds) { const p = G.point(cx, cy); parts.push(tampon(p, m.portee)); detruire(p); }
      }
      return parts.length === 1 ? parts[0] : unir(parts);
    };
    const chausseeTroncon = x => (x.morceaux ? unir(x.morceaux.map(m => tampon(m.g, m.depart))) : tampon(x.g, x.depart));

    // 4. Calcul par tuile : bandes, partage public / parcelles, attribution (R4, R7, R11 à R16)
    const totaux = {};            // resp -> m²
    const croise = {};            // resp -> cat -> m²
    const parGestionnaire = {};   // clé -> m²
    const statsCat = {};          // cat -> { bande_m2, public_m2 }
    const parRegle = {};
    const enrParcelles = new Map();
    const morceauxCarte = [];     // GeoJSON WGS84
    let bandesHorsChaussee = 0, bandesZone = 0, publicM2 = 0, aIdentM2 = 0, parcellesM2 = 0, borneM2 = 0, terrePleinM2 = 0, batiM2 = 0;
    const parVoisin = {};         // terrain sans parcelle, gestionnaire à confirmer : clé de la voie voisine -> m²
    let celluleGrille = 0, piecesGrille = 0;

    const enrParcelle = pa => {
      let r = enrParcelles.get(pa.idu);
      if (!r) enrParcelles.set(pa.idu, r = { pa, m2: {}, total: 0, gest: new Set(), regles: new Set(), voisins: new Set(), mention: '', voies: new Map() });
      return r;
    };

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
      const pT = tP.get(t);
      const carte = new Map(); // `${resp}|${cat}|${regle}` -> [geom]
      const comptes = new Map(); // la même clé -> m² comptés (le partage sur la grille dessine un peu moins qu'il ne compte)
      const ajouter = (resp, cat, g, regle, m2, parc, cle, voisin, voieVoisine = null) => {
        if (m2 < SEUIL_M2) { detruire(g); return; }
        totaux[resp] = (totaux[resp] || 0) + m2;
        (croise[resp] ||= {})[cat] = ((croise[resp] || {})[cat] || 0) + m2;
        parRegle[regle] = (parRegle[regle] || 0) + m2;
        if (cle && resp !== 'proprietaire' && resp !== 'tiers') parGestionnaire[cle] = (parGestionnaire[cle] || 0) + m2;
        if (parc) {
          const r = enrParcelle(parc);
          r.m2[resp] = (r.m2[resp] || 0) + m2;
          r.regles.add(regle);
          if (cle && resp !== 'proprietaire' && resp !== 'tiers') r.gest.add(cles.get(cle).gest);
          if (voisin) voisin.forEach(v => r.voisins.add(v));
        }
        if (voieVoisine) parVoisin[voieVoisine] = (parVoisin[voieVoisine] || 0) + m2;
        if (geometries && g) { const k = `${resp}|${cat}|${regle}|${voieVoisine ? cles.get(voieVoisine).gest : ''}${params.etiquettes ? `|${cle || ''}\t${parc?.idu || ''}` : ''}`; let l = carte.get(k); if (!l) carte.set(k, l = []); l.push(g); if (params.etiquettes) comptes.set(k, (comptes.get(k) || 0) + m2); } else detruire(g);
      };

      // 4.1 Chaussées jusqu'au bord de l'enrobé, ou de l'accotement quand l'arrêté mesure de là (retirées, bouts ronds), et bandes par clé (bouts plats)
      const CH = unir(trs.map(chausseeTroncon));
      const pleins = (terrePleinParTuile.get(t) || []).filter(x => recouvre(x.e, rt));
      const TP = pleins.length ? unir(pleins.map(x => x.g), true) : null;
      const batis = (batiParTuile.get(t) || []).filter(x => recouvre(x.e, rt));
      const BA = batis.length ? unir(batis.map(x => x.g), true) : null;
      const parCle = new Map();
      for (const x of trs) { let l = parCle.get(x.cle); if (!l) parCle.set(x.cle, l = []); l.push(x); }
      const Bk = new Map();
      const avantZone = [], auPlein = [], auBati = [];
      for (const [cle, l] of parCle) {
        const U = unir(l.map(bandeTroncon));
        const U2 = inter(U, R); detruire(U);
        let Bnz = diff(U2, CH); detruire(U2);
        const cat = cles.get(cle).cat;
        for (const [X, retires] of [[TP, auPlein], [BA, auBati]]) if (X && intersecte(Bnz, X)) {
          if (czT) { const i = inter(Bnz, X); const z = inter(i, czT); detruire(i); if (aire(z) >= SEUIL_M2) retires.push(z); else detruire(z); }
          const r2 = diff(Bnz, X); detruire(Bnz); Bnz = r2;
        }
        // I4 : « dans la limite du domaine public » : la bande s'arrête au non-cadastré.
        if (params.bornes?.[catLargeur(cat)] && pT) {
          const avant = aire(Bnz);
          const r2 = diff(Bnz, pT); detruire(Bnz); Bnz = r2;
          borneM2 += avant - aire(Bnz);
        }
        avantZone.push(Bnz);
        if (!czT) continue;
        const b = inter(Bnz, czT);
        if (vide(b) || aire(b) < SEUIL_M2) { detruire(b); continue; }
        Bk.set(cle, { g: b, e: env(b), cat });
      }
      const cT = tC.get(t);
      if (cT) { const u = unir(avantZone); const i = inter(u, cT); bandesHorsChaussee += aire(i); detruire(u, i); } else detruire(...avantZone);
      detruire(CH, TP, BA);
      if (auPlein.length) { const u = unir(auPlein); terrePleinM2 += aire(u); detruire(u); }
      if (auBati.length) { const u = unir(auBati); batiM2 += aire(u); detruire(u); }
      lap('bandes');
      if (!Bk.size) { detruire(R); fait++; continue; }
      for (const [, v] of Bk) { const c = (statsCat[v.cat] ||= { bande_m2: 0, public_m2: 0 }); c.bande_m2 += aire(v.g); }
      const BT = unir([...Bk.values()].map(v => v.g), true);
      bandesZone += aire(BT);
      const prepBT = geos.GEOSPrepare(BT);
      const envBT = env(BT);
      const catDe = cle => cles.get(cle).cat;
      // R16 : une voie privée ouverte appartient aux propriétaires des parcelles que traverse SON axe (composante).
      const axesPrives = new Map();
      for (const x of trs) if (cles.get(x.cle).resp === 'prive_voie') { let l = axesPrives.get(x.cle); if (!l) axesPrives.set(x.cle, l = []); l.push(G.clone(x.g)); }
      const prepPrives = [...axesPrives].map(([cle, l]) => { const u = unir(l); return { cle, u, p: geos.GEOSPrepare(u) }; });
      const traversees = new Map(); // idu -> Set(clé)
      const traverse = (pa, cle) => {
        let s = traversees.get(pa.idu);
        if (!s) { s = new Set(prepPrives.filter(x => geos.GEOSPreparedIntersects(x.p, pa.g) === 1).map(x => x.cle)); traversees.set(pa.idu, s); }
        return s.has(cle);
      };
      const respDe = (cle, parc) => {
        const c = cles.get(cle);
        if (parc && c.resp === 'prive_voie' && traverse(parc, cle)) return 'proprietaire';
        if (parc && c.resp === 'desservi' && c.obl && c.obl.idpar.has(parc.idu)) return 'proprietaire';
        return c.resp;
      };

      // Attribution d'une région couverte par plusieurs obligations (arrangement, puis grille au plus proche).
      // vers : à qui remettre chaque pièce (par défaut, au responsable de l'obligation).
      const attribuer = (obls, parc, regleSeule, reglePartage = 'R14', vers = donner) => {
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
          if (pc.ids.length === 1) { vers(obls[pc.ids[0]], pc.g, a, parc, regleSeule); continue; }
          // Plusieurs obligations : chacune prend les parties les plus proches de son origine (L131-13 al. 2).
          piecesGrille++;
          const cands = pc.ids.map(k => obls[k]);
          const dist = cands.map(ob => (ob.type === 'voie'
            ? (x, y) => idx.distance(x, y, ob.cle)
            : (ob.o.origine.length ? (x, y) => distPolygones(x, y, ob.o.origine) : () => Infinity)));
          const tg = Date.now();
          const parts = partager(pc.g, dist);
          chrono.grille += Date.now() - tg; tc += Date.now() - tg;
          parts.forEach((pt, k) => { if (pt.m2 > 0) vers(cands[k], pt.g, a * pt.part, parc, reglePartage, pc.g); else detruire(pt.g); });
          detruire(pc.g);
        }
      };
      const regleVoie = (cle, resp, regle) => {
        if (resp === 'proprietaire') return 'R13';
        const r = cles.get(cle).resp;
        if (r === 'desservi' && regle !== 'R14') return 'R7';
        if (r === 'prive_voie' && regle === 'R11') return 'R16';
        return regle;
      };
      // Quelles voies de la commune bordent la parcelle (pour nommer la voie dans ses courriers) : m² par nom, '' sans nom.
      const bandesNommees = new Map();
      const noterVoies = (parc, cle, g) => {
        const voies = enrParcelle(parc).voies, e = env(g);
        for (const x of trs) if (x.cle === cle && recouvre(x.e, e)) {
          let b = bandesNommees.get(x); if (!b) bandesNommees.set(x, b = tampon(x.g, x.portee));
          if (!intersecte(b, g)) continue;
          const i = inter(b, g), a = aire(i); detruire(i);
          if (a >= SEUIL_M2) voies.set(x.nom, (voies.get(x.nom) || 0) + a);
        }
      };
      // piece : le terrain partagé d'où vient g (le partage sur la grille ne rend sa forme que pour la carte).
      const donner = (ob, g, m2, parc, regle, piece = g) => {
        if (ob.type === 'voie') {
          const resp = respDe(ob.cle, parc);
          if (resp === 'commune' && parc && m2 >= SEUIL_M2) noterVoies(parc, ob.cle, piece);
          ajouter(resp, catDe(ob.cle), g, regleVoie(ob.cle, resp, regle), m2, parc, ob.cle);
        }
        else ajouter('tiers', ob.cat, g, regle, m2, parc, null, ob.o.idpar);
      };
      // Terrain sans parcelle dont le gestionnaire reste à confirmer : on dit quelle voie passe le plus près.
      const rapprocher = (ob, g, m2) => ajouter('a_identifier', 'non_cadastre', g, 'R15', m2, null, null, null, ob.cle);
      // Partage d'une pièce sur une grille de 2 m : chaque cellule va à l'origine la plus proche.
      const partager = (g, dist) => {
        const polys = polygonesDe(G.versGJ(g));
        const n = dist.length;
        const comptes = new Float64Array(n);
        const runs = Array.from({ length: n }, () => []);
        const ex = [Infinity, Infinity, -Infinity, -Infinity];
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
          if (geometries) {
            const u = unir(runs[c].map(r => rect(...r)));
            geom = inter(u, g); detruire(u);
          }
          return { part: comptes[c] / total, m2: comptes[c], g: geom };
        });
      };

      // 4.2 Terrain sans parcelle de la tuile (R15, I5) : au gestionnaire de la voie, sur toute la largeur de la bande (talus
      // compris). Près de la chaussée, il va à la voie la plus proche. Plus loin, il reste « à confirmer » là où les bandes de
      // deux gestionnaires se touchent, ou si le gestionnaire de la voie n'est pas connu.
      let PUB = pT ? diff(BT, pT) : G.clone(BT);
      const aPub = aire(PUB);
      publicM2 += aPub;
      if (aPub >= SEUIL_M2) {
        const emp = (empParTuile.get(t) || []).filter(b => recouvre(elargir(b.e, b.demiEmp), rt));
        const EMP = emp.length ? unir(emp.map(b => tampon(b.gl, b.demiEmp))) : G.videPoly();
        let ai = diff(PUB, EMP);
        detruire(EMP);
        const pt = tPetits.get(t);
        if (pt && !vide(ai)) { const r2 = diff(ai, pt); detruire(ai); ai = r2; }
        const m2 = aire(ai);
        if (m2 >= SEUIL_M2) {
          const r2 = diff(PUB, ai); detruire(PUB); PUB = r2;
          const voies = [], parGest = new Map();
          for (const [cle, v] of Bk) {
            if (!intersecte(v.g, ai)) continue;
            const g = inter(v.g, ai);
            if (aire(g) < SEUIL_M2) { detruire(g); continue; }
            const c = cles.get(cle); // une voie privée n'a pas de gestionnaire public : elle ne prend pas ce terrain
            const o = { type: 'voie', cle, g, gest: RESPONSABLES_PUBLICS_VOIE.includes(c.resp) ? gestionnaireDe(c) : null };
            voies.push(o);
            if (o.gest) { let l = parGest.get(o.gest); if (!l) parGest.set(o.gest, l = []); l.push(o.g); }
          }
          let vu = null, conflit = G.videPoly(); // conflit : là où deux gestionnaires se touchent
          for (const l of parGest.values()) {
            const u = unir(l, true);
            if (!vu) { vu = u; continue; }
            const i = inter(vu, u), c2 = unir([conflit, i]), v2 = unir([vu, u]);
            conflit = c2; vu = v2;
          }
          const surs = [], doutes = [];
          for (const o of voies) {
            const reste = o.gest ? diff(o.g, conflit) : vu ? diff(o.g, vu) : G.clone(o.g), commun = o.gest ? inter(o.g, conflit) : null;
            if (aire(reste) >= SEUIL_M2) (o.gest ? surs : doutes).push({ type: 'voie', cle: o.cle, g: reste }); else detruire(reste);
            if (commun) { if (aire(commun) >= SEUIL_M2) doutes.push({ type: 'voie', cle: o.cle, g: commun }); else detruire(commun); }
          }
          for (const o of surs) statsCat[catDe(o.cle)].public_m2 += aire(o.g);
          if (surs.length) attribuer(surs, null, 'R15', 'R15');
          if (doutes.length) attribuer(doutes, null, 'R15', 'R15', (ob, g, a2) => { aIdentM2 += a2; rapprocher(ob, g, a2); });
          for (const o of [...voies, ...surs, ...doutes]) detruire(o.g);
          detruire(ai, conflit, vu);
        } else detruire(ai);
        const obls = [];
        for (const [cle, v] of Bk) {
          if (!intersecte(v.g, PUB)) continue;
          const g = inter(v.g, PUB);
          const a2 = aire(g);
          if (a2 < SEUIL_M2) { detruire(g); continue; }
          statsCat[v.cat].public_m2 += a2;
          obls.push({ type: 'voie', cle, g });
        }
        if (obls.length === 1) donner(obls[0], obls[0].g, aire(obls[0].g), null, 'R15');
        else if (obls.length) { attribuer(obls, null, 'R15'); obls.forEach(o => detruire(o.g)); }
      }
      detruire(PUB);

      lap('public');
      // 4.3 Les parcelles de la tuile
      const obT = oblParTuile.get(t) || [];
      for (const pa of parcellesParTuile.get(t) || []) {
        if (!recouvre(pa.e, envBT) || !recouvre(pa.e, rt)) continue;
        if (geos.GEOSPreparedIntersects(prepBT, pa.g) !== 1) continue;
        let bP = inter(BT, pa.g);
        let a = aire(bP);
        if (a < SEUIL_M2) { detruire(bP); continue; }
        parcellesM2 += a;
        const rec = enrParcelle(pa);
        rec.total += a;
        const clesP = [];
        for (const [cle, v] of Bk) if (recouvre(v.e, pa.e) && intersecte(v.g, bP)) clesP.push(cle);
        clesP.sort((u, v) => (PRIORITE[catDe(u)] ?? 99) - (PRIORITE[catDe(v)] ?? 99));
        const catDom = clesP.length ? catDe(clesP[0]) : 'communale';
        // Parcelle au nom de l'État ou de la société d'autoroute, au bord de sa propre route : propriétaire et gestionnaire
        // ne font qu'un, la bande de cette route est au gestionnaire (L131-13 al. 1).
        const domaine = domaines.get(pa.idu);
        const siennes = domaine ? clesP.filter(cle => estASaRoute(domaine, cles.get(cle))) : [];
        if (siennes.length) {
          const obls = siennes.map(cle => ({ type: 'voie', cle, g: inter(Bk.get(cle).g, bP) }));
          const u = unir(obls.map(o => o.g), true), r2 = diff(bP, u);
          detruire(bP, u); bP = r2;
          rec.mention = domaine.mention;
          attribuer(obls, pa, REGLE_DOMAINE, REGLE_DOMAINE); obls.forEach(o => detruire(o.g));
          a = aire(bP);
          if (a < SEUIL_M2) { detruire(bP); continue; }
        }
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
      for (const x of prepPrives) { geos.GEOSPreparedGeom_destroy(x.p); detruire(x.u); }
      detruire(BT, R, ...bandesNommees.values());
      for (const [, v] of Bk) detruire(v.g);

      lap('parcelles');
      // 4.4 Géométries de la tuile pour la carte
      if (geometries) {
        for (const [k, l] of carte) {
          const [resp, cat, regle, voisine, ...suite] = k.split('|');
          const u = unir(l);
          const s2 = geos.GEOSTopologyPreserveSimplify(u, 0.2) || G.clone(u);
          const polys = polygonesDe(G.versGJ(s2));
          const m2 = aire(u);
          detruire(u, s2);
          if (!polys.length) continue;
          morceauxCarte.push({ type: 'Feature', properties: { responsable: resp, categorie: cat, regle, m2: Math.round(m2),
            ...(voisine ? { voie_voisine: voisine } : {}), ...(regle === REGLE_DOMAINE ? { mention: MENTION_DOMAINE } : {}), ...(params.etiquettes ? { ...etiquette(cles, suite.join('|')), m2_compte: Math.round(comptes.get(k) * 10) / 10 } : {}) },
            geometry: { type: 'MultiPolygon', coordinates: deprojeter(polys) } });
        }
      }
      lap('carte');
      fait++;
      if (fait % 4 === 0 || fait === tuilesAFaire.length) {
        progres({ etape: 'calcul', pct: Math.round(pct0 + ((pct1 - pct0) * fait) / tuilesAFaire.length),
          message: `Partie ${fait} sur ${tuilesAFaire.length}${pct0 > 0 ? ' (autre hypothèse)' : ''}` });
        await pause();
      }
    }
    for (const x of troncons) detruire(...(x.morceaux || []).map(m => m.g));
    return { totaux, croise, parGestionnaire, statsCat, parRegle, enrParcelles, morceauxCarte, cles, ignores, kmCat,
      kmSansLargeur, kmNature, vp, chrono, bandesHorsChaussee, bandesZone, publicM2, aIdentM2, parcellesM2, borneM2, terrePleinM2, batiM2, parVoisin,
      celluleGrille, piecesGrille };
  };

  const hyp = !!params.voiesDansParcellePrivees;
  const comparer = params.comparer !== false && nbDeduites > 0;
  const E = await evaluer(hyp, { geometries: params.geometries, pct0: 0, pct1: comparer ? 70 : 100 });
  top('tuiles');
  temps.detail_tuiles = E.chrono;
  let E2 = null;
  if (comparer) {
    E2 = await evaluer(!hyp, { geometries: false, pct0: 70, pct1: 100 });
    top('comparaison');
  }
  // Pour le calcul de tout un réseau : l'axe des routes nationales et des autoroutes, avec ce que le moteur en a compris.
  const axes = params.etiquettes ? base.filter(b => b.route && ['etat', 'concessionnaire'].includes(b.cl.resp)).map(({ route: { numero, ...reste }, cl, nature, demi, km, ls, debord, profil }) => {
    const acc = accotementDe(cl.cat);   // et la chaussée retirée : ligne et demi-largeur de chaque morceau
    return { ...reste, route: numero, gest: cl.gest, cat: cl.cat, nature, demi, km, lignes: ls,
      departs: profil ? morceauxDuProfil(ls, profil, demi, acc, debord).map(m => [m.depart, m.l]) : ls.map(l => [demi + departAuBord(debord, acc), l]) };
  }) : null;
  for (const b of base) detruire(b.gl);
  detruire(...new Set([...terrePleinParTuile.values(), ...batiParTuile.values()].flat().map(x => x.g)));

  // --- Avertissements -------------------------------------------------------------------------------------
  for (const [cat, km] of Object.entries(E.ignores)) {
    if (km <= 0.05) continue;
    if (cat === 'voie_privee_acces') avert.push(`Voies privées d’accès aux constructions : ${km.toFixed(1).replace('.', ',')} km sans `
      + 'bande dans l’arrêté (seul le passage des véhicules est à dégager, ou la largeur n’est pas connue) : non calculées.');
    else avert.push(`${LIBELLES_CATEGORIES[cat].split(' (')[0]} : ${km.toFixed(1).replace('.', ',')} km dont l'arrêté ne donne pas la largeur, `
      + 'non calculés. Saisissez la largeur en section 3 pour les inclure.');
  }
  if (E.vp.fermees_sans_construction_km > 0.05) avert.push(`${E.vp.fermees_sans_construction_km.toFixed(1).replace('.', ',')} km de voies `
    + 'privées non ouvertes au public ne desservent aucune construction connue : pas de bande.');
  if (nbDeduites) avert.push(`${kmDeduites.toFixed(1).replace('.', ',')} km de voies sans classement (${nbDeduites} morceaux) passent dans une `
    + `parcelle. ${hyp ? 'Ils sont comptés comme voies privées (case cochée dans les réglages avancés, section 4)' : 'Ils restent comptés comme voies de la commune (case décochée dans les réglages avancés, section 4)'} ; `
    + `c’est une déduction, que faussent le décalage entre la carte des voies et le cadastre et les chemins ruraux qui ont une parcelle : ` + (comparer ? 'les deux hypothèses sont comparées dans les résultats.' : 'cochez « Calculer aussi l’autre hypothèse » pour les comparer.'));
  if (E.borneM2 > 1) avert.push(`${(E.borneM2 / 1e4).toFixed(2).replace('.', ',')} ha de bandes s’arrêtent à la limite du domaine public, `
    + 'comme le prévoit l’arrêté pour ces catégories : la part sur les parcelles privées est retirée.');
  const kmB = v => v.toFixed(1).replace('.', ',');
  if (kmBretelles.table + kmBretelles.contact + kmBretelles.aucun > 0.05) avert.push('Bretelles dont l’IGN ne donne pas le gestionnaire : '
    + `${kmB(kmBretelles.table)} km rattachés à leur route par la table du ministère chargé des transports, ${kmB(kmBretelles.contact)} km par simple contact `
    + `(à confirmer), ${kmB(kmBretelles.aucun)} km sans gestionnaire connu (« gestionnaire à confirmer », jamais la commune par défaut ; largeur des voies communales faute de mieux).`
    + (donnees.bretelles ? '' : ' La table du ministère n’a pas été reçue : seul le contact a joué.'));
  if (E.terrePleinM2 > 1) avert.push(`Terre-plein central des routes à chaussées séparées : ${kmB(E.terrePleinM2 / 1e4)} ha retirés (terrain entre deux `
    + `chaussées de la même route, à moins de ${ECART_MAX} m l’une de l’autre) : les arrêtés comptent la bande de part et d’autre de la voie. `
    + 'Des arbres y sont parfois traités, mais hors obligation légale de débroussaillement.');
  avert.push(batiments.etat === 'retires' ? `Surface occupée par les bâtiments, d’après la carte de l’IGN : ${kmB(E.batiM2 / 1e4)} ha retirés de la surface soumise.`
    : `La surface occupée par les bâtiments est encore comptée dans la surface soumise${batiments.etat === 'indisponibles' ? ` : ils n’ont pas été reçus (${batiments.erreur})`
      : batiments.etat === 'trop_lourds' ? ` : les charger demanderait environ ${kmB(batiments.mo)} Mo` : ''}. Pour la retirer, cochez « Ne pas compter les bâtiments » dans les réglages avancés (section 4), puis relancez le calcul.`);
  const routesEtat = [...E.cles.values()].some(c => c.resp === 'etat' || c.resp === 'concessionnaire');
  if (routesEtat && !donnees.domaineRoutier) avert.push('Parcelles au nom de l’État ou de la société d’autoroute : inconnues pour ce département dans '
    + 'nos données. Au bord des autoroutes et des nationales, elles peuvent être comptées à tort « au propriétaire ».');
  const cats = Object.keys(params.references || {}).filter(c => params.references[c] === 'plateforme' && params.largeurs[c] !== null && params.largeurs[c] !== undefined);
  if (cats.length && Number(params.accotement) > 0) avert.push(`Bande mesurée depuis le bord de l’accotement `
    + `(${cats.map(c => LIBELLES_CATEGORIES[c].split(' (')[0]).join(', ')}) : la bande `
    + `commence ${String(params.accotement).replace('.', ',')} m après le bord de chaussée que donne l’IGN, ou au bord de l’enrobé s’il est plus loin ; cet accotement n’est pas compté.`);
  const connus = Object.entries(kmDebord).filter(([t, km]) => km > 0.05 && Number(params.debords[t]) > 0);
  if (connus.length) avert.push(`Bord de l’enrobé : la bande commence après la bande d’arrêt et les accotements revêtus, que la largeur de chaussée donnée par l’IGN ne compte pas (${connus
    .map(([t]) => `${TYPES_DEBORD[t].toLowerCase()} : ${String(params.debords[t]).replace('.', ',')} m`).join(' ; ')}). Valeurs mesurées sur la carte d’occupation du sol de l’IGN, réglables. `
    + 'Routes départementales et voies communales : pas de mesure, rien n’est ajouté.');
  if (G.erreurs.n) avert.push(`Le calcul a échoué sur ${G.erreurs.n} petit(s) morceau(x) de terrain : `
    + 'quelques surfaces peuvent manquer.');

  // --- Résultats ------------------------------------------------------------------------------------------
  const listeParcelles = [];
  let touchees = 0, touchees10 = 0;
  for (const [, r] of E.enrParcelles) {
    if (r.total < 1) continue;
    touchees++; if (r.total >= 10) touchees10++;
    const m = r.m2;
    const gest = RESPONSABLES_PUBLICS_VOIE.reduce((s2, k) => s2 + (m[k] || 0), 0);
    listeParcelles.push({
      idu: r.pa.idu, section: r.pa.section, numero: r.pa.numero, contenance: r.pa.contenance,
      zoneU: r.pa.zoneU,
      m2_total: r.total,
      m2_gestionnaire: gest,
      m2_proprietaire: m.proprietaire || 0,
      m2_voisin: m.tiers || 0,
      m2_voie_privee: (m.prive_voie || 0) + (m.desservi || 0),
      par_responsable: m,
      gestionnaires: [...r.gest].join(' ; '),
      mention: r.mention,
      // Voies de la commune qui bordent la parcelle, de la plus longue à la plus courte ; '' : une voie sans nom connu.
      voies_commune: [...r.voies].filter(([, a], _, l) => a >= 1 && a >= 0.1 * Math.max(...l.map(x => x[1]))).sort((a, b) => b[1] - a[1]).map(([v]) => v),
      regles: [...r.regles].sort().join(', '),
      parcelles_voisines_origine: [...r.voisins].slice(0, 12).join(', '),
      geometry: r.pa.wgs,
    });
  }
  listeParcelles.sort((a, b) => (a.section || '').localeCompare(b.section || '') || Number(a.numero) - Number(b.numero));
  const ha = v => Math.round((v / 1e4) * 100) / 100;
  const r1 = v => Math.round(v * 10) / 10;
  // Gestionnaires : regroupés par (catégorie, responsable, gestionnaire) ; les voies privées ont une clé par
  // composante ou par construction desservie, ramenée ici à une ligne.
  const gestM = new Map();
  for (const c of E.cles.values()) {
    const k = `${c.cat}|${c.resp}|${c.gest}`;
    const g = gestM.get(k) || { cle: k, cat: c.cat, resp: c.resp, gest: c.gest, m2: 0 };
    g.m2 += E.parGestionnaire[c.cle] || 0;
    gestM.set(k, g);
  }
  const gestionnaires = [...gestM.values()].map(g => ({ cle: g.cle, cat: g.cat, resp: g.resp, gest: g.gest,
    libelle_resp: RESPONSABLES[g.resp], ha: ha(g.m2) })).filter(c => c.ha > 0).sort((a, b) => b.ha - a.ha);
  // Terrain sans parcelle, gestionnaire à confirmer : par voie voisine, pour aider à trancher.
  const voisinM = new Map();
  for (const [cle, m2] of Object.entries(E.parVoisin)) {
    const c = E.cles.get(cle), k = `${c.cat}|${c.resp}|${c.gest}`;
    const g = voisinM.get(k) || { cat: c.cat, resp: c.resp, gest: c.gest, m2: 0 }; g.m2 += m2; voisinM.set(k, g);
  }
  const aConfirmer = [...voisinM.values()].map(({ m2, ...g }) => ({ ...g, ha: ha(m2) })).filter(g => g.ha > 0).sort((a, b) => b.ha - a.ha);
  const resumeHyp = (X, id) => ({ id, libelle: id === 'privees'
    ? 'Voies sans classement dans une parcelle présumées privées'
    : 'Voies sans classement dans une parcelle présumées communales',
  total_ha: ha(X.bandesZone),
  par_responsable_ha: Object.fromEntries(Object.entries(X.totaux).map(([k, v]) => [k, ha(v)])) });
  const comparaison = comparer ? {
    option_retenue: hyp ? 'privees' : 'communaux',
    troncons_deduits: nbDeduites, km_deduits: r1(kmDeduites),
    hypotheses: hyp ? [resumeHyp(E, 'privees'), resumeHyp(E2, 'communaux')] : [resumeHyp(E2, 'privees'), resumeHyp(E, 'communaux')],
  } : null;
  temps.total = Date.now() - T0;
  progres({ etape: 'calcul', pct: 100, message: 'Calcul terminé' });

  return {
    vide: false,
    commune: { ...commune, surface_ha: ha(surfaceCommune) },
    sources: { zonage: sourceZonage, constructions: sourceConstr, plu: sourcePlu },
    avertissements: avert,
    stats: {
      km_par_categorie: Object.fromEntries(Object.entries(E.kmCat).map(([k, v]) => [k, r1(v)])),
      km_sans_largeur_chaussee: Object.fromEntries(Object.entries(E.kmSansLargeur).map(([k, v]) => [k, r1(v)])),
      km_par_nature: Object.fromEntries(Object.entries(E.kmNature).map(([k, v]) => [k, r1(v)])),
      km_non_calcules_faute_de_largeur: Object.fromEntries(Object.entries(E.ignores).map(([k, v]) => [k, r1(v)])),
      km_total: r1(Object.values(E.kmCat).reduce((a, b) => a + b, 0)),
      voies_privees: Object.fromEntries(Object.entries(E.vp).map(([k, v]) => [k, k === 'deduites_troncons' ? v : r1(v)])),
      zonage_ha: ha(zonageHa * 1e4),
      non_cadastre_ha: ha(nonCadastreHa * 1e4),
      bandes_hors_chaussee_ha: ha(E.bandesHorsChaussee),
      bandes_dans_zonage_ha: ha(E.bandesZone),
      bande_retiree_domaine_public_ha: ha(E.borneM2),
      terre_plein_retire_ha: ha(E.terrePleinM2),
      batiments_retires_ha: batiments.etat === 'retires' ? ha(E.batiM2) : null,
      batiments,
      km_debord: Object.fromEntries(Object.entries(kmDebord).map(([k, v]) => [k, r1(v)])),
      km_bretelles: Object.fromEntries(Object.entries(kmBretelles).map(([k, v]) => [k, Math.round(v * 100) / 100])),
      domaine_public_ha: ha(E.publicM2),
      domaine_a_identifier_ha: ha(E.aIdentM2),
      parcelles_ha: ha(E.parcellesM2),
      parcelles_touchees: touchees,
      parcelles_touchees_10m2: touchees10,
      parcelles_commune: parcelles.length,
      par_categorie: Object.fromEntries(Object.entries(E.statsCat).map(([k, v]) => [k,
        { ha: ha(v.bande_m2), public_ha: ha(v.public_m2), parcelles_ha: ha(v.bande_m2 - v.public_m2) }])),
      pieces_partagees_grille: E.piecesGrille,
      cellules_grille: E.celluleGrille,
    },
    totaux: {
      par_responsable_ha: Object.fromEntries(Object.entries(E.totaux).map(([k, v]) => [k, ha(v)])),
      croise_ha: Object.fromEntries(Object.entries(E.croise).map(([k, o]) => [k,
        Object.fromEntries(Object.entries(o).map(([c, v]) => [c, ha(v)]))])),
      par_regle_ha: Object.fromEntries(Object.entries(E.parRegle).map(([k, v]) => [k, ha(v)])),
      gestionnaires,
      a_confirmer_par_voisin: aConfirmer,
    },
    comparaison,
    parcelles: listeParcelles,
    carte: { type: 'FeatureCollection', features: E.morceauxCarte },
    zonage: zonageCarte ? { source: sourceZonage, geometry: zonageCarte } : null,
    ...(axes ? { axes } : {}),
    temps,
  };
}

function resultatVide({ commune, surfaceCommune, sourceZonage, avert, temps, T0, message }) {
  temps.total = Date.now() - T0;
  return { vide: true, message, commune: { ...commune, surface_ha: Math.round(surfaceCommune / 100) / 100 },
    sources: { zonage: sourceZonage }, avertissements: avert, stats: {}, totaux: { par_responsable_ha: {}, croise_ha: {},
      par_regle_ha: {}, gestionnaires: [], a_confirmer_par_voisin: [] }, comparaison: null, parcelles: [], carte: { type: 'FeatureCollection', features: [] }, temps };
}
