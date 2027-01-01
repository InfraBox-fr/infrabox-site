// Débroussaillement au téléphone (passe mobile, lot 4, 16/12/2026) : tableaux en fiches (D2, D3), « Calculer » dans une
// barre collée, résultat en carte plein écran avec fiche glissante, exports dans une feuille (D4). Tout est masqué au-delà
// de 640 px (commun/mobile.css, css/module.css) : au bureau, la page reste celle d'avant.
// Ce script ne fait que lire la page et appuyer sur ses boutons (#b-calculer, boutons d'export) : il ne touche ni au calcul
// ni aux fichiers produits. Aucun appel réseau ; les noms des propriétaires chargés ne sont ni recopiés ni affichés ici.
const IB = window.InfraBoxMobile;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const TEL = matchMedia('(max-width: 639.98px)');

function demarrer() {
  if (!IB || !$('#b-calculer')) return;
  const el = IB.el;

  // D2, D3 : tableaux en fiches (largeurs, catégories, gestionnaires, hypothèses), refaits à chaque rendu de la page
  const enFiches = () => {
    IB.fiches($('#table-largeurs'));
    for (const s of ['#t-categories', '#t-gestionnaires', '#t-comparaison']) for (const t of $$(`${s} table`)) IB.fiches(t);
  };
  const obsTables = new MutationObserver(enFiches);
  obsTables.observe($('#table-largeurs tbody'), { childList: true });
  for (const s of ['#t-categories', '#t-gestionnaires', '#t-comparaison']) obsTables.observe($(s), { childList: true });
  enFiches();

  $('#aide')?.after(IB.blocEnvoyerLien('Débroussaillement (OLD) — InfraCarto', 'Plus confortable sur ordinateur.'));

  // Exports : feuille (mêmes boutons que la page, qu'on actionne ; désactivés comme eux)
  const liste = el('ul', { class: 'ib-liste-menu ib-liste-exports' });
  const proxies = $$('#s-resultats [data-export]').map(o => {
    const b = el('button', { type: 'button', 'data-ib-export': o.dataset.export }, [IB.icone(o.querySelector('[data-ch-icone]')?.dataset.chIcone || 'telecharger'), el('span', { texte: o.textContent.trim() })]);
    b.addEventListener('click', () => { if (o.disabled) return; IB.fermerFeuille(); setTimeout(() => o.click(), 260); });
    liste.appendChild(el('li', {}, b));
    return [b, o];
  });
  const NOTE = 'Fichiers produits sur cet appareil : ils ne sont pas envoyés.';
  const courriers = () => $('#etat-courriers p')?.firstChild ? [...$('#etat-courriers p').childNodes].filter(x => x.nodeName !== 'BUTTON').map(x => x.textContent).join('').trim() : '';
  const perime = () => $('#s-resultats').classList.contains('perime');
  const note = el('p', { class: 'ib-exports-note', texte: NOTE });
  const feuilleExports = IB.feuille('ib-feuille-exports', 'Télécharger', [note, liste]);
  const ouvrirExports = (x) => {
    note.textContent = perime() ? 'Réglages modifiés : relancez le calcul avant de télécharger.' : [NOTE, courriers()].filter(Boolean).join(' ');
    proxies.forEach(([b, o]) => { b.disabled = o.disabled; b.lastChild.textContent = o.textContent.trim(); });
    IB.ouvrirFeuille(feuilleExports, x);
  };

  // D4 : résultat en carte plein écran, avec une fiche glissante (chiffres clés, légende, part de chacun)
  const carte = $('#carte');
  const place = document.createComment('place de la carte');
  const couvre = el('button', { type: 'button', class: 'ib-carte-couvre', texte: 'Ouvrir la carte en plein écran' });
  couvre.addEventListener('click', () => ouvrirCarte(couvre));
  const resume = el('p', { class: 'ib-fiche-resume' });
  const corps = el('div', { class: 'ib-fiche-corps' });
  const poignee = el('button', { type: 'button', class: 'ib-poignee-fiche', 'aria-expanded': 'false', 'aria-controls': 'ib-fiche-corps' }, [el('span', { class: 'ib-trait', 'aria-hidden': 'true' }), resume]);
  corps.id = 'ib-fiche-corps';
  const fiche = el('section', { class: 'ib-fiche-resultat', 'aria-label': 'Résultats de la commune' }, [poignee, corps]);
  poignee.addEventListener('click', () => { const o = fiche.classList.toggle('ib-haute'); poignee.setAttribute('aria-expanded', String(o)); });
  const bRetour = el('button', { type: 'button', class: 'ib-plein-retour', texte: '‹ Retour' });
  const bExports = el('button', { type: 'button', class: 'ib-plein-exports', 'data-ib-role': 'exports', texte: 'Télécharger' });
  bExports.addEventListener('click', () => { if (bExports.getClientRects().length) ouvrirExports(bExports); });
  const zone = el('div', { class: 'ib-plein-zone' });
  const plein = el('div', { class: 'ib-plein-carte', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ib-titre-carte', hidden: true }, [
    el('div', { class: 'ib-plein-tete' }, [bRetour, el('h2', { id: 'ib-titre-carte', texte: 'Carte des résultats' }), bExports]), zone, fiche]);
  document.body.appendChild(plein);
  let ouvreur = null;
  function remplirFiche() {
    const chiffres = $$('#chiffres-cles .chiffre');
    const val = i => chiffres[i]?.querySelector('b')?.textContent || '—';
    resume.textContent = chiffres.length ? `${perime() ? 'Réglages modifiés, à recalculer · ' : ''}${val(0)} soumis · gestionnaires de voie ${val(1)} · propriétaires ${val(2)}` : 'Résultats';
    const leg = carte.querySelector('.legende');
    corps.replaceChildren(
      el('p', { class: 'ib-fiche-aide', texte: 'Touchez une surface ou une parcelle pour son détail. Aide à la décision, à vérifier : ce qui fait foi, c’est l’arrêté préfectoral, sa carte et l’annexe du PLU.' }),
      el('div', { class: 'chiffres' }, chiffres.map(c => c.cloneNode(true))),
      el('h3', { texte: 'Légende' }), el('div', { class: 'ib-fiche-legende' }, leg ? [...leg.cloneNode(true).childNodes] : []),
      el('h3', { texte: 'Par responsable' }), ...[...($('#t-responsables')?.cloneNode(true).childNodes || [])]);
    for (const t of corps.querySelectorAll('[id]')) t.removeAttribute('id');
  }
  function ouvrirCarte(depuis) {
    if (!TEL.matches || !plein.hidden) return;
    ouvreur = depuis || document.activeElement;
    remplirFiche();
    carte.before(place);
    zone.appendChild(carte);
    plein.hidden = false;
    document.body.classList.add('ib-carte-ouverte');
    window.dispatchEvent(new Event('resize'));          // Leaflet recalcule la taille de la carte
    setTimeout(() => window.dispatchEvent(new Event('resize')), 300);   // une seconde fois, la mise en page faite
    setTimeout(() => bRetour.focus({ preventScroll: true }), 50);
  }
  function fermerCarte() {
    if (plein.hidden) return;
    IB.fermerFeuille();
    place.replaceWith(carte);
    plein.hidden = true;
    fiche.classList.remove('ib-haute'); poignee.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('ib-carte-ouverte');
    window.dispatchEvent(new Event('resize'));
    if (ouvreur && document.contains(ouvreur)) ouvreur.focus({ preventScroll: true });
  }
  bRetour.addEventListener('click', fermerCarte);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !plein.hidden && !document.querySelector('.ib-feuille.ib-ouvert')) fermerCarte(); });
  TEL.addEventListener('change', () => { if (!TEL.matches) fermerCarte(); });
  // Une parcelle touchée dans le tableau : la page la cadre sur la carte ; au téléphone, la carte s'ouvre en plein écran.
  $('#table-parcelles tbody').addEventListener('click', ev => { if (TEL.matches && ev.target.closest('tr[data-idu]')) setTimeout(() => ouvrirCarte(ev.target.closest('tr')), 0); });

  // Barre d'action : « Calculer » tant qu'il n'y a pas de résultat ; ensuite « Voir la carte » et « Exports »
  const P = IB.parcours({});
  let prevu = false;
  function synchroniser() {
    prevu = false;
    const b = $('#b-calculer');
    const options = !$('#s-options').classList.contains('cache');
    const resultats = !$('#s-resultats').classList.contains('cache') && $$('#chiffres-cles .chiffre').length > 0;
    // Au téléphone, la carte de la page est un aperçu : un voile par-dessus laisse défiler la page et ouvre le plein écran.
    if (resultats && !couvre.isConnected) carte.after(couvre);
    if (!options) { P.action(null); return; }
    const enCours = b.disabled && /en cours/i.test($('#etat-calcul').textContent);
    const calculer = { role: resultats ? 'calculer' : 'principal', libelle: enCours ? 'Calcul en cours…' : resultats ? 'Recalculer' : 'Calculer', classe: resultats ? 'ib-secondaire' : null,
      desactive: b.disabled, titre: b.disabled && !enCours ? $('#etat-calcul').textContent || null : null,
      faire: () => { if (!b.disabled) { b.click(); $('#avancement')?.scrollIntoView({ block: 'center' }); } } };
    P.action(resultats ? [calculer, { role: 'carte', libelle: 'Carte', classe: 'ib-secondaire', faire: x => ouvrirCarte(x) }, { role: 'exports', libelle: 'Télécharger', classe: 'ib-principal', faire: x => ouvrirExports(x) }] : [calculer]);
  }
  const plusTard = () => { if (!prevu) { prevu = true; queueMicrotask(synchroniser); } };
  const obs = new MutationObserver(plusTard);
  obs.observe($('#b-calculer'), { attributes: true, attributeFilter: ['disabled'] });
  obs.observe($('#etat-calcul'), { childList: true, characterData: true, subtree: true });
  for (const s of ['#s-options', '#s-resultats']) obs.observe($(s), { attributes: true, attributeFilter: ['class'] });
  obs.observe($('#chiffres-cles'), { childList: true });
  synchroniser();
}
demarrer();
