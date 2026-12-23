// Le périmètre de chaque gestionnaire public : logique PURE (aucun accès réseau ni magasin), essayée par
// `node outils/essais-perimetres.mjs` (09/12/2026).
//
// Décisions de l'utilisateur du 09/12 (PARCOURS.md, § 4 bis), qui priment sur le reste :
//  - toute adresse @developpement-durable.gouv.fr → le réseau routier national non concédé (`reseau:rrn`), sans
//    déclaration ni vérification ; les autres services de l'État (préfecture, DDT(M), `<département>.gouv.fr`) et les
//    régions → données et outils en libre accès seulement, pas d'inventaire ;
//  - un département → son réseau départemental (`reseau:rd:<dep>`), pas les inventaires des communes ;
//  - une intercommunalité → toutes ses communes membres, au plus 3 inventaires en préparation à la fois ;
//  - un syndicat → les couches de sa compétence, après vérification à la main ;
//  - une mairie → sa commune (`commune:<insee>`, comme avant) ;
//  - le droit est attaché à l'adresse ; revalidation chaque année (sans confirmation sous 30 jours : suspendu) ;
//  - ce qui a déjà été obtenu reste téléchargeable, même hors du nouveau périmètre.
//
// TABLE DES PÉRIMÈTRES (magasin « inventaire-annuaire », clé « perimetres », publiée avec le catalogue par le
// précalcul mensuel côté moteur ; format `TablePerimetres` ci-dessous ; jeu d'exemple : outils/perimetres-exemple.json).
// La fiche de l'Annuaire donne la catégorie (index de la nuit) ; la table donne ce que l'Annuaire n'a pas :
// les communes membres des EPCI et des syndicats, les noms, les domaines connus hors courriels (site internet, table
// à la main) et les corrections fiche par fiche.

import {
  type FicheIndex, type IndexAnnuaire, dansListe, estMessagerieOuFournisseur, estNationalPartage, estNationalSansVoirie,
  reconnaitreDans,
} from "./inventaire-reconnaissance.mts";
import { nomDeCommune } from "./inventaire-beta.mts";

/** Réseaux sociaux, hébergeurs de sites et de blogs : un « site internet » de fiche sur ces domaines ne prouve rien
 *  (relecture du 09/12). Garde côté site ; le précalcul côté moteur doit aussi les écarter de `table.domaines`. */
export const HEBERGEURS_ET_RESEAUX = new Set([
  "facebook.com", "fb.com", "instagram.com", "twitter.com", "x.com", "linkedin.com", "youtube.com", "tiktok.com",
  "google.com", "sites.google.com", "wixsite.com", "wix.com", "wordpress.com", "blogspot.com", "blogspot.fr",
  "over-blog.com", "over-blog.fr", "e-monsite.com", "jimdo.com", "jimdofree.com", "webnode.fr", "webnode.com",
  "canalblog.com", "pagesperso-orange.fr", "free.fr", "site-solocal.com", "squarespace.com", "github.io",
  "netlify.app", "weebly.com", "mairie.fr", "mairie.com", "annuaire-mairie.fr", "service-public.fr",
]);
/** Vrai si un domaine ne doit jamais ouvrir un périmètre par la table des domaines. */
export const domaineExcluDeLaTable = (d: string) =>
  estMessagerieOuFournisseur(d) || estNationalSansVoirie(d) || estNationalPartage(d) || dansListe(d, HEBERGEURS_ET_RESEAUX);

export type TablePerimetres = {
  version: string;
  /** SIREN d'EPCI → libellé et communes membres (INSEE → nom). Source : API Géo `/epcis/{siren}/communes` ou BANATIC. */
  epci: Record<string, { libelle: string; communes: Record<string, string> }>;
  /** SIREN de syndicat → libellé, communes membres et couches de sa compétence (BANATIC + table à la main). */
  syndicats?: Record<string, { libelle: string; communes: Record<string, string>; couches: string[] }>;
  /** Code de département → nom. */
  departements: Record<string, string>;
  /** Noms des communes utiles (facultatif : sinon le nom de la fiche de mairie). */
  communes?: Record<string, string>;
  /** Domaines reconnus hors courriels de l'Annuaire (site internet de la fiche, table à la main) → clés de périmètre. */
  domaines?: Record<string, string[]>;
  /** Corrections : identifiant de fiche → clé de périmètre (ou "aucun"). */
  fiches?: Record<string, string>;
};

