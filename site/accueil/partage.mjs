// InfraCarto — « Envoyer à un collègue » : l'adresse à partager, son texte, et le bouton du bandeau de la collectivité.
// Une commune a son adresse à elle, /commune/84089-pertuis : la partie après # n'arrive jamais au serveur, les messageries ne
// pourraient pas montrer un aperçu de la commune. netlify/functions/partage-page.mts y répond, puis mène à /#commune=84089.
// Rien n'est envoyé par InfraCarto, et l'adresse ne dit pas qui l'a partagée. Les fonctions pures servent aussi au serveur
// (netlify/lib/partage.mts) : rien ici ne touche à la page avant partager(). Essais : outils/essais-partage.mjs.
import { adresseDe, plier } from './accueil-calcul.mjs';

/** « L'Haÿ-les-Roses » → « l-hay-les-roses ». */
export const nomDAdresse = (nom) => plier(nom).replace(/ /g, '-');
export const cheminCommune = (code, nom) => `/commune/${code}-${nomDAdresse(nom)}`;
/** L'adresse à envoyer, ou null s'il n'y a rien à partager (toute la France, commune sans code). */
export function adressePartage(c, origine) {
  const ancre = c && c.type !== 'tout' && c.code ? adresseDe(c) : '';
  return !ancre ? null : origine + (c.type === 'commune' ? cheminCommune(c.code, c.nom) : `/${ancre}`);
}
export const CE_QU_IL_Y_A = 'cartes, documents et outils pour les services techniques';
/** Le partage du téléphone ajoute l'adresse au texte. */
export const messagePartage = (c, url) => ({ title: `${c.nom} sur InfraCarto`, text: `${c.nom} sur InfraCarto\u00a0: ${CE_QU_IL_Y_A}. Gratuit.`, url });
/** L'adresse « mailto: » : un courriel prérempli, sans destinataire, dans la messagerie de l'agent. */
export const courriel = (c, url) => `mailto:?subject=${encodeURIComponent(`${c.nom} sur InfraCarto`)}&body=${encodeURIComponent(`Bonjour,\r\n\r\nVoici la page «\u00a0${c.nom}\u00a0» du site InfraCarto\u00a0: ${CE_QU_IL_Y_A}. C’est gratuit.\r\n\r\n${url}\r\n`)}`;

// ═════════ Le bouton ═════════
let ICI = null, URL_ICI = null, CHOIX = null;               // la collectivité affichée, son adresse, le petit choix de l'ordinateur
const $ = (id) => document.getElementById(id);
/** « Envoyer à un collègue » s'il tient à côté de « Changer », « Envoyer » sinon ; en entier aussi quand il lui faut de toute façon sa ligne. */
function ajuster() {
  const b = $('acc-envoyer'), ligne = b.parentElement;
  b.classList.add('acc-court'); const h = ligne.offsetHeight;
  b.classList.remove('acc-court'); b.classList.toggle('acc-court', ligne.offsetHeight > h);
}
/** Appelé à chaque collectivité affichée (accueil.mjs). */
export function partager(c) {
  const b = $('acc-envoyer');
  ICI = c; URL_ICI = adressePartage(c, location.origin); b.hidden = !URL_ICI; fermer(); ajuster();
  if (b.dataset.pret) return;
  b.dataset.pret = '1'; b.addEventListener('click', envoyer); addEventListener('resize', () => { fermer(); ajuster(); });
}
/** Téléphone : le partage du téléphone. Ordinateur, ou téléphone qui ne l'a pas : le petit choix. */
async function envoyer() {
  if (CHOIX) { fermer(); return; }
  if (!navigator.share || !matchMedia('(pointer: coarse)').matches) { ouvrir(); return; }
  try { await navigator.share(messagePartage(ICI, URL_ICI)); } catch (e) { if (e?.name !== 'AbortError') ouvrir(); }     // AbortError : l'agent a renoncé
}
function ouvrir() {
  const b = $('acc-envoyer'), boite = document.createElement('div'), copier = document.createElement('button'), lien = document.createElement('a'), etat = document.createElement('p');
  boite.id = 'acc-envoi'; boite.className = 'acc-envoi'; copier.type = 'button'; copier.textContent = 'Copier le lien'; lien.href = courriel(ICI, URL_ICI); lien.textContent = 'Ouvrir un courriel'; etat.setAttribute('role', 'status');
  copier.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(URL_ICI); etat.textContent = 'Lien copié\u00a0: collez-le dans votre message.'; }
    catch { const champ = document.createElement('input'); champ.readOnly = true; champ.value = URL_ICI; champ.setAttribute('aria-label', 'Lien à copier'); etat.replaceChildren('Copiez ce lien\u00a0:', champ); champ.select(); }     // presse-papiers refusé
  });
  boite.append(copier, lien, etat); b.parentElement.after(boite); CHOIX = boite;
  const place = document.documentElement.clientWidth - 16 - boite.offsetWidth - b.offsetParent.getBoundingClientRect().left;      // jamais hors de l'écran
  boite.style.left = `${Math.max(0, Math.min(b.offsetLeft, place))}px`; boite.style.top = `${b.offsetTop + b.offsetHeight}px`;
  b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', boite.id); copier.focus();
  document.addEventListener('pointerdown', dehors); document.addEventListener('keydown', echap);
}
const dehors = (e) => { if (!CHOIX?.contains(e.target) && !$('acc-envoyer').contains(e.target)) fermer(); };
const echap = (e) => { if (e.key === 'Escape') { fermer(); $('acc-envoyer').focus(); } };
function fermer() {
  if (!CHOIX) return;
  CHOIX.remove(); CHOIX = null; $('acc-envoyer').setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', dehors); document.removeEventListener('keydown', echap);
}
