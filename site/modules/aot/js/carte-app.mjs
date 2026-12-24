// Carte « Je valorise mon domaine public » (lot 2 du module AOT) : la page.
// Chargement et calcul dans un fil de travail (carte-worker.mjs : la page reste fluide pendant le calcul de Pertuis),
// repli dans la page si le navigateur refuse les fils en module. Affichage Leaflet (copie locale du site), fond IGN.
// Un clic sur un objet ouvre sa fiche et le bouton « Rédiger l'acte » vers l'assistant prérempli (index.html).
// Aucun nom affiché hors des personnes publiques ; rien n'est enregistré.
import * as RG from './carte-regles.mjs';
import { chercherCommunes } from './carte-donnees.mjs';

const L = window.L;
const $ = s => document.querySelector(s);
const TEL = matchMedia('(max-width: 639.98px)');

function el(balise, attrs = {}, enfants = []) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'texte') e.textContent = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(enfants)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}

// ---------- Carte ----------
let CARTE = null, RENDU = null, COUCHES = null, FONDS = null, MODELE = null, SELECTION = null;
const wmts = (couche, fmt = 'image/png', style = 'normal') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=${encodeURIComponent(style)}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

function initCarte() {
  if (CARTE || !L) return;
  CARTE = L.map('carte', { zoomControl: true, preferCanvas: true, tap: true }).setView([43.55, 5.4], 9);
  RENDU = L.canvas({ padding: 0.3, tolerance: TEL.matches ? 10 : 5 });
  FONDS = {
    plan: L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE),
    ortho: L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' }),
    cadastre: L.tileLayer(wmts('CADASTRALPARCELS.PARCELLAIRE_EXPRESS', 'image/png', 'PCI vecteur'), { maxZoom: 19, opacity: 0.8, attribution: '© IGN — Parcellaire Express' }),
  };
  // « Me localiser » (géolocalisation du navigateur : rien n'est envoyé hors des tuiles de la zone)
  const Localiser = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const b = L.DomUtil.create('button', 'bouton-localiser leaflet-bar');
      b.type = 'button'; b.textContent = 'Me localiser'; b.title = 'Centrer la carte sur ma position';
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', () => CARTE.locate({ setView: true, maxZoom: 17, enableHighAccuracy: true }));
      return b;
    },
  });
  new Localiser().addTo(CARTE);
  let point = null;
  CARTE.on('locationfound', e => { if (point) point.remove(); point = L.circleMarker(e.latlng, { radius: 7, color: '#0369a1', fillColor: '#38bdf8', fillOpacity: 1, renderer: RENDU }).addTo(CARTE); });
  CARTE.on('locationerror', () => afficherEtat('Position non disponible (autorisation refusée ou signal absent).', 'orange'));
  CARTE.on('zoomend', majEpaisseurs);
  for (const r of document.querySelectorAll('input[name=fond]')) r.addEventListener('change', () => {
    const v = document.querySelector('input[name=fond]:checked').value;
    for (const k of ['plan', 'ortho']) { if (k === v) FONDS[k].addTo(CARTE); else FONDS[k].remove(); }
    FONDS[v].bringToBack();
  });
  $('#c-cadastre').addEventListener('change', e => { if (e.target.checked) FONDS.cadastre.addTo(CARTE); else FONDS.cadastre.remove(); });
}

const metresParPixel = () => 156543.03392 * Math.cos(CARTE.getCenter().lat * Math.PI / 180) / Math.pow(2, CARTE.getZoom());
function epaisseur(o) {
  const min = o.categorie === 'chemin' || o.categorie === 'indetermine' ? 2 : 3;
  return Math.max(min, Math.min(40, o.largeur / metresParPixel()));
}
function majEpaisseurs() {
  if (!COUCHES) return;
  COUCHES.troncons.eachLayer(l => { const o = l.feature.properties.objet; l.setStyle({ weight: epaisseur(o) + (l === SELECTION ? 3 : 0) }); });
}

