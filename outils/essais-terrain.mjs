// Essais du prototype « mouvements de terrain » (site/modules/terrain/), sans réseau, sans navigateur, sans dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-terrain.mjs [--moteur <chemin de l'original de ecart.mjs>]
//
//  1. Le moteur : la copie du site est identique à l'original (avec --moteur) et rend les nombres attendus.
//  2. Du carré à la réponse : zones, rien, chaque refus ; endroits ; coupe du terrain.
//  3. Les dates : fichiers par département, carré, voiles.
//  4. Les communes : une réponse claire pour chacune.
//  5. Les lectures : ordre, arrêt précoce, pannes, images.
//  6. Ce que l'on sait du lieu ; les photos.
//  7. Une commune déjà mesurée ; rien du BRGM n'y est recopié.
//  8. Les creux, d'après les photos.
//  9. Ce que le public voit : la règle, puis chaque zone de chaque fichier du site, avec l'extrait gardé dans outils/terrain/jeux/.
// 10. Les mots, la page : rien d'alarmant, ni chemin de machine.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, gunzipSync, gzipSync } from 'node:zlib';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), SITE = path.join(RACINE, 'site'), M = path.join(SITE, 'modules', 'terrain'), JEUX = path.join(RACINE, 'outils', 'terrain', 'jeux');
const imp = (f) => import(pathToFileURL(path.join(M, 'js', f)).href), lire = (...f) => readFileSync(path.join(...f), 'utf8');
const [K, D, E, L, T, X, P, C, G, V] = await Promise.all(['ecart.mjs', 'dates.mjs', 'mesure.mjs', 'lecture.mjs', 'textes.mjs', 'croisement.mjs', 'photos.mjs', 'commune.mjs', 'png.mjs', 'coupe.mjs'].map(imp)), R = await imp('public.mjs'), G2 = await imp('georisques.mjs'), TACHES = await imp('taches.mjs'), A = await import(pathToFileURL(path.join(RACINE, 'outils', 'terrain', 'alentours.mjs')).href);
let reussis = 0, echecs = 0;
async function essai(nom, f) { try { await f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); } }
const titre = (t) => console.log('\n' + t), pres = (a, b, e, quoi = '') => assert.ok(Math.abs(a - b) <= e, `${quoi} ${a} au lieu de ${b} (à ${e} près)`), clair = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

const ATTENDU = JSON.parse(lire(JEUX, 'attendu.json')), DATES = { avant: ['2014-10-23', '2014-12-24'], apres: ['2021-09-06', '2022-07-22'] };
function jeu(nom) {
  const a = ATTENDU[nom], N = a.n * a.m, b = gunzipSync(readFileSync(path.join(JEUX, `${nom}.gz`))), lit = (k) => { const t = new Float32Array(N); let v = 0; for (let i = 0; i < N; i++) { v = (v + b.readUInt16LE((k * N + i) * 2)) & 65535; t[i] = a.z0 + v / 100; } return t; };
  return { n: a.n, m: a.m, x0: a.x0, y0: a.y0, avant: lit(0), apres: lit(1), distance: new Uint8Array(b.subarray(4 * N, 5 * N)), lidar: new Uint8Array(b.subarray(5 * N, 6 * N)), dates: DATES };
}

titre('1. Le moteur');
await essai('copie identique à l’original, quand on le donne', () => {
  const i = process.argv.indexOf('--moteur'); if (i < 0) { console.log('         (original non donné : seuls les nombres attendus sont vérifiés)'); return; }
  const empreinte = (f) => createHash('sha256').update(readFileSync(f)).digest('hex'); assert.equal(empreinte(path.join(M, 'js', 'ecart.mjs')), empreinte(process.argv[i + 1]));
});
await essai('mêmes zones que la référence, sur le témoin et sur L’Éponnet', () => {
  for (const nom of ['temoin', 'eponnet']) { const r = K.ecart(jeu(nom)), z = [...r.zones].sort((a, b) => b.surface - a.surface), w = ATTENDU[nom].zones; assert.equal(z.length, w.length); pres(r.decalage.valeur, ATTENDU[nom].decalage, 1e-4); w.forEach((p, i) => { assert.equal(z[i].surface, p.surface); pres(z[i].hauteur, p.hauteur, 1e-3); }); }
});

titre('2. Du carré à la réponse');
const EPONNET = E.mesurer(jeu('eponnet')), ENDROITS = E.grouper(EPONNET.zones);
await essai('un centre-bourg stable : « rien », et une grande part comparée', () => { const r = E.mesurer(jeu('temoin')); assert.equal(r.etat, 'rien'); assert.ok(r.part > .6, String(r.part)); assert.equal(r.zones.length, 0); });
await essai('L’Éponnet : le glissement est un seul endroit, la perte du haut d’abord', () => {
  assert.equal(EPONNET.etat, 'zones'); const g = ENDROITS[0]; assert.equal(g.principale.sens, 'perte'); pres(g.principale.hauteur, -2.14, .01); assert.ok(g.zones.length >= 4, String(g.zones.length)); assert.ok(g.zones.some((z) => z.numero === g.principale.gainPlusBas));
  assert.equal(ENDROITS.reduce((t, x) => t + x.zones.length, 0), EPONNET.zones.length); assert.equal(new Set(ENDROITS.flatMap((x) => x.zones)).size, EPONNET.zones.length);
});
await essai('la coupe descend de la perte vers le dépôt, et retrouve l’écart mesuré', () => {
  const p = ENDROITS[0].principale.profil, d = p.apres.map((v, i) => v - p.avant[i]); assert.equal(p.avant.length, p.apres.length); assert.ok(p.avant[0] > p.avant.at(-1) + 20, 'elle descend'); assert.ok(Math.min(...d) < -2); assert.ok(Math.max(...d) > 1); assert.ok(d.indexOf(Math.min(...d)) < d.indexOf(Math.max(...d)));
  assert.ok(p.pas * (p.avant.length - 1) > 150); const e = V.echelles(p, 340); assert.ok(e.kx * e.L <= 340 && (e.haut - e.bas) * e.ky <= 191 && Number.isInteger(e.fois));
});
await essai('chaque refus donne « refus » et une phrase, jamais une carte vide', () => {
  const e = jeu('temoin'), N = e.n * e.m, codes = (x) => { const r = E.mesurer({ ...e, ...x }); assert.equal(r.etat, 'refus'); assert.equal(r.zones.length, 0); for (const c of r.raisons) assert.ok(T.REFUS[c], `pas de phrase pour ${c}`); return r.raisons; };
  assert.deepEqual(codes({ dates: null }), ['dates']); assert.deepEqual(codes({ dates: { avant: ['2022-04-10', '2022-04-10'], apres: ['2022-04-10', '2022-04-10'] } }), ['meme-vol']); assert.deepEqual(codes({ lidar: new Uint8Array(N) }), ['sans-lidar']);
  assert.deepEqual(codes({ apres: e.avant }), ['meme-surface']); assert.deepEqual(codes({ edition: { meme: false } }), ['edition']); assert.ok(codes({ avant: new Float32Array(N).fill(-99999) }).includes('vide')); assert.deepEqual(codes({ distance: new Uint8Array(N).fill(26) }), ['peu-mesure']);
  assert.deepEqual(codes({ dates: { avant: ['2021-05-01', '2021-06-01'], apres: ['2023-04-10', '2023-04-10'] }, departement: '71' }), ['couche-en-retard']);
});
await essai('tout code écrit dans le moteur ou dans les dates a sa phrase', () => {
  const s = lire(M, 'js', 'ecart.mjs'); for (const [, c] of s.matchAll(/raisons\.push\(\{ code: '([^']+)'/g)) assert.ok(T.REFUS[c], c); for (const [, c] of s.matchAll(/indices\.push\(\{ code: '([^']+)'/g)) assert.ok(T.INDICES[c], c);
  for (let i = -1; i < 6; i++) { const c = D.empeche({ etat: i }); assert.ok(c === null ? i === 0 || i === 3 : T.REFUS[c], String(i)); } assert.equal(T.refus(['inconnu']).length, 1);
});
await essai('zones voisines réunies à 25 m, contre une route d’abord', () => {
  const z = (numero, x, sens, volume, plus = {}) => ({ numero, sens, volume, altitude: 0, classe: 'reste', touche: false, centre: [x + 5, 5], contour: [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]], ...plus });
  const g = E.grouper(E.ranger([z(1, 0, 'perte', -100, { gainPlusBas: 2 }), z(2, 30, 'gain', 250), z(3, 80, 'gain', 900), z(4, 300, 'gain', 20, { touche: true, classe: 'route' }), z(5, 500, 'gain', 5000, { classe: 'construction' })]));
  assert.deepEqual(g.map((x) => x.zones.map((k) => k.numero)), [[4], [3], [1, 2], [5]]); assert.equal(g[0].touche, true);
  const r = (x) => E.rang({ classe: 'reste', touche: false, ...x }); assert.deepEqual([{ touche: true, classe: 'route' }, { recense: true }, {}, { touche: true, classe: 'construction' }, { classe: 'eau' }, { touche: true, classe: 'construction', recense: true }, { classe: 'champ', recense: true }].map(r), [0, 1, 2, 4, 5, 0, 1]);
});
await essai('sous les arbres : mêmes zones, une étiquette de plus, une liste à part, jamais effacé', () => {
  const e = jeu('eponnet'), N = e.n * e.m, nus = (r) => r.zones.map((z) => [z.numero, z.surface, z.hauteur, z.volume]), avec = (v) => E.mesurer({ ...e, arbres: new Uint8Array(N).fill(v) }), sous = avec(1), clairiere = avec(0);
  assert.deepEqual(nus(sous), nus(EPONNET)); assert.deepEqual(nus(clairiere), nus(EPONNET)); assert.ok(EPONNET.zones.every((z) => z.confiance === null) && sous.zones.every((z) => z.confiance === 'faible') && clairiere.zones.every((z) => z.confiance === 'bonne'));
  const g = E.grouper(sous.zones), l = C.listes(g); assert.equal(l.route.length + l.recense.length + l.inconnu.length, 0); assert.equal(l.arbres.length + l.explique.length, g.length); assert.match(T.phraseMesure(sous.zones[0], DATES), /semble avoir/); assert.doesNotMatch(T.phraseMesure(clairiere.zones[0], DATES), /semble/);
  const z = (numero, x, confiance, plus = {}) => ({ numero, sens: 'gain', volume: 10, altitude: 0, classe: 'reste', touche: false, confiance, centre: [x + 5, 5], contour: [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]], ...plus }), un = (...a) => { const k = E.grouper(E.ranger(a)); assert.equal(k.length, 1); assert.equal(k[0].zones.length, a.length); return [k[0].principale.numero, E.rang(k[0])]; };
  assert.deepEqual(un(z(1, 0, 'faible', { volume: 900 }), z(2, 20, 'bonne')), [1, 2]);                              // une zone bien vue suffit : l'endroit garde son rang, et sa zone principale
  assert.deepEqual(un(z(1, 0, 'faible'), z(2, 20, 'bonne', { classe: 'construction', volume: 900 })), [1, 3]);          // ce que la carte n'explique pas reste visible
  assert.deepEqual(un(z(1, 0, 'faible', { recense: true })), [1, 1]); assert.deepEqual(un(z(1, 0, 'faible', { classe: 'eau' })), [1, 5]); assert.deepEqual(un(z(1, 0, null, { touche: true })), [1, 0]);
});