// ---------------------------------------------------------------- clés, produits, droits

/** Clé de périmètre : commune:<insee> · epci:<siren> · departement:<dep> · reseau:rrn · syndicat:<siren> ·
 *  libre:<texte> (services sans inventaire : préfecture, DDT(M), région, autre service public). */
export type ClePerimetre = string;
/** Produit du catalogue : commune:<insee> · reseau:rrn · reseau:rd:<dep>. */
export type ProduitId = string;

const INSEE = "(?:\\d{5}|2[AB]\\d{3})";
const DEP = "(?:\\d{2}|2[AB]|97\\d)";
const RE_PRODUIT = new RegExp(`^(?:commune:${INSEE}|reseau:rrn|reseau:rd:${DEP})$`);
export const produitValide = (p: unknown): p is ProduitId => typeof p === "string" && RE_PRODUIT.test(p);
export const produitCommune = (insee: string): ProduitId => `commune:${insee}`;
export const inseeDuProduit = (p: ProduitId): string | null => (p.startsWith("commune:") ? p.slice(8) : null);
/** Entrée d'historique ou de file : les anciennes n'ont que `insee` (reprise : `commune:<insee>`). */
export const produitDe = (e: { produit?: string; insee?: string }): ProduitId => e.produit ?? produitCommune(e.insee ?? "");
/** Clé de la file d'attente : l'INSEE pour une commune (comme avant), le produit sinon. */
export const cleDeFile = (p: ProduitId): string => inseeDuProduit(p) ?? p;

export function departementDe(insee: string | undefined): string | null {
  if (!insee) return null;
  return insee.startsWith("97") ? insee.slice(0, 3) : insee.slice(0, 2);
}

export type Droit = {
  id: string;
  type: "commune" | "epci" | "departement" | "reseau" | "syndicat";
  identifiant: string;                 // INSEE, SIREN, code de département, « rrn »
  libelle: string;
  emprise: { communes: string[] } | { reseau: string };
  couches?: string[];                  // restriction par compétence (syndicat) ; absent = toutes
  source: {
    regle: "domaine" | "adresse_exacte" | "declaration_verifiee" | "verification_manuelle" | "extension" | "reprise";
    fiche_annuaire?: string;
    lue_le: string;
    verifie_par?: string;
    motif?: string;
  };
  accorde_le: string;
  statut: "actif" | "suspendu" | "revoque";
  /** revalidation : faute de confirmation annuelle (rétabli au clic) ; decision : par l'équipe ; annuaire : l'adresse
   *  ne prouve plus ce périmètre (fiche disparue ou changée), constaté au clic de confirmation. */
  suspendu_pour?: "revalidation" | "decision" | "annuaire";
};

export function libelleDeCle(cle: ClePerimetre, table: TablePerimetres, fiche?: FicheIndex): string {
  const [genre, id] = [cle.slice(0, cle.indexOf(":")), cle.slice(cle.indexOf(":") + 1)];
  if (genre === "commune") return table.communes?.[id] ?? (fiche ? nomCourt(fiche.nom) : nomDansLaTable(id, table) ?? nomDeCommune(id));
  if (genre === "epci") return table.epci[id]?.libelle ?? (fiche ? fiche.nom : `Intercommunalité ${id}`);
  if (genre === "syndicat") return table.syndicats?.[id]?.libelle ?? `Syndicat ${id}`;
  if (genre === "departement") return table.departements[id] ?? `Département ${id}`;
  if (cle === "reseau:rrn") return "Réseau routier national non concédé";
  if (genre === "libre" && id.startsWith("etat:")) return `Services de l'État : ${table.departements[id.slice(5)] ?? id.slice(5)}`;
  return fiche ? fiche.nom : "Service public";
}
/** Le nom d'une commune membre d'un EPCI ou d'un syndicat de la table (23/12 : un droit accordé par un lien n'a pas de
 *  fiche sous la main, et s'intitulait « 84089 »). */
