// POST /api/inventaire/demande {insee, nom, motif} — inscrit seulement (PROPOSITION, NON DÉPLOYÉE).
// Commune prête : note l'historique et rend l'adresse du téléchargement. Sinon : file d'attente, mail « sous 15 jours ».
// motif « photos » (décision du 07/12) : couverture Panoramax insuffisante, l'inscrit veut seulement être prévenu.
import type { Config } from "@netlify/functions";
import { DELAI_ANNONCE, codeInseeValide, empreinte, enregistrer, envoyerMail, inscritDeLaSession, json, limiteAtteinte, magasin, notifierLesFondateurs } from "../lib/inventaire.mts";

export default async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ erreur: "inscription_requise" }, 401);
  let corps: { insee?: string; nom?: string; motif?: string };
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (!codeInseeValide(corps.insee)) return json({ erreur: "code_insee_invalide" }, 400);
  const insee = corps.insee;
  if (await limiteAtteinte(`demandes:${empreinte(inscrit.id)}`, 20, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  const catalogue = ((await magasin("inventaire-catalogue").get("catalogue.json", { type: "json" })) || {}) as Record<string, { nom: string; version: string }>;
  const e = catalogue[insee];
  const maintenant = new Date().toISOString();
  if (e) {
    inscrit.historique.push({ insee, nom: e.nom, service: "inventaire", version: e.version, le: maintenant });
    await enregistrer(inscrit);
    return json({ statut: "pret", telechargement: `/api/inventaire/fichier?insee=${insee}`, tableau: `/api/inventaire/fichier?insee=${insee}&format=csv` });
  }
  const nom = typeof corps.nom === "string" ? corps.nom.slice(0, 80) : insee;
  const photos = corps.motif === "photos";
  if (!inscrit.en_attente.some((d) => d.insee === insee)) {
    inscrit.en_attente.push(photos ? { insee, nom, demande_le: maintenant, motif: "photos" } : { insee, nom, demande_le: maintenant });
    const file = magasin("inventaire-file");
    const demandes = ((await file.get(insee, { type: "json" })) || []) as { inscrit: string; le: string }[];
    demandes.push({ inscrit: inscrit.id, le: maintenant });
    await file.setJSON(insee, demandes);
    await notifierLesFondateurs(photos ? "attente_photos" : "file_attente", `${nom.replace(/[\u0000-\u001f\u007f]+/g, " ")} (${insee})`);
    await envoyerMail(inscrit.adresse, photos ? `${nom} : nous vous préviendrons` : `Inventaire de ${nom} : demande enregistrée`,
      photos
        ? `Bonjour,\n\nIl n'y a pas encore assez de photos de rue de ${nom} sur Panoramax pour un inventaire. ` +
          `Nous vous écrirons dès qu'elles le permettront.\n\nInfraBox`
        : `Bonjour,\n\nL'inventaire de ${nom} n'est pas encore prêt. Nous le préparons et vous écrivons ${DELAI_ANNONCE}.\n\nInfraBox`);
  }
  await enregistrer(inscrit);
  return json(photos ? { statut: "prevenu" } : { statut: "en_attente", delai: DELAI_ANNONCE });
};

export const config: Config = { path: "/api/inventaire/demande", method: "POST" };
