// Essais des modules de bureau au téléphone (passe mobile, lot 4, 16/12/2026), sans navigateur ni dépendance installée.
// Lancer depuis la racine du dépôt :  node outils/essais-modules-mobile.mjs
//
//  1. Rédaction : pastille des contrôles, comptes lus, états des étapes, action principale.
//  2. InfraTrafic : taille des graphiques (textes de 12 px sous 1 024 px, taille d'origine au bureau), meilleurs créneaux
//     (ordre d'affichage seulement, créneaux et statuts du moteur inchangés), libellés d'heures.
//  3. Graphiques : sans les options nouvelles, le dessin est identique à celui d'avant le lot 4, octet pour octet.
//  5. Correctifs du 17/12 (iPhone) : clavier (hauteur de référence, barre au bas de la zone visible), fin de l'impression.
//  4. Pages : scripts chargés, règles nouvelles sous 640 / 1 024 px (bureau inchangé), aucun appel réseau, aucun mot
//     interdit, bandeau « maquette » toujours écrit, rien d'envoyé.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resumeControles, lireCompte, etatsEtapes, actionPrincipale } from '../site/modules/publication-arretes/js/mobile-calcul.mjs';
import { dimensionsGraphe, meilleursCreneaux, libelleCreneau, heureMin, LIBELLES_STATUT } from '../site/modules/infratrafic/js/affichage-mobile.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
const lire = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}

console.log('1. Rédaction');
// Nom et logo changés le 23/12/2026 (InfraBox → InfraCarto) : la version de comparaison est lue avec le nom actuel.
const nomActuel = (t) => t.replaceAll('InfraBox', 'InfraCarto').replace(/<span class="logo"[^>]*>iB<\/span>/g, '');
await essai('pastille : le bloquant d’abord, puis « à vérifier », sinon « Contrôles »', () => {
  assert.deepEqual(resumeControles({ bloquant: 2, 'à vérifier': 3, information: 1 }).texte, '2 bloquants');
  assert.equal(resumeControles({ bloquant: 1 }).texte, '1 bloquant');
  assert.equal(resumeControles({ bloquant: 1 }).classe, 'ib-bloquant');
  assert.equal(resumeControles({ 'à vérifier': 4 }).texte, '4 à vérifier');
  assert.equal(resumeControles({ 'à vérifier': 4 }).classe, 'ib-verifier');
  assert.equal(resumeControles({ information: 5 }).texte, 'Contrôles');
  assert.equal(resumeControles({}).classe, 'ib-ok');
});
await essai('pastille : libellé complet pour les lecteurs d’écran', () => {
  assert.equal(resumeControles({ bloquant: 1, 'à vérifier': 0, information: 2 }).libelle, 'Contrôles : 1 bloquant, 0 à vérifier, 2 informations. Ouvrir la liste.');
});
await essai('comptes lus sur les pastilles de la page', () => {
  assert.equal(lireCompte('2 bloquants'), 2); assert.equal(lireCompte('0 à vérifier'), 0); assert.equal(lireCompte(''), 0); assert.equal(lireCompte(undefined), 0);
  assert.equal(lireCompte('12 informations'), 12);
});
await essai('états des étapes : passées faites, bloquantes marquées', () => {
  assert.deepEqual(etatsEtapes(6, 3, ['5']), ['fait', 'fait', '', '', 'bloque', '']);
  assert.deepEqual(etatsEtapes(4, 1), ['', '', '', '']);
});
await essai('action principale : « Suivant », puis « Télécharger » à la dernière étape', () => {
  assert.deepEqual(actionPrincipale(1, 6), { libelle: 'Suivant', role: 'suivant' });
  assert.deepEqual(actionPrincipale(6, 6), { libelle: 'Télécharger', role: 'produits' });
});

