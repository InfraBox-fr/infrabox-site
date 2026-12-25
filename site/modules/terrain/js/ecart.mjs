// Où la hauteur du terrain a-t-elle changé entre deux relevés publics de l'IGN ?
// Fonctions pures, tableaux typés, aucune dépendance : le même fichier tourne dans Node et dans un navigateur.
// Grille : n colonnes × m lignes, une maille par mètre entier Lambert 93 ; la maille (l,c) vaut au point (x0+c, y0+m-1-l).

export const VERSION = '1.0';

/** Réglages, choisis sur les seuls lieux de réglage. Les hauteurs sont en mètres. */
export const REGLAGES = {
  pasPlafond: 12,        // au-delà de ce rang de distance, l'ancien relevé n'a rien mesuré : maille ignorée
  k: 3,                  // l'écart moyen doit dépasser k fois l'incertitude locale
  seuil: 0.30,           // et valoir au moins cette hauteur
  surface: 50,           // m² d'un seul tenant
  quantile: 0.4,         // part des mailles calmes qui sert à mesurer cet accord
  fenetreLocale: 75,     // demi-côté (m) du voisinage où l'on mesure si les relevés s'accordent
  contraste: 0.25,       // l'écart de la zone moins celui de son pourtour (m)
  partMesuree: 0.7,      // part minimale de la zone où l'ancien relevé a un point sur la maille ou juste à côté
  penteMax: 1.0,         // au-delà de 45 degrés (falaise), un petit écart de côté fait un grand écart en hauteur : on ne conclut pas
  nettete: 12,           // hauteur de la zone sur son incertitude, étendue comprise (voir decrit)
  grain: 1.35,           // une perte dont le relief « avant » était bien plus grumeleux qu'« après » : des buissons pris pour le sol
  systematique: 0.10,    // erreur d'ensemble possible entre les deux relevés (m), pour les volumes
};

// ---------------------------------------------------------------- Lambert 93 (conique conforme, ellipsoïde GRS80)
const E2 = 0.00669438002290, Ex = Math.sqrt(E2), Rn = 0.7256077650532670, Cc = 11754255.4260960, Xs = 700000, Ys = 12655612.0498760, L0 = 3 * Math.PI / 180;
/** Lambert 93 vers [longitude, latitude] en degrés. */
export function versDegres(x, y) {
  const r = Math.hypot(x - Xs, y - Ys), g = Math.atan((x - Xs) / (Ys - y)), iso = -Math.log(r / Cc) / Rn;
  let f = 2 * Math.atan(Math.exp(iso)) - Math.PI / 2;
  for (let i = 0; i < 12; i++) { const s = Ex * Math.sin(f); f = 2 * Math.atan(Math.pow((1 + s) / (1 - s), Ex / 2) * Math.exp(iso)) - Math.PI / 2; }
  return [(L0 + g / Rn) * 180 / Math.PI, f * 180 / Math.PI];
}
/** [longitude, latitude] en degrés vers Lambert 93. */
export function versLambert(lon, lat) {
  const f = lat * Math.PI / 180, s = Ex * Math.sin(f), iso = Math.log(Math.tan(Math.PI / 4 + f / 2) * Math.pow((1 - s) / (1 + s), Ex / 2));
  const r = Cc * Math.exp(-Rn * iso), g = Rn * (lon * Math.PI / 180 - L0);
  return [Xs + r * Math.sin(g), Ys - r * Math.cos(g)];
}

