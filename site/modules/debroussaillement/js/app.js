// Page du module : choix de la commune, paramètres de l'arrêté, lancement du calcul, résultats.

import { CATEGORIES, CATEGORIES_SANS_TRONCON, LIBELLES_CATEGORIES, RESPONSABLES, CHAUSSEE_DEFAUT, RESPONSABLES_PUBLICS_VOIE,
  RESPONSABLES_PRIVES, PARAMS_DEFAUT, BORNES, ACCOTEMENT_DEFAUT, MARGE_EMPRISE_DEFAUT, niveauRequis, validerParams,
  largeurAppliquee } from './moteur.js';
import { TYPES_DEBORD, DEBORDS_MESURES, departAuBord } from './bord-enrobe.js';
import { RESEAUX_CALCULES } from './reseaux-calcules.js';
import { personnesMoralesDe } from './sources.js';
import * as Param from './parametres.js';
import { COULEURS, telechargerFichier, geojson, csv, kml, courrier, courriers, destinataires, riverainsCsv, reglagesDe, referenceArrete } from './exports.js';
import * as Proprio from './proprietaires.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const m2 = v => (Number.isFinite(v) ? Math.round(v).toLocaleString('fr-FR') : '—');
const lienSur = u => (/^https?:\/\//.test(u || '') ? u : null);

const REGLES = {
  R8: 'Zone U du PLU : le propriétaire prend tout son terrain (L134-6 3°)',
  R11: 'Une seule obligation : celle du gestionnaire de la voie (L134-10)',
  R13: 'Le propriétaire est lui-même tenu à cet endroit : la surface commune est à lui (L131-13 al. 1)',
  R14: "Parcelle d'un tiers non tenu : chacun sa part, au plus proche de sa voie ou de sa construction (L131-13 al. 2), à 2 m près",
  'R13 bis': 'Parcelle au nom de l’État ou de la société d’autoroute, au bord de sa propre route : au gestionnaire (L131-13 al. 1) ; service à confirmer',
  R15: 'Terrain sans parcelle (talus compris) : au gestionnaire de la voie, sur toute la largeur ; « à confirmer » là où deux gestionnaires se touchent',
  R7: 'Voie privée non ouverte au public qui dessert une construction : à la charge du propriétaire de cette construction (L134-6 2°)',
  R16: 'Voie privée ouverte au public : à la charge de son propriétaire (L134-10 al. 2)',
};
// Les mêmes règles en deux mots, pour le tableau des parcelles. Les fichiers produits gardent leurs codes.
const MOTIFS = { R7: 'voie privée fermée', R8: 'zone U du PLU', R11: 'bande de la voie', R13: 'propriétaire lui-même tenu',
  'R13 bis': 'terrain de l’État ou de l’autoroute', R14: 'partage avec le voisin', R15: 'terrain sans parcelle', R16: 'voie privée ouverte au public' };
// Noms à l'écran : ceux des fichiers, sauf là où ils parlent au spécialiste.
const NOM_VOIE = { ...LIBELLES_CATEGORIES, communale: 'Voies communales (goudronnées, sans classement connu : c’est une déduction)',
  chemin_rural: 'Chemins ruraux (chemins et routes empierrées : c’est une déduction)', piste_dfci: 'Pistes contre l’incendie (DFCI)', bretelle: 'Bretelles et échangeurs' };
const NOM_RESP = { ...RESPONSABLES, etat: 'État (direction des routes, DIR)', dfci: 'Gestionnaire de la piste contre l’incendie (à préciser)',
  proprietaire: 'Propriétaire de la parcelle (lui-même tenu de débroussailler)', tiers: 'Propriétaire voisin (autour de ses constructions)' };
const nomResp = libelle => NOM_RESP[Object.keys(RESPONSABLES).find(k => RESPONSABLES[k] === libelle)] || libelle;
const codesDe = regles => String(regles || '').split(', ').filter(Boolean);
const DELAI_CALCUL_MS = 10 * 60 * 1000; // I7 : au-delà, le calcul est arrêté avec un message
const CALCULEES = CATEGORIES.filter(c => !CATEGORIES_SANS_TRONCON.includes(c));
const REFERENCES = { chaussee: 'bord de chaussée', plateforme: 'bord de l’accotement', rail: 'rail extérieur',
  non_precise: 'non précisée : bord de chaussée' };
// Seuil des massifs pour la reconstruction de secours (CADRE-JURIDIQUE.md, § 1.2, annexe 2 de l'AM du 6/02/2024).
const SEUIL_MASSIF = { '04': 4, '09': 4, 11: 4, 13: 4, 30: 4, 34: 4, 46: 4, 48: 4, 66: 4, 83: 4, 84: 4, '05': 1, 24: 1, 17: 1 };
// Messages du calcul qui expliquent la méthode sans signaler de manque ni de doute : repliés. Tout autre message reste affiché.
const EXPLICATIONS = [/^La zone soumise vient de la carte nationale/, /^Le terrain sans parcelle/, /^Les ZAC/, /^Terre-plein central/,
  /retirés de la surface soumise\.$/, /^Bande mesurée depuis le bord de l’accotement/, /^Bord de l’enrobé/, /s’arrêtent à la limite du domaine public/,
  /ne desservent aucune construction/];
const ETAPES = [
  ['commune', 'Commune'], ['zonage', 'Zone soumise'], ['routes', 'Routes'], ['fer', 'Voies ferrées'],
  ['parcelles', 'Cadastre'], ['constructions', 'Constructions'], ['moteur', 'Mise en route'],
  ['preparation', 'Tri des voies et des parcelles'], ['calcul', 'Calcul des surfaces'],
];

let COMMUNE = null;
let RESULTAT = null;
let CARTE = null, COUCHES = {};
let SUGG = [], SUGG_I = -1, SUGG_T = null;
let TRI = { cle: 'section', sens: 1 };
// Noms des propriétaires : en mémoire seulement (jamais de localStorage), effacés au rechargement de la page.
const NOMS = { pm: null, millesime: null, commune: null, fichiers: [], fusion: new Map(), pmEtat: '' };

// ------------------------------------------------------------------------------------------------------------
// 1. La commune (API Géo, comme sur le site InfraCarto)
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
      const r = await fetch(`https://geo.api.gouv.fr/communes?${champApi}=${encodeURIComponent(t)}&fields=nom,code,codeDepartement,codesPostaux,population&boost=population&limit=7`, { signal: AbortSignal.timeout(10000) });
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

/** Les réseaux déjà calculés en entier qui ont de la surface soumise dans la commune : [[identifiant, nom], …]. */
const reseauxDe = insee => Object.entries(RESEAUX_CALCULES).filter(([, x]) => x.communes.includes(insee)).map(([id, x]) => [id, x.nom]);

async function choisir(c) {
  montrer([]);
  COMMUNE = c;
  champ.value = `${c.nom} (${c.dep})`;
  $('#commune-choisie').textContent = `Commune retenue : ${c.nom}, code INSEE ${c.insee}, département ${c.dep}.`;
  $('#reseaux-calcules').innerHTML = reseauxDe(c.insee).map(([id, n]) => `Une route de la ${esc(n)} passe ici, avec de la surface à débroussailler. <a href="reseau/#reseau=${esc(id)}">Voir tout le réseau de la ${esc(n)}</a>, route par route. Le total y est un peu plus bas qu’ici : ce qui est bâti ou revêtu sur les images aériennes y est retiré.`).join('<br>');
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
    box.innerHTML = `<p class="ch-encadre ch-a-verifier">Nous n’avons pas l’arrêté du département ${esc(dep)} : le calcul n’est pas possible ici.</p>`;
    ['#s-largeurs', '#s-options'].forEach(s => $(s).classList.add('cache'));
    return;
  }
  const a = f.arrete;
  const liens = a ? [['Page de l’arrêté', a.url], ['Texte (PDF)', a.url_pdf], ...Object.entries(a.autres_url || {}).map(([k, u]) => [k.replace('url_pdf_', 'PDF ').replace('_', ' '), u])]
    .filter(([, u]) => lienSur(u)).map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(' · ') : '';
  const statut = {
    oui: ['ch-fait', 'Département soumis aux obligations légales de débroussaillement (OLD)', 'Elles s’appliquent dans les bois et forêts et à moins de 200 m d’eux.'],
    partiel: ['ch-a-verifier', 'Département soumis en partie', 'Seuls certains massifs sont classés (L132-1) : si la commune n’est pas dans la zone dessinée par l’IGN, rien n’est calculé.'],
    non: ['ch-a-verifier', 'Département non soumis aux obligations légales de débroussaillement (OLD)', 'Ni bande le long des voies ni rayon de 50 m au titre du code forestier (L134-1). Reste à vérifier un éventuel plan de prévention des risques d’incendie de forêt (PPRIF) ou un arrêté pris au titre de L131-11. Le calcul s’arrête ici.'],
  }[f.soumis] || ['ch-a-verifier', 'Statut inconnu', ''];
  box.innerHTML = `
    <div class="ch-encadre ${statut[0]}"><strong>${esc(f.nom)} (${esc(f.dep)}) : ${esc(statut[1])}.</strong> ${esc(statut[2])}</div>
    <p class="petit"><strong>Périmètre :</strong> ${esc(f.perimetre)}</p>
    ${a ? `<p><strong>Arrêté :</strong> ${esc(a.titre)}${a.date ? ` (${esc(new Date(a.date).toLocaleDateString('fr-FR'))})` : ''}<br>${liens}</p>` : ''}
    <p>Confiance dans notre lecture de l’arrêté : <span class="badge ${esc(f.confiance)}">${esc(f.confiance || 'inconnue')}</span></p>
    ${f.remarques ? `<details><summary>Remarques de lecture</summary><p class="petit">${esc(f.remarques)}</p>${f.pistes_si_echec ? `<p class="petit"><em>${esc(f.pistes_si_echec)}</em></p>` : ''}</details>` : ''}`;
  const soumis = f.soumis === 'oui' || f.soumis === 'partiel';
  ['#s-largeurs', '#s-options'].forEach(s => $(s).classList.toggle('cache', !soumis));
  if (!soumis) return;
  $('#o-seuil').value = SEUIL_MASSIF[dep] ?? 0.5;
  // Le tableau des largeurs s'ouvre de lui-même quand il manque celle d'une route principale ou d'une voie communale : sans elle, le résultat serait faux.
  const eff = Param.largeursEffectives(dep, COMMUNE.insee);
  $('#d-largeurs').open = !(niveauRequis(f) && !Param.niveauZone(dep, COMMUNE.insee))
    && ['autoroute', 'nationale', 'departementale', 'communale'].some(c => eff[c].valeur === null || eff[c].valeur === undefined);
  rendreLargeurs();
}

