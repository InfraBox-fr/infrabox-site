// Carte « Je valorise mon domaine public » : lecture des données d'une commune, dans le navigateur, sans serveur de calcul.
// Hôtes : data.geopf.fr seulement (WFS de la Géoplateforme : BD TOPO et Parcellaire Express de l'IGN ; géocodage), plus
// les parcelles des personnes publiques servies par le site (donnees/parcelles-publiques, un fichier par commune, toute
// la France, chargé à la demande).
// N'y partent que le code INSEE et l'emprise de la commune ; rien de saisi par l'utilisateur hormis le nom de commune
// cherché.
//
// Choix mesurés le 18/12/2026 (journal aot/carte) :
//   - BD TOPO par BBOX en CQL (0,5 s pour 5 000 tronçons) plutôt que par code INSEE des tronçons (18 à 22 s : non indexé) ;
//   - cadastre de la commune entière par « code_insee = … » (Pertuis : 19 019 parcelles en 4 pages, 3 s, 13 Mo de JSON,
//     environ 3 Mo transférés) : il dit ce qui est cadastré (la règle de l'utilisateur) et donne la géométrie des
//     parcelles publiques ; l'API Carto sert le même Parcellaire Express, mais section par section ;
//   - propriétés demandées une à une (PROPERTYNAME) : 4 à 8 fois moins d'octets que la couche entière.
// fetch est injectable (essais sans réseau, mesures sous Node avec un en-tête qui nomme InfraCarto).

export const WFS = 'https://data.geopf.fr/wfs/ows';
export const GEOCODAGE = 'https://data.geopf.fr/geocodage/search';
export const HOTES = Object.freeze(['data.geopf.fr']);
const PAGE = 5000;

export const COUCHES = Object.freeze({
  commune: { type: 'BDTOPO_V3:commune', props: 'geometrie,code_insee,nom_officiel,code_siren' },
  troncons: { type: 'BDTOPO_V3:troncon_de_route', props: 'geometrie,cleabs,nature,fictif,largeur_de_chaussee,prive,cpx_numero,cpx_classement_administratif,cpx_gestionnaire,nom_collaboratif_gauche,nom_collaboratif_droite,cpx_toponyme_route_nommee,piste_dfci' },
  eau: { type: 'BDTOPO_V3:surface_hydrographique', props: 'geometrie,cleabs,nature,cpx_toponyme_de_cours_d_eau', cql: "nature IN ('Ecoulement naturel','Canal')" },
  zones: { type: 'BDTOPO_V3:zone_d_activite_ou_d_interet', props: 'geometrie,cleabs,nature,categorie' },
  equipements: { type: 'BDTOPO_V3:equipement_de_transport', props: 'geometrie,cleabs,nature', cql: "nature='Parking'" },
  terrains: { type: 'BDTOPO_V3:terrain_de_sport', props: 'geometrie,cleabs,nature' },
  cimetieres: { type: 'BDTOPO_V3:cimetiere', props: 'geometrie,cleabs,nature' },
  parcelles: { type: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', props: 'geom,idu,section,numero,contenance' },
});

/** Compteur des échanges (mesures) : requêtes, octets reçus (décompressés), durée cumulée. */
export const compteur = { requetes: 0, octets: 0, ms: 0, raz() { this.requetes = 0; this.octets = 0; this.ms = 0; } };

const nomService = url => (url.includes('geocodage') ? 'Géoplateforme de l’IGN (géocodage)'
  : url.includes('PARCELLAIRE') ? 'Géoplateforme de l’IGN (Parcellaire Express)' : url.includes('/wfs') ? 'Géoplateforme de l’IGN (BD TOPO)' : 'fichier du site');

export async function lireJson(url, { fetch: f = globalThis.fetch, entetes = undefined, delaiMs = 30000, attentesMs = [1000, 3000], signal = undefined } = {}) {
  const essais = attentesMs.length + 1;
  let derniere;
  for (let i = 0; i < essais; i++) {
    const t0 = Date.now();
    try {
      const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(delaiMs)]) : AbortSignal.timeout(delaiMs);
      const r = await f(url, { signal: sig, headers: entetes });
      if (r.ok) {
        const texte = await r.text();
        compteur.requetes++; compteur.octets += texte.length; compteur.ms += Date.now() - t0;
        return JSON.parse(texte);
      }
      derniere = new Error(`HTTP ${r.status}`);
      if (r.status === 404) return null;
      // 403 et 429 : refus du service, qui ne se contourne pas (une seule nouvelle tentative après attente pour 429).
      if (r.status === 403 || (r.status < 500 && r.status !== 429)) break;
    } catch (e) {
      if (signal?.aborted) throw new Error('Chargement interrompu.');
      derniere = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? new Error(`pas de réponse en ${Math.round(delaiMs / 1000)} s`) : e;
    }
    if (i < essais - 1) await new Promise(res => setTimeout(res, attentesMs[i]));
  }
  throw new Error(`${nomService(url)} indisponible (${derniere?.message || 'erreur réseau'}). Réessayez dans quelques minutes.`);
}

