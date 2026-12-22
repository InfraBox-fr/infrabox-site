// Maquette « Occupation du domaine public » (AOT) : listes de référence et saisie.
// Pur : aucun accès au DOM ni au réseau. Source : la base de rédaction de l'équipe (STRUCTURE-TYPE, CATEGORIES,
// CADRE-JURIDIQUE-AOT, DOMAINE-PRIVE, 18/12/2026). Les articles de loi marqués « à vérifier » dans cette base le
// restent ici : ce sont des textes paramétrables, signalés par les contrôles, pas des constantes sûres.

export const VERSION_SAISIE = 1;

// ---------------------------------------------------------------------------------------------------------------
// Dates (ISO AAAA-MM-JJ, calculs en UTC : pas de décalage d'heure d'été)
// ---------------------------------------------------------------------------------------------------------------
export const dateValide = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const dUTC = s => new Date(`${s}T00:00:00Z`);
export function dateLongue(iso) {
  if (!dateValide(iso)) return '…';
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
    .format(dUTC(iso)).replace(/^1 /, '1er ');
}
export const dateCourte = iso => (dateValide(iso) ? iso.split('-').reverse().join('/') : '—');
export const ecartJours = (a, b) => Math.round((dUTC(b) - dUTC(a)) / 86400000);
const isoUTC = d => d.toISOString().slice(0, 10);
// Ajoute des jours, des mois ou des années à une date ISO (fin de mois ramenée au dernier jour : 31/08 + 6 mois → 28/02).
export function decaler(iso, { jours = 0, mois = 0, ans = 0 } = {}) {
  if (!dateValide(iso)) return '';
  const d = dUTC(iso);
  if (mois || ans) {
    const jour = d.getUTCDate();
    d.setUTCDate(1); d.setUTCFullYear(d.getUTCFullYear() + ans); d.setUTCMonth(d.getUTCMonth() + mois);
    const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(jour, dernier));
  }
  d.setUTCDate(d.getUTCDate() + jours);
  return isoUTC(d);
}
// Durée en années pleines entre deux dates (début inclus, fin incluse), ou null si ce n'est pas un nombre entier d'années.
export function anneesPleines(debut, fin) {
  if (!dateValide(debut) || !dateValide(fin)) return null;
  for (let n = 1; n <= 99; n++) { const f = decaler(decaler(debut, { ans: n }), { jours: -1 }); if (f === fin) return n; if (f > fin) return null; }
  return null;
}
export const NOMBRES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf', 'vingt'];
export const enLettres = n => (Number.isInteger(n) && n >= 0 && n <= 20 ? NOMBRES[n] : String(n));
export const aujourdhuiISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------------------------------------------------------------------------------------------------------------
// Domanialité : la règle de l'utilisateur (présomption, à confirmer)
// ---------------------------------------------------------------------------------------------------------------
// Non cadastré → domaine public supposé ; parcelle cadastrée d'une personne publique → domaine privé supposé.
export function domanialiteSupposee(cadastre) {
  if (cadastre === 'non') return 'public';
  if (cadastre === 'oui') return 'prive';
  return '';
}
export const LIBELLE_DOMANIALITE = { public: 'Domaine public supposé', prive: 'Domaine privé supposé' };
export const ALERTE_CORRECTION = 'La domanialité ne se lit pas sur le cadastre : une parcelle cadastrée peut être affectée à un service public '
  + 'ou à l’usage du public (école, mairie, stade, jardin public, cimetière) et relever du domaine public ; une route ou une autoroute '
  + 'peut être cadastrée ; un chemin rural, non cadastré, relève du domaine privé de la commune. Vérifiez l’affectation du bien.';

// ---------------------------------------------------------------------------------------------------------------
// Autorités (qui délivre, qui signe, qui fixe la redevance)
// ---------------------------------------------------------------------------------------------------------------
export const AUTORITES = {
  commune: { libelle: 'Commune', detail: 'Le maire délivre l’autorisation ; le conseil municipal fixe les tarifs.', qui: 'la commune', redevance: 'Conseil municipal (délibération tarifaire ; délégation possible au maire dans les limites fixées, CGCT L. 2122-22 2°)' },
  epci: { libelle: 'Intercommunalité', detail: 'Autorité désignée par les statuts ; tarifs fixés par l’organe délibérant, non délégables.', qui: 'l’établissement', redevance: 'Organe délibérant (délibération, non délégable : CGCT L. 5211-10)' },
  departement: { libelle: 'Département', detail: 'Voirie, ports ou domaine fluvial départementaux.', qui: 'le département', redevance: 'Assemblée départementale ou commission permanente (barème)' },
  etat: { libelle: 'État', detail: 'Le préfet, par délégation (DDTM, DIR) ; la redevance est fixée par la DRFIP.', qui: 'l’État', redevance: 'Direction régionale ou départementale des finances publiques (décision visée par l’acte) : jamais calculée ici' },
};
export const SIGNATAIRES = {
  commune: { maire: 'Le Maire', adjoint: 'L’adjoint au maire délégué', conseiller: 'Le conseiller municipal délégué' },
  epci: { president: 'Le Président', vice_president: 'Le vice-président délégué' },
  departement: { president: 'Le Président du conseil départemental', vice_president: 'Le vice-président délégué' },
  etat: { prefet: 'Le Préfet', directeur: 'Le directeur, par délégation du préfet', chef: 'Le chef de service, par subdélégation', autre: 'Autre fonction (texte libre), par délégation ou subdélégation' },
};
export const signataireDelegue = s => !['maire', 'president', 'prefet'].includes(s.signataire);
// Délégation ou subdélégation : choix de l'utilisateur, sinon celui que suggère la fonction (« chef de service » → subdélégation).
export const modeDelegation = s => (s.modeDelegation === 'delegation' || s.modeDelegation === 'subdelegation' ? s.modeDelegation : s.signataire === 'chef' ? 'subdelegation' : 'delegation');

