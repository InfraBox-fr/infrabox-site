// Essais de la « première impression » au téléphone (passe mobile, lot 3, 16/12/2026), sans navigateur ni dépendance
// installée. Lancer depuis la racine du dépôt :  node outils/essais-site-mobile.mjs
//
//  1. Position → commune : arrondie à 3 décimales (≈ 100 m) avant de partir vers geo.api.gouv.fr ; réponse lue.
//  2. Commune retenue sur l'appareil : nom, code INSEE et département ; jamais la position.
//  3. Arrêtés relevés de la commune (index publié du module) ; dates courtes.
//  4. « Ce mois-ci » : prochaine échéance datée, tâches du calendrier du mois.
//  5. Bibliothèque : rubriques = onglets du site, adresses permanentes comprises par openLibraryItem, modes de l'adresse.
//  6. La page : fichiers chargés, formulaire de contact (étiquettes liées, autocomplete, noms et cible inchangés, aucun
//     attribut Netlify ajouté), appels réseau du script limités, CSS sans effet au bureau.
//  7. Lot 5 (17/12/2026) : S7 placeholder court, S8 libellés tactiles de la recherche, S9 maquette repliée, S10 sommaire
//     des mentions légales et ses ancres.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  arrondirPosition, urlCommuneDepuisPosition, urlSuggestionsCommunes, communesDepuisReponse, lireDetail, ecrireDetail, CLE_DETAIL,
  arretesDeLaCommune, dateCourte, nombre, ceMoisCi, libelleJours, joursAvant, RUBRIQUES, rubriqueDeTab, rubriqueDeType, adresseDeRubrique,
  modeBibliotheque, rubriquePourRecherche, normaliser,
  placeholderCommune, PLACEHOLDER_COMMUNE_LONG, PLACEHOLDER_COMMUNE_COURT, numeroTitre, entreesSommaire, ancreMentions,
} from '../site/mobile/site-mobile-calcul.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}
const memoire = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

console.log('1. Position → commune');
essai('arrondi à 3 décimales', () => {
  assert.deepEqual(arrondirPosition(43.693057, 5.501139), { lat: 43.693, lon: 5.501 });
  assert.deepEqual(arrondirPosition(-21.11449, 55.53628), { lat: -21.114, lon: 55.536 });
});
essai('position absurde refusée', () => {
  assert.equal(arrondirPosition(NaN, 5), null); assert.equal(arrondirPosition(91, 5), null); assert.equal(arrondirPosition(43, 181), null);
  assert.equal(urlCommuneDepuisPosition(undefined, 5), null);
});
essai('l’adresse envoyée ne porte que la position arrondie', () => {
  const u = urlCommuneDepuisPosition(43.6930571234, 5.5011398765);
  assert.ok(u.startsWith('https://geo.api.gouv.fr/communes?'));
  const q = new URL(u).searchParams;
  assert.equal(q.get('lat'), '43.693'); assert.equal(q.get('lon'), '5.501');
  assert.ok(!u.includes('43.6930') && !u.includes('5.5011'), 'pas plus de 3 décimales');
});
essai('suggestions : nom ou code postal, rien sous 2 lettres', () => {
  assert.equal(urlSuggestionsCommunes('P'), null);
  assert.equal(new URL(urlSuggestionsCommunes('Pertu')).searchParams.get('nom'), 'Pertu');
  assert.equal(new URL(urlSuggestionsCommunes('84120')).searchParams.get('codePostal'), '84120');
  assert.equal(new URL(urlSuggestionsCommunes('Saint-Rémy & co')).searchParams.get('nom'), 'Saint-Rémy & co');
});
essai('réponse de geo.api.gouv.fr lue, entrées incomplètes écartées', () => {
  const r = communesDepuisReponse([{ nom: 'Pertuis', code: '84089', codeDepartement: '84', codesPostaux: ['84120'] }, { nom: 'Ajaccio', code: '2A004', codeDepartement: '2A' }, { nom: 'X' }, null, { code: '13001' }]);
  assert.deepEqual(r, [{ nom: 'Pertuis', insee: '84089', dep: '84', cp: '84120' }, { nom: 'Ajaccio', insee: '2A004', dep: '2A', cp: '' }]);
  assert.deepEqual(communesDepuisReponse({ erreur: 1 }), []);
});