const nomDansLaTable = (insee: string, table: TablePerimetres): string | undefined =>
  Object.values(table.epci).find((e) => e.communes[insee])?.communes[insee]
    ?? Object.values(table.syndicats ?? {}).find((e) => e.communes[insee])?.communes[insee];
/** « Mairie - Pertuis » → « Pertuis ». */
const nomCourt = (nom: string) => (nom.includes(" - ") ? nom.slice(nom.lastIndexOf(" - ") + 3) : nom);

/** Produits d'un périmètre, et couches s'il y a restriction. */
export function produitsDeCle(cle: ClePerimetre, table: TablePerimetres): { produits: ProduitId[]; couches?: string[] } {
  const id = cle.slice(cle.indexOf(":") + 1);
  if (cle.startsWith("commune:")) return { produits: [produitCommune(id)] };
  if (cle.startsWith("epci:")) return { produits: Object.keys(table.epci[id]?.communes ?? {}).map(produitCommune) };
  if (cle.startsWith("syndicat:")) {
    const s = table.syndicats?.[id];
    return { produits: Object.keys(s?.communes ?? {}).map(produitCommune), couches: s?.couches ?? [] };
  }
  if (cle.startsWith("departement:")) return { produits: [`reseau:rd:${id}`] };
  if (cle === "reseau:rrn") return { produits: ["reseau:rrn"] };
  return { produits: [] };
}

/** Le droit qu'ouvre une clé (null pour un périmètre « libre » ou inconnu, et pour un EPCI ou un syndicat absent de
 *  la table : on n'accorde jamais un droit vide). Les communes sont notées à l'accord pour mémoire, mais le contrôle
 *  les relit dans la table (`droitCouvre(…, table)`), qui suit les changements de périmètre des EPCI. */
export function droitDepuisCle(
  cle: ClePerimetre, table: TablePerimetres, source: Droit["source"], id: string, maintenant: string, fiche?: FicheIndex,
): Droit | null {
  const ident = cle.slice(cle.indexOf(":") + 1);
  const base = { id, identifiant: ident, libelle: libelleDeCle(cle, table, fiche), source, accorde_le: maintenant, statut: "actif" as const };
  if (cle.startsWith("commune:") && new RegExp(`^${INSEE}$`).test(ident)) return { ...base, type: "commune", emprise: { communes: [ident] } };
  if (cle.startsWith("epci:")) {
    const e = table.epci[ident];
    return e && Object.keys(e.communes).length ? { ...base, type: "epci", emprise: { communes: Object.keys(e.communes) } } : null;
  }
  if (cle.startsWith("syndicat:")) {
    const s = table.syndicats?.[ident];
    return s && Object.keys(s.communes).length ? { ...base, type: "syndicat", emprise: { communes: Object.keys(s.communes) }, couches: s.couches ?? [] } : null;
  }
  if (cle.startsWith("departement:")) return { ...base, type: "departement", emprise: { reseau: `rd:${ident}` } };
  if (cle === "reseau:rrn") return { ...base, type: "reseau", emprise: { reseau: "rrn" } };
  return null;
}

/** Droits provisoires d'une liste de clés, pour un aperçu ou un contrôle avant inscription (rien n'est gardé). */
export function droitsDesClesPurs(cles: ClePerimetre[], table: TablePerimetres): Droit[] {
  return cles.map((c, i) => droitDepuisCle(c, table, { regle: "domaine", lue_le: "" }, `apercu-${i}`, ""))
    .filter((d): d is Droit => !!d);
}

/** Un droit retiré par une décision (révoqué, ou suspendu par l'équipe ou faute de correspondre à l'Annuaire) ne
 *  se rétablit jamais par une simple réinscription : seule l'équipe le rouvre. */