// ------------------------------------------------------------------------------------------------------------
// 3. Les largeurs (paramétrables, gardées dans le navigateur)
// ------------------------------------------------------------------------------------------------------------
function saisie(msg) { $('#alerte-saisie').innerHTML = msg ? `<div class="ch-encadre ch-bloquant" role="alert">${esc(msg)}</div>` : ''; }

// Où la bande commence, en clair : le plus loin de l'accotement (si l'arrêté mesure de là) et du bord de l'enrobé (s'il est connu).
const DEBORDS_DE = { autoroute: ['autoroute'], nationale: ['nationale_separee', 'nationale_simple'], bretelle: ['bretelle'] };
const virgule = v => String(v).replace('.', ',');
function departDit(c, reference) {
  const acc = reference === 'plateforme' ? lireNombre($('#o-accotement').value) ?? ACCOTEMENT_DEFAUT : 0, d = lireDebords();
  const departs = [...new Set((DEBORDS_DE[c] || []).filter(t => d[t] > 0).map(t => departAuBord(d[t], acc)))].sort((a, b) => a - b);
  if (!departs.length) return acc ? ` : la bande commence à ${esc(virgule(acc))} m du bord de chaussée` : '';
  return ` ; la bande commence au bord de l’enrobé, compté à ${esc(departs.map(virgule).join(' ou '))} m du bord de chaussée que donne l’IGN`;
}

function rendreLargeurs() {
  const dep = COMMUNE.dep, f = Param.fiche(dep);
  const eff = Param.largeursEffectives(dep, COMMUNE.insee);
  // I3 : largeurs selon la zone (sensibilité du massif…) : un niveau à choisir pour la commune.
  const z = f.zones;
  const niv = Param.niveauZone(dep, COMMUNE.insee);
  const manque = niveauRequis(f) && !niv;
  $('#zone-niveau').innerHTML = z ? `
    <div class="ch-encadre ch-a-verifier"><strong>Largeurs selon la zone : ${esc(z.libelle)}.</strong>
      ${manque ? 'Aucune donnée publique ne donne ce niveau pour la commune : <strong>choisissez-le</strong> d’après la carte de l’arrêté, sinon le calcul ne peut pas se faire (les écarts vont de 1 à 5).' : 'Niveau retenu pour cette commune ; vérifiez-le sur la carte de l’arrêté.'}
      ${z.note ? `<br><span class="petit">${esc(z.note)}</span>` : ''}
      <label class="bloc">Niveau pour ${esc(COMMUNE.nom)} :
        <select id="niveau-zone"><option value="">— à choisir —</option>${z.niveaux.map(n => `<option value="${esc(n.id)}"${n.id === niv ? ' selected' : ''}>${esc(n.libelle)} (${Object.entries(n.largeurs).map(([c, v]) => `${esc(NOM_VOIE[c].split(' (')[0].toLowerCase())} ${esc(String(v).replace('.', ','))} m`).join(', ')})</option>`).join('')}</select></label>
      <span class="petit">Source : ${esc(z.source || 'fiche de l’arrêté')}.</span></div>` : '';
  const tb = $('#table-largeurs tbody');
  const ligne = c => {
    const l = f.largeurs[c], e = eff[c];
    const variantes = (l.variantes || []).filter(v => v.largeur_m !== null && v.largeur_m !== undefined);
    const ref = l.reference ? `${REFERENCES[l.reference] || l.reference}${departDit(c, l.reference)}` : `—${departDit(c, null)}`;
    return `<tr>
      <th scope="row">${esc(NOM_VOIE[c])}</th>
      <td><input type="number" min="0" max="20" step="0.5" data-cat="${c}" value="${e.valeur ?? ''}" aria-label="Largeur pour ${esc(NOM_VOIE[c])}">
        ${variantes.length ? `<div class="variantes">Autres valeurs de l’arrêté : ${variantes.map(v => (v.largeur_m > 20
    ? `<button type="button" disabled title="Plus de 20 m de part et d’autre : bande supplémentaire (L134-10 al. 3) ou largeur totale, non calculée. ${esc(v.libelle || '')}">${esc(String(v.largeur_m).replace('.', ','))} m</button>`
    : `<button type="button" data-cat="${c}" data-v="${v.largeur_m}" title="${esc(v.libelle || '')}">${esc(String(v.largeur_m).replace('.', ','))} m</button>`)).join('')}</div>` : ''}</td>
      <td><span class="badge ${e.source === 'utilisateur' ? 'utilisateur' : e.source === 'arrêté' || (c === 'bretelle' && e.valeur === null) ? 'arrete' : 'inconnue'}">${
        c === 'bretelle' && e.valeur === null ? 'sa route' : e.source === 'utilisateur' ? 'vous' : e.source}</span>
        ${e.source === 'utilisateur' && e.arrete !== null ? `<div class="petit">arrêté : ${esc(e.arrete)} m</div>` : ''}</td>
      <td class="petit">${esc(l.mesure_depuis || '—')}<div><strong>Calcul :</strong> ${ref}${l.borne === 'domaine_public' ? ' ; <strong>arrêtée à la limite du domaine public</strong> (terrain sans parcelle)' : ''}</div></td>
      <td class="petit">${l.citation || l.libelle ? `<details class="citation"><summary>${esc(l.libelle || 'citation')}</summary><blockquote>${esc(l.citation || '')}</blockquote>${l.note ? `<p>${esc(l.note)}</p>` : ''}${variantes.map(v => `<blockquote><strong>${esc(v.libelle || '')}</strong> : ${esc(v.citation || '')}</blockquote>`).join('')}</details>` : c === 'bretelle' && e.valeur === null ? 'Case vide : la bretelle prend la largeur de la route qu’elle dessert, ou celle des voies communales si cette route n’est pas connue.'
    : (l.note ? esc(l.note) : '—')}</td>
    </tr>`;
  };
  tb.innerHTML = CALCULEES.map(ligne).join('');
  const memo = CATEGORIES_SANS_TRONCON.filter(c => f.largeurs[c] && f.largeurs[c].largeur_m !== null);
  $('#largeurs-memoire').innerHTML = memo.length ? `<p class="petit"><strong>Largeurs de l’arrêté gardées pour mémoire, non calculées</strong> (la carte de l’IGN ne les distingue pas) : ${memo.map(c => `${esc(NOM_VOIE[c].split(' (')[0])} ${esc(String(f.largeurs[c].largeur_m).replace('.', ','))} m`).join(' ; ')}.</p>` : '';
  $('#rayon').value = Param.rayonEffectif(dep);
  const connues = CALCULEES.filter(c => eff[c].valeur !== null && eff[c].valeur !== undefined && eff[c].valeur !== '').length;
  const a = f.arrete;
  const lien = a && (lienSur(a.url_pdf) || lienSur(a.url));
  const nomCourt = c => { const t = NOM_VOIE[c].split(' (')[0]; return t[0].toLowerCase() + t.slice(1); };
  const inconnues = CALCULEES.filter(c => c !== 'bretelle' && (eff[c].valeur === null || eff[c].valeur === undefined));
  // Tant que le niveau n'est pas choisi, aucune largeur n'est « retenue » : celles de la fiche vaudraient pour un autre niveau.
  $('#largeurs-en-bref').innerHTML = manque ? 'Les largeurs retenues s’afficheront ici dès que vous aurez choisi le niveau de la commune.' : connues ? `<strong>Largeurs retenues, de chaque côté :</strong> ${CALCULEES.filter(c => c !== 'bretelle' && !inconnues.includes(c))
    .map(c => `${esc(nomCourt(c))} ${esc(virgule(eff[c].valeur))} m${eff[c].source === 'utilisateur' ? ' (votre valeur)' : ''}`).join(' ; ')}.` : '';
  $('#alerte-largeurs').innerHTML = connues === 0
    ? `<div class="ch-encadre ch-a-verifier"><strong>Les largeurs de cet arrêté ne sont pas connues</strong> : nous n’avons pas pu lire son texte.
       Saisissez-les dans le tableau ci-dessous à partir de l’arrêté préfectoral${lien ? ` (<a href="${esc(lien)}" target="_blank" rel="noopener">ouvrir l’arrêté</a>)` : ''} ; le calcul attend au moins une largeur.</div>`
    : (inconnues.length
      ? `<div class="ch-encadre ch-a-verifier"><strong>Largeur inconnue, donc pas calculé :</strong> ${inconnues.map(c => esc(nomCourt(c))).join(' ; ')}. Si l’arrêté les fixe, écrivez-les dans « Voir ou corriger les largeurs », plus bas${lien ? ` (<a href="${esc(lien)}" target="_blank" rel="noopener">ouvrir l’arrêté</a>)` : ''}.${inconnues.includes('voie_privee_acces') ? ' Le long d’une voie privée d’accès sans largeur, il n’y a pas de bande : seul le passage des véhicules est à dégager.' : ''}</div>` : '');
  $('#b-calculer').disabled = connues === 0 || manque;
  $('#etat-calcul').textContent = connues === 0 ? 'Saisissez au moins une largeur pour lancer le calcul.'
    : manque ? 'Choisissez d’abord le niveau de la commune (section 3).' : '';
  majPerime();
}
$('#zone-niveau').addEventListener('change', ev => {
  if (ev.target.id !== 'niveau-zone') return;
  Param.enregistrerNiveau(COMMUNE.dep, COMMUNE.insee, ev.target.value || null);
  rendreLargeurs();
});
const lireNombre = t => (String(t).trim() === '' ? null : Number(String(t).replace(',', '.')));
$('#table-largeurs').addEventListener('change', ev => {
  const i = ev.target.closest('input[data-cat]');
  if (!i) return;
  const v = lireNombre(i.value);
  const arrete = Param.largeursEffectives(COMMUNE.dep, COMMUNE.insee)[i.dataset.cat].arrete;
  try {
    Param.enregistrerLargeur(COMMUNE.dep, i.dataset.cat, v === arrete ? undefined : v);
    saisie('');
  } catch (e) { saisie(e.message); }
  rendreLargeurs();
});
$('#table-largeurs').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-v]');
  if (!b) return;
  try { Param.enregistrerLargeur(COMMUNE.dep, b.dataset.cat, Number(b.dataset.v)); saisie(''); } catch (e) { saisie(e.message); }
  rendreLargeurs();
});
$('#rayon').addEventListener('change', ev => {
  const v = lireNombre(ev.target.value);
  try {
    Param.enregistrerRayon(COMMUNE.dep, v === (Param.fiche(COMMUNE.dep).rayon_constructions_m || 50) ? undefined : v);
    saisie('');
  } catch (e) { saisie(e.message); ev.target.value = Param.rayonEffectif(COMMUNE.dep); }
});
$('#b-reinit').addEventListener('click', () => { Param.reinitialiser(COMMUNE.dep); saisie(''); rendreLargeurs(); });
$('#b-export-param').addEventListener('click', () => telechargerFichier('parametrage-debroussaillement.json', Param.exporterParametrage(), 'application/json'));
$('#f-import-param').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  if (!f) return;
  try {
    const { n, refus } = Param.importerParametrage(await f.text());
    alert(`Largeurs reprises pour ${n} département(s).${refus.length ? `\nValeurs refusées (hors bornes : largeur 0 à 20 m, rayon 50 à 200 m) : ${refus.join(', ')}.` : ''}`);
    if (COMMUNE) rendreLargeurs();
  } catch (e) { alert(e.message); }
  ev.target.value = '';
});

