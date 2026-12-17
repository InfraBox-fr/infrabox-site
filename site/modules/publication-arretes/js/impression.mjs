// Fin de l'impression de l'acte (« PDF de l'acte »), correctif du 17/12/2026 après l'essai sur iPhone.
// Sur Safari iOS, window.print() ne bloque pas et « afterprint » peut arriver avant que la feuille d'impression ait
// produit le PDF : défaire la mise en page de l'acte à ce moment-là imprimait toute la page. On ne la défait donc
// qu'au premier geste de l'utilisateur revenu sur la page (toucher, clic, touche, molette) : pendant la feuille
// d'impression du système, la page ne reçoit aucun geste. Au bureau, l'écran ne change pas entre-temps (la zone
// d'impression n'est visible qu'à l'impression). Sans DOM propre : essayé par outils/essais-modules-mobile.mjs.

export const GESTES_DE_RETOUR = ['pointerdown', 'touchstart', 'keydown', 'wheel'];

// Appelle nettoyer() une seule fois, au premier geste reçu par cible (document), puis retire ses écouteurs.
// Rend une fonction qui fait le nettoyage tout de suite (avant une nouvelle impression, par exemple).
export function nettoyerAuRetour(cible, nettoyer, gestes = GESTES_DE_RETOUR) {
  let fait = false;
  const fin = () => {
    if (fait) return;
    fait = true;
    for (const g of gestes) cible.removeEventListener(g, fin, true);
    nettoyer();
  };
  for (const g of gestes) cible.addEventListener(g, fin, { capture: true, passive: true });
  return fin;
}
