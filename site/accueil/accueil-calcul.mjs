// InfraCarto — page d'accueil : la liste des entrées, la recherche d'une collectivité ou d'un réseau, les nombres et les
// adresses.
// Fonctions pures, sans page ni réseau : essayées par outils/essais-accueil.mjs. L'affichage est dans accueil.mjs.
import { DEPARTEMENTS, OLD_SOUMIS, OLD_PARTIEL } from './donnees/listes.mjs';

export { DEPARTEMENTS, OLD_SOUMIS, OLD_PARTIEL };

// ═════════ Ce que le site offre : la seule liste des entrées ═════════
// La ligne « Matériel de balisage » : vrai quand site/modules/materiel/ est livré (comparé par les essais).
export const MATERIEL_EN_SERVICE = true;
// La ligne « Mouvements de terrain », outil à l'essai : passer à false la retire de l'accueil.
export const TERRAIN_EN_SERVICE = true;

// « cles » : objets du fichier donnees/communes/<dep>.json ; « moins » : règles de priorité notées au carrefour, sans panneau
// décrit ; « bref » : son nom dans la ligne de notre relevé ; « sansNombre » : OpenStreetMap compte des tronçons de voie, pas des ouvrages ; « releve » : couche de l'inventaire.
export const OBJETS = [
  { id: 'signalisation_horizontale', nom: 'Passages piétons et ralentisseurs', court: 'passages piétons', cles: ['passages', 'ralentisseurs'], releve: 'passages piétons', bref: 'passages piétons' },
  { id: 'arbres', nom: 'Arbres et espaces verts', court: 'arbres', cles: ['arbres'], releve: 'arbres au bord des voies', bref: 'arbres' },
  { id: 'candelabres', nom: 'Éclairage public', court: 'éclairage public', cles: ['candelabres'], releve: 'candélabres', bref: 'candélabres' },
  { id: 'panneaux', nom: 'Panneaux et feux', court: 'panneaux et feux', cles: ['panneaux', 'feux'], moins: 'panneaux_carrefours', releve: 'panneaux de police', bref: 'panneaux' },
  { id: 'ponts', nom: 'Ponts et passerelles', court: 'ponts', cles: ['ponts'], sansNombre: true },
  { id: 'poubelles_bancs', nom: 'Bancs et corbeilles', court: 'bancs et corbeilles', cles: ['bancs'] },
  { id: 'bouches_incendie', nom: 'Bouches et poteaux d’incendie', court: 'poteaux d’incendie', cles: ['incendie'] },
  { id: 'grilles_avaloirs', nom: 'Avaloirs et regards', court: 'avaloirs', cles: ['avaloirs'] },
];
export const AUTRES_DONNEES = [
  { id: 'defibrillateurs', nom: 'Défibrillateurs déclarés' },
  { id: 'plans_risques', nom: 'Risques naturels et industriels' },
  { id: 'urbanisme', nom: 'Urbanisme : PLU, servitudes' },
];
// Un réseau routier n'a pas les priorités d'une commune : ses données, dans cet ordre, et celles-là seulement.
const ROUTES_DE_L_ETAT = ['ponts', 'panneaux', 'plans_risques', 'grilles_avaloirs', 'candelabres', 'arbres', 'signalisation_horizontale', 'bouches_incendie', 'urbanisme'];
export const DONNEES_RESEAU = { dir: ROUTES_DE_L_ETAT, region: ROUTES_DE_L_ETAT, autoroute: ['ponts', 'panneaux', 'plans_risques', 'candelabres', 'grilles_avaloirs', 'arbres', 'urbanisme'] };
// « n » : compté dans les tableaux de la page, jamais écrit ici.
export const DOCUMENTATION = [
  { id: 'guide', nom: 'Guides et textes officiels', n: (t) => t.GUIDES_LIBRARY.length },
  { id: 'parcours', nom: 'Parcours « Je dois… »', n: (t) => t.PARCOURS.length },
  { id: 'echeance', nom: 'Échéances réglementaires', n: (t) => t.ECHEANCES.length },
  { id: 'calendrier', nom: 'Calendrier d’entretien, mois par mois', n: (t) => t.CALENDRIER.length },
  { id: 'modele', nom: 'Modèles de documents', n: (t) => t.MODELES.length },
  { id: 'memo', nom: 'Mémos d’entretien', n: (t) => Object.keys(t.MEMOS_ENTRETIEN).length },
  { id: 'diagnostic', nom: 'Autodiagnostic, en questions', n: (t) => t.DIAGNOSTIC.reduce((s, x) => s + x.questions.length, 0) },
  { id: 'glossaire', nom: 'Glossaire des sigles', n: (t) => t.GLOSSAIRE.length },
  { id: 'innovation', nom: 'Innovations', n: (t) => t.INNOVATIONS.length },
];
export const MODELES_ARRETES = 21;                 // modules/publication-arretes/js/modeles.mjs (comparé par les essais)
export const OLD_RESEAUX = ['dir-mediterranee'];   // réseaux déjà calculés en entier : modules/debroussaillement/reseau/donnees/ (comparé par les essais)

/** Un compte par rubrique ; un tableau absent donne null (la ligne s'affiche alors sans nombre). */
export function compterDocumentation(tableaux) {
  return Object.fromEntries(DOCUMENTATION.map((d) => { try { return [d.id, d.n(tableaux)]; } catch { return [d.id, null]; } }));
}

// ═════════ Mots et codes ═════════
export const TYPES = ['commune', 'epci', 'syndicat', 'departement', 'dir', 'autoroute', 'region'];
export const LIBELLES = { commune: 'Commune', epci: 'Intercommunalité', syndicat: 'Syndicat', departement: 'Département', dir: 'Routes de l’État', autoroute: 'Autoroutes', region: 'Région' };
export const estReseau = (c) => ['dir', 'autoroute', 'region'].includes(c.type);
export const PARTOUT = { type: 'tout', code: '', nom: 'Partout en France' };
export const INSEE = /^(\d{5}|2[AB]\d{3})$/;

export const plier = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim()
  .replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte');
