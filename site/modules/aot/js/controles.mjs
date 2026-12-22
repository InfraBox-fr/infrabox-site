// Maquette « Occupation du domaine public » (AOT) : contrôles en direct.
// Pur. Trois niveaux, comme le module de rédaction des arrêtés : « bloquant » (empêche l'export), « à vérifier »
// (export possible une fois la case « J'ai pris connaissance » cochée), « information ».
// Les six contrôles bloquants de fond viennent des défauts réels du corpus (STRUCTURE-TYPE § 5, BESOINS-COMMUNES § 1) :
//   B1 tacite reconduction sur le domaine public ; B2 gratuité sans motif ; B3 exploitation économique sans publicité
//   ni dispense ; B4 voies de recours ; B5 durée ; B6 caractère précaire et révocable de l'AOT ordinaire.
import { contientPersonne } from '../../publication-arretes/js/personnes.mjs';
import {
  AUTORITES, CATEGORIES, REGIMES, MOTIFS_GRATUITE, MOTIFS_DEROGATION, VISAS_DIR, dateValide, dateCourte, ecartJours, decaler, domanialiteSupposee,
  ALERTE_CORRECTION, verifierSiret, signataireDelegue, modeDelegation, estDurable,
} from './modeles.mjs';
import { contenuActe, visas, mentionConcurrence, modificationsCalculees } from './acte.mjs';

// Le détecteur de noms (module des arrêtés) réagit aussi aux mots de rôle (« bénéficiaire », « pétitionnaire ») : seuls,
// ils ne nomment personne. On les neutralise avant la recherche ; une civilité ou « société » suivies d’un nom restent signalées.
const ROLES = /(^|[^\p{L}])(demandeurs?|demanderesses?|pétitionnaires?|bénéficiaires?|requérants?)(?![\p{L}])/giu;
export const contientNom = v => contientPersonne(String(v ?? '').replace(ROLES, '$1occupant'));

export const NIVEAUX = ['bloquant', 'à vérifier', 'information'];
const t = v => String(v ?? '').trim();
const point = (niveau, code, etape, message) => ({ niveau, code, etape, message });

