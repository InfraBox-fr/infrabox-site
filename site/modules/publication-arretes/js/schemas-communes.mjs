// Schémas de principe à joindre aux arrêtés d'une commune (23/12/2026) : le catalogue, ce qui est proposé pour un modèle
// d'arrêté, la phrase de l'article sur la signalisation et la légende de l'annexe. Pur : ni page, ni réseau.
//
// Les dessins sont dans quatre familles : schemas-rue, schemas-pietons et schemas-carrefours, faites avec
// dessin-chantier.mjs, et schemas-bidirectionnelles, partagée avec le service routier (schemas-routes.mjs). Une entrée :
// { id, titre, resume, panneaux: [codes], pied?, propose: (modele, p, saisie?) => bool, va?: (modele, p) => bool, dessin: (o) => SVG } ;
// o.vitesse : la limite de vitesse de l'arrêté, en texte ('30', '50'…), ou '' s'il n'en fixe pas (le panneau B14 suit) ;
// o.depassement : l'arrêté interdit-il de dépasser ? (true : B3 ; 'pl' : B3a, poids lourds ; false : aucun ; le B31 suit).
// Ce module n'importe pas modeles.mjs, qui l'importe.
import { feuille } from './dessin-chantier.mjs';
import { SCHEMAS_RUE } from './schemas-rue.mjs';
import { SCHEMAS_PIETONS } from './schemas-pietons.mjs';
import { SCHEMAS_CARREFOURS } from './schemas-carrefours.mjs';
import { SCHEMAS_BIDIRECTIONNELLES } from './schemas-bidirectionnelles.mjs';

// Routes à double sens hors agglomération : deux propositions, prudentes ; les autres se choisissent dans la liste.
// propose lit aussi la saisie (3e argument ; sans elle, rien n'est proposé). va : les arrêtés auxquels le schéma convient sans
// y être proposé, pour le contrôle d'un schéma joint (schemaInadapte).
const horsAgglomeration = s => (s?.voies || []).some(v => typeof v.urbain === 'number' && v.urbain < 0.5);
const ROUTES = {
  accotement: { propose: (modele, p, s) => modele === 'trav-neutralisee' && (!p?.neutralisation || p.neutralisation === 'retrecie') && horsAgglomeration(s) },
  'alternat-carrefour': { va: (modele, p) => modele === 'trav-alternee' && ['feux', ''].includes(p?.regulation || '') },
  'deviation-poids-lourds': { propose: (modele, p, s) => modele === 'poids' && s?.type === 'temporaire', va: modele => modele === 'poids' },
};
const SCHEMAS_DE_ROUTE = SCHEMAS_BIDIRECTIONNELLES.map(x => ({ ...x, propose: () => false, ...ROUTES[x.id] }));

export const FAMILLES_SCHEMAS = [
  { id: 'rue', titre: 'Chantier sur la rue et circulation alternée', schemas: SCHEMAS_RUE },
  { id: 'pietons', titre: 'Piétons, vélos et stationnement', schemas: SCHEMAS_PIETONS },
  { id: 'carrefours', titre: 'Carrefours, rues barrées et déviations', schemas: SCHEMAS_CARREFOURS },
  { id: 'routes', titre: 'Routes à double sens, hors agglomération', schemas: SCHEMAS_DE_ROUTE },
];
export const SCHEMAS_COMMUNES = FAMILLES_SCHEMAS.flatMap(f => f.schemas);
export const MAX_SCHEMAS_COMMUNE = 3;
export const MAX_SCHEMA_GUIDE = 120;       // signes du « schéma cité d'un guide »
const familleDe = id => FAMILLES_SCHEMAS.find(f => f.schemas.some(x => x.id === id))?.id || null;

export const schemaCommune = id => SCHEMAS_COMMUNES.find(x => x.id === id) || null;
export const svgSchemaCommune = (id, o = {}) => { const x = schemaCommune(id); return x ? feuille(x.titre, x.dessin(o), x.pied) : ''; };
// Vitesse fixée par l'arrêté : le réglage du modèle s'il en a un, sinon la mesure ajoutée ; '' si la vitesse n'est pas limitée.
export function vitesseSchemas(s) {
  const p = s?.parametres || {}, v = Number(Object.hasOwn(p, 'vitesse') ? p.vitesse : s?.mesures_plus?.vitesse);
  return Number.isInteger(v) && v > 0 ? String(v) : '';
}

// Ce que les dessins prennent à l'arrêté : aucun panneau d'interdiction que l'arrêté ne prévoit pas.
export const optionsSchemas = s => ({ vitesse: vitesseSchemas(s), depassement: !!(Object.hasOwn(s?.parametres || {}, 'depassement') ? s.parametres.depassement : s?.mesures_plus?.depassement) });

// Modèles d'arrêté auxquels des schémas se joignent : chantiers, manifestation, marché, piétons, et l'interdiction aux poids
// lourds si elle est temporaire (la signalisation dessinée est celle d'un chantier). Pour les autres, un choix déjà fait
// reste dans la saisie (on peut revenir au modèle), mais l'acte n'en dit rien.
export const MODELES_A_SCHEMAS = ['trav-alternee', 'trav-neutralisee', 'trav-barree', 'trav-stationnement', 'manif', 'marche', 'pietons', 'poids'];
export const accepteSchemas = s => !!s && s.autorite !== 'etat' && MODELES_A_SCHEMAS.includes(s.modele) && (s.modele !== 'poids' || s.type === 'temporaire');

