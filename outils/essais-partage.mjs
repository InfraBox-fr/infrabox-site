// Essais du lien à envoyer à un collègue : l'adresse d'une commune, son aperçu, son image, le bouton. Sans navigateur ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-partage.mjs   (Node ≥ 22.18 : types des .mts retirés, registerHooks)
//
//  1. Adresses et textes : une adresse propre et unique par commune, le courriel, aucun paramètre qui trace.
//  2. La page (netlify/functions/partage-page.mts) : balises, passage à l'accueil avec et sans script, codes inconnus, rien de recopié.
//  3. Les chiffres : ceux de l'accueil, pour toutes les communes ; jamais de zéro ; OpenStreetMap cité quand il le faut.
//  4. L'image (partage-image.mts) : tous les noms tiennent et ont leurs lettres ; le PNG, si @resvg/resvg-wasm est installé.
//  5. L'accueil : balises, image générale, adresse posée au build, bouton, fichiers embarqués, rien d'interne.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../site/accueil/accueil-calcul.mjs';
import * as P from '../site/accueil/partage.mjs';
import { textes as textesVoirie } from '../site/accueil/voirie-comptee.mjs';
import { enAdresseEntiere } from './build/adresse_apercu.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), RESVG = existsSync(path.join(RACINE, 'node_modules', '@resvg', 'resvg-wasm', 'index_bg.wasm'));
// Le magasin de Netlify ne sert pas ici.
registerHooks({ resolve: (s, c, suite) => (s === '@netlify/blobs' ? { url: 'data:text/javascript,export const getStore = () => null;', shortCircuit: true } : suite(s, c)) });
const S = await import('../netlify/lib/partage.mts'), D = await import('../netlify/lib/partage-image.mts');
const page = await import('../netlify/functions/partage-page.mts'), image = await import('../netlify/functions/partage-image.mts');

const lire = (...p) => readFileSync(path.join(RACINE, ...p), 'utf8'), json = (...p) => JSON.parse(lire(...p));
const HTML = lire('site', 'index.html'), MJS = lire('site', 'accueil', 'accueil.mjs'), CSS = lire('site', 'accueil', 'accueil.css'), MODULE = lire('site', 'accueil', 'partage.mjs'), TOML = lire('netlify.toml');
const COMMUNES = Object.assign({}, ...readdirSync(path.join(RACINE, 'site', 'accueil', 'donnees', 'territoires')).map((f) => json('site', 'accueil', 'donnees', 'territoires', f).communes)), CODES = Object.keys(COMMUNES);
let reussis = 0, echecs = 0, sautes = 0;
async function essai(nom, f) {
  try { if (await f() === 'saute') { sautes++; console.log(`  --   ${nom} (sauté : npm install --no-package-lock)`); } else { reussis++; console.log(`  ok   ${nom}`); } }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
const SITE = 'https://site.exemple', demander = (f, chemin, options) => f.default(new Request(SITE + chemin, options)), nu = (s) => s.replace(/\u00a0/g, ' ');
const decoder = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)), meta = (h, nom) => { const m = new RegExp(`<meta (?:property|name)="${nom}" content="([^"]*)">`).exec(h); return m && nu(decoder(m[1])); };

