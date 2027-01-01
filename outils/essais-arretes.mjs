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
//  7. Affichage (15/12/2026) : une nature et une seule par arrêté (tous les fichiers publiés), familles du relevé toutes
//     rangées, filtre lu et écrit dans l'adresse, trait des voies sur la carte, identifiants de la page.
//  8. Relecture des natures (15/12/2026) : marchés, fêtes et manifestations ; jours cités en liste ; 26.DST.982 publié.
//  5 ter. Gros réseaux découpés (18/12/2026) : tête, paquets de tracés, échus ; réassemblage, échus masqués par défaut.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ETATS, REGLES, FIABLES, NIVEAUX, MAX_VOIES_PAIRES, etat, evaluer, signalements, indexAbrogations, appliquerConfirmations, cleVoie, fiabiliteGlobale } from '../site/modules/arretes/js/regles.mjs';
import { contientPersonne, verifierPublication, nomsDeVoieOfficiels } from '../site/modules/arretes/js/personnes.mjs';
import * as Conf from '../site/modules/arretes/js/confirmations.mjs';
import { NATURES, IDS_NATURES, natureDe, lireAdresse, lireArrete, lireReseau, ecrireAdresse, longueurM, traitVoie, SEUIL_VOIE_LONGUE_M, arretesVises, valeursDites, lectureDite, acteLu, placeDite, motifLu } from '../site/modules/arretes/js/affichage.mjs';
import * as Dec from '../site/modules/arretes/js/reseau-decoupe.mjs';
import * as Dia from '../site/modules/arretes/js/dialog.mjs';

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
  assert.equal(evalue([a]).signalements.find(s => s.regle === 'R1').certitude, 'à confirmer (lu sur un scan)');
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

