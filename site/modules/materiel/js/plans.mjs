// Ce que le dessin ne dit pas (24/12/2026). Le nombre de panneaux vient du dessin (publication-arretes/js/releve.mjs) ; ici, pour
// chaque schéma : les lignes de cônes et de balises à calculer (le dessin n'en montre qu'un symbole), les largeurs à barrer, et
// les COMPLÉMENTS, là où le dessin résume un sens ou une rue par une note. Chaque complément dit pourquoi il existe.
// Pur : ni page, ni réseau.
import { SCHEMAS_RUE } from '../../publication-arretes/js/schemas-rue.mjs';
import { SCHEMAS_PIETONS } from '../../publication-arretes/js/schemas-pietons.mjs';
import { SCHEMAS_CARREFOURS } from '../../publication-arretes/js/schemas-carrefours.mjs';
import { SCHEMAS_BIDIRECTIONNELLES } from '../../publication-arretes/js/schemas-bidirectionnelles.mjs';
import { SCHEMAS_SEPAREES_VOIES } from '../../publication-arretes/js/schemas-separees-voies.mjs';
import { SCHEMAS_SEPAREES_FERMETURES } from '../../publication-arretes/js/schemas-separees-fermetures.mjs';

// milieu : 'rue' (fait pour la ville), 'route' (double sens hors agglomération), 'separees' (voie rapide) ; il règle l'espacement proposé
export const FAMILLES = [
  { id: 'rue', milieu: 'rue', titre: 'Chantier sur la rue, circulation alternée', schemas: SCHEMAS_RUE },
  { id: 'pietons', milieu: 'rue', titre: 'Trottoir, vélos, stationnement', schemas: SCHEMAS_PIETONS },
  { id: 'carrefours', milieu: 'rue', titre: 'Rue barrée, déviation, giratoire', schemas: SCHEMAS_CARREFOURS },
  { id: 'routes', milieu: 'route', titre: 'Route à double sens, hors agglomération', schemas: SCHEMAS_BIDIRECTIONNELLES },
  { id: 'voies', milieu: 'separees', titre: 'Voie rapide : voies fermées', schemas: SCHEMAS_SEPAREES_VOIES },
  { id: 'fermetures', milieu: 'separees', titre: 'Voie rapide : bretelles, basculements, chantiers mobiles', schemas: SCHEMAS_SEPAREES_FERMETURES },
];
export const SCHEMAS = new Map(FAMILLES.flatMap(f => f.schemas.map(x => [x.id, { ...x, famille: f.id, milieu: f.milieu }])));

// --- Lignes de cônes et de balises --------------------------------------------------------------------------------------------
// { code, sur, fois?, plus?, suite?, dit?, ou? } : code 'long' = ce que l'équipe pose le long du chantier : cônes K5a au départ, ou balises K5c (voir LE LONG DU CHANTIER) ;
// dit : ce que mesure la longueur ; ou : où la ligne se répète, quand fois > 1 ; suite : continue la ligne précédente.
// sur : 'L' (longueur réglée), 'biseau', 'entre' (400 m entre deux biseaux), 'fleche' (de la flèche au chantier), 'ouverture' (entrée ou
// sortie laissée ouverte), 'passage' (d'une chaussée à l'autre, dans un basculement).
const LONG = { code: 'long', sur: 'L', dit: 'le long du chantier' };
const BISEAU = { code: 'K5a', sur: 'biseau' };
const DEUX_BISEAUX = { ...BISEAU, fois: 2, ou: 'pour chacun des deux biseaux' };
const L_BARRES = fois => ({ code: 'garde', sur: 'L', fois });

