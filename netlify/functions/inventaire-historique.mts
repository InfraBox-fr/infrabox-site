// GET /api/inventaire/historique — « Ce que j'ai obtenu » et « voir mes données » (PROPOSITION, NON DÉPLOYÉE).
// POST {prospection_refusee} pour changer le choix de prospection.
import type { Config } from "@netlify/functions";
import { enregistrer, inscritDeLaSession, json } from "../lib/inventaire.mts";

export default async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ statut: "non_inscrit" });
  if (req.method === "POST") {
    const corps = await req.json().catch(() => ({}));
    if (typeof corps.prospection_refusee === "boolean") inscrit.prospection_refusee = corps.prospection_refusee;
  }
  await enregistrer(inscrit); // toute visite compte comme activité (2 ans d'inactivité)
  const { id: _id, ...visible } = inscrit;
  return json({ statut: "inscrit", ...visible });
};

export const config: Config = { path: "/api/inventaire/historique", method: ["GET", "POST"] };