console.log('2. InfraTrafic');
await essai('graphique au bureau : taille d’origine', () => {
  assert.deepEqual(dimensionsGraphe(1030, { largeur: 900, hauteur: 300, hauteurMin: 220 }, false), { largeur: 900, hauteur: 300, pasHeures: 3, tailleTexte: null });
});
await essai('graphique sous 1 024 px : une unité = un px, textes de 12 px, graduations espacées sur un téléphone', () => {
  assert.deepEqual(dimensionsGraphe(334.4, { largeur: 900, hauteur: 300, hauteurMin: 220 }, true), { largeur: 334, hauteur: 220, pasHeures: 6, tailleTexte: 12 });
  assert.deepEqual(dimensionsGraphe(700, { largeur: 900, hauteur: 300, hauteurMin: 220 }, true), { largeur: 700, hauteur: 233, pasHeures: 3, tailleTexte: 12 });
  assert.deepEqual(dimensionsGraphe(330, { largeur: 600, hauteur: 150, hauteurMin: 110 }, true), { largeur: 330, hauteur: 110, pasHeures: 6, tailleTexte: 12 });
});
await essai('graphique masqué (largeur inconnue) : taille d’origine, redessiné ensuite', () => {
  assert.equal(dimensionsGraphe(0, { largeur: 900, hauteur: 300 }, true).largeur, 900);
  assert.equal(dimensionsGraphe(NaN, { largeur: 600, hauteur: 150 }, true).tailleTexte, null);
});
const C = (debut, statut, retard = 0, file = 0, attente = 0) => ({ debut, statut, retard_max_min: retard, file_max_m: file, attente_max_s: attente, motifs: [] });
await essai('meilleurs créneaux : la gêne d’abord, puis les indicateurs, puis le plus proche de l’horaire prévu', () => {
  const l = [C(0, 'recommande'), C(480, 'limite', 2, 50), C(540, 'recommande', 1, 10), C(570, 'recommande'), C(600, 'recommande'), C(1020, 'deconseille', 9, 300)];
  assert.deepEqual(meilleursCreneaux(l, 480).map(x => x.debut), [570, 600, 0]);
  assert.deepEqual(meilleursCreneaux(l, 0).map(x => x.debut), [0, 570, 600]);
  assert.deepEqual(meilleursCreneaux(l).map(x => x.debut), [0, 570, 600]);
});
await essai('meilleurs créneaux : statuts et objets du moteur rendus tels quels, sans toucher la liste', () => {
  const l = [C(60, 'deconseille', 5), C(120, 'limite', 1)];
  const copie = JSON.stringify(l);
  const r = meilleursCreneaux(l, 60, 3);
  assert.equal(r[0], l[1]); assert.equal(r[1], l[0]); assert.equal(JSON.stringify(l), copie);
  assert.deepEqual(meilleursCreneaux(null), []); assert.deepEqual(meilleursCreneaux([{ debut: 1, statut: 'autre' }]), []);
});
await essai('distance à l’horaire prévu : d’un jour sur l’autre (23 h 30 est proche de 0 h 30)', () => {
  const l = [C(1410, 'recommande'), C(720, 'recommande')];
  assert.deepEqual(meilleursCreneaux(l, 30, 1).map(x => x.debut), [1410]);
});
await essai('libellés : « 9 h 30 → 18 h 30 », passé minuit compris', () => {
  assert.equal(libelleCreneau(570, 540), '9 h 30 → 18 h 30');
  assert.equal(libelleCreneau(1260, 540), '21 h 00 → 6 h 00');
  assert.equal(heureMin(0), '0 h 00'); assert.equal(heureMin(1440), '0 h 00');
  assert.deepEqual(Object.keys(LIBELLES_STATUT), ['recommande', 'limite', 'deconseille']);
});

