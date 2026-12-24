// Page du module « Arrêtés de voirie » : choix de la commune, carte, liste filtrable, fiche, signalements,
// confirmations de l'agent. Les données sont précalculées par outils/arretes/releve.py (donnees/) ; l'état et les
// signalements sont calculés ici, à la date du jour, avec les confirmations gardées dans ce navigateur.
// Filtre par nature (15/12/2026) : il agit sur la carte, la liste, les chiffres et les signalements, se combine avec les
// filtres de la liste et se retient dans l'adresse (#insee=…&natures=…) ; voir affichage.mjs.
// Vue « par réseau » (18/12/2026) : un réseau relevé (DIR, département, préfecture : arrêtés saisis dans DiaLog par
// l'organisation) se choisit à côté de la commune (#reseau=<SIRET>) ; son fichier a le même format, avec `reseau` à la place
// de `commune` : mêmes états, mêmes règles. Pour une DIR qui publie un planning, une couche « restrictions programmées »
// s'y ajoute (donnees/restrictions-<dir>.json) : ce ne sont pas des arrêtés, ils n'entrent ni dans la liste ni dans les règles.
// Gros réseaux découpés (18/12/2026, js/reseau-decoupe.mjs) : la tête n'a que les arrêtés non échus au relevé et un aperçu
// des tracés ; les tracés exacts se chargent par zone (zoom 11 et plus, y compris après le cadrage sur une fiche ;
// « Autour de moi »), les échus sur
// demande. Dans la vue réseau, les arrêtés échus sont masqués par défaut (case « Montrer aussi les arrêtés échus »).
import { ETATS, REGLES, TYPES, evaluer, fiabiliteGlobale, FIABLES } from './regles.mjs';
import { NATURES, IDS_NATURES, NATURE, natureDe, lireAdresse, lireArrete, lireReseau, ecrireAdresse, longueurM, traitVoie, SEUIL_VOIE_LONGUE_M } from './affichage.mjs';
import * as Conf from './confirmations.mjs';
import { creerTerrain } from './terrain.mjs';
import { ZOOM_PAQUETS, MARGE_AUTOUR_M, decoupe, adresseFichier, emprise, paquetsDeLaZone, appliquerPaquet, fusionnerEchus, echusNonCharges, masqueEchu } from './reseau-decoupe.mjs';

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

let INDEX = null, DOC = null, EVAL = null, CHOISI = null, CARTE = null, COUCHE = null, CONTROLE = null, SURLIGNE = null, FONDS = null;
// Écran « terrain » du téléphone (passe mobile, lot 2 ; js/terrain.mjs) : créé en fin de fichier.
let TERRAIN = null;
let TRI = { cle: 'date', sens: -1 };
// Natures cochées (toutes par défaut, ou celles de l'adresse) ; longueur de chaque voie tracée, en mètres.
let NATURES_CHOISIES = new Set(IDS_NATURES);
let LONGUEURS = new Map();
// L'adresse garde aussi la fiche ouverte (&arrete=…, passe mobile, lot 2) : un lien copié ou partagé la rouvre.
const adresse = (insee, reseau = null) => ecrireAdresse({ insee, reseau, natures: NATURES_CHOISIES, arrete: CHOISI }) || `${location.pathname}${location.search}`;
// L'adresse du relevé affiché (commune ou réseau).
const adresseDoc = () => (DOC?.reseau ? adresse(null, DOC.reseau.siret) : adresse(DOC?.commune?.insee));
// Restrictions programmées (planning d'une DIR) du réseau affiché, et leur couche sur la carte.
let RESTR = null, COUCHE_RESTR = null;
// Découpage d'un gros réseau : paquets de tracés chargés (ou en cours), tracés exacts lus, échus chargés ou non.
const etatDecoupe = () => ({ charges: new Set(), exacts: new Map(), echus: false, promesseEchus: null });
let DECOUPE = etatDecoupe();
const FICHE_VIDE = '<p id="fiche-vide">Choisissez un arrêté dans la liste ou une voie sur la carte : il sera surligné sur la carte et les autres pâliront.</p>';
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
$('#reseaux-releves').addEventListener('change', ev => { if (ev.target.value) chargerReseau(ev.target.value); });

async function chargerIndex() {
  try {
    const r = await fetch('donnees/index.json', { cache: 'no-cache' });
    INDEX = r.ok ? await r.json() : { communes: [] };
  } catch { INDEX = { communes: [] }; }
  $('#communes-relevees').insertAdjacentHTML('beforeend', INDEX.communes.map(c => `<option value="${esc(c.insee)}">${esc(c.nom)} (${esc(c.insee)}) — ${nb(c.arretes)} arrêtés, relevé du ${fr(c.releve)}</option>`).join(''));
  // Réseaux relevés, groupés par genre (DIR, départements, préfectures, DDT)
  const genres = [['DIR', 'Directions interdépartementales des routes'], ['département', 'Départements'], ['préfecture', 'Préfectures'], ['DDT', 'Directions départementales des territoires']];
  $('#reseaux-releves').insertAdjacentHTML('beforeend', genres.map(([g, l]) => {
    const rs = (INDEX.reseaux || []).filter(r => r.genre === g);
    return rs.length ? `<optgroup label="${esc(l)}">${rs.map(r => `<option value="${esc(r.siret)}">${esc(r.nom)} — ${nb(r.arretes)} arrêté(s)${r.restrictions_n ? ` et ${nb(r.restrictions_n)} restrictions programmées` : ''}</option>`).join('')}</optgroup>` : '';
  }).join(''));
}

