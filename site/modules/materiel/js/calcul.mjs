// Matériel de balisage : schéma + réglages → liste à charger (24/12/2026). Pur : ni page, ni réseau.
//
//   calculer(id, reglages) → { id, titre, reglages, lignes, aussi, alertes, bases, dessine }
//     bases    longueurs prises dans un texte ou un usage, pour « D'où viennent ces chiffres ? » : { nom, statut, source } ;
//     dessine  ce que le schéma montre le long du chantier quand la liste compte autre chose ; '' sinon
//   une ligne : { cle, groupe, code, valeur, libelle, quantite, plus, unite, detail, detailPlus, statut, source }
//     quantite  ce qu'il faut ; plus : ce qui s'y ajoute « selon le besoin » (les panneaux étoilés du dessin) ;
//     detail    comment on l'obtient, en une phrase courte ; statut : clé de STATUTS (valeurs.mjs).
//
// Les panneaux, barrières, feux et véhicules sont comptés par le dessin lui-même (releve.mjs), complété par plans.mjs là où le
// dessin résume. Les cônes et balises du dessin sont des symboles : ils se calculent. Tout s'arrondit par excès.
import { relever } from '../../publication-arretes/js/releve.mjs';
import { SCHEMAS, PLANS } from './plans.mjs';
import { CODES, libelle, ORDRE_GROUPES } from './libelles.mjs';
import { VALEURS as V, PALIERS, GAMMES, GAMME_DU_MILIEU, HAUTEUR_CONE, LEST_HAUT } from './valeurs.mjs';

// 0,1 + 0,2 : une division qui tombe juste ne doit pas compter un élément de plus à cause des décimales de l'ordinateur
export const excès = x => Math.ceil(Math.round(x * 1e6) / 1e6);
export const fr = x => String(Math.round(x * 100) / 100).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const m = x => `${fr(x)}\u00a0m`, taille = x => `${Number.isInteger(x) ? x : x.toFixed(2).replace('.', ',')}\u00a0m`;      // « 1,5 m » de chantier, « 1,50 m » de barrière
const borner = (x, min, max, defaut) => { const n = Number(x); return x === '' || x === null || x === undefined || !Number.isFinite(n) ? defaut : Math.min(max, Math.max(min, n)); };
export const LONGUEUR_MAX = 100000;
const de = ({ statut, source }) => ({ statut, source });            // d'une valeur, ce qui va sur la ligne

// --- Réglages -----------------------------------------------------------------------------------------------------------------
export const vitessesDe = texte => String(texte ?? '').split(',').filter(x => /^\d{2,3}$/.test(x));
// Vitesse de la route avant les travaux : le type de route la donne, sauf si la limite du chantier dit autre chose
export function palierDe(milieu, vitesses) {
  const haute = Math.max(0, ...vitessesDe(vitesses).map(Number));
  const avant = milieu === 'separees' ? (haute && haute <= 70 ? 90 : 130) : milieu === 'route' ? 80 : haute >= 70 ? 80 : 50;
  return PALIERS.find(p => avant >= p.min);
}
function biseauPropose(id, r) {
  const p = PLANS[id], milieu = SCHEMAS.get(id).milieu;
  if (p.biseau) return { ...V[p.biseau] };
  if (milieu === 'separees') return V.biseauSeparees;
  return milieu === 'route' ? { ...V.penteBiseau, valeur: excès(r.largeur * V.penteBiseau.valeur), dit: `${fr(V.penteBiseau.valeur)} fois la largeur fermée` } : V.biseauVille;
}
// Réglages complets à partir de ceux de l'adresse ou de la page. Un réglage absent ou illisible prend la valeur proposée.
export function reglagesDe(id, x = {}) {
  const p = PLANS[id], { milieu } = SCHEMAS.get(id), entier = (v, min, max, d) => Math.round(borner(v, min, max, d));
  const r = {
    longueur: p.longueur === undefined ? 0 : borner(x.longueur, 0, LONGUEUR_MAX, p.longueur),
    vitesses: x.vitesses === undefined || x.vitesses === null ? p.vitesses[0] : vitessesDe(x.vitesses).join(','),
    depassement: ['tous', 'pl', 'non'].includes(x.depassement) ? x.depassement : '',
    nuit: x.nuit === true || x.nuit === '1',
    largeur: p.largeur === undefined ? 0 : borner(x.largeur, 0.5, 30, p.largeur),
    sens: p.sens ? entier(x.sens, 1, 2, p.sens) : 0, tournants: p.tournants === undefined ? 0 : entier(x.tournants, 0, 50, p.tournants),
    rues: p.rues ? entier(x.rues, p.rues.min || 0, 30, p.rues.defaut) : 0,
    long: p.long ? (p.long.includes(x.long) ? x.long : p.long[0]) : '',
    gamme: Object.hasOwn(GAMMES, x.gamme) ? x.gamme : GAMME_DU_MILIEU[milieu],
    reserve: entier(x.reserve, 0, 500, 0),
    blocs: entier(x.blocs, 0, 20, V.blocs.valeur), blocsPied: entier(x.blocsPied, 0, 20, V.blocsPied.valeur), poidsBloc: borner(x.poidsBloc, 1, 100, V.poidsBloc.valeur),
  };
  const palier = palierDe(milieu, r.vitesses), places = id === 'stationnement-interdit';
  const propose = places ? { ...V.place, route: 'un cône par place de stationnement' } : palier;
  r.espacement = borner(x.espacement, 1, 50, propose.valeur);
  r.espacementBiseau = borner(x.espacementBiseau, 1, 50, r.espacement);
  const b = biseauPropose(id, r);
  r.biseau = borner(x.biseau, 0, 1000, b.valeur);
  r.proposes = { espacement: propose, biseau: b };
  return r;
}

