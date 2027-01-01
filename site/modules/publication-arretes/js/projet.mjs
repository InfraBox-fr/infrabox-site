// Maquette « Rédiger et publier un arrêté de voirie » : le projet en cours dans un fichier JSON, pour l'enregistrer à
// n'importe quelle étape et le reprendre plus tard dans la page. Sans base de données ni compte de mairie, ce fichier
// sert de passerelle : la commune le garde où elle veut (poste, messagerie, espace partagé), rien n'est envoyé.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais l'emploient tels quels.
//
// Format `infrabox-projet-arrete`, version 1 :
//   { format, version, avertissement, enregistre_le, commune: { insee, nom }, etape, saisie }
// `saisie` est l'état du parcours (modeles.nouvelleSaisie, version 2 de la saisie) ; `etape` celle où l'on s'est
// arrêté (1 à 6).
//
// Lecture STRICTE (lireProjet) :
//  - JSON.parse seulement : aucun contenu n'est évalué ni exécuté ;
//  - taille bornée (TAILLE_MAX), format et n° de version vérifiés (une autre version est refusée avec un message clair) ;
//  - champs connus seulement : un champ inconnu (dont « __proto__ ») refuse le fichier ; un champ manquant aussi ;
//  - types, longueurs, nombres d'éléments et valeurs bornés ; énumérations (nature, modèle, type, portée, signataire,
//    jours, exceptions, visas) vérifiées ; coordonnées dans l'emprise de la commune ;
//  - la saisie reprise est RECONSTRUITE champ par champ, jamais copiée telle quelle ; les voies de la BD TOPO et du
//    relevé sont refaites d'après les référentiels chargés par la page (nom, classement, part en agglomération…) : le
//    fichier ne fournit que leur clé et leurs tronçons. Seules les voies tracées à la main gardent leur tracé.
// Les textes repris restent du texte : la page les affiche toujours échappés (esc, .value, textContent).
import { POSEURS, NATURES, MODELES, modele, SIGNATAIRES, JOURS, EXCEPTIONS, TYPES, VERSION_SAISIE, joliNom,
  REGIMES, NEUTRALISATIONS, MARCHES, SUPPRESSIONS, DEROGATIONS, PLUS, PLUS_PIETONS, plusVide } from './modeles.mjs';
import { SCHEMAS_ROUTES, MAX_SCHEMAS_LUS } from './schemas-routes.mjs';
import { SCHEMAS_COMMUNES, MAX_SCHEMAS_COMMUNE, MAX_SCHEMA_GUIDE } from './schemas-communes.mjs';
import { CODES_DEPARTEMENTS, MAX_DEPARTEMENTS } from './departements.mjs';
import { NATURES_ETAT, MODELES_ETAT, SIGNATAIRES_ETAT, CADRES, MESURES, ROLES, SENS, LIMITES_EX, CHAMPS_EXPLOITATION, CHAMPS_SEQUENCE, CHAMPS_MESURE, FACULTATIFS_EXPLOITATION, FACULTATIFS_SEQUENCE, ETAPES_CONVOI, MAX_ETAPES_CONVOI, FORMES_PM, GAMMES, CLASSES, OPERATIONS, MAX_MODIFICATIONS,
  FACULTATIFS_MESURE, CHAMPS_ROUTE, FACULTATIFS_ROUTE, POIDS, SOURCES_COLONNE, MAX_COLONNES, FORMULES, CHAMPS_REFERENCES, MAX_VISAS_LISTE, MAX_ANNEXES, MAX_ANNEXE_DATA_URL, CHAMPS_ANNEXE,
  ABROGATIONS, MAX_ARRETES_MODIFIES, nouvelleSignature, nouvellesReferences, TOUS_SENS } from './exploitation.mjs';
import { TYPES_PLAGE, PARTIES, MAX_PLAGES, MAX_FENETRES, CHAMPS_PLAGE } from './calendrier.mjs';
import { GENRES as GENRES_DEV, LIMITES_DEV, EMPRISE_FRANCE, nouvelleDeviationCarte } from './deviation-etat.mjs';

export const FORMAT_PROJET = 'infrabox-projet-arrete';
export const VERSION_PROJET = 1;
// Lot « fond » (22/12/2026) : les images jointes à un arrêté de l'État voyagent dans le projet (data URL) ; le texte
// reste borné à TAILLE_TEXTE, les images à MAX_ANNEXES × MAX_ANNEXE_DATA_URL en plus.
export const TAILLE_TEXTE = 512 * 1024;  // octets ; un projet ordinaire pèse de 2 à 20 Ko
export const TAILLE_MAX = TAILLE_TEXTE + MAX_ANNEXES * MAX_ANNEXE_DATA_URL;
export const AVERTISSEMENT_PROJET = 'Projet d’arrêté rédigé dans la maquette InfraCarto, sans valeur juridique. À reprendre dans la page « Rédiger et publier un arrêté de voirie » (bouton « Reprendre un projet »).';

// Bornes de la saisie : les mêmes que les champs de la page (attribut maxlength), vérifiées par les essais.
export const LIMITES = Object.freeze({
  numero: 60, abroge_numero: 300, nom_voie: 120, repere: 200, motif: 200, motif_travaux: 200, intitule: 200,
  tribunal: 200, signalisation_texte: 200, schema_guide: MAX_SCHEMA_GUIDE,
  // modèles du 23/12/2026 (lot « modèles »)
  voie_prioritaire: 300, cede_de: 120, cede_vers: 120, acte_numero: 60, acte_objet: 200, acte_partie: 120, motif_acte: 200,
  espace: 120, cheminement: 200, beneficiaire: 120, vehicules: 200, usage_derogation: 200, liste_emplacements: 40000,
  visa: 2000, considerant: 3000, article_libre: 6000,
  voies: 60, troncons: 500, points_trace: 2000, cles_releve: 20, dates: 366, plages: 12, visas_libres: 30,
  considerants: 50, considerants_ajoutes: 30, abroge: 50,
  // arrêté de l'État sur une route à PR (17/12/2026, js/exploitation.mjs)
  ex_court: LIMITES_EX.court, ex_moyen: LIMITES_EX.moyen, ex_long: LIMITES_EX.long, ex_pr: LIMITES_EX.pr,
  ex_routes: LIMITES_EX.routes, ex_sequences: LIMITES_EX.sequences, ex_mesures: LIMITES_EX.mesures, ex_intervenants: LIMITES_EX.intervenants, ex_diffusion: LIMITES_EX.diffusion,
});
const VISAS_CONNUS = ['cgct', 'route', 'signalisation', 'iisr', 'delegation', 'avis-rd', 'demande', 'acte-vise',
  'etat-route', 'etat-voirie', 'etat-1955', 'etat-1956', 'etat-rgc', 'etat-1982', 'etat-prefets', 'etat-dir', 'etat-nomination', 'etat-signalisation', 'etat-iisr', 'etat-coordination', 'etat-reseau',
  'etat-delegation', 'etat-subdelegation', 'etat-dossier', 'etat-demande'];