// Étapes du parcours : 1 Emplacement, 2 Autorité et forme, 3 Bénéficiaire et durée, 4 Redevance et concurrence,
// 5 Signature, aperçu et téléchargement.
export function controler(s, { aujourdhui = '', registre = [] } = {}) {
  const P = [];
  const B = (code, etape, m) => P.push(point('bloquant', code, etape, m));
  const V = (code, etape, m) => P.push(point('à vérifier', code, etape, m));
  const I = (code, etape, m) => P.push(point('information', code, etape, m));
  const prive = s.domanialite === 'prive';
  const publicAOT = s.domanialite === 'public';
  const c = CATEGORIES[s.categorie];
  const r = s.redevance || {};

  // ---- Étape 1 : emplacement et domanialité ----
  if (!s.cadastre) B('emplacement', 1, 'Dire si l’emplacement est cadastré : c’est ce qui propose la domanialité.');
  if (s.cadastre && !s.domanialite) B('domanialite', 1, 'Domanialité à choisir (domaine public ou domaine privé supposé).');
  if (s.cadastre === 'oui' && !(t(s.parcelle.section) && t(s.parcelle.numero))) B('parcelle', 1, 'Référence cadastrale incomplète (section et numéro).');
  if (s.cadastre === 'non' && !t(s.lieu.libelle)) B('lieu', 1, 'Décrire l’emplacement (voie, place, quai…) : il figure à l’article 1er.');
  if (s.cadastre === 'oui' && s.parcelle.section && !s.parcelle.lue) I('parcelle-non-lue', 1, 'Parcelle non lue dans le cadastre (API Carto de l’IGN) : surface et commune non vérifiées.');
  const suppose = domanialiteSupposee(s.cadastre);
  if (suppose && s.domanialite && s.domanialite !== suppose) V('domanialite-corrigee', 1, `Domanialité corrigée (${s.domanialite === 'public' ? 'domaine public' : 'domaine privé'} retenu contre la présomption du cadastre). ${ALERTE_CORRECTION}`);
  else if (suppose && !s.affectationVerifiee) V('affectation', 1, 'Présomption tirée du cadastre, à confirmer : cocher « j’ai vérifié l’affectation du bien ».');

  // ---- Étape 2 : autorité, forme, catégorie ----
  if (!AUTORITES[s.autorite]) B('autorite', 2, 'Autorité à choisir.');
  if (!t(s.nomAutorite)) B('nom-autorite', 2, 'Nom de l’autorité à saisir (« Commune de … », « Préfecture de … »).');
  if (publicAOT && !c) B('categorie', 2, 'Catégorie d’occupation à choisir.');
  if (c && !c.autorites.includes(s.autorite)) B('categorie-autorite', 2, `La catégorie « ${c.libelle} » ne relève pas de cette autorité.`);
  if (!t(s.objet)) B('objet', 2, 'Objet de l’occupation à saisir (« installation d’une terrasse ouverte »…).');
  if (s.autorite === 'etat' && !t(s.service)) V('service', 2, 'Service instructeur de l’État à préciser (DDTM, DIR…).');
  if (signataireDelegue(s) && !t(s.delegation)) V('delegation', 2, 'Signataire délégué : viser l’acte de délégation.');
  if (s.signataire === 'autre' && !t(s.fonctionLibre)) B('fonction', 2, 'Écrire la fonction du signataire (« le chef du district … », « la cheffe du service … »).');
  if (signataireDelegue(s) && s.autorite === 'etat' && modeDelegation(s) === 'subdelegation' && !t(s.subdelegation)) V('subdelegation', 2, 'Signature par subdélégation : viser aussi l’arrêté de subdélégation.');
  const durable = estDurable(s);
  const visasActifs = (s.visasLibres || []).filter(v => v.actif !== false && t(v.texte));
  if (publicAOT && s.forme === 'arrete') {
    for (const v of visasActifs) if (/…|\.\.\.|\[/.test(v.texte)) V('visa-incomplet', 2, `Visa à compléter (date, référence) : « ${t(v.texte).replace(/ ;$/, '')} ».`);
    if (visasActifs.some(v => VISAS_DIR.includes(t(v.texte)) || VISAS_DIR.includes(`${t(v.texte).replace(/[ ;]+$/, '')} ;`))) V('visas-dir', 2, 'Visas types d’une DIR : intitulés et dates relevés dans les actes d’un district, à relire sur les textes en vigueur ; retirer ceux qui ne s’appliquent pas.');
    if (s.cloture === 'ampliation' && !t(s.ampliation)) V('ampliation', 2, 'Clôture par ampliation : écrire la liste des destinataires (une ligne par destinataire).');
  }
  if (s.nature === 'modificatif') {
    if (prive || s.forme === 'convention') B('modificatif', 2, 'Arrêté modificatif : seulement pour un arrêté (l’avenant d’une convention n’est pas rédigé ici).');
    if (!t(s.actePrecedent?.numero)) B('acte-precedent', 2, 'Arrêté modificatif : n° de l’arrêté modifié à saisir.');
    else if (!modificationsCalculees(s).length && !(s.modifications || []).some(m => t(m.texte))) B('modifications', 2, 'Arrêté modificatif : aucune modification. Changez une donnée de l’acte (dates, objet, redevance…) ou écrivez l’article modifié.');
  }
  if (s.nature === 'renouvellement' && !t(s.actePrecedent?.numero)) V('acte-precedent', 2, 'Renouvellement : saisir le n° de l’acte précédent (il est visé et sert au suivi du registre).');
  if (publicAOT && c && s.forme !== c.forme) V('forme', 2, `Pour « ${c.libelle} », le corpus montre plutôt ${c.forme === 'arrete' ? 'un arrêté' : 'une convention'}.`);
  if (c?.circulation) I('circulation', 2, 'Chaussée ou stationnement touchés : un arrêté de circulation distinct est à prendre (module « Rédiger un arrêté de voirie »).');
  if (s.categorie === 'route_nationale') I('route-nationale', 2, 'Chantier sur une route nationale. Pour une occupation durable (réseau, canalisation, station-service, antenne, passerelle, accès riverain), choisir « Occupation durable d’une route nationale ».');
  if (durable && !t(s.prescriptions)) I('prescriptions', 3, 'Prescriptions techniques propres au site : aucune saisie ; l’article renvoie au règlement de voirie et à l’avis du service d’exploitation.');

  // ---- Étape 3 : bénéficiaire, emprise, durée ----
  if (!s.beneficiaire.type) B('beneficiaire-type', 3, 'Type de bénéficiaire à choisir.');
  if (!t(s.beneficiaire.denomination)) B('beneficiaire', 3, 'Bénéficiaire à saisir (il reste dans ce navigateur).');
  if (s.beneficiaire.type === 'personne_physique') I('personne-physique', 3, 'Bénéficiaire personne physique : son nom ne figure que dans l’acte final ; ne pas publier l’acte avec ce nom.');
  if (s.beneficiaire.type === 'personne_morale' && !t(s.beneficiaire.siret) && s.economique === 'oui') V('siret', 3, 'SIRET du bénéficiaire professionnel à saisir.');
  const id = verifierSiret(s.beneficiaire.siret);
  if (!id.valide) B('siret-format', 3, id.message);
  // B5 : durée obligatoire
  if (!dateValide(s.debut) || !dateValide(s.fin)) B('duree', 3, 'Durée obligatoire : dates de début et de fin. L’occupation du domaine public ne peut être que temporaire.');
  else {
    const jours = ecartJours(s.debut, s.fin);
    if (jours < 0) B('duree', 3, 'La date de fin précède la date de début.');
    else {
      // Date de référence : la date de signature si elle est saisie, sinon aujourd'hui.
      const ref = dateValide(s.dateActe) ? s.dateActe : dateValide(aujourdhui) ? aujourdhui : '';
      const refTexte = dateValide(s.dateActe) ? `la date de signature (${dateCourte(s.dateActe)})` : `aujourd’hui (${dateCourte(ref)})`;
      const p = s.actePrecedent || {};
      if (ref && s.fin < ref) V('fin-passee', 3, `La date de fin (${dateCourte(s.fin)}) est antérieure à ${refTexte} : l’acte ne couvrirait qu’une période déjà écoulée. S’il régularise une occupation passée, le dire ; sinon corriger les dates.`);
      else if (ref && s.debut < ref) {
        if (s.nature === 'renouvellement' && dateValide(p.fin) && decaler(p.fin, { jours: 1 }) === s.debut) I('debut-passe', 3, `Début antérieur à ${refTexte} : renouvellement sans interruption de l’acte n° ${t(p.numero) || '…'}, qui prend effet le lendemain de sa fin (usage courant).`);
        else V('debut-passe', 3, `La date de début (${dateCourte(s.debut)}) est antérieure à ${refTexte} : l’autorisation prendrait effet avant sa signature (effet rétroactif à justifier, ou régularisation d’une occupation commencée).`);
      }
      if (publicAOT && mentionConcurrence(s) && s.economique === 'oui' && s.procedure === 'derogation' && s.motifDerogation === 'urgence' && jours > 366) B('urgence-duree', 4, 'Dispense pour urgence : le titre ne peut dépasser un an (L. 2122-1-2, 3°).');
      // Plus de cinq ans : à justifier, sauf l'usage des DIR (cinq ans, fin alignée sur la fin d'une année : six ans au plus).
      if (publicAOT && jours > 5 * 366) {
        if (t(s.justificationDuree)) I('duree-longue', 3, 'Durée de plus de cinq ans : la justification saisie est écrite dans l’article « Durée ».');
        else if (!(durable && s.fin <= decaler(s.debut, { ans: 6 }))) V('duree-longue', 3, 'Durée de plus de cinq ans : la justifier (amortissement des investissements, L. 2122-2) dans le champ « justification de la durée », repris dans l’acte ; sinon risque d’annulation.');
      }
      if (prive && s.famillePrivee === 'bail_rural' && jours < 9 * 365) V('bail-rural-duree', 3, 'Bail rural : neuf ans au moins (durée minimale à vérifier).');
    }
  }
  // B1 : pas de tacite reconduction sur le domaine public
  if (publicAOT && s.renouvellement === 'tacite') B('tacite', 3, 'Pas de tacite reconduction sur le domaine public : aucun texte ne la prévoit (l’État et VNF l’excluent). Choisir « aucun » ou une reconduction expresse.');
  if (s.renouvellement === 'sur_demande' && !t(s.delaiDemandeMois)) V('delai-demande', 3, 'Renouvellement sur demande : préciser le délai de la demande avant l’échéance (trois mois d’ordinaire).');
  if (s.renouvellement === 'expresse' && !t(s.dureeTotale)) V('duree-totale', 3, 'Reconduction expresse : préciser la durée totale maximale.');
  if (prive && s.renouvellement === 'tacite' && !t(s.dureeTotale)) V('duree-totale', 3, 'Reconduction tacite sur le domaine privé : la plafonner (12 ans pour une décision du maire sur délégation, L. 2122-22 5°).');
  // B6 : caractère précaire et révocable de l'AOT ordinaire
  if (publicAOT && !s.precaire && !s.droitsReels) B('precaire', 3, 'Une AOT ordinaire est précaire et révocable (L. 2122-3) : la mention est obligatoire.');
  if (publicAOT && s.droitsReels) V('droits-reels', 3, 'Titre constitutif de droits réels : option avancée, textes à vérifier (L. 2122-6 et s. pour l’État, L. 1311-5 et s. du CGCT pour les collectivités).');
  if (prive && s.famillePrivee === 'convention_precaire' && !t(s.motifPrecarite)) B('motif-precarite', 3, 'Convention précaire : motiver la précarité (projet d’aménagement, cession à l’étude…), sinon le juge peut la requalifier en bail.');

  // ---- Étape 4 : redevance et mise en concurrence ----
  if (!r.regime) B('redevance', 4, prive ? 'Indemnité d’occupation : montant ou gratuité à choisir.' : 'Redevance : renvoi à la délibération, montant ou gratuité motivée.');
  if (r.regime && REGIMES[r.regime] && !REGIMES[r.regime].autorites.includes(s.autorite)) {
    B('redevance-autorite', 4, s.autorite === 'etat' ? 'État : la redevance est fixée par la DRFIP ; l’outil ne la calcule jamais. Choisir « renvoi à la décision de la DRFIP » ou la gratuité sur avis.'
      : 'Le renvoi à la DRFIP ne vaut que pour l’État.');
  }
  // B2 : pas de gratuité sans motif
  if (r.regime === 'gratuite') {
    if (prive) { if (!t(r.motifLibre)) B('gratuite', 4, 'Gratuité sans motif : préciser le motif d’intérêt général.'); }
    else {
      const m = MOTIFS_GRATUITE[r.motifGratuite];
      if (!m) B('gratuite', 4, 'Gratuité sans motif : choisir un des cas prévus par la loi (L. 2125-1 et suivants).');
      else {
        if (!m.autorites.includes(s.autorite)) B('gratuite', 4, `Motif de gratuité « ${m.libelle} » non ouvert à cette autorité.`);
        if (m.deliberation && !t(r.deliberation)) B('gratuite', 4, 'Ce motif de gratuité suppose une délibération : la viser.');
        if (m.avis && !t(r.deliberation)) B('gratuite', 4, 'Gratuité « sur avis des finances publiques » : viser cet avis (date et service), ou choisir le motif qui la fonde.');
        if (m.aVerifier) V('gratuite-a-verifier', 4, `Motif de gratuité « ${m.libelle} » : à vérifier sur le texte en vigueur (liste de L. 2125-1 non relue).`);
        if (s.economique === 'oui') V('gratuite-economique', 4, 'Gratuité pour une exploitation économique : un avantage injustifié est un motif d’annulation.');
      }
    }
  }
  if ((r.regime === 'deliberation' || r.regime === 'montant') && !t(r.deliberation)) V('deliberation', 4, 'Viser la délibération qui fixe les tarifs : le maire n’instaure pas de redevance (le conseil fixe les tarifs).');
  if (r.regime === 'montant' && !t(r.montant)) B('montant', 4, 'Montant de la redevance à saisir.');
  // Redevance de l'État : l'acte doit dire comment elle est fixée. Le montant de la DRFIP est exigé (bloquant, comme le
  // promet le LISEZ-MOI), sauf si l'on choisit expressément « montant communiqué ultérieurement » (option du modèle SPEP).
  if (r.regime === 'drfip') {
    if (r.modalite !== 'ulterieur' && !t(r.montant)) B('montant-etat', 4, 'Redevance de l’État : saisir le montant fixé par la DRFIP (tel qu’il figure dans son avis), ou choisir « montant communiqué ultérieurement ».');
    if (r.modalite === 'fixe_variable' && !t(r.partVariable)) B('montant-etat', 4, 'Part variable : saisir son taux ou sa base (pourcentage du chiffre d’affaires…).');
    if (!t(r.deliberation)) V('drfip', 4, 'Viser l’avis des finances publiques (DRFIP ou DGFiP) qui fixe les conditions financières.');
  }
  if (r.regime === 'forfait_electrique') V('forfait', 4, 'Redevance des ouvrages électriques (décret du 27 janvier 1956) : texte et montant à relire sur la réglementation en vigueur.');
  // B3 : exploitation économique sans mention de la publicité ou de la dispense
  if (publicAOT && !mentionConcurrence(s)) I('concurrence-retiree', 4, 'Mise en concurrence : mention retirée (choix du service pour les occupations durables de la route nationale). Cochez « mentionner la mise en concurrence » pour la remettre.');
  if (publicAOT && mentionConcurrence(s)) {
    if (!s.economique) B('economique', 4, 'Dire si l’occupation est faite en vue d’une exploitation économique.');
    else if (s.economique === 'oui') {
      if (!s.procedure) B('concurrence', 4, 'Exploitation économique : indiquer la publicité ou la sélection préalable, ou le motif de dispense (L. 2122-1-1).');
      else if ((s.procedure === 'selection' || s.procedure === 'publicite_simple') && !t(s.publicite)) B('concurrence', 4, 'Viser l’avis de publicité : date et support de publication.');
      else if (s.procedure === 'derogation') {
        const m = MOTIFS_DEROGATION[s.motifDerogation];
        if (!m) B('concurrence', 4, 'Dispense de procédure : choisir le motif (L. 2122-1-2 ou L. 2122-1-3).');
        else if (!t(s.motivation)) B('concurrence', 4, `Dispense : écrire les considérations de droit et de fait${m.publier ? ', qui sont à rendre publiques (L. 2122-1-3)' : ''}.`);
      }
      if (c && c.economique === 'non' && !c.durable) V('economique-categorie', 4, `« ${c.libelle} » n’est d’ordinaire pas une exploitation économique : à vérifier.`);
    } else if (s.economique === 'non' && c?.economique === 'oui') V('economique-categorie', 4, `« ${c.libelle} » est d’ordinaire une exploitation économique (une association qui fait payer une entrée l’est aussi).`);
    I('concurrence-texte', 4, 'Articles L. 2122-1-1 à L. 2122-1-4 : rédaction de l’ordonnance de 2017, à vérifier sur le texte consolidé.');
  }
  if (prive && s.economique === 'oui' && !t(s.publicite)) I('ami', 4, 'Activité économique sur le domaine privé : un appel à manifestation d’intérêt est une bonne pratique de transparence.');

  // ---- Étape 5 : signature et recours ----
  if (!t(s.numero)) B('numero', 5, 'Numéro de l’acte à saisir.');
  // B4 : voies de recours obligatoires
  if (publicAOT && !t(s.tribunal)) B('recours', 5, 'Voies de recours obligatoires : nommer le tribunal administratif compétent.');
  if (prive && !t(s.juridictionJudiciaire)) B('recours', 5, s.famillePrivee === 'bail_rural' ? 'Nommer le tribunal paritaire des baux ruraux compétent.' : 'Domaine privé : nommer le tribunal judiciaire compétent (juge du contrat).');
  const k = contenuActe(s);
  if (publicAOT && !k.articles.some(a => /recours/i.test(a.titre))) B('recours', 5, 'L’article des voies et délais de recours manque.');
  if (!t(s.lieuSignature)) I('lieu', 5, 'Lieu de signature à saisir (« Fait à … »).');

  // Visas marqués « à vérifier » par la base de rédaction
  if (publicAOT && s.forme === 'arrete') for (const v of visas(s).filter(x => x.aVerifier)) V('visa', 5, `Visa à faire relire sur le texte en vigueur : « ${v.texte.replace(/ ;$/, '')} ».`);

  // Textes libres : aucun nom de personne hors du champ « bénéficiaire »
  // Les champs prévus pour un nom (bénéficiaire, représentant, responsable, interlocuteur) ne sont pas contrôlés
  // (décision de l'utilisateur, 22/12/2026 : ces noms peuvent figurer dans l'acte, saisis et gardés localement).
  const libres = { objet: s.objet, emplacement: s.lieu.libelle, motivation: s.motivation, 'motif de la précarité': s.motifPrecarite, 'créneaux': s.creneaux, 'dimensions': s.dimensions, 'prescriptions techniques': s.prescriptions, 'justification de la durée': s.justificationDuree };
  for (const [nom, v] of Object.entries(libres)) if (contientNom(v)) V('personne', 3, `Champ « ${nom} » : nom de personne ou d’entreprise possible ; il n’a sa place que dans les champs du bénéficiaire, de son représentant ou des interlocuteurs.`);

  // Registre : chevauchement avec un acte enregistré sur le même emplacement
  for (const e of chevauchements(s, registre)) V('chevauchement', 3, `Même emplacement et période commune avec l’acte n° ${e.numero} (${e.debut} → ${e.fin}) du registre de ce navigateur.`);
  return P;
}

// Emplacement comparable : même parcelle (IDU) ou même libellé, à la casse et aux espaces près.
const cleLieu = x => (x.idu ? `idu:${x.idu}` : `lieu:${String(x.lieu || '').toLowerCase().replace(/\s+/g, ' ').trim()}`);
export function chevauchements(s, registre = []) {
  if (!dateValide(s.debut) || !dateValide(s.fin)) return [];
  const moi = cleLieu({ idu: s.parcelle.idu, lieu: s.lieu.libelle });
  if (moi === 'lieu:') return [];
  const precedent = String(s.actePrecedent?.numero || '').trim();
  return registre.filter(e => e.numero !== s.numero && !(precedent && e.numero === precedent) && cleLieu(e) === moi && dateValide(e.debut) && dateValide(e.fin) && e.debut <= s.fin && s.debut <= e.fin);
}

export function compter(points) {
  const n = { bloquant: 0, 'à vérifier': 0, information: 0 };
  for (const p of points) n[p.niveau]++;
  return n;
}
export const telechargeable = (points, verifie) => !points.some(p => p.niveau === 'bloquant') && (verifie || !points.some(p => p.niveau === 'à vérifier'));
