// POST /api/inventaire/effacement — « Effacer mon inscription » (PROPOSITION, NON DÉPLOYÉE).
// Efface l'inscrit, son historique et ses demandes en attente ; ne restent que les compteurs anti-abus (empreintes,
// 1 an au plus) et, s'il avait refusé la prospection, l'empreinte de son adresse dans le repoussoir.
import type { Config } from "@netlify/functions";
import { cookieEfface, empreinte, inscritDeLaSession, json, magasin } from "../lib/inventaire.mts";

export default async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ statut: "non_inscrit" }, 200, { "set-cookie": cookieEfface });
  const inscrits = magasin("inventaire-inscrits");
  const file = magasin("inventaire-file");
  for (const d of inscrit.en_attente) {
    const demandes = ((await file.get(d.insee, { type: "json" })) || []) as { inscrit: string }[];
    await file.setJSON(d.insee, demandes.filter((x) => x.inscrit !== inscrit.id));
  }
  if (inscrit.prospection_refusee) await magasin("inventaire-compteurs").set(`repoussoir:${empreinte(inscrit.adresse)}`, "1");
  await inscrits.delete(`adresse:${empreinte(inscrit.adresse)}`);
  await inscrits.delete(inscrit.id);
  return json({ statut: "efface" }, 200, { "set-cookie": cookieEfface });
};

export const config: Config = { path: "/api/inventaire/effacement", method: "POST" };