const ORIGINES = ['BD TOPO', 'relevé (point BAN)', 'relevé (sans tracé)', 'tracé'];
const PARAMETRES = {
  vitesse: 'nombre', duree_min: 'nombre', places: 'nombre', tonnage: 'nombre', gabarit: 'nombre',
  cotes: ['deux', 'pair', 'impair'], usage: ['livraison', 'pmr', 'recharge', 'taxi'], sens: ['A_TO_B', 'B_TO_A'],
  gabarit_type: ['hauteur', 'largeur'], regulation: ['', 'feux', 'piquets', 'priorite'],
  feries: 'booleen', disque: 'booleen',  // stationnement à durée limitée (23/12/2026)
  cycles: 'booleen', stationnement: 'booleen', fermeture: 'booleen',
  motif_travaux: 'texte', intitule: 'texte', exceptions: 'exceptions',
  // modèles du 23/12/2026 (lot « modèles »)
  regime: Object.keys(REGIMES), voie_prioritaire: 'texte', cede_de: 'texte', cede_vers: 'texte',
  neutralisation: Object.keys(NEUTRALISATIONS), largeur: 'nombre', depassement: 'booleen',
  marche_type: Object.keys(MARCHES), stat_de: 'heure', stat_a: 'heure',
  usage_supprime: Object.keys(SUPPRESSIONS), depose: 'booleen', espace: 'texte', cheminement: 'texte', liste_emplacements: 'texte',
  acte_numero: 'texte', acte_date: 'date', acte_objet: 'texte', acte_partie: 'texte', motif_acte: 'texte',
  beneficiaire: 'texte', interdiction_visee: Object.keys(DEROGATIONS), vehicules: 'texte', usage_derogation: 'texte',
};
const CHAMPS_SAISIE = ['version', 'autorite', 'exploitation', 'nature', 'modele', 'type', 'type_choisi', 'voies', 'portee', 'portion', 'emplacement', 'deviation',
  'deviation_sens', 'deviation_retour', 'periode', 'parametres', 'visas', 'considerants', 'article_libre', 'signataire', 'numero', 'abroge', 'verifie',
  'tribunal', 'signalisation_par', 'signalisation_texte', 'mesures_plus', 'schemas_joints', 'schema_guide'];
// Champs ajoutés le 17/12/2026 (déviation par sens, portion d'une voie de déviation) : facultatifs, pour qu'un projet
// enregistré avant se reprenne toujours.
// Champs ajoutés le 17/12/2026 au soir (autorité de l'État, route à PR) : facultatifs aussi ; absents = une commune.
// Champs ajoutés le 23/12/2026 (lots « communes » et « modèles », schémas joints ou cité) : facultatifs ; absents = vides, l'acte est celui d'avant.
const FACULTATIFS_SAISIE = new Set(['deviation_sens', 'deviation_retour', 'autorite', 'exploitation', 'tribunal', 'signalisation_par', 'signalisation_texte', 'mesures_plus', 'schemas_joints', 'schema_guide']);
const CHAMPS_VOIE = ['cle', 'nom', 'troncons', 'trace', 'origine', 'classement', 'urbain', 'cles_releve', 'sens_bdtopo', 'entre'];
const FACULTATIFS_VOIE = new Set(['entre']);
const CHAMPS_PERIODE = ['effet', 'date_effet', 'mode', 'dates', 'debut', 'heure_debut', 'fin', 'heure_fin', 'jours', 'plages', 'motif', 'fin_evenement', 'heure_effet'];
// fin liée à un événement (État, lot « fond » ; commune, lot « modèles ») et heure de prise d'effet (État) : facultatifs
const FACULTATIFS_PERIODE = new Set(['fin_evenement', 'heure_effet']);
const CHAMPS_PROJET = ['format', 'version', 'avertissement', 'enregistre_le', 'commune', 'etape', 'saisie'];
const FACULTATIFS_PROJET = new Set(['avertissement', 'enregistre_le']);

// ------------------------------------------------------------------------------------------------------------
// Fiche d'une voie d'après les référentiels (BD TOPO, puis relevé des arrêtés) : la même pour la page et la reprise.
// ------------------------------------------------------------------------------------------------------------
export function ficheVoie(cle, troncons, idx, releve) {
  const b = idx?.voies?.[cle];
  if (b) {
    const sens = (b.troncons || []).map(id => idx.troncons?.[id]?.s);
    return {
      cle, nom: joliNom(b.nom), troncons: troncons && troncons.length ? [...troncons] : null, trace: null, origine: 'BD TOPO',
      classement: b.classement ?? null, urbain: b.urbain ?? null, cles_releve: [...(b.cles_releve || [])],
      sens_bdtopo: sens.length && sens.every(x => x === 'direct' || x === 'inverse') ? 'unique' : sens.length && sens.every(x => x === 'double') ? 'double' : 'mixte',
    };
  }
  const r = releve?.voies?.[cle];
  if (r) return { cle, nom: joliNom(r.nom), troncons: null, trace: null, origine: r.geom?.type === 'Point' ? 'relevé (point BAN)' : 'relevé (sans tracé)', classement: r.classement || null, urbain: r.urbain ?? null, cles_releve: [], sens_bdtopo: 'mixte' };
  return null;
}

// Emprise de la commune (tronçons de la BD TOPO), élargie d'environ 5 km : un point au-delà n'est pas de la commune.
export function empriseCommune(idx) {
  let o = 180, e = -180, s = 90, n = -90;
  for (const t of Object.values(idx?.troncons || {})) for (const p of t.c || []) { o = Math.min(o, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); }
  return o <= e ? [o - 0.06, s - 0.045, e + 0.06, n + 0.045] : null;
}

// ------------------------------------------------------------------------------------------------------------
// Enregistrer
// ------------------------------------------------------------------------------------------------------------
export function projetVersJSON(s, { etape = 1, commune, date = new Date() } = {}) {
  return JSON.stringify({
    format: FORMAT_PROJET,
    version: VERSION_PROJET,
    avertissement: AVERTISSEMENT_PROJET,
    enregistre_le: date.toISOString(),
    commune: { insee: String(commune?.insee || ''), nom: String(commune?.nom || '') },
    etape: Number.isInteger(etape) ? Math.max(1, Math.min(6, etape)) : 1,
    saisie: s,
  }, null, 2);
}

// ------------------------------------------------------------------------------------------------------------
// Reprendre
// ------------------------------------------------------------------------------------------------------------
class Refus extends Error {}
const MAX_ERREURS = 8;
const estObjet = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
// Caractères de contrôle retirés des textes (tabulation et sauts de ligne gardés), comme pour le .docx.
const nettoyer = t => t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;  // forme seulement : une date impossible est signalée par les contrôles
const HEURE = /^\d{2}:\d{2}$/;