// ---------------------------------------------------------------------------------------------------------------
// Catégories d'occupation (CATEGORIES.md) : forme, titre usuel, concurrence, clauses propres
// ---------------------------------------------------------------------------------------------------------------
// titre : 'aot' | 'permis' (permis de stationnement, sans emprise) | 'permission' (permission de voirie, avec emprise)
// domaine : 'voirie' | 'maritime' | 'fluvial' | 'autre' (choisit la contravention de l'article « Infractions »)
// procedure : procédure suggérée si l'occupation est économique.
export const CATEGORIES = {
  terrasse_ouverte: { libelle: 'Terrasse ouverte', detail: 'Tables et chaises sans ancrage', autorites: ['commune', 'epci'], forme: 'arrete', titre: 'permis', domaine: 'voirie', economique: 'oui', procedure: 'publicite_simple', duree: 'année civile, saison, 2 ans en première demande', commerce: true, pieton: true,
    clauses: ['La terrasse est adossée à la façade de l’établissement, dans les limites de longueur et de largeur portées au plan annexé ; elle n’est ni ancrée ni fixée au sol.',
      'Le mobilier est rangé en dehors des heures d’exploitation fixées par le règlement local.',
      'Les systèmes de chauffage ou de climatisation extérieurs consommant de l’énergie sont interdits.',
      'L’autorisation est affichée de façon visible depuis la voie publique.'] },
  terrasse_fermee: { libelle: 'Terrasse fermée ou sur plancher', detail: 'Plancher, garde-corps, structure démontable', autorites: ['commune', 'epci'], forme: 'arrete', titre: 'permission', domaine: 'voirie', economique: 'oui', procedure: 'publicite_simple', duree: 'pluriannuelle ou saisonnière', commerce: true, pieton: true,
    clauses: ['Le plancher et les garde-corps sont démontables et conformes aux règles d’accessibilité.',
      'L’accès aux réseaux, regards et bouches d’incendie est maintenu en permanence.',
      'Les autorisations d’urbanisme nécessaires (déclaration préalable, avis de l’architecte des bâtiments de France en secteur protégé) sont obtenues par le bénéficiaire.',
      'Les systèmes de chauffage ou de climatisation extérieurs consommant de l’énergie sont interdits.'] },
  etalage: { libelle: 'Étalage, chevalet, porte-menu', detail: 'Présentoir ou chevalet devant un commerce', autorites: ['commune', 'epci'], forme: 'arrete', titre: 'permis', domaine: 'voirie', economique: 'oui', procedure: 'publicite_simple', duree: 'comme la terrasse', commerce: true, pieton: true,
    clauses: ['L’étalage ne dépasse pas la profondeur portée au plan annexé ; un seul chevalet est admis.',
      'Aucun objet lumineux ou numérique n’est installé ; les règles d’hygiène des denrées sont respectées.'] },
  chantier_stationnement: { libelle: 'Échafaudage, benne, dépôt de chantier', detail: 'Sans emprise au sol durable : échafaudage, palissade, benne, monte-meubles', autorites: ['commune', 'epci', 'departement', 'etat'], forme: 'arrete', titre: 'permis', domaine: 'voirie', economique: 'non', procedure: '', duree: 'quelques jours à quelques mois, installation et repli compris', circulation: true, pieton: true,
    clauses: ['Un cheminement piéton protégé est maintenu au droit de l’installation (tunnel ou déviation balisée).',
      'L’installation est signalée de jour comme de nuit (éclairage, dispositifs réfléchissants) ; la signalisation temporaire est posée et déposée par le bénéficiaire.',
      'Les arbres, mobiliers et réseaux voisins sont protégés ; l’emprise est nettoyée chaque jour.',
      'L’autorisation est affichée sur le site avant le début de l’occupation.'] },
  chantier_emprise: { libelle: 'Travaux avec emprise ou ancrage', detail: 'Permission de voirie : tranchée, réseau, bateau, ouvrage ancré', autorites: ['commune', 'epci', 'departement', 'etat'], forme: 'arrete', titre: 'permission', domaine: 'voirie', economique: 'non', procedure: '', duree: 'durée des travaux', circulation: true,
    clauses: ['Les travaux sont coordonnés avec le gestionnaire de la voie et les autres intervenants (code de la voirie routière, art. L. 115-1).',
      'Les tranchées sont remblayées et la chaussée refaite selon les prescriptions du gestionnaire ; un plan de récolement lui est remis.'] },
  kiosque: { libelle: 'Kiosque', detail: 'Presse, alimentation, services', autorites: ['commune', 'epci'], forme: 'convention', titre: 'aot', domaine: 'voirie', economique: 'oui', procedure: 'selection', duree: '3 à 5 ans, selon l’amortissement', commerce: true,
    clauses: ['Les activités admises, les jours et heures d’ouverture sont ceux de l’annexe.',
      'L’occupant assure l’entretien, l’éclairage et les raccordements du kiosque ; toute exploitation publicitaire est soumise à accord écrit.'] },
  foodtruck: { libelle: 'Commerce ambulant, food-truck', detail: 'Emplacement à la journée ou créneau récurrent', autorites: ['commune', 'epci'], forme: 'arrete', titre: 'permis', domaine: 'voirie', economique: 'oui', procedure: 'publicite_simple', duree: 'une journée à quelques mois', commerce: true, creneaux: true,
    clauses: ['L’emplacement est occupé seulement aux jours et heures autorisés ; le véhicule est retiré immédiatement après.',
      'L’occupation est suspendue, sans indemnité, en cas de manifestation ou de marché sur l’emplacement.',
      'Les déchets, mégots et écoulements sont recueillis ; les câbles électriques sont rendus inaccessibles au public ; toute sonorisation est interdite.'] },
  antenne: { libelle: 'Antenne, équipements de télécommunication', detail: 'Convention avec un opérateur', autorites: ['commune', 'epci', 'departement'], forme: 'convention', titre: 'aot', domaine: 'autre', economique: 'oui', procedure: 'selection', duree: 'jusqu’à 12 ans, sans reconduction tacite',
    clauses: ['Les équipements restent la propriété de l’occupant et sont retirés à ses frais en fin de convention.',
      'Les techniciens de l’occupant accèdent au site après un préavis convenu ; la compatibilité électromagnétique avec les équipements publics est assurée.'] },
  manifestation: { libelle: 'Manifestation, occupation non commerciale', detail: 'Forum, fête, stand associatif', autorites: ['commune', 'epci', 'departement', 'etat'], forme: 'arrete', titre: 'aot', domaine: 'voirie', economique: 'non', procedure: '', duree: 'une journée à quelques jours',
    clauses: ['Les structures (chapiteaux, tentes, gradins) sont conformes à la réglementation applicable ; l’accès des secours est maintenu en permanence.',
      'Les riverains sont informés 48 heures avant la manifestation ; aucune publicité commerciale n’est installée.'] },
  jardin_partage: { libelle: 'Jardin partagé, végétalisation', detail: 'Convention-cadre avec une association', autorites: ['commune', 'epci'], forme: 'convention', titre: 'aot', domaine: 'autre', economique: 'non', procedure: '', duree: 'pluriannuelle',
    clauses: ['Le jardin est entretenu selon la charte annexée, sans produit phytosanitaire de synthèse ; il reste ouvert au public aux heures convenues.',
      'Un rapport d’activité est remis chaque année.'] },
  ponton: { libelle: 'Ponton, activité nautique', detail: 'Port ou plan d’eau de la collectivité', autorites: ['commune', 'epci', 'departement'], forme: 'convention', titre: 'aot', domaine: 'fluvial', economique: 'oui', procedure: 'selection', duree: '3 ans observés',
    clauses: ['Un état des lieux est dressé en fin de saison ; les règles de sécurité nautique sont respectées.'] },
  voirie_departementale: { libelle: 'Occupation de la voirie départementale', detail: 'Permis de stationnement ou permission de voirie', autorites: ['departement'], forme: 'arrete', titre: 'permis', domaine: 'voirie', economique: 'non', procedure: '', duree: 'durée des travaux', circulation: true,
    clauses: ['L’occupation respecte le règlement départemental de voirie ; en agglomération, le maire est informé.'] },
  dpm: { libelle: 'Domaine public maritime', detail: 'Établissement de plage, ponton, mouillages, manifestation', autorites: ['etat'], forme: 'arrete', titre: 'aot', domaine: 'maritime', economique: 'oui', procedure: 'selection', duree: 'jusqu’à 4 ou 5 ans, présence saisonnière', commerce: true,
    clauses: ['L’implantation est contrôlée par le service avant l’installation ; le libre accès au rivage est maintenu.',
      'La dune et le haut de plage sont protégés ; les lieux sont remis dans leur état naturel en fin de période.',
      'Les avis conformes visés (préfet maritime, commandant de zone maritime, autres) sont respectés.'] },
  route_nationale: { libelle: 'Chantier sur une route nationale non concédée', detail: 'Permis de stationnement ou permission de voirie pour des travaux (DIR)', autorites: ['etat'], forme: 'arrete', titre: 'permission', domaine: 'voirie', economique: 'non', procedure: '', duree: 'durée des travaux ou de l’installation', circulation: true,
    clauses: ['L’emprise est repérée par la route et ses points de repère (PR) ; l’occupation est coordonnée avec l’exploitation de la route.'] },
  // Gabarit « État — occupation durable d'une route nationale » (relevé de 159 arrêtés d'un district de DIR, 22/12/2026) :
  // réseaux, canalisations, accès de station-service, antennes, passerelles, accès riverains. Sans les clauses de chantier ;
  // l'acte suit le modèle du service (SPEP à 14 articles ou modèle à 21 articles), voir js/acte.mjs.
  rn_durable: { libelle: 'Occupation durable d’une route nationale', detail: 'Réseau, canalisation, accès de station-service, antenne, passerelle, accès riverain (DIR)', autorites: ['etat'], forme: 'arrete', titre: 'voirie_durable', domaine: 'voirie', economique: '', procedure: '', duree: 'cinq ans renouvelables (dix ans pour certains réseaux d’eau et d’électricité)', durable: true,
    clauses: [] },
  dpf: { libelle: 'Domaine public fluvial', detail: 'Berges, plans d’eau, prises d’eau (hors VNF)', autorites: ['etat', 'departement'], forme: 'arrete', titre: 'aot', domaine: 'fluvial', economique: 'non', procedure: '', duree: 'variable',
    clauses: ['L’occupation ne gêne ni la navigation, ni l’écoulement des eaux, ni l’entretien des berges.'] },
};
export const categoriesPour = autorite => Object.entries(CATEGORIES).filter(([, c]) => c.autorites.includes(autorite)).map(([k]) => k);