// ---------------------------------------------------------------- lecture des services de l'IGN
export const COUCHES = {
  avant: 'RGEALTI-MNT_PYR-ZIP_FXX_LAMB93_WMS', distance: 'RGEALTI-DST_PYR-ZIP_FXX_LAMB93_WMS', source: 'RGEALTI-SRC_PYR-ZIP_FXX_LAMB93_WMS',
  apres: 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93',
};
/** Adresses des quatre lectures d'une fenêtre. Les bords ne sont pas les mêmes : c'est voulu (demi-maille du serveur). */
export function adresses(x0, y0, n, m) {
  const u = (couche, crs, b, format) => 'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=' + couche + '&STYLES=&FORMAT=' + encodeURIComponent(format) +
    '&CRS=' + encodeURIComponent(crs) + '&BBOX=' + b.join(',') + '&WIDTH=' + n + '&HEIGHT=' + m;
  const a = [x0 - .5, y0 - .5, x0 + n - .5, y0 + m - .5], b = [x0 - .5, y0, x0 + n - .5, y0 + m], bil = 'image/x-bil;bits=32';
  return { avant: u(COUCHES.avant, 'IGNF:LAMB93', a, bil), apres: u(COUCHES.apres, 'EPSG:2154', b, bil),
    distance: u(COUCHES.distance, 'IGNF:LAMB93', a, 'image/png'), source: u(COUCHES.source, 'IGNF:LAMB93', a, 'image/png') };
}
// Palette de la couche « distance au point mesuré le plus proche » : une couleur par rang, retrouvée par interpolation entre quatre repères.
const REPERES = [[0, 210, 250, 100], [6, 40, 155, 60], [16, 220, 180, 40], [26, 255, 236, 160]];
const PALETTE = (() => { const p = []; for (let k = 0; k <= 26; k++) { let i = 0; while (REPERES[i + 1][0] < k) i++; const a = REPERES[i], b = REPERES[i + 1], t = (k - a[0]) / (b[0] - a[0]); p.push([1, 2, 3].map(j => a[j] + t * (b[j] - a[j]))); } return p; })();
/** Pixels d'image (pas = 3 ou 4 octets) vers le rang de distance : 0 = mesuré sur place, 26 = très loin, 255 = couleur inconnue. */
export function rangDistance(px, pas = 4) {
  const r = new Uint8Array(px.length / pas), vu = new Map();
  for (let i = 0, j = 0; i < r.length; i++, j += pas) {
    const cle = px[j] << 16 | px[j + 1] << 8 | px[j + 2]; let v = vu.get(cle);
    if (v === undefined) { let d = 1e9; v = 255; PALETTE.forEach((q, k) => { const e = Math.abs(px[j] - q[0]) + Math.abs(px[j + 1] - q[1]) + Math.abs(px[j + 2] - q[2]); if (e < d) { d = e; v = k; } });
      if (d > 6) v = px[j] > 180 && px[j + 1] < 236 && px[j + 2] < 160 && px[j] > px[j + 1] && px[j + 1] > px[j + 2] ? 26 : 255; vu.set(cle, v); }
    r[i] = v;
  }
  return r;
}
/** Pixels de la couche source : 1 = LiDAR (les verts), 0 = autre chose (photos en bleu et rose, radar en orange, gris non reconnu). */
export function estLidar(px, pas = 4) {
  const r = new Uint8Array(px.length / pas);
  for (let i = 0, j = 0; i < r.length; i++, j += pas) r[i] = px[j] === px[j + 2] && px[j + 1] >= px[j] + 50 ? 1 : 0;
  return r;
}

// La couche à 1 m et l'archive datée ne sont pas toujours la même édition. HIGHRES (blocs de 3,4 m × 4,8 m, en degrés) suit l'archive : on compare.
const R14 = 0.703125 / 2 ** 14;
/** Grille en degrés qui couvre la fenêtre, et son adresse. */
export function temoin(x0, y0, n, m) {
  const c = [[x0, y0], [x0 + n - 1, y0], [x0, y0 + m - 1], [x0 + n - 1, y0 + m - 1]].map(p => versDegres(...p)), lo = c.map(p => p[0]), la = c.map(p => p[1]);
  const i0 = Math.floor((Math.min(...lo) + 180) / R14), i1 = Math.ceil((Math.max(...lo) + 180) / R14), j0 = Math.floor((90 - Math.max(...la)) / R14), j1 = Math.ceil((90 - Math.min(...la)) / R14), f = v => v.toFixed(12);
  return { i0, j0, nc: i1 - i0, nl: j1 - j0, url: 'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&FORMAT=' + encodeURIComponent('image/x-bil;bits=32') +
    '&CRS=' + encodeURIComponent('IGNF:WGS84G') + '&BBOX=' + [f(i0 * R14 - 180), f(90 - j1 * R14), f(i1 * R14 - 180), f(90 - j0 * R14)].join(',') + '&WIDTH=' + (i1 - i0) + '&HEIGHT=' + (j1 - j0) };
}
/** Compare la couche à 1 m à ce témoin. Même édition si l'écart médian est sous 3 cm, la dispersion sous 0,30 m et moins de 5 % des mailles à plus d'un mètre. */
export function memeEdition(avant, g, t, valeurs) {
  const d = []; let gros = 0;
  for (let j = 0; j < t.nl; j++) for (let i = 0; i < t.nc; i++) {
    const v = valeurs[j * t.nc + i]; if (!(v > -90)) continue; const [x, y] = versLambert((t.i0 + i + .5) * R14 - 180, 90 - (t.j0 + j + .5) * R14), c = x - g.x0, l = g.y0 + g.m - 1 - y, a = Math.floor(l), b = Math.floor(c);
    if (a < 0 || b < 0 || a >= g.m - 1 || b >= g.n - 1) continue; const u = l - a, w = c - b, k = a * g.n + b, q = (1 - u) * ((1 - w) * avant[k] + w * avant[k + 1]) + u * ((1 - w) * avant[k + g.n] + w * avant[k + g.n + 1]);
    if (!(q > -90)) continue; d.push(v - q); if (Math.abs(v - q) > 1) gros++;
  }
  if (d.length < 50) return { meme: null, n: d.length }; const [med, disp] = dispersion(d); return { meme: Math.abs(med) < 0.03 && disp < 0.30 && gros / d.length < 0.05, mediane: med, dispersion: disp, plusDunMetre: gros / d.length, n: d.length };
}

