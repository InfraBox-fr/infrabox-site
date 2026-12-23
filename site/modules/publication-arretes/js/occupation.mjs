// Maquette « Rédiger et publier un arrêté de voirie » : passage à l'outil « Occupation du domaine public » (AOT),
// 23/12/2026. Un chantier qui pose une benne ou ouvre une tranchée demande deux actes : l'arrêté de circulation, rédigé
// ici, et l'autorisation d'occupation. Le lien ouvre l'autre outil prérempli avec la commune, le lieu et les dates
// (paramètres après « # » : ils restent dans le navigateur ; lus par ../aot/js/entree.mjs). Pur.
import { modele, estEtat, bornes, dateValide, avecArticle, enumerer, portionTexte, deTravaux } from './modeles.mjs';

// Les deux catégories de l'autre outil : sans emprise au sol (permis de stationnement) ou avec (permission de voirie).
export const OCCUPATIONS = {
  chantier_stationnement: 'Benne, échafaudage, dépôt',
  chantier_emprise: 'Tranchée, réseau, ouvrage ancré',
};

// Un chantier sur une voie de la commune, voie choisie : l'autre acte a de quoi être prérempli.
export const occupationPossible = s => !estEtat(s) && !!modele(s.modele)?.chantier && (s.voies || []).length > 0;

// « rue Colbert et cours de la République, entre la rue Haute et la rue Basse » : le lieu, sans « sur la ».
export function lieuOccupe(s) {
  const noms = (s.voies || []).map(v => avecArticle(v.nom).replace(/^(?:la |le |les |l['’])/, ''));
  const de = String(s.portion?.de || '').trim(), a = String(s.portion?.a || '').trim(), repere = String(s.emplacement?.repere || '').trim();
  const precision = s.portee === 'portion' && de && a ? portionTexte(de, a) : s.portee === 'emplacement' ? repere : '';
  return [enumerer(noms), precision].filter(Boolean).join(', ');
}

const departementales = s => (s.voies || []).length > 0 && s.voies.every(v => v.classement === 'Départementale');

export function parametresOccupation(s, commune, categorie) {
  const b = bornes(s), q = { origine: 'arrete', cadastre: 'non', domanialite: 'public',
    // la permission de voirie relève du gestionnaire de la voie
    gestionnaire: categorie === 'chantier_emprise' && departementales(s) ? 'departement' : 'commune',
    insee_lieu: commune?.insee || '', commune: commune?.nom || '', categorie, lieu: lieuOccupe(s) };
  const p = s.portee === 'emplacement' ? s.emplacement?.point : null;
  if (p) { q.lon = p[0]; q.lat = p[1]; }
  if (dateValide(b.debut)) q.debut = b.debut;
  if (dateValide(b.fin)) q.fin = b.fin;
  if (categorie === 'chantier_emprise') q.objet = `des travaux ${deTravaux(s.parametres || {})}`;
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== ''));
}
export const lienOccupation = (s, commune, categorie) => `../aot/#${new URLSearchParams(parametresOccupation(s, commune, categorie))}`;
