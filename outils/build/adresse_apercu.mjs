// Étape du build Netlify : l'image d'aperçu de l'accueil prend une adresse entière, que les messageries demandent.
// site/index.html est un fichier fixe : contrairement aux pages des communes, il ne connaît pas l'adresse demandée. L'adresse du
// site n'est donc écrite nulle part ; Netlify la donne au build : URL (l'adresse principale) en production, DEPLOY_PRIME_URL pour
// un aperçu. Après un changement d'adresse du site, un nouveau déploiement suffit. Sans elle (copie locale), rien ne change.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const enAdresseEntiere = (html, site) => html.replace(/(<meta property="og:image" content=")(\/[^"]*")/, (_, a, b) => `${a}${new URL(site).origin}${b}`);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = process.env.CONTEXT === 'production' ? process.env.URL : process.env.DEPLOY_PRIME_URL, page = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'site', 'index.html');
  if (!/^https:\/\/[\w.-]+\/?$/.test(site || '')) console.log('Aperçu de l’accueil : adresse du site inconnue, rien n’est changé.');
  else { writeFileSync(page, enAdresseEntiere(readFileSync(page, 'utf8'), site)); console.log(`Aperçu de l’accueil : image à ${new URL(site).origin}`); }
}
