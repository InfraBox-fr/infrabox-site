// Accès au module InfraTrafic (site/modules/infratrafic/). PROPOSITION, NON DÉPLOYÉE.
//
// Décision de l'utilisateur (11/12/2026) : le module est réservé aux collectivités inscrites à InfraBox (l'inscription
// de l'Inventaire de ma commune) ; toute autre adresse peut demander l'accès, examiné à la main, avec une description
// obligatoire de la structure ou de la personne.
//
//   GET  /api/inventaire/infratrafic                  → {mode: "demonstration"} tant que le serveur n'est pas réglé ;
//                                                       sinon {acces: "inscrit" | "non_inscrit"} d'après le cookie
//                                                       de session de l'inventaire.
//   POST {action: "demander", adresse, description, piege}
//        → adresse reconnue par l'Annuaire : le lien d'inscription InfraBox part (comme /api/inventaire/inscription) ;
//        → sinon la demande est rangée (non confirmée) et un lien de confirmation part à l'adresse (24 h).
//   POST {action: "confirmer", jeton}                 → la demande devient « à examiner » ; les fondateurs sont prévenus.
//   GET  ?liste=1, en-tête Authorization: Bearer <INFRABOX_CLE_ADMIN>          → demandes à examiner (fondateurs).
//   POST {action: "accorder" | "ecarter", id}, même en-tête → accorder envoie le lien d'inscription InfraBox
//        (règle « verification_manuelle », comme la validation à la main de inventaire-admin) ; écarter efface.
//
// Chemin sous /api/inventaire : le cookie de session de l'inventaire est posé avec Path=/api/inventaire
// (netlify/lib/inventaire.mts), il n'arriverait pas à une autre adresse.
// Aucune adresse n'est écrite dans les journaux : les objets de mail n'en contiennent pas, et rien n'est journalisé ici.
// Magasin Netlify Blobs « infratrafic-demandes » : une demande non confirmée est effacée au bout de 7 jours.
// N'importe que des fonctions présentes dans netlify/lib/inventaire.mts de main (voir le rapport de l'agent pour
// l'ajustement après la fusion de la branche acces-perimetre).
import type { Config, Context } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import {
  SEPT_JOURS_MS, VINGT_QUATRE_H_MS, empreinte, envoyerLienDAcces, envoyerMail, inscritDeLaSession, ipDe, json,
  limiteAtteinte, magasin, normaliserAdresse, nouvelId, reconnaitre, signer, variable, verifier,
} from "../lib/inventaire.mts";

export type DemandeAcces = {
  id: string;
  adresse: string;
  description: string;
  demande_le: string;
  confirmee: boolean;
  confirmee_le?: string;
};

const MAGASIN = "infratrafic-demandes";
export const DESCRIPTION_MIN = 30;
export const DESCRIPTION_MAX = 2000;

/** Le serveur est réglé quand les variables de signature, d'empreinte et d'adresse du site sont là. */
export const serveurRegle = () =>
  ["INFRABOX_CLE_SIGNATURE", "INFRABOX_SEL_EMPREINTES", "INFRABOX_URL_SITE"].every((n) => !!process.env[n]);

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

/** Prévient les fondateurs par le canal existant (INFRABOX_NOTIFICATIONS_INTERNES), sans donnée personnelle. */
async function prevenirLesFondateurs(): Promise<void> {
  const destinataires = (process.env.INFRABOX_NOTIFICATIONS_INTERNES || "").split(",").map((s) => s.trim()).filter(Boolean);
  const libelle = "Une demande d'accès à InfraTrafic est à examiner";
  const lien = `${variable("INFRABOX_URL_SITE")}/api/inventaire/infratrafic?liste=1`;
  for (const d of destinataires) {
    await envoyerMail(d, `[InfraBox] ${libelle}`, `${libelle}.\n\nVoir la liste (accès protégé) : ${lien}\n`);
  }
}

