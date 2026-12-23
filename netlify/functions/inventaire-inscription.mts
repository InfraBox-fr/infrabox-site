// POST /api/inventaire/inscription {adresse, prospection_acceptee, piege, produit_demande?, choix?, declaration?}
// (PROPOSITION, NON DÉPLOYÉE). Vérifie l'adresse dans l'Annuaire de l'administration, en déduit le périmètre, puis
// envoie le lien de confirmation (24 h). Rien n'est gardé tant que le lien n'est pas confirmé : la preuve et les
// périmètres accordés voyagent dans le jeton signé.
// Décisions du 07/12 : consentement à la prospection par case à cocher (non cochée par défaut) ; adresse absente de
// l'Annuaire = vérification à la main sous 24 h (liste protégée de `inventaire-admin`), plus de refus sec.
// 09/12 (périmètres, PARCOURS.md § 4 bis) :
//  - `produit_demande` (facultatif, ex. « commune:84089 ») : la réponse dit s'il est dans le périmètre (`couvre`) ;
//  - `choix` : clés des périmètres « à vérifier » que l'agent a cochés (ville et métropole sur le même domaine…) ;
//  - `declaration` {type, territoire, fonction} : ce que l'agent dit gérer, gardé avec la vérification à la main.
import type { Config, Context } from "@netlify/functions";
import {
  type AVerifier, type Declaration, empreinte, envoyerLienDAcces, envoyerMail, indexAnnuaire, ipDe, json, limiteAtteinte, texteSur, traiter,
  magasin, normaliserAdresse, notifierLesFondateurs, nouvelId, tablePerimetres,
} from "../lib/inventaire.mts";
import { droitCouvre, droitsDesClesPurs, perimetresDeLAdresse, produitValide } from "../lib/inventaire-perimetres.mts";

/** Déclaration bornée (texte libre court, jamais interprété). */
function lireDeclaration(brute: unknown): Declaration | undefined {
  if (!brute || typeof brute !== "object") return undefined;
  const b = brute as Record<string, unknown>;
  const texte = texteSur;
  const d: Declaration = { type: texte(b.type, 40), territoire: texte(b.territoire, 120) };
  const fonction = texte(b.fonction, 120);
  if (fonction) d.fonction = fonction;
  return d.territoire ? d : undefined;
}

export default traiter(async (req: Request, contexte: Context) => {
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (corps.piege) return json({ statut: "lien_envoye" }); // champ invisible rempli : un robot, réponse muette
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  if (await limiteAtteinte(`ip-inscription:${empreinte(ipDe(req, contexte))}`, 10, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte(`adresse-inscription:${empreinte(adresse)}`, 3, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  const prospection_refusee = corps.prospection_acceptee !== true;
  const declaration = lireDeclaration(corps.declaration);
  const index = await indexAnnuaire();
  if (!index) return json({ erreur: "annuaire_indisponible" }, 503);
  const table = await tablePerimetres();
  const r = perimetresDeLAdresse(index, table, adresse);

  const aVerifierALaMain = async (perimetres_a_verifier?: string[]) => {
    const v: AVerifier = {
      id: nouvelId(), adresse, prospection_refusee, demande_le: new Date().toISOString(),
      ...(declaration ? { declaration } : {}), ...(perimetres_a_verifier?.length ? { perimetres_a_verifier } : {}),
    };
    await magasin("inventaire-a-verifier").setJSON(v.id, v);
    await notifierLesFondateurs(declaration || perimetres_a_verifier?.length ? "declaration" : "a_verifier");
  };

  const mailDeVerification = () => envoyerMail(adresse, "InfraCarto : nous vérifions votre adresse",
    `Bonjour,\n\nNotre équipe vérifie votre adresse et le territoire que vous gérez sous 24 heures (jours ouvrés) ; ` +
    `vous recevrez ensuite votre lien d'accès.\n\nVous n'avez rien demandé ? Ignorez ce message : ` +
    `la demande sera effacée dans 7 jours.\n\nInfraCarto`);

  if (r.statut === "verification_manuelle") {
    await aVerifierALaMain();
    await mailDeVerification();
    return json({ statut: "verification_manuelle" }, 202);
  }

  const immediats = r.perimetres.filter((p) => p.acces === "immediat").map((p) => p.cle);
  const libreSeul = r.perimetres.every((p) => p.acces === "libre");
  const possibles = r.perimetres.filter((p) => p.acces === "a_verifier").map((p) => p.cle);
  const coches = (Array.isArray(corps.choix) ? corps.choix : []).filter((c): c is string => typeof c === "string" && possibles.includes(c));
  // Relecture du 09/12 : sans accès immédiat ni case cochée (domaine de mutualisation), TOUS les périmètres « à
  // vérifier » partent à la vérification à la main, comme la page l'annonce ; une déclaration n'est jamais perdue.
  const aVerifier = coches.length ? coches : !immediats.length && !libreSeul ? possibles : [];
  if (aVerifier.length || declaration) await aVerifierALaMain(aVerifier);

  // Lien envoyé dès qu'il y a un accès immédiat ou seulement libre ; un périmètre « à vérifier » suivra la validation.
  const envoye = immediats.length > 0 || libreSeul;
  if (envoye) {
    // la fiche de preuve est celle d'un périmètre accordé, pas d'un périmètre « à vérifier »
    const fiche = r.perimetres.find((p) => p.acces === "immediat" && p.fiche)?.fiche ?? r.perimetres.find((p) => p.fiche)?.fiche ?? "table des périmètres";
    await envoyerLienDAcces(adresse, r.regle, fiche, prospection_refusee, immediats);
  } else {
    await mailDeVerification();
  }
  const produit = produitValide(corps.produit_demande) ? corps.produit_demande : null;
  const couvre = produit ? droitCouvre(droitsDesClesPurs(immediats, table), produit).couvre : undefined;
  return json({
    statut: envoye ? "lien_envoye" : "verification_manuelle",
    perimetres: r.perimetres.map(({ fiche: _f, ...p }) => p),
    ...(produit ? { couvre } : {}),
  }, envoye ? 200 : 202);
});

export const config: Config = { path: "/api/inventaire/inscription", method: "POST" };
