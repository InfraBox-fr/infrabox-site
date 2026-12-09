// Page du module : choix de la commune, paramètres de l'arrêté, lancement du calcul, résultats.

import { CATEGORIES, LIBELLES_CATEGORIES, RESPONSABLES, CHAUSSEE_DEFAUT, RESPONSABLES_PUBLICS_VOIE, PARAMS_DEFAUT } from './moteur.js';
import * as Param from './parametres.js';
import { COULEURS, telechargerFichier, geojson, csv, kml, courrier } from './exports.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const m2 = v => (Number.isFinite(v) ? Math.round(v).toLocaleString('fr-FR') : '—');
const lienSur = u => (/^https?:\/\//.test(u || '') ? u : null);

const REGLES = {
  R8: 'Zone U du PLU : le propriétaire prend tout son terrain (L134-6 3°)',
  R11: 'Une seule obligation : celle du gestionnaire de la voie (L134-10)',
  R13: 'Le propriétaire est lui-même tenu à cet endroit : la surface commune est à lui (L131-13 al. 1)',
  R14: "Parcelle d'un tiers non tenu : partage au plus proche de l'origine de chaque obligation (L131-13 al. 2), grille de 2 m",
  R15: 'Domaine non cadastré : gestionnaire de la voie la plus proche, ou « à identifier »',
};
// Seuil des massifs pour la reconstruction de secours (CADRE-JURIDIQUE.md, § 1.2, annexe 2 de l'AM du 6/02/2024).
const SEUIL_MASSIF = { '04': 4, '09': 4, 11: 4, 13: 4, 30: 4, 34: 4, 46: 4, 48: 4, 66: 4, 83: 4, 84: 4, '05': 1, 24: 1, 17: 1 };
const ETAPES = [
  ['commune', 'Commune'], ['zonage', 'Zonage des OLD'], ['routes', 'Routes (BD TOPO)'], ['fer', 'Voies ferrées'],
  ['parcelles', 'Cadastre'], ['constructions', 'Constructions'], ['moteur', 'Moteur GEOS'],
  ['preparation', 'Préparation'], ['calcul', 'Calcul par tuiles'],
];

let COMMUNE = null;
let RESULTAT = null;
let CARTE = null, COUCHES = {};
let SUGG = [], SUGG_I = -1, SUGG_T = null;
let TRI = { cle: 'section', sens: 1 };

// ------------------------------------------------------------------------------------------------------------
// 1. La commune (API Géo, comme sur le site InfraBox)
// ------------------------------------------------------------------------------------------------------------
const champ = $('#commune'), liste = $('#suggestions');
champ.addEventListener('input', () => suggerer(champ.value));
champ.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!SUGG.length) return;
    ev.preventDefault();
    montrer(SUGG, (SUGG_I + (ev.key === 'ArrowDown' ? 1 : -1) + SUGG.length) % SUGG.length);
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    if (SUGG.length) choisir(SUGG[Math.max(0, SUGG_I)]);
  } else if (ev.key === 'Escape') montrer([]);
});
champ.addEventListener('blur', () => setTimeout(() => montrer([]), 150));

function suggerer(q) {
  clearTimeout(SUGG_T);
  const t = String(q || '').trim();
  if (t.length < 2) { montrer([]); return; }
  SUGG_T = setTimeout(async () => {
    try {
      const champApi = /^\d{5}$/.test(t) ? 'codePostal' : 'nom';
      const r = await fetch(`https://geo.api.gouv.fr/communes?${champApi}=${encodeURIComponent(t)}&fields=nom,code,codeDepartement,codesPostaux,population&boost=population&limit=7`);
      const j = r.ok ? await r.json() : [];
      if (champ.value.trim() === t) montrer(j.map(c => ({ insee: c.code, nom: c.nom, dep: c.codeDepartement, cp: (c.codesPostaux || [])[0] || '' })));
    } catch { montrer([]); }
  }, 200);
}
function montrer(l, i = 0) {
  SUGG = l; SUGG_I = l.length ? i : -1;
  liste.innerHTML = l.map((c, k) => `<li role="option" id="sugg-${k}" aria-selected="${k === SUGG_I}"><button type="button" data-k="${k}"><strong>${esc(c.nom)}</strong> <span class="petit">(${esc(c.dep)}) · ${esc(c.cp)} · ${esc(c.insee)}</span></button></li>`).join('');
  liste.classList.toggle('cache', !l.length);
  champ.setAttribute('aria-expanded', String(!!l.length));
  if (SUGG_I >= 0) champ.setAttribute('aria-activedescendant', `sugg-${SUGG_I}`); else champ.removeAttribute('aria-activedescendant');
}
liste.addEventListener('mousedown', ev => ev.preventDefault());
liste.addEventListener('click', ev => { const b = ev.target.closest('button[data-k]'); if (b) choisir(SUGG[Number(b.dataset.k)]); });