export const droitFige = (d: Droit) => d.statut === "revoque" || (d.statut === "suspendu" && d.suspendu_pour !== "revalidation");

/** Fusion sans doublon (même type, même identifiant : le nouveau remplace l'ancien), sauf sur un droit figé. */
export function fusionnerDroits(anciens: Droit[], nouveaux: Droit[]): Droit[] {
  const meme = (a: Droit, n: Droit) => n.type === a.type && n.identifiant === a.identifiant;
  const ajout = nouveaux.filter((n) => !anciens.some((a) => meme(a, n) && droitFige(a)));
  return [...anciens.filter((a) => !ajout.some((n) => meme(a, n))), ...ajout];
}

// ---------------------------------------------------------------- R1, R2 : le contrôle

export type Couverture = { couvre: boolean; droit?: Droit; couches?: string[] };

/**
 * Vrai si un droit ACTIF couvre le produit. Le serveur l'appelle à chaque demande et à chaque fichier ; il ne se
 * fie jamais à un périmètre envoyé par la page (seulement l'identifiant du produit). Un droit de département ne
 * couvre pas les communes (T2). Un droit sans restriction de couches l'emporte sur un droit restreint (syndicat).
 */
export function droitCouvre(droits: Droit[] | undefined, produit: ProduitId, table?: TablePerimetres): Couverture {
  let restreint: Couverture | null = null;
  for (const d of droits ?? []) {
    if (d.statut !== "actif") continue;
    let ok = false;
    const insee = inseeDuProduit(produit);
    // EPCI, syndicat : les communes membres sont relues dans la table quand elle est là (fusions, retraits de communes)
    const membres = d.type === "epci" ? table?.epci[d.identifiant]?.communes : d.type === "syndicat" ? table?.syndicats?.[d.identifiant]?.communes : undefined;
    if (insee && membres) ok = insee in membres;
    else if (insee) ok = "communes" in d.emprise && (d.type === "commune" || d.type === "epci" || d.type === "syndicat") && d.emprise.communes.includes(insee);
    else if (produit === "reseau:rrn") ok = d.type === "reseau" && "reseau" in d.emprise && d.emprise.reseau === "rrn";
    else if (produit.startsWith("reseau:rd:")) ok = d.type === "departement" && "reseau" in d.emprise && d.emprise.reseau === produit.slice(7);
    if (!ok) continue;
    if (!d.couches) return { couvre: true, droit: d };
    restreint ??= { couvre: true, droit: d, couches: d.couches };
  }
  return restreint ?? { couvre: false };
}

export const UN_AN_MS = 365 * 24 * 3600 * 1000;
export const TRENTE_JOURS_MS = 30 * 24 * 3600 * 1000;
export const MAX_EN_PREPARATION_EPCI = 3;

/** T3 : au plus 3 inventaires EN PRÉPARATION à la fois quand le produit n'est couvert que par une intercommunalité.
 *  Ne comptent que les demandes encore absentes du catalogue (`estPret` : un inventaire publié n'est plus en
 *  préparation) et pas les « prévenez-moi » faute de photos (ce n'est pas une préparation). */
export function limitePreparationAtteinte(
  droits: Droit[] | undefined, enAttente: { produit?: string; insee?: string; motif?: string }[], produit: ProduitId,
  table?: TablePerimetres, estPret: (p: ProduitId) => boolean = () => false,
): boolean {
  const c = droitCouvre(droits, produit, table);
  if (!c.couvre || c.droit!.type !== "epci") return false;
  const parEpci = enAttente.filter((e) => e.motif !== "photos" && !estPret(produitDe(e))
    && droitCouvre(droits, produitDe(e), table).droit?.type === "epci");
  return parEpci.length >= MAX_EN_PREPARATION_EPCI;
}

// ---------------------------------------------------------------- revalidation annuelle (T7)

export type EtatRevalidation = "a_jour" | "a_envoyer" | "en_attente" | "a_suspendre" | "suspendu";

