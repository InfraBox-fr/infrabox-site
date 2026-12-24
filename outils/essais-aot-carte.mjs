// Essais de la carte « Je valorise mon domaine public » (site/modules/aot/carte.html, lot 2 du module AOT), sans
// cadriciel ni dépendance ni réseau (données simulées, fetch simulé).
// Lancer depuis la racine du dépôt :  node outils/essais-aot-carte.mjs
//
//  1. Géométrie : aire, point dans un polygone (simple et indexé), échantillonnage par balayage, emprises.
//  2. Personnes publiques : lecture du fichier compact d'une commune.
//  3. Domanialité : tronçons de route, exception routière (chaussée, couloir), alertes qui ne changent pas le libellé.
//  4. Calcul d'une commune simulée : non cadastré → public supposé ; parcelle publique → privé supposé ; exception de
//     l'autoroute ; chemin cadastré écarté ; route voisine hors de la commune ; synthèse.
//  5. Adresse de l'assistant : construite par la carte, relue par l'assistant (entree.mjs) sans perte.
//  6. Lecture des services (fetch simulé) : pagination triée, 404, refus 403 sans nouvelle tentative, hôtes.
//  7. Page : bandeau maquette, hôtes permis, vocabulaire, navigation, Leaflet du site.
// Code de sortie 1 si un essai échoue.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
const MOD = path.join(SITE, 'modules', 'aot');
const lire = (...p) => readFileSync(path.join(...p), 'utf8');
const imp = f => import(pathToFileURL(path.join(MOD, 'js', f)).href);
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}

const G = await imp('carte-geometrie.mjs');
const RG = await imp('carte-regles.mjs');
const C = await imp('carte-calcul.mjs');
const DN = await imp('carte-donnees.mjs');
const E = await imp('entree.mjs');
const M = await imp('modeles.mjs');

// --- Commune simulée : carré de 1 km × 1 km près de (5,5° E ; 43,7° N), coordonnées construites en mètres locaux ---
const LON0 = 5.5, LAT0 = 43.7;
const P = G.projectionLocale(LON0, LAT0);
const deg = (x, y) => P.versDegres([x, y]).map(v => Math.round(v * 1e9) / 1e9);
const rect = (x0, y0, x1, y1) => [[deg(x0, y0), deg(x1, y0), deg(x1, y1), deg(x0, y1), deg(x0, y0)]];
const ligne = pts => ({ type: 'LineString', coordinates: pts.map(([x, y]) => deg(x, y)) });
const feat = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const FC = features => ({ type: 'FeatureCollection', features });

console.log('1. Géométrie');
await essai('aire d’un carré troué et d’un multipolygone', () => {
  const sq = [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]], [[40, 40], [60, 40], [60, 60], [40, 60], [40, 40]]];
  assert.equal(G.aire([sq]), 9600);
  assert.equal(G.aire([sq, [[[200, 0], [210, 0], [210, 10], [200, 10], [200, 0]]]]), 9700);
});
await essai('point dans un polygone : simple et indexé par bandes donnent la même réponse', () => {
  const poly = [[[0, 0], [300, 20], [280, 260], [120, 180], [10, 240], [0, 0]], [[100, 60], [160, 60], [160, 120], [100, 120], [100, 60]]];
  const idx = G.indexPolygone([poly], 17);
  let graine = 7; const alea = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) { const x = alea() * 320 - 10, y = alea() * 280 - 10; assert.equal(idx.contient(x, y), G.dansPolygones(x, y, [poly]), `${x},${y}`); }
});
await essai('échantillonnage par balayage : points tous intérieurs, nombre × pas² ≈ aire (losange, carré troué)', () => {
  const lo = [[[0, 50], [50, 0], [100, 50], [50, 100], [0, 50]]];
  let n = 0, hors = 0;
  const r = G.echantillonner([lo], (x, y) => { n++; if (!G.dansPolygones(x, y, [lo])) hors++; }, { cible: 5000 });
  assert.equal(hors, 0); assert.equal(r.n, n);
  assert.ok(Math.abs(n * r.pas * r.pas - 5000) / 5000 < 0.03, `${n * r.pas * r.pas}`);
  const sq = [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]], [[40, 40], [60, 40], [60, 60], [40, 60], [40, 40]]];
  assert.equal(G.echantillonner([sq], () => {}, { cible: 9600, pasMin: 1, pasMax: 1 }).n, 9600);
});
await essai('emprise d’un segment épais et projection locale aller-retour', () => {
  const e = G.indexEmprises([{ id: 3, lignes: [[[0, 0], [100, 0]]], demiLargeur: 5 }]);
  assert.equal(e.couvre(50, 4.9), 3); assert.equal(e.couvre(50, 5.1), -1); assert.equal(e.couvre(104, 0), 3); assert.equal(e.couvre(106, 0), -1);
  const [lon, lat] = P.versDegres([1000, -500]); const [x, y] = P.versMetres([lon, lat]);
  assert.ok(Math.abs(x - 1000) < 1e-6 && Math.abs(y + 500) < 1e-6);
});