function styleObjet(o, choisi = false) {
  const c = RG.CATEGORIES[o.type === 'parcelle' ? o.lecture.categorie : o.categorie] || { couleur: '#64748b' };
  if (o.type === 'troncon') return { renderer: RENDU, color: choisi ? '#0f172a' : c.couleur, weight: CARTE ? epaisseur(o) + (choisi ? 3 : 0) : 3, opacity: 0.9, dashArray: c.aVerifier ? '6 5' : null, lineCap: 'butt' };
  const exception = o.type === 'parcelle' && o.lecture.exception;
  return { renderer: RENDU, color: choisi ? '#0f172a' : c.couleur, weight: choisi ? 3 : exception ? 2 : 1, fillColor: c.couleur, fillOpacity: o.type === 'parcelle' ? 0.45 : 0.5,
    dashArray: exception || c.aVerifier ? '5 4' : null };
}

function afficherModele(m) {
  MODELE = m;
  if (COUCHES) for (const c of Object.values(COUCHES)) c.remove();
  const couche = (objets) => L.geoJSON({ type: 'FeatureCollection', features: objets.map(o => ({ type: 'Feature', geometry: o.geometry, properties: { objet: o } })) }, {
    style: f => styleObjet(f.properties.objet),
    onEachFeature: (f, l) => l.on('click', ev => { L.DomEvent.stopPropagation(ev); choisir(l, ev.latlng); }),
  });
  COUCHES = {
    prive: couche(m.parcelles.filter(p => !p.lecture.exception)),
    publicParcelles: couche(m.parcelles.filter(p => p.lecture.exception)),
    surfaces: couche(m.surfaces),
    troncons: couche(m.troncons),
  };
  for (const c of [COUCHES.prive, COUCHES.publicParcelles, COUCHES.surfaces, COUCHES.troncons]) c.addTo(CARTE);
  const tout = L.featureGroup([COUCHES.prive, COUCHES.publicParcelles, COUCHES.surfaces, COUCHES.troncons]);
  const b = tout.getBounds();
  if (b.isValid()) CARTE.fitBounds(b, { padding: [10, 10] }); else CARTE.setView([(m.emprise[1] + m.emprise[3]) / 2, (m.emprise[0] + m.emprise[2]) / 2], 13);
  majEpaisseurs();
  afficherLegende(m);
  afficherSynthese(m);
  $('#nom-commune').textContent = `— ${m.nom} (${m.insee})`;
  $('#fiche').replaceChildren(el('p', { class: 'petit', texte: 'Touchez une parcelle, une voie ou une surface sur la carte pour sa fiche.' }));
}

// ---------- Légende (avec cases pour masquer une catégorie) ----------
const CACHEES = new Set();
function afficherLegende(m) {
  const presentes = m ? new Set([...m.parcelles.map(p => p.lecture.categorie), ...m.troncons.map(t => t.categorie), ...m.surfaces.map(s => s.categorie)]) : null;
  const bloc = (domaine, titre, acte) => {
    const lignes = Object.entries(RG.CATEGORIES).filter(([k, c]) => c.domaine === domaine && (!presentes || presentes.has(k))).map(([k, c]) => {
      const id = `leg-${k}`.replace(/[^a-zA-Z0-9-]/g, '_');
      const box = el('input', { type: 'checkbox', id, checked: !CACHEES.has(k) });
      box.addEventListener('change', () => { if (box.checked) CACHEES.delete(k); else CACHEES.add(k); appliquerFiltre(); });
      return el('li', {}, el('label', { for: id }, [box, el('span', { class: `pastille-leg ${c.aVerifier ? 'tiretee' : ''}`, style: `--c:${c.couleur}`, 'aria-hidden': 'true' }),
        el('span', {}, [c.libelle, el('small', { texte: ` — ${c.gestionnaire}` })])]));
    });
    return lignes.length ? el('div', { class: `leg-bloc leg-${domaine}` }, [el('p', { class: 'leg-titre' }, [el('span', { class: `badge-domanialite ${domaine}`, texte: titre }), el('small', { texte: ` acte : ${acte}` })]), el('ul', { class: 'leg-liste' }, lignes)]) : null;
  };
  $('#legende').replaceChildren(...[bloc('public', RG.LIB_PUBLIC, 'AOT'), bloc('prive', RG.LIB_PRIVE, 'convention précaire ou bail'),
    el('p', { class: 'petit', texte: 'Tirets : « à vérifier » (chemins, cours d’eau) ou parcelle passée au domaine public par l’exception routière.' })].filter(Boolean));
}
function appliquerFiltre() {
  if (!COUCHES) return;
  for (const c of Object.values(COUCHES)) c.eachLayer(l => {
    const o = l.feature.properties.objet;
    const k = o.type === 'parcelle' ? o.lecture.categorie : o.categorie;
    const cache = CACHEES.has(k);
    l.setStyle(cache ? { opacity: 0, fillOpacity: 0, interactive: false } : styleObjet(o, l === SELECTION));
    if (l.options) l.options.interactive = !cache;
  });
}

