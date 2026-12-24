// Essais des en-têtes de cache et des icônes (passe mobile, lot 5, T10 et T8, 17/12/2026), sans dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-cache-et-icones.mjs
//
//  1. netlify.toml : règles d'avant gardées ; cache d'un an seulement sur des dossiers qui portent leur version.
//  2. Ces fichiers n'ont pas changé sous le même nom (empreintes de outils/build/cache-long.json) : un navigateur qui les
//     garde un an ne verrait pas le changement. Nouvelle version = nouveau dossier (et nouvelle règle, nouvelles
//     empreintes : node outils/essais-cache-et-icones.mjs --noter).
//  3. Les pages et le Worker d'InfraTrafic pointent vers ces dossiers, qui existent.
//  4. Icônes : favicon (ICO 16, 32, 48 et SVG), apple-touch-icon 180 × 180 opaque, manifeste et ses icônes, liens dans
//     chaque page.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
const lire = (...p) => readFileSync(path.join(RACINE, ...p), 'utf8');
const EMPREINTES = path.join(RACINE, 'outils', 'build', 'cache-long.json');
let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}

// Règles [[headers]] de netlify.toml : { for, valeurs }
const TOML = lire('netlify.toml');
const REGLES = TOML.split(/^\[\[headers\]\]\s*$/m).slice(1).map(b => ({
  for: b.match(/^\s*for = "([^"]+)"/m)?.[1],
  valeurs: Object.fromEntries([...b.split(/^\[(?!headers\.values\])/m)[0].matchAll(/^\s*([A-Za-z-]+) = "([^"]*)"$/gm)].filter(m => m[1] !== 'for').map(m => [m[1], m[2]])),
}));
const maxAge = (r) => Number((r.valeurs['Cache-Control'] || '').match(/max-age=(\d+)/)?.[1] || 0);
const LONGUES = REGLES.filter(r => maxAge(r) > 86400);
const dossierDe = (r) => path.join(SITE, r.for.replace(/\/\*$/, ''));
const fichiers = (d) => readdirSync(d).flatMap(n => { const p = path.join(d, n); return statSync(p).isDirectory() ? fichiers(p) : [p]; });
const sha256 = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const empreintesActuelles = () => Object.fromEntries(LONGUES.flatMap(r => fichiers(dossierDe(r))).filter(f => !f.endsWith('.DS_Store'))
  .map(f => [path.relative(SITE, f), sha256(f)]).sort(([a], [b]) => a.localeCompare(b)));

if (process.argv.includes('--noter')) {
  writeFileSync(EMPREINTES, JSON.stringify({ note: 'Fichiers gardés un an par les navigateurs (netlify.toml) : leur contenu ne doit jamais changer sous le même nom. Produit par node outils/essais-cache-et-icones.mjs --noter', fichiers: empreintesActuelles() }, null, 1) + '\n');
  console.log(`empreintes notées : ${path.relative(RACINE, EMPREINTES)}`);
}

