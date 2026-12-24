// Téléchargement des données publiques d'une commune.
// Aucun serveur à nous, sauf deux petits fichiers posés à côté de la page (bretelles, parcelles de l'État) : le reste vient de la Géoplateforme de l'IGN (WFS), d'API Carto (GPU) et de l'API Géo.
// Le module marche dans le navigateur (Web Worker) et sous node (banc d'essai), avec le même code.

export const WFS = 'https://data.geopf.fr/wfs/ows';
export const PAGE = 5000; // le WFS de la Géoplateforme ne rend jamais plus de 5 000 objets par page

const CHAMPS_ROUTES = ['cleabs', 'nature', 'importance', 'fictif', 'position_par_rapport_au_sol', 'etat_de_l_objet',
  'nombre_de_voies', 'largeur_de_chaussee', 'prive', 'urbain', 'acces_vehicule_leger', 'insee_commune_gauche',
  'insee_commune_droite', 'cpx_numero', 'cpx_classement_administratif', 'cpx_gestionnaire',
  'cpx_toponyme_route_nommee', 'nom_voie_ban_gauche', 'nom_voie_ban_droite', 'nom_collaboratif_gauche', 'nom_collaboratif_droite', 'piste_dfci', 'categorie_dfci', 'sens_de_circulation', 'geometrie'];
const CHAMPS_FER = ['cleabs', 'nature', 'etat_de_l_objet', 'position_par_rapport_au_sol', 'nombre_de_voies',
  'largeur', 'usage', 'geometrie'];
const CHAMPS_BATI = ['cleabs', 'nature', 'usage_1', 'construction_legere', 'etat_de_l_objet', 'geometrie'];
const CHAMPS_FORET = ['code_tfv', 'tfv', 'geom'];

// Ordre latitude, longitude avec l'URN EPSG::4326 (piège n° 1 de DONNEES.md).
const bboxUrn = b => `${b.sud},${b.ouest},${b.nord},${b.est},urn:ogc:def:crs:EPSG::4326`;

// M10 : pagination par STARTINDEX avec un ordre stable (SORTBY), sinon GeoServer peut doubler ou sauter des objets.
const TRI = {
  'BDTOPO_V3:troncon_de_route': 'cleabs', 'BDTOPO_V3:troncon_de_voie_ferree': 'cleabs', 'BDTOPO_V3:batiment': 'cleabs',
  'BDTOPO_V3:commune': 'cleabs', 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle': 'gid',
  'IGNF_DEBROUSSAILLEMENT-ZONES-OLD:_zones_a_debroussailler': 'resp_old', 'DEBROUSSAILLEMENT:debroussaillement': 'id',
};

function urlWfs(typename, { bbox, cql, champs, debut = 0, hits = false }) {
  const p = new URLSearchParams({
    SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: typename,
    OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:4326',
  });
  if (hits) p.set('RESULTTYPE', 'hits'); else {
    p.set('COUNT', String(PAGE)); p.set('STARTINDEX', String(debut));
    if (TRI[typename]) p.set('SORTBY', TRI[typename]);
  }
  if (cql) p.set('CQL_FILTER', cql); else if (bbox) p.set('BBOX', bboxUrn(bbox));
  if (champs) p.set('PROPERTYNAME', champs.join(','));
  return `${WFS}?${p}`;
}

// I7 : chaque requête a un délai d'attente ; les échecs passagers (réseau, délai, 429, 5xx) sont réessayés,
// avec une attente croissante (1 s, 3 s, 9 s) ; au bout, un message clair qui nomme le service.
export let DELAI_REQUETE_MS = 60000;
let ATTENTES_MS = [1000, 3000, 9000];
// Réglage des délais (banc d'essai seulement).
export function reglerReseau({ delaiMs, attentesMs } = {}) {
  if (delaiMs) DELAI_REQUETE_MS = delaiMs;
  if (attentesMs) ATTENTES_MS = attentesMs;
}
const nomService = url => (url.includes('apicarto') ? 'API Carto (Géoportail de l’urbanisme)'
  : url.includes('geo.api.gouv.fr') ? 'API Géo' : 'Géoplateforme de l’IGN');

