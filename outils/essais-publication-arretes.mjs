// Essais de la maquette « Rédiger et publier un arrêté de voirie » (site/modules/publication-arretes/), sans cadriciel
// ni dépendance. Lancer depuis la racine du dépôt :  node outils/essais-publication-arretes.mjs
//
//  1. Fichiers : syntaxe de chaque module (node --check), copies conformes (règles, personnes, relevé de Pertuis),
//     bandeau « sans valeur juridique », aucun appel réseau sortant hors fond de carte de l'IGN, vocabulaire prudent,
//     parcours sans envoi (ni registre simulé, ni DiaLog, ni écran des destinations : retirés le 15/12/2026).
//  2. Modèles : les 13 modèles produisent un acte complet, en permanent ET en temporaire (case indépendante du
//     modèle), sans nom de personne ; période continue ou jours précis ; article de durée.
//  3. Contrôles : saisie incomplète, période (date de fin obligatoire), n° pris, n° de maison, et les règles R2 à R11
//     sur les arrêtés publiés de Pertuis (relevé du 14/12/2026, date d'évaluation fixée au 15/12/2026 pour que les
//     essais ne dépendent pas du jour), compte tenu de la période du projet ; l'alerte « Recoupement » (même lieu,
//     période commune, quelle que soit la nature de l'arrêté relevé) ; arrêtés existants en attente ou non chargés.
//  4. Version modifiable (.docx) : zip stocké (structure, CRC), parties Office Open XML, XML bien formé et échappé,
//     texte identique à celui de l'acte, plan en image ; si les outils sont là : `unzip -t` et `textutil` (macOS).
//  5. Brouillon : stockage abîmé, reprise d'un brouillon de la version précédente, n° proposé.
//  6. Plan et acte : SVG sans valeur manquante, champs laissés à la commune, échappement du HTML.
//  7. Projet en JSON : aller-retour enregistrer → reprendre identique pour les 13 modèles (permanent, temporaire
//     continu, jours précis), voies refaites d'après les référentiels, fichiers abîmés ou d'une autre version refusés
//     avec un message, sans exception ni pollution de prototype ; bornes de lecture = bornes des champs de la page.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'publication-arretes');
const SOURCE_ARRETES = process.env.MODULE_ARRETES || path.join(RACINE, '..', 'infrabox-site-arretes', 'site', 'modules', 'arretes');
const imp = f => import(pathToFileURL(path.join(MODULE, 'js', f)).href);
const M = await imp('modeles.mjs'), G = await imp('geo.mjs'), X = await imp('exports.mjs'), Ctl = await imp('controles.mjs');
const B = await imp('brouillon.mjs'), A = await imp('acte.mjs'), P = await imp('personnes.mjs'), RG = await imp('regles.mjs');
const D = await imp('docx.mjs'), PJ = await imp('projet.mjs');
const lireJSON = f => JSON.parse(readFileSync(path.join(MODULE, f), 'utf8'));
const RELEVE = lireJSON('donnees/84089.json'), IDX = lireJSON('donnees/voies-84089.json');
const COMMUNE = { insee: '84089', nom: 'Pertuis', departement: 'Vaucluse', tribunal: 'tribunal administratif de Nîmes' };
const JOUR = '2026-12-15';

let reussis = 0, echecs = 0, sautes = 0;
function essai(nom, f) {
  try { const r = f(); if (r === 'sauté') { sautes++; console.log('  saut ' + nom); return; } reussis++; console.log('  ok   ' + nom); }
  catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').join('\n         ')); }
}
const titre = t => console.log('\n' + t);

// Mots que la maquette ne doit jamais employer (assemblés ici pour que ce fichier ne les contienne pas en clair).
const MOTS_PROSCRITS = [['ill', 'égal'], ['ill', 'egal'], ['cad', 'uc'], ['obsol', 'ète'], ['obsol', 'ete']].map(x => x.join(''));
const proscrit = s => MOTS_PROSCRITS.find(m => String(s).toLowerCase().includes(m));
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const sansCommentaires = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// Voie de la BD TOPO telle que la page la range dans la saisie
function voie(cle, troncons = null) {
  const v = IDX.voies[cle];
  assert.ok(v, `voie absente de l'index : ${cle}`);
  const s = v.troncons.map(id => IDX.troncons[id].s);
  return { cle, nom: M.joliNom(v.nom), troncons, trace: null, origine: 'BD TOPO', classement: v.classement, urbain: v.urbain, cles_releve: v.cles_releve || [],
    sens_bdtopo: s.every(x => x === 'direct' || x === 'inverse') ? 'unique' : s.every(x => x === 'double') ? 'double' : 'mixte' };
}
// Saisie complète d'un modèle (valeurs plausibles), sur une voie
function saisie(id, cle = 'rue paul arene', reglages = {}) {
  const s = M.nouvelleSaisie(id, { numero: reglages.numero || 'MAQ-2026-101', signataire: reglages.signataire || 'maire' });
  s.voies = [voie(cle)];
  if (reglages.type) { s.type = reglages.type; s.type_choisi = true; }
  if (s.type === 'temporaire') Object.assign(s.periode, { debut: '2026-12-21', fin: '2026-12-23', heure_debut: '08:00', heure_fin: '18:00' });
  const p = s.parametres;
  if (id === 'trav-alternee' || id === 'trav-barree' || id === 'trav-stationnement') p.motif_travaux ||= 'réfection de la chaussée';
  if (id === 'trav-barree') s.deviation = [voie('impasse paul arene')];
  if (id === 'stat-reserve') { s.emplacement = { point: [5.505, 43.694], repere: 'devant la médiathèque' }; }
  if (id === 'circ-sens-unique') p.sens ||= 'A_TO_B';
  Object.assign(p, reglages.parametres || {});
  if (reglages.periode) Object.assign(s.periode, reglages.periode);
  if (reglages.voies) s.voies = reglages.voies;
  if (reglages.abroge) s.abroge = reglages.abroge;
  return s;
}
const construire = s => M.construireArrete(s, { commune: COMMUNE, aujourdhui: JOUR });
const geoms = s => Object.fromEntries(s.voies.map(v => [v.cle, G.geometrie(G.lignesDeVoie(v, IDX, RELEVE))]).filter(([, g]) => g));
function controler(s, releve = RELEVE) {
  const a = construire(s);
  return { a, C: Ctl.controler(s, a, { releve, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE }) };
}
const trouver = (C, f) => C.find(f);
const avec = (C, id) => C.filter(c => c.id === id || c.id.startsWith(id + '-') || c.regle === id);
function fauxStockage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