async function choisir(c) {
  montrer([]);
  COMMUNE = c;
  champ.value = `${c.nom} (${c.dep})`;
  $('#commune-choisie').textContent = `Commune retenue : ${c.nom}, code INSEE ${c.insee}, département ${c.dep}.`;
  await Param.chargerBase();
  rendreDepartement();
  history.replaceState(null, '', `#insee=${c.insee}`);
}

// ------------------------------------------------------------------------------------------------------------
// 2. Le département et son arrêté
// ------------------------------------------------------------------------------------------------------------
function rendreDepartement() {
  const dep = COMMUNE.dep;
  const f = Param.fiche(dep);
  const box = $('#statut-departement');
  $('#s-departement').classList.remove('cache');
  $('#s-resultats').classList.add('cache');
  if (!f) {
    box.innerHTML = `<p class="alerte rouge">Le département ${esc(dep)} n'est pas dans la base des arrêtés.</p>`;
    ['#s-largeurs', '#s-options'].forEach(s => $(s).classList.add('cache'));
    return;
  }
  const a = f.arrete;
  const liens = a ? [['Page de l’arrêté', a.url], ['Texte (PDF)', a.url_pdf], ...Object.entries(a.autres_url || {}).map(([k, u]) => [k.replace('url_pdf_', 'PDF ').replace('_', ' '), u])]
    .filter(([, u]) => lienSur(u)).map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(' · ') : '';
  const statut = {
    oui: ['verte', 'Département soumis aux OLD', 'Les obligations s’appliquent dans les bois et forêts et à moins de 200 m d’eux.'],
    partiel: ['orange', 'Département soumis en partie', 'Seuls certains massifs sont classés (L132-1) : si la commune n’est pas dans le zonage de l’IGN, rien n’est calculé.'],
    non: ['rouge', 'Département non soumis aux OLD', 'Ni bande le long des voies ni rayon de 50 m au titre du code forestier (L134-1). Reste à vérifier un éventuel plan de prévention des risques d’incendie de forêt (PPRIF) ou un arrêté pris au titre de L131-11. Le calcul s’arrête ici.'],
  }[f.soumis] || ['orange', 'Statut inconnu', ''];
  box.innerHTML = `
    <div class="alerte ${statut[0]}"><strong>${esc(f.nom)} (${esc(f.dep)}) : ${esc(statut[1])}.</strong> ${esc(statut[2])}</div>
    <p class="petit"><strong>Périmètre :</strong> ${esc(f.perimetre)}</p>
    ${a ? `<p><strong>Arrêté :</strong> ${esc(a.titre)}${a.date ? ` (${esc(new Date(a.date).toLocaleDateString('fr-FR'))})` : ''}<br>${liens}</p>` : ''}
    <p>Confiance dans notre lecture de l’arrêté : <span class="badge ${esc(f.confiance)}">${esc(f.confiance || 'inconnue')}</span></p>
    ${f.remarques ? `<details><summary>Remarques de lecture</summary><p class="petit">${esc(f.remarques)}</p>${f.pistes_si_echec ? `<p class="petit"><em>${esc(f.pistes_si_echec)}</em></p>` : ''}</details>` : ''}`;
  const soumis = f.soumis === 'oui' || f.soumis === 'partiel';
  ['#s-largeurs', '#s-options'].forEach(s => $(s).classList.toggle('cache', !soumis));
  if (!soumis) return;
  $('#o-seuil').value = SEUIL_MASSIF[dep] ?? 0.5;
  rendreLargeurs();
}