export const nombreFr = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const depDe = (insee) => (/^9[78]/.test(insee) ? insee.slice(0, 3) : insee.slice(0, 2));
export const estArrondissement = (insee) => /^(6938[1-9]|132(0[1-9]|1[0-6])|751(0[1-9]|1\d|20))$/.test(insee);
export const aLa = (nom) => (/^Les\s/.test(nom) ? `aux ${nom.slice(4)}` : /^Le\s/.test(nom) ? `au ${nom.slice(3)}` : `à ${nom}`);
export function dateFr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${+m[3]}${+m[3] === 1 ? 'er' : ''} ${['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][+m[2] - 1]} ${m[1]}` : '';
}
const nomDep = (dep) => (DEPARTEMENTS[dep] ? `${DEPARTEMENTS[dep]} (${dep})` : `(${dep})`);

// ═════════ Adresses de l'accueil ═════════
export const adresseDe = (c) => (c.type === 'tout' ? '#tout' : c.code ? `#${c.type}=${c.code}` : '');
/** « #commune=84089 » → { type, code } ; « #tout » → { type: 'tout' } ; null pour toute autre adresse. */
export function lireAdresse(hash) {
  if (hash === '#tout') return { type: 'tout', code: '' };
  const m = /^#([a-z]+)=([\w-]{1,40})$/.exec(String(hash || ''));
  return m && TYPES.includes(m[1]) ? { type: m[1], code: m[2] } : null;
}

// ═════════ Chercher une collectivité ou un réseau ═════════
const DIR = ['Atlantique', 'Centre-Est', 'Centre-Ouest', 'Est', 'Île-de-France', 'Massif central', 'Méditerranée', 'Nord', 'Nord-Ouest', 'Ouest', 'Sud-Ouest'];
/** Ce que la recherche compare : le nom sans accents, sans son article, et les autres noms (« alias »). */
function fiche(type, code, nom, poids, { alias = [], mots = '', ...autres } = {}) {
  let p = plier(nom);
  if (type === 'epci') p += p.startsWith('communaute de communes') ? ' cc interco' : p.startsWith('communaute d agglo') ? ' ca agglo interco' : p.startsWith('communaute urbaine') ? ' cu interco' : ' metropole interco';
  alias = alias.map(plier).filter(Boolean);
  if (mots || alias.length) p += ` ${[plier(mots), ...alias].join(' ')}`;
  return { type, code, nom, poids, p, sans: p.replace(/^(le|la|les|l) /, ''), exact: plier(nom), alias, ...autres };
}
/** Numéro de route tapé : « A50 », « autoroute 50 » → A50 ; « RN 113 », « nationale 113 » → N113 ; « RD 973 » → D973 ; null sinon. */
export function routeDe(texte) {
  const t = String(texte ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s.-]+/g, ' ').trim();
  const m = /^(autoroute a?|(?:route )?nationale (?:r?n)?|(?:route )?departementale (?:r?d)?|a|r?n|r?d) ?0*(\d{1,4}) ?([a-z]?)$/.exec(t);
  if (!m) return null;
  const sorte = m[1].replace(/^route /, '').replace(/^r/, '')[0].toUpperCase();         // A, N ou D
  return sorte + m[2] + m[3].toUpperCase();
}
export const routeDite = (r) => (r[0] === 'A' ? `l’${r}` : `la ${r}`);
const chiffre = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : null);
const textes = (x) => (Array.isArray(x) ? x : []).filter((y) => typeof y === 'string' && y.trim());
/**
 * donnees/reseaux.json : { attribution, reseaux: [{ type, id, nom, nomLong, alias, routes, km, communes, departements, reseauArretes }] }.
 * Types : dir (« dir-… », et les services de l'État outre-mer), autoroute, region (nationales confiées à une région) ont leur encart ;
 * departement (un ou deux départements : Corse, Alsace) et metropole (« metropole-<siren> ») complètent des fiches déjà connues.
 * Un nombre absent ou nul n'est pas affiché. « objets » (facultatif, mêmes clés que donnees/communes/) et « objetsDate » :
 * points publics comptés le long des routes du réseau ; ils se posent alors sur les lignes de Données. « ponts » (départements) :
 * { code: nombre de ponts qui portent ses routes }.
 */
export const lireReseaux = (json) => (Array.isArray(json?.reseaux) ? json.reseaux : [])
  .filter((x) => x && ['dir', 'departement', 'autoroute', 'region', 'metropole'].includes(x.type) && /^[\w-]{1,40}$/.test(String(x.id || '')) && typeof x.nom === 'string' && x.nom.trim())
  .map((x) => ({ type: x.type, id: x.id, nom: x.nom, nomLong: typeof x.nomLong === 'string' ? x.nomLong : '', alias: textes(x.alias), routes: textes(x.routes).map((y) => routeDe(y) || y), km: chiffre(x.km), communes: chiffre(x.communes),
    departements: textes(x.departements), reseauArretes: /^\d{14}$/.test(String(x.reseauArretes || '')) ? String(x.reseauArretes) : null, objets: x.objets && typeof x.objets === 'object' ? x.objets : null, peu: x.peu && typeof x.peu === 'object' ? x.peu : {}, objetsDate: x.objetsDate || null, ponts: x.ponts && typeof x.ponts === 'object' ? x.ponts : null }));
/** La fiche d'un département, d'une DIR (« mediterranee » vaut « dir-mediterranee »), d'une société d'autoroute ou d'une région. */
export const reseauDe = (reseaux, c) => reseaux.find((x) => x.type === c.type && (c.type === 'departement' ? x.departements.includes(c.code) : x.id === c.code || (c.type === 'dir' && x.id === `dir-${c.code}`))) || null;
const ordre = (n) => Math.min(9, Math.floor(Math.log2((n || 0) + 1) / 2));
/** Départements et DIR (écrits ici, complétés par donnees/reseaux.json), sociétés d'autoroute, puis intercommunalités et syndicats
    (donnees/collectivites.txt). Un fichier manquant (« '' », []) n'ôte que ce qu'il apporte. */
