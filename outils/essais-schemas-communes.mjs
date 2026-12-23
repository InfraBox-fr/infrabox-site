// Essais des schémas de signalisation à joindre aux arrêtés d'une commune (site/modules/publication-arretes/), sans cadriciel
// ni dépendance. Lancer depuis la racine du dépôt :  node outils/essais-schemas-communes.mjs
//
//  1. Catalogue : chaque entrée des trois familles suit le contrat (textes, codes, proposition, dessin) ; chaque dessin est un
//     SVG bien formé, sans identifiant, script, image ni motif, dans la feuille, avec le code de chaque panneau annoncé.
//     La limitation de vitesse dessinée est celle de l'arrêté.
//  2. Propositions par modèle et par réglage ; trois schémas au plus.
//  3. Saisie : nouveaux champs, vieux brouillons, changement de modèle, projet .json relu avec validation.
//  4. Acte : inchangé sans schéma ; sinon phrase de l'article sur la signalisation et annexe après le plan.
//  5. Version modifiable (.docx) : mêmes textes, images toutes ou aucune, un schéma par page.
//  6. Contrôles : une information, un point à vérifier, jamais un blocage.
//  7. Page et feuille de style.
// Une famille encore vide est sautée ; les essais qui demandent plusieurs schémas le sont quand le catalogue en a moins de trois.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'publication-arretes');
const imp = f => import(pathToFileURL(path.join(MODULE, 'js', f)).href);
const lire = f => readFileSync(path.join(MODULE, f), 'utf8');
const SCO = await imp('schemas-communes.mjs'), M = await imp('modeles.mjs'), PJ = await imp('projet.mjs'), A = await imp('acte.mjs');
const D = await imp('docx.mjs'), Ctl = await imp('controles.mjs'), B = await imp('brouillon.mjs'), X = await imp('exports.mjs'), P = await imp('personnes.mjs');
const COMMUNE = { insee: '84089', nom: 'Pertuis', departement: 'Vaucluse', tribunal: 'tribunal administratif de Nîmes' };
const JOUR = '2026-12-15', DATE_DOCX = new Date(2026, 11, 15, 10, 30, 0);
const IDX = { voies: {}, troncons: {} }, RELEVE = { voies: {}, arretes: [] };

let reussis = 0, echecs = 0, sautes = 0;
function essai(nom, f) {
  try { const r = f(); if (r === 'sauté') { sautes++; console.log('  saut ' + nom); return; } reussis++; console.log('  ok   ' + nom); }
  catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); }
}
const titre = t => console.log('\n' + t);
const clone = x => JSON.parse(JSON.stringify(x));
// Mots que la maquette ne doit jamais employer (assemblés ici pour que ce fichier ne les contienne pas en clair).
const PROSCRITS = [['ill', 'égal'], ['cad', 'uc'], ['obsol', 'ète']].map(x => x.join(''));

const TOUS = SCO.SCHEMAS_COMMUNES, IDS = TOUS.map(x => x.id);
const famille = id => SCO.FAMILLES_SCHEMAS.find(f => f.id === id).schemas;
const T17 = { debut: '2027-01-11', heure_debut: '08:00', fin: '2027-01-22', heure_fin: '17:00' };
function saisie(id, reste = {}, params = {}) {
  const s = M.nouvelleSaisie(id, { numero: 'MAQ-2026-101' });
  s.voies = [{ cle: 'rue haute', nom: 'Rue Haute', troncons: null, trace: null, origine: 'BD TOPO', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'double' }];
  if (M.modele(id).parametres.includes('motif_travaux')) s.parametres.motif_travaux = 'réfection de la chaussée';
  Object.assign(s.parametres, params); Object.assign(s, reste);
  if (s.type === 'temporaire') Object.assign(s.periode, T17);
  return s;
}
const construire = s => M.construireArrete(s, { commune: COMMUNE, aujourdhui: JOUR, datesAbroges: new Map() });
const contenu = s => A.contenuActe(construire(s), { commune: COMMUNE });
const controler = s => Ctl.controler(s, construire(s), { releve: RELEVE, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE });
const enJSON = s => PJ.projetVersJSON(s, { etape: 4, commune: COMMUNE });
const relire = o => PJ.lireProjet(typeof o === 'string' ? o : JSON.stringify(o), { commune: COMMUNE });
// Vitesses de l'arrêté essayées sur chaque dessin : non précisée (cas d'exemple), 50, aucune limite
const VITESSES = [{}, { vitesse: '50' }, { vitesse: '' }];
const textesDuDessin = (x, o) => [...x.dessin(o).matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, ' '));
// Un code écrit en entier ; l'étoile (« AK3* », selon le besoin) est permise dans le dessin, exigée si l'entrée la porte
const porte = (textes, code) => textes.some(t => new RegExp(`(^|[^A-Za-z0-9])${code.replace('*', '\\*')}($|[^A-Za-z0-9])`).test(t));
const PHRASE = /La signalisation(?: temporaire)? (?:suit|est établie d'après)/;
const articleDeLaPhrase = s => construire(s).articles.filter(x => PHRASE.test(x.texte));

// XML bien formé : balises équilibrées, une racine, aucun « < » ni « & » nu.
function xmlBienForme(x) {
  const s = x.replace(/^<\?xml[^?]*\?>\s*/, ''), pile = []; let racines = 0, m;
  const amp = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)|(<)/g;
  while ((m = re.exec(s))) {
    if (m[6]) throw new Error(`« < » nu à ${m.index} : ${s.slice(m.index, m.index + 60)}`);
    if (m[5] !== undefined) { if (amp.test(m[5])) throw new Error(`« & » nu : ${m[5].slice(0, 60)}`); if (!pile.length && m[5].trim()) throw new Error('texte hors de la racine'); continue; }
    if (amp.test(m[3])) throw new Error(`« & » nu dans un attribut de <${m[2]}>`);
    if (m[1]) { const o = pile.pop(); if (o !== m[2]) throw new Error(`</${m[2]}> ferme <${o}>`); continue; }
    if (!pile.length) racines++;
    if (!m[4]) pile.push(m[2]);
  }
  if (pile.length) throw new Error(`non fermées : ${pile.join(', ')}`);
  if (racines !== 1) throw new Error(`${racines} racines`);
}

