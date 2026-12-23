// Maquette « Rédiger et publier un arrêté de voirie » : brouillon du parcours, gardé dans le navigateur (localStorage),
// et n° proposé. Rien ne quitte le navigateur.
// Pur à l'injection du stockage près (un objet { getItem, setItem, removeItem }) : les essais lui passent un faux stockage.
import { normaliserSaisie } from './modeles.mjs';
import { cleNum } from './regles.mjs';

export const CLE_BROUILLON = 'infrabox-publication-arretes-brouillon-v1';
// Un brouillon par commune (23/12/2026) ; Pertuis garde la clé d'avant : ses brouillons se reprennent.
export const cleBrouillon = insee => (!insee || insee === '84089' ? CLE_BROUILLON : `${CLE_BROUILLON}-${insee}`);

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

// Brouillon repris (versions 1 et 2 de la saisie), complété des champs absents ; null s'il est abîmé.
export function lireBrouillon(stockage, cle = CLE_BROUILLON) {
  try { return normaliserSaisie(JSON.parse(stockage.getItem(cle) || 'null')); } catch { return null; }
}
// Rend true si le brouillon est gardé ; 'sans-images' s'il ne l'est que sans les images jointes d'un arrêté de l'État
// (lot « fond », 22/12/2026 : stockage du navigateur trop petit ; le projet .json, lui, les garde) ; false sinon.
export function ecrireBrouillon(stockage, s, cle = CLE_BROUILLON) {
  try { stockage.setItem(cle, JSON.stringify(s)); return true; } catch { /* stockage plein */ }
  if (s?.exploitation?.annexes?.length) {
    try { stockage.setItem(cle, JSON.stringify({ ...s, exploitation: { ...s.exploitation, annexes: [] } })); return 'sans-images'; } catch { /* plein, même sans images */ }
  }
  return false;
}
export function effacerBrouillon(stockage, cle = CLE_BROUILLON) { stockage.removeItem(cle); }

// N° proposé pour un nouvel acte : MAQ-<année>-<rang sur 3 chiffres>, le premier qui n'est pas déjà pris (n° relevés).
// Fictif : la numérotation réelle est celle du registre de la commune.
export function prochainNumero(annee, pris = new Set()) {
  const l = new Set([...pris].map(cleNum));
  for (let i = 1; i < 1000; i++) {
    const n = `MAQ-${annee}-${String(i).padStart(3, '0')}`;
    if (!l.has(cleNum(n))) return n;
  }
  return `MAQ-${annee}-${Date.now()}`;
}