/** `confirme_le` : dernière confirmation (inscription ou revalidation). Lien envoyé au bout d'un an ; sans
 *  confirmation 30 jours après l'envoi, les droits sont suspendus (rétablis à la confirmation). */
export function etatRevalidation(
  i: { confirme_le?: string; inscrit_le: string; revalidation?: { envoyee_le: string; suspendu_le?: string } }, maintenant: number,
): EtatRevalidation {
  if (i.revalidation?.suspendu_le) return "suspendu";
  if (i.revalidation) return maintenant - Date.parse(i.revalidation.envoyee_le) >= TRENTE_JOURS_MS ? "a_suspendre" : "en_attente";
  return maintenant - Date.parse(i.confirme_le ?? i.inscrit_le) >= UN_AN_MS ? "a_envoyer" : "a_jour";
}

export function suspendrePourRevalidation(droits: Droit[]): Droit[] {
  return droits.map((d) => (d.statut === "actif" ? { ...d, statut: "suspendu", suspendu_pour: "revalidation" } : d));
}
export function retablirApresRevalidation(droits: Droit[]): Droit[] {
  return droits.map((d) => {
    if (d.statut !== "suspendu" || d.suspendu_pour !== "revalidation") return d;
    const { suspendu_pour: _s, ...reste } = d;
    return { ...reste, statut: "actif" };
  });
}

// ---------------------------------------------------------------- de l'adresse au périmètre

export type Acces = "immediat" | "a_verifier" | "libre";
export type PerimetreApercu = {
  cle: ClePerimetre;
  type: Droit["type"] | "libre";
  libelle: string;
  acces: Acces;
  fiche?: string;
  communes?: number;          // EPCI, syndicat : nombre de communes membres connues
  donnees_a_produire?: true;  // EPCI ou syndicat absent de la table : communes membres pas encore produites
};
export type ResultatAdresse =
  | { statut: "verification_manuelle"; perimetres: [] }
  | { statut: "reconnue"; regle: "domaine" | "adresse_exacte"; reconnue_par: string; perimetres: PerimetreApercu[] };

export const DOMAINE_RESEAU_NATIONAL = "developpement-durable.gouv.fr";

/**
 * Exceptions à la règle « plusieurs gestionnaires de même rang sur un domaine → à vérifier » : domaine d'UNE
 * collectivité qui gère à elle seule plusieurs périmètres. Décision de l'utilisateur du 11/12 : alsace.eu
 * (Collectivité européenne d'Alsace) ouvre tout de suite les routes départementales du 67 et du 68. Seules les clés
 * listées ici sont immédiates, et seulement si le domaine les porte (table ou Annuaire) ; toute autre clé du même
 * domaine suit la règle commune. Même liste dans la démonstration du site (INV_DEMO_COLLECTIVITES_UNIQUES).
 * Même décision le 11/12 pour isula.corsica (Collectivité de Corse) : routes départementales du 2A et du 2B.
 */
export const COLLECTIVITES_UNIQUES: Record<string, ClePerimetre[]> = {
  "alsace.eu": ["departement:67", "departement:68"],
  "isula.corsica": ["departement:2A", "departement:2B"],
};

/** Clé de périmètre d'une fiche d'après sa catégorie (ou la correction de la table) ; null : aucun. */
export function cleDeFiche(id: string, f: FicheIndex, table: TablePerimetres): ClePerimetre | null {
  const correction = table.fiches?.[id];
  if (correction) return correction === "aucun" ? null : correction;
  const dep = departementDe(f.insee[0]);
  switch (f.categorie) {
    case "commune": return f.insee[0] ? `commune:${f.insee[0]}` : null;
    case "epci": return f.siren ? `epci:${f.siren}` : null;
    case "departement": return dep ? `departement:${dep}` : null;
    case "dir": return "reseau:rrn";
    case "region": return `libre:region`;
    case "etat_departement": return dep ? `libre:etat:${dep}` : "libre:etat";
    case "etat_region": return "libre:etat";
    default: return "libre:service";
  }
}