// --- Relevé du dessin, puis compléments ---------------------------------------------------------------------------------------
const DE_RUE = new Set(['rue', 'pietons', 'carrefours']);
export function optionsDessin(id, r) {
  const v = vitessesDe(r.vitesses), dep = { tous: 'tous', pl: 'pl', non: '' }[r.depassement];
  if (DE_RUE.has(SCHEMAS.get(id).famille)) return { vitesse: v.at(-1) || '', ...(dep === undefined ? {} : { depassement: dep === 'tous' ? true : dep || false }) };
  return { vitesses: v, ...(dep === undefined ? {} : { depassement: dep }) };
}
let copies = 0;
function notesDe(id, r) {
  const p = PLANS[id];
  let rang = 0;
  // chaque K8 du dessin prend sa largeur : celle de plans.mjs s'il en a une à lui, sinon la largeur fermée
  const dessin = relever(() => SCHEMAS.get(id).dessin(optionsDessin(id, r))).map(n => (n.code === 'K8' ? { ...n, large: p.travers?.K8?.[rang++] ?? r.largeur } : n));
  // copier : mêmes panneaux ailleurs ; les couples posés sur un même mât restent couplés, sur un autre mât
  const copier = (notes, dit, mentions = {}) => { const s = `c${++copies}-`; return notes.map(n => ({ ...n, ...mentions, dit, ...(n.mat ? { mat: s + n.mat } : {}) })); };
  const ajouts = (p.complements || []).flatMap(f => f(dessin, { r, copier }));
  // rues qui débouchent sur le chantier : l'usager y est prévenu (IISR, art. 130 D) ; dans un alternat, chacune a son feu ou son agent
  if (p.rues && !p.rues.min) {
    const a = c => dessin.some(n => n.code === c), dit = 'à l’entrée des rues qui débouchent';
    for (let i = 0; i < r.rues; i++) ajouts.push({ code: 'AK5', dit }, ...(a('KR11') ? [{ code: 'AK17', dit }, { code: 'KR11', dit }] : a('K10') ? [{ code: 'KC1', valeur: 'CIRCULATION ALTERNÉE', dit }, { code: 'K10', dit }] : []));
  }
  // rappels tous les 2 km environ : la limite du chantier, l'interdiction de dépasser, le double sens ; autant de fois que de sens concernés
  const rappels = Math.max(0, excès(r.longueur / V.rappel.valeur) - 1), limite = vitessesDe(r.vitesses).at(-1);
  if (rappels) {
    const sens = Math.max(1, dessin.filter(n => n.code === 'B31').length), dit = `en rappel, tous les ${fr(V.rappel.valeur / 1000)} km`;
    // l'interdiction rappelée est celle qui vaut au droit du chantier : la dernière rencontrée, dans chaque sens
    const b14 = dessin.find(n => n.code === 'B14' && n.valeur === limite), b3 = dessin.filter(n => n.code === 'B3' || n.code === 'B3a'), derniere = i => (i % sens ? b3.filter(n => n.sens === 'oppose') : b3.filter(n => !n.sens)).at(-1) || b3.at(-1);
    for (let i = 0; i < rappels * sens; i++) {
      if (b14) ajouts.push({ code: 'B14', valeur: limite, dit });
      if (b3.length) ajouts.push({ code: derniere(i).code, facultatif: derniere(i).facultatif, dit });
      if (p.kd9) ajouts.push({ code: 'KD9', dit });
    }
  }
  return [...dessin.filter(n => !n.symbole), ...ajouts];
}

