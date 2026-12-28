// Page de suivi des fondateurs (28/12/2026) : visites, communes consultées, outils menés au bout, derniers retours.
// Serveur : netlify/functions/suivi.mts, qui contrôle la clé à chaque appel. La clé reste dans une variable de ce module : ni
// adresse, ni stockage du navigateur, ni cookie. Les retours sont des textes d'inconnus : posés par textContent, jamais comme du
// HTML, et leurs liens ne deviennent pas cliquables.
import { element } from "./lien.mjs";
import { graduations, outils, palier, parSemaine, plusJours, territoires } from "./suivi-calcul.mjs";

const $ = (s) => document.querySelector(s), nb = (n) => n.toLocaleString("fr-FR");
const jourCourt = (j) => new Date(j + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const DEBUT = "2026-12-28"; // premier jour possible du compteur
let cle = "";

const MESSAGES = {
  non_autorise: "Clé refusée.", suivi_ferme: "Le suivi est fermé : la variable INFRACARTO_CLE_SUIVI n'est pas posée dans Netlify.",
  cle_trop_courte: "La clé posée dans Netlify est trop courte : 32 signes au moins.",
};
async function lire(q) {
  try { const r = await fetch(`/api/suivi?${q}`, { credentials: "omit", cache: "no-store", headers: { authorization: "Bearer " + cle, accept: "application/json" } }); return { ...(await r.json()), ok: r.ok }; } catch { return { ok: false }; }
}
const PAGES = { accueil: "Accueil", donnees: "Données", documentation: "Documentation", inventaire: "Inventaire et accès", applications: "Applications", ia: "Agents IA", qui: "Qui sommes-nous", mentions: "Mentions légales", acces: "Mon accès",
  redaction: "Rédiger un arrêté", aot: "Occupation du domaine public", "aot-carte": "Carte des occupations", arretes: "Arrêtés en vigueur", infratrafic: "InfraTrafic", materiel: "Matériel de chantier", debroussaillement: "Débroussaillement", "old-reseau": "Débroussaillement : réseau", terrain: "Mouvements de terrain" };
const NATURES = { idee: "Idée", bug: "Bug", erreur: "Erreur dans les données" };

let NOMS = null;
async function noms() {
  if (NOMS) return NOMS;
  NOMS = new Map();
  try {
    for (const l of (await (await fetch("../../accueil/donnees/communes.txt")).text()).split("\n")) { const [c, n] = l.split("\t"); if (n) NOMS.set(`commune:${c}`, `${n} (${c})`); }
    for (const l of (await (await fetch("../../accueil/donnees/collectivites.txt")).text()).split("\n")) { const [t, c, n] = l.split("\t"); if (n) NOMS.set(`${t}:${c}`, n); }
  } catch { /* sans les noms, les codes */ }
  return NOMS;
}
const nommer = (c) => (c ? NOMS.get(c) ?? c.replace(/^(\w+):(?:dir-|region-)?/, (_, t) => `${{ commune: "Commune", dir: "DIR", autoroute: "Autoroute", departement: "Département", region: "Région" }[t] ?? t} `) : null);

function tableau(titres, lignes, vide) {
  if (!lignes.length) return element("p", vide, "petit doux");
  const t = element("table"), tete = element("tr"), corps = element("tbody"), thead = element("thead");
  titres.forEach((x) => { const th = element("th", x); th.scope = "col"; tete.append(th); });
  for (const l of lignes) { const tr = element("tr"); l.forEach((x, i) => { const c = element(i ? "td" : "th", typeof x === "number" ? nb(x) : x); if (!i) c.scope = "row"; tr.append(c); }); corps.append(tr); }
  thead.append(tete); t.append(thead, corps);
  return t;
}

// ── Un graphique en colonnes : une seule mesure, un seul axe, la valeur au survol et au clavier ; tout est aussi dans le tableau. ──
const SVG = "http://www.w3.org/2000/svg", ENCRE = "#475569", GRILLE = "#e2e8f0", SERIE = "#0284c7", SERIE_VIVE = "#075985";
function svg(nom, attributs, enfants = []) { const e = document.createElementNS(SVG, nom); for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, v); e.append(...enfants); return e; }
function colonnes(cible, titre, semaines, valeur) {
  const L = 480, H = 200, G = 40, B = 24, haut = 18, larg = (L - G) / semaines.length, ep = Math.min(24, Math.max(3, larg - 2)), max = Math.max(1, ...semaines.map(valeur)), axe = graduations(max), y = (v) => haut + (H - haut - B) * (1 - v / axe.at(-1));
  const texte = (x, yy, t, ancre) => svg("text", { x, y: yy, "text-anchor": ancre, fill: ENCRE, "font-size": 12 }, [t]);
  const dessin = svg("svg", { viewBox: `0 0 ${L} ${H}`, role: "group", "aria-label": titre });
  for (const v of axe) dessin.append(svg("line", { x1: G, x2: L, y1: y(v), y2: y(v), stroke: GRILLE, "stroke-width": 1 }), texte(G - 6, y(v) + 4, nb(v), "end"));
  const bulle = element("p", "", "suivi-bulle"); bulle.hidden = true;
  const pas = Math.ceil(semaines.length / 6);
  semaines.forEach((s, i) => {
    const v = valeur(s), cx = G + larg * (i + .5), h = y(0) - y(v), r = Math.min(4, h, ep / 2), x = cx - ep / 2;
    const trait = svg("path", { fill: SERIE, d: h ? `M${x} ${y(0)}V${y(v) + r}Q${x} ${y(v)} ${x + r} ${y(v)}H${x + ep - r}Q${x + ep} ${y(v)} ${x + ep} ${y(v) + r}V${y(0)}Z` : "" });
    const quand = `semaine du ${jourCourt(s.lundi)}${s.finie ? "" : " (en cours)"}`, zone = svg("rect", { x: G + larg * i, y: 0, width: larg, height: H, fill: "transparent", tabindex: 0, role: "img", "aria-label": `${quand} : ${nb(v)}` });
    const montrer = () => { trait.setAttribute("fill", SERIE_VIVE); bulle.replaceChildren(element("strong", nb(v)), ` ${quand}`); bulle.hidden = false; bulle.style.left = `${Math.min(78, Math.max(22, cx / L * 100))}%`; bulle.style.top = `${Math.max(0, y(v) / H * 100)}%`; }, cacher = () => { trait.setAttribute("fill", SERIE); bulle.hidden = true; };
    for (const e of ["pointerenter", "focus"]) zone.addEventListener(e, montrer); for (const e of ["pointerleave", "blur"]) zone.addEventListener(e, cacher);
    dessin.append(trait, zone); if ((semaines.length - 1 - i) % pas === 0) dessin.append(texte(Math.min(L - 20, cx), H - 6, jourCourt(s.lundi), "middle"));
    if (i === semaines.length - 1) dessin.append(texte(cx, y(v) - 5, nb(v), "middle"));
  });
  const cadre = element("div", undefined, "suivi-cadre"); cadre.append(dessin, bulle);
  cible.replaceChildren(element("figcaption", titre), cadre);
}