// ------------------------------------------------------------------------------------------------------------
// 3. Les largeurs (paramétrables, gardées dans le navigateur)
// ------------------------------------------------------------------------------------------------------------
function rendreLargeurs() {
  const dep = COMMUNE.dep, f = Param.fiche(dep);
  const eff = Param.largeursEffectives(dep);
  const tb = $('#table-largeurs tbody');
  tb.innerHTML = CATEGORIES.map(c => {
    const l = f.largeurs[c], e = eff[c];
    const variantes = (l.variantes || []).filter(v => v.largeur_m !== null && v.largeur_m !== undefined);
    return `<tr>
      <th scope="row">${esc(LIBELLES_CATEGORIES[c])}</th>
      <td><input type="number" min="0" max="100" step="0.5" data-cat="${c}" value="${e.valeur ?? ''}" aria-label="Largeur pour ${esc(LIBELLES_CATEGORIES[c])}">
        ${e.valeur !== null && e.valeur !== undefined && Number(e.valeur) > 20 ? '<div class="petit">plafonnée à 20 m</div>' : ''}
        ${variantes.length ? `<div class="variantes">Autres valeurs de l’arrêté : ${variantes.map(v => `<button type="button" data-cat="${c}" data-v="${v.largeur_m}" title="${esc(v.libelle || '')}">${esc(String(v.largeur_m).replace('.', ','))} m</button>`).join('')}</div>` : ''}</td>
      <td><span class="badge ${e.source === 'utilisateur' ? 'utilisateur' : e.source === 'arrêté' ? 'arrete' : 'inconnue'}">${e.source === 'utilisateur' ? 'vous' : e.source}</span>
        ${e.source === 'utilisateur' && l.largeur_m !== null ? `<div class="petit">arrêté : ${esc(l.largeur_m)} m</div>` : ''}</td>
      <td class="petit">${esc(l.mesure_depuis || '—')}</td>
      <td class="petit">${l.citation || l.libelle ? `<details class="citation"><summary>${esc(l.libelle || 'citation')}</summary><blockquote>${esc(l.citation || '')}</blockquote>${l.note ? `<p>${esc(l.note)}</p>` : ''}${variantes.map(v => `<blockquote><strong>${esc(v.libelle || '')}</strong> : ${esc(v.citation || '')}</blockquote>`).join('')}</details>` : (l.note ? esc(l.note) : '—')}</td>
    </tr>`;
  }).join('');
  $('#rayon').value = Param.rayonEffectif(dep);
  const connues = CATEGORIES.filter(c => eff[c].valeur !== null && eff[c].valeur !== undefined && eff[c].valeur !== '').length;
  const a = f.arrete;
  const lien = a && (lienSur(a.url_pdf) || lienSur(a.url));
  $('#alerte-largeurs').innerHTML = connues === 0
    ? `<div class="alerte rouge"><strong>Les largeurs de cet arrêté ne sont pas connues</strong> : nous n’avons pas pu lire son texte.
       Saisissez-les ci-dessous à partir de l’arrêté préfectoral${lien ? ` (<a href="${esc(lien)}" target="_blank" rel="noopener">ouvrir l’arrêté</a>)` : ''} ; le calcul attend au moins une largeur.</div>`
    : (CATEGORIES.some(c => eff[c].valeur === null || eff[c].valeur === undefined)
      ? `<div class="alerte orange">Certaines catégories n’ont pas de largeur connue : elles ne seront pas calculées. Complétez-les si l’arrêté les fixe${lien ? ` (<a href="${esc(lien)}" target="_blank" rel="noopener">arrêté</a>)` : ''}.</div>` : '');
  $('#b-calculer').disabled = connues === 0;
  $('#etat-calcul').textContent = connues === 0 ? 'Saisissez au moins une largeur pour lancer le calcul.' : '';
}
$('#table-largeurs').addEventListener('change', ev => {
  const i = ev.target.closest('input[data-cat]');
  if (!i) return;
  const v = i.value.trim() === '' ? null : Number(i.value.replace(',', '.'));
  const arrete = Param.fiche(COMMUNE.dep).largeurs[i.dataset.cat].largeur_m;
  Param.enregistrerLargeur(COMMUNE.dep, i.dataset.cat, v === arrete ? undefined : v);
  rendreLargeurs();
});
$('#table-largeurs').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-v]');
  if (!b) return;
  Param.enregistrerLargeur(COMMUNE.dep, b.dataset.cat, Number(b.dataset.v));
  rendreLargeurs();
});
$('#rayon').addEventListener('change', ev => {
  const v = Number(ev.target.value);
  Param.enregistrerRayon(COMMUNE.dep, v === (Param.fiche(COMMUNE.dep).rayon_constructions_m || 50) ? undefined : v);
});
$('#b-reinit').addEventListener('click', () => { Param.reinitialiser(COMMUNE.dep); rendreLargeurs(); });
$('#b-export-param').addEventListener('click', () => telechargerFichier('parametrage-debroussaillement.json', Param.exporterParametrage(), 'application/json'));
$('#f-import-param').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  if (!f) return;
  try { const n = Param.importerParametrage(await f.text()); alert(`Paramétrage importé : ${n} département(s).`); if (COMMUNE) rendreLargeurs(); } catch (e) { alert(e.message); }
  ev.target.value = '';
});

