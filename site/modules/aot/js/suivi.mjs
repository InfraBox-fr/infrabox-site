// Maquette « Occupation du domaine public » (AOT) : import et export du registre au format du tableau de suivi d'un
// service de l'État (onglets « AOT en cours de validité » et suivi d'un agent : n° d'ordre, axe, n° AOT, objet, commune,
// pétitionnaire, début, expiration, date de signature et nouvelle AOT, ancienne AOT, publication au RAA, contact, envoi et
// retour DGFiP, envoi pour signature, observations). Fichier CSV (« ; », UTF-8 avec BOM), lu et écrit par un tableur.
// Pur : aucune lecture du DOM, du réseau ni du stockage. Les données importées restent dans le navigateur.
import { dateValide } from './modeles.mjs';
import { echeances, REGLAGES_DEFAUT } from './registre.mjs';

// [champ, intitulé exporté, intitulés reconnus à l'import (sans accents ni ponctuation)]
export const COLONNES = [
  ['numeroOrdre', 'N° d’ordre', ['n d ordre', 'no d ordre', 'numero d ordre', 'ordre']],
  ['axe', 'Axe', ['axe', 'route', 'axe routier']],
  ['numero', 'N° AOT', ['n aot', 'n aot complet', 'no aot', 'numero aot', 'numero de l aot', 'n de l aot', 'numero', 'n', 'aot', 'reference', 'n de l acte']],
  ['objet', 'Objet', ['objet', 'objet de l aot']],
  ['commune', 'Commune', ['commune', 'ville']],
  ['petitionnaire', 'Pétitionnaire', ['petitionnaire', 'beneficiaire', 'titulaire']],
  ['debut', 'Début', ['debut', 'date de debut', 'date d effet', 'debut de validite']],
  ['fin', 'Expiration', ['expiration', 'fin', 'date de fin', 'date d expiration', 'echeance', 'fin de validite']],
  ['signatureEtNouvelle', 'Date de signature et nouvelle AOT', ['date de signature et nouvelle aot', 'date de signature', 'signature', 'nouvelle aot', 'date de signature nouvelle aot']],
  ['actePrecedent', 'Ancienne AOT', ['ancienne aot', 'aot precedente', 'acte precedent', 'ancienne']],
  ['raa', 'Publication au RAA', ['publication au raa', 'raa', 'publication raa', 'publication']],
  ['contact', 'Contact', ['contact', 'contacts']],
  ['envoiDrfip', 'Envoi DGFiP', ['envoi dgfip', 'envoi drfip', 'envoi a la dgfip', 'envoi a la drfip', 'envoi france domaine', 'envoi domaine']],
  ['retourDrfip', 'Retour DGFiP', ['retour dgfip', 'retour drfip', 'retour de la dgfip', 'retour de la drfip', 'retour france domaine', 'retour domaine']],
  ['envoiSignature', 'Envoi pour signature', ['envoi pour signature', 'envoi signature']],
  ['relances', 'Observations et relances', ['observations et relances', 'observations', 'observation', 'relances', 'remarques']],
  ['statut', 'Statut', ['statut', 'etat du dossier']],
  ['lieu', 'Emplacement', ['emplacement', 'lieu', 'localisation', 'pr']],
  ['etat', 'Échéance', ['echeance calculee', 'etat de l echeance']],
];

