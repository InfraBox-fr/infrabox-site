// GET /api/inventaire/fichier?produit=commune:84089[&format=csv] (ou ?insee=84089) — inscrit seulement
// (PROPOSITION, NON DÉPLOYÉE). Le stockage n'est jamais public : le fichier passe par cette fonction. Nom proposé :
// inventaire-<nom>.kmz, ou inventaire-<nom>.csv pour la version tableur (décision du 07/12 ; tirée du KMZ par
// outils/kmz_vers_csv.py).
// 09/12 (R1, T8), décision de la relecture du 09/12 :
//  - produit obtenu ET dans le périmètre actif : la version actuelle du catalogue ;
//  - produit obtenu mais HORS du périmètre actuel (changement de poste, droit retiré) : la version obtenue à l'époque
//    (dernière de l'historique) si le catalogue la garde encore (version actuelle identique, ou `versions[v]`), sinon
//    `410 version_plus_disponible` (expliqué) : les mises à jour ne sont pas données hors périmètre ;
//  - jamais obtenu : `403 hors_perimetre`, ou `404 demande_requise` dans le périmètre.
//  - Droits suspendus faute de revalidation annuelle : `403 revalidation_requise` pour TOUT, déjà obtenu compris.
//    C'est voulu : sans confirmation, l'adresse n'est plus prouvée ; un clic sur le lien de revalidation rétablit.
// Syndicat (droit restreint à des couches) : `inventaire-demande` ne note jamais le fichier complet dans son
// historique (le fichier par couche est préparé à part), il ne peut donc pas le télécharger ici.
import type { Config } from "@netlify/functions";
import { codeInseeValide, droitsDe, inscritDeLaSession, json, magasin, tablePerimetres, traiter } from "../lib/inventaire.mts";
import { droitCouvre, entreeCatalogue, produitDe, produitValide } from "../lib/inventaire-perimetres.mts";

type Fichiers = { fichier: string; fichier_csv?: string };
type Entree = Fichiers & { nom: string; version: string; versions?: Record<string, Fichiers> };

export default traiter(async (req: Request) => {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ erreur: "inscription_requise" }, 401);
  const params = new URL(req.url).searchParams;
  const brut = params.get("produit"), insee = params.get("insee");
  const produit = produitValide(brut) ? brut : codeInseeValide(insee) ? `commune:${insee}` : null;
  if (!produit) return json({ erreur: "introuvable" }, 404);
  if (inscrit.revalidation?.suspendu_le) return json({ erreur: "revalidation_requise" }, 403);

  const obtenus = inscrit.historique.filter((h) => produitDe(h) === produit);
  const droits = await droitsDe(inscrit);
  const couverture = droitCouvre(droits, produit, await tablePerimetres());
  if (!obtenus.length) {
    if (!couverture.couvre) return json({ erreur: "hors_perimetre", perimetres: droits.filter((d) => d.statut === "actif").map((d) => d.libelle) }, 403);
    return json({ erreur: "demande_requise" }, 404);
  }

  const store = magasin("inventaire-catalogue");
  const catalogue = ((await store.get("catalogue.json", { type: "json" })) || {}) as Record<string, Entree>;
  const e = entreeCatalogue(catalogue, produit);
  if (!e) return json({ erreur: "introuvable" }, 404);
  let fichiers: Fichiers | undefined = e;
  if (!couverture.couvre) {
    const v = obtenus[obtenus.length - 1].version;
    fichiers = v === e.version ? e : e.versions?.[v];
    if (!fichiers) {
      return json({
        erreur: "version_plus_disponible", version_obtenue: v,
        explication: "Ce territoire n'est plus dans votre périmètre : seule la version obtenue à l'époque reste téléchargeable, " +
          "et elle n'est plus conservée. Les mises à jour sont réservées au périmètre de votre adresse.",
      }, 410);
    }
  }
  const csv = params.get("format") === "csv";
  const cle = csv ? fichiers.fichier_csv : fichiers.fichier;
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
});

export const config: Config = { path: "/api/inventaire/fichier", method: "GET" };
