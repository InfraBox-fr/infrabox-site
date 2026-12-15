// Maquette « Rédiger et publier un arrêté de voirie » : natures, modèles, et construction de l'acte.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais (outils/essais-publication-arretes.mjs) l'emploient tels quels.
//
// Une SAISIE (l'état du parcours, voir nouvelleSaisie) devient un ARRÊTÉ structuré (construireArrete) : intitulé,
// mesures dans le vocabulaire du module des arrêtés (js/regles.mjs), voies, période, visas, considérants, articles,
// signataire (fonction seulement). Le texte est une PROPOSITION de maquette, sans valeur juridique : les visas et les
// considérants sont préremplis d'après le modèle et doivent être relus par le service compétent.
//
// Règles de rédaction : jamais de nom de personne (demandeur, entreprise, signataire), jamais de n° de maison (un lieu
// se désigne par la voie, une voie croisée ou un repère sans numéro) ; formulations prudentes.

export const NATURES = [
  { id: 'stationnement', libelle: 'Stationnement', description: 'Interdire, limiter la durée, réserver un emplacement.' },
  { id: 'circulation', libelle: 'Circulation et sens', description: 'Sens unique, retour au double sens, circulation interdite.' },
  { id: 'vitesse', libelle: 'Vitesse', description: 'Limiter la vitesse sur une voie ou une portion.' },
  { id: 'poids-gabarit', libelle: 'Poids et gabarit', description: 'Tonnage, hauteur ou largeur des véhicules.' },
  { id: 'travaux', libelle: 'Travaux', description: 'Arrêtés temporaires de chantier : alternat, route barrée, stationnement.' },
  { id: 'manifestation', libelle: 'Manifestation', description: 'Fête, marché, course : fermeture et stationnement.' },
];

// Exceptions (« sauf … ») et leur équivalent dans le modèle de DiaLog (vehicleSet.exemptedTypes, OpenAPI lue le 15/12/2026).
export const EXCEPTIONS = {
  secours: { libelle: "les véhicules de secours et d'incendie", dialog: 'emergencyServices' },
  police: { libelle: "les véhicules des forces de l'ordre", dialog: 'police' },
  services: { libelle: 'les véhicules des services techniques et de chantier', dialog: 'roadMaintenanceOrConstruction' },
  riverains: { libelle: 'les riverains', dialog: 'localResident' },
  desserte: { libelle: 'la desserte locale', dialog: 'desserteLocale' },
  livraisons: { libelle: 'les véhicules de livraison', dialog: 'cityLogistics' },
  transports: { libelle: 'les véhicules de transport en commun', dialog: 'other', autre: 'transports en commun' },
  cycles: { libelle: 'les cycles', dialog: 'bicycle' },
};

export const SIGNATAIRES = {
  maire: { fonction: 'Le Maire', formule: '', delegation: null },
  'adjoint-voirie': { fonction: "L'adjoint(e) au Maire délégué(e) à la voirie", formule: 'Pour le Maire et par délégation,', delegation: "à l'adjoint(e) délégué(e) à la voirie" },
  'adjoint-securite': { fonction: "L'adjoint(e) au Maire délégué(e) à la sécurité publique", formule: 'Pour le Maire et par délégation,', delegation: "à l'adjoint(e) délégué(e) à la sécurité publique" },
  'conseiller-travaux': { fonction: 'Le (la) conseiller(ère) municipal(e) délégué(e) aux travaux', formule: 'Pour le Maire et par délégation,', delegation: 'au (à la) conseiller(ère) municipal(e) délégué(e) aux travaux' },
};

export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const JOURS_DIALOG = { lundi: 'monday', mardi: 'tuesday', mercredi: 'wednesday', jeudi: 'thursday', vendredi: 'friday', samedi: 'saturday', dimanche: 'sunday' };
export const VITESSES = [20, 30, 40, 50, 70];

// ---------------------------------------------------------------------------------------------------------------
// Petits outils de texte
// ---------------------------------------------------------------------------------------------------------------
const ABREV_NOM = { R: 'Rue', AV: 'Avenue', AVE: 'Avenue', BD: 'Boulevard', BLD: 'Boulevard', CHE: 'Chemin', CH: 'Chemin', RPT: 'Rond-point',
  IMP: 'Impasse', PL: 'Place', RTE: 'Route', ALL: 'Allée', TRA: 'Traverse', TRAV: 'Traverse', RES: 'Résidence', LOT: 'Lotissement', CRS: 'Cours',
  QUA: 'Quai', MTE: 'Montée', SQ: 'Square', FG: 'Faubourg', PAS: 'Passage', VC: 'Voie communale' };
