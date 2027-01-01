// Maquette « Rédiger et publier un arrêté de voirie » : placement d'un arrêté de l'État sur le réseau à PR, et son
// plan de situation (18/12/2026). Pur (aucun accès au DOM ni au réseau) : la page lui passe le référentiel chargé
// (donnees/reseau-pr/<dép>.json, un fichier par département, faits par outils/reseau_pr.py d'après la BD TOPO de
// l'IGN, source DGITM).
//
// Méthode : celle de `rattacher.py` (dépôt patrimoine-territorial, relevé des arrêtés du réseau), portée telle quelle.
// Dans une section, l'abscisse d'un PR est sa distance en mètres depuis l'origine de la section : « PR n + d » est à
// abscisse(PR n) + d le long de la ligne. Deux pièges traités comme là-bas : lignes numérisées à l'envers (retournées
// d'après la position des PR) ; sections coupées à la limite du département alors que l'abscisse se compte depuis
// l'origine nationale (calage : chaque PR est projeté sur la ligne, l'abscisse est interpolée vers la mesure
// géométrique). Chaussée : section unique « U » si elle porte les deux PR ; sinon PR croissants → côté « D »,
// décroissants → côté « G » ; « les deux sens » → les deux côtés ; un seul PR → un point.

const R = 6371000, rad = x => x * Math.PI / 180;
export function dist(a, b) {
  const lat = rad((a[1] + b[1]) / 2);
  return Math.hypot(rad(b[0] - a[0]) * Math.cos(lat) * R, rad(b[1] - a[1]) * R);
}
const cumul = c => c.reduce((l, p, i) => (l.push(i ? l[i - 1] + dist(c[i - 1], p) : 0), l), []);
function projeter(c, cum, pt) {
  let meil = Infinity, mesure = 0;
  const kx = Math.cos(rad(pt[1]));
  for (let i = 1; i < c.length; i++) {
    const [a, b] = [c[i - 1], c[i]];
    const dx = (b[0] - a[0]) * kx, dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const u = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((pt[0] - a[0]) * kx * dx + (pt[1] - a[1]) * dy) / L2));
    const q = [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])];
    const d = dist(q, pt);
    if (d < meil) { meil = d; mesure = cum[i - 1] + u * (cum[i] - cum[i - 1]); }
  }
  return [mesure, meil];
}

// « A 7 », « a7 » → « A7 » ; « RN 113 », « N 113 », « RN113 » → « N113 ».
export const normaliserRoute = r => String(r || '').toUpperCase().replace(/\s+/g, '').replace(/^RN(?=\d)/, 'N');
// « 12+500 » → [12, 500] ; « 12 » → [12, 0] ; sinon null.
export function lirePR(t) {
  const m = /^\s*(\d{1,4})\s*(?:\+\s*(\d{1,4}))?\s*$/.exec(String(t ?? ''));
  return m ? [Number(m[1]), Number(m[2] || 0)] : null;
}
export const PRTexte = ([n, d]) => `${n}+${String(d).padStart(3, '0')}`;

