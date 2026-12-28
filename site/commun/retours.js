/* InfraCarto — « Une idée, un bug ? » : le formulaire du site et des outils (28/12/2026). Serveur : netlify/functions/retours.mts ;
   habillage : commun/charte.css (« Une idée, un bug »). À charger en fin de page, après commun/charte.js et avant commun/mobile.js :
       <script src="…/commun/retours.js" defer></script>.
   Il s'ouvre depuis l'en-tête, la feuille « Plus » (charte.js, ACTIONS.contacter), tout élément [data-ch-retours] et la ligne qu'il
   ajoute au pied des outils ; un script l'ouvre par InfraCartoRetours.ouvrir({ nature, amorce }).
   - Rien n'est demandé sur la personne. Ce qui est gardé avec le message (la page, la collectivité, l'appareil, le jour) est montré avant.
   - « C'est enregistré » ne s'affiche que si le serveur l'a confirmé ; sinon le message reste à l'écran.
   - Rien n'est écrit dans le navigateur ; tout texte est posé par textContent, jamais comme du HTML. */
(() => {
  'use strict';
  if (window.InfraCartoRetours) return;
  const doc = document, C = window.InfraCarto, RACINE = new URL('..', doc.currentScript ? doc.currentScript.src : doc.baseURI);
  const MAX = 2000, SIGNES = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', TITRE = 'Une idée, une suggestion, un bug ou une erreur ?';
  const NATURES = [['idee', 'Une idée, une suggestion'], ['bug', 'Un bug'], ['erreur', 'Une erreur dans les données']];

  // ── Ce qui part avec le message ──
  const VUES = { 'pilier-donnees': ['donnees', 'Données'], 'pilier-ressources': ['documentation', 'Documentation'], 'pilier-appli': ['applications', 'Applications'], 'pilier-ia': ['ia', 'Agents IA'],
    'qui-sommes-nous': ['qui', 'Qui sommes-nous'], 'mentions-legales': ['mentions', 'Mentions légales'], 'mon-acces': ['acces', 'Mon accès'] };
  const PAGE = C.laPage() || { id: 'accueil', nom: 'Accueil' };
  const laPage = () => (PAGE.id === 'accueil' && VUES[location.hash.slice(1).split('/')[0]]) || [PAGE.id, PAGE.nom];
  const SORTES = { commune: 'Commune', epci: 'Intercommunalité', syndicat: 'Syndicat', departement: 'Département', dir: 'Réseau', autoroute: 'Réseau', region: 'Réseau' };
  /** La collectivité que montre l'adresse, sinon celle que l'accueil a retenue. */
  function laCollectivite() {
    let gardee = null;
    try { const c = JSON.parse(localStorage.getItem('infrabox_collectivite')); if (c && Object.hasOwn(SORTES, c.type) && typeof c.nom === 'string' && /^[\w-]{2,40}$/.test(c.code)) gardee = c; } catch { /* stockage fermé ou illisible */ }
    const cle = C.territoire() || (gardee && `${gardee.type}:${gardee.code}`);
    if (!cle) return null;
    const [type, code] = cle.split(':'), nom = gardee && gardee.type === type && gardee.code === code ? gardee.nom : null, commune = type === 'commune';
    return { cle, sorte: SORTES[type], nom: nom ? `${nom}${commune ? ` (${code})` : ''}` : `${commune ? 'code INSEE ' : ''}${code}` };
  }
  const lAppareil = () => (matchMedia('(pointer: coarse)').matches ? ['telephone', 'téléphone'] : ['ordinateur', 'ordinateur']);
  /** Dix signes au hasard : le numéro du message, et la garde contre les doublons si la réponse du serveur se perd. */
  function tirer() {
    let s = '';
    while (s.length < 10) for (const o of crypto.getRandomValues(new Uint8Array(16))) if (o < 248 && s.length < 10) s += SIGNES[o % 31];
    return s;
  }

  // ── La fenêtre ──
  function el(balise, attributs = {}, enfants = []) {
    const e = doc.createElement(balise);
    for (const [k, v] of Object.entries(attributs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
    e.append(...[].concat(enfants).filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  }
  const bouton = (classe, texte, faire) => { const b = el('button', { type: 'button', class: classe }, texte); b.addEventListener('click', faire); return b; };
  let F = null, ouverteLe = 0, envoi = null, contexte = null, enCours = false;

  function construire() {
    const f = { radios: NATURES.map(([v, t], i) => { const r = el('input', { type: 'radio', name: 'ch-retours-nature', value: v, id: `ch-retours-n${i}` }); return { r, l: el('label', { class: 'ch-choix', for: r.id }, [r, t]) }; }) };
    f.titre = el('h2', { id: 'ch-retours-titre', tabindex: '-1' }, TITRE);
    f.message = el('textarea', { id: 'ch-retours-message', class: 'ch-champ', rows: '5', maxlength: String(MAX), 'aria-describedby': 'ch-retours-aide ch-retours-joint', autocomplete: 'off' });
    f.compte = el('p', { class: 'ch-retours-petit ch-retours-compte', role: 'status' });
    f.piege = el('input', { type: 'text', id: 'ch-retours-site', tabindex: '-1', autocomplete: 'off' });
    f.joint = el('p', { id: 'ch-retours-joint', class: 'ch-retours-petit' });
    f.erreur = el('p', { class: 'ch-encadre ch-bloquant', role: 'alert', hidden: true });
    f.envoyer = el('button', { type: 'submit', class: 'ch-b1' }, 'Envoyer');
    f.saisie = el('form', { novalidate: true, autocomplete: 'off' }, [
      el('p', { class: 'ch-retours-phrase' }, 'Faites-nous-en part : nous l’étudierons pour l’intégrer.'),
      f.choix = el('fieldset', {}, [el('legend', {}, 'De quoi s’agit-il ?'), ...f.radios.map((x) => x.l)]),
      el('div', {}, [el('label', { for: 'ch-retours-message' }, 'Votre message'),
        el('p', { id: 'ch-retours-aide', class: 'ch-retours-petit' }, 'Nous lisons tout, mais nous ne pouvons pas répondre. N’écrivez ni nom, ni adresse, ni téléphone.'), f.joint, f.message, f.compte]),
      el('div', { class: 'ch-retours-piege', 'aria-hidden': 'true' }, [el('label', { for: 'ch-retours-site' }, 'Laissez ce champ vide'), f.piege]),
      f.erreur, f.envoyer,
    ]);
    f.numero = el('input', { type: 'text', id: 'ch-retours-numero', class: 'ch-champ', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: '261228-ABCDE-FGHJK' });
    f.effaceDit = el('p', { role: 'status', class: 'ch-retours-petit' });
    f.effacer = el('details', { class: 'ch-retours-effacer' }, [el('summary', {}, 'Effacer un message déjà envoyé'),
      el('form', { novalidate: true, autocomplete: 'off' }, [el('label', { for: 'ch-retours-numero' }, 'Son numéro, donné à l’envoi'), el('div', { class: 'ch-retours-rang' }, [f.numero, el('button', { type: 'submit', class: 'ch-b2' }, 'Effacer')]), f.effaceDit])]);
    f.fait = el('div', { class: 'ch-retours-fait', hidden: true });
    f.fenetre = el('dialog', { class: 'ch-retours', 'aria-labelledby': 'ch-retours-titre' }, el('div', { class: 'ch-retours-corps' }, [
      el('div', { class: 'ch-retours-tete' }, [f.titre, bouton('ch-retours-fermer', C.icone('fermer'), () => f.fenetre.close())]), f.saisie, f.effacer, f.fait]));
    f.fenetre.querySelector('.ch-retours-fermer').setAttribute('aria-label', 'Fermer');
    f.saisie.addEventListener('submit', (e) => { e.preventDefault(); partir(); });
    f.effacer.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); f.effaceDit.textContent = await demanderLEffacement(f.numero.value); });
    f.message.addEventListener('input', () => { const n = f.message.value.length; f.compte.textContent = n > MAX * .8 ? `${String(MAX - n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')} signes restants.` : ''; });
    f.fenetre.addEventListener('click', (e) => { if (e.target === f.fenetre && !f.message.value.trim()) f.fenetre.close(); });   // clic à côté : jamais si un texte se perdrait de vue
    // La page peut avoir ses raccourcis (« / », Échap) : ils ne la touchent pas tant que la fenêtre est ouverte.
    f.fenetre.addEventListener('keydown', (e) => e.stopPropagation());
    doc.body.append(f.fenetre);
    return f;
  }

  function dire(texte, champ) {
    F.erreur.textContent = texte; F.erreur.hidden = !texte;
    for (const c of [F.message, F.choix]) c.toggleAttribute('data-faux', c === champ);
    if (champ === F.message) F.message.setAttribute('aria-invalid', 'true'); else F.message.removeAttribute('aria-invalid');
    if (champ) (champ === F.choix ? F.radios[0].r : champ).focus();
    if (texte) F.erreur.scrollIntoView({ block: 'nearest' });
  }

  /** nature : « idee », « bug » ou « erreur », cochée d'avance ; amorce : début du message, que la personne voit et peut changer. */
  function ouvrir({ nature, amorce } = {}) {
    F ||= construire();
    if (F.fenetre.open) return;
    if (!F.fait.hidden) { F.fait.hidden = true; F.fait.replaceChildren(); F.saisie.hidden = F.effacer.hidden = false; F.titre.textContent = TITRE; }
    if (nature) for (const { r } of F.radios) r.checked = r.value === nature;
    if (amorce && !F.message.value.trim()) F.message.value = amorce;
    const [page, nomPage] = laPage(), lieu = laCollectivite(), [appareil, dit] = lAppareil();
    contexte = { page, territoire: lieu ? lieu.cle : null, appareil };
    F.joint.replaceChildren(el('strong', {}, 'Sera gardé avec lui, et rien d’autre : '), [`page «\u00a0${nomPage}\u00a0»`, lieu && `${lieu.sorte.toLowerCase()} ${lieu.nom}`, dit, `le jour (${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })})`].filter(Boolean).join(' · '));
    F.effaceDit.textContent = ''; dire('');
    ouverteLe = performance.now();
    if (typeof F.fenetre.showModal === 'function') F.fenetre.showModal(); else F.fenetre.setAttribute('open', '');
    F.titre.focus();                                                        // le titre d'abord : un lecteur d'écran le dit, le clavier du téléphone attend
  }

  const REFUS = {
    message_vide: 'Écrivez votre message avant de l’envoyer.', message_trop_long: 'Votre message est trop long : 2 000 signes au plus.',
    trop_rapide: 'L’envoi était trop rapide pour être accepté. Attendez quelques secondes, puis réessayez.', plafond: 'Nous avons reçu trop de messages aujourd’hui : le vôtre n’est pas enregistré. Copiez-le, et réessayez demain.',
  };
  const PANNE = 'Votre message n’est pas enregistré : le service n’a pas répondu. Il est toujours ici : réessayez dans un instant.';
  /** Appel du serveur : { ok, statut, corps }. Une panne, une coupure ou une page d'erreur rendent ok faux. */
  async function poster(chemin, corps) {
    try {
      const r = await fetch(new URL(chemin, RACINE), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(corps), credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
      return { ok: r.ok, statut: r.status, corps: await r.json().catch(() => ({})) };
    } catch { return { ok: false, statut: 0, corps: {} }; }
  }
  async function partir() {
    if (enCours) return;
    const nature = F.radios.find((x) => x.r.checked)?.r.value, message = F.message.value;
    if (!nature) { dire('Dites-nous d’abord de quoi il s’agit : une idée, un bug ou une erreur.', F.choix); return; }
    if (!message.trim()) { dire(REFUS.message_vide, F.message); return; }
    enCours = true; dire(''); F.envoyer.setAttribute('aria-disabled', 'true'); F.envoyer.textContent = 'Envoi…';
    const demander = () => poster('api/retours', { nature, message, ...contexte, envoi: (envoi ||= tirer()), delai: Math.round(performance.now() - ouverteLe), site_web: F.piege.value });
    let r = await demander();
    if (r.statut === 409) { envoi = null; r = await demander(); }          // ce numéro sert déjà à un autre texte : on en tire un neuf
    enCours = false; F.envoyer.removeAttribute('aria-disabled'); F.envoyer.textContent = 'Envoyer';
    if (r.ok && r.corps.statut === 'enregistre' && typeof r.corps.numero === 'string') { recu(r.corps); return; }
    dire(REFUS[r.corps.erreur] || (r.statut === 429 ? 'Trop d’envois en peu de temps depuis votre connexion : votre message n’est pas enregistré. Il est toujours ici : réessayez dans une minute.' : PANNE));
    F.envoyer.textContent = 'Réessayer'; F.envoyer.focus();
  }
  function recu({ numero, masque }) {
    envoi = null; F.message.value = ''; F.compte.textContent = ''; for (const { r } of F.radios) r.checked = false;
    F.saisie.hidden = F.effacer.hidden = true; F.fait.hidden = false; F.titre.textContent = 'C’est enregistré. Merci.';
    const etat = el('p', { role: 'status', class: 'ch-retours-petit' });
    const actions = el('div', { class: 'ch-retours-rang' }, [bouton('ch-b1', 'Fermer', () => F.fenetre.close()),
      bouton('ch-b2', 'Copier le numéro', async () => { try { await navigator.clipboard.writeText(numero); etat.textContent = 'Numéro copié.'; } catch { etat.textContent = 'La copie n’est pas permise ici : notez le numéro.'; } }),
      bouton('ch-b3', 'Effacer ce message', async (e) => { const b = e.currentTarget; b.disabled = true; etat.textContent = await demanderLEffacement(numero); if (etat.textContent !== EFFACE) b.disabled = false; })]);
    F.fait.replaceChildren(el('p', {}, 'Nous étudierons votre message. Nous ne pouvons pas y répondre.'),
      ...(masque ? [el('p', {}, 'Une adresse ou un numéro de téléphone a été masqué avant l’enregistrement.')] : []),
      el('p', {}, ['Numéro du message : ', el('strong', { class: 'ch-retours-numero' }, numero)]),
      el('p', { class: 'ch-retours-petit' }, 'Notez-le si vous voulez pouvoir effacer ce message plus tard. Sinon, il s’efface tout seul au bout de 12 mois.'), actions, etat);
    F.titre.focus();
  }
  const EFFACE = 'Message effacé.';
  async function demanderLEffacement(numero) {
    if (!String(numero).trim()) return 'Écrivez le numéro du message.';
    const r = await poster('api/retours/effacer', { numero });
    if (r.ok && r.corps.statut === 'efface') return EFFACE;
    return { numero_invalide: 'Ce numéro n’est pas complet : il ressemble à 261228-ABCDE-FGHJK.', introuvable: 'Aucun message ne porte ce numéro : il est déjà effacé, ou le numéro contient une erreur.' }[r.corps.erreur] || 'Le service n’a pas répondu : rien n’est effacé. Réessayez dans un instant.';
  }

  // ── D'où elle s'ouvre ──
  doc.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('[data-ch-retours]'); if (a) { e.preventDefault(); ouvrir({ nature: a.dataset.nature, amorce: a.dataset.amorce }); } });
  if (PAGE.id !== 'accueil') {                                                     // la ligne discrète, au pied de chaque outil
    const ligne = el('p', { class: 'ch-avis' }, el('button', { type: 'button', class: 'ch-b3', 'data-ch-retours': true }, 'Une idée, un bug ou une erreur ?')), pied = doc.querySelector('body > footer');
    if (pied) pied.append(ligne); else { ligne.classList.add('ch-cadre'); doc.querySelector('main')?.after(ligne); }
  }
  Object.defineProperty(window, 'InfraCartoRetours', { value: Object.freeze({ ouvrir }) });
})();
