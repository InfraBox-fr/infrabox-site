// InfraTrafic, page du module : les quatre étapes du parcours, sans compte ni projet enregistré.
// La simulation tient dans l'adresse de la page (paramètres de requête) ; rien n'est gardé sur un serveur.
import * as moteur from "./moteur.mjs";
import { releveAutour, chargerIndex } from "./donnees.mjs";
import { chercher, adresseDuPoint, voieDuPoint } from "./geoplateforme.mjs";
import { barres } from "./graphiques.mjs";
import { dimensionsGraphe, meilleursCreneaux, libelleCreneau, heureMin, LIBELLES_STATUT } from "./affichage-mobile.mjs";
import { messageDeBlocage } from "./diagnostic.mjs";
import { enClair, toutesEnClair, phraseProfil, sourceEnClair, raisonEnClair, conseilEnClair } from "./textes.mjs";
import * as acces from "./acces.mjs";
import { encoder, decoder, reglagesDe, communeDeLAdresse } from "./adresse-page.mjs";

const BASE = new URL("../", import.meta.url).href;   // dossier du module
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const nf = new Intl.NumberFormat("fr-FR");
const nombre = (x, d = 0) => nf.format(Number((+x).toFixed(d)));
const echapper = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const VOIES = {
  rue_double_sens: { titre: "Rue de bourg ou de ville", phrase: "une voie dans chaque sens", vitesse: 50, une_voie: true },
  route_bidirectionnelle: { titre: "Route de campagne", phrase: "une voie dans chaque sens, hors agglomération", vitesse: 80, une_voie: true },
  urbaine_multivoie: { titre: "Boulevard ou avenue", phrase: "deux voies dans chaque sens", vitesse: 50, une_voie: false, voies: 2 },
  // Réseau structurant (branche du code d'origine gardée active, décision du 11/12/2026)
  autoroute: { titre: "Autoroute", phrase: "chaussées séparées", vitesse: 110, une_voie: false, voies: 2, structurant: true },
  chaussees_separees: { titre: "Route à chaussées séparées", phrase: "chaussées séparées", vitesse: 110, une_voie: false, voies: 2, structurant: true },
  voie_rapide_urbaine: { titre: "Voie rapide urbaine", phrase: "chaussées séparées", vitesse: 90, une_voie: false, voies: 2, structurant: true },
};
const estStructurant = (t) => !!(VOIES[t] && VOIES[t].structurant);
const MESURES = {
  feux: { titre: "Feux de chantier", detail: "une seule voie, les deux sens passent chacun leur tour", une_voie: true,
    picto: '<rect x="6" y="2" width="14" height="36" rx="3" fill="var(--ch-nuit)"/><circle cx="13" cy="10" r="4" fill="var(--ch-rouge)"/><circle cx="13" cy="20" r="4" fill="var(--ch-jaune)"/><circle cx="13" cy="30" r="4" fill="var(--ch-vert)"/>' },
  k10: { titre: "Agents avec panneaux", detail: "piquets K10 « stop / passez » à chaque bout", une_voie: true,
    picto: '<rect x="18" y="16" width="4" height="22" fill="var(--ch-gris-500)"/><circle cx="20" cy="12" r="10" fill="var(--ch-rouge)"/><circle cx="20" cy="12" r="6" fill="#fff"/>' },
  retrecie: { titre: "Voie rétrécie, les deux sens passent", detail: "chaque sens garde sa voie, plus étroite", une_voie: true,
    picto: '<rect x="6" y="2" width="28" height="36" fill="var(--ch-gris-500)"/><path d="M6 14 L16 20 L6 26Z M34 14 L24 20 L34 26Z" fill="var(--ch-jaune)"/>' },
  neutralisation: { titre: "Voie fermée dans un sens", detail: "le sens concerné garde au moins une voie", une_voie: false,
    picto: '<rect x="4" y="2" width="32" height="36" fill="var(--ch-gris-500)"/><rect x="19" y="2" width="2" height="36" fill="#fff"/><path d="M6 12h10v16H6z" fill="var(--ch-jaune)"/>' },
  basculement: { titre: "Basculement de chaussée", detail: "les deux sens circulent sur une seule chaussée", une_voie: false, structurant: true,
    picto: '<rect x="2" y="2" width="16" height="36" fill="var(--ch-gris-300)"/><rect x="22" y="2" width="16" height="36" fill="var(--ch-gris-500)"/><path d="M10 34 C10 20 30 20 30 6" stroke="var(--ch-jaune)" stroke-width="3" fill="none"/><path d="M30 34v-28" stroke="#fff" stroke-dasharray="3 3"/>' },
  bretelle: { titre: "Coupure, sortie par une bretelle", detail: "la chaussée est coupée, le trafic sort et rejoint la voirie locale", une_voie: false, structurant: true,
    picto: '<rect x="10" y="2" width="14" height="36" fill="var(--ch-gris-500)"/><rect x="8" y="16" width="18" height="4" fill="var(--ch-rouge)"/><path d="M17 36 C17 26 34 26 36 12" stroke="var(--ch-ciel-600)" stroke-width="3" fill="none"/>' },
  deviation: { titre: "Route fermée, déviation", detail: "le trafic fait un détour par un autre itinéraire", une_voie: null,
    picto: '<path d="M8 38V6" stroke="var(--ch-gris-500)" stroke-width="6"/><path d="M8 26 C 20 26 30 22 30 10" stroke="var(--ch-ciel-600)" stroke-width="3" fill="none"/><path d="M24 12 L30 4 L36 12Z" fill="var(--ch-ciel-600)"/><rect x="2" y="16" width="12" height="4" fill="var(--ch-rouge)"/>' },
};

// ── État de la simulation ───────────────────────────────────────────────
const etat = {
  lieu: null,                // {lat, lon, adresse, commune, axe}
  voie: { type: "route_bidirectionnelle", vitesse: null, sens_unique: false, voies_par_sens: null },
  trafic: null,              // {mode, station, type_jour, part_sens1, pl, tmja, grille}
  reglagesTrafic: { type_jour: "jo", part_sens1: 0.5, pl: null },
  mesure: { type: "feux", debut: "08:00", fin: "17:00", longueur_m: 100, feux: "feux_optimises", vert1: 40, vert2: 40,
            largeur: "3.00", sens: "les_deux", directe_km: 2, deviation_km: 5, vitesse_dev: 70, part_deviee: 100,
            capacite_critique: 1000, trafic_dev: "moyen",
            voies_neutralisees: 1, voies_basculement: 0, voies_bretelle: 1, capacite_bretelle: 1200, intersection_saturee: false },
  reference: "",
};
let ecran = 1, ecranMax = 1;
let proposition = null;      // dernier résultat de proposer()
let releveCharge = null;     // clé "lat,lon" du relevé chargé dans Python
let dernier = null;          // dernier calcul
let estDemo = true;
let mesureChoisie = false;   // l'usager (ou l'adresse de la page) a choisi les travaux : on ne les change plus seuls

// ── Adresse de la page ⇄ état (js/adresse-page.mjs : bornes et listes du formulaire) ──
const ETAT_DEFAUT = structuredClone(etat);
function versAdresse(etape) {
  history.replaceState(null, "", "?" + encoder(etat, { etape, mesureChoisie }) + (acces.DEMO_DEMANDEE ? "&demo=inscription" : "") + location.hash);
  majPerime();
}

