// Page d'accueil : fabrique les petits fichiers de site/accueil/donnees/ à partir des fichiers déjà livrés avec le site.
// Aucun appel réseau, aucune dépendance. Lancer depuis la racine du dépôt :  node outils/accueil/construire_donnees.mjs
// À relancer quand une source change ; outils/essais-accueil.mjs compare les fichiers à leurs sources et le rappelle.
//
//   Sources : site/donnees/perimetres.json, site/donnees/communes/<dep>.json,
//             site/modules/debroussaillement/donnees/arretes.json
//   Sorties : listes.mjs            noms des départements ; départements soumis au débroussaillement (en tout ou partie)
//             collectivites.txt     intercommunalités et syndicats : type, SIREN, nom, nombre de communes, fichier du territoire
//             communes.txt          code INSEE, nom, poids : de secours, si le service des communes ne répond pas
//             territoires/<dep>.json  { communes: { insee: nom }, epci: { siren: [insee] }, syndicats: { siren: [insee] } }
//                                   les communes du département, et les territoires dont il porte le plus de communes
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SITE = path.join(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))), 'site');
const lire = (...p) => JSON.parse(readFileSync(path.join(SITE, ...p), 'utf8'));
const trier = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
export const depDe = (insee) => (/^9[78]/.test(insee) ? insee.slice(0, 3) : insee.slice(0, 2));

const ABREGES = { CC: 'Communauté de communes', CA: "Communauté d'agglomération", CU: 'Communauté urbaine' };
export const nomLong = (l) => l.replace(/^(CC|CA|CU)\s+/, (_, a) => `${ABREGES[a]} `);

export function fabriquer({ perimetres, arretes, comptes }) {
  const noms = {}, sorties = {}, territoires = {}, lignes = [];
  const dossier = (dep) => (territoires[dep] ??= { communes: {}, epci: {}, syndicats: {} });
  for (const groupe of ['epci', 'syndicats']) for (const t of Object.values(perimetres[groupe])) Object.assign(noms, t.communes);
  for (const [insee, nom] of Object.entries(noms)) dossier(depDe(insee)).communes[insee] = nom;
  for (const [groupe, type] of [['epci', 'epci'], ['syndicats', 'syndicat']]) for (const [siren, t] of Object.entries(trier(perimetres[groupe]))) {
    const membres = Object.keys(t.communes).sort(), parDep = {};
    for (const i of membres) parDep[depDe(i)] = (parDep[depDe(i)] || 0) + 1;
    const [dep] = Object.entries(parDep).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0];
    dossier(dep)[groupe][siren] = membres;
    for (const i of membres) dossier(dep).communes[i] = noms[i];
    lignes.push([type, siren, nomLong(t.libelle), membres.length, dep].join('\t'));
  }
  for (const [dep, t] of Object.entries(trier(territoires))) sorties[`territoires/${dep}.json`] = JSON.stringify({ communes: trier(t.communes), epci: t.epci, syndicats: t.syndicats });
  sorties['collectivites.txt'] = lignes.join('\n') + '\n';
  // Poids de 0 à 9 : ordre de grandeur du nombre d'objets déjà notés dans la commune ; il ne sert qu'à classer les propositions.
  const poids = (i) => Math.min(9, Math.floor(Math.log2((comptes[i] || 0) + 1) / 2));
  sorties['communes.txt'] = Object.entries(trier(noms)).map(([i, n]) => `${i}\t${n}\t${poids(i)}`).join('\n') + '\n';
  const soumis = (cas) => Object.entries(trier(arretes.departements)).filter(([, d]) => d.soumis === cas).map(([dep]) => dep).sort();
  const js = (v) => JSON.stringify(v).replace(/","/g, '", "');
  sorties['listes.mjs'] = `// Fabriqué par outils/accueil/construire_donnees.mjs : ne pas modifier à la main.
export const DEPARTEMENTS = ${js(trier(perimetres.departements))};
// Obligations légales de débroussaillement : départements soumis, puis soumis en partie (modules/debroussaillement/donnees/arretes.json).
export const OLD_SOUMIS = ${js(soumis('oui'))};
export const OLD_PARTIEL = ${js(soumis('partiel'))};
`;
  return sorties;
}

export function sources() {
  const comptes = {};
  for (const f of readdirSync(path.join(SITE, 'donnees', 'communes')).filter((n) => /^\d[\dAB]\d?\.json$/.test(n)))
    for (const [i, c] of Object.entries(lire('donnees', 'communes', f))) if (i[0] !== '_') comptes[i] = Object.entries(c.osm).reduce((s, [o, n]) => s + (o === 'panneaux_carrefours' ? 0 : n), 0);
  return { perimetres: lire('donnees', 'perimetres.json'), arretes: lire('modules', 'debroussaillement', 'donnees', 'arretes.json'), comptes };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const dossier = path.join(SITE, 'accueil', 'donnees'), sorties = fabriquer(sources());
  rmSync(path.join(dossier, 'territoires'), { recursive: true, force: true });
  mkdirSync(path.join(dossier, 'territoires'), { recursive: true });
  for (const [nom, texte] of Object.entries(sorties)) writeFileSync(path.join(dossier, nom), texte);
  console.log(`${Object.keys(sorties).length} fichiers, ${Math.round(Object.values(sorties).reduce((s, t) => s + Buffer.byteLength(t), 0) / 1024)} Ko`);
}
