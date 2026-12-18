// Carte « Je valorise mon domaine public » : géométrie plane, sans bibliothèque ni réseau ni DOM (essayée sous Node).
// Tout se calcule dans une projection locale en mètres centrée sur la commune (équirectangulaire : à l'échelle d'une
// commune, l'écart d'aire est inférieur à 0,1 %). Les objets lus en GeoJSON (WGS84, longitude puis latitude) sont
// convertis une fois ; Leaflet garde les coordonnées d'origine pour l'affichage.

const R = 6371008.8;
const RAD = Math.PI / 180;

/** Projection locale : { versMetres([lon, lat]) → [x, y], versDegres([x, y]) → [lon, lat] }. */
export function projectionLocale(lon0, lat0) {
  const kx = R * Math.cos(lat0 * RAD) * RAD, ky = R * RAD;
  return {
    lon0, lat0,
    versMetres: c => [(c[0] - lon0) * kx, (c[1] - lat0) * ky],
    versDegres: p => [p[0] / kx + lon0, p[1] / ky + lat0],
  };
}

/** Anneaux d'une géométrie (Polygon ou MultiPolygon) : liste de polygones, chacun liste d'anneaux [[x, y], …]. */
export function polygonesDe(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}
/** Lignes d'une géométrie (LineString ou MultiLineString). */
export function lignesDe(geom) {
  if (!geom) return [];
  if (geom.type === 'LineString') return [geom.coordinates];
  if (geom.type === 'MultiLineString') return geom.coordinates;
  return [];
}

export const projeterAnneaux = (polys, proj) => polys.map(p => p.map(a => a.map(c => proj.versMetres(c))));

function aireAnneau(a) {
  let s = 0;
  for (let i = 0, n = a.length, j = n - 1; i < n; j = i++) s += (a[j][0] + a[i][0]) * (a[j][1] - a[i][1]);
  return s / 2;
}
/** Aire en m² de polygones projetés (premier anneau = extérieur, les suivants = trous). */
export function aire(polys) {
  let s = 0;
  for (const p of polys) p.forEach((a, k) => { s += k === 0 ? Math.abs(aireAnneau(a)) : -Math.abs(aireAnneau(a)); });
  return Math.max(0, s);
}

export function boite(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const a of p) for (const [x, y] of a) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/** Point dans des polygones (règle pair-impair sur tous les anneaux). */
export function dansPolygones(x, y, polys) {
  let dedans = false;
  for (const p of polys) for (const a of p) {
    for (let i = 0, n = a.length, j = n - 1; i < n; j = i++) {
      const yi = a[i][1], yj = a[j][1];
      if ((yi > y) !== (yj > y) && x < (a[j][0] - a[i][0]) * (y - yi) / (yj - yi) + a[i][0]) dedans = !dedans;
    }
  }
  return dedans;
}

/**
 * Polygone à grand nombre de sommets (contour d'une commune) : arêtes rangées par bandes horizontales, pour un test
 * « point dans » en temps presque constant.
 */
export function indexPolygone(polys, hauteurBande = 50) {
  const [x0, y0, x1, y1] = boite(polys);
  const nb = Math.max(1, Math.ceil((y1 - y0) / hauteurBande));
  const bandes = Array.from({ length: nb }, () => []);
  for (const p of polys) for (const a of p) for (let i = 0, n = a.length, j = n - 1; i < n; j = i++) {
    const ya = Math.min(a[i][1], a[j][1]), yb = Math.max(a[i][1], a[j][1]);
    const b0 = Math.max(0, Math.floor((ya - y0) / hauteurBande)), b1 = Math.min(nb - 1, Math.floor((yb - y0) / hauteurBande));
    for (let b = b0; b <= b1; b++) bandes[b].push([a[j][0], a[j][1], a[i][0], a[i][1]]);
  }
  return {
    boite: [x0, y0, x1, y1],
    contient(x, y) {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      const b = Math.min(nb - 1, Math.floor((y - y0) / hauteurBande));
      let dedans = false;
      for (const [xj, yj, xi, yi] of bandes[b]) {
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
      }
      return dedans;
    },
  };
}

/** Grille d'objets par boîte englobante : candidats(x, y) → identifiants dont la boîte couvre la cellule. */
export function grilleBoites(boites, cellule = 100) {
  const g = new Map();
  const cle = (i, j) => i * 1000003 + j;
  boites.forEach((b, id) => {
    if (!b || !Number.isFinite(b[0])) return;
    for (let i = Math.floor(b[0] / cellule); i <= Math.floor(b[2] / cellule); i++)
      for (let j = Math.floor(b[1] / cellule); j <= Math.floor(b[3] / cellule); j++) {
        const k = cle(i, j); let l = g.get(k); if (!l) g.set(k, l = []); l.push(id);
      }
  });
  return { candidats: (x, y) => g.get(cle(Math.floor(x / cellule), Math.floor(y / cellule))) || [] };
}

/** Distance au carré d'un point à un segment. */
export function distance2Segment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

/**
 * Segments « épais » (axe et demi-largeur) indexés en grille : couvre(x, y) → identifiant du premier objet dont
 * l'emprise (axe ± demi-largeur) contient le point, ou -1.
 */
