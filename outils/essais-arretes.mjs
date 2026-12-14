// Essais du module « Arrêtés de voirie » (site/modules/arretes/), sans cadriciel ni dépendance installée.
// Lancer depuis la racine du dépôt :  node outils/essais-arretes.mjs
//
//  1. États (vivant présumé, échu constaté, inconnu) sur des arrêtés construits à la main, confirmations comprises.
//  2. Les 14 règles de signalement : un cas qui doit signaler, un cas voisin qui ne le doit pas.
//  3. Formulations prudentes : aucun message ni texte de la page ne dit « illégal », « caduc » ou « obsolète ».
//  4. Données personnelles : le motif des noms (page et relevé Python, mêmes réponses), et TOUTES les données publiées
//     (aucun champ demandeur, titre, objet… ; aucune chaîne qui nomme une personne).
//  5. Format des fichiers publiés (index.json, <insee>.json, extraits d'image présents).
//  6. Confirmations : stockage, application, export CSV (BOM, formules neutralisées, noms retirés).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ETATS, REGLES, FIABLES, NIVEAUX, MAX_VOIES_PAIRES, etat, evaluer, signalements, indexAbrogations, appliquerConfirmations, cleVoie, fiabiliteGlobale } from '../site/modules/arretes/js/regles.mjs';
import { contientPersonne, verifierPublication, nomsDeVoieOfficiels } from '../site/modules/arretes/js/personnes.mjs';
import * as Conf from '../site/modules/arretes/js/confirmations.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'arretes');
const DONNEES = path.join(MODULE, 'donnees');
let reussis = 0, echecs = 0, sautes = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}
const sauter = (nom, pourquoi) => { sautes++; console.log(`  --   ${nom} (sauté : ${pourquoi})`); };

const J = '2026-12-14';
const natif = { niveau: 'texte natif' };
let n = 0;
const A = (o = {}) => ({ id: `a${++n}`, numero: `26.DST.${n}`, date: '2026-01-10', type: 'permanent', mesures: [], valeurs: {}, debut: null, fin: null,
  voies: [{ cle: 'rue tour', fiabilite: 'texte natif' }], troncons: [], abroge: [], voirie: true, lien: 'https://exemple.org/acte.pdf', lien_page: true,
  source: 'docman', lecture: 'texte natif', fiabilite: { numero: natif, type: natif, debut: natif, fin: natif, mesure: natif }, ...o });
const VOIES = { 'rue tour': { nom: 'Rue de la Tour', rattachement: 'BD TOPO', classement: 'Sans objet', urbain: 1 },
  'route departementale 7': { nom: 'RD 7', rattachement: 'BD TOPO', classement: 'Départementale', urbain: 0.2 },
  'chemin inconnu': { nom: 'Chemin Inconnu', rattachement: 'aucun' } };
const evalue = (arretes, o = {}) => evaluer({ arretes, voies: VOIES }, { aujourdhui: J, ...o });
const regles = (arretes, o) => evalue(arretes, o).signalements.map(s => s.regle);
const compte = (arretes, r, o) => regles(arretes, o).filter(x => x === r).length;
const douteux = { niveau: 'OCR douteux' };

