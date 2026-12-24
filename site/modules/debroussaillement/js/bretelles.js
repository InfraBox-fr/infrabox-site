// À qui est cette bretelle ? La BD TOPO laisse la plupart des bretelles sans classement ni gestionnaire. On les rattache à
// la route qu'elles desservent, et jamais à la commune par défaut :
//   1. par la table « Gestionnaires du réseau routier national » du ministère chargé des transports : chaque branche
//      d'échangeur y a un point de début, un point de fin et une longueur ; on cherche le chemin correspondant dans les
//      bretelles de la commune (mode « table ») ;
//   2. à défaut, par contact : une suite de bretelles qui ne touche que les routes d'un seul gestionnaire lui est
//      rattachée, sous réserve (mode « contact ») ;
//   3. le reste n'est rattaché à personne : « gestionnaire à confirmer ».
// La table ne couvre que les autoroutes et les routes nationales : pour les routes départementales, seul le contact joue.
// Pur calcul, sans réseau ni page : essayé sous node (outils/essais-debroussaillement.mjs).

const PAS = 8;            // m : un sommet du graphe tous les 8 m au plus
const RAYON_BOUT = 40;    // m : distance entre le point du ministère et la bretelle de la BD TOPO
const POIDS_ROUTE = 1.6;  // passer par la route principale coûte plus cher que par les bretelles
const PART_MINIMALE = 1 / 3; // un tronçon effleuré sur moins du tiers de sa longueur n'est pas la branche

// Codes de la table → noms de la BD TOPO.
export const GESTIONNAIRES_RRN = {
  DIRA: 'DIR Atlantique', DIRCE: 'DIR Centre Est', DIRCO: 'DIR Centre Ouest', DIRE: 'DIR Est', DIRIF: 'DIR Île-de-France',
  DIRMC: 'DIR Massif Central', DIRMED: 'DIR Méditerranée', DIRN: 'DIR Nord', DIRNO: 'DIR Nord Ouest', DIRO: 'DIR Ouest',
  DIRSO: 'DIR Sud Ouest', 'AURA DIRCE': 'Région Auvergne-Rhône-Alpes', 'AURA DIRMC': 'Région Auvergne-Rhône-Alpes',
  'GE DIRE': 'Région Grand Est', ALIENOR: "A'LIENOR", 'CCI HAVRE': 'CCI du Havre',
};
const nomDuCode = c => GESTIONNAIRES_RRN[c] || (/^(DDE|DEAL)/.test(c) ? 'État (DIR)' : c);

const classement = p => p.cpx_classement_administratif || '';
const numero = p => String(p.cpx_numero || '').split('/')[0].trim();
const estNationale = p => /Autoroute|Nationale/.test(classement(p));
const estDepartementale = p => /D[ée]partementale/.test(classement(p));

/** Vrai pour une bretelle dont la BD TOPO ne donne ni le classement ni le gestionnaire. */
export const bretelleSansGestionnaire = p => p.nature === 'Bretelle' && !(p.cpx_gestionnaire || '').trim()
  && !/Autoroute|Nationale|D[ée]partementale|intercommunale|DFCI/.test(classement(p));

const lignesDe = g => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const longueurLigne = l => { let s = 0; for (let i = 0; i + 1 < l.length; i++) s += Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]); return s; };
const cleBout = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
const bouts = ls => ls.flatMap(l => [cleBout(l[0]), cleBout(l[l.length - 1])]);

