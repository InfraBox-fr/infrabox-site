// Bêta-test de l'inscription (23/12/2026) : le serveur est-il réglé, et pour quelles communes l'inscription est-elle
// ouverte ? Lecture des variables d'environnement seulement (aucun accès réseau ni magasin).
//
//   INFRABOX_COMMUNES_OUVERTES   codes INSEE séparés par des virgules (absente ou illisible : la liste par défaut
//                                ci-dessous) ; « toutes » ouvre l'inscription à tous les territoires reconnus.
//
// Règle : tant que la liste est fermée, une adresse reconnue pour un autre territoire (autre commune, intercommunalité,
// département, réseau national, service de l'État) reçoit « commune_pas_ouverte » et rien n'est gardé d'elle. Le
// contrôle est fait par le serveur, à l'inscription, à la confirmation, à la demande et dans la page des fondateurs.
// Les outils libres du site (rédaction, données publiques, débroussaillement…) ne passent pas par ici.

/** Sans ces trois variables, rien de ce qui touche à l'inscription ne peut marcher : le site reste en bêta ouverte, sans inscription. */
export const VARIABLES_REQUISES = ["INFRABOX_CLE_SIGNATURE", "INFRABOX_SEL_EMPREINTES", "INFRABOX_URL_SITE"];
export const serveurRegle = (): boolean => VARIABLES_REQUISES.every((n) => !!process.env[n]);

export const COMMUNES_OUVERTES_PAR_DEFAUT = ["84089"]; // Pertuis

/** Noms montrés à l'agent. Une commune ouverte sans nom ici est montrée par son code INSEE : l'ajouter. */
const NOMS: Record<string, string> = { "84089": "Pertuis" };
export const nomDeCommune = (insee: string): string => NOMS[insee] ?? insee;

export function communesOuvertes(): string[] | "toutes" {
  const brut = (process.env.INFRABOX_COMMUNES_OUVERTES || "").trim();
  if (brut.toLowerCase() === "toutes") return "toutes";
  const codes = [...new Set(brut.toUpperCase().split(/[\s,;]+/).filter((c) => /^(\d{5}|2[AB]\d{3})$/.test(c)))];
  return codes.length ? codes : [...COMMUNES_OUVERTES_PAR_DEFAUT]; // valeur vide ou illisible : jamais « tout ouvert »
}

/** La liste montrée à la page : [{insee, nom}], ou null quand tout est ouvert. */
export function listeOuverte(): { insee: string; nom: string }[] | null {
  const o = communesOuvertes();
  return o === "toutes" ? null : o.map((insee) => ({ insee, nom: nomDeCommune(insee) }));
}

/** Vrai si un périmètre (« commune:84089 », « epci:… », « reseau:rrn »…) ou un produit est ouvert à l'inscription. */
export function cleOuverte(cle: string): boolean {
  const o = communesOuvertes();
  return o === "toutes" || (cle.startsWith("commune:") && o.includes(cle.slice("commune:".length)));
}