// Sous les arbres, le relevé récent voit mal le sol : ravins comblés, facettes, buissons. On ne retire rien, on le dit (« confiance »).
/** Part de la zone sous plus de 2 m de végétation à partir de laquelle la confiance est « faible ». */
export const SOUS_ARBRES = 0.5;
/** Adresse de la hauteur au-dessus du sol (arbres et toits) dans le LiDAR HD, une maille de 2 m : 160 Ko pour 400 m de côté. */
export function hauteurs(x0, y0, n, m) {
  const nc = (n + 1) >> 1, nl = (m + 1) >> 1;
  return { nc, nl, url: 'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93&STYLES=&FORMAT=' + encodeURIComponent('image/x-bil;bits=32') +
    '&CRS=EPSG:2154&BBOX=' + [x0 - .5, y0 - .5, x0 - .5 + 2 * nc, y0 - .5 + 2 * nl].join(',') + '&WIDTH=' + nc + '&HEIGHT=' + nl };
}
/** Masque des mailles sous plus de 2 m de végétation : 1 = arbres, 0 = rien, 2 = hauteur inconnue (le service rend -9999). batiments : objets {g: géométrie} de la carte, à ne pas prendre pour des arbres. */
export function masqueArbres(valeurs, g, t, batiments = []) {
  const { n, m } = g, r = new Uint8Array(n * m);
  for (let l = 0; l < m; l++) for (let c = 0; c < n; c++) { const v = valeurs[(t.nl - 1 - ((m - 1 - l) >> 1)) * t.nc + (c >> 1)]; r[l * n + c] = !(v > -90) ? 2 : v > 2 ? 1 : 0; }
  for (const o of batiments) for (const p of polygonesDe(o.g)) remplit(r, g, p, 0);
  return r;
}

// ---------------------------------------------------------------- petites statistiques
/** Médiane d'un tableau typé (le tableau est trié sur place). */
export function mediane(t) { if (!t.length) return NaN; t.sort(); const k = t.length >> 1; return t.length & 1 ? t[k] : (t[k - 1] + t[k]) / 2; }
/** [médiane, dispersion] : la dispersion est l'écart type d'une loi normale qui aurait le même écart médian. */
export function dispersion(t) { const u = Float64Array.from(t), m = mediane(u); for (let i = 0; i < u.length; i++) u[i] = Math.abs(u[i] - m); return [m, 1.4826 * mediane(u)]; }

// ---------------------------------------------------------------- dessins sur la grille (contours en Lambert 93)
/** Remplit un polygone (liste d'anneaux, règle pair-impair) dans un masque. */
export function remplit(masque, g, anneaux, valeur = 1) {
  const { n, m, x0, y0 } = g; let bas = Infinity, haut = -Infinity;
  for (const a of anneaux) for (const p of a) { if (p[1] < bas) bas = p[1]; if (p[1] > haut) haut = p[1]; }
  for (let l = Math.max(0, Math.ceil(y0 + m - 1 - haut)); l <= Math.min(m - 1, Math.floor(y0 + m - 1 - bas)); l++) {
    const y = y0 + m - 1 - l + 1e-7, xs = [];
    for (const a of anneaux) for (let i = 0; i < a.length - 1; i++) { const p = a[i], q = a[i + 1]; if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1])); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let c = Math.max(0, Math.ceil(xs[i] - x0)); c <= Math.min(n - 1, Math.floor(xs[i + 1] - x0)); c++) masque[l * n + c] = valeur;
  }
}
/** Trace une ligne épaisse (demi-largeur r en mètres) dans un masque. */
export function trace(masque, g, ligne, r, valeur = 1) {
  const { n, m, x0, y0 } = g;
  for (let i = 0; i + 1 < ligne.length; i++) {
    const [ax, ay] = ligne[i], [bx, by] = ligne[i + 1], dx = bx - ax, dy = by - ay, q = dx * dx + dy * dy || 1e-9;
    for (let l = Math.max(0, Math.ceil(y0 + m - 1 - Math.max(ay, by) - r)); l <= Math.min(m - 1, Math.floor(y0 + m - 1 - Math.min(ay, by) + r)); l++)
      for (let c = Math.max(0, Math.ceil(Math.min(ax, bx) - r - x0)); c <= Math.min(n - 1, Math.floor(Math.max(ax, bx) + r - x0)); c++) {
        const px = x0 + c, py = y0 + m - 1 - l, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / q));
        if (Math.hypot(px - ax - t * dx, py - ay - t * dy) <= r) masque[l * n + c] = valeur;
      }
  }
}

