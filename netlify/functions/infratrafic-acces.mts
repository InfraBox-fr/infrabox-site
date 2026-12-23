// Accès au module InfraTrafic (site/modules/infratrafic/).
//
// Règle (11/12/2026) : tout inscrit InfraCarto ACTIF (droits non suspendus par la revalidation annuelle) a accès à
// InfraTrafic, quel que soit son périmètre. Les autres font une demande décrite (description obligatoire de la
// structure ou de la personne), examinée à la main.
//
//   GET  /api/inventaire/infratrafic          → {mode: "ouverte"} tant que le serveur n'est pas réglé ;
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
// 23/12 (bêta-test) : tant que l'inscription est limitée à quelques communes (inventaire-beta.mts), la demande décrite est
// fermée : une adresse reconnue pour une commune ouverte reçoit le lien d'inscription, toute autre `403
// commune_pas_ouverte`, et rien n'est gardé ; GET le dit (`beta: true`, `communes_ouvertes`). Sans prestataire de mails :
// le lien d'inscription (`lien_par_equipe`) et le lien accordé (`lien_a_copier`) passent par les fondateurs, et une
// demande décrite leur arrive sans confirmation préalable (`a_examiner_sans_mail`), signalée comme telle.
//
// Chemin sous /api/inventaire : le cookie de session y est limité (Path=/api/inventaire).
// Règles de la bibliothèque (PR n° 4) suivies : enveloppe `traiter` (aucune pile au client), jetons typés, adresse
// jamais journalisée (aucun journal ici ; les objets de mail n'en portent pas), écriture sans perte (`modifierJSON`).
// Magasin « infratrafic-demandes » : une demande non confirmée est effacée au bout de 7 jours, chaque nuit
// (netlify/functions/infratrafic-purge.mts) et à la lecture de la liste.
import type { Config, Context } from "@netlify/functions";
import {
  type Inscrit, SEPT_JOURS_MS, VINGT_QUATRE_H_MS, confierLeLienAuxFondateurs, creerInvitation, empreinte, envoyerLienDAcces,
  envoyerMail, indexPourReconnaitre, inscritDeLaSession, ipDe, json, limiteAtteinte, magasin, mailsRegles, modifierJSON,
  normaliserAdresse, notifierLesFondateurs, nouvelId, refusAdmin, refusPasOuverte, serveurRegle, signer, tablePerimetres, texteSur, traiter,
  urlDuSite, verifier,
} from "../lib/inventaire.mts";
import { cleOuverte, communesOuvertes, listeOuverte } from "../lib/inventaire-beta.mts";
import { perimetresDeLAdresse } from "../lib/inventaire-perimetres.mts";

export type DemandeAcces = {
  id: string;
  adresse: string;
  description: string;
  demande_le: string;
  confirmee: boolean;
  confirmee_le?: string;
  /** 23/12 : aucun mail de confirmation n'a pu partir ; l'adresse n'est pas prouvée, la demande est à examiner quand même. */
  sans_mail?: boolean;
  decision?: { action: "accorder" | "ecarter"; le: string };
};

const MAGASIN = "infratrafic-demandes";
export const DESCRIPTION_MIN = 30;
export const DESCRIPTION_MAX = 2000;
export const PLAFOND_JOUR = 100;          // demandes par jour, tous demandeurs confondus

/** Le serveur est réglé quand les variables de signature, d'empreinte et d'adresse du site sont là (inventaire-beta.mts). */
export { serveurRegle };

/** Inscrit actif : ses droits ne sont pas suspendus (revalidation annuelle sans réponse). */
export const inscritActif = (i: Inscrit) => !i.revalidation?.suspendu_le;

