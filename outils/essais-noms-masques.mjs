// Aucun nom de personne physique dans les fichiers de propriétaires servis par le site. Sans réseau. Lancer depuis la
// racine du dépôt :  node outils/essais-noms-masques.mjs
//   1. la règle, sur un petit fichier de la DGFiP fabriqué ici : tous les noms sont inventés ;
//   2. les fichiers livrés : la règle n'y change plus rien, et un contrôle écrit à part n'y trouve rien non plus. En cas
//      d'échec, l'essai donne le fichier et le rang, jamais le nom ;
//   3. l'affichage et le courrier d'une parcelle dont le propriétaire est masqué ;
//   4. la même exigence pour les parcelles publiques de toute la France.
// Demande python3.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'debroussaillement');
const REGLE = path.join(MODULE, 'outils', 'personnes_morales.py');
const PUBLIQUES = path.join(RACINE, 'outils', 'parcelles_publiques', 'parcelles_publiques.py');
const imp = (...p) => import(pathToFileURL(path.join(RACINE, 'site', 'modules', ...p)).href);
const { zipStocke } = await imp('publication-arretes', 'js', 'docx.mjs');
const P = await imp('debroussaillement', 'js', 'proprietaires.js');
const E = await imp('debroussaillement', 'js', 'exports.js');
const TMP = mkdtempSync(path.join(os.tmpdir(), 'essai-noms-'));
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
const python = (prog, ...args) => execFileSync('python3', ['-I', '-B', prog, ...args], { encoding: 'utf8' });
const lire = f => JSON.parse(readFileSync(f, 'utf8'));

const NON_NOMME = 'Propriétaire non nommé ici', INDIVISION = 'Indivision (nom non affiché)', SUCCESSION = 'Succession (nom non affiché)';
const SIREN = '123456782';                       // clé de contrôle juste, numéro inventé
const U = n => `U${String(70000000 + n)}`;       // identifiant provisoire de la DGFiP
// [identifiant, groupe, code, forme abrégée, dénomination, attendu (null : inchangée)] ; Exemplard, Testoni : noms inventés
const CAS = [
  // 1. Sans SIREN, rien ne prouve que ce n'est pas une personne
  [U(1), '0', '9900', 'AUPM', 'EXEMPLARD JEANNE', NON_NOMME], [U(2), '0', '9900', 'AUPM', 'EXEMPLARD', NON_NOMME],
  [U(3), '9', '9900', 'AUPM', 'JEANNE TESTONI', NON_NOMME], ['', '0', '9900', 'AUPM', 'EXEMPLARD TESTONI', NON_NOMME],
  [U(4), '0', '9900', 'AUPM', 'MOULIN JEANNE', NON_NOMME],
  // 2. Indivisions et successions
  [U(5), '0', '9900', 'AUPM', 'HOIRIE EXEMPLARD', SUCCESSION], [U(6), '0', '9900', 'AUPM', 'SUCCESSION DE EXEMPLARD JEANNE', SUCCESSION],
  [U(7), '0', '9900', 'AUPM', 'LES HERITIERS TESTONI', SUCCESSION], [U(8), '0', '9900', 'AUPM', 'CONSORTS TESTONI', INDIVISION],
  [U(9), '0', '9900', 'AUPM', 'INDIVISION EXEMPLARD TESTONI', INDIVISION],
  [U(10), '7', '9900', 'AUPM', 'PROPRIETAIRES INDIVIS DE LA PARCELLE 028 BC 112', null],
  // 3. Gérant ou civilité suivis d'un nom, avec ou sans SIREN
  [U(11), '0', '9900', 'AUPM', 'STE LES GALETS GERANT MR EXEMPLARD', 'STE LES GALETS'],
  [SIREN, '0', '5499', 'SARL', 'LES GALETS PAR MME TESTONI JEANNE', 'LES GALETS'],
  [SIREN, '0', '6540', 'SCI', 'SCI LES GALETS MONSIEUR EXEMPLARD', 'SCI LES GALETS'],
  [U(12), '4', '7210', 'COM', 'COMMUNE DE BOURG-MADAME', null],
  // Avec SIREN, mais forme vague et nom de personne
  [SIREN, '0', '9900', 'AUPM', 'TESTONI JEANNE', NON_NOMME],
  // Ce qui reste : raisons sociales, lieux, groupements, personnes publiques
  [SIREN, '0', '6540', 'SCI', 'SCI EXEMPLARD', null], [SIREN, '0', '6598', 'EARL', 'JEANNE EXEMPLARD', null],
  [U(13), '0', '9900', 'AUPM', 'STE EXEMPLARD ET CIE', null], [U(14), '0', '9900', 'AUPM', 'ASS SYNDICALE LIBRE DU LOTISSEMENT LES GALETS', null],
  [U(15), '7', '9900', 'AUPM', 'COPROPRIETAIRES DE L IMMEUBLE 3 RUE DES GALETS', null], [U(16), '1', '7113', 'ETAT', 'ETAT MINISTERE DES TRANSPORTS', null],
];
// Une parcelle par cas, plus une parcelle à deux masqués (deux rangs distincts) et un droit autre que « P ».
const LIGNES = CAS.map((c, i) => [String(i + 1), 'P', c]).concat([['900', 'P', CAS[0]], ['900', 'G', CAS[1]]]);
const csv = lignes => ['Département;b;Code Commune;d;Préfixe;Section;Plan;h;i;j;k;l;m;n;o;p;q;Code droit;s;SIREN;Groupe;Forme juridique;Forme abrégée;Dénomination',
  ...lignes.map(([plan, droit, [siren, groupe, code, forme, nom]]) => {
    const c = Array(24).fill('');
    [c[0], c[2], c[5], c[6], c[17], c[19], c[20], c[21], c[22], c[23]] = ['84', '999', 'A', plan, droit, siren, groupe, code, forme, nom];
    return c.join(';');
  })].join('\r\n') + '\r\n';