titre('3. Les dates');
await essai('chaque fichier de dalles se lit ; Ayse : 2014 et 2021 ou 2022', () => {
  const l = readdirSync(path.join(M, 'donnees', 'dalles')); assert.ok(l.length > 85, String(l.length));
  for (const f of l) { const d = D.lireDalles(JSON.parse(lire(M, 'donnees', 'dalles', f))); assert.ok(d.g.some((v) => v >= 0), f); for (const c of d.cas) { assert.ok(c.etat >= 0 && c.etat <= 5, f); if (c.etat === 0) assert.ok(c.avant && c.apres && c.avant[1] < c.apres[0], `${f} : dates à l’envers`); } }
  const d = D.lireDalles(JSON.parse(lire(M, 'donnees', 'dalles', '74.json'))), c = D.carre(d, 967593, 6559603); assert.equal(D.empeche(c.dalle), null); assert.match(D.datesDe(c.dalle).avant[0], /^2014/); assert.match(D.datesDe(c.dalle).apres[1], /^202[12]/); assert.ok(967593 >= c.x0 && 967593 < c.x0 + 401);
});
await essai('le carré ne mélange pas deux époques', () => {
  const j = { x: 0, y: 0, l: 2, h: 1, cas: [[5000, 5010, 8000, 8001, 0], [6500, 6500, 8000, 8001, 0]], g: '1.0,1.1' }, d = D.lireDalles(j), c = D.carre(d, 950, 500); assert.equal(c.x0 + 401, 1000); const proche = { ...j, cas: [j.cas[0], [5030, 5040, 8000, 8001, 0]] }, e = D.carre(D.lireDalles(proche), 950, 500);
  assert.equal(e.x0, 750); assert.equal(e.dalle.avant[1] > c.dalle.avant[1], true); assert.equal(D.dalleDe(d, 5000, 5000).etat, D.SANS_FICHE); assert.equal(D.dallesDans(d, [0, 0, 2000, 1000]).length, 2);
});
await essai('poids : 40 Ko au plus par département', () => { for (const k of ['dalles', 'communes']) for (const f of readdirSync(path.join(M, 'donnees', k))) assert.ok(statSync(path.join(M, 'donnees', k, f)).size <= 40960, `${k}/${f}`); });

titre('4. Les communes');
await essai('chaque commune a une réponse claire ; aucun « oui » sans deux dates', () => {
  let n = 0; const tons = { oui: 0, partie: 0, non: 0 };
  for (const f of readdirSync(path.join(M, 'donnees', 'communes'))) for (const [insee, l] of Object.entries(JSON.parse(lire(M, 'donnees', 'communes', f)).communes)) { const r = T.reponseCommune(l); n++; tons[r.ton]++; assert.ok(r.titre && r.phrase && !/undefined|null|NaN/.test(r.titre + r.phrase), `${insee} : ${r.titre} ${r.phrase}`); if (r.ton !== 'non') assert.match(r.titre, /^Deux relevés : 20[012]\d et 202\d, sur /, insee); }
  assert.ok(n > 34000, String(n)); console.log(`         ${n} communes : ${tons.oui} oui, ${tons.partie} en partie, ${tons.non} non`);
});
await essai('Ayse oui ; Saint-Martin-Vésubie non ; commune inconnue non', () => {
  const de = (i) => T.reponseCommune(JSON.parse(lire(M, 'donnees', 'communes', `${D.departement(i)}.json`)).communes[i]); assert.match(de('74024').titre, /^Deux relevés : 2014 et 2021/); assert.equal(de('06127').ton, 'non'); assert.equal(T.reponseCommune(undefined).ton, 'non'); assert.equal(D.departement('97411'), '974'); assert.equal(D.departement('2A004'), '2A');
});

