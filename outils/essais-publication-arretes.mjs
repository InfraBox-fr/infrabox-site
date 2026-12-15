// Essais de la maquette « Rédiger et publier un arrêté de voirie » (site/modules/publication-arretes/), sans cadriciel
// ni dépendance. Lancer depuis la racine du dépôt :  node outils/essais-publication-arretes.mjs
//
//  1. Fichiers : syntaxe de chaque module (node --check), copies conformes (règles, personnes, relevé de Pertuis),
//     bandeaux « sans valeur juridique », aucun appel réseau sortant hors fond de carte de l'IGN, vocabulaire prudent.
//  2. Modèles : les 13 modèles produisent un acte complet (visas, considérants, articles, recours), sans nom de personne.
//  3. Contrôles : saisie incomplète, période, n° pris, n° de maison, et les règles R2 à R11 sur les arrêtés publiés de
//     Pertuis (relevé du 14/12/2026, date d'évaluation fixée au 15/12/2026 pour que les essais ne dépendent pas du jour).
//  4. Exports : charge utile DiaLog (énumérations et longueurs de la spécification), format InfraBox, destinations.
//  5. Registre simulé : mise en ligne, deux mois au moins, abrogation, retrait, stockage abîmé.
//  6. Plan et acte : SVG sans valeur manquante, échappement du HTML.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULE = path.join(RACINE, 'site', 'modules', 'publication-arretes');
const SOURCE_ARRETES = process.env.MODULE_ARRETES || path.join(RACINE, '..', 'infrabox-site-arretes', 'site', 'modules', 'arretes');
const imp = f => import(pathToFileURL(path.join(MODULE, 'js', f)).href);
const M = await imp('modeles.mjs'), G = await imp('geo.mjs'), X = await imp('exports.mjs'), Ctl = await imp('controles.mjs');
const R = await imp('registre.mjs'), A = await imp('acte.mjs'), P = await imp('personnes.mjs'), RG = await imp('regles.mjs');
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
  if (s.type === 'temporaire') Object.assign(s.periode, { debut: '2026-12-21', fin: '2026-12-23', heure_debut: '08:00', heure_fin: '18:00' });
  const p = s.parametres;
  if (id === 'trav-alternee' || id === 'trav-barree' || id === 'trav-stationnement') p.motif_travaux ||= 'réfection de la chaussée';
  if (id === 'manif') p.intitule ||= 'marché de Noël';
  if (id === 'trav-barree') s.deviation = [voie('impasse paul arene')];
  if (id === 'stat-reserve') { s.emplacement = { point: [5.505, 43.694], repere: 'devant la médiathèque' }; }
  if (id === 'circ-sens-unique') p.sens ||= 'A_TO_B';
  Object.assign(p, reglages.parametres || {});
  if (reglages.type) s.type = reglages.type;
  if (reglages.periode) Object.assign(s.periode, reglages.periode);
  if (reglages.voies) s.voies = reglages.voies;
  if (reglages.abroge) s.abroge = reglages.abroge;
  return s;
}
const construire = s => M.construireArrete(s, { commune: COMMUNE, aujourdhui: JOUR });
const geoms = s => Object.fromEntries(s.voies.map(v => [v.cle, G.geometrie(G.lignesDeVoie(v, IDX, RELEVE))]).filter(([, g]) => g));
function controler(s, registre = []) {
  const a = construire(s);
  return { a, C: Ctl.controler(s, a, { releve: RELEVE, registre, voiesIdx: IDX, aujourdhui: JOUR, commune: COMMUNE, geometries: geoms(s) }) };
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
essai('Leaflet présent dans le module (aucun chargement extérieur)', () => {
  for (const f of ['leaflet.js', 'leaflet.css']) assert.ok(existsSync(path.join(MODULE, 'lib', 'leaflet', f)), f);
});
const PAGES = ['index.html', 'registre.html'].map(f => [f, readFileSync(path.join(MODULE, f), 'utf8')]);
const CODE = fichiersJS.map(f => [f, readFileSync(path.join(MODULE, 'js', f), 'utf8')]);
essai('bandeau « aucune valeur juridique » sur les deux pages', () => {
  for (const [f, h] of PAGES) assert.match(h, /aucune valeur juridique/i, f);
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
const ACTES = Object.fromEntries(M.MODELES.map(m => [m.id, construire(saisie(m.id))]));
essai('chaque modèle produit un acte complet (intitulé, visas, considérants, articles numérotés, recours, exécution)', () => {
  for (const [id, a] of Object.entries(ACTES)) {
    assert.ok(a.intitule && a.intitule.length <= 255, id);
    assert.ok(a.visas.length >= 3 && a.visas.every(v => v.startsWith('Vu ')), `${id} : visas`);
    assert.ok(a.considerants.length >= 1 && a.considerants.every(c => c.startsWith('Considérant')), `${id} : considérants`);
    assert.deepEqual(a.articles.map(x => x.numero), a.articles.map((_, i) => i + 1), `${id} : numérotation`);
    const t = a.articles.map(x => x.texte).join(' ');
    assert.match(t, /tribunal administratif de Nîmes/, `${id} : recours`);
    assert.match(a.articles.at(-1).texte, /chargés.*de l'exécution/, `${id} : exécution`);
    assert.ok(a.mesures.length >= 1, `${id} : mesures`);
  }
});
essai('aucun « undefined », « NaN », « null » ni accolade oubliée dans les textes des actes', () => {
  for (const [id, a] of Object.entries(ACTES)) for (const t of M.textesDeLActe(a)) assert.ok(!/undefined|NaN|\bnull\b|\$\{|…\s*$/.test(t), `${id} : ${t}`);
});
essai('aucun nom de personne ni mot proscrit dans les actes produits', () => {
  for (const [id, a] of Object.entries(ACTES)) for (const t of M.textesDeLActe(a)) {
    assert.ok(!P.contientPersonne(t), `${id} : ${t}`);
    assert.equal(proscrit(t), undefined, `${id} : ${t}`);
  }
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
essai('période temporaire : dates longues et heures dans l’article', () => {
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
  assert.ok(!Ctl.publiable(C, true));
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
essai('arrêté permanent avec prise d’effet à une date passée : bloquant', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { periode: { effet: 'date', date_effet: '2026-12-01' } }));
  assert.equal(trouver(C, c => c.id === 'effet-passe')?.niveau, 'bloquant');
});
essai('plages horaires à l’envers et paramètres hors bornes : bloquants', () => {
  const s = saisie('poids', 'rue paul arene', { parametres: { tonnage: 60 } });
  s.periode.plages = [{ de: '12:00', a: '09:00' }];
  const { C } = controler(s);
  assert.ok(trouver(C, c => c.id === 'tonnage' && c.niveau === 'bloquant'));
  assert.ok(trouver(C, c => c.id === 'plage-0' && c.niveau === 'bloquant'));
  assert.ok(trouver(controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 45 } })).C, c => c.id === 'vitesse'));
});
essai('nom de personne ou d’entreprise dans un texte libre : bloquant', () => {
  for (const t of ['Les travaux sont confiés à l’entreprise Exemple.', 'À la demande de Mme Exemple.']) {
    const s = saisie('trav-alternee'); s.article_libre = t;
    assert.ok(trouver(controler(s).C, c => c.id.startsWith('personne-') && c.niveau === 'bloquant'), t);
  }
  const s = saisie('trav-alternee'); s.considerants.ajoutes = ['Considérant que le pétitionnaire doit accéder au chantier ;'];
  assert.ok(trouver(controler(s).C, c => c.id.startsWith('personne-')));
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
essai('R9 : alternat sur l’avenue Pierre Augier pendant le chantier du n° 26.DST.1008 (08/12 → 22/12/2026)', () => {
  const r = avec(controler(saisie('trav-alternee', 'avenue pierre augier')).C, 'R9')[0];
  assert.ok(r); assert.match(r.message, /26\.DST\.1008/); assert.equal(r.niveau, 'à vérifier');
  // Après la fin du chantier relevé, plus de chevauchement
  const t = saisie('trav-alternee', 'avenue pierre augier', { periode: { debut: '2027-01-11', fin: '2027-01-12' } });
  assert.equal(avec(controler(t).C, 'R9').length, 0);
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
  const D = controler(saisie('stat-interdit', cle, { abroge: [echu.numero] })).C;
  assert.equal(trouver(D, c => c.id === `abroge-echu-${echu.numero}`)?.niveau, 'information', `${echu.numero} (${echu.etat})`);
});
essai('actes du registre de la maquette pris en compte (doublon, n° pris)', () => {
  const st = fauxStockage();
  const s1 = saisie('vitesse', 'rue escargot', { numero: 'MAQ-2026-001', parametres: { vitesse: 20 } });
  const a1 = construire(s1);
  const exp = X.exportInfraBox(a1, { commune: COMMUNE, geometries: geoms(s1), genere_le: `${JOUR}T10:00:00+01:00`, mis_en_ligne_le: `${JOUR}T10:00:00+01:00` });
  R.publier(st, { numero: a1.numero, intitule: a1.intitule, type: a1.type, voies: ['Rue de l’Escargot'], abroge: [], export: exp, releve: exp.correspondances.module_arretes }, `${JOUR}T10:00:00+01:00`);
  const reg = R.lire(st);
  const { C } = controler(saisie('vitesse', 'rue escargot', { numero: 'MAQ-2026-001', parametres: { vitesse: 20 } }), reg);
  assert.ok(trouver(C, c => c.id === 'numero-pris' && /registre de la maquette/.test(c.message)));
  const r6 = avec(controler(saisie('vitesse', 'rue escargot', { numero: 'MAQ-2026-002', parametres: { vitesse: 20 } }), reg).C, 'R6')[0];
  assert.ok(r6); assert.match(r6.message, /MAQ-2026-001.*\[acte du registre de la maquette\]/s);
});
essai('publiable : aucun bloquant, et les « à vérifier » cochés comme relus', () => {
  const { C } = controler(saisie('vitesse', 'rue paul arene', { parametres: { vitesse: 50 } }));
  assert.ok(Ctl.compter(C)['à vérifier'] >= 1 && Ctl.compter(C).bloquant === 0);
  assert.ok(!Ctl.publiable(C, false)); assert.ok(Ctl.publiable(C, true));
});
essai('aucun message de contrôle n’emploie un mot proscrit (tous modèles, voies de démonstration)', () => {
  for (const m of M.MODELES) for (const cle of ['rue paul arene', 'rue escargot', 'avenue pierre augier', 'traverse mediatheque', 'avenue jean moulin'])
    for (const c of controler(saisie(m.id, cle)).C) assert.equal(proscrit(c.message), undefined, `${m.id} / ${cle} : ${c.message}`);
});

// ============================================================================================================
titre('4. Exports');
const E = X.DIALOG_ENUMS;
const DIALOG = Object.fromEntries(M.MODELES.map(m => { const s = saisie(m.id); return [m.id, X.chargeUtileDiaLog(construire(s), { commune: COMMUNE, geometries: geoms(s), point: s.emplacement?.point })]; }));
essai('charge utile DiaLog : champs et énumérations de la spécification (POST /api/regulations)', () => {
  for (const [id, d] of Object.entries(DIALOG)) {
    const c = d.charge;
    assert.ok(c.identifier && c.identifier.length <= 60, `${id} identifier`);
    assert.ok(c.title && c.title.length <= 255, `${id} title`);
    assert.ok(E.category.includes(c.category), `${id} category ${c.category}`);
    assert.ok(E.subject.includes(c.subject), `${id} subject ${c.subject}`);
    if (c.subject === 'other') assert.ok(c.otherCategoryText && c.otherCategoryText.length <= 100, `${id} otherCategoryText`);
    assert.ok(['draft', 'published'].includes(c.status), `${id} status`);
    for (const ms of c.measures) {
      assert.ok(E.measureType.includes(ms.type), `${id} type ${ms.type}`);
      if (ms.type === 'speedLimitation') assert.ok(Number.isInteger(ms.maxSpeed), `${id} maxSpeed`);
      for (const p of ms.periods) {
        assert.ok(p.startDate && E.recurrenceType.includes(p.recurrenceType), `${id} période`);
        if (c.category === 'temporaryRegulation') assert.ok(p.endDate, `${id} endDate`);
      }
      assert.ok(ms.locations.length >= 1, `${id} locations`);
      for (const l of ms.locations) {
        assert.ok(E.roadType.includes(l.roadType), `${id} roadType ${l.roadType}`);
        if (l.roadType === 'rawGeoJSON') { const g = JSON.parse(l.rawGeoJSON.geometry); assert.ok(g.type && g.coordinates, `${id} géométrie`); }
      }
    }
  }
});
essai('charge utile DiaLog : jamais de n° de maison (houseNumber), jamais de nom de personne', () => {
  for (const [id, d] of Object.entries(DIALOG)) {
    const j = JSON.stringify(d.charge);
    assert.ok(!/houseNumber/.test(j), id);
    assert.deepEqual(P.verifierPublication(d.charge).filter(x => x.raison === 'nom de personne possible'), [], id);
  }
});
essai('correspondances DiaLog : vitesse, alternat, fermeture, sens unique, tonnage', () => {
  const t = id => DIALOG[id].charge.measures.map(x => x.type);
  assert.deepEqual(t('vitesse'), ['speedLimitation']);
  assert.ok(t('trav-alternee').includes('alternateRoad'));
  assert.ok(t('trav-barree').includes('noEntry'));
  assert.ok(t('circ-sens-unique').includes('oneWay'));
  const p = DIALOG.poids.charge.measures[0];
  assert.equal(p.type, 'noEntry'); assert.ok(p.vehicleSet.restrictedTypes.includes('heavyGoodsVehicle')); assert.ok(p.vehicleSet.heavyweightMaxWeight > 0);
  assert.equal(DIALOG.vitesse.charge.category, 'permanentRegulation');
});
essai('mesures sans équivalent dans DiaLog signalées (double sens, déviation, stationnement réglementé)', () => {
  assert.ok(DIALOG['circ-double-sens'].non_couvert.length >= 1);
  assert.ok(DIALOG['trav-barree'].non_couvert.some(x => x.mesure === 'déviation'));
  assert.ok(DIALOG['stat-duree'].non_couvert.length >= 1);
});
essai('dates DiaLog : ISO 8601 avec le décalage de Paris (hiver +01:00, été +02:00)', () => {
  assert.equal(X.decalageParis('2026-12-15'), '+01:00');
  assert.equal(X.decalageParis('2027-07-01'), '+02:00');
  const p = DIALOG['trav-alternee'].charge.measures[0].periods[0];
  assert.equal(p.startDate, '2026-12-21T00:00:00+01:00'); assert.equal(p.startTime, '2026-12-21T08:00:00+01:00');
  assert.equal(p.endTime, '2026-12-23T18:00:00+01:00');
});
essai('relevé : l’acte projeté au format du module des arrêtés passe la vérification de publication', () => {
  for (const [id, a] of Object.entries(ACTES)) {
    const r = X.versReleve(a, { id: 'x', date_publication: JOUR });
    assert.deepEqual(P.verifierPublication(r), [], id);
    assert.equal(r.type, a.type); assert.ok(r.voies.length >= 1);
  }
});
essai('export InfraBox : format provisoire déclaré, schémas consultés cités, avertissement, deux mois de mise en ligne', () => {
  const s = saisie('vitesse');
  const e = X.exportInfraBox(construire(s), { commune: COMMUNE, geometries: geoms(s), genere_le: `${JOUR}T10:00:00+01:00`, mis_en_ligne_le: `${JOUR}T10:00:00+01:00` });
  assert.equal(e.format, X.FORMAT); assert.match(e.statut_du_format, /provisoire/);
  assert.ok(e.schemas_consultes.length >= 2); assert.ok(e.avertissement);
  assert.equal(e.en_ligne_au_moins_jusqu_au, '2027-02-15');
  assert.ok(e.correspondances.dialog && e.correspondances.module_arretes);
  JSON.parse(JSON.stringify(e));
});
essai('destinations : registre, DiaLog et préfecture avec leur état honnête ; département si route départementale', () => {
  const d = X.destinations(ACTES.vitesse, { dialog: DIALOG.vitesse });
  const etat = id => d.find(x => x.id === id)?.etat;
  assert.equal(etat('registre'), 'maquette : rien n’est envoyé');
  assert.equal(etat('dialog'), 'à vérifier : dépôt par API non confirmé');
  assert.equal(etat('prefecture'), 'transmission préfecture : non prévue au départ');
  assert.ok(!d.some(x => x.id === 'departement'));
  assert.ok(X.destinations(ACTES.vitesse, { dialog: DIALOG.vitesse, rd: true }).some(x => x.id === 'departement'));
});
essai('nom de fichier sûr', () => {
  assert.equal(X.nomFichier('2026/12 n°4', 'dialog'), '2026_12_n_4-dialog.json');
});

// ============================================================================================================
titre('5. Registre simulé');
const entree = (numero, extra = {}) => ({ numero, intitule: `Arrêté ${numero}`, type: 'permanent', voies: ['Rue Paul Arene'], abroge: [], releve: { numero, type: 'permanent' }, ...extra });
essai('mise en ligne : horodatage, deux mois au moins (31/12 → 28/02), refus d’un n° déjà publié', () => {
  const st = fauxStockage();
  const e = R.publier(st, entree('MAQ-2026-001'), '2026-12-31T09:30:00+01:00');
  assert.equal(e.mis_en_ligne_le, '2026-12-31T09:30:00+01:00');
  assert.equal(e.en_ligne_au_moins_jusqu_au, '2027-02-28');
  assert.throws(() => R.publier(st, entree('maq-2026-001'), '2026-12-31T10:00:00+01:00'), /déjà/);
  assert.equal(R.lire(st).length, 1);
});
essai('abrogation par un acte du registre, puis retrait qui rend son état à l’acte abrogé', () => {
  const st = fauxStockage();
  R.publier(st, entree('MAQ-2026-001'), '2026-12-15T09:00:00+01:00');
  R.publier(st, entree('MAQ-2026-002', { abroge: ['MAQ-2026-001'] }), '2026-12-16T09:00:00+01:00');
  const un = () => R.lire(st).find(x => x.numero === 'MAQ-2026-001');
  assert.equal(R.etatEntree(un(), JOUR).etat, 'abrogé');
  R.retirer(st, 'MAQ-2026-002');
  assert.equal(R.etatEntree(un(), JOUR).etat, 'en vigueur');
});
essai('état d’un acte temporaire : à venir, en vigueur, échu', () => {
  const e = { numero: 'T', releve: { type: 'temporaire', debut: '2026-12-20', fin: '2026-12-22' } };
  assert.equal(R.etatEntree(e, '2026-12-15').etat, 'à venir');
  assert.equal(R.etatEntree(e, '2026-12-21').etat, 'en vigueur');
  assert.equal(R.etatEntree(e, '2026-12-23').etat, 'échu');
});
essai('stockage abîmé ou d’une autre forme : registre vide, brouillon ignoré, sans exception', () => {
  assert.deepEqual(R.lire(fauxStockage({ [R.CLE_REGISTRE]: '{pas du json' })), []);
  assert.deepEqual(R.lire(fauxStockage({ [R.CLE_REGISTRE]: '{"a":1}' })), []);
  assert.deepEqual(R.lire(fauxStockage({ [R.CLE_REGISTRE]: '[null, 3, {"numero":"X"}]' })), []);
  assert.equal(R.lireBrouillon(fauxStockage({ [R.CLE_BROUILLON]: '{"version":0}' })), null);
  const st = fauxStockage(); const s = saisie('vitesse'); R.ecrireBrouillon(st, s);
  assert.deepEqual(R.lireBrouillon(st), JSON.parse(JSON.stringify(s)));
});
essai('n° proposé : le premier libre, en évitant le registre et les n° relevés', () => {
  const st = fauxStockage();
  R.publier(st, entree('MAQ-2026-001'), '2026-12-15T09:00:00+01:00');
  assert.equal(R.prochainNumero(st, '2026', new Set(['MAQ-2026-002'])), 'MAQ-2026-003');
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
essai('acte HTML : filigrane, bandeau, texte échappé (pas de balise injectée)', () => {
  const s = saisie('vitesse'); s.article_libre = '<script>alert(1)</script> & <b>gras</b>';
  const h = A.rendreActe(construire(s), { commune: COMMUNE });
  assert.match(h, /SANS VALEUR JURIDIQUE/); assert.match(h, /&lt;script&gt;/);
  assert.ok(!/<script>|<b>gras/.test(h));
  assert.match(h, /la maquette n’en saisit aucun/);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s), ${sautes} sauté(s).`);
process.exit(echecs ? 1 : 0);
