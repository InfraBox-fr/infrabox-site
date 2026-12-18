// Maquette « Occupation du domaine public » (AOT) : contrôles en direct.
// Pur. Trois niveaux, comme le module de rédaction des arrêtés : « bloquant » (empêche l'export), « à vérifier »
// (export possible une fois la case « J'ai pris connaissance » cochée), « information ».
// Les six contrôles bloquants de fond viennent des défauts réels du corpus (STRUCTURE-TYPE § 5, BESOINS-COMMUNES § 1) :
//   B1 tacite reconduction sur le domaine public ; B2 gratuité sans motif ; B3 exploitation économique sans publicité
//   ni dispense ; B4 voies de recours ; B5 durée ; B6 caractère précaire et révocable de l'AOT ordinaire.
import { contientPersonne } from '../../publication-arretes/js/personnes.mjs';
import {
  AUTORITES, CATEGORIES, REGIMES, MOTIFS_GRATUITE, MOTIFS_DEROGATION, dateValide, ecartJours, domanialiteSupposee, ALERTE_CORRECTION,
} from './modeles.mjs';
import { contenuActe, visas } from './acte.mjs';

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
  if (s.signataire && !['maire', 'president', 'prefet'].includes(s.signataire) && !t(s.delegation)) V('delegation', 2, 'Signataire délégué : viser l’acte de délégation.');
  if (publicAOT && c && s.forme !== c.forme) V('forme', 2, `Pour « ${c.libelle} », le corpus montre plutôt ${c.forme === 'arrete' ? 'un arrêté' : 'une convention'}.`);
  if (c?.circulation) I('circulation', 2, 'Chaussée ou stationnement touchés : un arrêté de circulation distinct est à prendre (module « Rédiger un arrêté de voirie »).');
  if (s.categorie === 'route_nationale') V('route-nationale', 2, 'Aucun arrêté de DIR n’a été lu : le gabarit pour une route nationale est à confirmer.');

  // ---- Étape 3 : bénéficiaire, emprise, durée ----
  if (!s.beneficiaire.type) B('beneficiaire-type', 3, 'Type de bénéficiaire à choisir.');
  if (!t(s.beneficiaire.denomination)) B('beneficiaire', 3, 'Bénéficiaire à saisir (il reste dans ce navigateur).');
  if (s.beneficiaire.type === 'personne_physique') I('personne-physique', 3, 'Bénéficiaire personne physique : son nom ne figure que dans l’acte final ; ne pas publier l’acte avec ce nom.');
  if (s.beneficiaire.type === 'personne_morale' && !t(s.beneficiaire.siret) && s.economique === 'oui') V('siret', 3, 'SIRET du bénéficiaire professionnel à saisir.');
  // B5 : durée obligatoire
  if (!dateValide(s.debut) || !dateValide(s.fin)) B('duree', 3, 'Durée obligatoire : dates de début et de fin. L’occupation du domaine public ne peut être que temporaire.');
  else {
    const jours = ecartJours(s.debut, s.fin);
    if (jours < 0) B('duree', 3, 'La date de fin précède la date de début.');
    else {
      if (aujourdhui && dateValide(aujourdhui) && s.fin < aujourdhui) V('fin-passee', 3, 'La date de fin est déjà passée : l’autorisation serait échue dès sa signature.');
      else if (aujourdhui && dateValide(aujourdhui) && s.debut < aujourdhui) V('debut-passe', 3, 'La date de début est passée : régularisation d’une occupation déjà commencée ?');
      if (publicAOT && s.economique === 'oui' && s.procedure === 'derogation' && s.motifDerogation === 'urgence' && jours > 366) B('urgence-duree', 4, 'Dispense pour urgence : le titre ne peut dépasser un an (L. 2122-1-2, 3°).');
      if (publicAOT && jours > 5 * 366) V('duree-longue', 3, 'Durée longue : la justifier (amortissement des investissements, L. 2122-2) ; sinon risque d’annulation.');
      if (prive && s.famillePrivee === 'bail_rural' && jours < 9 * 365) V('bail-rural-duree', 3, 'Bail rural : neuf ans au moins (durée minimale à vérifier).');
    }
  }
  // B1 : pas de tacite reconduction sur le domaine public
  if (publicAOT && s.renouvellement === 'tacite') B('tacite', 3, 'Pas de tacite reconduction sur le domaine public : aucun texte ne la prévoit (l’État et VNF l’excluent). Choisir « aucun » ou une reconduction expresse.');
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
        if (m.aVerifier) V('gratuite-a-verifier', 4, `Motif de gratuité « ${m.libelle} » : à vérifier sur le texte en vigueur (liste de L. 2125-1 non relue).`);
        if (s.economique === 'oui') V('gratuite-economique', 4, 'Gratuité pour une exploitation économique : un avantage injustifié est un motif d’annulation.');
      }
    }
  }
  if ((r.regime === 'deliberation' || r.regime === 'montant') && !t(r.deliberation)) V('deliberation', 4, 'Viser la délibération qui fixe les tarifs : le maire n’instaure pas de redevance (le conseil fixe les tarifs).');
  if (r.regime === 'montant' && !t(r.montant)) B('montant', 4, 'Montant de la redevance à saisir.');
  if (r.regime === 'drfip' && !t(r.deliberation)) V('drfip', 4, 'Viser la décision de la DRFIP qui fixe les conditions financières.');
  // B3 : exploitation économique sans mention de la publicité ou de la dispense
  if (publicAOT) {
    if (!s.economique) B('economique', 4, 'Dire si l’occupation est faite en vue d’une exploitation économique.');
    else if (s.economique === 'oui') {
      if (!s.procedure) B('concurrence', 4, 'Exploitation économique : indiquer la publicité ou la sélection préalable, ou le motif de dispense (L. 2122-1-1).');
      else if ((s.procedure === 'selection' || s.procedure === 'publicite_simple') && !t(s.publicite)) B('concurrence', 4, 'Viser l’avis de publicité : date et support de publication.');
      else if (s.procedure === 'derogation') {
        const m = MOTIFS_DEROGATION[s.motifDerogation];
        if (!m) B('concurrence', 4, 'Dispense de procédure : choisir le motif (L. 2122-1-2 ou L. 2122-1-3).');
        else if (!t(s.motivation)) B('concurrence', 4, `Dispense : écrire les considérations de droit et de fait${m.publier ? ', qui sont à rendre publiques (L. 2122-1-3)' : ''}.`);
      }
      if (c && c.economique === 'non') V('economique-categorie', 4, `« ${c.libelle} » n’est d’ordinaire pas une exploitation économique : à vérifier.`);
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
  const libres = { objet: s.objet, emplacement: s.lieu.libelle, motivation: s.motivation, 'motif de la précarité': s.motifPrecarite, 'créneaux': s.creneaux, 'dimensions': s.dimensions };
  for (const [nom, v] of Object.entries(libres)) if (contientPersonne(v)) V('personne', 3, `Champ « ${nom} » : nom de personne ou d’entreprise possible ; il n’a sa place que dans le champ du bénéficiaire.`);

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
  return registre.filter(e => e.numero !== s.numero && cleLieu(e) === moi && dateValide(e.debut) && dateValide(e.fin) && e.debut <= s.fin && s.debut <= e.fin);
}

export function compter(points) {
  const n = { bloquant: 0, 'à vérifier': 0, information: 0 };
  for (const p of points) n[p.niveau]++;
  return n;
}
export const telechargeable = (points, verifie) => !points.some(p => p.niveau === 'bloquant') && (verifie || !points.some(p => p.niveau === 'à vérifier'));