// ------------------------------------------------------------------------------------------------------------
// 4. Options
// ------------------------------------------------------------------------------------------------------------
$('#chaussees').innerHTML = Object.entries(CHAUSSEE_DEFAUT).map(([n, v]) =>
  `<label>${esc(n)} <input type="number" min="0" max="40" step="0.5" data-nature="${esc(n)}" value="${v}"> m</label>`).join('');

function lireParams() {
  const dep = COMMUNE.dep;
  const eff = Param.largeursEffectives(dep);
  const largeurs = {};
  for (const c of CATEGORIES) { const v = eff[c].valeur; largeurs[c] = v === null || v === undefined || v === '' ? null : Number(v); }
  const chaussee = {};
  document.querySelectorAll('#chaussees input').forEach(i => { chaussee[i.dataset.nature] = Number(i.value) || CHAUSSEE_DEFAUT[i.dataset.nature]; });
  return {
    ...PARAMS_DEFAUT,
    largeurs,
    rayonConstructions: Number($('#rayon').value) || 50,
    chemins: document.querySelector('input[name=chemins]:checked').value,
    voiesDansParcellePrivees: $('#o-prive').checked,
    fer: $('#o-fer').checked,
    dfci: $('#o-dfci').checked,
    accotement: Number($('#o-accotement').value) || 0,
    chaussee,
    sourceConstructions: $('#o-constructions').value,
    sourceZonage: $('#o-zonage').value,
    seuilMassifHa: Number($('#o-seuil').value) || 0.5,
    soumis: Param.fiche(dep).soumis,
  };
}

// ------------------------------------------------------------------------------------------------------------
// Le calcul (Web Worker)
// ------------------------------------------------------------------------------------------------------------
let WORKER = null;
$('#b-calculer').addEventListener('click', lancer);

function lancer() {
  if (!COMMUNE) return;
  if (WORKER) WORKER.terminate();
  const params = lireParams();
  const av = $('#avancement');
  av.classList.remove('cache');
  av.innerHTML = ETAPES.map(([k, t]) => `<li data-etape="${k}"><span>${esc(t)}</span><span class="barre"><span></span></span><span class="msg"></span></li>`).join('');
  $('#b-calculer').disabled = true;
  $('#etat-calcul').textContent = 'Calcul en cours…';
  $('#s-resultats').classList.add('cache');
  const t0 = performance.now();
  WORKER = new Worker(new URL('./calcul-worker.js', import.meta.url), { type: 'module' });
  const marquer = (k, pct, msg, fini) => {
    const li = av.querySelector(`[data-etape="${k}"]`);
    if (!li) return;
    li.querySelector('.barre span').style.width = `${pct}%`;
    if (msg) li.querySelector('.msg').textContent = msg;
    if (fini) li.classList.add('fini');
  };
  WORKER.onmessage = ev => {
    const m = ev.data;
    if (m.type === 'progres') {
      if (m.etape === 'telechargement') {
        ['commune', 'zonage', 'routes', 'fer', 'parcelles', 'constructions'].forEach(k => marquer(k, 100, null, true));
        return;
      }
      marquer(m.etape, m.pct, m.message, m.pct >= 100);
      if (m.etape === 'calcul') marquer('preparation', 100, null, true);
    } else if (m.type === 'resultat') {
      ETAPES.forEach(([k]) => marquer(k, 100, null, true));
      const s = (performance.now() - t0) / 1000;
      $('#etat-calcul').textContent = `Terminé en ${nf(s, 0)} s.`;
      $('#b-calculer').disabled = false;
      WORKER.terminate(); WORKER = null;
      RESULTAT = m.res;
      RESULTAT.params = params;
      rendreResultats();
    } else if (m.type === 'erreur') {
      av.querySelectorAll('li:not(.fini)').forEach(li => li.classList.add('erreur'));
      $('#etat-calcul').textContent = `Erreur : ${m.message}`;
      $('#b-calculer').disabled = false;
      WORKER.terminate(); WORKER = null;
    }
  };
  WORKER.onerror = e => { $('#etat-calcul').textContent = `Erreur du calcul : ${e.message || 'moteur indisponible'}`; $('#b-calculer').disabled = false; };
  WORKER.postMessage({ commune: COMMUNE, params });
}

