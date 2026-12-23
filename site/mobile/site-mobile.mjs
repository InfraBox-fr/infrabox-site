// InfraCarto — « Première impression » au téléphone (passe mobile, lot 3, 16/12/2026). Va avec mobile/site-mobile.css.
// Sous 1 024 px seulement (rien ne change au bureau) :
//   S1  accueil « commune d'abord » : champ de 16 px qui propose les communes dès la frappe (sans touche Entrée),
//       « Me localiser » sur un geste, puis quatre tuiles de la commune ; « Ce mois-ci » ; recherches fréquentes ;
//       « Tous les outils » retiré et « Accès rapides » réduit (la barre d'onglets est la navigation) ;
//   S2  formulaire de contact plein écran (< 640 px ; CSS, et hauteur visible tenue par commun/mobile.js) ;
//   S4  bibliothèque (< 640 px) : rubriques en liste, familles en feuille, fiches de guides resserrées (origine et dates
//       repliées, tout le texte reste) ; index du glossaire collant sous l'en-tête (< 1 024 px) ;
//   S6  « Voir la carte et télécharger » : aperçu en plein écran, téléchargements dans une feuille « Fichiers ».
// Lot 5 (17/12/2026) :
//   S7  parcours des données (< 640 px) : étapes 1-4 en barre de progression (CSS), placeholder court du champ commune ;
//   S9  Applications (< 640 px) : maquette sombre d'InfraPlanning repliée derrière « Voir les 3 usages clés » ;
//   S10 mentions légales (< 1 024 px) : sommaire en tête, ancres #mentions-legales/<n> (au bureau aussi, si on les ouvre).
// Le HTML est construit par l'API du DOM (aucun texte venu du réseau n'est interprété comme du HTML).
// La position (« Me localiser ») reste en mémoire le temps de la requête : ni gardée, ni envoyée à InfraCarto ; arrondie
// à 100 m, elle part une fois vers geo.api.gouv.fr (service public déjà employé par la page) pour trouver la commune.
import {
  SEUIL_TELEPHONE, SEUIL_BUREAU, normaliser, urlCommuneDepuisPosition, urlSuggestionsCommunes, communesDepuisReponse,
  lireDetail, ecrireDetail, arretesDeLaCommune, dateCourte, nombre, ceMoisCi, libelleJours,
  RUBRIQUES, rubriqueDeTab, adresseDeRubrique, modeBibliotheque, rubriquePourRecherche,
  placeholderCommune, numeroTitre, entreesSommaire, ancreMentions,
} from './site-mobile-calcul.mjs';

const doc = document, racineHtml = doc.documentElement;
const TEL = matchMedia(`(max-width: ${SEUIL_TELEPHONE - 0.02}px)`);
const MOBILE = matchMedia(`(max-width: ${SEUIL_BUREAU - 0.02}px)`);
const SVG = 'http://www.w3.org/2000/svg';
const stockage = (() => { try { localStorage.setItem('infrabox-essai', '1'); localStorage.removeItem('infrabox-essai'); return localStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } })();
const fonction = (nom) => (typeof window[nom] === 'function' ? window[nom] : null);