console.log('1. netlify.toml');
essai('en-tête « FICHIER COMMUN » et règles d’avant gardées (objets OSM, API)', () => {
  assert.match(TOML, /^# FICHIER COMMUN/);
  const objets = REGLES.find(r => r.for === '/donnees/objets/*');
  assert.equal(objets?.valeurs['Cache-Control'], 'public, max-age=86400, must-revalidate');
  assert.equal(REGLES.find(r => r.for === '/donnees/parcelles-publiques/*')?.valeurs['Cache-Control'], 'public, max-age=86400, must-revalidate');
  const api = REGLES.find(r => r.for === '/api/*');
  assert.equal(api?.valeurs['X-Content-Type-Options'], 'nosniff');
  assert.equal(api?.valeurs['Referrer-Policy'], 'no-referrer');
  assert.match(TOML, /^\[functions\]\s*\n\s*node_bundler = "esbuild"/m);
});
essai('cache d’un an (immutable) sur Pyodide, GEOS, proj4, Leaflet et les roues d’InfraTrafic', () => {
  const attendus = ['/modules/infratrafic/pyodide/314.0.8/*', '/modules/infratrafic/roues/*', '/modules/debroussaillement/lib/geos-wasm-3.1.1/*',
    '/modules/debroussaillement/lib/proj4-2.23.0/*', ...['arretes', 'debroussaillement', 'infratrafic', 'publication-arretes'].map(m => `/modules/${m}/lib/leaflet-1.9.4/*`)];
  assert.deepEqual(LONGUES.map(r => r.for).sort(), attendus.sort());
  for (const r of LONGUES) assert.equal(r.valeurs['Cache-Control'], 'public, max-age=31536000, immutable', r.for);
});
essai('chaque fichier gardé un an porte sa version dans son chemin (dossier ou nom)', () => {
  for (const r of LONGUES) {
    const d = dossierDe(r);
    assert.ok(existsSync(d) && fichiers(d).length, `${r.for} : dossier absent ou vide`);
    const versionDossier = /(?:-|\/)\d+\.\d+(?:\.\d+)*(?:\/|$)/.test(r.for.replace(/\/\*$/, '/'));
    for (const f of fichiers(d)) if (!f.endsWith('.DS_Store')) assert.ok(versionDossier || /-\d+(?:\.\d+)+-[^/]*\.whl$/.test(f), `${path.relative(SITE, f)} : pas de version dans le chemin`);
  }
});
essai('rien d’autre en cache long : pages, scripts des modules, feuille Tailwind (même nom à chaque build)', () => {
  const couvert = (url) => LONGUES.some(r => url.startsWith(r.for.replace(/\*$/, '')));
  for (const u of ['/index.html', '/commun/tailwind.css', '/commun/mobile.js', '/mobile/site-mobile.mjs', '/modules/infratrafic/js/calcul-worker.mjs',
    '/modules/infratrafic/js/empreintes.mjs', '/modules/arretes/index.html', '/modules/debroussaillement/js/calcul-worker.js', '/manifest.webmanifest', '/favicon.ico'])
    assert.ok(!couvert(u), u);
});

console.log('2. Contenu inchangé sous le même nom');
essai('empreintes des fichiers gardés un an = celles notées (outils/build/cache-long.json)', () => {
  assert.ok(existsSync(EMPREINTES), 'empreintes non notées : node outils/essais-cache-et-icones.mjs --noter');
  const notees = JSON.parse(readFileSync(EMPREINTES, 'utf8')).fichiers;
  const actuelles = empreintesActuelles();
  const changes = Object.keys(actuelles).filter(f => notees[f] && notees[f] !== actuelles[f]);
  assert.deepEqual(changes, [], 'fichier changé sous le même nom : mettre la nouvelle version dans un nouveau dossier');
  assert.deepEqual(Object.keys(actuelles).filter(f => !notees[f]), [], 'fichier nouveau sous une règle de cache long : le noter (--noter)');
  assert.deepEqual(Object.keys(notees).filter(f => !actuelles[f]), [], 'fichier noté absent');
});

console.log('3. Chemins');
essai('les quatre modules chargent Leaflet depuis lib/leaflet-1.9.4/, qui existe', () => {
  for (const m of ['arretes', 'debroussaillement', 'infratrafic', 'publication-arretes']) {
    const h = lire('site', 'modules', m, 'index.html');
    assert.match(h, /<link rel="stylesheet" href="lib\/leaflet-1\.9\.4\/leaflet\.css">/, m);
    assert.match(h, /<script src="lib\/leaflet-1\.9\.4\/leaflet\.js"><\/script>/, m);
    assert.ok(!/lib\/leaflet\//.test(h), `${m} : ancien chemin`);
    for (const f of ['leaflet.js', 'leaflet.css', 'images/layers.png', 'images/marker-icon.png']) assert.ok(existsSync(path.join(SITE, 'modules', m, 'lib', 'leaflet-1.9.4', f)), `${m} ${f}`);
    assert.ok(!existsSync(path.join(SITE, 'modules', m, 'lib', 'leaflet')), `${m} : ancien dossier`);
  }
});
essai('débroussaillement : GEOS et proj4 importés depuis leurs dossiers versionnés', () => {
  const D = path.join(SITE, 'modules', 'debroussaillement');
  for (const f of ['js/calcul-worker.js', 'js/moteur.js', 'outils/essais.mjs', 'outils/banc-node.mjs']) {
    const t = readFileSync(path.join(D, f), 'utf8');
    assert.ok(!/lib\/geos-wasm\/|lib\/proj4\//.test(t), f);
    for (const [, p] of t.matchAll(/from '(\.\.\/lib\/[^']+)'/g)) assert.ok(existsSync(path.join(D, 'js', p)), `${f} : ${p}`);
  }
});
essai('InfraTrafic : le Worker prend Pyodide dans pyodide/<version>/, dossier présent et complet', () => {
  const v = lire('site', 'modules', 'infratrafic', 'js', 'noyau.mjs').match(/VERSION_PYODIDE = "([\d.]+)"/)[1];
  assert.match(lire('site', 'modules', 'infratrafic', 'js', 'calcul-worker.mjs'), /\{ nom: "site", url: base \+ "pyodide\/" \+ N\.VERSION_PYODIDE \+ "\/" \}/);
  const d = path.join(SITE, 'modules', 'infratrafic', 'pyodide', v);
  for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) assert.ok(existsSync(path.join(d, f)), f);
  assert.deepEqual(readdirSync(path.join(SITE, 'modules', 'infratrafic', 'pyodide')).filter(n => !n.startsWith('.')), [v], 'un seul dossier, celui de la version');
});

console.log('4. Icônes');
const png = (f) => { const b = readFileSync(path.join(SITE, f)); assert.equal(b.subarray(1, 4).toString(), 'PNG', f); return { l: b.readUInt32BE(16), h: b.readUInt32BE(20), couleur: b[25] }; };
essai('favicon.ico : 16, 32 et 48 px ; favicon.svg : dessin seul (ni texte, ni script, ni lien)', () => {
  const b = readFileSync(path.join(SITE, 'favicon.ico'));
  assert.equal(b.readUInt16LE(0), 0); assert.equal(b.readUInt16LE(2), 1);
  const n = b.readUInt16LE(4);
  const tailles = Array.from({ length: n }, (_, i) => b[6 + 16 * i] || 256).sort((x, y) => x - y);
  assert.deepEqual(tailles, [16, 32, 48]);
  const s = readFileSync(path.join(SITE, 'favicon.svg'), 'utf8');
  assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100">/);
  assert.ok(!/<text|<script|href=|on\w+=/.test(s));
  assert.match(s, /fill="#0284c7"/, 'bleu du logo (sky-600)');
  assert.match(s, /fill="#fde047"/, 'repère de carte jaune');
});
essai('apple-touch-icon.png : 180 × 180, opaque (iOS arrondit lui-même les coins)', () => {
  const p = png('apple-touch-icon.png');
  assert.deepEqual([p.l, p.h], [180, 180]);
  assert.equal(p.couleur, 2, 'RVB sans transparence');
});
essai('manifeste : JSON valide, icônes présentes à la bonne taille, accueil comme départ, sans mode application', () => {
  const m = JSON.parse(readFileSync(path.join(SITE, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.short_name, 'InfraCarto'); assert.equal(m.lang, 'fr'); assert.equal(m.start_url, '/');
  assert.equal(m.display, 'browser', 'l’icône ouvre le navigateur, comme un favori (pas de fenêtre sans barre d’adresse)');
  assert.equal(m.theme_color, '#ffffff');
  for (const i of m.icons) {
    assert.ok(existsSync(path.join(SITE, i.src)), i.src);
    if (i.type === 'image/png') { const p = png(i.src.slice(1)); assert.equal(`${p.l}x${p.h}`, i.sizes, i.src); }
  }
  assert.ok(m.icons.some(i => i.purpose === 'maskable'), 'icône masquable (Android)');
});
essai('liens dans chaque page : favicon, apple-touch-icon, theme-color ; manifeste sur l’accueil seulement', () => {
  const pages = { 'index.html': '', ...Object.fromEntries(['arretes', 'debroussaillement', 'infratrafic', 'publication-arretes', 'aot', 'materiel'].map(m => [`modules/${m}/index.html`, '../../'])) };
  for (const [p, pre] of Object.entries(pages)) {
    const h = readFileSync(path.join(SITE, p), 'utf8'); const tete = h.slice(0, h.indexOf('</head>'));
    assert.ok(tete.includes(`<link rel="icon" href="${pre}favicon.ico" sizes="32x32">`), p);
    assert.ok(tete.includes(`<link rel="icon" href="${pre}favicon.svg" type="image/svg+xml">`), p);
    assert.ok(tete.includes(`<link rel="apple-touch-icon" href="${pre}apple-touch-icon.png">`), p);
    // Bleu nuit, comme l'en-tête commun ; blanc tant qu'un module garde son en-tête blanc
    assert.ok(tete.includes(`<meta name="theme-color" content="${/class="ch-(page|tete)/.test(h) ? '#0f172a' : '#ffffff'}">`), p);
    assert.equal(tete.includes('rel="manifest"'), p === 'index.html', p);
  }
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
