// Maquette « Rédiger et publier un arrêté de voirie » : géométrie des voies choisies et plan annexé (SVG).
// Pur : aucun accès au DOM ni au réseau. Coordonnées en WGS84 [longitude, latitude].
//
// idx : le fichier donnees/voies-<insee>.json (voies et tronçons de la BD TOPO) ; releve : donnees/<insee>.json.

const cleP = p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

// Lignes d'une voie de la saisie : tracé à main levée, tronçons choisis, tous les tronçons de la voie, ou géométrie du
// relevé des arrêtés (une voie placée par un point n'a pas de ligne).
export function lignesDeVoie(v, idx, releve) {
  if (v.trace?.type === 'LineString') return [v.trace.coordinates];
  const ids = v.troncons || idx?.voies?.[v.cle]?.troncons;
  if (ids && ids.length) return ids.map(id => idx?.troncons?.[id]?.c).filter(Boolean);
  const g = releve?.voies?.[v.cle]?.geom;
  if (g?.type === 'LineString') return [g.coordinates];
  if (g?.type === 'MultiLineString') return g.coordinates;
  return [];
}
export function pointDeVoie(v, releve) {
  const g = releve?.voies?.[v.cle]?.geom;
  return g?.type === 'Point' ? g.coordinates : null;
}

// Raboute les lignes qui partagent une extrémité (en les retournant au besoin). Renvoie la liste des chaînes.
export function chainer(lignes) {
  const reste = lignes.filter(l => l && l.length >= 2).map(l => l.slice());
  const chaines = [];
  while (reste.length) {
    let c = reste.shift();
    let progres = true;
    while (progres) {
      progres = false;
      for (let i = 0; i < reste.length; i++) {
        const l = reste[i];
        const [d, f] = [cleP(c[0]), cleP(c[c.length - 1])];
        const [ld, lf] = [cleP(l[0]), cleP(l[l.length - 1])];
        if (f === ld) c = c.concat(l.slice(1));
        else if (f === lf) c = c.concat(l.slice(0, -1).reverse());
        else if (d === lf) c = l.concat(c.slice(1));
        else if (d === ld) c = l.slice().reverse().concat(c.slice(1));
        else continue;
        reste.splice(i, 1);
        progres = true;
        break;
      }
    }
    chaines.push(c);
  }
  return chaines;
}

export function geometrie(lignes) {
  const ch = chainer(lignes);
  if (!ch.length) return null;
  return ch.length === 1 ? { type: 'LineString', coordinates: ch[0] } : { type: 'MultiLineString', coordinates: ch };
}

// Extrémités A (début) et B (fin) du tracé. D'un seul tenant : ses deux bouts. En plusieurs morceaux (chaussées
// séparées, embranchements) : les deux bouts de morceaux les plus éloignés l'un de l'autre, marqués « approchees ».
export function extremites(lignes) {
  const ch = chainer(lignes);
  if (!ch.length) return null;
  if (ch.length === 1) return { A: ch[0][0], B: ch[0][ch[0].length - 1], approchees: false };
  const bouts = ch.flatMap(c => [c[0], c[c.length - 1]]);
  const kx = Math.cos(bouts[0][1] * Math.PI / 180);
  let A = null, B = null, dmax = -1;
  for (let i = 0; i < bouts.length; i++) for (let j = i + 1; j < bouts.length; j++) {
    const d = ((bouts[i][0] - bouts[j][0]) * kx) ** 2 + (bouts[i][1] - bouts[j][1]) ** 2;
    if (d > dmax) { dmax = d; [A, B] = [bouts[i], bouts[j]]; }
  }
  // A à l'ouest (ou au sud à longitude égale), pour un ordre stable d'un affichage à l'autre
  if (A[0] > B[0] || (A[0] === B[0] && A[1] > B[1])) [A, B] = [B, A];
  return { A, B, approchees: true };
}