console.log('1. Adresses et textes');
await essai('une adresse par commune, en minuscules, sans accent ni signe ; 34 875 communes, 34 875 adresses', () => {
  const vues = new Set(CODES.map((c) => P.cheminCommune(c, COMMUNES[c])));
  assert.equal(vues.size, CODES.length); for (const v of vues) assert.match(v, /^\/commune\/(\d{5}|2[AB]\d{3})-[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(P.cheminCommune('84089', 'Pertuis'), '/commune/84089-pertuis'); assert.equal(P.cheminCommune('94038', 'L\'Haÿ-les-Roses'), '/commune/94038-l-hay-les-roses');
});
await essai('collectivités et réseaux : leur adresse d’aujourd’hui ; rien pour toute la France ni pour une commune sans code', () => {
  assert.equal(P.adressePartage({ type: 'commune', code: '84089', nom: 'Pertuis' }, SITE), `${SITE}/commune/84089-pertuis`);
  assert.equal(P.adressePartage({ type: 'departement', code: '84', nom: 'Vaucluse' }, SITE), `${SITE}/#departement=84`); assert.equal(P.adressePartage({ type: 'dir', code: 'dir-mediterranee', nom: 'DIR Méditerranée' }, SITE), `${SITE}/#dir=dir-mediterranee`);
  for (const c of [C.PARTOUT, { type: 'commune', code: null, nom: 'Lieu-dit' }, null]) assert.equal(P.adressePartage(c, SITE), null);
});
await essai('courriel : sans destinataire, accents et sauts de ligne lisibles ; aucun paramètre qui dise qui a partagé', () => {
  const c = { type: 'commune', code: '29019', nom: 'Brest' }, url = P.adressePartage(c, SITE), m = P.courriel(c, url), corps = nu(decodeURIComponent(/&body=(.*)$/.exec(m)[1]));
  assert.ok(m.startsWith('mailto:?subject=Brest%20sur%20InfraCarto&body=')); assert.ok(corps.includes('la page « Brest »') && corps.includes(`\r\n\r\n${url}\r\n`)); assert.ok(!/[?&]/.test(url));
  const t = P.messagePartage(c, url); assert.equal(t.url, url); assert.ok(!t.text.includes('http'), 'le téléphone ajoute l’adresse'); assert.match(t.text, /^Brest sur InfraCarto\u00a0: .*Gratuit\.$/);
});

console.log('2. La page d’une commune');
await essai('Pertuis : titre, phrase, adresses entières prises dans la requête, image 1200 × 630', async () => {
  const r = await demander(page, '/commune/84089-pertuis'), h = await r.text(), a = await S.apercuDe('84089');
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8'); assert.ok(h.length < 4000);
  assert.equal(meta(h, 'og:title'), 'Pertuis (84) : les données de votre commune, en deux clics'); assert.ok(!meta(h, 'og:title').includes('InfraCarto'), 'le nom du site va dans og:site_name'); assert.equal(meta(h, 'og:site_name'), 'InfraCarto');
  assert.equal(meta(h, 'og:url'), `${SITE}/commune/84089-pertuis`); assert.equal(meta(h, 'og:image'), SITE + a.image); assert.equal(meta(h, 'twitter:image'), SITE + a.image); assert.equal(meta(h, 'twitter:card'), 'summary_large_image');
  assert.equal(meta(h, 'og:image:width') + meta(h, 'og:image:height'), '1200630'); assert.ok(meta(h, 'og:image:alt').includes('© contributeurs OpenStreetMap')); assert.ok(meta(h, 'og:description').endsWith('Gratuit.'));
});
await essai('passage à l’accueil : avec script, sans script, et par un lien', async () => {
  const h = await (await demander(page, '/commune/2A004-ajaccio')).text();
  assert.ok(h.includes('<script>location.replace("/#commune=2A004")</script>')); assert.ok(h.includes('<noscript><meta http-equiv="refresh" content="0;url=/#commune=2A004"></noscript>')); assert.ok(h.includes('<a href="/#commune=2A004">'));
  assert.deepEqual(C.lireAdresse('#commune=2A004'), { type: 'commune', code: '2A004' });
});
await essai('code seul, minuscules, barre finale, paramètres ajoutés : la même page', async () => {
  for (const u of ['/commune/84089', '/commune/84089/', '/commune/84089-pertuis/', '/commune/84089?fbclid=x']) assert.equal(meta(await (await demander(page, u)).text(), 'og:url'), `${SITE}/commune/84089-pertuis`, u);
  assert.equal(meta(await (await demander(page, '/commune/2a004')).text(), 'og:url'), `${SITE}/commune/2A004-ajaccio`);
});
await essai('code inconnu : l’accueil, jamais d’erreur ; nom faux : la bonne adresse', async () => {
  for (const u of ['/commune', '/commune/', '/commune/99999', '/commune/00000-rien', '/commune/abc', '/commune/75101', '/commune/84089/x', '/commune/..%2f..%2fnetlify.toml', '/commune/__proto__', '/commune/%E0%A4%A']) { const r = await demander(page, u); assert.equal(r.status, 302, u); assert.equal(r.headers.get('location'), '/', u); }
  for (const u of ['/commune/84089-paris', '/commune/84089-', '/commune/84089-Pertuis']) assert.equal((await demander(page, u)).headers.get('location'), '/commune/84089-pertuis', u);
});
await essai('rien de l’adresse n’est recopié ; les noms sont protégés', async () => {
  const r = await demander(page, '/commune/84089-%22%3E%3Cscript%3Ealert(1)?a=%3Cimg%3E'); assert.equal(r.headers.get('location'), '/commune/84089-pertuis'); assert.equal(await r.text(), '');
  const h = await (await demander(page, '/commune/84089?zzz=%3Cimg%3E')).text(); assert.ok(!/zzz|<img/.test(h));
  assert.ok((await (await demander(page, '/commune/33103')).text()).includes('<h1>Castelmoron-d&#39;Albret</h1>'));
});
await essai('en-têtes : un seul exemplaire par commune, gardé par le réseau de Netlify ; toujours hors des moteurs de recherche ; HEAD', async () => {
  for (const [f, u] of [[page, '/commune/84089'], [page, '/commune/99999'], [image, '/apercu/99999-1.png']]) { const h = (await demander(f, u)).headers; assert.match(h.get('netlify-cdn-cache-control'), /^public, durable, max-age=\d+$/); assert.equal(h.get('netlify-vary'), 'query=aucun'); assert.equal(h.get('x-robots-tag'), 'noindex, nofollow'); assert.equal(h.get('set-cookie'), null); }
  const r = await demander(page, '/commune/84089', { method: 'HEAD' }); assert.equal(r.status, 200); assert.equal(await r.text(), '');
});

console.log('3. Les chiffres');
const APERCUS = {}; for (const c of CODES) APERCUS[c] = await S.apercuDe(c);
await essai('toutes les communes : trois chiffres au plus, jamais de zéro ni de petit nombre, chacun est sur l’accueil', () => {
  const objets = {}, voirie = {}, parNombre = [0, 0, 0, 0];
  for (const c of CODES) {
    const d = C.depDe(c), a = APERCUS[c]; objets[d] ??= json('site', 'donnees', 'communes', `${d}.json`); voirie[d] ??= existsSync(path.join(RACINE, 'site', 'accueil', 'donnees', 'voirie', `${d}.json`)) ? json('site', 'accueil', 'donnees', 'voirie', `${d}.json`) : {};
    const osm = objets[d][c]?.osm, surLaPage = new Set(C.OBJETS.filter((o) => !o.sansNombre && osm).map((o) => C.compter(osm, o)).filter((n) => n >= 10).map(C.nombreFr)), route = textesVoirie(voirie[d]._meta, voirie[d][c]);
    parNombre[a.chiffres.length]++; assert.ok(a.chiffres.length <= 3, c); assert.equal(a.osm, a.chiffres.some((x) => x.osm), c);
    for (const x of a.chiffres) { assert.ok(!/^0/.test(x.nombre) || /^0,/.test(x.nombre), `${c} ${x.nombre}`); if (x.osm) assert.ok(surLaPage.has(x.nombre), `${c} ${x.nombre}`); else if (x.nom.startsWith('de voirie')) assert.equal(x.nombre, route.longueur, c); else assert.equal(c, '84089'); }
  }
  console.log(`       communes avec 0, 1, 2, 3 chiffres : ${parNombre.join(', ')}`);
});
await essai('Pertuis : l’inventaire de la page (INV_CATALOGUE), les arbres, la voirie ; Brest, Saint-Denis de La Réunion, Rochefourchat', () => {
  const inv = /"84089": \{[\s\S]*?total: (\d+)/.exec(HTML.slice(HTML.indexOf('const INV_CATALOGUE')))[1];
  const de = (c) => APERCUS[c].chiffres.map((x) => nu(`${x.nombre} ${x.nom}`));
  assert.equal(de('84089')[0], `${nu(C.nombreFr(inv))} objets relevés par InfraCarto`); assert.match(de('84089')[1], / arbres$/); assert.match(de('84089')[2], /^\d+,\d km de voirie communale, d’après l’État$/);
  assert.equal(de('29019').length, 3); assert.equal(de('97411').length, 3); assert.ok(!de('97411').some((x) => x.includes('voirie')), 'pas de voirie outre-mer'); assert.ok(APERCUS['26274'].chiffres.length <= 1);
});
await essai('l’adresse de l’image change avec ses chiffres, et seulement alors', async () => {
  assert.match(APERCUS['84089'].image, /^\/apercu\/84089-[0-9a-f]{8}\.png$/); assert.equal((await S.apercuDe('84089')).image, APERCUS['84089'].image); assert.equal(new Set(CODES.map((c) => APERCUS[c].image)).size, CODES.length);
});

console.log('4. L’image');
const LARGEURS = json('netlify', 'polices', 'largeurs.json'), outils = { largeurs: LARGEURS, logo: '' };
await essai('chaque signe des noms, des départements et des textes a sa lettre dans les deux graisses', () => {
  const signes = new Set([...Object.values(COMMUNES), ...Object.values(C.DEPARTEMENTS), ...Object.values(APERCUS).flatMap((a) => a.chiffres.map((x) => x.nombre + x.nom))].join(''));
  for (const s of signes) for (const g of [600, 900]) assert.ok(LARGEURS[g][s] > 0, `« ${s} » manque (outils/apercu/preparer_polices.mjs)`);
});
await essai('toutes les communes : le nom tient en deux lignes au plus, rien ne sort de l’image', () => {
  const large = (s, taille, g) => [...s].reduce((t, c) => t + LARGEURS[g][c], 0) * taille / 1000;
  for (const c of CODES) for (const [, x, y, taille, g, fin, s] of D.svg(APERCUS[c], outils).matchAll(/<text x="([\d.]+)" y="(\d+)" font-family="Inter" font-size="([\d.]+)" font-weight="(\d+)" fill="[^"]+"( text-anchor="end")?>([^<]*)</g)) {
    const l = large(decoder(s), +taille, g); assert.ok(fin ? +x - l > 400 : +x + l <= 1140, `${COMMUNES[c]} : « ${s} »`); assert.ok(+y < 615 && +taille >= 22, `${COMMUNES[c]} : « ${s} »`);
  }
  assert.deepEqual(D.couper('Saint-Remy-en-Bouzemont', (s) => s.length, 14, 2), ['Saint-Remy-en-', 'Bouzemont']); assert.equal(D.couper('Saint-Remy-en-Bouzemont', (s) => s.length, 8, 2), null);
});
await essai('« Gratuit », le nom, et « © contributeurs OpenStreetMap » dès qu’un chiffre en vient, pas sinon', () => {
  for (const c of ['84089', '29019', '26274', '33103', '10057', '97411']) { const t = decoder(D.svg(APERCUS[c], outils)); assert.ok(t.includes('>Gratuit<') && t.includes(`>${APERCUS[c].situation}<`), c); assert.equal(t.includes('© contributeurs OpenStreetMap'), APERCUS[c].osm, c); }
  assert.equal(APERCUS['33103'].osm, false);
});
await essai('PNG de 1200 × 630, bien sous les 600 Ko que demande WhatsApp ; la fonction le sert', async () => {
  if (!RESVG) return 'saute';
  for (const c of ['84089', '51513', '10057']) { const r = await demander(image, APERCUS[c].image), b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(b.toString('latin1', 1, 4), 'PNG'); assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630]); assert.ok(b.length > 20e3 && b.length < 150e3, `${c} : ${b.length}`); }
});
await essai('ancienne adresse d’image : l’image du jour ; commune inconnue : celle du site', async () => {
  assert.equal((await demander(image, '/apercu/84089-00000000.png')).headers.get('location'), APERCUS['84089'].image);
  for (const u of ['/apercu/99999-1.png', '/apercu/', '/apercu/x/y']) assert.equal((await demander(image, u)).headers.get('location'), S.IMAGE_GENERALE, u);
});

await essai('moteur de dessin absent : les fonctions se chargent quand même, et l’image du site prend la place, sans être gardée', async () => {
  assert.ok(!/^import .*resvg/m.test(lire('netlify', 'lib', 'partage-image.mts')), 'chargé au premier dessin seulement');
  if (RESVG) return;
  const dire = console.error; console.error = () => {}; try { const r = await demander(image, APERCUS['84089'].image); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), S.IMAGE_GENERALE); assert.match(r.headers.get('cache-control'), /no-store/); } finally { console.error = dire; }
});

