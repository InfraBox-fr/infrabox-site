// Parcelles au nom de l'État ou d'une société d'autoroute (donnees/domaine-routier/<dep>.json, préparé par
// outils/domaine_routier.py depuis le fichier ouvert des personnes morales de la DGFiP). Au bord de sa propre route, le
// propriétaire de la parcelle et le gestionnaire de la voie ne font qu'un : la bande est au gestionnaire (L131-13 al. 1).
// Le fichier dit « État », rarement quel service : la mention le rappelle toujours. Il ne contient que des numéros de
// parcelles : aucun autre propriétaire, aucun nom.

const simple = s => String(s ?? '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '');
// Sociétés du fichier, sous le nom que la BD TOPO donne au gestionnaire de l'autoroute.
export const SOCIETES = ['ESCOTA', 'ASF', 'APRR', 'AREA', 'SANEF', 'SAPN', 'COFIROUTE', 'ALIS', 'SFTRF', 'ATMB', "A'LIENOR", 'ARCOUR', 'ATLANDES', 'ATOSCA', 'CEVM',
  'ADELAC', 'ALBEA', 'ALICORNE', 'ALIAE', 'ARCOS'];
const CONNUES = new Set(SOCIETES.map(simple));

/** Fichier d'un département → idu → { etat, societe, mention }. Vide si le département n'est pas préparé. */
export function domaineDesParcelles(fichier) {
  const res = new Map();
  if (!fichier?.etat) return res;
  const lire = (communes, valeur) => {
    for (const [com, sections] of Object.entries(communes || {})) for (const [sec, numeros] of Object.entries(sections)) {
      for (const n of numeros) res.set(`${fichier.dep}${com}${sec}${String(n).padStart(4, '0')}`, valeur);
    }
  };
  for (const [societe, communes] of Object.entries(fichier.societes || {})) lire(communes, { etat: false, societe, mention: fichier.mentions.societe });
  lire(fichier.etat, { etat: true, societe: null, mention: fichier.mentions.etat });
  return res;
}

/** La parcelle est-elle au bord de la route de son propre propriétaire ? voie = { resp, gest }. */
export function estASaRoute(domaine, voie) {
  if (voie.resp === 'etat') return domaine.etat;
  if (voie.resp !== 'concessionnaire') return false;
  if (domaine.etat) return true; // l'autoroute concédée est à l'État
  const gest = simple(String(voie.gest).replace(/ \(bretelles rattachées.*$/, ''));
  return !CONNUES.has(gest) || gest === simple(domaine.societe);
}
