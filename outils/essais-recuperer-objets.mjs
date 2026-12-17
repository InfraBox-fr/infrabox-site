// Essais du script de build outils/build/recuperer_objets_osm.sh, sans réseau extérieur : une petite archive fabriquée
// ici est servie sur 127.0.0.1. Lancer depuis la racine du dépôt :  node outils/essais-recuperer-objets.mjs
// Demande bash, curl, tar et sha256sum (ou shasum), comme l'image de build de Netlify.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SCRIPT = path.join(RACINE, 'outils', 'build', 'recuperer_objets_osm.sh');
const TMP = mkdtempSync(path.join(os.tmpdir(), 'essai-objets-osm-'));
let reussis = 0, echecs = 0;
const file = [];
const essai = (nom, f) => file.push({ nom, f });

// Archive d'essai : deux communes, une famille à part, le manifeste
function fabriquer(nom, fichiers, annonce) {
  const d = path.join(TMP, 'src-' + nom);
  for (const [f, c] of Object.entries(fichiers)) { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), c); }
  writeFileSync(path.join(d, '_archive.json'), JSON.stringify({ format: 1, date: '2026-12-16T21:21:18Z', fichiers: annonce ?? Object.keys(fichiers).length }).replace(/:/g, ': '));
  const a = path.join(TMP, nom + '.tar.gz');
  execFileSync('tar', ['-czf', a, '-C', d, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  return { chemin: a, sha: createHash('sha256').update(readFileSync(a)).digest('hex') };
}
const FICHIERS = { '84/84089.json': '{"_meta":{"format":1},"familles":{}}', '13/13055.json': '{"_meta":{"format":1},"familles":{}}', '13/13055-arbres.json': '{"e":[]}' };
const bonne = fabriquer('bonne', FICHIERS);
const menteuse = fabriquer('menteuse', FICHIERS, 7);
const etrangere = fabriquer('etrangere', { ...FICHIERS, '84/lisez-moi.sh': 'echo' });

const serveur = http.createServer((req, res) => {
  const f = path.join(TMP, path.basename(req.url));
  if (req.headers['user-agent'] !== 'client-generique/1.0') { res.writeHead(403); return res.end(); }
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'application/gzip' }); res.end(readFileSync(f));
});
await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${serveur.address().port}`;

let n = 0;
function lancer(url, sha, dest, env = {}) {
  const source = path.join(TMP, `source-${++n}`);
  writeFileSync(source, `# essai\nURL=${url}\nSHA256=${sha}\n`);
  return new Promise(ok => {
    const p = spawn('bash', [SCRIPT], { env: { ...process.env, OBJETS_OSM_SOURCE: source, OBJETS_OSM_DEST: dest, ...env } });
    let sortie = ''; p.stdout.on('data', d => sortie += d); p.stderr.on('data', d => sortie += d);
    p.on('close', code => ok({ code, sortie }));
  });
}
const liste = d => existsSync(d) ? readdirSync(d, { recursive: true }).filter(f => f.endsWith('.json')).sort() : [];

const DEST = path.join(TMP, 'site', 'donnees', 'objets');
essai('archive juste : fichiers extraits, manifeste et somme gardés', async () => {
  const r = await lancer(`${base}/bonne.tar.gz`, bonne.sha, DEST);
  assert.equal(r.code, 0, r.sortie);
  assert.deepEqual(liste(DEST), ['13/13055-arbres.json', '13/13055.json', '84/84089.json', '_archive.json']);
  assert.equal(readFileSync(path.join(DEST, '_archive.sha256'), 'utf8').trim(), bonne.sha);
  assert.match(r.sortie, /3 fichiers en place/);
});
essai('relancé avec la même archive : rien n\'est retéléchargé', async () => {
  const r = await lancer(`${base}/absente.tar.gz`, bonne.sha, DEST);
  assert.equal(r.code, 0, r.sortie); assert.match(r.sortie, /déjà à jour/);
});
essai('somme sha256 fausse : échec (code 1), fichiers en place intacts', async () => {
  const r = await lancer(`${base}/bonne.tar.gz`, '0'.repeat(64), DEST);
  assert.equal(r.code, 1); assert.match(r.sortie, /somme sha256 différente/);
  assert.equal(liste(DEST).length, 4); assert.equal(readFileSync(path.join(DEST, '_archive.sha256'), 'utf8').trim(), bonne.sha);
});
essai('somme fausse sur un build neuf : échec, aucun fichier', async () => {
  const d = path.join(TMP, 'neuf', 'objets');
  const r = await lancer(`${base}/bonne.tar.gz`, 'f'.repeat(64), d);
  assert.equal(r.code, 1); assert.equal(existsSync(d), false);
});
essai('archive absente (404) : échec', async () => {
  const r = await lancer(`${base}/absente.tar.gz`, 'a'.repeat(64), path.join(TMP, 'neuf2'));
  assert.equal(r.code, 1); assert.match(r.sortie, /téléchargement impossible/);
});
essai('manifeste et contenu en désaccord : échec', async () => {
  const r = await lancer(`${base}/menteuse.tar.gz`, menteuse.sha, path.join(TMP, 'neuf3'));
  assert.equal(r.code, 1); assert.match(r.sortie, /3 extraits, 7 annoncés/);
});
essai('fichier autre que .json dans l\'archive : échec', async () => {
  const r = await lancer(`${base}/etrangere.tar.gz`, etrangere.sha, path.join(TMP, 'neuf4'));
  assert.equal(r.code, 1); assert.match(r.sortie, /fichier inattendu/);
});
essai('adresse en http hors 127.0.0.1 : refusée sans téléchargement', async () => {
  const r = await lancer('http://example.org/a.tar.gz', bonne.sha, path.join(TMP, 'neuf5'));
  assert.equal(r.code, 1); assert.match(r.sortie, /adresse refusée/);
});
essai('OBJETS_OSM_FACULTATIF=1 : l\'échec laisse partir le site sans les fichiers (code 0)', async () => {
  const d = path.join(TMP, 'neuf6');
  const r = await lancer(`${base}/bonne.tar.gz`, '1'.repeat(64), d, { OBJETS_OSM_FACULTATIF: '1' });
  assert.equal(r.code, 0); assert.match(r.sortie, /Overpass en secours/); assert.equal(existsSync(d), false);
});
essai('le fichier source versionné porte une adresse https de release et une somme de 64 caractères', () => {
  const s = readFileSync(path.join(RACINE, 'outils', 'build', 'objets-osm.source'), 'utf8');
  assert.match(s, /^URL=https:\/\/github\.com\/InfraBox-fr\/infrabox-site\/releases\/download\/[^\s]+\.tar\.gz$/m);
  assert.match(s, /^SHA256=[0-9a-f]{64}$/m);
  assert.match(readFileSync(path.join(RACINE, '.gitignore'), 'utf8'), /^site\/donnees\/objets\/$/m);
});

for (const x of file) {
  try { await x.f(); reussis++; console.log(`  ok   ${x.nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${x.nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
serveur.close();
rmSync(TMP, { recursive: true, force: true });
console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
