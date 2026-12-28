// Calculs de la page de suivi (28/12/2026) : semaines, communes différentes, outils. Sans page ni réseau (outils/essais-mesure.mjs).
// `jours` vient de /api/suivi : {"2026-12-28": {visite: 12, "territoire:commune:84089": 3, "ouvert:aot": 2, "fini:aot": 1…}}.

const JOUR = 24 * 3600 * 1000;
export const lundiDe = (jour) => { const t = Date.parse(jour); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * JOUR).toISOString().slice(0, 10); };
export const plusJours = (jour, n) => new Date(Date.parse(jour) + n * JOUR).toISOString().slice(0, 10);
const somme = (jours, fait) => Object.values(jours).reduce((n, t) => n + (t[fait] ?? 0), 0);

/** Codes différents d'une sorte de territoire (« commune » par défaut ; null : tous), et combien de fois chacun. */
export function territoires(jours, sorte = "commune") {
  const n = new Map();
  for (const t of Object.values(jours)) for (const [f, x] of Object.entries(t)) if (f.startsWith(sorte ? `territoire:${sorte}:` : "territoire:")) { const c = f.slice(sorte ? 12 + sorte.length : 11); n.set(c, (n.get(c) ?? 0) + x); }
  return n;
}
/** Une ligne par semaine, du premier jour compté à aujourd'hui, semaines vides comprises. */
export function parSemaine(jours, aujourdhui) {
  const dates = Object.keys(jours).sort(); if (!dates.length) return [];
  const lignes = [];
  for (let l = lundiDe(dates[0]); l <= aujourdhui; l = plusJours(l, 7)) {
    const fin = plusJours(l, 6), siens = Object.fromEntries(dates.filter((d) => d >= l && d <= fin).map((d) => [d, jours[d]]));
    lignes.push({ lundi: l, finie: fin < aujourdhui, visites: somme(siens, "visite"), communes: territoires(siens).size, partages: somme(siens, "partage"), arrivees: somme(siens, "arrivee_partage") });
  }
  return lignes;
}
/** Outils : ouverts, menés au bout ; le plus utile en haut. */
export function outils(jours) {
  const n = new Map();
  for (const t of Object.values(jours)) for (const [f, x] of Object.entries(t)) { const m = /^(ouvert|fini):(.+)$/.exec(f); if (m) { const o = n.get(m[2]) ?? { id: m[2], ouvert: 0, fini: 0 }; o[m[1]] += x; n.set(m[2], o); } }
  return [...n.values()].sort((a, b) => b.fini - a.fini || b.ouvert - a.ouvert);
}
/** Le palier atteint : 0 (moins de 100 communes), 1 (100 à 499, ou 500 sans hausse) ou 2 (500 ou plus, et en hausse). En hausse : les quatre dernières semaines finies dépassent les quatre d'avant. */
export function palier(jours, aujourdhui) {
  const debut = plusJours(aujourdhui, -60), n = territoires(Object.fromEntries(Object.entries(jours).filter(([j]) => j > debut))).size;
  const finies = parSemaine(jours, aujourdhui).filter((s) => s.finie).map((s) => s.communes), tot = (l) => l.reduce((a, b) => a + b, 0);
  const hausse = finies.length < 8 ? null : tot(finies.slice(-4)) > tot(finies.slice(-8, -4));
  return { communes: n, hausse, rang: n < 100 ? 0 : n < 500 || hausse !== true ? 1 : 2 };
}
/** Graduations rondes d'un axe qui part de zéro. */
export function graduations(max) {
  const pas = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find((p) => max / p <= 4) ?? 10 ** Math.ceil(Math.log10(max / 4));
  return Array.from({ length: Math.max(1, Math.ceil(max / pas)) + 1 }, (_, i) => i * pas);
}
