// Maquette « Rédiger et publier un arrêté de voirie » : contrôles en direct avant le PDF et la version modifiable.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais l'emploient tels quels.
//
// Trois familles :
//  1. la saisie elle-même : champ manquant, période incohérente (date de fin obligatoire d'un arrêté temporaire, jours
//     précis passés…), valeur hors bornes, nom de personne dans un texte libre, n° déjà pris (n° de maison, parcelle,
//     n° d'arrêté, de loi ou de délibération : permis dans l'acte depuis le 23/12/2026, js/noms-acte.mjs) ;
//  2. la cohérence avec les actes déjà publiés de la commune (relevé du module « Arrêtés de voirie ») : les règles R2 à
//     R14 de js/regles.mjs (copie du module), appliquées au projet supposé publié et en vigueur ; seules celles qui le
//     concernent sont gardées. La période compte :
//      - RECOUPEMENT (recoupements) : un arrêté relevé à durée limitée qui vise le même lieu (même voie, voie de la
//        déviation, ou emplacement proche) pendant une période commune, quelle que soit sa nature (chantier,
//        manifestation, stationnement…) ; jour par jour pour des jours précis. R9 (deux temporaires, même mesure) y est
//        fondue : le recoupement le dit ;
//      - un projet temporaire face aux arrêtés permanents de la voie (dérogation pour la période, ou mesure déjà prise),
//        que R3 à R6 ne comparent pas (elles ne confrontent que deux permanents) ;
//     Tant que les arrêtés existants ne sont pas chargés (ou s'ils n'ont pu l'être), un point « à vérifier » le dit ;
//  3. des informations utiles : arrêtés en vigueur sur la voie, panneaux à prévoir, compétence sur une route
//     départementale.
//
// Niveaux : « bloquant » (la maquette ne produit ni le PDF ni la version modifiable), « à vérifier » (produits après en
// avoir pris connaissance), « information ». Formulations prudentes : aucun mot qui tranche la légalité ou la validité
// d’un acte.
import { ETATS, etat, indexAbrogations, signalements, cleNum, cleVoie, PANNEAUX_DE_MESURE, appliquerConfirmations, MAX_VOIES_PAIRES, abrogeants, niveauChamp, FIABLES } from './regles.mjs';
import { nommeQuelquun } from './noms-acte.mjs';
import { TRIBUNAUX_A_CONFIRMER } from './tribunaux.mjs';
import { modele, VITESSES, JOURS, SIGNATAIRES, TYPES, dateValide, heureValide, ecartJours, dateCourte, joliNom, joursPrecis, bornes, textesDeLActe,
  voieFacultative, numeroVise, lireEmplacements, plusPossibles } from './modeles.mjs';
import { versReleve } from './exports.mjs';
import { basculementsSansLimite, limiteBretelleAFixer, propositionsRoute, schemaRoute, schemasRouteJoints, schemaRouteInadapte } from './schemas-routes.mjs';
import { accepteSchemas, schemasCommuneProposes, schemasJoints, guideCite, schemaCommune, schemaInadapte } from './schemas-communes.mjs';
import { placerArrete, lirePR, normaliserRoute } from './reseau-pr.mjs';
import { OPERATIONS, SIGNATAIRES_ETAT, ETAPES_CONVOI, FORMES_PM, MOTIF_ENTREPRENEUR_INDIVIDUEL, raisonSansForme, MESURES, MOTIF_CONTACT, textesLibresEtat, estAutoroute, personnePhysique,
  prParRoute, annexeValide, MAX_ANNEXES, arretesModifies, CADRES, cadreTexte } from './exploitation.mjs';
import { libelleDeviation, discontinuites, nombrePoints } from './deviation-etat.mjs';
import { lignesDeVoie } from './geo.mjs';
import { controlesRGC } from './rgc.mjs';
import { controlesCalendrier } from './calendrier.mjs';
import { controlesSens } from './tableau-mesures.mjs';

export const NIVEAUX = ['bloquant', 'à vérifier', 'information'];
export const ID_PROJET = 'projet-en-cours';

const TEXTES_MODELES = {
  voie_prioritaire: 'voie prioritaire', cede_de: 'véhicules venant de', cede_vers: 'véhicules se dirigeant vers', espace: 'espace interdit aux piétons', cheminement: 'cheminement des piétons',
  acte_objet: 'objet de l’arrêté visé', acte_partie: 'partie abrogée', motif_acte: 'raison', beneficiaire: 'bénéficiaire', vehicules: 'véhicules', usage_derogation: 'usage autorisé',
};
// Plaque d'immatriculation, forme actuelle (AB-123-CD) ou ancienne (1234 AB 13) : jamais dans l'acte.
const PLAQUE = /\b[a-z]{2}-\d{3}-[a-z]{2}\b/i, PLAQUE_SERREE = /\b(?:[A-Z]{2} ?\d{3} ?[A-Z]{2}|\d{2,4} [A-Z]{2,3} (?:\d{2}|2[AB]))\b/;
// Textes libres de la saisie, avec leur étape et leur libellé.
function textesLibres(s) {
  const p = s.parametres || {};
  return [
    ...(s.voies || []).filter(v => v.origine === 'tracé').map(v => ({ etape: 2, champ: 'nom de la voie tracée', texte: v.nom })),
    { etape: 2, champ: 'portion : de', texte: s.portion?.de },
    { etape: 2, champ: 'portion : à', texte: s.portion?.a },
    { etape: 2, champ: 'repère de l’emplacement', texte: s.emplacement?.repere },
    { etape: 2, champ: 'déviation : sens, de', texte: s.deviation_sens?.deux_sens ? s.deviation_sens.de : '' },
    { etape: 2, champ: 'déviation : sens, vers', texte: s.deviation_sens?.deux_sens ? s.deviation_sens.a : '' },
    { etape: 3, champ: 'pendant la durée de', texte: s.type === 'temporaire' ? s.periode?.motif : '' },
    { etape: 4, champ: 'nature des travaux', texte: p.motif_travaux },
    { etape: 4, champ: 'intitulé de la manifestation', texte: p.intitule },
    // modèles du 23/12/2026 (lot « modèles ») : seulement les champs que le modèle porte
    ...(modele(s.modele)?.parametres || []).filter(k => TEXTES_MODELES[k]).map(k => ({ etape: 4, champ: TEXTES_MODELES[k], texte: p[k] })),
    ...String(p.liste_emplacements || '').split('\n').map((t, i) => ({ etape: 4, champ: `liste des emplacements, ligne ${i + 1}`, texte: t })),
    { etape: 4, champ: 'signalisation posée par', texte: s.signalisation_par === 'autre' ? s.signalisation_texte : '' },
    { etape: 4, champ: 'schéma cité d’un guide', texte: accepteSchemas(s) ? s.schema_guide : '' },
    { etape: 5, champ: 'tribunal du recours', texte: s.tribunal },
    ...(s.visas?.libres || []).map((t, i) => ({ etape: 5, champ: `visa ajouté n° ${i + 1}`, texte: t })),
    ...Object.entries(s.considerants?.modifies || {}).map(([i, t]) => ({ etape: 5, champ: `considérant modifié n° ${Number(i) + 1}`, texte: t })),
    ...(s.considerants?.ajoutes || []).map((t, i) => ({ etape: 5, champ: `considérant ajouté n° ${i + 1}`, texte: t })),
    { etape: 5, champ: 'article complémentaire', texte: s.article_libre },
    { etape: 5, champ: 'n° de l’arrêté', texte: s.numero },
  ].filter(x => typeof x.texte === 'string' && x.texte.trim());
}

// Clés de comparaison d'une voie de la saisie : sa clé, puis celles par lesquelles le relevé la désigne.
const clesDe = v => [...new Set([v.cle, ...(v.cles_releve || [])].filter(Boolean))];

