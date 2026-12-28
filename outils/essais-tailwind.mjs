// Essais de Tailwind compilé au build (passe mobile, lot 5, T9, 17/12/2026).
// Lancer depuis la racine du dépôt :  node outils/essais-tailwind.mjs
// (la partie 3 demande les paquets installés : npm install ; sans eux, elle est sautée et le dit).
//
//  1. Le build : package.json (Tailwind épinglé, script « build » = CSS puis objets OSM), netlify.toml (npm run build),
//     configuration (balaie les .html, .js et .mjs de site/, modules compris ; ni thème ni greffon, comme le CDN).
//  2. La page : plus de script du CDN dans l'en-tête ; la feuille compilée est la dernière de l'en-tête (là où le CDN
//     posait la sienne : même ordre des règles) ; sans elle, repli sur le CDN à la même version.
//  3. La couverture : chaque classe vue dans la page pendant les passes de captures du lot 5, avec le CDN
//     (outils/tailwind-classes-vues.json, 51 pages et leurs états), a ses règles dans la feuille compilée, à l'identique.
//  4. Aucune classe fabriquée par morceaux (« "bg-" + couleur », `text-${x}`) : Tailwind ne la trouverait pas.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
const lire = (...p) => readFileSync(path.join(RACINE, ...p), 'utf8');
let reussis = 0, echecs = 0, sautes = 0;
const file = [];
const essai = (nom, f) => file.push({ nom, f });
const sauter = (nom, pourquoi) => file.push({ nom, saut: pourquoi });

const PKG = JSON.parse(lire('package.json'));
const VERSION = PKG.devDependencies?.tailwindcss;
const INDEX = lire('site', 'index.html');
const TETE = INDEX.slice(0, INDEX.indexOf('</head>'));

