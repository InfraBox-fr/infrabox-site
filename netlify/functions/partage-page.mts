// GET /commune/84089-pertuis (ou /commune/84089) — l'adresse d'une commune à envoyer à un collègue (28/12/2026).
// Les messageries y lisent le titre, la phrase et l'image de la commune ; le navigateur passe aussitôt à /#commune=84089, avec
// ou sans script. Code inconnu : l'accueil. Rien de l'adresse n'est recopié : tout vient des fichiers du site.
import type { Config } from "@netlify/functions";
import { CE_QU_IL_Y_A } from "../../site/accueil/partage.mjs";
import { type Apercu, apercuDe, EN_CACHE, origineDe, versAilleurs } from "../lib/partage.mts";

const texte = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(a: Apercu, origine: string): string {
  const titre = `${a.nom} (${a.dep})\u00a0: les données de votre commune, en deux clics`;
  const phrase = `${CE_QU_IL_Y_A[0].toUpperCase()}${CE_QU_IL_Y_A.slice(1)}. Gratuit.`;
  const legende = [`${a.nom}, ${a.situation}`, ...a.chiffres.map((x) => `${x.nombre} ${x.nom}`), ...(a.osm ? ["© contributeurs OpenStreetMap"] : [])].join(" ; ");
  const og = (nom: string, valeur: string) => `<meta property="og:${nom}" content="${texte(valeur)}">`;
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${texte(`${a.nom} — InfraCarto`)}</title>
<meta name="description" content="${texte(phrase)}">
${og("type", "website")}${og("site_name", "InfraCarto")}${og("locale", "fr_FR")}
${og("title", titre)}
${og("description", phrase)}
${og("url", origine + a.chemin)}
${og("image", origine + a.image)}
${og("image:type", "image/png")}${og("image:width", "1200")}${og("image:height", "630")}
${og("image:alt", legende)}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${texte(titre)}">
<meta name="twitter:description" content="${texte(phrase)}">
<meta name="twitter:image" content="${texte(origine + a.image)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script>location.replace(${JSON.stringify(a.ancre)})</script>
<noscript><meta http-equiv="refresh" content="0;url=${texte(a.ancre)}"></noscript>
<style>body{margin:0;padding:24px 16px;background:#0f172a;color:#cbd5e1;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}h1{margin:0;color:#fff;font-size:34px;line-height:1.1;font-weight:900}a{color:#7dd3fc}</style>
</head>
<body>
<h1>${texte(a.nom)}</h1>
<p>${texte(a.situation)}</p>
<p><a href="${texte(a.ancre)}">Ouvrir la page de la commune sur InfraCarto</a></p>
</body>
</html>
`;
}

export default async (req: Request): Promise<Response> => {
  const [, code, nom] = /^\/commune\/(\d{5}|2[ab]\d{3})(?:-([^/]*))?\/?$/i.exec(new URL(req.url).pathname) ?? [];
  let a: Apercu | null = null;
  try { a = code ? await apercuDe(code) : null; } catch (e) { console.error("[partage] fichier illisible", e); }
  if (!a) return versAilleurs("/");
  if (nom !== undefined && `/commune/${a.code}-${nom}` !== a.chemin) return versAilleurs(a.chemin);         // nom faux ou d'une autre commune
  return new Response(req.method === "HEAD" ? null : page(a, origineDe(req)), { headers: { ...EN_CACHE, "content-type": "text/html; charset=utf-8" } });
};

export const config: Config = { path: ["/commune", "/commune/*"] };