// ------------------------------------------------------------------------------------------------------------
// 4. Options
// ------------------------------------------------------------------------------------------------------------
$('#chaussees').innerHTML = Object.entries(CHAUSSEE_DEFAUT).map(([n, v]) =>
  `<label>${esc(n)} <input type="number" min="${BORNES.chaussee[0]}" max="${BORNES.chaussee[1]}" step="0.5" data-nature="${esc(n)}" value="${v}"> m</label>`).join('');
$('#o-accotement').value = ACCOTEMENT_DEFAUT;
// Bord de l'enrobé, par type de route. Une case vide : pas de mesure, rien n'est ajouté.
$('#debords').innerHTML = Object.entries(TYPES_DEBORD).map(([t, nom]) =>
  `<label>${esc(nom)} <span><input type="number" min="${BORNES.debord[0]}" max="${BORNES.debord[1]}" step="0.5" data-debord="${t}" value="${DEBORDS_MESURES[t] ?? ''}" placeholder="non mesuré"> m</span></label>`).join('');
function lireDebords() {
  return Object.fromEntries([...document.querySelectorAll('#debords input')].map(i => [i.dataset.debord, lireNombre(i.value)]));
}
$('#o-marge').value = MARGE_EMPRISE_DEFAUT;
// I8 : bornes vérifiées dès la saisie (les attributs min et max du HTML ne bornent pas une valeur tapée).
const BORNES_CHAMPS = { 'o-accotement': ['Accotement', BORNES.accotement, ACCOTEMENT_DEFAUT],
  'o-marge': ['Marge d’emprise', BORNES.margeEmprise, MARGE_EMPRISE_DEFAUT], 'o-seuil': ['Seuil des massifs', BORNES.seuilMassifHa, 0.5] };
document.querySelector('#s-options').addEventListener('change', ev => {
  const i = ev.target;
  let nom, bornes, defaut;
  if (BORNES_CHAMPS[i.id]) [nom, bornes, defaut] = BORNES_CHAMPS[i.id];
  else if (i.dataset.debord) [nom, bornes, defaut] = [`Bord de l’enrobé, ${TYPES_DEBORD[i.dataset.debord].toLowerCase()}`, BORNES.debord, DEBORDS_MESURES[i.dataset.debord]];
  else if (i.dataset.nature) [nom, bornes, defaut] = [`Chaussée « ${i.dataset.nature} »`, BORNES.chaussee, CHAUSSEE_DEFAUT[i.dataset.nature]];
  else return;
  const v = lireNombre(i.value);
  const vide = v === null && !!i.dataset.debord; // case vidée : rien n'est ajouté à la chaussée
  if (!vide && (v === null || !Number.isFinite(v) || v < bornes[0] || v > bornes[1])) {
    $('#alerte-options').innerHTML = `<div class="ch-encadre ch-bloquant" role="alert">${esc(nom)} : ${esc(i.value)} refusé. Valeur entre ${esc(String(bornes[0]).replace('.', ','))} et ${esc(String(bornes[1]).replace('.', ','))} ; ${defaut === null ? 'case vidée' : `remise à ${esc(String(defaut).replace('.', ','))}`}.</div>`;
    i.value = defaut ?? '';
  } else $('#alerte-options').innerHTML = '';
  if ((i.id === 'o-accotement' || i.dataset.debord) && COMMUNE) rendreLargeurs();
});

// Emprise des bâtiments : retirée d'office sur ordinateur ; au téléphone, seulement si la case est cochée (téléchargement).
let BATIMENTS_VOULUS = false; // vrai dès que la personne coche elle-même : on charge alors quel que soit le poids
$('#o-batiments').checked = !matchMedia('(max-width: 639.98px)').matches;
$('#o-batiments').addEventListener('change', ev => { BATIMENTS_VOULUS = ev.target.checked; });

function lireParams() {
  const dep = COMMUNE.dep;
  const f = Param.fiche(dep);
  const eff = Param.largeursEffectives(dep, COMMUNE.insee);
  const largeurs = {}, references = {}, bornes = {};
  for (const c of CATEGORIES) {
    const v = eff[c].valeur; largeurs[c] = v === null || v === undefined || v === '' ? null : Number(v);
    if (f.largeurs[c]?.reference) references[c] = f.largeurs[c].reference;
    if (f.largeurs[c]?.borne === 'domaine_public') bornes[c] = true;
  }
  const chaussee = {};
  document.querySelectorAll('#chaussees input').forEach(i => { chaussee[i.dataset.nature] = lireNombre(i.value) ?? CHAUSSEE_DEFAUT[i.dataset.nature]; });
  return {
    ...PARAMS_DEFAUT,
    largeurs,
    references,
    bornes,
    niveauZone: Param.niveauZone(dep, COMMUNE.insee),
    rayonConstructions: lireNombre($('#rayon').value) ?? 50,
    chemins: document.querySelector('input[name=chemins]:checked').value,
    voiesDansParcellePrivees: $('#o-prive').checked,
    comparer: $('#o-comparer').checked,
    fer: $('#o-fer').checked,
    dfci: $('#o-dfci').checked,
    batiments: !$('#o-batiments').checked ? 'non' : BATIMENTS_VOULUS ? 'oui' : 'auto',
    accotement: lireNombre($('#o-accotement').value) ?? ACCOTEMENT_DEFAUT,
    debords: lireDebords(),
    margeEmprise: lireNombre($('#o-marge').value) ?? MARGE_EMPRISE_DEFAUT,
    chaussee,
    sourceConstructions: $('#o-constructions').value,
    sourceZonage: $('#o-zonage').value,
    seuilMassifHa: lireNombre($('#o-seuil').value) ?? 0.5,
    soumis: f.soumis,
  };
}

