// InfraCarto — mouvements de terrain : la carte (Leaflet, fonds de l'IGN). Elle montre la commune, voile les dalles où l'on ne peut pas
// comparer, dessine le carré mesuré et les zones, et dit où l'on a touché. Aucun calcul ici.
import * as K from './ecart.mjs';
import { rang } from './mesure.mjs';

const wmts = (couche, format) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/${format}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
export const COULEURS = { perte: '#b45309', gain: '#1d4ed8' };
const NUIT = '#0f172a', JAUNE = '#fde047', ZOOM_CONTOURS = 15;
export const latlng = ([x, y]) => { const [lo, la] = K.versDegres(x, y); return [la, lo]; };

/** toucher(lon, lat) : un endroit libre de la carte ; choisir(groupe, zone) : un endroit déjà mesuré, et la zone touchée ; agrandir() : l'aperçu du téléphone. */
export function creerCarte({ element, tactile, toucher, choisir, agrandir, dire }) {
  const L = window.L; if (!L) return null;
  const carte = L.map(element, { preferCanvas: true, dragging: !tactile, touchZoom: !tactile, scrollWheelZoom: false, doubleClickZoom: false, zoomSnap: .5, renderer: L.canvas({ tolerance: tactile ? 10 : 4, padding: .3 }) }).setView([46.6, 2.5], 5);
  carte.attributionControl.setPrefix(false); carte.zoomControl.setPosition('topright');
  for (const [b, t] of [[carte.zoomControl._zoomInButton, 'Agrandir'], [carte.zoomControl._zoomOutButton, 'Réduire']]) { b.title = t; b.setAttribute('aria-label', t); }
  if (!tactile) { carte.on('click', () => carte.scrollWheelZoom.enable()); element.addEventListener('mouseleave', () => carte.scrollWheelZoom.disable()); }      // la molette fait défiler la page tant qu'on n'a pas touché la carte
  const fonds = { plan: L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png'), { maxZoom: 19, attribution: '© IGN, Plan IGN' }), photo: L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg'), { maxZoom: 19, attribution: '© IGN, photographies aériennes' }) };
  const [voile, limite, cadre, zones, coupe, moi] = Array.from({ length: 6 }, () => L.layerGroup().addTo(carte));
  let fond = 'plan', plein = !tactile, etendue = null, groupes = [], choisi = null, zoneChoisie = null, numeros = false; fonds.plan.addTo(carte);

  carte.on('click', (e) => { if (!plein) agrandir(); else toucher(e.latlng.lng, e.latlng.lat); });
  element.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.target !== element) return; e.preventDefault(); const c = carte.getCenter(); if (plein) toucher(c.lng, c.lat); else agrandir(); });      // au clavier : les flèches déplacent, Entrée mesure au milieu
  const surZone = (g, z) => (e) => { L.DomEvent.stopPropagation(e); if (plein) choisir(g, z); else agrandir(); };
  function dessinerZones() {
    zones.clearLayers(); const pres = carte.getZoom() >= ZOOM_CONTOURS;
    for (const g of [...groupes.filter((x) => x !== choisi), ...(choisi ? [choisi] : [])]) {
      const la = g === choisi;
      if (!pres) { L.marker(latlng((la && zoneChoisie || g.principale).centre), { keyboard: false, zIndexOffset: la ? 9000 : 8000 - 2000 * rang(g), icon: L.divIcon({ className: `pointe ${(la && zoneChoisie || g.principale).sens}${la ? ' ici' : rang(g) > 2 ? ' moindre' : ''}`, iconSize: [32, 32] }) }).on('click', surZone(g)).addTo(zones); continue; }
      for (const z of g.zones) {
        const p = z.contour.map((a) => a.map(latlng)), fort = la && (!zoneChoisie || z === zoneChoisie); L.polygon(p, { color: '#fff', weight: fort ? 7 : 5, opacity: .95, fill: false, interactive: false }).addTo(zones);
        L.polygon(p, { color: COULEURS[z.sens], weight: fort ? 3.5 : 2.5, fillColor: COULEURS[z.sens], fillOpacity: fond === 'photo' ? .18 : .32 }).on('click', surZone(g, z)).addTo(zones);
      }
      if (numeros && !la) L.marker(latlng(g.principale.centre), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'numero', html: String(groupes.indexOf(g) + 1), iconSize: null }) }).addTo(zones);
    }
  }
  let pres = false; carte.on('zoomend', () => { const p = carte.getZoom() >= ZOOM_CONTOURS; if (p !== pres) { pres = p; dessinerZones(); } });
  const boite = (g) => L.latLngBounds(g.zones.flatMap((z) => z.contour.flat().map(latlng)));
  const cadrer = (b, max = 17) => { if (b?.isValid()) carte.fitBounds(b, { padding: [18, 18], maxZoom: max, animate: false }); };
  const api = {
    carte,
    /** contour : anneaux en degrés [[lon, lat], …] ; dalles : { X, Y } en kilomètres, celles où l'on ne peut pas comparer. */
    commune(contour, dalles, recadrer = true) {
      voile.clearLayers(); limite.clearLayers();
      for (const { X, Y } of dalles) L.polygon([[X, Y], [X + 1, Y], [X + 1, Y + 1], [X, Y + 1]].map(([a, b]) => latlng([a * 1000, b * 1000])), { stroke: false, fillColor: NUIT, fillOpacity: .3, interactive: false }).addTo(voile);
      const p = contour.map((a) => a.map(([lo, la]) => [la, lo])); L.polygon(p, { color: NUIT, weight: 2.5, fill: false, interactive: false }).addTo(limite); etendue = L.latLngBounds(p.flat()); if (recadrer) cadrer(etendue);
    },
    centrer(lon, lat, zoom = 13) { carte.setView([lat, lon], zoom, { animate: false }); },
    /** Le carré qu'on mesure (ou null). « loin » : on s'approche s'il est trop petit à l'écran pour voir ce qu'on a touché. */
    carre(g, { approcher = false } = {}) {
      cadre.clearLayers(); if (!g) return; const p = [[g.x0, g.y0], [g.x0 + g.n, g.y0], [g.x0 + g.n, g.y0 + g.m], [g.x0, g.y0 + g.m]].map(latlng);
      L.polygon(p, { color: NUIT, weight: 5, fill: false, interactive: false }).addTo(cadre); L.polygon(p, { color: JAUNE, weight: 2.5, fill: false, interactive: false }).addTo(cadre); if (approcher && carte.getZoom() < 15.5) cadrer(L.latLngBounds(p));
    },
    zones(liste, avecNumeros = false) { groupes = liste; numeros = avecNumeros; choisi = null; zoneChoisie = null; coupe.clearLayers(); pres = carte.getZoom() >= ZOOM_CONTOURS; dessinerZones(); },
    choisir(g, { aller = true, zone = null } = {}) { choisi = g; zoneChoisie = zone; coupe.clearLayers(); if (g && aller) cadrer(boite(zone ? { zones: [zone] } : g).pad(.6), 17); dessinerZones(); },
    coupe(p) { coupe.clearLayers(); if (!p) return; const l = [latlng(p.a), latlng(p.b)]; L.polyline(l, { color: '#fff', weight: 5, interactive: false }).addTo(coupe); L.polyline(l, { color: NUIT, weight: 2, dashArray: '6 5', interactive: false }).addTo(coupe); },
    toutVoir() { cadrer(etendue); },
    fond(nom) { fonds[fond].remove(); fond = nom; fonds[fond].addTo(carte).bringToBack(); dessinerZones(); },
    /** La carte plein écran d'un téléphone se déplace au doigt ; l'aperçu, non : le doigt fait défiler la page. */
    libre(oui) { plein = oui; for (const x of ['dragging', 'touchZoom']) carte[x][oui ? 'enable' : 'disable'](); carte.invalidateSize({ animate: false }); },
    /** Montre la position, et la rend (longitude, latitude) ; null si elle n'est pas disponible. */
    async localiser() {
      dire('Recherche de votre position…'); const p = await position(); if (!p) { dire('Position indisponible : autorisez-la dans le navigateur.'); return null; }
      moi.clearLayers(); L.circle([p.lat, p.lon], { radius: p.precision, color: '#0284c7', weight: 1, fillOpacity: .12, interactive: false }).addTo(moi); L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#0284c7', fillOpacity: 1, interactive: false }).addTo(moi);
      carte.setView([p.lat, p.lon], 16, { animate: false }); dire(`Vous êtes au point bleu, à ${Math.round(p.precision)} m près. Touchez l’endroit à mesurer.`); return p;
    },
  };
  return api;
}
/** La position de l'appareil : rien ne part, sinon la demande des fonds de carte autour. */
export const position = () => new Promise((ok) => { if (!navigator.geolocation) return ok(null); navigator.geolocation.getCurrentPosition(({ coords: c }) => ok({ lon: c.longitude, lat: c.latitude, precision: c.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 12000 }); });
