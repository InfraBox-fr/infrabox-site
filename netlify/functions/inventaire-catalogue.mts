// GET /api/inventaire/catalogue?produit=commune:84089 (ou ?insee=84089) — public, sans donnée personnelle
// Rend le statut d'un produit : prêt (comptes par couche, date du relevé) ou non traité (délai annoncé). Le catalogue
// est publié par le script de publication d'InfraCarto, après relecture humaine ; à défaut, celui livré avec le code.
// 09/12 : le catalogue est indexé par produit (commune:<insee>, reseau:rrn, reseau:rd:<dep>) ; les anciennes entrées,
// indexées par INSEE, restent lues.
import type { Config } from "@netlify/functions";
import { DELAI_ANNONCE, codeInseeValide, json, traiter } from "../lib/inventaire.mts";
import { lireCatalogue } from "../lib/inventaire-catalogue.mts";
import { dateDEtablissement, entreeCatalogue, inseeDuProduit, noteDeVersion, produitValide, versionFraiche } from "../lib/inventaire-perimetres.mts";

export default traiter(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const brut = params.get("produit"), insee = params.get("insee");
  const produit = produitValide(brut) ? brut : codeInseeValide(insee) ? `commune:${insee}` : null;
  if (!produit) return json({ erreur: "produit_invalide" }, 400);
  const e = entreeCatalogue(await lireCatalogue(), produit);
  const ident = { produit, ...(inseeDuProduit(produit) ? { insee: inseeDuProduit(produit) } : {}) };
  if (!e) return json({ ...ident, statut: "pas_encore_pret", delai: DELAI_ANNONCE });
  // entrée sans comptes par couche (relecture du 09/12) : prête quand même, sans total
  const couches = e.couches && typeof e.couches === "object" ? e.couches : {};
  const total = Object.values(couches).reduce((a, b) => a + (Number(b) || 0), 0);
  // règle de fraîcheur (09/12) : date d'établissement, moins d'un an ou non, et la note montrée à l'agent
  return json({ ...ident, nom: e.nom, statut: "pret", releve: e.releve ?? null, version: e.version, couches, total,
    etabli_le: dateDEtablissement(e), fraiche: versionFraiche(e), note: noteDeVersion(e) },
    200, { "cache-control": "public, max-age=300" });
});

export const config: Config = { path: "/api/inventaire/catalogue", method: "GET" };