console.log('2. Personnes publiques');
// Fichier d'une commune au format de outils/parcelles_publiques (la production et le tri des personnes publiques sont
// essayés dans essais-parcelles-publiques.mjs).
const PM = {
  f: 1, m: 2026, i: '99999', l: 5,
  p: [['COMMUNE DE TESTVILLE', '219999001', 'C'], ['ETAT PAR DIRECTION DE L IMMOBILIER DE L ETAT', '110000001', 'E'],
    ['ETAT PAR LE MINISTERE DE L EQUIPEMENT', '110000002', 'E'], ['DEPARTEMENT DE TEST', '220000001', 'D'],
    ['COMMUNE DE AILLEURS', '214300001', 'C']],                  // 4 : commune d'un autre département (SIREN 2143…)
  t: { 0: '0000A1,4,6 001BC12-14', '1,2Z': '0000A2', 1: '0000A3', 3: '0000A10', 4: '0000A11' },
};
await essai('fichier d’une commune : sections, suites de numéros, droits, titulaires, SIREN d’un autre département', () => {
  const pub = RG.parcellesPubliques(PM);
  assert.deepEqual([...pub.keys()].sort(), ['999990000A0001', '999990000A0002', '999990000A0003', '999990000A0004', '999990000A0006', '999990000A0010',
    '999990000A0011', '99999001BC0012', '99999001BC0013', '99999001BC0014']);
  assert.equal(pub.get('999990000A0001').groupe, 'Commune'); assert.equal(pub.get('999990000A0010').groupe, 'Département');
  assert.equal(pub.get('999990000A0002').proprietaire.droit, 'P'); assert.equal(pub.get('999990000A0002').groupe, 'État');
  assert.deepEqual(pub.get('999990000A0002').autres, ['ETAT PAR LE MINISTERE DE L EQUIPEMENT (gestionnaire (bien de l’État))']);
  assert.equal(pub.get('999990000A0011').anomalie, true);
  assert.equal(pub.get('999990000A0001').anomalie, false);
});
await essai('Corse, outre-mer, arrondissements de Marseille : identifiants et SIREN lus ; fichier absent ou d’un autre format : rien', () => {
  const lire1 = (i, l, siren, t) => { const [[idu, x]] = RG.parcellesPubliques({ f: 1, i, l, p: [['COMMUNE', siren, 'C']], t: { 0: t } }); return [idu, x.anomalie]; };
  assert.deepEqual(lire1('2A004', 5, '212000046', '000AB7'), ['2A004000AB0007', false]);
  assert.deepEqual(lire1('97411', 5, '219740115', '000AB7'), ['97411000AB0007', false]);
  assert.deepEqual(lire1('13055', 8, '211300553', '201801AB7'), ['13201801AB0007', false]);
  for (const x of [null, undefined, {}, { proprietaires: [], parcelles: {} }, { ...PM, f: 2 }]) assert.equal(RG.parcellesPubliques(x).size, 0);
});
await essai('chaque groupe a son libellé de légende ; une section de commune relève de la commune', () => {
  for (const g of RG.GROUPES) assert.equal(RG.CATEGORIES['prive-' + g]?.domaine, 'prive', g);
  assert.equal(RG.CLE_GROUPE['Section de commune'], 'commune');
  assert.equal(RG.lireParcelle({ groupe: 'Section de commune' }).libelle, 'Domaine privé supposé');
});

