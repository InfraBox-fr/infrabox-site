/* InfraCarto — le compteur du site (28/12/2026). Serveur : netlify/functions/mesure.mts.
   À charger en fin de page, avec commun/charte.js :  <script src="…/commun/mesure.js" defer></script>.
   Il compte des totaux par jour, pour savoir si le site sert : pages ouvertes, visites (pages ouvertes depuis un autre site, un
   lien ou l'adresse), collectivités consultées, outils ouverts, outils menés au bout, partages. Rien sur les personnes : il ne
   lit ni n'écrit rien dans le navigateur (ni cookie ni stockage) et n'envoie ni identifiant, ni heure, ni l'adresse de la page.
   - Chaque fait compte une fois par ouverture de page. L'envoi part quand la page passe en arrière-plan ou se ferme, d'un
     seul coup : il ne ralentit rien, et une panne ne se voit pas.
   - Ne comptent pas : les navigateurs pilotés par un programme, le signal Global Privacy Control, et le site ouvert avec
     « ?sans-compter » (suivi de lien en lien, sans rien garder).
   - Un outil dit qu'un texte vient d'être copié, ou un lien partagé, par :
     document.dispatchEvent(new CustomEvent('infracarto:mesure', { detail: 'fini' }))      ou  { detail: 'partage' }. */
(() => {
  'use strict';
  if (window.InfraCartoMesure) return;
  const doc = document, C = window.InfraCarto, RACINE = new URL('..', doc.currentScript ? doc.currentScript.src : doc.baseURI), SANS = 'sans-compter', sans = /[?&]sans-compter(?=[=&#]|$)/.test(C ? C.ARRIVEE : location.search);
  const PAGE = (C && C.laPage() || {}).id;                                  // commun/charte.js
  /** L'outil ouvert : celui du module, ou la rubrique de la page principale. */
  function outil() {
    if (PAGE !== 'accueil') return PAGE;
    const [vue, type] = location.hash.slice(1).split('/');
    return vue === 'mon-acces' || (vue === 'pilier-donnees' && type === 'inventaire') ? 'inventaire' : { 'pilier-donnees': 'donnees', 'pilier-ressources': 'documentation' }[vue] || null;
  }

  // ── Ne pas être compté ──
  if (sans) doc.addEventListener('click', (e) => {                          // le choix suit les liens du site, sans rien garder
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.origin !== location.origin || !a.pathname.startsWith(RACINE.pathname) || a.hasAttribute('download')) return;
    const u = new URL(a.href);
    if (u.pathname !== location.pathname && !u.searchParams.has(SANS)) { u.search += `${u.search ? '&' : '?'}${SANS}`; a.href = u.href; }
  }, true);
  const muet = sans || !PAGE || navigator.webdriver || navigator.globalPrivacyControl === true || !/^https?:$/.test(location.protocol);
  Object.defineProperty(window, 'InfraCartoMesure', { value: Object.freeze({ compte: !muet }) });
  if (muet) return;

  // ── Noter, puis envoyer d'un seul coup ──
  const vus = new Set(); let attente = [];
  const noter = (fait) => { if (!vus.has(fait)) { vus.add(fait); attente.push(fait); } };
  const lieu = () => { const t = C.territoire(); if (t && (PAGE !== 'accueil' || doc.documentElement.dataset.accueil === 'encart')) noter(`territoire:${t}`); };
  const ouvert = () => { const o = outil(); if (o) noter(`ouvert:${o}`); };
  const fini = (o = outil()) => { if (o) noter(`fini:${o}`); };
  function envoyer() {
    lieu();
    if (!attente.length) return;
    const corps = JSON.stringify({ faits: attente.slice(0, 40) }); attente = attente.slice(40);
    try {
      const adresse = new URL('api/mesure', RACINE).href, type = 'application/json';
      if (!(navigator.sendBeacon && navigator.sendBeacon(adresse, new Blob([corps], { type })))) fetch(adresse, { method: 'POST', headers: { 'content-type': type }, body: corps, keepalive: true, credentials: 'omit' }).catch(() => {});
    } catch { /* le compteur ne gêne jamais la page */ }
  }

  function demarrer() {
    noter(`page:${PAGE}`);
    const sorte = performance.getEntriesByType?.('navigation')[0]?.type;
    let avant = null; try { avant = new URL(doc.referrer); } catch { /* adresse tapée, favori, message */ }
    if (sorte !== 'reload' && sorte !== 'back_forward') {
      // Une adresse de partage (« /commune/84089 ») mène ici aussitôt : elle est la page d'avant.
      const partage = avant && avant.origin === location.origin && /^\/commune\//.test(avant.pathname);
      if (partage) noter('arrivee_partage');
      if (partage || !avant || avant.origin !== location.origin) noter('visite');
    }
    ouvert(); lieu();
    // L'accueil affiche une collectivité : son attribut data-accueil est réécrit à chaque fois.
    if (PAGE === 'accueil') new MutationObserver(lieu).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-accueil'] });
    for (const evenement of ['hashchange', 'popstate']) addEventListener(evenement, () => { ouvert(); lieu(); });
    doc.addEventListener('infracarto:vue', ouvert);
    // Mené au bout : un fichier téléchargé, une impression, un texte copié, un guide ouvert chez son éditeur.
    doc.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href], #acc-envoyer');           // #acc-envoyer : « Envoyer à un collègue » (accueil/partage.mjs)
      if (!a) return;
      if (a.id === 'acc-envoyer') { noter('partage'); return; }
      if (a.hasAttribute('download')) fini(PAGE === 'accueil' && /inventaire|multicouches/.test(a.download + a.pathname) ? 'inventaire' : outil());
      else if (PAGE === 'accueil' && outil() === 'documentation' && a.origin !== location.origin && a.closest('#pilier-ressources')) fini('documentation');
    }, true);
    addEventListener('beforeprint', () => fini());
    doc.addEventListener('infracarto:mesure', (e) => { if (e.detail === 'partage') noter('partage'); else if (e.detail === 'fini') fini(); });
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') envoyer(); });
    addEventListener('pagehide', envoyer);
  }
  // Une page préparée d'avance par le navigateur, ou un onglet jamais regardé, n'est pas une page ouverte.
  if (doc.visibilityState === 'visible' && !doc.prerendering) demarrer();
  else doc.addEventListener('visibilitychange', function voir() { if (doc.visibilityState === 'visible') { doc.removeEventListener('visibilitychange', voir); demarrer(); } });
})();
