// La commune dont on rédige l'arrêté (23/12/2026) : n'importe quelle commune, Pertuis par défaut. Pur, sans réseau ni DOM :
// la page (js/app.mjs) interroge geo.api.gouv.fr avec les adresses faites ici et lui rend la réponse à lire.
// N'y partent que le nom cherché ou le code INSEE de la commune ; rien de l'arrêté.
import { DEPARTEMENTS } from './departements.mjs';
import { tribunalDuDepartement } from './tribunaux.mjs';
import { departementDeLInsee } from './logos.mjs';

export const API_GEO = 'https://geo.api.gouv.fr/communes';
export const CLE_COMMUNE = 'infrabox-publication-arretes-commune-v1';

// Collectivités d'outre-mer absentes de la liste des départements (js/departements.mjs sert aux routes de l'État).
const COLLECTIVITES = { 975: 'Saint-Pierre-et-Miquelon', 977: 'Saint-Barthélemy', 978: 'Saint-Martin', 986: 'Wallis-et-Futuna', 987: 'Polynésie française', 988: 'Nouvelle-Calédonie' };

// Code INSEE d'une commune, strictement : cinq caractères, préfixe de département existant (ni « 20 », ni « 96 »).
export const estCodeCommune = c => typeof c === 'string' && /^(?:(?:0[1-9]|1\d|2[1-9AB]|[3-8]\d|9[0-5])\d{3}|97[1-8]\d{2}|98[678]\d{2})$/.test(c);

export function ficheCommune(insee, nom) {
  if (!estCodeCommune(insee) || typeof nom !== 'string' || !/^[\p{L}][\p{L}\s'’().,/-]{0,79}$/u.test(nom.trim())) return null;
  const dep = /^98/.test(insee) ? insee.slice(0, 3) : departementDeLInsee(insee);
  return Object.freeze({ insee, nom: nom.trim().replace(/’/g, "'"), code_departement: dep, departement: (DEPARTEMENTS[dep] || COLLECTIVITES[dep] || '').replace(/’/g, "'"), tribunal: tribunalDuDepartement(dep) });
}
export const PERTUIS = ficheCommune('84089', 'Pertuis');

// ?commune=<insee> : { code } s'il est valide, { refus } s'il ne l'est pas, {} s'il est absent.
export function communeDeLAdresse(recherche) {
  const v = new URLSearchParams(String(recherche || '')).get('commune');
  if (v === null) return {};
  return estCodeCommune(v) ? { code: v } : { refus: v.slice(0, 20) };
}
export function lireCommuneChoisie(stock) {
  try { const d = JSON.parse(stock.getItem(CLE_COMMUNE) || 'null'); return d ? ficheCommune(d.insee, d.nom) : null; } catch { return null; }
}
export function garderCommune(stock, c) {
  try { if (c.insee === PERTUIS.insee) stock.removeItem(CLE_COMMUNE); else stock.setItem(CLE_COMMUNE, JSON.stringify({ insee: c.insee, nom: c.nom })); return true; } catch { return false; }
}

// geo.api.gouv.fr --------------------------------------------------------------------------------------------------
export function adresseRecherche(q) {
  const t = String(q || '').trim().slice(0, 60);
  if (t.length < 2) return '';
  return `${API_GEO}?${/^\d{5}$/.test(t) ? 'codePostal' : 'nom'}=${encodeURIComponent(t)}&fields=nom,code,codeDepartement,codesPostaux,population&boost=population&limit=7`;
}
export const adresseCommune = (insee, contour = false) => (estCodeCommune(insee) ? `${API_GEO}/${insee}?fields=nom,code,population${contour ? ',contour' : ''}` : '');
export const lireSuggestions = j => (Array.isArray(j) ? j : []).map(c => {
  const f = ficheCommune(String(c?.code || ''), String(c?.nom || ''));
  return f ? { fiche: f, cp: String((c.codesPostaux || [])[0] || '').slice(0, 5) } : null;
}).filter(Boolean).slice(0, 7);

// Le nom dans une phrase -------------------------------------------------------------------------------------------
// « d'Arles », « du Thor », « des Mées », « de La Ciotat », « de L'Isle-d'Espagnac », « d'Hyères », « de Honfleur ».
// H : l'usage ne se lit pas dans l'orthographe ; devant é, e, i, y le h est muet le plus souvent (d'Hyères,
// d'Hénin-Beaumont), devant a, o, u l'usage garde « de » (de Haguenau, de Houilles) ; exceptions connues à part.
const H_ASPIRE = /^(?:Hem|Herm|Héming)(?:$|[\s-])/;
const elision = n => /^[AEIOUÀÂÄÉÈÊËÎÏÔÖÙÛÜŒÆ]/.test(n) || /^H[eéèêiîyœ]/.test(n) && !H_ASPIRE.test(n) || /^Y(?:[^aeiouéèêëîïôöùûü\s]|[eèé][vr])/.test(n);
export function deCommune(nom) {
  const n = String(nom || '').trim();
  if (!n) return 'de …';
  if (/^Les\s/.test(n)) return `des ${n.slice(4)}`;
  if (/^Le\s/.test(n)) return `du ${n.slice(3)}`;
  return elision(n) ? `d'${n}` : `de ${n}`;
}
export function aCommune(nom) {
  const n = String(nom || '').trim();
  if (/^Les\s/.test(n)) return `aux ${n.slice(4)}`;
  if (/^Le\s/.test(n)) return `au ${n.slice(3)}`;
  return `à ${n || '…'}`;
}

// Gestionnaire des routes départementales, pour le visa de l'avis : « du président du conseil départemental de Vaucluse ».
const DU = '14 15 18 25 29 30 32 39 45 46 56 59 62 63 67 68 69 81 83 90 94 95', DE_L = '01 02 03 07 09 10 11 12 27 34 36 38 60 61 89 91',
  DES = '04 05 06 08 13 22 40 64 65 66 78 79 88 92', D = '28 35 37', DE = '41 47 49 54 71 75 77 82 84 976';
const dans = (l, d) => l.split(' ').includes(d);
export function deDepartement(code, nom) {
  if (!nom) return '';
  return dans(DU, code) ? `du ${nom}` : dans(DE_L, code) ? `de l'${nom}` : dans(DES, code) ? `des ${nom}` : dans(D, code) ? `d'${nom}` : dans(DE, code) || /^La /.test(nom) ? `de ${nom}` : `de la ${nom}`;
}
export function gestionnaireRD(c) {
  const d = c?.code_departement || (c?.insee ? departementDeLInsee(c.insee) : '');
  if (d === '67' || d === '68') return "du président de la Collectivité européenne d'Alsace";
  if (d === '2A' || d === '2B') return 'du président du conseil exécutif de Corse';
  if (d === '972') return 'du président du conseil exécutif de Martinique';
  if (d === '973') return "du président de l'assemblée de Guyane";
  if (d === '69') return 'du président du conseil départemental du Rhône ou de la métropole de Lyon [à choisir]';
  if (d === '75' || ['975', '977', '978', '986', '987', '988'].includes(d)) return "de l'autorité gestionnaire";
  return `du président du conseil départemental${c?.departement ? ` ${deDepartement(d, c.departement)}` : ''}`;
}