console.log('3. Domanialité');
await essai('tronçons : autoroute et nationale → État ; départementale → département ; voie revêtue → commune ; chemin → à vérifier', () => {
  assert.equal(RG.classeRoute({ cpx_classement_administratif: 'Autoroute', nature: 'Type autoroutier', cpx_numero: 'A8' }).cle, 'etat');
  assert.equal(RG.classeRoute({ cpx_classement_administratif: 'Nationale', nature: 'Route à 2 chaussées' }).categorie, 'route-etat');
  const d = RG.classeRoute({ cpx_classement_administratif: 'Départementale', cpx_gestionnaire: 'Vaucluse', nature: 'Route à 1 chaussée', cpx_numero: 'D973' });
  assert.equal(d.cle, 'departement'); assert.equal(d.gestionnaire, 'Département (Vaucluse)');
  assert.equal(RG.classeRoute({ nature: 'Route à 1 chaussée' }).categorie, 'voie-communale');
  const ch = RG.classeRoute({ nature: 'Chemin' }); assert.equal(ch.categorie, 'chemin'); assert.equal(ch.aVerifier, true); assert.match(ch.gestionnaire, /à vérifier/);
  assert.equal(RG.classeRoute({ nature: 'Route à 1 chaussée', prive: true }), null);
  assert.equal(RG.classeRoute({ nature: 'Route à 1 chaussée', fictif: true }), null);
  assert.equal(RG.classeRoute({ nature: 'Bac ou liaison maritime' }), null);
  assert.equal(RG.largeur({ nature: 'Chemin' }), 3); assert.equal(RG.largeur({ nature: 'Chemin', largeur_de_chaussee: 4.5 }), 4.5);
});
await essai('exception routière : chaussée ≥ 25 % ou (≥ 1 500 m² et ≥ 10 %) ; couloir ≥ 80 % ; sinon rien', () => {
  assert.equal(RG.exceptionRoutiere({ part: 0.25, m2: 100 }), 'chaussee');
  assert.equal(RG.exceptionRoutiere({ part: 0.24, m2: 100 }), null);
  assert.equal(RG.exceptionRoutiere({ part: 0.12, m2: 1600 }), 'chaussee');
  assert.equal(RG.exceptionRoutiere({ part: 0.09, m2: 5000 }), null);
  assert.equal(RG.exceptionRoutiere(null, { part: 0.8 }), 'couloir');
  assert.equal(RG.exceptionRoutiere(null, { part: 0.79 }), null);
  assert.equal(RG.exceptionRoutiere({ part: 0.1, m2: 650 }, { part: 0.73, m2Chaussee: 650 }), 'couloir');   // la parcelle porte la route de son propriétaire
  assert.equal(RG.exceptionRoutiere({ part: 0.1, m2: 650 }, { part: 0.49, m2Chaussee: 650 }), null);
  assert.equal(RG.exceptionRoutiere({ part: 0.01, m2: 50 }, { part: 0.73, m2Chaussee: 50 }), null);
  assert.equal(RG.exceptionRoutiere(null, null), null);
  assert.deepEqual(Object.keys(RG.SEUIL_EMPRISE.couloirs).sort(), ['Département', 'État']);   // jamais pour une commune
});
await essai('libellés : parcelle publique → privé supposé ; exception → public supposé ; alertes sans effet sur le libellé', () => {
  const pub = { groupe: 'Commune', anomalie: false };
  let r = RG.lireParcelle(pub, {});
  assert.equal(r.libelle, 'Domaine privé supposé'); assert.equal(r.acte, RG.ACTE_PRIVE); assert.equal(r.domanialite, 'prive');
  r = RG.lireParcelle(pub, { indices: [{ type: 'zone', categorie: 'Science et enseignement', nature: 'Enseignement primaire', m2: 900 }] });
  assert.equal(r.libelle, 'Domaine privé supposé'); assert.deepEqual(r.alertes, [RG.ALERTE_SERVICE]);
  r = RG.lireParcelle(pub, { indices: [{ type: 'cimetiere', m2: 900 }, { type: 'zone', categorie: 'Industriel et commercial', nature: 'Zone industrielle', m2: 900 }] });
  assert.equal(r.libelle, 'Domaine privé supposé'); assert.deepEqual(r.alertes, [RG.ALERTE_SERVICE]);
  assert.deepEqual(RG.lireParcelle(pub, { indices: [{ type: 'zone', categorie: 'Industriel et commercial', nature: 'Zone industrielle', m2: 900 }] }).alertes, []);
  r = RG.lireParcelle({ groupe: 'État' }, { couverture: { part: 0.4, m2: 800, detail: 'autoroute A8' } });
  assert.equal(r.libelle, 'Domaine public supposé'); assert.equal(r.acte, RG.ACTE_PUBLIC); assert.equal(r.regle, 'chaussee'); assert.match(r.motif, /40 %/);
  r = RG.lireParcelle({ groupe: 'État' }, { couverture: { part: 0.1, m2: 80 }, couloir: { part: 0.95, distance: 40, detail: 'autoroute A8' } });
  assert.equal(r.regle, 'couloir'); assert.equal(r.libelle, 'Domaine public supposé'); assert.match(r.motif, /talus/);
  r = RG.lireParcelle(pub, { couverture: { part: 0.1, m2: 80 } });
  assert.equal(r.libelle, 'Domaine privé supposé'); assert.deepEqual(r.alertes, [RG.ALERTE_VOIRIE]);
  assert.deepEqual(RG.lireParcelle({ groupe: 'Commune', anomalie: true }, {}).alertes, [RG.ALERTE_SIREN]);
});

