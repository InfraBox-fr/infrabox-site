// Maquette « Rédiger et publier un arrêté de voirie » : déviation d'un arrêté de l'État tracée sur la carte
// (18/12/2026, demande remontée d'utilisateurs : « retrouver pour les arrêtés de l'État, sur autoroute notamment, le même
// outil de sélection de route que pour les communes, pour tracer la déviation et la libeller dans l'arrêté »).
// Pur : aucun accès au DOM ni au réseau. La page (js/app.mjs) fait les appels ; ce module écrit leurs adresses, range
// leurs réponses et rédige le libellé.
//
// Données : la BD TOPO de l'IGN (Licence Ouverte 2.0) par le WFS de la Géoplateforme (data.geopf.fr, seul hôte permis),
// demandée À LA DEMANDE sur l'emprise de la carte, avec peu d'attributs, et d'autant moins de routes que la carte est
// loin (importance 1-2 à l'échelle d'un département, jusqu'à 5 en ville) :
//   - BDTOPO_V3:troncon_de_route : nature (Type autoroutier, Bretelle, Rond-point…), importance, n° de la route
//     (cpx_numero : A51, N296, D9…), nom de la voie ;
//   - BDTOPO_V3:equipement_de_transport, nature « Carrefour » : échangeurs (nature détaillée « Echangeur… »), avec leur
//     n° (« numero ») et leur nom (« toponyme »), et giratoires nommés (« Rond-point »).
// Pourquoi pas une pré-extraction : le périmètre de l'État est un réseau ou un département, pas une commune ; toutes
// les routes d'un département (communales comprises) pèseraient des dizaines de Mo, pour quelques kilomètres utiles.
// Aucun service d'itinéraire, aucun calcul d'itinéraire : l'agent choisit les voies ; seule la partie utile d'une voie
// entre ses deux voisines est proposée (plus court chemin DANS la voie, js/geo.mjs, comme pour la commune).
//
// L'index rendu a la forme de donnees/voies-<insee>.json (voies, tronçons), pour que js/geo.mjs (carrefours d'une
// voie, portion entre deux carrefours, plan annexé) serve tel quel. Clés des voies :
//   - route numérotée : son n° (« A51 », « D9 ») ; nom court « A51 », « RN296 », « RD9 » ;
//   - voie nommée sans n° : « nom|insee » (deux communes voisines ont souvent une « route de … ») ;
//   - bretelles d'un échangeur : « echangeur:<id> », toutes ses bretelles ensemble, nom « échangeur n° 7 (…) » : le
//     plus court chemin dans l'échangeur entre la route quittée et la suivante en donne la bretelle empruntée ;
//   - bretelles sans échangeur connu : « bretelle:<id> » ; giratoires : « giratoire:<id> » (passage, comme à la
//     commune : une voie qui traverse un giratoire n'est pas coupée en deux).

export const WFS = 'https://data.geopf.fr/wfs/ows';
export const SOURCE = '© IGN — BD TOPO (Géoplateforme), Licence Ouverte 2.0';
// Au plus tant d'objets par appel ; au-delà, la page le dit (« rapprochez la carte »).
export const MAX_OBJETS = 5000;
export const ZOOM_MIN = 10;
// Bornes du projet enregistré (js/projet.mjs) : une déviation de 30 km pèse quelques centaines de points.
export const LIMITES_DEV = Object.freeze({ voies: 40, troncons: 500, lignes: 200, points: 6000, nom: 120, cle: 200, numero: 20, pr: 12, communes: 12 });
export const GENRES = ['autoroute', 'nationale', 'departementale', 'metropolitaine', 'communale', 'voie', 'echangeur', 'bretelle', 'giratoire'];
// France métropolitaine et Corse (le réseau des DIR) : un point hors de là n'est pas d'une déviation de l'État.
export const EMPRISE_FRANCE = Object.freeze([-5.8, 41.2, 9.8, 51.2]);

