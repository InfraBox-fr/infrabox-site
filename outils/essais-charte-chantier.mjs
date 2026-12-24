// Essais de la charte sur les deux pages de chantier (InfraTrafic, page des agents, et Matériel de balisage), sans dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-charte-chantier.mjs
//
//  1. Couleurs : seulement les variables de la charte ; exceptions nommées (page A4 imprimée du matériel, barre du navigateur).
//  2. Composants : ceux de la charte, plus aucune classe d'avant ; toute classe et toute icône « ch- » employée existe.
//  3. « Gratuit » dit la vraie condition d'accès d'InfraTrafic, selon le mode du service.
//  4. L'imprimé du matériel : la feuille A4 et ce dont elle hérite ne changent pas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), SITE = path.join(RACINE, 'site');
const lire = (f) => readFileSync(path.join(SITE, f), 'utf8'), nu = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
const CHARTE = nu(lire('commun/charte.css')), ICONES = lire('commun/charte.js');
const IT = 'modules/infratrafic/', MA = 'modules/materiel/';
const LOT = {
  infratrafic: { page: IT + 'index.html', css: IT + 'css/infratrafic.css', js: ['app', 'acces', 'diagnostic', 'graphiques', 'mobile'].map((x) => `${IT}js/${x}.mjs`) },
  materiel: { page: MA + 'index.html', css: MA + 'css/module.css', js: [MA + 'js/app.mjs'] },
};
const IMPRIME = '/* --- Imprimer : une page A4';
const ecran = (f) => { const t = lire(f), i = t.indexOf(IMPRIME); return nu(i > 0 ? t.slice(0, i) : t); };
let reussis = 0, echecs = 0;
function essai(nom, f) { try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n         ' + String(e.message).split('\n').slice(0, 12).join('\n         ')); } }

console.log('1. Couleurs');
essai('aucune couleur en dur, et des variables qui existent', () => {
  const connues = new Set([...CHARTE.matchAll(/(--ch-[\w-]+):/g)].map((m) => m[1]));
  for (const m of Object.values(LOT)) for (const f of [m.page, m.css, ...m.js]) {
    const t = ecran(f).replace(/<meta name="theme-color"[^>]*>/, '');
    assert.deepEqual([...t.matchAll(/(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})(?![\w-])|\brgba?\(|\bhsla?\(/gi)].map((x) => x[0]).filter((x) => !/^#(fff)$/i.test(x)), [], f);
    for (const v of t.matchAll(/var\((--ch-[\w-]+)/g)) assert.ok(connues.has(v[1]), `${f} : ${v[1]}`);
  }
});

console.log('2. Composants');
essai('plus de classe ni de feuille d’avant la charte ; un en-tête nuit pour le navigateur', () => {
  for (const [nom, m] of Object.entries(LOT)) {
    for (const f of [m.page, ...m.js]) assert.doesNotMatch(nu(lire(f)), /class="(?:[^"]* )?(?:bouton|boutons|alerte|carte-section|pastille|choix|num|entete|marque)(?= |")/, f);
    assert.match(lire(m.page), /<meta name="theme-color" content="#0f172a">/, nom); assert.ok(lire(m.page).includes(`href="${m.css.split('/').slice(2).join('/')}"`), nom);
    assert.doesNotMatch(ecran(m.css), /text-transform|box-shadow: 0 \d+px|letter-spacing: \.\d/, m.css);
  }
});
essai('chaque classe et chaque icône « ch- » employée existe dans le socle', () => {
  for (const m of Object.values(LOT)) for (const f of [m.page, ...m.js]) {
    const t = nu(lire(f));
    for (const c of new Set([...t.matchAll(/(?<![\w-])(ch-[a-z][\w-]*)/g)].map((x) => x[1]))) if (!['ch-menu', 'ch-gratuit', 'ch-tuile', 'ch-icone', 'ch-plus'].includes(c)) assert.ok(CHARTE.includes('.' + c), `${f} : ${c}`);
    for (const i of t.matchAll(/data-ch-icone="([^"]+)"/g)) assert.match(ICONES, new RegExp(`\\b${i[1]}: '`), `${f} : ${i[1]}`);
  }
});
essai('un seul bouton principal par étape d’InfraTrafic, un seul sur la page du matériel', () => {
  const h = lire(LOT.infratrafic.page).split(/<section class="ch-bloc ecran"/).slice(1);
  assert.equal(h.length, 4); h.forEach((s, i) => assert.equal((s.split('</section>')[0].match(/class="ch-b1"/g) || []).length, 1, `étape ${i + 1}`));
  assert.equal((lire(LOT.materiel.page).match(/class="ch-b1"/g) || []).length, 1);
});
essai('textes de 14 px au moins, champs de 16 px', () => {
  for (const m of Object.values(LOT)) for (const x of ecran(m.css).matchAll(/font(?:-size)?:[^;{}]*?\b([\d.]+)(px|rem)/g)) assert.ok((x[2] === 'rem' ? x[1] * 16 : +x[1]) >= 14, `${m.css} : ${x[0]}`);
  for (const m of Object.values(LOT)) for (const f of [m.page, ...m.js]) for (const x of nu(lire(f)).matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) if (!/type="(?:radio|checkbox|range)"|id="d-piege"/.test(x[0])) assert.match(x[0], /ch-champ/, `${f} : ${x[0].slice(0, 80)}`);
});

console.log('3. « Gratuit » et l’accès');
const A = await import(pathToFileURL(path.join(SITE, IT, 'js/acces.mjs')).href);
essai('sans inscription tant que l’outil est ouvert ; avec le mail professionnel une fois l’inscription en service', () => {
  assert.equal(A.conditionGratuit('ouverte', false), 'sans inscription'); assert.equal(A.conditionGratuit('demonstration', false), 'sans inscription');
  assert.equal(A.conditionGratuit('reel', false), 'avec votre mail professionnel');
  assert.equal(A.conditionGratuit('erreur', true), 'avec votre mail professionnel'); assert.equal(A.conditionGratuit('erreur', false), '', 'service muet, navigateur neuf : on ne promet rien');
  assert.match(lire(LOT.infratrafic.page), /data-ch-gratuit="sans inscription"/); assert.match(lire(IT + 'js/app.mjs'), /InfraCarto\?\.gratuit\(\$\("\.ch-bandeau"\), acces\.conditionGratuit\(a\.mode\)\)/);
});

console.log('4. L’imprimé du matériel');
essai('la page A4 garde ses mesures, et le corps dont elle hérite', () => {
  const t = lire(LOT.materiel.css), i = t.indexOf(IMPRIME); assert.ok(i > 0);
  assert.match(t.slice(i), /@page \{ size: A4; margin: 1\.1cm 1\.2cm; \}/); assert.match(t.slice(i), /font-size: 10pt/);
  assert.match(t.slice(0, i), /body \{ margin: 0; font-family: var\(--ch-police\); color: var\(--ch-nuit\); background: #fff; line-height: 1\.4; font-size: 16px; \}/);
  assert.match(CHARTE, /--ch-police: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;/); assert.match(t.slice(0, i), /^h1 \{ margin: 0; \}$/m); assert.match(t.slice(0, i), /^\* \{ box-sizing: border-box; \}$/m);
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`); process.exit(echecs ? 1 : 0);
