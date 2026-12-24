// Carte « Je valorise mon domaine public » : règles de lecture (pures, sans réseau ni DOM ; essayées sous Node).
//
// Décisions de l'utilisateur (18/12/2026) :
//   - surface non cadastrée (voirie, places, parkings, cours d'eau…) → « Domaine public supposé », acte : AOT ;
//   - parcelle cadastrée d'une personne publique → « Domaine privé supposé », acte : convention d'occupation précaire ou
//     bail ;
//   - exception : une parcelle publique sous l'emprise d'une chaussée de la BD TOPO (autoroute ou route) passe en
//     « Domaine public supposé » (ex. l'A8 cadastrée au nom de l'État à Rousset) ; seuil mesuré sur Rousset et Pertuis
//     (voir SEUIL_EMPRISE ci-dessous et le LISEZ-MOI) ;
//   - les indices de service public (école, mairie, stade…) restent une alerte : ils ne changent pas le libellé ;
//   - chemins ruraux et cours d'eau non domaniaux, non cadastrés : « à vérifier ».
// Propriétaires : seules les personnes publiques, triées à la production des fichiers (toute la France).

export const LIB_PUBLIC = 'Domaine public supposé';
export const LIB_PRIVE = 'Domaine privé supposé';
export const ACTE_PUBLIC = 'AOT (autorisation d’occupation temporaire du domaine public)';
export const ACTE_PRIVE = 'Convention d’occupation précaire ou bail (domaine privé)';

// --- Parcelles des personnes publiques (fichiers de donnees/parcelles-publiques, un par commune) ---
// Le tri entre personnes publiques et privées est fait une fois pour toutes à la production des fichiers
// (outils/parcelles_publiques/parcelles_publiques.py, fonction groupe_public) : aucun nom de personne ni de société n'y entre.
export const LETTRES = Object.freeze({ C: 'Commune', I: 'Intercommunalité', D: 'Département', R: 'Région', E: 'État',
  A: 'Autre établissement public', S: 'Section de commune' });
export const GROUPES = Object.freeze(Object.values(LETTRES));
export const DROITS = Object.freeze({
  P: 'propriétaire', G: 'gestionnaire', N: 'nu-propriétaire', U: 'usufruitier', E: 'emphytéote',
  B: 'bailleur à construction', R: 'preneur à construction', Z: 'gestionnaire (bien de l’État)', F: 'foncier', L: 'preneur',
  V: 'bailleur d’un bail à réhabilitation', W: 'preneur d’un bail à réhabilitation', S: 'syndic de copropriété', O: 'autorisation d’occupation temporaire',
  A: 'locataire-attributaire', T: 'tenuyer', D: 'domanier', C: 'fiduciaire', H: 'associé (société en transparence fiscale)',
});

/** Deux chiffres du département dans le SIREN d'une commune (21 + département + …) : 20 pour toute la Corse, 97 outre-mer. */
const departementDuSiren = insee => (/^2[AB]/.test(insee) ? '20' : insee.slice(0, 2));

/**
 * Fichier compact d'une commune ({ f: 1, i: insee, l, p: [[dénomination, SIREN, lettre]], t: { titulaires: parcelles } } ;
 * description complète en tête du programme Python) → Map idu → { groupe, proprietaire, titulaires: [{ denomination,
 * siren, groupe, droit, droitLibelle }], autres: [texte], anomalie }. null ou format inconnu : Map vide.
 */
export function parcellesPubliques(fichier) {
  const sortie = new Map();
  if (fichier?.f !== 1 || !Array.isArray(fichier.p)) return sortie;
  const insee = String(fichier.i), debut = fichier.l === 5 ? insee : insee.slice(0, 2), dep = departementDuSiren(insee);
  for (const [cle, texte] of Object.entries(fichier.t || {})) {
    const tt = [];
    for (const t of cle.split(',')) {
      const [, rang, lettre] = /^(\d+)([A-Z]?)$/.exec(t) || [];
      const p = fichier.p[rang], groupe = LETTRES[p?.[2]], droit = lettre || 'P';
      if (groupe) tt.push({ denomination: String(p[0]), siren: String(p[1] || ''), groupe, droit, droitLibelle: DROITS[droit] || droit });
    }
    if (!tt.length) continue;
    const prop = tt.find(t => t.droit === 'P') || tt[0];
    const autres = [...new Set(tt.filter(t => t !== prop).map(t => `${t.denomination} (${t.droitLibelle})`))].sort();
    const anomalie = tt.some(t => t.groupe === 'Commune' && /^21\d/.test(t.siren) && t.siren.slice(2, 4) !== dep);
    const pub = { groupe: prop.groupe, proprietaire: prop, titulaires: tt, autres, anomalie };
    for (const morceau of texte.split(' ')) {
      const section = debut + morceau.slice(0, fichier.l);
      for (const suite of morceau.slice(fichier.l).split(',')) {
        const [a, b = a] = suite.split('-').map(Number);
        for (let n = a; n <= b; n++) sortie.set(section + String(n).padStart(4, '0'), pub);
      }
    }
  }
  return sortie;
}

