// GET /api/inventaire/admin — liste des inscriptions, pour que les fondateurs « vérifient les adresses » (décision
// du 06/12) ; POST {revoquer: id} pour retirer une inscription. Protégé par INFRABOX_CLE_ADMIN (en-tête
// Authorization: Bearer …). PROPOSITION, NON DÉPLOYÉE. Les mails internes ne portent que le lien vers cette liste.
import type { Config } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import { type Inscrit, empreinte, json, magasin, variable } from "../lib/inventaire.mts";

function autorise(req: Request): boolean {
  const recu = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  const attendu = Buffer.from(variable("INFRABOX_CLE_ADMIN"));
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

export default async (req: Request) => {
  if (!autorise(req)) return json({ erreur: "non_autorise" }, 401);
  const inscrits = magasin("inventaire-inscrits");
  if (req.method === "POST") {
    const { revoquer } = await req.json().catch(() => ({}));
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
  return json({ inscrits: liste.sort((a, b) => b.inscrit_le.localeCompare(a.inscrit_le)) });
};

export const config: Config = { path: "/api/inventaire/admin", method: ["GET", "POST"] };
