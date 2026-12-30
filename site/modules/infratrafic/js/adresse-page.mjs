// La simulation tient dans l'adresse de la page : écriture et relecture des paramètres de requête.
// Module sans DOM (vérifié par les essais du module). À la relecture, chaque valeur est bornée comme
// dans le formulaire et chaque choix pris dans la liste du formulaire ; une valeur hors liste ou hors bornes est
// ignorée (la valeur par défaut reste). Les paramètres des travaux sont toujours écrits, à toutes les étapes,
// pour qu'une adresse copiée à n'importe quel moment rouvre exactement la même simulation.

export const TYPES_VOIE = ["rue_double_sens", "route_bidirectionnelle", "urbaine_multivoie", "autoroute", "chaussees_separees", "voie_rapide_urbaine"];
export const TYPES_MESURE = ["feux", "k10", "retrecie", "neutralisation", "basculement", "bretelle", "deviation"];

const heure = (v) => (/^([01]\d|2[0-3]):(00|15|30|45)$/.test(v) ? v : null);   // <input type="time" step="900">
const liste = (...permis) => (v) => (permis.includes(v) ? v : null);
const entier = (min, max) => (v) => { const n = Number(v); return v !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null; };
const reel = (min, max) => (v) => { const n = Number(v); return v !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null; };
const pas = (min, max, p) => (v) => { const n = entier(min, max)(v); return n !== null && (n - min) % p === 0 ? n : null; };
const texte = (n) => (v) => String(v).slice(0, n);

// Clé d'adresse → [champ de etat.mesure, lecture bornée] ; bornes et listes de index.html.
export const CLES_MESURE = {
  m: ["type", liste(...TYPES_MESURE)],
  d: ["debut", heure],
  f: ["fin", heure],
  L: ["longueur_m", pas(20, 500, 10)],
  fx: ["feux", liste("feux_optimises", "feux_fixes")],
  v1: ["vert1", entier(10, 120)],
  v2: ["vert2", entier(10, 120)],
  lg: ["largeur", liste("3.50", "3.00", "2.80")],
  sm: ["sens", liste("les_deux", "sens1", "sens2")],
  vn: ["voies_neutralisees", entier(1, 4)],
  vb: ["voies_basculement", liste(0, 1, 2)],
  vbr: ["voies_bretelle", liste(1, 2)],
  cb: ["capacite_bretelle", pas(200, 2500, 50)],
  is: ["intersection_saturee", liste(true, false)],
  dk: ["directe_km", reel(0.1, 50)],
  vk: ["deviation_km", reel(0.1, 100)],
  vd: ["vitesse_dev", pas(20, 110, 5)],
  pd: ["part_deviee", entier(1, 100)],
  cc: ["capacite_critique", pas(100, 4000, 50)],
  td: ["trafic_dev", liste("faible", "moyen", "fort")],
};
// Les listes numériques et booléennes se comparent à la valeur convertie.
const CONVERSION = { vb: Number, vbr: Number, is: (v) => (v === "true" ? true : v === "false" ? false : v) };

/** État → paramètres de requête (sans « ? »). */
export function encoder(etat, { etape, mesureChoisie } = {}) {
  const p = new URLSearchParams();
  if (etat.lieu) {
    p.set("lat", etat.lieu.lat.toFixed(6)); p.set("lon", etat.lieu.lon.toFixed(6));
    if (etat.lieu.adresse) p.set("adr", etat.lieu.adresse);
    if (etat.lieu.commune) p.set("com", etat.lieu.commune);
    if (etat.lieu.axe) p.set("axe", etat.lieu.axe);
    p.set("voie", etat.voie.type);
    if (etat.voie.vitesse) p.set("vit", etat.voie.vitesse);
    if (etat.voie.sens_unique) p.set("su", "1");
    if (etat.voie.voies_par_sens) p.set("vps", etat.voie.voies_par_sens);
  }
  if (etat.trafic) {
    p.set("tm", etat.trafic.mode);
    if (etat.trafic.mode === "station") p.set("st", etat.trafic.station);
    if (etat.trafic.mode === "tmja") p.set("tmja", etat.trafic.tmja);
    if (etat.trafic.mode === "grille") p.set("g", etat.trafic.grille.map((s) => s.join(".")).join("_"));
  }
  const r = etat.reglagesTrafic;
  if (r.type_jour !== "jo") p.set("tj", r.type_jour);
  if (r.part_sens1 !== 0.5) p.set("ps1", Math.round(r.part_sens1 * 100));
  if (r.pl !== null) p.set("pl", Math.round(r.pl * 1000) / 10);
  for (const [k, [c]] of Object.entries(CLES_MESURE)) p.set(k, etat.mesure[c]);
  if (mesureChoisie) p.set("mc", "1");
  if (etat.reference) p.set("ref", etat.reference);
  if (etape) p.set("e", etape);
  return p.toString();
}