// ============================================================================================================
titre('1. Fichiers');
const fichiersJS = readdirSync(path.join(MODULE, 'js')).filter(f => f.endsWith('.mjs'));
essai(`syntaxe des ${fichiersJS.length} modules (node --check)`, () => {
  for (const f of fichiersJS) execFileSync(process.execPath, ['--check', path.join(MODULE, 'js', f)], { stdio: 'pipe' });
  execFileSync(process.execPath, ['--check', fileURLToPath(import.meta.url)], { stdio: 'pipe' });
});
// Empreintes des copies prises au module « Arrêtés de voirie » (commit 3c9b4a7 de infrabox-site-arretes), inchangées ici.
const COPIES = {
  'js/regles.mjs': 'c80f0739a273dc40fe0c9ea0104ff6d72460577e9896c1f1647d048476b34324',
  'js/personnes.mjs': 'e0b2ab670205e961b31da07d96f60d0d2326639a6cb9ff6de657d3fe00fc19ad',
  'donnees/84089.json': '242cdacbf07bc9db9cef2b1d436ddc4a6a9df0d00a5e16d02c9afed7a4e516a3',
};
essai('copies conformes aux empreintes relevées (règles, personnes, relevé de Pertuis)', () => {
  for (const [f, h] of Object.entries(COPIES)) assert.equal(sha(path.join(MODULE, f)), h, f);
});
essai('copies comparées au module des arrêtés (information : il peut avoir évolué depuis)', () => {
  if (!existsSync(SOURCE_ARRETES)) return 'sauté';
  const diff = Object.keys(COPIES).filter(f => existsSync(path.join(SOURCE_ARRETES, f)) && sha(path.join(SOURCE_ARRETES, f)) !== COPIES[f]);
  if (diff.length) console.log(`         (le module des arrêtés a changé depuis la copie : ${diff.join(', ')} — à recopier si voulu)`);
});
essai('chaque module préchargé dès l’en-tête de la page (modulepreload), sans cascade sur un réseau lent', () => {
  const h = readFileSync(path.join(MODULE, 'index.html'), 'utf8');
  for (const f of fichiersJS) assert.ok(h.includes(`<link rel="modulepreload" href="js/${f}">`), f);
});
essai('Leaflet présent dans le module (aucun chargement extérieur)', () => {
  // lot 5 : la version est dans le nom du dossier (cache d'un an, netlify.toml)
  for (const f of ['leaflet.js', 'leaflet.css']) assert.ok(existsSync(path.join(MODULE, 'lib', 'leaflet-1.9.4', f)), f);
});
const PAGES = ['index.html'].map(f => [f, readFileSync(path.join(MODULE, f), 'utf8')]);
const CODE = fichiersJS.map(f => [f, readFileSync(path.join(MODULE, 'js', f), 'utf8')]);
essai('bandeau « aucune valeur juridique » sur la page et sur l’acte', () => {
  for (const [f, h] of PAGES) assert.match(h, /aucune valeur juridique/i, f);
  assert.match(A.AVERTISSEMENT, /sans valeur juridique/);
});
essai('registre simulé, envoi et DiaLog retirés : fichiers absents, plus aucune mention dans la page ni le code', () => {
  for (const f of ['registre.html', 'js/registre.mjs', 'js/page-registre.mjs']) assert.ok(!existsSync(path.join(MODULE, f)), f);
  // regles.mjs et personnes.mjs sont des copies inchangées du module des arrêtés (leur vocabulaire n'est pas d'ici)
  for (const [f, t] of [...PAGES, ...CODE.filter(([f]) => !['regles.mjs', 'personnes.mjs'].includes(f)).map(([f, t]) => [f, sansCommentaires(t)])])
    for (const motif of [/dialog/i, /registre simulé/i, /registre\.html/, /où sera envoyé/i, /publication simulée/i, /data-etape="7"/])
      assert.ok(!motif.test(t), `${f} : ${motif}`);
  assert.equal((PAGES[0][1].match(/class="carte-section etape"/g) || []).length, 6, '6 étapes');
});
essai('aucun appel réseau sortant : fetch relatifs, tuiles de data.geopf.fr seulement, pas de script ni de feuille extérieurs', () => {
  for (const [f, s] of CODE) {
    const c = sansCommentaires(s);
    for (const m of c.matchAll(/fetch\(\s*(['"`])([^'"`]*)/g)) assert.ok(!/^[a-z]+:|^\/\//i.test(m[2]), `${f} : fetch(${m[2]})`);
    assert.ok(!/XMLHttpRequest|sendBeacon|new WebSocket|new EventSource|importScripts/.test(c), `${f} : autre canal réseau`);
    for (const m of c.matchAll(/`(https?:\/\/[^`]*\{z\}[^`]*)`|wmts|tileLayer\(\s*['"`](https?:\/\/[^'"`]+)/g)) {
      const u = m[1] || m[2];
      if (u) assert.match(u, /^https:\/\/data\.geopf\.fr\//, `${f} : tuiles ${u}`);
    }
    for (const m of c.matchAll(/import\s[^'"]*['"]([^'"]+)['"]/g)) assert.ok(m[1].startsWith('./'), `${f} : import ${m[1]}`);
  }
  for (const [f, h] of PAGES) {
    for (const m of h.matchAll(/<(?:script|link|img|iframe)\b[^>]*(?:src|href)="([^"]+)"/g)) assert.ok(!/^[a-z]+:|^\/\//i.test(m[1]), `${f} : ${m[1]}`);
  }
});
essai('aucune variable de débogage posée sur window ni globalThis par la page', () => {
  for (const [f, s] of CODE) {
    const c = sansCommentaires(s);
    assert.ok(!/\b(?:window|globalThis|self)\s*\.\s*[A-Za-z_$][\w$]*\s*=(?!=)/.test(c), `${f} : affectation sur window`);
    assert.ok(!/\b(?:window|globalThis)\s*\[[^\]]+\]\s*=(?!=)/.test(c), `${f} : affectation sur window[…]`);
    assert.ok(!/Object\.assign\(\s*(?:window|globalThis)\b/.test(c), `${f} : Object.assign(window, …)`);
  }
});
essai('vocabulaire prudent dans les pages, le code (hors commentaires) et la feuille de style', () => {
  for (const [f, s] of [...PAGES, ...CODE.map(([f, s]) => [f, sansCommentaires(s)]), ['module.css', readFileSync(path.join(MODULE, 'css', 'module.css'), 'utf8')]])
    assert.equal(proscrit(s), undefined, f);
});
essai('aucune donnée d’un éditeur de logiciels d’arrêtés dans les données du module', () => {
  for (const f of readdirSync(path.join(MODULE, 'donnees'))) {
    const t = readFileSync(path.join(MODULE, 'donnees', f), 'utf8').toLowerCase();
    assert.ok(!t.includes('litteralis') && !t.includes('sogelink'), f);
  }
});
essai('fichier des voies : format provisoire, 500 voies au moins, tronçons cohérents', () => {
  assert.match(IDX.format, /provisoire/);
  assert.ok(Object.keys(IDX.voies).length >= 500);
  for (const [k, v] of Object.entries(IDX.voies)) for (const id of v.troncons) assert.equal(IDX.troncons[id]?.v, k, `${k} / ${id}`);
  for (const t of Object.values(IDX.troncons)) assert.ok(t.c.length >= 2 && t.c.every(p => p.every(Number.isFinite)));
});

// ============================================================================================================
titre('2. Modèles');
essai('13 modèles, 6 natures, chaque modèle rattaché à une nature', () => {
  assert.equal(M.MODELES.length, 13);
  assert.equal(M.NATURES.length, 6);
  for (const m of M.MODELES) assert.ok(M.NATURES.some(n => n.id === m.nature), m.id);
});
essai('temporaire ou permanent indépendant du modèle : aucun modèle réservé à un type ni étiqueté « permanent »', () => {
  for (const m of M.MODELES) {
    assert.equal(m.types, undefined, `${m.id} : liste de types réservés`);
    assert.ok(!/permanent/i.test(`${m.libelle} ${m.description}`), `${m.id} : ${m.description}`);
  }
  for (const n of M.NATURES) assert.ok(!/permanent|temporaire/i.test(n.description), n.id);
  // valeur proposée par défaut : temporaire pour les travaux et la manifestation, permanent ailleurs
  const temp = M.MODELES.filter(m => M.typeParDefaut(m) === 'temporaire').map(m => m.id).sort();
  assert.deepEqual(temp, ['manif', 'trav-alternee', 'trav-barree', 'trav-stationnement']);
  assert.equal(M.nouvelleSaisie('vitesse').type, 'permanent');
  assert.equal(M.nouvelleSaisie('manif').type, 'temporaire');
});
// Les 13 modèles, chacun dans les deux types
const ACTES = Object.fromEntries(M.MODELES.map(m => [m.id, construire(saisie(m.id))]));
const ACTES_2 = M.MODELES.flatMap(m => M.TYPES.map(t => [`${m.id} (${t})`, construire(saisie(m.id, 'rue paul arene', { type: t }))]));
essai('chaque modèle, en permanent et en temporaire, produit un acte complet (intitulé, visas, considérants, articles, recours, exécution)', () => {
  assert.equal(ACTES_2.length, 26);
  for (const [id, a] of ACTES_2) {
    assert.ok(a.intitule && a.intitule.length <= 255, id);
    assert.match(a.intitule, new RegExp(`^Arrêté ${a.type} portant`), `${id} : intitulé`);
    assert.ok(a.visas.length >= 3 && a.visas.every(v => v.startsWith('Vu ')), `${id} : visas`);
    assert.ok(a.considerants.length >= 1 && a.considerants.every(c => c.startsWith('Considérant')), `${id} : considérants`);
    assert.deepEqual(a.articles.map(x => x.numero), a.articles.map((_, i) => i + 1), `${id} : numérotation`);
    const t = a.articles.map(x => x.texte).join(' ');
    assert.match(t, /tribunal administratif de Nîmes/, `${id} : recours`);
    assert.match(a.articles.at(-1).texte, /chargés.*de l'exécution/, `${id} : exécution`);
    assert.ok(a.mesures.length >= 1, `${id} : mesures`);
  }
});
essai('aucun « undefined », « NaN », « null » ni accolade oubliée dans les textes des actes (deux types)', () => {
  for (const [id, a] of ACTES_2) for (const t of M.textesDeLActe(a)) assert.ok(!/undefined|NaN|\bnull\b|\$\{|…\s*$|, ,|\s,/.test(t), `${id} : ${t}`);
});
essai('aucun nom de personne ni mot proscrit dans les actes produits (deux types)', () => {
  for (const [id, a] of ACTES_2) for (const t of M.textesDeLActe(a)) {
    assert.ok(!P.contientPersonne(t), `${id} : ${t}`);
    assert.equal(proscrit(t), undefined, `${id} : ${t}`);
  }
});
essai('temporaire : la période figure dans l’article 1er et dans un considérant, pour chaque modèle', () => {
  for (const m of M.MODELES) {
    const a = construire(saisie(m.id, 'rue paul arene', { type: 'temporaire' }));
    assert.match(a.articles[0].texte, /21 décembre 2026/, `${m.id} : article`);
    assert.ok(a.considerants.some(c => /21 décembre 2026/.test(c)), `${m.id} : considérant`);
    const p = construire(saisie(m.id, 'rue paul arene', { type: 'permanent' }));
    assert.ok(!M.textesDeLActe(p).some(t => /décembre 2026 à 8 h/.test(t)), `${m.id} : période dans un permanent`);
  }
});
essai('article de durée : « à compter du … jusqu’au … », « pendant la durée de … » ; permanent : prise d’effet', () => {
  const duree = a => a.articles.find(x => /s'appliquent|prend effet/.test(x.texte))?.texte || '';
  const t = duree(ACTES['trav-alternee']);
  assert.match(t, /^Les dispositions du présent arrêté s'appliquent à compter du lundi 21 décembre 2026 à 8 h jusqu'au mercredi 23 décembre 2026 à 18 h, pendant la durée des travaux de réfection de la chaussée\./);
  assert.match(t, /la réglementation antérieure s'applique de nouveau/);
  assert.match(duree(construire(saisie('manif'))), /pendant la durée de la manifestation « fête de quartier »/);
  const v = construire(saisie('circ-sens-unique', 'rue paul arene', { type: 'temporaire', periode: { motif: 'la fête votive' } }));
  assert.match(duree(v), /pendant la durée de la fête votive\./);
  assert.match(v.considerants[0], /^Considérant que, pendant la durée de la fête votive, du lundi 21 décembre 2026/);
  assert.match(duree(construire(saisie('vitesse', 'rue paul arene', { type: 'temporaire', periode: { motif: 'le marché de Noël' } }))), /pendant la durée du marché de Noël/);
  assert.match(duree(ACTES.vitesse), /^Le présent arrêté prend effet dès sa publication/);
});
essai('jours précis : « les 19 et 26 décembre 2026 », la fin est le dernier jour, plages horaires reprises', () => {
  const s = saisie('circ-sens-unique', 'rue paul arene', { type: 'temporaire', periode: { mode: 'jours', dates: ['2026-12-26', '2026-12-19', '2026-12-26'], plages: [{ de: '08:00', a: '18:00' }] } });
  const a = construire(s);
  assert.equal(a.debut, '2026-12-19'); assert.equal(a.fin, '2026-12-26');
  assert.deepEqual(a.jours_precis, ['2026-12-19', '2026-12-26']);
  assert.equal(a.periode_texte, 'les 19 et 26 décembre 2026, de 8 h à 18 h');
  assert.match(a.articles[0].texte, /en sens unique sur la rue Paul Arene, les 19 et 26 décembre 2026, de 8 h à 18 h, dans le sens/);
  assert.ok(a.articles.some(x => /^Les dispositions du présent arrêté s'appliquent les 19 et 26 décembre 2026, de 8 h à 18 h\./.test(x.texte)));
  assert.equal(X.versReleve(a).fin, '2026-12-26');
  // sans plage : toute la journée ; un seul jour : avec le jour de la semaine ; changement de mois et 1er
  assert.equal(M.periodeTexte({ type: 'temporaire', periode: { mode: 'jours', dates: ['2026-12-19'] } }), 'le samedi 19 décembre 2026, toute la journée');
  assert.equal(M.listeDatesTexte(['2027-01-01', '2026-12-30', '2027-01-03']), 'le 30 décembre 2026 et les 1er et 3 janvier 2027');
});
essai('visas : signalisation temporaire (huitième partie) pour tout arrêté temporaire, pas pour un permanent ordinaire', () => {
  const huitieme = a => a.visas.some(v => /huitième partie/.test(v));
  assert.ok(huitieme(construire(saisie('vitesse', 'rue paul arene', { type: 'temporaire' }))));
  assert.ok(!huitieme(ACTES.vitesse));
  assert.ok(huitieme(ACTES['trav-alternee']));
});
essai('signataire : fonction seulement ; visa de délégation pour un adjoint, pas pour le maire', () => {
  for (const [k, sg] of Object.entries(M.SIGNATAIRES)) {
    const a = construire(saisie('vitesse', 'rue paul arene', { signataire: k }));
    assert.ok(!P.contientPersonne(`${sg.formule || ''} ${sg.fonction}`), k);
    assert.equal(a.visas.some(v => /délégation/i.test(v)), !!sg.delegation, k);
  }
});
essai('visa d’avis du gestionnaire de la route départementale quand une voie est départementale', () => {
  const s = saisie('vitesse', 'avenue jean moulin');
  assert.equal(s.voies[0].classement, 'Départementale');
  assert.ok(construire(s).visas.some(v => /départemental/i.test(v)));
  assert.ok(!ACTES.vitesse.visas.some(v => /conseil départemental/i.test(v)));
});
essai('vitesse 50 km/h : article, valeurs et intitulé', () => {
  const a = construire(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 } }));
  assert.equal(a.articles[0].texte, 'La vitesse des véhicules est limitée à 50 km/h sur la rue Paul Arene.');
  assert.deepEqual(a.valeurs.vitesse_kmh, [50]);
  assert.match(a.intitule, /50 km\/h — Rue Paul Arene/);
});
essai('portion « entre … et … » reprise dans l’article', () => {
  const s = saisie('vitesse');
  s.portee = 'portion'; s.portion = { de: 'Rue Hoche', a: 'Boulevard Jules Ferry' };
  assert.match(construire(s).articles[0].texte, /entre la rue Hoche et le boulevard Jules Ferry/);
});
essai('période temporaire continue : dates longues et heures', () => {
  const a = ACTES['trav-alternee'];
  assert.equal(a.type, 'temporaire');
  assert.match(a.periode_texte, /du lundi 21 décembre 2026 à 8 h au mercredi 23 décembre 2026 à 18 h/);
  assert.equal(a.debut, '2026-12-21'); assert.equal(a.fin, '2026-12-23');
});
essai('zone bleue : jours et plages saisis à l’étape « période » repris dans l’article', () => {
  const s = saisie('stat-duree');
  s.periode.jours = ['lundi', 'samedi']; s.periode.plages = [{ de: '09:00', a: '12:00' }, { de: '14:00', a: '19:00' }];
  const t = construire(s).articles[0].texte;
  assert.match(t, /les lundis et samedis/); assert.match(t, /de 9 h à 12 h et de 14 h à 19 h/);
  assert.equal((t.match(/de 9 h à 12 h/g) || []).length, 1, 'horaires écrits une fois');
});
essai('permanent avec jours et heures (marché hebdomadaire) : horaires dans l’article, une seule fois', () => {
  const a = construire(saisie('manif', 'rue paul arene', { type: 'permanent', periode: { jours: ['samedi'], plages: [{ de: '06:00', a: '14:00' }] } }));
  assert.match(a.articles[0].texte, /^À l'occasion de la manifestation « fête de quartier », les samedis, de 6 h à 14 h :/);
  assert.equal((a.articles[0].texte.match(/6 h/g) || []).length, 1);
  assert.match(a.considerants[0], /se tient sur la rue Paul Arene, les samedis/);
});
essai('abrogation : article dédié citant le n° et sa date', () => {
  const a = construire(saisie('vitesse', 'rue paul arene', { abroge: ['23.DST.309'] }));
  const art = a.articles.find(x => /abrog/.test(x.texte));
  assert.ok(art); assert.match(art.texte, /23\.DST\.309/);
});
essai('noms et dates : joliNom, article défini, mois ajoutés bornés à la fin du mois', () => {
  assert.equal(M.joliNom('R PAUL ARENE'), 'Rue Paul Arene');
  assert.equal(M.avecArticle('Avenue de Verdun'), 'l\'avenue de Verdun');
  assert.equal(M.avecArticle('Boulevard Pécout'), 'le boulevard Pécout');
  assert.equal(M.ajouterMois('2026-12-31', 2), '2027-02-28');
  assert.equal(M.ajouterMois('2027-12-31', 2), '2028-02-29');
  assert.equal(M.ajouterMois('2026-12-15', 2), '2027-02-15');
  assert.ok(!M.dateValide('2026-02-30'));
});
essai('changer de modèle garde les voies et le n°, remet les paramètres du nouveau modèle', () => {
  const s = saisie('vitesse');
  const t = M.changerModele(s, 'poids');
  assert.equal(t.modele, 'poids'); assert.equal(t.numero, s.numero); assert.deepEqual(t.voies, s.voies);
  assert.ok('tonnage' in t.parametres && !('vitesse' in t.parametres));
});
essai('changer de modèle : le type proposé suit le modèle, sauf si l’utilisateur a coché ou décoché lui-même', () => {
  const s = M.nouvelleSaisie('vitesse');
  assert.equal(M.changerModele(s, 'trav-alternee').type, 'temporaire');
  assert.equal(M.changerModele(M.changerModele(s, 'trav-alternee'), 'vitesse').type, 'permanent');
  const c = { ...M.nouvelleSaisie('vitesse'), type: 'temporaire', type_choisi: true };
  assert.equal(M.changerModele(c, 'circ-sens-unique').type, 'temporaire', 'sens unique temporaire gardé');
  const d = { ...M.nouvelleSaisie('manif'), type: 'permanent', type_choisi: true };
  assert.equal(M.changerModele(d, 'trav-stationnement').type, 'permanent', 'choix explicite gardé');
});

// ============================================================================================================
titre('3. Contrôles');
essai('sans modèle : un seul point bloquant, à l’étape 1', () => {
  const s = M.nouvelleSaisie(null, { numero: 'X' });
  const C = Ctl.controler(s, null, { releve: RELEVE, aujourdhui: JOUR });
  assert.equal(C.length, 1); assert.equal(C[0].niveau, 'bloquant'); assert.equal(C[0].etape, 1);
});
essai('saisie incomplète : voie, n°, motif des travaux et déviation manquants sont bloquants', () => {
  const s = saisie('trav-barree', 'rue paul arene', { numero: ' ', parametres: { motif_travaux: '' } });
  s.voies = []; s.deviation = [];
  const { C } = controler(s);
  for (const id of ['voies', 'numero', 'motif', 'deviation']) assert.equal(trouver(C, c => c.id === id)?.niveau, 'bloquant', id);
  assert.ok(!Ctl.telechargeable(C, true));
});
essai('temporaire : date de fin obligatoire (bloquant), pour chaque modèle', () => {
  for (const m of M.MODELES) {
    const { C } = controler(saisie(m.id, 'rue paul arene', { type: 'temporaire', periode: { fin: '' } }));
    assert.equal(trouver(C, c => c.id === 'fin')?.niveau, 'bloquant', m.id);
    assert.ok(!Ctl.telechargeable(C, true), m.id);
  }
  // le même arrêté en permanent n'a pas de fin à saisir
  assert.ok(!trouver(controler(saisie('vitesse', 'rue paul arene', { type: 'permanent' })).C, c => c.id === 'fin'));
});
essai('période : fin avant début, début passé, heures du même jour, début imminent, plus d’un an', () => {
  const cas = [
    [{ debut: '2026-12-22', fin: '2026-12-21' }, 'periode-ordre', 'bloquant'],
    [{ debut: '2026-12-10', fin: '2026-12-20' }, 'debut-passe', 'bloquant'],
    [{ debut: '2026-12-21', fin: '2026-12-21', heure_debut: '18:00', heure_fin: '08:00' }, 'periode-heures', 'bloquant'],
    [{ debut: '2026-12-16', fin: '2026-12-20' }, 'debut-proche', 'à vérifier'],
    [{ debut: '2026-12-21', fin: '2028-01-10' }, 'periode-longue', 'à vérifier'],
    [{ debut: '', fin: '2026-12-21' }, 'debut', 'bloquant'],
    [{ heure_fin: '25:00' }, 'heures', 'bloquant'],
  ];
  for (const [per, id, niveau] of cas) {
    const { C } = controler(saisie('trav-stationnement', 'rue paul arene', { periode: per }));
    assert.equal(trouver(C, c => c.id === id)?.niveau, niveau, `${id} ${JSON.stringify(per)}`);
  }
});
essai('jours précis : au moins un jour (bloquant), jour passé (bloquant), date de fin non demandée', () => {
  const j = dates => controler(saisie('circ-sens-unique', 'rue paul arene', { type: 'temporaire', periode: { mode: 'jours', dates, fin: '' } })).C;
  assert.equal(trouver(j([]), c => c.id === 'jours-precis')?.niveau, 'bloquant');
  assert.equal(trouver(j(['2026-12-10', '2026-12-26']), c => c.id === 'debut-passe')?.niveau, 'bloquant');
  const ok = j(['2026-12-19', '2026-12-26']);
  assert.ok(!trouver(ok, c => c.niveau === 'bloquant'), JSON.stringify(ok.filter(c => c.niveau === 'bloquant')));
});
essai('arrêté permanent avec prise d’effet à une date passée : bloquant', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { periode: { effet: 'date', date_effet: '2026-12-01' } }));
  assert.equal(trouver(C, c => c.id === 'effet-passe')?.niveau, 'bloquant');
});
essai('chantier en arrêté permanent, manifestation permanente sans jours ni heures : à vérifier', () => {
  assert.equal(trouver(controler(saisie('trav-alternee', 'rue paul arene', { type: 'permanent' })).C, c => c.id === 'chantier-permanent')?.niveau, 'à vérifier');
  assert.ok(!trouver(controler(saisie('trav-alternee')).C, c => c.id === 'chantier-permanent'));
  assert.equal(trouver(controler(saisie('manif', 'rue paul arene', { type: 'permanent' })).C, c => c.id === 'manif-permanente')?.niveau, 'à vérifier');
  assert.ok(!trouver(controler(saisie('manif', 'rue paul arene', { type: 'permanent', periode: { jours: ['samedi'] } })).C, c => c.id === 'manif-permanente'));
});
essai('plages horaires à l’envers et paramètres hors bornes : bloquants', () => {
  const s = saisie('poids', 'rue paul arene', { parametres: { tonnage: 60 } });
  s.periode.plages = [{ de: '12:00', a: '09:00' }];
  const { C } = controler(s);
  assert.ok(trouver(C, c => c.id === 'tonnage' && c.niveau === 'bloquant'));
  assert.ok(trouver(C, c => c.id === 'plage-0' && c.niveau === 'bloquant'));
  assert.ok(trouver(controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 45 } })).C, c => c.id === 'vitesse'));
});
essai('nom de personne ou d’entreprise dans un texte libre (« pendant la durée de … » compris) : bloquant', () => {
  for (const t of ['Les travaux sont confiés à l’entreprise Exemple.', 'À la demande de Mme Exemple.']) {
    const s = saisie('trav-alternee'); s.article_libre = t;
    assert.ok(trouver(controler(s).C, c => c.id.startsWith('personne-') && c.niveau === 'bloquant'), t);
  }
  const s = saisie('trav-alternee'); s.considerants.ajoutes = ['Considérant que le pétitionnaire doit accéder au chantier ;'];
  assert.ok(trouver(controler(s).C, c => c.id.startsWith('personne-')));
  const m = saisie('circ-sens-unique', 'rue paul arene', { type: 'temporaire', periode: { motif: 'la fête organisée par M. Exemple' } });
  assert.ok(trouver(controler(m).C, c => c.id === 'personne-pendant la durée de' && c.niveau === 'bloquant'));
});
essai('n° de maison dans le repère ou le texte libre : bloquant ; un repère sans numéro passe', () => {
  const s = saisie('stat-reserve'); s.emplacement.repere = 'devant le 12 rue Hoche';
  assert.ok(trouver(controler(s).C, c => c.id.startsWith('numero-maison-') && c.niveau === 'bloquant'));
  s.emplacement.repere = 'devant la médiathèque';
  assert.ok(!trouver(controler(s).C, c => c.id.startsWith('numero-maison-')));
  assert.ok(Ctl.contientNumeroDeMaison('au droit du n° 14'));
  assert.ok(!Ctl.contientNumeroDeMaison('limitée à 30 km/h'));
});
essai('n° déjà pris par un arrêté publié relevé : bloquant', () => {
  assert.ok(trouver(controler(saisie('vitesse', 'rue paul arene', { numero: '23.DST.309' })).C, c => c.id === 'numero-pris' && c.niveau === 'bloquant'));
});
essai('R3 : 50 km/h sur la rue Paul Arène, déjà limitée à 30 km/h par le n° 23.DST.309 ; action « abroger » proposée', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 } }));
  const r = avec(C, 'R3')[0];
  assert.ok(r, 'R3 attendu'); assert.equal(r.niveau, 'à vérifier');
  assert.match(r.message, /23\.DST\.309/); assert.match(r.message, /ce projet \(n° MAQ-2026-101\)/);
  assert.deepEqual(r.actions.map(x => x.numero), ['23.DST.309']);
  assert.ok(trouver(C, c => c.id === 'vivants-rue paul arene' && c.niveau === 'information'));
});
essai('R3 levé quand le projet abroge le n° 23.DST.309 ; R2 (information) le rappelle', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 }, abroge: ['23.DST.309'] }));
  assert.equal(avec(C, 'R3').length, 0);
  const r2 = avec(C, 'R2')[0];
  assert.ok(r2); assert.equal(r2.niveau, 'information'); assert.match(r2.message, /Ce projet abroge le n° 23\.DST\.309/);
  assert.ok(!trouver(C, c => c.id.startsWith('abroge-echu')), 'l’acte était en vigueur avant le projet');
  assert.ok(trouver(C, c => c.id === 'vivants-rue paul arene'), 'les actes en vigueur s’entendent avant le projet');
});
essai('période : 50 km/h TEMPORAIRE rue Paul Arène = dérogation au n° 23.DST.309 (information), ni R3 ni « abroger »', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { type: 'temporaire', parametres: { vitesse: 50 } }));
  assert.equal(avec(C, 'R3').length, 0);
  assert.ok(!C.some(c => (c.actions || []).length), 'aucune action « abroger » pour un temporaire');
  const d = trouver(C, c => c.id.startsWith('derogation-'));
  assert.ok(d); assert.equal(d.niveau, 'information');
  assert.match(d.message, /pendant la période \(du lundi 21 décembre 2026/); assert.match(d.message, /50 km\/h pendant la période, 30 km\/h par le n° 23\.DST\.309/);
  assert.match(d.message, /n’est pas abrogé : il s’applique de nouveau à la fin de la période/);
});
essai('période : 30 km/h TEMPORAIRE là où le n° 23.DST.309 l’impose déjà de façon permanente : à vérifier', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { type: 'temporaire', parametres: { vitesse: 30 } }));
  const d = trouver(C, c => c.id.startsWith('deja-'));
  assert.ok(d); assert.equal(d.niveau, 'à vérifier'); assert.match(d.message, /23\.DST\.309/);
  // l'alternat de chantier y limite aussi la vitesse à 30, mais apporte d'autres mesures : simple information
  const t = trouver(controler(saisie('trav-alternee', 'rue paul arene')).C, c => c.id.startsWith('deja-') && /23\.DST\.309/.test(c.message));
  assert.ok(t); assert.equal(t.niveau, 'information');
});
essai('période : retour au double sens TEMPORAIRE rue de l’Escargot = dérogation au sens unique du n° 23.DST.666', () => {
  const { C } = controler(saisie('circ-double-sens', 'rue escargot', { type: 'temporaire' }));
  assert.equal(avec(C, 'R4').length, 0);
  const d = trouver(C, c => c.id.startsWith('derogation-'));
  assert.ok(d); assert.match(d.message, /double sens pendant la période, sens unique par le n° 23\.DST\.666/);
});
essai('temporaire qui abroge un arrêté : à vérifier (l’abrogation demeure après la période)', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { type: 'temporaire', parametres: { vitesse: 50 }, abroge: ['23.DST.309'] }));
  assert.equal(trouver(C, c => c.id === 'temporaire-abroge')?.niveau, 'à vérifier');
});
essai('R6 : même limitation (30 km/h) que le n° 23.DST.309 — doublon possible', () => {
  const r = avec(controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 30 } })).C, 'R6')[0];
  assert.ok(r); assert.match(r.message, /23\.DST\.309/);
});
essai('R6 : interdiction de stationner sur la traverse de la Médiathèque (n° 26.DST.690)', () => {
  const r = avec(controler(saisie('stat-interdit', 'traverse mediatheque')).C, 'R6')[0];
  assert.ok(r); assert.match(r.message, /26\.DST\.690/);
});
essai('R4 : retour au double sens sur la rue de l’Escargot, en sens unique par le n° 23.DST.666', () => {
  const r = avec(controler(saisie('circ-double-sens', 'rue escargot')).C, 'R4')[0];
  assert.ok(r); assert.equal(r.niveau, 'à vérifier'); assert.match(r.message, /23\.DST\.666/);
});
essai('R4 par l’alias du relevé : « traverse Fernand Pelloutier » de la BD TOPO = « tra fernand pelloutier » du relevé', () => {
  const s = saisie('circ-double-sens', 'traverse fernand pelloutier');
  assert.deepEqual(s.voies[0].cles_releve, ['tra fernand pelloutier']);
  const r = avec(controler(s).C, 'R4')[0];
  assert.ok(r); assert.match(r.message, /25\.DST\.091/);
});
const recoupe = (C, numero) => C.find(c => c.regle === 'Recoupement' && c.recoupement?.numero === numero);
essai('recoupement (R9 fondue) : alternat sur l’avenue Pierre Augier pendant le chantier du n° 26.DST.1008 (08/12 → 22/12/2026)', () => {
  const { C } = controler(saisie('trav-alternee', 'avenue pierre augier'));
  const r = recoupe(C, '26.DST.1008');
  assert.ok(r, 'recoupement attendu'); assert.equal(r.niveau, 'à vérifier'); assert.equal(r.etape, 2);
  assert.match(r.message, /^Le n° 26\.DST\.1008 \(temporaire, du 08\/12\/2026 au 22\/12\/2026 ; .*\) recoupe ce projet : /);
  assert.match(r.message, /même voie \(Avenue Pierre Augier\) ; période commune \(ce projet : du 21\/12\/2026 au 23\/12\/2026\)/);
  assert.match(r.message, /Même mesure \(circulation alternée.*\) : chevauchement relevé aussi par la règle R9\./);
  assert.deepEqual(r.regles, ['R9']);
  assert.equal(avec(C, 'R9').length, 0, 'R9 n’est pas affichée une seconde fois');
  assert.deepEqual(r.actions, [{ type: 'voir', id: 'docman-3685', numero: '26.DST.1008', libelle: 'Voir le n° 26.DST.1008 sur la carte' }]);
  assert.deepEqual([r.recoupement.debut, r.recoupement.fin], ['2026-12-08', '2026-12-22']);
  // Après la fin du chantier relevé, plus de recoupement
  const t = saisie('trav-alternee', 'avenue pierre augier', { periode: { debut: '2027-01-11', fin: '2027-01-12' } });
  assert.ok(!controler(t).C.some(c => c.regle === 'Recoupement' || c.regle === 'R9'));
});
essai('recoupement et jours précis (chemin de la Beaume, n° 26.DST.1058 le 24/12) : jour par jour, pas d’après les bornes', () => {
  const j = dates => controler(saisie('trav-stationnement', 'chemin beaume', { periode: { mode: 'jours', dates } })).C;
  const touche = j(['2026-12-24', '2026-12-31']);
  const r = recoupe(touche, '26.DST.1058');
  assert.ok(r, 'recoupement attendu : le 24/12 est commun'); assert.match(r.message, /jours choisis en commun : 24\/12\/2026\)/);
  assert.deepEqual(r.recoupement.jours, ['2026-12-24']);
  const entre = j(['2026-12-23', '2026-12-26']);
  assert.ok(!recoupe(entre, '26.DST.1058') && !avec(entre, 'R9').length, 'le 24/12 tombe entre les deux jours choisis');
  assert.equal(trouver(entre, c => c.id.startsWith('entre-jours-'))?.niveau, 'information');
  // en période continue du 23 au 26, le recoupement est bien signalé
  assert.ok(recoupe(controler(saisie('trav-stationnement', 'chemin beaume', { periode: { debut: '2026-12-23', fin: '2026-12-26' } })).C, '26.DST.1058'));
});
essai('recoupement quelle que soit la nature : sens unique temporaire rue Giraud pendant le chantier du n° 26.DST.967 (aucune mesure commune, R9 muette)', () => {
  const { C } = controler(saisie('circ-sens-unique', 'rue giraud', { type: 'temporaire' }));
  const r = recoupe(C, '26.DST.967');
  assert.ok(r); assert.equal(r.niveau, 'à vérifier'); assert.deepEqual(r.regles, []);
  assert.ok(!/R9/.test(r.message) && !/Même mesure/.test(r.message));
  // autres temporaires relevés sur la rue Giraud jusqu'au 30/06/2027 (nature non lue) : recoupent aussi
  for (const n of ['26.DST.932', '26.DST.934', '26.DST.1001']) assert.ok(recoupe(C, n), n);
  assert.ok(!C.some(c => c.niveau === 'bloquant' && c.regle === 'Recoupement'), 'jamais bloquant');
});
essai('recoupement avec un acte de plus de 5 voies (n° 26.DST.1041, publié deux fois) : une seule alerte, les deux publications', () => {
  const { C } = controler(saisie('stat-interdit', 'rue danton', { type: 'temporaire' }));
  const l = C.filter(c => c.regle === 'Recoupement' && c.recoupement.numero === '26.DST.1041');
  assert.equal(l.length, 1);
  assert.deepEqual([...l[0].ids].sort(), ['docman-3671', 'docman-3681']);
  assert.match(l[0].message, /Le n° 26\.DST\.1041 vise 10 voies\./);
  assert.match(l[0].message, /vise un emplacement de la voie : les deux emplacements sont peut-être distincts/);
});
essai('recoupement d’un projet PERMANENT avec les temporaires en cours sur la voie (avenue de Verdun), selon la prise d’effet', () => {
  const { C } = controler(saisie('vitesse', 'avenue verdun'));
  const r = recoupe(C, '26.DST.1038');
  assert.ok(r); assert.match(r.message, /ce projet, permanent, prend effet le 15\/12\/2026/);
  assert.ok(recoupe(C, 'doc-3630'));
  // prise d'effet le 05/01/2027 : le chantier n° 26.DST.1038 (fin le 21/12) est fini, pas l'autre (fin en 2029)
  const tard = controler(saisie('vitesse', 'avenue verdun', { periode: { effet: 'date', date_effet: '2027-01-05' } })).C;
  assert.ok(!recoupe(tard, '26.DST.1038')); assert.ok(recoupe(tard, 'doc-3630'));
  // un arrêté permanent relevé sur la voie garde la logique de dérogation (pas de recoupement)
  assert.ok(!controler(saisie('vitesse', 'rue paul arene', { type: 'temporaire', parametres: { vitesse: 50 } })).C.some(c => c.regle === 'Recoupement' && /23\.DST\.309/.test(c.message)));
});
essai('recoupement par l’itinéraire de déviation : route barrée dont la déviation emprunte l’avenue Pierre Augier', () => {
  const s = saisie('trav-barree', 'rue paul arene');
  s.deviation = [voie('avenue pierre augier')];
  const r = recoupe(controler(s).C, '26.DST.1008');
  assert.ok(r); assert.match(r.message, /l’itinéraire de déviation emprunte Avenue Pierre Augier/);
  assert.match(r.message, /reste praticable/);
  assert.deepEqual(r.recoupement.lieux.map(l => l.type), ['deviation']);
});
essai('recoupement par proximité : emplacement à moins de 30 m de la rue Kléber (n° 26.DST.977 jusqu’au 28/12, 26.DST.1068 le 02/01), rien à 200 m', () => {
  const periode = { debut: '2026-12-28', fin: '2027-01-03' };
  const pres = saisie('stat-reserve', 'rue raspail', { type: 'temporaire', periode });
  pres.emplacement = { point: [5.50247, 43.68962], repere: '' };
  const C = controler(pres).C;
  for (const n of ['26.DST.1068', '26.DST.977']) {
    const r = recoupe(C, n);
    assert.ok(r, n); assert.equal(r.recoupement.lieux[0].type, 'emplacement');
    assert.ok(r.recoupement.lieux[0].distance <= Ctl.SEUIL_PROCHE_M); assert.match(r.message, /emplacement à environ \d+ m de Rue Kleber/);
  }
  const loin = saisie('stat-reserve', 'rue raspail', { type: 'temporaire', periode });
  loin.emplacement = { point: [5.50247, 43.6914], repere: '' };
  assert.ok(!recoupe(controler(loin).C, '26.DST.1068'));
  // distance : un point sur un segment est à 0 m ; 0,0009° de latitude ≈ 100 m
  assert.equal(Math.round(Ctl.distanceAuxLignes([5.5, 43.69], [[[5.49, 43.69], [5.51, 43.69]]])), 0);
  assert.equal(Math.round(Ctl.distanceAuxLignes([5.5, 43.6909], [[[5.49, 43.69], [5.51, 43.69]]])), 100);
});
essai('recoupement : une voie tracée à la main qui suit la rue Kléber recoupe les arrêtés de cette rue', () => {
  const s = saisie('stat-interdit', 'rue raspail', { type: 'temporaire' });
  const kl = IDX.voies['rue kleber'].troncons.map(id => IDX.troncons[id].c);
  s.voies = [{ cle: 'chemin du test', nom: 'chemin du test', troncons: null, trace: { type: 'LineString', coordinates: kl[0].map(p => [p[0], p[1] + 0.0001]) }, origine: 'tracé', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'mixte' }];
  const r = recoupe(controler(s).C, '26.DST.977');
  assert.ok(r); assert.equal(r.recoupement.lieux[0].type, 'trace');
  assert.match(r.message, /voie tracée « chemin du test » le long de Rue Kleber/);
});
essai('recoupement levé quand le projet abroge l’arrêté temporaire relevé', () => {
  const { C } = controler(saisie('trav-alternee', 'avenue pierre augier', { abroge: ['26.DST.1008'] }));
  assert.ok(!recoupe(C, '26.DST.1008'));
});
essai('arrêtés existants en attente ou non chargés : un point « à vérifier », la saisie est contrôlée, la cohérence non', () => {
  const s = saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 } }), a = construire(s);
  for (const [etat, id] of [['en cours', 'arretes-en-attente'], ['echec', 'arretes-non-charges']]) {
    const C = Ctl.controler(s, a, { releve: null, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE, etatReleve: etat });
    assert.equal(trouver(C, c => c.id === id)?.niveau, 'à vérifier', etat);
    assert.ok(!avec(C, 'R3').length && !C.some(c => c.regle === 'Recoupement'), `${etat} : pas de cohérence jugée`);
    assert.ok(trouver(C, c => c.id === 'panneaux'), `${etat} : les autres contrôles restent`);
    assert.ok(!Ctl.telechargeable(C, false) && Ctl.telechargeable(C, true), `${etat} : téléchargeable une fois lu`);
  }
  const prets = Ctl.controler(s, a, { releve: RELEVE, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' });
  assert.ok(!prets.some(c => /^arretes-/.test(c.id)) && avec(prets, 'R3').length);
});
essai('évaluation légère : contrôles complets sur les 170 arrêtés relevés en moins d’une seconde (information : durée médiane)', () => {
  const cas = [saisie('trav-alternee', 'avenue pierre augier'), saisie('vitesse', 'avenue verdun'), saisie('manif', 'rue giraud')];
  const t = [];
  for (let i = 0; i < 15; i++) for (const s of cas) { const a = construire(s); const t0 = performance.now(); Ctl.controler(s, a, { releve: RELEVE, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE }); t.push(performance.now() - t0); }
  t.sort((x, y) => x - y);
  console.log(`         (durée médiane d’une évaluation : ${t[Math.floor(t.length / 2)].toFixed(1)} ms, la plus longue ${t[t.length - 1].toFixed(1)} ms)`);
  assert.ok(t[Math.floor(t.length / 2)] < 1000);
});
essai('R11 : 70 km/h sur une voie en agglomération (BD TOPO)', () => {
  const r = avec(controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 70 } })).C, 'R11')[0];
  assert.ok(r); assert.equal(r.niveau, 'à vérifier');
});
essai('route départementale : compétence à vérifier (à vérifier)', () => {
  assert.ok(trouver(controler(saisie('vitesse', 'avenue jean moulin')).C, c => c.id === 'rd-avenue jean moulin' && c.niveau === 'à vérifier'));
});
essai('n° à abroger introuvable : à vérifier ; abroger un acte déjà échu : information', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { abroge: ['99.XYZ.1'] }));
  assert.equal(trouver(C, c => c.id === 'abroge-99.XYZ.1')?.niveau, 'à vérifier');
  // Un acte permanent déjà échu d'après le relevé, sur une voie de la BD TOPO
  const ev = RG.evaluer(RELEVE, { aujourdhui: JOUR }).arretes;
  const echu = ev.find(x => x.type === 'permanent' && x.etat !== RG.ETATS.VIVANT && x.etat !== RG.ETATS.INCONNU && x.voies?.some(v => IDX.voies[v.cle]));
  if (!echu) return 'sauté';
  const cle = echu.voies.find(v => IDX.voies[v.cle]).cle;
  const C2 = controler(saisie('stat-interdit', cle, { abroge: [echu.numero] })).C;
  assert.equal(trouver(C2, c => c.id === `abroge-echu-${echu.numero}`)?.niveau, 'information', `${echu.numero} (${echu.etat})`);
});
essai('téléchargeable : aucun bloquant, et les « à vérifier » cochés comme lus', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 } }));
  assert.ok(Ctl.compter(C)['à vérifier'] >= 1 && Ctl.compter(C).bloquant === 0);
  assert.ok(!Ctl.telechargeable(C, false)); assert.ok(Ctl.telechargeable(C, true));
});
essai('aucun message de contrôle n’emploie un mot proscrit (tous modèles, deux types, voies de démonstration)', () => {
  for (const m of M.MODELES) for (const t of M.TYPES) for (const cle of ['rue paul arene', 'rue escargot', 'avenue pierre augier', 'traverse mediatheque', 'avenue jean moulin'])
    for (const c of controler(saisie(m.id, cle, { type: t })).C) assert.equal(proscrit(c.message), undefined, `${m.id} / ${t} / ${cle} : ${c.message}`);
});

