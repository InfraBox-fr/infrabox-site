// Module « Arrêtés de voirie » : l'écran « terrain » du téléphone (passe mobile, lot 2, 16/12/2026).
//
// Sous 1 024 px de large (même seuil que la barre d'onglets du socle commun), la page de bureau laisse la place à un
// écran à part : carte plein écran, panneau glissant du bas (aperçu, voie touchée, autour de moi, fiche), bascule
// Carte / Liste, filtres dans une feuille. Au bureau, rien ne change : cet écran n'est jamais affiché.
// - Les données, l'état, les filtres et les avis sont ceux de la page (app.mjs) : les filtres de l'écran terrain écrivent
//   dans les champs de la page, qui restent la seule source ; la carte Leaflet est la même, déplacée ici.
// - « Me localiser » : navigator.geolocation, sur un geste seulement ; la position reste en mémoire dans cet onglet, n'est
//   ni enregistrée ni envoyée (aucun appel réseau ne la porte), et sert seulement aux distances calculées ici.
// - Une seule question en bas de fiche (« Sur place, c'est juste ? ») ; le détail champ par champ reste au bureau.
// Toute valeur venue des données passe par esc() avant d'entrer dans le HTML.
import { voiesProches, arretesAutour, distanceLisible, trier, TRIS, IDS_TRIS, periode, compterFiltres, RAYON_AUTOUR_M } from './terrain-calcul.mjs';
import { ecrireAdresse, IDS_NATURES, acteLu } from './affichage.mjs';
import { estDialog, mesuresDites, numeroDit, numeroSeul, MENTION } from './dialog.mjs';

const $ = s => document.querySelector(s);
const CLE_VUE = 'infrabox-arretes-vue';                     // « bureau » : page complète demandée au téléphone (onglet)
const CLE_COMMUNE = 'infrabox-arretes-derniere-commune';    // dernière commune choisie à l'écran terrain
const TOLERANCE_PX = 22;                                    // toucher une voie : à 22 px près
const PAR_PAGE = 100;

const lireSession = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ecrireSession = (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* fermé */ } };

