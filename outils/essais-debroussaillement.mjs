// Essais du module de débroussaillement (site/modules/debroussaillement/), sans navigateur ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-debroussaillement.mjs
//
//  1. Bretelles : rattachées à leur route par la table du ministère, puis par contact ; jamais à la commune par défaut.
//  2. Terre-plein central : retiré des routes à chaussées séparées, et d'elles seules.
//  3. Accotement et bord de l'enrobé : la bande garde la largeur de l'arrêté, elle commence au plus loin des deux.
//  4. Parcelles de l'État et des sociétés d'autoroute : au gestionnaire, au bord de leur propre route seulement.
//  5. Terrain sans parcelle (talus) : au gestionnaire sur toute la largeur, sauf là où deux gestionnaires se touchent ; bâtiments.
//  6. Voies des communes voisines : à elles, hors des courriers ; noms des voies dans les courriers.
//  7. Exports, page et fichiers ; 8. la série d'essais du module lui-même.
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
const { nomDeVoie, leLongDe, deCommune, estLaCommune } = await import('../site/modules/debroussaillement/js/noms-de-voies.js');
const { domaineDesParcelles, estASaRoute, SOCIETES } = await import('../site/modules/debroussaillement/js/domaine-voirie.js');
const { tableBretelles, domaineRoutierDe, batimentsDans, SEUIL_BATIMENTS_MO } = await import('../site/modules/debroussaillement/js/sources.js');
const { DEBORDS_MESURES, TYPES_DEBORD, DEBORD_MAX, typeDeDebord, departAuBord, decaler, troncon: partie, morceauxDuProfil } = await import('../site/modules/debroussaillement/js/bord-enrobe.js');
const { RESEAUX_CALCULES } = await import('../site/modules/debroussaillement/js/reseaux-calcules.js');
const { validerParams } = await import('../site/modules/debroussaillement/js/moteur.js');
const { csv, kml, geojson, courrier, courriers, destinataires, COULEURS, reglagesDe, referenceArrete } = await import('../site/modules/debroussaillement/js/exports.js');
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
const donnees = ({ routes = [], parcelles = [], beta = [], zonesU = null, bretelles = null, domaineRoutier = null, ...plus } = {}) => ({
  commune: { type: 'Feature', properties: {}, geometry: rectangle(0, 0, 1000, 1000) },
  zonage: [{ type: 'Feature', properties: { zonage: 2 }, geometry: rectangle(-100, -100, 1100, 1100) }], zonageCouvert: true, foret: [], routes, fer: [], parcelles,
  constructions: { source: 'beta', features: beta }, plu: zonesU ? { ok: true, features: zonesU.map(z => ({ type: 'Feature', properties: { typezone: 'U' }, geometry: rectangle(...z) })) } : { ok: false, features: [] },
  avertissements: [], temps: {}, bretelles, domaineRoutier, ...plus });
