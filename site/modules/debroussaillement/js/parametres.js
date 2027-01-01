// La base des arrêtés et le paramétrage de l'utilisateur.
// Les valeurs de l'utilisateur sont gardées dans le navigateur (localStorage), département par département ;
// elles s'exportent et s'importent en JSON. La base d'origine (donnees/arretes.json) n'est jamais modifiée.

import { CATEGORIES, BORNES, largeurArrete } from './moteur.js';

const CLE_STOCKAGE = 'infrabox.debroussaillement.parametrage.v1';
let BASE = null;

export async function chargerBase(url = 'donnees/arretes.json') {
  if (BASE) return BASE;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`La liste des arrêtés ne se charge pas (erreur ${r.status}). Rechargez la page.`);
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

// I8 : une saisie hors bornes est refusée (exception au message clair), jamais enregistrée.
const dansBornes = (v, [a, b]) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
export function verifierLargeur(v) {
  if (v === null || v === undefined) return;
  if (!dansBornes(v, BORNES.largeur)) throw new Error(`Largeur refusée : ${v} m. Elle doit être comprise entre 0 et 20 m `
    + '(plafond de L134-10 ; les bandes supplémentaires de l’al. 3 ne sont pas calculées).');
}
export function verifierRayon(v) {
  if (v === undefined) return;
  if (!dansBornes(v, BORNES.rayon)) throw new Error(`Rayon refusé : ${v} m. Il doit être compris entre 50 m (loi) et 200 m.`);
}
export function enregistrerLargeur(dep, cat, valeur) {
  verifierLargeur(valeur);
  const s = lireStock();
  const d = s.departements[dep] || (s.departements[dep] = { largeurs: {} });
  if (valeur === undefined) delete d.largeurs[cat]; else d.largeurs[cat] = valeur;
  d.modifie_le = new Date().toISOString();
  ecrireStock(s);
}
export function enregistrerRayon(dep, valeur) {
  verifierRayon(valeur);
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

// Niveau de zone (sensibilité du massif, classe, aléa…) choisi pour une commune (I3).
export function niveauZone(dep, insee) {
  const f = fiche(dep);
  const n = surcharges(dep).niveaux?.[insee];
  if (n && f?.zones?.niveaux?.some(x => x.id === n)) return n;
  return f?.zones?.defaut || null;
}
export function enregistrerNiveau(dep, insee, niveau) {
  const s = lireStock();
  const d = s.departements[dep] || (s.departements[dep] = { largeurs: {} });
  d.niveaux = d.niveaux || {};
  if (niveau) d.niveaux[insee] = niveau; else delete d.niveaux[insee];
  ecrireStock(s);
}

// Largeurs effectives : celle de l'utilisateur si elle existe, sinon celle de l'arrêté (au niveau de zone choisi),
// sinon null.
export function largeursEffectives(dep, insee) {
  const f = fiche(dep), u = surcharges(dep);
  const niv = niveauZone(dep, insee);
  const res = {};
  for (const c of CATEGORIES) {
    const arrete = f ? largeurArrete(f, c, niv) : null;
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
    throw new Error("Ce fichier ne contient pas de largeurs enregistrées depuis cette page.");
  }
  const propre = { version: 1, departements: {}, options: j.options || {} };
  const refus = [];
  for (const [dep, d] of Object.entries(j.departements)) {
    const largeurs = {};
    for (const c of CATEGORIES) {
      if (!d.largeurs || !(c in d.largeurs)) continue;
      const v = d.largeurs[c];
      if (v === null || dansBornes(v, BORNES.largeur)) largeurs[c] = v;
      else refus.push(`${dep} ${c} = ${v}`);
    }
    const niveaux = {};
    for (const [insee, n] of Object.entries(d.niveaux || {})) if (/^\d[\dAB]\d{3}$/.test(insee) && typeof n === 'string') niveaux[insee] = n;
    if (d.rayon !== undefined && !dansBornes(d.rayon, BORNES.rayon)) refus.push(`${dep} rayon = ${d.rayon}`);
    propre.departements[dep] = { largeurs, ...(dansBornes(d.rayon, BORNES.rayon) ? { rayon: d.rayon } : {}),
      ...(Object.keys(niveaux).length ? { niveaux } : {}) };
  }
  ecrireStock(propre);
  return { n: Object.keys(propre.departements).length, refus };
}