// Un réglage changé après le calcul : le résultat affiché, les fichiers et le lien ne diraient plus la même chose. Le
// résultat est marqué, les téléchargements et le lien attendent le nouveau calcul (ou le retour aux réglages d'avant).
const PRODUITS = ["#b-pdf", "#b-xlsx", "#b-csv", "#b-lien"];
let enPreparation = null;    // bouton d'export au travail
function majPerime() {
  const perime = !!dernier && dernier.reglages !== reglagesDe(etat);
  $("#perime").hidden = !perime;
  $('.ecran[data-ecran="4"]').classList.toggle("perime", perime);
  for (const s of PRODUITS) $(s).disabled = perime || $(s) === enPreparation;
  const info = $("#etat-export");
  if (perime) info.textContent = "Réglages modifiés : relancez le calcul."; else if (info.textContent.startsWith("Réglages modifiés")) info.textContent = "";
}

function depuisAdresse() {
  const d = decoder(location.search, ETAT_DEFAUT);
  if (!d.etat.lieu) return 0;
  Object.assign(etat, d.etat);
  mesureChoisie = d.mesureChoisie;
  return d.etape;
}

// ── Moteur : chargement dès l'ouverture, diagnostic s'il est bloqué ──────
function etatMoteur(classe, texte) {
  const el = $("#etat-moteur");
  el.className = "etat-moteur " + classe;
  $("#etat-moteur-texte").textContent = texte;
}

function preparerMoteur() {
  $("#blocage-moteur").innerHTML = "";
  etatMoteur("charge", "Préparation du calcul…");
  return moteur.preparer().then((r) => {
    etatMoteur("pret", "Le calcul est prêt.");
    return r;
  }).catch((e) => { montrerBlocage(e); throw e; });
}

function montrerBlocage(e) {
  etatMoteur("erreur", "Le calcul n'a pas pu démarrer : voyez ci-dessous.");
  const zone = $("#blocage-moteur");
  zone.innerHTML = messageDeBlocage(e);
  zone.querySelector("[data-reessayer]").addEventListener("click", () => {
    moteur.arreter();
    preparerMoteur().then(() => { if (ecran === 2) entrerEtape2(); }).catch(() => {});
  });
}
moteur.surEtape((m) => { if (m.etape) etatMoteur("charge", m.etape); });