// ============================================================================================================
titre('4. Version modifiable (.docx)');
// Lecture indépendante d'un zip (répertoire central, en-têtes locaux), pour vérifier l'assembleur.
function lireZip(o) {
  const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const fin = o.length - 22;
  assert.equal(dv.getUint32(fin, true), 0x06054b50, 'fin du répertoire central');
  const n = dv.getUint16(fin + 10, true), taille = dv.getUint32(fin + 12, true), debut = dv.getUint32(fin + 16, true);
  assert.equal(dv.getUint16(fin + 8, true), n); assert.equal(debut + taille, fin, 'répertoire central contigu');
  const fichiers = [];
  let p = debut;
  for (let i = 0; i < n; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50, `entrée centrale ${i}`);
    const e = { drapeaux: dv.getUint16(p + 8, true), methode: dv.getUint16(p + 10, true), crc: dv.getUint32(p + 16, true), taille: dv.getUint32(p + 20, true), brute: dv.getUint32(p + 24, true) };
    const ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    e.nom = new TextDecoder('utf-8', { fatal: true }).decode(o.subarray(p + 46, p + 46 + ln));
    assert.equal(dv.getUint32(off, true), 0x04034b50, `en-tête local de ${e.nom}`);
    assert.equal(dv.getUint32(off + 14, true), e.crc, `CRC local de ${e.nom}`);
    assert.equal(dv.getUint32(off + 18, true), e.taille); assert.equal(dv.getUint32(off + 22, true), e.brute);
    const lnl = dv.getUint16(off + 26, true), lxl = dv.getUint16(off + 28, true);
    assert.equal(new TextDecoder().decode(o.subarray(off + 30, off + 30 + lnl)), e.nom);
    e.donnees = o.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + e.taille);
    fichiers.push(e);
    p += 46 + ln + lx + lc;
  }
  assert.equal(p, fin);
  return fichiers;
}
// XML bien formé : balises équilibrées, une racine, aucun « < » ni « & » nu, aucun caractère interdit.
function xmlBienForme(x) {
  const s = x.replace(/^<\?xml[^?]*\?>\s*/, '');
  const pile = []; let racines = 0, m;
  const amp = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)|(<)/g;
  while ((m = re.exec(s))) {
    if (m[6]) throw new Error(`« < » nu à ${m.index}`);
    if (m[5] !== undefined) {
      if (amp.test(m[5])) throw new Error(`« & » nu : ${m[5].slice(0, 60)}`);
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(m[5])) throw new Error('caractère interdit');
      if (!pile.length && m[5].trim()) throw new Error('texte hors de la racine');
      continue;
    }
    if (amp.test(m[3])) throw new Error(`« & » nu dans un attribut de <${m[2]}>`);
    if (m[1]) { const o = pile.pop(); if (o !== m[2]) throw new Error(`</${m[2]}> ferme <${o}>`); continue; }
    if (!pile.length) racines++;
    if (!m[4]) pile.push(m[2]);
  }
  if (pile.length) throw new Error(`non fermées : ${pile.join(', ')}`);
  if (racines !== 1) throw new Error(`${racines} racines`);
}
const desechapper = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// Texte d'un word/document.xml : un paragraphe par ligne, sauts de ligne et tabulations gardés.
const texteDocument = xml => xml.split('</w:p>').map(p => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>|<w:tab\/>/g)]
  .map(m => (m[0] === '<w:br/>' ? '\n' : m[0] === '<w:tab/>' ? '\t' : desechapper(m[1]))).join('')).filter(l => l.length);
