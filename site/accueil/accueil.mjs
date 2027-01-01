// InfraCarto — page d'accueil : le champ, le bandeau de la collectivité et l'encart. Va avec accueil.css et la section
// #accueil de index.html ; la liste des entrées, la recherche et les comptes sont dans accueil-calcul.mjs.
// Adresses : #commune=<insee> · #epci=<siren> · #syndicat=<siren> · #departement=84 · #dir=<id> · #autoroute=<id> · #region=<id> · #tout ;
//            #pilier-donnees/<famille> ouvre l'objet, réglé sur la commune connue (inventaire/<insee> : celui de cette commune).
// Rien n'est chargé avant que l'agent touche le champ, sauf si la collectivité est déjà connue (le fichier de son département).
// La position (« Utiliser ma position ») reste en mémoire le temps de la requête : arrondie à 100 m, elle part une fois
// vers geo.api.gouv.fr, comme les noms de communes ; elle n'est ni gardée ni envoyée à InfraCarto.
import * as C from './accueil-calcul.mjs';
import { urlCommuneDepuisPosition, lireDetail, ecrireDetail } from '../mobile/site-mobile-calcul.mjs';

const doc = document, racine = doc.documentElement, $ = (id) => doc.getElementById(id);
const CLE_COLLECTIVITE = 'infrabox_collectivite', CLE_LIGNE = 'ic-derniere-ligne';
const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const auBureau = () => matchMedia('(min-width: 1024px) and (pointer: fine)').matches;
const ferme = { getItem: () => null, setItem() {}, removeItem() {} };                  // stockage du navigateur fermé : rien n'est retenu
const garde = () => { try { return localStorage || ferme; } catch { return ferme; } };
const el = (balise, a = {}, enfants = []) => { const e = doc.createElement(balise); for (const [k, v] of Object.entries(a)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); } for (const c of [].concat(enfants)) if (c) e.append(c); return e; };
const ici = () => location.pathname + location.search;

// ═════════ Ce que la page sait déjà (index.html) ═════════
const tableaux = () => ({
  GUIDES_LIBRARY: typeof GUIDES_LIBRARY === 'undefined' ? null : GUIDES_LIBRARY, PARCOURS: typeof PARCOURS === 'undefined' ? null : PARCOURS,
  ECHEANCES: typeof ECHEANCES === 'undefined' ? null : ECHEANCES, CALENDRIER: typeof CALENDRIER === 'undefined' ? null : CALENDRIER,
  MODELES: typeof MODELES === 'undefined' ? null : MODELES, MEMOS_ENTRETIEN: typeof MEMOS_ENTRETIEN === 'undefined' ? null : MEMOS_ENTRETIEN,
  DIAGNOSTIC: typeof DIAGNOSTIC === 'undefined' ? null : DIAGNOSTIC, GLOSSAIRE: typeof GLOSSAIRE === 'undefined' ? null : GLOSSAIRE,
  INNOVATIONS: typeof INNOVATIONS === 'undefined' ? null : INNOVATIONS,
});
const inventaires = () => (typeof INV_CATALOGUE === 'undefined' ? {} : INV_CATALOGUE);
const mode = () => (typeof window.invModeAffiche === 'function' ? window.invModeAffiche() : 'ouverte');
const infratrafic = (insee) => (typeof invCommuneOuverte === 'function' ? invCommuneOuverte(insee) : true);