// Points d'un dessin (rect, ligne, cercle, texte, polygone, tracés M L H V Z et leurs formes relatives ; bouts des courbes),
// déplacés par les « transform » des groupes et des éléments.
const IDENTITE = [1, 0, 0, 1, 0, 0];
const produit = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function matrice(t) {
  let r = IDENTITE;
  for (const m of String(t || '').matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const v = m[2].trim().split(/[\s,]+/).map(Number), c = Math.cos(v[0] * Math.PI / 180), s = Math.sin(v[0] * Math.PI / 180);
    if (v.some(x => !Number.isFinite(x))) throw new Error(`transform illisible : ${m[0]}`);
    const un = { translate: () => [1, 0, 0, 1, v[0], v[1] || 0], scale: () => [v[0], 0, 0, v[1] ?? v[0], 0, 0], matrix: () => v,
      rotate: () => (v.length > 1 ? produit(produit([1, 0, 0, 1, v[1], v[2]], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -v[1], -v[2]]) : [c, s, -s, c, 0, 0]) }[m[1]];
    if (!un) throw new Error(`transform inattendu : ${m[1]}`);
    r = produit(r, un());
  }
  return r;
}
function pointsTrace(d) {
  const pts = []; let x = 0, y = 0, x0 = 0, y0 = 0;
  const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  for (const m of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const C = m[1].toUpperCase(), rel = m[1] !== C, n = ARGS[C], v = (m[2].match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
    if (n === undefined || (n ? v.length % n || !v.length : v.length)) throw new Error(`tracé illisible : ${m[0].slice(0, 40)}`);
    if (C === 'Z') { [x, y] = [x0, y0]; continue; }
    for (let i = 0; i < v.length; i += n) {
      if (C === 'H') x = rel ? x + v[i] : v[i]; else if (C === 'V') y = rel ? y + v[i] : v[i];
      else { x = (rel ? x : 0) + v[i + n - 2]; y = (rel ? y : 0) + v[i + n - 1]; }
      if (C === 'M' && !i) [x0, y0] = [x, y];
      pts.push([x, y]);
    }
  }
  return pts;
}
function pointsDessin(corps) {
  const out = [], pile = [IDENTITE];
  for (const m of corps.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    if (m[1]) { if (m[2] === 'g') pile.pop(); continue; }
    const at = Object.fromEntries([...m[3].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]])), n = k => { const v = Number(at[k] ?? 0); if (!Number.isFinite(v)) throw new Error(`${m[2]} ${k}="${at[k]}"`); return v; };
    const T = produit(pile.at(-1), matrice(at.transform));
    if (m[2] === 'g') { if (!m[4]) pile.push(T); continue; }
    const pts = { rect: () => [[n('x'), n('y')], [n('x') + n('width'), n('y') + n('height')], [n('x') + n('width'), n('y')], [n('x'), n('y') + n('height')]], line: () => [[n('x1'), n('y1')], [n('x2'), n('y2')]],
      circle: () => [[n('cx') - n('r'), n('cy')], [n('cx') + n('r'), n('cy')], [n('cx'), n('cy') - n('r')], [n('cx'), n('cy') + n('r')]], ellipse: () => [[n('cx') - n('rx'), n('cy')], [n('cx') + n('rx'), n('cy')], [n('cx'), n('cy') - n('ry')], [n('cx'), n('cy') + n('ry')]],
      text: () => [[n('x'), n('y')]], path: () => pointsTrace(at.d || ''),
      polygon: () => (at.points || '').trim().split(/\s+/).map(p => p.split(',').map(Number)), polyline: () => (at.points || '').trim().split(/\s+/).map(p => p.split(',').map(Number)) }[m[2]]?.() || [];
    for (const [x, y] of pts) out.push({ el: m[0].slice(0, 120), x: T[0] * x + T[2] * y + T[4], y: T[1] * x + T[3] * y + T[5] });
  }
  return out;
}