titre('5. Les lectures');
const png = (n, m, px) => { const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }, bloc = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); }; const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(m, 4); h[8] = 8; h[9] = 2; const brut = Buffer.alloc(m * (3 * n + 1)); for (let l = 0; l < m; l++) px.copy(brut, l * (3 * n + 1) + 1, l * 3 * n, (l + 1) * 3 * n); const b = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', h), bloc('IDAT', deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const uni = (n, m, c) => { const b = Buffer.alloc(3 * n * m); for (let i = 0; i < n * m; i++) b.set(c, 3 * i); return png(n, m, b); }, reponse = (corps, type) => ({ ok: true, status: 200, headers: { get: () => type }, arrayBuffer: async () => corps });
await essai('image de l’IGN relue point par point', async () => { const px = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 250, 251, 252]), i = await G.lirePng(png(2, 2, px)); assert.equal(i.n, 2); assert.deepEqual([...i.px], [...px]); await assert.rejects(G.lirePng(new ArrayBuffer(20))); });
const carre = { x0: 943298, y0: 6488745, n: 401, m: 401 };
await essai('ancien relevé sans laser : une seule lecture, puis on s’arrête', async () => { let n = 0; const r = await L.lireCarre(carre, { fetch: async () => { n++; return reponse(uni(401, 401, [255, 150, 220]), 'image/png'); } }); assert.equal(r.arret, 'sans-lidar'); assert.equal(n, 1); });
await essai('au laser : quatorze lectures, une à la fois, seulement vers l’IGN ; puis une réponse', async () => {
  const e = jeu('temoin'), vues = []; let ensemble = 0, max = 0;
  const f = async (url) => { ensemble++; max = Math.max(max, ensemble); await null; vues.push(url); ensemble--; const u = new URL(url), couche = u.searchParams.get('LAYERS') || ''; if (/SRC/.test(couche)) return reponse(uni(401, 401, [40, 200, 40]), 'image/png'); if (/DST/.test(couche)) return reponse(uni(401, 401, [210, 250, 100]), 'image/png'); if (/wfs/.test(url)) return reponse(new TextEncoder().encode('{"features":[]}').buffer, 'application/json'); const n = +u.searchParams.get('WIDTH') * +u.searchParams.get('HEIGHT'); return reponse(n === 401 * 401 ? (/RGEALTI/.test(couche) ? e.avant : e.apres).slice().buffer : new Float32Array(n).fill(345).buffer, 'image/x-bil'); };
  const etapes = [], r = await L.lireCarre(carre, { fetch: f, etape: (c) => etapes.push(c) }); assert.equal(vues.length, 14); assert.match(vues[13], /PARCELLAIRE_EXPRESS/); assert.equal(r.cadastre, null, 'un cadastre vide ne dit rien : on ne sait pas'); assert.equal(max, 1); assert.ok(vues.every((u) => u.startsWith('https://data.geopf.fr/'))); assert.deepEqual([...new Set(etapes)], ['source', 'avant', 'apres', 'carte']); assert.ok(['rien', 'refus'].includes(E.mesurer({ ...r, dates: DATES }).etat));
  assert.ok(r.arbres instanceof Uint8Array); const sans = (corps) => L.lireCarre(carre, { pause: 1, fetch: (u) => (/_MNH_/.test(u) ? corps() : f(u)) }), confiances = (arbres) => new Set(E.mesurer({ ...jeu('eponnet'), arbres }).zones.map((z) => z.confiance));
  const refus = await sans(async () => ({ ok: false, status: 403, headers: new Map() })); assert.equal(refus.arbres, undefined); assert.equal(refus.avant.length, 401 * 401); assert.deepEqual([...confiances(refus.arbres)], [null]);                 // hauteur des arbres refusée ou absente :
  const trou = await sans(async () => reponse(new Float32Array(201 * 201).fill(-9999).buffer, 'image/x-bil')), ep = jeu('eponnet'); assert.ok(trou.arbres.every((v) => v === 2)); assert.deepEqual([...confiances(new Uint8Array(ep.n * ep.m).fill(2))], [null]);   // la mesure se fait, et ne dit jamais « bonne »
  assert.equal(E.mesurer({ ...r, edition: { meme: true }, distance: e.distance, lidar: e.lidar, dates: DATES }).etat, 'rien');
});
await essai('pas de réponse : « reseau » ; refus du service : « service », sans insister ; coupure : on s’arrête', async () => {
  let n = 0; await assert.rejects(L.prendre('https://x', { fetch: async () => { n++; throw new TypeError('coupé'); }, pause: 1 }), (e) => e.code === 'reseau'); assert.equal(n, 2); n = 0; await assert.rejects(L.prendre('https://x', { fetch: async () => { n++; return { ok: false, status: 429 }; }, pause: 1 }), (e) => e.code === 'service'); assert.equal(n, 1);
  n = 0; await assert.rejects(L.prendre('https://x', { fetch: async () => { n++; return n === 1 ? { ok: false, status: 502 } : { ok: false, status: 502 }; }, pause: 1 }), (e) => e.code === 'service'); assert.equal(n, 2); const c = new AbortController(); c.abort(); await assert.rejects(L.prendre('https://x', { fetch: async () => { throw new Error('arrêté'); }, signal: c.signal }));
  for (const k of ['reseau', 'service', 'calcul']) assert.ok(T.PANNES[k]);
});

titre('6. Ce que l’on sait du lieu');
const zone = { contour: [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]], centre: [10, 10] }, vide = { recenses: [], montagne: [], plans: [], date: '2026-12-25' };
await essai('quatre cas, dans l’ordre ; une source muette n’est pas un zéro', () => {
  const r = (x) => X.croiser(zone, { ...vide, ...x }); assert.deepEqual(r({}).cas, [4]); assert.match(r({}).phrases[0], /ne veut pas dire qu’il est sûr/); assert.deepEqual(r({ plans: null }).cas, [3]); assert.match(r({ plans: null }).phrases[0], /pas pu consulter.*Géoportail.*ne pouvons pas dire/);
  const e = r({ montagne: [{ type: 'glissement', date: '2016-05-01', source: 'ONF', lieu: [50, 10], rayon: 100 }] }); assert.deepEqual(e.cas, [1]); assert.match(e.phrases[0], /« glissement » a déjà été recensé ici \(mai 2016, ONF\)/); const f = X.croiser(zone, { ...vide, montagne: [['2024-01-01', 10], ['2016-05-23', 12]].map(([date, x]) => ({ type: 'glissement', date, source: 'ONF', lieu: [x, 10], rayon: 100 })) }, DATES).phrases; assert.match(f[0], /23 mai 2016/); assert.match(f[1], /\(2024, ONF\)/); assert.match(f[2], /^Une date tombe entre les deux relevés/); assert.deepEqual(r({ montagne: [{ type: 'glissement', date: null, source: 'ONF', lieu: [500, 10], rayon: 100 }] }).cas, [4]); assert.deepEqual(r({ recenses: [{ type: 'glissement', date: null, source: 'BRGM', lieu: [10, 10], rayon: 0 }] }).cas, [4]);
  assert.deepEqual(r({ plans: [{ nom: 'PPR mouvements de terrain', fichier: '' }] }).cas, [2]); assert.deepEqual(r({ plans: [{ nom: 'PPRI de la vallée', fichier: '' }] }).cas, [4]); assert.match(r({ plans: [{ nom: 'PPRN', fichier: '' }] }).phrases[0], /pour quel risque/);
});
await essai('Géorisques : branché, autour du lieu ; fermé ou muet, la page le dit et prend la copie ; un refus déguisé n’est pas « rien de recensé »', async () => {
  assert.equal(G2.BRANCHE, true); assert.deepEqual(['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'].map(G2.fermeJusquAu), ['28 décembre', '28 décembre', null, null, '4 janvier', null, null]);
  assert.equal(G2.avisLien('2026-12-26'), ' (fermé jusqu’au 28 décembre)'); assert.equal(G2.avisLien('2026-12-29'), ''); assert.equal(G2.jourDeParis(new Date('2026-12-27T23:30:00Z')), '2026-12-28');
  const [lon, lat] = K.versDegres(10, 10), bon = { results: 1, total_pages: 1, data: [{ type: 'Glissement', date_debut: '01/05/2016', latitude: lat, longitude: lon, precision_lieu: 'Décamètre' }] };
  for (const faux of [null, {}, { data: [] }, { results: 3, data: [] }, { results: 1, data: [{ type: 'Glissement', latitude: 44, longitude: 5 }] }, { results: 1, data: [{ ...bon.data[0], latitude: null }] }]) assert.throws(() => G2.lire(faux)); assert.equal(G2.lire({ results: 0, data: [] }).evenements.length, 0);
  const vues = [], services = (georisques) => async (u) => { const h = new URL(u).hostname; vues.push(h); return h === 'georisques.gouv.fr' ? georisques() : new Response('{"features":[]}'); }, g = { x0: 0, y0: 0, n: 20, m: 20 }, demander = (f, o) => { vues.length = 0; return X.consulter(g, [10, 10], { fetch: services(f), ...o }); }, json = (j) => () => new Response(JSON.stringify(j));
  assert.equal((await demander(json(bon), { branche: false })).direct, undefined); assert.ok(!vues.includes('georisques.gouv.fr'));                                                                              // éteint : rien n'est demandé
  const f = await demander(json(bon), { branche: true, jour: '2027-01-02' }); assert.ok(!vues.includes('georisques.gouv.fr')); assert.match(f.avis, /est fermé jusqu’au 4 janvier\. Nous avons consulté à la place une copie publique de 2024/); assert.deepEqual(f.recenses, []);
  const o = await demander(json(bon), { branche: true, jour: '2027-01-10' }); assert.ok(o.direct && !o.avis && !vues.includes('services.arcgis.com')); assert.equal(o.recenses[0].date, '2016-05-01'); assert.match(X.nomSource('recenses', o), /\(Géorisques, ministère de la Transition écologique, lu le \d\d\/\d\d\/\d{4}\)/); assert.deepEqual(X.croiser(zone, { ...vide, recenses: [{ ...o.recenses[0], lieu: [50, 10] }] }).cas, [1]);
  const u = new URL(G2.adresse([5.5, 43.7], 241.2)); assert.equal(u.searchParams.get('latlon'), '5.500000,43.700000'); assert.equal(u.searchParams.get('rayon'), '242'); assert.ok(!u.searchParams.has('code_insee')); await assert.rejects(G2.mouvements([5.5, 43.7], 20000, K.versLambert));
  const lue = (date_debut, precision_date) => G2.lire({ results: 1, data: [{ ...bon.data[0], type: 'Chute de blocs / Eboulement', date_debut, precision_date }] }).evenements[0], dit = (d, p) => X.croiser(zone, { ...vide, recenses: [{ ...lue(d, p), lieu: [10, 10] }] }).phrases[0];
  assert.equal(lue('1975-01-01', 'Siècle').date, null); assert.match(dit('1975-01-01', 'Siècle'), /« chute de blocs \/ éboulement » .*\(date inconnue, BRGM\)/); assert.match(dit('1990-01-01', 'Décennie'), /\(années 1990, BRGM\)/); assert.match(dit('1993-09-01', 'Mois'), /\(septembre 1993, BRGM\)/); assert.match(dit('2003-06-01', 'Année'), /\(2003, BRGM\)/); assert.match(dit('2021-02-13', 'Jour'), /\(13 février 2021, BRGM\)/);
  const m = await demander(() => new Response('<html>Request Rejected</html>'), { branche: true, jour: '2027-01-10' }); assert.match(m.avis, /n’a pas répondu/); assert.ok(!m.direct && vues.includes('services.arcgis.com'));
});
await essai('adresses : trois services publics, le plan au point (latitude, longitude)', () => { const a = X.adresses(carre); assert.match(new URL(a.plans).searchParams.get('CQL_FILTER'), /POINT\(4\d\.\d+ [0-9.]+\)/); for (const u of Object.values(a)) assert.match(new URL(u).hostname, /^(data\.geopf\.fr|services1?\.arcgis\.com)$/); });
await essai('photos : avant l’ancien relevé, après le récent, sinon on le dit', () => {
  const l = [{ epoque: '2011-2015', date: '2015-07-10' }, { epoque: '2016-2020', date: '2020-07-08' }, { epoque: '2021-2023', date: '2023-09-10' }], c = P.choisirPhotos(l, DATES); assert.equal(c.avant.date, '2015-07-10'); assert.equal(c.avant.tard, true); assert.equal(c.apres.date, '2023-09-10'); assert.equal(c.apres.tot, false); assert.equal(P.choisirPhotos([l[0]], DATES), null); const [a, b, x, y] = P.cadre([[0, 0], [10, 10]]); assert.equal(x - a, 60); assert.equal(y - b, 60);
});

