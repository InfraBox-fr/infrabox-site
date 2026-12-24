// Essais du module de débroussaillement (site/modules/debroussaillement/), sans navigateur ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-debroussaillement.mjs
//
//  1. Bretelles : rattachées à leur route par la table du ministère, puis par contact ; jamais à la commune par défaut.
//  2. Terre-plein central : retiré des routes à chaussées séparées, et d'elles seules.
//  3. Accotement : la bande garde la largeur de l'arrêté, elle commence au bord de l'accotement.
//  4. Parcelles de l'État et des sociétés d'autoroute : au gestionnaire, au bord de leur propre route seulement.
//  5. Terrain sans parcelle (talus) : au gestionnaire sur toute la largeur, sauf là où deux gestionnaires se touchent ; bâtiments.
//  6. Exports, page et fichiers ; 7. la série d'essais du module lui-même.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.fetch = () => { throw new Error('aucun appel réseau dans les essais'); };
const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'debroussaillement');
const lire = (...p) => readFileSync(path.join(MODULE, ...p), 'utf8');
const { default: initGeosJs } = await import('../site/modules/debroussaillement/lib/geos-wasm-3.1.1/geos.esm.js');
const { default: proj4 } = await import('../site/modules/debroussaillement/lib/proj4-2.23.0/proj4.esm.js');
const { calculer, classerRoute, parametresDeFiche, PARAMS_DEFAUT, DEF_L93, RESPONSABLES, RESPONSABLES_PUBLICS_VOIE, REGLE_DOMAINE } = await import('../site/modules/debroussaillement/js/moteur.js');
const { rattacherBretelles, bretelleSansGestionnaire } = await import('../site/modules/debroussaillement/js/bretelles.js');
const { terrePleins, estChausseeSeparee, ECART_MAX } = await import('../site/modules/debroussaillement/js/chaussees-separees.js');
const { proprietaireDeRoute, domaineDesParcelles, estASaRoute } = await import('../site/modules/debroussaillement/js/domaine-voirie.js');
const { tableBretelles, personnesMoralesDe } = await import('../site/modules/debroussaillement/js/sources.js');
const { csv, kml, geojson, COULEURS } = await import('../site/modules/debroussaillement/js/exports.js');
const ARRETES = JSON.parse(lire('donnees', 'arretes.json')).departements;

let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}
const proche = (a, b, tol, quoi) => assert.ok(Math.abs((a || 0) - b) <= tol, `${quoi} : ${a} au lieu de ${b} (± ${tol})`);

// Une commune carrée de 1 km, toute dans le zonage ; coordonnées en mètres depuis un coin, en Lambert-93.
const geos = await initGeosJs();
proj4.defs('EPSG:2154', DEF_L93);
const P = proj4('EPSG:4326', 'EPSG:2154'), X0 = 900000, Y0 = 6260000;
const versL93 = c => (typeof c[0] === 'number' ? P.forward([c[0], c[1]]) : c.map(versL93));
const inv = ([x, y]) => P.inverse([X0 + x, Y0 + y]);
const rectangle = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(inv)] });
let n = 0;
const troncon = (pts, pr) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(inv) }, properties: { cleabs: `T${++n}`, etat_de_l_objet: 'En service', fictif: false,
  position_par_rapport_au_sol: '0', acces_vehicule_leger: 'Libre', prive: false, largeur_de_chaussee: 10, sens_de_circulation: 'Sens direct', cpx_numero: null, cpx_classement_administratif: null, cpx_gestionnaire: null, ...pr } });
