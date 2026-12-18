// Routes à grande circulation (RGC) d'un arrêté de l'État (18/12/2026, décision de l'utilisateur) : listes
// départementales publiées sur data.gouv.fr sous Licence Ouverte (lots « routes à grande circulation » des DDT, DDTM,
// DRIEAT), extraites par outils/routes_grande_circulation.py dans donnees/rgc/<dép>.json et chargées par département
// à la demande. Là où aucun lot n'est publié, la déclaration reste manuelle et la page le dit. Module pur (essais).
//
// Format d'un lot : { format: 'infrabox-rgc/1', departement, source: { titre, organisation, page, licence, mis_a_jour },
//   extrait_le, routes: { 'A7': [[[lon, lat], ...], ...], ... } }  (lignes simplifiées à ~10 m).
// Index : { format: 'infrabox-rgc-index/1', departements: { '84': { titre, organisation, page, licence, ... } }, ecartes }
import { nomDepartement, departementTexte } from './departements.mjs';

// « A 7 », « RN007 », « N7 » → « A7 », « N7 » ; « RD 973 » → « D973 » ; '' si ce n'est pas un numéro de route.
export function normeRoute(v) {
  const m = /^\s*(A|RN|N|RD|D|M|RM|T)\s*0*(\d{1,4})\s*([A-Z]{0,2})\s*$/i.exec(String(v ?? '').replace(/ /g, ' '));
  if (!m) return '';
  const p = { RN: 'N', RD: 'D', RM: 'M' }[m[1].toUpperCase()] || m[1].toUpperCase();
  return `${p}${Number(m[2])}${m[3].toUpperCase()}`;
}

export const SEUIL_M = 75;        // un point de la section est « sur » une ligne RGC à 75 m au plus (chaussées, simplification)
export const PART_CLASSEE = 0.8;  // au moins 80 % des points : section classée ; au moins 20 % : en partie

export function lireLot(d) {
  if (d?.format !== 'infrabox-rgc/1' || typeof d.departement !== 'string' || !d.routes || typeof d.routes !== 'object') return null;
  const routes = new Map();
  for (const [r, lignes] of Object.entries(d.routes)) {
    const k = normeRoute(r);
    if (!k || !Array.isArray(lignes)) continue;
    routes.set(k, [...(routes.get(k) || []), ...lignes.filter(l => Array.isArray(l) && l.length >= 2)]);
  }
  // nationales : le lot porte au moins une autoroute ou une route nationale (sinon, il ne dit rien d'une route nationale)
  const nationales = typeof d.nationales === 'boolean' ? d.nationales : [...routes.keys()].some(r => /^[AN]/.test(r));
  return { departement: d.departement, source: d.source || {}, extrait_le: d.extrait_le || '', nationales, routes };
}

