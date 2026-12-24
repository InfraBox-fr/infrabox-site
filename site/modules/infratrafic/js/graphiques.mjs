// Graphiques en SVG maison (sans bibliothèque) : barres heure par heure, une couleur par sens,
// la plage des travaux surlignée en jaune. Couleurs : les variables de la charte (css/infratrafic.css).

const NS = "http://www.w3.org/2000/svg";
export const COULEURS_SENS = ["var(--sens1)", "var(--sens2)"];
const nf = new Intl.NumberFormat("fr-FR");

function el(nom, attrs, texte) {
  const e = document.createElementNS(NS, nom);
  for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
  if (texte !== undefined) e.textContent = texte;
  return e;
}

function pasLisible(max) {
  return [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((p) => max / p <= 5) || 10000;
}

/**
 * series : [[24 valeurs], …] ; actives : [24 booléens] (bande jaune) ; options : largeur, hauteur, unite,
 * format (valeur → texte des infobulles), compact (sans axes) ; pasHeures (heures entre deux graduations, 3 par défaut)
 * et tailleTexte (taille des textes, en unités du dessin ; par défaut 12, et 10 pour le petit graphique) : passe mobile,
 * lot 4 — au téléphone le dessin prend la largeur affichée, et 12 unités font 12 px à l'écran.
 */
export function barres(svg, series, actives, { largeur = 900, hauteur = 300, unite = "", format = (v) => nf.format(Math.round(v)), compact = false, pasHeures = 3, tailleTexte = null } = {}) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  svg.setAttribute("viewBox", `0 0 ${largeur} ${hauteur}`);
  const g = compact ? { l: 4, r: 4, t: 6, b: 18 } : { l: 62, r: 10, t: 26, b: 30 };
  const W = largeur - g.l - g.r, H = hauteur - g.t - g.b;
  const max = Math.max(1e-9, ...series.flat());
  const pas = pasLisible(max);
  const haut = Math.max(pas, Math.ceil(max / pas) * pas);
  const x = (h) => g.l + (h * W) / 24, y = (v) => g.t + H - (v / haut) * H;
  (actives || []).forEach((a, h) => {
    if (a) svg.appendChild(el("rect", { x: x(h), y: g.t, width: W / 24 + 0.5, height: H, fill: "var(--ch-jaune)", opacity: 0.6 }));
  });
  if (!compact) {
    for (let v = 0; v <= haut + 1e-9; v += pas) {
      svg.appendChild(el("line", { x1: g.l, x2: g.l + W, y1: y(v), y2: y(v), stroke: "var(--ch-gris-200)" }));
      svg.appendChild(el("text", { x: g.l - 8, y: y(v) + 4, "text-anchor": "end", "font-size": tailleTexte || 12, fill: "var(--ch-gris-500)" }, nf.format(v)));
    }
    svg.appendChild(el("text", { x: g.l, y: 14, "font-size": tailleTexte || 12, fill: "var(--ch-gris-500)" }, unite));
  }
  for (let h = 0; h <= 24; h += pasHeures) {
    svg.appendChild(el("text", { x: x(h), y: hauteur - (compact ? 4 : 8), "text-anchor": h === 0 && tailleTexte ? "start" : h === 24 && tailleTexte ? "end" : "middle", "font-size": tailleTexte || (compact ? 10 : 12), fill: "var(--ch-gris-500)" }, `${h} h`));
  }
  const n = series.length, bw = ((W / 24) * 0.8) / n;
  series.forEach((serie, s) => {
    serie.forEach((v, h) => {
      if (!(v > 0)) return;
      const r = el("rect", { x: x(h) + (W / 24) * 0.1 + s * bw, y: y(v), width: bw, height: g.t + H - y(v), fill: COULEURS_SENS[s % 2], rx: 1.5 });
      r.appendChild(el("title", {}, `${h} h – ${h + 1} h : ${format(v)}`));
      svg.appendChild(r);
    });
  });
  svg.appendChild(el("line", { x1: g.l, x2: g.l + W, y1: g.t + H, y2: g.t + H, stroke: "var(--ch-gris-500)" }));
}