console.log('3. Graphiques : dessin du bureau inchangé');
// DOM minimal : assez pour que barres() dessine, et pour comparer deux dessins.
function faux() {
  const noeud = (nom) => ({ nom, attrs: {}, enfants: [], texte: undefined,
    setAttribute(a, v) { this.attrs[a] = String(v); }, appendChild(e) { this.enfants.push(e); return e; },
    get firstChild() { return this.enfants[0] || null; }, removeChild(e) { this.enfants.splice(this.enfants.indexOf(e), 1); },
    set textContent(t) { this.texte = t; }, get textContent() { return this.texte; } });
  globalThis.document = { createElementNS: (_, n) => noeud(n) };
  return noeud('svg');
}
const serialiser = (n) => `<${n.nom}${Object.entries(n.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>${n.texte ?? ''}${n.enfants.map(serialiser).join('')}</${n.nom}>`;
// Les couleurs sont passées aux variables de la charte (24/12/2026) ; tout le reste du dessin ne bouge pas.
const A_LA_CHARTE = { '#2563eb': 'var(--sens1)', '#ea7500': 'var(--sens2)', '#fde68a': 'var(--ch-jaune)', '#e2e8f0': 'var(--ch-gris-200)', '#64748b': 'var(--ch-gris-500)', '#94a3b8': 'var(--ch-gris-500)' };
await essai('barres() sans options nouvelles = dessin d’avant le lot 4 (grand et petit graphique)', async () => {
  const ancien = execFileSync('git', ['show', 'origin/main:site/modules/infratrafic/js/graphiques.mjs'], { cwd: RACINE, encoding: 'utf8' });
  const A = await import('data:text/javascript;base64,' + Buffer.from(ancien).toString('base64'));
  const N = await import(pathToFileURL(path.join(SITE, 'modules/infratrafic/js/graphiques.mjs')).href);
  const series = [[...Array(24).keys()].map(h => (h * 37) % 410), [...Array(24).keys()].map(h => (h * 53) % 380)];
  const actives = [...Array(24).keys()].map(h => h >= 8 && h < 17);
  for (const opts of [{ unite: 'file (m)' }, { largeur: 600, hauteur: 150, compact: true }]) {
    const a = faux(); A.barres(a, series, actives, opts);
    const b = faux(); N.barres(b, series, actives, opts);
    assert.equal(serialiser(b), serialiser(a).replace(/#[0-9a-f]{6}/g, (c) => A_LA_CHARTE[c]));
  }
});
await essai('barres() au téléphone : tous les textes à 12 unités (= 12 px), graduations toutes les 6 h', async () => {
  const N = await import(pathToFileURL(path.join(SITE, 'modules/infratrafic/js/graphiques.mjs')).href);
  const s = faux(); N.barres(s, [[...Array(24)].map(() => 100)], null, { largeur: 334, hauteur: 220, pasHeures: 6, tailleTexte: 12 });
  const textes = s.enfants.filter(e => e.nom === 'text');
  assert.ok(textes.length > 0 && textes.every(t => t.attrs['font-size'] === '12'));
  assert.deepEqual(textes.filter(t => /h$/.test(t.texte)).map(t => t.texte), ['0 h', '6 h', '12 h', '18 h', '24 h']);
  const m = faux(); N.barres(m, [[1, 2]], null, { largeur: 330, hauteur: 110, compact: true, pasHeures: 6, tailleTexte: 12 });
  assert.ok(m.enfants.filter(e => e.nom === 'text').every(t => t.attrs['font-size'] === '12'));
});

console.log('4. Pages');
const MODULES = {
  'publication-arretes': { html: lire('modules/publication-arretes/index.html'), js: [lire('modules/publication-arretes/js/mobile.mjs'), lire('modules/publication-arretes/js/mobile-calcul.mjs')], css: lire('modules/publication-arretes/css/module.css'), script: 'js/mobile.mjs', item: 'redaction' },
  infratrafic: { html: lire('modules/infratrafic/index.html'), js: [lire('modules/infratrafic/js/mobile.mjs'), lire('modules/infratrafic/js/affichage-mobile.mjs')], css: lire('modules/infratrafic/css/infratrafic.css'), script: 'js/mobile.mjs', item: 'infratrafic' },
  debroussaillement: { html: lire('modules/debroussaillement/index.html'), js: [lire('modules/debroussaillement/js/telephone.js')], css: lire('modules/debroussaillement/css/module.css'), script: 'js/telephone.js', item: 'debroussaillement' },
  // Occupation du domaine public (AOT, 18/12/2026) : même modèle que la rédaction d'un arrêté (mobile-calcul.mjs importé).
  aot: { html: lire('modules/aot/index.html'), js: [lire('modules/aot/js/mobile.mjs')], css: lire('modules/aot/css/module.css'), script: 'js/mobile.mjs', item: 'aot' },
};
await essai('barre d’onglets et socle chargés dans les trois modules (onglet « Plus », entrée du module marquée)', () => {
  for (const [nom, m] of Object.entries(MODULES)) {
    assert.match(m.html, new RegExp(`<nav data-ib-navigation data-racine="\\.\\./\\.\\./" data-actif="plus" data-item="${m.item}"`), nom);
    assert.match(m.html, /<script src="\.\.\/\.\.\/commun\/mobile\.js" defer><\/script>/, nom);
    assert.ok(m.html.includes(`<script type="module" src="${m.script}"></script>`), nom);
    assert.ok(m.html.indexOf('commun/mobile.js') < m.html.indexOf(`<script type="module" src="${m.script}"`), `${nom} : le socle avant le script du module`);
  }
  // La liste des outils de « Plus » vit dans commun/charte.js, avec leurs icônes ; mobile.js la lit.
  const outils = /const OUTILS = \[([\s\S]*?)\n  \];/.exec(lire('commun/charte.js'))[1];
  for (const m of Object.values(MODULES)) assert.ok(outils.includes(`{ id: '${m.item}'`), m.item);
  assert.match(lire('commun/mobile.js'), /charte\.OUTILS/);
});
// Partie du lot 4 d'une feuille : tout ce qui suit le commentaire « lot 4 » ; chaque règle doit être sous une requête média
// d'écran étroit, sauf « display: none » des éléments ajoutés.
function regleshorsMedia(css) {
  const i = css.search(/(Passe mobile, lot 4|Lot 4 \(16\/12\/2026\)|\(lot 4, 16\/12\/2026\))/);
  assert.ok(i >= 0, 'bloc du lot 4 introuvable');
  const t = css.slice(css.lastIndexOf('/*', i)).replace(/\/\*[\s\S]*?\*\//g, '');
  const hors = []; let prof = 0, media = [], tampon = '';
  for (const c of t) {
    if (c === '{') { const sel = tampon.trim(); if (prof === 0 && sel.startsWith('@media')) media.push(sel); else if (!media.length || prof === 0) hors.push(sel); prof++; tampon = ''; }
    else if (c === '}') { prof--; if (prof === 0) media.pop(); tampon = ''; }
    else if (c === ';' && prof === 0) tampon = ''; else tampon += c;
  }
  return { hors, t };
}
await essai('règles nouvelles : sous 640 / 1 024 px seulement (bureau inchangé), sauf le « display: none » des ajouts', () => {
  const feuilles = { ...Object.fromEntries(Object.entries(MODULES).map(([k, m]) => [k, m.css])), socle: lire('commun/mobile.css'), site: lire('mobile/site-mobile.css') };
  for (const [nom, css] of Object.entries(feuilles)) {
    const { hors, t } = regleshorsMedia(css);
    for (const sel of hors) {
      const corps = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(t)?.[1] || '';
      assert.match(corps.trim(), /^display:\s*none;?$|font-family:/, `${nom} : « ${sel} » hors requête média : ${corps.trim()}`);
    }
    for (const m of t.match(/@media[^{]+/g) || []) assert.match(m, /max-width:\s*(1023\.98|639\.98)px|^@media print/, `${nom} : ${m}`);
  }
});
await essai('scripts nouveaux : aucun appel réseau, aucun HTML injecté, aucun stockage', () => {
  const tous = [...Object.values(MODULES).flatMap(m => m.js), lire('commun/mobile.js')];
  for (const js of tous) {
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(\s*['"]https?:/.test(js), 'appel réseau');
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(js), 'stockage');
  }
  for (const m of Object.values(MODULES)) for (const js of m.js) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(js), 'HTML injecté');
});
await essai('« m’envoyer le lien » : partage du système ou copie, jamais de courriel ni de formulaire', () => {
  const socle = lire('commun/mobile.js');
  const f = socle.slice(socle.indexOf('async function envoyerLien'), socle.indexOf('function blocEnvoyerLien'));
  assert.match(f, /navigator\.share/); assert.match(f, /clipboard\.writeText/);
  assert.ok(!/mailto:|<form|\.submit\(|fetch/.test(f));
});
await essai('rédaction : bandeau « maquette, aucune valeur juridique » toujours écrit, texte de la page inchangé', () => {
  const m = MODULES['publication-arretes'];
  assert.match(m.html, /<details class="ch-avertit"><summary class="ch-cadre"><b>Maquette<span class="long"> de démonstration<\/span> — aucune valeur juridique\.<\/b>/);
  // Charte (24/12/2026) : la bande ne se retire qu'au téléphone, pendant le parcours, quand la barre d'étapes porte la mention.
  const css = m.css.replace(/\/\*[\s\S]*?\*\//g, ''), avant = css.slice(0, css.indexOf('.ch-avertit'));
  assert.deepEqual([...css.matchAll(/([^{};]*\.ch-avertit[^{]*)\{[^}]*display:\s*none/g)].map(x => x[1].trim()), ['body.ib-parcours:not(.parcours-a-choisir, .brouillon-a-choisir) .ch-avertit', '.ch-avertit .long']);
  assert.match(avant.slice(avant.lastIndexOf('@media')), /^@media screen and \(max-width: 639\.98px\)/, 'au téléphone seulement');
  assert.match(m.js[0], /mention: 'Maquette — aucune valeur juridique'/);
  const ancien = nomActuel(execFileSync('git', ['show', 'origin/main:site/modules/publication-arretes/index.html'], { cwd: RACINE, encoding: 'utf8' }));
  const texte = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  // Fonction nouvelle du 17/12/2026 (déviation par sens, portion entre deux carrefours) : ses textes sont balisés
  // <!-- déviations --> … <!-- /déviations --> et retirés avant la comparaison ; tout le reste est inchangé.
  const sansDeviations = h => h.replace(/<!-- déviations -->[\s\S]*?<!-- \/déviations -->/g, '');
  // (17/12, lot 5 : depuis la fusion des déviations dans origin/main, on les retire des deux côtés)
  // Encadré « Avant de publier » de l'arrêté de l'État (décision du 18/12/2026, branche redaction-suite) : balisé
  // <!-- avant-de-publier-etat --> … <!-- /avant-de-publier-etat -->, retiré de même ; l'encadré de la commune est inchangé.
  // Image en tête de l'acte (18/12/2026, branche logos-en-tete) : bloc de l'étape 6 et ligne des sources, balisés
  // <!-- logos-en-tete --> … <!-- /logos-en-tete -->, retirés de même.
  // Déviation tracée des arrêtés de l'État (18/12/2026, branche deviation-etat) : balisée <!-- deviation-etat --> … <!-- /deviation-etat -->.
  const sansAjouts = h => sansDeviations(h).replace(/<!-- avant-de-publier-etat -->[\s\S]*?<!-- \/avant-de-publier-etat -->/g, '')
    .replace(/<!-- logos-en-tete -->[\s\S]*?<!-- \/logos-en-tete -->/g, '')
    .replace(/<!-- deviation-etat -->[\s\S]*?<!-- \/deviation-etat -->/g, '')
    // Lot « fond » des arrêtés de l'État (22/12/2026, branche arretes-district-fond) : fin liée à un événement, heure de
    // prise d'effet ; balisés <!-- fond-district --> … <!-- /fond-district -->.
    .replace(/<!-- fond-district -->[\s\S]*?<!-- \/fond-district -->/g, '')
    // Lot « ergonomie » des arrêtés d'un district (22/12/2026) : entrée par parcours (mairie, service routier), bouton
    // « Changer de parcours », blocs remplis par le script (reprise et modèles du district, calendrier des plages,
    // mesures en tableau, profil du service) ; balisés <!-- district-ergo --> … <!-- /district-ergo -->.
    .replace(/<!-- district-ergo -->[\s\S]*?<!-- \/district-ergo -->/g, '')
    // Lien vers l'autorisation d'occupation d'un chantier (23/12/2026) : <!-- occupation --> … <!-- /occupation -->.
    .replace(/<!-- occupation -->[\s\S]*?<!-- \/occupation -->/g, '')
    // Schémas de signalisation à joindre à l'arrêté d'une commune (23/12/2026) : <!-- schemas-communes --> … <!-- /schemas-communes -->.
    .replace(/<!-- schemas-communes -->[\s\S]*?<!-- \/schemas-communes -->/g, '')
    // Schémas du service routier (23/12/2026, branche schemas-routes) : <!-- schemas-routes --> … <!-- /schemas-routes -->.
    .replace(/<!-- schemas-routes -->[\s\S]*?<!-- \/schemas-routes -->/g, '');
  // Lot « communes » (23/12/2026, branche arretes-communes) : ajouts balisés <!-- communes --> … <!-- /communes -->, retirés
  // de même ; textes que la mission change (n° de maison et parcelles permis, commune au choix), listés un par un ici.
  const CHANGES = [
    ['extrait d’un cache de l’équipe ; fond Plan IGN', 'extrait d’un cache de l’équipe pour Pertuis, lues à l’ouverture pour les autres communes ; fond Plan IGN'],
    ['Commune pilote : chargement…', 'Commune : chargement…'],
    ['Arrêtés publiés de la commune pilote : relevé', 'Arrêtés publiés de la commune, quand ils sont relevés : relevé'],
    ['; à corriger au besoin (sans n° de maison).', '; à corriger au besoin.'],
    ['Repère (facultatif, sans n° de maison)', 'Repère (facultatif)'],
    ['Jamais de n° de maison : un lieu se désigne par la voie, une voie croisée, un repère, ou un point sur la carte.', 'N° de maison et parcelle cadastrale sont permis : ils restent dans l’acte et dans votre projet (.json), jamais dans des données publiées.'],
    // Charte (24/12/2026) : nom de l'outil, phrase du bandeau, « Détails », et le PDF « à faire relire » (accord donné).
    ['Rédiger et publier un arrêté de voirie', 'Rédiger un arrêté de voirie'],
    ['Aller au contenu InfraCarto Rédiger un arrêté de voirie maquette', 'Aller au contenu Rédiger un arrêté de voirie maquette Pas à pas ; InfraCarto vérifie la cohérence et met l’acte en page.'],
    ['le PDF prêt à signer et à publier', 'le PDF à faire relire, puis à signer'],
    ['aucune valeur juridique. Outil', 'aucune valeur juridique. Détails Outil'],
    // Compteur du site (28/12/2026) : « rien n'est envoyé » se dit de la saisie, pas de la page entière.
    ['Aucune donnée ne quitte la page (seul', 'Rien de ce que vous saisissez ne quitte la page (seul'],
    ['rien n’est envoyé ni publié.', 'votre arrêté n’est ni envoyé ni publié.'],
    // Clarté des écrans (02/01/2027) : ni nom de fichier, ni bibliothèque, ni n° de règle, ni sigle sans explication ; la liste des
    // règles de publication se déplie (« point par point »).
    ['Voies de la BD TOPO de l’IGN (tronçons nommés de la commune) et voies citées par les arrêtés publiés.', 'La carte montre les voies nommées de la commune, d’après l’IGN, et celles que citent les arrêtés publiés.'],
    ['la foire aux questions de la DGCL relus le 15/12/2026)', 'la foire aux questions de la direction générale des collectivités locales relus le 15/12/2026)'],
    ['et dans la version modifiable. Acte intégral', 'et dans la version modifiable. Les règles de la publication, point par point Acte intégral'],
    ['Règles R2 à R14 du module « Arrêtés de voirie » appliquées au projet, supposé publié et en vigueur, face aux arrêtés publiés relevés, compte tenu de sa période ; « Recoupement » : un arrêté relevé vise le même lieu pendant une période commune. Elles signalent et ne tranchent jamais.', 'Votre projet est comparé aux arrêtés publiés que nous avons relevés, comme s’il était déjà publié et en vigueur, pour la période choisie. « Même lieu, même période » : un arrêté relevé vise le même lieu pendant une période commune. Ces points signalent et ne tranchent jamais.'],
    ['relevé du module « Arrêtés de voirie » (actes publics réutilisables, CRPA L321-1 et L322-1)', 'relevé de l’outil « Arrêtés de voirie » (actes publics réutilisables, code des relations entre le public et l’administration, art. L. 321-1 et L. 322-1)'],
    ['BD TOPO (tronçons de route nommés), Licence Ouverte 2.0, extrait d’un cache de l’équipe pour Pertuis, lues', 'BD TOPO (la base des routes de l’IGN), Licence Ouverte 2.0, gardées sur le site pour Pertuis, lues'],
    ['photographies aériennes de la Géoplateforme, Licence Ouverte 2.0. Leaflet (BSD-2), copié dans lib/ .', 'photographies aériennes de l’IGN, Licence Ouverte 2.0.'],
    ['et foire aux questions de la DGCL, d’après l’étude de l’équipe du 15/12/2026.', 'et foire aux questions de la direction générale des collectivités locales, relus le 15/12/2026.'],
  ];
  const sansCommunes = h => sansAjouts(h).replace(/<!-- communes -->[\s\S]*?<!-- \/communes -->/g, '');
  const attendu = CHANGES.reduce((t, [a, b]) => t.split(a).join(b), texte(sansCommunes(ancien)));
  assert.equal(texte(sansCommunes(m.html)), attendu, 'texte visible de la page');
});
await essai('mots et données : ni « illégal », ni « caduc », ni « obsolète », ni nom, ni n° de maison ajoutés', () => {
  const ajouts = [...Object.values(MODULES).flatMap(m => m.js), lire('commun/mobile.js')].join('\n');
  assert.ok(!/ill[ée]gal|caduc|obsol[èe]te/i.test(ajouts));
  assert.ok(!/demandeur/i.test(ajouts));
});
await essai('InfraTrafic : aucune organisation ni aucun cas réel nommés dans les ajouts', () => {
  const ajouts = MODULES.infratrafic.js.join('\n') + MODULES.infratrafic.css.slice(MODULES.infratrafic.css.indexOf('lot 4'));
  assert.ok(!/DIR\b|DREAL|Vinci|APRR|Escota|Cerema|Sétra|Pertuis|Marseille|D973/i.test(ajouts));
});
// Un changement de calcul se décide et s'inscrit ici, avec l'empreinte du fichier voulu. 25/12/2026 : une déviation plus courte ou
// plus rapide que la route fermée compte pour zéro minute, avec une phrase « à vérifier » (essais-infratrafic.mjs).
// 02/01/2027 : un mot seulement, aucun calcul : un comptage à plus de 500 m se dit « sur la même route », plus « ici ».
const CALCUL_VOULU = { 'py/site_infratrafic.py': '58ed75b10c0737d2e5a4ab53dfda8ac15778bf3d7941f2bd0b12ce717df13336' };
await essai('calcul d’InfraTrafic : seul l’affichage change dans app.mjs (taille des dessins, liste des créneaux)', () => {
  const ancien = execFileSync('git', ['show', 'origin/main:site/modules/infratrafic/js/app.mjs'], { cwd: RACINE, encoding: 'utf8' });
  const nouveau = lire('modules/infratrafic/js/app.mjs');
  const appels = t => (t.match(/moteur\.appeler\([^)]*\)/g) || []).join('|');
  assert.equal(appels(nouveau), appels(ancien));
  assert.equal((nouveau.match(/etatPourPython\(/g) || []).length, (ancien.match(/etatPourPython\(/g) || []).length);
  for (const py of ['py/site_infratrafic.py', 'py/infratrafic_web/calcul.py']) {
    const a = nomActuel(execFileSync('git', ['show', `origin/main:site/modules/infratrafic/${py}`], { cwd: RACINE, encoding: 'utf8' }));
    const b = lire('modules/infratrafic', py); if (createHash('sha256').update(b).digest('hex') === CALCUL_VOULU[py]) continue;
    assert.equal(b, a, py);
  }
});

// Carte « Je valorise mon domaine public » (module AOT, lot 2, 18/12/2026) : page nouvelle, carte plein écran au téléphone.
await essai('carte du domaine public (aot/carte.html) : onglet « Plus », socle avant le script, ni réseau ni stockage ni HTML injecté au téléphone', () => {
  const h = lire('modules/aot/carte.html'), js = lire('modules/aot/js/carte-mobile.mjs'), css = lire('modules/aot/css/carte.css');
  assert.match(h, /<nav data-ib-navigation data-racine="\.\.\/\.\.\/" data-actif="plus" data-item="aot-carte"/);
  assert.ok(h.indexOf('commun/mobile.js') < h.indexOf('<script type="module" src="js/carte-mobile.mjs"></script>'));
  assert.match(h, /<details class="ch-avertit"><summary class="ch-cadre"><b>Maquette<span class="long"> de démonstration<\/span> — aucune valeur juridique\.<\/b>/);
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|innerHTML|outerHTML|insertAdjacentHTML/.test(js));
  assert.match(js, /IB\.feuille\('ib-feuille-legende'/);                       // légende dans une feuille
  for (const m of css.match(/@media[^{]+/g) || []) assert.match(m, /max-width:\s*(1023\.98|639\.98)px/);
});

console.log('5. Correctifs après l’essai sur iPhone (17/12/2026)');
// Fonction pure du socle (script classique, sans module) : lue dans commun/mobile.js et évaluée seule.
const SOCLE = lire('commun/mobile.js');
const srcClavier = /function clavierOuvert\([^)]*\) \{[\s\S]*?\n  \}/.exec(SOCLE)?.[0];
await essai('clavier ouvert : focus d’un champ ET zone visible réduite de plus de 20 % de la hauteur de référence', () => {
  assert.ok(srcClavier, 'clavierOuvert introuvable dans commun/mobile.js');
  const clavierOuvert = new Function(`${srcClavier}; return clavierOuvert;`)();
  assert.equal(clavierOuvert(true, 400, 760), true);           // iPhone : clavier de ~ 340 px
  assert.equal(clavierOuvert(true, 700, 760), false);          // barres d'outils de Safari repliées/dépliées : pas le clavier
  assert.equal(clavierOuvert(false, 300, 760), false);         // pas de champ : jamais le clavier
  assert.equal(clavierOuvert(true, 0, 760), true);             // hauteurs illisibles : le focus seul décide
  assert.equal(clavierOuvert(true, 400, 0), true);
  // La référence n'est plus window.innerHeight (qui peut suivre le clavier) : on garde la plus grande hauteur vue.
  assert.ok(!/vv\.height < window\.innerHeight/.test(SOCLE));
  assert.match(SOCLE, /clientHeight/);
});
await essai('zone visible tenue au redimensionnement ET au défilement (visualViewport et page)', () => {
  assert.match(SOCLE, /vv\.addEventListener\('resize', plusTard\); vv\.addEventListener\('scroll', plusTard\)/);
  assert.match(SOCLE, /window\.addEventListener\('scroll', plusTard/);
  assert.match(SOCLE, /--ib-hauteur-visible/); assert.match(SOCLE, /--ib-haut-visible/);
});
await essai('barre d’action clavier ouvert : posée au bas de la zone visible (même méthode que la fenêtre « Une idée, un bug ? »), téléphone seul', () => {
  const css = lire('commun/mobile.css');
  const i = css.indexOf('body.ib-clavier .ib-barre-parcours { top:');
  assert.ok(i > 0, 'règle introuvable');
  assert.match(css.slice(i, i + 220), /top: calc\(var\(--ib-haut-visible, 0px\) \+ var\(--ib-hauteur-visible, 100%\)\); bottom: auto;\s+transform: translateY\(-100%\)/);
  const avant = css.slice(0, i), media = avant.lastIndexOf('@media');
  assert.match(avant.slice(media, media + 40), /^@media \(max-width: 639\.98px\)/);
  assert.ok(avant.lastIndexOf('\n}') < media, 'la règle est dans la requête média du téléphone');
  assert.match(lire('commun/charte.css'), /inset: var\(--ib-haut-visible, 0px\) 0 auto;[^}]*height: var\(--ib-hauteur-visible, 100dvh\)/);
});
const I = await import(pathToFileURL(path.join(SITE, 'modules/publication-arretes/js/impression.mjs')).href);
await essai('impression : la mise en page de l’acte se défait au premier geste revenu sur la page, une seule fois', () => {
  const doc = new EventTarget(); let n = 0;
  const fin = I.nettoyerAuRetour(doc, () => n++);
  doc.dispatchEvent(new Event('afterprint')); doc.dispatchEvent(new Event('focus')); doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(n, 0, 'ni afterprint, ni focus, ni visibilité ne défont l’impression');
  doc.dispatchEvent(new Event('touchstart')); assert.equal(n, 1);
  doc.dispatchEvent(new Event('pointerdown')); doc.dispatchEvent(new Event('keydown')); fin();
  assert.equal(n, 1, 'une seule fois, écouteurs retirés');
  for (const g of ['pointerdown', 'keydown', 'wheel']) { let k = 0; const d = new EventTarget(); I.nettoyerAuRetour(d, () => k++); d.dispatchEvent(new Event(g)); assert.equal(k, 1, g); }
  let m = 0; const d2 = new EventTarget(); const f2 = I.nettoyerAuRetour(d2, () => m++); f2(); d2.dispatchEvent(new Event('pointerdown')); assert.equal(m, 1, 'nettoyage immédiat possible (nouvelle impression)');
});
await essai('impression : app.mjs ne vide plus la zone à « afterprint » ; le CSS n’imprime que l’acte tant que la zone est remplie', () => {
  const app = lire('modules/publication-arretes/js/app.mjs');
  assert.ok(!/addEventListener\('afterprint'/.test(app));
  const f = app.slice(app.indexOf("$('#imprimer').addEventListener"), app.indexOf('async function planPNG'));
  assert.ok(f.indexOf('window.print()') < f.indexOf('nettoyerAuRetour(document'), 'écouteurs posés après l’appel à print()');
  assert.match(f, /classList\.remove\('impression-acte'\); \$\('#zone-impression'\)\.innerHTML = ''; document\.title = titrePage;/);
  const css = lire('modules/publication-arretes/css/module.css');
  const p = css.slice(css.indexOf('@media print {'), css.indexOf('@page'));
  assert.match(p, /body:has\(> #zone-impression:not\(:empty\)\) > \*:not\(#zone-impression\) \{ display: none !important; \}/);
  assert.match(p, /body\.impression-acte > \*:not\(#zone-impression\) \{ display: none !important; \}/);
  assert.match(lire('modules/publication-arretes/index.html'), /<div id="zone-impression"><\/div>\n/);
});

console.log('6. Lot 5 : téléchargements d’InfraTrafic dans une feuille (I5)');
await essai('InfraTrafic : « Télécharger » ouvre une feuille (PDF, Excel, CSV, copier le lien) qui appuie sur les boutons de la page', () => {
  const js = lire('modules/infratrafic/js/mobile.mjs');
  assert.match(js, /IB\.feuille\('ib-feuille-exports', 'Télécharger'/);
  assert.match(js, /\['#b-pdf', '#b-xlsx', '#b-csv'\]/);
  assert.match(js, /if \(!o\.disabled\) o\.click\(\)/);
  assert.match(js, /IB\.envoyerLien\(bLien,/);
  assert.match(js, /faire: x => \{ recopier\(\); IB\.ouvrirFeuille\(feuilleExports, x\); \}/);
  assert.ok(!/\bfetch\s*\(|innerHTML|localStorage|sessionStorage/.test(js));
  const html = lire('modules/infratrafic/index.html');
  for (const id of ['b-pdf', 'b-xlsx', 'b-csv', 'etat-export']) assert.ok(html.includes(`id="${id}"`), id);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
