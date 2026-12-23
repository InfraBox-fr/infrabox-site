// Accès au module InfraTrafic (site/modules/infratrafic/). PROPOSITION, NON DÉPLOYÉE.
//
// Règle (11/12/2026) : tout inscrit InfraCarto ACTIF (droits non suspendus par la revalidation annuelle) a accès à
// InfraTrafic, quel que soit son périmètre. Les autres font une demande décrite (description obligatoire de la
// structure ou de la personne), examinée à la main.
//
//   GET  /api/inventaire/infratrafic          → {mode: "demonstration"} tant que le serveur n'est pas réglé ;
//                                               sinon {acces: "inscrit" | "suspendu" | "non_inscrit"} (cookie de session).
//   POST {action: "demander", adresse, description, piege}
//        → adresse reconnue (Annuaire ou table des périmètres) : lien d'inscription InfraCarto ordinaire, avec les seuls
//          périmètres immédiats (l'accès à InfraTrafic ne dépend pas du périmètre) ;
//        → sinon la demande est rangée, non confirmée, et un lien de confirmation (jeton typé, 24 h) part à l'adresse.
//   POST {action: "confirmer", jeton}         → la demande devient « à examiner » ; les fondateurs sont prévenus
//                                               (événement « infratrafic », sans donnée personnelle).
//   GET  ?liste=1, Authorization: Bearer <INFRABOX_CLE_ADMIN> → demandes à examiner (fondateurs).
//   POST {action: "accorder" | "ecarter", id, verifie_par?}, même en-tête → accorder envoie le lien d'inscription
//        InfraCarto (règle « verification_manuelle », sans périmètre : l'équipe en ajoute un par l'admin si besoin) ;
//        écarter efface la demande. La décision est prise par une écriture conditionnelle (`modifierJSON`) : deux
//        clics simultanés n'envoient qu'un lien.
//   Page des fondateurs : /modules/infratrafic/admin.html (la clé se tape dans la page, jamais dans l'adresse).
//   Plafond : au plus PLAFOND_JOUR demandes par jour, tous demandeurs confondus (en plus des limites par poste et
//   par adresse) ; au-delà, « trop_de_demandes ».
//
// Chemin sous /api/inventaire : le cookie de session y est limité (Path=/api/inventaire).
// Règles de la bibliothèque (PR n° 4) suivies : enveloppe `traiter` (aucune pile au client), jetons typés, adresse
// jamais journalisée (aucun journal ici ; les objets de mail n'en portent pas), écriture sans perte (`modifierJSON`).
// Magasin « infratrafic-demandes » : une demande non confirmée est effacée au bout de 7 jours, chaque nuit
// (netlify/functions/infratrafic-purge.mts) et à la lecture de la liste.
import type { Config, Context } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import {
  type Inscrit, SEPT_JOURS_MS, VINGT_QUATRE_H_MS, empreinte, envoyerLienDAcces, envoyerMail, indexAnnuaire,
  inscritDeLaSession, ipDe, json, limiteAtteinte, magasin, modifierJSON, normaliserAdresse, notifierLesFondateurs,
  nouvelId, signer, tablePerimetres, texteSur, traiter, variable, verifier,
} from "../lib/inventaire.mts";
import { perimetresDeLAdresse } from "../lib/inventaire-perimetres.mts";

export type DemandeAcces = {
  id: string;
  adresse: string;
  description: string;
  demande_le: string;
  confirmee: boolean;
  confirmee_le?: string;
  decision?: { action: "accorder" | "ecarter"; le: string };
};

const MAGASIN = "infratrafic-demandes";
export const DESCRIPTION_MIN = 30;
export const DESCRIPTION_MAX = 2000;
export const PLAFOND_JOUR = 100;          // demandes par jour, tous demandeurs confondus

/** Le serveur est réglé quand les variables de signature, d'empreinte et d'adresse du site sont là. */
export const serveurRegle = () =>
  ["INFRABOX_CLE_SIGNATURE", "INFRABOX_SEL_EMPREINTES", "INFRABOX_URL_SITE"].every((n) => !!process.env[n]);

