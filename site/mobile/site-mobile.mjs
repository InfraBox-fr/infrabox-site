// InfraCarto — « Première impression » au téléphone (passe mobile, lot 3, 16/12/2026). Va avec mobile/site-mobile.css.
// Sous 1 024 px seulement (rien ne change au bureau) :
//   S2  formulaire de contact plein écran (< 640 px ; CSS, et hauteur visible tenue par commun/mobile.js) ;
//   S4  documentation (< 640 px) : rubriques en liste, familles en feuille, fiches de guides resserrées (origine et dates
//       repliées, tout le texte reste) ; index du glossaire collant sous l'en-tête (< 1 024 px) ;
//   S6  « Voir la carte et télécharger » : aperçu en plein écran, téléchargements dans une feuille « Fichiers ».
// Lot 5 (17/12/2026) :
//   S7  parcours des données (< 640 px) : étapes 1-4 en barre de progression (CSS), placeholder court du champ commune ;
//   S9  Applications (< 640 px) : maquette sombre d'InfraPlanning repliée derrière « Voir les 3 usages clés » ;
//   S10 mentions légales (< 1 024 px) : sommaire en tête, ancres #mentions-legales/<n> (au bureau aussi, si on les ouvre).
// Le HTML est construit par l'API du DOM (aucun texte venu du réseau n'est interprété comme du HTML).
import {
  SEUIL_TELEPHONE, SEUIL_BUREAU,
  RUBRIQUES, rubriqueDeTab, adresseDeRubrique, modeBibliotheque, rubriquePourRecherche,
  placeholderCommune, numeroTitre, entreesSommaire, ancreMentions,
} from './site-mobile-calcul.mjs';

const doc = document, racineHtml = doc.documentElement;
const TEL = matchMedia(`(max-width: ${SEUIL_TELEPHONE - 0.02}px)`);
const MOBILE = matchMedia(`(max-width: ${SEUIL_BUREAU - 0.02}px)`);
const SVG = 'http://www.w3.org/2000/svg';
const fonction = (nom) => (typeof window[nom] === 'function' ? window[nom] : null);

const ICONES = {
  carte: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  fleche: 'M15 5l-7 7 7 7',
  suite: 'M9 5l7 7-7 7',
  fichier: 'M7 3h7l5 5v13H7zM14 3v5h5M12 11v6M9 14l3 3 3-3',
  legende: 'M4 6h.01M4 12h.01M4 18h.01M8 6h12M8 12h12M8 18h12',
};
function icone(nom) {
  const s = doc.createElementNS(SVG, 'svg');
  s.setAttribute('class', 'ib-ic'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  const p = doc.createElementNS(SVG, 'path'); p.setAttribute('d', ICONES[nom] || ''); s.appendChild(p);
  return s;
}
function el(balise, attrs = {}, enfants = []) {
  const e = doc.createElement(balise);
  for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const c of [].concat(enfants)) if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
  return e;
}
// Remplace une fonction globale du site par une version qui appelle l'originale puis « apres » (même motif que le site).
function envelopper(nom, apres, avant) {
  const f = fonction(nom);
  if (!f) return;
  window[nom] = function (...a) { if (avant) avant(...a); const r = f.apply(this, a); apres(r, ...a); return r; };
}
const feuilleMobile = () => window.InfraBoxMobile;

// ═════════════════════════ S4 — Documentation ═════════════════════════
const B = { liste: null, tete: null, titre: null, boutonFamilles: null };

