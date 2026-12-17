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
// Déviation par sens (17/12/2026) : `deviation` = premier sens (orange tireté), `retour` = second sens (violet pointillé,
// tracé par-dessus pour rester visible là où les deux itinéraires se superposent) ; `libelles` = { deviation, retour }
// pour la légende dessinée dans le plan (elle passe ainsi dans l'image du .docx). Seules les lignes reçues sont tracées :
// une voie prise en partie n'apporte que sa portion.
export function planSVG({ selection = [], deviation = [], retour = [], libelles = null, point = null, A = null, B = null, contexte = null, legende = '', largeur = 640, hauteur = 400 } = {}) {
  const toutes = [...selection, ...deviation, ...retour, ...(point ? [[point]] : [])];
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
  // Légende des déviations (en haut à gauche, sur fond blanc)
  const cles = [];
  if (deviation.length) cles.push(['#f97316', '8 5', 5, libelles?.deviation || 'Déviation']);
  if (retour.length) cles.push(['#7c3aed', '1 7', 4, libelles?.retour || 'Déviation, second sens']);
  const court = t => (t.length > 105 ? `${t.slice(0, 104)}…` : t);
  const cartouche = cles.length ? `<g font-size="11" fill="#0f172a"><rect x="8" y="8" width="${Math.min(largeur - 16, 40 + Math.max(...cles.map(c => court(c[3]).length)) * 5.5).toFixed(0)}" height="${8 + cles.length * 16}" fill="#fff" fill-opacity="0.9" stroke="#cbd5e1"/>${cles.map(([c, d, w, t], i) => `<line x1="14" y1="${20 + i * 16}" x2="40" y2="${20 + i * 16}" stroke="${c}" stroke-width="${w}" stroke-dasharray="${d}" stroke-linecap="round"/><text x="46" y="${24 + i * 16}">${esc(court(t))}</text>`).join('')}</g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" role="img" aria-label="Plan de situation">
<rect width="${largeur}" height="${hauteur}" fill="#fff"/>
<g fill="none" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round">${fond.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
<g fill="none" stroke="#f97316" stroke-width="5" stroke-dasharray="8 5" stroke-linecap="round">${deviation.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
<g fill="none" stroke="#7c3aed" stroke-width="4" stroke-dasharray="1 7" stroke-linecap="round">${retour.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
<g fill="none" stroke="#1d4ed8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${selection.map(l => `<path d="${chemin(l)}"/>`).join('')}</g>
${point ? `<circle cx="${X(point)}" cy="${Y(point)}" r="8" fill="#dc2626" stroke="#fff" stroke-width="2"/>` : ''}
${repere(A, 'A')}${repere(B, 'B')}${cartouche}
<g font-size="11" fill="#334155"><line x1="10" y1="${hauteur - 12}" x2="${(10 + pas * pxParM).toFixed(1)}" y2="${hauteur - 12}" stroke="#334155" stroke-width="2"/><text x="10" y="${hauteur - 17}">${pas} m</text>
<text x="${largeur - 10}" y="${hauteur - 8}" text-anchor="end">${esc(legende)}</text></g>
</svg>`.replace(/\n/g, '');
}

// ------------------------------------------------------------------------------------------------------------
// Portion d'une voie entre deux carrefours (déviations, 17/12/2026). Tout se calcule ici, sur les tronçons de la
// BD TOPO chargés par la page : aucun service d'itinéraire, aucun appel réseau.
// Un « carrefour » est un nœud du réseau (extrémité de tronçon) de la voie où aboutit une autre voie nommée, ou un bout
// de la voie (impasse, limite des données). Le sens unique des tronçons n'est pas pris en compte : la portion est un
// lieu (ce que l'arrêté désigne), non un itinéraire calculé pour un véhicule.
// ------------------------------------------------------------------------------------------------------------
const metres = (p, q) => {
  const kx = Math.cos(((p[1] + q[1]) / 2) * Math.PI / 180);
  return Math.hypot((p[0] - q[0]) * kx, p[1] - q[1]) * 111320;
};
const longueur = l => l.reduce((s, p, i) => (i ? s + metres(l[i - 1], p) : 0), 0);

