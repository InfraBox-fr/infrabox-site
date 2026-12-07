// Tâche programmée, chaque nuit (PROPOSITION, NON DÉPLOYÉE) : durées de conservation.
// - inactif depuis 23 mois : mail d'avertissement (une fois) ; inactif depuis 2 ans : inscription effacée ;
// - compteurs anti-abus : 1 an au plus.
import type { Config } from "@netlify/functions";
import { DEUX_ANS_MS, type Inscrit, empreinte, envoyerMail, magasin, variable } from "../lib/inventaire.mts";

const MOIS_MS = 30 * 24 * 3600 * 1000;

export default async () => {
  const inscrits = magasin("inventaire-inscrits");
  const maintenant = Date.now();
  const { blobs } = await inscrits.list();
  for (const { key } of blobs) {
    if (key.startsWith("adresse:")) continue;
    const i = (await inscrits.get(key, { type: "json" })) as Inscrit | null;
    if (!i) continue;
    const inactif = maintenant - Date.parse(i.derniere_action);
    if (inactif >= DEUX_ANS_MS) {
      await inscrits.delete(`adresse:${empreinte(i.adresse)}`);
      await inscrits.delete(key);
    } else if (inactif >= DEUX_ANS_MS - MOIS_MS && !i.avertissement_inactivite) {
      await envoyerMail(i.adresse, "Votre inscription à l'Inventaire de ma commune sera effacée dans un mois",
        `Bonjour,\n\nSans visite de votre part d'ici un mois, votre inscription et l'historique de ce que vous avez obtenu ` +
        `seront effacés. Pour les garder, il suffit de revenir sur ${variable("INFRABOX_URL_SITE")}.\n\nInfraBox`);
      i.avertissement_inactivite = new Date().toISOString();
      await inscrits.setJSON(key, i); // sans passer par enregistrer() : l'avertissement n'est pas une activité
    }
  }
  const compteurs = magasin("inventaire-compteurs");
  for (const { key } of (await compteurs.list()).blobs) {
    if (key.startsWith("repoussoir:")) continue;
    const passes = ((await compteurs.get(key, { type: "json" })) || []) as number[];
    if (!passes.some((t) => t > maintenant - 12 * MOIS_MS)) await compteurs.delete(key);
  }
};

export const config: Config = { schedule: "@daily" };
