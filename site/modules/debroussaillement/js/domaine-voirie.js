// Parcelles au nom de l'État ou d'une société d'autoroute, d'après le fichier ouvert des personnes morales (DGFiP).
// Au bord de sa propre route, le propriétaire de la parcelle et le gestionnaire de la voie ne font qu'un : la bande est au
// gestionnaire (L131-13 al. 1). Le fichier dit « État », rarement quel service : la mention le rappelle toujours.
// Seules des personnes morales sont dans ce fichier ; aucun nom ne sort de ce module.

const MENTIONS = {
  etat: 'parcelle au nom de l’État, service à confirmer',
  societe: 'parcelle au nom de la société d’autoroute',
};
const simple = s => String(s ?? '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();

// Le code « 1 » (État) du fichier couvre aussi des hôpitaux, des universités et même quelques SCI : on lit la dénomination.
const ETAT = /^ETAT\b|FRANCE DOMAINE|^MINISTERE\b|DIRECTION DEPARTEMENTALE (DES )?TERRITOIRES|DIRECTION (REGIONALE|INTERDEPARTEMENTALE) .*(ENVIRONNEMENT|ROUTES)/;
// Services de l'État qui n'ont pas de route : leur terrain reste à eux.
const AUTRES_SERVICES = /ARMEE|DEFENSE|GUERRE|AGRICULT|FORET|EDUCATION|UNIVERSIT|INTERIEUR|GENDARMERIE|POLICE|JUSTICE|JUDICIAIRE|PENITENTIAIRE|CULTURE|DOUANES|FINANCES|INDUSTRIE|CONSOMMATION|NAVIGATION|DE LA MER$|INCONNU/;
const SOCIETE = /\bAUTOROUTES?\b|\bESCOTA\b|\bCOFIROUTE\b/;
const PAS_SOCIETE = /COMITE|SYNDICAT|ASSOCIATION|BORD D AUTOROUTE|RESTAURANT|HOTEL|STATION/;
const FORMES_ECARTEES = /^(SCI|GFA|SARL|COME|ASSO|SNC|SCEA)$/;
// Société du fichier foncier ↔ gestionnaire de la BD TOPO, quand les deux sont connus.
const SOCIETES = [[/ESCOTA/, /ESTEREL|ESCOTA/], [/^ASF$|SUD DE LA FRANCE/, /SUD DE LA FRANCE|\bASF\b|VALLEE DU RHONE/],
  [/^APRR$/, /PARIS RHIN RHONE|\bAPRR\b/], [/^AREA$/, /RHONE ALPES|\bAREA\b/], [/^SANEF$/, /NORD ET DE L EST|\bSANEF\b/],
  [/^SAPN$/, /PARIS NORMANDIE|\bSAPN\b/], [/^COFIROUTE$/, /COFIROUTE|INDUSTRIELLE ET FINANCIERE/]];

/** Ce que dit une dénomination : 'etat', le nom simplifié d'une société d'autoroute, ou null. */
export function proprietaireDeRoute(denomination, forme = '') {
  const n = simple(denomination);
  if (ETAT.test(n)) return AUTRES_SERVICES.test(n) ? null : 'etat';
  if (SOCIETE.test(n) && !PAS_SOCIETE.test(n) && !FORMES_ECARTEES.test(simple(forme))) return n;
  return null;
}

/** idu → { etat, societes, mention }, pour les seules parcelles de l'État et des sociétés d'autoroute. */
export function domaineDesParcelles(fichier) {
  const res = new Map();
  if (!fichier?.parcelles) return res;
  const qui = (fichier.proprietaires || []).map(([nom, , forme]) => proprietaireDeRoute(nom, forme));
  if (!qui.some(Boolean)) return res;
  for (const [idu, l] of Object.entries(fichier.parcelles)) {
    const q = l.map(e => qui[Array.isArray(e) ? e[0] : e]).filter(Boolean);
    if (!q.length) continue;
    const etat = q.includes('etat'), societes = q.filter(x => x !== 'etat');
    res.set(idu, { etat, societes, mention: etat ? MENTIONS.etat : MENTIONS.societe });
  }
  return res;
}

/** La parcelle est-elle au bord de la route de son propre propriétaire ? voie = { resp, gest }. */
export function estASaRoute(domaine, voie) {
  if (voie.resp === 'etat') return domaine.etat;
  if (voie.resp !== 'concessionnaire') return false;
  if (domaine.etat) return true; // l'autoroute concédée est à l'État
  const gest = simple(voie.gest).replace(/ BRETELLES RATTACHEES.*$/, '');
  const connue = SOCIETES.find(([g]) => g.test(gest));
  return domaine.societes.some(s => (connue ? connue[1].test(s) : true));
}
