// Schémas de principe à joindre aux arrêtés d'un service routier, État ou département (23/12/2026) : le catalogue par
// familles, ce que les dessins prennent à l'acte, ce qui est proposé d'après ses mesures, ce qui le contredit, et l'annexe.
// Pur : ni page, ni réseau. Remplace les sept dessins du 18/12/2026, dont les identifiants sont gardés : un brouillon ou
// un projet enregistré avec eux se rouvre, avec les nouveaux dessins.
//
// DROITS : tous les dessins sont faits ICI, trait par trait, par InfraCarto, d'après l'instruction interministérielle sur
// la signalisation routière (huitième partie) ; aucune planche d'un guide n'est reprise, aucun n° de schéma d'un guide
// n'est porté.
//
// Une entrée : { id, titre, resume, panneaux: [codes], pied?, dessin: (o) => SVG } ; o : { vitesses: ['110', '90'], depassement: 'tous' |
// 'pl' | '', bretelle?: '70', apres?: ['110'] }. Les schémas de rue repris ici lisent { vitesse, depassement } : traduit par svgSchemaRoute.
// Ce module n'importe ni modeles.mjs ni exploitation.mjs, qui dépendent de lui.
import { feuille, t } from './dessin-chantier.mjs';
import { relever } from './releve.mjs';
import { composerAnnexe } from './schemas-communes.mjs';
import { SCHEMAS_SEPAREES_VOIES } from './schemas-separees-voies.mjs';
import { SCHEMAS_SEPAREES_FERMETURES } from './schemas-separees-fermetures.mjs';
import { SCHEMAS_BIDIRECTIONNELLES } from './schemas-bidirectionnelles.mjs';
import { SCHEMAS_RUE } from './schemas-rue.mjs';
import { SCHEMAS_CARREFOURS } from './schemas-carrefours.mjs';

export const FAMILLES_SCHEMAS_ROUTES = [
  { id: 'separees-voies', titre: 'Chaussées séparées : voies fermées', schemas: SCHEMAS_SEPAREES_VOIES },
  { id: 'separees-fermetures', titre: 'Chaussées séparées : bretelles, basculements, chantiers mobiles', schemas: SCHEMAS_SEPAREES_FERMETURES },
  { id: 'bidirectionnelles', titre: 'Routes bidirectionnelles', schemas: SCHEMAS_BIDIRECTIONNELLES },
  // familles faites pour les communes, sauf ce qui ne va qu'à une rue (sens unique, piétons, stationnement)
  { id: 'chaussee', titre: 'Empiètements et circulation alternée', schemas: SCHEMAS_RUE.filter(x => x.id !== 'sens-unique-voie') },
  { id: 'carrefours', titre: 'Route barrée, déviation et giratoires', schemas: SCHEMAS_CARREFOURS },
];
export const SCHEMAS_ROUTES = FAMILLES_SCHEMAS_ROUTES.flatMap(f => f.schemas);
const DE_RUE = new Set([...SCHEMAS_RUE, ...SCHEMAS_CARREFOURS].map(x => x.id));
export const MAX_SCHEMAS_ROUTE = 3;        // pour un ajout
export const MAX_SCHEMAS_LUS = 7;          // dans un acte enregistré : l'ancien plafond, pour ne rien perdre
export const schemaRoute = id => SCHEMAS_ROUTES.find(x => x.id === id) || null;
const dansLOrdre = ids => SCHEMAS_ROUTES.map(x => x.id).filter(id => ids.has(id));

export function svgSchemaRoute(id, o = { vitesses: [], depassement: '' }) {
  const x = schemaRoute(id);
  if (!x) return '';
  // une rue n'a qu'une limite : la dernière, celle du chantier ; 'pl' : poids lourds seulement (B3a)
  const lu = DE_RUE.has(id) ? { vitesse: (o.vitesses || []).at(-1) || '', depassement: o.depassement === 'tous' ? true : o.depassement || false } : o;
  let corps;
  // une limite de l'acte que le dessin ne montre pas au sens du chantier (rue, chantier mobile, quatre limites…) est écrite sous lui
  const vues = new Set(relever(() => { corps = x.dessin(lu); }).filter(n => n.code === 'B14' && !n.sens).map(n => n.valeur));
  const manque = l => [...new Set(l || [])].filter(v => !vues.has(v)).join(', puis '), avant = manque(o.vitesses), apres = manque(o.apres);
  const dit = avant ? `Aussi dans l’arrêté, à poser (B14) : ${avant} km/h${apres ? ` ; après le chantier, ${apres}` : ''}.` : apres ? `Après le chantier, limite de l’arrêté à poser (B14) : ${apres} km/h.` : '';
  return feuille(x.titre, dit ? `<g transform="translate(3.6 0) scale(.98)">${corps}</g>${t(5, 567, dit, { taille: 9, gras: true })}` : corps, x.pied);
}

