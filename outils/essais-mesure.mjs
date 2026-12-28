// Essais du compteur du site (28/12/2026) : le serveur (netlify/functions/mesure.mts, suivi.mts, retours-purge.mts) sur le
// banc de outils/banc-inscription.mjs, et le script des pages (site/commun/mesure.js) dans une page simulée.
// Lancer depuis la racine du dépôt :  node outils/essais-mesure.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { MAGASINS, OUVERTURES, creerBanc } from "./banc-inscription.mjs";
import { codesDeLAccueil, texteDuFichier } from "./retours/construire_codes.mjs";

const banc = await creerBanc(), dire = banc.dire_log;
const R = await import("../netlify/lib/retours.mts"), { territoireConnu } = await import("../netlify/lib/codes-connus.mts");
const lire = (f) => readFile(new URL(`../${f}`, import.meta.url), "utf8");
const magasinSimule = globalThis.__magasinDuBanc;
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  banc.vider(); banc.deregler(); banc.reglerSuivi(); globalThis.__panneDuBanc = null; globalThis.__magasinDuBanc = magasinSimule;
  try { await f(); reussis++; dire(`  ok   ${nom}`); }
  catch (e) { echecs++; dire(`  ÉCHEC ${nom}\n       ${String(e.stack || e).split("\n").slice(0, 14).join("\n       ")}`); }
}
const UA = { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605.1.15" };
const compter = (faits, entetes = {}) => banc.appel("/api/mesure", { corps: { faits }, entetes: { ...UA, ...entetes } });
const lireTout = async (q = "") => (await banc.appel(`/api/suivi${q}`, { cle: banc.cles.suivi })).j.jours;
const duJour = async () => (await lireTout())[R.jourDe()] ?? {};
const parts = () => MAGASINS.get("essai-mesure-jours") ?? MAGASINS.get("mesure-jours") ?? new Map();
const aLaDate = async (iso, f) => { const vrai = Date, fixe = new Date(iso).getTime(); globalThis.Date = class extends vrai { constructor(...a) { super(...(a.length ? a : [fixe])); } static now() { return fixe; } }; try { return await f(); } finally { globalThis.Date = vrai; } };
/** Comme le vrai magasin : chaque lecture et chaque écriture prend un temps variable, donc les envois se croisent. */
const avecLenteur = () => { globalThis.__magasinDuBanc = (o) => Object.fromEntries(Object.entries(magasinSimule(o)).map(([n, f]) => [n, async (...a) => { await new Promise((ok) => setTimeout(ok, Math.random() * 6)); return f(...a); }])); };

dire("1. Compter");
await essai("dans les trois états du site, sans réglage : 204, sans corps ni cookie", async () => {
  for (const regler of [() => {}, () => banc.regler(), () => banc.regler({ mails: true })]) { banc.vider(); banc.deregler(); regler(); const { r, statut } = await compter(["visite", "page:accueil"]); assert.equal(statut, 204); assert.equal(r.headers.get("set-cookie"), null); banc.reglerSuivi(); assert.deepEqual(await duJour(), { visite: 1, "page:accueil": 1 }); }
});
await essai("seuls les faits et les codes connus comptent, une fois chacun par envoi", async () => {
  await compter(["visite", "visite", "page:accueil", "page:admin", "ouvert:arretes", "fini:x", "territoire:commune:84089", "territoire:commune:99999", "territoire:dir:dir-mediterranee", "partage", "__proto__", "constructor", "territoire:constructor:x", 12, null, "<script>", "visite ", "page:accueil:x"]);
  assert.deepEqual(await duJour(), { visite: 1, "page:accueil": 1, "ouvert:arretes": 1, "territoire:commune:84089": 1, "territoire:dir:dir-mediterranee": 1, partage: 1 });
  for (const f of [["inconnu"], [], "visite", null, { length: 5 }]) assert.equal((await compter(f)).statut, 400);
});
await essai("robots qui se nomment, navigateur sans nom, Global Privacy Control : 204, rien de compté ; d'un autre site : 403", async () => {
  for (const ua of ["Googlebot/2.1", "Mozilla/5.0 (compatible; bingbot/2.0)", "HeadlessChrome/140", "curl/8.7.1", "python-requests/2", "facebookexternalhit/1.1", "Chrome-Lighthouse", ""]) assert.equal((await compter(["visite"], { "user-agent": ua })).statut, 204, ua);
  assert.equal((await compter(["visite"], { "sec-gpc": "1" })).statut, 204); assert.equal((await compter(["visite"], { "sec-fetch-site": "cross-site" })).statut, 403); assert.equal((await compter(["visite"], { origin: "https://ailleurs.example" })).statut, 403);
  assert.deepEqual(await duJour(), {}); await compter(["visite"], { "user-agent": "Mozilla/5.0 (Linux; Android 14; CUBOT X70) Chrome/140 Mobile" }); assert.deepEqual(await duJour(), { visite: 1 }, "un téléphone Cubot n'est pas un robot");
});
await essai("rien sur la personne : ni adresse IP, ni nom de navigateur, ni heure, ni suite de pages ; le jour est celui de Paris", async () => {
  await aLaDate("2026-12-28T23:30:00Z", () => compter(["visite", "territoire:commune:84089"], { "x-nf-client-connection-ip": "192.0.2.1", referer: "https://ailleurs.example/x" }));
  const [[cle, v]] = [...parts()]; assert.match(cle, /^jour\/2026-12-29\/\d{1,2}$/); assert.equal(v, '{"visite":1,"territoire:commune:84089":1}');
  assert.equal(OUVERTURES.findLast((o) => /mesure-jours$/.test(o.name)).region, "eu-central-1");
});
await essai("les codes connus : exactement ceux que l'accueil propose, et le fichier est à jour", async () => {
  assert.equal(await lire("netlify/lib/codes-connus.mts"), texteDuFichier(), "à refaire : node outils/retours/construire_codes.mjs");
  const codes = codesDeLAccueil(); assert.ok([...codes].length > 36000); for (const c of codes) assert.ok(territoireConnu(c), c); for (const c of ["commune:00000", "commune:84", "epci:1", "dir:x", "commune:84089 ", ""]) assert.ok(!territoireConnu(c), c);
});

dire("2. Deux envois au même instant");
await essai("200 envois simultanés : 200 comptés ; la même chose sans écriture conditionnelle en perd (l'essai sait donc voir une perte)", async () => {
  avecLenteur(); const N = 200, statuts = (await Promise.all(Array.from({ length: N }, (_, i) => compter(["visite", i % 2 ? "page:accueil" : "page:aot"])))).map((r) => r.statut);
  const t = await duJour(); assert.deepEqual([statuts.filter((s) => s === 204).length, t.visite, t["page:accueil"], t["page:aot"]], [N, N, N / 2, N / 2]);
  const m = globalThis.__magasinDuBanc({ name: "temoin" }); await Promise.all(Array.from({ length: N }, async () => { const lu = (await m.get("x", { type: "json" })) ?? { visite: 0 }; await m.setJSON("x", { visite: lu.visite + 1 }); }));
  assert.ok((await m.get("x", { type: "json" })).visite < N / 2, "le témoin aurait dû perdre des envois");
});
await essai("toutes les parts occupées : 503, jamais un total faux ; panne du magasin : 503", async () => {
  globalThis.__magasinDuBanc = (o) => ({ ...magasinSimule(o), setJSON: async () => ({ modified: false }) }); assert.equal((await compter(["visite"])).statut, 503);
  globalThis.__magasinDuBanc = magasinSimule; globalThis.__panneDuBanc = () => true; assert.equal((await compter(["visite"])).statut, 503); globalThis.__panneDuBanc = null; assert.deepEqual(await duJour(), {});
});

dire("3. Ranger et effacer");
await essai("la nuit : une somme par jour passé, les parts effacées, le même total avant et après ; hier et aujourd'hui intacts", async () => {
  for (const j of ["2026-12-20", "2026-12-26", "2026-12-27", "2026-12-28"]) await aLaDate(`${j}T12:00:00Z`, async () => { for (let i = 0; i < 40; i++) await compter(["visite", "page:accueil"]); });
  await aLaDate("2026-12-28T13:00:00Z", async () => {
    const avant = await lireTout("?depuis=2026-12-01"); assert.equal(avant["2026-12-20"].visite, 40);
    const purge = banc.fonctions["retours-purge"].default; await purge(); await purge();
    assert.deepEqual(await lireTout("?depuis=2026-12-01"), avant); assert.deepEqual([...parts().keys()].filter((c) => c.startsWith("total/")).sort(), ["total/2026-12-20", "total/2026-12-26"]);
    assert.ok([...parts().keys()].filter((c) => c.startsWith("jour/")).every((c) => /2026-12-2[78]/.test(c)));
  });
});
await essai("nuit coupée entre la somme et l'effacement : rien n'est compté deux fois, ni à la lecture ni la nuit suivante", async () => {
  await aLaDate("2026-12-20T12:00:00Z", async () => { for (let i = 0; i < 30; i++) await compter(["visite"]); });
  await aLaDate("2026-12-28T03:00:00Z", async () => {
    globalThis.__magasinDuBanc = (o) => ({ ...magasinSimule(o), delete: async () => { throw new Error("coupure"); } }); await assert.rejects(banc.fonctions["retours-purge"].default()); globalThis.__magasinDuBanc = magasinSimule;
    assert.equal((await lireTout("?depuis=2026-12-01"))["2026-12-20"].visite, 30); await banc.fonctions["retours-purge"].default(); assert.equal((await lireTout("?depuis=2026-12-01"))["2026-12-20"].visite, 30); assert.deepEqual([...parts().keys()], ["total/2026-12-20"]);
  });
});
await essai("totaux effacés après 25 mois, pas avant", async () => {
  for (const j of ["2024-11-27", "2024-11-29"]) await aLaDate(`${j}T12:00:00Z`, () => compter(["visite"])); await aLaDate("2026-12-28T03:00:00Z", () => banc.fonctions["retours-purge"].default()); assert.deepEqual([...parts().keys()], ["total/2024-11-29"]);
});

dire("4. Le script des pages");
const charte = await lire("site/commun/charte.js"), script = await lire("site/commun/mesure.js");
/** Une page simulée : les vrais charte.js et mesure.js, un document réduit à ce qu'ils touchent, les envois rangés dans une liste. */
function page(adresse, { referrer = "", webdriver = false, gpc, sorte = "navigate", visible = true, accueil = "arrivee", beacon = true, reecrite } = {}) {
  const u = new URL(adresse, "https://site.example"), envois = [], ecouteurs = {}, observateurs = [], racine = { dataset: { accueil }, classList: { add() {}, toggle() {} }, setAttribute() {} };
  const ecouter = (n, f) => (ecouteurs[n] ||= []).push(f), oublier = (n, f) => { ecouteurs[n] = (ecouteurs[n] || []).filter((x) => x !== f); };
  const doc = { currentScript: null, baseURI: u.href, referrer, visibilityState: visible ? "visible" : "hidden", documentElement: racine, body: null, readyState: "loading", addEventListener: ecouter, removeEventListener: oublier, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => ({ setAttribute() {}, append() {}, style: {} }), createElementNS: () => ({ setAttribute() {}, append() {} }) };
  const location = { get href() { return u.href; }, get hash() { return u.hash; }, set hash(h) { u.hash = h; }, get search() { return u.search; }, pathname: u.pathname, origin: u.origin, protocol: u.protocol, host: u.host };
  const ctx = { document: doc, location, navigator: { webdriver, globalPrivacyControl: gpc, sendBeacon: (a, b) => { if (!beacon) return false; envois.push([a, b]); return true; } }, URL, URLSearchParams, Blob, console, performance: { getEntriesByType: () => [{ type: sorte }] },
    MutationObserver: class { constructor(f) { this.f = f; } observe() { observateurs.push(this.f); } disconnect() {} }, addEventListener: ecouter, removeEventListener: oublier, matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: async (a, o) => { envois.push([a, new Blob([o.body])]); return {}; },
    localStorage: { getItem() { throw new Error("lecture du navigateur"); }, setItem() { throw new Error("écriture dans le navigateur"); } }, setTimeout, CustomEvent };
  ctx.window = ctx; vm.createContext(ctx);
  const prof = u.pathname.includes("/reseau/") ? 3 : u.pathname.startsWith("/modules/") ? 2 : 0;
  for (const [f, t] of [["charte", charte], ["mesure", script]]) { doc.currentScript = { src: new URL(`${"../".repeat(prof)}commun/${f}.js`, u.href.split(/[?#]/)[0]).href }; vm.runInContext(t, ctx, { filename: `${f}.js` }); if (reecrite) { u.search = ""; u.hash = ""; } }
  const jouer = (n, e = {}) => { for (const f of [...(ecouteurs[n] || [])]) f(e); };
  return { ctx, u, jouer, envois, aller: (h) => { u.hash = h; jouer("hashchange"); }, accueil: (v) => { racine.dataset.accueil = v; for (const f of observateurs) f(); },
    cliquer: (a) => { const e = { target: { closest: () => ({ hasAttribute: () => false, closest: () => null, pathname: "/", origin: u.origin, download: "", ...a }) } }; jouer("click", e); return e.target.closest(); },
    voir: (v) => { doc.visibilityState = v ? "visible" : "hidden"; jouer("visibilitychange"); },
    fermer: async () => { doc.visibilityState = "hidden"; jouer("visibilitychange"); jouer("pagehide"); const l = []; for (const [a, b] of envois) { assert.equal(a, "https://site.example/api/mesure"); l.push(...JSON.parse(await b.text()).faits); } return l; } };
}
await essai("accueil : une visite, une page, la collectivité affichée une seule fois ; tout part en un envoi, à la fermeture", async () => {
  const p = page("/", { referrer: "https://moteur.example/" }); assert.equal(p.envois.length, 0); p.u.hash = "#commune=84089"; p.accueil("encart"); p.accueil("encart"); p.accueil("arrivee");
  assert.deepEqual(await p.fermer(), ["page:accueil", "visite", "territoire:commune:84089"]); assert.equal(p.envois.length, 1);
});
await essai("d'une page à l'autre du site, rechargement, retour : une page ouverte, pas une visite de plus", async () => {
  assert.deepEqual(await page("/modules/aot/", { referrer: "https://site.example/" }).fermer(), ["page:aot", "ouvert:aot"]); for (const sorte of ["reload", "back_forward"]) assert.deepEqual(await page("/", { sorte }).fermer(), ["page:accueil"], sorte);
});
await essai("arrivée par une adresse de partage : une visite et une arrivée", async () => { assert.deepEqual(await page("/", { referrer: "https://site.example/commune/84089-pertuis" }).fermer(), ["page:accueil", "arrivee_partage", "visite"]); });
await essai("outil : page, outil, commune de l'adresse, puis « mené au bout » par téléchargement, impression ou copie, une fois", async () => {
  for (const geste of [(p) => p.cliquer({ hasAttribute: (x) => x === "download", download: "a.pdf" }), (p) => p.jouer("beforeprint"), (p) => p.jouer("infracarto:mesure", { detail: "fini" })]) {
    const p = page("/modules/materiel/#insee=84089"); geste(p); geste(p); assert.deepEqual(await p.fermer(), ["page:materiel", "visite", "ouvert:materiel", "territoire:commune:84089", "fini:materiel"]); }
});
await essai("outil qui réécrit son adresse en s'ouvrant : la commune d'arrivée compte quand même", async () => { assert.deepEqual(await page("/modules/aot/?gestionnaire=commune&commune=Pertuis&insee_lieu=84089", { reecrite: true, referrer: "https://site.example/" }).fermer(), ["page:aot", "ouvert:aot", "territoire:commune:84089"]); });
await essai("rubriques de la page principale, et « Envoyer à un collègue »", async () => {
  const p = page("/"); p.aller("#pilier-donnees/ponts"); p.aller("#pilier-ressources/guides/x"); p.cliquer({ id: "acc-envoyer" }); p.jouer("infracarto:mesure", { detail: "partage" }); p.jouer("infracarto:mesure", { detail: "autre" });
  assert.deepEqual(await p.fermer(), ["page:accueil", "visite", "ouvert:donnees", "ouvert:documentation", "partage"]);
});
await essai("toutes les pages d'outils sont connues du serveur", async () => { for (const [a, c] of Object.entries({ "publication-arretes/": "redaction", "aot/": "aot", "aot/carte.html": "aot-carte", "arretes/": "arretes", "infratrafic/": "infratrafic", "materiel/": "materiel", "debroussaillement/": "debroussaillement", "debroussaillement/reseau/": "old-reseau", "terrain/index.html": "terrain" })) { const f = await page(`/modules/${a}`).fermer(); assert.equal(f[0], `page:${c}`); for (const x of f) assert.ok(R.faitConnu(x), x); } });
await essai("jamais comptés : navigateur piloté, Global Privacy Control, « ?sans-compter » (qui suit les liens du site)", async () => {
  for (const o of [{ webdriver: true }, { gpc: true }]) { const p = page("/", o); assert.deepEqual(await p.fermer(), []); assert.equal(p.envois.length, 0); }
  const p = page("/?sans-compter"); assert.equal(p.cliquer({ href: "https://site.example/modules/aot/?a=1#insee=84089", pathname: "/modules/aot/" }).href === undefined, false); assert.deepEqual(await p.fermer(), []); assert.equal(p.envois.length, 0);
  const lien = { href: "https://site.example/modules/aot/?a=1#insee=84089", pathname: "/modules/aot/", origin: "https://site.example", hasAttribute: () => false }; p.jouer("click", { target: { closest: () => lien } }); assert.equal(lien.href, "https://site.example/modules/aot/?a=1&sans-compter#insee=84089");
  const q = page("/modules/aot/?gestionnaire=commune&insee_lieu=84089&sans-compter", { reecrite: true }); assert.deepEqual(await q.fermer(), [], "l'outil réécrit son adresse : le choix tient");
  const dehors = { href: "https://ailleurs.example/", pathname: "/", origin: "https://ailleurs.example", hasAttribute: () => false }; p.jouer("click", { target: { closest: () => dehors } }); assert.equal(dehors.href, "https://ailleurs.example/");
});
await essai("page préparée d'avance et jamais regardée : rien ; regardée plus tard : comptée ; envoi refusé par le navigateur : second moyen", async () => {
  assert.deepEqual(await page("/", { visible: false }).fermer(), []); const p = page("/", { visible: false }); p.voir(true); assert.deepEqual(await p.fermer(), ["page:accueil", "visite"]); assert.deepEqual(await page("/", { beacon: false }).fermer(), ["page:accueil", "visite"]);
});
await essai("ne lit ni n'écrit rien dans le navigateur, ne prend aucune mesure de l'appareil", () => { assert.ok(!/localStorage|sessionStorage|\.cookie|indexedDB|userAgent|screen\.|\.language|hardwareConcurrency|canvas/i.test(script.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))); });

dire("5. La page de suivi");
const S = await import("../site/modules/inventaire-admin/suivi-calcul.mjs");
await essai("semaines du lundi au dimanche, vides comprises ; communes différentes et non pas additionnées ; semaine en cours signalée", () => {
  const jours = { "2026-12-28": { visite: 3, "territoire:commune:84089": 2, "territoire:epci:200000172": 1 }, "2027-01-03": { visite: 4, "territoire:commune:84089": 5, "territoire:commune:13001": 1, partage: 1 }, "2027-01-12": { visite: 1, arrivee_partage: 1 } };
  assert.deepEqual(S.parSemaine(jours, "2027-01-13"), [{ lundi: "2026-12-28", finie: true, visites: 7, communes: 2, partages: 1, arrivees: 0 }, { lundi: "2027-01-04", finie: true, visites: 0, communes: 0, partages: 0, arrivees: 0 }, { lundi: "2027-01-11", finie: false, visites: 1, communes: 0, partages: 0, arrivees: 1 }]);
  assert.deepEqual([...S.territoires(jours)], [["84089", 7], ["13001", 1]]); assert.ok(S.territoires(jours, null).has("epci:200000172")); assert.deepEqual(S.parSemaine({}, "2027-01-13"), []); assert.equal(S.lundiDe("2027-01-03"), "2026-12-28");
  assert.deepEqual(S.outils({ a: { "ouvert:aot": 9, "fini:aot": 1, "ouvert:materiel": 2, "fini:materiel": 2 } }), [{ id: "materiel", ouvert: 2, fini: 2 }, { id: "aot", ouvert: 9, fini: 1 }]);
});
await essai("paliers : 500 communes ne suffisent pas sans hausse ; la hausse se juge sur huit semaines complètes", () => {
  const faire = (f) => { const j = {}; for (let s = 0; s < 9; s++) { const d = S.plusJours("2026-12-28", 7 * s), t = {}; for (let i = 0; i < f(s); i++) t[`territoire:commune:${10000 + s * 1000 + i}`] = 1; j[d] = t; } return S.palier(j, S.plusJours("2026-12-28", 58)); };
  assert.deepEqual([faire(() => 5).rang, faire(() => 30).rang, faire(() => 70).rang, faire((s) => 40 + 10 * s).rang], [0, 1, 1, 2]); assert.equal(faire(() => 70).hausse, false); assert.equal(S.palier({ "2026-12-28": {} }, "2027-01-02").hausse, null);
  for (const [m, g] of [[1, [0, 1]], [7, [0, 2, 4, 6, 8]], [430, [0, 200, 400, 600]]]) assert.deepEqual(S.graduations(m), g);
});

banc.fermer(); dire(`\n${reussis} réussis, ${echecs} en échec`); process.exit(echecs ? 1 : 0);
