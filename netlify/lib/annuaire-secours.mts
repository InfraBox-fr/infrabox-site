// Index de secours de l'Annuaire, livré avec le code (23/12/2026) : la reconnaissance des communes du bêta-test marche
// dès la mise en service, sans attendre que l'export complet de l'Annuaire ait été lu (inventaire-annuaire), et sans
// lire l'index complet (17 Mo) pour elles.
//
// Contenu : le domaine de la mairie et l'identifiant public de sa fiche, relevés à la main dans l'Annuaire de
// l'administration (Service-Public.gouv.fr/DILA, Licence Ouverte 2.0). JAMAIS une adresse électronique entière ni un nom
// de personne : `adresses` reste vide. Vérifié sur l'export complet du 23/12/2026 : ce domaine n'est porté que par des
// fiches de cette commune (mairie, police municipale, France services).
//
// Ajouter une commune : relever sa fiche « Mairie - … » sur l'Annuaire, vérifier que le domaine n'est ni une messagerie
// ni partagé avec une autre collectivité, ajouter une entrée. `outils/essais-beta-pertuis.mjs` contrôle la forme.
import type { FicheIndex, IndexAnnuaire } from "./inventaire-reconnaissance.mts";
import { cleOuverte } from "./inventaire-beta.mts";

type Secours = { domaine: string; id: string; fiche: FicheIndex };
export const RELEVE_LE = "2026-12-23T00:00:00.000Z";
export const SECOURS: Secours[] = [
  { domaine: "mairie-pertuis.fr", id: "fba2f768-6d90-4892-8e64-e2d5cd82defa",
    fiche: { nom: "Mairie - Pertuis", categorie: "commune", types: ["mairie"], insee: ["84089"], siren: "218400893" } },
];

/** L'index de secours, réduit aux communes ouvertes à l'inscription. */
export function indexDeSecours(): IndexAnnuaire {
  const index: IndexAnnuaire = { lu_le: RELEVE_LE, version: 2, domaines: {}, adresses: {}, fiches: {} };
  for (const s of SECOURS) {
    if (!cleOuverte(`commune:${s.fiche.insee[0]}`)) continue;
    index.domaines[s.domaine] = [s.id];
    index.fiches[s.id] = s.fiche;
  }
  return index;
}