export function urlWfs(couche, { cql = '', count = PAGE, start = 0, trier = false } = {}) {
  const c = COUCHES[couche];
  const p = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: c.type, OUTPUTFORMAT: 'application/json',
    SRSNAME: 'EPSG:4326', COUNT: String(count), PROPERTYNAME: c.props });
  if (start) p.set('STARTINDEX', String(start));
  if (trier) p.set('SORTBY', couche === 'parcelles' ? 'idu' : 'cleabs');
  const filtres = [c.cql, cql].filter(Boolean).map(x => `(${x})`);
  if (filtres.length) p.set('CQL_FILTER', filtres.join(' AND '));
  return `${WFS}?${p}`;
}

/** Filtre CQL d'une emprise [lonMin, latMin, lonMax, latMax] (longitude d'abord, système nommé). */
export const cqlEmprise = (b, marge = 0.002) => `BBOX(geometrie,${(b[0] - marge).toFixed(5)},${(b[1] - marge).toFixed(5)},${(b[2] + marge).toFixed(5)},${(b[3] + marge).toFixed(5)},'EPSG:4326')`;

/** Toutes les entités d'une couche pour un filtre : pages de 5 000 triées, les suivantes deux par deux. */
export async function lireCouche(couche, cql, options = {}) {
  const premiere = await lireJson(urlWfs(couche, { cql, trier: true }), options);
  const feats = [...(premiere?.features || [])];
  const total = Number(premiere?.numberMatched);
  if (Number.isFinite(total) && total > feats.length) {
    const debuts = [];
    for (let start = PAGE; start < total; start += PAGE) debuts.push(start);
    const pages = await parLots(debuts, 1, ([start]) => lireJson(urlWfs(couche, { cql, start, trier: true }), options), 2);
    for (const j of pages) feats.push(...(j?.features || []));
  }
  return { type: 'FeatureCollection', features: feats };
}

const inseeValide = s => /^(\d{5}|2[AB]\d{3})$/.test(String(s || '').trim().toUpperCase());

export async function lireCommune(insee, options = {}) {
  const i = String(insee).trim().toUpperCase();
  if (!inseeValide(i)) throw new Error('Code INSEE sur 5 caractères attendu (ex. 84089).');
  const fc = await lireJson(urlWfs('commune', { cql: `code_insee='${i}'`, count: 5 }), options);
  const f = fc?.features?.[0];
  if (!f) throw new Error(`Aucune commune de code INSEE ${i} dans la BD TOPO.`);
  return f;
}

/** Recherche de communes par nom (géocodage de l'IGN, type « municipality ») ou par code INSEE. */
export async function chercherCommunes(q, options = {}) {
  const t = String(q || '').trim();
  if (inseeValide(t)) {
    const f = await lireCommune(t, options);
    return [{ insee: f.properties.code_insee, libelle: `${f.properties.nom_officiel} (${f.properties.code_insee})`, contexte: '' }];
  }
  if (t.length < 2) return [];
  const j = await lireJson(`${GEOCODAGE}?${new URLSearchParams({ q: t.slice(0, 100), type: 'municipality', limit: '6' })}`, options);
  return (j?.features || []).map(f => ({ insee: String(f.properties?.citycode || ''), libelle: `${f.properties?.label || ''} (${f.properties?.citycode || ''})`,
    contexte: String(f.properties?.context || '') })).filter(x => inseeValide(x.insee));
}

/** Parcelles des personnes publiques de la commune (fichier du site) ; null si le fichier n'existe pas. */
export async function lireParcellesPubliques(insee, options = {}) {
  const dep = String(insee).slice(0, /^97/.test(insee) ? 3 : 2);
  const base = options.base || new URL('../../../donnees/parcelles-publiques/', import.meta.url).href;
  return lireJson(`${base}${encodeURIComponent(dep)}/${encodeURIComponent(insee)}.json`, { ...options, attentesMs: [] });
}

async function parLots(liste, taille, faire, parallele = 3) {
  const lots = [];
  for (let i = 0; i < liste.length; i += taille) lots.push(liste.slice(i, i + taille));
  const sorties = new Array(lots.length);
  let suivant = 0;
  await Promise.all(Array.from({ length: Math.min(parallele, lots.length) }, async () => {
    while (suivant < lots.length) { const k = suivant++; sorties[k] = await faire(lots[k]); }
  }));
  return sorties;
}

/** Cadastre de la commune (Parcellaire Express, WFS) : toutes les parcelles, géométrie et référence. */
export const lireCadastre = (insee, options = {}) => lireCouche('parcelles', `code_insee='${String(insee).toUpperCase()}'`, options);
