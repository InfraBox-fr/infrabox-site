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
// « inventaire-a-verifier » (adresses hors Annuaire, vérifiées à la main sous 24 h, effacées au bout de 7 jours).

import { getStore } from "@netlify/blobs";
import { createHmac, createHash, randomUUID, timingSafeEqual } from "node:crypto";

export const SIX_MOIS_S = 183 * 24 * 3600; // reconnu 6 mois sur son poste (décision du 06/12)
export const DEUX_ANS_MS = 730 * 24 * 3600 * 1000; // effacement après 2 ans d'inactivité (décision du 06/12)
export const VINGT_QUATRE_H_MS = 24 * 3600 * 1000; // validité du lien de confirmation
export const DELAI_ANNONCE = "sous 15 jours"; // commune non traitée (décision du 06/12)
export const SEPT_JOURS_MS = 7 * 24 * 3600 * 1000; // adresse à vérifier à la main, non traitée : effacée

/** Messageries grand public : jamais acceptées par leur seul domaine (décision 1 du 06/12). */
export const MESSAGERIES_GRAND_PUBLIC = new Set([
  "gmail.com", "googlemail.com", "wanadoo.fr", "orange.fr", "laposte.net", "free.fr", "sfr.fr", "neuf.fr",
  "hotmail.fr", "hotmail.com", "outlook.fr", "outlook.com", "live.fr", "yahoo.fr", "yahoo.com", "icloud.com",
  "me.com", "aol.com", "bbox.fr", "numericable.fr", "gmx.fr", "protonmail.com", "proton.me",
]);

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

