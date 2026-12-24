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
import { VALEURS as V, PALIERS, GAMMES, GAMME_DU_MILIEU, HAUTEUR_CONE, LEST_KC1, LESTS } from './valeurs.mjs';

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
    reserve: entier(x.reserve, 0, 500, 0), lest: borner(x.lest, 0, 1000, ''),   // lest par panneau, en kilos ; '' : valeur du fabricant selon la gamme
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
  const p = PLANS[id], rang = { K2: 0, K8: 0 };
  // chaque barrage du dessin prend sa largeur : celle de plans.mjs s'il en a une à lui, sinon la largeur fermée
  const dessin = relever(() => SCHEMAS.get(id).dessin(optionsDessin(id, r))).map(n => (n.code in rang && !n.fin ? { ...n, large: p.travers?.[n.code]?.[rang[n.code]++] ?? r.largeur } : n));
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
    const b14 = dessin.find(n => n.code === 'B14' && n.valeur === limite), b3 = dessin.filter(n => n.code === 'B3' || n.code === 'B3a');
    for (let i = 0; i < rappels * sens; i++) {
      if (b14) ajouts.push({ code: 'B14', valeur: limite, dit });
      if (b3.length) ajouts.push({ code: b3[0].code, facultatif: b3[0].facultatif, dit });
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

  // Barrières : un barrage du dessin devient autant de K2 qu'il en faut pour barrer la largeur, ou une K8 par voie fermée
  const poses = notes.map(n => {
    if (n.code !== 'K2' && n.code !== 'K8') return n;
    const l = n.large;
    if (n.code === 'K2') return { ...n, valeur: taille(g.k2.long), kg: g.k2.lest, n: n.fin ? 1 : Math.max(1, excès(l / g.k2.long)) };
    const voies = Math.max(1, Math.round(l / 3)), [long, kg] = g.k8.filter(([a]) => a <= l / voies + 0.01).at(-1) || g.k8[0];
    return { ...n, valeur: taille(long), kg, n: voies };
  });

  // Panneaux, barrières, feux, véhicules : une ligne par code et par inscription
  const deuxSens = notes.some(n => n.sens || EN_FACE.has(n.dit) || /accès|arriv|entrée/.test(n.dit || '')), par = new Map();
  for (const n of poses) { const v = n.code === 'K10' || n.code === 'KR11' ? '' : n.valeur || '', k = `${n.code}|${v}|${n.porte ? 1 : 0}`; par.has(k) || par.set(k, { code: n.code, v, porte: n.porte, l: [] }); par.get(k).l.push(n); }
  const somme = l => l.reduce((s, n) => s + (n.n || 1), 0);
  for (const { code, v, porte, l } of par.values()) {
    const du = l.filter(n => !n.facultatif), au = l.filter(n => n.facultatif), feux = code === 'KR2' ? V.feuxMobile : null;
    const mots = t => {
      if (feux) return t.length ? 'trois feux par AK5, de jour comme de nuit' : '';
      if (code !== 'K2' && code !== 'K8') return t.length ? dire(t, deuxSens) : '';
      const fin = t.filter(n => n.fin).length, b = t.filter(n => !n.fin), larges = [...new Set(b.map(n => n.large))].map(m).join(' et ');
      const barrages = b.length && (b.every(n => n.large <= 1) ? `${b.length > 1 ? `${b.length} barrières seules` : '1 barrière seule'}` : code === 'K8' ? `1 par voie fermée, sur ${larges} de large${b.length > 1 ? `, à ${b.length} endroits` : ''}` : `de quoi barrer ${larges}${b.length > 1 ? `, à ${b.length} endroits` : ''}`);
      return [barrages, fin && `${fin} pour la fin du chantier`].filter(Boolean).join(', et ');
    };
    const s = feux || (code === 'K8' ? V.parVoie : code === 'K2' ? (l.some(n => !n.fin) ? V.barrage : V.finChantier) : null);
    ligne(code, { valeur: v, suffixe: porte && CODES[code].groupe === 'panneaux' && !CODES[code].plaque ? ', porté par le véhicule' : '', quantite: somme(du) * (feux ? feux.valeur : 1), plus: somme(au) * (feux ? feux.valeur : 1), detail: mots(du), detailPlus: mots(au), ...(s ? { statut: s.statut, source: s.source } : {}) });
  }

  // Cônes, balises, séparateurs, marquage : des longueurs
  const statutPas = (biseau) => (biseau && r.espacementBiseau !== r.espacement) || r.espacement !== r.proposes.espacement.valeur ? { statut: 'reglage' } : { statut: r.proposes.espacement.statut, source: r.proposes.espacement.source };
  const lignesCones = p.lignes || [], aBiseau = lignesCones.some(l => l.sur === 'biseau') && r.biseau > 0, zone = x.milieu === 'separees' && aBiseau && lignesCones.some(l => l.sur === 'L') && !p.kd9 && id !== 'devoiement' ? V.zoneLibre.valeur : 0;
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
    const longueurs = { L: r.longueur, entre: V.entreBiseaux.valeur, fleche: V.flecheAuChantier.valeur, ouverture: V.ouverture.valeur };
    let d = longueurs[l.sur];
    if (!(d > 0)) continue;
    if (code === 'marquage') { d += (l.avecBiseaux || 0) * r.biseau; mettre(fois * excès(d), `${m(d)} : ${l.dit}`, { statut: 'schema' }); continue; }
    if (code === 'garde') { mettre(fois * excès(d / V.barrierePietons.valeur) + (l.plus || 0), `1 tous les ${m(V.barrierePietons.valeur)} sur ${m(d)}, ${l.dit}`, de(V.barrierePietons)); continue; }
    const libre = l.sur === 'L' && zone ? zone : 0, sur = `${m(d + libre)}${l.dit ? ` ${l.dit}` : ''}${libre ? `, dont ${m(libre)} de zone libre avant` : ''}`;
    if (code === 'K16') { mettre(fois * excès((d + libre) / V.separateur.valeur), `bout à bout sur ${sur}${ou}`, de(V.separateur)); continue; }
    // le dernier cône d'un biseau ouvre la ligne qui suit : sans biseau, il en faut un de plus pour commencer
    const premier = l.plus || l.suite ? 0 : aBiseau && l.sur !== 'ouverture' ? 0 : 1;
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
  // ni pour ce qu'un véhicule porte. Le lest se compte par panneau, l'équivalent en sacs s'arrondit par support.
  const mats = new Map(), sac = V.sac.valeur;
  poses.forEach((n, i) => {
    const c = CODES[n.code], pose = c.groupe === 'panneaux' ? !c.plaque : c.surPied;
    if (!pose || n.porte) return;
    const k = n.mat ?? `seul-${i}`; mats.has(k) || mats.set(k, []); mats.get(k).push(n);
  });
  const GRAND = new Set(['KD42', 'KD42b']), FLECHES = new Set(['KD21', 'KD22', 'KD22b', 'KD43b', 'KD69']), CARRES = new Set(['C18', 'C20a', 'KD8', 'KD9', 'KD10a', 'K8c']);
  // KC1 d'annonce, avant un KD42 ou seul au bord de la route : le grand format (160 × 120 cm) ; les autres font 80 × 60 cm
  const grandKC1 = n => n.code === 'KC1' && n.facultatif && !/PASSEZ/.test(n.valeur);
  // le lest réglé par l'équipe vaut pour les panneaux ordinaires ; un grand panneau prend plus de vent, il reste à demander
  const lestDe = n => (GRAND.has(n.code) || FLECHES.has(n.code) || grandKC1(n) ? null : r.lest !== '' ? r.lest : n.code === 'KC1' ? LEST_KC1 : CARRES.has(n.code) ? g.carre : g.panneau);
  const supports = [0, 0], poids = { lestPanneau: new Map(), lestKC1: new Map(), lestBarriere: new Map() }, inconnus = [];
  const charger = (famille, kg, f, n = 1) => { const t = poids[famille]; t.has(kg) || t.set(kg, [0, 0]); t.get(kg)[f] += n; };
  for (const l of mats.values()) {
    supports[l.every(n => n.facultatif) ? 1 : 0]++;
    for (const n of l) { const kg = lestDe(n); kg === null ? inconnus.push(n.code === 'KC1' ? 'KC1 (grand)' : n.code) : charger(n.code === 'KC1' ? 'lestKC1' : 'lestPanneau', kg, n.facultatif ? 1 : 0); }
  }
  const partages = [...mats.values()].filter(l => l.length > 1).length;
  ligne('support', { quantite: supports[0], plus: supports[1], detail: `1 par panneau${partages ? `, 1 pour deux quand ils sont l’un sous l’autre (${partages})` : ''}`, detailPlus: supports[0] ? '' : '1 par panneau', ...de(V.support) });
  const barrieres = poses.filter(n => n.code === 'K2' || n.code === 'K8'), nb = f => somme(barrieres.filter(n => !!n.facultatif === f));
  ligne('pied', { quantite: nb(false) * V.pieds.valeur, plus: nb(true) * V.pieds.valeur, detail: `${V.pieds.valeur} par barrière`, detailPlus: nb(false) ? '' : `${V.pieds.valeur} par barrière`, ...de(V.pieds) });
  for (const n of barrieres) n.kg === null ? inconnus.push(`${n.code} de ${n.valeur}`) : charger('lestBarriere', n.kg, n.facultatif ? 1 : 0, n.n);
  let total = 0, totalPlus = 0;
  for (const [code, t] of Object.entries(poids)) {
    const regle = r.lest !== '' && code !== 'lestBarriere', origine = regle ? 'votre réglage' : 'valeur haute d’un fabricant';
    const part = f => { const l = [...t].filter(([, q]) => q[f]), kg = l.reduce((s, [k, q]) => s + k * q[f], 0), sacs = l.reduce((s, [k, q]) => s + excès(k / sac) * q[f], 0); return { kg, dit: kg ? `${l.map(([k, q]) => `${fr(q[f])} × ${fr(k)} kg`).join(' + ')} (${origine}), soit ${fr(sacs)} sacs de ${sac} kg` : '' }; };
    const [a, b] = [part(0), part(1)]; total += a.kg; totalPlus += b.kg;
    ligne(code, { quantite: a.kg, plus: b.kg, detail: a.dit, detailPlus: b.dit, ...(regle ? { statut: 'reglage' } : de(LESTS)) });
  }
  if (r.long === 'K5c') {
    const q = lignes.get('K5c||')?.quantite || 0, kg = q * V.socle.valeur;
    ligne('socle', { quantite: q, detail: `1 par balise, de ${fr(V.socle.valeur)} kg (valeur haute d’un fabricant) : ${fr(kg)} kg en tout`, ...de(V.socle) }); total += kg;
  }
  // sans valeur publiée : rien n'est deviné
  const grands = [...new Set(inconnus)];
  if (grands.length) ligne('lestInconnu', { valeur: grands.join(', '), quantite: 1, detail: 'aucune valeur publiée : lest à demander au fournisseur', statut: 'equipe' });
  // le total vaut ce que valent ses parts : du fabricant, sauf si l'équipe a tout réglé
  const fabricant = ['lestPanneau||', 'lestKC1||', 'lestBarriere||', 'socle||'].some(k => lignes.get(k)?.statut === 'fabricant'), compare = `${grands.length ? 'sans les lests à demander ; ' : ''}à comparer à la charge utile du fourgon`;
  if (total + totalPlus) ligne('lestTotal', { quantite: total, plus: totalPlus, detail: compare, detailPlus: total ? '' : compare, ...(fabricant ? de(LESTS) : { statut: 'reglage' }) });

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
    sens: !!p.sens, tournants: p.tournants !== undefined, rues: !!p.rues, long: !!p.long, gamme: change({ gamme: 'petite' }, { gamme: 'grande' }), lest: change({ lest: 1 }, { lest: 2 }), reserve: change({ espacement: 1 }, { reserve: r.reserve + 1 }) && (p.lignes || []).some(l => l.code === 'long' || l.code === 'K5a'),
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
      // statuts différents : la ligne prend le moins sûr des deux
      if (SURETE.indexOf(l.statut) > SURETE.indexOf(d.statut)) Object.assign(d, de(l));
    }
  });
  return trier([...t.values()].map(({ parts, ...l }) => {
    if (l.code === 'lestInconnu') { const v = [...new Set(parts.flatMap(([, , x]) => x.valeur.split(', ')))].join(', '); return { ...l, quantite: 1, valeur: v, libelle: libelle(l.code, v), detail: parts[0][2].detail }; }
    // une longueur s'explique aussi quand elle s'additionne : « A : 9, 1 tous les 20 m sur 150 m de biseau, plus 1 ; B : 8, … »
    if (parts.length > 1) return { ...l, detail: parts.map(([s, q, x]) => `${s} : ${q}${LONGUEURS.has(l.code) && x.detail ? `, ${x.detail}` : ''}`).join(' ; ') + (l.statut === 'fabricant' ? ' (valeurs hautes d’un fabricant)' : '') };
    const [s, , o] = parts[0]; return { ...l, detail: o.detail && `${s} : ${o.detail}`, detailPlus: o.detailPlus && `${s} : ${o.detailPlus}` };
  }));
}