// Index nœud → tronçons, pour trouver les voies croisées aux extrémités d'une portion.
let NOEUDS = null, NOEUDS_IDX = null;
function noeuds(idx) {
  if (NOEUDS_IDX === idx && NOEUDS) return NOEUDS;
  NOEUDS = new Map();
  NOEUDS_IDX = idx;
  for (const [id, t] of Object.entries(idx?.troncons || {})) for (const p of [t.c[0], t.c[t.c.length - 1]]) {
    const k = cleP(p);
    if (!NOEUDS.has(k)) NOEUDS.set(k, []);
    NOEUDS.get(k).push(id);
  }
  return NOEUDS;
}
// Pour des tronçons choisis d'une même voie : noms des voies croisées à chaque bout de la portion ({de, a} ou null).
export function voiesCroisees(ids, idx) {
  if (!ids?.length) return null;
  const ch = chainer(ids.map(id => idx.troncons[id]?.c).filter(Boolean));
  if (ch.length !== 1) return null;
  const v = idx.troncons[ids[0]].v;
  const nomA = p => {
    const autres = (noeuds(idx).get(cleP(p)) || []).map(id => idx.troncons[id].v).filter(k => k !== v);
    return autres.length ? idx.voies[autres[0]]?.nom || null : null;
  };
  return { de: nomA(ch[0][0]), a: nomA(ch[0][ch[0].length - 1]) };
}

export function emprise(listes) {
  let o = 180, e = -180, s = 90, n = -90;
  for (const l of listes) for (const p of l) { o = Math.min(o, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); }
  return o <= e ? [o, s, e, n] : null;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Plan annexé : les voies voisines en gris, le tracé de l'arrêté en bleu, la déviation en orange, l'emplacement en rouge,
// les repères A et B. Projection équirectangulaire locale (suffisante à l'échelle d'une commune).
export function planSVG({ selection = [], deviation = [], point = null, A = null, B = null, contexte = null, legende = '', largeur = 640, hauteur = 400 } = {}) {
  const toutes = [...selection, ...deviation, ...(point ? [[point]] : [])];
  let bb = emprise(toutes);
  if (!bb) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} 60" role="img" aria-label="Plan : aucune voie placée"><text x="10" y="35" font-size="14">Aucune voie placée sur la carte.</text></svg>`;
  const lat0 = (bb[1] + bb[3]) / 2, kx = Math.cos(lat0 * Math.PI / 180);
  // marge de 30 % (au moins ~120 m) autour du tracé
  const mx = Math.max((bb[2] - bb[0]) * 0.3, 0.0015), my = Math.max((bb[3] - bb[1]) * 0.3, 0.0011);
  bb = [bb[0] - mx, bb[1] - my, bb[2] + mx, bb[3] + my];
  const w = (bb[2] - bb[0]) * kx, h = bb[3] - bb[1];
  const ech = Math.min((largeur - 20) / w, (hauteur - 40) / h);
  const ox = (largeur - w * ech) / 2, oy = (hauteur - 30 - h * ech) / 2;
  const X = p => (ox + (p[0] - bb[0]) * kx * ech).toFixed(1), Y = p => (oy + (bb[3] - p[1]) * ech).toFixed(1);
  const chemin = l => `M${l.map(p => `${X(p)} ${Y(p)}`).join('L')}`;
  const dans = l => l.some(p => p[0] >= bb[0] && p[0] <= bb[2] && p[1] >= bb[1] && p[1] <= bb[3]);
  const fond = Object.values(contexte?.troncons || {}).map(t => t.c).filter(dans);
  const repere = (p, t) => (p ? `<g><circle cx="${X(p)}" cy="${Y(p)}" r="9" fill="#fff" stroke="#1d4ed8" stroke-width="2"/><text x="${X(p)}" y="${(Number(Y(p)) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#1d4ed8">${t}</text></g>` : '');
  // échelle graphique : 100 m, 200 m ou 500 m
  const pxParM = ech / 111320;
  const pas = [50, 100, 200, 500, 1000].find(m => m * pxParM > 60) || 1000;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" role="img" aria-label="Plan de situation">
<rect width="${largeur}" height="${hauteur}" fill="#fff"/>
<g fill="none" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round">${fond.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
<g fill="none" stroke="#f97316" stroke-width="5" stroke-dasharray="8 5" stroke-linecap="round">${deviation.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
<g fill="none" stroke="#1d4ed8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${selection.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
${point ? `<circle cx="${X(point)}" cy="${Y(point)}" r="8" fill="#dc2626" stroke="#fff" stroke-width="2"/>` : ''}
${repere(A, 'A')}${repere(B, 'B')}
<g font-size="11" fill="#334155"><line x1="10" y1="${hauteur - 12}" x2="${(10 + pas * pxParM).toFixed(1)}" y2="${hauteur - 12}" stroke="#334155" stroke-width="2"/><text x="10" y="${hauteur - 17}">${pas} m</text>
<text x="${largeur - 10}" y="${hauteur - 8}" text-anchor="end">${esc(legende)}</text></g>
</svg>`.replace(/\n/g, '');
}
