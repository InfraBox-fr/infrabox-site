// La carte du réseau d'une DIR, d'une région, d'une société d'autoroute ou d'un département : ses routes et les objets posés dessus, sans
// choisir de commune. Ouverte par accueil.mjs (adresse « #pilier-donnees/<famille>/<réseau> ») dans le tiroir de la
// rubrique Données. Fichiers : donnees/reseaux-carte/<réseau>.json, faits par outils/reseaux_carte.py, où la règle est écrite.
// Un département (« departement-84 ») n'a que ses ponts : donnees/ponts-departements/84.json, faits par outils/ponts_departements.py.
import { nombreFr, dateFr, adresseDe } from './accueil-calcul.mjs';

// Famille de la rubrique → les sortes d'objets du fichier, de la principale à la seconde ; « source » : qui les a relevés.
export const FAMILLES = {
  ponts: { nom: 'Ponts', source: 'ign', sortes: ['ponts'] },
  panneaux: { nom: 'Panneaux et feux', source: 'osm', sortes: ['panneaux', 'feux'] },
  candelabres: { nom: 'Éclairage public', source: 'osm', sortes: ['candelabres'] },
  signalisation_horizontale: { nom: 'Passages piétons et ralentisseurs', source: 'osm', sortes: ['passages', 'ralentisseurs'] },
};
export const NOMS = { ponts: ['pont', 'ponts'], panneaux: ['panneau', 'panneaux'], feux: ['feu', 'feux'], candelabres: ['candélabre', 'candélabres'], passages: ['passage piéton', 'passages piétons'], ralentisseurs: ['ralentisseur', 'ralentisseurs'] };
export const LICENCES = {
  ign: { producteurs: 'IGN, BD TOPO ; points de repère : ministère chargé des transports', licence: 'Licence Ouverte 2.0' },
  osm: { producteurs: '© contributeurs OpenStreetMap ; routes : IGN ; points de repère : ministère chargé des transports', licence: 'ODbL 1.0, partage à l’identique des bases dérivées' },
};
const TITRE = { principal: '#0284c7', second: '#ea580c', dessus: '#64748b', route: '#0f172a' };
const DEPARTEMENT = /^departement-(\d\d|2[AB]|97\d)$/;
export const estIdentifiant = (id) => /^[a-z][a-z-]{1,40}$/.test(String(id || '')) || DEPARTEMENT.test(String(id || ''));
/** Les familles qu'a la carte : toutes pour un réseau, les ponts pour un département. */
export const famillesDe = (id) => (DEPARTEMENT.test(id) ? ['ponts'] : Object.keys(FAMILLES));
const licenceDe = (id, source) => (DEPARTEMENT.test(id) ? { producteurs: 'IGN, BD TOPO (ponts et points de repère)', licence: 'Licence Ouverte 2.0' } : LICENCES[source]);
/** L'adresse de l'encart du réseau : « #dir=dir-centre-est ». */
export const adresseDuReseau = (id) => adresseDe(DEPARTEMENT.test(id) ? { type: 'departement', code: DEPARTEMENT.exec(id)[1] } : { type: /^(dir|etat)-/.test(id) ? 'dir' : /^region-/.test(id) ? 'region' : 'autoroute', code: id });
const compte = (n, sorte) => `${nombreFr(n)}\u00a0${NOMS[sorte][n > 1 ? 1 : 0]}`;

/** Le fichier, prêt à dessiner : lignes en [lat, lon], objets nommés. */
export function lire(f) {
  const lignes = f.trace.map((t) => { let x = 0, y = 0; const l = []; for (let i = 0; i < t.length; i += 2) { x += t[i]; y += t[i + 1]; l.push([y / 1e5, x / 1e5]); } return l; });
  const objets = [];
  for (const [sorte, l] of Object.entries(f.objets)) for (const [x, y, route, pr, ...reste] of l) {
    const o = { sorte, lat: y / 1e6, lon: x / 1e6, route: f.routes[route] || 'Bretelle', pr };
    objets.push(sorte === 'ponts' ? { ...o, porte: reste[0] === 1, longueur: reste[1], tabliers: reste[2], nom: reste[3] } : { ...o, id: reste[0], detail: reste[1] });
  }
  return { id: f.id, nom: f.nom, km: f.km, dates: f.dates, lignes, objets };
}
export const objetsDe = (r, famille, route = '') => r.objets.filter((o) => FAMILLES[famille].sortes.includes(o.sorte) && (!route || o.route === route));
/** Les routes du réseau qui portent des objets de cette famille, dans l'ordre du fichier. */
export const routesDe = (r, famille) => [...new Map(objetsDe(r, famille).map((o) => [o.route, 0])).keys()].sort((a, b) => (a === 'Bretelle') - (b === 'Bretelle') || a.localeCompare(b, 'fr', { numeric: true }));