// Domaine privé (DOMAINE-PRIVE.md) : le bail civil n'est pas proposé (aucun exemple relevé).
export const FAMILLES_PRIVEES = {
  convention_precaire: { libelle: 'Convention d’occupation précaire', detail: 'Terrain nu, local mis à disposition : la précarité doit être motivée' },
  bail_rural: { libelle: 'Bail rural (bail à ferme)', detail: 'Terres agricoles : statut du fermage, 9 ans au moins (à vérifier)' },
};

export const TYPES_BENEFICIAIRE = {
  personne_morale: 'Personne morale (entreprise, société)',
  association: 'Association',
  personne_publique: 'Personne publique',
  personne_physique: 'Personne physique',
};

// ---------------------------------------------------------------------------------------------------------------
// Redevance et gratuité
// ---------------------------------------------------------------------------------------------------------------
export const REGIMES = {
  deliberation: { libelle: 'Renvoi à la délibération tarifaire', autorites: ['commune', 'epci', 'departement'] },
  montant: { libelle: 'Montant fixé (avec sa délibération)', autorites: ['commune', 'epci', 'departement'] },
  drfip: { libelle: 'Redevance fixée par la DRFIP (avis des finances publiques)', autorites: ['etat'] },
  forfait_electrique: { libelle: 'Redevance réglementaire des ouvrages électriques (décret du 27 janvier 1956)', autorites: ['etat'] },
  gratuite: { libelle: 'Gratuité (motif obligatoire)', autorites: ['commune', 'epci', 'departement', 'etat'] },
};
// Motifs de gratuité (STRUCTURE-TYPE § 3.7, « liste à valider ») ; aVerifier : le corpus ne l'a pas lu sur le texte en vigueur.
export const MOTIFS_GRATUITE = {
  association_interet_general: { libelle: 'Association à but non lucratif concourant à un intérêt général', texte: 'de l’article L. 2125-1 du code général de la propriété des personnes publiques (association à but non lucratif concourant à la satisfaction d’un intérêt général)', autorites: ['commune', 'epci', 'departement', 'etat'], aVerifier: true },
  association_deliberation: { libelle: 'Toute association, sur délibération (communes seulement)', texte: 'de l’article L. 2125-1-2 du code général de la propriété des personnes publiques (association, sur délibération du conseil municipal)', autorites: ['commune'], aVerifier: false, deliberation: true },
  vegetalisation: { libelle: 'Végétalisation sans but lucratif (communes seulement)', texte: 'de l’article L. 2125-1-1 du code général de la propriété des personnes publiques (végétalisation sans but lucratif)', autorites: ['commune'], aVerifier: true },
  service_public_gratuit: { libelle: 'Travaux ou ouvrage d’un service public gratuit pour tous', texte: 'de l’article L. 2125-1 du code général de la propriété des personnes publiques (occupation condition naturelle et forcée de travaux ou d’un ouvrage intéressant un service public bénéficiant gratuitement à tous)', autorites: ['commune', 'epci', 'departement', 'etat'], aVerifier: true },
  conservation: { libelle: 'Contribution directe à la conservation du domaine', texte: 'de l’article L. 2125-1 du code général de la propriété des personnes publiques (occupation contribuant directement à assurer la conservation du domaine)', autorites: ['commune', 'epci', 'departement', 'etat'], aVerifier: true },
  personne_publique: { libelle: 'Personne publique, sur délibération', texte: 'de la délibération visée (occupation par une personne publique)', autorites: ['commune', 'epci', 'departement'], aVerifier: true, deliberation: true },
  avis_ddfip: { libelle: 'Sur avis des finances publiques (État : DDFiP ou DRFIP)', texte: '', autorites: ['etat'], aVerifier: false, avis: true },
  collectivite_interet_general: { libelle: 'Occupation d’intérêt général par une collectivité (État)', texte: 'de l’article L. 2125-1 du code général de la propriété des personnes publiques, l’occupation étant réalisée par une collectivité territoriale dans un but d’intérêt général', autorites: ['etat'], aVerifier: true },
  pistes_interet_public: { libelle: 'Pistes d’accès d’intérêt public d’une station-service (circulaire n° 30 du 28 mars 1956)', texte: 'de la circulaire n° 30 du 28 mars 1956, les pistes d’accès à l’installation présentant un intérêt public pour les usagers de la route', autorites: ['etat'], aVerifier: true },
};
export const motifsGratuitePour = autorite => Object.entries(MOTIFS_GRATUITE).filter(([, m]) => m.autorites.includes(autorite)).map(([k]) => k);

