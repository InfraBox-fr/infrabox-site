// Essais de la maquette « Rédiger et publier un arrêté de voirie » (site/modules/publication-arretes/), sans cadriciel
// ni dépendance. Lancer depuis la racine du dépôt :  node outils/essais-publication-arretes.mjs
//
//  1. Fichiers : syntaxe de chaque module (node --check), copies conformes (règles, personnes, relevé de Pertuis),
//     bandeau « sans valeur juridique », aucun appel réseau sortant hors Géoplateforme de l'IGN (fond de carte, routes de la BD TOPO pour la déviation de l'État), vocabulaire prudent,
//     parcours sans envoi (ni registre simulé, ni DiaLog, ni écran des destinations : retirés le 15/12/2026).
//  2. Modèles : les modèles produisent un acte complet, en permanent ET en temporaire (case indépendante du
//     modèle), sans nom de personne ; période continue ou jours précis ; article de durée.
//  3. Contrôles : saisie incomplète, période (date de fin obligatoire), n° pris, n° de maison, et les règles R2 à R11
//     sur les arrêtés publiés de Pertuis (relevé du 14/12/2026, date d'évaluation fixée au 15/12/2026 pour que les
//     essais ne dépendent pas du jour), compte tenu de la période du projet ; l'alerte « Recoupement » (même lieu,
//     période commune, quelle que soit la nature de l'arrêté relevé) ; arrêtés existants en attente ou non chargés.
//  4. Version modifiable (.docx) : zip stocké (structure, CRC), parties Office Open XML, XML bien formé et échappé,
//     texte identique à celui de l'acte, plan en image ; si les outils sont là : `unzip -t` et `textutil` (macOS).
//  5. Brouillon : stockage abîmé, reprise d'un brouillon de la version précédente, n° proposé.
//  6. Plan et acte : SVG sans valeur manquante, champs laissés à la commune, échappement du HTML.
//  7. Projet en JSON : aller-retour enregistrer → reprendre identique pour chaque modèle (permanent, temporaire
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
const OC = await imp('occupation.mjs'), AE = await imp('../../aot/js/entree.mjs'), AM = await imp('../../aot/js/modeles.mjs');
const lireJSON = f => JSON.parse(readFileSync(path.join(MODULE, f), 'utf8'));
// Relevé figé au 14/12/2026 pour les essais (les n° et les dates y sont connus) ; l'outil lit celui du module des arrêtés.
const RELEVE_FIGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'essais-donnees', 'arretes-84089-2026-12-14.json');
const RELEVE = JSON.parse(readFileSync(RELEVE_FIGE, 'utf8')), IDX = lireJSON('donnees/voies-84089.json');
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
  // modèles du 23/12/2026 (lot « modèles », section 17)
  if (id === 'trav-neutralisee') p.motif_travaux ||= 'réfection de la chaussée';
  if (id === 'priorite') p.voie_prioritaire = 'Rue Hoche';
  if (id === 'stat-suppression') s.emplacement = { point: [5.505, 43.694], repere: 'devant la médiathèque' };
  if (M.modele(id).typeFixe) Object.assign(p, { acte_numero: '2026-3111', acte_date: '2026-11-03' });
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
  'js/regles.mjs': '898b0502c7f1c71daaa80b3c394cc5a012687625dc55fa3119100601e749b80d',
  'js/personnes.mjs': 'e0b2ab670205e961b31da07d96f60d0d2326639a6cb9ff6de657d3fe00fc19ad',
};
essai('copies conformes aux empreintes relevées (règles, personnes) ; relevé figé des essais intact', () => {
  for (const [f, h] of Object.entries(COPIES)) assert.equal(sha(path.join(MODULE, f)), h, f);
  assert.equal(sha(RELEVE_FIGE), '242cdacbf07bc9db9cef2b1d436ddc4a6a9df0d00a5e16d02c9afed7a4e516a3');
});
essai('Pertuis : l’outil lit le relevé publié du module des arrêtés, sans copie à lui ; contrôles sans erreur dessus', () => {
  assert.ok(!existsSync(path.join(MODULE, 'donnees', '84089.json')));
  assert.ok(readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8').includes('let url = `../arretes/donnees/${commune.insee}.json`;'));
  const publie = JSON.parse(readFileSync(path.join(MODULE, '..', 'arretes', 'donnees', '84089.json'), 'utf8'));
  assert.match(publie.format, /^infrabox-arretes\//); assert.equal(publie.commune.insee, '84089'); assert.ok(publie.arretes.length >= 100, String(publie.arretes.length));
  const jour = publie.releve.date, dans = n => new Date(Date.parse(jour) + n * 864e5).toISOString().slice(0, 10);
  assert.ok(RG.evaluer(publie, { aujourdhui: jour }).arretes.length === publie.arretes.length);
  // toute voie du relevé rattachée à la BD TOPO se retrouve dans les voies à choisir
  const relies = new Set(Object.entries(IDX.voies).flatMap(([k, v]) => [k, ...(v.cles_releve || [])]));
  const perdues = Object.entries(publie.voies).filter(([k, v]) => v.rattachement === 'BD TOPO' && !relies.has(k)).map(([k]) => k);
  if (perdues.length) console.log(`         (voies du relevé non reliées aux voies à choisir : ${perdues.join(', ')})`);
  // un arrêté en cours sur une voie ressort des contrôles d'un projet qui la ferme
  const vus = publie.arretes.filter(a => a.type === 'temporaire' && a.debut <= jour && a.fin >= jour && a.voies?.length && relies.has(a.voies[0]) && IDX.voies[a.voies[0]]);
  for (const a of vus.slice(0, 5)) {
    const s = saisie('trav-barree', a.voies[0], { periode: { debut: dans(1), fin: dans(3) } });
    assert.ok(Ctl.controler(s, construire(s), { releve: publie, voiesIdx: IDX, aujourdhui: jour, commune: COMMUNE, etatReleve: 'pret' }).length, a.numero);
  }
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
  assert.equal((PAGES[0][1].match(/class="ch-bloc etape"/g) || []).length, 6, '6 étapes');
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
  for (const f of readdirSync(path.join(MODULE, 'donnees'), { recursive: true }).filter(f => /\.json$/.test(f))) {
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
// Lot « modèles » (23/12/2026) : huit modèles et une nature de plus ; au plus cinq modèles par nature.
essai('21 modèles, 7 natures, chaque modèle rattaché à une nature', () => {
  assert.equal(M.MODELES.length, 21);
  assert.equal(M.NATURES.length, 7);
  for (const n of M.NATURES) assert.ok(M.MODELES.filter(m => m.nature === n.id).length <= 5, n.id);
  for (const m of M.MODELES) assert.ok(M.NATURES.some(n => n.id === m.nature), m.id);
});
essai('temporaire ou permanent indépendant du modèle, sauf prolonger et abroger ; aucun modèle étiqueté « permanent »', () => {
  assert.deepEqual(M.MODELES.filter(m => m.typeFixe).map(m => [m.id, m.typeFixe]), [['prorogation', 'temporaire'], ['abrogation', 'permanent']]);
  for (const m of M.MODELES) {
    assert.equal(m.types, undefined, `${m.id} : liste de types réservés`);
    assert.ok(!/permanent/i.test(`${m.libelle} ${m.description}`), `${m.id} : ${m.description}`);
  }
  for (const n of M.NATURES) assert.ok(!/permanent|temporaire/i.test(n.description), n.id);
  // valeur proposée par défaut : temporaire pour les travaux et la manifestation, permanent ailleurs
  const temp = M.MODELES.filter(m => M.typeParDefaut(m) === 'temporaire').map(m => m.id).sort();
  assert.deepEqual(temp, ['derogation', 'manif', 'prorogation', 'trav-alternee', 'trav-barree', 'trav-neutralisee', 'trav-stationnement']);
  assert.equal(M.nouvelleSaisie('vitesse').type, 'permanent');
  assert.equal(M.nouvelleSaisie('manif').type, 'temporaire');
});
const NOMS = await imp('noms-acte.mjs');
// Les modèles, chacun dans les deux types (prolonger et abroger : un seul)
const typesDe = m => (m.typeFixe ? [m.typeFixe] : M.TYPES);
// ceux dont l'acte ne pose aucune mesure du vocabulaire du relevé
const SANS_MESURE = ['stat-suppression', 'pietons', 'prorogation', 'abrogation', 'derogation'];
const ACTES = Object.fromEntries(M.MODELES.map(m => [m.id, construire(saisie(m.id))]));
const ACTES_2 = M.MODELES.flatMap(m => typesDe(m).map(t => [`${m.id} (${t})`, construire(saisie(m.id, 'rue paul arene', { type: t }))]));
essai('chaque modèle, en permanent et en temporaire, produit un acte complet (intitulé, visas, considérants, articles, recours, exécution)', () => {
  assert.equal(ACTES_2.length, 40);
  for (const [id, a] of ACTES_2) {
    assert.ok(a.intitule && a.intitule.length <= 255, id);
    assert.match(a.intitule, /^(prorogation|abrogation) /.test(id) ? /^Arrêté (prorogeant|abrogeant) l'arrêté n° 2026-3111 du 3 novembre 2026/ : new RegExp(`^Arrêté ${a.type} portant`), `${id} : intitulé`);
    assert.ok(a.visas.length >= 3 && a.visas.every(v => v.startsWith('Vu ')), `${id} : visas`);
    assert.ok(a.considerants.length >= 1 && a.considerants.every(c => c.startsWith('Considérant')), `${id} : considérants`);
    assert.deepEqual(a.articles.map(x => x.numero), a.articles.map((_, i) => i + 1), `${id} : numérotation`);
    const t = a.articles.map(x => x.texte).join(' ');
    assert.match(t, /tribunal administratif de Nîmes/, `${id} : recours`);
    assert.match(a.articles.at(-1).texte, /chargés.*de l'exécution/, `${id} : exécution`);
    assert.equal(a.mesures.length >= 1, !SANS_MESURE.includes(id.split(' ')[0]), `${id} : mesures`);
  }
});
essai('aucun « undefined », « NaN », « null » ni accolade oubliée dans les textes des actes (deux types)', () => {
  for (const [id, a] of ACTES_2) for (const t of M.textesDeLActe(a)) assert.ok(!/undefined|NaN|\bnull\b|\$\{|…\s*$|, ,|\s,/.test(t), `${id} : ${t}`);
});
essai('aucun nom de personne ni mot proscrit dans les actes produits (deux types)', () => {
  for (const [id, a] of ACTES_2) for (const t of M.textesDeLActe(a)) {
    // une dérogation cite « le bénéficiaire » par sa qualité, dans l'acte seulement (jamais au format du relevé)
    assert.ok(id.startsWith('derogation') ? !NOMS.nommeQuelquun(t) : !P.contientPersonne(t), `${id} : ${t}`);
    assert.equal(proscrit(t), undefined, `${id} : ${t}`);
  }
});
essai('temporaire : la période figure dans l’article 1er et dans un considérant, pour chaque modèle', () => {
  for (const m of M.MODELES.filter(m => !m.typeFixe)) {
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
  for (const m of M.MODELES.filter(m => m.typeFixe !== 'permanent')) {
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
  // Règle changée le 23/12/2026 (lot « communes », point 8 de la mission) : la qualité seule ne nomme personne et ne
  // bloque plus l'acte ; la même qualité suivie d'un nom reste refusée. js/personnes.mjs (données publiées) est inchangé.
  const s = saisie('trav-alternee'); s.considerants.ajoutes = ['Considérant que le pétitionnaire doit accéder au chantier ;'];
  assert.ok(!trouver(controler(s).C, c => c.id.startsWith('personne-')));
  assert.ok(P.contientPersonne(s.considerants.ajoutes[0]), 'données publiées : toujours refusé');
  s.considerants.ajoutes = ['Considérant que le pétitionnaire, Alex EXEMPLE, doit accéder au chantier ;'];
  assert.ok(trouver(controler(s).C, c => c.id.startsWith('personne-') && c.niveau === 'bloquant'));
  const m = saisie('circ-sens-unique', 'rue paul arene', { type: 'temporaire', periode: { motif: 'la fête organisée par M. Exemple' } });
  assert.ok(trouver(controler(m).C, c => c.id === 'personne-pendant la durée de' && c.niveau === 'bloquant'));
});
// Règle changée le 23/12/2026 (lot « communes », points 7 et 9 de la mission) : n° de maison, bornes chiffrées, parcelles et
// références (arrêté, loi, délibération) sont permis dans l'acte ; ils sont retirés de la projection au format du relevé.
essai('n° de maison, bornes, parcelle, n° d’arrêté ou de loi : permis dans l’acte, retirés de la projection au format du relevé', () => {
  const s = saisie('stat-reserve');
  for (const repere of ['devant le 12 rue Hoche', 'au droit du n° 12 bis', 'parcelle cadastrée section AB n° 34']) {
    s.emplacement.repere = repere;
    const { a, C } = controler(s);
    assert.ok(!trouver(C, c => c.niveau === 'bloquant'), `${repere} : ${C.filter(c => c.niveau === 'bloquant').map(c => c.message)}`);
    assert.ok(a.articles[0].texte.includes(repere));
    assert.ok(!JSON.stringify(X.versReleve(a)).includes(repere.match(/\d+/)[0] + ' '), 'relevé');
  }
  const t = saisie('vitesse'); t.portee = 'portion'; t.portion = { de: 'n° 183', a: '187 bis' };
  t.visas.libres = ['Vu la loi n° 82-213 du 2 mars 1982 ;', 'Vu l’arrêté municipal n° 2026-045 du 3 mars 2026 ;', 'Vu la délibération n° 12 du conseil municipal ;'];
  t.article_libre = 'L’arrêté n° 2025-101 est prorogé.';
  const { a, C } = controler(t);
  assert.ok(!trouver(C, c => c.niveau === 'bloquant'));
  assert.match(a.articles[0].texte, /sur la rue Paul Arene, du n° 183 au n° 187 bis\./i);
  assert.deepEqual(X.versReleve(a).troncons, []);
  assert.ok(!/183|187/.test(JSON.stringify(X.versReleve(a))));
  // une portion entre deux voies reste dans le relevé, une date dans un nom de voie aussi
  t.portion = { de: 'Rue du 8 Mai 1945', a: 'RD 956' };
  assert.deepEqual(X.versReleve(construire(t)).troncons, ['de Rue du 8 Mai 1945 à RD 956']);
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
  assert.match(r.message, /Même mesure \(circulation alternée.*\) : prise par les deux arrêtés pour la même période\./);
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
essai('mots de l’écran (02/01/2027) : ni repère interne (« doc-… »), ni n° de règle, ni nom de base de données, ni durée de calcul', () => {
  const INTERNE = /doc-\d+|\(R\d+\)|\brègles? R\d|BD TOPO|\bBAN\b|OCR|référentiel|vivant présumé|échu (?:constaté|présumé)/;
  const sansNumero = RELEVE.arretes.filter(x => /^doc-\d+$/.test(x.numero || '') && (x.voies || []).some(v => IDX.voies[v.cle]));
  assert.ok(sansNumero.length, 'le relevé a des arrêtés sans numéro lisible');
  let dits = 0;
  for (const x of sansNumero) for (const v of x.voies) if (IDX.voies[v.cle]) for (const m of ['trav-alternee', 'vitesse', 'stat-interdit']) {
    const s = saisie(m, v.cle, { type: 'temporaire' }); Object.assign(s.periode, { debut: '2027-01-04', fin: '2027-01-08' });
    for (const c of controler(s).C) for (const t of [c.message, ...(c.actions || []).map(a => a.libelle)]) { assert.ok(!INTERNE.test(t), t); if (/arrêté sans numéro/.test(t)) dits++; }
  }
  assert.ok(dits, 'un arrêté sans numéro est dit « sans numéro »');
  assert.equal(Ctl.numeroDit({ numero: 'doc-3702' }), 'sans numéro'); assert.equal(Ctl.numeroDit({ numero: '23.DST.309' }), 'n° 23.DST.309');
  assert.equal(Ctl.enClair('Le n° doc-1 et n° 23.DST.309 (R3) ; voie ni dans la BD TOPO ni dans la BAN'), 'L’arrêté sans numéro et n° 23.DST.309 (R3) ; voie ni sur la carte des routes de l’IGN ni dans la base nationale des adresses');
  const visible = PAGES[0][1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ');
  for (const mot of [/outils\//, /\.py\b/, /Leaflet/, /cache de l’équipe/, /Règles R\d/, /\bP\d{2,}\b/]) assert.ok(!mot.test(visible), String(mot));
  const app = CODE.find(([f]) => f === 'app.mjs')[1];
  assert.ok(!/évalués en|performance\.now/.test(app), 'aucune durée de calcul');
});
essai('avant toute saisie (02/01/2027) : rien en rouge, ni compteur de points bloquants', () => {
  const app = CODE.find(([f]) => f === 'app.mjs')[1];
  assert.match(app, /COMMENCE = !!S\.modele \|\| B\.brouillonCommence\(S, saisieNeuve\(S\.autorite\)\)/);
  assert.match(app, /!COMMENCE \? '<span class="petit">Saisie pas encore commencée<\/span>'/);
  assert.match(app, /CLASSE\[COMMENCE \? c\.niveau : 'information'\]/); assert.match(app, /'a-des-blocages', COMMENCE && /);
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
essai('XML bien formé dans chaque partie, pour chaque modèle dans ses deux types', () => {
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
essai('brouillon daté : la date suit la dernière modification et n’entre jamais dans la saisie ; une ligne dit ce qu’il contient', () => {
  const st = fauxStockage(), s = saisie('vitesse'); B.ecrireBrouillon(st, s);
  assert.equal(B.dateDuBrouillon(st), new Date().toLocaleDateString('fr-FR')); assert.ok(!('garde_le' in B.lireBrouillon(st)));
  st.setItem(B.CLE_BROUILLON, st.getItem(B.CLE_BROUILLON).replace(/"garde_le":"[^"]*"/, '"garde_le":"2026-12-20T09:00:00.000Z"'));
  B.ecrireBrouillon(st, s); assert.equal(B.dateDuBrouillon(st), '20/12/2026', 'même contenu : même date');
  B.ecrireBrouillon(st, { ...s, article_libre: 'x' }); assert.equal(B.dateDuBrouillon(st), new Date().toLocaleDateString('fr-FR'));
  assert.equal(B.dateDuBrouillon(fauxStockage({ [B.CLE_BROUILLON]: JSON.stringify(s) })), '', 'brouillon d’avant : pas de date inventée');
  const t = saisie('trav-alternee'), dit = B.resumeBrouillon(t);
  assert.ok(dit.includes(M.modele('trav-alternee').libelle) && dit.includes(t.voies[0].nom) && dit.includes(M.periodeTexte(t)), dit);
  assert.match(B.resumeBrouillon(M.nouvelleSaisie()), /modèle pas encore choisi ; aucune voie/);
});
essai('une saisie vierge n’est pas un brouillon ; le moindre choix de l’agent en est un', () => {
  const neuve = M.nouvelleSaisie(null, { numero: 'MAQ-2026-001' }), avec = x => B.brouillonCommence({ ...structuredClone(neuve), ...x });
  assert.equal(B.brouillonCommence(null), false); assert.equal(avec({}), false); assert.equal(avec({ numero: 'MAQ-2026-014', verifie: true }), false);
  for (const x of [{ modele: 'vitesse' }, { voies: [{ cle: 'x', nom: 'rue X' }] }, { numero: '2026-145' }, { article_libre: 'x' }, { abroge: ['1'] }, { periode: { ...neuve.periode, debut: '2027-01-04' } }]) assert.equal(avec(x), true, JSON.stringify(x));
  assert.equal(B.brouillonCommence(M.nouvelleSaisie(null, { autorite: 'etat' })), false);
});
essai('réouverture : l’acte affiché est vierge et le brouillon reste intact, jusqu’à « Reprendre » ou « Nouvel arrêté »', () => {
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8'), corps = app.slice(app.indexOf('let BROUILLON = null;'), app.indexOf('function demarrer() {'));
  const ouvrir = (st, demande = null) => {
    const vu = { message: null, boutons: [], classe: false, parcours: null, recharge: false };
    const deps = { B, M, STOCK: st, cleBrouillon: () => B.CLE_BROUILLON, nouvelle: a => M.nouvelleSaisie(null, { numero: 'MAQ-2026-001', autorite: a }), numeroLibre: () => 'MAQ-2026-001', parcoursService: () => false, service: () => false,
      messageProjet: (c, t, r, b) => { vu.message = c && t; vu.boutons = b || []; }, document: { body: { classList: { toggle: (n, oui) => { vu.classe = oui; }, remove: () => { vu.classe = false; } } } },
      ecrireStock: (k, v) => { vu.parcours = v; }, CLE_PARCOURS: 'p', location: { reload: () => { vu.recharge = true; } } };
    const f = new Function(...Object.keys(deps), `let S, TRACE, MONTRE, CADRER; const allerA = () => {}, dessinerSelection = allerA, dessinerExistant = allerA, maj = () => garderBrouillon(); ${corps}
      return { ouvrirBrouillon, proposerBrouillon, choisirBrouillon, garderBrouillon, S: () => S };`)(...Object.values(deps));
    f.ouvrirBrouillon(demande); f.garderBrouillon(); f.proposerBrouillon(); return { ...f, vu };
  };
  const st = fauxStockage(), ancien = saisie('trav-alternee'); B.ecrireBrouillon(st, ancien); const garde = st.getItem(B.CLE_BROUILLON);
  let p = ouvrir(st);
  assert.equal(p.S().modele, null); assert.deepEqual(p.S().voies, []); assert.equal(st.getItem(B.CLE_BROUILLON), garde, 'rien n’est écrit par-dessus');
  assert.equal(p.vu.classe, true); assert.ok(p.vu.message.includes(B.dateDuBrouillon(st)) && p.vu.message.includes(ancien.voies[0].nom)); assert.deepEqual(p.vu.boutons.map(b => b[1]), ['Reprendre', 'Nouvel arrêté']);
  p.choisirBrouillon(true); assert.deepEqual(p.S(), JSON.parse(JSON.stringify(ancien))); assert.equal(p.vu.classe, false); assert.equal(p.vu.message, null);
  p = ouvrir(st); p.choisirBrouillon(false); assert.equal(p.S().modele, null); assert.equal(B.brouillonCommence(B.lireBrouillon(st)), false, 'l’ancien n’est plus dans le navigateur');
  p = ouvrir(st); assert.equal(p.vu.message, null, 'vierge : rien n’est demandé'); assert.equal(p.vu.classe, false);
  B.ecrireBrouillon(st, ancien); p = ouvrir(st, 'service'); p.choisirBrouillon(false); assert.equal(p.vu.parcours, 'service'); assert.equal(p.vu.recharge, true); assert.equal(B.lireBrouillon(st), null);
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
  return [['permanent', perm], ['temporaire continu', cont], ['jours précis', jours]].filter(([, s]) => typesDe(M.modele(id)).includes(s.type));
}
essai('aller-retour enregistrer → reprendre identique pour chaque modèle (permanent, temporaire continu, jours précis), étape gardée', () => {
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
  assert.equal(n, 60);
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
  ['contenu vide', '', /pas un projet lisible : il est abîmé ou incomplet/],
  ['JSON abîmé', '{"format": "infrabox-projet-arrete", "version": 1, ', /pas un projet lisible : il est abîmé ou incomplet/],
  ['JSON tronqué en plein texte', enJSON(saisie('vitesse')).slice(0, 300), /pas un projet lisible : il est abîmé ou incomplet/],
  ['tableau', '[1, 2]', /pas un projet d’arrêté InfraCarto : son contenu est inattendu/],
  ['nombre seul', '42', /pas un projet d’arrêté InfraCarto : son contenu est inattendu/],
  ['autre format', JSON.stringify({ format: 'infrabox-arretes/1', arretes: [] }), /pas un projet d’arrêté InfraCarto : il vient d’un autre outil/],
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
  ['voie inconnue de la BD TOPO', avecDoc(d => { d.saisie.voies[0].cle = 'rue imaginaire'; }), /Fichier refusé/, /voie « rue imaginaire » absente des voies chargées pour la commune/],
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
  // n° permis dans un sens depuis le 23/12/2026 (point 7) ; un nom de personne, non
  s.deviation_sens = { deux_sens: true, de: 'le n° 12', a: 'M. Exemple' };
  const c2 = Ctl.controler(s, construire(s), { aujourdhui: JOUR, commune: COMMUNE, etatReleve: 'pret' });
  assert.deepEqual(c2.filter(c => c.niveau === 'bloquant' && /déviation : sens/.test(c.message)).map(c => c.id), ['personne-déviation : sens, vers']);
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
essai('un modèle de l’État par famille, aucun parmi ceux de la commune (21 modèles, 7 natures)', () => {
  assert.equal(M.MODELES.length, 21); assert.equal(M.NATURES.length, 7);
  assert.equal(E.MODELES_ETAT.length, 9);  // 9e : arrêté modificatif (18/12/2026)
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

// ============================================================================================================
titre('10. Points arbitrés le 18/12/2026 (arrêtés de l’État)');
// Point 1 : tableaux dans l'acte (liste de bretelles, intervenants), dans l'aperçu, le PDF et le .docx.
const BRETELLES = () => saisieEtat('etat-substitution', { ex: { objet: 'les travaux de démolition d’un passage supérieur fictif', tableaux_intervenants: true,
  routes: [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }, { route: 'A01', de: 'Ville-Est', vers: 'Ville-Ouest' }],
  sequences: [seqE('A00', '1', [mes('coupure', '10+000', '12+500'), mes('substitution', '', '', 'S00')]),
    { ...seqE('A01', '2', [mes('bretelle', '3+000', '', 'd’accès', 'n° 0 « Échangeur Fictif » & <Nord>'), mes('bretelle', '4+200', '', 'de sortie', 'n° 1'), mes('coupure', '5+000', '6+000')], { titre: 'Bretelles fermées' }), tableau: true }],
  intervenants: [{ role: 'moa', denomination: 'Service routier fictif', coordonnees: '1, place Fictive, 00000 Chef-Lieu' }, { role: 'travaux', denomination: 'Entreprise Fictive de Travaux', coordonnees: '' }, { role: 'travaux', denomination: 'Autre Entreprise Fictive', coordonnees: 'Ville-Sud' }] } });
essai('point 1 : tableau des mesures d’une séquence et des intervenants, version texte pour les gardes', () => {
  const a = construireE(BRETELLES());
  const m = a.articles.find(x => x.intitule === 'Mesures d’exploitation');
  assert.ok(m.blocs?.some(b => b.tableau), 'bloc tableau');
  const t = m.blocs.find(b => b.tableau).tableau;
  assert.deepEqual(t.colonnes, ['Mesure', 'PR', 'Précision']);
  assert.deepEqual(t.lignes[0], ['Fermeture de la bretelle d’accès', '3+000', 'n° 0 « Échangeur Fictif » & <Nord>']);
  assert.deepEqual(t.lignes[2], ['Coupure totale de la circulation', '5+000 → 6+000', '—']);
  assert.match(m.texte, /Bretelles fermées :\nSur l’autoroute A01, dans le sens 2, de Ville-Ouest vers Ville-Est, les mesures suivantes sont mises en œuvre :\n– Mesure : Fermeture de la bretelle d’accès ; PR : 3\+000 ;/);
  const tr = a.articles.find(x => x.intitule === 'Travaux');
  assert.deepEqual(tr.blocs[1].tableau, { colonnes: ['Dénomination', 'Coordonnées'], lignes: [['Entreprise Fictive de Travaux', '—'], ['Autre Entreprise Fictive', 'Ville-Sud']] });
  // sans la case, rien ne change : pas de bloc, texte d'avant
  const s2 = BRETELLES(); s2.exploitation.sequences[1].tableau = false; s2.exploitation.tableaux_intervenants = false;
  const a2 = construireE(s2);
  assert.ok(a2.articles.every(x => !x.blocs));
  assert.match(a2.articles.find(x => x.intitule === 'Travaux').texte, /^Les travaux sont exécutés par :\n– Entreprise Fictive de Travaux ;\n– Autre Entreprise Fictive \(Ville-Sud\)\.$/);
  assert.ok(Ctl.controler(BRETELLES(), a, { aujourdhui: JOUR_E, etatReleve: 'pret', releve: RELEVE }).every(c => c.niveau !== 'bloquant'));
});
essai('point 1 : tableau dans l’aperçu HTML (échappé, cadre défilant) et dans le .docx (w:tbl, en-tête répété, texte = acte)', () => {
  const a = construireE(BRETELLES());
  const h = A.rendreActe(a, { plan: '' });
  assert.equal((h.match(/<table class="acte-tableau">/g) || []).length, 3);
  assert.match(h, /<div class="acte-tableau-cadre"><table class="acte-tableau"><thead><tr><th scope="col">Mesure<\/th>/);
  assert.match(h, /&lt;Nord&gt;/); assert.ok(!/<Nord>/.test(h));
  const z = lireZip(D.docxDeLActe(a, { plan: null, date: DATE_DOCX }));
  const doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  assert.equal((doc.match(/<w:tbl>/g) || []).length, 3);
  assert.match(doc, /<w:tblHeader\/>/); assert.match(partie(z, 'word/styles.xml'), /w:styleId="Cellule"/);
  for (const g of doc.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)) assert.ok([...g[1].matchAll(/w:w="(\d+)"/g)].reduce((n, x) => n + Number(x[1]), 0) <= 9864);
  assert.ok(!/<w:tc>(?:(?!<w:p>).)*?<\/w:tc>/.test(doc), 'chaque cellule a un paragraphe');
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
  if (process.platform === 'darwin' && outil('textutil')) {
    const d = mkdtempSync(path.join(os.tmpdir(), 'essai-docx-')), f = path.join(d, 'arrete.docx');
    try {
      writeFileSync(f, D.docxDeLActe(a, { plan: null, date: DATE_DOCX }));
      const txt = execFileSync('textutil', ['-convert', 'txt', '-stdout', f], { encoding: 'utf8' });
      assert.deepEqual(morceaux(txt.split('\n')), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});
essai('point 1 : projet avec tableaux, aller-retour identique ; projet du 17/12 (sans ces champs) repris ; valeur non booléenne refusée', () => {
  const s = BRETELLES();
  const r = PJ.lireProjet(enJSON(s, 4), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  const d = JSON.parse(enJSON(s, 4));
  delete d.saisie.exploitation.tableaux_intervenants; for (const q of d.saisie.exploitation.sequences) delete q.tableau;
  const r2 = PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE });
  assert.ok(r2.ok, (r2.erreurs || []).join(' | ')); assert.equal(r2.saisie.exploitation.tableaux_intervenants, false); assert.equal(r2.saisie.exploitation.sequences[1].tableau, false);
  const d3 = JSON.parse(enJSON(s, 4)); d3.saisie.exploitation.sequences[0].tableau = 'oui';
  assert.equal(PJ.lireProjet(JSON.stringify(d3), { commune: COMMUNE }).ok, false);
});

// Point 2 : schémas de principe dessinés par InfraCarto, joints en annexe (aperçu, PDF, .docx avec images). Depuis le 23/12/2026,
// le catalogue est js/schemas-routes.mjs (dessins nouveaux, mêmes identifiants) et chaque schéma joint a sa page, dans une
// annexe à part ; ses essais propres sont dans outils/essais-schemas-routes.mjs.
const SR = await imp('schemas-routes.mjs');
const SEPT = ['neutralisation-droite', 'neutralisation-gauche', 'neutralisation-bau', 'bretelle-sortie', 'bretelle-acces', 'coupure-sortie', 'basculement'];
const SCHEMAS_FAMILLE = () => saisieEtat('etat-chantier', { ex: { objet: 'les travaux de réparation d’un ouvrage fictif', schemas_joints: ['neutralisation-droite', 'neutralisation-bau'],
  sequences: [seqE('A00', '1', [mes('neutralisation', '10+000', '11+000', 'voie de droite (voie lente)'), mes('neutralisation', '11+000', '12+000', 'bande d’arrêt d’urgence'), mes('vitesse', '10+000', '12+000', 70)])] } });
essai('point 2 : chaque schéma est un SVG autonome, dessiné ici (aucune image, aucun lien, aucun identifiant), viewBox lisible par la page', () => {
  assert.ok(SEPT.every(SR.schemaRoute));
  const src = readFileSync(path.join(MODULE, 'js', 'schemas.mjs'), 'utf8');
  assert.match(src, /DESSINÉS ICI/); assert.ok(!/data:image|<image|href=|url\(|Cerema|Sétra|SETRA/i.test(sansCommentaires(src)), 'aucune image, aucun lien, aucun guide de tiers');
  for (const x of SR.SCHEMAS_ROUTES) {
    const svg = SR.svgSchemaRoute(x.id);
    xmlBienForme(svg);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 360 600"/, x.id);
    assert.ok(!/\sid=|href|<image|url\(|NaN|undefined/.test(svg), x.id);
    assert.match(svg, /Schéma de principe InfraCarto, sans échelle/, x.id);
    assert.ok(!proscrit(svg), x.id);
  }
  assert.equal(SR.svgSchemaRoute('inconnu'), '');
});
essai('point 2 : schémas proposés d’après les mesures ; information si aucun n’est joint', () => {
  assert.deepEqual(SR.schemasRouteProposes(SCHEMAS_FAMILLE().exploitation), ['neutralisation-droite', 'neutralisation-bau']);
  assert.deepEqual(SR.schemasRouteProposes(FAMILLES['fermeture de nuit avec déviation'].exploitation), ['coupure-sortie']);
  assert.deepEqual(SR.schemasRouteProposes(FAMILLES['événement'].exploitation), ['bretelle-sortie']);
  const s = SCHEMAS_FAMILLE(); s.exploitation.schemas_joints = [];
  assert.ok(controlesE(s).some(c => c.id === 'etat-schemas' && c.niveau === 'information'));
  assert.ok(!controlesE(SCHEMAS_FAMILLE()).some(c => c.id === 'etat-schemas'));
});
essai('point 2 : acte avec schémas annexés (article « Signalisation », annexe en figures, légende des droits), sans bloquant', () => {
  const s = SCHEMAS_FAMILLE(), a = construireE(s);
  assert.match(a.articles.find(x => x.intitule === 'Signalisation').texte, /conformément à l’instruction interministérielle sur la signalisation routière \(huitième partie, signalisation temporaire\) et aux schémas de principe annexés au présent arrêté\.$/);
  const k = A.contenuActe(a);
  assert.equal(k.annexe, null); assert.equal(k.annexe_schemas.titre, 'Annexe : schémas de signalisation');
  assert.deepEqual(k.annexe_schemas.schemas.map(x => x.titre), ['neutralisation-droite', 'neutralisation-bau'].map((id, i) => `Schéma ${i + 1} : ${SR.schemaRoute(id).titre}`));
  assert.match(k.annexe_schemas.legende, /dessinés par InfraCarto/);
  const h = A.rendreActe(a, { plan: '' });
  assert.equal((h.match(/<figure class="acte-schema">/g) || []).length, 2);
  assert.equal((h.match(/<svg /g) || []).length, 2);
  assert.deepEqual(bloquantsE(s), []);
  // avec un schéma de guide cité en plus : les deux, sans doublon de « et »
  const s2 = SCHEMAS_FAMILLE(); s2.exploitation.schemas = 'CF 00';
  assert.match(A.contenuActe(construireE(s2)).annexe_schemas.legende, /Schémas cités à l’article « Signalisation » \(CF 00\) : joints par le service\.$/);
  assert.match(construireE(s2).articles.find(x => x.intitule === 'Signalisation').texte, /\(huitième partie, signalisation temporaire\), aux schémas CF 00 du manuel du chef de chantier \(signalisation temporaire\) et aux schémas de principe annexés au présent arrêté\./);
  // l'arrêté sans schéma joint garde son texte d'avant
  assert.match(construireE(FAMILLES['fermeture de nuit avec déviation']).articles.find(x => x.intitule === 'Signalisation').texte, /\(huitième partie, signalisation temporaire\) et aux schémas CF 00 du manuel du chef de chantier \(signalisation temporaire\)\.$/);
});
essai('point 2 : .docx avec les images des schémas (parties, relations, n° de dessin distincts, texte = acte) ; sans images : mention et titres', () => {
  const a = construireE(SCHEMAS_FAMILLE());
  const imgs = [{ png: petitPNG(), largeur: 720, hauteur: 1200 }, { png: petitPNG(), largeur: 720, hauteur: 1200 }];
  const z = lireZip(D.docxDeLActe(a, { schemas: imgs, date: DATE_DOCX }));
  const noms = new Set(z.map(f => f.nom));
  assert.ok(noms.has('word/media/schema-1.png') && noms.has('word/media/schema-2.png'));
  const rels = partie(z, 'word/_rels/document.xml.rels');
  for (const m of rels.matchAll(/Target="([^"]+)"/g)) assert.ok(noms.has('word/' + m[1]), m[1]);
  assert.match(partie(z, '[Content_Types].xml'), /Extension="png"/);
  const doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  assert.equal((doc.match(/<w:drawing>/g) || []).length, 2);
  const ids = [...doc.matchAll(/<wp:docPr id="(\d+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(doc, /r:embed="rIdSchema1"/); assert.match(doc, /r:embed="rIdSchema2"/);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a), { image: true })));
  for (const sch of [null, imgs.slice(0, 1)]) {
    const z2 = lireZip(D.docxDeLActe(a, { schemas: sch, date: DATE_DOCX }));
    const d2 = partie(z2, 'word/document.xml');
    assert.ok(!/<w:drawing>/.test(d2)); assert.ok(!z2.some(f => f.nom.startsWith('word/media/')));
    assert.deepEqual(morceaux(texteDocument(d2)), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
    assert.match(texteDocument(d2).join('\n'), /images non insérées/);
  }
  if (outil('unzip')) {
    const d = mkdtempSync(path.join(os.tmpdir(), 'essai-docx-')), f = path.join(d, 'a.docx');
    try { writeFileSync(f, D.docxDeLActe(a, { schemas: imgs, date: DATE_DOCX })); assert.match(execFileSync('unzip', ['-t', f], { encoding: 'utf8' }), /No errors detected/); } finally { rmSync(d, { recursive: true, force: true }); }
  }
});
essai('point 2 : projet avec schémas joints, aller-retour ; schéma inconnu, en double ou en trop refusés', () => {
  const s = SCHEMAS_FAMILLE();
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  for (const l of [['inconnu'], ['basculement', 'basculement'], [...SEPT, 'devoiement'], 'basculement']) {
    const d = JSON.parse(enJSON(s, 5)); d.saisie.exploitation.schemas_joints = l;
    assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).ok, false, JSON.stringify(l));
  }
});

// Point 3 : plan sur une route à PR (référentiel fictif pour les essais de méthode ; fichier réel pour sa forme).
const RPm = await imp('reseau-pr.mjs');
// Route fictive A00 : chaussée unique, plein nord depuis (5,00 ; 43,00), PR tous les 1 000 m (abscisses 0 à 10 000).
// A01 : deux chaussées D et G, la G numérisée à l'envers. A02 : section coupée, abscisses comptées depuis 50 000.
const M_DEG = 6371000 * Math.PI / 180;
const ligneNord = (lon, lat0, n, pas = 1000) => Array.from({ length: n + 1 }, (_, i) => [lon, lat0 + i * pas / M_DEG]);
const REF_FICTIF = { format: 'infrabox-reseau-pr/1', departements: ['00'], sections: [
  { id: 'A00-U', route: 'A00', cote: 'U', c: ligneNord(5, 43, 10), pr: Array.from({ length: 11 }, (_, i) => [i, i * 1000, 'U', 5, 43 + i * 1000 / M_DEG]) },
  { id: 'A01-D', route: 'A01', cote: 'D', c: ligneNord(5.1, 43, 5), pr: Array.from({ length: 6 }, (_, i) => [i, i * 1000, 'D', 5.1, 43 + i * 1000 / M_DEG]) },
  { id: 'A01-G', route: 'A01', cote: 'G', c: ligneNord(5.1003, 43, 5).reverse(), pr: Array.from({ length: 6 }, (_, i) => [i, i * 1000, 'G', 5.1003, 43 + i * 1000 / M_DEG]) },
  { id: 'A02-U', route: 'A02', cote: 'U', c: ligneNord(5.2, 43, 4), pr: Array.from({ length: 5 }, (_, i) => [50 + i, 50000 + i * 1000, 'U', 5.2, 43 + i * 1000 / M_DEG]) },
] };
const RESEAU_F = new RPm.Reseau(REF_FICTIF);
const proche = (a, b, tol = 1) => assert.ok(RPm.dist(a, b) < tol, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)} (${RPm.dist(a, b).toFixed(2)} m)`);
essai('point 3 : PR lus et routes normalisées ; placement par PR + abscisse (chaussée unique, D/G, sens, calage, motifs)', () => {
  assert.deepEqual(RPm.lirePR('12+500'), [12, 500]); assert.deepEqual(RPm.lirePR(' 3 '), [3, 0]); assert.equal(RPm.lirePR('dix'), null);
  assert.equal(RPm.normaliserRoute('rn 113'), 'N113'); assert.equal(RPm.normaliserRoute('A 7'), 'A7'); assert.equal(RPm.PRTexte([4, 50]), '4+050');
  const r = RESEAU_F.placer('A00', [2, 500], [4, 0]);
  assert.equal(r.motif, 'placé'); assert.equal(r.places.length, 1); assert.ok(Math.abs(r.places[0].longueur - 1500) < 1);
  proche(r.places[0].geom.coordinates[0], [5, 43 + 2500 / M_DEG]); proche(r.places[0].geom.coordinates.at(-1), [5, 43 + 4000 / M_DEG]);
  assert.equal(RESEAU_F.placer('A00', [3, 0], [3, 0]).places[0].geom.type, 'Point');
  // D/G : PR croissants sur D, décroissants sur G (ligne retournée d'après ses PR), deux sens sur les deux
  assert.deepEqual(RESEAU_F.placer('A01', [1, 0], [2, 0]).places.map(p => p.cote), ['D']);
  const g = RESEAU_F.placer('A01', [2, 0], [1, 0]).places[0];
  assert.equal(g.cote, 'G'); proche(g.geom.coordinates[0], [5.1003, 43 + 1000 / M_DEG]);
  assert.deepEqual(RESEAU_F.placer('A01', [1, 0], [2, 0], true).places.map(p => p.cote), ['D', 'G']);
  // section coupée : l'abscisse 51 000 est à 1 000 m de l'origine de la ligne
  proche(RESEAU_F.placer('A02', [51, 0], [51, 0]).places[0].geom.coordinates, [5.2, 43 + 1000 / M_DEG]);
  assert.equal(RESEAU_F.placer('A09', [1, 0], [2, 0]).motif, 'route absente de la liste des routes à PR');
  assert.equal(RESEAU_F.placer('A00', [1, 0], [40, 0]).motif, 'PR absent de la section');
});
const saisiePlan = (x = {}) => saisieEtat('etat-fermeture', { ex: { objet: 'les travaux d’entretien fictifs', routes: [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }], pr_de: '2+500', pr_a: '4+000',
  sequences: [seqE('A00', 'deux', [mes('coupure', '3+000', '3+800')], { nuit_de: '21:00', nuit_a: '06:00' })], ...x } });
essai('point 3 : plan de situation (SVG) de l’arrêté et de ses mesures, en annexe de l’acte et dans le .docx', () => {
  const s = saisiePlan();
  const p = RPm.placerArrete(RESEAU_F, s.exploitation);
  assert.ok(p.pret); assert.equal(p.arrete.length, 1); assert.equal(p.mesures.length, 1); assert.deepEqual(p.notes, []);
  const svg = RPm.planReseauSVG(RESEAU_F, p);
  xmlBienForme(svg);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 800 500"/);
  assert.ok(!/NaN|undefined|<image|href/.test(svg));
  assert.match(svg, /PR 2\+500/); assert.match(svg, /PR 4\+000/); assert.match(svg, /© IGN — BD TOPO/); assert.match(svg, />A00</);
  const a = construireE(s);
  const k = A.contenuActe(a, { planEtat: svg });
  assert.equal(k.annexe.titre, 'Annexe : plan de situation');
  assert.deepEqual(k.annexe.schemas.map(x => x.titre), ['Plan de situation sur le réseau à PR']);
  assert.match(k.annexe.legende, /PR de la BD TOPO/);
  assert.match(A.rendreActe(a, { planEtat: svg }), /<figure class="acte-schema pleine"><div class="acte-plan"><svg/);
  // plan + schémas : le plan d'abord, pleine largeur, dans son annexe inchangée, puis une page de 12 × 20 cm par schéma
  const s2 = saisiePlan({ schemas_joints: ['coupure-sortie'] }), a2 = construireE(s2);
  assert.deepEqual(A.contenuActe(a2, { planEtat: svg }).annexe, k.annexe); assert.equal(A.contenuActe(a2, { planEtat: svg }).annexe_schemas.schemas.length, 1);
  const z = lireZip(D.docxDeLActe(a2, { planEtat: svg, schemas: [{ png: petitPNG(), largeur: 1280, hauteur: 800 }, { png: petitPNG(), largeur: 720, hauteur: 1200 }], date: DATE_DOCX }));
  const doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  const cx = [...doc.matchAll(/<wp:extent cx="(\d+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(cx, [9864 * 635, 12 * 360000]);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a2, { planEtat: svg }), { image: true })));
  // sans plan (référentiel absent) : l'annexe des seuls schémas, comme au point 2
  assert.equal(A.contenuActe(a2).annexe, null); assert.equal(A.contenuActe(a2).annexe_schemas.titre, 'Annexe : schéma de signalisation');
  assert.equal(A.contenuActe(construireE(saisiePlan())).annexe, null);
});
essai('point 3 : contrôles du plan (rien si placé ; information si la route n’est pas au référentiel ; à vérifier sur l’autre chaussée)', () => {
  const C = s => Ctl.controler(s, construireE(s), { aujourdhui: JOUR_E, etatReleve: 'pret', releve: RELEVE, reseauPR: RESEAU_F, departementsPR: ['00'] });
  assert.ok(!C(saisiePlan()).some(c => c.id.startsWith('etat-plan')));
  const c1 = C(saisiePlan({ routes: [{ route: 'A09', de: '', vers: '' }], sequences: [seqE('A09', 'deux', [mes('coupure', '3+000', '3+800')])] }));
  assert.ok(c1.some(c => c.id === 'etat-plan' && c.niveau === 'information' && /route absente de la liste des routes à PR/.test(c.message)));
  // A01 dans le sens 1, PR décroissants : seule la chaussée D porte… les deux PR sont sur D et G ; on retire G
  const R2 = new RPm.Reseau({ sections: REF_FICTIF.sections.filter(x => x.id !== 'A01-G') });
  const s3 = saisiePlan({ routes: [{ route: 'A01', de: '', vers: '' }], pr_de: '2+000', pr_a: '1+000', sens: '2', sequences: [seqE('A01', '2', [mes('coupure')])] });
  const c3 = Ctl.controler(s3, construireE(s3), { aujourdhui: JOUR_E, etatReleve: 'pret', releve: RELEVE, reseauPR: R2 });
  assert.ok(c3.some(c => c.id.startsWith('etat-plan-') && c.niveau === 'à vérifier' && /autre chaussée/.test(c.message)));
  assert.ok(!C(saisiePlan({ plan_joint: false, routes: [{ route: 'A09', de: '', vers: '' }] })).some(c => c.id.startsWith('etat-plan')));
  assert.ok(!controlesE(saisiePlan({ routes: [{ route: 'A09', de: '', vers: '' }] })).some(c => c.id.startsWith('etat-plan')), 'référentiel non chargé : rien');
});
essai('point 3 (étendu le 18/12/2026, décision 5) : référentiel réel par département : forme, taille < 1 Mo, chaque section à deux PR se place', () => {
  const dir = path.join(MODULE, 'donnees', 'reseau-pr'), index = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8'));
  assert.equal(index.format, 'infrabox-reseau-pr-index/1'); assert.match(index.licence, /Licence Ouverte/);
  const deps = Object.keys(index.departements);
  assert.ok(deps.length >= 80, `${deps.length} départements`); assert.ok(deps.includes('13') && deps.includes('84'));
  assert.ok(!existsSync(path.join(MODULE, 'donnees', 'reseau-pr.json')), 'l’ancien fichier unique est remplacé');
  let places = 0, essais = 0, total = 0;
  for (const d of deps) {
    const f = path.join(dir, `${d}.json`), n = readFileSync(f).length;
    total += n;
    assert.ok(n < 1024 * 1024, `${d} : ${n} octets`); assert.equal(n, index.departements[d].octets, d);
    const ref = JSON.parse(readFileSync(f, 'utf8'));
    assert.equal(ref.format, 'infrabox-reseau-pr/1'); assert.deepEqual(ref.departements, [d]); assert.ok(ref.sections.length > 0, d);
    assert.deepEqual([...new Set(ref.sections.map(x => x.route))].sort(), [...index.departements[d].routes].sort(), d);
    const R = new RPm.Reseau(ref);
    for (const x of ref.sections) {
      assert.ok(x.id.startsWith(`${d}:`), x.id);
      assert.ok(x.c.length >= 2 && x.c.every(p => p.length === 2 && p.every(Number.isFinite)), x.id);
      const prs = [...new Set(x.pr.filter(p => p[2] === x.cote).map(p => p[0]))].sort((a, b) => a - b);
      if (prs.length < 2 || x.cote === 'G' || !['13', '84', '69', '59', '33', '67'].includes(d)) continue;
      essais++;
      const r = R.placer(x.route, [prs[0], 0], [prs[1], 0]);
      if (r.places.length && r.places[0].longueur > 100) places++;
    }
  }
  assert.ok(essais > 50 && places / essais > 0.95, `${places} / ${essais}`);
  assert.ok(total < 20 * 1024 * 1024, `${total} octets en tout`);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /fetch\('donnees\/reseau-pr\/index\.json'\)/); assert.match(app, /donnees\/reseau-pr\/\$\{encodeURIComponent\(d\)\}\.json/);
});
essai('point 3 : projet avec « plan joint », aller-retour ; absent = joint', () => {
  const s = saisiePlan({ plan_joint: false });
  const r = PJ.lireProjet(enJSON(s, 2), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  const d = JSON.parse(enJSON(s, 2)); delete d.saisie.exploitation.plan_joint;
  assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).saisie.exploitation.plan_joint, true);
});

// Point 4 : blocs types d'un règlement de circulation (voies réservées, régulation d'accès, aire de service).
const REGLEMENT_BLOCS = () => {
  const s = clone(FAMILLES['règlement de circulation permanent']);
  for (const b of E.BLOCS_TYPES) assert.ok(E.ajouterBlocType(s.exploitation, b.id) >= 1, b.id);
  const q = s.exploitation.sequences;
  const reg = q.find(x => x.tableau);
  reg.mesures[0].precision = 'n° 0 « Ville-Nord centre »'; reg.mesures[0].pr_de = '3+200';
  reg.mesures[1].precision = 'n° 1 « Ville-Sud »'; reg.mesures[1].pr_de = '6+400'; reg.mesures[1].valeur = 'par feux bicolores';
  for (const m of q.flatMap(x => x.mesures).filter(m => m.type === 'aire')) m.precision = 'de Ville-Fictive';
  return s;
};
essai('point 4 : trois blocs types, une rubrique (article) chacun, régulation en tableau, sans bloquant', () => {
  assert.deepEqual(E.BLOCS_TYPES.map(b => b.id), ['voies-reservees', 'regulation-acces', 'aire-service']);
  const s = REGLEMENT_BLOCS(), a = construireE(s);
  const titres = a.articles.map(x => x.intitule);
  for (const t of ['Limitation des vitesses', 'Transport de matières dangereuses', 'Voies réservées', 'Régulation d’accès', 'Aire de service']) assert.equal(titres.filter(x => x === t).length, 1, t);
  const vr = a.articles.find(x => x.intitule === 'Voies réservées').texte;
  assert.match(vr, /voie réservée à la circulation des véhicules de transport en commun de voyageurs sur la voie de droite/);
  assert.match(vr, /signaux d’affectation de voie/);
  const ra = a.articles.find(x => x.intitule === 'Régulation d’accès');
  const t = ra.blocs.find(b => b.tableau).tableau;
  assert.deepEqual(t.colonnes, ['Bretelle d’accès', 'PR', 'Dispositif']);
  assert.deepEqual(t.lignes, [['n° 0 « Ville-Nord centre »', '3+200', 'par feux tricolores'], ['n° 1 « Ville-Sud »', '6+400', 'par feux bicolores']]);
  assert.match(ra.texte, /présignalisation/);
  assert.match(a.articles.find(x => x.intitule === 'Aire de service').texte, /sur l’aire de Ville-Fictive : vitesse limitée à 30 km\/h sur les voies de l’aire/);
  assert.deepEqual(bloquantsE(s).map(c => c.message), []);
  assert.ok(!proscrit(texteActeE(a)));
  const z = lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
});
essai('point 4 : bretelle ou aire non nommée « à vérifier », catégories manquantes bloquantes ; limite des séquences tenue ; projet relu', () => {
  const s = clone(FAMILLES['règlement de circulation permanent']);
  E.ajouterBlocType(s.exploitation, 'regulation-acces'); E.ajouterBlocType(s.exploitation, 'aire-service'); E.ajouterBlocType(s.exploitation, 'voies-reservees');
  s.exploitation.sequences.find(q => q.mesures.some(m => m.type === 'voie_reservee')).mesures[0].valeur = '';
  const c = controlesE(s);
  assert.ok(c.filter(x => x.niveau === 'à vérifier' && /nommez la bretelle/.test(x.message)).length === 2);
  assert.ok(c.filter(x => x.niveau === 'à vérifier' && /nommez l’aire/.test(x.message)).length === 3);
  assert.ok(c.some(x => x.niveau === 'bloquant' && /catégories de véhicules/.test(x.message)));
  assert.equal(E.ajouterBlocType(s.exploitation, 'inconnu'), 0);
  while (s.exploitation.sequences.length < E.LIMITES_EX.sequences - 1) s.exploitation.sequences.push(E.nouvelleSequence('A00', [mes('vitesse', '', '', 90)]));
  assert.equal(E.ajouterBlocType(s.exploitation, 'voies-reservees'), 1); assert.equal(s.exploitation.sequences.length, E.LIMITES_EX.sequences);
  const r = PJ.lireProjet(enJSON(REGLEMENT_BLOCS(), 4), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(REGLEMENT_BLOCS()));
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /bloc-type:\$\{b\.id\}/); assert.match(app, /E\.ajouterBlocType\(ex, arg\)/);
});

// Point 5 : procédure du convoi exceptionnel en étapes types.
essai('point 5 : le modèle « convoi » propose les étapes types ; article « Procédure de passage » numéroté ; autres modèles sans procédure', () => {
  const s = M.nouvelleSaisie('etat-convoi', { numero: 'X' });
  assert.deepEqual(s.exploitation.procedure.map(e => e.type), E.PROCEDURE_TYPE);
  assert.deepEqual(M.nouvelleSaisie('etat-fermeture', { numero: 'X' }).exploitation.procedure, []);
  const f = clone(FAMILLES['convoi exceptionnel']);
  const a = construireE(f), p = a.articles.find(x => x.intitule === 'Procédure de passage');
  assert.ok(p, 'article');
  assert.ok(a.articles.findIndex(x => x.intitule === 'Procédure de passage') === a.articles.findIndex(x => x.intitule === 'Mesures d’exploitation') + 1);
  const l = p.texte.split('\n');
  assert.equal(l[0], 'Le passage du convoi se déroule selon la procédure suivante :');
  assert.equal(l.length, 1 + E.PROCEDURE_TYPE.length);
  assert.match(l[1], /^1\. Le transporteur prévient le service gestionnaire de la route une heure avant l’arrivée du convoi ;$/);
  assert.match(p.texte, /^4\. La circulation est interrompue dans le sens emprunté par le convoi par le service gestionnaire, pour 20 minutes au plus ;$/m);
  assert.match(p.texte, /^6\. Le convoi franchit l’ouvrage seul, dans l’axe de la chaussée, à 10 km\/h au plus, sans arrêt, accélération ni freinage ;$/m);
  assert.match(l[l.length - 1], /\.$/);
  assert.deepEqual(bloquantsE(f), []);
  // même procédure ailleurs que pour un convoi : ignorée
  const g = clone(FAMILLES.incident); g.exploitation.procedure = E.procedureType();
  assert.ok(!construireE(g).articles.some(x => x.intitule === 'Procédure de passage'));
  // changer de modèle vers le convoi : étapes types si la procédure était vide ; gardée sinon
  assert.equal(M.changerModele(clone(FAMILLES.incident), 'etat-convoi').exploitation.procedure.length, E.PROCEDURE_TYPE.length);
  const h = clone(f); h.exploitation.procedure = [E.nouvelleEtape('meteo')];
  assert.equal(M.changerModele(h, 'etat-convoi').exploitation.procedure.length, 1);
});
essai('point 5 : contrôles des étapes (valeur, texte libre, nom de personne), .docx = acte, projet relu, ancien projet sans procédure', () => {
  const f = clone(FAMILLES['convoi exceptionnel']);
  f.exploitation.procedure.push({ type: 'libre', valeur: '', precision: '' }, { type: 'coupure', valeur: '', precision: '' }, { type: 'libre', valeur: '', precision: 'appel de M. Exemple au poste' });
  const c = controlesE(f);
  const n = E.PROCEDURE_TYPE.length;
  assert.ok(c.some(x => x.id === `etat-etape-${n}` && x.niveau === 'bloquant'));
  assert.ok(c.some(x => x.id === `etat-etape-${n + 1}` && x.niveau === 'bloquant' && /minutes/.test(x.message)));
  assert.ok(c.some(x => x.id.startsWith('etat-personne-procédure') && x.niveau === 'bloquant'));
  const g = clone(FAMILLES['convoi exceptionnel']); g.exploitation.procedure = [];
  assert.ok(controlesE(g).some(x => x.id === 'etat-procedure' && x.niveau === 'information'));
  const a = construireE(FAMILLES['convoi exceptionnel']);
  assert.deepEqual(morceaux(texteDocument(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), 'word/document.xml'))), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
  const s = FAMILLES['convoi exceptionnel'];
  const r = PJ.lireProjet(enJSON(s, 4), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  const d = JSON.parse(enJSON(s, 4)); delete d.saisie.exploitation.procedure;
  assert.deepEqual(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).saisie.exploitation.procedure, []);
  for (const e of [{ type: 'inconnue', valeur: '', precision: '' }, { type: 'coupure', valeur: 'vingt', precision: '' }, { type: 'meteo', valeur: 'x', precision: '' }, { type: 'arret', valeur: '', precision: '', autre: 1 }]) {
    const d2 = JSON.parse(enJSON(s, 4)); d2.saisie.exploitation.procedure = [e];
    assert.equal(PJ.lireProjet(JSON.stringify(d2), { commune: COMMUNE }).ok, false, JSON.stringify(e));
  }
});

// Point 6 : visas « autoroutes » cochés d'office pour une autoroute, décochables.
essai('point 6 : loi de 1955 et décret de 1956 visés d’office sur une autoroute (après le code de la voirie routière), pas sur une route nationale ; décochables ; projet relu', () => {
  const V = s => construireE(s).visas;
  const a = V(FAMILLES.incident);
  const i = a.findIndex(v => /^Vu la loi n° 55-435 du 18 avril 1955 modifiée portant statut des autoroutes ;$/.test(v));
  assert.ok(i > 0); assert.match(a[i - 1], /^Vu le code de la voirie routière/);
  assert.match(a[i + 1], /^Vu le décret n° 56-1425 du 27 décembre 1956 pris pour l’application de la loi n° 55-435/);
  assert.ok(!V(FAMILLES['fermeture de nuit avec déviation']).some(v => /55-435|56-1425/.test(v)), 'route nationale');
  // une autoroute parmi plusieurs routes suffit
  assert.ok(V(saisieEtat('etat-fermeture', { ex: { objet: 'x', routes: [{ route: 'N000', de: '', vers: '' }, { route: 'A00', de: '', vers: '' }], sequences: [seqE('N000', 'deux', [mes('coupure', '1+000', '2+000')])] } })).some(v => /55-435/.test(v)));
  const s = clone(FAMILLES.incident); s.visas.retires = ['etat-1955', 'etat-1956'];
  assert.ok(!V(s).some(v => /55-435|56-1425/.test(v)));
  assert.ok(!controlesE(s).some(c => c.id === 'visas-base'), 'retrait permis sans alerte de visa de base');
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie.visas.retires, ['etat-1955', 'etat-1956']);
  assert.ok(M.visasGeneres(FAMILLES.incident).some(v => v.id === 'etat-1955'), 'proposés dans la liste à cocher de l’étape 5');
});

// Point 7 : nom de l'entreprise au visa de sa demande, exception pour une personne morale seulement.
const demande = (d, ex = {}) => saisieEtat('etat-fermeture', { ex: { objet: 'les travaux d’entretien fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])], demande: { personne_morale: true, raison_sociale: 'Travaux Fictifs', forme: 'SAS', date: '2027-01-04', ...d }, ...ex } });
const bloquantsDemande = s => bloquantsE(s).filter(c => /demande|personne/.test(c.id));
essai('point 7 : personne morale déclarée (raison sociale, forme) : son nom au visa de sa demande, et nulle part ailleurs de lui-même ; sans bloquant', () => {
  const s = demande({}), a = construireE(s);
  assert.ok(a.visas.includes('Vu la demande présentée le 4 janvier 2027 par Travaux Fictifs, société par actions simplifiée ;'));
  const t = texteActeE(a);
  assert.equal(t.split('Travaux Fictifs').length - 1, 1, 'le nom n’apparaît qu’au visa');
  assert.deepEqual(bloquantsE(s).map(c => c.message), []);
  for (const [forme, mot] of [['association', 'association déclarée'], ['EP', 'établissement public'], ['SARL', 'société à responsabilité limitée']])
    assert.match(construireE(demande({ raison_sociale: 'Ensemble Fictif', forme })).visas.join('\n'), new RegExp(`par Ensemble Fictif, ${mot} ;`));
  // le sigle de forme écrit dans la raison sociale ne fait pas prendre « Fictifs SAS » pour « Prénom NOM »
  assert.deepEqual(bloquantsDemande(demande({ raison_sociale: 'Travaux Fictifs SAS' })), []);
  for (const r of ['EIFFELIA Fictive', 'Eiffage-Fictif', 'MICROTRAVAUX Fictifs', 'Groupement Fictif Sud']) assert.deepEqual(bloquantsDemande(demande({ raison_sociale: r })), [], r);
  assert.ok(!construireE(demande({ raison_sociale: '' })).visas.some(v => /Vu la demande présentée/.test(v)));
  // décochable comme tout visa
  const r = demande({}); r.visas.retires = ['etat-demande'];
  assert.ok(!construireE(r).visas.some(v => /Travaux Fictifs/.test(v)));
});
essai('point 7 : jamais une personne physique ni un entrepreneur individuel nommé (case non cochée, EI, micro-entreprise, civilité, Prénom NOM, contact), avec ou sans forme juridique', () => {
  const cas = [
    [{ personne_morale: false }, 'etat-demande-pm'],
    [{ raison_sociale: 'Travaux Fictifs EI' }, 'etat-demande-ei'],
    [{ raison_sociale: 'Travaux Fictifs E.I.' }, 'etat-demande-ei'],
    [{ raison_sociale: 'EIRL Fictive' }, 'etat-demande-ei'],
    [{ raison_sociale: 'Fictif entrepreneur individuel' }, 'etat-demande-ei'],
    [{ raison_sociale: 'Micro-entreprise Fictive' }, 'etat-demande-ei'],
    [{ raison_sociale: 'auto-entrepreneur Fictif' }, 'etat-demande-ei'],
    [{ raison_sociale: 'M. Exemple' }, 'etat-demande-personne'],
    [{ raison_sociale: 'Madame Exemple' }, 'etat-demande-personne'],
    [{ raison_sociale: 'Jean EXEMPLE' }, 'etat-demande-personne'],
    [{ raison_sociale: 'Jean EXEMPLE SARL' }, 'etat-demande-personne'],
    [{ raison_sociale: 'Fictif contact@exemple.test' }, 'etat-demande-contact'],
    [{ date: '2027-02-30' }, 'etat-demande-date'],
  ];
  // décision du 18/12/2026 : forme juridique facultative ; chaque refus tient encore sans elle
  for (const [d0, id] of cas) for (const d of [d0, { ...d0, forme: '' }]) {
    const c = bloquantsE(demande(d));
    assert.ok(c.some(x => x.id === id), `${JSON.stringify(d)} → ${id} attendu (${c.map(x => x.id).join(', ')})`);
    assert.ok(!Ctl.telechargeable(controlesE(demande(d)), true), `${JSON.stringify(d)} : ni PDF ni .docx`);
  }
  // une raison sociale permise pour une personne morale « Prénom NOM » reste refusée : prudence voulue
  for (const forme of ['SA', '']) assert.ok(bloquantsE(demande({ raison_sociale: 'Marie EXEMPLE et Fils', forme })).some(x => x.id === 'etat-demande-personne'), forme);
});
essai('décision 2 : forme juridique facultative : visa sans forme, information seulement, aucun bloquant ; sigle dans la raison sociale ; projet relu', () => {
  const s = demande({ forme: '' }), a = construireE(s);
  assert.ok(a.visas.includes('Vu la demande présentée le 4 janvier 2027 par Travaux Fictifs ;'), a.visas.join('\n'));
  assert.deepEqual(bloquantsE(s).map(c => c.message), []);
  assert.ok(controlesE(s).some(c => c.id === 'etat-demande-forme' && c.niveau === 'information'));
  assert.ok(Ctl.telechargeable(controlesE(s), true));
  assert.deepEqual(bloquantsDemande(demande({ forme: '', raison_sociale: 'Travaux Fictifs SAS' })), []);
  for (const r of ['EIFFELIA Fictive', 'Groupement Fictif Sud', 'Association Fictive des Usagers']) assert.deepEqual(bloquantsDemande(demande({ forme: '', raison_sociale: r })), [], r);
  assert.ok(!controlesE(demande({})).some(c => c.id === 'etat-demande-forme'), 'forme donnée : rien');
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.equal(r.saisie.exploitation.demande.forme, '');
  assert.match(readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8'), /'Forme juridique \(facultatif\)'/);
});
// Modifié le 22/12/2026 (lot « fond ») : décision de l'utilisateur, une raison sociale (personne morale) est permise dans
// l'objet, les considérants, les mesures et les intervenants ; seule une personne physique reste refusée, partout.
essai('point 7 (revu le 22/12/2026) : une raison sociale est permise partout ; une personne physique reste refusée partout', () => {
  const permis = [
    s => { s.exploitation.objet = 'les travaux de la société Travaux Fictifs'; },
    s => { s.visas.libres = ['Vu la demande de la société Travaux Fictifs ;']; },
    s => { s.considerants.ajoutes = ['Considérant la demande de l’entreprise Travaux Fictifs ;']; },
    s => { s.exploitation.deviation = 'Déviation balisée par la société Travaux Fictifs.'; },
  ];
  for (const f of permis) { const s = demande({}); f(s); assert.deepEqual(bloquantsE(s).map(c => c.id), [], f.toString()); }
  const refuses = [
    s => { s.exploitation.information = 'Information assurée par M. Exemple.'; },
    s => { s.visas.libres = ['Vu la demande de Jean EXEMPLE ;']; },
    s => { s.considerants.ajoutes = ['Considérant la demande de Madame Exemple ;']; },
    s => { s.exploitation.objet = 'les travaux de Fictif EI'; },
  ];
  for (const f of refuses) {
    const s = demande({}); f(s);
    assert.ok(bloquantsE(s).some(c => /personne/.test(c.id) && !c.id.startsWith('etat-demande')), f.toString());
  }
  // sans case cochée ni nom : le visa ajouté sans nom passe, comme avant
  const s = demande({ raison_sociale: '', personne_morale: false, forme: '' }); s.visas.libres = ['Vu la demande de l’entreprise chargée des travaux ;'];
  assert.deepEqual(bloquantsE(s).map(c => c.message), []);
});
essai('point 7 : projet relu (aller-retour) ; forme inconnue, champ en trop ou raison sociale trop longue refusés ; ancien projet sans demande', () => {
  const s = demande({});
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  for (const f of [d => { d.forme = 'EI'; }, d => { d.nom = 'x'; }, d => { d.raison_sociale = 'x'.repeat(E.LIMITES_EX.court + 1); }, d => { d.personne_morale = 'oui'; }]) {
    const j = JSON.parse(enJSON(s, 5)); f(j.saisie.exploitation.demande);
    assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false, f.toString());
  }
  const j = JSON.parse(enJSON(s, 5)); delete j.saisie.exploitation.demande;
  assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).saisie.exploitation.demande.raison_sociale, '');
  assert.ok(!Object.keys(E.FORMES_PM).some(k => /^E\.?I/.test(k)), 'aucune forme d’entreprise individuelle');
});

// Point 8 : gamme et classe des panneaux, dans l'article « Signalisation ».
essai('point 8 : gamme et classe écrites dans l’article Signalisation, rien sans elles ; information sur autoroute ; projet relu, valeurs inconnues refusées', () => {
  const sig = s => construireE(s).articles.find(x => x.intitule === 'Signalisation').texte;
  const s = clone(FAMILLES.incident);
  assert.ok(!/gamme|classe/.test(sig(s)));
  assert.ok(controlesE(s).some(c => c.id === 'etat-gamme' && c.niveau === 'information') === (s.type === 'temporaire'));
  s.exploitation.gamme = 'grande'; s.exploitation.classe = 'classe-2';
  assert.match(sig(s), /Les panneaux de signalisation( temporaire)? sont de la grande gamme et rétroréfléchissants de classe 2\.$/);
  assert.ok(!controlesE(s).some(c => c.id === 'etat-gamme'));
  const g = clone(s); g.exploitation.classe = '';
  assert.match(sig(g), /sont de la grande gamme\.$/);
  const c = clone(s); c.exploitation.gamme = '';
  assert.match(sig(c), /sont rétroréfléchissants de classe 2\.$/);
  assert.deepEqual(Object.keys(E.GAMMES), ['petite', 'normale', 'grande', 'tres-grande']);
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  for (const [k, v] of [['gamme', 'immense'], ['classe', 'classe-3']]) {
    const j = JSON.parse(enJSON(s, 5)); j.saisie.exploitation[k] = v;
    assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false, k);
  }
  const j = JSON.parse(enJSON(s, 5)); delete j.saisie.exploitation.gamme; delete j.saisie.exploitation.classe;
  assert.ok(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok);
  const a = construireE(s);
  assert.deepEqual(morceaux(texteDocument(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), 'word/document.xml'))), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
});

// Point 9 : gabarit court (formulaire) en cinq articles.
essai('point 9 : gabarit court : cinq articles pour chaque famille, aucun texte perdu ni ajouté, tableaux gardés ; sans bloquant nouveau', () => {
  const TITRES = ['Objet et période', 'Mesures', 'Signalisation', 'Opposabilité et recours', 'Exécution et diffusion'];
  const familles = { ...FAMILLES, 'règlement avec blocs types': REGLEMENT_BLOCS() };
  for (const [nom, f] of Object.entries(familles)) {
    const s = clone(f); s.exploitation.responsabilite = true; s.exploitation.tableaux_intervenants = nom === 'incident';
    const long = construireE(s);
    s.exploitation.formulaire = true;
    const court = construireE(s);
    assert.deepEqual(court.articles.map(a => a.intitule), TITRES, nom);
    // mêmes textes (à l'intitulé de reprise et au renvoi d'article près)
    const mots = a => a.articles.map(x => x.texte).join('\n').replace(/prévue (à l’article \d+|à l’article 1er|au présent article)/g, '').split(/\s+/).filter(Boolean).sort();
    const sansTetes = court.articles.map(x => x.texte).join('\n').split('\n').map(l => { const t = long.articles.find(x => l.startsWith(`${x.intitule} : `)); return t ? l.slice(t.intitule.length + 3) : l; }).join('\n');
    for (const a of long.articles) for (const l of a.texte.split('\n')) assert.ok(sansTetes.includes(l.replace(/prévue à l’article (\d+|1er)/, 'prévue au présent article')), `${nom} : « ${l.slice(0, 60)} » perdu`);
    assert.ok(mots(court).length >= mots(long).length, nom);
    assert.match(court.articles[2].texte, /^La mise en place/, `${nom} : la signalisation ouvre l’article 3`);
    assert.match(court.articles[2].texte, /prévue au présent article/, nom);
    assert.equal(court.articles.filter(x => x.blocs).length > 0, long.articles.some(x => x.blocs), `${nom} : tableaux`);
    assert.deepEqual(bloquantsE(s).map(c => c.id), bloquantsE({ ...s, exploitation: { ...s.exploitation, formulaire: false } }).map(c => c.id), nom);
    const z = lireZip(D.docxDeLActe(court, { date: DATE_DOCX })), doc = partie(z, 'word/document.xml');
    xmlBienForme(doc);
    assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(court), { image: false })), nom);
  }
});
essai('point 9 : sans le gabarit, le renvoi à la signalisation garde son numéro ; reprises titrées (« Déviation : ») ; projet relu', () => {
  const s = clone(FAMILLES['fermeture de nuit avec déviation']); s.exploitation.responsabilite = true;
  const a = construireE(s), i = a.articles.findIndex(x => x.intitule === 'Signalisation') + 1;
  assert.match(a.articles.find(x => x.intitule === 'Responsabilité').texte, new RegExp(`prévue à l’article ${i} et`));
  assert.ok(!texteActeE(a).includes('\u0000'));
  s.exploitation.formulaire = true;
  const c = construireE(s);
  assert.match(c.articles[1].texte, /^Déviation : /m);
  assert.ok(!texteActeE(c).includes('\u0000'));
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.equal(r.saisie.exploitation.formulaire, true);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /data-ex="formulaire"/);
});

// Point 10 : report en cas d'intempéries.
essai('point 10 : article « Report en cas d’intempéries » (date limite, aléas, qui décide) ; rien sans la case ni pour un arrêté permanent', () => {
  const s = clone(FAMILLES['fermeture de nuit avec déviation']);
  assert.ok(!construireE(s).articles.some(x => /Report/.test(x.intitule)));
  const fin = s.periode.fin;
  s.exploitation.report = { actif: true, jusqu_au: '2027-12-31', aleas: false, decision: '' };
  assert.ok(fin < '2027-12-31');
  const a = construireE(s), r = a.articles.find(x => x.intitule === 'Report en cas d’intempéries');
  assert.ok(r);
  assert.equal(r.texte, 'En cas de conditions météorologiques défavorables empêchant la réalisation de l’opération aux dates prévues, les mesures du présent arrêté peuvent être reportées, dans les mêmes conditions de lieu et d’horaires, jusqu’au 31 décembre 2027 au plus tard. Le report est décidé par le service gestionnaire de la route, qui en informe sans délai les destinataires du présent arrêté.');
  s.exploitation.report.aleas = true; s.exploitation.report.decision = 'le district fictif';
  assert.match(construireE(s).articles.find(x => x.intitule === 'Report en cas d’intempéries').texte, /défavorables ou d’aléa de chantier empêchant.*décidé par le district fictif,/);
  const p = clone(FAMILLES['règlement de circulation permanent']); p.exploitation.report = { actif: true, jusqu_au: '2027-12-31', aleas: false, decision: '' };
  assert.ok(!construireE(p).articles.some(x => /Report/.test(x.intitule)));
  assert.ok(controlesE(p).some(c => c.id === 'etat-report-permanent'));
  // formulaire : dans l'article « Mesures »
  s.exploitation.formulaire = true;
  assert.match(construireE(s).articles[1].texte, /^Report en cas d’intempéries : En cas de conditions/m);
});
essai('point 10 : la période couvre le report : date limite absente (bloquant), avant ou à la fin (bloquant), très lointaine (à vérifier) ; jours précis ; nom refusé ; projet relu', () => {
  const avec = (jusqu_au, f = FAMILLES['fermeture de nuit avec déviation']) => { const s = clone(f); s.exploitation.report = { actif: true, jusqu_au, aleas: false, decision: '' }; return s; };
  const fin = FAMILLES['fermeture de nuit avec déviation'].periode.fin;
  const plus = n => { const d = new Date(`${fin}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  assert.ok(bloquantsE(avec('')).some(c => c.id === 'etat-report-date'));
  assert.ok(bloquantsE(avec(fin)).some(c => c.id === 'etat-report-ordre'));
  assert.ok(bloquantsE(avec(plus(-3))).some(c => c.id === 'etat-report-ordre'));
  assert.deepEqual(bloquantsE(avec(plus(14))).map(c => c.message), []);
  assert.ok(!controlesE(avec(plus(14))).some(c => /etat-report/.test(c.id)));
  assert.ok(controlesE(avec(plus(120))).some(c => c.id === 'etat-report-long' && c.niveau === 'à vérifier'));
  const j = avec(plus(1)); j.periode = { ...j.periode, mode: 'jours', dates: [plus(-5), plus(3)] };
  assert.ok(bloquantsE(j).some(c => c.id === 'etat-report-ordre'), 'jours précis : comparé au dernier jour');
  const n = avec(plus(10)); n.exploitation.report.decision = 'M. Exemple';
  assert.ok(bloquantsE(n).some(c => /personne/.test(c.id)));
  const s = avec(plus(10)); s.exploitation.report.aleas = true; s.exploitation.report.decision = 'le district fictif';
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  const d = JSON.parse(enJSON(s, 5)); d.saisie.exploitation.report.jusqu_au = '31/12/2027';
  assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).ok, false);
  const a = construireE(s);
  assert.deepEqual(morceaux(texteDocument(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), 'word/document.xml'))), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
});

// Point 11 : routes à grande circulation (déclarées) et cohérence avec les arrêtés du réseau chargés.
essai('point 11 : route à grande circulation déclarée : visa du décret n° 2009-615 et considérant ; rien sinon ; route retirée, plus rien ; projet relu', () => {
  const s = clone(FAMILLES.incident);
  assert.ok(!construireE(s).visas.some(v => /2009-615/.test(v)));
  s.exploitation.rgc = ['A00'];
  const a = construireE(s);
  assert.ok(a.visas.includes('Vu le décret n° 2009-615 du 3 juin 2009 modifié fixant la liste des routes à grande circulation ;'));
  assert.ok(a.considerants.includes('Considérant que l’autoroute A00 est classée route à grande circulation ;'));
  const d = clone(s); d.exploitation.routes = [{ route: 'A00', de: '', vers: '' }, { route: 'N000', de: '', vers: '' }]; d.exploitation.rgc = ['A00', 'N000', 'A99'];
  assert.ok(construireE(d).considerants.includes('Considérant que l’autoroute A00 et la route nationale 000 sont classées routes à grande circulation ;'));
  const r = clone(s); r.exploitation.routes = [{ route: 'A01', de: '', vers: '' }];
  assert.ok(!construireE(r).visas.some(v => /2009-615/.test(v)), 'route déclarée retirée de la liste');
  const p = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(p.ok, (p.erreurs || []).join(' | ')); assert.deepEqual(p.saisie.exploitation.rgc, ['A00']);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /data-ex-rgc=/); assert.match(app, /id="arretes-reseau"/); assert.match(app, /arretesReseau: ARRETES_RESEAU/);
});
const avecNumero = (s, n) => Object.assign(s, { numero: n });
const RESEAU_A = () => avecNumero(saisieEtat('etat-fermeture', { periode: { debut: '2027-03-01', heure_debut: '21:00', fin: '2027-03-05', heure_fin: '06:00' },
  ex: { objet: 'des travaux fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500'), mes('vitesse', '8+000', '10+000', 70)])] } }), 'R-1');
const RESEAU_B = (o = {}) => avecNumero(saisieEtat('etat-chantier', { periode: { debut: '2027-03-04', heure_debut: '08:00', fin: '2027-04-30', heure_fin: '18:00', ...(o.periode || {}) },
  ex: { objet: 'un autre chantier fictif', sequences: [seqE(o.route || 'A00', o.sens || '1', [mes('vitesse', o.de || '9+000', o.a || '11+000', 90)])] } }), 'R-2');
const ctlReseau = (s, autres) => Ctl.controler(s, construireE(s), { aujourdhui: JOUR_E, commune: COMMUNE, arretesReseau: autres.map(saisie => ({ saisie })) });
essai('point 11 : recoupement sur la même route, PR, sens et période ; vitesses différentes ; aucun hors route, PR, sens ou période ; même n°', () => {
  const r = Ctl.recoupementsReseau(RESEAU_A(), [{ saisie: RESEAU_B() }]);
  assert.equal(r.recoupements.length, 1);
  assert.deepEqual(r.recoupements[0].lieux, ['A00, PR 10+000 → 11+000', 'A00, PR 9+000 → 10+000']);
  assert.deepEqual(r.recoupements[0].valeurs, ['limitation de vitesse : 70 ici, 90 dans l’autre']);
  const c = ctlReseau(RESEAU_A(), [RESEAU_B()]);
  assert.ok(c.some(x => x.id === 'etat-reseau-0' && x.niveau === 'à vérifier' && /l’arrêté n° R-2/.test(x.message) && /valeurs différentes/.test(x.message)));
  assert.ok(!c.some(x => x.id === 'etat-coherence'));
  for (const o of [{ route: 'A01' }, { de: '13+000', a: '14+000' }, { periode: { debut: '2027-03-06', fin: '2027-04-30' } }]) {
    assert.equal(Ctl.recoupementsReseau(RESEAU_A(), [{ saisie: RESEAU_B(o) }]).recoupements.length, 0, JSON.stringify(o));
  }
  // sens opposés : la séquence du premier arrêté en sens 2 ne croise pas le sens 1 de l'autre
  const a2 = RESEAU_A(); a2.exploitation.sequences[0].sens = '2';
  assert.equal(Ctl.recoupementsReseau(a2, [{ saisie: RESEAU_B() }]).recoupements.length, 0);
  // le report en cas d'intempéries allonge la période comparée
  const a3 = RESEAU_A(); a3.periode.fin = '2027-03-02'; assert.equal(Ctl.recoupementsReseau(a3, [{ saisie: RESEAU_B() }]).recoupements.length, 0);
  a3.exploitation.report = { actif: true, jusqu_au: '2027-03-10', aleas: false, decision: '' };
  assert.equal(Ctl.recoupementsReseau(a3, [{ saisie: RESEAU_B() }]).recoupements.length, 1);
  // permanent contre temporaire : le permanent couvre toute période après sa date d'effet
  const p = avecNumero(saisieEtat('etat-reglement', { type: 'permanent', ex: { sequences: [seqE('A00', 'deux', [mes('vitesse', '10+500', '10+800', 110)])] } }), 'R-3');
  assert.deepEqual(Ctl.recoupementsReseau(p, [{ saisie: RESEAU_B() }]).recoupements[0]?.lieux, ['A00, PR 10+500 → 10+800']);
  // même n° : signalé, pas de recoupement compté avec lui-même
  const m = ctlReseau(RESEAU_A(), [RESEAU_A()]);
  assert.ok(m.some(x => x.id === 'etat-reseau-numero-0' && x.niveau === 'à vérifier'));
  assert.ok(!m.some(x => x.id === 'etat-reseau-0'));
  assert.ok(ctlReseau(RESEAU_A(), [RESEAU_B({ route: 'A01' })]).some(x => x.id === 'etat-reseau-ok' && x.niveau === 'information'));
  // les projets chargés n'ajoutent aucun bloquant
  assert.deepEqual(ctlReseau(RESEAU_A(), [RESEAU_B(), RESEAU_A()]).filter(x => x.niveau === 'bloquant').map(x => x.id), bloquantsE(RESEAU_A()).map(x => x.id));
});

// ============================================================================================================
titre('11. Points restants tranchés par l’utilisateur (18/12/2026)');
// Décision 1 : routes à grande circulation d'après les listes départementales publiées (data.gouv.fr, Licence Ouverte),
// chargées par département ; là où rien n'est publié, la case manuelle reste et la page le dit.
const RGm = await imp('rgc.mjs'), DPm = await imp('departements.mjs');
// Lot fictif du département « 00 » (codes réels exigés par la page : on prend 2A pour l'essai d'index) : A00 classée
// de 43,00 à 43,05 seulement (5 km au nord du PR 0), N000 classée, D00 classée.
const LOT_F = { format: 'infrabox-rgc/1', departement: '2A', source: { titre: 'Lot fictif', organisation: 'DDT fictive', page: 'https://www.data.gouv.fr/datasets/fictif/', licence: 'Licence Ouverte 2.0 (Etalab)', mis_a_jour: '2026-01-31' },
  extrait_le: '2026-12-18', routes: { A00: [ligneNord(5, 43, 5)], 'RN 0': [ligneNord(5.3, 43, 2)], D00: [ligneNord(5.4, 43, 1)] } };
const INDEX_F = { format: 'infrabox-rgc-index/1', departements: { '2A': { titre: 'Lot fictif' } }, ecartes: {} };
const lotsF = () => new Map([['2A', RGm.lireLot(LOT_F)]]);
essai('décision 1 : numéros de route normalisés ; lot lu (format, routes) ; statuts : sans département, sans liste, en attente, classée, en partie, hors section, absente', () => {
  assert.equal(RGm.normeRoute('A 7'), 'A7'); assert.equal(RGm.normeRoute('RN007'), 'N7'); assert.equal(RGm.normeRoute('rd 973 a'), 'D973A'); assert.equal(RGm.normeRoute('Bretelle A7'), '');
  assert.equal(RGm.lireLot({ ...LOT_F, format: 'autre' }), null);
  const lot = RGm.lireLot(LOT_F);
  assert.deepEqual([...lot.routes.keys()], ['A0', 'N0', 'D0']);  // « A00 » fictive : zéros de tête retirés comme partout
  const st = (route, o = {}) => RGm.statutRoute(route, { deps: ['2A'], index: INDEX_F, lots: lotsF(), ...o }).statut;
  assert.equal(st('A00', { deps: [] }), 'sans-departement');
  assert.equal(st('A00', { index: null }), 'index-absent');
  assert.equal(st('A00', { deps: ['13'] }), 'sans-liste');
  assert.equal(st('A00', { lots: new Map([['2A', 'en cours']]) }), 'en-attente');
  assert.equal(st('A00', { lots: new Map([['2A', 'echec']]) }), 'index-absent');
  assert.equal(st('A00'), 'classee', 'sans section placée : la route de la liste est proposée');
  assert.equal(st('N 0'), 'classee'); assert.equal(st('A01'), 'absente');
  // section placée par ses PR (référentiel fictif du point 3 : A00 plein nord, PR tous les 1 000 m)
  const g = (a, b) => [RESEAU_F.placer('A00', [a, 0], [b, 0]).places[0].geom];
  assert.equal(st('A00', { geoms: g(1, 4) }), 'classee');
  const partie = RGm.statutRoute('A00', { deps: ['2A'], index: INDEX_F, lots: lotsF(), geoms: g(3, 8) });
  assert.equal(partie.statut, 'en-partie'); assert.ok(partie.part > 0.35 && partie.part < 0.55, String(partie.part));
  assert.equal(st('A00', { geoms: g(7, 10) }), 'hors-section');
  // lot sans aucune autoroute ni route nationale : il ne dit rien d'une A ou d'une N (déclaration manuelle)
  const dep = RGm.lireLot({ ...LOT_F, routes: { D00: [ligneNord(5.4, 43, 1)] } });
  const nc = RGm.statutRoute('A00', { deps: ['2A'], index: INDEX_F, lots: new Map([['2A', dep]]) });
  assert.equal(nc.statut, 'non-couverte'); assert.match(RGm.texteStatut(nc), /ne porte que des routes départementales : à déclarer/);
  assert.ok(RGm.controlesRGC({ rgc: [] }, new Map([['A00', nc]])).some(([id, n]) => id === 'rgc-non-couverte-A00' && n === 'information'));
  assert.equal(RGm.statutRoute('D00', { deps: ['2A'], index: INDEX_F, lots: new Map([['2A', dep]]) }).statut, 'classee');
  // deux départements, l'un sans liste : la liste de l'autre suffit
  assert.equal(st('A00', { deps: ['13', '2A'] }), 'classee');
});
essai('décision 1 : proposition cochée d’office, décochage gardé (rgc_non) ; contrôles : absente, hors section, en partie, décochée, sans liste, sans département ; acte', () => {
  const s = clone(FAMILLES.incident);
  s.exploitation.routes = [{ route: 'A00', de: '', vers: '' }, { route: 'A01', de: '', vers: '' }];
  s.exploitation.departements = ['2A'];
  const statuts = new Map(['A00', 'A01'].map(r => [r, RGm.statutRoute(r, { deps: ['2A'], index: INDEX_F, lots: lotsF() })]));
  s.exploitation.rgc = RGm.proposerRGC(s.exploitation, statuts);
  assert.deepEqual(s.exploitation.rgc, ['A00']);
  assert.ok(construireE(s).considerants.includes('Considérant que l’autoroute A00 est classée route à grande circulation ;'));
  // décochée par le service : la proposition ne la recoche pas, un point « à vérifier » le rappelle
  const d = clone(s); d.exploitation.rgc = []; d.exploitation.rgc_non = ['A00'];
  assert.deepEqual(RGm.proposerRGC(d.exploitation, statuts), []);
  const cd = Ctl.controler(d, construireE(d), { aujourdhui: JOUR_E, statutsRGC: statuts });
  assert.ok(cd.some(c => c.id === 'rgc-decochee-A00' && c.niveau === 'à vérifier'));
  // cochée à la main mais absente de la liste
  const m = clone(s); m.exploitation.rgc = ['A00', 'A01'];
  const cm = Ctl.controler(m, construireE(m), { aujourdhui: JOUR_E, statutsRGC: statuts });
  assert.ok(cm.some(c => c.id === 'rgc-absente-A01' && c.niveau === 'à vérifier' && /2009-615/.test(c.message)));
  assert.ok(!cm.some(c => c.id.startsWith('rgc-') && c.niveau === 'bloquant'));
  // en partie, hors section
  const g = (a, b) => [RESEAU_F.placer('A00', [a, 0], [b, 0]).places[0].geom];
  const sp = new Map([['A00', RGm.statutRoute('A00', { deps: ['2A'], index: INDEX_F, lots: lotsF(), geoms: g(3, 8) })]]);
  assert.deepEqual(RGm.proposerRGC({ rgc: [], rgc_non: [] }, sp), [], 'en partie : pas cochée d’office');
  assert.ok(RGm.controlesRGC({ rgc: [] }, sp).some(([id, n]) => id === 'rgc-partie-A00' && n === 'à vérifier'));
  const sh = new Map([['A00', RGm.statutRoute('A00', { deps: ['2A'], index: INDEX_F, lots: lotsF(), geoms: g(7, 10) })]]);
  assert.ok(RGm.controlesRGC({ rgc: ['A00'] }, sh).some(([id]) => id === 'rgc-hors-A00'));
  // sans liste (Bouches-du-Rhône) : information, la case reste manuelle et la page le dit
  const sl = new Map([['A00', RGm.statutRoute('A00', { deps: ['13'], index: INDEX_F, lots: lotsF() })]]);
  assert.deepEqual(RGm.proposerRGC({ rgc: [], rgc_non: [] }, sl), []);
  assert.ok(RGm.controlesRGC({ rgc: [] }, sl).some(([id, n, , t]) => id === 'rgc-sans-liste' && n === 'information' && /Bouches-du-Rhône/.test(t)));
  assert.match(RGm.texteStatut(sl.get('A00')), /aucune liste publiée sur data\.gouv\.fr pour le département Bouches-du-Rhône \(13\) : à déclarer/);
  const sd = new Map([['A00', RGm.statutRoute('A00', { deps: [], index: INDEX_F, lots: lotsF() })]]);
  assert.ok(RGm.controlesRGC({ rgc: [] }, sd).some(([id]) => id === 'rgc-departement'));
  for (const x of [...statuts.values(), sp.get('A00'), sh.get('A00'), sl.get('A00'), sd.get('A00')]) assert.ok(!proscrit(RGm.texteStatut(x)), RGm.texteStatut(x));
});
essai('décision 1 : listes réelles (donnees/rgc) : index, un fichier par département couvert, < 1 Mo, Licence Ouverte, format ; rien pour les Bouches-du-Rhône ; page et projet', () => {
  const dir = path.join(MODULE, 'donnees', 'rgc'), index = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8'));
  assert.equal(index.format, 'infrabox-rgc-index/1');
  const deps = Object.keys(index.departements);
  assert.ok(deps.length >= 15, `${deps.length} départements`);
  assert.ok(!deps.includes('13'), 'Bouches-du-Rhône : aucun lot publié au 18/12/2026');
  for (const d of deps) {
    assert.ok(DPm.estDepartement(d), d);
    const f = path.join(dir, `${d}.json`), lot = RGm.lireLot(JSON.parse(readFileSync(f, 'utf8')));
    assert.ok(lot && lot.departement === d && lot.routes.size > 0, d);
    assert.ok(readFileSync(f).length < 1024 * 1024, `${d} : ${readFileSync(f).length} octets`);
    assert.match(lot.source.licence, /^Licence Ouverte/); assert.match(lot.source.page, /^https:\/\/www\.data\.gouv\.fr\//);
  }
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /donnees\/rgc\/index\.json/); assert.match(app, /data-ex-dep-ajout/); assert.match(app, /statutsRGC: statuts/);
  // projet : départements et refus gardés ; département inconnu refusé ; projet sans ces champs repris
  const s = clone(FAMILLES.incident); s.exploitation.departements = ['84', '2A']; s.exploitation.rgc_non = ['A00'];
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie.exploitation.departements, ['84', '2A']); assert.deepEqual(r.saisie.exploitation.rgc_non, ['A00']);
  const x = JSON.parse(enJSON(s, 5)); x.saisie.exploitation.departements = ['99'];
  assert.equal(PJ.lireProjet(JSON.stringify(x), { commune: COMMUNE }).ok, false);
  const v = JSON.parse(enJSON(s, 5)); delete v.saisie.exploitation.departements; delete v.saisie.exploitation.rgc_non;
  const rv = PJ.lireProjet(JSON.stringify(v), { commune: COMMUNE });
  assert.ok(rv.ok, (rv.erreurs || []).join(' | ')); assert.deepEqual(rv.saisie.exploitation.departements, []);
});

// Décision 3 : « fermeture d'une bretelle d'accès » ; et les sept identifiants d'avant le 23/12/2026, joints ensemble, se rouvrent.
essai('décision 3 : schéma « fermeture d’une bretelle d’accès » : SVG autonome dessiné ici, proposé pour une bretelle d’accès (pas pour une sortie seule), joint, .docx à 7 images, projet', () => {
  assert.equal(SR.MAX_SCHEMAS_LUS, 7);
  const svg = SR.svgSchemaRoute('bretelle-acces');
  xmlBienForme(svg); assert.ok(!/\sid=|href|<image|url\(|NaN|undefined/.test(svg));
  assert.match(svg, /K2/); assert.match(svg, /Schéma de principe InfraCarto, sans échelle/);
  const avecBretelle = v => ({ sequences: [{ mesures: [{ type: 'bretelle', valeur: v }] }] });
  assert.deepEqual(SR.schemasRouteProposes(avecBretelle('d’accès')), ['bretelle-acces']);
  assert.deepEqual(SR.schemasRouteProposes(avecBretelle('de sortie')), ['bretelle-sortie']);
  assert.deepEqual(SR.schemasRouteProposes(avecBretelle('d’entrée et de sortie')), ['bretelle-sortie', 'bretelle-acces']);
  const s = SCHEMAS_FAMILLE(); s.exploitation.schemas_joints = SEPT.slice();
  const a = construireE(s), k = A.contenuActe(a);
  assert.deepEqual(k.annexe_schemas.schemas.map(y => y.id), SEPT);
  const imgs = SEPT.map(() => ({ png: petitPNG(), largeur: 720, hauteur: 1200 }));
  const z = lireZip(D.docxDeLActe(a, { schemas: imgs, date: DATE_DOCX })), doc = partie(z, 'word/document.xml');
  xmlBienForme(doc); assert.equal((doc.match(/<w:drawing>/g) || []).length, 7);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(k, { image: true })));
  const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie.exploitation.schemas_joints, SEPT);
  assert.deepEqual(bloquantsE(s), []);
});

// Décision 4 : modèle pour modifier les articles d'un règlement existant (arrêté modificatif).
const MODIF = (mods, o = {}) => {
  const s = saisieEtat('etat-modificatif', { type: 'permanent', signataire: 'etat-directeur', ex: { routes: [{ route: 'N000', de: 'Ville-Nord', vers: 'Ville-Sud' }], pr_de: '', pr_a: '' } });
  s.exploitation.modificatif = { autorite: 'préfectoral', numero: 'FIC-2020-001', date: '2020-03-12', objet: 'réglementation de la circulation sur la route nationale 000', modifications: mods, ...o };
  return s;
};
const mod = (operation, article, texte = '', ancien = '') => ({ ...E.nouvelleModification(operation), article, texte, ancien });
essai('décision 4 : arrêté modificatif : intitulé, visa de l’arrêté modifié, considérant, un article par modification (remplacer, compléter, mots, insérer, abroger), autres dispositions inchangées', () => {
  const s = MODIF([mod('remplace', '3', 'La vitesse est limitée à 90 km/h entre les PR 10+000 et 12+000.'), mod('complete', '1er', 'Ces dispositions s’appliquent aussi aux bretelles.'),
    mod('mots', '4', '90 km/h', '110 km/h'), mod('insere', '5', 'Le stationnement sur la bande d’arrêt d’urgence est interdit.'), mod('abroge', '6')]);
  const a = construireE(s);
  assert.equal(a.intitule, 'Arrêté modifiant l’arrêté préfectoral n° FIC-2020-001 du 12 mars 2020 portant réglementation de la circulation sur la route nationale 000');
  assert.ok(a.visas.includes('Vu l’arrêté préfectoral n° FIC-2020-001 du 12 mars 2020 portant réglementation de la circulation sur la route nationale 000 ;'));
  assert.match(a.considerants[0], /^Considérant qu’il y a lieu de modifier l’arrêté préfectoral n° FIC-2020-001 du 12 mars 2020, afin d’adapter les règles de circulation sur la route nationale 000/);
  const t = a.articles.map(x => x.intitule);
  assert.deepEqual(t.slice(0, 6), ['Modification de l’article 3', 'Modification de l’article 1er', 'Modification de l’article 4', 'Modification de l’article 5', 'Modification de l’article 6', 'Autres dispositions']);
  const x = a.articles.map(y => y.texte), ref = 'l’arrêté préfectoral n° FIC-2020-001 du 12 mars 2020 susvisé';
  assert.equal(x[0], `L’article 3 de ${ref} est remplacé par les dispositions suivantes :\n« Article 3 – La vitesse est limitée à 90 km/h entre les PR 10+000 et 12+000. »`);
  assert.equal(x[1], `L’article 1er de ${ref} est complété par un alinéa ainsi rédigé :\n« Ces dispositions s’appliquent aussi aux bretelles. »`);
  assert.equal(x[2], `À l’article 4 de ${ref}, les mots : « 110 km/h » sont remplacés par les mots : « 90 km/h ».`);
  assert.equal(x[3], `Après l’article 5 de ${ref}, il est inséré un article 5 bis ainsi rédigé :\n« Article 5 bis – Le stationnement sur la bande d’arrêt d’urgence est interdit. »`);
  assert.equal(x[4], `L’article 6 de ${ref} est abrogé.`);
  assert.equal(x[5], `Les autres dispositions de ${ref} demeurent inchangées.`);
  assert.ok(!t.includes('Champ d’application') && !t.includes('Réglementation') && !t.includes('Mesures d’exploitation'));
  assert.ok(t.includes('Opposabilité et recours') && t.includes('Exécution et diffusion'));
  assert.deepEqual(bloquantsE(s).map(c => c.message), []);
  // avec des mesures à PR : article « Réglementation » après les modifications
  const r = clone(s); r.exploitation.sequences = [seqE('N000', '1', [mes('vitesse', '10+000', '12+000', 90)])];
  assert.deepEqual(construireE(r).articles.map(y => y.intitule).slice(5, 7), ['Réglementation', 'Autres dispositions']);
  // gabarit court : cinq articles, rien de perdu
  const f = clone(s); f.exploitation.formulaire = true;
  const af = construireE(f);
  assert.equal(af.articles.length, 5);
  for (const l of x.slice(0, 6)) assert.ok(af.articles[1].texte.includes(l.split('\n').pop()), l);
  // .docx = acte
  assert.deepEqual(morceaux(texteDocument(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), 'word/document.xml'))), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
});
essai('décision 4 : contrôles du modificatif (date, aucune modification, n° d’article, texte, mots, doublon, objet ; noms de personnes) ; projet relu, fichiers trafiqués refusés ; changement de modèle', () => {
  const ids = s => bloquantsE(s).map(c => c.id);
  assert.ok(ids(MODIF([mod('abroge', '6')], { date: '' })).includes('etat-modif-date'));
  assert.ok(ids(MODIF([])).includes('etat-modif-vide'));
  assert.ok(ids(MODIF([mod('abroge', '')])).includes('etat-modif-art-0'));
  assert.ok(ids(MODIF([mod('abroge', 'trois')])).includes('etat-modif-art-0'));
  assert.ok(!ids(MODIF([mod('abroge', '4 bis')])).length);
  assert.ok(ids(MODIF([mod('remplace', '3', '')])).includes('etat-modif-texte-0'));
  assert.ok(ids(MODIF([mod('mots', '3', '90 km/h', '')])).includes('etat-modif-ancien-0'));
  assert.ok(controlesE(MODIF([mod('remplace', '3', 'x'), mod('abroge', '3')])).some(c => c.id === 'etat-modif-double-1' && c.niveau === 'à vérifier'));
  assert.ok(controlesE(MODIF([mod('abroge', '3')], { objet: '' })).some(c => c.id === 'etat-modif-objet' && c.niveau === 'à vérifier'));
  assert.ok(bloquantsE(MODIF([mod('remplace', '3', 'Le stationnement est autorisé pour M. Exemple.')])).some(c => /personne/.test(c.id)));
  const s = MODIF([mod('remplace', '3', 'Texte fictif.'), mod('mots', '4', '90', '110')]);
  const r = PJ.lireProjet(enJSON(s, 4), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  for (const f of [m => { m.modifications[0].operation = 'detruire'; }, m => { m.date = '12/03/2020'; }, m => { m.modifications[0].autre = 1; }, m => { m.modifications = Array(E.MAX_MODIFICATIONS + 1).fill(mod('abroge', '1')); }]) {
    const d = JSON.parse(enJSON(s, 4)); f(d.saisie.exploitation.modificatif);
    assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).ok, false, f.toString());
  }
  // ancien projet de l'État (sans le champ) : repris, modificatif nul ; changement de modèle : le modificatif reste
  const v = JSON.parse(enJSON(FAMILLES.incident, 5)); delete v.saisie.exploitation.modificatif;
  assert.equal(PJ.lireProjet(JSON.stringify(v), { commune: COMMUNE }).saisie.exploitation.modificatif, null);
  const c = M.changerModele(s, 'etat-reglement');
  assert.deepEqual(M.changerModele(c, 'etat-modificatif').exploitation.modificatif, s.exploitation.modificatif);
});

// Décision 5 : PR de tous les départements où une DIR gère des routes, un fichier par département, chargé à la demande.
essai('décision 5 : référentiels par département réunis dans la page (13 + 84) : identifiants uniques, routes de l’index, placement ; poids', () => {
  const dir = path.join(MODULE, 'donnees', 'reseau-pr'), lire = d => JSON.parse(readFileSync(path.join(dir, `${d}.json`), 'utf8'));
  const index = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const sections = ['13', '84'].flatMap(d => lire(d).sections);
  assert.equal(new Set(sections.map(x => x.id)).size, sections.length, 'identifiants uniques entre départements');
  const R = new RPm.Reseau({ sections });
  assert.ok(R.routes.has('A7') && R.routes.has('N7'));
  for (const d of ['13', '84']) for (const r of index.departements[d].routes) assert.ok(R.routes.has(RPm.normaliserRoute(r)), `${d} ${r}`);
  // une route d'un autre département : absente tant que son département n'est pas chargé
  const autre = Object.entries(index.departements).find(([d, x]) => !['13', '84'].includes(d) && x.routes.some(r => !R.routes.has(RPm.normaliserRoute(r))));
  assert.ok(autre, 'un département au moins porte une route hors 13 et 84');
  const r0 = autre[1].routes.find(r => !R.routes.has(RPm.normaliserRoute(r)));
  assert.equal(R.placer(r0, [1, 0], [2, 0]).motif, 'route absente de la liste des routes à PR');
  assert.ok(new RPm.Reseau(lire(autre[0])).routes.has(RPm.normaliserRoute(r0)));
  const tailles = Object.values(index.departements).map(x => x.octets);
  assert.ok(Math.max(...tailles) < 1024 * 1024);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /function departementsDeLaRoute/); assert.match(app, /ajouter-dep:/);
});
// Décision 6 : encadré « Avant de publier » propre à l'arrêté de l'État (recueil des actes administratifs de la préfecture).
essai('décision 6 : encadré « Avant de publier » : recueil des actes de la préfecture et règles de l’État pour un arrêté de l’État, inchangé pour une commune', () => {
  const html = readFileSync(path.join(MODULE, 'index.html'), 'utf8');
  const bloc = id => html.slice(html.indexOf(`id="${id}"`), html.indexOf('</div>', html.indexOf(`id="${id}"`)));
  const commune = bloc('aide-commune'), etat = bloc('aide-etat');
  assert.match(commune, /ce que la commune complète/); assert.match(commune, /R\. 2131-1/);
  assert.match(etat, /recueil des actes administratifs de la préfecture/); assert.match(etat, /L\. 212-1/); assert.match(etat, /L\. 221-2/); assert.match(etat, /R\. 411-25/);
  assert.ok(!/R\. 2131-1|commune complète/.test(etat), 'rien du CGCT pour l’État');
  assert.match(html, /id="aide-etat"[^>]*|class="ch-encadre ch-conseil cache"[^>]*id="aide-etat"/);
  assert.ok(!proscrit(etat));
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /\$\('#aide-commune'\)\.classList\.toggle\('cache', etat\(\)\); \$\('#aide-etat'\)\.classList\.toggle\('cache', !etat\(\)\);/);
  assert.match(html, /MAQUETTE|aucune valeur juridique/i);
});

// ============================================================================================================
titre('12. Image en tête de l’acte : blason ou logo de la commune, bloc-marque de l’État (18/12/2026)');
const LG = await imp('logos.mjs');
const DOSSIER_LOGOS = path.join(MODULE, 'donnees', 'logos');
const FICHES_LOGOS = existsSync(path.join(DOSSIER_LOGOS, 'communes'))
  ? readdirSync(path.join(DOSSIER_LOGOS, 'communes')).filter(f => /^\d[\dAB]\d?\.json$/.test(f)).map(f => [f.replace('.json', ''), lireJSON(`donnees/logos/communes/${f}`)]) : [];
const PNG_LOGO = petitPNG();
// Petit JPEG (en-tête SOI, APP0, SOF0 de 3 × 2, EOI) : assez pour la signature et les dimensions.
const JPEG_LOGO = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0xFF, 0xC0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0, 0xFF, 0xD9]);
const LOGO_COMMUNE = { src: LG.dataUrl(PNG_LOGO), octets: PNG_LOGO, largeur: 250, hauteur: 280, alt: 'Blason de Pertuis',
  credit: 'Blason de Pertuis : Atelier fictif, CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0), Wikimedia Commons, fichier « Blason fictif.svg ».' };

essai('fiches des départements : format, communes du département, images présentes et conformes (signature, dimensions, sha256, poids)', () => {
  assert.ok(FICHES_LOGOS.length >= 1, 'au moins une fiche (84)');
  let total = 0;
  for (const [dep, d] of FICHES_LOGOS) {
    assert.deepEqual(LG.defautsFiche(d, dep), [], dep);
    assert.equal(Object.keys(d.communes).length, d.comptes.avec_image, `${dep} : compte`);
    const attente = Object.keys(d.en_attente_image || {}).length;
    assert.equal(d.comptes.en_attente_image ?? 0, attente, `${dep} : en attente`);
    assert.ok(d.comptes.communes >= Object.keys(d.communes).length + Object.keys(d.ecartees).length + d.sans_image.length + attente, `${dep} : comptes cohérents`);
    for (const [insee, x] of Object.entries(d.en_attente_image || {})) {
      assert.ok(!d.communes[insee], `${insee} : en attente et retenue`);
      assert.ok(LG.LICENCES_LIBRES.includes(x.licence.famille), `${insee} en attente : licence ${x.licence.famille}`);
    }
    for (const [insee, x] of Object.entries(d.communes)) {
      const f = path.join(DOSSIER_LOGOS, 'communes', x.fichier);
      assert.ok(existsSync(f), `${insee} : ${x.fichier}`);
      const o = new Uint8Array(readFileSync(f));
      assert.equal(o.length, x.octets, `${insee} : poids`); assert.equal(sha(f), x.sha256, `${insee} : sha256`);
      assert.equal(LG.typeImage(o), x.fichier.endsWith('.jpg') ? 'jpeg' : 'png', `${insee} : signature`);
      assert.deepEqual(LG.dimensionsImage(o), { largeur: x.largeur, hauteur: x.hauteur }, `${insee} : dimensions`);
      assert.ok(o.length <= 400_000, `${insee} : poids`);
      total += o.length;
    }
    // aucun fichier d'image orphelin
    if (existsSync(path.join(DOSSIER_LOGOS, 'communes', dep))) for (const f of readdirSync(path.join(DOSSIER_LOGOS, 'communes', dep))) assert.ok(Object.values(d.communes).some(x => x.fichier === `${dep}/${f}`), `${dep}/${f} orphelin`);
  }
  assert.ok(total < 15 * 1024 * 1024, `poids total des images ${total}`);
});
essai('licences toutes libres (domaine public, CC0, CC BY, CC BY-SA) et crédit complet (auteur ou mention, licence, lien, Commons)', () => {
  for (const [dep, d] of FICHES_LOGOS) for (const [insee, x] of Object.entries(d.communes)) {
    assert.ok(LG.LICENCES_LIBRES.includes(x.licence.famille), `${dep} ${insee} : ${x.licence.famille}`);
    assert.ok(!/\b(NC|ND)\b|GFDL seule|non commercial/i.test(x.licence.nom), `${insee} : ${x.licence.nom}`);
    assert.match(x.commons.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(x.credit, /Wikimedia Commons, fichier « .+ »\.$/);
    if (x.licence.famille !== 'domaine public') { assert.ok(x.credit.includes(x.licence.nom), insee); assert.ok(x.licence.url && x.credit.includes(x.licence.url.replace(/^https?:\/\//, '')), `${insee} : lien de la licence`); }
    assert.ok(x.credit.length <= 400);
  }
});
essai('index des logos : départements, comptes et poids conformes aux fiches', () => {
  const ix = lireJSON('donnees/logos/communes/index.json');
  assert.equal(ix.format, 'infrabox-logos/1-index');
  assert.deepEqual(Object.keys(ix.departements).sort(), FICHES_LOGOS.map(([d]) => d).sort());
  for (const [dep, d] of FICHES_LOGOS) {
    assert.equal(ix.departements[dep].avec_image, d.comptes.avec_image); assert.equal(ix.departements[dep].communes, d.comptes.communes);
    assert.equal(ix.departements[dep].ecartees_licence, d.comptes.ecartees_licence);
  }
});
essai('Pertuis (84089) : image proposée, chemin du module, crédit en bas de l’acte', () => {
  const d = Object.fromEntries(FICHES_LOGOS)['84'];
  const p = LG.logoPropose(d, '84089');
  if (!p) { assert.ok(d.sans_image.includes('84089') || d.ecartees['84089'] || d.en_attente_image?.['84089'], 'Pertuis absente : sans image, écartée ou en attente d’image'); return 'sauté'; }
  assert.match(p.url, /^donnees\/logos\/communes\/84\/84089\.(png|jpg)$/); assert.ok(LG.srcSur(p.url));
  assert.match(p.alt, /^(Blason|Logo) de Pertuis$/);
  assert.equal(LG.logoPropose(d, '__proto__'), null); assert.equal(LG.logoPropose(d, '99999'), null);
});
essai('fiche abîmée refusée : licence non libre, chemin hors du dossier, autre département, crédit absent', () => {
  const bonne = { format: 'infrabox-logos/1', departement: '84', communes: { 84089: { nom: 'Pertuis', type: 'armoiries', fichier: '84/84089.png', largeur: 250, hauteur: 280,
    commons: { page: 'https://commons.wikimedia.org/wiki/File:X.svg' }, licence: { famille: 'CC BY-SA', nom: 'CC BY-SA 4.0' }, credit: 'Blason de Pertuis : x, CC BY-SA 4.0, Wikimedia Commons, fichier « X.svg ».' } } };
  assert.deepEqual(LG.defautsFiche(bonne, '84'), []);
  const avec = f => { const c = clone(bonne); f(c.communes['84089']); return LG.defautsFiche(c, '84'); };
  assert.ok(avec(x => { x.licence.famille = 'CC BY-NC'; }).length);
  assert.ok(avec(x => { x.licence.famille = 'GFDL'; }).length);
  assert.ok(avec(x => { x.fichier = '../../js/app.mjs'; }).length);
  assert.ok(avec(x => { x.fichier = '13/84089.png'; }).length);
  assert.ok(avec(x => { x.credit = ''; }).length);
  assert.ok(avec(x => { x.commons.page = 'https://exemple.test/X'; }).length);
  assert.ok(LG.defautsFiche(bonne, '13').length, 'autre département');
  assert.ok(LG.defautsFiche({ ...bonne, format: 'autre' }, '84').length);
  assert.deepEqual(LG.defautsFiche(null), ['fiche illisible']);
});
essai('bloc-marque de l’État : SVG sans script ni lien extérieur, PNG aux dimensions annoncées', () => {
  const svg = readFileSync(path.join(MODULE, LG.BLOC_MARQUE.svg), 'utf8');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(!/<script|\bon\w+=|href="(?!#)/i.test(svg), 'ni script ni lien');
  assert.match(svg, /RÉPUBLIQUE/); assert.match(svg, /FRANÇAISE/); assert.match(svg, /#000091/); assert.match(svg, /#E1000F/);
  const png = new Uint8Array(readFileSync(path.join(MODULE, LG.BLOC_MARQUE.png)));
  assert.equal(LG.typeImage(png), 'png');
  assert.deepEqual(LG.dimensionsImage(png), { largeur: LG.BLOC_MARQUE.largeur, hauteur: LG.BLOC_MARQUE.hauteur });
  assert.ok(png.length < 100_000);
});
essai('base64 et data URL : aller-retour identique, accord avec Buffer de Node', () => {
  for (const o of [PNG_LOGO, JPEG_LOGO, new Uint8Array([1]), new Uint8Array([1, 2]), new Uint8Array(0)]) {
    assert.equal(LG.versBase64(o), Buffer.from(o).toString('base64'));
    assert.deepEqual([...LG.depuisBase64(LG.versBase64(o))], [...o]);
  }
  assert.deepEqual([...LG.octetsDeDataUrl(LG.dataUrl(PNG_LOGO))], [...PNG_LOGO]);
  assert.equal(LG.octetsDeDataUrl('data:text/html;base64,PHNjcmlwdD4='), null);
  assert.deepEqual(LG.dimensionsImage(JPEG_LOGO), { largeur: 3, hauteur: 2 });
  assert.equal(LG.typeImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
});
essai('dépôt d’une image par l’agent : formats et poids acceptés ou refusés avec un motif', () => {
  assert.equal(LG.refusDepot({ type: 'image/png', size: 2000 }), '');
  assert.equal(LG.refusDepot({ type: 'image/svg+xml', size: 2000 }), '');
  assert.match(LG.refusDepot({ type: 'application/pdf', size: 2000 }), /format/);
  assert.match(LG.refusDepot({ type: 'image/png', size: 3 * 1024 * 1024 }), /trop lourd/);
  assert.match(LG.refusDepot({ type: 'image/png', size: 0 }), /vide/);
  assert.match(LG.refusDepot(null), /aucun/);
});
essai('remplacement et retrait : choix gardé par commune et pour l’État, stockage abîmé ou plein sans exception', () => {
  const st = fauxStockage();
  const cleC = LG.cleChoix('commune', '84089'), cleE = LG.cleChoix('etat', '84089');
  assert.notEqual(cleC, cleE);
  const propose = { ...LOGO_COMMUNE, origine: 'commons' };
  assert.deepEqual(LG.lireChoix(st, cleC), { mode: 'propose' });
  assert.equal(LG.logoRetenu({ autorite: 'commune', propose, choix: LG.lireChoix(st, cleC) }).credit, LOGO_COMMUNE.credit);
  // retrait
  assert.ok(LG.ecrireChoix(st, cleC, { mode: 'retire' }));
  assert.equal(LG.logoRetenu({ autorite: 'commune', propose, choix: LG.lireChoix(st, cleC) }), null);
  assert.deepEqual(LG.lireChoix(st, cleE), { mode: 'propose' }, 'l’État n’est pas touché');
  // remplacement : l'image de l'agent, sans crédit, octets PNG pour le .docx
  const autre = petitPNG();
  assert.ok(LG.ecrireChoix(st, cleC, { mode: 'depose', dataUrl: LG.dataUrl(autre), largeur: 2, hauteur: 2, nom: 'mon-logo.png' }));
  const l = LG.logoRetenu({ autorite: 'commune', propose, choix: LG.lireChoix(st, cleC) });
  assert.equal(l.credit, ''); assert.equal(l.type, 'png'); assert.deepEqual([...l.octets], [...autre]); assert.match(l.alt, /Logo de la commune/);
  // retour à l'image proposée
  assert.ok(LG.ecrireChoix(st, cleC, { mode: 'propose' }));
  assert.deepEqual(LG.lireChoix(st, cleC), { mode: 'propose' });
  // valeurs abîmées ou hostiles : image proposée
  for (const v of ['{', 'null', '"x"', '{"mode":"depose","dataUrl":"data:text/html;base64,PHNjcmlwdD4=","largeur":1,"hauteur":1}',
    '{"mode":"depose","dataUrl":"javascript:alert(1)","largeur":1,"hauteur":1}', `{"mode":"depose","dataUrl":"${LG.dataUrl(autre)}","largeur":0,"hauteur":1}`,
    '{"__proto__":{"mode":"retire"}}']) {
    const s2 = fauxStockage({ [`${LG.CLE_LOGO}:${cleC}`]: v });
    assert.deepEqual(LG.lireChoix(s2, cleC), { mode: 'propose' }, v);
  }
  assert.equal(({}).mode, undefined, 'prototype intact');
  // trop grande, ou stockage qui refuse
  assert.equal(LG.ecrireChoix(st, cleC, { mode: 'depose', dataUrl: `data:image/png;base64,${'A'.repeat(LG.MAX_DATA_URL)}`, largeur: 1, hauteur: 1 }), false);
  const plein = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
  assert.equal(LG.ecrireChoix(plein, cleC, { mode: 'retire' }), false);
  // bloc-marque : l'agent le remplace par celui de son service
  const marque = { ...LG.blocMarquePropose(), src: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', octets: PNG_LOGO };
  assert.ok(LG.logoRetenu({ autorite: 'etat', propose: marque, choix: { mode: 'propose' } }).etat);
  assert.match(LG.logoRetenu({ autorite: 'etat', propose: marque, choix: { mode: 'depose', dataUrl: LG.dataUrl(autre), largeur: 2, hauteur: 2 } }).alt, /service/);
  // mentions de la page
  assert.match(LG.etatLogo({ autorite: 'commune', propose, choix: { mode: 'depose', nom: 'x.png' } }), /jamais envoyée/);
  assert.match(LG.etatLogo({ autorite: 'commune', propose: null, choix: { mode: 'propose' } }), /Aucune image libre/);
  const fiche84 = Object.fromEntries(FICHES_LOGOS)['84'];
  const att = LG.logoEnAttente(fiche84, '84089');
  if (att) assert.match(LG.etatLogo({ autorite: 'commune', propose: null, choix: { mode: 'propose' }, attente: att }), /^Blason de Pertuis repéré sous licence libre \(.+\), pas encore fourni/);
  assert.equal(LG.logoEnAttente(fiche84, '__proto__'), null);
  assert.match(LG.etatLogo({ autorite: 'etat', propose: marque, choix: { mode: 'propose' } }), /Bloc-marque/);
});
essai('aperçu et PDF : image en tête (src sûr, taille en cm, texte de remplacement), crédit en bas, bandeau inchangé ; rien sans image', () => {
  const a = ACTES['trav-alternee'];
  const sans = A.rendreActe(a, { commune: COMMUNE });
  const avec = A.rendreActe(a, { commune: COMMUNE, logo: LOGO_COMMUNE });
  assert.ok(!/acte-logo|acte-credit/.test(sans));
  assert.match(avec, /<img class="acte-logo" src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="Blason de Pertuis" style="width:[\d.]+cm;height:2\.4cm">/);
  assert.ok(avec.indexOf('acte-logo') > avec.indexOf('acte-bandeau') && avec.indexOf('acte-logo') < avec.indexOf('Commune de Pertuis'), 'après le bandeau, avant le nom');
  assert.match(avec, /<p class="acte-note acte-credit">Blason de Pertuis : Atelier fictif, CC BY-SA 4\.0/);
  assert.equal(avec.match(/<p class="acte-bandeau">[^<]*<\/p>/)[0], sans.match(/<p class="acte-bandeau">[^<]*<\/p>/)[0], 'bandeau tel quel');
  assert.match(avec, /MAQUETTE — SANS VALEUR JURIDIQUE/);
  // src hostile ou d'un autre hôte : pas d'image
  for (const src of ['javascript:alert(1)', 'https://upload.wikimedia.org/x.png', '//exemple.test/x.png', 'donnees/logos/../js/app.mjs', 'data:image/svg+xml,<svg onload=alert(1)>', '"><script>'])
    assert.ok(!/acte-logo/.test(A.rendreActe(a, { commune: COMMUNE, logo: { ...LOGO_COMMUNE, src } })), src);
  // crédit échappé
  assert.match(A.rendreActe(a, { commune: COMMUNE, logo: { ...LOGO_COMMUNE, credit: 'A <b>&</b>' } }), /A &lt;b&gt;&amp;&lt;\/b&gt;/);
  // l'acte de l'État : bloc-marque au-dessus du service, sans crédit
  const e = construireE(FAMILLES['fermeture de nuit avec déviation']);
  const he = A.rendreActe(e, { logo: { ...LG.blocMarquePropose(), src: LG.BLOC_MARQUE.svg, octets: PNG_LOGO, etat: true } });
  assert.match(he, /<img class="acte-logo acte-bloc-marque" src="donnees\/logos\/etat\/bloc-marque\.svg" alt="République française\. Liberté, Égalité, Fraternité"/);
  assert.ok(!/acte-credit/.test(he));
  assert.ok(he.indexOf('acte-bloc-marque') < he.indexOf(A.contenuActe(e).commune), 'service sous la marque');
  // le texte de l'acte porte le crédit, une fois
  assert.equal(A.lignesActe(A.contenuActe(a, { commune: COMMUNE, logo: LOGO_COMMUNE })).filter(l => l === LOGO_COMMUNE.credit).length, 1);
});
essai('.docx : image incorporée (word/media/logo.png, relation, type de contenu, taille), avant le nom de la commune ; texte = acte', () => {
  const a = ACTES['trav-alternee'];
  for (const plan of [DOCX_PLAN, null]) {
    const z = lireZip(D.docxDeLActe(a, { commune: COMMUNE, plan, logo: LOGO_COMMUNE, date: DATE_DOCX }));
    const media = z.find(f => f.nom === 'word/media/logo.png');
    assert.ok(media, 'logo.png'); assert.deepEqual([...media.donnees], [...PNG_LOGO]);
    assert.match(partie(z, 'word/_rels/document.xml.rels'), /Id="rIdLogo" Type="[^"]+\/image" Target="media\/logo\.png"/);
    assert.match(partie(z, '[Content_Types].xml'), /Extension="png" ContentType="image\/png"/);
    const doc = partie(z, 'word/document.xml');
    xmlBienForme(doc);
    assert.equal((doc.match(/r:embed="rIdLogo"/g) || []).length, 1);
    assert.ok(doc.indexOf('rIdLogo') < doc.indexOf('Commune de Pertuis'), 'logo avant le nom');
    assert.ok(doc.indexOf('rIdLogo') > doc.indexOf('sans valeur juridique'), 'bandeau d’abord');
    assert.match(doc, /<wp:extent cx="\d+" cy="864000"\/><wp:docPr id="100" name="Blason de Pertuis" descr="Blason de Pertuis"\/>/, 'hauteur 2,4 cm');
    const ids = [...doc.matchAll(/<wp:docPr id="(\d+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'n° de dessin uniques');
    assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, { commune: COMMUNE, logo: LOGO_COMMUNE }), { image: !!plan })));
    assert.ok(texteDocument(doc).includes(LOGO_COMMUNE.credit), 'crédit dans le .docx');
  }
  // JPEG : logo.jpg et son type de contenu
  const zj = lireZip(D.docxDeLActe(a, { commune: COMMUNE, logo: { ...LOGO_COMMUNE, src: LG.dataUrl(JPEG_LOGO), octets: JPEG_LOGO }, date: DATE_DOCX }));
  assert.ok(zj.find(f => f.nom === 'word/media/logo.jpg'));
  assert.match(partie(zj, '[Content_Types].xml'), /Extension="jpg" ContentType="image\/jpeg"/);
  assert.ok(!/Extension="png"/.test(partie(zj, '[Content_Types].xml')), 'pas de png sans plan ni logo png');
  // retrait : ni image ni relation ni crédit ; octets illisibles : pas d'image
  for (const logo of [null, { ...LOGO_COMMUNE, octets: new TextEncoder().encode('pas une image du tout, vraiment') }]) {
    const z = lireZip(D.docxDeLActe(a, { commune: COMMUNE, logo, date: DATE_DOCX }));
    assert.ok(!z.some(f => /media\/logo/.test(f.nom)));
    assert.ok(!/rIdLogo/.test(partie(z, 'word/_rels/document.xml.rels') + partie(z, 'word/document.xml')));
  }
  // sans logo, le .docx est octet pour octet celui d'avant
  assert.deepEqual([...D.docxDeLActe(a, { commune: COMMUNE, date: DATE_DOCX })], [...D.docxDeLActe(a, { commune: COMMUNE, logo: null, date: DATE_DOCX })]);
});
essai('.docx de l’État : bloc-marque incorporé avant le service ; `unzip -t` et `textutil` (si présents)', () => {
  const e = construireE(FAMILLES['fermeture de nuit avec déviation']);
  const png = new Uint8Array(readFileSync(path.join(MODULE, LG.BLOC_MARQUE.png)));
  const logo = { ...LG.blocMarquePropose(), src: LG.BLOC_MARQUE.svg, octets: png, etat: true };
  const octets = D.docxDeLActe(e, { plan: null, logo, date: DATE_DOCX });
  const z = lireZip(octets);
  assert.deepEqual([...z.find(f => f.nom === 'word/media/logo.png').donnees], [...png]);
  const doc = partie(z, 'word/document.xml');
  xmlBienForme(doc);
  assert.ok(doc.indexOf('rIdLogo') < doc.indexOf(A.contenuActe(e).commune));
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(e, { logo }), { image: false })));
  const d = mkdtempSync(path.join(os.tmpdir(), 'essai-docx-logo-'));
  try {
    for (const [nom, o, k] of [['etat.docx', octets, A.contenuActe(e, { logo })], ['commune.docx', D.docxDeLActe(ACTES.manif, { commune: COMMUNE, logo: LOGO_COMMUNE, date: DATE_DOCX }), A.contenuActe(ACTES.manif, { commune: COMMUNE, logo: LOGO_COMMUNE })]]) {
      const f = path.join(d, nom);
      writeFileSync(f, o);
      if (outil('unzip')) assert.match(execFileSync('unzip', ['-t', f], { encoding: 'utf8' }), /No errors detected/);
      if (process.platform === 'darwin' && outil('textutil')) assert.deepEqual(morceaux(execFileSync('textutil', ['-convert', 'txt', '-stdout', f], { encoding: 'utf8' }).split('\n')), morceaux(A.lignesActe(k, { image: false })), nom);
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});
essai('hôtes : les images viennent du site (donnees/logos/), aucun appel à Wikimedia ni Wikidata depuis la page', () => {
  for (const [f, s] of CODE) {
    const c = sansCommentaires(s);
    assert.ok(!/wikimedia\.org|wikidata\.org|wikipedia\.org/.test(c), `${f} : hôte Wikimedia`);
  }
  const page = readFileSync(path.join(MODULE, 'js', 'logos-page.mjs'), 'utf8');
  for (const m of sansCommentaires(page).matchAll(/fetch\(\s*([^)]*)\)/g)) assert.ok(!/https?:/.test(m[1]), m[1]);
  assert.match(page, /\$\{L\.DOSSIER\}\/communes\/\$\{encodeURIComponent\(dep\)\}\.json/);
});
essai('choix de l’image d’une commune : domaine public ou CC0 d’abord, puis le logo avant le blason (étude du 18/12/2026)', () => {
  const groupe = f => (['domaine public', 'CC0'].includes(f) ? 0 : 1);
  let vus = 0;
  for (const [dep, d] of FICHES_LOGOS) {
    assert.match(d.source.choix, /domaine public ou CC0 d’abord, puis le logo avant le blason/, dep);
    for (const [insee, options] of Object.entries(d.plusieurs_images || {})) {
      const x = d.communes[insee];
      assert.ok(x, `${insee} : plusieurs images libres mais aucune retenue`);
      const lues = options.map(o => { const [type, ...f] = o.split(' '); return { type, famille: f.join(' ') }; });
      assert.ok(lues.every(o => ['logo', 'armoiries'].includes(o.type) && LG.LICENCES_LIBRES.includes(o.famille)), `${insee} : ${options}`);
      const meilleur = Math.min(...lues.map(o => groupe(o.famille)));
      assert.equal(groupe(x.licence.famille), meilleur, `${insee} : une image sans crédit obligatoire existait`);
      if (lues.some(o => o.type === 'logo' && groupe(o.famille) === meilleur) && x.type === 'armoiries')
        assert.fail(`${insee} : blason retenu alors qu’un logo de même licence existait`);
      vus++;
    }
  }
  return vus ? undefined : 'sauté';
});
essai('outil de préparation : en-tête InfraCarto (préparation seulement), une image toutes les 5 s, arrêt au 403 ou 429 avec Retry-After noté', () => {
  const o = readFileSync(path.join(RACINE, 'outils', 'logos_communes.py'), 'utf8');
  assert.match(o, /^UA = 'InfraBox\/1\.0 \(\+https:\/\/spontaneous-eclair-539cca\.netlify\.app\)'/m);
  assert.ok(!/@|mailto:/.test(o.match(/^UA = .*$/m)[0]), 'aucune adresse électronique dans l’en-tête');
  assert.match(o, /^PAUSES = \{'upload\.wikimedia\.org': 5\.0\}/m);
  assert.match(o, /^ORDRE_TYPES = \('logo', 'armoiries'\)/m);
  assert.match(o, /if e\.code in \(403, 429\):\s*\n\s*#[^\n]*\n\s*raise Refus\([^\n]*Retry-After/);
  // l'en-tête de préparation ne paraît jamais dans la page
  for (const [f, src] of CODE) assert.ok(!/InfraBox\/1\.0|spontaneous-eclair/.test(src), `${f} : en-tête de préparation dans la page`);
});
essai('page : bloc « image en tête » (déposer, retirer, reprendre), les trois produits reçoivent l’image, sources citées', () => {
  const h = readFileSync(path.join(MODULE, 'index.html'), 'utf8');
  for (const id of ['logo-vue', 'logo-etat', 'logo-fichier', 'logo-retirer', 'logo-reprendre', 'logo-message']) assert.ok(h.includes(`id="${id}"`), id);
  assert.match(h, /<label class="ch-b2" for="logo-fichier">Remplacer par mon image<\/label>/);
  assert.match(h, /accept="image\/png,image\/jpeg,image\/svg\+xml,image\/webp,image\/gif"/);
  assert.match(h, /n’est envoyée nulle part/);
  assert.match(h, /Wikimedia\s+Commons/); assert.match(h, /GouvernementFR\/dsfr/);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.equal((app.match(/logo: logoCourant\(\)/g) || []).length, 3, 'aperçu, PDF, .docx');
  assert.match(app, /initLogos\(\{ stock: STOCK, commune: COMMUNE/);
});

titre('13. Déviation des arrêtés de l’État tracée sur la carte (18/12/2026, js/deviation-etat.mjs)');
const DE = await imp('deviation-etat.mjs');
// Petit réseau fictif, au format des réponses du WFS (BD TOPO) : autoroute A00 d'ouest en est ; échangeur n° 1 (Ville-Nord)
// et échangeur n° 2 (les Pins) ; RD 000 parallèle au nord entre les deux ; giratoire et rue fictifs.
const ft = (id, coords, p) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map(([x, y]) => [x, y, 100]) }, properties: { cleabs: `TRONROUT00000000${id}`, ...p } });
const carre = (x, y, r = 0.002) => ({ type: 'MultiPolygon', coordinates: [[[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r], [x - r, y - r]]]] });
const TR_F = [
  ft(1, [[5.00, 44.00], [5.01, 44.00]], { nature: 'Type autoroutier', cpx_numero: 'A00' }),
  ft(2, [[5.01, 44.00], [5.02, 44.00]], { nature: 'Type autoroutier', cpx_numero: 'A00' }),
  ft(3, [[5.02, 44.00], [5.03, 44.00]], { nature: 'Type autoroutier', cpx_numero: 'A00' }),
  ft(4, [[5.03, 44.00], [5.04, 44.00]], { nature: 'Type autoroutier', cpx_numero: 'A00' }),
  ft(5, [[5.01, 44.00], [5.01, 44.005]], { nature: 'Bretelle', sens_de_circulation: 'Sens direct' }),  // sortie, vers le nord
  ft(6, [[5.01, 44.005], [5.02, 44.005]], { nature: 'Route à 1 chaussée', cpx_numero: 'D000', insee_commune_gauche: '00001', insee_commune_droite: '00001', sens_de_circulation: 'Double sens' }),
  ft(7, [[5.02, 44.005], [5.03, 44.005]], { nature: 'Route à 1 chaussée', cpx_numero: 'D000', insee_commune_gauche: '00001', insee_commune_droite: '00002' }),
  ft(8, [[5.03, 44.005], [5.03, 44.00]], { nature: 'Bretelle', sens_de_circulation: 'Sens direct' }),  // entrée, vers le sud
  ft(9, [[5.03, 44.005], [5.035, 44.005]], { nature: 'Route à 1 chaussée', cpx_numero: 'D000', insee_commune_gauche: '00003' }),
  ft(10, [[5.02, 44.005], [5.02, 44.01]], { nature: 'Route à 1 chaussée', nom_collaboratif_gauche: 'RUE FICTIVE', insee_commune_gauche: '00000' }),
  ft(11, [[5.035, 44.005], [5.036, 44.006], [5.037, 44.005], [5.035, 44.005]], { nature: 'Rond-point' }),
  ft(12, [[5.5, 44.5], [5.6, 44.5]], { nature: 'Route à 1 chaussée' }),  // ni nom ni n° : écartée
];
const CA_F = [
  { type: 'Feature', geometry: carre(5.01, 44.002), properties: { cleabs: 'EQUTRANS1', nature: 'Carrefour', nature_detaillee: 'Echangeur', numero: '1', toponyme: 'Échangeur Numéro 1 de Ville-Nord' } },
  { type: 'Feature', geometry: carre(5.03, 44.002), properties: { cleabs: 'EQUTRANS2', nature: 'Carrefour', nature_detaillee: 'Echangeur complet', numero: 2, toponyme: 'Échangeur des Pins' } },
  { type: 'Feature', geometry: carre(5.036, 44.0055, 0.002), properties: { cleabs: 'EQUTRANS3', nature: 'Carrefour', nature_detaillee: 'Rond-point', toponyme: 'Rond-Point du Moulin' } },
];
const IDX_F = DE.construireIndex(TR_F, CA_F, M.joliNom);
essai('adresses du WFS : data.geopf.fr seul, emprise bornée, niveau de routes selon le zoom, propriétés réduites', () => {
  const u = new URL(DE.adresseTroncons([5.0, 44.0, 5.1, 44.1], 12));
  assert.equal(u.origin + u.pathname, 'https://data.geopf.fr/wfs/ows');
  assert.equal(u.searchParams.get('TYPENAMES'), 'BDTOPO_V3:troncon_de_route');
  assert.match(u.searchParams.get('CQL_FILTER'), /BBOX\(geometrie,44\.00000,5\.00000,44\.10000,5\.10000,'urn:ogc:def:crs:EPSG::4326'\)/);
  assert.match(u.searchParams.get('CQL_FILTER'), /importance IN \('1','2','3','4'\)/);
  assert.deepEqual(u.searchParams.get('PROPERTYNAME').split(',').sort(), ['cleabs', 'cpx_numero', 'geometrie', 'importance', 'insee_commune_droite', 'insee_commune_gauche', 'nature', 'nom_collaboratif_droite', 'nom_collaboratif_gauche', 'sens_de_circulation'].sort());
  const uc = new URL(DE.adresseCommunes(['13001', '13071', '13001', '2A004', '<x>']));
  assert.equal(uc.origin + uc.pathname, 'https://data.geopf.fr/wfs/ows'); assert.equal(uc.searchParams.get('TYPENAMES'), 'BDTOPO_V3:commune');
  assert.equal(uc.searchParams.get('CQL_FILTER'), "code_insee IN ('13001','13071','2A004')"); assert.equal(uc.searchParams.get('PROPERTYNAME'), 'code_insee,nom_officiel');
  assert.equal(DE.adresseCommunes([]), '');
  assert.ok(Number(u.searchParams.get('COUNT')) <= DE.MAX_OBJETS);
  assert.equal(new URL(DE.adresseCarrefours([5.0, 44.0, 5.1, 44.1])).origin, 'https://data.geopf.fr');
  assert.deepEqual(DE.importances(15), ['1', '2', '3', '4', '5']); assert.deepEqual(DE.importances(10), ['1', '2']);
  assert.ok(DE.emprisePermise([5.0, 44.0, 5.1, 44.1])); assert.ok(!DE.emprisePermise([-20, 44, 5, 45])); assert.ok(!DE.emprisePermise([5, 44, 7, 46]), 'emprise trop grande');
  assert.ok(DE.dejaCouverte([{ emprise: [5, 44, 5.2, 44.2], niveau: 4 }], [5.05, 44.05, 5.1, 44.1], 12));
  assert.ok(!DE.dejaCouverte([{ emprise: [5, 44, 5.2, 44.2], niveau: 2 }], [5.05, 44.05, 5.1, 44.1], 14), 'zoom plus fin : petites routes à charger');
});
essai('index des routes chargées : routes par n°, échangeurs par n° et nom, bretelles libres, giratoire nommé, voie sans nom écartée', () => {
  assert.deepEqual(Object.keys(IDX_F.voies).sort(), ['A00', 'D000', 'echangeur:EQUTRANS1', 'echangeur:EQUTRANS2', 'giratoire:TRONROUT0000000011', 'rue fictive|00000']);
  assert.equal(IDX_F.voies.A00.genre, 'autoroute'); assert.equal(IDX_F.voies.A00.troncons.length, 4);
  assert.equal(IDX_F.voies.D000.nom, 'RD000');
  assert.deepEqual(DE.communesDeTroncons(IDX_F, IDX_F.voies.D000.troncons), ['00001', '00002', '00003']);
  assert.equal(IDX_F.troncons.TRONROUT000000005.s, 1); assert.equal(IDX_F.troncons.TRONROUT000000006.s, undefined);
  // sens de parcours : la sortie n° 1 se prend depuis l'autoroute (sud), pas depuis la RD (nord)
  assert.deepEqual(DE.tronconsAContresens(IDX_F, ['TRONROUT000000005'], '5.01,44'), []);
  assert.deepEqual(DE.tronconsAContresens(IDX_F, ['TRONROUT000000005'], '5.01,44.005'), ['TRONROUT000000005']);
  assert.deepEqual(DE.tronconsAContresens(IDX_F, ['TRONROUT000000005'], '5.01000,44.00500'), ['TRONROUT000000005'], 'clé de nœud de js/geo.mjs (5 décimales)');
  const bb = G.boutsDePortion('echangeur:EQUTRANS1', ['TRONROUT000000005'], IDX_F); assert.ok(bb);
  assert.equal(DE.tronconsAContresens(IDX_F, ['TRONROUT000000005'], [bb.de, bb.a].find(k => k.endsWith('44.00500'))).length, 1);
  assert.deepEqual(DE.tronconsAContresens(IDX_F, ['TRONROUT000000006', 'TRONROUT000000007'], '5.03,44.005'), [], 'double sens');
  assert.equal(DE.tronconsAContresens(IDX_F, ['TRONROUT000000005'], '9,9'), null, 'départ hors de la portion : pas de verdict');
  assert.equal(IDX_F.voies['echangeur:EQUTRANS1'].nom, 'échangeur n° 1 (Ville-Nord)');
  assert.equal(IDX_F.voies['echangeur:EQUTRANS2'].nom, 'échangeur n° 2 (les Pins)');
  assert.equal(IDX_F.voies['giratoire:TRONROUT0000000011'].nom, 'Rond-Point du Moulin');
  assert.ok(!IDX_F.troncons.TRONROUT0000000012);
  // les fonctions de la commune (js/geo.mjs) marchent telles quelles sur cet index
  const cs = G.carrefoursDeVoie('D000', IDX_F).flatMap(c => c.noms || []);
  assert.ok(cs.some(n => /échangeur n° 1/.test(n)) && cs.some(n => /échangeur n° 2/.test(n)), JSON.stringify(cs));
  const ferme = G.lignesDeVoie({ cle: 'A00' }, IDX_F).filter(l => l[0][0] >= 5.01 && l[0][0] < 5.03);
  const p = G.proposerPortion('D000', G.lignesDeVoie({ cle: 'echangeur:EQUTRANS1' }, IDX_F), G.lignesDeVoie({ cle: 'echangeur:EQUTRANS2' }, IDX_F), IDX_F);
  assert.deepEqual(p.troncons.sort(), ['TRONROUT000000006', 'TRONROUT000000007']);
  assert.ok(ferme.length);
  // noms et numéros
  // forme courte sans espace (décision du 18/12/2026)
  assert.equal(DE.routeCourte('N296'), 'RN296'); assert.equal(DE.routeCourte('D9'), 'RD9'); assert.equal(DE.routeCourte('A51'), 'A51'); assert.equal(DE.routeCourte('M6'), 'M6'); assert.equal(DE.routeCourte('C3'), 'VC3');
  for (const x of ['rd 9', 'RD9', 'D 9', 'd9']) assert.equal(DE.numeroRoute(x), 'D9', x);
  assert.equal(DE.numeroRoute('VC3'), 'C3'); assert.equal(DE.numeroRoute('RN 296'), 'N296');
  assert.equal(DE.nomEchangeur('', 'Échangeur A00-A01'), 'échangeur A00-A01'); assert.equal(DE.nomEchangeur('', ''), 'échangeur');
  assert.equal(DE.nomEchangeur('7', 'Échangeur de la Chevalière'), 'échangeur n° 7 (la Chevalière)');
});
const voieF = (cle, x = {}) => ({ cle, nom: IDX_F.voies[cle].nom, genre: IDX_F.voies[cle].genre, numero: IDX_F.voies[cle].numero || '', troncons: null, entre: null,
  lignes: DE.lignesPourProjet(G.lignesDeVoie({ cle }, IDX_F)), pr: { de: '', a: '' }, ...x });
const ITI_F = () => [voieF('echangeur:EQUTRANS1', { pr: { de: '1+000', a: '' } }), voieF('D000', { troncons: ['TRONROUT000000006', 'TRONROUT000000007'], entre: { de: 'A00', a: 'échangeur n° 2 (les Pins)', auto: true } }), voieF('echangeur:EQUTRANS2', { pr: { de: '3+000', a: '' } })];
essai('libellé proposé : sortie et réinsertion par les échangeurs (n°, nom, PR), routes en abrégé, plan cité, aucun nom de personne', () => {
  const dc = { ...DE.nouvelleDeviationCarte(), voies: ITI_F() };
  const l = DE.libelleDeviation(dc, { plan: true });
  assert.equal(l, 'Les usagers sont déviés par l’itinéraire suivant : sortie par l’échangeur n° 1 (Ville-Nord, PR 1+000), RD000, réinsertion par l’échangeur n° 2 (les Pins, PR 3+000), conformément au plan de la déviation annexé au présent arrêté.');
  assert.equal(DE.libelleDeviation(dc), l.replace(', conformément au plan de la déviation annexé au présent arrêté', ''));
  // route au milieu avec PR, puis route suivante : « du PR … au PR … », « puis »
  const iti = [voieF('echangeur:EQUTRANS1'), { ...voieF('D000'), genre: 'nationale', numero: 'N000', pr: { de: '1+250', a: '4+800' }, communes: ['Ville-Nord'] }, voieF('rue fictive|00000', { troncons: ['TRONROUT00000000010'], entre: { de: 'RD000', a: 'Rond-Point du Moulin', auto: true }, communes: ['Les Pins-Fictifs'] }), voieF('echangeur:EQUTRANS2')];
  assert.equal(DE.itineraireEtat(iti), 'sortie par l’échangeur n° 1 (Ville-Nord), RN000 à Ville-Nord du PR 1+250 au PR 4+800, puis la rue Fictive aux Pins-Fictifs jusqu’au rond-point du Moulin, réinsertion par l’échangeur n° 2 (les Pins)');
  // communes traversées : article, liste, au-delà de trois ; jamais pour un échangeur ni un giratoire
  // des noms de communes réels (lieux publics) ne déclenchent pas la garde des noms de personnes
  for (const c of [['Aix-en-Provence'], ['Les Pennes-Mirabeau', 'Saint-Paul-lès-Durance'], ['La Roque-d\'Anthéron', 'Le Puy-Sainte-Réparade'], ['Bouc-Bel-Air', 'Cabriès', 'Vitrolles', 'Marignane']]) {
    const t = DE.libelleDeviation({ ...DE.nouvelleDeviationCarte(), voies: [voieF('echangeur:EQUTRANS1'), voieF('D000', { communes: c }), voieF('echangeur:EQUTRANS2')] }, { plan: true });
    assert.ok(!P.contientPersonne(t) && !E.MOTIF_CIVILITE.test(t), t);
  }
  assert.equal(DE.aCommunes(['Ville-Nord']), 'à Ville-Nord'); assert.equal(DE.aCommunes(['Le Val-Fictif', 'La Côte-Fictive']), 'au Val-Fictif et à La Côte-Fictive');
  assert.equal(DE.aCommunes(['A-Ville', 'B-Ville', 'C-Ville']), 'à A-Ville, à B-Ville et à C-Ville');
  assert.equal(DE.aCommunes(['A-Ville', 'B-Ville', 'C-Ville', 'D-Ville', 'E-Ville']), 'à A-Ville, à B-Ville, à C-Ville et dans 2 autres communes');
  assert.equal(DE.aCommunes(['A-Ville', 'B-Ville', 'C-Ville', 'D-Ville']), 'à A-Ville, à B-Ville, à C-Ville et dans 1 autre commune');
  assert.equal(DE.itineraireEtat([voieF('echangeur:EQUTRANS1', { communes: ['Ville-Nord'] }), voieF('D000', { communes: ['Ville-Nord', 'Ville-Sud'] })]), 'sortie par l’échangeur n° 1 (Ville-Nord), RD000 à Ville-Nord et à Ville-Sud');
  // par sens : deux tirets, sens nommés d'après les bouts
  const d2 = { ...dc, deux_sens: true, de: 'Ville-Nord', a: 'Ville-Sud', retour: ITI_F().reverse() };
  const l2 = DE.libelleDeviation(d2);
  assert.match(l2, /^Les usagers sont déviés par les itinéraires suivants :\n– dans le sens Ville-Nord vers Ville-Sud : sortie par l’échangeur n° 1 .* ;\n– dans le sens Ville-Sud vers Ville-Nord : sortie par l’échangeur n° 2 .*réinsertion par l’échangeur n° 1 \(Ville-Nord, PR 1\+000\)\.$/);
  assert.match(DE.libelleDeviation({ ...d2, retour: [] }), /second sens|Ville-Sud vers Ville-Nord : itinéraire à décrire\./);
  assert.equal(DE.libelleDeviation(DE.nouvelleDeviationCarte()), '');
  for (const t of [l, l2]) { assert.ok(!P.contientPersonne(t), t); assert.ok(!E.MOTIF_CIVILITE.test(t), t); assert.ok(!controlesE(saisieEtat("etat-fermeture", { ex: { deviation: t } })).some(c => /personne/i.test(c.message || c.texte || "")), t); assert.ok(!/illégal|caduc|obsolète/i.test(t)); }
  assert.equal(DE.lieuAvecArticle('Rond-Point du Moulin'), 'le rond-point du Moulin'); assert.equal(DE.aLieu('les Pins'), 'aux Pins');
  assert.equal(DE.lieuAvecArticle('RD 000'), 'la RD000'); assert.equal(DE.lieuAvecArticle('RD000'), 'la RD000'); assert.equal(DE.lieuAvecArticle('A00'), 'l’autoroute A00');
  assert.equal(DE.lieuAvecArticle('Avenue Fictive'), 'l’avenue Fictive');
});
essai('PR d’un point (inverse du placement) : aller-retour sur le référentiel fictif, à 1 m près ; hors route : rien', () => {
  // sur A00 (plein nord, PR tous les 1 000 m) et sur A01, chaussée G numérisée à l'envers
  for (const [route, sec, pr] of [['A00', 'A00-U', '2+500'], ['A00', 'A00-U', '7+040'], ['A01', 'A01-D', '3+250'], ['A01', 'A01-G', '1+900']]) {
    const s = RESEAU_F.sections.get(sec), [n, d] = RPm.lirePR(pr);
    const q = RESEAU_F.point(s, RESEAU_F.mesure(s, n, d));
    const r = RESEAU_F.prDuPoint(route, [q[0] + 0.0001, q[1]]);  // à ~8 m de l'axe
    assert.ok(r, pr); assert.equal(r[0], n, `${sec} ${pr} → ${RPm.PRTexte(r)}`); assert.ok(Math.abs(r[1] - d) <= 1, `${sec} ${pr} → ${RPm.PRTexte(r)}`);
  }
  assert.equal(RESEAU_F.prDuPoint('A00', [0, 0]), null); assert.equal(RESEAU_F.prDuPoint('Z99', [5, 44]), null);
});
essai('contrôles : voies qui ne se touchent pas, libellé vide, retouché, second sens vide (jamais bloquants)', () => {
  const s = saisieEtat('etat-fermeture', { ex: { objet: 'les travaux fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '10+500', '11+000')], { nuit_de: '21:00', nuit_a: '06:00' })] } });
  const dc = s.exploitation.deviation_carte;
  dc.voies = ITI_F(); dc.libelle_auto = true; s.exploitation.deviation = DE.libelleDeviation(dc);
  const ids = () => controlesE(s).filter(c => /^etat-dev/.test(c.id)).map(c => `${c.id}:${c.niveau}`);
  assert.deepEqual(ids(), []);
  assert.deepEqual(DE.discontinuites(dc.voies), []);
  s.exploitation.deviation = ''; assert.deepEqual(ids(), ['etat-dev-libelle:à vérifier']);
  s.exploitation.deviation = 'Les usagers sont déviés par la RD 000.'; dc.libelle_auto = false; assert.deepEqual(ids(), ['etat-dev-retouche:information']);
  dc.libelle_auto = true; s.exploitation.deviation = DE.libelleDeviation(dc);
  dc.voies.splice(1, 1); assert.deepEqual(ids(), ['etat-dev-trou-0-1:à vérifier']);
  dc.voies = ITI_F(); dc.voies[2].contresens = true; s.exploitation.deviation = DE.libelleDeviation(dc);
  assert.deepEqual(ids(), ['etat-dev-contresens-0-2:à vérifier']);
  assert.match(controlesE(s).find(c => c.id === 'etat-dev-contresens-0-2').message, /« échangeur n° 2 \(les Pins\) » est parcouru à contresens/);
  dc.voies = ITI_F(); dc.deux_sens = true; dc.de = 'Ville-Nord'; dc.a = ''; s.exploitation.deviation = 'x';
  assert.ok(ids().includes('etat-dev-retour:à vérifier') && ids().includes('etat-dev-sens:à vérifier'));
  assert.ok(!controlesE(s).some(c => /^etat-dev/.test(c.id) && c.niveau === 'bloquant'));
});
essai('projet : déviation tracée en aller-retour identique ; projet sans le champ repris (texte libre gardé) ; fichiers trafiqués refusés', () => {
  const s = saisieEtat('etat-fermeture', { ex: { objet: 'les travaux fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '10+500', '11+000')])] } });
  Object.assign(s.exploitation.deviation_carte, { voies: ITI_F(), deux_sens: true, de: 'Ville-Nord', a: 'Ville-Sud', retour: ITI_F().reverse(), libelle_auto: true, plan_joint: true });
  s.exploitation.deviation = DE.libelleDeviation(s.exploitation.deviation_carte, { plan: true });
  const r = PJ.lireProjet(enJSON(s, 4), { commune: COMMUNE });
  assert.ok(r.ok, (r.erreurs || []).join(' | ')); assert.deepEqual(r.saisie, clone(s));
  // voies avec communes et contresens (18/12, après-midi) ; voies sans (fichiers du matin du 18/12) : relues telles quelles
  const s2 = clone(s); Object.assign(s2.exploitation.deviation_carte.voies[1], { communes: ['Ville-Nord', 'Les Pins-Fictifs'], contresens: false }); s2.exploitation.deviation_carte.retour[0].contresens = true;
  const r3 = PJ.lireProjet(enJSON(s2, 4), { commune: COMMUNE }); assert.ok(r3.ok, (r3.erreurs || []).join(' | ')); assert.deepEqual(r3.saisie, clone(s2));
  const ancien = JSON.parse(enJSON(s, 4)); delete ancien.saisie.exploitation.deviation_carte; ancien.saisie.exploitation.deviation = 'Les usagers sont déviés par la route départementale D00.';
  const r2 = PJ.lireProjet(JSON.stringify(ancien), { commune: COMMUNE });
  assert.ok(r2.ok, (r2.erreurs || []).join(' | '));
  assert.deepEqual(r2.saisie.exploitation.deviation_carte, { ...DE.nouvelleDeviationCarte(), libelle_auto: false }, 'texte libre d’avant : non écrasé');
  assert.equal(r2.saisie.exploitation.deviation, 'Les usagers sont déviés par la route départementale D00.');
  const vide = JSON.parse(enJSON(s, 4)); delete vide.saisie.exploitation.deviation_carte; vide.saisie.exploitation.deviation = '';
  assert.equal(PJ.lireProjet(JSON.stringify(vide), { commune: COMMUNE }).saisie.exploitation.deviation_carte.libelle_auto, true);
  const refuse = (f, why) => { const d = JSON.parse(enJSON(s, 4)); f(d.saisie.exploitation.deviation_carte); assert.equal(PJ.lireProjet(JSON.stringify(d), { commune: COMMUNE }).ok, false, why); };
  refuse(d => { d.voies[0].lignes = [[[200, 44], [5, 44]]]; }, 'point hors de France');
  refuse(d => { d.voies[0].genre = 'piste'; }, 'genre inconnu');
  refuse(d => { d.voies[1].troncons = ['<script>']; }, 'id de tronçon');
  refuse(d => { d.voies[0].pr.de = 'douze'; }, 'PR');
  refuse(d => { d.voies = Array.from({ length: DE.LIMITES_DEV.voies + 1 }, () => d.voies[0]); }, 'trop de voies');
  refuse(d => { d.deux_sens = 'oui'; }, 'booléen');
  refuse(d => { d.inconnu = 1; }, 'champ inconnu');
  refuse(d => { d.voies[0].contresens = 'oui'; }, 'contresens non booléen');
  refuse(d => { d.voies[1].communes = ['']; }, 'commune vide');
  refuse(d => { d.voies[1].communes = Array.from({ length: DE.LIMITES_DEV.communes + 1 }, (_, i) => `Ville-${i}`); }, 'trop de communes');
  refuse(d => { d.voies[0].lignes = [Array.from({ length: DE.LIMITES_DEV.points + 1 }, (_, i) => [5 + i * 1e-5, 44])]; }, 'trop de points');
});
essai('acte : plan de la déviation en annexe (HTML et .docx), après le plan de situation ; titre de l’annexe ; libellé dans l’article', () => {
  const s = saisiePlan();
  Object.assign(s.exploitation.deviation_carte, { voies: ITI_F() });
  s.exploitation.deviation = DE.libelleDeviation(s.exploitation.deviation_carte, { plan: true });
  const svgP = RPm.planReseauSVG(RESEAU_F, RPm.placerArrete(RESEAU_F, s.exploitation));
  const svgD = G.planSVG({ selection: [], deviation: ITI_F().flatMap(v => v.lignes), retour: [], contexte: IDX_F, legende: '© IGN — BD TOPO', largeur: 800, hauteur: 500 });
  xmlBienForme(svgD); assert.ok(!/NaN|undefined|<image|href/.test(svgD));
  const a = construireE(s);
  const k = A.contenuActe(a, { planEtat: svgP, planDeviation: svgD });
  assert.equal(k.annexe.titre, 'Annexe : plans de situation et de la déviation');
  assert.deepEqual(k.annexe.schemas.map(x => x.titre), ['Plan de situation sur le réseau à PR', 'Plan de la déviation']);
  assert.match(k.annexe.legende, /Plan de la déviation : section concernée en bleu/);
  assert.equal(A.contenuActe(a, { planDeviation: svgD }).annexe.titre, 'Annexe : plan de la déviation');
  assert.equal(A.contenuActe(a, { planEtat: svgP }).annexe.titre, 'Annexe : plan de situation');
  assert.match(texteActeE(a), /sortie par l’échangeur n° 1 \(Ville-Nord, PR 1\+000\), RD000, réinsertion par l’échangeur n° 2/);
  assert.equal((A.rendreActe(a, { planEtat: svgP, planDeviation: svgD }).match(/<figure class="acte-schema pleine">/g) || []).length, 2);
  const z = lireZip(D.docxDeLActe(a, { planEtat: svgP, planDeviation: svgD, schemas: [DOCX_PLAN, DOCX_PLAN], date: DATE_DOCX }));
  const doc = partie(z, 'word/document.xml'); xmlBienForme(doc);
  assert.deepEqual([...doc.matchAll(/<wp:extent cx="(\d+)"/g)].map(m => Number(m[1])), [9864 * 635, 9864 * 635]);
  assert.deepEqual(morceaux(texteDocument(doc)), morceaux(A.lignesActe(A.contenuActe(a, { planEtat: svgP, planDeviation: svgD }), { image: true })));
});
essai('page : bloc de la déviation de l’État (carte repliée, champs bornés, libellé, plan), un seul appel extérieur (WFS de data.geopf.fr)', () => {
  const h = PAGES[0][1];
  for (const id of ['bloc-deviation-etat', 'dev-etat-carte-bloc', 'carte-dev-etat', 'dev-etat-voies', 'dev-etat-retour', 'dev-etat-libelle', 'dev-etat-deux-sens', 'dev-etat-plan', 'dev-etat-recherche', 'dev-etat-reprendre'])
    assert.ok(h.includes(`id="${id}"`), id);
  assert.match(h, /<details id="dev-etat-carte-bloc"[^>]* open>/, 'carte ouverte d’office (décision du 18/12/2026)');
  assert.match(h, /id="dev-etat-libelle"[^>]*maxlength="3000"|maxlength="3000"[^>]*id="dev-etat-libelle"/);
  for (const id of ['dev-etat-de', 'dev-etat-a', 'dev-etat-recherche']) assert.match(h, new RegExp(`id="${id}"[^>]*maxlength="120"`), id);
  // toutes les adresses absolues du code : data.geopf.fr seulement (tuiles, WFS)
  for (const [f, t] of CODE) for (const m of sansCommentaires(t).matchAll(/['"`](https?:\/\/[^'"`\s$]+)/g))
    if (!/^http:\/\/www\.w3\.org\/|^http:\/\/schemas\.|^http:\/\/purl\.org\//.test(m[1])
      // depuis le 23/12/2026 (toute commune) : le nom, le code et le contour de la commune, dans js/commune.mjs seulement
      && !(f === 'commune.mjs' && m[1] === 'https://geo.api.gouv.fr/communes')) assert.match(m[1], /^https:\/\/data\.geopf\.fr\//, `${f} : ${m[1]}`);
  assert.equal(DE.WFS, 'https://data.geopf.fr/wfs/ows');
});

// ============================================================================================================
titre('14. Lot « fond » des arrêtés d’un district (22/12/2026) : un essai par écart corrigé, valeurs inventées');
// Chaque cas reprend la forme d'un écart relevé sur le corpus (REPRO-*.md), avec des valeurs fictives seulement :
// routes A00 / A01 / A02, villes « Ville-Nord », « Ambreville-Fictive », entreprises « Travaux Fictifs ».
const PNG_URL = `data:image/png;base64,${Buffer.from(petitPNG()).toString("base64")}`;
const imageJointe = (x = {}) => ({ ...E.nouvelleAnnexe(), nom: 'schema.png', legende: 'Schéma de signalisation fictif', donnees: PNG_URL, largeur: 2, hauteur: 2, ...x });
const docxTexte = (a, o = {}) => morceaux(texteDocument(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX, ...o })), 'word/document.xml')));
const acteTexte = (a, o = {}) => morceaux(A.lignesActe(A.contenuActe(a, o), { image: true }));
const relu = s => { const r = PJ.lireProjet(enJSON(s, 5), { commune: COMMUNE }); assert.ok(r.ok, (r.erreurs || []).join(' | ')); return r.saisie; };

essai('noms (décision 1) : personne physique refusée partout, raison sociale permise partout ; même règle au visa de la demande', () => {
  for (const t of ['M. Exemple', 'Madame Exemple', 'Jean EXEMPLE', 'Marie EXEMPLE et Fils', 'Fictif EI', 'micro-entreprise Fictive Durand'])
    assert.ok(E.personnePhysique(t), t);
  for (const t of ['Entreprise Jean EXEMPLE', 'Société Marie EXEMPLE', 'TRAVAUX FICTIFS SAS', 'la société Travaux Fictifs', 'société d’autoroutes fictive', 'Le CEI de Ville-Nord', 'Mesure PR', 'Voie BAU', 'Vu le décret n° 2006-304'])
    assert.ok(!E.personnePhysique(t), t);
  const s = saisieEtat('etat-chantier', { ex: { objet: 'les travaux de la société Travaux Fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500', undefined, 'par l’entreprise Travaux Fictifs')])],
    intervenants: [{ ...E.nouvelIntervenant('travaux'), denomination: 'Entreprise Jean EXEMPLE' }] } });
  s.considerants.ajoutes = ['Considérant la demande de la société Travaux Fictifs ;'];
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  const r = demande({ raison_sociale: 'Entreprise Jean EXEMPLE', forme: '' });
  assert.ok(!bloquantsE(r).some(c => c.id === 'etat-demande-personne'), 'la même raison sociale passe aussi au visa de la demande');
  // commune : inchangé (aucun nom, même d'entreprise)
  assert.ok(P.contientPersonne('la société Travaux Fictifs'));
});
essai('responsable et téléphone d’un intervenant : permis dans leurs champs (non contrôlés), écrits dans l’acte, en colonnes du tableau ; rôle « Exploitation »', () => {
  assert.equal(E.ROLES.exploitation.libelle, 'Exploitation');
  const s = saisieEtat('etat-incident', { ex: { objet: 'l’inondation fictive de la chaussée', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])],
    intervenants: [{ ...E.nouvelIntervenant('exploitation'), denomination: 'District fictif', responsable: 'Jean EXEMPLE', telephone: '06 00 00 00 00' }] } });
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  assert.ok(!controlesE(s).some(c => /contact/.test(c.id)), 'téléphone du responsable non contrôlé');
  const a = construireE(s);
  assert.equal(a.articles.find(x => x.intitule === 'Exploitation').texte, 'L’exploitation de la route est assurée par : District fictif (responsable : Jean EXEMPLE, tél. 06 00 00 00 00).');
  s.exploitation.tableaux_intervenants = true;
  assert.deepEqual(construireE(s).articles.find(x => x.intitule === 'Exploitation').blocs[1].tableau.colonnes, ['Dénomination', 'Coordonnées', 'Responsable', 'Téléphone']);
  assert.deepEqual(relu(s).exploitation.intervenants[0], s.exploitation.intervenants[0]);
  // le nom hors de son champ reste refusé
  s.exploitation.intervenants[0].denomination = 'Jean EXEMPLE';
  assert.ok(bloquantsE(s).some(c => c.id.startsWith('etat-personne-intervenant')));
});
essai('images jointes (cas 247) : après un article ou en annexe, légende ; aperçu, PDF et .docx (texte = acte), rien d’envoyé ; projet relu', () => {
  const s = clone(FAMILLES['fermeture de nuit avec déviation']);
  s.exploitation.annexes = [imageJointe({ place: 'Mesures d’exploitation' }), imageJointe({ legende: 'Plan de balisage fictif', donnees: PNG_URL.replace('png', 'png'), place: 'annexe' })];
  const a = construireE(s);
  assert.deepEqual(a.articles.find(x => x.intitule === 'Mesures d’exploitation').figures.map(f => f.legende), ['Schéma de signalisation fictif']);
  assert.deepEqual(a.images_annexe.map(f => f.legende), ['Plan de balisage fictif']);
  const k = A.contenuActe(a);
  assert.equal(k.annexe.titre, 'Annexe : schémas de signalisation et documents joints');
  const h = A.rendreActe(a);
  assert.equal((h.match(/<figure class="acte-figure"><img src="data:image\/png;base64,/g) || []).length, 2);
  assert.match(h, /<figcaption>Figure 1 : Schéma de signalisation fictif<\/figcaption>/); assert.match(h, /Figure 2 : Plan de balisage fictif/);
  // .docx : deux images, relations, type de contenu ; même texte que l'acte
  const z = lireZip(D.docxDeLActe(a, { date: DATE_DOCX }));
  assert.ok(partie(z, 'word/media/figure-1.png') && partie(z, 'word/media/figure-2.png'));
  assert.match(partie(z, 'word/_rels/document.xml.rels'), /Id="rIdFig2"[^>]*Target="media\/figure-2\.png"/);
  assert.match(partie(z, '[Content_Types].xml'), /Extension="png"/);
  xmlBienForme(partie(z, 'word/document.xml'));
  assert.deepEqual(docxTexte(a), morceaux(A.lignesActe(k, { image: false })));
  // seule, en annexe : une annexe « documents joints »
  const t = clone(FAMILLES.incident); t.exploitation.annexes = [imageJointe()];
  const kt = A.contenuActe(construireE(t));
  assert.equal(kt.annexe.titre, 'Annexe : documents joints');
  assert.deepEqual(docxTexte(construireE(t)), acteTexte(construireE(t)));
  // image abîmée : bloquante, jamais dans l'acte ; trop d'images ; légende absente « à vérifier »
  const u = clone(t); u.exploitation.annexes = [imageJointe({ donnees: 'data:image/svg+xml;base64,PHN2Zz4=' }), imageJointe({ legende: '' })];
  const cu = controlesE(u);
  assert.ok(cu.some(c => c.id === 'etat-annexe-0' && c.niveau === 'bloquant')); assert.ok(cu.some(c => c.id === 'etat-annexe-legende-1' && c.niveau === 'à vérifier'));
  assert.ok(!A.rendreActe(construireE(u)).includes('svg+xml'));
  assert.deepEqual(relu(s).exploitation.annexes, s.exploitation.annexes);
  for (const f of [d => { d.donnees = 'data:text/html;base64,AAAA'; }, d => { d.donnees = `data:image/png;base64,${'A'.repeat(E.MAX_ANNEXE_DATA_URL)}`; }, d => { d.x = 1; }, d => { d.largeur = 0; }]) {
    const j = JSON.parse(enJSON(s, 5)); f(j.saisie.exploitation.annexes[0]);
    assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false, f.toString());
  }
  // le texte hors images reste borné à 512 Ko
  assert.equal(PJ.TAILLE_TEXTE, 512 * 1024); assert.ok(PJ.TAILLE_MAX >= PJ.TAILLE_TEXTE + E.MAX_ANNEXES * E.MAX_ANNEXE_DATA_URL);
  // crochet des schémas du guide : présent, vide
  assert.deepEqual(SR.SCHEMAS_GUIDE_PAR_MESURE, {}); assert.deepEqual(SR.schemasGuidePour(s.exploitation), []);
  // brouillon : sans les images si le stockage est trop petit
  const petit = { m: new Map(), getItem(k) { return this.m.get(k) ?? null; }, setItem(k, v) { if (v.length > 20000) throw new Error('plein'); this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const lourd = clone(s); lourd.exploitation.annexes = [imageJointe({ donnees: `data:image/png;base64,${'A'.repeat(30000)}` })];
  assert.equal(B.ecrireBrouillon(petit, lourd), 'sans-images'); assert.deepEqual(B.lireBrouillon(petit).exploitation.annexes, []);
  assert.equal(B.ecrireBrouillon(petit, clone(FAMILLES.incident)), true);
});
essai('signataire (cas 040, 122) : fonction libre, accord, « par subdélégation » partout (bloc et visas), adjointe bien écrite', () => {
  const s = saisieEtat('etat-chantier', { signataire: 'etat-adjoint', ex: { objet: 'des travaux de fauchage', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])] } });
  let a = construireE(s);
  assert.equal(a.signataire.fonction, 'L’adjoint au chef du service ou du district');
  s.exploitation.signature = { fonction: '', formule: 'subdelegation', genre: 'f' };
  a = construireE(s);
  assert.equal(a.signataire.fonction, 'L’adjointe au chef du service ou du district');
  assert.equal(a.signataire.formule, 'Pour le préfet et par subdélégation,');
  assert.ok(a.visas.some(v => /portant subdélégation de signature/.test(v)));
  s.exploitation.signature = { fonction: 'Le chef du district fictif', formule: 'subdelegation', genre: '' };
  assert.equal(construireE(s).signataire.fonction, 'Le chef du district fictif');
  const t = texteActeE(construireE(s));
  assert.match(t, /Pour le préfet et par subdélégation,\nLe chef du district fictif/);
  // directeur : délégation ; subdélégation choisie → visa de subdélégation ajouté
  const d = saisieEtat('etat-chantier', { signataire: 'etat-directeur', ex: { objet: 'des travaux', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])] } });
  assert.ok(!construireE(d).visas.some(v => /subdélégation/.test(v)));
  d.exploitation.signature.formule = 'subdelegation';
  assert.ok(construireE(d).visas.some(v => /subdélégation/.test(v)));
  // préfète
  const p = saisieEtat('etat-chantier', { signataire: 'etat-prefet', ex: { objet: 'des travaux', signature: { fonction: '', formule: '', genre: 'f' } } });
  assert.equal(construireE(p).signataire.fonction, 'La préfète'); assert.equal(construireE(p).signataire.formule, '');
  assert.deepEqual(relu(s).exploitation.signature, s.exploitation.signature);
});
essai('visas du district : références saisies (plus de « [à compléter] »), visas du district à leur place, ordre et texte modifiables', () => {
  const s = clone(FAMILLES.incident);
  s.exploitation.references = { departement: 'du Département-Fictif', nomination: '1er janvier 2026', reseau: 'n° 0000-01 du 2 janvier 2026', delegation: 'n° 0000-02 du 3 janvier 2026', subdelegation: 'n° 0000-03 du 4 janvier 2026', organisation: 'n° 0000-04 du 5 janvier 2026' };
  let a = construireE(s);
  assert.ok(!a.visas.some(v => /à compléter/.test(v)), a.visas.join('\n'));
  assert.ok(!controlesE(s).some(c => c.id === 'etat-a-completer'));
  assert.ok(a.visas.includes('Vu le décret du Président de la République du 1er janvier 2026 portant nomination du préfet du Département-Fictif ;'));
  const vg = M.visasGeneres(s, {});
  s.exploitation.visas_liste = E.ajouterVisasDistrict(s.exploitation, vg);
  a = construireE(s);
  const i = id => a.visas.findIndex(v => v.includes(id));
  assert.ok(i('n° 82-389') === i('loi n° 82-213') + 1, 'décret de 1982 après la loi de 1982');
  assert.ok(i('n° 2010-146') === i('n° 2004-374') + 1);
  assert.ok(i('26 mai 2006') === i('n° 2006-304') + 1 && i('portant organisation de la direction') === i('26 mai 2006') + 1);
  assert.match(a.visas[i('portant organisation')], /n° 0000-04 du 5 janvier 2026/);
  // déplacer, modifier, retirer
  const l = s.exploitation.visas_liste; [l[0], l[1]] = [l[1], l[0]];
  l.find(v => v.id === 'etat-voirie').texte = 'Vu le code de la voirie routière, modifié ;';
  a = construireE(s);
  assert.match(a.visas[0], /^Vu le code de la voirie routière, modifié ;$/); assert.match(a.visas[1], /^Vu le code de la route/);
  s.visas.retires = ['etat-coordination']; assert.ok(!construireE(s).visas.some(v => /note technique/.test(v)));
  // un visa du modèle devenu nécessaire est inséré après son prédécesseur ; un visa du modèle disparu n'est plus écrit
  s.signataire = 'etat-directeur'; assert.ok(!construireE(s).visas.some(v => /subdélégation/.test(v)));
  s.signataire = 'etat-chef'; const v2 = construireE(s).visas; assert.ok(v2.findIndex(v => /subdélégation/.test(v)) === v2.findIndex(v => /délégation de signature au directeur/.test(v)) + 1);
  const r = relu(s); assert.deepEqual(r.exploitation.visas_liste, s.exploitation.visas_liste); assert.deepEqual(r.exploitation.references, s.exploitation.references);
  const j = JSON.parse(enJSON(s, 5)); j.saisie.exploitation.visas_liste[0].id = '__proto__';
  assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false);
});
essai('règlement permanent (cas 060) : date de prise d’effet écrite ; n° à abroger longs et multiples ; formule d’abrogation ; rubriques', () => {
  const s = clone(FAMILLES['règlement de circulation permanent']);
  let a = construireE(s);
  assert.match(a.articles[0].texte, /est fixée par le présent arrêté, à compter du 1er février 2027\.$/);
  s.periode.heure_effet = '06:00';
  s.abroge = ['00.DST.000', '00.DST.001-bis', 'X'.repeat(200)];
  a = construireE(s);
  assert.match(a.articles[0].texte, /^Le présent arrêté abroge et remplace les arrêtés n° 00\.DST\.000, n° 00\.DST\.001-bis et n° X+ à compter du 1er février 2027 à 6 h\.$/);
  for (const [k, v] of [['abroge', 'abroge les'], ['annule-remplace', 'annule et remplace les'], ['annule', 'annule les']]) {
    s.exploitation.abrogation = k; assert.match(construireE(s).articles[0].texte, new RegExp(`^Le présent arrêté ${v} arrêtés`), k);
  }
  assert.equal(PJ.LIMITES.abroge_numero, 300);
  assert.deepEqual(relu(s).abroge, s.abroge); assert.equal(relu(s).exploitation.abrogation, 'annule');
  // rubriques types du règlement : vitesses, dépassement, interdictions, TMD, gabarit (blocs types)
  for (const id of ['vitesses', 'depassement', 'interdictions', 'tmd', 'gabarit']) assert.ok(E.blocType(id), id);
  const r = clone(s); r.exploitation.sequences = []; for (const id of ['vitesses', 'gabarit']) E.ajouterBlocType(r.exploitation, id);
  assert.deepEqual(construireE(r).articles.map(x => x.intitule).filter(t => /vitesse|gabarit/i.test(t)), ['Limitation des vitesses', 'Gabarit']);
});
essai('une paire de PR par route (cas 060) : champ d’application et intitulé ; à vérifier si plusieurs routes sous une seule paire ; projet relu', () => {
  const s = clone(FAMILLES['règlement de circulation permanent']);
  s.exploitation.routes = [{ route: 'A00', de: '', vers: '' }, { route: 'A01', de: '', vers: '' }, { route: 'A02', de: '', vers: '' }];
  s.exploitation.pr_de = '0+000'; s.exploitation.pr_a = '9+000';
  assert.ok(controlesE(s).some(c => c.id === 'etat-pr-routes' && c.niveau === 'à vérifier'));
  Object.assign(s.exploitation.routes[0], { pr_de: '0+000', pr_a: '12+000' }); Object.assign(s.exploitation.routes[1], { pr_de: '0+000', pr_a: '3+500' });
  const a = construireE(s);
  assert.match(a.intitule, /sur l’autoroute A00, entre les PR 0\+000 et 12\+000, sur l’autoroute A01, entre les PR 0\+000 et 3\+500 et sur l’autoroute A02, entre les PR 0\+000 et 9\+000/);
  assert.match(a.articles[0].texte, /sur l’autoroute A01, entre les PR 0\+000 et 3\+500/);
  assert.ok(!controlesE(s).some(c => c.id === 'etat-pr-routes'));
  s.exploitation.routes[2].pr_a = 'dix'; assert.ok(controlesE(s).some(c => c.id === 'etat-route-pr-2'));
  s.exploitation.routes[2].pr_a = '1+200';
  assert.deepEqual(relu(s).exploitation.routes, s.exploitation.routes);
  // une seule route : inchangé
  assert.equal(E.lieuEtat(FAMILLES.incident.exploitation), 'sur l’autoroute A00, entre les PR 10+000 et 12+500, dans le sens 2, de Ville-Sud vers Ville-Nord');
});
essai('fin liée à un événement (cas 249) : aucun bloquant, texte cohérent ; décocher « temporaire » garde le début et alerte', () => {
  const s = saisieEtat('etat-incident', { periode: { mode: 'evenement', debut: '2027-01-12', heure_debut: '16:00', fin: '', heure_fin: '', fin_evenement: 'au retrait des eaux' },
    ex: { objet: 'l’inondation fictive de la chaussée', sequences: [seqE('A00', 'deux', [mes('coupure', '10+000', '12+500')])] } });
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  assert.ok(Ctl.telechargeable(controlesE(s), true));
  const a = construireE(s);
  assert.match(a.intitule, /, à compter du 12 janvier 2027 à 16 h et jusqu’au retrait des eaux,/);
  assert.match(a.articles[0].texte, /à compter du 12 janvier 2027 à 16 h et jusqu’au retrait des eaux\.$/);
  assert.ok(!/au …|\[/.test(texteActeE(a).replace(/\[À compléter[^\]]*\]|\[[^\]]*à compléter\]/g, '')));
  s.periode.fin_evenement = 'jusqu’à la fin de l’intervention';
  assert.match(construireE(s).intitule, /et jusqu’à la fin de l’intervention/);
  s.periode.fin_evenement = '';
  assert.ok(controlesE(s).some(c => c.id === 'etat-fin-evenement' && c.niveau === 'à vérifier'));
  assert.equal(relu(s).periode.mode, 'evenement');
  // pour une commune, le mode est permis depuis le 23/12/2026 (« jusqu'à la fin des travaux », section 17)
  const c = JSON.parse(enJSON(saisie('vitesse'), 3)); c.saisie.periode.mode = 'evenement';
  assert.equal(PJ.lireProjet(JSON.stringify(c), { commune: COMMUNE }).ok, true);
  // permanent pour une opération qui a une fin : « à vérifier » ; la date et l'heure de début sont gardées comme prise d'effet
  const p = clone(FAMILLES.incident); p.type = 'permanent'; Object.assign(p.periode, { effet: 'date', date_effet: '2026-12-16', heure_effet: '06:00' });
  assert.ok(controlesE(p).some(c => c.id === 'etat-permanent' && c.niveau === 'à vérifier'));
  assert.match(construireE(p).articles[0].texte, /à compter du 16 décembre 2026 à 6 h\.$/);
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(app, /Object\.assign\(p, \{ effet: 'date', date_effet: p\.debut, heure_effet: p\.heure_debut \|\| '' \}\)/, 'la page garde le début au décochage');
});
essai('modificatif (cas 203) : plusieurs arrêtés modifiés, période dans l’intitulé et dans un article ; contrôles ; projet relu', () => {
  const s = saisieEtat('etat-modificatif', { periode: { debut: '2027-01-11', heure_debut: '08:00', fin: '2027-01-11', heure_fin: '17:00' }, type: 'temporaire', ex: { sequences: [] } });
  s.exploitation.modificatif = { ...E.nouveauModificatif(), numero: '00-001', date: '2020-03-12', objet: 'réglementation de la circulation sur l’autoroute A00',
    autres: [{ ...E.nouvelArreteModifie(), numero: '00-002', date: '2021-04-01' }, { ...E.nouvelArreteModifie(), numero: '00-003', date: '2022-05-02' }],
    modifications: [{ ...E.nouvelleModification('mots'), article: '3', ancien: '90 km/h', texte: '70 km/h' }, { ...E.nouvelleModification('mots'), article: '2', ancien: '90 km/h', texte: '70 km/h', cible: 1 }, { ...E.nouvelleModification('abroge'), article: '4', cible: 2 }] };
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  const a = construireE(s);
  assert.equal(a.intitule, 'Arrêté temporaire modifiant les arrêtés préfectoraux n° 00-001 du 12 mars 2020, n° 00-002 du 1er avril 2021 et n° 00-003 du 2 mai 2022, le 11 janvier 2027, de 8 h à 17 h');
  assert.equal(a.visas.filter(v => /^Vu l’arrêté préfectoral n° 00-00\d/.test(v)).length, 3);
  assert.match(a.articles[1].texte, /^À l’article 2 de l’arrêté préfectoral n° 00-002 du 1er avril 2021 susvisé/);
  assert.match(a.articles[2].texte, /^L’article 4 de l’arrêté préfectoral n° 00-003 du 2 mai 2022 susvisé est abrogé\.$/);
  assert.equal(a.articles.find(x => x.intitule === 'Durée').texte, 'Les dispositions du présent arrêté s’appliquent le 11 janvier 2027, de 8 h à 17 h ; à leur terme, les dispositions modifiées s’appliquent de nouveau.');
  assert.ok(!controlesE(s).some(c => c.id === 'etat-modif-double-1'), 'même n° d’article dans deux arrêtés : pas un doublon');
  s.exploitation.modificatif.autres[1].date = ''; s.exploitation.modificatif.modifications[0].cible = 7;
  const ids = bloquantsE(s).map(c => c.id); assert.ok(ids.includes('etat-modif-date-3') && ids.includes('etat-modif-cible-0'));
  s.exploitation.modificatif.autres[1].date = '2022-05-02'; s.exploitation.modificatif.modifications[0].cible = 0;
  assert.deepEqual(relu(s).exploitation.modificatif, s.exploitation.modificatif);
  // ancien modificatif (un seul arrêté, sans « autres » ni « cible ») : inchangé
  const v = clone(s); v.exploitation.modificatif.autres = []; v.exploitation.modificatif.modifications = [{ ...E.nouvelleModification('abroge'), article: '4' }]; delete v.exploitation.modificatif.modifications[0].cible;
  assert.match(construireE(v).intitule, /^Arrêté temporaire modifiant l’arrêté préfectoral n° 00-001 du 12 mars 2020 portant réglementation/);
});
essai('acte sans mesure de circulation (cas 030) : titre « autorisant », article « Autorisation », pas d’article « Signalisation » vide', () => {
  const s = saisieEtat('etat-chantier', { ex: { cadre: 'autorisation', objet: 'la mise en place de deux grues à tour en surplomb de la route', signalisation: '', sequences: [] } });
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  assert.ok(!controlesE(s).some(c => c.id === 'etat-signalisation'));
  const a = construireE(s);
  assert.match(a.intitule, /^Arrêté temporaire autorisant la mise en place de deux grues à tour en surplomb de la route sur l’autoroute A00/);
  assert.deepEqual(a.articles.map(x => x.intitule), ['Autorisation', 'Opposabilité et recours', 'Exécution et diffusion']);
  assert.ok(!/\[service ou entreprise à indiquer\]|portant réglementation/.test(texteActeE(a)));
  // prescriptions s'il y a des mesures ; article « Signalisation » forcé si voulu ; renvoi de « Responsabilité » sans numéro faux
  s.exploitation.sequences = [seqE('A00', 'deux', [mes('libre', '', '', '', 'la grue ne survole pas la chaussée en dehors des heures de levage')])];
  assert.ok(construireE(s).articles.some(x => x.intitule === 'Prescriptions'));
  s.exploitation.signalisation = 'l’entreprise Travaux Fictifs';
  assert.ok(construireE(s).articles.some(x => x.intitule === 'Signalisation'));
  const t = clone(FAMILLES.incident); t.exploitation.signalisation_article = false; t.exploitation.responsabilite = true;
  const b = construireE(t);
  assert.ok(!b.articles.some(x => x.intitule === 'Signalisation')); assert.match(b.articles.find(x => x.intitule === 'Responsabilité').texte, /^Les mesures prennent effet à la mise en place de la signalisation prévue et cessent/);
  assert.equal(E.MODELES_ETAT.length, 9, 'aucun modèle ajouté');
  assert.equal(relu(s).exploitation.cadre, 'autorisation');
});
essai('types de mesures ajoutés et poids visé : alternat, élargissement, dépasser (tous), gabarit, sortie obligatoire ; PTAC, PTRA, poids réel', () => {
  const t = m => E.sequenceTexte({ routes: [{ route: 'A00' }] }, seqE('A00', 'deux', [m]));
  assert.match(t(mes('alternat', '1+000', '1+800')), /neutralisation alternée de la voie de gauche et de la voie de droite entre les PR 1\+000 et 1\+800\.$/);
  assert.match(t(mes('alternat', '1+000', '', 'par feux tricolores')), /alternat de la circulation par feux tricolores au PR 1\+000/);
  assert.match(t(mes('elargissement', '', '', '3,50 m pour la voie de droite')), /élargissement des voies de circulation à 3,50 m pour la voie de droite\.$/);
  assert.match(t(mes('depassement_tous', '2+000', '4+000')), /interdiction de dépasser pour tous les véhicules entre les PR/);
  assert.match(t(mes('gabarit', '', '', 4.3)), /hauteur, chargement compris, excède 4,3 mètres/);
  assert.match(t(mes('gabarit_largeur', '', '', 2.6)), /largeur, chargement compris, excède 2,6 mètres/);
  assert.match(t(mes('sortie', '5+000', '', 'par l’échangeur n° 0')), /sortie obligatoire de tous les véhicules par l’échangeur n° 0 au PR 5\+000/);
  assert.match(t(mes('tonnage', '', '', 19)), /poids total autorisé en charge excède 19 tonnes/);
  assert.match(t({ ...mes('tonnage', '', '', 19), poids: 'ptra' }), /poids total roulant autorisé excède 19 tonnes/);
  assert.match(t({ ...mes('depassement', '', '', 3.5), poids: 'reel' }), /poids total réel en circulation excède 3,5 tonnes/);
  const s = saisieEtat('etat-chantier', { ex: { objet: 'des travaux fictifs', sequences: [seqE('A00', 'deux', [mes('alternat'), mes('elargissement'), mes('depassement_tous'), mes('gabarit'), mes('sortie'), { ...mes('tonnage', '', '', 19), poids: 'ptra' }])] } });
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  assert.deepEqual(relu(s).exploitation.sequences[0].mesures, s.exploitation.sequences[0].mesures);
  const j = JSON.parse(enJSON(s, 5)); j.saisie.exploitation.sequences[0].mesures[5].poids = 'brut';
  assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false);
});
essai('tableau à colonnes définies (cas 049, 7 colonnes) : titres, sources, cellules saisies ; aperçu et .docx ; projet relu', () => {
  const cols = [['Phase', 'libre'], ['Mesure', 'mesure'], ['PR', 'pr'], ['Voie', 'libre'], ['Côté', 'libre'], ['Valeur', 'valeur'], ['Observation', 'precision']].map(([titre, source]) => ({ titre, source }));
  const q = seqE('A00', '1', [{ ...mes('libre', '1+000', '1+200', '', 'fermeture de la voie'), cellules: ['Nuit 1', 'voie de droite', 'droite'] }, { ...mes('vitesse', '2+000', '3+000', 70, 'au droit du chantier'), cellules: ['Nuit 2', 'toutes', '—'] }], { tableau: true, colonnes: cols });
  const s = saisieEtat('etat-chantier', { ex: { objet: 'des travaux fictifs', sequences: [q] } });
  const tb = construireE(s).articles.find(x => x.intitule === 'Mesures d’exploitation').blocs[1].tableau;
  assert.deepEqual(tb.colonnes, ['Phase', 'Mesure', 'PR', 'Voie', 'Côté', 'Valeur', 'Observation']);
  assert.deepEqual(tb.lignes[0], ['Nuit 1', 'fermeture de la voie', '1+000 → 1+200', 'voie de droite', 'droite', '—', '—']);
  assert.deepEqual(tb.lignes[1], ['Nuit 2', 'Limitation de la vitesse de tous les véhicules à 70 km/h', '2+000 → 3+000', 'toutes', '—', '70 km/h', 'au droit du chantier']);
  assert.deepEqual(bloquantsE(s).map(c => c.id), []);
  const a = construireE(s);
  assert.deepEqual(docxTexte(a), morceaux(A.lignesActe(A.contenuActe(a), { image: false })));
  assert.match(partie(lireZip(D.docxDeLActe(a, { date: DATE_DOCX })), 'word/document.xml'), /(<w:gridCol w:w="\d+"\/>){7}/);
  assert.deepEqual(relu(s).exploitation.sequences[0], s.exploitation.sequences[0]);
  // sans colonnes : le tableau proposé, inchangé
  assert.deepEqual(E.tableauMesures([mes('coupure', '1+000', '2+000')]).colonnes, ['Mesure', 'PR', 'Précision']);
});
essai('jours de la semaine par séquence (70 fichiers) : « du lundi au jeudi, hors jours fériés », listes, projet relu', () => {
  const t = x => E.sequenceTexte({ routes: [{ route: 'A00' }] }, seqE('A00', 'deux', [mes('coupure', '1+000', '2+000')], x));
  assert.match(t({ nuit_de: '21:00', nuit_a: '06:00', jours: ['lundi', 'mardi', 'mercredi', 'jeudi'], hors_feries: true }), /^Sur l’autoroute A00, dans les deux sens de circulation, chaque nuit, de 21 h à 6 h, du lundi au jeudi, hors jours fériés, la mesure suivante/);
  assert.match(t({ jours: ['samedi', 'dimanche'] }), /, les samedis et dimanches, la mesure/);
  assert.match(t({ jours: ['mercredi'] }), /, le mercredi, la mesure/);
  assert.doesNotMatch(t({ jours: [...M.JOURS] }), /lundi/);
  const s = saisieEtat('etat-chantier', { ex: { objet: 'des travaux fictifs', sequences: [seqE('A00', 'deux', [mes('coupure', '1+000', '2+000')], { jours: ['lundi', 'jeudi'], hors_feries: true })] } });
  assert.deepEqual(relu(s).exploitation.sequences[0].jours, ['lundi', 'jeudi']);
  const j = JSON.parse(enJSON(s, 5)); j.saisie.exploitation.sequences[0].jours = ['lundi', 'lundi'];
  assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false);
});
essai('forme : « d’Ambreville », plus de « de des », ni « bretelle d’accès bretelle », ni redite des séparateurs, ni « , » ; un jour seul ; intitulés personnalisés', () => {
  assert.equal(E.sensTexte('1', { de: 'Ambreville-Fictive', vers: 'Ville-Sud' }), 'dans le sens 1, d’Ambreville-Fictive vers Ville-Sud');
  assert.equal(E.sensTexte('2', { de: 'Ville-Nord', vers: 'Le Bourg-Fictif' }), 'dans le sens 2, du Bourg-Fictif vers Ville-Nord');
  const s = saisieEtat('etat-chantier', { periode: { debut: '2027-06-08', heure_debut: '09:00', fin: '2027-06-08', heure_fin: '16:30' }, ex: { objet: 'des travaux de fauchage',
    sequences: [seqE('A00', '1', [mes('bretelle', '11+000', '', 'd’accès', 'bretelle d’accès n° 0'), mes('protection', '', '', undefined, 'par une file de séparateurs en béton'), mes('tonnage', '', '', 19, ', sauf desserte')])] } });
  const t = texteActeE(construireE(s));
  assert.ok(!/\bde des\b|bretelle d’accès bretelle|séparateurs modulaires de voie par une file| ,|,\./.test(t), t);
  assert.match(t, /Dans le cadre des travaux de fauchage/); assert.match(t, /fermeture de la bretelle d’accès n° 0 au PR 11\+000/);
  assert.match(t, /protection de la zone de chantier par une file de séparateurs en béton/);
  assert.match(construireE(s).intitule, /, le 8 juin 2027, de 9 h à 16 h 30,/);
  // intitulés personnalisés : l'intitulé proposé reste la clé ; renvoi à « Signalisation » gardé
  s.exploitation.titres = { 'Mesures d’exploitation': 'Mesures de police', Signalisation: 'Signalisation temporaire' };
  s.exploitation.responsabilite = true;
  const a = construireE(s);
  assert.ok(a.articles.some(x => x.intitule === 'Mesures de police')); const n = a.articles.findIndex(x => x.intitule === 'Signalisation temporaire') + 1;
  assert.match(a.articles.find(x => x.intitule === 'Responsabilité').texte, new RegExp(`prévue à l’article ${n} `));
  assert.deepEqual(relu(s).exploitation.titres, s.exploitation.titres);
});
essai('page (lot « fond ») : champs nouveaux présents et bornés ; aucun appel extérieur ajouté', () => {
  const h = PAGES[0][1], app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  for (const id of ['choix-evenement', 'fin-evenement', 'heure-effet', 'bloc-fin', 'bloc-heure-fin']) assert.ok(h.includes(`id="${id}"`), id);
  assert.match(h, /id="fin-evenement" maxlength="200"/); assert.equal(PJ.LIMITES.motif, 200);
  for (const x of ['rendreSignature', 'rendreAnnexes', 'rendreTitres', 'rendreColonnes', 'rendreVisasEtat', 'data-visas-district', 'abrogation-formule', 'reduireImage', 'data-ex-jour', 'data-ex-cellule'])
    assert.ok(app.includes(x), x);
  assert.ok(!/fetch\([^)]*annexe/i.test(app), 'image jointe jamais envoyée');
});

titre('15. Lot « ergonomie » des arrêtés d’un district (22/12/2026) : calendrier, tableau, sens des PR, profil, reprise');
const CAL = await imp('calendrier.mjs'), TM = await imp('tableau-mesures.mjs'), PF = await imp('profil.mjs');
const plage = (type, fenetres, de, a, x = {}) => ({ ...CAL.nouvellePlage(type), fenetres: fenetres.map(([du, au]) => ({ du, au })), de, a, ...x });
// stockage factice (localStorage)
const faux = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

essai('calendrier : une nuit qui passe minuit (21 h → 6 h) finit le lendemain ; la période de l’arrêté en est déduite', () => {
  const p = plage('nuits', [['2027-04-07', '2027-04-07']], '21:00', '06:00');
  assert.deepEqual(CAL.intervallesPlage(p), [{ debut: '2027-04-07T21:00', fin: '2027-04-08T06:00' }]);
  assert.equal(CAL.plageTexte(p), 'la nuit du 7 au 8 avril 2027, de 21 h à 6 h');
  assert.deepEqual(CAL.periodeDesPlages([p]), { debut: '2027-04-07', heure_debut: '21:00', fin: '2027-04-08', heure_fin: '06:00' });
  // nuit de fin de mois et de fin d'année
  assert.equal(CAL.plageTexte(plage('nuits', [['2027-12-31', '2027-12-31']], '22:00', '05:00')), 'la nuit du 31 décembre 2027 au 1er janvier 2028, de 22 h à 5 h');
  assert.equal(CAL.plageTexte(plage('nuits', [['2027-04-30', '2027-04-30']], '22:00', '05:00')), 'la nuit du 30 avril au 1er mai 2027, de 22 h à 5 h');
});
essai('calendrier : nuits listées, fenêtres discontinues, jours de la semaine et jours fériés exclus', () => {
  assert.equal(CAL.plageTexte(plage('nuits', [['2027-04-07', '2027-04-09']], '21:00', '06:00')), 'les nuits du 7 au 8, du 8 au 9 et du 9 au 10 avril 2027, de 21 h à 6 h');
  const d = plage('nuits', [['2027-05-03', '2027-05-07'], ['2027-05-10', '2027-05-14']], '20:00', '06:00', { jours: ['lundi', 'mardi', 'mercredi', 'jeudi'], hors_feries: true });
  // 6 mai 2027 = Ascension (jeudi) : exclu
  assert.deepEqual(CAL.joursDePlage(d), ['2027-05-03', '2027-05-04', '2027-05-05', '2027-05-10', '2027-05-11', '2027-05-12', '2027-05-13']);
  assert.match(CAL.plageTexte(d), /^chaque nuit du lundi au jeudi, hors jours fériés, de 20 h à 6 h, du 3 mai 2027 à 20 h au 6 mai 2027 à 6 h et du 10 mai 2027 à 20 h au 14 mai 2027 à 6 h$/);
  assert.deepEqual(CAL.periodeDesPlages([d]), { debut: '2027-05-03', heure_debut: '20:00', fin: '2027-05-14', heure_fin: '06:00' });
  assert.ok(CAL.estFerie('2028-04-17') && CAL.estFerie('2027-03-29') && !CAL.estFerie('2027-03-30'), 'lundis de Pâques 2028 et 2027');
  const j = plage('jours', [['2027-06-01', '2027-06-04']], '09:00', '16:30');
  assert.equal(CAL.plageTexte(j), 'chaque jour, de 9 h à 16 h 30, du 1er au 4 juin 2027');
});
essai('calendrier : première et deuxième partie de nuit (« Scinder ») ; la deuxième commence le lendemain', () => {
  const l = [plage('nuits', [['2027-04-07', '2027-04-08']], '21:00', '06:00')];
  const id = CAL.scinderNuit(l, 'P1', '01:00');
  assert.equal(id, 'P2'); assert.equal(l.length, 2);
  assert.equal(CAL.plageTexte(l[0]), 'les nuits du 7 au 8 et du 8 au 9 avril 2027, en première partie de nuit, de 21 h à 1 h');
  assert.deepEqual(CAL.intervallesPlage(l[1])[0], { debut: '2027-04-08T01:00', fin: '2027-04-08T06:00' });
  assert.deepEqual(CAL.periodeDesPlages(l), { debut: '2027-04-07', heure_debut: '21:00', fin: '2027-04-09', heure_fin: '06:00' });
});
essai('calendrier : plus d’heure par défaut pour l’État ; la période se calcule (ou reste à la main) ; plage écrite une fois dans l’acte', () => {
  const n = M.nouvelleSaisie('etat-fermeture');
  assert.equal(n.periode.heure_debut, ''); assert.equal(n.periode.heure_fin, '');
  assert.equal(M.nouvelleSaisie('circ-sens-unique').periode.heure_debut, '08:00', 'parcours mairie inchangé');
  const s = saisieEtat('etat-fermeture', { periode: { debut: '', heure_debut: '', fin: '', heure_fin: '' } });
  s.exploitation.plages = [plage('nuits', [['2027-04-07', '2027-04-09']], '21:00', '06:00')];
  s.exploitation.sequences = [seqE('A00', 'pr-croissants', [mes('coupure', '10+000', '12+500')], { plage: 'P1' }), seqE('A00', 'pr-decroissants', [mes('coupure', '12+500', '10+000')], { plage: 'P1' })];
  CAL.appliquerCalendrier(s);
  assert.deepEqual([s.periode.debut, s.periode.heure_debut, s.periode.fin, s.periode.heure_fin], ['2027-04-07', '21:00', '2027-04-10', '06:00']);
  const t = texteActeE(construireE(s));
  assert.ok(t.includes('du 7 avril 2027 à 21 h au 10 avril 2027 à 6 h'), 'période calculée dans l’article 1er');
  assert.equal((t.match(/Les nuits du 7 au 8, du 8 au 9 et du 9 au 10 avril 2027, de 21 h à 6 h :/g) || []).length, 1, 'plage écrite une fois');
  assert.ok(t.includes('dans le sens de Ville-Nord vers Ville-Sud') && t.includes('dans le sens de Ville-Sud vers Ville-Nord'));
  assert.ok(!/8 h/.test(t), 'aucune heure de jour glissée dans un chantier de nuit');
  s.exploitation.periode_manuelle = true; s.periode.debut = '2027-04-08';
  assert.equal(CAL.appliquerCalendrier(s), null);
  assert.ok(controlesE(s).some(c => c.id === 'cal-hors-periode'), 'plages hors de la période fixée à la main');
});
essai('calendrier : contrôles (nuit qui ne passe pas minuit, jour inversé, dates manquantes, plage introuvable)', () => {
  const s = saisieEtat('etat-fermeture');
  s.exploitation.plages = [plage('nuits', [['2027-04-07', '2027-04-07']], '06:00', '21:00'), plage('jours', [['2027-04-07', '2027-04-07']], '18:00', '08:00', { id: 'P2' }), plage('continu', [['', '']], '08:00', '18:00', { id: 'P3' })];
  s.exploitation.sequences[0].plage = 'P9';
  const ids = controlesE(s).map(c => `${c.id}:${c.niveau}`);
  for (const x of ['cal-nuit-P1:à vérifier', 'cal-jour-P2:à vérifier', 'cal-dates-P3:bloquant', 'cal-ref-0:bloquant']) assert.ok(ids.includes(x), x);
});
essai('sens déduit de l’ordre des PR (abscisses de plus de 1 000 m comprises) ; alerte s’il est contredit, jamais inversé en silence', () => {
  assert.equal(E.sensDesPR('10+000', '12+500'), 'pr-croissants');
  assert.equal(E.sensDesPR('78+1229', '78+900'), 'pr-decroissants');
  assert.equal(E.sensDesPR('9+900', '10+000'), 'pr-croissants', 'le n° du PR d’abord, l’abscisse ensuite');
  assert.equal(E.sensDesPR('10+000', ''), '');
  const s = saisieEtat('etat-fermeture');
  s.exploitation.sequences = [seqE('A00', 'pr-croissants', [mes('coupure', '10+000', '12+500')])];
  TM.modifierLigne(s.exploitation, 0, 'pr_de', '14+000');  // l'agent saisit les PR à rebours : le sens suit
  assert.equal(TM.lignesDe(s.exploitation)[0].sens, 'pr-decroissants');
  TM.modifierLigne(s.exploitation, 0, 'sens', 'pr-croissants');  // puis il choisit le sens contraire : gardé et signalé
  assert.equal(s.exploitation.sequences[0].sens, 'pr-croissants');
  assert.ok(controlesE(s).some(c => c.id === 'sens-pr-0' && c.niveau === 'à vérifier'));
  // une plage de PR et un sens par route, dans l'article 1er
  s.exploitation.routes = [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud', pr_de: '10+000', pr_a: '12+500', sens: 'pr-croissants' }, { route: 'N000', de: 'Ville-Est', vers: 'Ville-Ouest', pr_de: '5+000', pr_a: '4+200', sens: 'pr-croissants' }];
  assert.equal(E.lieuEtat(s.exploitation), 'sur l’autoroute A00, entre les PR 10+000 et 12+500, dans le sens de Ville-Nord vers Ville-Sud et sur la route nationale 000, entre les PR 5+000 et 4+200, dans le sens de Ville-Est vers Ville-Ouest');
  assert.ok(controlesE(s).some(c => c.id === 'sens-route-1'), 'route N000 : PR décroissants, sens croissant choisi');
});
essai('tableau des mesures : ajouter, dupliquer, réordonner, retirer ; les lignes se regroupent en séquences ; même acte qu’au formulaire', () => {
  const s = saisieEtat('etat-chantier');
  const ex = s.exploitation;
  ex.sequences = [seqE('A00', '1', [mes('neutralisation', '10+000', '11+000', 'voie de droite (voie lente)'), mes('vitesse', '10+000', '11+200', 70)]), seqE('A00', '2', [mes('vitesse', '11+200', '10+000', 90)])];
  const avant = texteActeE(construireE(s));
  ex.sequences = TM.regrouper(TM.lignesDe(ex));
  assert.equal(texteActeE(construireE(s)), avant, 'aller-retour par le tableau : texte inchangé');
  assert.equal(TM.dupliquerLigne(ex, 0), 1); assert.equal(TM.nombreLignes(ex), 4); assert.equal(ex.sequences.length, 2);
  assert.ok(TM.deplacerLigne(ex, 3, -1)); // la ligne du sens 2 remonte entre deux lignes du sens 1 : trois séquences
  assert.deepEqual(ex.sequences.map(q => [q.sens, q.mesures.length]), [['1', 2], ['2', 1], ['1', 1]]);
  assert.ok(TM.retirerLigne(ex, 3));
  assert.deepEqual(ex.sequences.map(q => [q.sens, q.mesures.length]), [['1', 2], ['2', 1]]);
  assert.equal(TM.ajouterLigne(ex, 0, 'tmd'), 1); assert.equal(TM.lignesDe(ex)[1].m.type, 'tmd'); assert.equal(TM.lignesDe(ex)[1].sens, '1');
});
essai('une déviation par fermeture et l’échangeur dans la phrase de la mesure ; colonnes du tableau de l’acte seulement si elles servent', () => {
  const s = saisieEtat('etat-fermeture');
  s.exploitation.sequences = [seqE('A00', '1', [{ ...mes('bretelle', '12+300', '', 'de sortie'), echangeur: 'échangeur n° 00', deviation: 'la sortie n° 01 et la RD 000' }, { ...mes('coupure', '10+000', '12+500'), deviation: '' }])];
  const t = texteActeE(construireE(s));
  assert.ok(t.includes('fermeture de la bretelle de sortie au PR 12+300, échangeur n° 00, avec déviation par la sortie n° 01 et la RD 000 ;'), t);
  assert.ok(t.includes('coupure totale de la circulation entre les PR 10+000 et 12+500.'));
  s.exploitation.sequences[0].tableau = true;
  const tab = E.mesuresBlocs(s.exploitation).find(b => b.tableau)?.tableau;
  assert.deepEqual(tab.colonnes, ['Mesure', 'PR', 'Précision', 'Échangeur, bretelle', 'Déviation']);
  s.exploitation.sequences[0].mesures.forEach(m => { m.echangeur = ''; m.deviation = ''; });
  assert.deepEqual(E.mesuresBlocs(s.exploitation).find(b => b.tableau).tableau.colonnes, ['Mesure', 'PR', 'Précision'], 'colonnes d’avant');
});
essai('coller depuis un tableur : en-tête reconnu, type et sens devinés, valeur hors liste gardée en précision, rien de perdu', () => {
  const s = saisieEtat('etat-fermeture');
  const ex = s.exploitation;
  ex.plages = [plage('nuits', [['2027-04-07', '2027-04-09']], '21:00', '06:00'), plage('nuits', [['2027-04-12', '2027-04-12']], '22:00', '05:00', { id: 'P2' })];
  const texte = ['Plage\tRoute\tPR début\tPR fin\tSens\tMesure\tParamètre\tÉchangeur\tDéviation',
    'P1\tA00\t10+000\t12+500\t\tcoupure\t\t\tpar la sortie n° 00',
    '2\tA00\t12+300\t\t\tFermeture de bretelle\taccès\téchangeur n° 01\t',
    'P1\tA00\t14+000\t13+000\t\tvitesse\t70 km/h\t\t',
    'P1\tA00\t9+000\t\tdeux sens\tneutralisation\tvoie du milieu\t\t',
    'P1\tA00\t9+500\t\t\tpose de cônes\t\t\t'].join('\n');
  const r = TM.collerLignes(ex, texte);
  assert.equal(r.ajoutees, 5); assert.ok(r.remplace, 'la ligne vide du modèle est remplacée');
  const l = TM.lignesDe(ex);
  assert.deepEqual(l.map(x => [x.plage, x.m.type, x.sens]), [['P1', 'coupure', 'pr-croissants'], ['P2', 'bretelle', 'deux'], ['P1', 'vitesse', 'pr-decroissants'], ['P1', 'neutralisation', 'deux'], ['P1', 'libre', 'deux']]);
  assert.equal(l[0].m.deviation, 'par la sortie n° 00'); assert.equal(l[1].m.valeur, 'd’accès'); assert.equal(l[1].m.echangeur, 'échangeur n° 01'); assert.equal(l[2].m.valeur, 70);
  assert.equal(l[3].m.precision, 'voie du milieu'); assert.equal(l[4].m.precision, 'pose de cônes');
  assert.ok(r.notes.some(n => /hors de la liste/.test(n)) && r.notes.some(n => /non reconnue/.test(n)));
  // collage sans en-tête, séparé par « ; » : l'ordre des colonnes du tableau
  const r2 = TM.collerLignes(ex, 'P1;A00;20+000;21+000;;tonnage;19\n');
  assert.equal(r2.ajoutees, 1); assert.equal(TM.lignesDe(ex)[5].m.valeur, 19);
  assert.ok(texteActeE(construireE(s)).includes('avec déviation par la sortie n° 00'));
});
essai('profil du service : retenu, exporté, réimporté, appliqué à un arrêté neuf ; un profil abîmé ou étranger est refusé entier', () => {
  const s = saisieEtat('etat-fermeture');
  Object.assign(s.exploitation, { service: 'Direction fictive des routes, district de Ville-Nord', proposition: 'du chef du district fictif', diffusion: { execution: ['le chef du district'], information: ['le centre de gestion du trafic'] } });
  s.exploitation.references.delegation = 'n° 0000-00 du 1er janvier 2027';
  s.exploitation.intervenants = [{ ...E.nouvelIntervenant(), denomination: 'centre d’entretien fictif' }];
  s.signataire = 'etat-adjoint'; s.visas.libres = ['Vu l’avis fictif du service ;'];
  const img = { mode: 'depose', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', largeur: 10, hauteur: 8, nom: 'bloc.png' };
  const p = PF.profilDepuisSaisie(s, { nom: 'District de Ville-Nord', image: img });
  const st = faux();
  assert.ok(PF.ecrireProfil(st, p));
  const lu = PF.lireProfilStocke(st);
  assert.equal(lu.nom, 'District de Ville-Nord'); assert.equal(lu.image.largeur, 10);
  const r = PF.lireProfil(PF.profilVersJSON(lu));
  assert.ok(r.ok, r.message);
  const t = M.nouvelleSaisie('etat-chantier', { numero: 'EX-2027-002' });
  const faits = PF.appliquerProfil(t, r.profil);
  assert.ok(faits.includes('service') && faits.includes('signataire') && faits.includes('visas'));
  assert.equal(t.exploitation.service, s.exploitation.service); assert.equal(t.signataire, 'etat-adjoint');
  assert.equal(t.exploitation.references.delegation, 'n° 0000-00 du 1er janvier 2027'); assert.deepEqual(t.exploitation.diffusion, s.exploitation.diffusion);
  assert.equal(t.exploitation.sequences.length, M.nouvelleSaisie('etat-chantier').exploitation.sequences.length, 'les mesures ne viennent pas du profil');
  const abime = JSON.parse(PF.profilVersJSON(lu)); abime.profil.exploitation.intrus = 1;
  assert.equal(PF.lireProfil(JSON.stringify(abime)).ok, false);
  const faux2 = JSON.parse(PF.profilVersJSON(lu)); faux2.profil.exploitation.diffusion = { execution: 'pas une liste', information: [] };
  assert.equal(PF.lireProfil(JSON.stringify(faux2)).ok, false, 'lecteur strict des projets');
  assert.equal(PF.lireProfil(PF.profilVersJSON({ ...lu, image: { mode: 'depose', dataUrl: 'javascript:alert(1)', largeur: 1, hauteur: 1 } })).ok, false);
  assert.equal(PF.lireProfil('{"format":"autre"}').ok, false);
});
essai('repartir d’un arrêté : annule et remplace, prolongation (fin repoussée, plages suivies), nouvelle opération', () => {
  const s = saisieEtat('etat-fermeture');
  s.numero = 'EX-2027-010';
  s.exploitation.plages = [plage('nuits', [['2027-04-07', '2027-04-09']], '21:00', '06:00')];
  s.exploitation.sequences[0].plage = 'P1';
  CAL.appliquerCalendrier(s);
  const a = PF.reprendre(relu(s), 'annule-remplace', { numero: 'EX-2027-011' });
  assert.equal(a.numero, 'EX-2027-011'); assert.deepEqual(a.abroge, ['EX-2027-010']);
  const ta = texteActeE(construireE(a));
  assert.ok(/annule et remplace l’arrêté n° EX-2027-010/.test(ta), ta.split('\n').filter(x => /EX-2027-010/.test(x)).join(' | '));
  assert.ok(!controlesE(a).some(c => c.id === 'temporaire-abroge'), 'pas d’alerte « abrogation définitive » pour une annulation');
  const p = PF.reprendre(relu(s), 'prolongation', { numero: 'EX-2027-012' });
  assert.ok(PF.prolongerJusquau(p, '2027-04-15'));
  assert.equal(p.exploitation.plages[0].fenetres[0].au, '2027-04-14', 'dernier soir : la veille de la nouvelle fin');
  CAL.appliquerCalendrier(p);
  assert.equal(p.periode.fin, '2027-04-15');
  assert.ok(/prolonge et remplace l’arrêté n° EX-2027-010/.test(texteActeE(construireE(p))));
  const n = PF.reprendre(relu(s), 'nouvelle', { numero: 'EX-2027-013' });
  assert.deepEqual(n.abroge, []); assert.equal(n.periode.debut, ''); assert.deepEqual(n.exploitation.plages[0].fenetres, [{ du: '', au: '' }]);
  assert.equal(n.exploitation.sequences[0].mesures.length, s.exploitation.sequences[0].mesures.length, 'mesures reprises');
  assert.ok(relu(a) && relu(p) && relu(n), 'chaque reprise s’enregistre et se relit');
});
essai('modèles du district : six types génériques (valeurs inventées), complets, sans bloquant une fois datés ; aucun nom réel', () => {
  assert.deepEqual(PF.MODELES_DISTRICT.map(d => d.libelle), ['Chantier de nuit', 'Fauchage et entretien', 'Fermeture de bretelle', 'Basculement de chaussée', 'Événement', 'Convoi exceptionnel']);
  for (const d of PF.MODELES_DISTRICT) {
    const s = PF.saisieDistrict(d.id, { numero: 'EX-2027-020' });
    Object.assign(s.exploitation, { prefet: 'Le préfet du département fictif,', fait_a: 'Chef-Lieu', signalisation: 'le centre fictif' });
    for (const p of s.exploitation.plages) p.fenetres = [{ du: '2027-03-08', au: '2027-03-10' }];
    s.type = 'temporaire';
    CAL.appliquerCalendrier(s);
    const b = bloquantsE(s);
    assert.deepEqual(b.map(c => c.id), [], `${d.libelle} : ${b.map(c => c.message).join(' | ')}`);
    const texte = JSON.stringify(s.exploitation.sequences) + JSON.stringify(s.exploitation.routes);
    assert.ok(/A00/.test(texte) && !/\b(A[1-9]\d?|N[1-9]\d{0,2})\b/.test(texte.replace(/RN 000|RD 000|N000/g, '')), `${d.libelle} : routes fictives seulement`);
    assert.ok(relu(s), d.libelle);
  }
});
essai('objet lu dans sa phrase : le mot du cadre redit est signalé (« pour permettre le passage du passage… »)', () => {
  const s = saisieEtat('etat-convoi', { ex: { cadre: 'convoi', objet: 'le passage d’un convoi exceptionnel' } });
  assert.ok(controlesE(s).some(c => c.id === 'etat-objet-redit'));
  s.exploitation.objet = 'un convoi exceptionnel';
  assert.ok(!controlesE(s).some(c => c.id === 'etat-objet-redit'));
});
essai('projet : les champs nouveaux se relisent ; absents (projet d’avant), le texte est le même mot pour mot', () => {
  const s = saisieEtat('etat-fermeture');
  s.exploitation.plages = [plage('nuits', [['2027-04-07', '2027-04-09']], '21:00', '06:00', { partie: '1', jours: ['mardi'] })];
  s.exploitation.routes[0].sens = 'pr-croissants';
  Object.assign(s.exploitation.sequences[0], { plage: 'P1', sens: 'pr-decroissants' });
  Object.assign(s.exploitation.sequences[0].mesures[0], { echangeur: 'échangeur n° 00', deviation: 'par la RN 000' });
  const r = relu(s);
  assert.deepEqual(r.exploitation.plages, s.exploitation.plages);
  assert.equal(texteActeE(construireE(r)), texteActeE(construireE(s)));
  const brut = JSON.parse(enJSON(s)); brut.saisie.exploitation.plages[0].type = 'semaines';
  assert.equal(PJ.lireProjet(JSON.stringify(brut), { commune: COMMUNE }).ok, false, 'type de plage inconnu refusé');
  // projet d'avant le lot : sans aucun des champs nouveaux
  const v = saisieEtat('etat-chantier');
  const j = JSON.parse(enJSON(v));
  delete j.saisie.exploitation.plages; delete j.saisie.exploitation.periode_manuelle;
  for (const q of j.saisie.exploitation.sequences) { delete q.plage; for (const m of q.mesures) { delete m.echangeur; delete m.deviation; } }
  for (const r0 of j.saisie.exploitation.routes) delete r0.sens;
  const ra = PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE });
  assert.ok(ra.ok, (ra.erreurs || []).join(' | '));
  assert.equal(texteActeE(construireE(ra.saisie)), texteActeE(construireE(v)));
});
essai('page (lot « ergonomie ») : parcours mémorisé, blocs balisés, aucun appel extérieur ajouté, aucun nom réel', () => {
  const h = PAGES[0][1], app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  for (const id of ['entree-parcours', 'changer-parcours', 'bloc-district', 'bloc-calendrier', 'bloc-tableau', 'bloc-profil']) assert.ok(new RegExp(`<!-- district-ergo -->[^]*?id="${id}"`).test(h), id);
  for (const x of ['infrabox-publication-arretes-parcours-v1', 'rendreTableau', 'rendreCalendrier', 'rendreProfil', 'rendreDistrict', 'collerLignes', 'cartes-mesures'])
    assert.ok(app.includes(x), x);
  for (const f of ['calendrier.mjs', 'tableau-mesures.mjs', 'profil.mjs']) {
    const c = sansCommentaires(readFileSync(path.join(MODULE, 'js', f), 'utf8'));
    assert.ok(!/fetch\(|XMLHttpRequest|localStorage/.test(c), `${f} : pur`);
  }
});

// ============================================================================================================
titre('16. Lot « communes » (23/12/2026) : toute commune, voies par la Géoplateforme, n°, signataires ; valeurs inventées');
const CO = await imp('commune.mjs'), TA = await imp('tribunaux.mjs'), VW = await imp('voies-wfs.mjs'), NA = await imp('noms-acte.mjs'), CD = await imp('champs-date.mjs');
const LP = await imp('logos.mjs');
const FICTIVE = CO.ficheCommune('13004', 'Arles');
const texteC = (s, c = CO.PERTUIS) => { const a = M.construireArrete(s, { commune: c, aujourdhui: JOUR, datesAbroges: new Map() }); return A.lignesActe(A.contenuActe(a, { commune: c })).join('\n'); };
essai('commune : code INSEE strict (adresse ?commune=), noms refusés, choix gardé, Pertuis par défaut', () => {
  for (const c of ['84089', '01001', '2A004', '2B033', '97411', '98818']) assert.ok(CO.estCodeCommune(c), c);
  for (const c of ['20001', '96001', '00001', '8408', '840890', '84089 ', ' 84089', '2a004', '84O89', '99100', '<b>', '', null, 84089]) assert.ok(!CO.estCodeCommune(c), String(c));
  assert.deepEqual(CO.communeDeLAdresse('?commune=13004&x=1'), { code: '13004' });
  assert.deepEqual(CO.communeDeLAdresse('?x=1'), {});
  assert.equal(CO.communeDeLAdresse('?commune=%3Cscript%3E').refus, '<script>');
  assert.equal(CO.ficheCommune('13004', '<img src=x>'), null);
  assert.deepEqual({ ...CO.PERTUIS }, { insee: '84089', nom: 'Pertuis', code_departement: '84', departement: 'Vaucluse', tribunal: 'tribunal administratif de Nîmes' });
  const m = new Map(), st = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
  assert.equal(CO.lireCommuneChoisie(st), null);
  CO.garderCommune(st, FICTIVE); assert.equal(CO.lireCommuneChoisie(st).insee, '13004');
  CO.garderCommune(st, CO.PERTUIS); assert.equal(m.size, 0, 'Pertuis : rien à garder');
  st.setItem(CO.CLE_COMMUNE, '{"insee":"x","nom":"y"}'); assert.equal(CO.lireCommuneChoisie(st), null);
  st.setItem(CO.CLE_COMMUNE, '{abîmé'); assert.equal(CO.lireCommuneChoisie(st), null);
  assert.ok(CO.adresseRecherche('L’Isle & co').startsWith('https://geo.api.gouv.fr/communes?nom=L%E2%80%99Isle%20%26%20co&'));
  assert.match(CO.adresseRecherche('13200'), /\?codePostal=13200&/);
  assert.equal(CO.adresseRecherche('a'), ''); assert.equal(CO.adresseCommune('../x'), '');
  assert.deepEqual(CO.lireSuggestions([{ code: '13004', nom: 'Arles', codesPostaux: ['13200'] }, { code: 'x', nom: 'y' }, null]).map(x => [x.fiche.nom, x.cp]), [['Arles', '13200']]);
});
essai('commune : élisions de « Commune de », « Le Maire de la commune de » et « Fait à » ; aperçu et .docx', () => {
  for (const [n, de, a] of [['Arles', "d'Arles", 'à Arles'], ['Le Thor', 'du Thor', 'au Thor'], ['Les Mées', 'des Mées', 'aux Mées'], ['La Ciotat', 'de La Ciotat', 'à La Ciotat'],
    ["L'Isle-d'Espagnac", "de L'Isle-d'Espagnac", "à L'Isle-d'Espagnac"], ['Évreux', "d'Évreux", 'à Évreux'], ['Hyères', "d'Hyères", 'à Hyères'], ['Haguenau', 'de Haguenau', 'à Haguenau'],
    ['Yvetot', "d'Yvetot", 'à Yvetot'], ['Yutz', 'de Yutz', 'à Yutz'], ['Pertuis', 'de Pertuis', 'à Pertuis']]) { assert.equal(CO.deCommune(n), de); assert.equal(CO.aCommune(n), a); }
  const s = saisie('vitesse'), thor = CO.ficheCommune('84132', 'Le Thor');
  const t = texteC(s, thor);
  for (const x of ['Commune du Thor', 'Le Maire de la commune du Thor,', 'Fait au Thor, le']) assert.ok(t.includes(x), x);
  const a = M.construireArrete(s, { commune: FICTIVE, aujourdhui: JOUR });
  const xml = lireZip(D.docxDeLActe(a, { commune: FICTIVE, date: new Date('2026-12-23') })).find(e => e.nom === 'word/document.xml');
  const doc = new TextDecoder().decode(xml.donnees);
  for (const x of ["Commune d'Arles", 'Bouches-du-Rhône', "Fait à Arles", 'tribunal administratif de Marseille']) assert.ok(doc.replace(/&apos;|&#39;/g, "'").includes(x), x);
  assert.ok(!/Pertuis|Vaucluse|Nîmes/.test(doc));
});
essai('gestionnaire des routes départementales : article du département, Alsace, Corse, outre-mer', () => {
  const g = (i, n = 'Essai') => CO.gestionnaireRD(CO.ficheCommune(i, n));
  assert.equal(g('84089'), 'du président du conseil départemental de Vaucluse');
  for (const [i, x] of [['01001', "de l'Ain"], ['13004', 'des Bouches-du-Rhône'], ['35238', "d'Ille-et-Vilaine"], ['83001', 'du Var'], ['17001', 'de la Charente-Maritime'], ['97411', 'de La Réunion'], ['21001', "de la Côte-d'Or"]])
    assert.equal(g(i), `du président du conseil départemental ${x}`);
  assert.match(g('67482'), /Collectivité européenne d'Alsace/); assert.match(g('2A004'), /conseil exécutif de Corse/); assert.match(g('97209'), /Martinique/);
  assert.match(g('69123'), /Rhône ou de la métropole de Lyon/); for (const i of ['75056', '97502', '97701', '98818']) assert.equal(g(i), "de l'autorité gestionnaire");
});
const DEPS = await imp('departements.mjs');
essai('tribunaux administratifs : chaque département et collectivité d’outre-mer, une fois ; élision ; à confirmer dit', () => {
  for (const d of [...DEPS.CODES_DEPARTEMENTS, '975', '977', '978', '986', '987', '988']) assert.ok(TA.nomTribunal(d), d);
  assert.equal(new Set(Object.values(TA.TRIBUNAUX)).size, 42, '40 tribunaux de l’annuaire, plus Saint-Barthélemy et Saint-Martin');
  assert.equal(TA.tribunalDuDepartement('80'), "tribunal administratif d'Amiens");
  assert.equal(TA.tribunalDuDepartement('45'), "tribunal administratif d'Orléans");
  assert.equal(TA.tribunalDuDepartement('971'), 'tribunal administratif de la Guadeloupe');
  assert.equal(TA.tribunalDuDepartement('2B'), 'tribunal administratif de Bastia');
  assert.equal(TA.tribunalDuDepartement('99'), ''); assert.equal(TA.nomTribunal('constructor'), '');
  const s = saisie('vitesse'), sb = CO.ficheCommune('97701', 'Saint-Barthélemy');
  const C = (c, t = '') => { s.tribunal = t; return Ctl.controler(s, M.construireArrete(s, { commune: c, aujourdhui: JOUR }), { aujourdhui: JOUR, commune: c, etatReleve: 'aucun' }).map(x => x.id); };
  assert.ok(C(sb).includes('tribunal-a-confirmer')); assert.ok(!C(sb, 'tribunal administratif de X').includes('tribunal-a-confirmer')); assert.ok(!C(CO.PERTUIS).some(x => /^tribunal/.test(x)));
  s.tribunal = 'tribunal administratif de Marseille';
  assert.match(texteC(s), /recours contentieux devant le tribunal administratif de Marseille dans/, 'corrigé par l’agent');
});
essai('aucun relevé pour la commune : dit en clair, « à vérifier », sans bloquer ni se taire', () => {
  const s = saisie('vitesse'), a = M.construireArrete(s, { commune: FICTIVE, aujourdhui: JOUR });
  const C = Ctl.controler(s, a, { releve: null, aujourdhui: JOUR, commune: FICTIVE, etatReleve: 'aucun' });
  const c = C.find(x => x.id === 'arretes-sans-releve');
  assert.equal(c?.niveau, 'à vérifier'); assert.match(c.message, /Aucun relevé d’arrêtés pour cette commune.*n’est pas contrôlée/);
  assert.ok(!C.some(x => x.niveau === 'bloquant'));
});
essai('brouillon par commune ; Pertuis garde sa clé d’avant', () => {
  assert.equal(B.cleBrouillon('84089'), B.CLE_BROUILLON); assert.equal(B.cleBrouillon('13004'), `${B.CLE_BROUILLON}-13004`);
  const m = new Map(), st = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
  B.ecrireBrouillon(st, saisie('vitesse')); B.ecrireBrouillon(st, saisie('trav-alternee'), B.cleBrouillon('13004'));
  assert.equal(B.lireBrouillon(st).modele, 'vitesse'); assert.equal(B.lireBrouillon(st, B.cleBrouillon('13004')).modele, 'trav-alternee');
  B.effacerBrouillon(st, B.cleBrouillon('13004')); assert.equal(B.lireBrouillon(st).modele, 'vitesse');
});
essai('projet d’une autre commune : signalé avec sa commune, relu une fois celle-ci ouverte ; projets d’avant repris à l’identique', () => {
  const s = saisie('vitesse'), j = PJ.projetVersJSON(s, { etape: 4, commune: FICTIVE });
  const r = PJ.lireProjet(j, { commune: COMMUNE });
  assert.equal(r.ok, false); assert.deepEqual(r.autre_commune, { insee: '13004', nom: 'Arles' });
  const r2 = PJ.lireProjet(j, { commune: FICTIVE }); assert.ok(r2.ok, r2.erreurs?.join()); assert.equal(r2.etape, 4);
  // projet d'avant ce lot : sans tribunal, ni signalisation, ni jours fériés et disque
  for (const m of M.MODELES) {
    const v = saisie(m.id), brut = JSON.parse(PJ.projetVersJSON(v, { etape: 6, commune: COMMUNE }));
    for (const k of ['tribunal', 'signalisation_par', 'signalisation_texte']) delete brut.saisie[k];
    delete brut.saisie.parametres.feries; delete brut.saisie.parametres.disque;
    const x = PJ.lireProjet(JSON.stringify(brut), { commune: CO.PERTUIS }); assert.ok(x.ok, m.id + x.erreurs?.join());
    assert.equal(texteC(x.saisie), texteC(v), m.id);
  }
  const brut = JSON.parse(PJ.projetVersJSON(s, { etape: 6, commune: COMMUNE })); brut.saisie.signalisation_par = 'inconnu';
  assert.equal(PJ.lireProjet(JSON.stringify(brut), { commune: COMMUNE }).ok, false);
});
// Petit jeu fictif de la BD TOPO : un carré de 0,02° ; une voie de deux tronçons, une route départementale, et des exclus.
const CARRE = { type: 'Polygon', coordinates: [[[1, 45], [1.02, 45], [1.02, 45.02], [1, 45.02], [1, 45]]] };
const tr = (id, nom, c, p = {}) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { cleabs: `TRONROUT${id}`, nature: 'Route à 1 chaussée', fictif: false, prive: false, sens_de_circulation: 'Double sens', nom_voie_ban_gauche: nom, urbain: true, ...p } });
const LIGNE = [[1.001, 45.001], [1.005, 45.001], [1.009, 45.001]];
const JEU = [tr('01', 'RUE DES ESSAIS', LIGNE), tr('02', 'Rue des Essais', [[1.009, 45.001], [1.012, 45.003]], { sens_de_circulation: 'Sens direct', urbain: false }),
  tr('03', null, [[1.002, 45.002], [1.002, 45.01]], { nom_collaboratif_gauche: 'Route Fictive', cpx_classement_administratif: 'Départementale', cpx_numero: 'D000' }),
  tr('04', 'Rue Hors Commune', [[1.03, 45.001], [1.04, 45.001]]), tr('05', 'Sentier Fictif', LIGNE, { nature: 'Sentier' }), tr('06', 'Voie Privée', LIGNE, { prive: true }),
  tr('07', 'Voie Fictive', LIGNE, { fictif: true }), tr('08', 'Rue Fermée', LIGNE, { acces_vehicule_leger: 'Physiquement impossible' }), tr('09', null, LIGNE), tr('10', 'A000', LIGNE, { nature: 'Type autoroutier' })];
const pagine = (jeu, taille, demandes = []) => async url => { demandes.push(url); const s = Number(new URL(url).searchParams.get('STARTINDEX') || 0); return { type: 'FeatureCollection', numberMatched: jeu.length, features: jeu.slice(s, s + taille) }; };
const BOURG = CO.ficheCommune('13004', 'Bourg-Fictif'), DEMANDES = [], AVANCE = [];
const VOIES_F = await VW.chargerVoiesCommune(BOURG, CARRE, { lire: pagine(JEU, 5000, DEMANDES), avancement: x => AVANCE.push(x), releve: { voies: { 'rd 000': { nom: 'RD 000', rattachement: 'BD TOPO' } } } });
const beaucoup = Array.from({ length: 12001 }, (_, i) => tr(String(i).padStart(8, '0'), `Rue ${i % 50}`, LIGNE));
const GRANDE = await VW.chargerVoiesCommune(BOURG, CARRE, { lire: pagine(beaucoup, 5000, []) });
const refus = {};
for (const [k, o] of Object.entries({ borne: { lire: pagine(beaucoup, 5000), max: 12000 }, tronque: { lire: async u => { const d = await pagine(beaucoup, 5000)(u); return /STARTINDEX=10000/.test(u) ? { ...d, features: [] } : d; } }, vide: { lire: pagine([], 5000) } }))
  refus[k] = await VW.chargerVoiesCommune(BOURG, CARRE, o).catch(e => e);
essai('voies par la Géoplateforme : mêmes règles et même format que le fichier préparé, pages réunies, refus clairs', () => {
  assert.deepEqual(Object.keys(VOIES_F.voies), ['route fictive', 'rue essais']);
  assert.deepEqual(VOIES_F.voies['rue essais'], { nom: 'Rue des Essais', classement: 'Sans objet', urbain: 0.5, troncons: ['01', '02'] });
  assert.deepEqual(VOIES_F.voies['route fictive'], { nom: 'Route Fictive', classement: 'Départementale', urbain: 1, troncons: ['03'], numero: 'D000', cles_releve: ['rd 000'] });
  assert.deepEqual(VOIES_F.troncons['01'], { v: 'rue essais', s: 'double', c: [[1.001, 45.001], [1.009, 45.001]] }, 'point aligné retiré');
  assert.equal(VOIES_F.troncons['02'].s, 'direct');
  assert.ok(VOIES_F.format.startsWith('infrabox-voies/')); assert.deepEqual(Object.keys(VOIES_F).sort(), Object.keys(IDX).sort());
  assert.equal(DEMANDES.length, 1); assert.deepEqual(AVANCE, [{ recus: 10, total: 10 }]);
  const q = new URL(DEMANDES[0]); assert.equal(q.origin, 'https://data.geopf.fr'); assert.match(q.searchParams.get('CQL_FILTER'), /^BBOX\(geometrie,1\.00000,45\.00000,1\.02000,45\.02000,'EPSG:4326'\) AND \(insee_commune_gauche='13004'/);
  assert.match(new URL(VW.adresseVoies('13055', [5, 43, 6, 44])).searchParams.get('CQL_FILTER'), /LIKE '132%'/, 'arrondissements');
  assert.throws(() => VW.adresseVoies("1' OR", [1, 2, 3, 4]));
  assert.equal(Object.keys(GRANDE.troncons).length, 12001); assert.equal(Object.keys(GRANDE.voies).length, 50);
  assert.ok(refus.borne instanceof VW.TropGrande); assert.match(refus.tronque.message, /réponse incomplète/); assert.match(refus.vide.message, /aucune voie/);
  // noms abrégés ou en minuscules de la BD TOPO, remis en forme
  assert.equal(M.joliNom('R de Bellevue'), 'Rue de Bellevue'); assert.equal(M.avecArticle('HAM DE BELLEVUE'), 'le hameau de Bellevue'); assert.equal(M.joliNom('RD 956'), 'RD 956');
  const min = VW.assembleur([CARRE.coordinates]); min.ajouter([tr('20', 'rue fictive', LIGNE)]); assert.equal(M.joliNom(min.document(BOURG).voies['rue fictive'].nom), 'Rue Fictive');
  // la page s'en sert comme du fichier de Pertuis
  const v = PJ.ficheVoie('route fictive', null, VOIES_F, null); assert.equal(v.classement, 'Départementale');
  const s = saisie('vitesse'); s.voies = [v]; assert.match(texteC(s, FICTIVE), /du président du conseil départemental des Bouches-du-Rhône/);
});
essai('dates : une borne ou une valeur n’est écrite que si elle change, jamais dans le champ où l’on tape', () => {
  const ecrits = [], at = {}, ec = {}, page = { activeElement: null };
  const e = { ownerDocument: page, get min() { return at.min || ''; }, set min(v) { ecrits.push('min'); at.min = v; }, get value() { return at.v || ''; }, set value(v) { ecrits.push('value'); at.v = v; }, addEventListener: (t, f) => { ec[t] = f; } };
  CD.poserMin(e, '2026-12-01'); CD.poserMin(e, '2026-12-01'); CD.poserValeur(e, '2026-12-24'); CD.poserValeur(e, '2026-12-24');
  assert.deepEqual(ecrits, ['min', 'value']);
  page.activeElement = e;
  CD.poserMin(e, '2027-01-01'); CD.poserValeur(e, '2027-01-02'); assert.deepEqual(ecrits, ['min', 'value'], 'rien pendant la frappe');
  page.activeElement = null; ec.blur(); assert.equal(e.min, '2027-01-01', 'borne posée à la sortie');
  const app = sansCommentaires(readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8'));
  assert.ok(!/\.min\s*=[^=]/.test(app), 'aucune borne écrite directement dans la page');
});
essai('lieu : bornes au n°, parcelle, PR, repère ; portion entre deux voies inchangée', () => {
  const l = (de, a) => { const s = saisie('vitesse'); s.portee = 'portion'; s.portion = { de, a }; return M.construireArrete(s, { commune: COMMUNE }).articles[0].texte; };
  assert.match(l('183', '187'), /, du n° 183 au n° 187\./); assert.match(l('n°8 bis', 'le n° 9'), /, du n° 8 bis au n° 9\./);
  assert.match(l('n° 12', 'Rue Colbert'), /, entre le n° 12 et la rue Colbert\./); assert.match(l('Rue Colbert', 'Place Mirabeau'), /, entre la rue Colbert et la place Mirabeau\./);
  assert.match(l('parcelle AB n° 34', 'PR 12+300'), /, entre la parcelle AB n° 34 et le PR 12\+300\./); assert.match(l('face au n° 12', 'n° 20'), /, face au n° 12 jusqu'au n° 20\./);
  assert.match(l('Rue Colbert', 'RD 956'), /et la RD 956\./, 'le n° de la route garde ses capitales');
  // au format du relevé, le n° et la parcelle disparaissent
  for (const [x, y] of [['de Rue Colbert à la parcelle cadastrée AB 34.', 'de Rue Colbert à un point précis'], ['du n° 183 au n° 187', ''], ['de n° 12 à Rue Colbert', "d'un point précis à Rue Colbert"], ['de PR 12+300 à Rue Colbert', 'de PR 12+300 à Rue Colbert'], ['toute la voie', 'toute la voie']]) assert.equal(NA.sansAdressePrecise(x), y);
});
essai('noms dans l’acte de la commune : qualités seules permises, noms de personne et d’entreprise refusés', () => {
  for (const t of ['le demandeur', 'Le pétitionnaire et le bénéficiaire', 'le requérant devra', 'demande présentée par le demandeur', 'rue du Docteur Exemple', 'place Général Exemple', 'Monsieur le Maire', 'l’arrêté n° 2026-12 du 3 mars 2026', 'la loi n° 82-213 du 2 mars 1982'])
    assert.ok(!NA.nommeQuelquun(t), t);
  for (const t of ['M. Exemple', 'Mme Alex Exemple', 'demandeur : Alex EXEMPLE', 'le bénéficiaire, Alex EXEMPLE,', 'le pétitionnaire Alex Exemple', 'entreprise Exemple', 'devant chez Monsieur Exemple']) assert.ok(NA.nommeQuelquun(t), t);
  assert.ok(P.contientPersonne('le demandeur'), 'contrôle des données publiées non relâché');
});
essai('signataires délégués : DGS, directeur, responsable de service ; visa de la délégation de signature', () => {
  for (const [id, x] of [['dgs', 'directeur(rice) général(e) des services'], ['directeur-services', 'directeur(rice) des services'], ['responsable-service', 'responsable du service']]) {
    const s = saisie('vitesse'); s.signataire = id;
    const t = texteC(s);
    assert.ok(t.includes(`délégation de signature au (à la) ${x}, pris en application de l'article L. 2122-19`), id);
    assert.ok(t.includes('Pour le Maire et par délégation de signature,')); assert.ok(PJ.lireProjet(PJ.projetVersJSON(s, { commune: COMMUNE }), { commune: COMMUNE }).ok);
  }
});
essai('pose de la signalisation : défaut du modèle inchangé, choix écrit, « autre » à compléter, « aucun » sans article', () => {
  const a = q => { const s = saisie('trav-alternee'); s.signalisation_par = q; return [s, texteC(s)]; };
  const base = a('')[1]; assert.match(base, /déposée par l'entreprise chargée des travaux/); assert.equal(a('entreprise')[1], base);
  assert.match(a('demandeur')[1], /déposée par le demandeur, conformément/); assert.match(a('departement')[1], /par les services du Département/); assert.match(a('services')[1], /par les services techniques de la commune\./);
  const [s, t] = a('aucun'); assert.ok(!/La signalisation temporaire/.test(t)); assert.equal((t.match(/^Article \d+/gm) || []).length, (base.match(/^Article \d+/gm) || []).length - 1);
  s.signalisation_par = 'autre'; const C = () => controler(s).C.filter(c => c.niveau === 'bloquant').map(c => c.id);
  assert.ok(C().includes('signalisation-autre')); s.signalisation_texte = 'le gestionnaire du réseau d’eau'; assert.deepEqual(C(), []); assert.match(texteC(s), /déposée par le gestionnaire du réseau d’eau,/);
  s.signalisation_texte = 'M. Exemple'; assert.ok(C().some(x => x.startsWith('personne-')));
});
essai('alternat sans vitesse ni moyen : « la circulation est alternée », rien de plus ; défauts inchangés', () => {
  const s = saisie('trav-alternee'); assert.match(texteC(s), /par feux tricolores de chantier\./);
  Object.assign(s.parametres, { regulation: '', vitesse: '', stationnement: false });
  const { a, C } = controler(s); assert.ok(!C.some(c => c.niveau === 'bloquant'), C.map(c => c.message).join());
  assert.match(a.articles[0].texte, /la circulation est alternée sur [^,]+\.$/); assert.ok(!/km\/h|feux|piquets/.test(texteC(s))); assert.ok(!/R\. 413-1/.test(a.visas.join())); assert.ok(!a.mesures.includes('limitation de vitesse')); assert.deepEqual(a.valeurs, {});
  s.parametres.stationnement = true; assert.match(construire(s).articles[1].texte, /^Pendant la même période, le stationnement est interdit au droit du chantier\.$/);
  assert.ok(PJ.lireProjet(PJ.projetVersJSON(s, { commune: COMMUNE }), { commune: COMMUNE }).ok);
  const v = saisie('vitesse'); v.parametres.vitesse = ''; assert.ok(controler(v).C.some(c => c.id === 'vitesse'), 'toujours exigée ailleurs');
});
essai('élisions des travaux ; jours fériés et disque facultatifs en durée limitée', () => {
  const s = saisie('trav-barree'); s.parametres.motif_travaux = "installation d'un échafaudage"; const t = texteC(s);
  assert.match(t, /des travaux d'installation d'un échafaudage/); assert.ok(!/travaux de i/.test(t));
  s.parametres.motif_travaux = 'haubanage'; assert.match(texteC(s), /travaux de haubanage/);
  const d = saisie('stat-duree'), n = texteC(d); assert.match(n, /, jours fériés exceptés\. Les usagers apposent/);
  Object.assign(d.parametres, { feries: false, disque: false }); assert.ok(!/fériés|disque/.test(construire(d).articles[0].texte)); assert.match(construire(d).articles[0].texte, /\.$/);
});
essai('page : choix de la commune, tribunal corrigible, options repliées ; pas d’image d’une autre commune', () => {
  const h = PAGES[0][1];
  for (const id of ['changer-commune', 'bloc-commune', 'recherche-commune', 'liste-communes', 'etat-commune', 'bloc-tribunal', 'tribunal']) assert.ok(new RegExp(`<!-- communes -->[^]*?id="${id}"`).test(h), id);
  assert.match(h, new RegExp(`id="tribunal" maxlength="${PJ.LIMITES.tribunal}"`));
  assert.equal(LP.logoPropose({ communes: { 84089: { fichier: '84/84089.png' } } }, '13004'), null);
});

// ============================================================================================================
titre('17. Modèles ajoutés (lot « modèles », 23/12/2026) : exemples fictifs');
const T17 = { debut: '2027-01-11', fin: '2027-01-22', heure_debut: '08:00', heure_fin: '17:00' };
// Acte d'un modèle : { voies (noms), params, periode, type, …champs de la saisie }
function acte17(id, { voies = ['Rue Haute'], params = {}, periode = {}, type, ...reste } = {}, releve = { voies: {}, arretes: [] }) {
  const s = M.nouvelleSaisie(id, { numero: '2027-1' });
  if (type) { s.type = type; s.type_choisi = true; }
  s.voies = voies.map(nom => ({ cle: nom.toLowerCase(), nom, troncons: null, trace: null, origine: 'BD TOPO', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'double' }));
  Object.assign(s.parametres, params); Object.assign(s.periode, periode); Object.assign(s, reste);
  const { a, C } = controler(s, releve);
  return { s, a, C, art: a.articles.map(x => x.texte), bloquants: C.filter(c => c.niveau === 'bloquant').map(c => c.id), averif: C.filter(c => c.niveau === 'à vérifier').map(c => c.id) };
}
const VISE = { acte_numero: '2026-3111', acte_date: '2026-11-03' };
const SANS_MOTIFS = /signalisation|infractions|opposables/;

essai('priorité : la voie qui s’arrête et la voie prioritaire sont dites ; stop, cédez, giratoire, droite, passage étroit', () => {
  const stop = acte17('priorite', { params: { voie_prioritaire: 'Avenue du Moulin' } });
  assert.match(stop.art[0], /^À l'intersection de la rue Haute et de l'avenue du Moulin, les conducteurs circulant sur la rue Haute sont tenus de marquer l'arrêt \(stop\) en limite de chaussée, puis de céder le passage aux véhicules circulant sur l'avenue du Moulin et /);
  assert.ok(stop.a.visas.some(v => /R\. 415-6, R\. 415-8 et R\. 415-15/.test(v))); assert.ok(stop.a.visas.some(v => /troisième partie relative aux intersections/.test(v)));
  assert.deepEqual(stop.a.mesures, ['priorité / stop / cédez']); assert.deepEqual(stop.bloquants, []);
  assert.match(acte17('priorite', { params: { regime: 'cedez', voie_prioritaire: 'Avenue du Moulin ; Rue Basse' } }).art[0], /du Moulin et de la rue Basse, .* sont tenus de céder le passage aux véhicules circulant sur l'avenue du Moulin et la rue Basse et /);
  const giratoire = acte17('priorite', { params: { regime: 'giratoire' } });
  assert.match(giratoire.art[0], /^À l'entrée du carrefour giratoire, .*dans le carrefour giratoire/); assert.ok(giratoire.a.visas.some(v => /R\. 415-8, R\. 415-10 et R\. 415-15/.test(v)));
  const droite = acte17('priorite', { voies: ['Rue Haute', 'Rue Basse'], params: { regime: 'droite' } });
  assert.match(droite.art[0], /venant de leur droite avant de s'engager\.$/); assert.ok(!droite.a.visas.some(v => /R\. 415-[67]/.test(v)));
  const etroit = acte17('priorite', { params: { regime: 'etroit', cede_de: 'le chemin du Lavoir', cede_vers: 'le centre' } });
  assert.match(etroit.art[0], /les véhicules venant du chemin du Lavoir et se dirigeant vers le centre doivent céder la priorité aux véhicules circulant dans le sens opposé \(panneaux B15 et C18\)\.$/);
  assert.match(etroit.C.find(c => c.id === 'panneaux').message, /: B15, C18\./); assert.match(stop.C.find(c => c.id === 'panneaux').message, /: AB4\./);
  // voie prioritaire, bouts ou seconde voie manquants : bloquant ; même voie des deux côtés : à vérifier
  assert.ok(acte17('priorite').bloquants.includes('voie-prioritaire')); assert.ok(acte17('priorite', { params: { regime: 'droite' } }).bloquants.includes('priorite-droite')); assert.ok(acte17('priorite', { params: { regime: 'etroit' } }).bloquants.includes('passage-etroit'));
  assert.ok(acte17('priorite', { params: { voie_prioritaire: 'rue Haute' } }).averif.includes('priorite-double'));
});
essai('chantier : lien vers l’autorisation d’occupation, relu par l’autre outil ; ni arrêté de l’État, ni mesure sans chantier', () => {
  const COMMUNE = { insee: '84089', nom: 'Pertuis' };
  const { s } = acte17('trav-alternee', { voies: ['RUE COLBERT', 'Cours de la République'], periode: T17, params: { motif_travaux: 'réseaux' } });
  assert.ok(OC.occupationPossible(s)); assert.ok(!OC.occupationPossible({ ...s, voies: [] }));
  assert.ok(!OC.occupationPossible(acte17('priorite').s)); assert.ok(!OC.occupationPossible({ ...s, parcours: 'etat', autorite: 'etat' }));
  const lire = k => { const h = OC.lienOccupation(s, COMMUNE, k); assert.match(h, /^\.\.\/aot\/#/); return AE.preremplir(AM.nouvelleSaisie(), AE.parametresDeLAdresse('', h.slice(h.indexOf('#')))); };
  for (const k of Object.keys(OC.OCCUPATIONS)) {
    const r = lire(k); assert.deepEqual(r.ignores, [], k); assert.equal(r.saisie.categorie, k);
    assert.equal(r.saisie.lieu.libelle, 'rue Colbert et cours de la République'); assert.equal(r.saisie.lieu.commune, 'Pertuis'); assert.equal(r.saisie.lieu.insee, '84089');
    assert.equal(r.saisie.autorite, 'commune'); assert.equal(r.saisie.domanialite, 'public'); assert.equal(r.saisie.debut, s.periode.debut); assert.equal(r.saisie.fin, s.periode.fin);
  }
  assert.equal(lire('chantier_emprise').saisie.objet, 'des travaux de réseaux'); assert.equal(lire('chantier_stationnement').saisie.objet, '');
  // route départementale : la permission de voirie relève du département, le permis de stationnement de la commune
  const rd = { ...s, voies: s.voies.map(v => ({ ...v, classement: 'Départementale' })) };
  assert.equal(OC.parametresOccupation(rd, COMMUNE, 'chantier_emprise').gestionnaire, 'departement'); assert.equal(OC.parametresOccupation(rd, COMMUNE, 'chantier_stationnement').gestionnaire, 'commune');
  // lieu précis : portion, emplacement et point
  assert.equal(OC.lieuOccupe({ ...s, voies: s.voies.slice(0, 1), portee: 'portion', portion: { de: 'rue Haute', a: 'rue Basse' } }), 'rue Colbert, entre la rue Haute et la rue Basse');
  const p = OC.parametresOccupation({ ...s, portee: 'emplacement', emplacement: { repere: 'devant la mairie', point: [5.5, 43.69] } }, COMMUNE, 'chantier_stationnement');
  assert.match(p.lieu, /, devant la mairie$/); assert.deepEqual([p.lon, p.lat], [5.5, 43.69]);
});
essai('panneaux d’un stationnement réglementé : C18 (priorité au croisement) n’en est pas', () => {
  assert.deepEqual(RG.PANNEAUX_DE_MESURE['stationnement réglementé'], ['B6b', 'B6', 'C1']);
});
essai('voie neutralisée ou chaussée rétrécie : largeur et dépassement en option, signalisation du chantier', () => {
  const n = acte17('trav-neutralisee', { periode: T17, params: { neutralisation: 'gauche' } });
  assert.equal(n.a.type, 'temporaire'); assert.match(n.art[0], /, la voie de gauche est neutralisée sur la rue Haute et la circulation y est interdite\.$/); assert.ok(!/largeur|dépassement/.test(n.art.join(' ')));
  assert.deepEqual(n.a.mesures, ['rétrécissement / restriction']); assert.deepEqual(n.bloquants, []); assert.match(n.art.join(' '), /mise en place, entretenue et déposée par l'entreprise chargée des travaux/);
  assert.match(acte17('trav-neutralisee', { periode: T17, params: { neutralisation: 'bus' } }).art[0], /le couloir de bus est neutralisé /);
  const r = acte17('trav-neutralisee', { periode: T17, params: { largeur: 3.2, depassement: true } });
  assert.match(r.art[0], /la chaussée est rétrécie sur la rue Haute, en raison d'un empiètement temporaire du chantier\.$/);
  assert.equal(r.art[1], "Pendant la même période, chaque voie laissée à la circulation est maintenue sur une largeur de 3,2 m et le dépassement des véhicules, autres que les deux-roues, est interdit au droit du chantier.");
  assert.deepEqual(r.a.mesures, ['rétrécissement / restriction', 'interdiction de dépasser']); assert.ok(acte17('trav-neutralisee', { periode: T17, params: { largeur: 0.5 } }).bloquants.includes('largeur'));
});
essai('prolonger : un article, la nouvelle date de fin ; ni mesure, ni signalisation, ni infractions ; voie facultative', () => {
  const p = acte17('prorogation', { voies: [], periode: { fin: '2027-02-26' }, params: VISE });
  assert.equal(p.a.intitule, "Arrêté prorogeant l'arrêté n° 2026-3111 du 3 novembre 2026"); assert.equal(p.art[0], "Les dispositions de l'arrêté n° 2026-3111 du 3 novembre 2026, portant réglementation de la circulation, sont prorogées jusqu'au vendredi 26 février 2027.");
  assert.equal(p.art.length, 4, 'prorogation, prise d’effet, recours, exécution'); assert.ok(!SANS_MOTIFS.test(p.art.join(' '))); assert.deepEqual(p.a.mesures, []); assert.equal(p.a.fin, '2027-02-26');
  assert.ok(p.a.visas.includes("Vu l'arrêté n° 2026-3111 en date du 3 novembre 2026, portant réglementation de la circulation ;")); assert.match(p.a.considerants[0], /^Considérant qu'en raison de la prolongation des travaux, il y a lieu de proroger /);
  assert.deepEqual(p.bloquants, []); assert.match(acte17('prorogation', { periode: { fin: '2027-02-26' }, params: VISE }).art[0], /portant réglementation de la circulation sur la rue Haute, sont prorogées/);
  for (const [r, id] of [[{ params: VISE }, 'fin'], [{ params: VISE, periode: { fin: '2026-12-01' } }, 'fin-passee'], [{ periode: { fin: '2027-02-26' }, params: { acte_date: '2026-11-03' } }, 'acte-numero'], [{ periode: { fin: '2027-02-26' }, params: { acte_numero: '12' } }, 'acte-date'], [{ periode: { fin: '2027-02-26' }, params: { ...VISE, acte_date: '2027-03-01' } }, 'acte-date']])
    assert.ok(acte17('prorogation', r).bloquants.includes(id), id);
  // d'après le relevé : introuvable, déjà terminé, permanent, ou qui court déjà plus loin
  const rel = x => ({ voies: {}, arretes: [{ id: 'x', numero: '2026-3111', type: 'temporaire', date: '2026-11-03', mesures: [], voies: [], ...x }] });
  const vu = x => acte17('prorogation', { periode: { fin: '2027-02-26' }, params: VISE }, rel(x)).averif;
  assert.ok(p.averif.includes('acte-introuvable')); assert.ok(vu({ fin: '2026-12-01' }).includes('acte-termine')); assert.ok(vu({ fin: '2027-06-01' }).includes('acte-fin')); assert.ok(vu({ type: 'permanent' }).includes('acte-permanent'));
  assert.ok(vu({ date: '2026-11-04', fin: '2027-01-10' }).includes('acte-date-relevee')); assert.ok(!vu({ fin: '2027-01-10' }).some(x => x.startsWith('acte-')));
});
// Défaut trouvé au rejeu (23/12/2026) : la case « temporaire » restait visible pour une prorogation (une règle CSS plus
// forte que .cache) ; décochée, l'acte sortait « sont prorogées . », sans date et sans blocage.
essai('prolonger ou abroger : le type ne se change pas (case masquée, geste ignoré, type inattendu bloquant)', () => {
  for (const [id, autre] of [['prorogation', 'permanent'], ['abrogation', 'temporaire']]) {
    const x = acte17(id, { type: autre, periode: { fin: '2027-02-26' }, params: VISE });
    assert.ok(x.bloquants.includes('type-impose'), id); assert.ok(!Ctl.telechargeable(x.C, true), id);
    assert.equal(M.normaliserSaisie(x.s).type, M.modele(id).typeFixe, 'brouillon remis d’aplomb'); assert.equal(PJ.lireProjet(enJSON(x.s), { commune: COMMUNE }).ok, false, 'projet refusé');
    assert.equal(M.changerModele({ ...saisie('vitesse', 'rue paul arene', { type: autre }) }, id).type, M.modele(id).typeFixe);
  }
  const css = readFileSync(path.join(MODULE, 'css', 'module.css'), 'utf8'), app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8');
  assert.match(css, /\.case-temporaire\.cache \{ display: none !important; \}/); assert.match(app, /if \(M\.modele\(S\.modele\)\?\.typeFixe\) \{ rendreDuree1\(\); return; \}/);
  // aucun élément de la page dont la règle « display … !important » l'emporte sur .cache sans son pendant masqué
  const page = readFileSync(path.join(MODULE, 'index.html'), 'utf8');
  for (const [, c] of css.matchAll(/^\.([\w-]+) \{[^}]*display: (?!none)[^;}]*!important/gm)) if (page.includes(c)) assert.ok(css.includes(`.${c}.cache { display: none !important; }`), `.${c} l'emporte sur .cache`);
});
essai('aucun acte téléchargeable à trous : chaque champ vidé, soit un point bloque, soit le texte reste entier', () => {
  const TROU = /…|\s[.,](?:\s|$)| {2}|undefined|null|NaN|\bn° (?:du|,|—|$)/;
  let n = 0;
  for (const m of M.MODELES) for (const type of M.TYPES) {
    const base = saisie(m.id, 'rue paul arene', { type }), essaiS = [['tel quel', () => {}], ['voies', s => { s.voies = []; }], ['signalisation', s => { s.signalisation_par = 'autre'; }], ['repère', s => { s.emplacement = { point: null, repere: '' }; }],
      ...m.parametres.filter(k => Object.hasOwn(base.parametres, k)).map(k => [k, s => { s.parametres[k] = typeof s.parametres[k] === 'boolean' ? !s.parametres[k] : Array.isArray(s.parametres[k]) ? [] : ''; }]),
      ...['debut', 'fin', 'heure_debut', 'heure_fin'].map(k => [k, s => { s.periode[k] = ''; }]), ['fin non datée', s => { s.periode.mode = 'evenement'; s.periode.fin = ''; }], ['jours précis sans jour', s => { s.periode.mode = 'jours'; }]];
    for (const [nom, f] of essaiS) {
      const s = clone(base); f(s); const { a, C } = controler(s); n++;
      if (C.some(c => c.niveau === 'bloquant')) continue;
      for (const t of [a.intitule, ...a.considerants, ...a.articles.map(x => x.texte)]) assert.ok(!TROU.test(t), `${m.id} (${type}), ${nom} : ${t}`);
    }
  }
  assert.ok(n > 400, `${n} cas`);
});
essai('abroger : l’arrêté entier, ou l’un de ses articles ; compté une fois parmi les abrogés', () => {
  const a = acte17('abrogation', { voies: [], params: { ...VISE, acte_numero: 'n° 2026-3111' } });
  assert.equal(a.art[0], "L'arrêté n° 2026-3111 du 3 novembre 2026, portant réglementation de la circulation, est abrogé."); assert.deepEqual(a.a.abroge, ['2026-3111']); assert.equal(a.art.length, 4); assert.ok(!SANS_MOTIFS.test(a.art.join(' '))); assert.deepEqual(a.bloquants, []);
  assert.match(a.a.considerants[0], /^Considérant qu'en raison d'un report des travaux, il y a lieu d'abroger l'arrêté/); assert.equal(a.a.type, 'permanent');
  const deux = acte17('abrogation', { params: VISE, abroge: ['2026-3111', '2025-9'] }); assert.deepEqual(deux.a.abroge, ['2026-3111', '2025-9']); assert.equal(deux.art.filter(t => /abrogé/.test(t)).length, 2);
  const partie = acte17('abrogation', { voies: [], params: { ...VISE, acte_partie: 'les articles 2 et 3' } }); assert.match(partie.art[0], /^Les articles 2 et 3 de l'arrêté n° 2026-3111 du 3 novembre 2026, .* sont abrogés\.$/); assert.deepEqual(partie.a.abroge, []);
});
essai('marché ou foire : jours et heures, stationnement plus tôt que la circulation ; aucun mot de manifestation', () => {
  const p = { jours: ['samedi'], plages: [{ de: '06:00', a: '13:00' }] };
  const m = acte17('marche', { voies: ['Place Haute'], periode: p, params: { stat_de: '00:00', stat_a: '13:00' } });
  assert.match(m.art[0], /^La circulation de tous les véhicules est interdite sur la place Haute, les samedis, de 6 h à 13 h \(jour de marché\), sauf pour les véhicules de secours/); assert.equal(m.art[1], 'Le stationnement de tous les véhicules est interdit sur la place Haute, les samedis, de 0 h à 13 h (jour de marché).');
  assert.ok(!/manifestation|organisateur/i.test(M.textesDeLActe(m.a).join(' '))); assert.equal(m.a.type, 'permanent'); assert.deepEqual(m.bloquants, []); assert.ok(m.art.some(t => /fourrière/.test(t)));
  const f = acte17('marche', { periode: p, params: { marche_type: 'foire', stationnement: false } }); assert.match(f.art[0], /\(jour de foire\)/); assert.deepEqual(f.a.mesures, ['circulation interdite / fermeture']);
  assert.match(acte17('marche', { type: 'temporaire', periode: { ...T17, ...p }, params: { stat_de: '05:00', stat_a: '13:00' } }).art[1], /du lundi 11 janvier 2027 à 8 h au vendredi 22 janvier 2027 à 17 h, les samedis, de 5 h à 13 h/);
  assert.ok(acte17('marche').averif.includes('marche-jours')); assert.ok(acte17('marche', { periode: { jours: ['samedi'] } }).averif.includes('marche-heures'));
  for (const [q, id] of [[{ fermeture: false, stationnement: false }, 'marche-mesures'], [{ stat_de: '05:00' }, 'marche-stationnement'], [{ stat_de: '13:00', stat_a: '05:00' }, 'marche-stationnement']]) assert.ok(acte17('marche', { periode: p, params: q }).bloquants.includes(id), id);
});
essai('suppression d’un emplacement : panneau et marquage, signalisation déposée ; ni panneau à poser, ni infraction', () => {
  const x = acte17('stat-suppression', { emplacement: { point: null, repere: 'devant l’école' } });
  assert.match(x.art[0], /^Un emplacement de stationnement réservé aux personnes handicapées est supprimé sur la rue Haute, .*\(devant l’école\), ainsi que le panneau et le marquage au sol correspondants\.$/); assert.match(x.art[1], /^La signalisation correspondante est déposée par les services techniques/);
  assert.ok(!/infractions|fourrière|réservé à l'arrêt/.test(x.art.join(' '))); assert.deepEqual(x.a.mesures, []); assert.ok(!x.C.some(c => c.id === 'panneaux')); assert.deepEqual(x.bloquants, []);
  assert.match(acte17('stat-suppression', { params: { usage_supprime: 'ordinaire', places: 2, depose: false }, emplacement: { point: null, repere: 'place' } }).art[0], /^2 emplacements de stationnement sont supprimés sur [^,]+, à l'emplacement figuré au plan annexé \(place\)\.$/);
});
essai('dérogation : bénéficiaire par sa qualité, durée, véhicules ; ni nom, ni immatriculation', () => {
  const p = { beneficiaire: 'l’entreprise chargée des livraisons', vehicules: 'un véhicule de 19 tonnes', usage_derogation: 'la livraison des commerces' };
  const d = acte17('derogation', { voies: [], periode: T17, params: p });
  assert.match(d.art[0], /^Par dérogation, l'autorisation de circuler sur les rues et voies de la commune limitées en tonnage est accordée à l’entreprise chargée des livraisons, avec un véhicule de 19 tonnes, du lundi 11 janvier/); assert.equal(d.art[1], 'Cette autorisation ne vaut que pour la livraison des commerces.');
  assert.ok(!/infractions|est mise en place/.test(d.art.join(' '))); assert.deepEqual(d.a.mesures, []); assert.deepEqual(d.bloquants, []); assert.ok(d.averif.includes('derogation-voies'));
  assert.match(acte17('derogation', { periode: T17, params: { ...VISE, interdiction_visee: 'stationnement' } }).art[0], /^Par dérogation à l'arrêté n° 2026-3111 du 3 novembre 2026, l'autorisation de stationner sur la rue Haute, malgré l'interdiction de stationner, est accordée au demandeur, avec le véhicule désigné dans sa demande, du /);
  for (const plaque of ['camion AB-123-CD', 'camion ab-123-cd', 'camion AB 123 CD', 'camion AB123CD', 'camion 1234 AB 13']) assert.ok(acte17('derogation', { periode: T17, params: { vehicules: plaque } }).bloquants.some(x => x.startsWith('plaque-')), plaque);
  for (const libre of ['un véhicule de 19 tonnes', 'deux véhicules de 12 t', 'le car de 53 places']) assert.ok(!acte17('derogation', { periode: T17, params: { vehicules: libre } }).bloquants.length, libre);
  assert.ok(acte17('derogation', { periode: T17, params: { beneficiaire: 'M. Exemple' } }).bloquants.some(x => x.startsWith('personne-'))); assert.ok(acte17('derogation', { type: 'permanent' }).averif.includes('derogation-permanente'));
  for (const [q, id] of [[{ beneficiaire: '' }, 'beneficiaire'], [{ vehicules: '' }, 'vehicules']]) assert.ok(acte17('derogation', { periode: T17, params: q }).bloquants.includes(id), id);
});
essai('piétons : une voie, ou un espace nommé sans voie (ni code de la route, ni plan)', () => {
  const e = acte17('pietons', { voies: [], type: 'temporaire', periode: { ...T17, plages: [{ de: '10:00', a: '17:00' }] }, params: { espace: 'la plage du lac' } });
  assert.match(e.a.intitule, /^Arrêté temporaire portant interdiction de l'accès des piétons à la plage du lac$/); assert.match(e.art[0], /^L'accès à la plage du lac est interdit aux piétons, du lundi 11 janvier .*, de 10 h à 17 h\.$/); assert.deepEqual(e.bloquants, []);
  assert.ok(!/code de la route/.test(M.textesDeLActe(e.a).join(' '))); assert.equal(e.a.sans_plan, true); assert.equal(A.contenuActe(e.a, { commune: COMMUNE }).annexe, null);
  assert.match(acte17('pietons', { voies: [], params: { espace: 'le square' } }).art[0], /^L'accès au square est interdit/);
  const v = acte17('pietons', { params: { cheminement: 'le trottoir opposé' } }); assert.equal(v.art[0], 'La circulation des piétons est interdite sur la rue Haute. Le cheminement des piétons est dévié par le trottoir opposé.'); assert.ok(!v.a.sans_plan);
  assert.ok(acte17('pietons', { voies: [] }).bloquants.includes('voies'));
});
essai('fin non datée d’une commune : « jusqu’à la fin des travaux », à vérifier sans date butoir, jamais bloquante', () => {
  const p = { ...T17, mode: 'evenement', fin: '' }, o = acte17('trav-alternee', { periode: p });
  assert.match(o.art[0], /^Pendant les travaux de réfection de la chaussée, à compter du lundi 11 janvier 2027 à 8 h et jusqu'à la fin des travaux, la circulation est alternée/); assert.deepEqual(o.bloquants, []); assert.ok(o.averif.includes('fin-ouverte'));
  assert.ok(o.art.some(t => /^Les dispositions du présent arrêté s'appliquent à compter du lundi 11 janvier 2027 à 8 h et jusqu'à la fin des travaux\. Elles sont/.test(t))); assert.equal(X.versReleve(o.a).fin || '', '');
  const b = acte17('trav-alternee', { periode: { ...p, fin: '2027-02-26', fin_evenement: 'jusqu’au rétablissement du réseau' } }); assert.match(b.art[0], /et jusqu'au rétablissement du réseau, au plus tard le vendredi 26 février 2027 à 17 h, la circulation/); assert.ok(!b.averif.includes('fin-ouverte')); assert.equal(X.versReleve(b.a).fin, '2027-02-26');
  assert.ok(acte17('trav-alternee', { periode: { ...p, fin: '2027-01-02' } }).bloquants.includes('periode-ordre')); assert.ok(acte17('trav-alternee', { periode: { ...p, debut: '' } }).bloquants.includes('debut'));
  assert.deepEqual(Ctl.periodeDuProjet(o.s, JOUR), { debut: '2027-01-11', fin: '9999-12-31', jours: null, permanent: false }); assert.deepEqual(M.normaliserSaisie(clone(o.s)).periode, o.s.periode);
  // la période continue exige toujours sa fin
  assert.ok(acte17('trav-alternee', { periode: { ...p, mode: 'continu' } }).bloquants.includes('fin'));
});
essai('seconde mesure : un article aux mêmes lieux ; seulement ce que le modèle ne porte pas ; vide, l’acte ne change pas', () => {
  const plus = { stationnement: true, vitesse: 30, depassement: false, pietons: 'retrecie' }, x = acte17('trav-neutralisee', { periode: T17, mesures_plus: plus });
  assert.equal(x.art[1], 'Aux mêmes lieux et pendant la même période :\n– le stationnement de tous les véhicules est interdit ;\n– la vitesse des véhicules est limitée à 30 km/h ;\n– le cheminement des piétons est rétréci.');
  assert.deepEqual(x.a.mesures, ['rétrécissement / restriction', 'interdiction de stationner', 'limitation de vitesse']); assert.deepEqual(x.a.valeurs.vitesse_kmh, [30]); assert.ok(x.a.visas.some(v => /L\. 325-1.*R\. 413-1.*R\. 417-1/.test(v))); assert.ok(x.art.some(t => /fourrière/.test(t))); assert.deepEqual(x.bloquants, []);
  assert.equal(acte17('circ-sens-unique', { mesures_plus: { ...M.plusVide(), vitesse: 30 } }).art[1], 'Aux mêmes lieux, la vitesse des véhicules est limitée à 30 km/h.');
  assert.equal(acte17('vitesse', { mesures_plus: { ...M.plusVide(), vitesse: 30 } }).art.length, acte17('vitesse').art.length, 'vitesse déjà portée par le modèle'); assert.ok(acte17('trav-neutralisee', { periode: T17, mesures_plus: { ...plus, vitesse: 33 } }).bloquants.includes('plus-vitesse'));
  for (const id of ['prorogation', 'abrogation', 'derogation', 'stat-suppression', 'pietons']) assert.deepEqual(M.plusPossibles(M.modele(id)), [], id);
  for (const m of M.MODELES) { const s = saisie(m.id), t = clone(s); delete t.mesures_plus; assert.deepEqual(construire(t), construire(s), m.id); }
  assert.deepEqual(PJ.lireProjet(enJSON(x.s), { commune: COMMUNE }).saisie?.mesures_plus, plus);
  for (const faux of [{ ...plus, pietons: 'autre' }, { ...plus, inconnu: 1 }, { ...plus, vitesse: '30' }, null]) { const j = JSON.parse(enJSON(x.s)); j.saisie.mesures_plus = faux; assert.equal(PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }).ok, false); }
});
essai('liste d’emplacements annexée : lecture, total, tableau dans l’aperçu et le .docx, lignes illisibles bloquantes', () => {
  assert.deepEqual(M.lireEmplacements('Rue Haute ; devant l’école ; 2\n\nPlace du Marché\tau droit du n° 4\t1\nRue Basse'), { lignes: [{ voie: 'Rue Haute', repere: 'devant l’école', nombre: 2 }, { voie: 'Place du Marché', repere: 'au droit du n° 4', nombre: 1 }, { voie: 'Rue Basse', repere: '', nombre: 1 }], erreurs: [], total: 4 });
  assert.deepEqual(M.lireEmplacements('Rue Haute ; devant l’école ; deux\n ; repère ; 1').erreurs, [1, 2]);
  const liste = 'Rue Haute ; devant <l’école> ; 2\nPlace du Marché ; ; 1', x = acte17('stat-reserve', { voies: [], params: { usage: 'pmr', liste_emplacements: liste } });
  assert.match(x.art[0], /^3 emplacements de stationnement sont réservés .*, aux lieux figurant sur la liste annexée au présent arrêté\./); assert.match(x.a.intitule, /réservation d'emplacements .* — liste annexée$/); assert.deepEqual(x.bloquants, []);
  const k = A.contenuActe(x.a, { commune: COMMUNE }), h = A.rendreActe(x.a, { commune: COMMUNE }), d = D.documentXML(x.a, { commune: COMMUNE });
  assert.equal(k.annexe, null); assert.deepEqual(k.liste.tableau.lignes, [['Rue Haute', 'devant <l’école>', '2'], ['Place du Marché', '', '1']]); assert.ok(A.lignesActe(k).includes('Total : 3 emplacements.'));
  assert.match(h, /Annexe : liste des emplacements réservés/); assert.match(h, /devant &lt;l’école&gt;/); assert.match(d, /Annexe : liste des emplacements réservés/); assert.match(d, /<w:tbl>/); xmlBienForme(d);
  assert.ok(acte17('stat-reserve', { voies: [], params: { liste_emplacements: 'Rue Haute ; école ; x' } }).bloquants.includes('liste-lignes')); assert.ok(acte17('stat-reserve', { params: { liste_emplacements: liste } }).averif.includes('liste-et-voies'));
  assert.ok(!JSON.stringify(X.versReleve(x.a)).includes('école'), 'la liste ne part pas dans les données publiées');
  assert.ok(acte17('stat-reserve', { voies: [], params: { liste_emplacements: 'Rue Haute ; devant chez Monsieur Exemple ; 1' } }).bloquants.some(c => c.startsWith('personne-')));
});
essai('changer de modèle : une prorogation ne laisse pas sa période réduite au modèle suivant ; la nouvelle fin est reprise', () => {
  const s = saisie('vitesse', 'rue paul arene', { type: 'temporaire' }); const p = M.changerModele(s, 'prorogation');
  assert.equal(p.type, 'temporaire'); assert.equal(p.periode.fin, '2026-12-23'); assert.equal(p.periode.debut, ''); assert.equal(p.voies.length, 1);
  const v = M.changerModele(p, 'trav-alternee'); assert.equal(v.periode.heure_debut, '08:00'); assert.equal(v.periode.heure_fin, '18:00'); assert.equal(M.changerModele(M.changerModele(s, 'abrogation'), 'vitesse').type, 'permanent');
});
essai('page : libellé et champ pour chaque paramètre nouveau ; bornes de longueur ; anciens projets relus', () => {
  const app = readFileSync(path.join(MODULE, 'js', 'app.mjs'), 'utf8'), lib = /const LIBELLES = \{([^]*?)\n\};/.exec(app)[1], opt = /const OPTIONS = \{([^]*?)\n\};/.exec(app)[1];
  for (const m of M.MODELES) for (const k of m.parametres) assert.ok(k === 'deviation' || new RegExp(`\\b${k}: `).test(lib), `${m.id} : ${k} sans libellé`);
  for (const [k, l] of [['regime', M.REGIMES], ['neutralisation', M.NEUTRALISATIONS], ['marche_type', M.MARCHES], ['usage_supprime', M.SUPPRESSIONS], ['interdiction_visee', M.DEROGATIONS]]) for (const x of Object.keys(l)) assert.ok(new RegExp(`${k}: \\[[^\\n]*\\['${x}', `).test(opt), `${k} : ${x}`);
  for (const k of ['voie_prioritaire', 'cede_de', 'cede_vers', 'acte_numero', 'acte_objet', 'acte_partie', 'motif_acte', 'espace', 'cheminement', 'beneficiaire', 'vehicules', 'usage_derogation', 'liste_emplacements']) {
    assert.ok(PJ.LIMITES[k] > 0, k); const m = M.MODELES.find(x => x.parametres.includes(k)), s = saisie(m.id); s.parametres[k] = 'x'.repeat(PJ.LIMITES[k] + 1); assert.equal(PJ.lireProjet(enJSON(s), { commune: COMMUNE }).ok, false, `${k} trop long`);
  }
  // un projet d'avant ce lot : ni mesures_plus, ni liste_emplacements
  const j = JSON.parse(enJSON(saisie('stat-reserve'))); delete j.saisie.mesures_plus; delete j.saisie.parametres.liste_emplacements;
  const r = PJ.lireProjet(JSON.stringify(j), { commune: COMMUNE }); assert.ok(r.ok, r.message); assert.deepEqual(construire(r.saisie).articles, construire(saisie('stat-reserve')).articles);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s).`);
process.exit(echecs ? 1 : 0);
