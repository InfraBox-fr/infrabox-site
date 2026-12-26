// InfraCarto — mouvements de terrain : la page. Commune, puis endroit touché, puis mesure dans un fil à part, puis liste et fiche.
// Rien n'est lu à l'IGN avant qu'une commune soit choisie, et aucune mesure ne part sans que l'on ait touché la carte.
import * as K from './ecart.mjs';
import * as D from './dates.mjs';
import * as T from './textes.mjs';
import { ETAPES, WFS, lireJson } from './lecture.mjs';
import { grouper } from './mesure.mjs';
import { connuDe, depuis, endroitA, fenetreProfil, lieuDe, lireSortie, listes, toucheeA, zoneA } from './commune.mjs';
import { lireCreux } from './creux.mjs';
import { SOURCES, consulter, croiser, muettes, nomSource } from './croisement.mjs';
import { avisLien } from './georisques.mjs';
import { adressePhoto, cadre, choisirPhotos, couche, datesPhotos } from './photos.mjs';
import { creerCarte, position } from './carte.mjs';
import { parcellesPubliques } from '../../aot/js/carte-regles.mjs';
import { dessinerCoupe } from './coupe.mjs';

const doc = document, $ = (id) => doc.getElementById(id), tactile = matchMedia('(pointer: coarse), (max-width: 1023.98px)').matches;
const lie = (t) => String(t).replace(/ ([:;!?»%])/g, '\u00a0$1').replace(/« /g, '«\u00a0').replace(/± /g, '±\u00a0').replace(/(\d) (m²|m³|m|cm|ha|km²|km)(?![\wé])/g, '$1\u00a0$2');
function el(balise, a = {}, enfants = []) {
  const e = doc.createElement(balise);
  for (const [k, v] of Object.entries(a)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = lie(v); else if (k === 'clic') e.addEventListener('click', v); else e.setAttribute(k, v === true ? '' : v); }
  for (const c of [enfants].flat(9)) if (c || c === 0) e.append(typeof c === 'string' ? lie(c) : c); return e;
}
const dire = (id, t) => { $(id).textContent = lie(t); }, annoncer = (t) => dire('annonce', t), bouton = (texte, clic, classe = 'ch-b2') => el('button', { type: 'button', class: classe, texte, clic }), signe = (sens) => el('span', { class: `sens ${sens}`, 'aria-hidden': 'true' });
const pluriel = (n, un, des) => `${T.nombre(n)} ${n > 1 ? des : un}`;

