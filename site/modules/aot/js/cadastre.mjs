// Maquette « Occupation du domaine public » (AOT) : lecture du cadastre et recherche d'un lieu.
// Deux hôtes seulement, tous deux de l'IGN : apicarto.ign.fr (cadastre : parcelle par référence ou sous un point) et
// data.geopf.fr (géocodage d'un lieu). Lecture seule ; rien de la saisie n'est envoyé hormis la référence cadastrale ou le
// texte du lieu recherché (jamais le bénéficiaire).
// Même façon de faire que le module débroussaillement (js/sources.js, dont la fonction de lecture n'est pas exportée) :
// délai d'attente par requête, nouvelles tentatives sur les échecs passagers (réseau, délai, 429, 5xx) avec une attente
// croissante, puis un message clair qui nomme le service. fetch est injectable (essais sans réseau).

export const HOTES = Object.freeze(['apicarto.ign.fr', 'data.geopf.fr']);
export const API_CADASTRE = 'https://apicarto.ign.fr/api/cadastre/parcelle';
export const API_GEOCODAGE = 'https://data.geopf.fr/geocodage/search';

const nomService = url => (url.includes('apicarto') ? 'API Carto de l’IGN (cadastre)' : 'Géoplateforme de l’IGN (géocodage)');

export async function lireJson(url, { fetch: f = globalThis.fetch, delaiMs = 15000, attentesMs = [1000, 3000] } = {}) {
  const essais = attentesMs.length + 1;
  let derniere;
  for (let i = 0; i < essais; i++) {
    try {
      const r = await f(url, { signal: AbortSignal.timeout(delaiMs) });
      if (r.ok) return await r.json();
      derniere = new Error(`HTTP ${r.status}`);
      if (r.status < 500 && r.status !== 429) break;            // erreur de la requête : inutile de réessayer
    } catch (e) {
      derniere = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? new Error(`pas de réponse en ${Math.round(delaiMs / 1000)} s`) : e;
    }
    if (i < essais - 1) await new Promise(res => setTimeout(res, attentesMs[i]));
  }
  throw new Error(`${nomService(url)} indisponible (${derniere?.message || 'erreur réseau'}). Réessayez dans quelques minutes, ou saisissez la surface à la main.`);
}

// Référence cadastrale : INSEE sur 5 caractères (2A/2B pour la Corse), section sur 2 (« A » → « 0A »), numéro sur 4.
export function normaliserReference({ insee = '', section = '', numero = '' } = {}) {
  const i = String(insee).trim().toUpperCase();
  const s = String(section).trim().toUpperCase().replace(/\s+/g, '');
  const n = String(numero).trim().replace(/\s+/g, '');
  const erreurs = [];
  if (!/^(\d{5}|2[AB]\d{3})$/.test(i)) erreurs.push('code INSEE de la commune sur 5 caractères (ex. 84089)');
  if (!/^[0-9A-Z]{1,2}$/.test(s)) erreurs.push('section sur 1 ou 2 caractères (ex. AB)');
  if (!/^\d{1,4}$/.test(n) || Number(n) === 0) erreurs.push('numéro de parcelle de 1 à 4 chiffres');
  if (erreurs.length) return { erreurs };
  return { insee: i, section: s.padStart(2, '0'), numero: n.padStart(4, '0'), erreurs: [] };
}

export const urlParcelle = ref => `${API_CADASTRE}?${new URLSearchParams({ code_insee: ref.insee, section: ref.section, numero: ref.numero })}`;
export const urlParcelleAuPoint = (lon, lat) => `${API_CADASTRE}?${new URLSearchParams({ geom: JSON.stringify({ type: 'Point', coordinates: [Number(lon), Number(lat)] }) })}`;
export const urlGeocodage = q => `${API_GEOCODAGE}?${new URLSearchParams({ q: String(q).slice(0, 200), limit: '5' })}`;

// Première parcelle d'une réponse d'API Carto → { idu, insee, commune, section, numero, surface_m2, centre: [lon, lat] }.
export function lireParcelle(geojson) {
  const f = geojson?.features?.[0];
  const p = f?.properties;
  if (!p) return null;
  let n = 0, x = 0, y = 0;
  const parcourir = c => { if (typeof c?.[0] === 'number') { x += c[0]; y += c[1]; n++; } else if (Array.isArray(c)) c.forEach(parcourir); };
  parcourir(f.geometry?.coordinates);
  return {
    idu: String(p.idu || ''), insee: String(p.code_insee || ''), commune: String(p.nom_com || ''),
    section: String(p.section || ''), numero: String(p.numero || ''),
    surface_m2: Number.isFinite(Number(p.contenance)) ? Number(p.contenance) : null,
    centre: n ? [Math.round(x / n * 1e6) / 1e6, Math.round(y / n * 1e6) / 1e6] : null,
  };
}

export async function chercherParcelle(reference, options = {}) {
  const ref = normaliserReference(reference);
  if (ref.erreurs.length) throw new Error(`Référence cadastrale à compléter : ${ref.erreurs.join(' ; ')}.`);
  return lireParcelle(await lireJson(urlParcelle(ref), options));
}

// Parcelle sous un point (indication seulement : un point posé sur une rue peut tomber sur une petite parcelle voisine).
export async function parcelleAuPoint(lon, lat, options = {}) {
  if (!coordonneesValides(lon, lat)) throw new Error('Coordonnées hors de France.');
  return lireParcelle(await lireJson(urlParcelleAuPoint(lon, lat), options));
}

// Emprise large (métropole et outre-mer) : refuse les inversions latitude/longitude grossières.
export const coordonneesValides = (lon, lat) => Number.isFinite(Number(lon)) && Number.isFinite(Number(lat))
  && Number(lon) >= -62 && Number(lon) <= 56 && Number(lat) >= -22 && Number(lat) <= 52;

export async function geocoder(q, options = {}) {
  const texte = String(q || '').trim();
  if (texte.length < 3) return [];
  const j = await lireJson(urlGeocodage(texte), options);
  return (j?.features || []).map(f => ({
    libelle: String(f.properties?.label || ''), lon: f.geometry?.coordinates?.[0], lat: f.geometry?.coordinates?.[1],
    insee: String(f.properties?.citycode || ''), commune: String(f.properties?.city || ''),
  })).filter(x => x.libelle && coordonneesValides(x.lon, x.lat));
}