// ── Étapes ──────────────────────────────────────────────────────────────
function aller(n) {
  if (n > ecranMax) return;
  ecran = n;
  $$(".ecran").forEach((s) => { s.hidden = +s.dataset.ecran !== n; });
  $$("#fil button").forEach((b) => {
    const k = +b.dataset.aller;
    b.disabled = k > ecranMax;
    if (k < ecranMax || (k === ecranMax && k !== n)) b.dataset.etat = "fait"; else delete b.dataset.etat;
    if (k === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
  });
  versAdresse(n);
  const titre = document.querySelector(`.ecran[data-ecran="${n}"] h2`);
  if (titre) { titre.setAttribute("tabindex", "-1"); titre.focus({ preventScroll: true }); titre.scrollIntoView({ block: "start", behavior: "smooth" }); }
  if (n === 1 && carte) setTimeout(() => carte.invalidateSize(), 50);
}
function ouvrir(n) { ecranMax = Math.max(ecranMax, n); aller(n); }
$$("[data-aller]").forEach((b) => b.addEventListener("click", () => aller(+b.dataset.aller)));

// ── Étape 1 : lieu et genre de voie ─────────────────────────────────────
let carte = null, repere = null;
const ICONE = () => L.divIcon({ className: "", html: '<svg width="26" height="38" viewBox="0 0 26 38" aria-hidden="true"><path d="M13 0C5.8 0 0 5.8 0 13c0 9.7 13 25 13 25s13-15.3 13-25C26 5.8 20.2 0 13 0z" fill="var(--ch-rouge)"/><circle cx="13" cy="13" r="5" fill="#fff"/></svg>', iconSize: [26, 38], iconAnchor: [13, 38] });

function initCarte() {
  carte = L.map("carte", { zoomControl: true }).setView([46.6, 2.5], 6);
  L.tileLayer("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}", {
    maxZoom: 19, attribution: "Plan IGN — Géoplateforme (Licence Ouverte 2.0)" }).addTo(carte);
  carte.on("click", (e) => poserRepere(e.latlng.lat, e.latlng.lng, null));
}

/** Venu de l'accueil du site avec sa commune (#insee=…) : la carte s'ouvre dessus ; le lieu des travaux reste à poser. */
async function centrerSurLaCommune() {
  const insee = communeDeLAdresse(location.hash);
  if (!insee) return;
  try {
    const r = await fetch(`https://geo.api.gouv.fr/communes/${insee}?fields=centre`);
    const c = r.ok ? (await r.json()).centre : null;
    if (c && !etat.lieu) carte.setView([c.coordinates[1], c.coordinates[0]], 13);
  } catch { /* service injoignable : la carte reste sur la France */ }
}

async function poserRepere(lat, lon, adresse, zoom) {
  if (!repere) {
    repere = L.marker([lat, lon], { draggable: true, icon: ICONE(), keyboard: true, title: "Lieu des travaux" }).addTo(carte);
    repere.on("dragend", () => { const p = repere.getLatLng(); poserRepere(p.lat, p.lng, null); });
  } else repere.setLatLng([lat, lon]);
  if (zoom) carte.setView([lat, lon], zoom);
  etat.lieu = { lat, lon, adresse: adresse ? adresse.label : "", commune: adresse ? adresse.commune : "", axe: "" };
  etat.trafic = null; proposition = null;
  ecranMax = 1;
  // « C'est ici » attend la voie : sinon les comptages seraient classés et le calcul fait avec un genre de voie
  // que la détection changerait ensuite, et l'adresse de la page ne rouvrirait pas la même simulation.
  $("#b-ici").disabled = true;
  $("#aide-ici").textContent = "Recherche de la voie…";
  majLieu("Recherche de la voie…");
  const delai = (p) => Promise.race([p, new Promise((_, non) => setTimeout(() => non(new Error("délai")), 10000))]);
  const [adr, voie] = await Promise.allSettled([adresse ? Promise.resolve(adresse) : delai(adresseDuPoint(lat, lon)), delai(voieDuPoint(lat, lon))]);
  if (!etat.lieu || etat.lieu.lat !== lat || etat.lieu.lon !== lon) return;   // le repère a bougé entre-temps
  $("#b-ici").disabled = false;
  $("#aide-ici").textContent = "";
  if (adr.status === "fulfilled" && adr.value) {
    etat.lieu.adresse ||= adr.value.label; etat.lieu.commune ||= adr.value.commune;
    if (!adresse) $("#adresse").value = adr.value.label;
  }
  let note = "";
  if (voie.status === "fulfilled" && voie.value) {
    const v = voie.value;
    etat.lieu.axe = v.axe || "";
    if (estStructurant(v.type)) {
      $("#carte-structurant").hidden = false;
      etat.voie.voies_par_sens = v.voies >= 2 ? Math.min(5, v.voies) : null;
    } else etat.voie.voies_par_sens = null;
    choisirVoie(v.type);
    etat.voie.sens_unique = v.sens_unique;
    $("#sens-unique").checked = v.sens_unique;
    note = `Voie la plus proche : ${v.nature.toLowerCase()}${v.axe ? ", " + v.axe : ""}${v.nom && !v.axe ? ", " + v.nom : ""}${v.urbain ? ", en agglomération" : ""}.`;
    if (v.sens_unique_etroit) note += " Elle est à sens unique : l'outil ne calcule pas encore ce cas pour une voie étroite ; vérifiez le genre de voie.";
  } else {
    note = "Genre de voie non trouvé sur la carte : choisissez-le ci-dessous.";
  }
  majLieu(note);
  versAdresse(1);
}

function majLieu(note) {
  const l = etat.lieu;
  $("#lieu-choisi").innerHTML = l ? `<strong>${echapper(l.adresse || `${l.lat.toFixed(5)} ; ${l.lon.toFixed(5)}`)}</strong>${note ? " — " + echapper(note) : ""}` : "";
}

function choisirVoie(type) {
  etat.voie.type = type;
  if (estStructurant(type)) $("#type-structurant").value = type;
  const r = document.querySelector(`input[name=voie][value="${estStructurant(type) ? "structurant" : type}"]`);
  if (r) r.checked = true;
  majVoie();
}

// L'option « autoroute ou voie rapide » n'est en tête que si le point est sur une telle voie ; sinon elle reste
// dans « Plus de réglages », pour garder le parcours simple aux communes.
function montrerStructurant() {
  const carteS = $("#carte-structurant");
  carteS.hidden = false;
  const grille = $("#choix-voie");
  if (estStructurant(etat.voie.type)) grille.prepend(carteS); else grille.append(carteS);
}

function majVoie() {
  const v = VOIES[etat.voie.type];
  $("#vitesse").placeholder = v.vitesse;
  $("#vitesse").value = etat.voie.vitesse || "";
  $("#ligne-sens-unique").hidden = etat.voie.type !== "urbaine_multivoie";
  if (etat.voie.type !== "urbaine_multivoie") etat.voie.sens_unique = false;
  $("#ligne-voies").hidden = v.une_voie;
  $("#voies-par-sens").placeholder = v.voies || "";
  $("#voies-par-sens").value = etat.voie.voies_par_sens || "";
  $("#ligne-structurant").hidden = !v.structurant;
  if (v.structurant || !$("#carte-structurant").hidden) montrerStructurant();
  const vitesse = etat.voie.vitesse || v.vitesse;
  const mesure = v.une_voie ? "feux de chantier sur 100 m proposés" : "une voie fermée dans un sens proposée";
  const voies = etat.voie.voies_par_sens || v.voies;
  const phrase = v.une_voie ? v.phrase : etat.voie.sens_unique ? `à sens unique, ${voies} voies` : `${v.structurant ? v.phrase + ", " : ""}${voies} voies dans chaque sens`;
  $("#confirmation-voie").textContent = `${v.titre}, ${phrase}, ${vitesse} km/h${etat.lieu && etat.lieu.axe ? " — " + etat.lieu.axe : ""}. Ensuite : ${mesure}.`;
  // Les travaux proposés suivent le genre de voie.
  const permises = mesuresPermises();
  if (!mesureChoisie || !permises.includes(etat.mesure.type)) {
    etat.mesure.type = v.une_voie ? "feux" : "neutralisation";
    etat.mesure.sens = v.une_voie ? "les_deux" : "sens1";
  }
}

function initEtape1() {
  initCarte();
  let minuterie = null, suggestions = [], indice = -1;
  const champ = $("#adresse"), liste = $("#suggestions");
  const fermer = () => { liste.classList.add("cache"); champ.setAttribute("aria-expanded", "false"); indice = -1; };
  const afficher = () => {
    liste.innerHTML = suggestions.map((s, i) => `<li role="option" id="sug-${i}" aria-selected="${i === indice}"><button type="button" tabindex="-1" data-i="${i}">${echapper(s.label)} <span class="doux petit">${echapper(s.dep)}</span></button></li>`).join("");
    liste.classList.toggle("cache", !suggestions.length);
    champ.setAttribute("aria-expanded", String(!!suggestions.length));
    if (indice >= 0) champ.setAttribute("aria-activedescendant", "sug-" + indice); else champ.removeAttribute("aria-activedescendant");
  };
  const prendre = (s) => { champ.value = s.label; fermer(); poserRepere(s.lat, s.lon, s, s.zoom); };
  champ.addEventListener("input", () => {
    clearTimeout(minuterie);
    const q = champ.value.trim();
    if (q.length < 3) { suggestions = []; fermer(); return; }
    minuterie = setTimeout(async () => {
      try { suggestions = await chercher(q); indice = -1; afficher(); }
      catch { suggestions = []; liste.innerHTML = '<li class="petit doux">Recherche d\'adresse indisponible : cliquez sur la carte.</li>'; liste.classList.remove("cache"); }
    }, 250);
  });
  champ.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && suggestions.length) { indice = (indice + 1) % suggestions.length; afficher(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && suggestions.length) { indice = (indice - 1 + suggestions.length) % suggestions.length; afficher(); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); if (suggestions.length) prendre(suggestions[Math.max(0, indice)]); }
    else if (e.key === "Escape") fermer();
  });
  liste.addEventListener("mousedown", (e) => e.preventDefault());
  liste.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) prendre(suggestions[+b.dataset.i]); });
  champ.addEventListener("blur", () => setTimeout(fermer, 150));
  $$("input[name=voie]").forEach((r) => r.addEventListener("change", () => {
    etat.voie.type = r.value === "structurant" ? $("#type-structurant").value : r.value;
    etat.voie.voies_par_sens = null; etat.trafic = null; ecranMax = Math.min(ecranMax, 1); majVoie(); versAdresse(1);
  }));
  $("#type-structurant").addEventListener("change", (e) => { etat.voie.type = e.target.value; etat.trafic = null; ecranMax = 1; majVoie(); versAdresse(1); });
  $("#voies-par-sens").addEventListener("change", (e) => { const n = Math.round(+e.target.value); etat.voie.voies_par_sens = n >= 2 ? Math.min(5, n) : null; majVoie(); versAdresse(1); });
  $("#b-montrer-structurant").addEventListener("click", () => { montrerStructurant(); $("#carte-structurant input").focus(); });
  $("#vitesse").addEventListener("change", (e) => { etat.voie.vitesse = +e.target.value || null; majVoie(); versAdresse(1); });
  $("#sens-unique").addEventListener("change", (e) => { etat.voie.sens_unique = e.target.checked; majVoie(); versAdresse(1); });
  $("#b-ici").addEventListener("click", () => { if (etat.lieu) { ouvrir(2); entrerEtape2(); } });
}

// ── Étape 2 : trafic ────────────────────────────────────────────────────
function etatPourPython(mesure = true) {
  const r = etat.reglagesTrafic;
  return {
    lieu: etat.lieu, voie: { type: etat.voie.type, vitesse: etat.voie.vitesse, sens_unique: etat.voie.sens_unique, voies_par_sens: etat.voie.voies_par_sens },
    trafic: { ...etat.trafic, type_jour: r.type_jour, part_sens1: r.part_sens1, pl: r.pl },
    mesure: mesure ? { ...etat.mesure } : { type: etat.mesure.type },
    reference: etat.reference, site: location.host,
  };
}