// Un sol inventé pour les essais : une seule parcelle, publique, sous tout ce qu'ils dessinent ; et l'extrait gardé pour chaque fichier du site.
const carreau = (x, y, c) => [[[x, y], [x + c, y], [x + c, y + c], [x, y + c], [x, y]]], carreDeg = (x, y, c) => carreau(x, y, c)[0].map((p) => K.versDegres(...p)), parcelle = (x, y, c, publique) => ({ p: { publique }, g: { type: 'Polygon', coordinates: carreau(x, y, c) } });
const TOUT_PUBLIC = { departement: '84', cadastre: [parcelle(900000, 6291700, 3000, true)] }, extrait = (f) => JSON.parse(gunzipSync(readFileSync(path.join(JEUX, `alentours-${f}.gz`))));

titre('7. Une commune déjà mesurée');
const FICHES = JSON.parse(lire(M, 'donnees', 'mesures', 'index.json')).communes;
await essai('du fichier préparé à la même forme qu’une mesure en direct', () => {
  const deg = (l) => l.map((p) => K.versDegres(...p)), carreau = (x, y) => deg([[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10], [x, y]]), f = (id, x, p) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [carreau(x, 6559500)] }, properties: { id, sens: 'perte', surface_m2: 100, hauteur_m: -1, hauteur_max_m: -2, incertitude_m: .1, volume_m3: -100, pente_pct: 30, centre: K.versDegres(x + 5, 6559505), avant: DATES.avant, apres: DATES.apres, classe: 'reste', indices: [], croisement: { cas: [], evenements: [] }, ...p } });
  const s = C.lireSortie({ commune: { code: '00000', nom: 'Essai', contour: null }, calcul: { date: '2026-12-25' }, couverture: { surface_km2: 1, comparee_km2: 1, bien_mesuree_km2: 1, dalles: [{ coin: K.versDegres(967000, 6559000), decalage_m: .04 }] }, features: [f(1, 967100, {}), f(2, 967115, { volume_m3: -50 }), f(3, 967400, { classe: 'route', touche_route: true, route: { nom: 'D28', distance_m: 3 } }), f(4, 967700, { classe: 'construction', indices: ['À côté d’un bâtiment entré dans la carte après l’ancien relevé.'] })] });
  assert.equal(s.groupes.length, 3); assert.equal(s.groupes[0].principale.numero, 3); assert.equal(s.zones.find((z) => z.numero === 1).decalage, .04); const l = C.listes(s.groupes); assert.deepEqual([l.route, l.recense, l.inconnu, l.explique].map((x) => x.length), [1, 0, 1, 1]); assert.equal(l.explique[0].principale.indices[0].code, 'bati-neuf'); assert.equal(C.endroitA(s.groupes, [967105, 6559505]), l.inconnu[0]); assert.equal(C.endroitA(s.groupes, [967300, 6559505]), null); const w = C.fenetreProfil(s.groupes[1]); assert.ok(w.n <= 401 && w.n >= 121);
  assert.match(clair(T.phraseMesure(s.zones[0], s.zones[0].dates)), /a baissé de 1,0 m \(à ± 10 cm près\) sur environ 100 m²/);
});
await essai('la fiche d’une commune entière interroge le BRGM en direct ; s’il ne répond pas, elle le dit, jamais « rien »', () => {
  const z = (croisement) => ({ zones: [{ ...zone, croisement }] }), rien = { cas: [], evenements: [] }, k = (croisement, r = {}, plus = {}) => C.connuDe({ consultees: { date: '2026-12-24', onf_rtm: true, contours_de_plans: true, ...plus } }, z(croisement), DATES, { ...vide, ...r }), un = { type: 'glissement', date: '2016-05', source: 'ONF-RTM', code: 'A1' };
  assert.deepEqual(k(rien).cas, [4]); const muet = k(rien, { recenses: null }); assert.deepEqual(muet.cas, [3]); assert.match(muet.phrases.join(' '), /pas pu consulter.*BRGM.*ne pouvons pas dire/); assert.ok(!/Aucune des sources/.test(muet.phrases.join(' ')));
  const b = k(rien, { recenses: [{ type: 'éboulement', date: null, source: 'BRGM', lieu: [30, 10], rayon: 25 }] }); assert.deepEqual(b.cas, [1]); assert.match(b.phrases[0], /éboulement.*date inconnue, BRGM/);
  assert.deepEqual(k(rien, { montagne: null, plans: null }).cas, [4]); assert.deepEqual(k(rien, { montagne: null }, { onf_rtm: false }).cas, [3]);          // ONF et plans : le fichier les a déjà lus
  const f = k({ cas: [1, 2], evenements: [un, un] }, { montagne: null, plans: null }); assert.deepEqual(f.cas, [1, 2]); assert.equal(f.phrases.length, 3); assert.match(f.phrases[0], /mai 2016, ONF/);
  const d = k({ cas: [1], evenements: [un] }, { montagne: [{ type: 'glissement', date: '2016-05-23', source: 'ONF', lieu: [10, 10], rayon: 25 }] }); assert.equal(d.evenements.length, 1); assert.match(d.phrases[0], /23 mai 2016/);
});
await essai('rien du BRGM n’est recopié dans le site : ni événement, ni phrase, ni champ inconnu', async () => {
  const { alleger } = await import(pathToFileURL(path.join(RACINE, 'outils', 'terrain', 'poser-commune.mjs')).href), brgm = { type: 'éboulement', date: '2003', source: 'base nationale des mouvements de terrain (copie de 2024)', code: 'MVT 1' }, onf = { type: 'glissement', date: '2016-05', source: 'ONF-RTM', code: 'A1' };
  const f = (id, cas, evenements) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [carreDeg(901000 + 50 * id, 6292700, 20)] }, properties: { id, sens: 'perte', nouveau: 'MVT 1', croisement: { cas, evenements, phrases: ['Un éboulement recensé par le BRGM.'] } } });
  const s = alleger({ commune: { code: '00000', nom: 'Essai', contour: {} }, calcul: { date: '2026-12-25', moteur: '1.0' }, couverture: { surface_km2: 1, dalles: [{ coin: [0, 0], decalage_m: 0, note: 'x' }] }, sources_consultees: { date: '2026-12-25', onf_rtm: true, mouvements_recenses_copie_2024: true, contours_de_plans: true }, evenements: [brgm, onf], features: [f(1, [1], [brgm]), f(2, [1, 2], [brgm, onf]), f(3, [1, 2], [brgm]), f(4, [4], [])] }, TOUT_PUBLIC);
  assert.deepEqual(s.features.map((x) => x.properties.croisement.cas), [[], [1, 2], [2], []]); assert.deepEqual(s.features.map((x) => x.properties.croisement.evenements.length), [0, 1, 0, 0]);
  const propre = (t, ou) => assert.doesNotMatch(t, /BRGM|base nationale|MVT|mouvements_recenses|copie de 2024|"phrases"/i, ou); propre(JSON.stringify(s), 'alleger');
  for (const n of readdirSync(path.join(M, 'donnees', 'mesures'))) { const t = lire(M, 'donnees', 'mesures', n); propre(/-photos\.json$/.test(n) ? t.replace('"phrases"', '') : t, n); if (n !== 'index.json') for (const x of JSON.parse(t).features) for (const e of x.properties.croisement?.evenements || []) assert.match(e.source, /^ONF\b/, n); }
});
await essai(`les communes annoncées (${FICHES.map((c) => c.nom).join(', ') || 'aucune'}) se lisent, sans nom de personne ni champ vide`, () => {
  for (const c of FICHES) { const j = JSON.parse(lire(M, 'donnees', 'mesures', c.fichier)), s = C.lireSortie(j); assert.equal(s.insee, c.insee); assert.ok(s.zones.length === j.features.length && s.couverture.surface > 0); for (const z of s.zones) { assert.ok(Number.isFinite(z.hauteur) && Number.isFinite(z.centre[0]) && z.dates.avant && z.dates.apres, `zone ${z.numero}`); assert.ok(!/undefined|NaN|null/.test(T.phraseMesure(z, z.dates) + T.phraseRoute(z) + T.quiPrevenir(z).replace('null', '')) || !z.route, `zone ${z.numero}`); } }
});

