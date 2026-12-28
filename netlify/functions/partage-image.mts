// GET /apercu/84089-1a2b3c4d.png — l'image d'aperçu d'une commune, 1200 × 630, dessinée à la première demande puis gardée par le
// réseau de Netlify (28/12/2026). La fin de l'adresse change avec les chiffres : une messagerie ne garde pas une image périmée.
// Ancienne fin : l'image du jour. Code inconnu ou dessin impossible : l'image de tout le site. Jamais d'erreur.
import type { Config } from "@netlify/functions";
import { type Apercu, apercuDe, EN_CACHE, IMAGE_GENERALE, versAilleurs } from "../lib/partage.mts";
import { dessiner } from "../lib/partage-image.mts";

export default async (req: Request): Promise<Response> => {
  const chemin = new URL(req.url).pathname, [, code] = /^\/apercu\/(\d{5}|2[ab]\d{3})(?:-[^/]*)?$/i.exec(chemin) ?? [];
  let a: Apercu | null = null;
  try {
    a = code ? await apercuDe(code) : null;
    if (!a) return versAilleurs(IMAGE_GENERALE);
    if (chemin !== a.image) return versAilleurs(a.image);
    const image = req.method === "HEAD" ? null : await dessiner(a);
    return new Response(image, { headers: { ...EN_CACHE, "cache-control": "public, max-age=86400", "content-type": "image/png" } });
  } catch (e) {
    console.error("[partage] image impossible", e);
    return new Response(null, { status: 302, headers: { location: IMAGE_GENERALE, "cache-control": "no-store" } });       // on réessaiera
  }
};

export const config: Config = { path: "/apercu/*" };
