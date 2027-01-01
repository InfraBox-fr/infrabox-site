// Essais de tout ce que DiaLog publie, module « Arrêtés de voirie » (25/12/2026) : js/dialog.mjs, règles et découpage.
//   node outils/essais-arretes-dialog.mjs
//  1. Remise en forme des fichiers allégés.  2. Les mots.  3. L'index et la recherche.  4. Les règles sur des tracés.
//  5. La page.  6. Les fichiers publiés (sautés si l'archive n'est pas installée : site/modules/arretes/donnees/dialog/).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../site/modules/arretes/js/dialog.mjs';
import * as Dec from '../site/modules/arretes/js/reseau-decoupe.mjs';
import { ETATS, evaluer } from '../site/modules/arretes/js/regles.mjs';
import { natureDe } from '../site/modules/arretes/js/affichage.mjs';
import { contientPersonne } from '../site/modules/arretes/js/personnes.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'arretes'), DOSSIER = path.join(MODULE, 'donnees', 'dialog');
let reussis = 0, echecs = 0, sautes = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}
const sauter = (nom, pourquoi) => { sautes++; console.log(`  --   ${nom} (sauté : ${pourquoi})`); };
const J = '2026-12-25', U = i => `01a1887a-2dfb-7e0c-a4fd-e70cd37b${String(i).padStart(4, '0')}`;

