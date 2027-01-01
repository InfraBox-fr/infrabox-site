// InfraCarto — débroussaillement d'un réseau : la carte (Leaflet, fond de l'IGN). Les contours des bandes ne sont lus qu'en agrandissant.
import * as C from './calcul.mjs';

const wmts = (couche, format) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/${format}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const ZOOM_CONTOURS = 15, ZOOM_PR = 13, VERT = '#15803d', JAUNE = '#fde047', GRIS = '#64748b';
const texte = (t) => document.createTextNode(t);

/** « contours(route) » : promesse des contours d'une route ; « dire(texte) » : le message sous la carte. */
export function creerCarte({ element, reseau, contours, dire, tactile }) {
  const L = window.L; if (!L) return null;
  const carte = L.map(element, { preferCanvas: true, dragging: !tactile, touchZoom: !tactile, scrollWheelZoom: false, renderer: L.canvas({ tolerance: tactile ? 12 : 5 }), zoomSnap: 0.5 });
  carte.attributionControl.setPrefix(false); carte.zoomControl.setPosition('topright'); carte.zoomControl._zoomInButton.title = 'Agrandir'; carte.zoomControl._zoomOutButton.title = 'Réduire';
  for (const [b, t] of [[carte.zoomControl._zoomInButton, 'Agrandir'], [carte.zoomControl._zoomOutButton, 'Réduire']]) b.setAttribute('aria-label', t);
  // La molette fait défiler la page tant qu'on n'a pas touché la carte.
  if (!tactile) { carte.on('click', () => carte.scrollWheelZoom.enable()); element.addEventListener('mouseleave', () => carte.scrollWheelZoom.disable()); }
  const fonds = { plan: L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png'), { maxZoom: 19, attribution: '© IGN, Plan IGN' }), photo: L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg'), { maxZoom: 19, attribution: '© IGN, photographies aériennes' }) };
  const axes = L.layerGroup().addTo(carte), traits = L.layerGroup().addTo(carte), surfaces = L.layerGroup().addTo(carte), bornes = L.layerGroup().addTo(carte), moi = L.layerGroup().addTo(carte);
  let fond = 'plan', selection = null, liste = [], choisi = null, etendue = null, tour = 0;
  const boites = new Map([...reseau.routes.values()].map((r) => [r.nom, L.latLngBounds(r.axes.flatMap((x) => x.pts.map(([y, x_]) => [y, x_])))]));
  const couleur = () => (fond === 'photo' ? JAUNE : VERT);

  const fiche = (m) => {
    const d = document.createElement('div'), b = document.createElement('b');
    b.textContent = `${m.route}${m.br ? ', bretelles' : ''}${m.a === null ? '' : `, PR ${m.debut} à ${m.fin}`}`; d.append(b);
    for (const t of [m.cote === '?' ? '' : `Côté ${C.nomCote(m.cote)}, PR croissants`, m.total.mesure ? `${C.ha(m.total.traiter, 2)} ha à traiter sur ${C.ha(m.total.mesure, 2)}` : `${C.ha(m.total.soumis, 2)} ha de surface soumise`, m.communes.join(', ')]) if (t) d.append(document.createElement('br'), texte(t));
    return d;
  };
  const ORANGE = '#ea580c', style = (m) => ({ color: m === choisi ? ORANGE : couleur(), weight: m === choisi ? 9 : 5, opacity: 1, lineCap: 'round' });

  function dessinerTraits() {
    traits.clearLayers(); const loin = carte.getZoom() < ZOOM_CONTOURS;
    for (const m of [...liste.filter((x) => x !== choisi), ...(choisi ? [choisi] : [])]) if (loin || m.a === null) {      // de près, les contours remplacent le trait
      const l = C.trace(reseau.routes.get(m.route), m).filter((x) => x.length > 1); if (!l.length) continue;
      if (fond === 'photo') L.polyline(l, { color: '#0f172a', weight: 8, opacity: 0.8, interactive: false }).addTo(traits);
      L.polyline(l, style(m)).bindPopup(() => fiche(m)).addTo(traits);
    }
  }
  function dessinerAxes() {
    axes.clearLayers();
    for (const r of reseau.routes.values()) for (const x of r.axes) L.polyline(x.pts.map(([y, z]) => [y, z]), { color: fond === 'photo' ? '#fff' : GRIS, weight: selection?.routes.has(r.nom) ? 2 : 1.2, opacity: 0.9, interactive: false }).addTo(axes);
  }
  function dessinerBornes() {
    bornes.clearLayers(); if (carte.getZoom() < ZOOM_PR) return;
    const vue = carte.getBounds(), poses = [], ici = (r) => (selection?.routes.has(r.nom) ? 0 : 1);       // les routes choisies d'abord ; deux étiquettes ne se recouvrent pas
    for (const r of [...reseau.routes.values()].sort((a, b) => ici(a) - ici(b))) if (boites.get(r.nom).intersects(vue)) for (const p of r.pr) {
      const q = C.trace(r, { a: p.a - 1, b: p.a + 1, cote: 'D' })[0]?.[0]; if (!q || !vue.contains(q)) continue;
      const { x, y } = carte.latLngToContainerPoint(q); if (poses.some(([u, v]) => Math.abs(u - x) < 86 && Math.abs(v - y) < 23)) continue; poses.push([x, y]);
      L.marker(q, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'pr-borne', html: `${r.nom} PR&nbsp;${p.n}`, iconSize: null, iconAnchor: [-6, 24] }) }).addTo(bornes);
    }
  }
  async function dessinerContours() {
    const n = ++tour; if (carte.getZoom() < ZOOM_CONTOURS || !selection) { surfaces.clearLayers(); return; }
    const vue = carte.getBounds(), routes = [...selection.routes.keys()].filter((r) => reseau.contours.includes(r) && boites.get(r).intersects(vue));
    try {
      const lus = await Promise.all(routes.map(async (r) => [r, await contours(r)])); if (n !== tour) return;
      surfaces.clearLayers();
      for (const [r, l] of lus) for (const c of C.contoursRetenus(reseau, selection, r, l)) {
        const p = c.anneaux.map((a) => a.map(([x, y]) => [y, x])); if (!vue.pad(0.3).intersects(L.latLngBounds(p[0]))) continue;
        const m = liste.find((q) => q.route === r && q.br === c.br && q.dep === c.dep && q.cote === c.cote && q.a !== null && q.a < c.b && q.b > c.a);
        const t = m && m === choisi ? ORANGE : couleur(); L.polygon(p, { color: t, weight: 1.5, fillColor: t, fillOpacity: 0.35 }).bindPopup(() => (m ? fiche(m) : texte(r))).addTo(surfaces);
      }
    } catch { if (n === tour) dire('Les contours des bandes ne se chargent pas. Vérifiez votre connexion à Internet, puis déplacez la carte.'); }
  }
  carte.on('zoomend', dessinerTraits); carte.on('moveend', () => { dessinerBornes(); dessinerContours(); });

  const cadrer = (b, max = 14) => { if (b?.isValid()) carte.fitBounds(b, { padding: [24, 24], maxZoom: max, animate: false }); };
  const boiteDe = (l) => L.latLngBounds(l.flatMap((m) => C.trace(reseau.routes.get(m.route), m).flat()));
  const api = {
    carte,
    fond(nom) { fonds[fond].remove(); fond = nom; fonds[fond].addTo(carte); element.classList.toggle('plan', fond === 'plan'); dessinerAxes(); dessinerTraits(); dessinerContours(); },
    montrer(s, morceaux, recadrer) {
      selection = s; liste = morceaux; choisi = null; let b = boiteDe(liste);
      if (!b.isValid()) for (const r of s.routes.keys()) b.extend(boites.get(r));
      etendue = b.isValid() ? b : [...boites.values()].reduce((x, y) => x.extend(y), L.latLngBounds([])); if (recadrer) cadrer(etendue); dessinerAxes(); dessinerTraits(); dessinerContours();
    },
    toutVoir() { choisi = null; cadrer(etendue); dessinerTraits(); dessinerContours(); },
    voirRoute(nom) { choisi = null; const l = liste.filter((m) => m.route === nom); cadrer(l.length && boiteDe(l).isValid() ? boiteDe(l) : boites.get(nom)); },
    voirMorceau(m) { choisi = liste.find((x) => x.route === m.route && x.br === m.br && x.cote === m.cote && x.dep === m.dep && x.a === m.a) || null; if (choisi) { cadrer(boiteDe([choisi]), 16); dessinerTraits(); dessinerContours(); } },
    /** La carte plein écran d'un téléphone se déplace au doigt ; l'aperçu, non : le doigt fait défiler la page. */
    libre(oui) { for (const x of ['dragging', 'touchZoom']) carte[x][oui ? 'enable' : 'disable'](); carte.invalidateSize({ animate: false }); if (oui && !choisi) cadrer(etendue); },
    localiser() {
      dire('Recherche de votre position…'); carte.locate({ enableHighAccuracy: true, timeout: 12000 });
      carte.once('locationfound', (e) => { carte.off('locationerror'); moi.clearLayers(); L.circle(e.latlng, { radius: e.accuracy, color: '#0284c7', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(moi); L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#0284c7', fillOpacity: 1 }).addTo(moi); carte.setView(e.latlng, 16); dire('Votre position reste dans votre appareil.'); });
      carte.once('locationerror', () => { carte.off('locationfound'); dire('Position indisponible : autorisez-la dans le navigateur.'); });
    },
  };
  fonds.plan.addTo(carte); element.classList.add('plan');
  return api;
}
