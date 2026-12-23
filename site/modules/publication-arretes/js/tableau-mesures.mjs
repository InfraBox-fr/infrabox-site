// Étape « Mesures » en tableau (lot « ergonomie », 22/12/2026) : une ligne par mesure, avec ses colonnes (plage,
// route, PR de début et de fin, sens, mesure, paramètre, échangeur ou bretelle, déviation, précision). Pur.
//
// Le tableau est une VUE des séquences de l'arrêté (exploitation.sequences), qui restent le modèle de l'acte : chaque
// ligne est une mesure de sa séquence, et la route, le sens, la plage et le titre de la ligne sont ceux de sa séquence.
// Après chaque geste, les lignes se regroupent en séquences : des lignes consécutives de même route, sens, plage et
// titre forment une séquence. À saisie égale, l'acte est donc le même que par le formulaire.
import { MESURES, nouvelleMesure, nouvelleSequence, sensDesPR, SENS, SENS_PR, LIMITES_EX } from './exploitation.mjs';

export const CLES_LIGNE = ['titre', 'route', 'sens', 'plage'];
export const COLONNES = Object.freeze([
  { cle: 'plage', libelle: 'Plage' }, { cle: 'route', libelle: 'Route' }, { cle: 'pr_de', libelle: 'PR début' }, { cle: 'pr_a', libelle: 'PR fin' },
  { cle: 'sens', libelle: 'Sens' }, { cle: 'type', libelle: 'Mesure' }, { cle: 'valeur', libelle: 'Paramètre' },
  { cle: 'echangeur', libelle: 'Échangeur, bretelle' }, { cle: 'deviation', libelle: 'Déviation' }, { cle: 'precision', libelle: 'Précision' },
]);
const champsMesure = m => ({ ...m, echangeur: m.echangeur ?? '', deviation: m.deviation ?? '' });

// Lignes du tableau, dans l'ordre de l'acte : { q (séquence d'origine), titre, route, sens, plage, m (mesure) }.
export function lignesDe(ex) {
  const out = [];
  for (const q of ex.sequences || []) for (const m of q.mesures || []) out.push({ q, titre: q.titre || '', route: q.route || '', sens: q.sens || 'deux', plage: q.plage || '', m });
  return out;
}
// Séquences vides (sans mesure) gardées à leur place : un titre de rubrique, une séquence tout juste ajoutée.
const vides = ex => (ex.sequences || []).map((q, i) => [i, q]).filter(([, q]) => !(q.mesures || []).length);
// Regroupe des lignes en séquences : une séquence par suite de lignes de même clé (titre, route, sens, plage). Les
// autres champs de la séquence (dates propres, nuit, jours, tableau, colonnes) viennent de la séquence d'origine de la
// première ligne du groupe.
export function regrouper(lignes) {
  const out = [];
  let g = null;
  for (const l of lignes) {
    const cle = CLES_LIGNE.map(k => l[k] ?? '').join('\u0000');
    if (!g || g.cle !== cle || (g.source !== l.q && l.q && !memeSequence(g.source, l.q))) {
      g = { cle, source: l.q, seq: { ...nouvelleSequence(), ...(l.q ? structuredClone({ ...l.q, mesures: [] }) : {}), titre: l.titre, route: l.route, sens: l.sens, plage: l.plage, mesures: [] } };
      out.push(g);
    }
    g.seq.mesures.push(l.m);
  }
  return out.map(x => x.seq);
}
// Deux séquences d'origine « pareilles » (mêmes dates propres, nuit, jours, présentation) : leurs lignes voisines de
// même clé se fondent en une séquence.
const CHAMPS_FUSION = ['debut', 'heure_debut', 'fin', 'heure_fin', 'nuit_de', 'nuit_a', 'hors_feries', 'tableau'];
function memeSequence(a, b) {
  if (!a || !b) return true;
  return CHAMPS_FUSION.every(k => (a[k] ?? '') === (b[k] ?? '')) && JSON.stringify(a.jours || []) === JSON.stringify(b.jours || []) && JSON.stringify(a.colonnes || []) === JSON.stringify(b.colonnes || []);
}
function ecrire(ex, lignes) {
  const garder = vides(ex);
  const seqs = regrouper(lignes);
  // les séquences vides reprennent leur rang (borné)
  for (const [i, q] of garder) seqs.splice(Math.min(i, seqs.length), 0, q);
  ex.sequences = seqs.slice(0, LIMITES_EX.sequences);
  return ex;
}

