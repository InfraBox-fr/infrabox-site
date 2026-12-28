/* InfraCarto — charte commune au site et aux modules (24/12/2026) : les icônes, les tuiles, le menu et la liste des outils,
   en un seul endroit. Va avec commun/charte.css. Sans dépendance, sans appel réseau, sans HTML injecté.
   À charger juste après l'en-tête de la page, sans defer (l'en-tête est complet dès le premier affichage) :
       <script src="../../commun/charte.js"></script>
   Ce qu'il remplit, dans l'en-tête tout de suite et dans le reste de la page une fois lue :
   - .ch-tete [data-ch-menu="applications"]  la marque, le menu, « Rechercher », « Une idée, un bug ? » ; data-ch-menu : la page ouverte ;
   - .ch-bandeau [data-ch-tuile] [data-ch-gratuit]  le retour « ‹ Pertuis », la tuile, « Gratuit », « En savoir plus » ;
   - <span data-ch-tuile="arbres">, <span data-ch-icone="imprimer">  une tuile, une icône.
   Pour ce qu'un script construit : InfraCarto.tuile(nom), InfraCarto.icone(nom), InfraCarto.habiller(element). */
(() => {
  'use strict';
  if (window.InfraCarto) return;
  const doc = document, SVG = 'http://www.w3.org/2000/svg';
  const RACINE = new URL('..', doc.currentScript ? doc.currentScript.src : doc.baseURI);            // la racine du site, d'où que vienne la page
  const surLeSite = [RACINE.pathname, `${RACINE.pathname}index.html`].includes(location.pathname);

  // ── Icônes : grille de 24, un seul trait, dessinées pour InfraCarto. Le groupe donne la forme de la tuile ──
  const o = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const FAMILLES = {
    // Données : la chose, telle qu'on la voit dans la rue
    donnee: {
      donnees: 'M9 5 3 7v13l6-2 6 2 6-2v-6M9 5v13M15 14v6M9 5l2 .7M17 11.5c-2.2-2.2-3.5-3.7-3.5-5.5a3.5 3.5 0 0 1 7 0c0 1.8-1.3 3.3-3.5 5.5zM17 5.9v.2',
      signalisation_horizontale: 'M6.2 5.5 3.2 18.5M10.2 5.5 9 18.5M13.8 5.5 15 18.5M17.8 5.5l3 13',
      arbres: 'M12 21v-9M12 16.5l3.2-3M8 15a5 5 0 0 1-1.6-9.2 5.8 5.8 0 0 1 11.2 0A5 5 0 0 1 16 15zM8.5 21h7',
      candelabres: 'M7 21V8a4.5 4.5 0 0 1 4.5-4.5H14M4.5 21h5M13.5 6.5a3.5 3.5 0 0 1 7 0zM14.5 10l-.8 2.5M17 10v3M19.5 10l.8 2.5',
      panneaux: `${o(12, 8.5, 5.5)}M9.3 8.5h5.4M12 14v7M9.5 21h5`,
      ponts: 'M2 7.5h20M3 19v-1.5a9 7.5 0 0 1 18 0V19M7 7.5v4M12 7.5V10M17 7.5v4',
      poubelles_bancs: 'M4 6h16M4 9.5h16M2.5 13.5h19M6 6v7.5M18 6v7.5M5.5 13.5V19M18.5 13.5V19',
      bouches_incendie: 'M8 19V9.5a4 4 0 0 1 8 0V19M6.5 9.5h11M12 5.5V3.5M8 12.5H5.5v3H8M16 12.5h2.5v3H16M5.5 19h13M12 13v2.5',
      grilles_avaloirs: 'M3.5 12.5h17v7h-17zM8 12.5v7M12 12.5v7M16 12.5v7M12 3c1.6 2 2.3 3 2.3 4.1a2.3 2.3 0 0 1-4.6 0C9.7 6 10.4 5 12 3z',
      defibrillateurs: 'M12 20C6 15.5 3.5 12.5 3.5 9A4.7 4.7 0 0 1 12 6.7 4.7 4.7 0 0 1 20.5 9c0 3.5-2.5 6.5-8.5 11zM12.8 8.8l-2.6 3.7h3.6l-2.6 3.7',
      plans_risques: 'M5.5 12V9.3L12 4l6.5 5.3V12M10.5 12V9.5h3V12M3 15.5c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0M3 19.5c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0',
      urbanisme: 'M4 4h16v16H4zM11 4v16M4 10h7M11 14.5 20 11M4 15.5h7',
    },
    // Notre relevé : le repère du logo
    releve: { inventaire: 'M12 21c-4.5-5-7-8-7-11.3a7 7 0 0 1 14 0c0 3.3-2.5 6.3-7 11.3zM12 9.5v.01' },
    // Documentation : du papier (la tuile est déjà une feuille)
    document: {
      documentation: 'M12 6.5C10 5 6.8 4.5 3 5v13.5c3.8-.5 7 0 9 1.5 2-1.5 5.2-2 9-1.5V5c-3.8-.5-7 0-9 1.5zM12 6.5V20',
      guide: 'M7 3.5h11.5v17H7A2 2 0 0 1 5 18.5v-13a2 2 0 0 1 2-2zM5 18.5a2 2 0 0 1 2-2h11.5M9 7.5h5.5',
      parcours: `${o(5.5, 18, 2.3)}${o(12, 11.5, 2.3)}${o(18.5, 5.5, 2.3)}M7.2 16.4l3.1-3.2M13.7 9.9l3-2.8`,
      echeance: 'M6 16.5v-6a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 20.5a2.2 2.2 0 0 0 4 0M12 4.5V3',
      calendrier: 'M4 6h16v14H4zM4 10.5h16M8 3.5V7M16 3.5V7M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01',
      modele: 'M5 6h9M5 10h6M4 19.5h9M12.5 17l.6-2.7L18.7 8.7l2.2 2.2-5.6 5.5z',
      memo: 'M20 7.2a5 5 0 0 1-6.7 5.8l-6.5 6.5a2 2 0 0 1-2.8-2.8L10.5 10.2A5 5 0 0 1 16.3 3.5L13.5 6.3l.6 3.1 3.1.6z',
      diagnostic: 'M4 6.5 5.5 8 8.5 5M12 6.5h8M4 12.5 5.5 14l3-3M12 12.5h8M4.5 17.5h3v3h-3zM12 19h8',
      glossaire: `M2.5 17.5 7.5 6l5 11.5M4.3 13.5h6.4${o(17.2, 14.2, 3.2)}M20.5 11v6.5`,
      innovation: 'M9.5 18h5M10.5 21h3M9.5 18c0-1.5-.6-2.5-1.6-3.6a6 6 0 1 1 8.2 0c-1 1.1-1.6 2.1-1.6 3.6z',
    },
    // Applications : un outil en main
    appli: {
      applications: 'M4 3.5h5.5v17H4zM4 7.5h2.5M4 12h2.5M4 16.5h2.5M14 8.5l3-5 3 5v12h-6zM14 8.5h6M14 17h6',
      redaction: 'M12.5 20.5H5v-17h9l4 4V10M8 8.5h4M8 12h4.5M13.5 20.5l.7-3 6-6 2.2 2.2-6 6.1z',
      aot: 'M3 10.5a9 7 0 0 1 18 0zM12 3.5v-1M12 10.5V21M6.5 15.5h11M9 21h6',
      'aot-carte': 'M4 9.5 12 5l8 4.5zM6.5 9.5V15M12 9.5V15M17.5 9.5V15M5 15h14M2 20.5 4 15M22 20.5 20 15M2 20.5h20',
      infratrafic: `M1.5 15.5v-3l2-3.5H9l2 3.5v3zM13 15.5v-3l2-3.5h5.5l2 3.5v3zM1.5 12.5H11M13 12.5h9.5${o(4, 16, 1.1)}${o(8.5, 16, 1.1)}${o(15.5, 16, 1.1)}${o(20, 16, 1.1)}`,
      materiel: 'M3.5 20.5h17M6.5 20.5 11 4h2l4.5 16.5M9.3 10.5h5.4M7.9 15.5h8.2',
      debroussaillement: 'M12 14.5c-3 0-5-2-5-4.7C7 6.5 10 5.5 10.5 2.5c3 1.2 6.5 4 6.5 7.3 0 2.7-2 4.7-5 4.7zM12 14.5c-1.3-1.2-1.5-2.5 0-4.5M3 21c0-2.2 1.3-3.5 3-3.5 1 0 1.7.4 2.3 1 .7-1 2-1.5 3.7-1.5s3 .5 3.7 1.5c.6-.6 1.3-1 2.3-1 1.7 0 3 1.3 3 3.5z',
      arretes: 'M11 20.5H5v-17h9l4 4V9M8 8.5h4M8 12h3M17.5 21.5c-2.5-2.5-3.7-4.2-3.7-6a3.7 3.7 0 0 1 7.4 0c0 1.8-1.2 3.5-3.7 6zM17.5 15.4v.2',
      terrain: 'M2.5 19.5 9 8l4 7 2.5-4 6 8.5zM17 6.5v.01',
      planning: 'M4 5h16v15H4zM4 9.5h16M8 13h5M11 16.5h5M8 3v4M16 3v4',
    },
    // Commandes et états : jamais en décor, toujours à côté du mot
    neutre: {
      chevron: 'M9.5 5.5 16 12l-6.5 6.5', retour: 'M14.5 5.5 8 12l6.5 6.5', bas: 'M5.5 9.5 12 16l6.5-6.5', fleche: 'M4.5 12h15M13.5 6l6 6-6 6', maison: 'M4 11.5 12 4.5l8 7V20h-5.5v-5.5h-5V20H4z', plus: 'M5 12h.01M12 12h.01M19 12h.01',
      loupe: `${o(10.5, 10.5, 6.5)}M20.5 20.5l-5.3-5.3`, fermer: 'M6 6l12 12M18 6 6 18', coche: 'M4.5 12.5 9.5 17.5 19.5 7', ajouter: 'M12 5v14M5 12h14', corbeille: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', tourne: 'M20 12a8 8 0 1 1-2.5-5.8',
      telecharger: 'M12 4v11M7 10.5l5 5 5-5M4.5 20h15', imprimer: 'M7 9V3.5h10V9M7 17H4V9h16v8h-3M7 14h10v6.5H7z', tableur: 'M4 4.5h16v15H4zM4 9.5h16M4 14.5h16M10 4.5v15', copier: 'M8.5 8.5h11v12h-11zM15.5 8.5v-5h-11v12h4', lien: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2', sortir: 'M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9',
      info: `${o(12, 12, 8.5)}M12 11v5.5M12 7.8v.1`, attention: 'M12 4 21 19.5H3zM12 10v4.5M12 17v.1', bloque: `${o(12, 12, 8.5)}M6 6l12 12`, horloge: `${o(12, 12, 8.5)}M12 7v5l3.5 2`, essai: 'M9.5 3.5h5M10.5 3.5v6L5 19a1 1 0 0 0 1 1.5h12a1 1 0 0 0 1-1.5l-5.5-9.5v-6M7.8 15h8.4',
      carte: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14', lieu: 'M12 21c-4.5-5-7-8-7-11.3a7 7 0 0 1 14 0c0 3.3-2.5 6.3-7 11.3zM12 9.5v.01', couches: 'M12 4 3.5 8.5 12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5', reglages: `M4 7h9M17 7h3M4 17h3M11 17h9${o(15, 7, 2)}${o(9, 17, 2)}`, photo: `M4 8h4l1.5-2.5h5L16 8h4v11H4z${o(12, 13, 3.3)}`, ciel: 'M2.5 19.5 9 8l4 7 2.5-4 6 8.5zM17 6.5v.01',
      message: 'M4 5.5h16v11H9.5L5 20.5v-4H4z', cle: `${o(8, 16, 4)}M11 13l8.5-8.5M16 8l2.5 2.5`, personnes: `${o(9, 8, 3)}M3.5 19.5c0-3.3 2.2-5.5 5.5-5.5s5.5 2.2 5.5 5.5M15.5 5.5a3 3 0 0 1 0 5M17.5 14.5c2 .7 3 2.5 3 5`, robot: 'M5 8.5h14v11H5zM12 8.5V4.5M9 13v1.5M15 13v1.5M2.5 12.5v3M21.5 12.5v3',
      mairie: 'M4 9.5 12 5l8 4.5zM6.5 9.5V17M12 9.5V17M17.5 9.5V17M4 20h16M5 17h14', dossier: 'M3.5 6h6l2 2.5h9V19h-17z', feuille: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 16h6', etoile: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7l5.6-.7z',
    },
  };
  // Noms d'avant la charte, encore employés par des modules (InfraBoxMobile.icone)
  const ANCIENS = { arrete: 'feuille', livre: 'guide', grille: 'tableur', stylo: 'modele', feu: 'infratrafic', cone: 'materiel', balance: 'arretes' };
  const TRACES = {}, FAMILLE = {};
  for (const [famille, icones] of Object.entries(FAMILLES)) for (const [nom, d] of Object.entries(icones)) { TRACES[nom] = d; FAMILLE[nom] = famille; }

  // ── Le menu du site et ses outils : une seule liste pour l'en-tête, la barre du téléphone et la feuille « Plus » ──
  const MENU = [
    { id: 'donnees', nom: 'Données', href: '#pilier-donnees' },
    { id: 'documentation', nom: 'Documentation', href: '#pilier-ressources' },
    { id: 'applications', nom: 'Applications', href: '#pilier-appli' },
    { id: 'ia', nom: 'Agents IA', href: '#pilier-ia' },
    { id: 'qui', nom: 'Qui sommes-nous', href: '#qui-sommes-nous' },
  ];
  // Le nom d'un outil est le même partout : ligne de l'accueil (accueil-calcul.mjs), titre de sa page, feuille « Plus » (outils/essais-charte.mjs).
  const OUTILS = [
    { id: 'redaction', nom: 'Rédiger un arrêté de voirie', maquette: true, detail: 'Sans valeur juridique, plus confortable sur ordinateur', href: 'modules/publication-arretes/' },
    { id: 'aot', nom: 'Rédiger une AOT', maquette: true, detail: 'Occuper le domaine public, sans valeur juridique', href: 'modules/aot/' },
    { id: 'aot-carte', nom: 'La carte du domaine public', maquette: true, detail: 'Voies, places et parcelles publiques d’une commune', href: 'modules/aot/carte.html' },
    { id: 'arretes', nom: 'Arrêtés de voirie sur une carte', detail: 'Ceux qui sont publiés, et ce qu’il faut vérifier', href: 'modules/arretes/' },
    { id: 'infratrafic', nom: 'InfraTrafic : la gêne d’un chantier', detail: 'Files d’attente prévues, meilleurs horaires', href: 'modules/infratrafic/' },
    { id: 'materiel', nom: 'Matériel de balisage à charger', detail: 'Combien de panneaux, de cônes et de lests', href: 'modules/materiel/' },
    { id: 'debroussaillement', nom: 'Débroussaillement (OLD)', detail: 'Bandes à traiter, parcelles, courriers aux riverains', href: 'modules/debroussaillement/' },
  ];
  // Deux pages d'outils sans entrée à elles dans le menu.
  const ANNEXES = [{ id: 'old-reseau', nom: 'Débroussaillement : mon réseau', href: 'modules/debroussaillement/reseau/' }, { id: 'terrain', nom: 'Mouvements de terrain', href: 'modules/terrain/' }];
  /** La page ouverte : { id, nom } de l'accueil ou de l'outil ; null ailleurs. */
  const laPage = () => (surLeSite ? { id: 'accueil', nom: 'Accueil' } : [...OUTILS, ...ANNEXES].find((o) => new URL(o.href, RACINE).pathname === location.pathname.replace(/index\.html$/, '')) || null);
  const ARRIVEE = location.search + location.hash, INSEE = /[#&?](?:insee|insee_lieu|commune)=(\d{5}|2[AB]\d{3})(?=&|#|$)/;      // lue avant qu'un outil ne la réécrive
  /** La collectivité que montre l'adresse, « commune:84089 » ou null : #commune=84089 à l'accueil, #insee=84089 ou ?commune=84089 dans un outil. */
  function territoire() {
    const a = /^#(commune|epci|syndicat|departement|dir|autoroute|region)=([\w-]{2,40})$/.exec(location.hash);
    if (a) return `${a[1]}:${a[1] === 'dir' && !/^(dir|etat)-/.test(a[2]) ? 'dir-' : ''}${a[2]}`;
    const m = INSEE.exec(location.search + location.hash) || (!surLeSite && INSEE.exec(ARRIVEE));
    return m ? `commune:${m[1]}` : null;
  }
  // Fonctions du site ; ailleurs, on rejoint le site par une adresse qu'il comprend (commun/mobile.js, actionDepuisAdresse).
  const ACTIONS = {
    rechercher: { hash: '#rechercher', faire: () => typeof window.openSearchModal === 'function' && (window.openSearchModal(), true) },
    contacter: { hash: '#nous-contacter', nom: 'Une idée, un bug ?', faire: () => !!window.InfraCartoRetours && (window.InfraCartoRetours.ouvrir(), true) },   // commun/retours.js
  };
  const adresse = (href) => (surLeSite && (!href || href[0] === '#') ? href || '#' : new URL(href, RACINE).href);

  // ── Construire ──
  function el(balise, attributs = {}, enfants = []) {
    const e = doc.createElement(balise);
    for (const [k, v] of Object.entries(attributs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
    e.append(...[].concat(enfants).filter(Boolean));
    return e;
  }
  function trait(classe, boite, traces) {
    const s = doc.createElementNS(SVG, 'svg');
    for (const [k, v] of [['class', classe], ['viewBox', boite], ['aria-hidden', 'true'], ['focusable', 'false']]) s.setAttribute(k, v);
    for (const d of traces) { const p = doc.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  }
  /** Une icône : <svg class="ch-ic">, masquée aux lecteurs d'écran (le nom s'écrit à côté). */
  function icone(nom, classe = 'ch-ic') {
    const n = TRACES[nom] ? nom : ANCIENS[nom], s = trait(n === 'signalisation_horizontale' ? `${classe} ch-gras` : classe, '0 0 24 24', [TRACES[n] || '']);
    if (n === 'plus') s.style.strokeWidth = '3.2';
    return s;
  }
  /** Une tuile : sa forme vient de la famille de l'icône (rond, feuille au coin plié, carré plein). */
  function tuile(nom) {
    const famille = FAMILLE[nom] || 'neutre', t = el('span', { class: `ch-tuile ch-${famille}`, 'aria-hidden': 'true' });
    if (famille === 'document') { const f = trait('ch-papier', '0 0 28 32', ['M2.5 1h16.5L27 9v20.5a1.5 1.5 0 0 1-1.5 1.5h-23A1.5 1.5 0 0 1 1 29.5v-27A1.5 1.5 0 0 1 2.5 1z', 'M19 1v6.5A1.5 1.5 0 0 0 20.5 9H27z']); f.setAttribute('preserveAspectRatio', 'none'); t.append(f); }
    t.append(icone(nom));
    return t;
  }

  // ── L'en-tête du site ──
  function entete(t) {
    const commande = (action, classe, contenu) => {
      const a = ACTIONS[action];
      if (!surLeSite) { const l = el('a', { class: classe, href: adresse(a.hash) }, contenu); l.addEventListener('click', (e) => { if (a.faire()) e.preventDefault(); }); return l; }
      const b = el('button', { type: 'button', class: classe }, contenu); b.addEventListener('click', a.faire); return b;
    };
    t.append(el('div', { class: 'ch-cadre' }, [
      el('a', { class: 'ch-marque', href: adresse('') }, [el('img', { src: new URL('favicon.svg', RACINE).href, alt: '', width: 36, height: 36 }), 'InfraCarto']),
      el('nav', { class: 'ch-menu', 'aria-label': 'Menu du site' }, MENU.map((m) => el('a', { class: 'pillar-tab', href: adresse(m.href), 'data-pillar': m.href.slice(1), 'aria-current': t.getAttribute('data-ch-menu') === m.id && 'true' }, m.nom))),
      // « / » ouvre la recherche sur le site seulement : dans un module, quitter la page d'une touche perdrait la saisie
      el('div', { class: 'ch-droite' }, [commande('rechercher', 'ch-loupe', [icone('loupe'), el('span', {}, 'Rechercher'), surLeSite && el('kbd', { 'aria-hidden': 'true' }, '/')]), commande('contacter', 'ch-contact', ACTIONS.contacter.nom)]),
    ]));
    addEventListener('load', () => t.classList.toggle('ch-sans-barre', !doc.body.classList.contains('ib-avec-onglets')));
  }

  // ── Le bandeau d'une page ──
  /** L'encart d'où l'on vient (retenu par l'accueil), sinon l'accueil. */
  function origine() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem('infrabox_collectivite')); } catch { /* stockage fermé ou illisible */ }
    const ok = c && typeof c.nom === 'string' && c.nom && /^[a-z]+$/.test(c.type) && /^[\w-]{1,40}$/.test(c.code);
    return ok ? { nom: c.nom, href: adresse(`#${c.type}=${c.code}`) } : { nom: 'Accueil', href: adresse('') };
  }
  const poserRetour = (a) => { const { nom, href } = origine(); a.href = href; a.replaceChildren(icone('retour'), nom); };
  function gratuit(b, suite) {
    b.querySelector('.ch-gratuit')?.remove();
    if (suite) b.querySelector('.ch-cadre').append(el('p', { class: 'ch-gratuit' }, [el('strong', {}, 'Gratuit'), el('i', {}, ', '), el('span', {}, suite)]));
  }
  function bandeau(b) {
    const titre = b.querySelector('h1, h2'), plus = b.querySelector('.ch-plus'), nom = b.getAttribute('data-ch-tuile'), fil = el('a', { class: 'ch-fil' }), textes = el('div', {}, [...b.children]);
    poserRetour(fil);
    if (plus) {
      plus.id ||= 'ch-plus'; plus.hidden = true;
      const s = el('button', { type: 'button', class: 'ch-savoir', 'aria-expanded': 'false', 'aria-controls': plus.id }, [icone('info'), el('span', {}, 'En savoir plus')]);
      s.addEventListener('click', () => { plus.hidden = !plus.hidden; s.setAttribute('aria-expanded', String(!plus.hidden)); });
      plus.before(s);
    }
    b.append(el('div', { class: 'ch-cadre' }, el('div', { class: 'ch-quoi' }, [fil, el('div', { class: 'ch-titre' }, [nom && tuile(nom), textes])])));
    if (titre) gratuit(b, b.getAttribute('data-ch-gratuit'));
  }

  /** Complète tout ce qui porte les attributs ci-dessus dans « zone ». Se rappelle sans risque : rien n'est rempli deux fois. */
  function habiller(zone = doc) {
    const tous = (s) => [...(zone.matches?.(s) ? [zone] : []), ...zone.querySelectorAll(s)];
    for (const t of tous('.ch-tete')) if (!t.firstElementChild) entete(t);
    for (const b of tous('.ch-bandeau')) if (!b.querySelector('.ch-cadre')) bandeau(b);
    for (const x of tous('span[data-ch-tuile]')) x.replaceWith(tuile(x.getAttribute('data-ch-tuile')));
    for (const x of tous('span[data-ch-icone]')) x.replaceWith(icone(x.getAttribute('data-ch-icone')));
  }
  habiller();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => habiller());
  addEventListener('hashchange', () => doc.querySelectorAll('.ch-fil').forEach(poserRetour));

  Object.defineProperty(window, 'InfraCarto', { value: Object.freeze({ icone, tuile, habiller, gratuit, adresse, laPage, territoire, ARRIVEE, MENU, OUTILS, ACTIONS, FAMILLE }) });
})();
