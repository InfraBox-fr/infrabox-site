// Le dessin de l'image d'aperçu (1200 × 630, PNG) : un SVG écrit ici, rendu par resvg.
// - resvg (@resvg/resvg-wasm), licence MPL-2.0 : la version WebAssembly, la même sur toute machine, sans module natif ;
// - Inter, licence SIL Open Font License 1.1 : netlify/polices/ (outils/apercu/preparer_polices.mjs). Le visiteur n'en charge rien.
// Couleurs et logo : la charte (site/commun/charte.css, site/favicon.svg). Une messagerie montre l'image en petit : trois
// chiffres au plus, rien sous 22 px.
import { type Apercu, lireDuDepot } from "./partage.mts";

const NUIT = "#0f172a", JAUNE = "#fde047", BLANC = "#fff", GRIS_300 = "#cbd5e1", GRIS_600 = "#475569", GRIS_700 = "#334155", GRIS_200 = "#e2e8f0";
const MARGE = 64, LARGEUR = 1200, HAUTEUR = 630, UTILE = LARGEUR - 2 * MARGE;
type Graisse = 600 | 900;
type Outils = { polices: Uint8Array[]; largeurs: Record<Graisse, Record<string, number>>; logo: string };

let prets: Promise<Outils> | null = null;
/** Lu une fois par instance de la fonction ; en cas d'échec, l'appel suivant réessaie. */
const outils = () => (prets ??= preparer().catch((e) => { prets = null; throw e; }));
let moteur: typeof import("@resvg/resvg-wasm") | null = null;
async function preparer(): Promise<Outils> {
  const lire = async (chemin: string) => { const f = await lireDuDepot(chemin); if (!f) throw new Error(`fichier absent : ${chemin}`); return f; };
  const [wasm, gras, demi, largeurs, logo] = await Promise.all(["node_modules/@resvg/resvg-wasm/index_bg.wasm", "netlify/polices/Inter-900.ttf", "netlify/polices/Inter-600.ttf", "netlify/polices/largeurs.json", "site/favicon.svg"].map(lire));
  const resvg = await import("@resvg/resvg-wasm");      // au premier dessin seulement : le reste du site se charge et s'essaie sans ce paquet
  if (!moteur) { await resvg.initWasm(wasm); moteur = resvg; }
  const enTexte = (f: Uint8Array) => new TextDecoder().decode(f);
  return { polices: [gras, demi], largeurs: JSON.parse(enTexte(largeurs)), logo: enTexte(logo).replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "") };
}