const typeDeCle = (cle: ClePerimetre): PerimetreApercu["type"] =>
  cle.startsWith("libre:") ? "libre" : cle === "reseau:rrn" ? "reseau" : (cle.slice(0, cle.indexOf(":")) as Droit["type"]);

/**
 * Ce que couvre une adresse (aperçu, inscription). Rien n'est gardé.
 * - @developpement-durable.gouv.fr (et sous-domaines) : réseau national, immédiat (§ 4 bis, T1).
 * - adresse exacte d'une fiche : périmètre(s) de cette fiche, immédiat (syndicat : toujours à vérifier).
 * - domaine : un seul périmètre gestionnaire → immédiat ; plusieurs → le gestionnaire le plus fort (département,
 *   puis EPCI) est immédiat s'il est seul de son rang, le reste est « à vérifier » ; que des communes (domaine de
 *   mutualisation) → toutes « à vérifier ». EPCI ou syndicat absent de la table : « à vérifier ».
 * - aucun périmètre gestionnaire (préfecture, DDT(M), région, autre service) : « libre » seulement.
 */
export function perimetresDeLAdresse(index: IndexAnnuaire | null, table: TablePerimetres, adresse: string): ResultatAdresse {
  const domaine = adresse.slice(adresse.lastIndexOf("@") + 1);
  if (domaine === DOMAINE_RESEAU_NATIONAL || domaine.endsWith("." + DOMAINE_RESEAU_NATIONAL)) {
    return {
      statut: "reconnue", regle: "domaine", reconnue_par: "domaine du ministère chargé des routes nationales",
      perimetres: [{ cle: "reseau:rrn", type: "reseau", libelle: libelleDeCle("reseau:rrn", table), acces: "immediat" }],
    };
  }
  const r = index ? reconnaitreDans(index, adresse) : null;
  const cles = new Map<ClePerimetre, { fiche?: string; parTable?: boolean }>();
  if (r) {
    for (const id of r.fiches) {
      const f = index!.fiches?.[id];
      const c = f ? cleDeFiche(id, f, table) : null;
      if (c && !cles.has(c)) cles.set(c, { fiche: id });
    }
  }
  // Domaines connus par la table (site internet de la fiche, table à la main) : seulement si l'adresse n'est pas
  // déjà reconnue par une adresse exacte, et jamais pour une messagerie, un fournisseur d'accès, un domaine national
  // ou un hébergeur (garde même si la table en contenait par erreur).
  const parTable = r?.regle === "adresse_exacte" || domaineExcluDeLaTable(domaine) ? [] : table.domaines?.[domaine] ?? [];
  for (const c of parTable) if (!cles.has(c)) cles.set(c, { parTable: true });
  if (!cles.size) return { statut: "verification_manuelle", perimetres: [] };

  const regle = r?.regle ?? "domaine";
  const gestion = [...cles.keys()].filter((c) => !c.startsWith("libre:"));
  // Relecture du 09/12 : la commune n'est immédiate par le domaine que si TOUTES les clés de gestion du domaine sont
  // des communes (et qu'il n'y en a qu'une) ; un domaine de département ou d'EPCI qui porte aussi une fiche de mairie
  // ouvre le gestionnaire le plus fort, la commune restant « à vérifier ».
  const FORCE: Record<string, number> = { departement: 1, reseau: 1, epci: 2 };
  const force = (c: ClePerimetre) => FORCE[c.slice(0, c.indexOf(":"))] ?? 9;
  const nonCommunes = gestion.filter((c) => !c.startsWith("commune:") && !c.startsWith("syndicat:"));
  const meilleure = Math.min(...nonCommunes.map(force));
  const plusForts = nonCommunes.filter((c) => force(c) === meilleure);
  const incomplet = (c: ClePerimetre) => (c.startsWith("epci:") || c.startsWith("syndicat:")) && !produitsDeCle(c, table).produits.length;
  const acces = (c: ClePerimetre): Acces => {
    if (c.startsWith("libre:")) return "libre";
    if (c.startsWith("syndicat:") || incomplet(c)) return "a_verifier"; // T4 ; EPCI sans communes connues : à la main
    if (regle === "adresse_exacte" || gestion.length === 1) return "immediat";
    if (COLLECTIVITES_UNIQUES[domaine]?.includes(c)) return "immediat"; // collectivité unique (alsace.eu, 11/12)
    if (!nonCommunes.length) return "a_verifier"; // plusieurs communes : domaine de mutualisation
    return plusForts.length === 1 && c === plusForts[0] ? "immediat" : "a_verifier";
  };
  const fiches = index?.fiches ?? {};
  const perimetres: PerimetreApercu[] = [];
  for (const [c, o] of cles) {
    if (c.startsWith("libre:") && gestion.length) continue; // un service sans voirie ne s'ajoute pas à un gestionnaire
    const fiche = o.fiche ? fiches[o.fiche] : undefined;
    const p: PerimetreApercu = { cle: c, type: typeDeCle(c), libelle: libelleDeCle(c, table, fiche), acces: acces(c), ...(o.fiche ? { fiche: o.fiche } : {}) };
    if (c.startsWith("epci:") || c.startsWith("syndicat:")) {
      const n = produitsDeCle(c, table).produits.length;
      p.communes = n;
      if (!n) p.donnees_a_produire = true;
    }
    perimetres.push(p);
  }
  // un seul bloc « libre » suffit (préfecture + DDTM sur le même domaine)
  const vus = new Set<string>();
  const uniques = perimetres.filter((p) => p.acces !== "libre" || (!vus.has("libre") && vus.add("libre")));
  const premiere = r ? fiches[r.fiche] : undefined;
  return {
    statut: "reconnue", regle,
    reconnue_par: premiere ? `${regle === "adresse_exacte" ? "adresse inscrite sur la fiche" : "domaine"} : ${premiere.nom}` : "domaine connu de notre table des collectivités",
    perimetres: uniques,
  };
}

