// Maquette « Rédiger et publier un arrêté de voirie » : registre public SIMULÉ, gardé dans le navigateur (localStorage).
// Rien n'est mis en ligne : le registre n'existe que dans ce navigateur, et s'efface avec ses données.
// Pur à l'injection du stockage près (un objet { getItem, setItem, removeItem }) : les essais lui passent un faux stockage.
import { ajouterMois } from './modeles.mjs';
import { cleNum } from './regles.mjs';

export const CLE_REGISTRE = 'infrabox-publication-arretes-registre-v1';
export const CLE_BROUILLON = 'infrabox-publication-arretes-brouillon-v1';

// Stockage du navigateur s'il est utilisable, sinon une mémoire (navigation privée stricte, stockage plein…).
export function stockageNavigateur() {
  try {
    const s = globalThis.localStorage;
    s.setItem('infrabox-essai', '1');
    s.removeItem('infrabox-essai');
    return s;
  } catch {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), memoire: true };
  }
}

export function lire(stockage) {
  try {
    const l = JSON.parse(stockage.getItem(CLE_REGISTRE) || '[]');
    return Array.isArray(l) ? l.filter(e => e && typeof e === 'object' && e.numero && e.mis_en_ligne_le) : [];
  } catch { return []; }
}
function ecrire(stockage, l) { stockage.setItem(CLE_REGISTRE, JSON.stringify(l)); }

/**
 * Publie (simulation) : range l'entrée dans le registre, marque les actes du registre qu'elle abroge.
 * entree : { numero, intitule, type, nature, voies: [noms], periode_texte, signataire, abroge: [n°], export, releve }
 * maintenant : date ISO complète (horodatage de la mise en ligne simulée).
 */
export function publier(stockage, entree, maintenant) {
  const l = lire(stockage);
  if (l.some(e => cleNum(e.numero) === cleNum(entree.numero))) throw new Error(`Le n° ${entree.numero} est déjà dans le registre de la maquette.`);
  const jour = maintenant.slice(0, 10);
  const e = { ...entree, mis_en_ligne_le: maintenant, en_ligne_au_moins_jusqu_au: ajouterMois(jour, 2), abroge_par: null };
  const abroges = new Set((entree.abroge || []).map(cleNum));
  for (const x of l) if (abroges.has(cleNum(x.numero)) && !x.abroge_par) x.abroge_par = { numero: entree.numero, le: maintenant };
  l.push(e);
  ecrire(stockage, l);
  return e;
}

// Retire une entrée de la maquette (et rend leur état aux actes qu'elle abrogeait).
export function retirer(stockage, numero) {
  const l = lire(stockage).filter(e => cleNum(e.numero) !== cleNum(numero));
  for (const x of l) if (x.abroge_par && cleNum(x.abroge_par.numero) === cleNum(numero)) x.abroge_par = null;
  ecrire(stockage, l);
  return l;
}

export function vider(stockage) { stockage.removeItem(CLE_REGISTRE); }

// N° proposé pour le prochain acte : MAQ-<année>-<rang sur 3 chiffres>, le premier libre.
export function prochainNumero(stockage, annee, pris = new Set()) {
  const l = new Set([...lire(stockage).map(e => cleNum(e.numero)), ...[...pris].map(cleNum)]);
  for (let i = 1; i < 1000; i++) {
    const n = `MAQ-${annee}-${String(i).padStart(3, '0')}`;
    if (!l.has(cleNum(n))) return n;
  }
  return `MAQ-${annee}-${Date.now()}`;
}

// État d'une entrée du registre à une date : abrogé, à venir, en vigueur, échu (temporaire dont la fin est passée).
export function etatEntree(e, aujourdhui) {
  if (e.abroge_par) return { etat: 'abrogé', detail: `par le n° ${e.abroge_par.numero}` };
  const r = e.releve || {};
  if (r.debut && r.debut > aujourdhui) return { etat: 'à venir', detail: `à partir du ${r.debut.split('-').reverse().join('/')}` };
  if (r.type === 'temporaire' && r.fin && r.fin < aujourdhui) return { etat: 'échu', detail: `fin le ${r.fin.split('-').reverse().join('/')}` };
  return { etat: 'en vigueur', detail: r.type === 'temporaire' && r.fin ? `jusqu'au ${r.fin.split('-').reverse().join('/')}` : 'permanent' };
}

// Brouillon du parcours
export function lireBrouillon(stockage) {
  try { const b = JSON.parse(stockage.getItem(CLE_BROUILLON) || 'null'); return b && typeof b === 'object' && b.version === 1 ? b : null; } catch { return null; }
}
export function ecrireBrouillon(stockage, s) { try { stockage.setItem(CLE_BROUILLON, JSON.stringify(s)); } catch { /* stockage plein : le brouillon n'est pas gardé */ } }
export function effacerBrouillon(stockage) { stockage.removeItem(CLE_BROUILLON); }
