// Essais de la charte commune (site/commun/charte.css, site/commun/charte.js), sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-charte.mjs
//
//  1. Une seule source : les icônes, le menu et la liste des outils ne vivent que dans charte.js.
//  2. Couleurs : les fichiers communs n'emploient que les jetons de la charte ; textes lisibles (contraste de 4,5).
//  3. Écriture : ni capitales forcées, ni texte sous 12 px, champs de 16 px au téléphone.
//  4. « Gratuit » : jamais sur les projets (InfraPlanning, agents IA).
//  5. Pages passées à la charte (class="ch-page") : même en-tête, même bandeau, même nom que la ligne de l'accueil.
//     Une page y entre d'elle-même dès qu'elle prend l'en-tête commun ; la liste de celles qui restent s'affiche à la fin.
//  6. Page principale (Données, Documentation, Applications, agents IA, mentions) : ni classe de l'ancien habillage, ni
//     pastille numérotée, ni icône d'une autre bibliothèque ; chaque classe employée est définie.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), SITE = path.join(RACINE, 'site');
const lire = (...f) => readFileSync(path.join(SITE, ...f), 'utf8'), nu = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const CSS = lire('commun/charte.css'), JS = lire('commun/charte.js'), HTML = lire('index.html');
const C = await import(pathToFileURL(path.join(SITE, 'accueil/accueil-calcul.mjs')).href), CALCUL = lire('accueil/accueil-calcul.mjs');

// charte.js dans une page vide : on ne lit que ses listes.
const page = { currentScript: { src: 'https://site.exemple/commun/charte.js' }, baseURI: 'https://site.exemple/', readyState: 'complete', querySelectorAll: () => [], addEventListener() {} };
const bac = { document: page, location: { pathname: '/' }, URL, addEventListener() {}, localStorage: { getItem: () => null } }; bac.window = bac;
vm.runInNewContext(JS, bac);
const { MENU, OUTILS, FAMILLE } = bac.InfraCarto;

let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').slice(0, 12).join('\n         ')); }
}

