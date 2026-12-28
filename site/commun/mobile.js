/* InfraCarto — socle mobile commun au site et aux modules (passe mobile, lot 1, 16/12/2026).
   Sans dépendance, sans appel réseau, sans HTML injecté (tout est construit par l'API du DOM).
   Va avec commun/mobile.css. À charger en fin de page : <script src="…/commun/mobile.js" defer></script>.

   Ce qu'il fait, d'après des attributs posés dans la page :
   - <nav data-ib-navigation data-racine="../../" data-actif="plus" data-item="aot"> : barre d'onglets du bas (sous 1 024 px) et feuille
     « Plus » ; racine = chemin vers la racine du site (vide sur le site) ; item = l'outil ouvert (il allume
     « Applications » et son entrée de « Plus ») ; sur le site, l'onglet se déduit de l'adresse #… ;
   - [data-ib-ouvre="id"] : ouvre en feuille l'élément #id (.ib-feuille ou .ib-feuille-mobile) ; [data-ib-ferme] ferme ;
   - header.ib-entete-compacte : ajoute le bouton « Présentation » qui déplie les .ib-entete-plus (téléphone) ;
   - <body data-ib-repli="sélecteur, …"> ou .ib-repli : bandeau réduit à une ligne + « Détails » au téléphone, y compris
     pour les bandeaux ajoutés plus tard par la page (observés) ;
   - masque la barre d'onglets quand le clavier est ouvert (champ de saisie touché) ;
   - tient à jour --ib-hauteur-visible et --ib-haut-visible (zone visible, clavier ouvert compris ; lot 3) ;
   - InfraBoxMobile.pastille(onglet, texte, libelle) : pastille sur un onglet de la barre (lot 2 : arrêtés « à vérifier »,
     sur Applications), texte court affiché, libellé complet pour les lecteurs d'écran ; texte vide = pastille retirée.
   Lot 4 (16/12/2026), parcours des modules de bureau (rédaction, InfraTrafic, débroussaillement), tout sous 640 px :
   - InfraBoxMobile.parcours({ etapes, mention, aller }) : progression collante « Étape n sur N · titre » + feuille
     « Étapes », barre d'action collée au-dessus de la barre d'onglets (rôles retour, principal, pastille, autres) ;
   - InfraBoxMobile.fiches(table) : chaque cellule reçoit le titre de sa colonne (tableau lu en fiches au téléphone) ;
   - InfraBoxMobile.envoyerLien(bouton, titre) : partage du système, sinon copie du lien, sinon lien à copier à la main ;
     rien n'est envoyé par InfraCarto. */