await essai('l’exemple guidé tombe surun endroit que le public voit, et ce que la page en dit est vrai', () => {
  const { exemple } = JSON.parse(lire(M, 'donnees', 'mesures', 'index.json')), s = C.lireSortie(JSON.parse(lire(M, 'donnees', 'mesures', `${exemple.insee}.json`))), p = K.versLambert(...exemple.lieu), g = C.endroitA(s.groupes, p, { dedans: true }), z = C.zoneA(g, p);
  assert.ok(lire(M, 'index.html').includes(`<b id="apercu-titre">${T.titreZone(z)}</b>`)); assert.match(lire(M, 'index.html'), /Entre 2014 et 2021/); assert.equal(D.departement(exemple.insee), '84'); assert.deepEqual([z.dates.avant[0].slice(0, 4), z.dates.apres[1].slice(0, 4)], ['2014', '2021']); assert.ok(z.sens === 'gain' && z.hauteur > 4.5 && z.hauteur < 5, 'près de 5 m'); assert.match(T.GUIDE.titre, /route neuve, à Pertuis/); assert.match(T.phraseRoute(z), /rocade/);
});

await essai('un lien ou un toucher dans une zone secondaire ouvre la fiche de cette zone ; les autres restent « au même endroit »', () => {
  const carreau = (x, y, c) => [[[x, y], [x + c, y], [x + c, y + c], [x, y + c], [x, y]]], z = (x, c, plus) => ({ contour: carreau(x, 6292700, c), centre: [x + c / 2, 6292700 + c / 2], ...plus }), grande = z(901000, 40, { sens: 'gain' }), petite = z(901050, 10, { sens: 'perte' }), g = { zones: [grande, petite], principale: grande, touche: true };
  assert.equal(C.zoneA(g, [901055, 6292705]), petite); assert.equal(C.zoneA(g, [901020, 6292720]), grande); assert.equal(C.zoneA(g, [901064, 6292705]), petite); assert.equal(C.zoneA(g, [901200, 6292705]), null);
  const v = C.depuis(g, petite); assert.equal(v.principale, petite); assert.deepEqual(v.zones, [petite, grande]); assert.equal(v.touche, true); assert.equal(g.principale, grande); assert.equal(C.depuis(g, grande), g); assert.equal(C.depuis(g, null), g);
  assert.equal(C.endroitA([g], [901064, 6292705]), g); assert.equal(C.endroitA([g], [901064, 6292705], { dedans: true }), null); assert.equal(C.endroitA([g], [901055, 6292705], { dedans: true }), g);
  const n = FICHES.find((c) => c.insee === '84089'); if (!n) return; const s = C.lireSortie(JSON.parse(lire(M, 'donnees', 'mesures', n.fichier))), e = s.groupes.find((x) => x.zones.length > 1), t = e.zones[1]; assert.equal(C.zoneA(C.endroitA(s.groupes, K.versLambert(...C.lieuDe(t))), K.versLambert(...C.lieuDe(t))), t); assert.ok(C.depuis(e, t).zones.includes(e.principale));
});
await essai('le lien d’une zone rouvre la même zone, dans toutes les communes préparées', () => {
  let courbes = 0; for (const c of FICHES) { const s = C.lireSortie(JSON.parse(lire(M, 'donnees', 'mesures', c.fichier))); for (const g of s.groupes) for (const z of g.zones) { const p = K.versLambert(...C.lieuDe(z)), e = C.endroitA(s.groupes, p); if (!K.dedans(z.centre, z.contour)) courbes++; assert.equal(C.zoneA(e, p), z, `${c.nom}, zone ${z.numero}`); } } assert.ok(!FICHES.length || courbes > 0);
});