// Normalisation pour comparer : une ligne par morceau non vide (tabulations et sauts de ligne coupent).
// (textutil rend le saut de ligne <w:br/> par U+2028, « séparateur de ligne »)
const morceaux = lignes => lignes.flatMap(l => String(l).split(/[\t\n\u2028\u2029]/)).map(l => l.replace(/[\s ]+/g, ' ').trim()).filter(l => l && l !== '￼');
// Petite image PNG valide (2 × 2 pixels), fabriquée avec zlib de Node.
function petitPNG() {
  const tbl = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const t = Buffer.from(type); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const brut = Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0]);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), tbl('IHDR', ihdr), tbl('IDAT', zlib.deflateSync(brut)), tbl('IEND', Buffer.alloc(0))]));
}
const DATE_DOCX = new Date(2026, 11, 15, 10, 30, 0);
const DOCX_PLAN = { png: petitPNG(), largeur: 1280, hauteur: 800 };
const docx = (a, plan = null) => lireZip(D.docxDeLActe(a, { commune: COMMUNE, plan, date: DATE_DOCX }));
const partie = (z, nom) => new TextDecoder().decode(z.find(f => f.nom === nom).donnees);

essai('CRC32 : valeurs de référence et accord avec zlib de Node', () => {
  assert.equal(D.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  assert.equal(D.crc32(new Uint8Array(0)), 0);
  const o = new TextEncoder().encode('Arrêté « temporaire » & <voie>');
  assert.equal(D.crc32(o), zlib.crc32(o));
});
essai('zip stocké : en-têtes, répertoire central, méthode 0, noms UTF-8, CRC et tailles de chaque fichier', () => {
  const z = docx(ACTES.vitesse, DOCX_PLAN);
  assert.equal(z[0].nom, '[Content_Types].xml', 'types de contenu en premier');
  for (const f of z) {
    assert.equal(f.methode, 0, f.nom); assert.equal(f.taille, f.brute, f.nom);
    assert.equal(f.drapeaux & 0x0800, 0x0800, `${f.nom} : drapeau UTF-8`);
    assert.equal(f.crc, zlib.crc32(f.donnees), `${f.nom} : CRC`);
  }
  assert.deepEqual(z.map(f => f.nom).sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/media/plan.png', 'word/styles.xml'].sort());
  // nom de fichier non ASCII : drapeau UTF-8 et relecture exacte
  const y = lireZip(D.zipStocke([{ nom: 'annexe-arrêté.txt', donnees: 'é' }]));
  assert.equal(y[0].nom, 'annexe-arrêté.txt'); assert.equal(y[0].taille, 2);
});
essai('parties Office Open XML : types déclarés, relations vers des parties présentes, page A4', () => {
  for (const plan of [DOCX_PLAN, null]) {
    const z = docx(ACTES['trav-barree'], plan);
    const noms = new Set(z.map(f => f.nom));
    const types = partie(z, '[Content_Types].xml');
    assert.match(types, /PartName="\/word\/document\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml"/);
    for (const [rels, base] of [['_rels/.rels', ''], ['word/_rels/document.xml.rels', 'word/']])
      for (const m of partie(z, rels).matchAll(/Target="([^"]+)"/g)) assert.ok(noms.has(base + m[1]), `${rels} → ${m[1]}`);
    const doc = partie(z, 'word/document.xml');
    assert.match(doc, /<w:pgSz w:w="11906" w:h="16838"\/>/);
    assert.equal(/<w:drawing>/.test(doc), !!plan); assert.equal(/png/.test(types), !!plan);
    if (plan) assert.deepEqual([...z.find(f => f.nom === 'word/media/plan.png').donnees.subarray(0, 4)], [137, 80, 78, 71]);
  }
});
essai('XML bien formé dans chaque partie, pour les 13 modèles dans les deux types', () => {
  for (const [id, a] of ACTES_2) for (const f of docx(a, DOCX_PLAN).filter(x => x.nom.endsWith('.xml') || x.nom.endsWith('.rels'))) {
    try { xmlBienForme(new TextDecoder().decode(f.donnees)); } catch (e) { throw new Error(`${id} / ${f.nom} : ${e.message}`); }
  }
});
essai('échappement : guillemets, esperluettes, chevrons, apostrophes ; caractères interdits retirés', () => {
  assert.equal(D.xmlEsc('Rue "Pasteur" & <Hoche> l\'été'), 'Rue &quot;Pasteur&quot; &amp; &lt;Hoche&gt; l&apos;été');
  assert.equal(D.xmlEsc('a\u0001b\u000Bc\u001Fd\te\r\nf'), 'abcd e\nf');
  const s = saisie('vitesse'); s.article_libre = 'Rue "Pasteur" & <Hoche>, l\'été : <script>alert(1)</script> &amp; \u0007fin';
  s.considerants.ajoutes = ['Considérant que la voie « R&D » est étroite ;'];
  const a = construire(s), z = docx(a);
  const doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  assert.match(doc, /Rue &quot;Pasteur&quot; &amp; &lt;Hoche&gt;, l&apos;été : &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp;amp; fin/);
  assert.ok(!/<script>|<Hoche>|\u0007/.test(doc));
  assert.ok(texteDocument(doc).includes('Rue "Pasteur" & <Hoche>, l\'été : <script>alert(1)</script> &amp; fin'));
  assert.ok(texteDocument(doc).includes('Considérant que la voie « R&D » est étroite ;'));
  xmlBienForme(partie(docx({ ...a, intitule: 'Titre & « guillemets » <x>' }), 'docProps/core.xml'));
});
essai('texte du .docx = texte de l’acte imprimé (même contenu, même ordre), avec et sans plan', () => {
  for (const [id, a] of [['trav-alternee', ACTES['trav-alternee']], ['manif', ACTES.manif], ['stat-reserve', ACTES['stat-reserve']]]) for (const plan of [DOCX_PLAN, null]) {
    const attendu = morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }), { image: !!plan }));
    assert.deepEqual(morceaux(texteDocument(partie(docx(a, plan), 'word/document.xml'))), attendu, `${id} ${plan ? 'avec' : 'sans'} plan`);
  }
  const sans = texteDocument(partie(docx(ACTES.vitesse), 'word/document.xml')).join('\n');
  assert.match(sans, /Plan de situation joint au présent arrêté/);
});
essai('mentions de la publication électronique : prénom, nom, qualité et date de mise en ligne en champs à compléter', () => {
  const t = texteDocument(partie(docx(ACTES.vitesse), 'word/document.xml'));
  for (const c of ['Prénom :\t', 'Nom :\t', 'Qualité :\t', 'Mis en ligne sur le site internet de la commune le :\t']) assert.ok(t.includes(c), c);
  assert.ok(t.some(l => /R\. 2131-1/.test(l)));
  assert.ok(t[0].includes('sans valeur juridique'), 'avertissement en tête');
});
const fichierDocx = (a, plan) => { const d = mkdtempSync(path.join(os.tmpdir(), 'essai-docx-')); const f = path.join(d, 'arrete.docx'); writeFileSync(f, D.docxDeLActe(a, { commune: COMMUNE, plan, date: DATE_DOCX })); return { d, f }; };
const outil = nom => { try { execFileSync('/usr/bin/which', [nom], { stdio: 'pipe' }); return true; } catch { return false; } };
essai('`unzip -t` lit le .docx sans erreur (si unzip est installé)', () => {
  if (!outil('unzip')) return 'sauté';
  const { d, f } = fichierDocx(ACTES['trav-barree'], DOCX_PLAN);
  try { assert.match(execFileSync('unzip', ['-t', f], { encoding: 'utf8' }), /No errors detected/); } finally { rmSync(d, { recursive: true, force: true }); }
});
essai('`textutil` (macOS) ouvre le .docx et en tire le texte de l’acte', () => {
  if (process.platform !== 'darwin' || !outil('textutil')) return 'sauté';
  for (const [a, plan] of [[ACTES['circ-sens-unique'], DOCX_PLAN], [construire(saisie('manif', 'rue paul arene', { periode: { mode: 'jours', dates: ['2026-12-19', '2026-12-26'] } })), null]]) {
    const { d, f } = fichierDocx(a, plan);
    try {
      const txt = execFileSync('textutil', ['-convert', 'txt', '-stdout', f], { encoding: 'utf8' });
      assert.deepEqual(morceaux(txt.split('\n')), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }), { image: !!plan })));
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});
essai('nom de fichier sûr', () => {
  assert.equal(X.nomFichier('2026/12 n°4', 'arrete'), '2026_12_n_4-arrete.docx');
  assert.equal(X.nomFichier('', 'arrete', 'pdf'), 'projet-arrete.pdf');
});
essai('relevé : l’acte projeté au format du module des arrêtés passe la vérification de publication', () => {
  for (const [id, a] of ACTES_2) {
    const r = X.versReleve(a, { id: 'x', date_publication: JOUR });
    assert.deepEqual(P.verifierPublication(r), [], id);
    assert.equal(r.type, a.type); assert.ok(r.voies.length >= 1);
  }
});