// Ce que disent les réglages avancés, même repliés.
function resumerReglages() {
  const oui = s => $(s).checked;
  $('#reglages-en-bref').innerHTML = `<strong>Autres réglages retenus :</strong> une voie sans classement située dans une parcelle est comptée comme ${oui('#o-prive') ? 'privée (c’est une déduction)' : 'communale'} ; voies ferrées ${oui('#o-fer') ? 'comptées' : 'non comptées'} ; pistes contre l’incendie (DFCI) ${oui('#o-dfci') ? 'comptées si l’arrêté donne leur largeur' : 'non comptées'} ; surface des bâtiments ${oui('#o-batiments') ? 'retirée' : 'non retirée'}.`;
}
$('#s-options').addEventListener('change', resumerReglages);
resumerReglages();

// Un réglage changé après le calcul : le résultat affiché n'y répond plus. Il est marqué, et ses fichiers attendent le
// nouveau calcul (ou le retour aux réglages d'avant).
function majPerime() {
  const perime = !!RESULTAT && !!COMMUNE && !!Param.fiche(COMMUNE.dep) && RESULTAT.reglages !== reglagesDe(COMMUNE.insee, lireParams());
  $('#s-resultats').classList.toggle('perime', perime);
  $('#perime').classList.toggle('cache', !perime);
  if (perime && !WORKER && !$('#b-calculer').disabled) $('#etat-calcul').textContent = 'Réglages modifiés : relancez le calcul.';
  majExports();
}
for (const s of ['#s-largeurs', '#s-options']) $(s).addEventListener('change', majPerime);
$('#b-relancer').addEventListener('click', () => { $('#b-calculer').scrollIntoView({ block: 'center' }); $('#b-calculer').click(); });

// ------------------------------------------------------------------------------------------------------------
// Le calcul (Web Worker)
// ------------------------------------------------------------------------------------------------------------
let WORKER = null, MINUTERIE = null;
$('#b-calculer').addEventListener('click', lancer);

