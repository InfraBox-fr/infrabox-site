// POST /api/inventaire/inscription {adresse, prospection_acceptee, piege} (PROPOSITION, NON DÉPLOYÉE).
// Vérifie l'adresse dans l'Annuaire de l'administration, puis envoie le lien de confirmation (24 h).
// Rien n'est gardé tant que le lien n'est pas confirmé : la preuve voyage dans le jeton signé.
// Décisions du 07/12 : consentement à la prospection par case à cocher (non cochée par défaut) ; adresse absente de
// l'Annuaire = vérification à la main sous 24 h (liste protégée de `inventaire-admin`), plus de refus sec.
import type { Config, Context } from "@netlify/functions";
import {
  type AVerifier, empreinte, envoyerLienDAcces, envoyerMail, ipDe, json, limiteAtteinte, magasin, normaliserAdresse,
  notifierLesFondateurs, nouvelId, reconnaitre,
} from "../lib/inventaire.mts";

export default async (req: Request, contexte: Context) => {
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (corps.piege) return json({ statut: "lien_envoye" }); // champ invisible rempli : un robot, réponse muette
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  if (await limiteAtteinte(`ip-inscription:${empreinte(ipDe(req, contexte))}`, 10, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte(`adresse-inscription:${empreinte(adresse)}`, 3, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  const prospection_refusee = corps.prospection_acceptee !== true;
  const r = await reconnaitre(adresse);
  if (r === "annuaire_indisponible") return json({ erreur: "annuaire_indisponible" }, 503);
  if (!r) {
    const v: AVerifier = { id: nouvelId(), adresse, prospection_refusee, demande_le: new Date().toISOString() };
    await magasin("inventaire-a-verifier").setJSON(v.id, v);
    await notifierLesFondateurs("a_verifier");
    await envoyerMail(adresse, "Inventaire de ma commune : nous vérifions votre adresse",
      `Bonjour,\n\nNous n'avons pas trouvé votre adresse dans l'Annuaire de l'administration. Notre équipe la vérifie ` +
      `sous 24 heures (jours ouvrés) ; vous recevrez ensuite votre lien d'accès.\n\nVous n'avez rien demandé ? Ignorez ce message : ` +
      `la demande sera effacée dans 7 jours.\n\nInfraBox`);
    return json({ statut: "verification_manuelle" }, 202);
  }

  await envoyerLienDAcces(adresse, r.regle, r.fiche, prospection_refusee);
  return json({ statut: "lien_envoye" });
};

export const config: Config = { path: "/api/inventaire/inscription", method: "POST" };
