// InfraTrafic au téléphone (passe mobile, lot 4, 16/12/2026) : fonctions pures, sans DOM, essayées par
// les essais des modules au téléphone. Elles ne changent aucun résultat du calcul : elles choisissent une taille de dessin
// et classent pour l'affichage les créneaux que le moteur a déjà évalués.

// I2 : taille du dessin d'un graphique. Sous 1 024 px, le dessin prend la largeur réelle affichée (une unité = un px
// CSS), si bien que les textes de 12 unités font 12 px à l'écran quelle que soit la largeur ; au bureau, ou si la
// largeur n'est pas encore connue (graphique masqué), on garde la taille d'origine.
export function dimensionsGraphe(largeurAffichee, { largeur, hauteur, hauteurMin = 0 }, etroit) {
  const l = Math.round(Number(largeurAffichee) || 0);
  if (!etroit || l < 120) return { largeur, hauteur, pasHeures: 3, tailleTexte: null };
  const h = Math.max(hauteurMin, Math.round((l * hauteur) / largeur));
  return { largeur: l, hauteur: h, pasHeures: l < 480 ? 6 : 3, tailleTexte: 12 };
}

const RANG = { recommande: 0, limite: 1, deconseille: 2 };
export const LIBELLES_STATUT = { recommande: 'gêne faible', limite: 'gêne sensible', deconseille: 'gêne forte' };
const JOUR = 24 * 60;
const ecart = (a, b) => { const d = Math.abs(a - b) % JOUR; return Math.min(d, JOUR - d); };

// I4 : les n meilleurs créneaux de la frise du moteur, pour une liste au téléphone. Ordre : la gêne (faible, sensible,
// forte), puis le retard le plus long, la file la plus longue, l'attente la plus longue (plus petits d'abord), puis le
// plus proche de l'horaire prévu. Les créneaux et leurs statuts sont ceux du moteur, inchangés.
export function meilleursCreneaux(creneaux, prevuDebut = null, n = 3) {
  if (!Array.isArray(creneaux)) return [];
  const p = Number.isFinite(prevuDebut) ? prevuDebut : null;
  const v = (x, k) => (Number.isFinite(x[k]) ? x[k] : Infinity);
  return creneaux.filter(x => x && Number.isFinite(x.debut) && x.statut in RANG)
    .map((x, i) => ({ x, i }))
    .sort((a, b) => RANG[a.x.statut] - RANG[b.x.statut] || v(a.x, 'retard_max_min') - v(b.x, 'retard_max_min')
      || v(a.x, 'file_max_m') - v(b.x, 'file_max_m') || v(a.x, 'attente_max_s') - v(b.x, 'attente_max_s')
      || (p === null ? 0 : ecart(a.x.debut, p) - ecart(b.x.debut, p)) || a.i - b.i)
    .slice(0, n).map(({ x }) => x);
}

// « 9 h 30 → 18 h 30 » (début, et fin = début + durée, passé minuit compris)
export const heureMin = (min) => `${Math.floor(((min % JOUR) + JOUR) % JOUR / 60)} h ${String(((min % 60) + 60) % 60).padStart(2, '0')}`;
export function libelleCreneau(debut, dureeMin) {
  return `${heureMin(debut)} → ${heureMin(debut + (Number(dureeMin) || 0))}`;
}
