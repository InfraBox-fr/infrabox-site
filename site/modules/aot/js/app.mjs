// Maquette « Occupation du domaine public » (AOT) : la page. Lit la saisie, appelle les fonctions pures (modèles, acte,
// contrôles, registre) et met l'écran à jour. Appels réseau : API Carto et géocodage de l'IGN (js/cadastre.mjs), sur un
// geste de l'utilisateur ou un préremplissage par l'adresse. Rien d'autre ne quitte le navigateur.
import * as M from './modeles.mjs';
import { contenuActe, rendreActe, texteActe, familleTexte, modificationsCalculees } from './acte.mjs';
import { controler, compter, telechargeable } from './controles.mjs';
import { docxDeLActe } from './docx.mjs';
import * as C from './cadastre.mjs';
import * as R from './registre.mjs';
import { preremplir, parametresDeLAdresse, acteCommence, acteEntame, resumeActe } from './entree.mjs';
import { importerSuivi, registreCSV, lireDate } from './suivi.mjs';
import * as P from './reprise.mjs';
import { nettoyerAuRetour } from '../../publication-arretes/js/impression.mjs';
import { nomDepartement } from '../../publication-arretes/js/departements.mjs';
import { nomTribunal } from '../../publication-arretes/js/tribunaux.mjs';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const NB_ETAPES = 5;
const stockage = R.stockageNavigateur();
let S = M.normaliserSaisie(R.lireBrouillon(stockage)) || M.nouvelleSaisie();
let ACTE_GARDE = null;   // acte trouvé à l'ouverture, tant que l'agent n'a pas dit « Reprendre » ou « Nouvel acte »
let etape = 1;
let POINTS = [];
let lieuxTrouves = [];

function el(balise, attrs = {}, enfants = []) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const c of [].concat(enfants)) if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
}
const montrer = (sel, oui) => $(sel)?.classList.toggle('cache', !oui);
const aujourdhui = () => M.aujourdhuiISO();