export function normaliserAdresse(brute: unknown): string | null {
  if (typeof brute !== "string") return null;
  const a = brute.trim().toLowerCase();
  if (a.length > 254 || !/^[^\s@<>()",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(a)) return null;
  return a;
}

export const domaineDe = (adresse: string) => adresse.slice(adresse.lastIndexOf("@") + 1);

export const codeInseeValide = (c: unknown): c is string => typeof c === "string" && /^(\d{5}|2[AB]\d{3})$/.test(c);

/** Empreinte salée : les compteurs ne gardent jamais une adresse en clair. */
export function empreinte(texte: string): string {
  return createHash("sha256").update(variable("INFRABOX_SEL_EMPREINTES")).update(texte).digest("hex").slice(0, 32);
}

// ---------------------------------------------------------------- jetons signés (HMAC)

export function signer(charge: Record<string, unknown>): string {
  const corps = Buffer.from(JSON.stringify(charge)).toString("base64url");
  const sig = createHmac("sha256", variable("INFRABOX_CLE_SIGNATURE")).update(corps).digest("base64url");
  return `${corps}.${sig}`;
}

export function verifier<T extends { exp: number }>(jeton: string | null | undefined): T | null {
  if (!jeton || !jeton.includes(".")) return null;
  const [corps, sig] = jeton.split(".", 2);
  const attendu = createHmac("sha256", variable("INFRABOX_CLE_SIGNATURE")).update(corps).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(attendu);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const charge = JSON.parse(Buffer.from(corps, "base64url").toString()) as T;
    return charge.exp > Date.now() ? charge : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- session (cookie, 6 mois)

const COOKIE = "infrabox_inventaire";

export function cookieDeSession(idInscrit: string): string {
  const jeton = signer({ id: idInscrit, exp: Date.now() + SIX_MOIS_S * 1000 });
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
  historique: { insee: string; nom: string; service: "inventaire"; version: string; le: string }[];
  // motif « photos » : couverture Panoramax insuffisante, l'inscrit veut être prévenu (décision du 07/12)
  en_attente: { insee: string; nom: string; demande_le: string; motif?: "photos" }[];
};

/** Adresse hors Annuaire, en attente de la vérification à la main (décision du 07/12 : pas de refus sec). */
export type AVerifier = { id: string; adresse: string; prospection_refusee: boolean; demande_le: string };

export async function inscritDeLaSession(req: Request): Promise<Inscrit | null> {
  const brut = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const charge = verifier<{ id: string; exp: number }>(brut?.slice(COOKIE.length + 1));
  if (!charge) return null;
  return (await magasin("inventaire-inscrits").get(charge.id, { type: "json" })) as Inscrit | null;
}

export async function enregistrer(inscrit: Inscrit): Promise<void> {
  inscrit.derniere_action = new Date().toISOString();
  delete inscrit.avertissement_inactivite;
  await magasin("inventaire-inscrits").setJSON(inscrit.id, inscrit);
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
export type Reconnaissance = { regle: "domaine" | "adresse_exacte"; fiche: string } | null;

/**
 * Décision 1 du 06/12 : le domaine propre figure dans l'Annuaire, sinon l'adresse exacte y est inscrite ; une
 * messagerie grand public ne suffit jamais seule. Décision 2 : tout service public, pour n'importe quelle commune,
 * donc on cherche dans TOUT l'Annuaire (index rafraîchi chaque jour par `inventaire-annuaire`).
 * Licence de l'Annuaire : LO 2.0, « Service-Public.gouv.fr/DILA ». On ne s'en sert que pour vérifier.
 */
export async function reconnaitre(adresse: string): Promise<Reconnaissance | "annuaire_indisponible"> {
  const index = (await magasin("inventaire-annuaire").get("index", { type: "json" })) as {
    domaines: Record<string, string>;
    adresses: Record<string, string>;
  } | null;
  if (!index) return "annuaire_indisponible";
  const domaine = domaineDe(adresse);
  if (!MESSAGERIES_GRAND_PUBLIC.has(domaine) && index.domaines[domaine]) {
    return { regle: "domaine", fiche: index.domaines[domaine] };
  }
  if (index.adresses[adresse]) return { regle: "adresse_exacte", fiche: index.adresses[adresse] };
  return null;
}

// ---------------------------------------------------------------- mails

/** Le lien de confirmation (24 h) : la preuve voyage dans le jeton signé, rien n'est gardé avant le clic. */
export async function envoyerLienDAcces(adresse: string, regle: Regle, fiche: string, prospection_refusee: boolean): Promise<void> {
  const jeton = signer({
    adresse, regle, fiche, prospection_refusee, lue_le: new Date().toISOString(), exp: Date.now() + VINGT_QUATRE_H_MS,
  });
  const lien = `${variable("INFRABOX_URL_SITE")}/#inventaire-confirmer=${encodeURIComponent(jeton)}`;
  await envoyerMail(adresse, "Votre lien d'accès à l'Inventaire de ma commune",
    `Bonjour,\n\nPour terminer votre inscription, ouvrez ce lien puis cliquez sur « Confirmer » (valable 24 heures) :\n${lien}\n\n` +
    `Vous n'avez rien demandé ? Ignorez ce message : rien n'est conservé.\n\nInfraBox`);
}

/**
 * Envoi par le prestataire (non choisi : le format de la requête est à adapter à son API). Sans
 * INFRABOX_MAIL_API_URL, rien ne part : le mail est seulement noté dans le journal de la fonction, sans l'adresse.
 */
export async function envoyerMail(a: string, objet: string, texte: string): Promise<void> {
  const url = process.env.INFRABOX_MAIL_API_URL;
  if (!url) {
    console.log(`[mail non envoyé : prestataire non réglé] objet=${objet}`);
    return;
  }
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${variable("INFRABOX_MAIL_API_CLE")}` },
    body: JSON.stringify({ from: variable("INFRABOX_EXPEDITEUR"), to: a, subject: objet, text: texte }),
  });
  if (!r.ok) throw new Error(`envoi refusé par le prestataire (${r.status})`);
}

/**
 * Notification aux fondateurs : AUCUNE donnée personnelle dans le mail, seulement un
 * lien vers la liste protégée. Les destinataires viennent de INFRABOX_NOTIFICATIONS_INTERNES.
 */
// 07/12/2026 : « detail » (facultatif) dit quelle commune a été demandée, pour savoir sans ouvrir la liste où faire
// tourner le moteur. Un nom de commune et son code INSEE ne sont pas des données personnelles.
export async function notifierLesFondateurs(
  evenement: "inscription" | "file_attente" | "attente_photos" | "a_verifier" | "annuaire", detail?: string,
): Promise<void> {
  const destinataires = (process.env.INFRABOX_NOTIFICATIONS_INTERNES || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const libelle = {
    inscription: "Nouvelle inscription à l'inventaire",
    file_attente: "Une commune a été demandée (file d'attente)",
    attente_photos: "Quelqu'un veut être prévenu quand une commune aura assez de photos de rue",
    a_verifier: "Une adresse est à vérifier à la main (sous 24 h)",
    annuaire: "L'index de l'Annuaire n'a pas pu être rafraîchi",
  }[evenement];
  const lien = `${variable("INFRABOX_URL_SITE")}/api/inventaire/admin`;
  for (const d of destinataires) {
    const suffixe = detail ? ` : ${detail}` : "";
    await envoyerMail(d, `[InfraBox] ${libelle}${suffixe}`, `${libelle}${suffixe}.\n\nVoir la liste (accès protégé) : ${lien}\n`);
  }
}

export const ATTRIBUTION =
  "Inventaire relevé par InfraBox d'après les photos de rue Panoramax et les données de l'IGN " +
  "(BD ORTHO®, BD TOPO®, LiDAR HD), sous Licence Ouverte Etalab 2.0. Données indicatives, à vérifier sur le terrain.";