const TITRE = doc.title;
let COMMUNE = null, DALLES = null, CARTE = null, SORTIE = null, CREUX = null, MODE = 'laser', EPREUVE = null, VUE = null, DUREE = null, tour = 0;
const FICHIERS = new Map(), MEMOIRE = new Map(), CROISES = new Map(), PHOTOS = new Map();
/** Un fichier du site, lu une seule fois ; null s'il n'existe pas. */
function fichier(nom) {
  if (!FICHIERS.has(nom)) FICHIERS.set(nom, fetch(`donnees/${nom}`).then((r) => { if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { FICHIERS.delete(nom); throw e; }));
  return FICHIERS.get(nom);
}
/** Les parcelles des personnes publiques de la commune, celles de la carte du domaine public. Sans ce fichier, la règle (public.mjs) est seulement plus sévère. */
const publiques = (insee) => fichier(`../../../donnees/parcelles-publiques/${D.departement(insee)}/${insee}.json`).then((j) => (j ? [...parcellesPubliques(j).keys()] : [])).catch(() => []);

// ═════════ La commune ═════════
const INSEE = /^(\d{5}|2[AB]\d{3})$/i;
async function chercher(q) {
  const t = q.trim(); if (INSEE.test(t)) { const c = await communeDe(`code_insee='${t.toUpperCase()}'`); return c ? [c] : []; }
  const j = await lireJson(`https://data.geopf.fr/geocodage/search?${new URLSearchParams({ q: t.slice(0, 80), type: 'municipality', limit: '6' })}`);
  return (j.features || []).map((f) => ({ insee: f.properties.citycode, nom: f.properties.city || f.properties.label, contexte: f.properties.context || '', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })).filter((c) => INSEE.test(c.insee || ''));
}
/** Une commune et son contour, par son code ou par un point. */
async function communeDe(cql) {
  const j = await lireJson(`${WFS}?${new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: 'BDTOPO_V3:commune', COUNT: '1', OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:2154', PROPERTYNAME: 'geometrie,code_insee,nom_officiel', CQL_FILTER: cql })}`), f = j.features?.[0]; if (!f) return null;
  const anneaux = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat(), p = anneaux.flat(), [x0, x1, y0, y1] = [0, 1].flatMap((i) => [p.reduce((a, q) => Math.min(a, q[i]), Infinity), p.reduce((a, q) => Math.max(a, q[i]), -Infinity)]), [lon, lat] = K.versDegres((x0 + x1) / 2, (y0 + y1) / 2);
  return { insee: f.properties.code_insee, nom: f.properties.nom_officiel, lon, lat, anneaux, emprise: [x0, y0, x1, y1] };
}
const communeDuPoint = (x, y) => communeDe(`INTERSECTS(geometrie,SRID=2154;POINT(${x.toFixed(1)} ${y.toFixed(1)}))`);

function repondre(r, nom) {
  $('reponse').className = `reponse ${r.ton}`; $('reponse').hidden = false;
  $('reponse').replaceChildren(el('p', { class: 'nom', texte: nom }), el('p', { class: 'titre', texte: r.titre }), el('p', { texte: r.phrase }), ...(r.ton === 'non' ? [el('p', {}, ['Les mouvements déjà recensés et les plans de prévention se consultent sur ', el('a', { href: 'https://www.georisques.gouv.fr/', target: '_blank', rel: 'noopener', texte: 'Géorisques' }), `${avisLien()}.`])] : []));
}
/** Choisit une commune : la réponse d'abord (fichier du site), la carte ensuite. « lieu » : [lon, lat] d'un endroit à montrer, sans le mesurer ; « sien » : c'est la position de l'appareil, qui n'entre pas dans l'adresse. */
async function choisirCommune(c, { lieu = null, recadrer = true, exemple = false, vue = 'laser', sien = false } = {}) {
  const n = ++tour; arreter(); COMMUNE = c; SORTIE = null; CREUX = null; MODE = 'laser'; vueCarte(); DALLES = null; $('suggestions').hidden = true; $('commune').value = c.nom; $('commune').blur(); doc.title = `Mouvements de terrain, ${c.nom} — InfraCarto`;
  let r; try { const j = await fichier(`communes/${D.departement(c.insee)}.json`); r = T.reponseCommune(j?.communes[c.insee]); } catch { r = { ton: 'non', titre: 'Les données de la page ne se chargent pas.', phrase: 'Vérifiez votre connexion, puis recommencez.' }; }
  if (n !== tour) return; fiabilite(); repondre(r, c.nom); $('bloc-comment').hidden = true; MODE = vue; adresse(sien ? null : lieu); MODE = 'laser';       // l'adresse garde la vue demandée pendant la lecture
  $('travail').hidden = r.ton === 'non'; if (r.ton === 'non') return; preparerCarte(); if (!CARTE) return;
  if (recadrer && c.lon) CARTE.centrer(c.lon, c.lat); CARTE.zones([]); CARTE.carre(null); consigne(); if ($('travail').getBoundingClientRect().bottom > innerHeight) $('reponse').scrollIntoView({ block: 'start' });
  const index = await fichier('mesures/index.json').catch(() => null), faite = index?.communes.find((x) => x.insee === c.insee);
  try {
    const [d, s, k] = await Promise.all([fichier(`dalles/${D.departement(c.insee)}.json`).then((j) => j && D.lireDalles(j)), faite ? fichier(`mesures/${faite.fichier}`).then((j) => j && lireSortie(j)) : null, faite?.photos ? fichier(`mesures/${faite.photos}`).then((j) => j && lireCreux(j)).catch(() => null) : null]);
    if (COMMUNE === c) { DALLES = d; SORTIE = s; CREUX = s && k; MODE = CREUX && vue === 'photos' ? 'photos' : 'laser'; vueCarte(); }                 // une autre commune a pu être choisie pendant la lecture
    if (!c.anneaux) Object.assign(c, { ...(await communeDe(`code_insee='${c.insee}'`)), nom: c.nom });
  } catch { if (n === tour) dire('etat-carte', 'Le contour de la commune ne se charge pas. Vous pouvez quand même toucher un endroit.'); }
  if (COMMUNE !== c) return; if (c.anneaux) voiler(n === tour && recadrer && !lieu); if (n !== tour) return;
  if (vue !== MODE) adresse(sien ? null : lieu);                                       // cette commune n'a pas la vue demandée par le lien
  if (SORTIE) toutLister(); else consigne(); if (!lieu) return; const p = K.versLambert(...lieu);
  if (MODE === 'photos') { const g = endroitA(CREUX.tous, p); if (g) { ouvrirCreux(g); return; } }                 // le lien d'un creux disparu ne mesure rien à sa place
  const deja = SORTIE && MODE === 'laser' && endroitA(SORTIE.groupes, p); if (deja) ouvrirFiche(deja, { exemple, zone: exemple ? null : zoneA(deja, p) }); else if (MODE === 'laser') proposerLieu(lieu, sien);
}
/** Grise, dans la commune, les dalles où l'on ne peut pas comparer. */
function voiler(recadrer) { const l = DALLES && MODE === 'laser' ? D.dallesDans(DALLES, COMMUNE.emprise).filter((d) => D.empeche(d) && toucheCommune(d)) : []; CARTE.commune(COMMUNE.anneaux.map((a) => a.map(([x, y]) => K.versDegres(x, y))), l, recadrer); }
const toucheCommune = ({ X, Y }) => { const a = COMMUNE.anneaux, coins = [[0, 0], [1000, 0], [0, 1000], [1000, 1000], [500, 500], [500, 0], [0, 500], [1000, 500], [500, 1000]].map(([p, q]) => [X * 1000 + p, Y * 1000 + q]); return coins.some((p) => K.dedans(p, a)) || a.some((l) => l.some(([x, y]) => x >= X * 1000 && x < X * 1000 + 1000 && y >= Y * 1000 && y < Y * 1000 + 1000)); };
function adresse(lieu) { history.replaceState(null, '', `${location.pathname}${location.search}#insee=${COMMUNE.insee}${MODE === 'photos' ? '&vue=photos' : ''}${lieu ? `&lieu=${lieu.map((v) => v.toFixed(5)).join()}` : ''}`); }

// ═════════ La carte ═════════
function preparerCarte() {
  if (CARTE) { CARTE.carte.invalidateSize({ animate: false }); return; }
  CARTE = creerCarte({ element: $('carte'), tactile, dire: (t) => dire('etat-carte', t), toucher, agrandir: ouvrirCarte, choisir: (g, zone) => { if (MODE === 'photos') ouvrirCreux(g, { aller: false }); else ouvrirFiche(g, { aller: false, zone }); } });
  if (!CARTE) { for (const e of [$('carte'), $('carte-ouvrir'), doc.querySelector('.outils-carte'), doc.querySelector('.legende')]) e.hidden = true; dire('etat-carte', 'La carte ne se charge pas. Rechargez la page.'); }
}
function ouvrirCarte() { $('bloc-carte').classList.add('plein'); $('carte-fermer').hidden = false; $('bas-carte').hidden = false; doc.body.classList.add('fige'); CARTE.libre(true); if ((!VUE || ['commune', 'creux'].includes(VUE.type)) && CARTE.carte.getZoom() < 14) CARTE.toutVoir(); $('carte-fermer').focus({ preventScroll: true }); }
function fermerCarte(versResultat) {
  if (!$('bloc-carte').classList.contains('plein')) return; $('bloc-carte').classList.remove('plein'); $('carte-fermer').hidden = true; $('bas-carte').hidden = true; doc.body.classList.remove('fige'); CARTE.libre(false);
  if (versResultat) allerPanneau(); else $('carte-ouvrir').focus({ preventScroll: true });
}
function allerPanneau() { $('panneau').scrollIntoView({ block: 'start' }); $('panneau').focus({ preventScroll: true }); }
/** Ce que dit le bas de la carte, au téléphone, quand elle est en plein écran. */
function bas(...enfants) { $('bas-carte').replaceChildren(...enfants); }
const basFin = (texte, action = 'Voir') => bas(el('div', { class: 'fin' }, [el('span', { texte }), bouton(action, () => fermerCarte(true), 'ch-b1')]));

// ═════════ Le panneau ═════════
function panneau(...enfants) { $('panneau').replaceChildren(...enfants.flat(9).filter(Boolean)); }
function consigne() {
  VUE = null; const t = tactile ? 'Ouvrez la carte, puis touchez un talus, une route ou un versant.' : 'Touchez la carte : un talus, une route, un versant.';
  panneau(el('p', { class: 'consigne', texte: t }), el('p', { texte: `La page compare les deux relevés dans un carré de 400 mètres. Comptez ${attente()}, pour 2 Mo environ.` })); bas(el('p', { texte: 'Touchez l’endroit à mesurer.' }));
}
const attente = () => (DUREE ? `${pluriel(Math.max(2, Math.round(DUREE / 1000)), 'seconde', 'secondes')} environ` : 'quelques secondes, jusqu’à une minute si la connexion est lente');
const encadre = (classe, ...x) => el('div', { class: `ch-encadre ${classe}` }, x);

/** Un endroit venu d'un lien, ou la position de l'appareil : montré, pas mesuré. Un lien ne donne pas droit à voir un terrain privé. */
function proposerLieu([lon, lat], sien = false) {
  const g = D.carre(DALLES, ...K.versLambert(lon, lat)); CARTE.carre(g, { approcher: true }); const lancer = () => toucher(lon, lat, { lien: !sien, sien });
  panneau(el('p', { class: 'consigne', texte: `${sien ? 'Vous êtes' : 'L’endroit indiqué par le lien est'} au milieu du carré jaune.` }), el('div', { class: 'ch-boutons' }, bouton('Mesurer ici', lancer, 'ch-b1')), el('p', { class: 'petit', texte: `Comptez ${attente()}.` })); bas(el('div', { class: 'fin' }, [el('span', { texte: 'Mesurer le carré jaune ?' }), bouton('Mesurer ici', lancer, 'ch-b1')]));
}

// ═════════ La mesure : une seule à la fois, qu'on peut arrêter ═════════
let TRAVAIL = null;
function arreter() { if (TRAVAIL) { TRAVAIL.arret(); TRAVAIL = null; } }
/** Fait un travail dans un fil à part ; dans la page si le navigateur refuse ce fil. */
function travailler(demande, etape = () => {}) {
  let fil = null, fini = false; const coupe = new AbortController();
  const promesse = new Promise((ok, ko) => {
    const ici = () => import('./taches.mjs').then((m) => m.executer(demande, etape, { signal: coupe.signal })).then(ok, (e) => { if (!fini) ko(Object.assign(new Error('panne'), { code: ['reseau', 'service'].includes(e?.code) ? e.code : 'calcul' })); });
    try {
      fil = new Worker(new URL('./travailleur.mjs', import.meta.url), { type: 'module' }); let recu = false;
      fil.onmessage = ({ data }) => { recu = true; if (data.type === 'etape') etape(data); else { fil.terminate(); if (data.type === 'fini') ok(data.resultat); else ko(Object.assign(new Error('panne'), { code: data.code })); } };
      fil.onerror = (e) => { e.preventDefault?.(); fil.terminate(); if (recu) ko(Object.assign(new Error('panne'), { code: 'calcul' })); else ici(); };
      fil.postMessage(demande);
    } catch { ici(); }
  });
  return { promesse, arret() { fini = true; fil?.terminate(); coupe.abort(); } };
}
const NOMS = (d) => ({ source: 'L’ancien relevé est-il fait au laser ?', avant: `Lecture du relevé de ${T.annees(d.avant)}`, apres: `Lecture du relevé de ${T.annees(d.apres)}`, carte: 'Routes, maisons, cours d’eau et arbres autour', calcul: 'Comparaison des deux hauteurs' });
function suivre(dates) {
  const noms = NOMS(dates), faire = () => { const barre = el('progress', { max: 1, value: 0, 'aria-label': 'Avancement de la mesure' }), l = ETAPES.map((e) => el('li', { texte: noms[e.cle] })), titre = el('b', { texte: 'Mesure en cours' }); return { racine: el('div', { class: 'suivi' }, [titre, bouton('Arrêter', () => { ++tour; arreter(); CARTE.carre(null); if (SORTIE) listeCommune(); else consigne(); annoncer('Mesure arrêtée.'); }), barre, el('ol', {}, l), el('p', { class: 'ch-encadre ch-conseil', texte: `Comptez ${attente()}. Vous pouvez arrêter à tout moment.` })]), barre, l, titre }; };
  const a = faire(), b = faire(); a.racine.prepend(el('h3', { texte: 'Mesure en cours' })); a.titre.remove(); a.racine.querySelector('button').remove(); a.racine.append(el('div', { class: 'ch-boutons', style: 'margin-top:12px' }, bouton('Arrêter', () => b.racine.querySelector('button').click()))); panneau(a.racine); bas(b.racine);
  let rang = -1;
  return ({ cle, part }) => { const i = ETAPES.findIndex((e) => e.cle === cle), v = ETAPES.slice(0, i).reduce((t, e) => t + e.part, 0) + ETAPES[i].part * part; for (const s of [a, b]) { s.barre.value = v; s.l.forEach((li, k) => { li.className = k < i ? 'fait' : k === i ? 'ici' : ''; }); } b.titre.textContent = noms[cle]; if (i !== rang) { rang = i; annoncer(noms[cle]); } };
}
/**
 * Un endroit touché : on y pose un carré, on dit ce qui empêche, ou l'on mesure. « lien » : l'endroit vient d'un lien, personne ne l'a touché.
 * « sien » : c'est la position de l'appareil. L'adresse ne porte pas l'endroit avant la réponse : s'il est sur un terrain privé, ou si c'est la
 * position de la personne, elle ne le portera jamais.
 */
async function toucher(lon, lat, { lien = false, sien = false } = {}) {
  const d = { lien, sien };
  const [x, y] = K.versLambert(lon, lat), n = ++tour; arreter(); CARTE.choisir(null, { aller: false }); dire('etat-carte', '');
  if (COMMUNE.anneaux && !K.dedans([x, y], COMMUNE.anneaux)) {
    panneau(el('p', { class: 'consigne', texte: 'Cet endroit est dans une autre commune…' })); let c = null; try { c = await communeDuPoint(x, y); } catch { /* sans réponse : on le dit ci-dessous */ } if (n !== tour) return;
    if (!c) { conclure({ etat: 'refus', raisons: ['sans-fiche'] }); return; } if (c.insee !== COMMUNE.insee) { await choisirCommune(c, { recadrer: false }); if ($('travail').hidden) { fermerCarte(false); return; } return toucher(lon, lat, d); }
  }
  if (MODE === 'photos') { const g = endroitA(CREUX.tous, [x, y], { dedans: true }); if (g) ouvrirCreux(g, { aller: false }); else rienEnDirect(lon, lat); return; }
  const connue = SORTIE && endroitA(SORTIE.groupes, [x, y], { dedans: true }); if (connue) { CARTE.carre(null); CARTE.zones(SORTIE.groupes); VUE = { type: 'commune' }; ouvrirFiche(connue, { aller: false, zone: zoneA(connue, [x, y]) }); return; }
  if (!DALLES) { try { DALLES = D.lireDalles(await fichier(`dalles/${D.departement(COMMUNE.insee)}.json`)); } catch { if (n === tour) panne('reseau', () => toucher(lon, lat, d)); return; } }
  const deja = [...MEMOIRE.values()].find((r) => r.insee === COMMUNE.insee && x > r.x0 + 80 && y > r.y0 + 80 && x < r.x0 + r.n - 80 && y < r.y0 + r.m - 80); adresse(null);
  if (deja) { CARTE.carre(deja, { approcher: true }); conclure(deja, [x, y], d); return; }
  const g = D.carre(DALLES, x, y), bloque = D.empeche(g.dalle), dates = D.datesDe(g.dalle); CARTE.carre(g, { approcher: true });
  if (bloque) { conclure({ ...g, etat: 'refus', raisons: [bloque], dates }, [x, y], d); return; }
  const debut = performance.now(), etape = suivre(dates), insee = COMMUNE.insee; CARTE.zones([]); const l = await publiques(insee); if (n !== tour) return; TRAVAIL = travailler({ type: 'carre', carre: { x0: g.x0, y0: g.y0, n: g.n, m: g.m }, dates, departement: D.departement(insee), publiques: l }, (e) => { if (n === tour) etape(e); });
  try {
    const r = await TRAVAIL.promesse; if (n !== tour) return; TRAVAIL = null; DUREE = performance.now() - debut; r.insee = insee; r.groupes = grouper(r.zones); MEMOIRE.set(`${g.x0},${g.y0}`, r); if (MEMOIRE.size > 20) MEMOIRE.delete(MEMOIRE.keys().next().value); conclure(r, [x, y], d);
  } catch (e) { if (n === tour) { TRAVAIL = null; panne(e.code, () => toucher(lon, lat, d)); } }
}
function panne(code, encore) { VUE = null; CARTE.zones(SORTIE ? SORTIE.groupes : []); const t = T.PANNES[code] || T.PANNES.calcul; panneau(el('h3', { texte: 'La mesure n’a pas abouti.' }), el('p', { texte: t }), el('div', { class: 'ch-boutons' }, bouton('Recommencer', encore, 'ch-b1')), retourCommune()); bas(el('div', { class: 'fin' }, [el('span', { texte: 'La mesure n’a pas abouti.' }), bouton('Recommencer', encore, 'ch-b1')])); annoncer(t); }
const retourCommune = () => SORTIE && bouton(`‹ La commune (${pluriel(SORTIE.groupes.length, 'endroit', 'endroits')})`, () => { CARTE.carre(null); CARTE.toutVoir(); listeCommune(); }, 'ch-b3');

/** Combien d'autres endroits du carré ne sont pas montrés. */
function autresCaches(r, sauf = null) { const n = grouper(r.cachees || []).filter((g) => g.zones.some((z) => z !== sauf)).length; return [n > 0 && el('p', { class: 'reserves', texte: T.reservesIci(n, !!sauf || r.groupes.length > 0) }), r.sansCadastre && el('p', { class: 'petit', texte: T.SANS_CADASTRE })]; }
/** « point » : l'endroit touché ; s'il est dans une zone, c'est sa fiche qui s'ouvre, et la liste reste à un geste. « lien » : le point vient d'un lien, il n'ouvre jamais une zone cachée. */
function conclure(r, point = null, { lien = false, sien = false } = {}) {
  const g = point && endroitA(r.groupes || [], point, { dedans: true }), cachee = point && !lien ? toucheeA(r.cachees, point, !g) : null;
  if (point) adresse(cachee || sien ? null : K.versDegres(...point));
  VUE = { type: 'carre', r }; const suite = tactile ? el('div', { class: 'ch-boutons' }, bouton('Choisir un autre endroit', () => { ouvrirCarte(); bas(el('p', { texte: 'Touchez l’endroit à mesurer.' })); })) : el('p', { class: 'petit', texte: 'Pour mesurer ailleurs, touchez un autre endroit de la carte.' });
  if (r.etat === 'refus') {
    CARTE.zones([]); const l = T.refus(r.raisons), t = 'Nous ne pouvons pas conclure ici.';
    panneau(retourCommune(), el('h3', { texte: t }), l.length > 1 ? el('ul', { class: 'phrases' }, l.map((x) => el('li', { texte: x }))) : el('p', { texte: l[0] }), r.part !== undefined && el('p', { texte: `Ici, seulement ${Math.round(r.part * 100)} % du carré peut être comparé.` }), el('p', { texte: 'Cela ne dit rien du terrain : ni qu’il a changé, ni qu’il n’a pas changé.' }), tactile ? suite : el('p', { class: 'petit', texte: 'Essayez un autre endroit : sur la carte, les parties grisées ne peuvent pas être comparées.' })); basFin(t, 'Pourquoi'); annoncer(`${t} ${l[0]}`); return;
  }
  const ou = `sur les ${Math.round(r.part * 100)} % du carré où l’on peut comparer`;
  if (cachee) { CARTE.zones(r.groupes, true); ouvrirFiche({ ...grouper([cachee])[0], reserve: true }, { aller: false }); annoncer(T.titreZone(cachee)); return; }
  if (r.etat === 'rien' || !r.groupes.length) {
    CARTE.zones([]); const t = r.etat === 'rien' ? 'Pas de changement mesurable ici.' : lien || !point ? 'Rien à montrer dans ce carré.' : 'Pas de changement mesurable à l’endroit touché.';
    panneau(retourCommune(), el('h3', { texte: t }), lien && el('p', { texte: T.LIEN }), autresCaches(r), el('p', { texte: `${T.entre(r.dates)}, ${ou}.` }), doute(T.RIEN), melanges(r.avertissements.length), suite); basFin(t); annoncer(t); return;
  }
  CARTE.zones(r.groupes, true); const l = listes(r.groupes), t = l.arbres.length === r.groupes.length ? `${pluriel(l.arbres.length, 'endroit', 'endroits')} à vérifier, sous les arbres` : `${pluriel(r.groupes.length - l.arbres.length, 'endroit', 'endroits')} où la hauteur mesurée a changé${aussi(l.arbres.length)}`; annoncer(t);
  if (g) { ouvrirFiche(g, { aller: false, zone: zoneA(g, point) }); return; }
  panneau(retourCommune(), point && el('p', { class: 'consigne', texte: lien ? T.LIEN : `${T.PAS_ICI} Autour :` }), el('h3', { texte: t }), el('p', { texte: `${T.entre(r.dates)}, ${ou}.` }), autresCaches(r), doute(T.DOUTE), l.arbres.length ? [liste([...l.route, ...l.recense, ...l.inconnu], r.groupes), arbres(l.arbres, r.groupes, true), rubrique('La carte l’explique déjà', l.explique, r.groupes, { note: 'Près d’un bâtiment, de l’eau, d’un champ ou d’une carrière.' })] : liste(r.groupes, r.groupes), melanges(r.avertissements.length), suite); basFin(t);
}
const aussi = (n) => (n ? `, ${pluriel(n, 'autre', 'autres')} à vérifier sous les arbres` : '');
const arbres = (l, tous, ouverte) => rubrique('Sous les arbres, moins sûr', l, tous, { ouverte, note: `${T.SOUS_ARBRES} Un vrai mouvement du sol peut s’y trouver.` });
const melanges = (oui) => oui && encadre('ch-a-verifier', el('p', { texte: T.VOLS_MELANGES }));

// ═════════ Les listes ═════════
function detail(g) { const z = g.principale, l = g.zones.length; return [T.surface(z.surface), z.confiance === 'faible' && 'sous les arbres', T.ouEst(z), z.indices.map((i) => T.EN_BREF[i.code]).find(Boolean), l > 1 && `${l} zones côte à côte`].filter(Boolean).join(' · '); }
function detailCreux(g) { const z = g.principale; return [`${T.hauteur(z.hauteur)} plus bas`, T.surface(z.surface), z.verdict === 'doute' && z.raison, T.ouEst(z)].filter(Boolean).join(' · '); }
function liste(groupes, tous, creux = false) {
  return el('ol', { class: 'ch-liste' }, groupes.map((g) => el('li', {}, el('button', { type: 'button', class: 'ch-rang', clic: () => (creux ? ouvrirCreux(g) : ouvrirFiche(g)) }, [signe(g.principale.sens), el('span', {}, [(creux && g.principale.titre) || T.titreZone(g.principale).replace('Terrain plus', 'Plus'), el('small', { texte: (creux ? detailCreux : detail)(g) })]), el('b', { class: 'n-ordre', texte: `n° ${tous.indexOf(g) + 1}` })]))));
}
function rubrique(titre, groupes, tous, { ouverte = true, note = null, creux = false } = {}) {
  if (!groupes.length) return null; const boite = el('div'), montrer = (n) => { boite.replaceChildren(liste(groupes.slice(0, n), tous, creux), ...(groupes.length > n ? [bouton(groupes.length - n === 1 ? 'Voir le dernier' : `Voir les ${T.nombre(Math.min(20, groupes.length - n))} suivants`, () => montrer(n + 20), 'ch-b3')] : [])); }; montrer(8);
  return el('details', { class: 'groupe-liste', open: ouverte }, [el('summary', { texte: `${titre} (${T.nombre(groupes.length)})` }), note && el('p', { class: 'petit', texte: note }), boite]);
}
function listeCommune() {
  VUE = { type: 'commune' }; CARTE.carre(null); const l = listes(SORTIE.groupes), c = SORTIE.couverture, tous = SORTIE.groupes, reste = l.route.length + l.recense.length; CARTE.zones(tous);
  panneau(choixVue(), el('h3', { texte: `Commune déjà mesurée en entier : ${pluriel(tous.length - l.arbres.length, 'endroit', 'endroits')} où la hauteur mesurée a changé${aussi(l.arbres.length)}` }),
    SORTIE.reserves > 0 && el('p', { class: 'reserves', texte: T.reserves(SORTIE.reserves) }),
    el('p', { texte: `La hauteur a pu être bien comparée sur ${T.nombre(c.mesuree, 1)} km² des ${T.nombre(c.surface, 1)} km² de la commune.` }), el('p', { texte: `Ces endroits sortent d’un calcul : ${SORTIE.ici ? 'quelques zones ont été vérifiées sur photos, aucune sur place' : 'aucun n’a encore été vérifié, ni sur photo ni sur place'}. Des travaux, un dépôt de terre ou une erreur de mesure laissent la même trace qu’un mouvement du sol.` }), doute(T.DOUTE),
    el('p', { class: 'petit', texte: T.PAS_COMPRIS }),
    rubrique('Contre une route ou son talus', l.route, tous, { note: `À regarder en premier.${l.expliqueRoute ? ` ${l.expliqueRoute > 1 ? `${T.nombre(l.expliqueRoute)} autres touchent` : 'Un autre touche'} une route, mais près d’un bâtiment, de l’eau, d’un champ ou d’une carrière : voir la dernière liste.` : ''}${l.arbresRoute ? ` ${T.nombre(l.arbresRoute)} de plus, sous les arbres : voir leur liste.` : ''}` }), rubrique('Un mouvement y est déjà recensé', l.recense, tous, { note: 'L’ONF signale un mouvement de terrain au même endroit.' }),
    rubrique('Sans cause connue', l.inconnu, tous, { ouverte: !reste, note: 'La carte ne montre rien, tout près, qui explique le changement.' }), arbres(l.arbres, tous, false),
    rubrique('La carte l’explique déjà', l.explique, tous, { ouverte: false, note: 'Près d’un bâtiment, de l’eau, d’un champ ou d’une carrière, la hauteur change souvent sans que le sol ait bougé de lui-même.' }), el('p', { class: 'petit', texte: 'Vous pouvez aussi toucher un endroit libre de la carte pour le mesurer.' }));
  bas(el('p', { texte: `${pluriel(tous.length, 'endroit', 'endroits')} ; les petits signes sont ${l.arbres.length ? 'sous les arbres, ou déjà expliqués par la carte' : 'ceux que la carte explique déjà'}. Touchez un signe pour sa fiche.` })); fiabilite();
}

// ═════════ Deux façons de comparer, pour une commune qui a les deux ═════════
const toutLister = () => { if (MODE === 'photos') listeCreux(); else listeCommune(); };
/** La légende et le voile gris ne valent que pour les deux relevés laser. */
const vueCarte = () => { $('bloc-carte').classList.toggle('vue-photos', MODE === 'photos'); $('t-carte').textContent = MODE === 'photos' ? 'Touchez un signe' : 'Touchez un endroit'; $('carte-ouvrir').textContent = MODE === 'photos' ? 'Voir les creux sur la carte' : 'Choisir un endroit sur la carte'; };
function choixVue() {
  if (!CREUX || !SORTIE) return null; const d = SORTIE.zones.map((z) => z.dates), a = T.annees([d.map((x) => x.avant[0]).sort()[0], d.map((x) => x.avant[1]).sort().at(-1)]), b = T.annees([d.map((x) => x.apres[0]).sort()[0], d.map((x) => x.apres[1]).sort().at(-1)]);
  return el('div', { class: 'choix-vue', role: 'group', 'aria-label': 'Ce que l’on compare' }, [['laser', `${a} → ${b},`, 'deux relevés laser'], ['photos', `Depuis ${T.annee(CREUX.laser[1])},`, 'd’après les photos']].map(([m, t, u]) => el('button', { type: 'button', id: `vue-${m}`, 'aria-pressed': String(MODE === m), clic: () => changerVue(m) }, [el('b', { texte: t }), ` ${u}`])));
}
function changerVue(m) {
  if (m === MODE) return; ++tour; arreter(); MODE = m; dire('etat-carte', ''); vueCarte(); CARTE.carre(null); if (COMMUNE.anneaux) voiler(false); toutLister(); CARTE.toutVoir(); adresse(null); $(`vue-${m}`)?.focus({ preventScroll: true }); annoncer($('panneau').querySelector('h3').textContent);
}
function listeCreux() {
  VUE = { type: 'creux' }; const { sol, tas, doute, tous, ecartes, relus, reserves, couverture: c } = CREUX, n = sol.length + tas.length; CARTE.zones(tous);
  panneau(choixVue(), el('h3', { texte: n ? `${pluriel(n, 'endroit', 'endroits')} où la hauteur mesurée a baissé depuis ${T.annee(CREUX.laser[1])}` : `Aucun creux confirmé depuis ${T.annee(CREUX.laser[1])}` }), el('p', { texte: T.CREUX.quoi }), reserves > 0 && el('p', { class: 'reserves', texte: T.reserves(reserves) }), encadre('ch-a-verifier', el('p', { texte: T.relecture(CREUX.relectures) })),
    el('p', { texte: `La hauteur du terrain est calculée à partir des dernières photos de l’IGN (${CREUX.dernieres.map(T.jourTexte).join(' ou ')}${CREUX.dernieres.length > 1 ? ', selon l’endroit' : ''}), puis comparée au relevé laser (${T.periode(CREUX.laser)}).` }), c.visible && c.surface && el('p', { texte: `Le calcul voit le sol sur ${T.nombre(c.visible, 1)} km² des ${T.nombre(c.surface, 1)} km² de la commune. Le reste est sous les arbres ou les bâtiments.` }), versFiable(),
    rubrique(T.CREUX.sol, sol, tous, { note: T.CREUX.noteSol, creux: true }), rubrique(T.CREUX.tas, tas, tous, { note: T.CREUX.noteTas, creux: true }), rubrique(T.CREUX.doute, doute, tous, { note: T.CREUX.noteDoute, creux: true }),
    ecartes.nombre > 0 && el('details', { class: 'groupe-liste' }, [el('summary', { texte: `${pluriel(ecartes.nombre, 'creux écarté', 'creux écartés')} à la relecture, sur ${T.nombre(relus)}` }), el('p', { class: 'petit', texte: T.CREUX.ecartes }), el('ul', { class: 'phrases' }, ecartes.raisons.map(([t, k]) => el('li', { texte: `${t} : ${k}` })))]));
  bas(el('p', { texte: `${pluriel(tous.length, 'creux', 'creux')}. Touchez un signe pour sa fiche.` })); fiabilite();
}
/** Un endroit libre touché dans la vue des creux : rien ne se mesure, on propose l'autre comparaison. */
function rienEnDirect(lon, lat) {
  const lancer = () => { changerVue('laser'); toucher(lon, lat); }, b = () => bouton('Comparer ici les deux relevés laser', lancer, 'ch-b1');
  VUE = { type: 'creux' }; panneau(bouton('‹ Toute la liste', () => { listeCreux(); if (tactile) allerPanneau(); }, 'ch-b3'), el('p', { class: 'consigne', texte: 'Pas de creux montré à cet endroit.' }), el('p', { texte: `${T.CREUX.libre} Cela ne veut pas dire que rien n’est arrivé.` }), el('div', { class: 'ch-boutons' }, b())); bas(el('div', { class: 'fin' }, [el('span', { texte: 'Pas de creux montré ici.' }), b()])); annoncer('Pas de creux montré à cet endroit.');
}
/** La fiche d'un creux. Pas de coupe : la surface tirée des photos est trop irrégulière pour en tracer une. */
function ouvrirCreux(g, { aller = true } = {}) {
  const z = g.principale, jeton = {}, titre = T.titreZone(z), route = T.phraseRoute(z), [lon, lat] = K.versDegres(...z.centre), photos = el('div', { class: 'photos' }); VUE = { type: 'fiche', jeton, groupe: g }; CARTE.choisir(g, { aller });
  panneau(bouton('‹ Toute la liste', () => { listeCreux(); CARTE.toutVoir(); adresse(null); if (tactile) allerPanneau(); }, 'ch-b3'), el('div', { class: 'fiche-tete' }, [signe(z.sens), el('h3', { texte: titre })]), el('p', { class: 'mesure', texte: T.phraseCreux(z) }),
    el('p', {}, [el('b', { texte: `${T.NATURE[z.verdict]}${z.verdict === 'doute' && z.raison ? ` (${z.raison})` : ''}. ` }), z.description]), encadre('ch-a-verifier', el('p', { texte: T.relecture(CREUX.relectures, true) })), el('p', { class: 'aller', texte: 'À regarder sur place.' }),
    el('h4', { texte: 'Vu du ciel, avant et après' }), photos, el('h4', { texte: 'Où ?' }), route && el('p', { texte: route }), el('p', { class: 'petit', texte: `Au centre : ${lat.toFixed(5)}, ${lon.toFixed(5)} (latitude, longitude).` }),
    el('div', { class: 'ch-boutons' }, [bouton('Copier le lien', (e) => copier(e.target, lieuDe(z))), tactile && bouton('Voir sur la carte', () => { ouvrirCarte(); CARTE.choisir(g); basFin(titre, 'La fiche'); })]),
    z.verdict !== 'tas' && [el('h4', { texte: 'Que faire ?' }), el('p', { texte: `${T.QUE_FAIRE} Si vous en voyez, prévenez ${T.quiPrevenir(z)}.` }), el('p', { texte: T.AVIS })]);
  if (z.avant && z.derniere) deuxPhotos(photos, g, null, cadre(z.contour.flat()), { nom: z.avant.couche, date: z.avant.date, note: z.avant.date > z.laser[1] ? '(après le relevé laser)' : '' }, { nom: z.derniere.couche, date: z.derniere.date }); else photos.replaceChildren(el('p', { class: 'petit', texte: 'Pas de photo datée pour cet endroit.' }));
  basFin(titre, 'La fiche'); if (!tactile && aller) { const h = $('panneau').getBoundingClientRect().top; if (h < 0 || h > innerHeight * .6) $('travail').scrollIntoView({ block: 'start' }); } $('panneau').focus({ preventScroll: true }); if (tactile && aller) allerPanneau(); adresse(lieuDe(z)); annoncer(titre);
}

// ═════════ La fiche d'un endroit ═════════
function ouvrirFiche(lieu, { aller = true, exemple = false, zone = null } = {}) {
  const g = depuis(lieu, zone), z = g.principale, autre = g !== lieu, r = VUE?.r || (VUE?.type === 'fiche' ? VUE.de?.r : null), dates = z.dates || r.dates, de = VUE?.type === 'fiche' ? VUE.de : VUE, freres = r ? r.groupes : SORTIE.groupes, jeton = {}; VUE = { type: 'fiche', de, r, jeton, groupe: g };
  const ici = () => VUE?.jeton === jeton; CARTE.choisir(lieu, { aller, zone: autre ? z : null }); CARTE.coupe(z.profil); const [lon, lat] = K.versDegres(...z.centre), route = T.phraseRoute(z), indices = [...new Set((autre ? [z] : g.zones).flatMap((k) => k.indices.map((i) => i.code)))].filter((c) => c !== 'route' || (autre ? z : g).touche);
  const retour = de?.type === 'commune' || freres.length > (lieu.reserve ? 0 : 1) ? bouton(`‹ ${de?.type === 'commune' ? 'Toute la liste' : lieu.reserve ? `Autour : ${pluriel(freres.length, 'endroit', 'endroits')}` : `Les ${freres.length} endroits`}`, () => { if (de.type === 'commune') { listeCommune(); CARTE.toutVoir(); adresse(null); } else conclure(r); if (tactile) allerPanneau(); }, 'ch-b3') : retourCommune();
  const photos = el('div', { class: 'photos' }, el('p', { class: 'petit', texte: 'Lecture des photos…' })), coupe = el('div', {}, el('p', { class: 'petit', texte: 'Lecture des deux relevés…' })), connu = el('div', { class: 'connu' }, el('p', { class: 'petit', texte: 'Consultation des inventaires publics…' }));
  const dessous = z.gainPlusBas && g.zones.some((k) => k.sens === 'gain'), autres = g.zones.slice(1);
  panneau(retour, exemple && encadre('ch-conseil', el('p', {}, el('b', { texte: T.GUIDE.titre })), el('ol', {}, T.GUIDE.etapes.map((t) => el('li', { texte: t }))), el('p', { texte: T.GUIDE.fin })), el('div', { class: 'fiche-tete' }, [signe(z.sens), el('h3', { texte: T.titreZone(z) })]),
    el('p', { class: 'mesure', texte: T.phraseMesure(z, dates) }), lieu.reserve && encadre('ch-conseil', el('p', { texte: T.PRIVE })), z.confiance === 'faible' && encadre('ch-a-verifier', el('p', { texte: T.SOUS_ARBRES })), z.confiance !== 'faible' && z.confiance !== 'bonne' && el('p', { class: 'petit', texte: T.ARBRES_INCONNUS }), dessous && el('p', { texte: 'Juste en dessous dans la pente, le terrain est plus haut : de la terre a pu descendre, ou être déplacée par un chantier.' }), el('p', { texte: T.CAUSES }), el('p', { class: 'aller', texte: 'À regarder sur place.' }),
    indices.length > 0 && encadre('', indices.map((c) => el('p', { texte: T.INDICES[c] }))), z.coupee && encadre('ch-a-verifier', el('p', { texte: 'La zone continue hors du carré mesuré : la surface est incomplète.' }), bouton('Mesurer autour', () => mesurerAutour(z), 'ch-b3')), melanges(z.melanges || r?.avertissements?.length),
    el('h4', { texte: 'Vu du ciel, avant et après' }), photos, el('h4', { texte: 'Le terrain en coupe, de A à B' }), coupe,
    el('h4', { texte: 'Où ?' }), route && el('p', { texte: route }), el('p', { class: 'petit', texte: `Au centre : ${lat.toFixed(5)}, ${lon.toFixed(5)} (latitude, longitude).` }), el('div', { class: 'ch-boutons' }, [!lieu.reserve && bouton('Copier le lien', (e) => copier(e.target, lieuDe(z))), tactile && bouton('Voir sur la carte', () => { ouvrirCarte(); CARTE.choisir(lieu, { zone: autre ? z : null }); CARTE.coupe(z.profil); basFin(T.titreZone(z), 'La fiche'); })]),
    autres.length > 0 && [el('h4', { texte: `Au même endroit : ${pluriel(autres.length, 'autre zone', 'autres zones')}` }), el('ul', { class: 'soeurs' }, autres.map((k) => el('li', {}, bouton(`Plus ${k.sens === 'gain' ? 'haut' : 'bas'} de ${T.hauteur(k.hauteur)} (à ± ${Math.max(5, Math.round(k.incertitude * 20) * 5)} cm près) sur ${T.surface(k.surface)}${k.confiance === 'faible' ? ', sous les arbres' : ''}`, () => ouvrirFiche(lieu, { zone: k }), 'ch-b3'))))],
    de?.type === 'carre' && autresCaches(r, lieu.reserve ? z : null), el('h4', { texte: 'Ce que l’on sait déjà de ce lieu' }), connu, el('h4', { texte: 'Que faire ?' }), el('p', { texte: `${T.QUE_FAIRE} Si vous en voyez, prévenez ${T.quiPrevenir(z)}.` }), el('p', { texte: T.AVIS }));
  basFin(T.titreZone(z), 'La fiche'); if (!tactile && aller) { const h = $('panneau').getBoundingClientRect().top; if (h < 0 || h > innerHeight * .6) $('travail').scrollIntoView({ block: 'start' }); } $('panneau').focus({ preventScroll: true }); if (tactile && aller) allerPanneau(); adresse(lieu.reserve ? null : lieuDe(z));
  (async () => { await poserCoupe(g, dates, coupe, ici); if (ici()) await poserPhotos(g, dates, photos, ici, autre); if (ici()) await poserConnu(g, dates, connu, ici); })();
}
function mesurerAutour(z) { const g = D.carre(DALLES, ...z.centre); if (MEMOIRE.has(`${g.x0},${g.y0}`)) { dire('etat-carte', 'On ne peut pas décaler le carré : à côté, les relevés n’ont pas les mêmes dates.'); return; } const [lon, lat] = lieuDe(z), garde = [...MEMOIRE]; MEMOIRE.clear(); toucher(lon, lat).then(() => { for (const [k, v] of garde) if (!MEMOIRE.has(k)) MEMOIRE.set(k, v); }); }
async function copier(b, lieu) { adresse(lieu); try { await navigator.clipboard.writeText(location.href); b.textContent = 'Lien copié'; } catch { b.textContent = 'Lien dans la barre d’adresse'; } }

async function poserCoupe(g, dates, ou, ici) {
  const z = g.principale, dessiner = () => { if (!z.profil) { ou.replaceChildren(el('p', { class: 'petit', texte: 'La coupe ne peut pas être tracée ici.' })); return; } ou.replaceChildren(dessinerCoupe(z.profil, { largeur: Math.max(300, Math.min(620, ou.clientWidth || 340)), avant: T.annees(dates.avant), apres: T.annees(dates.apres) })); CARTE.coupe(z.profil); };
  if (z.profil !== undefined) { dessiner(); return; } if (z.decalage === null) { ou.replaceChildren(el('p', { class: 'petit', texte: 'La coupe ne peut pas être tracée ici.' })); return; }
  // Commune déjà mesurée : on relit une petite fenêtre des deux relevés, et on applique le recalage de la mesure.
  try { arreter(); TRAVAIL = travailler({ type: 'profil', fenetre: fenetreProfil(g), zone: nu(z), groupe: g.zones.map(nu), decalage: z.decalage }); const p = await TRAVAIL.promesse; TRAVAIL = null; z.profil = p; if (ici()) dessiner(); } catch { if (ici()) ou.replaceChildren(el('p', { class: 'petit', texte: 'Les relevés n’ont pas pu être lus pour tracer la coupe.' })); }
}
const nu = ({ centre, contour, sens, altitude, volume }) => ({ centre, contour, sens, altitude, volume });

/** « seule » : le cadre se resserre sur la zone touchée, au lieu de prendre tout l'endroit. */
async function poserPhotos(g, dates, ou, ici, seule = false) {
  const [x, y] = g.principale.centre, cle = `${Math.round(x)},${Math.round(y)}`; if (!PHOTOS.has(cle)) PHOTOS.set(cle, await datesPhotos(x, y)); if (!ici()) return;
  const c = choisirPhotos(PHOTOS.get(cle), dates), p = g.principale.profil; if (!c) { ou.replaceChildren(el('p', { class: 'petit', texte: 'L’IGN n’a pas deux photos datées de cet endroit.' })); return; }
  deuxPhotos(ou, g, p, cadre([...(seule ? [g.principale] : g.zones).flatMap((z) => z.contour[0]), ...(p ? [p.a, p.b] : [])]), { nom: couche(c.avant.epoque), date: c.avant.date, note: c.avant.tard ? '(un peu après l’ancien relevé)' : '' }, { nom: couche(c.apres.epoque), date: c.apres.date, note: c.apres.tot ? '(avant le relevé récent)' : '' });
}
/** La photo d'avant et celle d'après, côte à côte, sur la même emprise b. */
function deuxPhotos(ou, g, p, b, avant, apres) {
  const cote = b[2] - b[0], px = Math.min(700, Math.max(420, Math.round(ou.clientWidth / 2 * Math.min(2, devicePixelRatio || 1))));
  const figure = (f, titre) => { const s = contours(g, p, b), i = el('img', { src: adressePhoto(f.nom, b, px), alt: `Photo aérienne du ${T.jourTexte(f.date)}, ${cote} mètres de côté`, decoding: 'async' }); i.addEventListener('error', () => i.replaceWith(el('p', { class: 'petit', style: 'padding:12px', texte: 'Photo indisponible.' }))); return el('figure', {}, [el('div', { class: 'photo' }, [i, s]), el('figcaption', {}, [el('b', { texte: titre }), T.jourTexte(f.date), f.note && el('span', { class: 'petit', texte: ` ${f.note}` })])]); };
  const b0 = bouton('Cacher les contours', () => { const o = ou.classList.toggle('sans-contour'); b0.textContent = o ? 'Montrer les contours' : 'Cacher les contours'; }, 'ch-b3');
  ou.replaceChildren(figure(avant, 'Avant'), figure(apres, 'Après')); ou.nextElementSibling?.classList.contains('sous-photos') && ou.nextElementSibling.remove(); ou.after(el('p', { class: 'petit sous-photos' }, [`Photos de l’IGN, ${cote} m de côté. `, b0]));
}
function contours(g, p, [x0, y0, x1, y1]) {
  const NS = 'http://www.w3.org/2000/svg', s = doc.createElementNS(NS, 'svg'), k = (n, a, t) => { const e = doc.createElementNS(NS, n); for (const [i, v] of Object.entries(a)) e.setAttribute(i, v); if (t) e.textContent = t; s.append(e); }, c = x1 - x0, X = (x) => (x - x0).toFixed(1), Y = (y) => (y1 - y).toFixed(1); s.setAttribute('viewBox', `0 0 ${c} ${y1 - y0}`); s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--lettre', `${(c * .075).toFixed(1)}px`);
  for (const z of g.zones) { const d = z.contour.map((a) => `M${a.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}Z`).join(''); k('path', { d, class: 'c0' }); k('path', { d, class: `c1 ${z.sens}` }); }
  if (p) { k('line', { x1: X(p.a[0]), y1: Y(p.a[1]), x2: X(p.b[0]), y2: Y(p.b[1]), class: 'axe' }); for (const [t, q] of [['A', p.a], ['B', p.b]]) k('text', { x: Math.max(c * .05, Math.min(c * .95, +X(q[0]))), y: Math.max(c * .08, Math.min(c * .97, +Y(q[1]))), class: 'bout', 'text-anchor': 'middle' }, t); }
  return s;
}
/** Toujours consulté au moment où la fiche s'ouvre, même pour une commune déjà mesurée : son fichier ne contient rien du BRGM. */
async function poserConnu(g, dates, ou, ici) {
  const [x, y] = g.principale.centre, cle = `${Math.round(x)},${Math.round(y)}`, p = g.zones.flatMap((z) => z.contour[0]), x0 = Math.min(...p.map((q) => q[0])), y0 = Math.min(...p.map((q) => q[1])), sortie = SORTIE;
  if (!CROISES.has(cle)) CROISES.set(cle, await consulter({ x0, y0, n: Math.max(...p.map((q) => q[0])) - x0, m: Math.max(...p.map((q) => q[1])) - y0 }, [x, y], { insee: COMMUNE?.insee })); const r = CROISES.get(cle); if (muettes(r).length) CROISES.delete(cle); if (!ici()) return;
  const c = g.zones[0].croisement ? connuDe(sortie, g, dates, r) : croiser(g.zones, r, dates), ok = Object.keys(SOURCES).filter((k) => !c.panne.includes(k)).map((k) => nomSource(k, r));
  ou.replaceChildren(...c.phrases.map((t) => el('p', { texte: t })), ...(r.avis ? [el('p', { class: 'petit', texte: r.avis })] : []), ...(ok.length ? [el('p', { class: 'petit', texte: `Sources consultées : ${ok.join(' ; ')}.` })] : []));
}

// ═════════ Ce que vaut la mesure ═════════
/** Tout vient de donnees/epreuve.json, et du fichier de la commune pour ce qui ne vaut que pour elle ou pour ses creux : aucun nombre ni aucune conclusion de l'épreuve n'est écrit ici. */
function fiabilite() {
  const e = MODE === 'photos' ? CREUX.capacite : EPREUVE; if (!e?.phrases?.length) { $('fiable').replaceChildren(encadre('ch-a-verifier', el('p', {}, [el('strong', { texte: 'Épreuve en cours.' }), ' Nous vérifions la page sur des mouvements de terrain connus et sur des lieux tirés au sort. Les chiffres seront écrits ici, bons ou mauvais.'])), el('p', { texte: 'En attendant, prenez chaque trace comme une question à poser sur place, pas comme une réponse.' })); return; }
  $('fiable').replaceChildren(el('p', { texte: 'Nous avons mis l’outil à l’épreuve.' }), el('ul', { class: 'phrases' }, [...e.phrases, MODE === 'photos' ? CREUX.note : SORTIE?.ici].filter(Boolean).map((t) => el('li', { texte: t }))), ...(e.a_confirmer ? [encadre('ch-a-verifier', el('p', {}, [el('strong', { texte: 'À confirmer. ' }), e.a_confirmer]))] : []), ...(e.limites ? [el('p', { class: 'petit', texte: e.limites })] : []));
}
const doute = (t) => [el('p', { texte: t }), versFiable()];
const versFiable = () => bouton('Ce que vaut cette mesure', () => { fermerCarte(false); $('bloc-fiable').scrollIntoView({ block: 'start' }); $('t-fiable').focus({ preventScroll: true }); }, 'ch-b3');

// ═════════ Départ ═════════
function brancher() {
  const champ = $('commune'), ou = $('suggestions'); let minuteur = null;
  const vider = () => { ou.replaceChildren(); ou.hidden = true; }, etat = (t) => { ou.hidden = false; ou.replaceChildren(el('li', { class: 'petit', style: 'padding:10px 14px', texte: t })); };
  const proposer = (l) => { if (!l.length) { etat('Aucune commune à ce nom.'); return; } ou.hidden = false; ou.replaceChildren(...l.map((c) => el('li', {}, el('button', { type: 'button', clic: () => { vider(); choisirCommune(c); } }, [c.nom, el('small', { texte: c.contexte || c.insee })])))); };
  champ.addEventListener('input', () => { clearTimeout(minuteur); const q = champ.value.trim(); if (q.length < 3 || /^\d/.test(q)) { vider(); return; } minuteur = setTimeout(async () => { try { const l = await chercher(q); if (champ.value.trim() === q && doc.activeElement === champ) proposer(l); } catch { etat('La recherche ne répond pas. Vérifiez votre connexion.'); } }, 350); });
  $('f-commune').addEventListener('submit', async (e) => { e.preventDefault(); clearTimeout(minuteur); const q = champ.value.trim(); if (q.length < 2) { champ.focus(); return; } try { const l = await chercher(q), simple = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, ''), memes = l.filter((c) => simple(c.nom) === simple(q)); if (l.length === 1 || memes.length === 1) { vider(); choisirCommune(memes[0] || l[0]); } else proposer(l); } catch { etat('La recherche ne répond pas. Vérifiez votre connexion.'); } });
  doc.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (!ou.hidden) vider(); else fermerCarte(false); }); doc.addEventListener('click', (e) => { if (!$('f-commune').contains(e.target)) vider(); });
  const localiser = async () => { const p = await position(); if (!p) { dire('exemples', 'Position indisponible : autorisez-la dans le navigateur, ou tapez votre commune.'); return; } try { const c = await communeDuPoint(...K.versLambert(p.lon, p.lat)); if (c) await choisirCommune(c, { lieu: [p.lon, p.lat], sien: true }); else dire('exemples', 'Aucune commune de France à cet endroit.'); } catch { dire('exemples', 'La recherche ne répond pas. Vérifiez votre connexion.'); } };
  fichier('mesures/index.json').catch(() => null).then((j) => { const l = j?.communes || []; $('exemples').replaceChildren(bouton('Je suis sur place : me localiser', localiser, 'ch-b3'), ...(l.length ? [el('span', { texte: `Déjà mesurée${l.length > 1 ? 's' : ''} en entier :` }), ...l.map((c) => bouton(c.nom, () => choisirCommune({ insee: c.insee, nom: c.nom, lon: c.lon, lat: c.lat }), 'ch-b3'))] : []));
    const x = j?.exemple; if (x) $('voir-exemple').addEventListener('click', () => choisirCommune({ ...l.find((c) => c.insee === x.insee) }, { lieu: x.lieu, exemple: true })); else $('apercu').hidden = true; });
  $('carte-ouvrir').addEventListener('click', ouvrirCarte); $('carte-fermer').addEventListener('click', () => fermerCarte(false)); $('tout-voir').addEventListener('click', () => CARTE.toutVoir()); $('localiser').addEventListener('click', () => CARTE.localiser());
  for (const f of ['plan', 'photo']) $(`fond-${f}`).addEventListener('click', () => { CARTE.fond(f); for (const k of ['plan', 'photo']) $(`fond-${k}`).setAttribute('aria-pressed', String(k === f)); });
}
/** Suit l'adresse : à l'ouverture, puis quand un lien est collé dans le même onglet ou qu'on revient en arrière. */
async function suivreAdresse(ouverture = false) {
  const h = new URLSearchParams(location.hash.slice(1)), insee = (h.get('insee') || '').toUpperCase(), l = (h.get('lieu') || '').split(',').map(Number), lieu = l.length === 2 && l.every((v) => Number.isFinite(v) && v) ? l : null, vue = h.get('vue') === 'photos' ? 'photos' : 'laser';
  if (!INSEE.test(insee) && (ouverture || (location.hash.length > 1 && !h.has('insee')))) return;           // un lien interne (« aller au contenu ») n'est pas une commune
  const n = ++tour; arreter(); VUE = null; if (!ouverture) fermerCarte(false);
  if (!INSEE.test(insee)) { COMMUNE = null; SORTIE = null; CREUX = null; MODE = 'laser'; fiabilite(); $('commune').value = ''; $('reponse').hidden = true; $('travail').hidden = true; $('bloc-comment').hidden = false; doc.title = TITRE; return; }
  if (COMMUNE?.insee === insee) { choisirCommune(COMMUNE, { lieu, vue }); return; }
  const direLien = (t) => { $('travail').hidden = true; $('reponse').className = 'reponse'; $('reponse').hidden = false; $('reponse').replaceChildren(el('p', { texte: t })); };
  COMMUNE = null; SORTIE = null; CREUX = null; MODE = 'laser'; fiabilite(); $('commune').value = ''; $('bloc-comment').hidden = true; doc.title = TITRE; direLien('Lecture de la commune du lien…');
  try { const c = await communeDe(`code_insee='${insee}'`); if (n !== tour) return; if (c) choisirCommune(c, { lieu, vue }); else direLien('La commune du lien n’existe pas, ou plus. Tapez son nom.'); } catch { if (n === tour) direLien('La commune du lien ne se charge pas. Tapez son nom, ou rechargez la page.'); }
}
async function demarrer() {
  brancher(); window.addEventListener('hashchange', () => suivreAdresse()); suivreAdresse(true); EPREUVE = await fichier('epreuve.json').catch(() => null); fiabilite();
}
demarrer();