console.log('1. Remise en forme');
// « polyline » : l'exemple publié par l'auteur du format (38.5,-120.2 ; 40.7,-120.95 ; 43.252,-126.453)
const EXEMPLE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
essai('tracé encodé : l’exemple public du format ; ligne, plusieurs lignes, point, mélange, rien', () => {
  assert.deepEqual(D.decoder(EXEMPLE), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  assert.equal(D.geometrie({ L: [EXEMPLE] }).type, 'LineString'); assert.equal(D.geometrie({ L: [EXEMPLE, EXEMPLE] }).type, 'MultiLineString');
  assert.deepEqual(D.geometrie({ P: '_p~iF~ps|U' }), { type: 'Point', coordinates: [-120.2, 38.5] });
  assert.equal(D.geometrie({ L: [EXEMPLE], P: '_p~iF~ps|U' }).geometries.length, 2); assert.equal(D.geometrie(null), null);
});
const brut = () => ({ format: 'infrabox-arretes/1', commune: { insee: '99999', nom: 'Essai' }, releve: { date: J, allege: 1 }, organisations: [{ siret: '1'.repeat(14), nom: 'Métropole Essai', genre: 'intercommunalité' }],
  voies: { 0: { nom: 'Rue Haute', geom: { L: [EXEMPLE] }, g: 1 }, 1: { nom: 'Rue Haute', geom: { L: [EXEMPLE] }, g: 1 }, 2: { nom: 'Rue Basse' } },
  arretes: [{ u: U(1), n: '2026-12', t: 'p', d: '2026-01-05', m: 'v', x: { vitesse_kmh: [30] }, o: 0, v: [0] },
    { u: U(2), t: 't', d: '2026-12-01', f: '2026-12-31', m: 'is', q: 'e', h: 1, o: 0, v: [1, 2], l: 'https://exemple.org/a.pdf',
      z: [{ m: 'i', x: ['véhicules de plus de 3,5 t'], s: ['riverains', 'secours'], p: [{ j: [1, 2, 3, 4, 5], h: [[480, 1080]] }], v: [0] }, { m: 's', v: [1] }] }] });
essai('un relevé allégé retrouve tous les champs du module', () => {
  const doc = D.completer(brut()), [a, b] = doc.arretes;
  assert.equal(a.id, `dialog-${U(1)}`); assert.equal(a.numero, '2026-12'); assert.deepEqual(a.mesures, ['limitation de vitesse']); assert.equal(a.type, 'permanent'); assert.equal(a.organisation, 'Métropole Essai');
  assert.deepEqual(a.voies, [{ cle: '0', fiabilite: 'donnée structurée' }]); assert.equal(a.lien_dialog, `https://dialog.beta.gouv.fr/regulations/${U(1)}`); assert.equal(a.lien, null);
  assert.match(b.numero, /^DiaLog-[0-9a-f]{10}$/); assert.ok(b.sans_numero && b.prolonge); assert.equal(b.portee, 'emplacement'); assert.equal(doc.voies[0].rattachement, 'DiaLog'); assert.equal(doc.voies[0].groupe, 1); assert.equal(doc.voies[2].geom, null);
  assert.equal(natureDe(a), 'vitesse'); assert.ok(D.estAllege(doc));
});
essai('gabarit : rangé avec les poids lourds ; deux familles inconnues n’en font qu’une', () => {
  const d = brut(); d.arretes[0].m = 'gi'; assert.equal(natureDe(D.completer(d).arretes[0]), 'poids');
  const e = brut(); e.arretes[0].m = 'x?'; assert.deepEqual(D.completer(e).arretes[0].mesures, ['(autre mesure)']);
});
essai('paquets et échus : mêmes dossiers, dans dialog/ aussi ; jamais d’autre chemin', () => {
  const doc = d => ({ releve: { decoupe: { dossier: d } } }), f = d => Dec.adresseFichier(doc(d), 't-01.json');
  assert.equal(f('dialog/commune-2A004'), 'donnees/dialog/commune-2A004/t-01.json'); assert.equal(f('dialog/reseau-24290031400012'), 'donnees/dialog/reseau-24290031400012/t-01.json'); assert.equal(f('reseau-24290031400012'), 'donnees/reseau-24290031400012/t-01.json');
  for (const d of ['../commune-29019', 'dialog/../x', 'dialog/commune-29019/..', 'dialog/', 'commune-1']) assert.equal(f(d), null, d);
  assert.equal(D.completerPaquet({ voies: { 3: { L: [EXEMPLE] } } }).voies[3].type, 'LineString');
});

console.log('2. Les mots');
const ev = d => evaluer(D.completer(d), { aujourdhui: J }).arretes;
essai('en vigueur au …, échu, hors période, sans date de fin ; un acte de mairie garde ses mots', () => {
  const cas = (o, jour = J) => { const d = brut(); d.arretes = [{ ...d.arretes[0], ...o }]; const a = evaluer(D.completer(d), { aujourdhui: jour }).arretes[0]; return [D.etatDit(a, jour, ETATS), D.motifDit(a, ETATS)]; };
  assert.deepEqual(cas({}), ['en vigueur au 25/12/2026', 'permanent depuis le 05/01/2026, sans date de fin dans DiaLog']);
  assert.equal(cas({ t: 't', f: '2026-12-24' })[0], 'échu'); assert.equal(cas({ t: 't', f: '2026-12-25' })[0], 'en vigueur au 25/12/2026', 'le dernier jour compte');
  assert.equal(cas({ t: 't', d: '2027-01-02', f: '2027-01-09' })[0], 'hors période : dès le 02/01/2027'); assert.equal(cas({ d: '2027-01-02' })[0], 'hors période : dès le 02/01/2027'); assert.equal(cas({ t: 't' })[0], 'sans date de fin');
  assert.equal(D.etatDit({ source: 'docman', etat: ETATS.VIVANT }, J, ETATS), 'en vigueur, d’après les dates');
});
essai('les jours de la mesure : en vigueur, mais hors période ce jour-là ; dans le doute, rien n’est retranché', () => {
  const a = (p, plus = {}) => ({ detail: [{ m: 'i', p, ...plus }] });          // 25/12/2026 : un vendredi
  assert.ok(D.sAppliqueLe(a([{ j: [5] }]), J)); assert.ok(!D.sAppliqueLe(a([{ j: [6, 7] }]), J)); assert.ok(D.sAppliqueLe(a([{ j: [6] }], { pn: 40 }), J)); assert.ok(D.sAppliqueLe(a(undefined), J)); assert.ok(D.sAppliqueLe({}, J));
  assert.ok(!D.sAppliqueLe(a([{ d: '2026-12-26', f: '2026-12-27' }]), J));
  const d = brut(); d.arretes[1].z = [{ m: 'i', p: [{ j: [6, 7] }] }]; assert.equal(D.etatDit(ev(d)[1], J, ETATS), 'en vigueur, hors période ce jour');
});
essai('une mesure en clair : véhicules, exceptions, jours et heures ; voies seulement si elles diffèrent', () => {
  const [a, b] = ev(brut());
  assert.deepEqual(D.mesuresDites(a), [{ texte: 'Vitesse limitée à 30 km/h', voies: null }]);
  assert.deepEqual(D.mesuresDites(b), [{ texte: 'Circulation interdite aux véhicules de plus de 3,5 t ; sauf riverains, secours ; du lundi au vendredi, de 8 h à 18 h', voies: ['1'] }, { texte: 'Stationnement interdit', voies: ['2'] }]);
  assert.equal(D.joursDits([6, 7]), 'les samedi et dimanche'); assert.equal(D.joursDits([1, 3, 5]), 'les lundi, mercredi et vendredi'); assert.equal(D.joursDits([1, 2, 3, 4, 5, 6, 7]), ''); assert.equal(D.joursDits([2]), 'le mardi');
  assert.equal(D.periodeDite({ d: '2026-12-01', f: '2026-12-01', h: [[510, 1439]] }), 'le 01/12/2026, de 8 h 30 à 24 h');
});
essai('aucun mot qui qualifie un acte ; la mention dit les deux limites', () => {
  const mots = ['js/dialog.mjs', 'js/app.mjs', 'js/terrain.mjs', 'index.html'].map(f => readFileSync(path.join(MODULE, f), 'utf8').replace(/\/\/.*$/gm, '')).join('\n');
  assert.ok(!/ill[ée]gal|caduc|obsol[èe]te/i.test(mots)); assert.match(D.MENTION, /pas de valeur juridique/); assert.match(D.MENTION, /pas complet/);
});

console.log('3. L’index');
const INDEX = D.indexValide({ releve: J, totaux: {}, communes: { 29019: [1200, 3, 0], '01004': [0, 0, 1] }, organisations: [
  { siret: '24290031400012', nom: 'Brest Métropole', genre: 'intercommunalité', code: '242900314', n: [1641, 0, 0] }, { siret: '21290019800010', nom: 'Brest', genre: 'commune', code: '29019', n: [1, 0, 0] },
  { siret: '22700001500015', alias: ['22700001500999'], nom: 'Département : Haute-Saône', genre: 'département', code: '70', n: [11, 0, 0] }, { siret: '13000170400589', nom: 'Direction interdépartementale des routes Ouest', genre: 'DIR', n: [2, 0, 0] }] });
essai('recherche : sans accent, par morceaux de mots, par genre ; les communes n’y sont pas ; peu de réponses', () => {
  const q = t => D.chercher(INDEX, t).map(o => o.nom);
  assert.deepEqual(q('brest'), ['Brest Métropole']); assert.deepEqual(q('haute saone'), ['Département : Haute-Saône']); assert.deepEqual(q('DIR ouest'), ['Direction interdépartementale des routes Ouest']);
  assert.deepEqual(q('departement'), ['Département : Haute-Saône']); assert.deepEqual(q('b'), []); assert.deepEqual(q('zzz'), []); assert.deepEqual(q('  '), []);
  const gros = { ...INDEX, organisations: Array.from({ length: 300 }, (_, i) => ({ siret: String(i).padStart(14, '0'), nom: `Département : D${i}`, genre: 'département', n: [i, 0, 0] })) }; assert.equal(D.chercher(gros, 'departement').length, 6);
});
essai('propositions : le nom exact d’abord, même sans arrêté ; puis les communes pourvues, les organisations, le reste', () => {
  const c = (nom, plein) => ({ nom, plein }), dit = (l, q) => D.ranger(l, [{ nom: 'Département : Savoie' }], q, x => x.plein).map(x => x.nom);
  assert.deepEqual(dit([c('Savins', false), c('Savigny', true), c('La Savine', true)], 'sav'), ['Savigny', 'Département : Savoie', 'Savins', 'La Savine']);
  assert.deepEqual(dit([c('Savigny', true), c('Savins', false)], 'savins')[0], 'Savins');
});
essai('organisation par SIRET ou autre SIRET, par code ; nombres dits sans les zéros', () => {
  assert.equal(D.organisation(INDEX, '22700001500999').code, '70'); assert.equal(D.organisation(INDEX, '9'), null); assert.equal(D.organisationDe(INDEX, 'intercommunalité', '242900314').nom, 'Brest Métropole');
  assert.equal(D.nombresDits([1, 0, 0]), '1 en vigueur'); assert.equal(D.nombresDits([0, 2, 3]), '2 hors période, 3 échus'); assert.equal(D.nombresDits([0, 0, 1]), '1 échu'); assert.deepEqual(D.nombresCommune(INDEX, '29019'), [1200, 3, 0]); assert.equal(D.nombresCommune(INDEX, '84089'), null);
});
essai('rien pour une commune : ne pas laisser croire qu’elle n’a pas d’arrêté ; index absent : le dire autrement', () => {
  assert.match(D.phraseVide('Lille', INDEX), /Au 25\/12\/2026.*aucun arrêté pour Lille.*ne veut pas dire/); assert.match(D.phraseVide('Lille', D.indexValide(null)), /ne répondent pas/);
  for (const x of [null, {}, { organisations: [] }, { organisations: {}, communes: {}, releve: J }]) assert.equal(D.indexValide(x).releve, null);
});
essai('une commune relevée sur le site de sa mairie garde son relevé ; une autre relevée jadis dans DiaLog suit DiaLog', () => {
  const site = { communes: [{ insee: '84089', lecteurs: ['docman'] }, { insee: '13103', lecteurs: ['dialog'] }] };
  assert.ok(D.releveDeMairie(site, INDEX, '84089')); assert.equal(D.releveDeMairie(site, INDEX, '13103'), null); assert.ok(D.releveDeMairie(site, D.indexValide(null), '13103'), 'archive absente : l’ancien relevé sert encore');
});

console.log('4. Les règles sur des tracés');
const paire = (o1, o2, voies) => { const d = brut(); d.voies = voies || d.voies; d.arretes = [{ ...d.arretes[0], u: U(1), n: '1', ...o1 }, { ...d.arretes[0], u: U(2), n: '2', ...o2 }]; return evaluer(D.completer(d), { aujourdhui: J }).signalements; };
essai('deux vitesses sur un même tracé : signalé ; deux tracés d’une même rue : ce n’est ni une incompatibilité ni un doublon', () => {
  assert.ok(paire({}, { x: { vitesse_kmh: [50] } }).some(s => s.regle === 'R3'));
  assert.equal(paire({}, { x: { vitesse_kmh: [50] }, v: [1] }).length, 0);
  assert.equal(paire({}, { v: [2] }).length, 0, 'deux rues');
});
essai('même contenu : seulement si les jours, les véhicules et les exceptions sont aussi les mêmes', () => {
  const r6 = (o1, o2) => paire(o1, o2).find(s => s.regle === 'R6'), z = s => ({ z: [{ m: 'v', k: 30, s }] });
  assert.match(r6(z(['bus et cars']), z(['bus et cars'])).message, /même contenu/); assert.doesNotMatch(r6(z(['bus et cars']), z(['secours'])).message, /même contenu/);
});
essai('un permanent ancien de DiaLog n’est pas « à vérifier » : personne n’y a cherché d’abrogation', () => {
  const d = brut(); d.arretes = [{ ...d.arretes[0], d: '1999-01-01' }]; assert.equal(evaluer(D.completer(d), { aujourdhui: J }).signalements.length, 0);
});
essai('un arrêté sur deux tracés du même groupe n’est jamais comparé à lui-même ; un échu gardé par DiaLog n’est pas un signalement', () => {
  const d = brut(); d.arretes = [{ ...d.arretes[0], v: [0, 1] }]; assert.equal(evaluer(D.completer(d), { aujourdhui: J }).signalements.length, 0);
  const e = brut(); e.arretes = [{ ...e.arretes[1], f: '2026-12-02' }]; assert.ok(!evaluer(D.completer(e), { aujourdhui: J }).signalements.some(s => s.regle === 'R1'));
});

console.log('5. La page');
essai('les identifiants que la page appelle existent ; plus aucune liste déroulante de toutes les communes ou organisations', () => {
  const html = readFileSync(path.join(MODULE, 'index.html'), 'utf8'), js = ['app.mjs', 'terrain.mjs'].map(f => readFileSync(path.join(MODULE, 'js', f), 'utf8')).join('\n');
  for (const id of ['commune', 'suggestions', 'etat-index', 'l-org', 'f-org', 'th-fiab', 'lib-du', 'lib-au', 'principal', 't-communes']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!/communes-relevees|reseaux-releves/.test(html + js));
});

console.log('6. Fichiers publiés');
if (!existsSync(path.join(DOSSIER, 'index.json'))) sauter('fichiers de donnees/dialog/', 'archive non installée : bash outils/build/recuperer_arretes_dialog.sh');
else {
  const lire = f => JSON.parse(readFileSync(path.join(DOSSIER, f), 'utf8')), index = lire('index.json'), noms = readdirSync(DOSSIER);
  const tous = noms.flatMap(f => (statSync(path.join(DOSSIER, f)).isDirectory() ? readdirSync(path.join(DOSSIER, f)).map(g => `${f}/${g}`) : [f]));
  essai('aucun fichier de plus de 1 Mo ; index sous 150 ko ; le compte de _archive.json est juste', () => {
    for (const f of tous) assert.ok(statSync(path.join(DOSSIER, f)).size <= 1e6, `${f} : ${statSync(path.join(DOSSIER, f)).size}`);
    assert.ok(statSync(path.join(DOSSIER, 'index.json')).size < 150e3); assert.equal(lire('_archive.json').fichiers, tous.filter(f => f.endsWith('.json') && f !== '_archive.json').length); assert.equal(lire('_archive.json').date, index.releve);
  });
  essai('l’index et les fichiers se répondent : une commune, un fichier ; une organisation, le sien', () => {
    const communes = noms.filter(f => /^commune-.{5}\.json$/.test(f)).map(f => f.slice(8, 13)).sort(); assert.deepEqual(communes, Object.keys(index.communes).sort());
    const reseaux = noms.filter(f => /^reseau-\d{14}\.json$/.test(f)).map(f => f.slice(7, 21)).sort(); assert.deepEqual(reseaux, index.organisations.filter(o => o.genre !== 'commune').map(o => o.siret).sort());
    assert.equal(index.organisations.length, index.totaux.organisations); assert.equal(Object.keys(index.communes).length, index.totaux.communes); for (const o of index.organisations) assert.ok(D.GENRES[o.genre], o.genre);
  });
  const vus = { textes: 0, arretes: 0 }, soucis = [];
  essai('chaque relevé, remis en forme par la page : nombres de l’index retrouvés, voies présentes, textes sûrs', () => {
    // Une civilité n'est admise que dans un nom de voie, juste après le type de voie : « Rue du Docteur Roux ».
    const VOIE_CIVILE = /(^|« )(rue|avenue|boulevard|allée|place|quai|square|impasse|chemin|cours|passage|route|pont)( du| de| de la| de l’)? (second |premier )?(docteur|dr|monsieur|madame|mademoiselle|maître|professeur|me|mme|mlle)(?= )/giu;
    const texteSur = (t, f) => { vus.textes++; if (/[<>@]|https?:/.test(t) || contientPersonne(t.replace(VOIE_CIVILE, '$1$2'))) soucis.push(`${f} : ${t}`); };
    for (const o of index.organisations) texteSur(o.nom, 'index');
    for (const f of tous.filter(x => /^(commune|reseau)-[^/]+\.json$/.test(x))) {
      const doc = lire(f), brutes = JSON.stringify(doc.arretes[0] || {}); assert.ok(!/"(title|titre|nom_demandeur)"/.test(brutes), f);
      const d = D.completer(doc), dossier = d.releve.decoupe?.dossier; if (dossier) assert.equal(dossier, `dialog/${f.slice(0, -5)}`);
      for (const e of Dec.fichiersEchus(d)) { assert.ok(Dec.adresseFichier(d, e)); Dec.fusionnerEchus(d, D.completer(lire(`${f.slice(0, -5)}/${e}`), d.organisations)); }
      const { arretes } = evaluer({ ...d, voies: {} }, { aujourdhui: index.releve }), n = [0, 0, 0]; vus.arretes += arretes.length;
      for (const a of arretes) { n[a.etat === ETATS.VIVANT ? 0 : a.etat === ETATS.ECHU ? 2 : 1]++; for (const v of a.voies) assert.ok(d.voies[v.cle], `${f} ${a.id}`); assert.ok(!a.lien || /^https:\/\//.test(a.lien)); assert.ok(a.organisation, `${f} ${a.id}`); if (!a.sans_numero) texteSur(a.numero, f); for (const t of a.troncons) texteSur(t, f); }
      assert.deepEqual(n, f.startsWith('commune') ? index.communes[f.slice(8, 13)] : D.organisation(index, f.slice(7, 21)).n, f);
      for (const v of Object.values(d.voies)) texteSur(v.nom, f);
    }
    assert.deepEqual(soucis.slice(0, 10), [], `${soucis.length} textes`);
  });
  console.log(`       ${tous.length} fichiers, ${vus.arretes.toLocaleString('fr-FR')} arrêtés remis en forme, ${vus.textes.toLocaleString('fr-FR')} textes contrôlés`);
}

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
