// Maquette « Occupation du domaine public » (AOT) : points d'entrée pour un préremplissage venu d'ailleurs.
// Prévu pour le lot 2 (carte « Je valorise mon domaine public ») : un clic sur une parcelle ou une surface ouvre
// l'assistant prérempli, soit par l'adresse (paramètres d'URL, après « ? » ou « # »), soit par la fonction
// initialiser() exportée par js/app.mjs, qui accepte le même objet.
//
//   modules/aot/?insee=84089&section=AB&numero=0100&domanialite=prive&gestionnaire=commune
//   modules/aot/#cadastre=non&lat=43.6945&lon=5.5017&lieu=place%20de%20la%20Mairie&domanialite=public&gestionnaire=commune
//
// Paramètres reconnus (tout autre est ignoré ; une valeur invalide est ignorée et signalée) :
//   insee, section, numero  référence cadastrale (→ « cadastré : oui », lecture de la parcelle par API Carto) ;
//   cadastre                « oui » | « non » (sinon déduit : référence → oui) ;
//   lat, lon, lieu          point et libellé d'un emplacement non cadastré ;
//   domanialite             « public » | « prive » (couche précalculée) ; si elle diffère de la présomption du cadastre,
//                           l'assistant la retient et affiche l'alerte de correction ;
//   gestionnaire            « commune » | « epci » | « departement » | « etat » ;
//   commune, insee_lieu     commune d'un emplacement non cadastré (tribunal, département et nom de l'autorité en viennent) ;
//   categorie, objet        catégorie de l'occupation (clé de CATEGORIES, ouverte à cette autorité) et objet ;
//   debut, fin              dates de l'occupation (AAAA-MM-JJ, dans l'ordre) ;
//   origine                 « arrete » : lien de « Rédiger un arrêté de voirie » (../publication-arretes/js/occupation.mjs).
// Pur : aucune lecture du DOM ni du réseau.
import { normaliserReference, coordonneesValides } from './cadastre.mjs';
import { AUTORITES, CATEGORIES, nouvelleSaisie, appliquerAutorite, appliquerCategorie, dateValide, domanialiteSupposee } from './modeles.mjs';

export const PARAMETRES = ['insee', 'section', 'numero', 'cadastre', 'lat', 'lon', 'lieu', 'domanialite', 'gestionnaire',
  'commune', 'insee_lieu', 'categorie', 'objet', 'debut', 'fin', 'origine'];
const propre = (v, n) => String(v).replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, n);

// Un acte est-il déjà commencé dans ce navigateur ? (un emplacement seul ne compte pas : rien n'a été écrit)
export const acteCommence = s => [s.categorie, s.objet, s.beneficiaire?.denomination, s.debut, s.fin].some(v => String(v || '').trim() !== '');
// Reste-t-il quelque chose, même un emplacement ou un nom de commune ? Tout ce qui diffère d'une saisie neuve, sauf le n° proposé.
const sansNumero = s => JSON.stringify({ ...s, numero: /^AOT-\d{4}-\d+$/.test(s.numero || '') ? '' : s.numero });
export const acteEntame = s => sansNumero(s) !== sansNumero(nouvelleSaisie());
// Ce que contient l'acte gardé, en une ligne : objet ou catégorie, lieu, dates.
export function resumeActe(s) {
  const d = v => v.split('-').reverse().join('/'), p = s.parcelle || {};
  return [s.objet || CATEGORIES[s.categorie]?.libelle || 'objet à compléter',
    s.lieu?.libelle || (p.numero ? `parcelle ${p.section} ${p.numero}` : ''), p.commune || s.lieu?.commune || s.nomAutorite,
    dateValide(s.debut) ? `du ${d(s.debut)}${dateValide(s.fin) ? ` au ${d(s.fin)}` : ''}` : ''].filter(Boolean).join(' ; ');
}

// Paramètres d'une adresse (recherche puis fragment ; le fragment l'emporte) → objet simple.
export function parametresDeLAdresse(recherche = '', fragment = '') {
  const o = {};
  for (const src of [recherche, fragment]) {
    const p = new URLSearchParams(String(src).replace(/^[?#]/, ''));
    for (const k of PARAMETRES) if (p.has(k)) o[k] = p.get(k);
  }
  return o;
}

/**
 * Applique { insee, section, numero, cadastre, lat, lon, lieu, domanialite, gestionnaire } à une saisie (modifiée et
 * rendue). Renvoie { saisie, ignores: [noms de paramètres invalides], lireParcelle: bool (la page lit API Carto) }.
 */
export function preremplir(s, params = {}) {
  const ignores = [];
  let lireParcelle = false;
  const a = params || {};
  if (a.gestionnaire !== undefined) {
    if (AUTORITES[a.gestionnaire]) appliquerAutorite(s, a.gestionnaire); else ignores.push('gestionnaire');
  }
  const avecRef = a.insee !== undefined || a.section !== undefined || a.numero !== undefined;
  if (avecRef) {
    const ref = normaliserReference(a);
    if (ref.erreurs.length) ignores.push('insee/section/numero');
    else {
      s.cadastre = 'oui';
      s.parcelle = { ...s.parcelle, insee: ref.insee, section: ref.section, numero: ref.numero, idu: '', commune: '', surface_m2: null, lue: false };
      lireParcelle = true;
    }
  }
  if (a.cadastre !== undefined) {
    if (a.cadastre === 'oui' || a.cadastre === 'non') { if (!(a.cadastre === 'non' && lireParcelle)) s.cadastre = a.cadastre; } else ignores.push('cadastre');
  }
  if (a.lat !== undefined || a.lon !== undefined) {
    if (coordonneesValides(a.lon, a.lat)) { s.lieu.lat = Number(a.lat); s.lieu.lon = Number(a.lon); if (!s.cadastre && !lireParcelle) s.cadastre = 'non'; }
    else ignores.push('lat/lon');
  }
  if (a.lieu !== undefined) {
    const l = propre(a.lieu, 500);  // la longueur du champ de la page
    if (l) s.lieu.libelle = l; else ignores.push('lieu');
  }
  if (a.commune !== undefined) { const c = propre(a.commune, 80); if (c) s.lieu.commune = c; else ignores.push('commune'); }
  if (a.insee_lieu !== undefined) { if (/^\d[\dAB]\d{3}$/.test(a.insee_lieu)) s.lieu.insee = a.insee_lieu; else ignores.push('insee_lieu'); }
  s.domanialite = domanialiteSupposee(s.cadastre);
  if (a.domanialite !== undefined) {
    if (a.domanialite === 'public' || a.domanialite === 'prive') {
      s.domanialiteCorrigee = !!s.domanialite && s.domanialite !== a.domanialite;
      s.domanialite = a.domanialite;
    } else ignores.push('domanialite');
  }
  if (s.domanialite === 'prive') s.forme = 'convention';
  if (a.categorie !== undefined) {
    if (Object.hasOwn(CATEGORIES, a.categorie) && CATEGORIES[a.categorie].autorites.includes(s.autorite)) appliquerCategorie(s, a.categorie); else ignores.push('categorie');
  }
  if (a.objet !== undefined) { const o = propre(a.objet, 600); if (o) s.objet = o; else ignores.push('objet'); }
  if (a.debut !== undefined) { if (dateValide(a.debut)) s.debut = a.debut; else ignores.push('debut'); }
  if (a.fin !== undefined) { if (dateValide(a.fin) && !(s.debut && a.fin < s.debut)) s.fin = a.fin; else ignores.push('fin'); }
  return { saisie: s, ignores, lireParcelle };
}