/**
 * Les réglages d'un calcul, dans la forme du lien : deux états qui rendent le même texte donnent le même résultat. La
 * référence d'arrêté n'en est pas (elle s'imprime, elle ne change aucun chiffre).
 */
export const reglagesDe = (etat) => encoder({ ...etat, reference: "" });

/**
 * Paramètres de requête → {etat, etape, mesureChoisie, ignores}. `etat` est une copie de `defaut` complétée ;
 * `ignores` liste les clés présentes mais refusées (hors bornes, hors liste).
 */
export function decoder(recherche, defaut) {
  const p = new URLSearchParams(recherche);
  const etat = structuredClone(defaut);
  const ignores = [];
  const lire = (cle, f) => {
    if (!p.has(cle)) return null;
    const v = f(p.get(cle));
    if (v === null) ignores.push(cle);
    return v;
  };
  const lat = lire("lat", reel(-90, 90)), lon = lire("lon", reel(-180, 180));
  if (lat === null || lon === null) return { etat, etape: 1, mesureChoisie: false, ignores };
  etat.lieu = { lat, lon, adresse: texte(200)(p.get("adr") || ""), commune: texte(100)(p.get("com") || ""), axe: texte(30)(p.get("axe") || "") };
  etat.voie.type = lire("voie", liste(...TYPES_VOIE)) ?? etat.voie.type;
  etat.voie.vitesse = lire("vit", pas(20, 110, 5)) ?? null;
  etat.voie.sens_unique = p.get("su") === "1";
  etat.voie.voies_par_sens = lire("vps", entier(2, 5)) ?? null;
  const r = etat.reglagesTrafic;
  r.type_jour = lire("tj", liste("jo", "sa", "di")) ?? "jo";
  const ps1 = lire("ps1", entier(0, 100)); if (ps1 !== null) r.part_sens1 = ps1 / 100;
  const pl = lire("pl", reel(0, 60)); if (pl !== null) r.pl = pl / 100;
  const tm = lire("tm", liste("station", "tmja", "repli", "grille"));
  etat.trafic = null;
  if (tm === "station") {
    const st = lire("st", (v) => (/^[\w.-]{1,60}\|[^\u0000-\u001f]{1,100}$/.test(v) ? v : null));
    if (st) etat.trafic = { mode: "station", station: st };
  } else if (tm === "tmja") {
    const v = lire("tmja", entier(1, 200000));
    if (v !== null) etat.trafic = { mode: "tmja", tmja: v };
  } else if (tm === "repli") etat.trafic = { mode: "repli" };
  else if (tm === "grille") {
    const g = lire("g", (v) => {
      const sens = v.split("_").map((s) => s.split(".").map((x) => (x === "" ? NaN : Number(x))));
      const ok = sens.length >= 1 && sens.length <= 2 && sens.every((s) => s.length === 24 && s.every((x) => Number.isFinite(x) && x >= 0 && x <= 6000));
      return ok ? sens : null;
    });
    if (g) etat.trafic = { mode: "grille", grille: g };
  }
  for (const [k, [c, f]] of Object.entries(CLES_MESURE)) {
    const v = lire(k, (x) => f((CONVERSION[k] || ((y) => y))(x)));
    if (v !== null) etat.mesure[c] = v;
  }
  etat.reference = texte(80)(p.get("ref") || "");
  const etape = lire("e", entier(1, 4)) ?? 1;
  const mesureChoisie = p.get("mc") === "1" || (p.has("m") && etape >= 3);
  return { etat, etape, mesureChoisie, ignores };
}

/** « #insee=84089 » (lien de l'accueil du site) → '84089' ; null sinon. La commune centre la carte, sans poser de lieu. */
export const communeDeLAdresse = (fragment) => (/^#insee=(\d{5}|2[AB]\d{3})$/.exec(String(fragment || "")) || [])[1] || null;