/** Ce que la carte montre, et ce qu'elle ne dit pas. */
export function phrases(r, famille, route = '') {
  const l = objetsDe(r, famille, route), la = route === 'Bretelle' ? 'vos bretelles' : /^A/.test(route) ? `l’${route}` : route ? `la ${route}` : 'vos routes';
  if (famille === 'ponts') {
    const p = l.filter((o) => o.porte), dessus = l.length - p.length;
    return [`${compte(p.length, 'ponts')} ${p.length > 1 ? 'portent' : 'porte'} ${la} (${nombreFr(p.reduce((s, o) => s + o.tabliers, 0))} tabliers).`,
      DEPARTEMENT.test(r.id) ? 'En ville, une départementale est souvent entretenue par la commune.' : '',
      dessus ? `${nombreFr(dessus)} autre${dessus > 1 ? 's passent' : ' passe'} au-dessus, en gris : un pont appartient en principe à la voie qu’il porte.` : '',
      DEPARTEMENT.test(r.id) ? 'Relevé de l’IGN, à compléter : il y manque les buses, environ un petit pont sur cinq (moins de 10\u00a0m) et l’état des ponts.' : '',
      DEPARTEMENT.test(r.id) ? (p.some((o) => o.pr) ? 'Points de repère calculés d’après l’IGN : à vérifier avant un arrêté.' : 'Sans points de repère : l’IGN n’en a pas ici.') : '',
      DEPARTEMENT.test(r.id) ? '' : `Relevé de l’IGN : les buses et les petits ouvrages sous remblai n’y sont pas, ni l’état des ponts.${/^dir-/.test(r.id) && !route ? ' À comparer avec votre propre liste : trois DIR (Nord, Massif Central, Nord-Ouest) publient leur nombre d’ouvrages, et nos tabliers en font 77 à 97 %.' : ''}`].filter(Boolean);
  }
  const [un, deux] = FAMILLES[famille].sortes, n = (s) => l.filter((o) => o.sorte === s).length;
  const peu = !route && ['panneaux', 'candelabres'].includes(un) && n(un) < r.km;
  return [`${compte(n(un), un)}${deux ? ` et ${compte(n(deux), deux)}` : ''} notés par des bénévoles${route ? ` sur ${la}` : ''}.`,
    peu ? `C’est trop peu pour un inventaire : votre réseau fait ${nombreFr(r.km)}\u00a0km.` : 'Liste à compléter : des objets manquent sûrement.'];
}

export function geojson(r, famille, route = '') {
  const s = FAMILLES[famille].source;
  return { type: 'FeatureCollection', metadata: { reseau: r.nom, famille: FAMILLES[famille].nom, sources_et_licence: { ...licenceDe(r.id, s), date_derniere_mise_a_jour_donnees: r.dates[s] } },
    features: objetsDe(r, famille, route).map((o) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [o.lon, o.lat] }, properties: { TYPE_OBJET: NOMS[o.sorte][0], ROUTE: o.route, POINT_DE_REPERE: o.pr,
      ...(o.sorte === 'ponts' ? { POSITION: o.porte ? 'porte la route' : 'passe au-dessus', LONGUEUR_M: o.longueur, TABLIERS: o.tabliers, NOM: o.nom } : { DETAIL_OSM: o.detail, ID_OSM: o.id }), LATITUDE: o.lat, LONGITUDE: o.lon } })) };
}

// ═════════ L'affichage ═════════
const el = (balise, attributs = {}, enfants = []) => { const n = document.createElement(balise); for (const [k, v] of Object.entries(attributs)) if (k === 'texte') n.textContent = v; else if (v !== null && v !== undefined) n.setAttribute(k, v); n.append(...enfants.filter(Boolean)); return n; };
const fichiers = {};
let CARTE = null;
const charger = (id) => (fichiers[id] ||= fetch(`accueil/donnees/${DEPARTEMENT.test(id) ? `ponts-departements/${DEPARTEMENT.exec(id)[1]}` : `reseaux-carte/${id}`}.json`).then((x) => { if (!x.ok) throw new Error(String(x.status)); return x.json(); }).then(lire).catch((e) => { delete fichiers[id]; throw e; }));