console.log('1. États');
essai('temporaire dont la fin est dépassée (texte natif) : échu constaté', () => {
  const a = A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-30' });
  assert.equal(etat(a, J).etat, ETATS.ECHU);
  assert.match(etat(a, J).motif, /date de fin dépassée \(30\/11\/2026\)/);
});
essai('fin dépassée lue par OCR douteux : échu PRÉSUMÉ tant que l’agent ne confirme pas, puis échu constaté', () => {
  const a = A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-30', fiabilite: { fin: douteux } });
  assert.equal(etat(a, J).etat, ETATS.ECHU_PRESUME);
  const b = appliquerConfirmations(a, { fin: { statut: 'juste', le: J } });
  assert.equal(etat(b, J).etat, ETATS.ECHU);
});
essai('temporaire en cours : vivant présumé ; à venir : inconnu ; sans fin : inconnu', () => {
  assert.equal(etat(A({ type: 'temporaire', debut: '2026-12-01', fin: '2026-12-31' }), J).etat, ETATS.VIVANT);
  assert.equal(etat(A({ type: 'temporaire', debut: '2026-12-20', fin: '2026-12-31' }), J).etat, ETATS.INCONNU);
  assert.equal(etat(A({ type: 'temporaire', debut: '2026-12-01' }), J).etat, ETATS.INCONNU);
});
essai('permanent non abrogé : vivant présumé, même ancien ; sans date : inconnu ; type inconnu : inconnu', () => {
  assert.equal(etat(A({ date: '1975-04-16' }), J).etat, ETATS.VIVANT);
  assert.match(etat(A(), J).motif, /aucune abrogation trouvée/);
  assert.equal(etat(A({ date: null }), J).etat, ETATS.INCONNU);
  assert.equal(etat(A({ type: 'inconnu' }), J).etat, ETATS.INCONNU);
});
essai('permanent abrogé explicitement par un acte postérieur : échu constaté ; abrogation lue par OCR douteux : échu présumé', () => {
  const vieux = A({ numero: '26.DST.843', date: '2026-03-01' });
  const neuf = A({ numero: '26.DST.887', date: '2026-05-01', abroge: ['26.DST.843'] });
  assert.equal(etat(vieux, J, indexAbrogations([vieux, neuf])).etat, ETATS.ECHU);
  assert.match(etat(vieux, J, indexAbrogations([vieux, neuf])).motif, /abrogé ou remplacé par n° 26\.DST\.887/);
  const neufDouteux = { ...neuf, fiabilite: { ...neuf.fiabilite, abroge: douteux } };
  assert.equal(etat(vieux, J, indexAbrogations([vieux, neufDouteux])).etat, ETATS.ECHU_PRESUME);
  // un acte ANTÉRIEUR qui cite le n° n'abroge pas
  const anterieur = A({ date: '2025-01-01', abroge: ['26.DST.843'] });
  assert.equal(etat(vieux, J, indexAbrogations([vieux, anterieur])).etat, ETATS.VIVANT);
});
essai('type lu par OCR douteux (cas de Meyreuil) : fin sûre dépassée → échu présumé, pas constaté ; type confirmé → constaté', () => {
  const a = A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-30', lecture: 'OCR vision',
    fiabilite: { numero: { niveau: 'OCR sûr' }, debut: { niveau: 'OCR sûr' }, fin: { niveau: 'OCR sûr' }, type: douteux, mesure: douteux } });
  assert.equal(etat(a, J).etat, ETATS.ECHU_PRESUME);
  assert.match(etat(a, J).motif, /type à confirmer/);
  assert.equal(etat(appliquerConfirmations(a, { type: { statut: 'juste', le: J } }), J).etat, ETATS.ECHU);
  assert.equal(evalue([a]).signalements.find(s => s.regle === 'R1').certitude, 'à confirmer (lecture OCR)');
});
essai('un champ sans fiabilité connue n’est fiable que dans un acte en texte natif ou de DiaLog', () => {
  const a = A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-30', lecture: 'OCR vision', fiabilite: {} });
  assert.equal(etat(a, J).etat, ETATS.ECHU_PRESUME);
  assert.equal(etat({ ...a, lecture: 'texte natif' }, J).etat, ETATS.ECHU);
});
essai('correction du type en liste fermée : toute autre saisie est ignorée et le champ reste « à corriger »', () => {
  const a = A({ type: 'inconnu' });
  assert.equal(appliquerConfirmations(a, { type: { statut: 'a_corriger', valeur: 'Permanent', le: J } }).type, 'permanent');
  const b = appliquerConfirmations(a, { type: { statut: 'a_corriger', valeur: 'permanant', le: J } });
  assert.equal(b.type, 'inconnu'); assert.equal(b.fiabilite.type.niveau, 'à corriger');
  const c = appliquerConfirmations(a, { fin: { statut: 'a_corriger', valeur: '<img src=x onerror=alert(1)>', le: J } });
  assert.equal(c.fin, null);
  assert.doesNotThrow(() => appliquerConfirmations(a, { numero: { statut: 'a_corriger', valeur: 42, le: J } }));
});
essai('n° en désaccord avec la liste : l’abrogation est retrouvée par l’un ou l’autre n°', () => {
  const v = A({ numero: '25.DST.211', numero_liste: '22.DST.211', date: '2025-02-25' });
  const x = A({ numero: '25.DST.300', date: '2025-06-01', abroge: ['22.DST.211'] });
  assert.equal(compte([v, x], 'R2'), 1);
  // un n° « à confirmer » ne permet pas de constater l'abrogation
  assert.equal(evalue([{ ...v, fiabilite: { ...v.fiabilite, numero: { niveau: 'à confirmer' } } }, x]).arretes[0].etat, ETATS.ECHU_PRESUME);
});
essai('correction d’une date par l’agent : la nouvelle valeur fait l’état', () => {
  const a = A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-30', fiabilite: { fin: douteux } });
  const b = appliquerConfirmations(a, { fin: { statut: 'a_corriger', valeur: '2027-01-31', le: J } });
  assert.equal(b.fin, '2027-01-31');
  assert.equal(etat(b, J).etat, ETATS.VIVANT);
  const c = appliquerConfirmations(a, { type: { statut: 'a_corriger', valeur: '', le: J } });
  assert.equal(c.fiabilite.type.niveau, 'à corriger');
  assert.equal(fiabiliteGlobale(c), 'à corriger');
});