// Distance (m) d'un point à une ligne, projection locale.
function distLigne(p, l) {
  const k = Math.cos(p[1] * Math.PI / 180) * 111320, j = 110540;
  let best = Infinity;
  for (let i = 1; i < l.length; i++) {
    const ax = (l[i - 1][0] - p[0]) * k, ay = (l[i - 1][1] - p[1]) * j, bx = (l[i][0] - p[0]) * k, by = (l[i][1] - p[1]) * j;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const u = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return best;
}
// Points d'une géométrie placée (Point ou LineString), un tous les ~100 m au plus.
function echantillon(geom) {
  if (!geom) return [];
  if (geom.type === 'Point') return [geom.coordinates];
  const c = geom.coordinates || [], out = [];
  for (let i = 0; i < c.length; i++) {
    out.push(c[i]);
    if (i + 1 < c.length) {
      const d = Math.hypot((c[i + 1][0] - c[i][0]) * 80000, (c[i + 1][1] - c[i][1]) * 111000), n = Math.floor(d / 100);
      for (let t = 1; t <= n; t++) out.push([c[i][0] + (c[i + 1][0] - c[i][0]) * t / (n + 1), c[i][1] + (c[i + 1][1] - c[i][1]) * t / (n + 1)]);
    }
  }
  return out;
}
// Part des points de la section placée qui sont sur les lignes RGC de cette route (lots donnés).
export function partSurLignes(lots, route, geoms) {
  const lignes = lots.flatMap(l => l.routes.get(route) || []);
  const pts = (geoms || []).flatMap(echantillon);
  if (!pts.length || !lignes.length) return null;
  return pts.filter(p => lignes.some(l => distLigne(p, l) <= SEUIL_M)).length / pts.length;
}

// Statut d'une route de l'arrêté.
//   deps : codes des départements de l'arrêté ; index : index des lots (ou null si non chargé) ;
//   lots : Map(code → lot lu | 'en cours' | 'echec') ; geoms : géométries placées de cette route (facultatif).
// Rend { statut, deps, sources, part } ; statut parmi :
//   'sans-departement', 'index-absent', 'en-attente', 'sans-liste', 'non-couverte' (le lot ne porte aucune autoroute ni
//   route nationale : il ne dit rien d'une A ou d'une N), 'classee', 'en-partie', 'hors-section', 'absente'.
export function statutRoute(route, { deps = [], index = null, lots = new Map(), geoms = null } = {}) {
  const r = normeRoute(route);
  if (!deps.length) return { statut: 'sans-departement', deps: [], sources: [], part: null };
  if (!index) return { statut: 'index-absent', deps, sources: [], part: null };
  const avecLot = deps.filter(d => index.departements?.[d]);
  if (!avecLot.length) return { statut: 'sans-liste', deps, sources: [], part: null };
  if (avecLot.some(d => !lots.get(d) || typeof lots.get(d) === 'string')) {
    if (avecLot.some(d => lots.get(d) === 'echec')) return { statut: 'index-absent', deps, sources: [], part: null };
    return { statut: 'en-attente', deps, sources: [], part: null };
  }
  let charges = avecLot.map(d => lots.get(d));
  if (/^[AN]/.test(r)) {
    charges = charges.filter(l => l.nationales);
    if (!charges.length) return { statut: 'non-couverte', deps, sources: avecLot.map(d => ({ departement: d, ...lots.get(d).source })), part: null };
  }
  const ou = charges.filter(l => r && l.routes.has(r));
  const sources = charges.map(l => ({ departement: l.departement, ...l.source }));
  if (!ou.length) return { statut: 'absente', deps, sources, part: null };
  const part = geoms?.length ? partSurLignes(ou, r, geoms) : null;
  const statut = part === null || part >= PART_CLASSEE ? 'classee' : part >= 0.2 ? 'en-partie' : 'hors-section';
  return { statut, deps, sources: ou.map(l => ({ departement: l.departement, ...l.source })), part };
}

// Proposition : les routes « classées » d'après les listes sont cochées d'office, sauf celles que le service a
// décochées (ex.rgc_non) ; rien n'est retiré de ce que le service a coché. Rend la nouvelle liste ex.rgc.
export function proposerRGC(ex, statuts) {
  const non = new Set(ex?.rgc_non || []), rgc = [...(ex?.rgc || [])];
  for (const [route, s] of statuts) if (s.statut === 'classee' && !non.has(route) && !rgc.includes(route)) rgc.push(route);
  return rgc;
}

const listeDeps = deps => { const l = deps.filter(nomDepartement).map(departementTexte); return l.length ? `${l.length > 1 ? 'les départements' : 'le département'} ${l.join(', ')}` : ''; };
// Texte court affiché sous la case de la route (étape 2).
export function texteStatut(s) {
  const src = s.sources?.[0];
  const lot = src ? `liste publiée par ${src.organisation || 'les services de l’État'} (data.gouv.fr${src.mis_a_jour ? `, mise à jour le ${src.mis_a_jour.split('-').reverse().join('/')}` : ''})` : '';
  switch (s.statut) {
    case 'sans-departement': return 'indiquez le département : la liste publiée de ce département sera chargée s’il y en a une.';
    case 'index-absent': return 'listes départementales non chargées : à déclarer.';
    case 'en-attente': return 'chargement de la liste du département…';
    case 'sans-liste': return `aucune liste publiée sur data.gouv.fr pour ${listeDeps(s.deps) || 'ce département'} : à déclarer (la maquette n’a pas la liste).`;
    case 'non-couverte': return `la ${lot} ne porte que des routes départementales : à déclarer.`;
    case 'classee': return `proposée d’après la ${lot}${s.part !== null ? ', section comprise' : ''}.`;
    case 'en-partie': return `la ${lot} ne classe qu’une partie de la section (${Math.round(s.part * 100)} %) : à vérifier.`;
    case 'hors-section': return `la ${lot} classe cette route ailleurs dans le département, pas sur cette section : à vérifier.`;
    case 'absente': return `absente de la ${lot || 'liste publiée'}.`;
    default: return '';
  }
}

// Contrôles (renvoyés à controles.mjs) : [id, niveau, étape, texte].
export function controlesRGC(ex, statuts) {
  const out = [], coches = new Set(ex?.rgc || []), non = new Set(ex?.rgc_non || []);
  for (const [route, s] of statuts) {
    const src = s.sources?.[0], lot = src ? `la liste publiée (${src.organisation || 'data.gouv.fr'})` : 'la liste publiée';
    if (s.statut === 'absente' && coches.has(route)) out.push([`rgc-absente-${route}`, 'à vérifier', 2, `${route} est déclarée route à grande circulation, mais elle est absente de ${lot} pour ${listeDeps(s.deps)} : vérifiez le classement (décret n° 2009-615 modifié).`]);
    if (s.statut === 'hors-section' && coches.has(route)) out.push([`rgc-hors-${route}`, 'à vérifier', 2, `${route} : ${lot} la classe ailleurs dans le département, pas sur la section placée par ses PR : vérifiez le classement.`]);
    if (s.statut === 'en-partie') out.push([`rgc-partie-${route}`, 'à vérifier', 2, `${route} : ${lot} ne classe qu’une partie de la section (${Math.round(s.part * 100)} % de sa longueur) : vérifiez le classement.`]);
    if (s.statut === 'classee' && non.has(route) && !coches.has(route)) out.push([`rgc-decochee-${route}`, 'à vérifier', 2, `${route} est classée route à grande circulation d’après ${lot}, mais la case a été décochée : vérifiez.`]);
  }
  for (const [route, s] of statuts) if (s.statut === 'non-couverte') out.push([`rgc-non-couverte-${route}`, 'information', 2, `${route} : la liste publiée pour ${listeDeps(s.deps)} ne porte que des routes départementales ; le classement se déclare à la main.`]);
  const sans = [...statuts.values()].find(s => s.statut === 'sans-liste');
  if (sans) out.push(['rgc-sans-liste', 'information', 2, `Routes à grande circulation : aucune liste publiée sur data.gouv.fr pour ${listeDeps(sans.deps)} ; le classement se déclare à la main (case de chaque route, étape 2).`]);
  if ([...statuts.values()].some(s => s.statut === 'sans-departement')) out.push(['rgc-departement', 'information', 2, 'Indiquez le département de la section (étape 2) : la liste publiée des routes à grande circulation de ce département sera proposée s’il y en a une.']);
  return out;
}
export { departementTexte };
