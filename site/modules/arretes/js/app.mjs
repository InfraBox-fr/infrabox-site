// Page du module « Arrêtés de voirie » : choix de la commune, carte, liste filtrable, fiche, signalements,
// confirmations de l'agent. Les données sont précalculées par outils/arretes/releve.py (donnees/) ; l'état et les
// signalements sont calculés ici, à la date du jour, avec les confirmations gardées dans ce navigateur.
import { ETATS, REGLES, TYPES, evaluer, fiabiliteGlobale, FIABLES } from './regles.mjs';
import * as Conf from './confirmations.mjs';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Toute valeur venue des données ou du stockage local passe par esc() avant d'entrer dans le HTML.
const fr = iso => esc(iso ? String(iso).split('-').reverse().join('/') : '—');
const nb = v => esc(typeof v === 'number' ? v.toLocaleString('fr-FR') : v ?? '');
const lienSur = u => (/^https?:\/\//.test(u || '') ? u : null);
const aujourdhui = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const COULEURS = { [ETATS.VIVANT]: '#16a34a', [ETATS.INCONNU]: '#ea580c', [ETATS.ECHU_PRESUME]: '#ca8a04', [ETATS.ECHU]: '#64748b' };
const RANG = { [ETATS.VIVANT]: 0, [ETATS.INCONNU]: 1, [ETATS.ECHU_PRESUME]: 2, [ETATS.ECHU]: 3 };
const CLASSE_ETAT = { [ETATS.VIVANT]: 'vivant', [ETATS.ECHU]: 'echu', [ETATS.ECHU_PRESUME]: 'presume', [ETATS.INCONNU]: 'inconnu' };
const classeFiab = n => (n === 'texte natif' || n === 'donnée structurée' ? 'natif' : n === 'OCR sûr' ? 'sur' : n === 'OCR douteux' || n === 'à confirmer' ? 'douteux'
  : n === 'titre seul' || n === 'à corriger' ? 'titre' : 'agent');
const libFiab = n => (n === 'OCR douteux' ? 'OCR douteux : à confirmer' : n || '—');
const pastilleFiab = n => `<span class="fiab ${classeFiab(n)}" title="Fiabilité de la lecture">${esc(libFiab(n))}</span>`;
const pastilleEtat = e => `<span class="etat ${CLASSE_ETAT[e] || 'inconnu'}">${esc(e)}</span>`;

let INDEX = null, DOC = null, EVAL = null, CHOISI = null, CARTE = null, COUCHE = null, CONTROLE = null;
let TRI = { cle: 'date', sens: -1 };
const stockage = (() => { try { localStorage.setItem('infrabox-essai', '1'); localStorage.removeItem('infrabox-essai'); return localStorage; } catch { return null; } })();
const memoire = new Map();
const STOCK = stockage || { getItem: k => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v) };

// ------------------------------------------------------------------------------------------------------------
// 1. La commune
// ------------------------------------------------------------------------------------------------------------
const champ = $('#commune'), liste = $('#suggestions');
let SUGG = [], SUGG_I = -1, SUGG_T = null;
champ.addEventListener('input', () => suggerer(champ.value));
champ.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!SUGG.length) return;
    ev.preventDefault();
    montrer(SUGG, (SUGG_I + (ev.key === 'ArrowDown' ? 1 : -1) + SUGG.length) % SUGG.length);
  } else if (ev.key === 'Enter') { ev.preventDefault(); if (SUGG.length) choisir(SUGG[Math.max(0, SUGG_I)]); }
  else if (ev.key === 'Escape') montrer([]);
});
champ.addEventListener('blur', () => setTimeout(() => montrer([]), 150));
liste.addEventListener('mousedown', ev => { const b = ev.target.closest('button[data-k]'); if (b) { ev.preventDefault(); choisir(SUGG[+b.dataset.k]); } });