function lancer() {
  if (!COMMUNE) return;
  if (WORKER) WORKER.terminate();
  clearTimeout(MINUTERIE);
  const params = lireParams(), insee = COMMUNE.insee;
  const refus = validerParams(params);
  if (refus.length) { $('#etat-calcul').textContent = `Calcul refusé : ${refus.join(' ; ')}.`; return; }
  const av = $('#avancement');
  av.classList.remove('cache');
  av.innerHTML = ETAPES.map(([k, t]) => `<li data-etape="${k}"><span>${esc(t)}</span><span class="barre"><span></span></span><span class="msg"></span></li>`).join('');
  $('#b-calculer').disabled = true;
  $('#etat-calcul').textContent = 'Calcul en cours…';
  $('#s-resultats').classList.add('cache');
  WORKER = new Worker(new URL('./calcul-worker.js', import.meta.url), { type: 'module' });
  // I7 : délai global ; chaque requête a aussi le sien (60 s, trois essais) dans sources.js.
  const arreter = msg => {
    clearTimeout(MINUTERIE);
    av.querySelectorAll('li:not(.fini)').forEach(li => li.classList.add('erreur'));
    $('#etat-calcul').textContent = msg;
    $('#b-calculer').disabled = false;
    if (WORKER) { WORKER.terminate(); WORKER = null; }
  };
  MINUTERIE = setTimeout(() => arreter(`Le calcul n’a pas abouti en ${DELAI_CALCUL_MS / 60000} minutes : un service public `
    + 'répond trop lentement ou la commune est très grande. Réessayez plus tard.'), DELAI_CALCUL_MS);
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
      clearTimeout(MINUTERIE);
      ETAPES.forEach(([k]) => marquer(k, 100, null, true));
      $('#etat-calcul').textContent = 'Calcul terminé. Le résultat est ci-dessous.';
      av.classList.add('cache');
      $('#b-calculer').disabled = false;
      WORKER.terminate(); WORKER = null;
      RESULTAT = m.res;
      RESULTAT.params = params;
      const lourds = m.res.stats.batiments?.etat === 'trop_lourds';
      if (lourds) { $('#o-batiments').checked = false; resumerReglages(); } // la cocher, c'est accepter le poids dit dans le message
      RESULTAT.reglages = reglagesDe(insee, lourds ? { ...params, batiments: 'non' } : params);
      rendreResultats();
    } else if (m.type === 'erreur') arreter(`Erreur : ${m.message}`);
  };
  WORKER.onerror = e => arreter(`Le calcul s’est arrêté : ${e.message || 'votre navigateur ne l’a pas laissé démarrer'}`);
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
  if (sources.zonage === 'national') avert.unshift('La zone soumise vient de la carte nationale de l’IGN (bois et forêts, et 200 m autour), donnée à titre d’information. Ce qui fait foi : la carte de l’arrêté et l’annexe du PLU.');
  if (sources.plu === 'indisponible') avert.push('Zones U du PLU non disponibles : la règle « le propriétaire prend tout son terrain en zone U » n’est pas appliquée.');
  if (!r.vide) avert.push('Le terrain sans parcelle (talus surtout, parfois rivière ou étang) est compté au gestionnaire de la voie, sur toute la largeur de la bande. Il est « à confirmer » là où les bandes de deux gestionnaires se touchent, ou si le gestionnaire de la voie n’est pas connu.');
  avert.push('Les ZAC, les lotissements et les associations foncières urbaines (L134-6 5°) ne sont pas dans les données publiques : seules les zones U du PLU sont prises en compte.');
  // Ce qui peut fausser le résultat reste affiché ; ce qui dit seulement comment les surfaces sont comptées est replié.
  const methode = avert.filter(x => EXPLICATIONS.some(m => m.test(x))), aVoir = avert.filter(x => !methode.includes(x));
  const listeDe = l => `<ul class="petit">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  $('#avertissements').innerHTML = (r.vide ? `<div class="ch-encadre ch-a-verifier"><strong>${esc(r.message)}</strong></div>` : '')
    + (aVoir.length ? `<div class="ch-encadre ch-a-verifier"><strong>À vérifier sur ce résultat</strong>${listeDe(aVoir)}</div>` : '')
    + (methode.length ? `<details><summary>Comment ces surfaces sont comptées (${methode.length} points)</summary>${listeDe(methode)}</details>` : '');
  if (r.vide) {
    ['#chiffres-cles', '#t-responsables', '#t-categories', '#t-croise', '#t-gestionnaires', '#t-a-confirmer', '#t-comparaison'].forEach(s => { $(s).innerHTML = ''; });
    $('#table-parcelles tbody').innerHTML = '';
    rendreCarte();
    majPerime();
    return;
  }
  const s = r.stats, t = r.totaux.par_responsable_ha;
  const totalBande = s.bandes_dans_zonage_ha;
  const publicVoie = RESPONSABLES_PUBLICS_VOIE.reduce((a, k) => a + (t[k] || 0), 0);
  const prives = RESPONSABLES_PRIVES.reduce((a, k) => a + (t[k] || 0), 0);
  $('#chiffres-cles').innerHTML = [
    ['Surface soumise le long des voies', `${nf(totalBande, 1)} ha`],
    ['À la charge des gestionnaires de voie', `${nf(publicVoie, 1)} ha`],
    ['À la charge de propriétaires', `${nf(prives, 1)} ha`],
    ['Parcelles concernées', `${s.parcelles_touchees.toLocaleString('fr-FR')}`],
    ['Voies retenues', `${nf(s.km_total, 1)} km`],
    ['Zone soumise dans la commune (bois, forêts et 200 m autour)', `${nf(s.zonage_ha, 0)} ha`],
  ].map(([l, v]) => `<div class="chiffre"><span class="petit">${esc(l)}</span><b>${esc(v)}</b></div>`).join('');

  const ordre = Object.keys(RESPONSABLES).filter(k => t[k]);
  $('#t-responsables').innerHTML = `<table class="tableau"><thead><tr><th>Responsable</th><th class="n">ha</th><th class="n">part</th></tr></thead><tbody>${
    ordre.map(k => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(NOM_RESP[k])}</td><td class="n">${nf(t[k], 2)}</td><td class="n">${nf((100 * t[k]) / totalBande, 0)} %</td></tr>`).join('')
  }<tr class="total"><td>Total</td><td class="n">${nf(totalBande, 2)}</td><td class="n">100 %</td></tr></tbody></table>
  <details><summary>Selon quelle règle ?</summary><ul class="petit">${Object.entries(r.totaux.par_regle_ha).map(([k, v]) => `<li>${esc(REGLES[k] || MOTIFS[k] || 'Autre règle')} — <strong>${nf(v, 1)} ha</strong></li>`).join('')}</ul></details>`;

  const cats = CALCULEES.filter(c => s.km_par_categorie[c] || s.par_categorie[c]);
  $('#t-categories').innerHTML = `<table class="tableau"><thead><tr><th>Catégorie</th><th class="n">km</th><th class="n">km de largeur inconnue de l’IGN</th><th class="n">largeur de la bande (m)</th><th class="n">bande (ha)</th><th class="n">dont terrain sans parcelle (ha)</th></tr></thead><tbody>${
    cats.map(c => { const pc = s.par_categorie[c] || {}; const L = largeurAppliquee(c, r.params.largeurs); return `<tr><td>${esc(NOM_VOIE[c])}</td><td class="n">${nf(s.km_par_categorie[c] || 0, 1)}</td><td class="n">${nf(s.km_sans_largeur_chaussee[c] || 0, 1)}</td><td class="n">${L === null ? '<span class="badge inconnue">inconnue</span>' : nf(Math.min(L, 20), 1)}</td><td class="n">${nf(pc.ha || 0, 2)}</td><td class="n">${nf(pc.public_ha || 0, 2)}</td></tr>`; }).join('')
  }</tbody></table><p class="petit">Les bandes de deux catégories se chevauchent aux carrefours : la somme des lignes dépasse le total.</p>`;

  const croise = r.totaux.croise_ha;
  const catsC = [...CALCULEES, 'non_cadastre'].filter(c => ordre.some(k => croise[k]?.[c]));
  $('#t-croise').innerHTML = `<table class="tableau"><thead><tr><th>Responsable</th>${catsC.map(c => `<th class="n">${esc(NOM_VOIE[c].split(' (')[0])}</th>`).join('')}</tr></thead><tbody>${
    ordre.map(k => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(NOM_RESP[k])}</td>${catsC.map(c => `<td class="n">${croise[k]?.[c] ? nf(croise[k][c], 2) : ''}</td>`).join('')}</tr>`).join('')
  }</tbody></table><p class="petit">Pour la part des propriétaires, la catégorie est celle de la voie principale qui longe la parcelle.</p>`;

  $('#t-gestionnaires').innerHTML = r.totaux.gestionnaires.length
    ? `<table class="tableau"><thead><tr><th>Gestionnaire présumé</th><th>Catégorie</th><th>Responsable</th><th class="n">ha à sa charge</th></tr></thead><tbody>${
      r.totaux.gestionnaires.map(g => `<tr><td>${esc(g.gest)}</td><td>${esc(NOM_VOIE[g.cat])}</td><td>${esc(nomResp(g.libelle_resp))}</td><td class="n">${nf(g.ha, 2)}</td></tr>`).join('')}</tbody></table>
      <p class="petit">Le gestionnaire vient de l’IGN pour les routes classées, de la table du ministère chargé des transports (ou du contact avec une route, à confirmer) pour les bretelles ; pour les autres voies, il est présumé (commune).</p>`
    : '<p class="petit">Aucun.</p>';
  const voisins = r.totaux.a_confirmer_par_voisin || [];
  $('#t-a-confirmer').innerHTML = voisins.length
    ? `<h3>Terrain sans parcelle : gestionnaire à confirmer</h3>
      <p class="petit">Les bandes de deux gestionnaires s’y touchent, ou le gestionnaire de la voie n’est pas connu. Ces surfaces ne sont comptées à la charge de personne ; la voie la plus proche est donnée comme piste.</p>
      <table class="tableau"><thead><tr><th>Voie voisine, gestionnaire présumé</th><th>Catégorie</th><th class="n">ha à confirmer</th></tr></thead><tbody>${
      voisins.map(g => `<tr><td>${esc(g.gest)}</td><td>${esc(NOM_VOIE[g.cat])}</td><td class="n">${nf(g.ha, 2)}</td></tr>`).join('')}</tbody></table>`
    : '';
  rendreComparaison();
  NOMS.fusion = new Map();
  rendreParcelles();
  rendreCarte();
  majPerime();
  chargerPersonnesMorales();
  if (NOMS.fichiers.length) lireProprietaires();
}

// I1 : les deux hypothèses sur les voies sans classement dont l'axe est dans une parcelle, côte à côte.
function rendreComparaison() {
  const c = RESULTAT.comparaison;
  if (!c) {
    $('#d-privees').open = false;
    $('#t-comparaison').innerHTML = RESULTAT.params.comparer === false
      ? '<p class="petit">Une seule hypothèse calculée (celle des réglages avancés, section 4). Pour voir les deux côte à côte, cochez-y « Calculer aussi l’autre hypothèse » et relancez le calcul.</p>'
      : '<p class="petit">Aucune voie sans classement n’a son axe dans une parcelle : une seule hypothèse.</p>';
    return;
  }
  $('#d-privees').open = true;   // les deux hypothèses ont été demandées : on les montre
  const [h1, h2] = c.hypotheses;
  const resp = Object.keys(RESPONSABLES).filter(k => h1.par_responsable_ha[k] || h2.par_responsable_ha[k]);
  const cell = (h, k) => nf(h.par_responsable_ha[k] || 0, 2);
  $('#t-comparaison').innerHTML = `<p class="petit">${nf(c.km_deduits, 1)} km de voies sans classement (${c.troncons_deduits.toLocaleString('fr-FR')} morceaux) passent dans une parcelle. Ouverts au public, ils gardent la largeur de leur catégorie et reviennent au propriétaire de la voie ou à la commune ; fermés, ils n’ont de bande que s’ils desservent une construction. Rien ne permet de trancher depuis les données publiques : l’hypothèse « privées » est retenue par défaut, à vous de la changer si vous savez mieux (section 4).</p>
    <table class="tableau"><thead><tr><th>Responsable</th><th class="n">${esc(h1.libelle)}${c.option_retenue === h1.id ? ' <span class="badge arrete">retenue</span>' : ''} (ha)</th><th class="n">${esc(h2.libelle)}${c.option_retenue === h2.id ? ' <span class="badge arrete">retenue</span>' : ''} (ha)</th><th class="n">écart</th></tr></thead><tbody>${
  resp.map(k => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(NOM_RESP[k])}</td><td class="n">${cell(h1, k)}</td><td class="n">${cell(h2, k)}</td><td class="n">${nf((h2.par_responsable_ha[k] || 0) - (h1.par_responsable_ha[k] || 0), 2)}</td></tr>`).join('')
}<tr class="total"><td>Total</td><td class="n">${nf(h1.total_ha, 2)}</td><td class="n">${nf(h2.total_ha, 2)}</td><td class="n">${nf(h2.total_ha - h1.total_ha, 2)}</td></tr></tbody></table>`;
}