const PETITS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'sur', 'sous', 'aux', 'au']);
// « R PAUL ARENE » → « Rue Paul Arene » ; un nom déjà en casse mixte est gardé tel quel.
export function joliNom(nom) {
  const s = String(nom || '').trim().replace(/\s+/g, ' ');
  if (!s || s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
  return s.split(' ').map((m, i) => {
    if (i === 0 && ABREV_NOM[m]) return ABREV_NOM[m];
    if (/^(RD|RN|VC|D|N)\d/.test(m) || /^\d/.test(m)) return m;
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
    if (VOYELLE.test(p)) return `l'${corps}`;
    return `${FEMININS.has(p) ? 'la' : 'le'} ${corps}`;
  }
  return `« ${n} »`;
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
    ...extras.filter(x => x !== 'fourriere').flatMap(x => ROUTE_EN_PLUS[x] || [])];
  return `Vu le code de la route, et notamment ses articles ${enumerer(arts)} ;`;
}

// ---------------------------------------------------------------------------------------------------------------
// Les modèles. Chaque modèle donne : types possibles, paramètres (champs de l'étape « Mesures ») et leurs valeurs par
// défaut, mesures et valeurs dans le vocabulaire de regles.mjs, objet (« portant … »), articles du dispositif,
// considérants, compléments de visas, et qui pose la signalisation.
// Arguments des fonctions : p = paramètres, L = lieu (« sur la rue … »), P = période (« du … au … », vide si permanent).
// ---------------------------------------------------------------------------------------------------------------
const sauf = ex => (ex && ex.length ? `, sauf pour ${enumerer(ex.filter(e => EXCEPTIONS[e]).map(e => EXCEPTIONS[e].libelle))}` : '');
const virgP = P => (P ? `, ${P}` : '');
const motifTravaux = p => (String(p.motif_travaux || '').trim() || 'voirie');
const COTES = { deux: 'des deux côtés de la chaussée', pair: 'du côté des numéros pairs', impair: 'du côté des numéros impairs' };
const USAGES = {
  livraison: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} à l'arrêt des véhicules effectuant des opérations de livraison`, objet: 'réservation d\'un emplacement de livraison' },
  pmr: { article: n => `${n > 1 ? `${n} emplacements de stationnement sont réservés` : 'Un emplacement de stationnement est réservé'} aux véhicules portant la carte « mobilité inclusion » mention « stationnement pour personnes handicapées » ou la carte de stationnement pour personnes handicapées`, objet: 'réservation d\'un emplacement de stationnement pour personnes handicapées' },
  recharge: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} au stationnement des véhicules électriques pendant leur recharge`, objet: 'réservation d\'un emplacement de recharge de véhicules électriques' },
  taxi: { article: n => `${n > 1 ? `${n} emplacements sont réservés` : 'Un emplacement est réservé'} au stationnement des taxis en attente de clientèle`, objet: 'réservation d\'un emplacement pour les taxis' },
};
const REGULATIONS = { feux: 'par feux tricolores de chantier', piquets: 'par piquets K10 manœuvrés par le personnel du chantier', priorite: 'par panneaux de priorité B15 et C18' };

export const MODELES = [
  {
    id: 'stat-interdit', nature: 'stationnement', libelle: 'Interdiction de stationner', description: 'Stationnement interdit sur une voie ou une portion, de façon permanente.',
    types: ['permanent'], parametres: ['cotes'], defauts: { cotes: 'deux' },
    mesures: () => ['interdiction de stationner'], valeurs: () => ({}),
    objet: () => 'interdiction de stationner',
    articles: (p, L) => [`Le stationnement de tous les véhicules est interdit ${COTES[p.cotes] || COTES.deux}, ${L}.`],
    considerants: (p, L) => [`Considérant que le stationnement des véhicules ${L} gêne la circulation, le croisement des véhicules et la visibilité, et qu'il convient de l'y interdire pour la sécurité des usagers ;`],
    visas: { route: ['stationnement', 'fourriere'] }, signalisation: 'services', fourriere: true,
  },
  {
    id: 'stat-duree', nature: 'stationnement', libelle: 'Stationnement à durée limitée (zone bleue)', description: 'Durée limitée, contrôlée par disque, certains jours et à certaines heures.',
    types: ['permanent'], parametres: ['duree_min'], defauts: { duree_min: 90 },
    // jours et plages horaires : ceux de la période (étape « Quand ? »), préremplis
    periode: { jours: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], plages: [{ de: '09:00', a: '12:00' }, { de: '14:00', a: '19:00' }] }, horairesDansArticle: true,
    mesures: () => ['stationnement réglementé'], valeurs: () => ({}),
    objet: p => `limitation de la durée du stationnement à ${dureeTexte(p.duree_min)}`,
    articles: (p, L, P, ctx) => [`Le stationnement est limité à ${dureeTexte(p.duree_min)} ${L}, ${horairesTexte(ctx.periode?.jours, ctx.periode?.plages)}, jours fériés exceptés. Les usagers apposent de façon visible, à l'avant du véhicule, le disque de contrôle de la durée du stationnement conforme au modèle réglementaire.`],
    considerants: (p, L) => [`Considérant qu'il convient de favoriser la rotation du stationnement ${L}, à proximité des commerces et des services, en y limitant la durée du stationnement ;`],
    visas: { route: ['stationnement'] }, signalisation: 'services',
  },
  {
    id: 'stat-reserve', nature: 'stationnement', libelle: 'Emplacement réservé', description: 'Livraisons, personnes handicapées, recharge électrique, taxis : un emplacement précis, sans n° de maison.',
    types: ['permanent'], parametres: ['usage', 'places'], defauts: { usage: 'livraison', places: 1 }, portee: 'emplacement',
    mesures: () => ['stationnement réglementé'], valeurs: () => ({}),
    objet: p => (USAGES[p.usage] || USAGES.livraison).objet,
    articles: (p, L) => [`${(USAGES[p.usage] || USAGES.livraison).article(Number(p.places) || 1)}, ${L}. L'arrêt et le stationnement de tout autre véhicule y sont interdits.`],
    considerants: (p, L) => [p.usage === 'pmr'
      ? `Considérant qu'il convient de réserver un emplacement de stationnement accessible aux personnes handicapées ${L} ;`
      : `Considérant qu'il convient de réserver un emplacement adapté à cet usage ${L}, afin de limiter l'arrêt sur la chaussée ;`],
    visas: { route: ['stationnement', 'fourriere'] }, signalisation: 'services', fourriere: true,
  },
  {
    id: 'circ-sens-unique', nature: 'circulation', libelle: 'Mise en sens unique', description: 'La circulation n’est plus permise que dans un sens, de A vers B (repères sur la carte et le plan).',
    types: ['permanent'], parametres: ['sens', 'cycles'], defauts: { sens: 'A_TO_B', cycles: true },
    mesures: () => ['sens unique / sens interdit'], valeurs: () => ({ sens: ['unique'] }),
    objet: () => 'mise en sens unique de la circulation',
    articles: (p, L, P, ctx) => [`La circulation est instituée en sens unique ${L}, ${sensTexte(p.sens, ctx)}.${p.cycles ? ' Les cycles sont autorisés à circuler dans les deux sens.' : ''}`],
    considerants: (p, L) => [`Considérant que la largeur de la chaussée ${L} ne permet pas le croisement des véhicules dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'circ-double-sens', nature: 'circulation', libelle: 'Retour au double sens', description: 'La circulation redevient permise dans les deux sens.',
    types: ['permanent'], parametres: [], defauts: {},
    mesures: () => ['sens unique / sens interdit'], valeurs: () => ({ sens: ['double'] }),
    objet: () => 'rétablissement de la circulation à double sens',
    articles: (p, L) => [`La circulation est rétablie à double sens ${L}.`],
    considerants: (p, L) => [`Considérant que l'aménagement ${L} permet désormais le croisement des véhicules dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'circ-interdite', nature: 'circulation', libelle: 'Circulation interdite', description: 'Voie fermée à tous les véhicules, sauf exceptions ; permanente ou temporaire.',
    types: ['permanent', 'temporaire'], parametres: ['exceptions'], defauts: { exceptions: ['secours', 'services', 'riverains'] },
    mesures: () => ['circulation interdite / fermeture'], valeurs: () => ({}),
    objet: () => 'interdiction de la circulation',
    articles: (p, L, P) => [`La circulation de tous les véhicules est interdite ${L}${virgP(P)}${sauf(p.exceptions)}.`],
    considerants: (p, L, P) => [P
      ? `Considérant qu'il est nécessaire, pour la sécurité des usagers, d'interdire temporairement la circulation ${L} ;`
      : `Considérant que, ${L}, la configuration de la voie ne permet pas d'y maintenir la circulation générale dans de bonnes conditions de sécurité ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'vitesse', nature: 'vitesse', libelle: 'Limitation de vitesse', description: 'Vitesse maximale sur une voie ou une portion (20, 30, 40, 50 ou 70 km/h).',
    types: ['permanent'], parametres: ['vitesse'], defauts: { vitesse: 30 },
    mesures: () => ['limitation de vitesse'], valeurs: p => ({ vitesse_kmh: [Number(p.vitesse)] }),
    objet: p => `limitation de la vitesse à ${Number(p.vitesse)} km/h`,
    articles: (p, L) => [`La vitesse des véhicules est limitée à ${Number(p.vitesse)} km/h ${L}.`],
    considerants: (p, L) => [Number(p.vitesse) > 50
      ? `Considérant que, ${L}, la voie présente des accès riverains et des traversées de piétons et de cyclistes en nombre limité, et qu'elle est protégée de ses abords ;`
      : `Considérant que, ${L}, la configuration de la voie et la présence de piétons et de cyclistes justifient, pour la sécurité des usagers, une limitation de la vitesse à ${Number(p.vitesse)} km/h ;`],
    visas: { route: ['vitesse'] }, signalisation: 'services',
  },
  {
    id: 'poids', nature: 'poids-gabarit', libelle: 'Interdiction au-delà d’un tonnage', description: 'Véhicules dont le poids total autorisé en charge dépasse un seuil.',
    types: ['permanent'], parametres: ['tonnage', 'exceptions'], defauts: { tonnage: 3.5, exceptions: ['desserte', 'secours', 'services'] },
    mesures: () => ['poids lourds / tonnage'], valeurs: p => ({ tonnage_t: [Number(p.tonnage)] }),
    objet: p => `interdiction de la circulation des véhicules de plus de ${nombreFr(p.tonnage)} tonnes`,
    articles: (p, L) => [`La circulation des véhicules dont le poids total autorisé en charge excède ${nombreFr(p.tonnage)} tonnes est interdite ${L}${sauf(p.exceptions)}.`],
    considerants: (p, L) => [`Considérant que, ${L}, la structure de la chaussée et la configuration de la voie ne permettent pas la circulation des véhicules dont le poids total autorisé en charge excède ${nombreFr(p.tonnage)} tonnes sans risque pour la sécurité des usagers et la conservation de la voie ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'gabarit', nature: 'poids-gabarit', libelle: 'Hauteur ou largeur limitée', description: 'Véhicules dont la hauteur ou la largeur, chargement compris, dépasse un seuil.',
    types: ['permanent'], parametres: ['gabarit_type', 'gabarit'], defauts: { gabarit_type: 'hauteur', gabarit: 3.5 },
    mesures: () => ['rétrécissement / restriction'], valeurs: () => ({}),
    objet: p => `interdiction de la circulation des véhicules de plus de ${nombreFr(p.gabarit)} m de ${p.gabarit_type === 'largeur' ? 'largeur' : 'hauteur'}`,
    articles: (p, L) => [`La circulation des véhicules dont la ${p.gabarit_type === 'largeur' ? 'largeur' : 'hauteur'}, chargement compris, excède ${nombreFr(p.gabarit)} m est interdite ${L}.`],
    considerants: (p, L) => [`Considérant que, ${L}, ${p.gabarit_type === 'largeur' ? 'la largeur de la chaussée' : 'la hauteur libre sous ouvrage'} ne permet pas le passage des véhicules de plus de ${nombreFr(p.gabarit)} m de ${p.gabarit_type === 'largeur' ? 'largeur' : 'hauteur'} ;`],
    visas: { route: [] }, signalisation: 'services',
  },
  {
    id: 'trav-alternee', nature: 'travaux', libelle: 'Travaux : circulation alternée', description: 'Alternat par feux ou piquets, vitesse réduite et stationnement interdit au droit du chantier.',
    types: ['temporaire'], parametres: ['motif_travaux', 'regulation', 'vitesse', 'stationnement'], defauts: { motif_travaux: 'réfection de la chaussée', regulation: 'feux', vitesse: 30, stationnement: true },
    mesures: p => ['circulation alternée', 'limitation de vitesse', ...(p.stationnement ? ['interdiction de stationner'] : [])],
    valeurs: p => ({ vitesse_kmh: [Number(p.vitesse)] }),
    objet: p => `réglementation de la circulation pendant des travaux de ${motifTravaux(p)}`,
    articles: (p, L, P) => [
      `Pendant les travaux de ${motifTravaux(p)}, ${P}, la circulation est alternée ${L}, ${REGULATIONS[p.regulation] || REGULATIONS.feux}.`,
      `Pendant la même période, la vitesse est limitée à ${Number(p.vitesse)} km/h aux abords du chantier${p.stationnement ? ' et le stationnement est interdit au droit du chantier' : ''}.`],
    considerants: (p, L, P) => [`Considérant que des travaux de ${motifTravaux(p)} doivent être réalisés ${L}, ${P} ;`,
      "Considérant qu'il y a lieu, pour la sécurité des usagers et du personnel du chantier, de réglementer la circulation et le stationnement pendant la durée des travaux ;"],
    visas: { route: ['vitesse', 'stationnement'], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise',
  },
  {
    id: 'trav-barree', nature: 'travaux', libelle: 'Travaux : route barrée et déviation', description: 'Voie fermée pendant le chantier, déviation par d’autres voies choisies sur la carte.',
    types: ['temporaire'], parametres: ['motif_travaux', 'exceptions', 'deviation'], defauts: { motif_travaux: 'réseaux', exceptions: ['secours', 'riverains', 'services'] },
    mesures: () => ['circulation interdite / fermeture', 'déviation'], valeurs: () => ({}),
    objet: p => `fermeture de la circulation pendant des travaux de ${motifTravaux(p)}`,
    articles: (p, L, P, ctx) => [
      `Pendant les travaux de ${motifTravaux(p)}, ${P}, la circulation de tous les véhicules est interdite ${L}${sauf(p.exceptions)}.`,
      ctx.deviation && ctx.deviation.length
        ? `Une déviation est mise en place par ${enumerer(ctx.deviation.map(avecArticle))}, conformément au plan annexé.`
        : 'Une déviation est mise en place conformément au plan annexé.'],
    considerants: (p, L, P) => [`Considérant que des travaux de ${motifTravaux(p)} doivent être réalisés ${L}, ${P}, et qu'ils ne permettent pas le maintien de la circulation ;`,
      "Considérant qu'il y a lieu, pour la sécurité des usagers et du personnel du chantier, d'interdire la circulation et d'organiser une déviation ;"],
    visas: { route: [], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise',
  },
  {
    id: 'trav-stationnement', nature: 'travaux', libelle: 'Travaux : stationnement interdit', description: 'Stationnement interdit au droit d’un chantier ou d’une intervention, pour une période.',
    types: ['temporaire'], parametres: ['motif_travaux'], defauts: { motif_travaux: 'élagage' },
    mesures: () => ['interdiction de stationner'], valeurs: () => ({}),
    objet: p => `interdiction de stationner pendant des travaux de ${motifTravaux(p)}`,
    articles: (p, L, P) => [`Pendant les travaux de ${motifTravaux(p)}, ${P}, le stationnement de tous les véhicules est interdit ${L}, au droit du chantier.`],
    considerants: (p, L, P) => [`Considérant que des travaux de ${motifTravaux(p)} doivent être réalisés ${L}, ${P}, et qu'ils nécessitent de libérer la chaussée de tout stationnement ;`],
    visas: { route: ['stationnement', 'fourriere'], iisr8: true, demande: 'travaux' }, signalisation: 'entreprise', fourriere: true,
  },
  {
    id: 'manif', nature: 'manifestation', libelle: 'Manifestation : fermeture et stationnement', description: 'Fête, marché, course : voie fermée et stationnement interdit pendant l’événement.',
    types: ['temporaire'], parametres: ['intitule', 'fermeture', 'stationnement', 'exceptions'], defauts: { intitule: 'fête de quartier', fermeture: true, stationnement: true, exceptions: ['secours', 'police'] },
    mesures: p => [...(p.fermeture !== false ? ['circulation interdite / fermeture'] : []), ...(p.stationnement !== false ? ['interdiction de stationner'] : [])],
    valeurs: () => ({}),
    objet: p => `réglementation de la circulation et du stationnement à l'occasion de la manifestation « ${String(p.intitule || '').trim() || 'manifestation'} »`,
    articles: (p, L, P) => [
      `À l'occasion de la manifestation « ${String(p.intitule || '').trim() || 'manifestation'} », ${P} :`,
      ...(p.fermeture !== false ? [`la circulation de tous les véhicules est interdite ${L}${sauf(p.exceptions)} ;`] : []),
      ...(p.stationnement !== false ? [`le stationnement de tous les véhicules est interdit ${L}.`] : [])],
    considerants: (p, L, P) => [`Considérant que la manifestation « ${String(p.intitule || '').trim() || 'manifestation'} » se tiendra ${L}, ${P} ;`,
      "Considérant qu'il y a lieu d'assurer la sécurité du public et des participants en réglementant la circulation et le stationnement pendant la manifestation ;"],
    visas: { route: ['stationnement', 'fourriere'], demande: 'manifestation' }, signalisation: 'organisateur', fourriere: true,
  },
];
export const modele = id => MODELES.find(m => m.id === id) || null;

function nombreFr(x) { const n = Number(x); return Number.isFinite(n) ? n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '…'; }
function dureeTexte(min) {
  const n = Math.round(Number(min));
  if (!Number.isFinite(n) || n <= 0) return '… minutes';
  const h = Math.floor(n / 60), m = n % 60;
  if (!h) return `${m} minutes`;
  return `${h} heure${h > 1 ? 's' : ''}${m ? ` ${m}` : ''}`;
}
export function horairesTexte(jours, plages) {
  const j = (jours || []).filter(x => JOURS.includes(x));
  const jt = !j.length || j.length === 7 ? 'tous les jours' : j.length === 6 && !j.includes('dimanche') ? 'du lundi au samedi'
    : j.length === 5 && !j.includes('samedi') && !j.includes('dimanche') ? 'du lundi au vendredi' : `les ${enumerer(j.map(x => `${x}s`))}`;
  const p = (plages || []).filter(x => heureValide(x.de) && heureValide(x.a));
  const pt = p.length ? `, ${enumerer(p.map(x => `de ${heureTexte(x.de)} à ${heureTexte(x.a)}`))}` : '';
  return `${jt}${pt}`;
}
function sensTexte(sens, ctx = {}) {
  const de = ctx.portion?.de, a = ctx.portion?.a;
  if (de && a) return sens === 'B_TO_A' ? `dans le sens de ${avecArticle(a)} vers ${avecArticle(de)}` : `dans le sens de ${avecArticle(de)} vers ${avecArticle(a)}`;
  return sens === 'B_TO_A' ? 'dans le sens du point B vers le point A figurés au plan annexé' : 'dans le sens du point A vers le point B figurés au plan annexé';
}

// ---------------------------------------------------------------------------------------------------------------
// La saisie : état complet du parcours, sérialisable (stockée dans le navigateur).
// ---------------------------------------------------------------------------------------------------------------
export function nouvelleSaisie(modeleId = null, { numero = '', signataire = 'maire' } = {}) {
  const m = modele(modeleId);
  return {
    version: 1,
    nature: m?.nature || null,
    modele: m?.id || null,
    type: m ? m.types[0] : null,
    // voies concernées : { cle, nom, troncons: [ids] | null (toute la voie), trace: GeoJSON | null, origine }
    voies: [],
    portee: m?.portee || 'voie',
    portion: { de: '', a: '' },
    emplacement: { point: null, repere: '' },
    deviation: [],
    periode: { effet: 'publication', date_effet: '', debut: '', heure_debut: '08:00', fin: '', heure_fin: '18:00', jours: [], plages: [], ...structuredClone(m?.periode || {}) },
    parametres: structuredClone(m?.defauts || {}),
    visas: { retires: [], libres: [] },
    considerants: { modifies: {}, retires: [], ajoutes: [] },
    article_libre: '',
    signataire,
    numero,
    abroge: [],
    verifie: false,
  };
}

// Change de modèle en gardant ce qui reste valable (voies, période, signataire, n°).
export function changerModele(s, modeleId) {
  const m = modele(modeleId);
  if (!m) return s;
  const t = nouvelleSaisie(modeleId, { numero: s.numero, signataire: s.signataire });
  t.voies = s.voies;
  t.portion = s.portion;
  t.emplacement = s.emplacement;
  t.periode = { ...s.periode, ...(m.periode ? structuredClone(m.periode) : {}) };
  t.abroge = s.abroge;
  t.type = m.types.includes(s.type) ? s.type : m.types[0];
  t.portee = m.portee || (s.portee === 'emplacement' && !m.portee ? 'voie' : s.portee);
  return t;
}

// ---------------------------------------------------------------------------------------------------------------
// Lieu et période en toutes lettres
// ---------------------------------------------------------------------------------------------------------------
export function lieuTexte(s) {
  const noms = (s.voies || []).map(v => avecArticle(v.nom));
  if (!noms.length) return 'sur … (voie à choisir)';
  const base = `sur ${enumerer(noms)}`;
  if (s.portee === 'portion') {
    const de = String(s.portion?.de || '').trim(), a = String(s.portion?.a || '').trim();
    if (de && a) return `${base}, entre ${avecArticle(de)} et ${avecArticle(a)}`;
    return `${base}, sur la portion figurée au plan annexé`;
  }
  if (s.portee === 'emplacement') {
    const r = String(s.emplacement?.repere || '').trim();
    return `${base}, à l'emplacement figuré au plan annexé${r ? ` (${r})` : ''}`;
  }
  return base;
}

export function periodeTexte(s) {
  const p = s.periode || {};
  if (s.type !== 'temporaire') return '';
  const debut = `du ${dateLongue(p.debut, true)} à ${heureTexte(p.heure_debut)}`;
  const fin = `au ${dateLongue(p.fin, true)} à ${heureTexte(p.heure_fin)}`;
  const restreint = (p.jours || []).length || (p.plages || []).length;
  return `${debut} ${fin}${restreint ? `, ${horairesTexte(p.jours, p.plages)}` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Construction de l'arrêté structuré
// ctx : { commune: {insee, nom, departement, tribunal}, aujourdhui, datesAbroges: Map(n° → date) }
// ---------------------------------------------------------------------------------------------------------------
export function visasGeneres(s, ctx = {}) {
  const m = modele(s.modele);
  if (!m) return [];
  const sig = SIGNATAIRES[s.signataire] || SIGNATAIRES.maire;
  const v = [
    { id: 'cgct', texte: 'Vu le code général des collectivités territoriales, et notamment ses articles L. 2212-1, L. 2212-2, L. 2213-1 et suivants ;' },
    { id: 'route', texte: visaRoute([...(m.visas?.route || []), ...(m.fourriere ? ['fourriere'] : [])].filter((x, i, l) => l.indexOf(x) === i)) },
    { id: 'signalisation', texte: "Vu l'arrêté interministériel du 24 novembre 1967 modifié relatif à la signalisation des routes et des autoroutes ;" },
    m.visas?.iisr8
      ? { id: 'iisr', texte: "Vu l'instruction interministérielle sur la signalisation routière, et notamment sa huitième partie relative à la signalisation temporaire ;" }
      : { id: 'iisr', texte: "Vu l'instruction interministérielle sur la signalisation routière ;" },
  ];
  if (sig.delegation) v.push({ id: 'delegation', texte: `Vu l'arrêté municipal portant délégation de fonction et de signature ${sig.delegation} ;` });
  if ((s.voies || []).some(x => x.classement === 'Départementale'))
    v.push({ id: 'avis-rd', texte: `Vu l'avis du président du conseil départemental${ctx.commune?.departement ? ` de ${ctx.commune.departement}` : ''}, gestionnaire de la route départementale [à recueillir] ;` });
  if (m.visas?.demande === 'travaux') v.push({ id: 'demande', texte: "Vu la demande présentée par l'entreprise chargée des travaux ;" });
  if (m.visas?.demande === 'manifestation') v.push({ id: 'demande', texte: "Vu la demande présentée par l'organisateur de la manifestation ;" });
  return v;
}

export function considerantsGeneres(s) {
  const m = modele(s.modele);
  if (!m) return [];
  return m.considerants(s.parametres || {}, lieuTexte(s), periodeTexte(s), s);
}

export function construireArrete(s, ctx = {}) {
  const m = modele(s.modele);
  if (!m) return null;
  const p = s.parametres || {};
  const L = lieuTexte(s), P = periodeTexte(s);
  const sig = SIGNATAIRES[s.signataire] || SIGNATAIRES.maire;
  const visas = visasGeneres(s, ctx).filter(v => !(s.visas?.retires || []).includes(v.id)).map(v => v.texte)
    .concat((s.visas?.libres || []).map(x => String(x).trim()).filter(Boolean));
  const genere = considerantsGeneres(s);
  const considerants = genere.map((c, i) => ((s.considerants?.retires || []).includes(i) ? null : (s.considerants?.modifies?.[i] ?? c)))
    .filter(Boolean).concat((s.considerants?.ajoutes || []).map(x => String(x).trim()).filter(Boolean));

  // Dispositif
  const articles = [];
  const ajouter = texte => articles.push({ numero: articles.length + 1, texte });
  const disp = m.articles(p, L, P, { portion: s.portee === 'portion' ? s.portion : null, deviation: (s.deviation || []).map(d => d.nom), periode: s.periode });
  const restreint = (s.periode?.jours || []).length || (s.periode?.plages || []).length;
  if (s.type !== 'temporaire' && restreint && !m.horairesDansArticle) disp[0] = `${disp[0]} Ces dispositions s'appliquent ${horairesTexte(s.periode.jours, s.periode.plages)}.`;
  if (m.id === 'manif') ajouter(disp.join('\n'));  // une seule énumération
  else disp.forEach(ajouter);
  if (String(s.article_libre || '').trim()) ajouter(String(s.article_libre).trim());
  ajouter({
    services: 'La signalisation réglementaire correspondante est mise en place par les services techniques de la commune.',
    entreprise: "La signalisation temporaire est mise en place, entretenue et déposée par l'entreprise chargée des travaux, conformément à l'instruction interministérielle sur la signalisation routière (huitième partie), sous le contrôle des services techniques de la commune.",
    organisateur: "La signalisation et les barrières sont mises en place par les services techniques de la commune, en lien avec l'organisateur de la manifestation.",
  }[m.signalisation]);
  ajouter(`Les infractions au présent arrêté sont constatées et poursuivies conformément aux lois et règlements en vigueur.${m.fourriere ? ' Les véhicules en infraction pourront être mis en fourrière (code de la route, articles L. 325-1 et suivants).' : ''}`);
  const abroge = (s.abroge || []).map(x => String(x).trim()).filter(Boolean);
  if (abroge.length) {
    const d = n => (ctx.datesAbroges?.get(n) ? ` du ${dateLongue(ctx.datesAbroges.get(n))}` : '');
    ajouter(abroge.length === 1 ? `L'arrêté n° ${abroge[0]}${d(abroge[0])} est abrogé.` : `Les arrêtés ${enumerer(abroge.map(n => `n° ${n}${d(n)}`))} sont abrogés.`);
  }
  const effet = s.type === 'temporaire'
    ? "Le présent arrêté est publié sous forme électronique sur le site internet de la commune. Ses dispositions s'appliquent pendant la période fixée ci-dessus, dès la mise en place de la signalisation correspondante (code de la route, article R. 411-25)."
    : `Le présent arrêté prend effet ${s.periode?.effet === 'date' && dateValide(s.periode?.date_effet) ? `le ${dateLongue(s.periode.date_effet)}, après sa publication` : 'dès sa publication'} sous forme électronique sur le site internet de la commune. Ses dispositions sont opposables aux usagers dès la mise en place de la signalisation correspondante (code de la route, article R. 411-25).`;
  ajouter(effet);
  ajouter(`Le présent arrêté peut faire l'objet d'un recours contentieux devant le ${ctx.commune?.tribunal || 'tribunal administratif territorialement compétent'} dans un délai de deux mois à compter de sa publication. Le tribunal peut être saisi par l'application « Télérecours citoyens » (www.telerecours.fr).`);
  ajouter("Le directeur général des services de la commune, le responsable de la police municipale et les services de police et de gendarmerie territorialement compétents sont chargés, chacun en ce qui le concerne, de l'exécution du présent arrêté.");

  const voies = (s.voies || []).map(v => ({ cle: v.cle, nom: joliNom(v.nom), classement: v.classement || null, urbain: v.urbain ?? null, origine: v.origine || null }));
  const debut = s.type === 'temporaire' ? (s.periode?.debut || null) : (s.periode?.effet === 'date' ? s.periode?.date_effet || null : ctx.aujourdhui || null);
  const intitule = `Arrêté ${s.type === 'temporaire' ? 'temporaire' : 'permanent'} portant ${m.objet(p)} — ${enumerer(voies.map(v => v.nom)) || '…'}`;
  return {
    numero: String(s.numero || '').trim(),
    commune: ctx.commune ? { insee: ctx.commune.insee, nom: ctx.commune.nom, departement: ctx.commune.departement } : null,
    type: s.type, nature: m.nature, modele: { id: m.id, libelle: m.libelle },
    intitule: intitule.length > 255 ? `${intitule.slice(0, 252)}…` : intitule,
    mesures: m.mesures(p), valeurs: m.valeurs(p), parametres: structuredClone(p),
    voies, portee: s.portee || 'voie',
    troncons: s.portee === 'portion' && s.portion?.de && s.portion?.a ? [`de ${joliNom(s.portion.de)} à ${joliNom(s.portion.a)}`] : [],
    portion: s.portee === 'portion' && s.portion?.de && s.portion?.a ? { de: joliNom(s.portion.de), a: joliNom(s.portion.a) } : null,
    deviation: (s.deviation || []).map(d => ({ cle: d.cle, nom: joliNom(d.nom) })),
    periode: structuredClone(s.periode || {}), debut, fin: s.type === 'temporaire' ? (s.periode?.fin || null) : null,
    lieu: L, periode_texte: P,
    visas, considerants, articles,
    signataire: { fonction: sig.fonction, formule: sig.formule, delegation: !!sig.delegation },
    abroge,
    date_signature: ctx.aujourdhui || null,
  };
}

// Toutes les chaînes rédigées de l'acte (pour les gardes et les essais).
export function textesDeLActe(a) {
  if (!a) return [];
  return [a.intitule, a.lieu, a.periode_texte, ...a.visas, ...a.considerants, ...a.articles.map(x => x.texte), a.signataire.fonction, a.signataire.formule].filter(Boolean);
}