// Légende de la figure « Plan de la déviation » de l'annexe (js/acte.mjs).
export const LEGENDE_PLAN_DEVIATION = 'Plan de la déviation : section concernée en bleu, itinéraire de déviation en orange tireté (second sens en violet pointillé), routes voisines en gris. Voies choisies dans la BD TOPO de l’IGN (Licence Ouverte 2.0) ; tracé à vérifier sur place.';
export const nouvelleDeviationCarte = () => ({ voies: [], retour: [], deux_sens: false, de: '', a: '', libelle_auto: true, plan_joint: true });

// ------------------------------------------------------------------------------------------------------------
// Adresses des appels (la page les fait, avec l'en-tête de la maquette)
// ------------------------------------------------------------------------------------------------------------
// Importance des tronçons demandés selon le zoom de la carte (1 : autoroutes et grands axes ; 5 : desserte locale).
export function importances(zoom) {
  const n = zoom >= 14 ? 5 : zoom >= 12 ? 4 : zoom >= 11 ? 3 : 2;
  return Array.from({ length: n }, (_, i) => String(i + 1));
}
const NATURES_EXCLUES = ['Sentier', 'Escalier', 'Piste cyclable', 'Bac ou liaison maritime', 'Chemin', 'Route empierrée'];
const PROPRIETES_TRONCONS = ['cleabs', 'nature', 'importance', 'cpx_numero', 'nom_collaboratif_gauche', 'nom_collaboratif_droite', 'insee_commune_gauche', 'insee_commune_droite', 'sens_de_circulation', 'geometrie'];
const PROPRIETES_CARREFOURS = ['cleabs', 'nature_detaillee', 'toponyme', 'numero', 'geometrie'];
const fixe = x => Number(x).toFixed(5);
// Emprise [ouest, sud, est, nord] en degrés ; filtre BBOX en latitude puis longitude (axes de l'EPSG:4326).
const filtreEmprise = ([o, s, e, n]) => `BBOX(geometrie,${fixe(s)},${fixe(o)},${fixe(n)},${fixe(e)},'urn:ogc:def:crs:EPSG::4326')`;
function adresse(couche, proprietes, filtre) {
  const q = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', OUTPUTFORMAT: 'application/json',
    TYPENAMES: `BDTOPO_V3:${couche}`, COUNT: String(MAX_OBJETS), PROPERTYNAME: proprietes.join(','), CQL_FILTER: filtre });
  return `${WFS}?${q}`;
}
export function emprisePermise(b) {
  return Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[0] < b[2] && b[1] < b[3]
    && b[0] >= EMPRISE_FRANCE[0] - 1 && b[2] <= EMPRISE_FRANCE[2] + 1 && b[1] >= EMPRISE_FRANCE[1] - 1 && b[3] <= EMPRISE_FRANCE[3] + 1
    && b[2] - b[0] <= 2 && b[3] - b[1] <= 1.5;
}
export function adresseTroncons(emprise, zoom) {
  const imp = importances(zoom).map(x => `'${x}'`).join(',');
  return adresse('troncon_de_route', PROPRIETES_TRONCONS, `importance IN (${imp}) AND nature NOT IN (${NATURES_EXCLUES.map(x => `'${x}'`).join(',')}) AND ${filtreEmprise(emprise)}`);
}
export function adresseCarrefours(emprise) {
  return adresse('equipement_de_transport', PROPRIETES_CARREFOURS, `nature='Carrefour' AND ${filtreEmprise(emprise)}`);
}
// Noms des communes d'après leur code INSEE (BD TOPO, couche « commune », sans géométrie : quelques octets).
export function adresseCommunes(codes) {
  const c = [...new Set((codes || []).map(String).filter(x => /^(\d[\dAB]\d{3})$/.test(x)))].slice(0, 200);
  if (!c.length) return '';
  const q = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', OUTPUTFORMAT: 'application/json',
    TYPENAMES: 'BDTOPO_V3:commune', COUNT: '200', PROPERTYNAME: 'code_insee,nom_officiel', CQL_FILTER: `code_insee IN (${c.map(x => `'${x}'`).join(',')})` });
  return `${WFS}?${q}`;
}
// Une emprise déjà chargée à ce niveau de détail (ou plus fin) la couvre-t-elle ?
export function dejaCouverte(chargees, emprise, zoom) {
  const n = importances(zoom).length;
  return chargees.some(x => x.niveau >= n && x.emprise[0] <= emprise[0] && x.emprise[1] <= emprise[1] && x.emprise[2] >= emprise[2] && x.emprise[3] >= emprise[3]);
}