console.log('2. Commune retenue');
essai('nom, INSEE et département gardés ; le détail ne vaut que pour le même nom', () => {
  const s = memoire();
  ecrireDetail(s, { nom: 'Pertuis', insee: '84089', dep: '84', lat: 43.69, lon: 5.5 });
  assert.deepEqual(JSON.parse(s.getItem(CLE_DETAIL)), { nom: 'Pertuis', insee: '84089', dep: '84' }, 'aucune position gardée');
  assert.deepEqual(lireDetail(s, 'pertuis'), { nom: 'pertuis', insee: '84089', dep: '84' });
  assert.deepEqual(lireDetail(s, 'Meyreuil'), { nom: 'Meyreuil', insee: null, dep: null });
  assert.equal(lireDetail(s, ''), null);
  ecrireDetail(s, null); assert.equal(s.getItem(CLE_DETAIL), null);
});
essai('détail illisible ou faux code : ignoré', () => {
  const s = memoire(); s.setItem(CLE_DETAIL, '{pas du json');
  assert.deepEqual(lireDetail(s, 'Pertuis'), { nom: 'Pertuis', insee: null, dep: null });
  s.setItem(CLE_DETAIL, JSON.stringify({ nom: 'Pertuis', insee: '<b>', dep: '84' }));
  assert.equal(lireDetail(s, 'Pertuis').insee, null);
});
essai('stockage fermé : pas d’exception', () => {
  ecrireDetail({ setItem() { throw new Error('fermé'); }, removeItem() { throw new Error('fermé'); } }, { nom: 'Pertuis' });
});

console.log('3. Arrêtés relevés');
const index = JSON.parse(readFileSync(path.join(SITE, 'modules', 'arretes', 'donnees', 'index.json'), 'utf8'));
essai('Pertuis par son code, puis par son nom', () => {
  assert.equal(arretesDeLaCommune(index, { nom: 'Pertuis', insee: '84089' }).fichier, '84089.json');
  assert.equal(arretesDeLaCommune(index, { nom: 'pertuis', insee: null }).insee, '84089');
  for (const c of index.communes) assert.equal(arretesDeLaCommune(index, { nom: c.nom, insee: null }).insee, c.insee, c.nom);
});
essai('commune non relevée, homonymes, index absent', () => {
  assert.equal(arretesDeLaCommune(index, { nom: 'Lyon', insee: '69123' }), null);
  assert.equal(arretesDeLaCommune({ communes: [{ nom: 'Le Pin', insee: '30001' }, { nom: 'Le Pin', insee: '38001' }] }, { nom: 'Le Pin' }), null);
  assert.equal(arretesDeLaCommune(null, { nom: 'Pertuis' }), null);
  assert.equal(arretesDeLaCommune(index, null), null);
});
essai('dates et nombres', () => {
  assert.equal(dateCourte('2026-12-15'), '15 déc. 2026');
  assert.equal(dateCourte('2026-01-01'), '1er janv. 2026');
  assert.equal(dateCourte('bientôt'), '');
  assert.equal(nombre(6066), '6 066'); assert.equal(nombre(168), '168');
});

