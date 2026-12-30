// Maquette « Occupation du domaine public » (AOT) : registre local des actes rédigés, suivi de leur instruction, et brouillon.
// Tout reste dans le navigateur (localStorage) : rien n'est envoyé à un serveur. La ligne du registre ne copie pas le
// bénéficiaire de l'acte : n°, objet, catégorie, emplacement, dates, forme, et les champs de suivi saisis par l'agent
// (acte précédent, envoi et retour DRFIP, relances, publication au RAA). La colonne « pétitionnaire » n'est remplie que
// par l'import du tableau de suivi du service. L'acte complet (bénéficiaire compris) est gardé à part, dans ce seul
// navigateur, pour pouvoir le renouveler ou le modifier.
// Pur à l'injection du stockage près (objet { getItem, setItem, removeItem }) : les essais passent un faux stockage.
import { dateValide, ecartJours, decaler } from './modeles.mjs';

export const CLE_REGISTRE = 'infrabox-aot-registre-v1';
export const CLE_BROUILLON = 'infrabox-aot-brouillon-v1';
export const CLE_ACTES = 'infrabox-aot-actes-v1';
export const CLE_REGLAGES = 'infrabox-aot-reglages-v1';
export const SEUIL_ECHEANCE_JOURS = 60;
export const MAX_REGISTRE = 500;

// Stockage du navigateur s'il est utilisable, sinon une mémoire (navigation privée stricte, stockage plein…).
export function stockageNavigateur() {
  try {
    const s = globalThis.localStorage;
    s.setItem('infrabox-essai', '1'); s.removeItem('infrabox-essai');
    return s;
  } catch {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), memoire: true };
  }
}

// Champs d'une ligne : ceux de l'acte, puis ceux du suivi (saisis à la main ou importés du tableau du service).
export const CHAMPS_ACTE = ['numero', 'objet', 'categorie', 'famille', 'domanialite', 'lieu', 'idu', 'debut', 'fin', 'enregistre_le', 'autorite', 'nature', 'axe', 'commune', 'redevance'];
export const CHAMPS_SUIVI = ['numeroOrdre', 'petitionnaire', 'contact', 'dateSignature', 'actePrecedent', 'nouvelleAOT', 'modifiePar', 'raa', 'envoiDrfip', 'retourDrfip', 'envoiSignature', 'relances', 'statut'];
const CHAMPS = [...CHAMPS_ACTE, ...CHAMPS_SUIVI];
const LONGS = new Set(['relances', 'objet', 'lieu']);
const propre = e => Object.fromEntries(CHAMPS.map(k => [k, typeof e?.[k] === 'string' ? e[k].slice(0, LONGS.has(k) ? 2000 : 300) : '']));

export function lireRegistre(stockage) {
  try {
    const l = JSON.parse(stockage.getItem(CLE_REGISTRE) || '[]');
    return Array.isArray(l) ? l.filter(e => e && typeof e.numero === 'string' && e.numero).map(propre) : [];
  } catch { return []; }
}
function ecrire(stockage, l) {
  try { stockage.setItem(CLE_REGISTRE, JSON.stringify(l.slice(0, MAX_REGISTRE))); return true; } catch { return false; }
}

// Ligne du registre tirée de la saisie : sans le bénéficiaire.
export function entreeDepuisSaisie(s, { libelleCategorie = '', famille = '', maintenant = new Date() } = {}) {
  const r = s.redevance || {};
  const redevance = r.regime === 'gratuite' ? 'gratuite' : r.regime === 'drfip' ? (r.modalite === 'ulterieur' ? 'DRFIP : montant communiqué ultérieurement' : `DRFIP${r.montant ? ` : ${r.montant}` : ''}`) : r.montant || '';
  return propre({
    numero: String(s.numero || '').trim(), objet: s.objet || '', categorie: libelleCategorie, famille,
    domanialite: s.domanialite || '', lieu: s.lieu?.libelle || (s.parcelle?.section ? `section ${s.parcelle.section} n° ${s.parcelle.numero}` : ''),
    idu: s.parcelle?.idu || '', debut: s.debut || '', fin: s.fin || '', enregistre_le: maintenant.toISOString(),
    autorite: s.autorite || '', nature: s.nature || 'initial', axe: s.axe || '', commune: s.lieu?.commune || s.parcelle?.commune || '',
    redevance, dateSignature: s.dateActe || '', actePrecedent: s.actePrecedent?.numero || '',
  });
}