function suggerer(q) {
  clearTimeout(SUGG_T);
  const t = String(q || '').trim();
  if (t.length < 2) { montrer([]); return; }
  SUGG_T = setTimeout(async () => {
    try {
      const champApi = /^\d{5}$/.test(t) ? 'codePostal' : 'nom';
      const r = await fetch(`https://geo.api.gouv.fr/communes?${champApi}=${encodeURIComponent(t)}&fields=nom,code,codeDepartement,codesPostaux,population&boost=population&limit=7`, { signal: AbortSignal.timeout(10000) });
      const j = r.ok ? await r.json() : [];
      if (champ.value.trim() === t) montrer(j.map(c => ({ insee: c.code, nom: c.nom, dep: c.codeDepartement, cp: (c.codesPostaux || [])[0] || '' })));
    } catch { montrer([]); }
  }, 200);
}
function montrer(l, i = 0) {
  SUGG = l; SUGG_I = l.length ? i : -1;
  liste.innerHTML = l.map((c, k) => `<li role="option" id="sugg-${k}" aria-selected="${k === SUGG_I}"><button type="button" data-k="${k}"><strong>${esc(c.nom)}</strong> <span class="petit">(${esc(c.dep)}) · ${esc(c.cp)} · ${esc(c.insee)}${INDEX?.communes.some(x => x.insee === c.insee) ? ' · relevée' : ''}</span></button></li>`).join('');
  liste.classList.toggle('cache', !l.length);
  champ.setAttribute('aria-expanded', String(!!l.length));
  if (SUGG_I >= 0) champ.setAttribute('aria-activedescendant', `sugg-${SUGG_I}`); else champ.removeAttribute('aria-activedescendant');
}
function choisir(c) { montrer([]); champ.value = c.nom; chargerCommune(c.insee, c.nom); }
$('#communes-relevees').addEventListener('change', ev => { const c = INDEX?.communes.find(x => x.insee === ev.target.value); if (c) { champ.value = c.nom; chargerCommune(c.insee, c.nom); } });

async function chargerIndex() {
  try {
    const r = await fetch('donnees/index.json', { cache: 'no-cache' });
    INDEX = r.ok ? await r.json() : { communes: [] };
  } catch { INDEX = { communes: [] }; }
  $('#communes-relevees').insertAdjacentHTML('beforeend', INDEX.communes.map(c => `<option value="${esc(c.insee)}">${esc(c.nom)} (${esc(c.insee)}) — ${nb(c.arretes)} arrêtés, relevé du ${fr(c.releve)}</option>`).join(''));
}

