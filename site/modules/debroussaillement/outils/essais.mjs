// Essais du module, sans réseau : cas synthétiques en Lambert-93 (une commune carrée de 1 km), base des arrêtés,
// saisies, requêtes simulées. Chaque essai renvoie au constat de la revue (REVUE.md) qu'il prouve corrigé.
//
// Usage : node outils/essais.mjs        (code de sortie 1 si un essai échoue)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initGeosJs from '../lib/geos-wasm/geos.esm.js';
import proj4 from '../lib/proj4/proj4.esm.js';
import { calculer, classerRoute, validerParams, parametresDeFiche, largeurArrete, niveauRequis, PARAMS_DEFAUT, DEF_L93,
  CATEGORIES } from '../js/moteur.js';
import { wfsTout, reglerReseau } from '../js/sources.js';
import { csv } from '../js/exports.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const BASE = JSON.parse(fs.readFileSync(path.join(ICI, '..', 'donnees', 'arretes.json'), 'utf8'));
const geos = await initGeosJs();
proj4.defs('EPSG:2154', DEF_L93);
const P = proj4('EPSG:4326', 'EPSG:2154');
const X0 = 900000, Y0 = 6260000;
const inv = ([x, y]) => P.inverse([X0 + x, Y0 + y]);
const rectangle = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(inv)] });
const ligne = pts => ({ type: 'LineString', coordinates: pts.map(inv) });

