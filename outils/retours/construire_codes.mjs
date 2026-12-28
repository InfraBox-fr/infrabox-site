// Les codes que le compteur et le formulaire acceptent (28/12/2026) : communes, intercommunalités, syndicats, départements,
// directions des routes, sociétés d'autoroute et régions que l'accueil sait ouvrir. Tout autre code est refusé par le serveur.
// Lit les listes de l'accueil et écrit netlify/lib/codes-connus.mts. À relancer quand ces listes changent :
//   node outils/retours/construire_codes.mjs            (outils/essais-mesure.mjs échoue si le fichier n'est plus à jour)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEPARTEMENTS, lireReseaux } from '../../site/accueil/accueil-calcul.mjs';

const RACINE = new URL('../../', import.meta.url), lire = (f) => readFileSync(new URL(f, RACINE), 'utf8');
const lignes = (f) => lire(f).split('\n').filter(Boolean).map((l) => l.split('\t'));

/** Toutes les collectivités de l'accueil : « commune:84089 », « epci:200000172 »… */
export function codesDeLAccueil() {
  const codes = [];
  for (const [code] of lignes('site/accueil/donnees/communes.txt')) codes.push(`commune:${code}`);
  for (const [type, code] of lignes('site/accueil/donnees/collectivites.txt')) codes.push(`${type}:${code}`);
  for (const dep of Object.keys(DEPARTEMENTS)) codes.push(`departement:${dep}`);
  for (const x of lireReseaux(JSON.parse(lire('site/donnees/reseaux.json')))) if (['dir', 'autoroute', 'region'].includes(x.type)) codes.push(`${x.type}:${x.id}`);
  return codes;
}

/** Communes : deux signes, puis trois chiffres. Pour chaque début, une case par numéro de 000 à 999, en base 64. */
export function texteDuFichier() {
  const cases = {}, autres = {};
  for (const c of codesDeLAccueil()) {
    const [type, code] = c.split(':');
    if (type !== 'commune') { (autres[type] ||= []).push(code); continue; }
    const n = Number(code.slice(2)); (cases[code.slice(0, 2)] ||= Buffer.alloc(125))[n >> 3] |= 1 << (n & 7);
  }
  const court = (b) => { let fin = b.length; while (fin && !b[fin - 1]) fin--; return b.subarray(0, fin).toString('base64'); };
  return `// Fichier produit par outils/retours/construire_codes.mjs, d'après les listes de l'accueil : ne pas le corriger à la main.
// Les codes que le compteur et le formulaire acceptent. Aucune donnée personnelle.
const COMMUNES: Record<string, string> = {
${Object.keys(cases).sort().map((d) => `  "${d}": "${court(cases[d])}",`).join('\n')}
};
const AUTRES: Record<string, string> = {
${Object.keys(autres).sort().map((t) => `  ${t}: "${[...new Set(autres[t])].sort().join(' ')}",`).join('\n')}
};
const cases = new Map<string, Buffer>(), listes = new Map(Object.entries(AUTRES).map(([type, l]) => [type, new Set(l.split(' '))]));

/** Vrai pour « commune:84089 », « epci:… », « dir:dir-mediterranee »… si l'accueil du site sait l'ouvrir. */
export function territoireConnu(t: unknown): t is string {
  const m = typeof t === "string" ? /^([a-z]{3,12}):([\\w-]{2,40})$/.exec(t) : null;
  if (!m) return false;
  if (m[1] !== "commune") return listes.get(m[1])?.has(m[2]) ?? false;
  const c = /^(\\d{2}|2[AB])(\\d{3})$/.exec(m[2]);
  if (!c || !Object.hasOwn(COMMUNES, c[1])) return false;
  if (!cases.has(c[1])) cases.set(c[1], Buffer.from(COMMUNES[c[1]], "base64"));
  const n = Number(c[2]);
  return ((cases.get(c[1])![n >> 3] ?? 0) & (1 << (n & 7))) !== 0;
}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = texteDuFichier();
  writeFileSync(new URL('netlify/lib/codes-connus.mts', RACINE), t);
  console.log(`netlify/lib/codes-connus.mts : ${codesDeLAccueil().length} codes, ${Math.round(t.length / 1000)} Ko`);
}