// Schémas proposés pour la saisie, dans l'ordre du catalogue (identifiants). Proposés seulement : rien n'est coché d'office.
export const schemasCommuneProposes = s => (accepteSchemas(s) ? SCHEMAS_COMMUNES.filter(x => x.propose(s.modele, s.parametres || {}, s)).map(x => x.id) : []);

// Liste lue dans un brouillon : identifiants connus, sans doublon, dans l'ordre du catalogue, trois au plus.
export const normaliserSchemas = l => (Array.isArray(l) ? SCHEMAS_COMMUNES.map(x => x.id).filter(id => l.includes(id)).slice(0, MAX_SCHEMAS_COMMUNE) : []);
// Ce que l'acte porte : les schémas joints, et la référence citée sans sa ponctuation finale.
export const schemasJoints = s => (accepteSchemas(s) ? normaliserSchemas(s.schemas_joints) : []);
export const guideCite = s => (accepteSchemas(s) ? String(s.schema_guide || '').replace(/\s+/g, ' ').trim().replace(/[\s.;,:]+$/, '') : '');

// Cocher ou décocher un schéma : la nouvelle liste, ou null si trois sont déjà joints.
export function basculerSchema(liste, id, coche) {
  const l = normaliserSchemas(liste).filter(x => x !== id);
  if (!coche) return l;
  return l.length >= MAX_SCHEMAS_COMMUNE ? null : normaliserSchemas([...l, id]);
}

// Phrase de l'article sur la signalisation ; '' sans schéma joint ni cité.
export function phraseSchemas(s) {
  const n = schemasJoints(s).length, guide = guideCite(s);
  if (!n && !guide) return '';
  const sujet = `La signalisation${s.type === 'temporaire' ? ' temporaire' : ''}`;
  if (!n) return `${sujet} est établie d'après la référence suivante, adaptée au site : ${guide}.`;
  return `${sujet} suit ${n > 1 ? 'les schémas de principe annexés au présent arrêté, adaptés au site' : 'le schéma de principe annexé au présent arrêté, adapté au site'}${guide ? ` ; référence citée : ${guide}` : ''}.`;
}

export const legendeSchemasCommune = (n = 2) => (n > 1
  ? 'Schémas de principe dessinés par InfraCarto d’après l’instruction interministérielle sur la signalisation routière (huitième partie) ; sans échelle, à adapter au site par le service. Ils ne remplacent pas le plan de signalisation de l’entreprise.'
  : 'Schéma de principe dessiné par InfraCarto d’après l’instruction interministérielle sur la signalisation routière (huitième partie) ; sans échelle, à adapter au site par le service. Il ne remplace pas le plan de signalisation de l’entreprise.');

// Annexe de l'acte (js/acte.mjs, js/docx.mjs), commune ou service routier ; null sans schéma joint. svg(id), legende(n) : ceux du catalogue.
export function composerAnnexe(l, svg, legende) {
  const n = l.length, s = n > 1 ? 's' : '';
  if (!n) return null;
  return {
    titre: `Annexe : schéma${s} de signalisation`,
    schemas: l.map((x, i) => ({ id: x.id, titre: `Schéma ${i + 1} : ${x.titre}`, svg: svg(x.id) })),
    legende: legende(n),
    joint: `Schéma${s} de principe joint${s} au présent arrêté (${n}), image${s} non insérée${s} dans ce fichier : voir le PDF.`,
  };
}
export const annexeSchemas = (ids, o = {}) => composerAnnexe(normaliserSchemas(ids).map(schemaCommune), id => svgSchemaCommune(id, o), legendeSchemasCommune);

// Un schéma joint va-t-il avec l'arrêté ? '' s'il convient ou si rien ne permet d'en juger ; 'reglage' s'il est fait pour un
// autre réglage du même modèle (feux, alors que l'arrêté dit piquets) ; 'modele' s'il est fait pour d'autres arrêtés.
// Les schémas de la famille « piétons » complètent un autre schéma (trottoir fermé pendant un alternat) : ils ne sont
// comparés qu'au stationnement, seule mesure de l'arrêté qu'ils supposent.
export const REGLAGES_SCHEMAS = {
  'trav-alternee': { regulation: ['feux', 'piquets', 'priorite'] },
  'trav-neutralisee': { neutralisation: ['retrecie', 'droite', 'gauche', 'centrale', 'bus'] },
  manif: { stationnement: [true, false] },
  marche: { stationnement: [true, false] },
};
const variantes = modele => Object.entries(REGLAGES_SCHEMAS[modele] || {}).flatMap(([cle, valeurs]) => valeurs.map(v => ({ cle, p: { [cle]: v } })));
export function schemaInadapte(id, s) {
  const x = schemaCommune(id), p = s.parametres || {}, va = x?.va || x?.propose;
  if (!x || !accepteSchemas(s) || va(s.modele, p, s)) return '';
  const complement = familleDe(id) === 'pietons';
  const autres = variantes(s.modele).filter(v => (!complement || v.cle === 'stationnement') && va(s.modele, { ...p, ...v.p }));
  if (autres.length) return autres.some(v => p[v.cle] !== '' && p[v.cle] !== undefined) ? 'reglage' : '';
  if (complement) return '';
  return MODELES_A_SCHEMAS.some(m => m !== s.modele && (va(m, {}) || variantes(m).some(v => va(m, v.p)))) ? 'modele' : '';
}
