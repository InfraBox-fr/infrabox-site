// Maquette « Occupation du domaine public » (AOT) : le texte de l'acte.
// Pur : de la saisie (js/modeles.mjs) au contenu structuré de l'acte, puis au texte à copier et au HTML de l'aperçu.
// Le .docx (js/docx.mjs) part du même contenu : l'aperçu, le texte et le Word disent la même chose, dans le même ordre.
// Squelettes : STRUCTURE-TYPE § 2 (arrêté) et § 3 (convention), DOMAINE-PRIVE § 3.1 et 3.3 ; jamais de nom de personne :
// ce que l'utilisateur n'a pas saisi reste entre crochets (« [bénéficiaire] », « [signataire] »).
import { complementTribunal } from '../../publication-arretes/js/tribunaux.mjs';
import {
  AUTORITES, CATEGORIES, SIGNATAIRES, MOTIFS_GRATUITE, MOTIFS_DEROGATION, FAMILLES_PRIVEES, CLAUSES_PRESCRIPTIONS, PAIEMENT_DEFAUT,
  dateLongue, libelleEmplacement, signataireDelegue, modeDelegation, verifierSiret, anneesPleines, enLettres, decaler, estDurable,
} from './modeles.mjs';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const AVERTISSEMENT = 'Maquette de démonstration InfraCarto : projet d’acte sans valeur juridique, à faire relire par le service compétent.';
export const CHAMPS_SIGNATAIRE = ['Prénom', 'Nom', 'Qualité'];
const CGPPP = 'du code général de la propriété des personnes publiques';

const t = v => String(v ?? '').trim();
const ou = (v, defaut) => t(v) || defaut;
const minusculeInitiale = x => x.charAt(0).toLowerCase() + x.slice(1);