function lecteur(emprise) {
  const erreurs = [];
  const E = (chemin, message) => { erreurs.push(`${chemin} : ${message}`); if (erreurs.length >= MAX_ERREURS) throw new Refus(); return undefined; };
  // Objet aux champs connus ; tous requis sauf les facultatifs.
  function objet(v, chemin, champs, facultatifs = new Set()) {
    if (!estObjet(v)) return E(chemin, 'objet attendu');
    const inconnus = Object.keys(v).filter(k => !champs.includes(k));
    for (const k of inconnus.slice(0, 3)) E(chemin, `champ inconnu « ${k.slice(0, 40)} »`);
    for (const k of champs) if (!facultatifs.has(k) && !Object.prototype.hasOwnProperty.call(v, k)) E(chemin, `champ manquant « ${k} »`);
    return inconnus.length ? undefined : v;
  }
  const texte = (v, chemin, max, { vide = true } = {}) => {
    if (typeof v !== 'string') return E(chemin, 'texte attendu');
    if (v.length > max) return E(chemin, `texte de ${v.length} caractères (${max} au plus)`);
    if (!vide && !v.trim()) return E(chemin, 'texte vide');
    return nettoyer(v);
  };
  const booleen = (v, chemin) => (typeof v === 'boolean' ? v : E(chemin, 'vrai ou faux attendu'));
  const parmi = (v, chemin, liste, { nul = false } = {}) => (nul && v === null) || liste.includes(v) ? v : E(chemin, `valeur inconnue « ${String(v).slice(0, 40)} »`);
  const liste = (v, chemin, max, f) => {
    if (!Array.isArray(v)) return E(chemin, 'liste attendue');
    if (v.length > max) return E(chemin, `${v.length} éléments (${max} au plus)`);
    return v.map((x, i) => f(x, `${chemin}[${i}]`));
  };
  const nombre = (v, chemin, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : E(chemin, `nombre entre ${min} et ${max} attendu`));
  const date = (v, chemin) => (v === '' || (typeof v === 'string' && DATE.test(v)) ? v : E(chemin, 'date AAAA-MM-JJ attendue'));
  const heure = (v, chemin) => (v === '' || (typeof v === 'string' && HEURE.test(v)) ? v : E(chemin, 'heure hh:mm attendue'));
  const point = (v, chemin) => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every(x => typeof x === 'number' && Number.isFinite(x))) return E(chemin, 'point [longitude, latitude] attendu');
    const [o, s, e, n] = emprise || [-180, -90, 180, 90];
    if (v[0] < o || v[0] > e || v[1] < s || v[1] > n) return E(chemin, 'point hors de la commune');
    return [v[0], v[1]];
  };
  function voie(v, chemin) {
    if (!objet(v, chemin, CHAMPS_VOIE, FACULTATIFS_VOIE)) return undefined;
    const origine = parmi(v.origine, `${chemin}.origine`, ORIGINES);
    const r = {
      cle: texte(v.cle, `${chemin}.cle`, 200, { vide: false }),
      nom: texte(v.nom, `${chemin}.nom`, LIMITES.nom_voie, { vide: false }),
      troncons: v.troncons === null ? null : liste(v.troncons, `${chemin}.troncons`, LIMITES.troncons, (x, c) => texte(x, c, 40, { vide: false })),
      trace: null,
      origine,
      classement: v.classement === null ? null : texte(v.classement, `${chemin}.classement`, 60),
      urbain: v.urbain === null ? null : nombre(v.urbain, `${chemin}.urbain`, 0, 1),
      cles_releve: liste(v.cles_releve, `${chemin}.cles_releve`, LIMITES.cles_releve, (x, c) => texte(x, c, 200, { vide: false })),
      sens_bdtopo: parmi(v.sens_bdtopo, `${chemin}.sens_bdtopo`, ['unique', 'double', 'mixte']),
    };
    if (origine === 'tracé') {
      if (!objet(v.trace, `${chemin}.trace`, ['type', 'coordinates'])) return undefined;
      if (v.trace.type !== 'LineString') return E(`${chemin}.trace.type`, 'LineString attendu');
      const c = liste(v.trace.coordinates, `${chemin}.trace.coordinates`, LIMITES.points_trace, point);
      if (Array.isArray(c) && c.length < 2) return E(`${chemin}.trace`, 'au moins deux points');
      r.trace = { type: 'LineString', coordinates: c };
      if (v.troncons !== null) E(`${chemin}.troncons`, 'une voie tracée n’a pas de tronçon');
    } else if (v.trace !== null) E(`${chemin}.trace`, 'seule une voie tracée à la main a un tracé');
    if (origine !== 'BD TOPO' && origine !== 'tracé' && v.troncons !== null) E(`${chemin}.troncons`, 'seule une voie de la carte de l’IGN a des tronçons');
    if (Array.isArray(r.troncons) && !r.troncons.length) E(`${chemin}.troncons`, 'liste vide (null pour toute la voie)');
    // portion d'une voie de déviation : noms des deux carrefours (texte), et proposition automatique ou choix de l'agent
    if ('entre' in v) {
      if (objet(v.entre, `${chemin}.entre`, ['de', 'a', 'auto']))
        r.entre = { de: texte(v.entre.de, `${chemin}.entre.de`, LIMITES.nom_voie), a: texte(v.entre.a, `${chemin}.entre.a`, LIMITES.nom_voie), auto: booleen(v.entre.auto, `${chemin}.entre.auto`) };
      if (origine !== 'BD TOPO') E(`${chemin}.entre`, 'seule une voie de la carte de l’IGN se prend entre deux carrefours');
    }
    return r;
  }
  return { erreurs, E, objet, texte, booleen, parmi, liste, nombre, date, heure, point, voie };
}

// Schémas joints à l'arrêté d'une commune : identifiants du catalogue, sans doublon, trois au plus ; remis dans son ordre.
function lireSchemas(v, chemin, L) {
  const l = L.liste(v, chemin, MAX_SCHEMAS_COMMUNE, (id, c) => (SCHEMAS_COMMUNES.some(x => x.id === id) ? id : L.E(c, `schéma inconnu « ${String(id).slice(0, 40)} »`)));
  if (Array.isArray(l) && new Set(l).size !== l.length) return L.E(chemin, 'schéma en double');
  return Array.isArray(l) ? SCHEMAS_COMMUNES.map(x => x.id).filter(id => l.includes(id)) : l;
}