export class Reseau {
  constructor(ref) {
    this.sections = new Map();
    for (const x of ref?.sections || []) {
      const c = x.c.map(p => [...p]);
      const s = { id: x.id, route: normaliserRoute(x.route), cote: x.cote, coords: c, cum: cumul(c), pr: new Map(), pts: [] };
      for (const [n, absc, cote, lon, lat] of x.pr || []) {
        if (!s.pr.has(n) || cote === s.cote) s.pr.set(n, absc);
        s.pts.push([absc, [lon, lat]]);
      }
      s.pts.sort((a, b) => a[0] - b[0] || a[1][0] - b[1][0] || a[1][1] - b[1][1]);  // comme sorted() en Python
      // orientation d'après le premier et le dernier PR
      if (s.pts.length >= 2) {
        const p = s.pts[0][1], d = s.pts[s.pts.length - 1][1];
        if (dist(p, c[c.length - 1]) + dist(d, c[0]) < dist(p, c[0]) + dist(d, c[c.length - 1])) { c.reverse(); s.cum = cumul(c); }
      }
      // calage : abscisse → mesure géométrique, table croissante
      s.calage = [];
      for (const [absc, pt] of s.pts) {
        const [g, ecart] = projeter(s.coords, s.cum, pt);
        if (ecart < 60 && (!s.calage.length || g > s.calage[s.calage.length - 1][1])) s.calage.push([absc, g]);
      }
      if (s.pr.size && !s.pr.has(0) && Math.min(...s.pr.keys()) === 1) s.pr.set(0, 0);
      this.sections.set(s.id, s);
    }
    this.routes = new Set([...this.sections.values()].map(s => s.route));
  }
  mesure(s, pr, d) {
    if (!s.pr.has(pr)) return null;
    const a = s.pr.get(pr) + d, t = s.calage;
    if (!t.length) return a;
    // un seul PR calé : translation (l'abscisse peut partir de l'origine de la route, la section non) ; comme
    // rattacher.py dans sa version du 18/12/2026
    if (t.length === 1) return t[0][1] + (a - t[0][0]);
    if (a <= t[0][0]) return t[0][1] - (t[0][0] - a);
    for (let i = 1; i < t.length; i++) if (a <= t[i][0]) { const [a0, g0] = t[i - 1], [a1, g1] = t[i]; return g0 + (a - a0) * (g1 - g0) / ((a1 - a0) || 1); }
    return t[t.length - 1][1] + (a - t[t.length - 1][0]);
  }
  point(s, m) {
    const { cum, coords: c } = s;
    m = Math.max(0, Math.min(m, cum[cum.length - 1]));
    for (let i = 1; i < cum.length; i++) if (cum[i] >= m) {
      const u = cum[i] === cum[i - 1] ? 0 : (m - cum[i - 1]) / (cum[i] - cum[i - 1]);
      return [c[i - 1][0] + u * (c[i][0] - c[i - 1][0]), c[i - 1][1] + u * (c[i][1] - c[i - 1][1])];
    }
    return c[c.length - 1];
  }
  troncon(s, m1, m2) {
    const [a, b] = m1 < m2 ? [m1, m2] : [m2, m1];
    return [this.point(s, a), ...s.coords.filter((_, i) => a < s.cum[i] && s.cum[i] < b), this.point(s, b)];
  }
  candidats(route, p1, p2, cotes) {
    return [...this.sections.values()].filter(s => s.route === route && cotes.includes(s.cote) && s.pr.has(p1) && s.pr.has(p2));
  }
  geometrie(s, m1, m2) {
    return Math.abs(m1 - m2) < 1 ? { type: 'Point', coordinates: this.point(s, m1) } : { type: 'LineString', coordinates: this.troncon(s, m1, m2) };
  }
  // Le chemin inverse (déviation de l'État, 18/12/2026) : le PR d'un point d'une route, [pr, d], ou null si la route
  // n'est pas au référentiel chargé ou si le point en est à plus de `max` mètres. Abscisse tirée de la mesure le long
  // de la section par la même table de calage que `mesure` (lue à l'envers), puis le PR le plus proche en amont.
  prDuPoint(route, p, max = 60) {
    route = normaliserRoute(route);
    let mieux = null;
    for (const s of this.sections.values()) {
      if (s.route !== route || !s.pr.size) continue;
      const [g, ecart] = projeter(s.coords, s.cum, p);
      if (ecart > max || (mieux && ecart >= mieux.ecart)) continue;
      const t = s.calage;
      let a = g;
      if (t.length === 1) a = t[0][0] + (g - t[0][1]);
      else if (t.length > 1) {
        if (g <= t[0][1]) a = t[0][0] - (t[0][1] - g);
        else if (g >= t[t.length - 1][1]) a = t[t.length - 1][0] + (g - t[t.length - 1][1]);
        else for (let i = 1; i < t.length; i++) if (g <= t[i][1]) { const [a0, g0] = t[i - 1], [a1, g1] = t[i]; a = a0 + (g - g0) * (a1 - a0) / ((g1 - g0) || 1); break; }
      }
      let n = null;
      for (const [k, x] of s.pr) if (x <= a + 0.5 && (n === null || x > s.pr.get(n))) n = k;
      if (n === null) continue;
      mieux = { ecart, pr: [n, Math.max(0, Math.round(a - s.pr.get(n)))] };
    }
    return mieux ? mieux.pr : null;
  }
  // debut, fin : [pr, d]. Rend { places: [{ section, cote, geom, longueur }], motif }.
  placer(route, debut, fin, deuxSens = false) {
    route = normaliserRoute(route);
    const [[p1, d1], [p2, d2]] = [debut, fin];
    const egal = p1 === p2 && d1 === d2, croissant = p1 < p2 || (p1 === p2 && d1 < d2);
    const voulus = deuxSens ? [['D', 'U'], ['G', 'U']] : egal ? [['U', 'D', 'G']] : croissant ? [['U', 'D']] : [['U', 'G']];
    const res = [], vus = new Set();
    for (const cotes of voulus) {
      const cands = this.candidats(route, p1, p2, cotes).sort((a, b) => (a.cote === cotes[cotes.length - 1] ? 0 : 1) - (b.cote === cotes[cotes.length - 1] ? 0 : 1));
      if (!cands.length || vus.has(cands[0].id)) continue;
      const s = cands[0];
      vus.add(s.id);
      const m1 = this.mesure(s, p1, d1), m2 = this.mesure(s, p2, d2);
      if (m1 === null || m2 === null) continue;
      res.push({ section: s.id, cote: s.cote, geom: this.geometrie(s, m1, m2), longueur: Math.abs(m2 - m1) });
    }
    if (!res.length && !deuxSens) {
      const cands = this.candidats(route, p1, p2, ['U', 'D', 'G']);
      if (cands.length) {
        const s = cands[0], m1 = this.mesure(s, p1, d1), m2 = this.mesure(s, p2, d2);
        return { places: [{ section: s.id, cote: s.cote, geom: this.geometrie(s, m1, m2), longueur: Math.abs(m2 - m1) }], motif: 'placé sur l’autre chaussée' };
      }
    }
    if (!res.length) return { places: [], motif: this.routes.has(route) ? 'PR absent de la section' : 'route absente de la liste des routes à PR' };
    return { places: res, motif: 'placé' };
  }
}

