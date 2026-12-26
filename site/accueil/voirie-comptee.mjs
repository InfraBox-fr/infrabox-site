// InfraCarto — page d'accueil : « L'État compte … km de voirie communale chez vous », sous la liste des données d'une commune.
// Chargé par accueil.mjs quand une commune s'ouvre. Chiffres : donnees/voirie/<dep>.json, recopiés de la table de l'État par
// outils/voirie_comptee/preparer.py ; rien n'est calculé ici. Une commune absente du fichier n'a pas de ligne, jamais un zéro.
// Aucun service extérieur : les trois adresses ci-dessous sont des liens. Essais : outils/essais-voirie-comptee.mjs.
import { dateFr, depDe, nombreFr } from './accueil-calcul.mjs';

const MODE_D_EMPLOI = 'https://data.geopf.fr/annexes/ressources/documentation/Signaler-incoh%C3%A9rences-routes-BDTOPO.pdf';
const TABLE = 'https://data.ofgl.fr/explore/dataset/dotations-communes/information/';
const HORS_TABLE = /^9[78]/;                              // outre-mer : la table de l'État ne donne que la métropole
/** À partir de cet écart entre les deux années, en %, la phrase ne compare plus : le détail dit d'où il vient d'ordinaire. */
export const GRAND_ECART = 10;

/** 205922 → « 205,9 km » ; sous un kilomètre, en mètres. */
export function longueurFr(m) {
  if (m < 1000) return `${m}\u00a0m`;
  const d = Math.round(m / 100);
  return `${nombreFr(Math.floor(d / 10))},${d % 10}\u00a0km`;
}
/** La carte officielle, centrée sur la commune, voies comptées en vert ; on y signale une erreur sans compte. */
export const urlCarte = (an, lon, lat) => `https://cartes.gouv.fr/explorer-les-cartes?c=${lon},${lat}&z=14&l=GEOGRAPHICALGRIDSYSTEMS.MAPS.BDUNI.J1$GEOPORTAIL:OGC:WMTS(1;1;1;0),DGF_${an}-voirie-retenue-communes$GEOPORTAIL:OGC:WMTS(2;1;1;0)&permalink=yes`;

/** Les textes d'une commune, ou null. « v » : [mètres l'année d'avant (null si inconnu), mètres cette année, longitude, latitude]. */
export function textes(meta, v) {
  if (!Array.isArray(v) || !(v[1] > 0)) return null;
  const [avant, apres, lon, lat] = v, [anAvant, an] = meta.annees, connu = avant > 0, a = connu ? longueurFr(avant) : '', b = longueurFr(apres);
  const grand = connu && 100 * Math.abs(apres - avant) >= GRAND_ECART * avant;
  return {
    longueur: b,
    rappel: connu && !grand ? ` (${a === b ? `comme en ${anAvant}` : `${a} en ${anAvant}`})` : '',
    carte: urlCarte(an, lon, lat),
    detail: [
      `${nombreFr(apres)}\u00a0m au 1er janvier ${an}${connu ? `, ${nombreFr(avant)}\u00a0m un an plus tôt` : ''}\u00a0: rues et routes revêtues de la carte de l’IGN, hors départementales, nationales et chemins.${grand ? ' Un tel écart vient d’ordinaire de cette carte\u00a0: route ajoutée, reclassée ou passée au département.' : ''}`,
      'Cette longueur sert à répartir la dotation de solidarité rurale, surtout entre les communes de moins de 10\u00a0000 habitants. Ce n’est pas une mesure d’InfraCarto.',
    ],
    date: dateFr(meta.maj),
  };
}

const lien = (el, href, texte) => el('a', { href, target: '_blank', rel: 'noopener', texte });
let POUR = null;                                          // la commune demandée en dernier : une réponse en retard ne la remplace pas
/** Remplit la ligne de la commune « c », ou la cache. « lire » et « el » viennent d'accueil.mjs. */
export async function montrer(c, { lire, el }) {
  const boite = document.getElementById('acc-voirie'), code = c.type === 'commune' ? c.code : null;
  if (POUR === code && !boite.hidden) return;             // déjà là : un détail ouvert le reste
  POUR = code; boite.hidden = true; boite.open = false;
  if (!code || HORS_TABLE.test(code)) return;
  let t = null;
  try { const f = await lire(`accueil/donnees/voirie/${depDe(code)}.json`); t = textes(f._meta, Object.hasOwn(f, code) ? f[code] : null); } catch { /* pas de fichier pour ce territoire */ }
  if (POUR !== code || !t) return;
  document.getElementById('acc-voirie-phrase').replaceChildren('L’État compte ', el('b', { texte: t.longueur }), ` de voirie communale chez vous${t.rappel}. `, el('u', { texte: 'Une erreur\u00a0? Signalez-la.' }));
  document.getElementById('acc-voirie-detail').replaceChildren(
    el('p', {}, [lien(el, t.carte, 'Voir les voies comptées, signaler à l’IGN')]),
    el('p', {}, ['Sur la carte\u00a0: «\u00a0Gérer la carte\u00a0», «\u00a0Signaler une anomalie\u00a0». Sans compte, avec une adresse mail. ', lien(el, MODE_D_EMPLOI, 'Mode d’emploi (PDF)')]),
    ...t.detail.map((x) => el('p', { texte: x })),
    el('p', {}, [`Source\u00a0: Direction générale des collectivités locales${t.date ? `, ${t.date}` : ''}. `, lien(el, TABLE, 'Voir la table')]));
  boite.hidden = false;
}