async function demander(corps: Record<string, unknown>, req: Request, contexte: Context): Promise<Response> {
  if (corps.piege) return json({ statut: "lien_envoye" }); // champ invisible rempli : un robot, réponse muette
  const adresse = normaliserAdresse(corps.adresse);
  if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
  const description = nettoyerDescription(corps.description);
  if (!description) return json({ erreur: "description_requise", min: DESCRIPTION_MIN, max: DESCRIPTION_MAX }, 400);
  if (await limiteAtteinte(`ip-infratrafic:${empreinte(ipDe(req, contexte))}`, 10, 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);
  if (await limiteAtteinte(`adresse-infratrafic:${empreinte(adresse)}`, 3, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  // Une adresse que l'Annuaire reconnaît n'a pas besoin d'examen : c'est l'inscription InfraBox ordinaire.
  const r = await reconnaitre(adresse);
  if (r && r !== "annuaire_indisponible") {
    await envoyerLienDAcces(adresse, r.regle, r.fiche, true);
    return json({ statut: "inscription_envoyee" });
  }

  const d: DemandeAcces = { id: nouvelId(), adresse, description, demande_le: new Date().toISOString(), confirmee: false };
  await magasin(MAGASIN).setJSON(d.id, d);
  const jeton = signer({ objet: "infratrafic-demande", id: d.id, exp: Date.now() + VINGT_QUATRE_H_MS });
  const lien = `${variable("INFRABOX_URL_SITE")}/modules/infratrafic/#confirmer-demande=${encodeURIComponent(jeton)}`;
  await envoyerMail(adresse, "InfraTrafic : confirmez votre demande d'accès",
    `Bonjour,\n\nPour que votre demande d'accès à InfraTrafic soit examinée, ouvrez ce lien puis cliquez sur ` +
    `« Confirmer ma demande » (valable 24 heures) :\n${lien}\n\nNotre équipe l'examine ensuite à la main ; vous recevrez ` +
    `un lien d'accès si elle est acceptée.\n\nVous n'avez rien demandé ? Ignorez ce message : la demande sera effacée ` +
    `dans 7 jours.\n\nInfraBox`);
  return json({ statut: "lien_envoye" }, 202);
}

async function confirmer(corps: Record<string, unknown>): Promise<Response> {
  const c = verifier<{ objet: string; id: string; exp: number }>(typeof corps.jeton === "string" ? corps.jeton : null);
  if (!c || c.objet !== "infratrafic-demande") return json({ erreur: "lien_expire_ou_invalide" }, 400);
  const store = magasin(MAGASIN);
  const d = (await store.get(c.id, { type: "json" })) as DemandeAcces | null;
  if (!d) return json({ erreur: "lien_expire_ou_invalide" }, 400);
  if (!d.confirmee) {
    d.confirmee = true;
    d.confirmee_le = new Date().toISOString();
    await store.setJSON(d.id, d);
    await prevenirLesFondateurs();
  }
  return json({ statut: "a_examiner" });
}

async function liste(): Promise<Response> {
  const store = magasin(MAGASIN);
  const maintenant = Date.now();
  const demandes: DemandeAcces[] = [];
  for (const { key } of (await store.list()).blobs) {
    const d = (await store.get(key, { type: "json" })) as DemandeAcces | null;
    if (!d) continue;
    if (!d.confirmee && maintenant - Date.parse(d.demande_le) > SEPT_JOURS_MS) {
      await store.delete(key); // jamais confirmée : effacée au bout de 7 jours
      continue;
    }
    if (d.confirmee) demandes.push(d);
  }
  return json({ a_examiner: demandes.sort((a, b) => a.demande_le.localeCompare(b.demande_le)) });
}

async function decider(corps: Record<string, unknown>): Promise<Response> {
  if (typeof corps.id !== "string") return json({ erreur: "requete_invalide" }, 400);
  const store = magasin(MAGASIN);
  const d = (await store.get(corps.id, { type: "json" })) as DemandeAcces | null;
  if (!d) return json({ erreur: "introuvable" }, 404);
  if (corps.action === "accorder") {
    await envoyerLienDAcces(d.adresse, "verification_manuelle",
      `accès InfraTrafic accordé à la main le ${new Date().toISOString().slice(0, 10)}`, true);
  }
  await store.delete(d.id);
  return json({ statut: corps.action === "accorder" ? "lien_envoye" : "ecartee" });
}

export default async (req: Request, contexte: Context) => {
  if (!serveurRegle()) {
    // Démonstration (aperçu, local) : la page reste utilisable avec un bandeau ; aucune demande n'est reçue.
    return req.method === "GET" ? json({ mode: "demonstration" }) : json({ erreur: "service_non_regle" }, 503);
  }
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.has("liste")) return adminAutorise(req) ? liste() : json({ erreur: "non_autorise" }, 401);
    const inscrit = await inscritDeLaSession(req);
    return json({ acces: inscrit ? "inscrit" : "non_inscrit" });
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
};

export const config: Config = { path: "/api/inventaire/infratrafic", method: ["GET", "POST"] };
