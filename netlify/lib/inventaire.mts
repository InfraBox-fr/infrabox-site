// Outils communs des fonctions « Inventaire de ma commune ».
//
// Aucun secret ni aucune adresse n'est écrit ici : tout vient des variables d'environnement Netlify,
// renseignées dans l'interface de Netlify (Project configuration → Environment variables). Tant que les trois premières
// marquées * ne sont pas réglées, le site reste en bêta ouverte, sans inscription (inventaire-beta.mts, 23/12/2026).
//
// * INFRABOX_CLE_SIGNATURE           clé aléatoire (≥ 32 octets) : jetons de confirmation et cookie de session
// * INFRABOX_SEL_EMPREINTES          sel des empreintes d'adresse (compteurs anti-abus)
// * INFRABOX_URL_SITE                adresse publique du site (liens des mails)
//   INFRABOX_CLE_ADMIN               clé de la page des fondateurs (site/modules/inventaire-admin/)
//   INFRABOX_COMMUNES_OUVERTES       communes ouvertes à l'inscription (défaut : 84089 ; voir inventaire-beta.mts)
//   INFRABOX_NOTIFICATIONS_INTERNES  adresses qui reçoivent les notifications internes, séparées par des virgules
//   INFRABOX_MAIL_FORMAT             « brevo », ou absente (format générique, avec INFRABOX_MAIL_API_URL)
//   INFRABOX_MAIL_API_URL            point d'envoi du prestataire (inutile avec « brevo »)
//   INFRABOX_MAIL_API_CLE            clé du prestataire
//   INFRABOX_EXPEDITEUR              adresse d'expédition des mails aux agents
//   INFRABOX_BLOBS_REGION            région des magasins (défaut : eu-central-1, Francfort ; « defaut » : celle de Netlify)
// Sans prestataire de mails, les demandes arrivent dans la page des fondateurs, qui copient le lien et l'envoient.
//
// Magasins Netlify Blobs : « inventaire-catalogue » (catalogue.json + KMZ et CSV publiés), « inventaire-inscrits »,
// « inventaire-file », « inventaire-compteurs », « inventaire-annuaire » (index des domaines et adresses),
// « inventaire-a-verifier » (adresses hors Annuaire, vérifiées à la main sous 24 h, effacées au bout de 7 jours),
// « inventaire-extensions » (demandes d'extension de périmètre, effacées 30 jours après décision, 09/12),
// « inventaire-invitations » (liens créés par les fondateurs, pas encore ouverts : effacés à la confirmation ou à
// l'échéance, 14 jours, 23/12). Hors production (aperçus de PR), chaque magasin prend un autre nom : voir `magasin`.
// Le périmètre de chaque inscrit (09/12) : voir inventaire-perimetres.mts ; la table des périmètres est la clé
// « perimetres » du magasin « inventaire-annuaire », publiée par le précalcul côté moteur.

import { getStore } from "@netlify/blobs";
import { createHmac, createHash, randomUUID, timingSafeEqual } from "node:crypto";

export const SIX_MOIS_S = 183 * 24 * 3600; // reconnu 6 mois sur son poste (décision du 06/12)
export const DEUX_ANS_MS = 730 * 24 * 3600 * 1000; // effacement après 2 ans d'inactivité (décision du 06/12)
export const VINGT_QUATRE_H_MS = 24 * 3600 * 1000; // validité du lien de confirmation
export const DELAI_ANNONCE = "sous 15 jours"; // commune non traitée (décision du 06/12)
export const SEPT_JOURS_MS = 7 * 24 * 3600 * 1000; // adresse à vérifier à la main, non traitée : effacée
export const QUATORZE_JOURS_MS = 14 * 24 * 3600 * 1000; // lien d'invitation, copié et envoyé par un fondateur
export const DOUZE_H_S = 12 * 3600; // poste partagé : au plus une journée, et le cookie s'en va avec le navigateur

// Messageries grand public, fournisseurs d'accès, domaines nationaux et choix de la fiche : logique pure, à part
// (essayée par `node outils/essais-reconnaissance.mjs`). Correctif de la faille du 09/12, voir ce fichier.
import { type IndexAnnuaire, type Reconnaissance, reconnaitreDans } from "./inventaire-reconnaissance.mts";
export { MESSAGERIES_GRAND_PUBLIC, normaliserAdresse } from "./inventaire-reconnaissance.mts";
export type { Reconnaissance } from "./inventaire-reconnaissance.mts";
import {
  type ClePerimetre, type Droit, type TablePerimetres, cleDeFile, droitCouvre, droitDepuisCle, perimetresDeLAdresse, produitDe,
} from "./inventaire-perimetres.mts";
import { communesOuvertes, listeOuverte } from "./inventaire-beta.mts";
import { indexDeSecours } from "./annuaire-secours.mts";
export { serveurRegle } from "./inventaire-beta.mts";

export function variable(nom: string): string {
  const v = process.env[nom];
  if (!v) throw new Error(`variable d'environnement manquante : ${nom}`);
  return v;
}

/** Contexte du déploiement (« production », « deploy-preview »…), lu dans l'objet global `Netlify` pendant une requête. */
const contexteDeDeploiement = (): string =>
  (globalThis as { Netlify?: { context?: { deploy?: { context?: string } } | null } }).Netlify?.context?.deploy?.context ?? "production";