// ============================================================================================================
titre('5. Brouillon');
essai('stockage abîmé ou d’une autre forme : brouillon ignoré, sans exception ; aller-retour exact', () => {
  assert.equal(B.lireBrouillon(fauxStockage({ [B.CLE_BROUILLON]: '{pas du json' })), null);
  assert.equal(B.lireBrouillon(fauxStockage({ [B.CLE_BROUILLON]: '{"version":0}' })), null);
  assert.equal(B.lireBrouillon(fauxStockage({ [B.CLE_BROUILLON]: '[1,2]' })), null);
  const st = fauxStockage(); const s = saisie('vitesse'); B.ecrireBrouillon(st, s);
  assert.deepEqual(B.lireBrouillon(st), JSON.parse(JSON.stringify(s)));
});
essai('brouillon de la version précédente (v1, sans case ni jours précis) : repris et complété', () => {
  const v1 = { version: 1, nature: 'travaux', modele: 'trav-alternee', type: 'temporaire', voies: [], portee: 'voie', portion: { de: '', a: '' },
    emplacement: { point: null, repere: '' }, deviation: [], periode: { effet: 'publication', date_effet: '', debut: '2026-12-21', heure_debut: '08:00', fin: '2026-12-23', heure_fin: '18:00', jours: [], plages: [] },
    parametres: { motif_travaux: 'réseaux', regulation: 'feux', vitesse: 30, stationnement: true }, visas: { retires: [], libres: [] }, considerants: { modifies: {}, retires: [], ajoutes: [] },
    article_libre: '', signataire: 'maire', numero: 'MAQ-2026-007', abroge: [], verifie: false };
  const s = B.lireBrouillon(fauxStockage({ [B.CLE_BROUILLON]: JSON.stringify(v1) }));
  assert.equal(s.version, 2); assert.equal(s.type, 'temporaire'); assert.equal(s.periode.mode, 'continu'); assert.deepEqual(s.periode.dates, []);
  assert.equal(s.type_choisi, false); assert.equal(s.periode.fin, '2026-12-23');
  assert.equal(B.lireBrouillon(fauxStockage({ [B.CLE_BROUILLON]: JSON.stringify({ ...v1, type: 'autre' }) })).type, 'temporaire', 'type inconnu : celui du modèle');
});
essai('n° proposé : le premier libre, en évitant les n° relevés', () => {
  assert.equal(B.prochainNumero('2026', new Set(['MAQ-2026-001', 'maq 2026 002'])), 'MAQ-2026-003');
  assert.equal(B.prochainNumero('2026'), 'MAQ-2026-001');
});

// ============================================================================================================
titre('6. Plan et acte');
essai('plan SVG : voie, déviation, emplacement et repères A/B sans valeur manquante', () => {
  const sel = G.lignesDeVoie(voie('rue paul arene'), IDX, RELEVE);
  const ab = G.extremites(sel);
  const svg = G.planSVG({ selection: sel, deviation: G.lignesDeVoie(voie('impasse paul arene'), IDX, RELEVE), point: [5.505, 43.694], A: ab?.A, B: ab?.B, contexte: IDX, legende: '© IGN — BD TOPO' });
  assert.ok(svg.startsWith('<svg') && !/NaN|undefined|Infinity/.test(svg));
  assert.ok(G.planSVG({}).startsWith('<svg') || G.planSVG({}) === '');
});
essai('tronçons choisis : voies croisées aux deux bouts proposées pour la portion', () => {
  // Un tronçon pris seul au milieu de l'avenue Pierre Augier : une voie croisée à chaque bout
  const x = IDX.voies['avenue pierre augier'].troncons.map(id => G.voiesCroisees([id], IDX)).find(r => r?.de && r?.a);
  assert.ok(x, 'aucun tronçon encadré par deux voies croisées');
  assert.notEqual(M.joliNom(x.de), 'Avenue Pierre Augier');
  assert.equal(G.voiesCroisees(['inconnu'], IDX), null);
});
essai('acte HTML : filigrane, bandeau, champs prénom / nom / qualité et date de mise en ligne, texte échappé', () => {
  const s = saisie('vitesse'); s.article_libre = '<script>alert(1)</script> & <b>gras</b>';
  const h = A.rendreActe(construire(s), { commune: COMMUNE });
  assert.match(h, /SANS VALEUR JURIDIQUE/); assert.match(h, /&lt;script&gt;/);
  assert.ok(!/<script>|<b>gras/.test(h));
  for (const c of ['Prénom', 'Nom', 'Qualité', 'Mis en ligne sur le site internet de la commune le']) assert.match(h, new RegExp(`<span>${c} :</span><span class="pointilles"`), c);
  assert.match(h, /La maquette n’en saisit aucun/);
  assert.ok(!/registre simulé/.test(h));
});