console.log('5. L’accueil');
await essai('balises de l’accueil ; image générale de 1200 × 630, dans le site', () => {
  assert.equal(meta(HTML, 'og:title'), /<title>InfraCarto — ([^<]+)<\/title>/.exec(HTML)[1]); assert.equal(meta(HTML, 'og:image'), S.IMAGE_GENERALE); assert.equal(meta(HTML, 'description'), meta(HTML, 'og:description')); assert.equal(meta(HTML, 'twitter:card'), 'summary_large_image');
  const b = readFileSync(path.join(RACINE, 'site', S.IMAGE_GENERALE)); assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630]); assert.ok(b.length < 150e3);
});
await essai('build : l’adresse de l’image devient entière, rien d’autre ne change ; deux passages ne la doublent pas', () => {
  const h = enAdresseEntiere(HTML, `${SITE}/`); assert.equal(meta(h, 'og:image'), SITE + S.IMAGE_GENERALE); assert.equal(h.length, HTML.length + SITE.length); assert.equal(enAdresseEntiere(h, SITE), h);
});
await essai('le bouton : un seul, caché tant qu’il n’a rien à envoyer, à côté de « Changer » ; branché à chaque collectivité', () => {
  assert.match(HTML, /id="acc-changer">Changer<\/button><button type="button" id="acc-envoyer" aria-expanded="false" hidden>Envoyer<span>&nbsp;à un collègue<\/span><\/button>/);
  assert.match(MJS, /\n  import\('\.\/partage\.mjs'\)\.then\(\(m\) => m\.partager\(c\), \(\) => \{\}\);/, 'chargé avec la première collectivité, jamais avant'); for (const c of ['acc-court', 'acc-envoi']) assert.ok(CSS.includes(`.${c}`) && MODULE.includes(c), c);
});
await essai('les fonctions emportent leurs fichiers ; ils existent', () => {
  for (const nom of ['partage-page', 'partage-image']) {
    const l = JSON.parse(new RegExp(`\\[functions\\."${nom}"\\]\\n  included_files = (\\[[^\\]]*\\])`).exec(TOML)[1]);
    for (const f of l) if (!f.startsWith('node_modules')) assert.ok(f.includes('*') ? readdirSync(path.join(RACINE, path.dirname(f))).length : existsSync(path.join(RACINE, f)), f);
    for (const d of ['site/accueil/donnees/territoires/*.json', 'site/accueil/donnees/voirie/*.json', 'site/donnees/communes/*.json']) assert.ok(l.includes(d), `${nom} ${d}`);
  }
  assert.ok(TOML.includes('"netlify/polices/*", "node_modules/@resvg/resvg-wasm/index_bg.wasm"')); assert.match(json('package.json').dependencies['@resvg/resvg-wasm'], /^\d+\.\d+\.\d+$/, 'version figée');
});
await essai('aucune adresse du site en dur, aucun service extérieur, aucun cookie, licence de la police ; rien d’interne', () => {
  const t = ['site/accueil/partage.mjs', 'netlify/lib/partage.mts', 'netlify/lib/partage-image.mts', 'netlify/functions/partage-page.mts', 'netlify/functions/partage-image.mts', 'outils/apercu/image_generale.mjs', 'outils/apercu/preparer_polices.mjs', 'outils/build/adresse_apercu.mjs'].map((f) => lire(f)).join('\n');
  assert.deepEqual([...new Set(t.match(/https?:\/\/[\w.-]+/g))].filter((u) => u !== 'http://www.w3.org'), []); assert.ok(!/infracarto\.fr|netlify\.app|document\.cookie|localStorage|sendBeacon|fetch\(/.test(t)); assert.ok(!/fondateur|directeur|ergonome|[\w.]+@[\w-]+\.\w/i.test(t));
  assert.ok(lire('netlify', 'polices', 'LICENCE-Inter.txt').includes('SIL OPEN FONT LICENSE'));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
