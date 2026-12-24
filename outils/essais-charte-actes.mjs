// Essais de la charte sur les modules qui produisent ou montrent des actes : rédiger un arrêté (publication-arretes),
// rédiger une AOT et sa carte (aot), arrêtés sur une carte (arretes). Sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-charte-actes.mjs
//
//  1. Même en-tête partout, plus rien des anciennes classes (le nom, la tuile et « Gratuit » : outils/essais-charte.mjs).
//  2. Couleurs : seulement les jetons « --ch- » ; exceptions, l'acte, l'impression et les couleurs des cartes.
//  3. Écriture : rien sous 13 px (sauf l'acte et la mention du fond de carte), champs de 16 px.
//  4. L'acte ne change pas avec la page : les règles dont il hérite sont celles d'avant la charte.
//  5. Le PDF est « à faire relire, puis à signer », jamais « prêt à signer ».
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULES = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'site', 'modules');
const lire = (...f) => readFileSync(path.join(MODULES, ...f), 'utf8'), nu = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const CHARTE = nu(lire('..', 'commun', 'charte.css')), MOBILE = nu(lire('..', 'commun', 'mobile.css'));
const PAGES = ['publication-arretes/index.html', 'aot/index.html', 'aot/carte.html', 'arretes/index.html'];
const FEUILLES = ['publication-arretes/css/module.css', 'aot/css/module.css', 'aot/css/carte.css', 'arretes/css/module.css', 'arretes/css/terrain.css'];
const SCRIPTS = ['publication-arretes', 'aot', 'arretes'].flatMap((m) => readdirSync(path.join(MODULES, m, 'js')).filter((f) => f.endsWith('.mjs')).map((f) => `${m}/js/${f}`));
const css = Object.fromEntries(FEUILLES.map((f) => [f, nu(lire(f))])), code = Object.fromEntries([...PAGES, ...SCRIPTS].map((f) => [f, lire(f)]));

/** Règles à plat : { sel, corps, media } ; les blocs @media sont ouverts, @page gardé tel quel. */
function regles(t) {
  const l = [], media = []; let debut = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '{') { const sel = t.slice(debut, i).trim(); if (/^@(media|supports)/.test(sel)) { media.push(sel); debut = i + 1; } else { const f = t.indexOf('}', i); l.push({ sel, corps: t.slice(i + 1, f).trim(), media: media.join(' ') }); i = f; debut = f + 1; } }
    else if (t[i] === '}') { media.pop(); debut = i + 1; }
  }
  return l;
}
const acte = (r) => /print/.test(r.media) || /^@page/.test(r.sel) || r.sel.split(',').every((s) => /\.(acte|feuille)\b/.test(s));

let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').slice(0, 12).join('\n         ')); }
}