// ---------------------------------------------------------------- catalogue et état des produits

/** Entrée du catalogue publié (09/12 : indexé par produit ; les anciennes entrées le sont par INSEE). */
export type EntreeCatalogue = {
  nom: string; fichier: string; fichier_csv?: string; releve?: string; version: string; couches?: Record<string, number>; insee?: string;
  /** Date (ISO) à laquelle la version a été établie (relevés et réglementation de cette date). Règle de fraîcheur. */
  etabli_le?: string;
};

// ---------------------------------------------------------------- règle de fraîcheur (décision du 09/12)

/** Réglage : une version plus jeune que ce délai est redonnée telle quelle à tout agent dont le périmètre la couvre
 *  (sans nouvelle préparation, sans compter dans la limite des intercommunalités) ; au-delà, la demande lance une
 *  nouvelle préparation et l'ancienne version reste servie en attendant. */
export const DUREE_DE_FRAICHEUR_MS = 365 * 24 * 3600 * 1000;

/** Date d'établissement d'une version : `etabli_le`, sinon une version écrite comme une date (« 2026-10 »,
 *  « 2026-10-15 »). Null si on ne sait pas : la version est alors tenue pour fraîche (rien ne se relance tout seul) ;
 *  le script de publication doit écrire `etabli_le`. */
