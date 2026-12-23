// Maquette « Rédiger et publier un arrêté de voirie » : natures, modèles, et construction de l'acte.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais (outils/essais-publication-arretes.mjs) l'emploient tels quels.
//
// Une SAISIE (l'état du parcours, voir nouvelleSaisie) devient un ARRÊTÉ structuré (construireArrete) : intitulé,
// mesures dans le vocabulaire du module des arrêtés (js/regles.mjs), voies, période, visas, considérants, articles,
// signataire (fonction seulement). Le texte est une PROPOSITION de maquette, sans valeur juridique : les visas et les
// considérants sont préremplis d'après le modèle et doivent être relus par le service compétent.
//
// Temporaire ou permanent : un choix de la saisie (s.type), indépendant du modèle. Tout modèle se rédige des deux
// façons ; un modèle peut seulement proposer une valeur par défaut (typeParDefaut : travaux et manifestation sont
// temporaires par défaut), que l'utilisateur change. Un arrêté temporaire a toujours une date de fin : période continue
// (du … au …) ou jours précis (« les 19 et 26 décembre » : la fin est le dernier jour).
//
// Règles de rédaction : jamais de nom de personne (demandeur, entreprise, signataire) ; formulations prudentes. Un lieu se
// désigne par la voie, une voie croisée, un repère, un n° de maison ou une parcelle : ces précisions restent dans l'acte
// et dans le projet de l'utilisateur (23/12/2026 ; js/noms-acte.mjs les retire de toute donnée publiée).
//
// Autorité (17/12/2026) : la commune (arrêté du maire, ci-dessous) ou l'État (arrêté du préfet sur une route à PR,
// js/exploitation.mjs). s.autorite le dit ; une saisie sans ce champ (projet ou brouillon d'avant) est une commune.
import { gestionnaireRD } from './commune.mjs';
import { normaliserSchemas, schemasJoints, phraseSchemas, optionsSchemas, MAX_SCHEMA_GUIDE } from './schemas-communes.mjs';
import { schemasRouteJoints, optionsSchemaRoute } from './schemas-routes.mjs';
import { MODELES_ETAT, SIGNATAIRES_ETAT, nouvelleExploitation, visasEtat, considerantsEtat, articlesEtat, intituleEtat, mesuresDeLArrete, lieuEtat, estSignataireEtat,
  signataireEtat, visasOrdonnes, annexeValide, typeAnnexe, periodeEtatTexte } from './exploitation.mjs';

export const NATURES = [
  { id: 'stationnement', libelle: 'Stationnement', description: 'Interdire, limiter la durée, réserver ou supprimer un emplacement.' },
  { id: 'circulation', libelle: 'Circulation et sens', description: 'Sens, priorité à un carrefour, accès interdit aux véhicules ou aux piétons.' },
  { id: 'vitesse', libelle: 'Vitesse', description: 'Limiter la vitesse sur une voie ou une portion.' },
  { id: 'poids-gabarit', libelle: 'Poids et gabarit', description: 'Tonnage, hauteur ou largeur des véhicules.' },
  { id: 'travaux', libelle: 'Travaux', description: 'Chantier : alternat, voie neutralisée, route barrée, stationnement interdit.' },
  { id: 'manifestation', libelle: 'Manifestation, marché', description: 'Fête, course, marché, foire : fermeture et stationnement.' },
  { id: 'existant', libelle: 'Arrêté ou interdiction en place', description: 'Prolonger ou abroger un arrêté, accorder une dérogation.' },
];

// Exceptions (« sauf … »)
export const EXCEPTIONS = {
  secours: { libelle: "les véhicules de secours et d'incendie" },
  police: { libelle: "les véhicules des forces de l'ordre" },
  services: { libelle: 'les véhicules des services techniques et de chantier' },
  riverains: { libelle: 'les riverains' },
  desserte: { libelle: 'la desserte locale' },
  livraisons: { libelle: 'les véhicules de livraison' },
  transports: { libelle: 'les véhicules de transport en commun' },
  cycles: { libelle: 'les cycles' },
};

export const SIGNATAIRES = {
  maire: { fonction: 'Le Maire', formule: '', delegation: null },
  'adjoint-voirie': { fonction: "L'adjoint(e) au Maire délégué(e) à la voirie", formule: 'Pour le Maire et par délégation,', delegation: "à l'adjoint(e) délégué(e) à la voirie" },
  'adjoint-securite': { fonction: "L'adjoint(e) au Maire délégué(e) à la sécurité publique", formule: 'Pour le Maire et par délégation,', delegation: "à l'adjoint(e) délégué(e) à la sécurité publique" },
  'conseiller-travaux': { fonction: 'Le (la) conseiller(ère) municipal(e) délégué(e) aux travaux', formule: 'Pour le Maire et par délégation,', delegation: 'au (à la) conseiller(ère) municipal(e) délégué(e) aux travaux' },
  // Agents de la commune (23/12/2026) : délégation de SIGNATURE du maire (CGCT, art. L. 2122-19), pas de fonction.
  dgs: { fonction: 'Le (la) directeur(rice) général(e) des services', formule: 'Pour le Maire et par délégation de signature,', delegation: 'au (à la) directeur(rice) général(e) des services', signature: true },
  'directeur-services': { fonction: 'Le (la) directeur(rice) des services', formule: 'Pour le Maire et par délégation de signature,', delegation: 'au (à la) directeur(rice) des services', signature: true },
  'responsable-service': { fonction: 'Le (la) responsable du service', formule: 'Pour le Maire et par délégation de signature,', delegation: 'au (à la) responsable du service', signature: true },
};
// Visa de la délégation, d'après le signataire ; rien pour le maire.
// Tribunal du recours : celui que l'agent a écrit, sinon celui du département de la commune (js/tribunaux.mjs).
export const tribunalDe = (s, commune) => String(s?.tribunal || '').trim() || commune?.tribunal || 'tribunal administratif territorialement compétent';
export const visaDelegation = sig => (!sig?.delegation ? '' : sig.signature
  ? `Vu l'arrêté municipal portant délégation de signature ${sig.delegation}, pris en application de l'article L. 2122-19 du code général des collectivités territoriales ;`
  : `Vu l'arrêté municipal portant délégation de fonction et de signature ${sig.delegation} ;`);

export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const VITESSES = [20, 30, 40, 50, 70];

// ---------------------------------------------------------------------------------------------------------------
// Petits outils de texte
// ---------------------------------------------------------------------------------------------------------------
const ABREV_NOM = { R: 'Rue', AV: 'Avenue', AVE: 'Avenue', BD: 'Boulevard', BLD: 'Boulevard', CHE: 'Chemin', CH: 'Chemin', RPT: 'Rond-point',
  IMP: 'Impasse', PL: 'Place', RTE: 'Route', ALL: 'Allée', TRA: 'Traverse', TRAV: 'Traverse', RES: 'Résidence', LOT: 'Lotissement', CRS: 'Cours',
  QUA: 'Quai', MTE: 'Montée', SQ: 'Square', FG: 'Faubourg', PAS: 'Passage', VC: 'Voie communale',
  HAM: 'Hameau', RLE: 'Ruelle', SEN: 'Sentier', ESP: 'Esplanade', PROM: 'Promenade', CAR: 'Carrefour' };
