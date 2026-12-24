// Le bord réel de l'enrobé. La largeur de chaussée de la BD TOPO ne compte ni la bande d'arrêt d'urgence, ni les accotements
// revêtus. Or l'obligation commence après la chaussée, bande d'arrêt comprise : la bande à débroussailler part donc du bord de
// l'enrobé, et garde toute la largeur de l'arrêté au-delà.
//
// « Débord » : largeur d'enrobé au-delà du bord de chaussée de la BD TOPO, d'un côté de la route, en mètres. Deux sources :
//   - une valeur par défaut par type de route, mesurée sur photo aérienne (DEBORDS_MESURES), réglable dans la page ;
//   - tronçon par tronçon et côté par côté, quand la mesure a été faite sur le réseau entier (donnees.bordsMesures).
// Quand l'arrêté mesure depuis l'accotement, la bande part du plus loin des deux : l'accotement n'est jamais ajouté au débord.
// Pur calcul, coordonnées en Lambert-93.

export const TYPES_DEBORD = {
  autoroute: 'Autoroutes',
  nationale_separee: 'Routes nationales à chaussées séparées',
  nationale_simple: 'Routes nationales à une chaussée',
  bretelle: 'Bretelles d’autoroute et de route nationale',
};
/**
 * Mètres d'enrobé au-delà de la chaussée de la BD TOPO, par type de route ; null : pas mesuré, rien n'est ajouté.
 * Médianes, au demi-mètre, d'une mesure faite en décembre 2026 sur la carte d'occupation du sol de l'IGN (CoSIA 2024-2026),
 * tous les 5 m, côté extérieur, le long des routes de l'État dans sept départements (04, 05, 13, 30, 34, 48, 83) : 73 km de
 * bords lus sur autoroute, 62 à chaussées séparées, 181 à une chaussée, 32 de bretelles.
 */
export const DEBORDS_MESURES = { autoroute: 2, nationale_separee: 1.5, nationale_simple: 1.5, bretelle: 2 };
export const DEBORD_MAX = 8;   // m, borne de saisie

/** Le type de route pour le débord, ou null s'il n'a pas été mesuré (départementales, voies communales, ronds-points…). */
export function typeDeDebord({ nature, classement }) {
  const c = classement || '', autoroute = /Autoroute/.test(c) || (nature === 'Type autoroutier' && !/D[ée]partementale|Nationale/.test(c));
  if (!autoroute && !/Nationale/.test(c)) return null;
  if (nature === 'Bretelle') return 'bretelle';
  if (nature === 'Rond-point') return null;
  if (autoroute) return 'autoroute';
  return ['Type autoroutier', 'Route à 2 chaussées'].includes(nature) ? 'nationale_separee' : nature === 'Route à 1 chaussée' ? 'nationale_simple' : null;
}

/** Départ de la bande, compté du bord de chaussée de la BD TOPO : le plus loin du bord de l'enrobé et de l'accotement. */
export const departAuBord = (debord, accotement) => Math.max(Number(debord) || 0, Number(accotement) || 0);

const longueur = l => { let s = 0; for (let i = 0; i + 1 < l.length; i++) s += Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]); return s; };

/** Partie d'une ligne entre deux abscisses (m depuis son début). */
export function troncon(l, a, b) {
  const r = []; let s = 0;
  const poser = p => { const q = r[r.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3) r.push(p); };
  for (let i = 0; i + 1 < l.length; i++) {
    const [x1, y1] = l[i], [x2, y2] = l[i + 1], d = Math.hypot(x2 - x1, y2 - y1);
    if (d > 0 && s + d > a && s < b) {
      const u = Math.max(0, (a - s) / d), v = Math.min(1, (b - s) / d);
      poser([x1 + (x2 - x1) * u, y1 + (y2 - y1) * u]); poser([x1 + (x2 - x1) * v, y1 + (y2 - y1) * v]);
    }
    s += d;
  }
  return r;
}

/** Ligne décalée de d mètres vers sa gauche (négatif : vers sa droite), sommet par sommet. */
export function decaler(l, d) {
  if (Math.abs(d) < 1e-6) return l;
  return l.map(([x, y], i) => {
    const n = [];
    for (const [a, b] of [[l[i - 1], l[i]], [l[i], l[i + 1]]]) if (a && b) { const m = Math.hypot(b[0] - a[0], b[1] - a[1]); if (m > 1e-9) n.push([-(b[1] - a[1]) / m, (b[0] - a[0]) / m]); }
    if (!n.length) return [x, y];
    if (n.length === 1) return [x + n[0][0] * d, y + n[0][1] * d];
    const mx = n[0][0] + n[1][0], my = n[0][1] + n[1][1], m = Math.hypot(mx, my) || 1, c = Math.max(0.5, (mx * n[0][0] + my * n[0][1]) / m);   // pointe d'un angle serré : bornée au double
    return [x + (mx / m) * (d / c), y + (my / m) * (d / c)];
  });
}

/**
 * Un tronçon dont l'enrobé a été mesuré côté par côté, découpé en morceaux symétriques : l'axe est décalé au milieu des deux
 * départs, si bien qu'un simple tampon autour de lui donne la chaussée, et un tampon plus large, la bande.
 * @param {number[][][]} ls      lignes du tronçon, en Lambert-93
 * @param {number[][]} profil    [[début, fin, débord à gauche, débord à droite], …], m depuis le début du tronçon, dans le sens du tracé
 * @param {number} demi          demi-largeur de chaussée de la BD TOPO
 * @param {number} accotement    accotement de l'arrêté (0 si la bande part de la chaussée)
 * @param {number} defaut        débord là où le profil ne dit rien
 * @returns {{l:number[][], bord:number, depart:number, debut:boolean, fin:boolean}[]}
 */
export function morceauxDuProfil(ls, profil, demi, accotement, defaut = 0) {
  const res = []; let s0 = 0;
  for (const l of ls) {
    const L = longueur(l), suites = []; let x = 0;
    for (const [a, b, g, d] of [...profil].sort((u, v) => u[0] - v[0])) {
      const u = Math.max(x, a - s0), v = Math.min(L, b - s0);
      if (v - u < 0.01) continue;
      if (u - x > 0.01) suites.push([x, u, defaut, defaut]);
      suites.push([u, v, g, d]); x = v;
    }
    if (L - x > 0.01) suites.push([x, L, defaut, defaut]);
    suites.forEach(([u, v, g, d], i) => {
      const G = departAuBord(g, accotement), D = departAuBord(d, accotement), m = troncon(l, u, v);
      if (m.length < 2) return;
      res.push({ l: decaler(m, (G - D) / 2), bord: demi + (g + d) / 2, depart: demi + (G + D) / 2, debut: i === 0, fin: i === suites.length - 1 });
    });
    s0 += L;
  }
  return res;
}
