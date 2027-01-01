// Confirmations de l'agent : gardées dans CE navigateur (localStorage), exportables en CSV. Rien n'est envoyé.
// Forme : { version: 1, communes: { insee: { idArrete: { champ: { statut: 'juste' | 'a_corriger', valeur, le } } } } }
import { contientPersonne } from './personnes.mjs';
import { numeroSeul } from './dialog.mjs';
import { lectureDite } from './affichage.mjs';

export const CLE = 'infrabox-arretes-confirmations-v1';
export const LIBELLES_CHAMPS = { numero: 'N°', date: "Date de l'acte", type: 'Type', debut: 'Début', fin: 'Fin', mesure: 'Mesure', voies: 'Voies', abroge: 'Arrêtés abrogés' };

export function charger(stockage) {
  try {
    const d = JSON.parse(stockage.getItem(CLE) || 'null');
    if (d && d.version === 1 && d.communes && typeof d.communes === 'object') return d;
  } catch { /* contenu illisible : on repart de zéro */ }
  return { version: 1, communes: {} };
}

export function enregistrer(stockage, insee, id, champ, statut, valeur = null, le = new Date().toISOString().slice(0, 10)) {
  if (!LIBELLES_CHAMPS[champ]) throw new Error(`champ inconnu : ${champ}`);
  if (!['juste', 'a_corriger', null].includes(statut)) throw new Error(`statut inconnu : ${statut}`);
  const d = charger(stockage);
  const c = (d.communes[insee] ||= {});
  const a = (c[id] ||= {});
  if (statut === null) delete a[champ];
  else a[champ] = { statut, valeur: valeur == null ? null : String(valeur).slice(0, 200), le };
  if (!Object.keys(a).length) delete c[id];
  stockage.setItem(CLE, JSON.stringify(d));
  return d;
}

export const pourCommune = (d, insee) => d.communes?.[insee] || {};

// Une cellule qui commence par =, +, -, @ serait une formule dans Excel : neutralisée (comme le module débroussaillement).
export const cellule = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([,.]\d+)?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const valeurChamp = (a, champ, voies) => {
  if (!a) return '';
  if (champ === 'mesure') return (a.mesures || []).join(', ');
  if (champ === 'voies') return (a.voies || []).map(v => voies?.[v.cle]?.nom || v.cle).join(', ');
  if (champ === 'abroge') return (a.abroge || []).join(', ');
  return (champ === 'numero' ? numeroSeul(a) : a[champ]) ?? '';
};

// CSV « ; » UTF-8 avec BOM, une ligne par champ confirmé ou à corriger.
export function versCsv(d, doc) {
  const insee = doc.commune.insee;
  const parId = new Map((doc.arretes || []).map(a => [a.id, a]));
  const lignes = [['Commune', 'Code INSEE', 'Identifiant', 'N°', 'Champ', 'Valeur relevée', 'Fiabilité du relevé', 'Avis de l\'agent',
    'Valeur corrigée', 'Date de l\'avis', 'Lien vers l\'acte'].map(cellule).join(';')];
  for (const [id, champs] of Object.entries(pourCommune(d, insee))) {
    const a = parId.get(id);
    for (const [champ, c] of Object.entries(champs)) {
      const corr = c.valeur && contientPersonne(c.valeur) ? '(retiré : nom de personne possible)' : (c.valeur ?? '');
      lignes.push([doc.commune.nom, insee, id, a ? numeroSeul(a) : '', LIBELLES_CHAMPS[champ] || champ, valeurChamp(a, champ, doc.voies),
        a?.fiabilite?.[champ]?.niveau ? lectureDite(a.fiabilite[champ].niveau) : (champ === 'voies' ? 'par voie' : ''), c.statut === 'juste' ? 'valeur juste' : 'à corriger',
        corr, c.le, a?.lien ?? ''].map(cellule).join(';'));
    }
  }
  return '﻿' + lignes.join('\r\n') + '\r\n';
}
