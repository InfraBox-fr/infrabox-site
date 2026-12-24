// InfraCarto — débroussaillement de tout un réseau : lecture des données, PR, sélection de routes, totaux et tableaux.
// Fonctions pures, sans page ni réseau : essayées par outils/essais-old-reseau.mjs. Format des données : LISEZ-MOI.md.
export const FORMAT = 'infracarto-old-reseau/1';
export const PHRASE = 'L’obligation porte sur toute la bande, même là où rien n’est visible.';
/** Ce que les photos aériennes montrent. « traiter » : la nature entre dans la surface à traiter. L'ordre est celui de l'affichage. */
export const NATURES = [
  { id: 'herbe', nom: 'Herbe', traiter: true }, { id: 'broussaille', nom: 'Broussaille', traiter: true }, { id: 'arbres', nom: 'Arbres', traiter: true }, { id: 'nu', nom: 'Sol nu à vérifier', traiter: true },
  { id: 'agricole', nom: 'Terrain agricole' }, { id: 'rien', nom: 'Rien de visible, à confirmer sur place' },
];
const COTES = { D: 'droite', G: 'gauche', '?': '' };
export const nomCote = (c) => COTES[c] ?? '';

// ═════════ Mots et nombres ═════════
export const fr = (v, d = 1) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Hectares : sans décimale à partir de 100 ; deux décimales sous 0,1, pour ne pas écrire « 0,0 » ; jamais « 0,00 » pour un reste. */
export const ha = (m2, d) => { const v = m2 / 1e4; return v > 0 && v < 0.005 ? '< 0,01' : fr(v, d ?? (Math.round(v) >= 100 ? 0 : v > 0 && v < 0.095 ? 2 : 1)); };
export const laRoute = (r) => (/^A/.test(r) ? `l’${r}` : `la ${r}`);
const majuscule = (t) => t[0].toUpperCase() + t.slice(1);
const DANS = { 13: 'dans les', '04': 'dans les', '05': 'dans les', '06': 'dans les', 34: 'dans l’', 48: 'en', 84: 'dans le', 83: 'dans le', 30: 'dans le' };
export const dansLe = (dep, nom) => { const d = DANS[dep]; return d ? (d.endsWith('’') ? d + nom : `${d} ${nom}`) : `(${nom})`; };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const dateFr = (iso) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ''); return m ? `${+m[3] === 1 ? '1er' : +m[3]} ${MOIS[m[2] - 1]} ${m[1]}` : ''; };
const liste = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l.at(-1)}`);
/** « photos des 16 et 17 avril 2026 », « photos du 2 juin 2025 et du 16 avril 2026 » ; au-delà de trois dates, de la plus ancienne à la plus récente. */
export function photosFr(dates) {
  const l = [...new Set(dates)].filter(Boolean).sort();
  if (l.length > 1 && l.length < 4 && l.every((d) => d.slice(0, 7) === l[0].slice(0, 7))) return `photos des ${liste(l.map((d) => dateFr(d).split(' ')[0]))} ${dateFr(l[0]).split(' ').slice(1).join(' ')}`;
  return !l.length ? '' : l.length === 1 ? `photo du ${dateFr(l[0])}` : l.length <= 3 ? `photos du ${liste(l.map(dateFr)).replace(/, | et /g, (s) => `${s}du `)}` : `photos prises du ${dateFr(l[0])} au ${dateFr(l.at(-1))}`;
}
const parRoute = (a, b) => a[0].localeCompare(b[0]) || parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10) || a.localeCompare(b);

// ═════════ Lecture du fichier d'un gestionnaire ═════════
const cumuler = (plat, pas) => { const r = [], q = new Array(pas).fill(0); for (let i = 0; i < plat.length; i += pas) { for (let k = 0; k < pas; k++) q[k] += plat[i + k]; r.push([...q]); } return r; };

export function lire(json) {
  if (json?.format !== FORMAT || !Array.isArray(json.routes)) throw new Error('Fichier de réseau illisible');
  const routes = new Map();
  for (const x of [...json.routes].sort((a, b) => parRoute(a.nom, b.nom))) {
    const pr = x.pr.flatMap(([dep, ...l]) => Array.from({ length: l.length / 2 }, (_, i) => ({ dep, n: l[2 * i], a: l[2 * i + 1] }))).sort((p, q) => p.a - q.a);
    const tranches = x.t.flatMap(([br, dep, cote, com, photo, s, veg]) => {
      let hm = 0; const l = [];
      for (let i = 0; i < s.length / 3; i++) {
        hm += s[3 * i]; const m2 = s[3 * i + 1], v = veg?.slice(6 * i, 6 * i + 6);
        const t = { route: x.nom, br: !!br, dep, cote, com, hm, photo: json.photos[photo] || null, mesure: !!v, soumis: m2, riverains: s[3 * i + 2], traiter: 0, herbe: 0, broussaille: 0, arbres: 0, nu: 0, agricole: 0, rien: 0 };
        if (v) {                                          // bâti et revêtu : retirés de la surface soumise
          const [bati, rien, agricole, herbe, broussaille, nu] = v, soumis = m2 - bati, traiter = soumis - rien - agricole;
          Object.assign(t, { soumis, rien, agricole, herbe, broussaille, nu, arbres: traiter - herbe - broussaille - nu, traiter, riverains: Math.min(t.riverains, soumis) });
        }
        l.push(t);
      }
      return l;
    });
    const axes = x.axes.map(([cote, plat]) => ({ cote, pts: cumuler(plat, cote === '?' ? 2 : 3).map(([lon, lat, a]) => [lat / 1e5, lon / 1e5, a ?? null]) }));
    routes.set(x.nom, { nom: x.nom, pr, axes, tranches, etendue: x.etendue, min: x.etendue[0]?.[0] ?? 0, max: x.etendue.at(-1)?.[1] ?? 0, deps: [...new Set(pr.map((p) => p.dep))], bretelles: tranches.some((t) => t.br), m2: tranches.reduce((s, t) => s + t.soumis, 0) });
  }
  return { ...json, routes, soumises: [...routes.values()].filter((r) => r.tranches.length).map((r) => r.nom), sans: [...routes.values()].filter((r) => !r.tranches.length).map((r) => r.nom) };
}

// ═════════ Les PR : « 5+300 », « 5 » ═════════
/** « 5+300 », « PR 5 + 300 », « 5 » → { n, d } ; null si ce n'est pas un PR. */
export function lirePR(texte) {
  const m = /^\s*(?:pr)?\s*(\d{1,3})(?:\s*\+\s*(\d{1,4}))?\s*$/i.exec(String(texte ?? ''));
  return m ? { n: +m[1], d: +(m[2] || 0) } : null;
}
export const ecrirePR = (n, d) => (d ? `${n}+${String(d).padStart(3, '0')}` : String(n));
/** L'abscisse d'une route → son PR. « pas » : arrondi de la distance, en mètres. */
export function nomPR(route, a, pas = 1) {
  if (!route.pr.length) return null;
  let i = route.pr.findLastIndex((p) => p.a <= a + pas / 2); if (i < 0) i = 0;
  const p = route.pr[i], d = Math.max(0, Math.round((a - p.a) / pas) * pas), suivant = route.pr[i + 1];
  if (suivant && d && p.a + d >= suivant.a) return { n: suivant.n, d: 0, dep: suivant.dep, texte: String(suivant.n) };
  return { n: p.n, d, dep: p.dep, texte: ecrirePR(p.n, d) };
}
/** Le premier et le dernier point de la route dans un département : { a, b, debut, fin }. */
export function bornesDans(route, dep) {
  const i = route.pr.findIndex((p) => p.dep === dep), j = route.pr.findLastIndex((p) => p.dep === dep); if (i < 0) return null;
  const a = i ? route.pr[i].a : Math.min(route.min, route.pr[0].a), b = j < route.pr.length - 1 ? route.pr[j + 1].a : route.max;
  return { a, b, debut: String(route.pr[i].n), fin: ecrirePR(route.pr[j].n, Math.max(0, Math.round(b - route.pr[j].a))) };
}
/** « du PR 0 au PR 16+915 » ; une route de plusieurs départements : l'étendue dans chacun. */
export function etendueFr(route, departements = {}) {
  if (!route.pr.length) return 'sans PR connu';
  return route.deps.map((d) => { const b = bornesDans(route, d); return `du PR ${b.debut} au PR ${b.fin}${route.deps.length > 1 ? ` ${dansLe(d, departements[d]?.nom || d)}` : ''}`; }).join(', ');
}
/** Un PR écrit → { a } (abscisse) ou { erreur }. « dep » : le département, quand la numérotation y recommence. */
export function abscisse(route, texte, dep, departements = {}) {
  const p = lirePR(texte), nom = laRoute(route.nom);
  if (!p) return { erreur: `« ${String(texte ?? '').trim()} » n’est pas un PR. Écrivez 5+300, ou 5.` };
  const ici = route.pr.filter((x) => x.n === p.n && (!dep || x.dep === dep)), va = `${majuscule(nom)} va ${etendueFr(dep && route.deps.length > 1 ? { ...route, deps: [dep] } : route, departements)}${dep && route.deps.length > 1 ? ` ${dansLe(dep, departements[dep]?.nom || dep)}` : ''}.`;
  if (!ici.length) return { erreur: `Le PR ${p.n} n’est pas sur votre partie de ${nom}. ${va}` };
  if (ici.length > 1) return { erreur: `Le PR ${p.n} existe dans plusieurs départements. Choisissez le département.` };
  const a = ici[0].a + p.d, suivant = route.pr[route.pr.indexOf(ici[0]) + 1];
  if (suivant && a > suivant.a + 20) return { erreur: `${ecrirePR(p.n, p.d)} dépasse le PR ${suivant.n}, qui est ${fr(suivant.a - ici[0].a, 0)} m après le PR ${p.n}.` };
  if (a > route.max + 20) return { erreur: `${ecrirePR(p.n, p.d)} est après la fin de la route. ${va}` };
  return { a: Math.min(a, route.max) };
}

// ═════════ La sélection : une liste de lignes { route, debut, fin, depDebut, depFin, bretelles } ═════════
// debut et fin vides : toute la route. Un seul des deux vide : jusqu'au bout de la route de ce côté.
export const nouvelleLigne = (route, plus = {}) => ({ route, debut: '', fin: '', depDebut: '', depFin: '', bretelles: true, ...plus });
export const entiere = (l) => !String(l.debut).trim() && !String(l.fin).trim();

/** Une ligne → { a, b } ou { erreur, champ, inverses }. */
export function verifier(reseau, l) {
  const r = reseau.routes.get(l.route);
  if (!r) return { erreur: `La route ${l.route} n’est pas dans ce réseau.`, champ: 'route' };
  if (entiere(l)) return { a: r.min, b: r.max };
  if (!r.pr.length) return { erreur: `Les PR de ${laRoute(r.nom)} ne sont pas connus : prenez toute la route.`, champ: 'debut' };
  const lu = (texte, dep, defaut) => (String(texte).trim() ? abscisse(r, texte, r.deps.length > 1 ? dep : '', reseau.departements) : { a: defaut });
  const d = lu(l.debut, l.depDebut, r.min); if (d.erreur) return { ...d, champ: 'debut' };
  const f = lu(l.fin, l.depFin, r.max); if (f.erreur) return { ...f, champ: 'fin' };
  if (d.a > f.a) return { erreur: 'Les PR sont inversés : le début est après la fin.', champ: 'debut', inverses: true };
  if (d.a === f.a) return { erreur: 'Le PR de début et le PR de fin sont au même endroit.', champ: 'fin' };
  return { a: d.a <= r.pr[0].a ? Math.min(d.a, r.min) : d.a, b: f.a };                // avant le premier PR : la route commence là
}

const unir = (l) => { const r = []; for (const [a, b] of [...l].sort((x, y) => x[0] - y[0])) { const q = r.at(-1); if (q && a <= q[1] + 1) q[1] = Math.max(q[1], b); else r.push([a, b]); } return r; };
const couvre = (l, etendue) => etendue.every(([a, b]) => l.some((x) => x[0] <= a + 1 && x[1] >= b - 1));
const recouvre = (l) => { const s = [...l].sort((x, y) => x[0] - y[0]); return s.some((x, i) => i && x[0] < s[i - 1][1] - 1); };

/**
 * Les lignes → ce qui est retenu sur chaque route. Sans ligne : tout le réseau.
 * { tout, lignes: [résultat de verifier], routes: Map(nom → { voie: [[a, b]], bretelles: [[a, b]], entiere, bretellesEntieres }), doubles: [routes dont deux morceaux se recouvrent] }
 */
export function selectionner(reseau, lignes = []) {
  const routes = new Map(), etats = lignes.map((l) => verifier(reseau, l)), doubles = [];
  if (!lignes.length) for (const r of reseau.routes.values()) routes.set(r.nom, { voie: r.etendue, bretelles: r.etendue, entiere: true, bretellesEntieres: true });
  for (const nom of new Set(lignes.map((l) => l.route))) {
    const r = reseau.routes.get(nom), miennes = lignes.map((l, i) => ({ l, e: etats[i] })).filter(({ l, e }) => l.route === nom && !e.erreur); if (!r || !miennes.length) continue;
    const tous = miennes.map(({ e }) => [e.a, e.b]), voie = unir(tous), bretelles = unir(miennes.filter(({ l }) => l.bretelles).map(({ e }) => [e.a, e.b]));
    if (recouvre(tous)) doubles.push(nom);
    const plein = (l, choix) => (r.etendue.length ? couvre(l, r.etendue) : choix.length > 0);
    routes.set(nom, { voie, bretelles, entiere: plein(voie, miennes), bretellesEntieres: plein(bretelles, miennes.filter(({ l }) => l.bretelles)) });
  }
  return { tout: !lignes.length, lignes: etats, routes, doubles };
}

/** Les tranches retenues, avec la part de chacune (une tranche coupée par un PR compte au prorata). Sans PR connu : seulement avec toute la route. */
export function retenir(reseau, s) {
  const l = [];
  for (const [nom, q] of s.routes) for (const t of reseau.routes.get(nom).tranches) {
    const part = t.hm < 0 ? +(t.br ? q.bretellesEntieres : q.entiere) : Math.min(1, (t.br ? q.bretelles : q.voie).reduce((x, [a, b]) => x + Math.max(0, Math.min(b, t.hm * 100 + 100) - Math.max(a, t.hm * 100)), 0) / 100);
    if (part > 0) l.push({ t, part });
  }
  return l;
}

const MESURES = ['soumis', 'traiter', 'riverains', ...NATURES.map((n) => n.id)];
const vide = () => ({ ...Object.fromEntries(MESURES.map((m) => [m, 0])), mesure: 0, photos: new Set(), routes: new Set(), communes: new Set(), deps: new Set() });
export function total(retenues) {
  const r = vide();
  for (const { t, part } of retenues) { for (const m of MESURES) r[m] += t[m] * part; if (t.mesure) r.mesure += t.soumis * part; if (t.photo) r.photos.add(t.photo); r.routes.add(t.route); r.communes.add(t.com); r.deps.add(t.dep); }
  return r;
}
/** La part lourde de « à traiter » : « dont 119 ha de broussaille et d’arbres ». */
export const ligneux = (x) => x.broussaille + x.arbres;
export const dontFr = (x) => `dont ${ha(ligneux(x))} ha de broussaille et d’arbres`;
/** Ce que l'arrêté d'un département laisse en doute, pour les seuls départements de la sélection. */
export const reserves = (reseau, x) => [...x.deps].sort().map((d) => reseau.departements[d]?.reserve).filter(Boolean);
/** « 5,2 » ; « sur 6,0 regardés » quand une partie seulement a été regardée ; null si rien ne l'a été. */
export const traiterFr = (x, d) => { const e = etatVegetation(x); return e === 'absent' && x.soumis ? null : { valeur: ha(x.traiter, d), sur: e === 'partiel' ? `sur ${ha(x.mesure, d)} regardés` : '' }; };
/** Ce qui s'écrit à la place d'un « à traiter » inconnu : un tiret pour un petit reste (600 m² au plus) dans une sélection regardée. */
export const inconnu = (tot, x) => (etatVegetation(tot) === 'complet' && x.soumis <= 600 ? '–' : 'en préparation');
/** La végétation d'un total est-elle connue ? « complet » (à 2 % près, ou à 600 m² près : invisible au dixième d'hectare), « partiel » ou « absent ». */
export const etatVegetation = (x) => { const reste = x.soumis - x.mesure; return !x.mesure ? 'absent' : reste <= 0.02 * x.soumis || (reste <= 600 && reste <= 0.2 * x.soumis) ? 'complet' : 'partiel'; };

const ranger = (retenues, cle) => { const m = new Map(); for (const x of retenues) { const k = cle(x.t); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

/** Le tableau par route : { route, pr: « 0 → 16+915 », total, voie, bretelles, sansPR }. */
export function parRoutes(reseau, s, retenues) {
  return [...ranger(retenues, (t) => t.route)].map(([nom, l]) => {
    const r = reseau.routes.get(nom), q = s.routes.get(nom);
    return { route: nom, pr: q.entiere ? (r.pr.length ? 'toute la route' : 'PR non connus') : intervallesFr(r, q.voie), total: total(l), voie: total(l.filter((x) => !x.t.br)), bretelles: total(l.filter((x) => x.t.br)), sansPR: total(l.filter((x) => x.t.hm < 0)).soumis };
  });
}
export const intervallesFr = (r, l) => l.map(([a, b]) => { const p = nomPR(r, a), q = nomPR(r, b); return `${p.texte} → ${q.texte}`; }).join(' ; ');

/** Les morceaux d'un seul tenant, par côté : tranches de 100 m qui se touchent, coupées aux PR de la sélection. */
export function morceaux(reseau, s, retenues) {
  const r = [];
  for (const [, l] of ranger(retenues, (t) => [t.route, +t.br, t.dep, t.cote].join('|'))) {
    l.sort((a, b) => a.t.hm - b.t.hm); let q = null;
    const fermer = () => { if (q) r.push(finir(reseau, s, q)); };
    for (const x of l) { if (!q || x.t.hm > q.at(-1).t.hm + 1 || (x.t.hm >= 0) !== (q[0].t.hm >= 0) || coupee(s, q.at(-1), x)) { fermer(); q = []; } q.push(x); }
    fermer();
  }
  const rang = [...reseau.routes.keys()];
  return r.sort((a, b) => rang.indexOf(a.route) - rang.indexOf(b.route) || a.br - b.br || (a.a ?? 1e9) - (b.a ?? 1e9) || a.cote.localeCompare(b.cote));
}
const intervallesDe = (s, t) => { const q = s.routes.get(t.route); return t.br ? q.bretelles : q.voie; };
/** Deux tranches voisines, mais séparées par un trou de la sélection. */
const coupee = (s, x, y) => x.t.hm >= 0 && x.t.hm !== y.t.hm && !intervallesDe(s, x.t).some(([a, b]) => a < x.t.hm * 100 + 100 && b > y.t.hm * 100);
function finir(reseau, s, l) {
  const { route, br, dep, cote, hm } = l[0].t, r = reseau.routes.get(route), base = { route, br, dep, cote, total: total(l) };
  const communes = [...new Set(l.map((x) => x.t.com))].map((c) => reseau.communes[c]).filter(Boolean);
  if (hm < 0) return { ...base, communes, a: null, b: null, debut: '', fin: '', longueur: null };
  const dans = intervallesDe(s, l[0].t).filter(([a, b]) => a < l.at(-1).t.hm * 100 + 100 && b > hm * 100);
  const a = Math.max(hm * 100, dans[0]?.[0] ?? 0), b = Math.min(l.at(-1).t.hm * 100 + 100, dans.at(-1)?.[1] ?? 1e9);
  const pas = (x) => (x % 100 || x === r.max ? 1 : 100);                                        // une limite choisie s'écrit au mètre, une limite de tranche à 100 m près
  return { ...base, communes, a, b, debut: nomPR(r, a, pas(a)).texte, fin: nomPR(r, b, pas(b)).texte, longueur: Math.round(b - a) };
}

export function parCommunes(reseau, retenues) {
  return [...ranger(retenues, (t) => t.com)].map(([com, l]) => { const x = total(l); return { insee: com, nom: reseau.communes[com] || 'Commune non située', routes: [...x.routes].sort(parRoute), total: x }; });
}

/** Ce que la sélection contient, en une phrase par ligne : « A55, du PR 5+300 au PR 12, sans les bretelles ». */
export function direLigne(reseau, l) {
  const r = reseau.routes.get(l.route), dep = (d) => (r?.deps.length > 1 && d ? ` (${reseau.departements[d]?.nom || d})` : '');
  const quoi = entiere(l) ? 'toute la route' : `${String(l.debut).trim() ? `du PR ${ecrit(l.debut)}${dep(l.depDebut)}` : 'du début de la route'} ${String(l.fin).trim() ? `au PR ${ecrit(l.fin)}${dep(l.depFin)}` : 'à la fin de la route'}`;
  return `${l.route}, ${quoi}${!r?.bretelles ? '' : l.bretelles ? ', avec les bretelles' : ', sans les bretelles'}`;
}
const ecrit = (t) => { const p = lirePR(t); return p ? ecrirePR(p.n, p.d) : String(t).trim(); };
export function direSelection(reseau, lignes, nom = '') {
  const valides = lignes.filter((l) => !verifier(reseau, l).erreur);
  const titre = String(nom).trim() || (!lignes.length ? 'Tout le réseau' : [...new Set(valides.map((l) => l.route))].join(', ') || 'Aucune route');
  return { titre, lignes: !lignes.length ? ['Toutes les routes, avec leurs bretelles'] : valides.map((l) => direLigne(reseau, l)) };
}

// ═════════ Contours : lus à la demande, coupés aux PR de la sélection ═════════
/** Le fichier d'une route → [{ br, dep, cote, a, b, anneaux: [[[lon, lat], …], …] }] (le premier anneau est le tour, les autres des trous). */
export const lireContours = (json) => json.bandes.map(([br, dep, cote, a, b, l]) => ({ br: !!br, dep, cote, a, b, anneaux: l.map((x) => cumuler(x, 2).map(([lon, lat]) => [lon / 1e6, lat / 1e6])) }));

/** L'abscisse d'un point : celle du point le plus proche de l'axe. */
export function abscisseDe(route, lon, lat) {
  const k = Math.cos(lat * Math.PI / 180); let mieux = Infinity, a = null;
  for (const { cote, pts } of route.axes) if (cote !== '?') for (let i = 1; i < pts.length; i++) {
    const [y0, x0, a0] = pts[i - 1], [y1, x1, a1] = pts[i], ux = (x1 - x0) * k, uy = y1 - y0, vx = (lon - x0) * k, vy = lat - y0, n = ux * ux + uy * uy;
    const t = n ? Math.max(0, Math.min(1, (vx * ux + vy * uy) / n)) : 0, d = (vx - t * ux) ** 2 + (vy - t * uy) ** 2;
    if (d < mieux) { mieux = d; a = a0 + t * (a1 - a0); }
  }
  return a;
}
/** Un anneau coupé entre deux abscisses (Sutherland et Hodgman, sur l'abscisse des sommets : une route en lacets reste bien coupée). */
export function couper(route, anneau, a, b) {
  let l = anneau.map(([x, y]) => [x, y, abscisseDe(route, x, y)]);
  for (const [limite, dedans] of [[a, (q) => q[2] >= a], [b, (q) => q[2] <= b]]) {
    const s = [];
    l.forEach((q, i) => {
      const p = l[(i + l.length - 1) % l.length], dq = dedans(q), dp = dedans(p);
      if (dq !== dp) { const t = (limite - p[2]) / (q[2] - p[2]); s.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), limite]); }
      if (dq) s.push(q);
    });
    l = s;
  }
  return l.length >= 3 ? l.map(([x, y]) => [x, y]) : null;
}
/** Les contours de la sélection sur une route : [{ br, dep, cote, a, b, anneaux }]. */
export function contoursRetenus(reseau, s, nom, contours) {
  const q = s.routes.get(nom), route = reseau.routes.get(nom), r = []; if (!q) return r;
  for (const c of contours) for (const [a, b] of c.br ? q.bretelles : q.voie) {
    if (c.b <= a || c.a >= b) continue;
    if (c.a >= a - 1 && c.b <= b + 1) { r.push(c); continue; }
    const tour = couper(route, c.anneaux[0], a, b);
    if (tour) r.push({ ...c, a: Math.max(a, c.a), b: Math.min(b, c.b), anneaux: [tour, ...c.anneaux.slice(1).map((x) => couper(route, x, a, b)).filter(Boolean)] });
  }
  return r;
}
/** Surface d'un contour, en m² (projection locale) : pour les essais. */
export const aire = (c) => c.anneaux.reduce((s, l, i) => {
  const k = Math.cos(l[0][1] * Math.PI / 180) * 111320, h = 111180; let x = 0;
  l.forEach(([x1, y1], j) => { const [x0, y0] = l[(j + l.length - 1) % l.length]; x += ((x0 - l[0][0]) * (y1 - l[0][1]) - (x1 - l[0][0]) * (y0 - l[0][1])) * k * h; });
  return s + (i ? -1 : 1) * Math.abs(x) / 2;
}, 0);

/** Le tracé d'un morceau le long de la route, pour la carte : [[lat, lon], …], sur la chaussée de son côté quand il y en a deux. */
export function trace(route, m) {
  if (m.a === null) return route.axes.filter((x) => x.cote === '?').map((x) => x.pts.map(([y, x]) => [y, x]));
  const de = (cotes) => route.axes.filter((x) => cotes.includes(x.cote)).map((x) => tronquer(x.pts, m.a, m.b)).filter((l) => l.length > 1);
  const siens = de([m.cote, 'I']); return siens.length ? siens : de(['D', 'G', 'I']).slice(0, 1);
}
function tronquer(pts, a, b) {
  const s = [];
  for (let i = 0; i < pts.length; i++) {
    const [y, x, q] = pts[i], p = pts[i - 1];
    if (p) for (const c of [a, b]) if (p[2] < c && q > c) { const t = (c - p[2]) / (q - p[2]); s.push([p[0] + t * (y - p[0]), p[1] + t * (x - p[1])]); }
    if (q >= a && q <= b) s.push([y, x]);
  }
  return s;
}