// --- Tronçons de route de la BD TOPO ---
export const NATURES_CHAUSSEE = Object.freeze(['Type autoroutier', 'Route à 2 chaussées', 'Route à 1 chaussée', 'Bretelle', 'Rond-point']);
export const LARGEUR_DEFAUT = Object.freeze({ 'Route à 1 chaussée': 5, 'Route à 2 chaussées': 12, 'Rond-point': 7, 'Bretelle': 6,
  'Type autoroutier': 10, 'Chemin': 3, 'Route empierrée': 3.5, 'Sentier': 1.5, 'Escalier': 2, 'Piste cyclable': 2.5 });
export const largeur = p => {
  const l = Number(p?.largeur_de_chaussee);
  return Number.isFinite(l) && l > 0 ? Math.min(l, 40) : (LARGEUR_DEFAUT[p?.nature] ?? 4);
};

/**
 * Catégorie d'un tronçon : { categorie, gestionnaire (texte), cle (paramètre de l'assistant), detail, aVerifier } ;
 * null pour un tronçon privé, fictif ou un bac (hors carte).
 */
export function classeRoute(p = {}) {
  const cl = p.cpx_classement_administratif || '', ge = p.cpx_gestionnaire || '', nat = p.nature || '', num = p.cpx_numero || '';
  if (p.fictif === true || /^Bac/.test(nat)) return null;
  if (cl.startsWith('Autoroute') || (nat === 'Type autoroutier' && !cl))
    return { categorie: 'route-etat', gestionnaire: `État (autoroute${ge ? ', ' + ge : ''})`, cle: 'etat', detail: `autoroute ${num}`.trim(), aVerifier: false };
  if (cl === 'Nationale') return { categorie: 'route-etat', gestionnaire: `État (route nationale${ge ? ', ' + ge : ', DIR'})`, cle: 'etat', detail: `route nationale ${num}`.trim(), aVerifier: false };
  if (cl === 'Départementale') return { categorie: 'route-departement', gestionnaire: ge ? `Département (${ge})` : 'Département', cle: 'departement', detail: `route départementale ${num}`.trim(), aVerifier: false };
  if (p.prive === true) return null;
  if (cl.includes('DFCI') || p.piste_dfci === true) return { categorie: 'chemin', gestionnaire: 'Commune ou propriétaire de la piste (piste DFCI) : à vérifier', cle: 'commune', detail: 'piste DFCI', aVerifier: true };
  if (['Route à 1 chaussée', 'Route à 2 chaussées', 'Rond-point', 'Bretelle', 'Escalier', 'Place', 'Piste cyclable'].includes(nat) || cl === 'Communale')
    return { categorie: 'voie-communale', gestionnaire: 'Commune (voie communale probable)', cle: 'commune', detail: nat.toLowerCase(), aVerifier: false };
  if (['Chemin', 'Route empierrée', 'Sentier'].includes(nat))
    return { categorie: 'chemin', gestionnaire: 'Commune (chemin rural possible : domaine privé de la commune, à vérifier)', cle: 'commune', detail: nat.toLowerCase(), aVerifier: true };
  return { categorie: 'indetermine', gestionnaire: 'Indéterminé : à vérifier', cle: null, detail: nat.toLowerCase(), aVerifier: true };
}

// --- Exception routière ---
// Mesuré le 18/12/2026 sur Rousset et Pertuis (journal aot/carte ; LISEZ-MOI, « Exception routière ») :
//   1. chaussée : la chaussée de la BD TOPO (axe ± demi-largeur) couvre au moins 25 % de la parcelle, ou au moins
//      1 500 m² et 10 % (une grande parcelle traversée sur sa longueur) — quel que soit le propriétaire public ;
//   2. couloir : la parcelle appartient au gestionnaire probable de la route (État pour une autoroute ou une nationale,
//      département pour une départementale) et tient pour 80 % au moins dans un couloir de 40 m (État) ou 25 m
//      (département) de part et d'autre de l'axe : talus, accotements, bassins et délaissés de l'emprise routière.
//      Sans cette seconde règle, l'A8 à Rousset ne passe qu'en partie (44 parcelles de l'État sur 189). Si la parcelle
//      porte elle-même la chaussée de cette route (60 m² au moins), la moitié dans le couloir suffit (24/12/2026 : à
//      Givors, une parcelle de l'État sous l'A47, à 73 % dans le couloir, restait en domaine privé supposé).
export const SEUIL_EMPRISE = Object.freeze({
  part: 0.25, m2: 1500, partMin: 0.10,
  partCouloir: 0.8, partCouloirPorte: 0.5, m2Porte: 60,
  couloirs: Object.freeze({ 'État': Object.freeze({ categorie: 'route-etat', distance: 40 }), 'Département': Object.freeze({ categorie: 'route-departement', distance: 25 }) }),
});