// ============================================================================================================
titre('7. Projet en JSON (enregistrer, reprendre)');
const DATE_PROJET = new Date(Date.UTC(2026, 11, 15, 15, 30, 0));
const REFS = { commune: COMMUNE, idx: IDX, releve: RELEVE };
const enJSON = (s, etape = 3) => PJ.projetVersJSON(s, { etape, commune: COMMUNE, date: DATE_PROJET });
const clone = x => JSON.parse(JSON.stringify(x));
// Les trois formes de période pour chaque modèle
function saisiesDuModele(id) {
  const perm = saisie(id, 'rue paul arene', { type: 'permanent' });
  const cont = saisie(id, 'rue paul arene', { type: 'temporaire' });
  cont.periode.motif = 'la fête votive';
  const jours = saisie(id, 'rue paul arene', { type: 'temporaire', periode: { mode: 'jours', dates: ['2026-12-19', '2026-12-26'], plages: [{ de: '08:00', a: '18:00' }] } });
  return [['permanent', perm], ['temporaire continu', cont], ['jours précis', jours]];
}
essai('aller-retour enregistrer → reprendre identique pour les 13 modèles (permanent, temporaire continu, jours précis), étape gardée', () => {
  let n = 0;
  for (const m of M.MODELES) for (const [forme, s] of saisiesDuModele(m.id)) {
    const etape = 1 + (n++ % 6);
    const r = PJ.lireProjet(enJSON(s, etape), REFS);
    assert.ok(r.ok, `${m.id} / ${forme} : ${r.message} ${(r.erreurs || []).join(' | ')}`);
    assert.deepEqual(r.saisie, clone(s), `${m.id} / ${forme}`);
    assert.equal(r.etape, etape);
    assert.equal(r.enregistre_le, '2026-12-15T15:30:00.000Z');
    // le même acte, mot pour mot
    assert.deepEqual(construire(r.saisie), construire(s), `${m.id} / ${forme} : acte`);
    // sans les référentiels (voies ou arrêtés non chargés) : la forme seule est vérifiée, même résultat
    assert.deepEqual(PJ.lireProjet(enJSON(s, etape), { commune: COMMUNE }).saisie, clone(s), `${m.id} / ${forme} : sans référentiels`);
  }
  assert.equal(n, 39);
});
essai('aller-retour d’un projet chargé : portion, emplacement, déviation, voie tracée, textes modifiés, abrogation, jours de la semaine', () => {
  const s = saisie('trav-barree', 'avenue pierre augier', { abroge: ['23.DST.309', 'n° libre 2020-7'] });
  const t = IDX.voies['avenue pierre augier'].troncons;
  s.voies = [voie('avenue pierre augier', t.slice(0, 2)), { cle: 'chemin du test', nom: 'chemin du test', troncons: null, trace: { type: 'LineString', coordinates: [[5.5, 43.69], [5.501, 43.6905], [5.502, 43.691]] }, origine: 'tracé', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'mixte' }];
  s.deviation = [voie('rue paul arene'), voie('impasse paul arene')];
  s.portee = 'portion'; s.portion = { de: 'Rue Hoche', a: 'devant l’école' };
  s.emplacement = { point: [5.505123, 43.694456], repere: 'à l’angle de la place' };
  s.periode.jours = ['lundi', 'mardi']; s.periode.plages = [{ de: '07:30', a: '12:00' }, { de: '13:30', a: '' }];
  s.visas.retires = ['signalisation']; s.visas.libres = ['Vu la délibération du conseil municipal ;', ''];
  s.considerants.retires = [1]; s.considerants.modifies = { 0: 'Considérant que « R&D » <b>gras</b> ;\nsur deux lignes' }; s.considerants.ajoutes = ['Considérant que la voie est étroite ;'];
  s.article_libre = 'Article\tlibre ; guillemets "doubles" et \'simples\'.';
  s.signataire = 'adjoint-voirie'; s.type_choisi = true; s.verifie = true;
  const r = PJ.lireProjet(enJSON(s, 5), REFS);
  assert.ok(r.ok, (r.erreurs || []).join(' | '));
  assert.deepEqual(r.saisie, { ...clone(s), verifie: false }, 'identique, case « pris connaissance » à recocher');
  assert.equal(r.etape, 5);
});
essai('fiche d’une voie : la même pour la page et la reprise ; un classement retouché dans le fichier est refait d’après la BD TOPO', () => {
  for (const k of ['rue paul arene', 'avenue jean moulin', 'traverse fernand pelloutier', 'rue escargot']) assert.deepEqual(PJ.ficheVoie(k, null, IDX, RELEVE), voie(k), k);
  const ban = Object.entries(RELEVE.voies).find(([k, v]) => v.geom?.type === 'Point' && !IDX.voies[k]);
  assert.equal(PJ.ficheVoie(ban[0], null, IDX, RELEVE).origine, 'relevé (point BAN)');
  assert.equal(PJ.ficheVoie('voie inconnue', null, IDX, RELEVE), null);
  const s = saisie('vitesse');
  const doc = JSON.parse(enJSON(s));
  Object.assign(doc.saisie.voies[0], { classement: 'Départementale', urbain: 0, nom: 'Nom retouché', sens_bdtopo: 'unique', cles_releve: ['autre clé'] });
  const r = PJ.lireProjet(JSON.stringify(doc), REFS);
  assert.ok(r.ok); assert.deepEqual(r.saisie.voies[0], voie('rue paul arene'));
});
essai('textes repris tels quels mais toujours échappés à l’affichage (acte HTML, .docx)', () => {
  const s = saisie('vitesse');
  const piege = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  s.article_libre = piege; s.considerants.ajoutes = [piege]; s.visas.libres = [piege]; s.numero = '<b>MAQ</b>';
  const r = PJ.lireProjet(enJSON(s), REFS);
  assert.ok(r.ok); assert.equal(r.saisie.article_libre, piege);
  const h = A.rendreActe(construire(r.saisie), { commune: COMMUNE });
  assert.ok(!/<img|<script|<b>MAQ/.test(h)); assert.match(h, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  xmlBienForme(partie(docx(construire(r.saisie)), 'word/document.xml'));
  // caractères de contrôle retirés (tabulation et saut de ligne gardés)
  const t = JSON.parse(enJSON(s)); t.saisie.article_libre = 'a\u0001b\u0007c\td\ne';
  assert.equal(PJ.lireProjet(JSON.stringify(t), REFS).saisie.article_libre, 'abc\td\ne');
});
// Fichiers abîmés, d'une autre version, ou trafiqués : refus, message clair, jamais d'exception.
const base = () => JSON.parse(enJSON(saisie('trav-alternee', 'avenue pierre augier')));
const avecDoc = f => { const d = base(); f(d); return JSON.stringify(d); };
const MALFORMES = [
  ['contenu vide', '', /JSON abîmé ou tronqué/],
  ['JSON abîmé', '{"format": "infrabox-projet-arrete", "version": 1, ', /JSON abîmé ou tronqué/],
  ['JSON tronqué en plein texte', enJSON(saisie('vitesse')).slice(0, 300), /JSON abîmé ou tronqué/],
  ['tableau', '[1, 2]', /objet JSON attendu/],
  ['nombre seul', '42', /objet JSON attendu/],
  ['autre format', JSON.stringify({ format: 'infrabox-arretes/1', arretes: [] }), /format attendu : infrabox-projet-arrete/],
  ['version plus récente', avecDoc(d => { d.version = 2; }), /version plus récente.*format n° 2.*format n° 1/],
  ['version en texte', avecDoc(d => { d.version = '1'; }), /version du format illisible/],
  ['autre commune', avecDoc(d => { d.commune = { insee: '13001', nom: 'Marseille' }; }), /autre commune \(Marseille, 13001\)/],
  ['champ inconnu en tête', avecDoc(d => { d.script = 'alert(1)'; }), /Fichier refusé/, /champ inconnu « script »/],
  ['champ manquant', avecDoc(d => { delete d.saisie.periode; }), /Fichier refusé/, /champ manquant « periode »/],
  ['__proto__ dans la saisie', enJSON(saisie('vitesse')).replace('"version": 2,', '"version": 2, "__proto__": { "pollue": true },'), /Fichier refusé/, /champ inconnu « __proto__ »/],
  ['__proto__ dans les paramètres', enJSON(saisie('vitesse')).replace('"vitesse": 30', '"vitesse": 30, "__proto__": { "pollue": true }'), /Fichier refusé/, /paramètre inconnu « __proto__ »/],
  ['constructor dans les considérants modifiés', avecDoc(d => { d.saisie.considerants.modifies = JSON.parse('{"constructor": "x"}'); }), /Fichier refusé/, /rang « constructor » inattendu/],
  ['texte trop long', avecDoc(d => { d.saisie.article_libre = 'x'.repeat(PJ.LIMITES.article_libre + 1); }), /Fichier refusé/, /6001 caractères \(6000 au plus\)/],
  ['trop de voies', avecDoc(d => { d.saisie.voies = Array(61).fill(d.saisie.voies[0]); }), /Fichier refusé/, /61 éléments \(60 au plus\)/],
  ['date à la française', avecDoc(d => { d.saisie.periode.debut = '21/12/2026'; }), /Fichier refusé/, /date AAAA-MM-JJ attendue/],
  ['heure mal formée', avecDoc(d => { d.saisie.periode.heure_fin = '18h'; }), /Fichier refusé/, /heure hh:mm attendue/],
  ['modèle inconnu', avecDoc(d => { d.saisie.modele = 'demolition'; }), /Fichier refusé/, /valeur inconnue « demolition »/],
  ['nature sans rapport avec le modèle', avecDoc(d => { d.saisie.nature = 'vitesse'; }), /Fichier refusé/, /ne correspond pas au modèle/],
  ['type inconnu', avecDoc(d => { d.saisie.type = 'provisoire'; }), /Fichier refusé/, /valeur inconnue « provisoire »/],
  ['étape hors bornes', avecDoc(d => { d.etape = 9; }), /Fichier refusé/, /étape de 1 à 6 attendue/],
  ['nombre infini', enJSON(saisie('poids')).replace('"tonnage": 3.5', '"tonnage": 1e999'), /Fichier refusé/, /nombre entre/],
  ['nombre en texte', avecDoc(d => { d.saisie.parametres.vitesse = '30'; }), /Fichier refusé/, /nombre entre/],
  ['voie inconnue de la BD TOPO', avecDoc(d => { d.saisie.voies[0].cle = 'rue imaginaire'; }), /Fichier refusé/, /voie « rue imaginaire » inconnue de la BD TOPO chargée/],
  ['tronçon d’une autre voie', avecDoc(d => { d.saisie.voies[0].troncons = [IDX.voies['rue paul arene'].troncons[0]]; }), /Fichier refusé/, /n’appartiennent pas à cette voie/],
  ['emplacement hors de la commune', avecDoc(d => { d.saisie.emplacement.point = [2.3522, 48.8566]; }), /Fichier refusé/, /point hors de la commune/],
  ['coordonnées en texte', avecDoc(d => { d.saisie.emplacement.point = ['5.5', '43.69']; }), /Fichier refusé/, /point \[longitude, latitude\] attendu/],
  ['tracé sans voie tracée', avecDoc(d => { d.saisie.voies[0].trace = { type: 'LineString', coordinates: [[5.5, 43.69], [5.51, 43.69]] }; }), /Fichier refusé/, /seule une voie tracée à la main a un tracé/],
  ['saisie absente', avecDoc(d => { d.saisie = null; }), /Fichier refusé/, /objet attendu/],
  ['saisie d’une autre version', avecDoc(d => { d.saisie.version = 1; }), /Fichier refusé/, /version de saisie 1 \(attendue : 2\)/],
];
essai(`${MALFORMES.length} fichiers abîmés, d’une autre version ou trafiqués : refusés avec un message clair, sans exception`, () => {
  for (const [nom, texte, motif, raison] of MALFORMES) {
    let r;
    assert.doesNotThrow(() => { r = PJ.lireProjet(texte, REFS); }, nom);
    assert.equal(r.ok, false, nom);
    assert.match(r.message, motif, `${nom} : ${r.message}`);
    if (raison) assert.ok(r.erreurs.some(e => raison.test(e)), `${nom} : ${r.erreurs.join(' | ')}`);
    assert.ok(r.erreurs.length <= 8, `${nom} : raisons bornées`);
    assert.equal(proscrit(r.message + r.erreurs.join(' ')), undefined, nom);
  }
  assert.equal(({}).pollue, undefined, 'aucune pollution du prototype');
  assert.equal(Object.prototype.pollue, undefined);
});
essai('fichier trop gros refusé avant lecture ; marque d’ordre des octets (BOM) tolérée ; entrée non textuelle refusée', () => {
  assert.match(PJ.lireProjet(' '.repeat(PJ.TAILLE_MAX + 1), REFS).message, /trop gros/);
  assert.ok(PJ.lireProjet('﻿' + enJSON(saisie('vitesse')), REFS).ok);
  assert.equal(PJ.lireProjet(null, REFS).ok, false);
  assert.equal(PJ.lireProjet(new Uint8Array(3), REFS).ok, false);
  // saisie entièrement fausse : au plus 8 raisons, toutes nommées par leur chemin
  const r = PJ.lireProjet(JSON.stringify({ format: PJ.FORMAT_PROJET, version: 1, commune: { insee: '84089', nom: 'Pertuis' }, etape: 1, saisie: Object.fromEntries(Object.keys(M.nouvelleSaisie()).map(k => [k, 'x'])) }), REFS);
  assert.equal(r.ok, false); assert.ok(r.erreurs.length >= 3 && r.erreurs.length <= 8 && r.erreurs.every(e => /^saisie\./.test(e)), r.erreurs.join(' | '));
});
essai('fichier produit : format et version, avertissement « sans valeur juridique », commune, étape bornée', () => {
  const d = JSON.parse(enJSON(saisie('vitesse'), 12));
  assert.equal(d.format, 'infrabox-projet-arrete'); assert.equal(d.version, 1); assert.equal(d.etape, 6);
  assert.match(d.avertissement, /sans valeur juridique/); assert.deepEqual(d.commune, { insee: '84089', nom: 'Pertuis' });
  assert.deepEqual(Object.keys(d), ['format', 'version', 'avertissement', 'enregistre_le', 'commune', 'etape', 'saisie']);
  assert.equal(X.nomFichier('MAQ-2026-101', 'projet', 'json'), 'MAQ-2026-101-projet.json');
});
essai('bornes de lecture = bornes des champs de la page (maxlength), pour que tout projet enregistré se reprenne', () => {
  const h = PAGES[0][1];
  const max = id => Number(new RegExp(`id="${id}"[^>]*maxlength="(\\d+)"`).exec(h)?.[1]);
  for (const [id, k] of [['numero', 'numero'], ['trace-nom', 'nom_voie'], ['portion-de', 'nom_voie'], ['portion-a', 'nom_voie'], ['emplacement-repere', 'repere'], ['motif-periode', 'motif'], ['article-libre', 'article_libre'], ['abroge-libre', 'abroge_numero']])
    assert.equal(max(id), PJ.LIMITES[k], id);
  const app = CODE.find(([f]) => f === 'app.mjs')[1];
  for (const k of ['visa', 'considerant']) assert.match(app, new RegExp(`maxlength="\\$\\{P\\.LIMITES\\.${k}\\}"`), k);
  assert.match(app, /maxlength="\$\{P\.LIMITES\[k\] \|\| 200\}"/);
});
essai('page : « Enregistrer le projet » et « Reprendre un projet » hors des étapes (toujours visibles), JSON dans les téléchargements finaux', () => {
  const h = PAGES[0][1];
  const avantEtapes = h.slice(0, h.indexOf('<nav aria-label="Étapes'));
  for (const id of ['enregistrer-projet', 'reprendre-projet', 'fichier-projet']) assert.ok(avantEtapes.includes(`id="${id}"`), id);
  assert.match(h, /id="fichier-projet" accept="\.json,application\/json"/);
  const e6 = h.slice(h.indexOf('data-etape="6" aria-labelledby'));
  assert.ok(e6.indexOf('id="telecharger-projet"') > 0 && e6.indexOf('id="telecharger-projet"') < e6.indexOf('id="nouveau"'));
  assert.match(h, /id="etat-arretes"/);
});

// ============================================================================================================
titre('8. Déviations : portion d’une voie entre deux carrefours, itinéraire par sens (17/12/2026)');
// Le cas de l'utilisateur (Pertuis, 17/12/2026) : avenue de Verdun fermée, déviation par le boulevard du Général de
// Gaulle, le boulevard Roger Bernard, la rue Paul Arène et la rue Léon Arnoux (39 tronçons, dont seuls quelques-uns
// servent).
const ITI = ['boulevard general gaulle', 'boulevard roger bernard', 'rue paul arene', 'rue leon arnoux'];
const lignesCle = cle => IDX.voies[cle].troncons.map(id => IDX.troncons[id].c);
const noeudDe = (cle, nom) => G.carrefoursDeVoie(cle, IDX).find(c => c.noms.some(n => M.joliNom(n) === nom));
// Itinéraire proposé comme dans la page : chaque voie entre ses voisines, la voie fermée aux deux bouts.
function itinerairePropose(cles, ferme = 'avenue verdun') {
  return cles.map((cle, i) => {
    const av = i ? lignesCle(cles[i - 1]) : lignesCle(ferme), ap = i < cles.length - 1 ? lignesCle(cles[i + 1]) : lignesCle(ferme);
    const p = G.proposerPortion(cle, av, ap, IDX), v = voie(cle, p ? p.troncons : null);
    if (p) v.entre = { de: M.joliNom(IDX.voies[i ? cles[i - 1] : ferme].nom), a: M.joliNom(IDX.voies[i < cles.length - 1 ? cles[i + 1] : ferme].nom), auto: true };
    return v;
  });
}
const textesTous = a => M.textesDeLActe(a).join('\n');
function saisieVerdun({ deuxSens = false } = {}) {
  const s = saisie('trav-barree', 'avenue verdun');
  s.deviation = itinerairePropose(ITI);
  if (deuxSens) {
    s.deviation_sens = { deux_sens: true, de: 'Boulevard Ledru Rollin', a: 'Route de la Bastidonne' };
    s.deviation_retour = itinerairePropose(['rue leon arnoux', 'rue paul arene', 'boulevard roger bernard', 'boulevard general gaulle']);
  }
  return s;
}
essai('carrefours d’une voie : dans l’ordre de la voie, voies croisées nommées, bouts marqués, croisements répétés numérotés', () => {
  const cs = G.carrefoursDeVoie('rue leon arnoux', IDX);
  assert.ok(cs.length >= 10, `${cs.length} carrefours`);
  assert.ok(cs[0].bout && cs[cs.length - 1].bout, 'la liste va d’un bout à l’autre');
  const noms = cs.flatMap(c => c.noms.map(M.joliNom));
  for (const n of ['Rue Paul Arene', 'Avenue de Verdun', 'Rocade Simone Veil']) assert.ok(noms.includes(n), n);
  const rocade = cs.filter(c => c.noms.includes('Rocade Simone Veil'));
  assert.deepEqual(rocade.map(c => c.rang), [1, 2]);
  assert.ok(rocade.every(c => c.nombre === 2));
  assert.deepEqual(G.carrefoursDeVoie('voie inconnue', IDX), []);
});
essai('découpage entre deux carrefours : portion d’un seul tenant, bornée par les deux carrefours, plus courte que la voie', () => {
  const de = noeudDe('rue leon arnoux', 'Rue Paul Arene'), a = noeudDe('rue leon arnoux', 'Avenue de Verdun');
  const c = G.cheminDansVoie('rue leon arnoux', de.cle, a.cle, IDX);
  assert.ok(c.length > 0 && c.length < IDX.voies['rue leon arnoux'].troncons.length, `${c.length} tronçons`);
  assert.ok(c.every(id => IDX.voies['rue leon arnoux'].troncons.includes(id)));
  assert.equal(G.chainer(c.map(id => IDX.troncons[id].c)).length, 1, 'd’un seul tenant');
  assert.deepEqual(G.boutsDePortion('rue leon arnoux', c, IDX), { de: de.cle, a: a.cle }, 'orientation : du premier carrefour vers le second');
  // dans l'autre sens : les mêmes tronçons, bouts inversés
  const r = G.cheminDansVoie('rue leon arnoux', a.cle, de.cle, IDX);
  assert.deepEqual([...r].sort(), [...c].sort());
  assert.deepEqual(G.boutsDePortion('rue leon arnoux', r, IDX), { de: a.cle, a: de.cle });
  assert.deepEqual(G.cheminDansVoie('rue leon arnoux', de.cle, de.cle, IDX), []);
  assert.equal(G.cheminDansVoie('rue leon arnoux', de.cle, '0.00000,0.00000', IDX), null);
});
essai('voie coupée par des giratoires nommés à part (avenue de Verdun, « RPT D ESTE ») : portion d’un carrefour à l’autre à travers eux', () => {
  const de = noeudDe('avenue verdun', 'Rue de Provence'), a = noeudDe('avenue verdun', 'Rue des Festons');
  const c = G.cheminDansVoie('avenue verdun', de.cle, a.cle, IDX);
  assert.ok(c?.length > 5, 'chemin trouvé malgré les giratoires');
  assert.ok(c.every(id => IDX.voies['avenue verdun'].troncons.includes(id)), 'seuls les tronçons de la voie sont retenus');
  assert.deepEqual(G.boutsDePortion('avenue verdun', c, IDX), { de: de.cle, a: a.cle });
  assert.ok(!G.carrefoursDeVoie('avenue verdun', IDX).some(x => x.noms.includes('Avenue de Verdun')), 'les nœuds des giratoires seuls ne sont pas des carrefours de la voie');
});
essai('plus court chemin dans la voie : le plus court en mètres, pas le moins de tronçons ; deux morceaux non reliés : null', () => {
  // Réseau d'essai : de N1 à N3, un détour court en deux tronçons (N1-N2-N3) et un tronçon direct long (boucle)
  const c = { N1: [5.5, 43.7], N2: [5.501, 43.7], N3: [5.502, 43.7], N4: [5.6, 43.8], N5: [5.601, 43.8] };
  const idx = { voies: { essai: { nom: 'Rue d’essai', troncons: ['t1', 't2', 't3', 't4'] }, autre: { nom: 'Rue Voisine', troncons: ['t5'] } },
    troncons: { t1: { v: 'essai', c: [c.N1, c.N2] }, t2: { v: 'essai', c: [c.N2, c.N3] }, t3: { v: 'essai', c: [c.N1, [5.501, 43.71], c.N3] }, t4: { v: 'essai', c: [c.N4, c.N5] }, t5: { v: 'autre', c: [c.N2, [5.501, 43.69]] } } };
  const k = p => G.cleNoeud(p);
  assert.deepEqual(G.cheminDansVoie('essai', k(c.N1), k(c.N3), idx), ['t1', 't2']);
  assert.deepEqual(G.cheminDansVoie('essai', k(c.N3), k(c.N1), idx), ['t2', 't1']);
  assert.equal(G.cheminDansVoie('essai', k(c.N1), k(c.N4), idx), null, 'morceau séparé');
  assert.deepEqual(G.carrefoursDeVoie('essai', idx).find(x => x.cle === k(c.N2)).noms, ['Rue Voisine']);
  // proposition : de la voie voisine (N2) au bout N3, sans le détour long ni le morceau séparé
  assert.deepEqual(G.proposerPortion('essai', [idx.troncons.t5.c], [[c.N3, [5.503, 43.7]]], idx).troncons, ['t2']);
});
essai('proposition automatique : le cas de l’utilisateur (la rue Léon Arnoux entre la rue Paul Arène et l’avenue de Verdun)', () => {
  const l = itinerairePropose(ITI);
  const arnoux = l[3];
  assert.ok(arnoux.troncons && arnoux.troncons.length <= 6, `Léon Arnoux : ${arnoux.troncons?.length} tronçons sur 39`);
  const lg = ids => ids.reduce((s, id) => s + IDX.troncons[id].c.reduce((t, p, i, c) => (i ? t + Math.hypot((p[0] - c[i - 1][0]) * 0.723, p[1] - c[i - 1][1]) * 111320 : 0), 0), 0);
  assert.ok(lg(arnoux.troncons) < 400, `${Math.round(lg(arnoux.troncons))} m retenus`);
  assert.ok(lg(IDX.voies['rue leon arnoux'].troncons) > 1500, 'la voie entière est bien plus longue');
  assert.deepEqual(arnoux.entre, { de: 'Rue Paul Arene', a: 'Avenue de Verdun', auto: true });
  assert.equal(l[1].troncons, null, 'le boulevard Roger Bernard sert en entier : pas de portion');
  assert.ok(l[0].troncons.length < IDX.voies['boulevard general gaulle'].troncons.length);
  // une voie qui ne touche pas ses voisines : pas de proposition (voie entière)
  assert.equal(G.proposerPortion('rue leon arnoux', lignesCle('chemin fontvieille'), lignesCle('avenue verdun'), IDX), null);
});
essai('texte de l’article : même itinéraire (inchangé sans portion), portions « dans sa partie comprise entre … et … »', () => {
  const sans = saisie('trav-barree', 'avenue verdun'); sans.deviation = ITI.map(k => voie(k));
  assert.equal(construire(sans).articles[1].texte, 'Une déviation est mise en place par le boulevard du General de Gaulle, le boulevard Roger Bernard, la rue Paul Arene et la rue Léon Arnoux, conformément au plan annexé.');
  const t = construire(saisieVerdun()).articles[1].texte;
  assert.equal(t, 'Une déviation est mise en place successivement par le boulevard du General de Gaulle dans sa partie comprise entre l\'avenue de Verdun et le boulevard Roger Bernard, puis le boulevard Roger Bernard, puis la rue Paul Arene dans sa partie comprise entre le boulevard Roger Bernard et la rue Léon Arnoux, puis la rue Léon Arnoux dans sa partie comprise entre la rue Paul Arene et l\'avenue de Verdun, conformément au plan annexé.');
  // bout de voie sans voie croisée
  assert.equal(M.voieItineraireTexte({ nom: 'Impasse des Lilas', de: 'Rue Hoche', a: M.BOUT_DE_VOIE }), 'l\'impasse des Lilas dans sa partie comprise entre la rue Hoche et son extrémité');
  // une portion sans ses deux noms : la voie est citée entière (le contrôle le signale)
  const s = saisieVerdun(); s.deviation[3].entre = { de: '', a: '', auto: false };
  assert.match(construire(s).articles[1].texte, /puis la rue Léon Arnoux, conformément/);
  assert.ok(Ctl.controler(s, construire(s), { aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' }).some(c => c.id === 'deviation-portion-rue leon arnoux' && c.niveau === 'à vérifier'));
});
essai('texte de l’article : un itinéraire par sens, sens nommés par leurs bouts, « du » / « de l’ » / « d’ » accordés', () => {
  const a = construire(saisieVerdun({ deuxSens: true }));
  const l = a.articles[1].texte.split('\n');
  assert.equal(l[0], 'Une déviation est mise en place, conformément au plan annexé :');
  assert.match(l[1], /^– pour les véhicules circulant dans le sens du boulevard Ledru Rollin vers la route de la Bastidonne, successivement par le boulevard du General de Gaulle .* ;$/);
  assert.match(l[2], /^– pour les véhicules circulant dans le sens de la route de la Bastidonne vers le boulevard Ledru Rollin, successivement par la rue Léon Arnoux dans sa partie comprise entre l'avenue de Verdun et la rue Paul Arene, .*\.$/);
  assert.equal(l.length, 3);
  assert.equal(M.sensDeviationTexte('Aix-en-Provence', 'centre-ville'), 'dans le sens d\'Aix-en-Provence vers centre-ville');
  assert.equal(M.sensDeviationTexte('Avenue de Verdun', 'Les Quatre Chemins'), 'dans le sens de l\'avenue de Verdun vers Les Quatre Chemins');
  assert.equal(M.deLieu('les Quatre Chemins'), 'des Quatre Chemins');
  // décoché : le second itinéraire est gardé dans la saisie mais n'entre pas dans l'acte
  const s = saisieVerdun({ deuxSens: true }); s.deviation_sens.deux_sens = false;
  const b = construire(s);
  assert.ok(!b.articles[1].texte.includes('\n') && !b.deviation_retour && !b.deviation_sens);
  assert.ok(!proscrit(textesTous(a)), 'vocabulaire prudent');
  // le sens unique : « du boulevard », plus « de le boulevard »
  const su = saisie('circ-sens-unique', 'avenue verdun'); su.portee = 'portion'; su.portion = { de: 'Boulevard Ledru Rollin', a: 'Rue Hoche' };
  assert.match(construire(su).articles[0].texte, /dans le sens du boulevard Ledru Rollin vers la rue Hoche/);
});
essai('contrôles : un itinéraire par sens demande les deux sens nommés et un second itinéraire ; recoupement sur les deux', () => {
  const s = saisieVerdun({ deuxSens: true });
  const ok = Ctl.controler(s, construire(s), { aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' });
  assert.ok(!ok.some(c => /^deviation-(sens|retour)$/.test(c.id)));
  s.deviation_retour = []; s.deviation_sens.a = ' ';
  const ko = Ctl.controler(s, construire(s), { aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' });
  for (const id of ['deviation-sens', 'deviation-retour']) assert.equal(ko.find(c => c.id === id)?.niveau, 'bloquant', id);
  s.deviation_sens = { deux_sens: true, de: 'devant le 12', a: 'Rue Hoche' };
  assert.ok(Ctl.controler(s, construire(s), { aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' }).some(c => c.niveau === 'bloquant' && /déviation : sens/.test(c.message)), 'n° de maison refusé dans un sens');
});
essai('plan annexé : seule la portion retenue est tracée, cadrage resserré ; deux sens en deux styles avec légende', () => {
  const s = saisieVerdun();
  const ferme = s.voies.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE));
  const dev = s.deviation.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE));
  const entiere = ITI.flatMap(lignesCle);
  const groupe = (svg, couleur) => (new RegExp(`<g fill="none" stroke="${couleur}"[^>]*>(.*?)</g>`).exec(svg)?.[1].match(/<path /g) || []).length;
  const avant = G.planSVG({ selection: ferme, deviation: entiere, contexte: IDX }), apres = G.planSVG({ selection: ferme, deviation: dev, contexte: IDX });
  assert.equal(groupe(avant, '#f97316'), entiere.length);
  assert.equal(groupe(apres, '#f97316'), dev.length);
  assert.ok(dev.length < entiere.length - 30, `${dev.length} tronçons tracés au lieu de ${entiere.length}`);
  const portionArnoux = new Set(s.deviation[3].troncons);
  const horsPortion = IDX.voies['rue leon arnoux'].troncons.filter(id => !portionArnoux.has(id)).map(id => IDX.troncons[id].c);
  for (const l of horsPortion) assert.ok(!dev.includes(l));
  // cadrage : l'emprise tracée est bien plus petite sans la queue de la rue Léon Arnoux
  const aire = l => { const b = G.emprise(l); return (b[2] - b[0]) * (b[3] - b[1]); };
  assert.ok(aire([...ferme, ...dev]) < aire([...ferme, ...entiere]) / 2);
  assert.ok(!/Déviation/.test(G.planSVG({ selection: ferme, contexte: IDX })), 'pas de légende sans déviation');
  const d = saisieVerdun({ deuxSens: true });
  const svg = G.planSVG({ selection: ferme, deviation: dev, retour: d.deviation_retour.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)), libelles: { deviation: `Déviation ${M.sensDeviationTexte('Boulevard Ledru Rollin', 'Route de la Bastidonne')}`, retour: 'Déviation <second> & sens' }, contexte: IDX });
  assert.ok(groupe(svg, '#7c3aed') > 0 && /stroke-dasharray="1 7"/.test(svg) && /stroke-dasharray="8 5"/.test(svg), 'deux styles');
  assert.match(svg, /Déviation dans le sens du boulevard Ledru Rollin vers la route de la Bastidonne/);
  assert.match(svg, /Déviation &lt;second&gt; &amp; sens/);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  // légende sous le plan (acte imprimé et .docx)
  const k = A.contenuActe(construire(d), { commune: COMMUNE });
  assert.match(k.annexe.legende, /déviation dans le sens du boulevard Ledru Rollin vers la route de la Bastidonne en orange tireté, dans le sens de la route de la Bastidonne vers le boulevard Ledru Rollin en violet pointillé/);
  assert.match(A.contenuActe(construire(s), { commune: COMMUNE }).annexe.legende, /déviation en orange pointillé/);
});
essai('acte imprimé et .docx : même texte de déviation (deux sens, portions), XML bien formé', () => {
  for (const a of [construire(saisieVerdun()), construire(saisieVerdun({ deuxSens: true }))]) for (const plan of [DOCX_PLAN, null]) {
    const doc = partie(docx(a, plan), 'word/document.xml');
    xmlBienForme(doc);
    assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE }), { image: !!plan })));
  }
  const h = A.rendreActe(construire(saisieVerdun({ deuxSens: true })), { commune: COMMUNE });
  assert.match(h, /– pour les véhicules circulant dans le sens du boulevard Ledru Rollin/);
  assert.match(h, /SANS VALEUR JURIDIQUE/);
});
essai('projet .json ancien (sans les champs du 17/12) : repris, déviation dans les deux sens par défaut', () => {
  const s = saisie('trav-barree', 'avenue verdun'); s.deviation = ITI.map(k => voie(k));
  const doc = JSON.parse(enJSON(s));
  delete doc.saisie.deviation_sens; delete doc.saisie.deviation_retour;
  for (const v of [...doc.saisie.voies, ...doc.saisie.deviation]) assert.ok(!('entre' in v));
  for (const refs of [REFS, { commune: COMMUNE }]) {
    const r = PJ.lireProjet(JSON.stringify(doc), refs);
    assert.ok(r.ok, (r.erreurs || []).join(' | '));
    assert.deepEqual(r.saisie.deviation_sens, { deux_sens: false, de: '', a: '' });
    assert.deepEqual(r.saisie.deviation_retour, []);
    assert.deepEqual(r.saisie, { ...clone(s), verifie: false });
  }
  // brouillon du navigateur d'avant : complété
  const st = new Map(); const stock = { getItem: x => st.get(x) ?? null, setItem: (x, v) => st.set(x, v), removeItem: x => st.delete(x) };
  stock.setItem(B.CLE_BROUILLON, JSON.stringify(doc.saisie));
  const b = B.lireBrouillon(stock);
  assert.deepEqual(b.deviation_sens, { deux_sens: false, de: '', a: '' });
  assert.deepEqual(b.deviation_retour, []);
});
essai('projet .json nouveau : portions (ordre des tronçons gardé) et second sens repris à l’identique ; champs trafiqués refusés', () => {
  const s = saisieVerdun({ deuxSens: true });
  s.deviation[0].entre.auto = false;
  const r = PJ.lireProjet(enJSON(s, 2), REFS);
  assert.ok(r.ok, (r.erreurs || []).join(' | '));
  assert.deepEqual(r.saisie, { ...clone(s), verifie: false });
  assert.deepEqual(r.saisie.deviation[3].troncons, s.deviation[3].troncons, 'ordre du chemin gardé (orientation des bouts)');
  const refuse = (f, motif) => { const d = JSON.parse(enJSON(s)); f(d); const x = PJ.lireProjet(JSON.stringify(d), REFS); assert.ok(!x.ok, motif); assert.match(x.erreurs.join(' | '), motif); };
  refuse(d => { d.saisie.deviation[3].entre.extra = 1; }, /champ inconnu « extra »/);
  refuse(d => { d.saisie.deviation[3].entre = { de: 'x', a: 'y' }; }, /champ manquant « auto »/);
  refuse(d => { d.saisie.deviation[3].entre.de = 'x'.repeat(500); }, /entre\.de : texte de 500/);
  refuse(d => { d.saisie.deviation_retour[0].troncons = ['0000000038225012']; }, /n’appartiennent pas à cette voie/);
  refuse(d => { d.saisie.deviation_sens.deux_sens = 'oui'; }, /deviation_sens\.deux_sens/);
  refuse(d => { d.saisie.deviation_sens.__proto__ = 1; d.saisie.deviation_sens = JSON.parse('{"deux_sens":true,"de":"","a":"","__proto__":{"x":1}}'); }, /champ inconnu « __proto__ »/);
  refuse(d => { d.saisie.deviation_retour = 'non'; }, /deviation_retour : liste attendue/);
  assert.equal({}.x, undefined);
});
essai('page : listes « entre … et … », case « un itinéraire par sens », mode « second sens » ; champs des sens bornés', () => {
  const h = PAGES[0][1];
  for (const id of ['deviation-deux-sens', 'sens-de', 'sens-a', 'voies-retour', 'mode-retour', 'portion-carrefours']) assert.ok(h.includes(`id="${id}"`), id);
  for (const id of ['sens-de', 'sens-a']) assert.equal(Number(new RegExp(`id="${id}"[^>]*maxlength="(\\d+)"`).exec(h)?.[1]), PJ.LIMITES.nom_voie, id);
  const app = CODE.find(([f]) => f === 'app.mjs')[1];
  assert.match(app, /G\.proposerPortion\(/); assert.match(app, /G\.cheminDansVoie\(/);
  assert.ok(!/fetch\([^)]*(itineraire|route|osrm|graphhopper)/i.test(app), 'aucun calcul d’itinéraire en ligne');
});

titre('9. Arrêtés d’exploitation de l’État sur une route à PR (17/12/2026) : cas fictifs, un par famille');
const E = await imp('exploitation.mjs');
const JOUR_E = '2026-12-15';
const mes = (type, pr_de = '', pr_a = '', valeur, precision = '') => ({ ...E.nouvelleMesure(type), pr_de, pr_a, ...(valeur !== undefined ? { valeur } : {}), precision });
const seqE = (route, sens, mesures, x = {}) => ({ ...E.nouvelleSequence(route, mesures), sens, ...x });
// Saisie de l'État, toute fictive : route A00 / N000, lieux « Ville-Nord », « Ville-Sud », entreprises fictives.
function saisieEtat(modele, { periode = { debut: '2027-01-11', heure_debut: '21:00', fin: '2027-01-15', heure_fin: '06:00' }, ex = {}, type, signataire } = {}) {
  const s = M.nouvelleSaisie(modele, { numero: 'EX-2027-001', signataire });
  if (type) { s.type = type; s.type_choisi = true; }
  if (s.type === 'temporaire') Object.assign(s.periode, periode); else Object.assign(s.periode, { effet: 'date', date_effet: '2027-02-01' });
  Object.assign(s.exploitation, { prefet: 'Le préfet du département fictif,', fait_a: 'Chef-Lieu', tribunal: 'tribunal administratif de Chef-Lieu',
    routes: [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }], pr_de: '10+000', pr_a: '12+500', sens: 'deux', communes: 'Ville-Nord, Ville-Sud',
    signalisation: 'le centre d’entretien et d’intervention fictif', ...ex });
  return s;
}
const construireE = s => M.construireArrete(s, { aujourdhui: JOUR_E });
const controlesE = s => Ctl.controler(s, construireE(s), { aujourdhui: JOUR_E, etatReleve: 'pret', releve: RELEVE });
const bloquantsE = s => controlesE(s).filter(c => c.niveau === 'bloquant');
const texteActeE = a => A.lignesActe(A.contenuActe(a), { image: false }).join('\n');
const FAMILLES = {
  'chantier long par sens et par phases': saisieEtat('etat-chantier', { periode: { debut: '2027-01-11', heure_debut: '08:00', fin: '2027-06-30', heure_fin: '18:00' }, ex: {
    objet: 'les travaux de réparation d’un ouvrage fictif', sequences: [
      seqE('A00', '1', [mes('schema', '10+000', '', 'F000', 'adapté à 3 voies'), mes('largeur', '10+200', '11+000', '3,20 m'), mes('vitesse', '10+000', '11+200', 70), mes('depassement', '10+000', '11+200', 3.5), mes('fin', '11+200', '', 'B31 (fin de toutes les interdictions)')], { titre: 'Phase 1', debut: '2027-01-11', heure_debut: '08:00', fin: '2027-03-31', heure_fin: '18:00' }),
      seqE('A00', '2', [mes('neutralisation', '11+000', '10+500', 'voie de gauche (voie rapide)'), mes('vitesse', '11+200', '10+000', 90)], { titre: 'Phase 2', debut: '2027-04-01', heure_debut: '08:00', fin: '2027-06-30', heure_fin: '18:00' })],
    intervenants: [{ role: 'moa', denomination: 'Service routier fictif', coordonnees: '1, place Fictive, 00000 Chef-Lieu' }, { role: 'travaux', denomination: 'Entreprise Fictive de Travaux', coordonnees: '' }] } }),
  'fermeture de nuit avec déviation': saisieEtat('etat-fermeture', { ex: { objet: 'les travaux d’entretien de la chaussée', routes: [{ route: 'N000', de: '', vers: '' }],
    sequences: [seqE('N000', 'deux', [mes('coupure', '10+000', '12+500')], { nuit_de: '21:00', nuit_a: '06:00' })], deviation: 'Les usagers sont déviés par la route départementale D00.',
    schemas: 'CF 00', responsabilite: true } }),
  'fermeture d’ampleur et itinéraires de substitution': saisieEtat('etat-substitution', { ex: { objet: 'les travaux de démolition d’un passage supérieur fictif',
    routes: [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }, { route: 'A01', de: 'Ville-Est', vers: 'Ville-Ouest' }],
    sequences: [seqE('A00', '1', [mes('coupure', '10+000', '12+500'), mes('substitution', '', '', 'S00')]), seqE('A01', '2', [mes('bretelle', '3+000', '', 'd’accès', 'n° 0')], { titre: 'Bretelles fermées' })] } }),
  'événement': saisieEtat('etat-evenement', { periode: { debut: '2027-05-01', heure_debut: '13:00', fin: '2027-05-01', heure_fin: '18:00' }, ex: { objet: 'l’épreuve sportive fictive',
    sequences: [seqE('A00', '1', [mes('bretelle', '11+000', '', 'de sortie', 'n° 0')])], information: 'L’information des usagers est assurée par panneaux à messages variables.',
    intervenants: [{ role: 'organisateur', denomination: 'Association sportive fictive', coordonnees: '' }] } }),
  'incident': saisieEtat('etat-incident', { periode: { debut: '2026-12-16', heure_debut: '06:00', fin: '2026-12-17', heure_fin: '06:00' }, ex: { objet: 'un accident fictif endommageant les dispositifs de retenue', sens: '2',
    sequences: [seqE('A00', '2', [mes('neutralisation', '11+600', '11+400', 'bande d’arrêt d’urgence'), mes('vitesse', '11+600', '11+400', 90)])] } }),
  'restriction sur un ouvrage': saisieEtat('etat-ouvrage', { periode: { debut: '2027-01-11', heure_debut: '12:00', fin: '2027-12-31', heure_fin: '18:00' }, ex: { objet: 'un ouvrage fictif dans l’attente de sa réparation', sens: '1', crs: true,
    sequences: [seqE('A00', '1', [mes('tonnage', '10+000', '12+500', 3.5, 'sur la voie de gauche')])] } }),
  'convoi exceptionnel': saisieEtat('etat-convoi', { periode: { debut: '2027-02-01', heure_debut: '20:00', fin: '2027-02-02', heure_fin: '01:00' }, ex: { objet: 'un convoi exceptionnel fictif', sens: '1',
    sequences: [seqE('A00', '1', [mes('coupure', '', '', undefined, 'en amont de l’ouvrage, 20 minutes au plus'), mes('libre', '', '', '', 'le convoi attend l’autorisation de départ du service')])],
    intervenants: [{ role: 'transport', denomination: 'Transporteur fictif', coordonnees: '' }] } }),
  'règlement de circulation permanent': saisieEtat('etat-reglement', { type: 'permanent', signataire: 'etat-directeur', ex: { routes: [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }], pr_de: '', pr_a: '',
    sequences: [seqE('A00', '1', [mes('vitesse', '0+000', '4+000', 70), mes('vitesse', '4+000', '15+000', 90)], { titre: 'Limitation des vitesses' }), seqE('A00', '2', [mes('tmd', '10+000', '0+500', undefined, 'en transit')], { titre: 'Transport de matières dangereuses' })] } }),
};
essai('un modèle de l’État par famille, liste des modèles de la commune inchangée (13), natures de la commune inchangées (6)', () => {
  assert.equal(M.MODELES.length, 13); assert.equal(M.NATURES.length, 6);
  assert.equal(E.MODELES_ETAT.length, 8);
  for (const m of E.MODELES_ETAT) { assert.equal(M.modele(m.id), m); assert.ok(E.NATURES_ETAT.some(n => n.id === m.nature), m.id); assert.ok(E.CADRES[m.cadre], m.id); }
  assert.ok(!M.MODELES.some(m => m.id.startsWith('etat-')));
});
essai('chaque famille : acte complet (autorité du préfet, visas, considérant, proposition, articles titrés, recours, diffusion), sans bloquant', () => {
  for (const [nom, s] of Object.entries(FAMILLES)) {
    const a = construireE(s);
    assert.equal(a.autorite, 'etat', nom);
    const t = texteActeE(a);
    assert.match(t, /Le préfet du département fictif,/, nom);
    assert.match(t, /Vu le code de la route/, nom); assert.match(t, /Vu le code de la voirie routière/, nom);
    assert.match(t, /^Considérant/m, nom);
    assert.match(t, /Sur proposition du directeur interdépartemental des routes,/, nom);
    assert.match(t, /Article 1er – /, nom);
    assert.match(t, /Télérecours/, nom); assert.match(t, /Exécution et diffusion/, nom);
    assert.match(t, /Pour le préfet et par délégation,|^Le préfet/m, nom);
    assert.match(t, /sans valeur juridique/, nom);
    assert.ok(!proscrit(t), `${nom} : mot proscrit`);
    assert.deepEqual(bloquantsE(s).map(c => c.message), [], nom);
  }
});
essai('textes générés : PR, sens, nuit, phases, communes élidées, intitulé', () => {
  const t1 = texteActeE(construireE(FAMILLES['chantier long par sens et par phases']));
  assert.match(t1, /Phase 1 :\nSur l’autoroute A00, dans le sens 1, de Ville-Nord vers Ville-Sud, du 11 janvier 2027 à 8 h au 31 mars 2027 à 18 h, les mesures suivantes sont mises en œuvre :/);
  assert.match(t1, /– limitation de la vitesse de tous les véhicules à 70 km\/h entre les PR 10\+000 et 11\+200 ;/);
  assert.match(t1, /Phase 2 :/);
  assert.match(t1, /Article \d+ – Maîtrise d’ouvrage\nLa maîtrise d’ouvrage de l’opération est assurée par : Service routier fictif \(1, place Fictive, 00000 Chef-Lieu\)\./);
  const t2 = texteActeE(construireE(FAMILLES['fermeture de nuit avec déviation']));
  assert.match(t2, /sur la route nationale 000, entre les PR 10\+000 et 12\+500/);
  assert.match(t2, /chaque nuit, de 21 h à 6 h, la mesure suivante est mise en œuvre : coupure totale de la circulation entre les PR 10\+000 et 12\+500\./);
  assert.match(t2, /Article \d+ – Déviation\nLes usagers sont déviés/);
  assert.match(t2, /Article \d+ – Responsabilité/);
  assert.match(t2, /schémas CF 00/);
  const s = saisieEtat('etat-incident', { ex: { objet: 'un incident fictif', communes: 'Ouville-Fictive, Le Bourg-Fictif', sequences: [seqE('A00', 'deux', [mes('vitesse', '1+000', '', 90)])] } });
  const t3 = texteActeE(construireE(s));
  assert.match(t3, /\(communes d’Ouville-Fictive et Le Bourg-Fictif\)/);
  assert.match(t3, /– le maire d’Ouville-Fictive ;\n– le maire du Bourg-Fictif\./);
  const t4 = texteActeE(construireE(FAMILLES['règlement de circulation permanent']));
  assert.match(t4, /Article \d+ – Limitation des vitesses\n/); assert.match(t4, /Article \d+ – Transport de matières dangereuses\n/);
  assert.match(t4, /^Arrêté permanent/m);
  assert.match(texteActeE(construireE(FAMILLES['convoi exceptionnel'])), /Pour permettre le passage d’un convoi exceptionnel fictif/);
});
essai('signataires de l’État : délégation ou subdélégation selon le signataire, mentions « [à compléter] » signalées', () => {
  const v = id => construireE(saisieEtat('etat-fermeture', { signataire: id, ex: { objet: 'des travaux', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])] } })).visas.join('\n');
  assert.match(v('etat-chef'), /subdélégation/); assert.match(v('etat-directeur'), /délégation de signature/); assert.ok(!/subdélégation/.test(v('etat-directeur')));
  const c = controlesE(FAMILLES.incident);
  assert.ok(c.some(x => x.id === 'etat-a-completer' && x.niveau === 'à vérifier'));
  assert.ok(c.some(x => x.id === 'etat-coherence' && x.niveau === 'information'));
  assert.ok(c.some(x => x.id === 'etat-crs'), 'autoroute sans CRS dans la diffusion');
  assert.ok(!c.some(x => x.id === 'voies'), 'aucune voie communale exigée');
});
essai('contrôles de l’État : route, objet, séquence, mesure, dates, nuit, PR, vitesse, nom de personne et contact', () => {
  const s = saisieEtat('etat-fermeture', { ex: { objet: '', routes: [{ route: '', de: '', vers: '' }], sequences: [] } });
  const ids = bloquantsE(s).map(c => c.id);
  for (const id of ['etat-route', 'etat-objet', 'etat-sequences']) assert.ok(ids.includes(id), id);
  const s2 = saisieEtat('etat-fermeture', { ex: { objet: 'des travaux', sequences: [
    seqE('A00', 'deux', [], { debut: '2027-01-14', fin: '2027-01-12' }),
    seqE('A00', 'deux', [mes('vitesse', 'dix', '', 0)], { nuit_de: '21:00', nuit_a: '' }),
    seqE('A00', 'deux', [mes('vitesse', '10+000', '', 75), mes('libre', '', '', '', '')], { debut: '2026-12-01', fin: '2026-12-02' })] } });
  const c = controlesE(s2), id = x => c.some(y => y.id === x);
  for (const x of ['etat-seq-0', 'etat-seq-ordre-0', 'etat-seq-nuit-1', 'etat-mes-1-0', 'etat-mes-2-1', 'etat-seq-passe-2']) assert.ok(id(x), x);
  assert.ok(c.some(x => x.id === 'etat-pr' && x.niveau === 'à vérifier'));
  assert.ok(c.some(x => x.id === 'etat-vit-2-0' && x.niveau === 'à vérifier'));
  const s3 = saisieEtat('etat-chantier', { ex: { objet: 'les travaux de M. Exemple', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])],
    intervenants: [{ role: 'travaux', denomination: 'Jean EXEMPLE', coordonnees: 'contact@exemple.test' }] } });
  const c3 = controlesE(s3);
  assert.ok(c3.some(x => x.id === 'etat-personne-' + E.textesLibresEtat(s3).find(t => /M\. Exemple/.test(t.texte)).champ && x.niveau === 'bloquant'), 'civilité dans l’objet');
  assert.ok(c3.filter(x => x.id.startsWith('etat-personne-')).length >= 2, 'nom de personne dans la dénomination');
  assert.ok(c3.some(x => x.id.startsWith('etat-contact-')), 'adresse électronique');
  // « n° 5 » d'une bretelle, « n° 2006-304 » d'un décret : pas de faux n° de maison pour l'État
  assert.ok(!controlesE(FAMILLES['fermeture d’ampleur et itinéraires de substitution']).some(x => x.id.startsWith('numero-maison')));
});
essai('.docx de l’État = texte de l’acte (même contenu, même ordre), sans plan ; aperçu HTML avec proposition, sans annexe de plan', () => {
  for (const [nom, s] of Object.entries(FAMILLES)) {
    const a = construireE(s);
    const z = lireZip(D.docxDeLActe(a, { plan: null, date: DATE_DOCX }));
    const doc = partie(z, 'word/document.xml');
    xmlBienForme(doc);
    assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a), { image: false })), nom);
    const h = A.rendreActe(a, { plan: '' });
    assert.match(h, /class="acte-proposition"/, nom);
    assert.ok(!/<svg/.test(h), nom);
  }
});
essai('projet de l’État : aller-retour identique (8 familles), fichiers trafiqués refusés, ancien projet sans autorité accepté', () => {
  for (const [nom, s] of Object.entries(FAMILLES)) {
    const r = PJ.lireProjet(enJSON(s, 4), { commune: COMMUNE });
    assert.ok(r.ok, `${nom} : ${r.message} ${(r.erreurs || []).join(' | ')}`);
    assert.deepEqual(r.saisie, clone(s), nom);
    assert.deepEqual(construireE(r.saisie), construireE(s), `${nom} : acte`);
  }
  const base = JSON.parse(enJSON(FAMILLES.incident, 4));
  const refuse = (f, why) => { const d = clone(base); f(d); assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).ok, false, why); };
  refuse(d => { d.saisie.exploitation.sequences[0].mesures[0].type = 'inconnue'; }, 'type de mesure inconnu');
  refuse(d => { d.saisie.exploitation.inconnu = 1; }, 'champ inconnu');
  refuse(d => { d.saisie.exploitation = null; }, 'État sans exploitation');
  refuse(d => { d.saisie.signataire = 'maire'; }, 'signataire de la commune pour l’État');
  refuse(d => { d.saisie.modele = 'trav-barree'; }, 'modèle de la commune pour l’État');
  refuse(d => { d.saisie.exploitation.routes = Array.from({ length: 50 }, () => ({ route: 'A00', de: '', vers: '' })); }, 'trop de routes');
  refuse(d => { d.saisie.exploitation.sequences[0].mesures[0].precision = 'x'.repeat(PJ.LIMITES.ex_long + 1); }, 'précision trop longue');
  refuse(d => { d.saisie.autorite = 'region'; }, 'autorité inconnue');
  const c = JSON.parse(enJSON(saisie('vitesse'), 3));
  assert.ok(PJ.lireProjet(JSON.stringify(base), { commune: COMMUNE }).ok);
  const ancien = clone(c); delete ancien.saisie.autorite; delete ancien.saisie.exploitation;
  const r = PJ.lireProjet(JSON.stringify(ancien), REFS);
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.equal(r.saisie.autorite, 'commune'); assert.equal(r.saisie.exploitation, null);
  const commune = clone(c); commune.saisie.exploitation = clone(base.saisie.exploitation);
  assert.equal(PJ.lireProjet(JSON.stringify(commune), REFS).ok, false, 'exploitation sur un arrêté de la commune');
});
essai('changer de modèle : d’État à État garde la saisie, d’État à commune repart propre', () => {
  const s = clone(FAMILLES['fermeture de nuit avec déviation']);
  const t = M.changerModele(s, 'etat-chantier');
  assert.equal(t.exploitation.objet, s.exploitation.objet); assert.equal(t.exploitation.sequences.length, 1); assert.equal(t.autorite, 'etat');
  const u = M.changerModele(s, 'trav-barree');
  assert.equal(u.autorite, 'commune'); assert.equal(u.exploitation, null); assert.ok(M.SIGNATAIRES[u.signataire]);
});
essai('page : maxlength des champs de l’État = P.LIMITES, conteneurs présents, aucun texte visible ajouté à index.html', () => {
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8'), html = readFileSync(path.join(MODULE, 'index.html'), 'utf8');
  for (const id of ['bloc-autorite', 'autorites', 'bloc-reseau', 'bloc-etat', 't2-texte']) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const k of ['ex_court', 'ex_moyen', 'ex_long', 'ex_pr']) assert.ok(app.includes(`LX.${k}`), k);
  for (const k of Object.keys(PJ.LIMITES).filter(k => k.startsWith('ex_'))) assert.equal(typeof PJ.LIMITES[k], 'number', k);
  assert.ok(!/innerHTML\s*=\s*[^`]*`[^`]*\$\{(ex|q|m|x|r)\.(objet|denomination|coordonnees|route|de|vers|precision|valeur|titre)\}/.test(app), 'valeurs saisies échappées (esc ou attribut value échappé)');
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s).`);
process.exit(echecs ? 1 : 0);