console.log('4. Commune simulée');
// Parcelles (mètres locaux) : A0001 commune (école) ; A0002 État, bande de l'autoroute (y 400 à 440) ; A0003 État, bord
// de l'autoroute (y 440 à 470, hors chaussée) ; A0004 commune loin de tout ; A0005 privée (SCI), traversée par un chemin ;
// A0006 privée + commune ; A0012 privée sans propriétaire public connu ; le reste du carré n'est pas cadastré.
const commune = feat({ type: 'Polygon', coordinates: rect(0, 0, 1000, 1000) }, { code_insee: '99999', nom_officiel: 'Testville' });
const parcelle = (idu, r) => feat({ type: 'Polygon', coordinates: rect(...r) }, { idu, section: idu.slice(8, 10), numero: idu.slice(10), contenance: Math.round((r[2] - r[0]) * (r[3] - r[1])) });
const PARCELLES = FC([
  parcelle('999990000A0001', [50, 50, 150, 150]),
  parcelle('999990000A0002', [0, 400, 500, 440]),
  parcelle('999990000A0003', [0, 440, 500, 470]),
  parcelle('999990000A0004', [800, 800, 900, 900]),
  parcelle('999990000A0005', [600, 600, 700, 700]),
  parcelle('999990000A0006', [300, 50, 400, 150]),
  parcelle('999990000A0012', [600, 100, 700, 200]),
]);
const TRONCONS = FC([
  feat(ligne([[0, 415], [500, 415]]), { cleabs: 'T1', nature: 'Type autoroutier', largeur_de_chaussee: 10, cpx_classement_administratif: 'Autoroute', cpx_numero: 'A99', cpx_gestionnaire: 'CONCESSION TEST' }),
  feat(ligne([[0, 425], [500, 425]]), { cleabs: 'T2', nature: 'Type autoroutier', largeur_de_chaussee: 10, cpx_classement_administratif: 'Autoroute', cpx_numero: 'A99' }),
  feat(ligne([[200, 0], [200, 380]]), { cleabs: 'T3', nature: 'Route à 1 chaussée', largeur_de_chaussee: 6, nom_collaboratif_gauche: 'RUE DE LA MAIRIE' }),
  feat(ligne([[650, 590], [650, 710]]), { cleabs: 'T4', nature: 'Chemin' }),                     // dans la parcelle privée
  feat(ligne([[750, 300], [750, 500]]), { cleabs: 'T5', nature: 'Chemin' }),                     // non cadastré
  feat(ligne([[900, 0], [900, 300]]), { cleabs: 'T6', nature: 'Route à 1 chaussée', prive: true }),
  feat(ligne([[1100, 0], [1100, 300]]), { cleabs: 'T7', nature: 'Route à 1 chaussée' }),         // hors commune
]);
const ZONES = FC([feat({ type: 'Polygon', coordinates: rect(60, 60, 140, 140) }, { cleabs: 'Z1', nature: 'Enseignement primaire', categorie: 'Science et enseignement' }),
  feat({ type: 'Polygon', coordinates: rect(220, 600, 260, 640) }, { cleabs: 'Z2', nature: 'Espace public', categorie: 'Culture et loisirs' })]);