// Les parcelles du tableau, filtrées et triées : ce sont elles, et elles seules, que portent les listes CSV.
function parcellesVues() {
  const q = $('#filtre-parcelles').value.trim().toLowerCase();
  const seulGest = $('#filtre-gest').checked;
  const l = RESULTAT.parcelles.filter(p => (!q || `${p.section} ${p.numero} ${p.idu} ${Proprio.texteNoms(NOMS.fusion.get(p.idu))}`.toLowerCase().includes(q)) && (!seulGest || p.m2_gestionnaire >= 1));
  const { cle, sens } = TRI;
  return l.sort((a, b) => {
    const x = a[cle], y = b[cle];
    if (cle === 'section') return sens * ((x || '').localeCompare(y || '') || Number(a.numero) - Number(b.numero));
    return sens * ((Number(x) || 0) - (Number(y) || 0));
  });
}
function rendreParcelles() {
  const l = parcellesVues(), tout = RESULTAT.parcelles.length;
  const MAX = 1000;
  $('#compte-parcelles').textContent = `${l.length.toLocaleString('fr-FR')} parcelle(s)${l.length < tout ? ` sur ${tout.toLocaleString('fr-FR')}` : ''}${l.length > MAX ? `, dont ${MAX.toLocaleString('fr-FR')} affichées ici et toutes dans le CSV` : ''}`;
  majExports(l);
  $('#table-parcelles tbody').innerHTML = l.slice(0, MAX).map(p => `<tr data-idu="${esc(p.idu)}">
    <td>${esc(p.section)}</td><td>${esc(p.numero)}</td><td class="n">${m2(p.m2_total)}</td><td class="n">${m2(p.m2_gestionnaire)}</td>
    <td class="n">${m2(p.m2_proprietaire)}</td><td class="n">${m2(p.m2_voisin)}</td><td class="n">${m2(p.m2_voie_privee)}</td>
    <td class="petit">${esc(codesDe(p.regles).map(k => MOTIFS[k] || REGLES[k] || 'autre règle').join(', '))}${p.zoneU && !codesDe(p.regles).includes('R8') ? ' · zone U du PLU' : ''}${p.mention ? ` · ${esc(p.mention)}` : ''}</td><td class="petit">${celluleNoms(p)}</td></tr>`).join('');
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
    legende.onAdd = () => { const d = L.DomUtil.create('div', 'legende'); d.innerHTML = Object.entries(NOM_RESP).map(([k, v]) => `<div><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(v)}</div>`).join('')
      + '<div><span class="pastille" style="background:rgba(204,102,0,.15);border:1.5px dashed #cc6600"></span>Zone soumise, à titre indicatif (IGN)</div>'; return d; };
    legende.addTo(CARTE);
  }
  for (const k of ['zonage', 'surfaces', 'parcelles']) if (COUCHES[k]) { CARTE.removeLayer(COUCHES[k]); COUCHES.controle.removeLayer(COUCHES[k]); }
  const r = RESULTAT;
  COUCHES.zonage = r.zonage?.geometry ? L.geoJSON(r.zonage.geometry, {
    style: { color: '#cc6600', weight: 1.5, dashArray: '4 3', fillColor: '#cc6600', fillOpacity: 0.12 }, interactive: false,
  }).addTo(CARTE) : null;
  COUCHES.surfaces = L.geoJSON(r.carte, {
    style: f => ({ color: COULEURS[f.properties.responsable], weight: 0.5, fillColor: COULEURS[f.properties.responsable], fillOpacity: 0.55 }),
    onEachFeature: (f, l) => l.bindPopup(`<strong>${esc(NOM_RESP[f.properties.responsable])}</strong><br>${esc(NOM_VOIE[f.properties.categorie])}<br>${m2(f.properties.m2)} m² pour ce morceau${f.properties.voie_voisine ? `<br>Voie voisine : ${esc(f.properties.voie_voisine)}` : ''}${f.properties.mention ? `<br>${esc(f.properties.mention)}` : ''}<br><span class="petit">${esc(REGLES[f.properties.regle] || '')}</span>`),
  }).addTo(CARTE);
  COUCHES.parcelles = L.geoJSON({ type: 'FeatureCollection', features: r.parcelles.map(p => ({ type: 'Feature', geometry: p.geometry, properties: p })) }, {
    style: { color: '#334155', weight: 0.6, fill: true, fillOpacity: 0, opacity: 0.6 },
    onEachFeature: (f, l) => l.bindPopup(() => popupParcelle(f.properties)),
  }).addTo(CARTE);
  if (COUCHES.zonage) COUCHES.controle.addOverlay(COUCHES.zonage, r.zonage.source === 'reconstruit' ? 'Zone soumise, estimée' : 'Zone soumise, à titre indicatif (IGN)');
  COUCHES.controle.addOverlay(COUCHES.surfaces, 'Surfaces par responsable');
  COUCHES.controle.addOverlay(COUCHES.parcelles, 'Parcelles concernées (clic)');
  const b = COUCHES.surfaces.getBounds();
  if (b.isValid()) CARTE.fitBounds(b); else if (r.parcelles.length) CARTE.fitBounds(COUCHES.parcelles.getBounds());
  else CARTE.setView([46.6, 2.5], 6);
  setTimeout(() => CARTE.invalidateSize(), 50);
}
function popupParcelle(p) {
  const lignes = Object.entries(p.par_responsable || {}).filter(([, v]) => v >= 0.5)
    .map(([k, v]) => `<tr><td><span class="pastille" style="background:${COULEURS[k]}"></span>${esc(NOM_RESP[k])}</td><td style="text-align:right">${m2(v)} m²</td></tr>`).join('');
  return `<div class="popup-parcelle"><strong>Parcelle ${esc(p.section)} ${esc(p.numero)}</strong> <span class="petit">(${esc(p.idu)})</span>
    ${p.zoneU ? '<br><em>Zone U du PLU</em>' : ''}<br>Surface soumise : <strong>${m2(p.m2_total)} m²</strong>
    <table>${lignes}</table>${p.gestionnaires ? `<div class="petit">Gestionnaire de la voie : ${esc(p.gestionnaires)}</div>` : ''}
    ${p.mention ? `<div class="petit">Mention : ${esc(p.mention)}</div>` : ''}<div class="petit">Pourquoi :<ul>${codesDe(p.regles).map(k => `<li>${esc(REGLES[k] || 'Autre règle')}</li>`).join('')}</ul></div>${p.parcelles_voisines_origine ? `<div class="petit">Constructions voisines en cause, parcelles : ${esc(p.parcelles_voisines_origine)}</div>` : ''}
    ${bulleNoms(p)}</div>`;
}

// ------------------------------------------------------------------------------------------------------------
// Propriétaires : A. open data des personnes morales (précalcul) ; B. fichier de la commune, lu dans le navigateur
// ------------------------------------------------------------------------------------------------------------
const nonIdentifie = () => (NOMS.commune ? Proprio.NON_IDENTIFIE.commune : Proprio.NON_IDENTIFIE.pm);
const sourceCourte = r => (r.source === 'pm' ? `fichier public DGFiP${NOMS.millesime ? ` ${NOMS.millesime}` : ''}` : Proprio.libelleSource(r.source, NOMS.millesime));
function celluleNoms(p) {
  const l = NOMS.fusion.get(p.idu);
  if (!NOMS.pm && !NOMS.commune) return '';
  if (!l?.length) return `<span class="petit gris">${esc(nonIdentifie())}</span>`;
  return l.map(r => `${esc(r.nom)}${r.droit && r.droit !== 'P' ? ` <span class="petit">(${esc(Proprio.libelleDroit(r.droit))})</span>` : ''}${Proprio.estPublique(r) ? ' <span class="badge arrete">public</span>' : ''}`).join('<br>')
    + `<div class="petit gris">${esc([...new Set(l.map(sourceCourte))].join(' ; '))}</div>`;
}
function bulleNoms(p) {
  if (!NOMS.pm && !NOMS.commune) return '';
  const l = NOMS.fusion.get(p.idu);
  if (!l?.length) return `<div class="petit"><em>${esc(nonIdentifie())}</em></div>`;
  return `<div class="petit"><strong>Propriétaire(s) :</strong> ${l.map(r => `${esc(r.nom)}${r.droit && r.droit !== 'P' ? ` (${esc(Proprio.libelleDroit(r.droit))})` : ''}${r.siren ? ` — SIREN ${esc(r.siren)}` : ''}${r.adresse ? `<br>${esc(r.adresse)}${r.adresseSource ? ` (${esc(r.adresseSource)})` : ''}` : ''}`).join('<br>')}
    <br><em>Source : ${esc([...new Set(l.map(sourceCourte))].join(' ; '))}</em></div>`;
}
function majNoms() {
  NOMS.fusion = Proprio.fusionner(RESULTAT?.parcelles || [], NOMS.pm, NOMS.commune);
  $('#b-effacer-proprietaires').disabled = !NOMS.commune && !NOMS.fichiers.length;
  if (RESULTAT && !RESULTAT.vide) rendreParcelles(); else majExports();
  majCourriers();
}
// Boutons des exports : fermés si un réglage a changé ou si rien n'est à écrire ; les deux listes disent leur nombre de lignes.
function majExports(vues = RESULTAT && !RESULTAT.vide ? parcellesVues() : []) {
  const perime = $('#s-resultats').classList.contains('perime'), noms = NOMS.fusion.size > 0 && $('#o-noms-exports').checked;
  const lignes = n => ` : ${n.toLocaleString('fr-FR')} ligne${n > 1 ? 's' : ''}`;
  const riverains = noms ? Proprio.riverains(vues, NOMS.fusion).length : 0;
  for (const b of document.querySelectorAll('[data-export]')) {
    const t = b.dataset.export;
    b.disabled = perime || (['riverains', 'courriers'].includes(t) && !noms) || (t === 'csv' && !vues.length) || (t === 'riverains' && !riverains);
    if (t === 'csv') b.lastChild.textContent = `Parcelles${lignes(vues.length)} (CSV pour Excel)`;
    if (t === 'riverains') b.lastChild.textContent = `Liste des riverains${noms ? lignes(riverains) : ''} (CSV)`;
  }
}
$('#o-noms-exports').addEventListener('change', majNoms);

