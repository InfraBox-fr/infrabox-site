// Rédaction d'un arrêté au téléphone (passe mobile, lot 4, 16/12/2026) : modèle « étapes » (R3), bandeau maquette sur
// une ligne et « m'envoyer le lien » (R4), produits dans une feuille (R5). Tout ce qui s'affiche ici est masqué au-delà
// de 640 px (commun/mobile.css, css/module.css) : au bureau, la page reste celle d'avant.
// Ce script ne fait que lire la page et appuyer sur ses boutons (Précédent, Suivant, PDF, .docx, projet) : il ne touche
// ni au texte de l'acte, ni aux contrôles, ni au brouillon. Aucun appel réseau ; rien ne quitte le navigateur.
import { resumeControles, lireCompte, etatsEtapes, actionPrincipale } from './mobile-calcul.mjs';

const IB = window.InfraBoxMobile;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const TEL = matchMedia('(max-width: 639.98px)');

function demarrer() {
  if (!IB || !$('#etapes')) return;
  const el = IB.el;
  const boutonsEtapes = $$('#etapes button[data-etape]');
  const titres = boutonsEtapes.map(b => b.textContent.replace(/^\s*\d+/, '').trim());
  const NB = titres.length;

  // R4 : bandeau « maquette » — le titre « Maquette de démonstration — aucune valeur juridique » reste toujours écrit ;
  // le reste du texte se déplie par « Détails ».
  const bandeau = $('.bandeau-maquette');
  if (bandeau && !bandeau.querySelector('.ib-repli-bouton')) {
    const b = el('button', { type: 'button', class: 'ib-repli-bouton ib-maquette-bouton', 'aria-expanded': 'false', texte: 'Détails' });
    b.addEventListener('click', () => { const o = bandeau.classList.toggle('ib-deplie'); b.setAttribute('aria-expanded', String(o)); b.textContent = o ? 'Réduire' : 'Détails'; });
    bandeau.querySelector('strong')?.after(b);
    bandeau.after(IB.blocEnvoyerLien('Rédiger un arrêté de voirie (maquette) — InfraCarto', 'Plus confortable sur ordinateur.'));
  }

  // R3 : contrôles en direct → feuille ouverte par la pastille de la barre d'action
  const aside = $('.controles-direct');
  aside.id = aside.id || 'controles-direct';
  aside.classList.add('ib-feuille-mobile');
  aside.prepend(
    el('button', { type: 'button', class: 'ib-poignee', 'data-ib-ferme': true, 'aria-label': 'Fermer', tabindex: '-1' }),
    el('div', { class: 'ib-feuille-tete' }, [el('h2', { texte: 'Contrôles en direct' }), el('button', { type: 'button', class: 'ib-fermer', 'data-ib-ferme': true, texte: 'Fermer' })]));
  // Un toucher dans la liste (« étape n », « voir sur la carte », « abroger ») ferme la feuille au téléphone.
  $('#liste-controles').addEventListener('click', ev => { if (TEL.matches && ev.target.closest('button') && aside.classList.contains('ib-ouvert')) IB.fermerFeuille(); });

  // R5 : produits de l'étape 6 dans une feuille (mêmes boutons que la page, qu'on actionne)
  const liste = el('ul', { class: 'ib-liste-menu ib-liste-produits' });
  const message = el('p', { class: 'ib-produits-message', role: 'status' });
  const caseProxy = el('input', { type: 'checkbox', id: 'ib-verifie' });
  const blocCase = el('label', { class: 'ib-produits-case', for: 'ib-verifie' }, [caseProxy, ' J’ai pris connaissance des points « à vérifier ».']);
  caseProxy.addEventListener('change', () => { const v = $('#verifie'); if (v && v.checked !== caseProxy.checked) v.click(); synchroniserProduits(); });
  const PRODUITS = [
    ['#imprimer', 'arrete', 'PDF de l’acte', 'Ouvre l’impression du téléphone : « Enregistrer au format PDF » ou le bouton Partager (Fichiers, Mail…).'],
    ['#telecharger-docx', 'stylo', 'Version modifiable (.docx)', 'Pour reprendre le texte dans un traitement de texte ; pas la version à publier.'],
    ['#telecharger-projet', 'grille', 'Projet (.json)', 'Pour reprendre la rédaction plus tard, sur ce téléphone ou un ordinateur.'],
  ].map(([sel, ic, titre, detail]) => {
    const b = el('button', { type: 'button', 'data-ib-produit': sel }, [IB.icone(ic), el('span', {}, [titre, el('small', { texte: detail })])]);
    b.addEventListener('click', () => { const o = $(sel); if (!o || o.disabled) return; IB.fermerFeuille(); setTimeout(() => o.click(), 260); });
    liste.appendChild(el('li', {}, b));
    return b;
  });
  const feuilleProduits = IB.feuille('ib-feuille-produits', 'Télécharger', [
    el('p', { class: 'ib-produits-maquette', texte: 'Maquette de démonstration — aucune valeur juridique. Rien n’est envoyé ni publié : les fichiers restent sur cet appareil.' }),
    message, blocCase, liste]);
  function synchroniserProduits() {
    const m = $('#etat-telechargement');
    message.textContent = m && !m.classList.contains('cache') ? m.textContent : '';
    const bv = $('#bloc-verifie');
    blocCase.hidden = !bv || bv.classList.contains('cache');
    caseProxy.checked = !!$('#verifie')?.checked;
    PRODUITS.forEach(b => { const o = $(b.getAttribute('data-ib-produit')); b.disabled = !o || o.disabled; });
  }

  // Progression et barre d'action
  const P = IB.parcours({ etapes: titres, mention: 'Maquette — aucune valeur juridique', aller: n => $(`#etapes button[data-etape="${n}"]`)?.click() });
  let derniere = null, prevu = false;
  const hautDeLEtape = () => { const s = $('.etape.active'); if (s) s.scrollIntoView({ block: 'start' }); };
  function synchroniser() {
    prevu = false;
    const n = Number($('#etapes button[aria-current="step"]')?.dataset.etape) || 1;
    const bloquees = boutonsEtapes.filter(b => b.classList.contains('a-des-blocages')).map(b => b.dataset.etape);
    P.maj(n, etatsEtapes(NB, n, bloquees), bloquees.length ? boutonsEtapes.map(b => (b.classList.contains('a-des-blocages') ? 'Point bloquant à corriger' : '')) : []);
    const c = resumeControles({ bloquant: lireCompte($('#compteurs .compteur.bloquant')?.textContent), 'à vérifier': lireCompte($('#compteurs .compteur.verifier')?.textContent), information: lireCompte($('#compteurs .compteur.info')?.textContent) });
    const a = actionPrincipale(n, NB);
    P.action([
      n > 1 ? { role: 'retour', libelle: 'Retour', titre: `Retour à l’étape ${n - 1}`, faire: () => { $('#precedent').click(); } } : null,
      { role: 'pastille', libelle: c.texte, classe: `ib-pastille-controles ${c.classe}`, titre: c.libelle, faire: x => IB.ouvrirFeuille(aside, x) },
      a.role === 'suivant'
        ? { role: 'principal', libelle: a.libelle, titre: `Suivant : ${titres[n] || ''}`, faire: () => $('#suivant').click() }
        : { role: 'principal', libelle: a.libelle, titre: 'Télécharger le PDF, la version modifiable ou le projet', faire: x => { synchroniserProduits(); IB.ouvrirFeuille(feuilleProduits, x); } },
    ]);
    synchroniserProduits();
    // Au changement d'étape (Suivant, Retour, feuille « Étapes », « étape n » des contrôles) : en haut de l'étape.
    if (derniere !== null && derniere !== n && TEL.matches) requestAnimationFrame(hautDeLEtape);
    derniere = n;
  }
  const plus_tard = () => { if (!prevu) { prevu = true; queueMicrotask(synchroniser); } };
  const obs = new MutationObserver(plus_tard);
  obs.observe($('#etapes'), { subtree: true, attributes: true, attributeFilter: ['aria-current', 'class'] });
  obs.observe($('#compteurs'), { childList: true, subtree: true, characterData: true });
  for (const s of ['#imprimer', '#telecharger-docx', '#bloc-verifie', '#etat-telechargement', '#verifie']) { const x = $(s); if (x) obs.observe(x, { attributes: true, attributeFilter: ['disabled', 'class'] }); }
  $('#verifie')?.addEventListener('change', plus_tard);
  synchroniser();
}
demarrer();