/** Inscrit actif : ses droits ne sont pas suspendus (revalidation annuelle sans réponse). */
export const inscritActif = (i: Inscrit) => !i.revalidation?.suspendu_le;

/** Description lisible : sans caractères de contrôle, espaces resserrés, de 30 à 2 000 caractères. */
export function nettoyerDescription(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const d = brut.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim();
  return d.length >= DESCRIPTION_MIN && d.length <= DESCRIPTION_MAX ? d : null;
}

function adminAutorise(req: Request): boolean {
  const attendu = process.env.INFRABOX_CLE_ADMIN;
  if (!attendu) return false;
  const recu = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  const b = Buffer.from(attendu);
  return recu.length === b.length && timingSafeEqual(recu, b);
}

async function demander(corps: Record<string, unknown>, req: Request, contexte: Context): Promise<Response> {
  if (corps.piege) return json({ statut: "lien_envoye" }, 202); // champ invisible rempli : un robot, réponse muette
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  const description = nettoyerDescription(corps.description);
  if (!description) return json({ erreur: "description_requise", min: DESCRIPTION_MIN, max: DESCRIPTION_MAX }, 400);
  if (await limiteAtteinte(`ip-infratrafic:${empreinte(ipDe(req, contexte))}`, 10, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte(`adresse-infratrafic:${empreinte(adresse)}`, 3, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte("infratrafic-jour", PLAFOND_JOUR, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  // Une adresse de service public reconnue n'a pas besoin d'examen : c'est l'inscription InfraCarto ordinaire.
  const index = await indexAnnuaire();
  if (index) {
    const r = perimetresDeLAdresse(index, await tablePerimetres(), adresse);
    if (r.statut === "reconnue") {
      const immediats = r.perimetres.filter((p) => p.acces === "immediat").map((p) => p.cle);
      const fiche = r.perimetres.find((p) => p.acces === "immediat" && p.fiche)?.fiche
        ?? r.perimetres.find((p) => p.fiche)?.fiche ?? "table des périmètres";
      await envoyerLienDAcces(adresse, r.regle, fiche, true, immediats);
      return json({ statut: "inscription_envoyee" });
    }
  }

  const d: DemandeAcces = { id: nouvelId(), adresse, description, demande_le: new Date().toISOString(), confirmee: false };
  await magasin(MAGASIN).setJSON(d.id, d);
  const jeton = signer({ typ: "demande_infratrafic", id: d.id, exp: Date.now() + VINGT_QUATRE_H_MS });
  const lien = `${variable("INFRABOX_URL_SITE")}/modules/infratrafic/#confirmer-demande=${encodeURIComponent(jeton)}`;
  await envoyerMail(adresse, "InfraTrafic : confirmez votre demande d'accès",
    `Bonjour,\n\nPour que votre demande d'accès à InfraTrafic soit examinée, ouvrez ce lien puis cliquez sur ` +
    `« Confirmer ma demande » (valable 24 heures) :\n${lien}\n\nNotre équipe l'examine ensuite à la main ; vous recevrez ` +
    `un lien d'inscription à InfraCarto si elle est acceptée.\n\nVous n'avez rien demandé ? Ignorez ce message : la ` +
    `demande sera effacée dans 7 jours.\n\nInfraCarto`);
  return json({ statut: "lien_envoye" }, 202);
}

async function confirmer(corps: Record<string, unknown>): Promise<Response> {
  const c = verifier<{ typ: "demande_infratrafic"; id: string; exp: number }>(
    typeof corps.jeton === "string" ? corps.jeton : null, ["demande_infratrafic"]);
  if (!c || typeof c.id !== "string") return json({ erreur: "lien_expire_ou_invalide" }, 400);
  const etat = await modifierJSON<DemandeAcces, "absente" | "deja" | "confirmee">(MAGASIN, c.id, (d) => {
    if (!d) return { valeur: null, resultat: "absente" };
    if (d.confirmee) return { valeur: null, resultat: "deja" };
    return { valeur: { ...d, confirmee: true, confirmee_le: new Date().toISOString() }, resultat: "confirmee" };
  });
  if (etat === "absente") return json({ erreur: "lien_expire_ou_invalide" }, 400);
  if (etat === "confirmee") await notifierLesFondateurs("infratrafic");
  return json({ statut: "a_examiner" });
}

/** Efface les demandes jamais confirmées de plus de 7 jours, et celles dont la décision est restée à mi-chemin
 *  plus d'un jour (lien parti mais effacement interrompu) ; rend les demandes confirmées restantes. */
export async function purgerDemandes(maintenant = Date.now()): Promise<DemandeAcces[]> {
  const store = magasin(MAGASIN);
  const restantes: DemandeAcces[] = [];
  for (const { key } of (await store.list()).blobs) {
    const d = (await store.get(key, { type: "json" })) as DemandeAcces | null;
    if (!d) continue;
    if ((!d.confirmee && maintenant - Date.parse(d.demande_le) > SEPT_JOURS_MS)
      || (d.decision && maintenant - Date.parse(d.decision.le) > VINGT_QUATRE_H_MS)) {
      await store.delete(key);
      continue;
    }
    if (d.confirmee && !d.decision) restantes.push(d);
  }
  return restantes;
}

async function liste(): Promise<Response> {
  const demandes = await purgerDemandes();
  return json({ a_examiner: demandes.sort((a, b) => a.demande_le.localeCompare(b.demande_le)) });
}

async function decider(corps: Record<string, unknown>): Promise<Response> {
  if (typeof corps.id !== "string") return json({ erreur: "requete_invalide" }, 400);
  const action = corps.action === "accorder" ? "accorder" : "ecarter";
  // Écriture conditionnelle : la première décision gagne, une seconde (double clic, deux fondateurs) ne fait rien.
  const d = await modifierJSON<DemandeAcces, DemandeAcces | "introuvable" | "deja">(MAGASIN, corps.id, (v) => {
    if (!v || !v.confirmee) return { valeur: null, resultat: "introuvable" };
    if (v.decision) return { valeur: null, resultat: "deja" };
    const decidee = { ...v, decision: { action, le: new Date().toISOString() } };
    return { valeur: decidee, resultat: decidee };
  });
  if (d === "introuvable") return json({ erreur: "introuvable" }, 404);
  if (d === "deja") return json({ erreur: "deja_decidee" }, 409);
  if (action === "accorder") {
    const initiales = texteSur(corps.verifie_par, 12) || undefined;
    const parti = await envoyerLienDAcces(d.adresse, "verification_manuelle",
      `accès InfraTrafic accordé à la main le ${new Date().toISOString().slice(0, 10)}`, true, [], initiales);
    if (!parti) {
      // Le lien n'est pas parti : la demande redevient à examiner, pour un nouvel essai.
      await modifierJSON<DemandeAcces, null>(MAGASIN, d.id, (v) => ({ valeur: v ? { ...v, decision: undefined } : null, resultat: null }));
      return json({ erreur: "envoi_impossible" }, 502);
    }
  }
  await magasin(MAGASIN).delete(d.id);
  return json({ statut: action === "accorder" ? "lien_envoye" : "ecartee" });
}

export default traiter(async (req: Request, contexte: Context) => {
  if (!serveurRegle()) {
    // Démonstration (aperçu, local) : la page reste utilisable avec un bandeau ; aucune demande n'est reçue.
    return req.method === "GET" ? json({ mode: "demonstration" }) : json({ erreur: "service_non_regle" }, 503);
  }
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.has("liste")) return adminAutorise(req) ? liste() : json({ erreur: "non_autorise" }, 401);
    const inscrit = await inscritDeLaSession(req);
    return json({ acces: !inscrit ? "non_inscrit" : inscritActif(inscrit) ? "inscrit" : "suspendu" });
  }
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (corps === null || typeof corps !== "object") return json({ erreur: "requete_invalide" }, 400);
  switch (corps.action) {
    case "demander": return demander(corps, req, contexte);
    case "confirmer": return confirmer(corps);
    case "accorder":
    case "ecarter":
      return adminAutorise(req) ? decider(corps) : json({ erreur: "non_autorise" }, 401);
    default: return json({ erreur: "requete_invalide" }, 400);
  }
});

export const config: Config = { path: "/api/inventaire/infratrafic", method: ["GET", "POST"] };