async function chargerReleveAutour() {
  const cle = `${etat.lieu.lat.toFixed(3)},${etat.lieu.lon.toFixed(3)}`;
  if (releveCharge === cle) return;
  const { exemple, releve } = await releveAutour(BASE, etat.lieu.lat, etat.lieu.lon);
  await moteur.appeler("releve", releve);
  releveCharge = cle;
  bandeauDonnees(exemple);
}

function bandeauDonnees(exemple) {
  $("#bandeau-donnees").innerHTML = exemple
    ? `<p class="ch-encadre ch-a-verifier bandeau-demo" role="note"><strong>Comptages d'exemple.</strong> Le relevé national des comptages n'est pas
       encore en ligne : seuls quelques comptages autour de Pertuis (Vaucluse) sont chargés. Ailleurs, le trafic sera
       estimé ou à indiquer.</p>` : "";
}

async function entrerEtape2() {
  const zone = $("#proposition");
  zone.innerHTML = '<p class="petit doux">Recherche des comptages proches…</p>';
  $("#b-utiliser").disabled = true;
  try {
    await preparerMoteur();
  } catch { zone.innerHTML = ""; return; }
  try {
    await chargerReleveAutour();
    const r = etat.reglagesTrafic;
    proposition = await moteur.appeler("proposer", { lat: etat.lieu.lat, lon: etat.lieu.lon, type_voie: etat.voie.type, axe: etat.lieu.axe, type_jour: r.type_jour });
  } catch (e) {
    proposition = { stations: [], avertissements: [String(e.message)] };
  }
  if (!etat.trafic) {
    if (proposition.stations.length) etat.trafic = { mode: "station", station: proposition.stations[0].id };
    else if (proposition.repli || proposition.repli_secours) etat.trafic = { mode: "repli" };
  }
  listeStations();
  await majTrafic();
}

function stationChoisie() {
  return etat.trafic && etat.trafic.mode === "station" && proposition ? proposition.stations.find((s) => s.id === etat.trafic.station) : null;
}

async function majTrafic() {
  const zone = $("#proposition");
  const bouton = $("#b-utiliser");
  if (!etat.trafic) {
    zone.innerHTML = `<div class="ch-encadre ch-a-verifier">Aucun comptage autour de ce lieu, et pas assez pour une estimation :
      <strong>indiquez votre trafic</strong> (véhicules par jour).</div>`;
    $("#saisie-trafic").classList.remove("cache"); $("#b-connais").setAttribute("aria-expanded", "true");
    $("#bloc-mini").hidden = true; bouton.disabled = true;
    return;
  }
  let ap;
  try {
    ap = await moteur.appeler("apercu", etatPourPython(false));
  } catch (e) { ap = { ok: false, erreurs: [e.message] }; }
  if (!ap.ok) {
    zone.innerHTML = `<div class="ch-encadre ch-bloquant">${echapper(ap.erreurs.join(" "))}</div>`;
    bouton.disabled = true; $("#bloc-mini").hidden = true;
    return;
  }
  const i = ap.infos, tmja = i.tmja_retenu;
  const badge = `<span class="badge ${i.badge}">${echapper(i.badge_libelle)}</span>`;
  const pl = `dont ${nombre(ap.taux_pl * 100, 1)} % de poids lourds`;
  const st = stationChoisie();
  let html;
  if (etat.trafic.mode === "station" && st) {
    const profil = phraseProfil(st.profil_horaire && st.profil_horaire !== "absent");
    html = `<div class="ch-encadre ch-fait">
      <p>Nous avons trouvé un comptage : <strong>${echapper(st.axe || st.nom)}, à ${nombre(st.distance_km, 1)} km</strong>,
        ${echapper(st.gestionnaire || st.source_nom)}${st.tmja_annee ? ", " + echapper(st.tmja_annee) : ""} ${badge}</p>
      <p class="grand">${nombre(tmja)} véhicules par jour</p>
      <p class="petit">${pl}. ${profil}${st.mention ? ` <span class="doux">Source : ${echapper(sourceEnClair(st.mention))}.</span>` : ""}</p></div>`;
    bouton.textContent = "Utiliser ce comptage →";
  } else if (etat.trafic.mode === "station") {
    // Comptage repris de l'adresse de la page, hors des quinze premiers proposés ici : il reste celui du lien.
    html = `<div class="ch-encadre ch-fait"><p>Comptage repris du lien : <strong>${echapper(i.point || etat.trafic.station)}</strong> ${badge}</p>
      <p class="grand">${nombre(tmja)} véhicules par jour</p><p class="petit">${pl}.</p></div>`;
    bouton.textContent = "Utiliser ce comptage →";
  } else if (etat.trafic.mode === "repli") {
    html = `<div class="ch-encadre ch-a-verifier"><p>Aucun comptage proche : nous estimons
      <strong>environ ${nombre(tmja)} véhicules par jour</strong> ${badge}</p>
      <p class="petit">${echapper(enClair(i.point) || "Valeur habituelle des routes de ce genre alentour")}.
      C'est une estimation : si vous connaissez mieux votre trafic, indiquez-le.</p></div>`;
    bouton.textContent = "Utiliser cette estimation →";
  } else {
    html = `<div class="ch-encadre ch-conseil"><p>Trafic indiqué par vous : <strong>${nombre(tmja)} véhicules par jour</strong> ${badge}</p>
      <p class="petit">${pl}.</p></div>`;
    bouton.textContent = "Utiliser ce trafic →";
  }
  for (const m of toutesEnClair(i.messages)) html += `<p class="petit doux">${echapper(m)}</p>`;
  zone.innerHTML = html;
  bouton.disabled = false;
  $("#bloc-mini").hidden = false;
  miniSeries = ap.double_sens ? ap.sens : [ap.sens[0]];
  dessinerMini();
  remplirGrille(ap.sens);
  versAdresse(2);
}

function listeStations() {
  const ul = $("#liste-stations");
  const st = (proposition && proposition.stations) || [];
  if (!st.length) { ul.innerHTML = '<li class="petit doux">Aucun comptage à moins de 15 km.</li>'; return; }
  ul.innerHTML = st.slice(0, 15).map((s) => `<li data-id="${echapper(s.id)}" class="${etat.trafic && s.id === etat.trafic.station ? "choisie" : ""}">
    <span><strong>${echapper(s.axe || s.nom)}</strong> — ${nombre(s.tmja)} véhicules par jour${s.tmja_annee ? " (" + echapper(s.tmja_annee) + ")" : ""}, à ${nombre(s.distance_km, 1)} km
      <span class="badge ${s.badge}">${s.badge !== "ici" ? "Mesuré à proximité" : s.distance_km > 0.5 ? "Mesuré sur la même route" : "Mesuré ici"}</span><br>
      <span class="petit doux">${echapper(s.pertinence.map(raisonEnClair).join(", "))} · ${echapper(s.gestionnaire || s.source_nom)}</span></span>
    <button type="button" class="ch-b2" data-choisir="${echapper(s.id)}">Choisir</button></li>`).join("");
}

