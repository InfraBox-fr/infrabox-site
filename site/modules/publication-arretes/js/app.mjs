// Page de la maquette « Rédiger et publier un arrêté de voirie » : parcours en 7 étapes, carte des voies, contrôles en
// direct, aperçu de l'acte, données structurées, écran des destinations, publication SIMULÉE dans un registre local.
// Aucun appel réseau sortant : les données viennent de donnees/ (même origine), seul le fond de carte vient de l'IGN.
import * as M from './modeles.mjs';
import * as G from './geo.mjs';
import * as X from './exports.mjs';
import * as R from './registre.mjs';
import { controler, compter, publiable } from './controles.mjs';
import { rendreActe, esc } from './acte.mjs';
import { cleVoie, evaluer, ETATS, cleNum } from './regles.mjs';

// Commune pilote de la maquette
const COMMUNE = { insee: '84089', nom: 'Pertuis', departement: 'Vaucluse', tribunal: 'tribunal administratif de Nîmes' };
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const aujourdhui = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function maintenant() {
  const d = new Date(), loc = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  const o = -d.getTimezoneOffset(), sgn = o >= 0 ? '+' : '-', a = Math.abs(o);
  return `${loc}${sgn}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

const STOCK = R.stockageNavigateur();
let RELEVE = null, IDX = null, CATALOGUE = [], S = null, A = null, C = [], ETAPE = 1, PUBLIE = null;
let CARTE = null, COUCHES = {}, LIGNES = new Map(), TRACE = [], MODE = 'voie';

// ------------------------------------------------------------------------------------------------------------
// Chargement
// ------------------------------------------------------------------------------------------------------------
async function charger() {
  try {
    const [r, v] = await Promise.all([fetch('donnees/84089.json'), fetch('donnees/voies-84089.json')]);
    if (!r.ok || !v.ok) throw new Error(`HTTP ${r.status} / ${v.status}`);
    RELEVE = await r.json();
    IDX = await v.json();
  } catch (e) {
    $('#commune-pilote').innerHTML = `<span class="alerte rouge">Lecture des données impossible (${esc(e.message)}). La page doit être servie par un serveur local (voir LISEZ-MOI.md).</span>`;
    return;
  }
  // Catalogue des voies : celles de la BD TOPO, puis celles du relevé qui n'y sont pas reliées (point BAN, ou sans tracé).
  const relies = new Set(Object.entries(IDX.voies).flatMap(([k, v]) => [k, ...(v.cles_releve || [])]));
  CATALOGUE = Object.entries(IDX.voies).map(([k, v]) => ({ cle: k, nom: M.joliNom(v.nom), origine: 'BD TOPO', classement: v.classement, urbain: v.urbain, cles_releve: v.cles_releve || [], recherche: cleVoie(v.nom) }));
  for (const [k, v] of Object.entries(RELEVE.voies || {})) if (!relies.has(k))
    CATALOGUE.push({ cle: k, nom: M.joliNom(v.nom), origine: v.geom?.type === 'Point' ? 'relevé (point BAN)' : 'relevé (sans tracé)', classement: v.classement || null, urbain: v.urbain ?? null, cles_releve: [], recherche: cleVoie(v.nom) });
  CATALOGUE.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  $('#noms-voies').innerHTML = CATALOGUE.map(v => `<option value="${esc(v.nom)}">`).join('');
  $('#commune-pilote').innerHTML = `Commune pilote : <strong>${esc(COMMUNE.nom)}</strong> (${COMMUNE.insee}) — ${RELEVE.arretes.length} arrêtés publiés relevés le ${M.dateCourte(RELEVE.releve?.date)} ; ${Object.keys(IDX.voies).length} voies de la BD TOPO.`;
  S = R.lireBrouillon(STOCK) || nouvelle();
  if (!S.numero) S.numero = numeroLibre();
  allerA(1);
  maj(true);
}
function numeroLibre() { return R.prochainNumero(STOCK, aujourdhui().slice(0, 4), new Set((RELEVE?.arretes || []).map(a => a.numero))); }
function nouvelle() { return M.nouvelleSaisie(null, { numero: numeroLibre() }); }

// ------------------------------------------------------------------------------------------------------------
// Mise à jour : arrêté construit, contrôles, aperçus, brouillon
// ------------------------------------------------------------------------------------------------------------
const ctxArrete = () => ({ commune: COMMUNE, aujourdhui: aujourdhui(), datesAbroges: new Map([...(RELEVE?.arretes || []), ...R.lire(STOCK).map(e => e.releve)].filter(a => a?.numero).map(a => [a.numero, a.date || a.date_publication])) });
const geometries = () => Object.fromEntries((S.voies || []).map(v => [v.cle, G.geometrie(G.lignesDeVoie(v, IDX, RELEVE))]).filter(([, g]) => g));
let minuteur = null;
function maj(immediat = false) {
  A = S.modele ? M.construireArrete(S, ctxArrete()) : null;
  R.ecrireBrouillon(STOCK, S);
  clearTimeout(minuteur);
  const f = () => {
    C = controler(S, A, { releve: RELEVE, registre: R.lire(STOCK), voiesIdx: IDX, aujourdhui: aujourdhui(), commune: COMMUNE, geometries: geometries() });
    rendreControles();
    rendreDerives();
  };
  if (immediat) f(); else { rendreDerives(true); minuteur = setTimeout(f, 180); }
}

// ------------------------------------------------------------------------------------------------------------
// Étapes
// ------------------------------------------------------------------------------------------------------------
function allerA(n) {
  ETAPE = Math.max(1, Math.min(7, n));
  $$('.etape').forEach(e => e.classList.toggle('active', Number(e.dataset.etape) === ETAPE));
  $$('#etapes button').forEach(b => b.toggleAttribute('aria-current', false));
  const b = $(`#etapes button[data-etape="${ETAPE}"]`);
  b?.setAttribute('aria-current', 'step');
  $('#precedent').disabled = ETAPE === 1;
  $('#suivant').disabled = ETAPE === 7;
  rendreEtape();
  if (ETAPE === 2) setTimeout(() => {
    const premiere = !CARTE;
    carte(); CARTE.invalidateSize(); dessinerSelection();
    // À la première ouverture, cadrer sur les voies déjà choisies (brouillon repris)
    const l = [...S.voies, ...(S.deviation || [])].flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)).flat();
    if (premiere && l.length) CARTE.fitBounds(window.L.latLngBounds(l.map(p => [p[1], p[0]])), { maxZoom: 17, padding: [30, 30] });
  }, 30);
}
$('#etapes').addEventListener('click', ev => { const b = ev.target.closest('button[data-etape]'); if (b) allerA(Number(b.dataset.etape)); });
$('#precedent').addEventListener('click', () => { allerA(ETAPE - 1); window.scrollTo({ top: 0 }); });
$('#suivant').addEventListener('click', () => { allerA(ETAPE + 1); window.scrollTo({ top: 0 }); });

function rendreEtape() {
  if (!S) return;
  ({ 1: rendre1, 2: rendre2, 3: rendre3, 4: rendre4, 5: rendre5, 6: rendre6, 7: rendre7 })[ETAPE]();
}
// Ce qui dépend des données sans reconstruire les champs (pour ne pas perdre la saisie en cours).
function rendreDerives(rapide = false) {
  if (!S) return;
  if (ETAPE === 3) $('#apercu-periode').textContent = S.type === 'temporaire' ? `Période : ${M.periodeTexte(S)}.` : apercuEffet();
  if (ETAPE === 4) $('#apercu-article').textContent = A ? A.articles[0].texte : 'Choisissez un modèle à l’étape 1.';
  if (ETAPE === 6 && !rapide) rendre6();
  if (ETAPE === 7 && !rapide) rendre7();
}
const apercuEffet = () => (S.periode.effet === 'date' ? `Prise d’effet le ${M.dateLongue(S.periode.date_effet)}, après publication.` : 'Prise d’effet dès la publication.')
  + ((S.periode.jours || []).length || (S.periode.plages || []).length ? ` Jours et heures : ${M.horairesTexte(S.periode.jours, S.periode.plages)}.` : '');

// 1. Nature et modèle -------------------------------------------------------------------------------------
function rendre1() {
  $('#natures').innerHTML = M.NATURES.map(n => `<label><input type="radio" name="nature" value="${n.id}" ${S.nature === n.id ? 'checked' : ''}><span class="t">${esc(n.libelle)}</span><span class="d">${esc(n.description)}</span></label>`).join('');
  const mods = M.MODELES.filter(m => m.nature === S.nature);
  $('#bloc-modeles').classList.toggle('cache', !mods.length);
  $('#modeles').innerHTML = mods.map(m => `<label><input type="radio" name="modele" value="${m.id}" ${S.modele === m.id ? 'checked' : ''}><span class="t">${esc(m.libelle)}</span><span class="d">${esc(m.description)}</span><span class="badge type">${esc(m.types.join(' ou '))}</span></label>`).join('');
  const m = M.modele(S.modele);
  $('#bloc-type').classList.toggle('cache', !m || m.types.length < 2);
  $('#types').innerHTML = m ? m.types.map(t => `<label><input type="radio" name="type" value="${t}" ${S.type === t ? 'checked' : ''}> ${t}</label>`).join('') : '';
}
$('#natures').addEventListener('change', ev => {
  S.nature = ev.target.value;
  const mods = M.MODELES.filter(m => m.nature === S.nature);
  if (!mods.some(m => m.id === S.modele)) S = mods.length === 1 ? M.changerModele(S, mods[0].id) : { ...S, modele: null };
  if (!S.modele) S.nature = ev.target.value;
  rendre1(); maj();
});
$('#modeles').addEventListener('change', ev => { S = M.changerModele(S, ev.target.value); rendre1(); maj(); });
$('#types').addEventListener('change', ev => { S.type = ev.target.value; maj(); });

// 2. Voies --------------------------------------------------------------------------------------------------
function rendre2() {
  const m = M.modele(S.modele);
  const puce = (v, i, cls) => `<li class="puce ${cls}">${esc(M.joliNom(v.nom))}${v.troncons ? ` <span class="petit">(${v.troncons.length} tronçon${v.troncons.length > 1 ? 's' : ''})</span>` : ''}${v.origine && v.origine !== 'BD TOPO' ? ` <span class="petit">· ${esc(v.origine)}</span>` : ''}<button type="button" data-retirer="${cls}:${i}" aria-label="Retirer ${esc(M.joliNom(v.nom))}">×</button></li>`;
  $('#voies-choisies').innerHTML = S.voies.length ? S.voies.map((v, i) => puce(v, i, '')).join('') : '<li class="petit gris">Aucune voie choisie.</li>';
  const dev = m?.id === 'trav-barree';
  $('#bloc-deviation').classList.toggle('cache', !dev);
  $('#mode-deviation').classList.toggle('cache', !dev);
  $('#voies-deviation').innerHTML = (S.deviation || []).length ? S.deviation.map((v, i) => puce(v, i, 'deviation')).join('') : '<li class="petit gris">Choisissez le mode « déviation » puis cliquez les voies de l’itinéraire.</li>';
  $$('input[name=portee]').forEach(r => { r.checked = r.value === S.portee; r.disabled = !!m?.portee && r.value !== m.portee; });
  $('#bloc-portion').classList.toggle('cache', S.portee !== 'portion');
  $('#bloc-emplacement').classList.toggle('cache', S.portee !== 'emplacement');
  $('#mode-emplacement').classList.toggle('cache', S.portee !== 'emplacement');
  $('#portion-de').value = S.portion.de || '';
  $('#portion-a').value = S.portion.a || '';
  $('#emplacement-repere').value = S.emplacement.repere || '';
  $('#emplacement-etat').textContent = S.emplacement.point ? `Emplacement placé sur la carte (${S.emplacement.point[1].toFixed(5)}, ${S.emplacement.point[0].toFixed(5)}).` : 'Emplacement non placé : choisissez « placer l’emplacement » et cliquez sur la carte.';
  if ((MODE === 'deviation' && !dev) || (MODE === 'emplacement' && S.portee !== 'emplacement')) choisirMode('voie');
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-retirer]');
  if (!b) return;
  const [cls, i] = b.dataset.retirer.split(':');
  (cls === 'deviation' ? S.deviation : S.voies).splice(Number(i), 1);
  apresChangementVoies();
});
$('#portees').addEventListener('change', ev => {
  if (ev.target.name !== 'portee') return;
  S.portee = ev.target.value;
  if (S.portee !== 'portion') for (const v of S.voies) if (v.troncons && v.origine === 'BD TOPO') v.troncons = null;
  rendre2(); dessinerSelection(); maj();
});
for (const [id, f] of [['#portion-de', v => { S.portion.de = v; }], ['#portion-a', v => { S.portion.a = v; }], ['#emplacement-repere', v => { S.emplacement.repere = v; }]])
  $(id).addEventListener('input', ev => { f(ev.target.value); maj(); });
$$('input[name=mode-carte]').forEach(r => r.addEventListener('change', () => choisirMode(r.value)));
function choisirMode(m) {
  MODE = m;
  $$('input[name=mode-carte]').forEach(r => { r.checked = r.value === m; });
  $('#bloc-trace').classList.toggle('cache', m !== 'trace');
  if (m !== 'trace') { TRACE = []; dessinerTrace(); }
  if (CARTE) CARTE.getContainer().style.cursor = m === 'trace' || m === 'emplacement' ? 'crosshair' : '';
}

// Recherche d'une voie par son nom
let SUGG = [], SUGG_I = -1;
const champVoie = $('#recherche-voie'), listeVoies = $('#liste-voies');
champVoie.addEventListener('input', () => {
  const q = cleVoie(champVoie.value);
  SUGG = q.length < 2 ? [] : CATALOGUE.filter(v => v.recherche.includes(q) || v.cle.includes(q)).slice(0, 12);
  montrerSugg(0);
});
champVoie.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!SUGG.length) return; ev.preventDefault(); montrerSugg((SUGG_I + (ev.key === 'ArrowDown' ? 1 : -1) + SUGG.length) % SUGG.length); }
  else if (ev.key === 'Enter') { ev.preventDefault(); if (SUGG.length) prendreSugg(SUGG[Math.max(0, SUGG_I)]); }
  else if (ev.key === 'Escape') { SUGG = []; montrerSugg(); }
});
champVoie.addEventListener('blur', () => setTimeout(() => { SUGG = []; montrerSugg(); }, 150));
listeVoies.addEventListener('mousedown', ev => { const b = ev.target.closest('button[data-k]'); if (b) { ev.preventDefault(); prendreSugg(SUGG[Number(b.dataset.k)]); } });
function montrerSugg(i = 0) {
  SUGG_I = SUGG.length ? i : -1;
  listeVoies.innerHTML = SUGG.map((v, k) => `<li role="option" id="sv-${k}" aria-selected="${k === SUGG_I}"><button type="button" data-k="${k}">${esc(v.nom)} <span class="petit gris">${esc(v.origine)}${v.classement === 'Départementale' ? ' · départementale' : ''}</span></button></li>`).join('');
  listeVoies.classList.toggle('cache', !SUGG.length);
  champVoie.setAttribute('aria-expanded', String(!!SUGG.length));
  if (SUGG_I >= 0) champVoie.setAttribute('aria-activedescendant', `sv-${SUGG_I}`); else champVoie.removeAttribute('aria-activedescendant');
}
function prendreSugg(v) {
  SUGG = []; montrerSugg(); champVoie.value = '';
  ajouterVoie(v.cle, MODE === 'deviation' ? 'deviation' : 'voies', null, true);
  const l = LIGNES_DE(v.cle);
  if (l.length && CARTE) CARTE.fitBounds(L.latLngBounds(l.flat().map(p => [p[1], p[0]])), { maxZoom: 17, padding: [30, 30] });
}
const LIGNES_DE = cle => G.lignesDeVoie({ cle }, IDX, RELEVE);

function entreeVoie(cle, troncons = null) {
  const c = CATALOGUE.find(v => v.cle === cle);
  const ids = IDX.voies[cle]?.troncons || [];
  const sens = ids.map(id => IDX.troncons[id]?.s);
  return {
    cle, nom: c?.nom || M.joliNom(IDX.voies[cle]?.nom || RELEVE.voies?.[cle]?.nom || cle), troncons, trace: null,
    origine: c?.origine || 'BD TOPO', classement: c?.classement ?? null, urbain: c?.urbain ?? null, cles_releve: c?.cles_releve || [],
    sens_bdtopo: sens.length && sens.every(x => x === 'direct' || x === 'inverse') ? 'unique' : sens.length && sens.every(x => x === 'double') ? 'double' : 'mixte',
  };
}
function ajouterVoie(cle, liste = 'voies', troncon = null, depuisRecherche = false) {
  const l = liste === 'deviation' ? (S.deviation ||= []) : S.voies;
  const i = l.findIndex(v => v.cle === cle);
  if (troncon && liste === 'voies') {
    const tous = IDX.voies[cle]?.troncons || [];
    if (i < 0) l.push(entreeVoie(cle, [troncon]));
    else {
      const v = l[i];
      const cour = new Set(v.troncons || tous);
      if (cour.has(troncon)) cour.delete(troncon); else cour.add(troncon);
      if (!cour.size) l.splice(i, 1);
      else v.troncons = cour.size === tous.length ? null : [...cour];
    }
    const v = l.find(x => x.cle === cle);
    if (v?.troncons && S.voies.length === 1 && S.portee !== 'emplacement') {
      S.portee = 'portion';
      const x = G.voiesCroisees(v.troncons, IDX);
      if (x?.de && !S.portion.de) S.portion.de = M.joliNom(x.de);
      if (x?.a && !S.portion.a) S.portion.a = M.joliNom(x.a);
    }
  } else if (i < 0) l.push(entreeVoie(cle));
  else if (!depuisRecherche) l.splice(i, 1);
  apresChangementVoies();
}
function apresChangementVoies() { rendre2(); dessinerSelection(); maj(); }

// La carte
function carte() {
  if (CARTE) return;
  const Lf = window.L;
  // Un seul rendu canvas pour toutes les couches : avec deux canvas, seul celui du dessus recevrait les clics.
  const rendu = Lf.canvas({ tolerance: 6 });
  CARTE = Lf.map('carte', { preferCanvas: true, renderer: rendu });
  const wmts = (couche, fmt = 'image/png') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
  const plan = Lf.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE);
  const ortho = Lf.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
  COUCHES.troncons = Lf.layerGroup().addTo(CARTE);
  for (const [id, t] of Object.entries(IDX.troncons)) {
    const l = Lf.polyline(t.c.map(p => [p[1], p[0]]), { renderer: rendu, color: '#475569', weight: 3, opacity: 0.45 }).addTo(COUCHES.troncons);
    l.bindTooltip(() => esc(M.joliNom(IDX.voies[t.v]?.nom || '')), { sticky: true });
    l.on('click', ev => {
      if (MODE === 'trace' || MODE === 'emplacement') return;  // le clic va à la carte
      Lf.DomEvent.stopPropagation(ev);
      if (MODE === 'deviation') ajouterVoie(t.v, 'deviation');
      else ajouterVoie(t.v, 'voies', MODE === 'troncon' ? id : null);
    });
    l.on('mouseover', () => l.setStyle({ opacity: 0.9 }));
    l.on('mouseout', () => l.setStyle({ opacity: 0.45 }));
    LIGNES.set(id, l);
  }
  // Voies du relevé placées par un point (BAN) : cliquables aussi
  for (const [k, v] of Object.entries(RELEVE.voies || {})) if (v.geom?.type === 'Point' && !IDX.voies[k]) {
    const m = Lf.circleMarker([v.geom.coordinates[1], v.geom.coordinates[0]], { renderer: rendu, radius: 5, color: '#475569', fillOpacity: 0.4 }).addTo(COUCHES.troncons);
    m.bindTooltip(`${esc(M.joliNom(v.nom))} (point BAN, sans tracé)`);
    m.on('click', ev => { if (MODE === 'trace' || MODE === 'emplacement') return; Lf.DomEvent.stopPropagation(ev); ajouterVoie(k, MODE === 'deviation' ? 'deviation' : 'voies'); });
  }
  COUCHES.selection = Lf.layerGroup().addTo(CARTE);
  COUCHES.trace = Lf.layerGroup().addTo(CARTE);
  Lf.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }, { 'Voies de la commune (BD TOPO)': COUCHES.troncons }).addTo(CARTE);
  const b = Lf.latLngBounds(Object.values(IDX.troncons).flatMap(t => [t.c[0], t.c[t.c.length - 1]]).map(p => [p[1], p[0]]));
  CARTE.fitBounds(b);
  CARTE.on('click', ev => {
    const p = [Number(ev.latlng.lng.toFixed(6)), Number(ev.latlng.lat.toFixed(6))];
    if (MODE === 'trace') { TRACE.push(p); dessinerTrace(); }
    else if (MODE === 'emplacement') {
      S.emplacement.point = p;
      if (!S.voies.length) { const k = voieLaPlusProche(p); if (k) S.voies.push(entreeVoie(k)); }
      apresChangementVoies();
    }
  });
}
function voieLaPlusProche(p) {
  const kx = Math.cos(p[1] * Math.PI / 180);
  let best = null, dmin = Infinity;
  for (const t of Object.values(IDX.troncons)) for (const q of t.c) {
    const d = ((q[0] - p[0]) * kx) ** 2 + (q[1] - p[1]) ** 2;
    if (d < dmin) { dmin = d; best = t.v; }
  }
  return Math.sqrt(dmin) * 111320 < 60 ? best : null;
}
function dessinerSelection() {
  if (!CARTE) return;
  const Lf = window.L;
  COUCHES.selection.clearLayers();
  const pts = l => l.map(p => [p[1], p[0]]);
  for (const v of S.deviation || []) for (const l of G.lignesDeVoie(v, IDX, RELEVE)) Lf.polyline(pts(l), { color: '#f97316', weight: 6, dashArray: '8 6', interactive: false }).addTo(COUCHES.selection);
  const toutes = [];
  for (const v of S.voies) {
    const ls = G.lignesDeVoie(v, IDX, RELEVE);
    toutes.push(...ls);
    for (const l of ls) Lf.polyline(pts(l), { color: '#1d4ed8', weight: 7, opacity: 0.9, interactive: false }).addTo(COUCHES.selection);
    const p = G.pointDeVoie(v, RELEVE);
    if (p && !ls.length) Lf.circleMarker([p[1], p[0]], { radius: 9, color: '#1d4ed8', fillOpacity: 0.6, interactive: false }).addTo(COUCHES.selection);
  }
  if (S.emplacement.point && S.portee === 'emplacement') Lf.circleMarker([S.emplacement.point[1], S.emplacement.point[0]], { radius: 9, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1, interactive: false }).addTo(COUCHES.selection);
  const ab = M.modele(S.modele)?.parametres.includes('sens') ? G.extremites(toutes) : null;
  if (ab) for (const [t, p] of [['A', ab.A], ['B', ab.B]]) Lf.marker([p[1], p[0]], { interactive: false, icon: Lf.divIcon({ className: 'repere-ab', html: t, iconSize: [22, 22] }) }).addTo(COUCHES.selection);
}
function dessinerTrace() {
  if (!CARTE) return;
  COUCHES.trace.clearLayers();
  if (TRACE.length) window.L.polyline(TRACE.map(p => [p[1], p[0]]), { color: '#7c3aed', weight: 5, dashArray: '4 4' }).addTo(COUCHES.trace);
  for (const p of TRACE) window.L.circleMarker([p[1], p[0]], { radius: 4, color: '#7c3aed' }).addTo(COUCHES.trace);
  $('#trace-aide').textContent = TRACE.length ? `${TRACE.length} point(s) posé(s). Nommez la voie puis terminez.` : 'Cliquez sur la carte pour poser les points du tracé.';
}
$('#trace-fin').addEventListener('click', () => {
  const nom = $('#trace-nom').value.trim();
  if (TRACE.length < 2 || !nom) { $('#trace-aide').textContent = 'Il faut au moins deux points et un nom de voie.'; return; }
  const cle = cleVoie(nom) || `trace ${S.voies.length + 1}`;
  S.voies.push({ cle, nom, troncons: null, trace: { type: 'LineString', coordinates: TRACE.slice() }, origine: 'tracé', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'mixte' });
  $('#trace-nom').value = '';
  choisirMode('voie');
  apresChangementVoies();
});
$('#trace-annuler').addEventListener('click', () => { $('#trace-nom').value = ''; choisirMode('voie'); });

// 3. Période ------------------------------------------------------------------------------------------------
function rendre3() {
  const temp = S.type === 'temporaire';
  $('#periode-permanent').classList.toggle('cache', temp);
  $('#periode-temporaire').classList.toggle('cache', !temp);
  $$('input[name=effet]').forEach(r => { r.checked = r.value === (S.periode.effet || 'publication'); });
  $('#date-effet').value = S.periode.date_effet || '';
  $('#date-effet').min = aujourdhui();
  $('#debut').value = S.periode.debut || ''; $('#debut').min = aujourdhui();
  $('#fin').value = S.periode.fin || ''; $('#fin').min = S.periode.debut || aujourdhui();
  $('#heure-debut').value = S.periode.heure_debut || '';
  $('#heure-fin').value = S.periode.heure_fin || '';
  $('#jours').innerHTML = M.JOURS.map(j => `<label><input type="checkbox" value="${j}" ${(S.periode.jours || []).includes(j) ? 'checked' : ''}> ${j}</label>`).join('')
    + '<span class="petit gris">(aucun coché : tous les jours)</span>';
  $('#plages').innerHTML = (S.periode.plages || []).map((p, i) => `<li>de <input type="time" data-plage="${i}" data-bout="de" value="${esc(p.de)}"> à <input type="time" data-plage="${i}" data-bout="a" value="${esc(p.a)}"> <span class="outils"><button type="button" data-retirer-plage="${i}">retirer</button></span></li>`).join('');
  rendreDerives();
}
$$('input[name=effet]').forEach(r => r.addEventListener('change', () => { S.periode.effet = r.value; maj(); }));
for (const [id, k] of [['#date-effet', 'date_effet'], ['#debut', 'debut'], ['#fin', 'fin'], ['#heure-debut', 'heure_debut'], ['#heure-fin', 'heure_fin']])
  $(id).addEventListener('input', ev => {
    S.periode[k] = ev.target.value;
    if (k === 'date_effet' && ev.target.value) { S.periode.effet = 'date'; $$('input[name=effet]').forEach(r => { r.checked = r.value === 'date'; }); }
    if (k === 'debut') $('#fin').min = ev.target.value || aujourdhui();
    maj();
  });
$('#jours').addEventListener('change', () => { S.periode.jours = $$('#jours input:checked').map(x => x.value); maj(); });
$('#plages').addEventListener('input', ev => { const i = ev.target.dataset.plage; if (i !== undefined) { S.periode.plages[Number(i)][ev.target.dataset.bout] = ev.target.value; maj(); } });
$('#plages').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-plage]'); if (b) { S.periode.plages.splice(Number(b.dataset.retirerPlage), 1); rendre3(); maj(); } });
$('#ajouter-plage').addEventListener('click', () => { (S.periode.plages ||= []).push({ de: '08:00', a: '12:00' }); rendre3(); maj(); });

// 4. Mesures ------------------------------------------------------------------------------------------------
const LIBELLES = {
  vitesse: 'Vitesse maximale', cotes: 'Côté de la chaussée', duree_min: 'Durée maximale (minutes)', usage: 'Usage de l’emplacement', places: 'Nombre d’emplacements',
  sens: 'Sens autorisé', cycles: 'Double sens cyclable', exceptions: 'Sauf pour', tonnage: 'Poids total autorisé en charge au-delà duquel la voie est interdite (t)',
  gabarit_type: 'Limite', gabarit: 'Valeur (m)', motif_travaux: 'Nature des travaux (sans nom d’entreprise)', regulation: 'Régulation de l’alternat',
  stationnement: 'Stationnement interdit au droit du chantier', intitule: 'Intitulé de la manifestation (sans nom d’organisateur)', fermeture: 'Fermeture à la circulation',
};
const OPTIONS = {
  vitesse: M.VITESSES.map(v => [v, `${v} km/h`]), cotes: [['deux', 'des deux côtés'], ['pair', 'côté des numéros pairs'], ['impair', 'côté des numéros impairs']],
  usage: [['livraison', 'livraisons'], ['pmr', 'personnes handicapées'], ['recharge', 'recharge électrique'], ['taxi', 'taxis']],
  gabarit_type: [['hauteur', 'hauteur'], ['largeur', 'largeur']], regulation: [['feux', 'feux tricolores de chantier'], ['piquets', 'piquets K10'], ['priorite', 'panneaux B15 et C18']],
};
function rendre4() {
  const m = M.modele(S.modele);
  if (!m) { $('#parametres').innerHTML = '<p class="petit">Choisissez d’abord un modèle (étape 1).</p>'; rendreDerives(); return; }
  const p = S.parametres;
  $('#parametres').innerHTML = m.parametres.map(k => {
    const lib = esc(LIBELLES[k] || k);
    if (k === 'deviation') return '<p class="petit">Itinéraire de déviation : choisi sur la carte (étape 2).</p>';
    if (OPTIONS[k]) return `<label>${lib}<select data-param="${k}">${OPTIONS[k].map(([v, t]) => `<option value="${esc(v)}" ${String(p[k]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    if (k === 'sens') return `<fieldset><legend>${lib}</legend><div class="cases"><label><input type="radio" name="p-sens" data-param="sens" value="A_TO_B" ${p.sens !== 'B_TO_A' ? 'checked' : ''}> de A vers B</label><label><input type="radio" name="p-sens" data-param="sens" value="B_TO_A" ${p.sens === 'B_TO_A' ? 'checked' : ''}> de B vers A</label></div><p class="petit">A et B sont marqués sur la carte (étape 2) et sur le plan annexé ; avec une portion « entre … et … », le sens se lit de la première voie vers la seconde.</p></fieldset>`;
    if (['cycles', 'stationnement', 'fermeture'].includes(k)) return `<label class="case"><input type="checkbox" data-param="${k}" ${p[k] !== false ? 'checked' : ''}> ${lib}</label>`;
    if (k === 'exceptions') return `<fieldset><legend>${lib}</legend><div class="cases">${Object.entries(M.EXCEPTIONS).map(([e, x]) => `<label><input type="checkbox" data-exception="${e}" ${(p.exceptions || []).includes(e) ? 'checked' : ''}> ${esc(x.libelle)}</label>`).join('')}</div></fieldset>`;
    const num = ['duree_min', 'places', 'tonnage', 'gabarit'].includes(k);
    return `<label>${lib}<input type="${num ? 'number' : 'text'}" data-param="${k}" value="${esc(p[k] ?? '')}" ${num ? `step="${k === 'tonnage' ? 0.5 : k === 'gabarit' ? 0.1 : 1}" min="0"` : ''}></label>`;
  }).join('') || '<p class="petit">Ce modèle n’a pas de paramètre.</p>';
  rendreDerives();
}
$('#parametres').addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.exception) S.parametres.exceptions = $$('#parametres input[data-exception]:checked').map(x => x.dataset.exception);
  else if (t.dataset.param) {
    const k = t.dataset.param;
    S.parametres[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' || k === 'vitesse' ? (t.value === '' ? '' : Number(t.value)) : t.value;
  } else return;
  if (t.dataset.param === 'sens') dessinerSelection();
  maj();
});