// Schémas joints d'une saisie : identifiants connus, sans doublon, dans l'ordre enregistré.
export const schemasRouteJoints = ex => [...new Set(Array.isArray(ex?.schemas_joints) ? ex.schemas_joints : [])].filter(schemaRoute).slice(0, MAX_SCHEMAS_LUS);
// Cocher ou décocher : la nouvelle liste (ordre du catalogue), ou null si l'acte en porte déjà trois. Décocher est toujours permis.
export function basculerSchemaRoute(ex, id, coche) {
  const l = schemasRouteJoints(ex).filter(x => x !== id);
  if (!coche) return l;
  return l.length >= MAX_SCHEMAS_ROUTE || !schemaRoute(id) ? null : dansLOrdre(new Set([...l, id]));
}

// --- Lecture des mesures ------------------------------------------------------------------------------------------------
const plat = x => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const nomRoute = x => plat(x).replace(/\s/g, '');
const AUTOROUTE = /^a ?\d/, DEPARTEMENTALE = /^(rd|d|rm|m|rt|t) ?\d/;
const mesuresDe = q => (Array.isArray(q?.mesures) ? q.mesures : []);
const texteDe = m => plat(`${m.valeur ?? ''} ; ${m.precision ?? ''}`);
const SEPARATEURS = /[,;:(]| avec | sauf | tandis /;
// ce qui reste ouvert, ou l'endroit où l'on envoie les véhicules, n'est pas ce qui est fermé
const RESTE_OUVERT = /circul|maintenu|maintien|ouvert|rest(e|ant)|deport|report|rabat|rabatt|conserv|disponible|libre|vers la /;
const MOBILE = /chantiers? mobiles?|mobile|a l'avancement/, FLECHES = /fleches? lumineuses?|\bflr\b/;
const TROIS_VOIES = /\b(trois|3) voies\b|\b2 ?x ?3\b|voies? (mediane|centrale)/, DEUX_VOIES = /\b2 ?x ?2\b|\b(deux|2) voies par sens|\b(a|de) (deux|2) voies\b(?! (de )?(droite|gauche))/;
const DOUBLE_SENS = /bidirectionnel|double sens|sans terre-plein/;
const RIEN = Object.freeze({ droite: false, gauche: false, mediane: false, deuxDroites: false, deuxGauches: false, bau: false });

// Voies fermées par une mesure « neutralisation » (valeur choisie dans la liste, précision libre)
function voiesFermees(m) {
  const f = { ...RIEN };
  for (const c of [plat(m.valeur) || 'voie de droite', ...plat(m.precision).split(SEPARATEURS).filter(x => !RESTE_OUVERT.test(x))]) {
    if (/\b(deux|2) voies (de )?droite/.test(c)) f.deuxDroites = true;
    else if (/\b(deux|2) voies (de )?gauche/.test(c)) f.deuxGauches = true;
    else {
      f.droite ||= /voies? (de )?(droite|lente)/.test(c);
      f.gauche ||= /voies? (de )?(gauche|rapide)/.test(c);
    }
    f.mediane ||= /voies? (mediane|centrale)|(et|,) mediane/.test(c);
    f.bau ||= /bande d'arret d'urgence|\bbau\b/.test(c);
  }
  if (f.droite && f.mediane && !f.gauche) f.deuxDroites = true;
  if (f.gauche && f.mediane && !f.droite) f.deuxGauches = true;
  if (f.deuxDroites) f.droite = f.mediane = false;
  if (f.deuxGauches) f.gauche = f.mediane = false;
  return f;
}
const reunir = l => {
  const f = { ...RIEN };
  for (const x of l) for (const k of Object.keys(RIEN)) f[k] ||= x[k];
  // « voie de droite » et « voie médiane » dans deux mesures de la même séquence : deux voies fermées
  if (f.mediane && f.droite && !f.gauche) Object.assign(f, { deuxDroites: true, droite: false, mediane: false });
  if (f.mediane && f.gauche && !f.droite) Object.assign(f, { deuxGauches: true, gauche: false, mediane: false });
  return f;
};
const uneVoie = f => f.droite || f.gauche || f.mediane || f.deuxDroites || f.deuxGauches;
// Deux mesures sur des sections qui ne se recouvrent pas ; faux si un PR manque
const pr = x => { const m = /^\s*(\d{1,3})\s?[+-]\s?(\d{1,4})\s*$/.exec(String(x ?? '')); return m ? Number(m[1]) * 1e5 + Number(m[2]) : NaN; };
const separees = (a, b) => { const [p, q] = [a, b].map(m => [pr(m.pr_de), pr(m.pr_a)]); return Math.max(...p) <= Math.min(...q) || Math.max(...q) <= Math.min(...p); };
// Bretelle : si la précision commence par « bretelle », l'acte n'écrit qu'elle (js/exploitation.mjs)
function bretelles(m) {
  const p = plat(m.precision), t = /^(la )?bretelle\b/.test(p) ? p : plat(m.valeur) || 'de sortie';
  return { sortie: /sortie/.test(t), acces: /acces|entree|insertion/.test(t) };
}
// Alternat : les façons de le régler que l'acte nomme ; 'voies' : neutralisation alternée d'une chaussée séparée
function alternats(m) {
  const v = plat(m.valeur) || 'de la voie', p = plat(m.precision), s = new Set();
  if (/^de la voie/.test(v)) s.add('voies');
  if (/feux/.test(v) || /\bfeux\b|kr ?11/.test(p)) s.add('feux');
  if (/k ?10|manuel/.test(v) || /k ?10|manuel|piquets/.test(p)) s.add('piquets');
  if (/\bb ?15\b|\bc ?18\b|panneaux? de priorite|sens prioritaire|priorite de passage|^(alternat )?par panneaux/.test(p)) s.add('panneaux');
  if (s.size > 1) s.delete('voies');
  return s;
}
const partiel = m => /partiel|d'une (seule )?voie|de la voie (de )?(gauche|droite|rapide|lente)/.test(plat(m.precision));
// Une déviation est-elle prévue ? Texte, tracé sur la carte, itinéraire de substitution
const avecDeviation = ex => !!String(ex?.deviation || '').trim() || !!ex?.deviation_carte?.voies?.length
  || (ex?.sequences || []).some(q => mesuresDe(q).some(m => m.type === 'substitution' || String(m.deviation || '').trim()));

// --- Propositions ---------------------------------------------------------------------------------------------------------
// Par séquence : ce que les mesures montrent (proposés), et ce qui irait si la route est autrement faite que supposé (variantes).
function lireSequence(q, ex) {
  const P = new Set(), V = new Set(), propose = (...l) => l.forEach(x => P.add(x)), variante = (...l) => l.forEach(x => V.add(x));
  const M = mesuresDe(q), de = t => M.filter(m => m.type === t), route = plat(q?.route), convoi = ex?.cadre === 'convoi';
  const A = AUTOROUTE.test(route), D = DEPARTEMENTALE.test(route);
  const textes = plat([q?.titre, ...M.map(m => `${m.valeur ?? ''} ; ${m.precision ?? ''}`)].join(' ; ')), mobile = MOBILE.test(textes);
  const bascule = de('basculement').length > 0, altern = de('alternat'), f = reunir(de('neutralisation').map(voiesFermees));
  const trois = TROIS_VOIES.test(textes), deux = DEUX_VOIES.test(textes), bidi = !A && !bascule && DOUBLE_SENS.test(textes);

  // voies fermées ; avec un basculement ou un alternat, elles en font partie : variantes seulement
  const voie = bascule || altern.length ? variante : propose;
  if (bidi && (f.droite || f.mediane) && (trois || /\b(quatre|4) voies\b/.test(textes))) {
    if (!trois || /\b(quatre|4) voies\b/.test(textes)) voie('quatre-voies-laterale');
    else if (f.mediane) voie('trois-voies-centrale');
    else { voie('trois-voies-laterale'); variante('trois-voies-laterale-seule'); }
  } else if (mobile && uneVoie(f)) {
    if (D) { voie('mobile-voie-bidirectionnelle'); variante('mobile-voie'); }
    else if (f.droite && !f.gauche) { voie('mobile-voie'); variante('neutralisation-droite', 'neutralisation-fleches'); }
    else variante('mobile-voie', ...(f.gauche ? ['neutralisation-gauche'] : []));       // le dessin est fait pour la voie de droite
  } else {
    const fleches = FLECHES.test(textes), ouverts = textes.split(SEPARATEURS).some(c => /entree|sortie|bretelle|echangeur/.test(c) && /maintenu|maintien|ouvert|conserv/.test(c));
    if (f.deuxDroites) voie('trois-voies-deux-droites');
    if (f.deuxGauches) voie('trois-voies-deux-gauches');
    if (f.mediane) variante(...(A || !D ? ['trois-voies-deux-droites', 'trois-voies-deux-gauches'] : ['trois-voies-centrale']));
    if (f.droite) {
      if (trois) voie('trois-voies-droite');
      else {
        voie(fleches ? 'neutralisation-fleches' : ouverts ? 'droite-echangeur' : 'neutralisation-droite');
        variante('neutralisation-droite', ...(deux ? [] : ['trois-voies-droite']), ...(D ? ['trois-voies-laterale', 'quatre-voies-laterale'] : []));
        if (/echangeur/.test(textes)) variante('droite-echangeur');
      }
    }
    if (f.gauche) { voie(trois ? 'trois-voies-gauche' : 'neutralisation-gauche'); if (!trois && !deux) variante('trois-voies-gauche'); }
  }
  // bande d'arrêt d'urgence : son schéma laisse toutes les voies ouvertes ; à côté d'une voie fermée au même endroit, variante seulement
  const lues = de('neutralisation').map(m => [m, voiesFermees(m)]), bandes = lues.filter(([, x]) => x.bau), voies = lues.filter(([, x]) => uneVoie(x));
  if (f.bau) (bandes.some(([m, x]) => !uneVoie(x) && voies.every(([v]) => separees(m, v))) ? voie : variante)(mobile ? 'mobile-bau' : 'neutralisation-bau');

  for (const m of altern) for (const s of alternats(m)) {
    if (s === 'voies') { propose('neutralisation-droite', 'neutralisation-gauche'); if (!deux) variante('trois-voies-droite', 'trois-voies-gauche'); }
    else propose(`alternat-${s}`);
    if (s === 'feux') (/carrefour|intersection/.test(textes) ? propose : variante)('alternat-carrefour');
  }
  for (const m of de('basculement')) { propose(partiel(m) ? 'basculement-partiel' : 'basculement'); if (!partiel(m)) variante('basculement-partiel'); }
  for (const m of de('bretelle')) {
    const b = bretelles(m), dire = convoi ? variante : propose;         // passage d'un convoi : une coupure brève, pas un chantier
    if (b.sortie) dire('bretelle-sortie');
    if (b.acces) dire('bretelle-acces');
    if (!b.sortie && !b.acces) variante('bretelle-sortie', 'bretelle-acces');
  }
  if (de('coupure').length || de('sortie').length) {
    const barree = /riverain|desserte/.test(textes) ? 'rue-barree-riverains' : 'rue-barree-deviation';
    (convoi ? variante : propose)(D && !de('sortie').length ? barree : 'coupure-sortie');
    if (!A) variante(D ? 'coupure-sortie' : barree);
  }
  // largeurs réduites, voies déportées : aucune voie supprimée
  if ((de('largeur').length || de('devoiement').length) && !altern.length) {
    if (uneVoie(f) || bascule) { if (de('devoiement').length) variante('devoiement'); }
    else if (D) { propose('empietement-leger', 'empietement-fort'); variante('devoiement'); }
    else { propose('devoiement'); if (!A) variante('empietement-leger', 'empietement-fort'); }
  }
  // tonnage : une route interdite aux poids lourds et leur itinéraire ; pas une seule voie qui leur est fermée
  if (de('tonnage').some(m => !/voies? (de )?(gauche|droite|mediane|rapide|lente)/.test(plat(m.precision)))) (avecDeviation(ex) && !A ? propose : variante)('deviation-poids-lourds');
  // accotement, hors autoroute, si rien ne ferme ni ne déplace une voie
  if (!A && !M.some(m => ['neutralisation', 'alternat', 'coupure', 'sortie', 'bretelle', 'basculement', 'largeur', 'devoiement'].includes(m.type)) && /accotement/.test(`${textes} ; ${plat(ex?.objet)}`))
    (D ? propose : variante)(mobile || MOBILE.test(plat(ex?.objet)) ? 'mobile-accotement' : 'accotement');
  for (const id of P) V.delete(id);
  return { proposes: P, variantes: V };
}
const lireActe = ex => (ex?.sequences || []).map(q => ({ q, ...lireSequence(q, ex) }));
// Identifiants dans l'ordre du catalogue. Proposés seulement : rien n'est coché d'office.
export function propositionsRoute(ex) {
  const l = lireActe(ex), proposes = new Set(l.flatMap(x => [...x.proposes]));
  return { proposes: dansLOrdre(proposes), variantes: dansLOrdre(new Set(l.flatMap(x => [...x.variantes]).filter(id => !proposes.has(id)))) };
}
export const schemasRouteProposes = ex => propositionsRoute(ex).proposes;

// --- Ce que le dessin prend à l'acte ----------------------------------------------------------------------------------------
// Limites écrites par la séquence, dans leur ordre, jusqu'à la plus basse : celle du chantier (une limite relevée ensuite
// concerne l'aval : elle n'a pas de panneau sur le dessin, svgSchemaRoute l'écrit dessous). tout : la liste entière, pour un
// basculement, où la limite remonte entre les deux passages (70 au passage, 80 ensuite). Une limite dont la précision commence par « sur la bretelle » n'est pas celle de la route.
const SUR_BRETELLE = /^(?:(?:sur|dans|pour) )?(?:(?:la|les) |l'|une )?(?:bretelles?|voies? d'(?:insertion|acces|entree))\b/;
const limitesDe = (q, bretelle) => mesuresDe(q).filter(m => m.type === 'vitesse' && String(m.valeur ?? '').trim() !== '' && SUR_BRETELLE.test(plat(m.precision)) === bretelle).map(m => Number(m.valeur)).filter(v => Number.isInteger(v) && v > 0);
function vitessesDe(q, tout = false) {
  const l = limitesDe(q, false);
  return (tout ? l : l.slice(0, l.indexOf(Math.min(...l)) + 1)).map(String);
}
const depassementDe = q => (mesuresDe(q).some(m => m.type === 'depassement_tous') ? 'tous' : mesuresDe(q).some(m => m.type === 'depassement') ? 'pl' : '');
const sensDe = q => (!q?.sens || q.sens === 'deux' ? 'deux' : { 'pr-croissants': 'croissants', 'pr-decroissants': 'decroissants' }[q.sens] || q.sens);
const memeSens = (a, b) => sensDe(a) === 'deux' || sensDe(b) === 'deux' || sensDe(a) === sensDe(b);
const memeRoute = (a, b) => !nomRoute(a?.route) || !nomRoute(b?.route) || nomRoute(a.route) === nomRoute(b.route);
/**
 * { vitesses, depassement } pour un schéma : la séquence qui le fait proposer (ou signaler comme variante) et qui fixe une
 * vitesse ; à défaut la première séquence de la même route qui en fixe une, dans le même sens d'abord. Un schéma choisi à la
 * main prend la première séquence qui en a une. L'interdiction de dépasser vient de la même séquence, sinon du même sens.
 * bretelle : limite propre à la bretelle d'entrée, seulement pour le schéma qui la dessine et si l'acte la fixe.
 * apres : limites que la même séquence relève après le chantier, s'il y en a.
 */
export function optionsSchemaRoute(id, ex) {
  const l = lireActe(ex), sources = [...l.filter(x => x.proposes.has(id)), ...l.filter(x => x.variantes.has(id))].map(x => x.q), S = l.map(x => x.q);
  const s = sources.find(q => vitessesDe(q).length) || sources[0];
  const proches = s ? S.filter(q => q !== s && memeRoute(q, s) && memeSens(q, s)) : S;
  const suite = [...(s ? [s] : []), ...proches];
  const v = [...suite, ...(s ? S.filter(q => memeRoute(q, s)) : [])].find(q => vitessesDe(q).length);
  const d = [...(s ? [s] : []), ...(v ? [v] : []), ...proches].find(depassementDe);
  const b = id === 'droite-echangeur' ? suite.flatMap(q => limitesDe(q, true)).at(0) : undefined;
  const vitesses = v ? vitessesDe(v, id === 'basculement' || id === 'basculement-partiel') : [], apres = v ? vitessesDe(v, true).slice(vitesses.length).filter(x => !vitesses.includes(x)) : [];
  return { vitesses, depassement: d ? depassementDe(d) : '', ...(b ? { bretelle: String(b) } : {}), ...(apres.length ? { apres } : {}) };
}

// --- Limites à fixer, que l'agent doit voir avant de finir (js/controles.mjs) : jamais bloquant ----------------------------------
// Rangs des séquences qui basculent la circulation sans limite de 70 km/h au plus : le plafond au point de passage (IISR, 8e partie,
// art. 126 A). Une limite écrite en toutes lettres, ou par une autre séquence de la même route et du même sens, suffit.
const auPlus70 = q => limitesDe(q, false).some(v => v <= 70) || mesuresDe(q).some(m => ['libre', 'basculement'].includes(m.type) && [...texteDe(m).matchAll(/(\d{2,3}) ?km/g)].some(x => Number(x[1]) <= 70));
export function basculementsSansLimite(ex) {
  const S = ex?.sequences || [];
  return S.flatMap((q, i) => (mesuresDe(q).some(m => m.type === 'basculement') && !S.some(x => (x === q || (memeRoute(x, q) && memeSens(x, q))) && auPlus70(x)) ? [i] : []));
}
// Le schéma joint montre « … » sur la bretelle d'entrée : l'acte limite la vitesse de la route, pas celle de la bretelle
export function limiteBretelleAFixer(ex) {
  if (!schemasRouteJoints(ex).includes('droite-echangeur')) return false;
  const o = optionsSchemaRoute('droite-echangeur', ex);
  return o.vitesses.length > 0 && !o.bretelle;
}

// --- Schéma joint qui contredit l'acte ------------------------------------------------------------------------------------------
const VOIES_DU_SCHEMA = {
  'neutralisation-droite': 'droite', 'trois-voies-droite': 'droite', 'neutralisation-fleches': 'droite', 'droite-echangeur': 'droite', 'mobile-voie': 'droite', 'trois-voies-laterale': 'droite', 'trois-voies-laterale-seule': 'droite', 'quatre-voies-laterale': 'droite',
  'neutralisation-gauche': 'gauche', 'trois-voies-gauche': 'gauche', 'trois-voies-deux-droites': 'deuxDroites', 'trois-voies-deux-gauches': 'deuxGauches',
  'trois-voies-centrale': 'mediane', 'neutralisation-bau': 'bau', 'mobile-bau': 'bau',
};
const NOMS_VOIES = { droite: 'la voie de droite', mediane: 'la voie médiane', gauche: 'la voie de gauche', deuxDroites: 'les deux voies de droite', deuxGauches: 'les deux voies de gauche', bau: 'la bande d’arrêt d’urgence' };
const REGLES_ALTERNAT = { 'alternat-feux': 'feux', 'alternat-carrefour': 'feux', 'alternat-piquets': 'piquets', 'alternat-panneaux': 'panneaux' };
const NOMS_REGLES = { feux: 'par feux', piquets: 'par piquets', panneaux: 'par panneaux de priorité' };
const enumerer = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0] || '');
/**
 * Ce que l'acte prévoit d'autre, en fin de phrase (« ferme la voie de gauche »), ou '' si le schéma convient ou si rien ne permet
 * d'en juger : une mesure en texte libre qui parle de la chaussée suffit à s'abstenir. Jamais bloquant.
 */