async function chargerCommune(insee, nom) {
  history.replaceState(null, '', `#insee=${insee}`);
  $('#communes-relevees').value = INDEX?.communes.some(c => c.insee === insee) ? insee : '';
  const c = INDEX?.communes.find(x => x.insee === insee);
  for (const s of ['#s-carte', '#s-liste', '#s-signal']) $(s).classList.add('cache');
  if (!c) {
    $('#commune-choisie').textContent = `${nom} (${insee})`;
    $('#releve-info').innerHTML = `<p class="alerte orange"><strong>${esc(nom)} n'est pas encore relevée.</strong> Le relevé se prépare
      commune par commune (lecteur du site de la mairie, ou DiaLog si la collectivité y saisit ses arrêtés). Communes
      disponibles : ${INDEX?.communes.map(x => esc(x.nom)).join(', ') || 'aucune'}.</p>`;
    DOC = null;
    return;
  }
  $('#commune-choisie').textContent = `${c.nom} (${c.insee}) — chargement…`;
  try {
    const r = await fetch(`donnees/${encodeURIComponent(c.fichier)}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    DOC = await r.json();
  } catch (e) {
    $('#releve-info').innerHTML = `<p class="alerte rouge">Lecture du relevé impossible (${esc(e.message)}).</p>`;
    return;
  }
  $('#commune-choisie').textContent = `${c.nom} (${c.insee})`;
  CHOISI = null;
  remplirMesures();
  recalculer();
  for (const s of ['#s-carte', '#s-liste', '#s-signal']) $(s).classList.remove('cache');
  rendreInfo();
  rendreTout(true);
}

function recalculer() {
  const conf = Conf.pourCommune(Conf.charger(STOCK), DOC.commune.insee);
  EVAL = evaluer(DOC, { aujourdhui: aujourdhui(), confirmations: conf });
  for (const a of EVAL.arretes) { a.fiab = fiabiliteGlobale(a); a.nsig = (EVAL.parArrete.get(a.id) || []).length; }
}

function rendreInfo() {
  const r = DOC.releve;
  const st = r.stats || {};
  const lec = [['DiaLog', 'données structurées DiaLog'], ['texte natif', 'PDF en texte'], ['OCR', 'scans lus par OCR'], ['titre seul', 'scans lus par leur seul titre'], ['texte illisible', 'PDF illisibles']]
    .filter(([k]) => st[k]).map(([k, l]) => `${st[k]} ${l}`).join(', ');
  $('#releve-info').innerHTML = `<p class="alerte bleue petit"><strong>Relevé du ${fr(r.date)}.</strong> ${esc(r.perimetre || '')}
    <br>${esc(lec)}${st.erreurs ? ` ; ${nb(st.erreurs)} document(s) non lus` : ''}. Statut établi d'après les actes publiés consultés le ${fr(r.date)} ;
    il ne tient pas compte des actes non publiés, des décisions de justice, ni de l'état de la signalisation.</p>`;
  const srcs = (r.sources || []).map(s => `<li>${esc(s.nom)}${s.url ? ` — <a href="${esc(lienSur(s.url) || '#')}" rel="noopener" target="_blank">${esc(s.url)}</a>` : ''} — ${esc(s.licence || '')}, collecte du ${fr(s.collecte)}. ${esc(s.mention || '')}</li>`).join('');
  const d = document.getElementById('mentions-commune');
  if (d) d.remove();
  $('#mentions-sources').insertAdjacentHTML('afterbegin', `<li id="mentions-commune"><strong>${esc(DOC.commune.nom)} :</strong><ul>${srcs}</ul></li>`);
}

// ------------------------------------------------------------------------------------------------------------
// 2. Filtres, liste, chiffres
// ------------------------------------------------------------------------------------------------------------
function remplirMesures() {
  const m = new Set(DOC.arretes.flatMap(a => a.mesures || []));
  $('#f-mesure').innerHTML = '<option value="">Toutes</option>' + [...m].sort().map(x => `<option>${esc(x)}</option>`).join('');
}
const valeur = id => $(id).value;
function filtres(a) {
  if (!$('#f-hors-voirie').checked && a.voirie === false) return false;
  if (valeur('#f-etat') && a.etat !== valeur('#f-etat')) return false;
  if (valeur('#f-type') && a.type !== valeur('#f-type')) return false;
  if (valeur('#f-mesure') && !(a.mesures || []).includes(valeur('#f-mesure'))) return false;
  const fiab = valeur('#f-fiab');
  if (fiab === 'ocr') { if (!String(a.lecture || '').startsWith('OCR')) return false; }
  else if (fiab && a.fiab !== fiab) return false;
  const d = a.date || a.debut || '';
  if (valeur('#f-du') && (!d || d < valeur('#f-du'))) return false;
  if (valeur('#f-au') && (!d || d > valeur('#f-au'))) return false;
  const s = valeur('#f-signal');
  if (s === 'oui' && !a.nsig) return false;
  if (/^R\d+$/.test(s) && !(EVAL.parArrete.get(a.id) || []).some(x => x.regle === s)) return false;
  const q = valeur('#f-texte').trim().toLowerCase();
  if (q && !(`${a.numero} ${(a.voies || []).map(v => nomVoie(v.cle)).join(' ')}`.toLowerCase().includes(q))) return false;
  return true;
}
const nomVoie = k => DOC.voies?.[k]?.nom || k;
for (const id of ['#f-etat', '#f-type', '#f-mesure', '#f-fiab', '#f-du', '#f-au', '#f-signal', '#f-hors-voirie']) $(id).addEventListener('change', () => rendreTout(false));
$('#f-texte').addEventListener('input', () => rendreTout(false));
document.querySelectorAll('#table-arretes th[data-tri]').forEach(th => th.addEventListener('click', () => {
  const k = th.dataset.tri; TRI = { cle: k, sens: TRI.cle === k ? -TRI.sens : 1 }; rendreListe();
}));

const filtrés = () => EVAL.arretes.filter(filtres);
function rendreTout(cadrer) { rendreChiffres(); rendreListe(); rendreCarte(cadrer); rendreSignalements(); }

function rendreChiffres() {
  const tous = EVAL.arretes.filter(a => a.voirie !== false);
  const n = e => tous.filter(a => a.etat === e).length;
  const sig = r => EVAL.signalements.filter(s => s.regle === r).length;
  const sansVoie = tous.filter(a => !(a.voies || []).some(v => DOC.voies?.[v.cle]?.geom)).length;
  // Chiffre de tête : doublons « même contenu » et incompatibilités (R3, R4, R5) ; les R6 « même mesure, à confronter »
  // (certitude faible) sont comptés à part.
  const forts = EVAL.signalements.filter(s => ['R3', 'R4', 'R5', 'R6'].includes(s.regle) && !s.faible).length;
  const faibles = EVAL.signalements.filter(s => s.regle === 'R6' && s.faible).length;
  $('#chiffres-cles').innerHTML = [
    [tous.length, 'arrêtés de voirie relevés'], [n(ETATS.VIVANT), 'vivants présumés'], [n(ETATS.ECHU), 'échus constatés'],
    [n(ETATS.ECHU_PRESUME), 'échus présumés (à confirmer)'], [n(ETATS.INCONNU), 'à l’état inconnu'],
    [sig('R2'), 'cités comme abrogés, encore publiés (R2)'], [sig('R1'), 'temporaires dont la fin est dépassée (R1)'],
    [forts, 'doublons ou incompatibilités possibles (R3 à R6)'], [faibles, 'même mesure sur la même voie, à confronter (R6, faible)'],
    [sansVoie, 'sans voie placée sur la carte'],
  ].map(([v, l]) => `<div class="chiffre"><b>${nb(v)}</b>${esc(l)}</div>`).join('');
}

function rendreListe() {
  const l = filtrés();
  const cle = TRI.cle;
  l.sort((a, b) => {
    const x = cle === 'etat' ? RANG[a.etat] : a[cle] ?? '', y = cle === 'etat' ? RANG[b.etat] : b[cle] ?? '';
    return (x < y ? -1 : x > y ? 1 : 0) * TRI.sens;
  });
  $('#compte-liste').textContent = `${l.length} arrêté(s) sur ${EVAL.arretes.length}`;
  $('#table-arretes tbody').innerHTML = l.slice(0, 1500).map(a => `<tr data-id="${esc(a.id)}" class="${a.id === CHOISI ? 'choisi' : ''}" tabindex="0">
    <td><strong>${esc(a.numero)}</strong></td><td>${fr(a.date || a.date_publication)}</td><td>${esc(a.type)}</td><td>${esc((a.mesures || []).join(', ') || '—')}</td>
    <td>${fr(a.debut)}</td><td>${fr(a.fin)}</td>
    <td>${esc((a.voies || []).slice(0, 4).map(v => nomVoie(v.cle)).join(', '))}${(a.voies || []).length > 4 ? ` <span class="petit">+ ${a.voies.length - 4}</span>` : ''}</td>
    <td>${pastilleEtat(a.etat)}</td><td class="n">${nb(a.nsig || '')}</td><td>${pastilleFiab(a.fiab)}</td></tr>`).join('')
    + (l.length > 1500 ? `<tr><td colspan="10" class="petit">… ${l.length - 1500} de plus : affinez les filtres.</td></tr>` : '');
}
$('#table-arretes tbody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-id]'); if (tr) montrerFiche(tr.dataset.id, true); });
$('#table-arretes tbody').addEventListener('keydown', ev => { const tr = ev.target.closest('tr[data-id]'); if (tr && ev.key === 'Enter') montrerFiche(tr.dataset.id, true); });

