// Pose dans le site les creux d'une commune (dernières photos de l'IGN comparées au relevé laser), et le signale à la page dans index.json.
// Lancer depuis la racine du dépôt :  node outils/terrain/poser-photos.mjs <fichier GeoJSON des creux de la commune> [--relectures 2] [--hors-ligne 12,34]
// --relectures 2 : seulement si un second programme a relu tous les creux sans connaître les réponses du premier ; sinon la page dit « un programme ».
// --hors-ligne : numéros des creux situés sur des terrains d'habitation. Rien d'eux n'est publié, sauf leur nombre.
// Les creux écartés à la relecture ne sont pas publiés non plus : seulement leur nombre et leurs raisons.
// La commune doit déjà être posée par poser-commune.mjs. Liste fermée de champs, comme là-bas ; un texte qui ne convient pas arrête tout.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERDICTS = ['sol', 'tas', 'erreur', 'doute'];
/** Ce qu'un texte affiché ne doit pas dire : une alerte, une cause affirmée, une adresse d'habitation. */
export const INTERDIT = /\bdangers?\b|\bdangereu|\balertes?\b|glissements? détectés?|zones? sûres?|\bBRGM\b|\d+\s*(bis|ter)?,?\s+(rue|avenue|chemin|impasse|allée|boulevard|route|place|traverse|montée|lotissement)(?![a-zà-ÿ])|@/i;
/** Une description qui désigne un terrain d'habitation : le creux doit aller dans --hors-ligne. */
export const HABITATION = /\b(maisons?|jardins?|piscines?)\b/i;
const garder = (o, cles) => Object.fromEntries(cles.filter((k) => o?.[k] !== undefined && o[k] !== null).map((k) => [k, o[k]])), photo = (p) => garder(p, ['couche', 'date']);
/** Le contenu à publier. */
export function alleger(j, { relectures = j.relectures, horsLigne = [] } = {}) {
  const texte = (t, ou) => { if (t && INTERDIT.test(t)) throw new Error(`texte à revoir (${ou}) : ${t}`); return t?.replace(/'/g, '’'); };
  if (!Array.isArray(j.laser) || !j.photos?.avant?.date || !j.photos?.derniere?.date) throw new Error('dates du laser ou des photos absentes');
  const retires = new Set(horsLigne), l = j.features.map((f) => f.properties); for (const n of retires) if (!l.some((p) => p.id === n)) throw new Error(`--hors-ligne : le creux ${n} n'existe pas`);
  for (const p of l) if (!VERDICTS.includes(p.verdict) || !(p.hauteur_m < 0) || !(p.surface_m2 > 0)) throw new Error(`creux ${p.id} : verdict ou mesure illisible`);
  const compte = new Map(j.ecartes?.raisons || []); for (const p of l) if (p.verdict === 'erreur' && !retires.has(p.id)) { const r = texte(p.raison, `creux ${p.id}`) || 'autre raison'; compte.set(r, (compte.get(r) || 0) + 1); }
  const raisons = [...compte].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  return {
    commune: { code: j.commune.code, nom: j.commune.nom }, calcul: garder(j.calcul, ['date']), laser: j.laser, relectures: relectures === 2 ? 2 : 1, photos: { avant: photo(j.photos.avant), derniere: photo(j.photos.derniere), ...(j.photos.note ? { note: texte(j.photos.note, 'photos') } : {}) }, couverture: garder(j.couverture, ['surface_km2', 'visible_km2']),
    capacite: { phrases: j.capacite.phrases.map((t) => texte(t, 'capacite')), ...(j.capacite.limites ? { limites: texte(j.capacite.limites, 'limites') } : {}) },
    ecartes: { nombre: raisons.reduce((s, [, n]) => s + n, 0), raisons }, hors_ligne: (j.hors_ligne || 0) + retires.size,
    features: j.features.filter(({ properties: p }) => p.verdict !== 'erreur' && !retires.has(p.id)).map(({ geometry, properties: p }) => {
      if (['sol', 'tas'].includes(p.verdict) && !p.description) throw new Error(`creux ${p.id} : sans description`);
      if (HABITATION.test(`${p.description || ''} ${p.raison || ''}`)) throw new Error(`creux ${p.id} : sur un terrain d'habitation, à mettre dans --hors-ligne`);
      return { type: 'Feature', geometry, properties: { ...garder(p, ['id', 'verdict', 'surface_m2', 'hauteur_m', 'incertitude_m', 'volume_m3', 'centre', 'touche_route', 'laser']), ...garder({ description: texte(p.description, `creux ${p.id}`), raison: texte(p.raison, `creux ${p.id}`) }, ['description', 'raison']), ...(p.route ? { route: garder(p.route, ['nom', 'distance_m']) } : {}), ...(p.photo_avant ? { photo_avant: photo(p.photo_avant) } : {}), ...(p.photo_derniere ? { photo_derniere: photo(p.photo_derniere) } : {}) } };
    }),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ou = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'site', 'modules', 'terrain', 'donnees', 'mesures'), f = path.join(ou, 'index.json');
  const option = (nom) => { const k = process.argv.indexOf(nom); return k < 0 ? '' : process.argv[k + 1] || ''; }, horsLigne = option('--hors-ligne').split(',').filter(Boolean).map(Number);
  const s = alleger(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), { relectures: +option('--relectures') || 1, horsLigne }), i = JSON.parse(fs.readFileSync(f, 'utf8')), c = i.communes.find((x) => x.insee === s.commune.code); if (!c) throw new Error('commune à poser d’abord avec poser-commune.mjs');
  if (c.photos && !s.hors_ligne && JSON.parse(fs.readFileSync(path.join(ou, c.photos), 'utf8')).hors_ligne) throw new Error('le fichier en place garde des creux hors ligne : redonner --hors-ligne');
  c.photos = `${c.insee}-photos.json`; fs.writeFileSync(path.join(ou, c.photos), JSON.stringify(s)); fs.writeFileSync(f, `${JSON.stringify(i, null, 1)}\n`);
  console.log(c.nom, ['sol', 'tas', 'doute'].map((v) => `${v} : ${s.features.filter((x) => x.properties.verdict === v).length}`).join(', '), `; écartés : ${s.ecartes.nombre}, hors ligne : ${s.hors_ligne} ;`, Math.round(fs.statSync(path.join(ou, c.photos)).size / 1024), 'Ko');
}
