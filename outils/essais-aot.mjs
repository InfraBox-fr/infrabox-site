// Essais de la maquette « Occupation du domaine public » (site/modules/aot/), sans cadriciel ni dépendance ni réseau.
// Lancer depuis la racine du dépôt :  node outils/essais-aot.mjs
//
//  1. Modules : syntaxe, briques réutilisées du module de rédaction des arrêtés (exports présents).
//  2. Domanialité : présomption par le cadastre, correction et alerte.
//  3. Actes : chaque catégorie avec chaque autorité permise, convention, domaine privé (précaire, bail rural) ;
//     aucun bloquant sur une saisie complète ; texte, aperçu et .docx identiques ; zip et XML valides.
//  4. Contrôles bloquants : tacite reconduction, gratuité sans motif, exploitation économique sans publicité ni dispense,
//     voies de recours, durée, caractère précaire et révocable ; et quelques avertissements.
//  5. Registre local : inscription, remplacement, retrait, échéances (seuil de 60 jours), CSV, pas de bénéficiaire.
//  6. Cadastre et géocodage (fetch simulé), points d'entrée du lot 2 (paramètres d'adresse, preremplir).
//  7. Page : hôtes externes, vocabulaire, étiquettes des champs, liens d'entrée.
//  8. AOT de district (22/12/2026) : gabarit « État — occupation durable d'une route nationale » (21 ou 14 articles),
//     visas types et libres, signataire libre, clôture par ampliation, redevance détaillée, prescriptions, durée et délais,
//     mise en concurrence retirée par défaut et remise par une case, défauts de la reproduction (U1 à U10, avertissements),
//     renouvellement, modificatif, projet .json, registre de suivi (seuils, champs, import et export du tableau du service).
// Données inventées seulement (« Démonstration », SIREN 000000018) : aucune donnée du corpus.
// Date d'évaluation fixée au 18/12/2026. Code de sortie 1 si un essai échoue.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(RACINE, 'site');
const MOD = path.join(SITE, 'modules', 'aot');
const lire = (...p) => readFileSync(path.join(...p), 'utf8');
const imp = f => import(pathToFileURL(path.join(MOD, 'js', f)).href);
let reussis = 0, echecs = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n       ')}`); }
}

const M = await imp('modeles.mjs');
const A = await imp('acte.mjs');
const K = await imp('controles.mjs');
const D = await imp('docx.mjs');
const C = await imp('cadastre.mjs');
const R = await imp('registre.mjs');
const SU = await imp('suivi.mjs');
const RP = await imp('reprise.mjs');
const E = await imp('entree.mjs');
const AUJ = '2026-12-18';
const bloquants = s => K.controler(s, { aujourdhui: AUJ }).filter(p => p.niveau === 'bloquant');
const codesB = s => bloquants(s).map(p => p.code);
const niveau = (s, code, opts = {}) => K.controler(s, { aujourdhui: AUJ, ...opts }).filter(p => p.code === code).map(p => p.niveau);

// Saisie complète et valide (domaine public) pour une catégorie et une autorité.
function saisie(categorie = 'terrasse_ouverte', autorite = 'commune') {
  const s = M.nouvelleSaisie();
  s.numero = 'AOT-2026-001';
  s.cadastre = 'non'; s.domanialite = 'public'; s.affectationVerifiee = true;
  s.lieu.libelle = 'place de la Mairie, côté nord';
  M.appliquerAutorite(s, autorite);
  s.nomAutorite = { commune: 'Commune de Démonstration', epci: 'Communauté de communes de Démonstration', departement: 'Département de Démonstration', etat: 'Préfecture de Démonstration' }[autorite];
  s.service = autorite === 'etat' ? 'direction départementale des territoires et de la mer' : '';
  M.appliquerCategorie(s, categorie);
  s.objet = `occupation : ${M.CATEGORIES[categorie].libelle.toLowerCase()}`;
  s.beneficiaire = { type: 'personne_morale', denomination: '[bénéficiaire]', siret: '00000000000000', representant: 'gérant' };
  s.demandeDate = '2026-11-02'; s.surface_m2 = '12'; s.dimensions = '6 m × 2 m';
  s.debut = '2027-01-01'; s.fin = '2027-12-31';
  s.redevance = autorite === 'etat'
    ? { ...s.redevance, regime: 'drfip', modalite: 'ulterieur', montant: '', deliberation: 'du 1er décembre 2026', motifGratuite: '', motifLibre: '' }
    : { ...s.redevance, regime: 'deliberation', montant: '', deliberation: 'la délibération du 1er décembre 2026 fixant les tarifs', motifGratuite: '', motifLibre: '' };
  if (s.economique === 'oui') { s.procedure = s.procedure || 'selection'; s.publicite = 'le 2 novembre 2026 sur le site internet de l’autorité'; }
  s.tribunal = 'Démonstration'; s.lieuSignature = 'Démonstration'; s.dateActe = '2026-12-20';
  return s;
}
function saisiePrivee(famille = 'convention_precaire') {
  const s = M.nouvelleSaisie();
  Object.assign(s, { numero: 'AOT-2026-002', cadastre: 'oui', domanialite: 'prive', affectationVerifiee: true, forme: 'convention', famillePrivee: famille,
    nomAutorite: 'Commune de Démonstration', objet: famille === 'bail_rural' ? 'production végétale' : 'jardin de loisirs', debut: '2027-01-01',
    fin: famille === 'bail_rural' ? '2035-12-31' : '2027-12-31', motifPrecarite: 'projet d’aménagement à l’étude', juridictionJudiciaire: 'Démonstration',
    lieuSignature: 'Démonstration', economique: 'non' });
  s.parcelle = { insee: '84089', section: 'AB', numero: '0100', idu: '84089000AB0100', commune: 'Démonstration', surface_m2: 2064, lue: true };
  s.beneficiaire = { type: 'association', denomination: '[bénéficiaire]', siret: '', representant: 'président' };
  s.redevance = { regime: 'montant', montant: '100 € par an', deliberation: 'la délibération du 1er décembre 2026', motifGratuite: '', motifLibre: '' };
  return s;
}