// ═════════ Fichiers et services, lus une seule fois ═════════
const cache = new Map();
function lire(url, forme = 'json') {
  if (!cache.has(url)) cache.set(url, fetch(url, { signal: AbortSignal.timeout?.(8000) }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r[forme](); }).catch((e) => { cache.delete(url); throw e; }));
  return cache.get(url);
}
const fichierDep = (dep) => lire(`donnees/communes/${dep}.json`);
const territoire = (dossier) => lire(`accueil/donnees/territoires/${dossier}.json`);
const traverseesPar = (id) => lire(`accueil/donnees/reseaux/${id}.json`);                // les communes d'un réseau : { insee: nom }, 19 Ko au plus
/** DIR, départements, régions et sociétés d'autoroute : routes, longueur, communes traversées. [] si le fichier manque (redemandé après une minute). */
let sansReseauxJusqua = 0, ATTRIBUTION = '';
async function reseaux() {
  if (Date.now() < sansReseauxJusqua) return [];
  try { const j = await lire('donnees/reseaux.json'); ATTRIBUTION = typeof j.attribution === 'string' ? j.attribution : ''; return C.lireReseaux(j); } catch { sansReseauxJusqua = Date.now() + 60000; return []; }
}
/** Départements et DIR toujours ; intercommunalités, syndicats et réseaux dès que leurs listes (31 et 60 Ko au plus) sont là. */
let COLLECTIVITES = null;
async function collectivites() {
  if (COLLECTIVITES) return COLLECTIVITES;
  const [texte, r] = await Promise.all([lire('accueil/donnees/collectivites.txt', 'text').catch(() => null), reseaux()]), l = C.lireCollectivites(texte, r);
  if (texte !== null && r.length) COLLECTIVITES = l;                                   // incomplète : on réessaiera
  return l;
}
/** Toutes les communes, de secours : service des communes injoignable, ou nom inconnu de lui (292 Ko). */
const toutesLesCommunes = async () => C.lireCommunes(await lire('accueil/donnees/communes.txt', 'text'));
let panneJusqua = 0;
async function communes(texte) {
  if (Date.now() >= panneJusqua) try {
    const url = C.urlCommunes(texte);
    if (!url) return [];
    let r = C.communesDuService(await lire(url));
    if (!r.length && C.estUnCode(texte)) r = C.communesDuService(await lire(C.urlCommunes(texte, true)));   // pas un code postal : code INSEE
    return r;
  } catch { panneJusqua = Date.now() + 60000; }
  const l = await toutesLesCommunes();
  return C.estUnCode(texte) ? l.filter((x) => x.code === texte.trim().toUpperCase()) : l;
}

// ═════════ Le champ (liste de propositions, motif « combobox » de l'ARIA) ═════════
const champ = $('acc-champ'), liste = $('acc-propositions'), etat = $('acc-etat');
let PROPOSEES = [], CHOISIE = -1, POUR = null, FLECHES = false, tour = 0, minuterie = null, DISCRET = false;
if (matchMedia('(min-width: 640px)').matches) champ.placeholder = champ.dataset.exempleLong; else if (innerWidth < 360) champ.placeholder = champ.dataset.exempleCourt;
function montrer(l, choisie = l.length ? 0 : -1) {
  PROPOSEES = l; CHOISIE = choisie;
  liste.replaceChildren(...l.map((x, k) => {
    const li = el('li', { role: 'option', id: `acc-prop-${k}`, 'aria-selected': String(k === choisie) }, [el('b', { texte: x.nom }), !x.action && el('span', { texte: C.precision(x) })]);
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('click', () => (x.action ? x.action() : choisir(x)));
    return li;
  }));
  liste.hidden = !l.length;
  champ.setAttribute('aria-expanded', String(!!l.length));
  if (choisie >= 0) { champ.setAttribute('aria-activedescendant', `acc-prop-${choisie}`); liste.children[choisie].scrollIntoView({ block: 'nearest' }); } else champ.removeAttribute('aria-activedescendant');
}
function dire(texte, boutons = []) {
  etat.replaceChildren(...(texte ? [texte] : []), ...boutons.map(([nom, f]) => { const b = el('button', { type: 'button', texte: nom }); b.addEventListener('click', f); return b; }));
}
const POSITION = { nom: 'Utiliser ma position', action: () => { montrer([]); localiser(); } };

async function proposer() {
  const texte = champ.value.trim(), moi = ++tour;
  clearTimeout(minuterie); FLECHES = false;
  if (!texte) {                                                                        // champ touché et vide : un exemple de chaque sorte
    const ex = C.exemples(await collectivites());
    if (moi === tour && doc.activeElement === champ) { POUR = ''; montrer(matchMedia('(pointer: coarse)').matches ? [POSITION, ...ex] : ex, -1); }
    return;
  }
  if (C.plier(texte).length < 2) { POUR = texte; montrer([]); return; }
  let r, l;
  try { const [a, b] = await Promise.all([collectivites(), communes(texte)]); r = C.chercher([...a, ...b], texte); }
  catch {                                                                              // ni le service, ni notre fichier de secours
    if (moi !== tour) return;
    r = C.chercher(await collectivites(), texte); POUR = texte; montrer(r);
    if (!r.length) dire('La liste des communes ne répond pas.', [[`Continuer avec « ${texte} »`, () => choisir({ type: 'commune', code: null, nom: texte })]]);
    return;
  }
  if (moi !== tour) return;
  POUR = texte; dire(''); montrer(r);
  if (r[0]?.type === 'commune') fichierDep(C.depDe(r[0].code)).catch(() => {});         // d'avance : le fichier du département (6 Ko)
  if (r.length) return;
  try { l = C.estUnCode(texte) || C.routeDe(texte) ? [] : C.ressemblants(await toutesLesCommunes(), texte); } catch { l = []; }
  if (moi === tour) dire(C.introuvable(texte), l.map((x) => [`Plutôt ${x.nom} (${C.depDe(x.code)}) ?`, () => choisir(x)]));
}
champ.addEventListener('input', () => { ++tour; clearTimeout(minuterie); dire(''); if (POUR === '') montrer([]);   // les exemples s'effacent à la première lettre
  if (C.plier(champ.value).length < 2) proposer(); else minuterie = setTimeout(proposer, 160); });