export const sansAccents = x => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[°º]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Dates : « 31/12/2030 », « 31.12.30 », « 2030-12-31 » → ISO ; sinon ''.
export function lireDate(x) {
  const v = String(x ?? '').trim();
  if (dateValide(v)) return v;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(v);
  if (!m) return '';
  const an = m[3].length === 2 ? (Number(m[3]) < 70 ? `20${m[3]}` : `19${m[3]}`) : m[3];
  const iso = `${an}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return dateValide(iso) ? iso : '';
}
export const dateFr = iso => (dateValide(iso) ? iso.split('-').reverse().join('/') : String(iso ?? ''));

// Lecture CSV : séparateur deviné sur la ligne d'en-tête (« ; », tabulation ou « , »), guillemets doublés, retours à la
// ligne dans les guillemets, BOM.
export function lireCSV(texte) {
  const t = String(texte ?? '').replace(/^﻿/, '');
  const tete = t.slice(0, t.search(/\r?\n|$/));
  const sep = [';', '\t', ','].map(c => [c, tete.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = []; let ligne = [], champ = '', guil = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (guil) {
      if (c === '"') { if (t[i + 1] === '"') { champ += '"'; i++; } else guil = false; } else champ += c;
    } else if (c === '"' && champ === '') guil = true;
    else if (c === sep) { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; }
    else champ += c;
  }
  if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes.filter(l => l.some(x => String(x).trim() !== ''));
}

/**
 * Tableau de suivi (texte CSV) → { entrees, ignorees: [{ ligne, raison }], colonnes: [champ], inconnues: [intitulé] }.
 * Une ligne sans n° d'AOT est ignorée et nommée. Rien n'est écrit : l'appelant fusionne avec le registre.
 */
export function importerSuivi(texte) {
  const l = lireCSV(texte);
  if (!l.length) return { entrees: [], ignorees: [], colonnes: [], inconnues: [], erreur: 'Fichier vide.' };
  const entete = l[0].map(sansAccents);
  const champs = entete.map(h => COLONNES.find(([, , syn]) => syn.includes(h))?.[0] || '');
  const inconnues = l[0].filter((h, i) => !champs[i] && String(h).trim());
  if (!champs.includes('numero')) return { entrees: [], ignorees: [], colonnes: champs.filter(Boolean), inconnues, erreur: 'Colonne du n° d’AOT introuvable (« N° AOT », « N° AOT complet » ou « Numéro »).' };
  const entrees = [], ignorees = [];
  l.slice(1).forEach((cellules, i) => {
    const o = {};
    champs.forEach((k, j) => { if (k && k !== 'etat' && !(k in o && o[k])) o[k] = String(cellules[j] ?? '').trim(); });
    if (!o.numero) { ignorees.push({ ligne: i + 2, raison: 'sans n° d’AOT' }); return; }
    const debut = lireDate(o.debut), fin = lireDate(o.fin);
    if (o.debut && !debut) ignorees.push({ ligne: i + 2, raison: `début illisible (« ${o.debut} ») : laissé vide` });
    if (o.fin && !fin) ignorees.push({ ligne: i + 2, raison: `expiration illisible (« ${o.fin} ») : laissée vide` });
    o.debut = debut; o.fin = fin;
    // « Date de signature et nouvelle AOT » : une date, puis éventuellement le n° de l'acte qui renouvelle celui-ci.
    if (o.signatureEtNouvelle) {
      const v = o.signatureEtNouvelle;
      const d = lireDate(v.split(/\s+/)[0]);
      o.dateSignature = d;
      const reste = (d ? v.slice(v.split(/\s+/)[0].length) : v).replace(/^[\s–—,;:-]+/, '').replace(/^(nouvelle\s+aot|n°|no)\s*:?\s*/i, '').trim();
      if (reste) o.nouvelleAOT = reste;
    }
    delete o.signatureEtNouvelle;
    o.autorite = 'etat';
    o.domanialite = 'public';
    entrees.push(o);
  });
  return { entrees, ignorees, colonnes: [...new Set(champs.filter(Boolean))], inconnues };
}

// Export au même format (« ; », guillemets doublés, BOM, dates jj/mm/aaaa). « actes » : actes complets du navigateur,
// pour remplir le pétitionnaire et le contact des actes rédigés ici (la ligne du registre ne les copie pas).
export function registreCSV(registre, aujourdhui, { reglages = REGLAGES_DEFAUT, actes = {} } = {}) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lignes = [COLONNES.map(c => q(c[1])).join(';')];
  for (const e of echeances(registre, aujourdhui, reglages)) {
    const a = actes[e.numero];
    const v = {
      ...e,
      petitionnaire: e.petitionnaire || a?.beneficiaire?.denomination || '',
      contact: e.contact || [a?.responsable?.nom, a?.responsable?.tel].filter(Boolean).join(', '),
      debut: dateFr(e.debut), fin: dateFr(e.fin), envoiDrfip: dateFr(e.envoiDrfip), retourDrfip: dateFr(e.retourDrfip), envoiSignature: dateFr(e.envoiSignature),
      signatureEtNouvelle: [dateFr(e.dateSignature), e.nouvelleAOT ? `nouvelle AOT ${e.nouvelleAOT}` : ''].filter(Boolean).join(' – '),
      etat: e.libelle,
    };
    lignes.push(COLONNES.map(([k]) => q(v[k])).join(';'));
  }
  return '﻿' + lignes.join('\r\n') + '\r\n';
}