const A50 = { nature: 'Type autoroutier', cpx_numero: 'A50', cpx_classement_administratif: 'Autoroute', cpx_gestionnaire: 'ESCOTA', acces_vehicule_leger: 'A péage' };
const N568 = { nature: 'Route à 2 chaussées', cpx_numero: 'N568', cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'DIR Méditerranée' };
const D8 = { nature: 'Route à 1 chaussée', cpx_numero: 'D8', cpx_classement_administratif: 'Départementale', cpx_gestionnaire: 'Bouches-du-Rhône', largeur_de_chaussee: 6, sens_de_circulation: 'Double sens' };
const BRETELLE = { nature: 'Bretelle', largeur_de_chaussee: 4 };
const AUT_1 = { nature: 'Route à 1 chaussée', cpx_numero: 'A52', cpx_classement_administratif: 'Autoroute', cpx_gestionnaire: 'ESCOTA', sens_de_circulation: 'Double sens' };
const parcelle = (idu, r) => ({ type: 'Feature', properties: { idu, section: 'AA', numero: idu.slice(-4) }, geometry: rectangle(...r) });
const donnees = ({ routes = [], parcelles = [], beta = [], zonesU = null, bretelles = null, personnesMorales = null } = {}) => ({
  commune: { type: 'Feature', properties: {}, geometry: rectangle(0, 0, 1000, 1000) },
  zonage: [{ type: 'Feature', properties: { zonage: 2 }, geometry: rectangle(-100, -100, 1100, 1100) }], zonageCouvert: true, foret: [], routes, fer: [], parcelles,
  constructions: { source: 'beta', features: beta }, plu: zonesU ? { ok: true, features: zonesU.map(z => ({ type: 'Feature', properties: { typezone: 'U' }, geometry: rectangle(...z) })) } : { ok: false, features: [] },
  avertissements: [], temps: {}, bretelles, personnesMorales });
const L13 = parametresDeFiche(ARRETES['13']);
const calcul = async (d, p = {}) => {
  const r = await calculer({ geos, proj4, donnees: d, commune: { insee: '99999', nom: 'Essai', dep: '13' }, params: { ...structuredClone(PARAMS_DEFAUT), ...structuredClone(L13), fer: false, geometries: false, margeEmprise: 20, ...p } });
  proche(Object.values(r.totaux.par_responsable_ha).reduce((a, b) => a + b, 0), r.stats.bandes_dans_zonage_ha, 0.03, 'la somme par responsable égale le total');
  return r;
};
const ha = r => r.totaux.par_responsable_ha;
const branche = (route, code, a, b, longueur) => [route, code, X0 + a[0], Y0 + a[1], X0 + b[0], Y0 + b[1], longueur];
const table = (...branches) => ({ branches });