// ---------- Fiche ----------
function choisir(layer, latlng) {
  if (SELECTION && SELECTION !== layer) SELECTION.setStyle(styleObjet(SELECTION.feature.properties.objet));
  SELECTION = layer;
  const o = layer.feature.properties.objet;
  layer.setStyle(styleObjet(o, true));
  if (layer.bringToFront) layer.bringToFront();
  afficherFiche(o, latlng);
  document.dispatchEvent(new CustomEvent('carte-aot:fiche', { detail: { type: o.type } }));
}

const ligne = (dt, dd) => (dd === null || dd === undefined || dd === '' ? [] : [el('dt', { texte: dt }), el('dd', {}, dd)]);
function afficherFiche(o, latlng) {
  const f = $('#fiche');
  const enfants = [];
  if (o.type === 'parcelle') {
    const lec = o.lecture;
    const url = RG.urlAssistant({ insee: o.insee, section: o.section, numero: o.numero, domanialite: lec.domanialite, gestionnaire: o.gestionnaireCle });
    enfants.push(el('h3', { class: 'fiche-titre', texte: `Parcelle ${String(o.section).replace(/^0(?=[A-Z])/, '')} ${o.numero}` }),
      el('p', { class: 'domanialite' }, el('span', { class: `badge-domanialite ${lec.domanialite}`, texte: lec.libelle })));
    if (lec.motif) enfants.push(el('p', { class: 'ch-encadre ch-conseil petit', texte: lec.motif }));
    for (const a of lec.alertes) enfants.push(el('p', { class: 'ch-encadre ch-a-verifier petit', texte: a }));
    enfants.push(boutonActe(url),
      el('dl', { class: 'fiche' }, [
        ...ligne('Propriétaire public', `${o.proprietaire} (${o.droit})`),
        ...ligne('Groupe', o.groupe),
        ...ligne('Autres titulaires publics', o.autres.length ? o.autres.join(' ; ') : null),
        ...ligne('Contenance cadastrale', o.contenance ? RG.formaterSurface(o.contenance) : null),
        ...ligne('Surface du plan', RG.formaterSurface(o.surface)),
        ...ligne('Gestionnaire probable', lec.exception ? o.gestionnaireRoute : o.groupe),
        ...ligne('Acte adapté', lec.acte),
        ...ligne('Référence', `${o.idu} (commune ${o.insee})`),
      ]));
    if (o.indices.length) enfants.push(el('details', { class: 'indices' }, [el('summary', { texte: `Indices (${o.indices.length})` }), el('ul', { class: 'petit' }, o.indices.map(i => el('li', { texte: i })))]));
  } else {
    const titre = o.type === 'troncon' ? (o.nom || o.detail || o.nature) : o.type === 'eau' ? (o.nom || o.nature) : o.nature;
    const cat = RG.CATEGORIES[o.categorie] || {};
    const centre = latlng || null;
    const lieu = o.type === 'troncon' ? [o.nom, o.detail].filter(Boolean).join(', ') : o.type === 'eau' ? (o.nom || 'cours d’eau') : o.nature;
    const url = RG.urlAssistant({ lat: centre?.lat, lon: centre?.lng, lieu: `${lieu} (${MODELE?.nom || ''})`, domanialite: 'public', gestionnaire: o.cle });
    enfants.push(el('h3', { class: 'fiche-titre', texte: titre }),
      el('p', { class: 'domanialite' }, [el('span', { class: 'badge-domanialite public', texte: RG.LIB_PUBLIC }), o.aVerifier ? el('span', { class: 'badge-verifier', texte: 'à vérifier' }) : null]));
    if (o.categorie === 'chemin') enfants.push(el('p', { class: 'ch-encadre ch-a-verifier petit', texte: 'Chemin rural possible : il appartient au domaine privé de la commune (convention plutôt qu’AOT). À vérifier : tableau des voies communales, délibérations de classement.' }));
    if (o.type === 'eau') enfants.push(el('p', { class: 'ch-encadre ch-a-verifier petit', texte: 'Cours d’eau : domaine public fluvial de l’État s’il est domanial ; sinon le lit appartient aux riverains. À vérifier auprès de la DDT.' }));
    if (o.type === 'parking') enfants.push(el('p', { class: 'ch-encadre ch-a-verifier petit', texte: 'Parking non cadastré : public probable, à vérifier (un parking d’enseigne peut être hors cadastre).' }));
    enfants.push(boutonActe(url, o.type === 'eau' ? 'Pour un cours d’eau domanial, l’acte relève de l’État (DDT).' : null),
      el('dl', { class: 'fiche' }, [
        ...ligne('Nature', o.type === 'troncon' ? `${o.nature}${o.numero ? ' — ' + o.numero : ''}` : o.nature),
        ...ligne('Catégorie', cat.libelle),
        ...ligne('Gestionnaire probable', o.gestionnaire),
        ...ligne('Cadastre', 'non cadastré (hors des parcelles du plan)'),
        ...(o.type === 'troncon' ? [...ligne('Largeur de chaussée', `${o.largeur.toLocaleString('fr-FR')} m${o.largeurLue ? '' : ' (largeur par défaut de sa nature)'}`),
          ...ligne('Longueur hors cadastre', `${Math.round(o.longueurHorsCadastre).toLocaleString('fr-FR')} m (sur ${Math.round(o.longueur).toLocaleString('fr-FR')} m dans la commune)`)] : []),
        ...ligne('Surface', `${RG.formaterSurface(o.surface)}${o.type === 'troncon' ? ' (chaussée seule)' : ''}`),
        ...ligne('Acte adapté', RG.ACTE_PUBLIC),
      ]));
  }
  f.replaceChildren(...enfants);
  if (!TEL.matches) $('#bloc-fiche').scrollIntoView({ block: 'nearest' });
}
function boutonActe(url, note = null) {
  return el('div', { class: 'boutons' }, [
    el('a', { class: 'ch-b1', id: 'b-rediger', href: url, texte: 'Rédiger l’acte' }),
    el('span', { class: 'petit', texte: note || 'Ouvre l’assistant prérempli (emplacement, domanialité, gestionnaire).' })]);
}