// ------------------------------------------------------------------------------------------------------------
// 5. Résultats
// ------------------------------------------------------------------------------------------------------------
function rendreResultats() {
  const r = RESULTAT;
  $('#s-resultats').classList.remove('cache');
  const sources = r.sources || {};
  const avert = [...(r.avertissements || [])];
  if (sources.zonage === 'national') avert.unshift('Zonage des OLD : couche nationale informative de l’IGN (zonage 2 = massifs et 200 m). Ce qui fait foi : la carte de l’arrêté et l’annexe du PLU.');
  if (sources.plu === 'indisponible') avert.push('Zones U du PLU non disponibles : la règle « le propriétaire prend tout son terrain en zone U » n’est pas appliquée.');
  if (!r.vide) avert.push('Les surfaces non cadastrées sont attribuées au gestionnaire de la voie la plus proche ; une surface non cadastrée n’est pas toujours du domaine routier (cadre juridique, I8).');
  avert.push('ZAC, lotissements et AFU (L134-6 5°) ne sont pas connus des données publiques : seules les zones U du PLU sont prises en compte.');
  $('#avertissements').innerHTML = (r.vide ? `<div class="alerte orange"><strong>${esc(r.message)}</strong></div>` : '')
    + `<details open><summary>Avertissements (${avert.length})</summary><ul class="petit">${avert.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>`;
  if (r.vide) {
    ['#chiffres-cles', '#t-responsables', '#t-categories', '#t-croise', '#t-gestionnaires'].forEach(s => { $(s).innerHTML = ''; });
    $('#table-parcelles tbody').innerHTML = '';
    rendreCarte();
    return;
  }
  const s = r.stats, t = r.totaux.par_responsable_ha;
  const totalBande = s.bandes_dans_zonage_ha;
  const publicVoie = RESPONSABLES_PUBLICS_VOIE.reduce((a, k) => a + (t[k] || 0), 0);
  const prives = (t.proprietaire || 0) + (t.tiers || 0) + (t.prive_voie || 0);
  $('#chiffres-cles').innerHTML = [
    ['Bandes à débroussailler (dans le zonage)', `${nf(totalBande, 1)} ha`],
    ['À la charge des gestionnaires de voie', `${nf(publicVoie, 1)} ha`],
    ['À la charge de propriétaires', `${nf(prives, 1)} ha`],
    ['Parcelles concernées', `${s.parcelles_touchees.toLocaleString('fr-FR')}`],
    ['Voies retenues', `${nf(s.km_total, 1)} km`],
    ['Zonage des OLD dans la commune', `${nf(s.zonage_ha, 0)} ha`],
  ].map(([l, v]) => `<div class="chiffre"><span class="petit">${esc(l)}</span><b>${esc(v)}</b></div>`).join('');

  const ordre = Object.keys(RESPONSABLES).filter(k => t[k]);
  $('#t-responsables').innerHTML = `<table class="tableau"><thead><tr><th>Responsable</th><th class="n">ha</th><th class="n">part</th></tr></thead><tbody>${
    ordre.map(k => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(RESPONSABLES[k])}</td><td class="n">${nf(t[k], 2)}</td><td class="n">${nf((100 * t[k]) / totalBande, 0)} %</td></tr>`).join('')
  }<tr class="total"><td>Total</td><td class="n">${nf(totalBande, 2)}</td><td class="n">100 %</td></tr></tbody></table>
  <p class="petit">Règles : ${Object.entries(r.totaux.par_regle_ha).map(([k, v]) => `<abbr title="${esc(REGLES[k] || '')}">${esc(k)}</abbr> ${nf(v, 1)} ha`).join(' · ')}</p>`;

  const cats = CATEGORIES.filter(c => s.km_par_categorie[c] || s.par_categorie[c]);
  $('#t-categories').innerHTML = `<table class="tableau"><thead><tr><th>Catégorie</th><th class="n">km</th><th class="n">km sans largeur de chaussée</th><th class="n">largeur (m)</th><th class="n">bande (ha)</th><th class="n">dont non cadastré</th></tr></thead><tbody>${
    cats.map(c => { const pc = s.par_categorie[c] || {}; const L = r.params.largeurs[c]; return `<tr><td>${esc(LIBELLES_CATEGORIES[c])}</td><td class="n">${nf(s.km_par_categorie[c] || 0, 1)}</td><td class="n">${nf(s.km_sans_largeur_chaussee[c] || 0, 1)}</td><td class="n">${L === null ? '<span class="badge inconnue">inconnue</span>' : nf(Math.min(L, 20), 1)}</td><td class="n">${nf(pc.ha || 0, 2)}</td><td class="n">${nf(pc.public_ha || 0, 2)}</td></tr>`; }).join('')
  }</tbody></table><p class="petit">Les bandes de deux catégories se chevauchent aux carrefours : la somme des lignes dépasse le total.</p>`;

  const croise = r.totaux.croise_ha;
  const catsC = CATEGORIES.filter(c => ordre.some(k => croise[k]?.[c]));
  $('#t-croise').innerHTML = `<table class="tableau"><thead><tr><th>Responsable</th>${catsC.map(c => `<th class="n">${esc(LIBELLES_CATEGORIES[c].split(' (')[0])}</th>`).join('')}</tr></thead><tbody>${
    ordre.map(k => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(RESPONSABLES[k])}</td>${catsC.map(c => `<td class="n">${croise[k]?.[c] ? nf(croise[k][c], 2) : ''}</td>`).join('')}</tr>`).join('')
  }</tbody></table><p class="petit">Pour la part des propriétaires, la catégorie est celle de la voie principale qui longe la parcelle.</p>`;

  $('#t-gestionnaires').innerHTML = r.totaux.gestionnaires.length
    ? `<table class="tableau"><thead><tr><th>Gestionnaire présumé</th><th>Catégorie</th><th>Responsable</th><th class="n">ha à sa charge</th></tr></thead><tbody>${
      r.totaux.gestionnaires.map(g => `<tr><td>${esc(g.gest)}</td><td>${esc(LIBELLES_CATEGORIES[g.cat])}</td><td>${esc(g.libelle_resp)}</td><td class="n">${nf(g.ha, 2)}</td></tr>`).join('')}</tbody></table>
      <p class="petit">Le gestionnaire vient du champ « gestionnaire » de la BD TOPO pour les routes classées ; pour les autres voies, il est présumé (commune).</p>`
    : '<p class="petit">Aucun.</p>';
  rendreParcelles();
  rendreCarte();
}