/** Ouvre la carte du réseau ; faux si la famille n'en a pas (l'appelant ouvre alors la page habituelle). */
export function ouvrir(famille, id) {
  if (!estIdentifiant(id) || !famillesDe(id).includes(famille)) return false;
  const tiroir = document.getElementById('data-drawer'), contenu = document.getElementById('drawer-content');
  if (typeof window.invPlacerTiroir === 'function') window.invPlacerTiroir(famille);
  tiroir.classList.remove('hidden');
  const montrer = (...n) => { contenu.replaceChildren(...n); tiroir.scrollIntoView({ block: 'start', behavior: 'instant' }); };
  montrer(el('p', { class: 'text-sm text-slate-600', role: 'status', texte: 'La carte de votre réseau arrive…' }));
  charger(id).then((r) => { dessiner(contenu, r, famille); tiroir.scrollIntoView({ block: 'start', behavior: 'instant' }); }, () => montrer(el('p', { class: 'text-sm text-slate-600', role: 'alert', texte: 'La carte de votre réseau ne répond pas pour le moment. Rechargez la page.' })));
  return true;
}

function dessiner(contenu, r, famille) {
  const f = FAMILLES[famille], titre = el('h3', { class: 'text-xl font-black text-slate-900', tabindex: '-1', texte: `${f.nom} : ${r.nom}` }), texte = el('div', { class: 'text-sm text-slate-600 space-y-1', 'aria-live': 'polite' });
  const choix = (id, nom, options, valeur, agir) => { const s = el('select', { id, class: 'w-full px-3 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900' }, options.map(([v, t]) => el('option', { value: v, texte: t }))); s.value = valeur; s.addEventListener('change', () => agir(s.value)); return el('div', { class: 'flex-1' }, [el('label', { for: id, class: 'block text-sm font-bold text-slate-900 mb-1.5', texte: nom }), s]); };
  const bouton = (nom, agir) => { const b = el('button', { type: 'button', class: 'px-4 py-3 bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold rounded-xl', texte: nom }); b.addEventListener('click', agir); return b; };
  let route = '';
  const nomFichier = () => `${famille}-${r.id}${route ? `-${route.toLowerCase()}` : ''}`, carte = el('div', { class: 'bg-slate-100 border border-slate-200 rounded-xl', style: 'height:min(460px,65vh)', role: 'region', 'aria-label': `Carte : ${f.nom}, ${r.nom}` });
  const legende = el('p', { class: 'text-xs text-slate-600' }), lic = licenceDe(r.id, f.source), familles = famillesDe(r.id);
  contenu.replaceChildren(el('div', { class: 'space-y-4' }, [el('div', { class: 'pr-8' }, [el('a', { href: adresseDuReseau(r.id), class: 'inline-block mb-3 text-sm font-bold text-sky-700 underline', texte: `Retour à la page ${r.nom}` }), titre]), texte,
    el('div', { class: 'flex flex-col sm:flex-row gap-3' }, [
      familles.length > 1 && choix('reseau-famille', 'Objets', familles.map((k) => [k, FAMILLES[k].nom]), famille, (k) => { history.replaceState(null, '', `#pilier-donnees/${k}/${r.id}`); dessiner(contenu, r, k); document.getElementById('reseau-famille').focus(); }),
      choix('reseau-route', 'Route', [['', 'Toutes les routes'], ...routesDe(r, famille).map((x) => [x, `${x === 'Bretelle' ? 'Bretelles' : x} (${nombreFr(objetsDe(r, famille, x).length)})`])], '', (x) => { route = x; poser(true); })].filter(Boolean)),
    carte, legende,
    el('div', { class: 'flex flex-wrap gap-3' }, [bouton('Tableau (CSV, Excel)', () => window.saveBlob(window.geojsonToCsv(geojson(r, famille, route)), `${nomFichier()}.csv`, 'text/csv;charset=utf-8')), bouton('Carte (GeoJSON, SIG)', () => window.saveBlob(JSON.stringify(geojson(r, famille, route)), `${nomFichier()}.geojson`, 'application/geo+json'))]),
    el('p', { class: 'text-xs text-slate-600', texte: `Source : ${lic.producteurs}. ${lic.licence}. Données du ${dateFr(r.dates[f.source])}. InfraCarto n’est affilié à aucun de ces producteurs, ni à ce gestionnaire.` })]));
  const L = window.L;
  if (CARTE) { CARTE.remove(); CARTE = null; }
  let points = null;
  const cadreEntier = () => L.latLngBounds(r.lignes.length ? r.lignes.flat() : r.objets.map((o) => [o.lat, o.lon]));   // sans tracé (un département) : ses ponts
  if (L) {
    CARTE = L.map(carte, { preferCanvas: true });
    L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', { minZoom: 2, maxZoom: 19, attribution: `© IGN${f.source === 'osm' ? ' · © contributeurs OpenStreetMap' : ''}` }).addTo(CARTE);
    if (r.lignes.length) L.polyline(r.lignes, { color: TITRE.route, weight: 2, opacity: 0.7, interactive: false }).addTo(CARTE);
    CARTE.fitBounds(cadreEntier(), { padding: [12, 12] });
    points = L.layerGroup().addTo(CARTE);
    // La carte prend sa taille après l'ouverture du tiroir : on recadre alors sur le réseau.
    const celle = CARTE; setTimeout(() => { if (CARTE !== celle || route) return; celle.invalidateSize(); celle.fitBounds(cadreEntier(), { padding: [12, 12] }); }, 150);
  } else carte.replaceChildren(el('p', { class: 'text-sm text-slate-600 p-4', texte: 'La carte ne s’affiche pas ici. Les deux fichiers restent à télécharger.' }));
  const couleur = (o) => (o.sorte === 'ponts' ? (o.porte ? TITRE.principal : TITRE.dessus) : o.sorte === f.sortes[0] ? TITRE.principal : TITRE.second);
  function poser(cadrer) {
    texte.replaceChildren(...phrases(r, famille, route).map((t) => el('p', { texte: t })));
    if (!L) return;
    const l = objetsDe(r, famille, route); points.clearLayers();
    // Les objets « au-dessus » d'abord : ils passent sous les autres.
    for (const o of [...l].sort((a, b) => (a.porte === false ? 0 : 1) - (b.porte === false ? 0 : 1))) L.circleMarker([o.lat, o.lon], { radius: 5, color: '#ffffff', weight: 1, fillColor: couleur(o), fillOpacity: 0.9 }).bindPopup(() => fiche(o)).addTo(points);
    if (cadrer) CARTE.fitBounds(l.length && route ? L.latLngBounds(l.map((o) => [o.lat, o.lon])) : cadreEntier(), { padding: [12, 12], maxZoom: 16 });
  }
  const puce = (c, t) => el('span', { class: 'inline-flex items-center gap-1 mr-3' }, [el('span', { class: 'inline-block w-2.5 h-2.5 rounded-full', style: `background:${c}` }), t]);
  legende.replaceChildren(...(famille === 'ponts' ? [puce(TITRE.principal, 'porte votre route'), r.objets.some((o) => o.porte === false) && puce(TITRE.dessus, 'passe au-dessus')].filter(Boolean) : f.sortes.map((s, i) => puce(i ? TITRE.second : TITRE.principal, NOMS[s][1]))), ...(r.lignes.length ? [puce(TITRE.route, 'votre réseau')] : []));
  poser(false);
}
function fiche(o) {
  const nom = NOMS[o.sorte][0], l = [`${o.route}${o.pr ? `, PR ${o.pr}` : ''}`];
  if (o.sorte === 'ponts') l.push(o.porte ? `Porte votre route, ${o.longueur}\u00a0m${o.tabliers > 1 ? `, ${o.tabliers} tabliers` : ''}` : 'Passe au-dessus de votre route'); else if (o.detail) l.push(o.detail);
  const osm = /^([nwr])(\d+)$/.exec(o.id || '');
  return el('div', {}, [el('strong', { texte: o.nom || nom[0].toUpperCase() + nom.slice(1) }), ...l.map((t) => el('div', { texte: t })), osm && el('a', { href: `https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[osm[1]]}/${osm[2]}`, target: '_blank', rel: 'noopener', texte: 'Voir sur OpenStreetMap' })]);
}
