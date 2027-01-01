// Module « Arrêtés de voirie » : ce qui sert à l'AFFICHAGE, sans rien changer aux données ni aux règles (regles.mjs).
// Pur (aucun accès au DOM ni au réseau) : la page (app.mjs) et les essais (outils/essais-arretes.mjs) l'emploient tels quels.
//
//  1. La nature d'un arrêté : UN groupe par arrêté, tiré des mesures lues, du type (permanent / temporaire) et du cadre lu
//     par le relevé (« événement » : marché, fête, manifestation… ; « permission de voirie »), pour filtrer la carte, la liste
//     et les chiffres (demande du 15/12/2026 : le stationnement colore toute la commune). C'est un rangement pour y voir
//     clair, pas une qualification de l'acte : la fiche et la liste gardent toutes ses mesures.
//  2. Le filtre retenu dans l'adresse : #insee=84089&natures=stationnement,vitesse. Absent : toutes les natures ;
//     « natures=aucune » : aucune. Un lien partagé rouvre la même vue ; « &arrete=<id> » rouvre la fiche de l'arrêté.
//     Vue « par réseau » (18/12/2026) : « #reseau=<SIRET> » à la place de « insee= ».
//  3. Le trait d'une voie sur la carte : épais quand l'emprise est connue (DiaLog) ou la voie courte ; fin quand la mesure
//     ne vise peut-être qu'une partie de la voie. Aucune position n'est inventée : la ligne reste celle de la voie citée.

// ---------------------------------------------------------------------------------------------------------------
// Les mots de l'écran : les valeurs du relevé (à gauche) servent au calcul et aux filtres, on affiche celles de droite.
// ---------------------------------------------------------------------------------------------------------------
// D'où vient une valeur, et si elle est sûre.
const MOTS_LECTURE = { 'texte natif': 'texte du PDF', 'donnée structurée': 'saisi dans DiaLog', 'OCR sûr': 'scan bien lu', 'OCR douteux': 'scan mal lu : à confirmer', 'titre seul': 'lu dans le seul titre' };
export const lectureDite = n => MOTS_LECTURE[n] || n || '—';
// Comment l'acte entier a été lu.
const MOTS_ACTE = { 'texte natif': 'dans le texte du PDF', 'OCR vision': 'sur un scan, par une machine', 'titre seul': 'dans le seul titre' };
export const acteLu = l => MOTS_ACTE[l] || l || '—';
// Comment une voie est placée sur la carte.
const MOTS_PLACE = { 'BD TOPO': 'placée d’après la carte des routes de l’IGN', 'BAN sûr': 'placée d’après une adresse', 'BAN ambigu': 'placée d’après une adresse, à vérifier', aucun: 'non placée sur la carte',
  DiaLog: 'tracé donné par DiaLog', 'PR (BD TOPO)': 'placée par ses points de repère (PR)' };
export const placeDite = r => MOTS_PLACE[r] || r || '';
// Le détail d'un champ (bulle « ⓘ »), écrit par le relevé.
export const motifLu = m => String(m || '').replace('lu par OCR : règles non éprouvées sur cette commune, à confirmer', 'lu sur un scan par une machine : à confirmer');

