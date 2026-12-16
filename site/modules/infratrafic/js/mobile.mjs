// InfraTrafic au téléphone (passe mobile, lot 4, 16/12/2026) : progression collante et barre d'action collée (I3) avec
// « C'est bien ici », « Utiliser ce comptage », « Calculer » ; « m'envoyer le lien ». Tout est masqué au-delà de 640 px.
// Ce script ne fait qu'appuyer sur les boutons de la page (#b-ici, #b-utiliser, #b-calculer, fil des étapes) et en
// recopier l'état (texte, désactivé) : le calcul et ses résultats ne changent pas. Aucun appel réseau.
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
  $('#parcours')?.prepend(IB.blocEnvoyerLien('InfraTrafic — InfraBox', 'Plus confortable sur ordinateur.'));

  const principal = { 1: '#b-ici', 2: '#b-utiliser', 3: '#b-calculer' };
  let prevu = false;
  function synchroniser() {
    prevu = false;
    const n = Number($('#fil button[aria-current="step"]')?.dataset.aller) || 1;
    P.maj(n, fil.map(b => (b.disabled ? 'ferme' : b.classList.contains('fait') ? 'fait' : '')));
    const parcoursVisible = !$('#parcours')?.classList.contains('cache');
    if (!parcoursVisible) { P.action(null); return; }
    const retour = n > 1 ? { role: 'retour', libelle: 'Retour', titre: `Retour à l’étape ${n - 1} : ${titres[n - 2]}`, faire: () => aller(n - 1) } : null;
    if (n < 4) {
      const o = $(principal[n]);
      P.action([retour, { role: 'principal', libelle: sansFleche(o?.textContent) || 'Suivant', desactive: !o || o.disabled, faire: () => o && !o.disabled && o.click() }]);
    } else {
      P.action([retour, { role: 'principal', libelle: 'Télécharger', titre: 'Aller aux téléchargements : PDF, Excel, CSV',
        faire: () => { const t = $('.telechargements'); if (t) { t.scrollIntoView({ block: 'center' }); $('#b-pdf')?.focus({ preventScroll: true }); } } }]);
    }
  }
  const plusTard = () => { if (!prevu) { prevu = true; queueMicrotask(synchroniser); } };
  const obs = new MutationObserver(plusTard);
  obs.observe($('#fil'), { subtree: true, attributes: true, attributeFilter: ['aria-current', 'disabled', 'class'] });
  for (const s of Object.values(principal)) { const o = $(s); if (o) obs.observe(o, { attributes: true, attributeFilter: ['disabled'], childList: true, characterData: true, subtree: true }); }
  obs.observe($('#parcours'), { attributes: true, attributeFilter: ['class'] });
  synchroniser();
}
demarrer();
