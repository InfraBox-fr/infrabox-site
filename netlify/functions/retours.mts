// POST /api/retours — le formulaire « Une idée, un bug ? » (28/12/2026), en service dans les trois états du site, sans réglage.
//      {nature, message, page, territoire, appareil, envoi, delai, site_web} → 201 {statut: "enregistre", numero, masque}.
//      « enregistre » n'est rendu que si le magasin a confirmé l'écriture. Un envoi répété (réponse perdue, double clic) porte
//      le même `envoi` : il retrouve son message, sans doublon.
// POST /api/retours/effacer — {numero} → {statut: "efface"} ; le numéro remis à l'envoi suffit, aucune adresse n'est demandée.
// Contre les abus, sans captcha ni service extérieur : champ piège (site_web), délai minimal, taille, plafond par jour,
// limite de débit de Netlify. Aucune adresse IP n'est lue ni gardée ici. Le texte est une donnée : il ne ressort que par
// suivi.mts, en JSON.
import type { Config } from "@netlify/functions";
import { json, magasin, traiter } from "../lib/inventaire.mts";
import {
  DELAI_MIN_MS, MAGASIN_RETOURS, MESSAGE_MAX, NATURES, PAGES_RETOURS, PLAFOND_PAR_JOUR, type Retour, cleDuNumero, corpsJson, envoiValide, jourDe,
  masquer, memeSite, nettoyer, numeroDe, refusAutreSite, territoireConnu,
} from "../lib/retours.mts";

const refus = (erreur: string, statut = 400): Response => json({ erreur }, statut);

export default traiter(async (req: Request) => {
  if (req.method !== "POST") return refus("methode", 405);
  if (!memeSite(req)) return refusAutreSite();
  const c = await corpsJson(req, 16_384);
  if (!c) return refus("requete_invalide");
  const store = magasin(MAGASIN_RETOURS);

  if (new URL(req.url).pathname === "/api/retours/effacer") {
    const cle = typeof c.numero === "string" ? cleDuNumero(c.numero) : null;
    if (!cle) return refus("numero_invalide");
    if ((await store.get(cle, { type: "json" })) === null) return refus("introuvable", 404);
    await store.delete(cle);
    return json({ statut: "efface" });
  }

  if (typeof c.site_web !== "string" || c.site_web !== "") return refus("refuse"); // champ piège : une personne ne le voit pas
  if (!(typeof c.delai === "number" && c.delai >= DELAI_MIN_MS)) return refus("trop_rapide");
  const texte = nettoyer(c.message);
  if (!texte) return refus("message_vide");
  if (texte.length > MESSAGE_MAX) return refus("message_trop_long", 413);
  if (!NATURES.includes(c.nature as string) || !PAGES_RETOURS.includes(c.page as string) || !envoiValide(c.envoi) || !["telephone", "ordinateur"].includes(c.appareil as string)) return refus("requete_invalide");

  const le = jourDe(), numero = numeroDe(le, c.envoi), cle = `${le}/${numero}`, { texte: message, masque } = masquer(texte);
  const retour: Retour = { numero, le, nature: c.nature as string, message, page: c.page as string, territoire: territoireConnu(c.territoire) ? c.territoire : null, appareil: c.appareil as Retour["appareil"] };
  const duJour = (await store.list({ prefix: `${le}/` })).blobs.map((b) => b.key);
  if (duJour.length >= PLAFOND_PAR_JOUR && !duJour.includes(cle)) return refus("plafond", 429);
  const ecrit = (await store.setJSON(cle, retour, { onlyIfNew: true })) as { modified?: boolean };
  if (ecrit?.modified === true) return json({ statut: "enregistre", numero, masque }, 201);
  const deja = (await store.get(cle, { type: "json" })) as Retour | null;
  return deja && deja.message === message && deja.nature === retour.nature ? json({ statut: "enregistre", numero, masque }, 200) : refus("envoi_deja_pris", 409);
});

// Au plus dix envois par minute depuis une même connexion : Netlify compte et répond 429 lui-même (docs.netlify.com, « Rate
// limiting », lu le 28/12/2026 : deux règles par projet avec l'offre Personal, celle-ci et celle de mesure.mts).
export const config: Config = {
  path: ["/api/retours", "/api/retours/effacer"], method: "POST",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
