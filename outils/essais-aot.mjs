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
    ? { regime: 'drfip', montant: '', deliberation: 'du 1er décembre 2026', motifGratuite: '', motifLibre: '' }
    : { regime: 'deliberation', montant: '', deliberation: 'la délibération du 1er décembre 2026 fixant les tarifs', motifGratuite: '', motifLibre: '' };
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
    assert.match(k.titre, s.forme === 'convention' ? /^CONVENTION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC/ : /^ARRÊTÉ PORTANT AUTORISATION D’OCCUPATION TEMPORAIRE DU DOMAINE PUBLIC/, cle);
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
  assert.deepEqual(Object.entries(M.REGIMES).filter(([, r]) => r.autorites.includes('etat')).map(([k]) => k), ['drfip', 'gratuite']);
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
await essai('CSV : séparateur « ; », guillemets doublés, BOM, état', () => {
  const csv = R.registreCSV([{ numero: 'n"1', objet: 'a;b', lieu: 'x', debut: '2026-01-01', fin: '2027-01-10' }], AUJ);
  assert.ok(csv.startsWith('﻿"n°";"objet"'));
  assert.match(csv, /"n""1";"a;b";"";"";"";"x";"";"2026-01-01";"2027-01-10";"échéance dans moins de 60 jours"/);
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
  assert.match(h, /<p class="bandeau-maquette" role="note"><strong>Maquette de démonstration — aucune valeur juridique\.<\/strong>/);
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
  assert.match(lire(SITE, 'commun', 'mobile.js'), /id: 'aot', libelle: 'Occupation du domaine public'[^\n]*href: 'modules\/aot\/'/);
  assert.match(lire(SITE, 'index.html'), /<a href="modules\/aot\/"/);
  for (const f of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']) assert.ok(h.includes(`../../${f}`), f);
});
await essai('aperçu : seul innerHTML de la page, alimenté par rendreActe (texte échappé)', () => {
  const app = lire(MOD, 'js', 'app.mjs');
  const l = [...app.matchAll(/innerHTML = ([^;]+);/g)].map(m => m[1].trim());
  assert.ok(l.every(x => x === "rendreActe(contenuActe(S))" || x === "''"), l.join(' | '));
  assert.ok(!/innerHTML|localStorage|fetch\s*\(/.test(lire(MOD, 'js', 'mobile.mjs')));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