// À côté des boutons : combien de courriers sortiront, et ce qu'il faut faire avant si c'est zéro. Le compte est celui du fichier (exports.js).
function majCourriers() {
  const z = $('#etat-courriers');
  if (!RESULTAT || RESULTAT.vide) { z.innerHTML = ''; return; }
  const n = (x, un, des) => `${x.toLocaleString('fr-FR')} ${x > 1 ? des : un}`, recherche = $('#b-sirene') && !$('#b-sirene').disabled;
  const d = destinataires(RESULTAT, COMMUNE.nom, NOMS.fusion), sans = d.sans.length, aFaire = recherche
    ? 'Cherchez d’abord les adresses avec le bouton « Chercher l’adresse… » (partie « Propriétaires des parcelles », plus haut), ou chargez-y le fichier des propriétaires de la commune.'
    : 'Chargez d’abord le fichier des propriétaires de la commune (partie « Propriétaires des parcelles », plus haut).';
  let texte, pret = false;
  if (!d.parcelles.length) texte = 'aucune parcelle n’a de bande à la charge de la commune, il n’y a donc pas de courrier à faire.';
  else if (NOMS.fusion.size && !$('#o-noms-exports').checked) texte = 'les noms des propriétaires sont exclus des fichiers. Cochez « Inclure les noms des propriétaires », plus haut, pour les préparer.';
  else if (d.avec.length) { pret = true; texte = `${n(d.avec.length, 'courrier prêt', 'courriers prêts')}.${sans ? ` ${n(sans, 'propriétaire reste', 'propriétaires restent')} sans adresse connue : la fin du fichier en donne la liste.` : ''}`; }
  else if (sans) texte = `0 courrier pour l’instant. ${n(sans, 'propriétaire est connu, mais pas son adresse', 'propriétaires sont connus, mais pas leur adresse')}. ${aFaire}`;
  else texte = `0 courrier pour l’instant : aucun propriétaire à qui écrire n’est connu. ${recherche ? 'Chargez d’abord le fichier des propriétaires de la commune (partie « Propriétaires des parcelles », plus haut).' : aFaire}`;
  z.innerHTML = `<p class="ch-encadre ${pret ? 'ch-fait' : 'ch-conseil'}"><strong>Courriers par propriétaire :</strong> ${esc(texte)}${!pret && sans && recherche && NOMS.fusion.size && $('#o-noms-exports').checked ? ' <button type="button" class="ch-b3" id="b-vers-adresses">Aller à ce bouton</button>' : ''}</p>`;
}
$('#etat-courriers').addEventListener('click', ev => {
  if (ev.target.id !== 'b-vers-adresses') return;
  $('#b-sirene').scrollIntoView({ block: 'center' }); $('#b-sirene').focus({ preventScroll: true });
});

async function chargerPersonnesMorales() {
  NOMS.pm = null; NOMS.millesime = null;
  const etat = $('#etat-pm');
  if (!COMMUNE || !RESULTAT || RESULTAT.vide) { etat.innerHTML = ''; majNoms(); return; }
  const insee = COMMUNE.insee, dep = COMMUNE.dep;
  etat.textContent = 'Recherche des propriétaires qui sont des organismes ou des sociétés (fichier public de l’administration fiscale, DGFiP)…';
  try {
    const j = await personnesMoralesDe({ insee, dep }); // null si le département n'est pas préparé, sans requête en erreur
    if (COMMUNE?.insee !== insee) return;
    if (!j) {
      etat.innerHTML = `<p class="ch-encadre ch-a-verifier">Le fichier public des sociétés et organismes propriétaires n’est pas encore prêt pour ce département (${esc(dep)}). Vous pouvez charger le fichier de la commune ci-dessous.</p>`;
      majNoms(); return;
    }
    NOMS.pm = Proprio.depuisPersonnesMorales(j);
    NOMS.millesime = j.millesime;
    majNoms();
    const n = RESULTAT.parcelles.filter(p => NOMS.pm.has(p.idu)).length;
    const pub = RESULTAT.parcelles.filter(p => (NOMS.pm.get(p.idu) || []).some(Proprio.estPublique)).length;
    const sirens = new Set([...NOMS.pm.entries()].filter(([i]) => RESULTAT.parcelles.some(p => p.idu === i)).flatMap(([, l]) => l.map(x => x.siren)).filter(x => /^\d{9}$/.test(x)));
    etat.innerHTML = `<p>${n.toLocaleString('fr-FR')} parcelle(s) sur ${RESULTAT.parcelles.length.toLocaleString('fr-FR')} appartiennent à une société ou à un organisme (« personne morale ») nommé dans le fichier public de l’administration fiscale (DGFiP, année ${esc(j.millesime)}), dont ${pub.toLocaleString('fr-FR')} à un organisme public. Les autres : « ${esc(Proprio.NON_IDENTIFIE.pm)} » (particulier, société d’une seule personne ou entrepreneur individuel : ce fichier public ne les contient pas). Ce fichier ne donne pas d’adresse.</p>
      ${sirens.size ? `<p><button type="button" id="b-sirene" class="ch-b2">Chercher l’adresse de ces ${sirens.size} sociétés et organismes</button> <span class="petit">Adresse de leur siège, dans l’annuaire public des entreprises (SIRENE). Seuls leurs numéros SIREN sont envoyés à ce service de l’État ; rien du fichier de la commune.</span> <span id="etat-sirene" class="petit"></span></p>` : ''}`;
    majCourriers();   // le bouton de recherche des adresses vient d'apparaître : le mot à côté des courriers y renvoie
  } catch (e) {
    etat.innerHTML = `<p class="ch-encadre ch-a-verifier">Le fichier public des sociétés et organismes propriétaires ne répond pas : ${esc(e.message)}.</p>`;
    majNoms();
  }
}

// Adresse du siège par SIRENE, sur geste de l'utilisateur, pour les seuls titulaires de l'open data (source « pm »).
$('#etat-pm').addEventListener('click', async ev => {
  if (ev.target.id !== 'b-sirene' || !NOMS.pm) return;
  const b = ev.target; b.disabled = true;
  const recs = [...NOMS.pm.values()].flat().filter(r => r.source === 'pm' && /^\d{9}$/.test(r.siren));
  const sirens = [...new Set(RESULTAT.parcelles.flatMap(p => (NOMS.pm.get(p.idu) || []).map(r => r.siren)).filter(x => /^\d{9}$/.test(x)))];
  const adr = new Map();
  let i = 0, err = 0;
  for (const siren of sirens) {
    $('#etat-sirene').textContent = `${++i} / ${sirens.length}…`;
    try {
      const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${siren}&page=1&per_page=1`, { signal: AbortSignal.timeout(15000) });
      if (r.status === 429) { await new Promise(t => setTimeout(t, 2000)); i--; sirens.push(siren); continue; }
      const e = r.ok ? (await r.json()).results?.find(x => x.siren === siren) : null;
      if (e?.siege) {
        const s = e.siege;
        const voie = [s.numero_voie, s.type_voie, s.libelle_voie].filter(Boolean).join(' ');
        adr.set(siren, [s.complement_adresse, voie, [s.code_postal, s.libelle_commune].filter(Boolean).join(' ')].filter(Boolean).join(', ') || s.adresse || '');
      }
    } catch { err++; }
    await new Promise(t => setTimeout(t, 160)); // moins de 7 requêtes par seconde
  }
  for (const r of recs) if (adr.get(r.siren)) { r.adresse = adr.get(r.siren); r.adresseSource = 'siège, répertoire SIRENE'; }
  $('#etat-sirene').textContent = `${adr.size} adresse(s) trouvée(s)${err ? `, ${err} erreur(s)` : ''}. Adresse du siège : pas forcément celle du gestionnaire du bien ; une copropriété s’adresse au syndic.`;
  majNoms();
});

$('#attestation-proprietaires').addEventListener('change', ev => { $('#f-proprietaires').disabled = !ev.target.checked; });
$('#f-proprietaires').addEventListener('change', async ev => {
  const fs = [...ev.target.files];
  ev.target.value = '';
  if (!fs.length) return;
  const etat = $('#etat-proprietaires');
  const decrits = [];
  for (const f of fs) {
    const d = Proprio.detecter(await Proprio.premieresLignes(f));
    decrits.push({ blob: f, nomFichier: f.name, ...d });
  }
  const inconnus = decrits.filter(d => d.type === 'inconnu' || d.type === 'vide');
  etat.innerHTML = `<ul>${decrits.map(d => `<li>${esc(d.nomFichier)} : ${esc(Proprio.LIBELLES_TYPES[d.type] || d.type)}</li>`).join('')}</ul>`
    + (inconnus.length ? '<p class="ch-encadre ch-bloquant">Format non reconnu : choisissez un CSV (séparateur « ; », « , » ou tabulation, avec une ligne d’en-tête) ou les fichiers MAJIC.</p>' : '');
  NOMS.fichiers = decrits.filter(d => !inconnus.includes(d));
  const generiques = NOMS.fichiers.filter(d => d.type === 'csv');
  if (generiques.length) { rendreColonnes(generiques); return; }
  $('#colonnes-proprietaires').innerHTML = '';
  if (NOMS.fichiers.length) lireProprietaires();
});

// CSV générique (export BALTIC ou autre) : l'utilisateur dit quelle colonne est quoi ; on propose d'après l'en-tête.
const DEVINE = {
  idu: /^(idu|idpar|id_?parcelle|identifiant|ref(erence)?_?cadastrale|parcelle)$/i, section: /^(section|sec|ccosec)$/i,
  numero: /^(numero|num|n°|no|n° (de )?plan|numero_?plan|dnupla|plan)$/i, nom: /(nom|denom|ddenom|proprietaire|titulaire|raison)/i,
  adresse: /(adresse|adr|dlign|voie|code_?postal|cp|ville|commune_?adr)/i,
};
function rendreColonnes(generiques) {
  $('#colonnes-proprietaires').innerHTML = generiques.map((d, k) => {
    const opts = sel => `<option value="">—</option>${d.entetes.map((h, i) => `<option value="${i}"${sel(h, i) ? ' selected' : ''}>${esc(h || `colonne ${i + 1}`)}</option>`).join('')}`;
    const prem = re => d.entetes.findIndex(h => re.test(Proprio.normaliserEntete(h)));
    const adr = d.entetes.map((h, i) => (DEVINE.adresse.test(Proprio.normaliserEntete(h)) ? i : -1)).filter(i => i >= 0);
    const choix = (cle, i) => `<label>${esc(cle)} <select data-f="${k}" data-c="${cle}">${opts((h, j) => j === i)}</select></label>`;
    return `<fieldset class="petit"><legend>${esc(d.nomFichier)} : colonnes</legend><div class="ligne-champs">
      ${choix('idu', prem(DEVINE.idu))}${choix('section', prem(DEVINE.section))}${choix('numero', prem(DEVINE.numero))}${choix('nom', prem(DEVINE.nom))}
      ${choix('adresse 1', adr[0] ?? -1)}${choix('adresse 2', adr[1] ?? -1)}${choix('adresse 3', adr[2] ?? -1)}</div>
      <p class="petit">Identifiant de parcelle (14 caractères, ex. 13040000AB0012) ou, à défaut, section et numéro ; nom ; jusqu’à trois colonnes d’adresse.</p></fieldset>`;
  }).join('') + '<button type="button" id="b-lire-proprietaires" class="ch-b2">Lire le fichier</button>';
}
$('#colonnes-proprietaires').addEventListener('click', ev => {
  if (ev.target.id !== 'b-lire-proprietaires') return;
  const generiques = NOMS.fichiers.filter(d => d.type === 'csv');
  generiques.forEach((d, k) => {
    const v = c => { const x = $(`#colonnes-proprietaires select[data-f="${k}"][data-c="${c}"]`).value; return x === '' ? null : Number(x); };
    d.colonnes = { idu: v('idu'), section: v('section'), numero: v('numero'), nom: v('nom'), adresse: [v('adresse 1'), v('adresse 2'), v('adresse 3')].filter(x => x !== null) };
  });
  lireProprietaires();
});