// ---------------------------------------------------------------------------------------------------------------
// Listes de choix (construites par le DOM)
// ---------------------------------------------------------------------------------------------------------------
function carteChoix(nom, valeur, titre, detail, coche) {
  return el('label', { class: 'ch-choix' }, [el('input', { type: 'radio', name: nom, value: valeur, checked: coche }), el('span', { class: 't', texte: titre }), detail ? el('span', { class: 'd', texte: detail }) : null]);
}
function remplirChoix() {
  $('#autorites').replaceChildren(...Object.entries(M.AUTORITES).map(([k, a]) => carteChoix('autorite', k, a.libelle, a.detail, S.autorite === k)));
  $('#familles').replaceChildren(...Object.entries(M.FAMILLES_PRIVEES).map(([k, f]) => carteChoix('famille', k, f.libelle, f.detail, S.famillePrivee === k)));
  $('#categories').replaceChildren(...M.categoriesPour(S.autorite).map(k => { const c = M.CATEGORIES[k]; return carteChoix('categorie', k, c.libelle, c.detail, S.categorie === k); }));
  const regimes = Object.entries(M.REGIMES).filter(([, r]) => r.autorites.includes(S.autorite)).filter(([k]) => S.domanialite !== 'prive' || k !== 'deliberation');
  $('#regimes').replaceChildren(...regimes.map(([k, r]) => carteChoix('regime', k, S.domanialite === 'prive' && k === 'montant' ? 'Indemnité d’occupation (montant)' : r.libelle, '', S.redevance.regime === k)));
  const sig = $('#signataire');
  sig.replaceChildren(...Object.entries(M.SIGNATAIRES[S.autorite]).map(([k, l]) => el('option', { value: k, texte: l, selected: S.signataire === k })));
  const motif = $('#r-motif');
  motif.replaceChildren(el('option', { value: '', texte: '— choisir —' }), ...M.motifsGratuitePour(S.autorite).map(k => el('option', { value: k, texte: `${M.MOTIFS_GRATUITE[k].libelle}${M.MOTIFS_GRATUITE[k].aVerifier ? ' (à vérifier)' : ''}`, selected: S.redevance.motifGratuite === k })));
}
function remplirListesFixes() {
  $('#b-type').append(...Object.entries(M.TYPES_BENEFICIAIRE).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#renouvellement').append(...Object.entries(M.RENOUVELLEMENTS).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#procedure').append(...Object.entries(M.PROCEDURES).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#motif-derogation').append(...Object.entries(M.MOTIFS_DEROGATION).map(([k, m]) => el('option', { value: k, texte: `${m.libelle} (${m.article})` })));
  $('#nature-acte').append(...Object.entries(M.NATURES_ACTE).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#nature-durable').append(...Object.entries(M.NATURES_DURABLES).map(([k, n]) => el('option', { value: k, texte: n.libelle })));
  $('#clause-type').append(...Object.entries(M.LIBELLES_CLAUSES).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#r-modalite').append(...Object.entries(M.MODALITES_DRFIP).map(([k, l]) => el('option', { value: k, texte: l })));
  $('#s-statut').append(...M.STATUTS_SUIVI.map(k => el('option', { value: k, texte: k || '—' })));
  $('#variantes').replaceChildren(...Object.entries(M.VARIANTES).map(([k, l]) => carteChoix('variante', k, l, k === 'spep' ? 'Objet, durée, activité, caractère, prescriptions, travaux, redevance, responsabilité, retrait sans indemnité, remise en état, droits réels, juridiction, domicile, ampliation' : 'Ajoute mise à disposition, libre accès, assurances, dispositions diverses, données personnelles, sort des installations, nullité, tolérances', false)));
}
// Listes modifiables : visas libres (ordonnés) et articles modifiés à la main.
function rendreVisas() {
  const l = S.visasLibres;
  $('#liste-visas').replaceChildren(...l.map((v, i) => el('div', { class: `ligne-editable${v.actif === false ? ' inactive' : ''}` }, [
    el('label', { class: 'case-visa' }, el('input', { type: 'checkbox', 'data-visa-actif': String(i), checked: v.actif !== false, 'aria-label': `Visa ${i + 1} écrit dans l’acte` })),
    el('textarea', { rows: '2', 'data-visa-texte': String(i), 'aria-label': `Texte du visa ${i + 1}` }, v.texte),
    el('span', { class: 'outils' }, [
      el('button', { type: 'button', 'data-visa-haut': String(i), disabled: i === 0, 'aria-label': `Monter le visa ${i + 1}`, texte: '↑' }),
      el('button', { type: 'button', 'data-visa-bas': String(i), disabled: i === l.length - 1, 'aria-label': `Descendre le visa ${i + 1}`, texte: '↓' }),
      el('button', { type: 'button', 'data-visa-retirer': String(i), 'aria-label': `Retirer le visa ${i + 1}`, texte: 'Retirer' })]),
  ])));
}
function rendreModifications() {
  $('#liste-modifications').replaceChildren(...S.modifications.map((m, i) => el('div', { class: 'ligne-editable' }, [
    el('input', { type: 'text', 'data-modif-article': String(i), value: m.article, maxlength: '20', placeholder: 'n° de l’article', 'aria-label': `Article modifié ${i + 1} : numéro` }),
    el('textarea', { rows: '3', 'data-modif-texte': String(i), 'aria-label': `Article modifié ${i + 1} : nouvelle rédaction` }, m.texte),
    el('span', { class: 'outils' }, el('button', { type: 'button', 'data-modif-retirer': String(i), 'aria-label': `Retirer la modification ${i + 1}`, texte: 'Retirer' })),
  ])));
}

// ---------------------------------------------------------------------------------------------------------------
// Saisie ↔ champs
// ---------------------------------------------------------------------------------------------------------------
// [sélecteur, lecture dans S, écriture dans S]
const CHAMPS = [
  ['#p-insee', () => S.parcelle.insee, v => { S.parcelle.insee = v.trim(); S.parcelle.lue = false; }],
  ['#p-section', () => S.parcelle.section, v => { S.parcelle.section = v.trim().toUpperCase(); S.parcelle.lue = false; }],
  ['#p-numero', () => S.parcelle.numero, v => { S.parcelle.numero = v.trim(); S.parcelle.lue = false; }],
  ['#l-libelle', () => S.lieu.libelle, v => { S.lieu.libelle = v; }],
  ['#l-commune', () => S.lieu.commune, v => { S.lieu.commune = v; }],
  ['#axe', () => S.axe, v => { S.axe = v; }],
  ['#fonction-libre', () => S.fonctionLibre, v => { S.fonctionLibre = v; }],
  ['#mode-delegation', () => S.modeDelegation, v => { S.modeDelegation = v; }],
  ['#subdelegation', () => S.subdelegation, v => { S.subdelegation = v; }],
  ['#nature-acte', () => S.nature, v => { S.nature = v; if (v === 'initial') S.origine = null; }],
  ['#p-numero-prec', () => S.actePrecedent.numero, v => { S.actePrecedent.numero = v.trim(); }],
  ['#p-date-prec', () => S.actePrecedent.date, v => { S.actePrecedent.date = v; }],
  ['#p-debut-prec', () => S.actePrecedent.debut, v => { S.actePrecedent.debut = v; }],
  ['#p-fin-prec', () => S.actePrecedent.fin, v => { S.actePrecedent.fin = v; }],
  ['#cloture', () => S.cloture, v => { S.cloture = v; if (v === 'ampliation' && !S.ampliation.trim()) S.ampliation = S.autorite === 'etat' ? M.AMPLIATION_ETAT : M.AMPLIATION_COMMUNE; versChamps(); }],
  ['#mot-decision', () => S.motDecision, v => { S.motDecision = v; }],
  ['#ampliation', () => S.ampliation, v => { S.ampliation = v; }],
  ['#b-representant-nom', () => S.beneficiaire.representantNom, v => { S.beneficiaire.representantNom = v; }],
  ['#resp-nom', () => S.responsable.nom, v => { S.responsable.nom = v; }],
  ['#resp-tel', () => S.responsable.tel, v => { S.responsable.tel = v; }],
  ['#inter-nom', () => S.interlocuteur.nom, v => { S.interlocuteur.nom = v; }],
  ['#inter-tel', () => S.interlocuteur.tel, v => { S.interlocuteur.tel = v; }],
  ['#delai-demande', () => S.delaiDemandeMois, v => { S.delaiDemandeMois = v.trim(); }],
  ['#preavis', () => S.preavisMois, v => { S.preavisMois = v.trim(); }],
  ['#preavis-retrait', () => S.preavisRetraitMois, v => { S.preavisRetraitMois = v.trim(); }],
  ['#justification-duree', () => S.justificationDuree, v => { S.justificationDuree = v; }],
  ['#prescriptions', () => S.prescriptions, v => { S.prescriptions = v; }],
  ['#r-modalite', () => S.redevance.modalite, v => { S.redevance.modalite = v; }],
  ['#r-part-variable', () => S.redevance.partVariable, v => { S.redevance.partVariable = v; }],
  ['#r-indice', () => S.redevance.indice, v => { S.redevance.indice = v; }],
  ['#r-indice-date', () => S.redevance.indiceDate, v => { S.redevance.indiceDate = v; }],
  ['#r-paiement', () => S.redevance.paiement, v => { S.redevance.paiement = v; }],
  ['#annexes-libres', () => S.annexesLibres, v => { S.annexesLibres = v; }],
  ['#nom-autorite', () => S.nomAutorite, v => { S.nomAutorite = v; }],
  ['#departement', () => S.departement, v => { S.departement = v; }],
  ['#service', () => S.service, v => { S.service = v; }],
  ['#delegation', () => S.delegation, v => { S.delegation = v; }],
  ['#objet', () => S.objet, v => { S.objet = v; }],
  ['#b-type', () => S.beneficiaire.type, v => { S.beneficiaire.type = v; }],
  ['#b-denomination', () => S.beneficiaire.denomination, v => { S.beneficiaire.denomination = v; }],
  ['#b-siret', () => S.beneficiaire.siret, v => { S.beneficiaire.siret = v.replace(/\s+/g, ''); }],
  ['#b-representant', () => S.beneficiaire.representant, v => { S.beneficiaire.representant = v; }],
  ['#demande', () => S.demandeDate, v => { S.demandeDate = v; }],
  ['#surface', () => S.surface_m2, v => { S.surface_m2 = v.trim(); }],
  ['#dimensions', () => S.dimensions, v => { S.dimensions = v; }],
  ['#debut', () => S.debut, v => { S.debut = v; }],
  ['#fin', () => S.fin, v => { S.fin = v; }],
  ['#creneaux', () => S.creneaux, v => { S.creneaux = v; }],
  ['#renouvellement', () => S.renouvellement, v => { S.renouvellement = v; }],
  ['#duree-totale', () => S.dureeTotale, v => { S.dureeTotale = v; }],
  ['#motif-precarite', () => S.motifPrecarite, v => { S.motifPrecarite = v; }],
  ['#r-montant', () => S.redevance.montant, v => { S.redevance.montant = v; }],
  ['#r-deliberation', () => S.redevance.deliberation, v => { S.redevance.deliberation = v; }],
  ['#r-motif', () => S.redevance.motifGratuite, v => { S.redevance.motifGratuite = v; }],
  ['#r-motif-libre', () => S.redevance.motifLibre, v => { S.redevance.motifLibre = v; }],
  ['#procedure', () => S.procedure, v => { S.procedure = v; }],
  ['#publicite', () => S.publicite, v => { S.publicite = v; }],
  ['#motif-derogation', () => S.motifDerogation, v => { S.motifDerogation = v; }],
  ['#motivation', () => S.motivation, v => { S.motivation = v; }],
  ['#numero', () => S.numero, v => { S.numero = v.trim(); }],
  ['#lieu-signature', () => S.lieuSignature, v => { S.lieuSignature = v; }],
  ['#date-acte', () => S.dateActe, v => { S.dateActe = v; }],
  ['#tribunal', () => S.tribunal, v => { S.tribunal = v; }],
  ['#juridiction', () => S.juridictionJudiciaire, v => { S.juridictionJudiciaire = v; }],
];
const CASES = [
  ['#affectation', () => S.affectationVerifiee, v => { S.affectationVerifiee = v; }],
  ['#precaire', () => S.precaire, v => { S.precaire = v; }],
  ['#droits-reels', () => S.droitsReels, v => { S.droitsReels = v; }],
  ['#viser-demande', () => S.viserDemande, v => { S.viserDemande = v; }],
  ['#resiliation-beneficiaire', () => S.resiliationBeneficiaire, v => { S.resiliationBeneficiaire = v; }],
  ['#mention-concurrence', () => S.mentionConcurrence, v => { S.mentionConcurrence = v; }],
  ['#cosignature', () => S.cosignature, v => { S.cosignature = v; }],
];
function versChamps() {
  for (const [sel, lire] of CHAMPS) { const e = $(sel); if (e && e.value !== String(lire() ?? '')) e.value = String(lire() ?? ''); }
  for (const [sel, lire] of CASES) { const e = $(sel); if (e) e.checked = !!lire(); }
  for (const r of $$('input[name=cadastre]')) r.checked = r.value === S.cadastre;
  for (const r of $$('input[name=forme]')) r.checked = r.value === S.forme;
  for (const r of $$('input[name=economique]')) r.checked = r.value === S.economique;
  for (const r of $$('input[name=variante]')) r.checked = r.value === S.variante;
  $('#nature-durable').value = S.natureDurable || '';
  rendreVisas(); rendreModifications();
  $('#domanialite').value = S.domanialite || 'public';
}

// Blocs visibles selon la saisie
function adapter() {
  const prive = S.domanialite === 'prive';
  montrer('#bloc-parcelle', S.cadastre === 'oui');
  montrer('#bloc-lieu', S.cadastre === 'non' || S.cadastre === 'oui');
  $('#l-libelle').closest('label').firstChild.textContent = S.cadastre === 'oui' ? 'Lieu-dit ou adresse du bien (facultatif)' : 'Emplacement décrit (repris à l’article 1er)';
  montrer('#bloc-domanialite', !!S.cadastre);
  const suppose = M.domanialiteSupposee(S.cadastre);
  const mention = $('#mention-domanialite');
  mention.textContent = S.domanialite ? (S.domanialite === suppose ? M.LIBELLE_DOMANIALITE[S.domanialite] : `${S.domanialite === 'public' ? 'Domaine public' : 'Domaine privé'} retenu (corrigé)`) : '';
  mention.className = `badge-domanialite ${S.domanialite || ''}`;
  const corrige = !!suppose && !!S.domanialite && S.domanialite !== suppose;
  $('#alerte-domanialite').textContent = corrige ? M.ALERTE_CORRECTION : '';
  montrer('#alerte-domanialite', corrige);
  montrer('#bloc-service', S.autorite === 'etat');
  const delegue = M.signataireDelegue(S);
  const durable = M.estDurable(S);
  const arrete = !prive && S.forme === 'arrete';
  montrer('#bloc-mode-delegation', delegue && S.autorite === 'etat');
  montrer('#bloc-fonction-libre', delegue);
  montrer('#bloc-subdelegation', delegue && S.autorite === 'etat' && M.modeDelegation(S) === 'subdelegation');
  montrer('#bloc-nature-durable', durable);
  montrer('#bloc-acte', !prive);
  for (const b of $$('.bloc-precedent')) b.classList.toggle('cache', S.nature === 'initial');
  montrer('#bloc-modifications', S.nature === 'modificatif');
  if (S.nature === 'modificatif') {
    const n = modificationsCalculees(S).length;
    $('#etat-modifications').textContent = S.origine
      ? `${n} article${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''} d’après la comparaison avec l’acte d’origine (changez les données aux étapes 1 à 4). Vous pouvez aussi écrire un article.`
      : 'Acte d’origine non gardé dans ce navigateur : écrivez chaque article modifié (son n° et sa nouvelle rédaction).';
  }
  montrer('#bloc-gabarit', arrete);
  montrer('#bloc-variante', durable);
  montrer('#visas-dir', S.autorite === 'etat');
  montrer('#bloc-ampliation', S.cloture === 'ampliation');
  montrer('#bloc-delai-demande', S.renouvellement === 'sur_demande');
  montrer('#bloc-preavis-retrait', durable);
  montrer('#bloc-preavis', S.resiliationBeneficiaire);
  montrer('#bloc-cosignature', arrete);
  montrer('#bloc-mention-concurrence', durable);
  montrer('#bloc-departement', S.autorite === 'etat' || S.autorite === 'departement');
  montrer('#bloc-forme', !prive);
  montrer('#bloc-famille', prive);
  montrer('#bloc-categorie', !prive);
  montrer('#bloc-precaire', !prive);
  montrer('#bloc-motif-precarite', prive && S.famillePrivee === 'convention_precaire');
  $('#info-redevance-autorite').textContent = `Redevance : ${M.AUTORITES[S.autorite]?.redevance || ''}.`;
  const c = M.CATEGORIES[S.categorie];
  $('#duree-observee').textContent = c && !prive ? `Durées observées pour « ${c.libelle} » : ${c.duree}.` : '';
  // Redevance
  $('#legende-redevance').textContent = prive ? 'Indemnité d’occupation' : 'Redevance';
  const reg = S.redevance.regime;
  const drfip = reg === 'drfip';
  montrer('#bloc-modalite', drfip);
  montrer('#bloc-montant', reg === 'montant' || reg === 'deliberation' || (drfip && S.redevance.modalite !== 'ulterieur'));
  $('#r-montant').closest('label').firstChild.textContent = drfip && S.redevance.modalite === 'fixe_variable' ? 'Part fixe (telle que fixée par la DRFIP)' : 'Montant (tel que fixé ; jamais calculé pour l’État)';
  montrer('#bloc-part-variable', drfip && S.redevance.modalite === 'fixe_variable');
  for (const b of $$('.bloc-revision')) b.classList.toggle('cache', !drfip);
  montrer('#bloc-deliberation', !!reg && reg !== 'forfait_electrique');
  const etat = S.autorite === 'etat';
  $('#libelle-deliberation').textContent = etat && (drfip || reg === 'gratuite') ? 'Avis des finances publiques visé (date et service, ou phrase entière)' : reg === 'gratuite' ? 'Délibération ou avis visé (si le motif l’exige)' : 'Délibération ou décision visée';
  $('#r-deliberation').placeholder = etat ? 'du … (avis de la DRFIP)' : 'la délibération du conseil municipal du … fixant les tarifs';
  montrer('#bloc-motif-gratuite', reg === 'gratuite' && !prive);
  montrer('#bloc-motif-libre', reg === 'gratuite' && prive);
  // Concurrence
  $('#bloc-economique legend').textContent = prive ? 'L’occupation permet-elle une activité économique ?' : 'L’occupation est-elle faite en vue d’une exploitation économique ?';
  const concurrenceMentionnee = !durable || S.mentionConcurrence;
  montrer('#bloc-economique', concurrenceMentionnee || prive);
  montrer('#bloc-concurrence', S.economique === 'oui' && !prive && concurrenceMentionnee);
  montrer('#bloc-publicite', (S.economique === 'oui' && (S.procedure === 'selection' || S.procedure === 'publicite_simple')) || (prive && S.economique === 'oui'));
  if (prive && S.economique === 'oui') { montrer('#bloc-concurrence', true); $('#procedure').closest('label').classList.add('cache'); }
  else $('#procedure').closest('label').classList.remove('cache');
  $('#publicite').closest('label').firstChild.textContent = prive ? 'Appel à manifestation d’intérêt : date et support (facultatif)' : 'Avis de publicité : date et support';
  montrer('#bloc-motif-derogation', !prive && concurrenceMentionnee && S.procedure === 'derogation');
  montrer('#bloc-motivation', !prive && concurrenceMentionnee && S.procedure === 'derogation');
  // Juridiction
  montrer('#bloc-tribunal', !prive);
  montrer('#bloc-juridiction', prive);
  $('#libelle-juridiction').textContent = S.famillePrivee === 'bail_rural' ? 'Tribunal paritaire des baux ruraux de' : 'Tribunal judiciaire de';
}

// ---------------------------------------------------------------------------------------------------------------
// Contrôles, aperçu, boutons
// ---------------------------------------------------------------------------------------------------------------
const CLASSE = { bloquant: 'ch-bloquant', 'à vérifier': 'ch-a-verifier', information: 'ch-conseil' };
let minuteur = null;
function evaluer() {
  clearTimeout(minuteur);
  // 23/12/2026 : dans un onglet en arrière-plan, Chrome étire ce délai à une seconde ; le champ portait déjà la valeur
  // tapée (tribunal…) que l'aperçu et les contrôles l'ignoraient encore. Sans délai dans ce cas, et à la sortie d'un champ.
  if (document.hidden) { evaluerTout(); return; }
  minuteur = setTimeout(evaluerTout, 120);
}
document.addEventListener('focusout', () => { if (minuteur) evaluerTout(); });
function evaluerTout() {
  clearTimeout(minuteur); minuteur = null;
  POINTS = controler(S, { aujourdhui: aujourdhui(), registre: R.lireRegistre(stockage) });
  const n = compter(POINTS);
  $('#compteurs').replaceChildren(
    el('span', { class: 'compteur bloquant', texte: `${n.bloquant} bloquant${n.bloquant > 1 ? 's' : ''}` }),
    el('span', { class: 'compteur verifier', texte: `${n['à vérifier']} à vérifier` }),
    el('span', { class: 'compteur info', texte: `${n.information} information${n.information > 1 ? 's' : ''}` }));
  $('#liste-controles').replaceChildren(...POINTS.map(p => el('div', { class: `ch-encadre controle ${CLASSE[p.niveau]}` }, [
    el('span', { class: 'regle', texte: p.niveau === 'bloquant' ? 'Bloquant' : p.niveau === 'à vérifier' ? 'À vérifier' : 'Info' }), p.message, ' ',
    el('button', { type: 'button', class: 'aller', 'data-aller': String(p.etape), texte: `étape ${p.etape}` })])));
  const bloquees = new Set(POINTS.filter(p => p.niveau === 'bloquant').map(p => p.etape));
  for (const b of $$('#etapes button[data-etape]')) b.dataset.etat = b.classList.toggle('a-des-blocages', bloquees.has(Number(b.dataset.etape))) ? 'manque' : '';
  const ok = telechargeable(POINTS, $('#verifie').checked);
  const aVerifier = n['à vérifier'] > 0;
  montrer('#bloc-verifie', !n.bloquant && aVerifier);
  for (const id of ['#imprimer', '#telecharger-docx', '#copier-texte', '#enregistrer-registre']) $(id).disabled = !ok;
  const m = $('#etat-telechargement');
  m.textContent = n.bloquant ? `${n.bloquant} point${n.bloquant > 1 ? 's' : ''} bloquant${n.bloquant > 1 ? 's' : ''} à corriger avant le téléchargement (colonne « Contrôles en direct »).`
    : (aVerifier && !$('#verifie').checked ? 'Cochez « J’ai pris connaissance des points à vérifier » pour télécharger.' : '');
  montrer('#etat-telechargement', !!m.textContent);
  $('#apercu-acte').innerHTML = rendreActe(contenuActe(S));       // texte échappé par rendreActe
  if (!ACTE_GARDE) R.ecrireBrouillon(stockage, S);
}

function changer() { adapter(); evaluer(); }
function toutAfficher() { remplirChoix(); versChamps(); afficherParcelle(); changer(); allerA(1); }

// ---------------------------------------------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------------------------------------------
function allerA(n) {
  etape = Math.min(Math.max(1, n), NB_ETAPES);
  for (const s of $$('.etape')) s.classList.toggle('active', Number(s.dataset.etape) === etape);
  for (const b of $$('#etapes button[data-etape]')) { if (Number(b.dataset.etape) === etape) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); }
  $('#precedent').disabled = etape === 1;
  $('#suivant').disabled = etape === NB_ETAPES;
  if (etape === NB_ETAPES) evaluerTout();
}

// ---------------------------------------------------------------------------------------------------------------
// Cadastre et lieu
// ---------------------------------------------------------------------------------------------------------------
const departementDe = insee => (/^9[78]/.test(insee || '') ? insee.slice(0, 3) : String(insee || '').slice(0, 2));
let inseeConnu = S.parcelle.insee || S.lieu.insee || '';
function proposerAutorite() {
  const insee = S.parcelle.insee || S.lieu.insee;
  // Tribunal administratif du département de la commune (publication-arretes/js/tribunaux.mjs) ; une saisie de l'agent reste
  if (insee && (!S.tribunal.trim() || S.tribunal === nomTribunal(departementDe(inseeConnu)))) S.tribunal = nomTribunal(departementDe(insee));
  if (insee) inseeConnu = insee;
  if (insee && !S.departement) S.departement = nomDepartement(insee.startsWith('97') ? insee.slice(0, 3) : insee.slice(0, 2));
  if (!S.nomAutorite) S.nomAutorite = M.nomAutoritePropose(S);
}
async function lireLaParcelle() {
  const etat = $('#etat-parcelle');
  const ref = C.normaliserReference(S.parcelle);
  if (ref.erreurs.length) { etat.textContent = `À compléter : ${ref.erreurs.join(' ; ')}.`; return; }
  etat.textContent = 'Lecture du cadastre (API Carto de l’IGN)…';
  $('#lire-parcelle').disabled = true;
  try {
    const p = await C.chercherParcelle(ref);
    if (!p) { etat.textContent = `Aucune parcelle ${ref.section} ${ref.numero} dans la commune ${ref.insee}.`; S.parcelle.lue = false; $('#fiche-parcelle').classList.add('cache'); }
    else {
      Object.assign(S.parcelle, { insee: p.insee, section: p.section, numero: p.numero, idu: p.idu, commune: p.commune, surface_m2: p.surface_m2, lue: true });
      if (!S.surface_m2 && p.surface_m2 && S.domanialite === 'prive') S.surface_m2 = String(p.surface_m2);
      proposerAutorite();
      etat.textContent = 'Parcelle lue (lecture seule).';
      afficherParcelle();
    }
  } catch (e) { etat.textContent = e.message; S.parcelle.lue = false; }
  $('#lire-parcelle').disabled = false;
  versChamps(); changer();
}
function afficherParcelle() {
  const p = S.parcelle, d = $('#fiche-parcelle');
  if (!p.lue) { d.classList.add('cache'); return; }
  const ligne = (k, v) => [el('dt', { texte: k }), el('dd', { texte: v })];
  d.replaceChildren(...ligne('Commune', `${p.commune} (${p.insee})`), ...ligne('Parcelle', `section ${p.section} n° ${p.numero}`),
    ...ligne('Contenance cadastrale', p.surface_m2 === null ? '—' : `${p.surface_m2.toLocaleString('fr-FR')} m²`), ...ligne('Identifiant', p.idu));
  d.classList.remove('cache');
}
async function chercherLieu() {
  const q = $('#l-recherche').value.trim() || S.lieu.libelle;
  const etat = $('#etat-lieu'), ul = $('#resultats-lieu');
  if (q.length < 3) { etat.textContent = 'Saisir au moins trois caractères.'; return; }
  etat.textContent = 'Recherche (géocodage de l’IGN)…';
  try {
    lieuxTrouves = await C.geocoder(q);
    ul.replaceChildren(...lieuxTrouves.map((x, i) => el('li', {}, el('button', { type: 'button', 'data-lieu': String(i), texte: x.libelle }))));
    montrer('#resultats-lieu', lieuxTrouves.length > 0);
    etat.textContent = lieuxTrouves.length ? 'Choisir le lieu :' : 'Aucun lieu trouvé.';
  } catch (e) { etat.textContent = e.message; }
}
function choisirLieu(i) {
  const x = lieuxTrouves[i];
  if (!x) return;
  Object.assign(S.lieu, { lat: x.lat, lon: x.lon, insee: x.insee, commune: x.commune });
  if (!S.lieu.libelle) S.lieu.libelle = x.libelle;
  proposerAutorite();
  montrer('#resultats-lieu', false);
  $('#etat-lieu').textContent = `Point retenu : ${x.libelle} (${x.lat.toFixed(5)}, ${x.lon.toFixed(5)}).`;
  montrer('#verifier-point', true);
  versChamps(); changer();
}
async function verifierPoint() {
  const etat = $('#etat-lieu');
  if (!C.coordonneesValides(S.lieu.lon, S.lieu.lat)) return;
  etat.textContent = 'Lecture du cadastre sous ce point…';
  try {
    const p = await C.parcelleAuPoint(S.lieu.lon, S.lieu.lat);
    etat.textContent = p ? `Le point tombe sur la parcelle ${p.section} ${p.numero} (${p.surface_m2 ?? '?'} m²) : emplacement peut-être cadastré. Indication seulement : un point posé sur une voie peut tomber sur une parcelle voisine.`
      : 'Aucune parcelle sous ce point : emplacement non cadastré (domaine public supposé).';
  } catch (e) { etat.textContent = e.message; }
}

// ---------------------------------------------------------------------------------------------------------------
// Produits
// ---------------------------------------------------------------------------------------------------------------
const nomFichier = ext => `${(S.numero || 'acte').replace(/[^\w.-]+/g, '_')}-aot.${ext}`;
function telecharger(octets, nom, type) {
  const url = URL.createObjectURL(new Blob([octets], { type }));
  const a = el('a', { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const pret = () => telechargeable(POINTS, $('#verifie').checked);
let finImpression = null;
function imprimer() {
  evaluerTout();
  if (!pret()) return;
  if (finImpression) finImpression();
  const titrePage = document.title;
  $('#zone-impression').innerHTML = rendreActe(contenuActe(S));
  document.body.classList.add('impression-acte');
  document.title = nomFichier('pdf').replace(/\.pdf$/, '');
  window.print();
  finImpression = nettoyerAuRetour(document, () => { document.body.classList.remove('impression-acte'); $('#zone-impression').innerHTML = ''; document.title = titrePage; finImpression = null; });
}
async function copierTexte() {
  evaluerTout();
  if (!pret()) return;
  const txt = texteActe(contenuActe(S));
  const zone = $('#texte-a-copier');
  try { await navigator.clipboard.writeText(txt); $('#etat-produits').textContent = 'Texte de l’acte copié : collez-le dans votre traitement de texte.'; zone.classList.add('cache'); document.dispatchEvent(new CustomEvent('infracarto:mesure', { detail: 'fini' })); }
  catch { zone.value = txt; zone.classList.remove('cache'); zone.focus(); zone.select(); $('#etat-produits').textContent = 'Copie automatique impossible : le texte est sélectionné ci-dessous (Ctrl+C ou ⌘+C).'; }
}
function inscrire() {
  evaluerTout();
  if (!pret()) return;
  try {
    R.enregistrer(stockage, R.entreeDepuisSaisie(S, { libelleCategorie: M.CATEGORIES[S.categorie]?.libelle || '', famille: familleTexte(S) }));
    const garde = R.enregistrerActe(stockage, S);
    $('#etat-produits').textContent = `Acte n° ${S.numero} inscrit au registre de ce navigateur${garde ? ' (acte complet gardé pour le renouveler ou le modifier)' : ' ; stockage plein : l’acte complet n’a pas pu être gardé, enregistrez le projet (.json)'}.`;
  } catch (e) { $('#etat-produits').textContent = e.message; }
  afficherRegistre(); evaluerTout();
}

// ---------------------------------------------------------------------------------------------------------------
// Registre
// ---------------------------------------------------------------------------------------------------------------
let suiviOuvert = '';
function afficherRegistre() {
  const reglages = R.lireReglages(stockage);
  if (document.activeElement !== $('#seuils-etat')) $('#seuils-etat').value = reglages.etat;
  if (document.activeElement !== $('#seuils-autres')) $('#seuils-autres').value = reglages.autres;
  const l = R.echeances(R.lireRegistre(stockage), aujourdhui(), reglages);
  const actes = R.lireActes(stockage);
  const bouton = (attr, n, texte, aria) => el('button', { type: 'button', [attr]: n, 'aria-label': `${aria} ${n}`, texte });
  $('#table-registre tbody').replaceChildren(...l.map(e => el('tr', { class: `etat-${e.etat}` }, [
    el('td', { texte: e.numero }), el('td', { texte: e.objet }), el('td', { texte: [e.axe, e.lieu, e.commune].filter(Boolean).join(', ') }), el('td', { texte: M.dateCourte(e.fin) }),
    el('td', {}, el('span', { class: `echeance ${e.etat}`, texte: e.libelle + (e.etat === 'proche' ? ` (${e.jours} j)` : '') })),
    el('td', {}, el('span', { class: 'outils' }, [
      bouton('data-suivi', e.numero, 'Suivi', 'Suivi de l’acte'),
      bouton('data-renouveler', e.numero, 'Renouveler', 'Renouveler l’acte'),
      bouton('data-modifier', e.numero, 'Modifier', 'Arrêté modificatif de l’acte'),
      bouton('data-retirer', e.numero, 'Retirer', 'Retirer du registre l’acte'),
      actes[e.numero] ? null : el('span', { class: 'petit', texte: ' (sans acte complet)' })])),
  ])));
  montrer('#registre-vide', l.length === 0);
  $('#exporter-registre').disabled = $('#vider-registre').disabled = l.length === 0;
  const proches = l.filter(e => e.etat === 'proche');
  const a = $('#alerte-echeances');
  a.replaceChildren(...(proches.length ? [el('strong', { texte: `Échéance proche : ${proches.length} acte${proches.length > 1 ? 's' : ''}. ` }),
    proches.map(e => `n° ${e.numero} (fin le ${M.dateCourte(e.fin)}, ${e.libelle})`).join(', '), ' — ', el('a', { href: '#registre', texte: 'voir le registre' })] : []));
  montrer('#alerte-echeances', proches.length > 0);
  if (suiviOuvert && !l.some(e => e.numero === suiviOuvert)) fermerSuivi();
}
// Champs du suivi : [sélecteur, champ, date ?]
const SUIVI = [['#s-numero-ordre', 'numeroOrdre'], ['#s-petitionnaire', 'petitionnaire'], ['#s-contact', 'contact'], ['#s-date-signature', 'dateSignature', true],
  ['#s-acte-precedent', 'actePrecedent'], ['#s-nouvelle', 'nouvelleAOT'], ['#s-envoi-drfip', 'envoiDrfip', true], ['#s-retour-drfip', 'retourDrfip', true],
  ['#s-envoi-signature', 'envoiSignature', true], ['#s-raa', 'raa'], ['#s-statut', 'statut'], ['#s-relances', 'relances']];
function ouvrirSuivi(numero) {
  const e = R.lireRegistre(stockage).find(x => x.numero === numero);
  if (!e) return;
  suiviOuvert = numero;
  $('#t-suivi').textContent = `Suivi de l’acte n° ${numero}`;
  for (const [sel, k, date] of SUIVI) $(sel).value = date ? lireDate(e[k]) : e[k] || '';
  montrer('#panneau-suivi', true);
  $('#panneau-suivi').scrollIntoView({ block: 'nearest' });
  $('#s-numero-ordre').focus();
}
function fermerSuivi() { suiviOuvert = ''; montrer('#panneau-suivi', false); }
function enregistrerSuivi() {
  if (!suiviOuvert) return;
  const ancien = R.lireRegistre(stockage).find(x => x.numero === suiviOuvert) || {};
  // Une date importée illisible (« ?? », texte) est gardée telle quelle tant que le champ reste vide.
  const v = Object.fromEntries(SUIVI.map(([sel, k, date]) => [k, date && !$(sel).value && ancien[k] && !lireDate(ancien[k]) ? ancien[k] : $(sel).value]));
  try { R.majSuivi(stockage, suiviOuvert, v); $('#etat-registre').textContent = `Suivi de l’acte n° ${suiviOuvert} enregistré dans ce navigateur.`; }
  catch (e) { $('#etat-registre').textContent = e.message; }
  afficherRegistre();
}

// ---------------------------------------------------------------------------------------------------------------
// Reprendre un acte : renouveler, modifier, projet .json
// ---------------------------------------------------------------------------------------------------------------
const numeroLibre = () => M.prochainNumero(new Date().getFullYear(), R.lireRegistre(stockage).map(e => e.numero));
function charger(nouvelle, message, etapeVisee = 1) {
  S = nouvelle;
  $('#verifie').checked = false; $('#etat-parcelle').textContent = ''; $('#etat-lieu').textContent = '';
  remplirChoix(); versChamps(); afficherParcelle(); changer(); allerA(etapeVisee);
  $('#etat-produits').textContent = message;
  const info = $('#etat-entree'); info.textContent = message; info.classList.remove('cache');
  $('.etape.active')?.scrollIntoView({ block: 'start' });
}
function reprendre(base, genre, { complet = true } = {}) {
  if (!base) return;
  if (!confirm(`${genre === 'renouvellement' ? 'Renouveler' : 'Modifier'} l’acte n° ${base.numero || '…'} ? La saisie en cours sera remplacée (enregistrez-la d’abord en projet .json si besoin).`)) return;
  const n = numeroLibre();
  const s = genre === 'renouvellement' ? P.preparerRenouvellement(base, { numero: n }) : P.preparerModificatif(base, { numero: n });
  if (!s) return;
  if (!complet) s.origine = null;      // acte importé du tableau de suivi : pas de texte d'origine à comparer
  charger(s, genre === 'renouvellement'
    ? `Renouvellement de l’acte n° ${s.actePrecedent.numero} : données reprises, acte précédent visé, période du ${M.dateCourte(s.debut)} au ${M.dateCourte(s.fin)}. Vérifiez la redevance (nouvel avis des finances publiques) et les dates.`
    : `Arrêté modificatif de l’acte n° ${s.actePrecedent.numero} : changez les données concernées ; les articles modifiés sont rédigés par comparaison${complet ? '' : ' (acte d’origine non gardé : écrivez-les à l’étape 2)'}.`, genre === 'renouvellement' ? 3 : 2);
}
function reprendreDuRegistre(numero, genre) {
  const complet = R.lireActe(stockage, numero);
  const e = R.lireRegistre(stockage).find(x => x.numero === numero);
  const base = complet ? M.normaliserSaisie(complet) : e ? P.saisieDepuisEntree(e) : null;
  reprendre(base, genre, { complet: !!complet });
}
async function ouvrirProjet(fichier) {
  if (!fichier) return;
  const r = P.lireProjet(await fichier.text());
  if (r.erreur) { $('#etat-produits').textContent = r.erreur; return; }
  if (!confirm('Ouvrir ce projet ? La saisie en cours sera remplacée.')) return;
  charger(r.saisie, `Projet n° ${r.saisie.numero || '…'} ouvert (${fichier.name}). Pour en faire un renouvellement ou un modificatif : « Renouveler cet acte » ou « Modifier cet acte ».`, 5);
}
async function importerTableau(fichier) {
  if (!fichier) return;
  const etat = $('#etat-registre');
  if (/\.(ods|xlsx?|odt)$/i.test(fichier.name)) { etat.textContent = 'Tableur : enregistrez d’abord l’onglet au format CSV (séparateur « ; »), puis importez ce fichier.'; return; }
  const r = importerSuivi(await fichier.text());
  if (r.erreur) { etat.textContent = r.erreur; return; }
  try {
    const f = R.fusionnerImport(stockage, r.entrees);
    etat.textContent = `Import : ${f.ajoutes} acte${f.ajoutes > 1 ? 's' : ''} ajouté${f.ajoutes > 1 ? 's' : ''}, ${f.misAJour} mis à jour.`
      + (r.ignorees.length ? ` ${r.ignorees.length} remarque${r.ignorees.length > 1 ? 's' : ''} : ${r.ignorees.slice(0, 5).map(x => `ligne ${x.ligne}, ${x.raison}`).join(' ; ')}${r.ignorees.length > 5 ? ' ; …' : ''}.` : '')
      + (r.inconnues.length ? ` Colonnes non reprises : ${r.inconnues.slice(0, 6).join(', ')}.` : '');
  } catch (e) { etat.textContent = e.message; }
  afficherRegistre(); evaluerTout();
}
// Champ plein : le dire au lieu de couper en silence.
function signalerLimite(x) {
  if (!(x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement) || !(x.maxLength > 0)) return;
  const lab = x.closest('label');
  if (!lab) return;
  let m = lab.querySelector('.limite-atteinte');
  const plein = x.value.length >= x.maxLength;
  if (plein && !m) { m = el('span', { class: 'limite-atteinte', role: 'status' }); lab.appendChild(m); }
  if (m) m.textContent = plein ? `Limite de ${x.maxLength} caractères atteinte : la suite n’est pas prise.` : '';
}

// ---------------------------------------------------------------------------------------------------------------
// Point d'entrée du lot 2 (carte « Je valorise mon domaine public ») et de l'adresse
// ---------------------------------------------------------------------------------------------------------------
/** Préremplit l'assistant : { insee, section, numero, cadastre, lat, lon, lieu, domanialite, gestionnaire }. */
export async function initialiser(params = {}, { nouvelle = true } = {}) {
  if (nouvelle) { S = M.nouvelleSaisie(); S.numero = M.prochainNumero(new Date().getFullYear(), R.lireRegistre(stockage).map(e => e.numero)); }
  const { ignores, lireParcelle } = preremplir(S, params);
  proposerAutorite();
  remplirChoix(); versChamps(); changer(); allerA(1);
  const info = $('#etat-entree');
  const source = params.origine === 'arrete' ? 'votre arrêté : commune, lieu, dates' : lireParcelle ? 'une parcelle' : 'un emplacement';
  info.textContent = `Assistant prérempli depuis ${source} (${M.LIBELLE_DOMANIALITE[S.domanialite] || 'domanialité à choisir'}).${params.origine === 'arrete' ? ' Restent le bénéficiaire, l’emprise et la redevance.' : ''}${ignores.length ? ` Paramètres ignorés : ${ignores.join(', ')}.` : ''}`;
  info.classList.remove('cache');
  if (lireParcelle) await lireLaParcelle();
  return S;
}

// Un acte est déjà commencé dans ce navigateur : il n'est ni rouvert ni remplacé sans le dire. D'ici le choix, l'acte
// affiché est vierge, ses étapes sont cachées et rien n'est écrit par-dessus l'acte gardé.
const numeroSuivant = () => M.prochainNumero(new Date().getFullYear(), R.lireRegistre(stockage).map(e => e.numero));
function proposerReprise(params = null) {
  const info = $('#etat-entree'), garde = ACTE_GARDE, le = R.dateDuBrouillon(stockage);
  const fermer = () => { ACTE_GARDE = null; document.body.classList.remove('acte-a-choisir'); info.classList.add('cache'); };
  const bouton = (texte, faire) => { const b = el('button', { type: 'button', class: 'ch-b2', texte }); b.addEventListener('click', faire); return b; };
  info.replaceChildren(
    el('p', { texte: `Vous avez un brouillon${le ? ` du ${le}` : ' (date inconnue)'} : ${resumeActe(garde)}. « Nouvel acte » l’efface ; pour le garder, reprenez-le et enregistrez son projet (dernière étape).` }),
    el('div', { class: 'boutons' }, [bouton('Reprendre', () => { fermer(); S = garde; if (!S.numero) S.numero = numeroSuivant(); toutAfficher(); }),
      bouton('Nouvel acte', () => { fermer(); R.effacerBrouillon(stockage); if (params) initialiser(params); else toutAfficher(); })]));
  document.body.classList.add('acte-a-choisir');
  info.classList.remove('cache');
}

// ---------------------------------------------------------------------------------------------------------------
// Écouteurs
// ---------------------------------------------------------------------------------------------------------------
function brancher() {
  for (const [sel, , ecrire] of CHAMPS) { const e = $(sel); if (!e) continue; e.addEventListener(e.tagName === 'SELECT' ? 'change' : 'input', () => { ecrire(e.value); changer(); }); }
  for (const [sel, , ecrire] of CASES) $(sel).addEventListener('change', ev => { ecrire(ev.target.checked); changer(); });
  document.addEventListener('change', ev => {
    const x = ev.target;
    if (x.name === 'cadastre') { S.cadastre = x.value; S.domanialite = M.domanialiteSupposee(x.value); S.affectationVerifiee = false; if (S.domanialite === 'prive') S.forme = 'convention'; remplirChoix(); versChamps(); changer(); }
    else if (x.name === 'autorite') { M.appliquerAutorite(S, x.value); const p = M.nomAutoritePropose(S); if (p) S.nomAutorite = p; proposerAutorite(); remplirChoix(); versChamps(); changer(); }
    else if (x.name === 'categorie') { M.appliquerCategorie(S, x.value); versChamps(); changer(); }
    else if (x.name === 'forme') { S.forme = x.value; changer(); }
    else if (x.name === 'famille') { S.famillePrivee = x.value; changer(); }
    else if (x.name === 'variante') { S.variante = x.value; changer(); }
    else if (x.id === 'nature-durable') { M.appliquerNatureDurable(S, x.value); versChamps(); changer(); }
    else if (x.id === 'clause-type' && x.value) { const c = M.CLAUSES_PRESCRIPTIONS[x.value]; if (c && !S.prescriptions.includes(c)) S.prescriptions = [S.prescriptions.trim(), c].filter(Boolean).join('\n'); x.value = ''; versChamps(); changer(); }
    else if (x.dataset?.visaActif !== undefined) { const v = S.visasLibres[Number(x.dataset.visaActif)]; if (v) { v.actif = x.checked; x.closest('.ligne-editable')?.classList.toggle('inactive', !x.checked); changer(); } }
    else if (x.id === 'ouvrir-projet') { ouvrirProjet(x.files?.[0]).finally(() => { x.value = ''; }); }
    else if (x.id === 'importer-suivi') { importerTableau(x.files?.[0]).finally(() => { x.value = ''; }); }
    else if (x.id === 'seuils-etat' || x.id === 'seuils-autres') { R.ecrireReglages(stockage, { etat: $('#seuils-etat').value, autres: $('#seuils-autres').value }); afficherRegistre(); }
    else if (x.name === 'regime') { S.redevance.regime = x.value; changer(); }
    else if (x.name === 'economique') { S.economique = x.value; if (x.value === 'non') S.procedure = ''; versChamps(); changer(); }
    else if (x.id === 'domanialite') { S.domanialite = x.value; if (x.value === 'prive') { S.forme = 'convention'; } else if (M.CATEGORIES[S.categorie]) S.forme = M.CATEGORIES[S.categorie].forme; remplirChoix(); versChamps(); changer(); }
    else if (x.id === 'verifie') evaluerTout();
  });
  $('#signataire').addEventListener('change', e => { S.signataire = e.target.value; changer(); });
  document.addEventListener('input', ev => {
    const x = ev.target;
    signalerLimite(x);
    if (x.dataset?.visaTexte !== undefined) { const v = S.visasLibres[Number(x.dataset.visaTexte)]; if (v) { v.texte = x.value; changer(); } }
    else if (x.dataset?.modifArticle !== undefined) { const m = S.modifications[Number(x.dataset.modifArticle)]; if (m) { m.article = x.value; changer(); } }
    else if (x.dataset?.modifTexte !== undefined) { const m = S.modifications[Number(x.dataset.modifTexte)]; if (m) { m.texte = x.value; changer(); } }
  });
  $('#liste-visas').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const l = S.visasLibres; const d = b.dataset;
    if (d.visaRetirer !== undefined) l.splice(Number(d.visaRetirer), 1);
    else if (d.visaHaut !== undefined) { const i = Number(d.visaHaut); if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]]; }
    else if (d.visaBas !== undefined) { const i = Number(d.visaBas); if (i < l.length - 1) [l[i + 1], l[i]] = [l[i], l[i + 1]]; }
    else return;
    rendreVisas(); changer();
  });
  $('#ajouter-visa').addEventListener('click', () => { S.visasLibres.push({ texte: 'Vu ', actif: true }); rendreVisas(); changer(); const z = $$('#liste-visas textarea'); z[z.length - 1]?.focus(); });
  $('#visas-dir').addEventListener('click', () => {
    const deja = new Set(S.visasLibres.map(v => v.texte.trim()));
    const n = M.VISAS_DIR.filter(v => !deja.has(v));
    S.visasLibres.push(...n.map(texte => ({ texte, actif: true })));
    rendreVisas(); changer();
  });
  $('#liste-modifications').addEventListener('click', e => { const b = e.target.closest('[data-modif-retirer]'); if (b) { S.modifications.splice(Number(b.dataset.modifRetirer), 1); rendreModifications(); changer(); } });
  $('#ajouter-modification').addEventListener('click', () => { S.modifications.push({ article: '', texte: '' }); rendreModifications(); changer(); $$('#liste-modifications input')[S.modifications.length - 1]?.focus(); });
  $('#duree-5ans').addEventListener('click', () => { if (M.dateValide(S.debut)) { S.fin = M.decaler(M.decaler(S.debut, { ans: 5 }), { jours: -1 }); versChamps(); changer(); } else $('#debut').focus(); });
  $('#enregistrer-projet').addEventListener('click', () => { telecharger(new TextEncoder().encode(P.projetJSON(S)), nomFichier('json').replace(/-aot\.json$/, '-projet-aot.json'), 'application/json'); $('#etat-produits').textContent = 'Projet enregistré dans vos téléchargements (fichier .json, à rouvrir par « Ouvrir un projet »). Il contient le bénéficiaire : rangez-le comme un dossier de travail.'; });
  $('#renouveler-acte').addEventListener('click', () => reprendre(M.normaliserSaisie(JSON.parse(JSON.stringify(S))), 'renouvellement'));
  $('#modifier-acte').addEventListener('click', () => reprendre(M.normaliserSaisie(JSON.parse(JSON.stringify(S))), 'modificatif'));
  $('#enregistrer-suivi').addEventListener('click', enregistrerSuivi);
  $('#fermer-suivi').addEventListener('click', fermerSuivi);
  $('#lire-parcelle').addEventListener('click', lireLaParcelle);
  $('#p-numero').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lireLaParcelle(); } });
  $('#chercher-lieu').addEventListener('click', chercherLieu);
  $('#l-recherche').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); chercherLieu(); } });
  $('#resultats-lieu').addEventListener('click', e => { const b = e.target.closest('[data-lieu]'); if (b) choisirLieu(Number(b.dataset.lieu)); });
  $('#verifier-point').addEventListener('click', verifierPoint);
  $('#etapes').addEventListener('click', e => { const b = e.target.closest('[data-etape]'); if (b) allerA(Number(b.dataset.etape)); });
  $('#liste-controles').addEventListener('click', e => { const b = e.target.closest('[data-aller]'); if (b) { allerA(Number(b.dataset.aller)); $('.etape.active')?.scrollIntoView({ block: 'start' }); } });
  $('#precedent').addEventListener('click', () => allerA(etape - 1));
  $('#suivant').addEventListener('click', () => allerA(etape + 1));
  $('#imprimer').addEventListener('click', imprimer);
  $('#telecharger-docx').addEventListener('click', () => { evaluerTout(); if (pret()) telecharger(docxDeLActe(contenuActe(S)), nomFichier('docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); });
  $('#copier-texte').addEventListener('click', copierTexte);
  $('#enregistrer-registre').addEventListener('click', inscrire);
  $('#nouveau').addEventListener('click', () => {
    if (!confirm('Commencer un nouvel acte ? La saisie en cours sera effacée de ce navigateur.')) return;
    R.effacerBrouillon(stockage);
    S = M.nouvelleSaisie(); S.numero = M.prochainNumero(new Date().getFullYear(), R.lireRegistre(stockage).map(e => e.numero));
    $('#verifie').checked = false; $('#etat-produits').textContent = ''; $('#etat-parcelle').textContent = ''; $('#etat-lieu').textContent = '';
    toutAfficher();
  });
  $('#table-registre').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.suivi) ouvrirSuivi(d.suivi);
    else if (d.renouveler) reprendreDuRegistre(d.renouveler, 'renouvellement');
    else if (d.modifier) reprendreDuRegistre(d.modifier, 'modificatif');
    else if (d.retirer && confirm(`Retirer l’acte n° ${d.retirer} du registre de ce navigateur ?`)) { R.retirer(stockage, d.retirer); afficherRegistre(); evaluerTout(); }
  });
  $('#exporter-registre').addEventListener('click', () => telecharger(new TextEncoder().encode(registreCSV(R.lireRegistre(stockage), aujourdhui(), { reglages: R.lireReglages(stockage), actes: R.lireActes(stockage) })), 'suivi-aot.csv', 'text/csv;charset=utf-8'));
  $('#vider-registre').addEventListener('click', () => { if (confirm('Vider le registre de ce navigateur ? Les actes inscrits n’y figureront plus (exportez-le d’abord si besoin).')) { R.vider(stockage); afficherRegistre(); evaluerTout(); } });
}

// ---------------------------------------------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------------------------------------------
remplirListesFixes();
brancher();
const params = parametresDeLAdresse(location.search, location.hash);
afficherRegistre();
const prerempli = Object.keys(params).length > 0;
// L'adresse a servi : retirée, pour qu'un rechargement de la page ne remplace pas ce qui a été écrit depuis.
if (prerempli) history.replaceState(null, '', location.pathname);
if (prerempli ? acteCommence(S) : acteEntame(S)) { ACTE_GARDE = S; S = M.nouvelleSaisie(); }
if (!S.numero) S.numero = numeroSuivant();
if (prerempli && !ACTE_GARDE) await initialiser(params);
else {
  toutAfficher();
  if (ACTE_GARDE) proposerReprise(prerempli ? params : null);
}