// Le lieu de l'arrêté et ses mesures, placés : section de l'arrêté (route de tête, PR et sens de l'étape 2) et mesures
// à PR de chaque séquence. Rend { arrete: [...], mesures: [...], notes: [texte], pret: bool }.
const DEUX = new Set(['deux', '', undefined]);
const sensDeux = s => DEUX.has(s);
export function placerArrete(reseau, ex) {
  const out = { arrete: [], mesures: [], notes: [], pret: false };
  if (!reseau || !ex) return out;
  const route0 = String(ex.routes?.[0]?.route || '').trim();
  const a = lirePR(ex.pr_de), b = lirePR(ex.pr_a) || a;
  if (route0 && a) {
    const r = reseau.placer(route0, a, b, sensDeux(ex.sens));
    if (r.places.length) out.arrete.push(...r.places.map(p => ({ ...p, route: route0, de: PRTexte(a), a: PRTexte(b) })));
    if (r.motif !== 'placé') out.notes.push(`${route0}, PR ${PRTexte(a)} à ${PRTexte(b)} : ${r.motif}.`);
  }
  for (const q of ex.sequences || []) for (const m of q.mesures || []) {
    const x = lirePR(m.pr_de), y = lirePR(m.pr_a) || x;
    const route = String(q.route || route0).trim();
    if (!x || !route) continue;
    const r = reseau.placer(route, x, y, sensDeux(q.sens));
    out.mesures.push(...r.places.map(p => ({ ...p, route, de: PRTexte(x), a: PRTexte(y) })));
  }
  out.pret = out.arrete.length > 0 || out.mesures.length > 0;
  return out;
}