const EAU = FC([feat({ type: 'Polygon', coordinates: rect(0, 950, 1000, 980) }, { cleabs: 'E1', nature: 'Ecoulement naturel', cpx_toponyme_de_cours_d_eau: 'le Ruisseau' }),
  feat({ type: 'Polygon', coordinates: rect(820, 820, 840, 840) }, { cleabs: 'E2', nature: 'Réservoir-bassin' })]);
const SIM = C.calculer({ commune, pm: PM, parcelles: PARCELLES, troncons: TRONCONS, eau: EAU, zones: ZONES, equipements: FC([]), terrains: FC([]), cimetieres: FC([]) });
const parc = idu => SIM.parcelles.find(p => p.idu === idu);
await essai('parcelles publiques : privé supposé par défaut, école signalée sans changer le libellé', () => {
  assert.equal(SIM.parcelles.length, 5);                       // A0001, A0002, A0003, A0004, A0006 (A0010, A0011 absentes du plan)
  assert.equal(SIM.parcellesSansGeometrie, 5);
  assert.equal(parc('999990000A0004').lecture.libelle, 'Domaine privé supposé');
  assert.equal(parc('999990000A0001').lecture.libelle, 'Domaine privé supposé');
  assert.ok(parc('999990000A0001').lecture.alertes.includes(RG.ALERTE_SERVICE));
  assert.equal(parc('999990000A0006').proprietaire, 'COMMUNE DE TESTVILLE');
});
await essai('exception : la bande de l’autoroute (chaussée) et son bord (couloir de l’État) passent en public supposé', () => {
  const a = parc('999990000A0002'), b = parc('999990000A0003');
  assert.equal(a.lecture.regle, 'chaussee'); assert.equal(a.lecture.libelle, 'Domaine public supposé'); assert.equal(a.gestionnaireCle, 'etat');
  assert.ok(a.couverture.part > 0.45 && a.couverture.part < 0.55, String(a.couverture.part));   // 2 × 10 m sur 40 m
  assert.equal(b.lecture.regle, 'couloir'); assert.equal(b.lecture.libelle, 'Domaine public supposé');
  assert.equal(SIM.synthese.exceptions, 2);
});
await essai('autoroute cadastrée au nom de l’État, parcelle plus large que la route : public supposé ; une forêt traversée reste en privé supposé', () => {
  const parcelles = FC([parcelle('999990000A0003', [0, 400, 100, 510]), parcelle('999990000A0002', [100, 300, 300, 600]), parcelle('999990000A0004', [0, 510, 100, 600])]);
  const r = C.calculer({ commune, pm: PM, parcelles, troncons: FC([feat(ligne([[0, 415], [500, 415]]), { cleabs: 'A', nature: 'Type autoroutier', largeur_de_chaussee: 10, cpx_classement_administratif: 'Autoroute', cpx_numero: 'A99' })]) });
  const lu = i => r.parcelles.find(p => p.idu === i);
  assert.ok(lu('999990000A0003').couverture.part < 0.1, String(lu('999990000A0003').couverture.part));
  assert.equal(lu('999990000A0003').lecture.regle, 'couloir'); assert.equal(lu('999990000A0003').lecture.libelle, 'Domaine public supposé');
  assert.equal(lu('999990000A0002').lecture.libelle, 'Domaine privé supposé'); assert.ok(lu('999990000A0002').lecture.alertes.includes(RG.ALERTE_VOIRIE));
  assert.ok(!/certain/i.test(JSON.stringify(r)));
});
await essai('route qui longe la commune sans y entrer : son emprise compte pour les parcelles, elle n’est pas montrée', () => {
  const bord = [parcelle('999990000A0003', [970, 500, 1000, 700]), parcelle('999990000A0004', [970, 100, 1000, 300])];
  const route = (id, y0, y1, plus) => feat(ligne([[1012, y0], [1012, y1]]), { cleabs: id, nature: 'Route à 2 chaussées', largeur_de_chaussee: 14, ...plus });
  const r = C.calculer({ commune, pm: PM, parcelles: FC(bord), troncons: FC([route('N1', 450, 750, { cpx_classement_administratif: 'Nationale', cpx_numero: 'N99' }), route('V1', 50, 350, {})]) });
  const [etat, com] = ['999990000A0003', '999990000A0004'].map(i => r.parcelles.find(p => p.idu === i));
  assert.equal(etat.lecture.regle, 'couloir'); assert.equal(etat.lecture.libelle, 'Domaine public supposé'); assert.equal(etat.gestionnaireCle, 'etat');
  assert.equal(com.lecture.libelle, 'Domaine privé supposé');   // jamais de couloir pour une commune
  assert.equal(r.troncons.length, 0); assert.equal(r.tronconsCadastres, 0);
});
await essai('non cadastré → public supposé ; chemin dans une parcelle privée, voie privée et hors commune écartés', () => {
  const ids = SIM.troncons.map(t => t.cleabs).sort();
  assert.deepEqual(ids, ['T3', 'T5']);                          // T1/T2 sur des parcelles publiques, T4 cadastré, T6 privé, T7 hors commune
  const t3 = SIM.troncons.find(t => t.cleabs === 'T3');
  assert.equal(t3.categorie, 'voie-communale'); assert.ok(Math.abs(t3.surface - 380 * 6) < 30, String(t3.surface));
  const t5 = SIM.troncons.find(t => t.cleabs === 'T5');
  assert.equal(t5.categorie, 'chemin'); assert.equal(t5.aVerifier, true);
  assert.equal(SIM.tronconsCadastres, 3);                       // T1, T2 (parcelles publiques) et T4 (parcelle privée)
});
await essai('surfaces : cours d’eau (à vérifier) et place non cadastrée ; bassin hors liste écarté', () => {
  const eau = SIM.surfaces.find(s => s.type === 'eau');
  assert.ok(eau && eau.aVerifier && Math.abs(eau.surface - 30000) / 30000 < 0.03, JSON.stringify(eau && eau.surface));
  assert.ok(SIM.surfaces.some(s => s.type === 'place' && Math.abs(s.surface - 1600) / 1600 < 0.05));
  assert.ok(!SIM.surfaces.some(s => s.cleabs === 'E2'));
});
await essai('synthèse par propriétaire public', () => {
  const noms = SIM.synthese.proprietaires.map(p => p.nom).sort();
  assert.deepEqual(noms, ['COMMUNE DE TESTVILLE', 'ETAT PAR DIRECTION DE L IMMOBILIER DE L ETAT']);
  const etat = SIM.synthese.proprietaires.find(p => p.groupe === 'État');
  assert.equal(etat.n, 2); assert.equal(etat.exceptions, 2);
  assert.ok(SIM.synthese.categories['parcelle-voirie'].m2 > 0 && SIM.synthese.categories['prive-Commune'].n === 3);
  assert.ok(Math.abs(SIM.synthese.publicM2 + SIM.synthese.priveM2 - Object.values(SIM.synthese.categories).reduce((s, c) => s + c.m2, 0)) < 1e-6);
});
await essai('fichier absent pour la commune : seul le domaine public supposé', () => {
  const r = C.calculer({ commune, pm: null, parcelles: PARCELLES, troncons: TRONCONS, eau: EAU, zones: ZONES });
  assert.equal(r.parcelles.length, 0); assert.equal(r.couverturePm, false);
  assert.ok(r.troncons.length >= 1);
  assert.ok(!r.troncons.some(t => t.cleabs === 'T4'));         // la parcelle privée reste cadastrée
});

