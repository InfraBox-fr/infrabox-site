// Tâche programmée, chaque nuit (PROPOSITION, NON DÉPLOYÉE) : index des domaines et adresses de l'Annuaire de
// l'administration (DILA, API publique sans clé, Licence Ouverte 2.0 — « Service-Public.gouv.fr/DILA »).
// Sert UNIQUEMENT à vérifier une adresse saisie ; aucune adresse n'en est tirée pour un autre usage.
import type { Config } from "@netlify/functions";
import { MESSAGERIES_GRAND_PUBLIC, magasin, normaliserAdresse, notifierLesFondateurs } from "../lib/inventaire.mts";

const EXPORT =
  "https://api-lannuaire.service-public.fr/api/explore/v2.1/catalog/datasets/api-lannuaire-administration/exports/json" +
  "?select=id,nom,adresse_courriel";

export default async () => {
  try {
    const r = await fetch(EXPORT, { headers: { "user-agent": "client-generique/1.0" } });
    if (!r.ok) throw new Error(`Annuaire : ${r.status}`);
    const fiches = (await r.json()) as { id: string; nom: string; adresse_courriel: string | null }[];
    const domaines: Record<string, string> = {}, adresses: Record<string, string> = {};
    for (const f of fiches) {
      for (const brute of (f.adresse_courriel || "").split(/[;,\s]+/)) {
        const a = normaliserAdresse(brute);
        if (!a) continue;
        adresses[a] = f.id;
        const d = a.slice(a.lastIndexOf("@") + 1);
        if (!MESSAGERIES_GRAND_PUBLIC.has(d)) domaines[d] ??= f.id;
      }
    }
    if (fiches.length < 50_000) throw new Error(`Annuaire : seulement ${fiches.length} fiches, index gardé`);
    await magasin("inventaire-annuaire").setJSON("index", { lu_le: new Date().toISOString(), domaines, adresses });
  } catch (e) {
    console.log(String(e));
    await notifierLesFondateurs("annuaire");
  }
};

export const config: Config = { schedule: "@daily" };