async function chargerCommune(insee, nom) {
  if (DOC?.commune?.insee !== insee) CHOISI = null;
  history.replaceState(null, '', adresse(insee));
  $('#communes-relevees').value = INDEX?.communes.some(c => c.insee === insee) ? insee : '';
  $('#reseaux-releves').value = '';
  retirerRestrictions();
  DECOUPE = etatDecoupe();
  const c = INDEX?.communes.find(x => x.insee === insee);
  for (const s of ['#s-carte', '#s-liste', '#s-signal']) $(s).classList.add('cache');
  if (!c) {
    $('#commune-choisie').textContent = `${nom} (${insee})`;
    $('#releve-info').innerHTML = `<p class="ch-encadre ch-a-verifier"><strong>${esc(nom)} n'est pas encore relevée.</strong> Le relevé se prépare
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
    $('#releve-info').innerHTML = `<p class="ch-encadre ch-bloquant">Lecture du relevé impossible (${esc(e.message)}).</p>`;
    return;
  }
  $('#commune-choisie').textContent = `${c.nom} (${c.insee})`;
  installer();
  TERRAIN?.communeChargee(c);
}

// La vue « par réseau » : même page, même calcul ; le fichier porte `reseau` à la place de `commune`. Une clé interne
// « reseau-<SIRET> » tient lieu de code INSEE pour les avis de l'agent (stockage local) et l'écran terrain.
async function chargerReseau(siret) {
  const r = INDEX?.reseaux?.find(x => x.siret === siret);
  if (!r) return;
  if (DOC?.reseau?.siret !== siret) CHOISI = null;
  history.replaceState(null, '', adresse(null, siret));
  $('#communes-relevees').value = '';
  $('#reseaux-releves').value = siret;
  champ.value = '';
  retirerRestrictions();
  for (const s of ['#s-carte', '#s-liste', '#s-signal']) $(s).classList.add('cache');
  $('#commune-choisie').textContent = `${r.nom} — chargement…`;
  try {
    const rep = await fetch(`donnees/${encodeURIComponent(r.fichier)}`);
    if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
    DOC = await rep.json();
  } catch (e) {
    DOC = null;
    $('#releve-info').innerHTML = `<p class="ch-encadre ch-bloquant">Lecture du relevé impossible (${esc(e.message)}).</p>`;
    return;
  }
  DOC.commune = { insee: `reseau-${siret}`, nom: DOC.reseau?.nom || r.nom };
  DECOUPE = etatDecoupe();
  $('#f-echus').checked = false;
  // Un avis gardé sur ce téléphone qui porte sur un arrêté échu au relevé : les échus sont lus (masqués tant que la case
  // n'est pas cochée), pour que l'avis compte et s'exporte.
  const avisIds = Object.keys(Conf.pourCommune(Conf.charger(STOCK), DOC.commune.insee));
  if (decoupe(DOC)?.echus && avisIds.some(id => !DOC.arretes.some(a => a.id === id))) await lireEchus();
  $('#commune-choisie').textContent = `${r.nom} (réseau : arrêtés saisis dans DiaLog par l'organisation)`;
  installer();
  if (r.restrictions) await chargerRestrictions(r);
  TERRAIN?.communeChargee({ insee: `reseau-${siret}`, nom: DOC.commune.nom });
}

// Le relevé (commune ou réseau) vient d'être lu : tout recalculer et afficher.
function installer() {
  CHOISI = null;
  $('#l-echus').classList.toggle('cache', !DOC.reseau);
  if (!DOC.reseau) $('#f-echus').checked = false;
  $('#fiche').innerHTML = FICHE_VIDE;
  LONGUEURS = new Map(Object.entries(DOC.voies || {}).map(([k, v]) => [k, longueurM(v.geom)]));
  remplirMesures();
  recalculer();
  construireNatures();
  for (const s of ['#s-carte', '#s-liste', '#s-signal']) $(s).classList.remove('cache');
  rendreInfo();
  rendreTout(true);
}

function recalculer() {
  const conf = Conf.pourCommune(Conf.charger(STOCK), DOC.commune.insee);
  EVAL = evaluer(DOC, { aujourdhui: aujourdhui(), confirmations: conf });
  for (const a of EVAL.arretes) { a.fiab = fiabiliteGlobale(a); a.nsig = (EVAL.parArrete.get(a.id) || []).length; a.nature = natureDe(a); }
}

function rendreInfo() {
  const r = DOC.releve;
  const st = r.stats || {};
  const lec = [['DiaLog', 'données structurées DiaLog'], ['texte natif', 'PDF en texte'], ['OCR', 'scans lus par OCR'], ['titre seul', 'scans lus par leur seul titre'], ['texte illisible', 'PDF illisibles']]
    .filter(([k]) => st[k]).map(([k, l]) => `${st[k]} ${l}`).join(', ');
  $('#releve-info').innerHTML = DOC.reseau
    ? `<p class="ch-encadre ch-conseil petit"><strong>${esc(DOC.reseau.nom)} : relevé du ${fr(r.date)}.</strong> ${esc(r.perimetre || '')} :
    ${nb(st.documents ?? DOC.arretes.length)} arrêté(s), ${nb(st.troncons ?? Object.keys(DOC.voies || {}).length)} tronçon(s) de route. <strong>Donnée structurée (DiaLog) ; seul l'arrêté fait foi.</strong>
    <br>Les arrêtés échus (temporaires dont la fin est dépassée) sont masqués par défaut : DiaLog garde tout l'historique.
    Pour les voir : case « Montrer aussi les arrêtés échus » (section 3).${decoupe(DOC) ? ` Réseau volumineux : la carte montre d'abord un
    tracé simplifié des tronçons ; le tracé exact se charge en zoomant sur une zone ou en ouvrant une fiche.` : ''}
    <br>Sur la carte, une « voie » est un tronçon : les emprises d'une même route dont les PR se recouvrent sont réunies, et deux
    arrêtés ne sont comparés (doublons, chevauchements) que sur un même tronçon. Les règles R10 (compétence) et R11 (base
    légale) ne sont pas appliquées aux réseaux. Statut établi d'après les arrêtés saisis dans DiaLog, consultés le ${fr(r.date)} ;
    il ne tient compte ni des arrêtés non saisis, ni des décisions de justice, ni de l'état de la signalisation.</p>`
    : `<p class="ch-encadre ch-conseil petit"><strong>Relevé du ${fr(r.date)}.</strong> ${esc(r.perimetre || '')}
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
  const avant = $('#f-mesure').value;
  $('#f-mesure').innerHTML = '<option value="">Toutes</option>' + [...m].sort().map(x => `<option>${esc(x)}</option>`).join('');
  if (m.has(avant)) $('#f-mesure').value = avant;
}
const valeur = id => $(id).value;
// Filtres de la liste (section 3) ; le filtre par nature (section 2) s'y ajoute dans filtres().
function filtresListe(a) {
  if (!$('#f-hors-voirie').checked && a.voirie === false) return false;
  // Vue réseau : échus masqués par défaut (DiaLog garde l'historique) ; visibles si la case est cochée ou si l'état
  // « échu constaté » est choisi dans le filtre.
  if (masqueEchu(a, { reseau: !!DOC?.reseau, montrer: $('#f-echus').checked, etatChoisi: valeur('#f-etat'), ECHU: ETATS.ECHU })) return false;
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
const filtres = a => NATURES_CHOISIES.has(a.nature) && filtresListe(a);
const nomVoie = k => DOC.voies?.[k]?.nom || k;
for (const id of ['#f-etat', '#f-type', '#f-mesure', '#f-fiab', '#f-du', '#f-au', '#f-signal', '#f-hors-voirie', '#f-echus']) $(id).addEventListener('change', () => rendreTout(false));
// Montrer les échus (case, ou état « échu constaté » choisi) : ceux du relevé sont lus d'abord s'ils sont à part.
for (const id of ['#f-echus', '#f-etat']) $(id).addEventListener('change', () => {
  if (DOC?.reseau && ($('#f-echus').checked || valeur('#f-etat') === ETATS.ECHU)) chargerEchus();
});
$('#f-texte').addEventListener('input', () => rendreTout(false));
document.querySelectorAll('#table-arretes th[data-tri]').forEach(th => th.addEventListener('click', () => {
  const k = th.dataset.tri; TRI = { cle: k, sens: TRI.cle === k ? -TRI.sens : 1 }; rendreListe();
}));
// Filtres de la liste en cours, pour la ligne « n sur N affichés »
const FILTRES_LISTE = [['#f-etat', 'état'], ['#f-type', 'type'], ['#f-mesure', 'mesure'], ['#f-fiab', 'fiabilité'], ['#f-du', 'date'], ['#f-au', 'date'],
  ['#f-texte', 'voie ou n°'], ['#f-signal', 'signalements']];
const filtresListeActifs = () => [...new Set(FILTRES_LISTE.filter(([id]) => valeur(id).trim()).map(([, l]) => l))];

const filtrés = () => EVAL.arretes.filter(filtres);
function rendreTout(cadrer) { rendreNatures(); rendreChiffres(); rendreListe(); rendreCarte(cadrer); rendreSignalements(); TERRAIN?.rafraichir(); }

// ------------------------------------------------------------------------------------------------------------
// 2 bis. Le filtre par nature : une case par nature présente dans la commune, avec le nombre d'arrêtés qu'elle
// afficherait compte tenu des autres filtres ; « seule » n'affiche que cette nature.
// ------------------------------------------------------------------------------------------------------------
function construireNatures() {
  const presentes = new Set(EVAL.arretes.map(a => a.nature));
  $('#natures-cases').innerHTML = NATURES.map(n => `<span class="nature${presentes.has(n.id) ? '' : ' cache'}" data-nature="${esc(n.id)}">
    <label title="${esc(n.aide)}"><input type="checkbox" value="${esc(n.id)}"> ${esc(n.libelle)} <span class="n"></span></label>
    <button type="button" class="lien seule" data-seule="${esc(n.id)}" aria-label="${esc(`Afficher seulement : ${n.libelle}`)}">seule</button></span>`).join('');
}
function rendreNatures() {
  const base = EVAL.arretes.filter(filtresListe);
  for (const span of document.querySelectorAll('#natures-cases [data-nature]')) {
    const id = span.dataset.nature;
    const n = base.filter(a => a.nature === id).length;
    span.querySelector('input').checked = NATURES_CHOISIES.has(id);
    span.querySelector('.n').textContent = `(${n.toLocaleString('fr-FR')})`;
    span.classList.toggle('vide', !n);
  }
}
function natureChangee() {
  if (DOC) history.replaceState(null, '', adresseDoc());
  if (EVAL) rendreTout(false);
}
$('#natures-cases').addEventListener('change', ev => {
  const c = ev.target.closest('input[type=checkbox]');
  if (!c) return;
  if (c.checked) NATURES_CHOISIES.add(c.value); else NATURES_CHOISIES.delete(c.value);
  natureChangee();
});
$('#natures-cases').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-seule]');
  if (b) { NATURES_CHOISIES = new Set([b.dataset.seule]); natureChangee(); }
});
$('#b-natures-toutes').addEventListener('click', () => { NATURES_CHOISIES = new Set(IDS_NATURES); natureChangee(); });
$('#b-natures-aucune').addEventListener('click', () => { NATURES_CHOISIES = new Set(); natureChangee(); });

// Chiffres : « n sur N » dès qu'un filtre (nature ou liste) masque des arrêtés de voirie. Un signalement est compté s'il
// touche au moins un arrêté affiché (comme dans la section 4).
function rendreChiffres() {
  const tous = EVAL.arretes.filter(a => a.voirie !== false);
  const vus = filtrés().filter(a => a.voirie !== false);
  const ids = new Set(vus.map(a => a.id));
  const reduit = vus.length < tous.length;
  const compter = p => [vus.filter(p).length, tous.filter(p).length];
  const sig = p => [EVAL.signalements.filter(s => p(s) && s.ids.some(id => ids.has(id))).length, EVAL.signalements.filter(p).length];
  const etat = e => compter(a => a.etat === e);
  // Chiffre de tête : doublons « même contenu » et incompatibilités (R3, R4, R5) ; les R6 « même mesure, à confronter »
  // (certitude faible) sont comptés à part.
  const forts = sig(s => ['R3', 'R4', 'R5', 'R6'].includes(s.regle) && !s.faible);
  const faibles = sig(s => s.regle === 'R6' && s.faible);
  $('#chiffres-cles').innerHTML = [
    [[vus.length, tous.length], reduit ? 'arrêtés de voirie affichés' : 'arrêtés de voirie relevés'], [etat(ETATS.VIVANT), 'vivants présumés'], [etat(ETATS.ECHU), 'échus constatés'],
    [etat(ETATS.ECHU_PRESUME), 'échus présumés (à confirmer)'], [etat(ETATS.INCONNU), 'à l’état inconnu'],
    [sig(s => s.regle === 'R2'), 'cités comme abrogés, encore publiés (R2)'], [sig(s => s.regle === 'R1'), 'temporaires dont la fin est dépassée (R1)'],
    [forts, 'doublons ou incompatibilités possibles (R3 à R6)'], [faibles, 'même mesure sur la même voie, à confronter (R6, faible)'],
    [compter(a => !(a.voies || []).some(v => DOC.voies?.[v.cle]?.geom)), 'sans voie placée sur la carte'],
  ].map(([[n, N], l]) => `<div class="chiffre"><b>${nb(reduit ? n : N)}${reduit ? ` <span class="sur">sur ${nb(N)}</span>` : ''}</b>${esc(l)}</div>`).join('');
  const presentes = NATURES.filter(x => EVAL.arretes.some(a => a.nature === x.id));
  const cochees = presentes.filter(x => NATURES_CHOISIES.has(x.id));
  const natures = cochees.length === presentes.length ? 'toutes' : cochees.length ? cochees.map(x => x.court).join(' ; ') : 'aucune';
  const liste = filtresListeActifs();
  const echus = masquesEchus();
  $('#compte-affiches').innerHTML = `<strong>${nb(vus.length)} arrêté(s) de voirie affiché(s) sur ${nb(tous.length)}</strong>${reduit ? ' : chaque chiffre ci-dessous se lit « n affichés sur N relevés »' : ''}.
    Natures : ${esc(natures)}.${liste.length ? ` Filtres de la liste (section 3) : ${esc(liste.join(', '))}.` : ''}${echus ? ` <strong>${nb(echus)} arrêté(s) échu(s) masqué(s)</strong>
    (vue réseau : DiaLog garde tout l'historique ; case « Montrer aussi les arrêtés échus », section 3${echusNonCharges(DOC, DECOUPE.echus) ? ', ils seront alors chargés' : ''}).` : ''}`;
  $('#n-echus').textContent = echus || DECOUPE.echus ? `(${nb(echus || EVAL.arretes.filter(a => a.etat === ETATS.ECHU).length)})` : '';
}

// Vue réseau, case des échus décochée : arrêtés échus masqués, chargés ou non.
function masquesEchus() {
  if (!DOC?.reseau || $('#f-echus').checked || valeur('#f-etat') === ETATS.ECHU) return 0;
  return EVAL.arretes.filter(a => a.etat === ETATS.ECHU && a.voirie !== false).length + echusNonCharges(DOC, DECOUPE.echus);
}
function rendreListe() {
  const l = filtrés();
  const cle = TRI.cle;
  const rang = (a, k) => (k === 'etat' ? RANG[a.etat] : k === 'nature' ? IDS_NATURES.indexOf(a.nature) : a[k] ?? '');
  l.sort((a, b) => {
    const x = rang(a, cle), y = rang(b, cle);
    return (x < y ? -1 : x > y ? 1 : 0) * TRI.sens;
  });
  const masques = $('#f-hors-voirie').checked ? 0 : EVAL.arretes.filter(a => a.voirie === false).length;
  $('#compte-liste').textContent = `${l.length.toLocaleString('fr-FR')} arrêté(s) affiché(s) sur ${EVAL.arretes.length.toLocaleString('fr-FR')} relevé(s)`
    + (masques ? ` (dont ${masques.toLocaleString('fr-FR')} présumé(s) hors voirie, masqué(s))` : '');
  $('#table-arretes tbody').innerHTML = l.slice(0, 1500).map(a => `<tr data-id="${esc(a.id)}" class="${a.id === CHOISI ? 'choisi' : ''}" tabindex="0">
    <td><strong>${esc(a.numero)}</strong></td><td>${fr(a.date || a.date_publication)}</td><td>${esc(a.type)}</td><td>${esc(NATURE[a.nature]?.court || '')}</td><td>${esc((a.mesures || []).join(', ') || '—')}</td>
    <td>${fr(a.debut)}</td><td>${fr(a.fin)}</td>
    <td>${esc((a.voies || []).slice(0, 4).map(v => nomVoie(v.cle)).join(', '))}${(a.voies || []).length > 4 ? ` <span class="petit">+ ${nb(a.voies.length - 4)}</span>` : ''}</td>
    <td>${pastilleEtat(a.etat)}</td><td class="n">${nb(a.nsig || '')}</td><td>${pastilleFiab(a.fiab)}</td></tr>`).join('')
    + (l.length > 1500 ? `<tr><td colspan="11" class="petit">… ${nb(l.length - 1500)} de plus : affinez les filtres.</td></tr>` : '');
}
$('#table-arretes tbody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-id]'); if (tr) montrerFiche(tr.dataset.id, true); });
$('#table-arretes tbody').addEventListener('keydown', ev => { const tr = ev.target.closest('tr[data-id]'); if (tr && ev.key === 'Enter') montrerFiche(tr.dataset.id, true); });

// ------------------------------------------------------------------------------------------------------------
// 3. La carte : une ligne par voie, couleur par état (le plus « vivant » des arrêtés filtrés), pointillé si douteux.
// Lisibilité (15/12/2026), sans rien changer aux données : trait FIN quand la mesure ne vise peut-être qu'une partie de
// la ligne tracée (voie de plus de 1 km, ou mesures toutes ponctuelles ou sur une portion : affichage.traitVoie) ; quand
// une fiche est ouverte, l'arrêté choisi est surligné (halo sombre, sa propre couleur) et les autres voies pâlissent.
// ------------------------------------------------------------------------------------------------------------
const TRAITS = { plein: { weight: 4, opacity: 0.85, radius: 6, fillOpacity: 0.6 }, fin: { weight: 2, opacity: 0.6, radius: 4, fillOpacity: 0.35 } };
function styleVoie(f) {
  const p = f.properties, t = TRAITS[p.trait] || TRAITS.plein, point = f.geometry?.type === 'Point', pale = !!CHOISI;
  return { color: COULEURS[p.etat], fillColor: COULEURS[p.etat], weight: point ? 2 : t.weight, radius: t.radius,
    opacity: pale ? 0.3 : t.opacity, fillOpacity: pale ? 0.15 : t.fillOpacity, dashArray: p.douteux ? (point ? '3 3' : '6 5') : null };
}
// L'arrêté choisi par-dessus les autres : halo sombre puis sa couleur ; non cliquable (la voie dessous garde sa bulle).
function dessinerSurlignage() {
  const L = window.L;
  if (!L || !CARTE) return;
  if (SURLIGNE) { CARTE.removeLayer(SURLIGNE); SURLIGNE = null; }
  const a = CHOISI ? EVAL.arretes.find(x => x.id === CHOISI) : null;
  if (!a) return;
  const features = (a.voies || []).filter(v => DOC.voies?.[v.cle]?.geom)
    .map(v => ({ type: 'Feature', geometry: DOC.voies[v.cle].geom, properties: { douteux: !FIABLES.has(v.fiabilite) } }));
  if (!features.length) return;
  const fc = { type: 'FeatureCollection', features }, c = COULEURS[a.etat];
  const point = f => f.geometry?.type === 'Point';
  const halo = L.geoJSON(fc, { interactive: false,
    style: f => (point(f) ? { color: '#0f172a', weight: 3, radius: 11, opacity: 0.8, fillOpacity: 0 } : { color: '#0f172a', weight: 11, opacity: 0.5 }),
    pointToLayer: (f, ll) => L.circleMarker(ll, { interactive: false }) });
  const trait = L.geoJSON(fc, { interactive: false,
    style: f => (point(f) ? { color: c, fillColor: c, weight: 3, radius: 7, opacity: 1, fillOpacity: 0.9 }
      : { color: c, weight: 6, opacity: 1, dashArray: f.properties.douteux ? '9 6' : null }),
    pointToLayer: (f, ll) => L.circleMarker(ll, { interactive: false }) });
  SURLIGNE = L.featureGroup([halo, trait]).addTo(CARTE);
}
function surligner() {
  if (COUCHE) COUCHE.setStyle(styleVoie);
  dessinerSurlignage();
}
function rendreCarte(cadrer) {
  const L = window.L;
  if (!L) return;
  if (!CARTE) {
    CARTE = L.map('carte', { preferCanvas: true });
    const wmts = (couche, fmt = 'image/png') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
    const plan = L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE);
    const ortho = L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
    FONDS = { plan, ortho };
    CONTROLE = L.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }).addTo(CARTE);
    CARTE.on('click', e => TERRAIN?.toucherCarte(e));   // écran terrain : voies à portée du doigt (rien au bureau)
    // Réseau découpé : les tracés exacts de la zone affichée, à partir du zoom ZOOM_PAQUETS ; une bulle ouverte n'est
    // pas refermée par le nouveau dessin (il attend qu'elle se ferme).
    CARTE.on('moveend', chargerZone);
    CARTE.on('popupopen', () => { BULLE_OUVERTE = true; });
    CARTE.on('popupclose', () => { BULLE_OUVERTE = false; if (REDESSIN_EN_ATTENTE) { REDESSIN_EN_ATTENTE = false; redessiner(); } });
    const legende = L.control({ position: 'bottomright' });
    legende.onAdd = () => {
      const d = L.DomUtil.create('div', 'legende');
      const ligne = (l, attrs, couleur = '#334155') => `<div><svg width="22" height="10" aria-hidden="true"><line x1="0" y1="5" x2="22" y2="5" stroke="${couleur}" ${attrs}/></svg> ${esc(l)}</div>`;
      d.innerHTML = Object.entries(COULEURS).map(([e, c]) => `<div><span class="pastille" style="background:${c}"></span>${esc(e)}</div>`).join('')
        + ligne('voie à confirmer', 'stroke-width="3" stroke-dasharray="4 3"')
        + ligne('voie courte ou emprise exacte', 'stroke-width="4" stroke-opacity=".85"')
        + ligne('mesure peut-être sur une partie', 'stroke-width="2" stroke-opacity=".6"')
        + ligne('arrêté choisi', 'stroke-width="6"', '#0f172a')
        + `<div class="leg-restr cache">${ligne('restriction programmée (planning de la DIR)', 'stroke-width="4" stroke-dasharray="7 4"', COULEUR_RESTR).replace(/^<div>|<\/div>$/g, '')}</div>`;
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
    const trait = traitVoie(DOC.voies[k], l.map(x => x.a.portee || 'voie'), LONGUEURS.get(k) || 0);
    return { type: 'Feature', geometry: DOC.voies[k].geom, properties: { cle: k, etat: meilleur.a.etat, douteux, n: l.length, trait } };
  }).sort((x, y) => (x.properties.trait === 'fin' ? 0 : 1) - (y.properties.trait === 'fin' ? 0 : 1)); // les traits pleins par-dessus
  COUCHE = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: styleVoie,
    pointToLayer: (f, ll) => L.circleMarker(ll),
    // Au bureau, la bulle de la voie ; à l'écran terrain, le panneau du bas (terrain.mjs, toucherCarte) la remplace.
    onEachFeature: (f, l) => { if (!TERRAIN?.actif) l.bindPopup(() => popupVoie(f.properties.cle, parVoie.get(f.properties.cle))); },
  }).addTo(CARTE);
  CONTROLE.addOverlay(COUCHE, 'Arrêtés par voie');
  dessinerSurlignage();
  if (cadrer) {
    const b = COUCHE.getBounds();
    if (b.isValid()) CARTE.fitBounds(b, { maxZoom: 16, ...TERRAIN?.marges() }); else CARTE.setView([46.6, 2.5], 6);
  }
  setTimeout(() => CARTE.invalidateSize(), 50);
}
// ------------------------------------------------------------------------------------------------------------
// 3 bis. Réseau découpé : tracés exacts par paquets, échus à part (js/reseau-decoupe.mjs)
// ------------------------------------------------------------------------------------------------------------
let BULLE_OUVERTE = false, REDESSIN_EN_ATTENTE = false;
function redessiner() {
  if (!EVAL) return;
  if (BULLE_OUVERTE) { REDESSIN_EN_ATTENTE = true; return; }
  rendreCarte(false);
  TERRAIN?.rafraichir();
}
async function chargerPaquets(noms) {
  const doc = DOC, etat = DECOUPE;
  const nouveaux = noms.filter(f => !etat.charges.has(f) && adresseFichier(doc, f));
  if (!nouveaux.length) return 0;
  for (const f of nouveaux) etat.charges.add(f);
  // quatre lectures à la fois au plus
  const lus = [];
  for (let i = 0; i < nouveaux.length; i += 4) lus.push(...await Promise.all(nouveaux.slice(i, i + 4).map(async f => {
    try {
      const r = await fetch(adresseFichier(doc, f));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch { etat.charges.delete(f); return null; }   // hors ligne : l'aperçu reste, nouvel essai au prochain mouvement
  })));
  if (doc !== DOC || etat !== DECOUPE) return 0;
  const faites = lus.flatMap(p => (p ? appliquerPaquet(DOC, p, etat.exacts) : []));
  for (const k of faites) LONGUEURS.set(k, longueurM(DOC.voies[k].geom));
  if (faites.length) redessiner();
  return faites.length;
}
function chargerZone() {
  if (!decoupe(DOC) || !CARTE || CARTE.getZoom() < ZOOM_PAQUETS) return;
  const b = CARTE.getBounds();
  chargerPaquets(paquetsDeLaZone(DOC, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], DECOUPE.charges));
}
const chargerAutour = position => (decoupe(DOC) ? chargerPaquets(paquetsDeLaZone(DOC, emprise(position, MARGE_AUTOUR_M), DECOUPE.charges)) : Promise.resolve(0));
// Les échus du relevé, lus une fois (sans rien redessiner) ; rend true s'ils sont là.
async function lireEchus() {
  const d = decoupe(DOC);
  if (!d?.echus || DECOUPE.echus) return true;
  const doc = DOC, etat = DECOUPE;
  etat.promesseEchus ||= (async () => {
    const r = await fetch(adresseFichier(doc, d.echus.f));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  })();
  try {
    const e = await etat.promesseEchus;
    if (doc !== DOC || etat !== DECOUPE) return false;
    if (!etat.echus) { fusionnerEchus(DOC, e, etat.exacts); etat.echus = true; }
    return true;
  } catch (err) {
    etat.promesseEchus = null;
    $('#releve-info').insertAdjacentHTML('beforeend', `<p class="ch-encadre ch-a-verifier petit">Arrêtés échus illisibles (${esc(err.message)}) : réessayez.</p>`);
    return false;
  }
}
// Montrer les échus : lus puis tout recalculé et redessiné.
async function chargerEchus() {
  if (!decoupe(DOC)?.echus || DECOUPE.echus) return;
  $('#n-echus').textContent = '(chargement…)';
  if (!(await lireEchus())) return;
  LONGUEURS = new Map(Object.entries(DOC.voies || {}).map(([k, v]) => [k, longueurM(v.geom)]));
  remplirMesures();
  recalculer();
  construireNatures();
  rendreInfo();
  rendreTout(false);
}

function popupVoie(k, l) {
  const v = DOC.voies[k];
  l = [...l].sort((x, y) => RANG[x.a.etat] - RANG[y.a.etat] || String(y.a.date).localeCompare(String(x.a.date)));
  return `<div><strong>${esc(v.nom)}</strong> <span class="petit">(${esc(v.rattachement)}${v.classement && v.classement !== 'Sans objet' ? `, ${esc(v.classement.toLowerCase())}` : ''})</span>
    <ul style="padding-left:1rem;margin:.3rem 0">${l.slice(0, 12).map(({ a, fiab }) => `<li><a href="#" data-fiche="${esc(a.id)}">n° ${esc(a.numero)}</a> ${pastilleEtat(a.etat)}
      <span class="petit">${esc((a.mesures || []).join(', ') || 'mesure non lue')}${FIABLES.has(fiab) ? '' : ' — voie à confirmer'}</span></li>`).join('')}</ul>
    ${l.length > 12 ? `<div class="petit">… et ${nb(l.length - 12)} autres (voir la liste, filtre « Voie »)</div>` : ''}${notePartie(k, l)}</div>`;
}
// Pourquoi le trait est fin : dit dans la bulle, sans rien affirmer de la place de la mesure.
function notePartie(k, l) {
  if (traitVoie(DOC.voies[k], l.map(x => x.a.portee || 'voie'), LONGUEURS.get(k) || 0) !== 'fin') return '';
  const lg = LONGUEURS.get(k) || 0;
  return `<div class="petit gris">Trait fin : ${lg > SEUIL_VOIE_LONGUE_M ? `voie tracée sur ${esc((lg / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }))} km ; un arrêté n’en vise peut-être qu’une partie`
    : 'mesures ponctuelles ou sur une portion de la voie'} (la place exacte est dans l’acte).</div>`;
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
  const masque = !filtres(a) ? '<p class="ch-encadre ch-a-verifier petit">Cet arrêté est masqué par les filtres (nature ou liste) : il reste surligné tant que sa fiche est ouverte.</p>' : '';
  $('#fiche').innerHTML = `<div class="fiche-tete"><h3>Arrêté n° ${esc(a.numero)} ${pastilleEtat(a.etat)}</h3>
      <button type="button" class="ch-b2" id="b-fermer-fiche" title="Fermer la fiche et retirer le surlignage de la carte">Fermer</button></div>
    ${masque}
    <p class="petit">${esc(a.motif)}. ${a.voirie === false ? '<strong>Présumé hors voirie</strong> (aucun mot de circulation ni de stationnement lu). ' : ''}Statut établi d'après les actes publiés consultés le ${fr(DOC.releve.date)}.</p>
    <table>
      ${ligneChamp(a, 'numero', 'N°', `${esc(a.numero)}${corrige('numero')}${a.numero_liste && a.numero_liste !== a.numero ? ` <span class="petit">(liste du site : n° ${esc(a.numero_liste)})</span>` : ''}`, conf)}
      ${ligneChamp(a, 'date', "Date de l'acte (signature)", `${a.date ? fr(a.date) : 'non trouvée'}${corrige('date')}${a.date_publication ? ` <span class="petit">(${a.source === 'docman' ? 'date indiquée par la liste du site' : 'tampon de publication'} : ${fr(a.date_publication)})</span>` : ''}`, conf)}
      ${ligneChamp(a, 'type', 'Type', `${esc(a.type)}${corrige('type')}`, conf)}
      <tr><th scope="row">Nature</th><td>${esc(NATURE[a.nature]?.libelle || '—')} <span class="petit gris">(rangement pour le filtre, d'après les mesures lues, le type${a.cadre ? ` et le cadre lu dans l'objet de l'acte : ${esc(a.cadre)}` : ''})</span></td></tr>
      ${ligneChamp(a, 'mesure', 'Mesure', esc((a.mesures || []).join(', ') || 'non lue') + esc(val), conf)}
      ${ligneChamp(a, 'voies', 'Voies', voiesHtml + portee + (a.troncons?.length ? `<div class="petit">Tronçon : ${esc(a.troncons.join(' ; '))}</div>` : ''), conf)}
      ${ligneChamp(a, 'debut', 'Début', `${fr(a.debut)}${corrige('debut')}`, conf)}
      ${ligneChamp(a, 'fin', 'Fin', `${fr(a.fin)}${corrige('fin')}${a.jours?.length > 1 ? ` <span class="petit">(jours cités dans l'acte : ${a.jours.map(fr).join(', ')} ; la fin est le dernier)</span>` : ''}`, conf)}
      ${a.abroge?.length ? ligneChamp(a, 'abroge', 'Abroge', esc(a.abroge.map(x => `n° ${x}`).join(', ')), conf) : '<tr><th scope="row">Abroge</th><td>aucun arrêté cité</td></tr>'}
      <tr><th scope="row">Acte officiel</th><td>${lienSur(a.lien) ? `<a href="${esc(lienSur(a.lien))}" target="_blank" rel="noopener">${a.lien_page ? 'Ouvrir le PDF officiel' : 'Ouvrir la page de publication (chercher le n°)'}</a>` : 'lien non fourni par la source'}
        <div class="petit">Source : ${esc(a.source === 'dialog' ? `DiaLog${a.organisation ? ` (${a.organisation})` : ''}` : 'site de la commune')} · lecture : ${esc(a.lecture)} · relevé du ${fr(DOC.releve.date)}${DOC.reseau ? ' · donnée structurée (DiaLog) ; seul l’arrêté fait foi' : ''}</div></td></tr>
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
  $('#b-fermer-fiche').addEventListener('click', fermerFiche);
  rendreListe();
  surligner();
  history.replaceState(null, '', adresseDoc());
  TERRAIN?.ficheOuverte(id);
  if (cadrer && CARTE && SURLIGNE) {
    const b = SURLIGNE.getBounds();
    if (b.isValid()) CARTE.fitBounds(b, { maxZoom: 17, ...TERRAIN?.marges() });
  }
}
function fermerFiche() {
  CHOISI = null;
  $('#fiche').innerHTML = FICHE_VIDE;
  rendreListe();
  surligner();
  if (DOC) history.replaceState(null, '', adresseDoc());
  TERRAIN?.ficheFermee();
}
function avis(id, champ, statut, valeurSaisie = null) {
  if (statut === 'a_corriger' && valeurSaisie && ['date', 'debut', 'fin'].includes(champ) && !/^\d{4}-\d{2}-\d{2}$/.test(valeurSaisie.trim())) {
    alert('Date attendue au format AAAA-MM-JJ, par exemple 2026-12-31.');
    return;
  }
  if (statut === 'a_corriger' && valeurSaisie && champ === 'type' && !TYPES.includes(valeurSaisie)) return;
  Conf.enregistrer(STOCK, DOC.commune.insee, id, champ, statut, valeurSaisie);
  recalculer();
  rendreNatures(); rendreChiffres(); rendreCarte(false); rendreSignalements();
  montrerFiche(id, false);
  TERRAIN?.rafraichir();
}
// Écran terrain (passe mobile, lot 2) : plusieurs avis d'un coup (« Sur place, c'est juste ? »), même stockage, un seul rendu.
function avisTerrain(id, liste) {
  for (const [champ, statut, valeur = null] of liste) Conf.enregistrer(STOCK, DOC.commune.insee, id, champ, statut, valeur);
  recalculer();
  rendreNatures(); rendreChiffres(); rendreCarte(false); rendreSignalements();
  montrerFiche(id, false);
  TERRAIN?.rafraichir();
}

// ------------------------------------------------------------------------------------------------------------
// 5. Signalements
// ------------------------------------------------------------------------------------------------------------
function htmlSignal(s) {
  const liens = s.ids.map(id => { const a = EVAL.arretes.find(x => x.id === id); return a ? `<button type="button" class="lien" data-fiche="${esc(id)}">n° ${esc(a.numero)}</button>${lienSur(a.lien) ? ` (<a href="${esc(lienSur(a.lien))}" target="_blank" rel="noopener">acte</a>)` : ''}` : ''; }).join(' · ');
  return `<div class="ch-encadre ${s.regle === 'R1' || s.regle === 'R2' ? 'ch-bloquant' : 'ch-a-verifier'} signal"><span class="regle">${esc(s.regle)}</span>${esc(s.message)}
    <div class="petit">Certitude : ${esc(s.certitude)} · pièces : ${liens}</div></div>`;
}
function rendreSignalements() {
  const vus = new Set(filtrés().map(a => a.id));
  const sig = EVAL.signalements.filter(s => s.ids.some(id => vus.has(id)));
  const groupes = Object.keys(REGLES).map(r => [r, sig.filter(s => s.regle === r), EVAL.signalements.filter(s => s.regle === r).length]);
  $('#liste-signal').innerHTML = groupes.map(([r, l, total]) => `<details ${l.length && ['R2', 'R3', 'R4'].includes(r) ? 'open' : ''}><summary>${esc(r)} — ${esc(REGLES[r].titre)} : ${nb(l.length)}${l.length < total ? ` sur ${nb(total)}` : ''}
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
const base = () => `arretes-${DOC.reseau ? `reseau-${DOC.reseau.siret}` : DOC.commune.insee}-${aujourdhui()}`;
$('#b-csv-liste').addEventListener('click', () => {
  const c = Conf.cellule;
  const l = [['N°', 'Date', 'Type', 'Nature', 'Mesures', 'Valeurs', 'Début', 'Fin', 'Jours cités', 'Cadre', 'Voies', 'Tronçons', 'Abroge', 'État', 'Motif', 'Signalements', 'Fiabilité', 'Lecture', 'Lien vers l\'acte', 'Relevé du'].map(c).join(';')];
  for (const a of filtrés()) l.push([a.numero, a.date, a.type, NATURE[a.nature]?.libelle || '', (a.mesures || []).join(', '), JSON.stringify(a.valeurs || {}), a.debut, a.fin,
    (a.jours || []).join(', '), a.cadre || '', (a.voies || []).map(v => nomVoie(v.cle)).join(', '), (a.troncons || []).join(' ; '), (a.abroge || []).join(', '), a.etat, a.motif,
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

// ------------------------------------------------------------------------------------------------------------
// 7. Restrictions programmées (planning d'une DIR, vue « par réseau ») : une couche à part sur la carte et un tableau.
// Ce ne sont pas des arrêtés : ni état, ni règle, ni avis de l'agent ; le texte de l'arrêté n'est pas publié. Filtres
// propres (période, jour ou nuit, route), sans effet sur les arrêtés. Rien n'est jamais dit « en vigueur ».
// ------------------------------------------------------------------------------------------------------------
const COULEUR_RESTR = '#7c3aed';
function retirerRestrictions() {
  RESTR = null;
  if (COUCHE_RESTR && CARTE) { CARTE.removeLayer(COUCHE_RESTR); CONTROLE?.removeLayer(COUCHE_RESTR); }
  COUCHE_RESTR = null;
  $('#s-restrictions').classList.add('cache');
  document.querySelector('.legende .leg-restr')?.classList.add('cache');
}
async function chargerRestrictions(r) {
  try {
    const rep = await fetch(`donnees/${encodeURIComponent(r.restrictions)}`);
    if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
    RESTR = await rep.json();
  } catch (e) {
    $('#releve-info').insertAdjacentHTML('beforeend', `<p class="ch-encadre ch-a-verifier petit">Restrictions programmées illisibles (${esc(e.message)}).</p>`);
    return;
  }
  const rl = RESTR.releve || {};
  $('#r-periode').value = 'a-venir';   // l'archive passée n'est montrée que sur demande (« toutes (archive) »)
  $('#restrictions-avertissement').innerHTML = `<strong>Ce ne sont pas des arrêtés.</strong> ${esc(RESTR.avertissement || '')}`;
  $('#restrictions-info').innerHTML = `${nb(RESTR.restrictions.length)} restriction(s) lues dans ${nb(rl.plannings)} planning(s) hebdomadaire(s)
    (semaines du ${fr(rl.du)} au ${fr(rl.au)}), archivés chez nous chaque semaine ; relevé du ${fr(rl.date)}. Chaque restriction est placée par
    ses points de repère (PR) sur la BD TOPO (IGN), chaussée par chaussée ; le tronçon « de PR à PR » peut être plus long que la zone
    réellement neutralisée. Ces filtres n'agissent que sur ce tableau et sur leur couche de la carte.`;
  const routes = [...new Set(RESTR.restrictions.map(x => x.route))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  $('#r-route').innerHTML = '<option value="">Toutes</option>' + routes.map(x => `<option>${esc(x)}</option>`).join('');
  const srcs = (rl.sources || []).map(x => `<li>${esc(x.nom)}${x.url ? ` — <a href="${esc(lienSur(x.url) || '#')}" rel="noopener" target="_blank">${esc(x.url)}</a>` : ''} — ${esc(x.licence || '')}, collecte du ${fr(x.collecte)}. ${esc(x.mention || '')}</li>`).join('');
  document.querySelector('#mentions-commune > ul')?.insertAdjacentHTML('beforeend', srcs);
  $('#s-restrictions').classList.remove('cache');
  document.querySelector('.legende .leg-restr')?.classList.remove('cache');
  rendreRestrictions(true);
}
function restrictionsFiltrees() {
  if (!RESTR) return [];
  const p = valeur('#r-periode'), m = valeur('#r-moment'), route = valeur('#r-route'), j = aujourdhui();
  const d7 = new Date(Date.parse(j) - 7 * 864e5).toISOString().slice(0, 10);
  return RESTR.restrictions.filter(x => (p === 'toutes' || (x.jour || '') >= (p === 'semaine' ? d7 : j))
    && (!m || (m === 'nuit') === !!x.nuit) && (!route || x.route === route));
}
const lieuRestr = x => (!x.chaussees.length ? `non placée (${esc(x.rattachement || '?')})`
  : x.rattachement === 'placé' ? `${nb(x.chaussees.length)} chaussée(s)` : 'sur l’autre chaussée (à vérifier)');
function popupRestr(x) {
  return `<div><strong>Restriction programmée</strong> <span class="petit">(planning de la DIR ; texte de l'arrêté non publié)</span>
    <div>${esc(x.route)}${x.sens ? ` — ${esc(x.sens)}` : ''}</div><div>${esc(x.restriction || '')}</div>
    <div class="petit">${x.nuit ? 'Nuit' : 'Journée'} du ${fr(x.jour)}${x.horaires ? `, ${esc(x.horaires)}` : ''}</div>
    <div class="petit">${x.localisation ? `${esc(x.localisation.replace(/,(?=\S)/g, ', '))} · ` : ''}PR ${esc(x.pr_debut || '?')} → ${esc(x.pr_fin || '?')}</div>
    <div class="petit">N° de l'arrêté (selon le planning) : ${esc(x.arrete || 'non lu')}</div></div>`;
}
function rendreRestrictions(cadrer) {
  const l = restrictionsFiltrees();
  $('#compte-restrictions').textContent = `${l.length.toLocaleString('fr-FR')} restriction(s) affichée(s) sur ${RESTR.restrictions.length.toLocaleString('fr-FR')} archivée(s)`;
  $('#table-restrictions tbody').innerHTML = l.slice(0, 1000).map(x => `<tr data-r="${esc(x.id)}" tabindex="0">
    <td>${fr(x.jour)} <span class="petit">${x.nuit ? 'nuit' : 'jour'}</span></td><td>${esc(x.horaires || '—')}</td>
    <td><strong>${esc(x.route)}</strong> <span class="petit">${esc(x.sens || '')}</span></td><td>${esc(x.restriction || '—')}</td>
    <td>${esc((x.localisation || '—').replace(/,(?=\S)/g, ', '))}</td><td>${esc(x.pr_debut || '?')} → ${esc(x.pr_fin || '?')}</td><td class="petit">${lieuRestr(x)}</td>
    <td>${esc(x.arrete || '—')}</td></tr>`).join('') || '<tr><td colspan="8" class="petit">Aucune restriction programmée pour ces filtres.</td></tr>';
  const L = window.L;
  if (!L || !CARTE) return;
  if (COUCHE_RESTR) { CARTE.removeLayer(COUCHE_RESTR); CONTROLE.removeLayer(COUCHE_RESTR); }
  const feats = l.flatMap(x => x.chaussees.map(c => ({ type: 'Feature', geometry: c.geom, properties: { id: x.id } })));
  const parId = new Map(l.map(x => [x.id, x]));
  COUCHE_RESTR = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: () => ({ color: COULEUR_RESTR, weight: 5, opacity: 0.85, dashArray: '10 6', fillColor: COULEUR_RESTR, fillOpacity: 0.7, radius: 6 }),
    pointToLayer: (f, ll) => L.circleMarker(ll),
    onEachFeature: (f, couche) => couche.bindPopup(() => popupRestr(parId.get(f.properties.id))),
  }).addTo(CARTE);
  CONTROLE.addOverlay(COUCHE_RESTR, 'Restrictions programmées (planning de la DIR)');
  if (cadrer) {
    const b = L.latLngBounds([]);
    for (const c of [COUCHE_RESTR, COUCHE]) { const x = c?.getBounds(); if (x?.isValid()) b.extend(x); }
    if (b.isValid()) CARTE.fitBounds(b, { maxZoom: 15, ...TERRAIN?.marges() });
  }
}
for (const id of ['#r-periode', '#r-moment', '#r-route']) $(id).addEventListener('change', () => RESTR && rendreRestrictions(false));
function montrerRestriction(id) {
  if (!COUCHE_RESTR || !CARTE) return;
  const couches = COUCHE_RESTR.getLayers().filter(c => c.feature?.properties.id === id);
  if (!couches.length) return;
  const g = window.L.featureGroup(couches);
  CARTE.fitBounds(g.getBounds(), { maxZoom: 16, ...TERRAIN?.marges() });
  couches[0].openPopup();
  $('.colonnes-carte')?.scrollIntoView({ block: 'start' });
}
$('#table-restrictions tbody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-r]'); if (tr) montrerRestriction(tr.dataset.r); });
$('#table-restrictions tbody').addEventListener('keydown', ev => { const tr = ev.target.closest('tr[data-r]'); if (tr && ev.key === 'Enter') montrerRestriction(tr.dataset.r); });

// Ouverture : index des communes relevées, puis la commune et les natures de l'adresse (#insee=84089&natures=vitesse,poids)
async function ouvrirInsee(insee) {
  const c = INDEX.communes.find(x => x.insee === insee);
  if (c) { champ.value = c.nom; await chargerCommune(c.insee, c.nom); return; }
  try {
    const r = await fetch(`https://geo.api.gouv.fr/communes/${encodeURIComponent(insee)}?fields=nom,code`, { signal: AbortSignal.timeout(15000) });
    if (r.ok) { const j = await r.json(); champ.value = j.nom; await chargerCommune(j.code, j.nom); }
  } catch { /* hors ligne */ }
}
// La fiche demandée par l'adresse (&arrete=…, lien partagé) : ouverte si l'arrêté est dans le relevé de la commune.
async function ouvrirArrete(id, depuisLien) {
  if (!id || !EVAL) return;
  // Lien partagé vers un arrêté échu au relevé d'un réseau découpé : les échus sont lus et montrés.
  if (!EVAL.arretes.some(a => a.id === id) && decoupe(DOC)?.echus && !DECOUPE.echus) {
    $('#f-echus').checked = true;
    await chargerEchus();
  }
  if (!EVAL?.arretes.some(a => a.id === id)) return;
  montrerFiche(id, true);
  if (depuisLien && !TERRAIN?.actif) $('.colonnes-carte')?.scrollIntoView({ block: 'start' });
}
// Un lien collé dans le même onglet : on relit l'adresse (replaceState, employé partout ailleurs, ne déclenche rien).
window.addEventListener('hashchange', async () => {
  if (!INDEX || !/(?:^#|&)(?:insee|reseau|natures|arrete)=/.test(location.hash)) return; // ancre interne (« Aller au contenu ») : rien
  const adr = lireAdresse(location.hash), id = lireArrete(location.hash), reseau = lireReseau(location.hash);
  NATURES_CHOISIES = adr.natures ? new Set(adr.natures) : new Set(IDS_NATURES);
  if (reseau && reseau !== DOC?.reseau?.siret) await chargerReseau(reseau);
  else if (!reseau && adr.insee && adr.insee !== DOC?.commune?.insee) await ouvrirInsee(adr.insee);
  else if (EVAL) rendreTout(false);
  if (id && id !== CHOISI) await ouvrirArrete(id, true);
  else if (!id && CHOISI) fermerFiche();
});

// Écran terrain : il lit l'état de la page et écrit dans ses filtres (une seule source).
TERRAIN = creerTerrain({
  doc: () => DOC, eval: () => EVAL, index: () => INDEX, carte: () => CARTE, fonds: () => FONDS,
  filtres, filtresListe, filtrés,
  natures: { lire: () => NATURES_CHOISIES, ecrire: s => { NATURES_CHOISIES = new Set(s); natureChangee(); } },
  chargerCommune: (insee, nom) => { champ.value = nom; return chargerCommune(insee, nom); },
  chargerReseau,
  montrerFiche, fermerFiche, rendreCarte, avis: avisTerrain, chargerAutour,
  echusNonCharges: () => (DOC?.reseau ? echusNonCharges(DOC, DECOUPE.echus) : 0),
  confirmations: id => (DOC ? Conf.pourCommune(Conf.charger(STOCK), DOC.commune.insee)[id] || {} : {}),
  h: { esc, fr, nb, pastilleEtat, pastilleFiab, lienPage, lienSur, htmlSignal, nomVoie, aujourdhui, RANG, COULEURS, NATURE, NATURES, ETATS, REGLES },
});
(async () => {
  await chargerIndex();
  if (!stockage) $('#releve-info').insertAdjacentHTML('beforeend', '<p class="ch-encadre ch-a-verifier petit">Le stockage local est fermé dans ce navigateur : vos confirmations seront perdues au rechargement. Exportez-les en CSV.</p>');
  const adr = lireAdresse(location.hash), id = lireArrete(location.hash);
  if (adr.natures) NATURES_CHOISIES = new Set(adr.natures);
  TERRAIN.rafraichir();
  // À l'écran terrain sans commune dans l'adresse : la dernière commune (ou le dernier réseau) choisie sur ce téléphone.
  const reseau = lireReseau(location.hash);
  const derniere = !reseau && !adr.insee && TERRAIN.actif ? TERRAIN.derniereCommune() : null;
  if (reseau || /^reseau-\d{14}$/.test(derniere || '')) await chargerReseau(reseau || derniere.slice(7));
  else if (adr.insee || derniere) await ouvrirInsee(adr.insee || derniere);
  await ouvrirArrete(id, true);
})();
