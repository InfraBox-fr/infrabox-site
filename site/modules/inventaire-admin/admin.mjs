// Page des fondateurs (23/12/2026) : inviter, traiter les demandes, voir et retirer les inscrits.
// Serveur : netlify/functions/inventaire-admin.mts, qui contrôle la clé à chaque appel.
// La clé est tapée dans la page et gardée dans une variable de ce module seulement : ni adresse, ni stockage du navigateur,
// ni cookie. Tout texte venu d'une demande est posé par textContent, jamais comme du HTML.
import { blocLien, bouton, date, element } from "./lien.mjs";

const API = "/api/inventaire/admin";
const $ = (s) => document.querySelector(s);
let cle = "", ouvertes = [];

const MESSAGES = {
  non_autorise: "Clé refusée.",
  trop_de_demandes: "Trop de clés fausses depuis ce poste : attendez 15 minutes, puis réessayez.",
  introuvable: "Cette ligne n'existe plus (déjà traitée ou effacée). La liste est à jour.",
  adresse_invalide: "Cette adresse électronique n'est pas valide.",
  commune_pas_ouverte: "Ce territoire n'est pas ouvert à l'inscription (variable INFRABOX_COMMUNES_OUVERTES).",
  perimetres_requis: "Indiquez le territoire à donner.",
  service_en_preparation: "Le service ne répond pas : une variable manque dans Netlify, ou une panne passagère. Réessayez, puis vérifiez les variables.",
  annuaire_non_lance: "La lecture de l'Annuaire n'a pas pu être lancée. Réessayez plus tard.",
};
const expliquer = (r) => MESSAGES[r.erreur] || "Le service n'a pas pu répondre. Rien n'a été modifié ; réessayez.";

function dire(cible, texte, classe) {
  const p = element("p", texte, "alerte " + classe);
  $(cible).replaceChildren(p);
}

/** Appel protégé par la clé : la réponse JSON, avec `ok`. */
async function appeler(corps) {
  try {
    const r = await fetch(API, {
      method: corps ? "POST" : "GET", credentials: "omit", cache: "no-store",
      headers: { authorization: "Bearer " + cle, accept: "application/json", ...(corps ? { "content-type": "application/json" } : {}) },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
    });
    return { ...(await r.json()), ok: r.ok };
  } catch { return { ok: false }; }
}
const initiales = () => $("#initiales").value.trim();

/** Choix du territoire : cases des communes ouvertes, ou codes INSEE si l'inscription est ouverte partout. */
function champPerimetres(proposes) {
  const f = element("fieldset");
  f.append(element("legend", "Territoire donné"));
  if (!ouvertes) {
    const i = element("input"); i.type = "text"; i.placeholder = "84089, 13001"; i.setAttribute("aria-label", "Codes INSEE des communes, séparés par des virgules");
    i.value = proposes.filter((c) => c.startsWith("commune:")).map((c) => c.slice(8)).join(", ");
    f.append(element("p", "Codes INSEE des communes, séparés par des virgules (vide : InfraTrafic seul).", "petit"), i);
    return { f, lire: () => i.value.split(/[\s,;]+/).filter(Boolean).map((c) => "commune:" + c.toUpperCase()) };
  }
  const cases = ouvertes.map((c) => {
    const l = element("label", undefined, "case"), i = element("input");
    i.type = "checkbox"; i.value = "commune:" + c.insee; i.checked = proposes.includes(i.value);
    l.append(i, element("span", `${c.nom} : inventaire et InfraTrafic`)); f.append(l);
    return i;
  });
  f.append(element("p", "Sans aucune case : InfraTrafic seul.", "petit doux"));
  return { f, lire: () => cases.filter((i) => i.checked).map((i) => i.value) };
}

function remplir(id, lignes, vide) {
  $("#" + id).replaceChildren(...(lignes.length ? lignes : [element("li", vide, "petit doux")]));
  $("#n-" + id).textContent = String(lignes.length);
}

