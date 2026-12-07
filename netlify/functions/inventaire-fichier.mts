// GET /api/inventaire/fichier?insee=84089[&format=csv] — inscrit seulement (PROPOSITION, NON DÉPLOYÉE).
// Le stockage n'est jamais public : le fichier passe par cette fonction. Nom proposé : inventaire-<commune>.kmz,
// ou inventaire-<commune>.csv pour la version tableur (décision du 07/12 ; tirée du KMZ par outils/kmz_vers_csv.py).
import type { Config } from "@netlify/functions";
import { codeInseeValide, inscritDeLaSession, json, magasin } from "../lib/inventaire.mts";

export default async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ erreur: "inscription_requise" }, 401);
  const insee = new URL(req.url).searchParams.get("insee");
  if (!codeInseeValide(insee) || !inscrit.historique.some((h) => h.insee === insee)) return json({ erreur: "introuvable" }, 404);
  const store = magasin("inventaire-catalogue");
  const catalogue = ((await store.get("catalogue.json", { type: "json" })) || {}) as Record<string, { nom: string; fichier: string; fichier_csv?: string }>;
  const e = catalogue[insee];
  const csv = new URL(req.url).searchParams.get("format") === "csv";
  const cle = e && (csv ? e.fichier_csv : e.fichier);
  const contenu = cle && (await store.get(cle, { type: "arrayBuffer" }));
  if (!contenu) return json({ erreur: "introuvable" }, 404);
  const nom = e.nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return new Response(contenu, {
    headers: {
      "content-type": csv ? "text/csv; charset=utf-8" : "application/vnd.google-earth.kmz",
      "content-disposition": `attachment; filename="inventaire-${nom}.${csv ? "csv" : "kmz"}"`,
      "cache-control": "private, no-store",
    },
  });
};

export const config: Config = { path: "/api/inventaire/fichier", method: "GET" };