let WORKER_NOMS = null;
function lireProprietaires() {
  if (!RESULTAT || RESULTAT.vide || !NOMS.fichiers.length) return;
  const etat = $('#etat-proprietaires');
  const manque = NOMS.fichiers.find(d => d.type === 'csv' && (!d.colonnes || d.colonnes.nom === null || (d.colonnes.idu === null && (d.colonnes.section === null || d.colonnes.numero === null))));
  if (manque) { etat.insertAdjacentHTML('beforeend', `<p class="ch-encadre ch-bloquant">${esc(manque.nomFichier)} : choisissez la colonne du nom et celle de l’identifiant de parcelle (ou la section et le numéro).</p>`); return; }
  if (WORKER_NOMS) WORKER_NOMS.terminate();
  const p = document.createElement('p'); p.textContent = 'Lecture dans votre navigateur…'; etat.appendChild(p);
  WORKER_NOMS = new Worker(new URL('./proprietaires-worker.js', import.meta.url), { type: 'module' });
  WORKER_NOMS.onmessage = ev => {
    const m = ev.data;
    WORKER_NOMS.terminate(); WORKER_NOMS = null;
    if (m.type === 'erreur') { p.className = 'ch-encadre ch-bloquant'; p.textContent = `Lecture impossible : ${m.message}`; return; }
    NOMS.commune = new Map(m.noms);
    const s = m.stats;
    const n = RESULTAT.parcelles.filter(x => NOMS.commune.has(x.idu)).length;
    p.className = n ? 'ch-encadre ch-fait' : 'ch-encadre ch-a-verifier';
    p.textContent = `${s.lignes.toLocaleString('fr-FR')} ligne(s) lue(s) ; ${n.toLocaleString('fr-FR')} parcelle(s) concernée(s) sur ${RESULTAT.parcelles.length.toLocaleString('fr-FR')} ont un nom tiré du fichier de la commune`
      + `${s.ambigues ? ` ; ${s.ambigues} ligne(s) écartée(s) : section et numéro présents sous plusieurs préfixes (donnez l’identifiant complet)` : ''}`
      + `${s.comptesSansProprietaire ? ` ; ${s.comptesSansProprietaire} compte(s) de propriétaire sans nom (ajoutez la table ou le fichier des propriétaires)` : ''}`
      + `${n ? '' : ' : vérifiez que le fichier est bien celui de cette commune et les colonnes choisies'}. Ces noms passent devant ceux du fichier public.`;
    majNoms();
  };
  WORKER_NOMS.onerror = e => { p.className = 'ch-encadre ch-bloquant'; p.textContent = `Lecture impossible : ${e.message || 'erreur du navigateur'}`; };
  WORKER_NOMS.postMessage({ fichiers: NOMS.fichiers.map(({ blob, type, sep, colonnes }) => ({ blob, type, sep, colonnes })),
    parcelles: RESULTAT.parcelles.map(({ idu, section, numero }) => ({ idu, section, numero })) });
}
$('#b-effacer-proprietaires').addEventListener('click', () => {
  if (WORKER_NOMS) { WORKER_NOMS.terminate(); WORKER_NOMS = null; }
  NOMS.commune = null; NOMS.fichiers = [];
  $('#colonnes-proprietaires').innerHTML = '';
  $('#etat-proprietaires').innerHTML = '<p>Noms du fichier effacés de la page.</p>';
  majNoms();
});
const nomsPourExport = () => ({ parIdu: NOMS.fusion, millesime: NOMS.millesime, fichier: !!NOMS.commune, inclure: $('#o-noms-exports').checked });

// Exports
document.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => {
  if (!RESULTAT) return;
  const f = Param.fiche(COMMUNE.dep);
  const meta = {
    commune: COMMUNE.nom, insee: COMMUNE.insee, departement: COMMUNE.dep, calcule_le: new Date().toISOString(),
    arrete: referenceArrete(f?.arrete),
    largeurs: RESULTAT.params.largeurs, niveau_zone: RESULTAT.params.niveauZone || null, references: RESULTAT.params.references,
    bornees_au_domaine_public: Object.keys(RESULTAT.params.bornes || {}), rayon: RESULTAT.params.rayonConstructions,
    options: { chemins: RESULTAT.params.chemins, voies_dans_parcelle_privees: RESULTAT.params.voiesDansParcellePrivees,
      voies_ferrees: RESULTAT.params.fer, dfci: RESULTAT.params.dfci, accotement_m: RESULTAT.params.accotement,
      enrobe_au_dela_de_la_chaussee_m: RESULTAT.params.debords,
      marge_emprise_m: RESULTAT.params.margeEmprise },
    terre_plein_central_retire_ha: RESULTAT.stats?.terre_plein_retire_ha ?? null, bretelles_km: RESULTAT.stats?.km_bretelles ?? null,
    a_confirmer_par_voie_voisine: RESULTAT.totaux.a_confirmer_par_voisin || [],
    sources: 'IGN (BD TOPO, Parcellaire Express, zonage informatif des OLD, couche bêta des zones des 50 m), GPU par API Carto, ministère chargé des transports (gestionnaires du réseau routier national), DGFiP (parcelles des personnes morales) — Licence Ouverte 2.0',
    avertissement: "Aide à la décision, à vérifier : le zonage de l'IGN est informatif, ce qui fait foi est l'arrêté préfectoral, sa carte et l'annexe du PLU.",
  };
  const base = `debroussaillement-${COMMUNE.insee}`;
  const type = b.dataset.export;
  const noms = nomsPourExport();
  const vues = { ...RESULTAT, parcelles: parcellesVues() };   // les deux listes suivent le filtre du tableau
  if (type === 'csv') telechargerFichier(`${base}-parcelles.csv`, csv(vues, meta, noms), 'text/csv;charset=utf-8');
  else if (type === 'riverains') { const t = riverainsCsv(vues, meta, noms); if (t) telechargerFichier(`${base}-riverains.csv`, t, 'text/csv;charset=utf-8'); }
  else if (type === 'courriers') { const t = courriers(RESULTAT, meta, noms); if (t) telechargerFichier(`${base}-courriers-proprietaires.txt`, '﻿' + t, 'text/plain;charset=utf-8'); }
  else if (type === 'geojson') telechargerFichier(`${base}.geojson`, geojson(RESULTAT, meta), 'application/geo+json');
  else if (type === 'kml') telechargerFichier(`${base}.kml`, kml(RESULTAT, meta, noms), 'application/vnd.google-earth.kml+xml');
  else if (type === 'courrier') telechargerFichier(`${base}-courrier-riverains.txt`, '﻿' + courrier(meta), 'text/plain;charset=utf-8');
}));

// Ouverture directe par l'adresse : index.html#insee=13040
(async () => {
  await Param.chargerBase();
  const m = location.hash.match(/insee=(\d[\dAB]\d{3})/);
  if (m) {
    try {
      const r = await fetch(`https://geo.api.gouv.fr/communes/${m[1]}?fields=nom,code,codeDepartement,codesPostaux`, { signal: AbortSignal.timeout(15000) });
      if (r.ok) { const c = await r.json(); choisir({ insee: c.code, nom: c.nom, dep: c.codeDepartement, cp: (c.codesPostaux || [])[0] || '' }); }
    } catch { /* hors ligne */ }
  }
})();
