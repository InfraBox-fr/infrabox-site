// Essais des parcelles des personnes publiques, sans réseau : un petit fichier de la DGFiP fabriqué ici (noms fictifs)
// passe par tout le chemin : programme Python → fichiers par commune → lecture par la carte → archive → récupération au
// build. Lancer depuis la racine du dépôt :  node outils/essais-parcelles-publiques.mjs
// Demande python3, bash, curl, tar et sha256sum (ou shasum).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROGRAMME = path.join(RACINE, 'outils', 'parcelles_publiques', 'parcelles_publiques.py');
const imp = (...p) => import(pathToFileURL(path.join(RACINE, 'site', 'modules', ...p)).href);
const { zipStocke } = await imp('publication-arretes', 'js', 'docx.mjs');
const { parcellesPubliques } = await imp('aot', 'js', 'carte-regles.mjs');
const TMP = mkdtempSync(path.join(os.tmpdir(), 'essai-parcelles-'));
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
const python = (...args) => execFileSync('python3', ['-I', '-B', PROGRAMME, ...args], { encoding: 'utf8' });

// Une ligne du CSV de la DGFiP : [dep, commune, préfixe, section, plan, droit, siren, groupe, code juridique, nom]
const csv = lignes => ['Département;b;Code Commune;d;Préfixe;Section;Plan;h;i;j;k;l;m;n;o;p;q;Code droit;s;SIREN;Groupe;Forme juridique;w;Dénomination',
  ...lignes.map(([dep, com, pre, sec, plan, droit, siren, groupe, code, nom]) => {
    const c = Array(24).fill(''); [c[0], c[2], c[4], c[5], c[6], c[17], c[19], c[20], c[21], c[23]] = [dep, com, pre, sec, plan, droit, siren, groupe, code, nom];
    return c.join(';');
  })].join('\r\n') + '\r\n';
const COMMUNE = ['P', '218409990', '4', '7210', 'COMMUNE DE TESTVILLE'], ETAT = ['P', '', '1', '7113', 'ETAT PAR DIRECTION DE L IMMOBILIER DE L ETAT'];
const PRIVES = [
  ['P', 'U12345678', '0', '9900', 'SUCCESSION DE EXEMPLE JEAN'], ['P', 'U12345679', '0', '9900', 'INDIVISION EXEMPLE'], ['P', '', '1', '7113', 'MME EXEMPLE JEANNE'],
  ['P', '', '1', '7113', 'EXEMPLE JEAN'], ['P', '', '1', '7113', 'ETUDE DE MAITRE EXEMPLE'], ['P', '', '4', '7210', 'SCI DU VILLAGE'], ['P', '400000001', '9', '6540', 'SCI EXEMPLE'],
  ['P', '270000001', '5', '4110', 'OFFICE PUBLIC DE L HABITAT'], ['P', '290000001', '9', '7322', 'ASSOCIATION FONCIERE DE TESTVILLE'], ['P', '', '1', '7113', 'REPUBLIQUE DE NULLE PART'],
];
const LIGNES_84 = [
  ...[1, 2, 3, 4, 7].map(n => ['84', '999', '', 'A', String(n), ...COMMUNE]), ['84', '999', '', 'AB', '12', ...COMMUNE],
  ['84', '999', '', 'A', '4', ...COMMUNE],                                                                  // deuxième subdivision fiscale
  ['84', '999', '', 'B', '1', ...ETAT], ['84', '999', '', 'B', '1', 'Z', '', '1', '9900', 'ETAT ROUTES'],
  ['84', '999', '', 'B', '2', 'P', '248400001', '9', '7348', 'CA DES ESSAIS'], ['84', '999', '', 'B', '3', 'P', '', '9', '7313', 'SECTION DE HAUT TESTVILLE'],
  ['84', '999', '', 'B', '4', 'P', '', '4', '7210', 'ETAT MINISTERE DES TRANSPORTS'],                       // nom clair sous le code d'une commune
  ...PRIVES.map((p, i) => ['84', '999', '', 'C', String(i + 1), ...p]), ['84', '998', '', 'A', '1', ...PRIVES[0]],
];
const sources = path.join(TMP, 'archives'), sortie = path.join(TMP, 'sortie'), archive = path.join(TMP, 'parcelles-publiques-essai.tar.gz');
mkdirSync(sources);
writeFileSync(path.join(sources, 'essai.zip'), zipStocke([['PM_26_NB_840.csv', csv(LIGNES_84)],
  ['PM_26_NB_130.csv', csv([['13', '201', '801', 'A', '5', 'P', '211300553', '4', '7210', 'COMMUNE DE MARSEILLE'], ['13', '216', '910', 'B', '6', 'P', '211300553', '4', '7210', 'COMMUNE DE MARSEILLE']])],
  ['PM_26_NB_974.csv', csv([['97', '411', '', 'AB', '9', 'P', '239740012', '2', '7230', 'REGION REUNION']])]]
  .map(([nom, texte]) => ({ nom, donnees: texte }))));
const lireSortie = f => JSON.parse(readFileSync(path.join(sortie, f), 'utf8'));