/** Règle qui s'applique ('chaussee' | 'couloir') ou null. couverture : { part, m2 } ; couloir : { part, m2Chaussee : chaussée de
 * la route du propriétaire sur la parcelle } (ou null). */
export function exceptionRoutiere(couverture, couloir = null, seuil = SEUIL_EMPRISE) {
  if (couverture && couverture.part > 0 && (couverture.part >= seuil.part || (couverture.m2 >= seuil.m2 && couverture.part >= seuil.partMin))) return 'chaussee';
  if (couloir && couloir.part >= (couloir.m2Chaussee >= seuil.m2Porte ? seuil.partCouloirPorte : seuil.partCouloir)) return 'couloir';
  return null;
}

// Catégories d'indices qui font lever l'alerte « affectation à un service public possible » (zones d'activité BD TOPO).
const CATEGORIES_SERVICE = ['Administratif ou militaire', 'Culture et loisirs', 'Gestion des eaux', 'Religieux', 'Santé', 'Science et enseignement', 'Sport', 'Transport', 'Enseignement'];
export const ALERTE_SERVICE = 'Affectation à un service public possible : vérifier avant tout projet (domaine public possible)';
export const ALERTE_VOIRIE = 'Voirie possible sur cette parcelle (emprise cadastrée) : vérifier le classement dans le domaine public';
export const ALERTE_SIREN = 'Propriétaire inscrit sous le SIREN d’une commune d’un autre département : à vérifier';

/**
 * Domanialité d'une parcelle publique. indices : [{ type: 'zone'|'terrain'|'cimetiere'|'parking', categorie, nature,
 * nom, m2 }] ; couverture : { part, m2, gestionnaire, cle, detail } de la chaussée la plus présente.
 */
export function lireParcelle(pub, { indices = [], couverture = null, couloir = null } = {}) {
  const regle = exceptionRoutiere(couverture, couloir);
  const exception = !!regle;
  const alertes = [];
  const service = indices.some(i => (i.type === 'zone' && (CATEGORIES_SERVICE.includes(i.categorie) || /D[ée]ch[èe]terie/i.test(i.nature || '')))
    || i.type === 'terrain' || i.type === 'cimetiere' || i.type === 'parking');
  if (service) alertes.push(ALERTE_SERVICE);
  if (!exception && couverture && couverture.m2 >= 60) alertes.push(ALERTE_VOIRIE);
  if (pub?.anomalie) alertes.push(ALERTE_SIREN);
  return {
    libelle: exception ? LIB_PUBLIC : LIB_PRIVE,
    domanialite: exception ? 'public' : 'prive',
    acte: exception ? ACTE_PUBLIC : ACTE_PRIVE,
    categorie: exception ? 'parcelle-voirie' : 'prive-' + (pub?.groupe || 'inconnu'),
    exception,
    regle,
    motif: regle === 'chaussee' ? `Parcelle publique sous la chaussée (${couverture.detail || 'route'}) sur ${Math.round(couverture.part * 100)} % de sa surface : domaine public routier probable, à vérifier.`
      : regle === 'couloir' ? `Parcelle de ${pub?.groupe === 'État' ? 'l’État' : 'du département'} le long de la route qu’il gère (${couloir.detail || 'route'}), à ${couloir.distance} m de l’axe au plus pour ${Math.round(couloir.part * 100)} % de sa surface : emprise routière probable (talus, accotements, délaissés), à vérifier.`
      : null,
    alertes,
  };
}

// --- Gestionnaire probable → paramètre « gestionnaire » de l'assistant (commune | epci | departement | etat) ---
export const CLE_GROUPE = Object.freeze({ Commune: 'commune', 'Section de commune': 'commune', 'Intercommunalité': 'epci', 'Département': 'departement', 'État': 'etat' });

const ARRONDI = x => Math.round(x * 1e6) / 1e6;
/**
 * Adresse de l'assistant prérempli (relative à la page de la carte, même dossier) :
 *   parcelle : { insee, section, numero, domanialite, gestionnaire } → index.html?insee=…&section=…&numero=…
 *   surface non cadastrée : { lat, lon, lieu, domanialite, gestionnaire } → index.html#cadastre=non&lat=…
 */