function construireBibliotheque() {
  const tablist = doc.querySelector('#pilier-ressources [role=tablist]');
  const familles = doc.getElementById('guide-family-filters');
  if (!tablist || !familles) return;
  // Liste des rubriques (téléphone)
  B.liste = el('ul', { id: 'ib-rubriques', class: 'ib-rubriques', 'aria-label': 'Rubriques de la documentation' });
  for (const r of RUBRIQUES) {
    const b = el('button', { type: 'button', 'data-ib-rubrique': r.tab }, [
      el('span', {}, [el('b', { texte: r.libelle }), el('small', { texte: r.detail })]),
      el('span', { class: 'ib-compte' }), icone('suite')]);
    b.addEventListener('click', () => ouvrirRubrique(r.tab, true));
    B.liste.appendChild(el('li', {}, b));
  }
  // Tête d'une rubrique ouverte : « ‹ Documentation », titre, familles
  const retour = el('button', { type: 'button', class: 'ib-retour' }, [icone('fleche'), 'Documentation']);
  retour.addEventListener('click', revenirAuxRubriques);
  B.titre = el('h3', { class: 'ib-titre-rubrique', tabindex: '-1' });
  B.boutonFamilles = el('button', { type: 'button', class: 'ib-bouton-feuille ib-bouton-familles', 'data-ib-ouvre': 'guide-family-filters', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'guide-family-filters' });
  B.tete = el('div', { id: 'ib-rubrique-tete', class: 'ib-rubrique-tete' }, [retour, B.titre, B.boutonFamilles]);
  tablist.before(B.liste, B.tete);
  // Familles : bande au bureau, feuille au téléphone (bloc .ib-feuille-mobile du socle)
  familles.classList.add('ib-feuille-mobile');
  familles.setAttribute('aria-labelledby', 'ib-titre-familles');
  familles.prepend(el('div', { class: 'ib-feuille-tete' }, [el('h2', { id: 'ib-titre-familles', texte: 'Familles d’objets' }),
    el('button', { type: 'button', class: 'ib-fermer', 'data-ib-ferme': true, texte: 'Fermer' })]));
  envelopper('setGuideFamilyFilter', () => { libelleFamilles(); const f = feuilleMobile(); if (f && familles.classList.contains('ib-ouvert')) f.fermerFeuille(); });
  // Recherche tapée depuis la liste : la rubrique qui a des résultats s'ouvre d'elle-même (sans Entrée)
  const champ = doc.getElementById('guide-search-input');
  if (champ) {
    champ.setAttribute('enterkeyhint', 'search');
    champ.addEventListener('input', () => {
      if (!TEL.matches || racineHtml.dataset.ibBiblio !== 'liste') return;
      const q = champ.value.trim().toLowerCase();
      if (q.length < 2) return;
      ouvrirRubrique(rubriquePourRecherche(comptesRecherche(q)), true, true);
    });
  }
  envelopper('renderGuidesLibrary', () => { compterRubriques(); if (TEL.matches) resserrerFiches(); });
  // onglet changé ailleurs (« se trouve aussi dans : … », lien permanent) : le titre de la rubrique suit
  envelopper('setLibraryTab', (r, tab) => { const t = rubriqueDeTab(tab); if (B.titre && t) B.titre.textContent = t.libelle; });
  const g = fonction('renderGlossaire');
  if (g) window.renderGlossaire = (q) => String(g(q)).replace('<div class="sticky top-0', '<div class="ib-index-glossaire sticky top-0');
  // « Comprendre un sigle », « Trouver un guide »… (accès rapides, recherche) : au téléphone, la rubrique s'ouvre
  // directement, par son adresse (le bouton « retour » ramène à la liste des rubriques)
  const ouvrirOnglet = fonction('openLibTab');
  if (ouvrirOnglet) window.openLibTab = function (tab) { if (TEL.matches && rubriqueDeTab(tab)) location.hash = adresseDeRubrique(tab); else ouvrirOnglet.call(this, tab); };
  addEventListener('hashchange', appliquerModeBibliotheque);
  appliquerModeBibliotheque();
  libelleFamilles();
}
function comptesRecherche(q) {
  const m = (arr) => { try { return arr.filter(x => (typeof matches === 'function' ? matches(x, q) : JSON.stringify(x).toLowerCase().includes(q))).length; } catch { return 0; } };
  const val = (n) => { try { return n(); } catch { return []; } };
  return {
    guides: m(val(() => GUIDES_LIBRARY)), parcours: m(val(() => PARCOURS)), echeances: m(val(() => ECHEANCES)), diagnostic: m(val(() => DIAGNOSTIC)),
    modeles: m(val(() => MODELES)), glossaire: m(val(() => GLOSSAIRE)), calendrier: m(val(() => CALENDRIER)), memos: m(val(() => Object.values(MEMOS_ENTRETIEN))),
    innovations: m(val(() => INNOVATIONS)),
  };
}
function compterRubriques() {
  if (!B.liste) return;
  for (const b of B.liste.querySelectorAll('[data-ib-rubrique]')) {
    const c = doc.getElementById(`tab-count-${b.dataset.ibRubrique}`);
    b.querySelector('.ib-compte').textContent = c ? c.textContent : '';
  }
}
function libelleFamilles() {
  if (!B.boutonFamilles) return;
  const actif = doc.querySelector('#guide-family-filters .guide-filter-btn.active');
  const nom = actif ? actif.textContent.trim() : 'Toutes les familles';
  B.boutonFamilles.replaceChildren(el('span', { texte: actif && actif.dataset.fam !== 'all' ? `Famille : ${nom}` : 'Toutes les familles' }), el('span', { class: 'ib-chevron', 'aria-hidden': 'true', texte: '▾' }));
  B.boutonFamilles.classList.toggle('ib-filtre-actif', !!(actif && actif.dataset.fam !== 'all'));
}
function ouvrirRubrique(tab, historique, depuisRecherche) {
  if (historique) history.pushState(null, '', adresseDeRubrique(tab));
  if (fonction('setLibraryTab')) window.setLibraryTab(tab);
  poserMode('rubrique', tab);
  if (!depuisRecherche) { const s = doc.getElementById('pilier-ressources'); if (s) scrollTo({ top: 0 }); setTimeout(() => B.titre && B.titre.focus({ preventScroll: true }), 30); }
}
function revenirAuxRubriques() {
  if (modeBibliotheque(location.hash) === 'rubrique') { history.pushState(null, '', '#pilier-ressources'); }
  poserMode('liste');
  scrollTo({ top: 0 });
  const b = B.liste && B.liste.querySelector(`[data-ib-rubrique="${typeof currentLibraryTab !== 'undefined' ? currentLibraryTab : 'guides'}"]`);
  setTimeout(() => b && b.focus({ preventScroll: true }), 30);
}
function poserMode(mode, tab) {
  racineHtml.dataset.ibBiblio = mode;
  const t = rubriqueDeTab(tab || (typeof currentLibraryTab !== 'undefined' ? currentLibraryTab : 'guides'));
  if (B.titre && t) B.titre.textContent = t.libelle;
}
function appliquerModeBibliotheque() {
  const m = modeBibliotheque(location.hash);
  if (!m) { delete racineHtml.dataset.ibBiblio; return; }
  poserMode(m);
}
// Fiche de guide resserrée au téléphone : l'origine, l'hébergeur et les dates passent dans « Origine et dates » (replié).
let compteurFiches = 0;
function resserrerFiches() {
  for (const a of doc.querySelectorAll('#guides-library-grid article[id^="item-guide-"]')) {
    if (a.querySelector('.ib-fiche-repli')) continue;
    const corps = a.firstElementChild, pied = a.lastElementChild;
    if (!corps || !pied || corps === pied) continue;
    const origine = [...corps.children].find(x => x.tagName === 'DIV' && x.classList.contains('bg-slate-50'));
    const hote = [...pied.children].find(x => x.tagName === 'DIV' && x.classList.contains('text-center'));
    const ligne = [...pied.children].find(x => x.tagName === 'DIV' && x.classList.contains('justify-between'));
    const fraicheur = ligne && ligne.firstElementChild && ligne.firstElementChild.tagName === 'DIV' ? ligne.firstElementChild : null;
    const morceaux = [origine, hote, fraicheur].filter(Boolean);
    if (!morceaux.length) continue;
    const id = `ib-fiche-repli-${++compteurFiches}`;
    const boite = el('div', { id, class: 'ib-fiche-repli', hidden: true }, morceaux);
    const b = el('button', { type: 'button', class: 'ib-fiche-bouton', 'aria-expanded': 'false', 'aria-controls': id, texte: 'Origine et dates' });
    b.addEventListener('click', () => { const o = boite.hidden; boite.hidden = !o; b.setAttribute('aria-expanded', String(o)); });
    corps.append(b, boite);
  }
}

