// Maquette « Occupation du domaine public » (AOT) : le texte de l'acte.
// Pur : de la saisie (js/modeles.mjs) au contenu structuré de l'acte, puis au texte à copier et au HTML de l'aperçu.
// Le .docx (js/docx.mjs) part du même contenu : l'aperçu, le texte et le Word disent la même chose, dans le même ordre.
// Squelettes : STRUCTURE-TYPE § 2 (arrêté) et § 3 (convention), DOMAINE-PRIVE § 3.1 et 3.3 ; jamais de nom de personne :
// ce que l'utilisateur n'a pas saisi reste entre crochets (« [bénéficiaire] », « [signataire] »).
import {
  AUTORITES, CATEGORIES, SIGNATAIRES, MOTIFS_GRATUITE, MOTIFS_DEROGATION, FAMILLES_PRIVEES,
  dateLongue, libelleEmplacement, signataireDelegue,
} from './modeles.mjs';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const AVERTISSEMENT = 'Maquette de démonstration InfraBox : projet d’acte sans valeur juridique, à faire relire par le service compétent.';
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
export function fonctionSignataire(s) {
  const lib = SIGNATAIRES[s.autorite]?.[s.signataire] || '[signataire]';
  if (!signataireDelegue(s)) return lib;
  const tete = TETE[s.autorite];
  const sub = s.signataire === 'chef' ? 'subdélégation' : 'délégation';
  const qui = s.signataire === 'directeur' ? `le directeur${t(s.service) ? ` (${t(s.service)})` : ''}` : minusculeInitiale(lib.replace(/, par délégation du préfet|, par subdélégation/, ''));
  return `Pour ${tete} et par ${sub},\n${qui}`;
}
// L'autorité comme sujet d'une phrase (« il appartient à la commune… »).
const quiAutorite = s => AUTORITES[s.autorite]?.qui || 'l’autorité';

export function beneficiaireTexte(s) {
  const b = s.beneficiaire || {};
  const nom = ou(b.denomination, '[bénéficiaire]');
  const siret = t(b.siret) ? `, SIRET ${t(b.siret)}` : '';
  const rep = t(b.representant) ? `, représenté(e) par [représentant] en qualité de ${t(b.representant)}` : '';
  return `${nom}${siret}${rep}`;
}
const benefCourt = s => ou(s.beneficiaire?.denomination, '[bénéficiaire]');
const periodeTexte = s => `du ${dateLongue(s.debut)} au ${dateLongue(s.fin)} inclus`;

// ---------------------------------------------------------------------------------------------------------------
// Clauses communes
// ---------------------------------------------------------------------------------------------------------------
function clauseRenouvellement(s, sujet = 'L’autorisation') {
  if (s.renouvellement === 'tacite') {
    return `${sujet} est reconduite tacitement d’année en année${t(s.dureeTotale) ? `, dans la limite d’une durée totale de ${t(s.dureeTotale)}` : ''}.`;
  }
  if (s.renouvellement === 'expresse') {
    return `${sujet} cesse de plein droit à son terme. Elle peut être reconduite par décision expresse, sur demande écrite présentée avant ce terme, dans la limite d’une durée totale de ${ou(s.dureeTotale, '[durée totale]')} ; elle n’est pas renouvelable tacitement.`;
  }
  return `${sujet} cesse de plein droit à son terme. Elle n’est pas renouvelable tacitement et n’emporte aucun droit à renouvellement.`;
}

