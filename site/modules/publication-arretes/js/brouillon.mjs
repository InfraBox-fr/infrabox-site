// Maquette « Rédiger et publier un arrêté de voirie » : brouillon du parcours, gardé dans le navigateur (localStorage),
// et n° proposé. Rien ne quitte le navigateur.
// Pur à l'injection du stockage près (un objet { getItem, setItem, removeItem }) : les essais lui passent un faux stockage.
import { normaliserSaisie, nouvelleSaisie, modele, estEtat, periodeTexte, dateCourte } from './modeles.mjs';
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
  try { const { garde_le, ...b } = JSON.parse(stockage.getItem(cle) || 'null'); return normaliserSaisie(b); } catch { return null; }
}
// La date de la dernière modification est écrite à la fin du brouillon ; '' pour un brouillon d'avant le 30/12/2026.
const FIN_DATEE = /,"garde_le":"([^"]*)"\}$/;
export function dateDuBrouillon(stockage, cle = CLE_BROUILLON) {
  try { const d = FIN_DATEE.exec(stockage.getItem(cle) || '')?.[1]; return d && !Number.isNaN(Date.parse(d)) ? new Date(d).toLocaleDateString('fr-FR') : ''; } catch { return ''; }
}
function texteDate(stockage, cle, s) {
  const texte = JSON.stringify(s); let avant = '';
  try { avant = stockage.getItem(cle) || ''; } catch { /* stockage fermé */ }
  return avant.replace(FIN_DATEE, '}') === texte ? avant : `${texte.slice(0, -1)},"garde_le":"${new Date().toISOString()}"}`;
}
// L'agent a-t-il commencé cet acte ? Tout ce qui diffère d'une saisie neuve compte, n° choisi compris. « neuve » : celle
// de la page (profil du service routier compris).
const memeOrdre = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
export function brouillonCommence(b, neuve = nouvelleSaisie(null, { autorite: b?.autorite })) {
  if (!b) return false;
  const net = x => memeOrdre({ ...normaliserSaisie(JSON.parse(JSON.stringify(x))), numero: '', verifie: false });
  return !/^(MAQ-\d{4}-\d+)?$/.test(String(b.numero || '')) || net(b) !== net(neuve);
}
// Ce que contient le brouillon, en une ligne : modèle, voies ou routes, dates, jours et heures.
export function resumeBrouillon(b) {
  const m = modele(b.modele), etat = estEtat(b);
  const lieux = (etat ? (b.exploitation?.routes || []).map(r => r.route) : (b.voies || []).map(v => v.nom)).filter(Boolean);
  const p = b.periode || {}, daté = [p.debut, p.fin, ...(p.dates || [])].some(d => dateCourte(d) !== '—');
  return [m ? m.libelle : 'modèle pas encore choisi',
    lieux.length ? `${lieux.slice(0, 2).join(', ')}${lieux.length > 2 ? ` et ${lieux.length - 2} autre${lieux.length > 3 ? 's' : ''}` : ''}` : `aucune ${etat ? 'route' : 'voie'}`,
    daté ? periodeTexte(b) : ''].filter(Boolean).join(' ; ');
}
// Rend true si le brouillon est gardé ; 'sans-images' s'il ne l'est que sans les images jointes d'un arrêté de l'État
// (lot « fond », 22/12/2026 : stockage du navigateur trop petit ; le projet .json, lui, les garde) ; false sinon.
export function ecrireBrouillon(stockage, s, cle = CLE_BROUILLON) {
  try { stockage.setItem(cle, texteDate(stockage, cle, s)); return true; } catch { /* stockage plein */ }
  if (s?.exploitation?.annexes?.length) {
    try { stockage.setItem(cle, texteDate(stockage, cle, { ...s, exploitation: { ...s.exploitation, annexes: [] } })); return 'sans-images'; } catch { /* plein, même sans images */ }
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