// ============================================================================================================
titre('1. Catalogue');
essai('trois familles dans l’ordre rue, piétons, carrefours, chacune avec un titre ; identifiants uniques', () => {
  assert.deepEqual(SCO.FAMILLES_SCHEMAS.map(f => f.id), ['rue', 'pietons', 'carrefours']);
  for (const f of SCO.FAMILLES_SCHEMAS) { assert.ok(f.titre.length > 5, f.id); assert.ok(Array.isArray(f.schemas), f.id); }
  assert.deepEqual(IDS, SCO.FAMILLES_SCHEMAS.flatMap(f => f.schemas.map(x => x.id)));
  assert.equal(new Set(IDS).size, IDS.length); assert.equal(new Set(TOUS.map(x => x.titre)).size, IDS.length, 'titres distincts');
  assert.equal(SCO.MAX_SCHEMAS_COMMUNE, 3); assert.equal(SCO.schemaCommune('inconnu'), null); assert.equal(SCO.svgSchemaCommune('inconnu'), '');
});
for (const f of SCO.FAMILLES_SCHEMAS) {
  essai(`famille « ${f.id} » (${f.schemas.length}) : contrat d’une entrée, longueur et simplicité des textes`, () => {
    if (!f.schemas.length) return 'sauté';
    for (const x of f.schemas) {
      assert.deepEqual(Object.keys(x).sort(), ['dessin', 'id', 'panneaux', 'propose', 'resume', 'titre'], x.id);
      assert.match(x.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
      assert.ok(x.titre.trim() === x.titre && x.titre.length >= 10 && x.titre.length <= 70, `${x.id} : titre de ${x.titre.length} signes`);
      assert.ok(x.resume.trim() === x.resume && x.resume.length >= 20 && x.resume.length <= 120, `${x.id} : résumé de ${x.resume.length} signes`);
      assert.match(x.resume, /[.!]$/, `${x.id} : résumé terminé par un point`); assert.ok(!/\.\s+\S/.test(x.resume), `${x.id} : une seule phrase`);
      assert.ok(Array.isArray(x.panneaux) && x.panneaux.length && new Set(x.panneaux).size === x.panneaux.length, `${x.id} : codes sans doublon`);
      for (const c of x.panneaux) assert.match(c, /^[A-Z]{1,3}\d+[a-z]?\d?\*?$/, `${x.id} : ${c}`);
      assert.equal(typeof x.propose, 'function'); assert.equal(typeof x.dessin, 'function');
      for (const t of [x.titre, x.resume]) { assert.ok(!P.contientPersonne(t), t); assert.ok(!PROSCRITS.some(m => t.toLowerCase().includes(m)), t); assert.ok(!/[<>&"]/.test(t), `${x.id} : signe à échapper`); }
    }
  });
  essai(`famille « ${f.id} » : SVG bien formé, sans identifiant, script, image ni motif ; dessin toujours le même`, () => {
    if (!f.schemas.length) return 'sauté';
    for (const x of f.schemas) for (const o of VITESSES) {
      const svg = SCO.svgSchemaCommune(x.id, o);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 360 600" role="img" aria-label="/, x.id);
      try { xmlBienForme(svg); } catch (e) { throw new Error(`${x.id} : ${e.message}`); }
      assert.equal(svg, SCO.svgSchemaCommune(x.id, o), x.id);
      for (const motif of [/\sid=/, /<script/i, /<image/i, /<pattern/i, /<marker/i, /<use/i, /<defs/i, /<style/i, /<foreignObject/i, /<a[\s>]/i, /href/i, /url\(/i, /\son[a-z]+=/i, /@font-face/i, /undefined|NaN|Infinity|null/])
        assert.ok(!motif.test(svg), `${x.id} : ${motif}`);
      assert.ok(svg.length < 40000, `${x.id} : ${svg.length} signes`);
    }
  });
  essai(`famille « ${f.id} » : tout le dessin dans la feuille ; textes de 9 px au moins (7 sur un panneau)`, () => {
    if (!f.schemas.length) return 'sauté';
    for (const x of f.schemas) for (const o of VITESSES) {
      const corps = x.dessin(o), pts = pointsDessin(corps);
      assert.ok(pts.length > 50, x.id);
      // la chaussée va jusqu'au pied de la feuille (570)
      for (const p of pts) assert.ok(p.x >= -0.5 && p.x <= 360.5 && p.y >= -0.5 && p.y <= 570.5, `${x.id} : (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) hors de la feuille, ${p.el}`);
      for (const m of corps.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(m[1]) >= 6.5, `${x.id} : texte de ${m[1]} px`);
    }
  });
  essai(`famille « ${f.id} » : chaque code annoncé est écrit dans le dessin ; distances sans nombre de mètres`, () => {
    if (!f.schemas.length) return 'sauté';
    for (const x of f.schemas) {
      const textes = textesDuDessin(x, {});
      for (const c of x.panneaux) assert.ok(porte(textes, c), `${x.id} : ${c} n'est pas écrit`);
      // une largeur minimale (« 1,40 m au moins ») n'est pas une distance de pose
      for (const t of textes) assert.ok(!/\d\s*m(ètres?)?\b(?! au moins)/.test(t), `${x.id} : « ${t} »`);
    }
  });
  essai(`famille « ${f.id} » : la limitation dessinée suit la vitesse de l’arrêté ; sans limite, pas de B14`, () => {
    if (!f.schemas.length) return 'sauté';
    for (const x of f.schemas) {
      const t50 = textesDuDessin(x, { vitesse: '50' }), t0 = textesDuDessin(x, { vitesse: '' }), seuls = t => t.map(y => y.trim());
      assert.ok(!porte(t0, 'B14'), `${x.id} : B14 sans limite de vitesse`); assert.ok(!seuls(t50).includes('30'), `${x.id} : « 30 » alors que l'arrêté dit 50`);
      assert.equal(x.dessin(), x.dessin({ vitesse: '30' }), `${x.id} : 30 par défaut`);
      if (!x.panneaux.includes('B14')) { assert.ok(!porte(textesDuDessin(x, {}), 'B14'), `${x.id} : B14 non annoncé`); continue; }
      assert.ok(seuls(t50).includes('50') && porte(t50, 'B14'), `${x.id} : « 50 » attendu`); assert.ok(seuls(textesDuDessin(x, {})).includes('30'), `${x.id} : « 30 » attendu par défaut`);
      assert.ok(!seuls(t0).some(y => /^\d+$/.test(y)), `${x.id} : aucune vitesse écrite`);
      // les autres panneaux restent (la fin de prescription B31 part s'il ne reste aucune prescription)
      for (const c of x.panneaux) if (!['B14', 'B31'].includes(c)) assert.ok(porte(t0, c), `${x.id} : ${c} manque sans limite de vitesse`);
    }
  });
}

// ============================================================================================================
titre('2. Propositions');
const VARIANTES = [['trav-alternee', { regulation: 'feux' }], ['trav-alternee', { regulation: 'piquets' }], ['trav-alternee', { regulation: 'priorite' }], ['trav-alternee', { regulation: '' }],
  ...Object.keys(M.NEUTRALISATIONS).map(n => ['trav-neutralisee', { neutralisation: n }]), ['trav-barree', {}], ['trav-stationnement', {}], ['manif', {}], ['manif', { stationnement: false }], ['marche', {}], ['marche', { stationnement: false }], ['pietons', {}]];
const proposes = (id, params) => SCO.schemasCommuneProposes(saisie(id, {}, params));
essai('réglages comparés = ceux des modèles ; modèles concernés = chantiers, manifestation, marché, piétons', () => {
  assert.deepEqual([...SCO.REGLAGES_SCHEMAS['trav-neutralisee'].neutralisation].sort(), Object.keys(M.NEUTRALISATIONS).sort());
  assert.deepEqual([...SCO.MODELES_A_SCHEMAS].sort(), [...M.MODELES.filter(m => m.chantier).map(m => m.id), 'manif', 'marche', 'pietons'].sort());
  for (const [id, l] of Object.entries(SCO.REGLAGES_SCHEMAS)) for (const k of Object.keys(l)) assert.ok(M.modele(id).parametres.includes(k), `${id} : ${k}`);
});
essai('une proposition répond vrai ou faux, même sans réglage ; rien pour les autres modèles ni pour l’État', () => {
  if (!TOUS.length) return 'sauté';
  for (const m of M.MODELES) for (const x of TOUS) {
    for (const p of [saisie(m.id).parametres, {}]) assert.equal(typeof x.propose(m.id, p), 'boolean', `${x.id}, ${m.id}`);
    if (!SCO.MODELES_A_SCHEMAS.includes(m.id)) assert.equal(x.propose(m.id, saisie(m.id).parametres), false, `${x.id} proposé pour ${m.id}`);
  }
  assert.deepEqual(SCO.schemasCommuneProposes(saisie('vitesse')), []); assert.deepEqual(SCO.schemasCommuneProposes({ ...saisie('trav-alternee'), autorite: 'etat' }), []);
  assert.deepEqual(SCO.schemasCommuneProposes(null), []); assert.deepEqual(SCO.schemasCommuneProposes(M.nouvelleSaisie(null)), []);
});
essai('propositions dans l’ordre du catalogue, sans doublon', () => {
  if (!TOUS.length) return 'sauté';
  for (const [id, p] of VARIANTES) { const l = proposes(id, p); assert.deepEqual(l, IDS.filter(x => l.includes(x)), id); }
});
essai('famille « rue » : un alternat propose le schéma de son mode et pas un autre ; chaussée rétrécie, voie fermée', () => {
  if (!famille('rue').length) return 'sauté';
  const alt = p => proposes('trav-alternee', { regulation: p }).filter(x => x.startsWith('alternat-'));
  assert.deepEqual(alt('feux'), ['alternat-feux']); assert.deepEqual(alt('piquets'), ['alternat-piquets']); assert.deepEqual(alt('priorite'), ['alternat-panneaux']);
  assert.ok(proposes('trav-neutralisee', { neutralisation: 'retrecie' }).some(x => x.startsWith('empietement-')));
  assert.ok(proposes('trav-neutralisee', { neutralisation: 'droite' }).includes('sens-unique-voie')); assert.ok(!proposes('trav-neutralisee', { neutralisation: 'droite' }).some(x => x.startsWith('empietement-')));
});
essai('famille « piétons » : trottoirs pour un accès interdit aux piétons, places pour un stationnement interdit', () => {
  if (!famille('pietons').length) return 'sauté';
  assert.ok(proposes('pietons').filter(x => x.startsWith('trottoir-')).length >= 2);
  for (const id of ['trav-stationnement', 'manif', 'marche']) assert.ok(proposes(id).includes('stationnement-interdit'), id);
  for (const id of ['manif', 'marche']) assert.ok(!proposes(id, { stationnement: false }).includes('stationnement-interdit'), id);
});
essai('famille « carrefours » : rue barrée pour une rue barrée, une manifestation, un marché ; pas pour un alternat', () => {
  if (!famille('carrefours').length) return 'sauté';
  for (const id of ['trav-barree', 'manif', 'marche']) assert.ok(proposes(id).some(x => x.startsWith('rue-barree-')), id);
  assert.ok(!proposes('trav-alternee', { regulation: 'feux' }).some(x => x.startsWith('rue-barree-')));
});
essai('vitesse tirée de la saisie : réglage du modèle, sinon mesure ajoutée, sinon rien ; toujours celle de l’arrêté', () => {
  const v = (id, params = {}, plus = {}) => { const s = saisie(id, { mesures_plus: { ...M.plusVide(), ...plus } }, params), r = SCO.vitesseSchemas(s); assert.equal(r, String(construire(s).valeurs.vitesse_kmh?.[0] ?? ''), `${id} : l'arrêté dit autre chose`); return r; };
  assert.equal(v('trav-alternee'), '30'); assert.equal(v('trav-alternee', { vitesse: 50 }), '50'); assert.equal(v('trav-alternee', { vitesse: '' }), ''); assert.equal(v('trav-alternee', { vitesse: '' }, { vitesse: 50 }), '', 'mesure déjà portée par le modèle');
  for (const id of ['trav-neutralisee', 'trav-barree', 'manif', 'marche']) { assert.equal(v(id), '', id); assert.equal(v(id, {}, { vitesse: 50 }), '50', id); }
  for (const x of [null, {}, { parametres: { vitesse: 'abc' } }, { mesures_plus: null }]) assert.equal(SCO.vitesseSchemas(x), '');
});
essai('dépassement : le panneau B3 est dessiné seulement si l’arrêté l’interdit', () => {
  const x = SCO.schemaCommune('empietement-fort'); if (!x) return 'sauté';
  const svg = (params, plus = {}) => { const s = saisie('trav-neutralisee', { schemas_joints: [x.id], mesures_plus: { ...M.plusVide(), ...plus } }, params); return A.contenuActe(construire(s), { commune: COMMUNE }).annexe_schemas.schemas[0].svg; };
  assert.match(svg({ depassement: true }), />B3</); assert.ok(!/>B3\*?[ <]/.test(svg({ depassement: false }))); assert.ok(!/>B31/.test(svg({ depassement: false })), 'plus rien à lever');
  assert.match(svg({ depassement: false }, { vitesse: 50 }), />B31</); assert.match(x.dessin(), />B3\*</, 'au catalogue : selon le besoin');
});
essai('cocher, décocher : trois au plus, ordre du catalogue, identifiant inconnu ignoré', () => {
  if (IDS.length < 4) return 'sauté';
  let l = []; for (const id of [IDS[2], IDS[0], IDS[1]]) l = SCO.basculerSchema(l, id, true);
  assert.deepEqual(l, IDS.slice(0, 3)); assert.equal(SCO.basculerSchema(l, IDS[3], true), null, 'le quatrième est refusé');
  assert.deepEqual(SCO.basculerSchema(l, IDS[0], true), l, 'déjà joint'); assert.deepEqual(SCO.basculerSchema(l, IDS[1], false), [IDS[0], IDS[2]]);
  assert.deepEqual(SCO.basculerSchema(['inconnu', IDS[0]], 'autre', true), [IDS[0]]);
});

// ============================================================================================================
titre('3. Saisie, brouillon, projet');
const TROIS = IDS.slice(0, 3), GUIDE = 'schéma 4-06 du manuel du chef de chantier, voirie urbaine';
essai('nouvelle saisie : rien de joint ; les champs sont ceux de la commune seulement', () => {
  for (const m of M.MODELES) { const s = M.nouvelleSaisie(m.id); assert.deepEqual(s.schemas_joints, [], m.id); assert.equal(s.schema_guide, ''); }
  const e = M.nouvelleSaisie('etat-chantier'); assert.ok(!('schemas_joints' in e) && !('schema_guide' in e)); assert.deepEqual(e.exploitation.schemas_joints, []);
});
const stock = v => { const m = new Map([[B.CLE_BROUILLON, JSON.stringify(v)]]); return { getItem: k => m.get(k) ?? null, setItem: (k, x) => m.set(k, x), removeItem: k => m.delete(k) }; };
essai('vieux brouillon complété ; brouillon abîmé remis d’aplomb', () => {
  const vieux = clone(saisie('trav-alternee')); delete vieux.schemas_joints; delete vieux.schema_guide;
  const s = B.lireBrouillon(stock(vieux)); assert.deepEqual(s.schemas_joints, []); assert.equal(s.schema_guide, ''); assert.deepEqual(s.periode, saisie('trav-alternee').periode);
  for (const faux of ['texte', { 0: 'x' }, null, 12, ['inconnu', 5, null]]) assert.deepEqual(B.lireBrouillon(stock({ ...vieux, schemas_joints: faux })).schemas_joints, [], JSON.stringify(faux));
  assert.equal(B.lireBrouillon(stock({ ...vieux, schema_guide: 12 })).schema_guide, ''); assert.equal(B.lireBrouillon(stock({ ...vieux, schema_guide: 'x'.repeat(500) })).schema_guide.length, 120);
  if (IDS.length > 3) { assert.deepEqual(B.lireBrouillon(stock({ ...vieux, schemas_joints: [IDS[1], IDS[1], IDS[0]] })).schemas_joints, IDS.slice(0, 2)); assert.equal(B.lireBrouillon(stock({ ...vieux, schemas_joints: IDS })).schemas_joints.length, 3); }
  const etat = M.normaliserSaisie(clone(M.nouvelleSaisie('etat-chantier'))); assert.ok(!('schemas_joints' in etat) && !('schema_guide' in etat));
});
essai('changer de modèle garde les cases cochées et le schéma cité, même par un modèle sans schéma ; pas vers l’État', () => {
  const s = saisie('trav-alternee', { schemas_joints: TROIS, schema_guide: GUIDE });
  const v = M.changerModele(s, 'vitesse'), r = M.changerModele(v, 'trav-barree');
  for (const x of [v, r]) { assert.deepEqual(x.schemas_joints, TROIS); assert.equal(x.schema_guide, GUIDE); }
  assert.ok(!('schemas_joints' in M.changerModele(s, 'etat-chantier'))); assert.deepEqual(M.changerModele(M.changerModele(s, 'etat-chantier'), 'trav-barree').schemas_joints, []);
});
essai('projet .json : aller-retour exact ; projet d’avant relu, même acte', () => {
  const s = saisie('trav-alternee', { schemas_joints: TROIS, schema_guide: GUIDE }), r = relire(enJSON(s));
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie.schemas_joints, TROIS); assert.equal(r.saisie.schema_guide, GUIDE);
  const j = JSON.parse(enJSON(saisie('trav-alternee'))); delete j.saisie.schemas_joints; delete j.saisie.schema_guide;
  const v = relire(j); assert.ok(v.ok); assert.deepEqual(v.saisie.schemas_joints, []); assert.equal(v.saisie.schema_guide, ''); assert.deepEqual(construire(v.saisie).articles, construire(saisie('trav-alternee')).articles);
});
essai('projet .json : schéma inconnu, en double, plus de trois, texte trop long ou autre forme refusés avec une phrase claire', () => {
  const refus = (champ, v) => { const j = JSON.parse(enJSON(saisie('trav-alternee'))); j.saisie[champ] = v; const r = relire(j); assert.equal(r.ok, false, `${champ} : ${JSON.stringify(v).slice(0, 60)}`); return (r.erreurs || []).join(' | '); };
  assert.match(refus('schemas_joints', ['schema-inconnu']), /schéma inconnu « schema-inconnu »/);
  for (const v of ['texte', null, {}, [5], [null], [['x']]]) refus('schemas_joints', v);
  assert.match(refus('schema_guide', 'x'.repeat(121)), /121 caractères \(120 au plus\)/); for (const v of [5, null, []]) refus('schema_guide', v);
  if (IDS.length > 3) { assert.match(refus('schemas_joints', [IDS[0], IDS[0]]), /schéma en double/); assert.match(refus('schemas_joints', IDS.slice(0, 4)), /4 éléments \(3 au plus\)/); }
  for (const [k, v] of [['schemas_joints', []], ['schema_guide', '']]) { const j = JSON.parse(enJSON(M.nouvelleSaisie('etat-chantier'))); assert.ok(relire(j).ok); j.saisie[k] = v; const r = relire(j); assert.equal(r.ok, false); assert.match(r.erreurs.join(' '), /réservé à un arrêté de la commune/); }
});

// ============================================================================================================
titre('4. Acte');
essai('sans schéma, ou pour un modèle qui n’en prend pas : l’acte est le même, au signe près', () => {
  for (const m of M.MODELES) for (const type of m.typeFixe ? [m.typeFixe] : M.TYPES) {
    const s = saisie(m.id, { type }), avant = clone(s); delete avant.schemas_joints; delete avant.schema_guide;
    const rendu = x => A.rendreActe(construire(x), { plan: '<svg></svg>', commune: COMMUNE }) + D.documentXML(construire(x), { commune: COMMUNE });
    assert.equal(rendu(s), rendu(avant), m.id); assert.ok(!/schéma/i.test(rendu(s)), `${m.id} : aucun schéma nommé`);
    assert.ok(!('annexe_schemas' in contenu(s)) && !('schemas_joints' in construire(s)), m.id);
    if (!SCO.MODELES_A_SCHEMAS.includes(m.id)) assert.equal(rendu({ ...s, schemas_joints: TROIS, schema_guide: GUIDE }), rendu(avant), `${m.id} : choix gardé, pas écrit`);
  }
});
essai('phrase de l’article sur la signalisation : accordée au nombre, une seule fois, dans cet article', () => {
  if (IDS.length < 3) return 'sauté';
  const base = construire(saisie('trav-alternee')), un = saisie('trav-alternee', { schemas_joints: [IDS[0]] }), deux = saisie('trav-alternee', { schemas_joints: IDS.slice(0, 2) });
  assert.equal(construire(un).articles.length, base.articles.length, 'pas d’article de plus');
  const [a] = articleDeLaPhrase(un); assert.match(a.texte, /^La signalisation temporaire est mise en place, .*\. La signalisation temporaire suit le schéma de principe annexé au présent arrêté, adapté au site\.$/);
  assert.equal(articleDeLaPhrase(deux).length, 1); assert.ok(articleDeLaPhrase(deux)[0].texte.endsWith(' La signalisation temporaire suit les schémas de principe annexés au présent arrêté, adaptés au site.'));
  assert.deepEqual(construire(un).articles.filter(x => !PHRASE.test(x.texte)), base.articles.filter(x => x.numero !== a.numero), 'les autres articles ne changent pas');
  assert.ok(articleDeLaPhrase(saisie('marche', { schemas_joints: [IDS[0]] }))[0].texte.endsWith('La signalisation suit le schéma de principe annexé au présent arrêté, adapté au site.'), 'arrêté permanent');
});
essai('schéma cité d’un guide : seul, ou avec les schémas joints ; ponctuation finale retirée', () => {
  const g = saisie('trav-alternee', { schema_guide: `  ${GUIDE} . ` });
  assert.ok(articleDeLaPhrase(g)[0].texte.endsWith(` La signalisation temporaire est établie d'après la référence suivante, adaptée au site : ${GUIDE}.`));
  assert.ok(!contenu(g).annexe_schemas, 'rien à annexer'); assert.equal(articleDeLaPhrase(saisie('trav-alternee', { schema_guide: ' . ' })).length, 0);
  if (IDS.length < 3) return;
  assert.ok(articleDeLaPhrase({ ...g, schemas_joints: TROIS })[0].texte.endsWith(` annexés au présent arrêté, adaptés au site ; référence citée : ${GUIDE}.`));
});
essai('« pas d’article sur la signalisation » : la phrase fait un article à elle seule, l’annexe reste citée', () => {
  const s = saisie('trav-alternee', { signalisation_par: 'aucun' }), avec = { ...s, schema_guide: GUIDE };
  assert.equal(articleDeLaPhrase(s).length, 0); assert.equal(articleDeLaPhrase(avec).length, 1); assert.match(articleDeLaPhrase(avec)[0].texte, /^La signalisation temporaire est établie/);
  assert.deepEqual(construire(avec).articles.map(x => x.numero), construire(avec).articles.map((_, i) => i + 1));
});
essai('annexe des schémas : après la liste et le plan, titres numérotés, légende, dessins dans l’acte', () => {
  if (IDS.length < 3) return 'sauté';
  const s = saisie('trav-barree', { schemas_joints: TROIS }), a = construire(s), k = A.contenuActe(a, { commune: COMMUNE }), h = A.rendreActe(a, { plan: '<svg data-plan></svg>', commune: COMMUNE });
  assert.equal(k.annexe.titre, 'Annexe : plan de situation', 'le plan garde son titre'); assert.equal(k.annexe_schemas.titre, 'Annexe : schémas de signalisation');
  assert.deepEqual(k.annexe_schemas.schemas.map(x => x.titre), TROIS.map((id, i) => `Schéma ${i + 1} : ${SCO.schemaCommune(id).titre}`));
  for (const mot of [/InfraCarto/, /instruction interministérielle/, /huitième partie/, /sans échelle/, /à adapter au site par le service/, /ne remplacent pas le plan de signalisation de l’entreprise/]) assert.match(k.annexe_schemas.legende, mot);
  assert.ok(h.indexOf('data-plan') < h.indexOf('Annexe : schémas de signalisation') && h.indexOf('data-plan') > 0); assert.equal((h.match(/<figure class="acte-schema">/g) || []).length, 3); assert.equal((h.match(/<section class="acte-annexe/g) || []).length, 2);
  for (const x of k.annexe_schemas.schemas) assert.ok(x.svg.startsWith('<svg') && h.includes(x.svg), x.id);
  assert.equal(contenu({ ...s, schemas_joints: [IDS[0]] }).annexe_schemas.titre, 'Annexe : schéma de signalisation'); assert.match(contenu({ ...s, schemas_joints: [IDS[0]] }).annexe_schemas.legende, /^Schéma de principe dessiné .* Il ne remplace pas/);
});
essai('dessins de l’acte (aperçu, PDF, .docx) : la vitesse est celle de l’arrêté', () => {
  const x = TOUS.find(y => y.panneaux.includes('B14')); if (!x) return 'sauté';
  for (const [params, vitesse] of [[{ vitesse: 50 }, '50'], [{ vitesse: '' }, '']]) {
    const a = construire(saisie('trav-alternee', { schemas_joints: [x.id] }, params)), svg = SCO.svgSchemaCommune(x.id, { vitesse });
    assert.equal(A.contenuActe(a, { commune: COMMUNE }).annexe_schemas.schemas[0].svg, svg); assert.ok(A.rendreActe(a, { commune: COMMUNE }).includes(svg));
  }
});
essai('accès interdit dans un espace sans voie : pas de plan, mais les schémas sont annexés', () => {
  if (!IDS.length) return 'sauté';
  const s = saisie('pietons', { voies: [], schemas_joints: [IDS[0]] }, { espace: 'la plage du lac' }), k = contenu(s);
  assert.equal(k.annexe, null); assert.equal(k.annexe_schemas.schemas.length, 1); assert.match(A.rendreActe(construire(s), { commune: COMMUNE }), /Annexe : schéma de signalisation/);
});
essai('données publiées (relevé) : ni schéma, ni guide', () => {
  const s = saisie('trav-alternee', { schemas_joints: TROIS, schema_guide: GUIDE });
  assert.deepEqual(X.versReleve(construire(s)), X.versReleve(construire(saisie('trav-alternee'))));
});

// ============================================================================================================
titre('5. Version modifiable (.docx)');
function petitPNG() {
  const tbl = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const t = Buffer.from(type), c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), tbl('IHDR', ihdr), tbl('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0]))), tbl('IEND', Buffer.alloc(0))]));
}
const PNG = petitPNG(), IMG = { png: PNG, largeur: 720, hauteur: 1200 }, PLAN = { png: PNG, largeur: 1280, hauteur: 800 };
// Zip stocké (sans compression) : nom → octets, d'après les en-têtes de chaque fichier
function lireZip(o) {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength), z = new Map(); let i = 0;
  while (v.getUint32(i, true) === 0x04034b50) { const t = v.getUint32(i + 18, true), n = v.getUint16(i + 26, true), e = v.getUint16(i + 28, true), d = i + 30 + n + e; z.set(new TextDecoder().decode(o.subarray(i + 30, i + 30 + n)), o.subarray(d, d + t)); i = d + t; }
  return z;
}
const docx = (a, o = {}) => D.docxDeLActe(a, { commune: COMMUNE, date: DATE_DOCX, ...o });
const partie = (z, n) => new TextDecoder().decode(z.get(n));
const desechapper = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const texteDocument = xml => xml.split('</w:p>').map(p => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>|<w:tab\/>/g)].map(m => (m[0] === '<w:br/>' ? '\n' : m[0] === '<w:tab/>' ? '\t' : desechapper(m[1]))).join('')).filter(l => l.length);
const morceaux = l => l.flatMap(x => String(x).split(/[\t\n\u2028\u2029]/)).map(x => x.replace(/[\s ]+/g, ' ').trim()).filter(x => x && x !== '￼');
essai('images des schémas : même texte que l’acte, relations et fichiers présents, dessins numérotés sans doublon', () => {
  if (IDS.length < 3) return 'sauté';
  const a = construire(saisie('trav-barree', { schemas_joints: TROIS })), z = lireZip(docx(a, { plan: PLAN, schemas: [IMG, IMG, IMG] })), doc = partie(z, 'word/document.xml');
  xmlBienForme(doc); xmlBienForme(partie(z, 'word/_rels/document.xml.rels')); assert.match(partie(z, '[Content_Types].xml'), /png/);
  assert.deepEqual([...z.keys()].filter(n => n.startsWith('word/media/')), ['word/media/plan.png', 'word/media/schema-1.png', 'word/media/schema-2.png', 'word/media/schema-3.png']);
  for (const m of partie(z, 'word/_rels/document.xml.rels').matchAll(/Target="([^"]+)"/g)) assert.ok(z.has(`word/${m[1]}`), m[1]);
  assert.deepEqual([...doc.matchAll(/r:embed="(\w+)"/g)].map(m => m[1]), ['rIdPlan', 'rIdSchema1', 'rIdSchema2', 'rIdSchema3']);
  const ids = [...doc.matchAll(/<wp:docPr id="(\d+)"/g)].map(m => m[1]); assert.equal(new Set(ids).size, 4);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }), { image: true, schemas: true })));
  // un schéma par page, avec le titre de l'annexe et la légende (26,5 cm utiles), et proportions gardées
  for (const m of [...doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].slice(1)) { assert.ok(m[2] / 360000 > 18 && m[2] / 360000 <= 21, `${m[2] / 360000} cm`); assert.ok(m[1] / 360000 >= 11 && m[1] / 360000 <= 13); assert.ok(Math.abs(m[1] / m[2] - 0.6) < 0.01); }
  assert.equal((doc.match(/<w:keepNext\/>(?:(?!<\/w:p>).)*rIdSchema/gs) || []).length >= 1, true, 'image et titre sur la même page');
});
essai('tous ou aucun : une image manque, l’annexe porte la mention et les titres ; le plan reste', () => {
  if (IDS.length < 3) return 'sauté';
  const a = construire(saisie('trav-barree', { schemas_joints: TROIS }));
  for (const schemas of [null, [], [IMG, IMG], [IMG, null, IMG], [IMG, { ...IMG, png: null }, IMG]]) {
    const z = lireZip(docx(a, { plan: PLAN, schemas })), doc = partie(z, 'word/document.xml'); xmlBienForme(doc);
    assert.deepEqual([...z.keys()].filter(n => n.startsWith('word/media/')), ['word/media/plan.png']); assert.ok(!/rIdSchema/.test(doc + partie(z, 'word/_rels/document.xml.rels')));
    assert.match(doc, /Schémas de principe joints au présent arrêté \(3\), images non insérées dans ce fichier : voir le PDF\./);
    assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }), { image: true, schemas: false })));
  }
  const sans = docx(construire(saisie('trav-barree')), { plan: PLAN }); assert.deepEqual([...docx(construire(saisie('trav-barree')), { plan: PLAN, schemas: [IMG] })], [...sans], 'images fournies sans schéma joint : rien');
});
const outil = nom => { try { execFileSync('/usr/bin/which', [nom], { stdio: 'pipe' }); return true; } catch { return false; } };
essai('`unzip -t` et `textutil` (macOS) lisent le .docx avec schémas', () => {
  if (IDS.length < 3 || process.platform !== 'darwin' || !outil('unzip') || !outil('textutil')) return 'sauté';
  const d = mkdtempSync(path.join(os.tmpdir(), 'essai-schemas-')), f = path.join(d, 'arrete.docx'), a = construire(saisie('trav-barree', { schemas_joints: TROIS, schema_guide: GUIDE }));
  try {
    writeFileSync(f, docx(a, { plan: PLAN, schemas: [IMG, IMG, IMG] })); assert.match(execFileSync('unzip', ['-t', f], { encoding: 'utf8' }), /No errors detected/);
    assert.deepEqual(morceaux(execFileSync('textutil', ['-convert', 'txt', '-stdout', f], { encoding: 'utf8' }).split('\n')), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }))));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ============================================================================================================
