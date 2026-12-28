// Prépare les deux graisses de la police des images d'aperçu (netlify/polices/) : seulement les signes utiles, 35 Ko au
// lieu de 340, et la largeur de chacun, pour que netlify/lib/partage-image.mts coupe et réduise les noms longs.
// Police : Inter, © The Inter Project Authors, licence SIL Open Font License 1.1 (netlify/polices/LICENCE-Inter.txt).
// À relancer seulement si un signe manque (outils/essais-partage.mjs le dit). Hors du dépôt, dans un dossier vide :
//   npm install @expo-google-fonts/inter subset-font fontkit
//   node <dépôt>/outils/apercu/preparer_polices.mjs <ce dossier>/node_modules
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'netlify', 'polices');
const modules = path.resolve(process.argv[2] || 'node_modules'), charger = createRequire(path.join(modules, 'x.js'));
const subsetFont = charger('subset-font'), fontkit = charger('fontkit');
const INTER = path.join(modules, '@expo-google-fonts', 'inter');
// Les lettres du français et des noms de communes, les chiffres, la ponctuation, les espaces insécables.
const suite = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => String.fromCodePoint(a + k)).join('');
const SIGNES = `${suite(0x20, 0x7e)}${suite(0xa0, 0xff)}ŒœŸÿ’‘“”«»…–—\u202f`;

// Noms 16 et 17 gardés : sans eux, les deux graisses n'ont plus la même famille et resvg n'en emploie qu'une.
const largeurs = {};
for (const [graisse, fichier] of [[900, '900Black/Inter_900Black.ttf'], [600, '600SemiBold/Inter_600SemiBold.ttf']]) {
  const police = await subsetFont(readFileSync(path.join(INTER, fichier)), SIGNES, { targetFormat: 'truetype', noLayoutClosure: true, preserveNameIds: [16, 17] });
  writeFileSync(path.join(ICI, `Inter-${graisse}.ttf`), police);
  const f = fontkit.create(police);
  largeurs[graisse] = Object.fromEntries([...new Set(SIGNES)].filter((s) => f.hasGlyphForCodePoint(s.codePointAt(0))).map((s) => [s, Math.round(1000 * f.glyphForCodePoint(s.codePointAt(0)).advanceWidth / f.unitsPerEm)]));
  console.log(`Inter-${graisse}.ttf : ${police.length} octets, ${Object.keys(largeurs[graisse]).length} signes`);
}
writeFileSync(path.join(ICI, 'largeurs.json'), `${JSON.stringify(largeurs)}\n`);
writeFileSync(path.join(ICI, 'LICENCE-Inter.txt'), readFileSync(path.join(INTER, 'LICENSE_FONT')));
