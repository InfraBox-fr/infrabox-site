// Maquette « Occupation du domaine public » (AOT) : petit registre local des actes rédigés, et brouillon.
// Tout reste dans le navigateur (localStorage) : rien n'est envoyé à un serveur. Le registre ne garde ni le nom du
// bénéficiaire ni aucune donnée personnelle : n°, objet, catégorie, emplacement, dates, forme.
// Pur à l'injection du stockage près (objet { getItem, setItem, removeItem }) : les essais passent un faux stockage.
import { dateValide, ecartJours } from './modeles.mjs';

export const CLE_REGISTRE = 'infrabox-aot-registre-v1';
export const CLE_BROUILLON = 'infrabox-aot-brouillon-v1';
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

const CHAMPS = ['numero', 'objet', 'categorie', 'famille', 'domanialite', 'lieu', 'idu', 'debut', 'fin', 'enregistre_le'];
const propre = e => Object.fromEntries(CHAMPS.map(k => [k, typeof e?.[k] === 'string' ? e[k].slice(0, 300) : '']));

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
  return propre({
    numero: String(s.numero || '').trim(), objet: s.objet || '', categorie: libelleCategorie, famille,
    domanialite: s.domanialite || '', lieu: s.lieu?.libelle || (s.parcelle?.section ? `section ${s.parcelle.section} n° ${s.parcelle.numero}` : ''),
    idu: s.parcelle?.idu || '', debut: s.debut || '', fin: s.fin || '', enregistre_le: maintenant.toISOString(),
  });
}

// Ajoute ou remplace (même n°) ; renvoie le registre à jour.
export function enregistrer(stockage, entree) {
  const e = propre(entree);
  if (!e.numero) throw new Error('Acte sans numéro : non enregistré.');
  const l = lireRegistre(stockage).filter(x => x.numero !== e.numero);
  l.unshift(e);
  if (!ecrire(stockage, l)) throw new Error('Stockage du navigateur plein ou indisponible : registre non mis à jour.');
  return lireRegistre(stockage);
}
export function retirer(stockage, numero) {
  const l = lireRegistre(stockage).filter(x => x.numero !== numero);
  ecrire(stockage, l);
  return l;
}
export function vider(stockage) { stockage.removeItem(CLE_REGISTRE); }

// État de chaque acte à la date du jour : « échu », « échéance proche » (moins de 60 jours), « en cours », « à venir ».
export function echeances(registre, aujourdhui) {
  return registre.map(e => {
    if (!dateValide(e.fin) || !dateValide(aujourdhui)) return { ...e, etat: 'inconnu', jours: null };
    const jours = ecartJours(aujourdhui, e.fin);
    const etat = jours < 0 ? 'echu' : jours < SEUIL_ECHEANCE_JOURS ? 'proche' : dateValide(e.debut) && e.debut > aujourdhui ? 'a_venir' : 'en_cours';
    return { ...e, etat, jours };
  }).sort((a, b) => (a.fin || '9999').localeCompare(b.fin || '9999'));
}
export const LIBELLES_ETAT = { echu: 'échu', proche: 'échéance dans moins de 60 jours', en_cours: 'en cours', a_venir: 'à venir', inconnu: 'date de fin inconnue' };
export const alertes = (registre, aujourdhui) => echeances(registre, aujourdhui).filter(e => e.etat === 'proche');

// Export CSV (séparateur « ; », guillemets doublés), pour le tableur de la collectivité.
export function registreCSV(registre, aujourdhui) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lignes = [['n°', 'objet', 'catégorie', 'forme', 'domanialité', 'emplacement', 'parcelle (IDU)', 'début', 'fin', 'état'].map(q).join(';')];
  for (const e of echeances(registre, aujourdhui)) lignes.push([e.numero, e.objet, e.categorie, e.famille, e.domanialite, e.lieu, e.idu, e.debut, e.fin, LIBELLES_ETAT[e.etat]].map(q).join(';'));
  return '﻿' + lignes.join('\r\n') + '\r\n';
}

// Brouillon : la saisie en cours, gardée dans ce navigateur (bénéficiaire compris, qui ne le quitte pas).
export function lireBrouillon(stockage) { try { return JSON.parse(stockage.getItem(CLE_BROUILLON) || 'null'); } catch { return null; } }
export function ecrireBrouillon(stockage, s) { try { stockage.setItem(CLE_BROUILLON, JSON.stringify(s)); } catch { /* stockage plein */ } }
export function effacerBrouillon(stockage) { stockage.removeItem(CLE_BROUILLON); }