// Plan de situation (SVG) : sections du réseau voisines en gris, la route en gris foncé, la section de l'arrêté en
// bleu, les mesures à PR en orange, PR de début et de fin, flèche du nord, échelle, source. Sans fond de carte.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function planReseauSVG(reseau, place, { largeur = 800, hauteur = 500 } = {}) {
  const geoms = [...place.arrete, ...place.mesures].map(p => p.geom);
  if (!reseau || !geoms.length) return '';
  const pts = geoms.flatMap(g => (g.type === 'Point' ? [g.coordinates] : g.coordinates));
  let [o, s, e, n] = [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  const k = Math.cos(rad((s + n) / 2));
  // marge : 35 % de l'emprise, 800 m au moins de chaque côté
  const mx = Math.max((e - o) * 0.35, 800 / (R * rad(1) * k)), my = Math.max((n - s) * 0.35, 800 / (R * rad(1)));
  [o, s, e, n] = [o - mx, s - my, e + mx, n + my];
  const marge = 20, W = largeur - 2 * marge, Hh = hauteur - 2 * marge - 24;
  const ech = Math.min(W / ((e - o) * k), Hh / (n - s));
  const cx = marge + (W - (e - o) * k * ech) / 2, cy = marge + (Hh - (n - s) * ech) / 2;
  const P = p => [cx + (p[0] - o) * k * ech, cy + (n - p[1]) * ech];
  const chemin = c => c.map((p, i) => `${i ? 'L' : 'M'}${P(p)[0].toFixed(1)} ${P(p)[1].toFixed(1)}`).join('');
  const dans = c => c.some(p => p[0] >= o && p[0] <= e && p[1] >= s && p[1] <= n);
  const routes = new Set([...place.arrete, ...place.mesures].map(p => normaliserRoute(p.route)));
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" role="img" aria-label="Plan de situation sur le réseau à PR"><rect width="${largeur}" height="${hauteur}" fill="#f8fafc"/>`;
  const voisines = [...reseau.sections.values()].filter(x => dans(x.coords));
  for (const x of voisines) svg += `<path d="${chemin(x.coords)}" fill="none" stroke="${routes.has(x.route) ? '#64748b' : '#cbd5e1'}" stroke-width="${routes.has(x.route) ? 2.5 : 1.5}"/>`;
  // nom des routes voisines, une fois chacune, au milieu de la partie visible
  const nommees = new Set();
  for (const x of voisines) {
    if (nommees.has(x.route)) continue;
    const vis = x.coords.filter(p => p[0] >= o && p[0] <= e && p[1] >= s && p[1] <= n);
    if (!vis.length) continue;
    nommees.add(x.route);
    const [px, py] = P(vis[Math.floor(vis.length / 2)]);
    svg += `<text x="${px.toFixed(1)}" y="${(py - 6).toFixed(1)}" font-family="Arial, sans-serif" font-size="16" font-weight="700" fill="#334155" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(x.route)}</text>`;
  }
  const trace = (g, couleur, ep) => (g.type === 'Point'
    ? `<circle cx="${P(g.coordinates)[0].toFixed(1)}" cy="${P(g.coordinates)[1].toFixed(1)}" r="${ep}" fill="${couleur}" stroke="#fff" stroke-width="1.5"/>`
    : `<path d="${chemin(g.coordinates)}" fill="none" stroke="${couleur}" stroke-width="${ep}" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`);
  for (const p of place.arrete) svg += trace(p.geom, '#2563eb', 7);
  for (const p of place.mesures) svg += trace(p.geom, '#ea580c', 4);
  // PR de début et de fin de la section de l'arrêté
  for (const p of place.arrete.slice(0, 2)) {
    const c = p.geom.type === 'Point' ? [p.geom.coordinates] : [p.geom.coordinates[0], p.geom.coordinates[p.geom.coordinates.length - 1]];
    const lib = p.geom.type === 'Point' ? [p.de] : (p.cote === 'G' ? [p.a, p.de] : [p.de, p.a]);
    c.forEach((q, i) => {
      const [px, py] = P(q);
      svg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#fff" stroke="#1e3a8a" stroke-width="2"/><text x="${(px + 8).toFixed(1)}" y="${(py + 6).toFixed(1)}" font-family="Arial, sans-serif" font-size="16" fill="#1e3a8a" stroke="#fff" stroke-width="3" paint-order="stroke">PR ${esc(lib[i] ?? '')}</text>`;
    });
  }
  // nord et échelle
  svg += `<g transform="translate(${largeur - 34} 34)"><path d="M0 -16 L7 6 L0 1 L-7 6 Z" fill="#334155"/><text x="0" y="20" font-family="Arial, sans-serif" font-size="14" text-anchor="middle" fill="#334155">N</text></g>`;
  const metresParPx = 1 / (ech / (R * rad(1))) ;
  const cible = metresParPx * 120, pas = [100, 200, 500, 1000, 2000, 5000, 10000, 20000].find(x => x >= cible / 2) || 20000;
  const lpx = pas / metresParPx;
  svg += `<g transform="translate(${marge} ${hauteur - 30})"><rect x="0" y="0" width="${lpx.toFixed(1)}" height="5" fill="#334155"/><text x="0" y="20" font-family="Arial, sans-serif" font-size="14" fill="#334155">${pas >= 1000 ? `${pas / 1000} km` : `${pas} m`}</text></g>`;
  svg += `<text x="${largeur - marge}" y="${hauteur - 12}" font-family="Arial, sans-serif" font-size="12" text-anchor="end" fill="#475569">© IGN — BD TOPO (PR : DGITM), Licence Ouverte 2.0</text></svg>`;
  return svg;
}
export const CHAUSSEES = { U: 'chaussée unique', D: 'chaussée des PR croissants', G: 'chaussée des PR décroissants' };
export const LEGENDE_PLAN_RESEAU = 'Plan de situation : section de l’arrêté en bleu, mesures repérées par leurs PR en orange, autres sections du réseau national en gris. Position calculée d’après les PR de la BD TOPO (source DGITM), à quelques mètres près en général, davantage par endroits : à vérifier sur place. © IGN — BD TOPO, Licence Ouverte 2.0.';