export function schemaRouteInadapte(id, ex) {
  const { proposes, variantes } = propositionsRoute(ex), M = (ex?.sequences || []).flatMap(mesuresDe), de = t => M.filter(m => m.type === t);
  if (!schemaRoute(id) || !M.length || proposes.includes(id) || variantes.includes(id)) return '';
  if (de('libre').some(m => /voie|chauss|bretelle|altern|bascul|accotement|coup|ferm|interdi/.test(texteDe(m)))) return '';
  const cote = VOIES_DU_SCHEMA[id], regle = REGLES_ALTERNAT[id], coupe = de('coupure').length || de('sortie').length;
  if (cote) {
    // une voie se ferme en amont d'un basculement ou d'une coupure sans que l'acte le détaille toujours
    if (de('basculement').length || coupe) return '';
    const f = reunir(de('neutralisation').map(voiesFermees)), l = Object.keys(NOMS_VOIES).filter(k => f[k]);
    if (l.length) return f[cote] ? '' : `ferme ${enumerer(l.map(k => NOMS_VOIES[k]))}`;
    return de('alternat').some(m => !alternats(m).has('voies')) ? 'prévoit une circulation alternée' : '';
  }
  if (regle) {
    const l = new Set(de('alternat').flatMap(m => [...alternats(m)]));
    if (l.has(regle)) return '';
    if (l.has('voies')) return 'ferme tour à tour la voie de gauche et la voie de droite';
    return l.size ? `prévoit une circulation alternée ${enumerer([...l].map(k => NOMS_REGLES[k]))}` : 'ne prévoit pas de circulation alternée';
  }
  if (id === 'bretelle-sortie' || id === 'bretelle-acces') {
    if (coupe || de('basculement').length) return '';
    const b = de('bretelle').map(bretelles);
    return b.length ? `ferme une bretelle ${id === 'bretelle-sortie' ? 'd’accès' : 'de sortie'}` : 'ne ferme aucune bretelle';
  }
  if (id === 'basculement' || id === 'basculement-partiel') return de('basculement').length ? 'prévoit un basculement partiel' : 'ne prévoit pas de basculement';
  if (['coupure-sortie', 'rue-barree-deviation', 'rue-barree-riverains'].includes(id)) return coupe ? '' : 'ne coupe pas la circulation';
  if (id === 'deviation-poids-lourds') return ['tonnage', 'gabarit', 'gabarit_largeur', 'tmd'].some(t => de(t).length) ? '' : 'ne prévoit pas d’interdiction aux poids lourds';
  return '';
}