(() => {
  'use strict';
  if (window.InfraBoxMobile) return;
  const doc = document;

  // ── La charte (commun/charte.js) : icônes, menu, outils. Une page qui ne la charge pas encore la reçoit d'ici, un peu plus tard ──
  const CHARTE = doc.currentScript && new URL('charte.js', doc.currentScript.src).href;
  let enAttente = null;
  function avecCharte(f) {
    if (window.InfraCarto) { f(window.InfraCarto); return; }
    if (enAttente) { enAttente.push(f); return; }
    enAttente = [f];
    const x = doc.createElement('script'); x.src = CHARTE;
    x.addEventListener('load', () => { for (const g of enAttente) g(window.InfraCarto); });
    doc.head.appendChild(x);
  }
  /** Une icône de la charte, dans une boîte de 24 px (classe ib-ic). */
  function icone(nom) {
    if (window.InfraCarto) return window.InfraCarto.icone(nom, 'ib-ic');
    const s = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'ib-ic'); s.setAttribute('aria-hidden', 'true');
    avecCharte((c) => s.replaceWith(c.icone(nom, 'ib-ic')));
    return s;
  }
  function el(balise, attrs = {}, enfants = []) {
    const e = doc.createElement(balise);
    for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
    for (const c of [].concat(enfants)) if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    return e;
  }

  // ── Barre du bas et feuille « Plus » : les noms et les adresses viennent de la charte (MENU, OUTILS, ACTIONS) ──
  // vues : rubriques du site (#…) qui allument l'entrée. Ouvert dans un outil, l'onglet est « Applications ».
  const ongletsDe = ({ MENU }) => [
    { id: 'accueil', nom: 'Accueil', icone: 'maison', href: '' },
    ...['donnees', 'documentation', 'applications'].map((id) => ({ ...MENU.find((m) => m.id === id), icone: id })),
  ].map((x) => ({ ...x, vues: x.id === 'donnees' ? ['pilier-donnees', 'mon-acces'] : [x.href.slice(1)] }));
  const plusDe = ({ OUTILS, ACTIONS }) => [
    { groupe: 'Applications' }, ...OUTILS,
    { groupe: 'InfraCarto' },
    { id: 'rechercher', nom: 'Rechercher', detail: 'Dans tout le site : guides, glossaire, outils', icone: 'loupe', action: 'rechercher' },
    { id: 'acces', nom: 'Mon accès gratuit', detail: 'Ce qui vous est ouvert, et vos fichiers', icone: 'cle', href: '#mon-acces' },
    { id: 'ia', nom: 'Agents IA', icone: 'robot', href: '#pilier-ia' },
    { id: 'contact', nom: ACTIONS.contacter.nom, detail: 'Nous l’étudierons pour l’intégrer', icone: 'message', action: 'contacter' },
    { id: 'qui', nom: 'Qui sommes-nous', icone: 'info', href: '#qui-sommes-nous' },
    { id: 'mentions', nom: 'Mentions légales & confidentialité', icone: 'feuille', href: '#mentions-legales' },
  ];

  // ── Feuilles ──
  let voile = null, feuilleOuverte = null, ouvreur = null;
  const FOCUSABLES = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
  function leVoile() {
    if (!voile) { voile = el('div', { class: 'ib-voile', 'aria-hidden': 'true' }); voile.addEventListener('click', fermerFeuille); doc.body.appendChild(voile); }
    return voile;
  }
  function ouvrirFeuille(f, depuis) {
    if (typeof f === 'string') f = doc.getElementById(f);
    if (!f) return;
    // Une .ib-feuille-mobile n'est une feuille qu'au téléphone ; au-delà, c'est un bloc ordinaire de la page.
    if (f.classList.contains('ib-feuille-mobile') && !matchMedia('(max-width: 639.98px)').matches) return;
    if (feuilleOuverte && feuilleOuverte !== f) fermerFeuille();
    for (const slot of f.querySelectorAll('[data-ib-clone]')) {       // copie visuelle d'un élément de la page (ex. légende de la carte)
      const src = doc.querySelector(slot.getAttribute('data-ib-clone'));
      slot.replaceChildren(...(src ? [...src.cloneNode(true).childNodes] : []));
    }
    ouvreur = depuis || doc.activeElement;
    f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true');
    f.classList.add('ib-ouvert'); leVoile().classList.add('ib-ouvert');
    feuilleOuverte = f;
    for (const b of doc.querySelectorAll(`[data-ib-ouvre="${f.id}"]`)) b.setAttribute('aria-expanded', 'true');
    const premier = f.querySelector('.ib-fermer') || f.querySelector(FOCUSABLES);
    setTimeout(() => premier && premier.focus({ preventScroll: true }), 30);
  }
  function fermerFeuille() {
    const f = feuilleOuverte;
    if (!f) return;
    f.classList.remove('ib-ouvert'); if (voile) voile.classList.remove('ib-ouvert');
    if (!f.classList.contains('ib-feuille')) { f.removeAttribute('role'); f.removeAttribute('aria-modal'); }
    for (const b of doc.querySelectorAll(`[data-ib-ouvre="${f.id}"]`)) b.setAttribute('aria-expanded', 'false');
    feuilleOuverte = null;
    if (ouvreur && doc.contains(ouvreur)) ouvreur.focus({ preventScroll: true });
    ouvreur = null;
  }
  doc.addEventListener('keydown', (e) => {
    if (!feuilleOuverte) return;
    if (e.key === 'Escape') { e.preventDefault(); fermerFeuille(); return; }
    if (e.key === 'Tab') {                                               // le focus reste dans la feuille
      const fs = [...feuilleOuverte.querySelectorAll(FOCUSABLES)].filter(x => x.offsetParent !== null);
      if (!fs.length) return;
      const [a, z] = [fs[0], fs[fs.length - 1]];
      if (e.shiftKey && doc.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && doc.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  doc.addEventListener('click', (e) => {
    const o = e.target.closest('[data-ib-ouvre]');
    if (o) { e.preventDefault(); ouvrirFeuille(o.getAttribute('data-ib-ouvre'), o); return; }
    if (e.target.closest('[data-ib-ferme]')) { e.preventDefault(); fermerFeuille(); }
  });
  function teteDeFeuille(titre, idTitre) {
    return el('div', { class: 'ib-feuille-tete' }, [
      el('h2', { id: idTitre, texte: titre }),
      el('button', { type: 'button', class: 'ib-fermer', 'data-ib-ferme': true, texte: 'Fermer' }),
    ]);
  }

  // ── Barre d'onglets et feuille « Plus » ──
  let NAV = null;
  const vueDuSite = () => decodeURIComponent(location.hash.slice(1)).split('/')[0];
  function construireNavigation(nav, charte) {
    const surLeSite = !nav.getAttribute('data-racine'), ONGLETS = ongletsDe(charte), PLUS = plusDe(charte);
    nav.classList.add('ib-onglets');
    if (!nav.hasAttribute('aria-label')) nav.setAttribute('aria-label', 'Navigation principale');
    for (const o of ONGLETS) nav.appendChild(el('a', { href: charte.adresse(o.href), 'data-ib-onglet': o.id }, [icone(o.icone), el('span', { texte: o.nom })]));
    const bPlus = el('button', { type: 'button', 'data-ib-ouvre': 'ib-feuille-plus', 'data-ib-onglet': 'plus', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ib-feuille-plus' },
      [icone('plus'), el('span', { texte: 'Plus' })]);
    nav.appendChild(bPlus);

    const liste = el('ul', { class: 'ib-liste-menu' });
    for (const r of PLUS) {
      if (r.groupe) { liste.appendChild(el('li', { class: 'ib-groupe', role: 'presentation', texte: r.groupe })); continue; }
      const corps = el('span', {}, [r.nom, r.maquette ? el('span', { class: 'ib-mention', texte: 'maquette' }) : null, r.detail ? el('small', { texte: r.detail }) : null]);
      const a = r.action && charte.ACTIONS[r.action], item = el('a', { href: charte.adresse(a ? a.hash : r.href), 'data-ib-item': r.id }, [r.icone ? icone(r.icone) : charte.tuile(r.id), corps]);
      item.addEventListener('click', (e) => { fermerFeuille(); if (a && a.faire()) e.preventDefault(); });
      liste.appendChild(el('li', {}, item));
    }
    const feuille = el('div', { id: 'ib-feuille-plus', class: 'ib-feuille', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ib-titre-plus' }, [
      el('button', { type: 'button', class: 'ib-poignee', 'data-ib-ferme': true, 'aria-label': 'Fermer', tabindex: '-1' }),
      teteDeFeuille('Plus', 'ib-titre-plus'), liste,
    ]);
    doc.body.appendChild(feuille);
    doc.body.classList.add('ib-avec-onglets');
    // data-item : l'outil ouvert (data-actif="arretes" : la page des arrêtés, qui n'a pas de data-item)
    const item = nav.getAttribute('data-item') || (nav.getAttribute('data-actif') === 'arretes' ? 'arretes' : null);
    NAV = { nav, feuille, item, outil: charte.OUTILS.some((o) => o.id === item), actif: nav.getAttribute('data-actif'), ONGLETS, PLUS };
    marquerActif();
    if (surLeSite) { const agir = () => actionDepuisAdresse(charte.ACTIONS); addEventListener('hashchange', marquerActif); addEventListener('hashchange', agir); agir(); }
  }
  function marquerActif() {
    if (!NAV) return;
    const v = vueDuSite();
    let actif = NAV.outil ? 'applications' : NAV.actif, item = NAV.item;
    if (!actif) {
      actif = NAV.ONGLETS.find((o) => o.vues.includes(v))?.id || 'accueil';
      const autre = v && NAV.PLUS.find((r) => r.href === `#${v}` && r.id !== 'acces');
      if (autre) { actif = 'plus'; item = autre.id; }
    }
    for (const a of NAV.nav.querySelectorAll('[data-ib-onglet]')) {
      const on = a.getAttribute('data-ib-onglet') === actif;
      if (a.tagName !== 'A') a.classList.toggle('ib-actif', on);
      else if (on) a.setAttribute('aria-current', NAV.outil ? 'true' : 'page'); else a.removeAttribute('aria-current');
    }
    for (const a of NAV.feuille.querySelectorAll('[data-ib-item]')) {
      const on = a.getAttribute('data-ib-item') === item;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }
  // Sur le site : #rechercher et #nous-contacter (liens venus d'ailleurs) ouvrent la recherche ou le formulaire (commun/retours.js, chargé avant).
  function actionDepuisAdresse(ACTIONS) {
    const h = location.hash;
    for (const a of Object.values(ACTIONS)) if (h === a.hash && a.faire()) { history.replaceState(null, '', location.pathname + location.search); return; }
  }

  // ── Clavier ouvert : la barre d'onglets se retire ──
  const SAISIE = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=color]), textarea, select, [contenteditable=""], [contenteditable="true"]';
  // Fonction pure (essayée par outils/essais-modules-mobile.mjs) : clavier ouvert si un champ de saisie a le focus et
  // que la zone visible a perdu plus de 20 % de la hauteur de référence ; hauteurs illisibles : le focus seul décide.
  function clavierOuvert(saisie, visible, reference) {
    if (!saisie) return false;
    if (!(visible > 0) || !(reference > 0)) return true;
    return visible < reference * 0.8;
  }
  let horsFocus = null;
  doc.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches(SAISIE)) { clearTimeout(horsFocus); doc.body.classList.add('ib-clavier'); } });
  doc.addEventListener('focusout', () => { clearTimeout(horsFocus); horsFocus = setTimeout(() => { const a = doc.activeElement; if (!(a && a.matches && a.matches(SAISIE))) doc.body.classList.remove('ib-clavier'); }, 120); });
  if (window.visualViewport) {
    // Repli : certains navigateurs gardent le focus clavier fermé ; la hauteur visible tranche.
    // Correctif du 17/12 (essai sur iPhone) : la hauteur visible est comparée à une hauteur de référence (la plus grande
    // vue à cette largeur, clavier fermé), plus à window.innerHeight, qui peut suivre le clavier selon les versions
    // d'iOS ; le zoom au doigt est neutralisé (hauteur × échelle).
    const vv = window.visualViewport;
    let largeurRef = window.innerWidth, reference = Math.max(vv.height * (vv.scale || 1), doc.documentElement.clientHeight);
    vv.addEventListener('resize', () => {
      const a = doc.activeElement, saisie = !!(a && a.matches && a.matches(SAISIE));
      const visible = vv.height * (vv.scale || 1), mise = doc.documentElement.clientHeight;
      if (window.innerWidth !== largeurRef) { largeurRef = window.innerWidth; reference = 0; }
      if (!saisie) reference = Math.max(reference, visible);
      reference = Math.max(reference, mise);
      if (saisie) doc.body.classList.toggle('ib-clavier', clavierOuvert(saisie, visible, reference));
    });
    // Lot 3 : hauteur et haut de la zone visible (clavier ouvert compris), pour les écrans pleins qui gardent leur bouton
    // au-dessus du clavier (« Une idée, un bug ? ») : var(--ib-hauteur-visible), var(--ib-haut-visible).
    // Lot 4 (17/12) : la barre d'action des parcours s'y pose aussi, clavier ouvert (commun/mobile.css) ; mise à jour
    // groupée à l'image suivante, au défilement de la page comme de la zone visible.
    let image = 0;
    const zoneVisible = () => {
      image = 0;
      const st = doc.documentElement.style;
      st.setProperty('--ib-hauteur-visible', `${Math.round(vv.height)}px`);
      st.setProperty('--ib-haut-visible', `${Math.max(0, Math.round(vv.offsetTop))}px`);
    };
    const plusTard = () => { if (!image) image = requestAnimationFrame(zoneVisible); };
    vv.addEventListener('resize', plusTard); vv.addEventListener('scroll', plusTard);
    window.addEventListener('scroll', plusTard, { passive: true });
    zoneVisible();
  }

  // ── En-tête compact des modules ──
  function compacterEntete(h) {
    if (h.querySelector('.ib-entete-bouton')) return;
    const plus = h.querySelectorAll('.ib-entete-plus');
    if (!plus.length) return;
    const id = plus[0].id || (plus[0].id = 'ib-entete-plus');
    const b = el('button', { type: 'button', class: 'ib-entete-bouton', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': 'Présentation de l’outil', title: 'Présentation de l’outil' }, icone('info'));
    b.addEventListener('click', () => { const o = h.classList.toggle('ib-entete-ouverte'); b.setAttribute('aria-expanded', String(o)); });
    h.appendChild(b);
  }

  // ── Bandeaux réduits à une ligne + « Détails » ──
  let selRepli = '';
  function replier(p) {
    if (!p.classList || p.querySelector(':scope > .ib-repli-bouton')) return;
    p.classList.add('ib-repli');
    const b = el('button', { type: 'button', class: 'ib-repli-bouton', 'aria-expanded': 'false', texte: 'Détails' });
    b.addEventListener('click', () => {
      const o = p.classList.toggle('ib-deplie');
      b.setAttribute('aria-expanded', String(o)); b.textContent = o ? 'Réduire' : 'Détails';
    });
    p.appendChild(b);
  }
  function replierTout(racine) {
    const sel = ['.ib-repli', selRepli].filter(Boolean).join(', ');
    if (racine.matches && racine.matches(sel)) replier(racine);
    if (racine.querySelectorAll) for (const p of racine.querySelectorAll(sel)) replier(p);
  }

  function demarrer() {
    selRepli = doc.body.getAttribute('data-ib-repli') || '';
    for (const nav of doc.querySelectorAll('nav[data-ib-navigation]')) avecCharte((charte) => construireNavigation(nav, charte));
    for (const h of doc.querySelectorAll('header.ib-entete-compacte')) compacterEntete(h);
    replierTout(doc.body);
    // Bandeaux ajoutés plus tard par la page (ex. « Mode démonstration » d'InfraTrafic)
    if (selRepli) new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.classList.contains('ib-repli-bouton')) replierTout(n); })
      .observe(doc.body, { childList: true, subtree: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', demarrer); else demarrer();

  // ── Pastille sur un onglet (ex. : nombre d'arrêtés à vérifier) ──
  // « arretes », l'ancien nom : ces arrêtés se rangent sous « Applications » depuis la charte.
  const pastille = (onglet, texte, libelle) => avecCharte(() => {
    const a = NAV && NAV.nav.querySelector(`[data-ib-onglet="${onglet === 'arretes' ? 'applications' : onglet}"]`);
    if (!a) return;
    for (const x of a.querySelectorAll('.ib-pastille, .ib-pastille-libelle')) x.remove();
    if (!texte) return;
    a.appendChild(el('span', { class: 'ib-pastille', 'aria-hidden': 'true', texte: String(texte) }));
    a.appendChild(el('span', { class: 'ib-cache-visuel ib-pastille-libelle', texte: `, ${libelle || texte}` }));
  });

  // ── Lot 4 : parcours par étapes (téléphone) ──
  // Progression collante sous l'en-tête et barre d'action collée en bas. Rien ne s'affiche au-delà de 640 px (CSS).
  // etapes : libellés ; mention : texte toujours visible dans la progression (ex. « Maquette — aucune valeur juridique ») ;
  // aller(n) : appelée par la feuille « Étapes ». Rend { maj(n, etats), action(boutons), barre, progression }.
  function parcours({ etapes = [], mention = '', aller = null, titre = 'Étapes' } = {}) {
    if (!etapes.length) return barreSeule();
    const ent = doc.querySelector('body > header') || doc.querySelector('header');
    const num = el('span', { class: 'ib-progression-num' });
    const nomEtape = el('b', { class: 'ib-progression-titre' });
    const bEtapes = el('button', { type: 'button', class: 'ib-progression-etapes', 'data-ib-ouvre': 'ib-feuille-etapes', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', texte: titre });
    const segments = el('span', { class: 'ib-progression-barre', 'aria-hidden': 'true' }, etapes.map(() => el('span')));
    const prog = el('div', { class: 'ib-progression', role: 'group', 'aria-label': 'Progression' }, [
      el('div', { class: 'ib-progression-ligne' }, [el('span', { class: 'ib-progression-texte', 'aria-live': 'polite' }, [num, ' · ', nomEtape]), bEtapes]),
      mention ? el('p', { class: 'ib-progression-mention', texte: mention }) : null, segments,
    ]);
    if (ent && ent.parentNode) ent.after(prog); else doc.body.prepend(prog);
    const liste = el('ul', { class: 'ib-liste-menu ib-liste-etapes' });
    const items = etapes.map((t, i) => {
      const b = el('button', { type: 'button', 'data-ib-etape': String(i + 1) }, [el('span', { class: 'ib-etape-num', texte: String(i + 1) }), el('span', {}, [t, el('small', {})])]);
      b.addEventListener('click', () => { fermerFeuille(); if (aller) aller(i + 1); });
      liste.appendChild(el('li', {}, b));
      return b;
    });
    doc.body.appendChild(el('div', { id: 'ib-feuille-etapes', class: 'ib-feuille', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ib-titre-etapes' }, [
      el('button', { type: 'button', class: 'ib-poignee', 'data-ib-ferme': true, 'aria-label': 'Fermer', tabindex: '-1' }), teteDeFeuille(titre, 'ib-titre-etapes'), liste]));
    const barre = el('div', { class: 'ib-barre-parcours', role: 'group', 'aria-label': 'Actions de l’étape' });
    doc.body.appendChild(barre);
    doc.body.classList.add('ib-parcours', 'ib-avec-barre');
    const { action } = barreAction(barre);
    // n : étape ouverte ; etats[i] : 'fait' | 'bloque' | 'ferme' (non atteinte) | '' ; detail[i] : petite ligne sous le libellé
    function maj(n, etats = [], detail = []) {
      num.textContent = `Étape ${n} sur ${etapes.length}`;
      nomEtape.textContent = etapes[n - 1] || '';
      [...segments.children].forEach((s, i) => { s.className = i + 1 === n ? 'ib-encours' : etats[i] === 'fait' || i + 1 < n ? 'ib-fait' : ''; });
      items.forEach((b, i) => {
        const e = etats[i] || '';
        b.disabled = e === 'ferme';
        b.className = e === 'bloque' ? 'ib-bloque' : (e === 'fait' || i + 1 < n) ? 'ib-fait' : '';
        if (i + 1 === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        b.querySelector('small').textContent = detail[i] || (i + 1 === n ? 'Étape ouverte' : e === 'ferme' ? 'Pas encore atteinte' : '');
      });
    }
    return { maj, action, barre, progression: prog };
  }

  // Barre d'action seule (module sans étapes numérotées, ex. débroussaillement)
  function barreSeule() {
    const barre = el('div', { class: 'ib-barre-parcours', role: 'group', 'aria-label': 'Actions' });
    doc.body.appendChild(barre);
    doc.body.classList.add('ib-avec-barre');
    const { action } = barreAction(barre);
    return { maj() {}, action, barre, progression: null };
  }
  function barreAction(barre) {
    // boutons : [{ role, libelle, faire, desactive, classe, titre }] dans l'ordre d'affichage ; null = barre vide (masquée)
    let cle = '';
    function action(boutons) {
      const l = (boutons || []).filter(Boolean);
      barre.hidden = !l.length;
      doc.body.classList.toggle('ib-avec-barre', l.length > 0);
      const nouvelle = l.map(b => `${b.role}|${b.libelle}|${b.classe || ''}`).join('¦');
      if (nouvelle !== cle) {                     // on ne reconstruit que si la forme change (le focus reste sinon)
        cle = nouvelle;
        barre.replaceChildren(...l.map(b => {
          const x = el('button', { type: 'button', 'data-ib-role': b.role, class: `ib-bouton ${b.classe || (b.role === 'principal' ? 'ib-principal' : 'ib-secondaire')}` }, b.libelle);
          x.addEventListener('click', () => { const f = x.__faire; if (f && x.getClientRects().length) f(x); });   // barre masquée (bureau) : sans effet
          return x;
        }));
      }
      l.forEach((b, i) => { const x = barre.children[i]; x.__faire = b.faire; x.disabled = !!b.desactive; if (b.titre) x.setAttribute('aria-label', b.titre); else x.removeAttribute('aria-label'); });
    }
    return { action };
  }

  // Tableau lu en fiches au téléphone : chaque cellule porte le titre de sa colonne (data-ib-col), affiché devant elle.
  function fiches(table) {
    if (!table || !table.tHead) return;
    const titres = [...(table.tHead.rows[0]?.cells || [])].map(c => c.textContent.replace(/\s+/g, ' ').trim());
    table.classList.add('ib-fiches');
    for (const tb of table.tBodies) for (const tr of tb.rows) [...tr.cells].forEach((c, i) => { if (titres[i] && !c.hasAttribute('data-ib-col')) c.setAttribute('data-ib-col', titres[i]); });
  }

  // « Plus confortable sur ordinateur — m'envoyer le lien » : partage du système (Mail, Messages…), sinon copie.
  async function envoyerLien(bouton, titre) {
    const url = location.href;
    const dire = (t) => { if (!bouton) return; const s = bouton.parentElement && bouton.parentElement.querySelector('.ib-lien-etat'); if (s) s.textContent = t; };
    if (navigator.share) { try { await navigator.share({ title: titre || doc.title, url }); dire(''); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); dire('Lien copié : collez-le dans un message à vous-même.'); return; } catch (e) { /* repli ci-dessous */ }
    const champ = el('input', { type: 'text', readonly: true, value: url, class: 'ib-champ', 'aria-label': 'Lien de la page' });
    dire('Copiez ce lien :');
    if (bouton && bouton.parentElement && !bouton.parentElement.querySelector('input')) bouton.parentElement.appendChild(champ);
    champ.focus(); champ.select();
  }
  function blocEnvoyerLien(titre, texte = 'Plus confortable sur ordinateur.') {
    const b = el('button', { type: 'button', class: 'ib-envoyer-bouton', texte: 'M’envoyer le lien' });
    b.addEventListener('click', () => envoyerLien(b, titre));
    return el('p', { class: 'ib-envoyer-lien' }, [el('span', { texte }), ' ', b, el('span', { class: 'ib-lien-etat', role: 'status' })]);
  }

  // Feuille du bas construite d'un coup (poignée, titre, Fermer), ajoutée à la page ; s'ouvre par ouvrirFeuille(id).
  function feuille(id, titre, enfants, classe = '') {
    const f = el('div', { id, class: ('ib-feuille ' + classe).trim(), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id + '-titre' }, [
      el('button', { type: 'button', class: 'ib-poignee', 'data-ib-ferme': true, 'aria-label': 'Fermer', tabindex: '-1' }),
      el('div', { class: 'ib-feuille-tete' }, [el('h2', { id: id + '-titre', texte: titre }), el('button', { type: 'button', class: 'ib-fermer', 'data-ib-ferme': true, texte: 'Fermer' })]),
      ...enfants]);
    doc.body.appendChild(f);
    return f;
  }

  Object.defineProperty(window, 'InfraBoxMobile', { value: Object.freeze({ ouvrirFeuille, fermerFeuille, pastille, parcours, fiches, envoyerLien, blocEnvoyerLien, feuille, el, icone }), configurable: false });
})();