// ---------------------------------------------------------------------------------------------------------------
// Mise en concurrence (CGPPP L. 2122-1-1 à L. 2122-1-4, rédaction de 2017 : à vérifier sur le texte consolidé)
// ---------------------------------------------------------------------------------------------------------------
export const PROCEDURES = {
  selection: 'Procédure de sélection préalable avec publicité (art. L. 2122-1-1, al. 1)',
  publicite_simple: 'Publicité préalable simple : courte durée ou nombre d’autorisations non limité (art. L. 2122-1-1, al. 2)',
  derogation: 'Pas de procédure : cas de dispense (art. L. 2122-1-2 ou L. 2122-1-3)',
};
// Modalités de la redevance fixée par la DRFIP (modèles du service : part fixe ; part fixe et part variable sur le chiffre
// d'affaires ; montant communiqué ultérieurement). L'outil ne calcule jamais le montant : il écrit ce que la DRFIP a fixé.
export const MODALITES_DRFIP = {
  fixe: 'Montant annuel fixé par la DRFIP',
  fixe_variable: 'Part fixe et part variable (chiffre d’affaires)',
  ulterieur: 'Montant communiqué ultérieurement par la DRFIP',
};
export const PAIEMENT_DEFAUT = 'auprès du comptable public désigné par la direction régionale des finances publiques, par paiement en ligne, chèque ou virement, à réception de l’avis des sommes à payer';