// Giratoires nommés à part dans la BD TOPO (« RPT D ESTE ») : une voie qui les traverse y est coupée en morceaux. Leurs
// tronçons servent de passage (« transit ») pour relier ces morceaux, sans entrer dans la portion retenue.
const GIRATOIRE = /^(rpt|rond[- ]point|giratoire|carrefour)\b/i;
const giratoires = new WeakMap();
function tronconsDeGiratoires(idx) {
  if (!giratoires.has(idx)) giratoires.set(idx, Object.entries(idx?.voies || {}).filter(([k, v]) => GIRATOIRE.test(k) || GIRATOIRE.test(v.nom || '')).flatMap(([, v]) => v.troncons || []));
  return giratoires.get(idx);
}
// Graphe d'une voie : nœuds (clé « lon,lat » à 5 décimales) et arêtes (tronçons de la voie, plus ceux des giratoires,
// marqués transit). `propres` : nombre de tronçons de la voie elle-même ; un nœud `propre` touche l'un d'eux.
export function grapheVoie(cle, idx) {
  const ids = idx?.voies?.[cle]?.troncons || [];
  const noeuds = new Map(), aretes = new Map();
  const ajouter = (id, transit) => {
    const t = idx.troncons?.[id];
    if (!t?.c || t.c.length < 2 || aretes.has(id)) return;
    const [a, b] = [cleP(t.c[0]), cleP(t.c[t.c.length - 1])];
    for (const [k, p] of [[a, t.c[0]], [b, t.c[t.c.length - 1]]]) {
      if (!noeuds.has(k)) noeuds.set(k, { cle: k, p, troncons: [], propre: false });
      noeuds.get(k).troncons.push(id);
      if (!transit) noeuds.get(k).propre = true;
    }
    aretes.set(id, { a, b, long: longueur(t.c) * (transit ? 1.5 : 1), transit });
  };
  for (const id of ids) ajouter(id, false);
  const propres = aretes.size;
  if (propres && !GIRATOIRE.test(cle)) for (const id of tronconsDeGiratoires(idx)) ajouter(id, true);
  return { noeuds, aretes, propres };
}

// Plus court chemin (en longueur) dans la voie entre deux nœuds : liste des tronçons, ou null s'ils ne sont pas reliés
// par la voie elle-même. de === a : liste vide.
export function cheminDansVoie(cle, de, a, idx, g = grapheVoie(cle, idx)) {
  if (!g.noeuds.get(de)?.propre || !g.noeuds.get(a)?.propre) return null;
  if (de === a) return [];
  const dist = new Map([[de, 0]]), prec = new Map(), faits = new Set();
  while (true) {
    let u = null, du = Infinity;
    for (const [k, d] of dist) if (!faits.has(k) && d < du) { u = k; du = d; }
    if (u === null) return null;
    if (u === a) break;
    faits.add(u);
    for (const id of g.noeuds.get(u).troncons) {
      const e = g.aretes.get(id), v = e.a === u ? e.b : e.a, d = du + e.long;
      if (!faits.has(v) && d < (dist.get(v) ?? Infinity)) { dist.set(v, d); prec.set(v, id); }
    }
  }
  const chemin = [];
  for (let k = a; k !== de;) { const id = prec.get(k); chemin.unshift(id); const e = g.aretes.get(id); k = e.a === k ? e.b : e.a; }
  return chemin.filter(id => !g.aretes.get(id).transit);
}

// Distances (en mètres, le long de la voie) depuis un nœud vers tous les autres.
function distancesDepuis(g, depart) {
  const dist = new Map([[depart, 0]]), faits = new Set();
  while (true) {
    let u = null, du = Infinity;
    for (const [k, d] of dist) if (!faits.has(k) && d < du) { u = k; du = d; }
    if (u === null) return dist;
    faits.add(u);
    for (const id of g.noeuds.get(u).troncons) {
      const e = g.aretes.get(id), v = e.a === u ? e.b : e.a, d = du + e.long;
      if (d < (dist.get(v) ?? Infinity)) dist.set(v, d);
    }
  }
}

// Noms des autres voies qui aboutissent à un nœud (sans doublon). cle : la voie (ou un ensemble de voies) à exclure.
export function nomsAuNoeud(k, cle, idx) {
  const noms = [], exclues = cle instanceof Set ? cle : new Set([cle]);
  for (const id of noeuds(idx).get(k) || []) {
    const v = idx.troncons[id]?.v;
    if (v && !exclues.has(v)) { const n = idx.voies?.[v]?.nom; if (n && !noms.includes(n)) noms.push(n); }
  }
  return noms;
}

