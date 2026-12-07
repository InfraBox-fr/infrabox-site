// GET /api/inventaire/catalogue?insee=84089 — public, sans donnée personnelle (PROPOSITION, NON DÉPLOYÉE).
// Rend le statut d'une commune : prête (comptes par couche, date du relevé) ou non traitée (délai annoncé).
// Le catalogue est publié par le script de publication d'InfraBox, après relecture humaine de la commune.
import type { Config } from "@netlify/functions";
import { DELAI_ANNONCE, codeInseeValide, json, magasin } from "../lib/inventaire.mts";

type Entree = { insee: string; nom: string; fichier: string; releve: string; version: string; couches: Record<string, number> };

export default async (req: Request) => {
  const insee = new URL(req.url).searchParams.get("insee");
  if (!codeInseeValide(insee)) return json({ erreur: "code_insee_invalide" }, 400);
  const catalogue = ((await magasin("inventaire-catalogue").get("catalogue.json", { type: "json" })) || {}) as Record<string, Entree>;
  const e = catalogue[insee];
  if (!e) return json({ insee, statut: "pas_encore_pret", delai: DELAI_ANNONCE });
  const total = Object.values(e.couches).reduce((a, b) => a + b, 0);
  return json({ insee, nom: e.nom, statut: "pret", releve: e.releve, version: e.version, couches: e.couches, total },
    200, { "cache-control": "public, max-age=300" });
};

export const config: Config = { path: "/api/inventaire/catalogue", method: "GET" };