const L13 = parametresDeFiche(ARRETES['13']);
const SANS_DEBORD = Object.fromEntries(Object.keys(TYPES_DEBORD).map(t => [t, 0]));   // les comptes faits à la main partent du bord de chaussée ; le bord de l'enrobé a ses propres essais (3)
const calcul = async (d, p = {}) => {
  const r = await calculer({ geos, proj4, donnees: d, commune: { insee: '99999', nom: 'Essai', dep: '13' }, params: { ...structuredClone(PARAMS_DEFAUT), ...structuredClone(L13), fer: false, geometries: false, margeEmprise: 20, debords: SANS_DEBORD, ...p } });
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
// Une nationale droite, chaussée de 10 m, axe à 500 ; des parcelles en travers, à 1 m près, disent où la bande commence et où elle finit.
const N1 = { nature: 'Route à 1 chaussée', cpx_numero: 'N568', cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'DIR Méditerranée', sens_de_circulation: 'Double sens' };
const droite = () => troncon([[0, 500], [1000, 500]], N1), D_N1 = v => ({ ...SANS_DEBORD, nationale_simple: v });
/** Mètres de la bande au nord (+) et au sud (−) de l'axe : [début, fin] de chaque côté, lus sur les contours. */
async function bords(d, p) {
  const r = await calcul(d, { geometries: true, ...p }), y = r.carte.features.flatMap(f => f.geometry.coordinates.flat(2)).map(c => versL93(c)).filter(([x]) => x > X0 + 300 && x < X0 + 700).map(c => c[1] - Y0 - 500);
  const c = s => { const l = y.filter(v => Math.sign(v) === s).map(Math.abs); return [Math.min(...l), Math.max(...l)].map(v => Math.round(v * 10) / 10); }; return { nord: c(1), sud: c(-1), ha: r.stats.bandes_dans_zonage_ha };
}
await essai('bord de l’enrobé : la bande part après lui et garde ses 20 m ; l’accotement n’est jamais ajouté en plus', async () => {
  const d = () => donnees({ routes: [droite(), troncon([[500, 500], [500, 1000]], D8)] });
  assert.deepEqual([departAuBord(2.5, 1), departAuBord(0.5, 1), departAuBord(null, 1), departAuBord(2.5, 0)], [2.5, 1, 1, 2.5]);
  const sans = await bords(d(), {}), trois = await bords(d(), { debords: D_N1(3) }), demi = await bords(d(), { debords: D_N1(0.5) });
  assert.deepEqual(sans.sud, [6, 26], 'accotement de 1 m'); assert.deepEqual(trois.sud, [8, 28], 'enrobé de 3 m : ni 9, ni 20 m entamés'); assert.deepEqual(demi.sud, [6, 26], 'l’accotement est plus loin');
  const gard = await bords(d(), { ...structuredClone(parametresDeFiche(ARRETES['30'])), debords: D_N1(3) }); assert.deepEqual(gard.sud, [8, 15], 'Gard : 7 m, depuis l’enrobé aussi');
});
await essai('enrobé mesuré côté par côté : chaque côté a son départ ; le même partout redonne la valeur par type', async () => {
  const profil = l => { const t = droite(); return donnees({ routes: [t], bordsMesures: { [t.properties.cleabs]: l } }); };
  const a = await bords(profil([[0, 1000, 4, 0]]), {}); assert.deepEqual([a.nord, a.sud], [[9, 29], [6, 26]], 'gauche du tracé = nord');
  const u = await bords(profil([[0, 400, 3, 3], [400, 1000, 3, 3]]), {}), t = await bords(donnees({ routes: [droite()] }), { debords: D_N1(3) }); assert.deepEqual([u.nord, u.sud], [t.nord, t.sud]); proche(u.ha, t.ha, 0.02, 'surface');
  const trou = await bords(profil([[0, 100, 4, 4]]), { debords: D_N1(3) }); assert.deepEqual(trou.sud, [8, 28], 'sans mesure plus loin : la valeur du type');
});
await essai('découpe et décalage d’un tracé', () => {
  assert.deepEqual(partie([[0, 0], [10, 0], [20, 0]], 5, 15), [[5, 0], [10, 0], [15, 0]]); assert.deepEqual(decaler([[0, 0], [10, 0]], 2), [[0, 2], [10, 2]]);
  const m = morceauxDuProfil([[[0, 0], [100, 0]]], [[0, 50, 2, 0]], 5, 1, 0); assert.deepEqual(m.map(x => [x.l[0][1], x.depart, x.debut, x.fin]), [[0.5, 6.5, true, false], [0, 6, false, true]]);
});
await essai('types de route : rien n’est ajouté là où rien n’est mesuré, et la page le dit ; saisie bornée', () => {
  const t = (nature, classement) => typeDeDebord({ nature, classement });
  assert.deepEqual([t('Type autoroutier', 'Autoroute'), t('Route à 1 chaussée', 'Autoroute'), t('Route à 2 chaussées', 'Nationale'), t('Route à 1 chaussée', 'Nationale'), t('Bretelle', 'Nationale')], ['autoroute', 'autoroute', 'nationale_separee', 'nationale_simple', 'bretelle']);
  for (const x of [['Route à 1 chaussée', 'Départementale'], ['Type autoroutier', 'Départementale'], ['Route à 1 chaussée', 'Voie communale'], ['Route à 1 chaussée', null], ['Rond-point', 'Nationale'], ['Chemin', null]]) assert.equal(t(...x), null, x.join());
  assert.deepEqual(Object.keys(DEBORDS_MESURES), Object.keys(TYPES_DEBORD)); assert.deepEqual(PARAMS_DEFAUT.debords, DEBORDS_MESURES);
  for (const v of Object.values(DEBORDS_MESURES)) assert.ok(v === null || (v >= 0 && v <= 5 && v * 2 === Math.round(v * 2)), String(v));
  const p = v => validerParams({ ...structuredClone(PARAMS_DEFAUT), ...structuredClone(L13), debords: D_N1(v) }).join(); assert.equal(p(DEBORD_MAX), ''); assert.match(p(9), /Débord/); assert.match(p(-1), /Débord/); assert.equal(p(null), '');
  const html = lire('index.html'), app = lire('js', 'app.js'); assert.match(html, /id="debords"/); assert.match(html, /id="source-debords">[^<]*CoSIA[^<]*(départementales)/); assert.match(app, /placeholder="non mesuré"/); assert.match(app, /debords: lireDebords\(\)/); assert.ok(!html.includes('@@'));
});
await essai('commune traversée par un réseau déjà calculé : un lien vers lui, et les mêmes communes que ses données', () => {
  const dossier = path.join(MODULE, 'reseau', 'donnees'), la = readdirSync(dossier).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort(); assert.deepEqual(Object.keys(RESEAUX_CALCULES).sort(), la);
  for (const id of la) { const x = JSON.parse(readFileSync(path.join(dossier, `${id}.json`), 'utf8')); assert.equal(RESEAUX_CALCULES[id].nom, x.nom); assert.deepEqual(RESEAUX_CALCULES[id].communes, Object.keys(x.communes).sort()); }
  assert.match(lire('index.html'), /id="reseaux-calcules"/); assert.match(lire('js', 'app.js'), /reseau\/#reseau=/);
});

console.log('4. Parcelles de l’État et des sociétés d’autoroute');
const MENTIONS = { etat: 'parcelle au nom de l’État, service à confirmer', societe: 'parcelle au nom de la société d’autoroute' };
const DR = (societe = null, dep = '99') => { const p = { '999': { '000AA': [1] } }; return { dep, mentions: MENTIONS, etat: societe ? {} : p, societes: societe ? { [societe]: p } : {} }; };
const nord = [parcelle('99999000AA0001', [0, 505, 1000, 1000]), parcelle('99999000AA0002', [0, 0, 1000, 495])];
const enU = { parcelles: nord, zonesU: [[0, 0, 1000, 1000]] };
const uneVoie = pr => [troncon([[0, 500], [1000, 500]], { nature: 'Route à 1 chaussée', sens_de_circulation: 'Double sens', ...pr })];
const NAT = { cpx_numero: 'N8', cpx_classement_administratif: 'Nationale', cpx_gestionnaire: 'DIR Méditerranée' }, AUT = { cpx_numero: 'A52', cpx_classement_administratif: 'Autoroute', cpx_gestionnaire: 'ESCOTA' };
await essai('zone U : la parcelle de l’État au bord de la nationale va à la DIR, avec la mention ; la voisine reste à son propriétaire', async () => {
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU, domaineRoutier: DR() }));
  proche(ha(c).etat, 1.99 + 0.0, 0.12, 'à la DIR'); proche(ha(c).proprietaire, 1.99, 0.12, 'à la voisine');
  const p = Object.fromEntries(c.parcelles.map(x => [x.idu, x]));
  assert.equal(p['99999000AA0001'].mention, 'parcelle au nom de l’État, service à confirmer'); assert.equal(p['99999000AA0001'].regles, REGLE_DOMAINE); assert.equal(p['99999000AA0002'].mention, '');
});
await essai('la même parcelle au bord d’une départementale, ou absente du fichier, reste au propriétaire', async () => {
  const dep2 = await calcul(donnees({ routes: uneVoie({ ...D8, nature: 'Route à 1 chaussée' }), ...enU, domaineRoutier: DR() }));
  const sci = await calcul(donnees({ routes: uneVoie(NAT), ...enU, domaineRoutier: DR(null, '98') }));
  for (const c of [dep2, sci]) { assert.ok(!c.totaux.par_regle_ha[REGLE_DOMAINE]); assert.ok(ha(c).proprietaire > 3.7); }
});
await essai('société d’autoroute : la sienne au bord de sa route ; pas celle d’une autre société', () => {
  const d = n => domaineDesParcelles(DR(n)).get('99999000AA0001');
  const escota = d('ESCOTA');
  assert.equal(escota.mention, 'parcelle au nom de la société d’autoroute');
  assert.ok(estASaRoute(escota, { resp: 'concessionnaire', gest: 'ESCOTA' }) && estASaRoute(escota, { resp: 'concessionnaire', gest: 'ESCOTA (bretelles rattachées par contact, à confirmer)' }));
  assert.ok(!estASaRoute(escota, { resp: 'concessionnaire', gest: 'ASF' }) && !estASaRoute(escota, { resp: 'etat', gest: 'DIR Méditerranée' }));
  assert.ok(estASaRoute(d(null), { resp: 'concessionnaire', gest: 'ASF' }), 'une autoroute concédée est à l’État');
});
// [dénomination, forme] ; forme ETAT si elle n'est pas dite. Toutes viennent du fichier de la DGFiP, sauf les sociétés hors des départements soumis.
await essai('dénominations : le code « État » du fichier ne suffit pas', () => {
  const cas = { etat: [['ETAT PAR DIRECTION DE L IMMOBILIER DE L ETAT'], ["MINISTERE DE L'ECOLOGIE"], ['FRANCE DOMAINE'], ['ETAT PAR L ADMINISTRATION DES DOMAINES'], ['ETAT SERVICE DU DOMAINE'], ['SERVICE LOCAL DU DOMAINE'],
      ['ETAT CELLULE DOMAINES'], ['ETAT DOMAINE PUBLIC'], ['ETAT PAR LA DGI SERVICES DES DOMAINES'], ['FRANCE DOMAINE MORBIHAN'],
      ['DIRECTION INTERDEPARTEMENTALE DES ROUTES MEDITERRANEE'], ['DIR INTERDEP ROUTES SUD OUEST'], ['DIRECTION INTER DEPART DES ROUTES DU CENTRE OUEST', 'DEPT'], ['MEDDE DIR INTERDEPARTEMENTALE DES ROUTES OUEST L ARMORIQUE', 'EPA'],
      ['DIRCO'], ['DIRSO CIGT SAINT PAUL DE JARRAT'], ['DIRCE DIRECTION CENTRE EST DISTRICT DE VALENCE', 'EPA'], ['DIR CENTRE OUEST', 'AUPM'],
      ['DIRECTION DEPARTEMENTALE DES TERRITOIRES ET DE LA MER'], ['DIRECTION DEPARTEMENTALE DU TERRITOIRE', 'AUPM'], ['DDTM DES LANDES', 'EPA'], ['SECRETARIAT GENERAL COMMUN DEPARTEMENTAL LOT'],
      ['DIRECTION DEP EQUIPEMENT D ILLE ET VILAINE'], ['DIRECTION DEPARTEMENTALE DE L EQUIPEMENT ET DE L AGRICULTURE'], ['DDE SERVICES DES ROUTES'], ['SERVICES EXTERIEURS DE L EQUIPEMENT', 'AUPM'], ['EQUIPEMENT SUBDIVISION DE SAILLAGOUSE', 'AUPM'],
      ['DIRECTION EQUIPEMENT SERVICE DES ROUTES', 'AUPM'], ['DIRECTION DES ROUTES ET DE LA CIRCULATION ROUTIERE', 'AUPM'], ['SERVICE PONTS ET CHAUSSEES', 'AUPM'],
      ['DREAL MIDI PYRENEES', 'AUPM'], ['DIRECTION REGIONALE ENV AMENAGEMENT ET LOGEMENT OCCITANIE'], ['DIRECTION REGIONALE ET INTERDEPARTEMENTALE DE L ENVIRONNEMEN'], ['MINIS EQUIPEMENT LOGEMENT TRANSPORTS ESPACE', 'AUPM'],
      ['ETAT MINISTERE DE L EQUIPEMENT DES TRANPORTS DU LOGEMENT'], ['ETAT AUTOROUTE A65', 'AUPM'], ['ETAT POUR A43 SFTRF'], ['ETAT PAR GESTIONNAIRE ASF'], ['ETAT PAR SOCIETE COFIROUTE'], ['SERVICE DES AUTOROUTES']],
    'autre service': [['MINISTERE DES ARMEES ET DES ANCIENS COMBATTANTS'], ["MINISTERE DE L'AGRICULTURE ET DE LA FORET"], ['ETAT MINISTERE DE L INTERIEUR ET AMENAGEMENT TERRITOIRE'], ['PROPRIETAIRES INCONNUS'], ['ETAT ESPAGNOL'], ['ETAT', 'EE'],
      ['ETAT MINISTERE TRANSPORTS VOIES NAVIGABLES BUREAU'], ['DIRECTION INTERREGIONALE DU SUD OUEST DE VNF', 'AUPM'], ['DIRECTION DEPARTEMENTALE DES TERRITOIRES SUBDIV FLUVIALE', 'AUPM'], ['ADM DES PONTS ET CHAUSSEES SERVICE MARITIME', 'AUPM'],
      ['DIR DEPT DES TERRITOIRES ET DE LA MER CULTURES MARINES', 'EPA'], ['DIRECTION DEPARTEMENTALE DE L EQUIPEMENT POUR CANAL DE LAVAN', 'AUPM'], ['MINISTERE DES TRANSPORTS S N C F', 'AUPM'], ['DIRECTION DEPARTEMENTALE DES TERRITOIRES POUR TELT SAS', 'AUPM']],
    '': [['SCI LES LUMIERES', 'SCI'], ['CENTRE HOSPITALIER REGIONAL'], ['COMMUNE D AUBAGNE', 'COM'], ['COLLECTIVITE DE CORSE', 'COLL'], ['DU BORD D AUTOROUTE', 'GFA'], ["COMITE D'ENTREPRISE ESCOTA", 'COME'], ['ELECTRICITE DE FRANCE DOMAINE CONCEDE', 'SA'],
      ['DEPARTEMENT PAR LA DIRECTION DEPARTEMENTALE DE L EQUIPEMENT', 'DEPT'], ['DDT IMMO', 'SCI'], ['FRANCE DOMAINE GESTION PATRIMOINE PRIVE'], ['TUNNEL EURALPIN LYON TURIN', 'SAS'], ['EIFFAGE INFRASTRUCTURES', 'SAS'], ['VINCI AUTOROUTES', 'SAS'],
      ['AUTOROUTE SUD', 'SAS'], ['AREA', 'SCI'], ['ASF', 'SCI'], ['ALBEA', 'GFA'], ['ALIS', 'SARL'], ['ATMB', 'SARL'], ['ALIENOR', 'SCI'], ['COURTES ALIS', 'SAS'], ['ALBEA COSMETICS FRANCE', 'SAS']],
    ESCOTA: [['AUTOROUTE ESTEREL COTE AZUR PROVENCE ALP', 'SA']],
    ASF: [['AUTOROUTES DU SUD DE LA FRANCE', 'SA'], ['STE DE L AUTOROUTE DE LA VALLEE DU RHONE', 'SA'], ['ASF AUTOROUTES DU SUD DE LA FRANCE', 'SARL'], ['ASF', 'AUPM'], ['ASF DR EXPLOITATION BIARRITZ', 'AUPM']],
    APRR: [['APRR', 'SA'], ['AUTOROUTES PARIS RHIN RHONE', 'SA']], AREA: [['AREA', 'SA'], ['AREA SERVICE FONCIER', 'AUPM'], ['STE DES AUTOROUTES RHONE ALPES', 'SA']], SANEF: [['SANEF', 'SA'], ['AUTOROUTES PARIS EST LORRAINE', 'SA']],
    SAPN: [['SOCIETE DES AUTOROUTES PARIS NORMANDIE S A P N', 'SA']], COFIROUTE: [['COFIROUTE', 'SA'], ['CIE FINANCIERE DES AUTOROUTES', 'AUPM'], ['SOCAFA SA FINANCIERE ET INDUSTRIELLE DES AUTOROUTES', 'SA']],
    ALIS: [['AUTOROUTE DE LIAISON SEINE SARTHE', 'SA']], SFTRF: [['SOC FRANCAISE TUNNEL ROUTIER DE FREJUS', 'SEM']], ATMB: [['AUTOROUTES ET TUNNEL DU MONT BLANC', 'SA'], ['ATMB', 'SA']], "A'LIENOR": [['A LIENOR', 'SAS']], ARCOUR: [['ARCOUR', 'SA']],
    ATLANDES: [['ATLANDES', 'SA']], ATOSCA: [['ATOSCA', 'SAS']], CEVM: [['COMPAGNIE EIFFAGE VIADUC MILLAU', 'SA']], ADELAC: [['ADELAC', 'SAS']], ALBEA: [['ALBEA', 'SAS']], ALICORNE: [['ALICORNE', 'SAS']], ALIAE: [['ALIAE', 'SAS']], ARCOS: [['ARCOS', 'SAS']] };
  const lu = JSON.parse(execFileSync('python3', ['-I', '-B', '-c', `import sys, json; sys.path.insert(0, sys.argv[1]); from domaine_routier import decision
print(json.dumps({k: [decision(x[0], x[1] if len(x) > 1 else 'ETAT') or '' for x in v] for k, v in json.loads(sys.argv[2]).items()}))`, new URL('../site/modules/debroussaillement/outils', import.meta.url).pathname, JSON.stringify(cas)], { encoding: 'utf8' }));
  for (const [attendu, l] of Object.entries(cas)) l.forEach((x, i) => assert.equal(lu[attendu][i], attendu, x[0]));
  // Les sociétés du script sont celles du module, sous le nom de la BD TOPO ; chacune n'est chez elle qu'au bord de sa route.
  assert.deepEqual(Object.keys(cas).filter(k => !['etat', 'autre service', ''].includes(k)).sort(), [...SOCIETES].sort());
  for (const a of SOCIETES) for (const b of SOCIETES) assert.equal(estASaRoute({ etat: false, societe: a }, { resp: 'concessionnaire', gest: b }), a === b, `${a} / ${b}`);
});
await essai('Corse : une route territoriale n’est jamais à l’État', () => {
  const T = (g, c = '2A004') => classerRoute(troncon([[0, 0], [1, 1]], { nature: 'Route à 1 chaussée', cpx_numero: 'T20', cpx_classement_administratif: 'Nationale', cpx_gestionnaire: g, insee_commune_gauche: c, insee_commune_droite: c }).properties, PARAMS_DEFAUT, { insee: c, nom: 'Ici' });
  for (const g of ['Collectivité de Corse', null]) for (const c of ['2A004', '2B033']) { const x = T(g, c); assert.deepEqual([x.resp, x.gest], ['departement', 'Collectivité de Corse']); assert.ok(!estASaRoute({ etat: true, societe: null }, x)); }
  assert.equal(T(null, '05122').resp, 'etat');
});
await essai('tous les départements soumis sont préparés : des numéros et une mention, aucun nom ; ailleurs, rien ne change et la page le dit', async () => {
  const soumis = Object.entries(ARRETES).filter(([, f]) => ['oui', 'partiel'].includes(f.soumis)).map(([d]) => d); assert.equal(soumis.length, 52);
  assert.deepEqual(JSON.parse(lire('donnees', 'domaine-routier', 'index.json')).departements, soumis.sort()); let total = 0;
  for (const dep of soumis) {
    const f = await domaineRoutierDe(dep), m = domaineDesParcelles(f), t = JSON.stringify(f); total += t.length;
    assert.deepEqual(Object.keys(f).sort(), ['dep', 'etat', 'mentions', 'millesime', 'societes', 'source']); assert.equal(f.dep, dep); assert.ok(m.size > 300, dep);
    assert.ok([...m.keys()].every(k => /^(\d\d|2[AB])\d{3}[0-9A-Z]{5}\d{4}$/.test(k) && k.startsWith(dep)), dep); assert.ok(Object.keys(f.societes).every(x => SOCIETES.includes(x)), dep);
    assert.ok(!/MINISTERE|COMMUNE D|SCI /.test(t), 'aucune dénomination'); assert.ok(t.length < 110000, 'petit');
  }
  assert.ok(total < 3e6, `poids total ${total}`);
  assert.equal(await domaineRoutierDe('01'), null);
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

await essai('bâtiments demandés par le moteur, dans les seuls carrés où passe une bande ; trop lourds, ou case décochée : comptés, et la page le dit', async () => {
  const bati = { type: 'Feature', properties: {}, geometry: rectangle(400, 490, 440, 500) }, vus = [];
  const d = rep => donnees({ routes: [DEUX[0]], chargerBatiments: async (r, forcer) => { vus.push([r, forcer]); return rep; } });
  const c = await calcul(d({ features: [bati], mo: 0.1 }));
  proche(c.stats.batiments_retires_ha, 0.04, 0.001); assert.equal(c.stats.batiments.etat, 'retires'); assert.ok(c.avertissements.some(a => /bâtiments.*retirés/.test(a)));
  const [r, forcer] = vus[0]; assert.equal(forcer, false); assert.equal(r.length, 1);
  const [x0, y0] = P.forward([r[0].ouest, r[0].sud]), [x1, y1] = P.forward([r[0].est, r[0].nord]);
  // Le rectangle est en longitude et latitude : le nord du Lambert-93 penche de 2° ici, d'où 35 m de plus sur 1 000 m.
  proche(y0 - Y0, 250, 40); proche(y1 - Y0, 750, 40); proche(x0 - X0, 0, 100); proche(x1 - X0, 1000, 100);
  for (const [lo, la] of [[0, 470], [1000, 470], [0, 510], [1000, 510]].map(inv)) assert.ok(lo > r[0].ouest - 1e-6 && lo < r[0].est + 1e-6 && la > r[0].sud && la < r[0].nord, 'toute la voie et ses bandes');
  const gros = await calcul(d({ features: null, tropLourd: true, mo: 7.4 })); assert.equal(gros.stats.batiments_retires_ha, null);
  assert.ok(gros.avertissements.some(a => /encore comptée.*7,4 Mo.*cochez/.test(a)));
  const n = vus.length, non = await calcul(d({ features: [bati], mo: 0.1 }), { batiments: 'non' }); assert.equal(vus.length, n, 'case décochée : aucune demande');
  assert.ok(non.avertissements.some(a => /encore comptée/.test(a))); await calcul(d({ features: [bati], mo: 9 }), { batiments: 'oui' }); assert.equal(vus.at(-1)[1], true, 'case cochée par la personne');
});
await essai('bâtiments : le poids est demandé avant, et rien n’est téléchargé au-delà du seuil', async () => {
  const vrai = globalThis.fetch, urls = []; let nombre = 1000;
  globalThis.fetch = async u => { urls.push(String(u)); return new Response(/RESULTTYPE=hits/.test(u) ? `<x numberMatched="${nombre}"/>` : '{"features":[]}'); };
  try {
    const r = [{ ouest: 5, sud: 43, est: 5.01, nord: 43.01 }];
    assert.equal((await batimentsDans(r)).tropLourd, undefined); assert.equal(urls.length, 2); assert.match(urls[1], /PROPERTYNAME=geometrie(&|$)/);
    nombre = Math.round(SEUIL_BATIMENTS_MO * 1e6 / 70) + 5000; urls.length = 0; const l = await batimentsDans(r); assert.equal(l.tropLourd, true); assert.equal(urls.length, 1);
    await batimentsDans(r, { forcer: true }); assert.equal(urls.length, 3); assert.deepEqual(await batimentsDans([]), { features: [], mo: 0 });
  } finally { globalThis.fetch = vrai; }
});

console.log('6. Communes voisines et noms des voies');
const VC = (g, dr = g, nom = '') => ({ nature: 'Route à 1 chaussée', largeur_de_chaussee: 6, insee_commune_gauche: g, insee_commune_droite: dr, nom_voie_ban_gauche: nom || null, nom_voie_ban_droite: nom || null });
await essai('voie d’une commune voisine : à elle, nommée, hors du total et des courriers de la commune', async () => {
  const c = await calcul(donnees({ routes: [troncon([[0, 505], [1000, 505]], VC('99998', '99998', 'Chemin du Haut')), troncon([[0, 200], [1000, 200]], VC('99999', '99999', 'Chemin du Bas'))],
    parcelles: [parcelle('99999000AA0001', [0, 510, 1000, 1000]), parcelle('99999000AA0002', [0, 0, 1000, 195])], nomsCommunes: { 99998: 'Voisinville' } }), { voiesDansParcellePrivees: false });
  assert.ok(ha(c).commune > 0 && ha(c).commune_voisine > 0); assert.deepEqual(c.totaux.gestionnaires.filter(g => g.resp === 'commune_voisine').map(g => g.gest), ['Voisinville']);
  const p = Object.fromEntries(c.parcelles.map(x => [x.section + x.numero, x])); assert.ok(!p.AA0001.par_responsable.commune); assert.deepEqual(p.AA0002.voies_commune, ['Chemin du Bas']);
  const noms = new Map(['99999000AA0001', '99999000AA0002'].map((id, i) => [id, [{ nom: `Essai ${i + 1}`, siren: '', forme: '', groupe: '', physique: false, adresse: '1 rue Fictive', droit: '', source: 'commune' }]]));
  const html = courriers(c, { commune: 'Essai', insee: '99999', avertissement: '', largeurs: {} }, { parIdu: noms, inclure: true, millesime: 2026 });
  assert.match(html, /Essai 2/); assert.ok(!/Essai 1/.test(html), 'pas de courrier pour la voie voisine'); assert.match(html, /le long de la voie « Chemin du Bas »/); assert.ok(!/nom de la voie/.test(html));
});
await essai('Marseille : les arrondissements de la BD TOPO sont la commune, pas une voisine', () => {
  const c = (insee, v) => classerRoute(troncon([[0, 0], [1, 1]], VC('13211', '13212')).properties, PARAMS_DEFAUT, { insee, nom: 'Ici', voisines: v });
  assert.equal(c('13055').resp, 'commune'); assert.deepEqual([c('13005', { 13055: 'Marseille' }).resp, c('13005', { 13055: 'Marseille' }).gest], ['commune_voisine', 'Marseille']);
});
await essai('courriers : « d’Aubagne », « du Rove » ; la commune ne s’écrit pas à elle-même', () => {
  assert.deepEqual(['Aubagne', 'Le Rove', 'Les Pennes-Mirabeau', 'La Ciotat', 'Mimet'].map(deCommune), ["d'Aubagne", 'du Rove', 'des Pennes-Mirabeau', 'de La Ciotat', 'de Mimet']);
  for (const [p, c] of [['COMMUNE D AUBAGNE', 'Aubagne'], ['COMMUNE LE ROVE', 'Le Rove'], ['COMMUNE DU ROVE', 'Le Rove'], ['COMMUNE DE FOS SUR MER', 'Fos-sur-Mer'], ['VILLE DE MIMET', 'Mimet']]) assert.ok(estLaCommune(p, c), p);
  for (const p of ['COMMUNE DE GARDANNE', 'SCI MIMET', 'MIMET']) assert.ok(!estLaCommune(p, 'Mimet'), p);
});
await essai('noms : du côté de la commune, sinon route nommée ou numéro ; tournure sans trou si rien n’est connu', () => {
  assert.equal(nomDeVoie({ ...VC('1', '2'), nom_voie_ban_gauche: 'Rue A', nom_voie_ban_droite: 'Rue B' }, '2'), 'Rue B'); assert.equal(nomDeVoie({ ...VC('1', '2'), nom_voie_ban_gauche: 'Rue A' }, '2'), 'Rue A');
  for (const [x, y] of [['CHE DES GRIOTTES', 'Chemin DES GRIOTTES'], ['avenue du pastré', 'Avenue du pastré'], ['RES LES PINS', ''], ['ZONE ARTISANALE', ''], [' ', '']]) assert.equal(nomDeVoie({ nom_collaboratif_gauche: x }, '2'), y);
  assert.equal(nomDeVoie({ cpx_numero: 'C12' }, '2'), 'C12'); assert.equal(nomDeVoie({}, '2'), '');
  assert.equal(leLongDe(['Rue A']), 'le long de la voie « Rue A »'); assert.equal(leLongDe(['Rue A', 'Rue B']), 'le long des voies « Rue A » et « Rue B »');
  assert.equal(leLongDe([]), 'le long de la voie qui borde votre parcelle'); assert.equal(leLongDe([], { plusieurs: true }), 'le long des voies qui bordent vos parcelles');
  assert.equal(leLongDe(['Rue A'], { sansNom: true }), 'le long de la voie « Rue A » et d’une autre voie qui borde votre parcelle');
  assert.match(leLongDe([...'ABCDEFGHI'], { plusieurs: true }), /« F » et de plusieurs autres voies qui bordent vos parcelles$/);
});

console.log('7. Exports, page et fichiers');
await essai('tableur, Google Earth et GeoJSON : mention et voie voisine, sans nom de propriétaire', async () => {
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU, domaineRoutier: DR() }), { geometries: true, margeEmprise: 0 });
  const meta = { commune: 'Essai', insee: '99999', avertissement: '', largeurs: {} };
  const l = csv(c, meta).split('\r\n'); assert.match(l[0], /;Mention$/); assert.ok(l.some(x => /AA0001;.*parcelle au nom de l’État, service à confirmer$/.test(x)));
  assert.equal(new Set(l.filter(Boolean).map(x => x.split(';').length)).size, 1, 'autant de colonnes partout');
  const k = kml(c, meta), g = geojson(c, meta);
  assert.match(k, /service à confirmer/); assert.match(g, /"mention":"parcelle au nom de l’État, service à confirmer"/); assert.ok(!/EQUIPEMENT/.test(k + g + l.join('')));
  const c2 = await calcul(donnees({ routes: DEUX }), { geometries: true, margeEmprise: 5 });
  assert.match(kml(c2, meta), /voie voisine : ESCOTA/); assert.match(geojson(c2, meta), /"voie_voisine":"ESCOTA"/);
});
await essai('réglage changé après le calcul : résultat marqué, fichiers fermés ; ouverts si l’on revient aux réglages du calcul', () => {
  const app = lire('js', 'app.js'), corps = /function majPerime\(\) \{[\s\S]*?\n\}/.exec(app)[0] + '\n' + /function majExports\([\s\S]*?\n\}/.exec(app)[0];
  const classes = new Map(), $ = s => ({ classList: { toggle: (n, oui) => classes.set(`${s} ${n}`, oui), contains: n => !!classes.get(`${s} ${n}`) }, disabled: false, checked: true, textContent: '' });
  const boutons = ['csv', 'geojson', 'kml', 'courrier', 'riverains', 'courriers'].map(t => ({ dataset: { export: t }, disabled: null, lastChild: { textContent: t } }));
  let params = { ...PARAMS_DEFAUT, largeurs: { departementale: 2 }, batiments: 'auto' }, commune = { insee: '84089', dep: '84' }, vues = [{}, {}, {}];
  const RESULTAT = { parcelles: [], reglages: reglagesDe('84089', params) };
  const maj = () => { new Function('$', 'document', 'RESULTAT', 'COMMUNE', 'Param', 'reglagesDe', 'lireParams', 'WORKER', 'NOMS', 'Proprio', 'parcellesVues', `${corps}; majPerime();`)(
    $, { querySelectorAll: () => boutons }, RESULTAT, commune, { fiche: () => ({}) }, reglagesDe, () => params, null, { fusion: new Map([['x', []]]) }, { riverains: v => v.slice(1) }, () => vues);
    return [classes.get('#s-resultats perime'), !classes.get('#perime cache'), ...boutons.map(b => b.disabled)]; };
  const valable = Array(8).fill(false), perime = Array(8).fill(true);
  assert.deepEqual(maj(), valable); assert.equal(boutons[0].lastChild.textContent, 'Parcelles : 3 lignes (CSV pour Excel)'); assert.equal(boutons[4].lastChild.textContent, 'Liste des riverains : 2 lignes (CSV)');
  for (const change of [{ largeurs: { departementale: 5 } }, { rayonConstructions: 100 }, { fer: !params.fer }, { batiments: 'non' }]) {
    const avant = params; params = { ...params, ...change }; assert.deepEqual(maj(), perime, JSON.stringify(change)); params = avant; assert.deepEqual(maj(), valable, 'réglages d’avant');
  }
  params = { ...params, batiments: 'oui' }; assert.deepEqual(maj(), valable, 'même calcul, que la case ait été cochée d’office ou par l’agent');
  commune = { insee: '04100', dep: '04' }; assert.deepEqual(maj(), perime, 'le calcul d’une autre commune'); commune = { insee: '84089', dep: '84' };
  vues = []; const v = maj(); assert.equal(v[2], true, 'rien à écrire : bouton fermé'); assert.equal(v[3], false);
  assert.match(/function rendreLargeurs\(\) \{[\s\S]*?\n\}/.exec(app)[0], /majPerime\(\);\n\}$/); assert.match(app, /for \(const s of \['#s-largeurs', '#s-options'\]\) \$\(s\)\.addEventListener\('change', majPerime\);/);
});
await essai('les listes CSV portent les parcelles du tableau, filtre compris', () => {
  const app = lire('js', 'app.js'), corps = /function parcellesVues\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  const p = (section, numero, g) => ({ idu: `84089000${section}${numero}`, section, numero, m2_total: 10, m2_gestionnaire: g, m2_proprietaire: 0, m2_voisin: 0, m2_voie_privee: 0, regles: 'R11' });
  const RESULTAT = { parcelles: [p('AB', '0002', 5), p('AB', '0001', 0), p('CD', '0003', 8)] };
  const vues = (texte, gest) => new Function('$', 'RESULTAT', 'NOMS', 'Proprio', 'TRI', `${corps}; return parcellesVues();`)(s => (s === '#filtre-gest' ? { checked: gest } : { value: texte }), RESULTAT, { fusion: new Map() }, { texteNoms: () => '' }, { cle: 'section', sens: 1 });
  assert.deepEqual(vues('', false).map(x => x.numero), ['0001', '0002', '0003']); assert.deepEqual(vues('', true).map(x => x.numero), ['0002', '0003']); assert.deepEqual(vues('ab', true).map(x => x.numero), ['0002']);
  assert.equal(csv({ parcelles: vues('ab', true) }, { commune: 'Essai', insee: '99999' }).trim().split('\r\n').length, 2, 'l’en-tête et une ligne');
  assert.match(app, /const vues = \{ \.\.\.RESULTAT, parcelles: parcellesVues\(\) \};/); assert.match(app, /csv\(vues, meta, noms\)/); assert.match(app, /riverainsCsv\(vues, meta, noms\)/);
});
await essai('lettre : jamais une de nos notes de lecture à la place d’un numéro, d’une date ou d’un nom de voie', () => {
  assert.equal(referenceArrete(null), null); assert.equal(referenceArrete({ numero: 'non lu (copie sans numéro)', date: '2025-10-22' }), 'n° [numéro à compléter] du 22/10/2025');
  assert.equal(referenceArrete({ numero: '13-2025-10-15-00008', date: '2025-10-15' }), 'n° 13-2025-10-15-00008 du 15/10/2025'); assert.equal(referenceArrete({ numero: null, date: null }), 'n° [numéro à compléter] du [date à compléter]');
  for (const [dep, f] of Object.entries(ARRETES)) {
    const t = courrier({ commune: 'Essai', arrete: referenceArrete(f.arrete), largeurs: { communale: 2, chemin_rural: 2, departementale: 5 }, rayon: 50 });
    assert.ok(!/non lu|non porté|déduit|\?,|undefined|null/.test(t), dep); assert.match(t, /- Voies communales : 2 m de part et d'autre/);
  }
});
await essai('à côté des courriers : le nombre qui sortira, et ce qu’il faut faire avant quand c’est zéro', () => {
  const app = lire('js', 'app.js'), corps = /function majCourriers\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  const r = (nom, adresse) => ({ nom, siren: '', forme: '', groupe: '', physique: false, adresse, droit: '', source: 'pm' });
  const p = (n, commune) => ({ idu: `9999900000A000${n}`, section: '0A', numero: `000${n}`, par_responsable: { commune }, m2_total: 10 });
  const RESULTAT = { parcelles: [p(1, 50), p(2, 50), p(3, 0), p(4, 50)] };
  const dire = (noms, { bouton = null, inclure = true, resultat = RESULTAT } = {}) => {
    const z = { innerHTML: '' }; new Function('$', 'RESULTAT', 'COMMUNE', 'NOMS', 'destinataires', 'esc', `${corps}; majCourriers();`)(
      s => ({ '#etat-courriers': z, '#b-sirene': bouton, '#o-noms-exports': { checked: inclure } }[s]), resultat, { nom: 'Essai' }, { fusion: new Map(noms) }, destinataires, x => x);
    const sortis = noms.length && inclure ? (courriers(resultat, { commune: 'Essai', insee: '99999', largeurs: {} }, { parIdu: new Map(noms), inclure, millesime: 2026 }).match(/(\d+) courrier\(s\) pré-rempli/) || [])[1] : null;
    return [z.innerHTML, sortis]; };
  const sansAdresse = [['9999900000A0001', [r('SCI UN', '')]], ['9999900000A0002', [r('SCI DEUX', '')]], ['9999900000A0003', [r('SCI TROIS', '')]], ['9999900000A0004', [r('COMMUNE D ESSAI', '')]]];
  let [t, n] = dire(sansAdresse, { bouton: { disabled: false } }); assert.equal(n, '0'); assert.match(t, /0 courrier pour l’instant\. 2 propriétaires sont connus, mais pas leur adresse\. Cherchez d’abord les adresses avec le bouton/); assert.match(t, /b-vers-adresses/);
  [t, n] = dire(sansAdresse); assert.match(t, /Chargez d’abord le fichier des propriétaires/); assert.ok(!/b-vers-adresses/.test(t), 'pas de renvoi vers un bouton absent');
  [t, n] = dire([['9999900000A0001', [r('SCI UN', '1 rue Fictive')]], ...sansAdresse.slice(1)], { bouton: { disabled: true } }); assert.equal(n, '1'); assert.match(t, /1 courrier prêt\. 1 propriétaire reste sans adresse connue/);
  assert.match(dire(sansAdresse, { inclure: false })[0], /exclus des fichiers/); assert.match(dire([])[0], /aucun propriétaire à qui écrire/); assert.match(dire(sansAdresse, { resultat: { parcelles: [p(3, 0)] } })[0], /pas de courrier à faire/);
  assert.match(app, /majCourriers\(\);   \/\/ le bouton de recherche/); assert.match(lire('js', 'telephone.js'), /#etat-courriers p/);
});
await essai('mots de l’écran : ni code de règle, ni nom de logiciel, ni durée de calcul ; réglages avancés repliés, boutons dehors', async () => {
  const html = lire('index.html'), app = lire('js', 'app.js'), avance = html.slice(html.indexOf('id="d-avances"'), html.indexOf('id="alerte-options"'));
  for (const id of ['o-prive', 'o-comparer', 'o-fer', 'o-dfci', 'o-batiments', 'debords', 'chaussees', 'o-accotement', 'o-marge', 'o-constructions', 'o-zonage', 'o-seuil']) assert.ok(avance.includes(`id="${id}"`), `${id} : réglage avancé`);
  for (const id of ['b-calculer', 'alerte-options', 'reglages-en-bref', 'niveau-zone', 'rayon', 'alerte-largeurs']) assert.ok(!avance.includes(`id="${id}"`), `${id} : toujours visible`);
  assert.ok(html.indexOf('name="chemins"') < html.indexOf('id="d-avances"'), 'le choix des chemins, qui change tout, reste visible');
  assert.ok(!/Moteur GEOS|Terminé en|par tuiles|\(R\d+\)/.test(app + lire('js', 'moteur.js').match(/message: [^\n]*|avert\.push\([\s\S]*?\);/g).join('\n')));
  // Chaque règle que le calcul peut rendre a ses mots, courts et longs ; un message du calcul sans explication connue reste affiché.
  const c = await calcul(donnees({ routes: uneVoie(NAT), ...enU, domaineRoutier: DR() }), { margeEmprise: 0 }), lireObjet = nom => new Function(`return ${new RegExp(`const ${nom} = (\\{[\\s\\S]*?\\n?\\});\\n`).exec(app)[1]}`)();
  const longs = lireObjet('REGLES'), courts = lireObjet('MOTIFS'); assert.deepEqual(Object.keys(longs).sort(), Object.keys(courts).sort());
  for (const x of c.parcelles.flatMap(y => y.regles.split(', '))) assert.ok(courts[x], x);
  const motifs = new Function(`return ${/const EXPLICATIONS = (\[[\s\S]*?\]);\n/.exec(app)[1]}`)();
  for (const t of ['La surface occupée par les bâtiments est encore comptée dans la surface soumise.', 'Zone soumise ESTIMÉE d’après la carte des forêts', 'Voies ferrées non reçues (erreur 503) : non calculées.', 'Bretelles dont l’IGN ne donne pas le gestionnaire : 1,0 km']) assert.ok(!motifs.some(m => m.test(t)), t);
});
await essai('la page dit ces règles, et chaque responsable a sa couleur', () => {
  const html = lire('index.html'), app = lire('js', 'app.js');
  for (const m of [/Terre-plein central/, /jamais comptée à la commune par défaut/, /service à confirmer/, /Gestionnaires du réseau routier national/, /id="t-a-confirmer"/, /hors obligation légale/, /toute la largeur/, /id="o-batiments"/, /Voies des communes voisines/, /dans tous les départements soumis/]) assert.match(html, m);
  assert.ok(!/non fait|à débroussailler \(/i.test(html + app), 'on dit « surface soumise »');
  assert.match(app, /'R13 bis':/); for (const k of Object.keys(RESPONSABLES)) assert.ok(COULEURS[k], k);
  assert.match(lire('js', 'sources.js'), /'sens_de_circulation'/);
  for (const f of ['bretelles.js', 'chaussees-separees.js', 'domaine-voirie.js', 'noms-de-voies.js']) assert.ok(!/fetch\(|localStorage|document\./.test(lire('js', f)), f);
});
await essai('charte : en-tête commun, aucune couleur hors de la charte dans la page ni sa feuille, un seul bouton principal', () => {
  const html = lire('index.html'), app = lire('js', 'app.js'), css = lire('css', 'module.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(html, /<header class="ch-page">[\s\S]*?data-ch-tuile="debroussaillement"[\s\S]*?<\/header>\s*<script src="\.\.\/\.\.\/commun\/charte\.js"><\/script>/);
  const jetons = new Set([...readFileSync(path.join(RACINE, 'site', 'commun', 'charte.css'), 'utf8').matchAll(/--ch-[a-z0-9-]+: *(#[0-9a-f]{3,6})\b/g)].map((m) => m[1])); assert.ok(jetons.size > 15);
  // Les couleurs de la carte sont des données (js/exports.js, reprises par le fichier Google Earth) : elles ne sont pas dans la feuille.
  for (const [c] of (css + html.replace(/theme-color" content="[^"]*"/, '')).matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?=[;} ])/gi)) assert.ok(jetons.has(c) || c === '#fff', c);
  for (const [, n] of css.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g)) assert.ok(+n >= 12, `${n}px`);
  assert.equal((html + app).match(/class="ch-b1"/g).length, 1); assert.ok(!/class(?:="|Name = ')(?:alerte|bouton|carte-section|num)\b/.test(html + app), 'ancienne classe');
});

console.log('8. Série du module');
await essai('site/modules/debroussaillement/outils/essais.mjs passe', () => {
  assert.match(execFileSync(process.execPath, [path.join(MODULE, 'outils', 'essais.mjs')], { encoding: 'utf8' }), / 0 échec/);
});

console.log(`\n${reussis} essai(s) réussi(s), ${echecs} échec(s).`);
process.exit(echecs ? 1 : 0);