const ICONES = {
  carte: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  arrete: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  risque: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16v.5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  point: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  feuille: 'M5 19c0-9 6-14 14-14 0 9-5 14-14 14zM5 19l7-7',
  loupe: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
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

// ═════════════════════════ S1 — Accueil « commune d'abord » ═════════════════════════
const A = { section: null, carte: null, champ: null, liste: null, etat: null, suggestions: [], minuterie: null, requete: 0, index: undefined };

const communeConnue = () => {
  const nom = fonction('getMyCommune') ? window.getMyCommune() : '';
  return nom ? lireDetail(stockage, nom) : null;
};
function retenirCommune(c) {
  ecrireDetail(stockage, c);
  if (fonction('setMyCommune')) window.setMyCommune(c.nom);       // le nom seul, comme le formulaire du bureau
  rendreCarteCommune(true);
}
function oublierCommune() {
  ecrireDetail(stockage, null);
  if (fonction('setMyCommune')) window.setMyCommune('');
  rendreCarteCommune(false);
  setTimeout(() => A.champ && A.champ.focus(), 30);
}

async function indexArretes() {
  if (A.index !== undefined) return A.index;
  try { const r = await fetch('modules/arretes/donnees/index.json'); A.index = r.ok ? await r.json() : null; } catch { A.index = null; }
  return A.index;
}

function construireAccueil() {
  const hero = doc.getElementById('hero');
  const accroche = hero && hero.querySelector('h1 + p');
  if (!accroche) return;
  A.carte = el('div', { class: 'ib-carte-commune' });
  A.section = el('section', { id: 'ib-accueil', 'aria-label': 'Votre commune et ce mois-ci' }, [A.carte]);

  // « Ce mois-ci » : prochaine échéance datée + calendrier d'entretien du mois (données de la bibliothèque)
  const mc = ceMoisCi(typeof ECHEANCES !== 'undefined' ? ECHEANCES : [], typeof CALENDRIER !== 'undefined' ? CALENDRIER : [], new Date());
  const blocs = [];
  if (mc.echeance) {
    const e = mc.echeance;
    blocs.push(el('a', { class: 'ib-bloc', href: `#pilier-ressources/echeance/${encodeURIComponent(e.id)}` }, [
      el('span', { class: 'ib-date', 'aria-hidden': 'true' }, [e.moisCourt, el('b', { texte: String(e.jourDuMois) }), el('span', { class: 'ib-jours', texte: libelleJours(e.jours) })]),
      el('span', { class: 'ib-bloc-texte' }, [
        el('span', { class: 'ib-cache-visuel', texte: `Échéance du ${e.jourDuMois} ${e.moisCourt} ${e.annee}, ${libelleJours(e.jours)} : ` }),
        el('b', { texte: e.titre }), e.action ? el('span', { texte: e.action }) : null]),
    ]));
  }
  if (mc.mois.nb) {
    blocs.push(el('a', { class: 'ib-bloc', href: `#pilier-ressources/calendrier/${mc.mois.numero}` }, [
      el('span', { class: 'ib-date ib-date-feuille', 'aria-hidden': 'true' }, icone('feuille')),
      el('span', { class: 'ib-bloc-texte' }, [
        el('b', { texte: `Calendrier d’entretien de ${mc.mois.nom}` }),
        el('span', { texte: `${mc.mois.nb} tâche${mc.mois.nb > 1 ? 's' : ''}${mc.mois.obligations ? `, dont ${mc.mois.obligations} obligation${mc.mois.obligations > 1 ? 's' : ''}` : ''} : ${mc.mois.titres.join(' · ')}${mc.mois.nb > mc.mois.titres.length ? '…' : ''}` })]),
    ]));
  }
  if (blocs.length) A.section.append(el('h2', { class: 'ib-intertitre', texte: 'Ce mois-ci' }), ...blocs);

  // Recherches fréquentes (mêmes exemples que la recherche de l'accueil du bureau) : ouvrent la recherche, résultats affichés
  const puces = el('div', { class: 'ib-puces' });
  for (const t of ['poteau incendie', 'élagage', 'PCS', 'aire de jeux']) {
    const b = el('button', { type: 'button', class: 'ib-puce', texte: t });
    b.addEventListener('click', () => fonction('openSearchModal') && window.openSearchModal(t));
    puces.appendChild(b);
  }
  A.section.append(el('h2', { class: 'ib-intertitre', texte: 'Recherches fréquentes' }), puces);
  accroche.after(A.section);

  // Lien d'évitement « Aller à la recherche » : au téléphone, la recherche de l'accueil est dans la loupe
  const evitement = doc.querySelector('.skip-link');
  if (evitement) evitement.addEventListener('click', () => { if (MOBILE.matches && fonction('openSearchModal')) setTimeout(() => window.openSearchModal(), 60); });

  rendreCarteCommune(false);
}

function rendreCarteCommune(focaliser) {
  if (!A.carte) return;
  const c = communeConnue();
  A.carte.replaceChildren();
  marquerAccesRapides(c);
  if (!c) {
    A.champ = el('input', { id: 'ib-commune', class: 'ib-champ', type: 'text', inputmode: 'search', autocomplete: 'address-level2', enterkeyhint: 'search',
      autocapitalize: 'words', spellcheck: 'false', placeholder: 'Nom ou code postal', role: 'combobox', 'aria-autocomplete': 'list',
      'aria-controls': 'ib-commune-liste', 'aria-expanded': 'false', 'aria-describedby': 'ib-commune-aide' });
    const loc = el('button', { type: 'button', id: 'ib-localiser', class: 'ib-bouton-carre', 'aria-label': 'Me localiser', title: 'Me localiser' }, icone('point'));
    A.liste = el('ul', { id: 'ib-commune-liste', class: 'ib-suggestions', role: 'listbox', 'aria-label': 'Communes proposées', hidden: true });
    A.etat = el('p', { class: 'ib-etat', role: 'status', 'aria-live': 'polite' });
    A.carte.append(
      el('label', { class: 'ib-titre', for: 'ib-commune', texte: 'Votre commune' }),
      el('div', { class: 'ib-ligne' }, [A.champ, loc]),
      A.liste, A.etat,
      el('p', { class: 'ib-aide', id: 'ib-commune-aide', texte: 'Gardée sur cet appareil seulement. « Me localiser » : votre position, arrondie à 100 m environ, est envoyée une seule fois à geo.api.gouv.fr (service public de l’État) pour trouver le nom de la commune ; elle n’est ni gardée, ni envoyée à InfraCarto.' }));
    A.champ.addEventListener('input', () => suggerer(A.champ.value));
    A.champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (A.suggestions[0]) retenirCommune(A.suggestions[0]); else suggerer(A.champ.value, true); }
      if (e.key === 'Escape') montrerSuggestions([]);
    });
    loc.addEventListener('click', localiser);
    if (focaliser) setTimeout(() => A.champ.focus(), 30);
    return;
  }
  const titre = el('h2', { class: 'ib-titre-commune', tabindex: '-1' }, [c.nom, c.dep ? el('span', { texte: ` (${c.dep})` }) : null]);
  const changer = el('button', { type: 'button', class: 'ib-changer', texte: 'Changer' });
  changer.setAttribute('aria-label', `Changer de commune (${c.nom})`);
  changer.addEventListener('click', oublierCommune);
  const tuiles = el('div', { class: 'ib-tuiles' });
  A.carte.append(el('div', { class: 'ib-tete-commune' }, [titre, changer]), tuiles);
  rendreTuiles(tuiles, c);
  if (focaliser) setTimeout(() => titre.focus({ preventScroll: true }), 30);
}

