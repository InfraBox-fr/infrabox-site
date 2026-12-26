// InfraCarto — mouvements de terrain : Géorisques, le service public des risques. Branchement préparé pendant une fermeture du service, donc jamais essayé :
// il reste éteint (BRANCHE = false) tant que « node outils/terrain/voir-georisques.mjs » n'a pas confirmé l'adresse, les champs et la licence.
import { lireJson } from './lecture.mjs';

export const BRANCHE = false;
/** Fermetures annoncées, jours de Paris : du premier au dernier jour compris, puis le jour écrit à l'écran. */
export const FERMETURES = Object.freeze([['2026-12-24', '2026-12-27', '28 décembre'], ['2026-12-31', '2027-01-04', '4 janvier']]);
export const jourDeParis = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/** « 28 décembre » si le service est fermé ce jour-là, sinon null. */
export const fermeJusquAu = (jour = jourDeParis()) => FERMETURES.find(([a, b]) => jour >= a && jour <= b)?.[2] ?? null;
/** À côté d'un lien vers le service ; vide quand il est ouvert. */
export const avisLien = (jour) => { const f = fermeJusquAu(jour); return f ? ` (fermé jusqu’au ${f})` : ''; };
/** Dans la fiche d'un lieu, une fois la source branchée, quand il a fallu s'en passer. */
export const avisFiche = (jour) => { const f = fermeJusquAu(jour); return `Géorisques, le service public des risques, ${f ? `est fermé jusqu’au ${f}` : 'n’a pas répondu'}. Nous avons consulté à la place une copie publique de 2024 : des mouvements récents peuvent y manquer.`; };

const PAGE = 100, PAGES = 10;
export const adresse = (insee, page = 1) => `https://georisques.gouv.fr/api/v1/mvt?${new URLSearchParams({ code_insee: insee, page: String(page), page_size: String(PAGE) })}`;
/**
 * Une page de réponse. Format SUPPOSÉ : { results, total_pages, data: [{ type, date_debut, latitude, longitude, precision_lieu }] }.
 * Tout ce qui s'en écarte lève une erreur : le pare-feu du service sait refuser avec un code « tout va bien », et un refus ne doit jamais devenir « rien de recensé ».
 */
export function lire(j) {
  if (!Array.isArray(j?.data) || !Number.isFinite(j.results) || (j.results > 0) !== (j.data.length > 0)) throw new Error('réponse inattendue');
  const evenements = j.data.map((e) => {
    const lo = Number(e.longitude), la = Number(e.latitude); if (!e.type || !(la > -60 && la < 60) || !(lo > -180 && lo < 180) || !la || e.precision_lieu === undefined) throw new Error('champ inattendu');
    const iso = /^(\d{4})-(\d\d)-(\d\d)/.exec(e.date_debut || ''), fr = /^(\d\d)\/(\d\d)\/(\d{4})/.exec(e.date_debut || '');
    return { type: String(e.type).toLowerCase(), date: iso ? iso[0] : fr ? `${fr[3]}-${fr[2]}-${fr[1]}` : null, source: 'BRGM', lonlat: [lo, la], rayon: /^M[eè]tre/.test(e.precision_lieu || '') ? 25 : /^D[eé]cam/.test(e.precision_lieu || '') ? 100 : 0 };
  });
  return { evenements, pages: Math.max(1, Number(j.total_pages) || Math.ceil(j.results / PAGE)), total: j.results };
}
/** Tous les mouvements recensés d'une commune ; une erreur si la liste n'est pas entière. « lambert » : (lon, lat) → [x, y]. */
export async function mouvements(insee, lambert, o = {}) {
  const l = []; let pages = 1, total = 0;
  for (let p = 1; p <= pages; p++) { const r = lire(await lireJson(adresse(insee, p), { ...o, delai: 15000 })); if (r.pages > PAGES) throw new Error('liste trop longue'); pages = r.pages; total = r.total; l.push(...r.evenements); }
  if (l.length !== total) throw new Error('liste coupée'); return l.map(({ lonlat, ...e }) => ({ ...e, lieu: lambert(...lonlat) }));
}