// ------------------------------------------------------------------------------------------------------------
// Recoupement : même lieu ET période commune avec un arrêté relevé à durée limitée.
// ------------------------------------------------------------------------------------------------------------
// Seuil de proximité, en mètres, entre un emplacement placé sur la carte (ou une voie tracée à la main) et la voie d'un
// arrêté relevé dont la clé diffère : 30 m. C'est la demi-largeur d'une rue avec ses trottoirs (environ 10 m de l'axe
// de la BD TOPO au bord), plus la marge d'un clic sur la carte aux zooms 17 et 18 (environ 10 m) et l'écart possible
// entre le tracé simplifié de la BD TOPO et la rue (quelques mètres). Au-delà, c'est en général une autre rue ou l'autre
// côté d'un carrefour. Un choix de la maquette, à régler à l'usage ; une voie tracée à la main recoupe une voie
// relevée si la moitié au moins de son tracé passe à moins de 30 m de celle-ci.
export const SEUIL_PROCHE_M = 30;
const M_PAR_DEGRE = 111320;
// Distance en mètres d'un point [lon, lat] à des lignes (projection équirectangulaire locale, suffisante à 30 m près).
export function distanceAuxLignes(p, lignes) {
  const kx = Math.cos(p[1] * Math.PI / 180);
  let d = Infinity;
  for (const l of lignes) {
    if (l.length === 1) d = Math.min(d, Math.hypot((l[0][0] - p[0]) * kx, l[0][1] - p[1]));
    for (let i = 0; i + 1 < l.length; i++) {
      const ax = (l[i][0] - p[0]) * kx, ay = l[i][1] - p[1], bx = (l[i + 1][0] - p[0]) * kx, by = l[i + 1][1] - p[1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return d * M_PAR_DEGRE;
}
// Points d'une ligne tous les `pas` mètres environ (sommets compris), 400 au plus.
function echantillon(coords, pas = 10) {
  const r = [];
  for (let i = 0; i + 1 < coords.length && r.length < 400; i++) {
    const [a, b] = [coords[i], coords[i + 1]];
    const kx = Math.cos(a[1] * Math.PI / 180);
    const n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * kx, b[1] - a[1]) * M_PAR_DEGRE / pas));
    for (let k = 0; k < n; k++) r.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  if (coords.length) r.push(coords[coords.length - 1]);
  return r.slice(0, 400);
}
// Période du projet : { debut, fin, jours, permanent } ; un permanent court de sa prise d'effet, sans fin ; null si
// la période n'est pas encore complète (les contrôles de la saisie le disent déjà).
export function periodeDuProjet(s, aujourdhui) {
  if (s.type === 'temporaire') {
    const b = bornes(s);
    if (b.dates) return b.dates.length ? { debut: b.dates[0], fin: b.dates[b.dates.length - 1], jours: b.dates, permanent: false } : null;
    if (b.evenement !== undefined && dateValide(b.debut)) return { debut: b.debut, fin: '9999-12-31', jours: null, permanent: false };  // fin liée à un événement
    if (b.finSeule) return dateValide(aujourdhui) && dateValide(b.fin) && b.fin >= aujourdhui ? { debut: aujourdhui, fin: b.fin, jours: null, permanent: false } : null;  // prorogation
    if (b.ouverte && dateValide(b.debut) && !b.fin) return { debut: b.debut, fin: '9999-12-31', jours: null, permanent: false };
    if (!dateValide(b.debut) || !dateValide(b.fin) || b.fin < b.debut) return null;
    return { debut: b.debut, fin: b.fin, jours: null, permanent: false };
  }
  const e = s.periode?.effet === 'date' && dateValide(s.periode?.date_effet) ? s.periode.date_effet : aujourdhui;
  return dateValide(e) ? { debut: e, fin: '9999-12-31', jours: null, permanent: true } : null;
}
// Période d'un arrêté relevé : début (sinon date de signature) → fin (sinon le seul jour du début).
const periodeActe = x => { const d = x.debut || x.date; return dateValide(d) ? { debut: d, fin: dateValide(x.fin) ? x.fin : d, sansFin: !dateValide(x.fin) } : null; };

/**
 * Arrêtés relevés qui recoupent le projet : à durée limitée (temporaire, ou type non lu avec une date de fin), non
 * abrogés, période commune avec celle du projet, et même lieu : une clé de voie commune (voies du projet, puis voies
 * de la déviation), sinon, pour un emplacement placé sur la carte ou une voie tracée à la main, la proximité
 * (SEUIL_PROCHE_M). Les arrêtés « hors voirie » du relevé ne sont pas comparés. Un n° publié deux fois ne compte
 * qu'une fois. Jours précis : seuls comptent les jours choisis qui tombent dans la période de l'arrêté relevé ; un
 * arrêté qui tombe entre deux jours choisis est rangé à part (entre).
 * ctx : { evalues (actes relevés), abrogations (index, projet compris), idx, releve, aujourdhui }.
 * Renvoie { periode, liste: [{ acte, ids, periode, lieux: [{ type, voie, distance? }], jours, communs }], entre: [acte] }.
 */
export function recoupements(s, a, ctx) {
  const P = a ? periodeDuProjet(s, ctx.aujourdhui) : null;
  if (!P) return { periode: null, liste: [], entre: [] };
  const index = l => { const m = new Map(); for (const v of l || []) for (const k of clesDe(v)) m.set(k, joliNom(v.nom)); return m; };
  const cles = index(s.voies), clesDev = index([...(s.deviation || []), ...(s.deviation_sens?.deux_sens ? s.deviation_retour || [] : [])]);
  const point = s.portee === 'emplacement' && Array.isArray(s.emplacement?.point) ? s.emplacement.point : null;
  const traces = (s.voies || []).filter(v => v.trace?.type === 'LineString' && v.trace.coordinates?.length >= 2).map(v => ({ nom: v.nom, pts: echantillon(v.trace.coordinates) }));
  const groupes = new Map(), entre = new Map();
  for (const x of ctx.evalues || []) {
    if (x.voirie === false || x.type === 'permanent' || (x.type !== 'temporaire' && !x.fin)) continue;
    const px = periodeActe(x);
    if (!px || px.fin < P.debut || px.debut > P.fin) continue;
    if (abrogeants(x, ctx.abrogations || new Map()).length) continue;
    const lieux = [];
    for (const y of x.voies || []) {
      if (cles.has(y.cle)) lieux.push({ type: 'voie', voie: cles.get(y.cle) });
      else if (clesDev.has(y.cle)) lieux.push({ type: 'deviation', voie: clesDev.get(y.cle) });
    }
    if (!lieux.length && (point || traces.length)) for (const y of x.voies || []) {
      const lignes = lignesDeVoie({ cle: y.cle }, ctx.idx, ctx.releve);
      if (!lignes.length) continue;
      const nom = joliNom(ctx.releve?.voies?.[y.cle]?.nom || ctx.idx?.voies?.[y.cle]?.nom || y.cle);
      const d = point ? distanceAuxLignes(point, lignes) : Infinity;
      if (d <= SEUIL_PROCHE_M) lieux.push({ type: 'emplacement', voie: nom, distance: Math.round(d) });
      for (const t of traces) if (t.pts.filter(q => distanceAuxLignes(q, lignes) <= SEUIL_PROCHE_M).length >= t.pts.length / 2) lieux.push({ type: 'trace', voie: nom, trace: joliNom(t.nom) });
    }
    if (!lieux.length) continue;
    const cle = cleNum(x.numero) || x.id;
    let jours = null;
    if (P.jours) {
      jours = P.jours.filter(j => j >= px.debut && j <= px.fin);
      if (!jours.length) { if (!entre.has(cle)) entre.set(cle, x); continue; }
    }
    if (groupes.has(cle)) { groupes.get(cle).ids.push(x.id); continue; }  // même n° publié deux fois
    const vus = new Set();
    groupes.set(cle, {
      acte: x, ids: [x.id], periode: px, jours,
      lieux: lieux.filter(l => { const k = `${l.type}|${l.voie}`; if (vus.has(k)) return false; vus.add(k); return true; }),
      communs: (a.mesures || []).filter(m => (x.mesures || []).includes(m)),
    });
  }
  return { periode: P, liste: [...groupes.values()].sort((p, q) => p.periode.debut.localeCompare(q.periode.debut)), entre: [...entre.values()] };
}
// Le n° d'un arrêté relevé, à l'écran. Sans n° lisible, le relevé porte un repère interne (« doc-3702 ») : il sert au calcul
// seulement, l'écran dit « sans numéro ».
export const numeroDit = x => (!x.numero || /^doc-\d+$/.test(x.numero) ? 'sans numéro' : `n° ${x.numero}`);
// Les messages des règles (js/regles.mjs, copie du module « Arrêtés de voirie », laissée telle quelle) et les nôtres, en
// mots simples : ni repère interne, ni nom de base de données, ni n° de règle. Le sens ne change pas.
const ARTICLES = { le: 'l’arrêté', Le: 'L’arrêté', du: 'de l’arrêté', au: 'à l’arrêté', par: 'par l’arrêté', avec: 'avec l’arrêté' };
const EN_CLAIR = [
  [/\b(le|Le|du|au|par|avec) n° (?:doc-\d+|sans n°)/g, (_, mot) => `${ARTICLES[mot]} sans numéro`],
  [/\bn° (?:doc-\d+|sans n°)/g, 'arrêté sans numéro'],
  [/ni dans la BD TOPO ni dans la BAN\b/g, 'ni sur la carte des routes de l’IGN ni dans la base nationale des adresses'],
  [/d'après la BD TOPO\b/g, 'd’après la carte des routes de l’IGN'],
  [/\(BD TOPO\)/g, 'd’après la carte des routes de l’IGN'],
  [/\(CGCT L2213-1/g, '(code général des collectivités territoriales L2213-1'],
  [/ peut-être \(R\d+\)/g, ' peut-être'],
];
// L'état d'un acte qui n'est plus (ou pas encore) en vigueur, dans une phrase.
const ETATS_DITS = { [ETATS.ECHU]: 'est déjà terminé', [ETATS.ECHU_PRESUME]: 'semble déjà terminé (à confirmer)', [ETATS.INCONNU]: 'a un état inconnu' };
export const enClair = t => EN_CLAIR.reduce((x, [motif, mots]) => x.replace(motif, mots), t);
const periodeCourte = px => (px.sansFin ? `le ${dateCourte(px.debut)}, date de fin non relevée` : px.debut === px.fin ? `le ${dateCourte(px.debut)}` : `du ${dateCourte(px.debut)} au ${dateCourte(px.fin)}`);
const enumerer = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`);
function messageRecoupement(r, P, avecR9, porteeProjet) {
  const x = r.acte, n = x.numero || 'sans n°';
  const mesures = (x.mesures || []).filter(m => !m.startsWith('('));
  const quoi = mesures.length ? ` ; ${mesures.slice(0, 4).join(', ')}${mesures.length > 4 ? ', …' : ''}` : '';
  const par = t => r.lieux.filter(l => l.type === t);
  const lieu = [
    par('voie').length ? `même voie (${enumerer(par('voie').map(l => l.voie))})` : '',
    par('deviation').length ? `l’itinéraire de déviation emprunte ${enumerer(par('deviation').map(l => l.voie))}` : '',
    ...par('emplacement').map(l => `emplacement à environ ${l.distance} m de ${l.voie}`),
    ...par('trace').map(l => `voie tracée « ${l.trace} » le long de ${l.voie}`),
  ].filter(Boolean).join(' ; ');
  const projet = P.permanent ? `ce projet, permanent, prend effet le ${dateCourte(P.debut)}` : P.jours ? `jours choisis en commun : ${r.jours.map(dateCourte).join(', ')}` : `ce projet : du ${dateCourte(P.debut)} au ${dateCourte(P.fin)}`;
  const douteux = ['debut', 'fin'].filter(c => x[c] && !FIABLES.has(niveauChamp(x, c)));
  return `Le n° ${n} (${x.type === 'temporaire' ? 'temporaire' : 'type non lu'}, ${periodeCourte(r.periode)}${quoi}) recoupe ce projet : ${lieu} ; période commune (${projet}).`
    + (r.communs.length ? ` Même mesure (${r.communs.join(', ')})${avecR9 ? ' : prise par les deux arrêtés pour la même période' : ''}.` : '')
    + ((x.voies || []).length > MAX_VOIES_PAIRES ? ` Le n° ${n} vise ${x.voies.length} voies.` : '')
    + (x.portee === 'emplacement' ? ` Le n° ${n} vise un emplacement de la voie : les deux emplacements sont peut-être distincts.` : '')
    + ((x.troncons || []).length || (porteeProjet === 'portion' && par('voie').length) ? ' Portions à comparer.' : '')
    + (douteux.length ? ` Dates du n° ${n} lues sur un scan, à confirmer.` : '')
    + (par('deviation').length ? ' Vérifier que l’itinéraire de déviation reste praticable pendant cette période.' : '')
    + ' À vérifier sur place : calendrier, signalisation et accès des deux arrêtés.';
}

/**
 * ctx : { releve: {voies, arretes}, voiesIdx: {voies}, aujourdhui: 'AAAA-MM-JJ' }
 * a : l'arrêté construit (modeles.construireArrete) ; s : la saisie.
 * Renvoie [{ id, niveau, etape, message, regle?, ids?, actions? }].
 */
// Arrêté de l'État (js/exploitation.mjs) : localisation, séquences, mesures, intervenants, mentions à compléter.
const PR_VALIDE = /^\d{1,3}\s?[+-]\s?\d{1,4}$/;
function controlerEtat(s, ajouter, J, ctx = {}) {
  const ex = s.exploitation;
  if (!ex) { ajouter('etat-saisie', 'bloquant', 1, 'Arrêté de l’État : saisie incomplète, choisissez de nouveau le modèle.'); return; }
  const routes = (ex.routes || []).filter(r => String(r.route || '').trim());
  if (!routes.length) ajouter('etat-route', 'bloquant', 2, 'Indiquez la route concernée (« A00 », « N000 »…).');
  for (const [i, r] of (ex.routes || []).entries())
    if (String(r.route || '').trim() && (!!String(r.de || '').trim() !== !!String(r.vers || '').trim()))
      ajouter(`etat-route-sens-${i}`, 'à vérifier', 2, `Route ${r.route} : le sens 1 se nomme par ses deux bouts (« de … vers … »).`);
  if (!['reglementation', 'modification'].includes(ex.cadre) && !String(ex.objet || '').trim()) ajouter('etat-objet', 'bloquant', 2, 'Indiquez l’objet de l’opération (« les travaux de … », « l’épreuve … », « un convoi exceptionnel … »).');
  const prs = [[ex.pr_de, 'PR de début'], [ex.pr_a, 'PR de fin'], ...(ex.sequences || []).flatMap((q, i) => (q.mesures || []).flatMap((x, j) => [[x.pr_de, `séquence ${i + 1}, mesure ${j + 1}`], [x.pr_a, `séquence ${i + 1}, mesure ${j + 1}`]]))];
  const mauvais = prs.filter(([v]) => String(v || '').trim() && !PR_VALIDE.test(String(v).trim()));
  if (mauvais.length) ajouter('etat-pr', 'à vérifier', mauvais[0][1].startsWith('PR') ? 2 : 4, `PR à vérifier (forme attendue : « 12+500 ») : ${mauvais.slice(0, 4).map(([v, c]) => `${c} « ${String(v).slice(0, 20)} »`).join(', ')}.`);
  const seqs = ex.sequences || [];
  const sansMesureOK = ['modification', 'autorisation'].includes(ex.cadre);
  // Lot « fond » : PR par route ; plusieurs routes sous une seule paire de PR
  for (const [i, r] of (ex.routes || []).entries()) for (const k of ['pr_de', 'pr_a'])
    if (String(r[k] || '').trim() && !PR_VALIDE.test(String(r[k]).trim())) ajouter(`etat-route-pr-${i}`, 'à vérifier', 2, `Route ${r.route || i + 1} : PR « ${String(r[k]).slice(0, 20)} » à vérifier (forme attendue : « 12+500 »).`);
  if (routes.length > 1 && !prParRoute(ex) && String(ex.pr_de || ex.pr_a || '').trim())
    ajouter('etat-pr-routes', 'à vérifier', 2, `${routes.length} routes et une seule paire de PR : l’acte l’applique à toutes. Indiquez les PR de chaque route (« PR de la route », étape 2) s’ils diffèrent.`);
  // Lot « ergonomie » (22/12/2026) : calendrier des plages (étape 3), sens contraire à l'ordre des PR (étapes 2 et 4),
  // objet qui redit le mot du cadre (« Dans le cadre des travaux de travaux… »)
  for (const c of controlesCalendrier(ex, s.periode)) ajouter(c.id, c.niveau, /^cal-(ref|sans)-/.test(c.id) ? 4 : 3, c.message);
  for (const c of controlesSens(ex)) ajouter(c.id, c.niveau, c.etape || 4, c.message);
  {
    const o = String(ex.objet || '').trim().toLowerCase(), intro = String(CADRES[ex.cadre]?.intro || '').toLowerCase();
    const mot = intro.split(' ').pop();
    if (o && mot && new RegExp(`^(le |la |les |l['’])?${mot}s?\\b`).test(o))
      ajouter('etat-objet-redit', 'à vérifier', 2, `Objet : il se lit dans la phrase « ${cadreTexte(ex)} » ; le mot « ${mot} » y est redit. Commencez directement par l’opération (« les travaux de … », « l’épreuve … », « un convoi … »).`);
  }
  // Arrêté permanent pour une opération qui a une fin (« temporaire » décoché, lot « fond »)
  if (s.type !== 'temporaire' && !['reglementation', 'modification', 'autorisation'].includes(ex.cadre))
    ajouter('etat-permanent', 'à vérifier', 1, `Arrêté permanent pour ${(CADRES[ex.cadre] || CADRES.travaux).libelle} : une telle opération a d’ordinaire une fin. Cochez « temporaire » (fin datée, ou liée à un événement), sauf mesure durable voulue.`);
  if (!seqs.length && !sansMesureOK) ajouter('etat-sequences', 'bloquant', 4, 'Ajoutez au moins une séquence de mesures (route, sens, mesures).');
  const noms = new Set(routes.map(r => String(r.route).trim()));
  const per = s.periode || {};
  for (const [i, q] of seqs.entries()) {
    const n = `Séquence ${i + 1}`;
    if (!(q.mesures || []).length && !sansMesureOK) ajouter(`etat-seq-${i}`, 'bloquant', 4, `${n} : ajoutez au moins une mesure, ou retirez la séquence.`);
    if (String(q.route || '').trim() && noms.size && !noms.has(String(q.route).trim())) ajouter(`etat-seq-route-${i}`, 'à vérifier', 4, `${n} : la route « ${q.route} » n’est pas dans la liste des routes (étape 2).`);
    for (const k of ['debut', 'fin']) if (q[k] && !dateValide(q[k])) ajouter(`etat-seq-${k}-${i}`, 'bloquant', 4, `${n} : date de ${k === 'debut' ? 'début' : 'fin'} invalide.`);
    if (dateValide(q.debut) !== dateValide(q.fin)) ajouter(`etat-seq-periode-${i}`, 'bloquant', 4, `${n} : indiquez le début et la fin, ou aucun des deux (la période de l’arrêté s’applique alors).`);
    if (dateValide(q.debut) && dateValide(q.fin)) {
      if (q.fin < q.debut || (q.fin === q.debut && heureValide(q.heure_debut) && heureValide(q.heure_fin) && q.heure_fin <= q.heure_debut)) ajouter(`etat-seq-ordre-${i}`, 'bloquant', 4, `${n} : la fin précède le début.`);
      if (s.type === 'temporaire' && dateValide(per.debut) && dateValide(per.fin) && per.mode !== 'jours' && (q.debut < per.debut || q.fin > per.fin))
        ajouter(`etat-seq-hors-${i}`, 'à vérifier', 4, `${n} : sa période (${dateCourte(q.debut)} → ${dateCourte(q.fin)}) déborde de celle de l’arrêté (${dateCourte(per.debut)} → ${dateCourte(per.fin)}).`);
      if (J && q.debut < J) ajouter(`etat-seq-passe-${i}`, 'bloquant', 4, `${n} : le début (${dateCourte(q.debut)}) est déjà passé.`);
    }
    if (!!q.nuit_de !== !!q.nuit_a || (q.nuit_de && (!heureValide(q.nuit_de) || !heureValide(q.nuit_a))) || (q.nuit_de && q.nuit_de === q.nuit_a))
      ajouter(`etat-seq-nuit-${i}`, 'bloquant', 4, `${n} : plage horaire incomplète (de … à …, par exemple de 21:00 à 06:00).`);
    for (const [j, x] of (q.mesures || []).entries()) {
      const d = MESURES[x.type];
      if (!d) { ajouter(`etat-mes-${i}-${j}`, 'bloquant', 4, `${n}, mesure ${j + 1} : type inconnu.`); continue; }
      if (d.valeur === 'nombre' && !(Number(x.valeur) > 0)) ajouter(`etat-mes-${i}-${j}`, 'bloquant', 4, `${n}, mesure ${j + 1} (${d.libelle.toLowerCase()}) : indiquez la valeur.`);
      if (x.type === 'vitesse' && Number(x.valeur) > 0 && (Number(x.valeur) > 130 || Number(x.valeur) % 10)) ajouter(`etat-vit-${i}-${j}`, 'à vérifier', 4, `${n}, mesure ${j + 1} : vitesse de ${x.valeur} km/h, inhabituelle.`);
      if (x.type === 'libre' && !String(x.precision || '').trim()) ajouter(`etat-mes-${i}-${j}`, 'bloquant', 4, `${n}, mesure ${j + 1} : écrivez la mesure (texte libre).`);
      if (x.type === 'regulation' && !String(x.precision || '').trim()) ajouter(`etat-mes-${i}-${j}`, 'à vérifier', 4, `${n}, mesure ${j + 1} : nommez la bretelle régulée (précision), sinon l’acte porte « … ».`);
      if (x.type === 'aire' && !String(x.precision || '').trim()) ajouter(`etat-mes-${i}-${j}`, 'à vérifier', 4, `${n}, mesure ${j + 1} : nommez l’aire (précision), sinon l’acte porte « … ».`);
      if (x.type === 'voie_reservee' && !String(x.valeur || '').trim()) ajouter(`etat-mes-${i}-${j}`, 'bloquant', 4, `${n}, mesure ${j + 1} : indiquez les catégories de véhicules autorisés.`);
      if (['schema', 'substitution'].includes(x.type) && !String(x.valeur || '').trim()) ajouter(`etat-mes-${i}-${j}`, 'bloquant', 4, `${n}, mesure ${j + 1} : indiquez ${x.type === 'schema' ? 'le schéma' : 'l’itinéraire'}.`);
    }
  }
  // Images jointes (lot « fond ») : image valide, nombre borné ; légende conseillée
  const ann = ex.annexes || [];
  if (ann.length > MAX_ANNEXES) ajouter('etat-annexes-nombre', 'bloquant', 5, `Images jointes : ${MAX_ANNEXES} au plus.`);
  for (const [i, x] of ann.entries()) {
    if (!annexeValide(x)) ajouter(`etat-annexe-${i}`, 'bloquant', 5, `Image jointe n° ${i + 1} : image illisible ou trop lourde ; retirez-la et joignez-la de nouveau.`);
    else if (!String(x.legende || '').trim()) ajouter(`etat-annexe-legende-${i}`, 'à vérifier', 5, `Image jointe n° ${i + 1} : sans légende, l’acte la nomme « ${String(x.nom || 'image jointe').slice(0, 60)} ».`);
  }
  const sansSignal = ex.cadre === 'autorisation' && ex.signalisation_article !== true && !String(ex.signalisation || '').trim() && !(ex.sequences || []).some(q => (q.mesures || []).length);
  if (!String(ex.signalisation || '').trim() && ex.signalisation_article !== false && !sansSignal) ajouter('etat-signalisation', 'à vérifier', 5, 'Indiquez qui pose et entretient la signalisation (service ou entreprise) : l’acte porte sinon « [à indiquer] ».');
  if (!String(ex.fait_a || '').trim()) ajouter('etat-fait-a', 'à vérifier', 5, 'Indiquez le lieu de signature (« Fait à … »).');
  // Report en cas d'intempéries (18/12/2026) : date limite après la fin de la période, arrêté temporaire seulement
  const rp = ex.report || {};
  if (rp.actif) {
    const fin = per.mode === 'jours' ? [...(per.dates || [])].filter(dateValide).sort().pop() : per.fin;
    if (s.type !== 'temporaire') ajouter('etat-report-permanent', 'à vérifier', 4, 'Report en cas d’intempéries : sans objet pour un arrêté permanent ; l’article n’est pas écrit.');
    else if (!dateValide(rp.jusqu_au)) ajouter('etat-report-date', 'bloquant', 4, 'Report en cas d’intempéries : indiquez la date limite du report (l’arrêté ne peut pas s’appliquer sans terme).');
    else if (dateValide(fin) && rp.jusqu_au <= fin) ajouter('etat-report-ordre', 'bloquant', 4, `Report en cas d’intempéries : la date limite (${dateCourte(rp.jusqu_au)}) doit suivre la fin de la période (${dateCourte(fin)}).`);
    else if (dateValide(fin) && ecartJours(fin, rp.jusqu_au) > 92) ajouter('etat-report-long', 'à vérifier', 4, `Report en cas d’intempéries : ${ecartJours(fin, rp.jusqu_au)} jours après la fin de la période ; un report si lointain appelle d’ordinaire un nouvel arrêté.`);
    if (s.type === 'temporaire' && dateValide(rp.jusqu_au)) {
      const n = (s.exploitation.diffusion?.execution || []).length + (s.exploitation.diffusion?.information || []).length;
      if (!n) ajouter('etat-report-diffusion', 'à vérifier', 5, 'Report en cas d’intempéries : aucun destinataire à informer du report (diffusion vide).');
    }
  }
  // Gamme et classe (18/12/2026) : une information si rien n'est dit pour un chantier sur autoroute
  if (s.type === 'temporaire' && routes.some(r => estAutoroute(r.route)) && !ex.gamme && !ex.classe)
    ajouter('etat-gamme', 'information', 5, 'Gamme et classe des panneaux non précisées (étape 5, « Signalisation ») : l’article n’en dit rien.');
  // Procédure du convoi (18/12/2026)
  if (ex.cadre === 'convoi') {
    if (!(ex.procedure || []).length) ajouter('etat-procedure', 'information', 4, 'Convoi exceptionnel : aucune étape de procédure de passage ; « Étapes types » les propose (arrêt en amont, coupure, franchissement seul…).');
    for (const [i, e] of (ex.procedure || []).entries()) {
      const d = ETAPES_CONVOI[e.type];
      if (!d) ajouter(`etat-etape-${i}`, 'bloquant', 4, `Procédure, étape ${i + 1} : type inconnu.`);
      else if (d.valeur === 'nombre' && !(Number(e.valeur) > 0)) ajouter(`etat-etape-${i}`, 'bloquant', 4, `Procédure, étape ${i + 1} (${d.libelle.toLowerCase()}) : indiquez la valeur (${d.unite}).`);
      else if (e.type === 'libre' && !String(e.precision || '').trim()) ajouter(`etat-etape-${i}`, 'bloquant', 4, `Procédure, étape ${i + 1} : écrivez l’étape (texte libre), ou retirez-la.`);
    }
  }
  // Arrêté modificatif (18/12/2026) : l'arrêté modifié daté, au moins une modification complète
  if (ex.cadre === 'modification') {
    const m = ex.modificatif || {};
    if (!dateValide(m.date)) ajouter('etat-modif-date', 'bloquant', 4, 'Arrêté modifié : indiquez sa date (et son n° s’il en a un).');
    for (const [i, x] of (m.autres || []).entries()) if (!dateValide(x.date)) ajouter(`etat-modif-date-${i + 2}`, 'bloquant', 4, `Arrêté modifié n° ${i + 2} : indiquez sa date (et son n° s’il en a un).`);
    const nb = arretesModifies(m).length;
    for (const [i, x] of (m.modifications || []).entries()) if (!(Number.isInteger(x.cible ?? 0) && (x.cible ?? 0) >= 0 && (x.cible ?? 0) < nb)) ajouter(`etat-modif-cible-${i}`, 'bloquant', 4, `Modification ${i + 1} : l’arrêté modifié visé n’existe plus ; choisissez-le de nouveau.`);
    if (!String(m.objet || '').trim()) ajouter('etat-modif-objet', 'à vérifier', 4, 'Arrêté modifié : son objet (« portant réglementation de la circulation sur … ») n’est pas indiqué ; le visa le cite d’ordinaire.');
    const l = m.modifications || [];
    if (!l.length) ajouter('etat-modif-vide', 'bloquant', 4, 'Arrêté modificatif : ajoutez au moins une modification.');
    const vus = new Map();
    for (const [i, x] of l.entries()) {
      const n = `Modification ${i + 1}`, d = OPERATIONS[x.operation];
      if (!d) { ajouter(`etat-modif-${i}`, 'bloquant', 4, `${n} : opération inconnue.`); continue; }
      if (!/^\s*(\d{1,3}(\s*(er|bis|ter|quater))?|1er)\s*$/i.test(String(x.article || ''))) ajouter(`etat-modif-art-${i}`, 'bloquant', 4, `${n} : indiquez le numéro de l’article modifié (« 3 », « 1er », « 4 bis »).`);
      if (d.texte && !String(x.texte || '').trim()) ajouter(`etat-modif-texte-${i}`, 'bloquant', 4, `${n} : écrivez le texte nouveau.`);
      if (d.ancien && !String(x.ancien || '').trim()) ajouter(`etat-modif-ancien-${i}`, 'bloquant', 4, `${n} : indiquez les mots remplacés.`);
      const art = String(x.article || '').trim().toLowerCase(), k = art ? `${x.cible || 0}|${art}` : '';
      if (k && ['remplace', 'abroge'].includes(x.operation) && vus.has(k)) ajouter(`etat-modif-double-${i}`, 'à vérifier', 4, `${n} : l’article ${x.article} est déjà modifié (modification ${vus.get(k) + 1}) ; les deux se suivent dans l’acte.`);
      if (k && !vus.has(k)) vus.set(k, i);
    }
  }
  // Déviation tracée sur la carte (18/12/2026, js/deviation-etat.mjs) : article vide, libellé retouché, voies qui ne se
  // touchent pas, second sens vide ou sens non nommés. Jamais bloquant : le libellé reste celui de l'agent.
  const dv = ex.deviation_carte;
  if (dv) {
    const listes = [dv.voies || [], ...(dv.deux_sens ? [dv.retour || []] : [])], n = listes.flat().length;
    const plan = dv.plan_joint !== false && nombrePoints(listes.flat()) > 0;
    if (n && !String(ex.deviation || '').trim()) ajouter('etat-dev-libelle', 'à vérifier', 4, 'Déviation tracée sur la carte, mais l’article « Déviation » est vide : reprenez le libellé proposé ou écrivez-le.');
    else if (n && dv.libelle_auto === false && String(ex.deviation || '').trim() !== libelleDeviation(dv, { plan }))
      ajouter('etat-dev-retouche', 'information', 4, 'Libellé de la déviation modifié à la main : il ne suit plus le tracé ; vérifiez qu’il le décrit toujours (« Reprendre le libellé proposé » sinon).');
    for (const [k, l] of listes.entries()) for (const x of discontinuites(l))
      ajouter(`etat-dev-trou-${k}-${x.i}`, 'à vérifier', 4, `Déviation${dv.deux_sens ? (k ? ', second sens' : ', premier sens') : ''} : « ${x.de} » et « ${x.a} » ne se touchent pas (${x.d.toLocaleString('fr-FR')} m) ; une route manque peut-être entre les deux, ou l’ordre est à revoir.`);
    // bretelle à contresens (sens de circulation de la BD TOPO, calculé par la page au tracé ; décision du 18/12/2026)
    for (const [k, l] of listes.entries()) for (const [i, v] of l.entries()) if (v.contresens === true)
      ajouter(`etat-dev-contresens-${k}-${i}`, 'à vérifier', 4, `Déviation${dv.deux_sens ? (k ? ', second sens' : ', premier sens') : ''} : « ${v.nom} » est parcouru à contresens d’une bretelle à sens unique (sens de circulation de la carte de l’IGN) ; choisissez la bretelle de l’autre sens (listes « entre … et … ») ou vérifiez le tracé.`);
    if (dv.deux_sens && (dv.voies || []).length && !(dv.retour || []).length) ajouter('etat-dev-retour', 'à vérifier', 4, 'Déviation par sens : l’itinéraire du second sens est vide (décochez « un itinéraire différent pour chaque sens » s’il est le même).');
    if (dv.deux_sens && n && (!String(dv.de || '').trim() || !String(dv.a || '').trim())) ajouter('etat-dev-sens', 'à vérifier', 4, 'Déviation par sens : nommez les deux bouts du trajet (« dans le sens … vers … »).');
  }
  // Routes à grande circulation (18/12/2026) : listes départementales publiées (data.gouv.fr), statuts calculés par la
  // page (js/rgc.mjs, ctx.statutsRGC) ; sans statuts (essais, page sans liste), rien.
  if (ctx.statutsRGC) for (const [id, niveau, etape, texte] of controlesRGC(ex, ctx.statutsRGC)) ajouter(id, niveau, etape, texte);
  // Plan sur le réseau à PR (18/12/2026) : seulement si la page a chargé le référentiel (ctx.reseauPR)
  if (ctx.reseauPR && ex.plan_joint !== false && routes.length) {
    const p = placerArrete(ctx.reseauPR, ex);
    const deps = (ctx.departementsPR || []).join(', ');
    if (!p.pret) ajouter('etat-plan', 'information', 2, `Plan de situation non dressé (${p.notes[0] || 'route ou PR à indiquer, forme « 12+500 »'})${deps ? ` : les routes chargées sont celles des DIR (directions des routes de l’État) des départements ${deps}` : ''}. L’arrêté se rédige sans plan.`);
    else for (const n of p.notes) ajouter(`etat-plan-${n.slice(0, 30)}`, 'à vérifier', 2, `Plan de situation : ${n} Vérifiez la route et les PR, ou retirez le plan (étape 2).`);
  }
  // Schémas de principe (18/12/2026) : proposés d'après les mesures, joints sur demande seulement
  const { proposes } = propositionsRoute(ex), joints = schemasRouteJoints(ex);
  if (s.type === 'temporaire' && proposes.length && !joints.length && !String(ex.schemas || '').trim())
    ajouter('etat-schemas', 'information', 5, `Schémas de principe proposés d’après les mesures, à joindre en annexe si le service le souhaite (étape 5, « Signalisation ») : ${proposes.map(id => `« ${schemaRoute(id).titre} »`).join(', ')}.`);
  for (const id of joints) {
    const prevoit = schemaRouteInadapte(id, ex);
    if (prevoit) ajouter(`schema-inadapte-${id}`, 'à vérifier', 5, `Le schéma joint « ${schemaRoute(id).titre} » ne semble pas aller avec cet arrêté, qui ${prevoit}. Vérifiez-le, ou décochez-le.`);
  }
  // Limites que la signalisation du chantier demande et que l'acte ne fixe pas (24/12/2026) : à voir avant de finir, rien d'imposé
  for (const i of s.type === 'temporaire' ? basculementsSansLimite(ex) : [])
    ajouter(`etat-basculement-vitesse-${i}`, 'à vérifier', 4, `Séquence ${i + 1} : basculement sans limite de vitesse au point de passage d’une chaussée à l’autre. Elle y est de 70 km/h au plus (instruction interministérielle sur la signalisation routière, 8e partie, art. 126 A) : ajoutez une « Limitation de vitesse », ou vérifiez qu’un autre acte la fixe.`);
  if (s.type === 'temporaire' && limiteBretelleAFixer(ex))
    ajouter('schema-bretelle-vitesse', 'à vérifier', 4, `Schéma joint « ${schemaRoute('droite-echangeur').titre} » : limite sur la bretelle d’entrée : à fixer ou à retirer du schéma, qui y montre « … ». Pour la fixer : une « Limitation de vitesse » avec la précision « sur la bretelle d’entrée ». Les usagers de la bretelle doivent connaître les prescriptions du chantier (instruction interministérielle sur la signalisation routière, 8e partie, art. 130 D).`);
  if (routes.some(r => estAutoroute(r.route)) && !(ex.diffusion?.execution || []).some(x => /s[ée]curit[ée] autorouti[èe]re|CRS/i.test(x)))
    ajouter('etat-crs', 'information', 5, 'Autoroute : la police de la circulation y relève en général de la compagnie républicaine de sécurité autoroutière ; l’ajouter aux destinataires si besoin.');
  // Visa de la demande d'une personne morale (exception du 18/12/2026, ce visa seulement) : personne morale déclarée,
  // forme juridique connue, aucune marque d'entreprise individuelle ni de personne physique (civilité, « Prénom NOM »
  // une fois les sigles de forme retirés). La raison sociale n'est PAS exemptée ailleurs : recopiée dans l'objet, un
  // visa ajouté ou un considérant, le contrôle ordinaire s'applique.
  const dm = ex.demande || {}, rs = String(dm.raison_sociale || '').trim();
  if (rs) {
    const ch = 'visa de la demande : raison sociale';
    if (dm.personne_morale !== true) ajouter('etat-demande-pm', 'bloquant', 5, `${ch} : un nom ne figure au visa de la demande que pour une personne morale déclarée comme telle (case à cocher). Pour une personne physique ou un entrepreneur individuel, laissez ce champ vide : le visa se rédige alors sans nom (visa ajouté « Vu la demande de l’entreprise chargée des travaux ; »).`);
    // Forme juridique facultative (décision du 18/12/2026) : sans elle, le visa nomme la raison sociale seule ; la garde
    // contre une personne physique ou un entrepreneur individuel (ci-dessous) s'applique de même.
    if (!dm.forme) ajouter('etat-demande-forme', 'information', 5, `${ch} : forme juridique non indiquée (facultative) ; le visa nomme la raison sociale seule.`);
    if (MOTIF_ENTREPRENEUR_INDIVIDUEL.test(rs)) ajouter('etat-demande-ei', 'bloquant', 5, `${ch} : entreprise individuelle ou micro-entreprise : aucun nom au visa (c’est le nom d’une personne physique). Laissez le champ vide.`);
    if (personnePhysique(raisonSansForme(rs))) ajouter('etat-demande-personne', 'bloquant', 5, `${ch} : le texte semble nommer une personne physique (civilité, prénom et nom). Seule la raison sociale d’une personne morale est permise ; sinon laissez le champ vide.`);
    if (MOTIF_CONTACT.test(rs)) ajouter('etat-demande-contact', 'bloquant', 5, `${ch} : ni adresse électronique ni téléphone.`);
    if (dm.date && !dateValide(dm.date)) ajouter('etat-demande-date', 'bloquant', 5, `${ch} : date de la demande invalide.`);
  } else if (dm.personne_morale || dm.forme || dm.date) ajouter('etat-demande-vide', 'information', 5, 'Visa de la demande : raison sociale vide, le visa n’est pas écrit.');
  // Lot « fond » (22/12/2026) : un seul contrôle des noms, celui des personnes physiques (personnePhysique) ; une raison
  // sociale est permise partout ; le responsable et le téléphone d'un intervenant (champs prévus) n'y sont pas soumis.
  for (const t of textesLibresEtat(s)) {
    if (personnePhysique(t.texte))
      ajouter(`etat-personne-${t.champ}`, 'bloquant', t.etape, `${t.champ} : le texte semble nommer une personne physique (civilité, prénom et nom, entreprise individuelle). Désignez l’organisme, le service ou la fonction ; le nom d’un responsable se saisit dans les champs « Responsable » des intervenants.`);
    if (MOTIF_CONTACT.test(t.texte)) ajouter(`etat-contact-${t.champ}`, 'à vérifier', t.etape, `${t.champ} : adresse électronique ou téléphone portable ; préférez les coordonnées du service.`);
  }
}

// Schémas de signalisation d'une commune (23/12/2026) : ce que l'arrêté prévoit, dit à côté d'un schéma fait pour autre chose.
const PREVU = {
  'trav-alternee': p => ({ feux: 'une circulation alternée par feux', piquets: 'une circulation alternée par piquets', priorite: 'une circulation alternée par panneaux de priorité' }[p.regulation]),
  'trav-neutralisee': p => ({ droite: 'une voie de droite neutralisée', gauche: 'une voie de gauche neutralisée', centrale: 'une voie centrale neutralisée', bus: 'un couloir de bus neutralisé' }[p.neutralisation] || 'une chaussée rétrécie'),
  manif: p => (p.stationnement === false ? 'un stationnement qui reste permis' : ''), marche: p => (p.stationnement === false ? 'un stationnement qui reste permis' : ''),
};
function controlerSchemas(s, m, ajouter) {
  if (!accepteSchemas(s)) return;
  const joints = schemasJoints(s), proposes = schemasCommuneProposes(s);
  // jamais bloquant : joindre un schéma est au choix de la commune
  if (m.chantier && s.type === 'temporaire' && proposes.length && !joints.length && !guideCite(s))
    ajouter('schemas-proposes', 'information', 4, `${proposes.length > 1 ? 'Des schémas de signalisation sont proposés pour ce chantier' : 'Un schéma de signalisation est proposé pour ce chantier'}, à joindre si vous le souhaitez : ${proposes.map(id => `« ${schemaCommune(id).titre} »`).join(', ')}.`);
  for (const id of joints) {
    const raison = schemaInadapte(id, s), prevu = raison === 'reglage' ? PREVU[s.modele]?.(s.parametres || {}) : '';
    if (raison) ajouter(`schema-inadapte-${id}`, 'à vérifier', 4, `Le schéma joint « ${schemaCommune(id).titre} » ne semble pas aller avec cet arrêté${prevu ? `, qui prévoit ${prevu}` : ''}. Vérifiez-le, ou décochez-le.`);
  }
}
// Paramètres des modèles du 23/12/2026 (lot « modèles ») et seconde mesure.
function controlerModeles(s, m, ajouter, ctx) {
  controlerSchemas(s, m, ajouter);
  const p = s.parametres || {}, P = m.parametres, J = ctx.aujourdhui, per = s.periode || {};
  const vide = k => P.includes(k) && !String(p[k] || '').trim();
  if (m.id === 'priorite') {
    if (['stop', 'cedez'].includes(p.regime) && vide('voie_prioritaire')) ajouter('voie-prioritaire', 'bloquant', 4, 'Indiquez la voie prioritaire, celle dont les véhicules passent en premier. La voie choisie sur la carte est celle qui s’arrête ou cède.');
    if (p.regime === 'droite' && (s.voies || []).length < 2) ajouter('priorite-droite', 'bloquant', 2, 'Priorité à droite : choisissez les voies qui se croisent, deux au moins.');
    if (p.regime === 'etroit' && (vide('cede_de') || vide('cede_vers'))) ajouter('passage-etroit', 'bloquant', 4, 'Passage étroit : indiquez d’où viennent et vers où vont les véhicules qui cèdent la priorité.');
    const cites = String(p.voie_prioritaire || '').split(';').map(cleVoie).filter(Boolean);
    const double = ['stop', 'cedez'].includes(p.regime) && (s.voies || []).find(v => cites.includes(cleVoie(v.nom)));
    if (double) ajouter('priorite-double', 'à vérifier', 4, `« ${joliNom(double.nom)} » est à la fois la voie qui cède et la voie prioritaire.`);
  }
  if (P.includes('largeur') && p.largeur !== '' && p.largeur !== undefined && !(Number(p.largeur) >= 2 && Number(p.largeur) <= 10)) ajouter('largeur', 'bloquant', 4, 'Largeur maintenue : une valeur entre 2 et 10 m, ou rien.');
  if (m.id === 'marche') {
    if (p.fermeture === false && p.stationnement === false) ajouter('marche-mesures', 'bloquant', 4, 'Choisissez au moins une mesure : circulation interdite ou stationnement interdit.');
    if (!(per.jours || []).length && per.mode !== 'jours') ajouter('marche-jours', 'à vérifier', 3, 'Marché ou foire sans jour : la mesure s’appliquerait tous les jours. Indiquez les jours et les heures à l’étape 3.');
    else if (!(per.plages || []).length) ajouter('marche-heures', 'à vérifier', 3, 'Marché ou foire sans horaire : la mesure s’appliquerait toute la journée. Indiquez les heures à l’étape 3.');
    if (p.stationnement !== false && (p.stat_de || p.stat_a)) {
      if (!heureValide(p.stat_de) || !heureValide(p.stat_a)) ajouter('marche-stationnement', 'bloquant', 4, 'Heures du stationnement interdit : indiquez le début et la fin, ou aucun des deux.');
      else if (p.stat_a <= p.stat_de) ajouter('marche-stationnement', 'bloquant', 4, `Heures du stationnement interdit : la fin (${p.stat_a}) doit suivre le début (${p.stat_de}).`);
    }
  }
  if (m.id === 'stat-suppression') ajouter('suppression-origine', 'information', 5, 'Si un arrêté avait créé cet emplacement, abrogez-le à l’étape 5 : sinon les deux arrêtés se contrediraient.');
  if (P.includes('liste_emplacements') && String(p.liste_emplacements || '').trim()) {
    const l = lireEmplacements(p.liste_emplacements);
    if (l.erreurs.length) ajouter('liste-lignes', 'bloquant', 4, `Liste des emplacements, ligne${l.erreurs.length > 1 ? 's' : ''} ${l.erreurs.slice(0, 8).join(', ')}${l.erreurs.length > 8 ? '…' : ''} : écrivez « voie ; repère ; nombre » (le nombre en chiffres).`);
    if (l.lignes.length && (s.voies || []).length) ajouter('liste-et-voies', 'à vérifier', 4, 'Une liste d’emplacements est remplie : l’acte renvoie à cette liste, et la voie choisie sur la carte n’y est citée que si une ligne la nomme.');
  }
  if (m.acteVise) {
    const n = numeroVise(p), exige = m.acteVise === true;
    if (exige && !n) ajouter('acte-numero', 'bloquant', 4, 'Indiquez le n° de l’arrêté visé.');
    if (exige && !dateValide(p.acte_date)) ajouter('acte-date', 'bloquant', 4, 'Indiquez la date de l’arrêté visé.');
    else if (dateValide(p.acte_date) && J && p.acte_date > J) ajouter('acte-date', 'bloquant', 4, `La date de l’arrêté visé (${dateCourte(p.acte_date)}) est à venir.`);
    if (vide('motif_acte')) ajouter('motif-acte', 'à vérifier', 4, 'Dites la raison (« la prolongation des travaux ») : elle motive l’arrêté.');
    if (n && ctx.releve && (ctx.etatReleve || 'pret') === 'pret') {
      const x = (ctx.releve.arretes || []).find(y => cleNum(y.numero) === cleNum(n));
      // l'abrogation d'un arrêté entier a déjà son message (n° introuvable parmi les actes publiés)
      if (!x) { if (!m.abrogeVise || String(p.acte_partie || '').trim()) ajouter('acte-introuvable', 'à vérifier', 4, `N° ${n} introuvable parmi les actes publiés relevés : à vérifier au registre des arrêtés de la commune.`); }
      else {
        if (dateValide(p.acte_date) && dateValide(x.date) && x.date !== p.acte_date) ajouter('acte-date-relevee', 'à vérifier', 4, `Le n° ${x.numero} est daté du ${dateCourte(x.date)} dans le relevé, du ${dateCourte(p.acte_date)} ici.`);
        if (m.finSeule && x.type === 'permanent') ajouter('acte-permanent', 'à vérifier', 4, `Le n° ${x.numero} est relevé comme permanent : il n’a en principe pas de fin à reporter.`);
        else if (m.finSeule && dateValide(x.fin) && J && x.fin < J) ajouter('acte-termine', 'à vérifier', 4, `Le n° ${x.numero} a pris fin le ${dateCourte(x.fin)} d’après le relevé : on prolonge en principe un arrêté encore en cours ; un nouvel arrêté conviendrait peut-être mieux.`);
        else if (m.finSeule && dateValide(x.fin) && dateValide(per.fin) && per.fin <= x.fin) ajouter('acte-fin', 'à vérifier', 3, `Le n° ${x.numero} court déjà jusqu’au ${dateCourte(x.fin)} d’après le relevé : la nouvelle date de fin ne le prolonge pas.`);
      }
    }
  }
  if (m.id === 'derogation') {
    if (vide('beneficiaire')) ajouter('beneficiaire', 'bloquant', 4, 'Désignez le bénéficiaire par sa qualité (« le demandeur », « l’entreprise chargée des livraisons »), sans le nommer.');
    if (vide('vehicules')) ajouter('vehicules', 'bloquant', 4, 'Dites quels véhicules sont autorisés (« un véhicule de 12 tonnes »), sans immatriculation.');
    if (s.type !== 'temporaire') ajouter('derogation-permanente', 'à vérifier', 1, 'Dérogation sans fin : une durée est conseillée. Cochez « temporaire » et indiquez la date de fin.');
    if (!(s.voies || []).length) ajouter('derogation-voies', 'à vérifier', 2, 'Aucune voie choisie : la dérogation vaut pour toutes les voies de la commune où l’interdiction s’applique. Choisissez les voies à l’étape 2 pour la limiter.');
    for (const t of textesLibres(s)) if (PLAQUE.test(t.texte) || PLAQUE_SERREE.test(t.texte)) ajouter(`plaque-${t.champ}`, 'bloquant', t.etape, `${t.champ} : le texte semble contenir une immatriculation. L’acte est publié : gardez-la dans la demande, et décrivez le véhicule (« le véhicule désigné dans sa demande »).`);
  }
  const plus = s.mesures_plus || {};
  if (plusPossibles(m).includes('vitesse') && plus.vitesse !== '' && plus.vitesse !== undefined && !VITESSES.includes(Number(plus.vitesse))) ajouter('plus-vitesse', 'bloquant', 4, `Autre mesure, vitesse : choisissez ${VITESSES.join(', ')} km/h.`);
}

export function controler(s, a, ctx) {
  const C = [];
  const ajouter = (id, niveau, etape, message, extra = {}) => C.push({ id, niveau, etape, message: enClair(message), ...extra });
  const J = ctx.aujourdhui;
  const m = modele(s.modele);
  const p = s.parametres || {};
  const deLEtat = s.autorite === 'etat';

  // ------------------------------------------------------------------ 1. La saisie
  if (!m) { ajouter('modele', 'bloquant', 1, 'Choisissez une nature puis un modèle d’arrêté.'); return C; }
  if (!TYPES.includes(s.type)) ajouter('type', 'bloquant', 1, 'Cochez « temporaire » pour un arrêté limité dans le temps ; sinon l’arrêté est permanent.');
  if (m.typeFixe && s.type !== m.typeFixe) ajouter('type-impose', 'bloquant', 1, `« ${m.libelle} » : un arrêté ${m.typeFixe} est attendu. Choisissez de nouveau le modèle.`);
  if (m.chantier && s.type !== 'temporaire')
    ajouter('chantier-permanent', 'à vérifier', 1, `« ${m.libelle} » en arrêté permanent : un chantier a en principe une fin. Cochez « temporaire » et indiquez la date de fin, sauf mesure durable voulue.`);
  if (!deLEtat && !(s.voies || []).length && !voieFacultative(s)) ajouter('voies', 'bloquant', 2, `Choisissez au moins une voie sur la carte ou dans la liste${m.id === 'pietons' ? ', ou nommez l’espace à l’étape 4' : ''}.`);
  if (s.portee === 'portion' && !(String(s.portion?.de || '').trim() && String(s.portion?.a || '').trim()))
    ajouter('portion', 'bloquant', 2, 'Portion de voie : indiquez entre quelles voies (ou n°, parcelles, repères) elle s’étend.');
  if (s.portee === 'emplacement' && !voieFacultative(s) && !s.emplacement?.point && !String(s.emplacement?.repere || '').trim())
    ajouter('emplacement', 'bloquant', 2, 'Emplacement : placez-le sur la carte ou décrivez-le par un repère (« devant l’école », « au droit du n° 12 »).');
  if (s.portee === 'emplacement' && (s.voies || []).length > 1)
    ajouter('emplacement-voies', 'à vérifier', 2, 'Un emplacement est en principe sur une seule voie : vérifiez les voies choisies.');
  if (m.id === 'trav-barree') {
    if (!(s.deviation || []).length) ajouter('deviation', 'bloquant', 2, 'Route barrée : choisissez sur la carte les voies de l’itinéraire de déviation.');
    const fermees = new Set((s.voies || []).map(v => v.cle));
    const parSens = !!s.deviation_sens?.deux_sens;
    const vues = new Set();
    for (const d of [...(s.deviation || []), ...(parSens ? s.deviation_retour || [] : [])]) if (fermees.has(d.cle) && !vues.has(d.cle)) {
      vues.add(d.cle);
      // une voie fermée en partie peut porter la déviation sur une autre partie : à vérifier, sans bloquer
      ajouter(`deviation-${d.cle}`, 'à vérifier', 2, `La voie « ${joliNom(d.nom)} » est à la fois fermée et dans la déviation.`);
    }
    // Déviation par sens (17/12/2026) : les deux sens nommés, et un itinéraire pour chacun
    if (parSens) {
      if (!String(s.deviation_sens.de || '').trim() || !String(s.deviation_sens.a || '').trim())
        ajouter('deviation-sens', 'bloquant', 2, 'Déviation par sens : nommez les deux bouts du trajet dévié (« dans le sens de … vers … »).');
      if (!(s.deviation_retour || []).length)
        ajouter('deviation-retour', 'bloquant', 2, 'Déviation par sens : choisissez les voies de l’itinéraire du second sens, ou décochez « un itinéraire par sens ».');
    }
    // Voie de déviation prise en partie : les deux carrefours nommés
    for (const d of [...(s.deviation || []), ...(parSens ? s.deviation_retour || [] : [])])
      if (d.troncons?.length && !(String(d.entre?.de || '').trim() && String(d.entre?.a || '').trim()))
        ajouter(`deviation-portion-${d.cle}`, 'à vérifier', 2, `Déviation : « ${joliNom(d.nom)} » n’est prise qu’en partie, sans carrefours nommés ; l’article la cite en entier, le plan n’en trace que la partie choisie.`);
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
  } else if (s.type === 'temporaire' && per.mode === 'evenement' && deLEtat) {
    // Fin liée à un événement (lot « fond », 22/12/2026) : début daté, fin dite en toutes lettres ; rien de bloquant
    if (!dateValide(per.debut)) ajouter('debut', 'bloquant', 3, 'Indiquez la date de début.');
    if (!heureValide(per.heure_debut)) ajouter('heures', 'bloquant', 3, 'Indiquez l’heure de début (hh:mm).');
    if (!String(per.fin_evenement || '').trim()) ajouter('etat-fin-evenement', 'à vérifier', 3, 'Fin liée à un événement : dites lequel (« au retrait des eaux », « à la fin de l’intervention ») ; l’acte porte sinon « jusqu’à la fin de l’événement ».');
    ajouter('etat-fin-ouverte', 'information', 3, 'Arrêté sans date de fin : il cesse avec l’événement indiqué. Prévoyez d’en constater la fin (levée des mesures, information des destinataires).');
    debutVu(per.debut);
  } else if (s.type === 'temporaire' && m.finSeule) {
    // Prorogation (23/12/2026) : la nouvelle date de fin suffit
    if (!dateValide(per.fin)) ajouter('fin', 'bloquant', 3, 'Indiquez la nouvelle date de fin.');
    else if (J && per.fin < J) ajouter('fin-passee', 'bloquant', 3, `La nouvelle date de fin (${dateCourte(per.fin)}) est déjà passée.`);
    if (per.heure_fin && !heureValide(per.heure_fin)) ajouter('heures', 'bloquant', 3, 'Heure de fin invalide (hh:mm) ; elle est facultative.');
  } else if (s.type === 'temporaire' && per.mode === 'evenement') {
    // Commune (23/12/2026) : « jusqu'à la fin des travaux », avec une date butoir conseillée ; jamais bloquant pour la fin
    if (!dateValide(per.debut)) ajouter('debut', 'bloquant', 3, 'Indiquez la date de début.');
    if (!heureValide(per.heure_debut)) ajouter('heures', 'bloquant', 3, 'Indiquez l’heure de début (hh:mm).');
    if (!per.fin) ajouter('fin-ouverte', 'à vérifier', 3, `Arrêté temporaire sans date de fin (« ${bornes(s).ouverte} ») : une date butoir est conseillée, pour que chacun sache quand la mesure cesse au plus tard. Sans elle, prévoyez de constater la fin et de déposer la signalisation.`);
    else if (!dateValide(per.fin)) ajouter('fin-butoir', 'bloquant', 3, 'Date butoir invalide ; elle est facultative.');
    else if (dateValide(per.debut)) {
      if (per.fin < per.debut) ajouter('periode-ordre', 'bloquant', 3, `La date butoir (${dateCourte(per.fin)}) précède le début (${dateCourte(per.debut)}).`);
      else longue(per.debut, per.fin);
    }
    debutVu(per.debut);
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
    if (per.heure_effet && !heureValide(per.heure_effet)) ajouter('effet-heure', 'bloquant', 3, 'Heure de prise d’effet invalide (hh:mm).');
    if (!dateValide(per.date_effet)) ajouter('effet', 'bloquant', 3, 'Indiquez la date de prise d’effet, ou choisissez « dès la publication ».');
    else if (J && per.date_effet < J) ajouter('effet-passe', 'bloquant', 3, `La date d’effet (${dateCourte(per.date_effet)}) est déjà passée : choisissez « dès la publication » ou une date à venir.`);
  }
  for (const [i, x] of (per.plages || []).entries()) {
    if (!heureValide(x.de) || !heureValide(x.a)) ajouter(`plage-${i}`, 'bloquant', 3, `Plage horaire n° ${i + 1} : heures à compléter (hh:mm).`);
    else if (x.a <= x.de) ajouter(`plage-${i}`, 'bloquant', 3, `Plage horaire n° ${i + 1} : la fin (${x.a}) doit suivre le début (${x.de}).`);
  }
  if ((per.jours || []).some(j => !JOURS.includes(j))) ajouter('jours', 'bloquant', 3, 'Jours de la semaine : valeur inconnue.');

  if (s.signalisation_par === 'autre' && !String(s.signalisation_texte || '').trim()) ajouter('signalisation-autre', 'bloquant', 4, 'Signalisation : écrivez qui la met en place, ou choisissez dans la liste.');
  // Tribunal du recours : table par département (js/tribunaux.mjs), à confirmer là où elle n'est pas sûre
  if (ctx.commune && !String(s.tribunal || '').trim()) {
    const dep = ctx.commune.code_departement;
    if (dep && !ctx.commune.tribunal) ajouter('tribunal-inconnu', 'à vérifier', 5, 'Tribunal administratif non connu pour cette commune : écrivez-le (étape 5, « Tribunal du recours »).');
    else if (TRIBUNAUX_A_CONFIRMER.includes(dep)) ajouter('tribunal-a-confirmer', 'à vérifier', 5, `Recours devant le ${ctx.commune.tribunal} : greffe à confirmer pour cette collectivité (étape 5, « Tribunal du recours »).`);
  }

  // Paramètres du modèle
  const P = m.parametres || [];
  if (P.includes('vitesse') && !(p.vitesse === '' && m.facultatifs?.includes('vitesse')) && !VITESSES.includes(Number(p.vitesse))) ajouter('vitesse', 'bloquant', 4, `Vitesse : choisissez ${VITESSES.join(', ')} km/h.`);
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

  if (deLEtat) controlerEtat(s, ajouter, J, ctx);
  else controlerModeles(s, m, ajouter, ctx);

  // Rédaction, signataire, n°
  if (!(deLEtat ? SIGNATAIRES_ETAT : SIGNATAIRES)[s.signataire]) ajouter('signataire', 'bloquant', 5, 'Choisissez le signataire (fonction seulement).');
  if (!String(s.numero || '').trim()) ajouter('numero', 'bloquant', 5, 'Indiquez le n° de l’arrêté.');
  else if (String(s.numero).trim().length > 60) ajouter('numero-long', 'bloquant', 5, 'N° de l’arrêté : 60 caractères au plus.');
  if (a && !a.considerants.length) ajouter('considerants', 'bloquant', 5, 'Gardez au moins un considérant : il motive la mesure.');
  if (deLEtat && a) {
    const n = textesDeLActe(a).filter(t => /\[[^\]]*à (compléter|indiquer)[^\]]*\]/.test(t)).length;
    if (n) ajouter('etat-a-completer', 'à vérifier', 5, `${n} passage${n > 1 ? 's' : ''} de l’acte porte${n > 1 ? 'nt' : ''} une mention « [à compléter] » (n° et dates des arrêtés de délégation, nomination du préfet, département…) : à compléter avant la signature, ici (étape 5) ou dans la version modifiable.`);
  }
  if ((s.visas?.retires || []).some(x => ['cgct', 'route', 'etat-route', 'etat-voirie'].includes(x))) ajouter('visas-base', 'à vérifier', 5, `Un visa de base (${deLEtat ? 'code de la route ou code de la voirie routière' : 'code général des collectivités territoriales ou code de la route'}) a été retiré : à vérifier.`);
  // annule et remplace, prolonge et remplace (lot « ergonomie ») : ce n'est pas une abrogation d'un permanent
  if (s.type === 'temporaire' && (a?.abroge || []).length && !(deLEtat && ['annule-remplace', 'prolonge-remplace', 'annule'].includes(s.exploitation?.abrogation)))
    ajouter('temporaire-abroge', 'à vérifier', 5, `Arrêté temporaire qui abroge ${(a.abroge || []).map(n => `le n° ${n}`).join(', ')} : l’abrogation est définitive et demeure après la fin de la période. Pour seulement déroger à un arrêté permanent pendant la période, l’arrêté temporaire n’a en principe pas à l’abroger.`);

  for (const t of textesLibres(s)) {
    if (deLEtat ? personnePhysique(t.texte) : nommeQuelquun(t.texte)) ajouter(`personne-${t.champ}`, 'bloquant', t.etape, deLEtat
      ? `${t.champ} : le texte semble nommer une personne physique (civilité, prénom et nom). Une raison sociale est permise ; une personne, non : désignez-la par sa fonction.`
      : `${t.champ} : le texte semble nommer une personne ou une entreprise. L’acte n’en nomme aucune : désignez-la par sa qualité (« le demandeur », « l’entreprise chargée des travaux », « l’organisateur »).`);
  }

  // ------------------------------------------------------------------ 2. Cohérence avec les actes publiés
  // Arrêté de l'État sur une route à PR : le relevé chargé est celui des arrêtés d'une commune, sans route à PR.
  // Depuis le 18/12/2026, l'utilisateur peut charger dans la page les projets (.json) d'autres arrêtés du réseau :
  // recoupements (même route, PR et sens communs, périodes communes) et valeurs différentes y sont alors contrôlés.
  if (deLEtat) {
    const autres = ctx.arretesReseau || [];
    if (!autres.length) ajouter('etat-coherence', 'information', 2, 'Arrêté de l’État sur une route à PR : la cohérence avec d’autres arrêtés (recoupements, valeurs différentes) n’est contrôlée que sur les projets d’arrêtés du réseau chargés à l’étape 2 (fichiers enregistrés depuis cette page, lus dans la page seulement). À vérifier auprès du service.');
    else {
      const r = recoupementsReseau(s, autres);
      for (const x of r.numeros) ajouter(`etat-reseau-numero-${x.k}`, 'à vérifier', 5, `Le n° ${String(s.numero).trim()} est aussi celui ${x.nom} chargé à l’étape 2 : si c’est le même arrêté, retirez-le de la liste ; sinon changez de n°.`);
      for (const x of r.recoupements) ajouter(`etat-reseau-${x.k}`, 'à vérifier', 4, `Recoupement avec ${x.nom} (étape 2) : ${x.lieux.slice(0, 3).join(' ; ')}${x.lieux.length > 3 ? ` (et ${x.lieux.length - 3} autre${x.lieux.length > 4 ? 's' : ''})` : ''}, périodes communes${x.valeurs.length ? ` ; valeurs différentes : ${x.valeurs.slice(0, 3).join(' ; ')}` : ''}. Vérifiez que les deux arrêtés se concilient (l’un modifie-t-il l’autre ?).`);
      if (!r.recoupements.length && !r.numeros.length) ajouter('etat-reseau-ok', 'information', 2, `${autres.length} projet${autres.length > 1 ? 's' : ''} d’arrêté du réseau chargé${autres.length > 1 ? 's' : ''} : aucun recoupement trouvé (même route, PR, sens et période).`);
    }
    return C;
  }
  // Arrêtés existants chargés en arrière-plan par la page : tant qu'ils ne sont pas là, la cohérence n'est pas jugée.
  const etatReleve = ctx.etatReleve || (ctx.releve ? 'pret' : 'absent');
  if (etatReleve === 'aucun') ajouter('arretes-sans-releve', 'à vérifier', 2, 'Aucun relevé d’arrêtés pour cette commune : la cohérence avec les arrêtés déjà pris (recoupements, valeurs différentes, doublons, n° déjà employé) n’est pas contrôlée. À vérifier au registre des arrêtés de la commune.');
  else if (etatReleve !== 'pret') {
    ajouter(etatReleve === 'en cours' ? 'arretes-en-attente' : 'arretes-non-charges', 'à vérifier', 2, etatReleve === 'en cours'
      ? 'Contrôles en attente : les arrêtés existants de la commune sont en cours de chargement. La cohérence avec eux (recoupements, valeurs différentes, doublons) n’est pas encore contrôlée.'
      : 'Arrêtés existants non chargés : la cohérence avec les arrêtés publiés (recoupements, valeurs différentes, doublons) n’a pas été contrôlée. À vérifier au registre des arrêtés de la commune, ou en rechargeant la page.');
  }
  const releve = (etatReleve === 'pret' && ctx.releve) || { voies: {}, arretes: [] };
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
    const r9 = [];  // R9 : fondue dans le recoupement, gardée seule si le recoupement ne couvre pas l'acte
    for (const v of variantes) {
      for (const sig of signalements([...evalues, v], voies, { aujourdhui: J })) {
        if (!sig.ids.includes(ID_PROJET) || !garder.has(sig.regle)) continue;
        const autres = sig.ids.filter(id => id !== ID_PROJET);
        const cleSig = `${sig.regle}|${[...autres].sort().join(',')}|${sig.faible ? 'f' : ''}`;
        if (vus.has(cleSig)) continue;
        vus.add(cleSig);
        const autresActes = autres.map(id => evalues.find(x => x.id === id)).filter(Boolean);
        if (sig.regle === 'R9') { r9.push({ sig, autres }); continue; }
        let msg = sig.message.split(`n° ${nomProjet}`).join(`ce projet (n° ${nomProjet})`);
        if (sig.regle === 'R2') msg = `Ce projet abroge ${autresActes.map(x => `le n° ${x.numero}${x.date || x.date_publication ? ` (${dateCourte(x.date || x.date_publication)})` : ''}`).join(', ')} : à la publication, le registre de la commune devra l'indiquer, et la signalisation correspondante être déposée ou remplacée.`;
        if (sig.regle === 'R6' && !sig.faible) msg += ' Un nouvel arrêté n’est peut-être pas nécessaire.';
        const niveau = sig.regle === 'R2' || sig.regle === 'R12' || sig.faible ? 'information' : 'à vérifier';
        // « abroger » : seulement pour un projet permanent ; un temporaire déroge pour la période sans abroger.
        const actions = ['R3', 'R4', 'R5', 'R6'].includes(sig.regle) && !sig.faible && s.type !== 'temporaire'
          ? autresActes.filter(x => x.type === 'permanent' && !(a.abroge || []).map(cleNum).includes(cleNum(x.numero)))
            .map(x => ({ type: 'abroger', numero: x.numero, libelle: enClair(`Abroger le n° ${x.numero} par ce projet`) }))
          : [];
        ajouter(`${sig.regle}-${autres.join('-') || sig.voie || ''}`, niveau, sig.regle === 'R2' ? 5 : 2, msg, { regle: sig.regle, ids: autres, actions, certitude: sig.certitude });
      }
    }
    // Recoupement : même lieu, période commune, quelle que soit la nature de l'arrêté relevé (à vérifier, jamais
    // bloquant) ; avec un lien pour le voir sur la carte de la page.
    const rc = recoupements(s, a, { evalues, abrogations: abro, idx: ctx.voiesIdx, releve, aujourdhui: J });
    const couverts = new Set([...rc.liste.flatMap(r => r.ids), ...rc.entre.map(x => x.id)]);
    // l'arrêté prolongé n'est pas un recoupement ; une abrogation n'ajoute aucune mesure
    if (m.finSeule) rc.liste = rc.liste.filter(r => cleNum(r.acte.numero) !== cleNum(numeroVise(p)));
    if (m.abrogeVise) { rc.liste = []; rc.entre = []; }
    for (const r of rc.liste) {
      const avecR9 = r9.some(x => x.autres.some(id => r.ids.includes(id)));
      const n = r.acte.numero || 'sans n°';
      ajouter(`recoupement-${r.ids.join('-')}`, 'à vérifier', 2, messageRecoupement(r, rc.periode, avecR9, s.portee), {
        regle: 'Recoupement', regles: avecR9 ? ['R9'] : [], ids: r.ids,
        recoupement: { numero: r.acte.numero || null, debut: r.periode.debut, fin: r.periode.sansFin ? null : r.periode.fin, lieux: r.lieux, jours: r.jours, communs: r.communs },
        actions: [{ type: 'voir', id: r.acte.id, numero: n, libelle: enClair(`Voir le n° ${n} sur la carte`) }],
      });
    }
    for (const x of rc.entre)
      ajouter(`entre-jours-${x.id}`, 'information', 3, `Le n° ${x.numero} (${periodeCourte(periodeActe(x))}) vise le même lieu mais tombe entre les jours choisis sans en toucher aucun : pas de recoupement retenu.`, { ids: [x.id] });
    // R9 que le recoupement ne couvre pas (cas limite : clé de voie vue par la seule règle) : gardée telle quelle.
    for (const { sig, autres } of r9) if (!autres.every(id => couverts.has(id)))
      ajouter(`R9-${autres.join('-')}`, 'à vérifier', 2, sig.message.split(`n° ${nomProjet}`).join(`ce projet (n° ${nomProjet})`) + (jours ? ` Jours choisis : ${jours.map(dateCourte).join(', ')}.` : ''), { regle: 'R9', ids: autres, certitude: sig.certitude });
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
      if (e && e.etat !== ETATS.VIVANT) ajouter(`abroge-echu-${n}`, 'information', 5, `Le n° ${n} ${ETATS_DITS[e.etat] || 'n’est pas en vigueur'} d’après le relevé (${e.motif}) : l’abroger reste possible, pour clarifier.`);
    }
  }

  // ------------------------------------------------------------------ 3. Informations utiles
  if (a) {
    // un modèle peut dire les siens : un stop n'appelle pas les mêmes panneaux qu'un passage étroit
    const codes = [...new Set([...(m.panneaux?.(p) || []), ...a.mesures.filter(x => !m.panneaux || x !== m.mesures(p)[0]).flatMap(x => PANNEAUX_DE_MESURE[x] || [])])];
    if (codes.length) ajouter('panneaux', 'information', 4, `Signalisation à prévoir (familles de panneaux) : ${codes.join(', ')}. Une mesure n’est opposable aux usagers que si elle est signalée (code de la route, art. R. 411-25).`);
    for (const v of s.voies || []) if (v.classement === 'Départementale') {
      ajouter(`rd-${v.cle}`, 'à vérifier', 2, `${joliNom(v.nom)} est une route départementale (carte de l’IGN${typeof v.urbain === 'number' ? `, ${Math.round(v.urbain * 100)} % des tronçons en agglomération` : ''}) : en agglomération le maire est compétent (code général des collectivités territoriales, art. L. 2213-1), hors agglomération le président du conseil départemental (art. L. 3221-4). Consulter le gestionnaire ; avis du préfet si la route est classée à grande circulation (cette page ne le vérifie pas).`);
    }
    if (a.mesures.includes('limitation de vitesse') && Number(a.valeurs?.vitesse_kmh?.[0]) > 50 && (s.voies || []).some(v => typeof v.urbain !== 'number'))
      ajouter('vitesse-inconnue', 'à vérifier', 4, 'Plus de 50 km/h sur une voie dont la part en agglomération n’est pas connue : en agglomération, le relèvement à 70 km/h n’est possible que dans les cas de l’article R. 413-3 du code de la route.');
    if (m.id === 'circ-sens-unique' && (s.voies || []).length && (s.voies || []).every(v => v.sens_bdtopo === 'unique'))
      ajouter('sens-bdtopo', 'information', 4, 'La carte de l’IGN indique déjà un sens unique sur ce tracé : vérifiez qu’un arrêté n’existe pas déjà, et que le sens choisi est le même.');
    if (m.id === 'circ-double-sens' && (s.voies || []).some(v => v.sens_bdtopo === 'unique'))
      ajouter('double-sens-bdtopo', 'information', 4, 'La carte de l’IGN indique un sens unique sur au moins une des voies : l’arrêté qui l’a institué est peut-être à abroger.');
    if ((s.voies || []).some(v => v.origine === 'tracé'))
      ajouter('trace', 'information', 2, 'Voie tracée à la main : elle n’est reliée ni à la carte de l’IGN ni aux arrêtés relevés ; le plan annexé la montre telle qu’elle a été tracée.');
  }
  return C;
}

