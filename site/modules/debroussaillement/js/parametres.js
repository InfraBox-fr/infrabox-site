// La base des arrêtés et le paramétrage de l'utilisateur.
// Les valeurs de l'utilisateur sont gardées dans le navigateur (localStorage), département par département ;
// elles s'exportent et s'importent en JSON. La base d'origine (donnees/arretes.json) n'est jamais modifiée.

import { CATEGORIES } from './moteur.js';

const CLE_STOCKAGE = 'infrabox.debroussaillement.parametrage.v1';
let BASE = null;

export async function chargerBase(url = 'donnees/arretes.json') {
  if (BASE) return BASE;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Base des arrêtés illisible (HTTP ${r.status})`);
  BASE = await r.json();
  return BASE;
}

export const fiche = dep => (BASE && BASE.departements[dep]) || null;

function lireStock() {
  try { return JSON.parse(localStorage.getItem(CLE_STOCKAGE)) || { version: 1, departements: {}, options: {} }; } catch { return { version: 1, departements: {}, options: {} }; }
}
function ecrireStock(s) { try { localStorage.setItem(CLE_STOCKAGE, JSON.stringify(s)); } catch { /* navigation privée */ } }

// Surcharges de l'utilisateur pour un département : { largeurs: {cat: nombre|null}, rayon, note }
export const surcharges = dep => lireStock().departements[dep] || { largeurs: {} };

export function enregistrerLargeur(dep, cat, valeur) {
  const s = lireStock();
  const d = s.departements[dep] || (s.departements[dep] = { largeurs: {} });
  if (valeur === undefined) delete d.largeurs[cat]; else d.largeurs[cat] = valeur;
  d.modifie_le = new Date().toISOString();
  ecrireStock(s);
}
export function enregistrerRayon(dep, valeur) {
  const s = lireStock();
  const d = s.departements[dep] || (s.departements[dep] = { largeurs: {} });
  if (valeur === undefined) delete d.rayon; else d.rayon = valeur;
  ecrireStock(s);
}
export function reinitialiser(dep) {
  const s = lireStock();
  delete s.departements[dep];
  ecrireStock(s);
}
export const options = () => lireStock().options || {};
export function enregistrerOptions(o) { const s = lireStock(); s.options = o; ecrireStock(s); }

// Largeurs effectives : celle de l'utilisateur si elle existe, sinon celle de l'arrêté, sinon null.
export function largeursEffectives(dep) {
  const f = fiche(dep), u = surcharges(dep);
  const res = {};
  for (const c of CATEGORIES) {
    const arrete = f ? f.largeurs[c].largeur_m : null;
    const perso = Object.prototype.hasOwnProperty.call(u.largeurs, c) ? u.largeurs[c] : undefined;
    res[c] = { valeur: perso !== undefined ? perso : arrete, arrete, perso, source: perso !== undefined ? 'utilisateur' : (arrete !== null ? 'arrêté' : 'inconnue') };
  }
  return res;
}
export function rayonEffectif(dep) {
  const f = fiche(dep), u = surcharges(dep);
  return u.rayon !== undefined ? u.rayon : (f && f.rayon_constructions_m) || 50;
}

export function exporterParametrage() {
  const s = lireStock();
  return JSON.stringify({ format: 'infrabox-debroussaillement-parametrage', version: 1, exporte_le: new Date().toISOString(),
    base_consolidee_le: BASE?.meta?.consolide_le, ...s }, null, 1);
}
export function importerParametrage(texte) {
  const j = JSON.parse(texte);
  if (j.format !== 'infrabox-debroussaillement-parametrage' || typeof j.departements !== 'object') {
    throw new Error("Ce fichier n'est pas un paramétrage du module de débroussaillement.");
  }
  const propre = { version: 1, departements: {}, options: j.options || {} };
  for (const [dep, d] of Object.entries(j.departements)) {
    const largeurs = {};
    for (const c of CATEGORIES) {
      if (!d.largeurs || !(c in d.largeurs)) continue;
      const v = d.largeurs[c];
      if (v === null || (typeof v === 'number' && v >= 0 && v <= 100)) largeurs[c] = v;
    }
    propre.departements[dep] = { largeurs, ...(typeof d.rayon === 'number' ? { rayon: d.rayon } : {}) };
  }
  ecrireStock(propre);
  return Object.keys(propre.departements).length;
}