// ---------------------------------------------------------------- refus de répondre
const jour = d => Date.parse(String(d).slice(0, 10).replaceAll('/', '-'));
/** Départements où la couche en ligne ne suit pas toujours l'archive (relevé fait dalle par dalle). La date limite est un choix prudent, pas une mesure. */
export const EN_RETARD = ['04', '06', '07', '26', '39', '42', '58', '66', '71', '79', '86'], LIMITE_RETARD = '2020-01-01';
/** Les deux relevés sont-ils comparables ? dates = {avant:[début, fin], apres:[début, fin]} ; null si inconnues ; departement : code, pour la règle ci-dessus. Rend {ok, raisons, avertissements}. */
export function comparable({ avant, apres, lidar, distance, dates, edition, departement }) {
  const raisons = [], avertissements = []; const N = avant.length; let vides = 0, pas = 0, loin = 0, meme = 0, ok = 0;
  for (let i = 0; i < N; i++) {
    if (!(avant[i] > -90) || !(apres[i] > -90)) { vides++; continue; }
    ok++; if (lidar && !lidar[i]) pas++; if (distance && distance[i] > 12) loin++; if (Math.abs(apres[i] - avant[i]) < 0.011) meme++;
  }
  const da = dates && dates.avant, db = dates && dates.apres;
  if (!da || !db || !(jour(da[1]) > 0) || !(jour(db[0]) > 0)) raisons.push({ code: 'dates', texte: 'La date d’un des deux relevés est inconnue.' });
  else if (jour(da[1]) >= jour(db[0])) raisons.push({ code: 'meme-vol', texte: 'Les deux relevés viennent du même vol, ou de vols qui se chevauchent.' });
  else if (jour(da[1]) - jour(da[0]) > 3 * 365 * 864e5) avertissements.push({ code: 'vols-melanges', texte: 'L’ancien relevé mélange des vols de plusieurs années : on sait seulement que le changement est postérieur au premier.' });
  if (departement && EN_RETARD.includes(String(departement)) && da && jour(da[1]) >= jour(LIMITE_RETARD)) raisons.push({ code: 'couche-en-retard', texte: 'Dans ce département, le relevé servi en ligne est souvent plus vieux que sa fiche ne le dit : la date de l’ancien relevé n’est pas sûre.' });
  if (edition && edition.meme === false) raisons.push({ code: 'edition', texte: 'L’ancien relevé servi ici n’est pas celui que décrit sa fiche : sa date est inconnue.' });
  if (ok && meme / ok > 0.5) raisons.push({ code: 'meme-surface', texte: 'Les deux relevés sont presque identiques au centimètre près : c’est sans doute le même.' });
  if (vides / N > 0.5) raisons.push({ code: 'vide', texte: 'Un des deux relevés n’existe pas ici.' });
  if (ok && pas / ok > 0.5) raisons.push({ code: 'sans-lidar', texte: 'L’ancien relevé n’a pas été fait au laser : il est trop peu précis pour être comparé.' });
  return { ok: !raisons.length, raisons, avertissements, parts: { vides: vides / N, sansLidar: ok ? pas / ok : 1, loin: ok ? loin / ok : 1, identiques: ok ? meme / ok : 0 } };
}

// ---------------------------------------------------------------- incertitude de base (dispersion observée sur les lieux de réglage)
export const PENTES = [0.1, 0.25, 0.45, 0.7, 1.0];           // bornes de pente (hauteur / longueur)
export const RANGS = [0, 1, 2, 4, 7, 12];                    // bornes hautes du rang de distance
export const SIGMA = [                                        // en mètres, [rang][pente] : seize fenêtres de Savoie, 2,5 millions de mailles
  [0.05, 0.07, 0.10, 0.145, 0.21, 0.33], [0.07, 0.12, 0.16, 0.21, 0.28, 0.46], [0.14, 0.19, 0.25, 0.30, 0.39, 0.75],
  [0.16, 0.235, 0.33, 0.38, 0.50, 1.6], [0.16, 0.30, 0.45, 0.50, 0.90, 2.8], [0.20, 0.40, 0.60, 0.95, 2.0, 3.8]];
const classe = (v, bornes) => { let k = 0; while (k < bornes.length && v > bornes[k]) k++; return k; };

/** Pente (hauteur / longueur) sur 4 m, et son sens (vers le bas), calculés sur le relevé récent. */
export function pentes(z, n, m) {
  const p = new Float32Array(n * m), gx = new Float32Array(n * m), gy = new Float32Array(n * m);
  for (let l = 0; l < m; l++) for (let c = 0; c < n; c++) {
    const a = Math.max(0, c - 2), b = Math.min(n - 1, c + 2), h = Math.max(0, l - 2), k = Math.min(m - 1, l + 2), i = l * n + c;
    gx[i] = (z[l * n + b] - z[l * n + a]) / (b - a); gy[i] = (z[h * n + c] - z[k * n + c]) / (k - h); p[i] = Math.hypot(gx[i], gy[i]);
  }
  return { p, gx, gy };
}
function somme(t, n, m) { // table des sommes, bords compris
  const s = new Float64Array((n + 1) * (m + 1));
  for (let l = 0; l < m; l++) { let r = 0; for (let c = 0; c < n; c++) { r += t[l * n + c]; s[(l + 1) * (n + 1) + c + 1] = s[l * (n + 1) + c + 1] + r; } }
  return s;
}
const carre = (s, n, m, l, c, r) => { const a = Math.max(0, l - r), b = Math.min(m, l + r + 1), g = Math.max(0, c - r), d = Math.min(n, c + r + 1), w = n + 1; return s[b * w + d] - s[a * w + d] - s[b * w + g] + s[a * w + g]; };