/**
 * Un magasin Netlify Blobs (23/12/2026) :
 *  - à Francfort (« eu-central-1 ») : des adresses de personnes y sont gardées, autant que ce soit dans l'Union
 *    européenne. La région se donne à CHAQUE ouverture, et en changer ne déplace pas les données déjà écrites ;
 *  - hors production, sous un autre nom : les magasins sont partagés entre la production et les aperçus d'un même
 *    projet, un essai sur un aperçu ne doit ni lire ni écrire les vraies inscriptions.
 */
export const magasin = (nom: string) => {
  const region = process.env.INFRABOX_BLOBS_REGION || "eu-central-1";
  return getStore({
    name: contexteDeDeploiement() === "production" ? nom : `essai-${nom}`, consistency: "strong",
    ...(region === "defaut" ? {} : { region: region as "eu-central-1" }),
  });
};

export function json(corps: unknown, statut = 200, entetes: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...entetes },
  });
}

/** Enveloppe de toutes les fonctions appelées par la page. Une `RequeteInvalide` (empreinte d'un texte absent…)
 *  devient un 400. Toute autre erreur (variable d'environnement non réglée, magasin injoignable…) devient un 503
 *  « service_en_preparation » : jamais de pile, de nom de variable ni de message interne au client (11/12) ; le
 *  détail va au seul journal de la fonction (sans adresse : les messages d'erreur n'en portent pas). */
export function traiter<A extends unknown[]>(f: (...a: A) => Promise<Response>): (...a: A) => Promise<Response> {
  return async (...a: A) => {
    try { return await f(...a); } catch (e) {
      if (e instanceof RequeteInvalide) return json({ erreur: "requete_invalide" }, 400);
      console.error("[inventaire] erreur interne :", e instanceof Error ? e.stack || e.message : String(e));
      return json({ erreur: "service_en_preparation", message: "Le service est en préparation. Réessayez plus tard." }, 503);
    }
  };
}

/** Refus du bêta-test : territoire reconnu ou déclaré, mais pas ouvert à l'inscription. Rien n'est gardé. */
export const refusPasOuverte = (): Response => json({ erreur: "commune_pas_ouverte", communes_ouvertes: listeOuverte() ?? [] }, 403);

export const domaineDe = (adresse: string) => adresse.slice(adresse.lastIndexOf("@") + 1);

export const codeInseeValide = (c: unknown): c is string => typeof c === "string" && /^(\d{5}|2[AB]\d{3})$/.test(c);

/** Empreinte salée : les compteurs ne gardent jamais une adresse en clair. Un texte manquant est une requête
 *  invalide : `RequeteInvalide`, que les fonctions rendent en 400 (relecture du 09/12 : plus de 500). */
export class RequeteInvalide extends Error {}
export function empreinte(texte: string): string {
  if (typeof texte !== "string" || !texte) throw new RequeteInvalide("empreinte d'un texte absent");
  return createHash("sha256").update(variable("INFRABOX_SEL_EMPREINTES")).update(texte).digest("hex").slice(0, 32);
}

// ---------------------------------------------------------------- jetons signés (HMAC)

/** Sorte de jeton (relecture du 09/12) : un jeton ne vaut que pour son usage. Un jeton sans `typ` (format
 *  d'avant, jamais déployé) est refusé. */
export type TypeJeton = "session" | "confirmation" | "invitation" | "revalidation" | "demande_infratrafic" | "tache_annuaire";

export function signer(charge: Record<string, unknown> & { typ: TypeJeton; exp: number }): string {
  const corps = Buffer.from(JSON.stringify(charge)).toString("base64url");
  const sig = createHmac("sha256", variable("INFRABOX_CLE_SIGNATURE")).update(corps).digest("base64url");
  return `${corps}.${sig}`;
}

