// POST /api/mesure — le compteur du site (28/12/2026) : {faits: ["visite", "page:accueil", "territoire:commune:84089"…]} → 204.
// Des totaux par jour, rien d'autre : ni cookie, ni adresse IP, ni identifiant, ni empreinte, ni heure. Seuls les faits et les
// codes connus comptent (faitConnu), une fois chacun par envoi. Ni les robots qui se nomment, ni les navigateurs qui portent le
// signal Global Privacy Control. La page (site/commun/mesure.js) n'attend pas la réponse : une panne ne se voit pas.
import type { Config } from "@netlify/functions";
import { json, traiter } from "../lib/inventaire.mts";
import { ajouter, corpsJson, estRobot, faitConnu, jourDe, memeSite, refusAutreSite } from "../lib/retours.mts";

const rien = (): Response => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export default traiter(async (req: Request) => {
  if (req.method !== "POST") return json({ erreur: "methode" }, 405);
  if (!memeSite(req)) return refusAutreSite();
  if (req.headers.get("sec-gpc") === "1" || estRobot(req.headers.get("user-agent"))) return rien();
  const c = await corpsJson(req, 4096);
  const faits = [...new Set(Array.isArray(c?.faits) ? c.faits.slice(0, 60).filter(faitConnu) : [])];
  if (!faits.length) return json({ erreur: "rien_de_connu" }, 400);
  return (await ajouter(jourDe(), faits)) ? rien() : json({ erreur: "non_compte" }, 503);
});

// Au plus soixante envois par minute depuis une même connexion (une mairie entière sort souvent par une seule adresse).
export const config: Config = { path: "/api/mesure", method: "POST", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };
