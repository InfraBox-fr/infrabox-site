// Carte « Je valorise mon domaine public » au téléphone (grille de la passe mobile) : aperçu de la carte dans la page,
// plein écran au toucher (le doigt déplace la carte sans piéger la page), légende dans une feuille, fiche glissante en
// bas de la carte (visible sans défiler), bandeau « maquette » replié sur son titre, barre d'action collée en bas.
// Tout est masqué au-delà de 640 px (css/carte.css) : au bureau, la page reste la même.
// Ce script déplace des blocs de la page et appuie sur ses boutons ; aucun appel réseau, aucun stockage.
const IB = window.InfraBoxMobile;
const $ = s => document.querySelector(s);
const TEL = matchMedia('(max-width: 639.98px)');

function demarrer() {
  if (!IB || !$('#carte')) return;
  const el = IB.el;

  // Bandeau « maquette » : le titre reste écrit ; le reste se déplie par « Détails ».
  const bandeau = $('.bandeau-maquette');
  if (bandeau && !bandeau.querySelector('.ib-repli-bouton')) {
    const b = el('button', { type: 'button', class: 'ib-repli-bouton ib-maquette-bouton', 'aria-expanded': 'false', texte: 'Détails' });
    b.addEventListener('click', () => { const o = bandeau.classList.toggle('ib-deplie'); b.setAttribute('aria-expanded', String(o)); b.textContent = o ? 'Réduire' : 'Détails'; });
    bandeau.querySelector('strong')?.after(b);
  }

  // Légende dans une feuille (pendant le plein écran)
  const legende = $('#bloc-legende');
  const placeLegende = document.createComment('place de la légende');
  const feuilleLegende = IB.feuille('ib-feuille-legende', 'Légende et fond de carte', []);

  // Plein écran : en-tête, carte, fiche glissante
  const carte = $('#carte');
  const blocFiche = $('#bloc-fiche');
  const placeCarte = document.createComment('place de la carte'), placeFiche = document.createComment('place de la fiche');
  const couvre = el('button', { type: 'button', class: 'ib-carte-couvre', texte: 'Ouvrir la carte en plein écran' });
  couvre.addEventListener('click', () => ouvrir(couvre));
  carte.after(couvre);
  const resume = el('p', { class: 'ib-fiche-resume', texte: 'Touchez un objet pour sa fiche' });
  const corps = el('div', { class: 'ib-fiche-corps', id: 'ib-fiche-corps' });
  const poignee = el('button', { type: 'button', class: 'ib-poignee-fiche', 'aria-expanded': 'false', 'aria-controls': 'ib-fiche-corps' }, [el('span', { class: 'ib-trait', 'aria-hidden': 'true' }), resume]);
  const fiche = el('section', { class: 'ib-fiche-objet', 'aria-label': 'Fiche de l’objet choisi' }, [poignee, corps]);
  poignee.addEventListener('click', () => deplier(!fiche.classList.contains('ib-haute')));
  const bRetour = el('button', { type: 'button', class: 'ib-plein-retour', texte: '‹ Retour' });
  const bLegende = el('button', { type: 'button', class: 'ib-plein-legende', texte: 'Légende' });
  const titre = el('h2', { id: 'ib-titre-carte', texte: 'Domaine public et privé supposés' });
  const zone = el('div', { class: 'ib-plein-zone' });
  const plein = el('div', { class: 'ib-plein-carte', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ib-titre-carte', hidden: true }, [
    el('div', { class: 'ib-plein-tete' }, [bRetour, titre, bLegende]), zone, fiche]);
  document.body.appendChild(plein);
  bLegende.addEventListener('click', () => {
    if (!legende.isConnected || !feuilleLegende.contains(legende)) { legende.before(placeLegende); feuilleLegende.appendChild(legende); }
    IB.ouvrirFeuille(feuilleLegende, bLegende);
  });

  function deplier(o) { fiche.classList.toggle('ib-haute', o); poignee.setAttribute('aria-expanded', String(o)); }
  function majResume() {
    const t = blocFiche.querySelector('.fiche-titre')?.textContent;
    const badge = blocFiche.querySelector('.badge-domanialite')?.textContent;
    resume.textContent = t ? `${t} — ${badge || ''}` : 'Touchez un objet pour sa fiche';
  }
  let ouvreur = null;
  function ouvrir(depuis) {
    if (!TEL.matches || !plein.hidden) return;
    ouvreur = depuis || document.activeElement;
    const nom = $('#nom-commune')?.textContent.replace(/^—\s*/, '');
    titre.textContent = nom || 'Domaine public et privé supposés';
    carte.before(placeCarte); zone.appendChild(carte);
    blocFiche.before(placeFiche); corps.appendChild(blocFiche);
    majResume();
    plein.hidden = false;
    document.body.classList.add('ib-carte-ouverte');
    window.dispatchEvent(new Event('resize'));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
    setTimeout(() => bRetour.focus({ preventScroll: true }), 50);
  }
  function fermer() {
    if (plein.hidden) return;
    IB.fermerFeuille();
    placeCarte.replaceWith(carte);
    placeFiche.replaceWith(blocFiche);
    if (placeLegende.isConnected) placeLegende.replaceWith(legende);
    plein.hidden = true;
    deplier(false);
    document.body.classList.remove('ib-carte-ouverte');
    window.dispatchEvent(new Event('resize'));
    if (ouvreur && document.contains(ouvreur)) ouvreur.focus({ preventScroll: true });
  }
  bRetour.addEventListener('click', fermer);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !plein.hidden && !document.querySelector('.ib-feuille.ib-ouvert')) fermer(); });
  TEL.addEventListener('change', () => { if (!TEL.matches) fermer(); });
  // Un objet touché : la fiche monte (visible sans défiler).
  document.addEventListener('carte-aot:fiche', () => { if (!TEL.matches) return; if (plein.hidden) ouvrir(couvre); majResume(); deplier(true); corps.scrollTop = 0; fiche.scrollTop = 0; });

  // Tableaux de la synthèse lus en fiches
  const enFiches = () => { IB.fiches($('#t-categories')); IB.fiches($('#t-proprietaires')); };
  document.addEventListener('carte-aot:synthese', enFiches);

  // Barre d'action : « Afficher » tant qu'aucune commune n'est chargée ; ensuite « Carte » et « Synthèse ».
  const P = IB.parcours({});
  function synchroniser(charge) {
    if (!charge) { P.action(null); return; }
    P.action([
      { role: 'synthese', libelle: 'Synthèse', classe: 'ib-secondaire', faire: () => $('#synthese')?.scrollIntoView({ block: 'start' }) },
      { role: 'carte', libelle: 'Ouvrir la carte', classe: 'ib-principal', faire: x => ouvrir(x) },
    ]);
  }
  document.addEventListener('carte-aot:charge', () => synchroniser(true));
  synchroniser(false);
}
demarrer();
