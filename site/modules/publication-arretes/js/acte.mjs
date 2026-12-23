// Maquette « Rédiger et publier un arrêté de voirie » : contenu de l'acte mis en page.
// Pur : renvoie des chaînes ; toute valeur saisie passe par esc(). Le plan annexé (SVG) est fourni par l'appelant.
//
// contenuActe décrit l'acte une seule fois (en-tête, visas, considérants, articles, signature, mentions de la
// publication électronique, annexe) ; rendreActe en fait le HTML imprimable en PDF, js/docx.mjs la version modifiable
// (.docx). Les deux produits portent donc le même texte.
//
// Mentions de la publication électronique (CGCT, art. R. 2131-1, d'après l'étude du 15/12/2026) : prénom, nom et
// qualité du signataire et date de mise en ligne, en caractères lisibles sur l'acte. La maquette ne saisit aucun nom :
// ce sont des champs laissés à la commune.
import { deCommune, aCommune } from './commune.mjs';
import { dateLongue, sensDeviationTexte } from './modeles.mjs';
import { schema, svgSchema, LEGENDE_SCHEMAS } from './schemas.mjs';
import { annexeSchemas } from './schemas-communes.mjs';
import { LEGENDE_PLAN_RESEAU } from './reseau-pr.mjs';
import { logoValide, dimensionsCm, CADRE, srcSur } from './logos.mjs';
import { LEGENDE_PLAN_DEVIATION } from './deviation-etat.mjs';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const para = t => esc(t).replace(/\n/g, '<br>');

