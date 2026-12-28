// Le lien d'une commune, tel qu'une messagerie le montre : son nom et trois chiffres au plus, les mêmes que ceux de l'accueil.
// Rien n'est recompté ici : les nombres sortent des fonctions et des fichiers de l'accueil (site/accueil/accueil-calcul.mjs,
// voirie-comptee.mjs, site/donnees/communes/), embarqués avec les fonctions (« included_files » de netlify.toml).
// Servi par netlify/functions/partage-page.mts et partage-image.mts. Essais : outils/essais-partage.mjs.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as C from "../../site/accueil/accueil-calcul.mjs";
import { cheminCommune } from "../../site/accueil/partage.mjs";
import { textes as textesVoirie } from "../../site/accueil/voirie-comptee.mjs";
import { CATALOGUE_LIVRE } from "./inventaire-catalogue.mts";

export type Chiffre = { nombre: string; nom: string; osm: boolean };
export type Apercu = { code: string; dep: string; nom: string; situation: string; chiffres: Chiffre[]; osm: boolean; chemin: string; ancre: string; image: string };

/** En dessous, un nombre ne dit rien d'une commune (« 2 bancs ») : l'image prend un autre chiffre, ou aucun. */
const MINIMUM = 10;
const AU_PLUS = 3;
/** À augmenter quand le dessin de l'image change : son adresse change, les messageries la redemandent. */
const DESSIN = 1;
/** Le nom d'un objet après son nombre ; les autres gardent celui de l'accueil. */
const NOMS: Record<string, string> = { arbres: "arbres", candelabres: "candélabres" };

/** Où sont les fichiers embarqués : à la racine du paquet de la fonction, sinon en remontant depuis ce module (copie locale). */
function dossiers(): string[] {
  const d = [process.cwd(), process.env.LAMBDA_TASK_ROOT || ""];
  try { let x = path.dirname(fileURLToPath(import.meta.url)); for (let i = 0; i < 5; i++) { d.push(x); x = path.dirname(x); } } catch { /* module sans adresse de fichier */ }
  return [...new Set(d.filter(Boolean))];
}
/** Un fichier du dépôt, ou null. « chemin » vient toujours du code, jamais d'une requête. */
export async function lireDuDepot(chemin: string): Promise<Uint8Array | null> {
  for (const d of dossiers()) { try { return new Uint8Array(await readFile(path.join(d, chemin))); } catch { /* dossier suivant */ } }
  return null;
}
/** Lu une fois par instance : ces fichiers ne changent qu'avec un déploiement (9 Mo en tout). */
const lus = new Map<string, Promise<any>>();
function lireJson(chemin: string): Promise<any> {
  if (!lus.has(chemin)) lus.set(chemin, lireDuDepot(chemin).then((f) => (f ? JSON.parse(new TextDecoder().decode(f)) : null)).catch((e) => { lus.delete(chemin); throw e; }));
  return lus.get(chemin)!;
}

const minuscule = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Ce que montre le lien d'une commune ; null si le code n'est pas celui d'une commune du site. */
export async function apercuDe(codeDemande: string): Promise<Apercu | null> {
  const code = codeDemande.toUpperCase();
  if (!C.INSEE.test(code)) return null;
  const dep = C.depDe(code);
  const [territoire, objets, voirie] = await Promise.all([lireJson(`site/accueil/donnees/territoires/${dep}.json`), lireJson(`site/donnees/communes/${dep}.json`), lireJson(`site/accueil/donnees/voirie/${dep}.json`)]);
  if (!territoire || !Object.hasOwn(territoire.communes, code)) return null;
  const nom: string = territoire.communes[code], ici = { type: "commune", code, nom };

  const releve = objets && Object.hasOwn(objets, code) ? { osm: objets[code].osm, date: objets._meta.osm.date } : null;
  const livre = CATALOGUE_LIVRE[`commune:${code}`], couches = Object.entries(livre?.couches ?? {});
  const inventaires = couches.length ? { [code]: { nom, couches, total: couches.reduce((s, [, n]) => s + (n as number), 0) } } : {};
  const lignes: any[] = C.entrees({ ici, releve, inventaires }).donnees;          // les lignes de l'accueil, dans leur ordre
  const inventaire = lignes.find((x) => x.id === "inventaire"), route = voirie && Object.hasOwn(voirie, code) ? textesVoirie(voirie._meta, voirie[code]) : null;
  const points: Chiffre[] = lignes.filter((x) => x.cles && x.n >= MINIMUM).map((x) => ({ nombre: C.nombreFr(x.n), nom: NOMS[x.id] ?? minuscule(x.nom), osm: true }));
  const chiffres: Chiffre[] = [
    ...(inventaire ? [{ nombre: C.nombreFr(inventaire.n), nom: "objets relevés par InfraCarto", osm: false }] : []),
    ...points.slice(0, AU_PLUS - (inventaire ? 1 : 0) - (route ? 1 : 0)),
    ...(route ? [{ nombre: route.longueur, nom: "de voirie communale, d’après l’État", osm: false }] : []),
  ];
  const situation: string = C.situation(ici, null);
  const empreinte = createHash("sha256").update(JSON.stringify([DESSIN, nom, situation, chiffres])).digest("hex").slice(0, 8);
  return { code, dep, nom, situation, chiffres, osm: chiffres.some((x) => x.osm), chemin: cheminCommune(code, nom), ancre: `/${C.adresseDe(ici)}`, image: `/apercu/${code}-${empreinte}.png` };
}

/** L'image de tout le site, fabriquée par outils/apercu/image_generale.mjs ; celle de secours aussi. */
export const IMAGE_GENERALE = "/icones/apercu.png";
/** L'origine demandée : les messageries veulent des adresses entières, et le site n'écrit la sienne nulle part. */
export function origineDe(req: Request): string {
  const u = new URL(req.url);
  return /^(localhost|127\.0\.0\.1)$/.test(u.hostname) ? u.origin : `https://${u.host}`;
}
/** Gardé par le réseau de Netlify jusqu'au prochain déploiement (qui vide le cache), un seul exemplaire pour tous, quels que
 *  soient les paramètres qu'une messagerie ajoute à l'adresse ; une heure chez le visiteur. */
export const EN_CACHE = {
  "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, durable, max-age=31536000", "netlify-vary": "query=aucun",
  "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow",       // bêta-test : à retirer avec la règle « /* » de netlify.toml
};
export const versAilleurs = (adresse: string) => new Response(null, { status: 302, headers: { ...EN_CACHE, location: adresse } });