// Saisie reconstruite champ par champ.
function lireSaisie(v, L) {
  if (!L.objet(v, 'saisie', CHAMPS_SAISIE, FACULTATIFS_SAISIE)) return undefined;
  if (v.version !== VERSION_SAISIE) L.E('saisie.version', `version de saisie ${String(v.version).slice(0, 10)} (attendue : ${VERSION_SAISIE})`);
  const autorite = 'autorite' in v ? L.parmi(v.autorite, 'saisie.autorite', ['commune', 'etat']) : 'commune';
  const etat = autorite === 'etat';
  const m = v.modele === null ? null : modele(L.parmi(v.modele, 'saisie.modele', (etat ? MODELES_ETAT : MODELES).map(x => x.id)));
  const nature = L.parmi(v.nature, 'saisie.nature', (etat ? NATURES_ETAT : NATURES).map(x => x.id), { nul: true });
  if (m && nature !== m.nature) L.E('saisie.nature', `« ${String(nature)} » ne correspond pas au modèle « ${m.id} »`);
  const s = {
    version: VERSION_SAISIE,
    autorite,
    exploitation: null,
    nature,
    modele: m ? m.id : null,
    type: L.parmi(v.type, 'saisie.type', TYPES),
    type_choisi: L.booleen(v.type_choisi, 'saisie.type_choisi'),
    voies: L.liste(v.voies, 'saisie.voies', LIMITES.voies, L.voie),
    portee: L.parmi(v.portee, 'saisie.portee', ['voie', 'portion', 'emplacement']),
    portion: undefined, emplacement: undefined,
    deviation: L.liste(v.deviation, 'saisie.deviation', LIMITES.voies, L.voie),
    deviation_sens: { deux_sens: false, de: '', a: '' },
    deviation_retour: 'deviation_retour' in v ? L.liste(v.deviation_retour, 'saisie.deviation_retour', LIMITES.voies, L.voie) : [],
    periode: undefined, parametres: undefined, visas: undefined, considerants: undefined,
    article_libre: L.texte(v.article_libre, 'saisie.article_libre', LIMITES.article_libre),
    signataire: L.parmi(v.signataire, 'saisie.signataire', Object.keys(etat ? SIGNATAIRES_ETAT : SIGNATAIRES)),
    numero: L.texte(v.numero, 'saisie.numero', LIMITES.numero),
    abroge: L.liste(v.abroge, 'saisie.abroge', LIMITES.abroge, (x, c) => L.texte(x, c, LIMITES.abroge_numero, { vide: false })),
    verifie: false,
  };
  if (!etat) Object.assign(s, {
    tribunal: 'tribunal' in v ? L.texte(v.tribunal, 'saisie.tribunal', LIMITES.tribunal) : '',
    signalisation_par: 'signalisation_par' in v ? L.parmi(v.signalisation_par, 'saisie.signalisation_par', ['', ...Object.keys(POSEURS)]) : '',
    signalisation_texte: 'signalisation_texte' in v ? L.texte(v.signalisation_texte, 'saisie.signalisation_texte', LIMITES.signalisation_texte) : '',
    mesures_plus: plusVide(),
    schemas_joints: 'schemas_joints' in v ? lireSchemas(v.schemas_joints, 'saisie.schemas_joints', L) : [],
    schema_guide: 'schema_guide' in v ? L.texte(v.schema_guide, 'saisie.schema_guide', LIMITES.schema_guide) : '',
  });
  else for (const k of ['schemas_joints', 'schema_guide']) if (k in v) L.E(`saisie.${k}`, 'réservé à un arrêté de la commune');
  const plus = v.mesures_plus;
  if (etat && 'mesures_plus' in v) L.E('saisie.mesures_plus', 'réservé à un arrêté de la commune');
  else if ('mesures_plus' in v && L.objet(plus, 'saisie.mesures_plus', Object.keys(PLUS))) s.mesures_plus = {
    stationnement: L.booleen(plus.stationnement, 'saisie.mesures_plus.stationnement'),
    vitesse: plus.vitesse === '' ? '' : L.nombre(plus.vitesse, 'saisie.mesures_plus.vitesse', 0, 1e3),
    depassement: L.booleen(plus.depassement, 'saisie.mesures_plus.depassement'),
    pietons: L.parmi(plus.pietons, 'saisie.mesures_plus.pietons', PLUS_PIETONS),
  };
  if (m?.typeFixe && s.type !== m.typeFixe) L.E('saisie.type', `« ${m.typeFixe} » attendu pour ce modèle`);
  // la case « J'ai pris connaissance des points à vérifier » est à recocher : les contrôles ont pu changer depuis
  L.booleen(v.verifie, 'saisie.verifie');
  if (etat) s.exploitation = 'exploitation' in v ? lireExploitation(v.exploitation, L) : L.E('saisie.exploitation', 'champ manquant pour un arrêté de l’État');
  else if ('exploitation' in v && v.exploitation !== null) L.E('saisie.exploitation', 'réservé à un arrêté de l’État (null attendu)');
  if ('deviation_sens' in v && L.objet(v.deviation_sens, 'saisie.deviation_sens', ['deux_sens', 'de', 'a']))
    s.deviation_sens = { deux_sens: L.booleen(v.deviation_sens.deux_sens, 'saisie.deviation_sens.deux_sens'), de: L.texte(v.deviation_sens.de, 'saisie.deviation_sens.de', LIMITES.nom_voie), a: L.texte(v.deviation_sens.a, 'saisie.deviation_sens.a', LIMITES.nom_voie) };
  if (L.objet(v.portion, 'saisie.portion', ['de', 'a'])) s.portion = { de: L.texte(v.portion.de, 'saisie.portion.de', LIMITES.nom_voie), a: L.texte(v.portion.a, 'saisie.portion.a', LIMITES.nom_voie) };
  if (L.objet(v.emplacement, 'saisie.emplacement', ['point', 'repere']))
    s.emplacement = { point: v.emplacement.point === null ? null : L.point(v.emplacement.point, 'saisie.emplacement.point'), repere: L.texte(v.emplacement.repere, 'saisie.emplacement.repere', LIMITES.repere) };
  const p = v.periode;
  if (L.objet(p, 'saisie.periode', CHAMPS_PERIODE, FACULTATIFS_PERIODE)) {
    const jours = L.liste(p.jours, 'saisie.periode.jours', 7, (x, c) => L.parmi(x, c, JOURS));
    if (Array.isArray(jours) && new Set(jours).size !== jours.length) L.E('saisie.periode.jours', 'jour en double');
    s.periode = {
      effet: L.parmi(p.effet, 'saisie.periode.effet', ['publication', 'date']),
      date_effet: L.date(p.date_effet, 'saisie.periode.date_effet'),
      mode: L.parmi(p.mode, 'saisie.periode.mode', ['continu', 'jours', 'evenement']),
      dates: L.liste(p.dates, 'saisie.periode.dates', LIMITES.dates, (x, c) => (x === '' ? L.E(c, 'date vide') : L.date(x, c))),
      debut: L.date(p.debut, 'saisie.periode.debut'),
      heure_debut: L.heure(p.heure_debut, 'saisie.periode.heure_debut'),
      fin: L.date(p.fin, 'saisie.periode.fin'),
      heure_fin: L.heure(p.heure_fin, 'saisie.periode.heure_fin'),
      jours,
      plages: L.liste(p.plages, 'saisie.periode.plages', LIMITES.plages, (x, c) => (L.objet(x, c, ['de', 'a']) ? { de: L.heure(x.de, `${c}.de`), a: L.heure(x.a, `${c}.a`) } : undefined)),
      motif: L.texte(p.motif, 'saisie.periode.motif', LIMITES.motif),
      ...('fin_evenement' in p ? { fin_evenement: L.texte(p.fin_evenement, 'saisie.periode.fin_evenement', LIMITES.motif) } : {}),
      ...('heure_effet' in p ? { heure_effet: L.heure(p.heure_effet, 'saisie.periode.heure_effet') } : {}),
    };
  }
  if (estObjet(v.parametres)) {
    s.parametres = {};
    for (const [k, x] of Object.entries(v.parametres)) {
      const t = Object.hasOwn(PARAMETRES, k) ? PARAMETRES[k] : null, c = `saisie.parametres.${k.slice(0, 40)}`;
      if (!t) { L.E('saisie.parametres', `paramètre inconnu « ${k.slice(0, 40)} »`); continue; }
      s.parametres[k] = t === 'nombre' ? (x === '' ? '' : L.nombre(x, c, -1e9, 1e9))
        : t === 'booleen' ? L.booleen(x, c)
          : t === 'texte' ? L.texte(x, c, LIMITES[k])
          : t === 'date' ? L.date(x, c)
          : t === 'heure' ? L.heure(x, c)
            : t === 'exceptions' ? L.liste(x, c, Object.keys(EXCEPTIONS).length, (y, cc) => L.parmi(y, cc, Object.keys(EXCEPTIONS)))
              : L.parmi(x, c, t);
    }
  } else L.E('saisie.parametres', 'objet attendu');
  if (L.objet(v.visas, 'saisie.visas', ['retires', 'libres']))
    s.visas = {
      retires: L.liste(v.visas.retires, 'saisie.visas.retires', VISAS_CONNUS.length, (x, c) => L.parmi(x, c, VISAS_CONNUS)),
      libres: L.liste(v.visas.libres, 'saisie.visas.libres', LIMITES.visas_libres, (x, c) => L.texte(x, c, LIMITES.visa)),
    };
  const k = v.considerants;
  if (L.objet(k, 'saisie.considerants', ['modifies', 'retires', 'ajoutes'])) {
    const modifies = {};
    if (!estObjet(k.modifies)) L.E('saisie.considerants.modifies', 'objet attendu');
    else for (const [i, t] of Object.entries(k.modifies)) {
      if (!/^\d{1,2}$/.test(i) || Number(i) >= LIMITES.considerants) { L.E('saisie.considerants.modifies', `rang « ${i.slice(0, 20)} » inattendu`); continue; }
      modifies[String(Number(i))] = L.texte(t, `saisie.considerants.modifies.${i}`, LIMITES.considerant);
    }
    s.considerants = {
      modifies,
      retires: L.liste(k.retires, 'saisie.considerants.retires', LIMITES.considerants, (x, c) => (Number.isInteger(x) ? L.nombre(x, c, 0, LIMITES.considerants - 1) : L.E(c, 'rang entier attendu'))),
      ajoutes: L.liste(k.ajoutes, 'saisie.considerants.ajoutes', LIMITES.considerants_ajoutes, (x, c) => L.texte(x, c, LIMITES.considerant)),
    };
  }
  return s;
}

