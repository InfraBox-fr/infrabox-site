// Le formulaire « Une idée, un bug ? » et le compteur du site (28/12/2026) : règles communes, sans accès réseau sauf les
// magasins. Fonctions : retours.mts (envoyer, effacer), mesure.mts (compter), suivi.mts (lire, avec une clé),
// retours-purge.mts (durées). Rien ici ne dépend des réglages de l'inscription : tout marche dans les trois états du site.
//
// Magasins Netlify Blobs (à Francfort, comme les autres ; « essai-… » sur les aperçus, voir `magasin`) :
//  - « retours-messages », clé AAAA-MM-JJ/<numéro> : {numero, le, nature, message, page, territoire, appareil}, 12 mois ;
//  - « mesure-jours », clé jour/AAAA-MM-JJ/<0 à 15> : les totaux du jour, en seize parts ; clé total/AAAA-MM-JJ : la somme,
//    faite la nuit ; 25 mois. Des totaux seulement : ni adresse IP, ni heure, ni identifiant, ni suite de pages.
import { territoireConnu } from "./codes-connus.mts";
import { json, magasin } from "./inventaire.mts";
export { territoireConnu } from "./codes-connus.mts";

// ---------------------------------------------------------------- jours et durées

export const MOIS_RETOURS = 12, MOIS_MESURE = 25;
/** Le jour à Paris, « 2026-12-28 ». */
export const jourDe = (d = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export const jourValide = (j: unknown): j is string => typeof j === "string" && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(j);
/** Le même jour, n mois plus tôt (« 2026-03-31 » moins un mois : « 2026-02-28 »). */
export function moinsDesMois(jour: string, n: number): string {
  const [a, m, j] = jour.split("-").map(Number), fin = new Date(Date.UTC(a, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 - n, Math.min(j, fin))).toISOString().slice(0, 10);
}
export const moinsDesJours = (jour: string, n: number): string => new Date(Date.parse(jour) - n * 24 * 3600 * 1000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- requêtes

/** Refuse ce qui vient de la page d'un autre site. Un navigateur dit d'où part la requête ; un vieux navigateur donne au moins l'origine. */
export function memeSite(req: Request): boolean {
  const depuis = req.headers.get("sec-fetch-site");
  if (depuis) return depuis === "same-origin";
  const origine = req.headers.get("origin");
  if (!origine) return true;
  try { return [new URL(req.url).host, req.headers.get("host")].includes(new URL(origine).host); } catch { return false; }
}
/** Le corps JSON, s'il est annoncé comme tel et tient dans `max` octets ; sinon null. */
export async function corpsJson(req: Request, max: number): Promise<Record<string, unknown> | null> {
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "") || Number(req.headers.get("content-length") || 0) > max) return null;
  const texte = await req.text();
  if (Buffer.byteLength(texte) > max) return null;
  try { const v = JSON.parse(texte); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}
export const refusAutreSite = (): Response => json({ erreur: "autre_site" }, 403);

// ---------------------------------------------------------------- le compteur

export const PAGES = ["accueil", "redaction", "aot", "aot-carte", "arretes", "infratrafic", "materiel", "debroussaillement", "old-reseau", "terrain"];
export const OUTILS = ["donnees", "documentation", "inventaire", ...PAGES.slice(1)];
/** Les faits qui se comptent : « visite », « arrivee_partage », « partage », « page:… », « ouvert:… », « fini:… », « territoire:commune:… ». */
export function faitConnu(f: unknown): f is string {
  if (typeof f !== "string" || f.length > 70) return false;
  if (f === "visite" || f === "arrivee_partage" || f === "partage") return true;
  const i = f.indexOf(":"), sorte = f.slice(0, i), code = f.slice(i + 1);
  return sorte === "page" ? PAGES.includes(code) : sorte === "ouvert" || sorte === "fini" ? OUTILS.includes(code) : sorte === "territoire" && territoireConnu(code);
}
/** Les robots qui se nomment. Le nom du logiciel est lu au passage, jamais gardé. */
export const estRobot = (nom: string | null): boolean => !nom || /(?<!cu)bot(?:\b|[/ _-])|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|curl|wget|python|node|axios|go-http|java\/|monitor|uptime/i.test(nom);

export type Totaux = Record<string, number>;
export const PARTS = 16;
export const MAGASIN_MESURE = "mesure-jours", MAGASIN_RETOURS = "retours-messages";
type Avec = { getWithMetadata: (cle: string, o: { type: "json" }) => Promise<{ data: unknown; etag?: string } | null> };
const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Ajoute 1 à chaque fait du jour. Une part tirée au hasard est lue puis réécrite seulement si personne ne l'a changée entre
 * les deux (écriture conditionnelle : `onlyIfMatch`, ou `onlyIfNew` la première fois) ; sinon on recommence avec une autre
 * part. Deux envois au même instant ne s'effacent donc jamais. Faux si rien n'a pu être écrit.
 */
export async function ajouter(jour: string, faits: string[], essais = 12): Promise<boolean> {
  const store = magasin(MAGASIN_MESURE) as ReturnType<typeof magasin> & Avec;
  for (let k = 0; k < essais; k++) {
    if (k) await attendre(Math.random() * 25 * k);
    const cle = `jour/${jour}/${Math.floor(Math.random() * PARTS)}`, lu = await store.getWithMetadata(cle, { type: "json" });
    if (lu && !lu.etag) continue; // sans repère, l'écriture pourrait effacer celle d'un autre : on tente une autre part
    const totaux: Totaux = { ...(lu?.data as Totaux | undefined) };
    for (const f of faits) totaux[f] = (totaux[f] ?? 0) + 1;
    const r = (await store.setJSON(cle, totaux, lu ? { onlyIfMatch: lu.etag! } : { onlyIfNew: true })) as { modified?: boolean };
    if (r?.modified === true) return true;
  }
  return false;
}

export function additionner(parts: (Totaux | null)[]): Totaux {
  const somme: Totaux = {};
  for (const p of parts) for (const [k, n] of Object.entries(p ?? {})) if (Number.isFinite(n)) somme[k] = (somme[k] ?? 0) + n;
  return somme;
}
/** Applique f à chaque élément, vingt-cinq à la fois. */
export async function parPaquets<A, B>(liste: A[], f: (a: A) => Promise<B>, taille = 25): Promise<B[]> {
  const sorties: B[] = [];
  for (let i = 0; i < liste.length; i += taille) sorties.push(...await Promise.all(liste.slice(i, i + taille).map(f)));
  return sorties;
}
/** Clés du compteur, par jour. La somme de la nuit, quand elle existe, remplace les parts : elles ne se comptent pas deux fois. */
export function clesParJour(cles: string[]): Map<string, { total: string | null; parts: string[] }> {
  const jours = new Map<string, { total: string | null; parts: string[] }>();
  for (const cle of cles) {
    const [sorte, jour] = cle.split("/");
    if (!jourValide(jour)) continue;
    if (!jours.has(jour)) jours.set(jour, { total: null, parts: [] });
    if (sorte === "total") jours.get(jour)!.total = cle; else jours.get(jour)!.parts.push(cle);
  }
  return jours;
}

// ---------------------------------------------------------------- le formulaire

export const NATURES = ["idee", "bug", "erreur"];
export const PAGES_RETOURS = [...PAGES, "donnees", "documentation", "applications", "ia", "qui", "mentions", "acces"];
export const MESSAGE_MAX = 2000, DELAI_MIN_MS = 3000, PLAFOND_PAR_JOUR = 300;
export type Retour = { numero: string; le: string; nature: string; message: string; page: string; territoire: string | null; appareil: "telephone" | "ordinateur" };

/** Le numéro remis à l'envoi : le jour, puis dix signes tirés au hasard par le navigateur (près de 50 bits). Il sert à effacer. */
const SIGNES = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const envoiValide = (v: unknown): v is string => typeof v === "string" && v.length === 10 && [...v].every((c) => SIGNES.includes(c));
export const numeroDe = (jour: string, envoi: string): string => `${jour.slice(2).replace(/-/g, "")}-${envoi.slice(0, 5)}-${envoi.slice(5)}`;
export const cleDuNumero = (numero: string): string | null => {
  const m = /^(\d\d)(\d\d)(\d\d)-?([2-9A-Z]{5})-?([2-9A-Z]{5})$/.exec(numero.toUpperCase().replace(/[\s–—]+/g, ""));
  const jour = m && `20${m[1]}-${m[2]}-${m[3]}`;
  return jour && jourValide(jour) && envoiValide(m![4] + m![5]) ? `${jour}/${numeroDe(jour, m![4] + m![5])}` : null;
};

/** Le texte tel qu'il sera gardé : sans signes invisibles ni sens d'écriture forcé, avec au plus une ligne vide de suite. */
export const nettoyer = (v: unknown): string => (typeof v === "string" ? v : "").normalize("NFC").replace(/\r\n?/g, "\n")
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e0fff}]/gu, "")
  .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

