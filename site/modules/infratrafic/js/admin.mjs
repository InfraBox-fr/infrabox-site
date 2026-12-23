// Page des fondateurs : liste des demandes d'accès à InfraTrafic, et décision (accorder ou écarter).
// La clé d'administration est tapée dans la page et gardée dans une variable de ce module seulement (ni adresse,
// ni stockage du navigateur). Tout texte venu d'une demande est posé par textContent, jamais comme du HTML.
// Sans prestataire de mails (23/12/2026), « Accorder » rend un lien à copier et à envoyer depuis sa messagerie.
import { blocLien, element } from "../../inventaire-admin/lien.mjs";

const API = "/api/inventaire/infratrafic";
const $ = (s) => document.querySelector(s);
let cle = "";

const MESSAGES = {
  401: "Clé refusée.",
  404: "Cette demande n'existe plus (déjà traitée ou effacée).",
  409: "Cette demande a déjà été décidée.",
  429: "Trop de clés fausses depuis ce poste : attendez 15 minutes, puis réessayez.",
  502: "Le courriel n'a pas pu partir : la demande reste à examiner, réessayez plus tard.",
  503: "Le service n'est pas encore ouvert.",
};

function etat(texte, classe = "bleue") {
  const p = document.createElement("p");
  p.className = "alerte " + classe;
  p.textContent = texte;
  $("#etat").replaceChildren(p);
}

async function appeler(options = {}) {
  const r = await fetch(options.method === "POST" ? API : API + "?liste=1", {
    ...options, credentials: "omit", cache: "no-store",
    headers: { authorization: "Bearer " + cle, accept: "application/json", ...(options.body ? { "content-type": "application/json" } : {}) },
  });
  const j = await r.json().catch(() => ({}));
  return { ...j, statut: r.status, resultat: j.statut };
}

const date = (iso) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });

async function charger() {
  etat("Lecture des demandes…");
  let r;
  try { r = await appeler(); } catch { etat("Le service ne répond pas.", "rouge"); return; }
  if (r.statut !== 200 || !Array.isArray(r.a_examiner)) {
    if (r.mode === "ouverte") etat("Bêta ouverte : le service n'est pas réglé, InfraTrafic est ouvert à tous et aucune demande n'est reçue.", "orange");
    else etat(MESSAGES[r.statut] || "Lecture impossible.", "rouge");
    $("#s-liste").hidden = true;
    return;
  }
  etat(r.a_examiner.length ? `${r.a_examiner.length} demande(s) à examiner.` : "Aucune demande à examiner.", "verte");
  const ul = $("#liste");
  ul.replaceChildren(...r.a_examiner.map(ligne));
  $("#s-liste").hidden = false;
}

function ligne(d) {
  const li = element("li", undefined, "demande");
  li.append(element("p", d.adresse, "adresse"));
  li.append(element("p", `Demandée le ${date(d.demande_le)}${d.confirmee_le ? `, confirmée le ${date(d.confirmee_le)}` : ""}`, "petit doux"));
  if (d.sans_mail) li.append(element("p", "Adresse non vérifiée : aucun mail de confirmation n'a pu lui être envoyé.", "petit"));
  li.append(element("blockquote", d.description, "description"));
  const boutons = element("div", undefined, "boutons");
  const accorder = element("button", "Accorder (lien d'inscription)", "bouton principal");
  const ecarter = element("button", "Écarter (effacer)", "bouton secondaire");
  for (const [b, action, question] of [[accorder, "accorder", "Donner un lien d'inscription InfraCarto à cette adresse ?"],
    [ecarter, "ecarter", "Écarter et effacer cette demande ? Aucun courriel ne part."]]) {
    b.type = "button";
    b.addEventListener("click", async () => {
      if (!confirm(question + "\n\n" + d.adresse)) return;
      accorder.disabled = ecarter.disabled = true;
      let r;
      try { r = await appeler({ method: "POST", body: JSON.stringify({ action, id: d.id, verifie_par: $("#initiales").value.trim() }) }); }
      catch { r = { statut: 0 }; }
      if (r.resultat === "lien_a_copier") { etat("Accès accordé : le lien est à envoyer.", "verte"); boutons.replaceWith(blocLien(r)); }
      else if (r.statut === 200) { etat(action === "accorder" ? `Lien d'inscription envoyé à ${d.adresse}.` : "Demande écartée.", "verte"); li.remove(); }
      else { etat(MESSAGES[r.statut] || "La décision n'a pas pu être enregistrée.", "rouge"); accorder.disabled = ecarter.disabled = false; }
    });
  }
  boutons.append(accorder, ecarter);
  li.append(boutons);
  return li;
}

$("#f-cle").addEventListener("submit", (e) => {
  e.preventDefault();
  cle = $("#cle").value;
  $("#cle").value = "";
  charger();
});