console.log('1. Bretelles');
const rampe = pr => troncon([[300, 505], [400, 540], [500, 640]], { ...BRETELLE, ...pr });
const axe = troncon([[0, 500], [300, 505]], A50), suite = troncon([[300, 505], [1000, 510]], A50), dep = troncon([[500, 640], [500, 1000]], D8);
await essai('table du ministère : la bretelle va à sa route et à son gestionnaire, pas à la commune', async () => {
  const routes = [axe, suite, dep, rampe()];
  const r = rattacherBretelles(routes, table(branche('A50', 'ESCOTA', [302, 508], [498, 636], 241)), versL93);
  assert.deepEqual({ ...r.parTroncon.get(routes[3].properties.cleabs) }, { mode: 'table', gest: 'ESCOTA', route: 'A50', classement: 'Autoroute' });
  const c = await calcul(donnees({ routes, bretelles: table(branche('A50', 'ESCOTA', [302, 508], [498, 636], 241)) }));
  assert.ok(!ha(c).commune && !ha(c).prive_voie && !ha(c).a_confirmer, JSON.stringify(ha(c)));
  assert.deepEqual(c.totaux.gestionnaires.map(g => g.gest).sort(), ['Bouches-du-Rhône', 'ESCOTA']);
  proche(c.stats.km_bretelles.table, 0.247, 0.005, 'km par la table');
});
await essai('une branche dont la longueur ne colle pas est refusée ; le contact prend le relais, « à confirmer »', async () => {
  const routes = [axe, suite, dep, rampe()], t = table(branche('N9', 'DIRMED', [302, 508], [498, 636], 2000));
  assert.equal(rattacherBretelles(routes, t, versL93).parTroncon.get(routes[3].properties.cleabs).mode, 'contact');
  const c = await calcul(donnees({ routes, bretelles: t }));
  assert.ok(c.totaux.gestionnaires.some(g => g.resp === 'concessionnaire' && /ESCOTA \(bretelles rattachées par contact, à confirmer\)/.test(g.gest)));
  assert.ok(!ha(c).commune);
});
await essai('contact : l’autoroute passe devant la départementale ; deux gestionnaires nationaux → « à confirmer »', () => {
  const b = rampe(), r = rattacherBretelles([axe, suite, dep, b], null, versL93).parTroncon.get(b.properties.cleabs);
  assert.deepEqual([r.mode, r.gest, r.route], ['contact', 'ESCOTA', 'A50']);
  const nat = troncon([[500, 640], [900, 900]], N568), r2 = rattacherBretelles([axe, suite, nat, b], null, versL93).parTroncon.get(b.properties.cleabs);
  assert.deepEqual([r2.mode, r2.candidats], ['aucun', ['DIR Méditerranée', 'ESCOTA']]);
});
await essai('route départementale à bretelles : rattachée au département par contact, faute de table', () => {
  const b1 = troncon([[200, 300], [260, 320]], BRETELLE), b2 = troncon([[260, 320], [300, 380]], BRETELLE), d1 = troncon([[0, 300], [200, 300]], D8);
  const r = rattacherBretelles([d1, b1, b2], null, versL93);
  for (const b of [b1, b2]) assert.deepEqual([r.parTroncon.get(b.properties.cleabs).mode, r.parTroncon.get(b.properties.cleabs).gest], ['contact', 'Bouches-du-Rhône']);
});
await essai('bretelle isolée : « gestionnaire à confirmer », largeur des voies communales, jamais la commune ni un riverain', async () => {
  const b = troncon([[200, 500], [800, 500]], BRETELLE);
  const c = await calcul(donnees({ routes: [b], parcelles: [parcelle('99999000AA0001', [0, 0, 1000, 1000])] }));
  proche(ha(c).a_confirmer, 1.2, 0.01, '600 m × 2 × 10 m'); assert.deepEqual(Object.keys(ha(c)), ['a_confirmer']);
  assert.equal(RESPONSABLES.a_confirmer, 'Bretelle : gestionnaire à confirmer'); assert.ok(RESPONSABLES_PUBLICS_VOIE.includes('a_confirmer') && COULEURS.a_confirmer);
  assert.ok(c.avertissements.some(a => /jamais la commune par défaut/.test(a)));
});
await essai('une bretelle déjà classée, une rue et une voie fermée ne changent pas', () => {
  assert.ok(!bretelleSansGestionnaire({ nature: 'Bretelle', cpx_classement_administratif: 'Départementale', cpx_gestionnaire: 'Var' }));
  assert.ok(!bretelleSansGestionnaire({ nature: 'Bretelle', cpx_classement_administratif: 'Route intercommunale' }));
  assert.ok(!bretelleSansGestionnaire({ nature: 'Route à 1 chaussée' }));
  const c = pr => classerRoute(troncon([[0, 0], [1, 1]], pr).properties, PARAMS_DEFAUT, { insee: '99999', nom: 'Essai' });
  assert.equal(c({ nature: 'Route à 1 chaussée' }).resp, 'commune'); assert.equal(c({ nature: 'Bretelle' }).resp, 'a_confirmer');
  assert.deepEqual([c({ nature: 'Bretelle', acces_vehicule_leger: 'Restreint aux ayants droit' }).cat, c({ nature: 'Bretelle', acces_vehicule_leger: 'Restreint aux ayants droit' }).prive], ['communale', 'restreint']);
});
const EXTRAIT = JSON.parse(readFileSync(path.join(RACINE, 'outils', 'essais-donnees', 'debroussaillement-echangeur-aubagne.json'), 'utf8'));
await essai('échangeurs d’Aubagne (extrait réel) : toutes les bretelles trouvent leur route, chaque gestionnaire le sien', async () => {
  const t = await tableBretelles('13'), r = rattacherBretelles(EXTRAIT.features, t, versL93);
  const compte = {}; for (const x of r.parTroncon.values()) { const k = `${x.mode} ${x.gest || ''} ${x.route || ''}`.trim(); compte[k] = (compte[k] || 0) + 1; }
  assert.ok(r.km.table > r.km.contact, JSON.stringify(r.km)); assert.equal(r.km.aucun, 0);
  // L'A52 est concédée, l'A502 ne l'est pas : deux gestionnaires dans le même échangeur.
  assert.deepEqual(compte, { 'table DIR Méditerranée A502': 8, 'table ESCOTA A52': 8, 'contact ESCOTA A52': 5, 'contact DIR Méditerranée A502': 3 });
});
await essai('table des bretelles : un fichier par département de métropole, moins de 200 ko, sans autre donnée', async () => {
  const f = readdirSync(path.join(MODULE, 'donnees', 'bretelles')); assert.equal(f.length, 96);
  for (const x of f) assert.ok(statSync(path.join(MODULE, 'donnees', 'bretelles', x)).size < 200000, x);
  const t = await tableBretelles('13'); assert.equal(t.dep, '13'); assert.ok(t.branches.length > 300 && /Licence Ouverte/.test(t.source));
  for (const b of t.branches) assert.ok(b.length === 7 && /^[AN]\d+$/.test(b[0]) && b.slice(2).every(Number.isFinite), JSON.stringify(b));
  assert.equal(await tableBretelles('99'), null);
});

