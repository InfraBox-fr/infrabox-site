// Accès au module. Tant que le serveur n'est pas réglé (bêta ouverte, 23/12/2026) : l'outil s'ouvre directement, sans
// inscription ni adresse. Une fois le serveur réglé (décision du 11/12/2026) : réservé aux collectivités inscrites à InfraCarto ; toute autre adresse peut
// demander l'accès, examiné à la main, avec une description obligatoire. Serveur : netlify/functions/infratrafic-acces.mts.
//
// C'est une BARRIÈRE D'USAGE, PAS UNE PROTECTION : tout le module est public (pages, code Python, relevé des comptages)
// et le calcul tourne sur l'ordinateur de l'usager ; quelqu'un de déterminé peut toujours s'en servir sans compte. La
// barrière sert à savoir qui s'en sert et à orienter les non-collectivités vers une demande, rien de plus.
//
// Le module ne s'ouvre à tous que sur la réponse explicite du serveur {mode: "ouverte"}, ou sur une copie du site sans
// fonctions (404) dans un navigateur qui n'a jamais vu le vrai service. Toute autre issue (serveur injoignable, réponse
// illisible, erreur) garde la barrière, avec un bouton « Réessayer ». La DÉMONSTRATION de l'accès réservé (bandeau,
// rien n'est envoyé) ne se montre plus qu'avec ?demo=inscription dans l'adresse, et jamais quand le serveur est réglé.

const API = "/api/inventaire/infratrafic";
const CLE_VU = "infrabox_inventaire_reel"; // « vu » ou « inscrit » : même clé que site/index.html, aucune donnée personnelle
const lireVu = () => { try { return !!localStorage.getItem(CLE_VU); } catch { return false; } };
const noterVu = (vu) => { try { if (!vu) localStorage.removeItem(CLE_VU); else if (!lireVu()) localStorage.setItem(CLE_VU, '"vu"'); } catch { /* stockage refusé */ } };
/** ?demo=inscription, lu une fois : l'adresse de la page est ensuite réécrite par les étapes de la simulation. */
export const DEMO_DEMANDEE = new URLSearchParams(globalThis.location?.search ?? "").get("demo") === "inscription";
const echapper = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const MESSAGES = {
  adresse_invalide: "Cette adresse électronique n'est pas valide.",
  description_requise: "Décrivez votre structure ou votre situation en quelques phrases (30 caractères au moins).",
  trop_de_demandes: "Trop de demandes depuis ce poste ou pour cette adresse : réessayez demain.",
  lien_expire_ou_invalide: "Ce lien a expiré ou n'est pas valide. Refaites la demande.",
  service_non_regle: "Le service n'est pas encore ouvert.",
  commune_pas_ouverte: "L'inscription n'est pas encore ouverte à votre commune ou à votre structure. Nous n'avons gardé ni votre adresse ni votre demande.",
};

/** {mode: "ouverte"} (bêta ouverte), {mode: "demonstration"} (la même réponse, avec ?demo=inscription), {mode: "reel", acces: "inscrit" | "suspendu" |
 *  "non_inscrit"}, ou {mode: "erreur"} pour tout le reste. Pendant le bêta-test (23/12/2026), `beta` porte les noms des
 *  communes ouvertes à l'inscription. */
export async function etatAcces({ demo = DEMO_DEMANDEE, dejaVu = lireVu() } = {}) {
  const ouverte = () => { noterVu(false); return { mode: demo ? "demonstration" : "ouverte" }; };
  try {
    const r = await fetch(API, { credentials: "same-origin", headers: { accept: "application/json" } });
    if (!(r.headers.get("content-type") || "").includes("application/json")) return !dejaVu && (r.ok || r.status === 404) ? ouverte() : { mode: "erreur" };
    const j = await r.json();
    if (j && j.mode === "ouverte") return ouverte();
    if (j && ["inscrit", "suspendu", "non_inscrit"].includes(j.acces)) noterVu(true);
    if (j && ["inscrit", "suspendu", "non_inscrit"].includes(j.acces)) return { mode: "reel", acces: j.acces, ...(j.beta ? { beta: (j.communes_ouvertes || []).map((c) => c.nom) } : {}) };
    return { mode: "erreur" };
  } catch {
    return { mode: "erreur" };
  }
}

/** Ce qui suit « Gratuit » dans le bandeau de la page. Service muet, dans un navigateur qui n'a jamais vu l'inscription en
 *  service : rien, on ne sait pas si elle est demandée. */
export function conditionGratuit(mode, dejaVu = lireVu()) {
  if (mode === "ouverte" || mode === "demonstration") return "sans inscription";
  return mode === "reel" || dejaVu ? "avec votre mail professionnel" : "";
}