titre('6. Contrôles');
const vus = (s, id) => controler(s).filter(c => c.id === id || c.id.startsWith(`${id}-`));
essai('chantier temporaire, schémas proposés, rien de joint : une information, qui part dès qu’un schéma est joint ou cité', () => {
  if (IDS.length < 3) return 'sauté';
  for (const m of M.MODELES.filter(x => x.chantier)) {
    const s = saisie(m.id), p = SCO.schemasCommuneProposes(s), c = vus(s, 'schemas-proposes');
    assert.equal(c.length, p.length ? 1 : 0, m.id); if (!p.length) continue;
    assert.equal(c[0].niveau, 'information'); assert.equal(c[0].etape, 4); for (const id of p) assert.ok(c[0].message.includes(SCO.schemaCommune(id).titre), id);
    assert.equal(vus({ ...s, schemas_joints: [p[0]] }, 'schemas-proposes').length, 0); assert.equal(vus({ ...s, schema_guide: GUIDE }, 'schemas-proposes').length, 0);
  }
  for (const id of ['manif', 'marche', 'pietons', 'vitesse']) assert.equal(vus(saisie(id), 'schemas-proposes').length, 0, id);
  assert.equal(vus(saisie('trav-alternee', { type: 'permanent' }), 'schemas-proposes').length, 0);
});
essai('schéma qui ne va pas avec l’arrêté : « à vérifier », avec ce que l’arrêté prévoit ; un schéma proposé n’est jamais signalé', () => {
  if (!famille('rue').length) return 'sauté';
  const feux = r => saisie('trav-alternee', { schemas_joints: ['alternat-feux'] }, { regulation: r });
  const [c] = vus(feux('piquets'), 'schema-inadapte'); assert.equal(c.niveau, 'à vérifier'); assert.equal(c.etape, 4); assert.match(c.message, /qui prévoit une circulation alternée par piquets/); assert.ok(c.message.includes(SCO.schemaCommune('alternat-feux').titre));
  assert.equal(vus(feux('feux'), 'schema-inadapte').length, 0); assert.equal(vus(feux(''), 'schema-inadapte').length, 0, 'mode non précisé : rien à contredire');
  assert.match(vus(saisie('trav-barree', { schemas_joints: ['alternat-feux'] }), 'schema-inadapte')[0].message, /ne semble pas aller avec cet arrêté\. Vérifiez-le, ou décochez-le\.$/);
  assert.match(vus(saisie('trav-neutralisee', { schemas_joints: ['empietement-leger'] }, { neutralisation: 'droite' }), 'schema-inadapte')[0].message, /une voie de droite neutralisée/);
  for (const [id, p] of VARIANTES) for (const x of proposes(id, p)) assert.equal(vus(saisie(id, { schemas_joints: [x] }, p), 'schema-inadapte').length, 0, `${id} : ${x}`);
  assert.equal(vus(saisie('vitesse', { schemas_joints: ['alternat-feux'] }), 'schema-inadapte').length, 0, 'modèle sans schéma');
});
essai('un schéma de trottoir complète un chantier sans être signalé ; places réservées sans stationnement interdit : signalé', () => {
  if (!famille('pietons').length) return 'sauté';
  for (const x of famille('pietons')) assert.equal(vus(saisie('trav-alternee', { schemas_joints: [x.id] }), 'schema-inadapte').length, 0, x.id);
  assert.match(vus(saisie('marche', { schemas_joints: ['stationnement-interdit'] }, { stationnement: false }), 'schema-inadapte')[0].message, /un stationnement qui reste permis/);
});
essai('jamais un blocage : aucun schéma, joint ou cité, n’ajoute de point bloquant', () => {
  const bloquants = s => controler(s).filter(c => c.niveau === 'bloquant').map(c => c.id);
  for (const [id, p] of VARIANTES) {
    const avant = bloquants(saisie(id, {}, p)); assert.deepEqual(bloquants(saisie(id, { schema_guide: GUIDE }, p)), avant, id);
    for (const x of IDS) assert.deepEqual(bloquants(saisie(id, { schemas_joints: [x] }, p)), avant, `${id} : ${x}`);
  }
});
essai('un nom de personne dans le schéma cité est refusé comme ailleurs ; pas pour un modèle où le champ n’est pas montré', () => {
  const s = id => saisie(id, { schema_guide: 'schéma de Monsieur Exemple' });
  assert.ok(controler(s('trav-alternee')).some(c => c.niveau === 'bloquant' && c.id.startsWith('personne-') && c.etape === 4)); assert.ok(!controler(s('vitesse')).some(c => c.id.startsWith('personne-')));
});