function tuile({ href, action, ic, titre, detail, classe }) {
  const t = el(href ? 'a' : 'button', { class: `ib-tuile${classe ? ' ' + classe : ''}`, href: href || null, type: href ? null : 'button' },
    [icone(ic), el('b', { texte: titre }), el('span', { texte: detail })]);
  if (action) t.addEventListener('click', action);
  return t;
}
function catalogue(c) {
  try { return (typeof INV_CATALOGUE !== 'undefined' && c.insee && INV_CATALOGUE[c.insee]) || (typeof INV_CATALOGUE !== 'undefined' ? Object.values(INV_CATALOGUE).find(x => normaliser(x.nom) === normaliser(c.nom)) : null) || null; } catch { return null; }
}
// Ouvre le parcours « Les données de ma commune » sur la commune retenue (comptes, carte des données publiques, inventaire)
function ouvrirParcours(c, versIA) {
  if (c.insee && fonction('invSelectionnerCommune')) window.invSelectionnerCommune({ insee: c.insee, nom: c.nom, dep: c.dep });
  if (fonction('goToInventaire')) window.goToInventaire(); else location.hash = '#pilier-donnees';
  if (versIA) setTimeout(() => { const ia = doc.getElementById('inv-ia'); if (ia) ia.scrollIntoView({ block: 'start' }); }, 900);
}
function rendreTuiles(boite, c) {
  const pret = catalogue(c);
  const nomTuile = { ic: 'arrete', titre: 'Arrêtés de voirie', detail: 'Recherche des arrêtés relevés…', href: 'modules/arretes/' };
  const tArretes = tuile(nomTuile);
  boite.append(
    tuile({ ic: 'carte', titre: 'Carte des équipements', detail: pret ? `${nombre(pret.total)} objets relevés · données publiques` : 'Éclairage, arbres, bancs, poteaux incendie…', action: () => ouvrirParcours(c, false) }),
    tArretes,
    tuile({ ic: 'risque', titre: 'Risques', detail: 'PPR, CatNat, argiles, cavités', action: () => fonction('goToData') && window.goToData('plans_risques') }),
    tuile({ ic: 'camera', titre: 'Inventaire par IA', detail: pret ? `Prêt · relevé ${/^[aeiouyéèêàâîôûh]/i.test(pret.releve) ? 'd’' : 'de '}${pret.releve}` : fonction('invTexteOuvert') && window.invTexteOuvert() ? 'Bêta-test : Pertuis seulement' : 'Pas encore prêt · le demander', action: () => ouvrirParcours(c, true) }),
  );
  indexArretes().then(index => {
    const a = arretesDeLaCommune(index, c);
    const d = tArretes.querySelector('span');
    if (a) {
      tArretes.setAttribute('href', `modules/arretes/#insee=${encodeURIComponent(a.insee)}`);
      d.textContent = `${nombre(a.arretes)} arrêtés relevés${a.releve ? ` · relevé du ${dateCourte(a.releve)}` : ''}`;
    } else d.textContent = index ? 'Pas encore relevés ici · voir les communes relevées' : 'Les communes relevées';
  });
}