// --- Lignes ---------------------------------------------------------------------------------------------------------------------
const LIEUX = ['', 'rep', 'oppose', 'autre'], EN_FACE = new Set(['oppose', 'pour l’autre sens', 'de l’autre côté']);
function dire(notes, deuxSens) {
  const parts = new Map();
  for (const n of notes) { const k = n.dit || (n.rep ? 'rep' : n.sens || ''); parts.set(k, (parts.get(k) || 0) + 1); }
  const l = [...parts].sort(([a], [b]) => (LIEUX.indexOf(a) + 5) % 5 - (LIEUX.indexOf(b) + 5) % 5), q0 = parts.get('');
  if (l.length === 2 && q0 === l[1][1] && EN_FACE.has(l[1][0])) return `${fr(q0)} ${l[1][0] === 'de l’autre côté' ? 'de chaque côté' : 'par sens'}`;
  const ou = (k, q) => ({ '': deuxSens ? 'dans le sens du chantier' : parts.has('rep') ? 'à droite' : 'sur le schéma', rep: q > 1 ? 'répétés à gauche' : 'répété à gauche', oppose: 'en face', autre: 'sur les autres accès' }[k] ?? k);
  return l.map(([k, q]) => (notes.find(n => n.dit === k)?.seul ? k : `${fr(q)} ${ou(k, q)}`)).join(', ');
}
const ORDRE = Object.keys(CODES);
export const trier = lignes => lignes.map((l, i) => [l, i]).sort(([a, i], [b, j]) => ORDRE_GROUPES.indexOf(a.groupe) - ORDRE_GROUPES.indexOf(b.groupe) || ORDRE.indexOf(a.code) - ORDRE.indexOf(b.code) || i - j).map(([l]) => l);

// Les schémas montrent des balises K5c ou des séparateurs K16 le long du chantier ; la liste peut compter des cônes à la place
const POSE = { K5a: 'cônes', K5c: 'balises K5c', K16: 'séparateurs K16' };
function dessineAutre(id, r) {
  if (!r.long) return '';
  const c = relever(() => SCHEMAS.get(id).dessin({})).find(n => n.symbole && ['K5c', 'K16'].includes(n.code))?.code;
  return !c || c === r.long ? '' : `Le schéma montre des ${POSE[c]} ; la liste compte des ${POSE[r.long]} à la place.`;
}