async function lire(url, entetes, essais, quoi) {
  let derniere;
  for (let i = 0; i < essais; i++) {
    try {
      const r = await fetch(url, { headers: entetes, signal: AbortSignal.timeout(DELAI_REQUETE_MS) });
      if (r.ok) return await quoi(r);
      derniere = new Error(`HTTP ${r.status}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) {
      derniere = e && (e.name === 'TimeoutError' || e.name === 'AbortError')
        ? new Error(`pas de réponse en ${Math.round(DELAI_REQUETE_MS / 100) / 10} s`) : e;
    }
    if (i < essais - 1) await new Promise(res => setTimeout(res, ATTENTES_MS[Math.min(i, ATTENTES_MS.length - 1)]));
  }
  throw new Error(`${nomService(url)} indisponible après ${essais} essai(s) (${derniere?.message || 'erreur réseau'}). `
    + `Réessayez dans quelques minutes. Requête : ${url.slice(0, 100)}…`);
}
const lireJson = (url, entetes, essais = 3) => lire(url, entetes, essais, r => r.json());

// Toutes les pages d'une couche WFS (5 000 objets par page).
export async function wfsTout(typename, opts, entetes, surPage = () => {}) {
  const tous = [];
  for (let debut = 0; ; debut += PAGE) {
    const j = await lireJson(urlWfs(typename, { ...opts, debut }), entetes);
    const f = j.features || [];
    tous.push(...f);
    surPage(tous.length);
    if (f.length < PAGE) break;
    if (debut > 200000) throw new Error(`Trop d'objets dans ${typename} : emprise trop grande ?`);
  }
  return tous;
}

async function wfsCompte(typename, cql, entetes) {
  const t = await lire(urlWfs(typename, { cql, hits: true }), entetes, 3, r => r.text());
  const m = t.match(/numberMatched="(\d+)"/);
  return m ? Number(m[1]) : null;
}

function emprise(geom, margeM = 300) {
  let ouest = Infinity, sud = Infinity, est = -Infinity, nord = -Infinity;
  const parcourir = c => {
    if (typeof c[0] === 'number') {
      if (c[0] < ouest) ouest = c[0]; if (c[0] > est) est = c[0];
      if (c[1] < sud) sud = c[1]; if (c[1] > nord) nord = c[1];
    } else c.forEach(parcourir);
  };
  parcourir(geom.coordinates);
  const dLat = margeM / 111320, dLon = margeM / (111320 * Math.cos(((sud + nord) / 2) * Math.PI / 180));
  return { ouest: ouest - dLon, sud: sud - dLat, est: est + dLon, nord: nord + dLat };
}

const polygoneEmprise = b => ({
  type: 'Polygon',
  coordinates: [[[b.ouest, b.sud], [b.est, b.sud], [b.est, b.nord], [b.ouest, b.nord], [b.ouest, b.sud]]],
});

// Zonage du PLU (zones U) par API Carto, module GPU. Pagination par _start si besoin.
async function zonesUrba(b, entetes) {
  const geom = JSON.stringify(polygoneEmprise(b));
  const tous = [];
  for (let debut = 0; ; debut += 1000) {
    const url = `https://apicarto.ign.fr/api/gpu/zone-urba?geom=${encodeURIComponent(geom)}&_limit=1000&_start=${debut}`;
    const j = await lireJson(url, entetes, 2);
    const f = j.features || [];
    tous.push(...f);
    if (f.length < 1000 || tous.length >= (j.numberMatched ?? j.totalFeatures ?? 0)) break;
  }
  return tous;
}

// Fichiers du module, à côté de la page (dossier donnees/). null si le fichier n'existe pas.
async function fichierDuModule(chemin) {
  const u = new URL(`../donnees/${chemin}`, import.meta.url);
  if (u.protocol === 'file:') { // sous node (banc et essais)
    const { readFile } = await import('node:fs/promises');
    try { return JSON.parse(await readFile(u, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
/** Table des bretelles du ministère, pour un département (25 ko au plus). */
export const tableBretelles = dep => fichierDuModule(`bretelles/${encodeURIComponent(dep)}.json`);
/** Parcelles de l'État et des sociétés d'autoroute, si le département est préparé (100 ko au plus). */
export async function domaineRoutierDe(dep) {
  const index = await fichierDuModule('domaine-routier/index.json');
  return index?.departements?.includes(dep) ? fichierDuModule(`domaine-routier/${encodeURIComponent(dep)}.json`) : null;
}
/** Parcelles des personnes morales de la commune (noms affichés dans la page), si le département est préparé (index.json le dit, sans requête en erreur). */
export async function personnesMoralesDe({ insee, dep }) {
  const index = await fichierDuModule('personnes-morales/index.json');
  return index?.departements?.[dep] ? fichierDuModule(`personnes-morales/${encodeURIComponent(dep)}/${encodeURIComponent(insee)}.json`) : null;
}

// Emprise des bâtiments de la BD TOPO dans des rectangles, et rien d'autre que leur contour. Le poids est estimé avant, par
// une demande de comptage : au-delà du seuil, on ne charge que si l'utilisateur l'a voulu.
export const OCTETS_PAR_BATIMENT = 70;    // compressé, tel que transféré (mesuré : 64 à 72)
export const SEUIL_BATIMENTS_MO = 5;
export async function batimentsDans(rectangles, { forcer = false, entetes = {}, suivre } = {}) {
  if (!rectangles.length) return { features: [], mo: 0 };
  const v = x => String(Math.round(x * 1e5) / 1e5);
  const cql = `etat_de_l_objet='En service' AND (${rectangles.map(b => `BBOX(geometrie,${v(b.sud)},${v(b.ouest)},${v(b.nord)},${v(b.est)},'urn:ogc:def:crs:EPSG::4326')`).join(' OR ')})`;
  const nombre = await wfsCompte('BDTOPO_V3:batiment', cql, entetes);
  if (nombre === null) throw new Error('nombre de bâtiments non reçu');
  const mo = Math.round(nombre * OCTETS_PAR_BATIMENT / 1e5) / 10;
  if (mo > SEUIL_BATIMENTS_MO && !forcer) return { features: null, tropLourd: true, mo };
  return { features: await wfsTout('BDTOPO_V3:batiment', { cql, champs: ['geometrie'] }, entetes, suivre), mo };
}

/**
 * Télécharge tout ce qu'il faut pour une commune.
 * @param {{insee:string, dep:string}} commune
 * @param {object} params  réglages du calcul (sources de zonage et de constructions)
 * @param {(e:{etape:string, pct:number, message:string})=>void} progres
 * @param {object} entetes en-têtes HTTP (sous node : User-Agent ; le navigateur fixe le sien)
 */
export async function telecharger(commune, params, progres = () => {}, entetes = {}) {
  const t0 = Date.now();
  const temps = {};
  const avertissements = [];
  const insee = commune.insee;
  const dep3 = commune.dep.length === 2 ? `0${commune.dep}` : commune.dep; // '13' -> '013', '2A' -> '02A'

  progres({ etape: 'commune', pct: 0, message: 'Contour de la commune (BD TOPO)' });
  let contour = null;
  try { contour = (await wfsTout('BDTOPO_V3:commune', { cql: `code_insee='${insee}'` }, entetes))[0]; } catch { contour = null; }
  if (!contour) {
    const j = await lireJson(`https://geo.api.gouv.fr/communes/${insee}?format=geojson&geometry=contour`, entetes);
    contour = j && j.geometry ? j : null;
    if (contour) avertissements.push("Contour de la commune pris dans l'API Géo (la BD TOPO n'a pas répondu).");
  }
  if (!contour) throw new Error(`Commune ${insee} introuvable.`);
  const b = emprise(contour.geometry, 300);
  temps.commune = Date.now() - t0;
  progres({ etape: 'commune', pct: 100, message: 'Contour reçu' });

  const compteurs = {};
  const suivre = (etape, libelle) => n => {
    compteurs[etape] = n;
    progres({ etape, pct: 50, message: `${libelle} : ${n.toLocaleString('fr-FR')} objets reçus` });
  };
  const chrono = async (nom, f) => {
    const t = Date.now();
    try { return await f(); } finally { temps[nom] = Date.now() - t; }
  };

  // Le zonage des OLD : zonage 2 seulement (massif + 200 m), filtré par l'emprise.
  const zonage = chrono('zonage', async () => {
    if (params.sourceZonage === 'reconstruit') return { features: [], couvert: false, force: true };
    progres({ etape: 'zonage', pct: 10, message: 'Zonage informatif des OLD (IGN)' });
    let f;
    try {
      f = await wfsTout('DEBROUSSAILLEMENT:debroussaillement',
        { cql: `zonage=2 AND BBOX(geom,${b.sud},${b.ouest},${b.nord},${b.est},'urn:ogc:def:crs:EPSG::4326')` }, entetes, suivre('zonage', 'Zonage des OLD'));
    } catch (e) {
      // I7 : pas d'erreur sèche : le calcul s'arrête avec un message qui propose la reconstruction.
      progres({ etape: 'zonage', pct: 100, message: 'Zonage des OLD indisponible' });
      return { features: [], couvert: null, force: false, erreur: e.message };
    }
    let couvert = true;
    if (!f.length) {
      try { couvert = (await wfsCompte('DEBROUSSAILLEMENT:debroussaillement', `dept='${dep3}'`, entetes)) > 0; } catch (e) {
        // Le zonage a répondu (rien sur la commune) : on conclut, en disant que la couverture n'a pas été vérifiée.
        avertissements.push(`La couverture du département par le zonage de l'IGN n'a pas pu être vérifiée (${e.message}) : `
          + 'la commune est tenue pour hors zonage.');
        couvert = true;
      }
    }
    progres({ etape: 'zonage', pct: 100, message: `Zonage des OLD : ${f.length} objet(s)` });
    return { features: f, couvert, force: false };
  });

  const routes = chrono('routes', () => wfsTout('BDTOPO_V3:troncon_de_route', { bbox: b, champs: CHAMPS_ROUTES }, entetes,
    suivre('routes', 'Tronçons de route')));
  const fer = params.fer === false ? Promise.resolve([]) : chrono('fer', () => wfsTout('BDTOPO_V3:troncon_de_voie_ferree',
    { bbox: b, champs: CHAMPS_FER }, entetes, suivre('fer', 'Voies ferrées')).catch(e => {
    avertissements.push(`Voies ferrées non reçues (${e.message}) : non calculées.`); return [];
  }));
  const parcelles = chrono('parcelles', () => wfsTout('CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle',
    { cql: `code_insee='${insee}'` }, entetes, suivre('parcelles', 'Parcelles (Parcellaire Express)')));

  // Les constructions : la couche bêta de l'IGN si elle répond, sinon les bâtiments de la BD TOPO.
  const constructions = chrono('constructions', async () => {
    if (params.sourceConstructions !== 'batiments') {
      try {
        const f = await wfsTout('IGNF_DEBROUSSAILLEMENT-ZONES-OLD:_zones_a_debroussailler',
          // Le filtre spatial d'abord : 1 s au lieu de 5 à 15 s avec le seul LIKE (piège : insee = « 13040 - Fuveau »).
          { cql: `BBOX(geom,${b.sud},${b.ouest},${b.nord},${b.est},'urn:ogc:def:crs:EPSG::4326') AND insee LIKE '${insee}%'` },
          entetes, suivre('constructions', 'Zones des 50 m (couche bêta IGN)'));
        if (f.length) return { source: 'beta', features: f };
        avertissements.push("La couche bêta « _zones_a_debroussailler » ne contient rien pour cette commune : "
          + "les rayons sont calculés à partir des bâtiments de la BD TOPO.");
      } catch (e) {
        avertissements.push(`La couche bêta « _zones_a_debroussailler » n'a pas répondu (${e.message}) : `
          + 'les rayons sont calculés à partir des bâtiments de la BD TOPO.');
      }
    }
    const f = await wfsTout('BDTOPO_V3:batiment', { bbox: b, champs: CHAMPS_BATI }, entetes,
      suivre('constructions', 'Bâtiments (BD TOPO)'));
    return { source: 'batiments', features: f };
  });

  const plu = chrono('plu', async () => {
    try { return { features: await zonesUrba(b, entetes), ok: true }; } catch (e) {
      avertissements.push(`Le Géoportail de l'urbanisme (API Carto) n'a pas répondu (${e.message}) : `
        + 'les zones U du PLU ne sont pas prises en compte.');
      return { features: [], ok: false };
    }
  });

  // Fichiers du module : sans eux, le calcul se fait quand même, et le dit.
  const bretelles = tableBretelles(commune.dep).catch(() => null);
  const domaineRoutier = domaineRoutierDe(commune.dep).catch(() => null);
  // Le nom des communes voisines, pour dire à qui sont leurs voies ; sans réponse, leur code INSEE suffit.
  const voisines = wfsTout('BDTOPO_V3:commune', { bbox: b, champs: ['code_insee', 'nom_officiel'] }, entetes)
    .then(l => Object.fromEntries(l.map(f => [f.properties.code_insee, f.properties.nom_officiel]))).catch(() => ({}));

  const [z, r, fe, pa, co, pl, br, dr, nc] = await Promise.all([zonage, routes, fer, parcelles, constructions, plu, bretelles, domaineRoutier, voisines]);

  // Zonage de secours : la BD Forêt v2 (+ 200 m), seulement si le département n'est pas dans la couche nationale.
  let foret = [];
  // Pas de reconstruction pour un département soumis en partie : seuls ses massifs classés comptent.
  if (z.force || (!z.erreur && !z.features.length && !z.couvert && params.soumis !== 'partiel')) {
    foret = await chrono('foret', () => wfsTout('LANDCOVER.FORESTINVENTORY.V2:formation_vegetale',
      { bbox: emprise(contour.geometry, 1500), champs: CHAMPS_FORET }, entetes, suivre('zonage', 'BD Forêt v2')));
  }
  progres({ etape: 'telechargement', pct: 100, message: 'Données reçues' });
  temps.total = Date.now() - t0;

  return {
    commune: contour,
    emprise: b,
    zonage: z.features,
    zonageCouvert: z.couvert,
    zonageForce: z.force,
    zonageErreur: z.erreur || null,
    foret,
    routes: r,
    fer: fe,
    parcelles: pa,
    constructions: co,
    plu: pl,
    bretelles: br,
    domaineRoutier: dr,
    nomsCommunes: nc,
    // Demandés plus tard par le moteur, qui sait où passent les bandes.
    chargerBatiments: (rectangles, forcer) => batimentsDans(rectangles, { forcer, entetes, suivre: n => progres({ etape: 'preparation', pct: 50, message: `Bâtiments au bord des voies : ${n.toLocaleString('fr-FR')} reçus` }) }),
    avertissements,
    temps,
    compteurs,
  };
}