function formulaire(demo, beta) {
  if (beta) return `
  <p>InfraTrafic est en <strong>bêta-test</strong>, gratuit pour les agents de <strong>${echapper(beta.join(", "))}</strong> inscrits à InfraCarto
    (la même inscription que l'« Inventaire de ma commune », avec votre adresse électronique de travail).</p>
  <div class="ch-boutons"><a class="ch-b1" href="../../#mon-acces">M'inscrire gratuitement</a></div>
  <p class="petit doux">Déjà inscrit·e sur un autre poste ? Redonnez votre adresse : vous recevrez un nouveau lien. Vous avez reçu un
    lien d'accès ? Ouvrez-le, confirmez, puis revenez sur cette page.</p>
  <p class="petit">L'inscription n'est pas encore ouverte aux autres communes ni aux autres structures (bureaux d'études, entreprises…).
    Les données publiques et les outils de rédaction du site restent libres pour tous.</p>`;
  return `
  <p>InfraTrafic est gratuit pour les <strong>collectivités inscrites à InfraCarto</strong> (la même inscription que
    l'« Inventaire de ma commune », avec l'adresse électronique de la mairie ou du service).</p>
  <div class="ch-boutons"><a class="ch-b1" href="../../#mon-acces">M'inscrire gratuitement</a>
    <span class="petit doux">Déjà inscrit sur un autre poste ? L'inscription se confirme par un lien envoyé par courriel.</span></div>
  <h3>Vous n'êtes pas une collectivité ?</h3>
  <p class="petit">Bureau d'études, entreprise de travaux, association, particulier… Demandez l'accès : notre équipe examine
    chaque demande à la main.</p>
  <form id="f-demande" novalidate>
    <label for="d-adresse">Votre adresse électronique</label>
    <input id="d-adresse" class="ch-champ" type="email" autocomplete="email" required>
    <label for="d-description">Qui êtes-vous, et pour quels travaux ? <span class="petit doux">(obligatoire)</span></label>
    <textarea id="d-description" class="ch-champ" minlength="30" maxlength="2000" required placeholder="Ex. : bureau d'études de voirie, nous préparons les arrêtés de circulation de plusieurs communes du département…"></textarea>
    <div class="cache-visuel" aria-hidden="true"><label>Ne pas remplir <input id="d-piege" tabindex="-1" autocomplete="off"></label></div>
    <div class="ch-boutons"><button type="submit" class="ch-b2">Demander l'accès</button></div>
    <p class="petit doux">Votre adresse et votre description ne servent qu'à examiner la demande ; une demande non confirmée
      est effacée au bout de 7 jours.${demo ? " <strong>Démonstration : rien n'est envoyé.</strong>" : ""}</p>
    <div id="d-retour" aria-live="polite"></div>
  </form>`;
}

async function envoyer(corps) {
  const r = await fetch(API, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const j = await r.json().catch(() => ({}));
  return { statut: r.status, ...j };
}

function brancherFormulaire(racine, demo) {
  const f = racine.querySelector("#f-demande");
  if (!f) return;
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const retour = racine.querySelector("#d-retour");
    const adresse = racine.querySelector("#d-adresse").value.trim();
    const description = racine.querySelector("#d-description").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(adresse)) { retour.innerHTML = `<p class="ch-encadre ch-bloquant">${MESSAGES.adresse_invalide}</p>`; return; }
    if (description.length < 30) { retour.innerHTML = `<p class="ch-encadre ch-bloquant">${MESSAGES.description_requise}</p>`; return; }
    if (demo) {
      retour.innerHTML = `<p class="ch-encadre ch-conseil">Démonstration : en service, un lien de confirmation partirait à cette adresse,
        puis la demande serait examinée à la main. Rien n'a été envoyé ni gardé.</p>`;
      return;
    }
    const r = await envoyer({ action: "demander", adresse, description, piege: racine.querySelector("#d-piege").value }).catch(() => ({}));
    if (r.statut === "inscription_envoyee") {
      retour.innerHTML = `<p class="ch-encadre ch-fait">Votre adresse est celle d'un service public : un lien d'inscription
        InfraCarto vient de partir. Ouvrez-le, confirmez, puis revenez sur cette page.</p>`;
    } else if (r.statut === "lien_par_equipe") {
      retour.innerHTML = `<p class="ch-encadre ch-fait">Votre adresse est celle d'un service public : notre équipe vous envoie votre lien
        d'inscription à ${echapper(adresse)}, sous 24 heures (jours ouvrés). Aucun courriel automatique n'est parti.</p>`;
    } else if (r.statut === "a_examiner_sans_mail") {
      retour.innerHTML = `<p class="ch-encadre ch-fait">Votre demande est enregistrée : notre équipe l'examine à la main et vous écrit à
        ${echapper(adresse)}. Aucun courriel automatique n'est parti.</p>`;
    } else if (r.statut === "lien_envoye") {
      retour.innerHTML = `<p class="ch-encadre ch-fait">Un lien de confirmation vient de partir à ${echapper(adresse)}. Ouvrez-le
        sous 24 heures : votre demande sera ensuite examinée à la main.</p>`;
    } else {
      retour.innerHTML = `<p class="ch-encadre ch-bloquant">${MESSAGES[r.erreur] || "La demande n'a pas pu partir. Réessayez plus tard."}</p>`;
    }
  });
}