export function calculer(id, demandes = {}) {
  const x = SCHEMAS.get(id);
  if (!x) return null;
  const p = PLANS[id], r = reglagesDe(id, demandes), g = GAMMES[r.gamme], notes = notesDe(id, r), lignes = new Map(), alertes = [], aussi = [...(p.aussi || [])], bases = [];
  const base = (nom, v) => { if (v.source && !bases.some(b => b.nom === nom)) bases.push({ nom, ...de(v) }); };
  const ligne = (code, { valeur = '', quantite = 0, plus = 0, detail = '', detailPlus = '', statut = 'schema', source = '', suffixe = '' }) => {
    if (quantite <= 0 && plus <= 0) return;
    if (quantite <= 0) detail = '';
    if (plus <= 0) detailPlus = '';
    const cle = [code, valeur, suffixe].join('|'), deja = lignes.get(cle), joindre = (a, b) => (a && b ? `${a} ; ${b}` : a || b);
    if (deja) return void Object.assign(deja, { quantite: deja.quantite + quantite, plus: deja.plus + plus, detail: joindre(deja.detail, detail), detailPlus: joindre(deja.detailPlus, detailPlus) });
    lignes.set(cle, { cle, groupe: CODES[code].groupe, code, valeur, libelle: libelle(code, valeur) + suffixe, quantite, plus, unite: CODES[code].unite || '', detail, detailPlus, statut, source });
  };

  // Barrières : autant de K2 que le dessin en montre, et une K8 par voie fermée ; une seule K8 par barrage là où tout est fermé
  const poses = notes.map(n => {
    if (n.code === 'K2') return { ...n, valeur: taille(g.k2), n: 1 };
    if (n.code !== 'K8') return n;
    const voies = p.fermer ? 1 : Math.max(1, Math.round(n.large / 3)), long = g.k8.filter(a => a <= (p.fermer ? Math.min(n.large, 3) : n.large / voies) + 0.01).at(-1) || g.k8[0];
    return { ...n, valeur: taille(long), n: voies };
  });
  // Fermeture complète (tranchée ouverte, chantier sans surveillance) : les K2 qui manquent pour barrer toute la largeur, bout à bout
  const bouts = p.fermer ? poses.filter(n => n.code === 'K2' && !n.fin).length : 0, manque = excès(r.largeur / g.k2) - 1;
  if (bouts && manque > 0) poses.push({ code: 'K2', facultatif: true, fermer: true, valeur: taille(g.k2), n: bouts * manque });

  // Panneaux, barrières, feux, véhicules : une ligne par code et par inscription
  const deuxSens = notes.some(n => n.sens || EN_FACE.has(n.dit) || /accès|arriv|entrée/.test(n.dit || '')), par = new Map();
  for (const n of poses) { const v = n.code === 'K10' || n.code === 'KR11' ? '' : n.valeur || '', k = `${n.code}|${v}|${n.porte ? 1 : 0}${n.fermer ? 1 : 0}`; par.has(k) || par.set(k, { code: n.code, v, porte: n.porte, fermer: n.fermer, l: [] }); par.get(k).l.push(n); }
  const somme = l => l.reduce((s, n) => s + (n.n || 1), 0);
  for (const { code, v, porte, fermer, l } of par.values()) {
    const du = l.filter(n => !n.facultatif), au = l.filter(n => n.facultatif), feux = code === 'KR2' ? V.feuxMobile : null;
    const mots = t => {
      if (feux) return t.length ? 'trois feux par AK5, de jour comme de nuit' : '';
      if (code !== 'K2' && code !== 'K8') return t.length ? dire(t, deuxSens) : '';
      if (fermer) return t.length ? `${m(r.largeur)}${bouts > 1 ? ' à chaque bout' : ''}, pour une tranchée ouverte ou un chantier sans surveillance` : '';
      const fin = t.filter(n => n.fin).length, b = t.filter(n => !n.fin), larges = [...new Set(b.map(n => n.large))].map(m).join(' et ');
      const barrages = b.length && (code === 'K8' && !p.fermer ? `1 par voie fermée, sur ${larges} de large${b.length > 1 ? `, à ${b.length} endroits` : ''}` : p.barrageDit ? `1 ${p.barrageDit}` : b.length > 1 ? '1 à chaque bout' : '1 en travers');
      return [barrages, fin && `${fin} pour la fin du chantier`].filter(Boolean).join(', et ');
    };
    const s = feux || (fermer ? V.fermeture : code === 'K8' ? (p.fermer ? V.barrage : V.parVoie) : code === 'K2' ? (l.some(n => !n.fin) ? V.barrage : V.finChantier) : null);
    ligne(code, { valeur: v, suffixe: porte && CODES[code].groupe === 'panneaux' && !CODES[code].plaque ? ', porté par le véhicule' : fermer ? ', pour fermer toute la largeur' : '', quantite: somme(du) * (feux ? feux.valeur : 1), plus: somme(au) * (feux ? feux.valeur : 1), detail: mots(du), detailPlus: mots(au), ...(s ? { statut: s.statut, source: s.source } : {}) });
  }

  // Cônes, balises, séparateurs, marquage : des longueurs
  const statutPas = (biseau) => (biseau && r.espacementBiseau !== r.espacement) || r.espacement !== r.proposes.espacement.valeur ? { statut: 'reglage' } : { statut: r.proposes.espacement.statut, source: r.proposes.espacement.source };
  const lignesCones = p.lignes || [], aBiseau = lignesCones.some(l => l.sur === 'biseau') && r.biseau > 0, vides = p.vides ?? (x.milieu === 'separees' && lignesCones.some(l => l.sur === 'L') && !p.kd9 && id !== 'devoiement' ? 1 : 0), zone = aBiseau ? vides * V.zoneLibre.valeur : 0;
  if (aBiseau && r.biseau === r.proposes.biseau.valeur) base('longueur du biseau', r.proposes.biseau);
  if (zone && r.longueur) base('zone libre après le biseau', V.zoneLibre);
  if (lignesCones.some(l => l.sur === 'entre')) base('distance entre deux biseaux', V.entreBiseaux);
  if (lignesCones.some(l => l.sur === 'fleche')) base('distance de la dernière flèche au chantier', V.flecheAuChantier);
  if (notes.some(n => /^en rappel, tous les \d+ km/.test(n.dit || ''))) base('panneaux en rappel', V.rappel);
  for (const l of lignesCones) {
    const code = l.code === 'long' ? r.long : l.code, fois = l.fois || 1;
    const valeur = code === 'K5a' ? HAUTEUR_CONE : code === 'K16' ? taille(V.separateur.valeur) : '';
    const mettre = (q, detail, s) => ligne(code, { valeur, ...(l.facultatif ? { plus: q, detailPlus: detail } : { quantite: q, detail }), ...s });
    if (l.fixe) { mettre(l.fixe, `${fr(l.fixe)} ${l.dit}`, { statut: 'schema' }); continue; }
    const ou = l.ou ? `, ${l.ou}` : '';                            // quand la ligne se répète : où
    if (l.sur === 'biseau') {
      if (r.biseau) mettre(fois * (excès(r.biseau / r.espacementBiseau) + 1), `1 tous les ${m(r.espacementBiseau)} sur ${m(r.biseau)} de biseau, plus 1${ou}`, statutPas(true));
      continue;
    }
    const longueurs = { L: r.longueur, entre: V.entreBiseaux.valeur, fleche: V.flecheAuChantier.valeur, ouverture: V.ouverture.valeur, passage: V.passage.valeur };
    let d = longueurs[l.sur];
    if (!(d > 0)) continue;
    d += (l.avecBiseaux || 0) * r.biseau;
    if (code === 'marquage') { mettre(fois * excès(d + zone), `${m(d + zone)} : ${l.dit}`, { statut: 'schema' }); continue; }
    if (code === 'garde') { mettre(fois * excès(d / V.barrierePietons.valeur) + (l.plus || 0), `1 tous les ${m(V.barrierePietons.valeur)} sur ${m(d)}, ${l.dit}`, de(V.barrierePietons)); continue; }
    const libre = l.sur === 'L' && zone ? zone : 0, sur = `${m(d + libre)}${l.dit ? ` ${l.dit}` : ''}${libre ? `, dont ${m(libre)} de zone libre ${vides > 1 ? 'aux deux bouts' : 'avant'}` : ''}`;
    if (code === 'K16') { mettre(fois * excès((d + libre) / V.separateur.valeur), `bout à bout sur ${sur}${ou}`, de(V.separateur)); continue; }
    // le dernier cône d'un biseau ouvre la ligne qui suit : sans biseau, il en faut un de plus pour commencer
    const premier = l.plus || l.suite ? 0 : aBiseau && !['ouverture', 'passage'].includes(l.sur) ? 0 : 1;
    mettre(fois * (excès((d + libre) / r.espacement) + premier) + (l.plus || 0), `1 tous les ${m(r.espacement)} sur ${sur}${premier ? ', plus 1' : ''}${ou}`, statutPas(false));
  }
  if (r.reserve) ligne('K5a', { valeur: HAUTEUR_CONE, quantite: r.reserve, detail: `${r.reserve} en plus, à votre demande`, statut: 'reglage' });

  // Feux et agents
  const compter = (code, f) => poses.filter(n => n.code === code && !n.porte && !!n.facultatif === f).length;
  if (compter('K10', false) + compter('K10', true)) {
    ligne('agent', { quantite: compter('K10', false), plus: compter('K10', true), detail: '1 par piquet K10', detailPlus: '1 par piquet K10', ...de(V.agents) });
    ligne('radio', { plus: compter('K10', false) + compter('K10', true), detailPlus: '1 par agent, s’ils ne se voient pas', ...de(V.radio) });
    if (r.nuit) alertes.push('La nuit, l’alternat par piquets K10 est à éviter (instruction officielle, art. 127) : préférez les feux.');
  }
  if (compter('KR11', false)) ligne('telecommande', { plus: 1, detailPlus: '1 par jeu de feux, selon le matériel', ...de(V.telecommande) });
  if (r.nuit) {
    const separees = x.milieu === 'separees', f = V.feuxNuit.valeur, au = separees ? 'trois feux par AK5' : 'trois feux par AK5, ou un AK5 de classe 2';
    const [du, plus] = [compter('AK5', false), compter('AK5', true)];
    ligne('KR2', separees ? { quantite: du * f, plus: plus * f, detail: au, detailPlus: au, ...de(V.feuxNuit) } : { plus: (du + plus) * f, detailPlus: au, ...de(V.feuxNuit), source: 'instruction officielle (IISR), art. 129 B' });
    const plats = somme(poses.filter(n => ['K8', 'KD42', 'KD42b'].includes(n.code)));
    ligne('KR2', { plus: plats * V.feuxPlats.valeur, detailPlus: 'deux feux par K8 ou KD42, si vous en mettez', ...de(V.feuxPlats) });
    const biseaux = lignesCones.filter(l => l.sur === 'biseau').reduce((s, l) => s + (l.fois || 1), 0);
    if (separees && aBiseau) ligne('biseauFeux', { quantite: biseaux * V.feuxBiseau.valeur, detail: `${V.feuxBiseau.valeur} par biseau`, ...de(V.feuxBiseau) });
    if (p.kd9) ligne('frontFeux', { quantite: V.feuxFront.valeur, detail: `${V.feuxFront.valeur} au moins`, ...de(V.feuxFront) });
    aussi.unshift(separees ? 'De nuit, tous les panneaux d’approche et de position sont de classe 2, même si le chantier est arrêté (art. 129 et 133).' : 'De nuit, même sous l’éclairage public : le premier panneau AK5 est de classe 2, ou porte trois feux (art. 129).');
  }

  // Supports et lests : un support par panneau, ou par mât si deux panneaux y sont dessinés l'un sous l'autre ; rien pour une plaque
  // ni pour ce qu'un véhicule porte. Le lest se compte en blocs, par panneau et par pied de barrière.
  const mats = new Map();
  poses.forEach((n, i) => {
    const c = CODES[n.code], pose = c.groupe === 'panneaux' ? !c.plaque : c.surPied;
    if (!pose || n.porte) return;
    const k = n.mat ?? `seul-${i}`; mats.has(k) || mats.set(k, []); mats.get(k).push(n);
  });
  // KC1 d'annonce, avant un KD42 ou seul au bord de la route : le grand format (160 × 120 cm) ; les autres font 80 × 60 cm, comme celui
  // qui dit la nature des travaux au début du chantier (« TRAVAUX DE … »)
  const grandKC1 = n => n.code === 'KC1' && n.facultatif && !/PASSEZ|ALTERNÉE|^TRAVAUX DE /.test(n.valeur);
  // les blocs valent pour les panneaux ordinaires, flèches de déviation comprises (1,60 × 0,30 m au plus) ; un grand panneau (160 × 120 cm
  // et plus) prend plus de vent : son lest reste à demander
  const grand = n => n.code === 'KD42' || n.code === 'KD42b' || grandKC1(n), rang = n => (n.facultatif ? 1 : 0);
  const supports = [0, 0], panneaux = [0, 0], pieds = [0, 0], inconnus = [];
  for (const l of mats.values()) {
    supports[l.every(n => n.facultatif) ? 1 : 0]++;
    for (const n of l) { if (grand(n)) inconnus.push(n.code === 'KC1' ? 'KC1 (grand)' : n.code); else panneaux[rang(n)]++; }
  }
  const partages = [...mats.values()].filter(l => l.length > 1).length;
  ligne('support', { quantite: supports[0], plus: supports[1], detail: `1 par panneau${partages ? `, 1 pour deux quand ils sont l’un sous l’autre (${partages})` : ''}`, detailPlus: supports[0] ? '' : '1 par panneau', ...de(V.support) });
  const barrieres = poses.filter(n => n.code === 'K2' || n.code === 'K8'), nb = f => somme(barrieres.filter(n => !!n.facultatif === f));
  ligne('pied', { quantite: nb(false) * V.pieds.valeur, plus: nb(true) * V.pieds.valeur, detail: `${V.pieds.valeur} par barrière`, detailPlus: nb(false) ? '' : `${V.pieds.valeur} par barrière`, ...de(V.pieds) });
  for (const n of barrieres) pieds[rang(n)] += n.n * V.pieds.valeur;
  const total = [0, 0];
  const blocs = (code, par, [a, b], quoi, valeur) => {
    const n = [a * par, b * par], kg = n.map(x => x * r.poidsBloc), dit = (i, q) => `${fr(kg[i])} kg en tout : ${fr(q)} ${quoi[q > 1 ? 1 : 0]}, ${fr(r.poidsBloc)} kg le bloc`;
    kg.forEach((x, i) => { total[i] += x; });
    ligne(code, { valeur: String(par), quantite: n[0], plus: n[1], detail: dit(0, a), detailPlus: dit(1, b), ...(par === valeur.valeur ? de(valeur) : { statut: 'reglage' }) });
    const l = lignes.get(`${code}|${par}|`); if (l) l.kg = kg;
  };
  blocs('blocPanneau', r.blocs, panneaux, ['panneau', 'panneaux'], V.blocs);
  blocs('blocPied', r.blocsPied, pieds, ['pied', 'pieds'], V.blocsPied);
  const dePoids = r.poidsBloc === V.poidsBloc.valeur ? de(V.poidsBloc) : { statut: 'reglage' };
  if (r.long === 'K5c') {
    const q = lignes.get('K5c||')?.quantite || 0, kg = q * r.poidsBloc;
    ligne('socle', { quantite: q, detail: `1 par balise, de ${fr(r.poidsBloc)} kg : ${fr(kg)} kg en tout`, ...dePoids }); total[0] += kg;
  }
  if (total[0] + total[1]) {
    aussi.push(`Par grand vent ou en grande gamme, mettez plus de blocs de lest : un fabricant va jusqu’à ${LEST_HAUT.panneau} kg par panneau et ${LEST_HAUT.barriere} kg par barrière.`);
    base('lest le plus lourd', LEST_HAUT);
  }
  // sans valeur publiée : rien n'est deviné
  const grands = [...new Set(inconnus)];
  if (grands.length) ligne('lestInconnu', { valeur: grands.join(', '), quantite: 1, detail: 'aucune valeur publiée : lest à demander au fournisseur', statut: 'equipe' });
  const compare = `${grands.length ? 'sans les lests à demander ; ' : ''}à comparer à la charge utile du fourgon`;
  if (total[0] + total[1]) ligne('lestTotal', { quantite: total[0], plus: total[1], detail: compare, detailPlus: total[0] ? '' : compare, ...dePoids });

  // Plafonds d'alternat : un avertissement, sans rien bloquer
  const plafond = { 'alternat-panneaux': [V.alternatPanneaux, 'panneaux B15 et C18', 'règle officielle'], 'alternat-feux': [V.alternatFeux, 'feux', 'usage'], 'alternat-carrefour': [V.alternatFeux, 'feux', 'usage'], 'alternat-piquets': [V.alternatPiquets, 'piquets K10', 'usage'] }[id];
  if (plafond && r.longueur > plafond[0].valeur) alertes.push(`Au-delà de ${m(plafond[0].valeur)}, l’alternat par ${plafond[1]} n’est plus prévu (${plafond[2]}) : changez de mode ou voyez le gestionnaire de la voie.`);
  return { id, titre: x.titre, reglages: r, lignes: trier([...lignes.values()]), alertes, aussi, bases, dessine: dessineAutre(id, r) };
}