export function verifier<T extends { exp: number; typ: TypeJeton }>(jeton: string | null | undefined, types: TypeJeton[]): T | null {
  if (!jeton || !jeton.includes(".")) return null;
  const [corps, sig] = jeton.split(".", 2);
  const attendu = createHmac("sha256", variable("INFRABOX_CLE_SIGNATURE")).update(corps).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(attendu);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const charge = JSON.parse(Buffer.from(corps, "base64url").toString()) as T;
    return typeof charge.exp === "number" && charge.exp > Date.now() && types.includes(charge.typ) ? charge : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- session (cookie, 6 mois)

const COOKIE = "infrabox_inventaire";

/** Poste partagé (23/12) : cookie sans Max-Age (il part à la fermeture du navigateur), et jeton de 12 heures au cas où
 *  le navigateur rouvre sa session. */
export function cookieDeSession(idInscrit: string, postePartage = false): string {
  const duree = postePartage ? DOUZE_H_S : SIX_MOIS_S;
  const jeton = signer({ typ: "session", id: idInscrit, exp: Date.now() + duree * 1000 });
  return `${COOKIE}=${jeton}; Path=/api/inventaire; ${postePartage ? "" : `Max-Age=${duree}; `}HttpOnly; Secure; SameSite=Lax`;
}

export const cookieEfface = `${COOKIE}=; Path=/api/inventaire; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export type Inscrit = {
  id: string;
  adresse: string;
  inscrit_le: string;
  derniere_action: string;
  preuve: { regle: Regle; fiche_annuaire: string; lue_le: string };
  prospection_refusee: boolean;
  avertissement_inactivite?: string;
  // 09/12 : `produit` (commune:<insee>, reseau:rrn, reseau:rd:<dep>) ; les anciennes entrées n'ont que `insee`.
  historique: { produit?: string; insee?: string; nom: string; service: "inventaire"; version: string; le: string }[];
  // motif « photos » : couverture Panoramax insuffisante, l'inscrit veut être prévenu (décision du 07/12)
  // motif « mise_a_jour » (09/12, règle de fraîcheur) : version de plus d'un an servie, nouvelle en préparation
  en_attente: { produit?: string; insee?: string; nom: string; demande_le: string; motif?: "photos" | "mise_a_jour" }[];
  /** Périmètre (09/12). Absent chez les inscrits d'avant : calculé une fois par `droitsDe` (reprise, R9). */
  droits?: Droit[];
  /** Dernière confirmation de l'adresse (inscription ou revalidation annuelle). Absent : `inscrit_le`. */
  confirme_le?: string;
  /** Revalidation annuelle en cours : lien envoyé le…, droits suspendus le… (sans réponse sous 30 jours). */
  revalidation?: { envoyee_le: string; suspendu_le?: string };
};

/** Ce qu'un agent déclare gérer (adresse hors Annuaire, syndicat, périmètre « à vérifier »). Texte libre borné. */
export type Declaration = { type: string; territoire: string; fonction?: string };

/** Adresse en attente de la vérification à la main (décision du 07/12 : pas de refus sec). 09/12 : avec, le cas
 *  échéant, la déclaration de l'agent, les périmètres « à vérifier » qu'il a cochés et ceux déjà accordés. */
export type AVerifier = {
  id: string; adresse: string; prospection_refusee: boolean; demande_le: string;
  declaration?: Declaration; perimetres_a_verifier?: ClePerimetre[];
  /** 23/12 : adresse RECONNUE, mais aucun mail n'a pu partir (pas de prestataire, ou envoi refusé) : un fondateur
   *  copie le lien et l'envoie. La preuve de la reconnaissance voyage avec la demande. */
  lien_a_envoyer?: { regle: Regle; fiche: string; perimetres: ClePerimetre[] };
  poste_partage?: boolean;
};

/** Lien créé par un fondateur et pas encore ouvert (23/12). Clé du magasin : l'empreinte de l'adresse ; un nouveau
 *  lien pour la même adresse remplace donc le précédent, qui ne marche plus. */
export type Invitation = {
  id: string; adresse: string; perimetres: ClePerimetre[]; cree_le: string; exp: number; par?: string;
  origine: "invitation" | "demande" | "infratrafic";
};

/** Demande d'extension de périmètre (R7) : effacée 30 jours après décision. */
export type Extension = {
  id: string; inscrit: string; territoire: string; produit?: string; motif: string; precision?: string;
  demande_le: string; decision?: { statut: "accordee" | "refusee"; le: string };
};
export const MOTIFS_EXTENSION = ["mutualisation", "convention", "maitrise_ouvrage_deleguee", "changement_de_poste", "autre"] as const;

export async function inscritDeLaSession(req: Request): Promise<Inscrit | null> {
  const brut = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const charge = verifier<{ id: string; exp: number; typ: TypeJeton }>(brut?.slice(COOKIE.length + 1), ["session"]);
  if (!charge || typeof charge.id !== "string") return null;
  return (await magasin("inventaire-inscrits").get(charge.id, { type: "json" })) as Inscrit | null;
}

/** Note une activité de l'inscrit (visite, demande). Relecture du 09/12 : n'écrit QUE la date d'activité, par une
 *  écriture conditionnelle, pour ne jamais écraser des droits ou une file changés entre-temps (admin, revalidation). */
export async function enregistrer(inscrit: Inscrit): Promise<void> {
  const le = new Date().toISOString();
  inscrit.derniere_action = le;
  delete inscrit.avertissement_inactivite;
  await modifierJSON<Inscrit, null>("inventaire-inscrits", inscrit.id, (frais) => {
    if (!frais) return { valeur: null, resultat: null };
    frais.derniere_action = le;
    delete frais.avertissement_inactivite;
    return { valeur: frais, resultat: null };
  });
}

export const nouvelId = () => randomUUID();

// ---------------------------------------------------------------- limites anti-abus

/** Vrai si la clé a dépassé `max` appels dans la fenêtre ; sinon compte l'appel. Journal gardé 1 an au plus. */
export async function limiteAtteinte(cle: string, max: number, fenetreMs: number): Promise<boolean> {
  const store = magasin("inventaire-compteurs");
  const maintenant = Date.now();
  const passes = (((await store.get(cle, { type: "json" })) as number[] | null) || []).filter(
    (t) => t > maintenant - fenetreMs,
  );
  if (passes.length >= max) return true;
  passes.push(maintenant);
  await store.setJSON(cle, passes);
  return false;
}

/** Pages des fondateurs : null si la clé d'administration est bonne ; sinon la réponse à rendre (401, ou 429 après 10 clés
 *  fausses en 15 minutes depuis le même poste). Les clés sont hachées avant la comparaison : ni leur contenu ni leur
 *  longueur ne se devinent au temps de réponse. */
export async function refusAdmin(req: Request, contexte: { ip?: string }): Promise<Response | null> {
  const hache = (s: string) => createHash("sha256").update(s).digest();
  const attendue = hache(variable("INFRABOX_CLE_ADMIN"));
  const cle = `ip-admin:${empreinte(ipDe(req, contexte))}`, store = magasin("inventaire-compteurs");
  const recents = (((await store.get(cle, { type: "json" })) as number[] | null) || []).filter((t) => t > Date.now() - 15 * 60_000);
  if (recents.length >= 10) return json({ erreur: "trop_de_demandes" }, 429);
  if (timingSafeEqual(hache((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")), attendue)) return null;
  await store.setJSON(cle, [...recents, Date.now()]);
  return json({ erreur: "non_autorise" }, 401);
}

export const ipDe = (req: Request, contexte: { ip?: string }) =>
  contexte.ip || req.headers.get("x-nf-client-connection-ip") || "inconnue";

// ---------------------------------------------------------------- Annuaire de l'administration

export type Regle = "domaine" | "adresse_exacte" | "verification_manuelle";

/** La table des périmètres (communes membres des EPCI, noms, domaines connus par la table). Tant qu'elle n'est pas
 *  publiée : table vide (les communes, départements et le réseau national marchent ; un EPCI n'a pas encore de communes). */
export const TABLE_VIDE: TablePerimetres = { version: "absente", epci: {}, departements: {} };
/**
 * La table « qui gère quoi » : le magasin « inventaire-annuaire », clé « perimetres », s'il la contient (elle y est
 * publiée par l'équipe) ; sinon le fichier public du site `/donnees/perimetres.json` (11/12 : table nationale publiée
 * avec le site, données publiques sous Licence Ouverte, aucune adresse), lu par fetch sur l'adresse du déploiement
 * (DEPLOY_URL, puis DEPLOY_PRIME_URL, puis URL, variables posées par Netlify) et gardée en mémoire du processus
 * (`TABLE_CACHE_MS`). Null si ni l'un ni l'autre : rien n'est alors accordé ni enregistré qui dépende de la table.
 */
export const TABLE_CACHE_MS = 15 * 60 * 1000;
let tableDuSite: { table: TablePerimetres; lue: number } | null = null;
const tableValide = (t: unknown): t is TablePerimetres =>
  !!t && typeof t === "object" && typeof (t as TablePerimetres).epci === "object" && typeof (t as TablePerimetres).departements === "object";
export function oublierTableDuSite(): void { tableDuSite = null; } // essais
export async function tablePerimetresOuNull(): Promise<TablePerimetres | null> {
  const t = await magasin("inventaire-annuaire").get("perimetres", { type: "json" });
  if (tableValide(t)) return t;
  if (tableDuSite && Date.now() - tableDuSite.lue < TABLE_CACHE_MS) return tableDuSite.table;
  const base = process.env.DEPLOY_URL || process.env.DEPLOY_PRIME_URL || process.env.URL;
  if (!base) return tableDuSite?.table ?? null;
  try {
    const r = await fetch(`${base.replace(/\/$/, "")}/donnees/perimetres.json`);
    const lue = r.ok ? await r.json() : null;
    if (tableValide(lue)) { tableDuSite = { table: lue, lue: Date.now() }; return lue; }
    console.error(`[table des périmètres] fichier du site illisible (${r.status})`);
  } catch (e) {
    console.error(`[table des périmètres] fichier du site injoignable : ${(e as Error).message}`);
  }
  return tableDuSite?.table ?? null; // une table déjà lue sert encore plutôt que rien
}
export async function tablePerimetres(): Promise<TablePerimetres> {
  return (await tablePerimetresOuNull()) ?? TABLE_VIDE;
}

/**
 * Les droits de l'inscrit. Inscrit d'avant le 09/12 (R9) : recalculés UNE fois par les règles d'aujourd'hui
 * (`perimetresDeLAdresse` sur son adresse, seuls les périmètres immédiats), jamais d'après l'ancienne fiche de
 * preuve (relecture du 09/12 : elle pouvait venir d'un domaine de messagerie ou partagé). Si l'index ou la table
 * manque, rien n'est enregistré (droits vides pour cette requête seulement, recalculés à la suivante). Un inscrit
 * vérifié à la main avant le 09/12 n'a aucun droit déduit : l'équipe le lui donne (admin, `valider`/extension) ;
 * ce qu'il a obtenu reste téléchargeable dans la version obtenue.
 */
export async function droitsDe(inscrit: Inscrit): Promise<Droit[]> {
  if (inscrit.droits) return inscrit.droits;
  const [index, table] = [await indexAnnuaire(inscrit.adresse), await tablePerimetresOuNull()];
  if (!index || !table) return [];
  const r = perimetresDeLAdresse(index, table, inscrit.adresse);
  const immediats = r.statut === "reconnue" && inscrit.preuve.regle !== "verification_manuelle"
    ? r.perimetres.filter((p) => p.acces === "immediat") : [];
  const maintenant = new Date().toISOString();
  const droits = immediats.map((p) => droitDepuisCle(p.cle, table,
    { regle: "reprise", ...(p.fiche ? { fiche_annuaire: p.fiche } : {}), lue_le: index.lu_le }, nouvelId(), maintenant))
    .filter((d): d is Droit => !!d);
  // écrit sans écraser une modification concurrente de l'inscrit (droits posés entre-temps : on les garde)
  return modifierJSON<Inscrit, Droit[]>("inventaire-inscrits", inscrit.id, (frais) => {
    if (!frais) return { valeur: null, resultat: droits };
    if (frais.droits) { inscrit.droits = frais.droits; return { valeur: null, resultat: frais.droits }; }
    frais.droits = droits; inscrit.droits = droits;
    return { valeur: frais, resultat: droits };
  });
}

/** Les clés de périmètre d'un jeton deviennent des droits (communes figées à l'accord). */
export function droitsDesCles(cles: ClePerimetre[], table: TablePerimetres, source: Droit["source"]): Droit[] {
  const maintenant = new Date().toISOString();
  return cles.map((c) => droitDepuisCle(c, table, source, nouvelId(), maintenant)).filter((d): d is Droit => !!d);
}

// ---------------------------------------------------------------- écritures sans perte, lots, jetons à usage unique

type Magasin = ReturnType<typeof magasin> & {
  getWithMetadata?: (cle: string, o: { type: "json" }) => Promise<{ data: unknown; etag?: string } | null>;
};

/**
 * Lecture-modification-écriture sans perte (relecture du 09/12 : deux demandes simultanées d'un EPCI dépassaient la
 * limite de 3). Avec Netlify Blobs, écriture conditionnelle : `onlyIfMatch` sur l'etag lu (ou `onlyIfNew`), et
 * nouvel essai si le blob a changé entre-temps. API vérifiée sur @netlify/blobs 11.1.12 (types et code lus le
 * 09/12) : `getWithMetadata(cle, {type:"json"})` → `{data, etag, metadata} | null` ; `setJSON(cle, v, {onlyIfMatch})`
 * ou `{onlyIfNew: true}` (exclusifs) → `{modified: false}` sur 409/412, `{modified: true, etag}` sinon. Si le
 * magasin n'a pas `getWithMetadata` (banc de relecture), écriture puis relecture de contrôle (garde plus faible).
 * `f` rend la nouvelle valeur (null : rien à écrire) et le résultat.
 */
export async function modifierJSON<T, R>(
  nomMagasin: string, cle: string, f: (v: T | null) => { valeur: T | null; resultat: R },
): Promise<R> {
  const store = magasin(nomMagasin) as Magasin;
  for (let essai = 0; essai < 12; essai++) {
    if (typeof store.getWithMetadata === "function") {
      const lu = await store.getWithMetadata(cle, { type: "json" });
      const { valeur, resultat } = f(lu ? (lu.data as T) : null);
      if (valeur === null) return resultat;
      // entrée lue sans etag (ne devrait pas arriver en lecture forte) : écriture simple plutôt qu'un échec sans fin
      const condition = lu ? (lu.etag ? { onlyIfMatch: lu.etag } : {}) : { onlyIfNew: true };
      const r = (await store.setJSON(cle, valeur, condition)) as { modified?: boolean } | void;
      if (!r || r.modified !== false) return resultat;
    } else {
      const { valeur, resultat } = f((await store.get(cle, { type: "json" })) as T | null);
      if (valeur === null) return resultat;
      const texte = JSON.stringify(valeur);
      await store.setJSON(cle, valeur);
      await new Promise((ok) => setTimeout(ok, 0));
      if (JSON.stringify(await store.get(cle, { type: "json" })) === texte) return resultat;
    }
  }
  throw new Error("écriture concurrente : trop d'essais");
}

/** Jeton à usage unique : vrai la première fois que `jti` est présenté, faux ensuite. Gardé jusqu'à `exp`, puis
 *  effacé par la purge. */
export async function consommerJeton(jti: string, exp: number): Promise<boolean> {
  return modifierJSON<{ exp: number }, boolean>("inventaire-jetons", jti, (v) => (v ? { valeur: null, resultat: false } : { valeur: { exp }, resultat: true }));
}
/** Une panne survenue juste après ne doit pas user le lien : le jeton redevient présentable (23/12). */
export const rendreJeton = (jti: string): Promise<void> => magasin("inventaire-jetons").delete(jti);

/**
 * Traitement par lots avec reprise, pour les tâches planifiées (une fonction planifiée de Netlify a un temps
 * borné) : au plus `max` clés par passage, dans l'ordre ; la dernière clé traitée est notée dans le magasin
 * « inventaire-curseurs » et le passage suivant reprend après elle (puis repart du début). Une erreur sur une clé
 * est notée dans le journal (sans adresse) et n'arrête pas le lot.
 */
export async function parLots(nomMagasin: string, nomCurseur: string, max: number, f: (cle: string) => Promise<void>): Promise<void> {
  const cles = (await magasin(nomMagasin).list()).blobs.map((b) => b.key).filter((k) => !k.startsWith("adresse:")).sort();
  const curseurs = magasin("inventaire-curseurs");
  const depuis = ((await curseurs.get(nomCurseur)) as string | null) || "";
  let lot = cles.filter((k) => k > depuis).slice(0, max);
  if (!lot.length) lot = cles.slice(0, max);
  for (const cle of lot) {
    try { await f(cle); } catch (e) { console.log(`[${nomCurseur}] erreur sur une clé : ${(e as Error).name}`); }
  }
  if (lot.length) await curseurs.set(nomCurseur, lot[lot.length - 1]);
}

/** Texte libre pour un objet ou un corps de mail : sans caractère de contrôle ni retour à la ligne, borné. */
export const texteSur = (v: unknown, n: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, n) : "";

/** Retire les demandes en file que les droits actifs ne couvrent plus (révocation, suspension par l'équipe ou par
 *  l'Annuaire), de l'inscrit et des files d'attente. La suspension faute de revalidation, elle, garde la file. */
export async function purgerAttenteHorsPerimetre(inscrit: Inscrit, table: TablePerimetres): Promise<void> {
  const garder = inscrit.en_attente.filter((e) => droitCouvre(inscrit.droits, produitDe(e), table).couvre);
  const retirees = inscrit.en_attente.filter((e) => !garder.includes(e));
  inscrit.en_attente = garder;
  for (const e of retirees) await retirerDeLaFile(produitDe(e), e.motif === "photos", inscrit.id);
}
/** Entrée de la file d'attente d'un produit (09/12 : le motif y est écrit, l'équipe distingue « à préparer » de
 *  « à prévenir quand il y aura des photos »). */
export type EntreeFile = { inscrit: string; le: string; motif?: "photos" | "mise_a_jour" };
export async function retirerDeLaFile(produit: string, _photos: boolean, idInscrit: string): Promise<void> {
  await modifierJSON<EntreeFile[], null>("inventaire-file", cleDeFile(produit),
    (v) => (v && v.some((x) => x.inscrit === idInscrit) ? { valeur: v.filter((x) => x.inscrit !== idInscrit), resultat: null } : { valeur: null, resultat: null }));
}

/** Efface les demandes d'extension d'un inscrit (effacement de l'inscription, purge des inactifs). */
export async function effacerExtensionsDe(idInscrit: string): Promise<void> {
  const store = magasin("inventaire-extensions");
  for (const { key } of (await store.list()).blobs) {
    const e = (await store.get(key, { type: "json" })) as Extension | null;
    if (!e || e.inscrit === idInscrit) await store.delete(key);
  }
}

/** Efface ce qui attend à cette adresse chez les fondateurs : invitation, vérification, demande InfraTrafic (23/12). */
export async function effacerAttentesDe(adresse: string): Promise<void> {
  await magasin("inventaire-invitations").delete(empreinte(adresse));
  for (const nom of ["inventaire-a-verifier", "infratrafic-demandes"]) {
    const store = magasin(nom);
    for (const { key } of (await store.list()).blobs) {
      const v = (await store.get(key, { type: "json" })) as { adresse?: string } | null;
      if (v?.adresse === adresse) await store.delete(key);
    }
  }
}

/** L'index de l'Annuaire (rafraîchi chaque nuit par `inventaire-annuaire`), ou null s'il manque. Avec `adresse`
 *  (23/12) : si son domaine est celui d'une commune du bêta-test livrée avec le code, l'index de secours suffit. */
export async function indexAnnuaire(adresse?: string): Promise<IndexAnnuaire | null> {
  if (adresse) {
    const secours = indexDeSecours();
    if (Object.hasOwn(secours.domaines, domaineDe(adresse))) return secours;
  }
  return (await magasin("inventaire-annuaire").get("index", { type: "json" })) as IndexAnnuaire | null;
}
/** Pour reconnaître une NOUVELLE adresse : si l'index complet manque encore et que l'inscription est limitée à quelques
 *  communes, l'index de secours sert (une adresse qu'il ne connaît pas passe par la vérification à la main). Jamais
 *  pour retirer un droit : là, un index absent veut dire « pas de contrôle » (`indexAnnuaire`). */
export async function indexPourReconnaitre(adresse: string): Promise<IndexAnnuaire | null> {
  return (await indexAnnuaire(adresse)) ?? (communesOuvertes() === "toutes" ? null : indexDeSecours());
}

/**
 * Décision 1 du 06/12 : le domaine propre figure dans l'Annuaire, sinon l'adresse exacte y est inscrite ; une
 * messagerie grand public ne suffit jamais seule. Décision 2 : tout service public, pour n'importe quelle commune,
 * donc on cherche dans TOUT l'Annuaire. Correctif du 09/12 (fournisseurs d'accès, domaines nationaux, fiche choisie
 * par type) : voir `inventaire-reconnaissance.mts`.
 * Licence de l'Annuaire : LO 2.0, « Service-Public.gouv.fr/DILA ». On ne s'en sert que pour vérifier.
 */
export async function reconnaitre(adresse: string): Promise<Reconnaissance | null | "annuaire_indisponible"> {
  const index = await indexPourReconnaitre(adresse);
  if (!index) return "annuaire_indisponible";
  return reconnaitreDans(index, adresse);
}

// ---------------------------------------------------------------- mails

/** L'adresse publique du site, sans barre oblique finale. */
export const urlDuSite = (): string => variable("INFRABOX_URL_SITE").trim().replace(/\/+$/, "");

/** Ce que porte un lien d'accès : la preuve et les périmètres accordés voyagent dans le jeton signé (R3). */
export type Acces = {
  adresse: string; regle: Regle; fiche: string; prospection_refusee: boolean; perimetres: ClePerimetre[];
  verifie_par?: string; poste_partage?: boolean;
};
function lienDAcces(typ: "confirmation" | "invitation", a: Acces, dureeMs: number): { lien: string; jti: string; exp: number } {
  const jti = nouvelId(), exp = Date.now() + dureeMs;
  const jeton = signer({ typ, jti, ...a, lue_le: new Date().toISOString(), exp });
  return { lien: `${urlDuSite()}/#inventaire-confirmer=${encodeURIComponent(jeton)}`, jti, exp };
}