titre('8. Les creux : les dernières photos comparées au relevé laser');
const POSER_PHOTOS = await import(pathToFileURL(path.join(RACINE, 'outils', 'terrain', 'poser-photos.mjs')).href), POSER = { ...POSER_PHOTOS, alleger: (j, o) => POSER_PHOTOS.alleger(j, { alentours: TOUT_PUBLIC, ...o }) };
const X2 = await import(pathToFileURL(path.join(M, 'js', 'creux.mjs')).href);
const creux = (id, verdict, plus = {}) => { const x = 901000 + id * 50, deg = (l) => l.map((p) => K.versDegres(...p)); return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [deg([[x, 6292700], [x + 20, 6292700], [x + 20, 6292720], [x, 6292720], [x, 6292700]])] }, properties: { id, verdict, hauteur_m: -1.6, surface_m2: 400, volume_m3: -640, centre: K.versDegres(x + 10, 6292710), description: 'Terrain décapé.', touche_route: false, route: { nom: 'D973', distance_m: 40 }, ...plus } }; };
const fichierCreux = (features, plus = {}) => ({ commune: { code: '00000', nom: 'Essai' }, calcul: { date: '2026-12-26', outil: 'x' }, laser: ['2021-06-11', '2021-07-20'], photos: { avant: { couche: 'ORTHOIMAGERY.ORTHOPHOTOS2021', date: '2021-05-27' }, derniere: { couche: 'HR.ORTHOIMAGERY.ORTHOPHOTOS', date: '2024-06-13' } }, couverture: { surface_km2: 66, visible_km2: 40 }, capacite: { phrases: ['a', 'b', 'c'], limites: 'd', source: 'x' }, features, ...plus });
await essai('sol creusé, puis tas enlevés, puis doutes ; les creux écartés : un nombre et leurs raisons, jamais sur la carte', () => {
  const publie = POSER.alleger(fichierCreux([creux(1, 'doute', { raison: 'ombre' }), creux(2, 'tas'), creux(3, 'erreur', { raison: 'vigne' }), creux(4, 'sol', { volume_m3: -200, touche_route: true }), creux(5, 'sol', { description: 'Berge reculée. Déjà visible en juin 2023.' }), creux(6, 'erreur', { raison: 'vigne' }), creux(7, 'erreur', { raison: 'lisière' })])), s = X2.lireCreux(publie); assert.deepEqual(publie.features.map((f) => f.properties.id), [1, 2, 4, 5]);
  assert.deepEqual([s.sol, s.tas, s.doute].map((l) => l.map((g) => g.principale.numero)), [[5, 4], [2], [1]]); assert.deepEqual(s.tous.map((g) => g.principale.numero), [5, 4, 2, 1]); assert.equal(s.relus, 7); assert.deepEqual(s.ecartes, { nombre: 3, raisons: [['vigne', 2], ['lisière', 1]] });
  const g = s.sol[1]; assert.equal(C.endroitA(s.tous, K.versLambert(...C.lieuDe(g.principale))), g); assert.equal(g.principale.avant.date, '2021-05-27'); assert.equal(g.principale.derniere.couche, 'HR.ORTHOIMAGERY.ORTHOPHOTOS'); assert.equal(X2.lireCreux(fichierCreux([creux(1, 'sol', { photo_avant: { couche: 'A&x=1', date: '2020-01-01' } })])).sol[0].principale.avant.date, '2021-05-27');
  assert.equal(clair(T.phraseCreux(g.principale)), 'Entre le relevé laser (juin à juillet 2021) et les photos du 13 juin 2024, la hauteur mesurée du terrain a baissé de 1,6 m en moyenne sur environ 400 m².'); assert.equal(s.sol[0].principale.titre, 'Berge reculée'); assert.equal(g.principale.titre, 'Terrain décapé'); assert.deepEqual(s.dernieres, ['2024-06-13']); assert.match(clair(T.phraseCreux({ ...g.principale, incertitude: .4 })), /\(à ± 40 cm près\)/); assert.match(T.phraseCreux(s.doute[0].principale), /semble avoir baissé/);
});
await essai('un creux en plusieurs morceaux garde tous ses contours, le plus grand en tête ; deux dates de photo se disent toutes les deux', () => {
  const f = creux(1, 'sol'), [a] = f.geometry.coordinates, b = a.slice(0, 1).concat(a.slice(1).map(([x, y]) => [x + .001, y])), petit = [a[0], a[1], a[2], a[0]].map(([x, y]) => [x + .002, y]); f.geometry = { type: 'MultiPolygon', coordinates: [[petit], [a], [b]] }; const s = X2.lireCreux(fichierCreux([f, creux(2, 'sol'), creux(3, 'tas', { photo_derniere: { couche: 'HR.ORTHOIMAGERY.ORTHOPHOTOS', date: '2026-04-17' } })]));
  const z = s.tous.find((g) => g.principale.numero === 1).principale; assert.equal(z.contour.length, 3); assert.equal(z.contour[0].length, 5); assert.equal(z.contour[2].length, 4); assert.deepEqual(s.dernieres, ['2024-06-13', '2026-04-17']); assert.match(T.phraseCreux(s.tas[0].principale), /17 avril 2026/);
});
await essai('poser un fichier de creux : liste fermée de champs ; un mot interdit, une adresse ou une date absente arrêtent tout', () => {
  const s = POSER.alleger(fichierCreux([creux(1, 'sol', { note: 'interne', a_part: null, relecture: { verdict: 'sol' } })], { auteur: 'x' })), t = JSON.stringify(s); assert.doesNotMatch(t, /interne|a_part|relecture"|"auteur|outil|source/); assert.equal(s.features[0].properties.description, 'Terrain décapé.'); const non = (p, r) => assert.throws(() => POSER.alleger(fichierCreux([creux(1, 'sol', p)])), r);
  for (const d of ['Un glissement détecté.', 'Alerte.', 'Zone sûre.', 'Un danger.', 'Au 12 allée des Pins.', 'Au 3 bis, rue Haute.']) non({ description: d }, /texte à revoir/); assert.equal(POSER.alleger(fichierCreux([creux(1, 'sol', { description: "Bord d'un talus." })])).features[0].properties.description, 'Bord d’un talus.'); for (const d of ['Bord de la route D973.', 'Talus de 3 m au-dessus de la route.', 'Deux allées de vigne.']) POSER.alleger(fichierCreux([creux(1, 'sol', { description: d })]));
  non({ verdict: 'vrai' }, /illisible/); non({ hauteur_m: 1 }, /illisible/); non({ description: '' }, /sans description/); assert.throws(() => POSER.alleger(fichierCreux([], { photos: { avant: {}, derniere: {} } })), /dates/);
});
await essai('chez des habitants : le creux est retiré en entier, seul le nombre reste, même sur un terrain public', () => {
  const l = [creux(1, 'sol'), creux(2, 'sol', { description: 'Trou creusé dans un jardin.' }), creux(3, 'tas', { description: 'Butte enlevée.' }), creux(4, 'erreur', { raison: 'eau de piscine', description: 'Piscine, sans changement.' }), creux(5, 'doute', { description: 'Bord de cour.' })], prive = { departement: '84', cadastre: [parcelle(900240, 6292200, 1000, true), parcelle(901240, 6292200, 1000, false)] };
  const s = POSER.alleger(fichierCreux(l), { horsLigne: [3], alentours: prive }), t = JSON.stringify(s);
  assert.deepEqual(s.features.map((f) => f.properties.id), [1]); assert.equal(s.reserves, 3); assert.deepEqual(s.ecartes, { nombre: 1, raisons: [['eau de piscine', 1]] }); for (const f of l.slice(1)) { assert.ok(!t.includes(f.properties.description)); assert.ok(!t.includes(String(f.properties.centre[0])) && !t.includes(String(f.geometry.coordinates[0][0][0]))); }
  assert.throws(() => POSER.alleger(fichierCreux(l), { horsLigne: [2, 99] }), /99 n'existe pas/); assert.deepEqual(POSER.alleger(s), s); assert.throws(() => POSER_PHOTOS.alleger(fichierCreux(l)), /alentours absents/);
  const v = X2.lireCreux(s); assert.equal(v.relus, 5); assert.equal(v.reserves, 3); assert.equal(v.tous.length, 1);
});
await essai('la vue des creux : seulement là où un fichier existe, relue par un programme, ses résultats hors du code', () => {
  const app = lire(M, 'js', 'app.mjs'); assert.equal(T.relecture(2), 'Relus sur photos par deux programmes, l’un sans connaître les réponses de l’autre ; pas par une personne, ni sur place.'); assert.equal(T.relecture(1, true), 'Relu sur photos par un programme ; pas par une personne, ni sur place.'); assert.equal(app.split('T.relecture(CREUX.relectures').length, 3); assert.equal(X2.lireCreux(fichierCreux([])).relectures, 1); assert.equal(POSER.alleger(fichierCreux([])).relectures, 1); assert.equal(X2.lireCreux(POSER.alleger(fichierCreux([]), { relectures: 2 })).relectures, 2); assert.match(T.CREUX.quoi, /au moins 1 m sur au moins 100 m²/); assert.match(app, /if \(!CREUX \|\| !SORTIE\) return null/);
  for (const v of [...Object.values(T.CREUX), ...Object.values(T.NATURE)]) assert.doesNotMatch(v, /glissement|alerte|danger|sûre?\b/i, v);
  for (const c of FICHES.filter((x) => x.photos)) { const j = JSON.parse(lire(M, 'donnees', 'mesures', c.photos)), s = X2.lireCreux(j); assert.equal(s.insee, c.insee); assert.ok(s.capacite.phrases.length && s.capacite.limites); assert.equal(s.relus, s.tous.length + s.ecartes.nombre + s.reserves); assert.ok(s.tous.length === j.features.length && j.features.every((f) => ['sol', 'tas', 'doute'].includes(f.properties.verdict))); for (const { properties: p } of j.features) assert.doesNotMatch(`${p.description} ${p.raison || ''}`, /maison|jardin|piscine/i, `creux ${p.id} : chez un habitant, à ne pas publier`); assert.deepEqual(POSER.alleger(j, { alentours: extrait(c.photos) }), j, 'le fichier posé est celui que l’outil écrit'); assert.doesNotMatch(JSON.stringify(j), /ESSAI/);
    for (const { principale: z } of s.tous) { assert.ok(z.avant && z.derniere && z.avant.date < z.derniere.date, `creux ${z.numero}`); assert.ok(z.hauteur <= -1 && z.surface >= 100, `creux ${z.numero} : sous les seuils annoncés`); assert.ok(!/undefined|NaN|null/.test(T.phraseCreux(z) + T.titreZone(z))); } for (const t of [...s.capacite.phrases, s.capacite.limites]) for (const f of ['js/app.mjs', 'js/textes.mjs', 'js/creux.mjs', 'index.html']) assert.ok(!lire(M, f).includes(t), f); }
});

titre('9. Ce que le public voit');
await essai('la règle : une route, une rue ou un chemin public ; ou un terrain public ; sinon non', () => {
  const z = { contour: carreau(901000, 6292700, 20) }, prive = parcelle(900900, 6292600, 300, false), voir = (o, x = z) => R.visibleDuPublic(x, { departement: '84', cadastre: [prive], ...o }), route = (p, y = 6292725) => [{ p: { nature: 'Route à 1 chaussée', largeur_de_chaussee: 6, position_par_rapport_au_sol: '0', ...p }, g: { type: 'LineString', coordinates: [[900900, y], [901200, y]] } }], maison = (d) => [{ p: {}, g: { type: 'Polygon', coordinates: carreau(901020 + d, 6292705, 8) } }];
  assert.deepEqual(voir({}), { visible: false, raison: 'prive' }); assert.deepEqual(voir({ cadastre: null }), { visible: false, raison: 'inconnu' }); assert.deepEqual(voir({ cadastre: [] }), { visible: false, raison: 'inconnu' });
  // une départementale à 5 m du bord : 3 m de chaussée et 2 m de marge n'y touchent pas ; à 3 m, si
  assert.equal(voir({ troncon_de_route: route({ cpx_numero: 'D973', cpx_classement_administratif: 'Départementale' }) }).visible, false); const pres = (p, o) => voir({ troncon_de_route: route(p, 6292723), ...o });
  assert.deepEqual(pres({ cpx_numero: 'D973', cpx_classement_administratif: 'Départementale' }), { visible: true, raison: 'route' }); assert.equal(pres({ cpx_numero: 'D973', cpx_classement_administratif: 'Départementale' }, { batiment: maison(30) }).raison, 'habitation');
  assert.equal(pres({}).visible, false, 'une route sans numéro sur une parcelle privée est une allée privée'); assert.equal(pres({ position_par_rapport_au_sol: '1' }).visible, false, 'un pont passe au-dessus'); assert.equal(pres({ cpx_numero: 'D973', cpx_classement_administratif: 'Départementale', position_par_rapport_au_sol: '-1' }).visible, false);
  const rue = { cadastre: [parcelle(900900, 6292600, 119, false), { p: {}, g: { type: 'Polygon', coordinates: [[[900900, 6292728], [901200, 6292728], [901200, 6292900], [900900, 6292900], [900900, 6292728]]] } }, { p: {}, g: { type: 'Polygon', coordinates: [[[900900, 6292600], [901200, 6292600], [901200, 6292718], [900900, 6292718], [900900, 6292600]]] } }] }; assert.deepEqual(pres({}, rue), { visible: true, raison: 'route' });
  const public_ = { cadastre: [parcelle(900900, 6292600, 300, true)] }; assert.deepEqual(voir(public_), { visible: true, raison: 'terrain public' }); assert.equal(voir({ ...public_, batiment: maison(5) }).raison, 'habitation'); assert.equal(voir({ ...public_, batiment: maison(15) }).visible, true);
  const eau = (nom, dep) => voir({ departement: dep, cadastre: [parcelle(900000, 6292600, 50, false)], troncon_hydrographique: [{ p: { cpx_toponyme_de_cours_d_eau: nom }, g: { type: 'LineString', coordinates: [[900900, 6292740], [901200, 6292740]] } }] }); assert.deepEqual(eau('la Durance', '84'), { visible: true, raison: 'riviere' }); assert.equal(eau('l\'Èze', '84').visible, false, 'le lit d’un ruisseau est souvent aux riverains'); assert.equal(eau('la Durance', '05').visible, false);
  assert.equal(R.cadastreEntier({ features: [] }, 5), false); assert.equal(R.cadastreEntier({ features: [1, 2], numberMatched: 9 }, 5), false); assert.equal(R.cadastreEntier({ features: [1, 2, 3, 4, 5] }, 5), false); assert.equal(R.cadastreEntier({ features: [1, 2], numberMatched: 2 }, 5), true);
});
await essai('les trois fichiers du site : chaque zone touche une route ou le domaine public ; une zone en trop est refusée', () => {
  let n = 0; for (const c of FICHES) for (const f of [c.fichier, c.photos].filter(Boolean)) {
    const j = JSON.parse(lire(M, 'donnees', 'mesures', f)), a = extrait(f), ailleurs = structuredClone(j.features[0]); n++; assert.ok(j.features.length > 0 && j.reserves > 0, f); for (const x of j.features) { const v = R.visibleDuPublic(A.zoneDe(x), a); assert.ok(v.visible, `${f}, zone ${x.properties.id} : ${v.raison}`); } A.verifier(j, a);
    ailleurs.properties.id = 9999; ailleurs.geometry.coordinates = [carreDeg(a.cadastre.find((o) => !o.p.publique).g.coordinates.flat(9)[0] + 3000, 6300000, 20)]; assert.throws(() => A.verifier({ features: [...j.features, ailleurs] }, a), /refusé : 1 zone.*9999/); assert.throws(() => A.verifier(j, { ...a, cadastre: a.cadastre.map((o) => ({ ...o, p: {} })), troncon_de_route: [] }), /refusé/); assert.throws(() => A.verifier(j, null), /alentours absents/);
    const ids = new Set(j.features.map((x) => x.properties.id)); for (const x of j.features) assert.ok(x.properties.gain_plus_bas == null || ids.has(x.properties.gain_plus_bas), `${f} : renvoi vers une zone absente`); assert.doesNotMatch(JSON.stringify(a), /idu|cleabs/, 'aucun numéro de parcelle dans l’extrait');
  } assert.equal(n, 3); assert.ok(FICHES.length > 0);
});
await essai('en direct : le carré ne rend que les zones visibles ; les autres à part, pour qui touche l’endroit ; cadastre muet : aucune', async () => {
  const e = jeu('eponnet'), toutes = E.mesurer(e).zones.length; assert.ok(toutes > 1); const de = (cadastre, pub = []) => E.mesurer({ ...e, alentours: R.alentoursDe({ topo: {}, cadastre }, '74', pub) }), grande = [{ p: { idu: 'x' }, g: { type: 'Polygon', coordinates: carreau(e.x0 - 100, e.y0 - 100, 700) } }];
  for (const c of [null, grande]) { const r = de(c); assert.equal(r.etat, 'zones'); assert.equal(r.zones.length, 0); assert.equal(r.cachees.length, toutes); } const r = de(grande, ['x']); assert.equal(r.zones.length, toutes); assert.equal(r.cachees.length, 0);
  assert.match(lire(M, 'js', 'taches.mjs'), /alentours: alentoursDe\(/); assert.equal((lire(M, 'js', 'app.mjs').match(/mesurer\(/g) || []).length, 0, 'la page passe toujours par taches.mjs');
});
await essai('un lien n’ouvre jamais une zone cachée : ni écrite dans l’adresse, ni montrée à qui arrive par un lien', () => {
  const app = lire(M, 'js', 'app.mjs'); assert.match(app, /cachee = point && !lien \? toucheeA\(r\.cachees, point, !g\) : null;/); assert.match(app, /if \(point\) adresse\(cachee \|\| sien \? null : /); assert.match(app, /adresse\(lieu\.reserve \? null : lieuDe\(z\)\)/); assert.match(app, /!lieu\.reserve && bouton\('Copier le lien'/); assert.match(app, /toucher\(lon, lat, \{ lien: !sien, sien \}\)/); assert.doesNotMatch(app, /adresse\(\[lon, lat\]\)/); assert.equal((app.match(/toucheeA\(/g) || []).length, 1); assert.equal((app.match(/\bcachees\b/g) || []).length, 2, 'les zones cachées ne servent qu’à être comptées, ou ouvertes sous le doigt');
  const z = (x, c, surface) => ({ contour: [[[x, 0], [x + c, 0], [x + c, c], [x, c], [x, 0]]], surface }), grande = z(0, 40, 1600), petite = z(10, 10, 100), loin = z(60, 10, 100), l = [grande, petite, loin];
  assert.equal(C.toucheeA(l, [15, 5], true), petite); assert.equal(C.toucheeA(l, [35, 35], false), grande); assert.equal(C.toucheeA(l, [53, 5], true), loin, 'le doigt à 7 m'); assert.equal(C.toucheeA(l, [53, 5], false), null, 'le doigt est dans une zone montrée à tous'); assert.equal(C.toucheeA(l, [85, 5], true), null, 'à 15 m : non'); assert.equal(C.toucheeA(undefined, [0, 0], true), null);
  assert.match(clair(T.reserves(136)), /^136 autres endroits sont sur des terrains privés, ou que nous n’avons pas su classer\. La liste complète est réservée à la commune\.$/); assert.match(clair(T.reservesIci(1)), /^1 autre endroit de ce carré n’est pas montré : il est sur un terrain privé/); assert.match(clair(T.reservesIci(5, false)), /^5 endroits de ce carré ne sont pas montrés : ils sont/);
});

titre('10. Les mots et la page');
const PAGE = lire(M, 'index.html'), JS = readdirSync(path.join(M, 'js')), PROPRES = JS.filter((f) => f !== 'ecart.mjs').map((f) => [f, lire(M, 'js', f)]);
await essai('les causes : travaux en tête ; « glissement » jamais dit d’une mesure ; ni alerte ni danger annoncé', () => {
  assert.match(T.CAUSES, /^Causes possibles : travaux/); for (const v of [T.CAUSES, T.QUE_FAIRE, ...Object.values(T.INDICES), ...Object.values(T.REFUS), T.phraseMesure({ sens: 'perte', hauteur: -2.17, incertitude: .1, surface: 1176 }, DATES)]) assert.doesNotMatch(v, /glissement|alerte|danger|le sol a bougé/i, v);
  assert.doesNotMatch(PAGE.replace('pas une alerte', ''), /glissement|alerte/i); assert.match(PAGE, /À l’essai\. Une aide à regarder, pas une alerte/); assert.equal(clair(T.phraseMesure({ sens: 'perte', hauteur: -2.17, incertitude: .1, surface: 1176 }, DATES)), 'Entre le relevé de 2014 (octobre à décembre) et celui de 2021-2022 (septembre 2021 à juillet 2022), la hauteur mesurée du terrain a baissé de 2,2 m (à ± 10 cm près) sur environ 1 200 m².');
});
await essai('aucun endroit n’est dit sûr, prouvé ou de bonne confiance : on parle de hauteur mesurée', () => {
  for (const f of ['js/app.mjs', 'js/textes.mjs', 'index.html']) assert.doesNotMatch(lire(M, f).replace(/^\s*(\/\/|\/\*\*?|\*).*$/gm, ''), /bonne confiance|confiance bonne|changement (sûr|certain|prouvé)|endroits? sûrs?\b|mesure sûre/i, f);
  assert.match(T.phraseMesure(EPONNET.zones[0], DATES), /la hauteur mesurée du terrain/); assert.match(T.DOUTE, /peut être fausse/); assert.equal(lire(M, 'js', 'app.mjs').split('doute(T.DOUTE)').length, 3);
});
await essai('ce que vaut la mesure : textes lus dans un fichier, aucun résultat écrit dans le code', async () => {
  const { epreuve } = await import(pathToFileURL(path.join(RACINE, 'outils', 'terrain', 'poser-commune.mjs')).href); assert.equal(epreuve(undefined), null); assert.deepEqual(epreuve({ date: '2026-12-25', phrases: ['a', 'b', 'c'], limites: 'd', ici: 'seulement là', zones_verifiees: {} }), { date: '2026-12-25', phrases: ['a', 'b', 'c'], limites: 'd' });
  const e = JSON.parse(lire(M, 'donnees', 'epreuve.json')); if (e.phrases) { assert.ok(e.phrases.length === 3 && e.limites && /^\d{4}-\d\d-\d\d$/.test(e.date)); for (const t of [...e.phrases, e.limites, e.a_confirmer].filter(Boolean)) for (const f of ['js/app.mjs', 'js/textes.mjs', 'index.html']) assert.ok(!lire(M, f).includes(t), f); }
  for (const c of FICHES) { const j = JSON.parse(lire(M, 'donnees', 'mesures', c.fichier)), s = C.lireSortie(j); assert.equal(s.ici, j.ici || null); if (j.ici) { assert.ok(j.ici.includes(c.nom), c.nom); assert.ok(!lire(M, 'donnees', 'epreuve.json').includes(j.ici)); } }          // ce qui vaut pour une commune ne se dit que chez elle
  for (const f of ['js/app.mjs', 'js/textes.mjs', 'index.html']) assert.doesNotMatch(lire(M, f), /\b176\b|une zone sur (deux|trois)|un mouvement connu sur|vrais? changements?/, f);
});
await essai('noms de routes et articles', () => {
  const d = (nom, distance = 187, touche = false) => clair(T.ouEst({ route: { nom, distance }, touche })); assert.equal(d('IMP DE BUAZ'), 'à 190 m de l’impasse de Buaz'); assert.equal(d('D28'), 'à 190 m de la D28'); assert.equal(d('CHE DES PRES'), 'à 190 m du chemin des Pres'); assert.equal(d('route sans nom'), 'à 190 m d’une route sans nom'); assert.equal(d('Gustave Eiffel'), 'à 190 m de la voie « Gustave Eiffel »'); assert.equal(d('A7'), 'à 190 m de l’A7'); assert.equal(d('COURS DE LA REPUBLIQUE'), 'à 190 m du cours de la Republique'); assert.equal(d('D28', 3, true), 'touche la D28 ou son talus');
  assert.match(T.quiPrevenir({ touche: true, route: { nom: 'D28' } }), /département/); assert.equal(T.quiPrevenir({ touche: false, route: { nom: 'D28' } }), 'la mairie'); assert.equal(T.phraseRoute({}), null);
});
await essai('la page : charte, navigation du téléphone, aucun code sur place, rien d’extérieur', () => {
  for (const s of ['commun/charte.js', 'commun/charte.css', 'commun/mobile.css', 'commun/mobile.js', 'data-ib-navigation']) assert.ok(PAGE.includes(s), s); assert.ok(!PAGE.includes('noindex'), 'page en service'); assert.doesNotMatch(PAGE, /<style|\son[a-z]+=|<script>/); assert.doesNotMatch(PAGE, /(src|href)="https?:/); assert.equal((PAGE.match(/<h1/g) || []).length, 1);
  for (const [, f] of PAGE.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(existsSync(path.join(M, f)), f); for (const [f, s] of PROPRES) { assert.doesNotMatch(s, /innerHTML|insertAdjacentHTML|document\.write|eval\(/, f); for (const [, i] of s.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) assert.ok(existsSync(path.join(M, 'js', i)), `${f} : ${i}`); }
  const ids = new Set([...PAGE.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])); for (const [, i] of lire(M, 'js', 'app.mjs').matchAll(/\$\('([^'$]+)'\)/g)) assert.ok(ids.has(i), `#${i} absent`);
});
await essai('premier affichage : 90 Ko au plus, compressé, sans Leaflet ; aucune lecture à l’IGN écrite au départ', () => {
  const l = ['index.html', 'css/terrain.css', ...JS.map((f) => `js/${f}`)], t = l.reduce((s, f) => s + gzipSync(readFileSync(path.join(M, f))).length, 0); assert.ok(t <= 90 * 1024, String(t)); assert.doesNotMatch(PAGE, /geopf|arcgis/);
});
await essai('ni chemin de machine ni adresse électronique', () => {
  const interdits = /\/(Users|Volumes|private|home)\/|[\w.+-]+@[\w-]+\.[a-z]{2,}/, voir = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) voir(f); else if (/\.(mjs|js|css|html|md|py|json)$/.test(e.name)) assert.doesNotMatch(readFileSync(f, 'utf8'), interdits, f); } }; voir(M); voir(path.join(RACINE, 'outils', 'terrain'));
});

console.log(`\n${reussis} essais réussis, ${echecs} échec${echecs > 1 ? 's' : ''}.`); process.exit(echecs ? 1 : 0);
