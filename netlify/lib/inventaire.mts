// Outils communs des fonctions « Inventaire de ma commune » (PROPOSITION, NON DÉPLOYÉE).
//
// Aucun secret ni aucune adresse n'est écrit ici : tout vient des variables d'environnement Netlify,
// renseignées dans l'interface de Netlify (Site configuration → Environment variables).
//
//   INFRABOX_CLE_SIGNATURE           clé aléatoire (≥ 32 octets) : jetons de confirmation et cookie de session
//   INFRABOX_SEL_EMPREINTES          sel des empreintes d'adresse (compteurs anti-abus)
//   INFRABOX_NOTIFICATIONS_INTERNES  adresses qui reçoivent les notifications internes, séparées par des virgules
//   INFRABOX_EXPEDITEUR              adresse d'expédition des mails aux agents
//   INFRABOX_MAIL_API_URL            point d'envoi du prestataire de mails (à choisir, hébergé dans l'UE de préférence)
//   INFRABOX_MAIL_API_CLE            clé du prestataire
//   INFRABOX_URL_SITE                adresse publique du site (liens des mails)
//   INFRABOX_CLE_ADMIN               clé de la liste des inscriptions (révision par les fondateurs)
//
// Magasins Netlify Blobs : « inventaire-catalogue » (catalogue.json + KMZ et CSV publiés), « inventaire-inscrits »,
// « inventaire-file », « inventaire-compteurs », « inventaire-annuaire » (index des domaines et adresses),
// « inventaire-a-verifier » (adresses hors Annuaire, vérifiées à la main sous 24 h, effacées au bout de 7 jours),
// « inventaire-extensions » (demandes d'extension de périmètre, effacées 30 jours après décision, 09/12).
// Le périmètre de chaque inscrit (09/12) : voir inventaire-perimetres.mts ; la table des périmètres est la clé
// « perimetres » du magasin « inventaire-annuaire », publiée par le précalcul côté moteur.

import { getStore } from "@netlify/blobs";
import { createHmac, createHash, randomUUID, timingSafeEqual } from "node:crypto";

export const SIX_MOIS_S = 183 * 24 * 3600; // reconnu 6 mois sur son poste (décision du 06/12)
export const DEUX_ANS_MS = 730 * 24 * 3600 * 1000; // effacement après 2 ans d'inactivité (décision du 06/12)
export const VINGT_QUATRE_H_MS = 24 * 3600 * 1000; // validité du lien de confirmation
export const DELAI_ANNONCE = "sous 15 jours"; // commune non traitée (décision du 06/12)
export const SEPT_JOURS_MS = 7 * 24 * 3600 * 1000; // adresse à vérifier à la main, non traitée : effacée

// Messageries grand public, fournisseurs d'accès, domaines nationaux et choix de la fiche : logique pure, à part
// (essayée par `node outils/essais-reconnaissance.mjs`). Correctif de la faille du 09/12, voir ce fichier.
import { type IndexAnnuaire, type Reconnaissance, reconnaitreDans } from "./inventaire-reconnaissance.mts";
export { MESSAGERIES_GRAND_PUBLIC, normaliserAdresse } from "./inventaire-reconnaissance.mts";
export type { Reconnaissance } from "./inventaire-reconnaissance.mts";
import {
  type ClePerimetre, type Droit, type TablePerimetres, cleDeFile, droitCouvre, droitDepuisCle, perimetresDeLAdresse, produitDe,
} from "./inventaire-perimetres.mts";

export function variable(nom: string): string {
  const v = process.env[nom];
  if (!v) throw new Error(`variable d'environnement manquante : ${nom}`);
  return v;
}

export const magasin = (nom: string) => getStore({ name: nom, consistency: "strong" });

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
export type TypeJeton = "session" | "confirmation" | "revalidation" | "demande_infratrafic";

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

