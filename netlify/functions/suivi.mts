// GET /api/suivi?depuis=AAAA-MM-JJ&jusqua=AAAA-MM-JJ[&seulement=totaux|retours] — la lecture, réservée aux fondateurs (28/12/2026).
// Rend {depuis, jusqua, jours: {"2026-12-28": {visite: 12, "page:accueil": 9…}}, retours: [...], numeros: [...]} : les totaux et les
// messages de la période, et la liste de tous les numéros encore gardés (qui range une copie y voit ce qu'il doit effacer).
// Protégée par une clé à part, INFRACARTO_CLE_SUIVI (32 signes au moins, dans Netlify → Environment variables), envoyée dans
// l'en-tête Authorization, jamais dans l'adresse. Sans cette clé, l'adresse est fermée. La poser ne change rien d'autre : elle
// ne compte pas parmi les réglages qui ouvrent l'inscription (VARIABLES_REQUISES, inventaire-beta.mts).
import type { Config } from "@netlify/functions";
import { createHash, timingSafeEqual } from "node:crypto";
import { json, magasin, traiter } from "../lib/inventaire.mts";
import {
  MAGASIN_MESURE, MAGASIN_RETOURS, MOIS_RETOURS, type Retour, type Totaux, additionner, clesParJour, jourDe, jourValide, moinsDesJours, moinsDesMois, parPaquets,
} from "../lib/retours.mts";

const hache = (s: string) => createHash("sha256").update(s).digest();

export default traiter(async (req: Request) => {
  if (req.method !== "GET") return json({ erreur: "methode" }, 405);
  const cle = process.env.INFRACARTO_CLE_SUIVI || "";
  if (cle.length < 32) return json({ erreur: cle ? "cle_trop_courte" : "suivi_ferme" }, 403);
  if (!timingSafeEqual(hache((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")), hache(cle))) return json({ erreur: "non_autorise" }, 401);
  const params = new URL(req.url).searchParams, aujourdhui = jourDe();
  const jusqua = params.get("jusqua") ?? aujourdhui, depuis = params.get("depuis") ?? moinsDesJours(aujourdhui, 27);
  if (!jourValide(depuis) || !jourValide(jusqua) || depuis > jusqua) return json({ erreur: "periode_invalide" }, 400);
  const seulement = params.get("seulement"), dans = (jour: string) => jour >= depuis && jour <= jusqua;

  const mesure = magasin(MAGASIN_MESURE), messages = magasin(MAGASIN_RETOURS);
  const [clesMesure, clesRetours] = (await Promise.all([mesure.list(), messages.list()])).map((l) => l.blobs.map((b) => b.key));
  const jours: Record<string, Totaux> = {}, limite = moinsDesMois(aujourdhui, MOIS_RETOURS);
  const aLire = [...clesParJour(clesMesure)].filter(([jour]) => seulement !== "retours" && dans(jour)).sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([jour, { total, parts }]) => (total ? [total] : parts).map((c) => ({ jour, c })));
  for (const { jour, t } of await parPaquets(aLire, async ({ jour, c }) => ({ jour, t: (await mesure.get(c, { type: "json" })) as Totaux | null }))) jours[jour] = additionner([jours[jour] ?? null, t]);
  const gardes = clesRetours.filter((c) => jourValide(c.split("/")[0]) && c.split("/")[0] > limite).sort();
  const retours = (await parPaquets(gardes.filter((c) => seulement !== "totaux" && dans(c.split("/")[0])), async (c) => (await messages.get(c, { type: "json" })) as Retour | null)).filter(Boolean);
  return json({ depuis, jusqua, jours, retours, numeros: gardes.map((c) => c.split("/")[1]) });
});

export const config: Config = { path: "/api/suivi", method: "GET" };
