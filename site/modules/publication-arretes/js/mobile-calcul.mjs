// Rédaction d'un arrêté au téléphone (passe mobile, lot 4, 16/12/2026) : fonctions pures, sans DOM, essayées par
// outils/essais-modules-mobile.mjs. Rien ici ne touche au texte de l'acte ni aux contrôles : on lit leurs comptes.

// Comptes des contrôles → pastille de la barre d'action : le plus grave d'abord, libellé complet pour les lecteurs d'écran.
export function resumeControles(n = {}) {
  const b = Number(n.bloquant) || 0, v = Number(n['à vérifier']) || 0, i = Number(n.information) || 0;
  const pl = (k, mot) => `${k} ${mot}${k > 1 ? 's' : ''}`;
  const libelle = `Contrôles : ${pl(b, 'bloquant')}, ${v} à vérifier, ${pl(i, 'information')}. Ouvrir la liste.`;
  if (b) return { texte: pl(b, 'bloquant'), classe: 'ib-bloquant', libelle };
  if (v) return { texte: `${v} à vérifier`, classe: 'ib-verifier', libelle };
  return { texte: 'Contrôles', classe: 'ib-ok', libelle };
}

// Lit un compteur affiché (« 2 bloquants », « 0 à vérifier ») ; 0 si illisible.
export function lireCompte(texte) {
  const m = /(\d+)/.exec(String(texte || ''));
  return m ? Number(m[1]) : 0;
}

// État de chaque étape pour la feuille « Étapes » : 'bloque' si un contrôle bloquant la vise, 'fait' si elle est passée.
export function etatsEtapes(nb, ouverte, bloquees = []) {
  const b = new Set(bloquees.map(Number));
  return Array.from({ length: nb }, (_, k) => (b.has(k + 1) ? 'bloque' : k + 1 < ouverte ? 'fait' : ''));
}

// Libellé de l'action principale : « Suivant » jusqu'à l'avant-dernière étape, « Télécharger » à la dernière.
export function actionPrincipale(etape, derniere) {
  return etape >= derniere ? { libelle: 'Télécharger', role: 'produits' } : { libelle: 'Suivant', role: 'suivant' };
}