// ---------------------------------------------------------------------------------------------------------------
// Autorité : en-tête, formule d'ouverture, signature
// ---------------------------------------------------------------------------------------------------------------
export function nomAutorite(s) {
  const n = t(s.nomAutorite);
  if (n) return n;
  return { commune: '[Commune de …]', epci: '[intercommunalité]', departement: '[Département de …]', etat: '[Préfecture de …]' }[s.autorite] || '[autorité]';
}
// « Le Maire de la commune de … », « Le Président de la communauté de communes … », « Le Préfet de … ».
export function formuleAutorite(s) {
  const n = nomAutorite(s);
  if (s.autorite === 'commune') return /^commune\b/i.test(n) ? `Le Maire de la ${minusculeInitiale(n)}` : `Le Maire de ${n}`;
  if (s.autorite === 'etat') return /^préfecture\b/i.test(n) ? n.replace(/^préfecture/i, 'Le Préfet') : `Le Préfet (${n})`;
  if (s.autorite === 'departement') return /^département\b/i.test(n) ? n.replace(/^département/i, 'Le Président du conseil départemental') : `Le Président du conseil départemental (${n})`;
  return `Le Président de ${/^[A-ZÉ]/.test(n) && !/^\[/.test(n) ? `la ${minusculeInitiale(n)}` : n}`;
}
const TETE = { commune: 'le Maire', epci: 'le Président', departement: 'le Président', etat: 'le Préfet' };
// Le responsable d'un service, accordé à son nom : « direction … » → « le directeur de la direction … », « district … » →
// « le chef du district … » ; un nom déjà précédé d'un article est gardé tel quel (« le chef du district … »).
export function responsableDe(service) {
  const x = t(service);
  if (!x) return 'le chef du service gestionnaire';
  if (/^(le|la|les)\s|^l[’']/i.test(x)) return minusculeInitiale(x);
  const m = /^(direction|service|district|unité|subdivision|centre|division|bureau|pôle|mission|cellule|délégation|agence|département)(?=[\s,]|$)/i.exec(x);
  if (!m) return `le responsable du service gestionnaire (${x})`;
  const mot = m[1].toLowerCase();
  const qui = mot === 'direction' ? 'le directeur de la ' : ['unité', 'agence'].includes(mot) ? 'le chef de l’' : ['subdivision', 'division', 'cellule', 'mission', 'délégation'].includes(mot) ? 'le chef de la ' : 'le chef du ';
  return `${qui}${minusculeInitiale(x)}`;
}
// « de » + groupe nominal : « de le directeur » → « du directeur ».
export const deLe = x => x.replace(/^le /, 'du ').replace(/^les /, 'des ').replace(/^(?!du |des )/, 'de ');
export function fonctionSignataire(s) {
  const lib = SIGNATAIRES[s.autorite]?.[s.signataire] || '[signataire]';
  if (!signataireDelegue(s)) return lib;
  const tete = TETE[s.autorite];
  const sub = modeDelegation(s) === 'subdelegation' ? 'subdélégation' : 'délégation';
  const libre = t(s.fonctionLibre);
  const qui = libre ? minusculeInitiale(libre)
    : s.signataire === 'directeur' ? (t(s.service) ? responsableDe(s.service) : 'le directeur')
      : s.signataire === 'autre' ? '[fonction du signataire]'
        : minusculeInitiale(lib.replace(/, par délégation du préfet|, par subdélégation/, ''));
  return `Pour ${tete} et par ${sub},\n${qui}`;
}
// Fonction du signataire dans une phrase (« représenté(e) par … »).
const signataireEnPhrase = s => (t(s.fonctionLibre) && signataireDelegue(s) ? minusculeInitiale(t(s.fonctionLibre)) : minusculeInitiale(SIGNATAIRES[s.autorite]?.[s.signataire] || '[signataire]'));
// L'autorité comme sujet d'une phrase (« il appartient à la commune… »).
const quiAutorite = s => AUTORITES[s.autorite]?.qui || 'l’autorité';

export function beneficiaireTexte(s) {
  const b = s.beneficiaire || {};
  const nom = ou(b.denomination, '[bénéficiaire]');
  const id = verifierSiret(b.siret);
  const siret = id.valeur ? `, ${id.type || 'SIRET'} ${id.valeur}` : '';
  const qualite = t(b.representant), nomRep = t(b.representantNom);
  // Le nom du représentant est facultatif (décision de l'utilisateur : il peut figurer, saisie locale) ; sans lui, la
  // phrase s'écrit avec la seule fonction, sans repère entre crochets.
  let rep = '';
  if (nomRep) rep = `, représenté(e) par ${nomRep}${qualite ? `, ${qualite}` : ''}`;
  else if (qualite) rep = /^(le|la|les|son|sa|ses)\s|^l[’']/i.test(qualite) ? `, représenté(e) par ${qualite}` : `, représenté(e) par son ${qualite}`;
  return `${nom}${siret}${rep}`;
}
const benefCourt = s => ou(s.beneficiaire?.denomination, '[bénéficiaire]');
const periodeTexte = s => `du ${dateLongue(s.debut)} au ${dateLongue(s.fin)} inclus`;

// ---------------------------------------------------------------------------------------------------------------
// Clauses communes
// ---------------------------------------------------------------------------------------------------------------
const nombreMois = (v, defaut) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isInteger(n) && n > 0 && n < 100 ? n : defaut; };
const mois = n => `${enLettres(n)} mois`;
function clauseRenouvellement(s, sujet = 'L’autorisation') {
  if (s.renouvellement === 'sur_demande') {
    return `${sujet} est renouvelable sur demande écrite du bénéficiaire, présentée au moins ${mois(nombreMois(s.delaiDemandeMois, 3))} avant son échéance${t(s.dureeTotale) ? `, dans la limite d’une durée totale de ${t(s.dureeTotale)}` : ''} ; elle n’est pas renouvelable tacitement et n’emporte aucun droit à renouvellement.`;
  }
  if (s.renouvellement === 'tacite') {
    return `${sujet} est reconduite tacitement d’année en année${t(s.dureeTotale) ? `, dans la limite d’une durée totale de ${t(s.dureeTotale)}` : ''}.`;
  }
  if (s.renouvellement === 'expresse') {
    return `${sujet} cesse de plein droit à son terme. Elle peut être reconduite par décision expresse, sur demande écrite présentée avant ce terme, dans la limite d’une durée totale de ${ou(s.dureeTotale, '[durée totale]')} ; elle n’est pas renouvelable tacitement.`;
  }
  return `${sujet} cesse de plein droit à son terme. Elle n’est pas renouvelable tacitement et n’emporte aucun droit à renouvellement.`;
}

// Visa de l'avis des finances publiques : la saisie est la référence (« du 3 avril 2026 ») ou la phrase entière
// (« l’avis de la DGFiP du … ») ; jamais « la décision … l’avis … » en doublon. Sans avis saisi, pas de visa.
const avecArticle = x => /^(l[’']|la |le |les |un |une )/i.test(x);
export function visaAvis(r) {
  const a = t(r?.deliberation);
  if (!a) return null;
  return { texte: avecArticle(a) ? `Vu ${a.replace(/[ ;.]+$/, '')} ;` : `Vu l’avis de la direction régionale des finances publiques ${a.replace(/[ ;.]+$/, '')} ;` };
}
export const VISA_FORFAIT_ELECTRIQUE = 'Vu le décret n° 56-151 du 27 janvier 1956 relatif aux redevances pour occupation du domaine public par les ouvrages de transport et de distribution d’électricité ;';
function clauseRedevanceEtat(s, { detaillee = false } = {}) {
  const r = s.redevance || {};
  const par = t(r.deliberation) ? 'fixée par l’avis des finances publiques visé ci-dessus' : 'fixée par la direction régionale des finances publiques';
  const l = [];
  const base = 'L’autorisation est assujettie au versement d’une redevance domaniale annuelle au profit de l’État';
  if (r.modalite === 'ulterieur') l.push(`${base}, ${par}. Son montant est communiqué ultérieurement au bénéficiaire ; elle est due à compter du ${dateLongue(s.debut)}.`);
  else if (r.modalite === 'fixe_variable') l.push(`${base}, ${par}, comprenant une part fixe de ${ou(r.montant, '[part fixe]')} et une part variable de ${ou(r.partVariable, '[part variable]')}. Le bénéficiaire déclare chaque année au service gestionnaire, avant le 31 mars, le chiffre d’affaires réalisé l’année précédente sur l’emprise autorisée ; la part variable est calculée sur cette déclaration.`);
  else l.push(`${base}, ${par}, d’un montant de ${ou(r.montant, '[montant fixé par la DRFIP]')}.`);
  if (detaillee || t(r.indice) || t(r.paiement)) {
    l.push(t(r.indice) ? `Elle est révisée chaque année, au 1er janvier, en fonction de la variation de l’indice ${t(r.indice)}${r.indiceDate ? `, l’indice de référence étant celui du ${dateLongue(r.indiceDate)}` : ''}.`
      : `Elle est révisée chaque année dans les conditions de l’article R. 2125-3 ${CGPPP}.`);
    l.push(`Elle est payable d’avance, chaque année, ${ou(r.paiement, PAIEMENT_DEFAUT).replace(/[ .]+$/, '')}.`);
    l.push(`En cas de retard de paiement, les sommes dues portent intérêts moratoires au taux légal (article L. 2125-5 ${CGPPP}).`);
  } else l.push('En cas de retard de paiement, les sommes dues portent intérêts au taux légal.');
  return l.join(' ');
}

function clauseRedevance(s, { prive = false, detaillee = false } = {}) {
  const r = s.redevance || {};
  const delib = t(r.deliberation);
  const etat = s.autorite === 'etat';
  if (r.regime === 'gratuite') {
    if (prive) return `La mise à disposition est consentie à titre gratuit pour le motif d’intérêt général suivant : ${ou(r.motifLibre, '[motif de la gratuité]')}${delib ? `, conformément à ${delib}` : ''}.`;
    const m = MOTIFS_GRATUITE[r.motifGratuite];
    const conforme = delib ? (etat ? ', conformément à l’avis des finances publiques visé ci-dessus' : `, conformément à ${delib}`) : '';
    // Gratuité « sur avis » : l'avis n'est cité que s'il est visé (sinon la phrase n'en parle pas, et le contrôle bloque).
    if (m?.avis) return `L’occupation est accordée à titre gratuit${conforme}.`;
    return `L’occupation est accordée à titre gratuit en application ${m ? m.texte : '[motif de la gratuité]'}${conforme}.`;
  }
  if (r.regime === 'drfip') return clauseRedevanceEtat(s, { detaillee });
  if (r.regime === 'forfait_electrique') {
    return `L’occupation par des ouvrages de transport ou de distribution d’électricité donne lieu à la redevance réglementaire fixée par le décret n° 56-151 du 27 janvier 1956 ; elle ne donne pas lieu à une redevance domaniale distincte${t(r.montant) ? ` (${t(r.montant)})` : ''}.`;
  }
  const quoi = prive ? 'une indemnité d’occupation' : 'une redevance';
  if (r.regime === 'montant') {
    return `L’occupation donne lieu au paiement d’${quoi} de ${ou(r.montant, '[montant]')}, conformément à ${ou(delib, '[délibération fixant les tarifs]')}. Elle est payable auprès du comptable public, sur titre de recette.`;
  }
  if (r.regime === 'deliberation') {
    return `L’occupation donne lieu au paiement d’${quoi} calculée selon les tarifs fixés par ${ou(delib, '[délibération fixant les tarifs]')}${t(r.montant) ? `, soit ${t(r.montant)}` : ''}. Elle est payable auprès du comptable public, sur titre de recette.`;
  }
  return `[Régime de ${prive ? 'l’indemnité d’occupation' : 'la redevance'} à choisir.]`;
}

function clauseCaractere(s, sujet = 'L’autorisation') {
  const c = CATEGORIES[s.categorie] || {};
  const l = [`${sujet} est délivrée à titre personnel. Elle est incessible et ne peut faire l’objet d’aucune cession, sous-location ni mise à disposition d’un tiers.`];
  if (s.precaire) l.push(`Elle est accordée à titre précaire et révocable.`);
  l.push(s.droitsReels ? 'Elle confère à son titulaire des droits réels dans les conditions et limites fixées par la loi [textes applicables à préciser].'
    : `Elle ne confère à son titulaire aucun droit réel${s.autorite === 'etat' ? ` au sens des articles L. 2122-6 et suivants ${CGPPP}` : ''}.`);
  if (!c.durable && (c.commerce || s.economique === 'oui')) l.push('Elle ne confère pas la propriété commerciale ; le statut des baux commerciaux ne s’applique pas. Elle prend fin de plein droit en cas de cessation ou de changement d’activité, ou de cession du fonds.');
  return l.join(' ');
}

function clauseRecours(s, destinataire = 'arrêté') {
  const ta = ou(s.tribunal, '[…]');
  const gracieux = s.autorite === 'etat'
    ? 'd’un recours gracieux auprès de son auteur ou d’un recours hiérarchique auprès du ministre compétent'
    : `d’un recours gracieux auprès de ${quiAutorite(s)}`;
  return `Le présent ${destinataire} peut faire l’objet d’un recours contentieux devant le tribunal administratif ${complementTribunal(ta, '’')} dans un délai de deux mois : `
    + `pour le bénéficiaire, à compter de sa notification ; pour les tiers, à compter de sa publication ou de son affichage. `
    + `Il peut également faire l’objet, dans le même délai, ${gracieux}, qui prolonge le délai du recours contentieux. `
    + 'Le tribunal administratif peut être saisi par l’application Télérecours citoyens, accessible sur le site www.telerecours.fr.';
}

function clauseInfractions(s) {
  const c = CATEGORIES[s.categorie] || {};
  if (c.domaine === 'maritime' || (c.domaine === 'fluvial' && s.autorite === 'etat')) return 'Toute occupation hors de l’emprise ou de la période autorisées constitue une contravention de grande voirie, sans préjudice des redevances dues pour la période d’occupation irrégulière.';
  if (c.domaine === 'voirie') return 'Toute occupation hors de l’emprise ou de la période autorisées constitue une contravention de voirie routière et expose son auteur aux poursuites prévues par les textes, sans préjudice des redevances dues pour la période d’occupation irrégulière.';
  return 'Toute occupation hors de l’emprise ou de la période autorisées expose son auteur aux poursuites prévues par les textes (code pénal, art. R. 610-5), sans préjudice des redevances dues pour la période d’occupation irrégulière.';
}

function clauseExecution(s) {
  if (s.autorite === 'etat') return `Le secrétaire général de la préfecture, le directeur régional des finances publiques et ${responsableDe(s.service)} sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.`;
  if (s.autorite === 'commune') return 'Le directeur général des services, le chef de la police municipale, le commandant de la brigade de gendarmerie ou le chef de la circonscription de sécurité publique, les services techniques et le comptable public sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.';
  return 'Le directeur général des services et le comptable public sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.';
}

const liste = clauses => clauses.map(x => `– ${x}`).join('\n');
// Clôture : article « Exécution » ou liste d'ampliation (une ligne par destinataire), au choix.
const lignes = x => String(x ?? '').split(/\n+/).map(l => l.trim().replace(/^[–—•*-]\s*/, '').replace(/[ ;.,]+$/, '')).filter(Boolean);
export function articleCloture(s) {
  if (s.cloture === 'ampliation') {
    const l = lignes(s.ampliation);
    return ['Ampliation', `Le présent arrêté est notifié au bénéficiaire. Ampliation en est adressée à :\n${l.length ? l.map((x, i) => `– ${x}${i === l.length - 1 ? '.' : ' ;'}`).join('\n') : '– [destinataires]'}`];
  }
  return ['Exécution', clauseExecution(s)];
}
// Paragraphes saisis (prescriptions techniques) : une ligne vide ou un retour à la ligne sépare deux paragraphes.
const paragraphes = x => String(x ?? '').split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => (/[.!?:;»)]$/.test(l) ? l : `${l}.`));
export function phraseInterlocuteurs(s) {
  const r = s.responsable || {}, i = s.interlocuteur || {};
  const l = [];
  if (t(r.nom) || t(r.tel)) l.push(`Le bénéficiaire désigne comme responsable de l’occupation ${ou(r.nom, 'la personne chargée de l’installation')}${t(r.tel) ? `, joignable au ${t(r.tel)}` : ''} ; il signale sans délai au service gestionnaire tout changement.`);
  if (t(i.nom) || t(i.tel)) l.push(`Son interlocuteur au service gestionnaire est ${ou(i.nom, 'le service gestionnaire de la route')}${t(i.tel) ? `, joignable au ${t(i.tel)}` : ''}.`);
  return l.join(' ');
}
const avec = (texte, suite) => (suite ? `${texte} ${suite}` : texte);
// Renouvellement sans interruption : la phrase cite l'acte précédent.
function phraseContinuite(s) {
  const p = s.actePrecedent || {};
  if (s.nature !== 'renouvellement' || !t(p.numero)) return '';
  const suite = p.fin && s.debut && decaler(p.fin, { jours: 1 }) === s.debut;
  return `Elle renouvelle l’autorisation n° ${t(p.numero)}${p.fin ? `, ${suite ? 'arrivée à échéance' : 'qui a pris fin'} le ${dateLongue(p.fin)}` : ''}${suite ? ', sans interruption' : ''}.`;
}
const phraseJustification = s => (t(s.justificationDuree) ? `Cette durée est justifiée par ${t(s.justificationDuree).replace(/^[A-ZÉ]/, c => c.toLowerCase()).replace(/[ .]+$/, '')}.` : '');
const emprise = s => {
  const surf = t(s.surface_m2) ? `${t(s.surface_m2)} m²` : '';
  const dim = t(s.dimensions);
  return surf ? `L’emprise autorisée est de ${surf}${dim ? ` (${dim})` : ''}, conformément au plan annexé.`
    : `L’emprise autorisée est celle qui figure au plan annexé${dim ? ` (${dim})` : ''}.`;
};

// ---------------------------------------------------------------------------------------------------------------
// Visas et considérants (arrêté du domaine public)
// ---------------------------------------------------------------------------------------------------------------
// Chaque visa porte aVerifier quand la base de rédaction le marque « à vérifier » (contenu non relu sur le texte en vigueur).
// Mise en concurrence : toujours mentionnée, sauf pour le gabarit État durable où elle est retirée par défaut (décision du
// service) et remise par la case « mentionner la mise en concurrence ».
export const mentionConcurrence = s => !estDurable(s) || !!s.mentionConcurrence;
const finVisa = x => { const v = t(x).replace(/[ .;,]+$/, ''); return /^vu\b/i.test(v) ? `${v} ;` : `Vu ${v} ;`; };
export function visas(s) {
  const c = CATEGORIES[s.categorie] || {};
  const r = s.redevance || {};
  const durable = estDurable(s);
  const v = [];
  const libres = (s.visasLibres || []).filter(x => x && x.actif !== false && t(x.texte)).map(x => ({ texte: finVisa(x.texte), libre: true }));
  if (!durable) {
    v.push({ texte: `Vu le code général de la propriété des personnes publiques, notamment ses articles L. 2122-1 à L. 2122-3 et L. 2125-1 et suivants${s.autorite === 'commune' ? ', et R. 2241-1' : ''} ;` });
    if (s.autorite === 'commune') {
      v.push(c.titre === 'permis'
        ? { texte: 'Vu le code général des collectivités territoriales, notamment ses articles L. 2212-1, L. 2212-2 et L. 2213-6 ;', aVerifier: true }
        : { texte: 'Vu le code général des collectivités territoriales ;' });
    }
    if (c.domaine === 'voirie') v.push({ texte: 'Vu le code de la voirie routière, notamment son article L. 113-2 ;', aVerifier: true });
  }
  v.push(...libres);
  if (signataireDelegue(s)) v.push({ texte: finVisa(ou(s.delegation, '[l’arrêté du … portant délégation]')) });
  if (signataireDelegue(s) && modeDelegation(s) === 'subdelegation' && t(s.subdelegation)) v.push({ texte: finVisa(s.subdelegation) });
  if (s.autorite === 'etat' && c.domaine === 'maritime') v.push({ texte: 'Vu les avis conformes du préfet maritime et du commandant de zone maritime [références à compléter] ;' });
  const p = s.actePrecedent || {};
  if ((s.nature === 'renouvellement' || s.nature === 'modificatif') && t(p.numero)) {
    v.push({ texte: `Vu l’arrêté n° ${t(p.numero)}${dateLongue(p.date) !== '…' ? ` du ${dateLongue(p.date)}` : ''} portant autorisation d’occupation temporaire du domaine public${s.nature === 'renouvellement' && p.fin ? `, dont le terme est fixé au ${dateLongue(p.fin)}` : ''} ;` });
  }
  // La demande n'est visée que si l'acte en vise une ; sans date, la phrase s'écrit sans date (pas de « le [date] »).
  if (s.viserDemande !== false) v.push({ texte: `Vu la demande${s.nature === 'modificatif' ? ' de modification' : ''} présentée${s.demandeDate ? ` le ${dateLongue(s.demandeDate)}` : ''} par ${benefCourt(s)} ;` });
  if (r.regime === 'deliberation' || r.regime === 'montant') v.push({ texte: `Vu ${ou(r.deliberation, '[la délibération du … fixant les tarifs d’occupation du domaine public]')} ;` });
  if (r.regime === 'drfip' || (r.regime === 'gratuite' && s.autorite === 'etat')) { const a = visaAvis(r); if (a) v.push(a); }
  else if (r.regime === 'gratuite' && t(r.deliberation)) v.push({ texte: `Vu ${t(r.deliberation)} ;` });
  if (r.regime === 'forfait_electrique') v.push({ texte: VISA_FORFAIT_ELECTRIQUE, aVerifier: true });
  if (mentionConcurrence(s)) {
    if (s.economique === 'oui' && (s.procedure === 'selection' || s.procedure === 'publicite_simple')) v.push({ texte: `Vu l’avis de publicité publié ${ou(s.publicite, '[date et support de publication]')} ;` });
    if (s.economique === 'oui' && s.procedure === 'derogation') {
      const m = MOTIFS_DEROGATION[s.motifDerogation];
      if (m) v.push({ texte: `Vu l’article ${m.article} ${CGPPP} ;` });
    }
  }
  if (!durable) v.push({ texte: 'Vu le plan des lieux annexé au présent arrêté ;' });
  return v;
}

export function considerants(s) {
  const c = CATEGORIES[s.categorie] || {};
  const l = [];
  if (estDurable(s)) {
    l.push(`Considérant que ${s.nature === 'modificatif' ? 'la modification sollicitée' : 'l’occupation sollicitée'} n’est pas susceptible d’entraver le service public de la circulation ;`);
  } else {
    l.push(c.domaine === 'voirie'
      ? `Considérant qu’il appartient à ${quiAutorite(s)} d’autoriser les occupations de son domaine public et de les réglementer dans l’intérêt de la sécurité et de la commodité de la circulation et de la conservation du domaine ;`
      : `Considérant qu’il appartient à ${quiAutorite(s)} d’autoriser les occupations de son domaine public et de les réglementer dans l’intérêt du domaine et de son affectation ;`);
    if (s.nature === 'modificatif') l.push(`Considérant qu’il y a lieu de modifier l’arrêté n° ${ou(s.actePrecedent?.numero, '[n°]')} à la demande de son bénéficiaire ;`);
  }
  if (mentionConcurrence(s)) {
    if (s.economique === 'non') l.push('Considérant que l’occupation sollicitée n’est pas réalisée en vue d’une exploitation économique ;');
    if (s.economique === 'oui' && s.procedure === 'derogation') {
      const m = MOTIFS_DEROGATION[s.motifDerogation];
      const motif = t(s.motivation).replace(/^[A-ZÉÈÀ](?=[a-zéèêàç ’'])/, x => x.toLowerCase()).replace(/[ .;]+$/, '');
      l.push(`Considérant que ${ou(motif, '[considérations de droit et de fait]')} ; que ces circonstances relèvent du cas prévu à l’article ${m ? `${m.article} ${CGPPP} (${minusculeInitiale(m.libelle)})` : '[article]'} et justifient de ne pas organiser la procédure prévue à l’article L. 2122-1-1 du même code ;`);
    }
  }
  return l;
}

// ---------------------------------------------------------------------------------------------------------------
// Contenu complet de l'acte
// ---------------------------------------------------------------------------------------------------------------
export function titreActe(s) {
  if (s.domanialite === 'prive') return s.famillePrivee === 'bail_rural' ? 'CONTRAT DE BAIL RURAL (BAIL À FERME)' : 'CONVENTION D’OCCUPATION PRÉCAIRE DU DOMAINE PRIVÉ';
  if (s.forme === 'convention') return `CONVENTION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC${s.droitsReels ? '' : ' NON CONSTITUTIVE DE DROITS RÉELS'}`;
  const c = CATEGORIES[s.categorie] || {};
  const domaineTitre = c.durable ? 'DU DOMAINE PUBLIC ROUTIER NATIONAL' : 'DU DOMAINE PUBLIC';
  if (s.nature === 'modificatif') return `ARRÊTÉ${c.durable ? ' DE VOIRIE' : ''} MODIFIANT L’ARRÊTÉ N° ${ou(s.actePrecedent?.numero, '[N°]')} PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE ${domaineTitre}`;
  if (c.durable) return `ARRÊTÉ DE VOIRIE PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE ${domaineTitre}`;
  if (c.titre === 'permis') return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC (PERMIS DE STATIONNEMENT)';
  if (c.titre === 'permission') return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC (PERMISSION DE VOIRIE)';
  return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC';
}

const numeroter = arts => arts.map((a, i) => ({ titre: `Article ${i === 0 ? '1er' : i + 1} – ${a[0]}`, texte: a[1] }));

// Corps de l'arrêté ordinaire (sans numérotation) : [titre, texte].
function corpsArrete(s) {
  const c = CATEGORIES[s.categorie] || {};
  const art = [];
  art.push(['Bénéficiaire et objet', `${beneficiaireTexte(s)} est autorisé(e) à occuper le domaine public au lieu suivant : ${libelleEmplacement(s)}, pour ${ou(s.objet, '[objet de l’occupation]')}, sous réserve de se conformer aux lois et règlements en vigueur et aux conditions du présent arrêté.`]);
  art.push(['Emplacement et emprise', emprise(s) + (c.pieton ? ' Un cheminement piéton libre d’au moins [largeur à fixer par l’autorité] est maintenu ; l’accès des secours et des riverains reste assuré.' : '')]);
  art.push(['Durée', [`La présente autorisation est accordée ${periodeTexte(s)}${c.circulation ? ', installation, repli et nettoyage compris' : ''}.${t(s.creneaux) ? ` L’occupation n’est permise que ${t(s.creneaux)}.` : ''}`, phraseContinuite(s), phraseJustification(s), clauseRenouvellement(s)].filter(Boolean).join(' ')]);
  art.push(['Caractère de l’autorisation', clauseCaractere(s)]);
  art.push(['Redevance', clauseRedevance(s)]);
  if (c.clauses?.length) art.push(['Conditions particulières', `Le bénéficiaire respecte les conditions suivantes :\n${liste(c.clauses)}`]);
  if (t(s.prescriptions)) art.push(['Prescriptions techniques', paragraphes(s.prescriptions).join('\n')]);
  art.push(['Entretien, propreté et sécurité', avec('Le bénéficiaire maintient l’emprise et ses abords en bon état de propreté ; il recueille ses déchets et ses écoulements. Il assure la signalisation et la sécurité de son installation et respecte les normes qui lui sont applicables, notamment électriques.', phraseInterlocuteurs(s))]);
  art.push(['Travaux publics et suspension', 'Le bénéficiaire déplace ou retire son installation à ses frais, sans indemnité, en cas de travaux, de manifestation ou d’intervention d’un service public sur l’emprise ou à proximité. L’autorisation peut être suspendue dans les mêmes cas, sans indemnité.']);
  art.push(['Responsabilité et assurance', `Le bénéficiaire est seul responsable, envers ${quiAutorite(s)} et les tiers, des dommages causés par son installation ou son activité. Il justifie d’une assurance de responsabilité civile couvrant l’occupation ; l’attestation est remise avant le début de l’occupation.`]);
  art.push(['Retrait et révocation', avec(`La présente autorisation peut être retirée${s.precaire ? ' à tout moment' : ''}, sans indemnité, pour un motif d’intérêt général (conservation du domaine, ordre public, circulation, travaux) ou en cas d’inexécution de ses conditions, notamment de non-paiement de la redevance, de dépassement de l’emprise ou de la période autorisées${s.autorite === 'etat' ? ', y compris à la demande de la direction régionale des finances publiques en cas d’inexécution des conditions financières' : ''}.`,
    s.resiliationBeneficiaire ? `Le bénéficiaire peut y renoncer avant son terme, par lettre recommandée avec accusé de réception, moyennant un préavis de ${mois(nombreMois(s.preavisMois, 6))} ; les redevances payées d’avance restent acquises.` : '')]);
  art.push(['Remise en état', `À l’expiration de l’autorisation, ou en cas de retrait ou de révocation, le bénéficiaire remet les lieux dans leur état ${c.domaine === 'maritime' ? 'naturel' : 'primitif'} ${c.circulation ? 'sans délai' : 'dans un délai d’un mois'} ; à défaut, les travaux nécessaires sont exécutés d’office à ses frais.`]);
  art.push(['Infractions', clauseInfractions(s)]);
  art.push(['Contrôle et affichage', `Le bénéficiaire présente la présente autorisation à toute réquisition des agents chargés du contrôle${c.titre === 'permis' || c.circulation ? ' ; il l’affiche de façon visible sur les lieux' : ''}.`]);
  art.push(['Droits des tiers', 'Les droits des tiers sont et demeurent expressément réservés.']);
  art.push(['Voies et délais de recours', clauseRecours(s)]);
  art.push(articleCloture(s));
  return art;
}

// ---------------------------------------------------------------------------------------------------------------
// Gabarit « État — occupation durable d'une route nationale » (DIR) : modèle à 21 articles ou modèle SPEP à 14 articles
// ---------------------------------------------------------------------------------------------------------------
// Clauses génériques, rédigées d'après la structure des modèles du service (MATRICE § 5) ; aucune donnée réelle.
// Décision de l'utilisateur (22/12/2026) : le retrait pour un motif d'intérêt général suit le modèle SPEP, sans indemnité.
function corpsDurable(s) {
  const long = s.variante !== 'spep';
  const n = anneesPleines(s.debut, s.fin);
  const presc = [...(long ? [CLAUSES_PRESCRIPTIONS.meubles, CLAUSES_PRESCRIPTIONS.publicite] : []), ...paragraphes(s.prescriptions)];
  const A = {
    objet: ['Objet de l’autorisation', `${beneficiaireTexte(s)}, ci-après « le bénéficiaire », est autorisé(e) à occuper le domaine public routier national au lieu suivant : ${libelleEmplacement(s)}, pour ${ou(s.objet, '[objet de l’occupation]')}, sous réserve de se conformer aux lois et règlements en vigueur et aux conditions du présent arrêté. ${emprise(s)}`],
    duree: ['Durée', [`La présente autorisation est accordée${s.precaire ? ' à titre précaire et révocable' : ''} à compter du ${dateLongue(s.debut)} jusqu’au ${dateLongue(s.fin)} inclus${n ? `, soit une durée de ${enLettres(n)} (${n}) an${n > 1 ? 's' : ''}` : ''}.`,
      phraseContinuite(s), phraseJustification(s), clauseRenouvellement(s, 'Elle'), 'Elle peut prendre fin avant son terme dans les conditions de l’article « Retrait et résiliation ».'].filter(Boolean).join(' ')],
    miseADisposition: ['Mise à disposition des lieux', 'Les lieux sont mis à la disposition du bénéficiaire dans l’état où ils se trouvent, sans garantie d’aucune sorte ; le bénéficiaire déclare les bien connaître. Un état des lieux peut être dressé contradictoirement à la demande de l’une ou l’autre partie.'],
    activite: ['Activité de l’occupant', avec('Le bénéficiaire ne peut exercer sur l’emprise autorisée d’autre activité que celle définie à l’article 1er. Tout changement d’activité ou de nature de l’occupation est soumis à une nouvelle autorisation.', phraseInterlocuteurs(s))],
    caractere: ['Caractère personnel de l’autorisation', 'L’autorisation est délivrée à titre personnel. Elle est incessible et ne peut faire l’objet d’aucune cession, sous-location ni mise à disposition d’un tiers, sous peine de retrait. Elle ne confère au bénéficiaire aucun droit au maintien dans les lieux à son terme ou en cas de retrait.'],
    prescriptions: ['Prescriptions techniques', presc.length
      ? `Le bénéficiaire respecte le règlement de voirie applicable, les prescriptions du service chargé de l’exploitation de la route et les prescriptions suivantes :\n${presc.join('\n')}`
      : 'Le bénéficiaire respecte le règlement de voirie applicable et les prescriptions du service chargé de l’exploitation de la route, qui lui sont notifiées.'],
    travauxSpep: ['Travaux, entretien, réparation et suspension', 'Le bénéficiaire entretient ses installations en bon état, à ses frais. Tous travaux autres que d’entretien courant sont soumis à l’accord préalable du gestionnaire de la route, qui peut exiger les études de compatibilité nécessaires ; ceux qui touchent la circulation font l’objet d’un arrêté de police de la circulation pris à sa demande. Faute d’exécution des travaux prescrits, et après mise en demeure restée sans effet, ils sont exécutés d’office à ses frais. Lorsque des travaux sur la route l’exigent, le bénéficiaire déplace ou adapte ses installations à ses frais, sans indemnité, après un préavis de deux mois, sauf urgence ; l’autorisation peut être suspendue dans les mêmes conditions.'],
    travauxLong: ['Travaux d’aménagement et entretien', 'Tous travaux d’aménagement ou de modification des installations sont soumis à l’accord préalable et écrit du gestionnaire de la route, sur un descriptif technique remis au moins deux mois avant leur début, sans préjudice des autorisations d’urbanisme nécessaires ; ceux qui touchent la circulation font l’objet d’un arrêté de police de la circulation. Le bénéficiaire entretient ses installations en bon état, à ses frais. Lorsque des travaux sur la route l’exigent, il déplace ou adapte ses installations à ses frais, sans indemnité, après un préavis de deux mois, sauf urgence.'],
    libreAcces: ['Libre accès', 'Les agents du service gestionnaire de la route et les personnes qu’il mandate ont accès à tout moment, de jour comme de nuit, à l’emprise autorisée et aux installations, pour les besoins de la surveillance, de l’entretien et de l’exploitation de la route.'],
    redevance: ['Redevance', clauseRedevance(s, { detaillee: true })],
    responsabiliteLong: ['Responsabilité et droits des tiers', 'Le bénéficiaire est seul responsable, envers l’État et les tiers, des accidents et dommages de toute nature causés par ses installations ou son activité ; il garantit l’État contre tout recours à ce titre. Les droits des tiers sont et demeurent expressément réservés.'],
    assurances: ['Assurances', 'Le bénéficiaire souscrit les polices d’assurance couvrant sa responsabilité civile et les dommages à ses installations ; il en remet l’attestation au service gestionnaire dans le mois qui suit la notification du présent arrêté, puis à chaque échéance. Il renonce, et fait renoncer ses assureurs, à tout recours contre l’État pour les dommages subis par ses installations du fait de l’exploitation de la route.'],
    responsabiliteSpep: ['Responsabilités et assurances', 'Le bénéficiaire est seul responsable, envers l’État et les tiers, des accidents et dommages de toute nature causés par ses installations ou son activité ; il garantit l’État contre tout recours à ce titre. Il souscrit les polices d’assurance couvrant sa responsabilité civile et les dommages à ses installations, et en remet l’attestation au service gestionnaire dans le mois qui suit la notification du présent arrêté. Il renonce, et fait renoncer ses assureurs, à tout recours contre l’État pour les dommages subis par ses installations du fait de l’exploitation de la route.'],
    diverses: ['Dispositions diverses', 'Le bénéficiaire acquitte les impôts, taxes et contributions de toute nature afférents à ses installations et à son activité. Il ne peut prétendre à aucune indemnité ni réduction de redevance en raison de l’état des lieux, de troubles de jouissance ou de travaux exécutés sur la route dans l’intérêt du domaine public. Pour l’exécution du présent arrêté, il fait élection de domicile à son siège.'],
    donnees: ['Données personnelles', 'Les données personnelles recueillies pour l’instruction de la présente autorisation et le recouvrement de la redevance sont traitées par le service gestionnaire et par la direction générale des finances publiques, dans le respect du règlement (UE) 2016/679 du 27 avril 2016 et de la loi n° 78-17 du 6 janvier 1978 ; les personnes concernées exercent auprès de ces services leurs droits d’accès, de rectification et d’opposition.'],
    retrait: ['Retrait et résiliation', [
      `1° L’autorisation peut être retirée${s.precaire ? ' à tout moment' : ''} pour un motif d’intérêt général tenant à la conservation du domaine public routier ou à l’exploitation de la route, moyennant un préavis de ${mois(nombreMois(s.preavisRetraitMois, 6))}, sauf urgence. Ce retrait ne donne lieu à aucune indemnité.`,
      `2° Elle peut être retirée, sans indemnité, en cas d’inexécution de l’une de ses conditions, notamment de non-paiement de la redevance, ${long ? 'quinze jours' : 'un mois'} après une mise en demeure restée sans effet ; la direction régionale des finances publiques peut le demander en cas d’inexécution des conditions financières.`,
      ...(s.resiliationBeneficiaire ? [`3° Le bénéficiaire peut renoncer à l’autorisation avant son terme, par lettre recommandée avec accusé de réception adressée au service gestionnaire, moyennant un préavis de ${mois(nombreMois(s.preavisMois, 6))}. Les redevances payées d’avance restent acquises à l’État.`] : []),
    ].join('\n')],
    remiseLong: ['Remise en état', 'À l’expiration de l’autorisation, ou en cas de retrait ou de renonciation, le bénéficiaire remet les lieux dans leur état primitif dans un délai d’un mois ; à défaut, les travaux sont exécutés d’office à ses frais, après mise en demeure restée sans effet.'],
    remiseSpep: ['Remise en état', 'À l’expiration de l’autorisation, ou en cas de retrait ou de renonciation, le bénéficiaire remet les lieux dans leur état primitif dans un délai d’un mois ; à défaut, les travaux sont exécutés d’office à ses frais, après mise en demeure restée sans effet. L’État peut toutefois accepter, sur demande, l’abandon de tout ou partie des installations, qui lui reviennent alors sans indemnité.'],
    sort: ['Sort des installations', 'Les installations réalisées par le bénéficiaire restent sa propriété pendant la durée de l’autorisation. À son terme, l’État peut exiger leur enlèvement ou accepter leur abandon à son profit, sans indemnité.'],
    nullite: ['Nullité', 'Toute cession, sous-location ou mise à disposition consentie en méconnaissance du présent arrêté est nulle et de nul effet à l’égard de l’État ; elle entraîne le retrait de l’autorisation.'],
    tolerances: ['Tolérances', 'Les tolérances que le service gestionnaire pourrait consentir, quelle qu’en soit la durée, ne valent ni renonciation à l’application des conditions du présent arrêté, ni modification de celles-ci.'],
    droitsReels: ['Droits réels', s.droitsReels ? 'La présente autorisation confère des droits réels dans les conditions et limites fixées par la loi [textes applicables à préciser].' : `La présente autorisation n’est pas constitutive de droits réels au sens des articles L. 2122-6 et suivants ${CGPPP}.`],
    droitsSpep: ['Droits réels et droits des tiers', `${s.droitsReels ? 'La présente autorisation confère des droits réels dans les conditions et limites fixées par la loi [textes applicables à préciser].' : `La présente autorisation n’est pas constitutive de droits réels au sens des articles L. 2122-6 et suivants ${CGPPP}.`} Les droits des tiers sont et demeurent expressément réservés.`],
    juridiction: ['Attribution de juridiction et voies de recours', clauseRecours(s)],
    election: ['Élection de domicile', 'Pour l’exécution du présent arrêté, le bénéficiaire fait élection de domicile à son siège, et l’État en ses services gestionnaires de la route.'],
    cloture: articleCloture(s),
  };
  const ordre = long
    ? ['objet', 'duree', 'miseADisposition', 'activite', 'caractere', 'prescriptions', 'travauxLong', 'libreAcces', 'redevance', 'responsabiliteLong', 'assurances', 'diverses', 'donnees', 'retrait', 'remiseLong', 'sort', 'nullite', 'tolerances', 'droitsReels', 'juridiction', 'cloture']
    : ['objet', 'duree', 'activite', 'caractere', 'prescriptions', 'travauxSpep', 'redevance', 'responsabiliteSpep', 'retrait', 'remiseSpep', 'droitsSpep', 'juridiction', 'election', 'cloture'];
  return ordre.map(k => A[k]);
}

// ---------------------------------------------------------------------------------------------------------------
// Arrêté modificatif : « L'article n de l'arrêté n° … est remplacé par… »
// ---------------------------------------------------------------------------------------------------------------
const CLOTURE_OU_RECOURS = /recours|juridiction|^Exécution$|^Ampliation$/i;
const corpsInitial = s => (estDurable(s) ? corpsDurable(s) : corpsArrete(s));
// Modifications calculées : l'acte d'origine (s.origine) et la saisie modifiée, rédigés avec le même gabarit, sont
// comparés article par article (même intitulé) ; un article changé est remplacé, un article nouveau est ajouté, un
// article disparu est abrogé. Les articles de recours et de clôture appartiennent au modificatif lui-même.
export function modificationsCalculees(s) {
  const o = s.origine;
  if (!o) return [];
  const comme = { ...s, nature: o.nature, actePrecedent: o.actePrecedent, numero: o.numero, origine: null, modifications: [] };
  const avant = corpsInitial(o).map((a, i) => ({ n: i + 1, titre: a[0], texte: a[1] })).filter(a => !CLOTURE_OU_RECOURS.test(a.titre));
  const apres = corpsInitial(comme).filter(a => !CLOTURE_OU_RECOURS.test(a[0]));
  const num = n => (n === 1 ? '1er' : String(n));
  const r = [];
  for (const [titre, texte] of apres) {
    const ancien = avant.find(a => a.titre === titre);
    if (!ancien) r.push({ article: '', titre, texte, genre: 'ajout' });
    else if (ancien.texte !== texte) r.push({ article: num(ancien.n), titre, texte, genre: 'remplacement' });
  }
  for (const a of avant) if (!apres.some(x => x[0] === a.titre)) r.push({ article: num(a.n), titre: a.titre, texte: '', genre: 'abrogation' });
  return r;
}
function corpsModificatif(s) {
  const n = ou(s.actePrecedent?.numero, '[n° de l’arrêté modifié]');
  const art = [];
  for (const m of modificationsCalculees(s)) {
    if (m.genre === 'remplacement') art.push([`Modification de l’article ${m.article}`, `L’article ${m.article} (« ${m.titre} ») de l’arrêté n° ${n} susvisé est remplacé par les dispositions suivantes :\n« ${m.texte} »`]);
    else if (m.genre === 'ajout') art.push([`Ajout d’un article « ${m.titre} »`, `L’arrêté n° ${n} susvisé est complété par un article ainsi rédigé :\n« ${m.titre} – ${m.texte} »`]);
    else art.push([`Abrogation de l’article ${m.article}`, `L’article ${m.article} (« ${m.titre} ») de l’arrêté n° ${n} susvisé est abrogé.`]);
  }
  for (const m of (s.modifications || []).filter(x => t(x.texte))) {
    const a = t(m.article);
    art.push([a ? `Modification de l’article ${a}` : 'Modification', a ? `L’article ${a} de l’arrêté n° ${n} susvisé est remplacé par les dispositions suivantes :\n« ${t(m.texte)} »` : t(m.texte)]);
  }
  art.push(['Autres dispositions', `Les autres dispositions de l’arrêté n° ${n} susvisé demeurent inchangées.`]);
  art.push([estDurable(s) ? 'Attribution de juridiction et voies de recours' : 'Voies et délais de recours', clauseRecours(s)]);
  art.push(articleCloture(s));
  return art;
}
const articlesArrete = s => numeroter(s.nature === 'modificatif' ? corpsModificatif(s) : corpsInitial(s));

function preambuleConvention(s) {
  const l = [`${nomAutorite(s)} gère la dépendance de son domaine public située au lieu suivant : ${libelleEmplacement(s)}.`];
  if (s.economique === 'oui') {
    if (s.procedure === 'selection') l.push(`L’occupant a été retenu à l’issue de la procédure de sélection préalable ouverte par l’avis publié ${ou(s.publicite, '[date et support]')} (${CGPPP}, art. L. 2122-1-1).`);
    else if (s.procedure === 'publicite_simple') l.push(`La présente convention a été précédée de la publicité publiée ${ou(s.publicite, '[date et support]')} (${CGPPP}, art. L. 2122-1-1, al. 2).`);
    else if (s.procedure === 'derogation') {
      const m = MOTIFS_DEROGATION[s.motifDerogation];
      l.push(`Aucune procédure de sélection n’a été organisée, en application de l’article ${m ? `${m.article} ${CGPPP} (${minusculeInitiale(m.libelle)})` : '[article]'}, pour les raisons suivantes : ${ou(s.motivation, '[considérations de droit et de fait]')}.`);
    } else l.push('[Procédure de publicité ou de sélection suivie, ou motif de dispense.]');
  } else if (s.economique === 'non') l.push('L’occupation n’est pas réalisée en vue d’une exploitation économique.');
  return l;
}

function articlesConvention(s) {
  const c = CATEGORIES[s.categorie] || {};
  const art = [];
  art.push(['Objet', `La présente convention a pour objet d’autoriser l’occupant à occuper le domaine public au lieu désigné à l’article 2, pour ${ou(s.objet, '[objet de l’occupation]')}.`]);
  art.push(['Désignation des lieux', `${libelleEmplacement(s)}. ${emprise(s)} L’occupant prend les lieux dans l’état où ils se trouvent.`]);
  art.push(['Destination et conditions d’exploitation', c.clauses?.length ? `L’occupant respecte les conditions suivantes :\n${liste(c.clauses)}` : 'Les lieux ne peuvent être affectés à un autre usage que celui prévu à l’article 1er.']);
  art.push(['Durée', `La présente convention est conclue ${periodeTexte(s)}.${t(s.creneaux) ? ` L’occupation n’est permise que ${t(s.creneaux)}.` : ''} ${clauseRenouvellement(s, 'Elle')}`]);
  art.push(['Caractère de l’occupation', clauseCaractere(s, 'L’autorisation d’occuper')]);
  art.push(['Travaux et aménagements', 'Tous travaux ou aménagements de l’occupant sont soumis à l’accord écrit préalable du gestionnaire, sans préjudice des autorisations d’urbanisme nécessaires.']);
  art.push(['Entretien et charges', 'L’occupant assure l’entretien courant des lieux et supporte les charges, fluides et raccordements liés à son occupation.']);
  art.push(['Redevance', clauseRedevance(s)]);
  art.push(['Responsabilité et assurances', `L’occupant est seul responsable, envers ${quiAutorite(s)} et les tiers, des dommages causés par son occupation. Il justifie chaque année d’une assurance de responsabilité civile et, le cas échéant, de dommages aux biens.`]);
  art.push(['Fin de la convention', `La convention prend fin à son terme. Elle peut être résiliée${s.precaire ? ' à tout moment' : ''} par le gestionnaire pour un motif d’intérêt général, moyennant un préavis de [délai], ou pour inexécution de ses clauses après une mise en demeure restée sans effet ; l’occupant peut y renoncer moyennant un préavis de [délai].`]);
  art.push(['État des lieux et remise en état', 'Un état des lieux est dressé à l’entrée et à la sortie. À la fin de la convention, l’occupant remet les lieux en état et retire ses installations à ses frais, sauf accord écrit du gestionnaire.']);
  art.push(['Litiges et voies de recours', `Les litiges relatifs à la présente convention relèvent du tribunal administratif ${complementTribunal(ou(s.tribunal, '[…]'), '’')}, après une tentative de règlement amiable. Les tiers peuvent la contester devant ce tribunal dans un délai de deux mois à compter de l’accomplissement des mesures de publicité appropriées. Le tribunal administratif peut être saisi par l’application Télérecours citoyens, accessible sur le site www.telerecours.fr.`]);
  art.push(['Pièces annexées', 'Plan des lieux ; attestation d’assurance ; [autres annexes].']);
  return numeroter(art);
}

function articlesPrecaire(s) {
  const surf = t(s.parcelle?.surface_m2) ? ` (contenance cadastrale : ${t(s.parcelle.surface_m2)} m²)` : '';
  const art = [];
  art.push(['Mise à disposition', `Le propriétaire met à la disposition de l’occupant, à titre précaire, le bien suivant : ${libelleEmplacement(s)}${surf}, selon le plan annexé. ${emprise(s)} La présente convention ne peut en aucun cas être assimilée à un bail.`]);
  art.push(['Destination', `Le bien est mis à disposition pour ${ou(s.objet, '[usage]')}, à l’exclusion de tout autre usage. L’occupant le prend dans l’état où il se trouve.`]);
  art.push(['Indemnité d’occupation', clauseRedevance(s, { prive: true })]);
  art.push(['Durée', `La présente convention prend effet le ${dateLongue(s.debut)} et prend fin le ${dateLongue(s.fin)}. ${s.renouvellement === 'tacite' ? clauseRenouvellement(s, 'Elle') : s.renouvellement === 'expresse' ? `Elle peut être reconduite par écrit, dans la limite d’une durée totale de ${ou(s.dureeTotale, '[durée totale]')}.` : 'Elle n’est pas renouvelable tacitement.'}`]);
  art.push(['Obligations de l’occupant', 'L’occupant entretient le bien et en permet l’accès aux services du propriétaire. Il ne réalise ni construction durable, ni creusement, ni imperméabilisation, et n’emploie pas de produit phytosanitaire de synthèse. Tous travaux sont soumis à l’accord écrit du propriétaire et aux autorisations d’urbanisme nécessaires. À la fin de la convention, il remet le bien en état.']);
  art.push(['Caractère personnel', 'La convention est consentie à titre personnel. Toute cession, sous-location ou mise à disposition d’un tiers est interdite.']);
  art.push(['Assurances', 'L’occupant justifie d’une assurance de responsabilité civile et, pour un local, des risques locatifs.']);
  art.push(['Résiliation', 'La convention est résiliée de plein droit pour défaut de paiement ou manquement à ses clauses, deux mois après une mise en demeure restée sans effet. Le propriétaire peut y mettre fin à tout moment, moyennant un préavis de trois mois, notamment pour réaliser le projet qui motive la précarité, et sans préavis pour un motif d’ordre public ou de sécurité. L’occupant peut y mettre fin moyennant un préavis de [délai].']);
  art.push(['Litiges', `Les litiges relatifs à la présente convention relèvent du tribunal judiciaire de ${ou(s.juridictionJudiciaire, '[…]')}.`]);
  return numeroter(art);
}

function articlesBailRural(s) {
  const art = [];
  art.push(['Objet', `Le bailleur donne à bail à ferme au preneur, qui accepte, les biens désignés à l’article 2, pour ${ou(s.objet, '[production végétale ou élevage]')}, à l’exclusion de toute autre activité.`]);
  art.push(['Désignation', `${libelleEmplacement(s)}${t(s.parcelle?.surface_m2) ? ` (contenance cadastrale : ${t(s.parcelle.surface_m2)} m²)` : ''} ; [tableau des parcelles : section, numéro, lieu-dit, contenance, nature]. Sans garantie de contenance.`]);
  art.push(['État des lieux', 'Un état des lieux est dressé contradictoirement dans le mois de l’entrée en jouissance et à la sortie du preneur.']);
  art.push(['Durée', `Le bail est consenti pour neuf années [durée minimale à vérifier], à compter du ${dateLongue(s.debut)}, soit jusqu’au ${dateLongue(s.fin)}. Il se renouvelle dans les conditions du code rural et de la pêche maritime ; le congé est délivré dix-huit mois au moins avant son terme.`]);
  art.push(['Cession et sous-location', 'Toute cession, sous-location ou échange est interdit, sauf dans les cas prévus par la loi.']);
  art.push(['Fermage', `${t(s.redevance?.montant) ? `Le fermage annuel est de ${t(s.redevance.montant)}` : 'Le fermage annuel est de [montant]'}, conforme à l’arrêté préfectoral des valeurs locatives et actualisé chaque année selon l’indice national des fermages ; il est payable à terme échu.`]);
  art.push(['Impôts et taxes', 'Le preneur rembourse au bailleur la part de taxe foncière et de frais de chambre d’agriculture prévue par la loi.']);
  art.push(['Obligations du preneur', 'Le preneur exploite les biens en bon exploitant, entretient les haies et fossés et respecte les clauses environnementales annexées.']);
  art.push(['Résiliation', 'Le bail ne peut être résilié que dans les cas prévus par le code rural et de la pêche maritime.']);
  art.push(['Litiges', `Les litiges relatifs au présent bail relèvent du tribunal paritaire des baux ruraux de ${ou(s.juridictionJudiciaire, '[…]')}.`]);
  return numeroter(art);
}

/**
 * Contenu de l'acte, structuré (le texte, l'aperçu et le .docx en partent).
 * { avertissement, entete, reference, titre, objetLigne, intro[], visas[{texte,aVerifier}], considerants[], proposition,
 *   decision, preambuleTitre, preambule[], articles[{titre,texte}], faitA, signatures[{role,fonction}], annexes[], notes[] }
 */
export function contenuActe(s) {
  const prive = s.domanialite === 'prive';
  const convention = prive || s.forme === 'convention';
  const k = {
    avertissement: AVERTISSEMENT,
    entete: `${nomAutorite(s)}${t(s.service) ? ` — ${t(s.service)}` : ''}`,
    reference: `N° ${ou(s.numero, '[n°]')}`,
    titre: titreActe(s),
    objetLigne: `${ou(s.objet, '[objet]')} — ${libelleEmplacement(s)}`,
    intro: [], visas: [], considerants: [], proposition: '', decision: '',
    preambuleTitre: '', preambule: [], articles: [],
    faitA: `Fait à ${ou(s.lieuSignature, '[lieu]')}, le ${s.dateActe ? dateLongue(s.dateActe) : '[date]'}${convention ? ', en deux exemplaires originaux' : ''}.`,
    signatures: [], annexes: ['Plan de situation et d’implantation (à joindre)'], notes: [],
  };
  if (prive) {
    const bail = s.famillePrivee === 'bail_rural';
    const qualite = bail ? ['le bailleur', 'le preneur'] : ['le propriétaire', 'l’occupant'];
    k.intro = [
      `ENTRE ${nomAutorite(s)}, représenté(e) par ${signataireEnPhrase(s)}, agissant en vertu de ${ou(s.delegation, '[délibération du … ou décision n° … prise sur délégation]')}, ci-après « ${qualite[0]} »,`,
      `ET ${beneficiaireTexte(s)}, ci-après « ${qualite[1]} »,`,
      'IL A ÉTÉ CONVENU CE QUI SUIT :'];
    k.preambuleTitre = 'Exposé';
    k.preambule = [`${nomAutorite(s)} est propriétaire du bien suivant : ${libelleEmplacement(s)}. Ce bien relève de son domaine privé.`];
    if (!bail) k.preambule.push(`La mise à disposition est consentie à titre précaire pour le motif suivant : ${ou(s.motifPrecarite, '[motif de la précarité : projet d’aménagement, cession à l’étude, réserve foncière…]')}.`);
    if (s.economique === 'oui') k.preambule.push(t(s.publicite) ? `Un appel à manifestation d’intérêt a été publié ${t(s.publicite)}.` : '[Le cas échéant : appel à manifestation d’intérêt publié le … sur …]');
    k.articles = bail ? articlesBailRural(s) : articlesPrecaire(s);
    k.signatures = [{ role: `Pour ${nomAutorite(s)}`, fonction: fonctionSignataire(s) }, { role: `Pour ${qualite[1]}`, fonction: benefCourt(s) }];
    k.annexes.push(bail ? 'État des lieux ; tableau des parcelles' : 'État des lieux');
    return k;
  }
  if (convention) {
    k.intro = [
      `ENTRE ${nomAutorite(s)}, représenté(e) par ${signataireEnPhrase(s)}, habilité(e) par ${ou(s.delegation, '[délibération ou décision autorisant la signature]')}, ci-après « le gestionnaire »,`,
      `ET ${beneficiaireTexte(s)}, ci-après « l’occupant »,`];
    k.visas = [{ texte: `Vu le code général de la propriété des personnes publiques, notamment ses articles L. 2122-1 et suivants et L. 2125-1 et suivants ;` }];
    k.preambuleTitre = 'Exposé';
    k.preambule = preambuleConvention(s);
    k.decision = 'IL A ÉTÉ CONVENU CE QUI SUIT :';
    k.articles = articlesConvention(s);
    k.signatures = [{ role: `Pour ${nomAutorite(s)}`, fonction: fonctionSignataire(s) }, { role: 'Pour l’occupant', fonction: benefCourt(s) }];
  } else {
    k.intro = [`${formuleAutorite(s)},`];
    k.visas = visas(s);
    k.considerants = considerants(s);
    // Clôture par ampliation : ni « Sur proposition de … », ni article « Exécution » (usage des DIR).
    if (s.autorite === 'etat' && s.cloture !== 'ampliation') k.proposition = `Sur proposition ${deLe(responsableDe(s.service))},`;
    k.decision = s.motDecision === 'DÉCIDE' ? 'DÉCIDE' : 'ARRÊTE';
    k.articles = articlesArrete(s);
    k.signatures = [{ role: '', fonction: fonctionSignataire(s) }];
    if (s.cosignature) k.signatures.push({ role: 'Pour le bénéficiaire (lu et accepté)', fonction: benefCourt(s) });
  }
  for (const a of lignes(s.annexesLibres)) k.annexes.push(a);
  const m = MOTIFS_DEROGATION[s.motifDerogation];
  if (s.economique === 'oui' && s.procedure === 'derogation' && m?.publier) {
    k.notes.push(`À rendre public à part (CGPPP, art. L. 2122-1-3, dernier alinéa) : les considérations de droit et de fait qui ont conduit à ne pas organiser de procédure de sélection — « ${ou(s.motivation, '…')} ».`);
  }
  if (!convention && s.nature === 'modificatif' && !s.origine && !(s.modifications || []).some(x => t(x.texte))) k.notes.push('Arrêté modificatif : écrire les articles modifiés (ou repartir de l’acte d’origine gardé au registre ou dans un projet .json).');
  if (CATEGORIES[s.categorie]?.circulation) k.notes.push('Si la chaussée ou le stationnement sont touchés, un arrêté de police de la circulation distinct est à prendre (module « Rédiger un arrêté de voirie »).');
  return k;
}

// Le texte à copier : mêmes blocs, même ordre que l'aperçu et le .docx.
export function lignesActe(k) {
  const L = [k.avertissement, '', k.entete, k.reference, '', k.titre, k.objetLigne, ''];
  if (k.intro.length) L.push(...k.intro, '');
  if (k.visas.length) L.push(...k.visas.map(v => v.texte), '');
  if (k.considerants.length) L.push(...k.considerants, '');
  if (k.preambule.length) L.push(k.preambuleTitre, ...k.preambule, '');
  if (k.proposition) L.push(k.proposition, '');
  if (k.decision) L.push(k.decision, '');
  for (const a of k.articles) L.push(a.titre, ...a.texte.split('\n'), '');
  L.push(k.faitA, '');
  for (const sg of k.signatures) {
    if (sg.role) L.push(sg.role);
    L.push(...sg.fonction.split('\n'), ...CHAMPS_SIGNATAIRE.map(c => `${c} : …………………………`), '');
  }
  L.push(`Annexes : ${k.annexes.join(' ; ')}.`);
  if (k.notes.length) L.push('', ...k.notes.map(n => `Note : ${n}`));
  return L;
}
export const texteActe = k => lignesActe(k).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';

// L'aperçu à l'écran (et à l'impression) : tout texte saisi passe par esc().
export function rendreActe(k) {
  const p = (x, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${esc(x).replace(/\n/g, '<br>')}</p>`;
  const signatures = k.signatures.map(sg => `<div class="acte-signature">${sg.role ? p(sg.role) : ''}<p><strong>${esc(sg.fonction).replace(/\n/g, '<br>')}</strong></p>`
    + CHAMPS_SIGNATAIRE.map(c => `<p class="acte-champ"><span>${esc(c)} :</span><span class="pointilles"></span></p>`).join('') + '</div>').join('');
  return `<article class="acte" lang="fr">
<div class="acte-filigrane" aria-hidden="true">MAQUETTE — SANS VALEUR JURIDIQUE</div>
<p class="acte-bandeau">${esc(k.avertissement)}</p>
<div class="acte-entete"><span>${esc(k.entete)}</span><span class="acte-ref">${esc(k.reference)}</span></div>
<h1 class="acte-titre">${esc(k.titre)}</h1>
${p(k.objetLigne, 'acte-objet')}
${k.intro.map(x => p(x, 'acte-autorite')).join('')}
${k.visas.length ? `<div class="acte-visas">${k.visas.map(v => p(v.texte)).join('')}</div>` : ''}
${k.considerants.length ? `<div class="acte-considerants">${k.considerants.map(x => p(x)).join('')}</div>` : ''}
${k.preambule.length ? `<div class="acte-preambule"><h2 class="acte-sous-titre">${esc(k.preambuleTitre)}</h2>${k.preambule.map(x => p(x)).join('')}</div>` : ''}
${k.proposition ? p(k.proposition) : ''}
${k.decision ? p(k.decision, 'acte-arrete') : ''}
${k.articles.map(a => `<section class="acte-article"><h2>${esc(a.titre)}</h2>${p(a.texte)}</section>`).join('')}
${p(k.faitA, 'acte-fait')}
<div class="acte-signatures">${signatures}</div>
${p(`Annexes : ${k.annexes.join(' ; ')}.`, 'acte-note')}
${k.notes.map(n => p(`Note : ${n}`, 'acte-note')).join('')}
</article>`;
}

export const familleTexte = s => (s.domanialite === 'prive' ? FAMILLES_PRIVEES[s.famillePrivee]?.libelle || '' : s.forme === 'convention' ? 'Convention d’occupation du domaine public' : 'Arrêté d’occupation du domaine public');
