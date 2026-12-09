// Reconnaissance d'une adresse par l'Annuaire de l'administration : logique PURE (aucun accès réseau ni magasin),
// pour être essayée par node seul (`node outils/essais-reconnaissance.mjs`). PROPOSITION, NON DÉPLOYÉE (09/12/2026).
//
// Corrige la faille relevée le 09/12 (RECENSEMENT.md, § 1 ; PARCOURS.md, R4) :
//  1. des domaines de fournisseurs d'accès (ozone.net, cegetel.net, akeonet.com…) figurent dans des fiches de mairies :
//     n'importe quel abonné était « reconnu par le domaine ». Désormais, pour ces domaines comme pour les messageries
//     grand public, seule l'ADRESSE EXACTE inscrite sur une fiche compte ;
//  2. les domaines nationaux sans voirie (intérieur, finances, justice…) ne sont plus reconnus pour un inventaire,
//     ni par le domaine ni par l'adresse exacte : vérification à la main seulement ;
//  3. les domaines d'un ministère partagés par des centaines de services (developpement-durable.gouv.fr…) ne
//     prouvent pas le service : adresse exacte seulement (la règle propre au réseau national vient avec les périmètres) ;
//  4. l'index ne garde plus « la première fiche rencontrée » pour un domaine (departement13.fr tombait sur les
//     Archives) : toutes les fiches sont gardées, et la fiche retenue est celle du type gestionnaire.

/** Messageries grand public et fournisseurs d'accès : jamais acceptés par leur seul domaine (décision 1 du 06/12,
 *  liste complétée le 09/12 d'après le recensement : fournisseurs vus dans les fiches de mairies). Liste tenue à la
 *  main, relue une fois par an. Un sous-domaine (ex. « x.orange.fr ») est traité comme son domaine. */
export const MESSAGERIES_GRAND_PUBLIC = new Set([
  "gmail.com", "googlemail.com", "wanadoo.fr", "orange.fr", "laposte.net", "free.fr", "sfr.fr", "neuf.fr",
  "hotmail.fr", "hotmail.com", "outlook.fr", "outlook.com", "live.fr", "live.com", "msn.com", "yahoo.fr", "yahoo.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "aol.fr", "bbox.fr", "numericable.fr", "gmx.fr", "gmx.com", "gmx.net",
  "protonmail.com", "proton.me", "pm.me", "nordnet.fr", "tutanota.com", "mailo.com", "netcourrier.com", "lavache.com",
  "club-internet.fr", "aliceadsl.fr", "alicepro.fr", "infonie.fr", "voila.fr", "cario.fr", "noos.fr", "9online.fr",
  "dartybox.com", "evhr.net", "sfr.net", "red.fr", "bouyguestelecom.fr",
  // fournisseurs d'accès professionnels ou locaux vus dans les fiches de mairies (RECENSEMENT.md, § 1)
  "ozone.net", "cegetel.net", "akeonet.com", "west-telecom.com", "mcom.fr", "9business.fr", "wibox.fr", "tubeo.eu",
  "k-net.fr", "adeli.biz", "nerim.net", "oleane.com", "magic.fr",
  // outre-mer
  "mail.pf", "canl.nc", "lagoon.nc", "mls.nc", "outremer.com", "wanadoo.re", "orange.re", "only.fr",
]);

/** Domaines nationaux SANS voirie : ni le domaine ni l'adresse exacte n'ouvrent un inventaire (vérification à la
 *  main seulement). Sous-domaines compris (gendarmerie.interieur.gouv.fr, dgfip.finances.gouv.fr…). */
export const NATIONAUX_SANS_VOIRIE = new Set([
  "interieur.gouv.fr", "finances.gouv.fr", "justice.fr", "justice.gouv.fr", "culture.gouv.fr", "defense.gouv.fr",
  "intradef.gouv.fr", "education.gouv.fr", "enseignementsup-recherche.gouv.fr", "sante.gouv.fr", "ars.sante.fr",
  "social.gouv.fr", "travail.gouv.fr", "francetravail.fr", "pole-emploi.fr", "caf.fr", "msa.fr", "urssaf.fr",
  "assurance-maladie.fr", "france-services.gouv.fr", "laposte.fr", "diplomatie.gouv.fr", "insee.fr", "pref.gouv.fr",
  "ccomptes.fr", "conseil-etat.fr", "juradm.fr", "ofii.fr", "ofpra.gouv.fr",
]);
/** Rectorats et académies : « ac-<nom>.fr ». */
const ACADEMIE = /^ac-[a-z-]+\.fr$/;

