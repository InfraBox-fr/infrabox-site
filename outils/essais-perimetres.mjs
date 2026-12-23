// Essais de l'accès par périmètre (09/12/2026), sans cadriciel ni dépendance installée.
// Lancer depuis la racine du dépôt :  node outils/essais-perimetres.mjs
//
// Deux parties : la logique pure (netlify/lib/inventaire-perimetres.mts), puis les fonctions Netlify elles-mêmes,
// appelées comme le ferait Netlify, avec des magasins Netlify Blobs EN MÉMOIRE (crochet de chargement de node qui
// remplace « @netlify/blobs ») et un faux prestataire de mails (fetch intercepté : rien ne sort de la machine).
// Variables INFRABOX_* : valeurs d'essai posées ci-dessous dans ce seul processus. Adresses fictives ou génériques.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// ---------------------------------------------------------------- bancs : magasins, mails, variables

// Magasin en mémoire qui imite l'écriture conditionnelle de Netlify Blobs (getWithMetadata → etag ; setJSON avec
// onlyIfMatch / onlyIfNew → {modified}). Chaque lecture cède la main (setImmediate) : des appels simultanés
// s'entrelacent vraiment, comme sur le réseau.
const MAGASINS = new Map();
const ETAGS = new Map();
let SANS_ETAG = false; // vrai : magasin sans getWithMetadata (comme le banc de relecture), pour essayer le repli
const cede = () => new Promise((ok) => setImmediate(ok));
globalThis.__magasinEssai = (nom) => {
  if (!MAGASINS.has(nom)) MAGASINS.set(nom, new Map());
  const m = MAGASINS.get(nom);
  const tag = (cle) => ETAGS.get(`${nom}\u0000${cle}`);
  const poser = (cle, v) => { m.set(cle, v); ETAGS.set(`${nom}\u0000${cle}`, String(Math.random())); };
  const store = {
    async get(cle, o) { await cede(); if (!m.has(cle)) return null; const v = m.get(cle); return o?.type === "json" ? JSON.parse(v) : v; },
    async set(cle, v) { poser(cle, v); },
    // forme vérifiée sur @netlify/blobs 11.1.12 : options exclusives, {modified:false} sur conflit, {modified:true, etag}
    async setJSON(cle, v, o = {}) {
      if ("onlyIfMatch" in o && "onlyIfNew" in o) throw new Error("onlyIfMatch et onlyIfNew sont exclusifs");
      if (o.onlyIfMatch && tag(cle) !== o.onlyIfMatch) return { modified: false };
      if (o.onlyIfNew && m.has(cle)) return { modified: false };
      poser(cle, JSON.stringify(v)); return { modified: true, etag: tag(cle) };
    },
    async delete(cle) { m.delete(cle); },
    async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
  };
  if (!SANS_ETAG) store.getWithMetadata = async (cle) => { await cede(); return m.has(cle) ? { data: JSON.parse(m.get(cle)), etag: tag(cle), metadata: {} } : null; };
  return store;
};
registerHooks({
  resolve(specifier, context, suivant) {
    if (specifier === "@netlify/blobs") return { url: "data:text/javascript,export const getStore = (o) => globalThis.__magasinEssai(o.name);", shortCircuit: true };
    if (specifier === "@netlify/functions") return { url: "data:text/javascript,export {};", shortCircuit: true };
    return suivant(specifier, context);
  },
});
Object.assign(process.env, {
  INFRABOX_CLE_SIGNATURE: "cle-d-essai-cle-d-essai-cle-d-essai-0123456789", INFRABOX_SEL_EMPREINTES: "sel-d-essai",
  INFRABOX_URL_SITE: "https://example.org", INFRABOX_EXPEDITEUR: "expediteur@example.org",
  INFRABOX_MAIL_API_URL: "https://prestataire.example.org/envoi", INFRABOX_MAIL_API_CLE: "cle-d-essai",
  INFRABOX_CLE_ADMIN: "admin-d-essai", INFRABOX_NOTIFICATIONS_INTERNES: "equipe@example.org",
  // 23/12 : l'inscription est limitée par défaut aux communes du bêta-test ; ces essais portent sur tous les territoires
  // (la limite a ses propres essais : outils/essais-beta-pertuis.mjs)
  INFRABOX_COMMUNES_OUVERTES: "toutes",
});
const MAILS = [];
const LECTURES_TABLE = [];
globalThis.fetch = async (url, init) => {
  // fichier public de la table, servi par le « site » d'essai quand un essai le pose (rien ne sort de la machine)
  if (globalThis.__tableDuSite !== undefined && String(url) === "https://site.example.org/donnees/perimetres.json") {
    LECTURES_TABLE.push(String(url));
    return globalThis.__tableDuSite ? new Response(JSON.stringify(globalThis.__tableDuSite), { status: 200 }) : new Response("absent", { status: 404 });
  }
  if (String(url) !== process.env.INFRABOX_MAIL_API_URL) throw new Error(`appel réseau inattendu : ${url}`);
  MAILS.push(JSON.parse(init.body));
  return new Response("{}", { status: 200 });
};
const dernierLien = (a) => {
  const m = [...MAILS].reverse().find((x) => x.to === a && /#inventaire-confirmer=/.test(x.text));
  return m && decodeURIComponent(m.text.match(/#inventaire-confirmer=(\S+)/)[1]);
};
const journal = console.log; // les fonctions notent leurs erreurs dans le journal : on les garde muettes
console.log = () => {};

let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; journal(`  ok   ${nom}`); }
  catch (e) { echecs++; journal(`  ÉCHEC ${nom}\n       ${String(e.stack || e).split("\n").slice(0, 12).join("\n       ")}`); }
}

// ---------------------------------------------------------------- données d'essai

const P = await import("../netlify/lib/inventaire-perimetres.mts");
const R = await import("../netlify/lib/inventaire-reconnaissance.mts");
const { readFile } = await import("node:fs/promises");
const TABLE = JSON.parse(await readFile(new URL("./perimetres-exemple.json", import.meta.url), "utf8"));
const pivot = (type, insee) => JSON.stringify([{ type_service_local: type, code_insee_commune: insee ? [insee] : [] }]);
const FICHES = [
  { id: "f-mairie-pertuis", nom: "Mairie - Pertuis", adresse_courriel: "accueil@mairie-pertuis.example.org", pivot: pivot("mairie", "84089") },
  { id: "f-biblio-pertuis", nom: "Médiathèque - Pertuis", adresse_courriel: "mediatheque@mairie-pertuis.example.org", pivot: pivot("bibliotheque", "84089") },
  { id: "f-archives-13", nom: "Archives départementales des Bouches-du-Rhône", adresse_courriel: "archives@departement13.fr", pivot: pivot("archives", "13055"), siren: "221300015" },
  { id: "f-cg-13", nom: "Conseil départemental des Bouches-du-Rhône", adresse_courriel: null, pivot: pivot("cg", "13055"), siren: "221300015" },
  { id: "f-dirmed", nom: "Direction interdépartementale des routes (DIR) - Méditerranée", adresse_courriel: "dirmed@developpement-durable.gouv.fr", pivot: pivot("did_routes", "13203"), siren: "130001761" },
  { id: "f-dreal", nom: "DREAL PACA", adresse_courriel: "dreal@developpement-durable.gouv.fr", pivot: pivot("dreal", "13055") },
  { id: "f-prefecture-13", nom: "Préfecture des Bouches-du-Rhône", adresse_courriel: "contact@bouches-du-rhone.gouv.fr", pivot: pivot("prefecture", "13055") },
  { id: "f-ddtm-13", nom: "DDTM des Bouches-du-Rhône", adresse_courriel: "ddtm@bouches-du-rhone.gouv.fr", pivot: pivot("ddt", "13055"), siren: "130010135" },
  // La fiche réelle de la Métropole n'a pas de courriel : son domaine vient de la table (site internet).
  { id: "f-amp", nom: "Métropole d'Aix-Marseille-Provence", adresse_courriel: null, pivot: pivot("epci", "13055"), siren: "200054807" },
  // Domaine fictif commun à une ville et à la métropole
  { id: "f-mairie-aix", nom: "Mairie - Aix-en-Provence", adresse_courriel: "accueil@ville-et-metropole.example.org", pivot: pivot("mairie", "13001") },
  { id: "f-amp-territoire", nom: "Métropole - conseil de territoire", adresse_courriel: "territoire@ville-et-metropole.example.org", pivot: pivot("epci", "13001"), siren: "200054807" },
  // Domaine fictif de mutualisation : plusieurs communes
  { id: "f-mairie-a", nom: "Mairie - Fuveau", adresse_courriel: "mairie.fuveau@collectivites.example.org", pivot: pivot("mairie", "13040") },
  { id: "f-mairie-b", nom: "Mairie - Rousset", adresse_courriel: "mairie.rousset@collectivites.example.org", pivot: pivot("mairie", "13087") },
  { id: "f-region", nom: "Région - Exemple", adresse_courriel: "accueil@region.example.org", pivot: pivot("cr", "13055") },
  { id: "f-mairie-wanadoo", nom: "Mairie - Hameau-Exemple", adresse_courriel: "mairie.hameau-exemple@wanadoo.fr", pivot: pivot("mairie", "13003") },
];
const T0 = "2026-12-09T00:00:00.000Z";
const INDEX = R.construireIndex(FICHES, T0);
const apercu = (a) => P.perimetresDeLAdresse(INDEX, TABLE, a);
const acces = (r) => Object.fromEntries(r.perimetres.map((p) => [p.cle, p.acces]));

// ---------------------------------------------------------------- 1. logique pure

journal("Étape 2 — logique pure des périmètres");
await essai("mairie (domaine propre) → sa commune, immédiat", () => {
  const r = apercu("prenom.nom@mairie-pertuis.example.org");
  assert.equal(r.statut, "reconnue");
  assert.deepEqual(acces(r), { "commune:84089": "immediat" });
  assert.equal(r.perimetres[0].libelle, "Pertuis");
});
await essai("toute adresse @developpement-durable.gouv.fr → réseau national, immédiat (§ 4 bis)", () => {
  assert.deepEqual(acces(apercu("prenom.nom@developpement-durable.gouv.fr")), { "reseau:rrn": "immediat" });
  assert.deepEqual(acces(apercu("dreal@developpement-durable.gouv.fr")), { "reseau:rrn": "immediat" });
});
await essai("département (departement13.fr, fiche des Archives au SIREN du département) → reseau:rd:13", () => {
  const r = apercu("prenom.nom@departement13.fr");
  assert.deepEqual(acces(r), { "departement:13": "immediat" });
  assert.deepEqual(P.produitsDeCle("departement:13", TABLE).produits, ["reseau:rd:13"]);
});
await essai("préfecture et DDTM (<dep>.gouv.fr) → libre accès seulement, un seul bloc", () => {
  const r = apercu("prenom.nom@bouches-du-rhone.gouv.fr");
  assert.deepEqual(acces(r), { "libre:etat:13": "libre" });
  assert.equal(r.perimetres[0].libelle, "Services de l'État : Bouches-du-Rhône");
});
await essai("région → libre accès seulement", () => assert.deepEqual(acces(apercu("x@region.example.org")), { "libre:region": "libre" }));
await essai("Métropole par le domaine de la table (ampmetropole.fr) → ses 92 communes, immédiat", () => {
  const r = apercu("prenom.nom@ampmetropole.fr");
  assert.deepEqual(acces(r), { "epci:200054807": "immediat" });
  assert.equal(r.perimetres[0].communes, 92);
});
await essai("ville et métropole sur le même domaine : le gestionnaire le plus fort (métropole) immédiat, la commune à vérifier", () => {
  assert.deepEqual(acces(apercu("prenom.nom@ville-et-metropole.example.org")), { "commune:13001": "a_verifier", "epci:200054807": "immediat" });
});
await essai("relecture A : fiche de mairie sur le domaine du département → le département immédiat, la commune à vérifier", () => {
  const idx = R.construireIndex([...FICHES, { id: "f-mairie-alleins", nom: "Mairie - Alleins", adresse_courriel: "mairie-alleins@departement13.fr", pivot: pivot("mairie", "13003") }], T0);
  assert.deepEqual(acces(P.perimetresDeLAdresse(idx, TABLE, "agent@departement13.fr")), { "departement:13": "immediat", "commune:13003": "a_verifier" });
  assert.deepEqual(acces(P.perimetresDeLAdresse(idx, TABLE, "mairie-alleins@departement13.fr")), { "commune:13003": "immediat" }); // adresse exacte
});
await essai("relecture I : table.domaines ignorée pour messageries, fournisseurs, nationaux et hébergeurs", () => {
  const t = { ...TABLE, domaines: { "free.fr": ["commune:84089"], "interieur.gouv.fr": ["departement:13"], "wixsite.com": ["commune:84089"], "cerema.fr": ["reseau:rrn"] } };
  for (const a of ["abonne@free.fr", "x@interieur.gouv.fr", "x@wixsite.com", "x@cerema.fr"]) assert.equal(P.perimetresDeLAdresse(INDEX, t, a).statut, "verification_manuelle", a);
});
await essai("collectivité unique (alsace.eu) : seules les clés listées sont immédiates, les autres suivent la règle", () => {
  const t = { ...TABLE, departements: { ...TABLE.departements, 67: "Bas-Rhin", 68: "Haut-Rhin" },
    domaines: { "alsace.eu": ["departement:67", "departement:68", "epci:200054807"] } };
  assert.deepEqual(acces(P.perimetresDeLAdresse(INDEX, t, "agent@alsace.eu")),
    { "departement:67": "immediat", "departement:68": "immediat", "epci:200054807": "a_verifier" });
  const droits = P.droitsDesClesPurs(["departement:67", "departement:68"], t);
  assert.ok(P.droitCouvre(droits, "reseau:rd:67").couvre && P.droitCouvre(droits, "reseau:rd:68").couvre);
  assert.ok(!P.droitCouvre(droits, "reseau:rd:13").couvre);
});
await essai("relecture J : EPCI ou syndicat absent de la table → aucun droit vide, accès « à vérifier »", () => {
  const vide = { version: "absente", epci: {}, departements: {} };
  assert.equal(P.droitDepuisCle("epci:200054807", vide, { regle: "domaine", lue_le: "" }, "i", "t"), null);
  assert.equal(P.droitDepuisCle("syndicat:999999999", vide, { regle: "domaine", lue_le: "" }, "i", "t"), null);
  assert.equal(acces(P.perimetresDeLAdresse(INDEX, vide, "territoire@ville-et-metropole.example.org"))["epci:200054807"], "a_verifier");
});
await essai("…mais l'adresse exacte de la fiche de la métropole l'ouvre tout de suite", () => {
  assert.deepEqual(acces(apercu("territoire@ville-et-metropole.example.org")), { "epci:200054807": "immediat" });
});
await essai("domaine de mutualisation (plusieurs communes) : rien d'immédiat par le domaine", () => {
  assert.deepEqual(acces(apercu("agent@collectivites.example.org")), { "commune:13040": "a_verifier", "commune:13087": "a_verifier" });
  assert.deepEqual(acces(apercu("mairie.fuveau@collectivites.example.org")), { "commune:13040": "immediat" });
});
await essai("messagerie grand public : adresse exacte seulement, sinon vérification à la main", () => {
  assert.equal(apercu("quelquun@wanadoo.fr").statut, "verification_manuelle");
  assert.deepEqual(acces(apercu("mairie.hameau-exemple@wanadoo.fr")), { "commune:13003": "immediat" });
});
await essai("EPCI absent de la table : périmètre marqué « données à produire », couvre zéro commune", () => {
  const vide = { version: "v", epci: {}, departements: {} };
  const r = P.perimetresDeLAdresse(INDEX, vide, "territoire@ville-et-metropole.example.org");
  assert.equal(r.perimetres[0].donnees_a_produire, true);
});

const d = (cle) => P.droitDepuisCle(cle, TABLE, { regle: "domaine", lue_le: T0 }, cle, T0);
await essai("droitCouvre : commune, EPCI, département (pas les communes), réseau national", () => {
  assert.ok(P.droitCouvre([d("commune:84089")], "commune:84089").couvre);
  assert.ok(!P.droitCouvre([d("commune:84089")], "commune:13040").couvre);
  assert.ok(P.droitCouvre([d("epci:200054807")], "commune:84089").couvre); // Pertuis est membre de la Métropole
  assert.ok(!P.droitCouvre([d("departement:13")], "commune:13001").couvre); // T2
  assert.ok(P.droitCouvre([d("departement:13")], "reseau:rd:13").couvre);
  assert.ok(!P.droitCouvre([d("departement:13")], "reseau:rd:84").couvre);
  assert.ok(P.droitCouvre([d("reseau:rrn")], "reseau:rrn").couvre);
  assert.ok(!P.droitCouvre([d("reseau:rrn")], "commune:84089").couvre);
});
await essai("droitCouvre : un droit suspendu ne couvre rien ; un syndicat est restreint à ses couches", () => {
  assert.ok(!P.droitCouvre(P.suspendrePourRevalidation([d("commune:84089")]), "commune:84089").couvre);
  const s = P.droitCouvre([d("syndicat:999999999")], "commune:84089");
  assert.deepEqual([s.couvre, s.couches], [true, ["candelabres"]]);
  assert.equal(P.droitCouvre([d("syndicat:999999999"), d("commune:84089")], "commune:84089").couches, undefined);
});
await essai("droitCouvre relit les communes de l'EPCI dans la table (retrait d'une commune)", () => {
  const droit = d("epci:200054807");
  const t2 = structuredClone(TABLE); delete t2.epci["200054807"].communes["84089"];
  assert.ok(P.droitCouvre([droit], "commune:84089", TABLE).couvre);
  assert.ok(!P.droitCouvre([droit], "commune:84089", t2).couvre);
});
await essai("fusionnerDroits ne rétablit jamais un droit révoqué ou suspendu par décision (relecture D2)", () => {
  const susp = { ...d("commune:84089"), statut: "suspendu", suspendu_pour: "decision" };
  const rev = { ...d("commune:13040"), statut: "revoque" };
  const reval = { ...d("reseau:rrn"), statut: "suspendu", suspendu_pour: "revalidation" };
  const f = P.fusionnerDroits([susp, rev, reval], [d("commune:84089"), d("commune:13040"), d("reseau:rrn")]);
  assert.deepEqual(f.map((x) => [x.identifiant, x.statut]).sort(), [["13040", "revoque"], ["84089", "suspendu"], ["rrn", "actif"]]);
});
await essai("limite de 3 : seuls comptent les produits absents du catalogue, hors « photos » (relecture E, F)", () => {
  const droits = [d("epci:200054807")];
  const att = ["13002", "13003", "13005"].map((x) => ({ produit: `commune:${x}` }));
  assert.ok(P.limitePreparationAtteinte(droits, att, "commune:13007", TABLE));
  assert.ok(!P.limitePreparationAtteinte(droits, att, "commune:13007", TABLE, (p) => p === "commune:13002"));
  assert.ok(!P.limitePreparationAtteinte(droits, att.map((a) => ({ ...a, motif: "photos" })), "commune:13007", TABLE));
});
await essai("règle de fraîcheur : date d'établissement, moins d'un an, note de version", () => {
  assert.equal(P.DUREE_DE_FRAICHEUR_MS, 365 * 864e5);
  const now = Date.parse(T0);
  assert.equal(P.dateDEtablissement({ version: "2026-10" }), "2026-10-01");
  assert.equal(P.dateDEtablissement({ version: "v3", etabli_le: "2025-06-10" }), "2025-06-10");
  assert.equal(P.dateDEtablissement({ version: "v3" }), null);
  assert.ok(P.versionFraiche({ version: "2026-10" }, now));
  assert.ok(!P.versionFraiche({ version: "x", etabli_le: "2025-12-01" }, now));
  assert.ok(P.versionFraiche({ version: "x", etabli_le: "2025-12-20" }, now));
  assert.ok(P.versionFraiche({ version: "sans-date" }, now)); // date inconnue : tenue pour fraîche (rien ne se relance)
  assert.match(P.noteDeVersion({ version: "2026-10" }), /^Version établie en octobre 2026 à partir des relevés et de la réglementation disponibles à cette date\. Une version de moins d'un an est redistribuée telle quelle ; au-delà, une nouvelle est préparée\.$/);
  assert.match(P.noteDeVersion({ version: "x", etabli_le: "2026-03-01T08:00:00Z" }), /établie le 1er mars 2026/);
});
await essai("revalidation : à jour, à envoyer après un an, à suspendre 30 jours après l'envoi", () => {
  const j = (n) => new Date(Date.parse(T0) - n * 864e5).toISOString();
  const now = Date.parse(T0);
  assert.equal(P.etatRevalidation({ inscrit_le: j(100) }, now), "a_jour");
  assert.equal(P.etatRevalidation({ inscrit_le: j(400), confirme_le: j(10) }, now), "a_jour");
  assert.equal(P.etatRevalidation({ inscrit_le: j(366) }, now), "a_envoyer");
  assert.equal(P.etatRevalidation({ inscrit_le: j(400), revalidation: { envoyee_le: j(29) } }, now), "en_attente");
  assert.equal(P.etatRevalidation({ inscrit_le: j(400), revalidation: { envoyee_le: j(31) } }, now), "a_suspendre");
  const retablis = P.retablirApresRevalidation(P.suspendrePourRevalidation([d("commune:84089")]));
  assert.equal(retablis[0].statut, "actif");
  assert.equal(retablis[0].suspendu_pour, undefined);
});
await essai("anciennes entrées (insee seul) reprises en commune:<insee> ; produits validés", () => {
  assert.equal(P.produitDe({ insee: "84089" }), "commune:84089");
  assert.ok(P.produitValide("reseau:rd:2A") && P.produitValide("reseau:rrn") && P.produitValide("commune:2B033"));
  assert.ok(!P.produitValide("reseau:dir") && !P.produitValide("commune:8408") && !P.produitValide("epci:200054807"));
});

// ---------------------------------------------------------------- 2. les fonctions Netlify, de bout en bout

journal("\nÉtape 2 — les fonctions, avec magasins en mémoire et faux prestataire de mails");
const magasin = globalThis.__magasinEssai;
await magasin("inventaire-annuaire").setJSON("index", INDEX);
await magasin("inventaire-annuaire").setJSON("perimetres", TABLE);
await magasin("inventaire-catalogue").setJSON("catalogue.json", {
  "commune:84089": { nom: "Pertuis", fichier: "kmz/pertuis.kmz", fichier_csv: "csv/pertuis.csv", releve: "octobre 2026", version: "2026-10", couches: { panneaux: 1786, candelabres: 1047 } },
  "13040": { nom: "Fuveau", fichier: "kmz/fuveau.kmz", releve: "novembre 2026", version: "2026-11", couches: { panneaux: 900 } }, // ancienne clé
});
await magasin("inventaire-catalogue").set("kmz/pertuis.kmz", new TextEncoder().encode("KMZ-PERTUIS").buffer);
await magasin("inventaire-catalogue").set("kmz/fuveau.kmz", new TextEncoder().encode("KMZ-FUVEAU").buffer);

const F = {};
for (const n of ["inscription", "confirmation", "demande", "fichier", "acces", "extension", "admin", "revalidation", "catalogue"])
  F[n] = (await import(`../netlify/functions/inventaire-${n}.mts`)).default;
let ip = 0;
const appel = async (fn, { methode = "POST", chemin = "/", corps, cookie, entetes = {} } = {}) => {
  const req = new Request(`https://example.org${chemin}`, {
    method: methode, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...entetes },
    ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
  });
  const r = await fn(req, { ip: `192.0.2.${++ip % 250}` });
  const texte = await r.text();
  let j; try { j = JSON.parse(texte); } catch { j = texte; }
  return { statut: r.status, j, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
};
/** Inscription complète : inscription, lien du mail, confirmation ; rend le cookie de session. */
async function inscrire(adresse, extra = {}) {
  const r = await appel(F.inscription, { corps: { adresse, ...extra } });
  assert.equal(r.statut, 200, JSON.stringify(r.j));
  const c = await appel(F.confirmation, { corps: { jeton: dernierLien(adresse) } });
  assert.equal(c.statut, 200, JSON.stringify(c.j));
  return c.cookie;
}
const demande = (cookie, produit, motif) => appel(F.demande, { cookie, corps: { produit, nom: produit, ...(motif ? { motif } : {}) } });
const fichier = (cookie, q) => appel(F.fichier, { methode: "GET", chemin: `/api/inventaire/fichier?${q}`, cookie });
const inscritParAdresse = async (a) => {
  for (const [k, v] of MAGASINS.get("inventaire-inscrits")) if (!k.startsWith("adresse:") && JSON.parse(v).adresse === a) return JSON.parse(v);
};
const ecrireInscrit = (i) => magasin("inventaire-inscrits").setJSON(i.id, i);

await essai("aperçu : rend le périmètre et l'état des produits, sans rien garder ni envoyer", async () => {
  const avant = [MAILS.length, MAGASINS.get("inventaire-inscrits")?.size ?? 0, MAGASINS.get("inventaire-a-verifier")?.size ?? 0];
  const r = await appel(F.acces, { chemin: "/api/acces/apercu", corps: { adresse: "prenom.nom@mairie-pertuis.example.org", produit: "commune:13040" } });
  assert.equal(r.statut, 200);
  assert.equal(r.j.perimetres[0].produits[0].etat, "pret");
  assert.equal(r.j.couvre, false); // Fuveau n'est pas dans le périmètre de la mairie de Pertuis
  assert.deepEqual([MAILS.length, MAGASINS.get("inventaire-inscrits")?.size ?? 0, MAGASINS.get("inventaire-a-verifier")?.size ?? 0], avant);
  assert.equal((await appel(F.acces, { chemin: "/api/acces/apercu", corps: { adresse: "x@wanadoo.fr" } })).j.statut, "verification_manuelle");
});
let cPertuis;
await essai("mairie : inscription (couvre), confirmation, demande et fichier de sa commune", async () => {
  const r = await appel(F.inscription, { corps: { adresse: "prenom.nom@mairie-pertuis.example.org", produit_demande: "commune:84089" } });
  assert.deepEqual([r.statut, r.j.statut, r.j.couvre], [200, "lien_envoye", true]);
  assert.equal(MAILS.at(-1).subject, "Votre lien d'accès à InfraCarto");
  cPertuis = (await appel(F.confirmation, { corps: { jeton: dernierLien("prenom.nom@mairie-pertuis.example.org") } })).cookie;
  const dm = await demande(cPertuis, "commune:84089");
  assert.equal(dm.j.statut, "pret");
  const f = await fichier(cPertuis, "produit=commune:84089");
  assert.deepEqual([f.statut, f.j], [200, "KMZ-PERTUIS"]);
});
await essai("mairie : hors de son périmètre, 403 hors_perimetre à la demande comme au fichier", async () => {
  const dm = await demande(cPertuis, "commune:13040");
  assert.deepEqual([dm.statut, dm.j.erreur, dm.j.perimetres], [403, "hors_perimetre", ["Pertuis"]]);
  const f = await fichier(cPertuis, "insee=13040");
  assert.deepEqual([f.statut, f.j.erreur], [403, "hors_perimetre"]);
  assert.equal((await demande(cPertuis, "reseau:rrn")).statut, 403);
});
await essai("« Mon accès » : droits, produits et leur état", async () => {
  const r = await appel(F.acces, { methode: "GET", chemin: "/api/inventaire/acces", cookie: cPertuis });
  assert.equal(r.j.droits.length, 1);
  assert.deepEqual(r.j.droits[0].produits.map((p) => [p.id, p.etat]), [["commune:84089", "obtenu"]]);
  assert.equal(r.j.revalidation, "a_jour");
});
await essai("intercommunalité : toutes ses communes, au plus 3 en préparation ; un inventaire prêt n'est pas limité", async () => {
  const c = await inscrire("prenom.nom@ampmetropole.fr");
  for (const insee of ["13002", "13003", "13005"]) { const x = await demande(c, `commune:${insee}`); assert.equal(x.j.statut, "en_attente", JSON.stringify(x)); }
  const quatrieme = await demande(c, "commune:13007");
  assert.deepEqual([quatrieme.statut, quatrieme.j.erreur], [409, "limite_preparation"]);
  assert.equal((await demande(c, "commune:13040")).j.statut, "pret"); // Fuveau, ancienne clé du catalogue
  assert.equal((await demande(c, "commune:84089")).j.statut, "pret"); // Pertuis (84) est membre de la Métropole
  assert.equal((await demande(c, "reseau:rd:13")).statut, 403);
  assert.equal((await demande(c, "commune:13004")).statut, 403); // Arles n'est pas membre de la Métropole
  assert.equal((await demande(c, "commune:13003")).j.statut, "en_attente"); // déjà en file : pas un doublon
});
await essai("agent du ministère : réseau national seulement", async () => {
  const c = await inscrire("prenom.nom@developpement-durable.gouv.fr");
  assert.equal((await demande(c, "reseau:rrn")).j.statut, "en_attente");
  assert.equal((await demande(c, "commune:84089")).statut, 403);
  assert.equal((await demande(c, "reseau:rd:13")).statut, 403);
});
await essai("département : son réseau départemental, pas les communes (T2)", async () => {
  const c = await inscrire("prenom.nom@departement13.fr");
  assert.equal((await demande(c, "reseau:rd:13")).j.statut, "en_attente");
  assert.equal((await demande(c, "commune:13001")).statut, 403);
});
await essai("préfecture : lien envoyé, libre accès seulement, aucun inventaire", async () => {
  const r = await appel(F.inscription, { corps: { adresse: "prenom.nom@bouches-du-rhone.gouv.fr" } });
  assert.deepEqual([r.j.statut, r.j.perimetres.map((p) => p.acces)], ["lien_envoye", ["libre"]]);
  const c = (await appel(F.confirmation, { corps: { jeton: dernierLien("prenom.nom@bouches-du-rhone.gouv.fr") } })).cookie;
  assert.equal((await demande(c, "commune:13001")).statut, 403);
});
const taille = (nom) => MAGASINS.get(nom)?.size ?? 0;
const derniereAVerifier = () => [...MAGASINS.get("inventaire-a-verifier").values()].map(JSON.parse).at(-1);
await essai("ville et métropole : lien pour la métropole, la commune cochée part en vérification à la main", async () => {
  const avant = taille("inventaire-a-verifier");
  const r = await appel(F.inscription, { corps: { adresse: "prenom.nom@ville-et-metropole.example.org", choix: ["commune:13001", "reseau:rrn"] } });
  assert.equal(r.j.statut, "lien_envoye");
  assert.deepEqual([taille("inventaire-a-verifier") - avant, derniereAVerifier().perimetres_a_verifier], [1, ["commune:13001"]]); // reseau:rrn ignoré
  // la preuve du jeton est la fiche du périmètre accordé (la métropole), pas celle de la mairie
  const { verifier } = await import("../netlify/lib/inventaire.mts");
  assert.equal(verifier(dernierLien("prenom.nom@ville-et-metropole.example.org"), ["confirmation"]).fiche, "f-amp-territoire");
});
await essai("relecture B : domaine mutualisé sans case cochée → tout part en vérification, mail de vérification", async () => {
  const [av, m] = [taille("inventaire-a-verifier"), MAILS.length];
  const r = await appel(F.inscription, { corps: { adresse: "agent@collectivites.example.org" } });
  assert.deepEqual([r.statut, r.j.statut], [202, "verification_manuelle"]);
  assert.equal(taille("inventaire-a-verifier") - av, 1);
  assert.deepEqual(derniereAVerifier().perimetres_a_verifier.sort(), ["commune:13040", "commune:13087"]);
  assert.ok(MAILS.slice(m).some((x) => x.to === "agent@collectivites.example.org" && /vérifions/.test(x.subject)));
});
await essai("déclaration jamais perdue, même avec un accès immédiat", async () => {
  const av = taille("inventaire-a-verifier");
  await appel(F.inscription, { corps: { adresse: "decl@mairie-pertuis.example.org", declaration: { type: "commune", territoire: "Pertuis et\nLauris" } } });
  assert.equal(taille("inventaire-a-verifier") - av, 1);
  assert.equal(derniereAVerifier().declaration.territoire, "Pertuis et Lauris");
});
await essai("syndicat (adresse hors Annuaire) : déclaration, validation à la main, couches seulement", async () => {
  const adresse = "eclairage@syndicat.example.org";
  const r = await appel(F.inscription, { corps: { adresse, declaration: { type: "syndicat", territoire: "Syndicat d'éclairage", fonction: "technicien" } } });
  assert.deepEqual([r.statut, r.j.statut], [202, "verification_manuelle"]);
  const [id, brut] = [...MAGASINS.get("inventaire-a-verifier")].find(([, v]) => JSON.parse(v).adresse === adresse);
  assert.equal(JSON.parse(brut).declaration.territoire, "Syndicat d'éclairage");
  const auth = { authorization: "Bearer admin-d-essai" };
  const v = await appel(F.admin, { entetes: auth, corps: { valider: id, perimetres: ["syndicat:999999999"], verifie_par: "MC" } });
  assert.equal(v.j.statut, "lien_envoye");
  const c = (await appel(F.confirmation, { corps: { jeton: dernierLien(adresse) } })).cookie;
  const dm = await demande(c, "commune:84089"); // prête, mais le fichier complet n'est pas pour un droit restreint
  assert.equal(dm.j.statut, "en_attente");
  assert.equal((await fichier(c, "produit=commune:84089")).j.erreur, "demande_requise");
  assert.equal((await demande(c, "commune:13001")).statut, 403);
  const i = await inscritParAdresse(adresse);
  assert.deepEqual([i.droits[0].type, i.droits[0].couches, i.droits[0].source.verifie_par], ["syndicat", ["candelabres"], "MC"]);
});
await essai("extension : demandée, listée dans « Mon accès », accordée (changement de poste : remplace) ; T8", async () => {
  const e = await appel(F.extension, { cookie: cPertuis, corps: { territoire: "Fuveau (commune)", produit: "commune:13040", motif: "changement_de_poste", precision: "mutation" } });
  assert.equal(e.statut, 202);
  const vue = await appel(F.acces, { methode: "GET", chemin: "/api/inventaire/acces", cookie: cPertuis });
  assert.equal(vue.j.extensions[0].territoire, "Fuveau (commune)");
  assert.equal(MAILS.at(-1).subject.startsWith("[InfraCarto] Une demande d'extension"), true);
  assert.ok(!MAILS.at(-1).text.includes("mairie-pertuis")); // la notification interne ne porte pas l'adresse
  const auth = { authorization: "Bearer admin-d-essai" };
  assert.equal((await appel(F.admin, { entetes: auth, corps: { accorder_extension: e.j.id, perimetres: ["commune:13040"], remplacer: true } })).j.statut, "accordee");
  assert.equal((await demande(cPertuis, "commune:13040")).j.statut, "pret");
  // Pertuis n'est plus dans le périmètre, mais ce qui a été obtenu reste téléchargeable (T8)…
  assert.equal((await fichier(cPertuis, "produit=commune:84089")).statut, 200);
  // …et ne se redemande plus
  assert.equal((await demande(cPertuis, "commune:84089")).j.erreur, "hors_perimetre");
  const apres = await appel(F.acces, { methode: "GET", chemin: "/api/inventaire/acces", cookie: cPertuis });
  assert.deepEqual(apres.j.obtenus_hors_perimetre.map((x) => x.produit), ["commune:84089"]);
});
await essai("revalidation annuelle : lien après un an, suspension à 30 jours, rétablissement au clic", async () => {
  const adresse = "prenom.nom@departement13.fr";
  const { cookieDeSession } = await import("../netlify/lib/inventaire.mts");
  let i = await inscritParAdresse(adresse);
  const c = cookieDeSession(i.id).split(";")[0]; // session neuve (le lien d'inscription, lui, est déjà consommé)
  i.confirme_le = new Date(Date.now() - 400 * 864e5).toISOString();
  await ecrireInscrit(i);
  const n = MAILS.length;
  await F.revalidation();
  assert.equal(MAILS.length, n + 1);
  assert.equal(MAILS.at(-1).subject, "InfraCarto : confirmez votre adresse pour garder votre accès");
  const lien = dernierLien(adresse);
  i = await inscritParAdresse(adresse);
  assert.ok(i.revalidation.envoyee_le && !i.revalidation.suspendu_le);
  await F.revalidation(); // pas de second envoi
  assert.equal(MAILS.length, n + 1);
  i.revalidation.envoyee_le = new Date(Date.now() - 31 * 864e5).toISOString();
  await ecrireInscrit(i);
  await F.revalidation();
  i = await inscritParAdresse(adresse);
  assert.deepEqual([!!i.revalidation.suspendu_le, i.droits[0].statut], [true, "suspendu"]);
  assert.equal((await demande(c, "reseau:rd:13")).j.erreur, "revalidation_requise");
  assert.equal((await appel(F.acces, { methode: "GET", chemin: "/api/inventaire/acces", cookie: c })).j.revalidation, "suspendu");
  assert.equal((await appel(F.confirmation, { corps: { jeton: lien } })).statut, 200); // le clic, même après 30 jours
  i = await inscritParAdresse(adresse);
  assert.deepEqual([i.revalidation, i.droits[0].statut], [undefined, "actif"]);
  assert.equal((await demande(c, "reseau:rd:13")).j.statut, "en_attente");
});
await essai("lien de revalidation : ne vaut que pour l'inscrit de cette adresse", async () => {
  const { signer } = await import("../netlify/lib/inventaire.mts");
  const faux = signer({ typ: "revalidation", jti: "j-autre", id: "un-autre", adresse: "prenom.nom@departement13.fr", exp: Date.now() + 1e6 });
  assert.equal((await appel(F.confirmation, { corps: { jeton: faux } })).statut, 400);
});
await essai("inscrit d'avant le 09/12 (sans droits, entrées par INSEE) : droits repris de sa fiche", async () => {
  const { cookieDeSession, empreinte } = await import("../netlify/lib/inventaire.mts");
  const ancien = {
    id: "ancien-1", adresse: "dgs@mairie-pertuis.example.org", inscrit_le: "2026-12-07T10:00:00.000Z", derniere_action: "2026-12-07T10:00:00.000Z",
    preuve: { regle: "domaine", fiche_annuaire: "f-mairie-pertuis", lue_le: "2026-12-07T10:00:00.000Z" }, prospection_refusee: true,
    historique: [{ insee: "84089", nom: "Pertuis", service: "inventaire", version: "2026-10", le: "2026-12-07T10:05:00.000Z" }],
    en_attente: [{ insee: "13087", nom: "Rousset", demande_le: "2026-12-07T10:06:00.000Z" }],
  };
  await ecrireInscrit(ancien);
  await magasin("inventaire-inscrits").set(`adresse:${empreinte(ancien.adresse)}`, ancien.id);
  const c = cookieDeSession(ancien.id).split(";")[0];
  assert.equal((await fichier(c, "insee=84089")).statut, 200);
  assert.equal((await demande(c, "commune:84089")).j.statut, "pret");
  // relecture : une demande déjà en file ne vaut pas droit (Rousset n'est pas dans le périmètre de la mairie de Pertuis)
  assert.equal((await demande(c, "commune:13087")).statut, 403);
  assert.equal((await demande(c, "commune:13040")).statut, 403);
  const i = await inscritParAdresse(ancien.adresse);
  assert.deepEqual([i.droits[0].identifiant, i.droits[0].source.regle], ["84089", "reprise"]);
});
const auth = { authorization: "Bearer admin-d-essai" };
await essai("relecture C : jetons typés — un lien de revalidation ou un jeton sans type ne sert pas de cookie, ni l'inverse", async () => {
  const { signer, cookieDeSession } = await import("../netlify/lib/inventaire.mts");
  const i = await inscritParAdresse("prenom.nom@departement13.fr");
  for (const jeton of [signer({ typ: "revalidation", jti: "x", id: i.id, adresse: i.adresse, exp: Date.now() + 1e9 }), signer({ id: i.id, exp: Date.now() + 1e9 })]) {
    assert.equal((await fichier(`infrabox_inventaire=${jeton}`, "produit=reseau:rd:13")).statut, 401);
  }
  const session = cookieDeSession(i.id).split(";")[0].slice("infrabox_inventaire=".length);
  assert.equal((await appel(F.confirmation, { corps: { jeton: session } })).statut, 400);
});
await essai("relecture D : lien de confirmation à usage unique (rejeu après révocation refusé) ; double clic sans erreur", async () => {
  const a = "d1@mairie-pertuis.example.org";
  await appel(F.inscription, { corps: { adresse: a } });
  const lien = dernierLien(a);
  const c1 = await appel(F.confirmation, { corps: { jeton: lien } });
  assert.equal(c1.statut, 200);
  const c2 = await appel(F.confirmation, { corps: { jeton: lien }, cookie: c1.cookie }); // double clic, même navigateur
  assert.deepEqual([c2.statut, c2.j.statut], [200, "inscrit"]);
  const i = await inscritParAdresse(a);
  assert.equal((await appel(F.admin, { entetes: auth, corps: { revoquer: i.id } })).j.statut, "revoque");
  const rejeu = await appel(F.confirmation, { corps: { jeton: lien } });
  assert.deepEqual([rejeu.statut, rejeu.j.erreur], [400, "lien_deja_utilise"]);
  assert.equal(await inscritParAdresse(a), undefined);
});
await essai("relecture D2 et 3 : droit suspendu par l'équipe non rétabli par une réinscription ; sa file purgée", async () => {
  const a = "d2@ampmetropole.fr";
  const c = await inscrire(a);
  assert.equal((await demande(c, "commune:13008")).j.statut, "en_attente");
  let i = await inscritParAdresse(a);
  await appel(F.admin, { entetes: auth, corps: { suspendre_droit: { inscrit: i.id, droit: i.droits[0].id } } });
  i = await inscritParAdresse(a);
  assert.deepEqual([i.droits[0].statut, i.en_attente.length], ["suspendu", 0]);
  assert.ok(!JSON.parse(MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:13008")) ?? "[]").some((x) => x.inscrit === i.id));
  await inscrire(a);
  assert.deepEqual((await inscritParAdresse(a)).droits.map((x) => x.statut), ["suspendu"]);
  assert.equal((await demande(c, "commune:13008")).statut, 403);
});
await essai("relecture E : le motif « photos » est écrit dans la file et ne compte pas dans la limite", async () => {
  const c = await inscrire("e1@ampmetropole.fr");
  for (const x of ["13009", "13031", "13032"]) assert.equal((await demande(c, `commune:${x}`, "photos")).j.statut, "prevenu");
  for (const x of ["13012", "13013", "13014"]) assert.equal((await demande(c, `commune:${x}`)).j.statut, "en_attente");
  assert.equal((await demande(c, "commune:13015")).statut, 409);
  assert.deepEqual(JSON.parse(MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:13009"))).map((x) => x.motif), ["photos"]);
  assert.equal(JSON.parse(MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:13012")))[0].motif, undefined);
});
for (const sansEtag of [false, true]) {
  await essai(`relecture E2 : 8 demandes simultanées d'un EPCI → 3 acceptées (${sansEtag ? "repli sans etag" : "écriture conditionnelle par etag"})`, async () => {
    SANS_ETAG = sansEtag;
    try {
      const a = `e2${sansEtag ? "b" : "a"}@ampmetropole.fr`;
      const c = await inscrire(a);
      const rs = await Promise.all(["13016", "13019", "13020", "13021", "13022", "13023", "13024", "13025"].map((x) => demande(c, `commune:${x}`)));
      assert.equal(rs.filter((r) => r.j.statut === "en_attente").length, 3);
      assert.equal(rs.filter((r) => r.statut === 409).length, 5);
      assert.equal((await inscritParAdresse(a)).en_attente.length, 3);
    } finally { SANS_ETAG = false; }
  });
}
await essai("relecture F : un inventaire devenu prêt ne compte plus dans la limite", async () => {
  const c = await inscrire("e3@ampmetropole.fr");
  for (const x of ["13026", "13028", "13029"]) assert.equal((await demande(c, `commune:${x}`)).j.statut, "en_attente");
  assert.equal((await demande(c, "commune:13030")).statut, 409);
  const cat = JSON.parse(MAGASINS.get("inventaire-catalogue").get("catalogue.json"));
  for (const x of ["13026", "13028", "13029"]) cat[`commune:${x}`] = { nom: x, fichier: "kmz/fuveau.kmz", version: "1" }; // sans couches
  await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
  assert.equal((await demande(c, "commune:13030")).j.statut, "en_attente");
  const cata = await appel(F.catalogue, { methode: "GET", chemin: "/api/inventaire/catalogue?produit=commune:13026" });
  assert.deepEqual([cata.statut, cata.j.total], [200, 0]); // catalogue sans couches : pas d'erreur
});
await essai("relecture G et H : reprise d'un inscrit d'avant par les règles du jour ; rien d'enregistré sans index", async () => {
  const { droitsDe } = await import("../netlify/lib/inventaire.mts");
  const base = { inscrit_le: "2026-12-07", derniere_action: "2026-12-07", prospection_refusee: true, historique: [], en_attente: [] };
  const isp = { ...base, id: "anc-isp", adresse: "nimporte.qui@wanadoo.fr", preuve: { regle: "domaine", fiche_annuaire: "f-mairie-wanadoo", lue_le: "x" } };
  await ecrireInscrit(isp);
  assert.deepEqual(await droitsDe(isp), []);
  const idx = MAGASINS.get("inventaire-annuaire").get("index");
  MAGASINS.get("inventaire-annuaire").delete("index");
  const p = { ...base, id: "anc-2", adresse: "dgs2@mairie-pertuis.example.org", preuve: { regle: "domaine", fiche_annuaire: "f-mairie-pertuis", lue_le: "x" } };
  await ecrireInscrit(p);
  assert.deepEqual(await droitsDe(p), []);
  assert.equal(JSON.parse(MAGASINS.get("inventaire-inscrits").get("anc-2")).droits, undefined);
  MAGASINS.get("inventaire-annuaire").set("index", idx);
  assert.deepEqual((await droitsDe(JSON.parse(MAGASINS.get("inventaire-inscrits").get("anc-2")))).map((x) => x.identifiant), ["84089"]);
});
await essai("relecture K : revalidation sans prestataire → rien n'est noté envoyé (repris la nuit suivante)", async () => {
  const { cookieDeSession } = await import("../netlify/lib/inventaire.mts");
  const a = "k@mairie-pertuis.example.org";
  await inscrire(a);
  const i = await inscritParAdresse(a); i.confirme_le = "2025-01-01T00:00:00.000Z"; await ecrireInscrit(i);
  const url = process.env.INFRABOX_MAIL_API_URL; delete process.env.INFRABOX_MAIL_API_URL;
  try { for (let n = 0; n < 40; n++) await F.revalidation(); } finally { process.env.INFRABOX_MAIL_API_URL = url; } // lots : faire le tour
  assert.equal((await inscritParAdresse(a)).revalidation, undefined);
  for (let n = 0; n < 40 && !(await inscritParAdresse(a)).revalidation; n++) await F.revalidation();
  assert.ok((await inscritParAdresse(a)).revalidation.envoyee_le);
  void cookieDeSession;
});
await essai("point 11 : au clic de revalidation, un droit que l'Annuaire ne prouve plus est suspendu et sa file purgée", async () => {
  const { cookieDeSession } = await import("../netlify/lib/inventaire.mts");
  const a = "r11@mairie-pertuis.example.org";
  await inscrire(a);
  let i = await inscritParAdresse(a);
  const c = cookieDeSession(i.id).split(";")[0];
  assert.equal((await demande(c, "commune:84089")).j.statut, "pret");
  // l'équipe rend Pertuis « en préparation » pour l'essai : on retire la mise en file par un faux produit en attente
  i = await inscritParAdresse(a); i.en_attente.push({ produit: "commune:84089", nom: "Pertuis", demande_le: T0 }); i.confirme_le = "2025-01-01T00:00:00.000Z"; await ecrireInscrit(i);
  for (let n = 0; n < 40 && !(await inscritParAdresse(a)).revalidation; n++) await F.revalidation();
  const lien = dernierLien(a);
  // entre-temps, le domaine a quitté l'Annuaire
  const idx = MAGASINS.get("inventaire-annuaire").get("index");
  await magasin("inventaire-annuaire").setJSON("index", R.construireIndex(FICHES.filter((f) => !f.id.includes("pertuis")), T0));
  try { assert.equal((await appel(F.confirmation, { corps: { jeton: lien } })).statut, 200); }
  finally { MAGASINS.get("inventaire-annuaire").set("index", idx); }
  i = await inscritParAdresse(a);
  assert.deepEqual([i.droits[0].statut, i.droits[0].suspendu_pour, i.en_attente.length], ["suspendu", "annuaire", 0]);
  // ce qui a été obtenu reste téléchargeable dans la version obtenue (T8)
  assert.equal((await fichier(c, "produit=commune:84089")).statut, 200);
});
await essai("point 10 : hors périmètre, la version obtenue si elle est gardée, sinon 410 expliqué", async () => {
  const cat = JSON.parse(MAGASINS.get("inventaire-catalogue").get("catalogue.json"));
  cat["commune:84089"] = { ...cat["commune:84089"], version: "2027-01", fichier: "kmz/pertuis-2027.kmz", versions: { "2026-10": { fichier: "kmz/pertuis.kmz" } } };
  await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
  await magasin("inventaire-catalogue").set("kmz/pertuis-2027.kmz", new TextEncoder().encode("KMZ-PERTUIS-2027").buffer);
  // cPertuis : Pertuis obtenu en 2026-10, puis changement de poste vers Fuveau
  assert.equal((await fichier(cPertuis, "produit=commune:84089")).j, "KMZ-PERTUIS");
  delete cat["commune:84089"].versions;
  await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
  const f = await fichier(cPertuis, "produit=commune:84089");
  assert.deepEqual([f.statut, f.j.erreur, f.j.version_obtenue], [410, "version_plus_disponible", "2026-10"]);
  // dans le périmètre, la version actuelle
  const c = await inscrire("v@mairie-pertuis.example.org");
  await demande(c, "commune:84089");
  assert.equal((await fichier(c, "produit=commune:84089")).j, "KMZ-PERTUIS-2027");
});
await essai("fraîcheur : un second agent de la même commune reçoit la version existante, sans préparation ; note à l'écran et dans le mail", async () => {
  const fileAvant = MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:84089")) ?? null;
  const a = "second@mairie-pertuis.example.org";
  const c = await inscrire(a);
  const m = MAILS.length;
  const r = await demande(c, "commune:84089");
  assert.deepEqual([r.j.statut, r.j.version.fraiche, r.j.mise_a_jour], ["pret", true, undefined]);
  assert.match(r.j.note, /^Version établie /);
  assert.equal((await inscritParAdresse(a)).en_attente.length, 0);
  assert.equal(MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:84089")) ?? null, fileAvant); // aucune préparation
  const mail = MAILS.slice(m).find((x) => x.to === a);
  assert.equal(mail.subject, "InfraCarto : votre inventaire");
  assert.ok(mail.text.includes(r.j.note));
  await demande(c, "commune:84089");
  assert.equal(MAILS.slice(m).filter((x) => x.to === a).length, 1); // même version : pas de second mail
});
await essai("fraîcheur : version de plus d'un an servie, nouvelle préparation lancée (file « mise_a_jour »), puis déjà en cours", async () => {
  const cat = JSON.parse(MAGASINS.get("inventaire-catalogue").get("catalogue.json"));
  const fuveau = cat["13040"];
  cat["13040"] = { ...fuveau, version: "2025-06", etabli_le: "2025-06-10" };
  await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
  await magasin("inventaire-catalogue").set("kmz/fuveau.kmz", new TextEncoder().encode("KMZ-FUVEAU").buffer);
  try {
    const a = "fr1@ampmetropole.fr";
    const c = await inscrire(a);
    const r = await demande(c, "commune:13040");
    assert.deepEqual([r.j.statut, r.j.version.fraiche, r.j.mise_a_jour], ["pret", false, "lancee"]);
    assert.match(r.j.note, /établie le 10 juin 2025/);
    assert.equal((await fichier(c, "produit=commune:13040")).j, "KMZ-FUVEAU"); // l'ancienne servie en attendant
    assert.deepEqual((await inscritParAdresse(a)).en_attente.map((x) => [x.produit, x.motif]), [["commune:13040", "mise_a_jour"]]);
    assert.ok(JSON.parse(MAGASINS.get("inventaire-file").get(P.cleDeFile("commune:13040"))).some((x) => x.motif === "mise_a_jour"));
    assert.ok(MAILS.some((x) => x.to === a && /une nouvelle est en préparation/.test(x.text)));
    assert.equal((await demande(c, "commune:13040")).j.mise_a_jour, "deja_en_preparation");
    // la mise à jour compte dans la limite : avec deux autres préparations, la troisième passe, la quatrième non
    for (const x of ["13033", "13035"]) assert.equal((await demande(c, `commune:${x}`)).j.statut, "en_attente");
    assert.equal((await demande(c, "commune:13037")).statut, 409);
    // limite atteinte : une autre version périmée est servie, sa mise à jour n'est pas lancée (et la réponse le dit)
    const a2 = "fr2@ampmetropole.fr", c2 = await inscrire(a2);
    for (const x of ["13039", "13041", "13042"]) await demande(c2, `commune:${x}`);
    const r2 = await demande(c2, "commune:13040");
    assert.deepEqual([r2.j.statut, r2.j.mise_a_jour], ["pret", "limite"]);
    // nouvelle version publiée (fraîche) : la mise à jour ne compte plus dans la limite
    cat["13040"] = { ...fuveau, version: "2026-12", etabli_le: "2026-12-01" };
    await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
    assert.equal((await demande(c, "commune:13037")).j.statut, "en_attente");
    const pub = await appel(F.catalogue, { methode: "GET", chemin: "/api/inventaire/catalogue?produit=commune:13040" });
    assert.deepEqual([pub.j.etabli_le, pub.j.fraiche], ["2026-12-01", true]);
    assert.match(pub.j.note, /établie le 1er décembre 2026/);
  } finally {
    cat["13040"] = fuveau;
    await magasin("inventaire-catalogue").setJSON("catalogue.json", cat);
  }
});
await essai("empreinte d'un texte absent → 400, pas 500 ; texte libre hors des objets de mail", async () => {
  const L = await import("../netlify/lib/inventaire.mts");
  assert.throws(() => L.empreinte(undefined), L.RequeteInvalide);
  const r = await L.traiter(async () => { L.empreinte(undefined); return new Response(""); })();
  assert.equal(r.status, 400);
  assert.equal(L.texteSur("a\r\nBcc: x\u2028y", 50), "a Bcc: x y");
});
await essai("table des périmètres : magasin d'abord, sinon fichier du site (une lecture, gardée en mémoire), sinon rien", async () => {
  const L = await import("../netlify/lib/inventaire.mts");
  const blob = MAGASINS.get("inventaire-annuaire").get("perimetres");
  MAGASINS.get("inventaire-annuaire").delete("perimetres");
  const urls = ["URL", "DEPLOY_URL", "DEPLOY_PRIME_URL"].map((k) => [k, process.env[k]]);
  const erreur = console.error; console.error = () => {};
  try {
    L.oublierTableDuSite();
    for (const k of ["DEPLOY_URL", "DEPLOY_PRIME_URL", "URL"]) delete process.env[k];
    assert.equal(await L.tablePerimetresOuNull(), null); // ni magasin ni adresse du site
    process.env.DEPLOY_PRIME_URL = "https://site.example.org";
    globalThis.__tableDuSite = null; // le site ne l'a pas : rien
    assert.equal(await L.tablePerimetresOuNull(), null);
    globalThis.__tableDuSite = TABLE;
    const n = LECTURES_TABLE.length;
    assert.equal((await L.tablePerimetresOuNull()).version, TABLE.version);
    assert.equal((await L.tablePerimetresOuNull()).version, TABLE.version);
    assert.equal(LECTURES_TABLE.length - n, 1); // gardée en mémoire du processus
    // et elle sert vraiment : un agent de la Métropole est reconnu sans table dans le magasin
    const r = await appel(F.acces, { chemin: "/api/acces/apercu", corps: { adresse: "agent.table@ampmetropole.fr" } });
    assert.equal(r.j.perimetres[0].communes, 92);
    // la table du magasin l'emporte dès qu'elle existe
    MAGASINS.get("inventaire-annuaire").set("perimetres", JSON.stringify({ ...TABLE, version: "magasin" }));
    assert.equal((await L.tablePerimetresOuNull()).version, "magasin");
  } finally {
    console.error = erreur;
    MAGASINS.get("inventaire-annuaire").set("perimetres", blob);
    for (const [k, v] of urls) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    delete globalThis.__tableDuSite; L.oublierTableDuSite();
  }
});
await essai("variable d'environnement manquante : 503 « service en préparation », ni pile ni nom de variable au client", async () => {
  const sel = process.env.INFRABOX_SEL_EMPREINTES; delete process.env.INFRABOX_SEL_EMPREINTES;
  const journalErreurs = []; const erreur = console.error; console.error = (...x) => journalErreurs.push(x.join(" "));
  try {
    for (const r of [
      await appel(F.inscription, { corps: { adresse: "x@mairie-pertuis.example.org" } }),
      await appel(F.acces, { chemin: "/api/acces/apercu", corps: { adresse: "x@mairie-pertuis.example.org" } }),
    ]) {
      assert.deepEqual([r.statut, r.j.erreur], [503, "service_en_preparation"]);
      const texte = JSON.stringify(r.j);
      assert.ok(!/INFRABOX|variable|\bat\s|\.mts/.test(texte), texte);
    }
    assert.ok(journalErreurs.some((l) => l.includes("INFRABOX_SEL_EMPREINTES"))); // le détail reste au journal du serveur
  } finally { process.env.INFRABOX_SEL_EMPREINTES = sel; console.error = erreur; }
});
await essai("table nationale du site (site/donnees/perimetres.json) : bien formée, sans adresse, adresses réelles du parcours", async () => {
  const brut = await readFile(new URL("../site/donnees/perimetres.json", import.meta.url), "utf8");
  assert.ok(!brut.includes("@"));
  const N = JSON.parse(brut);
  for (const [dom, cles] of Object.entries(N.domaines)) for (const c of cles) {
    const [t, id] = c.split(":");
    assert.ok(t === "departement" ? N.departements[id] : t === "epci" ? N.epci[id] : t === "syndicat" ? N.syndicats[id] : false, `${dom} → ${c}`);
  }
  const vu = (a) => acces(P.perimetresDeLAdresse(INDEX, N, a));
  const amp = P.perimetresDeLAdresse(INDEX, N, "agent@ampmetropole.fr");
  assert.deepEqual(acces(amp), { "epci:200054807": "immediat" });
  assert.ok(amp.perimetres[0].communes >= 90);
  assert.deepEqual(vu("agent@departement13.fr"), { "departement:13": "immediat" });
  assert.deepEqual(vu("agent@grandlyon.com"), { "epci:200046977": "immediat" });
  const synd = Object.entries(N.domaines).find(([d, c]) => c.length === 1 && c[0].startsWith("syndicat:") && !P.domaineExcluDeLaTable(d));
  assert.deepEqual(Object.values(vu(`agent@${synd[0]}`)), ["a_verifier"]); // syndicat : toujours à la main
  assert.deepEqual(vu("agent@developpement-durable.gouv.fr"), { "reseau:rrn": "immediat" });
  assert.equal(P.perimetresDeLAdresse(INDEX, N, "quelquun@gmail.com").statut, "verification_manuelle");
  // exception du 11/12 : la Collectivité européenne d'Alsace ouvre ses deux départements tout de suite…
  assert.deepEqual(vu("agent@alsace.eu"), { "departement:67": "immediat", "departement:68": "immediat" });
  // …et la Collectivité de Corse les siens (même décision du 11/12)
  assert.deepEqual(vu("agent@isula.corsica"), { "departement:2A": "immediat", "departement:2B": "immediat" });
  // aucun domaine de la table n'est une messagerie, un national ou un hébergeur (sinon il serait ignoré)
  assert.deepEqual(Object.keys(N.domaines).filter(P.domaineExcluDeLaTable), []);
});
await essai("catalogue public : par produit, et l'ancien paramètre insee", async () => {
  const a = await appel(F.catalogue, { methode: "GET", chemin: "/api/inventaire/catalogue?produit=commune:84089" });
  const b = await appel(F.catalogue, { methode: "GET", chemin: "/api/inventaire/catalogue?insee=13040" });
  const c = await appel(F.catalogue, { methode: "GET", chemin: "/api/inventaire/catalogue?produit=reseau:rrn" });
  assert.deepEqual([a.j.statut, b.j.statut, c.j.statut], ["pret", "pret", "pas_encore_pret"]);
});
await essai("aucun appel réseau hors du faux prestataire ; aucun mail ne porte d'adresse dans son objet", () => {
  assert.ok(MAILS.length > 0);
  assert.ok(MAILS.every((m) => !/@/.test(m.subject) && !/[\r\n]/.test(m.subject)));
  assert.ok(!MAILS.some((m) => /Pertuis et|Fuveau \(commune\)/.test(m.subject))); // aucun texte saisi dans un objet
});

journal(`\n${reussis} réussis, ${echecs} en échec`);
if (echecs) process.exit(1);
