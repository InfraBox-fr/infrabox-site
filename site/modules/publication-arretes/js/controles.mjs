// Maquette « Rédiger et publier un arrêté de voirie » : contrôles en direct avant le PDF et la version modifiable.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais l'emploient tels quels.
//
// Trois familles :
//  1. la saisie elle-même : champ manquant, période incohérente (date de fin obligatoire d'un arrêté temporaire, jours
//     précis passés…), valeur hors bornes, nom de personne ou n° de maison dans un texte libre, n° déjà pris ;
//  2. la cohérence avec les actes déjà publiés de la commune (relevé du module « Arrêtés de voirie ») : les règles R2 à
//     R14 de js/regles.mjs (copie du module), appliquées au projet supposé publié et en vigueur ; seules celles qui le
//     concernent sont gardées. La période compte : chevauchement de temporaires jour par jour pour des jours précis,
//     et un projet temporaire face aux arrêtés permanents de la voie (dérogation pour la période, ou mesure déjà prise),
//     que R3 à R6 ne comparent pas (elles ne confrontent que deux permanents) ;
//  3. des informations utiles : arrêtés en vigueur sur la voie, panneaux à prévoir, compétence sur une route
//     départementale.
//
// Niveaux : « bloquant » (la maquette ne produit ni le PDF ni la version modifiable), « à vérifier » (produits après en
// avoir pris connaissance), « information ». Formulations prudentes : aucun mot qui tranche la légalité ou la validité
// d’un acte.
import { ETATS, etat, indexAbrogations, signalements, cleNum, PANNEAUX_DE_MESURE, appliquerConfirmations, MAX_VOIES_PAIRES } from './regles.mjs';
import { contientPersonne } from './personnes.mjs';
import { modele, VITESSES, JOURS, SIGNATAIRES, TYPES, dateValide, heureValide, ecartJours, dateCourte, joliNom, joursPrecis } from './modeles.mjs';
import { versReleve } from './exports.mjs';

export const NIVEAUX = ['bloquant', 'à vérifier', 'information'];
export const ID_PROJET = 'projet-en-cours';

// N° de maison dans un texte libre : « n° 12 », « 12 bis rue … », « 12, avenue … ».
const MOTIF_NUMERO = /\b(?:n°|n[o°º]\.?|num[ée]ro)\s*\d+|\b\d+\s*(?:bis|ter|quater)?\s*,?\s*(?:rue|avenue|av\.?|bd|boulevard|chemin|place|impasse|all[ée]e|route|cours|traverse|quai|square)\b/i;
export const contientNumeroDeMaison = s => typeof s === 'string' && MOTIF_NUMERO.test(s);
// Repère d'emplacement ou bornes d'une portion : aucun chiffre, sauf routes (RD 9, D956), PR, années, distances.
export const chiffreHorsRepere = s => typeof s === 'string'
  && /\d/.test(s.replace(/\b(?:RD|RN|D|N|VC|PR)\s?\d+\w?\b/gi, '').replace(/\b(?:19|20)\d{2}\b/g, '').replace(/\b\d+(?:[.,]\d+)?\s?(?:m|km|mètres?|metres?)\b/gi, ''));

// Textes libres de la saisie, avec leur étape et leur libellé.
function textesLibres(s) {
  const p = s.parametres || {};
  return [
    ...(s.voies || []).filter(v => v.origine === 'tracé').map(v => ({ etape: 2, champ: 'nom de la voie tracée', texte: v.nom, repere: false })),
    { etape: 2, champ: 'portion : de', texte: s.portion?.de, repere: true },
    { etape: 2, champ: 'portion : à', texte: s.portion?.a, repere: true },
    { etape: 2, champ: 'repère de l’emplacement', texte: s.emplacement?.repere, repere: true },
    { etape: 3, champ: 'pendant la durée de', texte: s.type === 'temporaire' ? s.periode?.motif : '', repere: false },
    { etape: 4, champ: 'nature des travaux', texte: p.motif_travaux, repere: false },
    { etape: 4, champ: 'intitulé de la manifestation', texte: p.intitule, repere: false },
    ...(s.visas?.libres || []).map((t, i) => ({ etape: 5, champ: `visa ajouté n° ${i + 1}`, texte: t, repere: false })),
    ...Object.entries(s.considerants?.modifies || {}).map(([i, t]) => ({ etape: 5, champ: `considérant modifié n° ${Number(i) + 1}`, texte: t, repere: false })),
    ...(s.considerants?.ajoutes || []).map((t, i) => ({ etape: 5, champ: `considérant ajouté n° ${i + 1}`, texte: t, repere: false })),
    { etape: 5, champ: 'article complémentaire', texte: s.article_libre, repere: false },
    { etape: 5, champ: 'n° de l’arrêté', texte: s.numero, repere: false },
  ].filter(x => typeof x.texte === 'string' && x.texte.trim());
}