export const MOTIFS_DEROGATION = {
  procedure_equivalente: { libelle: 'Opération déjà soumise à une procédure équivalente', article: 'L. 2122-1-2, 1°', publier: false },
  commande_publique: { libelle: 'Titre conféré par un contrat de la commande publique déjà mis en concurrence', article: 'L. 2122-1-2, 2°', publier: false },
  urgence: { libelle: 'Urgence (titre d’un an au plus)', article: 'L. 2122-1-2, 3°', publier: false },
  prolongation: { libelle: 'Simple prolongation d’un titre existant', article: 'L. 2122-1-2, 4°', publier: false },
  seul_occupant_possible: { libelle: 'Une seule personne en droit d’occuper la dépendance', article: 'L. 2122-1-3, 1°', publier: true },
  entite_controlee: { libelle: 'Personne publique ou entité sous contrôle étroit', article: 'L. 2122-1-3, 2°', publier: true },
  infructueuse: { libelle: 'Procédure infructueuse ou publicité restée sans réponse', article: 'L. 2122-1-3, 3°', publier: true },
  caracteristiques_dependance: { libelle: 'Caractéristiques particulières de la dépendance ou de l’affectation', article: 'L. 2122-1-3, 4°', publier: true },
  securite_publique: { libelle: 'Exercice de l’autorité publique ou sécurité publique', article: 'L. 2122-1-3, 5°', publier: true },
};

export const RENOUVELLEMENTS = {
  aucun: 'Aucun : l’autorisation cesse à son terme (recommandé)',
  sur_demande: 'Renouvelable sur demande du bénéficiaire, présentée avant l’échéance (usage des DIR)',
  expresse: 'Reconduction expresse, sur décision, dans une durée totale plafonnée',
  tacite: 'Reconduction tacite',
};

