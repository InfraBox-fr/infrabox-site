// Page « Matériel de balisage » (24/12/2026) : choisir un schéma, régler deux ou trois valeurs, lire la liste à charger.
// Tout se calcule dans le navigateur : rien n'est envoyé. Le calcul est dans calcul.mjs, les valeurs dans valeurs.mjs.
import { feuille } from '../../publication-arretes/js/dessin-chantier.mjs';
import { nettoyerAuRetour } from '../../publication-arretes/js/impression.mjs';
import { FAMILLES, SCHEMAS, PLANS } from './plans.mjs';
import { STATUTS, GAMMES, POIDS_DES_BLOCS, VALEURS } from './valeurs.mjs';
import { additionner, calculer, fr, optionsDessin, reglagesDe, reglagesUtiles, vitessesDe } from './calcul.mjs';
import { ecrireAdresse, lireAdresse, SCHEMAS_MAX } from './adresse.mjs';
import { AIDE, aRegler, csv, explication, nomDeFichier, parGroupe, quantiteDite, sourcesDites, texte, titreDit } from './sorties.mjs';

const $ = s => document.querySelector(s);
// ponctuation française : pas de retour à la ligne avant « : » ni dans les guillemets
const typo = x => String(x).replace(/« /g, '«\u00a0').replace(/ ([»:;!?])/g, '\u00a0$1').replace(/ (km\/h|kg)/g, '\u00a0$1');
const esc = x => typo(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let blocs = [], actif = 0, choix = null, famille = FAMILLES[0].id, calculs = [], lignes = [];   // choix : null | 'nouveau' | n° du schéma à remplacer
const dessin = (id, r) => { const x = SCHEMAS.get(id); return feuille(x.titre, x.dessin(r ? optionsDessin(id, r) : {}), x.pied); };
const DU_FOURGON = ['nuit', 'blocs', 'blocsPied', 'poidsBloc'];
const lettre = i => String.fromCharCode(65 + i);

// Le schéma et la liste ne montrent pas le même matériel le long du chantier : le dire, à l'écran comme sur l'imprimé
const autre = b => { const d = calculer(b.schema, b).dessine; return d ? `<p class="petit dessine">${esc(d)}</p>` : ''; };

// --- 1. Choisir ---------------------------------------------------------------------------------------------------------------
function rendreChoix() {
  const ouvert = !blocs.length || choix !== null, f = FAMILLES.find(x => x.id === famille);
  $('#choisir').hidden = !ouvert;
  $('#mise-en-page').hidden = !blocs.length;
  document.body.classList.toggle('choix-ouvert', ouvert);
  if (ouvert) {
    $('#t-choisir').textContent = choix === 'nouveau' ? 'Ajouter un schéma au même fourgon' : 'Quelle situation ?';
    $('#fermer-choix').hidden = !blocs.length;
    $('#familles').innerHTML = FAMILLES.map(x => `<button type="button" class="ch-choix" data-famille="${x.id}" aria-pressed="${x.id === famille}">${esc(x.titre)}</button>`).join('');
    const pris = new Set(blocs.filter((b, i) => i !== choix).map(b => b.schema));
    $('#vignettes').innerHTML = f.schemas.map(x => `<button type="button" class="vignette" data-schema="${x.id}" ${pris.has(x.id) ? 'disabled' : ''}><span class="image" aria-hidden="true">${dessin(x.id)}</span><span class="t">${esc(x.titre)}</span>${pris.has(x.id) ? '<span class="d">déjà dans la liste</span>' : ''}</button>`).join('');
  }
  $('#choisis').innerHTML = blocs.map((b, i) => {
    const x = SCHEMAS.get(b.schema), seul = blocs.length === 1;
    return `<li class="choisi ${i === actif ? 'actif' : ''}"><button type="button" class="image" data-agrandir="${i}" aria-expanded="false" aria-label="Agrandir le schéma : ${esc(x.titre)}"><span aria-hidden="true">${dessin(b.schema, reglagesDe(b.schema, b))}</span></button>
      <div><p class="t">${seul ? '' : `<span class="lettre">${lettre(i)}</span> `}${esc(x.titre)}</p>
      <div class="ch-boutons">${seul ? '' : `<button type="button" class="ch-choix" data-regler="${i}" aria-pressed="${i === actif}">Régler</button>`}<button type="button" class="ch-b2" data-changer="${i}">Changer</button>${seul ? '' : `<button type="button" class="ch-b2" data-retirer="${i}" aria-label="Retirer : ${esc(x.titre)}">Retirer</button>`}</div></div>${autre(b)}</li>`;
  }).join('');
  $('#ajouter').hidden = blocs.length >= SCHEMAS_MAX;
}

// --- 2. Régler ------------------------------------------------------------------------------------------------------------------
const pas = (k, r, { nom, unite, pas: p, min, max, aide = '' }) => `<div class="reglage"><label for="r-${k}">${esc(nom)}</label>
  <div class="pas"><button type="button" data-pas="${k}" data-de="${-p}" data-min="${min}" data-max="${max}" aria-label="Moins : ${esc(nom)}">−</button><input id="r-${k}" class="ch-champ" data-reglage="${k}" type="text" inputmode="decimal" autocomplete="off" value="${fr(r[k]).replace(/\s/g, '')}"><button type="button" data-pas="${k}" data-de="${p}" data-min="${min}" data-max="${max}" aria-label="Plus : ${esc(nom)}">+</button>${unite ? `<span class="unite">${unite}</span>` : ''}</div><div class="petit" data-aide="${k}">${aide}</div></div>`;
const liste = (k, nom, options, valeur) => `<div class="reglage"><label for="r-${k}">${esc(nom)}</label><select id="r-${k}" class="ch-champ" data-reglage="${k}">${options.map(([v, t]) => `<option value="${v}" ${String(v) === String(valeur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
const bascule = (k, nom, options, valeur) => `<fieldset class="reglage bascule"><legend>${esc(nom)}</legend><div>${options.map(([v, t]) => `<label class="ch-choix"><input type="radio" name="${k}" data-reglage="${k}" value="${v}" ${String(v) === String(valeur) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>`;
const vitesseDite = v => (v ? `${vitessesDe(v).join(' puis ')} km/h` : 'pas de limite posée');
function aideEspacement(r) {
  const p = r.proposes.espacement;
  return r.espacement === p.valeur ? `${esc(STATUTS[p.statut])} (${esc(p.route)})` : `votre réglage <button type="button" class="ch-b3" data-defaut="espacement">revenir à ${fr(p.valeur)} m</button>`;
}
function aideBiseau(r) {
  const p = r.proposes.biseau;
  return r.biseau === p.valeur ? esc(p.dit || '') : `votre réglage <button type="button" class="ch-b3" data-defaut="biseau">revenir à ${fr(p.valeur)} m</button>`;
}
// Poids d'un bloc : les deux modèles publiés à portée de doigt, ou un poids saisi
const modeles = r => `<span class="modeles">${POIDS_DES_BLOCS.map(([kg, nom]) => `<button type="button" class="ch-choix" data-bloc="${kg}" aria-pressed="${r.poidsBloc === kg}">${kg} kg, ${nom}</button>`).join('')}</span>`;
let replis = false;
function rendreReglages() {
  const b = blocs[actif];
  if (!b) return;
  const id = b.schema, p = PLANS[id], r = reglagesDe(id, b), u = reglagesUtiles(id, b), l = [], plus = [];
  const rangs = [...p.vitesses.includes(r.vitesses) ? p.vitesses : [r.vitesses, ...p.vitesses]];
  if (u.longueur) l.push(pas('longueur', r, { nom: p.longueurNom || 'Longueur du chantier', unite: 'm', pas: p.longueur >= 500 ? 100 : p.longueur >= 100 ? 50 : 10, min: 0, max: 100000 }));
  if (u.vitesses) l.push(liste('vitesses', 'Vitesse limitée à', rangs.map(v => [v, vitesseDite(v)]), r.vitesses));
  if (u.sens) l.push(liste('sens', p.sensNom || 'Sens de circulation déviés', (p.sensChoix || ['un seul', 'les deux']).map((t, i) => [i + 1, t]), r.sens));
  if (u.tournants) l.push(pas('tournants', r, { nom: 'Changements de direction sur la déviation', unite: '', pas: 1, min: 0, max: 50, aide: p.sens ? 'dans un sens ; une flèche à chacun' : 'une flèche à chacun' }));
  if (p.rues?.min) l.push(pas('rues', r, { nom: p.rues.nom, unite: '', pas: 1, min: p.rues.min, max: 30 }));
  if (u.long) l.push(bascule('long', p.longNom || 'Le long du chantier', p.long.map(c => [c, { K5a: 'cônes', K5c: 'balises K5c', K16: 'séparateurs K16' }[c]]), r.long));
  if (u.espacement) l.push(pas('espacement', r, { nom: '1 cône ou balise tous les', unite: 'm', pas: 1, min: 1, max: 50, aide: aideEspacement(r) }));
  if (u.largeur) plus.push(pas('largeur', r, { nom: p.fermer ? 'Largeur à fermer' : 'Largeur fermée', unite: 'm', pas: 0.5, min: 0.5, max: 30, aide: p.fermer ? 'pour une fermeture complète' : '' }));
  if (u.nuit) l.push(`<fieldset class="reglage bascule"><legend>Balisage en place</legend><div><label class="ch-choix"><input type="radio" name="nuit" value="" ${r.nuit ? '' : 'checked'}><span>le jour</span></label><label class="ch-choix"><input type="radio" name="nuit" value="1" ${r.nuit ? 'checked' : ''}><span>la nuit aussi</span></label></div></fieldset>`);
  if (u.rues && !p.rues.min) plus.push(pas('rues', r, { nom: p.rues.nom, unite: '', pas: 1, min: 0, max: 30 }));
  if (u.biseau) plus.push(pas('biseau', r, { nom: 'Longueur du biseau', unite: 'm', pas: 10, min: 0, max: 1000, aide: aideBiseau(r) }));
  if (u.espacementBiseau) plus.push(pas('espacementBiseau', r, { nom: 'Dans le biseau, 1 cône tous les', unite: 'm', pas: 1, min: 1, max: 50, aide: r.espacementBiseau === r.espacement ? 'comme le long du chantier' : 'votre réglage' }));
  if (u.gamme) plus.push(liste('gamme', 'Taille des panneaux', Object.entries(GAMMES).map(([k, g]) => [k, g.nom]), r.gamme));
  if (u.reserve) plus.push(pas('reserve', r, { nom: 'Cônes en plus', unite: '', pas: 1, min: 0, max: 500 }));
  const aide = k => (r[k] === VALEURS[k].valeur ? esc(STATUTS[VALEURS[k].statut]) : 'votre réglage');
  if (u.blocs) plus.push(pas('blocs', r, { nom: 'Blocs de lest par panneau', unite: '', pas: 1, min: 0, max: 20, aide: aide('blocs') }));
  if (u.blocsPied) plus.push(pas('blocsPied', r, { nom: 'Blocs de lest par pied de K2 ou de K8', unite: '', pas: 1, min: 0, max: 20, aide: aide('blocsPied') }));
  if (u.poidsBloc) plus.push(pas('poidsBloc', r, { nom: 'Poids d’un bloc de lest', unite: 'kg', pas: 1, min: 1, max: 100, aide: modeles(r) }));
  $('#t-regler').textContent = blocs.length > 1 ? `Votre chantier : schéma ${lettre(actif)}` : 'Votre chantier';
  $('#reglages').innerHTML = (l.length ? `<div class="grille">${l.join('')}</div>` : '<p class="petit">Rien à régler pour ce schéma : le matériel ne dépend pas de la longueur.</p>') + (plus.length ? `<details id="plus-reglages" ${replis ? 'open' : ''}><summary>Plus de réglages</summary><div class="grille">${plus.join('')}</div></details>` : '');
}

// --- 3. Lire et pointer -----------------------------------------------------------------------------------------------------------
// Les cases cochées restent dans ce navigateur, pour cette liste : l'écran qui s'éteint pendant le chargement ne les efface pas.
// Une quantité qui change décoche sa ligne.
const CLE = 'infracarto-materiel-coches';
const lireCoches = () => { try { const x = JSON.parse(localStorage.getItem(CLE) || '{}'); return x.schemas === blocs.map(b => b.schema).join('+') && x.l && typeof x.l === 'object' ? x.l : {}; } catch { return {}; } };
const garderCoches = l => { try { localStorage.setItem(CLE, JSON.stringify({ schemas: blocs.map(b => b.schema).join('+'), l })); } catch { /* navigation privée : les cases durent le temps de la page */ } };
let coches = {};
const compte = l => `${l.quantite}|${l.plus}`, pointable = l => l.code !== 'lestTotal' && l.code !== 'lestInconnu', estCochee = l => coches[l.cle] === compte(l);
const statut = l => (aRegler(l) ? `<span class="statut">${esc(STATUTS[l.statut])}</span>` : '');
const nombre = l => (l.code === 'lestInconnu' ? '<span class="demande">à demander</span>' : `${l.quantite ? `<b>${fr(l.quantite)}</b>` : ''}${l.plus ? `<span class="plus">+ ${fr(l.plus)}</span>` : ''}${l.unite ? `<span class="u">${esc(l.unite)}</span>` : ''}`);
function rendreLigne(l) {
  const dit = `<span class="q">${nombre(l)}</span><span class="nom"><span class="t">${esc(l.libelle)}</span><span class="d">${l.detail ? `<span>${esc(l.detail)}</span>` : ''}${statut(l)}${l.plus && !(l.quantite && !l.detailPlus) ? `<span class="b"><i>selon le besoin</i>${l.detailPlus ? ` : ${esc(l.detailPlus)}` : ''}</span>` : ''}</span></span>`;
  return pointable(l) ? `<li><label class="ligne"><input type="checkbox" data-coche="${esc(l.cle)}" ${estCochee(l) ? 'checked' : ''}>${dit}</label></li>` : `<li><div class="ligne ${l.code === 'lestTotal' ? 'total' : 'sans-case'}">${dit}</div></li>`;
}
function rendreAvance() {
  const l = lignes.filter(pointable), n = l.filter(estCochee).length;
  $('#avance').textContent = n ? `${n} sur ${l.length} chargé${n > 1 ? 's' : ''}` : 'Touchez une ligne quand c’est chargé.';
  $('#decocher').hidden = !n;
}
const uniques = () => [...new Map(calculs.flatMap(c => [...c.alertes.map(t => [t, true]), ...c.aussi.map(t => [t, false])])).entries()].map(([t, a]) => [t, a]);
function rendreListe() {
  calculs = blocs.map(b => calculer(b.schema, b));
  lignes = calculs.length ? additionner(calculs) : [];
  const notes = uniques(), alertes = notes.filter(([, a]) => a), aussi = notes.filter(([, a]) => !a);
  $('#alertes').innerHTML = alertes.map(([t]) => `<p class="ch-encadre ch-a-verifier">${esc(t)}</p>`).join('');
  $('#lignes').innerHTML = parGroupe(lignes).map(([g, nom, l]) => `<section aria-labelledby="g-${g}"><h3 id="g-${g}">${esc(nom)}</h3><ul>${l.map(rendreLigne).join('')}</ul></section>`).join('');
  $('#aussi').innerHTML = aussi.length ? `<h3>À prévoir aussi</h3><ul class="simple">${aussi.map(([t]) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  $('#sources-liste').innerHTML = sourcesDites(calculs, lignes).map(([noms, source]) => `<li><b>${esc(noms)}</b> : ${esc(source)}.</li>`).join('');
  rendreAvance();
}
function maj({ reglages = true, choisis = false } = {}) {
  if (reglages) rendreReglages();
  if (choisis) rendreChoix();
  rendreListe();
  const a = ecrireAdresse(blocs);
  if (a !== location.hash) history.replaceState(null, '', a || location.pathname + location.search);
}
function ouvrirAdresse() {
  blocs = lireAdresse(location.hash); actif = 0; choix = null; coches = lireCoches();
  if (blocs[0]) famille = SCHEMAS.get(blocs[0].schema).famille;
  maj({ choisis: true });
}

// --- Gestes ---------------------------------------------------------------------------------------------------------------------
const dire = t => { $('#message').textContent = t; };
const aller = s => $(s).scrollIntoView({ block: 'start' });
document.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.famille) { famille = d.famille; rendreChoix(); $(`[data-famille="${famille}"]`).focus(); }
  else if (d.schema) {
    const garde = Object.fromEntries(DU_FOURGON.filter(k => blocs[0]?.[k] !== undefined).map(k => [k, blocs[0][k]]));
    if (typeof choix === 'number') { blocs[choix] = { schema: d.schema, ...garde }; actif = choix; } else { blocs.push({ schema: d.schema, ...garde }); actif = blocs.length - 1; }
    choix = null; coches = lireCoches(); maj({ choisis: true }); aller('#mise-en-page'); $('#t-regler').focus({ preventScroll: true });
  } else if (d.changer) { choix = Number(d.changer); famille = SCHEMAS.get(blocs[choix].schema).famille; rendreChoix(); aller('#choisir'); $('#t-choisir').focus({ preventScroll: true }); }
  else if (b.id === 'ajouter') { choix = 'nouveau'; rendreChoix(); aller('#choisir'); $('#t-choisir').focus({ preventScroll: true }); }
  else if (b.id === 'fermer-choix') { choix = null; rendreChoix(); }
  else if (d.regler) { actif = Number(d.regler); maj({ choisis: true }); $('#t-regler').focus(); }
  else if (d.retirer) { blocs.splice(Number(d.retirer), 1); actif = 0; coches = {}; maj({ choisis: true }); $('#t-regler').focus(); }
  else if (d.agrandir) { const c = b.closest('.choisi'), g = c.classList.toggle('agrandi'); b.setAttribute('aria-expanded', String(g)); b.setAttribute('aria-label', b.getAttribute('aria-label').replace(/^\S+/, g ? 'Réduire' : 'Agrandir')); }
  else if (d.pas) {
    const r = reglagesDe(blocs[actif].schema, blocs[actif]), de = Number(d.de), p = Math.abs(de), n = r[d.pas] / p;
    // le pas suivant tombe sur un multiple : 12 m → 20 m, puis 30 m
    const v = Math.min(Number(d.max), Math.max(Number(d.min), (de > 0 ? Math.floor(n + 1e-9) + 1 : Math.ceil(n - 1e-9) - 1) * p));
    poser(d.pas, v); maj({ choisis: d.pas === 'longueur' ? false : true }); $(`[data-pas="${d.pas}"][data-de="${d.de}"]`)?.focus();
  } else if (d.bloc) { poser('poidsBloc', Number(d.bloc)); maj(); $(`[data-bloc="${d.bloc}"]`)?.focus(); }
  else if (d.defaut) { delete blocs[actif][d.defaut]; if (d.defaut === 'espacement') delete blocs[actif].espacementBiseau; maj(); $(`#r-${d.defaut}`)?.focus(); }
  else if (b.id === 'decocher') { coches = {}; garderCoches(coches); rendreListe(); $('#avance').focus(); }
  else if (b.id === 'imprimer') imprimer();
  else if (b.id === 'copier') { copier(texte(calculs, lignes), 'Liste copiée : collez-la dans un message.'); document.dispatchEvent(new CustomEvent('infracarto:mesure', { detail: 'fini' })); }
  else if (b.id === 'copier-lien') copier(location.href, 'Lien copié : il rouvre cette liste.');
  else if (b.id === 'telecharger') telecharger();
});
// La nuit, et le lest que l'équipe emploie, valent pour le fourgon entier, donc pour tous les schémas ; v absent : valeur proposée
function poser(k, v) {
  for (const b of DU_FOURGON.includes(k) ? blocs : [blocs[actif]]) { if (v === undefined) delete b[k]; else b[k] = v; }
}
document.addEventListener('input', ev => {
  const t = ev.target, k = t.dataset.reglage;
  if (t.dataset.coche) { const l = lignes.find(x => x.cle === t.dataset.coche); if (t.checked) coches[l.cle] = compte(l); else delete coches[l.cle]; garderCoches(coches); rendreAvance(); return; }
  if (!k || t.tagName === 'SELECT' || t.type === 'radio') return;
  const n = t.value.trim().replace(',', '.').replace(/\s/g, '');
  if (n === '' || !Number.isFinite(Number(n))) return;             // en cours de frappe : la liste garde la dernière valeur lisible
  poser(k, Number(n)); maj({ reglages: false });
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.name === 'nuit') { poser('nuit', t.value === '1'); maj(); $('input[name=nuit]:checked')?.focus(); return; }
  if (!t.dataset.reglage) return;
  if (t.type === 'radio') { const k = t.dataset.reglage; poser(k, t.value); maj({ choisis: true }); $(`input[name=${k}]:checked`)?.focus(); return; }
  const suite = document.activeElement?.id;                       // la touche Tab a déjà choisi le champ suivant : on le lui rend
  if (t.tagName === 'SELECT') poser(t.dataset.reglage, t.value);
  else if (t.value.trim() === '') poser(t.dataset.reglage);
  maj({ choisis: t.tagName === 'SELECT' });
  if (suite) document.getElementById(suite)?.focus();
});
document.addEventListener('toggle', ev => { if (ev.target.id === 'plus-reglages') replis = ev.target.open; }, true);
window.addEventListener('hashchange', ouvrirAdresse);

async function copier(t, dit) {
  try { await navigator.clipboard.writeText(t); dire(dit); } catch {
    // vieux navigateur ou page sans https : la copie d'avant
    const z = document.createElement('textarea'); z.value = t; z.className = 'cache-visuel'; document.body.append(z); z.select();
    const ok = document.execCommand('copy'); z.remove(); dire(ok ? dit : 'La copie n’est pas permise ici : utilisez « Imprimer » ou « Tableau ».');
  }
}
function telecharger() {
  const a = document.createElement('a'), u = URL.createObjectURL(new Blob([csv(calculs, lignes)], { type: 'text/csv;charset=utf-8' }));
  a.href = u; a.download = nomDeFichier(calculs); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  dire('Tableau téléchargé.');
}

// Une page A4 : le schéma, la liste avec des cases à cocher au stylo, ce qu'il faut prévoir aussi
function pageImprimee() {
  const notes = uniques();
  return `<div class="feuille n${calculs.length} ${lignes.length + 2 * notes.length > 22 ? 'serree' : ''}"><h1>Matériel de balisage</h1>${calculs.map((c, i) => `<p class="titre">${esc(titreDit(c, i, calculs.length))}</p>`).join('')}
  <div class="corps"><div class="dessins">${blocs.map((b, i) => `<figure>${dessin(b.schema, calculs[i].reglages)}${calculs.length > 1 ? `<figcaption>${lettre(i)}</figcaption>` : ''}${calculs[i].dessine ? `<p class="dessine">${esc(calculs[i].dessine)}</p>` : ''}</figure>`).join('')}</div>
  <div><table><thead><tr><th></th><th>Nombre</th><th>Matériel</th></tr></thead>${parGroupe(lignes).map(([, nom, l]) => `<tbody><tr class="groupe"><th colspan="3">${esc(nom)}</th></tr>${l.map(x => `<tr><td class="case">${pointable(x) ? '☐' : ''}</td><td class="q">${esc(quantiteDite(x))}</td><td>${esc(x.libelle)}<span>${esc(explication(x))}${aRegler(x) ? ` (${esc(STATUTS[x.statut])})` : ''}</span></td></tr>`).join('')}</tbody>`).join('')}</table>
  ${notes.length ? `<ul>${notes.map(([t]) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}<p class="bas">${esc(AIDE)} « + » : à prendre selon le besoin. InfraCarto, outil gratuit.</p></div></div></div>`;
}
let finImpression = null;
function imprimer() {
  finImpression?.();
  $('#zone-impression').innerHTML = pageImprimee();
  finImpression = nettoyerAuRetour(document, () => { $('#zone-impression').innerHTML = ''; });
  window.print();
}

ouvrirAdresse();