// ------------------------------------------------------------------------------------------------------------
// 3. La carte : une ligne par voie, couleur par état (le plus « vivant » des arrêtés filtrés), pointillé si douteux
// ------------------------------------------------------------------------------------------------------------
function rendreCarte(cadrer) {
  const L = window.L;
  if (!L) return;
  if (!CARTE) {
    CARTE = L.map('carte', { preferCanvas: true });
    const wmts = (couche, fmt = 'image/png') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
    const plan = L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE);
    const ortho = L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
    CONTROLE = L.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }).addTo(CARTE);
    const legende = L.control({ position: 'bottomright' });
    legende.onAdd = () => {
      const d = L.DomUtil.create('div', 'legende');
      d.innerHTML = Object.entries(COULEURS).map(([e, c]) => `<div><span class="pastille" style="background:${c}"></span>${esc(e)}</div>`).join('')
        + '<div><svg width="22" height="8" aria-hidden="true"><line x1="0" y1="4" x2="22" y2="4" stroke="#334155" stroke-width="3" stroke-dasharray="4 3"/></svg> voie à confirmer</div>';
      return d;
    };
    legende.addTo(CARTE);
  }
  if (COUCHE) { CARTE.removeLayer(COUCHE); CONTROLE.removeLayer(COUCHE); }
  const parVoie = new Map();
  for (const a of filtrés()) for (const v of a.voies || []) {
    if (!DOC.voies?.[v.cle]?.geom) continue;
    if (!parVoie.has(v.cle)) parVoie.set(v.cle, []);
    parVoie.get(v.cle).push({ a, fiab: v.fiabilite });
  }
  const feats = [...parVoie].map(([k, l]) => {
    const meilleur = l.reduce((m, x) => (RANG[x.a.etat] < RANG[m.a.etat] ? x : m), l[0]);
    const douteux = l.every(x => !FIABLES.has(x.fiab));
    return { type: 'Feature', geometry: DOC.voies[k].geom, properties: { cle: k, etat: meilleur.a.etat, douteux, n: l.length } };
  });
  COUCHE = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: f => ({ color: COULEURS[f.properties.etat], weight: f.properties.cle === CHOISI_VOIE ? 7 : 4, opacity: 0.85, dashArray: f.properties.douteux ? '6 5' : null }),
    pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 6, color: COULEURS[f.properties.etat], fillOpacity: 0.6, dashArray: f.properties.douteux ? '3 3' : null }),
    onEachFeature: (f, l) => l.bindPopup(() => popupVoie(f.properties.cle, parVoie.get(f.properties.cle))),
  }).addTo(CARTE);
  CONTROLE.addOverlay(COUCHE, 'Arrêtés par voie');
  if (cadrer) {
    const b = COUCHE.getBounds();
    if (b.isValid()) CARTE.fitBounds(b, { maxZoom: 16 }); else CARTE.setView([46.6, 2.5], 6);
  }
  setTimeout(() => CARTE.invalidateSize(), 50);
}
let CHOISI_VOIE = null;
function popupVoie(k, l) {
  const v = DOC.voies[k];
  l = [...l].sort((x, y) => RANG[x.a.etat] - RANG[y.a.etat] || String(y.a.date).localeCompare(String(x.a.date)));
  return `<div><strong>${esc(v.nom)}</strong> <span class="petit">(${esc(v.rattachement)}${v.classement && v.classement !== 'Sans objet' ? `, ${esc(v.classement.toLowerCase())}` : ''})</span>
    <ul style="padding-left:1rem;margin:.3rem 0">${l.slice(0, 12).map(({ a, fiab }) => `<li><a href="#" data-fiche="${esc(a.id)}">n° ${esc(a.numero)}</a> ${pastilleEtat(a.etat)}
      <span class="petit">${esc((a.mesures || []).join(', ') || 'mesure non lue')}${FIABLES.has(fiab) ? '' : ' — voie à confirmer'}</span></li>`).join('')}</ul>
    ${l.length > 12 ? `<div class="petit">… et ${l.length - 12} autres (voir la liste, filtre « Voie »)</div>` : ''}</div>`;
}
document.addEventListener('click', ev => { const a = ev.target.closest('[data-fiche]'); if (a) { ev.preventDefault(); montrerFiche(a.dataset.fiche, false); } });