const COURRIEL = /[\p{L}\d._%+'-]+\s?(?:@|\(\s?(?:at|arobase)\s?\)|\[\s?(?:at|arobase)\s?\]|\sarobase\s)\s?[\p{L}\d-]+(?:\s?(?:\.|\(\s?(?:dot|point)\s?\)|\[\s?(?:dot|point)\s?\]|\spoint\s)\s?[\p{L}\d-]+)+/giu;
const TELEPHONES = [
  /(?<![\d.,+])0[1-9](?:([\s.-]?)\d{2})(?:\1\d{2}){3}(?!\d)/g,                   // 04 90 12 34 56, 04.90.12.34.56, 0490123456
  /(?<![\d.,+])0[1-9](?:[ \u00a0\u202f]?\d){8}(?!\d)/g,                          // 0490 123 456
  /(?:\+|(?<!\d)00)[1-9]\d{0,2}(?:[\s.-]{0,2}\(?\d\)?){7,12}(?!\d)/g,             // +33 (0)4 90 12 34 56, 0033 4…
];
/** Masque les adresses électroniques et les numéros de téléphone reconnus. Les noms, eux, ne se reconnaissent pas : le formulaire demande de ne pas en écrire. */
export function masquer(texte: string): { texte: string; masque: boolean } {
  let sortie = texte.replace(COURRIEL, "[adresse masquée]");
  for (const r of TELEPHONES) sortie = sortie.replace(r, "[numéro masqué]");
  return { texte: sortie, masque: sortie !== texte };
}