function clauseRedevance(s, { prive = false } = {}) {
  const r = s.redevance || {};
  const delib = t(r.deliberation);
  if (r.regime === 'gratuite') {
    if (prive) return `La mise à disposition est consentie à titre gratuit pour le motif d’intérêt général suivant : ${ou(r.motifLibre, '[motif de la gratuité]')}${delib ? `, conformément à ${delib}` : ''}.`;
    const m = MOTIFS_GRATUITE[r.motifGratuite];
    return `L’occupation est accordée à titre gratuit en application ${m ? m.texte : '[motif de la gratuité]'}${delib ? `, conformément à ${delib}` : ''}.`;
  }
  if (r.regime === 'drfip') {
    return `L’autorisation est assujettie au versement d’une redevance domaniale au profit de l’État, dont le montant et les modalités sont fixés par la décision de la direction régionale des finances publiques ${ou(delib, '[référence de la décision]')}${t(r.montant) ? ` (${t(r.montant)})` : ''}. En cas de retard de paiement, les sommes dues portent intérêts au taux légal.`;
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
  if (c.commerce || s.economique === 'oui') l.push('Elle ne confère pas la propriété commerciale ; le statut des baux commerciaux ne s’applique pas. Elle prend fin de plein droit en cas de cessation ou de changement d’activité, ou de cession du fonds.');
  return l.join(' ');
}

function clauseRecours(s, destinataire = 'arrêté') {
  const ta = ou(s.tribunal, '[…]');
  const gracieux = s.autorite === 'etat'
    ? 'd’un recours gracieux auprès de son auteur ou d’un recours hiérarchique auprès du ministre compétent'
    : `d’un recours gracieux auprès de ${quiAutorite(s)}`;
  return `Le présent ${destinataire} peut faire l’objet d’un recours contentieux devant le tribunal administratif de ${ta} dans un délai de deux mois : `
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
  if (s.autorite === 'etat') return `Le secrétaire général de la préfecture, le directeur régional des finances publiques et le directeur ${ou(s.service, '[service gestionnaire]')} sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.`;
  if (s.autorite === 'commune') return 'Le directeur général des services, le chef de la police municipale, le commandant de la brigade de gendarmerie ou le chef de la circonscription de sécurité publique, les services techniques et le comptable public sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.';
  return 'Le directeur général des services et le comptable public sont chargés, chacun en ce qui le concerne, de l’exécution du présent arrêté, qui est notifié au bénéficiaire.';
}

const liste = clauses => clauses.map(x => `– ${x}`).join('\n');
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
export function visas(s) {
  const c = CATEGORIES[s.categorie] || {};
  const r = s.redevance || {};
  const v = [];
  v.push({ texte: `Vu le code général de la propriété des personnes publiques, notamment ses articles L. 2122-1 à L. 2122-3 et L. 2125-1 et suivants${s.autorite === 'commune' ? ', et R. 2241-1' : ''} ;` });
  if (s.autorite === 'commune') {
    v.push(c.titre === 'permis'
      ? { texte: 'Vu le code général des collectivités territoriales, notamment ses articles L. 2212-1, L. 2212-2 et L. 2213-6 ;', aVerifier: true }
      : { texte: 'Vu le code général des collectivités territoriales ;' });
  }
  if (c.domaine === 'voirie') v.push({ texte: 'Vu le code de la voirie routière, notamment son article L. 113-2 ;', aVerifier: true });
  if (s.economique === 'oui' && (s.procedure === 'selection' || s.procedure === 'publicite_simple')) v.push({ texte: `Vu l’avis de publicité publié ${ou(s.publicite, '[date et support de publication]')} ;` });
  if (s.economique === 'oui' && s.procedure === 'derogation') {
    const m = MOTIFS_DEROGATION[s.motifDerogation];
    if (m) v.push({ texte: `Vu l’article ${m.article} ${CGPPP} ;` });
  }
  if (r.regime === 'deliberation' || r.regime === 'montant') v.push({ texte: `Vu ${ou(r.deliberation, '[la délibération du … fixant les tarifs d’occupation du domaine public]')} ;` });
  if (r.regime === 'drfip') v.push({ texte: `Vu la décision de la direction régionale des finances publiques ${ou(r.deliberation, '[référence]')} fixant les conditions financières de l’occupation ;` });
  if (r.regime === 'gratuite' && t(r.deliberation)) v.push({ texte: `Vu ${t(r.deliberation)} ;` });
  if (signataireDelegue(s)) v.push({ texte: `Vu ${ou(s.delegation, '[l’arrêté du … portant délégation]')} ;` });
  if (s.autorite === 'etat' && c.domaine === 'maritime') v.push({ texte: 'Vu les avis conformes du préfet maritime et du commandant de zone maritime [références à compléter] ;' });
  v.push({ texte: `Vu la demande présentée${s.demandeDate ? ` le ${dateLongue(s.demandeDate)}` : ' le [date]'} par ${benefCourt(s)} ;` });
  v.push({ texte: 'Vu le plan des lieux annexé au présent arrêté ;' });
  return v;
}

export function considerants(s) {
  const c = CATEGORIES[s.categorie] || {};
  const l = [];
  l.push(c.domaine === 'voirie'
    ? `Considérant qu’il appartient à ${quiAutorite(s)} d’autoriser les occupations de son domaine public et de les réglementer dans l’intérêt de la sécurité et de la commodité de la circulation et de la conservation du domaine ;`
    : `Considérant qu’il appartient à ${quiAutorite(s)} d’autoriser les occupations de son domaine public et de les réglementer dans l’intérêt du domaine et de son affectation ;`);
  if (s.economique === 'non') l.push('Considérant que l’occupation sollicitée n’est pas réalisée en vue d’une exploitation économique ;');
  if (s.economique === 'oui' && s.procedure === 'derogation') {
    const m = MOTIFS_DEROGATION[s.motifDerogation];
    l.push(`Considérant que ${ou(s.motivation, '[considérations de droit et de fait]')} ; que ces circonstances relèvent du cas prévu à l’article ${m ? `${m.article} ${CGPPP} (${minusculeInitiale(m.libelle)})` : '[article]'} et justifient de ne pas organiser la procédure prévue à l’article L. 2122-1-1 du même code ;`);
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
  if (c.titre === 'permis') return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC (PERMIS DE STATIONNEMENT)';
  if (c.titre === 'permission') return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC (PERMISSION DE VOIRIE)';
  return 'ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC';
}

const numeroter = arts => arts.map((a, i) => ({ titre: `Article ${i === 0 ? '1er' : i + 1} – ${a[0]}`, texte: a[1] }));

function articlesArrete(s) {
  const c = CATEGORIES[s.categorie] || {};
  const art = [];
  art.push(['Bénéficiaire et objet', `${beneficiaireTexte(s)} est autorisé(e) à occuper le domaine public au lieu suivant : ${libelleEmplacement(s)}, pour ${ou(s.objet, '[objet de l’occupation]')}, sous réserve de se conformer aux lois et règlements en vigueur et aux conditions du présent arrêté.`]);
  art.push(['Emplacement et emprise', emprise(s) + (c.pieton ? ' Un cheminement piéton libre d’au moins [largeur à fixer par l’autorité] est maintenu ; l’accès des secours et des riverains reste assuré.' : '')]);
  art.push(['Durée', `La présente autorisation est accordée ${periodeTexte(s)}${c.circulation ? ', installation, repli et nettoyage compris' : ''}.${t(s.creneaux) ? ` L’occupation n’est permise que ${t(s.creneaux)}.` : ''} ${clauseRenouvellement(s)}`]);
  art.push(['Caractère de l’autorisation', clauseCaractere(s)]);
  art.push(['Redevance', clauseRedevance(s)]);
  if (c.clauses?.length) art.push(['Conditions particulières', `Le bénéficiaire respecte les conditions suivantes :\n${liste(c.clauses)}`]);
  art.push(['Entretien, propreté et sécurité', 'Le bénéficiaire maintient l’emprise et ses abords en bon état de propreté ; il recueille ses déchets et ses écoulements. Il assure la signalisation et la sécurité de son installation et respecte les normes qui lui sont applicables, notamment électriques.']);
  art.push(['Travaux publics et suspension', 'Le bénéficiaire déplace ou retire son installation à ses frais, sans indemnité, en cas de travaux, de manifestation ou d’intervention d’un service public sur l’emprise ou à proximité. L’autorisation peut être suspendue dans les mêmes cas, sans indemnité.']);
  art.push(['Responsabilité et assurance', `Le bénéficiaire est seul responsable, envers ${quiAutorite(s)} et les tiers, des dommages causés par son installation ou son activité. Il justifie d’une assurance de responsabilité civile couvrant l’occupation ; l’attestation est remise avant le début de l’occupation.`]);
  art.push(['Retrait et révocation', `La présente autorisation peut être retirée${s.precaire ? ' à tout moment' : ''}, sans indemnité, pour un motif d’intérêt général (conservation du domaine, ordre public, circulation, travaux) ou en cas d’inexécution de ses conditions, notamment de non-paiement de la redevance, de dépassement de l’emprise ou de la période autorisées${s.autorite === 'etat' ? ', y compris à la demande de la direction régionale des finances publiques en cas d’inexécution des conditions financières' : ''}.`]);
  art.push(['Remise en état', `À l’expiration de l’autorisation, ou en cas de retrait ou de révocation, le bénéficiaire remet les lieux dans leur état ${c.domaine === 'maritime' ? 'naturel' : 'primitif'} ${c.circulation ? 'sans délai' : 'dans un délai d’un mois'} ; à défaut, les travaux nécessaires sont exécutés d’office à ses frais.`]);
  art.push(['Infractions', clauseInfractions(s)]);
  art.push(['Contrôle et affichage', `Le bénéficiaire présente la présente autorisation à toute réquisition des agents chargés du contrôle${c.titre === 'permis' || c.circulation ? ' ; il l’affiche de façon visible sur les lieux' : ''}.`]);
  art.push(['Droits des tiers', 'Les droits des tiers sont et demeurent expressément réservés.']);
  art.push(['Voies et délais de recours', clauseRecours(s)]);
  art.push(['Exécution', clauseExecution(s)]);
  return numeroter(art);
}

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
  art.push(['Litiges et voies de recours', `Les litiges relatifs à la présente convention relèvent du tribunal administratif de ${ou(s.tribunal, '[…]')}, après une tentative de règlement amiable. Les tiers peuvent la contester devant ce tribunal dans un délai de deux mois à compter de l’accomplissement des mesures de publicité appropriées. Le tribunal administratif peut être saisi par l’application Télérecours citoyens, accessible sur le site www.telerecours.fr.`]);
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
      `ENTRE ${nomAutorite(s)}, représenté(e) par ${minusculeInitiale(SIGNATAIRES[s.autorite]?.[s.signataire] || '[signataire]')}, agissant en vertu de ${ou(s.delegation, '[délibération du … ou décision n° … prise sur délégation]')}, ci-après « ${qualite[0]} »,`,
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
      `ENTRE ${nomAutorite(s)}, représenté(e) par ${minusculeInitiale(SIGNATAIRES[s.autorite]?.[s.signataire] || '[signataire]')}, habilité(e) par ${ou(s.delegation, '[délibération ou décision autorisant la signature]')}, ci-après « le gestionnaire »,`,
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
    if (s.autorite === 'etat') k.proposition = `Sur proposition du directeur ${ou(s.service, '[service gestionnaire]')},`;
    k.decision = 'ARRÊTE';
    k.articles = articlesArrete(s);
    k.signatures = [{ role: '', fonction: fonctionSignataire(s) }];
  }
  const m = MOTIFS_DEROGATION[s.motifDerogation];
  if (s.economique === 'oui' && s.procedure === 'derogation' && m?.publier) {
    k.notes.push(`À rendre public à part (CGPPP, art. L. 2122-1-3, dernier alinéa) : les considérations de droit et de fait qui ont conduit à ne pas organiser de procédure de sélection — « ${ou(s.motivation, '…')} ».`);
  }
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
