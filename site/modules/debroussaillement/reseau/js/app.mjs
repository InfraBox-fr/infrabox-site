// InfraCarto — débroussaillement de tout un réseau : la page. Le calcul est dans calcul.mjs, la carte dans carte.mjs, les sorties
// (tableur, Google Earth, impression) dans sorties.mjs, chargé au premier usage. Rien n'est envoyé : la sélection vit dans
// l'adresse de la page et dans ce navigateur.
import * as C from './calcul.mjs';
import { RESEAUX, ecrireAdresse, ecrireLignes, lireAdresse, lireLignes } from './adresse.mjs';
import { creerCarte } from './carte.mjs';

const doc = document, $ = (id) => doc.getElementById(id);
/** Espaces insécables : « 28,6 ha », « mot : ». */
const lie = (t) => String(t).replace(/ ([:;!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0').replace(/(\d) (ha|m|hectares?)\b/g, '$1\u00a0$2');
function el(balise, a = {}, enfants = []) {
  const e = doc.createElement(balise);
  for (const [k, v] of Object.entries(a)) { if (v === null || v === undefined || v === false) continue; if (k === 'texte') e.textContent = lie(v); else if (k === 'clic') e.addEventListener('click', v); else e.setAttribute(k, v === true ? '' : v); }
  for (const c of [enfants].flat(9)) if (c || c === 0) e.append(typeof c === 'string' ? lie(c) : c); return e;
}
const tactile = matchMedia('(pointer: coarse), (max-width: 639.98px)').matches;
const garde = { lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage fermé : l'adresse suffit */ } } };

let R = null, LIGNES = [], NOM = '', VUE = 'route', TRI = { route: ['soumis', -1], commune: ['nom', 1] }, OUVERTE = null, CARTE = null, numero = 0, avant = null;
let S = null, RETENUES = [], TOTAL = null, MORCEAUX = [];
const cle = () => `infracarto-old-reseau-${R.id}`, avecVeg = () => C.etatVegetation(TOTAL) !== 'absent';
const dire = (id, t) => { $(id).textContent = lie(t); };

// ═════════ Départ ═════════
async function demarrer() {
  const a = lireAdresse(location.hash), id = a.reseau || RESEAUX[0]; dire('attente', 'Lecture des données…');
  try {
    if (!RESEAUX.includes(id)) throw new Error('inconnu');
    const r = await fetch(`donnees/${id}.json`); if (!r.ok) throw new Error(r.status); R = C.lire(await r.json());
  } catch (e) {
    $('attente').replaceChildren(e.message === 'inconnu' ? 'Ce réseau n’est pas encore calculé. ' : 'Les données ne se chargent pas. Vérifiez votre connexion à Internet, puis rechargez la page. ', el('a', { href: '../', style: 'color:var(--ch-ciel-300)', texte: 'Le calcul par commune' }), ' marche partout.'); return;
  }
  doc.title = `Débroussaillement, ${R.nom} — InfraCarto`; dire('titre', `Débroussaillement, ${R.nom}`);
  LIGNES = a.lignes; NOM = a.nom; $('nom').value = NOM;
  $('attente').hidden = true; for (const x of ['actions', 'principal', 'grand', 'phrase']) $(x).hidden = false; dire('phrase', C.PHRASE);
  dessinerPuces(); dessinerLignes(); savoir();
  CARTE = creerCarte({ element: $('carte'), reseau: R, contours, dire: (t) => dire('etat-carte', t), tactile });
  if (!CARTE) { for (const x of [$('carte'), $('carte-ouvrir'), doc.querySelector('.outils-carte'), doc.querySelector('.legende')]) x.hidden = true; dire('etat-carte', 'La carte ne se charge pas. Les tableaux donnent les mêmes surfaces.'); }
  calculer({ recadrer: true, adresse: false }); if (LIGNES.length) ouvrirPanneau(false); else proposerReprise();
}
const CONTOURS = new Map();
/** Les contours d'une route, lus une seule fois. */
function contours(route) {
  if (!CONTOURS.has(route)) CONTOURS.set(route, fetch(`donnees/${R.id}/${route}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(C.lireContours).catch((e) => { CONTOURS.delete(route); throw e; }));
  return CONTOURS.get(route);
}
/** La dernière sélection de ce navigateur : proposée, jamais imposée. Le réseau entier s'affiche d'abord. */
function proposerReprise() {
  const g = garde.lire(cle()), l = lireLignes(g?.routes).filter((x) => R.routes.has(x.route)); if (!l.length) return;
  const b = el('button', { type: 'button', id: 'reprendre', texte: `Reprendre ma sélection : ${C.direSelection(R, l, g.nom).titre}`, clic: () => { LIGNES = l; NOM = String(g.nom || '').slice(0, 60); $('nom').value = NOM; b.remove(); dessinerPuces(); dessinerLignes(); calculer({ recadrer: true }); ouvrirPanneau(false); $('choisir').focus({ preventScroll: true }); annoncer(); } });
  $('choisir').after(b);
}

// ═════════ Le calcul, et tout ce qui en dépend ═════════
function calculer({ recadrer = false, adresse = true } = {}) {
  S = C.selectionner(R, LIGNES); RETENUES = C.retenir(R, S); TOTAL = C.total(RETENUES); MORCEAUX = C.morceaux(R, S, RETENUES);
  if (adresse) { history.replaceState(null, '', ecrireAdresse({ reseau: R.id, lignes: LIGNES, nom: NOM })); if (LIGNES.length) garde.ecrire(cle(), { routes: ecrireLignes(LIGNES), nom: NOM }); $('reprendre')?.remove(); }
  if (OUVERTE && !S.routes.has(OUVERTE)) OUVERTE = null;
  resultat(); etatLignes(); natures(); tableaux(); CARTE?.montrer(S, MORCEAUX, recadrer); dire('message', '');
}
const vegetationFr = () => {
  const e = C.etatVegetation(TOTAL), photo = C.photosFr(TOTAL.photos);
  if (!TOTAL.soumis) return LIGNES.length ? 'Aucune surface soumise dans cette sélection.' : '';
  if (e === 'absent') return 'Surface à traiter : en préparation. Elle dira où les photos montrent de l’herbe, de la broussaille ou des arbres.';
  if (e === 'partiel') return `Surface à traiter : ${C.ha(TOTAL.traiter)} ha sur les ${C.ha(TOTAL.mesure)} ha déjà regardés (${photo}). Le reste est en préparation.`;
  return `Surface soumise : ${C.ha(TOTAL.soumis)} hectares. À traiter : herbe, broussaille et arbres visibles, ${photo}.`;
};
function resultat() {
  const complet = C.etatVegetation(TOTAL) === 'complet', d = C.direSelection(R, LIGNES, NOM), v = complet ? TOTAL.traiter : TOTAL.soumis;
  dire('quoi', d.titre); dire('nombre', C.ha(v)); dire('unite', `${v >= 2e4 || !v ? 'hectares' : 'hectare'} ${complet ? 'à traiter' : 'de surface soumise'}`); dire('sous', vegetationFr());
  $('dont').hidden = !complet || !TOTAL.traiter; dire('dont', `${C.dontFr(TOTAL)}.`);
  const doute = C.reserves(R, TOTAL); $('reserve').hidden = !doute.length; dire('reserve', doute.join(' '));
  for (const b of ['b-tableur', 'b-earth', 'b-imprimer']) $(b).disabled = !TOTAL.soumis;
}
const annoncer = () => dire('annonce', `${C.direSelection(R, LIGNES, NOM).titre} : ${$('nombre').textContent} ${$('unite').textContent}.`);

// ═════════ Choisir mes routes ═════════
function ouvrirPanneau(focus = true) { $('panneau').hidden = false; $('choisir').setAttribute('aria-expanded', 'true'); if (focus) { $('t-panneau').focus({ preventScroll: true }); $('panneau').scrollIntoView({ block: 'start' }); } }
function fermerPanneau() { $('panneau').hidden = true; $('choisir').setAttribute('aria-expanded', 'false'); $('choisir').focus({ preventScroll: true }); scrollTo({ top: 0 }); }

function dessinerPuces() {
  const groupes = [['Autoroutes', /^A/], ['Routes nationales', /^N/], ['Autres routes', /^[^AN]/]];
  $('puces').replaceChildren(...groupes.map(([titre, motif]) => {
    const l = R.soumises.filter((r) => motif.test(r));
    return l.length && el('div', { class: 'groupe', role: 'group', 'aria-label': titre }, [el('h3', { texte: titre }), el('div', { class: 'puces' }, l.map((r) => el('button', { type: 'button', 'data-r': r, 'aria-pressed': 'false', texte: r, clic: () => basculer(r) })))]);
  }).filter(Boolean));
  dire('sans', R.sans.length ? `Sans surface soumise : ${R.sans.join(', ')}.` : '');
}
/** Une route touchée entre dans la sélection, ou en sort avec tous ses morceaux (« Annuler » les rend). */
function basculer(r) {
  avant = LIGNES; const dedans = LIGNES.some((l) => l.route === r);
  LIGNES = dedans ? LIGNES.filter((l) => l.route !== r) : [...LIGNES, C.nouvelleLigne(r)];
  dessinerLignes(); calculer({ recadrer: true }); annoncer(); if (dedans) proposerAnnuler(`${r} retirée.`);
}
function proposerAnnuler(t) {
  const l = avant; $('remarques').prepend(el('p', { id: 'annuler', class: 'ch-encadre' }, [`${t} `, el('button', { type: 'button', class: 'ch-b2', texte: 'Annuler', clic: () => { LIGNES = l; dessinerLignes(); calculer({ recadrer: true }); annoncer(); $('t-panneau').focus({ preventScroll: true }); } })]));
}

function dessinerLignes() {
  for (const l of LIGNES) l.id ||= `l${++numero}`;
  $('lignes').replaceChildren(...LIGNES.map(uneLigne)); $('bilan').hidden = !LIGNES.length;
  for (const b of $('puces').querySelectorAll('button')) b.setAttribute('aria-pressed', String(LIGNES.some((l) => l.route === b.dataset.r)));
}
function uneLigne(l) {
  const r = R.routes.get(l.route), id = l.id, changer = () => { calculer({ recadrer: true }); annoncer(); };
  const retirer = el('button', { type: 'button', class: 'ch-b3 retirer', 'aria-label': `Retirer ${l.route}`, texte: 'Retirer', clic: () => { avant = LIGNES; const i = LIGNES.indexOf(l); LIGNES = LIGNES.filter((x) => x !== l); dessinerLignes(); calculer({ recadrer: true }); annoncer(); proposerAnnuler(`${l.route} retirée.`); (doc.querySelectorAll('.retirer')[Math.min(i, LIGNES.length - 1)] || $('t-panneau')).focus(); } });
  const tete = el('div', { class: 'l-tete' }, [el('output', { id: `${id}-ha` }), retirer]);
  if (!r) return el('li', {}, el('fieldset', {}, [el('legend', { texte: l.route }), tete, el('div', { class: 'l-corps' }, el('p', { class: 'erreur', id: `${id}-e` }))]));
  const choixDep = (champ, nom) => r.deps.length > 1 && el('select', { id: `${id}-${champ}`, class: 'ch-champ', 'aria-label': `Département du ${nom}` }, r.deps.map((d) => el('option', { value: d, selected: l[champ] === d, texte: R.departements[d]?.nom || d })));
  const pr = (champ, dep, nom) => el('div', {}, [el('label', { for: `${id}-${champ}`, texte: nom }), el('input', { id: `${id}-${champ}`, class: 'ch-champ', type: 'text', inputmode: 'tel', autocomplete: 'off', enterkeyhint: 'done', maxlength: 12, value: l[champ], 'aria-describedby': `${id}-e ${id}-va` }), choixDep(dep, nom)]);
  const champs = el('div', { hidden: C.entiere(l) }, [el('div', { class: 'prs' }, [pr('debut', 'depDebut', 'PR de début'), pr('fin', 'depFin', 'PR de fin')]), el('p', { class: 'petit', id: `${id}-va`, texte: `Écrivez 5+300, ou 5. ${l.route} va ${C.etendueFr(r, R.departements)}.` })]);
  const limiter = el('input', { type: 'checkbox', id: `${id}-pr`, checked: !C.entiere(l), disabled: !r.pr.length }), bret = r.bretelles && el('input', { type: 'checkbox', id: `${id}-br`, checked: l.bretelles });
  const li = el('li', {}, el('fieldset', {}, [el('legend', { texte: l.route }), tete, el('div', { class: 'l-corps' }, [
    bret && el('label', { class: 'coche' }, [bret, el('span', { texte: 'Avec les bretelles' })]),
    el('label', { class: 'coche' }, [limiter, el('span', {}, r.pr.length ? 'Limiter entre deux PR' : 'PR non connus : toute la route')]), champs,
    el('p', { class: 'erreur', id: `${id}-e`, role: 'alert' }),
    el('button', { type: 'button', class: 'ch-b2 autre', hidden: C.entiere(l), texte: `Ajouter un autre morceau de ${C.laRoute(l.route)}`, clic: () => { const n = C.nouvelleLigne(l.route, { ...bouts(r), ...laSuite(r, l), bretelles: l.bretelles }); avant = LIGNES; LIGNES = LIGNES.flatMap((x) => (x === l ? [x, n] : [x])); dessinerLignes(); changer(); $(`${n.id}-debut`).select(); } }),
  ])]));
  const champ = (n) => li.querySelector(`#${id}-${n}`);
  const lire = () => { for (const n of ['debut', 'fin']) l[n] = limiter.checked ? champ(n).value.trim() : ''; for (const n of ['depDebut', 'depFin']) l[n] = limiter.checked && champ(n) ? champ(n).value : ''; };
  limiter.addEventListener('change', () => {
    champs.hidden = !limiter.checked; li.querySelector('.autre').hidden = !limiter.checked;
    if (limiter.checked) { const b = bouts(r); champ('debut').value = b.debut; champ('fin').value = b.fin; if (champ('depDebut')) { champ('depDebut').value = b.depDebut; champ('depFin').value = b.depFin; } }
    lire(); changer(); if (limiter.checked) champ('debut').select();
  });
  if (bret) bret.addEventListener('change', () => { l.bretelles = bret.checked; changer(); });
  champs.addEventListener('change', () => { lire(); changer(); });
  champs.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); lire(); changer(); } });
  l.inverser = () => { const x = { debut: l.fin, fin: l.debut, depDebut: l.depFin, depFin: l.depDebut }; for (const [n, v] of Object.entries(x)) if (champ(n)) champ(n).value = v; lire(); changer(); champ('debut').focus(); };
  return li;
}
/** Un morceau de plus commence là où le précédent finit, s'il reste de la route. */
const laSuite = (r, l) => { const e = C.verifier(R, l); return !e.erreur && e.b < r.max - 1 ? { debut: l.fin, depDebut: l.depFin } : {}; };
/** Les deux bouts d'une route, pour remplir les champs. */
const bouts = (r) => { const a = C.bornesDans(r, r.deps[0]), b = C.bornesDans(r, r.deps.at(-1)), plus = r.deps.length > 1; return { debut: a.debut, fin: b.fin, depDebut: plus ? r.deps[0] : '', depFin: plus ? r.deps.at(-1) : '' }; };

/** Sous chaque ligne : sa surface ou son erreur. Les champs ne sont pas redessinés : le clavier garde sa place. */
function etatLignes() {
  LIGNES.forEach((l, i) => {
    const e = S.lignes[i], zone = $(`${l.id}-e`), surface = $(`${l.id}-ha`); if (!zone) return;
    const seule = e.erreur ? null : C.total(C.retenir(R, C.selectionner(R, [l])));
    surface.textContent = seule ? `${C.ha(seule.soumis)} ha` : 'non comptée';
    if (zone.dataset.t !== (e.erreur || '')) { zone.dataset.t = e.erreur || ''; zone.replaceChildren(...(e.erreur ? [e.erreur, e.inverses && el('button', { type: 'button', class: 'ch-b2', texte: 'Les inverser', clic: () => l.inverser() })].filter(Boolean) : [])); }
    for (const c of ['debut', 'fin']) { const x = $(`${l.id}-${c}`); if (x) { if (e.champ === c || (e.inverses && c === 'fin')) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid'); } }
  });
  const r = S.doubles.map((n) => `${n} : deux morceaux se recouvrent. La partie commune n’est comptée qu’une fois.`);
  for (const [nom, q] of S.routes) if (!q.entiere) { const x = R.routes.get(nom).tranches.filter((t) => t.hm < 0).reduce((s, t) => s + t.soumis, 0); if (x >= 500) r.push(`${nom} : ${C.ha(x)} ha n’ont pas de PR connu. Ils ne comptent qu’avec toute la route.`); }
  $('remarques').replaceChildren(...r.map((t) => el('p', { class: 'ch-encadre ch-a-verifier', texte: t })));
  dire('bilan-texte', `${C.ha(TOTAL.soumis)} ha soumis${avecVeg() ? `, dont ${C.ha(TOTAL.traiter)} à traiter` : ''}`);
}

// ═════════ Ce que montrent les photos ═════════
function natures() {
  if (!avecVeg()) { $('natures').replaceChildren(); return; }
  const l = C.NATURES.filter((n) => TOTAL[n.id] > 0);
  $('natures').replaceChildren(el('div', { class: 'natures' }, [el('h3', { texte: C.etatVegetation(TOTAL) === 'partiel' ? `Ce que montrent les photos, sur ${C.ha(TOTAL.mesure)} ha` : 'Ce que montrent les photos' }),
    el('div', { class: 'barre', 'aria-hidden': 'true' }, l.map((n) => el('i', { class: `n-${n.id}`, style: `flex:${TOTAL[n.id]}`, title: `${n.nom} : ${C.ha(TOTAL[n.id])} ha` }))),
    el('ul', {}, l.map((n) => el('li', {}, [el('i', { class: `n-${n.id}` }), `${n.nom} : `, el('b', { texte: `${C.ha(TOTAL[n.id])} ha` })])))]));
}

// ═════════ Tableaux ═════════
const nb = (v, plus = '') => el('td', { class: `n ${plus}`, texte: v });
const nombres = (x, d, absent = C.inconnu(TOTAL, x)) => { const t = C.traiterFr(x, d); return [nb(C.ha(x.soumis, d), avecVeg() ? 'second' : ''), avecVeg() && (t ? el('td', { class: 'n' }, [t.valeur, t.sur && el('small', { texte: t.sur })]) : el('td', { class: 'n attente', texte: absent }))]; };
function titre(id, texte, classe = '') {
  const [c, sens] = TRI[VUE], ici = c === id;
  return el('th', { scope: 'col', class: classe, 'aria-sort': ici ? (sens > 0 ? 'ascending' : 'descending') : null }, el('button', { type: 'button', 'data-tri': id, texte, clic: () => { TRI[VUE] = [id, ici ? -sens : ['route', 'nom'].includes(id) ? 1 : -1]; tableaux(); $('vue').querySelector(`[data-tri="${id}"]`).focus(); } }));
}
const trier = (l, valeur) => { const [, sens] = TRI[VUE]; return l.sort((a, b) => { const x = valeur(a), y = valeur(b); return sens * (typeof x === 'string' ? x.localeCompare(y, 'fr') : x - y); }); };
function tableaux() {
  for (const v of ['route', 'commune']) { const o = $(`o-${v}`), ici = v === VUE; o.setAttribute('aria-selected', String(ici)); o.tabIndex = ici ? 0 : -1; if (ici) $('vue').setAttribute('aria-labelledby', o.id); }
  if (!RETENUES.length) { $('vue').replaceChildren(el('p', { texte: 'Aucune surface dans cette sélection.' })); return; }
  $('vue').replaceChildren(...(VUE === 'route' ? tableRoutes() : tableCommunes()));
}
const colonnes = () => [titre('soumis', 'Soumise (ha)', 'n'), avecVeg() && titre('traiter', 'À traiter (ha)', 'n')];
const ligneTotal = (n) => el('tr', { class: 'tot' }, [el('th', { scope: 'row', colspan: n, texte: 'Total' }), ...nombres(TOTAL)]);

function tableRoutes() {
  const rang = [...R.routes.keys()], l = trier(C.parRoutes(R, S, RETENUES), (x) => (TRI.route[0] === 'route' ? rang.indexOf(x.route) : x.total[TRI.route[0]]));
  return [el('table', {}, [el('thead', {}, el('tr', {}, [titre('route', 'Route'), ...colonnes()])), el('tbody', {}, [...l.flatMap((x) => {
    const ouverte = OUVERTE === x.route;
    return [el('tr', {}, [el('th', { scope: 'row' }, [el('button', { type: 'button', class: 'ouvrir', id: `r-${x.route}`, 'aria-expanded': String(ouverte), texte: x.route, clic: () => { OUVERTE = ouverte ? null : x.route; tableaux(); $(`r-${x.route}`).focus({ preventScroll: true }); if (OUVERTE) CARTE?.voirRoute(x.route); else CARTE?.toutVoir(); } }), el('small', { texte: S.routes.get(x.route).entiere ? C.etendueFr(R.routes.get(x.route), R.departements) : `PR ${x.pr}` })]), ...nombres(x.total)]), ouverte && detail(x)];
  }).filter(Boolean), ligneTotal(1)])])];
}
function detail(x) {
  const ms = MORCEAUX.filter((m) => m.route === x.route), r = R.routes.get(x.route), notes = [];
  if (x.bretelles.soumis) notes.push(`Dont ${C.ha(x.bretelles.soumis)} ha au bord des bretelles.`); if (x.sansPR >= 500) notes.push(`${C.ha(x.sansPR)} ha n’ont pas de PR connu.`);
  const aller = (m) => () => { if (tactile) carteEnGrand(true); CARTE?.voirMorceau(m); if (!tactile && ($('carte').getBoundingClientRect().top < 0 || $('carte').getBoundingClientRect().bottom > innerHeight)) $('bloc-carte').scrollIntoView({ block: 'start' }); };
  return el('tr', { class: 'detail' }, el('td', { colspan: avecVeg() ? 3 : 2 }, [
    el('p', { texte: ['Droite et gauche : dans le sens des PR croissants.', ...notes].join(' ') }),
    !(LIGNES.length === 1 && LIGNES[0].route === x.route) && !LIGNES.length && el('button', { type: 'button', class: 'ch-b2', texte: `Choisir ${C.laRoute(x.route)}`, clic: () => { avant = LIGNES; LIGNES = [C.nouvelleLigne(x.route)]; dessinerLignes(); calculer({ recadrer: true }); ouvrirPanneau(); annoncer(); } }),
    el('table', {}, [el('thead', {}, el('tr', {}, [el('th', { scope: 'col', texte: 'Du PR au PR' }), el('th', { scope: 'col', texte: 'Côté' }), el('th', { scope: 'col', class: 'n', texte: 'Soumise' }), avecVeg() && el('th', { scope: 'col', class: 'n', texte: 'À traiter' })])),
      el('tbody', {}, ms.map((m) => el('tr', {}, [el('th', { scope: 'row' }, [m.a === null ? 'PR non connu' : el('button', { type: 'button', class: 'aller', title: 'Voir sur la carte', texte: `${m.debut} à ${m.fin}`, clic: aller(m) }), m.br && el('small', { texte: 'bretelles' }), r.deps.length > 1 && el('small', { texte: R.departements[m.dep]?.nom || m.dep })]), el('td', { texte: C.nomCote(m.cote) }), ...nombres(m.total, 2)])))]),
  ]));
}
function tableCommunes() {
  const l = trier(C.parCommunes(R, RETENUES), (x) => (TRI.commune[0] === 'nom' ? x.nom : x.total[TRI.commune[0]]));
  return [el('p', { class: 'petit', style: 'margin-bottom:6px' }, ['Pour prévenir les riverains : touchez une commune pour ouvrir ses parcelles et ses courriers. ', `${C.ha(TOTAL.riverains)} ha sont chez des riverains.`]),
    el('table', {}, [el('thead', {}, el('tr', {}, [titre('nom', 'Commune'), ...colonnes(), titre('riverains', 'dont chez des riverains', 'n riv')])),
      el('tbody', {}, [...l.map((x) => el('tr', {}, [el('th', { scope: 'row' }, [x.insee ? el('a', { href: `../#insee=${x.insee}`, texte: x.nom }) : x.nom, el('small', { texte: x.routes.join(', ') }), x.total.riverains > 0 && el('small', { class: 'riv-tel', texte: `${C.ha(x.total.riverains)} chez des riverains` })]), ...nombres(x.total), nb(C.ha(x.total.riverains), 'second riv')])), el('tr', { class: 'tot' }, [el('th', { scope: 'row', texte: `Total, ${l.length} commune${l.length > 1 ? 's' : ''}` }), ...nombres(TOTAL), nb(C.ha(TOTAL.riverains), 'second riv')])])])];
}

// ═════════ À savoir ═════════
function savoir() {
  const par = new Map(); for (const [d, x] of Object.entries(R.departements)) if (x.largeur) par.set(x.largeur, [...(par.get(x.largeur) || []), C.dansLe(d, x.nom)]);
  const larg = [...par].sort((a, b) => b[0] - a[0]).map(([m, l]) => `${m} m ${l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0]}`).join(' ; ');
  $('savoir').replaceChildren(...[
    `La largeur est celle de l’arrêté de chaque préfet, de chaque côté de la route : ${larg}. Les bretelles ont la largeur de leur route.`,
    'La bande part du bord de l’enrobé : la bande d’arrêt d’urgence et les accotements revêtus font partie de la chaussée. Ce bord est mesuré des deux côtés de chaque route sur la carte d’occupation du sol de l’IGN. Vérifié sur photo aérienne en 27 endroits tirés au hasard : l’écart est de 0,3 m au plus une fois sur deux, de moins de 2 m neuf fois sur dix.',
    'Le terrain sans parcelle au-delà de la clôture est compté. Si un bâtiment est derrière la clôture, c’est à son propriétaire de débroussailler autour.',
    'Ne sont pas comptés : le terre-plein central, les tunnels et les aires de repos, qui suivent une autre règle.',
    ...(R.photos.length ? ['« À traiter » : l’herbe, la broussaille et les arbres vus sur les photos aériennes de l’IGN. Les bâtiments et tout ce qui est revêtu (parking, trottoir, chemin) sont retirés de la surface soumise. Le rocher et le sol nu ne sont retirés qu’en plaque de 50 m² ou plus, vue nue par toutes les mesures ; le reste est compté : « sol nu à vérifier ». « Rien de visible » se confirme sur place : l’obligation y reste entière.'] : []),
    'Chez un riverain : prévenez-le au moins 10 jours avant, avec une date de réception certaine. L’avis ne vaut plus après un mois.',
    'Le zonage de l’IGN est informatif : l’arrêté du préfet et sa carte font foi. Personne n’est allé sur place.',
    'Les surfaces sont rangées par tranche de 100 m. Quand votre PR coupe une tranche, seule la part qui vous concerne est comptée.',
  ].map((t) => el('li', { texte: t })));
  dire('sources', `Calcul du ${C.dateFr(R.calcul)}${R.photos.length ? ` ; ${C.photosFr(R.photos)}` : ''}. ${R.sources}`);
}

// ═════════ Sorties ═════════
const sorties = () => import('./sorties.mjs');
function donner(octets, nom, type) {
  const a = el('a', { href: URL.createObjectURL(new Blob([octets], { type })), download: nom }); doc.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  dire('message', `Fichier prêt : ${nom}`);
}
async function sortir(bouton, f) { if (bouton.getAttribute('aria-busy')) return; bouton.setAttribute('aria-busy', 'true'); dire('message', 'Préparation…'); try { await f(await sorties()); } catch { dire('message', 'Le fichier n’a pas pu être préparé. Vérifiez votre connexion à Internet, puis recommencez.'); } bouton.removeAttribute('aria-busy'); }
const titreSortie = () => C.direSelection(R, LIGNES, NOM).titre + (LIGNES.length ? '' : ` ${R.nom}`);
$('b-tableur').addEventListener('click', (e) => sortir(e.currentTarget, async (X) => donner(await X.tableur(X.feuilles(R, S, LIGNES, NOM)), `${X.nomFichier(titreSortie())}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')));
$('b-earth').addEventListener('click', (e) => sortir(e.currentTarget, async (X) => {
  const routes = [...S.routes.keys()].filter((r) => R.contours.includes(r)), l = new Map(); let n = 0;
  if (!routes.length) { dire('message', 'Aucun contour à dessiner : les PR de cette route ne sont pas connus.'); return; }
  for (const r of routes) { l.set(r, await contours(r)); dire('message', `Préparation… ${++n} route${n > 1 ? 's' : ''} sur ${routes.length}`); }
  donner(await X.kmz(X.kml(R, S, LIGNES, NOM, l)), `${X.nomFichier(titreSortie())}.kmz`, 'application/vnd.google-earth.kmz');
}));
async function preparerImpression() { const X = await sorties(); $('impression').innerHTML = X.impression(R, S, LIGNES, NOM); return X; }
$('b-imprimer').addEventListener('click', (e) => sortir(e.currentTarget, async () => { const X = await preparerImpression(), t = doc.title; doc.title = X.nomFichier(titreSortie()); dire('message', ''); print(); doc.title = t; }));
let SORTIES = null; addEventListener('beforeprint', () => { if (R && S && SORTIES) $('impression').innerHTML = SORTIES.impression(R, S, LIGNES, NOM); });
$('b-lien').addEventListener('click', async () => {
  const lien = location.href.split('#')[0] + ecrireAdresse({ reseau: R.id, lignes: LIGNES, nom: NOM });
  try { await navigator.clipboard.writeText(lien); dire('message', LIGNES.length ? 'Lien copié : il ouvre cette sélection.' : 'Lien copié.'); } catch { dire('message', `Copiez cette adresse : ${lien}`); }
});

// ═════════ Boutons et onglets ═════════
$('choisir').addEventListener('click', () => ($('panneau').hidden ? ouvrirPanneau() : fermerPanneau()));
$('fermer').addEventListener('click', fermerPanneau); $('voir').addEventListener('click', fermerPanneau);
$('tout').addEventListener('click', () => { avant = LIGNES; LIGNES = []; NOM = ''; $('nom').value = ''; dessinerLignes(); calculer({ recadrer: true }); annoncer(); proposerAnnuler('Tout le réseau est affiché.'); $('t-panneau').focus({ preventScroll: true }); });
$('nom').addEventListener('change', () => { NOM = $('nom').value.trim(); calculer(); });
const onglets = ['o-route', 'o-commune'];
for (const o of onglets) {
  $(o).addEventListener('click', () => { VUE = o.slice(2); tableaux(); });
  $(o).addEventListener('keydown', (e) => { const i = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (i) { e.preventDefault(); const s = onglets[(onglets.indexOf(o) + i + 2) % 2]; VUE = s.slice(2); tableaux(); $(s).focus(); } });
}
for (const f of ['plan', 'photo']) $(`fond-${f}`).addEventListener('click', () => { for (const g of ['plan', 'photo']) $(`fond-${g}`).setAttribute('aria-pressed', String(f === g)); $('bloc-carte').classList.toggle('sur-photo', f === 'photo'); CARTE?.fond(f); });
$('cadrer').addEventListener('click', () => CARTE?.toutVoir()); $('localiser').addEventListener('click', () => CARTE?.localiser());
/** Au téléphone, la carte s'ouvre en grand ; le reste de la page attend derrière. */
function carteEnGrand(oui) {
  const b = $('bloc-carte'); if (b.classList.contains('plein') === oui) return;
  b.classList.toggle('plein', oui); doc.body.classList.toggle('fige', oui); $('carte-fermer').hidden = !oui; dire('etat-carte', '');
  for (const x of [doc.querySelector('header'), $('resultat'), $('panneau'), doc.querySelector('.bloc-tableaux'), doc.querySelector('.savoir'), doc.querySelector('nav')]) if (x) x.inert = oui;
  if (oui) { b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); } else { b.removeAttribute('role'); b.removeAttribute('aria-modal'); }
  CARTE?.libre(oui); (oui ? $('carte-fermer') : $('carte-ouvrir')).focus({ preventScroll: true });
}
$('carte-ouvrir').addEventListener('click', () => carteEnGrand(true)); $('carte-fermer').addEventListener('click', () => carteEnGrand(false));
doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('bloc-carte').classList.contains('plein')) carteEnGrand(false); });
doc.querySelector('.lien-evitement').addEventListener('click', (e) => { e.preventDefault(); $('principal').focus(); });              // sans toucher à l'adresse : elle porte la sélection
addEventListener('hashchange', () => { const a = lireAdresse(location.hash); if (!R || !a.reseau) return; if (a.reseau && a.reseau !== R.id) { location.reload(); return; } LIGNES = a.lignes; NOM = a.nom; $('nom').value = NOM; dessinerLignes(); calculer({ recadrer: true }); if (LIGNES.length) ouvrirPanneau(false); annoncer(); });

await demarrer();
// Ctrl+P sans passer par le bouton : la page à imprimer doit déjà être chargée.
if (R) (window.requestIdleCallback || setTimeout)(async () => { SORTIES = await sorties().catch(() => null); });