// Déviation de l'État tracée sur la carte (js/deviation-etat.mjs) : voies (clé, nom, genre, n°, tronçons de la BD TOPO,
// carrefours « entre … et … », lignes simplifiées, PR), un ou deux sens, libellé automatique ou retouché, plan joint.
// Les lignes sont gardées dans le projet (il se relit sans recharger la BD TOPO) : points en France métropolitaine,
// LIMITES_DEV.points au plus pour l'ensemble.
const CHAMPS_DEVIATION_CARTE = ['voies', 'retour', 'deux_sens', 'de', 'a', 'libelle_auto', 'plan_joint'];
const CHAMPS_VOIE_DEV = ['cle', 'nom', 'genre', 'numero', 'troncons', 'entre', 'lignes', 'pr'];
const CLEABS_TRONCON = /^TRONROUT\d{6,24}$/;
const PR_FORME = /^(\d{1,4}\+\d{1,4})?$/;
const FACULTATIFS_VOIE_DEV = new Set(['communes', 'contresens']);
function lireDeviationCarte(x, ch, L) {
  if (!L.objet(x, ch, CHAMPS_DEVIATION_CARTE)) return undefined;
  let points = 0;
  const [o, s, e, n] = EMPRISE_FRANCE;
  const point = (p, c) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) return L.E(c, 'point [longitude, latitude] attendu');
    if (p[0] < o || p[0] > e || p[1] < s || p[1] > n) return L.E(c, 'point hors de France métropolitaine');
    return [p[0], p[1]];
  };
  const ligne = (l, c) => {
    if (!Array.isArray(l) || l.length < 2) return L.E(c, 'ligne de deux points au moins attendue');
    points += l.length;
    if (points > LIMITES_DEV.points) return L.E(c, `plus de ${LIMITES_DEV.points} points en tout`);
    return l.map((p, i) => point(p, `${c}[${i}]`));
  };
  const voie = (v, c) => {
    if (!L.objet(v, c, [...CHAMPS_VOIE_DEV, ...FACULTATIFS_VOIE_DEV], FACULTATIFS_VOIE_DEV)) return undefined;
    const r = {
      cle: L.texte(v.cle, `${c}.cle`, LIMITES_DEV.cle, { vide: false }), nom: L.texte(v.nom, `${c}.nom`, LIMITES_DEV.nom, { vide: false }),
      genre: L.parmi(v.genre, `${c}.genre`, GENRES_DEV), numero: L.texte(v.numero, `${c}.numero`, LIMITES_DEV.numero),
      troncons: v.troncons === null ? null : L.liste(v.troncons, `${c}.troncons`, LIMITES_DEV.troncons, (t, k) => (typeof t === 'string' && CLEABS_TRONCON.test(t) ? t : L.E(k, 'tronçon de la carte de l’IGN attendu'))),
      entre: v.entre === null ? null : L.objet(v.entre, `${c}.entre`, ['de', 'a', 'auto'])
        ? { de: L.texte(v.entre.de, `${c}.entre.de`, LIMITES_DEV.nom), a: L.texte(v.entre.a, `${c}.entre.a`, LIMITES_DEV.nom), auto: L.booleen(v.entre.auto, `${c}.entre.auto`) } : undefined,
      lignes: L.liste(v.lignes, `${c}.lignes`, LIMITES_DEV.lignes, ligne),
      pr: L.objet(v.pr, `${c}.pr`, ['de', 'a']) ? { de: L.texte(v.pr.de, `${c}.pr.de`, LIMITES_DEV.pr), a: L.texte(v.pr.a, `${c}.pr.a`, LIMITES_DEV.pr) } : undefined,
      // facultatifs (décisions du 18/12/2026, après la première version du même jour) : communes traversées, contresens
      ...(v.communes !== undefined ? { communes: L.liste(v.communes, `${c}.communes`, LIMITES_DEV.communes, (t, k) => L.texte(t, k, LIMITES_DEV.nom, { vide: false })) } : {}),
      ...(v.contresens !== undefined ? { contresens: L.booleen(v.contresens, `${c}.contresens`) } : {}),
    };
    if (Array.isArray(r.troncons) && !r.troncons.length) L.E(`${c}.troncons`, 'liste vide (null pour toute la voie)');
    for (const k of ['de', 'a']) if (typeof r.pr?.[k] === 'string' && !PR_FORME.test(r.pr[k])) L.E(`${c}.pr.${k}`, 'PR de la forme « 12+500 » attendu');
    return r;
  };
  return {
    voies: L.liste(x.voies, `${ch}.voies`, LIMITES_DEV.voies, voie), retour: L.liste(x.retour, `${ch}.retour`, LIMITES_DEV.voies, voie),
    deux_sens: L.booleen(x.deux_sens, `${ch}.deux_sens`), de: L.texte(x.de, `${ch}.de`, LIMITES_EX.court), a: L.texte(x.a, `${ch}.a`, LIMITES_EX.court),
    libelle_auto: L.booleen(x.libelle_auto, `${ch}.libelle_auto`), plan_joint: L.booleen(x.plan_joint, `${ch}.plan_joint`),
  };
}