/** Domaines d'un ministère ou d'un établissement national, partagés par des centaines de services : le domaine
 *  prouve « agent de l'État », pas le service. Adresse exacte de l'Annuaire seulement (la règle du réseau routier
 *  national pour developpement-durable.gouv.fr est ajoutée par les périmètres, PARCOURS.md § 4 bis). */
export const NATIONAUX_PARTAGES = new Set([
  "developpement-durable.gouv.fr", "equipement.gouv.fr", "i-carre.net", "agriculture.gouv.fr",
  "equipement-agriculture.gouv.fr", "onf.fr", "vnf.fr", "ofb.gouv.fr", "cerema.fr", "mer.gouv.fr",
]);

/** Vrai si `domaine` est l'un des domaines de `liste` ou l'un de leurs sous-domaines. */
export function dansListe(domaine: string, liste: Set<string>): boolean {
  if (liste.has(domaine)) return true;
  for (let i = domaine.indexOf("."); i >= 0; i = domaine.indexOf(".", i + 1)) {
    if (liste.has(domaine.slice(i + 1))) return true;
  }
  return false;
}

export const estMessagerieOuFournisseur = (d: string) => dansListe(d, MESSAGERIES_GRAND_PUBLIC);
export const estNationalSansVoirie = (d: string) => dansListe(d, NATIONAUX_SANS_VOIRIE) || ACADEMIE.test(d);
export const estNationalPartage = (d: string) => dansListe(d, NATIONAUX_PARTAGES);

// ---------------------------------------------------------------- catégorie d'une fiche

/** Catégorie d'organisation tirée du type de service de l'Annuaire (`pivot.type_service_local`) et du SIREN. */
export type Categorie =
  | "commune" | "epci" | "departement" | "dir"          // gestionnaires de voirie
  | "region" | "etat_departement" | "etat_region"        // services publics sans inventaire au lancement
  | "autre";                                             // archives, musée, bibliothèque, école…

/** Rang de choix : plus petit = préféré quand un domaine porte plusieurs fiches. */
export const RANG: Record<Categorie, number> = {
  commune: 1, epci: 1, departement: 1, dir: 1, region: 2, etat_departement: 3, etat_region: 3, autre: 9,
};

const DEPARTEMENTAUX_ETAT = new Set(["ddt", "dml", "prefecture", "sous_pref", "ddpp", "ddcspp", "ddets", "ddetspp", "sdis"]);
const REGIONAUX_ETAT = new Set(["dreal", "dreal_ut", "drieat", "drieat_ut", "deal", "prefecture_region", "sgar"]);

/** Fiche de l'Annuaire telle que la rend l'export (champs choisis par `select`). `pivot` peut arriver en texte JSON. */
export type FicheBrute = {
  id: string;
  nom: string;
  adresse_courriel?: string | null;
  pivot?: string | { type_service_local?: string; code_insee_commune?: string[] }[] | null;
  code_insee_commune?: string | null;
  siren?: string | null;
};

/** Ce que l'index garde d'une fiche : de quoi choisir la fiche et, plus tard, déduire le périmètre. */
export type FicheIndex = { nom: string; categorie: Categorie; types: string[]; insee: string[]; siren?: string };

function lirePivot(f: FicheBrute): { type_service_local?: string; code_insee_commune?: string[] }[] {
  if (!f.pivot) return [];
  if (Array.isArray(f.pivot)) return f.pivot;
  try { const p = JSON.parse(f.pivot); return Array.isArray(p) ? p : []; } catch { return []; }
}

export function categorieDe(types: string[], siren: string | undefined, sirensDepartements: Set<string>): Categorie {
  const t = new Set(types);
  if ([...t].some((x) => x.startsWith("mairie"))) return "commune";
  if (t.has("epci")) return "epci";
  // Les services d'un département (archives, MDS, PMI) portent le SIREN du département : ils sont le département.
  if (t.has("cg") || (siren && sirensDepartements.has(siren))) return "departement";
  if (t.has("did_routes")) return "dir";
  if (t.has("cr") || t.has("mr")) return "region";
  if ([...t].some((x) => DEPARTEMENTAUX_ETAT.has(x))) return "etat_departement";
  if ([...t].some((x) => REGIONAUX_ETAT.has(x))) return "etat_region";
  return "autre";
}

/** Adresse en minuscules et de forme plausible, sinon `null` (même règle à l'inscription et dans l'index).
 *  ASCII seulement (relecture du 09/12) : un caractère Unicode qui deviendrait ASCII en minuscules (signe Kelvin
 *  « K » → « k ») ou un caractère invisible (espace sans chasse) ne doit pas fabriquer une adresse d'un autre domaine. */