console.log('5. Adresse de l’assistant');
await essai('parcelle publique : ?insee&section&numero&domanialite=prive&gestionnaire, relue par l’assistant', () => {
  const p = parc('999990000A0004');
  const url = RG.urlAssistant({ insee: p.insee, section: p.section, numero: p.numero, domanialite: p.lecture.domanialite, gestionnaire: p.gestionnaireCle });
  assert.equal(url, 'index.html?insee=99999&section=0A&numero=0004&domanialite=prive&gestionnaire=commune');
  const q = url.slice(url.indexOf('?'));
  const params = E.parametresDeLAdresse(q, '');
  const r = E.preremplir(M.nouvelleSaisie(), params);
  assert.deepEqual(r.ignores, []); assert.equal(r.lireParcelle, true);
  assert.equal(r.saisie.domanialite, 'prive'); assert.equal(r.saisie.forme, 'convention'); assert.equal(r.saisie.domanialiteCorrigee, false);
});
await essai('exception routière : domanialite=public sur une parcelle → l’assistant retient le public avec l’alerte de correction', () => {
  const p = parc('999990000A0002');
  const url = RG.urlAssistant({ insee: p.insee, section: p.section, numero: p.numero, domanialite: p.lecture.domanialite, gestionnaire: p.gestionnaireCle });
  assert.match(url, /domanialite=public&gestionnaire=etat$/);
  const r = E.preremplir(M.nouvelleSaisie(), E.parametresDeLAdresse(url.slice(url.indexOf('?')), ''));
  assert.equal(r.saisie.domanialite, 'public'); assert.equal(r.saisie.domanialiteCorrigee, true); assert.deepEqual(r.ignores, []);
});
await essai('surface non cadastrée : #cadastre=non&lat&lon&lieu&domanialite=public&gestionnaire, relue sans perte', () => {
  const url = RG.urlAssistant({ lat: 43.6912345678, lon: 5.5012345678, lieu: 'RUE DE LA MAIRIE, voie communale (Testville)\n', domanialite: 'public', gestionnaire: 'commune' });
  assert.ok(url.startsWith('index.html#cadastre=non&lat=43.691235&lon=5.501235&lieu='));
  const r = E.preremplir(M.nouvelleSaisie(), E.parametresDeLAdresse('', url.slice(url.indexOf('#'))));
  assert.deepEqual(r.ignores, []);
  assert.equal(r.saisie.cadastre, 'non'); assert.equal(r.saisie.domanialite, 'public'); assert.equal(r.saisie.lieu.libelle, 'RUE DE LA MAIRIE, voie communale (Testville)');
  assert.equal(r.saisie.lieu.lat, 43.691235);
  // gestionnaire inconnu (cours d'eau) : non transmis plutôt qu'invalide
  assert.ok(!RG.urlAssistant({ lat: 43.7, lon: 5.5, lieu: 'x', domanialite: 'public', gestionnaire: null }).includes('gestionnaire'));
  assert.equal(RG.decouperIdu('ABC'), null);
  assert.deepEqual(RG.decouperIdu('84089000AB0100'), { insee: '84089', prefixe: '000', section: 'AB', numero: '0100' });
});

