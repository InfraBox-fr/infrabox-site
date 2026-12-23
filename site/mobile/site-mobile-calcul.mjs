// InfraCarto — calculs de l'accueil, de la bibliothèque et de l'aperçu des données au téléphone (passe mobile, lot 3,
// 16/12/2026). Fonctions pures, sans DOM ni réseau : essayées par outils/essais-site-mobile.mjs.

export const SEUIL_TELEPHONE = 640;      // < 640 px : téléphone (rubriques en liste, formulaire plein écran)
export const SEUIL_BUREAU = 1024;        // < 1 024 px : barre d'onglets, accueil « commune d'abord », aperçu plein écran

const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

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
export function urlSuggestionsCommunes(texte, limite = 6) {
  const t = String(texte ?? '').trim();
  if (t.length < 2) return null;
  const champ = /^\d{5}$/.test(t) ? 'codePostal' : 'nom';
  return `https://geo.api.gouv.fr/communes?${champ}=${encodeURIComponent(t)}&fields=nom,code,codeDepartement,codesPostaux&boost=population&limit=${limite}`;
}
// Réponse de geo.api.gouv.fr (tableau de communes) → { nom, insee, dep, cp } ; les entrées incomplètes sont écartées.
export function communesDepuisReponse(json) {
  if (!Array.isArray(json)) return [];
  return json.filter(c => c && typeof c.nom === 'string' && /^(\d{5}|2[AB]\d{3})$/.test(String(c.code || '')))
    .map(c => ({ nom: c.nom, insee: String(c.code), dep: c.codeDepartement ? String(c.codeDepartement) : null, cp: (c.codesPostaux || [])[0] || '' }));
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

// ── Arrêtés relevés de la commune (index du module Arrêtés de voirie) ──
export function arretesDeLaCommune(index, commune) {
  const liste = index && Array.isArray(index.communes) ? index.communes : [];
  if (!commune) return null;
  if (commune.insee) { const c = liste.find(x => x.insee === commune.insee); if (c) return c; }
  const n = normaliser(commune.nom);
  const memes = liste.filter(x => normaliser(x.nom) === n);
  return memes.length === 1 ? memes[0] : null;     // deux homonymes relevés : on ne choisit pas au hasard
}
export function dateCourte(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  return `${+m[3]}${+m[3] === 1 ? 'er' : ''} ${MOIS_COURTS[+m[2] - 1]} ${m[1]}`;
}
export function nombre(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

// ── « Ce mois-ci » : prochaine échéance datée et tâches du calendrier du mois ──
export function joursAvant(iso, aujourdHui) {
  // même calcul que daysUntil() du site : jusqu'à la fin du jour de l'échéance
  return Math.ceil((new Date(iso + 'T23:59:59') - aujourdHui) / 86400000);
}
export function libelleJours(j) {
  if (j < 0) return `Échue depuis ${Math.abs(j)} j`;
  if (j <= 90) return `J-${j}`;
  if (j <= 365) return `Dans ${Math.round(j / 30)} mois`;
  return `Dans ${(j / 365).toFixed(1).replace('.', ',')} ans`;
}
export function ceMoisCi(echeances, calendrier, aujourdHui) {
  const jour = aujourdHui.toISOString().slice(0, 10);
  const avenir = (echeances || []).filter(e => e && e.date && e.date >= jour).sort((a, b) => a.date.localeCompare(b.date));
  const e = avenir[0] || null;
  const m = aujourdHui.getMonth() + 1;
  const taches = (calendrier || []).filter(t => t && t.m === m);
  return {
    echeance: e ? { id: e.id, titre: e.title, action: e.action || '', date: e.date, jours: joursAvant(e.date, aujourdHui),
      jourDuMois: +e.date.slice(8, 10), moisCourt: MOIS_COURTS[+e.date.slice(5, 7) - 1], annee: e.date.slice(0, 4) } : null,
    mois: { numero: m, nom: MOIS_LONGS[m - 1], nb: taches.length, obligations: taches.filter(t => t.kind === 'obligation').length,
      titres: taches.slice(0, 3).map(t => t.title) },
  };
}

// ── Bibliothèque : rubriques ──
// tab : onglet du site (setLibraryTab) ; type : segment de l'adresse permanente (#pilier-ressources/<type>/<id>).
export const RUBRIQUES = [
  { tab: 'guides', type: 'guide', libelle: 'Guides et textes', detail: 'Guides techniques gratuits et textes réglementaires' },
  { tab: 'parcours', type: 'parcours', libelle: 'Parcours « Je dois… »', detail: 'Une situation, le guide, le modèle et l’échéance' },
  { tab: 'echeances', type: 'echeance', libelle: 'Échéances', detail: 'Dates réglementaires à ne pas manquer' },
  { tab: 'diagnostic', type: 'diagnostic', libelle: 'Autodiagnostic', detail: '« Ma commune est-elle à jour ? »' },
  { tab: 'modeles', type: 'modele', libelle: 'Modèles', detail: 'Arrêtés, grilles de visite, registres' },
  { tab: 'glossaire', type: 'glossaire', libelle: 'Glossaire', detail: 'DECI, PEI, PPRT, SUP, IQOA…' },
  { tab: 'calendrier', type: 'calendrier', libelle: 'Calendrier saisonnier', detail: 'Les tâches d’entretien, mois par mois' },
  { tab: 'memos', type: 'memo', libelle: 'Mémos d’entretien', detail: 'Périodicités et bonnes pratiques par famille' },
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
// Recherche tapée depuis la liste des rubriques : la première rubrique (dans l'ordre de la liste) qui a des résultats.
export function rubriquePourRecherche(comptes) {
  const r = RUBRIQUES.find(x => (comptes[x.tab] || 0) > 0);
  return r ? r.tab : 'guides';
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