console.log('1. Une seule source');
essai('chaque ligne de l’accueil a son icône, et la tuile de sa famille', () => {
  for (const x of [...C.OBJETS, ...C.AUTRES_DONNEES]) assert.equal(FAMILLE[x.id], 'donnee', x.id);
  for (const x of C.DOCUMENTATION) assert.equal(FAMILLE[x.id], 'document', x.id);
  for (const x of OUTILS) assert.equal(FAMILLE[x.id], 'appli', x.id);
  assert.equal(FAMILLE.inventaire, 'releve');
  for (const x of ['donnees', 'documentation', 'applications']) assert.ok(FAMILLE[x], x);
  for (const m of HTML.matchAll(/data-ch-(?:tuile|icone)="([^"]+)"/g)) assert.ok(FAMILLE[m[1]], `index.html : ${m[1]}`);
});
essai('icônes : un nom, un dessin ; les noms d’avant la charte mènent à une icône qui existe', () => {
  const noms = [...JS.slice(JS.indexOf('const FAMILLES'), JS.indexOf('const ANCIENS')).matchAll(/(?:^|[\s{,])([a-z_]+|'[a-z-]+'): ?['`]/g)].map((m) => m[1].replace(/'/g, ''));
  assert.equal(new Set(noms).size, noms.length, noms.filter((n, i) => noms.indexOf(n) !== i).join()); assert.equal(noms.length, Object.keys(FAMILLE).length);
  const anciens = Object.fromEntries([.../const ANCIENS = \{([^}]*)\}/.exec(JS)[1].matchAll(/([\w-]+): '([\w-]+)'/g)].map((m) => [m[1], m[2]]));
  for (const [a, n] of Object.entries(anciens)) assert.ok(FAMILLE[n] && !FAMILLE[a], a);
  for (const dossier of [...readdirSync(path.join(SITE, 'modules')).map((d) => `modules/${d}/js`), 'mobile', 'accueil', 'commun']) {
    if (!existsSync(path.join(SITE, dossier))) continue;
    for (const f of readdirSync(path.join(SITE, dossier)).filter((x) => /\.m?js$/.test(x))) for (const m of lire(dossier, f).matchAll(/\b(?:icone|tuile)\('([a-z_-]+)'/g)) assert.ok(FAMILLE[m[1]] || anciens[m[1]], `${dossier}/${f} : ${m[1]}`);
  }
});
essai('la barre du téléphone, l’accueil et la documentation prennent les icônes et les listes à charte.js', () => {
  for (const f of ['commun/mobile.js', 'mobile/site-mobile.mjs', 'accueil/accueil.mjs']) assert.doesNotMatch(lire(f), /<svg|<path|'path'|['"`]M ?\d/, `${f} : pas de dessin à lui`);
  const m = lire('commun/mobile.js'); assert.match(m, /charte\.OUTILS/); assert.match(m, /\{ MENU \}/); assert.doesNotMatch(m, /modules\/(aot|arretes|materiel|infratrafic|debroussaillement|publication-arretes)\//);
});
essai('menu : cinq entrées, des rubriques qui existent', () => {
  assert.equal(MENU.map((m) => m.nom).join(' | '), 'Données | Documentation | Applications | Agents IA | Qui sommes-nous');
  for (const m of MENU) assert.ok(HTML.includes(`id="${m.href.slice(1)}"`), m.href);
});
essai('un outil porte le même nom à l’accueil et dans « Plus » ; son dossier existe ; « maquette » dite des deux côtés', () => {
  // L'accueil parle à la collectivité choisie : « votre domaine public », « vos arrêtés ».
  const sans = (t) => t.replace(/^Vos arrêtés/, 'Arrêtés').replace('de votre domaine', 'du domaine');
  for (const x of OUTILS) {
    const lignes = [...CALCUL.matchAll(new RegExp(`id: '${x.id}', nom: '([^']+)'(, maquette: true)?`, 'g'))]; assert.ok(lignes.length, x.id);
    for (const l of lignes) { assert.equal(sans(l[1]), x.nom); assert.equal(!!l[2], !!x.maquette, `${x.id} : maquette`); }
    assert.ok(existsSync(path.join(SITE, x.href.endsWith('/') ? `${x.href}index.html` : x.href)), x.href);
  }
});
essai('page Applications : les mêmes outils et les mêmes noms qu’à l’accueil ; les projets disent « pas encore disponible »', () => {
  const i = HTML.indexOf('id="outils-gratuits"'), liste = HTML.slice(i, HTML.indexOf('</ul>', i));
  const lignes = [...liste.matchAll(/<li><a href="([^"]+)" data-outil="([\w-]+)"[^>]*><span data-ch-tuile="([\w-]+)"><\/span><span><span class="rb-nom">([^<]+)<\/span>( <em class="rb-essai">([^<]+)<\/em>)?/g)].map((m) => ({ href: m[1], id: m[2], tuile: m[3], nom: m[4], marque: m[6] }));
  assert.equal(lignes.length, (liste.match(/<li>/g) || []).length); assert.deepEqual(lignes.map((l) => l.id).sort(), [...OUTILS.map((o) => o.id), 'terrain'].sort());
  for (const o of OUTILS) { const l = lignes.find((x) => x.id === o.id); assert.equal(l.nom, o.nom); assert.equal(l.href, o.href); assert.equal(l.tuile, o.id); assert.equal(l.marque, o.maquette ? 'maquette' : undefined, o.id); }
  const projet = (de, a) => { const d = HTML.indexOf(de); assert.ok(d > 0, de); return HTML.slice(d, HTML.indexOf(a, d)); };
  assert.match(projet('<div class="ch-bloc rb-projet">', '</section>'), /pas encore disponible/); assert.match(projet('id="pilier-ia"', '</section>'), /pas encore disponible/);
});
essai('charte.js : ni réseau, ni HTML injecté ; il ne lit que la collectivité retenue', () => {
  assert.doesNotMatch(JS, /fetch\(|XMLHttpRequest|sendBeacon|innerHTML|insertAdjacentHTML|setItem/); assert.deepEqual([...JS.matchAll(/getItem\('([^']+)'\)/g)].map((m) => m[1]), ['infrabox_collectivite']);
});

console.log('2. Couleurs');
const JETONS = Object.fromEntries([...nu(CSS).matchAll(/(--ch-[\w-]+): (#[0-9a-f]{3,6});/g)].map((m) => [m[1], m[2]]));
essai('aucune couleur en dehors des jetons (sauf blanc, et noir à l’impression)', () => {
  assert.ok(Object.keys(JETONS).length >= 20);
  for (const f of ['commun/charte.css', 'commun/mobile.css', 'accueil/accueil.css', 'mobile/site-mobile.css', 'rubriques/rubriques.css']) {
    const t = nu(lire(f)).replace(/--ch-[\w-]+: #[0-9a-f]+;/g, '');
    for (const b of t.matchAll(/\{([^{}]*)\}/g)) for (const m of b[1].matchAll(/(#[0-9a-fA-F]{3,8})\b/g)) assert.ok(['#fff', '#000'].includes(m[1]), `${f} : ${m[1]}`);
    for (const m of t.matchAll(/rgba?\((\d+), ?(\d+), ?(\d+)/g)) assert.ok(['15,23,42', '255,255,255'].includes(m.slice(1).join()), `${f} : ${m[0]}`);
    for (const m of t.matchAll(/var\((--ch-[\w-]+)/g)) assert.ok(CSS.includes(`${m[1]}:`), `${f} : ${m[1]} n’existe pas`);
    for (const b of t.matchAll(/\{([^{}]*)\}/g)) assert.doesNotMatch(b[1], /emeraude|ambre|: *(green|orange|purple|violet|red)\b/, f);
  }
  for (const f of ['commun/charte.js', 'commun/mobile.js', 'mobile/site-mobile.mjs', 'accueil/accueil.mjs']) assert.doesNotMatch(lire(f), /['"\s:](#[0-9a-fA-F]{6}|rgba?\()/, f);
});
essai('textes lisibles : contraste de 4,5 au moins', () => {
  const lum = (h) => { const [r, g, b] = (h.length === 4 ? [...h.slice(1)].map((x) => x + x) : h.slice(1).match(/../g)).map((x) => parseInt(x, 16) / 255).map((v) => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
  const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); }, j = (n) => (n[0] === '#' ? n : JETONS[`--ch-${n}`]);
  const COUPLES = { '#fff': ['nuit', 'ciel-700', 'ciel-800', 'gris-500', 'gris-600', 'gris-700', 'brun', 'rouge', 'vert'], nuit: ['#fff', 'jaune', 'ciel-300', 'gris-300', 'gris-200'], 'nuit-2': ['#fff'], jaune: ['nuit'], 'jaune-100': ['nuit', 'gris-600', 'brun'], 'ciel-100': ['ciel-800', 'nuit'], 'ciel-50': ['nuit', 'ciel-800', 'gris-600'], 'gris-50': ['nuit', 'ciel-700', 'gris-600'], 'brun-100': ['brun', 'nuit'], 'rouge-50': ['rouge', 'nuit'], 'vert-50': ['vert', 'nuit'] };
  for (const [fond, textes] of Object.entries(COUPLES)) for (const t of textes) { assert.ok(j(fond) && j(t), `${fond} / ${t}`); assert.ok(rapport(j(fond), j(t)) >= 4.5, `${t} sur ${fond} : ${rapport(j(fond), j(t)).toFixed(2)}`); }
});

console.log('3. Écriture');
essai('ni capitales forcées, ni lettres espacées, ni texte sous 12 px ; champs de 16 px au téléphone', () => {
  for (const f of ['commun/charte.css', 'commun/mobile.css', 'accueil/accueil.css', 'mobile/site-mobile.css', 'rubriques/rubriques.css']) {
    const t = nu(lire(f)); assert.doesNotMatch(t.replace(/::first-letter \{[^}]*\}/g, ''), /text-transform: uppercase|letter-spacing: \.\d/, f);
    for (const m of t.matchAll(/font(?:-size)?:[^;{}]*?\b([\d.]+)px/g)) assert.ok(+m[1] >= 12, `${f} : ${m[0]}`);
  }
  assert.match(nu(CSS), /\.ch-champ[^{]*\{[^}]*(?:font-size: 16px|font: [^;]*16px)/);
});

console.log('4. « Gratuit »');
essai('jamais sur InfraPlanning ni sur les agents IA', () => {
  for (const id of ['ib-maquette-planning', 'pilier-ia']) { const i = HTML.indexOf(`id="${id}"`), j = HTML.indexOf('</section>', i); assert.ok(i > 0 && j > i, id); assert.doesNotMatch(HTML.slice(i, j), /gratuit/i, id); }
  assert.ok(!OUTILS.some((o) => /planning|\bIA\b/i.test(o.nom))); assert.ok(HTML.includes('<p class="acc-gratuit">Gratuit</p>'));
});

console.log('5. Pages passées à la charte');
const pages = OUTILS.map((o) => ({ ...o, fichier: o.href.endsWith('/') ? `${o.href}index.html` : o.href })).map((o) => ({ ...o, html: lire(o.fichier) }));
const faites = pages.filter((p) => p.html.includes('class="ch-page"')), texte = (h) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
essai(`même en-tête, même bandeau, même nom (${faites.map((p) => p.id).join(', ')})`, () => {
  assert.ok(faites.some((p) => p.id === 'materiel'));
  for (const p of faites) {
    const e = /<header class="ch-page">([\s\S]*?)<\/header>\s*<script src="\.\.\/\.\.\/commun\/charte\.js"><\/script>/.exec(p.html); assert.ok(e, `${p.id} : l’en-tête, puis charte.js juste après, sans defer`);
    assert.match(e[1], /<div class="ch-tete" data-ch-menu="applications"><\/div>/, p.id); assert.ok(e[1].includes(`data-ch-tuile="${p.id}"`), `${p.id} : sa tuile`);
    const h1 = [...p.html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)]; assert.equal(h1.length, 1, `${p.id} : un seul h1`);
    assert.equal(texte(h1[0][1].replace(/<span class="ch-maquette">[^<]*<\/span>/, '')), p.nom, `${p.id} : le titre est le nom de l’outil`);
    assert.equal(/<span class="ch-maquette">maquette<\/span>/.test(h1[0][1]), !!p.maquette, `${p.id} : « maquette »`);
    assert.ok(/<title>([^<]*)<\/title>/.exec(p.html)[1].startsWith(p.nom), `${p.id} : <title>`);
    assert.match(e[1], /data-ch-gratuit="[a-zé][^"]*[^."]"/, `${p.id} : « Gratuit », sa condition en minuscule et sans point`); assert.doesNotMatch(texte(e[1]), /gratuit/i, `${p.id} : « Gratuit » une seule fois`);
    assert.ok(p.html.includes('commun/mobile.css') && p.html.includes('data-ib-navigation'), `${p.id} : la feuille et la barre communes`);
  }
});
const reste = pages.filter((p) => !faites.includes(p)).map((p) => p.fichier);
if (reste.length) console.log('  (pas encore passées à la charte : ' + reste.join(', ') + ')');

console.log('6. Page principale');
const CORPS = HTML.slice(HTML.indexOf('<body')).replace(/<body[^>]*>/, ''), RUBRIQUES = lire('rubriques/rubriques.css'), RESEAU = lire('accueil/reseau-carte.mjs');
essai('plus de couleur, d’ombre ni d’arrondi de Tailwind, ni pastille ①…⑧, ni icône hors de charte.js', () => {
  for (const [nom, t] of [['index.html', CORPS], ['reseau-carte.mjs', RESEAU], ['site-mobile.mjs', lire('mobile/site-mobile.mjs')]]) {
    for (const m of t.matchAll(/class(?:Name)?=\\?["'`]([^"'`]*)/g)) assert.doesNotMatch(m[1], /(?:^|[\s:])(?:bg|text|border|ring|from|via|to|divide|accent)-(?:slate|gray|sky|blue|indigo|violet|purple|fuchsia|rose|red|orange|amber|yellow|lime|emerald|green|teal|cyan|white|black)|(?:^|\s)(?:shadow|rounded|uppercase|tracking|font-mono)\b/, `${nom} : ${m[1].slice(0, 90)}`);
    assert.doesNotMatch(t, /\bfa-[a-z]|font-?awesome/i, nom); assert.doesNotMatch(t, /[\u2460-\u2473]/, nom);
  }
});
essai('IC("…") et TUILE("…") : des icônes de charte.js', () => {
  const noms = [...HTML.matchAll(/\b(?:IC|TUILE)\(["']([a-z_-]+)["']\)/g)].map((m) => m[1]); assert.ok(noms.length > 20, String(noms.length));
  for (const n of noms) assert.ok(FAMILLE[n], n);
});
essai('rubriques.css : rien d’imposé (!important), pas une classe inutile', () => {
  assert.doesNotMatch(nu(RUBRIQUES), /!important/);
  const sources = HTML + RESEAU + ['mobile/site-mobile.mjs', 'accueil/accueil.mjs', 'commun/objets-en-clair.js'].map((f) => lire(f)).join('');
  for (const m of new Set([...nu(RUBRIQUES).matchAll(/\.(rb-[a-z0-9-]+)/g)].map((x) => x[1]))) assert.match(sources, new RegExp(`\\b${m}\\b`), m);
});
essai('la carte de France des guides : une seule couleur, celle de ce qui se clique', () => {
  const i = HTML.indexOf('function renderGuidesMap'), f = HTML.slice(i, HTML.indexOf('\n        }\n', i)); assert.ok(i > 0);
  assert.deepEqual([...new Set([...f.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()))].filter((c) => !Object.values(JETONS).includes(c)), []);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
