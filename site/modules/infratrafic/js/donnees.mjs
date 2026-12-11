// Lecture du relevé précalculé des comptages (outils/infratrafic/LISEZ-MOI.md) : index national léger, fiches des
// sources et un fichier par département. Rien n'est demandé aux sources depuis la page.
// Le relevé vit dans donnees/ (écrit par outils/infratrafic/releve.py) ; à défaut, le petit jeu d'exemple/
// (Pertuis et ses environs) sert à la démonstration, avec un bandeau.
// Chargement : l'emprise des départements (index-dep/departements.json, 4 Ko), puis l'index des seuls départements
// à moins de 100 km du point (index-dep/<code>.json, rayon du repli par typologie), puis le détail (dep/<code>.json)
// des départements qui ont une station à moins de 16 km. Jamais l'index national entier (3 Mo), sauf relevé ancien
// sans index-dep/ (repli sur index.json).

export const RAYON_PROCHE_KM = 15;     // stations.RAYON_DEFAUT_KM
export const RAYON_REPLI_KM = 100;     // stations.RAYONS_REPLI_KM (le plus grand)

let cache = null;                       // {base, exemple, emprises | null, index | null, sources}
const deps = new Map();                 // code → promesse du fichier départemental (détail)
const indexDeps = new Map();            // code → promesse de l'index du département

async function lireJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}

/** Charge les sources et l'emprise des départements une fois : le relevé réel, sinon l'exemple. */
export function chargerIndex(baseModule) {
  cache ||= (async () => {
    for (const [dossier, exemple] of [["donnees/", false], ["exemple/", true]]) {
      const base = new URL(dossier, baseModule).href;
      try {
        const sources = await lireJson(base + "sources.json");
        try {
          const emprises = await lireJson(base + "index-dep/departements.json");
          return { base, exemple, emprises, index: null, sources };
        } catch {
          const index = await lireJson(base + "index.json");      // relevé sans index découpé
          return { base, exemple: exemple || !!index.exemple, emprises: null, index, sources };
        }
      } catch (e) { /* on essaie le suivant */ }
    }
    throw new Error("relevé des comptages introuvable (ni donnees/ ni exemple/)");
  })();
  return cache;
}

/** Distance (km) d'un point à une emprise [lat min, lon min, lat max, lon max] ; 0 dedans. */
function distanceEmprise(lat, lon, e) {
  return distanceKm(lat, lon, Math.min(Math.max(lat, e[0]), e[2]), Math.min(Math.max(lon, e[1]), e[3]));
}

/** L'index utile : celui des départements à moins de `rayon` km (ou l'index national d'un relevé ancien). */
async function indexAutour(c, lat, lon, rayon) {
  if (c.index) return c.index;
  const codes = Object.entries(c.emprises.departements).filter(([, e]) => distanceEmprise(lat, lon, e) <= rayon).map(([d]) => d);
  const morceaux = (await Promise.all(codes.map((d) => {
    if (!indexDeps.has(d)) indexDeps.set(d, lireJson(`${c.base}index-dep/${d}.json`).catch(() => null));
    return indexDeps.get(d);
  }))).filter(Boolean);
  const tete = morceaux[0] || { champs: ["id", "source", "dep", "lat", "lon", "axe", "tmja", "annee", "sens", "pl", "reseau", "profil"], sources: [] };
  return { champs: tete.champs, sources: tete.sources, genere_le: tete.genere_le, stations: morceaux.flatMap((m) => m.stations) };
}

const RAD = Math.PI / 180;
export function distanceKm(lat1, lon1, lat2, lon2) {
  const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

function departement(base, code) {
  if (!deps.has(code)) deps.set(code, lireJson(`${base}dep/${code}.json`).catch(() => null));
  return deps.get(code);
}

/**
 * Le relevé utile autour d'un point, prêt pour site_infratrafic.charger_releve() :
 * les lignes de l'index à moins de 100 km (classement et repli par typologie), et le détail
 * départemental (profils horaires, PR, gestionnaire) des stations à moins de 15 km.
 */
export async function releveAutour(baseModule, lat, lon) {
  const c = await chargerIndex(baseModule);
  const { base, exemple, sources } = c;
  const index = await indexAutour(c, lat, lon, RAYON_REPLI_KM);
  const k = Object.fromEntries(index.champs.map((c, i) => [c, i]));
  const dlat = RAYON_REPLI_KM / 111.32, dlon = RAYON_REPLI_KM / (111.32 * Math.max(0.01, Math.cos(lat * RAD)));
  const lignes = [], depsProches = new Set(), proches = new Set();
  for (const l of index.stations) {
    const la = l[k.lat], lo = l[k.lon];
    if (Math.abs(la - lat) > dlat || Math.abs(lo - lon) > dlon) continue;
    const d = distanceKm(lat, lon, la, lo);
    if (d > RAYON_REPLI_KM) continue;
    lignes.push(l);
    if (d <= RAYON_PROCHE_KM + 1) {
      depsProches.add(l[k.dep]);
      proches.add(index.sources[l[k.source]] + "|" + l[k.id]);
    }
  }
  const details = {};
  const fichiers = await Promise.all([...depsProches].filter(Boolean).map((c) => departement(base, c)));
  for (const f of fichiers) {
    if (!f) continue;
    for (const [code, liste] of Object.entries(f.stations || {})) {
      for (const st of liste) {
        if (proches.has(code + "|" + st.id)) (details[code] ||= []).push(st);
      }
    }
  }
  const fiches = Object.fromEntries((sources.sources || []).map((s) => [s.code, s]));
  return {
    exemple, genere_le: index.genere_le,
    releve: { champs: index.champs, sources: index.sources, fiches, lignes, details },
  };
}
