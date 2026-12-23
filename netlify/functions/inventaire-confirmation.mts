// POST /api/inventaire/confirmation {jeton, poste_partage?, prospection_acceptee?}
// Appelé par le bouton « Confirmer » de la page (pas au simple chargement du lien : les robots de messagerie l'ouvrent).
// Crée l'inscription (ou retrouve celle de la même adresse) et pose le cookie de session de 6 mois.
// 09/12 : écrit les droits portés par le jeton (fusionnés sans doublon chez un inscrit existant) ; toute
// confirmation vaut revalidation annuelle (droits suspendus faute de revalidation : rétablis). Le jeton de
// revalidation (typ « revalidation », envoyé par `inventaire-revalidation`) passe par la même page.
// Relecture du 09/12 :
//  - jetons typés (« confirmation » ou « revalidation » ; un cookie de session ou un jeton sans type est refusé) et à
//    usage unique (`jti` consommé : un lien rejoué, par exemple après une révocation, ne recrée rien ; un double clic
//    depuis le navigateur déjà connecté à cette adresse rend simplement « inscrit ») ;
//  - un droit révoqué ou suspendu par décision n'est jamais rétabli par une confirmation ;
//  - à chaque confirmation, les droits tirés de l'Annuaire (domaine, adresse exacte, reprise) sont confrontés à
//    l'Annuaire du jour : ceux que l'adresse ne prouve plus sont suspendus (`annuaire`) et leur file purgée.
//    Si l'index ou la table manque, ce contrôle est sauté (on ne suspend pas sur une panne).
// 23/12 (bêta-test) :
//  - jeton « invitation » (lien créé par un fondateur, 14 jours) : ne vaut que tant que sa fiche existe dans le magasin
//    « inventaire-invitations » (annulé, remplacé ou déjà ouvert : refusé) ; la personne invitée n'a rien coché avant,
//    son accord à la prospection se lit donc ici (`prospection_acceptee`, faux par défaut) ;
//  - seuls les périmètres ouverts à l'inscription sont accordés ; s'il n'en reste aucun, `403 commune_pas_ouverte`,
//    sans rien garder ni user le lien. Un lien sans périmètre n'est admis que sur décision de l'équipe ;
//  - `poste_partage` : choix fait à l'écran de confirmation, sur le poste même (à défaut, celui de l'inscription) ;
//  - si une panne survient après la consommation du lien, il redevient utilisable.
import type { Config } from "@netlify/functions";
import {
  type Inscrit, type Invitation, type Regle, type TypeJeton, cleLienAEnvoyer, consommerJeton, cookieDeSession, droitsDe, droitsDesCles,
  empreinte, indexAnnuaire, inscritDeLaSession, json, magasin, modifierJSON, nouvelId, normaliserAdresse, notifierLesFondateurs,
  refusPasOuverte, rendreJeton, retirerDeLaFile, tablePerimetres, tablePerimetresOuNull, traiter, verifier,
} from "../lib/inventaire.mts";
import { cleOuverte, communesOuvertes } from "../lib/inventaire-beta.mts";
import { type Droit, droitCouvre, fusionnerDroits, perimetresDeLAdresse, produitDe, retablirApresRevalidation } from "../lib/inventaire-perimetres.mts";

type Charge = {
  typ: TypeJeton; jti?: string; id?: string; exp: number;
  adresse: string; regle: Regle; fiche: string; prospection_refusee: boolean; lue_le: string;
  perimetres?: string[]; verifie_par?: string; poste_partage?: boolean;
};
type Corps = { jeton?: string; poste_partage?: unknown; prospection_acceptee?: unknown };

const REGLES_ANNUAIRE = new Set(["domaine", "adresse_exacte", "reprise"]);

export default traiter(async (req: Request) => {
  let corps: Corps;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (!corps || typeof corps !== "object") return json({ erreur: "requete_invalide" }, 400);
  const c = verifier<Charge>(typeof corps.jeton === "string" ? corps.jeton : null, ["confirmation", "invitation", "revalidation"]);
  if (!c || typeof c.jti !== "string" || normaliserAdresse(c.adresse) !== c.adresse) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  if (c.typ !== "revalidation" && communesOuvertes() !== "toutes") {
    const demandes = Array.isArray(c.perimetres) ? c.perimetres : [];
    c.perimetres = demandes.filter(cleOuverte);
    const decisionDeLEquipe = !demandes.length && c.regle === "verification_manuelle";
    if (!c.perimetres.length && !decisionDeLEquipe) return refusPasOuverte();
  }
  const postePartage = typeof corps.poste_partage === "boolean" ? corps.poste_partage : c.poste_partage === true;
  if (!(await consommerJeton(c.jti, c.exp))) {
    // double clic, ou lien rouvert depuis le même navigateur déjà connecté : pas une erreur ; sinon refus
    const deja = await inscritDeLaSession(req);
    if (deja && deja.adresse === c.adresse) return json({ statut: "inscrit", adresse: deja.adresse });
    return json({ erreur: "lien_deja_utilise" }, 400);
  }
  try { return await confirmer(c as Charge & { jti: string }, corps, postePartage); } catch (e) {
    await rendreJeton(c.jti).catch(() => {}); // panne : l'agent pourra cliquer de nouveau sur le même lien
    throw e;
  }
});