export function indexEmprises(objets, cellule = 40) {
  // objets : [{ id, lignes: [[[x, y], …]], demiLargeur }]
  const g = new Map();
  const cle = (i, j) => i * 1000003 + j;
  const segs = [];
  for (const o of objets) for (const l of o.lignes) for (let k = 1; k < l.length; k++) {
    const [ax, ay] = l[k - 1], [bx, by] = l[k], h = o.demiLargeur;
    const s = segs.push([ax, ay, bx, by, h * h, o.id]) - 1;
    for (let i = Math.floor((Math.min(ax, bx) - h) / cellule); i <= Math.floor((Math.max(ax, bx) + h) / cellule); i++)
      for (let j = Math.floor((Math.min(ay, by) - h) / cellule); j <= Math.floor((Math.max(ay, by) + h) / cellule); j++) {
        const c = cle(i, j); let t = g.get(c); if (!t) g.set(c, t = []); t.push(s);
      }
  }
  return {
    nbSegments: segs.length,
    couvre(x, y) {
      const t = g.get(cle(Math.floor(x / cellule), Math.floor(y / cellule)));
      if (!t) return -1;
      for (const s of t) { const z = segs[s]; if (distance2Segment(x, y, z[0], z[1], z[2], z[3]) <= z[4]) return z[5]; }
      return -1;
    },
  };
}

/**
 * Échantillonne l'intérieur de polygones projetés sur une grille régulière d'environ `cible` points (pas borné entre
 * pasMin et pasMax mètres). Appelle visiter(x, y) pour chaque point intérieur ; renvoie { n, pas } (n points vus).
 * Balayage ligne par ligne (intersections des arêtes avec chaque ligne, règle pair-impair) : le coût suit le nombre de
 * points intérieurs, pas la boîte englobante (une bande de route en diagonale a une boîte 50 fois plus grande qu'elle).
 */
export function echantillonner(polys, visiter, { cible = 900, pasMin = 1, pasMax = 25, surface = null } = {}) {
  const s = surface ?? aire(polys);
  const pas = Math.min(pasMax, Math.max(pasMin, Math.sqrt(Math.max(s, 1) / cible)));
  const [x0, y0, , y1] = boite(polys);
  const aretes = [];
  for (const p of polys) for (const a of p) for (let i = 0, n = a.length, j = n - 1; i < n; j = i++) {
    if (a[i][1] !== a[j][1]) aretes.push([a[j][0], a[j][1], a[i][0], a[i][1]]);
  }
  aretes.sort((u, v) => Math.min(u[1], u[3]) - Math.min(v[1], v[3]));
  let n = 0, debut = 0;
  const actives = [];
  const xs = [];
  for (let y = y0 + pas / 2; y < y1; y += pas) {
    while (debut < aretes.length && Math.min(aretes[debut][1], aretes[debut][3]) <= y) actives.push(aretes[debut++]);
    xs.length = 0;
    for (let k = actives.length - 1; k >= 0; k--) {
      const [xa, ya, xb, yb] = actives[k];
      if (Math.max(ya, yb) <= y) { actives[k] = actives[actives.length - 1]; actives.pop(); continue; }
      if ((ya > y) !== (yb > y)) xs.push(xa + (y - ya) * (xb - xa) / (yb - ya));
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // points de la grille (x0 + pas/2 + i·pas) compris dans [xs[k], xs[k+1]]
      let i = Math.ceil((xs[k] - x0 - pas / 2) / pas);
      for (let x = x0 + pas / 2 + i * pas; x < xs[k + 1]; x += pas) { n++; visiter(x, y); }
    }
  }
  return { n, pas };
}

/** Points le long de lignes projetées, au pas donné (milieu de chaque pas) : visiter(x, y, longueurDuPas). */
export function parcourirLignes(lignes, pas, visiter) {
  let total = 0;
  for (const l of lignes) for (let k = 1; k < l.length; k++) {
    const [ax, ay] = l[k - 1], [bx, by] = l[k];
    const d = Math.hypot(bx - ax, by - ay);
    if (!d) continue;
    total += d;
    const n = Math.max(1, Math.round(d / pas)), lp = d / n;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; visiter(ax + t * (bx - ax), ay + t * (by - ay), lp); }
  }
  return total;
}

/** Point représentatif d'une ligne (au milieu de sa longueur), en coordonnées d'origine. */
export function milieuLigne(lignes) {
  let tot = 0;
  for (const l of lignes) for (let k = 1; k < l.length; k++) tot += Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]);
  let reste = tot / 2;
  for (const l of lignes) for (let k = 1; k < l.length; k++) {
    const d = Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]);
    if (reste <= d && d > 0) { const t = reste / d; return [l[k - 1][0] + t * (l[k][0] - l[k - 1][0]), l[k - 1][1] + t * (l[k][1] - l[k - 1][1])]; }
    reste -= d;
  }
  return lignes[0]?.[0] || null;
}

/** Un point intérieur d'un polygone projeté (centre de la boîte s'il est dedans, sinon le premier point d'échantillon). */
export function pointInterieur(polys) {
  const [x0, y0, x1, y1] = boite(polys);
  const c = [(x0 + x1) / 2, (y0 + y1) / 2];
  if (dansPolygones(c[0], c[1], polys)) return c;
  let p = null;
  echantillonner(polys, (x, y) => { if (!p) p = [x, y]; }, { cible: 400, pasMin: 0.5, pasMax: 50 });
  return p || c;
}