console.log('2. Terre-plein central');
// Deux chaussées de 10 m, axes à 20 m l'un de l'autre : 10 m de terre-plein. On roule à droite : vers l'est au sud, vers l'ouest au nord.
const est = pr => troncon([[100, 490], [900, 490]], { ...A50, ...pr }), ouest = pr => troncon([[900, 510], [100, 510]], { ...A50, ...pr });
await essai('autoroute : 20 m de chaque côté, rien entre les deux chaussées', async () => {
  const c = await calcul(donnees({ routes: [est(), ouest()] }), { accotement: 0 });
  proche(c.stats.bandes_dans_zonage_ha, 800 * 40 / 1e4, 0.02, '800 m × 2 × 20 m'); proche(c.stats.terre_plein_retire_ha, 0.8, 0.02, 'terre-plein');
  assert.ok(c.avertissements.some(a => /Terre-plein central.*0,8 ha/.test(a)));
});
await essai('« Sens inverse » : même résultat quand le tracé est dessiné à rebours', async () => {
  const c = await calcul(donnees({ routes: [est(), troncon([[100, 510], [900, 510]], { ...A50, sens_de_circulation: 'Sens inverse' })] }), { accotement: 0 });
  proche(c.stats.bandes_dans_zonage_ha, 3.2, 0.02, 'bande');
});
await essai('rien n’est retiré entre deux routes différentes, deux chaussées de même sens, ou à plus de 60 m', async () => {
  const total = async routes => (await calcul(donnees({ routes }))).stats.terre_plein_retire_ha;
  assert.equal(await total([est(), ouest({ cpx_numero: 'A501' })]), 0);
  assert.equal(await total([est(), troncon([[100, 510], [900, 510]], A50)]), 0);
  assert.equal(await total([est(), troncon([[900, 490 + ECART_MAX + 2], [100, 490 + ECART_MAX + 2]], A50)]), 0);
  assert.equal(await total([est(), troncon([[900, 470], [100, 470]], A50)]), 0, 'la chaussée opposée est à gauche, jamais à droite');
  assert.ok(!estChausseeSeparee(D8) && !estChausseeSeparee({ ...A50, sens_de_circulation: undefined }) && !estChausseeSeparee({ ...BRETELLE, sens_de_circulation: 'Sens direct' }));
});
await essai('virage : le terrain entre les chaussées est couvert sans trou ni quadrilatère croisé', () => {
  const arc = (r, sens) => { const l = []; for (let a = 0; a <= 90; a += 3) l.push([500 + r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180)]); return sens ? l : l.reverse(); };
  const T = terrePleins([{ ls: [arc(220, true)], route: 'A1', inverse: false }, { ls: [arc(200, false)], route: 'A1', inverse: false }]);
  const aire = q => { let s = 0; for (let i = 0; i + 1 < q.length; i++) s += q[i][0] * q[i + 1][1] - q[i + 1][0] * q[i][1]; return s / 2; };
  // Chaque chaussée donne une suite sans trou ; l'une peut perdre sa première et sa dernière visée, l'autre couvre alors les bouts.
  for (const quads of T) for (let i = 0; i < quads.length; i++) {
    assert.ok(aire(quads[i]) > 0, 'quadrilatère croisé');
    if (i) assert.deepEqual([quads[i][0], quads[i][3]], [quads[i - 1][1], quads[i - 1][2]], 'trou dans la suite');
  }
  proche(Math.max(...T.map(l => l.reduce((s, q) => s + aire(q), 0))), (Math.PI / 4) * (220 ** 2 - 200 ** 2), 15, 'aire de l’anneau');
});
await essai('échangeurs d’Aubagne (extrait réel) : un terre-plein continu le long des autoroutes', () => {
  const F = EXTRAIT.features.filter(f => estChausseeSeparee(f.properties));
  const T = terrePleins(F.map(f => ({ ls: [versL93(f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0])], route: f.properties.cpx_numero, inverse: false })));
  assert.ok(F.length > 15 && T.filter(q => q.length).length > 0.7 * F.length, `${T.filter(q => q.length).length} sur ${F.length}`);
});