console.log('6. Lecture des services');
const reponse = (corps, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(corps), json: async () => corps });
await essai('pagination : première page triée, pages suivantes triées, toutes les entités une fois', async () => {
  const vus = [];
  const f = async url => {
    vus.push(url);
    const u = new URL(url); const start = Number(u.searchParams.get('STARTINDEX') || 0);
    assert.equal(u.searchParams.get('SORTBY'), 'cleabs'); assert.equal(u.host, 'data.geopf.fr');
    const n = Math.min(5000, 7300 - start);
    return reponse({ numberMatched: 7300, features: Array.from({ length: n }, (_, i) => ({ id: start + i })) });
  };
  const fc = await DN.lireCouche('troncons', DN.cqlEmprise([5.4, 43.6, 5.6, 43.8]), { fetch: f, attentesMs: [] });
  assert.equal(fc.features.length, 7300); assert.equal(new Set(fc.features.map(x => x.id)).size, 7300); assert.equal(vus.length, 2);
  assert.match(decodeURIComponent(vus[0]), /BBOX\(geometrie,5\.39800,43\.59800,5\.60200,43\.80200,'EPSG:4326'\)/);
});
await essai('parcelles publiques : un seul fichier, celui de la commune ; dossier à trois chiffres outre-mer', async () => {
  const vus = [];
  const f = async url => { vus.push(url); return reponse(PM); };
  for (const i of ['84089', '2A004', '97411']) await DN.lireParcellesPubliques(i, { fetch: f });
  assert.deepEqual(vus.map(u => u.split('/site/')[1]), ['donnees/parcelles-publiques/84/84089.json', 'donnees/parcelles-publiques/2A/2A004.json', 'donnees/parcelles-publiques/974/97411.json']);
  assert.equal(await DN.lireParcellesPubliques('84089', { fetch: async () => reponse({}, 404) }), null);
});
await essai('404 → null ; 403 → refus sans nouvelle tentative ; 5xx → nouvelles tentatives', async () => {
  let n = 0;
  assert.equal(await DN.lireJson('https://data.geopf.fr/x', { fetch: async () => { n++; return reponse({}, 404); }, attentesMs: [1, 1] }), null);
  assert.equal(n, 1); n = 0;
  await assert.rejects(DN.lireJson('https://data.geopf.fr/wfs/ows?x', { fetch: async () => { n++; return reponse({}, 403); }, attentesMs: [1, 1] }), /BD TOPO\) indisponible \(HTTP 403\)/);
  assert.equal(n, 1); n = 0;
  await assert.rejects(DN.lireJson('https://data.geopf.fr/wfs/ows?x', { fetch: async () => { n++; return reponse({}, 503); }, attentesMs: [1, 1] }));
  assert.equal(n, 3);
});
await essai('commune : code INSEE validé, filtre CQL sur code_insee ; recherche par nom sur le géocodage de l’IGN', async () => {
  await assert.rejects(DN.lireCommune('8408'), /5 caractères/);
  let vu = '';
  const f = async url => { vu = url; return reponse(url.includes('geocodage') ? { features: [{ properties: { citycode: '84089', label: 'Pertuis', context: '84, Vaucluse' } }] } : { features: [{ properties: { code_insee: '84089', nom_officiel: 'Pertuis' } }] }); };
  assert.equal((await DN.lireCommune('84089', { fetch: f })).properties.nom_officiel, 'Pertuis');
  assert.match(decodeURIComponent(vu), /CQL_FILTER=\(code_insee='84089'\)/);
  const r = await DN.chercherCommunes('Pertuis', { fetch: f });
  assert.deepEqual(r, [{ insee: '84089', libelle: 'Pertuis (84089)', contexte: '84, Vaucluse' }]);
  assert.match(vu, /^https:\/\/data\.geopf\.fr\/geocodage\/search\?q=Pertuis&type=municipality/);
});