// ---------------------------------------------------------------------------------------------------------------
// Gabarit « État — occupation durable d'une route nationale » (DIR)
// ---------------------------------------------------------------------------------------------------------------
// Nature de l'occupation : propose l'exploitation économique (modifiable) et des clauses types de prescriptions.
export const NATURES_DURABLES = {
  reseau: { libelle: 'Réseau (télécommunication, électricité, fourreaux)', economique: 'oui' },
  canalisation: { libelle: 'Canalisation (eau, assainissement, industrie)', economique: 'oui' },
  station_service: { libelle: 'Accès d’une station-service (pistes, voies d’accélération et de décélération)', economique: 'oui' },
  antenne: { libelle: 'Antenne, pylône, relais', economique: 'oui' },
  passerelle: { libelle: 'Passerelle de franchissement', economique: 'oui' },
  acces_riverain: { libelle: 'Accès riverain (portail, aire de stationnement)', economique: 'oui' },
  terrain: { libelle: 'Terrain ou délaissé (stationnement, citerne, mât, équipement)', economique: '' },
  autre: { libelle: 'Autre occupation durable', economique: '' },
};
// Visas types d'une DIR (relevé des actes du service, EVOLUTIONS rang 1) : textes génériques, modifiables ; les « … »
// sont à compléter (dates, nominations). Les intitulés sont à relire sur les textes en vigueur.
export const VISAS_DIR = [
  'Vu le code civil ;',
  'Vu le code général des collectivités territoriales ;',
  'Vu le code général de la propriété des personnes publiques, notamment ses articles L. 2122-1 et suivants, L. 2125-1 et suivants et R. 2122-1 et suivants ;',
  'Vu le code de l’urbanisme ;',
  'Vu le code de la route ;',
  'Vu le code de la voirie routière, notamment ses articles L. 113-2 et suivants ;',
  'Vu la loi n° 82-213 du 2 mars 1982 modifiée relative aux droits et libertés des communes, des départements et des régions ;',
  'Vu le décret n° 2004-374 du 29 avril 2004 modifié relatif aux pouvoirs des préfets, à l’organisation et à l’action des services de l’État dans les régions et départements ;',
  'Vu le décret n° 2006-304 du 16 mars 2006 portant création et organisation des directions interdépartementales des routes ;',
  'Vu le décret du … portant nomination du préfet de … ;',
  'Vu l’arrêté interministériel du 29 mai 2006 portant constitution des directions interdépartementales des routes ;',
  'Vu l’arrêté du … portant nomination du directeur interdépartemental des routes ;',
  'Vu l’arrêté préfectoral type du 15 janvier 1980 réglementant l’occupation du domaine public routier national ;',
  'Vu l’arrêté du 14 novembre 2006 relatif au transfert du réseau routier national structurant ;',
  'Vu l’arrêté du … portant organisation de la direction interdépartementale des routes ;',
];
export const visasDIR = () => VISAS_DIR.map(texte => ({ texte, actif: true }));
// Ampliation proposée (une ligne par destinataire), modifiable.
export const AMPLIATION_ETAT = ['le bénéficiaire', 'le secrétaire général de la préfecture', 'le directeur régional des finances publiques',
  'le maire de la commune concernée', 'le service gestionnaire de la route et ses unités d’exploitation'].join('\n');
export const AMPLIATION_COMMUNE = ['le bénéficiaire', 'le directeur général des services', 'la police municipale', 'les services techniques', 'le comptable public'].join('\n');
// Bibliothèque de clauses de prescriptions (thèmes relevés au corpus, TYPOLOGIE § 5), rédigées de façon générique.
export const CLAUSES_PRESCRIPTIONS = {
  recolement: 'Toute modification de l’ouvrage ou du réseau est soumise à l’accord préalable du gestionnaire de la route, sur projet ; un plan de récolement lui est remis à l’achèvement des travaux.',
  publicite: 'Aucune publicité ni enseigne n’est installée sur le domaine public routier occupé.',
  lignes: 'Les ouvrages électriques respectent les prescriptions techniques applicables aux distributions d’énergie électrique ; leur tracé et leur hauteur ne gênent ni la circulation, ni l’exploitation de la route.',
  profondeur: 'Les canalisations et fourreaux sont posés à la profondeur fixée par le gestionnaire de la route ; les tranchées sont remblayées et la chaussée refaite selon ses prescriptions.',
  pistes: 'Les pistes d’accès, îlots, bordures et bateaux sont conformes au plan annexé ; l’îlot séparateur reste libre de tout dépôt ; le marquage est entretenu par le bénéficiaire.',
  eclairage: 'L’éclairage de l’installation n’éblouit pas les usagers de la route.',
  distances: 'Les installations sont tenues à la distance du bord de chaussée et des appuis d’ouvrage fixée par le gestionnaire de la route, pour permettre l’inspection et l’entretien.',
  acces: 'L’accès à l’installation se fait uniquement par l’accès désigné au plan annexé ; aucun accès direct depuis la chaussée n’est admis.',
  meubles: 'Les biens meubles de l’occupant (matériels, véhicules) ne sont pas stockés sur l’emprise en dehors des besoins de l’activité autorisée.',
};
export const LIBELLES_CLAUSES = { recolement: 'Modification du réseau et récolement', publicite: 'Publicité interdite', lignes: 'Lignes électriques', profondeur: 'Profondeur et réfection', pistes: 'Pistes, îlot et bordures', eclairage: 'Éclairage non éblouissant', distances: 'Distances au bord de chaussée et aux appuis', acces: 'Accès désigné', meubles: 'Biens meubles' };
export const VARIANTES = {
  long21: 'Modèle à 21 articles (première AOT et renouvellement, depuis 2024)',
  spep: 'Modèle à 14 articles (modèle SPEP)',
};
export const NATURES_ACTE = { initial: 'Premier acte', renouvellement: 'Renouvellement d’un acte', modificatif: 'Arrêté modificatif' };
export const STATUTS_SUIVI = ['', 'dossier en cours', 'à renouveler', 'archivé', 'introuvable', 'transféré'];