// --- Compléments : copies de notes du dessin, ou notes ajoutées ------------------------------------------------------------------
// outils : { r : réglages, copier(notes, dit, mentions) }
const barrage = n => n.code === 'K2' || n.code === 'K8';
const autreSens = (garder, dit = 'pour l’autre sens') => (notes, { r, copier }) => (r.sens === 1 ? [] : copier(notes.filter(n => !n.symbole && !garder(n)), dit));
// KD22 (ou KD22b) aux changements de direction : le dessin en montre `dessines` ; r.tournants dit combien il y en a vraiment
const tournants = (code, dessines, { facultatif = false } = {}) => (notes, { r }) => Array.from({ length: Math.max(0, r.tournants - dessines) * (r.sens || 1) }, () => ({ code, dit: 'aux changements de direction', ...(facultatif ? { facultatif: true } : {}) }));
// Rappel à gauche, que le dessin écrit sans le dessiner : « panneaux répétés à gauche si besoin » (art. 132 B, 133 A) ; approche seulement
const aGauche = (notes, { copier }) => copier(notes.filter(n => ['AK5', 'KD10a', 'KM1', 'KM9', 'B14'].includes(n.code)), 'à répéter à gauche', { facultatif: true });

// Rue à sens unique : l'annonce répétée à gauche comprend l'interdiction de dépasser
const annonceAGauche = (notes, { copier }) => copier(notes.filter(n => ['AK5', 'KD10a', 'B3', 'B3a', 'B14'].includes(n.code)), 'à répéter à gauche', { facultatif: true });
const MASQUER = 'De quoi masquer les panneaux permanents que la déviation contredit (art. 128 B).';

// Basculements : les deux bords de chaque passage d'une chaussée à l'autre
const PASSAGES = { ...LONG, sur: 'passage', fois: 4, dit: '', ou: 'aux deux bords de chaque passage' };
const SERREES = 'Aux deux passages, serrez les balises ou les cônes davantage que le long du chantier.';

const RUES = { nom: 'Rues qui débouchent sur le chantier', defaut: 0 };
const TOURNANTS = { tournants: 3 };                               // changements de direction après le départ de la déviation, à régler
const V = { separees: ['110,90', '110', '90', '90,70', '70', ''], route: ['70', '50', '70,50', '30', ''], rue: ['30', '50', '70', ''], bascule: ['110,90,70,80', '90,70,80', '70', ''] };