console.log('2. Les 14 règles');
essai('R1 temporaire échu (et pas un temporaire en cours)', () => {
  assert.equal(compte([A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-02' })], 'R1'), 1);
  assert.equal(compte([A({ type: 'temporaire', debut: '2026-11-01', fin: '2027-01-02' })], 'R1'), 0);
});
essai('R2 cité comme abrogé, encore publié : n’affirme rien qui ne soit relevé (pas pour un arrêté qui se cite lui-même)', () => {
  const v = A({ numero: '24.DST.528', date: '2024-05-01' }), x = A({ numero: '25.DST.740', date: '2025-06-01', abroge: ['24.DST.528'] });
  const s = evalue([v, x]).signalements.filter(z => z.regle === 'R2');
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].ids, [v.id, x.id]);
  assert.doesNotMatch(s[0].message, /page de publication|explicitement/);
  assert.match(s[0].message, /cite son n° parmi les arrêtés qu'il abroge ou remplace/);
  assert.equal(compte([A({ numero: '25.DST.1', abroge: ['25.DST.1'] })], 'R2'), 0);
});
essai('R3 même voie, même mesure, valeurs différentes (30 / 50 km/h) ; mêmes valeurs : pas de R3', () => {
  const a = A({ date: '2020-01-01', mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [30] } });
  const b = A({ date: '2024-01-01', mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [50] } });
  assert.equal(compte([a, b], 'R3'), 1);
  assert.equal(compte([a, { ...b, valeurs: { vitesse_kmh: [30] } }], 'R3'), 0);
  // un temporaire qui suspend un permanent n'est pas une contradiction
  assert.equal(compte([a, { ...b, type: 'temporaire', debut: '2026-12-01', fin: '2026-12-31' }], 'R3'), 0);
});
essai('R4 sens unique contre double sens', () => {
  const a = A({ mesures: ['sens unique / sens interdit'], valeurs: { sens: ['unique'] } });
  assert.equal(compte([a, A({ mesures: ['sens unique / sens interdit'], valeurs: { sens: ['double'] } })], 'R4'), 1);
  assert.equal(compte([a, A({ mesures: ['sens unique / sens interdit'], valeurs: { sens: ['unique'] } })], 'R4'), 0);
});
essai('R5 interdiction et autorisation (stationnement interdit / réglementé) ; pas entre deux voies', () => {
  const a = A({ mesures: ['interdiction de stationner'] }), b = A({ mesures: ['stationnement réglementé'] });
  assert.equal(compte([a, b], 'R5'), 1);
  assert.equal(compte([a, { ...b, voies: [{ cle: 'route departementale 7', fiabilite: 'texte natif' }] }], 'R5'), 0);
});
essai('R6 doublon (contenu identique) et « même mesure » à confronter ; jamais pour un même n° publié deux fois', () => {
  const a = A({ mesures: ['poids lourds / tonnage'], valeurs: { tonnage_t: [3.5] } });
  const s = evalue([a, A({ mesures: ['poids lourds / tonnage'], valeurs: { tonnage_t: [3.5] } })]).signalements.filter(x => x.regle === 'R6');
  assert.equal(s.length, 1); assert.match(s[0].message, /Doublon possible/);
  const t = evalue([A({ mesures: ['stationnement réglementé'] }), A({ mesures: ['stationnement réglementé', 'interdiction de stationner'] })]).signalements.filter(x => x.regle === 'R6');
  assert.equal(t.length, 1); assert.match(t[0].certitude, /faible/);
  assert.equal(compte([a, { ...a, id: 'copie' }], 'R6'), 0);
});
essai('R7 permanent de plus de 10 ans ; pas pour un récent', () => {
  assert.equal(compte([A({ date: '1968-10-02' })], 'R7'), 1);
  assert.equal(compte([A({ date: '2022-10-02' })], 'R7'), 0);
  assert.equal(compte([A({ date: '2012-10-02' })], 'R7', { ancienneteAns: 20 }), 0);
});
essai('R8 temporaire sans date de fin', () => {
  assert.equal(compte([A({ type: 'temporaire', debut: '2026-12-01' })], 'R8'), 1);
  assert.equal(compte([A({ type: 'temporaire', debut: '2026-12-01', fin: '2026-12-02' })], 'R8'), 0);
});
essai('R9 temporaires qui se chevauchent (fermeture et déviation) ; pas s’ils sont tous deux échus ou disjoints', () => {
  const f = A({ type: 'temporaire', debut: '2026-12-10', fin: '2026-12-20', mesures: ['circulation interdite / fermeture'] });
  const d = A({ type: 'temporaire', debut: '2026-12-15', fin: '2026-12-31', mesures: ['déviation'] });
  assert.equal(compte([f, d], 'R9'), 1);
  assert.equal(compte([f, { ...d, debut: '2026-12-21' }], 'R9'), 0);
  assert.equal(compte([{ ...f, debut: '2026-10-01', fin: '2026-10-10' }, { ...d, debut: '2026-10-05', fin: '2026-10-08' }], 'R9'), 0);
});
essai('R10 seulement hors agglomération établie : RD surtout hors agglomération oui ; en agglomération ou sans l’information, rien', () => {
  const rd = A({ voies: [{ cle: 'route departementale 7', fiabilite: 'texte natif' }] });
  assert.equal(compte([rd], 'R10'), 1);
  assert.match(evalue([rd]).signalements.find(s => s.regle === 'R10').message, /en partie hors agglomération/);
  assert.equal(compte([A()], 'R10'), 0);
  const ev = (urbain) => evaluer({ arretes: [rd], voies: { 'route departementale 7': { nom: 'RD 7', rattachement: 'BD TOPO', classement: 'Départementale', ...(urbain === undefined ? {} : { urbain }) } } }, { aujourdhui: J });
  assert.equal(ev(0.8).signalements.filter(s => s.regle === 'R10').length, 0);
  assert.equal(ev(undefined).signalements.filter(s => s.regle === 'R10').length, 0);
});
essai('R11 vitesse supérieure à 50 km/h en agglomération ; pas hors agglomération', () => {
  assert.equal(compte([A({ mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [70] } })], 'R11'), 1);
  assert.equal(compte([A({ mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [70] }, voies: [{ cle: 'route departementale 7', fiabilite: 'texte natif' }] })], 'R11'), 0);
});
essai('R12 voie non rattachée', () => {
  assert.equal(compte([A({ voies: [{ cle: 'chemin inconnu', fiabilite: 'OCR douteux' }] })], 'R12'), 1);
  assert.equal(compte([A()], 'R12'), 0);
});
essai('R13 sans panneau correspondant, seulement avec un inventaire ; voie non parcourue : rien', () => {
  const a = A({ mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [30] } });
  assert.equal(compte([a], 'R13'), 0);
  assert.equal(compte([a], 'R13', { panneaux: new Map([['rue tour', ['AB4']]]) }), 1);
  assert.equal(compte([a], 'R13', { panneaux: new Map([['rue tour', ['B14']]]) }), 0);
  assert.equal(compte([a], 'R13', { panneaux: new Map() }), 0);
});
essai('R14 l’ancien prend effet après la signature du nouveau qui le contredit', () => {
  const a = A({ date: '2026-01-01', debut: '2026-06-01', mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [30] } });
  const b = A({ date: '2026-03-01', mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [50] } });
  assert.equal(compte([a, b], 'R14', { aujourdhui: J }), 1);
  assert.equal(compte([{ ...a, debut: '2026-02-01' }, b], 'R14'), 0);
});
essai(`un acte qui cite plus de ${MAX_VOIES_PAIRES} voies ne nourrit pas les paires voie par voie (R3, R5, R6 faible)`, () => {
  const v = k => ({ cle: k, fiabilite: 'texte natif' });
  const zone = A({ mesures: ['stationnement réglementé', 'limitation de vitesse'], valeurs: { vitesse_kmh: [10] },
    voies: ['rue tour', 'a', 'b', 'c', 'd', 'e'].map(v) });
  const autre = A({ mesures: ['interdiction de stationner', 'limitation de vitesse'], valeurs: { vitesse_kmh: [50] } });
  const r = regles([zone, autre]);
  for (const x of ['R3', 'R5', 'R6', 'R14']) assert.ok(!r.includes(x), `${x} produit`);
  // mais deux actes identiques sur les mêmes voies sont un doublon « acte pour acte »
  const copie = { ...zone, id: 'z2', numero: '26.DST.9999', date: '2026-02-01' };
  const s = evalue([zone, copie]).signalements.filter(x => x.regle === 'R6');
  assert.equal(s.length, 1); assert.match(s[0].message, /mêmes 6 voies/);
});
essai('mesures ponctuelles (« au droit d’un n° ») : jamais comparées ; tronçons différents : pas « même contenu »', () => {
  const place = A({ mesures: ['stationnement réglementé'], portee: 'emplacement' });
  const pont = A({ mesures: ['interdiction de stationner'] });
  assert.equal(compte([place, pont], 'R5'), 0);
  assert.equal(compte([place, { ...place, id: 'p2', numero: 'X2' }], 'R6'), 0);
  const t1 = A({ mesures: ['poids lourds / tonnage'], valeurs: { tonnage_t: [3.5] }, troncons: ["entre l'avenue Thiers et le centre technique"] });
  const t2 = A({ mesures: ['poids lourds / tonnage'], valeurs: { tonnage_t: [3.5] }, troncons: ["de l'avenue Thiers au rond-point de la Babiole"] });
  const s = evalue([t1, t2]).signalements.filter(x => x.regle === 'R6');
  assert.equal(s.length, 1); assert.ok(s[0].faible); assert.match(s[0].message, /tronçons différents/);
  assert.doesNotMatch(s[0].message, /même contenu/);
});
essai('les arrêtés présumés hors voirie ne produisent aucun signalement', () => {
  assert.equal(regles([A({ voirie: false, date: '1960-01-01', type: 'temporaire', debut: '2026-01-01' })]).length, 0);
});
essai('les 14 règles sont toutes décrites', () => assert.deepEqual(Object.keys(REGLES), Array.from({ length: 14 }, (_, i) => `R${i + 1}`)));

