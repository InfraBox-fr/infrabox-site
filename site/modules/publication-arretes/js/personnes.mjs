// Garde des données personnelles, côté page et essais : même motif que le relevé (outils/arretes/personnes.py).
// Aucun nom de personne physique n'est publié : ni demandeur, ni bénéficiaire, ni adresse de particulier au-delà de la
// voie. La page ne fait que le vérifier (elle n'affiche jamais de titre ni d'objet) ; l'export CSV des confirmations
// vide aussi toute note de l'agent qui nommerait quelqu'un.

// Mot insensible à la casse sans le drapeau « i » (qui rendrait la majuscule du nom facultative) : « société » →
// [sS][oO]…, accents compris.
const ci = mot => [...mot].map(c => (c.toLowerCase() !== c.toUpperCase() ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
const alt = mots => `(?:${mots.map(ci).join('|')})`;
const NOM = "[A-ZÉÈ][\\p{L}\\d'&-]+";

export const MOTIF_PERSONNE = new RegExp([
  `\\b(?:M|MM|Mme|Mmes|Mlle|Mr|Dr|Me)\\.?\\s+${NOM}`,
  `\\b${alt(['monsieur', 'madame', 'mademoiselle', 'messieurs', 'mesdames', 'maître', 'docteur'])}\\s+${NOM}`,
  `\\b${alt(['société', 'societe', 'entreprise', 'établissement', 'établissements', 'etablissement', 'etablissements', 'ets', 'sarl', 'sas', 'sasu', 'eurl', 'sci', 'snc'])}\\s+${NOM}`,
  `\\b${alt(['déménagement', 'déménagements', 'demenagement', 'demenagements'])}\\s+${alt(['de', 'du', 'des', 'pour'])}?\\s*${NOM}`,
  `\\b${alt(['demandeur', 'demanderesse', 'pétitionnaire', 'bénéficiaire', 'requérant'])}\\b`,
].join('|'), 'u');

export const CHAMPS_INTERDITS = new Set(['titre', 'objet', 'considerants', 'demandeur', 'beneficiaire', 'petitionnaire', 'texte',
  'adresse', 'nom_fichier', '_titre', '_meta']);

export const contientPersonne = s => typeof s === 'string' && MOTIF_PERSONNE.test(s.replace(/ /g, ' '));

// Parcourt un objet publié ; renvoie la liste des problèmes [{chemin, raison, valeur}]. `exemptes` : noms officiels de
// voie (BD TOPO, BAN, DiaLog) qui peuvent porter une civilité (« Avenue Madame de Sévigné »).
export function verifierPublication(obj, exemptes = new Set(), chemin = '') {
  const pb = [];
  const visiter = (o, c) => {
    if (Array.isArray(o)) o.forEach((v, i) => visiter(v, `${c}[${i}]`));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
      if (CHAMPS_INTERDITS.has(k)) pb.push({ chemin: `${c}.${k}`, raison: 'champ interdit' });
      visiter(v, `${c}.${k}`);
    }
    else if (typeof o === 'string' && !exemptes.has(o) && contientPersonne(o)) pb.push({ chemin: c, raison: 'nom de personne possible', valeur: o });
  };
  visiter(obj, chemin);
  return pb;
}

// Noms officiels de voie d'un fichier de commune (exemptés), pour la vérification.
export function nomsDeVoieOfficiels(doc) {
  const s = new Set();
  for (const v of Object.values(doc.voies || {})) if (v.rattachement && v.rattachement !== 'aucun') s.add(v.nom);
  for (const a of doc.arretes || []) if (a.source === 'dialog') for (const t of a.troncons || []) s.add(t);
  return s;
}
