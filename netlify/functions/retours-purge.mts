// Tâche programmée, chaque nuit, dans les trois états du site (28/12/2026) : durées annoncées dans les mentions légales (§ 5).
// - messages du formulaire : effacés après 12 mois ;
// - compteur : les seize parts d'un jour passé deviennent un seul total (avant-hier et plus tôt : plus rien ne s'y ajoute), puis
//   s'effacent ; un arrêt entre les deux se répare la nuit suivante, le total déjà écrit faisant foi ; totaux effacés après 25 mois.
import type { Config } from "@netlify/functions";
import { magasin } from "../lib/inventaire.mts";
import { MAGASIN_MESURE, MAGASIN_RETOURS, MOIS_MESURE, MOIS_RETOURS, type Totaux, additionner, clesParJour, jourDe, moinsDesJours, moinsDesMois, parPaquets } from "../lib/retours.mts";

export default async () => {
  const aujourdhui = jourDe(), messages = magasin(MAGASIN_RETOURS), mesure = magasin(MAGASIN_MESURE);
  const limiteRetours = moinsDesMois(aujourdhui, MOIS_RETOURS), limiteMesure = moinsDesMois(aujourdhui, MOIS_MESURE), hier = moinsDesJours(aujourdhui, 1);
  await parPaquets((await messages.list()).blobs.filter((b) => b.key.split("/")[0] <= limiteRetours), (b) => messages.delete(b.key));
  for (const [jour, { total, parts }] of clesParJour((await mesure.list()).blobs.map((b) => b.key))) {
    if (jour <= limiteMesure) { await parPaquets([...parts, ...(total ? [total] : [])], (c) => mesure.delete(c)); continue; }
    if (jour >= hier || !parts.length) continue;
    if (!total) await mesure.setJSON(`total/${jour}`, additionner(await parPaquets(parts, async (c) => (await mesure.get(c, { type: "json" })) as Totaux | null)), { onlyIfNew: true });
    await parPaquets(parts, (c) => mesure.delete(c));
  }
};

export const config: Config = { schedule: "@daily" };
