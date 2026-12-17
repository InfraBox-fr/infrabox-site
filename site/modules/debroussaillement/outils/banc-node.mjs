// Banc d'essai sous node : le même code que la page (sources.js + moteur.js), sans navigateur.
//
// Usage :
//   node outils/banc-node.mjs <insee> [--largeur 10] [--niveau id] [--comme-essai] [--sortie fichier.json] [--cache dossier]
//
//   --niveau id     niveau de zone des départements dont les largeurs dépendent de la zone (84 : tres_forte, forte,
//                   moyenne ; 06 : classe_1 à classe_4 ; 04 : tres_fort_fort, moyen ; 56 : cible, non_cible)
//   --largeur N     même largeur N m pour toutes les catégories (sinon : largeurs de l'arrêté du département)
//   --comme-essai   réglages de l'essai Python de DONNEES.md : tous les chemins, pas de voie ferrée,
//                   pas de déduction « voie dans une parcelle = privée »
//   --cache D       lit les GeoJSON déjà téléchargés (commune, routes, old_zonage, parcelles_pci, old_beta)
//                   au lieu d'interroger les services ; voies ferrées et PLU alors absents
//   --sortie F      écrit le résultat (sans géométries) dans F
//   --parcelles F   écrit la liste des parcelles touchées (sans géométries) dans F (jointure des propriétaires)
//
// Le réseau n'est utilisé que pour les services publics de la Géoplateforme, d'API Carto et de l'API Géo.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initGeosJs from '../lib/geos-wasm-3.1.1/geos.esm.js';
import proj4 from '../lib/proj4-2.23.0/proj4.esm.js';
import { telecharger } from '../js/sources.js';
import { calculer, PARAMS_DEFAUT, CATEGORIES, parametresDeFiche } from '../js/moteur.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const insee = args[0];
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const drapeau = n => args.includes(n);
if (!insee) { console.error('Usage : node outils/banc-node.mjs <insee> [--largeur N] [--comme-essai]'); process.exit(2); }

const ENTETES = { 'User-Agent': 'client-generique/1.0' };
const t0 = Date.now();
const info = await (await fetch(`https://geo.api.gouv.fr/communes/${insee}?fields=nom,codeDepartement`, { headers: ENTETES })).json();
const commune = { insee, nom: info.nom, dep: info.codeDepartement };
const arretes = JSON.parse(fs.readFileSync(path.join(ICI, '..', 'donnees', 'arretes.json'), 'utf8'));
const fiche = arretes.departements[commune.dep];

const params = { ...structuredClone(PARAMS_DEFAUT), soumis: fiche.soumis };
params.geometries = !drapeau('--sans-geometries');
params.statsHorsZonage = true;
const L = opt('--largeur');
if (L !== null) for (const c of CATEGORIES) params.largeurs[c] = Number(L);
else Object.assign(params, parametresDeFiche(fiche, { niveau: opt('--niveau') }));
if (fiche.rayon_constructions_m) params.rayonConstructions = fiche.rayon_constructions_m;
if (drapeau('--comme-essai')) { params.chemins = 'tous'; params.fer = false; params.voiesDansParcellePrivees = false; }

let donnees;
const cache = opt('--cache');
if (cache) {
  const lire = n => JSON.parse(fs.readFileSync(path.join(cache, n + '.geojson'), 'utf8')).features;
  donnees = { commune: lire('commune')[0], zonage: lire('old_zonage'), zonageCouvert: true, foret: [], routes: lire('routes'),
    fer: [], parcelles: lire('parcelles_pci'), constructions: { source: 'beta', features: lire('old_beta') },
    plu: { ok: false, features: [] }, avertissements: ['Banc sur le cache : ni voies ferrées ni PLU.'], temps: {} };
} else {
  donnees = await telecharger(commune, params, () => {}, ENTETES);
}
const tTel = Date.now() - t0;
const geos = await initGeosJs();
const t1 = Date.now();
const res = await calculer({ geos, proj4, donnees, params, commune });
const tCalc = Date.now() - t1;

const sortie = { commune, largeurs: params.largeurs, options: { chemins: params.chemins, fer: params.fer,
  voiesDansParcellePrivees: params.voiesDansParcellePrivees }, sources: res.sources, stats: res.stats, totaux: res.totaux,
  comparaison: res.comparaison,
  controle_somme_ha: Math.round(Object.values(res.totaux.par_responsable_ha).reduce((a, b) => a + b, 0) * 100) / 100,
  avertissements: res.avertissements, temps_ms: { telechargement: tTel, telechargement_detail: donnees.temps,
    calcul: tCalc, calcul_detail: res.temps }, morceaux_carte: res.carte.features.length,
  memoire_mo: Math.round(process.memoryUsage().rss / 1e6) };
const fp = opt('--parcelles');
if (fp) fs.writeFileSync(fp, JSON.stringify(res.parcelles.map(({ geometry, par_responsable, ...p }) => ({ ...p, par_responsable }))));
const f = opt('--sortie');
if (f) fs.writeFileSync(f, JSON.stringify(sortie, null, 1));
console.log(JSON.stringify(sortie, null, 1));