let carteStations = null;
function montrerCarteStations() {
  const st = (proposition && proposition.stations) || [];
  if (!carteStations) {
    carteStations = L.map("carte-stations");
    L.tileLayer("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}", {
      maxZoom: 19, attribution: "Plan IGN — Géoplateforme" }).addTo(carteStations);
  }
  carteStations.eachLayer((l) => { if (!(l instanceof L.TileLayer)) carteStations.removeLayer(l); });
  const pts = [[etat.lieu.lat, etat.lieu.lon]];
  L.marker(pts[0], { icon: ICONE(), title: "Lieu des travaux" }).addTo(carteStations);
  st.slice(0, 15).forEach((s) => {
    pts.push([s.latitude, s.longitude]);
    L.circleMarker([s.latitude, s.longitude], { radius: 7, color: "#fff", weight: 2, fillColor: s.id === (etat.trafic || {}).station ? "var(--ch-nuit)" : "var(--ch-ciel-600)", fillOpacity: 1 })
      .bindTooltip(`${echapper(s.axe || s.nom)} : ${nombre(s.tmja)} véhicules par jour`).on("click", () => choisirStation(s.id)).addTo(carteStations);
  });
  setTimeout(() => { carteStations.invalidateSize(); carteStations.fitBounds(pts, { padding: [25, 25], maxZoom: 14 }); }, 50);
}

