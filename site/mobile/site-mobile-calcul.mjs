// InfraCarto — calculs de la commune retenue (accueil/accueil.mjs), de la documentation et des mentions au téléphone
// (passe mobile, lot 3, 16/12/2026). Fonctions pures, sans DOM ni réseau : essayées par outils/essais-site-mobile.mjs.

export const SEUIL_TELEPHONE = 640;      // < 640 px : téléphone (rubriques en liste, formulaire plein écran)
export const SEUIL_BUREAU = 1024;        // < 1 024 px : barre d'onglets, aperçu plein écran

export function normaliser(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

// ── Position → commune ──
// La position n'est ni gardée ni envoyée à InfraCarto. Pour trouver le nom de la commune, elle est arrondie (3 décimales,
// environ 100 m) puis envoyée une seule fois au service public geo.api.gouv.fr, que la page emploie déjà pour les communes.
export const DECIMALES_POSITION = 3;
export function arrondirPosition(lat, lon, decimales = DECIMALES_POSITION) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const k = 10 ** decimales;
  return { lat: Math.round(lat * k) / k, lon: Math.round(lon * k) / k };
}
export function urlCommuneDepuisPosition(lat, lon) {
  const p = arrondirPosition(lat, lon);
  if (!p) return null;
  return `https://geo.api.gouv.fr/communes?lat=${p.lat.toFixed(DECIMALES_POSITION)}&lon=${p.lon.toFixed(DECIMALES_POSITION)}&fields=nom,code,codeDepartement&format=json`;
}

// ── Commune retenue sur l'appareil ──
// Le site garde le nom seul (clé « infrabox_commune ») ; le lot 3 garde à côté le code INSEE et le département quand la
// commune a été choisie dans la liste ou trouvée par la position. Le détail ne vaut que s'il porte le même nom.
export const CLE_DETAIL = 'infrabox_commune_detail';
export function lireDetail(stockage, nom) {
  if (!nom) return null;
  let d = null;
  try { d = JSON.parse(stockage.getItem(CLE_DETAIL) || 'null'); } catch { d = null; }
  if (!d || typeof d !== 'object' || normaliser(d.nom) !== normaliser(nom)) return { nom: String(nom).trim(), insee: null, dep: null };
  return { nom: String(nom).trim(), insee: /^(\d{5}|2[AB]\d{3})$/.test(String(d.insee || '')) ? String(d.insee) : null, dep: d.dep ? String(d.dep) : null };
}
export function ecrireDetail(stockage, c) {
  try {
    if (!c || !c.nom) stockage.removeItem(CLE_DETAIL);
    else stockage.setItem(CLE_DETAIL, JSON.stringify({ nom: c.nom, insee: c.insee || null, dep: c.dep || null }));
  } catch { /* stockage fermé : la commune reste connue pour la page */ }
}

// ── Bibliothèque : rubriques ──
// tab : onglet du site (setLibraryTab) ; type : segment de l'adresse permanente (#pilier-ressources/<type>/<id>).
export const RUBRIQUES = [
  { tab: 'guides', type: 'guide', libelle: 'Guides et textes officiels', detail: 'Guides techniques et textes réglementaires' },
  { tab: 'parcours', type: 'parcours', libelle: 'Parcours « Je dois… »', detail: 'Une situation, le guide, le modèle et l’échéance' },
  { tab: 'echeances', type: 'echeance', libelle: 'Échéances réglementaires', detail: 'Dates réglementaires à ne pas manquer' },
  { tab: 'calendrier', type: 'calendrier', libelle: 'Calendrier d’entretien', detail: 'Les tâches, mois par mois' },
  { tab: 'modeles', type: 'modele', libelle: 'Modèles de documents', detail: 'Arrêtés, grilles de visite, registres' },
  { tab: 'memos', type: 'memo', libelle: 'Mémos d’entretien', detail: 'Périodicités et bonnes pratiques par famille' },
  { tab: 'diagnostic', type: 'diagnostic', libelle: 'Autodiagnostic', detail: '« Ma commune est-elle à jour ? »' },
  { tab: 'glossaire', type: 'glossaire', libelle: 'Glossaire des sigles', detail: 'DECI, PEI, PPRT, SUP, IQOA…' },
  { tab: 'innovations', type: 'innovation', libelle: 'Innovations', detail: 'Expérimentations repérées' },
];
export const rubriqueDeTab = (tab) => RUBRIQUES.find(r => r.tab === tab) || null;
export const rubriqueDeType = (type) => RUBRIQUES.find(r => r.type === type || r.tab === type) || null;
export function adresseDeRubrique(tab) { const r = rubriqueDeTab(tab); return r ? `#pilier-ressources/${r.type}` : '#pilier-ressources'; }
// Adresse → « liste » (bibliothèque sans rubrique), « rubrique » (une rubrique ou une fiche) ou null (autre page).
export function modeBibliotheque(hash) {
  const [vue, type] = decodeURIComponent(String(hash || '').replace(/^#/, '')).split('/');
  if (vue !== 'pilier-ressources') return null;
  return type ? 'rubrique' : 'liste';
}
// Recherche tapée depuis la liste des rubriques : la première rubrique qui a des résultats, de la plus précise à la plus large.
const ORDRE_RECHERCHE = ['guides', 'parcours', 'echeances', 'diagnostic', 'modeles', 'glossaire', 'calendrier', 'memos', 'innovations'];
export function rubriquePourRecherche(comptes) {
  return ORDRE_RECHERCHE.find(tab => (comptes[tab] || 0) > 0) || 'guides';
}

// ═════════ Lot 5 (17/12/2026) ═════════
// S7 : placeholder du champ commune du parcours des données, court au téléphone (le long y était coupé). On ne remplace
// que le texte connu : si le parcours change le sien, on ne touche à rien.
export const PLACEHOLDER_COMMUNE_LONG = 'Tapez les premières lettres, ex : Pertuis';
export const PLACEHOLDER_COMMUNE_COURT = 'Ex : Pertuis';
export function placeholderCommune(actuel, telephone) {
  if (telephone && actuel === PLACEHOLDER_COMMUNE_LONG) return PLACEHOLDER_COMMUNE_COURT;
  if (!telephone && actuel === PLACEHOLDER_COMMUNE_COURT) return PLACEHOLDER_COMMUNE_LONG;
  return actuel;
}
// S10 : sommaire des mentions légales. Les titres sont « n. Libellé » ; l'ancre est #mentions-legales/n.
export function numeroTitre(texte) {
  const m = /^\s*(\d{1,2})\.\s+\S/.exec(String(texte || ''));
  return m ? Number(m[1]) : null;
}
export function entreesSommaire(titres) {
  return (titres || []).map(t => String(t || '').replace(/\s+/g, ' ').trim())
    .map(t => ({ n: numeroTitre(t), libelle: t.replace(/^\d{1,2}\.\s+/, '') }))
    .filter(e => e.n !== null && e.libelle);
}
export function ancreMentions(hash) {
  const m = /^#mentions-legales\/(\d{1,2})$/.exec(String(hash || ''));
  return m ? Number(m[1]) : null;
}
