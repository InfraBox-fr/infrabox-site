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
  etat: { prefet: 'Le Préfet', directeur: 'Le directeur, par délégation du préfet', chef: 'Le chef de service, par subdélégation' },
};
export const signataireDelegue = s => !['maire', 'president', 'prefet'].includes(s.signataire);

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
  route_nationale: { libelle: 'Route nationale non concédée', detail: 'Permis de stationnement ou permission de voirie (DIR) — gabarit à confirmer', autorites: ['etat'], forme: 'arrete', titre: 'permission', domaine: 'voirie', economique: 'non', procedure: '', duree: 'durée des travaux ou de l’installation', circulation: true,
    clauses: ['L’emprise est repérée par la route et ses points de repère (PR) ; l’occupation est coordonnée avec l’exploitation de la route.'] },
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
  drfip: { libelle: 'Renvoi à la décision de la DRFIP', autorites: ['etat'] },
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
  avis_ddfip: { libelle: 'Sur avis de la DDFiP (État)', texte: 'de l’avis de la direction départementale des finances publiques visé', autorites: ['etat'], aVerifier: false },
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
  expresse: 'Reconduction expresse, sur décision, dans une durée totale plafonnée',
  tacite: 'Reconduction tacite',
};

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
    domanialiteCorrigee: false,
    affectationVerifiee: false,
    // 2. Autorité et forme
    autorite: 'commune',
    nomAutorite: '',
    departement: '',
    service: '',
    signataire: 'maire',
    delegation: '',
    forme: 'arrete',
    famillePrivee: 'convention_precaire',
    categorie: '',
    objet: '',
    // 3. Bénéficiaire, emprise et durée
    beneficiaire: { type: '', denomination: '', siret: '', representant: '' },
    demandeDate: '',
    surface_m2: '',
    dimensions: '',
    debut: '',
    fin: '',
    creneaux: '',
    renouvellement: 'aucun',
    dureeTotale: '',
    precaire: true,
    droitsReels: false,
    motifPrecarite: '',
    // 4. Redevance et mise en concurrence
    redevance: { regime: '', montant: '', deliberation: '', motifGratuite: '', motifLibre: '' },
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
  };
}

// Complète une saisie reprise (brouillon) des champs absents ; ignore les champs inconnus.
export function normaliserSaisie(x) {
  if (!x || typeof x !== 'object' || x.version !== VERSION_SAISIE) return null;
  const s = nouvelleSaisie();
  for (const k of Object.keys(s)) {
    if (!(k in x)) continue;
    const v = x[k], d = s[k];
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
  return s;
}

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
  return [texte, ref].filter(Boolean).join(', ') || '[emplacement]';
}

// N° proposé : AOT-<année>-<rang>, le premier libre dans le registre local. Fictif : la numérotation réelle est celle
// du registre des actes de l'autorité.
export function prochainNumero(annee, pris = []) {
  const l = new Set(pris.map(n => String(n).trim().toUpperCase()));
  for (let i = 1; i < 1000; i++) { const n = `AOT-${annee}-${String(i).padStart(3, '0')}`; if (!l.has(n)) return n; }
  return `AOT-${annee}-${Date.now()}`;
}
