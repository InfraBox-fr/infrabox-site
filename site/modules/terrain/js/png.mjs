// InfraCarto — mouvements de terrain : lire les pixels exacts d'une image PNG, sans passer par l'affichage du navigateur
// (qui peut corriger les couleurs : ici, la couleur est une donnée). 8 bits au plus par composante, sans entrelacement.
async function gonfle(octets) {
  const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate')); return new Uint8Array(await new Response(flux).arrayBuffer());
}
/** { n, m, pas: 3, px } : n colonnes, m lignes, trois octets par pixel. */
export async function lirePng(tampon) {
  const o = new Uint8Array(tampon), v = new DataView(o.buffer, o.byteOffset, o.length); if (o.length < 45 || v.getUint32(0) !== 0x89504e47) throw new Error('image illisible');
  let i = 8, n = 0, m = 0, bits = 0, type = 0, entrelace = 0, palette = null; const morceaux = [];
  while (i + 8 <= o.length) {
    const k = v.getUint32(i), nom = String.fromCharCode(o[i + 4], o[i + 5], o[i + 6], o[i + 7]), d = i + 8;
    if (nom === 'IHDR') { n = v.getUint32(d); m = v.getUint32(d + 4); bits = o[d + 8]; type = o[d + 9]; entrelace = o[d + 12]; }
    else if (nom === 'PLTE') palette = o.subarray(d, d + k); else if (nom === 'IDAT') morceaux.push(o.subarray(d, d + k)); else if (nom === 'IEND') break;
    i = d + k + 4;
  }
  const voies = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]; if (!voies || entrelace || bits > 8 || (type === 3 && !palette)) throw new Error('image non prévue');
  const tout = new Uint8Array(morceaux.reduce((s, x) => s + x.length, 0)); { let p = 0; for (const x of morceaux) { tout.set(x, p); p += x.length; } }
  const b = await gonfle(tout), ligne = Math.ceil(n * voies * bits / 8), pas = Math.max(1, voies * bits >> 3), px = new Uint8Array(n * m * 3); let avant = new Uint8Array(ligne);
  if (b.length < (ligne + 1) * m) throw new Error('image coupée');
  for (let l = 0; l < m; l++) {
    const f = b[l * (ligne + 1)], c = b.subarray(l * (ligne + 1) + 1, (l + 1) * (ligne + 1));
    for (let x = 0; x < ligne; x++) {
      const g = x >= pas ? c[x - pas] : 0, h = avant[x], q = x >= pas ? avant[x - pas] : 0;
      if (f === 1) c[x] += g; else if (f === 2) c[x] += h; else if (f === 3) c[x] += (g + h) >> 1;
      else if (f === 4) { const p = g + h - q, a = Math.abs(p - g), e = Math.abs(p - h), z = Math.abs(p - q); c[x] += a <= e && a <= z ? g : e <= z ? h : q; }
    }
    for (let x = 0; x < n; x++) {
      const s = (l * n + x) * 3;
      if (voies >= 3) { px[s] = c[x * voies]; px[s + 1] = c[x * voies + 1]; px[s + 2] = c[x * voies + 2]; continue; }
      const e = bits === 8 ? c[x * voies] : (c[x * bits >> 3] >> (8 - bits - (x * bits & 7))) & ((1 << bits) - 1);
      if (type === 3) { px[s] = palette[e * 3]; px[s + 1] = palette[e * 3 + 1]; px[s + 2] = palette[e * 3 + 2]; } else px.fill(bits === 8 ? e : e * 255 / ((1 << bits) - 1), s, s + 3);
    }
    avant = c;
  }
  return { n, m, pas: 3, px };
}
