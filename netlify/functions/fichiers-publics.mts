// GET /pertuis-multicouches.kmz et /inventaire-pertuis.csv — les anciennes adresses publiques du fichier de Pertuis
// (23/12/2026), et /inventaires/84089/… : les mêmes objets, un thème par fichier (30/12/2026). Une fonction passe avant le fichier statique de même adresse :
//  - serveur non réglé (bêta ouverte) : le fichier est servi à tous, sans inscription ;
//  - serveur réglé : `410`, avec le chemin de l'inscription ; le fichier passe par /api/inventaire/fichier.
// Les fichiers restent dans site/ pour qu'une copie locale du site, sans fonctions, donne aussi les fichiers.
// X-Robots-Tag : pendant le bêta-test, rien dans les moteurs de recherche ; à retirer avec la règle « /* » de netlify.toml.
import type { Config } from "@netlify/functions";
import { serveurRegle } from "../lib/inventaire.mts";
import { FICHIERS_LIVRES, FICHIERS_PAR_THEME, lireFichierLivre } from "../lib/inventaire-catalogue.mts";

const PUBLICS: Record<string, string> = { ...FICHIERS_LIVRES, ...FICHIERS_PAR_THEME };

const page = (texte: string, statut: number) => new Response(
  `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">` +
  `<title>InfraCarto</title><body style="font:1rem/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">${texte}</h1>` +
  `<p><a href="/#mon-acces">Ouvrir « Mon accès »</a></p></body></html>`,
  { status: statut, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });

export default async (req: Request): Promise<Response> => {
  const nom = new URL(req.url).pathname.replace(/^\/+|\/+$/g, "");
  if (!Object.hasOwn(PUBLICS, nom)) return page("Ce fichier n'existe pas.", 404);
  if (serveurRegle()) return page("L'inventaire de Pertuis est réservé aux agents inscrits : l'inscription est gratuite.", 410);
  const contenu = await lireFichierLivre(nom);
  if (!contenu) return page("Ce fichier n'est pas disponible pour le moment.", 503);
  return new Response(req.method === "HEAD" ? null : contenu, {
    headers: { "content-type": PUBLICS[nom], "content-length": String(contenu.byteLength), "cache-control": "public, max-age=0, must-revalidate",
      "x-robots-tag": "noindex, nofollow" },
  });
};

// En toutes lettres : Netlify lit cette liste sans exécuter le fichier. outils/essais-themes.mjs vérifie qu'elle est complète.
export const config: Config = { path: ["/pertuis-multicouches.kmz", "/inventaire-pertuis.csv",
  "/inventaires/84089/arbres.kmz", "/inventaires/84089/arbres.csv", "/inventaires/84089/arbres.json", "/inventaires/84089/arbres-par-voie.csv",
  "/inventaires/84089/candelabres.kmz", "/inventaires/84089/candelabres.csv", "/inventaires/84089/candelabres.json",
  "/inventaires/84089/passages-pietons.kmz", "/inventaires/84089/passages-pietons.csv", "/inventaires/84089/passages-pietons.json",
  "/inventaires/84089/panneaux.kmz", "/inventaires/84089/panneaux.csv", "/inventaires/84089/panneaux.json"] };