console.log('4. Ce mois-ci');
const ECH = [
  { id: 'passee', date: '2026-01-01', title: 'Passée' },
  { id: 'loin', date: '2028-06-30', title: 'Loin' },
  { id: 'lom', date: '2026-12-31', title: 'Stationnement 5 m', action: 'Recenser les places' },
  { id: 'recurrente', title: 'Récurrente', recurrent: 'Chaque année' },
];
const CAL = [{ m: 12, title: 'DOB', kind: 'obligation' }, { m: 12, title: 'Bilan' }, { m: 12, title: 'Aires de jeux' }, { m: 12, title: 'Quatrième' }, { m: 1, title: 'Janvier' }];
essai('prochaine échéance datée et calendrier du mois', () => {
  const r = ceMoisCi(ECH, CAL, new Date('2026-12-16T10:00:00'));
  assert.equal(r.echeance.id, 'lom'); assert.equal(r.echeance.jours, 16); assert.equal(r.echeance.jourDuMois, 31); assert.equal(r.echeance.moisCourt, 'déc.');
  assert.equal(r.mois.nom, 'décembre'); assert.equal(r.mois.nb, 4); assert.equal(r.mois.obligations, 1); assert.deepEqual(r.mois.titres, ['DOB', 'Bilan', 'Aires de jeux']);
});
essai('échéance du jour comprise ; plus rien à venir : aucune', () => {
  assert.equal(ceMoisCi(ECH, CAL, new Date('2026-12-31T08:00:00')).echeance.id, 'lom');
  assert.equal(ceMoisCi(ECH.slice(0, 1), [], new Date('2026-12-16T10:00:00')).echeance, null);
  assert.equal(ceMoisCi(null, null, new Date('2026-12-16T10:00:00')).mois.nb, 0);
});
essai('libellé des jours (même règle que les fiches d’échéance)', () => {
  assert.equal(libelleJours(16), 'J-16'); assert.equal(libelleJours(0), 'J-0'); assert.equal(libelleJours(90), 'J-90');
  assert.equal(libelleJours(120), 'Dans 4 mois'); assert.equal(libelleJours(400), 'Dans 1,1 ans'); assert.equal(libelleJours(-3), 'Échue depuis 3 j');
  assert.equal(joursAvant('2026-12-17', new Date('2026-12-16T10:00:00')), 2);
});

console.log('5. Bibliothèque');
const html = readFileSync(path.join(SITE, 'index.html'), 'utf8');
essai('une rubrique par onglet du site, dans le même ordre', () => {
  const onglets = [...html.matchAll(/class="lib-tab-btn[^"]*"|data-tab="([a-z]+)"/g)].map(m => m[1]).filter(Boolean);
  assert.deepEqual(RUBRIQUES.map(r => r.tab), onglets);
});
essai('chaque adresse de rubrique est comprise par openLibraryItem (même onglet)', () => {
  const m = /const tabByType = (\{[^}]+\})/.exec(html);
  assert.ok(m, 'tabByType trouvé');
  const tabByType = Function(`return ${m[1]}`)();
  for (const r of RUBRIQUES) {
    const type = adresseDeRubrique(r.tab).split('/')[1];
    assert.equal(tabByType[type] || 'guides', r.tab, r.tab);
    assert.equal(rubriqueDeType(type).tab, r.tab);
  }
  assert.equal(adresseDeRubrique('inconnue'), '#pilier-ressources');
  assert.equal(rubriqueDeTab('glossaire').libelle, 'Glossaire');
});
essai('mode de la bibliothèque d’après l’adresse', () => {
  assert.equal(modeBibliotheque('#pilier-ressources'), 'liste');
  assert.equal(modeBibliotheque('#pilier-ressources/glossaire'), 'rubrique');
  assert.equal(modeBibliotheque('#pilier-ressources/guide/guide-deci-sdis78'), 'rubrique');
  assert.equal(modeBibliotheque('#pilier-donnees'), null);
  assert.equal(modeBibliotheque(''), null);
});
essai('recherche depuis la liste : première rubrique qui a des résultats', () => {
  assert.equal(rubriquePourRecherche({ guides: 0, parcours: 0, glossaire: 2, calendrier: 4 }), 'glossaire');
  assert.equal(rubriquePourRecherche({ guides: 3, glossaire: 2 }), 'guides');
  assert.equal(rubriquePourRecherche({}), 'guides');
});
essai('normalisation des noms', () => { assert.equal(normaliser('  Saint-Rémy-de-Provence '), 'saint remy de provence'); });