/**
 * L'écart entre les deux relevés, son incertitude locale et les zones qui la dépassent.
 * entree : {n, m, x0, y0, avant, apres, distance?, lidar?, stable?, exclu?, arbres?, dates?, departement?, edition?}
 *   stable : 1 sur les routes et parkings (surfaces qui ne devraient pas bouger) ; exclu : 1 là où l'on ne compare pas (eau).
 *   arbres : masque de masqueArbres. Sans lui, la confiance des zones reste inconnue (null) ; les zones sont les mêmes.
 */
export function ecart(entree, reglages = {}) {
  const R = { ...REGLAGES, ...reglages }, { n, m, x0, y0, avant, apres, distance, lidar, stable, exclu } = entree, N = n * m;
  const refus = comparable(entree); if (!refus.ok && !R.force) return { refus, zones: [] };
  const e = new Float32Array(N), bon = new Uint8Array(N), { p, gx, gy } = pentes(apres, n, m);
  for (let i = 0; i < N; i++) {
    const ok = avant[i] > -90 && apres[i] > -90 && !(exclu && exclu[i]) && !(lidar && !lidar[i]) && !(distance && distance[i] > R.pasPlafond);
    bon[i] = ok ? 1 : 0; e[i] = ok ? apres[i] - avant[i] : 0;
  }
  // 1. décalage d'ensemble en hauteur : routes et parkings, sinon terrain plat, sinon tout
  const choix = [['routes et parkings', i => stable && stable[i] && (!distance || distance[i] <= 1)], ['terrain plat', i => p[i] < 0.15 && (!distance || distance[i] <= 1)], ['toute la fenêtre', () => true]];
  let decalage = { valeur: 0, dispersion: NaN, surface: 0, sur: 'aucune surface' };
  for (const [sur, test] of choix) {
    const t = []; for (let i = 0; i < N; i++) if (bon[i] && test(i)) t.push(e[i]);
    if (t.length >= 300) { const [v, d] = dispersion(t); decalage = { valeur: v, dispersion: d, surface: t.length, sur }; break; }
  }
  for (let i = 0; i < N; i++) if (bon[i]) e[i] -= decalage.valeur;
  // 2. incertitude locale : dispersion attendue (pente, distance au point mesuré), agrandie là où les relevés s'accordent mal
  const s = new Float32Array(N), pas = 10, nb = Math.ceil(n / pas), mb = Math.ceil(m / pas), facteur = new Float32Array(nb * mb).fill(1);
  for (let i = 0; i < N; i++) s[i] = SIGMA[distance ? classe(distance[i], RANGS.slice(0, -1)) : 2][classe(p[i], PENTES)];
  const w = R.fenetreLocale;
  for (let bl = 0; bl < mb; bl++) for (let bc = 0; bc < nb; bc++) {
    const t = []; const l0 = bl * pas + pas / 2, c0 = bc * pas + pas / 2;
    for (let l = Math.max(0, l0 - w); l < Math.min(m, l0 + w); l += 3) for (let c = Math.max(0, c0 - w); c < Math.min(n, c0 + w); c += 3) { const i = l * n + c; if (bon[i]) t.push(Math.abs(e[i]) / s[i]); }
    if (t.length > 50) { const u = Float64Array.from(t).sort(); facteur[bl * nb + bc] = Math.max(1, u[Math.floor(R.quantile * (u.length - 1))] / 0.5244); } // 40 % : un grand glissement ne se cache pas lui-même
  }
  for (let l = 0; l < m; l++) for (let c = 0; c < n; c++) s[l * n + c] *= facteur[Math.min(mb - 1, l / pas | 0) * nb + Math.min(nb - 1, c / pas | 0)];
  // 3. écart moyen sur 5 m × 5 m de mailles mesurées, comparé à l'incertitude
  const eb = new Float32Array(N), sb = new Float32Array(N); for (let i = 0; i < N; i++) { eb[i] = bon[i] ? e[i] : 0; sb[i] = bon[i] ? s[i] : 0; }
  const ga = grain(avant, n, m), gb = grain(apres, n, m), ecartees = [];
  const Se = somme(eb, n, m), Ss = somme(sb, n, m), Sn = somme(bon, n, m), signe = new Int8Array(N), lisse = new Float32Array(N);
  for (let l = 0; l < m; l++) for (let c = 0; c < n; c++) {
    const k = carre(Sn, n, m, l, c, 2); if (k < 8) continue; const v = carre(Se, n, m, l, c, 2) / k, u = carre(Ss, n, m, l, c, 2) / k, i = l * n + c; lisse[i] = v;
    if (Math.abs(v) > R.k * u && Math.abs(v) > R.seuil) signe[i] = v > 0 ? 1 : -1;
  }
  // 4. les bandes de moins de 3 m de large (bords de fossé, pieds de mur) sont retirées, puis on regroupe d'un seul tenant
  const coeur = new Int8Array(N);
  for (let l = 1; l < m - 1; l++) for (let c = 1; c < n - 1; c++) { const v = signe[l * n + c]; if (!v) continue; let k = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (signe[(l + a) * n + c + b] === v) k++; if (k === 9) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) coeur[(l + a) * n + c + b] = v; }
  const num = new Int32Array(N), zones = [], pile = new Int32Array(N); let numero = 0;
  for (let i0 = 0; i0 < N; i0++) {
    if (!coeur[i0] || num[i0]) continue; const v = coeur[i0]; let h = 0; pile[h++] = i0; num[i0] = ++numero; const mailles = [];
    while (h) { const i = pile[--h], l = i / n | 0, c = i % n; mailles.push(i); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const L = l + a, C = c + b; if (L < 0 || C < 0 || L >= m || C >= n) continue; const j = L * n + C; if (coeur[j] === v && !num[j]) { num[j] = numero; pile[h++] = j; } } }
    if (mailles.length < R.surface) continue;
    const z = decrit(mailles, v, numero, { n, m, x0, y0, e, s, bon, p, gx, gy, num, signe, apres, distance, ga, gb, R, arbres: entree.arbres }); if (z.motif) ecartees.push(z); else zones.push(z);
  }
  associe(zones);
  let mesurees = 0; for (let i = 0; i < N; i++) mesurees += bon[i];
  return { refus, decalage, zones, ecartees, surface: N, mesuree: mesurees, champs: { ecart: e, incertitude: s, mesure: bon, lisse } };
}