// ------------------------------------------------------------------------------------------------------------
// 4. La fiche d'un arrêté, avec la confirmation d'un clic
// ------------------------------------------------------------------------------------------------------------
function lienPage(a, champ) {
  const l = lienSur(a.lien);
  if (!l) return '';
  const p = a.pages?.[champ];
  return a.lien_page && p ? `${l}#page=${p}` : l;
}
function ligneChamp(a, champ, libelle, valeurHtml, conf) {
  const n = a.fiabilite?.[champ]?.niveau;
  const motif = a.fiabilite?.[champ]?.motif;
  const c = conf?.[champ];
  const ext = a.extraits?.[champ] ? `<img class="extrait" src="donnees/${esc(a.extraits[champ])}" alt="Extrait du scan qui porte la valeur (${esc(libelle)})" loading="lazy">` : '';
  const page = a.pages?.[champ] && a.lien_page ? ` <a class="petit" href="${esc(lienPage(a, champ))}" target="_blank" rel="noopener">page ${nb(a.pages[champ])} du PDF</a>` : '';
  const saisie = champ === 'type'
    ? `<select aria-label="Type corrigé"><option value="">choisir…</option>${TYPES.map(t => `<option ${c?.valeur === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
    : `<input type="text" aria-label="Valeur corrigée (${esc(libelle)})" value="${esc(c?.valeur || '')}" placeholder="${['date', 'debut', 'fin'].includes(champ) ? 'AAAA-MM-JJ' : 'valeur juste'}">`;
  return `<tr><th scope="row">${esc(libelle)}</th><td>${valeurHtml}${n ? pastilleFiab(n) : ''}${motif ? ` <span class="petit gris" title="${esc(motif)}">ⓘ</span>` : ''}
    <span class="confirmer" data-champ="${esc(champ)}">
      <button type="button" class="juste" aria-pressed="${c?.statut === 'juste'}" title="La valeur relevée est juste">✓ juste</button>
      <button type="button" class="corriger" aria-pressed="${c?.statut === 'a_corriger'}" title="La valeur relevée est à corriger">✎ à corriger</button>
      ${c?.statut === 'a_corriger' ? saisie : ''}
    </span>${page}${ext}</td></tr>`;
}
function montrerFiche(id, cadrer) {
  CHOISI = id;
  const a = EVAL.arretes.find(x => x.id === id);
  if (!a) return;
  const brut = DOC.arretes.find(x => x.id === id);
  const conf = Conf.pourCommune(Conf.charger(STOCK), DOC.commune.insee)[id] || {};
  const sig = EVAL.parArrete.get(id) || [];
  const val = (a.valeurs?.vitesse_kmh ? ` (${a.valeurs.vitesse_kmh.join(', ')} km/h)` : '') + (a.valeurs?.tonnage_t ? ` (${a.valeurs.tonnage_t.join(', ')} t)` : '')
    + (a.valeurs?.sens ? ` (sens ${a.valeurs.sens.join(' / ')})` : '');
  const portee = a.portee === 'emplacement' ? '<div class="petit">Mesure ponctuelle, en un point de la voie (le n° de maison n’est pas publié : voir l’acte).</div>'
    : a.portee === 'portion' ? '<div class="petit">Mesure sur une portion de la voie (les n° de maison ne sont pas publiés : voir l’acte).</div>' : '';
  const voiesHtml = (a.voies || []).map(v => `${esc(nomVoie(v.cle))} ${pastilleFiab(v.fiabilite)} <span class="petit gris">${esc(DOC.voies?.[v.cle]?.rattachement || '')}</span>`).join('<br>') || '—';
  const corrige = ch => (brut && brut[ch] !== a[ch] ? ` <span class="petit">(relevé : ${esc(brut[ch] ?? '—')})</span>` : '');
  $('#fiche').innerHTML = `<h3>Arrêté n° ${esc(a.numero)} ${pastilleEtat(a.etat)}</h3>
    <p class="petit">${esc(a.motif)}. ${a.voirie === false ? '<strong>Présumé hors voirie</strong> (aucun mot de circulation ni de stationnement lu). ' : ''}Statut établi d'après les actes publiés consultés le ${fr(DOC.releve.date)}.</p>
    <table>
      ${ligneChamp(a, 'numero', 'N°', `${esc(a.numero)}${corrige('numero')}${a.numero_liste && a.numero_liste !== a.numero ? ` <span class="petit">(liste du site : n° ${esc(a.numero_liste)})</span>` : ''}`, conf)}
      ${ligneChamp(a, 'date', "Date de l'acte (signature)", `${a.date ? fr(a.date) : 'non trouvée'}${corrige('date')}${a.date_publication ? ` <span class="petit">(${a.source === 'docman' ? 'date indiquée par la liste du site' : 'tampon de publication'} : ${fr(a.date_publication)})</span>` : ''}`, conf)}
      ${ligneChamp(a, 'type', 'Type', `${esc(a.type)}${corrige('type')}`, conf)}
      ${ligneChamp(a, 'mesure', 'Mesure', esc((a.mesures || []).join(', ') || 'non lue') + esc(val), conf)}
      ${ligneChamp(a, 'voies', 'Voies', voiesHtml + portee + (a.troncons?.length ? `<div class="petit">Tronçon : ${esc(a.troncons.join(' ; '))}</div>` : ''), conf)}
      ${ligneChamp(a, 'debut', 'Début', `${fr(a.debut)}${corrige('debut')}`, conf)}
      ${ligneChamp(a, 'fin', 'Fin', `${fr(a.fin)}${corrige('fin')}`, conf)}
      ${a.abroge?.length ? ligneChamp(a, 'abroge', 'Abroge', esc(a.abroge.map(x => `n° ${x}`).join(', ')), conf) : '<tr><th scope="row">Abroge</th><td>aucun arrêté cité</td></tr>'}
      <tr><th scope="row">Acte officiel</th><td>${lienSur(a.lien) ? `<a href="${esc(lienSur(a.lien))}" target="_blank" rel="noopener">${a.lien_page ? 'Ouvrir le PDF officiel' : 'Ouvrir la page de publication (chercher le n°)'}</a>` : 'lien non fourni par la source'}
        <div class="petit">Source : ${esc(a.source === 'dialog' ? `DiaLog${a.organisation ? ` (${a.organisation})` : ''}` : 'site de la commune')} · lecture : ${esc(a.lecture)} · relevé du ${fr(DOC.releve.date)}</div></td></tr>
    </table>
    ${sig.length ? `<h3>Signalements</h3>${sig.map(htmlSignal).join('')}` : '<p class="petit">Aucun signalement pour cet arrêté.</p>'}
    <p class="petit">Vos avis sont gardés dans ce navigateur. Une date corrigée, un n° ou un type corrigé sont pris en compte dans l'état et les signalements ;
      les autres corrections sont notées pour l'export.</p>`;
  $('#fiche').querySelectorAll('.confirmer').forEach(span => {
    const ch = span.dataset.champ;
    span.querySelector('.juste').addEventListener('click', () => avis(id, ch, conf[ch]?.statut === 'juste' ? null : 'juste'));
    span.querySelector('.corriger').addEventListener('click', () => avis(id, ch, conf[ch]?.statut === 'a_corriger' ? null : 'a_corriger'));
    const inp = span.querySelector('input, select');
    if (inp) inp.addEventListener('change', () => avis(id, ch, 'a_corriger', inp.value));
  });
  CHOISI_VOIE = null;
  rendreListe();
  if (cadrer && CARTE && COUCHE) {
    const cles = new Set((a.voies || []).map(v => v.cle));
    const couches = COUCHE.getLayers().filter(l => cles.has(l.feature.properties.cle));
    if (couches.length) CARTE.fitBounds(window.L.featureGroup(couches).getBounds(), { maxZoom: 17 });
  }
}
function avis(id, champ, statut, valeurSaisie = null) {
  if (statut === 'a_corriger' && valeurSaisie && ['date', 'debut', 'fin'].includes(champ) && !/^\d{4}-\d{2}-\d{2}$/.test(valeurSaisie.trim())) {
    alert('Date attendue au format AAAA-MM-JJ, par exemple 2026-12-31.');
    return;
  }
  if (statut === 'a_corriger' && valeurSaisie && champ === 'type' && !TYPES.includes(valeurSaisie)) return;
  Conf.enregistrer(STOCK, DOC.commune.insee, id, champ, statut, valeurSaisie);
  recalculer();
  rendreChiffres(); rendreCarte(false); rendreSignalements();
  montrerFiche(id, false);
}

// ------------------------------------------------------------------------------------------------------------
// 5. Signalements
// ------------------------------------------------------------------------------------------------------------
function htmlSignal(s) {
  const liens = s.ids.map(id => { const a = EVAL.arretes.find(x => x.id === id); return a ? `<button type="button" class="lien" data-fiche="${esc(id)}">n° ${esc(a.numero)}</button>${lienSur(a.lien) ? ` (<a href="${esc(lienSur(a.lien))}" target="_blank" rel="noopener">acte</a>)` : ''}` : ''; }).join(' · ');
  return `<div class="signal ${esc(s.regle)}"><span class="regle">${esc(s.regle)}</span>${esc(s.message)}
    <div class="petit">Certitude : ${esc(s.certitude)} · pièces : ${liens}</div></div>`;
}
function rendreSignalements() {
  const vus = new Set(filtrés().map(a => a.id));
  const sig = EVAL.signalements.filter(s => s.ids.some(id => vus.has(id)));
  const groupes = Object.keys(REGLES).map(r => [r, sig.filter(s => s.regle === r)]);
  $('#liste-signal').innerHTML = groupes.map(([r, l]) => `<details ${l.length && ['R2', 'R3', 'R4'].includes(r) ? 'open' : ''}><summary>${esc(r)} — ${esc(REGLES[r].titre)} : ${l.length}
      <span class="petit">(certitude ${esc(REGLES[r].certitude)})</span></summary>
      ${r === 'R13' && !l.length ? '<p class="petit">Non appliquée : il faut l’inventaire des panneaux de la commune.</p>' : ''}
      ${l.slice(0, 300).map(htmlSignal).join('')}${l.length > 300 ? `<p class="petit">… ${l.length - 300} de plus (export CSV).</p>` : ''}</details>`).join('');
}

// ------------------------------------------------------------------------------------------------------------
// 6. Exports CSV (« ; », UTF-8 avec BOM, formules neutralisées)
// ------------------------------------------------------------------------------------------------------------
function telecharger(nom, contenu) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  a.download = nom; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const base = () => `arretes-${DOC.commune.insee}-${aujourdhui()}`;
$('#b-csv-liste').addEventListener('click', () => {
  const c = Conf.cellule;
  const l = [['N°', 'Date', 'Type', 'Mesures', 'Valeurs', 'Début', 'Fin', 'Voies', 'Tronçons', 'Abroge', 'État', 'Motif', 'Signalements', 'Fiabilité', 'Lecture', 'Lien vers l\'acte', 'Relevé du'].map(c).join(';')];
  for (const a of filtrés()) l.push([a.numero, a.date, a.type, (a.mesures || []).join(', '), JSON.stringify(a.valeurs || {}), a.debut, a.fin,
    (a.voies || []).map(v => nomVoie(v.cle)).join(', '), (a.troncons || []).join(' ; '), (a.abroge || []).join(', '), a.etat, a.motif,
    (EVAL.parArrete.get(a.id) || []).map(s => s.regle).join(' '), a.fiab, a.lecture, a.lien, DOC.releve.date].map(c).join(';'));
  telecharger(`${base()}-liste.csv`, '﻿' + l.join('\r\n') + '\r\n');
});
$('#b-csv-signal').addEventListener('click', () => {
  const c = Conf.cellule;
  const parId = new Map(EVAL.arretes.map(a => [a.id, a]));
  const l = [['Règle', 'Titre', 'Certitude', 'Message', 'Arrêtés', 'Liens'].map(c).join(';')];
  for (const s of EVAL.signalements) l.push([s.regle, s.titre, s.certitude, s.message, s.ids.map(id => parId.get(id)?.numero).join(' ; '),
    s.ids.map(id => parId.get(id)?.lien || '').join(' ; ')].map(c).join(';'));
  telecharger(`${base()}-signalements.csv`, '﻿' + l.join('\r\n') + '\r\n');
});
$('#b-csv-confirm').addEventListener('click', () => telecharger(`${base()}-confirmations.csv`, Conf.versCsv(Conf.charger(STOCK), DOC)));

// Ouverture : index des communes relevées, puis la commune de l'adresse (#insee=84089)
(async () => {
  await chargerIndex();
  if (!stockage) $('#releve-info').insertAdjacentHTML('beforeend', '<p class="alerte orange petit">Le stockage local est fermé dans ce navigateur : vos confirmations seront perdues au rechargement. Exportez-les en CSV.</p>');
  const m = location.hash.match(/insee=(\d[\dAB]\d{3})/);
  if (m) {
    const c = INDEX.communes.find(x => x.insee === m[1]);
    if (c) { champ.value = c.nom; chargerCommune(c.insee, c.nom); return; }
    try {
      const r = await fetch(`https://geo.api.gouv.fr/communes/${m[1]}?fields=nom,code`, { signal: AbortSignal.timeout(15000) });
      if (r.ok) { const j = await r.json(); champ.value = j.nom; chargerCommune(j.code, j.nom); }
    } catch { /* hors ligne */ }
  }
})();