console.log('1. Production');
await essai('un fichier par commune ; aucun pour une commune sans parcelle publique ; index avec les comptes', () => {
  python('--archives', sources, '--sortie', sortie);
  assert.deepEqual(readdirSync(sortie, { recursive: true }).filter(f => f.endsWith('.json')).sort(), ['13/13055.json', '84/84999.json', '974/97411.json', 'index.json']);
  const i = lireSortie('index.json');
  assert.equal(i.millesime, 2026); assert.equal(i.departements['84'].parcelles, 10); assert.equal(i.departements['84'].groupes.C, 6);
});
await essai('personnes physiques, indivisions, sociétés, notaires, HLM, associations, États étrangers : aucun nom écrit', () => {
  const texte = readFileSync(path.join(sortie, '84', '84999.json'), 'utf8');
  for (const p of PRIVES) assert.ok(!texte.includes(p[4]), p[4]);
  assert.ok(!/EXEMPLE|SCI /.test(texte));
});
await essai('la carte relit chaque parcelle : identifiant du plan cadastral, groupe, droits ; un nom clair passe avant le code', () => {
  const m = parcellesPubliques(lireSortie('84/84999.json'));
  assert.deepEqual([...m.keys()].sort(), ['A0001', 'A0002', 'A0003', 'A0004', 'A0007'].map(x => '849990000' + x).concat(['84999000AB0012'], ['B0001', 'B0002', 'B0003', 'B0004'].map(x => '849990000' + x)).sort());
  const g = n => m.get('849990000' + n).groupe;
  assert.deepEqual([g('A0001'), g('B0001'), g('B0002'), g('B0003'), g('B0004')], ['Commune', 'État', 'Intercommunalité', 'Section de commune', 'État']);
  assert.deepEqual(m.get('849990000B0001').autres, ['ETAT ROUTES (gestionnaire (bien de l’État))']);
  assert.equal(m.get('849990000A0004').titulaires.length, 1);
});
await essai('Marseille : un seul fichier, l’arrondissement dans l’identifiant ; outre-mer : dossier à trois chiffres', () => {
  assert.deepEqual([...parcellesPubliques(lireSortie('13/13055.json')).keys()].sort(), ['132018010A0005', '132169100B0006']);
  const [[idu, p]] = parcellesPubliques(lireSortie('974/97411.json'));
  assert.equal(idu, '97411000AB0009'); assert.equal(p.groupe, 'Région');
});

console.log('2. Archive et récupération au build');
const serveur = http.createServer((req, res) => { if (path.basename(req.url) !== path.basename(archive)) { res.writeHead(404); return res.end(); } res.writeHead(200); res.end(readFileSync(archive)); });
await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${serveur.address().port}/`;
let sha = '';
const recuperer = (somme, dest, env = {}) => new Promise(ok => {
  const source = path.join(TMP, 'source'); writeFileSync(source, `URL=${base}${path.basename(archive)}\nSHA256=${somme}\n`);
  const p = spawn('bash', [path.join(RACINE, 'outils', 'build', 'recuperer_parcelles_publiques.sh')], { env: { ...process.env, PARCELLES_PUBLIQUES_SOURCE: source, PARCELLES_PUBLIQUES_DEST: dest, ...env } });
  let texte = ''; p.stdout.on('data', d => texte += d); p.stderr.on('data', d => texte += d); p.on('close', code => ok({ code, texte }));
});
await essai('archive : même somme si on la refait ; récupérée, elle rend les mêmes fichiers', async () => {
  python('--sortie', sortie, '--archiver', archive); sha = readFileSync(archive + '.sha256', 'utf8').slice(0, 64);
  python('--sortie', sortie, '--archiver', archive); assert.equal(readFileSync(archive + '.sha256', 'utf8').slice(0, 64), sha);
  const dest = path.join(TMP, 'site', 'parcelles-publiques'), r = await recuperer(sha, dest);
  assert.equal(r.code, 0, r.texte); assert.match(r.texte, /4 fichiers en place/);
  assert.equal(readFileSync(path.join(dest, '84', '84999.json'), 'utf8'), readFileSync(path.join(sortie, '84', '84999.json'), 'utf8'));
});
await essai('somme fausse : le build s’arrête, rien n’est écrit ; PARCELLES_PUBLIQUES_FACULTATIF=1 le laisse partir sans', async () => {
  const dest = path.join(TMP, 'neuf', 'parcelles-publiques');
  assert.equal((await recuperer('0'.repeat(64), dest)).code, 1); assert.equal(existsSync(dest), false);
  assert.equal((await recuperer('0'.repeat(64), dest, { PARCELLES_PUBLIQUES_FACULTATIF: '1' })).code, 0); assert.equal(existsSync(dest), false);
});
serveur.close();
await essai('dépôt : adresse https de release, somme, dossier hors Git', () => {
  const lire = (...p) => readFileSync(path.join(RACINE, ...p), 'utf8'), s = lire('outils', 'build', 'parcelles-publiques.source');
  assert.match(s, /^URL=https:\/\/github\.com\/InfraBox-fr\/infrabox-site\/releases\/download\/[^\s]+\.tar\.gz$/m);
  assert.match(s, /^SHA256=[0-9a-f]{64}$/m);
  assert.match(lire('.gitignore'), /^site\/donnees\/parcelles-publiques\/$/m);
});

rmSync(TMP, { recursive: true, force: true });
console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