// SIRET (14 chiffres) ou SIREN (9 chiffres) : format et clé de Luhn (exception de La Poste : somme des chiffres
// multiple de 5 pour le SIREN 356 000 000). Renvoie { valide, type, message }.
export function luhn(ch) {
  let somme = 0;
  for (let i = 0; i < ch.length; i++) {
    let c = Number(ch[ch.length - 1 - i]);
    if (i % 2) { c *= 2; if (c > 9) c -= 9; }
    somme += c;
  }
  return somme % 10 === 0;
}
export function verifierSiret(brut) {
  const v = String(brut ?? '').replace(/[\s. -]/g, '');
  if (!v) return { valide: true, type: '', valeur: '', message: '' };
  if (!/^\d+$/.test(v)) return { valide: false, type: '', valeur: v, message: 'SIRET ou SIREN : chiffres seulement (14 pour un SIRET, 9 pour un SIREN).' };
  if (v.length !== 14 && v.length !== 9) return { valide: false, type: '', valeur: v, message: `SIRET ou SIREN : ${v.length} chiffres saisis ; un SIRET en compte 14, un SIREN 9.` };
  const type = v.length === 14 ? 'SIRET' : 'SIREN';
  const laPoste = v.startsWith('356000000');
  const ok = laPoste && type === 'SIRET' ? [...v].reduce((a, c) => a + Number(c), 0) % 5 === 0 : luhn(v);
  return ok ? { valide: true, type, valeur: v, message: '' }
    : { valide: false, type, valeur: v, message: `${type} ${v} : la clé de contrôle (Luhn) ne tombe pas juste ; un chiffre est probablement mal recopié.` };
}

// ---------------------------------------------------------------------------------------------------------------
// Saisie : état complet du parcours (tout est saisi par l'utilisateur et reste dans son navigateur)
// ---------------------------------------------------------------------------------------------------------------
export function nouvelleSaisie() {
  return {
    version: VERSION_SAISIE,
    numero: '',
    // 1. Emplacement
    cadastre: '',                       // 'oui' | 'non'
    parcelle: { insee: '', section: '', numero: '', idu: '', commune: '', surface_m2: null, lue: false },
    lieu: { libelle: '', lat: null, lon: null, insee: '', commune: '' },
    domanialite: '',                    // 'public' | 'prive'
    axe: '',                            // route ou axe (A…, RN …) : registre et tableau de suivi
    domanialiteCorrigee: false,
    affectationVerifiee: false,
    // 2. Autorité et forme
    autorite: 'commune',
    nomAutorite: '',
    departement: '',
    service: '',
    signataire: 'maire',
    fonctionLibre: '',                  // fonction du signataire en texte libre (« le chef du district… »)
    modeDelegation: '',                 // 'delegation' | 'subdelegation' ('' : selon la fonction)
    delegation: '',
    subdelegation: '',
    visasLibres: [],                    // [{ texte, actif }] : visas préenregistrés (DIR) ou ajoutés, dans l'ordre voulu
    natureDurable: '',
    variante: 'long21',                 // gabarit État durable : 'long21' | 'spep'
    cloture: 'execution',               // 'execution' | 'ampliation'
    ampliation: '',
    motDecision: 'ARRÊTE',
    forme: 'arrete',
    famillePrivee: 'convention_precaire',
    categorie: '',
    objet: '',
    nature: 'initial',                  // 'initial' | 'renouvellement' | 'modificatif'
    actePrecedent: { numero: '', date: '', debut: '', fin: '' },
    origine: null,                      // modificatif : saisie de l'acte modifié (pour comparer les articles)
    modifications: [],                  // modificatif : [{ article, texte }] écrits à la main
    // 3. Bénéficiaire, emprise et durée
    beneficiaire: { type: '', denomination: '', siret: '', representant: '', representantNom: '' },
    responsable: { nom: '', tel: '' },  // responsable de l'occupation chez le bénéficiaire (décision : peut figurer dans l'acte)
    interlocuteur: { nom: '', tel: '' },// interlocuteur au service gestionnaire
    viserDemande: true,
    demandeDate: '',
    surface_m2: '',
    dimensions: '',
    debut: '',
    fin: '',
    creneaux: '',
    renouvellement: 'aucun',
    dureeTotale: '',
    delaiDemandeMois: '3',
    preavisMois: '6',                   // renonciation du bénéficiaire
    preavisRetraitMois: '6',            // retrait pour un motif d'intérêt général (sans indemnité)
    resiliationBeneficiaire: false,
    justificationDuree: '',
    prescriptions: '',
    precaire: true,
    droitsReels: false,
    motifPrecarite: '',
    // 4. Redevance et mise en concurrence
    redevance: { regime: '', montant: '', deliberation: '', motifGratuite: '', motifLibre: '', modalite: 'fixe', partVariable: '', indice: '', indiceDate: '', paiement: '' },
    mentionConcurrence: true,           // gabarit État durable : retirée par défaut (décision du service), remise par une case
    economique: '',                     // 'oui' | 'non'
    procedure: '',
    publicite: '',
    motifDerogation: '',
    motivation: '',
    // 5. Signature et recours
    tribunal: '',
    juridictionJudiciaire: '',
    lieuSignature: '',
    dateActe: '',
    cosignature: false,
    annexesLibres: '',
  };
}