let echecs = 0, reussis = 0;
const essai = async (nom, f) => {
  try { await f(); reussis++; console.log(`ok    ${nom}`); } catch (e) { echecs++; console.log(`ÉCHEC ${nom}\n      ${e.message}`); }
};
const egal = (a, b, tol, quoi) => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${quoi} : ${a} au lieu de ${b} (± ${tol})`); };
const vrai = (c, quoi) => { if (!c) throw new Error(quoi); };

// Route départementale de 600 m, chaussée de 6 m, sur une commune entièrement dans le zonage.
const RD = { etat_de_l_objet: 'En service', fictif: false, position_par_rapport_au_sol: '0', nature: 'Route à 1 chaussée',
  acces_vehicule_leger: 'Libre', largeur_de_chaussee: 6, cpx_classement_administratif: 'Départementale',
  cpx_gestionnaire: 'Département' };
const route = (pts, pr = {}) => ({ type: 'Feature', properties: { ...RD, ...pr }, geometry: ligne(pts) });
const parcelle = (idu, r) => ({ type: 'Feature', properties: { idu, section: 'AA', numero: idu.slice(-4) }, geometry: rectangle(...r) });
const donnees = ({ routes = [], parcelles = [], beta = [] } = {}) => ({
  commune: { type: 'Feature', properties: {}, geometry: rectangle(0, 0, 1000, 1000) },
  zonage: [{ type: 'Feature', properties: { zonage: 2 }, geometry: rectangle(-100, -100, 1100, 1100) }],
  zonageCouvert: true, foret: [], routes, fer: [], parcelles,
  constructions: { source: 'beta', features: beta }, plu: { ok: false, features: [] }, avertissements: [], temps: {},
});
const lancer = async (d, p = {}) => {
  const params = { ...structuredClone(PARAMS_DEFAUT), geometries: false, ...p,
    largeurs: { ...PARAMS_DEFAUT.largeurs, ...(p.largeurs || {}) } };
  const r = await calculer({ geos, proj4, donnees: d, params, commune: { insee: '99999', nom: 'Essai', dep: '13' } });
  if (!r.vide) {
    const somme = Object.values(r.totaux.par_responsable_ha).reduce((a, b) => a + b, 0);
    egal(somme, r.stats.bandes_dans_zonage_ha, 0.011, 'la somme par responsable égale le total');
  }
  return r;
};
const t = r => r.totaux.par_responsable_ha;

// ---------------------------------------------------------------------------------------------------------------
console.log('B1 : la catégorie « autre » remplacée par des catégories explicites');
await essai('plus de catégorie « autre » dans la base ni dans le moteur', () => {
  vrai(!CATEGORIES.includes('autre') && !BASE.meta.categories.includes('autre'), 'autre est encore une catégorie');
  for (const d of Object.values(BASE.departements)) vrai(!('autre' in d.largeurs), `${d.dep} a encore « autre »`);
});
await essai('Gard (30) : 20 m pour les axes de coupure, aucune bande pour les voies privées', () => {
  const g = BASE.departements['30'].largeurs;
  egal(g.coupure_combustible.largeur_m, 20, 0, '30 coupure');
  vrai(g.voie_privee_acces.largeur_m === null, '30 : voies privées d’accès sans largeur');
});
await essai('voies privées d’accès : 04 = 5, 05 = 2, 13 = 10, 34 = 3, et reprises du PDF 83 = 2, 84 = 3, 35 = 3', () => {
  for (const [d, v] of Object.entries({ '04': 5, '05': 2, 13: 10, 34: 3, 83: 2, 84: 3, 35: 3 })) {
    egal(BASE.departements[d].largeurs.voie_privee_acces.largeur_m, v, 0, `${d} voie_privee_acces`);
  }
});
await essai('autres reclassements : 47 bretelles 6 m, 24 voies privées ouvertes 0 m, 37 routes forestières 3 m', () => {
  egal(BASE.departements['47'].largeurs.bretelle.largeur_m, 6, 0, '47');
  egal(BASE.departements['24'].largeurs.voie_privee_ouverte.largeur_m, 0, 0, '24');
  egal(BASE.departements['37'].largeurs.route_forestiere.largeur_m, 3, 0, '37');
});
await essai('Gard : une voie privée fermée qui dessert une maison n’a pas de bande (gabarit seul)', async () => {
  const fiche = BASE.departements['30'];
  const p = parametresDeFiche(fiche);
  const r = await lancer(donnees({
    routes: [route([[200, 300], [400, 300]], { cpx_classement_administratif: null, cpx_gestionnaire: null,
      acces_vehicule_leger: 'Restreint aux ayants droit', largeur_de_chaussee: 4 })],
    beta: [{ type: 'Feature', properties: { idpar: 'P1', resp_old: 'M1' }, geometry: rectangle(380, 240, 520, 360) }],
  }), p);
  vrai(r.vide || r.stats.bandes_dans_zonage_ha === 0 || !r.stats.bandes_dans_zonage_ha, `bande de ${r.stats.bandes_dans_zonage_ha} ha`);
});
await essai('Gard : la déduction « dans une parcelle » ne donne plus de largeur à un chemin que l’arrêté ne chiffre pas', async () => {
  const p = parametresDeFiche(BASE.departements['30']);
  const r = await lancer(donnees({
    routes: [route([[100, 500], [900, 500]], { cpx_classement_administratif: null, cpx_gestionnaire: null, nature: 'Chemin',
      largeur_de_chaussee: 0 })],
    parcelles: [parcelle('99999000AA0001', [0, 400, 1000, 600])],
  }), p);
  vrai(!r.stats.bandes_dans_zonage_ha, `bande de ${r.stats.bandes_dans_zonage_ha} ha`);
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I1 : voies privées');
const prive = { cpx_classement_administratif: null, cpx_gestionnaire: null, acces_vehicule_leger: 'Restreint aux ayants droit',
  largeur_de_chaussee: 4 };
const maison = { type: 'Feature', properties: { idpar: '99999000AA0001', resp_old: 'M1' }, geometry: rectangle(380, 240, 520, 360) };
await essai('voie privée fermée qui dessert une construction : charge au propriétaire de la construction (R7, R13)', async () => {
  const r = await lancer(donnees({ routes: [route([[100, 300], [400, 300]], prive)], beta: [maison],
    parcelles: [parcelle('99999000AA0001', [380, 200, 600, 400])] }), { largeurs: { voie_privee_acces: 5 }, margeEmprise: 20 });
  // Bande : 300 m × 2 × 5 m = 0,30 ha (bouts plats). Sur la parcelle de la maison : au propriétaire ; ailleurs : au
  // propriétaire de la construction desservie.
  egal(r.stats.bandes_dans_zonage_ha, 0.30, 0.002, 'bande');
  vrai(t(r).desservi > 0.25 && t(r).proprietaire > 0, `répartition ${JSON.stringify(t(r))}`);
  vrai(!t(r).commune && !t(r).prive_voie, 'ni commune ni « propriétaire de la voie »');
  vrai(r.totaux.par_regle_ha.R7 > 0 && r.totaux.par_regle_ha.R13 > 0, 'règles R7 et R13');
});
await essai('voie privée fermée qui ne dessert aucune construction : pas de bande', async () => {
  const r = await lancer(donnees({ routes: [route([[100, 300], [300, 300]], prive)] }), { largeurs: { voie_privee_acces: 5 } });
  vrai(!r.stats.bandes_dans_zonage_ha, `bande de ${r.stats.bandes_dans_zonage_ha} ha`);
  vrai(r.avertissements.some(a => /ne desservent aucune construction/.test(a)), 'avertissement');
});
await essai('la desserte suit la composante : un tronçon plus loin de la maison, relié, est pris aussi', async () => {
  const r = await lancer(donnees({ routes: [route([[0, 300], [200, 300]], prive), route([[200, 300], [400, 300]], prive)],
    beta: [maison] }), { largeurs: { voie_privee_acces: 5 }, margeEmprise: 20 });
  egal(r.stats.bandes_dans_zonage_ha, 0.40, 0.003, 'bande des deux tronçons');
});
await essai('voie à accès « Libre » dans une parcelle : voie ouverte (R16), largeur de sa catégorie, et comparaison', async () => {
  const d = donnees({ routes: [route([[100, 500], [900, 500]], { cpx_classement_administratif: null, cpx_gestionnaire: null,
    nature: 'Chemin', largeur_de_chaussee: 0 })], parcelles: [parcelle('99999000AA0001', [0, 400, 1000, 600])] });
  const r = await lancer(d, { largeurs: { chemin_rural: 5, voie_privee_acces: 10 } });
  // 800 m × 2 × 5 m = 0,8 ha : la largeur des chemins, pas celle des voies privées d'accès (10 m).
  egal(r.stats.bandes_dans_zonage_ha, 0.80, 0.003, 'bande');
  vrai(t(r).proprietaire > 0.79, `au propriétaire de la parcelle traversée : ${JSON.stringify(t(r))}`);
  const [h1, h2] = r.comparaison.hypotheses;
  vrai(h1.id === 'privees' && h2.id === 'communaux', 'deux hypothèses');
  egal(h2.par_responsable_ha.commune, 0.8, 0.003, 'hypothèse communale : à la commune');
  egal(h1.total_ha, h2.total_ha, 0.001, 'même surface');
  const r2 = await lancer(d, { largeurs: { chemin_rural: 5 }, voiesDansParcellePrivees: false });
  egal(t(r2).commune, 0.8, 0.003, 'option décochée : commune');
  vrai(r2.comparaison.option_retenue === 'communaux', 'option retenue');
});
await essai('la bande d’une voie privée ne va qu’aux parcelles que traverse SON axe', async () => {
  const chemin = { cpx_classement_administratif: null, cpx_gestionnaire: null, nature: 'Chemin', largeur_de_chaussee: 0 };
  // Deux chemins privés séparés ; la parcelle B, traversée par le second, reçoit aussi la bande du premier.
  const r = await lancer(donnees({
    routes: [route([[100, 500], [400, 500]], chemin), route([[100, 700], [400, 700]], chemin)],
    parcelles: [parcelle('99999000AA0001', [0, 450, 500, 504]), parcelle('99999000AA0002', [0, 504, 500, 800])],
  }), { largeurs: { chemin_rural: 5 }, margeEmprise: 20 });
  const pB = r.parcelles.find(p => p.idu === '99999000AA0002');
  vrai(pB.par_responsable.prive_voie > 300, `B : part du premier chemin au propriétaire de sa voie : ${JSON.stringify(pB.par_responsable)}`);
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I2 : bouts plats');
await essai('600 m de route, 10 m : 1,20 ha exactement (bouts ronds : 1,25 ha)', async () => {
  const r = await lancer(donnees({ routes: [route([[200, 500], [800, 500]])] }), { largeurs: { departementale: 10 }, margeEmprise: 20 });
  egal(r.stats.bandes_dans_zonage_ha, 1.20, 0.001, 'bande');
});
await essai('deux tronçons en équerre : pas de brèche au coude (même surface qu’une seule ligne)', async () => {
  const p = { largeurs: { departementale: 10 }, margeEmprise: 20 };
  const a = await lancer(donnees({ routes: [route([[200, 300], [500, 300]]), route([[500, 300], [500, 700]])] }), p);
  const b = await lancer(donnees({ routes: [route([[200, 300], [500, 300], [500, 700]])] }), p);
  egal(a.stats.bandes_dans_zonage_ha, b.stats.bandes_dans_zonage_ha, 0.0005, 'coude');
});
await essai('voie qui continue dans la commune voisine : pas de trou à la limite', async () => {
  // Deux tronçons, coupés à la limite de la commune (x = 1000) ; le second est dans la commune voisine.
  const r = await lancer(donnees({ routes: [route([[600, 500], [1000, 500]]), route([[1000, 500], [1040, 500]])] }),
    { largeurs: { departementale: 10 }, margeEmprise: 20 });
  egal(r.stats.bandes_dans_zonage_ha, 0.80, 0.001, 'bande jusqu’à la limite');
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I3 : largeurs selon la zone');
await essai('Vaucluse : très forte / forte / moyenne, et un niveau exigé', () => {
  const f = BASE.departements['84'];
  vrai(niveauRequis(f), 'niveau requis');
  egal(largeurArrete(f, 'communale', 'moyenne'), 3, 0, 'moyenne');
  egal(largeurArrete(f, 'autoroute', 'forte'), 10, 0, 'forte');
  egal(largeurArrete(f, 'departementale', 'tres_forte'), 15, 0, 'très forte');
  let leve = false;
  try { parametresDeFiche(f); } catch { leve = true; }
  vrai(leve, 'sans niveau, refus');
  egal(parametresDeFiche(f, { niveau: 'moyenne' }).largeurs.chemin_rural, 3, 0, 'chemins en moyenne');
});
await essai('autres départements à zones : 06, 04, 56', () => {
  for (const d of ['06', '04', '56']) vrai(niveauRequis(BASE.departements[d]), `${d} sans zones`);
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I4 et I6 : référence de mesure et limite du domaine public');
await essai('« dans la limite du domaine public » (79) : la part sur les parcelles est retirée', async () => {
  vrai(BASE.departements['79'].largeurs.departementale.borne === 'domaine_public', '79 RD bornée');
  const d = donnees({ routes: [route([[200, 500], [800, 500]])], parcelles: [parcelle('99999000AA0001', [0, 505, 1000, 1000])] });
  const r = await lancer(d, { largeurs: { departementale: 10 }, bornes: { departementale: true }, margeEmprise: 20 });
  // Sud : 600 × 10 m = 0,60 ha ; nord : seule la lisière non cadastrée de 503 à 505 m, 600 × 2 m = 0,12 ha.
  egal(r.stats.bandes_dans_zonage_ha, 0.72, 0.002, 'moitié sud plus la lisière');
  vrai(!r.stats.parcelles_ha, `parcelles ${r.stats.parcelles_ha}`);
});
await essai('mesure depuis la plate-forme : accotement de 1 m ajouté ; depuis la chaussée : rien', async () => {
  const d = donnees({ routes: [route([[200, 500], [800, 500]])] });
  const a = await lancer(d, { largeurs: { departementale: 10 }, references: { departementale: 'plateforme' }, margeEmprise: 20 });
  egal(a.stats.bandes_dans_zonage_ha, 1.32, 0.001, 'plate-forme');
  const b = await lancer(d, { largeurs: { departementale: 10 }, references: { departementale: 'chaussee' }, margeEmprise: 20 });
  egal(b.stats.bandes_dans_zonage_ha, 1.20, 0.001, 'chaussée');
  vrai(BASE.departements['13'].largeurs.departementale.reference === 'plateforme', '13 : chaussée et accotement stabilisé');
  vrai(BASE.departements['30'].largeurs.departementale.reference === 'chaussee', '30 : chaussée revêtue');
  vrai(BASE.departements['83'].largeurs.autoroute.reference === 'plateforme', '83 : plate-forme');
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I5 : non-cadastré');
await essai('non-cadastré loin de la voie : « à identifier », pas au gestionnaire', async () => {
  // Pas de cadastre : bande de 3 à 13 m de l'axe ; emprise présumée = chaussée 3 + accotement 1 + marge 5 = 9 m :
  // 600 × 2 × 6 m = 0,72 ha au département, 600 × 2 × 4 m = 0,48 ha à identifier.
  const r = await lancer(donnees({ routes: [route([[200, 500], [800, 500]])] }), { largeurs: { departementale: 10 } });
  egal(t(r).departement, 0.72, 0.003, 'département');
  egal(t(r).a_identifier, 0.48, 0.003, 'à identifier');
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I7 : délais et nouveaux essais');
await essai('un service qui répond 503 deux fois puis répond : réussi au troisième essai', async () => {
  reglerReseau({ delaiMs: 200, attentesMs: [5, 5, 5] });
  const vrai_fetch = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => { n++; return n < 3 ? new Response('', { status: 503 }) : new Response(JSON.stringify({ features: [{}] })); };
  try { const f = await wfsTout('BDTOPO_V3:commune', { cql: "code_insee='99999'" }, {}); egal(f.length, 1, 0, 'objets'); egal(n, 3, 0, 'essais'); } finally { globalThis.fetch = vrai_fetch; }
});
await essai('un service qui ne répond jamais : échec en temps borné, message clair', async () => {
  reglerReseau({ delaiMs: 100, attentesMs: [5, 5, 5] });
  const vrai_fetch = globalThis.fetch;
  globalThis.fetch = (url, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(o.signal.reason)));
  const t0 = Date.now();
  const veille = setInterval(() => {}, 20); // sous node, le minuteur d'AbortSignal.timeout ne garde pas le processus en vie
  let msg = '';
  try { await wfsTout('BDTOPO_V3:commune', { cql: "code_insee='99999'" }, {}); } catch (e) { msg = e.message; } finally { globalThis.fetch = vrai_fetch; clearInterval(veille); }
  vrai(/indisponible après 3 essai/.test(msg) && /pas de réponse/.test(msg), `message : ${msg}`);
  vrai(Date.now() - t0 < 2000, 'borné');
  reglerReseau({ delaiMs: 60000, attentesMs: [1000, 3000, 9000] });
});
await essai('zonage indisponible : pas d’erreur sèche, la reconstruction est proposée', async () => {
  const d = { ...donnees({ routes: [route([[200, 500], [800, 500]])] }), zonage: [], zonageErreur: 'HTTP 503' };
  const r = await lancer(d, { largeurs: { departementale: 10 } });
  vrai(r.vide && /Reconstruction par la BD Forêt/.test(r.message), r.message);
});

// ---------------------------------------------------------------------------------------------------------------
console.log('I8 : bornes des saisies');
await essai('refus : accotement 50, largeur −5 ou 25, chaussée −10, rayon 10 000', async () => {
  const base = { ...structuredClone(PARAMS_DEFAUT) };
  vrai(validerParams(base).length === 0, 'défauts acceptés');
  vrai(validerParams({ ...base, accotement: 50 }).length === 1, 'accotement');
  vrai(validerParams({ ...base, largeurs: { communale: -5 } }).length === 1, 'largeur négative');
  vrai(validerParams({ ...base, largeurs: { communale: 25 } }).length === 1, 'largeur > 20');
  vrai(validerParams({ ...base, chaussee: { Chemin: -10 } }).length === 1, 'chaussée');
  vrai(validerParams({ ...base, rayonConstructions: 10000 }).length === 1, 'rayon');
  let msg = '';
  try { await lancer(donnees({ routes: [route([[200, 500], [800, 500]])] }), { accotement: 50, largeurs: { departementale: 10 } }); } catch (e) { msg = e.message; }
  vrai(/Paramètres refusés/.test(msg), 'le moteur refuse aussi');
});

// ---------------------------------------------------------------------------------------------------------------
console.log('Mineurs');
await essai('M1 : « A péage » sans accent ni gestionnaire → concessionnaire', () => {
  const c = classerRoute({ ...RD, nature: 'Type autoroutier', cpx_classement_administratif: 'Autoroute', cpx_gestionnaire: '', acces_vehicule_leger: 'A péage' }, PARAMS_DEFAUT, 'X');
  vrai(c.resp === 'concessionnaire', c.resp);
});
await essai('M2 : « Direction des routes du Département » n’est pas l’État ; « DIRMed » l’est', () => {
  const a = classerRoute({ ...RD, cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'Direction des routes du Département' }, PARAMS_DEFAUT, 'X');
  const b = classerRoute({ ...RD, cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'DIRMed' }, PARAMS_DEFAUT, 'X');
  vrai(a.resp === 'departement' && b.resp === 'etat', `${a.resp} / ${b.resp}`);
});
await essai('M3 : voie sans classement des deux côtés dans une commune voisine', () => {
  const c = classerRoute({ ...RD, cpx_classement_administratif: null, cpx_gestionnaire: null, insee_commune_gauche: '13041', insee_commune_droite: '13041' }, PARAMS_DEFAUT, { insee: '13040', nom: 'Fuveau' });
  vrai(/Commune voisine \(INSEE 13041\)/.test(c.gest), c.gest);
});
await essai('M4 : champ BD TOPO « prive » lu ; M5 : voie revêtue « Physiquement impossible » écartée', () => {
  const c = classerRoute({ ...RD, cpx_classement_administratif: null, cpx_gestionnaire: null, prive: true }, PARAMS_DEFAUT, 'X');
  vrai(c.prive === 'bdtopo', String(c.prive));
  vrai(classerRoute({ ...RD, cpx_classement_administratif: null, acces_vehicule_leger: 'Physiquement impossible' }, PARAMS_DEFAUT, 'X') === null, 'M5');
});
await essai('M12 : le CSV neutralise les formules', () => {
  const texte = csv({ parcelles: [{ idu: '=1+1', section: '@A', numero: '-x', m2_total: 1, m2_gestionnaire: 0, m2_proprietaire: 0,
    m2_voisin: 0, m2_voie_privee: 0, gestionnaires: '+Département', regles: 'R11', parcelles_voisines_origine: '' }] },
  { commune: 'Essai', insee: '99999' });
  vrai(texte.includes(";'=1+1;'@A;'-x;") && texte.includes("'+Département"), texte.split('\r\n')[1]);
});

console.log(`\n${reussis} essai(s) réussi(s), ${echecs} échec(s).`);
process.exit(echecs ? 1 : 0);