export function lireCollectivites(texte, reseaux = []) {
  const dirs = reseaux.filter((x) => x.type === 'dir'), aliasDe = (dep) => {
    const x = reseauDe(reseaux, { type: 'departement', code: dep });              // fiche de deux départements : son nom vaut pour chacun, pas leurs numéros
    return !x ? [] : x.departements.length === 1 ? x.alias : [x.nom, x.nomLong, ...x.alias.filter((a) => !/\d/.test(a) && !Object.values(DEPARTEMENTS).includes(a))];
  }, metropole = (siren) => reseaux.find((x) => x.type === 'metropole' && x.id === `metropole-${siren}`)?.alias, plus = (x) => ({ alias: x.alias, mots: x.nomLong, routes: x.routes, departements: x.departements });
  return [
    ...Object.entries(DEPARTEMENTS).map(([dep, nom]) => fiche('departement', dep, nom, 5, { alias: [dep, `cd${dep}`, `cd ${dep}`, `cg${dep}`, ...aliasDe(dep)] })),
    ...(dirs.length ? dirs.map((x) => fiche('dir', x.id, x.nom, 5, plus(x)))
      : DIR.map((n) => fiche('dir', `dir-${plier(n).replace(/ /g, '-')}`, `DIR ${n}`, 5, { alias: [`dir${plier(n).slice(0, 3)}`], mots: `Direction interdépartementale des routes ${n}` }))),
    ...reseaux.filter((x) => x.type === 'autoroute').map((x) => fiche('autoroute', x.id, x.nom, 5, { ...plus(x), mots: `${x.nomLong} autoroute autoroutes societe` })),
    ...reseaux.filter((x) => x.type === 'region').map((x) => fiche('region', x.id, x.nom, 5, plus(x))),
    ...String(texte || '').split('\n').filter(Boolean).map((l) => { const [type, code, nom, n, dossier] = l.split('\t'); return fiche(type, code, nom, ordre(+n), { dossier, alias: metropole(code) }); }),
  ];
}
/** Fichier de secours donnees/communes.txt : sans les codes postaux. */
export const lireCommunes = (texte) => String(texte).split('\n').filter(Boolean).map((l) => { const [code, nom, poids] = l.split('\t'); return fiche('commune', code, nom, +poids); });
/** Réponse de geo.api.gouv.fr ; les entrées incomplètes sont écartées. */
export const communesDuService = (json) => (Array.isArray(json) ? json : []).filter((c) => c && typeof c.nom === 'string' && INSEE.test(String(c.code || '')))
  .map((c) => fiche('commune', String(c.code), c.nom, ordre(c.population)));

const DEBUT_COMMUNE = /^(mairie|ville|commune|village) (de la |de l |de |du |des |d )?/;
/** Adresse de la recherche des communes ; null si le texte est trop court. Un code à 5 signes : code postal, puis code INSEE. */
export function urlCommunes(texte, parInsee = false) {
  if (routeDe(texte) || /^\s*(c[dg]\s*)?(\d{1,4}|2[ab])\s*$/i.test(String(texte ?? ''))) return null;   // numéro de route ou de département
  const t = String(texte ?? '').trim(), code = /^(\d{5}|2[ab]\d{3})$/i.test(t), q = code ? t.toUpperCase() : plier(t).replace(DEBUT_COMMUNE, '');
  if (q.length < 2) return null;
  const champ = !code ? 'nom' : parInsee || !/^\d{5}$/.test(q) ? 'code' : 'codePostal';
  return `https://geo.api.gouv.fr/communes?${champ}=${encodeURIComponent(q)}&fields=nom,code,codeDepartement,population&boost=population&limit=${code ? 60 : 30}`;
}
export const estUnCode = (texte) => /^(\d{5}|2[ab]\d{3})$/i.test(String(texte ?? '').trim());

const VIDES = new Set('de du des d l la le les et a au aux mairie ville commune village conseil general departemental departement direction interdepartementale routes'.split(' '));
const parOrdre = (a, b) => a.score - b.score || b.poids - a.poids || a.nom.localeCompare(b.nom, 'fr');
/** Les propositions, la meilleure d'abord : 6 au plus, sauf homonymes, tous montrés. Un numéro de route donne ceux qui la gèrent. */
export function chercher(liste, texte) {
  if (estUnCode(texte)) return liste.filter((x) => x.type === 'commune').sort((a, b) => b.poids - a.poids || a.nom.localeCompare(b.nom, 'fr')).map((x) => ({ ...x, score: 0 }));
  const q = plier(texte), route = routeDe(texte);
  if (q.length < 2) return [];
  if (route) return liste.filter((x) => estReseau(x) && x.routes?.includes(route)).map((x) => ({ ...x, score: 0, par: 'route' })).sort(parOrdre);
  if (/^(dir|direction( interdepartementale( des( routes)?)?)?)$/.test(q)) return liste.filter((x) => x.type === 'dir').map((x) => ({ ...x, score: x.p.startsWith('dir ') ? 0 : 0.1, par: 'alias' })).sort(parOrdre);
  const propre = q.replace(DEBUT_COMMUNE, ''), dep = /^(conseil general|(conseil )?departement(al)?)( |$)/.test(q);
  const pleins = q.split(' ').filter((m) => !VIDES.has(m)), mots = pleins.length ? pleins : q.split(' ');
  const trouves = [];
  for (const x of liste) {
    if (dep && x.type !== 'departement') continue;
    let s, par;
    if (x.exact === propre || x.sans === propre) s = x.type === 'commune' ? 0 : 0.5;
    else if (x.alias.includes(q) || (dep && x.code.toLowerCase() === pleins.join(' '))) { s = 0.6; par = 'alias'; }
    else if (x.p.startsWith(propre) || x.sans.startsWith(propre)) s = 1;
    else if (x.alias.some((a) => a.startsWith(q))) { s = 1; par = 'alias'; }
    else if (mots.every((m) => ` ${x.p}`.includes(` ${m}`))) s = x.type === 'commune' ? 3 : 2;
    else continue;
    trouves.push({ ...x, score: s, ...(par ? { par } : {}) });
  }
  // « Vaucluse » : le département passe avant le village du Doubs qui porte le même nom (« Paris » reste d'abord la ville).
  if (trouves.some((x) => x.score === 0.5 && x.type === 'departement')) for (const x of trouves) if (x.score === 0 && x.poids < 6) x.score = 0.7;
  trouves.sort(parOrdre);
  const homonymes = trouves.filter((x) => x.score === 0 || x.score === 0.7).length, max = Math.max(6, homonymes), tete = trouves.slice(0, max);
  if (tete.length === max && homonymes < max && tete.every((x) => x.type === 'commune')) { const autre = trouves.find((x) => x.type !== 'commune'); if (autre) tete[max - 1] = autre; }   // « aix » montre aussi la métropole
  return tete;
}
/** Ceux entre lesquels l'agent doit choisir lui-même : communes de même nom ou de même code postal, réseaux qui gèrent la même route
    (« A50 ») ou portent le même autre nom (« Vinci »). */
