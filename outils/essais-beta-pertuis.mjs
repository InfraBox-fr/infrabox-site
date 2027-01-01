// Essais du bêta-test (23/12/2026) : bêta ouverte (serveur non réglé), puis inscription réelle limitée à Pertuis. Sans
// dépendance installée.
// Lancer depuis la racine du dépôt :  node outils/essais-beta-pertuis.mjs
// Les vraies fonctions du dossier netlify/functions/, sur le banc de outils/banc-inscription.mjs : magasins en mémoire,
// clés fabriquées au lancement, mails captés, aucun appel réseau. Adresses fictives : « prenom.nom@… », « agent@exemple.fr ».
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { JOURNAL, MAGASINS, MAILS, OUVERTURES, creerBanc } from "./banc-inscription.mjs";

const banc = await creerBanc();
const { appel } = banc, dire = banc.dire_log;
const lib = await import("../netlify/lib/inventaire.mts");
const beta = await import("../netlify/lib/inventaire-beta.mts");
const secours = await import("../netlify/lib/annuaire-secours.mts");
const catalogue = await import("../netlify/lib/inventaire-catalogue.mts");
const racine = new URL("../", import.meta.url);
const lire = (f) => readFile(new URL(f, racine), "utf8");

let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; dire(`  ok   ${nom}`); }
  catch (e) { echecs++; dire(`  ÉCHEC ${nom}\n       ${String(e.stack || e).split("\n").slice(0, 14).join("\n       ")}`); }
}
/** Repart de magasins vides, serveur réglé (sans mails par défaut). */
const neuf = (o) => { banc.vider(); banc.regler(o); banc.ip = "192.0.2.1"; globalThis.__panneDuBanc = null; };
const magasin = (n) => MAGASINS.get(n) ?? new Map();
const valeurs = (n) => [...magasin(n)].filter(([k]) => !k.startsWith("adresse:")).map(([, v]) => JSON.parse(v));
const jetonDe = (lien) => decodeURIComponent(lien.match(/#inventaire-confirmer=(\S+)/)[1]);
const dernierLien = () => MAILS.findLast((m) => /#inventaire-confirmer=/.test(m.corps.textContent)).corps.textContent;
const rienDePersonnel = () => {
  for (const [nom, m] of MAGASINS) if (nom !== "inventaire-compteurs") assert.equal(m.size, 0, `${nom} : ${[...m.keys()]}`);
  assert.ok(![...magasin("inventaire-compteurs")].flat().join().includes("@"), "adresse en clair dans les compteurs");
};
const admin = (corps, cle = banc.cles.admin) => appel("/api/inventaire/admin", { corps, cle });
const inviter = async (adresse, x = {}) => (await admin({ inviter: adresse, verifie_par: "MC", ...x })).j;
const AGENT = "prenom.nom@mairie-pertuis.fr";
const inscrire = (adresse, x = {}) => appel("/api/inventaire/inscription", { corps: { adresse, produit_demande: "commune:84089", ...x } });
const confirmer = (jeton, x = {}) => appel("/api/inventaire/confirmation", { corps: { jeton, ...x } });

dire("1. Serveur non réglé : la bêta ouverte, et rien d'autre");
await essai("état : ouverte ; il manque une seule des trois variables : ouverte encore", async () => {
  banc.vider(); banc.deregler();
  assert.deepEqual((await appel("/api/inventaire/etat")).j, { mode: "ouverte" });
  for (const n of beta.VARIABLES_REQUISES) {
    banc.regler(); delete process.env[n];
    assert.deepEqual((await appel("/api/inventaire/etat")).j, { mode: "ouverte" }, n);
  }
});
await essai("aucune route n'accepte d'adresse, et rien n'est gardé", async () => {
  banc.vider(); banc.deregler();
  for (const r of [await inscrire(AGENT), await appel("/api/acces/apercu", { corps: { adresse: AGENT } }), await confirmer("a.b"), await admin({ inviter: AGENT }, "x"),
    await appel("/api/inventaire/admin", { cle: "" })]) {
    assert.ok([400, 503].includes(r.statut), String(r.statut));
    assert.ok(!/INFRABOX|\.mts|\bat /.test(JSON.stringify(r.j)), "détail interne rendu au client");
  }
  rienDePersonnel(); assert.equal(MAILS.length, 0);
});
await essai("les anciennes adresses publiques servent toujours le fichier, octet pour octet", async () => {
  for (const [f, type] of Object.entries({ ...catalogue.FICHIERS_LIVRES, ...catalogue.FICHIERS_PAR_THEME })) {
    const r = await appel("/" + f, { brut: true });
    assert.equal(r.statut, 200); assert.equal(r.r.headers.get("content-type"), type);
    assert.ok(Buffer.from(await r.r.arrayBuffer()).equals(await readFile(new URL("site/" + f, racine))), f);
  }
});
await essai("les tâches de la nuit ne font rien (ni lecture de l'Annuaire, ni écriture)", async () => {
  banc.vider(); banc.deregler(); banc.appelsReseau.length = 0;
  for (const f of ["inventaire-annuaire", "inventaire-purge", "inventaire-revalidation", "infratrafic-purge"]) await banc.fonctions[f].default();
  await banc.fonctions["inventaire-annuaire-tache-background"].default(new Request("http://127.0.0.1/.netlify/functions/inventaire-annuaire-tache-background", { method: "POST" }));
  assert.equal(banc.appelsReseau.length, 0); rienDePersonnel();
});

// Le code de la page, sorti de site/index.html et exécuté ici avec un faux navigateur
const PAGE = await lire("site/index.html");
const morceau = (debut, fin) => { const i = PAGE.indexOf(debut), j = PAGE.indexOf(fin, i); assert.ok(i > 0 && j > i, `introuvable dans la page : ${debut}`); return PAGE.slice(i, j); };
const stockage = (o = {}) => { const m = new Map(Object.entries(o)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), cles: () => [...m.keys()] }; };
/** L'état que la page choisit : `reponses` = une par essai de lecture ; `vu` = ce navigateur a déjà vu le vrai service. */
async function etatDeLaPage({ reponses = [], recherche = "", protocole = "https:", vu = null, session = { ok: true, statut: "non_inscrit" }, restes = {} }) {
  const local = stockage({ ...restes, ...(vu ? { infrabox_inventaire_reel: JSON.stringify(vu) } : {}) }), onglet = stockage(); let lectures = 0;
  const f = new Function("fetch", "location", "localStorage", "sessionStorage", "setTimeout", "invAppel", "invAppliquerMode",
    morceau("        const INV_LS = {", "        const INV_SESSION_JOURS") + morceau("        const invJson = ", "        const invJour = ")
    + morceau("        let INV_MODE = null", "        const invReessayer = ") + "return { etat: invEtatServeur, affiche: invModeAffiche };");
  const p = f(async () => { const r = reponses[Math.min(lectures++, reponses.length - 1)]; if (!r) throw new TypeError("Failed to fetch"); return r.clone(); },
    { search: recherche, protocol: protocole }, local, onglet, (g) => g(), async () => session, () => {});
  const avant = p.affiche(), mode = await p.etat();
  return { avant, mode, affiche: p.affiche(), lectures, local: local.cles() };
}
const JSON_ = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const HTML_ = (status) => new Response("<h1>page</h1>", { status, headers: { "content-type": "text/html" } });

dire("1 bis. Bêta ouverte : ce que la page montre");
await essai("trois états : non réglé ou sans fonctions = ouverte ; réglé = réel ; en panne = erreur, jamais la bêta ouverte", async () => {
  const mode = async (x) => (await etatDeLaPage(x)).mode;
  assert.equal(await mode({ reponses: [JSON_({ mode: "ouverte" })] }), "ouverte");
  assert.equal(await mode({ reponses: [HTML_(404)] }), "ouverte", "copie du site sans fonctions");
  assert.equal(await mode({ reponses: [HTML_(200)] }), "ouverte", "serveur local qui rend toujours une page");
  assert.equal(await mode({ protocole: "file:" }), "ouverte", "fichier ouvert sur le disque");
  assert.equal(await mode({ reponses: [JSON_({ mode: "reel", communes_ouvertes: null })] }), "reel");
  assert.equal(await mode({ reponses: [JSON_({ mode: "ouverte" })], vu: "inscrit" }), "ouverte", "extinction : retour à la bêta ouverte");
  for (const vu of [null, "vu"]) {
    for (const s of [403, 429, 500, 503]) for (const r of [JSON_({ erreur: "service_en_preparation" }, s), HTML_(s)]) assert.equal(await mode({ reponses: [r], vu }), "erreur", `${s} ${vu}`);
    assert.equal(await mode({ reponses: [null], vu }), "erreur", "injoignable");
  }
  for (const s of [200, 404]) assert.equal(await mode({ reponses: [HTML_(s)], vu: "vu" }), "erreur", `${s} après avoir vu le vrai service`);
  assert.equal(await mode({ reponses: [JSON_({ mode: "reel" })], session: { ok: false } }), "erreur", "réglé, mais la session ne se lit pas");
});
await essai("coupure d'un instant : un second essai, puis l'erreur ; en erreur, jamais les textes de la bêta ouverte", async () => {
  const r = await etatDeLaPage({ reponses: [null, JSON_({ mode: "ouverte" })] }); assert.deepEqual([r.mode, r.lectures], ["ouverte", 2]);
  const e = await etatDeLaPage({ reponses: [null] }); assert.deepEqual([e.mode, e.lectures, e.affiche], ["erreur", 2, "reel"]);
});
await essai("inscription simulée : seulement avec ?demo=inscription, et jamais quand le serveur est réglé", async () => {
  const d = "?demo=inscription";
  assert.equal((await etatDeLaPage({ reponses: [JSON_({ mode: "ouverte" })], recherche: d })).mode, "demonstration");
  assert.equal((await etatDeLaPage({ reponses: [HTML_(404)], recherche: d })).mode, "demonstration");
  assert.equal((await etatDeLaPage({ reponses: [JSON_({ mode: "reel" })], recherche: d })).mode, "reel");
  assert.equal((await etatDeLaPage({ reponses: [HTML_(503)], recherche: d })).mode, "erreur");
  for (const autre of ["?demo=", "?demo=oui", "?inscription"]) assert.equal((await etatDeLaPage({ reponses: [JSON_({ mode: "ouverte" })], recherche: autre })).mode, "ouverte", autre);
});
await essai("bêta ouverte : ce qui restait d'une inscription, même simulée, est effacé du navigateur", async () => {
  const restes = { infrabox_inventaire_attente: "{}", infrabox_inventaire_session: "{}", infrabox_inventaire_serveur: "{}", infrabox_commune: '"Pertuis"' };
  assert.deepEqual((await etatDeLaPage({ reponses: [JSON_({ mode: "ouverte" })], restes, vu: "inscrit" })).local, ["infrabox_commune"]);
});
await essai("textes de la page : écrits d'abord pour la bêta ouverte ; ceux de l'inscription cachés tant qu'elle n'est pas en service", async () => {
  const balises = [...PAGE.matchAll(/<\w+[^>]*\sdata-inv-mode="([^"]+)"[^>]*>/g)]; assert.ok(balises.length >= 20, String(balises.length));
  for (const [b, modes] of balises) {
    assert.ok(modes.split(" ").every((m) => ["ouverte", "reel", "demonstration"].includes(m)), b);
    assert.equal(/\shidden[\s>]/.test(b), !modes.split(" ").includes("ouverte"), b);
  }
  for (const t of ["Vos données.", "Votre territoire.", "Informations commerciales.", "Raison de cette collecte.", "Durées.", "Votre poste.", "Destinataires.", "Vos droits."])
    assert.ok(PAGE.includes(`<li data-inv-mode="reel" hidden><strong>${t}</strong>`), t);
  // mentions légales (23/12/2026) : rien à compléter dans ce que montre la bêta ouverte ; restent l'adresse dédiée et le prestataire de mail (inscription réelle)
  const mentions = PAGE.slice(PAGE.indexOf('id="mentions-legales"'), PAGE.indexOf("<!-- FOOTER -->"));
  for (const x of ["InfraCarto, société en cours de création", "16 rue du Nord, 13710 Fuveau", "Netlify, Inc., 101 2nd Street, San Francisco"]) assert.ok(mentions.includes(x), x);
  assert.ok(!/Directeur de la publication/.test(mentions));
  const visibles = mentions.split("\n").filter((l) => !/^\s*<li data-inv-mode="[^"]*" hidden/.test(l)).join("\n");
  assert.deepEqual(visibles.match(/\[[^\]]*(?:compléter|dédiée)[^\]]*\]/g), null);
  assert.deepEqual(mentions.match(/\[(?:à compléter|adresse dédiée)\]/g), ["[à compléter]", "[adresse dédiée]"]);
});
await essai("aucun champ d'adresse électronique visible en bêta ouverte, ni dans la page ni dans les modules", async () => {
  const corps = PAGE.slice(0, PAGE.indexOf("<!-- JAVASCRIPT"));
  assert.ok(!/type="email"/.test(corps)); assert.ok(!/type: '(email|tel)'/.test(await lire("site/commun/retours.js")), "le formulaire « Une idée, un bug ? » ne demande pas d'adresse");
  for (const m of ["aot/index", "aot/carte", "arretes/index", "debroussaillement/index", "publication-arretes/index", "infratrafic/index"]) assert.ok(!/type="email"/.test(await lire(`site/modules/${m}.html`)), m);
});
await essai("écrans de la bêta ouverte : les deux fichiers et InfraTrafic ; ni délai, ni mail, ni compte promis", async () => {
  const f = new Function("invJour", "escHtml", "INV_FORMAT", "invDe", "IC", "INV_COMMUNE", morceau("        const INV_CATALOGUE = {", "        const invJson = ") + morceau("        const INV_PILOTE = ", "        // ---------- Étape 4")
    + morceau("        function invAccesOuvertHtml(", "        function invRenderMonAcces(") + "return { acces: invAccesOuvertHtml(false), lien: invAccesOuvertHtml(true), autre: invPasDansLaBetaHtml(), pertuis: INV_PILOTE };");
  const e = f((d) => d, (x) => String(x), String, (m) => "de " + m, () => "", { nom: "Manosque" });
  for (const h of [e.acces, e.lien]) {
    assert.match(h, /href="pertuis-multicouches\.kmz" download="inventaire-pertuis\.kmz"/); assert.match(h, /href="inventaire-pertuis\.csv" download="inventaire-pertuis\.csv"/); assert.match(h, /href="modules\/infratrafic\/"/);
  }
  assert.match(e.acces, /les données publiques, les outils de rédaction \(arrêtés de voirie, occupation du domaine public\)/);
  // commune sans relevé : « Pas encore » d'abord, rien qui laisse croire que tout est prêt ; l'exemple ne change pas la commune de l'agent
  assert.match(e.autre, /^<div class="ch-encadre ch-conseil">\s*<p class="rb-fort">Pas encore à Manosque\.<\/p>/); assert.match(e.autre, /seul l'inventaire de Pertuis est disponible/); assert.match(e.autre, /onclick="invVoirExemple\(\)"/);
  assert.ok(!/Google Earth|débroussaillement/i.test(e.autre)); assert.match(morceau("        function invRenderIA() {", "        // ---------- Bêta ouverte"), /if \(invTexteOuvert\(\) && !INV_CATALOGUE\[INV_COMMUNE\.insee\]\) \{ box\.innerHTML = titre \+ invPasDansLaBetaHtml\(\);[^\n]*return; \}/);
  for (const [n, h] of Object.entries(e).filter(([n]) => n !== "pertuis")) {
    assert.ok(!/<form|<input|\bmails?\b|courriel|\bjours\b|heures|\bcompte\b|bientôt|prévenu|m'inscrire|demander l'/i.test(h.replace("Aucune adresse à donner.", "")), n);
  }
  // les nombres et les tailles annoncés sont ceux des fichiers livrés
  const c = e.pertuis, csv = (await lire("site/" + c.fichierCsv)).trim().split("\n"), mo = async (n) => ((await readFile(new URL("site/" + n, racine))).length / 1e6).toFixed(1).replace(".", ",") + " Mo";
  assert.equal(csv.length - 1, c.total); assert.equal(c.couches.reduce((a, [, n]) => a + n, 0), c.total);
  assert.deepEqual([c.taille, c.tailleCsv], [await mo(c.fichier), await mo(c.fichierCsv)]);
});
await essai("InfraTrafic : une ligne « bêta-test » ; en panne, ni formulaire ni texte d'inscription si ce navigateur ne l'a jamais vue", async () => {
  const A = await import("../site/modules/infratrafic/js/acces.mjs"), h2 = { textContent: "Réservé aux inscrits (titre de la page)" }, bandeau = {};
  A.bandeauBeta(bandeau); assert.match(bandeau.innerHTML, /Bêta-test :<\/strong> InfraTrafic est ouvert, sans inscription/);
  const contenu = { querySelector: () => ({ addEventListener() {}, querySelector: () => ({}) }) }, section = { classList: { remove() {} }, querySelector: () => h2 };
  A.afficherBarriere(section, contenu, false, false, () => {}, null, false);
  assert.match(contenu.innerHTML, /Réessayer/); assert.ok(!/inscri|<form|<input|adresse/i.test(contenu.innerHTML + h2.textContent), contenu.innerHTML);
  A.afficherBarriere(section, contenu, false, false, () => {}, null, true);
  assert.match(contenu.innerHTML, /impossible de vérifier votre inscription/); assert.match(h2.textContent, /titre de la page/);
});
await essai("hors des moteurs de recherche : en-tête sur tout le site et sur les fichiers servis par une fonction ; pas de robots.txt", async () => {
  assert.match((await lire("netlify.toml")).split('for = "/*"')[1].split("[[")[0], /X-Robots-Tag = "noindex, nofollow"/);
  banc.deregler();
  for (const f of Object.keys({ ...catalogue.FICHIERS_LIVRES, ...catalogue.FICHIERS_PAR_THEME })) assert.equal((await appel("/" + f, { brut: true })).r.headers.get("x-robots-tag"), "noindex, nofollow", f);
  banc.regler(); assert.equal((await appel("/pertuis-multicouches.kmz", { brut: true })).r.headers.get("x-robots-tag"), "noindex, nofollow");
  await assert.rejects(readFile(new URL("site/robots.txt", racine)));
});

dire("2. Serveur réglé, sans prestataire de mails : Pertuis de bout en bout");
let cookie = null;
await essai("état : réel, Pertuis seule ouverte, mails non réglés ; aucune valeur de variable rendue", async () => {
  neuf();
  const r = await appel("/api/inventaire/etat");
  assert.deepEqual(r.j, { mode: "reel", communes_ouvertes: [{ insee: "84089", nom: "Pertuis" }], mails: false });
});
await essai("aperçu : adresse de la mairie reconnue sans l'index complet de l'Annuaire ; rien de gardé", async () => {
  neuf();
  const r = await appel("/api/acces/apercu", { corps: { adresse: AGENT, produit: "commune:84089" } });
  assert.deepEqual([r.statut, r.j.statut, r.j.ouverte, r.j.couvre], [200, "reconnue", true, true]);
  assert.deepEqual(r.j.perimetres.map((p) => [p.cle, p.acces, p.libelle, p.produits[0].etat, p.produits[0].total]), [["commune:84089", "immediat", "Pertuis", "pret", 9552]]);
  rienDePersonnel();
});
await essai("inscription sans mails : « l'équipe envoie le lien », la demande est dans la page des fondateurs, une seule fois", async () => {
  neuf();
  const r = await inscrire(AGENT);
  assert.deepEqual([r.statut, r.j.statut, r.j.couvre], [202, "lien_par_equipe", true]);
  await inscrire(AGENT.toUpperCase());
  const l = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
  assert.deepEqual(l.a_verifier.map((v) => [v.adresse, v.lien_a_envoyer]), [[AGENT, true]]);
  assert.deepEqual(l.reglages, { communes_ouvertes: [{ insee: "84089", nom: "Pertuis" }], mails: false, annuaire: null, cles_courtes: [] });
  assert.equal(MAILS.length, 0);
});
await essai("le fondateur copie le lien, l'agent confirme : inscrit, session de 6 mois, plus rien en attente", async () => {
  const l = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
  const v = (await admin({ valider: l.a_verifier[0].id, verifie_par: "MC" })).j;
  assert.equal(v.statut, "lien_a_copier"); assert.equal(v.adresse, AGENT);
  assert.ok(Math.abs(Date.parse(v.expire_le) - Date.now() - 14 * 864e5) < 60_000, "14 jours");
  const r = await confirmer(jetonDe(v.lien));
  assert.deepEqual([r.statut, r.j.statut, r.j.adresse], [200, "inscrit", AGENT]);
  assert.match(r.cookiePose, /^infrabox_inventaire=.+; Path=\/api\/inventaire; Max-Age=15811200; HttpOnly; Secure; SameSite=Lax$/);
  cookie = r.cookie;
  const apres = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
  assert.deepEqual([apres.a_verifier.length, apres.invitations.length, apres.inscrits.length], [0, 0, 1]);
  assert.equal(apres.inscrits[0].preuve.regle, "domaine"); assert.equal(apres.inscrits[0].preuve.fiche_annuaire, secours.SECOURS[0].id);
  assert.equal(apres.inscrits[0].prospection_refusee, true, "sans case cochée, pas de prospection");
});
await essai("« Mon accès » : Pertuis, prête ; le fichier se demande d'abord", async () => {
  const a = (await appel("/api/inventaire/acces", { cookie })).j;
  assert.deepEqual([a.statut, a.revalidation, a.droits.length], ["inscrit", "a_jour", 1]);
  assert.deepEqual([a.droits[0].type, a.droits[0].identifiant, a.droits[0].libelle, a.droits[0].produits[0].etat], ["commune", "84089", "Pertuis", "pret"]);
  assert.deepEqual([(await appel("/api/inventaire/fichier?produit=commune:84089", { cookie })).statut], [404]);
});
await essai("demande puis téléchargement du KMZ et du CSV : les vrais fichiers, sous les limites de Netlify", async () => {
  const d = await appel("/api/inventaire/demande", { cookie, corps: { produit: "commune:84089", nom: "Pertuis" } });
  assert.deepEqual([d.statut, d.j.statut], [200, "pret"]);
  for (const [adresse, fichier, nom] of [[d.j.telechargement, "pertuis-multicouches.kmz", "inventaire-pertuis.kmz"], [d.j.tableau, "inventaire-pertuis.csv", "inventaire-pertuis.csv"]]) {
    const r = await appel(adresse, { cookie, brut: true });
    assert.equal(r.statut, 200); assert.equal(r.r.headers.get("content-disposition"), `attachment; filename="${nom}"`);
    assert.match(r.r.headers.get("cache-control"), /no-store/);
    const octets = Buffer.from(await r.r.arrayBuffer());
    assert.ok(octets.equals(await readFile(new URL("site/" + fichier, racine))), fichier);
    assert.ok(octets.length * 4 / 3 < 6e6, "réponse d'une fonction : 6 Mo au plus, encodage compris");
  }
  assert.equal(MAILS.length, 0);
});
await essai("les anciennes adresses publiques ne servent plus le fichier (410), ni à un inscrit ni en HEAD", async () => {
  for (const f of Object.keys({ ...catalogue.FICHIERS_LIVRES, ...catalogue.FICHIERS_PAR_THEME })) for (const o of [{}, { cookie }, { methode: "HEAD" }]) {
    const r = await appel("/" + f, { brut: true, ...o });
    assert.equal(r.statut, 410); assert.match(r.r.headers.get("content-type"), /text\/html/);
  }
});
await essai("InfraTrafic s'ouvre à l'inscrit de Pertuis, avec le même cookie ; fermé sans lui", async () => {
  assert.equal((await appel("/api/inventaire/infratrafic", { cookie })).j.acces, "inscrit");
  assert.deepEqual((await appel("/api/inventaire/infratrafic")).j, { acces: "non_inscrit", beta: true, communes_ouvertes: [{ insee: "84089", nom: "Pertuis" }] });
});
await essai("prospection : le choix se change et se relit", async () => {
  await appel("/api/inventaire/historique", { cookie, corps: { prospection_refusee: false } });
  assert.equal((await appel("/api/inventaire/historique", { cookie })).j.prospection_refusee, false);
  assert.equal((await appel("/api/inventaire/historique", { cookie, corps: { prospection_refusee: true } })).j.prospection_refusee, true);
  assert.equal((await appel("/api/inventaire/historique", { cookie, texte: "null", methode: "POST" })).statut, 200, "corps « null » sans erreur");
});
await essai("déconnexion : le serveur efface le cookie (même chemin, même portée)", async () => {
  const r = await appel("/api/inventaire/deconnexion", { cookie, corps: {} });
  assert.equal(r.cookiePose, "infrabox_inventaire=; Path=/api/inventaire; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  assert.equal((await appel("/api/inventaire/deconnexion")).statut, 405);
});
await essai("effacement : plus aucune trace de l'adresse dans aucun magasin, et la session ne vaut plus rien", async () => {
  await inviter(AGENT); // un lien créé entre-temps part aussi
  assert.equal((await appel("/api/inventaire/effacement", { cookie, corps: {} })).j.statut, "efface");
  for (const [nom, m] of MAGASINS) for (const [k, v] of m) assert.ok(!`${k}${v}`.includes(AGENT), `${nom} : adresse restante`);
  assert.equal(magasin("inventaire-inscrits").size, 0); assert.equal(magasin("inventaire-invitations").size, 0);
  assert.equal((await appel("/api/inventaire/acces", { cookie })).j.statut, "non_inscrit");
  assert.equal((await appel("/api/inventaire/fichier?produit=commune:84089", { cookie })).statut, 401);
});

dire("3. Pertuis, et elle seule");
await essai("adresses reconnues pour un autre territoire : refus clair, rien n'est gardé, aucun mail", async () => {
  neuf({ mails: true });
  const F = (id, nom, courriel, type, insee, siren) => ({ id, nom, adresse_courriel: courriel, siren, pivot: JSON.stringify([{ type_service_local: type, code_insee_commune: [insee] }]) });
  const R = await import("../netlify/lib/inventaire-reconnaissance.mts");
  await lib.magasin("inventaire-annuaire").setJSON("index", R.construireIndex([F("f1", "Mairie - Exemple", "accueil@ville-exemple.example.org", "mairie", "13001"),
    F("f2", "Préfecture", "contact@vaucluse.gouv.fr", "prefecture", "84007"), F("f3", "Métropole", "contact@metropole.example.org", "epci", "13055", "200054807")], new Date().toISOString()));
  const avant = magasin("inventaire-annuaire").size;
  for (const a of ["agent@ville-exemple.example.org", "agent@vaucluse.gouv.fr", "agent@metropole.example.org", "agent@ampmetropole.fr", "agent@developpement-durable.gouv.fr"]) {
    const r = await inscrire(a);
    assert.deepEqual([r.statut, r.j.erreur], [403, "commune_pas_ouverte"], a);
    assert.deepEqual(r.j.communes_ouvertes, [{ insee: "84089", nom: "Pertuis" }]);
    const ap = await appel("/api/acces/apercu", { corps: { adresse: a } });
    assert.deepEqual([ap.j.statut, ap.j.ouverte], ["reconnue", false], a);
    const it = await appel("/api/inventaire/infratrafic", { corps: { action: "demander", adresse: a, description: "Nous préparons les arrêtés de circulation de la commune." } });
    assert.deepEqual([it.statut, it.j.erreur], [403, "commune_pas_ouverte"], a);
  }
  assert.equal(magasin("inventaire-annuaire").size, avant);
  magasin("inventaire-annuaire").clear(); rienDePersonnel(); assert.equal(MAILS.length, 0);
});
await essai("messagerie grand public : vérification à la main si elle demande Pertuis, sinon refus sans rien garder", async () => {
  neuf();
  for (const x of [{ produit_demande: undefined }, { produit_demande: "commune:13001" }, { produit_demande: "reseau:rrn" }, { produit_demande: { a: 1 } }]) {
    const r = await inscrire("agent.exemple@wanadoo.fr", x);
    assert.deepEqual([r.statut, r.j.erreur], [403, "commune_pas_ouverte"]);
  }
  rienDePersonnel();
  const r = await inscrire("agent.exemple@wanadoo.fr", { declaration: { type: "commune", territoire: "Pertuis (84)", fonction: "secrétaire" } });
  assert.deepEqual([r.statut, r.j.statut], [202, "verification_manuelle"]);
  const [v] = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j.a_verifier;
  assert.deepEqual([v.adresse, v.lien_a_envoyer, v.perimetres_a_verifier, v.declaration.territoire], ["agent.exemple@wanadoo.fr", false, ["commune:84089"], "Pertuis (84)"]);
  const l = (await admin({ valider: v.id, perimetres: ["commune:84089"], verifie_par: "MC" })).j;
  const c = await confirmer(jetonDe(l.lien));
  assert.equal(c.statut, 200);
  assert.equal((await appel("/api/inventaire/demande", { cookie: c.cookie, corps: { produit: "commune:84089" } })).j.statut, "pret");
});
await essai("un lien signé pour une commune fermée (liste réduite entre-temps) : refusé, non usé, rien de créé", async () => {
  neuf({ communes: "84089, 13001" });
  const { lien } = await inviter("agent@exemple.fr", { perimetres: ["commune:13001"] });
  banc.regler();
  const r = await confirmer(jetonDe(lien));
  assert.deepEqual([r.statut, r.j.erreur, r.cookiePose], [403, "commune_pas_ouverte", null]);
  assert.equal(magasin("inventaire-inscrits").size, 0); assert.equal(magasin("inventaire-jetons").size, 0);
  banc.regler({ communes: "84089, 13001" });
  const ok = await confirmer(jetonDe(lien));
  assert.equal(ok.statut, 200);
  banc.regler(); // puis la commune referme : la demande est refusée au serveur, même avec un droit déjà donné
  const d = await appel("/api/inventaire/demande", { cookie: ok.cookie, corps: { produit: "commune:13001" } });
  assert.deepEqual([d.statut, d.j.erreur], [403, "commune_pas_ouverte"]);
  const e = await appel("/api/inventaire/extension", { cookie: ok.cookie, corps: { territoire: "Ailleurs", motif: "autre" } });
  assert.deepEqual([e.statut, e.j.erreur, magasin("inventaire-extensions").size], [403, "commune_pas_ouverte", 0]);
});
await essai("la variable des communes : vide, illisible ou piégée, jamais « tout ouvert » ; « toutes » seulement en toutes lettres", () => {
  for (const [v, attendu] of [[undefined, ["84089"]], ["", ["84089"]], ["*", ["84089"]], ["Pertuis", ["84089"]], ["toutes les communes", ["84089"]],
    ["84089;13001 84089", ["84089", "13001"]], ["2a004", ["2A004"]], [" Toutes ", "toutes"]]) {
    if (v === undefined) delete process.env.INFRABOX_COMMUNES_OUVERTES; else process.env.INFRABOX_COMMUNES_OUVERTES = v;
    assert.deepEqual(beta.communesOuvertes(), attendu, String(v));
  }
  delete process.env.INFRABOX_COMMUNES_OUVERTES;
  assert.equal(beta.cleOuverte("commune:84089"), true);
  for (const c of ["commune:8408", "commune:", "epci:200054807", "reseau:rrn", "departement:84", "commune:84089x"]) assert.equal(beta.cleOuverte(c), false, c);
});

dire("4. Invitations et page des fondateurs");
await essai("invitation d'une adresse hors Annuaire : lien de 14 jours, une seule fois, périmètre Pertuis", async () => {
  neuf();
  const i = await inviter("Agent@Exemple.fr");
  assert.deepEqual([i.statut, i.adresse], ["lien_a_copier", "agent@exemple.fr"]);
  assert.ok(i.lien.startsWith("http://127.0.0.1/#inventaire-confirmer="));
  assert.match(i.lien, /#inventaire-confirmer=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "un vrai jeton a un point : la page doit le lire en entier");
  const r = await confirmer(jetonDe(i.lien), { prospection_acceptee: true });
  assert.equal(r.statut, 200);
  const [inscrit] = valeurs("inventaire-inscrits").filter((x) => x.adresse);
  assert.deepEqual([inscrit.preuve.regle, inscrit.prospection_refusee, inscrit.droits.map((d) => d.identifiant)], ["verification_manuelle", false, ["84089"]]);
  const rejoue = await confirmer(jetonDe(i.lien));
  assert.deepEqual([rejoue.statut, rejoue.j.erreur], [400, "lien_deja_utilise"]);
  const doubleClic = await appel("/api/inventaire/confirmation", { cookie: r.cookie, corps: { jeton: jetonDe(i.lien) } });
  assert.deepEqual([doubleClic.statut, doubleClic.j.statut], [200, "inscrit"], "double clic depuis le poste déjà reconnu");
});
await essai("un nouveau lien annule le précédent ; un lien annulé ne marche plus", async () => {
  neuf();
  const a = await inviter("agent@exemple.fr"), b = await inviter("agent@exemple.fr");
  assert.equal((await confirmer(jetonDe(a.lien))).j.erreur, "lien_expire_ou_invalide");
  const [i] = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j.invitations;
  assert.equal(i.adresse, "agent@exemple.fr"); assert.ok(!JSON.stringify(i).includes(jetonDe(b.lien)), "le lien lui-même n'est pas gardé");
  assert.equal((await admin({ annuler_invitation: i.id })).j.statut, "invitation_annulee");
  assert.equal((await confirmer(jetonDe(b.lien))).j.erreur, "lien_expire_ou_invalide");
  assert.equal(magasin("inventaire-inscrits").size, 0);
  assert.equal((await admin({ annuler_invitation: "absent" })).statut, 404);
});
await essai("lien expiré, falsifié, d'un autre type, tronqué ou absent : refusé", async () => {
  neuf();
  const { lien } = await inviter("agent@exemple.fr");
  const bon = jetonDe(lien), [corps, sig] = bon.split(".");
  const lu = JSON.parse(Buffer.from(corps, "base64url"));
  const refait = (x) => Buffer.from(JSON.stringify({ ...lu, ...x })).toString("base64url") + "." + sig;
  const mauvais = [refait({ perimetres: ["commune:13001"] }), refait({ adresse: "autre@exemple.fr" }), refait({ exp: Date.now() + 9e12 }), corps, corps + ".", "." + sig, bon.slice(0, -1), "", null, 42, {},
    lib.signer({ ...lu, typ: "session" }), lib.signer({ ...lu, typ: "tache_annuaire" }), lib.signer({ ...lu, exp: Date.now() - 1 }), lib.signer({ ...lu, jti: undefined })];
  for (const j of mauvais) { const r = await confirmer(j); assert.deepEqual([r.statut, r.j.erreur], [400, "lien_expire_ou_invalide"], String(j).slice(0, 40)); }
  assert.equal((await appel("/api/inventaire/confirmation", { texte: "null", methode: "POST" })).statut, 400);
  assert.equal(magasin("inventaire-inscrits").size, 0);
  assert.equal((await confirmer(bon)).statut, 200, "le bon lien marche toujours après ces essais");
});
await essai("un lien d'invitation ne sert pas de cookie de session, ni l'inverse", async () => {
  neuf();
  const j = jetonDe((await inviter("agent@exemple.fr")).lien);
  assert.equal((await appel("/api/inventaire/acces", { cookie: `infrabox_inventaire=${j}` })).j.statut, "non_inscrit");
  const c = (await confirmer(j)).cookie;
  assert.equal((await confirmer(c.split("=")[1])).j.erreur, "lien_expire_ou_invalide");
});
await essai("panne juste après le clic : 503, le lien reste bon et marche au second essai", async () => {
  neuf();
  const j = jetonDe((await inviter("agent@exemple.fr")).lien);
  globalThis.__panneDuBanc = (nom) => nom === "inventaire-inscrits";
  assert.deepEqual([(await confirmer(j)).statut], [503]);
  globalThis.__panneDuBanc = null;
  assert.equal((await confirmer(j)).statut, 200);
});
await essai("invitation : adresse invalide ou périmètre fermé refusés ; liste vide = InfraTrafic seul", async () => {
  neuf();
  for (const a of ["pas-une-adresse", "a@b", "<b>@exemple.fr", "agent@exemple.fr\nBcc: autre@exemple.fr", 12, null]) assert.equal((await admin({ inviter: a })).statut, 400, String(a));
  assert.deepEqual([(await admin({ inviter: "agent@exemple.fr", perimetres: ["commune:13001"] })).j.erreur], ["commune_pas_ouverte"]);
  assert.deepEqual([(await admin({ inviter: "agent@exemple.fr", perimetres: ["epci:200054807"] })).j.erreur], ["commune_pas_ouverte"]);
  assert.equal(magasin("inventaire-invitations").size, 0);
  const c = await confirmer(jetonDe((await inviter("agent@exemple.fr", { perimetres: [] })).lien));
  assert.equal((await appel("/api/inventaire/infratrafic", { cookie: c.cookie })).j.acces, "inscrit");
  assert.equal((await appel("/api/inventaire/demande", { cookie: c.cookie, corps: { produit: "commune:84089" } })).j.erreur, "hors_perimetre");
});
await essai("clé d'administration fausse : 401, puis 15 minutes d'attente après 10 essais, même avec la bonne ; les autres postes passent", async () => {
  neuf();
  await inscrire(AGENT);
  for (const cle of ["", "x", banc.cles.admin.slice(0, -1), banc.cles.admin + "x", banc.cles.admin.toLowerCase()]) {
    const r = await appel("/api/inventaire/admin", { cle });
    assert.equal(r.statut, 401); assert.ok(!JSON.stringify(r.j).includes("@"));
  }
  for (let i = 0; i < 5; i++) assert.equal((await admin({ inviter: "agent@exemple.fr" }, "x")).statut, 401);
  assert.equal((await appel("/api/inventaire/admin", { cle: banc.cles.admin })).statut, 429);
  assert.equal(magasin("inventaire-invitations").size, 0);
  banc.ip = "192.0.2.77";
  assert.equal((await appel("/api/inventaire/admin", { cle: banc.cles.admin })).statut, 200);
});
await essai("prospection : la case vue à la confirmation a le dernier mot, décochée elle vaut refus", async () => {
  for (const [aLInscription, aLaConfirmation, refusee] of [[true, false, true], [true, true, false], [true, undefined, false], [false, true, false], [false, undefined, true]]) {
    neuf();
    await inscrire(AGENT, { prospection_acceptee: aLInscription });
    const [v] = (await admin()).j.a_verifier, { j } = await admin({ valider: v.id });
    assert.equal((await confirmer(jetonDe(j.lien), aLaConfirmation === undefined ? {} : { prospection_acceptee: aLaConfirmation })).statut, 200);
    assert.equal(valeurs("inventaire-inscrits").find((x) => x.adresse).prospection_refusee, refusee, `${aLInscription} puis ${aLaConfirmation}`);
  }
});
await essai("InfraTrafic : lien impossible à créer (magasin en panne), la demande reste dans la liste et se traite ensuite", async () => {
  neuf();
  const id = "demande-essai-1";
  magasin("infratrafic-demandes").set(id, JSON.stringify({ id, adresse: "agent@exemple.fr", description: "essai", demande_le: new Date().toISOString(), confirmee: true }));
  const accorder = () => appel("/api/inventaire/infratrafic", { corps: { action: "accorder", id }, cle: banc.cles.admin });
  globalThis.__panneDuBanc = (n) => n.endsWith("inventaire-invitations");
  try { assert.equal((await accorder()).statut, 503); } finally { globalThis.__panneDuBanc = null; }
  assert.deepEqual((await appel("/api/inventaire/infratrafic?liste=1", { cle: banc.cles.admin })).j.a_examiner.map((d) => [d.id, !!d.decision]), [[id, false]]);
  assert.equal((await accorder()).j.statut, "lien_a_copier");
});
await essai("retirer un accès annule aussi le lien créé pour cette adresse et pas encore ouvert", async () => {
  neuf();
  const premier = await inviter("agent@exemple.fr"); await confirmer(jetonDe(premier.lien));
  const second = await inviter("agent@exemple.fr");
  const [i] = valeurs("inventaire-inscrits").filter((x) => x.adresse);
  assert.equal((await admin({ revoquer: i.id })).j.statut, "revoque");
  assert.deepEqual([(await confirmer(jetonDe(second.lien))).j.erreur, valeurs("inventaire-inscrits").length], ["lien_expire_ou_invalide", 0]);
});
await essai("la même barrière protège la page des demandes d'InfraTrafic : pas de deuxième porte pour essayer des clés", async () => {
  neuf();
  for (let i = 0; i < 10; i++) assert.equal((await appel("/api/inventaire/infratrafic?liste=1", { cle: "x" + i })).statut, 401);
  assert.equal((await appel("/api/inventaire/infratrafic?liste=1", { cle: banc.cles.admin })).statut, 429);
  assert.equal((await appel("/api/inventaire/infratrafic", { corps: { action: "accorder", id: "x" }, cle: banc.cles.admin })).statut, 429);
  assert.equal((await appel("/api/inventaire/admin", { cle: banc.cles.admin })).statut, 429);
  banc.ip = "192.0.2.78"; assert.equal((await appel("/api/inventaire/infratrafic?liste=1", { cle: banc.cles.admin })).statut, 200);
});
await essai("la page des fondateurs est avertie des clés tapées à la main (trop courtes), sans jamais les voir", async () => {
  neuf(); process.env.INFRABOX_SEL_EMPREINTES = "court";
  const l = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
  assert.deepEqual(l.reglages.cles_courtes, ["INFRABOX_SEL_EMPREINTES"]);
  assert.ok(!JSON.stringify(l).includes(banc.cles.admin) && !JSON.stringify(l).includes(banc.cles.signature));
});
await essai("retirer un inscrit : son accès s'arrête aussitôt", async () => {
  neuf();
  const c = await confirmer(jetonDe((await inviter("agent@exemple.fr")).lien));
  const { inscrits } = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
  assert.equal((await admin({ revoquer: inscrits[0].id })).j.statut, "revoque");
  assert.equal((await appel("/api/inventaire/acces", { cookie: c.cookie })).j.statut, "non_inscrit");
});
await essai("écarter une demande l'efface, sans mail", async () => {
  neuf({ mails: true });
  await inscrire("agent.exemple@wanadoo.fr"); MAILS.length = 0;
  const [v] = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j.a_verifier;
  assert.equal((await admin({ ecarter: v.id })).j.statut, "ecartee");
  assert.equal(magasin("inventaire-a-verifier").size, 0); assert.equal(MAILS.length, 0);
});

dire("5. Avec un prestataire de mails (Brevo)");
await essai("format de Brevo : adresse, en-tête api-key, corps de l'API v3 ; lien valable 24 heures", async () => {
  neuf({ mails: true });
  const r = await inscrire(AGENT, { prospection_acceptee: true });
  assert.deepEqual([r.statut, r.j.statut], [200, "lien_envoye"]);
  const m = MAILS[0];
  assert.equal(m.url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(m.entetes["api-key"], process.env.INFRABOX_MAIL_API_CLE); assert.ok(!("authorization" in m.entetes));
  assert.deepEqual(m.corps.sender, { name: "InfraCarto", email: "infrabox@essai.invalid" });
  assert.deepEqual(m.corps.to, [{ email: AGENT, contactPixelTrackingConsent: false }]);
  assert.ok(m.corps.subject && m.corps.textContent && m.corps.htmlContent);
  const lien = m.corps.textContent.match(/http\S+/)[0];
  assert.ok(m.corps.htmlContent.includes(`<a href="${lien}">`), "lien cliquable et entier en HTML");
  assert.ok(Math.abs(JSON.parse(Buffer.from(jetonDe(lien).split(".")[0], "base64url")).exp - Date.now() - 864e5) < 60_000);
  assert.equal(magasin("inventaire-a-verifier").size, 0);
  assert.equal((await confirmer(jetonDe(lien))).statut, 200);
  assert.equal(valeurs("inventaire-inscrits").find((x) => x.adresse).prospection_refusee, false);
});
await essai("Brevo refuse (clé, quota, IP inconnue) ou ne répond pas : la demande passe aux fondateurs, jamais « lien envoyé »", async () => {
  for (const f of [() => new Response(JSON.stringify({ code: "unauthorized", message: `refus pour ${AGENT}` }), { status: 401 }), () => new Response("<html>", { status: 502 }), () => { throw new TypeError("fetch failed"); }]) {
    neuf({ mails: true }); const avant = banc.reponseMail; banc.reponseMail = f;
    try {
      const r = await inscrire(AGENT);
      assert.deepEqual([r.statut, r.j.statut], [202, "lien_par_equipe"]);
      assert.equal(valeurs("inventaire-a-verifier")[0].adresse, AGENT);
      const l = (await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j;
      assert.equal((await admin({ valider: l.a_verifier[0].id })).j.statut, "lien_a_copier");
    } finally { banc.reponseMail = avant; }
  }
  assert.ok(JOURNAL.some((l) => /401, unauthorized/.test(l)), "la cause est au journal");
});
await essai("un mail refusé après la confirmation (avis aux fondateurs) ne fait pas perdre l'inscription", async () => {
  neuf({ mails: true });
  const { lien } = await inviter("agent@exemple.fr"); const avant = banc.reponseMail; banc.reponseMail = () => new Response("{}", { status: 500 });
  try { const r = await confirmer(jetonDe(lien)); assert.equal(r.statut, 200); assert.ok(r.cookie); } finally { banc.reponseMail = avant; }
});
await essai("les avis aux fondateurs ne portent ni adresse d'agent ni clé, et mènent à la page des fondateurs", async () => {
  neuf({ mails: true });
  await inscrire("agent.exemple@wanadoo.fr");
  const avis = MAILS.filter((m) => m.corps.to[0].email === "equipe@essai.invalid");
  assert.equal(avis.length, 1);
  assert.ok(!/wanadoo|Bearer/.test(JSON.stringify(avis))); assert.match(avis[0].corps.textContent, /http:\/\/127\.0\.0\.1\/modules\/inventaire-admin\//);
});
await essai("le texte d'un mail est échappé dans sa version HTML", () => {
  assert.equal(lib.texteEnHtml(`a <img src=x> & "b"\n\nhttps://exemple.fr/#x`), `<html><body><p>a &lt;img src=x&gt; &amp; &quot;b&quot;</p><p><a href="https://exemple.fr/#x">https://exemple.fr/#x</a></p></body></html>`);
});

dire("6. Limites, poste partagé, demandes");
await essai("trop de demandes : 3 par adresse et par jour ; 30 inscriptions et 60 aperçus par poste et par heure", async () => {
  neuf();
  for (let i = 0; i < 3; i++) assert.equal((await inscrire(AGENT)).statut, 202);
  assert.deepEqual([(await inscrire(AGENT)).j.erreur], ["trop_de_demandes"]);
  neuf();
  for (let i = 0; i < 30; i++) assert.equal((await inscrire(`agent${i}@mairie-pertuis.fr`)).statut, 202);
  assert.equal((await inscrire("agent31@mairie-pertuis.fr")).statut, 429);
  banc.ip = "192.0.2.2"; assert.equal((await inscrire("agent31@mairie-pertuis.fr")).statut, 202);
  neuf();
  for (let i = 0; i < 60; i++) assert.equal((await appel("/api/acces/apercu", { corps: { adresse: AGENT } })).statut, 200);
  assert.equal((await appel("/api/acces/apercu", { corps: { adresse: AGENT } })).statut, 429);
});
await essai("énumération : la réponse est la même pour une adresse déjà inscrite et une adresse inconnue", async () => {
  neuf();
  await confirmer(jetonDe((await inviter(AGENT)).lien));
  const f = async (a) => { const [i, p] = [await inscrire(a), await appel("/api/acces/apercu", { corps: { adresse: a } })]; return [i.statut, i.j, p.statut, p.j]; };
  assert.deepEqual(await f(AGENT), await f("jamais.vue@mairie-pertuis.fr"));
});
await essai("poste partagé : cookie sans durée (il part avec le navigateur) et jeton de 12 heures ; l'écran de confirmation a le dernier mot", async () => {
  const duree = (c) => JSON.parse(Buffer.from(c.split("=")[1].split(".")[0], "base64url")).exp - Date.now();
  neuf({ mails: true });
  await inscrire(AGENT, { poste_partage: true });
  const a = await confirmer(jetonDe(dernierLien()));
  assert.ok(!/Max-Age/.test(a.cookiePose)); assert.ok(Math.abs(duree(a.cookie) - 12 * 36e5) < 60_000);
  await inscrire(AGENT, { poste_partage: true });
  assert.match((await confirmer(jetonDe(dernierLien()), { poste_partage: false })).cookiePose, /Max-Age=15811200/);
});
await essai("annuler une demande en préparation : retirée de l'inscrit et de la file", async () => {
  neuf({ communes: "84089,13001" });
  const { cookie: c } = await confirmer(jetonDe((await inviter("agent@exemple.fr")).lien));
  assert.equal((await appel("/api/inventaire/demande", { cookie: c, corps: { produit: "commune:13001", nom: "Exemple" } })).j.statut, "en_attente");
  assert.equal(valeurs("inventaire-file").flat().length, 1);
  assert.equal((await appel("/api/inventaire/demande", { cookie: c, corps: { produit: "commune:13001", annuler: true } })).j.statut, "annulee");
  assert.equal(valeurs("inventaire-file").flat().length, 0);
  assert.equal((await appel("/api/inventaire/historique", { cookie: c })).j.en_attente.length, 0);
});
await essai("sans session : ni demande, ni fichier, ni extension", async () => {
  neuf();
  for (const [c, o] of [["/api/inventaire/demande", { corps: { produit: "commune:84089" } }], ["/api/inventaire/fichier?produit=commune:84089", {}], ["/api/inventaire/extension", { corps: {} }]]) assert.equal((await appel(c, o)).statut, 401);
});
await essai("purge de la nuit : liens jamais ouverts effacés à l'échéance, demandes au bout de 7 jours", async () => {
  neuf();
  await inviter("agent@exemple.fr"); await inscrire(AGENT);
  await banc.fonctions["inventaire-purge"].default();
  assert.deepEqual([magasin("inventaire-invitations").size, magasin("inventaire-a-verifier").size], [1, 1]);
  const vrai = Date.now; Date.now = () => vrai() + 15 * 864e5;
  try { await banc.fonctions["inventaire-purge"].default(); } finally { Date.now = vrai; }
  assert.deepEqual([magasin("inventaire-invitations").size, magasin("inventaire-a-verifier").size], [0, 0]);
});

dire("7. Annuaire");
const fiches = (n) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, nom: `Mairie - Exemple ${i}`, adresse_courriel: `accueil@ville${i}.example.org`, pivot: `[{"type_service_local":"mairie","code_insee_commune":["13001"]}]` }));
await essai("index de secours : un domaine et une fiche, jamais d'adresse ni de messagerie ; réduit aux communes ouvertes", async () => {
  neuf();
  const source = await lire("netlify/lib/annuaire-secours.mts");
  assert.ok(!source.includes("@"), "aucune adresse électronique dans le fichier");
  const i = secours.indexDeSecours();
  assert.deepEqual(i.adresses, {}); assert.deepEqual(Object.keys(i.domaines), ["mairie-pertuis.fr"]);
  banc.regler({ communes: "13001" }); assert.deepEqual(secours.indexDeSecours().domaines, {});
});
await essai("la tâche de la nuit réveille la fonction d'arrière-plan, qui écrit l'index et son état", async () => {
  neuf(); banc.annuaire = () => new Response(JSON.stringify(fiches(50_000))); banc.arrierePlan = null;
  await banc.fonctions["inventaire-annuaire"].default(); await banc.arrierePlan;
  assert.equal(JSON.parse(magasin("inventaire-annuaire").get("etat")).fiches, 50_000);
  assert.equal((await inscrire("agent@ville7.example.org")).j.erreur, "commune_pas_ouverte");
  assert.equal((await appel("/api/inventaire/admin", { cle: banc.cles.admin })).j.reglages.annuaire.domaines, 50_000);
});
await essai("export tronqué ou refusé : l'index en place est gardé ; bouton « relire l'Annuaire » de la page des fondateurs", async () => {
  const avant = magasin("inventaire-annuaire").get("index");
  for (const f of [() => new Response(JSON.stringify(fiches(10))), () => new Response("refus", { status: 429 }), () => new Response("{}")]) {
    banc.annuaire = f; assert.equal((await admin({ rafraichir_annuaire: true })).statut, 202); await banc.arrierePlan;
    assert.equal(magasin("inventaire-annuaire").get("index"), avant);
  }
});
await essai("la fonction d'arrière-plan n'obéit qu'à un appel signé ; bien déclarée en arrière-plan", async () => {
  neuf(); banc.appelsReseau.length = 0; const m = banc.fonctions["inventaire-annuaire-tache-background"];
  assert.deepEqual([m.config.background, m.config.path], [true, undefined]);
  for (const h of [{}, { authorization: "Bearer x.y" }, { authorization: `Bearer ${lib.signer({ typ: "session", id: "x", exp: Date.now() + 1e6 })}` }, { authorization: `Bearer ${lib.signer({ typ: "tache_annuaire", exp: Date.now() - 1 })}` }])
    await m.default(new Request("http://127.0.0.1/.netlify/functions/inventaire-annuaire-tache-background", { method: "POST", headers: h }));
  assert.equal(banc.appelsReseau.length, 0);
});

dire("8. Fichiers, magasins, secrets");
await essai("comptes annoncés = objets du KMZ et lignes du CSV, couche par couche ; ni OpenStreetMap, ni Mapillary, ni adresse", async () => {
  const e = catalogue.CATALOGUE_LIVRE["commune:84089"];
  const csv = (await lire("site/inventaire-pertuis.csv")).replace(/^\ufeff/, "");
  const compte = {}; for (const l of csv.split(/\r?\n/).slice(1).filter(Boolean)) { const c = l.split(";")[0].replace(/^"|"$/g, "").toLowerCase(); compte[c] = (compte[c] || 0) + 1; }
  assert.deepEqual(compte, e.couches);
  const zip = await readFile(new URL("site/pertuis-multicouches.kmz", racine));
  const fin = zip.lastIndexOf(Buffer.from("PK\u0005\u0006")); let p = zip.readUInt32LE(fin + 16), kml = null;
  for (let i = 0; i < zip.readUInt16LE(fin + 10); i++) {
    const [taille, n, x, k, ou] = [zip.readUInt32LE(p + 20), zip.readUInt16LE(p + 28), zip.readUInt16LE(p + 30), zip.readUInt16LE(p + 32), zip.readUInt32LE(p + 42)];
    if (zip.toString("utf8", p + 46, p + 46 + n) === "doc.kml") { const d = ou + 30 + zip.readUInt16LE(ou + 26) + zip.readUInt16LE(ou + 28); kml = inflateRawSync(zip.subarray(d, d + taille)).toString("utf8"); }
    p += 46 + n + x + k;
  }
  assert.equal(kml.split("<Placemark").length - 1, 9552);
  for (const [couche, n] of Object.entries(e.couches)) assert.ok(kml.toLowerCase().includes(`${couche} (${n >= 1000 ? `${Math.floor(n / 1000)} ${String(n % 1000).padStart(3, "0")}` : n})`), couche);
  for (const t of [kml, csv]) assert.ok(!/openstreetmap|mapillary|[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t));
  const page = await lire("site/index.html");
  assert.ok(page.includes(`couches: [${Object.entries(e.couches).map(([c, n]) => `["${c}", ${n}]`).join(", ")}]`), "la page annonce les mêmes comptes");
});
await essai("les fichiers livrés sont embarqués avec les fonctions qui les lisent (netlify.toml)", async () => {
  const toml = await lire("netlify.toml");
  for (const f of ["inventaire-fichier", "fichiers-publics"]) {
    const bloc = toml.split(`[functions."${f}"]`)[1]?.split("\n[")[0] ?? "";
    for (const n of Object.keys(catalogue.FICHIERS_LIVRES)) assert.ok(bloc.includes(`"site/${n}"`), `${f} : ${n}`);
  }
});
await essai("un catalogue publié dans Blobs l'emporte sur celui livré avec le code (nouvelle ou ancienne clé)", async () => {
  neuf();
  for (const k of ["commune:84089", "84089"]) {
    banc.vider(); await lib.magasin("inventaire-catalogue").setJSON("catalogue.json", { [k]: { nom: "Pertuis", fichier: "p.kmz", version: "2027-01", couches: { a: 3 } } });
    const c = (await appel("/api/inventaire/catalogue?insee=84089")).j; assert.deepEqual([c.statut, c.version, c.total], ["pret", "2027-01", 3], k);
  }
  banc.vider(); assert.deepEqual([(await appel("/api/inventaire/catalogue?insee=84089")).j.total, (await appel("/api/inventaire/catalogue?insee=13001")).j.statut], [9552, "pas_encore_pret"]);
});
await essai("magasins à Francfort en lecture forte ; hors production, sous un autre nom", async () => {
  neuf(); OUVERTURES.length = 0; lib.magasin("x");
  globalThis.Netlify = { context: { deploy: { context: "deploy-preview" } } }; lib.magasin("x"); globalThis.Netlify = { context: { deploy: { context: "production" } } }; lib.magasin("x"); delete globalThis.Netlify;
  process.env.INFRABOX_BLOBS_REGION = "defaut"; lib.magasin("x"); delete process.env.INFRABOX_BLOBS_REGION;
  assert.deepEqual(OUVERTURES, [{ name: "x", consistency: "strong", region: "eu-central-1" }, { name: "essai-x", consistency: "strong", region: "eu-central-1" }, { name: "x", consistency: "strong", region: "eu-central-1" }, { name: "x", consistency: "strong" }]);
});
await essai("pages des fondateurs : clé jamais gardée ni dans l'adresse, rien posé comme du HTML, hors moteurs de recherche", async () => {
  const html = await lire("site/modules/inventaire-admin/index.html");
  assert.match(html, /type="password"/); assert.match(html, /name="robots" content="noindex/); assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'/); assert.ok(!/<script(?![^>]*src=)|\son\w+=|style=/.test(html), "script ou style en ligne");
  for (const f of ["inventaire-admin/admin.mjs", "inventaire-admin/lien.mjs", "infratrafic/js/admin.mjs"]) {
    const js = await lire("site/modules/" + f);
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|\beval\b/.test(js), f); assert.ok(!/location|searchParams|localStorage|sessionStorage|document\.cookie|console\./.test(js), f);
  }
  const toml = await lire("netlify.toml");
  for (const p of ["/modules/inventaire-admin/*", "/modules/infratrafic/admin.html"]) assert.match(toml.split(`for = "${p}"`)[1]?.split("[[")[0] ?? "", /X-Robots-Tag = "noindex[\s\S]*X-Frame-Options = "DENY"/, p);
});
await essai("page : chaque appel de la démonstration a sa vraie route ; chaque erreur du serveur a son message", async () => {
  const page = await lire("site/index.html"), { readdir } = await import("node:fs/promises");
  const bloc = page.split("INVENTAIRE:DEBUT bascule-serveur")[1].split("INVENTAIRE:FIN bascule-serveur")[0];
  for (const n of ["catalogue", "apercu", "inscrire", "confirmer", "demander", "annuler", "historique", "acces", "extension", "effacer", "prospection", "deconnecter"]) assert.match(bloc, new RegExp(`async ${n}\\(`), n);
  const codes = new Set();
  for (const f of ["inscription", "acces", "confirmation", "demande", "fichier", "extension", "effacement", "historique", "etat"]) for (const m of (await lire(`netlify/functions/inventaire-${f}.mts`)).matchAll(/erreur: "(\w+)"/g)) codes.add(m[1]);
  for (const c of [...codes, "commune_pas_ouverte", "service_en_preparation"].filter((c) => c !== "methode")) assert.ok(new RegExp(`\\b${c}: "`).test(page), `sans message : ${c}`);
  assert.ok((await readdir(new URL("netlify/functions/", racine))).includes("inventaire-etat.mts"));
});
await essai("journal des fonctions, sur tous ces essais : aucune adresse, aucune clé, aucun lien", () => {
  const j = JOURNAL.join("\n");
  assert.ok(!/@(mairie-pertuis|exemple|wanadoo|ville)/.test(j), "adresse au journal"); assert.ok(!j.includes("inventaire-confirmer="));
  for (const c of Object.values(banc.cles)) assert.ok(!j.includes(c), "clé au journal");
});
await essai("code publié : aucune clé ni adresse électronique réelle dans les fonctions", async () => {
  const { readdir } = await import("node:fs/promises");
  for (const d of ["netlify/functions/", "netlify/lib/"]) for (const f of await readdir(new URL(d, racine))) {
    const t = await lire(d + f);
    assert.ok(!/xkeysib-|INFRABOX_\w+\s*=\s*["'`]\S/.test(t), f);
    assert.deepEqual((t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).filter((a) => !/@(netlify|exemple|example)/.test(a)), [], f);
  }
});

banc.fermer();
dire(`\n${reussis} réussis, ${echecs} en échec`);
process.exit(echecs ? 1 : 0);