const PALIERS = ["Moins de 100 communes", "100 à 500 communes", "500 communes et plus en deux mois, et en hausse"];
function montrer({ jours }, { retours }, aujourdhui) {
  const semaines = parSemaine(jours, aujourdhui), communes = territoires(jours), tous = territoires(jours, null), p = palier(jours, aujourdhui), derniere = semaines.at(-1);
  $("#chiffres").replaceChildren(...[["Depuis le lancement", communes.size], ["Sur les 60 derniers jours", p.communes], ["Cette semaine", derniere?.communes ?? 0]].map(([t, n]) => { const d = element("div"); d.append(element("dt", t), element("dd", nb(n))); return d; }));
  $("#paliers").replaceChildren(...PALIERS.map((t, i) => { const l = element("li", t); if (i === p.rang) { l.setAttribute("aria-current", "true"); l.append(element("span", "Nous en sommes là")); } return l; }));
  $("#hausse").textContent = p.hausse === null ? "En hausse ou non : visible après huit semaines complètes." : `Les quatre dernières semaines complètes sont ${p.hausse ? "au-dessus des" : "au niveau des ou sous les"} quatre d'avant.`;
  if (semaines.length) { colonnes($("#g-visites"), "Visites par semaine", semaines, (s) => s.visites); colonnes($("#g-communes"), "Communes différentes par semaine", semaines, (s) => s.communes); }
  else { $("#g-visites").replaceChildren(element("p", "Rien de compté pour l'instant.", "petit doux")); $("#g-communes").replaceChildren(); }
  $("#t-semaines").replaceChildren(tableau(["Semaine du", "Visites", "Communes différentes", "Envois à un collègue", "Arrivées par ces envois"], [...semaines].reverse().map((s) => [jourCourt(s.lundi) + (s.finie ? "" : " (en cours)"), s.visites, s.communes, s.partages, s.arrivees]), "Rien de compté pour l'instant."));
  $("#t-outils").replaceChildren(tableau(["Outil", "Menés au bout", "Ouverts"], outils(jours).map((o) => [PAGES[o.id] ?? o.id, o.fini, o.ouvert]), "Aucun outil ouvert pour l'instant."));
  $("#t-territoires").replaceChildren(tableau(["Commune ou collectivité", "Fois"], [...tous].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c, n]) => [nommer(c), n]), "Aucune pour l'instant."));
  $("#n-retours").textContent = nb(retours.length);
  $("#retours").replaceChildren(...(retours.length ? [...retours].sort((a, b) => (a.le < b.le ? 1 : -1)).map((r) => {
    const l = element("li", undefined, "demande"), qui = [jourCourt(r.le), PAGES[r.page] ?? r.page, nommer(r.territoire), r.appareil === "telephone" ? "téléphone" : "ordinateur"].filter(Boolean).join(" · ");
    l.append(element("strong", NATURES[r.nature] ?? r.nature), element("p", r.message, "suivi-message"), element("p", `${qui} · n° ${r.numero}`, "petit doux"));
    return l;
  }) : [element("li", "Aucun retour pour l'instant.", "petit doux")]));
}

$("#f-cle").addEventListener("submit", async (e) => {
  e.preventDefault(); cle = $("#cle").value.trim();
  $("#etat").replaceChildren(element("p", "Lecture…", "petit doux"));
  const aujourdhui = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  const [t, r] = await Promise.all([lire(`seulement=totaux&depuis=${DEBUT}`), lire(`seulement=retours&depuis=${plusJours(aujourdhui, -27)}`), noms()]);
  $("#contenu").hidden = !(t.ok && r.ok);
  if (!t.ok || !r.ok) { $("#etat").replaceChildren(element("p", MESSAGES[t.erreur || r.erreur] || "Le service n'a pas répondu. Réessayez.", "alerte rouge")); return; }
  montrer(t, r, aujourdhui); $("#etat").replaceChildren(element("p", `À jour à ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. « Ouvrir » relit les chiffres.`, "petit doux"));
});