// ------------------------------------------------------------------------------------------------------------
// Gestes : ajouter, dupliquer, retirer, déplacer, modifier une cellule
// ------------------------------------------------------------------------------------------------------------
export const nombreLignes = ex => lignesDe(ex).length;
const MAX_LIGNES = LIMITES_EX.sequences * LIMITES_EX.mesures;
// Ligne neuve : après la ligne k (même plage, route, sens, titre), ou à la fin (comme la dernière ligne).
export function ajouterLigne(ex, k = null, type = 'coupure') {
  const l = lignesDe(ex);
  if (l.length >= MAX_LIGNES) return -1;
  const ref = k !== null && l[k] ? l[k] : l[l.length - 1];
  const route = ref?.route ?? (ex.routes || []).map(r => String(r.route || '').trim()).find(Boolean) ?? '';
  const ligne = { q: ref?.q || null, titre: ref?.titre || '', route, sens: ref?.sens || 'deux', plage: ref?.plage || ((ex.plages || [])[0]?.id || ''), m: champsMesure(nouvelleMesure(type)) };
  const i = k !== null && l[k] ? k + 1 : l.length;
  l.splice(i, 0, ligne);
  ecrire(ex, l);
  return i;
}
export function dupliquerLigne(ex, k) {
  const l = lignesDe(ex);
  if (!l[k] || l.length >= MAX_LIGNES) return -1;
  l.splice(k + 1, 0, { ...l[k], m: structuredClone(l[k].m) });
  ecrire(ex, l);
  return k + 1;
}
export function retirerLigne(ex, k) {
  const l = lignesDe(ex);
  if (!l[k]) return false;
  l.splice(k, 1);
  // la dernière mesure retirée : une séquence vide reste (l'arrêté garde sa structure), comme le formulaire
  if (!l.length) { ex.sequences = [{ ...(ex.sequences?.[0] ? structuredClone({ ...ex.sequences[0], mesures: [] }) : nouvelleSequence()), mesures: [] }]; return true; }
  ecrire(ex, l);
  return true;
}
export function deplacerLigne(ex, k, d) {
  const l = lignesDe(ex), j = k + d;
  if (!l[k] || !l[j]) return false;
  [l[k], l[j]] = [l[j], l[k]];
  ecrire(ex, l);
  return true;
}
// Cellule modifiée. PR saisis : le sens d'une ligne à sens unique suit l'ordre des PR (« sens déduit ») ; un sens choisi
// ensuite à rebours des PR est gardé, et signalé par les contrôles. Rend la ligne (ses champs à jour).
export function modifierLigne(ex, k, cle, valeur) {
  const l = lignesDe(ex), x = l[k];
  if (!x) return null;
  if (CLES_LIGNE.includes(cle)) x[cle] = String(valeur ?? '');
  else if (cle === 'type') { if (MESURES[valeur]) { const n = nouvelleMesure(valeur); x.m = { ...x.m, type: valeur, valeur: n.valeur, ...(MESURES[valeur].poids ? {} : { poids: '' }) }; } }
  else if (cle === 'valeur') { const d = MESURES[x.m.type]; x.m.valeur = d?.valeur === 'nombre' ? (valeur === '' ? '' : Number(String(valeur).replace(',', '.'))) : String(valeur ?? ''); }
  else if (['pr_de', 'pr_a', 'precision', 'echangeur', 'deviation', 'poids'].includes(cle)) {
    x.m[cle] = String(valeur ?? '');
    if (['pr_de', 'pr_a'].includes(cle) && SENS_PR[x.sens]) { const d = sensDesPR(x.m.pr_de, x.m.pr_a); if (d) x.sens = d; }
  } else return null;
  ecrire(ex, l);
  return x;
}