// ------------------------------------------------------------------------------------------------------------
// Noms des routes et des échangeurs
// ------------------------------------------------------------------------------------------------------------
// « D 9 », « d9 », « RD9 » → « D9 » ; « RN 296 » → « N296 » ; « A 51 » → « A51 » ; vide si ce n'est pas un n° de route.
export function numeroRoute(x) {
  const n = String(x || '').toUpperCase().replace(/\s+/g, '').replace(/^R(?=[DN]\d)/, '').replace(/^V(?=C\d)/, '');
  return /^[ADNMC]\d{1,4}[A-Z]{0,3}$/.test(n) ? n : '';
}
export function genreRoute(n) {
  return { A: 'autoroute', N: 'nationale', D: 'departementale', M: 'metropolitaine', C: 'communale' }[numeroRoute(n).charAt(0)] || 'voie';
}
// Forme courte, sans espace (décision du 18/12/2026, « RD9 ») : « A51 », « RN296 », « RD9 », « M6 », « VC3 ».
export function routeCourte(n) {
  const r = numeroRoute(n);
  if (!r) return String(n || '').trim();
  const [l, reste] = [r.charAt(0), r.slice(1)];
  return { A: `A${reste}`, N: `RN${reste}`, D: `RD${reste}`, M: `M${reste}`, C: `VC${reste}` }[l];
}
// La route dans une phrase : « l’autoroute A51 », « la RN296 », « la RD9 », « la route métropolitaine M6 ».
export function routeAvecArticle(n) {
  const r = numeroRoute(n);
  return { A: `l’autoroute ${routeCourte(r)}`, N: `la ${routeCourte(r)}`, D: `la ${routeCourte(r)}`, M: `la route métropolitaine ${routeCourte(r)}`, C: `la voie communale ${r.slice(1)}` }[r.charAt(0)] || '';
}
// Le nom propre d'un échangeur d'après son toponyme : « Échangeur Numéro 7 de Jas de Bouffan » → « Jas de Bouffan » ;
// « Échangeur de la Chevalière » → « la Chevalière » ; « Échangeur des Milles » → « les Milles ».
export function nomPropreEchangeur(toponyme) {
  let t = String(toponyme || '').replace(/\s+/g, ' ').trim().replace(/^[ÉéEe]changeur\s*/, '').replace(/^(?:Num[ée]ro|N°|no)\s*[\w.]+\s*/i, '');
  t = t.replace(/^du /i, '').replace(/^des /i, 'les ').replace(/^de la /i, 'la ').replace(/^de l['’]/i, 'l’').replace(/^d['’]/i, '').replace(/^de /i, '');
  return t.replace(/'/g, '’').trim();
}
// « échangeur n° 7 (Jas de Bouffan) » ; sans n° : « échangeur de la Chevalière », « échangeur A8-A51 » ; sans rien :
// « échangeur ».
export function nomEchangeur(numero, toponyme) {
  const n = String(numero ?? '').trim(), p = nomPropreEchangeur(toponyme);
  if (n && p) return `échangeur n° ${n} (${p})`;
  if (n) return `échangeur n° ${n}`;
  const t = String(toponyme || '').replace(/\s+/g, ' ').trim().replace(/^[ÉéEe]changeur\s*/, '').replace(/'/g, '’');
  return t ? `échangeur ${t}` : 'échangeur';
}

// ------------------------------------------------------------------------------------------------------------
// Index des voies d'après les réponses du WFS (GeoJSON)
// ------------------------------------------------------------------------------------------------------------
const cinq = x => Math.round(x * 1e5) / 1e5;
function ligneDe(g) {
  const c = g?.type === 'LineString' ? g.coordinates : g?.type === 'MultiLineString' ? g.coordinates.flat() : null;
  if (!Array.isArray(c)) return null;
  const l = [];
  for (const p of c) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    const q = [cinq(p[0]), cinq(p[1])];
    if (!l.length || l[l.length - 1][0] !== q[0] || l[l.length - 1][1] !== q[1]) l.push(q);
  }
  return l.length >= 2 ? l : null;
}
const metres = (p, q) => Math.hypot((p[0] - q[0]) * Math.cos(((p[1] + q[1]) / 2) * Math.PI / 180), p[1] - q[1]) * 111320;
export const distanceMetres = metres;
function dansAnneau(p, r) {
  let dedans = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
// Distance (m) d'un point à un polygone d'emprise (0 dedans ; sinon au plus proche sommet, assez fin pour un échangeur).
function distancePolygone(p, anneaux) {
  if (anneaux.some(r => dansAnneau(p, r))) return 0;
  let d = Infinity;
  for (const r of anneaux) for (const q of r) d = Math.min(d, metres(p, q));
  return d;
}
function anneauxDe(g) {
  if (g?.type === 'Polygon') return [g.coordinates[0]].filter(Array.isArray);
  if (g?.type === 'MultiPolygon') return g.coordinates.map(x => x[0]).filter(Array.isArray);
  if (g?.type === 'Point') return [[g.coordinates]];
  return [];
}
const milieu = c => c[Math.floor(c.length / 2)];
// Composantes connexes d'un ensemble de tronçons (bretelles libres, giratoires) : id le plus petit → ids.
function composantes(ids, troncons) {
  const parent = new Map(ids.map(i => [i, i]));
  const racine = i => { while (parent.get(i) !== i) { parent.set(i, parent.get(parent.get(i))); i = parent.get(i); } return i; };
  const parNoeud = new Map();
  for (const id of ids) for (const p of [troncons[id].c[0], troncons[id].c[troncons[id].c.length - 1]]) {
    const k = `${p[0]},${p[1]}`;
    if (parNoeud.has(k)) { const [a, b] = [racine(parNoeud.get(k)), racine(id)]; if (a !== b) parent.set(a < b ? b : a, a < b ? a : b); } else parNoeud.set(k, id);
  }
  const g = new Map();
  for (const id of ids) { const r = racine(id); if (!g.has(r)) g.set(r, []); g.get(r).push(id); }
  return g;
}
const minuscule = t => String(t || '').replace(/\s+/g, ' ').trim();

// troncons, carrefours : listes de « features » GeoJSON du WFS (réunies par la page au fil des chargements).
// joliNom : la mise en forme des noms de voie de la commune (js/modeles.mjs), passée par la page.
export function construireIndex(troncons, carrefours = [], joliNom = x => x) {
  const idx = { format: 'infrabox-voies-etat/1', source: SOURCE, voies: {}, troncons: {}, echangeurs: {} };
  const ech = [], rps = [];
  for (const f of carrefours || []) {
    const p = f?.properties || {}, an = anneauxDe(f?.geometry);
    if (!an.length || !p.cleabs) continue;
    const nd = String(p.nature_detaillee || '');
    if (/^[ÉE]changeur/i.test(nd)) ech.push({ id: String(p.cleabs), numero: p.numero == null ? '' : String(p.numero).trim().slice(0, LIMITES_DEV.numero), toponyme: minuscule(p.toponyme).slice(0, LIMITES_DEV.nom), anneaux: an });
    else if (p.toponyme) rps.push({ id: String(p.cleabs), toponyme: minuscule(p.toponyme).slice(0, LIMITES_DEV.nom), anneaux: an, rond: /rond/i.test(nd) });
  }
  const voie = (cle, nom, genre, numero = '') => (idx.voies[cle] ||= { nom, genre, numero, troncons: [] });
  const bretelles = [], ronds = [];
  for (const f of troncons || []) {
    const p = f?.properties || {}, id = String(p.cleabs || '');
    const c = ligneDe(f?.geometry);
    if (!id || !c || idx.troncons[id]) continue;
    const t = { v: '', c };
    // sens de circulation (BD TOPO) : 1 dans le sens de numérisation, -1 à l'inverse ; absent : double sens ou inconnu
    if (p.sens_de_circulation === 'Sens direct') t.s = 1; else if (p.sens_de_circulation === 'Sens inverse') t.s = -1;
    const codes = [p.insee_commune_gauche, p.insee_commune_droite].map(x => String(x || '').slice(0, 5)).filter(x => /^\d[\dAB]\d{3}$/.test(x));
    if (codes.length) t.i = [...new Set(codes)];
    if (p.nature === 'Bretelle') { idx.troncons[id] = t; bretelles.push(id); continue; }
    if (p.nature === 'Rond-point') { idx.troncons[id] = t; ronds.push(id); continue; }
    const num = numeroRoute(p.cpx_numero), nom = minuscule(p.nom_collaboratif_gauche || p.nom_collaboratif_droite);
    if (num) t.v = num, voie(num, routeCourte(num), genreRoute(num), num);
    else if (nom) {
      const cle = `${nom.toLowerCase()}|${String(p.insee_commune_gauche || '').slice(0, 5)}`;
      t.v = cle; voie(cle, joliNom(nom), 'voie');
    } else continue;  // voie sans nom ni n° : ni désignable dans l'acte, ni proposée
    idx.troncons[id] = t;
    idx.voies[t.v].troncons.push(id);
  }
  // Bretelles : rattachées à l'échangeur dont l'emprise est à 250 m au plus de leur milieu ; sinon, par groupe connexe.
  const libres = [];
  for (const id of bretelles) {
    const m = milieu(idx.troncons[id].c);
    let mieux = null, dmin = 250;
    for (const e of ech) { const d = distancePolygone(m, e.anneaux); if (d <= dmin) { dmin = d; mieux = e; } }
    if (!mieux) { libres.push(id); continue; }
    const cle = `echangeur:${mieux.id}`;
    voie(cle, nomEchangeur(mieux.numero, mieux.toponyme), 'echangeur', mieux.numero).troncons.push(id);
    idx.troncons[id].v = cle;
    idx.echangeurs[cle] = { numero: mieux.numero, toponyme: mieux.toponyme };
  }
  for (const [r, ids] of composantes(libres, idx.troncons)) {
    const cle = `bretelle:${r}`;
    voie(cle, 'bretelle', 'bretelle');
    for (const id of ids) { idx.troncons[id].v = cle; idx.voies[cle].troncons.push(id); }
  }
  // Giratoires : nommés par le carrefour qui les contient (« Rond-Point de la Mounine »), sinon « giratoire ».
  for (const [r, ids] of composantes(ronds, idx.troncons)) {
    const m = milieu(idx.troncons[ids[0]].c);
    const c = rps.find(x => distancePolygone(m, x.anneaux) <= 30);
    const nom = c ? (/^(rond|giratoire|carrefour)/i.test(c.toponyme) ? c.toponyme : `giratoire ${c.toponyme.replace(/^(Place|Square)\s+/i, x => x.toLowerCase())}`) : 'giratoire';
    const cle = `giratoire:${r}`;
    voie(cle, nom.replace(/'/g, '’'), 'giratoire');
    for (const id of ids) { idx.troncons[id].v = cle; idx.voies[cle].troncons.push(id); }
  }
  return idx;
}

// Codes INSEE des communes traversées par des tronçons, dans l'ordre de la liste (sans doublon).
export function communesDeTroncons(idx, ids) {
  const r = [];
  for (const id of ids || []) for (const c of idx?.troncons?.[id]?.i || []) if (!r.includes(c)) r.push(c);
  return r;
}
// Sens de parcours d'une portion (décision du 18/12/2026) : depart = clé « lon,lat » du bout par où l'itinéraire
// entre dans la portion. Rend les tronçons à sens unique parcourus à contresens (BD TOPO), [] si aucun ; null si le
// parcours ne se suit pas d'un bout à l'autre (portion en plusieurs morceaux : pas de verdict).
export function tronconsAContresens(idx, ids, depart) {
  const cle = p => `${Number(p[0]).toFixed(5)},${Number(p[1]).toFixed(5)}`;  // forme des clés de nœud de js/geo.mjs
  const reste = new Set((ids || []).filter(id => idx?.troncons?.[id]));
  if (!reste.size || !depart) return null;
  let ici = cle(String(depart).split(','));
  const contre = [];
  while (reste.size) {
    let suivant = null;
    for (const id of reste) {
      const c = idx.troncons[id].c, [a, b] = [cle(c[0]), cle(c[c.length - 1])];
      if (a === ici || b === ici) { suivant = [id, a === ici ? 1 : -1, a === ici ? b : a]; break; }
    }
    if (!suivant) return contre.length ? contre : null;
    const [id, sens, fin] = suivant, t = idx.troncons[id];
    if (t.s && t.s !== sens) contre.push(id);
    reste.delete(id); ici = fin;
  }
  return contre;
}

// ------------------------------------------------------------------------------------------------------------
// Lignes gardées dans le projet (le projet se relit sans recharger la BD TOPO) : simplifiées, bornées
// ------------------------------------------------------------------------------------------------------------
export function simplifier(l, tol = 5) {
  if (l.length < 3) return l.slice();
  const lat0 = l[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540;
  const d = (p, a, b) => {
    const [ax, ay, bx, by, px, py] = [a[0] * kx, a[1] * ky, b[0] * kx, b[1] * ky, p[0] * kx, p[1] * ky];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  const garder = new Array(l.length).fill(false);
  garder[0] = garder[l.length - 1] = true;
  const pile = [[0, l.length - 1]];
  while (pile.length) {
    const [i, j] = pile.pop();
    let dmax = 0, k = -1;
    for (let x = i + 1; x < j; x++) { const v = d(l[x], l[i], l[j]); if (v > dmax) { dmax = v; k = x; } }
    if (k >= 0 && dmax > tol) { garder[k] = true; pile.push([i, k], [k, j]); }
  }
  return l.filter((_, i) => garder[i]);
}
// Lignes d'une voie de la déviation, prêtes pour le projet : 5 décimales, simplifiées à 5 m (plus si la voie est
// longue), au plus LIMITES_DEV.lignes lignes et `max` points.
export function lignesPourProjet(lignes, max = 1500) {
  const l = (lignes || []).filter(x => Array.isArray(x) && x.length >= 2).slice(0, LIMITES_DEV.lignes).map(x => x.map(p => [cinq(p[0]), cinq(p[1])]));
  for (const tol of [5, 10, 20, 50, 100, 250]) {
    const s = l.map(x => simplifier(x, tol));
    if (s.reduce((n, x) => n + x.length, 0) <= max) return s;
  }
  return l.map(x => [x[0], x[x.length - 1]]);
}
export const nombrePoints = voies => (voies || []).reduce((n, v) => n + (v.lignes || []).reduce((m, l) => m + l.length, 0), 0);

// ------------------------------------------------------------------------------------------------------------
// Libellé de la déviation dans l'acte (article « Déviation »), dans la langue des arrêtés de l'État
// ------------------------------------------------------------------------------------------------------------
const VOYELLE = /^[aeiouyhâàéèêîïôûAEIOUYHÂÀÉÈÊÎÏÔÛ]/;
const FEMININS = /^(rue|avenue|place|route|allée|impasse|traverse|montée|rocade|voie|esplanade|promenade|descente|zone|rampe|corniche|pénétrante)\b/i;
// « la RD9 », « l’autoroute A51 », « le giratoire de la Mounine », « l’avenue de Verdun », « l’échangeur n° 7 (…) ».
export function lieuAvecArticle(nom) {
  const n = String(nom || '').trim().replace(/'/g, '’');
  if (!n) return '';
  const r = /^(A|RD|RN|VC|M|D|N)\s?\d/.test(n) ? numeroRoute(n) : '';
  if (r) return routeAvecArticle(r);
  if (/^(l’|la |le |les )/i.test(n)) return n.charAt(0).toLowerCase() + n.slice(1);
  const b = n.replace(/^[^\s(]+/, m => m.toLowerCase());  // « Rond-Point de … » → « rond-point de … »
  if (/^(échangeur|giratoire|rond-point|carrefour|boulevard|chemin|cours|quai|pont|viaduc|tunnel|square|passage|parking)\b/i.test(n)) return VOYELLE.test(n) ? `l’${b}` : `le ${b}`;
  if (FEMININS.test(n)) return VOYELLE.test(n) ? `l’${b}` : `la ${b}`;
  return n;  // lieu-dit, commune : sans article
}
// « à » + lieu : « au giratoire », « à la RD9 », « à l’échangeur … », « aux Milles ».
export const aLieu = nom => { const x = lieuAvecArticle(nom); return x.startsWith('le ') ? `au ${x.slice(3)}` : x.startsWith('les ') ? `aux ${x.slice(4)}` : `à ${x}`; };
const deLieu = nom => { const x = lieuAvecArticle(nom); return x.startsWith('le ') ? `du ${x.slice(3)}` : x.startsWith('les ') ? `des ${x.slice(4)}` : VOYELLE.test(x) && !/^(l’|la )/.test(x) ? `d’${x}` : `de ${x}`; };
// « dans le sens Marseille vers Aix-en-Provence » ; sans les deux bouts : « dans le premier sens ».
export function sensTexte(de, a, rang = 1) {
  const x = String(de || '').trim(), y = String(a || '').trim();
  return x && y ? `dans le sens ${x.replace(/'/g, '’')} vers ${y.replace(/'/g, '’')}` : rang === 1 ? 'dans le premier sens' : 'dans le second sens';
}
const prTexte = pr => String(pr || '').trim();
// Communes traversées (décision du 18/12/2026) : « à Aix-en-Provence », « aux Pennes-Mirabeau », « au Tholonet »,
// « à Aix-en-Provence et à Bouc-Bel-Air » ; au-delà de trois : « à A, à B, à C et dans 2 autres communes ».
export function aCommune(nom) {
  const n = String(nom || '').trim().replace(/'/g, '’');
  if (/^Les\s/.test(n)) return `aux ${n.slice(4)}`;
  if (/^Le\s/.test(n)) return `au ${n.slice(3)}`;
  return `à ${n}`;
}
export function aCommunes(noms) {
  const l = [...new Set((noms || []).map(x => String(x || '').trim()).filter(Boolean))].map(aCommune);
  if (!l.length) return '';
  if (l.length > 3) return `${l.slice(0, 3).join(', ')} et dans ${l.length - 3} autre${l.length > 4 ? 's' : ''} commune${l.length > 4 ? 's' : ''}`;
  return l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`;
}
// Une voie de l'itinéraire, selon sa place (première, dernière, entre les deux) :
//   échangeur : « sortie par l’échangeur n° 7 (Jas de Bouffan, PR 12+300) », « réinsertion par … », « passage par … » ;
//   route : « RD9 à Aix-en-Provence jusqu’au giratoire de la Mounine », « RN296 du PR 1+250 au PR 4+800 », « l’avenue de Verdun ».
function etape(v, i, n, suivant) {
  const nom = String(v.nom || '').trim();
  if (v.genre === 'echangeur' || v.genre === 'bretelle') {
    const role = i === 0 ? 'sortie' : i === n - 1 ? 'réinsertion' : 'passage';
    const pr = prTexte(v.pr?.de);
    let lieu = v.genre === 'bretelle' ? 'la bretelle' : `l’${nom.replace(/'/g, '’')}`;
    if (pr) lieu = /\)$/.test(lieu) ? `${lieu.slice(0, -1)}, PR ${pr})` : `${lieu} (PR ${pr})`;
    return { route: false, texte: `${role} par ${lieu}` };
  }
  const lieu = v.genre === 'voie' || v.genre === 'giratoire' ? lieuAvecArticle(nom) : routeCourte(v.numero || nom);
  const ou = v.genre === 'giratoire' ? '' : aCommunes(v.communes);
  const base = ou ? `${lieu} ${ou}` : lieu;
  const [d, a] = [prTexte(v.pr?.de), prTexte(v.pr?.a)];
  if (d && a && d !== a) return { route: true, texte: `${base} du PR ${d} au PR ${a}` };
  const fin = String(v.entre?.a || '').trim();
  const redondant = fin && suivant && String(suivant.nom || '').trim() === fin;
  return { route: true, texte: fin && fin !== 'bout de la voie' && !redondant && (v.troncons?.length || v.entre?.auto === false) ? `${base} jusqu’${aLieu(fin)}` : base };
}
// Phrase d'un itinéraire : « sortie par l’échangeur n° 7 (Jas de Bouffan), RD9 jusqu’au giratoire de la Mounine,
// puis RN296, réinsertion par l’échangeur n° 11 (Entremont) ».
export function itineraireEtat(voies) {
  const l = voies || [];
  const morceaux = l.map((v, i) => etape(v, i, l.length, l[i + 1]));
  return morceaux.map((m, i) => (i && m.route && morceaux[i - 1].route ? `puis ${m.texte}` : m.texte)).join(', ');
}
// L'article : « Les usagers sont déviés par l’itinéraire suivant : … » ; par sens : deux tirets.
export function libelleDeviation(dc, { plan = false } = {}) {
  if (!dc) return '';
  const un = dc.voies || [], deux = dc.retour || [];
  const fin = plan ? ', conformément au plan de la déviation annexé au présent arrêté' : '';
  if (!dc.deux_sens) return un.length ? `Les usagers sont déviés par l’itinéraire suivant : ${itineraireEtat(un)}${fin}.` : '';
  if (!un.length && !deux.length) return '';
  const ligne = (de, a, rang, l, ponct) => `– ${sensTexte(de, a, rang)} : ${l.length ? itineraireEtat(l) : 'itinéraire à décrire'}${ponct}`;
  return `Les usagers sont déviés par les itinéraires suivants${fin} :\n${ligne(dc.de, dc.a, 1, un, ' ;')}\n${ligne(dc.a, dc.de, 2, deux, '.')}`;
}

// ------------------------------------------------------------------------------------------------------------
// Contrôles propres (js/controles.mjs) : voies qui ne se touchent pas, libellé vide ou retouché
// ------------------------------------------------------------------------------------------------------------
function ecartLignes(a, b) {
  const bouts = l => l.flatMap(x => [x[0], x[x.length - 1]]);
  const pa = a.flat(), pb = b.flat();
  if (!pa.length || !pb.length) return null;
  let d = Infinity;
  // bouts de l'une contre tous les points de l'autre, et inversement (assez juste pour des tronçons simplifiés à 5 m)
  for (const p of bouts(a)) for (const q of pb) d = Math.min(d, metres(p, q));
  for (const p of bouts(b)) for (const q of pa) d = Math.min(d, metres(p, q));
  return d;
}
// Paires de voies successives de l'itinéraire à plus de `seuil` mètres l'une de l'autre : [{ i, de, a, d }].
export function discontinuites(voies, seuil = 60) {
  const r = [];
  for (let i = 1; i < (voies || []).length; i++) {
    const d = ecartLignes(voies[i - 1].lignes || [], voies[i].lignes || []);
    if (d !== null && d > seuil) r.push({ i, de: voies[i - 1].nom, a: voies[i].nom, d: Math.round(d) });
  }
  return r;
}
