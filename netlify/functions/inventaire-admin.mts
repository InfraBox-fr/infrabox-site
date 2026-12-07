// GET /api/inventaire/admin — liste des inscriptions, pour que les fondateurs « vérifient les adresses » (décision
// du 06/12), et des adresses hors Annuaire à vérifier à la main sous 24 h (décision du 07/12) ;
// POST {revoquer: id} pour retirer une inscription ; POST {valider: id} envoie le lien d'accès à une adresse vérifiée ;
// POST {ecarter: id} efface une adresse à vérifier sans suite (aucun mail : on n'enseigne pas le contournement). Protégé par INFRABOX_CLE_ADMIN (en-tête
// Authorization: Bearer …). PROPOSITION, NON DÉPLOYÉE. Les mails internes ne portent que le lien vers cette liste.
import type { Config } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import { type AVerifier, type Inscrit, empreinte, envoyerLienDAcces, json, magasin, variable } from "../lib/inventaire.mts";

function autorise(req: Request): boolean {
  const recu = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  const attendu = Buffer.from(variable("INFRABOX_CLE_ADMIN"));
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

export default async (req: Request) => {
  if (!autorise(req)) return json({ erreur: "non_autorise" }, 401);
  const inscrits = magasin("inventaire-inscrits");
  const aVerifier = magasin("inventaire-a-verifier");
  if (req.method === "POST") {
    const { revoquer, valider, ecarter } = await req.json().catch(() => ({}));
    const cle = typeof valider === "string" ? valider : typeof ecarter === "string" ? ecarter : null;
    if (cle) {
      const v = (await aVerifier.get(cle, { type: "json" })) as AVerifier | null;
      if (!v) return json({ erreur: "introuvable" }, 404);
      if (valider) await envoyerLienDAcces(v.adresse, "verification_manuelle", `vérifiée à la main le ${new Date().toISOString().slice(0, 10)}`, v.prospection_refusee);
      await aVerifier.delete(cle);
      return json({ statut: valider ? "lien_envoye" : "ecartee" });
    }
    const i = typeof revoquer === "string" ? ((await inscrits.get(revoquer, { type: "json" })) as Inscrit | null) : null;
    if (!i) return json({ erreur: "introuvable" }, 404);
    await inscrits.delete(`adresse:${empreinte(i.adresse)}`);
    await inscrits.delete(i.id);
    return json({ statut: "revoque" });
  }
  const liste = [];
  for (const { key } of (await inscrits.list()).blobs) {
    if (key.startsWith("adresse:")) continue;
    const i = (await inscrits.get(key, { type: "json" })) as Inscrit | null;
    if (i) liste.push({ id: i.id, adresse: i.adresse, inscrit_le: i.inscrit_le, preuve: i.preuve,
      communes: i.historique.length, en_attente: i.en_attente.length, prospection_refusee: i.prospection_refusee });
  }
  const attente = [];
  for (const { key } of (await aVerifier.list()).blobs) {
    const v = (await aVerifier.get(key, { type: "json" })) as AVerifier | null;
    if (v) attente.push({ id: v.id, adresse: v.adresse, demande_le: v.demande_le });
  }
  return json({
    a_verifier: attente.sort((a, b) => a.demande_le.localeCompare(b.demande_le)),
    inscrits: liste.sort((a, b) => b.inscrit_le.localeCompare(a.inscrit_le)),
  });
};

export const config: Config = { path: "/api/inventaire/admin", method: ["GET", "POST"] };