console.log('3. Accotement');
await essai('Bouches-du-Rhône : 20 m depuis le bord de l’accotement, l’accotement n’est pas compté ; Gard : 7 m depuis la chaussée', async () => {
  const r = async (dep2, pr) => (await calcul(donnees({ routes: [troncon([[200, 500], [800, 500]], pr)] }), parametresDeFiche(ARRETES[dep2]))).stats.bandes_dans_zonage_ha;
  const N = { ...N568, nature: 'Route à 1 chaussée', sens_de_circulation: 'Double sens' };
  assert.equal(ARRETES['13'].largeurs.nationale.reference, 'plateforme'); assert.equal(ARRETES['30'].largeurs.nationale.reference, 'chaussee');
  proche(await r('13', N), 600 * 2 * 20 / 1e4, 0.01, '13'); proche(await r('30', N), 600 * 2 * ARRETES['30'].largeurs.nationale.largeur_m / 1e4, 0.01, '30');
});
await essai('une largeur nulle ne laisse pas de bande d’accotement', async () => {
  const c = await calcul(donnees({ routes: [troncon([[200, 500], [800, 500]], D8)] }), { largeurs: { ...L13.largeurs, departementale: 0 } });
  assert.ok(!c.stats.bandes_dans_zonage_ha);
});

console.log('4. Parcelles de l’État et des sociétés d’autoroute');
const PM = (nom, forme = 'ETAT') => ({ millesime: 2026, proprietaires: [[nom, '', forme, '1']], parcelles: { '99999000AA0001': [0] } });
const nord = [parcelle('99999000AA0001', [0, 505, 1000, 1000]), parcelle('99999000AA0002', [0, 0, 1000, 495])];
const enU = { parcelles: nord, zonesU: [[0, 0, 1000, 1000]] };
const uneVoie = pr => [troncon([[0, 500], [1000, 500]], { nature: 'Route à 1 chaussée', sens_de_circulation: 'Double sens', ...pr })];
const NAT = { cpx_numero: 'N8', cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'DIR Méditerranée' }, AUT = { cpx_numero: 'A52', cpx_classement_administratif: 'Autoroute', cpx_gestionnaire: 'ESCOTA' };
await essai('zone U : la parcelle de l’État au bord de la nationale va à la DIR, avec la mention ; la voisine reste à son propriétaire', async () => {
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU, personnesMorales: PM('ETAT MINISTERE DE L EQUIPEMENT') }));
  proche(ha(c).etat, 1.99 + 0.0, 0.12, 'à la DIR'); proche(ha(c).proprietaire, 1.99, 0.12, 'à la voisine');
  const p = Object.fromEntries(c.parcelles.map(x => [x.idu, x]));
  assert.equal(p['99999000AA0001'].mention, 'parcelle au nom de l’État, service à confirmer'); assert.equal(p['99999000AA0001'].regles, REGLE_DOMAINE); assert.equal(p['99999000AA0002'].mention, '');
});
await essai('la même parcelle au bord d’une départementale, ou au nom d’une SCI, reste au propriétaire', async () => {
  const dep2 = await calcul(donnees({ routes: uneVoie({ ...D8, nature: 'Route à 1 chaussée' }), ...enU, personnesMorales: PM('ETAT MINISTERE DE L EQUIPEMENT') }));
  const sci = await calcul(donnees({ routes: uneVoie(NAT), ...enU, personnesMorales: PM('SCI DES PINS', 'SCI') }));
  for (const c of [dep2, sci]) { assert.ok(!c.totaux.par_regle_ha[REGLE_DOMAINE]); assert.ok(ha(c).proprietaire > 3.7); }
});
await essai('société d’autoroute : la sienne au bord de sa route ; pas celle d’une autre société', () => {
  const d = n => domaineDesParcelles(PM(n, 'SA')).get('99999000AA0001');
  const escota = d('AUTOROUTE ESTEREL COTE AZUR PROVENCE ALP');
  assert.equal(escota.mention, 'parcelle au nom de la société d’autoroute');
  assert.ok(estASaRoute(escota, { resp: 'concessionnaire', gest: 'ESCOTA' }) && estASaRoute(escota, { resp: 'concessionnaire', gest: 'ESCOTA (bretelles rattachées par contact, à confirmer)' }));
  assert.ok(!estASaRoute(escota, { resp: 'concessionnaire', gest: 'ASF' }) && !estASaRoute(escota, { resp: 'etat', gest: 'DIR Méditerranée' }));
  assert.ok(estASaRoute(d('ETAT'), { resp: 'concessionnaire', gest: 'ASF' }), 'une autoroute concédée est à l’État');
});
await essai('dénominations : le code « État » du fichier ne suffit pas', () => {
  for (const x of ['ETAT PAR DIRECTION DE L IMMOBILIER DE L ETAT', "MINISTERE DE L'ECOLOGIE", 'FRANCE DOMAINE', 'DIRECTION INTERDEPARTEMENTALE DES ROUTES MEDITERRANEE']) assert.equal(proprietaireDeRoute(x), 'etat', x);
  for (const x of ['MINISTERE DES ARMEES ET DES ANCIENS COMBATTANTS', "MINISTERE DE L'AGRICULTURE ET DE LA FORET", 'ETAT MINISTERE DE L INTERIEUR', 'PROPRIETAIRES INCONNUS', 'SCI LES LUMIERES', 'CENTRE HOSPITALIER REGIONAL', 'COMMUNE D AUBAGNE'])
    assert.equal(proprietaireDeRoute(x), null, x);
  assert.equal(proprietaireDeRoute('DU BORD D AUTOROUTE', 'GFA'), null); assert.equal(proprietaireDeRoute("COMITE D'ENTREPRISE ESCOTA", 'COME'), null);
  assert.ok(proprietaireDeRoute('AUTOROUTES DU SUD DE LA FRANCE', 'SA'));
});
await essai('département sans fichier de personnes morales : rien ne change, et la page le dit', async () => {
  assert.equal(await personnesMoralesDe({ insee: '30010', dep: '30' }), null); assert.ok((await personnesMoralesDe({ insee: '13062', dep: '13' })).parcelles);
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU }));
  assert.ok(!c.totaux.par_regle_ha[REGLE_DOMAINE] && c.avertissements.some(a => /inconnues pour ce département/.test(a)));
});

