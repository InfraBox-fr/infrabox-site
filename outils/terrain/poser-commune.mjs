// Pose dans le site une commune mesurée en entier, et l'ajoute à la liste que lit la page.
// Lancer depuis la racine du dépôt :  node outils/terrain/poser-commune.mjs <fichier GeoJSON de la commune> <alentours>
// <alentours> : le fichier écrit par outils/terrain/alentours.mjs pour cette commune.
//
// Ce qui est retiré :
//  - toute zone que le public ne doit pas voir (site/modules/terrain/js/public.mjs) : ni contour, ni centre, ni mesure ; seul le nombre
//    d'endroits reste (« reserves ») ;
//  - tout événement qui ne vient pas de l'ONF, et tout ce qui en dépend : la licence de la copie publique des mouvements du BRGM n'est pas
//    confirmée, elle ne doit donc pas être recopiée ici ; la page l'interroge en direct, à l'ouverture d'une fiche ;
//  - les phrases toutes faites et le contour : la page écrit ses phrases elle-même et lit le contour à l'IGN.
// Aucune mesure n'est changée.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { garderExtrait, lireAlentours, separer, verifier } from './alentours.mjs';
import { lireSortie } from '../../site/modules/terrain/js/commune.mjs';

export const permis = (e) => /^ONF\b/.test(e?.source || '');
/** Le contenu à publier. Liste fermée : un champ nouveau dans le fichier d'entrée n'est pas publié tant qu'il n'est pas écrit ici. */
export function alleger(j, alentours) {
  const { gardees, cachees } = separer(j.features, alentours), la = new Set(gardees.map((f) => f.properties.id)), { code, nom } = j.commune, c = j.couverture, s = j.sources_consultees || {}, garder = (o, cles) => Object.fromEntries(cles.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    commune: { code, nom }, calcul: { date: j.calcul.date, moteur: j.calcul.moteur },
    couverture: { ...garder(c, ['surface_km2', 'comparee_km2', 'bien_mesuree_km2']), dalles: c.dalles.map((d) => garder(d, ['coin', 'decalage_m'])) },
    sources_consultees: garder(s, ['date', 'onf_rtm', 'contours_de_plans']), ...(j.capacite?.ici ? { ici: j.capacite.ici } : {}), reserves: (j.reserves || 0) + (cachees.length ? lireSortie({ ...j, features: cachees }).groupes.length : 0),
    features: gardees.map(({ geometry, properties: p }) => {
      const evenements = (p.croisement?.evenements || []).filter(permis).map((e) => garder(e, ['type', 'date', 'source', 'code', 'distance_m'])), cas = [evenements.length && 1, p.croisement?.cas.includes(2) && 2].filter(Boolean);
      return { type: 'Feature', geometry, properties: { ...garder({ ...p, gain_plus_bas: la.has(p.gain_plus_bas) ? p.gain_plus_bas : undefined }, ['id', 'sens', 'surface_m2', 'hauteur_m', 'hauteur_max_m', 'incertitude_m', 'volume_m3', 'pente_pct', 'altitude_m', 'centre', 'avant', 'apres', 'vols_melanges', 'classe', 'indices', 'route', 'touche_route', 'chemin', 'gain_plus_bas', 'confiance', 'sous_arbres_pct']), croisement: { cas, evenements } } };
    }),
  };
}
/** Ce que vaut la mesure, pour toutes les communes : les textes à afficher, tels quels. Ce qui ne vaut que pour une commune (`ici`) reste dans le fichier de cette commune. Les nombres détaillés restent dans le fichier d'entrée. null si le fichier n'en a pas. */
export const epreuve = (c) => (c?.phrases?.length ? { date: c.date, phrases: c.phrases, ...(c.a_confirmer ? { a_confirmer: c.a_confirmer } : {}), ...(c.limites ? { limites: c.limites } : {}) } : null);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ou = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'site', 'modules', 'terrain', 'donnees', 'mesures');
  const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), { code, nom, contour } = j.commune;
  if (!/^\d[\dAB]\d{3}$/.test(code) || !j.features.length || !(j.couverture.surface_km2 > 0)) throw new Error('fichier incomplet');
  const p = contour.coordinates.flat(2), milieu = [0, 1].map((i) => +((Math.min(...p.map((q) => q[i])) + Math.max(...p.map((q) => q[i]))) / 2).toFixed(4)), alentours = lireAlentours(process.argv[3]), s = verifier(alleger(j, alentours), alentours); if (alentours.insee !== code) throw new Error('alentours d’une autre commune');
  fs.writeFileSync(path.join(ou, `${code}.json`), JSON.stringify(s));
  const f = path.join(ou, 'index.json'), i = JSON.parse(fs.readFileSync(f, 'utf8'));
  const photos = i.communes.find((c) => c.insee === code)?.photos; i.communes = [...i.communes.filter((c) => c.insee !== code), { insee: code, nom, lon: milieu[0], lat: milieu[1], fichier: `${code}.json`, ...(photos ? { photos } : {}) }].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')); fs.writeFileSync(f, `${JSON.stringify(i, null, 1)}\n`);
  const e = epreuve(j.capacite), fe = path.join(path.dirname(ou), 'epreuve.json'), avant = JSON.parse(fs.readFileSync(fe, 'utf8')); if (e && !(avant.date > e.date)) { fs.writeFileSync(fe, `${JSON.stringify(e, null, 1)}\n`); console.log('épreuve du', e.date, e.a_confirmer ? '(à confirmer)' : ''); }
  const tous = j.features.flatMap((x) => x.properties.croisement?.evenements || []); console.log(nom, s.features.length, 'zones publiées sur', j.features.length, '; endroits réservés à la commune :', s.reserves, '; extrait pour les essais :', garderExtrait(`${code}.json`, s.features, alentours), 'Ko ;', Math.round(fs.statSync(path.join(ou, `${code}.json`)).size / 1024), 'Ko ; événements rattachés à une zone et retirés :', tous.filter((e) => !permis(e)).length);
}