/** Grain du relief : écart de chaque maille à la moyenne des 5 m × 5 m qui l'entourent. */
function grain(z, n, m) {
  const t = new Float64Array(n * m), u = new Uint8Array(n * m), g = new Float32Array(n * m); let z0 = 0; for (let i = 0; i < n * m && !z0; i++) if (z[i] > -90) z0 = z[i];
  for (let i = 0; i < n * m; i++) if (z[i] > -90) { t[i] = z[i] - z0; u[i] = 1; } const S = somme(t, n, m), U = somme(u, n, m);
  for (let l = 0; l < m; l++) for (let c = 0; c < n; c++) { const i = l * n + c; if (u[i]) g[i] = Math.abs(t[i] - carre(S, n, m, l, c, 2) / carre(U, n, m, l, c, 2)); }
  return g;
}

/** Mesures d'une zone d'un seul tenant. « motif » dit pourquoi elle est écartée, s'il y a lieu. */
function decrit(mailles, v, numero, g) {
  const { n, m, x0, y0, e, s, bon, p, gx, gy, num, apres, R } = g; let k = 0, se = 0, ss = 0, sp = 0, sx = 0, sy = 0, sgx = 0, sgy = 0, max = 0, vol = 0, sur = 0, bord = false, alt = 0; const val = [];
  for (const i of mailles) { const l = i / n | 0, c = i % n; sx += c; sy += l; sp += p[i]; sgx += gx[i]; sgy += gy[i]; alt += apres[i]; if (l === 0 || c === 0 || l === m - 1 || c === n - 1) bord = true; if (bon[i]) { k++; se += e[i]; ss += s[i]; val.push(e[i]); if (!g.distance || g.distance[i] <= 1) sur++; } }
  const A = mailles.length; let motif = sp / A > R.penteMax ? 'falaise' : sur < R.partMesuree * A ? 'sans point au sol avant' : null;
  const moyenne = se / k, sigma = ss / k; vol = moyenne * A;
  val.sort((a, b) => a - b); max = v > 0 ? val[Math.floor(.95 * (k - 1))] : val[Math.ceil(.05 * (k - 1))];
  // pourtour : mailles mesurées entre 3 et 12 m de la zone, hors de toute zone
  let cmin = n, cmax = 0, lmin = m, lmax = 0; for (const i of mailles) { const l = i / n | 0, c = i % n; if (c < cmin) cmin = c; if (c > cmax) cmax = c; if (l < lmin) lmin = l; if (l > lmax) lmax = l; }
  const P = 12, w = cmax - cmin + 1 + 2 * P, hh = lmax - lmin + 1 + 2 * P, d = new Uint8Array(w * hh).fill(99); let front = [];
  for (const i of mailles) { const q = ((i / n | 0) - lmin + P) * w + (i % n) - cmin + P; d[q] = 0; front.push(q); }
  const autour = [];
  for (let r = 1; r <= P; r++) { const suite = []; for (const q of front) { const a = q / w | 0, b = q % w; for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const L = a + da, C = b + db; if (L < 0 || C < 0 || L >= hh || C >= w) continue; const j = L * w + C; if (d[j] !== 99) continue; d[j] = r; suite.push(j); if (r >= 3) { const l = L + lmin - P, c = C + cmin - P; if (l >= 0 && c >= 0 && l < m && c < n && bon[l * n + c] && !g.signe[l * n + c]) autour.push(e[l * n + c]); } } } front = suite; }
  const fond = autour.length >= 20 ? mediane(Float64Array.from(autour)) : 0;
  if (!motif && Math.abs(moyenne - fond) < R.contraste) motif = 'pourtour décalé aussi';
  const nettete = Math.abs(moyenne - fond) / (sigma * Math.sqrt(Math.min(1, 50 / A))); // les erreurs se tiennent par taches d'environ 50 m²
  if (!motif && nettete < R.nettete) motif = 'pas assez net';
  const med = t => mediane(Float64Array.from(mailles, i => t[i])), rapport = med(g.ga) / Math.max(1e-3, med(g.gb));
  if (!motif && v < 0 && rapport >= R.grain) motif = 'végétation basse probable avant';
  const pente = sp / A, ug = Math.sqrt(R.systematique ** 2 + sigma ** 2 * Math.min(1, 25 / A)); // erreurs liées entre elles sur 5 m
  let sous = null, confiance = null; if (g.arbres) { let u = 0, q = 0; for (const i of mailles) if (g.arbres[i] === 1) u++; else if (g.arbres[i]) q++; if (u / A >= SOUS_ARBRES) confiance = 'faible'; else if ((u + q) / A < SOUS_ARBRES) confiance = 'bonne'; if (q === 0 || confiance) sous = u / A; } // hauteurs manquantes : on ne conclut que si elles n'y changent rien
  return { numero, motif, sens: v > 0 ? 'gain' : 'perte', surface: A, hauteur: moyenne, hauteurMax: max, incertitude: ug, incertitudeLocale: sigma, pourtour: fond, volume: vol, volumeIncertitude: ug * A,
    pente, versBas: [-sgx / A, -sgy / A], centre: [x0 + sx / A, y0 + m - 1 - sy / A], altitude: alt / A, partMesuree: sur / A, nettete, grainAvantApres: rapport, sousArbres: sous, confiance, coupee: bord, contour: contour(mailles, numero, g) };
}