export function homonymes(propositions, texte) {
  const [x] = propositions;
  const memes = !x ? [] : x.par ? propositions.filter((y) => y.par === x.par && Math.abs(y.score - x.score) < 0.2)
    : x.type === 'commune' && x.score === 0 ? propositions.filter((y) => y.type === 'commune' && y.score === 0 && (estUnCode(texte) || y.exact === x.exact)) : [];
  return memes.length > 1 ? memes : [];
}
/** Ce que l'accueil dit quand il faut choisir. */
export const aChoisir = (memes, texte) => (memes[0].par === 'route' ? `Plusieurs services gèrent ${routeDite(routeDe(texte))}\u00a0: choisissez le vôtre dans la liste.`
  : memes[0].par ? `Plusieurs réponses pour «\u00a0${texte}\u00a0»\u00a0: choisissez la vôtre dans la liste.`
    : estUnCode(texte) ? `Plusieurs communes ont le code postal ${texte}\u00a0: choisissez la vôtre dans la liste.` : `Plusieurs communes s'appellent ${memes[0].nom}\u00a0: choisissez la vôtre dans la liste.`);
/** Rien trouvé. */
export function introuvable(texte) {
  const r = routeDe(texte);
  return !r ? `Nous ne trouvons pas «\u00a0${texte}\u00a0». Vérifiez l'orthographe ou tapez le code postal.`
    : r[0] === 'D' ? 'Une route départementale est gérée par le département\u00a0: tapez son nom ou son numéro.' : `Nous ne savons pas qui gère ${routeDite(r)}. Tapez le nom de votre service ou de votre commune.`;
}
/** Champ touché et vide : un exemple de chaque sorte, pour que chacun voie qu'il y a sa place. Ceux qui manquent à la liste sont sautés. */
export const exemples = (l) => [{ type: 'commune', code: '84089', nom: 'Pertuis' }, ...[['departement', '13'], ['dir', 'dir-mediterranee'], ['autoroute', 'escota']].map(([type, code]) => l.find((x) => x.type === type && x.code === code))]
  .filter(Boolean).map((x) => ({ ...x, exemple: true }));
/** Nom inconnu : deux communes au plus, à deux lettres près. */
export function ressemblants(liste, texte) {
  const q = plier(texte), r = [];
  if (q.length < 4) return [];
  for (const x of liste) {
    if (x.type !== 'commune' || Math.abs(x.sans.length - q.length) > 2 || x.sans[0] !== q[0]) continue;
    let av = [...Array(q.length + 1).keys()];
    for (let i = 1; i <= x.sans.length; i++) { const c = [i]; for (let j = 1; j <= q.length; j++) c[j] = Math.min(av[j] + 1, c[j - 1] + 1, av[j - 1] + (x.sans[i - 1] !== q[j - 1])); av = c; }
    if (av[q.length] <= 2) r.push([av[q.length], x]);
  }
  return r.sort((a, b) => a[0] - b[0] || b[1].poids - a[1].poids).slice(0, 2).map(([, x]) => x);
}
/** La sorte : une concession sans autoroute (un pont) n'est pas dite « Autoroutes ». */
const sorte = (x, routes = x.routes) => (x.type === 'autoroute' && routes?.length && !routes.some((r) => r[0] === 'A') ? 'Routes concédées' : LIBELLES[x.type]);
/** À droite d'une proposition : le département d'une commune, la sorte des autres. */
export const precision = (x) => (x.type === 'commune' && !x.exemple ? nomDep(depDe(x.code)) : sorte(x));

// ═════════ Nombres ═════════
export const compter = (osm, o) => (osm ? o.cles.reduce((s, k) => s + (osm[k] || 0), 0) - (o.moins ? osm[o.moins] || 0 : 0) : null);
/** Communes membres d'un territoire, d'après donnees/territoires/<dossier>.json (arrondissements exclus). */
export function membres(fichier, c) {
  const codes = c.type === 'departement' ? Object.keys(fichier.communes).filter((i) => depDe(i) === c.code) : (c.type === 'epci' ? fichier.epci : fichier.syndicats)[c.code] || [];
  return Object.fromEntries(codes.filter((i) => !estArrondissement(i)).map((i) => [i, fichier.communes[i]]));
}
/** Somme des communes membres. « fichiers » : ceux des départements concernés, réunis. */
export function additionner(communes, fichiers) {
  const osm = {}, par = {};
  for (const i of Object.keys(communes)) if (fichiers[i]) { par[i] = fichiers[i].osm; for (const [k, n] of Object.entries(fichiers[i].osm)) osm[k] = (osm[k] || 0) + n; }
  return { osm, par };
}

// ═════════ Les trois groupes ═════════
const DONNEES = '#pilier-donnees/', DOCS = '#pilier-ressources/', MODULES = 'modules/';

