// Rafraîchissement de l'index de l'Annuaire de l'administration (DILA, API publique sans clé, Licence Ouverte 2.0 —
// « Service-Public.gouv.fr/DILA »). Sert UNIQUEMENT à vérifier une adresse saisie ; aucune adresse n'en est tirée pour
// un autre usage.
//
// 23/12/2026 : une fonction programmée de Netlify est arrêtée au bout de 30 secondes. L'export complet pèse 28 Mo
// (93 769 fiches) et son seul téléchargement a pris 17,6 secondes le 23/12 sur un bon réseau : trop juste, et le premier
// ralentissement laissait le site sans index. La tâche de la nuit (inventaire-annuaire) ne fait donc plus que réveiller
// une fonction d'arrière-plan (inventaire-annuaire-tache-background, 15 minutes au plus), par un appel signé.
import { magasin, notifierLesFondateurs, serveurRegle, signer, urlDuSite } from "./inventaire.mts";
import { type FicheBrute, construireIndex } from "./inventaire-reconnaissance.mts";

const EXPORT =
  "https://api-lannuaire.service-public.fr/api/explore/v2.1/catalog/datasets/api-lannuaire-administration/exports/json" +
  "?select=id,nom,adresse_courriel,pivot,code_insee_commune,siren";
/** Adresse standard de la fonction d'arrière-plan. Constaté sur l'aperçu Netlify de la PR n° 33 (23/12/2026) : avec un
 *  `path` à elle (/api/interne/annuaire), elle répond 404 ; à cette adresse-ci, 202. */
export const CHEMIN_TACHE = "/.netlify/functions/inventaire-annuaire-tache-background";
export const FICHES_MIN = 50_000; // en dessous, l'export est tronqué : l'index en place est gardé

/** Ce que la page des fondateurs montre, sans lire l'index (17 Mo). */
export type EtatAnnuaire = { lu_le: string; fiches: number; domaines: number };

/** Réveille la fonction d'arrière-plan. Vrai si elle a accepté (202). Jeton d'une minute, réservé à cet usage. */
export async function lancerRafraichissement(): Promise<boolean> {
  if (!serveurRegle()) return false;
  const base = (process.env.URL || urlDuSite()).replace(/\/+$/, "");
  try {
    const r = await fetch(base + CHEMIN_TACHE, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${signer({ typ: "tache_annuaire", exp: Date.now() + 60_000 })}` },
    });
    if (r.ok) return true;
    console.error(`[annuaire] tâche refusée (${r.status})`);
  } catch (e) { console.error(`[annuaire] tâche injoignable : ${(e as Error).message}`); }
  return false;
}

/** Le travail lui-même : lit l'export, construit l'index, l'écrit. L'index en place est gardé en cas d'échec. */
export async function rafraichirAnnuaire(): Promise<boolean> {
  try {
    const r = await fetch(EXPORT, { headers: { "user-agent": "client-generique/1.0" }, signal: AbortSignal.timeout(10 * 60_000) });
    if (!r.ok) throw new Error(`Annuaire : ${r.status}`);
    const fiches = (await r.json()) as FicheBrute[];
    if (!Array.isArray(fiches) || fiches.length < FICHES_MIN) throw new Error(`Annuaire : seulement ${fiches?.length} fiches, index gardé`);
    // 09/12 : toutes les fiches d'un domaine sont gardées (fin du « première fiche rencontrée »), avec leur catégorie
    // (commune, EPCI, département, DIR…) ; messageries et fournisseurs d'accès ne sont indexés que par adresse exacte.
    const index = construireIndex(fiches, new Date().toISOString());
    const store = magasin("inventaire-annuaire");
    await store.setJSON("index", index);
    const etat: EtatAnnuaire = { lu_le: index.lu_le, fiches: fiches.length, domaines: Object.keys(index.domaines).length };
    await store.setJSON("etat", etat);
    return true;
  } catch (e) {
    console.error(String(e));
    await notifierLesFondateurs("annuaire");
    return false;
  }
}
