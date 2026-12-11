// POST /api/inventaire/confirmation {jeton} (PROPOSITION, NON DÉPLOYÉE).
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
import type { Config } from "@netlify/functions";
import {
  type Inscrit, type Regle, type TypeJeton, consommerJeton, cookieDeSession, droitsDe, droitsDesCles, empreinte,
  indexAnnuaire, inscritDeLaSession, json, magasin, modifierJSON, nouvelId, normaliserAdresse, notifierLesFondateurs, retirerDeLaFile,
  tablePerimetres, tablePerimetresOuNull, traiter, verifier,
} from "../lib/inventaire.mts";
import { type Droit, droitCouvre, fusionnerDroits, perimetresDeLAdresse, produitDe, retablirApresRevalidation } from "../lib/inventaire-perimetres.mts";

type Charge = {
  typ: TypeJeton; jti?: string; id?: string; exp: number;
  adresse: string; regle: Regle; fiche: string; prospection_refusee: boolean; lue_le: string;
  perimetres?: string[]; verifie_par?: string;
};

const REGLES_ANNUAIRE = new Set(["domaine", "adresse_exacte", "reprise"]);

export default traiter(async (req: Request) => {
  let corps: { jeton?: string };
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  const c = verifier<Charge>(corps.jeton, ["confirmation", "revalidation"]);
  if (!c || typeof c.jti !== "string" || normaliserAdresse(c.adresse) !== c.adresse) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  if (!(await consommerJeton(c.jti, c.exp))) {
    // double clic, ou lien rouvert depuis le même navigateur déjà connecté : pas une erreur ; sinon refus
    const deja = await inscritDeLaSession(req);
    if (deja && deja.adresse === c.adresse) return json({ statut: "inscrit", adresse: deja.adresse });
    return json({ erreur: "lien_deja_utilise" }, 400);
  }

  const parAdresse = magasin("inventaire-inscrits");
  const cle = `adresse:${empreinte(c.adresse)}`;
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
  const [index, table] = [await indexAnnuaire(), await tablePerimetresOuNull()];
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
    frais.confirme_le = maintenant;
    frais.derniere_action = maintenant;
    delete frais.revalidation;
    delete frais.avertissement_inactivite;
    return { valeur: frais, resultat: frais };
  });
  if (!resultat) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  for (const e of retirees) await retirerDeLaFile(produitDe(e), e.motif === "photos", id);
  if (nouveau) await notifierLesFondateurs("inscription");
  return json({ statut: "inscrit", adresse: resultat.adresse }, 200, { "set-cookie": cookieDeSession(id) });
});

export const config: Config = { path: "/api/inventaire/confirmation", method: "POST" };
