// Aides communes aux essais des schémas de signalisation (outils/essais-schemas-communes.mjs, outils/essais-schemas-routes.mjs) :
// lecture d'un dessin SVG (forme, points, textes) et d'un .docx. Pas une suite d'essais : ce fichier ne lance rien.
import zlib from 'node:zlib';

export const textesDuDessin = (x, o) => [...x.dessin(o).matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, ' '));
// Un code écrit en entier ; l'étoile (« AK3* », selon le besoin) est permise dans le dessin, exigée si l'entrée la porte
export const porte = (textes, code) => textes.some(t => new RegExp(`(^|[^A-Za-z0-9])${code.replace('*', '\\*')}($|[^A-Za-z0-9])`).test(t));

// XML bien formé : balises équilibrées, une racine, aucun « < » ni « & » nu.
export function xmlBienForme(x) {
  const s = x.replace(/^<\?xml[^?]*\?>\s*/, ''), pile = []; let racines = 0, m;
  const amp = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)|(<)/g;
  while ((m = re.exec(s))) {
    if (m[6]) throw new Error(`« < » nu à ${m.index} : ${s.slice(m.index, m.index + 60)}`);
    if (m[5] !== undefined) { if (amp.test(m[5])) throw new Error(`« & » nu : ${m[5].slice(0, 60)}`); if (!pile.length && m[5].trim()) throw new Error('texte hors de la racine'); continue; }
    if (amp.test(m[3])) throw new Error(`« & » nu dans un attribut de <${m[2]}>`);
    if (m[1]) { const o = pile.pop(); if (o !== m[2]) throw new Error(`</${m[2]}> ferme <${o}>`); continue; }
    if (!pile.length) racines++;
    if (!m[4]) pile.push(m[2]);
  }
  if (pile.length) throw new Error(`non fermées : ${pile.join(', ')}`);
  if (racines !== 1) throw new Error(`${racines} racines`);
}

// Points d'un dessin (rect, ligne, cercle, texte, polygone, tracés M L H V Z et leurs formes relatives ; bouts des courbes),
// déplacés par les « transform » des groupes et des éléments.
const IDENTITE = [1, 0, 0, 1, 0, 0];
const produit = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function matrice(t) {
  let r = IDENTITE;
  for (const m of String(t || '').matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const v = m[2].trim().split(/[\s,]+/).map(Number), c = Math.cos(v[0] * Math.PI / 180), s = Math.sin(v[0] * Math.PI / 180);
    if (v.some(x => !Number.isFinite(x))) throw new Error(`transform illisible : ${m[0]}`);
    const un = { translate: () => [1, 0, 0, 1, v[0], v[1] || 0], scale: () => [v[0], 0, 0, v[1] ?? v[0], 0, 0], matrix: () => v,
      rotate: () => (v.length > 1 ? produit(produit([1, 0, 0, 1, v[1], v[2]], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -v[1], -v[2]]) : [c, s, -s, c, 0, 0]) }[m[1]];
    if (!un) throw new Error(`transform inattendu : ${m[1]}`);
    r = produit(r, un());
  }
  return r;
}
function pointsTrace(d) {
  const pts = []; let x = 0, y = 0, x0 = 0, y0 = 0;
  const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  for (const m of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const C = m[1].toUpperCase(), rel = m[1] !== C, n = ARGS[C], v = (m[2].match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
    if (n === undefined || (n ? v.length % n || !v.length : v.length)) throw new Error(`tracé illisible : ${m[0].slice(0, 40)}`);
    if (C === 'Z') { [x, y] = [x0, y0]; continue; }
    for (let i = 0; i < v.length; i += n) {
      if (C === 'H') x = rel ? x + v[i] : v[i]; else if (C === 'V') y = rel ? y + v[i] : v[i];
      else { x = (rel ? x : 0) + v[i + n - 2]; y = (rel ? y : 0) + v[i + n - 1]; }
      if (C === 'M' && !i) [x0, y0] = [x, y];
      pts.push([x, y]);
    }
  }
  return pts;
}
export function pointsDessin(corps) {
  const out = [], pile = [IDENTITE];
  for (const m of corps.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    if (m[1]) { if (m[2] === 'g') pile.pop(); continue; }
    const at = Object.fromEntries([...m[3].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]])), n = k => { const v = Number(at[k] ?? 0); if (!Number.isFinite(v)) throw new Error(`${m[2]} ${k}="${at[k]}"`); return v; };
    const T = produit(pile.at(-1), matrice(at.transform));
    if (m[2] === 'g') { if (!m[4]) pile.push(T); continue; }
    const pts = { rect: () => [[n('x'), n('y')], [n('x') + n('width'), n('y') + n('height')], [n('x') + n('width'), n('y')], [n('x'), n('y') + n('height')]], line: () => [[n('x1'), n('y1')], [n('x2'), n('y2')]],
      circle: () => [[n('cx') - n('r'), n('cy')], [n('cx') + n('r'), n('cy')], [n('cx'), n('cy') - n('r')], [n('cx'), n('cy') + n('r')]], ellipse: () => [[n('cx') - n('rx'), n('cy')], [n('cx') + n('rx'), n('cy')], [n('cx'), n('cy') - n('ry')], [n('cx'), n('cy') + n('ry')]],
      text: () => [[n('x'), n('y')]], path: () => pointsTrace(at.d || ''),
      polygon: () => (at.points || '').trim().split(/\s+/).map(p => p.split(',').map(Number)), polyline: () => (at.points || '').trim().split(/\s+/).map(p => p.split(',').map(Number)) }[m[2]]?.() || [];
    for (const [x, y] of pts) out.push({ el: m[0].slice(0, 120), x: T[0] * x + T[2] * y + T[4], y: T[1] * x + T[3] * y + T[5] });
  }
  return out;
}

export function petitPNG() {
  const tbl = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const t = Buffer.from(type), c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), tbl('IHDR', ihdr), tbl('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0]))), tbl('IEND', Buffer.alloc(0))]));
}
// Zip stocké (sans compression) : nom → octets, d'après les en-têtes de chaque fichier
export function lireZip(o) {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength), z = new Map(); let i = 0;
  while (v.getUint32(i, true) === 0x04034b50) { const t = v.getUint32(i + 18, true), n = v.getUint16(i + 26, true), e = v.getUint16(i + 28, true), d = i + 30 + n + e; z.set(new TextDecoder().decode(o.subarray(i + 30, i + 30 + n)), o.subarray(d, d + t)); i = d + t; }
  return z;
}
const desechapper = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const texteDocument = xml => xml.split('</w:p>').map(p => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>|<w:tab\/>/g)].map(m => (m[0] === '<w:br/>' ? '\n' : m[0] === '<w:tab/>' ? '\t' : desechapper(m[1]))).join('')).filter(l => l.length);
export const morceaux = l => l.flatMap(x => String(x).split(/[\t\n\u2028\u2029]/)).map(x => x.replace(/[\s ]+/g, ' ').trim()).filter(x => x && x !== '￼');