// ---------------------------------------------------------------------------------------------------------------
// 1. Natures
// ---------------------------------------------------------------------------------------------------------------
// Ordre d'affichage des cases. `court` sert à la colonne de la liste.
export const NATURES = Object.freeze([
  { id: 'stationnement', libelle: 'Stationnement', court: 'Stationnement',
    aide: 'Arrêtés qui ne règlent que le stationnement (interdiction, zone bleue, livraisons, places réservées), même quand un tonnage y est cité (livraisons, poids lourds en stationnement) ; permanents ou temporaires.' },
  { id: 'circulation', libelle: 'Circulation : sens, accès, priorités', court: 'Circulation',
    aide: 'Sens unique, fermeture, interdiction de tourner ou de dépasser, priorités et stops, aires piétonnes, rétrécissements ; hors arrêtés temporaires.' },
  { id: 'vitesse', libelle: 'Vitesse', court: 'Vitesse',
    aide: 'Limitations de vitesse (zone 30, zone de rencontre…) ; hors arrêtés temporaires.' },
  { id: 'poids', libelle: 'Poids lourds et gabarit', court: 'Poids et gabarit',
    aide: 'Circulation interdite ou limitée par tonnage, par hauteur, par largeur ou par longueur ; hors arrêtés temporaires. Les gabarits viennent de DiaLog : ils ne sont pas lus dans les actes relevés sur le site d’une mairie.' },
  { id: 'chantiers', libelle: 'Chantiers et autres temporaires', court: 'Chantiers',
    aide: 'Arrêtés temporaires qui touchent la circulation, hors marchés, fêtes et manifestations : travaux (alternat, rétrécissement, déviation, fermeture, vitesse réduite…), livraisons, dérogations de tonnage, déménagements. Les temporaires de stationnement seul sont dans « Stationnement ».' },
  { id: 'evenements', libelle: 'Marchés, fêtes et manifestations (temporaires)', court: 'Marchés et manifestations',
    aide: 'Arrêtés temporaires dont l’objet parle d’un marché, d’une fête, d’un défilé, d’une manifestation… : le relevé ne publie que ce mot (« événement »), jamais l’objet, qui peut nommer un demandeur. Rangés ici quelles que soient leurs mesures, même sans mesure lue (simple occupation du domaine public).' },
  { id: 'permissions', libelle: 'Permissions de voirie, sans mesure de circulation', court: 'Permissions de voirie',
    aide: 'Autorisations d’occuper le domaine public ou d’y faire des travaux (raccordement, coffret, accès, échafaudage, grue…) où le relevé ne lit aucune mesure de circulation ni de stationnement : le plus souvent l’acte renvoie à un arrêté de circulation à part. Celles qui en portent une (stationnement interdit aux abords d’un échafaudage…) sont rangées selon cette mesure.' },
  { id: 'autres', libelle: 'Autres mesures', court: 'Autres',
    aide: 'Mesure lue mais d’un genre non rangé (par exemple une mesure de DiaLog d’un type nouveau).' },
  { id: 'non-lue', libelle: 'Aucune mesure lue (à confirmer)', court: 'Non lue',
    aide: 'Aucune mesure de circulation ni de stationnement lue : scan mal lu, ou acte d’une autre nature. Voir l’acte.' },
]);
export const IDS_NATURES = Object.freeze(NATURES.map(n => n.id));
export const NATURE = Object.freeze(Object.fromEntries(NATURES.map(n => [n.id, n])));

// Familles de mesures du relevé (outils/arretes/extraction.py, MESURES ; sources.py, DIALOG_MESURES).
const STATIONNEMENT = ['interdiction de stationner', 'stationnement réglementé'];
const CIRCULATION = ['sens unique / sens interdit', 'circulation interdite / fermeture', 'interdiction de tourner', 'interdiction de dépasser',
  'priorité / stop / cédez', 'piétonnisation / aire piétonne', 'circulation alternée', 'rétrécissement / restriction', 'déviation'];
// Pour un arrêté qui n'est pas temporaire et mêle plusieurs mesures, la PREMIÈRE trouvée dans cet ordre l'emporte :
//  - l'aire piétonne d'abord : elle règle l'accès, et son tonnage ou sa vitesse n'en sont que les conditions (livraisons,
//    zone de rencontre) ;
//  - puis le tonnage : « circulation interdite aux véhicules de plus de 3,5 t » est lu aussi comme une fermeture ;
//  - puis la vitesse, puis les autres mesures de circulation, enfin le stationnement.
export const PRIORITE = Object.freeze([
  ['piétonnisation / aire piétonne', 'circulation'],
  ['poids lourds / tonnage', 'poids'],
  ['gabarit (hauteur, largeur, longueur)', 'poids'],
  ['limitation de vitesse', 'vitesse'],
  ...CIRCULATION.filter(m => m !== 'piétonnisation / aire piétonne').map(m => [m, 'circulation']),
  ...STATIONNEMENT.map(m => [m, 'stationnement']),
]);