// ---------- Synthèse ----------
function afficherSynthese(m) {
  const S = m.synthese;
  const nbPub = m.troncons.length + m.surfaces.length + S.exceptions;
  const chiffre = (val, lib) => el('div', { class: 'chiffre' }, [el('b', { texte: val }), el('span', { texte: lib })]);
  $('#chiffres').replaceChildren(
    chiffre(RG.formaterSurface(S.publicM2), `${RG.LIB_PUBLIC.toLowerCase()} (${nbPub.toLocaleString('fr-FR')} objets)`),
    chiffre(RG.formaterSurface(S.priveM2), `${RG.LIB_PRIVE.toLowerCase()} (${(S.parcelles - S.exceptions).toLocaleString('fr-FR')} parcelles)`),
    chiffre(S.parcelles.toLocaleString('fr-FR'), `parcelles publiques, dont ${S.exceptions.toLocaleString('fr-FR')} sous une route`),
    chiffre(S.alertesService.toLocaleString('fr-FR'), 'parcelles signalées « service public possible »'));
  const tb = $('#t-categories tbody');
  tb.replaceChildren(...Object.entries(RG.CATEGORIES).filter(([k]) => S.categories[k]).map(([k, c]) => el('tr', {}, [
    el('th', { scope: 'row' }, [el('span', { class: `pastille-leg ${c.aVerifier ? 'tiretee' : ''}`, style: `--c:${c.couleur}`, 'aria-hidden': 'true' }), c.libelle]),
    el('td', { texte: c.domaine === 'public' ? RG.LIB_PUBLIC : RG.LIB_PRIVE }), el('td', { texte: c.gestionnaire }),
    el('td', { class: 'nombre', texte: S.categories[k].n.toLocaleString('fr-FR') }), el('td', { class: 'nombre', texte: RG.formaterSurface(S.categories[k].m2) })])));
  $('#t-proprietaires tbody').replaceChildren(...S.proprietaires.map(p => el('tr', {}, [
    el('th', { scope: 'row', texte: p.nom }), el('td', { texte: p.groupe }), el('td', { class: 'nombre', texte: p.n.toLocaleString('fr-FR') }),
    el('td', { class: 'nombre', texte: RG.formaterSurface(p.m2) }), el('td', { class: 'nombre', texte: p.exceptions ? p.exceptions.toLocaleString('fr-FR') : '—' })])));
  const notes = [`Surface de la commune : ${RG.formaterSurface(m.surfaceCommune)} ; ${m.parcellesCadastre.toLocaleString('fr-FR')} parcelles au plan cadastral.`,
    'Voies : longueur hors cadastre × largeur de chaussée (trottoirs et accotements non comptés).'];
  if (!m.couverturePm) notes.push('Propriétaires publics non disponibles pour ce département (précalcul : Bouches-du-Rhône et Vaucluse) : seul le domaine public supposé est montré.');
  if (m.parcellesSansGeometrie > 0) notes.push(`${m.parcellesSansGeometrie} parcelle(s) publique(s) du fichier de la DGFiP absente(s) du plan cadastral (millésimes différents).`);
  if (m.tronconsCadastres > 0) notes.push(`${m.tronconsCadastres.toLocaleString('fr-FR')} tronçons de voie dont l’axe passe surtout dans des parcelles non publiques ne sont pas montrés (voies privées, chemins d’exploitation probables).`);
  $('#note-synthese').textContent = notes.join(' ');
  $('#synthese').classList.remove('cache');
  document.dispatchEvent(new CustomEvent('carte-aot:synthese'));
}

