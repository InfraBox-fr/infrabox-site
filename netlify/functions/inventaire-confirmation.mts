// POST /api/inventaire/confirmation {jeton} (PROPOSITION, NON DÉPLOYÉE).
// Appelé par le bouton « Confirmer » de la page (pas au simple chargement du lien : les robots de messagerie l'ouvrent).
// Crée l'inscription (ou retrouve celle de la même adresse) et pose le cookie de session de 6 mois.
import type { Config } from "@netlify/functions";
import { type Inscrit, cookieDeSession, empreinte, enregistrer, json, magasin, nouvelId, notifierLesFondateurs, verifier } from "../lib/inventaire.mts";

type Charge = { adresse: string; regle: "domaine" | "adresse_exacte"; fiche: string; prospection_refusee: boolean; lue_le: string; exp: number };

export default async (req: Request) => {
  let corps: { jeton?: string };
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  const c = verifier<Charge>(corps.jeton);
  if (!c) return json({ erreur: "lien_expire_ou_invalide" }, 400);

  const parAdresse = magasin("inventaire-inscrits");
  const cle = `adresse:${empreinte(c.adresse)}`;
  const idExistant = (await parAdresse.get(cle)) as string | null;
  let inscrit = idExistant ? ((await parAdresse.get(idExistant, { type: "json" })) as Inscrit | null) : null;
  const nouveau = !inscrit;
  if (!inscrit) {
    const maintenant = new Date().toISOString();
    inscrit = {
      id: nouvelId(), adresse: c.adresse, inscrit_le: maintenant, derniere_action: maintenant,
      preuve: { regle: c.regle, fiche_annuaire: c.fiche, lue_le: c.lue_le },
      prospection_refusee: c.prospection_refusee, historique: [], en_attente: [],
    };
    await parAdresse.set(cle, inscrit.id);
  }
  await enregistrer(inscrit);
  if (nouveau) await notifierLesFondateurs("inscription");
  return json({ statut: "inscrit", adresse: inscrit.adresse }, 200, { "set-cookie": cookieDeSession(inscrit.id) });
};

export const config: Config = { path: "/api/inventaire/confirmation", method: "POST" };
