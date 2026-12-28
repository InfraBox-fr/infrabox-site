// Banc local de l'inscription (23/12/2026) : le site et ses vraies fonctions (netlify/functions/), sans Netlify, sans
// installation et sans rien qui sorte de la machine.
//  - Netlify Blobs est remplacé par des magasins EN MÉMOIRE, avec la même écriture conditionnelle (etag) ;
//  - les clés sont fabriquées au hasard à chaque lancement et ne vivent que dans ce processus ;
//  - les mails sont rangés dans une liste, jamais envoyés ; tout autre appel réseau est refusé (sauf le banc lui-même).
//
// Deux usages :
//  - par les essais (outils/essais-beta-pertuis.mjs) : `const banc = await creerBanc()` puis `banc.appel(…)` ;
//  - à la main :  node outils/banc-inscription.mjs [--port 8881] [--mails] [--ouverte] [--suivi]
//    puis http://127.0.0.1:8881/ . Sans --mails, comme sans prestataire réglé. --ouverte : variables non réglées.
//    --suivi : la clé de lecture est posée, et la page modules/inventaire-admin/suivi.html s'ouvre avec elle.
//    La clé de la page des fondateurs (http://127.0.0.1:8881/modules/inventaire-admin/) est écrite à l'écran au lancement.
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, "site"), FONCTIONS = path.join(RACINE, "netlify", "functions");

// ---------------------------------------------------------------- magasins en mémoire
export const MAGASINS = new Map();   // nom → Map(clé → texte ou octets)
export const OUVERTURES = [];        // options de chaque getStore (nom, région, lecture forte)
const ETAGS = new Map();
globalThis.__magasinDuBanc = (o) => {
  OUVERTURES.push(o);
  const nom = o.name;
  if (!MAGASINS.has(nom)) MAGASINS.set(nom, new Map());
  const m = MAGASINS.get(nom);
  const tag = (k) => ETAGS.get(nom + "\u0000" + k);
  const poser = (k, v) => { m.set(k, v); ETAGS.set(nom + "\u0000" + k, String(Math.random())); };
  const panne = () => { if (globalThis.__panneDuBanc?.(nom)) throw new Error("magasin injoignable (panne simulée)"); };
  return {
    async get(k, op) { panne(); if (!m.has(k)) return null; const v = m.get(k); return op?.type === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k) { panne(); return m.has(k) ? { data: JSON.parse(m.get(k)), etag: tag(k), metadata: {} } : null; },
    async set(k, v) { panne(); poser(k, v); },
    async setJSON(k, v, op = {}) {
      panne();
      if (op.onlyIfMatch && tag(k) !== op.onlyIfMatch) return { modified: false };
      if (op.onlyIfNew && m.has(k)) return { modified: false };
      poser(k, JSON.stringify(v)); return { modified: true, etag: tag(k) };
    },
    async delete(k) { panne(); m.delete(k); },
    async list({ prefix = "" } = {}) { panne(); return { blobs: [...m.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) }; },
  };
};
registerHooks({
  resolve(specifier, contexte, suivant) {
    if (specifier === "@netlify/blobs") return { url: "data:text/javascript,export const getStore = (o) => globalThis.__magasinDuBanc(o);", shortCircuit: true };
    if (specifier === "@netlify/functions") return { url: "data:text/javascript,export {};", shortCircuit: true };
    return suivant(specifier, contexte);
  },
});

// ---------------------------------------------------------------- variables d'essai et mails captés
const jetable = () => randomBytes(48).toString("base64");
const NOMS = ["INFRABOX_CLE_SIGNATURE", "INFRABOX_SEL_EMPREINTES", "INFRABOX_URL_SITE", "INFRABOX_CLE_ADMIN", "INFRABOX_COMMUNES_OUVERTES",
  "INFRABOX_NOTIFICATIONS_INTERNES", "INFRABOX_MAIL_FORMAT", "INFRABOX_MAIL_API_URL", "INFRABOX_MAIL_API_CLE", "INFRABOX_EXPEDITEUR", "INFRABOX_BLOBS_REGION", "INFRACARTO_CLE_SUIVI"];
export const MAILS = [];             // {url, entetes, corps} de chaque envoi capté
export const JOURNAL = [];           // tout ce que les fonctions écrivent au journal