console.log('2 bis. Filtres, chiffres et fichiers disent la même chose');
// Les fonctions de la page (js/app.mjs), prises dans son texte et jouées sur un relevé, avec les champs de filtre donnés.
const APP = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
function page(doc, champs = {}) {
  const EVAL = evaluer(doc, { aujourdhui: J });
  for (const a of EVAL.arretes) { a.nsig = (EVAL.parArrete.get(a.id) || []).length; a.nature = natureDe(a); }
  const prendre = debut => { const i = APP.indexOf(debut); assert.ok(i >= 0, debut); return APP.slice(i, APP.indexOf('\n', APP.startsWith('function', i) ? APP.indexOf('\n}', i) + 1 : i) + 1); };
  const code = ['function filtresListe(a) {', 'const filtres = a =>', 'const filtrés = () =>', 'const signalementsDe = l =>'].map(prendre).join('\n');
  const jouer = new Function('$', 'valeur', 'EVAL', 'ETATS', 'NATURES_CHOISIES', 'arretesVises', 'masqueEchu', 'vueDialog', 'nomVoie', `${code}; return { liste: filtrés(), signalements: signalementsDe(filtrés()) };`);
  return { EVAL, ...jouer(id => ({ checked: !!champs[id] }), id => champs[id] || '', EVAL, ETATS, new Set(IDS_NATURES), arretesVises, () => false, () => false, k => k) };
}
essai('« Abrogés encore publiés » : l’arrêté abrogé seulement, jamais celui qui l’abroge', () => {
  const doc = { voies: VOIES, arretes: [A({ id: 'vieux', numero: 'X1', date: '2024-01-01' }), A({ id: 'neuf', numero: 'X2', date: '2025-01-01', abroge: ['X1'] })] };
  assert.deepEqual(page(doc, { '#f-signal': 'R2' }).liste.map(a => a.id), ['vieux']);
  assert.deepEqual(page(doc, { '#f-signal': 'oui' }).liste.map(a => a.id), ['vieux', 'neuf'], 'les deux restent « avec un signalement »');
  assert.equal(page(doc, { '#f-texte': 'X2' }).signalements.length, 0, 'l’abrogeant seul affiché : rien à retirer');
});
essai('Pertuis : la liste, les signalements et leur fichier comptent les mêmes arrêtés abrogés', () => {
  const doc = JSON.parse(readFileSync(path.join(DONNEES, '84089.json'), 'utf8'));
  const { EVAL, liste, signalements: s } = page(doc, { '#f-signal': 'R2' });
  const abroges = new Set(EVAL.signalements.filter(x => x.regle === 'R2').map(x => x.ids[0]));
  assert.ok(liste.length > 10); assert.ok(liste.every(a => abroges.has(a.id)));
  assert.equal(liste.length, s.filter(x => x.regle === 'R2').length);
  assert.ok(liste.every(a => a.voirie !== false), 'hors voirie masqués');
  const tout = page(doc), peu = page(doc, { '#f-texte': liste[0].numero });
  assert.ok(peu.signalements.length > 0 && peu.signalements.length < tout.signalements.length, 'le fichier des signalements suit les filtres');
});
essai('les boutons des fichiers disent leur nombre de lignes, et le fichier contient ce qui est affiché', () => {
  assert.match(APP, /\$\('#b-csv-liste'\)\.textContent = `Liste filtrée : \$\{lignes\(l\.length\)\} \(CSV pour Excel\)`/); assert.match(APP, /for \(const a of listeTriee\(\)\) l\.push\(/);
  assert.match(APP, /\$\('#b-csv-signal'\)\.textContent = `Signalements : \$\{lignes\(sig\.length\)\} \(CSV\)`/); assert.match(APP, /for \(const s of signalementsDe\(filtrés\(\)\)\) l\.push\(/);
});
essai('valeurs en clair dans le tableur ; un arrêté à venir n’est pas « inconnu »', () => {
  assert.equal(valeursDites({ valeurs: { vitesse_kmh: [30], tonnage_t: [3.5], sens: ['double'] } }), '30 km/h ; 3,5 t ; sens double'); assert.equal(valeursDites({ valeurs: {} }), ''); assert.equal(valeursDites({}), '');
  const dit = a => { const e = etat(a, J); return Dia.etatDit({ ...a, ...e }, J, ETATS); };
  assert.equal(dit(A({ type: 'temporaire', debut: '2026-12-20', fin: '2026-12-31' })), 'pas encore commencé'); assert.equal(dit(A({ date: '2027-01-01' })), 'pas encore commencé');
  assert.equal(dit(A({ type: 'temporaire', debut: '2026-12-01' })), 'état inconnu'); assert.equal(dit(A()), 'en vigueur, d’après les dates');
});

// Clarté des écrans (02/01/2027) : les valeurs internes servent au calcul ; l'écran dit des mots courants, et « sans numéro » quand il
// n'y a pas de n°, jamais le repère interne.
const INTERNES = /présumé|constaté|OCR|BD TOPO|\bBAN\b|natif|structurée|référentiel|\bR\d{1,2}\b|doc-\d|DiaLog-/;
essai('mots de l’écran : ni état interne, ni code de règle, ni sigle de lecture, ni repère à la place d’un numéro', () => {
  for (const e of Object.values(ETATS)) assert.doesNotMatch(Dia.MOTS_ETATS[e], INTERNES, e);
  assert.notEqual(Dia.MOTS_ETATS[ETATS.VIVANT], 'en vigueur', 'présumé d’après les dates : à dire');
  for (const n of NIVEAUX) assert.doesNotMatch(lectureDite(n), INTERNES, n);
  for (const r of Object.values(REGLES)) assert.doesNotMatch(`${r.titre} ${r.certitude}`, INTERNES);
  for (const f of ['84089.json', '13060.json']) {
    const doc = JSON.parse(readFileSync(path.join(MODULE, 'donnees', f), 'utf8')), ev = evaluer(doc, { aujourdhui: J });
    for (const s of ev.signalements) assert.doesNotMatch(`${s.message} ${s.certitude}`, INTERNES, s.regle);
    for (const v of Object.values(doc.voies)) assert.doesNotMatch(placeDite(v.rattachement), INTERNES);
    for (const a of ev.arretes) {
      assert.doesNotMatch(`${Dia.numeroDit(a)} ${Dia.numeroDate(a)} ${Dia.numeroSeul(a)} ${a.motif} ${acteLu(a.lecture)} ${Dia.etatDit(a, J, ETATS)}`, INTERNES, a.id);
      for (const c of Object.values(a.fiabilite || {})) assert.doesNotMatch(motifLu(c.motif), INTERNES, a.id);
    }
  }
  assert.equal(Dia.numeroDit({ numero: 'doc-3702' }), 'sans numéro'); assert.equal(Dia.numeroDit({ numero: 'DiaLog-d32eb232af', sans_numero: true }), 'sans numéro');
  assert.equal(Dia.numeroDate({ numero: 'doc-3702', date: '2026-12-25' }), 'sans numéro, du 25/12/2026'); assert.equal(Dia.numeroDit({ numero: '26.DST.1' }), 'n° 26.DST.1');
  const page = readFileSync(path.join(MODULE, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(page.replaceAll('(BD TOPO)', '').replaceAll('BD TOPO (carte des routes)', '').replaceAll('présumés hors voirie', ''), INTERNES, 'page');
});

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
  for (const f of ['app.mjs', 'regles.mjs', 'affichage.mjs', 'confirmations.mjs', 'personnes.mjs', 'terrain.mjs']) execFileSync(process.execPath, ['--check', path.join(MODULE, 'js', f)]);
});
essai('la page n’insère dans le HTML aucune date ni aucun nombre des données sans échappement', () => {
  const src = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(src, /const fr = iso => esc\(/);
  assert.doesNotMatch(src, /\$\{(?:c\.arretes|st\.erreurs|a\.pages\[champ\]|a\.nsig \|\| '')\}/);
});
essai('la page (HTML et script) n’emploie pas ces mots', () => {
  const page = ['index.html', 'js/app.mjs', 'js/affichage.mjs'].map(f => readFileSync(path.join(MODULE, f), 'utf8')).join('\n');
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
        // jours cités en liste (relecture du 15/12/2026) : au moins deux, triés, le premier = début, le dernier = fin
        if (a.jours != null) {
          assert.ok(Array.isArray(a.jours) && a.jours.length >= 2 && a.jours.every(j => ISO.test(j)), `${a.id} : jours ${a.jours}`);
          assert.deepEqual([...a.jours].sort(), a.jours);
          assert.equal(a.debut, a.jours[0], `${a.id} : début ≠ premier jour`);
          assert.equal(a.fin, a.jours.at(-1), `${a.id} : fin ≠ dernier jour`);
        }
        if (a.cadre != null) assert.ok(['événement', 'permission de voirie'].includes(a.cadre), `${a.id} : cadre ${a.cadre}`);
        if (a.lien != null) assert.match(a.lien, /^https:\/\//);
        for (const [ch, f] of Object.entries(a.extraits)) {
          assert.ok(['numero', 'debut', 'fin'].includes(ch), ch);
          assert.ok(existsSync(path.join(DONNEES, f)), `extrait absent ${f}`);
        }
      }
      for (const [k, v] of Object.entries(doc.voies)) {
        assert.equal(k, cleVoie(k), `clé de voie non normalisée : ${k}`);
        assert.ok(v.nom && v.rattachement, k);
        if (!['BD TOPO', 'DiaLog', 'PR (BD TOPO)'].includes(v.rattachement))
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

// Un relevé de réseau, entier : la tête, plus ses paquets de tracés et ses échus s'il est découpé, réunis par les
// fonctions mêmes de la page (js/reseau-decoupe.mjs).
const lireJson = f => JSON.parse(readFileSync(f, 'utf8'));
function lireReseauEntier(r) {
  const doc = lireJson(path.join(DONNEES, r.fichier));
  const d = Dec.decoupe(doc);
  if (!d) return doc;
  const exacts = new Map();
  for (const p of d.paquets) Dec.appliquerPaquet(doc, lireJson(path.join(MODULE, Dec.adresseFichier(doc, p.f))), exacts);
  if (d.echus) Dec.fusionnerEchus(doc, lireJson(path.join(MODULE, Dec.adresseFichier(doc, d.echus.f))), exacts);
  return doc;
}

console.log('5 bis. Vue « par réseau » (DiaLog) et restrictions programmées (18/12/2026)');
essai('adresse d’un réseau : #reseau=<SIRET> aller-retour, il l’emporte sur la commune, mal formé ignoré', () => {
  assert.equal(ecrireAdresse({ reseau: '22730001900014' }), '#reseau=22730001900014');
  assert.equal(ecrireAdresse({ insee: '84089', reseau: '22730001900014', arrete: 'dialog-x1' }), '#reseau=22730001900014&arrete=dialog-x1');
  assert.equal(lireReseau('#reseau=22730001900014&arrete=dialog-x1'), '22730001900014');
  assert.equal(lireArrete('#reseau=22730001900014&arrete=dialog-x1'), 'dialog-x1');
  assert.equal(lireReseau('#reseau=2273'), null);
  assert.equal(lireReseau('#insee=84089'), null);
  assert.equal(ecrireAdresse({ insee: '84089', reseau: 'abc' }), '#insee=84089');
  assert.equal(lireAdresse('#reseau=22730001900014').insee, null);
});
const GENRES = ['DIR', 'département', 'préfecture', 'DDT'];
if (!index?.reseaux?.length) sauter('réseaux publiés', 'aucun réseau dans index.json');
else {
  essai('index.json : réseaux (SIRET, genre, fichier, aucune donnée Litteralis)', () => {
    const vus = new Set();
    for (const r of index.reseaux) {
      assert.match(r.siret, /^\d{14}$/); assert.ok(!vus.has(r.siret)); vus.add(r.siret);
      assert.ok(GENRES.includes(r.genre), r.genre); assert.ok(r.nom); assert.match(r.releve, ISO);
      assert.equal(r.fichier, `reseau-${r.siret}.json`);
      assert.ok(existsSync(path.join(DONNEES, r.fichier)), r.fichier);
      assert.deepEqual(r.lecteurs, ['dialog'], 'un réseau ne vient que de DiaLog');
      // cible de la grille mobile (M9) : 1 Mo au plus chargé au choix du réseau (la tête, si le relevé est découpé)
      assert.ok(r.taille_ko <= 1000, `${r.nom} : ${r.taille_ko} ko`);
      assert.ok(statSync(path.join(DONNEES, r.fichier)).size <= 1000 * 1024, `${r.fichier} : plus de 1 000 ko`);
      if (r.restrictions) { assert.ok(existsSync(path.join(DONNEES, r.restrictions)), r.restrictions); assert.ok(r.restrictions_n > 0); }
    }
  });
  for (const r of index.reseaux) {
    const doc = lireReseauEntier(r);
    essai(`${r.nom} : format, identifiants, tronçons, géométries, données personnelles`, () => {
      assert.equal(doc.format, 'infrabox-arretes/1');
      assert.equal(doc.reseau.siret, r.siret); assert.equal(doc.commune, undefined);
      assert.ok(doc.releve.sources.some(s => /DiaLog/.test(s.nom) && s.licence && s.collecte));
      assert.match(doc.releve.perimetre || r.perimetre, /DiaLog/);
      assert.equal(doc.arretes.length, r.arretes);
      const ids = new Set(), numeros = new Set();
      for (const a of doc.arretes) {
        assert.ok(!ids.has(a.id), `id en double ${a.id}`); ids.add(a.id);
        assert.match(a.id, /^dialog-[0-9a-f-]+$/);
        assert.equal(a.source, 'dialog'); assert.equal(a.lecture, 'DiaLog');
        if (a.numero.startsWith('DiaLog-')) { assert.ok(!numeros.has(a.numero), `n° de repli en double ${a.numero}`); numeros.add(a.numero); }
        assert.equal(lireArrete(ecrireAdresse({ reseau: r.siret, arrete: a.id })), a.id);
        for (const v of a.voies) assert.ok(doc.voies[v.cle], `${a.id} : voie ${v.cle} absente`);
        for (const t of a.troncons) assert.doesNotMatch(t.replace(/\b(?:RD|RN|D|N|A|PR|CD)\s?\d+[A-Z]?\d{0,2}(?:\s?\+\s?\d+)?\b|\b(?:19|20)\d{2}\b|\b\d+\s?(?:km|m)\b/gi, ' '), /\d/, `${a.id} : chiffre dans un tronçon : ${t}`);
        if (a.lien != null) assert.match(a.lien, /^https:\/\//);
      }
      for (const [k, v] of Object.entries(doc.voies)) {
        assert.equal(k, cleVoie(k));
        assert.equal(v.rattachement, 'DiaLog');
        if (v.geom) assert.ok(['MultiLineString', 'LineString', 'Point', 'MultiPoint', 'GeometryCollection'].includes(v.geom.type), v.geom.type);
      }
      assert.deepEqual(verifierPublication(doc, nomsDeVoieOfficiels(doc)).slice(0, 5), []);
      assert.doesNotMatch(JSON.stringify(doc), /"(?:titre|objet|demandeur|beneficiaire|petitionnaire|considerants|texte)"\s*:/);
    });
    essai(`${r.nom} : l'évaluation tourne, règles connues, ni R10 ni R11`, () => {
      const e = evaluer(doc, { aujourdhui: J });
      assert.equal(e.arretes.length, doc.arretes.length);
      for (const s of e.signalements) { assert.ok(REGLES[s.regle]); assert.ok(!['R10', 'R11'].includes(s.regle), s.regle); assert.doesNotMatch(s.message, INTERDITS); }
    });
    if (r.restrictions) essai(`${r.nom} : restrictions programmées (format, mention, ni arrêté inventé ni donnée personnelle)`, () => {
      const R = JSON.parse(readFileSync(path.join(DONNEES, r.restrictions), 'utf8'));
      assert.equal(R.format, 'infrabox-restrictions/1');
      assert.equal(R.reseau.siret, r.siret);
      assert.match(R.avertissement, /d'après le planning publié par la DIR ; texte de l'arrêté non publié/);
      assert.ok(R.releve.sources.some(s => /etalab/i.test(s.licence)));
      assert.equal(R.restrictions.length, r.restrictions_n);
      const brut = JSON.stringify(R);
      assert.doesNotMatch(brut, INTERDITS);
      assert.doesNotMatch(brut, /en vigueur/i);
      assert.doesNotMatch(brut, /"(?:texte|considerants|demandeur|beneficiaire)"\s*:/);
      const ids = new Set();
      for (const x of R.restrictions) {
        assert.ok(!ids.has(x.id)); ids.add(x.id);
        assert.match(x.id, /^planning-[0-9a-f]{16}$/);
        assert.match(x.jour, ISO); assert.ok(x.route);
        assert.ok(x.arrete == null || /^[A-Z0-9][A-Z0-9-]{2,30}$/i.test(x.arrete), x.arrete);
        for (const c of x.chaussees) assert.ok(['LineString', 'MultiLineString', 'Point'].includes(c.geom.type), c.geom.type);
        if (x.chaussees.length) assert.ok(/plac/.test(x.rattachement), x.rattachement);
      }
      assert.ok(R.restrictions.filter(x => x.chaussees.length).length / R.restrictions.length > 0.8, 'moins de 80 % placées');
    });
  }
}

console.log('5 ter. Gros réseaux découpés : tête, paquets de tracés, échus (18/12/2026)');
essai('découpage, fonctions pures : zone, voies, paquet appliqué, échus fusionnés sans doublon, noms de fichiers gardés', () => {
  const tete = { releve: { date: '2026-12-18', decoupe: { dossier: 'reseau-22730001900014', paquets: [{ f: 't-01.json', bbox: [5, 45, 6, 46] }, { f: 't-02.json', bbox: [6.5, 45, 7, 45.5] }],
    echus: { f: 'echus.json', arretes: 1 } } },
  voies: { a: { nom: 'D1', geom: { type: 'LineString', coordinates: [[5.1, 45.1], [5.2, 45.2]] }, p: 1 }, b: { nom: 'D2', geom: { type: 'Point', coordinates: [6.6, 45.1] } } },
  arretes: [{ id: 'x1', voies: [{ cle: 'a' }] }] };
  assert.deepEqual(Dec.paquetsDeLaZone(tete, [5.5, 45.5, 5.6, 45.6]), ['t-01.json']);
  assert.deepEqual(Dec.paquetsDeLaZone(tete, [5.5, 45.5, 6.8, 45.6], new Set(['t-01.json'])), ['t-02.json']);
  assert.deepEqual(Dec.paquetsDeLaZone({ releve: {} }, [0, 0, 9, 9]), []);
  tete.releve.decoupe.case_deg = 0.25;
  tete.releve.decoupe.paquets[0].cases = [[20, 180]];          // lon 5 à 5,25, lat 45 à 45,25
  assert.deepEqual(Dec.paquetsDeLaZone(tete, [5.5, 45.5, 5.6, 45.6]), [], 'emprise touchée, mais aucune case traversée');
  assert.deepEqual(Dec.paquetsDeLaZone(tete, [5.1, 45.1, 5.12, 45.12]), ['t-01.json']);
  delete tete.releve.decoupe.paquets[0].cases;
  const z = Dec.emprise({ lat: 45, lon: 6 }, 300);
  assert.ok(Math.abs((z[3] - z[1]) * 111320 - 600) < 1 && z[0] < 6 && z[2] > 6);
  assert.equal(Dec.adresseFichier(tete, 't-01.json'), 'donnees/reseau-22730001900014/t-01.json');
  for (const mauvais of ['../index.json', 't-1.json', 'echus.js', '/etc/passwd', 't-01.json?x']) assert.equal(Dec.adresseFichier(tete, mauvais), null, mauvais);
  assert.equal(Dec.adresseFichier({ releve: { decoupe: { dossier: '../x' } } }, 't-01.json'), null);
  const exacts = new Map();
  const exact = { type: 'LineString', coordinates: [[5.1, 45.1], [5.15, 45.12], [5.2, 45.2]] };
  assert.deepEqual(Dec.appliquerPaquet(tete, { voies: { a: exact, c: { type: 'Point', coordinates: [5.5, 45.5] } } }, exacts), ['a']);
  assert.deepEqual(tete.voies.a.geom, exact); assert.equal(tete.voies.a.p, undefined); assert.equal(exacts.size, 2);
  assert.equal(Dec.echusNonCharges(tete, false), 1);
  const echus = { arretes: [{ id: 'x1' }, { id: 'e1', voies: [{ cle: 'c' }] }], voies: { a: { nom: 'autre' }, c: { nom: 'D3', geom: { type: 'Point', coordinates: [5.5, 45.6] }, p: 1 } } };
  assert.equal(Dec.fusionnerEchus(tete, echus, exacts), 1);
  assert.equal(tete.arretes.length, 2); assert.equal(tete.voies.a.nom, 'D1', 'une voie déjà là n’est pas remplacée');
  assert.deepEqual(tete.voies.c.geom.coordinates, [5.5, 45.5], 'tracé exact déjà lu appliqué'); assert.equal(tete.voies.c.p, undefined);
  assert.equal(Dec.echusNonCharges(tete, true), 0);
});
essai('vue réseau : échu constaté masqué par défaut, montré par la case ou par l’état choisi ; commune jamais touchée', () => {
  const e = { etat: ETATS.ECHU }, v = { etat: ETATS.VIVANT }, p = { etat: ETATS.ECHU_PRESUME };
  assert.equal(Dec.masqueEchu(e, { reseau: true }), true);
  assert.equal(Dec.masqueEchu(e, { reseau: true, montrer: true }), false);
  assert.equal(Dec.masqueEchu(e, { reseau: true, etatChoisi: ETATS.ECHU }), false);
  assert.equal(Dec.masqueEchu(v, { reseau: true }), false);
  assert.equal(Dec.masqueEchu(p, { reseau: true }), false, 'un échu présumé reste à confirmer : jamais masqué');
  assert.equal(Dec.masqueEchu(e, { reseau: false }), false);
});
for (const r of index?.reseaux || []) {
  const tete = lireJson(path.join(DONNEES, r.fichier));
  const d = Dec.decoupe(tete);
  if (!d) continue;
  const entier = lireReseauEntier(r);
  essai(`${r.nom} : découpage (tête ≤ 1 000 ko, paquets complets, aucun fichier orphelin)`, () => {
    assert.equal(d.dossier, `reseau-${r.siret}`);
    const dossier = path.join(DONNEES, d.dossier);
    const attendus = new Set([...d.paquets.map(p => p.f), ...(d.echus ? [d.echus.f] : [])]);
    assert.deepEqual(new Set(readdirSync(dossier)), attendus, 'fichiers du dossier = fichiers décrits');
    const echus = d.echus ? lireJson(path.join(dossier, d.echus.f)) : { arretes: [], voies: {} };
    if (d.echus) { assert.equal(echus.format, 'infrabox-arretes-echus/1'); assert.equal(echus.arretes.length, d.echus.arretes); assert.equal(echus.reseau, r.siret); }
    const toutesVoies = { ...tete.voies, ...echus.voies };
    const vues = new Set();
    d.paquets.forEach((p, i) => {
      const P = lireJson(path.join(dossier, p.f));
      assert.equal(P.format, 'infrabox-arretes-troncons/1'); assert.equal(P.reseau, r.siret);
      assert.ok(statSync(path.join(dossier, p.f)).size <= 160 * 1024, `${p.f} trop lourd`);
      for (const [k, g] of Object.entries(P.voies)) {
        assert.ok(!vues.has(k), `tronçon ${k} dans deux paquets`); vues.add(k);
        assert.equal(toutesVoies[k]?.p, i + 1, `${k} : paquet ${toutesVoies[k]?.p} annoncé, trouvé dans ${p.f}`);
        assert.ok(['MultiLineString', 'LineString', 'Point', 'MultiPoint', 'GeometryCollection'].includes(g.type));
      }
    });
    for (const [k, v] of Object.entries(toutesVoies)) if (Number.isInteger(v.p)) assert.ok(vues.has(k), `${k} : tracé exact introuvable`);
    assert.equal(entier.arretes.length, r.arretes);
    assert.ok(Object.values(entier.voies).every(v => v.p === undefined));
  });
  essai(`${r.nom} : les échus à part le sont à la date du relevé ; la tête seule donne les mêmes états`, () => {
    const jour = tete.releve.date;
    const E = evaluer(entier, { aujourdhui: jour });
    const ids = new Set(tete.arretes.map(a => a.id));
    for (const a of E.arretes) if (!ids.has(a.id)) assert.equal(a.etat, ETATS.ECHU, `${a.id} mis à part sans être échu`);
    const T = evaluer(tete, { aujourdhui: J > jour ? J : jour });
    const etatsEntier = new Map(evaluer(entier, { aujourdhui: J > jour ? J : jour }).arretes.map(a => [a.id, a.etat]));
    for (const a of T.arretes) assert.equal(a.etat, etatsEntier.get(a.id), a.id);
    // signalements : ceux de la tête seule sont ceux du relevé entier qui ne touchent aucun échu mis à part
    const cle = s => `${s.regle}|${[...s.ids].sort().join('|')}`;
    const attendus = new Set(E.signalements.filter(s => s.ids.every(id => ids.has(id))).map(cle));
    assert.deepEqual(new Set(evaluer(tete, { aujourdhui: jour }).signalements.map(cle)), attendus);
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

console.log('7. Affichage : natures, adresse, carte');
const ST = 'interdiction de stationner', SR = 'stationnement réglementé', PL = 'poids lourds / tonnage', VIT = 'limitation de vitesse';
essai('nature : une règle simple, dans l’ordre (aucune mesure, stationnement seul, temporaire, puis la priorité)', () => {
  assert.equal(natureDe(A({ mesures: [] })), 'non-lue');
  assert.equal(natureDe(A({ mesures: undefined })), 'non-lue');
  assert.equal(natureDe(A({ mesures: [ST, SR] })), 'stationnement');
  assert.equal(natureDe(A({ type: 'temporaire', mesures: [ST] })), 'stationnement');        // déménagement, livraison : stationnement
  assert.equal(natureDe(A({ type: 'inconnu', mesures: [SR] })), 'stationnement');
  assert.equal(natureDe(A({ type: 'temporaire', mesures: [ST, 'circulation alternée', VIT] })), 'chantiers');
  assert.equal(natureDe(A({ type: 'temporaire', mesures: [VIT] })), 'chantiers');
  assert.equal(natureDe(A({ mesures: [VIT, ST] })), 'vitesse');
  assert.equal(natureDe(A({ mesures: ['circulation interdite / fermeture', PL] })), 'poids');  // « interdite aux plus de 3,5 t »
  assert.equal(natureDe(A({ mesures: [ST, SR, PL, 'piétonnisation / aire piétonne'] })), 'circulation'); // l'aire piétonne l'emporte
  assert.equal(natureDe(A({ mesures: ['sens unique / sens interdit', ST] })), 'circulation');
  assert.equal(natureDe(A({ mesures: ['(mesure de DiaLog : Gabarit)'] })), 'autres');
});
essai('nature : un tonnage lu dans le texte d’un acte de stationnement reste du stationnement, pas dans DiaLog', () => {
  assert.equal(natureDe(A({ source: 'docman', mesures: [ST, SR, PL] })), 'stationnement');
  assert.equal(natureDe(A({ source: 'dialog', lecture: 'DiaLog', mesures: [PL, ST] })), 'poids');
  assert.equal(natureDe(A({ source: 'docman', mesures: [PL] })), 'poids');                    // tonnage seul : poids lourds
});
essai('nature : un type corrigé par l’agent la fait changer (calculée après les confirmations)', () => {
  const a = A({ id: 'nat1', type: 'temporaire', debut: '2026-12-01', fin: '2026-12-31', mesures: ['sens unique / sens interdit'], fiabilite: { type: douteux } });
  assert.equal(natureDe(evalue([a]).arretes[0]), 'chantiers');
  assert.equal(natureDe(evalue([a], { confirmations: { nat1: { type: { statut: 'a_corriger', valeur: 'permanent', le: J } } } }).arretes[0]), 'circulation');
});
essai('toutes les familles de mesures du relevé (extraction.py, DiaLog) sont rangées ailleurs que dans « Autres »', () => {
  const ex = readFileSync(path.join(RACINE, 'outils', 'arretes', 'extraction.py'), 'utf8');
  const bloc = ex.slice(ex.indexOf('MESURES = ['), ex.indexOf('FAMILLES ='));
  const familles = [...bloc.matchAll(/^\s*\("([^"]+)",\s*r"/gm)].map(m => m[1]);
  assert.ok(familles.length >= 12, `familles lues : ${familles.length}`);
  const so = readFileSync(path.join(RACINE, 'outils', 'arretes', 'sources.py'), 'utf8');
  const dl = so.slice(so.indexOf('DIALOG_MESURES = {'), so.indexOf('}', so.indexOf('DIALOG_MESURES = {')));
  const dialog = [...dl.matchAll(/:\s*"([^"]+)"/g)].map(m => m[1]);
  assert.ok(dialog.length >= 5, `mesures DiaLog lues : ${dialog.length}`);
  for (const f of new Set([...familles, ...dialog])) assert.notEqual(natureDe(A({ mesures: [f] })), 'autres', f);
});
if (index) {
  for (const c of index.communes) {
    const doc = JSON.parse(readFileSync(path.join(DONNEES, c.fichier), 'utf8'));
    essai(`${c.nom} : chaque arrêté tombe dans exactement une nature (cases cochées une à une : ni oubli ni double compte)`, () => {
      const e = evaluer(doc, { aujourdhui: J });
      for (const a of e.arretes) {
        const n = natureDe(a);
        assert.equal(NATURES.filter(x => x.id === n).length, 1, `${a.id} : nature ${n}`);
      }
      // ce que la page fait : une seule case cochée à la fois ; la réunion redonne tout, sans doublon
      const vus = IDS_NATURES.flatMap(id => e.arretes.filter(a => new Set([id]).has(natureDe(a))).map(a => a.id));
      assert.equal(vus.length, e.arretes.length);
      assert.equal(new Set(vus).size, e.arretes.length);
      // toutes cochées : tout ; aucune : rien
      assert.equal(e.arretes.filter(a => new Set(IDS_NATURES).has(natureDe(a))).length, doc.arretes.length);
      assert.equal(e.arretes.filter(a => new Set().has(natureDe(a))).length, 0);
      // aucune mesure lue : jamais rangé ailleurs que dans « non-lue », sauf un temporaire « événement » (marché, fête…) ou
      // une permission de voirie
      for (const a of e.arretes) if (!(a.mesures || []).length && !(a.type === 'temporaire' && a.cadre === 'événement')) assert.equal(natureDe(a), a.cadre === 'permission de voirie' ? 'permissions' : 'non-lue', a.id);
      for (const a of e.arretes) if (a.type === 'temporaire' && a.cadre === 'événement') assert.equal(natureDe(a), 'evenements', a.id);
    });
  }
}
essai('adresse : lecture (absent, « aucune », natures inconnues, virgule encodée, ancien lien #insee=…)', () => {
  assert.deepEqual(lireAdresse('#insee=84089'), { insee: '84089', natures: null });
  assert.deepEqual(lireAdresse(''), { insee: null, natures: null });
  assert.deepEqual(lireAdresse(undefined), { insee: null, natures: null });
  assert.deepEqual([...lireAdresse('#insee=84089&natures=vitesse,stationnement').natures], ['vitesse', 'stationnement']);
  assert.deepEqual([...lireAdresse('insee=13060&natures=chantiers%2Cpoids').natures], ['chantiers', 'poids']);
  assert.equal(lireAdresse('#insee=84089&natures=aucune').natures.size, 0);
  assert.deepEqual([...lireAdresse('#natures=vitesse,inconnue,<script>').natures], ['vitesse']);
  assert.equal(lireAdresse('#natures=inconnue').natures, null);                    // rien de lisible : tout afficher
  assert.equal(lireAdresse(`#natures=${IDS_NATURES.join(',')}`).natures, null);   // toutes citées : comme absent
  assert.equal(lireAdresse('#insee=2A004').insee, '2A004');
  assert.equal(lireAdresse('#insee=2a004').insee, '2A004');
  assert.equal(lireAdresse('#insee=8408').insee, null);
  assert.equal(lireAdresse('#insee=84089"><img').insee, null);
});
essai(`adresse : écriture canonique, et aller-retour pour les ${2 ** IDS_NATURES.length} choix de cases`, () => {
  assert.equal(ecrireAdresse({ insee: '84089', natures: new Set(IDS_NATURES) }), '#insee=84089');
  assert.equal(ecrireAdresse({ insee: '84089', natures: null }), '#insee=84089');
  assert.equal(ecrireAdresse({ insee: '84089', natures: new Set() }), '#insee=84089&natures=aucune');
  assert.equal(ecrireAdresse({ insee: '84089', natures: new Set(['vitesse', 'stationnement']) }), '#insee=84089&natures=stationnement,vitesse');
  assert.equal(ecrireAdresse({ natures: new Set(['poids']) }), '#natures=poids');
  assert.equal(ecrireAdresse({}), '');
  assert.equal(ecrireAdresse({ insee: 'x<y' }), '');
  for (let m = 0; m < 2 ** IDS_NATURES.length; m++) {
    const choix = new Set(IDS_NATURES.filter((_, i) => m & (1 << i)));
    const h = ecrireAdresse({ insee: '13060', natures: choix });
    assert.match(h, /^#insee=13060(&natures=[a-z,-]+)?$/, h);
    const r = lireAdresse(h);
    assert.equal(r.insee, '13060');
    assert.deepEqual([...(r.natures ?? IDS_NATURES)].sort(), [...choix].sort(), h);
  }
});
essai('carte : longueur des voies, et trait fin quand la mesure ne vise peut-être qu’une partie de la ligne', () => {
  const ligne = (km) => ({ type: 'MultiLineString', coordinates: [[[5.5, 43.7], [5.5, 43.7 + km / 111.195]]] });
  assert.ok(Math.abs(longueurM(ligne(1.2)) - 1200) < 2, longueurM(ligne(1.2)));
  assert.equal(longueurM({ type: 'Point', coordinates: [5.5, 43.7] }), 0);
  assert.equal(longueurM(null), 0);
  const bdtopo = { rattachement: 'BD TOPO' }, dialog = { rattachement: 'DiaLog' };
  assert.equal(traitVoie(bdtopo, ['voie'], 400), 'plein');
  assert.equal(traitVoie(bdtopo, ['voie'], SEUIL_VOIE_LONGUE_M + 1), 'fin');            // la RD de 6 km d'un chantier de 100 m
  assert.equal(traitVoie(bdtopo, ['emplacement'], 200), 'fin');                          // « au droit du n° … »
  assert.equal(traitVoie(bdtopo, ['emplacement', 'portion'], 200), 'fin');
  assert.equal(traitVoie(bdtopo, ['emplacement', 'voie'], 200), 'plein');
  assert.equal(traitVoie(dialog, ['voie'], 3500), 'plein');                              // emprise exacte de DiaLog
  assert.equal(traitVoie({ rattachement: 'BAN sûr' }, ['voie'], 0), 'plein');            // un point de la BAN
});
essai('page : chaque élément cherché par le script existe (index.html ou gabarit du script)', () => {
  const html = readFileSync(path.join(MODULE, 'index.html'), 'utf8'), js = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  const ids = new Set([...js.matchAll(/\$\('#([\w-]+)/g), ...js.matchAll(/getElementById\('([\w-]+)'\)/g)].map(m => m[1]));
  assert.ok(ids.has('natures-cases') && ids.has('compte-affiches'), [...ids].join(' '));
  for (const id of ids) assert.ok(html.includes(`id="${id}"`) || js.includes(`id="${id}"`), `#${id} introuvable`);
  assert.match(js, /lireAdresse\(location\.hash\)/);
});

console.log('8. Relecture des natures (15/12/2026)');
essai('nature : un temporaire « événement » va dans « Marchés, fêtes et manifestations », quelles que soient ses mesures', () => {
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'événement', mesures: [ST, 'circulation interdite / fermeture'] })), 'evenements');
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'événement', mesures: [ST] })), 'evenements');        // marché : stationnement seul
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'événement', mesures: [] })), 'evenements');          // occupation sans mesure lue
  assert.equal(natureDe(A({ type: 'permanent', cadre: 'événement', mesures: [ST] })), 'stationnement');      // règlement permanent d'un jour de marché
  assert.equal(natureDe(A({ type: 'temporaire', mesures: ['circulation alternée'] })), 'chantiers');
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'événement', mesures: [ST] , id: 'ev1' })), 'evenements');
  assert.ok(NATURES.some(n => n.id === 'evenements') && !NATURES.some(n => /Chantiers et événements/.test(n.libelle)));
});
essai('nature : une permission de voirie sans mesure va dans « Permissions de voirie » ; avec une mesure, selon la mesure', () => {
  assert.equal(natureDe(A({ type: 'inconnu', cadre: 'permission de voirie', mesures: [] })), 'permissions');
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'permission de voirie', mesures: [] })), 'permissions');
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'permission de voirie', mesures: [ST] })), 'stationnement');   // échafaudage
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'permission de voirie', mesures: ['circulation alternée'] })), 'chantiers');
  assert.equal(natureDe(A({ type: 'inconnu', mesures: [] })), 'non-lue');
  assert.equal(natureDe(A({ type: 'temporaire', cadre: 'événement', mesures: [] })), 'evenements');                 // l'événement d'abord
});
essai('nature : un type corrigé en « permanent » par l’agent sort l’événement de « Marchés, fêtes et manifestations »', () => {
  const a = A({ id: 'ev2', type: 'temporaire', cadre: 'événement', debut: '2026-12-19', fin: '2026-12-26', mesures: [ST], fiabilite: { type: douteux } });
  assert.equal(natureDe(evalue([a]).arretes[0]), 'evenements');
  assert.equal(natureDe(evalue([a], { confirmations: { ev2: { type: { statut: 'a_corriger', valeur: 'permanent', le: J } } } }).arretes[0]), 'stationnement');
});
if (index && index.communes.some(c => c.insee === '84089')) {
  const pertuis = JSON.parse(readFileSync(path.join(DONNEES, '84089.json'), 'utf8'));
  essai('Pertuis, 26.DST.982 (prolongation des horaires du marché, les samedis 19 et 26 décembre 2026) : lu en entier', () => {
    const a = pertuis.arretes.find(x => x.numero === '26.DST.982');
    assert.ok(a, '26.DST.982 absent du relevé publié');
    assert.equal(a.type, 'temporaire');
    assert.deepEqual(a.mesures, ['interdiction de stationner', 'circulation interdite / fermeture']);
    assert.equal(a.debut, '2026-12-19');
    assert.equal(a.fin, '2026-12-26');                                   // fin = le dernier jour cité
    assert.deepEqual(a.jours, ['2026-12-19', '2026-12-26']);
    assert.equal(a.cadre, 'événement');
    assert.ok(a.voies.some(v => v.cle === 'place garcin'));
    const e = evaluer(pertuis, { aujourdhui: J }).arretes.find(x => x.id === a.id);
    assert.equal(natureDe(e), 'evenements');
    assert.equal(e.etat, ETATS.INCONNU);                                 // au 14/12 : pas encore en vigueur…
    assert.match(e.motif, /pas encore en vigueur \(début le 19\/12\/2026\)/);
    assert.equal(etat(a, '2026-12-20').etat, ETATS.VIVANT);              // … en cours entre les deux samedis…
    assert.equal(etat(a, '2026-12-27').etat, ETATS.ECHU);                // … échu après le 26 (texte natif : constaté)
    assert.ok(!evaluer(pertuis, { aujourdhui: J }).signalements.some(s => s.regle === 'R8' && s.ids.includes(a.id)), 'R8 « sans date de fin »');
  });
} else sauter('Pertuis, 26.DST.982', 'fichier 84089.json absent');

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s)`);
process.exit(echecs ? 1 : 0);
