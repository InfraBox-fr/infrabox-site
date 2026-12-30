// InfraTrafic au téléphone (passe mobile, lot 4, 16/12/2026) : progression collante et barre d'action collée (I3) avec
// « C'est bien ici », « Utiliser ce comptage », « Calculer » ; « m'envoyer le lien ». Tout est masqué au-delà de 640 px.
// Lot 5 (I5) : à l'étape 4, « Télécharger » ouvre une feuille (PDF, Excel, CSV, copier le lien), sur le modèle des
// feuilles du débroussaillement et de la rédaction (lot 4).
// Ce script ne fait qu'appuyer sur les boutons de la page (#b-ici, #b-utiliser, #b-calculer, fil des étapes, #b-pdf,
// #b-xlsx, #b-csv) et en recopier l'état (texte, désactivé, message de #etat-export) : le calcul, ses résultats et les
// fichiers produits ne changent pas. Aucun appel réseau.
const IB = window.InfraBoxMobile;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const sansFleche = t => String(t || '').replace(/\s*[→←]\s*/g, ' ').trim();

function demarrer() {
  if (!IB || !$('#fil')) return;
  const fil = $$('#fil button[data-aller]');
  const titres = fil.map(b => b.textContent.replace(/^\s*\d+/, '').trim());
  const aller = n => { const b = $(`#fil button[data-aller="${n}"]`); if (b && !b.disabled) b.click(); };
  const P = IB.parcours({ etapes: titres, aller });
  // « m'envoyer le lien » : la simulation tient dans l'adresse de la page, le lien la rouvre sur l'ordinateur.
  $('#parcours')?.prepend(IB.blocEnvoyerLien('InfraTrafic — InfraCarto', 'Plus confortable sur ordinateur.'));

  // I5 : téléchargements dans une feuille. Chaque bouton de la feuille appuie sur celui de la page (même fichier, même
  // message d'attente) ; la feuille reste ouverte et recopie l'état de la page (bouton désactivé pendant la préparation,
  // message de #etat-export). « Copier le lien » : partage du système, sinon presse-papiers, sinon champ à copier.
  const el = IB.el;
  const liste = el('ul', { class: 'ib-liste-menu ib-liste-exports' });
  const proxies = ['#b-pdf', '#b-xlsx', '#b-csv'].map(s => $(s)).filter(Boolean).map(o => {
    const b = el('button', { type: 'button', 'data-ib-export': o.id }, [IB.icone(o.id === 'b-pdf' ? 'feuille' : 'tableur'), el('span', { texte: o.textContent.trim() })]);
    b.addEventListener('click', () => { if (!o.disabled) o.click(); });
    liste.appendChild(el('li', {}, b));
    return [b, o];
  });
  const bLien = el('button', { type: 'button', 'data-ib-export': 'lien' }, [IB.icone('lien'), el('span', { texte: 'Copier le lien de la simulation' })]);
  bLien.addEventListener('click', () => IB.envoyerLien(bLien, 'InfraTrafic — InfraCarto'));
  proxies.push([bLien, $('#b-lien')]);
  liste.appendChild(el('li', {}, [bLien, el('span', { class: 'ib-lien-etat', role: 'status' })]));
  const etatFeuille = el('p', { class: 'ib-exports-etat', role: 'status' });
  const feuilleExports = IB.feuille('ib-feuille-exports', 'Télécharger', [
    el('p', { class: 'ib-exports-note', texte: 'Fichiers produits sur cet appareil : ils ne sont pas envoyés. Le lien rouvre cette simulation, par exemple sur un ordinateur.' }),
    liste, etatFeuille]);
  const recopier = () => { for (const [b, o] of proxies) b.disabled = o.disabled; etatFeuille.textContent = $('#etat-export')?.textContent || ''; };
  const obsExports = new MutationObserver(recopier);
  for (const [, o] of proxies) obsExports.observe(o, { attributes: true, attributeFilter: ['disabled'] });
  if ($('#etat-export')) obsExports.observe($('#etat-export'), { childList: true, characterData: true, subtree: true });

  const principal = { 1: '#b-ici', 2: '#b-utiliser', 3: '#b-calculer', 4: '#b-relancer' };   // 4 : seulement quand un réglage a changé
  const perime = $('#perime');
  let prevu = false;
  function synchroniser() {
    prevu = false;
    const n = Number($('#fil button[aria-current="step"]')?.dataset.aller) || 1;
    P.maj(n, fil.map(b => (b.disabled ? 'ferme' : b.dataset.etat === 'fait' ? 'fait' : '')));
    const parcoursVisible = !$('#parcours')?.classList.contains('cache');
    if (!parcoursVisible) { P.action(null); return; }
    const retour = n > 1 ? { role: 'retour', libelle: 'Retour', titre: `Retour à l’étape ${n - 1} : ${titres[n - 2]}`, faire: () => aller(n - 1) } : null;
    if (n < 4 || !perime.hidden) {
      const o = $(principal[n]);
      P.action([retour, { role: 'principal', libelle: sansFleche(o?.textContent) || 'Suivant', desactive: !o || o.disabled, faire: () => o && !o.disabled && o.click() }]);
    } else {
      P.action([retour, { role: 'principal', libelle: 'Télécharger', titre: 'Télécharger : PDF, Excel, CSV, ou copier le lien',
        faire: x => { recopier(); IB.ouvrirFeuille(feuilleExports, x); } }]);
    }
  }
  const plusTard = () => { if (!prevu) { prevu = true; queueMicrotask(synchroniser); } };
  const obs = new MutationObserver(plusTard);
  obs.observe($('#fil'), { subtree: true, attributes: true, attributeFilter: ['aria-current', 'disabled', 'data-etat'] });
  for (const s of Object.values(principal)) { const o = $(s); if (o) obs.observe(o, { attributes: true, attributeFilter: ['disabled'], childList: true, characterData: true, subtree: true }); }
  obs.observe($('#parcours'), { attributes: true, attributeFilter: ['class'] });
  obs.observe(perime, { attributes: true, attributeFilter: ['hidden'] });
  synchroniser();
}
demarrer();