// Lecture d'un zip « stocké » : fichiers, CRC vérifiés.
function lireZip(o) {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  let fin = o.length - 22; while (v.getUint32(fin, true) !== 0x06054b50) fin--;
  const n = v.getUint16(fin + 10, true); let p = v.getUint32(fin + 16, true);
  const f = {};
  for (let i = 0; i < n; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const crc = v.getUint32(p + 16, true), taille = v.getUint32(p + 20, true), ln = v.getUint16(p + 28, true), loc = v.getUint32(p + 42, true);
    const nom = new TextDecoder().decode(o.subarray(p + 46, p + 46 + ln));
    const deb = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
    const d = o.subarray(deb, deb + taille);
    assert.equal(C2(d), crc, `CRC ${nom}`);
    f[nom] = new TextDecoder().decode(d);
    p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return f;
}
let C2;
// XML bien formé (sans DTD) : balises équilibrées, entités connues seulement.
function xmlBienForme(x) {
  const pile = [];
  const corps = x.replace(/^<\?xml[^>]*\?>\s*/, '');
  for (const m of corps.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|&(\w+|#\d+);|[<>]/g)) {
    if (m[0] === '<' || m[0] === '>') throw new Error('chevron nu');
    if (m[5]) { if (!['amp', 'lt', 'gt', 'quot', 'apos'].includes(m[5]) && !m[5].startsWith('#')) throw new Error(`entité ${m[5]}`); continue; }
    if (m[4]) continue;
    if (m[1]) { if (pile.pop() !== m[2]) throw new Error(`fermeture ${m[2]}`); } else pile.push(m[2]);
  }
  assert.equal(pile.length, 0, 'balises non fermées');
}
const texteDocx = xml => [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map(p => [...p[1].matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>|<w:br\/>|<w:tab\/>/g)]
  .map(t => (t[0] === '<w:br/>' ? '\n' : t[0] === '<w:tab/>' ? ' ' : t[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"))).join('')).join('\n');
const norm = x => x.replace(/[\s.…]+/g, ' ').replace(/ :/g, ':').trim();

console.log('1. Modules');
await essai('syntaxe de tous les modules du dossier js/', () => {
  for (const f of readdirSync(path.join(MOD, 'js'))) execFileSync(process.execPath, ['--check', path.join(MOD, 'js', f)]);
});
await essai('briques réutilisées par import (module de rédaction des arrêtés) : exports présents', async () => {
  const d = await import(pathToFileURL(path.join(SITE, 'modules/publication-arretes/js/docx.mjs')).href);
  for (const k of ['zipStocke', 'xmlEsc', 'STYLES_XML', 'crc32']) assert.ok(k in d, k);
  C2 = d.crc32;
  const p = await import(pathToFileURL(path.join(SITE, 'modules/publication-arretes/js/personnes.mjs')).href);
  assert.equal(typeof p.contientPersonne, 'function');
  for (const [f, ks] of [['impression.mjs', ['nettoyerAuRetour']], ['departements.mjs', ['nomDepartement']], ['mobile-calcul.mjs', ['resumeControles', 'lireCompte', 'etatsEtapes', 'actionPrincipale']]]) {
    const x = await import(pathToFileURL(path.join(SITE, 'modules/publication-arretes/js', f)).href);
    for (const k of ks) assert.equal(typeof x[k], 'function', `${f} ${k}`);
  }
  const imports = readdirSync(path.join(MOD, 'js')).flatMap(f => [...lire(MOD, 'js', f).matchAll(/from '(\.\.\/\.\.\/[^']+)'/g)].map(m => m[1]));
  assert.ok(imports.every(i => i.startsWith('../../publication-arretes/js/')), imports.join(', '));
});

console.log('2. Domanialité');
await essai('non cadastré → domaine public supposé ; cadastré → domaine privé supposé', () => {
  assert.equal(M.domanialiteSupposee('non'), 'public'); assert.equal(M.domanialiteSupposee('oui'), 'prive'); assert.equal(M.domanialiteSupposee(''), '');
  assert.equal(M.LIBELLE_DOMANIALITE.public, 'Domaine public supposé'); assert.equal(M.LIBELLE_DOMANIALITE.prive, 'Domaine privé supposé');
});
await essai('correction de la présomption : alerte « à vérifier » (école, mairie, jardin public ; route cadastrée)', () => {
  const s = saisie(); s.cadastre = 'oui'; s.parcelle = { ...s.parcelle, section: 'AB', numero: '0100', lue: true };
  const p = K.controler(s, { aujourdhui: AUJ }).find(x => x.code === 'domanialite-corrigee');
  assert.equal(p.niveau, 'à vérifier');
  assert.match(p.message, /école/); assert.match(p.message, /mairie/); assert.match(p.message, /jardin public/); assert.match(p.message, /route ou une autoroute/);
  const t = saisie(); t.affectationVerifiee = false;
  assert.deepEqual(niveau(t, 'affectation'), ['à vérifier']);
});

console.log('3. Actes');
await essai('chaque catégorie, avec chaque autorité permise : aucun bloquant sur une saisie complète', () => {
  let n = 0;
  for (const [cle, c] of Object.entries(M.CATEGORIES)) for (const aut of c.autorites) {
    const s = saisie(cle, aut);
    assert.deepEqual(codesB(s), [], `${cle} / ${aut}`);
    n++;
  }
  assert.ok(n >= 30, `${n} combinaisons`);
});
await essai('chaque catégorie : titre, articles numérotés sans saut, recours, précarité, redevance, exécution', () => {
  for (const [cle, c] of Object.entries(M.CATEGORIES)) for (const aut of c.autorites) {
    const s = saisie(cle, aut);
    const k = A.contenuActe(s);
    const txt = A.texteActe(k);
    assert.match(k.titre, s.forme === 'convention' ? /^CONVENTION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC/ : c.durable ? /^ARRÊTÉ DE VOIRIE PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC ROUTIER NATIONAL$/ : /^ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC/, cle);
    k.articles.forEach((a, i) => assert.ok(a.titre.startsWith(`Article ${i === 0 ? '1er' : i + 1} – `), `${cle} : ${a.titre}`));
    assert.ok(k.articles.some(a => /recours/i.test(a.titre)), `${cle} recours`);
    assert.match(txt, /tribunal administratif de Démonstration/);
    assert.match(txt, /précaire et révocable/);
    assert.match(txt, /n’est pas renouvelable tacitement/);
    assert.match(txt, /\[bénéficiaire\]/);
    assert.ok(!/ill[ée]gal|caduc|obsol[èe]te|particulier/i.test(txt), `${cle} vocabulaire`);
    if (aut === 'etat') { assert.match(txt, /direction régionale des finances publiques/); assert.match(txt, /Le Préfet de Démonstration/); assert.ok(!/€/.test(txt), 'aucun montant calculé pour l’État'); }
    if (s.forme === 'arrete') assert.match(txt, /\nARRÊTE\n/);
    if (c.circulation) assert.ok(k.notes.some(x => /arrêté de police de la circulation/.test(x)));
  }
});
await essai('arrêté de la commune : « Le Maire de la commune de … », visas CGPPP et demande, délégation visée', () => {
  const s = saisie(); s.signataire = 'adjoint'; s.delegation = 'l’arrêté du 3 juillet 2026 portant délégation de fonction';
  const k = A.contenuActe(s);
  assert.equal(k.intro[0], 'Le Maire de la commune de Démonstration,');
  assert.ok(k.visas[0].texte.startsWith('Vu le code général de la propriété des personnes publiques'));
  assert.ok(k.visas.some(v => v.texte === 'Vu l’arrêté du 3 juillet 2026 portant délégation de fonction ;'));
  assert.ok(k.visas.some(v => /Vu la demande présentée le 2 novembre 2026 par \[bénéficiaire\]/.test(v.texte)));
  assert.equal(k.signatures[0].fonction, 'Pour le Maire et par délégation,\nl’adjoint au maire délégué');
});
await essai('dérogation motivée : considérant et note « à rendre public » (L. 2122-1-3)', () => {
  const s = saisie('kiosque'); Object.assign(s, { procedure: 'derogation', motifDerogation: 'seul_occupant_possible', motivation: 'seul l’exploitant du bâtiment voisin peut desservir l’emplacement' });
  const k = A.contenuActe(s);
  assert.ok(k.preambule.some(x => /L\. 2122-1-3, 1°/.test(x) && /seul l’exploitant/.test(x)));
  assert.ok(k.notes.some(x => /À rendre public/.test(x)));
  assert.deepEqual(codesB(s), []);
});
await essai('domaine privé : convention précaire et bail rural (DOMAINE-PRIVE), juge judiciaire, pas de visa L. 2122', () => {
  for (const f of ['convention_precaire', 'bail_rural']) {
    const s = saisiePrivee(f);
    assert.deepEqual(codesB(s), [], f);
    const k = A.contenuActe(s); const txt = A.texteActe(k);
    assert.ok(!/L\. 2122-1/.test(txt), `${f} : pas de visa de l’AOT`);
    assert.match(txt, f === 'bail_rural' ? /tribunal paritaire des baux ruraux de Démonstration/ : /tribunal judiciaire de Démonstration/);
    assert.equal(k.signatures.length, 2);
    if (f === 'convention_precaire') { assert.match(k.titre, /CONVENTION D’OCCUPATION PRÉCAIRE DU DOMAINE PRIVÉ/); assert.match(txt, /ne peut en aucun cas être assimilée à un bail/); assert.match(txt, /projet d’aménagement à l’étude/); assert.match(txt, /contenance cadastrale : 2064 m²/); }
    else assert.match(k.titre, /BAIL RURAL/);
  }
  const s = saisiePrivee(); s.renouvellement = 'tacite';
  assert.ok(!codesB(s).includes('tacite'), 'la tacite reconduction reste possible sur le domaine privé');
  assert.deepEqual(niveau(s, 'duree-totale'), ['à vérifier']);
});
await essai('texte à copier, aperçu et .docx : même texte, même ordre (zip valide, CRC, XML bien formé)', () => {
  const cas = [saisie(), saisie('kiosque'), saisie('dpm', 'etat'), saisiePrivee(), saisiePrivee('bail_rural')];
  cas[0].beneficiaire.denomination = 'A & B <démonstration> "test"';
  for (const s of cas) {
    const k = A.contenuActe(s);
    const f = lireZip(D.docxDeLActe(k, { date: new Date(2026, 11, 18) }));
    assert.deepEqual(Object.keys(f).sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
    for (const [nom, x] of Object.entries(f)) xmlBienForme(x, nom);
    const dx = norm(texteDocx(f['word/document.xml']));
    const tx = norm(A.texteActe(k).replace(/(Prénom|Nom|Qualité) : …+/g, '$1:'));
    assert.equal(dx, tx, s.categorie || s.famillePrivee);
    assert.ok(!f['docProps/core.xml'].includes('A & B'), 'pas de bénéficiaire dans les propriétés');
    const html = A.rendreActe(k);
    assert.ok(!/<démonstration>/.test(html) && !/"test"/.test(html.replace(/="[^"]*"/g, '')), 'aperçu échappé');
    for (const a of k.articles) assert.ok(html.includes(A.esc(a.titre)));
  }
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'essais-aot-'));
  try {
    const fic = path.join(tmp, 'acte.docx'); writeFileSync(fic, D.docxDeLActe(A.contenuActe(saisie())));
    try { execFileSync('unzip', ['-t', fic], { stdio: 'pipe' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    try { const t = execFileSync('textutil', ['-convert', 'txt', '-stdout', fic], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); assert.match(t, /Article 15 – Voies et délais de recours/); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

console.log('4. Contrôles');
await essai('B1 : pas de tacite reconduction sur le domaine public (reconduction expresse permise)', () => {
  const s = saisie(); s.renouvellement = 'tacite';
  assert.ok(codesB(s).includes('tacite'));
  s.renouvellement = 'expresse'; s.dureeTotale = '3 ans';
  assert.deepEqual(codesB(s), []);
  assert.match(A.texteActe(A.contenuActe(s)), /reconduite par décision expresse.*3 ans/);
});
await essai('B2 : pas de gratuité sans motif ; motif réservé aux communes ; délibération exigée ; « à vérifier »', () => {
  const s = saisie(); s.redevance.regime = 'gratuite'; s.redevance.deliberation = '';
  assert.ok(codesB(s).includes('gratuite'));
  s.redevance.motifGratuite = 'association_interet_general';
  assert.deepEqual(codesB(s), []);
  assert.deepEqual(niveau(s, 'gratuite-a-verifier'), ['à vérifier']);
  s.redevance.motifGratuite = 'association_deliberation';
  assert.ok(codesB(s).includes('gratuite'), 'délibération exigée');
  s.redevance.deliberation = 'la délibération du 1er décembre 2026';
  assert.deepEqual(codesB(s), []);
  const e = saisie('terrasse_ouverte', 'epci'); e.redevance = { ...e.redevance, regime: 'gratuite', motifGratuite: 'association_deliberation', deliberation: 'la délibération' };
  assert.ok(codesB(e).includes('gratuite'), 'L. 2125-1-2 : communes seulement');
  const p = saisiePrivee(); p.redevance.regime = 'gratuite';
  assert.ok(codesB(p).includes('gratuite'));
  p.redevance.motifLibre = 'local associatif d’intérêt général';
  assert.deepEqual(codesB(p), []);
});
await essai('B3 : exploitation économique sans publicité ni dispense', () => {
  const s = saisie('foodtruck');
  s.economique = ''; assert.ok(codesB(s).includes('economique'));
  s.economique = 'oui'; s.procedure = ''; assert.ok(codesB(s).includes('concurrence'));
  s.procedure = 'publicite_simple'; s.publicite = ''; assert.ok(codesB(s).includes('concurrence'));
  s.publicite = 'le 2 novembre 2026 sur le site internet'; assert.deepEqual(codesB(s), []);
  s.procedure = 'derogation'; assert.ok(codesB(s).includes('concurrence'), 'motif');
  s.motifDerogation = 'infructueuse'; assert.ok(codesB(s).includes('concurrence'), 'motivation');
  s.motivation = 'l’avis publié est resté sans réponse'; assert.deepEqual(codesB(s), []);
  assert.ok(A.contenuActe(s).visas.some(v => /L\. 2122-1-3, 3°/.test(v.texte)));
  s.motifDerogation = 'urgence'; s.fin = '2028-06-30';
  assert.ok(codesB(s).includes('urgence-duree'), 'urgence : un an au plus');
  const n = saisie('chantier_stationnement'); assert.equal(n.economique, 'non'); assert.deepEqual(codesB(n), []);
});
await essai('B4 : voies de recours obligatoires (tribunal nommé ; juge judiciaire au domaine privé)', () => {
  const s = saisie(); s.tribunal = '';
  assert.ok(codesB(s).includes('recours'));
  const c = saisie('kiosque'); c.tribunal = ''; assert.ok(codesB(c).includes('recours'));
  const p = saisiePrivee(); p.juridictionJudiciaire = ''; assert.ok(codesB(p).includes('recours'));
});
await essai('B5 : durée obligatoire (début, fin, ordre)', () => {
  const s = saisie(); s.fin = '';
  assert.ok(codesB(s).includes('duree'));
  s.fin = '2026-12-01'; s.debut = '2027-01-01'; assert.ok(codesB(s).includes('duree'));
  s.debut = ''; s.fin = '2027-12-31'; assert.ok(codesB(s).includes('duree'));
  const l = saisie(); l.fin = '2034-12-31'; assert.deepEqual(niveau(l, 'duree-longue'), ['à vérifier']);
  const pa = saisie(); pa.debut = '2026-01-01'; pa.fin = '2026-06-30'; assert.deepEqual(niveau(pa, 'fin-passee'), ['à vérifier']);
});
await essai('B6 : caractère précaire et révocable de l’AOT ordinaire (droits réels : avertissement seulement)', () => {
  const s = saisie(); s.precaire = false;
  assert.ok(codesB(s).includes('precaire'));
  assert.ok(!/précaire et révocable/.test(A.texteActe(A.contenuActe(s))));
  s.droitsReels = true;
  assert.ok(!codesB(s).includes('precaire'));
  assert.deepEqual(niveau(s, 'droits-reels'), ['à vérifier']);
  const p = saisiePrivee(); p.motifPrecarite = ''; assert.ok(codesB(p).includes('motif-precarite'), 'précarité motivée au domaine privé');
});
await essai('État : la redevance n’est jamais calculée (montant de la commune refusé, renvoi à la DRFIP)', () => {
  const s = saisie('dpm', 'etat'); s.redevance.regime = 'montant'; s.redevance.montant = '1 000 €';
  assert.ok(codesB(s).includes('redevance-autorite'));
  assert.deepEqual(Object.entries(M.REGIMES).filter(([, r]) => r.autorites.includes('etat')).map(([k]) => k), ['drfip', 'forfait_electrique', 'gratuite']);
});
await essai('avertissements : nom de personne hors du champ bénéficiaire, délibération non visée, chevauchement au registre', () => {
  const s = saisie(); s.objet = 'terrasse de Mme Exemple';
  assert.deepEqual(niveau(s, 'personne'), ['à vérifier']);
  const d = saisie(); d.redevance.deliberation = ''; assert.deepEqual(niveau(d, 'deliberation'), ['à vérifier']);
  const r = [{ numero: 'AOT-2026-009', lieu: 'Place de la mairie,  côté nord', idu: '', debut: '2027-06-01', fin: '2028-05-31' }];
  assert.deepEqual(niveau(saisie(), 'chevauchement', { registre: r }), ['à vérifier']);
  r[0].debut = '2028-01-01'; r[0].fin = '2028-05-31';
  assert.deepEqual(niveau(saisie(), 'chevauchement', { registre: r }), []);
});
await essai('téléchargement : bloqué par un bloquant ; « à vérifier » cochés comme lus', () => {
  const s = saisie(); const p = K.controler(s, { aujourdhui: AUJ });
  assert.equal(K.telechargeable(p, false), !p.some(x => x.niveau === 'à vérifier'));
  assert.equal(K.telechargeable(p, true), true);
  s.fin = ''; assert.equal(K.telechargeable(K.controler(s, { aujourdhui: AUJ }), true), false);
  assert.deepEqual(K.compter([{ niveau: 'bloquant' }, { niveau: 'information' }]), { bloquant: 1, 'à vérifier': 0, information: 1 });
});

console.log('5. Registre local');
const faux = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
await essai('inscription sans bénéficiaire, remplacement au même n°, retrait, vidage', () => {
  const st = faux(); const s = saisie();
  R.enregistrer(st, R.entreeDepuisSaisie(s, { libelleCategorie: 'Terrasse ouverte', famille: 'Arrêté', maintenant: new Date('2026-12-18T10:00:00Z') }));
  assert.ok(!st.m.get(R.CLE_REGISTRE).includes('bénéficiaire') && !st.m.get(R.CLE_REGISTRE).includes('00000000000000'), 'ni bénéficiaire ni SIRET');
  s.fin = '2027-06-30'; R.enregistrer(st, R.entreeDepuisSaisie(s));
  assert.equal(R.lireRegistre(st).length, 1); assert.equal(R.lireRegistre(st)[0].fin, '2027-06-30');
  const t = saisie(); t.numero = 'AOT-2026-002'; R.enregistrer(st, R.entreeDepuisSaisie(t));
  assert.deepEqual(R.lireRegistre(st).map(e => e.numero), ['AOT-2026-002', 'AOT-2026-001']);
  R.retirer(st, 'AOT-2026-002'); assert.deepEqual(R.lireRegistre(st).map(e => e.numero), ['AOT-2026-001']);
  R.vider(st); assert.deepEqual(R.lireRegistre(st), []);
  assert.throws(() => R.enregistrer(st, { numero: '' }), /sans numéro/);
  assert.equal(M.prochainNumero(2026, ['AOT-2026-001', 'aot-2026-002']), 'AOT-2026-003');
});
await essai('échéances : moins de 60 jours → alerte ; échu ; à venir ; en cours', () => {
  const l = [
    { numero: 'a', debut: '2026-01-01', fin: '2027-02-15' },   // 59 jours
    { numero: 'b', debut: '2026-01-01', fin: '2027-02-16' },   // 60 jours
    { numero: 'c', debut: '2026-01-01', fin: '2026-12-17' },   // hier
    { numero: 'd', debut: '2027-03-01', fin: '2027-09-30' },
    { numero: 'e', debut: '', fin: '' },
  ];
  const e = Object.fromEntries(R.echeances(l, AUJ).map(x => [x.numero, x]));
  assert.equal(e.a.etat, 'proche'); assert.equal(e.a.jours, 59);
  assert.equal(e.b.etat, 'en_cours'); assert.equal(e.c.etat, 'echu'); assert.equal(e.d.etat, 'a_venir'); assert.equal(e.e.etat, 'inconnu');
  assert.deepEqual(R.alertes(l, AUJ).map(x => x.numero), ['a']);
  assert.equal(R.LIBELLES_ETAT.echu, 'échu');
});
await essai('stockage abîmé, plein ou absent : registre vide, message clair', () => {
  const st = faux(); st.setItem(R.CLE_REGISTRE, '{pas du json');
  assert.deepEqual(R.lireRegistre(st), []);
  st.setItem(R.CLE_REGISTRE, JSON.stringify([{ numero: 'x', fin: 3, __proto__: { a: 1 } }, null, 'texte']));
  assert.deepEqual(R.lireRegistre(st).map(e => [e.numero, e.fin]), [['x', '']]);
  const plein = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
  assert.throws(() => R.enregistrer(plein, { numero: 'y' }), /plein ou indisponible/);
  assert.equal(R.stockageNavigateur().memoire, true, 'sans localStorage (Node) : mémoire');
});
await essai('CSV (format du tableau de suivi) : séparateur « ; », guillemets doublés, BOM, dates jj/mm/aaaa, état', () => {
  const csv = SU.registreCSV([{ numero: 'n"1', objet: 'a;b', lieu: 'x', debut: '2026-01-01', fin: '2027-01-10' }], AUJ);
  assert.ok(csv.startsWith('\uFEFF"N° d’ordre";"Axe";"N° AOT";"Objet"'));
  assert.match(csv, /"";"";"n""1";"a;b";"";"";"01\/01\/2026";"10\/01\/2027";/);
  assert.match(csv, /"x";"échéance dans moins de 60 jours"\r\n$/);
});

console.log('6. Cadastre et points d’entrée');
await essai('référence cadastrale normalisée (section sur 2, numéro sur 4) et URL d’API Carto', () => {
  assert.deepEqual(C.normaliserReference({ insee: '84089', section: 'a', numero: '100' }), { insee: '84089', section: '0A', numero: '0100', erreurs: [] });
  assert.equal(C.normaliserReference({ insee: '2A004', section: 'AB', numero: '1' }).insee, '2A004');
  assert.equal(C.normaliserReference({ insee: '840', section: 'ABC', numero: '0' }).erreurs.length, 3);
  assert.equal(C.urlParcelle({ insee: '84089', section: 'AB', numero: '0100' }), 'https://apicarto.ign.fr/api/cadastre/parcelle?code_insee=84089&section=AB&numero=0100');
  assert.ok(C.urlGeocodage('place de la Mairie').startsWith('https://data.geopf.fr/geocodage/search?'));
  for (const u of [C.urlParcelle({ insee: '84089', section: 'AB', numero: '0100' }), C.urlParcelleAuPoint(5.5, 43.7), C.urlGeocodage('x y z')]) assert.ok(C.HOTES.includes(new URL(u).hostname), u);
});
const REPONSE = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[[[5.0, 43.0], [5.002, 43.0], [5.002, 43.002], [5.0, 43.0]]]] },
  properties: { numero: '0100', section: 'AB', nom_com: 'Démonstration', idu: '84089000AB0100', contenance: 2064, code_insee: '84089' } }] };
const reponse = (status, corps) => ({ ok: status >= 200 && status < 300, status, json: async () => corps });
await essai('lecture d’une parcelle (fetch simulé) : surface et commune ; aucune parcelle → null', async () => {
  const appels = [];
  const p = await C.chercherParcelle({ insee: '84089', section: 'AB', numero: '100' }, { fetch: async u => { appels.push(u); return reponse(200, REPONSE); } });
  assert.deepEqual({ ...p, centre: null }, { idu: '84089000AB0100', insee: '84089', commune: 'Démonstration', section: 'AB', numero: '0100', surface_m2: 2064, centre: null });
  assert.equal(appels.length, 1); assert.match(appels[0], /numero=0100/);
  assert.equal(await C.chercherParcelle({ insee: '84089', section: 'AB', numero: '9999' }, { fetch: async () => reponse(200, { features: [] }) }), null);
  await assert.rejects(C.chercherParcelle({ insee: 'x' }, { fetch: async () => reponse(200, REPONSE) }), /Référence cadastrale à compléter/);
});
await essai('échecs passagers réessayés (503 puis 200) ; erreur 400 non réessayée, message qui nomme le service', async () => {
  let n = 0;
  const p = await C.chercherParcelle({ insee: '84089', section: 'AB', numero: '100' }, { attentesMs: [1, 1], fetch: async () => (++n < 2 ? reponse(503, {}) : reponse(200, REPONSE)) });
  assert.equal(n, 2); assert.equal(p.surface_m2, 2064);
  let m = 0;
  await assert.rejects(C.chercherParcelle({ insee: '84089', section: 'AB', numero: '100' }, { attentesMs: [1, 1], fetch: async () => { m++; return reponse(400, {}); } }), /API Carto de l’IGN \(cadastre\) indisponible \(HTTP 400\)/);
  assert.equal(m, 1);
  await assert.rejects(C.geocoder('place de la Mairie', { attentesMs: [1], fetch: async () => { throw new TypeError('réseau'); } }), /Géoplateforme de l’IGN \(géocodage\)/);
});
await essai('géocodage (fetch simulé) et parcelle sous un point', async () => {
  const l = await C.geocoder('place de la Mairie', { fetch: async () => reponse(200, { features: [{ geometry: { coordinates: [5.5, 43.69] }, properties: { label: 'Place de la Mairie Démonstration', citycode: '84089', city: 'Démonstration' } }, { geometry: { coordinates: [200, 100] }, properties: { label: 'hors' } }] }) });
  assert.deepEqual(l, [{ libelle: 'Place de la Mairie Démonstration', lon: 5.5, lat: 43.69, insee: '84089', commune: 'Démonstration' }]);
  assert.deepEqual(await C.geocoder('ab'), []);
  assert.equal((await C.parcelleAuPoint(5.5, 43.69, { fetch: async () => reponse(200, REPONSE) })).idu, '84089000AB0100');
  await assert.rejects(C.parcelleAuPoint(43.69, 200), /hors de France/);
});
await essai('lot 2 : paramètres d’adresse et preremplir({ insee, section, numero, domanialite, gestionnaire })', () => {
  assert.deepEqual(E.parametresDeLAdresse('?insee=84089&section=AB&numero=100&x=1', '#domanialite=public&gestionnaire=etat'),
    { insee: '84089', section: 'AB', numero: '100', domanialite: 'public', gestionnaire: 'etat' });
  let r = E.preremplir(M.nouvelleSaisie(), { insee: '84089', section: 'AB', numero: '100', domanialite: 'prive', gestionnaire: 'commune' });
  assert.equal(r.saisie.cadastre, 'oui'); assert.equal(r.saisie.parcelle.numero, '0100'); assert.equal(r.saisie.domanialite, 'prive'); assert.equal(r.saisie.domanialiteCorrigee, false);
  assert.equal(r.lireParcelle, true); assert.deepEqual(r.ignores, []);
  r = E.preremplir(M.nouvelleSaisie(), { insee: '84089', section: 'AB', numero: '100', domanialite: 'public', gestionnaire: 'etat' });
  assert.equal(r.saisie.domanialite, 'public'); assert.equal(r.saisie.domanialiteCorrigee, true); assert.equal(r.saisie.autorite, 'etat'); assert.equal(r.saisie.signataire, 'prefet');
  const s2 = r.saisie; s2.affectationVerifiee = true;
  assert.deepEqual(niveau(s2, 'domanialite-corrigee'), ['à vérifier']);
  r = E.preremplir(M.nouvelleSaisie(), { lat: '43.69', lon: '5.5', lieu: 'place de la Mairie', gestionnaire: 'commune' });
  assert.equal(r.saisie.cadastre, 'non'); assert.equal(r.saisie.domanialite, 'public'); assert.equal(r.saisie.lieu.libelle, 'place de la Mairie'); assert.equal(r.lireParcelle, false);
  r = E.preremplir(M.nouvelleSaisie(), { insee: 'zz', gestionnaire: 'roi', domanialite: 'mixte', lat: '999', lon: '0' });
  assert.deepEqual(r.ignores.sort(), ['domanialite', 'gestionnaire', 'insee/section/numero', 'lat/lon']);
  assert.match(lire(MOD, 'js', 'app.mjs'), /export async function initialiser\(params = \{\}/);
});
await essai('réouverture : l’acte gardé est annoncé, daté et résumé, jamais remis dans un nouvel acte sans « Reprendre »', () => {
  const m = new Map(), st = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, s = M.nouvelleSaisie();
  s.numero = 'AOT-2026-001'; assert.equal(E.acteEntame(s), false);
  for (const x of [{ nomAutorite: 'Pertuis' }, { objet: 'x' }, { parcelle: { ...s.parcelle, numero: '100' } }, { numero: '2026-14' }]) assert.equal(E.acteEntame({ ...s, ...x }), true, JSON.stringify(x));
  M.appliquerCategorie(s, 'chantier_emprise'); Object.assign(s, { debut: '2027-01-04', fin: '2027-01-15' }); s.lieu.libelle = 'rue Colbert';
  assert.match(E.resumeActe(s), /rue Colbert ; du 04\/01\/2027 au 15\/01\/2027$/);
  R.ecrireBrouillon(st, s); assert.equal(R.dateDuBrouillon(st), new Date().toLocaleDateString('fr-FR')); assert.deepEqual(M.normaliserSaisie(R.lireBrouillon(st)), JSON.parse(JSON.stringify(s)));
  m.set(R.CLE_BROUILLON, m.get(R.CLE_BROUILLON).replace(/"garde_le":"[^"]*"/, '"garde_le":"2026-12-20T09:00:00.000Z"')); R.ecrireBrouillon(st, s); assert.equal(R.dateDuBrouillon(st), '20/12/2026');
  const app = lire(MOD, 'js', 'app.mjs');
  assert.match(app, /if \(prerempli \? acteCommence\(S\) : acteEntame\(S\)\) \{ ACTE_GARDE = S; S = M\.nouvelleSaisie\(\); \}/); assert.match(app, /if \(!ACTE_GARDE\) R\.ecrireBrouillon\(stockage, S\);/);
  assert.equal(app.match(/R\.ecrireBrouillon\(/g).length, 1); for (const b of ['Reprendre', 'Nouvel acte']) assert.ok(app.includes(`bouton('${b}'`), b);
});
await essai('lien d’un arrêté de voirie : commune, catégorie, objet, dates ; valeurs invalides ignorées ; acte commencé reconnu', () => {
  const vide = M.nouvelleSaisie(); assert.equal(E.acteCommence(vide), false);
  assert.equal(E.acteCommence(E.preremplir(M.nouvelleSaisie(), { lieu: 'place de la Mairie', gestionnaire: 'commune' }).saisie), false);
  const { saisie, ignores } = E.preremplir(vide, { origine: 'arrete', cadastre: 'non', domanialite: 'public', gestionnaire: 'departement', commune: 'Pertuis', insee_lieu: '84089', categorie: 'chantier_emprise', objet: 'des travaux de réseaux', debut: '2027-01-04', fin: '2027-01-15', lieu: 'rue Colbert' });
  assert.deepEqual(ignores, []); assert.equal(saisie.categorie, 'chantier_emprise'); assert.equal(saisie.forme, 'arrete'); assert.equal(saisie.economique, 'non'); assert.equal(E.acteCommence(saisie), true);
  assert.deepEqual([saisie.lieu.commune, saisie.lieu.insee, saisie.debut, saisie.fin], ['Pertuis', '84089', '2027-01-04', '2027-01-15']);
  const r = E.preremplir(M.nouvelleSaisie(), { gestionnaire: 'departement', categorie: 'terrasse_ouverte', debut: '2027-02-30x', fin: 'demain', insee_lieu: '<b>', commune: ' ' });
  assert.deepEqual(r.ignores.sort(), ['categorie', 'commune', 'debut', 'fin', 'insee_lieu']); assert.equal(r.saisie.categorie, '');
  assert.deepEqual(E.preremplir(M.nouvelleSaisie(), { debut: '2027-01-15', fin: '2027-01-04', categorie: 'constructor' }).ignores.sort(), ['categorie', 'fin']);
});

console.log('7. Page et fichiers');
const fichiersModule = () => readdirSync(MOD, { recursive: true }).filter(f => /\.(m?js|html|css)$/.test(f)).map(f => [f, lire(MOD, f)]);
await essai('hôtes externes : apicarto.ign.fr et data.geopf.fr seulement (aucun appel ailleurs)', () => {
  const permis = new Set(['apicarto.ign.fr', 'data.geopf.fr', 'www.telerecours.fr', 'schemas.openxmlformats.org', 'purl.org', 'www.w3.org']);
  for (const [f, x] of fichiersModule()) {
    for (const m of x.matchAll(/https?:\/\/([\w.-]+)/g)) assert.ok(permis.has(m[1]), `${f} : ${m[1]}`);
    assert.ok(!/api-adresse\.data\.gouv|legifrance|static\.data\.gouv|openstreetmap|osm\.org|google/i.test(x), f);
    if (f !== path.join('js', 'cadastre.mjs')) assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(x), `${f} : appel réseau hors de cadastre.mjs`);
  }
  assert.ok(!/telerecours/.test(lire(MOD, 'js', 'cadastre.mjs')));
});
await essai('vocabulaire : ni « illégal », ni « caduc », ni « obsolète », ni « particulier » ; pas de civilité ni de n° de maison', () => {
  for (const [f, x] of fichiersModule()) {
    assert.ok(!/ill[ée]gal|caduc|obsol[èe]te|particulier/i.test(x), f);
    assert.ok(!/\b(M\.|Mme|Mlle|Monsieur|Madame)\s+[A-Z]/.test(x), `${f} : civilité`);
    assert.ok(!/\b\d{1,4}(?: bis| ter)?,? (?:rue|avenue|boulevard|chemin|impasse|place)\b/i.test(x), `${f} : n° de maison`);
  }
});
await essai('page : bandeau « maquette », étiquettes liées aux champs, socle mobile et barre d’onglets', () => {
  const h = lire(MOD, 'index.html');
  assert.match(h, /<details class="ch-avertit"><summary class="ch-cadre"><b>Maquette<span class="long"> de démonstration<\/span> — aucune valeur juridique\.<\/b>/);
  for (const m of h.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[2])?.[1];
    if (/type="(radio|checkbox)"/.test(m[2]) || /aria-label=/.test(m[2])) continue;
    assert.ok(id && h.includes(`for="${id}"`), `champ sans étiquette : ${m[0]}`);
  }
  const ids = [...h.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'identifiants uniques');
  const app = lire(MOD, 'js', 'app.mjs');
  for (const m of app.matchAll(/\$\('#([\w-]+)/g)) assert.ok(ids.includes(m[1]), `#${m[1]} absent de la page`);
  assert.match(h, /<nav data-ib-navigation data-racine="\.\.\/\.\.\/" data-actif="plus" data-item="aot"/);
  assert.ok(h.indexOf('<script src="../../commun/mobile.js" defer>') < h.indexOf('<script type="module" src="js/mobile.mjs">'));
  assert.match(lire(SITE, 'commun', 'charte.js'), /id: 'aot', nom: 'Rédiger une AOT', maquette: true[^\n]*href: 'modules\/aot\/'/);
  assert.match(lire(SITE, 'index.html'), /<a href="modules\/aot\/"/);
  for (const f of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']) assert.ok(h.includes(`../../${f}`), f);
});
await essai('aperçu : seul innerHTML de la page, alimenté par rendreActe (texte échappé)', () => {
  const app = lire(MOD, 'js', 'app.mjs');
  const l = [...app.matchAll(/innerHTML = ([^;]+);/g)].map(m => m[1].trim());
  assert.ok(l.every(x => x === "rendreActe(contenuActe(S))" || x === "''"), l.join(' | '));
  assert.ok(!/innerHTML|localStorage|fetch\s*\(/.test(lire(MOD, 'js', 'mobile.mjs')));
});

console.log('8. AOT de district (gabarit État durable, renouvellement, modificatif, suivi)');
// Saisie complète d'une occupation durable d'une route nationale (données inventées).
function durable(variante = 'long21') {
  const s = saisie('rn_durable', 'etat');
  s.numero = 'AOT-2026-050'; s.axe = 'A00'; s.lieu.libelle = 'accotement du PR 1+000 au PR 1+200'; s.lieu.commune = 'Démonstration';
  s.service = 'district de démonstration';
  s.objet = 'pose et exploitation d’une canalisation';
  s.signataire = 'autre'; s.fonctionLibre = 'Le chef du district de démonstration'; s.modeDelegation = 'subdelegation';
  s.delegation = 'l’arrêté du 1er janvier 2026 portant délégation de signature au directeur'; s.subdelegation = 'l’arrêté du 2 janvier 2026 portant subdélégation de signature';
  s.visasLibres = M.visasDIR().map(v => ({ ...v, texte: v.texte.replace(/…/g, '1er janvier 2026').replace(/préfet de 1er janvier 2026/, 'préfet de Démonstration') }));
  s.variante = variante; s.debut = '2027-01-01'; s.fin = '2031-12-31';
  s.beneficiaire = { type: 'personne_morale', denomination: '[opérateur]', siret: '000000018', representant: 'directeur régional', representantNom: '' };
  s.redevance = { ...s.redevance, regime: 'drfip', modalite: 'fixe', montant: '100 € par an', deliberation: 'du 1er décembre 2026', indice: 'TP02', indiceDate: '2026-09-01' };
  s.prescriptions = 'La canalisation est posée à 1 m de profondeur au moins\nUn plan de récolement est remis';
  return s;
}
const tx = s => A.texteActe(A.contenuActe(s));
const titres = s => A.contenuActe(s).articles.map(a => a.titre.replace(/^Article (1er|\d+) – /, ''));
await essai('gabarit durable, modèle à 21 articles : titre, 21 articles, clauses du modèle, ni clause de chantier, ni « Sur proposition », aucun bloquant', () => {
  const s = durable();
  assert.deepEqual(codesB(s), []);
  const k = A.contenuActe(s); const t = tx(s);
  assert.equal(k.titre, 'ARRÊTÉ DE VOIRIE PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC ROUTIER NATIONAL');
  assert.deepEqual(titres(s), ['Objet de l’autorisation', 'Durée', 'Mise à disposition des lieux', 'Activité de l’occupant', 'Caractère personnel de l’autorisation', 'Prescriptions techniques',
    'Travaux d’aménagement et entretien', 'Libre accès', 'Redevance', 'Responsabilité et droits des tiers', 'Assurances', 'Dispositions diverses', 'Données personnelles',
    'Retrait et résiliation', 'Remise en état', 'Sort des installations', 'Nullité', 'Tolérances', 'Droits réels', 'Attribution de juridiction et voies de recours', 'Ampliation']);
  assert.equal(k.proposition, ''); assert.ok(!/Sur proposition|Exécution|Infractions|Contrôle et affichage/.test(t));
  assert.ok(!/installation, repli et nettoyage|sans délai|arrêté de police de la circulation est à prendre|propriété commerciale|cession du fonds/.test(t), 'pas de clause de chantier ni de propriété commerciale');
  assert.ok(!k.notes.some(n => /circulation/.test(n)));
  assert.deepEqual(k.considerants, ['Considérant que l’occupation sollicitée n’est pas susceptible d’entraver le service public de la circulation ;']);
  assert.match(t, /libre accès|accès à tout moment, de jour comme de nuit/); assert.match(t, /élection de domicile/); assert.match(t, /règlement \(UE\) 2016\/679/);
  assert.match(t, /Ce retrait ne donne lieu à aucune indemnité\./); assert.ok(!/indemnisation|indemnité d’éviction/.test(t), 'retrait d’intérêt général sans indemnité (modèle SPEP)');
  assert.match(t, /quinze jours après une mise en demeure/);
  assert.match(t, /à titre précaire et révocable à compter du 1er janvier 2027 jusqu’au 31 décembre 2031 inclus, soit une durée de cinq \(5\) ans\./);
  assert.match(t, /renouvelable sur demande écrite du bénéficiaire, présentée au moins trois mois avant son échéance ; elle n’est pas renouvelable tacitement/);
  assert.match(t, /3° Le bénéficiaire peut renoncer à l’autorisation avant son terme, .* préavis de six mois\. Les redevances payées d’avance restent acquises à l’État\./);
  assert.match(t, /Article 21 – Ampliation\nLe présent arrêté est notifié au bénéficiaire\. Ampliation en est adressée à :\n– le bénéficiaire ;\n/);
  assert.match(t, /\nPour le Préfet et par subdélégation,\nle chef du district de démonstration\n/);
  assert.match(t, /autoroute A00, accotement du PR 1\+000 au PR 1\+200, commune de Démonstration/);
});
await essai('gabarit durable, modèle SPEP à 14 articles : liste exacte, abandon des installations, élection de domicile', () => {
  const s = durable('spep');
  assert.deepEqual(codesB(s), []);
  assert.deepEqual(titres(s), ['Objet de l’autorisation', 'Durée', 'Activité de l’occupant', 'Caractère personnel de l’autorisation', 'Prescriptions techniques',
    'Travaux, entretien, réparation et suspension', 'Redevance', 'Responsabilités et assurances', 'Retrait et résiliation', 'Remise en état',
    'Droits réels et droits des tiers', 'Attribution de juridiction et voies de recours', 'Élection de domicile', 'Ampliation']);
  const t = tx(s);
  assert.match(t, /abandon de tout ou partie des installations/); assert.match(t, /un mois après une mise en demeure/); assert.match(t, /préavis de deux mois/);
  assert.ok(!/Données personnelles|Tolérances|Nullité/.test(t));
});
await essai('visas : types d’une DIR (modifiables), libres ajoutés, retirés, décochés et ordonnés ; délégation, subdélégation, demande, avis', () => {
  const s = durable();
  const v = A.visas(s).map(x => x.texte);
  assert.equal(v[0], 'Vu le code civil ;');
  assert.ok(v.includes('Vu l’arrêté préfectoral type du 15 janvier 1980 réglementant l’occupation du domaine public routier national ;'));
  const iDel = v.findIndex(x => /portant délégation de signature/.test(x)), iSub = v.findIndex(x => /subdélégation/.test(x));
  const iDem = v.findIndex(x => /^Vu la demande/.test(x)), iAvis = v.findIndex(x => /^Vu l’avis de la direction régionale des finances publiques du 1er décembre 2026 ;$/.test(x));
  assert.ok(iDel > 10 && iSub === iDel + 1 && iDem > iSub && iAvis > iDem, v.join('\n'));
  assert.ok(!v.some(x => /plan des lieux|L\. 2122-1-1|L\. 2122-1-2|L\. 2122-1-3/.test(x)), 'ni plan ni concurrence');
  // ajout, ordre, décochage, retrait
  s.visasLibres = [{ texte: 'arrêté du 3 mars 2026 portant organisation du service', actif: true }, { texte: 'Vu le code civil ;', actif: false }, { texte: 'Vu le code de la route', actif: true }];
  let w = A.visas(s).map(x => x.texte);
  assert.deepEqual(w.slice(0, 2), ['Vu arrêté du 3 mars 2026 portant organisation du service ;', 'Vu le code de la route ;']);
  [s.visasLibres[0], s.visasLibres[2]] = [s.visasLibres[2], s.visasLibres[0]];
  w = A.visas(s).map(x => x.texte);
  assert.equal(w[0], 'Vu le code de la route ;');
  s.visasLibres.push({ texte: 'Vu le décret du … portant nomination ;', actif: true });
  assert.deepEqual(niveau(s, 'visa-incomplet'), ['à vérifier']);
  assert.deepEqual(niveau(durable(), 'visas-dir'), ['à vérifier']);
  // visas libres aussi pour un arrêté de la commune, après les codes
  const c = saisie(); c.visasLibres = [{ texte: 'Vu le règlement de voirie communal ;', actif: true }];
  const vc = A.visas(c).map(x => x.texte);
  assert.ok(vc.indexOf('Vu le règlement de voirie communal ;') > 0 && vc.indexOf('Vu le règlement de voirie communal ;') < vc.findIndex(x => /^Vu la demande/.test(x)));
});
await essai('signataire : fonction libre, délégation ou subdélégation au choix ; fonction vide bloquante ; délégation longue écrite en entier', () => {
  const s = durable(); s.modeDelegation = 'delegation';
  assert.match(A.contenuActe(s).signatures[0].fonction, /^Pour le Préfet et par délégation,\nle chef du district de démonstration$/);
  s.fonctionLibre = ''; assert.ok(codesB(s).includes('fonction'));
  const c = durable(); c.signataire = 'chef'; c.fonctionLibre = ''; c.modeDelegation = '';
  assert.equal(A.contenuActe(c).signatures[0].fonction, 'Pour le Préfet et par subdélégation,\nle chef de service');
  const l = durable(); l.delegation = `l’arrêté du 1er janvier 2026 portant délégation de signature ${'et subdélégation aux agents du service '.repeat(8)}`.trim();
  assert.ok(l.delegation.length > 300);
  assert.ok(A.visas(l).some(v => v.texte === `Vu ${l.delegation} ;`), 'délégation entière');
  const h = lire(MOD, 'index.html');
  assert.match(h, /<textarea id="delegation"[^>]*>/); assert.ok(!/id="delegation"[^>]*maxlength/.test(h), 'pas de limite cachée');
  assert.match(lire(MOD, 'js', 'app.mjs'), /Limite de \$\{x\.maxLength\} caractères atteinte/);
});
await essai('U1 et clôture : « Sur proposition du directeur de la direction … » (jamais « du directeur Direction ») ; ampliation ou exécution ; « DÉCIDE »', () => {
  const s = saisie('dpm', 'etat'); s.service = 'Direction départementale des territoires et de la mer';
  const k = A.contenuActe(s); const t = A.texteActe(k);
  assert.equal(k.proposition, 'Sur proposition du directeur de la direction départementale des territoires et de la mer,');
  assert.match(t, /et le directeur de la direction départementale des territoires et de la mer sont chargés/);
  assert.ok(!/directeur Direction|du directeur direction/.test(t));
  assert.equal(A.responsableDe('district de démonstration'), 'le chef du district de démonstration');
  assert.equal(A.responsableDe('unité d’exploitation'), 'le chef de l’unité d’exploitation');
  assert.equal(A.responsableDe('la cheffe du service'), 'la cheffe du service');
  assert.equal(A.responsableDe('DDTM'), 'le responsable du service gestionnaire (DDTM)');
  assert.equal(A.deLe('le chef du district'), 'du chef du district'); assert.equal(A.deLe('la cheffe'), 'de la cheffe');
  s.cloture = 'ampliation'; s.ampliation = '– le bénéficiaire\n\nle maire ;\n';
  const k2 = A.contenuActe(s);
  assert.equal(k2.proposition, '');
  assert.equal(k2.articles.at(-1).texte, 'Le présent arrêté est notifié au bénéficiaire. Ampliation en est adressée à :\n– le bénéficiaire ;\n– le maire.');
  const d = durable(); d.motDecision = 'DÉCIDE'; assert.equal(A.contenuActe(d).decision, 'DÉCIDE');
  const c = saisie(); c.cloture = 'ampliation'; c.ampliation = M.AMPLIATION_COMMUNE; assert.match(tx(c), /Article 16 – Ampliation/);
});
await essai('redevance de l’État détaillée : avis (pas « décision »), révision, paiement, intérêts L. 2125-5 ; part variable ; montant ultérieur ; montant exigé (bloquant)', () => {
  const s = durable(); const t = tx(s);
  assert.match(t, /Vu l’avis de la direction régionale des finances publiques du 1er décembre 2026 ;/); assert.ok(!/décision de la direction régionale/.test(t), 'U2');
  assert.match(t, /redevance domaniale annuelle au profit de l’État, fixée par l’avis des finances publiques visé ci-dessus, d’un montant de 100 € par an\./);
  assert.match(t, /révisée chaque année, au 1er janvier, en fonction de la variation de l’indice TP02, l’indice de référence étant celui du 1er septembre 2026\./);
  assert.match(t, /payable d’avance, chaque année, auprès du comptable public/); assert.match(t, /intérêts moratoires au taux légal \(article L\. 2125-5/);
  const p = durable(); p.redevance.deliberation = 'l’avis de la DGFiP du 1er décembre 2026';
  assert.ok(A.visas(p).some(v => v.texte === 'Vu l’avis de la DGFiP du 1er décembre 2026 ;'), 'phrase entière gardée, sans doublon');
  const v = durable(); v.redevance.modalite = 'fixe_variable'; v.redevance.partVariable = '1 % du chiffre d’affaires';
  assert.match(tx(v), /part fixe de 100 € par an et une part variable de 1 % du chiffre d’affaires\. Le bénéficiaire déclare chaque année/);
  v.redevance.partVariable = ''; assert.ok(codesB(v).includes('montant-etat'));
  const m = durable(); m.redevance.montant = '';
  assert.ok(codesB(m).includes('montant-etat'), 'renvoi à la DRFIP sans montant : bloquant (le LISEZ-MOI le promet)');
  m.redevance.modalite = 'ulterieur'; assert.deepEqual(codesB(m), []);
  assert.match(tx(m), /Son montant est communiqué ultérieurement au bénéficiaire ; elle est due à compter du 1er janvier 2027\./);
  const sansAvis = durable(); sansAvis.redevance.deliberation = '';
  assert.ok(!A.visas(sansAvis).some(x => /finances publiques/.test(x.texte)), 'pas de visa d’avis sans avis');
  assert.match(tx(sansAvis), /fixée par la direction régionale des finances publiques, d’un montant/);
  assert.deepEqual(niveau(sansAvis, 'drfip'), ['à vérifier']);
  const f = durable(); f.redevance.regime = 'forfait_electrique';
  assert.deepEqual(codesB(f), []); assert.match(tx(f), /décret n° 56-151 du 27 janvier 1956/); assert.deepEqual(niveau(f, 'forfait'), ['à vérifier']);
});
await essai('gratuité de l’État : « sur avis » sans avis bloquée et jamais « avis visé » écrit ; motifs des pistes d’intérêt public et des collectivités', () => {
  const s = durable(); s.redevance = { ...s.redevance, regime: 'gratuite', motifGratuite: 'avis_ddfip', deliberation: '' };
  assert.ok(codesB(s).includes('gratuite'));
  assert.ok(!/avis/.test(A.contenuActe(s).articles.find(a => /Redevance/.test(a.titre)).texte), 'U3 : aucun avis cité sans avis');
  s.redevance.deliberation = 'du 20 juillet 2026';
  assert.deepEqual(codesB(s), []);
  const r = A.contenuActe(s).articles.find(a => /Redevance/.test(a.titre)).texte;
  assert.equal(r, 'L’occupation est accordée à titre gratuit, conformément à l’avis des finances publiques visé ci-dessus.');
  const p = durable(); p.redevance = { ...p.redevance, regime: 'gratuite', motifGratuite: 'pistes_interet_public', deliberation: '' };
  assert.deepEqual(codesB(p), []); assert.match(tx(p), /circulaire n° 30 du 28 mars 1956/); assert.ok(!/avis des finances/.test(tx(p)));
  const c = durable(); c.redevance = { ...c.redevance, regime: 'gratuite', motifGratuite: 'collectivite_interet_general', deliberation: '' };
  assert.deepEqual(codesB(c), []); assert.match(tx(c), /par une collectivité territoriale dans un but d’intérêt général/);
});
await essai('prescriptions techniques libres : article dédié sur plusieurs paragraphes, clauses types ; aussi pour un arrêté ordinaire', () => {
  const s = durable('spep'); s.prescriptions = `ligne une\n\n${M.CLAUSES_PRESCRIPTIONS.eclairage}\nligne trois.`;
  const a = A.contenuActe(s).articles.find(x => /Prescriptions techniques/.test(x.titre)).texte.split('\n');
  assert.deepEqual(a.slice(1), ['ligne une.', 'L’éclairage de l’installation n’éblouit pas les usagers de la route.', 'ligne trois.']);
  const vide = durable(); vide.prescriptions = '';
  assert.deepEqual(niveau(vide, 'prescriptions'), ['information']);
  const c = saisie(); c.prescriptions = 'Le plancher est démonté chaque hiver';
  assert.ok(A.contenuActe(c).articles.some(x => /Prescriptions techniques/.test(x.titre) && /démonté chaque hiver\./.test(x.texte)));
  assert.equal(Object.keys(M.CLAUSES_PRESCRIPTIONS).length, Object.keys(M.LIBELLES_CLAUSES).length);
});
await essai('durée : cinq ans renouvelable, délais modifiables (demande, préavis de renonciation, préavis de retrait) ; plus de cinq ans', () => {
  const s = durable(); s.delaiDemandeMois = '4'; s.preavisMois = '3'; s.preavisRetraitMois = '12';
  const t = tx(s);
  assert.match(t, /au moins quatre mois avant son échéance/); assert.match(t, /préavis de douze mois, sauf urgence/); assert.match(t, /préavis de trois mois\. Les redevances/);
  const u = durable(); u.debut = '2025-07-07'; u.fin = '2030-12-31'; u.dateActe = '2025-07-01';
  assert.deepEqual(niveau(u, 'duree-longue'), [], 'cinq ans et demi (fin d’année) : usage du district');
  const d = durable(); d.debut = '2027-01-01'; d.fin = '2036-12-31';
  assert.deepEqual(niveau(d, 'duree-longue'), ['à vérifier']);
  d.justificationDuree = 'L’amortissement des ouvrages du réseau.';
  assert.deepEqual(niveau(d, 'duree-longue'), ['information']);
  assert.match(tx(d), /soit une durée de dix \(10\) ans\. Cette durée est justifiée par l’amortissement des ouvrages du réseau\./);
  const c = saisie(); c.fin = '2033-12-31'; assert.deepEqual(niveau(c, 'duree-longue'), ['à vérifier'], 'commune : inchangé');
  assert.equal(M.decaler('2027-08-31', { mois: 6 }), '2028-02-29'); assert.equal(M.anneesPleines('2027-01-01', '2031-12-31'), 5);
});
await essai('mise en concurrence : retirée par défaut pour le district ; la case la remet (publicité ou dispense et motif) ; communes inchangées', () => {
  const s = durable(); s.economique = 'oui';
  assert.equal(s.mentionConcurrence, false);
  assert.deepEqual(codesB(s), []);
  const t = tx(s);
  assert.ok(!/L\. 2122-1-1|L\. 2122-1-2|L\. 2122-1-3|exploitation économique|avis de publicité/.test(t), 'ni visa ni considérant de concurrence');
  assert.deepEqual(niveau(s, 'concurrence-retiree'), ['information']);
  assert.deepEqual(niveau(s, 'economique-categorie'), [], 'pas d’avertissement « d’ordinaire pas économique »');
  s.mentionConcurrence = true; s.procedure = '';
  assert.ok(codesB(s).includes('concurrence'));
  s.procedure = 'derogation'; s.motifDerogation = 'prolongation'; s.motivation = 'L’acte prolonge un titre existant sans changement.';
  assert.deepEqual(codesB(s), []);
  assert.ok(A.visas(s).some(v => /L\. 2122-1-2, 4°/.test(v.texte)));
  assert.ok(A.contenuActe(s).considerants.some(c => /^Considérant que l’acte prolonge un titre existant sans changement ; que ces circonstances/.test(c)), 'motivation insérée sans majuscule ni point');
  s.procedure = 'publicite_simple'; s.publicite = ''; assert.ok(codesB(s).includes('concurrence'));
  s.publicite = 'le 2 novembre 2026 sur le site de la préfecture'; assert.deepEqual(codesB(s), []);
  assert.ok(A.visas(s).some(v => /Vu l’avis de publicité publié le 2 novembre 2026/.test(v.texte)));
  const n = durable(); n.mentionConcurrence = true; n.economique = '';
  assert.ok(codesB(n).includes('economique'));
  const c = saisie('foodtruck'); c.publicite = ''; c.mentionConcurrence = false;
  assert.ok(codesB(c).includes('concurrence'), 'commune : la mention reste exigée, la case ne vaut que pour le district');
  const rn = saisie('route_nationale', 'etat'); rn.economique = 'oui'; rn.procedure = 'publicite_simple'; rn.publicite = 'le 2 novembre 2026';
  assert.deepEqual(niveau(rn, 'economique-categorie'), ['à vérifier'], 'chantier sur route nationale : avertissement gardé');
  assert.deepEqual(niveau(rn, 'route-nationale'), ['information']);
});
await essai('U4, U5 : ni « [représentant] » ni « le [date] » dans l’acte ; demande non visée sur demande ; nom et téléphone du responsable permis', () => {
  const s = durable(); s.demandeDate = '';
  const t = tx(s);
  assert.ok(!/\[représentant\]|\[date\] par|le \[date\]/.test(t.replace(/Fait à .*/, '')), 'aucun repère resté');
  assert.match(t, /\[opérateur\], SIREN 000000018, représenté\(e\) par son directeur régional, ci-après/);
  assert.ok(A.visas(s).some(v => v.texte === 'Vu la demande présentée par [opérateur] ;'));
  s.viserDemande = false; assert.ok(!A.visas(s).some(v => /demande/.test(v.texte)));
  s.beneficiaire.representant = 'sa présidente'; assert.match(A.beneficiaireTexte(s), /représenté\(e\) par sa présidente$/);
  s.beneficiaire.representantNom = 'Camille Exemple'; s.beneficiaire.representant = 'présidente';
  assert.match(A.beneficiaireTexte(s), /représenté\(e\) par Camille Exemple, présidente$/);
  s.responsable = { nom: 'Mme Exemple', tel: '00 00 00 00 00' }; s.interlocuteur = { nom: 'le chef de l’unité', tel: '00 00 00 00 01' };
  const t2 = tx(s);
  assert.match(t2, /responsable de l’occupation Mme Exemple, joignable au 00 00 00 00 00/); assert.match(t2, /interlocuteur au service gestionnaire est le chef de l’unité, joignable au 00 00 00 00 01/);
  assert.deepEqual(niveau(s, 'personne'), [], 'champs prévus pour un nom : pas d’alerte');
  const c = saisie(); c.demandeDate = ''; assert.ok(A.visas(c).some(v => v.texte === 'Vu la demande présentée par [bénéficiaire] ;'));
});
await essai('U10 : SIRET et SIREN, format et clé de Luhn, message clair ; « SIREN » imprimé pour 9 chiffres', () => {
  assert.equal(M.verifierSiret('000 000 018').type, 'SIREN'); assert.equal(M.verifierSiret('00000000000000').type, 'SIRET');
  assert.equal(M.verifierSiret('').valide, true);
  const s = durable();
  for (const [v, motif] of [['12345', /5 chiffres saisis ; un SIRET en compte 14, un SIREN 9/], ['00000001A', /chiffres seulement/], ['000000019', /SIREN 000000019 : la clé de contrôle \(Luhn\)/], ['00000000000019', /SIRET .* clé de contrôle/]]) {
    s.beneficiaire.siret = v;
    const p = K.controler(s, { aujourdhui: AUJ }).find(x => x.code === 'siret-format');
    assert.ok(p && p.niveau === 'bloquant', v); assert.match(p.message, motif);
  }
  const c = saisie(); assert.match(tx(c), /SIRET 00000000000000/);
});
await essai('avertissements à tort corrigés : « bénéficiaire » seul n’est pas un nom ; « fin passée » et « début passé » libellés d’après la date de signature', () => {
  const s = durable(); s.mentionConcurrence = true; s.economique = 'oui'; s.procedure = 'derogation'; s.motifDerogation = 'seul_occupant_possible';
  s.motivation = 'le bénéficiaire, opérateur de communications électroniques, est seul en droit d’occuper la dépendance pour cet usage';
  assert.deepEqual(niveau(s, 'personne'), []);
  s.motivation = 'la société Exemple est seule en droit'; assert.deepEqual(niveau(s, 'personne'), ['à vérifier']);
  assert.equal(K.contientNom('le pétitionnaire et le bénéficiaire'), false); assert.equal(K.contientNom('M. Exemple'), true);
  const f = durable(); f.debut = '2015-03-02'; f.fin = '2015-04-17'; f.dateActe = '2015-10-26';
  const pf = K.controler(f, { aujourdhui: AUJ }).find(p => p.code === 'fin-passee');
  assert.match(pf.message, /^La date de fin \(17\/04\/2015\) est antérieure à la date de signature \(26\/10\/2015\)/);
  const d = durable(); d.debut = '2026-07-01'; d.fin = '2031-06-30'; d.dateActe = '2026-09-15';
  assert.match(K.controler(d, { aujourdhui: AUJ }).find(p => p.code === 'debut-passe').message, /^La date de début \(01\/07\/2026\) est antérieure à la date de signature \(15\/09\/2026\) : l’autorisation prendrait effet avant sa signature/);
  d.dateActe = ''; assert.match(K.controler(d, { aujourdhui: AUJ }).find(p => p.code === 'debut-passe').message, /antérieure à aujourd’hui \(18\/12\/2026\)/);
});
const faux8 = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
await essai('renouvellement : toutes les données reprises, acte précédent visé et cité, dates qui suivent, nouvel avis à viser ; registre chaîné', () => {
  const a = durable(); a.numero = 'AOT-2021-007'; a.debut = '2022-01-01'; a.fin = '2026-12-31'; a.dateActe = '2021-12-15';
  const s = RP.preparerRenouvellement(a, { numero: 'AOT-2026-051' });
  assert.equal(s.nature, 'renouvellement'); assert.equal(s.numero, 'AOT-2026-051');
  assert.deepEqual(s.actePrecedent, { numero: 'AOT-2021-007', date: '2021-12-15', debut: '2022-01-01', fin: '2026-12-31' });
  assert.equal(s.debut, '2027-01-01'); assert.equal(s.fin, '2031-12-31');
  assert.equal(s.beneficiaire.denomination, '[opérateur]'); assert.equal(s.objet, a.objet); assert.deepEqual(s.visasLibres, a.visasLibres); assert.equal(s.prescriptions, a.prescriptions);
  assert.equal(s.redevance.montant, '100 € par an'); assert.equal(s.redevance.deliberation, '', 'l’ancien avis n’est pas repris');
  assert.equal(s.dateActe, ''); assert.equal(s.demandeDate, '');
  s.redevance.deliberation = 'du 1er octobre 2026';
  assert.deepEqual(codesB(s), []);
  const t = tx(s);
  assert.match(t, /Vu l’arrêté n° AOT-2021-007 du 15 décembre 2021 portant autorisation d’occupation temporaire du domaine public, dont le terme est fixé au 31 décembre 2026 ;/);
  assert.match(t, /Elle renouvelle l’autorisation n° AOT-2021-007, arrivée à échéance le 31 décembre 2026, sans interruption\./);
  s.dateActe = '2027-02-10';
  assert.deepEqual(niveau(s, 'debut-passe'), ['information'], 'renouvellement sans interruption signé après sa date d’effet');
  const st = faux8();
  R.enregistrer(st, R.entreeDepuisSaisie(a)); R.enregistrerActe(st, a);
  R.enregistrer(st, R.entreeDepuisSaisie(s));
  const l = R.lireRegistre(st);
  assert.equal(l.find(e => e.numero === 'AOT-2021-007').nouvelleAOT, 'AOT-2026-051');
  assert.equal(l.find(e => e.numero === 'AOT-2026-051').actePrecedent, 'AOT-2021-007');
  const e = Object.fromEntries(R.echeances(l, '2026-10-01').map(x => [x.numero, x]));
  assert.equal(e['AOT-2021-007'].etat, 'renouvele'); assert.equal(e['AOT-2021-007'].libelle, 'renouvelé par l’acte n° AOT-2026-051');
  const commune = RP.preparerRenouvellement({ ...saisie(), debut: '2027-01-01', fin: '2027-06-30' }, { numero: 'AOT-2027-002' });
  assert.equal(commune.debut, '2027-07-01'); assert.equal(commune.fin, '2027-12-31', 'six mois gardés en mois');
  assert.equal(RP.preparerRenouvellement({ version: 99 }), null);
});
await essai('modificatif : articles changés rédigés par comparaison (« l’article n … est remplacé ») ; à la main sans l’acte d’origine ; sans changement, bloquant', () => {
  const a = durable(); a.numero = 'AOT-2026-050'; a.dateActe = '2026-12-20';
  const s = RP.preparerModificatif(a, { numero: 'AOT-2026-052' });
  assert.equal(s.nature, 'modificatif'); assert.equal(s.origine.numero, 'AOT-2026-050');
  assert.ok(codesB(s).includes('modifications'), 'rien de changé');
  s.fin = '2032-12-31'; s.redevance.montant = '120 € par an';
  const m = A.modificationsCalculees(s);
  assert.deepEqual(m.map(x => [x.genre, x.article, x.titre]), [['remplacement', '2', 'Durée'], ['remplacement', '9', 'Redevance']]);
  assert.deepEqual(codesB(s), []);
  const k = A.contenuActe(s); const t = A.texteActe(k);
  assert.equal(k.titre, 'ARRÊTÉ DE VOIRIE MODIFIANT L’ARRÊTÉ N° AOT-2026-050 PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC ROUTIER NATIONAL');
  assert.deepEqual(k.articles.map(x => x.titre), ['Article 1er – Modification de l’article 2', 'Article 2 – Modification de l’article 9', 'Article 3 – Autres dispositions',
    'Article 4 – Attribution de juridiction et voies de recours', 'Article 5 – Ampliation']);
  assert.match(t, /L’article 2 \(« Durée »\) de l’arrêté n° AOT-2026-050 susvisé est remplacé par les dispositions suivantes :\n« La présente autorisation est accordée à titre précaire et révocable à compter du 1er janvier 2027 jusqu’au 31 décembre 2032 inclus/);
  assert.match(t, /« L’autorisation est assujettie .* d’un montant de 120 € par an\./);
  assert.match(t, /Vu l’arrêté n° AOT-2026-050 du 20 décembre 2026 portant autorisation d’occupation temporaire du domaine public ;/);
  assert.match(t, /Vu la demande de modification présentée par \[opérateur\] ;/);
  assert.match(t, /Considérant que la modification sollicitée n’est pas susceptible d’entraver/);
  s.prescriptions = ''; assert.ok(A.modificationsCalculees(s).some(x => x.titre === 'Prescriptions techniques'));
  // sans l'acte d'origine (acte importé du tableau de suivi) : articles écrits à la main
  const b = RP.preparerModificatif(RP.saisieDepuisEntree({ numero: 'AOT-2020-003', objet: 'canalisation', autorite: 'etat', lieu: 'accotement', debut: '2020-01-01', fin: '2029-12-31' }), { numero: 'AOT-2026-053' });
  b.origine = null;
  assert.ok(codesB(b).includes('modifications'));
  b.modifications = [{ article: '7', texte: 'La redevance annuelle est fixée à 50 € par an.' }];
  assert.ok(!codesB(b).includes('modifications'));
  assert.match(tx(b), /L’article 7 de l’arrêté n° AOT-2020-003 susvisé est remplacé par les dispositions suivantes :\n« La redevance annuelle est fixée à 50 € par an\. »/);
  // registre : lien vers l'acte modifié, pas d'alerte propre, pas de chevauchement avec l'acte modifié
  const st = faux8();
  R.enregistrer(st, R.entreeDepuisSaisie(a)); R.enregistrer(st, R.entreeDepuisSaisie(s));
  const l = R.lireRegistre(st);
  assert.equal(l.find(e => e.numero === 'AOT-2026-050').modifiePar, 'AOT-2026-052');
  assert.equal(R.echeances(l, AUJ).find(e => e.numero === 'AOT-2026-052').etat, 'modificatif');
  assert.deepEqual(niveau(s, 'chevauchement', { registre: l }), []);
  const conv = saisie('kiosque'); conv.nature = 'modificatif'; conv.actePrecedent.numero = 'AOT-2026-009';
  assert.ok(codesB(conv).includes('modificatif'), 'convention : pas d’avenant rédigé');
});
await essai('projet .json rechargeable : aller-retour exact ; fichier étranger ou abîmé refusé avec un message ; vieux brouillon complété', () => {
  const s = durable(); s.nature = 'renouvellement'; s.actePrecedent.numero = 'AOT-2021-007';
  const j = RP.projetJSON(s, { maintenant: new Date('2026-12-22T10:00:00Z') });
  assert.match(j, /"format": "infrabox-aot-projet"/);
  assert.deepEqual(RP.lireProjet(j).saisie, M.normaliserSaisie(s));
  assert.deepEqual(RP.lireProjet('﻿' + j).saisie, M.normaliserSaisie(s));
  assert.match(RP.lireProjet('{pas du json').erreur, /pas un projet \.json lisible/);
  assert.match(RP.lireProjet('{"a":1}').erreur, /pas un projet de l’assistant AOT/);
  assert.match(RP.lireProjet('{"format":"infrabox-aot-projet","saisie":{"version":99}}').erreur, /autre version/);
  const vieux = JSON.parse(JSON.stringify(saisie())); for (const k of ['visasLibres', 'cloture', 'nature', 'actePrecedent', 'responsable', 'mentionConcurrence']) delete vieux[k];
  delete vieux.redevance.modalite;
  const n = M.normaliserSaisie(vieux);
  assert.deepEqual(n.visasLibres, []); assert.equal(n.cloture, 'execution'); assert.equal(n.nature, 'initial'); assert.equal(n.redevance.modalite, 'fixe'); assert.equal(n.mentionConcurrence, true);
  const bizarre = M.normaliserSaisie({ ...saisie(), visasLibres: [null, 'x', { texte: 3 }, { texte: 'Vu ok', actif: false }], origine: { version: 1, origine: { version: 1 } } });
  assert.deepEqual(bizarre.visasLibres, [{ texte: '', actif: true }, { texte: 'Vu ok', actif: false }]);
  assert.equal(bizarre.origine.origine, null, 'une seule profondeur d’acte d’origine');
});
await essai('registre : seuils réglables (État 6 et 3 mois, collectivités 60 jours), champs de suivi gardés, acte complet à part, retrait', () => {
  assert.deepEqual(R.lireSeuils('6 mois, 3 mois').map(x => x.texte), ['6 mois', '3 mois']);
  assert.deepEqual(R.lireSeuils('60 j ; 1 an ; rien').map(x => x.texte), ['1 an', '60 jours']);
  const l = [
    { numero: 'e1', autorite: 'etat', debut: '2022-01-01', fin: '2027-06-17' },   // moins de 6 mois
    { numero: 'e2', autorite: 'etat', debut: '2022-01-01', fin: '2027-03-17' },   // moins de 3 mois
    { numero: 'e3', autorite: 'etat', debut: '2022-01-01', fin: '2027-06-19' },   // plus de 6 mois
    { numero: 'c1', autorite: 'commune', debut: '2026-01-01', fin: '2027-02-15' }, // 59 jours
    { numero: 'c2', autorite: 'commune', debut: '2026-01-01', fin: '2027-03-15' },
    { numero: 'x', statut: 'archivé', debut: '2020-01-01', fin: '2027-01-15' },
  ];
  const e = Object.fromEntries(R.echeances(l, AUJ).map(x => [x.numero, x]));
  assert.equal(e.e1.libelle, 'échéance dans moins de 6 mois'); assert.equal(e.e2.libelle, 'échéance dans moins de 3 mois'); assert.equal(e.e3.etat, 'en_cours');
  assert.equal(e.c1.libelle, 'échéance dans moins de 60 jours'); assert.equal(e.c2.etat, 'en_cours'); assert.equal(e.x.etat, 'archive');
  const r2 = Object.fromEntries(R.echeances(l, AUJ, { etat: '2 mois', autres: '90 jours' }).map(x => [x.numero, x]));
  assert.equal(r2.e1.etat, 'en_cours'); assert.equal(r2.e2.etat, 'en_cours'); assert.equal(r2.c2.etat, 'proche');
  const st = faux8();
  assert.deepEqual(R.lireReglages(st), R.REGLAGES_DEFAUT);
  R.ecrireReglages(st, { etat: '4 mois', autres: 'n’importe quoi' });
  assert.deepEqual(R.lireReglages(st), { etat: '4 mois', autres: '60 jours' });
  const s = durable();
  R.enregistrer(st, R.entreeDepuisSaisie(s)); R.enregistrerActe(st, s);
  assert.ok(!st.m.get(R.CLE_REGISTRE).includes('[opérateur]') && !st.m.get(R.CLE_REGISTRE).includes('000000018'), 'ligne du registre sans bénéficiaire');
  assert.equal(R.lireActe(st, s.numero).beneficiaire.siret, '000000018', 'acte complet gardé à part');
  R.majSuivi(st, s.numero, { envoiDrfip: '2026-10-01', retourDrfip: '2026-10-20', relances: 'relance le 15/10', raa: 'RAA n° 0', petitionnaire: '[opérateur]', inconnu: 'x' });
  R.enregistrer(st, R.entreeDepuisSaisie({ ...s, objet: 'objet corrigé' }));
  const x = R.lireRegistre(st)[0];
  assert.equal(x.objet, 'objet corrigé'); assert.equal(x.envoiDrfip, '2026-10-01'); assert.equal(x.relances, 'relance le 15/10'); assert.ok(!('inconnu' in x));
  assert.throws(() => R.majSuivi(st, 'absent', {}), /absent du registre/);
  R.retirer(st, s.numero); assert.equal(R.lireActe(st, s.numero), null);
  R.enregistrerActe(st, s); R.vider(st); assert.deepEqual(R.lireActes(st), {});
});
await essai('import et export au format du tableau de suivi du service (données inventées) : colonnes, dates, nouvelle AOT, lignes ignorées, aller-retour', () => {
  const csv = '﻿N° d\'ordre;Axe;N° AOT complet;Objet;Commune;Pétitionnaire;Début;Expiration;Date de signature et nouvelle AOT;Ancienne AOT;Publication au RAA;Contact;Colonne libre\r\n'
    + '1;A00;AOT-2023-001;"canalisation; eau";Démonstration;[exploitant];01/01/2023;31/12/27;15/01/2023 nouvelle AOT AOT-2027-004;AOT-2018-002;??;[contact];x\r\n'
    + '2;RN 0;AOT-2024-002;"fourreaux\nsur deux lignes";Démonstration;[opérateur];2024-03-01;pas de date;;;;;\r\n'
    + ';;;ligne sans numéro;;;;;;;;;\r\n';
  const r = SU.importerSuivi(csv);
  assert.deepEqual(r.entrees.map(e => e.numero), ['AOT-2023-001', 'AOT-2024-002']);
  const [a, b] = r.entrees;
  assert.equal(a.objet, 'canalisation; eau'); assert.equal(a.fin, '2027-12-31'); assert.equal(a.dateSignature, '2023-01-15'); assert.equal(a.nouvelleAOT, 'AOT-2027-004');
  assert.equal(a.actePrecedent, 'AOT-2018-002'); assert.equal(a.raa, '??'); assert.equal(a.petitionnaire, '[exploitant]'); assert.equal(a.autorite, 'etat');
  assert.equal(b.objet, 'fourreaux\nsur deux lignes'); assert.equal(b.debut, '2024-03-01'); assert.equal(b.fin, '');
  assert.deepEqual(r.ignorees.map(x => x.ligne), [3, 4]); assert.match(r.ignorees[0].raison, /expiration illisible/); assert.match(r.ignorees[1].raison, /sans n° d’AOT/);
  assert.deepEqual(r.inconnues, ['Colonne libre']);
  assert.match(SU.importerSuivi('Objet;Commune\r\nx;y\r\n').erreur, /Colonne du n° d’AOT introuvable/);
  assert.equal(SU.importerSuivi('').erreur, 'Fichier vide.');
  assert.equal(SU.importerSuivi('N° AOT,Objet,Fin\nA-1,x,01/02/2030\n').entrees[0].fin, '2030-02-01', 'virgule ou tabulation acceptées');
  const st = faux8();
  assert.deepEqual(R.fusionnerImport(st, r.entrees), { ajoutes: 2, misAJour: 0 });
  assert.deepEqual(R.fusionnerImport(st, [{ numero: 'AOT-2023-001', raa: '01/02/2023', objet: '' }]), { ajoutes: 0, misAJour: 1 });
  assert.equal(R.lireRegistre(st).find(e => e.numero === 'AOT-2023-001').objet, 'canalisation; eau', 'une cellule vide n’efface rien');
  const s = durable(); s.responsable = { nom: '[responsable]', tel: '00 00 00 00 00' };
  R.enregistrer(st, R.entreeDepuisSaisie(s));
  const ex = SU.registreCSV(R.lireRegistre(st), AUJ, { actes: { [s.numero]: s } });
  assert.ok(ex.startsWith('﻿"N° d’ordre";"Axe";"N° AOT";"Objet";"Commune";"Pétitionnaire";"Début";"Expiration";"Date de signature et nouvelle AOT";"Ancienne AOT";"Publication au RAA";"Contact";"Envoi DGFiP";"Retour DGFiP";"Envoi pour signature";"Observations et relances";"Statut";"Emplacement";"Échéance"\r\n'));
  assert.match(ex, /"AOT-2023-001";"canalisation; eau";"Démonstration";"\[exploitant\]";"01\/01\/2023";"31\/12\/2027";"15\/01\/2023 – nouvelle AOT AOT-2027-004";"AOT-2018-002";"01\/02\/2023"/);
  assert.match(ex, /"AOT-2026-050";"pose et exploitation d’une canalisation";"Démonstration";"\[opérateur\]";"01\/01\/2027";"31\/12\/2031";"20\/12\/2026";"";"";"\[responsable\], 00 00 00 00 00"/);
  const retour = SU.importerSuivi(ex).entrees;
  assert.deepEqual(retour.map(e => [e.numero, e.debut, e.fin, e.petitionnaire]).sort(), R.lireRegistre(st).map(e => [e.numero, e.debut, e.fin, e.petitionnaire || (e.numero === s.numero ? '[opérateur]' : '')]).sort());
  assert.equal(retour.find(e => e.numero === 'AOT-2023-001').nouvelleAOT, 'AOT-2027-004');
});
await essai('gabarit durable : texte, aperçu et .docx identiques ; registre local annoncé ; nouveaux fichiers sans réseau', () => {
  for (const s of [durable(), durable('spep'), RP.preparerModificatif(durable(), { numero: 'AOT-2026-060' })]) {
    if (s.nature === 'modificatif') s.fin = '2032-12-31';
    s.cosignature = true; s.annexesLibres = 'état des lieux\nfiche technique';
    const k = A.contenuActe(s);
    assert.equal(k.signatures.length, 2); assert.deepEqual(k.annexes.slice(1), ['état des lieux', 'fiche technique']);
    const f = lireZip(D.docxDeLActe(k, { date: new Date(2026, 11, 22) }));
    xmlBienForme(f['word/document.xml']);
    assert.equal(norm(texteDocx(f['word/document.xml'])), norm(A.texteActe(k).replace(/(Prénom|Nom|Qualité) : …+/g, '$1:')));
    assert.ok(A.rendreActe(k).includes(A.esc(k.articles.at(-1).titre)));
  }
  const h = lire(MOD, 'index.html');
  assert.match(h, /Le registre reste dans ce navigateur :<\/strong> rien n’est envoyé à un\s+serveur/);
  for (const f of ['suivi.mjs', 'reprise.mjs', 'registre.mjs']) assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon/.test(lire(MOD, 'js', f)), f);
  assert.ok(!/localStorage/.test(lire(MOD, 'js', 'suivi.mjs') + lire(MOD, 'js', 'reprise.mjs')), 'import, export et reprise purs');
});
await essai('aucune donnée réelle du corpus dans le module ni dans ces essais (noms de lieux, d’organismes, montants relevés)', () => {
  // La carte (lot 2) cite légitimement les départements couverts (13, 84) : elle est hors de ce contrôle du corpus de district.
  const textes = [...fichiersModule().filter(([n]) => !/carte/.test(n)).map(([, x]) => x), lire(RACINE, 'outils', 'essais-aot.mjs').split("console.log('8.")[0]];
  // motifs écrits en morceaux pour ne pas se trouver eux-mêmes dans ce fichier
  const interdits = ['Marti' + 'gues', 'Septè' + 'mes', 'DIR' + 'MED', 'District ' + 'Urbain', '483 ' + '€', '11 335', '16 746', '22 680', 'Bouches-' + 'du-Rhône', 'A' + '55', 'RN' + '568', 'Médi' + 'terranée'];
  for (const x of textes) for (const m of interdits) assert.ok(!x.includes(m), m);
});

// 9. Lot « communes » (23/12/2026) : tribunal administratif, valeurs inventées
await essai('tribunal : élision dans l’acte et la convention ; prérempli d’après la commune ; aperçu à jour dès la sortie du champ', async () => {
  const s = saisie(); s.tribunal = 'Amiens';
  assert.match(A.texteActe(A.contenuActe(s)), /devant le tribunal administratif d’Amiens dans/);
  s.tribunal = 'la Guadeloupe'; assert.match(A.texteActe(A.contenuActe(s)), /tribunal administratif de la Guadeloupe/);
  const app = lire(RACINE, 'site', 'modules', 'aot', 'js', 'app.mjs');
  assert.match(app, /import \{ nomTribunal \} from '\.\.\/\.\.\/publication-arretes\/js\/tribunaux\.mjs'/);
  // cause du champ « non pris en compte » : le calcul différé, étiré à une seconde dans un onglet en arrière-plan
  assert.match(app, /if \(document\.hidden\) \{ evaluerTout\(\); return; \}/); assert.match(app, /addEventListener\('focusout', \(\) => \{ if \(minuteur\) evaluerTout\(\); \}\)/);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