export const compter = C => Object.fromEntries(NIVEAUX.map(n => [n, C.filter(c => c.niveau === n).length]));
// Le PDF et la version modifiable : aucun point bloquant, et les « à vérifier » lus (case cochée).
export const telechargeable = (C, verifie) => !C.some(c => c.niveau === 'bloquant') && (verifie || !C.some(c => c.niveau === 'à vérifier'));

// ------------------------------------------------------------------------------------------------------------
// Cohérence entre arrêtés de l'État (18/12/2026) : l'arrêté saisi et des projets d'arrêtés du réseau chargés par
// l'utilisateur ({ saisie } lus par projet.mjs). Recoupement : même route, intervalles de PR et sens communs,
// périodes communes ; valeurs différentes : deux mesures de même type à valeur (vitesse, tonnage…) qui diffèrent sur
// le recoupement. Prudence : une mesure sans PR couvre la section de l'arrêté, ou toute la route ; nuits et jours
// de la semaine ne séparent pas (recoupement signalé, à vérifier).
// ------------------------------------------------------------------------------------------------------------
const PRn = t => { const p = lirePR(t); return p ? p[0] * 100000 + p[1] : null; };
const intervallePR = (a, b) => { const x = PRn(a), y = PRn(b); return x === null && y === null ? null : [Math.min(x ?? y, y ?? x), Math.max(x ?? y, y ?? x)]; };
const SENS_OPPOSES = new Set(['1|2', '2|1', 'croissants|decroissants', 'decroissants|croissants']);
function periodesDe(s, q) {
  const per = s.periode || {};
  if (s.type !== 'temporaire') return [[dateValide(per.date_effet) && per.effet === 'date' ? per.date_effet : '0000-01-01', '9999-12-31']];
  if (dateValide(q.debut) && dateValide(q.fin)) return [[q.debut, q.fin]];
  if (per.mode === 'jours') return (per.dates || []).filter(dateValide).map(d => [d, d]);
  const fin = s.exploitation?.report?.actif && dateValide(s.exploitation.report.jusqu_au) ? s.exploitation.report.jusqu_au : per.fin;
  return dateValide(per.debut) && dateValide(fin) ? [[per.debut, fin]] : [['0000-01-01', '9999-12-31']];
}
// Morceaux comparables d'un arrêté : { route, pr:[a,b]|null, sens, periodes, type, valeur, texte }.
function morceauxEtat(s) {
  const ex = s.exploitation || {};
  const section = intervallePR(ex.pr_de, ex.pr_a);
  return (ex.sequences || []).flatMap(q => (q.mesures || []).map(m => ({
    route: normaliserRoute(q.route || ex.routes?.[0]?.route), pr: intervallePR(m.pr_de, m.pr_a) || section,
    sens: q.sens || ex.sens || 'deux', periodes: periodesDe(s, q), type: m.type, valeur: m.valeur,
  }))).filter(x => x.route);
}
const PRlisible = n => `${Math.floor(n / 100000)}+${String(n % 100000).padStart(3, '0')}`;
export function recoupementsReseau(s, autres) {
  const miens = morceauxEtat(s), num = cleNum(s.numero);
  const numeros = [], recoupements = [];
  for (const [k, o] of autres.entries()) {
    const t = o.saisie || o;
    const nom = String(t.numero || '').trim() ? `l’arrêté n° ${String(t.numero).trim()}` : `le projet chargé n° ${k + 1}`;
    if (num && cleNum(t.numero) === num) { numeros.push({ k, nom }); continue; }
    const lieux = new Set(), valeurs = new Set();
    for (const a of miens) for (const b of morceauxEtat(t)) {
      if (a.route !== b.route || SENS_OPPOSES.has(`${a.sens}|${b.sens}`)) continue;
      const pr = a.pr && b.pr ? [Math.max(a.pr[0], b.pr[0]), Math.min(a.pr[1], b.pr[1])] : (a.pr || b.pr);
      if (pr && pr[0] > pr[1]) continue;
      if (!a.periodes.some(([d, f]) => b.periodes.some(([d2, f2]) => d <= f2 && d2 <= f))) continue;
      lieux.add(`${a.route}${pr ? (pr[0] === pr[1] ? `, PR ${PRlisible(pr[0])}` : `, PR ${PRlisible(pr[0])} → ${PRlisible(pr[1])}`) : ', toute la route'}`);
      const d = MESURES[a.type];
      if (a.type === b.type && d?.valeur === 'nombre' && a.valeur !== '' && b.valeur !== '' && String(a.valeur) !== String(b.valeur))
        valeurs.add(`${d.libelle.toLowerCase()} : ${a.valeur} ici, ${b.valeur} dans l’autre`);
    }
    if (lieux.size) recoupements.push({ k, nom, lieux: [...lieux], valeurs: [...valeurs] });
  }
  return { numeros, recoupements };
}