// Un tonnage lu dans le TEXTE d'un acte qui ne cite que du stationnement est une condition du stationnement (« livraisons
// des véhicules de moins de 3,5 t », « stationnement interdit aux poids lourds ») : une interdiction de circuler par tonnage
// s'écrit « circulation interdite aux véhicules de plus de … » et ajoute la fermeture. Dans DiaLog au contraire, le
// tonnage vient toujours d'une restriction « Circulation interdite » (outils/arretes/releve.py, depuis_dialog).
const queStationnement = (a, m) => m.some(x => STATIONNEMENT.includes(x))
  && m.every(x => STATIONNEMENT.includes(x) || (x === 'poids lourds / tonnage' && a.source !== 'dialog'));

// La nature d'un arrêté (après les confirmations de l'agent : un type corrigé peut la changer).
//  0. temporaire dont le cadre lu est « événement » (marché, fête, défilé, manifestation…) → « evenements », quelles
//     que soient ses mesures (relecture du 15/12/2026 : 26.DST.982, prolongation des horaires d'un marché) ;
//  1. aucune mesure lue → « permissions » si le cadre lu est « permission de voirie » (relecture du 15/12/2026 : à
//     Meyreuil, la plupart des arrêtés « sans mesure » sont des permissions de raccordement qui n'en portent pas), sinon
//     « non-lue » ;
//  2. stationnement seul (permanent, temporaire ou type non lu ; tonnage compris, voir plus haut) → « stationnement » ;
//  3. temporaire → « chantiers » ;
//  4. sinon la première mesure trouvée dans PRIORITE ; une mesure inconnue seule → « autres ».
export const CADRE_EVENEMENT = 'événement', CADRE_PERMISSION = 'permission de voirie';
export function natureDe(a) {
  const m = (a?.mesures || []).filter(x => typeof x === 'string' && x.trim());
  if (a?.type === 'temporaire' && a.cadre === CADRE_EVENEMENT) return 'evenements';
  if (!m.length) return a?.cadre === CADRE_PERMISSION ? 'permissions' : 'non-lue';
  if (queStationnement(a, m)) return 'stationnement';
  if (a.type === 'temporaire') return 'chantiers';
  for (const [x, g] of PRIORITE) if (m.includes(x)) return g;
  return 'autres';
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Le filtre dans l'adresse
// ---------------------------------------------------------------------------------------------------------------
const INSEE = /^\d[\dAB]\d{3}$/;
// « #insee=84089&natures=stationnement,vitesse » → { insee: '84089', natures: Set {…} }.
// natures : null quand toutes sont affichées (paramètre absent, illisible, ou toutes citées) ; Set vide pour « aucune ».
// Une nature inconnue est ignorée ; un code INSEE mal formé aussi.
export function lireAdresse(hash) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const insee = (p.get('insee') || '').trim().toUpperCase();
  const r = { insee: INSEE.test(insee) ? insee : null, natures: null };
  if (p.has('natures')) {
    const brut = (p.get('natures') || '').trim().toLowerCase();
    if (brut === 'aucune') r.natures = new Set();
    else {
      const s = new Set(brut.split(',').map(x => x.trim()).filter(x => IDS_NATURES.includes(x)));
      if (s.size && s.size < IDS_NATURES.length) r.natures = s;
    }
  }
  return r;
}
// L'inverse : natures dans l'ordre des cases ; rien quand toutes sont cochées ; « aucune » quand aucune ne l'est.
// arrete (passe mobile, lot 2) : l'identifiant de l'arrêté dont la fiche est ouverte, en dernier.
// reseau (18/12/2026) : le SIRET d'un réseau relevé (DIR, département, préfecture : vue « par réseau ») ; il remplace la
// commune quand les deux sont donnés.
export function ecrireAdresse({ insee = null, natures = null, arrete = null, reseau = null } = {}) {
  const parts = [];
  if (reseau && SIRET.test(String(reseau))) parts.push(`reseau=${reseau}`);
  else if (insee && INSEE.test(String(insee))) parts.push(`insee=${insee}`);
  if (natures && IDS_NATURES.some(id => !natures.has(id))) {
    const l = IDS_NATURES.filter(id => natures.has(id));
    parts.push(`natures=${l.length ? l.join(',') : 'aucune'}`);
  }
  if (arrete && ID_ARRETE.test(String(arrete))) parts.push(`arrete=${encodeURIComponent(arrete)}`);
  return parts.length ? `#${parts.join('&')}` : '';
}
// La fiche ouverte (passe mobile, lot 2) : « #insee=84089&arrete=docman-3652 » → 'docman-3652' ; null si absente ou mal
// formée (lettres, chiffres, « . _ : - », 100 signes au plus : les identifiants du relevé, docman-…, pagepdf-…, dialog-…).
// À part de lireAdresse, dont la forme { insee, natures } ne change pas.
const ID_ARRETE = /^[A-Za-z0-9._:-]{1,100}$/;
// Le réseau demandé par l'adresse (vue « par réseau », 18/12/2026) : « #reseau=22730001900014 » → '22730001900014' ;
// null si absent ou mal formé (14 chiffres : le SIRET de l'organisation dans DiaLog). À part de lireAdresse, comme lireArrete.
const SIRET = /^\d{14}$/;
export function lireReseau(hash) {
  const v = (new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('reseau') || '').trim();
  return SIRET.test(v) ? v : null;
}
export function lireArrete(hash) {
  const v = (new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('arrete') || '').trim();
  return ID_ARRETE.test(v) ? v : null;
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Le trait d'une voie sur la carte
// ---------------------------------------------------------------------------------------------------------------
// Le relevé ne publie que la voie citée (jamais de n° de maison) ; sa portée « voie » est aussi la valeur par défaut
// quand aucun n° n'est lu : elle ne certifie pas que toute la voie est visée. On ne trace donc jamais une portion
// inventée ; on dessine plus FIN ce qui ne couvre peut-être qu'une partie de la ligne tracée :
//  - « plein » : emprise exacte (voie venue de DiaLog), ou voie courte (≤ SEUIL_VOIE_LONGUE_M) visée sans n° ;
//  - « fin »   : voie longue (une mesure sur 100 m d'une départementale de 6 km la colorait toute), ou voie dont tous
//                les arrêtés affichés sont ponctuels ou sur une portion (« au droit du n° … », n° non publié).
export const SEUIL_VOIE_LONGUE_M = 1000;

// Les arrêtés que vise un signalement. R2 cite d'abord l'arrêté abrogé, puis ceux qui l'abrogent : ces derniers sont valables,
// ils ne sont pas à retirer du site.
export const arretesVises = s => (s.regle === 'R2' ? s.ids.slice(0, 1) : s.ids);

// « 30 km/h ; 3,5 t ; sens double » : les valeurs d'un arrêté, pour le tableur.
export const valeursDites = a => [['vitesse_kmh', v => `${v} km/h`], ['tonnage_t', v => `${v} t`], ['sens', v => `sens ${v}`]]
  .flatMap(([k, dire]) => (a.valeurs?.[k] || []).map(v => dire(String(v).replace('.', ',')))).join(' ; ');
const R_TERRE = 6371008.8;
const rad = x => x * Math.PI / 180;
function troncon(c) {
  let s = 0;
  for (let i = 1; i < (c || []).length; i++) {
    const [x1, y1] = c[i - 1], [x2, y2] = c[i];
    const h = Math.sin(rad(y2 - y1) / 2) ** 2 + Math.cos(rad(y1)) * Math.cos(rad(y2)) * Math.sin(rad(x2 - x1) / 2) ** 2;
    s += 2 * R_TERRE * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return s;
}
// Longueur d'une géométrie GeoJSON en mètres (WGS84) ; un point ou une géométrie absente : 0.
export function longueurM(g) {
  if (!g) return 0;
  if (g.type === 'LineString') return troncon(g.coordinates);
  if (g.type === 'MultiLineString') return (g.coordinates || []).reduce((s, c) => s + troncon(c), 0);
  if (g.type === 'GeometryCollection') return (g.geometries || []).reduce((s, x) => s + longueurM(x), 0);
  return 0;
}
// voie : l'entrée de doc.voies ; portees : la portée de chaque arrêté affiché sur la voie ; longueur : en mètres.
export function traitVoie(voie, portees, longueur) {
  if (voie?.rattachement === 'DiaLog' || voie?.rattachement === 'PR (BD TOPO)') return 'plein';   // emprise exacte, ou tronçon placé par ses PR
  if (portees.length && portees.every(p => p === 'emplacement' || p === 'portion')) return 'fin';
  if (longueur > SEUIL_VOIE_LONGUE_M) return 'fin';
  return 'plein';
}