console.log('7. Page');
const html = lire(MOD, 'carte.html');
const sources = ['carte-app.mjs', 'carte-mobile.mjs', 'carte-donnees.mjs', 'carte-calcul.mjs', 'carte-regles.mjs', 'carte-geometrie.mjs', 'carte-lot.mjs', 'carte-worker.mjs'].map(f => [f, lire(MOD, 'js', f)]);
await essai('bandeau « maquette, aucune valeur juridique » et formules prudentes', () => {
  assert.match(html, /<details class="ch-avertit"><summary class="ch-cadre"><b>Maquette<span class="long"> de démonstration<\/span> — aucune valeur juridique\.<\/b>/);
  assert.match(html, /domaine public supposé/); assert.match(html, /domaine privé supposé/); assert.match(html, /à vérifier/);
  for (const t of [html, lire(MOD, 'css', 'carte.css'), ...sources.map(s => s[1])]) assert.ok(!/ill[ée]gal|caduc|obsol[èe]te/i.test(t));
});
await essai('hôtes : data.geopf.fr seulement (et les fichiers du site) ; rien d’OpenStreetMap, de Google, d’api-adresse, de static.data.gouv, de Légifrance', () => {
  for (const [f, t] of [['carte.html', html], ...sources]) {
    const hotes = [...t.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m => m[1].toLowerCase());
    for (const h of hotes) assert.ok(['data.geopf.fr'].includes(h), `${f} : ${h}`);
    assert.ok(!/openstreetmap|osm\.org|google|api-adresse|static\.data\.gouv|legifrance|apicarto/i.test(t.replace(/\/\/.*$/gm, '')), f);
  }
  assert.ok(!/fetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB/.test(lire(MOD, 'js', 'carte-mobile.mjs')));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(lire(MOD, 'js', 'carte-app.mjs') + lire(MOD, 'js', 'carte-mobile.mjs')));
});
await essai('Leaflet du site (copie locale), navigation « Plus », socle mobile avant le script du téléphone, lien vers l’assistant', () => {
  assert.match(html, /<script src="\.\.\/debroussaillement\/lib\/leaflet-1\.9\.4\/leaflet\.js"><\/script>/);
  assert.match(html, /<nav data-ib-navigation data-racine="\.\.\/\.\.\/" data-actif="plus" data-item="aot-carte"/);
  assert.ok(html.indexOf('commun/mobile.js') < html.indexOf('js/carte-mobile.mjs'));
  assert.match(html, /<a href="index\.html">l’assistant de rédaction<\/a>/);
  assert.match(lire(MOD, 'index.html'), /<a href="carte\.html"/);
  assert.ok(!/13 et (le )?84|Vaucluse/.test(html + sources.map(s => s[1]).join('')));                 // toute la France
  for (const id of ['commune', 'suggestions', 'carte', 'fiche', 'legende', 'synthese', 't-categories', 't-proprietaires', 'etat']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<label for="commune">/);
});

console.log(`\n${reussis} essais réussis, ${echecs} en échec.`);
process.exit(echecs ? 1 : 0);