// Carrefours d'une voie, dans l'ordre de la voie (d'un bout à l'autre) : [{ cle, p, noms, bout, rang }]. `rang` numérote
// les carrefours qui portent les mêmes noms (une voie croisée deux fois, une chaussée double…).
export function carrefoursDeVoie(cle, idx) {
  const g = grapheVoie(cle, idx);
  if (!g.noeuds.size) return [];
  const propre = n => n.troncons.filter(id => !g.aretes.get(id).transit).length;
  const liste = [...g.noeuds.values()].filter(n => n.propre).map(n => ({ cle: n.cle, p: n.p, noms: nomsAuNoeud(n.cle, cle, idx), bout: propre(n) === 1 && n.troncons.length === 1 }))
    .filter(n => n.noms.length || n.bout);
  // départ : le bout le plus à l'ouest (ou au sud), puis les distances le long de la voie
  const bouts = liste.filter(n => n.bout);
  const depart = (bouts.length ? bouts : liste).slice().sort((x, y) => x.p[0] - y.p[0] || x.p[1] - y.p[1])[0];
  const d = distancesDepuis(g, depart.cle);
  liste.sort((x, y) => (d.get(x.cle) ?? 1e12) - (d.get(y.cle) ?? 1e12) || x.p[0] - y.p[0]);
  const vus = new Map();
  for (const n of liste) { const k = n.noms.join(' / '); vus.set(k, (vus.get(k) || 0) + 1); n.rang = vus.get(k); }
  for (const n of liste) n.nombre = vus.get(n.noms.join(' / '));
  return liste;
}

// Nœuds de la voie à moins de `seuil` mètres d'autres lignes (une voie voisine de l'itinéraire, la voie fermée).
// Renvoie [{ cle, d }] du plus proche au plus loin.
export function noeudsPres(cle, lignes, idx, seuil = 40, g = grapheVoie(cle, idx)) {
  const pts = (lignes || []).flat();
  if (!pts.length) return [];
  const r = [];
  for (const n of g.noeuds.values()) {
    if (!n.propre) continue;
    let d = Infinity;
    for (const q of pts) { const x = metres(n.p, q); if (x < d) d = x; }
    if (d <= seuil) r.push({ cle: n.cle, d });
  }
  return r.sort((x, y) => x.d - y.d);
}

// Portion proposée pour une voie de l'itinéraire : la partie qui relie la voie précédente (`avant` : ses lignes) à la
// suivante (`apres`), par le plus court chemin dans la voie. null si l'une des deux voisines ne touche pas la voie, si
// la portion serait la voie entière, ou si rien ne relie les deux carrefours dans la voie.
export function proposerPortion(cle, avant, apres, idx) {
  const g = grapheVoie(cle, idx);
  const A = noeudsPres(cle, avant, idx, 40, g), Bn = noeudsPres(cle, apres, idx, 40, g);
  if (!A.length || !Bn.length) return null;
  let mieux = null;
  for (const x of A.slice(0, 6)) for (const y of Bn.slice(0, 6)) {
    if (x.cle === y.cle) continue;
    const c = cheminDansVoie(cle, x.cle, y.cle, idx, g);
    if (!c?.length) continue;
    const l = c.reduce((s, id) => s + g.aretes.get(id).long, 0) + x.d + y.d;
    if (!mieux || l < mieux.l) mieux = { l, de: x.cle, a: y.cle, troncons: c };
  }
  if (!mieux || mieux.troncons.length >= g.propres) return null;
  return { de: mieux.de, a: mieux.a, troncons: mieux.troncons };
}

// Bouts (nœuds) d'une portion faite de tronçons d'une voie : { de, a } (clés de nœuds) si elle est d'un seul tenant.
// Les tronçons rangés dans l'ordre du chemin (cheminDansVoie) donnent l'orientation : `de` est le bout du premier.
export function boutsDePortion(cle, ids, idx) {
  const cs = (ids || []).map(id => idx?.troncons?.[id]?.c);
  if (!cs.length || cs.some(c => !c || c.length < 2)) return null;
  const bouts = c => [cleP(c[0]), cleP(c[c.length - 1])];
  if (cs.length === 1) { const [de, a] = bouts(cs[0]); return { de, a }; }
  // Chemin rangé (cheminDansVoie), même coupé par un giratoire : bouts libres du premier et du dernier tronçon
  const n = new Map();
  for (const c of cs) for (const k of bouts(c)) n.set(k, (n.get(k) || 0) + 1);
  const libre = c => bouts(c).filter(k => n.get(k) === 1);
  const [l0, l1] = [libre(cs[0]), libre(cs[cs.length - 1])];
  if (l0.length === 1 && l1.length === 1 && l0[0] !== l1[0]) return { de: l0[0], a: l1[0] };
  // Tronçons choisis un à un sur la carte : d'un seul tenant seulement
  const ch = chainer(cs);
  if (ch.length !== 1) return null;
  return { de: cleP(ch[0][0]), a: cleP(ch[0][ch[0].length - 1]) };
}
export const cleNoeud = cleP;