// Au bureau, le curseur est posé dans le champ dès l'arrivée : l'écran reste nu et rien n'est chargé jusqu'au premier geste.
champ.addEventListener('focus', () => { racine.classList.add('acc-saisie'); if (DISCRET) return; collectivites(); if (!champ.value.trim()) proposer(); });
champ.addEventListener('click', () => { if (!champ.value.trim() && liste.hidden) proposer(); });
champ.addEventListener('blur', () => setTimeout(() => { if (doc.activeElement !== champ) { racine.classList.remove('acc-saisie'); montrer([]); POUR = null; } }, 150));
champ.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' && !champ.value.trim() && liste.hidden) { e.preventDefault(); proposer(); return; }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && PROPOSEES.length) {
    e.preventDefault(); FLECHES = true;
    montrer(PROPOSEES, CHOISIE < 0 ? (e.key === 'ArrowDown' ? 0 : PROPOSEES.length - 1) : (CHOISIE + (e.key === 'ArrowDown' ? 1 : -1) + PROPOSEES.length) % PROPOSEES.length);
  }
  if (e.key === 'Escape' && PROPOSEES.length) { e.stopPropagation(); montrer([]); }
});
$('acc-formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  const texte = champ.value.trim(), montree = FLECHES && !liste.hidden && PROPOSEES[CHOISIE];
  if (montree) { if (montree.action) montree.action(); else choisir(montree); return; }       // choisie aux flèches
  if (C.plier(texte).length < 2) { champ.focus(); dire('Tapez le nom de votre commune, de votre collectivité ou de votre réseau.'); return; }
  if (POUR !== texte || !PROPOSEES.length) await proposer();
  const memes = C.homonymes(PROPOSEES, texte);
  if (memes.length) { montrer(PROPOSEES, -1); champ.focus(); dire(C.aChoisir(memes, texte)); return; }
  const x = PROPOSEES[CHOISIE];
  if (x && !x.action) choisir(x);
});
/** Sur un geste seulement. */
function localiser() {
  if (!('geolocation' in navigator)) { dire('Ce navigateur ne donne pas la position : tapez le nom de la commune.'); return; }
  dire('Recherche de votre position…');
  navigator.geolocation.getCurrentPosition(async (p) => {
    try {
      const [x] = C.communesDuService(await lire(urlCommuneDepuisPosition(p.coords.latitude, p.coords.longitude)));
      if (x) choisir(x); else { dire('Aucune commune française trouvée à cette position : tapez son nom.'); champ.focus(); }
    } catch { dire('Commune introuvable sans réseau : tapez son nom.'); }
  }, (err) => {
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    dire(err && err.code === 1
      ? (iphone ? 'Position refusée. Pour l’autoriser : Réglages › Confidentialité et sécurité › Service de localisation › Sites web Safari › « Lorsque l’app est active ». Sinon, tapez le nom de la commune.'
        : 'Position refusée : autorisez la localisation pour ce site dans les réglages du navigateur, ou tapez le nom de la commune.')
      : 'Position indisponible : tapez le nom de la commune.');
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
}

// ═════════ La collectivité choisie, et la commune que lisent les rubriques ═════════
let COLLECTIVITE = null, COMMUNE = null;                    // gardées ici aussi : le site marche stockage fermé
const memoire = () => { if (COLLECTIVITE) return COLLECTIVITE; try { const m = JSON.parse(garde().getItem(CLE_COLLECTIVITE) || 'null'); if (m && C.TYPES.includes(m.type) && m.nom) return COLLECTIVITE = m; } catch { /* illisible */ }
  // Agent déjà venu avant cette page d'accueil : sa commune est connue par son nom et son code.
  const d = lireDetail(garde(), typeof window.getMyCommune === 'function' ? window.getMyCommune() : ''); return d && d.insee ? { type: 'commune', code: d.insee, nom: d.nom } : null; };
function retenir(c) {
  if (c.type === 'tout') return;
  COLLECTIVITE = c;
  try { garde().setItem(CLE_COLLECTIVITE, JSON.stringify(c)); } catch { /* plein ou fermé */ }
  if (c.type === 'commune') retenirCommune(c.code, c.nom);
}
/** Les rubriques ne lisent que la commune : jamais le nom d'une intercommunalité. */
function retenirCommune(insee, nom) {
  COMMUNE = { insee: insee || null, nom, dep: insee ? C.depDe(insee) : null };
  ecrireDetail(garde(), COMMUNE);
  if (typeof window.setMyCommune === 'function') window.setMyCommune(nom);
}
function choisir(x) {
  const c = { type: x.type, code: x.code, nom: x.nom, ...(x.dossier ? { dossier: x.dossier } : {}) };
  montrer([]); dire(''); champ.blur(); racine.classList.remove('acc-saisie');
  retenir(c);
  history.pushState({}, '', ici() + C.adresseDe(c)); VUE = location.hash;
  ouvrir(c, { anime: true, focus: true });
}

// ═════════ Les nombres ═════════
async function releve(c) {
  if (C.estReseau(c)) { const x = C.reseauDe(await reseaux(), c); return x?.objets ? { osm: x.objets, peu: x.peu, date: x.objetsDate } : null; }
  if (c.type === 'commune' && !c.code) return null;
  if (c.type === 'tout') { const r = await lire('donnees/communes/resume.json'); return { osm: r.osm.totaux, date: Object.values(r.osm.dates)[0] }; }
  if (c.type === 'commune') { const f = await fichierDep(C.depDe(c.code)); return f[c.code] ? { osm: f[c.code].osm, date: f._meta.osm.date } : null; }
  const dossier = c.type === 'departement' ? c.code : c.dossier || (await collectivites()).find((x) => x.type === c.type && x.code === c.code)?.dossier;
  const membres = C.membres(await territoire(dossier), c), fichiers = await Promise.all([...new Set(Object.keys(membres).map(C.depDe))].map(fichierDep));
  return { ...C.additionner(membres, Object.assign({}, ...fichiers)), date: fichiers[0]?._meta.osm.date, communes: membres };
}
const auPlus = (p, ms) => Promise.race([p, new Promise((r) => { setTimeout(r, ms, undefined); })]);

// ═════════ L'encart ═════════
const derniereLigne = { id: null, noter(id) { this.id = id; try { sessionStorage.setItem(CLE_LIGNE, id); } catch { /* fermé */ } }, reprendre() { let id = this.id; try { id = sessionStorage.getItem(CLE_LIGNE) || id; sessionStorage.removeItem(CLE_LIGNE); } catch { /* fermé */ } this.id = null; return id; } };
function rendreLigne(x, c, r, traversees) {
  const t = el('span', { class: 'acc-t' }, [el('span', { texte: x.nom }), x.maquette && el('span', { class: 'acc-maquette', texte: 'maquette' }), x.detail && el('small', { texte: x.detail }), x.inscription && mode() !== 'ouverte' && el('small', { texte: 'Inscription gratuite' })]);
  const tuile = window.InfraCarto.tuile(x.id);                          // sa forme dit la famille (commun/charte.js)
  const n = el('span', { class: 'acc-n', 'data-n': x.id, texte: x.n ? C.nombreFr(x.n) : '' }), li = el('li', { class: x.phare ? 'acc-phare' : null });
  if (!x.choix) {
    const a = el('a', { class: 'acc-ligne', id: `acc-ligne-${x.id}`, href: x.href }, [tuile, t, n]);
    // La rubrique Données s'ouvre sur la commune de l'encart, même si une autre a été regardée entre-temps.
    a.addEventListener('click', () => { if (c.type === 'commune') retenirCommune(c.code, c.nom); derniereLigne.noter(x.id); });
    li.append(a);
    return li;
  }
  // Territoire de plusieurs communes : la page derrière travaille commune par commune ; on la choisit ici, au moment utile.
  const b = el('button', { type: 'button', class: 'acc-ligne', id: `acc-ligne-${x.id}`, 'aria-expanded': 'false' }, [tuile, t, n]);
  b.addEventListener('click', () => {
    const p = li.querySelector('.acc-choix');
    if (p) { p.remove(); b.setAttribute('aria-expanded', 'false'); return; }
    const l = C.communesDeLaLigne(x, r?.communes ? r : { communes: traversees }), option = (y) => el('option', { value: y.insee, texte: y.n ? `${y.nom} (${C.nombreFr(y.n)})` : y.nom });
    const s = el('select', { id: `acc-choix-${x.id}` }, C.estReseau(c) ? C.parDepartement(l).map(([d, m]) => el('optgroup', { label: d }, m.map(option))) : l.map(option));
    const deja = (COMMUNE || lireDetail(garde(), typeof window.getMyCommune === 'function' ? window.getMyCommune() : ''))?.insee;
    if (l.some((y) => y.insee === deja)) s.value = deja;                                 // la dernière regardée : on ne la rechoisit pas à chaque ligne
    const a = el('a', { texte: 'Ouvrir' }), regler = () => { a.href = x.lien ? x.lien(s.value) : x.href; };
    regler(); s.addEventListener('change', regler);
    a.addEventListener('click', () => { retenirCommune(s.value, l.find((y) => y.insee === s.value).nom); derniereLigne.noter(x.id); });
    li.append(el('div', { class: 'acc-choix' }, [el('label', { for: s.id, texte: C.estReseau(c) ? 'Dans quelle commune de votre réseau ?' : 'Dans quelle commune ?' }), el('div', {}, [s, a])]));
    b.setAttribute('aria-expanded', 'true'); s.focus();
  });
  li.append(b);
  return li;
}

let numero = 0, OUVERTE = null;                             // OUVERTE : { cle, c } de l'encart déjà dessiné
const cleDe = (c) => [c.type, c.code, c.nom, mode(), infratrafic(c.type === 'commune' ? c.code : null)].join('|');
function tete(c, r, reseau = null, traversees = null) {
  $('acc-nom').textContent = c.nom; $('acc-nom').classList.toggle('acc-long', c.nom.length > 26); $('acc-bandeau').classList.toggle('acc-large', C.estReseau(c) || c.nom.length > 17);
  $('acc-ou').textContent = C.situation(c, r, reseau); $('acc-etendue').textContent = C.etendue(c, reseau, traversees);
  $('acc-societe').textContent = C.mentions(c, reseau, ATTRIBUTION);
  $('acc-changer').textContent = c.type === 'tout' ? 'Indiquer ma commune' : 'Changer';
  doc.title = `${c.nom} — InfraCarto`;
  import('./partage.mjs').then((m) => m.partager(c), () => {});      // « Envoyer à un collègue » ; caché s'il ne se charge pas
}
const lesArretes = () => Promise.all(['index.json', 'dialog/index.json'].map((f) => lire(`modules/arretes/donnees/${f}`).catch(() => null))).then((x) => C.indexArretes(...x));
async function ouvrir(c, { anime = false, focus = false, retour = false } = {}) {
  const moi = ++numero, cle = cleDe(c);
  import('./voirie-comptee.mjs').then((m) => m.montrer(c, { lire, el })).catch(() => {});      // sa ligne arrive seule : rien ne l'attend
  if (OUVERTE?.cle === cle && (OUVERTE.r || OUVERTE.reseau || !c.code)) {                   // déjà dessiné : rien à relire
    tete(c, OUVERTE.r, OUVERTE.reseau, OUVERTE.traversees); derouler(anime);
    if (focus) $('acc-nom').focus({ preventScroll: true }); if (retour) revenirALaLigne();
    return;
  }
  OUVERTE = null;
  for (const id of ['acc-l-donnees', 'acc-l-documentation', 'acc-l-applications', 'acc-l-pas-encore']) $(id).replaceChildren();
  $('acc-colonnes').style.visibility = $('acc-promesse').style.visibility = 'hidden'; $('acc-pas-encore').hidden = true;
  tete(c, null); derouler(anime);
  const simple = c.type === 'commune' || c.type === 'tout', patience = setTimeout(() => { if (moi === numero) $('acc-attente').hidden = simple; }, 400);
  // On attend les nombres 0,7 s au plus (2,5 s pour un territoire), la liste des arrêtés 2,5 s : l'ordre des lignes ne bouge plus ensuite.
  const attendu = releve(c).catch(() => null), index = lesArretes();
  const fiche = C.estReseau(c) || c.type === 'departement' ? reseaux().then((l) => C.reseauDe(l, c)) : null;
  // Une autoroute pas encore ouverte (longueur inconnue) n'a pas de liste de communes.
  const liste = C.estReseau(c) ? fiche.then((x) => (x && !x.km ? null : traverseesPar(c.code))).catch(() => null) : null;
  const [r, arretes, reseau, traversees] = await Promise.all([auPlus(attendu, simple ? 700 : 2500), auPlus(index, 2500), auPlus(fiche, 2500), auPlus(liste, 2500)]);
  clearTimeout(patience);
  if (moi !== numero) return;
  dessiner(c, r || null, arretes || null, reseau || null, traversees || null);
  if (traversees === undefined) liste.then((x) => { if (x && OUVERTE?.c === c) dessiner(c, OUVERTE.r, OUVERTE.arretes, OUVERTE.reseau, x); });   // arrivée en retard : mêmes lignes, avec le choix
  if (r === undefined && fiche) Promise.all([attendu, fiche]).then(([x, f]) => { if (x && OUVERTE?.c === c) dessiner(c, x, OUVERTE.arretes, f, OUVERTE.traversees); }).catch(() => {});
  else if (r === undefined) attendu.then((x) => { if (x && OUVERTE?.c === c) completer(c, x); });
  if (anime) monter();
  if (focus) $('acc-nom').focus({ preventScroll: true });          // le lecteur d'écran lit le nom, puis la phrase du grand nombre
  if (retour) revenirALaLigne();
}
function dessiner(c, r, arretes, reseau, traversees) {
  const m = mode(), e = C.entrees({ ici: c, reseau, traversees, releve: r, arretes, inventaires: inventaires(), mode: m, infratrafic, documentation: C.compterDocumentation(tableaux()) });
  for (const g of ['donnees', 'documentation', 'applications']) $(`acc-l-${g}`).replaceChildren(...e[g].map((x) => rendreLigne(x, c, r, traversees)));
  ['donnees', 'documentation', 'applications'].forEach((g, k) => { $('acc-sauts').children[k].lastElementChild.textContent = e[g].length; });
  tete(c, r, reseau, traversees);
  $('acc-total').textContent = e.total; $('acc-phrase').textContent = C.phrase(e); $('acc-condition').textContent = C.condition(e, m); $('acc-promesse').classList.toggle('acc-sauf', C.condition(e, m).length > 17);
  origine(c, r, traversees);
  $('acc-vides').textContent = e.vides.length ? `Rien de noté pour l’instant : ${e.vides.map((x) => x.court).join(', ')}.` : '';
  $('acc-maquettes').hidden = !e.applications.some((x) => x.maquette);
  suivreApplications(e.applications);
  $('acc-t-pas-encore').textContent = C.titrePasEncore(c, e.enPartie);
  $('acc-l-pas-encore').replaceChildren(...e.pasEncore.map((x) => el('li', {}, [x.texte, x.lien && el('a', { href: x.href, texte: x.lien })])));
  $('acc-pas-encore').hidden = !e.pasEncore.length;
  $('acc-attente').hidden = true; $('acc-colonnes').style.visibility = $('acc-promesse').style.visibility = '';
  OUVERTE = { cle: cleDe(c), c, r, arretes, reseau, traversees };
  marquer();
}
/** La page Applications s'ouvre elle aussi sur la commune choisie : ses liens sont ceux de l'encart ; sans commune, l'outil sans réglage. */
function suivreApplications(applications) {
  for (const a of doc.querySelectorAll('#outils-gratuits a[data-outil]')) {
    a.dataset.base ??= a.getAttribute('href');
    const x = applications.find((y) => y.id === a.dataset.outil);
    a.setAttribute('href', x && !x.choix ? x.href : a.dataset.base);
  }
}
/** Arrivé droit sur Applications, sans passer par l'encart : les liens suivent la collectivité retenue, sinon ceux de l'outil seul. */
async function applicationsSeules() {
  const c = memoire();
  if (!c || (OUVERTE && cleDe(OUVERTE.c) === cleDe(c))) return;
  const arretes = await auPlus(lesArretes(), 2500);
  if (racine.dataset.accueil === 'non') suivreApplications(C.entrees({ ici: c, arretes: arretes || null, mode: mode(), infratrafic }).applications);
}
function origine(c, r, traversees) {
  const o = C.origine(c, r, c.type === 'commune' ? inventaires()[c.code] : null, traversees), date = r && C.dateFr(r.date);
  $('acc-origine').textContent = o.texte; $('acc-source').hidden = !o.source; $('acc-date').textContent = date ? `, ${date}` : '';
}
/** Nombres arrivés après l'affichage : ils se posent sur les lignes, qui ne bougent pas. */
function completer(c, r) {
  for (const o of C.OBJETS) { const n = doc.querySelector(`#acc-l-donnees [data-n="${o.id}"]`), v = C.compter(r.osm, o); if (n && !o.sansNombre && v) n.textContent = C.nombreFr(v); }
  origine(c, r, OUVERTE.traversees); $('acc-ou').textContent = C.situation(c, r, OUVERTE.reseau);
}

// Mouvement unique : le fond nuit se replie en bandeau, puis les trois groupes montent.
const COURBE = 'cubic-bezier(.2,.8,.2,1)';
function derouler(anime) {
  const scene = $('acc-scene'), avant = scene.offsetHeight, deja = racine.dataset.accueil === 'encart';
  racine.dataset.accueil = 'encart';
  if (!deja || anime) scrollTo({ top: 0, behavior: 'instant' });
  if (anime && !deja && !calme()) {
    scene.style.overflow = 'hidden';
    scene.animate([{ height: `${avant}px` }, { height: `${scene.offsetHeight}px` }], { duration: 420, easing: COURBE }).finished.catch(() => {}).then(() => { scene.style.overflow = ''; });
  }
}
function monter() {
  if (calme()) return;
  [...doc.querySelectorAll('.acc-groupe')].forEach((g, k) => g.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 70 * k, easing: COURBE, fill: 'backwards' }));
}
/** Retour depuis une page de détail : la ligne ouverte est de nouveau sous les yeux et sous le focus. */
function revenirALaLigne() {
  const id = derniereLigne.reprendre(), a = id && $(`acc-ligne-${id}`);
  if (!a) return;
  a.focus({ preventScroll: true });
  const b = a.getBoundingClientRect();
  if (b.top < 120 || b.bottom > innerHeight - 80) a.scrollIntoView({ block: 'center', behavior: 'instant' });
}
function arriver({ focus = false } = {}) {
  numero++;
  racine.dataset.accueil = 'arrivee'; doc.title = 'InfraCarto — Les données de votre collectivité, en deux clics';
  scrollTo({ top: 0, behavior: 'instant' }); montrer([]); dire(''); champ.value = ''; POUR = null;
  const m = memoire(), rev = $('acc-revenir');
  rev.hidden = !m; if (m) { rev.textContent = `Revenir ${C.versLa(m)}`; rev.href = C.adresseDe(m) || '#'; }
  if (focus || auBureau()) { DISCRET = auBureau(); champ.focus({ preventScroll: true }); DISCRET = false; }
}