/**
 * Tout ce que l'encart montre. L'affichage, le grand nombre et les comptes de la barre sortent de là.
 *   ici            { type, code, nom }
 *   reseau         la fiche de donnees/reseaux.json (DIR, société d'autoroute, département), ou null
 *   traversees     { insee: nom } des communes que traverse un réseau (donnees/reseaux/<id>.json), ou null
 *   releve         { osm, date, communes?, par? } ou null (nombres absents : les lignes restent)
 *   arretes        indexArretes(…) : les index du module Arrêtés, ou null
 *   inventaires    { insee: { nom, total, couches: [[couche, n]] } }
 *   mode           ouverte | reel | demonstration
 *   infratrafic    (insee ou null) → vrai si InfraTrafic s'ouvre pour cette commune (null : pas une commune)
 *   documentation  compterDocumentation(…)
 */
export function entrees({ ici, reseau = null, traversees = null, releve = null, arretes = null, inventaires = {}, mode = 'ouverte', infratrafic = () => true, documentation = {}, materiel = MATERIEL_EN_SERVICE, terrain = TERRAIN_EN_SERVICE }) {
  const commune = ici.type === 'commune' && ici.code ? ici.code : null, membresDe = releve?.communes || null, aChoisirDans = membresDe || (estReseau(ici) ? traversees : null), choix = !!aChoisirDans;
  const inventaire = commune ? inventaires[commune] : null, exemple = Object.entries(inventaires)[0], releveIci = new Map(inventaire?.couches || []);
  const enPartie = !!(exemple && membresDe?.[exemple[0]]), pasEncore = [];             // la commune déjà relevée est dans ce territoire

  // 1. Données : les objets comptés, du plus grand nombre au plus petit ; ceux qui n'ont pas de nombre ; notre relevé, en plus.
  // Pour un réseau : sa liste à lui, dans son ordre.
  const rang = DONNEES_RESEAU[ici.type], retenu = (x) => !rang || rang.includes(x.id);
  const objets = OBJETS.filter(retenu).map((o) => {
    const vu = releve ? compter(releve.osm, o) : null, r = o.releve && releveIci.get(o.releve);
    return { ...o, vu, n: o.sansNombre ? null : vu, href: DONNEES + o.id, choix, releveIci: !!r, ...(estReseau(ici) && releve && reseau?.objets ? leLongDesRoutes(o, reseau) : {}), ...(o.id === 'ponts' && ici.type === 'departement' ? pontsDuDepartement(ici.code, reseau) : {}), ...(o.id === 'ponts' && ici.type === 'epci' ? { detail: SANS_GESTIONNAIRE } : {}) };
  });
  const vides = objets.filter((o) => o.vu === 0 && !o.releveIci), comptes = objets.filter((o) => o.vu !== 0 || o.releveIci).map((o) => (o.n === 0 ? { ...o, n: null } : o));
  if (releve) comptes.sort((a, b) => (b.n ?? -1) - (a.n ?? -1));
  const donnees = [...comptes, ...AUTRES_DONNEES.filter(retenu).map((d) => ({ ...d, n: null, href: DONNEES + d.id, choix }))];
  if (rang) donnees.sort((a, b) => rang.indexOf(a.id) - rang.indexOf(b.id));
  if (inventaire) donnees.push({ id: 'inventaire', phare: true, nom: 'En plus : l’inventaire InfraCarto',
    detail: [...releveIci].sort((a, b) => b[1] - a[1]).map(([couche, n]) => `${nombreFr(n)}\u00a0${OBJETS.find((o) => o.releve === couche)?.bref || couche}`).join(', '), n: inventaire.total, href: '#mon-acces', inscription: true });   // les deux fichiers, en haut de l'écran
  else if (exemple && ici.type !== 'tout') pasEncore.push({ ...(enPartie ? { texte: `L’inventaire de la voirie relevé par InfraCarto : déjà ${aLa(exemple[1].nom)}, pas encore dans vos autres communes. `, lien: 'Voir l’inventaire' }
    : { texte: `L’inventaire de la voirie relevé par InfraCarto : la commune de ${exemple[1].nom} seulement, pour l’instant. `, lien: 'Voir l’exemple' }), href: `${DONNEES}inventaire/${exemple[0]}` });

  // 2. Documentation
  const docs = DOCUMENTATION.map((d) => ({ id: d.id, nom: d.nom, n: documentation[d.id] ?? null, href: DOCS + d.id }));

  // 3. Applications
  const parInsee = (chemin) => ({ href: MODULES + chemin + (commune ? commune : ''), choix, lien: (i) => MODULES + chemin + i });
  const nue = (l, base) => (commune ? l : { ...l, href: MODULES + base });       // sans commune connue : l'outil, sans réglage
  // Le parcours « Mairie » pour les communes, « Service routier » (arrêté du préfet) pour une DIR. Ses visas et sa signature sont ceux d'une
  // DIR (décret de 2006, délégation de signature) : ils seraient faux pour une société d'autoroute, qui n'a pas la ligne.
  // Les services de l'État outre-mer et les régions ne sont pas des DIR : pas de ligne non plus.
  const redaction = ['departement', 'autoroute', 'region'].includes(ici.type) || (ici.type === 'dir' && !/^dir-/.test(reseau?.id || `dir-${ici.code}`)) ? null
    : ici.type === 'dir' ? { id: 'redaction', nom: 'Rédiger un arrêté de voirie', maquette: true, detail: 'Arrêté du préfet : itinéraire, nuits, mesures', href: `${MODULES}publication-arretes/?parcours=service` }
      : { id: 'redaction', nom: 'Rédiger un arrêté de voirie', maquette: true, detail: choix ? `Arrêté du maire : ${MODELES_ARRETES} modèles, en PDF ou en Word` : `${MODELES_ARRETES} modèles, à sortir en PDF ou en Word`, ...nue(parInsee('publication-arretes/?parcours=mairie&commune='), 'publication-arretes/') };
  if (['departement', 'region'].includes(ici.type)) pasEncore.push({ texte: `Rédiger un arrêté de voirie : les modèles sont ceux du maire et du préfet, pas encore ceux d’un${ici.type === 'region' ? 'e région' : ' département'}.` });

  const gestionnaire = { commune: 'commune', epci: 'epci', syndicat: 'epci', departement: 'departement', dir: 'etat' }[ici.type];
  const aot = ['autoroute', 'region'].includes(ici.type) ? null : { id: 'aot', nom: 'Rédiger une AOT', maquette: true, detail: ici.type === 'dir' ? 'Occuper une route nationale : l’acte de l’État' : 'Terrasse, benne, marché sur le domaine public',
    href: `${MODULES}aot/${gestionnaire ? `?gestionnaire=${gestionnaire}` : ''}${commune ? `&commune=${encodeURIComponent(ici.nom)}&insee_lieu=${commune}` : ''}` };

  const trafic = mode === 'reel' && ici.type !== 'tout' && !infratrafic(commune) ? null
    : { id: 'infratrafic', nom: 'InfraTrafic : la gêne d’un chantier', detail: 'Files d’attente prévues, meilleurs horaires', href: `${MODULES}infratrafic/${commune ? `#insee=${commune}` : ''}`, inscription: true };
  if (!trafic) pasEncore.push({ texte: 'InfraTrafic, la gêne d’un chantier : l’inscription n’est pas encore ouverte ici.' });

  const balisage = materiel ? { id: 'materiel', nom: 'Matériel de balisage à charger', detail: 'Combien de panneaux, de cônes et de lests', href: `${MODULES}materiel/` } : null;

  const deps = commune ? [depDe(commune)] : ici.type === 'departement' ? [ici.code] : membresDe ? [...new Set(Object.keys(membresDe).map(depDe))] : reseau?.departements || [];
  const soumis = deps.some((d) => OLD_SOUMIS.includes(d)), partiel = deps.some((d) => OLD_PARTIEL.includes(d));
  // Le calcul donne les surfaces de chaque gestionnaire : la DIR pour ses autoroutes et ses nationales, la société pour les siennes. Les
  // nationales confiées à une région y sont encore à l'État ou au département : pas de ligne. Réseau : ses communes des départements soumis.
  // Une DIR dont tout le réseau est calculé ouvre son écran, sans choisir de commune ; le calcul par commune y reste accessible.
  const calcule = ici.type === 'dir' && OLD_RESEAUX.find((x) => x === (reseau?.id || ici.code));
  const old = ici.type === 'region' || (deps.length && !soumis && !partiel) ? null
    : { id: 'debroussaillement', nom: 'Débroussaillement (OLD)', detail: calcule ? 'Surfaces à votre charge, par route et par PR' : estReseau(ici) && soumis ? 'Surfaces à votre charge, le long de vos routes' : !deps.length ? 'Bandes à traiter, parcelles, courriers aux riverains' : soumis ? 'Département soumis : carte, parcelles, courriers' : `${deps.length > 1 ? 'Départements soumis' : 'Département soumis'} en partie : à vérifier`,
      ...nue(parInsee('debroussaillement/#insee='), 'debroussaillement/'), ...(estReseau(ici) && choix ? { parmi: Object.keys(traversees).filter((i) => OLD_SOUMIS.includes(depDe(i)) || OLD_PARTIEL.includes(depDe(i))) } : {}),
      ...(calcule ? { href: `${MODULES}debroussaillement/reseau/#reseau=${calcule}`, choix: false } : {}) };
  if (!old && ici.type !== 'region') pasEncore.push({ texte: `Débroussaillement (OLD) : ${deps.length > 1 ? 'vos départements ne sont pas soumis' : `${nomDep(deps[0])} n’est pas soumis`} à cette obligation.` });

  const carteArretes = arretesDe(ici, commune, membresDe, arretes, reseau);
  // Liste ou communes du territoire pas encore reçues : on ne sait pas, on ne dit donc pas « pas encore relevés ».
  if (ici.type === 'autoroute') { /* ses arrêtés sont ceux du préfet : rien à promettre */ }
  else if (!carteArretes && (!arretes?.dialog || (!membresDe && ['epci', 'syndicat', 'departement'].includes(ici.type)))) pasEncore.push({ texte: 'Les arrêtés de voirie sur une carte : la liste ne répond pas pour le moment. ', lien: 'Ouvrir la carte', href: `${MODULES}arretes/` });
  else if (!carteArretes) {
    const modele = (arretes?.communes || []).find((x) => x.insee === exemple?.[0]) || arretes?.communes?.[0];
    pasEncore.push({ texte: `Vos arrêtés de voirie sur une carte : rien dans DiaLog, la base nationale, au ${jourFr(arretes.dialog.releve)}. `, ...(modele ? { lien: `Voir l’exemple de ${modele.nom}`, href: `${MODULES}arretes/#insee=${modele.insee}` } : {}) });
  }
  // Le domaine d'une autoroute concédée est à l'État, et la carte mène à une autorisation que la société ne signe pas : pas de ligne.
  const domaine = ['autoroute', 'region'].includes(ici.type) ? null : { id: 'aot-carte', nom: 'La carte de votre domaine public', maquette: true, detail: ici.type === 'dir' ? 'Routes et parcelles de l’État' : 'Voies, places et parcelles publiques', ...nue(parInsee('aot/carte.html#insee='), 'aot/carte.html') };

  // Une commune, ou toute la France : la page répond pour une commune à la fois, là où l'IGN a mesuré deux fois au laser.
  const relief = terrain && (commune || ici.type === 'tout') ? { id: 'terrain', nom: 'Mouvements de terrain', detail: 'À l’essai : le sol a-t-il changé de hauteur ?', href: `${MODULES}terrain/${commune ? `#insee=${commune}` : ''}` } : null;

  const applications = [redaction, aot, trafic, balisage, old, carteArretes, domaine, relief].filter(Boolean);
  const toutes = [...donnees, ...docs, ...applications];
  return { donnees, documentation: docs, applications, vides, pasEncore, enPartie, total: toutes.length, sansInscription: toutes.filter((x) => !x.inscription).length };
}

/** Le nombre et la carte des objets posés le long des routes d'un réseau (outils/reseaux_carte.py). Un nombre qui tromperait n'est pas donné :
    la ligne dit pourquoi, et mène à la carte des objets notés, ou à la commune quand le réseau n'a pas de carte pour cette famille. */
const SANS_CARTE = { arbres: 'Pas de total : vos arbres et ceux des voisins s’y mêlent', grilles_avaloirs: 'Pas de total : presque rien de noté le long des routes', bouches_incendie: 'Suivis par les communes et les services des eaux' };
const PRECISION = { ponts: 'Relevés par l’IGN, sans les petits ouvrages', signalisation_horizontale: 'Le nombre est celui des passages piétons' };
/** Une métropole, une communauté : l'IGN laisse sans classement la moitié environ des voies sur pont (44 à 58 % à Lille, Rennes, Toulouse et Lyon). */
const SANS_GESTIONNAIRE = 'Pas de total : l’IGN ne dit pas toujours à qui est la voie';
/** Un département : ses ponts à lui (outils/ponts_departements.py) ; ses autres nombres additionnent toutes ses communes. */
function pontsDuDepartement(code, reseau) {
  const n = reseau?.ponts?.[code];
  return n ? { vu: n, n, detail: 'Sur vos seules routes. Relevés par l’IGN, sans tous les petits ouvrages', href: `${DONNEES}ponts/departement-${code}`, choix: false } : {};
}
function leLongDesRoutes(o, { id, km, objets, peu }) {
  if (SANS_CARTE[o.id]) return { vu: null, n: null, detail: SANS_CARTE[o.id] };
  const n = o.cles.reduce((s, k) => s + (objets[k] ?? peu[k] ?? 0), 0), pauvre = o.cles.some((k) => k in peu);
  return { vu: n, n: pauvre ? null : n, detail: pauvre ? `Trop peu pour un total : ${nombreFr(n)} noté${n > 1 ? 's' : ''} pour ${nombreFr(km)}\u00a0km` : PRECISION[o.id], href: `${DONNEES}${o.id}/${id}`, choix: false };
}

/** Les deux index du module Arrêtés réunis : les communes relevées sur le site de leur mairie (donnees/index.json) et tout DiaLog
    (donnees/dialog/index.json, absent si son archive n'a pas été installée). Une commune relevée autrefois dans DiaLog suit DiaLog. */
export function indexArretes(site, dialog) {
  const d = dialog && Array.isArray(dialog.organisations) && dialog.communes ? dialog : null;
  if (!site && !d) return null;
  return { communes: (site?.communes || []).filter((x) => !d || String(x.lecteurs) !== 'dialog'), reseaux: site?.reseaux || [], dialog: d };
}
const jourFr = (iso) => String(iso || '').split('-').reverse().join('/');
/** [en vigueur, pas commencés, échus] au jour du relevé → le nombre de la ligne et ce qu'il compte. */
function nombreDialog([v, a, e], jour) {
  if (v) return { n: v, detail: `En vigueur au ${jourFr(jour)}, d’après DiaLog` };
  if (a) return { n: a, detail: `Pas encore commencés au ${jourFr(jour)}, d’après DiaLog` };
  return { n: null, detail: `Aucun en vigueur au ${jourFr(jour)}, ${nombreFr(e)} échu${e > 1 ? 's' : ''}, d’après DiaLog` };
}

/** « Vos arrêtés de voirie sur une carte » : la commune, l'organisation (intercommunalité, département, DIR) qui publie dans DiaLog, ou les
    communes d'un territoire qui en ont. */
function arretesDe(ici, commune, membresDe, index, fiche) {
  const nom = 'Vos arrêtés de voirie sur une carte', base = `${MODULES}arretes/`, communes = index?.communes || [], d = index?.dialog || null;
  if (ici.type === 'tout') return { id: 'arretes', nom: 'Arrêtés de voirie sur une carte', detail: d ? `Publiés par ${nombreFr(d.totaux.organisations)} communes et services, dans ${nombreFr(d.totaux.communes)} communes` : 'Ceux que publient les communes et les services', n: null, href: base };
  const nomDir = (x) => plier(x).replace(/^(dir|direction interdepartementale des routes) /, '');
  const le = (l) => (l || []).find((x) => (fiche?.reseauArretes && (x.siret === fiche.reseauArretes || x.alias?.includes(fiche.reseauArretes))) || (ici.type === 'departement' && x.genre === 'département' && (x.code || x.siret.slice(2, 4)) === ici.code)
    || (ici.type === 'epci' && x.genre === 'intercommunalité' && x.code === ici.code) || (ici.type === 'dir' && x.genre === 'DIR' && nomDir(x.nom) === nomDir(ici.code.replace(/^dir-/, 'dir '))));
  const org = le(d?.organisations), planning = le(index?.reseaux), siret = org?.siret || planning?.siret;
  // Pas de nombre pour un planning : c'est une archive, l'outil s'ouvre sur les seules fermetures du jour et à venir.
  if (planning?.restrictions_n) return { id: 'arretes', nom, detail: `Fermetures annoncées (archive${jourFr(planning.restrictions_releve) ? ` au ${jourFr(planning.restrictions_releve)}` : ''}) et arrêtés publiés`, n: null, href: `${base}#reseau=${siret}` };
  if (org) return { id: 'arretes', nom, ...nombreDialog(org.n, d.releve), href: `${base}#reseau=${siret}` };
  const site = (i) => communes.find((x) => x.insee === i), montres = (x) => x?.voirie ?? x?.arretes;   // ceux que l'outil montre à l'ouverture
  if (commune) {
    if (site(commune)) return { id: 'arretes', nom, detail: 'En vigueur, échus, en double : à vérifier', n: montres(site(commune)), href: `${base}#insee=${commune}` };
    return d?.communes[commune] ? { id: 'arretes', nom, ...nombreDialog(d.communes[commune], d.releve), href: `${base}#insee=${commune}` } : null;
  }
  // Un arrêté peut passer par plusieurs communes : pas de total, chaque commune a le sien.
  const parmi = Object.keys(membresDe || {}).filter((i) => site(i) || d?.communes[i]);
  if (!parmi.length) return null;
  return { id: 'arretes', nom, detail: parmi.length > 1 ? `${nombreFr(parmi.length)} de vos communes en ont sur la carte` : `Une de vos communes en a sur la carte : ${membresDe[parmi[0]]}`, n: null, href: base, choix: true, parmi,
    nombres: Object.fromEntries(parmi.map((i) => [i, montres(site(i)) || d?.communes[i]?.[0] || null])), lien: (i) => `${base}#insee=${i}` };
}

/** Les communes proposées sur la ligne d'un territoire ou d'un réseau, avec le nombre de chacune ; celles qui n'ont rien n'y sont pas. */
export function communesDeLaLigne(ligne, releve) {
  return Object.entries(releve.communes).filter(([i]) => !ligne.parmi || ligne.parmi.includes(i))
    .map(([insee, nom]) => ({ insee, nom, n: ligne.nombres ? ligne.nombres[insee] ?? null : ligne.cles && releve.par?.[insee] ? compter(releve.par[insee], ligne) : null }))
    .filter((c) => c.n !== 0).map((c) => (ligne.sansNombre ? { ...c, n: null } : c)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

/** Les mêmes, rangées par département, pour la longue liste d'un réseau : [[« Var (83) », [commune, …]], …]. */
export function parDepartement(communes) {
  const r = new Map();
  for (const c of communes) { const d = depDe(c.insee); r.set(d, [...(r.get(d) || []), c]); }
  return [...r].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, l]) => [nomDep(d), l]);
}

/** À côté de « Gratuit », après le nombre de rubriques : ce qu'il y a derrière. */
export function phrase(e) {
  const releve = e.donnees.find((x) => x.id === 'inventaire');
  return releve ? `Derrière une seule, l’inventaire : ${nombreFr(releve.n)} objets relevés.` : 'Derrière chacune : une carte, des documents ou un outil.';
}
/** Dessous : ce que ça demande. Ne nomme que les lignes affichées. */
export function condition(e, mode) {
  const sur = mode === 'ouverte' ? [] : [...e.donnees, ...e.applications].filter((x) => x.inscription).map((x) => (x.id === 'inventaire' ? 'l’inventaire' : 'InfraTrafic'));
  return sur.length ? `Sans inscription, sauf ${sur.join(' et ')} : inscription gratuite avec votre mail professionnel.` : 'Sans inscription.';
}
/** Sous le nom : où l'on est ; pour un réseau, les routes qu'il gère, d'après sa fiche. */
export function situation(c, releve, reseau = null) {
  const n = releve?.communes ? `, ${nombreFr(Object.keys(releve.communes).length)} communes` : '';
  if (estReseau(c)) {
    const r = reseau?.routes || [], vues = r.length > 7 ? r.slice(0, 6) : r;
    return (c.type === 'region' ? 'Routes gérées' : sorte(c, r)) + (r.length ? `\u00a0: ${vues.join(', ')}${r.length > vues.length ? ` et ${r.length - vues.length} autres` : ''}` : '');
  }
  return c.type === 'commune' ? (c.code ? nomDep(depDe(c.code)) : 'Commune') : c.type === 'departement' ? `Département (${c.code})${n}`
    : c.type === 'tout' ? 'Toutes les communes' : `${LIBELLES[c.type]}${n}`;
}
/** À côté : l'étendue du réseau. Un nombre inconnu ne s'écrit pas ; les communes sont celles de la liste proposée, dès qu'elle est là.
    Sans sa fiche, rien : la source, citée en bas de l'encart, vient avec elle. */
export function etendue(c, reseau, traversees = null) {
  const n = reseau && (traversees ? Object.keys(traversees).length : reseau.communes), km = reseau?.km ? `${nombreFr(reseau.km)}\u00a0km` : '';
  return c.type === 'departement' ? (km && reseau.departements.length === 1 ? `${km} de routes` : '') : !estReseau(c) ? '' : [km, n ? `${nombreFr(n)} communes traversées` : ''].filter(Boolean).join(', ');
}
/** Sous le titre « Données » : d'où viennent les nombres. « source » : ils viennent d'OpenStreetMap, à citer. */
export function origine(c, releve, inventaire, traversees = null) {
  const source = !!releve && OBJETS.some((o) => !o.sansNombre && compter({ ...releve.osm, ...releve.peu }, o) > 0), ponts = estReseau(c) && releve?.osm.ponts > 0 ? 'Ponts : relevé de l’IGN. ' : '';
  return { source, texte: source ? (estReseau(c) ? `${ponts}Points notés par des bénévoles le long de vos routes.` : inventaire ? 'Les points notés par des bénévoles, puis notre relevé.' : releve.communes ? 'Total de toutes vos communes, rues comprises : points notés par des bénévoles, à compléter.' : 'Points déjà notés par des bénévoles, à compléter.')
    : estReseau(c) ? ponts + (traversees ? 'Commune par commune, le long de votre réseau.' : 'Commune par commune.') : 'Une carte et un fichier pour chaque type d’objet.' };
}
/** En bas de l'encart : la phrase due à une société d'autoroute (son nom en texte seul), et d'où viennent les routes et les longueurs. */
export const mentions = (c, reseau, attribution) => [c.type === 'autoroute' ? 'Données publiques. InfraCarto n’a aucun lien avec cette société.' : '',
  attribution && reseau && (estReseau(c) || etendue(c, reseau)) ? `Routes et longueurs : ${String(attribution).replace(/[.\s]+$/, '')}.` : ''].filter(Boolean).join(' ');
/** « à Pertuis », « au Mans », « à la DIR Méditerranée ». */
export const versLa = (c) => (c.type === 'commune' ? aLa(c.nom) : ['dir', 'region'].includes(c.type) ? `à la ${c.nom}` : /^Ponts\s/.test(c.nom) ? `aux ${c.nom}` : /^(Pont|Tunnel|Viaduc)\s/.test(c.nom) ? `au ${c.nom}` : `à ${c.nom}`);
export const titrePasEncore = (c, enPartie = false) => `Pas encore ${enPartie ? 'dans toutes vos communes' : c.type === 'commune' ? aLa(c.nom) : c.type === 'departement' ? `dans le département (${c.code})` : estReseau(c) ? 'sur votre réseau' : 'sur votre territoire'}`;