// ═════════════════════════ S6 — Aperçu des données en plein écran ═════════════════════════
const D = { boite: null, carte: null, cle: null };
function feuille(id, titre, enfants) {
  const ancien = doc.getElementById(id); if (ancien) ancien.remove();
  const f = el('div', { id, class: 'ib-feuille ib-feuille-apercu', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-titre` }, [
    el('button', { type: 'button', class: 'ib-poignee', 'data-ib-ferme': true, 'aria-label': 'Fermer', tabindex: '-1' }),
    el('div', { class: 'ib-feuille-tete' }, [el('h2', { id: `${id}-titre`, texte: titre }), el('button', { type: 'button', class: 'ib-fermer', 'data-ib-ferme': true, texte: 'Fermer' })]),
    ...enfants]);
  doc.body.appendChild(f);
  return f;
}
function preparerApercu(key) {
  const panneau = doc.getElementById(`export-panel-${key}`);
  const boite = panneau && panneau.firstElementChild;
  const carte = doc.getElementById(`preview-map-${key}`);
  if (!boite || !carte) return;
  const [haut, , legende, source] = boite.children;            // en-tête (titre + 2 boutons), carte, légende, sources
  D.boite = boite; D.carte = carte; D.cle = key;
  boite.classList.add('ib-apercu');
  if (haut) haut.classList.add('ib-apercu-haut');
  if (legende) legende.classList.add('ib-apercu-legende');
  if (source) source.classList.add('ib-apercu-sources');
  // Feuille « Fichiers » : les deux téléchargements (mêmes boutons, mêmes fonctions), le format du CSV, sources et licence
  const boutons = haut ? [...haut.querySelectorAll('button')].map(b => { const c = b.cloneNode(true); c.removeAttribute('class'); c.className = 'ib-fichier'; return c; }) : [];
  const noteCsv = legende && legende.querySelector('.ml-auto');
  const fFichiers = feuille(`ib-fichiers-${key}`, 'Fichiers', [
    el('p', { class: 'ib-feuille-texte', texte: haut ? haut.firstElementChild.textContent.replace(/\s+/g, ' ').trim() : '' }),
    el('div', { class: 'ib-fichiers' }, boutons),
    noteCsv ? el('p', { class: 'ib-feuille-texte', texte: noteCsv.textContent.trim() }) : null,
    source ? (() => { const s = source.cloneNode(true); s.className = 'ib-feuille-source'; return s; })() : null]);
  // Feuille « Légende »
  const items = legende ? [...legende.children].filter(x => x !== noteCsv).map(x => { const c = x.cloneNode(true); c.className = 'ib-legende-item'; return c; }) : [];
  feuille(`ib-legende-${key}`, 'Légende', [el('div', { class: 'ib-legende' }, items)]);
  // Barre du haut du plein écran (téléphone et tablette)
  const titre = haut ? haut.firstElementChild.textContent.replace(/\s+/g, ' ').replace(/^Aperçu avant téléchargement · /, '').replace(/\s*\([^()]*\)\s*$/, '').trim() : '';
  const retour = el('button', { type: 'button', class: 'ib-apercu-retour', 'aria-label': 'Quitter le plein écran' }, [icone('fleche'), 'Retour']);
  retour.addEventListener('click', () => pleinEcran(false));
  const bLeg = el('button', { type: 'button', class: 'ib-apercu-bouton', 'data-ib-ouvre': `ib-legende-${key}`, 'aria-haspopup': 'dialog' }, [icone('legende'), 'Légende']);
  const bFic = el('button', { type: 'button', class: 'ib-apercu-bouton ib-apercu-principal', 'data-ib-ouvre': fFichiers.id, 'aria-haspopup': 'dialog' }, [icone('fichier'), 'Fichiers']);
  boite.prepend(el('div', { class: 'ib-apercu-barre' }, [retour, el('p', { class: 'ib-apercu-titre' }, [el('b', { texte: 'Aperçu' }), el('span', { texte: titre })]), bLeg, bFic]));
  // Bas du plein écran : la source et la licence sur une ligne (le détail dans « Fichiers »)
  const ligneSource = source && source.firstElementChild ? source.firstElementChild.textContent.replace(/\s+/g, ' ').trim() : '';
  if (ligneSource) boite.append(el('button', { type: 'button', class: 'ib-apercu-source', 'data-ib-ouvre': fFichiers.id, texte: ligneSource }));
  // Revenir au plein écran depuis la page
  const rouvrir = el('button', { type: 'button', class: 'ib-apercu-rouvrir' }, [icone('carte'), 'Ouvrir la carte en plein écran']);
  rouvrir.addEventListener('click', () => pleinEcran(true));
  boite.before(rouvrir);
  pleinEcran(MOBILE.matches);
}
function pleinEcran(on) {
  if (!D.boite || !doc.contains(D.boite)) { racineHtml.classList.remove('ib-apercu-ouvert'); return; }
  on = !!on && MOBILE.matches;
  const etaitOuvert = D.boite.classList.contains('ib-plein-ecran');
  D.boite.classList.toggle('ib-plein-ecran', on);
  racineHtml.classList.toggle('ib-apercu-ouvert', on);
  const carte = (typeof PREVIEW_MAPS !== 'undefined' && PREVIEW_MAPS[D.cle]) || null;
  setTimeout(() => {
    try {
      if (!carte) return;
      carte.invalidateSize();
      // Au téléphone, la carte dans la page est un aperçu fixe (le doigt fait défiler la page) ; en plein écran, elle prend le doigt.
      for (const h of [carte.dragging, carte.touchZoom]) if (h) (on || !MOBILE.matches ? h.enable() : h.disable());
      if (on) { let b = null; carte.eachLayer(l => { if (!b && typeof l.getLayers === 'function' && typeof l.getBounds === 'function') { const x = l.getBounds(); if (x.isValid()) b = x; } }); if (b) carte.fitBounds(b, { padding: [16, 16] }); }
    } catch { /* carte retirée */ }
  }, 60);
  // en quittant le plein écran (et seulement alors), la page revient sur l'aperçu ; au bureau, rien ne bouge
  if (!on && etaitOuvert && D.boite.parentElement) D.boite.parentElement.scrollIntoView({ block: 'start' });
}
function construireDonnees() {
  envelopper('renderExportPanel', (r, key) => preparerApercu(key));
  // Défilement automatique : au téléphone, l'avancement de l'extraction vient à l'écran
  envelopper('downloadCommuneGeoJSON', () => {}, (key) => {
    if (!MOBILE.matches) return;
    setTimeout(() => { const s = doc.getElementById(`extraction-status-${key}`); if (s && !s.classList.contains('hidden')) s.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 80);
  });
  envelopper('closeDataDrawer', () => pleinEcran(false));
  addEventListener('hashchange', () => pleinEcran(false));
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && racineHtml.classList.contains('ib-apercu-ouvert') && !doc.querySelector('.ib-feuille.ib-ouvert')) pleinEcran(false); });
}

// ═════════════════════════ S2 — Formulaire de contact ═════════════════════════
function construireContact() {
  const m = doc.getElementById('contact-modal');
  if (!m) return;
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'modal-title');
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && MOBILE.matches && !m.classList.contains('hidden') && fonction('closeContactModal')) window.closeContactModal(); });
}

// ═════════════════════════ S7 — Parcours des données : placeholder court au téléphone ═════════════════════════
// (la barre de progression des étapes est faite en CSS, sans toucher au parcours ; ici, seul le texte d'exemple change)
function placeholderParcours() {
  const c = doc.getElementById('inv-commune');
  if (!c) return;
  const p = placeholderCommune(c.getAttribute('placeholder'), TEL.matches);
  if (p !== c.getAttribute('placeholder')) c.setAttribute('placeholder', p);
}

// ═════════════════════════ S9 — Applications : maquette d'InfraPlanning repliée au téléphone ═════════════════════════
function maquettePlanning() {
  const m = doc.getElementById('ib-maquette-planning');
  const usages = m && m.querySelector(':scope > .space-y-3');
  if (!usages) return;
  usages.id = usages.id || 'ib-maquette-usages';
  const libelle = (ouvert) => (ouvert ? 'Masquer les usages' : `Voir les ${usages.children.length} usages clés`);
  const b = el('button', { type: 'button', class: 'ib-maquette-bouton', 'aria-expanded': 'false', 'aria-controls': usages.id, texte: libelle(false) });
  b.addEventListener('click', () => { const o = m.classList.toggle('ib-deplie'); b.setAttribute('aria-expanded', String(o)); b.textContent = libelle(o); });
  m.appendChild(b);
}

// ═════════════════════════ S10 — Mentions légales : sommaire en tête ═════════════════════════
const titresMentions = () => [...doc.querySelectorAll('#mentions-legales h3')];
function sommaireMentions() {
  const nav = doc.getElementById('ib-sommaire-mentions');
  if (!nav) return;
  const entrees = entreesSommaire(titresMentions().map(h => h.textContent));
  if (!entrees.length) return;
  nav.replaceChildren(el('p', { class: 'ib-sommaire-titre', texte: 'Sommaire' }),
    el('ol', {}, entrees.map(e => el('li', {}, el('a', { href: `#mentions-legales/${e.n}` }, [el('span', { class: 'ib-sommaire-n', texte: `${e.n}.` }), ' ', e.libelle])))));
  nav.hidden = false;
}
// Après le routeur du site (qui remonte en haut de la vue), on descend au titre demandé.
function allerAuxMentions() {
  const n = ancreMentions(location.hash);
  if (n === null) return;
  const h = titresMentions().find(x => numeroTitre(x.textContent) === n);
  if (!h) return;
  // Sous la barre du haut (collante, à toutes les largeurs) : la même règle au téléphone et au bureau, sans CSS.
  const barre = document.querySelector('body > header.sticky, header.sticky');
  const haut = barre ? barre.getBoundingClientRect().bottom : 0;
  window.scrollTo({ top: Math.max(0, h.getBoundingClientRect().top + window.scrollY - haut - 12) });
}

// ═════════════════════════ Démarrage ═════════════════════════
racineHtml.classList.add('ib-site-mobile');           // les règles de site-mobile.css ne s'appliquent qu'avec ce script
construireBibliotheque();
construireDonnees();
construireContact();
placeholderParcours();
maquettePlanning();
sommaireMentions();
addEventListener('hashchange', () => setTimeout(allerAuxMentions, 0));
setTimeout(allerAuxMentions, 0);
TEL.addEventListener('change', () => { if (fonction('renderGuidesLibrary')) window.renderGuidesLibrary(); });
MOBILE.addEventListener('change', () => { if (!MOBILE.matches) pleinEcran(false); });
TEL.addEventListener('change', placeholderParcours);