const archives = path.join(TMP, 'archives'), sortie = path.join(TMP, 'sortie');
mkdirSync(archives);
writeFileSync(path.join(archives, 'essai.zip'), zipStocke([{ nom: 'PM_26_NB_840.csv', donnees: csv(LIGNES) }]));
const idu = n => `84999${'000'}0A${String(n).padStart(4, '0')}`;

console.log('1. La règle');
await essai('chaque dénomination inventée devient ce qui est attendu ; les raisons sociales restent', () => {
  python(REGLE, '--archives', archives, '--departements', '84', '--sortie', sortie);
  const j = lire(path.join(sortie, '84', '84999.json'));
  CAS.forEach((c, i) => assert.equal(j.proprietaires[j.parcelles[idu(i + 1)][0]][0], c[5] ?? c[4], c[4]));
});
await essai('nom masqué : ni SIREN ni identifiant provisoire ; sinon l’identifiant reste', () => {
  const j = lire(path.join(sortie, '84', '84999.json'));
  CAS.forEach((c, i) => assert.equal(j.proprietaires[j.parcelles[idu(i + 1)][0]][1], [NON_NOMME, INDIVISION, SUCCESSION].includes(c[5]) ? '' : c[0], c[4]));
});
await essai('mêmes parcelles, mêmes droits, un rang par titulaire : deux masqués ne se confondent pas', () => {
  const j = lire(path.join(sortie, '84', '84999.json'));
  assert.equal(Object.keys(j.parcelles).length, CAS.length + 1);
  assert.equal(j.proprietaires.length, CAS.length);
  const [a, [b, droit]] = j.parcelles[idu(900)];
  assert.notEqual(a, b); assert.equal(droit, 'G'); assert.equal(j.proprietaires[a][0], NON_NOMME); assert.equal(j.proprietaires[b][0], NON_NOMME);
});
await essai('--verifier refuse un fichier où un nom est revenu, sans le citer', () => {
  assert.equal(spawnSync('python3', ['-I', '-B', REGLE, '--verifier', '--sortie', sortie]).status, 0);
  const f = path.join(sortie, '84', '84999.json'), avant = readFileSync(f, 'utf8'), j = JSON.parse(avant);
  j.proprietaires.push(['TESTONI JEANNE', U(99), 'AUPM', '0']); writeFileSync(f, JSON.stringify(j));
  const r = spawnSync('python3', ['-I', '-B', REGLE, '--verifier', '--sortie', sortie], { encoding: 'utf8' });
  writeFileSync(f, avant);
  assert.equal(r.status, 1); assert.ok(!/TESTONI/.test(r.stdout + r.stderr));
});