// ── 1. Le build ──
essai('Tailwind épinglé à la version du CDN d’avant (3.4.17), en dépendance de build', () => {
  assert.equal(VERSION, '3.4.17');
  assert.ok(!PKG.dependencies?.tailwindcss, 'pas dans les dépendances des fonctions');
});
essai('script « build » : le CSS d’abord, puis les objets OSM, les parcelles publiques, les arrêtés de DiaLog et l’image d’aperçu ; netlify.toml le lance', () => {
  assert.match(PKG.scripts['construire:css'], /^tailwindcss -c outils\/build\/tailwind\.config\.cjs -i outils\/build\/tailwind\.entree\.css -o site\/commun\/tailwind\.css$/);
  assert.equal(PKG.scripts.build, 'npm run construire:css && bash outils/build/recuperer_objets_osm.sh && bash outils/build/recuperer_parcelles_publiques.sh && bash outils/build/recuperer_arretes_dialog.sh && node outils/build/adresse_apercu.mjs');
  assert.match(lire('netlify.toml'), /^\s*command = "npm run build"$/m);
  assert.match(lire('netlify.toml'), /^\s*publish = "site"$/m);
});
essai('entrée : exactement ce que compilait le CDN (base, components, utilities)', () => {
  const e = lire('outils', 'build', 'tailwind.entree.css').replace(/\/\*[\s\S]*?\*\//g, '').trim().split(/\s*\n\s*/);
  assert.deepEqual(e, ['@tailwind base;', '@tailwind components;', '@tailwind utilities;']);
});
const require = createRequire(import.meta.url);
const CONFIG = require(path.join(RACINE, 'outils', 'build', 'tailwind.config.cjs'));
essai('configuration : .html, .js et .mjs de site/ (modules compris), ni thème ni greffon', () => {
  assert.equal(CONFIG.content.relative, true);
  assert.ok(CONFIG.content.files.includes('../../site/**/*.{html,js,mjs}'));
  for (const f of CONFIG.content.files.filter(f => f.startsWith('!'))) assert.match(f, /donnees|\/lib\/|pyodide/, f);
  assert.deepEqual(CONFIG.theme, { extend: {} });
  assert.deepEqual(CONFIG.plugins, []);
  assert.ok(!('important' in CONFIG) && !('prefix' in CONFIG) && !('darkMode' in CONFIG) && !('corePlugins' in CONFIG));
});
essai('la feuille compilée reste hors Git (produite au build)', () => {
  assert.match(lire('.gitignore'), /^site\/commun\/tailwind\.css$/m);
});

// ── 2. La page ──
essai('plus de script du CDN dans l’en-tête (hors le repli)', () => {
  assert.ok(!/<script[^>]*src="https:\/\/cdn\.tailwindcss\.com/.test(INDEX));
  assert.ok(!/tailwind\.config\s*=/.test(INDEX), 'aucune configuration déclarée dans la page');
});
essai('feuille compilée en dernier dans l’en-tête (après les <style> et les autres feuilles)', () => {
  const liens = [...TETE.matchAll(/<link [^>]*rel="stylesheet"[^>]*>/g)];
  assert.match(liens.at(-1)[0], /href="commun\/tailwind\.css"/);
  assert.ok(TETE.lastIndexOf('</style>') < liens.at(-1).index);
});
essai('repli sur le CDN, à la même version, si la feuille manque (copie servie sans build)', () => {
  const lien = TETE.match(/<link [^>]*href="commun\/tailwind\.css"[^>]*>/)[0];
  const repli = lien.match(/onerror="([^"]*)"/)?.[1] || '';
  assert.ok(repli.includes(`https://cdn.tailwindcss.com/${VERSION}`), repli);
  assert.match(repli, /this\.onerror=null/);
  assert.match(repli, /document\.head\.appendChild/);
});
essai('mentions légales : ni Tailwind ni Font Awesome parmi les services tiers, ni dans la page', () => {
  assert.match(INDEX, /la page charge des ressources depuis des services tiers \(Leaflet via unpkg, tuiles Plan IGN de la Géoplateforme\)/);
  assert.doesNotMatch(INDEX, /cdnjs|font-?awesome|\bfa-[a-z]/i);
});

// ── 4. Classes fabriquées par morceaux ──
const fichiers = (d) => readdirSync(d).flatMap(n => { const p = path.join(d, n); return statSync(p).isDirectory() ? (['donnees', 'lib', 'pyodide', 'roues', 'exemple'].includes(n) ? [] : fichiers(p)) : [p]; });
const SOURCES = fichiers(SITE).filter(f => /\.(html|m?js)$/.test(f));
essai('aucune classe de Tailwind écrite par morceaux dans site/', () => {
  const PREF = '(?:bg|text|border|ring|from|via|to|fill|stroke|divide|outline|shadow|accent|decoration|placeholder|caret|grid-cols|col-span|gap|p[xytrbl]?|m[xytrbl]?|w|h)';
  const morceaux = new RegExp(`(?:["'\`]${PREF}-["'\`]\\s*\\+)|(?:[\\s"'\`]${PREF}-\\$\\{)`);
  const trouves = SOURCES.flatMap(f => readFileSync(f, 'utf8').split('\n').map((l, i) => [f, i + 1, l]).filter(([, , l]) => morceaux.test(l)))
    .map(([f, n, l]) => `${path.relative(RACINE, f)}:${n} ${l.trim().slice(0, 100)}`);
  assert.deepEqual(trouves, []);
});

// ── 3. Couverture (paquets installés) ──
const VUES = path.join(RACINE, 'outils', 'tailwind-classes-vues.json');
let tailwind = null, postcss = null;
try { tailwind = require('tailwindcss'); postcss = require('postcss'); } catch { /* paquets absents */ }
if (!tailwind) sauter('couverture des classes vues dans la page', 'tailwindcss non installé (npm install)');
else {
  const compiler = async (content) => (await postcss([tailwind({ ...CONFIG, content })]).process('@tailwind base;@tailwind components;@tailwind utilities;', { from: undefined })).css;
  // Règles d'une feuille : sélecteur (et requête média) → déclarations, sans espaces
  const regles = (css) => {
    const m = new Map(); const pile = [];
    postcss.parse(css).walkRules(r => {
      const media = []; for (let p = r.parent; p && p.type !== 'root'; p = p.parent) if (p.type === 'atrule') media.unshift(`@${p.name} ${p.params}`);
      m.set(`${media.join(' ')} ${r.selector}`.trim(), r.nodes.filter(d => d.type === 'decl').map(d => `${d.prop}:${d.value}${d.important ? '!' : ''}`).join(';'));
    });
    return m;
  };
  let complete = null;
  file.push({ nom: 'la feuille se compile (configuration du build)', f: async () => {
    complete = regles(await compiler({ relative: true, files: CONFIG.content.files.map(f => f.startsWith('!') ? '!' + path.join(RACINE, 'outils', 'build', f.slice(1)) : path.join(RACINE, 'outils', 'build', f)) }));
    assert.ok(complete.size > 300, `${complete.size} règles`);
    assert.ok(complete.has('.hidden') && complete.has('.bg-sky-600'));
  } });
  if (!existsSync(VUES)) sauter('couverture des classes vues dans la page', 'outils/tailwind-classes-vues.json absent');
  else file.push({ nom: 'chaque classe vue dans la page (passes du lot 5, CDN) a ses règles, identiques, dans la feuille compilée', f: async () => {
    assert.ok(complete, 'feuille non compilée');
    const vues = JSON.parse(readFileSync(VUES, 'utf8'));
    assert.ok(vues.classes.length > 500, `${vues.classes.length} classes`);
    const attendu = regles(await compiler([{ raw: vues.classes.join(' '), extension: 'html' }]));
    const manquent = [...attendu].filter(([k, v]) => complete.get(k) !== v).map(([k]) => k);
    assert.deepEqual(manquent, []);
  } });
}

for (const e of file) {
  if (e.saut) { sautes++; console.log(`  saut ${e.nom} (${e.saut})`); continue; }
  try { await e.f(); reussis++; console.log(`  ok   ${e.nom}`); }
  catch (err) { echecs++; console.log(`  ÉCHEC ${e.nom}\n       ${String(err && err.stack || err).split('\n').slice(0, 6).join('\n       ')}`); }
}
console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