/** Coupe après une espace ou un trait d'union, en « lignes » lignes au plus ; null si le texte n'y tient pas. */
export function couper(texte: string, mesure: (s: string) => number, largeur: number, lignes: number): string[] | null {
  const r: string[] = [""];
  for (const mot of texte.match(/[^ -]*(?:-+|[ ]+|$)/g)!.filter(Boolean)) {
    const suite = r[r.length - 1] + mot;
    if (mesure(suite.trimEnd()) <= largeur) { r[r.length - 1] = suite; continue; }
    if (!r[r.length - 1] || r.length === lignes) return null;
    r.push(mot);
    if (mesure(mot.trimEnd()) > largeur) return null;
  }
  return r.map((s) => s.trimEnd());
}

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Le SVG d'une commune ; sans commune (« null »), celui de tout le site. */
export function svg(a: Apercu | null, { largeurs, logo }: Outils): string {
  const mesure = (graisse: Graisse, taille: number) => (s: string) => [...s].reduce((t, c) => t + (largeurs[graisse][c] ?? 600), 0) * taille / 1000;
  const ligne = (x: number, y: number, taille: number, graisse: Graisse, couleur: string, s: string, fin = false) =>
    `<text x="${x}" y="${Math.round(y)}" font-family="Inter" font-size="${taille}" font-weight="${graisse}" fill="${couleur}"${fin ? ' text-anchor="end"' : ""}>${xml(s)}</text>`;
  /** La plus grande taille qui tient : une ligne d'abord, deux ensuite. */
  const ajuster = (s: string, graisse: Graisse, largeur: number, essais: [number, number][]) => {
    for (const [taille, lignes] of essais) { const l = couper(s, mesure(graisse, taille), largeur, lignes); if (l) return { taille, lignes: l }; }
    return { taille: essais[essais.length - 1][0], lignes: [s] };
  };
  const o: string[] = [`<rect width="${LARGEUR}" height="${HAUTEUR}" fill="${NUIT}"/>`,
    `<g transform="translate(${MARGE} 48) scale(.64)">${logo}</g>`, ligne(MARGE + 82, 94, 40, 900, BLANC, "InfraCarto"), ligne(LARGEUR - MARGE, 100, 64, 900, JAUNE, "Gratuit", true)];

  if (!a) {
    ["Les données de votre", "collectivité, en deux clics"].forEach((s, k) => o.push(ligne(MARGE, 282 + 88 * k, 78, 900, BLANC, s)));
    ["Cartes, documents et outils", "pour les services techniques"].forEach((s, k) => o.push(ligne(MARGE, 480 + 52 * k, 40, 600, GRIS_300, s)));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LARGEUR} ${HAUTEUR}">${o.join("")}</svg>`;
  }

  // Le nom et le département, centrés en hauteur entre la marque et le bandeau blanc
  const nom = ajuster(a.nom, 900, UTILE, [[112, 1], [100, 1], [88, 1], [76, 2], [68, 2], [60, 2], [52, 2]]), pas = nom.taille * 1.08, haut = nom.lignes.length * pas + 50;
  const y0 = 128 + (366 - 128 - haut) / 2;
  nom.lignes.forEach((s, k) => o.push(ligne(MARGE, y0 + nom.taille * .84 + k * pas, nom.taille, 900, BLANC, s)));
  o.push(ligne(MARGE, y0 + nom.lignes.length * pas + 34, 36, 600, GRIS_300, a.situation));

  // Le bandeau blanc : les chiffres de la commune, puis ce qu'il y a d'autre s'il reste de la place
  o.push(`<rect y="376" width="${LARGEUR}" height="${HAUTEUR - 376}" fill="${BLANC}"/>`);
  const ecart = 44, colonne = (UTILE - 2 * ecart) / 3, x = (k: number) => MARGE + k * (colonne + ecart), bas = a.osm ? 0 : 14;
  const filet = (k: number) => { if (k) o.push(`<rect x="${Math.round(x(k) - ecart / 2)}" y="${412 + bas}" width="2" height="144" fill="${GRIS_200}"/>`); };
  // Une même taille pour les trois nombres, une même taille pour les trois noms : celle du plus long
  const taille = (textes: string[], graisse: Graisse, essais: [number, number][]) => Math.min(...textes.map((s) => ajuster(s, graisse, colonne, essais).taille));
  const grand = taille(a.chiffres.map((c) => c.nombre), 900, [[80, 1], [72, 1], [64, 1], [56, 1]]), petit = taille(a.chiffres.map((c) => c.nom), 600, [[33, 2], [30, 2], [27, 3]]);
  a.chiffres.forEach((c, k) => {
    filet(k); o.push(ligne(x(k), 468 + bas, grand, 900, NUIT, c.nombre));
    ajuster(c.nom, 600, colonne, [[petit, 3]]).lignes.forEach((s, i) => o.push(ligne(x(k), 511 + bas + i * petit * 1.18, petit, 600, GRIS_700, s)));
  });
  const k = a.chiffres.length;
  if (k < 3) {
    filet(k);
    const p = ajuster("Des cartes, des documents et des outils pour les services techniques", 600, k ? LARGEUR - MARGE - x(k) : 900, k === 2 ? [[33, 4], [30, 4]] : [[44, 3], [40, 3]]);
    const pas = p.taille * 1.25, y = (k ? 484 + bas : 503) - p.lignes.length * pas / 2;
    p.lignes.forEach((s, i) => o.push(ligne(x(k), y + p.taille * .98 + i * pas, p.taille, 600, NUIT, s)));
  }
  // À côté de notre relevé, la phrase dit lequel des chiffres vient des bénévoles
  const notes = a.chiffres.filter((c) => c.osm).map((c) => c.nom).join(", "), melange = a.chiffres.some((c) => c.nom.includes("InfraCarto"));
  if (a.osm) o.push(ligne(MARGE, 604, 22, 600, GRIS_600, `${melange ? `${notes[0].toUpperCase()}${notes.slice(1)} : points` : "Points"} déjà notés par des bénévoles, à compléter. © contributeurs OpenStreetMap`));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LARGEUR} ${HAUTEUR}">${o.join("")}</svg>`;
}

export async function dessiner(a: Apercu | null): Promise<Uint8Array<ArrayBuffer>> {
  const pret = await outils(), rendu = new moteur!.Resvg(svg(a, pret), { font: { fontBuffers: pret.polices, defaultFontFamily: "Inter" } });
  try { const image = rendu.render(); try { return new Uint8Array(image.asPng()); } finally { image.free(); } } finally { rendu.free(); }
}