console.log('5. Terrain sans parcelle (talus) et bâtiments');
await essai('talus : au gestionnaire de la route, sur les 20 m', async () => {
  const c = await calcul(donnees({ routes: [troncon([[0, 480], [1000, 480]], AUT_1)] }), { margeEmprise: 5 });
  proche(ha(c).concessionnaire, 4.0, 0.02, '1 000 m × 2 × 20 m'); assert.deepEqual(Object.keys(ha(c)), ['concessionnaire']);
  assert.deepEqual(c.totaux.a_confirmer_par_voisin, []);
});
// Autoroute (bord à 6 m de l'axe) et départementale (bord à 4 m), 40 m entre les axes : leurs bandes se couvrent sur 10 m.
const DEUX = [troncon([[0, 480], [1000, 480]], AUT_1), troncon([[0, 520], [1000, 520]], D8)];
await essai('deux gestionnaires se touchent : « à confirmer » sur la seule partie commune, avec la voie la plus proche', async () => {
  const c = await calcul(donnees({ routes: DEUX }), { margeEmprise: 5 });
  proche(ha(c).a_identifier, 1.0, 0.02, 'partie commune, 10 m'); proche(ha(c).concessionnaire, 3.0, 0.02, 'autoroute'); proche(ha(c).departement, 3.0, 0.02, 'département');
  const v = Object.fromEntries(c.totaux.a_confirmer_par_voisin.map(g => [g.gest, g.ha]));
  assert.deepEqual(Object.keys(v).sort(), ['Bouches-du-Rhône', 'ESCOTA']); proche(v.ESCOTA + v['Bouches-du-Rhône'], ha(c).a_identifier, 0.02, 'la répartition ferme');
  assert.ok(!c.totaux.gestionnaires.some(g => g.resp === 'a_identifier'));
});
await essai('même gestionnaire des deux côtés (route et bretelle rattachée par contact) : rien à confirmer', async () => {
  const b = troncon([[0, 520], [900, 520], [1000, 480]], BRETELLE);
  const c = await calcul(donnees({ routes: [DEUX[0], b] }), { margeEmprise: 5 });
  assert.equal(c.stats.km_bretelles.contact > 0.9, true); assert.deepEqual(Object.keys(ha(c)), ['concessionnaire']);
});
await essai('voie privée, ou bretelle sans gestionnaire connu, à côté du terrain sans parcelle', async () => {
  const privee = troncon([[0, 520], [1000, 520]], { nature: 'Route à 1 chaussée', prive: true, largeur_de_chaussee: 6 });
  const c = await calcul(donnees({ routes: [DEUX[0], privee] }), { margeEmprise: 5 });
  proche(ha(c).concessionnaire, 4.0, 0.02, 'l’autoroute garde ses 20 m'); assert.ok(ha(c).a_identifier > 0, 'le reste, le long de la seule voie privée, est à confirmer');
  const b = await calcul(donnees({ routes: [troncon([[0, 520], [1000, 520]], BRETELLE)] }), { margeEmprise: 5 });
  assert.deepEqual(Object.keys(ha(b)), ['a_confirmer']);
});
await essai('bâtiments de la BD TOPO, quand ils sont chargés : leur emprise n’est pas comptée', async () => {
  const bati = { type: 'Feature', properties: { cleabs: 'B1', etat_de_l_objet: 'En service', construction_legere: false }, geometry: rectangle(400, 490, 440, 500) };
  const d = donnees({ routes: [DEUX[0]] }), sans = await calcul(d); d.constructions = { source: 'batiments', features: [bati] };
  const c = await calcul(d);
  proche(sans.stats.bandes_dans_zonage_ha - c.stats.bandes_dans_zonage_ha, 0.04, 0.001, '40 × 10 m'); proche(c.stats.batiments_retires_ha, 0.04, 0.001, 'dit dans les chiffres');
  assert.equal(sans.stats.batiments_retires_ha, null, 'couche des 50 m : emprise inconnue');
});