// Arrêté de l'État : route, PR, séquences de mesures, intervenants, diffusion ; reconstruit champ par champ.
function lireExploitation(v, L) {
  const c = 'saisie.exploitation';
  if (!L.objet(v, c, CHAMPS_EXPLOITATION, FACULTATIFS_EXPLOITATION)) return undefined;
  // champ facultatif (ajouté après le 17/12/2026) : sa valeur, ou celle d'une saisie neuve
  const opt = (o, k, ch, f, defaut) => (Object.hasOwn(o, k) ? f(o[k], `${ch}.${k}`) : defaut);
  const T = (x, ch, max) => L.texte(x, ch, max);
  const pr = (x, ch) => T(x, ch, LIMITES_EX.pr);
  const route = (r, ch) => (L.objet(r, ch, CHAMPS_ROUTE, FACULTATIFS_ROUTE) ? { route: T(r.route, `${ch}.route`, LIMITES_EX.court), de: T(r.de, `${ch}.de`, LIMITES_EX.court), vers: T(r.vers, `${ch}.vers`, LIMITES_EX.court),
    ...('pr_de' in r ? { pr_de: pr(r.pr_de, `${ch}.pr_de`) } : {}), ...('pr_a' in r ? { pr_a: pr(r.pr_a, `${ch}.pr_a`) } : {}),
    ...('sens' in r ? { sens: L.parmi(r.sens, `${ch}.sens`, ['', ...TOUS_SENS]) } : {}) } : undefined);
  const mesure = (m, ch) => {
    if (!L.objet(m, ch, CHAMPS_MESURE, FACULTATIFS_MESURE)) return undefined;
    const type = L.parmi(m.type, `${ch}.type`, Object.keys(MESURES));
    const d = MESURES[type];
    const valeur = d?.valeur === 'nombre' ? (m.valeur === '' ? '' : L.nombre(m.valeur, `${ch}.valeur`, 0, 1000))
      : Array.isArray(d?.valeur) ? L.parmi(m.valeur, `${ch}.valeur`, d.valeur)
        : (m.valeur === '' || typeof m.valeur === 'string' ? T(m.valeur, `${ch}.valeur`, LIMITES_EX.long) : L.E(`${ch}.valeur`, 'texte attendu'));
    return { type, pr_de: pr(m.pr_de, `${ch}.pr_de`), pr_a: pr(m.pr_a, `${ch}.pr_a`), valeur, precision: T(m.precision, `${ch}.precision`, LIMITES_EX.long),
      ...('poids' in m ? { poids: L.parmi(m.poids, `${ch}.poids`, ['', ...Object.keys(POIDS)]) } : {}),
      ...('cellules' in m ? { cellules: L.liste(m.cellules, `${ch}.cellules`, MAX_COLONNES, (x, k) => T(x, k, LIMITES_EX.moyen)) } : {}),
      // lot « ergonomie » : échangeur ou bretelle, déviation propre à la fermeture
      ...('echangeur' in m ? { echangeur: T(m.echangeur, `${ch}.echangeur`, LIMITES_EX.court) } : {}),
      ...('deviation' in m ? { deviation: T(m.deviation, `${ch}.deviation`, LIMITES_EX.moyen) } : {}) };
  };
  const sequence = (q, ch) => {
    if (!L.objet(q, ch, CHAMPS_SEQUENCE, FACULTATIFS_SEQUENCE)) return undefined;
    return {
      titre: T(q.titre, `${ch}.titre`, LIMITES_EX.court), route: T(q.route, `${ch}.route`, LIMITES_EX.court), sens: L.parmi(q.sens, `${ch}.sens`, TOUS_SENS),
      debut: L.date(q.debut, `${ch}.debut`), heure_debut: L.heure(q.heure_debut, `${ch}.heure_debut`), fin: L.date(q.fin, `${ch}.fin`), heure_fin: L.heure(q.heure_fin, `${ch}.heure_fin`),
      nuit_de: L.heure(q.nuit_de, `${ch}.nuit_de`), nuit_a: L.heure(q.nuit_a, `${ch}.nuit_a`),
      mesures: L.liste(q.mesures, `${ch}.mesures`, LIMITES_EX.mesures, mesure),
      tableau: opt(q, 'tableau', ch, L.booleen, false),
      jours: opt(q, 'jours', ch, (x, k) => { const l = L.liste(x, k, 7, (j, kk) => L.parmi(j, kk, JOURS)); return Array.isArray(l) && new Set(l).size !== l.length ? L.E(k, 'jour en double') : l; }, []),
      hors_feries: opt(q, 'hors_feries', ch, L.booleen, false),
      colonnes: opt(q, 'colonnes', ch, (x, k) => L.liste(x, k, MAX_COLONNES, (c, kk) => (L.objet(c, kk, ['titre', 'source'])
        ? { titre: T(c.titre, `${kk}.titre`, LIMITES_EX.court), source: L.parmi(c.source, `${kk}.source`, Object.keys(SOURCES_COLONNE)) } : undefined)), []),
      ...('plage' in q ? { plage: typeof q.plage === 'string' && /^(P\d{1,3})?$/.test(q.plage) ? q.plage : L.E(`${ch}.plage`, 'identifiant de plage « P1 » attendu') } : {}),
    };
  };
  const intervenant = (x, ch) => (L.objet(x, ch, ['role', 'denomination', 'coordonnees', 'responsable', 'telephone'], new Set(['responsable', 'telephone']))
    ? { role: L.parmi(x.role, `${ch}.role`, Object.keys(ROLES)), denomination: T(x.denomination, `${ch}.denomination`, LIMITES_EX.moyen), coordonnees: T(x.coordonnees, `${ch}.coordonnees`, LIMITES_EX.moyen),
      ...('responsable' in x ? { responsable: T(x.responsable, `${ch}.responsable`, LIMITES_EX.court) } : {}), ...('telephone' in x ? { telephone: T(x.telephone, `${ch}.telephone`, 30) } : {}) } : undefined);
  const arreteModifie = (x, ch) => (L.objet(x, ch, ['autorite', 'numero', 'date', 'objet']) ? {
    autorite: T(x.autorite, `${ch}.autorite`, LIMITES_EX.court), numero: T(x.numero, `${ch}.numero`, LIMITES_EX.court), date: L.date(x.date, `${ch}.date`), objet: T(x.objet, `${ch}.objet`, LIMITES_EX.moyen) } : undefined);
  const diffusion = L.objet(v.diffusion, `${c}.diffusion`, ['execution', 'information']) ? {
    execution: L.liste(v.diffusion.execution, `${c}.diffusion.execution`, LIMITES_EX.diffusion, (x, ch) => T(x, ch, LIMITES_EX.moyen)),
    information: L.liste(v.diffusion.information, `${c}.diffusion.information`, LIMITES_EX.diffusion, (x, ch) => T(x, ch, LIMITES_EX.moyen)),
  } : undefined;
  return {
    service: T(v.service, `${c}.service`, LIMITES_EX.moyen), prefet: T(v.prefet, `${c}.prefet`, LIMITES_EX.moyen), fait_a: T(v.fait_a, `${c}.fait_a`, LIMITES_EX.court),
    proposition: T(v.proposition, `${c}.proposition`, LIMITES_EX.moyen), tribunal: T(v.tribunal, `${c}.tribunal`, LIMITES_EX.moyen),
    cadre: L.parmi(v.cadre, `${c}.cadre`, Object.keys(CADRES)), objet: T(v.objet, `${c}.objet`, LIMITES_EX.moyen),
    routes: L.liste(v.routes, `${c}.routes`, LIMITES_EX.routes, route),
    pr_de: pr(v.pr_de, `${c}.pr_de`), pr_a: pr(v.pr_a, `${c}.pr_a`), sens: L.parmi(v.sens, `${c}.sens`, TOUS_SENS),
    communes: T(v.communes, `${c}.communes`, LIMITES_EX.moyen),
    sequences: L.liste(v.sequences, `${c}.sequences`, LIMITES_EX.sequences, sequence),
    deviation: T(v.deviation, `${c}.deviation`, LIMITES_EX.long), information: T(v.information, `${c}.information`, LIMITES_EX.long),
    // déviation tracée sur la carte (18/12/2026) ; un projet d'avant s'ouvre sans tracé, son texte libre gardé tel quel
    deviation_carte: opt(v, 'deviation_carte', c, (x, ch) => lireDeviationCarte(x, ch, L), { ...nouvelleDeviationCarte(), libelle_auto: !String(v.deviation ?? '').trim() }),
    signalisation: T(v.signalisation, `${c}.signalisation`, LIMITES_EX.moyen), schemas: T(v.schemas, `${c}.schemas`, LIMITES_EX.moyen), guide: T(v.guide, `${c}.guide`, LIMITES_EX.moyen),
    plan_joint: opt(v, 'plan_joint', c, L.booleen, true),
    formulaire: opt(v, 'formulaire', c, L.booleen, false),
    rgc: opt(v, 'rgc', c, (x, ch) => L.liste(x, ch, LIMITES_EX.routes, (r, k) => T(r, k, LIMITES_EX.court)), []),
    rgc_non: opt(v, 'rgc_non', c, (x, ch) => L.liste(x, ch, LIMITES_EX.routes, (r, k) => T(r, k, LIMITES_EX.court)), []),
    modificatif: opt(v, 'modificatif', c, (x, ch) => (x === null ? null : L.objet(x, ch, ['autorite', 'numero', 'date', 'objet', 'modifications', 'autres'], new Set(['autres'])) ? {
      autorite: T(x.autorite, `${ch}.autorite`, LIMITES_EX.court), numero: T(x.numero, `${ch}.numero`, LIMITES_EX.court), date: L.date(x.date, `${ch}.date`),
      objet: T(x.objet, `${ch}.objet`, LIMITES_EX.moyen),
      modifications: L.liste(x.modifications, `${ch}.modifications`, MAX_MODIFICATIONS, (y, k) => (L.objet(y, k, ['article', 'operation', 'ancien', 'texte', 'cible'], new Set(['cible'])) ? {
        article: T(y.article, `${k}.article`, 20), operation: L.parmi(y.operation, `${k}.operation`, Object.keys(OPERATIONS)),
        ancien: T(y.ancien, `${k}.ancien`, LIMITES_EX.long), texte: T(y.texte, `${k}.texte`, LIMITES_EX.long),
        ...('cible' in y ? { cible: Number.isInteger(y.cible) ? L.nombre(y.cible, `${k}.cible`, 0, MAX_ARRETES_MODIFIES - 1) : L.E(`${k}.cible`, 'rang entier attendu') } : {}) } : undefined)),
      ...('autres' in x ? { autres: L.liste(x.autres, `${ch}.autres`, MAX_ARRETES_MODIFIES - 1, arreteModifie) } : {}),
    } : undefined), null),
    // Lot « fond » (22/12/2026)
    signature: opt(v, 'signature', c, (x, ch) => (L.objet(x, ch, ['fonction', 'formule', 'genre']) ? {
      fonction: T(x.fonction, `${ch}.fonction`, LIMITES_EX.moyen), formule: L.parmi(x.formule, `${ch}.formule`, ['', ...Object.keys(FORMULES)]), genre: L.parmi(x.genre, `${ch}.genre`, ['', 'f', 'm']) } : undefined), nouvelleSignature()),
    references: opt(v, 'references', c, (x, ch) => (L.objet(x, ch, CHAMPS_REFERENCES) ? Object.fromEntries(CHAMPS_REFERENCES.map(k => [k, T(x[k], `${ch}.${k}`, LIMITES_EX.moyen)])) : undefined), nouvellesReferences()),
    visas_liste: opt(v, 'visas_liste', c, (x, ch) => (x === null ? null : L.liste(x, ch, MAX_VISAS_LISTE, (y, k) => (L.objet(y, k, ['id', 'texte'])
      ? { id: typeof y.id === 'string' && /^[a-z0-9-]{1,40}$/.test(y.id) ? y.id : L.E(`${k}.id`, 'identifiant de visa illisible'), texte: T(y.texte, `${k}.texte`, LIMITES.visa) } : undefined))), null),
    annexes: opt(v, 'annexes', c, (x, ch) => L.liste(x, ch, MAX_ANNEXES, (y, k) => {
      if (!L.objet(y, k, CHAMPS_ANNEXE)) return undefined;
      const donnees = typeof y.donnees === 'string' && y.donnees.length <= MAX_ANNEXE_DATA_URL && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(y.donnees) ? y.donnees : L.E(`${k}.donnees`, 'image PNG ou JPEG (data URL) attendue, 1,5 Mo au plus');
      return { nom: T(y.nom, `${k}.nom`, LIMITES_EX.court), legende: T(y.legende, `${k}.legende`, LIMITES_EX.moyen), place: T(y.place, `${k}.place`, LIMITES_EX.court), donnees,
        largeur: L.nombre(y.largeur, `${k}.largeur`, 1, 10000), hauteur: L.nombre(y.hauteur, `${k}.hauteur`, 1, 10000) };
    }), []),
    titres: opt(v, 'titres', c, (x, ch) => {
      if (!estObjet(x)) return L.E(ch, 'objet attendu');
      const e = Object.entries(x);
      if (e.length > 40) return L.E(ch, `${e.length} intitulés (40 au plus)`);
      return Object.fromEntries(e.map(([k, t]) => [L.texte(k, `${ch} (clé)`, LIMITES_EX.court), T(t, `${ch}.${k.slice(0, 40)}`, LIMITES_EX.court)]));
    }, {}),
    abrogation: opt(v, 'abrogation', c, (x, ch) => L.parmi(x, ch, Object.keys(ABROGATIONS)), 'abroge-remplace'),
    signalisation_article: opt(v, 'signalisation_article', c, (x, ch) => (x === null ? null : L.booleen(x, ch)), null),
    // Lot « ergonomie » (22/12/2026) : calendrier des plages ; période fixée à la main
    plages: opt(v, 'plages', c, (x, ch) => {
      const l = L.liste(x, ch, MAX_PLAGES, (p, k) => (L.objet(p, k, CHAMPS_PLAGE) ? {
        id: typeof p.id === 'string' && /^P\d{1,3}$/.test(p.id) ? p.id : L.E(`${k}.id`, 'identifiant « P1 » attendu'),
        type: L.parmi(p.type, `${k}.type`, Object.keys(TYPES_PLAGE)),
        fenetres: L.liste(p.fenetres, `${k}.fenetres`, MAX_FENETRES, (f, kf) => (L.objet(f, kf, ['du', 'au']) ? { du: L.date(f.du, `${kf}.du`), au: L.date(f.au, `${kf}.au`) } : undefined)),
        de: L.heure(p.de, `${k}.de`), a: L.heure(p.a, `${k}.a`),
        jours: (() => { const j = L.liste(p.jours, `${k}.jours`, 7, (y, kj) => L.parmi(y, kj, JOURS)); return Array.isArray(j) && new Set(j).size !== j.length ? L.E(`${k}.jours`, 'jour en double') : j; })(),
        hors_feries: L.booleen(p.hors_feries, `${k}.hors_feries`), partie: L.parmi(p.partie, `${k}.partie`, Object.keys(PARTIES)),
      } : undefined));
      return Array.isArray(l) && new Set(l.map(p => p?.id)).size !== l.length ? L.E(ch, 'identifiant de plage en double') : l;
    }, []),
    periode_manuelle: opt(v, 'periode_manuelle', c, L.booleen, false),
    departements: opt(v, 'departements', c, (x, ch) => { const l = L.liste(x, ch, MAX_DEPARTEMENTS, (d, k) => L.parmi(d, k, CODES_DEPARTEMENTS)); return l && [...new Set(l)]; }, []),
    report: opt(v, 'report', c, (x, ch) => (L.objet(x, ch, ['actif', 'jusqu_au', 'aleas', 'decision']) ? {
      actif: L.booleen(x.actif, `${ch}.actif`), jusqu_au: L.date(x.jusqu_au, `${ch}.jusqu_au`), aleas: L.booleen(x.aleas, `${ch}.aleas`),
      decision: T(x.decision, `${ch}.decision`, LIMITES_EX.moyen),
    } : undefined), { actif: false, jusqu_au: '', aleas: false, decision: '' }),
    gamme: opt(v, 'gamme', c, (x, ch) => L.parmi(x, ch, ['', ...Object.keys(GAMMES)]), ''),
    classe: opt(v, 'classe', c, (x, ch) => L.parmi(x, ch, ['', ...Object.keys(CLASSES)]), ''),
    demande: opt(v, 'demande', c, (x, ch) => (L.objet(x, ch, ['personne_morale', 'raison_sociale', 'forme', 'date']) ? {
      personne_morale: L.booleen(x.personne_morale, `${ch}.personne_morale`), raison_sociale: T(x.raison_sociale, `${ch}.raison_sociale`, LIMITES_EX.court),
      forme: L.parmi(x.forme, `${ch}.forme`, ['', ...Object.keys(FORMES_PM)]), date: L.date(x.date, `${ch}.date`),
    } : undefined), { personne_morale: false, raison_sociale: '', forme: '', date: '' }),
    procedure: opt(v, 'procedure', c, (x, ch) => L.liste(x, ch, MAX_ETAPES_CONVOI, (e, k) => {
      if (!L.objet(e, k, ['type', 'valeur', 'precision'])) return undefined;
      const type = L.parmi(e.type, `${k}.type`, Object.keys(ETAPES_CONVOI)), d = ETAPES_CONVOI[type];
      const valeur = d?.valeur === 'nombre' ? (e.valeur === '' ? '' : L.nombre(e.valeur, `${k}.valeur`, 0, 1000))
        : Array.isArray(d?.valeur) ? L.parmi(e.valeur, `${k}.valeur`, d.valeur) : (e.valeur === '' ? '' : L.E(`${k}.valeur`, 'vide attendu'));
      return { type, valeur, precision: T(e.precision, `${k}.precision`, LIMITES_EX.moyen) };
    }), []),
    schemas_joints: opt(v, 'schemas_joints', c, (x, ch) => {
      const l = L.liste(x, ch, MAX_SCHEMAS_LUS, (id, k) => L.parmi(id, k, SCHEMAS_ROUTES.map(y => y.id)));
      return Array.isArray(l) && new Set(l).size !== l.length ? L.E(ch, 'schéma en double') : l;
    }, []),
    intervenants: L.liste(v.intervenants, `${c}.intervenants`, LIMITES_EX.intervenants, intervenant),
    tableaux_intervenants: opt(v, 'tableaux_intervenants', c, L.booleen, false),
    dossier: T(v.dossier, `${c}.dossier`, LIMITES_EX.moyen),
    responsabilite: L.booleen(v.responsabilite, `${c}.responsabilite`), crs: L.booleen(v.crs, `${c}.crs`),
    diffusion,
  };
}