// ═════════ Adresses et historique ═════════
let VUE = location.hash;                                   // la dernière adresse affichée
async function nommer(a) {
  const m = memoire();
  if (m && m.type === a.type && m.code === a.code) return m;
  if (a.type === 'commune') { const nom = (await territoire(C.depDe(a.code))).communes[a.code]; return nom ? { ...a, nom } : null; }
  const x = (await collectivites()).find((y) => y.type === a.type && (y.code === a.code || (a.type === 'dir' && y.code === `dir-${a.code}`)));
  return x ? { type: x.type, code: x.code, nom: x.nom, ...(x.dossier ? { dossier: x.dossier } : {}) } : null;
}
/** Ce que l'accueil montre pour l'adresse courante. « retour » : l'agent revient d'une page (historique). */
async function afficher({ retour = false } = {}) {
  VUE = location.hash;
  const a = C.lireAdresse(location.hash), moi = ++numero;
  if (a?.type === 'tout') return ouvrir(C.PARTOUT, { retour });
  if (a) {
    let c = null;
    try { c = await nommer(a); } catch { /* fichier injoignable */ }
    if (moi !== numero) return undefined;
    if (!c) return arriver();
    retenir(c);
    return ouvrir(c, { retour });
  }
  const m = memoire(), s = history.state || {};
  if (m && !s.changer && !s.arrivee) {
    if (!location.hash) { history.replaceState({}, '', ici() + C.adresseDe(m)); VUE = location.hash; }   // une autre adresse (#mon-acces…) reste à qui la lit
    return ouvrir(m);
  }
  if (!location.hash && !s.changer) history.replaceState({ ...s, arrivee: true }, '');
  return arriver({ focus: !!s.changer });
}
/** #pilier-donnees/<famille> : l'objet, déjà réglé sur la commune connue ; #pilier-donnees/inventaire(/<insee>) : le parcours de l'inventaire. */
async function ouvrirDonnee(famille, insee) {
  // Un réseau routier, un département : sa carte à lui, sans choisir de commune.
  if (/^[a-z][\w-]+$/.test(insee || '') && (await import('./reseau-carte.mjs')).ouvrir(famille, insee)) return;
  const nom = typeof window.getMyCommune === 'function' ? window.getMyCommune() : '', d = lireDetail(garde(), nom);
  const c = d && d.insee ? d : COMMUNE && COMMUNE.insee && (!nom || C.plier(nom) === C.plier(COMMUNE.nom)) ? COMMUNE : null;
  // L'inventaire d'une autre commune que la sienne : un exemple, qui ne change pas la commune de l'agent.
  if (famille === 'inventaire' && inventaires()[insee] && c?.insee !== insee) { window.invVoirExemple(c); return; }
  if (c && !(typeof INV_COMMUNE !== 'undefined' && INV_COMMUNE && INV_COMMUNE.insee === c.insee)) window.invSelectionnerCommune({ insee: c.insee, nom: c.nom, dep: c.dep || C.depDe(c.insee) });
  if (famille === 'inventaire') { window.openInventaireDrawer(); return; }
  if (typeof DATA_DETAILS === 'undefined' || !Object.hasOwn(DATA_DETAILS, famille)) return;
  if (c) { window.invOuvrirObjet(famille); tenirSousLesYeux($('inv-parcours'), $('data-drawer')); } else window.toggleDataDrawer(famille);
}
/** Le bloc de la commune, au-dessus, se remplit après coup : l'objet demandé reste sous les yeux, jusqu'au premier geste de l'agent (8 s au plus). */
function tenirSousLesYeux(dessus, objet) {
  if (!dessus || !objet || typeof ResizeObserver === 'undefined') return;
  const tenir = () => { if (racine.dataset.accueil === 'non' && !objet.classList.contains('hidden')) objet.scrollIntoView({ block: 'start', behavior: 'instant' }); };
  const o = new ResizeObserver(tenir), gestes = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const fin = () => { o.disconnect(); clearTimeout(m); for (const g of gestes) removeEventListener(g, fin); }, m = setTimeout(fin, 8000);
  tenir(); o.observe(dessus); for (const g of gestes) addEventListener(g, fin, { passive: true });
}
/** Le routeur de la page annonce chaque vue : l'accueil (vue nulle) ou une rubrique. */
let parHistorique = false;
doc.addEventListener('infracarto:vue', (e) => {
  const { vue, type, id } = e.detail, retour = parHistorique;
  parHistorique = false;
  if (!vue) { afficher({ retour }); return; }
  numero++; VUE = location.hash;
  if (vue === 'pilier-donnees' && type) ouvrirDonnee(type, id);
  if (vue === 'pilier-appli') applicationsSeules();
});
// Bouton Retour ou Suivant : le routeur suit quand l'adresse change ; ici, seulement quand elle est la même (« Changer »).
addEventListener('popstate', () => { if (location.hash === VUE) { if (racine.dataset.accueil !== 'non') afficher({ retour: true }); } else parHistorique = true; });
addEventListener('pageshow', (e) => { if (e.persisted && racine.dataset.accueil === 'encart') revenirALaLigne(); });   // page rendue telle quelle : le script ne repart pas
// Le mode vient du serveur, après le premier affichage : l'encart est redessiné sur place, sans mouvement.
doc.addEventListener('infracarto:mode', () => { if (OUVERTE && racine.dataset.accueil === 'encart' && cleDe(OUVERTE.c) !== OUVERTE.cle) dessiner(OUVERTE.c, OUVERTE.r, OUVERTE.arretes, OUVERTE.reseau, OUVERTE.traversees); });