// --- Annexe ------------------------------------------------------------------------------------------------------------------------
export const legendeSchemasRoute = (n = 2) => `${n > 1 ? 'Schémas de principe dessinés' : 'Schéma de principe dessiné'} par InfraCarto d’après l’instruction interministérielle sur la signalisation routière (huitième partie), sans échelle ; distances, nombre de voies, gamme des panneaux et répétition à gauche à adapter au site par le service.`;
/** ids : schémas joints ; options : { id: { vitesses, depassement } } ; cites : schémas d'un guide cités par l'acte. null sans schéma joint. */
export const annexeSchemasRoute = (ids, options = {}, cites = '') => composerAnnexe(schemasRouteJoints({ schemas_joints: ids }).map(schemaRoute), id => svgSchemaRoute(id, options?.[id]),
  n => `${legendeSchemasRoute(n)}${cites ? ` Schémas cités à l’article « Signalisation » (${cites}) : joints par le service.` : ''}`);

// Schémas d'un guide PROPOSÉS par type de mesure, quand le service en fournira un avec l'accord de son éditeur. Crochet
// seulement : table vide, aucune image ni texte d'un guide ici. Forme attendue :
//   coupure: [{ id: 'guide-…', titre: '…', fichier: 'donnees/schemas-guide/….png' }]
export const SCHEMAS_GUIDE_PAR_MESURE = Object.freeze({});
export function schemasGuidePour(ex) {
  const vus = new Set(), out = [];
  for (const q of ex?.sequences || []) for (const m of mesuresDe(q)) for (const x of SCHEMAS_GUIDE_PAR_MESURE[m.type] || [])
    if (!vus.has(x.id)) { vus.add(x.id); out.push(x); }
  return out;
}
