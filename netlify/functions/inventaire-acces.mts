// « Mon accès » (09/12/2026 ; PARCOURS.md § 1.2 et R5).
//  - POST /api/acces/apercu {adresse, produit?} : AVANT inscription, ce que l'adresse ouvrirait. Rien n'est envoyé ni
//    gardé (seul le compteur anti-abus, par empreinte d'IP, 60 par heure : un agent tâtonne, une mairie partage une IP).
//    L'Annuaire est public : l'aperçu ne révèle rien qu'on ne puisse lire sur service-public.fr ; il ne dit jamais si
//    l'adresse est déjà inscrite. 23/12 : `ouverte` dit si l'inscription est ouverte à cette adresse (bêta-test).
//  - GET /api/inventaire/acces : inscrit seulement ; ses droits, les produits de chaque droit et leur état, ses
//    demandes d'extension en cours, l'état de la revalidation annuelle.
import type { Config, Context } from "@netlify/functions";
import {
  cleDuDroit, droitCouvre, droitsDesClesPurs, etatRevalidation, perimetresDeLAdresse, produitValide,
  produitsAffiches,
} from "../lib/inventaire-perimetres.mts";
import {
  type Extension, droitsDe, empreinte, indexPourReconnaitre, inscritDeLaSession, ipDe, json, limiteAtteinte, magasin,
  normaliserAdresse, tablePerimetres, traiter,
} from "../lib/inventaire.mts";
import { cleOuverte, communesOuvertes } from "../lib/inventaire-beta.mts";
import { lireCatalogue } from "../lib/inventaire-catalogue.mts";

async function apercu(req: Request, contexte: Context): Promise<Response> {
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  if (await limiteAtteinte(`ip-apercu:${empreinte(ipDe(req, contexte))}`, 60, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  const index = await indexPourReconnaitre(adresse);
  if (!index) return json({ erreur: "annuaire_indisponible" }, 503);
  const [table, cat] = [await tablePerimetres(), await lireCatalogue()];
  const r = perimetresDeLAdresse(index, table, adresse);
  if (r.statut === "verification_manuelle") return json({ statut: "verification_manuelle", perimetres: [] });
  const produit = produitValide(corps.produit) ? corps.produit : null;
  const immediats = r.perimetres.filter((p) => p.acces === "immediat").map((p) => p.cle);
  const beta = communesOuvertes() !== "toutes";
  if (beta && r.perimetres.some((p) => cleOuverte(p.cle))) r.perimetres = r.perimetres.filter((p) => cleOuverte(p.cle));
  return json({
    statut: "reconnue", regle: r.regle, reconnue_par: r.reconnue_par, ...(beta ? { ouverte: r.perimetres.some((p) => cleOuverte(p.cle)) } : {}),
    perimetres: r.perimetres.map(({ fiche: _f, ...p }) => ({ ...p, produits: produitsAffiches(p.cle, table, cat) })),
    ...(produit ? { couvre: droitCouvre(droitsDesClesPurs(immediats, table), produit).couvre } : {}),
  });
}

async function monAcces(req: Request): Promise<Response> {
  const inscrit = await inscritDeLaSession(req);
  if (!inscrit) return json({ statut: "non_inscrit" });
  const droits = await droitsDe(inscrit);
  const [table, cat] = [await tablePerimetres(), await lireCatalogue()];
  const extensions: Omit<Extension, "inscrit">[] = [];
  const store = magasin("inventaire-extensions");
  for (const { key } of (await store.list()).blobs) {
    const e = (await store.get(key, { type: "json" })) as Extension | null;
    if (e && e.inscrit === inscrit.id) { const { inscrit: _i, ...visible } = e; extensions.push(visible); }
  }
  // T8 (décision de la relecture du 09/12) : ce qui a été obtenu hors du périmètre actuel reste listé ; seule la
  // version obtenue à l'époque est téléchargeable, tant qu'elle est conservée (voir inventaire-fichier).
  const horsPerimetre = inscrit.historique.filter((h) => !droitCouvre(droits, h.produit ?? `commune:${h.insee}`, table).couvre)
    .map((h) => ({ produit: h.produit ?? `commune:${h.insee}`, nom: h.nom, le: h.le, version: h.version }));
  return json({
    statut: "inscrit",
    adresse: inscrit.adresse,
    revalidation: etatRevalidation(inscrit, Date.now()),
    droits: droits.filter((d) => d.statut !== "revoque").map((d) => ({
      id: d.id, type: d.type, identifiant: d.identifiant, libelle: d.libelle, statut: d.statut, couches: d.couches, regle: d.source.regle,
      produits: produitsAffiches(cleDuDroit(d), table, cat, inscrit),
    })),
    obtenus_hors_perimetre: horsPerimetre,
    extensions,
  });
}

export default traiter(async (req: Request, contexte: Context) =>
  new URL(req.url).pathname === "/api/acces/apercu"
    ? req.method === "POST" ? apercu(req, contexte) : json({ erreur: "methode" }, 405)
    : monAcces(req));

export const config: Config = { path: ["/api/acces/apercu", "/api/inventaire/acces"], method: ["GET", "POST"] };