// 5. Visas, considérants, signataire ----------------------------------------------------------------------------
function rendre5() {
  $('#numero').value = S.numero || '';
  $('#signataire').innerHTML = Object.entries(M.SIGNATAIRES).map(([k, v]) => `<option value="${k}" ${S.signataire === k ? 'selected' : ''}>${esc(v.formule ? `${v.formule} ${v.fonction}` : v.fonction)}</option>`).join('');
  const vg = M.visasGeneres(S, { commune: COMMUNE });
  $('#visas').innerHTML = vg.map(v => `<li><label><input type="checkbox" data-visa="${v.id}" ${(S.visas.retires || []).includes(v.id) ? '' : 'checked'}> <span class="${(S.visas.retires || []).includes(v.id) ? 'retire' : ''}">${esc(v.texte)}</span></label></li>`).join('')
    + (S.visas.libres || []).map((t, i) => `<li><textarea data-visa-libre="${i}" aria-label="Visa ajouté ${i + 1}">${esc(t)}</textarea><span class="outils"><button type="button" data-retirer-visa="${i}">retirer</button></span></li>`).join('')
    || '<li class="petit">Choisissez un modèle.</li>';
  const cg = M.considerantsGeneres(S);
  $('#considerants').innerHTML = cg.map((t, i) => {
    const retire = (S.considerants.retires || []).includes(i), modifie = S.considerants.modifies?.[i] !== undefined;
    return `<li><textarea data-considerant="${i}" aria-label="Considérant ${i + 1}" ${retire ? 'disabled' : ''}>${esc(modifie ? S.considerants.modifies[i] : t)}</textarea><span class="outils">
      <button type="button" data-basculer-considerant="${i}">${retire ? 'rétablir' : 'retirer'}</button>${modifie ? `<button type="button" data-modele-considerant="${i}">texte du modèle</button>` : ''}</span></li>`;
  }).join('') + (S.considerants.ajoutes || []).map((t, i) => `<li><textarea data-considerant-ajoute="${i}" aria-label="Considérant ajouté ${i + 1}">${esc(t)}</textarea><span class="outils"><button type="button" data-retirer-considerant="${i}">retirer</button></span></li>`).join('');
  $('#article-libre').value = S.article_libre || '';
  rendreAbrogeables();
}
function actesPublies() {
  const ev = evaluer(RELEVE, { aujourdhui: aujourdhui() }).arretes.filter(a => a.voirie !== false);
  const reg = R.lire(STOCK).map(e => ({ ...e.releve, etat: R.etatEntree(e, aujourdhui()).etat === 'en vigueur' ? ETATS.VIVANT : 'autre', _registre: true }));
  return [...ev, ...reg];
}
function rendreAbrogeables() {
  const cles = new Set(S.voies.flatMap(v => [v.cle, ...(v.cles_releve || [])]));
  const l = actesPublies().filter(a => a.etat === ETATS.VIVANT && a.type === 'permanent' && (a.voies || []).some(v => cles.has(v.cle)));
  $('#abrogeables').innerHTML = l.length
    ? l.map(a => `<label><input type="checkbox" data-abroge="${esc(a.numero)}" ${(S.abroge || []).map(cleNum).includes(cleNum(a.numero)) ? 'checked' : ''}> n° ${esc(a.numero)} (${esc(M.dateCourte(a.date || a.date_publication))}) — ${esc((a.mesures || []).join(', ') || 'mesure non lue')}${a._registre ? ' · registre de la maquette' : ''}</label>`).join('')
    : '<span class="petit gris">Aucun arrêté permanent en vigueur relevé sur les voies choisies.</span>';
  const libres = (S.abroge || []).filter(n => !l.some(a => cleNum(a.numero) === cleNum(n)));
  $('#abroges').innerHTML = libres.map(n => `<li class="puce">n° ${esc(n)}<button type="button" data-retirer-abroge="${esc(n)}" aria-label="Ne plus abroger le n° ${esc(n)}">×</button></li>`).join('');
}
$('#numero').addEventListener('input', ev => { S.numero = ev.target.value; maj(); });
$('#signataire').addEventListener('change', ev => { S.signataire = ev.target.value; rendre5(); maj(); });
$('#visas').addEventListener('change', ev => {
  const id = ev.target.dataset.visa;
  if (!id) return;
  S.visas.retires = ev.target.checked ? S.visas.retires.filter(x => x !== id) : [...new Set([...S.visas.retires, id])];
  ev.target.nextElementSibling?.classList.toggle('retire', !ev.target.checked);
  maj();
});
$('#visas').addEventListener('input', ev => { const i = ev.target.dataset.visaLibre; if (i !== undefined) { S.visas.libres[Number(i)] = ev.target.value; maj(); } });
$('#visas').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-visa]'); if (b) { S.visas.libres.splice(Number(b.dataset.retirerVisa), 1); rendre5(); maj(); } });
$('#ajouter-visa').addEventListener('click', () => { S.visas.libres.push('Vu '); rendre5(); maj(); });
$('#considerants').addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.considerant !== undefined) {
    const i = Number(t.dataset.considerant), g = M.considerantsGeneres(S)[i];
    if (t.value === g) delete S.considerants.modifies[i]; else S.considerants.modifies[i] = t.value;
  } else if (t.dataset.considerantAjoute !== undefined) S.considerants.ajoutes[Number(t.dataset.considerantAjoute)] = t.value;
  else return;
  maj();
});
$('#considerants').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.basculerConsiderant !== undefined) {
    const i = Number(b.dataset.basculerConsiderant);
    S.considerants.retires = S.considerants.retires.includes(i) ? S.considerants.retires.filter(x => x !== i) : [...S.considerants.retires, i];
  } else if (b.dataset.modeleConsiderant !== undefined) delete S.considerants.modifies[Number(b.dataset.modeleConsiderant)];
  else if (b.dataset.retirerConsiderant !== undefined) S.considerants.ajoutes.splice(Number(b.dataset.retirerConsiderant), 1);
  else return;
  rendre5(); maj();
});
$('#ajouter-considerant').addEventListener('click', () => { S.considerants.ajoutes.push('Considérant que '); rendre5(); maj(); });
$('#article-libre').addEventListener('input', ev => { S.article_libre = ev.target.value; maj(); });
$('#abrogeables').addEventListener('change', ev => {
  const n = ev.target.dataset.abroge;
  if (!n) return;
  S.abroge = ev.target.checked ? [...new Set([...S.abroge, n])] : S.abroge.filter(x => cleNum(x) !== cleNum(n));
  maj();
});
$('#abroge-libre').addEventListener('keydown', ev => {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  const n = ev.target.value.trim();
  if (n && !S.abroge.map(cleNum).includes(cleNum(n))) S.abroge.push(n);
  ev.target.value = '';
  rendreAbrogeables(); maj();
});
$('#abroge-libre').addEventListener('change', ev => ev.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
$('#abroges').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-abroge]'); if (b) { S.abroge = S.abroge.filter(x => x !== b.dataset.retirerAbroge); rendreAbrogeables(); maj(); } });