$('acc-changer').addEventListener('click', () => { history.pushState({ changer: true }, '', ici()); VUE = ''; arriver({ focus: true }); });
$('acc-revenir').addEventListener('click', (e) => { e.preventDefault(); const m = memoire(); if (m) choisir(m); });
doc.querySelector('.acc-pied a[href="#tout"]').addEventListener('click', (e) => { e.preventDefault(); choisir(C.PARTOUT); });
$('acc-rechercher').addEventListener('click', () => window.openSearchModal());

// ── Barre des trois groupes (téléphone) : des boutons, une ancre écraserait l'adresse ──
const GROUPES = ['donnees', 'documentation', 'applications'];
for (const b of $('acc-sauts').children) b.addEventListener('click', () => { $(`acc-g-${b.dataset.vers}`).scrollIntoView({ block: 'start', behavior: calme() ? 'instant' : 'smooth' }); $(`acc-t-${b.dataset.vers}`).focus({ preventScroll: true }); });
function marquer() {
  if (racine.dataset.accueil !== 'encart') return;
  let k = 0;
  GROUPES.forEach((g, i) => { if ($(`acc-g-${g}`).getBoundingClientRect().top < 220) k = i; });
  if (innerHeight + scrollY >= racine.scrollHeight - 4) k = 2;
  [...$('acc-sauts').children].forEach((b, i) => (i === k ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
}
addEventListener('scroll', marquer, { passive: true });

// ═════════ Démarrage ═════════
{
  const [vue, type, id] = location.hash.slice(1).split('/'), rubrique = racine.dataset.accueil === 'non', revient = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  // Les autres scripts de la page finissent de se préparer à DOMContentLoaded : un objet ne s'ouvre qu'après.
  if (!rubrique) afficher({ retour: revient });
  else if (vue === 'pilier-donnees' && type) doc.addEventListener('DOMContentLoaded', () => setTimeout(ouvrirDonnee, 0, type, id));
  else if (vue === 'pilier-appli') applicationsSeules();
}
