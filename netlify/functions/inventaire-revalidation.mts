// Tâche programmée, chaque nuit (09/12/2026 ; rien si le serveur n'est pas réglé) : revalidation annuelle des inscrits
// (décision T7 de l'utilisateur, PARCOURS.md § 4 bis). Le droit est attaché à l'adresse :
//  - dernière confirmation il y a plus d'un an → un lien de revalidation part à l'adresse ; la revalidation n'est
//    notée « envoyée » que si le mail est vraiment parti (relecture du 09/12 : sans prestataire réglé, rien ne part
//    et l'inscrit n'est pas compté, il le sera la nuit suivante) ;
//  - sans confirmation 30 jours après l'envoi → droits suspendus (pas effacés) ; un clic sur le lien (valable
//    90 jours) ou une nouvelle inscription avec la même adresse les rétablit (`inventaire-confirmation`), après un
//    nouveau contrôle par l'Annuaire du jour.
//  - Suspendu : TOUT est bloqué, déjà obtenu compris (l'adresse n'est plus prouvée). C'est voulu.
// Par lots de 300 inscrits, avec reprise (curseur « revalidation ») ; une erreur sur un inscrit n'arrête pas le lot.
import type { Config } from "@netlify/functions";
import { type Inscrit, envoyerLienDeRevalidation, magasin, modifierJSON, parLots, serveurRegle } from "../lib/inventaire.mts";
import { etatRevalidation, suspendrePourRevalidation } from "../lib/inventaire-perimetres.mts";

export const LOT_REVALIDATION = 300;

export default async () => {
  if (!serveurRegle()) return;
  const inscrits = magasin("inventaire-inscrits");
  const maintenant = Date.now();
  const le = new Date(maintenant).toISOString();
  await parLots("inventaire-inscrits", "revalidation", LOT_REVALIDATION, async (key) => {
    const i = (await inscrits.get(key, { type: "json" })) as Inscrit | null;
    if (!i) return;
    const etat = etatRevalidation(i, maintenant);
    if (etat === "a_envoyer") {
      if (!(await envoyerLienDeRevalidation(i))) return;
    } else if (etat !== "a_suspendre") return;
    // sans passer par enregistrer() : ce n'est pas une activité de l'inscrit
    await modifierJSON<Inscrit, null>("inventaire-inscrits", key, (frais) => {
      if (!frais || etatRevalidation(frais, maintenant) !== etat) return { valeur: null, resultat: null }; // confirmé entre-temps
      if (etat === "a_envoyer") frais.revalidation = { envoyee_le: le };
      else {
        if (frais.droits) frais.droits = suspendrePourRevalidation(frais.droits); // inscrit d'avant : bloqué par `suspendu_le`
        frais.revalidation = { ...frais.revalidation!, suspendu_le: le };
      }
      return { valeur: frais, resultat: null };
    });
  });
};

export const config: Config = { schedule: "@daily" };
