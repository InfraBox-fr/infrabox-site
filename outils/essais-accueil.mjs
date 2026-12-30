// Essais de la page d'accueil (site/accueil/), sans navigateur, sans réseau ni dépendance installée.
// Lancer depuis la racine du dépôt :  node outils/essais-accueil.mjs
//
//  1. Données : les petits fichiers de site/accueil/donnees/ disent la même chose que leurs sources.
//     Le fichier partagé site/donnees/reseaux.json, s'il est là, a la forme attendue ; sinon la liste d'essai sert seule.
//     Les communes traversées par chaque réseau (donnees/reseaux/) sont connues du site, en même nombre que dans ce fichier.
//  2. Recherche : accents, « St », codes postaux, homonymes, département avant syndicat, nom inconnu, secours ;
//     DIR, départements et autoroutes par leurs autres noms et par un numéro de route.
//  3. Adresses et mémoire : aller et retour, adresses fausses, la commune seule va dans « infrabox_commune ».
//  4. Entrées : une seule liste ; le grand nombre est celui des lignes ; aucun zéro, aucun total mélangé ; l'attribution.
//  5. Liens de chaque ligne, pour chaque type de collectivité et dans les trois modes : la cible existe.
//  6. La page : ordre des feuilles, ancien accueil retiré, script (réseau, position, HTML), corrections de passage.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { fabriquer, sources } from './accueil/construire_donnees.mjs';
import * as C from '../site/accueil/accueil-calcul.mjs';
import { MODELES as MODELES_PUBLIES } from '../site/modules/publication-arretes/js/modeles.mjs';
import { communeDeLAdresse } from '../site/modules/infratrafic/js/adresse-page.mjs';
import { RUBRIQUES } from '../site/mobile/site-mobile-calcul.mjs';

const SITE = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'site'), DONNEES = path.join(SITE, 'accueil', 'donnees');
const texte = (...p) => readFileSync(path.join(SITE, ...p), 'utf8'), json = (...p) => JSON.parse(texte(...p));
let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
}
const html = texte('index.html'), mjs = texte('accueil', 'accueil.mjs'), css = texte('accueil', 'accueil.css'), calcul = texte('accueil', 'accueil-calcul.mjs');
/** Tableau ou objet écrit en tête de script dans la page : « const NOM = … ; » à huit espaces de la marge. */
function dansLaPage(nom) {
  const i = html.indexOf(`        const ${nom} = `), fermant = html[i + `        const ${nom} = `.length] === '[' ? ']' : '}', j = html.indexOf(`\n        ${fermant};`, i);
  assert.ok(i > 0 && j > i, `${nom} introuvable dans la page`);
  // Les noms définis ailleurs dans la page (familles, fonctions de texte) sont neutres : seuls comptent les éléments du tableau.
  const neutre = new Proxy(() => '', { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? undefined : {}) });
  return new Function('ailleurs', `with (ailleurs) { ${html.slice(i, j)}\n${fermant}; return ${nom}; }`)(new Proxy({}, { has: (t, k) => typeof k === 'string' && k !== nom && !(k in globalThis), get: (t, k) => (k === Symbol.unscopables ? undefined : neutre) }));
}

// DiaLog en petit (les vrais fichiers ne sont pas dans Git : outils/arretes/releve_dialog.py) ; n : [en vigueur, pas commencés, échus].
const DIALOG_PUBLIE = existsSync(path.join(SITE, 'modules', 'arretes', 'donnees', 'dialog', 'index.json')) ? json('modules', 'arretes', 'donnees', 'dialog', 'index.json') : null;
const DIALOG_ESSAI = { releve: '2026-12-25', totaux: { organisations: 5, communes: 3 }, communes: { 13103: [7, 1, 19], 29019: [0, 2, 1], '01004': [0, 0, 3] }, organisations: [
  { siret: '13000176100365', nom: 'Direction interdépartementale des routes Méditerranée', genre: 'DIR', n: [0, 0, 1] }, { siret: '13000170400589', nom: 'Direction interdépartementale des routes Ouest', genre: 'DIR', n: [2, 0, 0] },
  { siret: '22120001700012', nom: 'Département : Aveyron', genre: 'département', code: '12', n: [240, 3, 40] }, { siret: '24290031400012', nom: 'Brest Métropole', genre: 'intercommunalité', code: '242900314', n: [1641, 0, 0] },
  { siret: '21010004000014', nom: 'Ambérieu-en-Bugey', genre: 'commune', code: '01004', n: [0, 0, 3] }] };

console.log('1. Données');
const S = sources();
essai('fichiers identiques à ce que donnent les sources (poids des communes, tirés de comptes mensuels : 0 à 9 seulement)', () => {
  const attendus = fabriquer(S), sansPoids = (t) => t.replace(/\t\d$/gm, '');
  const presents = [...readdirSync(DONNEES).filter((x) => !['territoires', 'reseaux', 'reseaux-carte', 'ponts-departements', 'voirie'].includes(x)), ...readdirSync(path.join(DONNEES, 'territoires')).map((x) => `territoires/${x}`)].sort();
  assert.deepEqual(presents, Object.keys(attendus).sort(), 'relancer outils/accueil/construire_donnees.mjs');
  for (const [nom, t] of Object.entries(attendus)) {
    const lu = readFileSync(path.join(DONNEES, nom), 'utf8');
    if (nom === 'communes.txt') { assert.equal(sansPoids(lu), sansPoids(t), nom); assert.ok(lu.trimEnd().split('\n').every((l) => /^(\d{5}|2[AB]\d{3})\t[^\t]+\t\d$/.test(l)), 'code, nom, poids'); } else assert.ok(lu === t, `${nom} : relancer outils/accueil/construire_donnees.mjs`);
  }
});
essai('débroussaillement : mêmes départements que le module, en tout ou en partie', () => {
  const { departements } = json('modules', 'debroussaillement', 'donnees', 'arretes.json'), qui = (cas) => Object.values(departements).filter((d) => d.soumis === cas).map((d) => d.dep).sort();
  assert.deepEqual(C.OLD_SOUMIS, qui('oui')); assert.deepEqual(C.OLD_PARTIEL, qui('partiel'));
  assert.ok(C.OLD_SOUMIS.includes('84') && C.OLD_SOUMIS.includes('13') && !C.OLD_SOUMIS.includes('59'));
  for (const d of [...C.OLD_SOUMIS, ...C.OLD_PARTIEL]) assert.ok(C.DEPARTEMENTS[d], d);
});
essai('membres : Métropole d’Aix-Marseille-Provence, un syndicat, un département, comme dans perimetres.json', () => {
  const lignes = C.lireCollectivites(readFileSync(path.join(DONNEES, 'collectivites.txt'), 'utf8'));
  for (const [type, groupe] of [['epci', 'epci'], ['syndicat', 'syndicats']]) for (const code of type === 'epci' ? ['200054807'] : Object.keys(S.perimetres.syndicats).slice(0, 3)) {
    const x = lignes.find((y) => y.type === type && y.code === code);
    assert.deepEqual(Object.keys(C.membres(json('accueil', 'donnees', 'territoires', `${x.dossier}.json`), x)).sort(), Object.keys(S.perimetres[groupe][code].communes).filter((i) => !C.estArrondissement(i)).sort());
  }
  const vaucluse = C.membres(json('accueil', 'donnees', 'territoires', '84.json'), { type: 'departement', code: '84' });
  assert.equal(vaucluse['84089'], 'Pertuis'); assert.ok(Object.keys(vaucluse).every((i) => i.startsWith('84')));
});
essai('poids : rien de lourd ; un territoire tient en 20 Ko compressés', () => {
  const poids = (...p) => gzipSync(readFileSync(path.join(SITE, ...p))).length;
  for (const f of readdirSync(path.join(DONNEES, 'territoires'))) assert.ok(poids('accueil', 'donnees', 'territoires', f) < 20 * 1024, f);
  assert.ok(poids('accueil', 'donnees', 'collectivites.txt') < 40 * 1024);
  assert.ok(poids('accueil', 'accueil.mjs') + poids('accueil', 'accueil-calcul.mjs') + poids('accueil', 'accueil.css') + poids('accueil', 'donnees', 'listes.mjs') < 40 * 1024);
});
const ESSAI = JSON.parse(readFileSync(new URL('./accueil/reseaux-essai.json', import.meta.url), 'utf8')), PARTAGE = path.join(SITE, 'donnees', 'reseaux.json');
essai(`réseaux : ${existsSync(PARTAGE) ? 'fichier partagé et liste d’essai' : 'liste d’essai seule, fichier partagé absent'} ; forme, codes, poids`, () => {
  const formes = [ESSAI];
  if (existsSync(PARTAGE)) { const t = readFileSync(PARTAGE, 'utf8'), j = JSON.parse(t); assert.ok(Buffer.byteLength(t) <= 60 * 1024, '60 Ko au plus'); assert.notEqual(j.version, 'essai', 'la liste d’essai ne se publie pas'); formes.push(j); }
  for (const f of formes) {
    const l = C.lireReseaux(f); assert.equal(l.length, f.reseaux.length, 'une entrée illisible'); assert.equal(new Set(l.map((x) => x.type + x.id)).size, l.length, 'identifiants uniques');
    for (const x of l) {
      assert.ok(x.departements.length && x.departements.every((d) => C.DEPARTEMENTS[d]), `${x.id} : départements`);
      if (x.type === 'metropole') { assert.ok(S.perimetres.epci[x.id.replace('metropole-', '')], `${x.id} : intercommunalité inconnue`); continue; }
      assert.deepEqual(C.lireAdresse(`#${x.type}=${x.type === 'departement' ? x.departements[0] : x.id}`)?.type, x.type);
      if (x.type !== 'departement') { assert.ok(x.routes.length, `${x.id} : routes`); for (const n of x.routes) assert.equal(C.routeDe(n), n, `${x.id} ${n}`); }
      // l'index de DiaLog vient d'une archive (hors de git) : absent, seule la forme du SIRET est contrôlée
      if (x.reseauArretes && DIALOG_PUBLIE) assert.ok([...json('modules', 'arretes', 'donnees', 'index.json').reseaux, ...DIALOG_PUBLIE.organisations].some((y) => y.siret === x.reseauArretes || y.alias?.includes(x.reseauArretes)), `${x.id} : arrêtés`);
      else if (x.reseauArretes) assert.match(x.reseauArretes, /^\d{14}$/);
    }
    assert.ok(!/<|https?:|\.(png|svg|jpe?g|webp)/i.test(JSON.stringify(f.reseaux)), 'du texte seul, aucun logo');
    for (const [type, code] of [['departement', '13'], ['dir', 'dir-mediterranee'], ['autoroute', 'escota']]) assert.ok(C.reseauDe(l, { type, code }), `exemple du champ : ${code}`);
  }
  assert.deepEqual(C.lireReseaux(null), []); assert.deepEqual(C.lireReseaux({ reseaux: [null, {}, { type: 'dir', id: '<b>', nom: 'x' }, { type: 'autre', id: 'a', nom: 'A' }] }), []);
});
essai('réseaux : les communes traversées sont celles du site, sans arrondissement ; une liste pour chaque réseau ouvert, au nombre annoncé', () => {
  const listes = readdirSync(path.join(DONNEES, 'reseaux')).map((f) => f.replace(/\.json$/, '')), nomsDe = {};
  assert.ok(listes.length >= 30);
  for (const id of listes) {
    const t = readFileSync(path.join(DONNEES, 'reseaux', `${id}.json`), 'utf8'), l = JSON.parse(t); assert.ok(Buffer.byteLength(t) < 24 * 1024, `${id} : poids`); assert.ok(Object.keys(l).length > 0, id);
    for (const [i, nom] of Object.entries(l)) { assert.ok(!C.estArrondissement(i), `${id} ${i}`); const d = C.depDe(i); assert.equal((nomsDe[d] ??= json('accueil', 'donnees', 'territoires', `${d}.json`).communes)[i], nom, `${id} ${i}`); }
  }
  for (const [id, i] of [['dir-mediterranee', '13088'], ['dir-mediterranee', '13055'], ['escota', '13109'], ['escota', '13059']]) assert.ok(json('accueil', 'donnees', 'reseaux', `${id}.json`)[i], `${id} ${i}`);
  assert.ok(!json('accueil', 'donnees', 'reseaux', 'escota.json')['84089'], 'l’A51 passe en face de Pertuis, pas à Pertuis');
  if (existsSync(PARTAGE)) {
    const ouverts = C.lireReseaux(JSON.parse(readFileSync(PARTAGE, 'utf8'))).filter((x) => C.estReseau(x) && x.km); assert.deepEqual(listes.slice().sort(), ouverts.map((x) => x.id).sort(), 'relancer outils/accueil/communes_des_reseaux.py');
    // Écart toléré : le fichier partagé peut compter les arrondissements de Marseille, et un nouveau tracé ajoute ou ôte quelques communes de bord.
    for (const x of ouverts) { const n = Object.keys(json('accueil', 'donnees', 'reseaux', `${x.id}.json`)).length; assert.ok(Math.abs(n - x.communes) <= Math.max(4, 0.02 * x.communes), `${x.id} : ${n} communes ici, ${x.communes} dans reseaux.json`); }
  }
});