export async function creerBanc({ base = "http://127.0.0.1", reponseMail = () => new Response(JSON.stringify({ messageId: "<essai@essai.invalid>" }), { status: 201 }),
  annuaire = null, journal = true } = {}) {
  const cles = { signature: jetable(), sel: jetable(), admin: jetable(), suivi: jetable() };
  const banc = { cles, base, MAGASINS, MAILS, JOURNAL, reponseMail, annuaire, appelsReseau: [] };

  /** Pose les variables d'un serveur réglé (`regler()`), réglé avec Brevo (`regler({mails: true})`), ou rien (`deregler()`). */
  banc.deregler = () => { for (const n of NOMS) delete process.env[n]; process.env.URL = banc.base; };
  banc.regler = ({ mails = false, communes } = {}) => {
    banc.deregler();
    Object.assign(process.env, { INFRABOX_CLE_SIGNATURE: cles.signature, INFRABOX_SEL_EMPREINTES: cles.sel, INFRABOX_URL_SITE: banc.base, INFRABOX_CLE_ADMIN: cles.admin,
      ...(communes === undefined ? {} : { INFRABOX_COMMUNES_OUVERTES: communes }),
      ...(mails ? { INFRABOX_MAIL_FORMAT: "brevo", INFRABOX_MAIL_API_CLE: jetable(), INFRABOX_EXPEDITEUR: "infrabox@essai.invalid", INFRABOX_NOTIFICATIONS_INTERNES: "equipe@essai.invalid" } : {}) });
  };
  /** La clé de lecture du compteur et des retours (suivi.mts), indépendante des autres. */
  banc.reglerSuivi = (cle = cles.suivi) => { process.env.INFRACARTO_CLE_SUIVI = cle; };
  banc.vider = () => { for (const m of MAGASINS.values()) m.clear(); MAILS.length = 0; };

  const fetchOrigine = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === "https://api.brevo.com/v3/smtp/email") { MAILS.push({ url: u, entetes: init.headers, corps: JSON.parse(init.body) }); return banc.reponseMail(); }
    if (u.startsWith("https://api-lannuaire.service-public.fr/")) { banc.appelsReseau.push(u); if (banc.annuaire) return banc.annuaire(); }
    if (u === `${banc.base}/donnees/perimetres.json`) return new Response(await readFile(path.join(SITE, "donnees", "perimetres.json")), { status: 200 });
    if (u.startsWith(banc.base + "/")) return (await banc.servir(new Request(u, init))) ?? new Response("absent", { status: 404 });
    throw new Error(`appel réseau refusé par le banc : ${u}`);
  };
  banc.fermer = () => { globalThis.fetch = fetchOrigine; };
  if (journal) for (const n of ["log", "error"]) { const o = console[n]; console[n] = (...a) => { JOURNAL.push(a.join(" ")); if (banc.bavard) o(...a); }; banc[`dire_${n}`] = o; }

  // ---------------------------------------------------------------- les fonctions, par leur chemin (comme Netlify)
  banc.fonctions = {}; const routes = new Map();
  for (const f of (await readdir(FONCTIONS)).filter((x) => x.endsWith(".mts"))) {
    const m = await import(pathToFileURL(path.join(FONCTIONS, f)).href);
    banc.fonctions[f.replace(/\.mts$/, "")] = m;
    // une fonction d'arrière-plan ne répond qu'à son adresse standard, jamais à un `path` (constaté sur Netlify, 23/12/2026)
    if (m.config?.background) routes.set(`/.netlify/functions/${f.replace(/\.mts$/, "")}`, m);
    else for (const p of [m.config?.path ?? []].flat()) routes.set(p, m);
  }
  banc.ip = "192.0.2.1";
  /** La réponse d'une fonction, ou null si aucune n'a ce chemin (le fichier statique prend alors le relais). */
  banc.servir = async (req) => {
    const m = routes.get(new URL(req.url).pathname);
    if (!m) return null;
    const methodes = m.config.method ? [m.config.method].flat() : null;
    if (methodes && !methodes.includes(req.method)) return null;
    if (m.config.background) { banc.arrierePlan = m.default(req, { ip: banc.ip }); return new Response(null, { status: 202 }); }
    return m.default(req, { ip: banc.ip });
  };
  /** Appel d'une route comme le ferait le navigateur : {statut, j, cookie, r}. */
  banc.appel = async (chemin, { corps, cookie, cle, methode = corps === undefined ? "GET" : "POST", brut = false, texte, entetes = {} } = {}) => {
    const r = await banc.servir(new Request(banc.base + chemin, { method: methode,
      headers: { ...(corps !== undefined || texte !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...(cle ? { authorization: `Bearer ${cle}` } : {}), ...entetes },
      body: texte ?? (corps === undefined ? undefined : JSON.stringify(corps)) }));
    if (!r) return { statut: 404, j: null, r: null };
    const pose = r.headers.get("set-cookie");
    return { statut: r.status, r, cookiePose: pose, cookie: pose?.split(";")[0], j: brut ? null : await r.json().catch(() => null) };
  };
  return banc;
}

// ---------------------------------------------------------------- serveur local (127.0.0.1 seulement)
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".csv": "text/csv", ".kmz": "application/vnd.google-earth.kmz", ".ico": "image/x-icon" };
export function ecouter(banc, port) {
  const serveur = createServer(async (q, s) => {
    try {
      const url = new URL(q.url, banc.base);
      const morceaux = []; for await (const c of q) morceaux.push(c);
      const r = banc.enPanne?.(url) ?? await banc.servir(new Request(url, { method: q.method, headers: q.headers, body: ["GET", "HEAD"].includes(q.method) ? undefined : Buffer.concat(morceaux) }));
      if (r) { s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); return; }
      let f = path.join(SITE, path.normalize(decodeURIComponent(url.pathname)));
      if (!f.startsWith(SITE)) { s.writeHead(403).end(); return; }
      if (url.pathname.endsWith("/")) f = path.join(f, "index.html");
      const contenu = await readFile(f);
      s.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" }); s.end(contenu);
    } catch { s.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end("<h1>404</h1>"); }
  });
  return new Promise((ok) => serveur.listen(port, "127.0.0.1", () => ok(serveur)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : process.argv[i + 1] ?? ""; };
  const port = Number(option("port")) || 8881;
  const banc = await creerBanc({ base: `http://127.0.0.1:${port}` });
  banc.bavard = true;
  if (process.argv.includes("--ouverte")) banc.deregler(); else banc.regler({ mails: process.argv.includes("--mails") });
  if (process.argv.includes("--suivi")) banc.reglerSuivi();
  await ecouter(banc, port);
  banc.dire_log(`Banc : ${banc.base}/  (n° de processus ${process.pid})`);
  if (!process.argv.includes("--ouverte")) banc.dire_log(`Page des fondateurs : ${banc.base}/modules/inventaire-admin/\nClé jetable de ce lancement : ${banc.cles.admin}`);
  if (process.argv.includes("--suivi")) banc.dire_log(`Page de suivi : ${banc.base}/modules/inventaire-admin/suivi.html\nClé jetable de ce lancement : ${banc.cles.suivi}`);
}