console.log('1. En-tête et classes');
essai('les quatre pages ont l’en-tête commun, la page au cadre, et la bande « Maquette » quand c’en est une', () => {
  for (const f of PAGES) {
    const h = code[f]; assert.ok(h.includes('<header class="ch-page">'), f); assert.match(h, /<main id="principal" class="ch-cadre">/, f);
    assert.equal(/<details class="ch-avertit"><summary class="ch-cadre"><b>Maquette<span class="long"> de démonstration<\/span> — aucune valeur juridique\.<\/b>/.test(h), h.includes('class="ch-maquette"'), f);
    for (const m of h.matchAll(/<h2 class="ch-bloc-titre"[^>]*>/g)) assert.match(m[0], /id="t/, f);
  }
});
essai('plus rien des anciens boutons, cartes, alertes et bandeaux, ni dans les pages ni dans les scripts', () => {
  const ANCIENS = /(?<![\w-])(?:bouton (?:principal|secondaire)|petit-bouton|carte-section|alerte (?:orange|rouge|verte|bleue)|bandeau-(?:maquette|aide)|ib-entete-compacte|sous-titre|badge (?:haute|moyenne|basse|arrete|echeance))(?![\w-])/;
  for (const [f, t] of Object.entries(code)) for (const m of t.matchAll(/class(?:Name)?\s*[=:]\s*(["'`])([\s\S]*?)\1/g)) assert.doesNotMatch(m[2], ANCIENS, f);
  for (const [f, t] of Object.entries(css)) assert.doesNotMatch(t, /(?<=^|[\s,(])\.(?:bouton|alerte|carte-section|entete|marque|bandeau-maquette|bandeau-aide|badge)(?![\w-])|--(?:ardoise|ciel|emeraude|orange|rouge)-/, f);
});
essai('chaque classe et chaque jeton « ch- » employés existent dans la charte', () => {
  for (const [f, t] of Object.entries(code)) for (const m of t.matchAll(/class(?:Name)?\s*[=:]\s*(["'`])([\s\S]*?)\1/g)) for (const c of m[2].match(/(?<![\w-])ch-[\w-]+/g) || []) assert.ok(new RegExp(`\\.${c}(?![\\w-])`).test(CHARTE + MOBILE), `${f} : ${c}`);
  for (const [f, t] of Object.entries(css)) for (const m of t.matchAll(/var\((--ch-[\w-]+)/g)) assert.ok(CHARTE.includes(`${m[1]}:`), `${f} : ${m[1]}`);
});
essai('un seul bouton principal par étape ou par bloc', () => {
  for (const f of PAGES) for (const b of code[f].split(/(?=<section |<aside |<div class="navigation")/)) assert.ok((b.match(/class="ch-b1"/g) || []).length <= 1, `${f} : ${b.slice(0, 80)}`);
});

console.log('2. Couleurs');
essai('aucune couleur en dehors des jetons (sauf l’acte, l’impression et les couleurs des cartes)', () => {
  for (const [f, t] of Object.entries(css)) for (const r of regles(t)) {
    if (acte(r)) continue;
    const corps = r.sel === ':root' ? r.corps.replace(/--(?:carte|etat)-[a-z]+: #[0-9a-f]{6};/g, '') : r.corps;
    for (const m of corps.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) assert.equal(m[0], '#fff', `${f} : ${r.sel} ${m[0]}`);
    for (const m of corps.matchAll(/rgba?\((\d+), ?(\d+), ?(\d+)/g)) assert.ok(['15,23,42', '0,0,0'].includes(m.slice(1).join()), `${f} : ${r.sel} ${m[0]}`);
    assert.doesNotMatch(corps, /: *(?:green|orange|purple|violet|red|blue|yellow)\b/, `${f} : ${r.sel}`);
  }
});
essai('l’état d’un arrêté a, dans la liste, la couleur qu’il a sur la carte', () => {
  const c = Object.fromEntries([...code['arretes/js/app.mjs'].matchAll(/\[ETATS\.([A-Z_]+)\]: '(#[0-9a-f]{6})'/g)].map((m) => [m[1], m[2]]));
  for (const [e, v] of Object.entries({ VIVANT: 'vivant', INCONNU: 'inconnu', ECHU_PRESUME: 'presume', ECHU: 'echu' })) assert.ok(css['arretes/css/module.css'].includes(`--etat-${v}: ${c[e]};`), e);
});

console.log('3. Écriture');
essai('rien sous 13 px, ni capitales forcées ; champs de 16 px', () => {
  for (const [f, t] of Object.entries(css)) for (const r of regles(t)) {
    if (acte(r) || /leaflet-control-attribution|\.repere-ab/.test(r.sel)) continue;
    for (const m of r.corps.matchAll(/font(?:-size)?:[^;]*?\b([\d.]+)(px|rem|em)\b/g)) assert.ok(+m[1] * (m[2] === 'px' ? 1 : 16) >= 13, `${f} : ${r.sel} ${m[0]}`);
    assert.doesNotMatch(r.corps, /text-transform: uppercase/, `${f} : ${r.sel}`);
  }
  for (const f of ['publication-arretes/css/module.css', 'arretes/css/module.css']) assert.match(css[f], /(?:^|\n)input:not\([^{]*\{[^}]*min-height: 44px;[^}]*font: 400 16px/, f);
});

console.log('4. L’acte');
essai('les règles des balises dont l’acte hérite (marges, corps des titres, interligne) sont celles d’avant la charte', () => {
  const r = regles(css['publication-arretes/css/module.css']).filter((x) => !x.media), de = (s) => r.filter((x) => x.sel === s).map((x) => x.corps);
  assert.deepEqual(de('*'), ['box-sizing: border-box;']);
  assert.match(de('body')[0], /line-height: 1\.45; font-size: 15px;/);
  assert.deepEqual(de('h1'), ['font-size: 1.35rem; margin: 0;']);
  assert.deepEqual(de('h2'), ['font-size: 1.1rem; margin: 0 0 .75rem; display: flex; align-items: center; gap: .5rem;']);
  assert.deepEqual(de('h3'), ['font-size: 1rem; margin: 1.25rem 0 .5rem;']);
  // aucune autre règle de balise nue ne doit atteindre l'acte : les textes de la page passent par des classes
  for (const f of ['publication-arretes/css/module.css', 'aot/css/module.css']) for (const x of regles(css[f])) for (const s of x.sel.split(/,(?![^(]*\))/)) assert.doesNotMatch(s.trim(), /^(?:p|ul|ol|li|table|t[hdr]|strong|em|a|img|svg|span|div|section|dl|dt|dd)$/, `${f} : ${s}`);
});
essai('les scripts qui écrivent l’acte ne portent aucune classe de la charte', () => {
  for (const f of ['publication-arretes/js/geo.mjs', 'publication-arretes/js/docx.mjs', 'publication-arretes/js/impression.mjs', 'aot/js/acte.mjs', 'aot/js/docx.mjs']) assert.doesNotMatch(code[f] ?? lire(f), /\bch-[a-z]|--ch-/, f);
});

console.log('5. Textes');
essai('le PDF est « à faire relire, puis à signer », dans la page et dans le parcours du service routier', () => {
  assert.match(code['publication-arretes/index.html'], /le PDF à faire relire, puis à signer/); assert.match(code['publication-arretes/js/app.mjs'], /le PDF à faire relire, puis à signer/);
  for (const [f, t] of Object.entries(code)) assert.doesNotMatch(t, /prêt à signer/, f);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