// largeur : largeur fermée proposée, en mètres ; travers : largeur de chaque K8 du dessin, dans son ordre, si elle n'est pas celle-là.
// fermer : rue, branche, bretelle ou chaussée FERMÉE. Les barrières signalent la fermeture, elles ne remplissent pas la largeur :
//   une K2 et une K8 là où le dessin les montre (usage de terrain). L'instruction demande K8, B0 ou B1 et K2 (art. 128 B), voie rapide
//   comprise, sans dire combien. De quoi fermer toute la largeur vient en plus, « selon le besoin ».
// barrageDit : où se pose la K2 quand elle ne barre pas un bout.
// vides : 50 m vides avant les travaux, comme le schéma les conseille : à un bout du chantier, ou aux deux. Sur voie rapide, le calcul
//   les ajoute de lui-même après le biseau.
export const PLANS = {
  // Rue et circulation alternée : les deux sens sont dessinés
  'empietement-leger': { longueur: 50, largeur: 1.5, lignes: [LONG], rues: RUES },
  'empietement-fort': { longueur: 50, largeur: 2.5, lignes: [BISEAU, LONG], rues: RUES },
  'alternat-panneaux': { longueur: 40, longueurMax: 50, largeur: 3, lignes: [LONG], rues: RUES },
  'alternat-piquets': { longueur: 100, largeur: 3, lignes: [LONG], rues: RUES, aussi: ['Gilets haute visibilité pour les agents ; radios s’ils ne se voient pas l’un l’autre (art. 127 et 134).'] },
  'alternat-feux': { longueur: 100, largeur: 3, lignes: [LONG], rues: RUES, aussi: ['Batteries chargées pour les feux.'] },
  'sens-unique-voie': { longueur: 50, largeur: 3, lignes: [BISEAU, LONG], complements: [annonceAGauche], rues: RUES },

  // Trottoir, vélos, stationnement
  'trottoir-protege': { long: ['K5c', 'K5a'], longueur: 30, longueurNom: 'Longueur du couloir pour les piétons', largeur: 2, rues: RUES,
    lignes: [{ ...DEUX_BISEAUX, ou: 'à l’entrée et à la sortie' }, LONG, { ...L_BARRES(2), plus: 2, dit: 'des deux côtés du couloir, et 1 à chaque bout' }],
    // le dessin écrit « de niveau avec le trottoir » aux deux bouts du couloir, sans dessiner de rampe
    complements: [() => [1, 2].map(() => ({ code: 'rampe', facultatif: true, dit: '1 à chaque bout du couloir, si le trottoir est plus haut que la chaussée', seul: true }))] },
  'trottoir-en-face': { longueur: 30, largeur: 1.5, lignes: [{ ...L_BARRES(1), plus: 2, dit: 'côté rue, et 1 à chaque bout' }, { code: 'passage', fixe: 1, dit: 'à un bout ; à l’autre, le dessin suppose un passage qui existe déjà' }],
    aussi: ['Deux bandes d’éveil pour le passage provisoire, une à chaque bout.', 'S’il n’y a aucun passage piéton près du chantier : un second passage provisoire, 2 rampes et 2 bandes d’éveil de plus.'] },
  'bande-cyclable': { longueur: 50, largeur: 1.5, lignes: [{ ...DEUX_BISEAUX, ou: 'à l’entrée et à la sortie' }, LONG, { code: 'K16', sur: 'L', avecBiseaux: 2, dit: 'entre la bande provisoire et les véhicules, biseaux compris' }, { code: 'marquage', sur: 'L', avecBiseaux: 2, facultatif: true, dit: 'le chantier et ses deux biseaux' }], rues: RUES,
    aussi: ['À défaut de séparateurs K16 : des balises K5c lestées.', 'De quoi masquer les panneaux cyclables que le chantier contredit (art. 120 B).'] },
  'stationnement-interdit': { longueur: 15, longueurNom: 'Longueur des places réservées', largeur: 2, lignes: [{ code: 'K5a', sur: 'L', dit: 'le long des places' }],
    // au-delà de 75 m en ville, un rappel est permis (IISR, 4e partie) ; un tous les 75 m est notre lecture : « selon le besoin »
    complements: [(notes, { r }) => Array.from({ length: Math.max(0, Math.ceil(r.longueur / 75) - 1) }, () => ['B6a1', 'M8c'].map(code => ({ code, facultatif: true, dit: 'en rappel, tous les 75 m' }))).flat()],
    aussi: ['Panneaux à poser avant le chantier : le délai est celui de l’arrêté.'] },

  // Rue barrée, déviation, giratoires. « Autre sens : mêmes panneaux, trajet inverse » : seuls les barrages des deux bouts sont dessinés.
  'rue-barree-deviation': { fermer: true, largeur: 6, sens: 2, ...TOURNANTS, complements: [tournants('KD22', 3), tournants('KD43', 3, { facultatif: true }), autreSens(barrage)], aussi: [MASQUER] },
  // « Autre côté : mêmes panneaux » : seul le K2 de l'autre bout est dessiné ; le K8, au milieu de l'entrée, fait 1 m
  'rue-barree-riverains': { fermer: true, largeur: 6, sens: 2, sensNom: 'La rue est ouverte aux riverains', sensChoix: ['par un seul bout', 'par les deux bouts'], ...TOURNANTS, travers: { K8: [1] }, complements: [tournants('KD22', 0, { facultatif: true }), autreSens(n => n.code === 'K2', 'de l’autre côté')], aussi: [MASQUER] },
  'giratoire-entree': { fermer: true, longueur: 20, largeur: 3.5, ...TOURNANTS, lignes: [{ code: 'K5a', fixe: 3, dit: 'en travers, au bord de l’anneau' }, LONG], complements: [tournants('KD22', 0)], aussi: [MASQUER] },
  // « KD42* aux autres entrées » : les deux autres branches d'où l'on peut vouloir prendre la sortie fermée
  'giratoire-sortie': { fermer: true, longueur: 20, largeur: 3.5, ...TOURNANTS, lignes: [LONG], complements: [() => [1, 2].map(() => ({ code: 'KD42', facultatif: true, dit: 'aux autres entrées' })), tournants('KD22', 0)], aussi: [MASQUER] },

  // Routes à double sens hors agglomération
  accotement: { longueur: 100, largeur: 1.5, vitesses: ['', '70', '50', '70,50'], lignes: [{ code: 'K5b', sur: 'L', plus: 2, dit: 'le long du chantier, et 2 de plus en biais au début' }] },
  'trois-voies-laterale': { vides: 1, longueur: 200, largeur: 3.5, lignes: [BISEAU, LONG], rues: RUES },
  'trois-voies-laterale-seule': { vides: 1, longueur: 200, largeur: 3.5, lignes: [{ ...BISEAU, fois: 3, ou: 'aux deux bouts du chantier, et dans l’autre sens' }, LONG, { code: 'marquage', sur: 'L', avecBiseaux: 1, dit: 'l’axe provisoire, le long du chantier et d’un biseau' }], rues: RUES },
  'trois-voies-centrale': { vides: 2, longueur: 200, largeur: 3.5, lignes: [BISEAU, { ...LONG, fois: 2, dit: '', ou: 'de chaque côté du chantier' }] },
  'quatre-voies-laterale': { vides: 1, longueur: 200, largeur: 3.5, lignes: [BISEAU, LONG], rues: RUES },
  'alternat-carrefour': { longueur: 100, largeur: 3, barrageDit: 'face à la branche', vitesses: ['70,50', '50', '30', ''], lignes: [LONG], aussi: ['Batteries chargées pour les feux.'] },
  'mobile-accotement': { vitesses: ['', '70', '50'] },
  'mobile-voie-bidirectionnelle': { vitesses: ['', '70', '50'], aussi: ['Agents avec K10 : gilets haute visibilité (art. 134).'] },
  // « Autre sens : mêmes panneaux, trajet inverse » ; le B8 de l'autre bout est déjà dessiné
  'deviation-poids-lourds': { sens: 2, ...TOURNANTS, complements: [tournants('KD22b', 3), (notes, o) => (o.r.sens === 1 ? [] : o.copier(notes.filter(n => n.sens !== 'oppose' && !(n.code === 'B8' && !n.facultatif)), 'pour l’autre sens'))] },

  // Voies rapides. La largeur fermée comprend la bande d'arrêt d'urgence quand la voie de droite est fermée.
  'neutralisation-droite': { longueur: 500, lignes: [BISEAU, LONG], nuit: true },
  'neutralisation-gauche': { longueur: 500, lignes: [BISEAU, LONG], nuit: true },
  'neutralisation-bau': { longueur: 200, vitesses: ['', '110', '90', '110,90'], biseau: 'biseauBande', lignes: [BISEAU, { code: 'K5b', sur: 'L', dit: 'le long du chantier' }], nuit: true },
  'trois-voies-droite': { longueur: 500, vitesses: ['110', '90', '110,90', '90,70', '70', ''], lignes: [BISEAU, LONG], complements: [aGauche], nuit: true },
  'trois-voies-gauche': { longueur: 500, vitesses: ['110', '90', '110,90', '90,70', '70', ''], lignes: [BISEAU, LONG], nuit: true },
  'trois-voies-deux-droites': { longueur: 500, lignes: [DEUX_BISEAUX, { ...LONG, sur: 'entre', dit: 'entre les deux biseaux' }, LONG], nuit: true },
  'trois-voies-deux-gauches': { longueur: 500, lignes: [DEUX_BISEAUX, { ...LONG, sur: 'entre', dit: 'entre les deux biseaux' }, LONG], nuit: true },
  'neutralisation-fleches': { longueur: 200, vitesses: ['', '90', '110,90', '70'], lignes: [{ code: 'K5a', sur: 'fleche', dit: 'de la dernière flèche au chantier' }, { code: 'K5a', sur: 'L', suite: true, dit: 'le long du chantier' }] },
  'droite-echangeur': { longueur: 800, longueurNom: 'Longueur du chantier, entrée et sortie comprises', largeur: 6, lignes: [BISEAU, { ...LONG, dit: 'le long du chantier' }, { code: 'K5a', sur: 'ouverture', fois: 4, ou: 'de chaque côté de l’entrée et de la sortie' }], nuit: true },
  'bretelle-sortie': { fermer: true, longueur: 150, longueurNom: 'Longueur de la sortie, le long de la ligne de rive', largeur: 5, vitesses: ['', '110,90', '110', '90', '70'], ...TOURNANTS, lignes: [{ code: 'K5a', sur: 'L', dit: 'de ligne de rive, dès le début de la sortie' }], complements: [tournants('KD22', 0, { facultatif: true })], aussi: ['De quoi masquer cette sortie sur les panneaux permanents (art. 128 B).'] },
  // « Autres arrivées à la bretelle : mêmes panneaux » : l'annonce et la flèche se répètent, le barrage non
  'bretelle-acces': { fermer: true, largeur: 5, ...TOURNANTS, rues: { nom: 'Côtés d’où l’on arrive à la bretelle', defaut: 2, min: 1 },
    complements: [(notes, { r, copier }) => Array.from({ length: r.rues - 1 }, () => copier(notes.filter(n => ['KD42', 'KD21', 'KD22'].includes(n.code) || (n.code === 'KC1' && n.facultatif)), 'pour les autres arrivées')).flat(), tournants('KD21', 0)], aussi: [MASQUER] },
  // la chaussée entière est barrée après la sortie : ses deux voies et la bande d'arrêt d'urgence ; aucun cône le long du chantier
  'coupure-sortie': { fermer: true, largeur: 10, ...TOURNANTS, lignes: [DEUX_BISEAUX, { ...LONG, sur: 'entre', dit: 'entre les deux biseaux' }], complements: [tournants('KD22', 0), tournants('KD43', 0, { facultatif: true })], aussi: [MASQUER], nuit: true },
  // K8 : la voie de gauche du sens opposé (3,50 m), puis la chaussée fermée. Entre le biseau du sens dévié et le passage : 400 m, comme entre deux biseaux.
  basculement: { long: ['K5c', 'K5a'], longNom: 'Entre les deux sens', longueur: 1000, longueurNom: 'Longueur à double sens, d’un passage du terre-plein à l’autre', largeur: 10, travers: { K8: [3.5, null] }, vitesses: V.bascule, kd9: true, nuit: true,
    lignes: [{ ...DEUX_BISEAUX, ou: 'dans chaque sens' }, { ...LONG, dit: 'entre les deux sens' }, { ...LONG, sur: 'entre', dit: 'entre le biseau et le passage' }, PASSAGES], aussi: [SERREES] },
  'basculement-partiel': { long: ['K5c', 'K5a'], longNom: 'Entre les deux sens', longueur: 1000, longueurNom: 'Longueur à double sens, d’un passage du terre-plein à l’autre', largeur: 3.5, vitesses: V.bascule, kd9: true, nuit: true,
    lignes: [BISEAU, { ...LONG, fois: 2, dit: '', ou: 'entre les deux sens, puis entre la voie maintenue et le chantier' }, PASSAGES], aussi: [SERREES] },
  // le dessin montre des K16, sa note dit « K16 ou K5 »
  devoiement: { longueur: 500, long: ['K5a', 'K5c', 'K16'], lignes: [LONG, { code: 'marquage', sur: 'L', fois: 3, facultatif: true, dit: 'toute la longueur, pour 3 lignes' }], aussi: ['Si le biseau est fait de cônes : trois B21a2 de plus, posés dedans (art. 124 B).'], nuit: true },
  'mobile-bau': {},
  'mobile-voie': {},
};
// LE LONG DU CHANTIER : des cônes au départ, partout où l'instruction les admet. Elle admet K5a, K5c ou K16 le long du chantier
// (art. 124 B et 133 D) et « K5 ou K16 » entre deux sens de circulation (art. 122 B) : elle n'impose la K5c nulle part. Trois
// exceptions, au premier rang de `long` : le couloir piéton sur la chaussée, où le schéma écrit « balises K5c côté circulation »,
// et les deux basculements, où la ligne sépare des véhicules qui se croisent : les balises du schéma, le cône reste au choix.
// Les piquets K5b de l'accotement (art. 130 C) et de la bande d'arrêt d'urgence, comptée comme un accotement, restent des piquets.
for (const [id, p] of Object.entries(PLANS)) {
  p.vitesses ||= V[SCHEMAS.get(id).milieu];
  if ((p.lignes || []).some(l => l.code === 'long')) p.long ||= ['K5a', 'K5c'];
}