// Voies de la saisie reprises des référentiels : clé connue, tronçons de cette voie ; fiche refaite (nom, classement…).
function voiesDeReference(liste, chemin, refs, L) {
  return liste.map((v, i) => {
    if (v.origine === 'tracé') return v;
    const c = `${chemin}[${i}]`;
    if (v.origine === 'BD TOPO') {
      if (!refs.idx) return v;  // voies non chargées : la forme seule a été vérifiée
      const b = refs.idx.voies?.[v.cle];
      if (!b) return L.E(`${c}.cle`, `voie « ${v.cle.slice(0, 60)} » absente des voies chargées pour la commune`);
      if (v.troncons) {
        const siens = new Set(b.troncons);
        const etrangers = v.troncons.filter(id => !siens.has(id));
        if (etrangers.length) return L.E(`${c}.troncons`, `${etrangers.length} tronçon(s) n’appartiennent pas à cette voie`);
        if (new Set(v.troncons).size !== v.troncons.length) return L.E(`${c}.troncons`, 'tronçon en double');
      }
      const f = ficheVoie(v.cle, v.troncons, refs.idx, refs.releve);
      if (v.entre) f.entre = { ...v.entre };
      return f;
    }
    if (!refs.releve) return v;  // arrêtés existants non chargés : la forme seule a été vérifiée
    if (refs.idx?.voies?.[v.cle] || !refs.releve.voies?.[v.cle]) return L.E(`${c}.cle`, `voie « ${v.cle.slice(0, 60)} » absente des arrêtés relevés`);
    return ficheVoie(v.cle, null, refs.idx, refs.releve);
  });
}

