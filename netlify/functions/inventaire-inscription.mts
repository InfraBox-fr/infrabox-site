// POST /api/inventaire/inscription {adresse, prospection_refusee, piege} (PROPOSITION, NON DÉPLOYÉE).
// Vérifie l'adresse dans l'Annuaire de l'administration, puis envoie le lien de confirmation (24 h).
// Rien n'est gardé tant que le lien n'est pas confirmé : la preuve voyage dans le jeton signé.
import type { Config, Context } from "@netlify/functions";
import {
  VINGT_QUATRE_H_MS, empreinte, envoyerMail, ipDe, json, limiteAtteinte, normaliserAdresse, reconnaitre, signer, variable,
} from "../lib/inventaire.mts";

export default async (req: Request, contexte: Context) => {
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (corps.piege) return json({ statut: "lien_envoye" }); // champ invisible rempli : un robot, réponse muette
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  if (await limiteAtteinte(`ip-inscription:${empreinte(ipDe(req, contexte))}`, 10, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte(`adresse-inscription:${empreinte(adresse)}`, 3, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  const r = await reconnaitre(adresse);
  if (r === "annuaire_indisponible") return json({ erreur: "annuaire_indisponible" }, 503);
  if (!r) return json({ erreur: "adresse_non_reconnue" }, 403); // sans détail : on n'enseigne pas le contournement

  const jeton = signer({
    adresse, regle: r.regle, fiche: r.fiche, prospection_refusee: corps.prospection_refusee === true,
    lue_le: new Date().toISOString(), exp: Date.now() + VINGT_QUATRE_H_MS,
  });
  const lien = `${variable("INFRABOX_URL_SITE")}/#inventaire-confirmer=${encodeURIComponent(jeton)}`;
  await envoyerMail(adresse, "Votre lien d'accès à l'Inventaire de ma commune",
    `Bonjour,\n\nPour terminer votre inscription, ouvrez ce lien puis cliquez sur « Confirmer » (valable 24 heures) :\n${lien}\n\n` +
    `Vous n'avez rien demandé ? Ignorez ce message : rien n'est conservé.\n\nInfraBox`);
  return json({ statut: "lien_envoye" });
};

export const config: Config = { path: "/api/inventaire/inscription", method: "POST" };