/** Lien du courriel : #confirmer-demande=<jeton>. La confirmation se fait par un bouton (les robots de messagerie ouvrent les liens). */
export function jetonDeConfirmation() {
  const m = location.hash.match(/^#confirmer-demande=([A-Za-z0-9._%-]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function afficherConfirmation(section, contenu, jeton, demo) {
  section.classList.remove("cache");
  const bloc = document.createElement("div");
  bloc.innerHTML = `<p>Confirmez votre demande d'accès à InfraTrafic : elle sera ensuite examinée à la main.</p>
    <div class="ch-boutons"><button type="button" class="ch-b1" id="b-confirmer">Confirmer ma demande</button></div>
    <div id="c-retour" aria-live="polite"></div><hr>`;
  contenu.prepend(bloc);
  bloc.querySelector("#b-confirmer").addEventListener("click", async () => {
    const retour = bloc.querySelector("#c-retour");
    if (demo) { retour.innerHTML = `<p class="ch-encadre ch-conseil">Démonstration : rien n'est envoyé.</p>`; return; }
    const r = await envoyer({ action: "confirmer", jeton }).catch(() => ({}));
    retour.innerHTML = r.statut === "a_examiner"
      ? `<p class="ch-encadre ch-fait">Merci : votre demande est confirmée. Nous l'examinons et vous écrivons.</p>`
      : `<p class="ch-encadre ch-bloquant">${MESSAGES[r.erreur] || "La confirmation a échoué. Réessayez plus tard."}</p>`;
    history.replaceState(null, "", location.pathname + location.search);
  });
}

let titreReserve = null; // le titre écrit dans la page, rendu après une panne
/** Écran « réservé » : remplace le parcours (non inscrit, suspendu, ou serveur injoignable), ou s'affiche à la
 *  demande en démonstration. Avec `surReessayer`, le serveur n'a pas répondu : message et bouton « Réessayer », seuls si
 *  ce navigateur n'a jamais vu l'inscription en service (on ne lui demande pas une adresse sans savoir si elle l'est). */
export function afficherBarriere(section, contenu, demo, suspendu = false, surReessayer = null, beta = null, dejaVu = lireVu()) {
  section.classList.remove("cache");
  const muet = surReessayer && !dejaVu;
  const titre = section.querySelector("h2");
  titreReserve ??= titre.textContent;
  titre.textContent = muet ? "InfraTrafic ne répond pas pour le moment" : titreReserve;
  contenu.innerHTML = (surReessayer ? `<div class="ch-encadre ch-a-verifier"><p>${muet ? "Le site ne répond pas : réessayez dans un instant."
    : `Le service d'accès ne répond pas pour le moment : impossible de vérifier votre inscription.`}</p><div class="ch-boutons"><button type="button" class="ch-b2"
    id="b-reessayer-acces">Réessayer</button></div></div>` : "")
    + (suspendu ? `<p class="ch-encadre ch-a-verifier">Votre accès InfraCarto est suspendu : votre adresse n'a pas été
    reconfirmée cette année. Ouvrez le lien de confirmation reçu par courriel (ou réinscrivez-vous ci-dessous) pour le retrouver.</p>` : "")
    + (muet ? "" : formulaire(demo, beta));
  brancherFormulaire(contenu, demo);
  if (surReessayer) contenu.querySelector("#b-reessayer-acces").addEventListener("click", surReessayer);
}

/** Bêta ouverte : une ligne, sans bouton. */
export function bandeauBeta(bandeau) {
  bandeau.innerHTML = `<p class="ch-encadre ch-conseil" role="note"><strong>Bêta-test :</strong> InfraTrafic est ouvert, sans inscription. Le calcul se fait dans votre navigateur.</p>`;
}

export function bandeauDemonstration(bandeau, surVoir) {
  bandeau.innerHTML = `<p class="ch-encadre ch-a-verifier bandeau-demo" role="note"><strong>Mode démonstration.</strong> En service, InfraTrafic sera
    réservé aux collectivités inscrites à InfraCarto (gratuit) ; les autres structures pourront demander l'accès.
    Ici, tout marche sans inscription et votre simulation n'est pas envoyée. <button type="button" class="ch-b3" id="b-voir-barriere">Voir l'écran d'accès réservé</button></p>`;
  bandeau.querySelector("#b-voir-barriere").addEventListener("click", surVoir);
}
