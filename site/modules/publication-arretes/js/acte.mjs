// Maquette « Rédiger et publier un arrêté de voirie » : mise en page de l'acte (HTML), imprimable en PDF par le navigateur.
// Pur : renvoie une chaîne ; toute valeur saisie passe par esc(). Le plan annexé (SVG) est fourni par l'appelant.
import { dateLongue } from './modeles.mjs';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const para = t => esc(t).replace(/\n/g, '<br>');

/**
 * a : arrêté construit (modeles.construireArrete) ; options : { plan: chaîne SVG (déjà sûre), misEnLigne: ISO, commune }
 */
export function rendreActe(a, { plan = '', misEnLigne = null, commune = null } = {}) {
  if (!a) return '<p class="acte-vide">Choisissez un modèle pour voir l’acte.</p>';
  const c = commune || a.commune || {};
  const numeroArticle = n => (n === 1 ? 'Article 1er' : `Article ${n}`);
  const enLigne = misEnLigne
    ? `Mis en ligne le ${esc(dateLongue(misEnLigne.slice(0, 10)))} à ${esc(misEnLigne.slice(11, 16).replace(':', ' h '))} (registre simulé de la maquette).`
    : 'Date de mise en ligne : portée sur l’acte lors de la publication.';
  return `<article class="acte" lang="fr">
  <div class="acte-filigrane" aria-hidden="true">MAQUETTE — SANS VALEUR JURIDIQUE</div>
  <p class="acte-bandeau">Maquette de démonstration InfraBox : projet d’acte sans valeur juridique, à faire relire par le service compétent.</p>
  <header class="acte-entete">
    <div><strong>Commune de ${esc(c.nom || '…')}</strong>${c.departement ? `<br>${esc(c.departement)}` : ''}</div>
    <div class="acte-ref">Arrêté n° ${esc(a.numero || '…')}</div>
  </header>
  <h1 class="acte-titre">${esc(a.intitule)}</h1>
  <p class="acte-autorite">${a.signataire.delegation ? 'Le Maire de la commune, et par délégation,' : `Le Maire de la commune de ${esc(c.nom || '…')},`}</p>
  <div class="acte-visas">${a.visas.map(v => `<p>${para(v)}</p>`).join('')}</div>
  <div class="acte-considerants">${a.considerants.map(v => `<p>${para(v)}</p>`).join('')}</div>
  <p class="acte-arrete">ARRÊTE</p>
  ${a.articles.map(x => `<section class="acte-article"><h2>${numeroArticle(x.numero)}</h2><p>${para(x.texte)}</p></section>`).join('')}
  <div class="acte-signature">
    <p>Fait à ${esc(c.nom || '…')}, le ${esc(a.date_signature ? dateLongue(a.date_signature) : '…')}</p>
    ${a.signataire.formule ? `<p>${esc(a.signataire.formule)}</p>` : ''}
    <p><strong>${esc(a.signataire.fonction)}</strong></p>
    <p class="acte-note">[Prénom, nom et qualité du signataire : ajoutés à la signature ; la maquette n’en saisit aucun.]</p>
  </div>
  <p class="acte-note">${enLigne}</p>
  ${plan ? `<section class="acte-annexe"><h2>Annexe : plan de situation</h2><div class="acte-plan">${plan}</div>
    <p class="acte-note">Tracé de l’arrêté en bleu${a.deviation?.length ? ', déviation en orange pointillé' : ''}${a.portee === 'emplacement' ? ', emplacement en rouge' : ''} ; voies voisines en gris. Fond : © IGN — BD TOPO, Licence Ouverte 2.0.</p></section>` : ''}
</article>`;
}