// Réglages qui changent quelque chose pour ce schéma : les autres ne se montrent pas
export function reglagesUtiles(id, demandes = {}) {
  const p = PLANS[id], r = reglagesDe(id, demandes), empreinte = (d, code) => { const c = calculer(id, { ...demandes, ...d }); return JSON.stringify(c.lignes.filter(l => !code || l.code === code).map(l => [l.cle, l.quantite, l.plus])); }, base = empreinte({}), change = (...l) => l.some(d => empreinte(d) !== base);
  return {
    longueur: p.longueur !== undefined, vitesses: [...p.vitesses, '50'].some(vitesses => empreinte({ vitesses }, 'B14') !== empreinte({}, 'B14')), espacement: change({ espacement: r.espacement + 7, espacementBiseau: r.espacementBiseau }, { espacement: 1, espacementBiseau: 1 }),
    espacementBiseau: change({ espacementBiseau: r.espacementBiseau + 7 }, { espacementBiseau: 1 }), biseau: change({ biseau: r.biseau + 60 }), largeur: change({ largeur: 1 }, { largeur: 9 }), nuit: change({ nuit: !r.nuit }),
    sens: !!p.sens, tournants: p.tournants !== undefined, rues: !!p.rues, long: !!p.long, gamme: change({ gamme: 'petite' }, { gamme: 'grande' }), blocs: change({ blocs: r.blocs + 1 }), blocsPied: change({ blocsPied: r.blocsPied + 1 }), poidsBloc: change({ poidsBloc: r.poidsBloc + 1 }), reserve: change({ espacement: 1 }, { reserve: r.reserve + 1 }) && (p.lignes || []).some(l => l.code === 'long' || l.code === 'K5a'),
  };
}