// Clés de comparaison d'une voie de la saisie : sa clé, puis celles par lesquelles le relevé la désigne.
const clesDe = v => [...new Set([v.cle, ...(v.cles_releve || [])].filter(Boolean))];

/**
 * ctx : { releve: {voies, arretes}, voiesIdx: {voies}, aujourdhui: 'AAAA-MM-JJ' }
 * a : l'arrêté construit (modeles.construireArrete) ; s : la saisie.
 * Renvoie [{ id, niveau, etape, message, regle?, ids?, actions? }].
 */
export function controler(s, a, ctx) {
  const C = [];
  const ajouter = (id, niveau, etape, message, extra = {}) => C.push({ id, niveau, etape, message, ...extra });
  const J = ctx.aujourdhui;
  const m = modele(s.modele);
  const p = s.parametres || {};

  // ------------------------------------------------------------------ 1. La saisie
  if (!m) { ajouter('modele', 'bloquant', 1, 'Choisissez une nature puis un modèle d’arrêté.'); return C; }
  if (!TYPES.includes(s.type)) ajouter('type', 'bloquant', 1, 'Cochez « temporaire » pour un arrêté limité dans le temps ; sinon l’arrêté est permanent.');
  if (m.chantier && s.type !== 'temporaire')
    ajouter('chantier-permanent', 'à vérifier', 1, `« ${m.libelle} » en arrêté permanent : un chantier a en principe une fin. Cochez « temporaire » et indiquez la date de fin, sauf mesure durable voulue.`);
  if (!(s.voies || []).length) ajouter('voies', 'bloquant', 2, 'Choisissez au moins une voie sur la carte ou dans la liste.');
  if (s.portee === 'portion' && !(String(s.portion?.de || '').trim() && String(s.portion?.a || '').trim()))
    ajouter('portion', 'bloquant', 2, 'Portion de voie : indiquez entre quelles voies (ou repères sans numéro) elle s’étend.');
  if (s.portee === 'emplacement' && !s.emplacement?.point && !String(s.emplacement?.repere || '').trim())
    ajouter('emplacement', 'bloquant', 2, 'Emplacement : placez-le sur la carte ou décrivez-le par un repère sans numéro (« devant l’école »).');
  if (s.portee === 'emplacement' && (s.voies || []).length > 1)
    ajouter('emplacement-voies', 'à vérifier', 2, 'Un emplacement est en principe sur une seule voie : vérifiez les voies choisies.');
  if (m.id === 'trav-barree') {
    if (!(s.deviation || []).length) ajouter('deviation', 'bloquant', 2, 'Route barrée : choisissez sur la carte les voies de l’itinéraire de déviation.');
    const fermees = new Set((s.voies || []).map(v => v.cle));
    for (const d of s.deviation || []) if (fermees.has(d.cle)) ajouter(`deviation-${d.cle}`, 'à vérifier', 2, `La voie « ${joliNom(d.nom)} » est à la fois fermée et dans la déviation.`);
  }

  // Période
  const per = s.periode || {};
  const longue = (d, f) => { if (ecartJours(d, f) > 366) ajouter('periode-longue', 'à vérifier', 3, `Période de ${ecartJours(d, f)} jours : au-delà d’un an, un arrêté permanent conviendrait peut-être mieux.`); };
  const debutVu = d => {
    if (!dateValide(d) || !J) return;
    if (d < J) ajouter('debut-passe', 'bloquant', 3, `Le début (${dateCourte(d)}) est déjà passé : un arrêté ne dispose que pour l’avenir, à compter de sa publication.`);
    else if (ecartJours(J, d) < 2) ajouter('debut-proche', 'à vérifier', 3, 'Début dans moins de deux jours : prévoir le temps de poser la signalisation et d’informer les riverains.');
  };
  if (s.type === 'temporaire' && per.mode === 'jours') {
    // Jours précis : la fin est le dernier jour choisi
    const d = joursPrecis(per);
    if (!d.length) ajouter('jours-precis', 'bloquant', 3, 'Jours précis : ajoutez au moins un jour. La date de fin de l’arrêté est le dernier jour choisi.');
    if ((per.dates || []).some(x => !dateValide(x))) ajouter('jours-precis-date', 'bloquant', 3, 'Jours précis : une date est incomplète ou invalide.');
    if (d.length) {
      debutVu(d[0]);  // les jours sont dans l'ordre : le premier passé suffit à bloquer
      longue(d[0], d[d.length - 1]);
    }
  } else if (s.type === 'temporaire') {
    if (!dateValide(per.debut)) ajouter('debut', 'bloquant', 3, 'Indiquez la date de début.');
    if (!dateValide(per.fin)) ajouter('fin', 'bloquant', 3, 'Indiquez la date de fin : un arrêté temporaire a toujours un terme.');
    if (!heureValide(per.heure_debut) || !heureValide(per.heure_fin)) ajouter('heures', 'bloquant', 3, 'Indiquez l’heure de début et l’heure de fin (hh:mm).');
    if (dateValide(per.debut) && dateValide(per.fin)) {
      if (per.fin < per.debut) ajouter('periode-ordre', 'bloquant', 3, `La fin (${dateCourte(per.fin)}) précède le début (${dateCourte(per.debut)}).`);
      else if (per.fin === per.debut && heureValide(per.heure_debut) && heureValide(per.heure_fin) && per.heure_fin <= per.heure_debut)
        ajouter('periode-heures', 'bloquant', 3, 'Même jour : l’heure de fin doit suivre l’heure de début.');
      else longue(per.debut, per.fin);
    }
    debutVu(per.debut);
  } else if (per.effet === 'date') {
    if (!dateValide(per.date_effet)) ajouter('effet', 'bloquant', 3, 'Indiquez la date de prise d’effet, ou choisissez « dès la publication ».');
    else if (J && per.date_effet < J) ajouter('effet-passe', 'bloquant', 3, `La date d’effet (${dateCourte(per.date_effet)}) est déjà passée : choisissez « dès la publication » ou une date à venir.`);
  }
  for (const [i, x] of (per.plages || []).entries()) {
    if (!heureValide(x.de) || !heureValide(x.a)) ajouter(`plage-${i}`, 'bloquant', 3, `Plage horaire n° ${i + 1} : heures à compléter (hh:mm).`);
    else if (x.a <= x.de) ajouter(`plage-${i}`, 'bloquant', 3, `Plage horaire n° ${i + 1} : la fin (${x.a}) doit suivre le début (${x.de}).`);
  }
  if ((per.jours || []).some(j => !JOURS.includes(j))) ajouter('jours', 'bloquant', 3, 'Jours de la semaine : valeur inconnue.');

  // Paramètres du modèle
  const P = m.parametres;
  if (P.includes('vitesse') && !VITESSES.includes(Number(p.vitesse))) ajouter('vitesse', 'bloquant', 4, `Vitesse : choisissez ${VITESSES.join(', ')} km/h.`);
  if (P.includes('tonnage') && !(Number(p.tonnage) > 0 && Number(p.tonnage) <= 44)) ajouter('tonnage', 'bloquant', 4, 'Tonnage : une valeur entre 0 et 44 tonnes.');
  if (P.includes('gabarit')) {
    const max = p.gabarit_type === 'largeur' ? 4 : 6;
    if (!(Number(p.gabarit) >= 1 && Number(p.gabarit) <= max)) ajouter('gabarit', 'bloquant', 4, `${p.gabarit_type === 'largeur' ? 'Largeur' : 'Hauteur'} : une valeur entre 1 et ${max} m.`);
  }
  if (P.includes('duree_min') && !(Number(p.duree_min) >= 10 && Number(p.duree_min) <= 720)) ajouter('duree', 'bloquant', 4, 'Durée de stationnement : entre 10 minutes et 12 heures.');
  if (P.includes('places') && !(Number.isInteger(Number(p.places)) && Number(p.places) >= 1 && Number(p.places) <= 20)) ajouter('places', 'bloquant', 4, 'Nombre d’emplacements : de 1 à 20.');
  if (P.includes('motif_travaux') && !String(p.motif_travaux || '').trim()) ajouter('motif', 'bloquant', 4, 'Indiquez la nature des travaux (sans nommer l’entreprise).');
  if (P.includes('intitule') && !String(p.intitule || '').trim()) ajouter('intitule', 'bloquant', 4, 'Indiquez l’intitulé de la manifestation (sans nommer l’organisateur).');
  if (m.id === 'manif' && p.fermeture === false && p.stationnement === false) ajouter('manif-mesures', 'bloquant', 4, 'Choisissez au moins une mesure : fermeture ou stationnement interdit.');
  if (m.id === 'manif' && s.type !== 'temporaire' && !(per.jours || []).length && !(per.plages || []).length)
    ajouter('manif-permanente', 'à vérifier', 3, 'Manifestation en arrêté permanent, sans jours ni heures : la mesure s’appliquerait en continu. Pour un événement qui revient (marché hebdomadaire), indiquez les jours et heures ; pour un événement daté, cochez « temporaire ».');
  if (P.includes('sens') && !['A_TO_B', 'B_TO_A'].includes(p.sens)) ajouter('sens', 'bloquant', 4, 'Choisissez le sens autorisé (de A vers B, ou de B vers A).');
  if (m.id === 'stat-duree' && !(per.plages || []).length && !(p.plages || []).length) ajouter('zone-bleue-heures', 'à vérifier', 4, 'Zone bleue sans plage horaire : la limitation s’appliquerait à toute heure.');

  // Rédaction, signataire, n°
  if (!SIGNATAIRES[s.signataire]) ajouter('signataire', 'bloquant', 5, 'Choisissez le signataire (fonction seulement).');
  if (!String(s.numero || '').trim()) ajouter('numero', 'bloquant', 5, 'Indiquez le n° de l’arrêté.');
  else if (String(s.numero).trim().length > 60) ajouter('numero-long', 'bloquant', 5, 'N° de l’arrêté : 60 caractères au plus.');
  if (a && !a.considerants.length) ajouter('considerants', 'bloquant', 5, 'Gardez au moins un considérant : il motive la mesure.');
  if ((s.visas?.retires || []).some(x => ['cgct', 'route'].includes(x))) ajouter('visas-base', 'à vérifier', 5, 'Un visa de base (code général des collectivités territoriales ou code de la route) a été retiré : à vérifier.');
  if (s.type === 'temporaire' && (a?.abroge || []).length)
    ajouter('temporaire-abroge', 'à vérifier', 5, `Arrêté temporaire qui abroge ${(a.abroge || []).map(n => `le n° ${n}`).join(', ')} : l’abrogation est définitive et demeure après la fin de la période. Pour seulement déroger à un arrêté permanent pendant la période, l’arrêté temporaire n’a en principe pas à l’abroger.`);

  for (const t of textesLibres(s)) {
    if (contientPersonne(t.texte)) ajouter(`personne-${t.champ}`, 'bloquant', t.etape, `${t.champ} : le texte semble nommer une personne ou une entreprise. La maquette ne publie aucun nom : désignez-la par sa qualité (« l’entreprise chargée des travaux », « l’organisateur »).`);
    if (contientNumeroDeMaison(t.texte) || (t.repere && chiffreHorsRepere(t.texte)))
      ajouter(`numero-maison-${t.champ}`, 'bloquant', t.etape, `${t.champ} : pas de n° de maison. Désignez le lieu par la voie croisée ou par un repère sans numéro.`);
  }

  // ------------------------------------------------------------------ 2. Cohérence avec les actes publiés
  const releve = ctx.releve || { voies: {}, arretes: [] };
  const publies = [...(releve.arretes || [])];
  const numeros = new Map(publies.map(x => [cleNum(x.numero), x]));
  if (String(s.numero || '').trim() && numeros.has(cleNum(s.numero)))
    ajouter('numero-pris', 'bloquant', 5, `Le n° ${String(s.numero).trim()} est déjà pris par un acte publié relevé.`);
  for (const n of a?.abroge || []) {
    const x = numeros.get(cleNum(n));
    if (!x) ajouter(`abroge-${n}`, 'à vérifier', 5, `N° ${n} introuvable parmi les actes publiés relevés : à vérifier au registre des arrêtés de la commune.`);
  }

  if (a && (s.voies || []).length) {
    const voies = { ...(releve.voies || {}) };
    for (const [k, v] of Object.entries(voies)) voies[k] = { ...v, nom: joliNom(v.nom) };
    for (const [k, v] of Object.entries(ctx.voiesIdx?.voies || {})) if (!voies[k]) voies[k] = { nom: joliNom(v.nom), rattachement: 'BD TOPO', classement: v.classement, urbain: v.urbain };
    for (const v of s.voies) if (!voies[v.cle]) voies[v.cle] = { nom: v.nom, rattachement: v.origine === 'tracé' ? 'tracé dans la maquette' : 'aucun', classement: v.classement ?? null, urbain: v.urbain ?? null };
    // États des actes publiés, le projet compris dans l'index des abrogations ; le projet est supposé publié et en vigueur.
    const projet = { ...versReleve(a, { id: ID_PROJET, date_publication: J }), date: J, numero: String(s.numero || '').trim() || 'projet' };
    const evalues = publies.map(x => appliquerConfirmations(x, null));
    // État de chaque acte publié AVANT ce projet (pour les informations), puis avec lui (pour les règles).
    const abroAvant = indexAbrogations(evalues);
    const avant = new Map(evalues.map(x => [x.id, etat(x, J, abroAvant)]));
    const tous = [...evalues, projet];
    const abro = indexAbrogations(tous);
    for (const x of evalues) Object.assign(x, etat(x, J, abro));
    const projetVivant = { ...projet, etat: ETATS.VIVANT, motif: 'projet supposé publié' };
    // Une passe par jeu de clés : la clé de chaque voie, puis chaque clé par laquelle le relevé la désigne.
    const variantes = [projetVivant];
    s.voies.forEach((v, i) => clesDe(v).filter(k => k !== v.cle).forEach(k => {
      const voiesV = projetVivant.voies.map((x, j) => (j === i ? { ...x, cle: k } : x));
      variantes.push({ ...projetVivant, voies: voiesV });
    }));
    const vus = new Set();
    const garder = new Set(['R2', 'R3', 'R4', 'R5', 'R6', 'R9', 'R10', 'R11', 'R12', 'R14']);
    const nomProjet = projet.numero;
    const jours = s.type === 'temporaire' && per.mode === 'jours' ? joursPrecis(per) : null;
    for (const v of variantes) {
      for (const sig of signalements([...evalues, v], voies, { aujourdhui: J })) {
        if (!sig.ids.includes(ID_PROJET) || !garder.has(sig.regle)) continue;
        const autres = sig.ids.filter(id => id !== ID_PROJET);
        const cleSig = `${sig.regle}|${[...autres].sort().join(',')}|${sig.faible ? 'f' : ''}`;
        if (vus.has(cleSig)) continue;
        vus.add(cleSig);
        const autresActes = autres.map(id => evalues.find(x => x.id === id)).filter(Boolean);
        // R9 et jours précis : les bornes (premier → dernier jour) se chevauchent, mais aucun jour choisi ne tombe
        // peut-être dans la période de l'autre arrêté.
        if (sig.regle === 'R9' && jours && autresActes.length) {
          const touches = autresActes.filter(x => { const d = x.debut || x.date, f = x.fin || d; return d && jours.some(j => j >= d && j <= f); });
          if (!touches.length) {
            ajouter(`entre-jours-${autres.join('-')}`, 'information', 3, `${autresActes.map(x => `Le n° ${x.numero} (${dateCourte(x.debut || x.date)} → ${dateCourte(x.fin || x.debut || x.date)})`).join(', ')} tombe entre les jours choisis sans en toucher aucun : pas de chevauchement retenu.`, { ids: autres });
            continue;
          }
        }
        let msg = sig.message.split(`n° ${nomProjet}`).join(`ce projet (n° ${nomProjet})`);
        if (sig.regle === 'R2') msg = `Ce projet abroge ${autresActes.map(x => `le n° ${x.numero}${x.date || x.date_publication ? ` (${dateCourte(x.date || x.date_publication)})` : ''}`).join(', ')} : à la publication, le registre de la commune devra l'indiquer, et la signalisation correspondante être déposée ou remplacée.`;
        if (sig.regle === 'R9' && jours) msg += ` Jours choisis : ${jours.map(dateCourte).join(', ')}.`;
        if (sig.regle === 'R6' && !sig.faible) msg += ' Un nouvel arrêté n’est peut-être pas nécessaire.';
        const niveau = sig.regle === 'R2' || sig.regle === 'R12' || sig.faible ? 'information' : 'à vérifier';
        // « abroger » : seulement pour un projet permanent ; un temporaire déroge pour la période sans abroger.
        const actions = ['R3', 'R4', 'R5', 'R6'].includes(sig.regle) && !sig.faible && s.type !== 'temporaire'
          ? autresActes.filter(x => x.type === 'permanent' && !(a.abroge || []).map(cleNum).includes(cleNum(x.numero)))
            .map(x => ({ type: 'abroger', numero: x.numero, libelle: `Abroger le n° ${x.numero} par ce projet` }))
          : [];
        ajouter(`${sig.regle}-${autres.join('-') || sig.voie || ''}`, niveau, sig.regle === 'R2' ? 5 : 2, msg, { regle: sig.regle, ids: autres, actions, certitude: sig.certitude });
      }
    }
    // Projet temporaire face aux arrêtés permanents en vigueur sur la même voie (R3 à R6 ne comparent que deux
    // permanents) : valeur ou sens différents = dérogation pour la période (information) ; même mesure = peut-être
    // déjà prise (à vérifier si le projet n'apporte rien d'autre).
    if (s.type === 'temporaire' && s.portee !== 'emplacement') {
      const deja = new Set();
      const egal = (x, y) => JSON.stringify([...new Set(x || [])].sort()) === JSON.stringify([...new Set(y || [])].sort());
      for (const v of s.voies) {
        const cles = new Set(clesDe(v));
        for (const x of evalues) {
          if (deja.has(x.id) || x.type !== 'permanent' || x.voirie === false || avant.get(x.id)?.etat !== ETATS.VIVANT) continue;
          if ((x.portee || 'voie') === 'emplacement' || (x.voies || []).length > MAX_VOIES_PAIRES || !(x.voies || []).some(y => cles.has(y.cle))) continue;
          if ((a.abroge || []).map(cleNum).includes(cleNum(x.numero))) continue;
          const communes = a.mesures.filter(ms => (x.mesures || []).includes(ms));
          const ecarts = [];
          for (const [ms, champ, unite] of [['limitation de vitesse', 'vitesse_kmh', 'km/h'], ['poids lourds / tonnage', 'tonnage_t', 't']]) {
            const vp = a.valeurs?.[champ] || [], vx = x.valeurs?.[champ] || [];
            if (communes.includes(ms) && vp.length && vx.length && !egal(vp, vx)) ecarts.push(`${ms} : ${vp.join(', ')} ${unite} pendant la période, ${vx.join(', ')} ${unite} par le n° ${x.numero}`);
          }
          const sp = a.valeurs?.sens || [], sx = x.valeurs?.sens || [];
          if (sp.length && sx.length && !egal(sp, sx)) ecarts.push(`sens : ${sp.includes('double') ? 'double sens' : 'sens unique'} pendant la période, ${sx.includes('double') ? 'double sens' : 'sens unique'} par le n° ${x.numero}`);
          const date = x.date || x.date_publication;
          if (ecarts.length) {
            deja.add(x.id);
            ajouter(`derogation-${x.id}`, 'information', 2, `${joliNom(v.nom)} : pendant la période (${a.periode_texte}), ce projet déroge au n° ${x.numero} (permanent${date ? `, ${dateCourte(date)}` : ''}) — ${ecarts.join(' ; ')}. Le n° ${x.numero} n’est pas abrogé : il s’applique de nouveau à la fin de la période. Prévoir une signalisation temporaire qui masque ou complète les panneaux permanents.`, { ids: [x.id] });
          } else if (communes.length) {
            deja.add(x.id);
            const tout = a.mesures.every(ms => communes.includes(ms));
            ajouter(`deja-${x.id}`, tout ? 'à vérifier' : 'information', 2, `${joliNom(v.nom)} : « ${communes.join(', ')} » déjà prise de façon permanente par le n° ${x.numero}${date ? ` (${dateCourte(date)})` : ''}, en vigueur d’après le relevé.${tout ? ' L’arrêté temporaire n’est peut-être pas nécessaire, sauf s’il vise d’autres véhicules, horaires ou tronçons.' : ''}`, { ids: [x.id] });
          }
        }
      }
    }
    // Information : arrêtés publiés en vigueur relevés sur chaque voie choisie
    for (const v of s.voies) {
      const cles = new Set(clesDe(v));
      const l = evalues.filter(x => avant.get(x.id)?.etat === ETATS.VIVANT && x.voirie !== false && (x.voies || []).some(y => cles.has(y.cle)));
      if (l.length) ajouter(`vivants-${v.cle}`, 'information', 2, `${joliNom(v.nom)} : ${l.length} arrêté(s) publié(s) en vigueur d’après le relevé — ${l.slice(0, 6).map(x => `n° ${x.numero} (${x.type}, ${(x.mesures || []).join(', ') || 'mesure non lue'})`).join(' ; ')}${l.length > 6 ? ' ; …' : ''}. « En vigueur » s’entend d’après les actes publiés consultés.`, { ids: l.map(x => x.id) });
    }
    // Abrogation d'un acte déjà échu d'après le relevé
    for (const n of a.abroge || []) {
      const x = evalues.find(y => cleNum(y.numero) === cleNum(n));
      const e = x && avant.get(x.id);
      if (e && e.etat !== ETATS.VIVANT) ajouter(`abroge-echu-${n}`, 'information', 5, `Le n° ${n} est déjà « ${e.etat} » d’après le relevé (${e.motif}) : l’abroger reste possible, pour clarifier.`);
    }
  }

  // ------------------------------------------------------------------ 3. Informations utiles
  if (a) {
    const codes = [...new Set(a.mesures.flatMap(x => PANNEAUX_DE_MESURE[x] || []))];
    if (codes.length) ajouter('panneaux', 'information', 4, `Signalisation à prévoir (familles de panneaux) : ${codes.join(', ')}. Une mesure n’est opposable aux usagers que si elle est signalée (code de la route, art. R. 411-25).`);
    for (const v of s.voies || []) if (v.classement === 'Départementale') {
      ajouter(`rd-${v.cle}`, 'à vérifier', 2, `${joliNom(v.nom)} est une route départementale (BD TOPO${typeof v.urbain === 'number' ? `, ${Math.round(v.urbain * 100)} % des tronçons en agglomération` : ''}) : en agglomération le maire est compétent (CGCT, art. L. 2213-1), hors agglomération le président du conseil départemental (art. L. 3221-4). Consulter le gestionnaire ; avis du préfet si la route est classée à grande circulation (liste non chargée dans la maquette).`);
    }
    if (a.mesures.includes('limitation de vitesse') && Number(a.valeurs?.vitesse_kmh?.[0]) > 50 && (s.voies || []).some(v => typeof v.urbain !== 'number'))
      ajouter('vitesse-inconnue', 'à vérifier', 4, 'Plus de 50 km/h sur une voie dont la part en agglomération n’est pas connue : en agglomération, le relèvement à 70 km/h n’est possible que dans les cas de l’article R. 413-3 du code de la route.');
    if (m.id === 'circ-sens-unique' && (s.voies || []).length && (s.voies || []).every(v => v.sens_bdtopo === 'unique'))
      ajouter('sens-bdtopo', 'information', 4, 'La BD TOPO indique déjà un sens unique sur ce tracé : vérifiez qu’un arrêté n’existe pas déjà, et que le sens choisi est le même.');
    if (m.id === 'circ-double-sens' && (s.voies || []).some(v => v.sens_bdtopo === 'unique'))
      ajouter('double-sens-bdtopo', 'information', 4, 'La BD TOPO indique un sens unique sur au moins une des voies : l’arrêté qui l’a institué est peut-être à abroger.');
    if ((s.voies || []).some(v => v.origine === 'tracé'))
      ajouter('trace', 'information', 2, 'Voie tracée à la main : elle n’est rattachée à aucun référentiel (BD TOPO, relevé) ; le plan annexé la montre telle qu’elle a été tracée.');
  }
  return C;
}

export const compter = C => Object.fromEntries(NIVEAUX.map(n => [n, C.filter(c => c.niveau === n).length]));
// Le PDF et la version modifiable : aucun point bloquant, et les « à vérifier » lus (case cochée).
export const telechargeable = (C, verifie) => !C.some(c => c.niveau === 'bloquant') && (verifie || !C.some(c => c.niveau === 'à vérifier'));
