// Module « Arrêtés de voirie », vue « par réseau » : le relevé d'un gros réseau est découpé (décision du 18/12/2026,
// outils/arretes/decoupe_reseau.py). Pur (aucun accès au DOM ni au réseau) : la page (app.mjs) et les essais
// (outils/essais-arretes.mjs) l'emploient tels quels.
//
//  - La TÊTE (donnees/reseau-<SIRET>.json) porte les arrêtés non échus à la date du relevé et tous leurs tronçons, avec un
//    APERÇU du tracé (simplifié à 100 m) ; `releve.decoupe` décrit le reste.
//  - Les PAQUETS (donnees/reseau-<SIRET>/t-NN.json) portent les tracés exacts, par zone ; la page charge ceux de la zone
//    affichée à partir du zoom ZOOM_PAQUETS (y compris après le cadrage sur une fiche), ceux qui entourent la position.
//  - Les ÉCHUS (donnees/reseau-<SIRET>/echus.json) : arrêtés échus à la date du relevé, chargés sur demande.
// Un relevé non découpé (pas de `releve.decoupe`) se lit comme avant : rien à charger.

export const ZOOM_PAQUETS = 11;
export const MARGE_AUTOUR_M = 300;          // « Autour de moi » (200 m) : paquets à moins de 300 m de la position
const NOM_DOSSIER = /^(?:dialog\/)?(?:reseau-\d{14}|commune-\d[\dAB]\d{3})$/;   // dialog/ : tout DiaLog (25/12/2026)
const NOM_FICHIER = /^(?:t-\d{2,4}|echus(?:-\d{1,2})?)\.json$/;

export const decoupe = doc => doc?.releve?.decoupe || null;

// Adresse d'un fichier du découpage, relative à la page ; null si le nom n'a pas la forme attendue (jamais d'autre chemin).
export function adresseFichier(doc, f) {
  const d = decoupe(doc);
  if (!d || !NOM_DOSSIER.test(d.dossier || '') || !NOM_FICHIER.test(f || '')) return null;
  return `donnees/${d.dossier}/${f}`;
}

// Deux emprises [ouest, sud, est, nord] se touchent-elles ?
export const croise = (a, b) => !!a && !!b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

// Emprise d'un cercle de `rayonM` mètres autour d'une position { lat, lon }.
export function emprise(position, rayonM) {
  const dLat = rayonM / 111320, dLon = rayonM / (111320 * Math.max(0.05, Math.cos(position.lat * Math.PI / 180)));
  return [position.lon - dLon, position.lat - dLat, position.lon + dLon, position.lat + dLat];
}

// Paquets à charger pour une zone affichée [ouest, sud, est, nord] (ceux déjà chargés ou en cours exclus). Un paquet
// annonce les cases de la grille (côté `case_deg` degrés) que ses tracés traversent : il n'est chargé que si la zone en
// touche une (son emprise seule, gonflée par les longues routes, en ferait charger trop) ; sans cases, son emprise.
export function paquetsDeLaZone(doc, zone, deja = new Set()) {
  const d = decoupe(doc);
  if (!d) return [];
  const pas = d.case_deg;
  const dans = p => {
    if (!croise(p.bbox, zone)) return false;
    if (!pas || !Array.isArray(p.cases)) return true;
    const [i0, j0, i1, j1] = [Math.floor(zone[0] / pas), Math.floor(zone[1] / pas), Math.floor(zone[2] / pas), Math.floor(zone[3] / pas)];
    return p.cases.some(([i, j]) => i >= i0 && i <= i1 && j >= j0 && j <= j1);
  };
  return d.paquets.filter(p => !deja.has(p.f) && dans(p)).map(p => p.f);
}

// Un paquet lu : le tracé exact remplace l'aperçu des voies présentes ; tous les tracés sont gardés dans `exacts`
// (Map clé → géométrie), pour les voies des échus chargées plus tard. Rend les clés mises à jour.
export function appliquerPaquet(doc, paquet, exacts) {
  const faites = [];
  for (const [k, g] of Object.entries(paquet?.voies || {})) {
    exacts?.set(k, g);
    const v = doc.voies?.[k];
    if (v && Number.isInteger(v.p)) { v.geom = g; delete v.p; faites.push(k); }
  }
  return faites;
}

// Arrêtés échus lus : ajoutés au relevé (un arrêté déjà présent n'est jamais doublé), avec leurs tronçons ; les tracés
// exacts déjà lus leur sont appliqués. Rend le nombre d'arrêtés ajoutés.
export function fusionnerEchus(doc, echus, exacts = new Map()) {
  const ids = new Set(doc.arretes.map(a => a.id));
  let n = 0;
  for (const [k, v] of Object.entries(echus?.voies || {})) {
    if (doc.voies[k]) continue;
    const w = { ...v };
    if (Number.isInteger(w.p) && exacts.has(k)) { w.geom = exacts.get(k); delete w.p; }
    doc.voies[k] = w;
  }
  for (const a of echus?.arretes || []) if (!ids.has(a.id)) { doc.arretes.push(a); ids.add(a.id); n++; }
  return n;
}

// Vue DiaLog, d'une organisation ou d'une commune (décision du 18/12/2026) : un arrêté « échu constaté » est masqué par défaut ; il est montré si la case
// « Montrer aussi les arrêtés échus » est cochée, ou si l'état « échu constaté » est choisi dans le filtre. Une commune
// relevée sur le site de sa mairie n'est pas touchée.
export const masqueEchu = (a, { reseau = false, montrer = false, etatChoisi = '', ECHU = 'échu constaté' } = {}) =>
  !!reseau && a.etat === ECHU && !montrer && etatChoisi !== ECHU;

// Nombre d'arrêtés échus au relevé que la page n'a pas encore chargés.
// Les fichiers des échus : un seul, ou plusieurs quand ils sont lourds (`suite`, 25/12/2026).
export const fichiersEchus = doc => { const e = decoupe(doc)?.echus; return e ? [e.f, ...(e.suite || [])] : []; };
export const echusNonCharges = (doc, charges) => (charges ? 0 : decoupe(doc)?.echus?.arretes || 0);