// ------------------------------------------------------------------------------------------------------------
// Coller depuis un tableur : lignes séparées par des retours, colonnes par des tabulations (ou « ; »)
// ------------------------------------------------------------------------------------------------------------
const norm = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '\'').replace(/\s+/g, ' ').trim();
// En-têtes reconnus (première ligne) ; sans en-tête, l'ordre du tableau de la page.
const ENTETES = [
  ['plage', /^(plage|periode|nuit|creneau)/], ['route', /^(route|rte|axe|voie rapide)$/], ['pr_de', /^(pr (de )?debut|pr de|du pr|depuis|pr debut|pr$)/],
  ['pr_a', /^(pr (de )?fin|pr a|au pr|jusqu|pr fin)/], ['sens', /^sens/], ['type', /^(mesure|type)/], ['valeur', /^(parametre|valeur|vitesse|tonnage|limite)/],
  ['echangeur', /^(echangeur|bretelle|diffuseur)/], ['deviation', /^(deviation|itineraire de deviation)/], ['precision', /^(precision|commentaire|observation|remarque)/], ['titre', /^(phase|titre|rubrique)/],
];
const ORDRE_DEFAUT = COLONNES.map(c => c.cle);
// Type de mesure d'après le texte de la cellule (clé, libellé ou mot-clé) ; null si rien ne va.
const MOTS = [
  ['bretelle', /bretelle/], ['sortie', /sortie obligatoire/], ['substitution', /substitution|itineraire s\d/], ['neutralisation', /neutralis/], ['basculement', /bascul/],
  ['devoiement', /devoiement|dévoiement/], ['largeur', /largeur|reduction de (la )?largeur/], ['elargissement', /elargiss/], ['depassement_tous', /depass\w* .*tous/],
  ['depassement', /depass/], ['tonnage', /tonnage|poids|ptac/], ['gabarit_largeur', /largeur .*(excede|max)/], ['gabarit', /hauteur|gabarit/], ['tmd', /matieres dangereuses|tmd/],
  ['vitesse', /vitesse|km\/h|limitation/], ['schema', /schema/], ['marquage', /marquage/], ['protection', /separateur|protection|gba|dba/], ['fin', /panneau de fin|^b3[134]|^b14/],
  ['alternat', /alternat/], ['coupure', /coupure|fermeture|ferme/], ['regulation', /regulation/], ['voie_reservee', /voie reservee/], ['libre', /^(autre|libre)/],
];
export function typeDe(t) {
  const n = norm(t);
  if (!n) return null;
  if (MESURES[n]) return n;
  for (const [k, d] of Object.entries(MESURES)) if (norm(d.libelle) === n || norm(d.libelle).startsWith(n)) return k;
  for (const [k, re] of MOTS) if (re.test(n)) return k;
  return null;
}
// Valeur d'une liste d'options d'après la cellule (« accès » → « d’accès », « BAU » → « bande d’arrêt d’urgence »).
const SYNONYMES = { bau: 'bande d\'arret d\'urgence', vl: 'voie de droite', vr: 'voie de gauche', acces: 'd\'acces', entree: 'd\'acces' };
function option(d, t) {
  const n = norm(t);
  if (!n) return null;
  const n2 = SYNONYMES[n] || n;
  return d.valeur.find(o => norm(o) === n2) || d.valeur.find(o => norm(o).startsWith(n2)) || d.valeur.find(o => norm(o).includes(n2)) || null;
}
const sensDe = (t, pr_de, pr_a) => {
  const n = norm(t);
  if (!n) return sensDesPR(pr_de, pr_a) || 'deux';
  if (/deux|2 sens|les 2/.test(n)) return 'deux';
  if (/decroiss|^-$|^pr-$/.test(n)) return 'pr-decroissants';
  if (/croiss|^\+$|^pr\+$/.test(n)) return 'pr-croissants';
  if (SENS[n]) return n;
  return null;
};
export function decouper(texte) {
  const lignes = String(texte ?? '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
  const sep = lignes.some(l => l.includes('\t')) ? '\t' : ';';
  return lignes.map(l => l.split(sep).map(c => c.trim().replace(/^"(.*)"$/, '$1')));
}
// Lit le texte collé : rend { lignes: [{ titre, route, sens, plage, m }], notes: [texte], ordre: [clés des colonnes] }.
// Rien n'est perdu : ce qui ne se range pas dans une colonne va dans la précision, avec une note.
export function lireCollage(texte, ex) {
  const t = decouper(texte).slice(0, 400);
  const notes = [];
  if (!t.length) return { lignes: [], notes: ['Rien à coller.'], ordre: [] };
  // en-tête : au moins deux cellules reconnues, et aucune ne ressemble à un PR
  const reconnu = c => ENTETES.find(([, re]) => re.test(norm(c)))?.[0] || null;
  const tete = t[0].map(reconnu);
  const avecEntete = tete.filter(Boolean).length >= 2 && !t[0].some(c => /^\d{1,3}\s?\+\s?\d{1,4}$/.test(c.trim()));
  const ordre = avecEntete ? tete : ORDRE_DEFAUT.slice(0, Math.max(...t.map(l => l.length)));
  const corps = avecEntete ? t.slice(1) : t;
  const routes = (ex.routes || []).map(r => String(r.route || '').trim()).filter(Boolean);
  const plages = ex.plages || [];
  const lignes = corps.map((c, i) => {
    const v = k => { const j = ordre.indexOf(k); return j >= 0 ? String(c[j] ?? '').trim() : ''; };
    const n = `Ligne ${i + 1}`;
    let type = typeDe(v('type'));
    let precision = v('precision');
    if (!type) { if (v('type')) { type = 'libre'; precision = [v('type'), precision].filter(Boolean).join(', '); notes.push(`${n} : mesure « ${v('type').slice(0, 40)} » non reconnue, gardée en texte libre.`); } else type = 'coupure'; }
    const d = MESURES[type], m = { ...nouvelleMesure(type), echangeur: v('echangeur').slice(0, LIMITES_EX.court), deviation: v('deviation').slice(0, LIMITES_EX.moyen), pr_de: v('pr_de').slice(0, LIMITES_EX.pr), pr_a: v('pr_a').slice(0, LIMITES_EX.pr) };
    const val = v('valeur');
    if (val) {
      if (d.valeur === 'nombre') { const x = Number(val.replace(',', '.').replace(/[^\d.]/g, '')); if (Number.isFinite(x) && x > 0) m.valeur = x; else { precision = [val, precision].filter(Boolean).join(', '); notes.push(`${n} : paramètre « ${val.slice(0, 30)} » illisible, mis en précision.`); } }
      else if (Array.isArray(d.valeur)) { const o = option(d, val); if (o) m.valeur = o; else { precision = [val, precision].filter(Boolean).join(', '); notes.push(`${n} : paramètre « ${val.slice(0, 30)} » hors de la liste, mis en précision.`); } }
      else if (d.valeur === 'texte') m.valeur = val.slice(0, LIMITES_EX.long);
      else precision = [val, precision].filter(Boolean).join(', ');
    }
    m.precision = precision.slice(0, LIMITES_EX.long);
    let sens = sensDe(v('sens'), m.pr_de, m.pr_a);
    if (!sens) { notes.push(`${n} : sens « ${v('sens').slice(0, 20)} » non reconnu ; déduit des PR.`); sens = sensDesPR(m.pr_de, m.pr_a) || 'deux'; }
    let route = v('route') || routes[0] || '';
    if (route && routes.length && !routes.includes(route)) {
      const r = routes.find(x => norm(x).replace(/\s/g, '') === norm(route).replace(/\s/g, ''));
      if (r) route = r; else notes.push(`${n} : route « ${route.slice(0, 20)} » absente de l’itinéraire (étape 2).`);
    }
    let plage = '';
    const p = v('plage');
    if (p) {
      const id = /^\d+$/.test(p) ? `P${p}` : p.toUpperCase().replace(/\s/g, '');
      if (plages.some(x => x.id === id)) plage = id; else notes.push(`${n} : plage « ${p.slice(0, 20)} » inconnue (calendrier, étape 3).`);
    } else plage = plages[0]?.id || '';
    return { q: null, titre: v('titre').slice(0, LIMITES_EX.court), route: route.slice(0, LIMITES_EX.court), sens, plage, m };
  });
  return { lignes, notes, ordre };
}
// Ajoute les lignes collées à la fin du tableau (dans les limites). Rend le nombre de lignes ajoutées.
export function collerLignes(ex, texte) {
  const r = lireCollage(texte, ex);
  const l = lignesDe(ex);
  // un tableau qui ne porte que la mesure vide du modèle : remplacé par les lignes collées
  const vierge = l.length === 1 && !String(l[0].m.pr_de || l[0].m.pr_a || l[0].m.precision || '').trim() && !(ex.sequences || []).some(q => (q.mesures || []).length > 1);
  const base = vierge ? [] : l;
  const place = Math.max(0, MAX_LIGNES - base.length);
  const ajout = r.lignes.slice(0, place);
  if (r.lignes.length > place) r.notes.push(`${r.lignes.length - place} ligne(s) au-delà de la limite, non ajoutées.`);
  if (vierge) { const q = ex.sequences[0]; for (const x of ajout) x.q = { ...q, mesures: [] }; }
  ecrire(ex, [...base, ...ajout]);
  return { ajoutees: ajout.length, notes: r.notes, remplace: vierge && ajout.length > 0 };
}

// ------------------------------------------------------------------------------------------------------------
// Contrôles propres au tableau : sens et ordre des PR
// ------------------------------------------------------------------------------------------------------------
export function controlesSens(ex) {
  const out = [];
  for (const [k, x] of lignesDe(ex).entries()) {
    const d = sensDesPR(x.m.pr_de, x.m.pr_a);
    if (d && SENS_PR[x.sens] && d !== x.sens)
      out.push({ id: `sens-pr-${k}`, niveau: 'à vérifier', message: `Ligne ${k + 1} (${x.route || 'route'}) : PR ${x.m.pr_de} → ${x.m.pr_a} dans l’ordre ${d === 'pr-croissants' ? 'croissant' : 'décroissant'}, mais le sens choisi est celui des PR ${x.sens === 'pr-croissants' ? 'croissants' : 'décroissants'}. Vérifiez le sens ou l’ordre des PR.` });
  }
  for (const [i, r] of (ex.routes || []).entries()) {
    const d = sensDesPR(r.pr_de, r.pr_a);
    if (d && SENS_PR[r.sens] && d !== r.sens)
      out.push({ id: `sens-route-${i}`, niveau: 'à vérifier', etape: 2, message: `Route ${r.route || i + 1} : PR ${r.pr_de} → ${r.pr_a} dans l’ordre ${d === 'pr-croissants' ? 'croissant' : 'décroissant'}, mais le sens choisi est celui des PR ${r.sens === 'pr-croissants' ? 'croissants' : 'décroissants'}.` });
  }
  return out;
}
