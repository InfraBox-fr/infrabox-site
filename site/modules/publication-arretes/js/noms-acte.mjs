// Maquette « Rédiger et publier un arrêté de voirie » : ce que l'ACTE rédigé par une commune peut nommer, et ce qui en
// est retiré dès qu'il devient une donnée (23/12/2026, lot « communes »). Pur (aucun accès au DOM ni au réseau).
//
// Deux règles à ne pas confondre :
//  - js/personnes.mjs (copie du module « Arrêtés de voirie ») contrôle les DONNÉES publiées par InfraCarto : le mot
//    « demandeur » lui suffit pour refuser un texte. Il reste tel quel ;
//  - ici, l'ACTE de l'utilisateur, qui reste chez lui (PDF, .docx, projet .json) : « le demandeur », « le pétitionnaire »,
//    « le bénéficiaire », « le requérant » ne nomment personne ; un nom de personne physique reste refusé (civilité et
//    nom, « Prénom NOM », « demandeur : Prénom Nom »), comme un nom d'entreprise dans un texte libre.
import { contientPersonne } from './personnes.mjs';
import { personnePhysique } from './exploitation.mjs';

const QUALITES = '(?:demandeu(?:r|se)|demanderesse|p[ée]titionnaire|b[ée]n[ée]ficiaire|requ[ée]rante?)s?';
const MOTIF_QUALITE = new RegExp(`(?<![\\p{L}])${QUALITES}(?![\\p{L}])`, 'giu');
// Qualité, puis un nom de deux mots à majuscule : « demandeur : Prénom Nom », « le bénéficiaire, Prénom Nom ».
const MOT_NOM = "[A-ZÀ-ÖØ-Þ][\\p{L}'’-]+";
const MOTIF_QUALITE_NOM = new RegExp(`(?<![\\p{L}])(?:[Dd]emandeu(?:r|se)|[Dd]emanderesse|[Pp][ée]titionnaire|[Bb][ée]n[ée]ficiaire|[Rr]equ[ée]rante?|[Pp]ropri[ée]taire|[Gg][ée]rante?|[Rr]iveraine?|[Rr]epr[ée]sent[ée]e?\\s+par)\\s*[:,(–-]?\\s*(${MOT_NOM}(?:\\s+${MOT_NOM})+)`, 'gu');
// Mots qui disent un organisme : « demandeur : Régie des Eaux », « bénéficiaire : Syndicat Exemple ».
const ORGANISMES = /(?:^|\s)(?:soci[ée]t[ée]|entreprises?|[ée]tablissements?|ets|groupe|groupement|sa|sas|sasu|sarl|eurl|snc|scop|sci|sem|spl|gie|association|amicale|comit[ée]|club|foyer|cabinet|bureau|agence|ateliers?|transports?|travaux|constructions?|b[âa]timents?|r[ée]gie|r[ée]gion|d[ée]partement|m[ée]tropole|communaut[ée]|commune|ville|mairie|syndicat|office|services?|direction|[ée]cole|coll[èe]ge|lyc[ée]e|maison|r[ée]sidence|copropri[ée]t[ée]|syndic|boulangerie|p[âa]tisserie|boucherie|restaurant|caf[ée]|bar|brasserie|h[ôo]tel|garage|pharmacie|librairie|menuiserie|ma[çc]onnerie|plomberie|toitures?|couvertures?|[ée]lectricit[ée]|r[ée]seaux|eaux|[ée]nergies?|t[ée]l[ée]com(?:munication)?s?|d[ée]m[ée]nagements?|centre|conseil|[ée]tat|paroisse|f[ée]d[ée]ration|union|domaine|coop[ée]rative)(?=\s|$)/iu;

// Noms de lieux : « rue du Docteur Exemple », « place Jean EXEMPLE » nomment une voie, pas une personne. Retirés du texte
// avant le contrôle ; une civilité abrégée ou « Monsieur » plus loin dans la phrase n'est jamais prise dans le lieu.
// Mots sans tenir compte de la casse ni des accents, sans le drapeau « i » (il rendrait facultative la majuscule du nom).
const LETTRES = { e: 'eéèêë', a: 'aàâ', o: 'oô', i: 'iîï', u: 'uùû', c: 'cç' };
const ci = mot => [...mot].map(c => (LETTRES[c] || /[a-z]/.test(c) ? `[${LETTRES[c] || c}${(LETTRES[c] || c).toUpperCase()}]` : c === '.' ? '\\.' : c)).join('');
const alt = mots => `(?:${mots.split(' ').map(m => `${ci(m)}${/[.s]$/.test(m) ? '' : '[sS]?'}`).join('|')})`;
const LIEU = alt('rue avenue av. boulevard bd chemin place placette impasse allee route cours traverse quai square ruelle montee passage pont rond-point ronds-points giratoire carrefour parking parc jardin esplanade promenade faubourg sentier voie residence lotissement hameau hameaux quartier ecole college lycee creche stade gymnase salle mediatheque hopital cimetiere eglise chapelle monument');
const LIEN = "(?:de|du|des|la|le|les|et|à|aux?|en|sur)";
const TITRE = alt('docteur dr dr. maitre monsieur madame mademoiselle general marechal colonel commandant capitaine president abbe');
const MAJ = "[A-ZÀ-ÖØ-Þ][\\p{L}'’.-]*";
const MOTIF_LIEU = new RegExp(`(?<![\\p{L}])${LIEU}\\s+(?:${LIEN}\\s+|[ld]['’]\\s*)*(?:${TITRE}\\s+(?:${LIEN}\\s+|d['’])*)?(?!(?:M|MM|Mme|Mlle)[.\\s])${MAJ}(?:\\s+${LIEN}(?=\\s)|\\s+(?!(?:M|MM|Mme|Mlle)[.\\s]|Monsieur|Madame)${MAJ})*`, 'gu');
// « Monsieur le Maire », « Madame La Préfète » : une fonction.
const MOTIF_FONCTION = /(?:Monsieur|Madame|M\.|Mme)\s+[Ll][ea]\s+(?:Maire|Pr[ée]f[èe]te?|Sous-[Pp]r[ée]f[èe]te?|Pr[ée]sidente?|Directeur|Directrice|Commissaire|Commandante?|Chef|Cheffe|Responsable)(?![\p{L}])/gu;