/** Lien créé par un fondateur, à copier et à envoyer lui-même (23/12) : 14 jours, une seule fois, un seul par adresse
 *  (le précédent cesse de marcher), et annulable (sa fiche est effacée : `inventaire-confirmation` la cherche). */
export async function creerInvitation(a: Acces, origine: Invitation["origine"]): Promise<{ statut: "lien_a_copier"; adresse: string; lien: string; expire_le: string }> {
  const { lien, jti, exp } = lienDAcces("invitation", a, QUATORZE_JOURS_MS);
  const i: Invitation = { id: jti, adresse: a.adresse, perimetres: a.perimetres, cree_le: new Date().toISOString(), exp, origine,
    ...(a.verifie_par ? { par: a.verifie_par } : {}) };
  await magasin("inventaire-invitations").setJSON(empreinte(a.adresse), i);
  return { statut: "lien_a_copier", adresse: a.adresse, lien, expire_le: new Date(exp).toISOString() };
}

/** Clé de la demande « lien à envoyer » d'une adresse : une demande répétée remplace la précédente. */
export const cleLienAEnvoyer = (adresse: string) => `lien-${empreinte(adresse)}`;

/** Aucun mail n'est parti pour cette adresse reconnue : la demande attend dans la page des fondateurs (7 jours). */
export async function confierLeLienAuxFondateurs(a: Acces): Promise<void> {
  const id = cleLienAEnvoyer(a.adresse);
  const v: AVerifier = {
    id, adresse: a.adresse, prospection_refusee: a.prospection_refusee, demande_le: new Date().toISOString(),
    lien_a_envoyer: { regle: a.regle, fiche: a.fiche, perimetres: a.perimetres }, ...(a.poste_partage ? { poste_partage: true } : {}),
  };
  await magasin("inventaire-a-verifier").setJSON(id, v);
  await notifierLesFondateurs("lien_a_envoyer");
}