function rendreParcelles() {
  const q = $('#filtre-parcelles').value.trim().toLowerCase();
  const seulGest = $('#filtre-gest').checked;
  let l = RESULTAT.parcelles.filter(p => (!q || `${p.section} ${p.numero} ${p.idu}`.toLowerCase().includes(q)) && (!seulGest || p.m2_gestionnaire >= 1));
  const { cle, sens } = TRI;
  l = l.slice().sort((a, b) => {
    const x = a[cle], y = b[cle];
    if (cle === 'section') return sens * ((x || '').localeCompare(y || '') || Number(a.numero) - Number(b.numero));
    return sens * ((Number(x) || 0) - (Number(y) || 0));
  });
  const MAX = 1000;
  $('#compte-parcelles').textContent = `${l.length.toLocaleString('fr-FR')} parcelle(s)${l.length > MAX ? `, ${MAX} affichées (toutes dans l’export CSV)` : ''}`;
  $('#table-parcelles tbody').innerHTML = l.slice(0, MAX).map(p => `<tr data-idu="${esc(p.idu)}">
    <td>${esc(p.section)}</td><td>${esc(p.numero)}</td><td class="n">${m2(p.m2_total)}</td><td class="n">${m2(p.m2_gestionnaire)}</td>
    <td class="n">${m2(p.m2_proprietaire)}</td><td class="n">${m2(p.m2_voisin)}</td><td class="n">${m2(p.m2_voie_privee)}</td>
    <td class="petit">${esc(p.regles)}${p.zoneU ? ' · zone U' : ''}</td></tr>`).join('');
}
$('#filtre-parcelles').addEventListener('input', () => RESULTAT && rendreParcelles());
$('#filtre-gest').addEventListener('change', () => RESULTAT && rendreParcelles());
$('#table-parcelles thead').addEventListener('click', ev => {
  const th = ev.target.closest('th[data-tri]');
  if (!th || !RESULTAT) return;
  TRI = { cle: th.dataset.tri, sens: TRI.cle === th.dataset.tri ? -TRI.sens : (th.dataset.tri === 'section' ? 1 : -1) };
  rendreParcelles();
});
$('#table-parcelles tbody').addEventListener('click', ev => {
  const tr = ev.target.closest('tr[data-idu]');
  if (!tr || !CARTE) return;
  const couche = COUCHES.parcelles?.getLayers().find(l => l.feature.properties.idu === tr.dataset.idu);
  if (couche) { CARTE.fitBounds(couche.getBounds(), { maxZoom: 18 }); couche.openPopup(); $('#carte').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
});

// La carte : fond Plan IGN de la Géoplateforme, surfaces colorées par responsable, parcelles cliquables.
function rendreCarte() {
  const L = window.L;
  if (!L) return;
  if (!CARTE) {
    CARTE = L.map('carte', { preferCanvas: true });
    const wmts = couche => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
    const plan = L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE);
    const cadastre = L.tileLayer(`https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLE=PCI%20vecteur&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`, { maxZoom: 19, attribution: '© IGN — Parcellaire Express' });
    const ortho = L.tileLayer(`https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`, { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
    COUCHES.controle = L.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }, { 'Cadastre (IGN)': cadastre }).addTo(CARTE);
    const legende = L.control({ position: 'bottomright' });
    legende.onAdd = () => { const d = L.DomUtil.create('div', 'legende'); d.innerHTML = Object.entries(RESPONSABLES).map(([k, v]) => `<div><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(v)}</div>`).join(''); return d; };
    legende.addTo(CARTE);
  }
  for (const k of ['surfaces', 'parcelles']) if (COUCHES[k]) { CARTE.removeLayer(COUCHES[k]); COUCHES.controle.removeLayer(COUCHES[k]); }
  const r = RESULTAT;
  COUCHES.surfaces = L.geoJSON(r.carte, {
    style: f => ({ color: COULEURS[f.properties.responsable], weight: 0.5, fillColor: COULEURS[f.properties.responsable], fillOpacity: 0.55 }),
    onEachFeature: (f, l) => l.bindPopup(`<strong>${esc(RESPONSABLES[f.properties.responsable])}</strong><br>${esc(LIBELLES_CATEGORIES[f.properties.categorie])}<br>${m2(f.properties.m2)} m² (morceau de tuile)<br><span class="petit">${esc(REGLES[f.properties.regle] || f.properties.regle)}</span>`),
  }).addTo(CARTE);
  COUCHES.parcelles = L.geoJSON({ type: 'FeatureCollection', features: r.parcelles.map(p => ({ type: 'Feature', geometry: p.geometry, properties: p })) }, {
    style: { color: '#334155', weight: 0.6, fill: true, fillOpacity: 0, opacity: 0.6 },
    onEachFeature: (f, l) => l.bindPopup(popupParcelle(f.properties)),
  }).addTo(CARTE);
  COUCHES.controle.addOverlay(COUCHES.surfaces, 'Surfaces par responsable');
  COUCHES.controle.addOverlay(COUCHES.parcelles, 'Parcelles concernées (clic)');
  const b = COUCHES.surfaces.getBounds();
  if (b.isValid()) CARTE.fitBounds(b); else if (r.parcelles.length) CARTE.fitBounds(COUCHES.parcelles.getBounds());
  else CARTE.setView([46.6, 2.5], 6);
  setTimeout(() => CARTE.invalidateSize(), 50);
}
function popupParcelle(p) {
  const lignes = Object.entries(p.par_responsable || {}).filter(([, v]) => v >= 0.5)
    .map(([k, v]) => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(RESPONSABLES[k])}</td><td style="text-align:right">${m2(v)} m²</td></tr>`).join('');
  return `<div class="popup-parcelle"><strong>Parcelle ${esc(p.section)} ${esc(p.numero)}</strong> <span class="petit">(${esc(p.idu)})</span>
    ${p.zoneU ? '<br><em>Zone U du PLU</em>' : ''}<br>Bande à débroussailler : <strong>${m2(p.m2_total)} m²</strong>
    <table>${lignes}</table>${p.gestionnaires ? `<div class="petit">Voies : ${esc(p.gestionnaires)}</div>` : ''}
    <div class="petit">Règles : ${esc(p.regles)}</div>${p.parcelles_voisines_origine ? `<div class="petit">Parcelles d’origine des voisins : ${esc(p.parcelles_voisines_origine)}</div>` : ''}</div>`;
}

// Exports
document.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => {
  if (!RESULTAT) return;
  const f = Param.fiche(COMMUNE.dep);
  const meta = {
    commune: COMMUNE.nom, insee: COMMUNE.insee, departement: COMMUNE.dep, calcule_le: new Date().toISOString(),
    arrete: f?.arrete ? `${f.arrete.numero ? `n° ${f.arrete.numero} ` : ''}du ${f.arrete.date ? new Date(f.arrete.date).toLocaleDateString('fr-FR') : '?'}` : null,
    largeurs: RESULTAT.params.largeurs, rayon: RESULTAT.params.rayonConstructions, options: { chemins: RESULTAT.params.chemins,
      voies_dans_parcelle_privees: RESULTAT.params.voiesDansParcellePrivees, voies_ferrees: RESULTAT.params.fer, dfci: RESULTAT.params.dfci },
    sources: 'IGN (BD TOPO, Parcellaire Express, zonage informatif des OLD, couche bêta des zones des 50 m), GPU par API Carto — Licence Ouverte 2.0',
    avertissement: "Aide à la décision, à vérifier : le zonage de l'IGN est informatif, ce qui fait foi est l'arrêté préfectoral, sa carte et l'annexe du PLU.",
  };
  const base = `debroussaillement-${COMMUNE.insee}`;
  const type = b.dataset.export;
  if (type === 'csv') telechargerFichier(`${base}-parcelles.csv`, csv(RESULTAT, meta), 'text/csv;charset=utf-8');
  else if (type === 'geojson') telechargerFichier(`${base}.geojson`, geojson(RESULTAT, meta), 'application/geo+json');
  else if (type === 'kml') telechargerFichier(`${base}.kml`, kml(RESULTAT, meta), 'application/vnd.google-earth.kml+xml');
  else if (type === 'courrier') telechargerFichier(`${base}-courrier-riverains.txt`, '﻿' + courrier(meta), 'text/plain;charset=utf-8');
}));

// Ouverture directe par l'adresse : index.html#insee=13040
(async () => {
  await Param.chargerBase();
  const m = location.hash.match(/insee=(\d[\dAB]\d{3})/);
  if (m) {
    try {
      const r = await fetch(`https://geo.api.gouv.fr/communes/${m[1]}?fields=nom,code,codeDepartement,codesPostaux`);
      if (r.ok) { const c = await r.json(); choisir({ insee: c.code, nom: c.nom, dep: c.codeDepartement, cp: (c.codesPostaux || [])[0] || '' }); }
    } catch { /* hors ligne */ }
  }
})();
