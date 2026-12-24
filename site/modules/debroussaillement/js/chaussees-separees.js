// Le terre-plein central : le terrain entre les deux chaussées d'une même route. Les arrêtés comptent la bande « de part et
// d'autre » de la voie (ou de sa plate-forme) : ce qui est entre les chaussées n'est ni d'un côté ni de l'autre.
//
// La BD TOPO dessine un axe par chaussée, avec son sens de circulation. En France on roule à droite : la chaussée opposée est
// à gauche. On avance donc le long de chaque chaussée, on vise à gauche, perpendiculairement, et on garde le terrain jusqu'à
// la première chaussée de la même route qui va en sens contraire, si elle est à moins de 60 m d'axe à axe.
// Pur calcul, coordonnées en Lambert-93.

export const ECART_MAX = 60;  // m, d'axe à axe : au-delà, ce sont deux routes dans un bois, pas un terre-plein
const PAS = 5;                // m entre deux visées
const CASE = 64;
const NATURES = ['Type autoroutier', 'Route à 2 chaussées'];

const tourne = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; // vers la gauche

export const estChausseeSeparee = p => NATURES.includes(p.nature) && /^Sens (direct|inverse)$/.test(p.sens_de_circulation || '');

/**
 * @param {{ls:number[][][], route:string, inverse:boolean}[]} chaussees  axes en Lambert-93 ; inverse : on roule à rebours du tracé
 * @returns {number[][][][]}  par chaussée, ses quadrilatères de terre-plein (anneaux fermés)
 */
export function terrePleins(chaussees) {
  const cases = new Map();
  const orientees = chaussees.map(c => c.ls.map(l => (c.inverse ? [...l].reverse() : l)));
  chaussees.forEach((c, i) => orientees[i].forEach(l => {
    for (let k = 0; k + 1 < l.length; k++) {
      const [x1, y1] = l[k], [x2, y2] = l[k + 1], d = Math.hypot(x2 - x1, y2 - y1);
      if (d < 0.01) continue;
      const s = { x1, y1, dx: x2 - x1, dy: y2 - y1, ux: (x2 - x1) / d, uy: (y2 - y1) / d, route: c.route };
      for (let a = Math.floor(Math.min(x1, x2) / CASE); a <= Math.floor(Math.max(x1, x2) / CASE); a++) for (let b = Math.floor(Math.min(y1, y2) / CASE); b <= Math.floor(Math.max(y1, y2) / CASE); b++) {
        const q = `${a},${b}`; let t = cases.get(q); if (!t) cases.set(q, t = []); t.push(s);
      }
    }
  }));
  const viser = (x, y, ux, uy, route) => {
    const nx = -uy, ny = ux; // la gauche du sens de circulation
    const xb = x + nx * ECART_MAX, yb = y + ny * ECART_MAX;
    let mieux = ECART_MAX + 1e-9;
    for (let a = Math.floor(Math.min(x, xb) / CASE); a <= Math.floor(Math.max(x, xb) / CASE); a++) for (let b = Math.floor(Math.min(y, yb) / CASE); b <= Math.floor(Math.max(y, yb) / CASE); b++) {
      for (const s of cases.get(`${a},${b}`) || []) {
        if (s.route !== route || s.ux * ux + s.uy * uy > -0.5) continue; // même route, sens contraire
        const det = nx * -s.dy + ny * s.dx;
        if (Math.abs(det) < 1e-9) continue;
        const ex = s.x1 - x, ey = s.y1 - y, t = (ex * -s.dy + ey * s.dx) / det, v = (nx * ey - ny * ex) / det;
        if (t > 0.5 && t < mieux && v >= 0 && v <= 1) mieux = t;
      }
    }
    return mieux <= ECART_MAX ? [x + nx * mieux, y + ny * mieux] : null;
  };
  return chaussees.map((c, i) => {
    const quads = [];
    for (const l of orientees[i]) {
      const pts = [];
      for (let k = 0; k + 1 < l.length; k++) {
        const [x1, y1] = l[k], [x2, y2] = l[k + 1], d = Math.hypot(x2 - x1, y2 - y1);
        if (d < 0.01) continue;
        const ux = (x2 - x1) / d, uy = (y2 - y1) / d, n = Math.max(1, Math.ceil(d / PAS));
        // Au sommet commun de deux segments : direction moyenne, pour ne pas laisser de coin entre deux visées.
        const av = pts[pts.length - 1];
        if (av) { const mx = av.ux + ux, my = av.uy + uy, m = Math.hypot(mx, my) || 1; av.ux = mx / m; av.uy = my / m; } else pts.push({ x: x1, y: y1, ux, uy });
        for (let j = 1; j <= n; j++) pts.push({ x: x1 + ((x2 - x1) * j) / n, y: y1 + ((y2 - y1) * j) / n, ux, uy });
      }
      let av = null;
      for (const p of pts) {
        const q = viser(p.x, p.y, p.ux, p.uy, c.route), ici = q && { p: [p.x, p.y], q };
        // Un saut brutal de la chaussée visée (échangeur, fin de chaussée) coupe la suite. Un quadrilatère croisé (visées qui
        // se rejoignent, dans un virage serré) est laissé : les visées de l'autre chaussée couvrent le même terrain.
        if (av && ici && Math.hypot(q[0] - av.q[0], q[1] - av.q[1]) <= 5 * PAS
          && tourne(av.p, ici.p, ici.q) && tourne(av.p, ici.q, av.q)) quads.push([av.p, ici.p, ici.q, av.q, av.p]);
        av = ici;
      }
    }
    return quads;
  });
}