export function urlAssistant(o = {}, base = 'index.html') {
  const p = new URLSearchParams();
  if (o.section && o.numero && o.insee) {
    p.set('insee', String(o.insee)); p.set('section', String(o.section)); p.set('numero', String(o.numero));
    if (o.domanialite === 'public' || o.domanialite === 'prive') p.set('domanialite', o.domanialite);
    if (['commune', 'epci', 'departement', 'etat'].includes(o.gestionnaire)) p.set('gestionnaire', o.gestionnaire);
    return `${base}?${p}`;
  }
  p.set('cadastre', 'non');
  if (Number.isFinite(Number(o.lat)) && Number.isFinite(Number(o.lon))) { p.set('lat', String(ARRONDI(Number(o.lat)))); p.set('lon', String(ARRONDI(Number(o.lon)))); }
  if (o.lieu) p.set('lieu', String(o.lieu).replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, 200));
  if (o.domanialite === 'public' || o.domanialite === 'prive') p.set('domanialite', o.domanialite);
  if (['commune', 'epci', 'departement', 'etat'].includes(o.gestionnaire)) p.set('gestionnaire', o.gestionnaire);
  return `${base}#${p}`;
}

/** Section et numéro d'un IDU de 14 caractères (INSEE 5, préfixe 3, section 2, numéro 4). */
export function decouperIdu(idu) {
  const s = String(idu || '');
  if (!/^[0-9AB]{5}[0-9]{3}[0-9A-Z]{2}[0-9]{4}$/.test(s)) return null;
  return { insee: s.slice(0, 5), prefixe: s.slice(5, 8), section: s.slice(8, 10), numero: s.slice(10, 14) };
}

// --- Légende : catégories, libellé de domanialité et couleur ---
export const CATEGORIES = Object.freeze({
  'route-etat': { domaine: 'public', libelle: 'Autoroute, route nationale', gestionnaire: 'État', couleur: '#1e3a8a' },
  'route-departement': { domaine: 'public', libelle: 'Route départementale', gestionnaire: 'Département', couleur: '#2563eb' },
  'voie-communale': { domaine: 'public', libelle: 'Voie communale probable', gestionnaire: 'Commune', couleur: '#0891b2' },
  'place-parking': { domaine: 'public', libelle: 'Place, parking non cadastrés', gestionnaire: 'Commune', couleur: '#0d9488' },
  'chemin': { domaine: 'public', libelle: 'Chemin (chemin rural possible : à vérifier)', gestionnaire: 'Commune, à vérifier', couleur: '#7c8ea8', aVerifier: true },
  'eau': { domaine: 'public', libelle: 'Cours d’eau (domanial ou non : à vérifier)', gestionnaire: 'État si domanial, sinon riverains', couleur: '#38bdf8', aVerifier: true },
  'indetermine': { domaine: 'public', libelle: 'Voie indéterminée (à vérifier)', gestionnaire: 'à vérifier', couleur: '#94a3b8', aVerifier: true },
  'parcelle-voirie': { domaine: 'public', libelle: 'Parcelle publique sous une chaussée (emprise cadastrée)', gestionnaire: 'Gestionnaire de la route', couleur: '#6d28d9' },
  'prive-Commune': { domaine: 'prive', libelle: 'Parcelle de la commune', gestionnaire: 'Commune', couleur: '#d97706' },
  'prive-Section de commune': { domaine: 'prive', libelle: 'Parcelle d’une section de commune (bien d’un hameau)', gestionnaire: 'Commune, pour la section', couleur: '#ca8a04' },
  'prive-Intercommunalité': { domaine: 'prive', libelle: 'Parcelle d’une intercommunalité ou d’un syndicat', gestionnaire: 'Intercommunalité', couleur: '#b45309' },
  'prive-Département': { domaine: 'prive', libelle: 'Parcelle du département', gestionnaire: 'Département', couleur: '#dc2626' },
  'prive-Région': { domaine: 'prive', libelle: 'Parcelle de la région', gestionnaire: 'Région', couleur: '#be185d' },
  'prive-État': { domaine: 'prive', libelle: 'Parcelle de l’État', gestionnaire: 'État', couleur: '#7f1d1d' },
  'prive-Autre établissement public': { domaine: 'prive', libelle: 'Parcelle d’un autre établissement public', gestionnaire: 'Établissement public', couleur: '#a16207' },
});

/** Format des surfaces : « 12,3 ha » ou « 850 m² ». */
export function formaterSurface(m2) {
  if (!Number.isFinite(m2)) return '—';
  if (m2 >= 10000) return `${(m2 / 10000).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ha`;
  return `${Math.round(m2).toLocaleString('fr-FR')} m²`;
}