function carte(adresse, details) {
  const li = element("li", undefined, "demande");
  li.append(element("p", adresse, "adresse"), ...details.filter(Boolean).map((t) => element("p", t, "petit")));
  return li;
}
/** Boutons d'une ligne ; pendant l'appel, ils sont inactifs. `faire` rend la réponse du serveur. */
function boutonsDe(li, liste) {
  const zone = element("div", undefined, "boutons"), retour = element("div");
  retour.setAttribute("aria-live", "polite");
  for (const [texte, classe, question, corps, apres] of liste) {
    zone.append(bouton(texte, classe, async () => {
      if (question && !confirm(question)) return;
      const tous = zone.querySelectorAll("button");
      tous.forEach((b) => { b.disabled = true; });
      const r = await appeler(corps());
      if (!r.ok) {
        retour.replaceChildren(element("p", expliquer(r), "alerte rouge"));
        tous.forEach((b) => { b.disabled = false; });
        return;
      }
      zone.remove();
      retour.replaceChildren(r.statut === "lien_a_copier" ? blocLien(r) : element("p", apres, "alerte verte"));
      if (r.statut !== "lien_a_copier") charger(true); // un lien à copier reste à l'écran jusqu'à la prochaine ouverture
    }));
  }
  li.append(zone, retour);
  return li;
}

function ligneDemande(v) {
  const d = v.declaration;
  const li = carte(v.adresse, [`Demandée le ${date(v.demande_le)}`,
    v.lien_a_envoyer ? "Adresse reconnue par l'Annuaire de l'administration : il reste à lui envoyer son lien." : "Adresse absente de l'Annuaire : vérifiez que cette personne travaille bien pour la commune (appel au standard de la mairie, par exemple) avant de valider.",
    d && `Déclare : ${d.territoire}${d.fonction ? `, ${d.fonction}` : ""}`]);
  let lire = () => undefined;
  if (!v.lien_a_envoyer) { const c = champPerimetres(v.perimetres_a_verifier); li.append(c.f); lire = c.lire; }
  return boutonsDe(li, [
    [v.lien_a_envoyer ? "Créer son lien" : "J'ai vérifié : donner l'accès", "principal", null, () => ({ valider: v.id, perimetres: lire(), verifie_par: initiales() }), "Lien envoyé par mail."],
    ["Écarter (effacer)", "secondaire", `Écarter et effacer cette demande ? Aucun mail ne part.\n\n${v.adresse}`, () => ({ ecarter: v.id }), "Demande écartée et effacée."],
  ]);
}
const REGLES = { domaine: "domaine reconnu par l'Annuaire", adresse_exacte: "adresse reconnue par l'Annuaire", verification_manuelle: "vérifiée par l'équipe", extension: "extension accordée", reprise: "reprise" };
function ligneInscrit(i) {
  const droits = i.droits.map((d) => d.libelle + (d.statut === "actif" ? "" : ` (${d.statut})`)).join(", ") || "InfraTrafic seul";
  return boutonsDe(carte(i.adresse, [`Inscrit·e le ${date(i.inscrit_le)} · ${REGLES[i.preuve?.regle] || "origine inconnue"}${i.preuve?.verifie_par ? ` (${i.preuve.verifie_par})` : ""}`,
    `Accès : ${droits} · ${i.communes ? "a téléchargé l'inventaire" : "n'a rien téléchargé"} · informations commerciales : ${i.prospection_refusee ? "refusées" : "acceptées"}`]), [
    ["Retirer l'accès", "secondaire", `Retirer cette inscription et effacer son historique ?\n\n${i.adresse}`, () => ({ revoquer: i.id }), "Inscription retirée."]]);
}
const ligneInvitation = (i) => boutonsDe(carte(i.adresse, [`Créé le ${date(i.cree_le)} · valable jusqu'au ${date(i.exp)}`]), [
  ["Annuler ce lien", "secondaire", `Annuler le lien de cette personne ? Il ne marchera plus.\n\n${i.adresse}`, () => ({ annuler_invitation: i.id }), "Lien annulé."]]);