export function normaliserAdresse(brute: unknown): string | null {
  if (typeof brute !== "string") return null;
  const t = brute.trim();
  if (/[^\x21-\x7e]/.test(t)) return null;
  const a = t.toLowerCase();
  if (a.length > 254 || !/^[^\s@<>()",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(a)) return null;
  return a;
}

export function adressesDe(f: FicheBrute): string[] {
  const out: string[] = [];
  for (const brute of (f.adresse_courriel || "").split(/[;,\s]+/)) {
    const a = normaliserAdresse(brute.replace(/\.+$/, ""));
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
}

// ---------------------------------------------------------------- l'index

export type IndexAnnuaire = {
  lu_le: string;
  version: 2;
  /** domaine → identifiants des fiches qui l'emploient (toutes, plus de « première fiche »). Les messageries et
   *  fournisseurs d'accès n'y figurent pas. */
  domaines: Record<string, string[]>;
  /** adresse exacte → identifiants des fiches qui la portent. */
  adresses: Record<string, string[]>;
  fiches: Record<string, FicheIndex>;
};

export function construireIndex(fiches: FicheBrute[], luLe: string): IndexAnnuaire {
  const sirensDepartements = new Set<string>();
  for (const f of fiches) {
    if (f.siren && lirePivot(f).some((e) => e.type_service_local === "cg")) sirensDepartements.add(f.siren);
  }
  const index: IndexAnnuaire = { lu_le: luLe, version: 2, domaines: {}, adresses: {}, fiches: {} };
  const ajouter = (table: Record<string, string[]>, cle: string, id: string) => {
    const l = (table[cle] ??= []);
    if (!l.includes(id)) l.push(id);
  };
  for (const f of fiches) {
    const adresses = adressesDe(f);
    if (!adresses.length) continue; // fiche sans courriel : rien à reconnaître
    const pivot = lirePivot(f);
    const types = pivot.map((e) => e.type_service_local).filter((x): x is string => !!x);
    const insee = [...new Set(pivot.flatMap((e) => e.code_insee_commune || []))];
    if (!insee.length && f.code_insee_commune) insee.push(f.code_insee_commune);
    const siren = f.siren || undefined;
    index.fiches[f.id] = { nom: f.nom, categorie: categorieDe(types, siren, sirensDepartements), types, insee, ...(siren ? { siren } : {}) };
    for (const a of adresses) {
      ajouter(index.adresses, a, f.id);
      const d = a.slice(a.lastIndexOf("@") + 1);
      if (!estMessagerieOuFournisseur(d)) ajouter(index.domaines, d, f.id);
    }
  }
  return index;
}

/** Ancien index (une fiche par clé, sans `fiches`) : lu tel quel jusqu'au premier rafraîchissement de la nuit. */
type IndexAncien = { domaines: Record<string, string | string[]>; adresses: Record<string, string | string[]>; fiches?: Record<string, FicheIndex> };
const enListe = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Parmi des fiches, celle du type gestionnaire le plus fort (ordre de l'index à rang égal). */
export function choisirFiche(ids: string[], fiches: Record<string, FicheIndex> | undefined): string | null {
  let meilleure: string | null = null, rang = Infinity;
  for (const id of ids) {
    const r = fiches?.[id] ? RANG[fiches[id].categorie] : RANG.autre;
    if (r < rang) { meilleure = id; rang = r; }
  }
  return meilleure;
}

export type Reconnaissance = { regle: "domaine" | "adresse_exacte"; fiche: string; fiches: string[] };

/**
 * Ordre de décision (09/12) : domaine national sans voirie → non reconnu ; adresse exacte inscrite sur une fiche →
 * reconnue par ces fiches ; domaine de messagerie, de fournisseur d'accès ou de ministère partagé → non reconnu par
 * le domaine ; sinon domaine présent dans l'index → reconnu, la fiche retenue étant celle du type gestionnaire.
 * `null` : la vérification à la main prend le relais (pas de refus sec, décision du 07/12).
 */
export function reconnaitreDans(index: IndexAncien, adresse: string): Reconnaissance | null {
  const domaine = adresse.slice(adresse.lastIndexOf("@") + 1);
  if (estNationalSansVoirie(domaine)) return null;
  const exactes = enListe(index.adresses[adresse]);
  if (exactes.length) return { regle: "adresse_exacte", fiche: choisirFiche(exactes, index.fiches)!, fiches: exactes };
  if (estMessagerieOuFournisseur(domaine) || estNationalPartage(domaine)) return null;
  const parDomaine = enListe(index.domaines[domaine]);
  if (parDomaine.length) return { regle: "domaine", fiche: choisirFiche(parDomaine, index.fiches)!, fiches: parDomaine };
  return null;
}