console.log('3. Formulations prudentes');
const INTERDITS = /ill[ée]gal|caduc|obsol[èe]te/i;
essai('aucun message de règle ne qualifie un acte', () => {
  const tous = [
    A({ type: 'temporaire', debut: '2026-11-01', fin: '2026-11-02' }), A({ numero: 'X1', date: '2024-01-01' }), A({ numero: 'X2', date: '2025-01-01', abroge: ['X1'] }),
    A({ date: '1970-01-01', mesures: ['limitation de vitesse'], valeurs: { vitesse_kmh: [30, 70] } }), A({ mesures: ['limitation de vitesse', 'sens unique / sens interdit', 'interdiction de stationner'], valeurs: { vitesse_kmh: [50], sens: ['double'] } }),
    A({ mesures: ['stationnement réglementé', 'sens unique / sens interdit'], valeurs: { sens: ['unique'] }, voies: [{ cle: 'chemin inconnu' }, { cle: 'route departementale 7' }, { cle: 'rue tour' }] }),
    A({ type: 'temporaire', debut: '2026-12-01' }), A({ type: 'temporaire', debut: '2026-12-10', fin: '2026-12-20', mesures: ['déviation'] }),
    A({ type: 'temporaire', debut: '2026-12-12', fin: '2026-12-22', mesures: ['circulation interdite / fermeture'] }),
  ];
  const s = evalue(tous, { panneaux: new Map([['rue tour', ['AB4']]]) }).signalements;
  assert.ok(new Set(s.map(x => x.regle)).size >= 12, `règles vues : ${[...new Set(s.map(x => x.regle))]}`);
  for (const x of s) assert.doesNotMatch(x.message + x.titre, INTERDITS, x.message);
  for (const a of evalue(tous).arretes) assert.doesNotMatch(a.motif, INTERDITS);
});
essai('les scripts de la page se lisent sans erreur de syntaxe (node --check)', () => {
  for (const f of ['app.mjs', 'regles.mjs', 'confirmations.mjs', 'personnes.mjs']) execFileSync(process.execPath, ['--check', path.join(MODULE, 'js', f)]);
});
essai('la page n’insère dans le HTML aucune date ni aucun nombre des données sans échappement', () => {
  const src = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(src, /const fr = iso => esc\(/);
  assert.doesNotMatch(src, /\$\{(?:c\.arretes|st\.erreurs|a\.pages\[champ\]|a\.nsig \|\| '')\}/);
});
essai('la page (HTML et script) n’emploie pas ces mots', () => {
  const page = readFileSync(path.join(MODULE, 'index.html'), 'utf8') + readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.doesNotMatch(page, INTERDITS);
});

console.log('4. Données personnelles');
const POSITIFS = ['Madame Dupont', 'M. Martin', 'Mme Durand', 'Société Eiffage', 'SARL Batir13', 'déménagement de Bernard', 'Monsieur Albert', 'le demandeur'];
const NEGATIFS = ['Rue de la Tour', 'Avenue du 8 Mai 1945', 'RD 7', 'au droit du n° 12', '26.DST.1019', 'Chemin des Toupins', 'déménagement', 'Place Jean Jaurès', 'entreprise chargée des travaux'];
essai('motif des noms : positifs et négatifs', () => {
  for (const s of POSITIFS) assert.ok(contientPersonne(s), s);
  for (const s of NEGATIFS) assert.ok(!contientPersonne(s), s);
});
essai('même réponse que la garde du relevé Python (outils/arretes/personnes.py)', () => {
  let sortie;
  try {
    sortie = execFileSync('python3', ['-c', 'import json,sys; sys.path.insert(0, sys.argv[1]); import personnes as p; print(json.dumps([p.contient_personne(s) for s in json.loads(sys.argv[2])]))',
      path.join(RACINE, 'outils', 'arretes'), JSON.stringify([...POSITIFS, ...NEGATIFS])], { encoding: 'utf8' });
  } catch (e) { throw new Error(`python3 introuvable ou en erreur : ${e.message}`); }
  assert.deepEqual(JSON.parse(sortie), [...POSITIFS, ...NEGATIFS].map(contientPersonne));
});
essai('la vérification trouve un champ interdit et un nom glissé dans une voie non rattachée', () => {
  const pb = verifierPublication({ arretes: [{ titre: 'x', voies: [] }], voies: { k: { nom: 'Rue de Madame Dupont', rattachement: 'aucun' } } });
  assert.equal(pb.length, 2);
  assert.equal(verifierPublication({ voies: { k: { nom: 'Avenue Madame Sévigné', rattachement: 'BD TOPO' } } }, new Set(['Avenue Madame Sévigné'])).length, 0);
});

console.log('5. Fichiers publiés');
const index = existsSync(path.join(DONNEES, 'index.json')) ? JSON.parse(readFileSync(path.join(DONNEES, 'index.json'), 'utf8')) : null;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
if (!index) sauter('fichiers publiés', 'aucun index.json');
else {
  essai('index.json : format et communes', () => {
    assert.equal(index.format, 'infrabox-arretes/1');
    assert.ok(index.communes.length >= 1);
    for (const c of index.communes) {
      assert.match(c.insee, /^\d[\dAB]\d{3}$/); assert.ok(c.nom); assert.match(c.releve, ISO);
      assert.ok(existsSync(path.join(DONNEES, c.fichier)), c.fichier);
      assert.ok(!c.lecteurs.includes('litteralis'), 'aucune donnée Litteralis publiée');
    }
  });
  for (const c of index.communes) {
    const doc = JSON.parse(readFileSync(path.join(DONNEES, c.fichier), 'utf8'));
    essai(`${c.nom} : format, identifiants, voies, dates, fiabilité, liens`, () => {
      assert.equal(doc.format, 'infrabox-arretes/1');
      assert.equal(doc.commune.insee, c.insee);
      assert.match(doc.releve.date, ISO);
      assert.ok(doc.releve.sources.length >= 1 && doc.releve.sources.every(s => s.licence && s.collecte));
      assert.equal(doc.arretes.length, c.arretes);
      const ids = new Set();
      for (const a of doc.arretes) {
        assert.ok(!ids.has(a.id), `id en double ${a.id}`); ids.add(a.id);
        assert.ok(a.numero, a.id);
        assert.ok(['permanent', 'temporaire', 'inconnu'].includes(a.type), a.type);
        for (const ch of ['date', 'debut', 'fin', 'date_publication']) if (a[ch] != null) assert.match(a[ch], ISO, `${a.id}.${ch}`);
        // la date de l'acte n'est jamais celle d'un tampon de publication (Meyreuil) : jamais postérieure à la fin
        if (a.date && a.fin && a.type === 'temporaire' && a.lecture === 'texte natif') assert.ok(a.date <= a.fin, `${a.id} : signé après sa fin`);
        for (const v of a.voies) { assert.ok(doc.voies[v.cle], `${a.id} : voie ${v.cle} absente`); assert.ok(NIVEAUX.includes(v.fiabilite), v.fiabilite); }
        for (const [ch, f] of Object.entries(a.fiabilite)) assert.ok(NIVEAUX.includes(f.niveau), `${a.id}.${ch} : ${f.niveau}`);
        if (a.lecture.startsWith('OCR')) for (const ch of ['type', 'mesure']) assert.notEqual(a.fiabilite[ch]?.niveau, 'OCR sûr', `${a.id} : ${ch} lu par OCR marqué sûr`);
        // BLOQUANT de la revue : aucun n° de maison publié, permanents compris
        for (const t of a.troncons) {
          assert.doesNotMatch(t, /n\s*°|num[ée]ro/i, `${a.id} : n° de maison publié dans un tronçon : ${t}`);
          assert.doesNotMatch(t.replace(/\b(?:RD|RN|D|N|A|PR|CD)\s?\d+(?:\s?\+\s?\d+)?\b|\b(?:19|20)\d{2}\b|\b\d+\s?(?:km|m)\b/gi, ' '), /\d/, `${a.id} : chiffre dans un tronçon : ${t}`);
        }
        assert.ok(['voie', 'portion', 'emplacement'].includes(a.portee), `${a.id} : portée ${a.portee}`);
        if (a.numero_liste) assert.notEqual(a.numero_liste, a.numero);
        if (a.lien != null) assert.match(a.lien, /^https:\/\//);
        for (const [ch, f] of Object.entries(a.extraits)) {
          assert.ok(['numero', 'debut', 'fin'].includes(ch), ch);
          assert.ok(existsSync(path.join(DONNEES, f)), `extrait absent ${f}`);
        }
      }
      for (const [k, v] of Object.entries(doc.voies)) {
        assert.equal(k, cleVoie(k), `clé de voie non normalisée : ${k}`);
        assert.ok(v.nom && v.rattachement, k);
        if (!['BD TOPO', 'DiaLog'].includes(v.rattachement))
          assert.doesNotMatch(v.nom, /\s\d{1,3}\s?(?:bis|ter|[a-d])?\b(?!\s*(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre))/i, `voie avec un n° de maison : ${v.nom}`);
        assert.doesNotMatch(k, /\b(?:sas|sasu|sarl|eurl|sci|snc|ets|societe|entreprise|madame|monsieur|mme|demandeur)\b/, `clé de voie qui nomme peut-être une personne : ${k}`);
        if (v.geom) assert.ok(['MultiLineString', 'LineString', 'Point', 'GeometryCollection'].includes(v.geom.type), v.geom.type);
      }
    });
    essai(`${c.nom} : aucune donnée personnelle publiée`, () => {
      const pb = verifierPublication(doc, nomsDeVoieOfficiels(doc));
      assert.deepEqual(pb.slice(0, 5), []);
      const brut = JSON.stringify(doc);
      assert.doesNotMatch(brut, /"(?:titre|objet|demandeur|beneficiaire|petitionnaire|considerants|texte)"\s*:/);
      assert.doesNotMatch(brut, /api-adresse\.data\.gouv\.fr/);
    });
    essai(`${c.nom} : l'évaluation tourne et ne produit que des règles connues`, () => {
      const e = evaluer(doc, { aujourdhui: J });
      assert.equal(e.arretes.length, doc.arretes.length);
      for (const a of e.arretes) assert.ok(Object.values(ETATS).includes(a.etat));
      for (const s of e.signalements) { assert.ok(REGLES[s.regle]); assert.doesNotMatch(s.message, INTERDITS); }
    });
  }
  essai('aucun extrait d’image orphelin', () => {
    const d = path.join(DONNEES, 'extraits');
    if (!existsSync(d)) return;
    const cites = new Set();
    for (const c of index.communes) for (const a of JSON.parse(readFileSync(path.join(DONNEES, c.fichier), 'utf8')).arretes) for (const f of Object.values(a.extraits)) cites.add(f);
    for (const ins of readdirSync(d)) for (const f of readdirSync(path.join(d, ins))) assert.ok(cites.has(`extraits/${ins}/${f}`), `orphelin : ${ins}/${f}`);
  });
}

console.log('6. Confirmations');
const faux = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
essai('enregistrer, relire, retirer', () => {
  const s = faux();
  Conf.enregistrer(s, '84089', 'docman-1', 'fin', 'juste', null, J);
  Conf.enregistrer(s, '84089', 'docman-1', 'debut', 'a_corriger', '2026-12-01', J);
  const d = Conf.charger(s);
  assert.equal(Conf.pourCommune(d, '84089')['docman-1'].fin.statut, 'juste');
  Conf.enregistrer(s, '84089', 'docman-1', 'fin', null);
  assert.equal(Conf.pourCommune(Conf.charger(s), '84089')['docman-1'].fin, undefined);
  assert.throws(() => Conf.enregistrer(s, '84089', 'x', 'titre', 'juste'));
  s.setItem(Conf.CLE, '{pas du json');
  assert.deepEqual(Conf.charger(s), { version: 1, communes: {} });
});
essai('export CSV : BOM, « ; », formule neutralisée, nom de personne retiré', () => {
  const s = faux();
  Conf.enregistrer(s, '84089', 'a1', 'numero', 'a_corriger', '=HYPERLINK("x")', J);
  Conf.enregistrer(s, '84089', 'a1', 'voies', 'a_corriger', 'devant chez Madame Dupont', J);
  const doc = { commune: { insee: '84089', nom: 'Pertuis' }, voies: {}, arretes: [A({ id: 'a1', numero: '26.DST.1' })] };
  const csv = Conf.versCsv(Conf.charger(s), doc);
  assert.ok(csv.startsWith('﻿Commune;Code INSEE;'));
  assert.match(csv, /'=HYPERLINK/);
  assert.doesNotMatch(csv, /Dupont/);
  assert.equal(csv.trim().split('\r\n').length, 3);
});
essai('une confirmation « juste » rend la valeur fiable', () => {
  const a = appliquerConfirmations(A({ fiabilite: { numero: douteux } }), { numero: { statut: 'juste', le: J } });
  assert.ok(FIABLES.has(a.fiabilite.numero.niveau));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
