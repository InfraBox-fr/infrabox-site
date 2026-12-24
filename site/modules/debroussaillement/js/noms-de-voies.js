// Le nom des voies, tel qu'on l'écrit dans un courrier. Pur, essayé sous node.

// Nom collaboratif : en capitales, type abrégé (« CHE DES GRIOTTES »). On déplie le type ; ce qui ne commence pas par un type
// de voie est un lieu (résidence, lotissement, zone) : on ne l'écrit pas comme un nom de voie.
const TYPES = { ALL: 'Allée', AV: 'Avenue', BD: 'Boulevard', CAR: 'Carrefour', CHE: 'Chemin', CHEM: 'Chemin', CRS: 'Cours', IMP: 'Impasse', MTE: 'Montée', PAS: 'Passage',
  PL: 'Place', R: 'Rue', RLE: 'Ruelle', RPT: 'Rond-point', RTE: 'Route', SEN: 'Sentier', TRA: 'Traverse', VC: 'Voie communale' };
const ENTIERS = /^(all[ée]e|avenue|boulevard|carraire|carrefour|chemin|cours|impasse|mont[ée]e|passage|place|quai|rond-point|route|rue|ruelle|sente|sentier|traverse|voie)(?= )/i;
function collaboratif(nom) {
  const n = String(nom || '').trim(), type = n.split(' ')[0];
  if (TYPES[type] && n.length > type.length) return `${TYPES[type]}${n.slice(type.length)}`;
  return ENTIERS.test(n) ? n.replace(ENTIERS, t => t[0].toUpperCase() + t.slice(1).toLowerCase()) : '';
}

/** Marseille, Lyon et Paris : la BD TOPO donne l'arrondissement ; code de la commune. */
export function communeDe(insee) {
  const c = String(insee ?? '');
  return /^132(0[1-9]|1[0-6])$/.test(c) ? '13055' : /^6938[1-9]$/.test(c) ? '69123' : /^751(0[1-9]|1\d|20)$/.test(c) ? '75056' : c;
}

/** Nom d'un tronçon de la BD TOPO, du côté de la commune : base adresse nationale, sinon nom collaboratif, route nommée ou numéro ; '' sinon. */
export function nomDeVoie(p, insee) {
  const droite = communeDe(p.insee_commune_droite) === insee && communeDe(p.insee_commune_gauche) !== insee;
  const cotes = droite ? ['droite', 'gauche'] : ['gauche', 'droite'];
  const [a, b] = cotes.map(c => p[`nom_voie_ban_${c}`]), [c, d] = cotes.map(x => collaboratif(p[`nom_collaboratif_${x}`]));
  return String(a || b || c || d || p.cpx_toponyme_route_nommee || p.cpx_numero || '').replace(/\s+/g, ' ').trim();
}

const suite = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l[0]);
const MAX = 6; // au-delà, un courrier ne se lit plus : le détail par parcelle suffit

/**
 * « le long de la voie « Chemin des Fabres » », « le long des voies … », ou une tournure sans trou quand le nom n'est pas connu.
 * noms : noms connus (sans doublon) ; sansNom : au moins une voie n'a pas de nom ; plusieurs : le courrier porte sur plusieurs parcelles.
 */
export function leLongDe(noms, { sansNom = false, plusieurs = false } = {}) {
  const vos = plusieurs ? 'bordent vos parcelles' : 'bordent votre parcelle';
  if (!noms.length) return plusieurs ? `le long des voies qui ${vos}` : 'le long de la voie qui borde votre parcelle';
  const l = noms.slice(0, MAX).map(n => `« ${n} »`), reste = noms.length - l.length;
  if (reste > 0) return `le long des voies ${l.join(', ')} et de ${reste === 1 && !sansNom ? 'une autre voie qui borde vos parcelles' : `plusieurs autres voies qui ${vos}`}`;
  if (sansNom) return `le long ${l.length > 1 ? 'des voies' : 'de la voie'} ${l.join(', ')} et d’une autre voie qui borde ${plusieurs ? 'vos parcelles' : 'votre parcelle'}`;
  return `le long ${l.length > 1 ? 'des voies' : 'de la voie'} ${suite(l)}`;
}

/** « d'Aubagne », « du Rove », « des Pennes-Mirabeau », « de La Ciotat ». */
export function deCommune(nom) {
  const n = String(nom ?? '');
  if (/^Le /.test(n)) return `du ${n.slice(3)}`;
  if (/^Les /.test(n)) return `des ${n.slice(4)}`;
  return /^[AEIOUYÀÂÉÈÊËÎÏÔÙÛ]/i.test(n) ? `d'${n}` : `de ${n}`;
}

const simple = s => String(s ?? '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
/** Le propriétaire est-il la commune elle-même (« COMMUNE D AUBAGNE », « COMMUNE LE ROVE », « VILLE DE … ») ? */
export function estLaCommune(proprietaire, commune) {
  const n = simple(proprietaire).replace(/^(LA )?(COMMUNE|VILLE)( DE| DU| DES| D)? /, ''), c = simple(commune);
  return n !== simple(proprietaire) && (n === c || n === c.replace(/^(LE|LES) /, ''));
}
