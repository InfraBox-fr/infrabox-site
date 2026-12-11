// Services de la Géoplateforme de l'IGN, appelés depuis le navigateur (CORS ouvert, sans clé, Licence Ouverte 2.0) :
// recherche d'adresse, adresse d'un point, tronçon de route le plus proche (BD TOPO) pour proposer le genre de voie.

const GEOCODAGE = "https://data.geopf.fr/geocodage";
const WFS = "https://data.geopf.fr/wfs/ows";
const DELAI_MS = 12000;

async function lireJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(DELAI_MS) });
  if (!r.ok) throw new Error(`Géoplateforme de l'IGN : HTTP ${r.status}`);
  return r.json();
}

const ZOOM_PAR_TYPE = { housenumber: 18, street: 17, locality: 16, municipality: 14 };

function lireAdresse(f) {
  const p = f.properties || {};
  const [lon, lat] = f.geometry.coordinates;
  return {
    label: p.label || p.name || "", nom: p.name || "", commune: p.city || "", insee: p.citycode || "",
    dep: (p.context || "").split(",")[0].trim(), type: p.type || "", lat, lon, zoom: ZOOM_PAR_TYPE[p.type] || 16,
  };
}

/** Suggestions pour un texte (adresses, rues, lieux-dits, communes). */
export async function chercher(texte) {
  const p = new URLSearchParams({ q: texte, limit: "6", autocomplete: "1", index: "address" });
  const j = await lireJson(`${GEOCODAGE}/search?${p}`);
  return (j.features || []).map(lireAdresse);
}

/** Adresse la plus proche d'un point (après un clic sur la carte). */
export async function adresseDuPoint(lat, lon) {
  const p = new URLSearchParams({ lat: String(lat), lon: String(lon), limit: "1", index: "address" });
  const j = await lireJson(`${GEOCODAGE}/reverse?${p}`);
  return j.features && j.features.length ? lireAdresse(j.features[0]) : null;
}

const CHAMPS = ["nature", "importance", "nombre_de_voies", "largeur_de_chaussee", "sens_de_circulation", "urbain",
  "vitesse_moyenne_vl", "cpx_numero", "cpx_classement_administratif", "cpx_toponyme_route_nommee", "geometrie"];

// Distance (m) d'un point à une ligne, en projection locale équirectangulaire (quelques dizaines de mètres).
function distanceLigneM(lat, lon, coords) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  let meilleur = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = [(coords[i - 1][0] - lon) * kx, (coords[i - 1][1] - lat) * ky];
    const [x2, y2] = [(coords[i][0] - lon) * kx, (coords[i][1] - lat) * ky];
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l2)) : 0;
    meilleur = Math.min(meilleur, Math.hypot(x1 + t * dx, y1 + t * dy));
  }
  return meilleur;
}

/**
 * Tronçon de route de la BD TOPO le plus proche du point (à 60 m au plus), et le genre de voie qu'on en déduit :
 *  - deux voies ou plus dans chaque sens (ou 2 chaussées) → urbaine_multivoie ;
 *  - en zone urbaine (champ « urbain ») → rue_double_sens ;
 *  - sinon → route_bidirectionnelle.
 * Rend null si aucun tronçon n'est assez près ou si le service ne répond pas.
 */
export async function voieDuPoint(lat, lon) {
  const d = 0.0006;   // ≈ 60 m
  const p = new URLSearchParams({
    SERVICE: "WFS", VERSION: "2.0.0", REQUEST: "GetFeature", TYPENAMES: "BDTOPO_V3:troncon_de_route",
    OUTPUTFORMAT: "application/json", SRSNAME: "EPSG:4326", COUNT: "50",
    BBOX: `${lat - d},${lon - d * 1.5},${lat + d},${lon + d * 1.5},urn:ogc:def:crs:EPSG::4326`,
    PROPERTYNAME: CHAMPS.join(","),
  });
  const j = await lireJson(`${WFS}?${p}`);
  let meilleur = null;
  for (const f of j.features || []) {
    const g = f.geometry;
    if (!g) continue;
    const lignes = g.type === "MultiLineString" ? g.coordinates : [g.coordinates];
    const dist = Math.min(...lignes.map((c) => distanceLigneM(lat, lon, c)));
    const p_ = f.properties || {};
    if (/sentier|escalier|piste cyclable|chemin/i.test(p_.nature || "")) continue;   // pas une voie de circulation
    if (!meilleur || dist < meilleur.dist) meilleur = { dist, p: p_ };
  }
  if (!meilleur || meilleur.dist > 60) return null;
  const p_ = meilleur.p;
  const voies = Number(p_.nombre_de_voies) || 0;
  const sensUnique = /sens direct|sens inverse/i.test(p_.sens_de_circulation || "");
  const urbain = p_.urbain === true || p_.urbain === "true";
  const classement = p_.cpx_classement_administratif || "";
  const nature = p_.nature || "";
  let type = "route_bidirectionnelle";
  // Réseau structurant : autoroute, voie rapide, route nationale à chaussées séparées.
  if (/autorout/i.test(nature) || /^autoroute/i.test(classement)) {
    type = /^autoroute/i.test(classement) || !urbain ? "autoroute" : "voie_rapide_urbaine";
    if (!/^autoroute/i.test(classement) && !urbain) type = "chaussees_separees";
  } else if (/2 chauss/i.test(nature) && !urbain && /nationale/i.test(classement)) type = "chaussees_separees";
  else if (/2 chauss/i.test(nature) || (!sensUnique && voies >= 4) || (sensUnique && voies >= 2)) type = "urbaine_multivoie";
  else if (urbain) type = "rue_double_sens";
  const structurant = ["autoroute", "chaussees_separees", "voie_rapide_urbaine"].includes(type);
  return {
    // Une chaussée d'autoroute est un tronçon à sens unique dans la BD TOPO : ce n'est pas une voie à sens unique.
    type, sens_unique: sensUnique && type === "urbaine_multivoie", sens_unique_etroit: sensUnique && !structurant && type !== "urbaine_multivoie",
    axe: p_.cpx_numero || "", nom: p_.cpx_toponyme_route_nommee || "", nature: p_.nature || "",
    voies: structurant && sensUnique ? voies : structurant ? Math.round(voies / 2) : voies, urbain, distance_m: Math.round(meilleur.dist),
  };
}