class Graphe {
  constructor() { this.ids = new Map(); this.xy = []; this.adj = []; this.cases = new Map(); }
  sommet(x, y) {
    const k = `${Math.round(x * 5)},${Math.round(y * 5)}`;
    let i = this.ids.get(k);
    if (i === undefined) {
      i = this.xy.length; this.ids.set(k, i); this.xy.push([x, y]); this.adj.push([]);
      const c = `${Math.floor(x / RAYON_BOUT)},${Math.floor(y / RAYON_BOUT)}`;
      let l = this.cases.get(c); if (!l) this.cases.set(c, l = []); l.push(i);
    }
    return i;
  }
  ajouter(l, id, poids) {
    for (let i = 0; i + 1 < l.length; i++) {
      const [ax, ay] = l[i], [bx, by] = l[i + 1], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / PAS));
      let av = this.sommet(ax, ay);
      for (let k = 1; k <= n; k++) {
        const c = this.sommet(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
        if (c !== av) { this.adj[av].push([c, d / n, (d / n) * poids, id]); this.adj[c].push([av, d / n, (d / n) * poids, id]); }
        av = c;
      }
    }
  }
  proches(x, y) {
    const res = [], i0 = Math.floor(x / RAYON_BOUT), j0 = Math.floor(y / RAYON_BOUT);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const s of this.cases.get(`${i},${j}`) || []) {
      const d = Math.hypot(this.xy[s][0] - x, this.xy[s][1] - y);
      if (d <= RAYON_BOUT) res.push([s, d]);
    }
    return res;
  }
  // Plus court chemin d'un groupe de sommets à un autre ; s'écarter du point du ministère coûte trois fois la distance.
  chemin(depart, arrivee, maxi) {
    const but = new Map(arrivee.map(([s, d]) => [s, 3 * d])), cout = new Map(), pred = new Map(), tas = new Tas();
    for (const [s, d] of depart) if (3 * d < (cout.get(s) ?? Infinity)) { cout.set(s, 3 * d); tas.poser([3 * d, s, 0]); }
    let mieux = Infinity, fin = null;
    for (let e; (e = tas.prendre());) {
      const [c, s, L] = e;
      if (c > cout.get(s) + 1e-9) continue;
      if (c >= mieux || L > maxi) break;
      if (but.has(s) && c + but.get(s) < mieux) { mieux = c + but.get(s); fin = s; }
      for (const [t, d, w, id] of this.adj[s]) if (c + w < (cout.get(t) ?? Infinity) - 1e-9) { cout.set(t, c + w); pred.set(t, [s, d, id]); tas.poser([c + w, t, L + d]); }
    }
    if (fin === null) return null;
    const parTroncon = new Map(); let L = 0;
    for (let s = fin; pred.has(s);) { const [a, d, id] = pred.get(s); L += d; if (id !== null) parTroncon.set(id, (parTroncon.get(id) || 0) + d); s = a; }
    return { longueur: L, parTroncon };
  }
}
class Tas {
  constructor() { this.t = []; }
  poser(e) { const t = this.t; let i = t.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (t[p][0] <= t[i][0]) break; [t[p], t[i]] = [t[i], t[p]]; i = p; } }
  prendre() {
    const t = this.t; if (!t.length) return undefined;
    const r = t[0], d = t.pop();
    if (t.length) { t[0] = d; for (let i = 0; ;) { const g = 2 * i + 1, h = g + 1; let m = i; if (g < t.length && t[g][0] < t[m][0]) m = g; if (h < t.length && t[h][0] < t[m][0]) m = h; if (m === i) break; [t[m], t[i]] = [t[i], t[m]]; i = m; } }
    return r;
  }
}

/**
 * Rattache les bretelles sans gestionnaire.
 * @param {object[]} routes   tronçons de la BD TOPO (GeoJSON)
 * @param {object|null} table donnees/bretelles/<dep>.json, ou null (contact seul)
 * @param {(coords:any)=>any} projeter longitude, latitude → Lambert-93
 * @returns {{ parTroncon: Map<string, {mode:'table'|'contact'|'aucun', gest?:string, route?:string, classement?:string, candidats?:string[]}>, km:{table:number, contact:number, aucun:number} }}
 */
