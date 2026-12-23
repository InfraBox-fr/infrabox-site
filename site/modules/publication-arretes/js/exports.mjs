// Maquette « Rédiger et publier un arrêté de voirie » : l'acte projeté au format du relevé, et les noms de fichiers.
// Pur (aucun accès au DOM ni au réseau).
//
//  - versReleve : l'arrêté au format `infrabox-arretes/1` du module « Arrêtés de voirie », pour que les contrôles de
//    cohérence (js/regles.mjs) le comparent aux actes déjà publiés. Rien n'est envoyé ni téléchargé sous ce format.
//    C'est la seule projection au format des données publiées : n° de maison, bornes chiffrées et parcelles, permis dans
//    l'acte et dans le projet .json, en sont retirés (sansAdressePrecise, 23/12/2026).
//  - nomFichier : nom des fichiers produits (PDF par l'impression du navigateur, version modifiable .docx).
import { sansAdressePrecise } from './noms-acte.mjs';

const STRUCTURE = { niveau: 'donnée structurée' };
export function versReleve(a, { id = null, date_publication = null } = {}) {
  return {
    id: id || `maquette-${String(a.numero || 'projet').replace(/[^0-9A-Za-z.-]/g, '')}`,
    numero: a.numero || 'projet',
    date: a.date_signature || null,
    date_publication,
    type: a.type,
    mesures: [...a.mesures],
    valeurs: structuredClone(a.valeurs || {}),
    debut: a.debut || null,
    fin: a.fin || null,
    voies: a.voies.map(v => ({ cle: v.cle, fiabilite: 'donnée structurée' })),
    troncons: (a.troncons || []).map(sansAdressePrecise).filter(Boolean),
    portee: a.portee || 'voie',
    abroge: [...(a.abroge || [])],
    voirie: true,
    lien: null,
    source: 'maquette InfraCarto',
    lecture: 'donnée structurée',
    fiabilite: { numero: STRUCTURE, date: STRUCTURE, type: STRUCTURE, debut: STRUCTURE, fin: STRUCTURE, mesure: STRUCTURE, abroge: STRUCTURE },
  };
}

// Nom de fichier sans caractère risqué : « 26_DST_12-arrete.docx ».
export const nomFichier = (numero, suffixe, extension = 'docx') => `${String(numero || 'projet').replace(/[^0-9A-Za-z.-]+/g, '_')}-${suffixe}.${extension}`;