export const AVERTISSEMENT = 'Maquette de démonstration InfraCarto : projet d’acte sans valeur juridique, à faire relire par le service compétent.';
export const CHAMPS_SIGNATAIRE = ['Prénom', 'Nom', 'Qualité'];
export const NOTE_SIGNATAIRE = '[À compléter par la commune : prénom, nom et qualité du signataire, en caractères lisibles (CGCT, art. R. 2131-1). La maquette n’en saisit aucun.]';
export const MISE_EN_LIGNE = 'Mis en ligne sur le site internet de la commune le';
export const NOTE_MISE_EN_LIGNE = '[À compléter par la commune lors de la mise en ligne ; l’acte reste en ligne deux mois au moins.]';
// Arrêté de l'État (17/12/2026) : mêmes champs laissés en blanc, rédigés pour le service de l'État.
export const NOTE_SIGNATAIRE_ETAT = '[À compléter par le service : prénom, nom et qualité du signataire, en caractères lisibles. La maquette n’en saisit aucun.]';
export const PUBLICATION_ETAT = 'Publié au recueil des actes administratifs de la préfecture le';
export const NOTE_PUBLICATION_ETAT = '[À compléter par le service lors de la publication.]';
// Un article : ses blocs (texte, ou tableau { colonnes, lignes }) ; sans blocs, son texte seul (18/12/2026).
export const blocsArticle = x => (Array.isArray(x.blocs) && x.blocs.length ? x.blocs : [{ texte: x.texte }]);
export const lignesBlocs = blocs => blocs.flatMap(b => (b.tableau ? [...b.tableau.colonnes, ...b.tableau.lignes.flat()] : String(b.texte ?? '').split('\n')));
export const tableauHTML = t => `<div class="acte-tableau-cadre"><table class="acte-tableau"><thead><tr>${t.colonnes.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>`
  + `<tbody>${t.lignes.map(l => `<tr>${l.map(c => `<td>${para(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const titreArticle = x => `${x.numero === 1 ? 'Article 1er' : `Article ${x.numero}`}${x.intitule ? ` – ${x.intitule}` : ''}`;
// Images jointes par l'utilisateur (arrêté de l'État, lot « fond », 22/12/2026) : « Figure 1 : légende », dans l'aperçu,
// le PDF et le .docx (même texte : lignesActe).
const figureActe = f => ({ titre: `Figure ${f.n} : ${f.legende}`, src: f.src, type: f.type, largeur: f.largeur, hauteur: f.hauteur });

// Déviation : un itinéraire (orange), ou un par sens (orange, violet), nommés comme dans l'article.
function legendeDeviation(a) {
  if (a.deviation_sens) return `, déviation ${sensDeviationTexte(a.deviation_sens.de, a.deviation_sens.a)} en orange tireté, ${sensDeviationTexte(a.deviation_sens.a, a.deviation_sens.de)} en violet pointillé`;
  return a.deviation?.length ? ', déviation en orange pointillé' : '';
}

/**
 * a : arrêté construit (modeles.construireArrete) ; commune : { nom, departement }.
 */
// planEtat (arrêté de l'État, 18/12/2026) : plan de situation sur le réseau à PR (SVG fait par js/reseau-pr.mjs
// d'après le référentiel chargé par la page), ou '' s'il n'a pas pu être dressé.
// logo (18/12/2026) : image de l'en-tête (js/logos.mjs : blason ou logo de la commune, bloc-marque de l'État, ou image
// de l'agent) ; sa mention d'auteur et de licence (credit) est portée en bas de l'acte, dans le PDF comme dans le .docx.
// planDeviation (18/12/2026) : plan de la déviation tracée sur la carte (SVG fait par js/geo.mjs), ou ''.
export function contenuActe(a, { commune = null, planEtat = '', planDeviation = '', logo = null } = {}) {
  return avecLogo(a.autorite === 'etat' ? contenuActeEtat(a, planEtat, planDeviation) : contenuActeCommune(a, commune), logo, a.autorite === 'etat');
}
function avecLogo(k, logo, etat) {
  const l = logoValide(logo);
  if (!l) return { ...k, logo: null, credit: '' };
  return { ...k, logo: { ...l, cm: dimensionsCm(l.largeur, l.hauteur, etat ? CADRE.etat : CADRE.commune) }, credit: l.credit };
}
function contenuActeCommune(a, commune) {
  const c = commune || a.commune || {};
  return {
    avertissement: AVERTISSEMENT,
    commune: `Commune ${deCommune(c.nom)}`,
    departement: c.departement || '',
    reference: `Arrêté n° ${a.numero || '…'}`,
    titre: a.intitule,
    autorite: a.signataire.delegation ? 'Le Maire de la commune, et par délégation,' : `Le Maire de la commune ${deCommune(c.nom)},`,
    visas: [...a.visas],
    considerants: [...a.considerants],
    proposition: '',
    arrete: 'ARRÊTE',
    articles: a.articles.map(x => ({ titre: titreArticle(x), texte: x.texte, blocs: blocsArticle(x) })),
    faitA: `Fait ${aCommune(c.nom)}, le ${a.date_signature ? dateLongue(a.date_signature) : '…'}`,
    formule: a.signataire.formule || '',
    fonction: a.signataire.fonction,
    champs: CHAMPS_SIGNATAIRE,
    noteSignataire: NOTE_SIGNATAIRE,
    miseEnLigne: MISE_EN_LIGNE,
    noteMiseEnLigne: NOTE_MISE_EN_LIGNE,
    // liste d'emplacements annexée (23/12/2026) ; sans voie ni point, pas de plan
    ...(a.annexe_liste ? { liste: { titre: a.annexe_liste.titre, tableau: { colonnes: a.annexe_liste.colonnes, lignes: a.annexe_liste.lignes }, total: `Total : ${a.annexe_liste.total} emplacement${a.annexe_liste.total > 1 ? 's' : ''}.` } } : {}),
    annexe: a.sans_plan ? null : {
      titre: 'Annexe : plan de situation',
      legende: `Tracé de l’arrêté en bleu${legendeDeviation(a)}${a.portee === 'emplacement' ? ', emplacement en rouge' : ''}${a.modele?.id === 'circ-sens-unique' ? ', repères A et B du sens de circulation' : ''} ; voies voisines en gris. Fond : © IGN — BD TOPO, Licence Ouverte 2.0.`,
      joint: 'Plan de situation joint au présent arrêté (établi dans InfraCarto d’après la BD TOPO de l’IGN).',
    },
    // schémas de principe joints par la commune (23/12/2026) : une annexe à part, après le plan
    ...(a.schemas_joints?.length ? { annexe_schemas: annexeSchemas(a.schemas_joints, a.options_schemas) } : {}),
  };
}

// Arrêté de l'État : en-tête du service, autorité du préfet, « Sur proposition de … », articles titrés, annexe des
// schémas de signalisation (joints par le service ; la maquette ne dessine pas de plan pour une route à PR).
function contenuActeEtat(a, planEtat = '', planDeviation = '') {
  const e = a.entete || {};
  return {
    avertissement: AVERTISSEMENT,
    commune: e.service || 'Service de l’État',
    departement: '',
    reference: `Arrêté n° ${a.numero || '…'}`,
    titre: a.intitule,
    autorite: e.autorite || 'Le préfet,',
    visas: [...a.visas],
    considerants: [...a.considerants],
    proposition: e.proposition ? `Sur proposition ${e.proposition.replace(/[.;,]+$/, '')},` : '',
    arrete: 'ARRÊTE',
    articles: a.articles.map(x => ({ titre: titreArticle(x), texte: x.texte, blocs: blocsArticle(x), figures: (x.figures || []).map(figureActe) })),
    faitA: `Fait à ${e.fait_a || '…'}, le ${a.date_signature ? dateLongue(a.date_signature) : '…'}`,
    formule: a.signataire.formule || '',
    fonction: a.signataire.fonction,
    champs: CHAMPS_SIGNATAIRE,
    noteSignataire: NOTE_SIGNATAIRE_ETAT,
    miseEnLigne: PUBLICATION_ETAT,
    noteMiseEnLigne: NOTE_PUBLICATION_ETAT,
    annexe: avecImages(annexeEtat(e, planEtat, planDeviation), (a.images_annexe || []).map(figureActe)),
  };
}
// Annexe de l'État complétée des images jointes en annexe ; une annexe de ces seules images s'il n'y en a pas d'autre.
function avecImages(annexe, images) {
  if (!images.length) return annexe;
  if (!annexe) return { titre: 'Annexe : documents joints', legende: '', joint: '', schemas: [], images };
  return { ...annexe, titre: `${annexe.titre} et documents joints`, images };
}

// Annexe de l'arrêté de l'État : schémas de principe dessinés par InfraCarto (js/schemas.mjs, 18/12/2026), et/ou
// schémas d'un guide cités par le service (joints par lui).
// Plan de situation sur le réseau à PR (18/12/2026) : première figure de l'annexe, pleine largeur.
// Plan de la déviation (18/12/2026) : figure suivante, pleine largeur ; compté avec le plan de situation (« plans »).
function annexeEtat(e, planReseau = '', planDeviation = '') {
  const joints = (e.schemas_joints || []).map(schema).filter(Boolean);
  const plans = [...(planReseau ? [{ id: 'plan', titre: 'Plan de situation sur le réseau à PR', svg: planReseau, pleine: true }] : []),
    ...(planDeviation ? [{ id: 'deviation', titre: 'Plan de la déviation', svg: planDeviation, pleine: true }] : [])];
  const plan = plans.length > 0;
  const nomPlans = plans.length > 1 ? 'plans de situation et de la déviation' : planReseau ? 'plan de situation' : 'plan de la déviation';
  if (!joints.length && !e.schemas && !plan) return null;
  if (!joints.length && !plan) return {
    titre: 'Annexe : schémas de signalisation',
    legende: 'Schémas joints par le service ; la maquette ne les dessine pas.',
    joint: `Schémas de signalisation temporaire joints au présent arrêté : ${e.schemas}.`,
    schemas: [],
  };
  const n = joints.length + plans.length;
  const Plans = nomPlans.charAt(0).toUpperCase() + nomPlans.slice(1);
  return {
    titre: plan && joints.length ? `Annexe : ${nomPlans} et schémas de signalisation` : plan ? `Annexe : ${nomPlans}` : 'Annexe : schémas de signalisation',
    legende: [planReseau ? LEGENDE_PLAN_RESEAU : '', planDeviation ? LEGENDE_PLAN_DEVIATION : '', joints.length ? LEGENDE_SCHEMAS : '', e.schemas ? `Schémas cités à l’article « Signalisation » (${e.schemas}) : joints par le service.` : ''].filter(Boolean).join(' '),
    joint: `${plan && joints.length ? `${Plans} et schémas de principe` : plan ? Plans : n > 1 ? 'Schémas de principe' : 'Schéma de principe'} joint${n > 1 ? 's' : ''} au présent arrêté (${n}), images non insérées dans ce fichier : voir le PDF.`,
    // figures de l'annexe (nom gardé : « schemas ») ; pleine : sur toute la largeur de la page
    schemas: [...plans, ...joints.map((x, i) => ({ id: x.id, titre: `Schéma ${i + 1} : ${x.titre}`, svg: svgSchema(x.id) }))],
  };
}

// Le texte de l'acte, ligne par ligne, dans l'ordre de lecture (essais ; comparaison avec la conversion du .docx).
// image : le plan est inséré ; schemas : les schémas de la commune le sont (sinon, une mention le dit).
export function lignesActe(k, { image = true, schemas = image } = {}) {
  return [
    k.avertissement, k.commune, k.reference, ...(k.departement ? [k.departement] : []), k.titre, k.autorite,
    ...k.visas, ...k.considerants, ...(k.proposition ? [k.proposition] : []), k.arrete,
    ...k.articles.flatMap(x => [x.titre, ...lignesBlocs(x.blocs || [{ texte: x.texte }]), ...(x.figures || []).map(f => f.titre)]),
    k.faitA, ...(k.formule ? [k.formule] : []), k.fonction, ...k.champs.map(c => `${c} :`), k.noteSignataire,
    `${k.miseEnLigne} :`, k.noteMiseEnLigne, ...(k.credit ? [k.credit] : []),
    ...(k.liste ? [k.liste.titre, ...lignesBlocs([{ tableau: k.liste.tableau }]), k.liste.total] : []),
    ...(k.annexe ? [k.annexe.titre, ...(image || !k.annexe.joint ? [] : [k.annexe.joint]), ...(k.annexe.schemas || []).map(x => x.titre), ...(k.annexe.images || []).map(x => x.titre), ...(k.annexe.legende ? [k.annexe.legende] : [])] : []),
    ...(k.annexe_schemas ? [k.annexe_schemas.titre, ...(schemas ? [] : [k.annexe_schemas.joint]), ...k.annexe_schemas.schemas.map(x => x.titre), k.annexe_schemas.legende] : []),
  ];
}

/**
 * Acte en HTML (aperçu et impression en PDF). options : { plan: chaîne SVG (déjà sûre), commune }
 */
// Image jointe : data URL PNG ou JPEG vérifiée (srcSur), jamais un autre contenu ; légende sous l'image.
const figureHTML = f => `<figure class="acte-figure">${srcSur(f.src) && /^data:image\/(png|jpeg);/.test(f.src) ? `<img src="${esc(f.src)}" alt="${esc(f.titre)}" width="${Number(f.largeur) || ''}" height="${Number(f.hauteur) || ''}">` : ''}<figcaption>${esc(f.titre)}</figcaption></figure>`;
const schemaHTML = x => `<figure class="acte-schema${x.pleine ? ' pleine' : ''}"><div class="acte-plan">${x.svg}</div><figcaption>${esc(x.titre)}</figcaption></figure>`;
export function rendreActe(a, { plan = '', commune = null, planEtat = '', planDeviation = '', logo = null } = {}) {
  if (!a) return '<p class="acte-vide">Choisissez un modèle pour voir l’acte.</p>';
  const k = contenuActe(a, { commune, planEtat, planDeviation, logo });
  const champ = (libelle, classe = '') => `<p class="acte-champ ${classe}"><span>${esc(libelle)} :</span><span class="pointilles" aria-hidden="true"></span></p>`;
  return `<article class="acte" lang="fr">
  <div class="acte-filigrane" aria-hidden="true">MAQUETTE — SANS VALEUR JURIDIQUE</div>
  <p class="acte-bandeau">${esc(k.avertissement)}</p>
  <header class="acte-entete">
    <div class="acte-emetteur">${k.logo ? `<img class="acte-logo${k.logo.etat ? ' acte-bloc-marque' : ''}" src="${esc(k.logo.src)}" alt="${esc(k.logo.alt)}" style="width:${k.logo.cm.largeur}cm;height:${k.logo.cm.hauteur}cm">` : ''}<div><strong>${esc(k.commune)}</strong>${k.departement ? `<br>${esc(k.departement)}` : ''}</div></div>
    <div class="acte-ref">${esc(k.reference)}</div>
  </header>
  <h1 class="acte-titre">${esc(k.titre)}</h1>
  <p class="acte-autorite">${esc(k.autorite)}</p>
  <div class="acte-visas">${k.visas.map(v => `<p>${para(v)}</p>`).join('')}</div>
  <div class="acte-considerants">${k.considerants.map(v => `<p>${para(v)}</p>`).join('')}</div>
  ${k.proposition ? `<p class="acte-proposition">${esc(k.proposition)}</p>` : ''}
  <p class="acte-arrete">${esc(k.arrete)}</p>
  ${k.articles.map(x => `<section class="acte-article"><h2>${esc(x.titre)}</h2>${(x.blocs || [{ texte: x.texte }]).map(b => (b.tableau ? tableauHTML(b.tableau) : `<p>${para(b.texte)}</p>`)).join('')}${(x.figures || []).map(figureHTML).join('')}</section>`).join('')}
  <div class="acte-signature">
    <p>${esc(k.faitA)}</p>
    ${k.formule ? `<p>${esc(k.formule)}</p>` : ''}
    <p><strong>${esc(k.fonction)}</strong></p>
    ${k.champs.map(c => champ(c)).join('')}
    <p class="acte-note">${esc(k.noteSignataire)}</p>
  </div>
  <div class="acte-mise-en-ligne">
    ${champ(k.miseEnLigne, 'large')}
    <p class="acte-note">${esc(k.noteMiseEnLigne)}</p>
  </div>
  ${k.credit ? `<p class="acte-note acte-credit">${esc(k.credit)}</p>` : ''}
  ${k.liste ? `<section class="acte-annexe acte-liste"><h2>${esc(k.liste.titre)}</h2>${tableauHTML(k.liste.tableau)}<p>${esc(k.liste.total)}</p></section>` : ''}${plan && k.annexe ? `<section class="acte-annexe"><h2>${esc(k.annexe.titre)}</h2><div class="acte-plan">${plan}</div>
    <p class="acte-note">${esc(k.annexe.legende)}</p></section>` : ''}${k.annexe_schemas ? `<section class="acte-annexe acte-schemas-commune"><h2>${esc(k.annexe_schemas.titre)}</h2>${k.annexe_schemas.schemas.map(schemaHTML).join('')}
    <p class="acte-note">${esc(k.annexe_schemas.legende)}</p></section>` : ''}
  ${!plan && k.annexe && a.autorite === 'etat' ? `<section class="acte-annexe"><h2>${esc(k.annexe.titre)}</h2>${k.annexe.schemas?.length
    ? k.annexe.schemas.map(schemaHTML).join('')
    : k.annexe.joint ? `<p>${esc(k.annexe.joint)}</p>` : ''}${(k.annexe.images || []).map(figureHTML).join('')}
    ${k.annexe.legende ? `<p class="acte-note">${esc(k.annexe.legende)}</p>` : ''}</section>` : ''}
</article>`;
}