/**
 * Le lien de confirmation (24 h) : la preuve et les périmètres accordés voyagent dans le jeton signé (R3), rien
 * n'est gardé avant le clic. `perimetres` : clés de périmètre (« commune:84089 », « reseau:rrn »…), jamais une liste
 * de communes (le jeton reste court ; les communes sont lues dans la table à la confirmation).
 */
export async function envoyerLienDAcces(
  adresse: string, regle: Regle, fiche: string, prospection_refusee: boolean, perimetres: ClePerimetre[] = [],
  verifie_par?: string, poste_partage?: boolean,
): Promise<boolean> {
  const { lien } = lienDAcces("confirmation", { adresse, regle, fiche, prospection_refusee, perimetres,
    ...(verifie_par ? { verifie_par } : {}), ...(poste_partage ? { poste_partage: true } : {}) }, VINGT_QUATRE_H_MS);
  return envoyerMail(adresse, "Votre lien d'accès à InfraCarto",
    `Bonjour,\n\nPour terminer votre inscription, ouvrez ce lien puis cliquez sur « Confirmer » (valable 24 heures, une seule fois) :\n${lien}\n\n` +
    `Vous verrez ensuite dans « Mon accès » ce que votre adresse vous ouvre gratuitement sur votre territoire.\n\n` +
    `Vous n'avez rien demandé ? Ignorez ce message : rien n'est conservé.\n\nInfraCarto`);
}

