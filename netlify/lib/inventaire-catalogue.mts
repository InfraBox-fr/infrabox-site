// Le catalogue des inventaires et la lecture des fichiers (23/12/2026).
// Deux sources : le magasin « inventaire-catalogue » (catalogue.json et fichiers, publiés par l'équipe), et le repli
// livré avec le code : les fichiers du dossier site/ embarqués avec les fonctions (`included_files` de netlify.toml).
// Le magasin l'emporte, produit par produit : rien n'est à y écrire pour que Pertuis soit « prête ».
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { magasin } from "./inventaire.mts";
import type { EntreeCatalogue } from "./inventaire-perimetres.mts";

/** Préfixe d'un fichier livré avec le code ; toute autre valeur est une clé du magasin « inventaire-catalogue ». */
const LIVRE = "livre:";
/** Les seuls fichiers livrés (liste fermée : aucun chemin ne vient d'une requête). */
export const FICHIERS_LIVRES = {
  "pertuis-multicouches.kmz": "application/vnd.google-earth.kmz",
  "inventaire-pertuis.csv": "text/csv; charset=utf-8",
} as const;
export type FichierLivre = keyof typeof FICHIERS_LIVRES;
/** Les mêmes objets, un thème par fichier (30/12/2026, outils/inventaire_par_theme.py), pour la page d'un thème : même règle que les
 *  fichiers entiers, sinon ils les donneraient morceau par morceau une fois l'inscription en service. Seule fichiers-publics les sert. */
export const FICHIERS_PAR_THEME: Record<string, string> = Object.fromEntries(["arbres", "candelabres", "passages-pietons", "panneaux"].flatMap((t) => [
  [`inventaires/84089/${t}.kmz`, "application/vnd.google-earth.kmz"], [`inventaires/84089/${t}.csv`, "text/csv; charset=utf-8"], [`inventaires/84089/${t}.json`, "application/json"]]).concat([["inventaires/84089/arbres-par-voie.csv", "text/csv; charset=utf-8"]]));

export type EntreeComplete = EntreeCatalogue & { versions?: Record<string, { fichier: string; fichier_csv?: string }> };
/** Comptes vérifiés dans le KMZ et dans le CSV par outils/essais-beta-pertuis.mjs. */
export const CATALOGUE_LIVRE: Record<string, EntreeComplete> = {
  "commune:84089": {
    nom: "Pertuis", insee: "84089", releve: "novembre 2026", version: "2026-11", etabli_le: "2026-11-30",
    fichier: `${LIVRE}pertuis-multicouches.kmz`, fichier_csv: `${LIVRE}inventaire-pertuis.csv`,
    couches: { "panneaux de police": 1786, "candélabres": 1047, "passages piétons": 464, "arbres au bord des voies": 6255 },
  },
};

export async function lireCatalogue(): Promise<Record<string, EntreeComplete>> {
  const publie = ((await magasin("inventaire-catalogue").get("catalogue.json", { type: "json" })) || {}) as Record<string, EntreeComplete>;
  const livre = Object.fromEntries(Object.entries(CATALOGUE_LIVRE)
    // une ancienne entrée publiée sous le seul code INSEE l'emporte aussi
    .filter(([produit, e]) => !(produit in publie) && !(e.insee && e.insee in publie)));
  return { ...livre, ...publie };
}

/** Où chercher les fichiers embarqués : à la racine du paquet de la fonction (`included_files` y garde les chemins du
 *  dépôt), sinon en remontant depuis ce module (exécution locale, autre découpage du paquet). */
function dossiersPossibles(): string[] {
  const dossiers = [process.cwd(), process.env.LAMBDA_TASK_ROOT || ""];
  try {
    let d = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 5; i++) { dossiers.push(d); d = path.dirname(d); }
  } catch { /* module sans adresse de fichier */ }
  return [...new Set(dossiers.filter(Boolean))];
}
export async function lireFichierLivre(nom: string): Promise<Uint8Array<ArrayBuffer> | null> {
  for (const d of dossiersPossibles()) {
    try { return new Uint8Array(await readFile(path.join(d, "site", nom))); } catch { /* dossier suivant */ }
  }
  console.error(`[catalogue] fichier livré introuvable : ${nom}`);
  return null;
}

/** Le contenu d'un fichier du catalogue (magasin ou livré), ou null. */
export async function lireFichier(cle: string | undefined): Promise<ArrayBuffer | Uint8Array<ArrayBuffer> | null> {
  if (!cle) return null;
  if (!cle.startsWith(LIVRE)) return (await magasin("inventaire-catalogue").get(cle, { type: "arrayBuffer" })) as ArrayBuffer | null;
  const nom = cle.slice(LIVRE.length);
  return Object.hasOwn(FICHIERS_LIVRES, nom) ? lireFichierLivre(nom) : null;
}
