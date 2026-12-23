// Lien d'accès à copier (23/12/2026) : quand aucun mail automatique ne part, un fondateur copie le lien et l'envoie depuis
// sa messagerie. Partagé par la page des fondateurs (admin.mjs) et celle d'InfraTrafic (../infratrafic/js/admin.mjs).
// Tout est posé par textContent ou value, jamais comme du HTML.

export function element(nom, texte, classe) {
  const e = document.createElement(nom);
  if (texte !== undefined) e.textContent = texte;
  if (classe) e.className = classe;
  return e;
}
export const date = (iso) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
export function bouton(texte, classe, action) {
  const b = element("button", texte, "bouton " + classe);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}

/** Le message prêt à coller dans la messagerie. */
export const messagePour = (r) => `Bonjour,

Voici votre lien d'accès à InfraCarto :
${r.lien}

Ouvrez-le, puis cliquez sur « Confirmer mon inscription ». Il vous est personnel, ne sert qu'une fois et reste valable jusqu'au ${date(r.expire_le)}.

L'équipe InfraCarto`;

/** Bloc « lien créé pour … » : r = {adresse, lien, expire_le} (réponse « lien_a_copier » du serveur). */
export function blocLien(r) {
  const bloc = element("div", undefined, "alerte verte lien-a-copier");
  const retour = element("p", "", "petit");
  retour.setAttribute("role", "status");
  const champ = element("textarea");
  champ.readOnly = true; champ.rows = 3; champ.value = r.lien;
  champ.setAttribute("aria-label", `Lien d'accès pour ${r.adresse}`);
  champ.addEventListener("focus", () => champ.select());
  const copier = (quoi, texte) => async () => {
    try { await navigator.clipboard.writeText(texte()); retour.textContent = `${quoi} copié. Collez-le dans un mail adressé à ${r.adresse}.`; }
    catch { champ.value = texte(); champ.focus(); champ.select(); retour.textContent = "La copie automatique est bloquée par ce navigateur : le texte est sélectionné, copiez-le au clavier."; }
  };
  const boutons = element("div", undefined, "boutons");
  boutons.append(bouton("Copier le message prêt à envoyer", "principal", copier("Message", () => messagePour(r))),
    bouton("Copier le lien seul", "secondaire", copier("Lien", () => r.lien)));
  bloc.append(element("p", `Lien créé pour ${r.adresse}. Aucun mail n'est parti : envoyez-le vous-même, à cette adresse seulement.`),
    champ, boutons, retour,
    element("p", `Valable jusqu'au ${date(r.expire_le)}, une seule fois. Il ne sera plus affiché : perdu, il se recrée (l'ancien cesse alors de marcher).`, "petit"));
  return bloc;
}