export const QUATRE_VINGT_DIX_JOURS_MS = 90 * 24 * 3600 * 1000;

/** Revalidation annuelle (T7) : même page de confirmation ; le lien reste valable 90 jours, si bien qu'un inscrit
 *  suspendu au bout de 30 jours retrouve ses droits en cliquant encore. */
export async function envoyerLienDeRevalidation(inscrit: Inscrit): Promise<boolean> {
  const jeton = signer({ typ: "revalidation", jti: nouvelId(), id: inscrit.id, adresse: inscrit.adresse, exp: Date.now() + QUATRE_VINGT_DIX_JOURS_MS });
  const lien = `${urlDuSite()}/#inventaire-confirmer=${encodeURIComponent(jeton)}`;
  return envoyerMail(inscrit.adresse, "InfraCarto : confirmez votre adresse pour garder votre accès",
    `Bonjour,\n\nVotre accès gratuit à InfraCarto est attaché à cette adresse. Une fois par an, nous vous demandons de la ` +
    `confirmer : ouvrez ce lien puis cliquez sur « Confirmer » :\n${lien}\n\n` +
    `Sans confirmation sous 30 jours, votre accès sera suspendu ; il suffira de cliquer sur ce lien pour le retrouver.\n` +
    `Vous n'occupez plus ce poste ? Ignorez ce message.\n\nInfraCarto`);
}