/**
 * Lit un fichier de projet. texte : contenu du fichier (chaîne).
 * options : { commune: {insee, nom}, idx: voies de la commune (facultatif), releve: arrêtés relevés (facultatif) }.
 * Renvoie { ok: true, saisie, etape, enregistre_le } ou { ok: false, message, erreurs: [..] } ; ne lève jamais.
 */
export function lireProjet(texte, { commune = null, idx = null, releve = null } = {}) {
  const refus = (message, erreurs = []) => ({ ok: false, message, erreurs });
  if (typeof texte !== 'string') return refus('Fichier illisible.');
  if (texte.length > TAILLE_MAX) return refus(`Fichier trop gros (${Math.round(texte.length / 1024)} Ko ; ${Math.round(TAILLE_MAX / 1024)} Ko au plus) : ce n’est pas un projet enregistré par la maquette.`);
  let doc;
  try { doc = JSON.parse(texte.replace(/^﻿/, '')); } catch { return refus('Ce fichier n’est pas un projet lisible : il est abîmé ou incomplet.'); }
  if (!estObjet(doc)) return refus('Ce fichier n’est pas un projet d’arrêté InfraCarto : son contenu est inattendu.');
  // hors images jointes, le texte reste borné comme avant (TAILLE_TEXTE)
  const images = doc.saisie?.exploitation?.annexes;
  const poidsImages = Array.isArray(images) ? images.reduce((n, x) => n + (typeof x?.donnees === 'string' ? x.donnees.length : 0), 0) : 0;
  if (texte.length - poidsImages > TAILLE_TEXTE) return refus(`Fichier trop gros (${Math.round((texte.length - poidsImages) / 1024)} Ko hors images ; ${TAILLE_TEXTE / 1024} Ko au plus) : ce n’est pas un projet enregistré par la maquette.`);
  if (doc.format !== FORMAT_PROJET) return refus(`Ce fichier n’est pas un projet d’arrêté InfraCarto : il vient d’un autre outil.`);
  if (!Number.isInteger(doc.version) || doc.version < 1) return refus('N° de version du format illisible : fichier abîmé.');
  if (doc.version > VERSION_PROJET) return refus(`Projet enregistré par une version plus récente de la maquette (format n° ${doc.version}) : cette page ne lit que le format n° ${VERSION_PROJET}.`);
  const L = lecteur(idx ? empriseCommune(idx) : null);
  let saisie, etape;
  try {
    if (!L.objet(doc, 'projet', CHAMPS_PROJET, FACULTATIFS_PROJET)) throw new Refus();
    if ('avertissement' in doc) L.texte(doc.avertissement, 'projet.avertissement', 1000);
    if ('enregistre_le' in doc && (typeof doc.enregistre_le !== 'string' || doc.enregistre_le.length > 40 || Number.isNaN(Date.parse(doc.enregistre_le)))) L.E('projet.enregistre_le', 'date d’enregistrement illisible');
    if (L.objet(doc.commune, 'projet.commune', ['insee', 'nom'])) {
      L.texte(doc.commune.nom, 'projet.commune.nom', 100);
      if (typeof doc.commune.insee !== 'string' || !/^\d[\dAB]\d{3}$/.test(doc.commune.insee)) L.E('projet.commune.insee', 'code INSEE illisible');
      else if (commune && doc.commune.insee !== commune.insee)
        // la page ouvre alors cette commune et relit le projet (23/12/2026)
        return { ...refus(`Projet d’une autre commune (${String(doc.commune.nom).slice(0, 60)}, ${doc.commune.insee}) : cette page ne connaît que ${commune.nom} (${commune.insee}).`), autre_commune: { insee: doc.commune.insee, nom: String(doc.commune.nom).slice(0, 100) } };
    }
    etape = Number.isInteger(doc.etape) && doc.etape >= 1 && doc.etape <= 6 ? doc.etape : L.E('projet.etape', 'étape de 1 à 6 attendue');
    saisie = lireSaisie(doc.saisie, L);
    if (saisie && Array.isArray(saisie.voies) && Array.isArray(saisie.deviation) && Array.isArray(saisie.deviation_retour) && !L.erreurs.length) {
      const refs = { idx, releve };
      saisie.voies = voiesDeReference(saisie.voies, 'saisie.voies', refs, L);
      saisie.deviation = voiesDeReference(saisie.deviation, 'saisie.deviation', refs, L);
      saisie.deviation_retour = voiesDeReference(saisie.deviation_retour, 'saisie.deviation_retour', refs, L);
    }
  } catch (e) {
    if (!(e instanceof Refus)) return refus('Fichier illisible : structure inattendue.');
  }
  if (L.erreurs.length || !saisie) {
    const n = L.erreurs.length;
    return refus(`Fichier refusé : ${n ? `${n >= MAX_ERREURS ? `au moins ${n}` : n} valeur${n > 1 ? 's' : ''} inattendue${n > 1 ? 's' : ''}` : 'structure inattendue'}. Le projet en cours n’est pas modifié.`, L.erreurs);
  }
  return { ok: true, saisie, etape, enregistre_le: typeof doc.enregistre_le === 'string' ? doc.enregistre_le : null };
}