export function creerTerrain(api) {
  const { esc, fr, nb, pastilleEtat, pastilleFiab, lienPage, lienSur, htmlSignal, nomVoie, aujourdhui, RANG, COULEURS, NATURE, NATURES, ETATS } = api.h;
  const MQ = matchMedia('(max-width: 1023.98px)');
  const vue = $('#t-vue'), panneau = $('#t-panneau'), tete = $('#t-panneau-tete'), corps = $('#t-panneau-corps');
  let actif = false;
  let mode = 'carte';                 // carte | liste
  let base = { vue: 'apercu' };       // apercu | commune | voie (cles) | autour (attente, erreur)
  let ficheId = null;                 // fiche ouverte (par-dessus base)
  let hauteur = 'apercu', hauteurAvantFiche = null;
  let POSITION = null, COUCHE_POSITION = null;   // en mémoire seulement
  let tri = 'recents', limite = PAR_PAGE, filtresConstruits = null;

  // ------------------------------------------------------------------------------------------------------------
  // Bascule bureau / terrain
  // ------------------------------------------------------------------------------------------------------------
  const voulu = () => MQ.matches && lireSession(CLE_VUE) !== 'bureau';
  function appliquer() {
    const on = voulu();
    document.documentElement.classList.toggle('ib-bureau-force', MQ.matches && !on);
    if (on === actif) return;
    actif = on;
    document.documentElement.classList.toggle('ib-terrain', on);
    const carte = $('#carte');
    if (carte) { if (on) $('#t-carte-place').appendChild(carte); else $('#fiche').before(carte); }
    const m = api.carte();
    if (m) { m.invalidateSize(); api.rendreCarte(false); }
    if (on) { if (!api.doc()) montrerBase({ vue: 'commune' }, 'moitie'); rafraichir(); }
  }
  MQ.addEventListener('change', appliquer);
  $('#t-b-bureau').addEventListener('click', () => { window.InfraBoxMobile?.fermerFeuille(); ecrireSession(CLE_VUE, 'bureau'); appliquer(); scrollTo(0, 0); });
  $('#b-retour-terrain').addEventListener('click', () => { ecrireSession(CLE_VUE, null); appliquer(); });

  // ------------------------------------------------------------------------------------------------------------
  // Hauteur du panneau : aperçu, moitié, plein ; poignée (toucher = hauteur suivante, glisser = suivre le doigt)
  // ------------------------------------------------------------------------------------------------------------
  const HAUTEURS = ['apercu', 'moitie', 'plein'];
  function poserHauteur(h) {
    hauteur = h;
    vue.dataset.hauteur = h;
    $('#t-poignee').setAttribute('aria-label', h === 'plein' ? 'Réduire le panneau' : 'Agrandir le panneau');
    setTimeout(() => api.carte()?.invalidateSize(), 260);
  }
  const poignee = $('#t-poignee');
  let glisse = null, ignorerClic = false;
  poignee.addEventListener('pointerdown', e => {
    glisse = { y0: e.clientY, h0: panneau.getBoundingClientRect().height, bouge: false };
    try { poignee.setPointerCapture(e.pointerId); } catch { /* rien */ }
  });
  poignee.addEventListener('pointermove', e => {
    if (!glisse) return;
    const dy = e.clientY - glisse.y0;
    if (Math.abs(dy) > 8) glisse.bouge = true;
    if (glisse.bouge) { panneau.classList.add('t-glisse'); panneau.style.height = `${Math.max(64, Math.min(vue.clientHeight, glisse.h0 - dy))}px`; }
  });
  const finGlisse = e => {
    if (!glisse) return;
    const g = glisse; glisse = null;
    panneau.classList.remove('t-glisse');
    if (!g.bouge) { panneau.style.height = ''; return; }
    ignorerClic = true; setTimeout(() => { ignorerClic = false; }, 400);
    const h = g.h0 - (e.clientY - g.y0), H = vue.clientHeight;
    panneau.style.height = '';
    poserHauteur(h < H * 0.3 ? 'apercu' : h < H * 0.78 ? 'moitie' : 'plein');
  };
  poignee.addEventListener('pointerup', finGlisse);
  poignee.addEventListener('pointercancel', () => { glisse = null; panneau.classList.remove('t-glisse'); panneau.style.height = ''; });
  poignee.addEventListener('click', () => { if (ignorerClic) return; poserHauteur(HAUTEURS[(HAUTEURS.indexOf(hauteur) + 1) % 3]); });

  // ------------------------------------------------------------------------------------------------------------
  // Carte / Liste
  // ------------------------------------------------------------------------------------------------------------
  function poserMode(m) {
    mode = m;
    vue.dataset.mode = m;
    for (const b of document.querySelectorAll('[data-t-mode]')) b.setAttribute('aria-pressed', String(b.dataset.tMode === m));
    if (m === 'liste') { limite = PAR_PAGE; rendreListe(); $('#t-liste').scrollTop = 0; }
    else setTimeout(() => api.carte()?.invalidateSize(), 50);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-t-mode]');
    if (b) poserMode(b.dataset.tMode);
    const f = e.target.closest('[data-t-fiche]');
    if (f) { e.preventDefault(); api.montrerFiche(f.dataset.tFiche, mode === 'carte'); }
  });

  // ------------------------------------------------------------------------------------------------------------
  // Recherche, puces rapides, feuille des filtres : tout écrit dans les champs de la page (une seule source)
  // ------------------------------------------------------------------------------------------------------------
  const champPage = id => $(id);
  function changer(id, valeur) {
    const el = champPage(id);
    if (el.type === 'checkbox') el.checked = !!valeur; else el.value = valeur;
    el.dispatchEvent(new Event(el.id === 'f-texte' ? 'input' : 'change'));
  }
  // Nombre d'arrêtés de voirie affichés si le champ `id` valait `valeur` (les autres filtres restant tels quels).
  function compterSi(id, valeur) {
    const el = champPage(id), avant = el.value;
    el.value = valeur;
    try { return api.filtrés().filter(a => a.voirie !== false).length; } finally { el.value = avant; }
  }
  // Recherche : la carte se recadre d'elle-même sur les voies trouvées, une fois la frappe arrêtée (le clavier du
  // téléphone n'a pas toujours de touche Entrée visible).
  let minuterieCadrage = null;
  $('#t-texte').addEventListener('input', e => {
    changer('#f-texte', e.target.value);
    clearTimeout(minuterieCadrage);
    if (e.target.value.trim().length >= 3) minuterieCadrage = setTimeout(() => { if (mode === 'carte') cadrerSurAffiches(); }, 700);
  });
  $('#t-texte').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); e.target.blur();
    clearTimeout(minuterieCadrage);
    if (mode === 'carte') cadrerSurAffiches();
  });

  const PUCES = [
    { id: '#f-signal', valeur: 'oui', libelle: 'À vérifier', couleur: null, aide: 'avec au moins un signalement' },
    { id: '#f-etat', valeur: () => ETATS.VIVANT },
    { id: '#f-etat', valeur: () => ETATS.ECHU_PRESUME },
    { id: '#f-etat', valeur: () => ETATS.INCONNU },
    { id: '#f-etat', valeur: () => ETATS.ECHU },
    { id: '#f-type', valeur: 'temporaire', libelle: 'Temporaires' },
  ];
  function rendrePuces() {
    $('#t-puces').innerHTML = PUCES.map((p, i) => {
      const v = typeof p.valeur === 'function' ? p.valeur() : p.valeur;
      if (v === ETATS.ECHU_PRESUME && api.vueDialog()) return '';          // les dates de DiaLog sont saisies : rien à confirmer
      const on = champPage(p.id).value === v;
      // vue DiaLog : les échus au relevé pas encore chargés comptent dans la puce « échu constaté » (choisie, elle les charge)
      const n = compterSi(p.id, v) + (p.id === '#f-etat' && v === ETATS.ECHU ? api.echusNonCharges() : 0);
      const pastille = p.id === '#f-etat' ? `<i style="background:${COULEURS[v]}" aria-hidden="true"></i>` : '';
      return `<button type="button" class="ib-puce t-puce" data-t-puce="${i}" aria-pressed="${on}"${p.aide ? ` aria-label="${esc(`${p.libelle} : ${n} ${p.aide}`)}"` : ''}>${pastille}${esc(p.libelle || api.nomEtat(v).replace(/ au \d.*$| ou sans date de fin$/, ''))} <span class="n">${nb(n)}</span></button>`;
    }).join('');
  }
  $('#t-puces').addEventListener('click', e => {
    const b = e.target.closest('[data-t-puce]');
    if (!b) return;
    const p = PUCES[+b.dataset.tPuce], v = typeof p.valeur === 'function' ? p.valeur() : p.valeur;
    changer(p.id, champPage(p.id).value === v ? '' : v);
  });

  // Feuille des filtres : construite à chaque commune, mise à jour à chaque changement.
  const GROUPES = [
    { id: '#f-etat', titre: 'État', options: () => [ETATS.VIVANT, ...(api.vueDialog() ? [] : [ETATS.ECHU_PRESUME]), ETATS.INCONNU, ETATS.ECHU].map(v => [v, api.nomEtat(v)]) },
    { id: '#f-type', titre: 'Type', options: () => [['permanent', 'Permanent'], ['temporaire', 'Temporaire'], ['inconnu', 'Type inconnu']] },
    { id: '#f-signal', titre: 'Signalements', options: () => [['oui', 'Avec au moins un signalement'], ['R2', 'Cités comme abrogés, encore publiés'], ['R1', 'Temporaires dont la fin est dépassée']] },
  ];
  function construireFiltres() {
    const doc = api.doc();
    if (!doc || filtresConstruits === doc) return;
    filtresConstruits = doc;
    const presentes = new Set(api.eval().arretes.map(a => a.nature));
    const opts = id => [...champPage(id).options].map(o => `<option value="${esc(o.value)}">${esc(o.textContent)}</option>`).join('');
    $('#t-filtres-corps').innerHTML = `
      <fieldset class="t-groupe"><legend>Nature des arrêtés</legend>
        <div class="t-puces-filtre">${NATURES.filter(n => presentes.has(n.id)).map(n => `<button type="button" class="ib-puce t-puce" data-t-nature="${esc(n.id)}" aria-pressed="false" title="${esc(n.aide)}">${esc(n.libelle)} <span class="n"></span></button>`).join('')}</div>
        <div class="t-ligne-boutons"><button type="button" class="t-lien" data-t-natures="toutes">Toutes</button><button type="button" class="t-lien" data-t-natures="aucune">Aucune</button></div>
        <p class="t-note">Une seule nature par arrêté, d'après ses mesures lues et son type : un rangement pour y voir clair, pas une qualification de l'acte. Gardé dans l'adresse de la page.</p>
      </fieldset>
      ${GROUPES.map((g, i) => `<fieldset class="t-groupe"><legend>${esc(g.titre)}</legend><div class="t-puces-filtre">${g.options().map(([v, l]) => `<button type="button" class="ib-puce t-puce" data-t-groupe="${i}" data-valeur="${esc(v)}" aria-pressed="false">${esc(l)} <span class="n"></span></button>`).join('')}</div></fieldset>`).join('')}
      <div class="t-groupe t-champs">
        ${champPage('#f-org').options.length > 2 ? `<label>Publié par <select data-t-champ="#f-org">${opts('#f-org')}</select></label>` : ''}
        <label>Mesure <select data-t-champ="#f-mesure">${opts('#f-mesure')}</select></label>
        ${api.vueDialog() ? '' : `<label>Fiabilité de la lecture <select data-t-champ="#f-fiab">${opts('#f-fiab')}</select></label>`}
        <label>${api.vueDialog() ? 'Commence entre le' : 'Pris ou publié du'} <input type="date" data-t-champ="#f-du"></label>
        <label>${api.vueDialog() ? 'et le' : 'au'} <input type="date" data-t-champ="#f-au"></label>
        ${api.vueDialog() ? '' : '<label class="t-case"><input type="checkbox" data-t-champ="#f-hors-voirie"> Montrer aussi les arrêtés présumés hors voirie</label>'}
        ${api.vueDialog() ? '<label class="t-case"><input type="checkbox" data-t-champ="#f-echus"> Montrer aussi les arrêtés échus (masqués par défaut : DiaLog garde tout l’historique)</label>' : ''}
      </div>`;
  }
  $('#t-filtres-corps').addEventListener('click', e => {
    const n = e.target.closest('[data-t-nature]');
    if (n) {
      const s = new Set(api.natures.lire());
      if (s.has(n.dataset.tNature)) s.delete(n.dataset.tNature); else s.add(n.dataset.tNature);
      api.natures.ecrire(s); return;
    }
    const t = e.target.closest('[data-t-natures]');
    if (t) { api.natures.ecrire(t.dataset.tNatures === 'toutes' ? new Set(IDS_NATURES) : new Set()); return; }
    const g = e.target.closest('[data-t-groupe]');
    if (g) { const id = GROUPES[+g.dataset.tGroupe].id; changer(id, champPage(id).value === g.dataset.valeur ? '' : g.dataset.valeur); }
  });
  $('#t-filtres-corps').addEventListener('change', e => {
    const c = e.target.closest('[data-t-champ]');
    if (c) changer(c.dataset.tChamp, c.type === 'checkbox' ? c.checked : c.value);
  });
  $('#t-b-effacer').addEventListener('click', () => {
    for (const id of ['#f-etat', '#f-type', '#f-org', '#f-mesure', '#f-fiab', '#f-du', '#f-au', '#f-signal', '#f-texte']) champPage(id).value = '';
    champPage('#f-hors-voirie').checked = false;
    champPage('#f-echus').checked = false;
    $('#t-texte').value = '';
    api.natures.ecrire(new Set(IDS_NATURES));       // un seul rendu
  });
  function majFiltres() {
    const eval_ = api.eval();
    if (!eval_) return;
    construireFiltres();
    const choisies = api.natures.lire();
    const baseNat = eval_.arretes.filter(api.filtresListe);
    for (const b of document.querySelectorAll('[data-t-nature]')) {
      b.setAttribute('aria-pressed', String(choisies.has(b.dataset.tNature)));
      b.querySelector('.n').textContent = nb(baseNat.filter(a => a.nature === b.dataset.tNature).length);
    }
    for (const b of document.querySelectorAll('[data-t-groupe]')) {
      const id = GROUPES[+b.dataset.tGroupe].id;
      b.setAttribute('aria-pressed', String(champPage(id).value === b.dataset.valeur));
      b.querySelector('.n').textContent = nb(compterSi(id, b.dataset.valeur));
    }
    for (const c of document.querySelectorAll('[data-t-champ]')) {
      const src = champPage(c.dataset.tChamp);
      if (c.type === 'checkbox') c.checked = src.checked; else if (document.activeElement !== c) c.value = src.value;
    }
    const n = actifsFiltres();
    const badge = $('#t-n-filtres');
    badge.hidden = !n; badge.textContent = n;
    $('#t-b-filtres').setAttribute('aria-label', n ? `Filtres (${n} actif${n > 1 ? 's' : ''})` : 'Filtres');
    const vus = api.filtrés().filter(a => a.voirie !== false).length;
    $('#t-b-voir').textContent = `Voir ${vus.toLocaleString('fr-FR')} arrêté${vus > 1 ? 's' : ''}`;
    if (document.activeElement !== $('#t-texte')) $('#t-texte').value = champPage('#f-texte').value;
  }
  function actifsFiltres() {
    const v = id => champPage(id).value;
    const presentes = new Set(api.eval().arretes.map(a => a.nature));
    const choisies = api.natures.lire();
    return compterFiltres({ naturesReduites: [...presentes].some(id => !choisies.has(id)), etat: v('#f-etat'), type: v('#f-type'), mesure: v('#f-mesure'),
      fiab: v('#f-fiab'), du: v('#f-du'), au: v('#f-au'), signal: v('#f-signal'), texte: v('#f-texte'), horsVoirie: champPage('#f-hors-voirie').checked,
      echus: api.vueDialog() && champPage('#f-echus').checked, organisation: v('#f-org') });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Fiches courtes (liste, voie, autour de moi)
  // ------------------------------------------------------------------------------------------------------------
  function voiesCourtes(a, max = 3) {
    let l = [...new Set((a.voies || []).map(v => nomVoie(v.cle)))];           // une rue en plusieurs tracés n'est dite qu'une fois
    const q = (champPage('#f-texte').value || '').trim().toLowerCase();       // la rue cherchée d'abord
    if (q) l = [...l.filter(n => n.toLowerCase().includes(q)), ...l.filter(n => !n.toLowerCase().includes(q))];
    return l.length ? esc(l.slice(0, max).join(', ')) + (l.length > max ? ` <span class="t-gris">+ ${nb(l.length - max)} voie${l.length - max > 1 ? 's' : ''}</span>` : '') : '<span class="t-gris">voie non lue</span>';
  }
  function carteArrete(a, distance = null) {
    const p = periode(a, aujourdhui());
    const quand = p ? `${p.texte}${p.reste ? ` (${p.reste})` : ''}` : (a.date || a.date_publication) ? `pris ou publié le ${fr(a.date || a.date_publication)}` : 'date non lue';
    const sig = api.eval().parArrete.get(a.id) || [];
    const regles = [...new Set(sig.map(s => s.regle))];
    return `<button type="button" class="t-arrete" data-t-fiche="${esc(a.id)}">
      <span class="t-l1"><span class="t-num">${esc(numeroDit(a))}</span>${pastilleEtat(a)}</span>
      <span class="t-l2">${voiesCourtes(a)}</span>
      <span class="t-l3">${estDialog(a) ? `${esc(mesuresDites(a).slice(0, 2).map(m => m.texte).join('. ') || 'Mesure non précisée')}${mesuresDites(a).length > 2 ? '…' : ''} · ${esc(quand)}` : `${esc(NATURE[a.nature]?.court || '')} · ${esc(a.type)} · ${esc(quand)}`}</span>
      <span class="t-l4">${estDialog(a) ? (api.doc().reseau ? '' : `<span class="t-gris">${esc(a.organisation || '')}</span>`) : pastilleFiab(a.fiab)}${distance !== null ? ` <strong class="t-distance">${esc(distanceLisible(distance))}</strong>` : ''}</span>
      ${regles.length ? `<span class="t-signaux">${regles.slice(0, 3).map(r => `<span class="t-signal ${esc(r)}">${esc(api.h.REGLES[r]?.titre || '')}</span>`).join('')}${regles.length > 3 ? `<span class="t-signal">+ ${nb(regles.length - 3)}</span>` : ''}</span>` : ''}
    </button>`;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Liste en fiches (A3)
  // ------------------------------------------------------------------------------------------------------------
  $('#t-tri').innerHTML = TRIS.map(t => `<option value="${esc(t.id)}">${esc(t.libelle)}</option>`).join('');
  $('#t-tri').addEventListener('change', e => { tri = IDS_TRIS.includes(e.target.value) ? e.target.value : 'recents'; limite = PAR_PAGE; rendreListe(); });
  function distancesArretes() {
    if (!POSITION) return new Map();
    const dv = voiesProches(api.doc().voies, POSITION, Infinity);
    return new Map(api.eval().arretes.map(a => [a.id, Math.min(Infinity, ...(a.voies || []).map(v => dv.get(v.cle) ?? Infinity))]));
  }
  function rendreListe() {
    const eval_ = api.eval();
    if (!eval_ || mode !== 'liste') return;
    const optDist = $('#t-tri option[value=distance]');
    optDist.disabled = !POSITION;
    optDist.textContent = POSITION ? 'Les plus proches d’abord' : 'Les plus proches d’abord (après « Autour de moi »)';
    if (tri === 'distance' && !POSITION) tri = 'recents';
    $('#t-tri').value = tri;
    const dist = tri === 'distance' || POSITION ? distancesArretes() : new Map();
    const l = trier(api.filtrés(), tri, { rangEtat: RANG, distances: dist });
    const tous = eval_.arretes.filter(a => a.voirie !== false).length;
    $('#t-liste-compte').innerHTML = `<b>${nb(l.length)}</b> arrêté${l.length > 1 ? 's' : ''} affiché${l.length > 1 ? 's' : ''} sur ${nb(tous)}`;
    $('#t-liste-fiches').innerHTML = (l.length ? l.slice(0, limite).map(a => carteArrete(a, dist.has(a.id) && Number.isFinite(dist.get(a.id)) ? dist.get(a.id) : null)).join('')
      : `<p class="t-vide">Aucun arrêté avec ces filtres. <button type="button" class="t-lien" data-ib-ouvre="t-feuille-filtres">Voir les filtres</button></p>`)
      + (l.length > limite ? `<button type="button" class="ib-bouton ib-secondaire t-plus" id="t-b-plus-liste">Afficher ${nb(Math.min(PAR_PAGE, l.length - limite))} de plus (${nb(l.length - limite)} restants)</button>` : '')
      + `<p class="t-mention">Aide à la décision, à vérifier : seule l'autorité compétente peut abroger ou modifier un arrêté ; seul l'arrêté fait foi.</p>`;
  }
  $('#t-liste-fiches').addEventListener('click', e => { if (e.target.closest('#t-b-plus-liste')) { limite += PAR_PAGE; rendreListe(); } });

  // ------------------------------------------------------------------------------------------------------------
  // Panneau : aperçu, commune, voie touchée, autour de moi ; fiche par-dessus
  // ------------------------------------------------------------------------------------------------------------
  function montrerBase(b, h) {
    base = b;
    if (ficheId) { api.fermerFiche(); return void (h && poserHauteur(h)); }   // fermerFiche() rappelle ficheFermee()
    rendrePanneau();
    if (h) poserHauteur(h);
    corps.scrollTop = 0;
  }
  const boutonFermer = (libelle = 'Fermer') => `<button type="button" class="t-fermer" data-t-base="apercu" aria-label="${esc(libelle)}">
    <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  tete.addEventListener('click', e => { if (e.target.closest('[data-t-base]')) montrerBase({ vue: 'apercu' }, 'apercu'); if (e.target.closest('[data-t-retour]')) api.fermerFiche(); });
  corps.addEventListener('click', e => {
    if (e.target.closest('[data-t-autour]')) localiser();
    if (e.target.closest('[data-t-a-verifier]')) changer('#f-signal', champPage('#f-signal').value === 'oui' ? '' : 'oui');
    const av = e.target.closest('[data-t-avis]');
    if (av) avisSurPlace(av.dataset.tAvis);
    if (e.target.closest('[data-t-partager]')) partager();
  });

  function rendrePanneau() {
    if (ficheId) return rendreFiche();
    const doc = api.doc(), eval_ = api.eval();
    if (base.vue === 'commune' || !doc || !eval_) {
      const vide = api.vide();
      tete.innerHTML = `<h2 id="t-panneau-titre">${manque ? 'Aucun arrêté trouvé' : 'Choisissez la commune ou le service'}</h2>`;
      if (manque) corps.innerHTML = `${vide || api.message()}<div data-t-chercher="1">${htmlRecherche('t-chercher-panneau')}</div>`;
      else if (!corps.querySelector('[data-t-q]')) corps.innerHTML = `<div data-t-chercher="1">${htmlRecherche('t-chercher-panneau')}</div>`;
      return;
    }
    if (base.vue === 'voie') return rendreVoie();
    if (base.vue === 'autour') return rendreAutour();
    // Aperçu
    const tous = eval_.arretes.filter(a => a.voirie !== false);
    const vus = api.filtrés().filter(a => a.voirie !== false);
    const aVerifier = tous.filter(a => a.nsig).length;
    const signalOn = champPage('#f-signal').value === 'oui';
    // Rien que des échus (une organisation sur trois dans DiaLog) : le titre le dit, sinon « 1 arrêté » se lit comme un arrêté qui vaut.
    const passes = api.vueDialog() && vus.length > 0 && vus.every(a => a.etat === ETATS.ECHU), s_ = vus.length > 1 ? 's' : '';
    tete.innerHTML = `<h2 id="t-panneau-titre"><b>${nb(vus.length)}</b> arrêté${s_} ${passes ? `échu${s_}${tous.every(a => a.etat === ETATS.ECHU) ? ', aucun en vigueur' : ''}` : 'de voirie'}${vus.length < tous.length ? ` <span class="t-gris">sur ${nb(tous.length)}</span>` : ''}</h2>`;
    // Recherche en cours : les arrêtés trouvés sont listés tout de suite dans le panneau (20 au plus, la suite dans « Liste »).
    const texte = (champPage('#f-texte').value || '').trim();
    if (texte) {
      const l = trier(vus, 'recents', { rangEtat: RANG, distances: new Map() });
      corps.innerHTML = `
        <p class="t-mention-courte"><strong>Aide à la décision, à vérifier</strong> : seul l'arrêté fait foi. <button type="button" class="t-lien" data-ib-ouvre="t-feuille-options">Détails</button></p>
        ${l.length ? l.slice(0, 20).map(a => carteArrete(a)).join('') : `<p class="t-vide">Aucun arrêté ne correspond à « ${esc(texte)} ».</p>`}
        ${l.length > 20 ? `<button type="button" class="ib-bouton ib-secondaire t-plus" data-t-mode="liste">Voir les ${nb(l.length)} dans la liste</button>` : ''}`;
      return;
    }
    const pl = api.planning();                    // une DIR qui publie son planning de fermetures
    corps.innerHTML = `
      <p class="t-mention-courte"><strong>Aide à la décision, à vérifier</strong> : seul l'arrêté fait foi. <button type="button" class="t-lien" data-ib-ouvre="t-feuille-options">Détails</button></p>
      ${pl ? `<p>${pl.n ? `<strong>${nb(pl.n)} fermeture${pl.n > 1 ? 's' : ''} programmée${pl.n > 1 ? 's' : ''}</strong>, en pointillés sur la carte` : 'Aucune fermeture programmée à partir d’aujourd’hui'}, d’après le planning de la DIR relevé le ${fr(pl.releve)}.${pl.url ? ` <a href="${esc(pl.url)}" target="_blank" rel="noopener">Le planning à jour, chez la DIR</a>` : ''}</p>` : ''}
      <div class="t-actions-apercu">
        <button type="button" class="ib-bouton ib-secondaire" data-t-a-verifier aria-pressed="${signalOn}">${nb(aVerifier)} à vérifier</button>
        <button type="button" class="ib-bouton ib-secondaire" data-t-autour>Autour de moi</button>
      </div>
      <p class="t-note">Touchez une voie sur la carte pour voir ses arrêtés, ou « Autour de moi » : les arrêtés des voies à moins de ${RAYON_AUTOUR_M} m.
        Les arrêtés sans voie placée ne sont pas sur la carte : voir la liste.</p>
      <p class="t-note">${esc(doc.commune.nom)} : relevé du ${fr(doc.releve.date)}. ${esc(doc.releve.perimetre || '')}${api.vueDialog() ? `. ${esc(MENTION)}` : ''}</p>
      <p class="t-note"><button type="button" class="t-lien" data-ib-ouvre="t-feuille-options">Ce que le module n'a pas pu voir, exports, page complète</button></p>`;
  }
  // Un champ, ce qui lui répond, et une phrase : le même dans le panneau et dans la feuille « Commune ou service ».
  function htmlRecherche(id) {
    if (!api.index()) return '<p class="t-note">Chargement…</p>';
    return `<label class="t-chercher" for="${id}">Commune, code postal, métropole, département…
        <input id="${id}" type="search" data-t-q autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="Ex. : Melun, 29200"></label>
      <div class="t-communes" data-t-resultats role="group" aria-label="Communes et services trouvés" aria-live="polite"></div>
      <p class="t-note">${api.phraseIndex()}</p>`;
  }
  let minuterieRecherche = null, trouves = [];
  document.addEventListener('input', e => {
    const q = e.target.closest?.('[data-t-q]');
    if (!q) return;
    clearTimeout(minuterieRecherche);
    minuterieRecherche = setTimeout(async () => {
      const t = q.value.trim(), zone = q.closest('[data-t-chercher]')?.querySelector('[data-t-resultats]');
      if (!zone) return;
      if (t.length < 2) { zone.innerHTML = ''; return; }
      const l = await api.proposer(t);
      if (q.value.trim() !== t) return;
      trouves = l;
      zone.innerHTML = l.map((c, i) => `<button type="button" class="t-commune" data-t-choix="${i}"><b>${esc(c.nom)}</b><span>${esc(c.detail)}</span></button>`).join('') || `<p class="t-note">Aucun nom ne correspond à « ${esc(t)} ».</p>`;
    }, 250);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.closest?.('[data-t-q]')) return;
    e.preventDefault();
    e.target.closest('[data-t-chercher]')?.querySelector('[data-t-choix]')?.click();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-t-choix]');
    if (b && trouves[+b.dataset.tChoix]) { document.activeElement?.blur?.(); window.InfraBoxMobile?.fermerFeuille(); base = { vue: 'apercu' }; api.choisir(trouves[+b.dataset.tChoix]); }
    else if (actif && e.target.closest('[data-ouvre-commune], [data-ouvre-reseau]')) { window.InfraBoxMobile?.fermerFeuille(); base = { vue: 'apercu' }; }
  });
  // La page n'a rien trouvé pour ce choix : le dire dans le panneau, avec de quoi chercher autre chose.
  let manque = false;
  function sansDonnees(nom) {
    if (ficheId) ficheFermee();
    manque = true;
    base = { vue: 'commune' };
    if (!actif) return;
    $('#t-sous-titre').textContent = nom || 'Choisissez une commune ou un service';
    $('#t-puces').innerHTML = '';
    if (mode === 'liste') poserMode('carte');
    api.carte() && api.viderCarte();
    remplirFeuille();
    rendrePanneau();
    poserHauteur('moitie');
  }
  function remplirFeuille() {
    const d = $('#t-communes');
    if (!d.querySelector('[data-t-q]')) d.innerHTML = `<div data-t-chercher="1">${htmlRecherche('t-chercher-feuille')}</div>`;
    else { d.querySelector('[data-t-q]').value = ''; d.querySelector('[data-t-resultats]').innerHTML = ''; }
  }
  function parVoieAffichee() {
    const m = new Map();
    for (const a of api.filtrés()) for (const v of a.voies || []) {
      if (!api.doc().voies?.[v.cle]?.geom) continue;
      if (!m.has(v.cle)) m.set(v.cle, []);
      m.get(v.cle).push(a);
    }
    return m;
  }
  const ordreVoie = (x, y) => RANG[x.etat] - RANG[y.etat] || String(y.date || '').localeCompare(String(x.date || ''));
  function rendreVoie() {
    const pv = parVoieAffichee();
    const cles = (base.cles || []).filter(k => pv.has(k));
    if (!cles.length) { base = { vue: 'apercu' }; return rendrePanneau(); }
    const doc = api.doc();
    const titre = cles.length === 1 ? esc(doc.voies[cles[0]].nom) : `${nb(cles.length)} voies à cet endroit`;
    const n = new Set(cles.flatMap(k => pv.get(k).map(a => a.id))).size;
    tete.innerHTML = `<h2 id="t-panneau-titre">${titre} <span class="t-gris">· ${nb(n)} arrêté${n > 1 ? 's' : ''}</span></h2>${boutonFermer('Fermer la voie')}`;
    corps.innerHTML = cles.map(k => `${cles.length > 1 ? `<h3 class="t-voie">${esc(doc.voies[k].nom)} <span class="t-gris">(${nb(pv.get(k).length)})</span></h3>` : ''}
      ${[...pv.get(k)].sort(ordreVoie).map(a => carteArrete(a)).join('')}`).join('')
      + `<p class="t-note">La couleur de la voie est celle de son arrêté le plus actuel. La place exacte d'une mesure est dans l'acte.</p>`;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Me localiser, arrêtés autour de moi (A4, T7) : sur un geste seulement ; position en mémoire, jamais envoyée
  // ------------------------------------------------------------------------------------------------------------
  function localiser() {
    if (!api.doc()) { montrerBase({ vue: 'commune' }, 'moitie'); annoncer('Choisissez d’abord la commune ou le service.'); return; }
    if (mode !== 'carte') poserMode('carte');
    if (!('geolocation' in navigator)) { montrerBase({ vue: 'autour', erreur: 'absente' }, 'moitie'); return; }
    montrerBase({ vue: 'autour', attente: true }, 'moitie');
    navigator.geolocation.getCurrentPosition(p => {
      POSITION = { lat: p.coords.latitude, lon: p.coords.longitude, precision: Math.round(p.coords.accuracy || 0) };
      api.chargerAutour?.(POSITION);   // réseau découpé : tracés exacts autour de la position (la liste se refait à leur arrivée)
      dessinerPosition();
      if (base.vue === 'autour') { base = { vue: 'autour' }; rendrePanneau(); }
      cadrerSurPosition();
      const n = arretesAutour(api.filtrés(), voiesProches(api.doc().voies, POSITION, RAYON_AUTOUR_M)).length;
      annoncer(`${n} arrêté${n > 1 ? 's' : ''} sur les voies à moins de ${RAYON_AUTOUR_M} m.`);
    }, err => {
      if (base.vue === 'autour') { base = { vue: 'autour', erreur: err.code === 1 ? 'refus' : err.code === 3 ? 'delai' : 'indisponible' }; rendrePanneau(); }
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
  }
  $('#t-b-autour').addEventListener('click', localiser);
  const ERREURS = {
    absente: 'Ce navigateur ne donne pas la position.',
    refus: 'La localisation est refusée pour ce site. Autorisez-la dans les réglages du navigateur, ou cherchez une rue.',
    delai: 'La position n’est pas arrivée à temps (souvent à l’intérieur d’un bâtiment). Réessayez à découvert, ou cherchez une rue.',
    indisponible: 'La position est indisponible pour le moment. Réessayez, ou cherchez une rue.',
  };
  function rendreAutour() {
    tete.innerHTML = `<h2 id="t-panneau-titre">Autour de vous <span class="t-gris">· ${RAYON_AUTOUR_M} m</span></h2>${boutonFermer('Fermer « Autour de moi »')}`;
    const vie = '<p class="t-note">Votre position reste sur ce téléphone : elle n’est ni enregistrée ni envoyée.</p>';
    if (base.attente) { corps.innerHTML = `<p class="t-note" aria-busy="true">Recherche de votre position…</p>${vie}`; return; }
    if (base.erreur || !POSITION) { corps.innerHTML = `<p class="ch-encadre ch-a-verifier">${esc(ERREURS[base.erreur] || ERREURS.indisponible)}</p>
      <button type="button" class="ib-bouton ib-secondaire" data-t-autour>Réessayer</button>${vie}`; return; }
    const dv = voiesProches(api.doc().voies, POSITION, RAYON_AUTOUR_M);
    const l = arretesAutour(api.filtrés(), dv);
    const filtres = actifsFiltres();
    const imprecis = POSITION.precision > RAYON_AUTOUR_M
      ? `<p class="ch-encadre ch-a-verifier">Position imprécise (à ${nb(POSITION.precision)} m près) : la liste peut citer des voies plus loin ou en manquer.</p>` : '';
    corps.innerHTML = `${imprecis}<p class="t-note">Position à ${nb(POSITION.precision)} m près · ${nb(dv.size)} voie${dv.size > 1 ? 's' : ''} placée${dv.size > 1 ? 's' : ''} à moins de ${RAYON_AUTOUR_M} m${filtres ? ` · <button type="button" class="t-lien" data-ib-ouvre="t-feuille-filtres">${nb(filtres)} filtre${filtres > 1 ? 's' : ''} actif${filtres > 1 ? 's' : ''}</button>` : ''}</p>
      ${l.length ? l.map(x => carteArrete(x.a, x.distance)).join('')
        : `<p class="t-vide">Aucun arrêté affiché sur les voies à moins de ${RAYON_AUTOUR_M} m${dv.size ? '' : ` : vous êtes peut-être hors de ${esc(api.doc().commune.nom)}, ou loin des voies placées`}.</p>`}
      <p class="t-note">Distance à la ligne de la voie citée, pas au lieu exact de la mesure (n° de maison non publiés : voir l'acte). Les arrêtés sans voie placée n'y sont pas.</p>
      <button type="button" class="ib-bouton ib-secondaire" data-t-autour>Me relocaliser</button>${vie}`;
  }
  function dessinerPosition() {
    const L = window.L, m = api.carte();
    if (!L || !m || !POSITION) return;
    if (COUCHE_POSITION) m.removeLayer(COUCHE_POSITION);
    const ll = [POSITION.lat, POSITION.lon];
    COUCHE_POSITION = L.layerGroup([
      L.circle(ll, { radius: RAYON_AUTOUR_M, color: '#0369a1', weight: 2, dashArray: '6 6', fill: false, interactive: false }),
      L.circle(ll, { radius: Math.max(5, POSITION.precision), color: '#0284c7', weight: 0, fillOpacity: 0.12, interactive: false }),
      L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#0284c7', fillOpacity: 1, interactive: false }),
    ]).addTo(m);
  }
  function cadrerSurPosition() {
    const L = window.L, m = api.carte();
    if (!L || !m || !POSITION) return;
    m.invalidateSize();
    m.fitBounds(L.latLng(POSITION.lat, POSITION.lon).toBounds(RAYON_AUTOUR_M * 2.2), marges());
  }
  function cadrerSurAffiches() {
    const L = window.L, m = api.carte(), doc = api.doc();
    if (!L || !m || !doc) return;
    // Recherche par nom de rue : cadrer sur la rue cherchée, pas sur toutes les voies des arrêtés trouvés
    // (un arrêté de marché ou de stationnement peut couvrir toute la commune).
    const q = (champPage('#f-texte').value || '').trim().toLowerCase();
    let cles = [...parVoieAffichee().keys()];
    const cherchees = q ? cles.filter(k => nomVoie(k).toLowerCase().includes(q)) : [];
    if (cherchees.length) cles = cherchees;
    const g = cles.map(k => doc.voies[k]?.geom).filter(Boolean);
    if (!g.length) return;
    const b = L.geoJSON({ type: 'GeometryCollection', geometries: g }).getBounds();
    if (b.isValid()) m.fitBounds(b, { maxZoom: 17, ...marges() });
  }

  // Toucher la carte : les voies affichées à moins de 22 px du doigt (la plus proche d'abord)
  function toucherCarte(e) {
    if (!actif || !api.doc()) return;
    const m = api.carte();
    const p = m.latLngToContainerPoint(e.latlng);
    const tol = m.distance(e.latlng, m.containerPointToLatLng(p.add([TOLERANCE_PX, 0])));
    const pv = parVoieAffichee();
    const proches = voiesProches(api.doc().voies, { lat: e.latlng.lat, lon: e.latlng.lng }, tol, [...pv.keys()]);
    if (!proches.size) { if (hauteur !== 'apercu' && !ficheId) poserHauteur('apercu'); return; }
    montrerBase({ vue: 'voie', cles: [...proches.keys()].slice(0, 6) }, 'moitie');
  }

  // Marges de cadrage : la carte visible est entre le haut (recherche, puces) et le panneau.
  function marges() {
    if (!actif) return {};
    const haut = document.querySelector('.t-haut')?.getBoundingClientRect().height || 0;
    const bas = panneau.getBoundingClientRect().height || 0;
    const h = vue.clientHeight;
    const hb = { apercu: Math.min(bas, 160),   // pendant que le panneau se réduit, sa hauteur mesurée est encore l'ancienne
      moitie: h * 0.55, plein: h * 0.55 }[hauteur] ?? bas;
    return { paddingTopLeft: [16, Math.min(haut + 8, h * 0.35)], paddingBottomRight: [16, Math.min(hb + 8, h * 0.6)] };
  }

  // ------------------------------------------------------------------------------------------------------------
  // Fiche d'un arrêté (A2, A5, A7)
  // ------------------------------------------------------------------------------------------------------------
  function rendreFiche() {
    const eval_ = api.eval(), doc = api.doc();
    const a = eval_?.arretes.find(x => x.id === ficheId);
    if (!a) return;
    const brut = doc.arretes.find(x => x.id === a.id);
    const sig = eval_.parArrete.get(a.id) || [];
    const p = periode(a, aujourdhui());
    const val = (a.valeurs?.vitesse_kmh ? ` (${a.valeurs.vitesse_kmh.join(', ')} km/h)` : '') + (a.valeurs?.tonnage_t ? ` (${a.valeurs.tonnage_t.join(', ')} t)` : '')
      + (a.valeurs?.sens ? ` (sens ${a.valeurs.sens.join(' / ')})` : '');
    const portee = a.portee === 'emplacement' ? 'Mesure ponctuelle, en un point de la voie (le n° de maison n’est pas publié : voir l’acte).'
      : a.portee === 'portion' ? 'Mesure sur une portion de la voie (les n° de maison ne sont pas publiés : voir l’acte).' : '';
    const lien = lienSur(a.lien) ? `<a class="ib-bouton ib-principal t-acte" href="${esc(lienPage(a, 'numero') || lienSur(a.lien))}" target="_blank" rel="noopener">
        <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M9.5 15.5h5M12 13v5"/></svg>${a.lien_page ? 'Ouvrir l’acte officiel (PDF)' : 'Ouvrir la page de publication (chercher le n°)'}</a>`
      : '<p class="ch-encadre ch-a-verifier">Lien vers l’acte non fourni par la source : l’acte se consulte en mairie.</p>';
    const masque = !api.filtres(a) ? '<p class="ch-encadre ch-a-verifier">Cet arrêté est masqué par les filtres : il reste surligné tant que sa fiche est ouverte.</p>' : '';
    const corrige = ch => (brut && brut[ch] !== a[ch] ? ` <span class="t-gris">(relevé : ${esc((ch === 'numero' ? numeroSeul(brut) : brut[ch]) ?? '—')})</span>` : '');
    tete.innerHTML = `<button type="button" class="t-retour" data-t-retour>
        <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>${esc(base.vue === 'voie' ? 'Voie' : base.vue === 'autour' ? 'Autour de moi' : mode === 'liste' ? 'Liste' : 'Carte')}</button>
      <h2 id="t-panneau-titre">Arrêté ${esc(numeroDit(a))}</h2>`;
    if (estDialog(a)) { corps.innerHTML = ficheDialog(a, sig, p, masque); return; }
    corps.innerHTML = `
      <div class="t-fiche">
        <p class="t-etat-ligne">${pastilleEtat(a)} <span class="t-gris">${esc(a.type)} · ${esc(NATURE[a.nature]?.court || '')}</span></p>
        <p class="t-motif">${esc(a.motif)}.${a.voirie === false ? ' <strong>Présumé hors voirie.</strong>' : ''}</p>
        ${masque}
        ${p ? `<div class="t-periode"><b>${esc(p.texte)}</b>${p.reste ? `<span>${esc(p.reste)}</span>` : ''}</div>` : ''}
        <div class="t-actions-fiche">${lien}
          <button type="button" class="ib-bouton ib-secondaire t-partager" data-t-partager aria-label="Partager cet arrêté">
            <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7"/></svg><span>Partager</span></button></div>
        <div class="t-lien-copie" id="t-lien-copie" hidden></div>
        <dl>
          <dt>Mesures</dt><dd>${esc((a.mesures || []).join(', ') || 'non lue')}${esc(val)} ${pastilleFiab(a.fiabilite?.mesure?.niveau)}</dd>
          <dt>Voies</dt><dd>${(a.voies || []).map(v => `${esc(nomVoie(v.cle))} ${pastilleFiab(v.fiabilite)}`).join('<br>') || '—'}${portee ? `<div class="t-gris">${esc(portee)}</div>` : ''}${a.troncons?.length ? `<div class="t-gris">Tronçon : ${esc(a.troncons.join(' ; '))}</div>` : ''}</dd>
          ${a.debut || a.fin ? `<dt>Début et fin</dt><dd>${fr(a.debut)}${corrige('debut')} → ${fr(a.fin)}${corrige('fin')} ${pastilleFiab(a.fiabilite?.fin?.niveau || a.fiabilite?.debut?.niveau)}${a.jours?.length > 1 ? `<div class="t-gris">Jours cités dans l'acte : ${a.jours.map(fr).join(', ')}</div>` : ''}</dd>` : ''}
          <dt>Date de l'acte (signature)</dt><dd>${a.date ? fr(a.date) : 'non trouvée'}${corrige('date')}${a.date_publication ? ` <span class="t-gris">(publication : ${fr(a.date_publication)})</span>` : ''}</dd>
          <dt>Abroge</dt><dd>${a.abroge?.length ? esc(a.abroge.map(x => `n° ${x}`).join(', ')) : 'aucun arrêté cité'}</dd>
          <dt>Lecture</dt><dd>${pastilleFiab(a.fiab)} <span class="t-gris">acte lu ${esc(acteLu(a.lecture))} · source : ${esc(a.source === 'dialog' ? 'DiaLog' : 'site de la commune')} · relevé du ${fr(doc.releve.date)}${doc.reseau ? ' · saisi dans DiaLog ; seul l’arrêté fait foi' : ''}</span></dd>
        </dl>
        <h3>Signalements</h3>
        ${sig.length ? sig.map(htmlSignal).join('') : '<p class="t-note">Aucun signalement pour cet arrêté.</p>'}
        ${blocSurPlace(a)}
        <p class="t-mention"><strong>Aide à la décision, à vérifier.</strong> Seule l'autorité compétente peut abroger ou modifier un arrêté ; seul l'arrêté fait foi.</p>
      </div>`;
  }

  // Un arrêté de DiaLog : mêmes morceaux que la fiche du bureau (app.mjs, corpsDialog). La question « Sur place, c'est juste ? » reste.
  function ficheDialog(a, sig, p, masque) {
    const c = api.corpsDialog(a), acte = lienSur(a.lien), page = lienSur(a.lien_dialog);
    return `<div class="t-fiche">
        <p class="t-etat-ligne">${pastilleEtat(a)}</p>
        ${masque}
        <div class="t-periode"><b>${c.dates}</b>${p?.reste && a.type !== 'permanent' ? `<span>${esc(p.reste)}</span>` : ''}</div>
        <ul class="mesures-dialog">${c.mesures}</ul>
        <div class="t-actions-fiche"><a class="ib-bouton ib-principal t-acte" href="${esc(acte || page || '#')}" target="_blank" rel="noopener">
          <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M9.5 15.5h5M12 13v5"/></svg>${acte ? 'Ouvrir l’arrêté' : 'Voir dans DiaLog'}</a>
          <button type="button" class="ib-bouton ib-secondaire t-partager" data-t-partager aria-label="Partager cet arrêté">
            <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7"/></svg><span>Partager</span></button></div>
        <div class="t-lien-copie" id="t-lien-copie" hidden></div>
        <dl>
          <dt>Voies</dt><dd>${api.listeVoies(c.cles, 20) || '—'}${a.troncons?.length ? `<div class="t-gris">Tronçon : ${esc(a.troncons.join(' ; '))}</div>` : ''}${c.notes.map(n => `<div class="t-gris">${esc(n)}</div>`).join('')}</dd>
          <dt>Publié par</dt><dd>${esc(a.organisation || '—')}</dd>
          <dt>Où le lire</dt><dd>${c.liens}<div class="t-gris">${c.ou}</div></dd>
        </dl>
        ${sig.length ? `<h3>À vérifier</h3>${sig.map(htmlSignal).join('')}` : ''}
        ${blocSurPlace(a)}
        <p class="t-mention">DiaLog, relevé du ${fr(api.doc().releve.date)}. ${esc(MENTION)}</p>
      </div>`;
  }

  // A5 : une seule question. « Oui » note justes la mesure et les voies (ce qui se voit sur place) ; « À corriger » demande
  // laquelle. Même stockage que la page (confirmations.mjs, dans ce navigateur) ; le détail champ par champ reste au bureau.
  let suiteCorriger = false;
  function blocSurPlace(a) {
    const c = api.confirmations(a.id);
    const oui = c.mesure?.statut === 'juste' && c.voies?.statut === 'juste';
    const corr = ['mesure', 'voies'].filter(ch => c[ch]?.statut === 'a_corriger');
    const ouvert = suiteCorriger || corr.length > 0;
    const note = oui ? 'Noté sur ce téléphone : mesure et voies justes.' : corr.length ? `Noté sur ce téléphone : ${corr.map(ch => (ch === 'mesure' ? 'la mesure' : 'la voie')).join(' et ')} à corriger.` : '';
    return `<div class="t-sur-place" role="group" aria-labelledby="t-q-sur-place">
      <p id="t-q-sur-place" class="t-question">Sur place, c'est juste ?</p>
      <div class="t-deux">
        <button type="button" class="ib-bouton ib-secondaire t-oui" data-t-avis="oui" aria-pressed="${oui}">
          <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>Oui</button>
        <button type="button" class="ib-bouton ib-secondaire t-non" data-t-avis="corriger" aria-pressed="${ouvert}" aria-expanded="${ouvert}">
          <svg class="ib-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3"/></svg>À corriger</button>
      </div>
      ${ouvert ? `<p class="t-question-2">Qu'est-ce qui ne correspond pas ?</p><div class="t-deux">
        <button type="button" class="ib-bouton ib-secondaire t-choix" data-t-avis="mesure" aria-pressed="${corr.includes('mesure')}">La mesure</button>
        <button type="button" class="ib-bouton ib-secondaire t-choix" data-t-avis="voies" aria-pressed="${corr.includes('voies')}">La voie</button></div>` : ''}
      ${note ? `<p class="t-note" role="status">${esc(note)}</p>` : ''}
      <p class="t-note">« Oui » note la mesure et les voies comme justes. Gardé dans ce navigateur, exportable en CSV ; la valeur juste,
        le n°, les dates et le type se corrigent champ par champ sur la page complète, au bureau.</p></div>`;
  }
  function avisSurPlace(quoi) {
    const id = ficheId, c = api.confirmations(id);
    if (quoi === 'oui') {
      const oui = c.mesure?.statut === 'juste' && c.voies?.statut === 'juste';
      suiteCorriger = false;
      api.avis(id, [['mesure', oui ? null : 'juste'], ['voies', oui ? null : 'juste']]);
    } else if (quoi === 'corriger') {
      const corr = ['mesure', 'voies'].filter(ch => c[ch]?.statut === 'a_corriger');
      if (corr.length) { suiteCorriger = false; api.avis(id, corr.map(ch => [ch, null])); }   // second toucher : retire l'avis
      else { suiteCorriger = !suiteCorriger; rendreFiche(); }
    } else if (quoi === 'mesure' || quoi === 'voies') {
      suiteCorriger = true;
      api.avis(id, [[quoi, c[quoi]?.statut === 'a_corriger' ? null : 'a_corriger', c[quoi]?.valeur ?? null]]);
    }
    const b = corps.querySelector(`[data-t-avis="${quoi}"]`);
    if (b) b.focus({ preventScroll: true });
  }

  // A7 : partager l'arrêté (adresse #insee=…&arrete=…, sans les filtres) ; repli : copier le lien, sinon le montrer.
  async function partager() {
    const a = api.eval()?.arretes.find(x => x.id === ficheId), doc = api.doc();
    if (!a) return;
    const url = `${location.origin}${location.pathname}${ecrireAdresse(doc.reseau ? { reseau: doc.reseau.siret, arrete: a.id } : { insee: doc.commune.insee, arrete: a.id })}`;
    const titre = `Arrêté ${numeroDit(a)} — ${doc.commune.nom}`;
    if (navigator.share) {
      try { await navigator.share({ title: titre, text: `${titre} (InfraCarto, aide à la décision : seul l'arrêté fait foi)`, url }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); annoncer('Lien de la fiche copié.'); return; } catch { /* repli ci-dessous */ }
    const d = $('#t-lien-copie');
    d.hidden = false;
    d.innerHTML = `<label>Lien de cette fiche (à copier) <input type="url" readonly value="${esc(url)}"></label>`;
    const i = d.querySelector('input'); i.focus(); i.select();
  }

  function annoncer(t) {
    const el = $('#t-annonce');
    el.textContent = t; el.classList.add('t-vu');
    clearTimeout(annoncer.t); annoncer.t = setTimeout(() => el.classList.remove('t-vu'), 2600);
  }

  // ------------------------------------------------------------------------------------------------------------
  // Fond de carte, zoom
  // ------------------------------------------------------------------------------------------------------------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-t-fond]');
    if (!b) return;
    const m = api.carte(), f = api.fonds();
    if (!m || !f) return;
    const [mettre, retirer] = b.dataset.tFond === 'ortho' ? [f.ortho, f.plan] : [f.plan, f.ortho];
    if (m.hasLayer(retirer)) m.removeLayer(retirer);
    if (!m.hasLayer(mettre)) mettre.addTo(m).bringToBack();
    for (const x of document.querySelectorAll('[data-t-fond]')) x.setAttribute('aria-pressed', String(x === b));
  });
  $('#t-b-zoom-plus').addEventListener('click', () => api.carte()?.zoomIn());
  $('#t-b-zoom-moins').addEventListener('click', () => api.carte()?.zoomOut());
  $('#t-b-csv').addEventListener('click', () => { if (api.doc()) $('#b-csv-confirm').click(); else annoncer('Choisissez d’abord la commune ou le service.'); });
  // ------------------------------------------------------------------------------------------------------------
  // Ce que la page appelle
  // ------------------------------------------------------------------------------------------------------------
  function rafraichir() {
    if (!actif) return;
    const doc = api.doc();
    $('#t-sous-titre').textContent = doc ? `${doc.commune.nom} · relevé du ${String(doc.releve.date || '').split('-').reverse().join('/')}` : 'Choisissez une commune ou un service';
    remplirFeuille();
    if (api.eval()) { rendrePuces(); majFiltres(); }
    if (mode === 'liste') rendreListe();
    const st = corps.scrollTop;
    rendrePanneau();
    corps.scrollTop = st;
    pastille();
  }
  function communeChargee(c) {
    manque = false;
    pastille();
    if (ficheId) ficheFermee();
    if (!actif) return;
    try { localStorage.setItem(CLE_COMMUNE, c.insee); } catch { /* fermé */ }
    if (base.vue === 'commune') base = { vue: 'apercu' };
    if (POSITION) dessinerPosition();
    rafraichir();
    poserHauteur('apercu');
    api.cadrer();                    // le panneau vient de se réduire : la carte visible a changé
  }
  function pastille() {
    const eval_ = api.eval();
    const n = eval_ ? eval_.arretes.filter(a => a.voirie !== false && a.nsig).length : 0;
    window.InfraBoxMobile?.pastille?.('arretes', n ? (n > 99 ? '99+' : String(n)) : '', n ? `${n} arrêtés avec au moins un signalement à vérifier` : '');
  }
  // La page a ouvert une fiche (liste, voie, signalement, lien partagé)
  function ficheOuverte(id) {
    const meme = ficheId === id;
    if (!ficheId) hauteurAvantFiche = hauteur;
    if (!meme) suiteCorriger = false;
    ficheId = id;
    vue.toggleAttribute('data-fiche', true);
    if (!actif) return;
    const st = meme ? corps.scrollTop : 0;
    rendreFiche();
    corps.scrollTop = st;
    if (!meme) poserHauteur(mode === 'liste' ? 'plein' : 'moitie');
  }
  function ficheFermee() {
    if (!ficheId) return;
    ficheId = null; suiteCorriger = false;
    vue.toggleAttribute('data-fiche', false);
    if (!actif) return;
    rendrePanneau();
    poserHauteur(hauteurAvantFiche && hauteurAvantFiche !== 'plein' ? hauteurAvantFiche : base.vue === 'apercu' ? 'apercu' : 'moitie');
  }
  const derniereCommune = () => { try { return localStorage.getItem(CLE_COMMUNE); } catch { return null; } };
  function choisirLaCommune() { montrerBase({ vue: 'commune' }, 'moitie'); }

  appliquer();
  return {
    get actif() { return actif; },
    rafraichir, communeChargee, sansDonnees, ficheOuverte, ficheFermee, toucherCarte, marges, derniereCommune, choisirLaCommune, pastille,
  };
}