// Ajoute ou remplace (même n°) en gardant le suivi déjà saisi ; relie l'acte précédent (« nouvelle AOT » pour un
// renouvellement, « modifié par » pour un modificatif). Renvoie le registre à jour.
export function enregistrer(stockage, entree) {
  const e = propre(entree);
  if (!e.numero) throw new Error('Acte sans numéro : non enregistré.');
  const l = lireRegistre(stockage);
  const ancien = l.find(x => x.numero === e.numero);
  const fusion = ancien ? { ...ancien, ...Object.fromEntries(Object.entries(e).filter(([k, v]) => v !== '' || CHAMPS_ACTE.includes(k))) } : e;
  const reste = l.filter(x => x.numero !== e.numero);
  if (fusion.actePrecedent) {
    const p = reste.find(x => x.numero === fusion.actePrecedent);
    if (p && fusion.nature === 'renouvellement') p.nouvelleAOT = fusion.numero;
    if (p && fusion.nature === 'modificatif') p.modifiePar = fusion.numero;
  }
  reste.unshift(fusion);
  if (!ecrire(stockage, reste)) throw new Error('Stockage du navigateur plein ou indisponible : registre non mis à jour.');
  return lireRegistre(stockage);
}
// Champs de suivi d'une ligne (les autres sont ignorés).
export function majSuivi(stockage, numero, suivi) {
  const l = lireRegistre(stockage);
  const e = l.find(x => x.numero === numero);
  if (!e) throw new Error(`Acte n° ${numero} absent du registre.`);
  for (const k of CHAMPS_SUIVI) if (typeof suivi?.[k] === 'string') e[k] = suivi[k].slice(0, LONGS.has(k) ? 2000 : 300);
  if (!ecrire(stockage, l)) throw new Error('Stockage du navigateur plein ou indisponible : suivi non enregistré.');
  return e;
}
// Lignes importées du tableau de suivi : ajoutées, ou fusionnées avec la ligne de même n° (une cellule vide n'efface rien).
export function fusionnerImport(stockage, entrees, { maintenant = new Date() } = {}) {
  const l = lireRegistre(stockage);
  let ajoutes = 0, misAJour = 0;
  for (const x of entrees) {
    const e = propre(x);
    if (!e.numero) continue;
    const ancien = l.find(y => y.numero === e.numero);
    if (ancien) { for (const k of CHAMPS) if (e[k] && !(k === 'autorite' && ancien.autorite)) ancien[k] = e[k]; misAJour++; }
    else { e.enregistre_le = maintenant.toISOString(); e.nature = e.nature || 'initial'; l.push(e); ajoutes++; }
  }
  if (l.length > MAX_REGISTRE) throw new Error(`Registre limité à ${MAX_REGISTRE} actes : import refusé (${l.length}).`);
  if (!ecrire(stockage, l)) throw new Error('Stockage du navigateur plein ou indisponible : import non enregistré.');
  return { ajoutes, misAJour };
}
export function retirer(stockage, numero) {
  const l = lireRegistre(stockage).filter(x => x.numero !== numero);
  ecrire(stockage, l);
  const a = lireActes(stockage); delete a[numero]; ecrireActes(stockage, a);
  return l;
}
export function vider(stockage) { stockage.removeItem(CLE_REGISTRE); stockage.removeItem(CLE_ACTES); }