// ---------- État, recherche et chargement ----------
const ENCADRE = { orange: 'ch-a-verifier', rouge: 'ch-bloquant', verte: 'ch-fait', bleue: 'ch-conseil' };
function afficherEtat(texte, couleur = 'bleue') {
  const e = $('#etat');
  e.className = `ch-encadre ${ENCADRE[couleur]} petit`;
  e.textContent = texte;
  if (!texte) e.classList.add('cache');
}
function avancement(part) {
  const p = $('#avancement');
  if (part === null) { p.classList.add('cache'); return; }
  p.classList.remove('cache'); p.value = part;
}

let travail = null, jeton = 0;
function lancerCalcul(insee) {
  const principal = /(^|[#&])fil=principal\b/.test(location.hash);
  return new Promise((ok, ko) => {
    const surMessage = d => {
      if (d.type === 'etape') { afficherEtat(d.texte); avancement(d.part); }
      else if (d.type === 'fini') { ok(d); if (travail) { travail.terminate(); travail = null; } }   // libère la mémoire du fil
      else if (d.type === 'erreur') ko(new Error(d.message));
    };
    const dansLaPage = () => import('./carte-lot.mjs').then(async ({ chargerEtCalculer }) => {
      const { compteur } = await import('./carte-donnees.mjs');
      compteur.raz();
      const r = await chargerEtCalculer(insee, { etape: (texte, part) => surMessage({ type: 'etape', texte, part }) });
      ok({ type: 'fini', ...r, octets: compteur.octets, requetes: compteur.requetes, fil: 'page' });
    }).catch(ko);
    if (principal || typeof Worker === 'undefined') { dansLaPage(); return; }
    try {
      if (travail) travail.terminate();
      travail = new Worker(new URL('./carte-worker.mjs', import.meta.url), { type: 'module' });
      let recu = false;
      travail.onmessage = e => { recu = true; surMessage(e.data); };
      travail.onerror = e => { if (!recu) { e.preventDefault?.(); travail.terminate(); travail = null; dansLaPage(); } else ko(new Error('Le calcul s’est interrompu.')); };
      travail.postMessage({ insee });
    } catch { dansLaPage(); }
  });
}

async function chargerCommune(insee) {
  const n = ++jeton;
  initCarte();
  const t0 = performance.now();
  $('#b-chercher').disabled = true;
  afficherEtat('Chargement…'); avancement(0.02);
  try {
    const r = await lancerCalcul(insee);
    if (n !== jeton) return;
    const t1 = performance.now();
    afficherModele(r.modele);
    const t2 = performance.now();
    window.__mesuresCarte = { insee, chargementMs: Math.round(t1 - t0), affichageMs: Math.round(t2 - t1), temps: r.temps, octets: r.octets, requetes: r.requetes,
      volumes: r.volumes, fil: r.fil || 'fil de travail', objets: { parcelles: r.modele.parcelles.length, troncons: r.modele.troncons.length, surfaces: r.modele.surfaces.length },
      tasMo: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null };
    history.replaceState(null, '', `${location.pathname}${location.search}#insee=${encodeURIComponent(insee)}${/fil=principal/.test(location.hash) ? '&fil=principal' : ''}`);
    afficherEtat(`${r.modele.nom} : ${r.modele.parcelles.length.toLocaleString('fr-FR')} parcelles publiques, ${r.modele.troncons.length.toLocaleString('fr-FR')} voies et ${r.modele.surfaces.length.toLocaleString('fr-FR')} surfaces non cadastrées, chargées en ${((t2 - t0) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s.`, 'verte');
    if (!/\(\d/.test($('#commune').value)) $('#commune').value = `${r.modele.nom} (${r.modele.insee})`;
    if (!TEL.matches) $('.carte-zone').scrollIntoView({ block: 'start', behavior: 'smooth' });
    document.dispatchEvent(new CustomEvent('carte-aot:charge'));
  } catch (e) {
    if (n === jeton) afficherEtat(e.message || String(e), 'orange');
  } finally {
    if (n === jeton) { avancement(null); $('#b-chercher').disabled = false; }
  }
}

function brancherRecherche() {
  const champ = $('#commune'), liste = $('#suggestions');
  let minuteur = null, dernier = '';
  const vider = () => { liste.replaceChildren(); liste.classList.add('cache'); champ.setAttribute('aria-expanded', 'false'); };
  const proposer = async (q) => {
    try {
      const r = await chercherCommunes(q);
      if (champ.value.trim() !== q) return;
      liste.replaceChildren(...r.map(c => {
        const b = el('button', { type: 'button' }, [el('b', { texte: c.libelle }), c.contexte ? el('small', { texte: ` — ${c.contexte}` }) : null]);
        b.addEventListener('click', () => { champ.value = c.libelle; vider(); chargerCommune(c.insee); });
        return el('li', {}, b);
      }));
      liste.classList.toggle('cache', !r.length);
      champ.setAttribute('aria-expanded', String(r.length > 0));
      if (!r.length) afficherEtat('Aucune commune trouvée.', 'orange');
    } catch (e) { afficherEtat(e.message, 'orange'); }
  };
  champ.addEventListener('input', () => {
    clearTimeout(minuteur);
    const q = champ.value.trim();
    if (q.length < 2 || q === dernier) { if (q.length < 2) vider(); return; }
    minuteur = setTimeout(() => { dernier = q; if (!/^\d+$/.test(q)) proposer(q); }, 300);
  });
  $('#f-commune').addEventListener('submit', async ev => {
    ev.preventDefault();
    const q = champ.value.trim();
    const code = /\((\d{5}|2[AB]\d{3})\)\s*$/.exec(q)?.[1] || (/^(\d{5}|2[AB]\d{3})$/i.test(q) ? q.toUpperCase() : null);
    if (code) { vider(); chargerCommune(code); return; }
    if (q.length < 2) { afficherEtat('Tapez le nom ou le code INSEE de la commune.', 'orange'); return; }
    try {
      const r = await chercherCommunes(q);
      if (r.length === 1 || (r[0] && r[0].libelle.toLowerCase().startsWith(q.toLowerCase() + ' ('))) { champ.value = r[0].libelle; vider(); chargerCommune(r[0].insee); }
      else proposer(q);
    } catch (e) { afficherEtat(e.message, 'orange'); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') vider(); });
}

function demarrer() {
  if (!L) { afficherEtat('La bibliothèque de carte n’a pas pu être chargée.', 'orange'); return; }
  initCarte();
  afficherLegende(null);
  brancherRecherche();
  const insee = new URLSearchParams(location.hash.slice(1)).get('insee') || new URLSearchParams(location.search).get('insee');
  if (insee && /^(\d{5}|2[AB]\d{3})$/i.test(insee)) { $('#commune').value = insee.toUpperCase(); chargerCommune(insee.toUpperCase()); }
}
demarrer();

export { CARTE, chargerCommune };
export const carte = () => CARTE;