export function dateDEtablissement(e: { etabli_le?: string; version?: string } | undefined): string | null {
  if (!e) return null;
  if (e.etabli_le && !Number.isNaN(Date.parse(e.etabli_le))) return e.etabli_le;
  if (e.version && /^\d{4}-\d{2}(-\d{2})?$/.test(e.version)) return e.version.length === 7 ? `${e.version}-01` : e.version;
  return null;
}
export function versionFraiche(e: { etabli_le?: string; version?: string } | undefined, maintenant = Date.now()): boolean {
  const d = dateDEtablissement(e);
  return !d || maintenant - Date.parse(d) < DUREE_DE_FRAICHEUR_MS;
}
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « le 15 octobre 2026 », ou « en octobre 2026 » pour une version mensuelle sans `etabli_le`. */
export function dateEnClair(e: { etabli_le?: string; version?: string }): string | null {
  const d = dateDEtablissement(e);
  if (!d) return null;
  const [a, m, j] = d.slice(0, 10).split("-").map(Number);
  const mensuelle = !(e.etabli_le && !Number.isNaN(Date.parse(e.etabli_le))) && e.version!.length === 7;
  return mensuelle ? `en ${MOIS[m - 1]} ${a}` : `le ${j}${j === 1 ? "er" : ""} ${MOIS[m - 1]} ${a}`;
}
/** La note donnée à l'agent à l'écran et dans le mail (décision du 09/12). */
export function noteDeVersion(e: { etabli_le?: string; version?: string } | undefined): string {
  const quand = e ? dateEnClair(e) : null;
  return `Version établie${quand ? ` ${quand}` : ""} à partir des relevés et de la réglementation disponibles à cette date. ` +
    `Une version de moins d'un an est redistribuée telle quelle ; au-delà, une nouvelle est préparée.`;
}
export function entreeCatalogue<T>(catalogue: Record<string, T>, produit: ProduitId): T | undefined {
  return catalogue[produit] ?? (inseeDuProduit(produit) ? catalogue[inseeDuProduit(produit)!] : undefined);
}

export function libelleProduit(p: ProduitId, table: TablePerimetres, catalogue: Record<string, EntreeCatalogue> = {}): string {
  const insee = inseeDuProduit(p);
  if (insee) {
    const nom = entreeCatalogue(catalogue, p)?.nom ?? table.communes?.[insee] ?? nomDansLaTable(insee, table) ?? nomDeCommune(insee);
    return `Inventaire des équipements de ${nom}`;
  }
  if (p === "reseau:rrn") return "Inventaire du réseau routier national non concédé";
  const dep = p.slice("reseau:rd:".length);
  return `Inventaire des routes départementales : ${table.departements[dep] ?? dep}`;
}

export type EtatProduit = "obtenu" | "pret" | "en_preparation" | "a_demander";
export type ProduitAffiche = {
  id: ProduitId; libelle: string; etat: EtatProduit; releve?: string; total?: number; couches?: string[];
  /** règle de fraîcheur : date d'établissement de la version au catalogue, et si elle a moins d'un an */
  etabli_le?: string; fraiche?: boolean;
};

/** Les produits d'un périmètre et leur état pour cet inscrit (ou pour un aperçu, sans inscrit). */
export function produitsAffiches(
  cle: ClePerimetre, table: TablePerimetres, catalogue: Record<string, EntreeCatalogue>,
  inscrit?: { historique: { produit?: string; insee?: string }[]; en_attente: { produit?: string; insee?: string }[] },
): ProduitAffiche[] {
  const { produits, couches } = produitsDeCle(cle, table);
  return produits.map((id) => {
    const e = entreeCatalogue(catalogue, id);
    const etat: EtatProduit = inscrit?.historique.some((h) => produitDe(h) === id) ? "obtenu"
      : e ? "pret"
      : inscrit?.en_attente.some((a) => produitDe(a) === id) ? "en_preparation" : "a_demander";
    const total = e?.couches && typeof e.couches === "object" ? Object.values(e.couches).reduce((a, b) => a + (Number(b) || 0), 0) : undefined;
    const etabli = dateDEtablissement(e);
    return { id, libelle: libelleProduit(id, table, catalogue), etat, ...(e?.releve ? { releve: e.releve } : {}),
      ...(e ? { fraiche: versionFraiche(e) } : {}), ...(etabli ? { etabli_le: etabli } : {}),
      ...(total !== undefined ? { total } : {}), ...(couches ? { couches } : {}) };
  });
}

/** Clé de périmètre d'un droit (pour retrouver ses produits). */
export function cleDuDroit(d: Droit): ClePerimetre {
  if (d.type === "reseau") return "reseau:rrn";
  return `${d.type}:${d.identifiant}`;
}