const URL_BREVO = "https://api.brevo.com/v3/smtp/email";
const formatDesMails = () => (process.env.INFRABOX_MAIL_FORMAT || "").trim().toLowerCase();
/** Un prestataire de mails est-il réglé ? Brevo : format, clé et expéditeur ; format générique : son adresse d'envoi. */
export const mailsRegles = (): boolean => (formatDesMails() === "brevo"
  ? !!process.env.INFRABOX_MAIL_API_CLE && !!process.env.INFRABOX_EXPEDITEUR : !!process.env.INFRABOX_MAIL_API_URL);

/** Le même texte en HTML simple, liens cliquables : l'API de Brevo demande `htmlContent`. Tout est échappé. */
export function texteEnHtml(texte: string): string {
  const e = texte.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  return `<html><body><p>${e.replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`)
    .replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</p></body></html>`;
}

/**
 * Envoi par le prestataire. Rend vrai si le mail est parti. Sans prestataire réglé, rien ne part (faux) : seul le fait
 * est noté dans le journal, sans l'adresse ni l'objet (qui peut porter un texte saisi). L'objet est nettoyé (pas de
 * retour à la ligne, 150 caractères). Deux formats (23/12), choisis par INFRABOX_MAIL_FORMAT :
 *  - « brevo » : API v3 de Brevo (developers.brevo.com/reference/sendtransacemail, lue le 23/12/2026) ; en-tête
 *    `api-key`, 201 si le mail est accepté, erreurs {code, message} (le message peut citer l'adresse : non journalisé) ;
 *  - sinon, le format générique {from, to, subject, text}, clé en « Bearer », vers INFRABOX_MAIL_API_URL.
 * Lève une erreur si le prestataire refuse ou ne répond pas : voir `tenterMail` pour un envoi qui ne doit rien bloquer.
 */
export async function envoyerMail(a: string, objet: string, texte: string): Promise<boolean> {
  if (!mailsRegles()) {
    console.log("[mail non envoyé : prestataire non réglé]");
    return false;
  }
  objet = texteSur(objet, 150);
  const [cle, expediteur] = [variable("INFRABOX_MAIL_API_CLE"), variable("INFRABOX_EXPEDITEUR")];
  const brevo = formatDesMails() === "brevo";
  const r = await fetch(brevo ? process.env.INFRABOX_MAIL_API_URL || URL_BREVO : variable("INFRABOX_MAIL_API_URL"), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...(brevo ? { "api-key": cle } : { authorization: `Bearer ${cle}` }) },
    body: JSON.stringify(brevo
      // contactPixelTrackingConsent faux : ouvertures et clics non rattachés à la personne (si le compte suit les clics)
      ? { sender: { name: "InfraCarto", email: expediteur }, replyTo: { email: expediteur }, to: [{ email: a, contactPixelTrackingConsent: false }],
          subject: objet, textContent: texte, htmlContent: texteEnHtml(texte) }
      : { from: expediteur, to: a, subject: objet, text: texte }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    const code = brevo ? texteSur(((await r.json().catch(() => null)) as { code?: unknown } | null)?.code, 40) : "";
    throw new Error(`envoi refusé par le prestataire (${r.status}${/^[a-z_]+$/.test(code) ? `, ${code}` : ""})`);
  }
  return true;
}

/** Envoi qui ne doit rien bloquer (23/12) : faux si le mail n'est pas parti, quelle qu'en soit la cause. La cause va au
 *  journal, sans l'adresse. Une inscription confirmée ou une demande rangée ne se perdent pas pour un mail refusé. */
export async function tenterMail(a: string, objet: string, texte: string): Promise<boolean> {
  try { return await envoyerMail(a, objet, texte); } catch (e) {
    console.error("[mail non envoyé]", e instanceof Error ? e.message : String(e));
    return false;
  }
}

/**
 * Notification aux fondateurs : AUCUNE donnée personnelle dans le mail, seulement un
 * lien vers la liste protégée. Les destinataires viennent de INFRABOX_NOTIFICATIONS_INTERNES.
 */
// 07/12/2026 : « detail » (facultatif) dit quelle commune a été demandée, pour savoir sans ouvrir la liste où faire
// tourner le moteur. Un nom de commune et son code INSEE ne sont pas des données personnelles.
export async function notifierLesFondateurs(
  evenement: "inscription" | "file_attente" | "attente_photos" | "a_verifier" | "annuaire" | "extension" | "declaration" | "mise_a_jour"
    | "infratrafic" | "lien_a_envoyer",
  detail?: string,
): Promise<void> {
  const destinataires = (process.env.INFRABOX_NOTIFICATIONS_INTERNES || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const libelle = {
    inscription: "Nouvelle inscription à l'inventaire",
    file_attente: "Une commune a été demandée (file d'attente)",
    attente_photos: "Quelqu'un veut être prévenu quand une commune aura assez de photos de rue",
    a_verifier: "Une adresse est à vérifier à la main (sous 24 h)",
    annuaire: "L'index de l'Annuaire n'a pas pu être rafraîchi",
    extension: "Une demande d'extension de périmètre est à examiner (sous 24 h)",
    declaration: "Un territoire déclaré est à vérifier à la main (sous 24 h)",
    mise_a_jour: "Un inventaire de plus d'un an a été demandé : nouvelle version à préparer",
    infratrafic: "Une demande d'accès à InfraTrafic est à examiner", // 11/12 : module InfraTrafic
    lien_a_envoyer: "Un lien d'accès est à copier et à envoyer (le mail n'est pas parti)", // 23/12
  }[evenement];
  if (!destinataires.length || !mailsRegles()) return; // rien à envoyer : la page des fondateurs montre tout
  // Les pages des fondateurs, où la clé se tape (jamais dans l'adresse).
  const lien = `${urlDuSite()}/modules/${evenement === "infratrafic" ? "infratrafic/admin.html" : "inventaire-admin/"}`;
  for (const d of destinataires) {
    const propre = texteSur(detail, 120);
    const suffixe = propre ? ` : ${propre}` : "";
    await tenterMail(d, `[InfraCarto] ${libelle}${suffixe}`, `${libelle}${suffixe}.\n\nVoir la liste (accès protégé) : ${lien}\n`);
  }
}

export const ATTRIBUTION =
  "Inventaire relevé par InfraCarto d'après les photos de rue Panoramax et les données de l'IGN " +
  "(BD ORTHO®, BD TOPO®, LiDAR HD), sous Licence Ouverte Etalab 2.0. Données indicatives, à vérifier sur le terrain.";
