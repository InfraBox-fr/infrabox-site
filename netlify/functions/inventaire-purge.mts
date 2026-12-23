// Tâche programmée, chaque nuit : durées de conservation. Serveur non réglé (bêta ouverte) : rien à faire.
// - inactif depuis 23 mois : mail d'avertissement (une fois) ; inactif depuis 2 ans : inscription effacée ;
// - compteurs anti-abus : 1 an au plus ;
// - adresses hors Annuaire jamais vérifiées : 7 jours (décision du 07/12) ;
// - anciennes empreintes du repoussoir (supprimé le 07/12) : effacées ;
// - demandes d'extension de périmètre : effacées 30 jours après la décision (09/12, R7) ;
// - liens créés par les fondateurs et jamais ouverts : effacés à leur échéance, 14 jours (23/12) ;
// - jetons consommés (usage unique, relecture du 09/12) : effacés une fois expirés.
// Inscrits : par lots de 500 avec reprise (curseur « purge »), une erreur sur un inscrit n'arrête pas le lot ;
// l'avertissement n'est noté que si le mail est parti. Les autres magasins sont petits et parcourus en entier.
import type { Config } from "@netlify/functions";
import {
  type AVerifier, DEUX_ANS_MS, type Extension, type Inscrit, type Invitation, SEPT_JOURS_MS, effacerExtensionsDe, empreinte, envoyerMail,
  magasin, parLots, retirerDeLaFile, serveurRegle, urlDuSite,
} from "../lib/inventaire.mts";
import { produitDe } from "../lib/inventaire-perimetres.mts";

const MOIS_MS = 30 * 24 * 3600 * 1000;

export default async () => {
  if (!serveurRegle()) return;
  const inscrits = magasin("inventaire-inscrits");
  const maintenant = Date.now();
  await parLots("inventaire-inscrits", "purge", 500, async (key) => {
    const i = (await inscrits.get(key, { type: "json" })) as Inscrit | null;
    if (!i) return;
    const inactif = maintenant - Date.parse(i.derniere_action);
    if (inactif >= DEUX_ANS_MS) {
      for (const e of i.en_attente) await retirerDeLaFile(produitDe(e), e.motif === "photos", i.id);
      await inscrits.delete(`adresse:${empreinte(i.adresse)}`);
      await inscrits.delete(key);
      await effacerExtensionsDe(i.id);
    } else if (inactif >= DEUX_ANS_MS - MOIS_MS && !i.avertissement_inactivite) {
      const parti = await envoyerMail(i.adresse, "Votre inscription à l'Inventaire de ma commune sera effacée dans un mois",
        `Bonjour,\n\nSans visite de votre part d'ici un mois, votre inscription et l'historique de ce que vous avez obtenu ` +
        `seront effacés. Pour les garder, il suffit de revenir sur ${urlDuSite()}.\n\nInfraCarto`);
      if (!parti) return;
      i.avertissement_inactivite = new Date().toISOString();
      await inscrits.setJSON(key, i); // sans passer par enregistrer() : l'avertissement n'est pas une activité
    }
  });
  const compteurs = magasin("inventaire-compteurs");
  for (const { key } of (await compteurs.list()).blobs) {
    if (key.startsWith("repoussoir:")) { await compteurs.delete(key); continue; }
    const passes = ((await compteurs.get(key, { type: "json" })) || []) as number[];
    if (!passes.some((t) => t > maintenant - 12 * MOIS_MS)) await compteurs.delete(key);
  }
  const aVerifier = magasin("inventaire-a-verifier");
  for (const { key } of (await aVerifier.list()).blobs) {
    const v = (await aVerifier.get(key, { type: "json" })) as AVerifier | null;
    if (!v || maintenant - Date.parse(v.demande_le) >= SEPT_JOURS_MS) await aVerifier.delete(key);
  }
  const invitations = magasin("inventaire-invitations");
  for (const { key } of (await invitations.list()).blobs) {
    const i = (await invitations.get(key, { type: "json" })) as Invitation | null;
    if (!i || i.exp < maintenant) await invitations.delete(key);
  }
  const extensions = magasin("inventaire-extensions");
  for (const { key } of (await extensions.list()).blobs) {
    const e = (await extensions.get(key, { type: "json" })) as Extension | null;
    if (!e || (e.decision && maintenant - Date.parse(e.decision.le) >= MOIS_MS)) await extensions.delete(key);
  }
  const jetons = magasin("inventaire-jetons");
  for (const { key } of (await jetons.list()).blobs) {
    const j = (await jetons.get(key, { type: "json" })) as { exp: number } | null;
    if (!j || j.exp < maintenant) await jetons.delete(key);
  }
};

export const config: Config = { schedule: "@daily" };