function montrerSuggestions(liste, repli) {
  A.suggestions = liste;
  if (!A.liste) return;
  A.liste.replaceChildren();
  liste.forEach((c, k) => {
    const b = el('button', { type: 'button', role: 'option', id: `ib-commune-${k}`, 'aria-selected': String(k === 0) },
      [el('b', { texte: c.nom }), el('span', { texte: [c.dep ? `(${c.dep})` : '', c.cp].filter(Boolean).join(' · ') })]);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => retenirCommune(c));
    A.liste.appendChild(el('li', {}, b));
  });
  if (repli) {                                       // service injoignable : le nom tapé est gardé tel quel (comme au bureau)
    const b = el('button', { type: 'button', class: 'ib-repli-nom' }, [el('b', { texte: `Garder « ${repli} »` }), el('span', { texte: 'sans la liste des communes' })]);
    b.addEventListener('click', () => retenirCommune({ nom: repli, insee: null, dep: null }));
    A.liste.appendChild(el('li', {}, b));
  }
  const ouvert = !!(liste.length || repli);
  A.liste.hidden = !ouvert;
  if (A.champ) { A.champ.setAttribute('aria-expanded', String(ouvert)); if (liste.length) A.champ.setAttribute('aria-activedescendant', 'ib-commune-0'); else A.champ.removeAttribute('aria-activedescendant'); }
}
// La liste se met à jour à la frappe (sans Entrée) ; Entrée ou le toucher d'une commune la retient.
function suggerer(texte, tout) {
  clearTimeout(A.minuterie);
  const url = urlSuggestionsCommunes(texte);
  if (!url) { montrerSuggestions([]); A.etat.textContent = ''; return; }
  const n = ++A.requete;
  A.minuterie = setTimeout(async () => {
    try {
      const r = await fetch(url);
      const liste = communesDepuisReponse(r.ok ? await r.json() : []);
      if (n !== A.requete) return;
      montrerSuggestions(liste, liste.length ? null : texte.trim());
      A.etat.textContent = liste.length ? `${liste.length} commune${liste.length > 1 ? 's' : ''} proposée${liste.length > 1 ? 's' : ''}` : 'Aucune commune de ce nom dans la liste.';
    } catch {
      if (n !== A.requete) return;
      montrerSuggestions([], texte.trim());
      A.etat.textContent = 'Liste des communes injoignable.';
    }
  }, tout ? 0 : 220);
}
function localiser() {
  if (!A.etat) return;
  if (!('geolocation' in navigator)) { A.etat.textContent = 'Ce navigateur ne donne pas la position : tapez le nom de la commune.'; return; }
  A.etat.textContent = 'Recherche de votre position…';
  navigator.geolocation.getCurrentPosition(async (p) => {
    const url = urlCommuneDepuisPosition(p.coords.latitude, p.coords.longitude);     // arrondie ; la position n'est pas gardée
    try {
      const r = await fetch(url);
      const [c] = communesDepuisReponse(r.ok ? await r.json() : []);
      if (c) retenirCommune(c);
      else { A.etat.textContent = 'Aucune commune française trouvée à cette position : tapez son nom.'; A.champ && A.champ.focus(); }
    } catch { A.etat.textContent = 'Commune introuvable sans réseau : tapez son nom.'; }
  }, (err) => {
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    A.etat.textContent = err && err.code === 1
      ? (iphone
        ? 'Position refusée. Pour l’autoriser : Réglages › Confidentialité et sécurité › Service de localisation › Sites web Safari › « Lorsque l’app est active ». Sinon, tapez le nom de la commune.'
        : 'Position refusée : autorisez la localisation pour ce site dans les réglages du navigateur, ou tapez le nom de la commune.')
      : 'Position indisponible : tapez le nom de la commune.';
    if (A.champ) A.champ.focus();
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
}

// « Accès rapides » réduit au téléphone : ce que les tuiles et « Ce mois-ci » montrent déjà n'est pas répété.
const DOUBLONS_TOUJOURS = ['Que faire ce mois-ci ?'];
const DOUBLONS_AVEC_COMMUNE = ['La carte des équipements de ma commune', 'Les risques de ma commune', "L'inventaire de ma commune"];
function marquerAccesRapides(c) {
  const qa = doc.getElementById('quick-access');
  if (!qa || typeof QUICK_ACCESS === 'undefined') return;
  [...qa.children].forEach((b, i) => {
    const q = QUICK_ACCESS[i]; if (!q) return;
    const double = DOUBLONS_TOUJOURS.includes(q.label) || (c && DOUBLONS_AVEC_COMMUNE.includes(q.label));
    if (double) b.setAttribute('data-ib-double', ''); else b.removeAttribute('data-ib-double');
  });
}

// ═════════════════════════ S4 — Bibliothèque ═════════════════════════
const B = { liste: null, tete: null, titre: null, boutonFamilles: null };

function construireBibliotheque() {
  const tablist = doc.querySelector('#pilier-ressources [role=tablist]');
  const familles = doc.getElementById('guide-family-filters');
  if (!tablist || !familles) return;
  // Liste des rubriques (téléphone)
  B.liste = el('ul', { id: 'ib-rubriques', class: 'ib-rubriques', 'aria-label': 'Rubriques de la bibliothèque' });
  for (const r of RUBRIQUES) {
    const b = el('button', { type: 'button', 'data-ib-rubrique': r.tab }, [
      el('span', {}, [el('b', { texte: r.libelle }), el('small', { texte: r.detail })]),
      el('span', { class: 'ib-compte' }), icone('suite')]);
    b.addEventListener('click', () => ouvrirRubrique(r.tab, true));
    B.liste.appendChild(el('li', {}, b));
  }
  // Tête d'une rubrique ouverte : « ‹ Bibliothèque », titre, familles
  const retour = el('button', { type: 'button', class: 'ib-retour' }, [icone('fleche'), 'Bibliothèque']);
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
construireAccueil();
construireBibliotheque();
construireDonnees();
construireContact();
placeholderParcours();
maquettePlanning();
sommaireMentions();
addEventListener('hashchange', () => setTimeout(allerAuxMentions, 0));
setTimeout(allerAuxMentions, 0);
// La commune peut changer ailleurs (formulaire du bureau, parcours des données) : la carte de l'accueil suit.
// (pendant la frappe dans le champ de l'accueil, rien n'est redessiné : le champ garde le focus et le texte tapé)
envelopper('renderMyCommune', () => { if (!A.carte) return; const tape = A.champ && doc.contains(A.champ) && doc.activeElement === A.champ; if (!tape || communeConnue()) rendreCarteCommune(false); });
envelopper('renderQuickAccess', () => marquerAccesRapides(communeConnue()));
TEL.addEventListener('change', () => { if (fonction('renderGuidesLibrary')) window.renderGuidesLibrary(); });
MOBILE.addEventListener('change', () => { if (!MOBILE.matches) pleinEcran(false); });
TEL.addEventListener('change', placeholderParcours);