/** Contour extérieur et trous d'une zone, en Lambert 93, simplifiés à 0,7 m. */
function contour(mailles, numero, { n, m, x0, y0, num }) {
  const dedans = (l, c) => l >= 0 && c >= 0 && l < m && c < n && num[l * n + c] === numero, suite = new Map(), cle = (l, c) => l * (n + 1) + c;
  const ajoute = (a, b) => { const t = suite.get(a); if (t) t.push(b); else suite.set(a, [b]); };
  for (const i of mailles) { const l = i / n | 0, c = i % n; // arêtes orientées, la zone à main gauche dans le repère de la carte
    if (!dedans(l - 1, c)) ajoute(cle(l, c + 1), cle(l, c)); if (!dedans(l + 1, c)) ajoute(cle(l + 1, c), cle(l + 1, c + 1));
    if (!dedans(l, c - 1)) ajoute(cle(l, c), cle(l + 1, c)); if (!dedans(l, c + 1)) ajoute(cle(l + 1, c + 1), cle(l, c + 1)); }
  const anneaux = [];
  while (suite.size) { const debut = suite.keys().next().value; let q = debut; const a = [];
    do { a.push(q); const t = suite.get(q), z = t.pop(); if (!t.length) suite.delete(q); q = z; } while (q !== debut && suite.has(q)); a.push(debut);
    anneaux.push(simplifie(a.map(k => [x0 - .5 + k % (n + 1), y0 + m - .5 - (k / (n + 1) | 0)]), 0.7)); }
  const aire = a => { let s = 0; for (let i = 0; i + 1 < a.length; i++) s += a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1]; return s / 2; };
  return anneaux.filter(a => a.length >= 4).sort((a, b) => Math.abs(aire(b)) - Math.abs(aire(a)));
}
function simplifie(a, tol) { // Douglas et Peucker sur un anneau fermé, coupé au point le plus loin du départ
  if (a.length < 5) return a; let loin = 0, d = 0; a.forEach((p, i) => { const h = Math.hypot(p[0] - a[0][0], p[1] - a[0][1]); if (h > d) { d = h; loin = i; } });
  const garde = new Uint8Array(a.length); garde[0] = garde[loin] = garde[a.length - 1] = 1; const pile = [[0, loin], [loin, a.length - 1]];
  while (pile.length) { const [i, j] = pile.pop(); let q = -1, h = tol; const dx = a[j][0] - a[i][0], dy = a[j][1] - a[i][1], L = Math.hypot(dx, dy) || 1e-9; for (let k = i + 1; k < j; k++) { const v = Math.abs((a[k][0] - a[i][0]) * dy - (a[k][1] - a[i][1]) * dx) / L; if (v > h) { h = v; q = k; } } if (q > 0) { garde[q] = 1; pile.push([i, q], [q, j]); } }
  return a.filter((_, i) => garde[i]);
}
/** Une perte avec un gain plus bas, à moins de 80 m et dans le sens de la pente : c'est la forme d'un glissement. On note le lien, on n'affirme rien. */
function associe(zones) {
  for (const a of zones) { if (a.sens !== 'perte' || a.pente < 0.15) continue; let mieux = null;
    for (const b of zones) { if (b.sens !== 'gain' || b.altitude > a.altitude - 1) continue; const dx = b.centre[0] - a.centre[0], dy = b.centre[1] - a.centre[1], d = Math.hypot(dx, dy), L = Math.hypot(...a.versBas) || 1e-9, cos = (dx * a.versBas[0] + dy * a.versBas[1]) / (d * L); if (d <= 80 + Math.sqrt(a.surface + b.surface) / 2 && cos > 0.7 && (!mieux || d < mieux.d)) mieux = { d, numero: b.numero }; }
    if (mieux) a.gainPlusBas = mieux.numero; }
}