const PETITS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'sur', 'sous', 'aux', 'au']);
// « R PAUL ARENE » → « Rue Paul Arene » ; « R de Bellevue » → « Rue de Bellevue » ; un nom déjà en casse mixte,
// sans abréviation, est gardé tel quel.
export function joliNom(nom) {
  const s = String(nom || '').trim().replace(/\s+/g, ' ');
  if (s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s.replace(/^([A-Z]{1,4}) (?=\p{L})/u, (tout, m) => (Object.hasOwn(ABREV_NOM, m) && m !== 'VC' ? `${ABREV_NOM[m]} ` : tout));
  return s.split(' ').map((m, i, l) => {
    if (i === 0 && ABREV_NOM[m]) return ABREV_NOM[m];
    if (/^(RD|RN|VC|D|N)\d/.test(m) || /^\d/.test(m) || (/^(RD|RN|D|N)$/.test(m) && /^\d/.test(l[i + 1] || ''))) return m;
    const b = m.toLowerCase();
    if (i > 0 && PETITS.has(b)) return b;
    if (/^[dl]'/.test(b)) return b.slice(0, 2) + b.charAt(2).toUpperCase() + b.slice(3);
    return b.split('-').map(x => x.charAt(0).toUpperCase() + x.slice(1)).join('-');
  }).join(' ');
}

const FEMININS = new Set(['rue', 'avenue', 'place', 'route', 'allée', 'allee', 'impasse', 'traverse', 'montée', 'montee', 'rocade', 'résidence', 'residence',
  'ruelle', 'voie', 'calade', 'esplanade', 'promenade', 'descente', 'cité', 'cite', 'zone', 'rampe', 'draille', 'venelle', 'piste']);
const MASCULINS = new Set(['boulevard', 'chemin', 'cours', 'quai', 'rond-point', 'square', 'faubourg', 'lotissement', 'passage', 'parking', 'sentier', 'parvis',
  'carrefour', 'giratoire', 'pont', 'mail', 'hameau', 'domaine', 'lieu-dit', 'clos', 'quartier', 'plan', 'jardin', 'pôle', 'pole', 'espace', 'centre']);
const VOYELLE = /^[aeiouyhâàéèêîïôûAEIOUYHÂÀÉÈÊÎÏÔÛ]/;
// « Rue Paul Arène » → « la rue Paul Arène » ; « RD 956 » → « la RD 956 » ; inconnu → « « Nom » ».
export function avecArticle(nom) {
  const n = joliNom(nom);
  if (!n) return '';
  const [premier, ...reste] = n.split(' ');
  const p = premier.toLowerCase();
  if (/^(rd|rn)$/.test(p) || /^(rd|rn)\d/.test(p)) return `la ${n}`;
  if (FEMININS.has(p) || MASCULINS.has(p)) {
    const corps = [p, ...reste].join(' ');
    if (VOYELLE.test(p) && p !== 'hameau') return `l'${corps}`;
    return `${FEMININS.has(p) ? 'la' : 'le'} ${corps}`;
  }
  return `« ${n} »`;
}

// Un bout de portion (ou d'un sens) : voie, n° de maison, parcelle, PR ou repère.
//   « 183 », « n° 183 bis » → « le n° 183 bis » ; « PR 12+300 » → « le PR 12+300 » ; « la parcelle AB n° 12 » reste tel quel ;
//   une voie prend son article (avecArticle).
const NUMERO_SEUL = /^(?:(?:le|au|du)\s+)?(?:n\s?[°ºo]\.?\s*|num[ée]ro\s+)?(\d+(?:\s?(?:bis|ter|quater|[a-d]))?)$/i;
export const numeroDuBout = b => String(b || '').trim().match(NUMERO_SEUL)?.[1] || '';
export function boutTexte(b) {
  const t = String(b || '').trim(), n = numeroDuBout(t);
  if (t === BOUT_DE_VOIE) return t;
  if (n) return `le n° ${n}`;
  if (/^PR\s*\d/.test(t)) return `le ${t}`;
  if (/^parcelle\s/i.test(t)) return `la ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  if (/^(?:le|la|les|un|une)\s|^l['’]/.test(t)) return t;
  return avecArticle(t);
}
// Un bout qui commence par « face au », « au droit de », « devant »… : la portion se lit « face au n° 8 jusqu'à la rue X ».
const BOUT_SITUE = /^(?:face|en face|au droit|à hauteur|à la hauteur|devant|depuis|à partir|à l['’]angle)\s/i;
const jusque = b => { const x = boutTexte(b); return /^le /.test(x) ? `jusqu'au ${x.slice(3)}` : /^les /.test(x) ? `jusqu'aux ${x.slice(4)}` : BOUT_SITUE.test(x) ? `jusque ${x}` : `jusqu'à ${x}`; };
// Pour un sens de circulation : le lieu sans sa préposition (« face au n° 12 » → « le n° 12 »).
const boutDuSens = b => boutTexte(!BOUT_SITUE.test(b) ? b : b.replace(/^(?:face|en face|au droit|à (?:la )?hauteur|devant|depuis|à partir|à l['’]angle)\s+(?:(à|de|du|des|au|aux)\s+)?/i,
  (m, x) => (/^(?:du|au)$/i.test(x || '') ? 'le ' : /^(?:des|aux)$/i.test(x || '') ? 'les ' : '')));
export function portionTexte(de, a) {
  if (numeroDuBout(de) && numeroDuBout(a)) return `du n° ${numeroDuBout(de)} au n° ${numeroDuBout(a)}`;
  if (BOUT_SITUE.test(de)) return `${de.charAt(0).toLowerCase()}${de.slice(1)} ${jusque(a)}`;
  return `entre ${boutTexte(de)} et ${boutTexte(a)}`;
}

export function enumerer(l, et = 'et') {
  const x = l.filter(Boolean);
  if (x.length <= 1) return x.join('');
  return `${x.slice(0, -1).join(', ')} ${et} ${x[x.length - 1]}`;
}

// Dates : chaînes AAAA-MM-JJ, calcul en UTC pour ne dépendre d'aucun fuseau.
const dUTC = iso => { const [a, m, j] = String(iso).split('-').map(Number); return new Date(Date.UTC(a, m - 1, j)); };
export const dateValide = iso => /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) && !Number.isNaN(dUTC(iso).getTime()) && dUTC(iso).toISOString().slice(0, 10) === iso;
export const heureValide = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));
export function dateLongue(iso, avecJour = false) {
  if (!dateValide(iso)) return '…';
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...(avecJour ? { weekday: 'long' } : {}) })
    .format(dUTC(iso)).replace(/^1 /, '1er ').replace(/ 1 (\w)/, ' 1er $1');
}
export const dateCourte = iso => (dateValide(iso) ? iso.split('-').reverse().join('/') : '—');
export const heureTexte = h => { if (!heureValide(h)) return '…'; const [hh, mm] = h.split(':'); return `${Number(hh)} h${mm === '00' ? '' : ` ${mm}`}`; };
export function ajouterJours(iso, n) { const d = dUTC(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function ecartJours(a, b) { return Math.round((dUTC(b) - dUTC(a)) / 86400000); }
// Ajoute des mois en ramenant au dernier jour du mois si besoin (31/12 + 2 mois → 28 ou 29/02).
export function ajouterMois(iso, n) {
  const [a, m, j] = iso.split('-').map(Number);
  const cible = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(j, dernier));
  return cible.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------------------------
// Visas : textes de base, assemblés selon le modèle et le contexte (signataire délégué, route départementale…).
// ---------------------------------------------------------------------------------------------------------------
const ROUTE_BASE = ['R. 110-1', 'R. 110-2', 'R. 411-8', 'R. 411-25'];
const ROUTE_EN_PLUS = { vitesse: ['R. 413-1 et suivants'], stationnement: ['R. 417-1 et suivants'], fourriere: ['L. 325-1 et suivants'] };
function visaRoute(extras) {
  const arts = [...(extras.includes('fourriere') ? ROUTE_EN_PLUS.fourriere : []), ...ROUTE_BASE,
    ...extras.filter(x => x !== 'fourriere').flatMap(x => ROUTE_EN_PLUS[x] || (/^R\. /.test(x) ? [x] : []))];
  return `Vu le code de la route, et notamment ses articles ${enumerer(arts)} ;`;
}

// ---------------------------------------------------------------------------------------------------------------
// Les modèles. Pour en ajouter un : un objet de plus dans MODELES (et, s'il a un paramètre nouveau, sa règle de lecture dans
// PARAMETRES de js/projet.mjs et son champ dans LIBELLES / OPTIONS de js/app.mjs). « facultatifs » : paramètres qui peuvent
// rester vides ; « rares » : paramètres repliés sous « Options » dans la page.
// Réglages ajoutés le 23/12/2026 (lot « modèles »), tous facultatifs ; un modèle qui n'en a aucun se rédige comme avant :
//   affiche(k, p) : le paramètre k a-t-il un sens avec ces valeurs ? ; libelles : libellés propres au modèle ;
//   voieFacultative (vrai, ou fonction des paramètres) : l'acte peut se passer d'une voie ; typeFixe : un seul type a un
//   sens ; finSeule : la période se réduit à une date de fin ; intitule(p) : titre propre ; acteVise : vise un arrêté
//   existant (visa) ; sansInfractions, sansPose : articles qui n'ont pas lieu d'être ; depose : signalisation déposée ;
//   sansPlus : pas de seconde mesure ; panneaux(p) : familles de panneaux propres au modèle ; horsRoute(s) : lieu qui n'est pas une voie (ni code de la route, ni panneaux).
// Chaque modèle donne : paramètres (champs de l'étape « Mesures ») et leurs valeurs par défaut, type
// proposé par défaut (permanent sauf mention), mesures et valeurs dans le vocabulaire de regles.mjs, objet
// (« portant … »), articles du dispositif, considérants, compléments de visas, et qui pose la signalisation.
// Arguments des fonctions : p = paramètres, L = lieu (« sur la rue … »), Q = quand (« du … au … », « les 19 et 26
// décembre 2026 », ou les jours et heures d'un arrêté permanent ; vide sinon), x = contexte : { temporaire, pendant
// (« pendant la durée de …, du … au … », pour les considérants d'un arrêté temporaire), bornes, horaires, periode,
// portion, deviation }.
// Chaque modèle se rédige en permanent ET en temporaire : aucun n'est réservé à l'un des deux.
// ---------------------------------------------------------------------------------------------------------------
const sauf = ex => (ex && ex.length ? `, sauf pour ${enumerer(ex.filter(e => EXCEPTIONS[e]).map(e => EXCEPTIONS[e].libelle))}` : '');
const virgP = P => (P ? `, ${P}` : '');
const motifTravaux = p => (String(p.motif_travaux || '').trim() || 'voirie');
// « travaux de réseaux », « travaux d'installation d'un échafaudage » (élision, 23/12/2026) ; h aspiré : « de haubanage ».
export const deTravaux = p => { const t = motifTravaux(p); return VOYELLE.test(t) && !/^ha[lnru]/i.test(t) ? `d'${t}` : `de ${t}`; };
const intituleManif = p => String(p.intitule || '').trim() || 'manifestation';
const COTES = { deux: 'des deux côtés de la chaussée', pair: 'du côté des numéros pairs', impair: 'du côté des numéros impairs' };
const USAGES = {
  livraison: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} à l'arrêt des véhicules effectuant des opérations de livraison`, objet: 'réservation d\'un emplacement de livraison' },
  pmr: { article: n => `${n > 1 ? `${n} emplacements de stationnement sont réservés` : 'Un emplacement de stationnement est réservé'} aux véhicules portant la carte « mobilité inclusion » mention « stationnement pour personnes handicapées » ou la carte de stationnement pour personnes handicapées`, objet: 'réservation d\'un emplacement de stationnement pour personnes handicapées' },
  recharge: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} au stationnement des véhicules électriques pendant leur recharge`, objet: 'réservation d\'un emplacement de recharge de véhicules électriques' },
  taxi: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} au stationnement des taxis en attente de clientèle`, objet: 'réservation d\'un emplacement pour les taxis' },
};
// '' (non précisé) est permis depuis le 23/12/2026 : l'acte dit alors seulement « la circulation est alternée ».
const sansVitesse = p => p.vitesse === '';
const REGULATIONS = { feux: 'par feux tricolores de chantier', piquets: 'par piquets K10 manœuvrés par le personnel du chantier', priorite: 'par panneaux de priorité B15 et C18' };
const gabaritMot = p => (p.gabarit_type === 'largeur' ? 'largeur' : 'hauteur');