/** Description lisible : sans caractères de contrôle, espaces resserrés, de 30 à 2 000 caractères. */
export function nettoyerDescription(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const d = brut.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim();
  return d.length >= DESCRIPTION_MIN && d.length <= DESCRIPTION_MAX ? d : null;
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
  const beta = communesOuvertes() !== "toutes";
  const index = await indexPourReconnaitre(adresse);
  if (index) {
    const r = perimetresDeLAdresse(index, await tablePerimetres(), adresse);
    if (beta) r.perimetres = r.perimetres.filter((p) => cleOuverte(p.cle));
    if (beta && !r.perimetres.some((p) => p.acces === "immediat")) return refusPasOuverte();
    if (r.statut === "reconnue") {
      const immediats = r.perimetres.filter((p) => p.acces === "immediat").map((p) => p.cle);
      const fiche = r.perimetres.find((p) => p.acces === "immediat" && p.fiche)?.fiche
        ?? r.perimetres.find((p) => p.fiche)?.fiche ?? "table des périmètres";
      const parti = await envoyerLienDAcces(adresse, r.regle, fiche, true, immediats)
        .catch((e: unknown) => { console.error("[lien non envoyé]", e instanceof Error ? e.message : String(e)); return false; });
      if (parti) return json({ statut: "inscription_envoyee" });
      await confierLeLienAuxFondateurs({ adresse, regle: r.regle, fiche, prospection_refusee: true, perimetres: immediats });
      return json({ statut: "lien_par_equipe" }, 202);
    }
  }
  if (beta) return refusPasOuverte();

  const sansMail = !mailsRegles();
  const d: DemandeAcces = { id: nouvelId(), adresse, description, demande_le: new Date().toISOString(), confirmee: false, ...(sansMail ? { sans_mail: true } : {}) };
  await magasin(MAGASIN).setJSON(d.id, d);
  if (sansMail) return json({ statut: "a_examiner_sans_mail" }, 202);
  const jeton = signer({ typ: "demande_infratrafic", id: d.id, exp: Date.now() + VINGT_QUATRE_H_MS });
  const lien = `${urlDuSite()}/modules/infratrafic/#confirmer-demande=${encodeURIComponent(jeton)}`;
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
    if ((d.confirmee || d.sans_mail) && !d.decision) restantes.push(d);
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
    if (!v || !(v.confirmee || v.sans_mail)) return { valeur: null, resultat: "introuvable" };
    if (v.decision) return { valeur: null, resultat: "deja" };
    const decidee = { ...v, decision: { action, le: new Date().toISOString() } };
    return { valeur: decidee, resultat: decidee };
  });
  if (d === "introuvable") return json({ erreur: "introuvable" }, 404);
  if (d === "deja") return json({ erreur: "deja_decidee" }, 409);
  if (action === "accorder") {
    const initiales = texteSur(corps.verifie_par, 12) || undefined;
    const fiche = `accès InfraTrafic accordé à la main le ${new Date().toISOString().slice(0, 10)}`;
    if (!mailsRegles()) {
      try {
        const r = await creerInvitation({ adresse: d.adresse, regle: "verification_manuelle", fiche, prospection_refusee: true, perimetres: [],
          ...(initiales ? { verifie_par: initiales } : {}) }, "infratrafic");
        await magasin(MAGASIN).delete(d.id);
        return json(r);
      } catch (e) {
        // Le lien n'a pas pu être créé : la demande redevient à examiner au lieu de disparaître de la liste.
        await modifierJSON<DemandeAcces, null>(MAGASIN, d.id, (v) => ({ valeur: v ? { ...v, decision: undefined } : null, resultat: null })).catch(() => {});
        throw e;
      }
    }
    const parti = await envoyerLienDAcces(d.adresse, "verification_manuelle", fiche, true, [], initiales)
      .catch((e: unknown) => { console.error("[lien non envoyé]", e instanceof Error ? e.message : String(e)); return false; });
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
    // Bêta ouverte (23/12/2026) : l'outil s'ouvre directement, sans inscription ; aucune demande n'est reçue.
    return req.method === "GET" ? json({ mode: "ouverte" }) : json({ erreur: "service_non_regle" }, 503);
  }
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.has("liste")) return (await refusAdmin(req, contexte)) ?? liste();
    const inscrit = await inscritDeLaSession(req);
    const ouvertes = listeOuverte();
    return json({ acces: !inscrit ? "non_inscrit" : inscritActif(inscrit) ? "inscrit" : "suspendu",
      ...(ouvertes ? { beta: true, communes_ouvertes: ouvertes } : {}) });
  }
  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  if (corps === null || typeof corps !== "object") return json({ erreur: "requete_invalide" }, 400);
  switch (corps.action) {
    case "demander": return demander(corps, req, contexte);
    case "confirmer": return confirmer(corps);
    case "accorder":
    case "ecarter":
      return (await refusAdmin(req, contexte)) ?? decider(corps);
    default: return json({ erreur: "requete_invalide" }, 400);
  }
});

export const config: Config = { path: "/api/inventaire/infratrafic", method: ["GET", "POST"] };
