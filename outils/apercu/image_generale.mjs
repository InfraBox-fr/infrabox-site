// Fabrique l'image d'aperçu de tout le site, site/icones/apercu.png, avec le même dessin que celles des communes.
// À relancer si le slogan, le logo ou la charte change :  npm install --no-package-lock && node outils/apercu/image_generale.mjs
// (Node ≥ 22.18). Avec des codes INSEE : dessine leurs images dans un dossier, pour les regarder :
//   node outils/apercu/image_generale.mjs <dossier> 84089 29019
import { registerHooks } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Le catalogue des inventaires importe le magasin de Netlify, qui ne sert à rien ici.
registerHooks({ resolve: (s, c, suite) => (s === '@netlify/blobs' ? { url: 'data:text/javascript,export const getStore = () => null;', shortCircuit: true } : suite(s, c)) });
const { dessiner } = await import('../../netlify/lib/partage-image.mts'), { apercuDe } = await import('../../netlify/lib/partage.mts');
const RACINE = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), [dossier, ...codes] = process.argv.slice(2);
const ecrire = (fichier, image) => { writeFileSync(fichier, image); console.log(`${fichier} : ${image.length} octets`); };
if (!dossier) ecrire(path.join(RACINE, 'site', 'icones', 'apercu.png'), await dessiner(null));
else {
  mkdirSync(dossier, { recursive: true });
  for (const code of codes) { const t = performance.now(), a = await apercuDe(code); if (!a) { console.log(`${code} : inconnu`); continue; } const image = await dessiner(a); ecrire(path.join(dossier, `${code}.png`), image); console.log(`  ${a.nom} : ${a.chiffres.map((x) => `${x.nombre} ${x.nom}`).join(' ; ') || 'sans chiffre'} (${Math.round(performance.now() - t)} ms)`); }
}