/** Le texte (d'un acte communal) semble-t-il nommer une personne, ou une entreprise ? */
export function nommeQuelquun(texte) {
  const t = String(texte ?? '').replace(/\u00a0/g, ' ').replace(MOTIF_FONCTION, 'l’autorité').replace(MOTIF_LIEU, 'le lieu');
  if (!t.trim()) return false;
  for (const m of t.matchAll(MOTIF_QUALITE_NOM)) if (!ORGANISMES.test(m[1])) return true;
  return contientPersonne(t.replace(MOTIF_QUALITE, 'intéressé')) || personnePhysique(t);
}

// ------------------------------------------------------------------------------------------------------------
// Adresse précise : n° de maison et parcelle cadastrale. Permis dans l'acte et dans le projet de l'utilisateur ; retirés
// de toute projection au format des données publiées (js/exports.mjs, versReleve).
// ------------------------------------------------------------------------------------------------------------
const N = '(?:n\\s?[°ºo]s?\\.?|num[ée]ros?)';
const NUM = '\\d+(?:\\s?(?:bis|ter|quater)(?![\\p{L}])|\\s?[a-dA-D](?![\\p{L}]))?';
const VOIES = '(?:rue|avenue|av\\.?|bd|boulevard|chemin|place|impasse|all[ée]e|route|cours|traverse|quai|square)';
const MOTIFS_ADRESSE = [
  // parcelles : « parcelle cadastrée section AB n° 12 », « parcelles AB 12 et 13 », « section AB n° 12 », « cadastrée AB 12 »
  `(?:parcelles?|cadastr[ée]e?s?|section)(?:\\s+(?:cadastr[ée]e?s?|section|cadastrale?s?))*\\s+[0-9]{0,3}\\s?[A-Z]{1,2}\\s*(?:${N}\\s*)?\\d+(?:\\s*(?:,|et)\\s*(?:[A-Z]{1,2}\\s*)?(?:${N}\\s*)?\\d+)*`,
  `(?:parcelles?|cadastr[ée]e?s?)(?:\\s+cadastrale?s?)?\\s+${N}\\s*\\d+`,
  // bornes et n° : « du n° 183 au n° 187 », « entre le n° 8 et le n° 9 », « n° 12 bis »
  `(?:(?:du|le|au|les|aux|des|de|et|à|entre le|face au|au droit du|devant le)\\s+)?${N}\\s*${NUM}(?:\\s*(?:à|au|et|,|-)\\s*(?:le\\s+)?(?:${N}\\s*)?${NUM})*`,
];
const MOTIF_ADRESSE = new RegExp(`(?<![\\p{L}])(?:${MOTIFS_ADRESSE.join('|')})`, 'giu');
const MOTIF_NUMERO_VOIE = new RegExp(`(?<![\\p{L}\\d])${NUM}\\s*,?\\s+(?=${VOIES}(?![\\p{L}]))`, 'giu');
export const contientAdressePrecise = t => { MOTIF_ADRESSE.lastIndex = 0; MOTIF_NUMERO_VOIE.lastIndex = 0; return typeof t === 'string' && (MOTIF_ADRESSE.test(t) || MOTIF_NUMERO_VOIE.test(t)); };
/** Le texte sans n° de maison ni référence de parcelle ; vide s'il n'en reste rien de nommé. */
export function sansAdressePrecise(texte) {
  if (!contientAdressePrecise(texte)) return String(texte ?? '');
  const t = String(texte).replace(MOTIF_ADRESSE, ' ').replace(MOTIF_NUMERO_VOIE, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;)])/g, '$1').trim();
  // une borne retirée laisse « à » ou « de » seul : dit « un point précis », sans le n° ni la parcelle
  const dit = t.replace(/^[\s,;.]+/, '').replace(/^(?:(?:de|du|d['’])\s+)?(?=(?:à|au|jusqu['’]à|jusqu['’]au)(?![\p{L}]))/iu, /^\s*d[eu]\s/i.test(texte) ? "d'un point précis " : '').replace(/\s(?:à|au|jusqu['’]à|jusqu['’]au)(?:\s+la?e?)?\s*\.?$/iu, ' à un point précis');
  return /[\p{L}]{4,}/u.test(t.replace(/\b(?:entre|devant|face|droit|cadastrée?s?|parcelles?|section)\b/giu, '')) ? dit : '';
}
