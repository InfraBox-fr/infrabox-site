// POST /.netlify/functions/inventaire-annuaire-tache-background — fonction D'ARRIÈRE-PLAN (15 minutes au plus ; Netlify répond 202 tout de suite) : relit
// l'Annuaire et refait l'index. Appelée par la tâche de la nuit et par la page des fondateurs, avec un jeton signé d'une
// minute ; sans lui, rien n'est lu. Arrière-plan : `background: true`, et le suffixe « -background » du nom de fichier,
// l'ancienne façon de le demander, toujours reconnue par Netlify.
import type { Config } from "@netlify/functions";
import { type TypeJeton, serveurRegle, verifier } from "../lib/inventaire.mts";
import { rafraichirAnnuaire } from "../lib/annuaire-rafraichir.mts";

export default async (req: Request): Promise<void> => {
  if (!serveurRegle()) return;
  const jeton = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!verifier<{ typ: TypeJeton; exp: number }>(jeton, ["tache_annuaire"])) { console.error("[annuaire] appel non signé, ignoré"); return; }
  await rafraichirAnnuaire();
};

// Pas de `path` : sur Netlify, une adresse personnalisée rend cette fonction introuvable (voir annuaire-rafraichir.mts).
export const config = { background: true } as Config;