// 6. Aperçu ----------------------------------------------------------------------------------------------------
function donneesPlan() {
  const sel = S.voies.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE));
  const ab = M.modele(S.modele)?.parametres.includes('sens') ? G.extremites(sel) : null;
  return { selection: sel, deviation: (S.deviation || []).flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)), point: S.portee === 'emplacement' ? S.emplacement.point : null, A: ab?.A || null, B: ab?.B || null };
}
const plan = d => G.planSVG({ ...d, contexte: IDX, legende: '© IGN — BD TOPO' });
function rendre6() { $('#apercu-acte').innerHTML = rendreActe(A, { plan: A ? plan(donneesPlan()) : '', commune: COMMUNE }); }
$('#imprimer').addEventListener('click', () => {
  $('#zone-impression').innerHTML = rendreActe(A, { plan: A ? plan(donneesPlan()) : '', commune: COMMUNE });
  document.body.classList.add('impression-acte');
  window.print();
});
window.addEventListener('afterprint', () => { document.body.classList.remove('impression-acte'); $('#zone-impression').innerHTML = ''; });
function telecharger(nom, objet) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(objet, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const exporter = (misEnLigne = null) => X.exportInfraBox(A, { controles: C, geometries: geometries(), point: S.portee === 'emplacement' ? S.emplacement.point : null, commune: COMMUNE, genere_le: maintenant(), mis_en_ligne_le: misEnLigne });
$('#telecharger-json').addEventListener('click', () => { if (A) telecharger(X.nomFichier(A.numero, 'infrabox'), exporter()); });
$('#telecharger-dialog').addEventListener('click', () => { if (A) telecharger(X.nomFichier(A.numero, 'dialog'), X.chargeUtileDiaLog(A, { commune: COMMUNE, geometries: geometries(), point: S.portee === 'emplacement' ? S.emplacement.point : null }).charge); });

// 7. Envoi ------------------------------------------------------------------------------------------------------
function rendre7() {
  if (!A) { $('#destinations').innerHTML = '<p class="petit">Choisissez un modèle (étape 1).</p>'; $('#publier').disabled = true; return; }
  const d = X.chargeUtileDiaLog(A, { commune: COMMUNE, geometries: geometries(), point: S.portee === 'emplacement' ? S.emplacement.point : null });
  const classe = e => (e.startsWith('à vérifier') ? 'verifier' : e.includes('non prévue') ? 'non-prevu' : '');
  $('#destinations').innerHTML = X.destinations(A, { dialog: d, rd: A.voies.some(v => v.classement === 'Départementale') }).map(x => `<div class="destination">
    <h3>${esc(x.nom)}</h3><p><span class="etat-envoi ${classe(x.etat)}">${esc(x.etat)}</span></p><p class="petit">${esc(x.detail)}</p><p class="petit"><strong>Contenu :</strong> ${esc(x.contenu)}</p>
    ${x.id === 'dialog' && (d.non_couvert.length || d.remarques.length) ? `<ul class="petit">${d.non_couvert.map(n => `<li>Non transmis : ${esc(n.mesure)} — ${esc(n.raison)}</li>`).join('')}${d.remarques.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}</div>`).join('');
  $('#apercu-dialog').textContent = JSON.stringify(d.charge, (k, v) => (k === 'geometry' && typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}… (${v.length} caractères)` : v), 2);
  const n = compter(C);
  $('#bloc-verifie').classList.toggle('cache', !n['à vérifier']);
  $('#verifie').checked = !!S.verifie;
  const ok = publiable(C, S.verifie) && !PUBLIE;
  $('#publier').disabled = !ok;
  const msg = PUBLIE ? '' : n.bloquant ? `${n.bloquant} point(s) bloquant(s) à corriger avant la publication simulée (voir les contrôles).`
    : n['à vérifier'] && !S.verifie ? `${n['à vérifier']} point(s) à vérifier : cochez la case pour publier quand même dans le registre simulé.` : '';
  $('#etat-publication').textContent = msg;
  $('#etat-publication').classList.toggle('cache', !msg);
}
$('#verifie').addEventListener('change', ev => { S.verifie = ev.target.checked; R.ecrireBrouillon(STOCK, S); rendre7(); });
$('#publier').addEventListener('click', () => {
  if (!A || !publiable(C, S.verifie) || PUBLIE) return;
  const quand = maintenant();
  const exp = exporter(quand);
  try {
    R.publier(STOCK, {
      numero: A.numero, intitule: A.intitule, type: A.type, nature: A.nature, voies: A.voies.map(v => v.nom), periode_texte: A.type === 'temporaire' ? A.periode_texte : apercuEffet(),
      signataire: A.signataire.fonction, abroge: A.abroge, export: exp, releve: exp.correspondances.module_arretes, plan: donneesPlan(),
    }, quand);
  } catch (e) { $('#resultat-publication').innerHTML = `<p class="alerte rouge">${esc(e.message)}</p>`; return; }
  PUBLIE = A.numero;
  $('#resultat-publication').innerHTML = `<div class="alerte verte"><strong>Publié dans le registre simulé</strong> le ${esc(M.dateLongue(quand.slice(0, 10)))} à ${esc(quand.slice(11, 16).replace(':', ' h '))} — n° ${esc(A.numero)}.
    <ul><li>Registre public : rangé dans ce navigateur seulement (<a href="registre.html">voir le registre</a>).</li>
    <li>DiaLog : rien n’est envoyé ; la charge utile est prête (dépôt par API non confirmé).</li>
    <li>Préfecture : aucune transmission (non prévue au départ).</li></ul></div>`;
  rendre7();
});
$('#nouveau').addEventListener('click', () => {
  R.effacerBrouillon(STOCK);
  PUBLIE = null;
  S = nouvelle();
  $('#resultat-publication').innerHTML = '';
  TRACE = [];
  allerA(1); dessinerSelection(); maj(true);
});

// Contrôles (colonne de droite) ---------------------------------------------------------------------------------
const CLASSE = { bloquant: 'bloquant', 'à vérifier': 'verifier', information: 'info' };
function rendreControles() {
  const n = compter(C);
  $('#compteurs').innerHTML = `<span class="compteur bloquant">${n.bloquant} bloquant${n.bloquant > 1 ? 's' : ''}</span><span class="compteur verifier">${n['à vérifier']} à vérifier</span><span class="compteur info">${n.information} information${n.information > 1 ? 's' : ''}</span>`;
  const ordre = { bloquant: 0, 'à vérifier': 1, information: 2 };
  $('#liste-controles').innerHTML = [...C].sort((a, b) => ordre[a.niveau] - ordre[b.niveau] || a.etape - b.etape).map((c, i) => `<div class="controle ${CLASSE[c.niveau]}">
    ${c.regle ? `<span class="regle">${esc(c.regle)}</span>` : ''}${esc(c.message)}
    <div>${(c.actions || []).map(a => `<button type="button" data-action="${esc(a.type)}" data-numero="${esc(a.numero)}">${esc(a.libelle)}</button>`).join('')}
    <button type="button" class="aller" data-aller="${c.etape}">étape ${c.etape}</button></div></div>`).join('') || '<p class="petit">Aucun point relevé.</p>';
  $$('#etapes button').forEach(b => b.classList.toggle('a-des-blocages', C.some(c => c.niveau === 'bloquant' && c.etape === Number(b.dataset.etape))));
}
$('#liste-controles').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.aller) allerA(Number(b.dataset.aller));
  else if (b.dataset.action === 'abroger') {
    if (!S.abroge.map(cleNum).includes(cleNum(b.dataset.numero))) S.abroge.push(b.dataset.numero);
    if (ETAPE === 5) rendreAbrogeables();
    maj(true);
  }
});

charger();
