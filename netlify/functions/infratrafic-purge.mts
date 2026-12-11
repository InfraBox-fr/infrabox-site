// Tâche programmée, chaque nuit (PROPOSITION, NON DÉPLOYÉE) : efface les demandes d'accès à InfraTrafic jamais
// confirmées au bout de 7 jours (et les décisions restées à mi-chemin), même si personne n'ouvre la liste.
// Planification par la configuration de la fonction ci-dessous (netlify.toml n'est pas touché).
import type { Config } from "@netlify/functions";
import { purgerDemandes, serveurRegle } from "./infratrafic-acces.mts";

export default async () => {
  if (!serveurRegle()) return;
  await purgerDemandes();
};

export const config: Config = { schedule: "@daily" };
