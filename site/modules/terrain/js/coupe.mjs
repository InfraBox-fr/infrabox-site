// InfraCarto — mouvements de terrain : le terrain en coupe, de A à B. En haut, le relief avant et après ; dessous, à la même place, de combien
// la hauteur a changé. Deux dessins plutôt que deux échelles sur un seul. Les nombres sont aussi donnés en tableau.
import { nombre } from './textes.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const s = (nom, a = {}, texte) => { const e = document.createElementNS(SVG, nom); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (texte !== undefined) e.textContent = texte; return e; };
const signe = (v) => `${v < 0 ? '−' : '+'}${nombre(Math.abs(v), 1)} m`;
const rond = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= v * .999) || 10 * p; };

/** Les échelles : même échelle en long et en hauteur si le relief le permet, sinon les hauteurs sont agrandies d'un nombre rond, qui est écrit. */
export function echelles(p, largeur, marge = 34) {
  const L = (p.avant.length - 1) * p.pas, tous = [...p.avant, ...p.apres], bas = Math.min(...tous), haut = Math.max(...tous), H = Math.max(.5, haut - bas);
  let kx = (largeur - 2 * marge) / L, fois = 1; if (H * kx > 190) kx = 190 / H; else fois = [10, 5, 4, 3, 2, 1].find((f) => H * kx * f <= 130) || 1; return { L, bas, haut, kx, ky: kx * fois, fois, marge };
}
export function dessinerCoupe(p, { largeur = 460, avant = 'avant', apres = 'après' } = {}) {
  const E = echelles(p, largeur), n = p.avant.length, x0 = (largeur - E.L * E.kx) / 2, x = (i) => x0 + i * p.pas * E.kx, h1 = (E.haut - E.bas) * E.ky, y0 = 26, y = (v) => y0 + (E.haut - v) * E.ky, ecart = p.apres.map((v, i) => v - p.avant[i]);
  const min = Math.min(0, ...ecart), max = Math.max(0, ...ecart), kd = 74 / Math.max(.6, max - min), d0 = y0 + h1 + 50, z = d0 + max * kd, H = d0 + (max - min) * kd + 40, f = (v) => v.toFixed(1), trace = (t, g) => t.map((v, i) => `${i ? 'L' : 'M'}${f(x(i))} ${f(g(v))}`).join('');
  const g = s('svg', { viewBox: `0 0 ${largeur} ${Math.ceil(H)}`, width: largeur, height: Math.ceil(H), role: 'img', 'aria-label': `Coupe du terrain sur ${Math.round(E.L)} mètres. Plus forte baisse : ${nombre(Math.abs(min), 1)} mètre. Plus forte hausse : ${nombre(max, 1)} mètre.` });
  g.append(s('path', { class: 'sol', d: `${trace(p.apres, y)}L${f(x(n - 1))} ${f(y0 + h1 + 8)}L${f(x(0))} ${f(y0 + h1 + 8)}Z` }));
  // entre les deux reliefs, puis de part et d'autre de zéro : la même couleur dit la même chose
  for (const [classe, garde] of [['a-perte', (v) => Math.min(0, v)], ['a-gain', (v) => Math.max(0, v)]]) {
    const l = ecart.map(garde); if (!l.some((v) => Math.abs(v) > .15)) continue; const boucle = (h, b) => `${trace(h, (v) => v)}${b.map((v, i) => [i, v]).reverse().map(([i, v]) => `L${f(x(i))} ${f(v)}`).join('')}Z`;
    g.append(s('path', { class: classe, 'fill-opacity': .45, d: boucle(p.avant.map(y), p.avant.map((v, i) => y(v + l[i]))) }), s('path', { class: classe, d: boucle(l.map(() => z), l.map((v) => z - v * kd)) }));
  }
  g.append(s('path', { class: 'avant', d: trace(p.avant, y) }), s('path', { class: 'apres', d: trace(p.apres, y) }), s('line', { class: 'grille', x1: x(0), x2: x(n - 1), y1: z, y2: z }));
  g.append(s('text', { x: x(0), y: 14, class: 'fort', 'text-anchor': 'middle' }, 'A'), s('text', { x: x(n - 1), y: 14, class: 'fort', 'text-anchor': 'middle' }, 'B'), s('text', { x: 0, y: d0 - 14 }, 'De combien la hauteur a changé'));
  const dire = (i, haut) => { const v = ecart[i], c = Math.min(largeur - 24, Math.max(24, x(i))); g.append(s('text', { x: c, y: haut ? z - v * kd - 5 : z - v * kd + 14, class: 'fort', 'text-anchor': 'middle' }, signe(v))); };
  if (min < -.25) dire(ecart.indexOf(min), false); if (max > .25) dire(ecart.indexOf(max), true);
  const pasTexte = rond(E.L / 4.5), bas = H - 6; for (let d = 0; d <= E.L + .1; d += pasTexte) { const c = x0 + d * E.kx; g.append(s('line', { class: 'grille', x1: c, x2: c, y1: z - 3, y2: z + 3 })); if (c < largeur - 18) g.append(s('text', { x: Math.max(14, c), y: bas, 'text-anchor': 'middle' }, `${d} m`)); }

  const boite = document.createElement('div'); boite.className = 'coupe'; const cle = document.createElement('p'); cle.className = 'cle';
  const lu = document.createElement('p'); lu.className = 'lu'; const curseur = s('line', { class: 'curseur', y1: y0 - 6, y2: H - 22, x1: -9, x2: -9 }); g.append(curseur);
  for (const [c, t] of [['av', `relief ${avant}`], ['', `relief ${apres}`]]) { const e = document.createElement('span'), i = document.createElement('i'); i.className = c; e.append(i, t); cle.append(e); }
  const aide = E.fois > 1 ? `Hauteurs du relief agrandies ${E.fois} fois. ` : ''; lu.textContent = `${aide}Touchez la coupe pour lire les hauteurs.`;
  const lire = (e) => { const r = g.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) * largeur / r.width - x0) / (p.pas * E.kx)))); curseur.setAttribute('x1', x(i)); curseur.setAttribute('x2', x(i)); lu.textContent = `À ${Math.round(i * p.pas)} m de A : ${nombre(p.avant[i], 1)} m avant, ${nombre(p.apres[i], 1)} m après (${signe(ecart[i])}).`; };
  g.addEventListener('pointermove', lire); g.addEventListener('pointerdown', lire);
  const d = document.createElement('details'), r = document.createElement('summary'), t = document.createElement('table'), pasT = Math.max(1, Math.round(n / 14)); r.textContent = 'Voir les hauteurs en tableau';
  const rang = (c, l) => { const tr = document.createElement('tr'); for (const v of l) { const k = document.createElement(c); if (c === 'th') k.scope = 'col'; k.textContent = v; tr.append(k); } return tr; }, tete = document.createElement('thead'), corps = document.createElement('tbody');
  tete.append(rang('th', ['Depuis A', 'Avant', 'Après', 'Écart'])); for (let i = 0; i < n; i += pasT) corps.append(rang('td', [`${Math.round(i * p.pas)} m`, `${nombre(p.avant[i], 1)} m`, `${nombre(p.apres[i], 1)} m`, signe(ecart[i])]));
  t.append(tete, corps); d.append(r, t); boite.append(cle, g, lu, d); return boite;
}