// Outils des modèles du 23/12/2026 (lot « modèles ») : rédaction relevée dans des arrêtés communaux publiés.
const mot = v => String(v || '').trim().replace(/[.;,]+$/, '');
const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);
// « à » devant un nom : « au demandeur », « aux services », « à la mission », « à l'exploitant ».
const aLieu = x => (/^le /i.test(x) ? `au ${x.slice(3)}` : /^les /i.test(x) ? `aux ${x.slice(4)}` : `à ${x}`);
// « de » devant un nom commun saisi : « du retard », « d'un report », « de la prolongation ».
const deNom = x => deLieu(x.replace(/^(Les?|La|L['’]|Une?)(?=\s|\p{L})/u, m => m.toLowerCase()));
// Voies citées dans un champ, séparées par « ; »
const voiesCitees = t => String(t || '').split(';').map(x => x.trim()).filter(Boolean);
export const REGIMES = {
  stop: { objet: 'stop', route: 'R. 415-6' }, cedez: { objet: 'cédez-le-passage', route: 'R. 415-7' },
  giratoire: { objet: 'cédez-le-passage à un carrefour giratoire', route: 'R. 415-10' }, droite: { objet: 'priorité à droite' },
  etroit: { objet: 'passage étroit' },
};
const auCarrefour = p => p.regime !== 'etroit';
const SANS_DANGER = "de ne s'engager sur la voie qu'après s'être assurés qu'ils peuvent le faire sans danger";
function prioriteTexte(p, Q, x) {
  const cedent = enumerer(x.voies) || '…', autres = voiesCitees(p.voie_prioritaire).map(avecArticle);
  const croisement = l => `À l'intersection ${enumerer(l.map(deLieu)) || 'de …'}${x.precision}${virgP(Q)}, les conducteurs circulant sur ${cedent}`;
  if (p.regime === 'etroit') return `${majuscule(x.lieu)}, au droit du rétrécissement de la chaussée${virgP(Q)}, les véhicules venant ${deLieu(lieuNomme(p.cede_de) || '…')} et se dirigeant vers ${lieuNomme(p.cede_vers) || '…'} doivent céder la priorité aux véhicules circulant dans le sens opposé (panneaux B15 et C18).`;
  if (p.regime === 'giratoire') return `À l'entrée du carrefour giratoire${autres.length ? ` formé avec ${enumerer(autres)}` : ''}${x.precision}${virgP(Q)}, les conducteurs circulant sur ${cedent} sont tenus de céder le passage aux véhicules circulant dans le carrefour giratoire et ${SANS_DANGER}.`;
  if (p.regime === 'droite') return `${croisement(x.voies)} sont tenus de céder le passage aux véhicules venant de leur droite avant de s'engager.`;
  const prioritaires = enumerer(autres) || '…';
  return p.regime === 'cedez'
    ? `${croisement([...x.voies, ...autres])} sont tenus de céder le passage aux véhicules circulant sur ${prioritaires} et ${SANS_DANGER}.`
    : `${croisement([...x.voies, ...autres])} sont tenus de marquer l'arrêt (stop) en limite de chaussée, puis de céder le passage aux véhicules circulant sur ${prioritaires} et ${SANS_DANGER}.`;
}
export const NEUTRALISATIONS = {
  droite: { court: 'neutralisation de la voie de droite', voie: 'la voie de droite' }, gauche: { court: 'neutralisation de la voie de gauche', voie: 'la voie de gauche' },
  centrale: { court: 'neutralisation de la voie centrale', voie: 'la voie centrale' }, bus: { court: 'neutralisation du couloir de bus', voie: 'le couloir de bus' },
  retrecie: { court: 'rétrécissement de la chaussée' },
};
const neutralisation = p => NEUTRALISATIONS[p.neutralisation] || NEUTRALISATIONS.retrecie;
export const MARCHES = { marche: { le: 'le marché', jour: 'jour de marché' }, foire: { le: 'la foire', jour: 'jour de foire' } };
const marche = p => MARCHES[p.marche_type] || MARCHES.marche;
// Heures propres au stationnement d'un marché (il est interdit plus tôt que la circulation) ; sinon celles de la période.
function quandStationner(p, Q, x) {
  if (!heureValide(p.stat_de) || !heureValide(p.stat_a)) return Q;
  const plages = [{ de: p.stat_de, a: p.stat_a }];
  if (x.temporaire && x.periode?.mode === 'jours') return `${x.bornes}, ${plagesTexte(plages)}`;
  return [x.bornes, horairesTexte(x.periode?.jours, plages)].filter(Boolean).join(', ');
}
export const SUPPRESSIONS = {
  pmr: ['réservé aux personnes handicapées', 'réservés aux personnes handicapées'], livraison: ['réservé aux livraisons', 'réservés aux livraisons'],
  recharge: ['réservé à la recharge des véhicules électriques', 'réservés à la recharge des véhicules électriques'], taxi: ['réservé aux taxis', 'réservés aux taxis'], ordinaire: ['', ''],
};
const supprimes = p => { const n = Number(p.places) || 1, q = (SUPPRESSIONS[p.usage_supprime] || SUPPRESSIONS.pmr)[n > 1 ? 1 : 0]; return `${n > 1 ? `${n} emplacements` : 'un emplacement'} de stationnement${q ? ` ${q}` : ''}`; };
export const DEROGATIONS = {
  tonnage: ['circuler', 'limitées en tonnage', 'la limitation de tonnage'], gabarit: ['circuler', 'limitées en hauteur ou en largeur', 'la limitation de hauteur ou de largeur'],
  circulation: ['circuler', 'interdites à la circulation', "l'interdiction de circuler"], stationnement: ['stationner', 'où le stationnement est interdit ou réglementé', "l'interdiction de stationner"],
};
const derogeA = p => DEROGATIONS[p.interdiction_visee] || DEROGATIONS.tonnage;
// Arrêté visé (prorogation, abrogation, dérogation) : « l'arrêté n° 26-12 du 3 mars 2026 ».
export const numeroVise = p => mot(p?.acte_numero).replace(/^(?:l['’]\s*)?(?:arrêté\s+)?(?:n\s?[°º]\.?\s*)?/i, '');
const acteVise = p => `l'arrêté n° ${numeroVise(p) || '…'}${dateValide(p.acte_date) ? ` du ${dateLongue(p.acte_date)}` : ''}`;
const objetVise = (p, L) => { const o = mot(p.acte_objet).replace(/^portant\s+/i, ''); return o ? `, portant ${o}${L ? ` ${L}` : ''},` : L ? `, applicable ${L},` : ''; };
const enRaison = p => (mot(p.motif_acte) ? `en raison ${deNom(mot(p.motif_acte))}` : '');
// Liste d'emplacements (une ligne chacun : « voie ; repère ; nombre », point-virgule ou tabulation d'un tableur) ;
// erreurs : rangs des lignes sans voie ou au nombre illisible.
export function lireEmplacements(texte) {
  const lignes = [], erreurs = [];
  String(texte || '').split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    const c = l.split(/[;\t]/).map(x => x.trim());
    while (c.length > 1 && !c[c.length - 1]) c.pop();
    const entier = /^(\d{1,3})(?:\s*(?:places?|emplacements?))?$/i;
    const n = c.length > 1 && entier.test(c[c.length - 1]) ? Number(entier.exec(c.pop())[1]) : c.length > 2 ? 0 : 1;
    if (!c[0] || !n) { erreurs.push(i + 1); return; }
    lignes.push({ voie: c[0], repere: c.slice(1).filter(Boolean).join(', '), nombre: n });
  });
  return { lignes, erreurs, total: lignes.reduce((t, l) => t + l.nombre, 0) };
}
const listeDe = p => (String(p?.liste_emplacements || '').trim() ? lireEmplacements(p.liste_emplacements) : null);
const avecListe = p => !!listeDe(p)?.lignes.length;
const pluriel = t => t.replace("d'un emplacement", "d'emplacements").replace('un emplacement de stationnement accessible', 'des emplacements de stationnement accessibles').replace('un emplacement adapté', 'des emplacements adaptés');

export const MODELES = [
  {
    id: 'stat-interdit', nature: 'stationnement', libelle: 'Interdiction de stationner', description: 'Stationnement interdit sur une voie ou une portion.',
    parametres: ['cotes'], defauts: { cotes: 'deux' },
    mesures: () => ['interdiction de stationner'], valeurs: () => ({}),
    objet: () => 'interdiction de stationner',
    articles: (p, L, Q) => [`Le stationnement de tous les véhicules est interdit ${COTES[p.cotes] || COTES.deux}, ${L}${virgP(Q)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant que, ${x.pendant}, le stationnement des véhicules ${L} gênerait la circulation et la sécurité des usagers, et qu'il convient de l'y interdire temporairement ;`
      : `Considérant que le stationnement des véhicules ${L} gêne la circulation, le croisement des véhicules et la visibilité, et qu'il convient de l'y interdire pour la sécurité des usagers ;`],
    visas: { route: ['stationnement', 'fourriere'] }, signalisation: 'services', fourriere: true,
  },
  {
    id: 'stat-duree', nature: 'stationnement', libelle: 'Stationnement à durée limitée (zone bleue)', description: 'Durée limitée, contrôlée par disque, certains jours et à certaines heures.',
    parametres: ['duree_min', 'feries', 'disque'], defauts: { duree_min: 90, feries: true, disque: true }, rares: ['feries', 'disque'],
    // jours et plages horaires : ceux de la période (étape « Quand ? »), préremplis ; toujours écrits dans l'article
    periode: { jours: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], plages: [{ de: '09:00', a: '12:00' }, { de: '14:00', a: '19:00' }] },
    mesures: () => ['stationnement réglementé'], valeurs: () => ({}),
    objet: p => `limitation de la durée du stationnement à ${dureeTexte(p.duree_min)}`,
    articles: (p, L, Q, x) => {
      const h = x.temporaire && x.periode?.mode === 'jours' ? x.horaires : horairesTexte(x.periode?.jours, x.periode?.plages);
      return [`Le stationnement est limité à ${dureeTexte(p.duree_min)} ${L}${virgP(x.bornes)}, ${h}${p.feries === false ? '' : ', jours fériés exceptés'}.${p.disque === false ? '' : " Les usagers apposent de façon visible, à l'avant du véhicule, le disque de contrôle de la durée du stationnement conforme au modèle réglementaire."}`];
    },
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant qu'il convient, ${x.pendant}, de favoriser la rotation du stationnement ${L} en y limitant temporairement la durée du stationnement ;`
      : `Considérant qu'il convient de favoriser la rotation du stationnement ${L}, à proximité des commerces et des services, en y limitant la durée du stationnement ;`],
    visas: { route: ['stationnement'] }, signalisation: 'services',
  },
  {
    id: 'stat-reserve', nature: 'stationnement', libelle: 'Emplacement réservé', description: 'Livraisons, personnes handicapées, recharge électrique, taxis : un emplacement précis.',
    parametres: ['usage', 'places', 'liste_emplacements'], defauts: { usage: 'livraison', places: 1 }, facultatifs: ['liste_emplacements'], portee: 'emplacement',
    // plusieurs emplacements : liste annexée (voie, repère, nombre) ; ni voie à choisir ni point à placer
    affiche: (k, p) => k !== 'places' || !avecListe(p), voieFacultative: avecListe,
    mesures: () => ['stationnement réglementé'], valeurs: () => ({}),
    objet: p => { const o = (USAGES[p.usage] || USAGES.livraison).objet; return avecListe(p) ? pluriel(o) : o; },
    articles: (p, L, Q) => (avecListe(p)
      ? [`${(USAGES[p.usage] || USAGES.livraison).article(listeDe(p).total)}, aux lieux figurant sur la liste annexée au présent arrêté${virgP(Q)}. L'arrêt et le stationnement de tout autre véhicule y sont interdits.`]
      : [`${(USAGES[p.usage] || USAGES.livraison).article(Number(p.places) || 1)}, ${L}${virgP(Q)}. L'arrêt et le stationnement de tout autre véhicule y sont interdits.`]),
    considerants: (p, L, Q, x) => {
      const un = p.usage === 'pmr' ? 'un emplacement de stationnement accessible aux personnes handicapées' : 'un emplacement adapté à cet usage';
      const quoi = avecListe(p) ? pluriel(un) : un;
      if (avecListe(p)) L = 'aux lieux figurant sur la liste annexée';
      if (x.temporaire) return [`Considérant qu'il convient, ${x.pendant}, de réserver temporairement ${quoi} ${L} ;`];
      return [p.usage === 'pmr' ? `Considérant qu'il convient de réserver ${quoi} ${L} ;` : `Considérant qu'il convient de réserver ${quoi} ${L}, afin de limiter l'arrêt sur la chaussée ;`];
    },
    visas: { route: ['stationnement', 'fourriere'] }, signalisation: 'services', fourriere: true,
  },
  {
    id: 'stat-suppression', nature: 'stationnement', libelle: 'Suppression d’un emplacement', description: 'Place ordinaire ou emplacement réservé supprimé, panneau et marquage déposés.',
    parametres: ['usage_supprime', 'places', 'depose'], defauts: { usage_supprime: 'pmr', places: 1, depose: true }, portee: 'emplacement',
    libelles: { places: 'Nombre d’emplacements supprimés' },
    mesures: () => [], valeurs: () => ({}), sansInfractions: true, sansPose: true, sansPlus: true, depose: true,
    objet: p => `suppression ${deNom(supprimes(p))}`,
    articles: (p, L, Q, x) => { const n = Number(p.places) || 1; return [`${majuscule(supprimes(p))} ${n > 1 ? 'sont' : 'est'} ${x.temporaire ? 'temporairement ' : ''}supprimé${n > 1 ? 's' : ''} ${L}${virgP(Q)}${p.depose === false ? '' : n > 1 ? ', ainsi que les panneaux et le marquage au sol correspondants' : ', ainsi que le panneau et le marquage au sol correspondants'}.`]; },
    considerants: (p, L, Q, x) => [`Considérant qu'il incombe à l'autorité investie du pouvoir de police de la circulation de veiller à la sécurité des usagers et à la commodité de l'utilisation de la voie publique, et qu'il y a lieu${x.temporaire ? `, ${x.pendant},` : ''} de supprimer ${supprimes(p)} ${L} ;`],
    visas: { route: ['stationnement'] }, signalisation: 'services',
  },
  {
    id: 'circ-sens-unique', nature: 'circulation', libelle: 'Mise en sens unique', description: 'La circulation n’est plus permise que dans un sens, de A vers B (repères sur la carte et le plan).',
    parametres: ['sens', 'cycles'], defauts: { sens: 'A_TO_B', cycles: true },
    mesures: () => ['sens unique / sens interdit'], valeurs: () => ({ sens: ['unique'] }),
    objet: () => 'mise en sens unique de la circulation',
    articles: (p, L, Q, x) => [`La circulation est instituée en sens unique ${L}${virgP(Q)}, ${sensTexte(p.sens, x)}.${p.cycles ? ' Les cycles sont autorisés à circuler dans les deux sens.' : ''}`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant que, ${x.pendant}, les conditions de circulation ${L} ne permettent pas le croisement des véhicules dans de bonnes conditions de sécurité, et qu'il convient d'y instituer temporairement un sens unique ;`
      : `Considérant que la largeur de la chaussée ${L} ne permet pas le croisement des véhicules dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'circ-double-sens', nature: 'circulation', libelle: 'Retour au double sens', description: 'La circulation redevient permise dans les deux sens.',
    parametres: [], defauts: {},
    mesures: () => ['sens unique / sens interdit'], valeurs: () => ({ sens: ['double'] }),
    objet: () => 'rétablissement de la circulation à double sens',
    articles: (p, L, Q, x) => [`La circulation est ${x.temporaire ? 'temporairement ' : ''}rétablie à double sens ${L}${virgP(Q)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant qu'il convient, ${x.pendant}, de rétablir temporairement la circulation à double sens ${L}, pour la sécurité et la fluidité de la circulation ;`
      : `Considérant que l'aménagement ${L} permet désormais le croisement des véhicules dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'priorite', nature: 'circulation', libelle: 'Priorité : stop, cédez-le-passage, passage étroit', description: 'Quelle voie s’arrête ou cède, quelle voie est prioritaire, à un carrefour ou dans un rétrécissement.',
    parametres: ['regime', 'voie_prioritaire', 'cede_de', 'cede_vers'], defauts: { regime: 'stop', voie_prioritaire: '', cede_de: '', cede_vers: '' },
    affiche: (k, p) => k === 'regime' || (k === 'voie_prioritaire' ? auCarrefour(p) && p.regime !== 'droite' : !auCarrefour(p)),
    mesures: () => ['priorité / stop / cédez'], valeurs: () => ({}),
    panneaux: p => ({ stop: ['AB4'], cedez: ['AB3'], giratoire: ['AB3'], etroit: ['B15', 'C18'] })[p.regime] || [],
    objet: p => `réglementation de la priorité (${(REGIMES[p.regime] || REGIMES.stop).objet})`,
    articles: (p, L, Q, x) => [prioriteTexte(p, Q, { ...x, lieu: L })],
    considerants: (p, L, Q, x) => [`Considérant qu'il incombe à l'autorité investie du pouvoir de police de la circulation de veiller à la sécurité des usagers et à la commodité de l'utilisation de la voie publique, et qu'il y a lieu${x.temporaire ? `, ${x.pendant},` : ''} de réglementer la priorité de passage ${auCarrefour(p) ? 'à cette intersection' : 'dans ce rétrécissement de la chaussée'} ;`],
    visas: { route: p => (auCarrefour(p) ? [...(REGIMES[p.regime]?.route ? [REGIMES[p.regime].route] : []), 'R. 415-8', 'R. 415-15'].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })) : []),
      iisr: p => (auCarrefour(p) ? 'livre I, troisième partie relative aux intersections et aux régimes de priorité' : '') }, signalisation: 'services',
  },
  {
    id: 'circ-interdite', nature: 'circulation', libelle: 'Circulation interdite', description: 'Voie fermée à tous les véhicules, sauf exceptions.',
    parametres: ['exceptions'], defauts: { exceptions: ['secours', 'services', 'riverains'] },
    mesures: () => ['circulation interdite / fermeture'], valeurs: () => ({}),
    objet: () => 'interdiction de la circulation',
    articles: (p, L, Q) => [`La circulation de tous les véhicules est interdite ${L}${virgP(Q)}${sauf(p.exceptions)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant qu'il est nécessaire, ${x.pendant}, pour la sécurité des usagers, d'interdire temporairement la circulation ${L} ;`
      : `Considérant que, ${L}, la configuration de la voie ne permet pas d'y maintenir la circulation générale dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'pietons', nature: 'circulation', libelle: 'Accès interdit aux piétons', description: 'Trottoir, passage, voie, ou un espace qui n’est pas une voie (place, plage, parc).',
    parametres: ['espace', 'cheminement'], defauts: { espace: '', cheminement: '' }, facultatifs: ['espace', 'cheminement'],
    voieFacultative: p => !!mot(p.espace), horsRoute: s => !!mot(s.parametres?.espace) && !(s.voies || []).length,
    mesures: () => [], valeurs: () => ({}),
    objet: p => (mot(p.espace) ? `interdiction de l'accès des piétons ${aLieu(mot(p.espace))}` : 'interdiction de la circulation des piétons'),
    articles: (p, L, Q) => [`${mot(p.espace) ? `L'accès ${aLieu(mot(p.espace))}${L ? `, ${L},` : ''} est interdit aux piétons` : `La circulation des piétons est interdite ${L}`}${virgP(Q)}.${mot(p.cheminement) ? ` Le cheminement des piétons est dévié ${/^(par|vers|sur)\s/i.test(mot(p.cheminement)) ? mot(p.cheminement) : `par ${mot(p.cheminement)}`}.` : ''}`],
    considerants: (p, L, Q, x) => [`Considérant qu'il appartient à l'autorité investie du pouvoir de police de prendre toute disposition pour assurer la sécurité et prévenir les accidents, et qu'il y a lieu${x.pendant ? `, ${x.pendant},` : ''} d'interdire ${mot(p.espace) ? `l'accès des piétons ${aLieu(mot(p.espace))}` : `la circulation des piétons ${L}`} ;`],
    visas: { route: [] }, signalisation: 'services', sansPlus: true,
  },
  {
    id: 'vitesse', nature: 'vitesse', libelle: 'Limitation de vitesse', description: 'Vitesse maximale sur une voie ou une portion (20, 30, 40, 50 ou 70 km/h).',
    parametres: ['vitesse'], defauts: { vitesse: 30 },
    mesures: () => ['limitation de vitesse'], valeurs: p => ({ vitesse_kmh: [Number(p.vitesse)] }),
    objet: p => `limitation de la vitesse à ${Number(p.vitesse)} km/h`,
    articles: (p, L, Q) => [`La vitesse des véhicules est limitée à ${Number(p.vitesse)} km/h ${L}${virgP(Q)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant que, ${x.pendant}, les conditions de circulation ${L} justifient, pour la sécurité des usagers, une limitation temporaire de la vitesse à ${Number(p.vitesse)} km/h ;`
      : Number(p.vitesse) > 50
        ? `Considérant que, ${L}, la voie présente des accès riverains et des traversées de piétons et de cyclistes en nombre limité, et qu'elle est protégée de ses abords ;`
        : `Considérant que, ${L}, la configuration de la voie et la présence de piétons et de cyclistes justifient, pour la sécurité des usagers, une limitation de la vitesse à ${Number(p.vitesse)} km/h ;`],
    visas: { route: ['vitesse'] }, signalisation: 'services',
  },
  {
    id: 'poids', nature: 'poids-gabarit', libelle: 'Interdiction au-delà d’un tonnage', description: 'Véhicules dont le poids total autorisé en charge dépasse un seuil.',
    parametres: ['tonnage', 'exceptions'], defauts: { tonnage: 3.5, exceptions: ['desserte', 'secours', 'services'] },
    mesures: () => ['poids lourds / tonnage'], valeurs: p => ({ tonnage_t: [Number(p.tonnage)] }),
    objet: p => `interdiction de la circulation des véhicules de plus de ${nombreFr(p.tonnage)} tonnes`,
    articles: (p, L, Q) => [`La circulation des véhicules dont le poids total autorisé en charge excède ${nombreFr(p.tonnage)} tonnes est interdite ${L}${virgP(Q)}${sauf(p.exceptions)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant que, ${x.pendant}, l'état de la chaussée ${L} ne permet pas la circulation des véhicules dont le poids total autorisé en charge excède ${nombreFr(p.tonnage)} tonnes sans risque pour la sécurité des usagers et la conservation de la voie ;`
      : `Considérant que, ${L}, la structure de la chaussée et la configuration de la voie ne permettent pas la circulation des véhicules dont le poids total autorisé en charge excède ${nombreFr(p.tonnage)} tonnes sans risque pour la sécurité des usagers et la conservation de la voie ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'gabarit', nature: 'poids-gabarit', libelle: 'Hauteur ou largeur limitée', description: 'Véhicules dont la hauteur ou la largeur, chargement compris, dépasse un seuil.',
    parametres: ['gabarit_type', 'gabarit'], defauts: { gabarit_type: 'hauteur', gabarit: 3.5 },
    mesures: () => ['rétrécissement / restriction'], valeurs: () => ({}),
    objet: p => `interdiction de la circulation des véhicules de plus de ${nombreFr(p.gabarit)} m de ${gabaritMot(p)}`,
    articles: (p, L, Q) => [`La circulation des véhicules dont la ${gabaritMot(p)}, chargement compris, excède ${nombreFr(p.gabarit)} m est interdite ${L}${virgP(Q)}.`],
    considerants: (p, L, Q, x) => [x.temporaire
      ? `Considérant que, ${x.pendant}, ${p.gabarit_type === 'largeur' ? 'la largeur disponible de la chaussée' : 'la hauteur libre disponible'} ${L} ne permet pas le passage des véhicules de plus de ${nombreFr(p.gabarit)} m de ${gabaritMot(p)} ;`
      : `Considérant que, ${L}, ${p.gabarit_type === 'largeur' ? 'la largeur de la chaussée' : 'la hauteur libre sous ouvrage'} ne permet pas le passage des véhicules de plus de ${nombreFr(p.gabarit)} m de ${gabaritMot(p)} ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'trav-alternee', nature: 'travaux', libelle: 'Travaux : circulation alternée', description: 'Alternat par feux ou piquets, vitesse réduite et stationnement interdit au droit du chantier.',
    typeParDefaut: 'temporaire', parametres: ['motif_travaux', 'regulation', 'vitesse', 'stationnement'], defauts: { motif_travaux: 'réfection de la chaussée', regulation: 'feux', vitesse: 30, stationnement: true },
    facultatifs: ['regulation', 'vitesse'],
    mesures: p => ['circulation alternée', ...(sansVitesse(p) ? [] : ['limitation de vitesse']), ...(p.stationnement ? ['interdiction de stationner'] : [])],
    valeurs: p => (sansVitesse(p) ? {} : { vitesse_kmh: [Number(p.vitesse)] }),
    objet: p => `réglementation de la circulation pendant des travaux ${deTravaux(p)}`,
    articles: (p, L, Q) => [
      `Pendant les travaux ${deTravaux(p)}${virgP(Q)}, la circulation est alternée ${L}${p.regulation === '' ? '' : `, ${REGULATIONS[p.regulation] || REGULATIONS.feux}`}.`,
      ...(!sansVitesse(p) ? [`Pendant la même période, la vitesse est limitée à ${Number(p.vitesse)} km/h aux abords du chantier${p.stationnement ? ' et le stationnement est interdit au droit du chantier' : ''}.`]
        : p.stationnement ? ['Pendant la même période, le stationnement est interdit au droit du chantier.'] : [])],
    considerants: (p, L, Q) => [`Considérant que des travaux ${deTravaux(p)} doivent être réalisés ${L}${virgP(Q)} ;`,
      "Considérant qu'il y a lieu, pour la sécurité des usagers et du personnel du chantier, de réglementer la circulation et le stationnement pendant la durée des travaux ;"],
    visas: { route: ['vitesse', 'stationnement'], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise', chantier: true,
  },
  {
    id: 'trav-neutralisee', nature: 'travaux', libelle: 'Travaux : voie neutralisée ou chaussée rétrécie', description: 'La circulation continue sur la largeur restante ; dépassement interdit en option.',
    typeParDefaut: 'temporaire', parametres: ['motif_travaux', 'neutralisation', 'largeur', 'depassement'], defauts: { motif_travaux: 'réseaux', neutralisation: 'retrecie', largeur: '', depassement: false },
    facultatifs: ['largeur'],
    mesures: p => ['rétrécissement / restriction', ...(p.depassement ? ['interdiction de dépasser'] : [])], valeurs: () => ({}),
    objet: p => `${neutralisation(p).court} pendant des travaux ${deTravaux(p)}`,
    articles: (p, L, Q) => {
      const n = neutralisation(p), largeur = Number(p.largeur) > 0, dep = !!p.depassement;
      return [
        `Pendant les travaux ${deTravaux(p)}${virgP(Q)}, ${n.voie ? `${n.voie} est ${p.neutralisation === 'bus' ? 'neutralisé' : 'neutralisée'} ${L} et la circulation y est interdite` : `la chaussée est rétrécie ${L}, en raison d'un empiètement temporaire du chantier`}.`,
        ...(largeur || dep ? [`Pendant la même période, ${[...(largeur ? [`chaque voie laissée à la circulation est maintenue sur une largeur de ${nombreFr(p.largeur)} m`] : []), ...(dep ? ['le dépassement des véhicules, autres que les deux-roues, est interdit au droit du chantier'] : [])].join(' et ')}.`] : [])];
    },
    considerants: (p, L, Q) => [`Considérant que des travaux ${deTravaux(p)} doivent être réalisés ${L}${virgP(Q)}, et qu'ils empiètent temporairement sur la chaussée ;`,
      "Considérant qu'il y a lieu, pour la sécurité des usagers et du personnel du chantier, de réglementer la circulation pendant la durée des travaux ;"],
    visas: { route: [], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise', chantier: true,
  },
  {
    id: 'trav-barree', nature: 'travaux', libelle: 'Travaux : route barrée et déviation', description: 'Voie fermée pendant le chantier, déviation par d’autres voies choisies sur la carte.',
    typeParDefaut: 'temporaire', parametres: ['motif_travaux', 'exceptions', 'deviation'], defauts: { motif_travaux: 'réseaux', exceptions: ['secours', 'riverains', 'services'] },
    mesures: () => ['circulation interdite / fermeture', 'déviation'], valeurs: () => ({}),
    objet: p => `fermeture de la circulation pendant des travaux ${deTravaux(p)}`,
    articles: (p, L, Q, x) => [
      `Pendant les travaux ${deTravaux(p)}${virgP(Q)}, la circulation de tous les véhicules est interdite ${L}${sauf(p.exceptions)}.`,
      deviationTexte(x)],
    considerants: (p, L, Q) => [`Considérant que des travaux ${deTravaux(p)} doivent être réalisés ${L}${virgP(Q)}, et qu'ils ne permettent pas le maintien de la circulation ;`,
      "Considérant qu'il y a lieu, pour la sécurité des usagers et du personnel du chantier, d'interdire la circulation et d'organiser une déviation ;"],
    visas: { route: [], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise', chantier: true,
  },
  {
    id: 'trav-stationnement', nature: 'travaux', libelle: 'Travaux : stationnement interdit', description: 'Stationnement interdit au droit d’un chantier ou d’une intervention.',
    typeParDefaut: 'temporaire', parametres: ['motif_travaux'], defauts: { motif_travaux: 'élagage' },
    mesures: () => ['interdiction de stationner'], valeurs: () => ({}),
    objet: p => `interdiction de stationner pendant des travaux ${deTravaux(p)}`,
    articles: (p, L, Q) => [`Pendant les travaux ${deTravaux(p)}${virgP(Q)}, le stationnement de tous les véhicules est interdit ${L}, au droit du chantier.`],
    considerants: (p, L, Q) => [`Considérant que des travaux ${deTravaux(p)} doivent être réalisés ${L}${virgP(Q)}, et qu'ils nécessitent de libérer la chaussée de tout stationnement ;`],
    visas: { route: ['stationnement', 'fourriere'], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise', fourriere: true, chantier: true,
  },
  {
    id: 'manif', nature: 'manifestation', libelle: 'Manifestation : fermeture et stationnement', description: 'Fête, marché, course : voie fermée et stationnement interdit pendant l’événement.',
    typeParDefaut: 'temporaire', parametres: ['intitule', 'fermeture', 'stationnement', 'exceptions'], defauts: { intitule: 'fête de quartier', fermeture: true, stationnement: true, exceptions: ['secours', 'police'] },
    mesures: p => [...(p.fermeture !== false ? ['circulation interdite / fermeture'] : []), ...(p.stationnement !== false ? ['interdiction de stationner'] : [])],
    valeurs: () => ({}),
    objet: p => `réglementation de la circulation et du stationnement à l'occasion de la manifestation « ${intituleManif(p)} »`,
    articles: (p, L, Q) => [
      `À l'occasion de la manifestation « ${intituleManif(p)} »${virgP(Q)} :`,
      ...(p.fermeture !== false ? [`la circulation de tous les véhicules est interdite ${L}${sauf(p.exceptions)} ;`] : []),
      ...(p.stationnement !== false ? [`le stationnement de tous les véhicules est interdit ${L}.`] : [])],
    considerants: (p, L, Q, x) => [`Considérant que la manifestation « ${intituleManif(p)} » se ${x.temporaire ? 'tiendra' : 'tient'} ${L}${virgP(Q)} ;`,
      "Considérant qu'il y a lieu d'assurer la sécurité du public et des participants en réglementant la circulation et le stationnement pendant la manifestation ;"],
    visas: { route: ['stationnement', 'fourriere'], demande: 'manifestation' }, signalisation: 'organisateur', fourriere: true,
  },
  {
    id: 'marche', nature: 'manifestation', libelle: 'Marché ou foire', description: 'Jours et horaires qui reviennent (étape 3) : circulation, stationnement, ou les deux.',
    parametres: ['marche_type', 'fermeture', 'exceptions', 'stationnement', 'stat_de', 'stat_a'],
    defauts: { marche_type: 'marche', fermeture: true, stationnement: true, stat_de: '', stat_a: '', exceptions: ['secours', 'police'] }, facultatifs: ['stat_de', 'stat_a'],
    libelles: { fermeture: 'Circulation interdite', stationnement: 'Stationnement interdit', exceptions: 'Circulation interdite, sauf pour' },
    affiche: (k, p) => (k === 'stat_de' || k === 'stat_a' ? p.stationnement !== false : k !== 'exceptions' || p.fermeture !== false),
    mesures: p => [...(p.fermeture !== false ? ['circulation interdite / fermeture'] : []), ...(p.stationnement !== false ? ['interdiction de stationner'] : [])], valeurs: () => ({}),
    objet: p => `réglementation ${enumerer([...(p.fermeture !== false ? ['de la circulation'] : []), ...(p.stationnement !== false ? ['du stationnement'] : [])])} ${p.marche_type === 'foire' ? 'les jours de foire' : 'les jours de marché'}`,
    articles: (p, L, Q, x) => [
      ...(p.fermeture !== false ? [`La circulation de tous les véhicules est interdite ${L}${virgP(Q)} (${marche(p).jour})${sauf(p.exceptions)}.`] : []),
      ...(p.stationnement !== false ? [`Le stationnement de tous les véhicules est interdit ${L}${virgP(quandStationner(p, Q, x))} (${marche(p).jour}).`] : [])],
    considerants: (p, L, Q) => [`Considérant que ${marche(p).le} se tient ${L}${virgP(Q)}, et qu'il y a lieu, pour la sécurité des usagers et la commodité de l'utilisation de la voie publique, d'y réglementer ${enumerer([...(p.fermeture !== false ? ['la circulation'] : []), ...(p.stationnement !== false ? ['le stationnement'] : [])])} ;`],
    visas: { route: ['stationnement', 'fourriere'] }, signalisation: 'services', fourriere: true,
  },
  {
    id: 'prorogation', nature: 'existant', libelle: 'Prolonger un arrêté', description: 'Nouvelle date de fin d’un arrêté temporaire, sans autre changement.',
    typeFixe: 'temporaire', finSeule: true, acteVise: true, voieFacultative: true, sansInfractions: true, sansPose: true, sansPlus: true,
    parametres: ['acte_numero', 'acte_date', 'acte_objet', 'motif_acte'], defauts: { acte_numero: '', acte_date: '', acte_objet: 'réglementation de la circulation', motif_acte: 'la prolongation des travaux' }, facultatifs: ['acte_objet'],
    periode: { mode: 'continu', dates: [], debut: '', heure_debut: '', heure_fin: '', jours: [], plages: [], motif: '' },
    mesures: () => [], valeurs: () => ({}), objet: p => `prorogation de ${acteVise(p)}`, intitule: p => `Arrêté prorogeant ${acteVise(p)}`,
    articles: (p, L, Q) => [`Les dispositions de ${acteVise(p)}${objetVise(p, L)} sont prorogées ${Q}.`],
    considerants: (p, L, Q) => [`Considérant ${enRaison(p) ? `qu'${enRaison(p)}, il` : "qu'il"} y a lieu de proroger ${acteVise(p)} ${Q} ;`],
    visas: { route: [] }, signalisation: 'aucun',
  },
  {
    id: 'abrogation', nature: 'existant', libelle: 'Abroger un arrêté', description: 'L’arrêté visé, ou l’un de ses articles, cesse de s’appliquer ; rien ne le remplace.',
    typeFixe: 'permanent', acteVise: true, abrogeVise: true, voieFacultative: true, sansInfractions: true, sansPose: true, sansPlus: true,
    parametres: ['acte_numero', 'acte_date', 'acte_objet', 'acte_partie', 'motif_acte'], defauts: { acte_numero: '', acte_date: '', acte_objet: 'réglementation de la circulation', acte_partie: '', motif_acte: 'un report des travaux' }, facultatifs: ['acte_objet', 'acte_partie'],
    mesures: () => [], valeurs: () => ({}), objet: p => `abrogation de ${acteVise(p)}`,
    intitule: p => `Arrêté abrogeant ${mot(p.acte_partie) ? `${mot(p.acte_partie)} de ` : ''}${acteVise(p)}`,
    articles: (p, L) => { const partie = mot(p.acte_partie), n = /^les\s/i.test(partie); return [`${partie ? `${majuscule(partie)} de ${acteVise(p)}` : majuscule(acteVise(p))}${objetVise(p, L)} ${n ? 'sont abrogés' : 'est abrogé'}.`]; },
    considerants: p => [`Considérant ${enRaison(p) ? `qu'${enRaison(p)}, il` : "qu'il"} y a lieu d'abroger ${mot(p.acte_partie) ? `${mot(p.acte_partie)} de ` : ''}${acteVise(p)} ;`],
    visas: { route: [] }, signalisation: 'aucun',
  },
  {
    id: 'derogation', nature: 'existant', libelle: 'Dérogation individuelle', description: 'Un bénéficiaire, désigné par sa qualité, circule ou stationne malgré une interdiction, pour une durée.',
    typeParDefaut: 'temporaire', voieFacultative: true, sansInfractions: true, sansPose: true, sansPlus: true,
    parametres: ['beneficiaire', 'interdiction_visee', 'vehicules', 'usage_derogation', 'acte_numero', 'acte_date'],
    defauts: { beneficiaire: 'le demandeur', interdiction_visee: 'tonnage', vehicules: 'le véhicule désigné dans sa demande', usage_derogation: '', acte_numero: '', acte_date: '' }, facultatifs: ['usage_derogation', 'acte_numero', 'acte_date'],
    libelles: { acte_numero: 'N° de l’arrêté qui institue l’interdiction (facultatif)', acte_date: 'Date de cet arrêté (facultatif)' },
    acteVise: p => !!numeroVise(p),
    mesures: () => [], valeurs: () => ({}), objet: p => `dérogation à ${derogeA(p)[2]}`,
    articles: (p, L, Q) => {
      const [verbe, voies, limite] = derogeA(p);
      return [`Par dérogation${numeroVise(p) ? ` à ${acteVise(p)}` : ''}, l'autorisation de ${verbe} ${L ? `${L}, malgré ${limite},` : `sur les rues et voies de la commune ${voies}`} est accordée ${aLieu(mot(p.beneficiaire) || '…')}, avec ${mot(p.vehicules) || '…'}${virgP(Q)}.`,
        ...(mot(p.usage_derogation) ? [`Cette autorisation ne vaut que pour ${mot(p.usage_derogation).replace(/^pour\s+/i, '')}.`] : []),
        "Cette autorisation ne vaut pas lorsque les rues ou voies concernées sont réglementées de manière temporaire, à l'aide d'une signalisation particulière ou par décision des forces de l'ordre.",
        "Les droits des tiers sont et demeurent réservés. Le bénéficiaire s'assure de ne pas entraver la circulation des piétons, des riverains et des services de secours, qui demeurent prioritaires."];
    },
    considerants: (p, L, Q, x) => [`Considérant qu'il y a lieu, pour ${mot(p.usage_derogation).replace(/^pour\s+/i, '') || "permettre l'activité du bénéficiaire"}, de délivrer${x.temporaire ? `, ${x.pendant},` : ''} une dérogation à ${derogeA(p)[2]}, renouvelable à la demande du bénéficiaire ;`],
    visas: { route: [], demande: 'derogation' }, signalisation: 'aucun',
  },
];
export const modele = id => MODELES.find(m => m.id === id) || MODELES_ETAT.find(m => m.id === id) || null;
export const estEtat = s => s?.autorite === 'etat';
/** L'acte peut-il se passer d'une voie choisie sur la carte (arrêté visé, dérogation, espace nommé, liste annexée) ? */
export const voieFacultative = s => { const v = modele(s?.modele)?.voieFacultative; return typeof v === 'function' ? v(s.parametres || {}) : !!v; };
export const viseUnActe = s => { const v = modele(s?.modele)?.acteVise; return typeof v === 'function' ? v(s.parametres || {}) : !!v; };

// ---------------------------------------------------------------------------------------------------------------
// Seconde mesure dans le même arrêté (23/12/2026) : prise dans une courte liste, aux mêmes lieux et pendant la même
// période que la première ; jamais une mesure que le modèle porte déjà. s.mesures_plus vide : acte inchangé.
// ---------------------------------------------------------------------------------------------------------------
export const PLUS = {
  stationnement: { mesure: 'interdiction de stationner', texte: () => 'le stationnement de tous les véhicules est interdit' },
  vitesse: { mesure: 'limitation de vitesse', texte: v => `la vitesse des véhicules est limitée à ${Number(v)} km/h` },
  depassement: { mesure: 'interdiction de dépasser', texte: () => 'le dépassement des véhicules, autres que les deux-roues, est interdit' },
  pietons: { mesure: '', texte: v => (v === 'retrecie' ? 'le cheminement des piétons est rétréci' : 'la circulation des piétons est interdite') },
};
export const PLUS_PIETONS = ['', 'interdite', 'retrecie'];
export const plusVide = () => ({ stationnement: false, vitesse: '', depassement: false, pietons: '' });
export const plusPossibles = m => (!m || m.sansPlus || m.id.startsWith('etat-') ? [] : Object.keys(PLUS).filter(k => !m.parametres.includes(k)
  && !(k === 'stationnement' && (m.nature === 'stationnement' || m.id === 'trav-stationnement'))));
const plusDe = (s, m) => plusPossibles(m).filter(k => s.mesures_plus?.[k]).map(k => ({ cle: k, valeur: s.mesures_plus[k], mesure: PLUS[k].mesure, texte: PLUS[k].texte(s.mesures_plus[k]) }));
function articlePlus(l, x) {
  const ou = `Aux mêmes lieux${x.temporaire ? ' et pendant la même période' : x.horaires ? ', aux mêmes jours et heures' : ''}`;
  return l.length === 1 ? `${ou}, ${l[0].texte}.` : `${ou} :\n${l.map((y, i) => `– ${y.texte}${i < l.length - 1 ? ' ;' : '.'}`).join('\n')}`;
}

function nombreFr(x) { const n = Number(x); return Number.isFinite(n) ? n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '…'; }
function dureeTexte(min) {
  const n = Math.round(Number(min));
  if (!Number.isFinite(n) || n <= 0) return '… minutes';
  const h = Math.floor(n / 60), m = n % 60;
  if (!h) return `${m} minutes`;
  return `${h} heure${h > 1 ? 's' : ''}${m ? ` ${m}` : ''}`;
}
const plagesValides = plages => (plages || []).filter(x => heureValide(x.de) && heureValide(x.a));
// « de 9 h à 12 h et de 14 h à 19 h »
export const plagesTexte = plages => enumerer(plagesValides(plages).map(x => `de ${heureTexte(x.de)} à ${heureTexte(x.a)}`));
export function horairesTexte(jours, plages) {
  const j = (jours || []).filter(x => JOURS.includes(x));
  const jt = !j.length || j.length === 7 ? 'tous les jours' : j.length === 6 && !j.includes('dimanche') ? 'du lundi au samedi'
    : j.length === 5 && !j.includes('samedi') && !j.includes('dimanche') ? 'du lundi au vendredi' : `les ${enumerer(j.map(x => `${x}s`))}`;
  const pt = plagesTexte(plages);
  return `${jt}${pt ? `, ${pt}` : ''}`;
}
function sensTexte(sens, ctx = {}) {
  const de = ctx.portion?.de, a = ctx.portion?.a;
  if (de && a) return sens === 'B_TO_A' ? `dans le sens ${deLieu(boutDuSens(a))} vers ${boutDuSens(de)}` : `dans le sens ${deLieu(boutDuSens(de))} vers ${boutDuSens(a)}`;
  return sens === 'B_TO_A' ? 'dans le sens du point B vers le point A figurés au plan annexé' : 'dans le sens du point A vers le point B figurés au plan annexé';
}

// ---------------------------------------------------------------------------------------------------------------
// Déviation (17/12/2026) : voies de l'itinéraire dans l'ordre, chacune entière ou « dans sa partie comprise entre … et
// … » (portion choisie entre deux carrefours, js/geo.mjs) ; un même itinéraire dans les deux sens (le défaut), ou un
// itinéraire par sens, chaque sens nommé par ses deux bouts (« dans le sens de l'avenue X vers la rue Y »).
// ---------------------------------------------------------------------------------------------------------------
export const BOUT_DE_VOIE = 'son extrémité';
// Nom d'un lieu pour un sens : une voie prend son article (« l'avenue de Verdun ») ; un autre lieu reste tel quel
// (« Pertuis », « centre-ville »).
export function lieuNomme(nom) {
  const n = joliNom(nom);
  if (!n) return '';
  const x = avecArticle(n);
  return x.startsWith('« ') ? n : x;
}
// « de » devant un lieu : « du boulevard », « des Quatre Chemins », « de l'avenue », « d'Aix-en-Provence ».
export function deLieu(x) {
  if (/^le /.test(x)) return `du ${x.slice(3)}`;
  if (/^les /.test(x)) return `des ${x.slice(4)}`;
  if (/^(la |l')/.test(x)) return `de ${x}`;
  return VOYELLE.test(x) ? `d'${x}` : `de ${x}`;
}
export const deviationParSens = s => !!s?.deviation_sens?.deux_sens;
export function sensDeviationTexte(de, a) {
  return `dans le sens ${deLieu(lieuNomme(de) || '…')} vers ${lieuNomme(a) || '…'}`;
}
const etapeItineraire = v => ({
  nom: v.nom,
  de: v.troncons?.length && String(v.entre?.de || '').trim() ? String(v.entre.de).trim() : '',
  a: v.troncons?.length && String(v.entre?.a || '').trim() ? String(v.entre.a).trim() : '',
});
// Une voie de l'itinéraire : « la rue Léon Arnoux dans sa partie comprise entre la rue Paul Arène et l'avenue de Verdun »
export function voieItineraireTexte(e) {
  const n = avecArticle(e.nom);
  if (!e.de || !e.a) return n;
  const bout = b => (b === BOUT_DE_VOIE ? b : avecArticle(b));
  return `${n} dans sa partie comprise entre ${bout(e.de)} et ${bout(e.a)}`;
}
// « par A, B et C » ; dès qu'une voie n'est prise qu'en partie : « successivement par A, puis B dans sa partie …, puis C »
export function itineraireTexte(l) {
  if (!l.length) return '';
  if (!l.some(e => e.de && e.a)) return `par ${enumerer(l.map(e => avecArticle(e.nom)))}`;
  return `${l.length > 1 ? 'successivement ' : ''}par ${l.map(voieItineraireTexte).join(', puis ')}`;
}
function deviationTexte(x) {
  const un = x.itineraire || [], deux = x.retour || [];
  if (!x.sens) return un.length ? `Une déviation est mise en place ${itineraireTexte(un)}, conformément au plan annexé.` : 'Une déviation est mise en place conformément au plan annexé.';
  const ligne = (de, a, l, fin) => `– pour les véhicules circulant ${sensDeviationTexte(de, a)}, ${l.length ? itineraireTexte(l) : 'par l’itinéraire figuré au plan annexé'}${fin}`;
  return `Une déviation est mise en place, conformément au plan annexé :\n${ligne(x.sens.de, x.sens.a, un, ' ;')}\n${ligne(x.sens.a, x.sens.de, deux, '.')}`;
}

// ---------------------------------------------------------------------------------------------------------------
// La saisie : état complet du parcours, sérialisable (stockée dans le navigateur).
// periode : effet / date_effet (permanent) ; mode « continu » (debut, heure_debut, fin, heure_fin) ou « jours »
// (dates précises) pour un temporaire ; jours de la semaine et plages horaires ; motif (« pendant la durée de … »).
// ---------------------------------------------------------------------------------------------------------------
export const TYPES = ['permanent', 'temporaire'];
export const VERSION_SAISIE = 2;
const periodeVide = () => ({ effet: 'publication', date_effet: '', mode: 'continu', dates: [], debut: '', heure_debut: '08:00', fin: '', heure_fin: '18:00', jours: [], plages: [], motif: '' });
// Arrêté de l'État (lot « ergonomie », 22/12/2026) : plus d'heure par défaut. Le 8 h – 18 h prérempli passait dans
// l'intitulé d'un chantier de nuit sans que l'agent l'ait vu ; les heures se saisissent, ou se calculent d'après les
// plages du calendrier.
const periodeVideDe = etat => ({ ...periodeVide(), ...(etat ? { heure_debut: '', heure_fin: '' } : {}) });
export const typeParDefaut = m => m?.typeFixe || (m?.typeParDefaut === 'temporaire' ? 'temporaire' : 'permanent');

export function nouvelleSaisie(modeleId = null, { numero = '', signataire = 'maire', autorite = null } = {}) {
  const m = modele(modeleId);
  const etat = m ? m.id.startsWith('etat-') : autorite === 'etat';
  return {
    version: VERSION_SAISIE,
    autorite: etat ? 'etat' : 'commune',
    exploitation: etat ? nouvelleExploitation(m) : null,
    nature: m?.nature || null,
    modele: m?.id || null,
    // permanent ou temporaire : choix de l'utilisateur, indépendant du modèle (type_choisi : il l'a fixé lui-même)
    type: typeParDefaut(m),
    type_choisi: false,
    // voies concernées : { cle, nom, troncons: [ids] | null (toute la voie), trace: GeoJSON | null, origine }
    voies: [],
    portee: m?.portee || 'voie',
    portion: { de: '', a: '' },
    emplacement: { point: null, repere: '' },
    deviation: [],
    // déviation par sens : deux_sens coché, sens nommés par leurs deux bouts ; itinéraire du sens retour (de a vers de)
    deviation_sens: { deux_sens: false, de: '', a: '' },
    deviation_retour: [],
    periode: { ...periodeVideDe(etat), ...structuredClone(m?.periode || {}) },
    parametres: structuredClone(m?.defauts || {}),
    visas: { retires: [], libres: [] },
    considerants: { modifies: {}, retires: [], ajoutes: [] },
    article_libre: '',
    signataire: etat ? (estSignataireEtat(signataire) ? signataire : 'etat-chef') : (estSignataireEtat(signataire) ? 'maire' : signataire),
    numero,
    abroge: [],
    verifie: false,
    // Réglages rares de la commune (23/12/2026), vides par défaut : tribunal écrit à la main, qui pose la signalisation
    // ... et seconde mesure du même arrêté (lot « modèles »), aucune par défaut
    // ... et schémas de principe joints ou cité (js/schemas-communes.mjs), aucun par défaut
    ...(etat ? {} : { tribunal: '', signalisation_par: '', signalisation_texte: '', mesures_plus: plusVide(), schemas_joints: [], schema_guide: '' }),
  };
}

// Brouillon repris du navigateur (versions 1 et 2) : complète les champs absents ; null si ce n'est pas une saisie.
export function normaliserSaisie(b) {
  if (!b || typeof b !== 'object' || ![1, VERSION_SAISIE].includes(b.version)) return null;
  const s = { ...nouvelleSaisie(b.modele), ...b, version: VERSION_SAISIE };
  s.periode = { ...periodeVide(), ...(b.periode && typeof b.periode === 'object' ? b.periode : {}) };
  if (!['continu', 'jours', 'evenement'].includes(s.periode.mode)) s.periode.mode = 'continu';
  if (!Array.isArray(s.periode.dates)) s.periode.dates = [];
  if (!TYPES.includes(s.type)) s.type = typeParDefaut(modele(s.modele));
  s.type_choisi = !!b.type_choisi;
  if (modele(s.modele)?.typeFixe) s.type = modele(s.modele).typeFixe;
  if (b.autorite !== 'etat') s.mesures_plus = { ...plusVide(), ...(b.mesures_plus && typeof b.mesures_plus === 'object' && !Array.isArray(b.mesures_plus) ? b.mesures_plus : {}) };
  if (b.autorite !== 'etat') Object.assign(s, { schemas_joints: normaliserSchemas(b.schemas_joints), schema_guide: typeof b.schema_guide === 'string' ? b.schema_guide.slice(0, MAX_SCHEMA_GUIDE) : '' });
  for (const k of ['voies', 'deviation', 'deviation_retour', 'abroge']) if (!Array.isArray(s[k])) s[k] = [];
  s.autorite = b.autorite === 'etat' ? 'etat' : 'commune';
  s.exploitation = s.autorite === 'etat' ? { ...nouvelleExploitation(modele(s.modele)), ...(b.exploitation && typeof b.exploitation === 'object' ? b.exploitation : {}) } : null;
  const ds = b.deviation_sens && typeof b.deviation_sens === 'object' ? b.deviation_sens : {};
  s.deviation_sens = { deux_sens: ds.deux_sens === true, de: typeof ds.de === 'string' ? ds.de : '', a: typeof ds.a === 'string' ? ds.a : '' };
  return s;
}

// Change de modèle en gardant ce qui reste valable (voies, période, signataire, n°). Le type proposé par le nouveau
// modèle ne s'applique que si l'utilisateur n'a pas lui-même coché ou décoché « temporaire ».
export function changerModele(s, modeleId) {
  const m = modele(modeleId);
  if (!m) return s;
  const t = nouvelleSaisie(modeleId, { numero: s.numero, signataire: s.signataire });
  // De l'État à l'État : la localisation, les intervenants et la diffusion restent ; les séquences du nouveau modèle ne
  // remplacent que des séquences encore vides.
  if (t.autorite === 'etat' && estEtat(s) && s.exploitation) {
    const vide = (s.exploitation.sequences || []).every(q => !(q.mesures || []).some(x => String(x.pr_de || x.pr_a || x.precision || '').trim()));
    t.exploitation = { ...structuredClone(s.exploitation), cadre: t.exploitation.cadre, ...(vide ? { sequences: t.exploitation.sequences } : {}),
      ...((s.exploitation.procedure || []).length ? {} : { procedure: t.exploitation.procedure }),
      modificatif: s.exploitation.modificatif || t.exploitation.modificatif };
  }
  if (t.autorite !== (s.autorite || 'commune')) { t.abroge = []; return { ...t, periode: { ...periodeVideDe(t.autorite === 'etat'), ...(m.periode ? structuredClone(m.periode) : {}) } }; }
  t.voies = s.voies;
  t.portion = s.portion;
  t.emplacement = s.emplacement;
  // on quitte un modèle à type imposé (prorogation, abrogation) : sa période réduite à une fin n'est pas reprise
  const quitte = modele(s.modele)?.typeFixe;
  t.periode = { ...periodeVide(), ...(modele(s.modele)?.finSeule ? {} : s.periode), ...(m.periode ? structuredClone(m.periode) : {}), ...(m.finSeule ? { fin: s.periode?.fin || '' } : {}) };
  t.abroge = s.abroge;
  if (t.autorite === 'commune') Object.assign(t, { tribunal: s.tribunal || '', schemas_joints: normaliserSchemas(s.schemas_joints), schema_guide: s.schema_guide || '' });
  t.type_choisi = !!s.type_choisi && !quitte && !m.typeFixe;
  t.type = t.type_choisi && TYPES.includes(s.type) ? s.type : typeParDefaut(m);
  t.portee = m.portee || (s.portee === 'emplacement' && !m.portee ? 'voie' : s.portee);
  return t;
}

// ---------------------------------------------------------------------------------------------------------------
// Lieu et période en toutes lettres
// ---------------------------------------------------------------------------------------------------------------
export function lieuTexte(s) {
  const noms = (s.voies || []).map(v => avecArticle(v.nom));
  if (!noms.length) return 'sur … (voie à choisir)';
  return `sur ${enumerer(noms)}${precisionLieu(s)}`;
}
// La portion ou l'emplacement, après le nom de la voie.
function precisionLieu(s) {
  if (s.portee === 'portion') {
    const de = String(s.portion?.de || '').trim(), a = String(s.portion?.a || '').trim();
    if (de && a) return `, ${portionTexte(de, a)}`;
    return ', sur la portion figurée au plan annexé';
  }
  if (s.portee === 'emplacement') {
    const r = String(s.emplacement?.repere || '').trim();
    return `, à l'emplacement figuré au plan annexé${r ? ` (${r})` : ''}`;
  }
  return '';
}
// Vide si l'acte se passe d'une voie et qu'aucune n'est choisie.
const lieuDe = s => ((s.voies || []).length || !voieFacultative(s) ? lieuTexte(s) : '');

// Jours précis : dates valides, sans doublon, dans l'ordre.
export const joursPrecis = per => [...new Set((per?.dates || []).filter(dateValide))].sort();
const enJoursPrecis = s => s.type === 'temporaire' && s.periode?.mode === 'jours';

// Bornes effectives d'un arrêté temporaire. En jours précis, le début est le premier jour et la fin le DERNIER ; les
// heures sont celles de la première et de la dernière plage (toute la journée sans plage).
export function bornes(s) {
  const p = s.periode || {};
  if (s.type !== 'temporaire') return { debut: '', fin: '', heure_debut: '', heure_fin: '', dates: null };
  if (modele(s.modele)?.finSeule) return { debut: '', fin: p.fin || '', heure_debut: '', heure_fin: p.heure_fin || '', dates: null, finSeule: true };
  if (p.mode === 'jours') {
    const d = joursPrecis(p), pl = plagesValides(p.plages);
    return { debut: d[0] || '', fin: d[d.length - 1] || '', dates: d,
      heure_debut: pl.length ? pl.map(x => x.de).sort()[0] : '00:00', heure_fin: pl.length ? pl.map(x => x.a).sort()[pl.length - 1] : '23:59' };
  }
  // fin liée à un événement (arrêté de l'État, lot « fond », 22/12/2026) : pas de date de fin
  if (p.mode === 'evenement' && estEtat(s)) return { debut: p.debut || '', fin: '', heure_debut: p.heure_debut || '', heure_fin: '', dates: null, evenement: String(p.fin_evenement || '') };
  // commune (23/12/2026) : « jusqu'à la fin des travaux », avec une date butoir facultative (fin)
  if (p.mode === 'evenement') return { debut: p.debut || '', fin: p.fin || '', heure_debut: p.heure_debut || '', heure_fin: p.fin ? p.heure_fin || '' : '', dates: null, ouverte: finOuverte(s) };
  return { debut: p.debut || '', fin: p.fin || '', heure_debut: p.heure_debut || '', heure_fin: p.heure_fin || '', dates: null };
}
// « jusqu'à la fin des travaux », « jusqu'au retrait des eaux » : ce que l'agent a écrit, sinon d'après le modèle.
function finOuverte(s) {
  const t = String(s.periode?.fin_evenement || '').trim().replace(/^jusqu['’]\s*/i, '').replace(/[.;,]+$/, ''), m = modele(s.modele);
  const fin = t || (m?.chantier ? 'à la fin des travaux' : m?.id === 'manif' ? 'à la fin de la manifestation' : "à la fin de l'événement");
  return `jusqu'${/^(au|aux|à)\s/i.test(fin) ? fin : `à ${fin}`}`;
}
const finTexte = (iso, h, avecJour = true) => `${dateLongue(iso, avecJour)}${heureValide(h) ? ` à ${heureTexte(h)}` : ''}`;
const ouverteTexte = b => `à compter du ${dateLongue(b.debut, true)} à ${heureTexte(b.heure_debut)} et ${b.ouverte}${dateValide(b.fin) ? `, au plus tard le ${finTexte(b.fin, b.heure_fin)}` : ''}`;

// « le samedi 19 décembre 2026 » ; « les 19 et 26 décembre 2026 » ; « le 30 décembre 2026 et les 2 et 3 janvier 2027 »
export function listeDatesTexte(dates) {
  const d = [...new Set((dates || []).filter(dateValide))].sort();
  if (!d.length) return '… (jours à choisir)';
  if (d.length === 1) return `le ${dateLongue(d[0], true)}`;
  const groupes = [];
  for (const x of d) { const g = groupes[groupes.length - 1]; if (g && g.mois === x.slice(0, 7)) g.jours.push(x); else groupes.push({ mois: x.slice(0, 7), jours: [x] }); }
  const jour = iso => (Number(iso.slice(8)) === 1 ? '1er' : String(Number(iso.slice(8))));
  const moisAn = iso => dateLongue(iso).replace(/^(1er|\d+) /, '');
  return enumerer(groupes.map(g => `${g.jours.length > 1 ? 'les' : 'le'} ${enumerer(g.jours.map(jour))} ${moisAn(g.jours[0])}`));
}

// Dates seules : « du lundi 21 décembre 2026 à 8 h au mercredi 23 décembre 2026 à 18 h », ou les jours précis.
export function bornesTexte(s) {
  if (s.type !== 'temporaire') return '';
  const b = bornes(s);
  if (b.dates) return listeDatesTexte(b.dates);
  if (b.evenement !== undefined) return periodeEtatTexte({ ...b, temporaire: true });
  if (b.finSeule) return `jusqu'au ${finTexte(b.fin, b.heure_fin)}`;
  if (b.ouverte) return ouverteTexte(b);
  return `du ${dateLongue(b.debut, true)} à ${heureTexte(b.heure_debut)} au ${dateLongue(b.fin, true)} à ${heureTexte(b.heure_fin)}`;
}
// Jours et heures : « du lundi au vendredi, de 9 h à 12 h » ; en jours précis, les plages seules (« toute la journée »
// sans plage) ; vide si rien ne restreint la période.
export function horairesPeriode(s) {
  const p = s.periode || {};
  if (enJoursPrecis(s)) return plagesTexte(p.plages) || 'toute la journée';
  return (p.jours || []).length || plagesValides(p.plages).length ? horairesTexte(p.jours, p.plages) : '';
}
export function periodeTexte(s) {
  if (s.type !== 'temporaire') return '';
  return [bornesTexte(s), horairesPeriode(s)].filter(Boolean).join(', ');
}
// « pendant la durée de la fête votive » (motif saisi), sinon d'après le modèle (travaux, manifestation) ; vide sinon.
function duree(s, m) {
  const motif = String(s.periode?.motif || '').trim().replace(/[.;]+$/, '');
  if (motif) {
    const de = /^(de |du |des |d['’])/i.test(motif) ? motif : /^le /i.test(motif) ? `du ${motif.slice(3)}` : /^les /i.test(motif) ? `des ${motif.slice(4)}` : `de ${motif}`;
    return `pendant la durée ${de}`;
  }
  if (m?.chantier) return `pendant la durée des travaux ${deTravaux(s.parametres || {})}`;
  if (m?.id === 'manif') return `pendant la durée de la manifestation « ${intituleManif(s.parametres || {})} »`;
  return '';
}
// Contexte passé aux articles et considérants des modèles.
function contexteRedaction(s, m) {
  const temporaire = s.type === 'temporaire';
  const B = bornesTexte(s), H = horairesPeriode(s);
  // « jusqu'à la fin des travaux » dit déjà « pendant la durée des travaux »
  const D = temporaire && !(bornes(s).ouverte && !String(s.periode?.motif || '').trim()) ? duree(s, m) : '';
  return {
    temporaire, bornes: B, horaires: H, duree: D,
    quand: temporaire ? [B, H].filter(Boolean).join(', ') : H,
    pendant: [D, B, H].filter(Boolean).join(', '),
    voies: (s.voies || []).map(v => avecArticle(v.nom)), precision: precisionLieu(s),
    periode: s.periode || {}, portion: s.portee === 'portion' ? s.portion : null, deviation: (s.deviation || []).map(d => d.nom),
    itineraire: (s.deviation || []).map(etapeItineraire), retour: (s.deviation_retour || []).map(etapeItineraire),
    sens: deviationParSens(s) ? { de: String(s.deviation_sens.de || '').trim(), a: String(s.deviation_sens.a || '').trim() } : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Construction de l'arrêté structuré
// ctx : { commune: {insee, nom, departement, tribunal}, aujourdhui, datesAbroges: Map(n° → date) }
// ---------------------------------------------------------------------------------------------------------------
export function visasGeneres(s, ctx = {}) {
  const m = modele(s.modele);
  if (!m) return [];
  if (estEtat(s)) return visasEtat(s);
  const sig = SIGNATAIRES[s.signataire] || SIGNATAIRES.maire;
  const plus = plusDe(s, m).map(x => x.cle), iisrDe = m.visas?.iisr?.(s.parametres || {}) || '';
  const routeDe = typeof m.visas?.route === 'function' ? m.visas.route(s.parametres || {}) : m.visas?.route || [];
  const v = [
    { id: 'cgct', texte: 'Vu le code général des collectivités territoriales, et notamment ses articles L. 2212-1, L. 2212-2, L. 2213-1 et suivants ;' },
    { id: 'route', texte: visaRoute([...routeDe.filter(x => x !== 'vitesse' || !(m.facultatifs?.includes('vitesse') && sansVitesse(s.parametres || {}))),
      ...(plus.includes('vitesse') ? ['vitesse'] : []), ...(plus.includes('stationnement') ? ['stationnement'] : []), ...(m.fourriere || plus.includes('stationnement') ? ['fourriere'] : [])].filter((x, i, l) => l.indexOf(x) === i)) },
    { id: 'signalisation', texte: "Vu l'arrêté interministériel du 24 novembre 1967 modifié relatif à la signalisation des routes et des autoroutes ;" },
    // signalisation temporaire (huitième partie de l'instruction) : chantiers, et tout arrêté temporaire
    m.visas?.iisr8 || s.type === 'temporaire'
      ? { id: 'iisr', texte: "Vu l'instruction interministérielle sur la signalisation routière, et notamment sa huitième partie relative à la signalisation temporaire ;" }
      : { id: 'iisr', texte: `Vu l'instruction interministérielle sur la signalisation routière${iisrDe ? `, et notamment son ${iisrDe}` : ''} ;` },
  ].filter(x => !(m.horsRoute?.(s) && x.id !== 'cgct') && !(m.signalisation === 'aucun' && ['signalisation', 'iisr'].includes(x.id)));
  if (sig.delegation) v.push({ id: 'delegation', texte: visaDelegation(sig) });
  if ((s.voies || []).some(x => x.classement === 'Départementale'))
    v.push({ id: 'avis-rd', texte: `Vu l'avis ${gestionnaireRD(ctx.commune)}, gestionnaire de la route départementale [à recueillir] ;` });
  if (m.visas?.demande === 'travaux') v.push({ id: 'demande', texte: "Vu la demande présentée par l'entreprise chargée des travaux ;" });
  if (viseUnActe(s)) v.push({ id: 'acte-vise', texte: `Vu ${acteVise(s.parametres || {}).replace(/ du (\d)/, ' en date du $1')}${mot(s.parametres?.acte_objet) ? `, portant ${mot(s.parametres.acte_objet).replace(/^portant\s+/i, '')}` : ''} ;` });
  if (m.visas?.demande === 'derogation') v.push({ id: 'demande', texte: 'Vu la demande présentée par le bénéficiaire ;' });
  if (m.visas?.demande === 'manifestation') v.push({ id: 'demande', texte: "Vu la demande présentée par l'organisateur de la manifestation ;" });
  return v;
}

export function considerantsGeneres(s) {
  const m = modele(s.modele);
  if (!m) return [];
  if (estEtat(s)) return considerantsEtat(s);
  const x = contexteRedaction(s, m);
  return m.considerants(s.parametres || {}, lieuDe(s), x.quand, x);
}

// Qui pose la signalisation (23/12/2026) : '' = le choix du modèle (services, entreprise ou organisateur, comme avant).
export const POSEURS = Object.freeze({
  services: 'les services de la commune', entreprise: 'l’entreprise chargée des travaux', demandeur: 'le demandeur', organisateur: 'l’organisateur',
  departement: 'les services du Département', autre: 'autre (à écrire)', aucun: 'pas d’article sur la signalisation',
});
export const poseurSignalisation = s => (Object.hasOwn(POSEURS, s?.signalisation_par || '') ? s.signalisation_par : modele(s?.modele)?.signalisation || 'services');
function articleSignalisation(s, m, temporaire) {
  const choisi = Object.hasOwn(POSEURS, s.signalisation_par || '') && s.signalisation_par !== m.signalisation;
  const qui = choisi ? s.signalisation_par : m.signalisation;
  if (qui === 'aucun') return '';
  if (m.depose) return `La signalisation correspondante est déposée par ${{ services: 'les services techniques de la commune', demandeur: 'le demandeur', departement: 'les services du Département', autre: String(s.signalisation_texte || '').trim() || '…', entreprise: "l'entreprise chargée des travaux", organisateur: "l'organisateur" }[qui]}.`;
  // « l'entreprise chargée des travaux » et « l'organisateur » gardent leur rédaction quand le modèle les propose
  const par = { demandeur: 'le demandeur', departement: 'les services du Département', autre: String(s.signalisation_texte || '').trim() || '…', entreprise: "l'entreprise chargée des travaux", organisateur: "l'organisateur" }[qui];
  // le contrôle des services techniques n'est écrit que pour qui travaille à la demande de la commune ou du demandeur
  const controle = ['departement', 'autre'].includes(qui) ? '' : ', sous le contrôle des services techniques de la commune';
  if (choisi && par) return temporaire
    ? `La signalisation temporaire correspondante est mise en place, entretenue et déposée par ${par}, conformément à l'instruction interministérielle sur la signalisation routière (huitième partie)${controle}.`
    : `La signalisation réglementaire correspondante est mise en place par ${par}${controle}.`;
  return {
    services: temporaire
      ? 'La signalisation temporaire correspondante est mise en place, entretenue et déposée par les services techniques de la commune.'
      : 'La signalisation réglementaire correspondante est mise en place par les services techniques de la commune.',
    entreprise: "La signalisation temporaire est mise en place, entretenue et déposée par l'entreprise chargée des travaux, conformément à l'instruction interministérielle sur la signalisation routière (huitième partie), sous le contrôle des services techniques de la commune.",
    organisateur: "La signalisation et les barrières sont mises en place par les services techniques de la commune, en lien avec l'organisateur de la manifestation.",
  }[qui];
}

export function construireArrete(s, ctx = {}) {
  const m = modele(s.modele);
  if (!m) return null;
  const p = s.parametres || {};
  const temporaire = s.type === 'temporaire';
  if (estEtat(s)) return construireArreteEtat(s, m, ctx);
  const L = lieuDe(s), x = contexteRedaction(s, m), P = periodeTexte(s), plus = plusDe(s, m);
  const sig = SIGNATAIRES[s.signataire] || SIGNATAIRES.maire;
  const visas = visasGeneres(s, ctx).filter(v => !(s.visas?.retires || []).includes(v.id)).map(v => v.texte)
    .concat((s.visas?.libres || []).map(t => String(t).trim()).filter(Boolean));
  const genere = considerantsGeneres(s);
  const considerants = genere.map((c, i) => ((s.considerants?.retires || []).includes(i) ? null : (s.considerants?.modifies?.[i] ?? c)))
    .filter(Boolean).concat((s.considerants?.ajoutes || []).map(t => String(t).trim()).filter(Boolean));

  // Dispositif
  const articles = [];
  const ajouter = texte => articles.push({ numero: articles.length + 1, texte });
  const disp = m.articles(p, L, x.quand, x);
  if (m.id === 'manif') ajouter(disp.join('\n'));  // une seule énumération
  else disp.forEach(ajouter);
  if (plus.length) ajouter(articlePlus(plus, x));
  if (String(s.article_libre || '').trim()) ajouter(String(s.article_libre).trim());
  // schémas joints ou cité : une phrase de plus à cet article, ou un article à elle seule s'il n'y en a pas
  const joints = schemasJoints(s), sign = [articleSignalisation(s, m, temporaire), phraseSchemas(s)].filter(Boolean).join(' ');
  if (sign) ajouter(sign);
  const fourriere = m.fourriere || plus.some(y => y.cle === 'stationnement');
  if (!m.sansInfractions) ajouter(`Les infractions au présent arrêté sont constatées et poursuivies conformément aux lois et règlements en vigueur.${fourriere ? ' Les véhicules en infraction pourront être mis en fourrière (code de la route, articles L. 325-1 et suivants).' : ''}`);
  const autresAbroges = (s.abroge || []).map(t => String(t).trim()).filter(Boolean);
  // arrêté entier abrogé par le dispositif lui-même : compté parmi les abrogés, sans second article
  const vise = m.abrogeVise && !mot(p.acte_partie) ? numeroVise(p) : '';
  const abroge = [...new Set([...(vise ? [vise] : []), ...autresAbroges])], aEcrire = abroge.filter(n => n !== vise);
  if (aEcrire.length) {
    const d = n => (ctx.datesAbroges?.get(n) ? ` du ${dateLongue(ctx.datesAbroges.get(n))}` : '');
    ajouter(aEcrire.length === 1 ? `L'arrêté n° ${aEcrire[0]}${d(aEcrire[0])} est abrogé.` : `Les arrêtés ${enumerer(aEcrire.map(n => `n° ${n}${d(n)}`))} sont abrogés.`);
  }
  // Article de durée : « à compter du … jusqu'au … » (ou les jours précis), « pendant la durée de … » ; permanent : prise d'effet.
  const b = bornes(s);
  const quandDuree = b.dates ? listeDatesTexte(b.dates) : b.ouverte ? ouverteTexte(b)
    : `à compter du ${dateLongue(b.debut, true)} à ${heureTexte(b.heure_debut)} jusqu'au ${dateLongue(b.fin, true)} à ${heureTexte(b.heure_fin)}`;
  // Acte sans panneau posé (arrêté visé, dérogation, suppression, espace hors voirie) : ni opposabilité par la signalisation, ni retour au droit antérieur.
  const effet = `Le présent arrêté prend effet ${!temporaire && s.periode?.effet === 'date' && dateValide(s.periode?.date_effet) ? `le ${dateLongue(s.periode.date_effet)}, après sa publication` : 'dès sa publication'} sous forme électronique sur le site internet de la commune.`;
  if (m.sansPose || m.horsRoute?.(s)) ajouter(temporaire && !m.finSeule
    ? `Les dispositions du présent arrêté s'appliquent ${quandDuree}${virgP(x.horaires)}${virgP(x.duree)}. Le présent arrêté est publié sous forme électronique sur le site internet de la commune.`
    : effet);
  else ajouter(temporaire
    ? `Les dispositions du présent arrêté s'appliquent ${quandDuree}${virgP(x.horaires)}${virgP(x.duree)}. Elles sont opposables aux usagers dès la mise en place de la signalisation correspondante (code de la route, article R. 411-25) ; à leur terme, la réglementation antérieure s'applique de nouveau. Le présent arrêté est publié sous forme électronique sur le site internet de la commune.`
    : `${effet} Ses dispositions sont opposables aux usagers dès la mise en place de la signalisation correspondante (code de la route, article R. 411-25).`);
  ajouter(`Le présent arrêté peut faire l'objet d'un recours contentieux devant le ${tribunalDe(s, ctx.commune)} dans un délai de deux mois à compter de sa publication. Le tribunal peut être saisi par l'application « Télérecours citoyens » (www.telerecours.fr).`);
  ajouter("Le directeur général des services de la commune, le responsable de la police municipale et les services de police et de gendarmerie territorialement compétents sont chargés, chacun en ce qui le concerne, de l'exécution du présent arrêté.");

  const voies = (s.voies || []).map(v => ({ cle: v.cle, nom: joliNom(v.nom), classement: v.classement || null, urbain: v.urbain ?? null, origine: v.origine || null }));
  const debut = temporaire ? (b.debut || null) : (s.periode?.effet === 'date' ? s.periode?.date_effet || null : ctx.aujourdhui || null);
  const liste = m.id === 'stat-reserve' ? listeDe(p) : null;
  const lieux = liste?.lignes.length ? 'liste annexée' : enumerer(voies.map(v => v.nom)) || (voieFacultative(s) ? '' : '…');
  const intitule = `${m.intitule ? m.intitule(p) : `Arrêté ${temporaire ? 'temporaire' : 'permanent'} portant ${m.objet(p)}`}${lieux ? ` — ${lieux}` : ''}`;
  return {
    numero: String(s.numero || '').trim(),
    commune: ctx.commune ? { insee: ctx.commune.insee, nom: ctx.commune.nom, departement: ctx.commune.departement } : null,
    type: temporaire ? 'temporaire' : 'permanent', nature: m.nature, modele: { id: m.id, libelle: m.libelle },
    intitule: intitule.length > 255 ? `${intitule.slice(0, 252)}…` : intitule,
    mesures: [...new Set([...m.mesures(p), ...plus.map(y => y.mesure).filter(Boolean)])],
    valeurs: { ...m.valeurs(p), ...(plus.some(y => y.cle === 'vitesse') ? { vitesse_kmh: [Number(s.mesures_plus.vitesse)] } : {}) }, parametres: structuredClone(p),
    voies, portee: s.portee || 'voie',
    troncons: s.portee === 'portion' && s.portion?.de && s.portion?.a ? [`de ${joliNom(s.portion.de)} à ${joliNom(s.portion.a)}`] : [],
    portion: s.portee === 'portion' && s.portion?.de && s.portion?.a ? { de: joliNom(s.portion.de), a: joliNom(s.portion.a) } : null,
    deviation: (s.deviation || []).map(d => ({ cle: d.cle, nom: joliNom(d.nom), ...(etapeItineraire(d).de ? { entre: { de: etapeItineraire(d).de, a: etapeItineraire(d).a } } : {}) })),
    ...(deviationParSens(s) ? {
      deviation_retour: (s.deviation_retour || []).map(d => ({ cle: d.cle, nom: joliNom(d.nom), ...(etapeItineraire(d).de ? { entre: { de: etapeItineraire(d).de, a: etapeItineraire(d).a } } : {}) })),
      deviation_sens: { de: x.sens.de, a: x.sens.a },
    } : {}),
    periode: { ...structuredClone(s.periode || {}), ...(temporaire ? { debut: b.debut, fin: b.fin, dates: b.dates || [] } : {}) },
    debut, fin: temporaire ? (b.fin || null) : null, jours_precis: b.dates || null,
    lieu: L, periode_texte: P, duree_texte: x.duree,
    visas, considerants, articles,
    signataire: { fonction: sig.fonction, formule: sig.formule, delegation: !!sig.delegation },
    abroge,
    ...(liste?.lignes.length ? { annexe_liste: { titre: 'Annexe : liste des emplacements réservés', colonnes: ['Voie', 'Repère', 'Nombre'], lignes: liste.lignes.map(l => [l.voie, l.repere, String(l.nombre)]), total: liste.total } } : {}),
    ...(joints.length ? { schemas_joints: joints, options_schemas: optionsSchemas(s) } : {}),
    // ni voie ni point : pas de plan de situation à annexer
    ...(!voies.length && voieFacultative(s) && !s.emplacement?.point ? { sans_plan: true } : {}),
    date_signature: ctx.aujourdhui || null,
  };
}

// Arrêté de l'État sur une route à PR (js/exploitation.mjs) : même forme d'arrêté structuré que pour la commune, plus
// autorite, entete (service, autorité, lieu de signature, proposition, schémas) ; articles titrés (intitule).
function construireArreteEtat(s, m, ctx) {
  const temporaire = s.type === 'temporaire', ex = s.exploitation || {}, joints = schemasRouteJoints(ex);
  const sig = signataireEtat(s);
  const b = bornes(s);
  // visas dans l'ordre choisi (lot « fond ») : liste de l'utilisateur, sinon ordre du modèle ; visas ajoutés ensuite
  const visas = visasOrdonnes(visasGeneres(s, ctx), ex.visas_liste, s.visas?.retires || []).map(v => v.texte)
    .concat((s.visas?.libres || []).map(t => String(t).trim()).filter(Boolean));
  const genere = considerantsGeneres(s);
  const considerants = genere.map((c, i) => ((s.considerants?.retires || []).includes(i) ? null : (s.considerants?.modifies?.[i] ?? c)))
    .filter(Boolean).concat((s.considerants?.ajoutes || []).map(t => String(t).trim()).filter(Boolean));
  const abroge = (s.abroge || []).map(t => String(t).trim()).filter(Boolean);
  const H = horairesPeriode(s);
  const effet = !temporaire && s.periode?.effet === 'date' && dateValide(s.periode?.date_effet) ? s.periode.date_effet : '';
  const A = articlesEtat(s, { temporaire, debut: b.debut, fin: b.fin, heure_debut: b.heure_debut, heure_fin: b.heure_fin, abroge, horaires: b.dates ? '' : H,
    ...(b.evenement !== undefined ? { evenement: b.evenement } : {}), effet, heure_effet: effet ? s.periode?.heure_effet || '' : '' });
  // images jointes (lot « fond ») : après l'article choisi (par son intitulé proposé), sinon en annexe ; numérotées
  const images = (ex.annexes || []).filter(annexeValide);
  const cles = new Set(A.map(x => x.cle));
  const figure = (x, n) => ({ n, legende: String(x.legende || '').trim() || String(x.nom || '').trim() || 'Image jointe', src: x.donnees, type: typeAnnexe(x), largeur: x.largeur, hauteur: x.hauteur });
  let n = 0;
  const placees = new Map();
  for (const x of A) placees.set(x.cle, images.filter(y => y.place !== 'annexe' && y.place === x.cle).map(y => figure(y, ++n)));
  const enAnnexe = images.filter(y => y.place === 'annexe' || !cles.has(y.place)).map(y => figure(y, ++n));
  const articles = A.map((x, i) => ({ numero: i + 1, intitule: x.intitule, texte: x.texte, ...(x.blocs ? { blocs: x.blocs } : {}),
    ...(placees.get(x.cle)?.length ? { figures: placees.get(x.cle) } : {}) }));
  const intitule = intituleEtat(s, b);
  const debut = temporaire ? (b.debut || null) : (s.periode?.effet === 'date' ? s.periode?.date_effet || null : ctx.aujourdhui || null);
  return {
    numero: String(s.numero || '').trim(), autorite: 'etat',
    commune: null,
    entete: { service: String(ex.service || '').trim(), autorite: String(ex.prefet || '').trim(), fait_a: String(ex.fait_a || '').trim(),
      proposition: String(ex.proposition || '').trim(), schemas: String(ex.schemas || '').trim(), schemas_joints: joints },
    // ce que chaque dessin prend à l'acte : ses limites de vitesse, son interdiction de dépasser
    ...(joints.length ? { options_schemas: Object.fromEntries(joints.map(id => [id, optionsSchemaRoute(id, ex)])) } : {}),
    ...(enAnnexe.length ? { images_annexe: enAnnexe } : {}),
    type: temporaire ? 'temporaire' : 'permanent', nature: m.nature, modele: { id: m.id, libelle: m.libelle },
    intitule: intitule.length > 600 ? `${intitule.slice(0, 597)}…` : intitule,
    mesures: mesuresDeLArrete(ex), valeurs: {}, parametres: {},
    voies: [], portee: 'voie', troncons: [], portion: null, deviation: [],
    periode: { ...structuredClone(s.periode || {}), ...(temporaire ? { debut: b.debut, fin: b.fin, dates: b.dates || [] } : {}) },
    debut, fin: temporaire ? (b.fin || null) : null, jours_precis: b.dates || null,
    lieu: lieuEtat(ex), periode_texte: periodeTexte(s), duree_texte: '',
    visas, considerants, articles,
    cles_articles: A.map(x => x.cle),  // intitulés proposés (place des images jointes, intitulés personnalisés)
    signataire: { fonction: sig.fonction, formule: sig.formule, delegation: !!sig.delegation },
    abroge,
    date_signature: ctx.aujourdhui || null,
  };
}

// Toutes les chaînes rédigées de l'acte (pour les gardes et les essais).
export function textesDeLActe(a) {
  if (!a) return [];
  return [a.intitule, a.lieu, a.periode_texte, ...a.visas, ...a.considerants, ...a.articles.flatMap(x => [x.intitule, x.texte, ...(x.figures || []).map(f => f.legende)]),
    ...(a.images_annexe || []).map(f => f.legende), ...(a.annexe_liste?.lignes.flat() || []), a.signataire.fonction, a.signataire.formule,
    ...(a.entete ? Object.values(a.entete) : [])].filter(Boolean);
}