console.log('6. La page');
const mjs = readFileSync(path.join(SITE, 'mobile', 'site-mobile.mjs'), 'utf8');
const css = readFileSync(path.join(SITE, 'mobile', 'site-mobile.css'), 'utf8');
essai('fichiers chargés par le site, script de module en fin de page', () => {
  assert.ok(html.includes('<link rel="stylesheet" href="mobile/site-mobile.css">'));
  assert.ok(html.includes('<script type="module" src="mobile/site-mobile.mjs"></script>'));
  assert.ok(html.indexOf('mobile/site-mobile.mjs') > html.indexOf('commun/mobile.js'));
  execFileSync(process.execPath, ['--check', path.join(SITE, 'mobile', 'site-mobile.mjs')]);
  execFileSync(process.execPath, ['--check', path.join(SITE, 'commun', 'mobile.js')]);
});
essai('formulaire de contact : étiquettes liées, autocomplete, 3 champs, cible et noms inchangés', () => {
  const f = /<div id="contact-modal"[\s\S]*?<\/form>/.exec(html)[0];
  assert.ok(f.includes('<form onsubmit="handleFormSubmit(event)" class="space-y-4">'), 'cible inchangée');
  assert.ok(!/\bname=|data-netlify|netlify-honeypot|\baction=|\bmethod=/.test(f), 'aucun nom, attribut Netlify, action ni méthode ajouté');
  for (const [id, ac] of [['contact-nom', 'name'], ['contact-organisme', 'organization'], ['contact-email', 'email']]) {
    assert.ok(f.includes(`<label for="${id}"`), `étiquette de ${id}`);
    assert.ok(new RegExp(`<input id="${id}"[^>]*autocomplete="${ac}"`).test(f), `autocomplete de ${id}`);
  }
  assert.equal((f.match(/<input /g) || []).length, 3);
  assert.ok(/id="contact-email" type="email"[^>]*enterkeyhint="send"/.test(f));
});
essai('script : appels réseau limités (communes de geo.api.gouv.fr, index des arrêtés), position non gardée', () => {
  const appels = [...mjs.matchAll(/fetch\(([^)]*)\)/g)].map(m => m[1].trim());
  assert.deepEqual(appels.sort(), ["'modules/arretes/donnees/index.json'", 'url', 'url'].sort());
  assert.ok(!/localStorage\.setItem|sessionStorage|document\.cookie/.test(mjs.replace(/localStorage\.setItem\('infrabox-essai', '1'\)/, '')), 'aucune écriture directe');
  assert.ok(!/watchPosition/.test(mjs), 'pas de suivi de position');
  assert.equal((mjs.match(/coords\./g) || []).length, 2, 'la position ne sert qu’à l’adresse arrondie');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(mjs), 'aucun HTML injecté');
  assert.ok(!/\.submit\(|requestSubmit/.test(mjs), 'aucun formulaire envoyé');
});
essai('CSS : hors des media de moins de 1 024 px, seulement le masquage des éléments ajoutés', () => {
  const sansCommentaires = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const auPremierNiveau = [];
  let p = 0, debut = 0;
  for (let k = 0; k < sansCommentaires.length; k++) {
    if (sansCommentaires[k] === '{') { if (p === 0) debut = sansCommentaires.lastIndexOf('}', k) + 1; p++; }
    else if (sansCommentaires[k] === '}') { p--; if (p === 0) auPremierNiveau.push(sansCommentaires.slice(debut, k + 1).trim()); }
  }
  for (const m of auPremierNiveau.filter(b => b.startsWith('@media'))) assert.ok(/^@media \((min-width: 640px\) and \()?max-width: (1023|639)\.98px\)/.test(m), `media inattendu : ${m.slice(0, 60)}`);
  const regles = auPremierNiveau.filter(b => !b.startsWith('@media'));
  for (const r of regles) {
    const [sel, decl] = r.split('{');
    assert.ok(sel.split(',').every(s => /^\s*\.ib-/.test(s) || /^\s*#ib-/.test(s)), `sélecteur du bureau : ${sel}`);
    assert.ok(/^\s*(display: none;|font-family:[^;]+;)\s*\}$/.test(decl), `déclaration du bureau : ${decl}`);
  }
});
essai('mentions et texte : aucun nom de personne ajouté, page inchangée hors des points d’accroche', () => {
  assert.ok(!/Alix|Matthieu|Julien/.test(mjs + css));
  assert.ok(html.includes("Toute l'info technique de votre commune, en deux clics."));
  assert.ok(html.includes('Gratuit, sans compte (une simple inscription pour l\'inventaire de ma commune).'));
});

console.log('7. Lot 5 : finitions (S7 à S10)');
essai('S7 : placeholder court au téléphone, rendu au bureau ; un autre texte n’est jamais touché', () => {
  assert.equal(placeholderCommune(PLACEHOLDER_COMMUNE_LONG, true), PLACEHOLDER_COMMUNE_COURT);
  assert.equal(placeholderCommune(PLACEHOLDER_COMMUNE_COURT, false), PLACEHOLDER_COMMUNE_LONG);
  assert.equal(placeholderCommune(PLACEHOLDER_COMMUNE_LONG, false), PLACEHOLDER_COMMUNE_LONG);
  assert.equal(placeholderCommune('Autre texte', true), 'Autre texte');
  assert.ok(html.includes(`placeholder="${PLACEHOLDER_COMMUNE_LONG}"`), 'texte du parcours inchangé dans la page');
});
essai('S7 : étapes du parcours en barre de progression par la seule feuille de style (sous 640 px)', () => {
  const bloc = /\/\* S7 [\s\S]*?@media \(max-width: 639\.98px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] || '';
  assert.match(bloc, /#inv-etapes > li \{[^}]*background: none;[^}]*border-top: 4px solid/);
  assert.match(bloc, /#inv-etapes > li\[aria-current\] \{[^}]*border-top-color: #059669/);
});
essai('S8 : « Annuler » au doigt, « Échap » et « Entrée = premier résultat » au clavier', () => {
  const m = /<div id="search-modal"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(html)[0];
  assert.ok(m.includes('<span class="ib-clavier-seul">Échap</span><span class="ib-tactile-seul">Annuler</span>'));
  assert.ok(m.includes('<span class="ib-clavier-seul"> · Entrée = premier résultat</span>'));
  assert.match(css, /@media \(max-width: 1023\.98px\) and \(pointer: coarse\) \{\s*#search-modal \.ib-clavier-seul \{ display: none; \}/);
  assert.match(css, /^\.ib-tactile-seul \{ display: none; \}$/m);
});
essai('S9 : maquette d’InfraPlanning repérée, repliée sous 640 px, bouton masqué au bureau', () => {
  assert.ok(html.includes('<div id="ib-maquette-planning" class="lg:col-span-6 mt-8 lg:mt-0 bg-slate-900'));
  assert.match(css, /#ib-maquette-planning:not\(\.ib-deplie\) > \.space-y-3 \{ display: none; \}/);
  assert.match(mjs, /'aria-expanded': 'false', 'aria-controls': usages\.id/);
});
essai('S10 : sommaire tiré des titres « n. Libellé », ancres #mentions-legales/n', () => {
  assert.equal(numeroTitre('5. Données personnelles et cookies'), 5);
  assert.equal(numeroTitre('Sommaire'), null);
  assert.equal(numeroTitre('2026. Bilan'), null);
  assert.deepEqual(entreesSommaire(['1. Éditeur du site', '  7. Inventaire  de ma commune ', 'Autre']), [{ n: 1, libelle: 'Éditeur du site' }, { n: 7, libelle: 'Inventaire de ma commune' }]);
  assert.equal(ancreMentions('#mentions-legales/7'), 7);
  assert.equal(ancreMentions('#mentions-legales'), null);
  assert.equal(ancreMentions('#pilier-ressources/7'), null);
  const titres = [...html.slice(html.indexOf('id="mentions-legales"')).matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map(m => m[1]).slice(0, 7);
  assert.deepEqual(entreesSommaire(titres).map(e => e.n), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(html.includes('<nav id="ib-sommaire-mentions" aria-label="Sommaire des mentions légales" hidden></nav>'));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