// --- Plusieurs schémas pour un même fourgon : on additionne, code par code -----------------------------------------------------
const LONGUEURS = new Set(['K5a', 'K5b', 'K5c', 'K16', 'garde', 'marquage']);
const SURETE = ['schema', 'regle', 'usage', 'fabricant', 'terrain', 'equipe', 'reglage'];
export function additionner(resultats) {
  if (resultats.length === 1) return resultats[0].lignes;
  const t = new Map();
  resultats.forEach((x, i) => {
    for (const l of x.lignes) {
      const k = l.code === 'lestInconnu' ? l.code : l.cle, d = t.get(k), s = String.fromCharCode(65 + i), q = l.code === 'lestInconnu' ? '' : `${l.quantite ? fr(l.quantite) : ''}${l.plus ? `${l.quantite ? ' ' : ''}+ ${fr(l.plus)} selon le besoin` : ''}`;
      if (!d) { t.set(k, { ...l, cle: k, detail: [], detailPlus: '', parts: [[s, q, l]] }); continue; }
      d.quantite += l.quantite; d.plus += l.plus; d.parts.push([s, q, l]);
      if (l.kg) d.kg = d.kg.map((x, j) => x + l.kg[j]);
      // statuts différents : la ligne prend le moins sûr des deux
      if (SURETE.indexOf(l.statut) > SURETE.indexOf(d.statut)) Object.assign(d, de(l));
    }
  });
  return trier([...t.values()].map(({ parts, ...l }) => {
    if (l.code === 'lestInconnu') { const v = [...new Set(parts.flatMap(([, , x]) => x.valeur.split(', ')))].join(', '); return { ...l, quantite: 1, valeur: v, libelle: libelle(l.code, v), detail: parts[0][2].detail }; }
    // une longueur s'explique aussi quand elle s'additionne : « A : 9, 1 tous les 20 m sur 150 m de biseau, plus 1 ; B : 8, … »
    if (parts.length > 1) return { ...l, detail: parts.map(([s, q, x]) => `${s} : ${q}${LONGUEURS.has(l.code) && x.detail ? `, ${x.detail}` : ''}`).join(' ; ') + (l.kg?.[0] ? ` ; ${fr(l.kg[0])} kg en tout` : '') };
    const [s, , o] = parts[0]; return { ...l, detail: o.detail && `${s} : ${o.detail}`, detailPlus: o.detailPlus && `${s} : ${o.detailPlus}` };
  }));
}
