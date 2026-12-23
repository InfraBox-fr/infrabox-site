// Tâche programmée, chaque nuit : demande la relecture de l'Annuaire de l'administration. Le travail (28 Mo à lire) est
// fait par la fonction d'arrière-plan `inventaire-annuaire-tache-background` : une fonction programmée n'a que
// 30 secondes (voir netlify/lib/annuaire-rafraichir.mts, 23/12/2026). Serveur non réglé : rien n'est lu.
import type { Config } from "@netlify/functions";
import { notifierLesFondateurs, serveurRegle } from "../lib/inventaire.mts";
import { lancerRafraichissement } from "../lib/annuaire-rafraichir.mts";

export default async () => {
  if (!serveurRegle()) return;
  if (!(await lancerRafraichissement())) await notifierLesFondateurs("annuaire");
};

export const config: Config = { schedule: "@daily" };
