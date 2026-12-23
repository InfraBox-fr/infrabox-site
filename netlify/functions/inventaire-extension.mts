// POST /api/inventaire/extension {territoire, produit?, motif, precision?} — inscrit seulement (09/12/2026 ;
// PARCOURS.md écran 5 et R7). 23/12 : pendant le bêta-test, refusée hors des communes ouvertes (rien n'est gardé). Demande d'extension ou de changement de territoire, examinée
// à la main sous 24 h (liste protégée d'`inventaire-admin`). L'accès actuel reste ouvert pendant l'examen.
// Magasin « inventaire-extensions » ; une demande est effacée 30 jours après la décision (`inventaire-purge`).
// La notification aux fondateurs dit le motif (liste fermée), jamais l'adresse ni le texte saisi (relecture du
// 09/12 : un texte libre n'entre ni dans l'objet d'un mail ni dans le journal ; il se lit dans la liste protégée).
import type { Config } from "@netlify/functions";
import {
  type Extension, MOTIFS_EXTENSION, empreinte, enregistrer, inscritDeLaSession, json, limiteAtteinte, magasin, nouvelId,
  notifierLesFondateurs, refusPasOuverte, texteSur as texte, traiter,
} from "../lib/inventaire.mts";
import { cleOuverte, communesOuvertes } from "../lib/inventaire-beta.mts";
import { produitValide } from "../lib/inventaire-perimetres.mts";


export default traiter(async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ erreur: "inscription_requise" }, 401);
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  const territoire = texte(corps.territoire, 120);
  const motif = (MOTIFS_EXTENSION as readonly string[]).includes(corps.motif as string) ? (corps.motif as string) : null;
  if (!territoire || !motif) return json({ erreur: "requete_invalide" }, 400);
  if (communesOuvertes() !== "toutes" && !(produitValide(corps.produit) && cleOuverte(corps.produit))) return refusPasOuverte();
  if (await limiteAtteinte(`extensions:${empreinte(inscrit.id)}`, 5, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  const e: Extension = {
    id: nouvelId(), inscrit: inscrit.id, territoire, motif, demande_le: new Date().toISOString(),
    ...(produitValide(corps.produit) ? { produit: corps.produit } : {}),
    ...(texte(corps.precision, 200) ? { precision: texte(corps.precision, 200) } : {}),
  };
  await magasin("inventaire-extensions").setJSON(e.id, e);
  await notifierLesFondateurs("extension", `motif : ${motif}`);
  await enregistrer(inscrit); // une demande compte comme activité
  return json({ statut: "demande_enregistree", id: e.id }, 202);
});

export const config: Config = { path: "/api/inventaire/extension", method: "POST" };
