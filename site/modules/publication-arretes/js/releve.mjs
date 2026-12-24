// Relevé de ce qu'un schéma de signalisation pose (24/12/2026), pour l'outil « Matériel de balisage » (modules/materiel/).
//
// Chaque fonction qui dessine un panneau, une barrière, un feu ou un véhicule le note ici AU MOMENT où elle le dessine :
// il n'existe donc pas de seconde liste, qui finirait par dire autre chose que le dessin. Sans relevé en cours, rien n'est
// noté et rien ne change ; dans tous les cas le SVG est le même, à l'octet près (outils/essais-materiel.mjs).
//
// Une note : { code, valeur?, facultatif?, sens?, rep?, porte?, mat?, fin?, symbole? }
//   valeur      ce qui est écrit dessus (« 50 », « 200 m », « ROUTE BARRÉE ») ;
//   facultatif  le dessin l'étoile : « selon le besoin » ;
//   sens        'oppose' (sens d'en face), 'autre' (autre rue, autre branche, bretelle) ; absent : le sens du chantier ;
//   rep         répétition à gauche, sur le terre-plein ;
//   fin         barrière K2 qui marque la fin du chantier (une seule), et non un barrage en travers de la voie ;
//   porte       porté par un véhicule : ni pied ni lest ;
//   mat         numéro du support, quand deux panneaux sont dessinés sur le même ;
//   symbole     cônes, balises, marquage : le dessin en montre une ligne, pas le nombre. Ne jamais les compter.
let notes = null, contexte = {}, silence = 0, mats = 0;

const pendant = (avant, faire, apres) => { avant(); try { return faire(); } finally { apres(); } };
export function relever(dessiner) {
  const garde = [notes, contexte, silence, mats], pris = [];
  return pendant(() => { notes = pris; contexte = {}; silence = 0; mats = 0; }, () => { dessiner(); return pris; }, () => { [notes, contexte, silence, mats] = garde; });
}
export function noter(code, plus = {}) { if (notes && !silence) notes.push({ code, ...contexte, ...plus }); }
// Ce que f dessine n'est pas noté : vue agrandie d'un panneau déjà compté, signe pris à l'intérieur d'un autre.
export const enSilence = f => pendant(() => { silence++; }, f, () => { silence--; });
// Ce que f dessine porte ces mentions, en plus de celles du bloc où il se trouve.
export function avec(mentions, f) { const c = contexte; return pendant(() => { contexte = { ...c, ...mentions }; }, f, () => { contexte = c; }); }
export const surUnMat = f => avec({ mat: ++mats }, f);
export const finDeChantier = f => avec({ fin: true }, f);
// « ROUTE BARRÉE » dessiné juste au-dessus du B0 ou du B1 : un seul mât pour les deux.
export function empiler(f) {
  const debut = notes ? notes.length : 0, r = f();
  if (notes && !silence) notes.slice(debut).forEach((n, i, l) => { const s = l[i + 1]; if (n.code === 'KC1' && (s?.code === 'B0' || s?.code === 'B1')) n.mat = s.mat = ++mats; });
  return r;
}
// Mentions lues dans l'étiquette écrite à côté du panneau : « B14* » (selon le besoin), « AK5 ↓ » (sens opposé), « AK17 → » (autre branche).
export const selon = (etiquette, f) => avec({ ...(/\*/.test(etiquette) ? { facultatif: true } : {}), ...(/↓/.test(etiquette) ? { sens: 'oppose' } : /[←→]/.test(etiquette) ? { sens: 'autre' } : {}) }, f);

// Fonction de dessin qui se note : compte('KC1', dessin, (x, y, texte) => ({ valeur: texte })). Un signe dessiné avec un autre ne compte pas.
export const compte = (code, f, lire) => (...a) => { noter(code, lire?.(...a)); return enSilence(() => f(...a)); };
// Table { code: dessin } ; lire : { code: (…) => mentions } ; un même panneau en deux dessins garde un seul code (alias).
export const comptes = (table, { lire = {}, alias = {} } = {}) => Object.fromEntries(Object.entries(table).map(([c, f]) => [c, compte(alias[c] || c, f, lire[c])]));
export const texte = x => ({ valeur: [].concat(x).filter(Boolean).join(' ') });
