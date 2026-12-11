// GET /api/inventaire/historique — « Ce que j'ai obtenu » et « voir mes données » (PROPOSITION, NON DÉPLOYÉE).
// POST {prospection_refusee} pour changer le choix de prospection.
import type { Config } from "@netlify/functions";
import { type Inscrit, enregistrer, inscritDeLaSession, json, modifierJSON, traiter } from "../lib/inventaire.mts";

export default traiter(async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ statut: "non_inscrit" });
  if (req.method === "POST") {
    const corps = await req.json().catch(() => ({}));
    if (typeof corps.prospection_refusee === "boolean") {
      // 09/12 : `enregistrer` n'écrit plus que l'activité ; le choix de prospection s'écrit à part, sans rien écraser
      const choix = corps.prospection_refusee;
      inscrit.prospection_refusee = choix;
      await modifierJSON<Inscrit, null>("inventaire-inscrits", inscrit.id, (f) => (f ? { valeur: { ...f, prospection_refusee: choix }, resultat: null } : { valeur: null, resultat: null }));
    }
  }
  await enregistrer(inscrit); // toute visite compte comme activité (2 ans d'inactivité)
  const { id: _id, ...visible } = inscrit;
  return json({ statut: "inscrit", ...visible });
});

export const config: Config = { path: "/api/inventaire/historique", method: ["GET", "POST"] };