// Actes complets (saisie entière, bénéficiaire compris), dans ce navigateur seulement : pour « Renouveler » et « Modifier ».
export function lireActes(stockage) {
  try { const o = JSON.parse(stockage.getItem(CLE_ACTES) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
function ecrireActes(stockage, o) { try { stockage.setItem(CLE_ACTES, JSON.stringify(o)); return true; } catch { return false; } }
export function enregistrerActe(stockage, saisie) {
  const n = String(saisie?.numero || '').trim();
  if (!n) return false;
  const o = lireActes(stockage);
  o[n] = saisie;
  const cles = Object.keys(o);
  if (cles.length > MAX_REGISTRE) for (const k of cles.slice(0, cles.length - MAX_REGISTRE)) delete o[k];
  return ecrireActes(stockage, o);
}
export const lireActe = (stockage, numero) => lireActes(stockage)[numero] || null;

// ---------------------------------------------------------------------------------------------------------------
// Alertes d'échéance réglables : 6 mois et 3 mois pour l'État (préavis et demande de renouvellement des actes des DIR),
// 60 jours pour les collectivités. Chaque seuil s'écrit « 6 mois », « 3 mois », « 60 jours », « 1 an ».
// ---------------------------------------------------------------------------------------------------------------
export const REGLAGES_DEFAUT = { etat: '6 mois, 3 mois', autres: '60 jours' };
export function lireSeuils(texte) {
  const r = [];
  for (const m of String(texte ?? '').matchAll(/(\d{1,3})\s*(jours?|j|mois|m|ans?|a)\b/gi)) {
    const n = Number(m[1]); const u = m[2].toLowerCase();
    if (!n) continue;
    const unite = u.startsWith('j') ? 'jours' : u.startsWith('m') ? 'mois' : 'ans';
    r.push({ n, unite, texte: `${n} ${unite === 'ans' ? (n > 1 ? 'ans' : 'an') : unite === 'jours' ? (n > 1 ? 'jours' : 'jour') : 'mois'}` });
  }
  const jours = x => x.n * (x.unite === 'jours' ? 1 : x.unite === 'mois' ? 30.5 : 365);
  return r.sort((a, b) => jours(b) - jours(a)).slice(0, 4);
}
export function lireReglages(stockage) {
  try { const o = JSON.parse(stockage.getItem(CLE_REGLAGES) || 'null'); return { ...REGLAGES_DEFAUT, ...(o && typeof o === 'object' ? Object.fromEntries(['etat', 'autres'].filter(k => typeof o[k] === 'string' && lireSeuils(o[k]).length).map(k => [k, o[k]])) : {}) }; }
  catch { return { ...REGLAGES_DEFAUT }; }
}
export function ecrireReglages(stockage, r) {
  const o = { etat: lireSeuils(r?.etat).length ? r.etat : REGLAGES_DEFAUT.etat, autres: lireSeuils(r?.autres).length ? r.autres : REGLAGES_DEFAUT.autres };
  try { stockage.setItem(CLE_REGLAGES, JSON.stringify(o)); } catch { /* stockage plein */ }
  return o;
}
const limite = (fin, x) => decaler(fin, x.unite === 'jours' ? { jours: -x.n } : x.unite === 'mois' ? { mois: -x.n } : { ans: -x.n });

// État de chaque acte à la date du jour : « échu », « échéance proche » (le plus petit seuil franchi), « en cours »,
// « à venir » ; un acte renouvelé ou modifié par un autre du registre n'alerte plus, un modificatif n'alerte pas.
export function echeances(registre, aujourdhui, reglages = REGLAGES_DEFAUT) {
  const seuils = { etat: lireSeuils(reglages.etat), autres: lireSeuils(reglages.autres) };
  return registre.map(e => {
    if (!dateValide(e.fin) || !dateValide(aujourdhui)) return { ...e, etat: 'inconnu', jours: null, libelle: LIBELLES_ETAT.inconnu };
    const jours = ecartJours(aujourdhui, e.fin);
    if (e.nature === 'modificatif') return { ...e, etat: 'modificatif', jours, libelle: `modifie l’acte n° ${e.actePrecedent || '…'}` };
    if (e.nouvelleAOT) return { ...e, etat: 'renouvele', jours, libelle: `renouvelé par l’acte n° ${e.nouvelleAOT}` };
    if (/archiv/i.test(e.statut)) return { ...e, etat: 'archive', jours, libelle: LIBELLES_ETAT.archive };
    if (jours < 0) return { ...e, etat: 'echu', jours, libelle: LIBELLES_ETAT.echu };
    const franchis = (e.autorite === 'etat' ? seuils.etat : seuils.autres).filter(x => aujourdhui > limite(e.fin, x));
    if (franchis.length) { const x = franchis[franchis.length - 1]; return { ...e, etat: 'proche', jours, seuil: x.texte, libelle: `échéance dans moins de ${x.texte}` }; }
    const etat = dateValide(e.debut) && e.debut > aujourdhui ? 'a_venir' : 'en_cours';
    return { ...e, etat, jours, libelle: LIBELLES_ETAT[etat] };
  }).sort((a, b) => (a.fin || '9999').localeCompare(b.fin || '9999'));
}
export const LIBELLES_ETAT = { echu: 'échu', proche: 'échéance proche', en_cours: 'en cours', a_venir: 'à venir', inconnu: 'date de fin inconnue', renouvele: 'renouvelé', modificatif: 'modificatif', archive: 'archivé' };
export const alertes = (registre, aujourdhui, reglages) => echeances(registre, aujourdhui, reglages).filter(e => e.etat === 'proche');

// Brouillon : la saisie en cours, gardée dans ce navigateur (bénéficiaire compris, qui ne le quitte pas).
export function lireBrouillon(stockage) { try { return JSON.parse(stockage.getItem(CLE_BROUILLON) || 'null'); } catch { return null; } }
// Avec la date de la dernière modification, écrite à la fin ; '' pour un brouillon d'avant le 30/12/2026.
const FIN_DATEE = /,"garde_le":"([^"]*)"\}$/;
export function ecrireBrouillon(stockage, s) {
  try {
    const texte = JSON.stringify(s), avant = stockage.getItem(CLE_BROUILLON) || '';
    if (avant.replace(FIN_DATEE, '}') !== texte) stockage.setItem(CLE_BROUILLON, `${texte.slice(0, -1)},"garde_le":"${new Date().toISOString()}"}`);
  } catch { /* stockage plein */ }
}
export function dateDuBrouillon(stockage) {
  try { const d = FIN_DATEE.exec(stockage.getItem(CLE_BROUILLON) || '')?.[1]; return d && !Number.isNaN(Date.parse(d)) ? new Date(d).toLocaleDateString('fr-FR') : ''; } catch { return ''; }
}
export function effacerBrouillon(stockage) { stockage.removeItem(CLE_BROUILLON); }
