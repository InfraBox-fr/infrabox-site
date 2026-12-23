// POST /api/inventaire/effacement — « Effacer mon inscription ».
// Efface l'inscrit, son historique et ses demandes en attente ; ne restent que les compteurs anti-abus (empreintes,
// 1 an au plus). Plus de repoussoir depuis le 07/12 : la prospection demande un accord explicite (case non cochée
// par défaut), une nouvelle inscription repart donc sans accord. 09/12 : emporte aussi ses demandes d'extension.
// 23/12 : et tout ce qui attend à son adresse chez les fondateurs (demande, lien d'invitation, demande InfraTrafic).
import type { Config } from "@netlify/functions";
import { cookieEfface, effacerAttentesDe, effacerExtensionsDe, empreinte, inscritDeLaSession, json, magasin, retirerDeLaFile, traiter } from "../lib/inventaire.mts";
import { produitDe } from "../lib/inventaire-perimetres.mts";

export default traiter(async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ statut: "non_inscrit" }, 200, { "set-cookie": cookieEfface });
  const inscrits = magasin("inventaire-inscrits");
  for (const d of inscrit.en_attente) await retirerDeLaFile(produitDe(d), d.motif === "photos", inscrit.id);
  await inscrits.delete(`adresse:${empreinte(inscrit.adresse)}`);
  await inscrits.delete(inscrit.id);
  await effacerExtensionsDe(inscrit.id);
  await effacerAttentesDe(inscrit.adresse);
  return json({ statut: "efface" }, 200, { "set-cookie": cookieEfface });
});

export const config: Config = { path: "/api/inventaire/effacement", method: "POST" };
