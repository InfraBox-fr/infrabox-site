// Ce que la règle « visible du public » (site/modules/terrain/js/public.mjs) doit savoir autour des zones d'une commune : routes, bâtiments,
// cours d'eau et cadastre, lus à l'IGN, et parcelles des personnes publiques. À faire une fois par commune, avant les deux outils de pose.
// Lancer depuis la racine du dépôt :
//   node outils/terrain/alentours.mjs <fichier GeoJSON de la commune> <parcelles publiques de la commune (JSON)> <fichier à écrire>
// Une lecture toutes les deux secondes, par pages de 5 000 objets. Le fichier écrit est gros : il reste hors du dépôt.
//
// Les outils de pose en gardent un extrait dans outils/terrain/jeux/ : seulement ce qui touche aux zones publiées. Les essais s'en servent
// pour appliquer la règle, sans réseau, à chaque zone de chaque fichier du site.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const RACINE = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), imp = (f) => import(pathToFileURL(path.join(RACINE, 'site', 'modules', ...f.split('/'))).href);
const K = await imp('terrain/js/ecart.mjs'), V = await imp('terrain/js/public.mjs'), L = await imp('terrain/js/lecture.mjs'), { parcellesPubliques } = await imp('aot/js/carte-regles.mjs');
export const JEUX = path.join(RACINE, 'outils', 'terrain', 'jeux');
const COUCHES = ['troncon_de_route', 'batiment', 'troncon_hydrographique', 'surface_hydrographique', 'plan_d_eau', 'cadastre'], PORTEE = { troncon_de_route: 60, batiment: V.REGLE.batiment, troncon_hydrographique: V.REGLE.riviere };
const UTILES = ['nature', 'prive', 'fictif', 'cpx_numero', 'cpx_classement_administratif', 'cpx_gestionnaire', 'largeur_de_chaussee', 'position_par_rapport_au_sol', 'cpx_toponyme_de_cours_d_eau', 'publique'];

/** Une zone d'un fichier (degrés) à la forme que lit la règle ; tous les morceaux comptent. */
export const zoneDe = ({ geometry: g }) => ({ contour: (g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates).map((a) => a.map(([x, y]) => K.versLambert(x, y))) });
/** Sépare les zones d'un fichier. Sans alentours, on s'arrête : rien ne se publie sans la règle. */
export function separer(features, alentours) {
  if (!alentours?.cadastre?.length) throw new Error('alentours absents : les préparer d’abord avec outils/terrain/alentours.mjs');
  const gardees = [], cachees = []; for (const f of features) (V.visibleDuPublic(zoneDe(f), alentours).visible ? gardees : cachees).push(f); return { gardees, cachees };
}
/** Refuse un fichier où une zone n'est pas visible du public. */
export function verifier(j, alentours) {
  const { cachees } = separer(j.features, alentours); if (cachees.length) throw new Error(`fichier refusé : ${cachees.length} zone(s) hors des routes et du domaine public (${cachees.slice(0, 5).map((f) => f.properties.id).join(', ')})`); return j;
}
/** L'extrait à garder dans le dépôt : ce qui est à portée des zones publiées, au décimètre, sans aucun identifiant de parcelle. */
export function extraire(features, alentours) {
  const cadres = features.map((f) => V.cadreDe(zoneDe(f))), rond = (c) => (typeof c[0] === 'number' ? c.map((v) => Math.round(v * 10) / 10).slice(0, 2) : c.map(rond)), r = { departement: alentours.departement };
  for (const k of COUCHES) { const garde = new Set(cadres.flatMap((c) => V.autour(alentours[k], c, PORTEE[k] || 20))); r[k] = [...garde].map(({ p, g }) => ({ p: Object.fromEntries(UTILES.filter((u) => p[u] != null && p[u] !== false).map((u) => [u, p[u]])), g: { type: g.type, coordinates: rond(g.coordinates) } })); }
  return verifier({ features }, r) && r;
}
export const lireAlentours = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** Écrit l'extrait à côté des autres jeux d'essai : un par fichier du site. */
export function garderExtrait(nom, features, alentours) { const f = path.join(JEUX, `alentours-${nom}.gz`); fs.writeFileSync(f, gzipSync(JSON.stringify(extraire(features, alentours)), { level: 9 })); return Math.round(fs.statSync(f).size / 1024); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , source, publiques, sortie] = process.argv, { commune } = lireAlentours(source), pub = parcellesPubliques(lireAlentours(publiques)), PAGE = 5000; if (!sortie || !pub.size) throw new Error('trois fichiers attendus');
  const p = commune.contour.coordinates.flat(9), xs = [], ys = []; for (let i = 0; i < p.length; i += 2) { const [x, y] = K.versLambert(p[i], p[i + 1]); xs.push(x); ys.push(y); }
  const g = { x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)) }; g.n = Math.ceil(Math.max(...xs)) - g.x0; g.m = Math.ceil(Math.max(...ys)) - g.y0;
  const r = { insee: commune.code, date: new Date().toISOString().slice(0, 10), departement: commune.code.slice(0, 2) }, pause = () => new Promise((ok) => setTimeout(ok, 2000));
  for (const k of COUCHES) {
    r[k] = []; for (let debut = 0; ; debut += PAGE) {
      const u = new URL(L.adresseObjets(k, g)); u.searchParams.set('COUNT', PAGE); u.searchParams.set('STARTINDEX', debut); u.searchParams.set('SORTBY', k === 'cadastre' ? 'idu' : 'cleabs'); await pause();
      const j = await L.lireJson(u.href, { fetch: (a, o) => fetch(a, { ...o, headers: { 'User-Agent': 'client-generique/1.0' } }), pause: 5000 }); r[k].push(...j.features.filter((f) => f.geometry).map((f) => ({ p: { ...f.properties, ...(k === 'cadastre' ? { publique: pub.has(f.properties.idu) } : {}) }, g: f.geometry }))); if (j.features.length < PAGE) break;
    }
    console.log(k, r[k].length);
  }
  if (!r.cadastre.length || !r.troncon_de_route.length) throw new Error('lecture vide : rien n’est écrit'); fs.writeFileSync(sortie, JSON.stringify(r)); console.log(commune.nom, Math.round(fs.statSync(sortie).size / 1048576), 'Mo');
}