console.log('2. Recherche');
const RESEAUX = C.lireReseaux(ESSAI);
const TOUTES = [...C.lireCollectivites(readFileSync(path.join(DONNEES, 'collectivites.txt'), 'utf8'), RESEAUX), ...C.lireCommunes(readFileSync(path.join(DONNEES, 'communes.txt'), 'utf8'))];
const noms = (t) => C.chercher(TOUTES, t).map((x) => `${x.type}:${x.nom}`);
essai('« Vaucluse » donne d’abord le département, « Paris » d’abord la ville', () => { assert.equal(noms('Vaucluse')[0], 'departement:Vaucluse'); assert.equal(noms('vaucluse')[0], 'departement:Vaucluse'); assert.equal(noms('Paris')[0], 'commune:Paris'); });
essai('accents, tirets, « St » et « dir med »', () => {
  assert.equal(noms('pertuis')[0], 'commune:Pertuis'); assert.ok(noms('st denis').some((x) => x === 'commune:Saint-Denis'));
  assert.equal(noms('dir med')[0], 'dir:DIR Méditerranée'); assert.ok(noms('aix').some((x) => /^epci:Métropole d'Aix-Marseille/.test(x)));
});
essai('réseaux : les mots des agents', () => {
  for (const t of ['CD13', 'cd 13', 'conseil départemental 13', 'Conseil départemental des Bouches-du-Rhône', 'département 13', 'département du 13', '13', 'bouches du rhone']) assert.equal(noms(t)[0], 'departement:Bouches-du-Rhône', t);
  for (const t of ['CD 2A', '2a']) assert.equal(noms(t)[0], 'departement:Corse-du-Sud', t);
  for (const t of ['DIRMED', 'dir méditerranée', 'DIR Med', 'Direction interdépartementale des routes Méditerranée']) assert.equal(noms(t)[0], 'dir:DIR Méditerranée', t);
  assert.equal(noms('Escota')[0], 'autoroute:Escota'); assert.deepEqual(noms('Vinci').slice(0, 2).sort(), ['autoroute:ASF', 'autoroute:Escota']);
  assert.deepEqual(noms('dir'), ['dir:DIR Centre-Est', 'dir:DIR Méditerranée', 'dir:DIR Ouest', 'dir:DGTM Guyane']); assert.deepEqual(noms('direction interdépartementale'), noms('dir'));
  assert.equal(noms('AURA')[0], 'region:Région Auvergne-Rhône-Alpes'); assert.match(noms('AMP')[0], /^epci:Métropole d'Aix-Marseille/); assert.match(noms('MAMP')[0], /^epci:/);
  assert.deepEqual(noms('Collectivité de Corse').sort(), ['departement:Corse-du-Sud', 'departement:Haute-Corse']); assert.equal(noms('2B')[0], 'departement:Haute-Corse'); assert.equal(C.homonymes(C.chercher(TOUTES, '2B'), '2B').length, 0);
});
essai('réseaux : un numéro de route donne ceux qui la gèrent, avec leur sorte et rien d’autre', () => {
  for (const [t, n] of [['A50', 'A50'], ['autoroute 50', 'A50'], ['Autoroute A 50', 'A50'], ['RN 113', 'N113'], ['nationale 113', 'N113'], ['RD 973', 'D973'], ['a6b', 'A6B'], ['Aix 13', null], ['84120', null], ['2A004', null], ['13', null], ['', null]]) assert.equal(C.routeDe(t), n, t);
  assert.deepEqual(noms('A50').sort(), ['autoroute:Escota', 'dir:DIR Méditerranée']); assert.deepEqual(noms('RN 113'), ['dir:DIR Méditerranée']); assert.deepEqual(noms('N7').sort(), ['dir:DIR Centre-Est', 'region:Région Auvergne-Rhône-Alpes']);
  assert.equal(C.precision(C.chercher(TOUTES, 'N182')[0]), 'Routes concédées');
  assert.deepEqual(C.chercher(TOUTES, 'A50').map(C.precision).sort(), ['Autoroutes', 'Routes de l’État']); assert.equal(C.precision(C.chercher(TOUTES, 'RN 113')[0]), 'Routes de l’État'); assert.equal(C.precision(C.chercher(TOUTES, 'Escota')[0]), 'Autoroutes');
  assert.equal(C.urlCommunes('A50'), null, 'un numéro de route ne part pas vers le service des communes'); for (const t of ['13', 'CD13', 'cd 2A']) assert.equal(C.urlCommunes(t), null, t);
  assert.match(C.introuvable('RD 973'), /gérée par le département/); assert.match(C.introuvable('A999'), /qui gère l’A999/); assert.match(C.introuvable('Pertuys'), /Vérifiez l'orthographe/);
});
essai('réseaux : une commune au nom exact passe avant l’autre nom d’un réseau ; à plusieurs, l’agent choisit', () => {
  const l = [...C.lireCollectivites('', C.lireReseaux({ reseaux: [{ type: 'autoroute', id: 'x', nom: 'Société X', alias: ['Pertuis'], routes: ['A1'], departements: ['59'] }] })), ...C.communesDuService([{ nom: 'Pertuis', code: '84089', population: 1 }])];
  assert.deepEqual(C.chercher(l, 'pertuis').map((x) => x.type), ['commune', 'autoroute']); assert.equal(C.homonymes(C.chercher(l, 'pertuis'), 'pertuis').length, 0);
  for (const t of ['A50', 'Vinci', 'DIR']) { const m = C.homonymes(C.chercher(TOUTES, t), t); assert.ok(m.length >= 2, t); assert.match(C.aChoisir(m, t), /choisissez l[ae] (vô|v)tre dans la liste/); }
  assert.match(C.aChoisir(C.homonymes(C.chercher(TOUTES, 'A50'), 'A50'), 'A50'), /^Plusieurs services gèrent l’A50/); assert.equal(C.homonymes(C.chercher(TOUTES, 'Escota'), 'Escota').length, 0);
});
essai('réseaux : fichier absent, les onze DIR et tous les départements restent ; champ vide, un exemple de chaque sorte', () => {
  const l = C.lireCollectivites(null, []); assert.equal(l.filter((x) => x.type === 'dir').length, 11); assert.equal(l.filter((x) => x.type === 'departement').length, Object.keys(C.DEPARTEMENTS).length);
  assert.equal(C.chercher(l, 'dirmed')[0].code, 'dir-mediterranee'); assert.equal(C.chercher(l, 'CD84')[0].nom, 'Vaucluse');
  assert.deepEqual(C.exemples(TOUTES).map((x) => `${x.nom}, ${C.precision(x)}`), ['Pertuis, Commune', 'Bouches-du-Rhône, Département', 'DIR Méditerranée, Routes de l’État', 'Escota, Autoroutes']); assert.equal(C.exemples(l).length, 3);
});
essai('six propositions au plus, sans doublon', () => { for (const t of ['saint', 'aix', 'la', 'ville', 'mar']) { const r = C.chercher(TOUTES, t); assert.ok(r.length <= 6, t); assert.equal(new Set(r.map((x) => x.type + x.code)).size, r.length); } });
essai('homonymes : l’agent choisit ; un nom unique passe', () => {
  const r = C.chercher(TOUTES, 'Saint-Denis'); assert.ok(C.homonymes(r, 'saint-denis').length >= 2);
  assert.equal(C.homonymes(C.chercher(TOUTES, 'Pertuis'), 'Pertuis').length, 0);
  const partage = C.chercher(C.communesDuService([{ nom: 'Pertuis', code: '84089' }, { nom: 'Ansouis', code: '84002' }]), '84120');
  assert.equal(partage.length, 2); assert.equal(C.homonymes(partage, '84120').length, 2, 'un code postal partagé ne choisit pas la commune');
});
essai('nom inconnu : les noms proches', () => { assert.equal(C.ressemblants(C.lireCommunes(readFileSync(path.join(DONNEES, 'communes.txt'), 'utf8')), 'Pertuys')[0].nom, 'Pertuis'); });
essai('service des communes : nom, code postal, code INSEE ; rien sous deux lettres ; entrées incomplètes écartées', () => {
  const q = (t, i) => new URL(C.urlCommunes(t, i)).searchParams;
  assert.equal(C.urlCommunes('P'), null); assert.match(q('Saint-Rémy & co').get('nom'), /^saint.r[ée]my/i); assert.ok(![...q('Saint-Rémy & co').keys()].some((k) => /co/.test(k)), 'le texte tapé reste dans son champ'); assert.equal(q('84120').get('codePostal'), '84120'); assert.equal(q('84089', true).get('code'), '84089');
  assert.deepEqual(C.communesDuService([{ nom: 'Ajaccio', code: '2A004' }, { nom: 'X' }, null, { code: '13001' }, { nom: 'Y', code: '<b>' }]).map((x) => x.code), ['2A004']);
  assert.deepEqual(C.communesDuService({ erreur: 1 }), []);
});

console.log('3. Adresses et mémoire');
essai('adresses : aller et retour ; les autres sont ignorées', () => {
  for (const [type, code] of [['commune', '84089'], ['commune', '2A004'], ['epci', '200054807'], ['syndicat', '258400000'], ['departement', '84'], ['dir', 'dir-mediterranee'], ['autoroute', 'escota'], ['region', 'region-auvergne-rhone-alpes']]) assert.deepEqual(C.lireAdresse(C.adresseDe({ type, code, nom: 'x' })), { type, code });
  assert.equal(C.adresseDe(C.PARTOUT), '#tout'); assert.equal(C.lireAdresse('#tout').type, 'tout'); assert.equal(C.adresseDe({ type: 'commune', code: null, nom: 'X' }), '');
  for (const h of ['', '#', '#mon-acces', '#inventaire-confirmer=abc', '#pilier-donnees', '#commune=', '#commune=<b>', '#pays=33', '#tout=1', '#region=<b>']) assert.equal(C.lireAdresse(h), null, h);
});
essai('script du haut de page : mêmes sortes d’adresses que l’accueil ; l’écran d’arrivée ne s’affiche pas avant un encart', () => {
  const code = /<script>\s*(\/\* Avant le premier affichage[\s\S]*?)<\/script>/.exec(html)[1];
  assert.deepEqual(/\^#\(([a-z|]+)\)=\|\^#tout\$/.exec(code)[1].split('|').sort(), [...C.TYPES].sort(), 'la liste d’accueil-calcul.mjs');
  const etat = (hash, stock = {}, state = null) => { const document = { documentElement: { dataset: {} } }; new Function('location', 'history', 'localStorage', 'document', code)({ hash }, { state }, { getItem: (k) => stock[k] ?? null }, document); return document.documentElement.dataset.accueil; };
  for (const type of C.TYPES) assert.equal(etat(C.adresseDe({ type, code: '13', nom: 'x' })), 'encart', type);
  assert.equal(etat('#tout'), 'encart'); assert.equal(etat(''), 'arrivee'); assert.equal(etat('#pilier-donnees/ponts'), 'non'); assert.equal(etat('', { infrabox_collectivite: '{}' }), 'encart'); assert.equal(etat('', { infrabox_collectivite: '{}' }, { changer: true }), 'arrivee');
});
essai('mémoire : seules les communes vont dans « infrabox_commune »', () => {
  const retenir = /function retenir\(c\) \{([\s\S]*?)\n\}/.exec(mjs)[1];
  assert.match(retenir, /if \(c\.type === 'commune'\) retenirCommune\(c\.code, c\.nom\)/);
  assert.equal((mjs.match(/setMyCommune\(/g) || []).length, 1, 'un seul endroit écrit la commune'); assert.equal((mjs.match(/ecrireDetail\(/g) || []).length, 1);
});

console.log('4. Entrées');
const INVENTAIRES = dansLaPage('INV_CATALOGUE'), ARRETES = C.indexArretes(json('modules', 'arretes', 'donnees', 'index.json'), DIALOG_ESSAI), RESUME = json('donnees', 'communes', 'resume.json');
const TABLEAUX = Object.fromEntries(['GUIDES_LIBRARY', 'PARCOURS', 'ECHEANCES', 'CALENDRIER', 'MODELES', 'MEMOS_ENTRETIEN', 'DIAGNOSTIC', 'GLOSSAIRE', 'INNOVATIONS'].map((n) => [n, dansLaPage(n)]));
const DOCS = C.compterDocumentation(TABLEAUX);
function releve(c) {
  if (C.estReseau(c)) { const x = C.reseauDe(RESEAUX, c); return x?.objets ? { osm: x.objets, peu: x.peu, date: x.objetsDate } : null; }
  if (c.type === 'tout') return { osm: RESUME.osm.totaux, date: '2026-12-06' };
  if (c.type === 'commune') { const f = json('donnees', 'communes', `${C.depDe(c.code)}.json`); return { osm: f[c.code].osm, date: f._meta.osm.date }; }
  const membres = C.membres(json('accueil', 'donnees', 'territoires', `${c.dossier || c.code}.json`), c), deps = [...new Set(Object.keys(membres).map(C.depDe))];
  return { ...C.additionner(membres, Object.assign({}, ...deps.map((d) => json('donnees', 'communes', `${d}.json`)))), date: '2026-12-06', communes: membres };
}
const syndicat = TOUTES.find((x) => x.type === 'syndicat' && x.dossier === '84') || TOUTES.find((x) => x.type === 'syndicat');
const CAS = { pertuis: { type: 'commune', code: '84089', nom: 'Pertuis' }, ansouis: { type: 'commune', code: '84002', nom: 'Ansouis' }, lille: { type: 'commune', code: '59350', nom: 'Lille' }, metropole: { type: 'epci', code: '200054807', nom: "Métropole d'Aix-Marseille-Provence", dossier: '13' },
  syndicat, vaucluse: { type: 'departement', code: '84', nom: 'Vaucluse' }, dir: { type: 'dir', code: 'dir-mediterranee', nom: 'DIR Méditerranée' }, dirComptee: { type: 'dir', code: 'dir-ouest', nom: 'DIR Ouest' }, dirSansArretes: { type: 'dir', code: 'dir-centre-est', nom: 'DIR Centre-Est' }, aveyron: { type: 'departement', code: '12', nom: 'Aveyron' }, escota: { type: 'autoroute', code: 'escota', nom: 'Escota' }, guyane: { type: 'dir', code: 'etat-guyane', nom: 'DGTM Guyane' }, region: { type: 'region', code: 'region-auvergne-rhone-alpes', nom: 'Région Auvergne-Rhône-Alpes' }, corse: { type: 'departement', code: '2A', nom: 'Corse-du-Sud' }, tout: C.PARTOUT };
const RELEVES = Object.fromEntries(Object.entries(CAS).map(([k, c]) => [k, releve(c)]));
const TRAVERSEES = Object.fromEntries(Object.entries(CAS).filter(([, c]) => C.estReseau(c)).map(([k, c]) => [k, json('accueil', 'donnees', 'reseaux', `${c.code}.json`)]));
const encart = (k, o = {}) => C.entrees({ ici: CAS[k], reseau: C.reseauDe(RESEAUX, CAS[k]), traversees: TRAVERSEES[k] || null, releve: RELEVES[k], arretes: ARRETES, inventaires: INVENTAIRES, mode: 'ouverte', documentation: DOCS, ...o });
const lignes = (e) => [...e.donnees, ...e.documentation, ...e.applications];
const partout = (f) => { for (const k of Object.keys(CAS)) for (const mode of ['ouverte', 'reel', 'demonstration']) for (const r of [RELEVES[k], null]) for (const infratrafic of [() => true, (i) => i === '84089']) for (const traversees of TRAVERSEES[k] ? [TRAVERSEES[k], null] : [null]) f(encart(k, { mode, releve: r, infratrafic, traversees }), k, mode, r); };
essai('documentation : les nombres viennent des tableaux de la page', () => {
  for (const d of C.DOCUMENTATION) assert.ok(DOCS[d.id] > 0, d.id);
  assert.equal(DOCS.guide, TABLEAUX.GUIDES_LIBRARY.length); assert.equal(DOCS.glossaire, TABLEAUX.GLOSSAIRE.length); assert.equal(DOCS.calendrier, TABLEAUX.CALENDRIER.length);
  assert.equal(C.compterDocumentation({}).guide, null, 'tableau absent : pas de nombre inventé');
});
essai('le grand nombre est celui des lignes, dans tous les cas', () => partout((e, k) => { assert.equal(e.total, lignes(e).length, k); assert.equal(new Set(lignes(e).map((x) => x.id)).size, e.total, 'identifiants uniques'); assert.equal(e.sansInscription, lignes(e).filter((x) => !x.inscription).length); }));
essai('aucune ligne à zéro ; ce qui manque est dit à part, hors du compte', () => partout((e, k) => { for (const x of lignes(e)) assert.ok(x.n !== 0, `${k} ${x.id}`); for (const v of e.vides) assert.ok(!e.donnees.some((x) => x.id === v.id), v.id); }));
essai('Pertuis : nombre public à droite, notre relevé en plus, jamais leur somme ; l’inventaire en dernier du groupe', () => {
  const inv = new Map(INVENTAIRES['84089'].couches);
  const e = encart('pertuis'), d = e.donnees.at(-1);
  assert.equal(d.id, 'inventaire'); assert.equal(d.n, INVENTAIRES['84089'].total); assert.match(d.nom, /^En plus/); assert.ok(d.phare); assert.equal(e.donnees.filter((x) => x.phare).length, 1);
  for (const o of C.OBJETS.filter((x) => x.releve)) {
    const l = e.donnees.find((x) => x.id === o.id), public_ = C.compter(RELEVES.pertuis.osm, o), notre = inv.get(o.releve);
    assert.equal(l.n, public_, o.id); assert.notEqual(l.n, public_ + notre);
    assert.ok(!l.detail, o.id); assert.ok(d.detail.includes(`${C.nombreFr(notre)}\u00a0${o.bref}`), d.detail); assert.ok(o.releve.startsWith(o.bref), o.releve);
  }
});
essai('l’inventaire s’ouvre sur ses fichiers ; ailleurs, l’exemple de Pertuis ne change pas la commune de l’agent', () => {
  assert.equal(encart('pertuis').donnees.at(-1).href, '#mon-acces');
  const page = (commune) => {
    const vu = { ecrit: [], boites: {} }, el = (id) => (vu.boites[id] ||= { value: '', innerHTML: '', classList: { add() {} }, scrollIntoView() {} });
    const i = html.indexOf('        function invSelectionnerCommune('), fin = html.indexOf('        // ---------- Le contour de la commune (une');
    const f = new Function('document', 'invMontrerSuggestions', 'getMyCommune', 'lsSet', 'LS_COMMUNE', 'renderMyCommune', 'escHtml', 'invEtapes', 'invRenderPubliques', 'invRenderIA', 'InventaireAPI', 'invComptesPublics', 'invCouverturePanoramax', 'INV_PILOTE',
      `let INV_COMMUNE = null, INV_STATUT, INV_PUBLIQUES, INV_COUVERTURE; ${html.slice(i, fin)}; return { invSelectionnerCommune, invVoirExemple, ou: () => INV_COMMUNE.nom, retour: () => INV_RETOUR };`);
    const jamais = () => new Promise(() => {}), rien = () => {};
    return { vu, ...f({ getElementById: el }, rien, () => commune, (k, v) => vu.ecrit.push(v), 'c', rien, String, rien, rien, rien, { catalogue: jamais }, jamais, jamais, { insee: '84089', nom: 'Pertuis', dep: '84' }) };
  };
  const p = page('Lormes'); p.invVoirExemple({ insee: '58145', nom: 'Lormes' });
  assert.equal(p.ou(), 'Pertuis'); assert.deepEqual(p.vu.ecrit, [], 'rien d’enregistré'); assert.match(p.vu.boites['inv-resultats'].innerHTML, /Exemple : Pertuis\.[\s\S]*Revenir à Lormes/); assert.ok(!/inv-publiques/.test(p.vu.boites['inv-resultats'].innerHTML));
  p.invSelectionnerCommune(p.retour()); assert.equal(p.ou(), 'Lormes'); assert.ok(!/Exemple/.test(p.vu.boites['inv-resultats'].innerHTML)); assert.deepEqual(p.vu.ecrit, []);
  const q = page(''); q.invVoirExemple(null); assert.ok(!/Revenir/.test(q.vu.boites['inv-resultats'].innerHTML)); const r = page('Lormes'); r.invSelectionnerCommune({ insee: '58145', nom: 'Lormes' }); r.invVoirExemple(); assert.equal(r.retour().nom, 'Lormes');
  assert.match(readFileSync(path.join(SITE, 'accueil', 'accueil.mjs'), 'utf8'), /c\?\.insee !== insee\) \{ window\.invVoirExemple\(c\); return; \}/);
});
essai('aucun total mélangé : la somme des deux sources n’est écrite nulle part', () => {
  const e = encart('pertuis'), publics = e.donnees.filter((x) => x.id !== 'inventaire').reduce((s, x) => s + (x.n || 0), 0), tout = JSON.stringify(e);
  for (const n of [publics, publics + INVENTAIRES['84089'].total]) assert.ok(!tout.includes(C.nombreFr(n)) && !tout.includes(`:${n},`), String(n));
});
essai('nombres trompeurs : panneaux sans les règles de carrefour, ponts sans nombre', () => {
  const p = encart('pertuis').donnees, brut = RELEVES.pertuis.osm;
  assert.ok(p.find((x) => x.id === 'panneaux').n <= (brut.panneaux || 0) + (brut.feux_tricolores || 0) + (brut.feux || 0) - (brut.panneaux_carrefours || 0));
  assert.equal(p.find((x) => x.id === 'ponts').n, null);
});
essai('attribution : dès qu’un nombre OpenStreetMap est montré, et le lien vers la licence est dans la page', () => {
  partout((e, k, m, r) => { const o = C.origine(CAS[k], r, INVENTAIRES[CAS[k].code]); assert.equal(o.source, e.donnees.some((x) => (x.n > 0 || /^Trop peu/.test(x.detail || '')) && x.id !== 'inventaire' && !(C.estReseau(CAS[k]) && x.id === 'ponts')), k); assert.ok(o.texte.length > 10); });
  assert.match(html, /<small id="acc-source" hidden>© <a href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>contributeurs OpenStreetMap<\/a> \(ODbL\)/);
});
essai('territoires : la phrase dit que le nombre additionne toutes les communes, rues comprises', () => {
  for (const k of ['vaucluse', 'aveyron', 'metropole', 'syndicat']) assert.match(C.origine(CAS[k], RELEVES[k]).texte, /^Total de toutes vos communes, rues comprises/, k);
  for (const k of ['pertuis', 'ansouis', 'lille']) assert.doesNotMatch(C.origine(CAS[k], RELEVES[k]).texte, /toutes vos communes/, k);
});
essai('applications : l’ordre décidé ; le matériel de balisage tient à une constante', () => {
  const ordre = ['redaction', 'aot', 'infratrafic', 'materiel', 'debroussaillement', 'arretes', 'aot-carte', 'terrain'];
  assert.deepEqual(encart('pertuis', { materiel: true }).applications.map((x) => x.id), ordre);
  assert.deepEqual(encart('pertuis', { materiel: false }).applications.map((x) => x.id), ordre.filter((x) => x !== 'materiel'));
  assert.equal((calcul.match(/MATERIEL_EN_SERVICE = (true|false)/g) || []).length, 1);
  assert.equal(C.MATERIEL_EN_SERVICE, existsSync(path.join(SITE, 'modules', 'materiel', 'index.html')), 'la constante suit la présence du module');
  assert.deepEqual(encart('pertuis').applications.filter((x) => x.maquette).map((x) => x.id), ['redaction', 'aot', 'aot-carte']);
  assert.equal(C.MODELES_ARRETES, MODELES_PUBLIES.length);
});
essai('mouvements de terrain : pour une commune ou toute la France, dit « à l’essai », retiré par une constante', () => {
  const l = (k, o) => encart(k, o).applications.find((x) => x.id === 'terrain'); assert.equal(l('pertuis').href, 'modules/terrain/#insee=84089'); assert.match(l('pertuis').detail, /^À l’essai/); assert.equal(l('tout').href, 'modules/terrain/');
  for (const k of ['dir', 'vaucluse', 'escota', 'region', 'metropole']) assert.equal(l(k), undefined, k); assert.equal(l('pertuis', { terrain: false }), undefined); assert.equal((calcul.match(/TERRAIN_EN_SERVICE = (true|false)/g) || []).length, 1);
  assert.ok(existsSync(path.join(SITE, 'modules', 'terrain', 'index.html')));
});
essai('réseaux : ce qui marche pour une DIR, un département, une société d’autoroute, et rien de plus', () => {
  const ids = (k, o) => encart(k, { materiel: true, ...o }).applications.map((x) => x.id), lien = (k, i) => encart(k).applications.find((x) => x.id === i).href;
  assert.deepEqual(ids('dir'), ['redaction', 'aot', 'infratrafic', 'materiel', 'debroussaillement', 'arretes', 'aot-carte']); assert.deepEqual(ids('dirSansArretes'), ['redaction', 'aot', 'infratrafic', 'materiel', 'debroussaillement', 'aot-carte']); assert.deepEqual(ids('escota'), ['infratrafic', 'materiel', 'debroussaillement']);
  assert.deepEqual(ids('vaucluse'), ['aot', 'infratrafic', 'materiel', 'debroussaillement', 'arretes', 'aot-carte'].filter((x) => x !== 'arretes' || ARRETES.communes.some((y) => y.insee.startsWith('84')))); assert.deepEqual(ids('aveyron'), ['aot', 'infratrafic', 'materiel', 'debroussaillement', 'arretes', 'aot-carte']);
  assert.deepEqual(ids('region'), ['infratrafic', 'materiel']); assert.deepEqual(ids('guyane'), ['aot', 'infratrafic', 'materiel', 'aot-carte'], 'les visas du parcours « Service routier » sont ceux d’une DIR'); assert.ok(encart('region').pasEncore.some((x) => /ceux d’une région/.test(x.texte)));
  assert.equal(lien('dir', 'redaction'), 'modules/publication-arretes/?parcours=service'); assert.equal(lien('dir', 'aot'), 'modules/aot/?gestionnaire=etat'); assert.equal(lien('dir', 'arretes'), 'modules/arretes/#reseau=13000176100365'); assert.equal(lien('aveyron', 'arretes'), 'modules/arretes/#reseau=22120001700012');
  // Débroussaillement : dès qu'un département du réseau est soumis, et seulement dans ses communes à lui ; sinon, c'est dit.
  const nord = C.entrees({ ici: { type: 'dir', code: 'dir-nord', nom: 'DIR Nord' }, reseau: { id: 'dir-nord', departements: ['59', '62'], routes: [] }, arretes: ARRETES }); assert.ok(!nord.applications.some((x) => x.id === 'debroussaillement')); assert.ok(nord.pasEncore.some((x) => /vos départements ne sont pas soumis/.test(x.texte)));
  for (const k of ['dir', 'dirSansArretes', 'escota']) { const x = encart(k).applications.find((y) => y.id === 'debroussaillement'), l = C.communesDeLaLigne(x, { communes: TRAVERSEES[k] }); assert.match(x.detail, /à votre charge/); assert.ok(l.length > 0 && l.every((c) => TRAVERSEES[k][c.insee] && [...C.OLD_SOUMIS, ...C.OLD_PARTIEL].includes(C.depDe(c.insee))), k); }
  const partiel = C.entrees({ ici: { type: 'autoroute', code: 'x', nom: 'X' }, reseau: { id: 'x', departements: ['73'], routes: [] } }).applications.find((x) => x.id === 'debroussaillement'); assert.match(partiel.detail, /^Département soumis en partie/);
  assert.ok(C.communesDeLaLigne(encart('dirSansArretes').applications.find((x) => x.id === 'debroussaillement'), { communes: TRAVERSEES.dirSansArretes }).length < Object.keys(TRAVERSEES.dirSansArretes).length, 'les communes du Rhône ne sont pas proposées');
  assert.match(encart('dir').applications.find((x) => x.id === 'aot-carte').detail, /Routes et parcelles de l’État/);
  assert.ok(!/AOT|arrêté/i.test(JSON.stringify([encart('escota').applications, encart('escota').pasEncore])), 'ni AOT ni arrêté pour une société d’autoroute');
  const m = (k, a = 'Source A.') => C.mentions(CAS[k], C.reseauDe(RESEAUX, CAS[k]), a); assert.equal(m('escota'), 'Données publiques. InfraCarto n’a aucun lien avec cette société. Routes et longueurs : Source A.');
  assert.match(C.mentions(CAS.escota, null, ''), /aucun lien avec cette société\.$/); assert.equal(m('dir'), 'Routes et longueurs : Source A.'); assert.equal(m('dir', ''), ''); for (const k of ['pertuis', 'aveyron', 'corse', 'tout']) assert.equal(m(k), '', k);
});
essai('réseaux : leurs données à eux, dans l’ordre d’un réseau routier ; le grand nombre suit', () => {
  const ids = (k, o) => encart(k, o).donnees.map((x) => x.id), etat = ['ponts', 'panneaux', 'plans_risques', 'grilles_avaloirs', 'candelabres', 'arbres', 'signalisation_horizontale', 'bouches_incendie', 'urbanisme'];
  assert.deepEqual(ids('dir'), etat); assert.deepEqual(ids('region'), etat); assert.deepEqual(ids('guyane'), etat); assert.deepEqual(ids('escota'), ['ponts', 'panneaux', 'plans_risques', 'candelabres', 'grilles_avaloirs', 'arbres', 'urbanisme']);
  const connus = [...C.OBJETS, ...C.AUTRES_DONNEES].map((x) => x.id); for (const l of Object.values(C.DONNEES_RESEAU)) assert.ok(l.every((x) => connus.includes(x)) && new Set(l).size === l.length);
  assert.equal(ids('ansouis', { releve: null }).length, connus.length, 'une commune garde toutes les siennes'); assert.equal(encart('escota').total, 7 + C.DOCUMENTATION.length + encart('escota').applications.length);
});
essai('réseaux : toucher une ligne propose les communes traversées, rangées par département ; sans la liste, la page habituelle', () => {
  for (const k of ['dir', 'escota', 'region']) {
    const e = encart(k), l = C.communesDeLaLigne(e.donnees[0], { communes: TRAVERSEES[k] }), g = C.parDepartement(l); assert.ok(e.donnees.every((x) => x.choix), k); assert.equal(l.length, Object.keys(TRAVERSEES[k]).length);
    assert.equal(g.reduce((s, [, m]) => s + m.length, 0), l.length); assert.deepEqual(g.map(([d]) => /\((\w+)\)$/.exec(d)[1]), [...new Set(l.map((c) => C.depDe(c.insee)))].sort()); assert.ok(l.every((c) => c.n === null), 'pas de compte de la commune entière sur la ligne d’un réseau');
    assert.match(C.origine(CAS[k], null, null, TRAVERSEES[k]).texte, /le long de votre réseau/); assert.equal(C.etendue(CAS[k], C.reseauDe(RESEAUX, CAS[k]), TRAVERSEES[k]).split(', ')[1], `${C.nombreFr(l.length)} communes traversées`);
    const sans = encart(k, { traversees: null }); assert.deepEqual(sans.applications.map((x) => x.id), e.applications.map((x) => x.id)); assert.ok(lignes(sans).every((x) => !x.choix && !/insee=/.test(x.href)), k); assert.equal(C.origine(CAS[k], null).texte, 'Commune par commune.'); assert.equal(C.etendue(CAS[k], null, TRAVERSEES[k]), '', 'pas de nombre sans sa source');
  }
  assert.match(mjs, /Dans quelle commune de votre réseau \?/);
});
essai('réseaux : la ligne sous le nom ne dit que ce que le fichier sait', () => {
  const l = (k) => { const x = C.reseauDe(RESEAUX, CAS[k]); return [C.situation(CAS[k], RELEVES[k], x), C.etendue(CAS[k], x)].map((t) => t.replace(/\u00a0/g, ' ')); };
  assert.deepEqual(l('dir'), ['Routes de l’État : A7, A50, A51, A55, N113, N296, N568', '111 km, 22 communes traversées']); assert.deepEqual(l('dirSansArretes'), ['Routes de l’État : A6, A7, A38, A43, A47, A72 et 5 autres', '333 km, 44 communes traversées']);
  assert.deepEqual(l('escota'), ['Autoroutes : A8, A50, A51, A52, A57', '155 km, 66 communes traversées']); assert.deepEqual(l('dirComptee'), ['Routes de l’État : N12, N165', '']); assert.deepEqual([C.situation(CAS.dir, null, null), C.etendue(CAS.dir, null)], ['Routes de l’État', '']);
  assert.match(l('aveyron')[0], /^Département \(12\), \d+ communes$/); assert.equal(l('aveyron')[1], ''); assert.deepEqual(l('pertuis'), ['Vaucluse (84)', '']);
  assert.deepEqual(l('region'), ['Routes gérées : N7, N88', '99 km, 55 communes traversées']); assert.equal(l('corse')[1], '', 'la longueur de toute la Corse ne se dit pas d’un seul département');
  assert.equal(C.situation({ type: 'autoroute' }, null, C.reseauDe(RESEAUX, { type: 'autoroute', code: 'ponts-essai' })), 'Routes concédées\u00a0: N182, N1029');
  assert.deepEqual([CAS.dir, CAS.region, CAS.escota, { type: 'autoroute', nom: 'Viaduc de Millau' }, { type: 'commune', nom: 'Le Mans' }].map(C.versLa), ['à la DIR Méditerranée', 'à la Région Auvergne-Rhône-Alpes', 'à Escota', 'au Viaduc de Millau', 'au Mans']);
  assert.match(C.etendue({ type: 'departement', code: '13' }, C.reseauDe(RESEAUX, { type: 'departement', code: '13' })), /^2.222.km de routes$/);
});
essai('réseaux : des nombres le long des routes prennent leur place dès que le fichier en porte', () => {
  const e = encart('dirComptee'), o = C.origine(CAS.dirComptee, RELEVES.dirComptee); assert.deepEqual(e.donnees.map((x) => x.id), C.DONNEES_RESEAU.dir.filter((x) => !e.vides.some((v) => v.id === x)), 'l’ordre du réseau reste'); assert.equal(e.donnees.find((x) => x.id === 'candelabres').n, 1234); assert.equal(e.donnees.find((x) => x.id === 'panneaux').n, 575);
  assert.equal(e.donnees.find((x) => x.id === 'arbres').n, null, 'les arbres des voisins s’y mêlent : pas de total'); assert.ok(o.source); assert.match(o.texte, /le long de vos routes/); assert.ok(!C.origine(CAS.dir, null).source); assert.ok(encart('dir').donnees.every((x) => !x.n));
});
essai('réseaux : le nombre mène à la carte du réseau, sans commune à choisir ; un nombre trop pauvre n’est pas donné, et la ligne dit pourquoi', () => {
  const vrais = C.lireReseaux(JSON.parse(readFileSync(PARTAGE, 'utf8'))), familles = ['ponts', 'panneaux', 'candelabres', 'signalisation_horizontale'];
  const voir = (type, code) => { const ici = { type, code, nom: code }, x = C.reseauDe(vrais, ici), r = { osm: x.objets, peu: x.peu, date: x.objetsDate }, t = json('accueil', 'donnees', 'reseaux', `${code}.json`); return { x, e: C.entrees({ ici, reseau: x, traversees: t, releve: r, arretes: ARRETES, inventaires: INVENTAIRES, documentation: DOCS }), o: C.origine(ici, r, null, t) }; };
  for (const x of vrais.filter((y) => C.estReseau(y) && y.km)) {
    const { e, o } = voir(x.type, x.id);
    for (const l of e.donnees.filter((y) => familles.includes(y.id))) { assert.equal(l.href, `#pilier-donnees/${l.id}/${x.id}`); assert.equal(l.choix, false); assert.ok(l.n > 0 || /^Trop peu pour un total : [\d\u00a0]+ notés? pour [\d\u00a0]+\u00a0km$/.test(l.detail), `${x.id} ${l.id}`); }
    for (const l of e.donnees.filter((y) => !familles.includes(y.id))) { assert.equal(l.n, null, `${x.id} ${l.id}`); assert.ok(l.choix, 'le reste se regarde commune par commune'); }
    assert.ok(e.donnees.find((y) => y.id === 'ponts').n > 0); assert.match(o.texte, /^Ponts : relevé de l’IGN\. /);
  }
  const ce = voir('dir', 'dir-centre-est').e.donnees, idf = voir('dir', 'dir-ile-de-france').e.donnees, n = (l, id) => l.find((y) => y.id === id).n;
  assert.equal(n(ce, 'panneaux'), null); assert.ok(n(idf, 'panneaux') > 1000 && n(idf, 'candelabres') > 1000 && n(ce, 'signalisation_horizontale') > 500);
  const vide = voir('autoroute', 'alicorne'); assert.ok(vide.e.vides.some((y) => y.id === 'panneaux')); assert.ok(!vide.o.source, 'rien d’OpenStreetMap montré, pas d’attribution');
  assert.ok(!C.lireReseaux(JSON.parse(readFileSync(PARTAGE, 'utf8'))).some((y) => !y.km && y.objets), 'autoroute pas encore ouverte : rien');
  assert.match(mjs, /import\('\.\/reseau-carte\.mjs'\)/);
});
essai('départements : le nombre de ponts est celui de leurs routes, avec leur carte ; le reste additionne les communes', () => {
  const l = C.lireReseaux(JSON.parse(readFileSync(PARTAGE, 'utf8')));
  for (const code of ['84', '13', '2A', '68', '974']) {
    const ici = { type: 'departement', code, nom: C.DEPARTEMENTS[code] }, reseau = C.reseauDe(l, ici), releve = { osm: { ponts: 9999, panneaux: 50, panneaux_carrefours: 10 }, communes: { [`${code}001`.slice(0, 5)]: 'X' } };
    const e = C.entrees({ ici, reseau, releve, arretes: ARRETES }), p = e.donnees.find((x) => x.id === 'ponts');
    assert.equal(p.n, reseau.ponts[code], code); assert.ok(p.n > 30 && p.n < 9999); assert.equal(p.href, `#pilier-donnees/ponts/departement-${code}`); assert.ok(!p.choix); assert.match(p.detail, /^Sur vos seules routes\. Relevés par l’IGN/);
    assert.ok(e.donnees.find((x) => x.id === 'panneaux').choix, 'les autres lignes : commune par commune');
  }
  const sans = C.entrees({ ici: { type: 'departement', code: '84', nom: 'Vaucluse' }, reseau: { departements: ['84'] }, releve: RELEVES.vaucluse, arretes: ARRETES }).donnees.find((x) => x.id === 'ponts'); assert.equal(sans.n, null); assert.ok(sans.choix, 'fichier plus ancien : comme avant');
  assert.match(mjs, /un département : sa carte à lui/);
  const lyon = C.entrees({ ici: { type: 'epci', code: '200046977', nom: 'Métropole de Lyon' }, releve: RELEVES.vaucluse, arretes: ARRETES }).donnees.find((x) => x.id === 'ponts');
  assert.equal(lyon.n, null); assert.match(lyon.detail, /^Pas de total : l’IGN ne dit pas toujours à qui est la voie$/);
});
essai('modes : « sans inscription » en bêta ouverte ; ailleurs, le compte exact ; InfraTrafic fermé sort de la liste', () => {
  const p = encart('pertuis'); assert.equal(C.condition(p, 'ouverte'), 'Sans inscription.'); assert.equal(C.phrase(p), `Derrière une seule, l’inventaire : ${C.nombreFr(p.donnees.find((x) => x.id === 'inventaire').n)} objets relevés.`); assert.match(C.phrase(encart('ansouis')), /^Derrière chacune/);
  const r = encart('pertuis', { mode: 'reel' }); assert.equal(r.total - r.sansInscription, 2); assert.equal(C.condition(r, 'reel'), 'Sans inscription, sauf l’inventaire et InfraTrafic : inscription gratuite avec votre mail professionnel.');
  const f = encart('ansouis', { mode: 'reel', infratrafic: (i) => i === '84089' });
  assert.ok(!f.applications.some((x) => x.id === 'infratrafic')); assert.equal(C.condition(f, 'reel'), 'Sans inscription.', 'ne nomme que les lignes affichées'); assert.ok(f.pasEncore.some((x) => /InfraTrafic/.test(x.texte)));
});
essai('« Pas encore » : exact pour un territoire qui contient la commune déjà relevée ; rien d’affirmé sans la liste des arrêtés', () => {
  const m = encart('metropole'); assert.ok(m.enPartie); assert.match(m.pasEncore[0].texte, /déjà à Pertuis, pas encore dans vos autres communes/); assert.equal(C.titrePasEncore(CAS.metropole, true), 'Pas encore dans toutes vos communes');
  assert.ok(!encart('dir').enPartie); assert.match(C.titrePasEncore(CAS.lille), /^Pas encore à Lille$/);
  assert.equal(C.titrePasEncore({ type: 'commune', nom: 'Le Mans' }), 'Pas encore au Mans');
  for (const k of ['pertuis', 'metropole']) { const e = encart(k, { arretes: null }); assert.ok(!e.pasEncore.some((x) => /pas encore relevés/.test(x.texte))); assert.ok(e.pasEncore.some((x) => /ne répond pas/.test(x.texte))); }
  assert.ok(!encart('metropole', { releve: null }).pasEncore.some((x) => /pas encore relevés/.test(x.texte)));
  assert.ok(encart('lille').pasEncore.some((x) => /Débroussaillement/.test(x.texte)) && !encart('lille').applications.some((x) => x.id === 'debroussaillement'));
  const t = encart('tout', { arretes: null }); assert.ok(t.applications.some((x) => x.id === 'arretes') && !t.pasEncore.length);
});
essai('arrêtés : la commune, les communes relevées du territoire, ou le réseau', () => {
  const de = (k) => encart(k).applications.find((x) => x.id === 'arretes'), n = (i) => json('modules', 'arretes', 'donnees', `${i}.json`).arretes.filter((a) => a.voirie !== false).length;
  // Le nombre est celui que l'outil montre à l'ouverture (hors voirie masqués) ; un planning archivé n'en a pas.
  assert.equal(de('pertuis').n, n('84089')); assert.equal(ARRETES.communes.find((x) => x.insee === '84089').voirie, n('84089')); assert.equal(de('dir').n, null); assert.match(de('dir').href, /#reseau=\d{14}$/); assert.equal(de('lille'), undefined);
  // Une métropole : ses communes qui en ont (site de la mairie ou DiaLog), chacune avec son nombre ; pas de total (un arrêté passe d'une commune à l'autre).
  const m = de('metropole'); assert.equal(m.n, null); assert.deepEqual([...m.parmi].sort(), ['13060', '13103', '84089']); assert.match(m.detail, /^3 de vos communes/);
  const l = C.communesDeLaLigne(m, RELEVES.metropole); assert.equal(l.find((x) => x.insee === '13103').n, 7); assert.equal(l.find((x) => x.insee === '84089').n, n('84089'));
});

essai('arrêtés de DiaLog : le nombre en vigueur et sa date ; sinon ce qu’il y a ; rien n’est dit d’une base qui ne répond pas', () => {
  const de = (ici, o = {}) => C.entrees({ ici, arretes: ARRETES, ...o }).applications.find((x) => x.id === 'arretes');
  const dep = de({ type: 'departement', code: '12', nom: 'Aveyron' }); assert.equal(dep.n, 240); assert.match(dep.detail, /^En vigueur au 25\/12\/2026, d’après DiaLog$/); assert.equal(dep.href, 'modules/arretes/#reseau=22120001700012');
  const brest = de({ type: 'epci', code: '242900314', nom: 'Brest Métropole' }); assert.equal(brest.n, 1641); assert.equal(brest.href, 'modules/arretes/#reseau=24290031400012');
  const c = (code) => de({ type: 'commune', code, nom: 'X' });
  assert.equal(c('13103').n, 7); assert.equal(c('13103').href, 'modules/arretes/#insee=13103');
  assert.equal(c('29019').n, 2); assert.match(c('29019').detail, /^Pas encore commencés/);
  assert.equal(c('01004').n, null); assert.match(c('01004').detail, /^Aucun en vigueur au 25\/12\/2026, 3 échus/);
  const rien = C.entrees({ ici: { type: 'commune', code: '59350', nom: 'Lille' }, arretes: ARRETES }); assert.ok(rien.pasEncore.some((x) => /rien dans DiaLog, la base nationale, au 25\/12\/2026/.test(x.texte)));
  // Archive absente : la ligne des communes relevées reste, le reste dit que la liste ne répond pas.
  const seul = C.indexArretes(json('modules', 'arretes', 'donnees', 'index.json'), null), e = C.entrees({ ici: { type: 'commune', code: '59350', nom: 'Lille' }, arretes: seul });
  assert.ok(e.pasEncore.some((x) => /ne répond pas/.test(x.texte)) && !e.pasEncore.some((x) => /rien dans DiaLog/.test(x.texte)));
  assert.ok(de({ type: 'commune', code: '84089', nom: 'Pertuis' }, { arretes: seul })); assert.equal(C.indexArretes(null, null), null);
});

console.log('5. Liens de chaque ligne');
const FAMILLES = dansLaPageCles('DATA_DETAILS'), RUBRIQUES_PAGE = RUBRIQUES.map((r) => r.type);
function dansLaPageCles(nom) { const i = html.indexOf(`        const ${nom} = {`), bloc = html.slice(i, html.indexOf('\n        };', i)); return [...bloc.matchAll(/^ {12}([a-z_]+): \{/gm)].map((m) => m[1]); }
function verifier(href, qui) {
  if (href.startsWith('#pilier-donnees/')) { const [f, i] = href.slice(16).split('/'); assert.ok(f === 'inventaire' ? !i || INVENTAIRES[i] : FAMILLES.includes(f), `${qui} ${href}`); return; }
  if (href.startsWith('#pilier-ressources/')) { assert.ok(RUBRIQUES_PAGE.includes(href.slice(19)), `${qui} ${href}`); return; }
  const u = new URL(href, 'https://site.test/'), f = path.join(SITE, u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname);
  assert.ok(existsSync(f) && statSync(f).isFile(), `${qui} ${href}`);
  assert.ok(!/undefined|null|NaN/.test(href), `${qui} ${href}`);
}
essai('recherche : chaque outil se trouve par ses mots courants ; « pont » ne ramène plus tout le glossaire ; aucun résultat caché', () => {
  const i = html.indexOf('        const norm = s =>'), j = html.indexOf('        let LAST_RESULTS = [];'), k = html.indexOf('        function openSearchResult('), boite = { innerHTML: '', classList: { add() {}, remove() {} } }, lieu = {};
  const [G, PA, MO, ECH, CAL, INNO, MEM] = ['GLOSSAIRE', 'PARCOURS', 'MODELES', 'ECHEANCES', 'CALENDRIER', 'INNOVATIONS', 'MEMOS_ENTRETIEN'].map(dansLaPage), GUIDES = dansLaPage('GUIDES_LIBRARY');
  const r = new Function('DATA_DETAILS', 'GLOSSAIRE', 'GUIDES_LIBRARY', 'PARCOURS', 'MODELES', 'ECHEANCES', 'CALENDRIER', 'INNOVATIONS', 'MEMOS_ENTRETIEN', 'MOIS', 'FAM', 'isReglementaire', 'permalink', 'openLibTab', 'escHtml', 'TUILE', 'document', 'location',
    `${html.slice(i, k)}; return { searchAll, renderSearchResults, OUTILS };`)({}, G, GUIDES, PA, MO, ECH, CAL, INNO, MEM, Array(12).fill('Mois'), {}, () => false, () => '', () => {}, String, () => '', { getElementById: () => boite }, lieu);
  for (const [mot, url] of Object.entries({ terrasse: 'aot/', 'permission de voirie': 'aot/', 'cônes': 'materiel/', balisage: 'materiel/', affaissement: 'terrain/', AOT: 'aot/', 'arrêté de voirie': 'publication-arretes/', OLD: 'debroussaillement/', cadastre: 'aot/carte.html', bouchon: 'infratrafic/', 'arrêtés abrogés': 'arretes/' })) {
    const x = r.searchAll(mot).filter((y) => y.type === 'Application'); assert.ok(x.length, mot); const vus = x.map((y) => { y.go(); return lieu.href; }); assert.ok(vus.includes(`modules/${url}`), `${mot} : ${vus}`);
  }
  assert.equal(r.OUTILS.length, 8); for (const [url] of r.OUTILS) assert.ok(existsSync(path.join(SITE, 'modules', url.endsWith('/') ? `${url}index.html` : url)), url);
  assert.ok(r.searchAll('pont').filter((y) => y.type === 'Glossaire').length < G.length / 4); assert.ok(r.searchAll('d').length === 0 && r.searchAll('PR').length > 0, 'un sigle court se cherche encore');
  r.renderSearchResults('commune', 'x'); assert.equal((boite.innerHTML.match(/class="ch-rang"/g) || []).length, r.searchAll('commune').length); assert.match(boite.innerHTML, /<details><summary class="rb-lien">Voir les \d+ autres<\/summary>/);
});
essai('parcours et échéances : des liens qui disent ce qu’ils font, et une seule adresse par objet', () => {
  assert.match(html, /function goToData\(key\) \{ location\.hash = `#pilier-donnees\/\$\{key\}`; \}/); assert.doesNotMatch(html, /Lancer l'extraction/); assert.match(html, /Télécharger le modèle<\/button>/);
  const clair = new Function(`${html.slice(html.indexOf('        const DONNEE_EN_CLAIR = {'), html.indexOf('\n\n', html.indexOf('        const DONNEE_EN_CLAIR = {')))}; return DONNEE_EN_CLAIR;`)();
  for (const p of dansLaPage('PARCOURS').filter((x) => x.data)) { assert.ok(clair[p.data], p.data); assert.ok(FAMILLES.includes(p.data), p.data); }
});
essai('la cible de chaque ligne existe, pour chaque type de collectivité et dans chaque mode', () => partout((e, k) => { for (const x of [...lignes(e), ...e.pasEncore.filter((y) => y.href)]) verifier(x.href, `${k} ${x.id || 'pas encore'}`); }));
essai('chaque choix de commune d’un territoire ouvre une page qui existe, réglée sur cette commune', () => {
  for (const k of ['metropole', 'syndicat', 'vaucluse', 'dir', 'escota', 'region', 'guyane']) for (const x of lignes(encart(k)).filter((y) => y.choix)) {
    const l = C.communesDeLaLigne(x, TRAVERSEES[k] ? { communes: TRAVERSEES[k] } : RELEVES[k]); assert.ok(l.length > 0, `${k} ${x.id}`);
    for (const c of l) { assert.ok(c.n !== 0 && c.nom); const h = x.lien ? x.lien(c.insee) : x.href; verifier(h, k); if (x.lien) assert.ok(h.includes(c.insee), h); }
  }
});
essai('Pertuis : chaque module reçoit la commune sous la forme qu’il lit', () => {
  const h = Object.fromEntries(encart('pertuis').applications.map((x) => [x.id, x.href]));
  assert.equal(h.redaction, 'modules/publication-arretes/?parcours=mairie&commune=84089'); assert.equal(h.debroussaillement, 'modules/debroussaillement/#insee=84089'); assert.equal(h.arretes, 'modules/arretes/#insee=84089'); assert.equal(h['aot-carte'], 'modules/aot/carte.html#insee=84089');
  const a = new URL(h.aot, 'https://site.test/').searchParams; assert.deepEqual([a.get('gestionnaire'), a.get('commune'), a.get('insee_lieu')], ['commune', 'Pertuis', '84089']);
  assert.equal(communeDeLAdresse(new URL(h.infratrafic, 'https://site.test/').hash), '84089');
  for (const x of ['', '#', '#insee=', '#insee=8408', '#insee=<b>', '#x=84089']) assert.equal(communeDeLAdresse(x), null, x);
  assert.equal(communeDeLAdresse('#insee=2A004'), '2A004');
});

essai('arrêtés : le parcours donné par l’adresse n’efface jamais un acte commencé', () => {
  const app = texte('modules', 'publication-arretes', 'js', 'app.mjs'), corps = /function parcoursDeLAdresse\(\) \{[\s\S]*?\n\}/.exec(app)[0], CLE = 'brouillon';
  const jouer = (adresse, brouillon, choisi = null) => {
    const stock = new Map([['parcours', choisi], [CLE, brouillon]]); let nouvelle = null;
    const B = { CLE_BROUILLON: CLE, cleBrouillon: (i) => (!i || i === '84089' ? CLE : `${CLE}-${i}`), lireBrouillon: (s, c = CLE) => stock.get(c), effacerBrouillon: (s, c = CLE) => stock.delete(c) };
    const dit = new Function('location', 'history', 'lireStock', 'ecrireStock', 'CLE_PARCOURS', 'B', 'M', 'STOCK', `${corps}; return parcoursDeLAdresse();`)({ href: `https://site.test/modules/publication-arretes/${adresse}` }, { replaceState: (a, b, u) => { nouvelle = u.search; } }, (k) => stock.get(k) ?? null, (k, v) => stock.set(k, v), 'parcours', B, { estEtat: (s) => s.autorite === 'etat' }, {});
    return { dit, parcours: stock.get('parcours'), garde: stock.has(CLE) && stock.get(CLE), nouvelle };
  };
  const mairie = { modele: 'circ-sens-unique', voies: [] }, etat = { autorite: 'etat', voies: [], exploitation: { routes: [{ route: 'A50' }] } }, vierge = { modele: null, voies: [] };
  assert.deepEqual(jouer('?parcours=service', null), { dit: '', parcours: 'service', garde: null, nouvelle: '' }); assert.equal(jouer('?parcours=mairie&commune=13001', null).nouvelle, '?commune=13001');
  const x = jouer('?parcours=service', mairie, 'mairie'); assert.match(x.dit, /du maire est commencé/); assert.equal(x.parcours, 'mairie'); assert.equal(x.garde, mairie);
  const y = jouer('?parcours=mairie&commune=84089', etat, 'service'); assert.match(y.dit, /du service routier est commencé/); assert.equal(y.parcours, 'service'); assert.equal(y.garde, etat);
  const z = jouer('?parcours=mairie&commune=13001', etat, 'service'); assert.equal(z.dit, ''); assert.equal(z.parcours, 'mairie'); assert.equal(z.garde, etat, 'autre commune : autre clé, rien n’est touché');
  assert.equal(jouer('?parcours=service', vierge, 'mairie').parcours, 'service'); assert.equal(jouer('?parcours=<b>', mairie, 'mairie').parcours, 'mairie'); assert.equal(jouer('?commune=84089', mairie, 'service').parcours, 'service');
});

console.log('6. La page');
essai('fichiers : la feuille avant Tailwind, le script après la barre commune, l’état posé avant l’affichage', () => {
  assert.ok(html.indexOf('href="accueil/accueil.css"') > 0 && html.indexOf('href="accueil/accueil.css"') < html.indexOf('commun/tailwind.css'));
  assert.ok(html.indexOf('<script type="module" src="accueil/accueil.mjs">') > html.indexOf('commun/mobile.js'));
  assert.ok(html.indexOf('dataset.accueil =') < html.indexOf('<body'));
  for (const f of ['accueil.mjs', 'accueil-calcul.mjs']) execFileSync(process.execPath, ['--check', path.join(SITE, 'accueil', f)]);
});
essai('un seul accueil : l’ancien a disparu, code compris', () => {
  assert.ok(!/id="hero"|QUICK_ACCESS|renderQuickAccess|editMyCommune|INV_TUILES|id="main-search"/.test(html));
  assert.equal((html.match(/id="accueil"/g) || []).length, 1); assert.equal((html.match(/id="my-commune"/g) || []).length, 1);
});
essai('chaque élément que le script cherche est dans la page', () => {
  for (const [, id] of mjs.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
  for (const g of ['donnees', 'documentation', 'applications']) for (const p of ['acc-g-', 'acc-t-', 'acc-l-']) assert.ok(html.includes(`id="${p}${g}"`), p + g);
});
essai('script : réseau et position limités, aucun HTML injecté', () => {
  assert.deepEqual([...mjs.matchAll(/fetch\(([^,)]*)/g)].map((m) => m[1]), ['url'], 'un seul point d’appel');
  assert.deepEqual([...new Set((mjs + calcul).match(/https?:\/\/[\w.-]+/g))], ['https://geo.api.gouv.fr'], 'un seul service extérieur');
  assert.equal((mjs.match(/coords\./g) || []).length, 2, 'la position ne sert qu’à l’adresse arrondie'); assert.ok(!/watchPosition/.test(mjs));
  assert.match(mjs, /urlCommuneDepuisPosition\(p\.coords\.latitude, p\.coords\.longitude\)/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(mjs + calcul)); assert.ok(!/document\.cookie|sendBeacon/.test(mjs));
  assert.deepEqual([...mjs.matchAll(/CLE_\w+ = '([^']+)'/g)].map((m) => m[1]).sort(), ['ic-derniere-ligne', 'infrabox_collectivite']);
});
essai('rien de lourd avant la première frappe', () => {
  assert.deepEqual([...mjs.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['../mobile/site-mobile-calcul.mjs', './accueil-calcul.mjs']);
  assert.ok(!/accueil\/donnees|communes\.txt/.test(html)); assert.match(mjs, /champ\.addEventListener\('focus', [^\n]*if \(DISCRET\) return; collectivites\(\)/, 'curseur posé dès l’arrivée au bureau : rien n’est demandé');
});
essai('retour à la ligne, mouvement réduit, listes annoncées', () => {
  assert.match(mjs, /if \(retour\) revenirALaLigne\(\)/); assert.match(mjs, /addEventListener\('pageshow'/); assert.match(mjs, /prefers-reduced-motion: reduce/);
  for (const m of mjs.matchAll(/^function (\w+)[^\n]*\{\n(?:(?!^\}).*\n)*?.*\.animate\(/gm)) assert.match(m[0], /calme\(\)/, m[1]);
  assert.match(html, /<input id="acc-champ"[^>]*role="combobox"[^>]*aria-controls="acc-propositions"/); assert.match(html, /id="acc-etat"[^>]*role="status"/);
});
essai('textes selon le mode : la bêta ouverte écrite dans la page, les autres masqués', () => {
  const s = html.slice(html.indexOf('id="accueil"'), html.indexOf('<!-- PILIER 1'));
  assert.match(s, /<p data-inv-mode="ouverte"><strong>Gratuit\.<\/strong> Et sans inscription pendant le bêta-test/); assert.match(s, /<p data-inv-mode="reel demonstration" hidden>/); assert.ok(!/type="email"/.test(s));
});
essai('style : tout est tenu par #accueil ou par l’état de la page ; aucun texte sous 12 px, champs à 16 px', () => {
  const nu = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of nu.matchAll(/(^|[{}])\s*([^{}@]+)\{/g)) for (const s of m[2].split(/,(?![^(]*\))/)) assert.match(s.trim(), /^(#accueil|#acc-|html\[data-accueil|html:not\(\[data-accueil)/, s.trim());
  for (const m of nu.matchAll(/font-size: ([\d.]+)px/g)) assert.ok(+m[1] >= 12, m[0]);
  assert.match(nu, /\.acc-champ input \{[^}]*font-size: 18px/);
});
essai('mots du menu et corrections de passage', () => {
  const charte = readFileSync(new URL('../site/commun/charte.js', import.meta.url), 'utf8'), menu = /const MENU = \[([\s\S]*?)\n  \];/.exec(charte)[1]; for (const m of ['Données', 'Documentation', 'Applications', 'Agents IA', 'Qui sommes-nous']) assert.ok(menu.includes(`'${m}'`), m);
  assert.match(html, /<header class="ch-tete[^"]*"[^>]*><\/header>\s*<script src="commun\/charte\.js"><\/script>/, 'en-tête commun, rempli par charte.js');
  assert.ok(!/rounded-full">Pilier \d|prêt à signer|Logiciels SaaS|\/\.netlify\/scripts\/hud/.test(html)); assert.ok(html.trimEnd().endsWith('</html>'));
  const sismicite = /ind\.sismicite = ([^;]*) \|\| \(ext\.sismique/.exec(html)[1], pickField = new Function(`${/function pickField[\s\S]*?\n {8}\}/.exec(html)[0]}; return pickField;`)();
  const lire = (x) => new Function('pickField', 'first', `return ${sismicite}`)(pickField, () => x);
  assert.equal(lire({ code_insee: '84089', libelle_commune: 'Pertuis', code_zone: '4', zone_sismicite: '4 - MOYENNE' }), '4 - MOYENNE'); assert.equal(lire({ code_insee: '84089', code_zone: '3' }), '3'); assert.equal(lire({ code_insee: '84089' }), null);
  assert.match(html, /Le service de l'État ne répond pas pour le moment/);
});
essai('rien d’interne, aucune adresse électronique', () => assert.ok(!/fondateur|directeur|ergonome|[\w.]+@[\w-]+\.\w/i.test(mjs + css + calcul + readFileSync(new URL('./accueil/construire_donnees.mjs', import.meta.url), 'utf8'))));

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