async function confirmer(c: Charge & { jti: string }, corps: Corps, postePartage: boolean): Promise<Response> {
  const cleAdresse = empreinte(c.adresse);
  if (c.typ === "invitation") {
    const i = (await magasin("inventaire-invitations").get(cleAdresse, { type: "json" })) as Invitation | null;
    if (!i || i.id !== c.jti) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  }
  const parAdresse = magasin("inventaire-inscrits");
  const cle = `adresse:${cleAdresse}`;
  const idExistant = (await parAdresse.get(cle)) as string | null;
  let inscrit = idExistant ? ((await parAdresse.get(idExistant, { type: "json" })) as Inscrit | null) : null;
  const maintenant = new Date().toISOString();
  let nouveau = false;

  let nouveaux: Droit[] = [];
  if (c.typ === "revalidation") {
    // Le droit est attaché à l'adresse : le lien ne vaut que pour l'inscrit de cette adresse.
    if (!inscrit || inscrit.id !== c.id) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  } else {
    if (!inscrit) {
      nouveau = true;
      inscrit = {
        id: nouvelId(), adresse: c.adresse, inscrit_le: maintenant, derniere_action: maintenant,
        preuve: { regle: c.regle, fiche_annuaire: c.fiche, lue_le: c.lue_le },
        prospection_refusee: c.prospection_refusee, historique: [], en_attente: [], droits: [],
      };
      await parAdresse.setJSON(inscrit.id, inscrit);
      await parAdresse.set(cle, inscrit.id);
    }
    const source: Droit["source"] = c.regle === "verification_manuelle"
      ? { regle: "verification_manuelle", lue_le: c.lue_le, ...(c.verifie_par ? { verifie_par: c.verifie_par } : {}) }
      : { regle: c.regle, lue_le: c.lue_le, fiche_annuaire: c.fiche };
    nouveaux = droitsDesCles(Array.isArray(c.perimetres) ? c.perimetres : [], await tablePerimetres(), source);
    await droitsDe(inscrit); // reprise d'un inscrit d'avant, avant la fusion
  }

  // Ce que l'adresse prouve aujourd'hui (null : index ou table absents, pas de contrôle)
  const [index, table] = [await indexAnnuaire(c.adresse), await tablePerimetresOuNull()];
  const prouves = index && table ? perimetresDeLAdresse(index, table, c.adresse) : null;
  const clesProuvees = new Set(prouves?.statut === "reconnue" ? prouves.perimetres.filter((p) => p.acces === "immediat").map((p) => p.cle) : []);
  const cleDuDroit = (d: Droit) => (d.type === "reseau" ? "reseau:rrn" : `${d.type}:${d.identifiant}`);

  const id = inscrit.id;
  let retirees: Inscrit["en_attente"] = [];
  const resultat = await modifierJSON<Inscrit, Inscrit | null>("inventaire-inscrits", id, (frais) => {
    if (!frais) return { valeur: null, resultat: null };
    let droits = retablirApresRevalidation(fusionnerDroits(frais.droits ?? [], nouveaux));
    if (prouves) {
      droits = droits.map((d) => (d.statut === "actif" && REGLES_ANNUAIRE.has(d.source.regle) && !clesProuvees.has(cleDuDroit(d))
        ? { ...d, statut: "suspendu" as const, suspendu_pour: "annuaire" as const } : d));
      // les demandes en file que plus aucun droit actif ne couvre sont retirées (décision défaite)
      retirees = frais.en_attente.filter((e) => !droitCouvre(droits, produitDe(e), table!).couvre);
      frais.en_attente = frais.en_attente.filter((e) => !retirees.includes(e));
    }
    frais.droits = droits;
    // La case vue à la confirmation a le dernier mot, dans les deux sens : décochée, elle vaut refus.
    if (typeof corps.prospection_acceptee === "boolean") frais.prospection_refusee = !corps.prospection_acceptee;
    frais.confirme_le = maintenant;
    frais.derniere_action = maintenant;
    delete frais.revalidation;
    delete frais.avertissement_inactivite;
    return { valeur: frais, resultat: frais };
  });
  if (!resultat) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  for (const e of retirees) await retirerDeLaFile(produitDe(e), e.motif === "photos", id);
  // ce qui attendait dans la page des fondateurs pour cette adresse n'a plus d'objet
  await magasin("inventaire-invitations").delete(cleAdresse);
  await magasin("inventaire-a-verifier").delete(cleLienAEnvoyer(c.adresse));
  if (nouveau) await notifierLesFondateurs("inscription");
  return json({ statut: "inscrit", adresse: resultat.adresse }, 200, { "set-cookie": cookieDeSession(id, postePartage) });
}

export const config: Config = { path: "/api/inventaire/confirmation", method: "POST" };