// ---------------------------------------------------------------- témoins autour d'une zone (BD TOPO, registre parcellaire)
const lignesDe = g => g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' || g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];
const polygonesDe = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
function pointSegment(px, py, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / q)); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); }
/** Un point est-il dans un polygone (anneaux, règle pair-impair) ? */
export function dedans(p, anneaux) { let d = false; for (const a of anneaux) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > p[1]) !== (a[j][1] > p[1]) && p[0] < (a[j][0] - a[i][0]) * (p[1] - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; }
/** Distance (m) entre le contour d'une zone et un objet de la carte ; 0 s'ils se touchent ou se recouvrent. */
export function distanceZone(zone, geom) {
  const A = zone.contour[0]; let d = Infinity;
  for (const L of lignesDe(geom)) { for (let i = 0; i < L.length; i++) { if (dedans(L[i], zone.contour)) return 0; if (i + 1 < L.length) for (const p of A) d = Math.min(d, pointSegment(p[0], p[1], L[i], L[i + 1])); for (let j = 0; j + 1 < A.length; j++) d = Math.min(d, pointSegment(L[i][0], L[i][1], A[j], A[j + 1])); } }
  for (const P of polygonesDe(geom)) if (A.some(p => dedans(p, P))) return 0;
  return d;
}
const partDans = (zone, geom) => { const P = polygonesDe(geom), A = zone.contour[0], pts = [zone.centre, ...A.filter((_, i) => i % Math.ceil(A.length / 24) === 0)]; return pts.filter(p => P.some(q => dedans(p, q))).length / pts.length; };
/**
 * Ce que la carte dit autour d'une zone. Le classement range, il n'affirme pas : « mouvement du sol » n'est jamais écrit.
 * topo : listes d'objets {p: propriétés, g: géométrie en Lambert 93} par couche BD TOPO, plus « parcelles » (registre parcellaire).
 * dates : {avant:[début, fin]} pour reconnaître les bâtiments entrés dans la carte après l'ancien relevé.
 */
export function temoins(zone, topo, dates) {
  const plusPres = (liste, test = () => true) => { let m = null; for (const o of liste || []) { if (!test(o)) continue; const d = distanceZone(zone, o.g); if (!m || d < m.d) m = { d, o }; } return m; };
  const apres = dates && dates.avant ? jour(dates.avant[1]) : NaN, indices = [];
  const route = plusPres(topo.troncon_de_route, o => +o.p.position_par_rapport_au_sol === 0 || o.p.position_par_rapport_au_sol == null), carrossable = plusPres(topo.troncon_de_route, o => /^(Route|Rond|Bretelle|Type auto)/.test(o.p.nature));
  const nom = o => o.p.cpx_numero || o.p.nom_collaboratif_gauche || (/^(Sentier|Chemin|Escalier)/.test(o.p.nature) ? 'chemin sans nom' : 'route sans nom');
  const bati = plusPres(topo.batiment), eau = plusPres([...(topo.surface_hydrographique || []), ...(topo.troncon_hydrographique || []), ...(topo.plan_d_eau || [])]);
  const carriere = (topo.zone_d_activite_ou_d_interet || []).find(o => /arri[eè]re/.test((o.p.nature || '') + (o.p.nature_detaillee || '')) && partDans(zone, o.g) > .3), champ = (topo.parcelles || []).map(o => ({ o, v: partDans(zone, o.g) })).filter(x => x.v > .6)[0];
  const neuf = (topo.batiment || []).find(o => Math.max(jour(o.p.date_creation) || 0, jour(o.p.date_d_apparition) || 0) > apres && distanceZone(zone, o.g) <= 10);
  if (carriere) indices.push({ code: 'carriere', texte: 'Dans une carrière.' });
  if (eau && eau.d <= 5) indices.push({ code: 'eau', texte: 'Au bord de l’eau ou dans un lit de rivière.' });
  if (neuf) indices.push({ code: 'bati-neuf', texte: 'À côté d’un bâtiment entré dans la carte après l’ancien relevé.' }); else if (bati && bati.d <= 5) indices.push({ code: 'bati', texte: 'Contre un bâtiment.' });
  if (champ) indices.push({ code: 'champ', texte: 'Dans une parcelle agricole déclarée.' });
  if (carrossable && carrossable.d <= 10) indices.push({ code: 'route', texte: 'Au bord d’une route.' });
  const a = c => indices.some(i => i.code === c), classe = a('carriere') ? 'carriere' : a('bati-neuf') || a('bati') ? 'construction' : a('eau') ? 'eau' : a('champ') && zone.pente < .2 && Math.abs(zone.hauteur) < 1 ? 'champ' : a('route') ? 'route' : 'reste';
  return { classe, indices, route: carrossable && { nom: nom(carrossable.o), nature: carrossable.o.p.nature, distance: carrossable.d, largeur: +carrossable.o.p.largeur_de_chaussee || null }, chemin: route && (!carrossable || route.d < carrossable.d) ? { nom: nom(route.o), distance: route.d } : null, batiment: bati && bati.d, eau: eau && eau.d };
}
