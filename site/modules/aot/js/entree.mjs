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
//   gestionnaire            « commune » | « epci » | « departement » | « etat ».
// Pur : aucune lecture du DOM ni du réseau.
import { normaliserReference, coordonneesValides } from './cadastre.mjs';
import { AUTORITES, appliquerAutorite, domanialiteSupposee } from './modeles.mjs';

export const PARAMETRES = ['insee', 'section', 'numero', 'cadastre', 'lat', 'lon', 'lieu', 'domanialite', 'gestionnaire'];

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
    const l = String(a.lieu).replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, 200);
    if (l) s.lieu.libelle = l; else ignores.push('lieu');
  }
  s.domanialite = domanialiteSupposee(s.cadastre);
  if (a.domanialite !== undefined) {
    if (a.domanialite === 'public' || a.domanialite === 'prive') {
      s.domanialiteCorrigee = !!s.domanialite && s.domanialite !== a.domanialite;
      s.domanialite = a.domanialite;
    } else ignores.push('domanialite');
  }
  if (s.domanialite === 'prive') s.forme = 'convention';
  return { saisie: s, ignores, lireParcelle };
}