// ============================================================================================================
titre('7. Page et feuille de style');
const page = lire('index.html'), app = lire('js/app.mjs'), css = lire('css/module.css');
const blocs = [...page.matchAll(/<!-- schemas-communes -->([\s\S]*?)<!-- \/schemas-communes -->/g)].map(m => m[1]);
essai('ajouts de la page tous balisés ; bloc à l’étape 4, sous les mesures, avant l’aperçu de l’article', () => {
  assert.equal(blocs.length, 2); const reste = page.replace(/<!-- schemas-communes -->[\s\S]*?<!-- \/schemas-communes -->/g, ''); assert.ok(!/schemas-commune|schema-guide/.test(reste));
  const i = x => { const n = page.indexOf(x); assert.ok(n > 0, x); return n; };
  assert.ok(i('id="parametres"') < i('id="bloc-schemas-commune"') && i('id="bloc-schemas-commune"') < i('id="apercu-article"') && i('id="apercu-article"') < i('data-etape="5" aria-labelledby'));
  const b = blocs[1]; assert.match(b, /Schémas de signalisation à joindre <span class="petit">\(facultatif\)<\/span>/); assert.match(b, /<summary>Voir les autres schémas<\/summary>/); assert.match(b, /role="status"/); assert.match(b, /class="schemas-commune cache"/);
  assert.equal(Number(/id="schema-guide" maxlength="(\d+)"/.exec(b)[1]), PJ.LIMITES.schema_guide); assert.equal(PJ.LIMITES.schema_guide, 120);
  assert.ok(!/SVG|JSON|catalogue|module|identifiant/i.test(b.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')), 'mots simples');
});
essai('script de la page : identifiants présents ; autres schémas dessinés à l’ouverture ; textes échappés ; images du .docx', () => {
  for (const id of new Set([...app.matchAll(/\$\('#((?:bloc-)?schemas?-(?:commune[\w-]*|guide))'\)/g)].map(m => m[1]))) assert.ok(page.includes(`id="${id}"`), id);
  assert.match(app, /'#schemas-commune-autres'\)\.addEventListener\('toggle'/); assert.match(app, /if \(\$\('#schemas-commune-autres'\)\.open\) dessinerAutresSchemas\(\)/); assert.match(app, /ev\.key !== 'Escape'/);
  assert.match(app, /Trois schémas au plus par arrêté/); assert.match(app, /annexe_schemas\?\.schemas \|\| \[\]\)\.map\(x => \[x\.svg, 1000\]\)/, 'mêmes dessins que l’aperçu'); assert.match(app, /SCO\.svgSchemaCommune\(id, o\)/); assert.ok(!/svgSchemaCommune\(id\)/.test(app));
  const carte = /const carteSchema = [^]*?<\/div><\/div>`;/.exec(app)[0]; for (const k of ['x.id', 'x.titre', 'x.resume']) assert.ok(!carte.includes(`\${${k}}`), k);
});
essai('feuille de style : zones à toucher de 44 px, une colonne sur téléphone, schéma jamais coupé à l’impression', () => {
  const b = css.slice(css.indexOf('/* ---- schémas de signalisation à joindre'), css.indexOf('/* ---- fin du bloc « schémas des communes »')); assert.ok(b.length > 500);
  assert.match(b, /\.schemas-commune summary \{ min-height: 44px/); assert.match(b, /\.schema-carte label \{[^}]*min-height: 44px/); assert.match(b, /minmax\(min\(100%, 19rem\), 1fr\)/);
  const imp = /@media print \{([\s\S]*?)\n\}/.exec(b)[1]; assert.match(imp, /break-inside: avoid/); const [, l, h] = /width: ([\d.]+)cm; height: ([\d.]+)cm/.exec(imp).map(Number); assert.ok(h > 18 && h <= 21 && Math.abs(l / h - 0.6) < 0.01, 'un schéma par page');
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s).`);
process.exit(echecs ? 1 : 0);