console.log('6. Exports, page et fichiers');
await essai('tableur, Google Earth et GeoJSON : mention et voie voisine, sans nom de propriétaire', async () => {
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU, personnesMorales: PM('ETAT MINISTERE DE L EQUIPEMENT') }), { geometries: true, margeEmprise: 0 });
  const meta = { commune: 'Essai', insee: '99999', avertissement: '', largeurs: {} };
  const l = csv(c, meta).split('\r\n'); assert.match(l[0], /;Mention$/); assert.ok(l.some(x => /AA0001;.*parcelle au nom de l’État, service à confirmer$/.test(x)));
  assert.equal(new Set(l.filter(Boolean).map(x => x.split(';').length)).size, 1, 'autant de colonnes partout');
  const k = kml(c, meta), g = geojson(c, meta);
  assert.match(k, /service à confirmer/); assert.match(g, /"mention":"parcelle au nom de l’État, service à confirmer"/); assert.ok(!/EQUIPEMENT/.test(k + g + l.join('')));
  const c2 = await calcul(donnees({ routes: DEUX }), { geometries: true, margeEmprise: 5 });
  assert.match(kml(c2, meta), /voie voisine : ESCOTA/); assert.match(geojson(c2, meta), /"voie_voisine":"ESCOTA"/);
});
await essai('la page dit ces règles, et chaque responsable a sa couleur', () => {
  const html = lire('index.html'), app = lire('js', 'app.js');
  for (const m of [/Terre-plein central/, /jamais comptée à la commune par défaut/, /service à confirmer/, /Gestionnaires du réseau routier national/, /id="t-a-confirmer"/, /hors obligation légale/, /toute la largeur/]) assert.match(html, m);
  assert.ok(!/non fait|à débroussailler \(/i.test(html + app), 'on dit « surface soumise »');
  assert.match(app, /'R13 bis':/); for (const k of Object.keys(RESPONSABLES)) assert.ok(COULEURS[k], k);
  assert.match(lire('js', 'sources.js'), /'sens_de_circulation'/);
  for (const f of ['bretelles.js', 'chaussees-separees.js', 'domaine-voirie.js']) assert.ok(!/fetch\(|localStorage|document\./.test(lire('js', f)), f);
});

console.log('7. Série du module');
await essai('site/modules/debroussaillement/outils/essais.mjs passe', () => {
  assert.match(execFileSync(process.execPath, [path.join(MODULE, 'outils', 'essais.mjs')], { encoding: 'utf8' }), / 0 échec/);
});

console.log(`\n${reussis} essai(s) réussi(s), ${echecs} échec(s).`);
process.exit(echecs ? 1 : 0);
