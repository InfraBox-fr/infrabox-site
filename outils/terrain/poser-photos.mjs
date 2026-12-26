// Pose dans le site les creux d'une commune (dernières photos de l'IGN comparées au relevé laser), et le signale à la page dans index.json.
// Lancer depuis la racine du dépôt :  node outils/terrain/poser-photos.mjs <fichier GeoJSON des creux de la commune>
// La commune doit déjà être posée par poser-commune.mjs. Liste fermée de champs, comme là-bas ; un texte qui ne convient pas arrête tout.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERDICTS = ['sol', 'tas', 'erreur', 'doute'];
/** Ce qu'un texte affiché ne doit pas dire : une alerte, une cause affirmée, une adresse d'habitation. */
export const INTERDIT = /\bdangers?\b|\bdangereu|\balertes?\b|glissements? détectés?|zones? sûres?|\bBRGM\b|\d+\s*(bis|ter)?,?\s+(rue|avenue|chemin|impasse|allée|boulevard|route|place|traverse|montée|lotissement)(?![a-zà-ÿ])|@/i;
const garder = (o, cles) => Object.fromEntries(cles.filter((k) => o?.[k] !== undefined && o[k] !== null).map((k) => [k, o[k]])), photo = (p) => garder(p, ['couche', 'date']);
/** Le contenu à publier. */
export function alleger(j) {
  const texte = (t, ou) => { if (t && INTERDIT.test(t)) throw new Error(`texte à revoir (${ou}) : ${t}`); return t; };
  if (!Array.isArray(j.laser) || !j.photos?.avant?.date || !j.photos?.derniere?.date) throw new Error('dates du laser ou des photos absentes');
  return {
    commune: { code: j.commune.code, nom: j.commune.nom }, calcul: garder(j.calcul, ['date']), laser: j.laser, photos: { avant: photo(j.photos.avant), derniere: photo(j.photos.derniere) }, couverture: garder(j.couverture, ['surface_km2', 'visible_km2']),
    capacite: { phrases: j.capacite.phrases.map((t) => texte(t, 'capacite')), ...(j.capacite.limites ? { limites: texte(j.capacite.limites, 'limites') } : {}) },
    features: j.features.map(({ geometry, properties: p }) => {
      if (!VERDICTS.includes(p.verdict) || !(p.hauteur_m < 0) || !(p.surface_m2 > 0)) throw new Error(`creux ${p.id} : verdict ou mesure illisible`);
      if (['sol', 'tas'].includes(p.verdict) && !p.description) throw new Error(`creux ${p.id} : sans description`);
      texte(p.description, `creux ${p.id}`); texte(p.raison, `creux ${p.id}`);
      return { type: 'Feature', geometry, properties: { ...garder(p, ['id', 'verdict', 'surface_m2', 'hauteur_m', 'incertitude_m', 'volume_m3', 'centre', 'description', 'raison', 'touche_route', 'laser']), ...(p.route ? { route: garder(p.route, ['nom', 'distance_m']) } : {}), ...(p.photo_avant ? { photo_avant: photo(p.photo_avant) } : {}), ...(p.photo_derniere ? { photo_derniere: photo(p.photo_derniere) } : {}) } };
    }),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ou = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'site', 'modules', 'terrain', 'donnees', 'mesures'), f = path.join(ou, 'index.json');
  const s = alleger(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), i = JSON.parse(fs.readFileSync(f, 'utf8')), c = i.communes.find((x) => x.insee === s.commune.code); if (!c) throw new Error('commune à poser d’abord avec poser-commune.mjs');
  c.photos = `${c.insee}-photos.json`; fs.writeFileSync(path.join(ou, c.photos), JSON.stringify(s)); fs.writeFileSync(f, `${JSON.stringify(i, null, 1)}\n`);
  console.log(c.nom, VERDICTS.map((v) => `${v} : ${s.features.filter((x) => x.properties.verdict === v).length}`).join(', '), ';', Math.round(fs.statSync(path.join(ou, c.photos)).size / 1024), 'Ko');
}