export function cookieDeSession(idInscrit: string): string {
  const jeton = signer({ typ: "session", id: idInscrit, exp: Date.now() + SIX_MOIS_S * 1000 });
  return `${COOKIE}=${jeton}; Path=/api/inventaire; Max-Age=${SIX_MOIS_S}; HttpOnly; Secure; SameSite=Lax`;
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
  const [index, table] = [await indexAnnuaire(), await tablePerimetresOuNull()];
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

/** L'index de l'Annuaire (rafraîchi chaque nuit par `inventaire-annuaire`), ou null s'il manque. */
export async function indexAnnuaire(): Promise<IndexAnnuaire | null> {
  return (await magasin("inventaire-annuaire").get("index", { type: "json" })) as IndexAnnuaire | null;
}

/**
 * Décision 1 du 06/12 : le domaine propre figure dans l'Annuaire, sinon l'adresse exacte y est inscrite ; une
 * messagerie grand public ne suffit jamais seule. Décision 2 : tout service public, pour n'importe quelle commune,
 * donc on cherche dans TOUT l'Annuaire. Correctif du 09/12 (fournisseurs d'accès, domaines nationaux, fiche choisie
 * par type) : voir `inventaire-reconnaissance.mts`.
 * Licence de l'Annuaire : LO 2.0, « Service-Public.gouv.fr/DILA ». On ne s'en sert que pour vérifier.
 */
export async function reconnaitre(adresse: string): Promise<Reconnaissance | null | "annuaire_indisponible"> {
  const index = await indexAnnuaire();
  if (!index) return "annuaire_indisponible";
  return reconnaitreDans(index, adresse);
}

// ---------------------------------------------------------------- mails

/**
 * Le lien de confirmation (24 h) : la preuve et les périmètres accordés voyagent dans le jeton signé (R3), rien
 * n'est gardé avant le clic. `perimetres` : clés de périmètre (« commune:84089 », « reseau:rrn »…), jamais une liste
 * de communes (le jeton reste court ; les communes sont lues dans la table à la confirmation).
 */
export async function envoyerLienDAcces(
  adresse: string, regle: Regle, fiche: string, prospection_refusee: boolean, perimetres: ClePerimetre[] = [],
  verifie_par?: string,
): Promise<boolean> {
  const jeton = signer({
    typ: "confirmation", jti: nouvelId(),
    adresse, regle, fiche, prospection_refusee, perimetres, ...(verifie_par ? { verifie_par } : {}),
    lue_le: new Date().toISOString(), exp: Date.now() + VINGT_QUATRE_H_MS,
  });
  const lien = `${variable("INFRABOX_URL_SITE")}/#inventaire-confirmer=${encodeURIComponent(jeton)}`;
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
  const lien = `${variable("INFRABOX_URL_SITE")}/#inventaire-confirmer=${encodeURIComponent(jeton)}`;
  return envoyerMail(inscrit.adresse, "InfraCarto : confirmez votre adresse pour garder votre accès",
    `Bonjour,\n\nVotre accès gratuit à InfraCarto est attaché à cette adresse. Une fois par an, nous vous demandons de la ` +
    `confirmer : ouvrez ce lien puis cliquez sur « Confirmer » :\n${lien}\n\n` +
    `Sans confirmation sous 30 jours, votre accès sera suspendu ; il suffira de cliquer sur ce lien pour le retrouver.\n` +
    `Vous n'occupez plus ce poste ? Ignorez ce message.\n\nInfraCarto`);
}

/**
 * Envoi par le prestataire (non choisi : le format de la requête est à adapter à son API). Rend vrai si le mail est
 * parti. Sans INFRABOX_MAIL_API_URL, rien ne part (faux) : seul le fait est noté dans le journal, sans l'adresse ni
 * l'objet (qui peut porter un texte saisi). L'objet est nettoyé (pas de retour à la ligne, 150 caractères).
 */
export async function envoyerMail(a: string, objet: string, texte: string): Promise<boolean> {
  const url = process.env.INFRABOX_MAIL_API_URL;
  if (!url) {
    console.log("[mail non envoyé : prestataire non réglé]");
    return false;
  }
  objet = texteSur(objet, 150);
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${variable("INFRABOX_MAIL_API_CLE")}` },
    body: JSON.stringify({ from: variable("INFRABOX_EXPEDITEUR"), to: a, subject: objet, text: texte }),
  });
  if (!r.ok) throw new Error(`envoi refusé par le prestataire (${r.status})`);
  return true;
}

/**
 * Notification aux fondateurs : AUCUNE donnée personnelle dans le mail, seulement un
 * lien vers la liste protégée. Les destinataires viennent de INFRABOX_NOTIFICATIONS_INTERNES.
 */
// 07/12/2026 : « detail » (facultatif) dit quelle commune a été demandée, pour savoir sans ouvrir la liste où faire
// tourner le moteur. Un nom de commune et son code INSEE ne sont pas des données personnelles.
export async function notifierLesFondateurs(
  evenement: "inscription" | "file_attente" | "attente_photos" | "a_verifier" | "annuaire" | "extension" | "declaration" | "mise_a_jour"
    | "infratrafic",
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
  }[evenement];
  // InfraTrafic : la page des fondateurs, où la clé se tape (jamais dans l'adresse).
  const lien = evenement === "infratrafic"
    ? `${variable("INFRABOX_URL_SITE")}/modules/infratrafic/admin.html`
    : `${variable("INFRABOX_URL_SITE")}/api/inventaire/admin`;
  for (const d of destinataires) {
    const propre = texteSur(detail, 120);
    const suffixe = propre ? ` : ${propre}` : "";
    await envoyerMail(d, `[InfraCarto] ${libelle}${suffixe}`, `${libelle}${suffixe}.\n\nVoir la liste (accès protégé) : ${lien}\n`);
  }
}

export const ATTRIBUTION =
  "Inventaire relevé par InfraCarto d'après les photos de rue Panoramax et les données de l'IGN " +
  "(BD ORTHO®, BD TOPO®, LiDAR HD), sous Licence Ouverte Etalab 2.0. Données indicatives, à vérifier sur le terrain.";