export function rattacherBretelles(routes, table, projeter) {
  const parTroncon = new Map(), km = { table: 0, contact: 0, aucun: 0 };
  const services = (routes || []).filter(f => f.geometry && f.properties && f.properties.etat_de_l_objet === 'En service' && f.properties.fictif !== true);
  const libres = services.filter(f => bretelleSansGestionnaire(f.properties));
  if (!libres.length) return { parTroncon, km };
  const lignes = new Map();   // cleabs → lignes en Lambert-93, pour les seules routes utiles
  const L = f => { const k = f.properties.cleabs; let l = lignes.get(k); if (!l) lignes.set(k, l = lignesDe(f.geometry).map(projeter)); return l; };
  const longueurs = new Map(libres.map(f => [f.properties.cleabs, L(f).reduce((s, l) => s + longueurLigne(l), 0)]));
  const props = new Map(libres.map(f => [f.properties.cleabs, f.properties]));
  const classees = services.filter(f => !props.has(f.properties.cleabs) && (estNationale(f.properties) || estDepartementale(f.properties)));

  // 1. La table du ministère
  if (table?.branches?.length) {
    const g = new Graphe();
    for (const f of services) if (f.properties.nature === 'Bretelle') for (const l of L(f)) g.ajouter(l, f.properties.cleabs, 1);
    for (const f of classees) if (estNationale(f.properties) && f.properties.nature !== 'Bretelle') for (const l of L(f)) g.ajouter(l, null, POIDS_ROUTE);
    const mieux = new Map();
    for (const [route, code, x0, y0, x1, y1, longueur] of table.branches) {
      const a = g.proches(x0, y0); if (!a.length) continue;
      const z = g.proches(x1, y1); if (!z.length) continue;
      const c = g.chemin(a, z, 2 * longueur + 200);
      if (!c || c.longueur < 0.6 * longueur - 60 || c.longueur > 1.5 * longueur + 60) continue;
      for (const [id, d] of c.parTroncon) if (props.has(id) && d > (mieux.get(id)?.d || 0)) mieux.set(id, { d, route, gest: nomDuCode(code) });
    }
    for (const [id, m] of mieux) if (m.d >= longueurs.get(id) * PART_MINIMALE) {
      parTroncon.set(id, { mode: 'table', gest: m.gest, route: m.route, classement: m.route[0] === 'A' ? 'Autoroute' : 'Nationale' });
    }
  }

  // 2. Le contact, pour les suites de bretelles restantes
  const touche = new Map();   // bout → [{ rang, gest, route, classement }]
  const noter = (ls, e) => { for (const b of bouts(ls)) { let l = touche.get(b); if (!l) touche.set(b, l = []); l.push(e); } };
  for (const f of classees) {
    const p = f.properties, gest = (p.cpx_gestionnaire || '').trim();
    if (gest) noter(L(f), { rang: estNationale(p) ? 0 : 1, gest, route: numero(p), classement: classement(p) });
  }
  for (const f of libres) { const r = parTroncon.get(f.properties.cleabs); if (r) noter(L(f), { rang: 0, gest: r.gest, route: r.route, classement: r.classement }); }
  // Une bretelle fermée au public (accès de service) n'est rattachée que par la table.
  const reste = libres.filter(f => !parTroncon.has(f.properties.cleabs) && f.properties.acces_vehicule_leger !== 'Restreint aux ayants droit' && f.properties.prive !== true);
  const parent = new Map();
  const racine = k => { if (!parent.has(k)) parent.set(k, k); while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  for (const f of reste) for (const b of bouts(L(f))) parent.set(racine(`t${f.properties.cleabs}`), racine(b));
  const contacts = new Map();
  for (const f of reste) for (const b of bouts(L(f))) { const r = racine(b); let l = contacts.get(r); if (!l) contacts.set(r, l = []); l.push(...(touche.get(b) || [])); }
  for (const f of reste) {
    const l = contacts.get(racine(`t${f.properties.cleabs}`)) || [], rang = l.some(c => c.rang === 0) ? 0 : 1;
    const utiles = l.filter(c => c.rang === rang), gests = [...new Set(utiles.map(c => c.gest))].sort();
    if (gests.length !== 1) { parTroncon.set(f.properties.cleabs, { mode: 'aucun', candidats: gests }); continue; }
    // La route la plus touchée ; à égalité, la première dans l'ordre alphabétique.
    const n = new Map(); for (const c of utiles) n.set(c.route, (n.get(c.route) || 0) + 1);
    const route = [...n].sort((u, v) => v[1] - u[1] || (u[0] < v[0] ? -1 : 1))[0][0], c = utiles.find(x => x.route === route);
    parTroncon.set(f.properties.cleabs, { mode: 'contact', gest: c.gest, route, classement: c.classement });
  }
  for (const [id, r] of parTroncon) km[r.mode] += longueurs.get(id) / 1000;
  return { parTroncon, km };
}

/** Les propriétés d'une bretelle rattachée, comme si la BD TOPO avait donné sa route. Une bretelle rattachée est ouverte au public. */
export function proprietesRattachees(p, r) {
  if (!r || r.mode === 'aucun') return p;
  return { ...p, cpx_classement_administratif: r.classement, cpx_gestionnaire: r.gest, cpx_numero: r.route, prive: false,
    acces_vehicule_leger: p.acces_vehicule_leger === 'Restreint aux ayants droit' ? 'Libre' : p.acces_vehicule_leger };
}