console.log('2. Les fichiers livrés');
const LIVRES = path.join(MODULE, 'donnees', 'personnes-morales');
await essai('débroussaillement : la règle ne change plus aucune dénomination livrée', () => {
  const r = spawnSync('python3', ['-I', '-B', REGLE, '--verifier'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
// Contrôle écrit sans la règle : une civilité ou une parenté suivie d'un nom, chez un titulaire sans SIREN (« CHTE MME » est
// la Charente-Maritime).
const CIVILITE = /(?<!CHTE )\b(MR|MRS|MMES?|MLLE|MONSIEUR|MADAME|GERANTE?S?|HOIRIES?|HOIRS?|HERITIERS?|SUCCESSIONS?|CONSORTS?|CTS|EPOUX|VEUVE|VVE)\b[ .]+(?!(LE|LA|DE LA|SYNDIC)\b)[A-Z]{3,}/;
const plat = s => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
await essai('débroussaillement : aucune civilité suivie d’un nom, aucun identifiant à côté d’un nom masqué', () => {
  const fautes = [];
  let fichiers = 0;
  for (const dep of readdirSync(LIVRES).filter(d => /^\d/.test(d))) for (const f of readdirSync(path.join(LIVRES, dep))) {
    fichiers++;
    lire(path.join(LIVRES, dep, f)).proprietaires.forEach(([nom, siren], rang) => {
      const masque = [NON_NOMME, INDIVISION, SUCCESSION].includes(nom);
      if (masque ? siren : !/^\d{9}$/.test(siren) && CIVILITE.test(plat(nom))) fautes.push(`${dep}/${f} rang ${rang}`);
    });
  }
  assert.ok(fichiers > 200); assert.deepEqual(fautes, []);
});
await essai('parcelles publiques : même contrôle sur les fichiers de la France, s’ils sont là', () => {
  const D = path.join(RACINE, 'site', 'donnees', 'parcelles-publiques');
  if (!existsSync(path.join(D, 'index.json'))) { console.log('       (absents : récupérés au build)'); return; }
  const fautes = [];
  for (const dep of readdirSync(D).filter(d => /^\d/.test(d))) for (const f of readdirSync(path.join(D, dep)))
    lire(path.join(D, dep, f)).p.forEach(([nom, siren], rang) => { if (!siren && (CIVILITE.test(plat(nom)) || /\bPAR MM? (?!LE MAIRE)/.test(plat(nom)))) fautes.push(`${dep}/${f} rang ${rang}`); });
  assert.deepEqual(fautes, []);
});

console.log('3. Affichage et courrier d’une parcelle à nom masqué');
const pm = P.depuisPersonnesMorales(lire(path.join(sortie, '84', '84999.json')));
const parcelle = n => ({ idu: idu(n), section: 'A', numero: String(n), m2_total: 100, m2_gestionnaire: 100, m2_proprietaire: 0, m2_voisin: 0,
  m2_voie_privee: 0, gestionnaires: 'Commune', regles: '', par_responsable: { commune: 100 } });
const res = { parcelles: [parcelle(1), parcelle(2), parcelle(17)] };
const meta = { commune: 'Testville', insee: '84999', arrete: 'essai', rayon: 50, largeurs: {} };
const noms = { parIdu: P.fusionner(res.parcelles, pm, null), inclure: true, pm: true, commune: false, millesime: 2026 };
await essai('la parcelle garde son titulaire masqué, son groupe et son droit', () => {
  assert.equal(P.texteNoms(pm.get(idu(1))), NON_NOMME);
  assert.equal(P.texteNoms(pm.get(idu(900))), `${NON_NOMME} | ${NON_NOMME} (gérant, mandataire, gestionnaire)`);
  assert.deepEqual([pm.get(idu(1))[0].siren, pm.get(idu(3))[0].groupe], ['', '9']);
});
await essai('liste des riverains et courriers : les parcelles masquées y sont toutes, aucun nom inventé n’y revient', () => {
  const liste = E.riverainsCsv(res, meta, noms), lettres = E.courriers(res, meta, noms);
  for (const t of [liste, lettres]) { assert.ok(t.includes(NON_NOMME)); assert.ok(/A 1\b/.test(t) && /A 2\b/.test(t)); assert.ok(!/TESTONI|EXEMPLARD JEANNE/.test(t)); }
  assert.match(lettres, /courrier à faire à la main/);
});
await essai('deux parcelles masquées ne deviennent pas un seul propriétaire ; une société garde ses parcelles ensemble', () => {
  const nu = { siren: '', forme: 'AUPM', groupe: '0', adresse: '', droit: 'P', source: 'essai' }, sc = { ...nu, nom: 'SCI LES GALETS', siren: SIREN };
  const r = P.riverains(res.parcelles, new Map([[idu(1), [{ ...nu, nom: NON_NOMME }, sc]], [idu(2), [{ ...nu, nom: NON_NOMME }, sc]], [idu(17), [{ ...nu, nom: SUCCESSION }]]]));
  assert.deepEqual(r.map(x => `${x.nom} ${x.parcelles.length}`).sort(), [`${NON_NOMME} 1`, `${NON_NOMME} 1`, 'SCI LES GALETS 2', `${SUCCESSION} 1`].sort());
});
await essai('le courrier « au propriétaire de la parcelle » s’écrit sans nom', () => {
  const t = E.courrier(meta, { nom: 'Au propriétaire de la parcelle A 1', adresse: '', millesime: 2026, m2: 100, voies: ['rue des Galets'], parcelles: [{ section: 'A', numero: '1', m2: 100 }] });
  assert.match(t, /Au propriétaire de la parcelle A 1/); assert.match(t, /Parcelle cadastrée section A n° 1/); assert.match(t, /\[Adresse\]/);
  assert.match(E.courrier(meta), /À \[Nom du propriétaire\]/);
});

console.log('4. Parcelles publiques de toute la France');
await essai('« par M … » est coupé ; un prénom et un nom sous une forme publique sont écartés, même avec un SIREN', () => {
  const src = path.join(TMP, 'archives-france'), out = path.join(TMP, 'france');
  mkdirSync(src);
  writeFileSync(path.join(src, 'essai.zip'), zipStocke([{ nom: 'PM_26_NB_840.csv', donnees: csv([
    ['1', 'P', ['', '4', '9900', 'AUPM', 'MAIRIE DE TESTVILLE PAR M EXEMPLARD']], ['2', 'P', [SIREN, '9', '4110', 'EPIC', 'JEANNE EXEMPLARD']],
    ['3', 'P', [SIREN, '9', '4110', 'EPIC', 'REGIE DES GALETS']], ['4', 'P', [SIREN, '9', '7366', 'EPLS', 'EHPAD JEANNE EXEMPLARD']]]) }]));
  python(PUBLIQUES, '--archives', src, '--sortie', out);
  assert.deepEqual(lire(path.join(out, '84', '84999.json')).p.map(p => p[0]), ['MAIRIE DE TESTVILLE', 'REGIE DES GALETS', 'EHPAD JEANNE EXEMPLARD']);
});

rmSync(TMP, { recursive: true, force: true });
console.log(`\n${reussis} réussis, ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