function choisirStation(id) {
  etat.trafic = { mode: "station", station: id };
  listeStations();
  if (carteStations) montrerCarteStations();
  majTrafic();
  $("#proposition").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function remplirGrille(sens) {
  const t = $("#grille");
  const h = [...Array(24).keys()];
  t.innerHTML = `<tr><th></th>${h.map((x) => `<th>${x} h</th>`).join("")}</tr>` + [0, 1].map((i) =>
    `<tr><th>Sens ${i + 1}</th>${h.map((x) => `<td><input class="ch-champ" type="number" min="0" max="6000" aria-label="Sens ${i + 1}, ${x} h" value="${Math.round((sens[i] || [])[x] || 0)}"></td>`).join("")}</tr>`).join("");
}

function initEtape2() {
  $("#b-utiliser").addEventListener("click", () => { if (etat.trafic) { ouvrir(3); majMesures(); } });
  $("#b-autres").addEventListener("click", (e) => {
    const z = $("#autres"); const ouvert = z.classList.toggle("cache") === false;
    e.currentTarget.setAttribute("aria-expanded", String(ouvert));
    if (ouvert) montrerCarteStations();
  });
  $("#b-connais").addEventListener("click", (e) => {
    const ouvert = $("#saisie-trafic").classList.toggle("cache") === false;
    e.currentTarget.setAttribute("aria-expanded", String(ouvert));
    if (ouvert) $("#tmja").focus();
  });
  $("#liste-stations").addEventListener("click", (e) => { const b = e.target.closest("[data-choisir]"); if (b) choisirStation(b.dataset.choisir); });
  $("#b-tmja").addEventListener("click", () => {
    const v = +$("#tmja").value;
    if (!(v > 0)) { $("#tmja").focus(); return; }
    etat.trafic = { mode: "tmja", tmja: v };
    listeStations(); majTrafic();
  });
  $("#b-grille").addEventListener("click", () => {
    const lignes = [...$("#grille").querySelectorAll("tr")].slice(1).map((tr) => [...tr.querySelectorAll("input")].map((i) => Math.max(0, Math.round(+i.value || 0))));
    etat.trafic = { mode: "grille", grille: lignes };
    listeStations(); majTrafic();
  });
  $("#type-jour").addEventListener("change", (e) => { etat.reglagesTrafic.type_jour = e.target.value; majTrafic(); });
  $("#part-sens1").addEventListener("change", (e) => { etat.reglagesTrafic.part_sens1 = Math.min(1, Math.max(0, (+e.target.value || 50) / 100)); majTrafic(); });
  $("#pl").addEventListener("change", (e) => { const v = e.target.value.trim(); etat.reglagesTrafic.pl = v === "" ? null : Math.min(0.6, Math.max(0, +v / 100)); majTrafic(); });
}

// ── Étape 3 : travaux ───────────────────────────────────────────────────
// Mesures selon la voie (comme scenario.mesures_possibles d'origine) : une voie par sens → alternat (feux, agents),
// rétrécissement, déviation ; plusieurs voies par sens → voie fermée, rétrécissement, déviation ; réseau structurant
// → en plus le basculement et la coupure avec sortie par bretelle.
function mesuresPermises() {
  const v = VOIES[etat.voie.type];
  if (v.une_voie) return ["feux", "k10", "retrecie", "deviation"];
  if (v.structurant) return ["neutralisation", "retrecie", "basculement", "bretelle", "deviation"];
  return ["neutralisation", "retrecie", "deviation"];
}
const cleMesure = () => etat.mesure.type;

function majMesures() {
  const permises = mesuresPermises();
  if (!permises.includes(etat.mesure.type)) etat.mesure.type = permises[0];
  $("#choix-mesure").innerHTML = permises.map((k) => {
    const m = MESURES[k];
    return `<label class="ch-choix"><input type="radio" name="mesure" value="${k}" ${k === cleMesure() ? "checked" : ""}><span class="corps">
      <svg class="picto" viewBox="0 0 40 40" aria-hidden="true">${m.picto}</svg>
      <span><span class="titre">${m.titre}</span><span class="detail">${m.detail}</span></span></span></label>`;
  }).join("");
  $$("input[name=mesure]").forEach((r) => r.addEventListener("change", () => {
    etat.mesure.type = r.value;
    mesureChoisie = true;
    if (["basculement", "bretelle"].includes(r.value) && etat.mesure.sens === "les_deux") etat.mesure.sens = "sens1";
    majParametres();
  }));
  // Champs
  const m = etat.mesure;
  $("#debut").value = m.debut; $("#fin").value = m.fin;
  $("#longueur").value = m.longueur_m; $("#longueur-val").textContent = m.longueur_m + " m";
  $("#largeur").value = m.largeur; $("#mode-feux").value = m.feux; $("#vert1").value = m.vert1; $("#vert2").value = m.vert2;
  $("#sens-mesure").value = m.sens; $("#directe-km").value = m.directe_km; $("#deviation-km").value = m.deviation_km;
  $("#vitesse-dev").value = m.vitesse_dev; $("#part-deviee").value = m.part_deviee; $("#capacite-critique").value = m.capacite_critique;
  $("#trafic-dev").value = m.trafic_dev;
  $("#voies-basculement").value = m.voies_basculement; $("#voies-bretelle").value = m.voies_bretelle;
  $("#capacite-bretelle").value = m.capacite_bretelle; $("#intersection-saturee").checked = !!m.intersection_saturee;
  majParametres();
  majRaccourcis();
  versAdresse(3);
}

function majParametres() {
  const k = cleMesure(), t = etat.mesure.type;
  $("#param-alternat").classList.toggle("cache", t !== "feux" && t !== "k10");
  $("#param-retrecie").classList.toggle("cache", t !== "retrecie");
  $("#aide-neutralisation").hidden = true;
  const s = ["neutralisation", "basculement", "bretelle"].includes(t);
  $("#param-structurant").classList.toggle("cache", !s);
  if (s) {
    const voies = etat.voie.voies_par_sens || VOIES[etat.voie.type].voies || 2;
    const vn = $("#voies-neutralisees");
    vn.innerHTML = [...Array(voies - 1).keys()].map((i) => `<option value="${i + 1}">${i + 1} sur ${voies}</option>`).join("");
    etat.mesure.voies_neutralisees = Math.min(etat.mesure.voies_neutralisees, voies - 1);
    vn.value = etat.mesure.voies_neutralisees;
    const sc_ = $("#sens-chantier");
    sc_.innerHTML = '<option value="sens1">Sens 1</option><option value="sens2">Sens 2</option>' + (t === "neutralisation" ? '<option value="les_deux">Les deux sens</option>' : "");
    if (t !== "neutralisation" && etat.mesure.sens === "les_deux") etat.mesure.sens = "sens1";
    sc_.value = etat.mesure.sens;
    $("#l-sens-chantier").hidden = etat.voie.sens_unique;
    $("#l-voies-neutralisees").hidden = t !== "neutralisation";
    $("#l-voies-basculement").hidden = t !== "basculement";
    for (const id of ["#l-voies-bretelle", "#l-capacite-bretelle", "#l-intersection"]) $(id).hidden = t !== "bretelle";
  }
  $("#param-deviation").classList.toggle("cache", t !== "deviation");
  majLongueurs();
  $("#reglages-feux").classList.toggle("cache", t !== "feux");
  $("#reglages-deviation").classList.toggle("cache", t !== "deviation");
  $("#reglages-sens").classList.toggle("cache", !(t === "retrecie" || t === "deviation"));
  $("#plus-mesure").classList.toggle("cache", t === "k10" || s);
  const fixes = etat.mesure.feux === "feux_fixes";
  $("#vert1").disabled = !fixes; $("#vert2").disabled = !fixes;
  versAdresse(3);
}

function majRaccourcis() {
  $$(".raccourcis button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.debut === etat.mesure.debut && b.dataset.fin === etat.mesure.fin)));
}

/** Une déviation plus courte que la route fermée : sans doute une longueur mal saisie. Le calcul la compte pour zéro minute. */
function majLongueurs() {
  $("#longueurs-a-verifier").hidden = !(etat.mesure.deviation_km < etat.mesure.directe_km);
}

function initEtape3() {
  const lier = (sel, cle, conv = (v) => v, apres) => $(sel).addEventListener("change", (e) => { etat.mesure[cle] = conv(e.target.value); if (apres) apres(); versAdresse(3); });
  $("#longueur").addEventListener("input", (e) => { etat.mesure.longueur_m = +e.target.value; $("#longueur-val").textContent = e.target.value + " m"; });
  $("#longueur").addEventListener("change", () => versAdresse(3));
  lier("#debut", "debut", (v) => v || "08:00", majRaccourcis);
  lier("#fin", "fin", (v) => v || "17:00", majRaccourcis);
  lier("#largeur", "largeur");
  lier("#mode-feux", "feux", (v) => v, majParametres);
  lier("#vert1", "vert1", Number); lier("#vert2", "vert2", Number);
  lier("#sens-mesure", "sens");
  lier("#directe-km", "directe_km", Number, majLongueurs); lier("#deviation-km", "deviation_km", Number, majLongueurs);
  lier("#vitesse-dev", "vitesse_dev", Number); lier("#part-deviee", "part_deviee", Number);
  lier("#capacite-critique", "capacite_critique", Number); lier("#trafic-dev", "trafic_dev");
  lier("#sens-chantier", "sens"); lier("#voies-neutralisees", "voies_neutralisees", Number);
  lier("#voies-basculement", "voies_basculement", Number); lier("#voies-bretelle", "voies_bretelle", Number);
  lier("#capacite-bretelle", "capacite_bretelle", Number);
  $("#intersection-saturee").addEventListener("change", (e) => { etat.mesure.intersection_saturee = e.target.checked; versAdresse(3); });
  $$(".raccourcis button").forEach((b) => b.addEventListener("click", () => {
    etat.mesure.debut = b.dataset.debut; etat.mesure.fin = b.dataset.fin;
    $("#debut").value = b.dataset.debut; $("#fin").value = b.dataset.fin;
    majRaccourcis(); versAdresse(3);
  }));
  $("#b-calculer").addEventListener("click", calculer);
  $("#b-relancer").addEventListener("click", calculer);
}

async function calculer() {
  const b = $("#b-calculer"), err = $("#erreurs-calcul");
  err.innerHTML = "";
  b.disabled = $("#b-relancer").disabled = true; b.textContent = "Calcul en cours…";
  try {
    await preparerMoteur();
    await chargerReleveAutour();
    // Les réglages sont notés au départ du calcul : c'est à eux que le résultat répond, même si l'usager en change entre-temps.
    const depart = { reglages: reglagesDe(etat), resume: resumeReglages(), reference: etat.reference };
    const r = await moteur.appeler("calculer", etatPourPython());
    if (!r.ok) {
      if (ecran === 4) aller(3);
      err.innerHTML = `<div class="ch-encadre ch-bloquant"><strong>Le calcul n'a pas pu se faire :</strong><ul class="limites">${r.erreurs.map((x) => `<li>${echapper(x)}</li>`).join("")}</ul></div>`;
      return;
    }
    dernier = { ...r, ...depart };
    ouvrir(4);
    afficherResultat();
  } catch (e) {
    if (!e.code) err.innerHTML = `<p class="ch-encadre ch-bloquant">Erreur du calcul : ${echapper(e.message)}</p>`;
  } finally {
    b.disabled = $("#b-relancer").disabled = false; b.textContent = "Calculer →";
  }
}
/** Lieu, travaux (avec leur longueur quand le calcul s'en sert) et heures : ce que porte le résultat affiché. */
function resumeReglages() {
  const m = etat.mesure, h = (x) => x.replace(/^0?(\d+):/, "$1 h ");
  return `${etat.lieu.adresse || "Lieu choisi"} — ${MESURES[cleMesure()].titre.toLowerCase()}${["feux", "k10"].includes(m.type) ? ` sur ${m.longueur_m} m` : ""}, de ${h(m.debut)} à ${h(m.fin)}`;
}

// ── Étape 4 : résultat ──────────────────────────────────────────────────
const hm = (min) => `${Math.floor(min / 60) % 24} h ${String(min % 60).padStart(2, "0")}`;
function duree(min) {
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${nombre(min, 0)} minute${Math.round(min) > 1 ? "s" : ""}`;
  const m = Math.round(min % 60);
  return m ? `${Math.floor(min / 60)} h ${String(m).padStart(2, "0")}` : `${Math.floor(min / 60)} h`;
}
function heures(vh) {
  if (vh < 1) return `${nombre(vh * 60, 0)} minutes`;
  return `${nombre(vh, vh < 10 ? 1 : 0)} heure${vh >= 2 ? "s" : ""}`;
}

let ongletGraph = "file";
function afficherResultat() {
  const { resultats: r, complements: c } = dernier;
  const v = c.verdict;
  $("#resume").textContent = `${dernier.resume} — trafic : ${c.trafic.badge_libelle.toLowerCase()}, ${nombre(c.trafic.tmja_retenu)} véhicules par jour.${c.trafic.mention ? " Source : " + sourceEnClair(c.trafic.mention) + "." : ""}`;
  $("#verdict").className = "verdict ch-encadre " + ({ vert: "ch-fait", orange: "ch-a-verifier", rouge: "ch-bloquant" }[v.couleur] || "");
  $("#verdict").innerHTML = `<div class="phrase">${echapper(v.phrase)}</div>
    ${v.a_verifier ? `<p><strong>${echapper(v.a_verifier)}</strong></p>` : ""}
    ${v.motifs.length ? `<p>${echapper(toutesEnClair(v.motifs).join(" ; "))}.</p>` : ""}`;

  // Trois chiffres : calculés une seule fois côté Python (site_infratrafic.trois_chiffres), les mêmes que dans le PDF.
  const ph = c.par_heure, ch = c.chiffres;
  $("#c-file").textContent = ch.file_m ? `${nombre(ch.file_m)} m` : "pas de file";
  $("#c-file-s").textContent = ch.file_m ? `environ ${nombre(ch.voitures)} voitures${ch.heure_file ? ", vers " + ch.heure_file.replace(/^0?(\d+):(\d\d)$/, "$1 h $2") : ""}` : "au plus quelques voitures";
  $("#c-attente").textContent = duree(ch.attente_min);
  $("#c-perdu").textContent = heures(ch.perdu_vh);

  dessinerGraph();

  // Frise des heures de début
  const f = r.fenetre;
  const frise = $("#frise");
  if (f && f.creneaux && f.creneaux.length) {
    const prevu = f.prevu ? f.prevu.debut : -1;
    const lib = { recommande: "gêne faible", limite: "gêne sensible", deconseille: "gêne forte" };
    frise.innerHTML = f.creneaux.map((x) => `<div role="listitem" class="${x.statut}${x.debut === prevu ? " prevu" : ""}" title="Début ${hm(x.debut)} : ${lib[x.statut]}${x.motifs.length ? " (" + toutesEnClair(x.motifs).join(", ") + ")" : ""}" aria-label="Début ${hm(x.debut)} : ${lib[x.statut]}"></div>`).join("");
    $("#conseil").textContent = conseilEnClair(f.creneaux, c.conseil, duree(f.duree_min));
    rendreMeilleursCreneaux(f);
    const reco = f.creneaux.find((x) => x.statut === "recommande");
    const b = $("#b-essayer");
    b.hidden = !reco || (f.prevu && f.prevu.statut === "recommande");
    if (reco) b.textContent = `Essayer ${hm(reco.debut)} – ${hm(reco.debut + f.duree_min)}`;
    b.onclick = () => {
      etat.mesure.debut = hm(reco.debut).replace(" h ", ":").padStart(5, "0");
      etat.mesure.fin = hm(reco.debut + f.duree_min).replace(" h ", ":").padStart(5, "0");
      majMesures(); calculer();
    };
  } else {
    frise.innerHTML = ""; $("#conseil").textContent = (f && f.sans_objet) || "";
    $("#meilleurs-creneaux").replaceChildren();
    $("#b-essayer").hidden = true;
  }

  // Limites, avertissements, hypothèses
  $("#limites").innerHTML = c.limites.map((x) => `<li>${echapper(x)}</li>`).join("");
  $("#avertissements").innerHTML = r.avertissements.length ? `<div class="ch-encadre ch-a-verifier"><ul class="limites">${toutesEnClair(r.avertissements).map((x) => `<li>${echapper(x)}</li>`).join("")}</ul></div>` : "";
  $("#hypotheses").innerHTML = r.hypotheses.map((x) => `<li>${echapper(x)}</li>`).join("");
  $("#reference").value = etat.reference;
  $("#etat-export").textContent = "";
  versAdresse(4);
}

// Passe mobile, lot 4 (I4) : au téléphone, les 3 meilleurs créneaux de la frise en liste (la frise reste au bureau).
// Mêmes créneaux et mêmes statuts que le moteur ; seul l'ordre d'affichage est choisi ici (affichage-mobile.mjs).
function rendreMeilleursCreneaux(f) {
  const zone = $("#meilleurs-creneaux");
  const prevu = f.prevu ? f.prevu.debut : null;
  const top = meilleursCreneaux(f.creneaux, prevu, 3);
  const ligne = (x, rang) => {
    const li = document.createElement("li");
    li.className = x.statut;
    const t = document.createElement("span");
    t.className = "creneau";
    t.textContent = `${rang ? rang + ". " : ""}${libelleCreneau(x.debut, f.duree_min)}${x.debut === prevu ? " (le vôtre)" : ""}`;
    const e = document.createElement("span");
    e.className = "statut";
    e.textContent = LIBELLES_STATUT[x.statut] || "";
    li.append(t, e);
    return li;
  };
  const ol = document.createElement("ol");
  top.forEach((x, i) => ol.appendChild(ligne(x, i + 1)));
  const titre = document.createElement("p");
  titre.className = "petit doux";
  titre.textContent = "Les 3 meilleures heures de début : la gêne la plus faible d'abord, puis la plus proche de votre horaire.";
  const enfants = [titre, ol];
  if (f.prevu && !top.some((x) => x.debut === prevu)) {
    const p = document.createElement("ul");
    p.className = "prevu";
    p.appendChild(ligne({ ...f.prevu, debut: prevu }, 0));
    p.firstChild.firstChild.textContent = `Votre horaire : ${heureMin(prevu)} → ${heureMin(f.prevu.fin)}`;
    enfants.push(p);
  }
  zone.replaceChildren(...enfants);
}

// Passe mobile, lot 4 (I2) : sous 1 024 px, le dessin prend la largeur affichée pour que les textes des axes fassent
// 12 px à l'écran ; au bureau, la taille d'origine (900 × 300, 600 × 150) est gardée.
const ETROIT = matchMedia("(max-width: 1023.98px)");
const tailleDe = (svg, base) => dimensionsGraphe(svg.getBoundingClientRect().width, base, ETROIT.matches);
let miniSeries = null;
function dessinerMini() {
  if (!miniSeries) return;
  const t = tailleDe($("#graph-trafic"), { largeur: 600, hauteur: 150, hauteurMin: 110 });
  barres($("#graph-trafic"), miniSeries, null, { largeur: t.largeur, hauteur: t.hauteur, pasHeures: t.pasHeures, tailleTexte: t.tailleTexte, compact: true, format: (v) => nombre(v) + " véhicules" });
}
let minuteurTaille = null;
window.addEventListener("resize", () => {
  clearTimeout(minuteurTaille);
  minuteurTaille = setTimeout(() => { if (ecran === 2 && !$("#bloc-mini").hidden) dessinerMini(); if (ecran === 4 && dernier) dessinerGraph(); }, 150);
});

function dessinerGraph() {
  const ph = dernier.complements.par_heure;
  const actives = [...Array(24).keys()].map((h) => ph.some((s) => s.heures[h].actif));
  const file = ongletGraph === "file";
  const t = tailleDe($("#graph"), { largeur: 900, hauteur: 300, hauteurMin: 220 });
  barres($("#graph"), ph.map((s) => s.heures.map((x) => file ? x.file_max_m : x.temps_perdu_vh)), actives,
    { unite: file ? "file la plus longue dans l'heure (m)" : "temps perdu dans l'heure (heures, tous usagers)",
      format: (v) => file ? `${nombre(v)} m` : `${nombre(v, 1)} h`, largeur: t.largeur, hauteur: t.hauteur, pasHeures: t.pasHeures, tailleTexte: t.tailleTexte });
  $("#legende-graph").innerHTML = ph.map((s, i) => `<span><i class="${i ? "sens2" : "sens1"}"></i>${echapper(s.libelle)}</span>`).join("")
    + '<span><i class="travaux"></i>Heures de travaux</span>';
  $("#o-file").setAttribute("aria-selected", String(file));
  $("#o-perdu").setAttribute("aria-selected", String(!file));
  $("#p-graph").setAttribute("aria-labelledby", file ? "o-file" : "o-perdu");
  $("#graph").setAttribute("aria-label", file ? "Longueur de file, heure par heure" : "Temps perdu, heure par heure");
}

function nomFichier(ext) {
  const base = (etat.lieu.commune || etat.lieu.adresse || "simulation").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `infratrafic-${base || "simulation"}.${ext}`;
}
function telecharger(contenu, type, nom) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exporter(bouton, action, type, ext, attente) {
  const info = $("#etat-export");
  enPreparation = bouton; bouton.disabled = true; info.textContent = attente;
  try {
    // La référence d'arrêté va dans le PDF : on recalcule si elle a changé depuis le calcul.
    if (etat.reference !== (dernier.reference || "")) {
      const r = await moteur.appeler("calculer", etatPourPython());
      if (r.ok) dernier = { ...r, reglages: dernier.reglages, resume: dernier.resume, reference: etat.reference };
    }
    let contenu = await moteur.appeler(action, { site: location.host });
    if (action === "csv") contenu = "﻿" + contenu;   // BOM : Excel lit les accents
    telecharger(contenu, type, nomFichier(ext));
    info.textContent = "Fichier téléchargé.";
  } catch (e) {
    info.textContent = e.code === "IT-EXPORT"
      ? "Votre réseau a bloqué la préparation du fichier. Essayez depuis un autre réseau, ou donnez ce code à votre service informatique : IT-EXPORT."
      : "Le fichier n'a pas pu être produit : " + e.message;
  } finally { enPreparation = null; majPerime(); }
}

function initEtape4() {
  $("#o-file").addEventListener("click", () => { ongletGraph = "file"; dessinerGraph(); });
  $("#o-perdu").addEventListener("click", () => { ongletGraph = "perdu"; dessinerGraph(); });
  $(".onglets").addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { ongletGraph = ongletGraph === "file" ? "perdu" : "file"; dessinerGraph(); $(ongletGraph === "file" ? "#o-file" : "#o-perdu").focus(); }
  });
  $("#reference").addEventListener("change", (e) => { etat.reference = e.target.value.trim(); versAdresse(4); });
  $("#b-pdf").addEventListener("click", (e) => exporter(e.currentTarget, "pdf", "application/pdf", "pdf", "Préparation du PDF… La première fois, c'est un peu plus long."));
  $("#b-xlsx").addEventListener("click", (e) => exporter(e.currentTarget, "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx", "Préparation du tableau Excel… La première fois, c'est un peu plus long."));
  $("#b-csv").addEventListener("click", (e) => exporter(e.currentTarget, "csv", "text/csv;charset=utf-8", "csv", "Préparation du tableau…"));
  $("#b-lien").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(location.href); e.currentTarget.textContent = "Lien copié"; }
    catch { prompt("Copiez ce lien :", location.href); }
  });
  $("#b-nouvelle").addEventListener("click", () => { location.href = location.pathname; });
}

// ── Accès ───────────────────────────────────────────────────────────────
function ouvrirParcours() {
  $("#parcours").classList.remove("cache");
  $("#s-acces").classList.add("cache");
  if (carte) setTimeout(() => carte.invalidateSize(), 50);
}

async function verifierAcces() {
  // Barrière d'usage, pas une protection (voir js/acces.mjs) : le parcours reste masqué tant que l'accès n'est pas
  // établi ; il s'ouvre pour un inscrit, et pour tous tant que le serveur n'est pas réglé (bêta ouverte).
  const parcours = $("#parcours");
  parcours.classList.add("cache");
  $("#bandeau-acces").innerHTML = "";
  const jeton = acces.jetonDeConfirmation();
  const a = await acces.etatAcces();
  estDemo = a.mode === "demonstration";
  window.InfraCarto?.gratuit($(".ch-bandeau"), acces.conditionGratuit(a.mode));
  if (a.mode === "ouverte") {
    ouvrirParcours();
    acces.bandeauBeta($("#bandeau-acces"));
    if (jeton) history.replaceState(null, "", location.pathname + location.search); // lien d'une demande d'accès, devenu inutile
    return;
  }
  if (estDemo) {
    ouvrirParcours();
    acces.bandeauDemonstration($("#bandeau-acces"), () => {
      acces.afficherBarriere($("#s-acces"), $("#acces-contenu"), true);
      $("#s-acces").scrollIntoView({ behavior: "smooth" });
    });
    if (jeton) { $("#acces-contenu").innerHTML = ""; acces.afficherConfirmation($("#s-acces"), $("#acces-contenu"), jeton, true); }
    return;
  }
  if (a.mode === "reel" && a.acces === "inscrit") { ouvrirParcours(); return; }
  // Non inscrit, suspendu ou serveur injoignable : la barrière, même avec un lien de confirmation dans l'adresse.
  acces.afficherBarriere($("#s-acces"), $("#acces-contenu"), false, a.acces === "suspendu",
    a.mode === "erreur" ? () => verifierAcces() : null, a.beta || null);
  if (jeton && a.mode === "reel") acces.afficherConfirmation($("#s-acces"), $("#acces-contenu"), jeton, false);
}

// ── Démarrage ───────────────────────────────────────────────────────────
async function demarrer() {
  initEtape1(); initEtape2(); initEtape3(); initEtape4();
  verifierAcces();
  preparerMoteur().catch(() => {});          // le moteur se télécharge pendant l'étape 1
  chargerIndex(BASE).then((i) => bandeauDonnees(i.exemple)).catch(() => {});
  const cible = depuisAdresse();
  majVoie();
  if (!etat.lieu) { aller(1); centrerSurLaCommune(); return; }
  // Simulation rouverte depuis son adresse.
  choisirVoie(etat.voie.type);
  $("#sens-unique").checked = etat.voie.sens_unique;
  $("#adresse").value = etat.lieu.adresse;
  repere = L.marker([etat.lieu.lat, etat.lieu.lon], { draggable: true, icon: ICONE(), title: "Lieu des travaux" }).addTo(carte);
  repere.on("dragend", () => { const p = repere.getLatLng(); poserRepere(p.lat, p.lng, null); });
  carte.setView([etat.lieu.lat, etat.lieu.lon], 16);
  majLieu("");
  $("#b-ici").disabled = false; $("#aide-ici").textContent = "";
  $("#type-jour").value = etat.reglagesTrafic.type_jour;
  $("#part-sens1").value = Math.round(etat.reglagesTrafic.part_sens1 * 100);
  if (etat.reglagesTrafic.pl !== null) $("#pl").value = Math.round(etat.reglagesTrafic.pl * 1000) / 10;
  if (etat.trafic && etat.trafic.mode === "tmja") $("#tmja").value = etat.trafic.tmja;
  if (cible >= 2) { ecranMax = 2; aller(2); await entrerEtape2(); }
  else aller(1);
  if (cible >= 3 && etat.trafic) { ecranMax = 3; aller(3); majMesures(); }
  if (cible >= 4 && etat.trafic) await calculer();
}

demarrer();
