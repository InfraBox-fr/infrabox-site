// Lecture du relevé précalculé des comptages (outils/infratrafic/LISEZ-MOI.md) : index national léger, fiches des
// sources et un fichier par département. Rien n'est demandé aux sources depuis la page.
// Le relevé vit dans donnees/ (écrit par outils/infratrafic/releve.py) ; à défaut, le petit jeu d'exemple/
// (Pertuis et ses environs) sert à la démonstration, avec un bandeau.
// Chargement : l'index national une fois (3,2 Mo, environ 0,7 Mo compressé par le serveur, gardé en cache par le
// navigateur), puis seulement les fichiers des départements qui ont une station à moins de 16 km du point.
// Un index découpé par département (avec l'emprise de chacun) ramènerait le premier chargement à quelques dizaines
// de kilo-octets : à faire dans releve.py si le poids gêne, ce module le lirait alors sans autre changement de fond.

export const RAYON_PROCHE_KM = 15;     // stations.RAYON_DEFAUT_KM
export const RAYON_REPLI_KM = 100;     // stations.RAYONS_REPLI_KM (le plus grand)

let cache = null;                       // {base, exemple, index, sources}
const deps = new Map();                 // code → promesse du fichier départemental

async function lireJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}

/** Charge l'index et les sources une fois : le relevé réel, sinon l'exemple. */
export function chargerIndex(baseModule) {
  cache ||= (async () => {
    for (const [dossier, exemple] of [["donnees/", false], ["exemple/", true]]) {
      try {
        const base = new URL(dossier, baseModule).href;
        const [index, sources] = await Promise.all([lireJson(base + "index.json"), lireJson(base + "sources.json")]);
        return { base, exemple: exemple || !!index.exemple, index, sources };
      } catch (e) { /* on essaie le suivant */ }
    }
    throw new Error("relevé des comptages introuvable (ni donnees/ ni exemple/)");
  })();
  return cache;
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
  const { base, exemple, index, sources } = await chargerIndex(baseModule);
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