function ligneExtension(e) {
  const li = carte(e.territoire, [`Demandée le ${date(e.demande_le)} · motif : ${e.motif}`, e.precision]);
  const c = champPerimetres(e.produit ? [e.produit] : []); li.append(c.f);
  return boutonsDe(li, [["Accorder", "principal", null, () => ({ accorder_extension: e.id, perimetres: c.lire(), verifie_par: initiales() }), "Extension accordée."],
    ["Refuser", "secondaire", "Refuser cette extension ?", () => ({ refuser_extension: e.id }), "Extension refusée."]]);
}

let invitation = null;
async function charger(discret) {
  if (!discret) dire("#etat", "Lecture…", "bleue");
  const r = await appeler();
  if (!r.ok || !Array.isArray(r.inscrits)) {
    dire("#etat", expliquer(r), "rouge");
    if (r.erreur === "non_autorise" || !discret) $("#contenu").hidden = true;
    return;
  }
  const s = r.reglages;
  ouvertes = s.communes_ouvertes;
  dire("#etat", r.a_verifier.length ? `${r.a_verifier.length} demande(s) à traiter.` : "Aucune demande à traiter.", "verte");
  if (!invitation || !discret) { invitation = champPerimetres((ouvertes || []).map((c) => "commune:" + c.insee)); $("#invite-perimetres").replaceChildren(invitation.f); }
  remplir("demandes", r.a_verifier.map(ligneDemande), "Aucune.");
  remplir("invitations", r.invitations.map(ligneInvitation), "Aucun.");
  remplir("inscrits", r.inscrits.map(ligneInscrit), "Personne pour l'instant.");
  remplir("extensions", r.extensions.map(ligneExtension), "Aucune.");
  $("#s-extensions").hidden = !r.extensions.length;
  $("#reglages").replaceChildren(...[
    `Inscription ouverte à : ${ouvertes ? ouvertes.map((c) => `${c.nom} (${c.insee})`).join(", ") : "toutes les communes"}.`,
    s.mails ? "Mails automatiques : en service." : "Mails automatiques : aucun prestataire réglé. Les liens se copient ici et s'envoient depuis votre messagerie.",
    s.annuaire ? `Annuaire de l'administration : lu le ${date(s.annuaire.lu_le)} (${s.annuaire.domaines.toLocaleString("fr-FR")} domaines).` : "Annuaire de l'administration : pas encore lu en entier. Les adresses de la mairie sont déjà reconnues grâce à la liste livrée avec le site.",
  ].map((t) => element("li", t)));
  for (const n of s.cles_courtes) $("#reglages").append(element("li", `À corriger dans Netlify : ${n} est trop courte (au moins 32 caractères au hasard).`, "alerte orange"));
  $("#contenu").hidden = false;
}

$("#f-cle").addEventListener("submit", (e) => {
  e.preventDefault();
  cle = $("#cle").value.trim();
  $("#cle").value = "";
  $("#invite-retour").replaceChildren();
  charger();
});
$("#f-inviter").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = e.target.querySelector("button");
  b.disabled = true;
  const r = await appeler({ inviter: $("#invite").value.trim(), perimetres: invitation.lire(), verifie_par: initiales() });
  b.disabled = false;
  if (r.statut !== "lien_a_copier") { dire("#invite-retour", expliquer(r), "rouge"); return; }
  $("#invite").value = "";
  $("#invite-retour").replaceChildren(blocLien(r));
  charger(true);
});
$("#b-annuaire").addEventListener("click", async () => {
  const r = await appeler({ rafraichir_annuaire: true });
  dire("#annuaire-retour", r.ok ? "Lecture lancée : elle prend une à deux minutes. Rouvrez cette page ensuite pour voir la date." : expliquer(r), r.ok ? "verte" : "rouge");
});