// Complète une saisie reprise (brouillon) des champs absents ; ignore les champs inconnus.
export function normaliserSaisie(x, profondeur = 0) {
  if (!x || typeof x !== 'object' || x.version !== VERSION_SAISIE) return null;
  const s = nouvelleSaisie();
  const chaine = v => (typeof v === 'string' ? v : '');
  for (const k of Object.keys(s)) {
    if (!(k in x)) continue;
    const v = x[k], d = s[k];
    if (k === 'origine') { s.origine = profondeur ? null : normaliserSaisie(v, 1); if (s.origine) s.origine.origine = null; continue; }
    if (k === 'visasLibres') { if (Array.isArray(v)) s.visasLibres = v.filter(e => e && typeof e === 'object').slice(0, 60).map(e => ({ texte: chaine(e.texte), actif: e.actif !== false })); continue; }
    if (k === 'modifications') { if (Array.isArray(v)) s.modifications = v.filter(e => e && typeof e === 'object').slice(0, 40).map(e => ({ article: chaine(e.article), texte: chaine(e.texte) })); continue; }
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      if (v && typeof v === 'object') for (const kk of Object.keys(d)) if (kk in v && (typeof v[kk] === typeof d[kk] || d[kk] === null)) d[kk] = v[kk];
    } else if (typeof v === typeof d) s[k] = v;
  }
  return s;
}

// Choix de catégorie : forme et concurrence proposées par la catégorie (l'utilisateur peut les changer ensuite).
export function appliquerCategorie(s, cle) {
  const c = CATEGORIES[cle];
  if (!c) return s;
  s.categorie = cle;
  if (s.domanialite !== 'prive') s.forme = c.forme;
  s.economique = c.economique;
  s.procedure = c.economique === 'oui' ? c.procedure : '';
  if (c.durable) appliquerGabaritDurable(s);
  return s;
}
// Valeurs de départ du gabarit État durable ; ce que l'utilisateur a déjà écrit est gardé.
export function appliquerGabaritDurable(s) {
  if (!s.visasLibres.length) s.visasLibres = visasDIR();
  s.cloture = 'ampliation';
  if (!t0(s.ampliation)) s.ampliation = AMPLIATION_ETAT;
  s.mentionConcurrence = false;
  if (s.renouvellement === 'aucun') s.renouvellement = 'sur_demande';
  s.resiliationBeneficiaire = true;
  if (!s.redevance.regime) s.redevance.regime = 'drfip';
  const n = NATURES_DURABLES[s.natureDurable];
  if (n) s.economique = n.economique;
  return s;
}
const t0 = v => String(v ?? '').trim();
export function appliquerNatureDurable(s, cle) {
  if (!NATURES_DURABLES[cle]) return s;
  s.natureDurable = cle;
  s.economique = NATURES_DURABLES[cle].economique;
  return s;
}
export const estDurable = s => !!CATEGORIES[s.categorie]?.durable && s.domanialite !== 'prive';

// Changement d'autorité : signataire par défaut, catégorie et régime de redevance compatibles.
export function appliquerAutorite(s, autorite) {
  if (!AUTORITES[autorite]) return s;
  s.autorite = autorite;
  s.signataire = Object.keys(SIGNATAIRES[autorite])[0];
  if (s.categorie && !CATEGORIES[s.categorie]?.autorites.includes(autorite)) s.categorie = '';
  if (s.redevance.regime && !REGIMES[s.redevance.regime].autorites.includes(autorite)) s.redevance.regime = '';
  if (s.redevance.motifGratuite && !MOTIFS_GRATUITE[s.redevance.motifGratuite].autorites.includes(autorite)) s.redevance.motifGratuite = '';
  return s;
}

// Nom de l'autorité proposé d'après la commune lue (cadastre ou géocodage) ; l'utilisateur le corrige.
export function nomAutoritePropose(s) {
  const commune = s.parcelle.commune || s.lieu.commune;
  if (s.autorite === 'commune') return commune ? `Commune de ${commune}` : '';
  if (s.autorite === 'etat') return s.departement ? `Préfecture de ${s.departement}` : '';
  return '';
}

// Libellé de l'emplacement dans l'acte : texte saisi, puis référence cadastrale.
export function libelleEmplacement(s) {
  const p = s.parcelle;
  const ref = s.cadastre === 'oui' && p.section && p.numero ? `parcelle cadastrée section ${p.section} n° ${p.numero}${p.commune ? ` (${p.commune})` : ''}` : '';
  const texte = (s.lieu.libelle || '').trim();
  const axe = t0(s.axe);
  const avecAxe = axe && !texte.toLowerCase().includes(axe.toLowerCase()) ? (/^A\s?\d/i.test(axe) ? `autoroute ${axe}` : /^(RN|N)\s?\d/i.test(axe) ? `route nationale ${axe}` : axe) : '';
  const nomCommune = t0(s.lieu.commune);
  const commune = nomCommune && s.cadastre !== 'oui' && s.autorite !== 'commune' && !texte.toLowerCase().includes(nomCommune.toLowerCase()) ? `commune de ${nomCommune}` : '';
  return [avecAxe, texte, ref, commune].filter(Boolean).join(', ') || '[emplacement]';
}

// N° proposé : AOT-<année>-<rang>, le premier libre dans le registre local. Fictif : la numérotation réelle est celle
// du registre des actes de l'autorité.
export function prochainNumero(annee, pris = []) {
  const l = new Set(pris.map(n => String(n).trim().toUpperCase()));
  for (let i = 1; i < 1000; i++) { const n = `AOT-${annee}-${String(i).padStart(3, '0')}`; if (!l.has(n)) return n; }
  return `AOT-${annee}-${Date.now()}`;
}
