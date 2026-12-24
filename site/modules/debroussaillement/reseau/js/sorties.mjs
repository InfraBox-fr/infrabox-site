// InfraCarto — débroussaillement d'un réseau : le tableur (.xlsx), Google Earth (.kmz) et la page à imprimer.
// Fonctions pures, sans dépendance : tout est fabriqué dans le navigateur, rien n'est envoyé. Essayées par outils/essais-old-reseau.mjs.
import * as C from './calcul.mjs';

export const echapper = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
export const nomFichier = (titre) => `debroussaillement-${titre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'reseau'}`;

/** Ce que toute sortie porte : la sélection, les nombres, les dates, la source et la phrase. */
export function entete(reseau, lignes, nom, tot) {
  const d = C.direSelection(reseau, lignes, nom), veg = C.etatVegetation(tot), photo = C.photosFr(tot.photos);
  return {
    titre: d.titre, sousTitre: `Débroussaillement le long des routes, ${reseau.nomLong}`, lignes: d.lignes, veg, soumis: `${C.ha(tot.soumis)} ha`, traiter: veg === 'absent' ? null : `${C.ha(tot.traiter)} ha`,
    dates: `Calcul du ${C.dateFr(reseau.calcul)}${photo ? ` ; ${photo}` : ''}.`, sources: reseau.sources, phrase: C.PHRASE,
    vegetation: veg === 'absent' ? 'Surface à traiter : en préparation. Les nombres sont ceux de la surface soumise.'
      : veg === 'partiel' ? `Surface à traiter : connue sur ${C.ha(tot.mesure)} ha seulement ; le reste est en préparation.`
        : 'À traiter : herbe, broussaille, arbres et sol nu à vérifier, vus sur les photos aériennes de l’IGN. La bande part du bord de l’enrobé, bande d’arrêt d’urgence comprise dans la chaussée.',
    avis: [...C.reserves(reseau, tot), 'Aide à préparer. Le zonage de l’IGN est informatif : l’arrêté du préfet et sa carte font foi. Personne n’est allé sur place.'].join(' '),
  };
}

// ═════════ Archive zip (sert au .xlsx et au .kmz) ═════════
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (o) => { let c = 0xffffffff; for (const x of o) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
async function comprimer(octets) {
  if (typeof CompressionStream !== 'function') return null;                         // vieux navigateur : l'archive n'est pas compressée
  try { return new Uint8Array(await new Response(new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch { return null; }
}
/** [[chemin, texte], …] → Uint8Array */
export async function archiver(fichiers) {
  const enc = new TextEncoder(), corps = [], index = []; let position = 0;
  const bloc = (n, champs) => { const v = new DataView(new ArrayBuffer(n)); let p = 0; for (const [taille, x] of champs) { if (taille === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += taille; } return new Uint8Array(v.buffer); };
  for (const [chemin, texte] of fichiers) {
    const nom = enc.encode(chemin), brut = enc.encode(texte), serre = await comprimer(brut), donnees = serre || brut;
    const commun = [[2, 20], [2, 0x0800], [2, serre ? 8 : 0], [2, 0], [2, 0x5821], [4, crc32(brut)], [4, donnees.length], [4, brut.length], [2, nom.length], [2, 0]];
    const tete = bloc(30, [[4, 0x04034b50], ...commun]);
    index.push(bloc(46, [[4, 0x02014b50], [2, 20], ...commun, [2, 0], [2, 0], [2, 0], [4, 0], [4, position]]), nom);
    corps.push(tete, nom, donnees); position += tete.length + nom.length + donnees.length;
  }
  const taille = index.reduce((s, x) => s + x.length, 0), fin = bloc(22, [[4, 0x06054b50], [2, 0], [2, 0], [2, fichiers.length], [2, fichiers.length], [4, taille], [4, position], [2, 0]]);
  const tout = [...corps, ...index, fin], r = new Uint8Array(position + taille + 22); let p = 0; for (const x of tout) { r.set(x, p); p += x.length; } return r;
}

// ═════════ Tableur ═════════
const arrondi = (m2) => Math.round(m2) / 1e4;                                        // hectares au m² près, affichés au centième : les totaux des feuilles s'accordent
/** Les feuilles : { nom, largeurs, tete, lignes, somme: [colonnes additionnées] }. */
export function feuilles(reseau, selection, lignes, nom) {
  const retenues = C.retenir(reseau, selection), tot = C.total(retenues), e = entete(reseau, lignes, nom, tot), avec = e.veg !== 'absent';
  const depNom = (d) => reseau.departements[d]?.nom || d, natures = avec ? C.NATURES : [], partiel = e.veg === 'partiel';
  const tete = ['Surface soumise (ha)', ...(partiel ? ['Regardée sur photo (ha)'] : []), ...(avec ? ['À traiter (ha)', ...natures.map((n) => `${n.nom} (ha)`)] : []), 'Chez des riverains (ha)'];
  const nombres = (x) => [arrondi(x.soumis), ...(partiel ? [arrondi(x.mesure)] : []), ...(avec ? (x.mesure ? [arrondi(x.traiter), ...natures.map((n) => arrondi(x[n.id]))] : [C.inconnu(tot, x), ...natures.map(() => '')]) : []), arrondi(x.riverains)];
  const routes = C.parRoutes(reseau, selection, retenues), communes = C.parCommunes(reseau, retenues).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const resume = [[e.titre], [e.sousTitre], [], ...e.lignes.map((x, i) => [i ? '' : 'Sélection', x]), [], ['Surface soumise (ha)', arrondi(tot.soumis)], ...(partiel ? [['Regardée sur photo (ha)', arrondi(tot.mesure)]] : []), ...(avec ? [['À traiter (ha)', arrondi(tot.traiter)], ['dont broussaille et arbres ensemble (ha)', arrondi(C.ligneux(tot))], ...natures.map((n) => [n.traiter ? `dont ${n.nom.toLowerCase()} (ha)` : `${n.nom} (ha)`, arrondi(tot[n.id])])] : []), ['Chez des riverains (ha)', arrondi(tot.riverains)], [],
    ['À retenir', e.phrase], ['Végétation', e.vegetation], ['Dates', e.dates], ['Sources', e.sources], ['Limites', e.avis]];
  const n = tete.length, suite = (debut) => Array.from({ length: n }, (_, i) => debut + i);
  return [
    { nom: 'Résumé', largeurs: [26, 90], lignes: resume, resume: true },
    { nom: 'Par route', largeurs: [10, 34, ...Array(n).fill(14), 14], tete: ['Route', 'PR', ...tete, 'dont bretelles (ha)'], lignes: routes.map((x) => [x.route, x.pr, ...nombres(x.total), arrondi(x.bretelles.soumis)]), somme: [...suite(2), 2 + n] },
    { nom: 'Par morceau', largeurs: [8, 10, 24, 9, 10, 10, 11, ...Array(n).fill(14), 18, 40], tete: ['Route', 'Bretelles', 'Département', 'Côté', 'Du PR', 'Au PR', 'Longueur (m), à 100 m près', ...tete, 'Photo du', 'Communes'],
      lignes: C.morceaux(reseau, selection, retenues).map((m) => [m.route, m.br ? 'oui' : '', depNom(m.dep), C.nomCote(m.cote), m.debut || 'non connu', m.fin || 'non connu', m.longueur === null ? '' : Math.round(m.longueur / 10) * 10, ...nombres(m.total), [...m.total.photos].sort().map(C.dateFr).join(' et '), m.communes.join(', ')]), somme: suite(7) },
    { nom: 'Par commune', largeurs: [30, 12, 24, ...Array(n).fill(14)], tete: ['Commune', 'Code INSEE', 'Routes', ...tete], lignes: communes.map((c) => [c.nom, c.insee, c.routes.join(', '), ...nombres(c.total)]), somme: suite(3) },
  ];
}
const colonne = (i) => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
function feuilleXml(f) {
  const cellule = (v, i, l, style = 0) => (v === '' || v === null || v === undefined ? '' : typeof v === 'number' ? `<c r="${colonne(i)}${l}" s="${Number.isInteger(v) && !f.somme?.includes(i) && !f.resume ? style : style + 2}"><v>${v}</v></c>` : `<c r="${colonne(i)}${l}" s="${style || (f.resume && i === 1 ? 4 : 0)}" t="inlineStr"><is><t xml:space="preserve">${echapper(v)}</t></is></c>`);
  const rang = (l, n, style) => `<row r="${n}">${l.map((v, i) => cellule(v, i, n, typeof style === 'function' ? style(i, n) : style)).join('')}</row>`;
  const fin = f.lignes.length + 1, corps = f.tete
    ? rang(f.tete, 1, 1) + f.lignes.map((l, i) => rang(l, i + 2, 0)).join('')
      + (f.lignes.length > 1 ? `<row r="${fin + 1}"><c r="A${fin + 1}" s="1" t="inlineStr"><is><t>Total</t></is></c>${f.somme.map((i) => { const s = f.lignes.reduce((x, l) => x + (typeof l[i] === 'number' ? l[i] : 0), 0), c = colonne(i); return `<c r="${c}${fin + 1}" s="3"><f>SUM(${c}2:${c}${fin})</f><v>${Math.round(s * 1e4) / 1e4}</v></c>`; }).join('')}</row>` : '')
    : f.lignes.map((l, i) => rang(l, i + 1, (c) => (c === 0 ? 1 : 0))).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${f.tete ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${f.largeurs.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${corps}</sheetData>${f.tete ? `<autoFilter ref="A1:${colonne(f.tete.length - 1)}${fin}"/>` : ''}<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}
/** Le classeur, en octets. */
export function tableur(l) {
  const x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', ns = 'http://schemas.openxmlformats.org', of = `${ns}/officeDocument/2006/relationships`, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  // Styles : 0 texte, 1 gras, 2 nombre, 3 nombre gras, 4 texte sur plusieurs lignes
  const styles = `${x}<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`;
  return archiver([
    ['[Content_Types].xml', `${x}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${l.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${x}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${of}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${x}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${of}"><sheets>${l.map((f, i) => `<sheet name="${echapper(f.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${x}<Relationships xmlns="${ns}/package/2006/relationships">${l.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${of}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${l.length + 1}" Type="${of}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles], ...l.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, feuilleXml(f)]),
  ]);
}

// ═════════ Google Earth ═════════
/** Les contours de la sélection rangés par morceau. « contours » : Map(route → lireContours(…)). Rend { objets: [{ m, l }], sansTrace: m² sans PR, donc sans contour }. */
export function rangerContours(reseau, selection, contours) {
  const ms = C.morceaux(reseau, selection, C.retenir(reseau, selection)), objets = ms.filter((m) => m.a !== null).map((m) => ({ m, l: [] }));
  for (const [route, l] of contours) {
    const mes = objets.filter((o) => o.m.route === route);
    for (const c of C.contoursRetenus(reseau, selection, route, l)) {
      let mieux = null, max = -Infinity;
      for (const o of mes) if (o.m.br === c.br && o.m.dep === c.dep && o.m.cote === c.cote) { const x = Math.min(o.m.b, c.b) - Math.max(o.m.a, c.a); if (x > max) { max = x; mieux = o; } }
      if (mieux && max > -100) mieux.l.push(c);
    }
  }
  return { objets: objets.filter((o) => o.l.length), sansTrace: ms.filter((m) => m.a === null).reduce((s, m) => s + m.total.soumis, 0) };
}
export function kml(reseau, selection, lignes, nom, contours) {
  const tot = C.total(C.retenir(reseau, selection)), e = entete(reseau, lignes, nom, tot), { objets, sansTrace } = rangerContours(reseau, selection, contours);
  const coord = (l) => [...l, l[0]].map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(' '), anneau = (l) => `<LinearRing><coordinates>${coord(l)}</coordinates></LinearRing>`;
  const polygone = (c) => `<Polygon><outerBoundaryIs>${anneau(c.anneaux[0])}</outerBoundaryIs>${c.anneaux.slice(1).map((x) => `<innerBoundaryIs>${anneau(x)}</innerBoundaryIs>`).join('')}</Polygon>`;
  const dire = (m) => [m.total.mesure ? `À traiter : ${C.ha(m.total.traiter, 2)} ha sur ${C.ha(m.total.mesure, 2)} ha ${C.etatVegetation(m.total) === 'partiel' ? 'regardés' : 'de surface soumise'}` : `Surface soumise : ${C.ha(m.total.soumis, 2)} ha`, ...(m.total.mesure ? C.NATURES.filter((n) => m.total[n.id] >= 50).map((n) => `${n.nom} : ${C.ha(m.total[n.id], 2)} ha`) : []), m.communes.join(', '), C.photosFr(m.total.photos).replace(/^p/, 'P'), C.PHRASE];
  const description = [`Sélection : ${e.lignes.join(' ; ')}`, `Surface soumise : ${e.soumis}${e.traiter ? `, à traiter : ${e.traiter}, ${C.dontFr(tot)}` : ''}`, e.phrase, e.vegetation, ...(sansTrace > 50 ? [`${C.ha(sansTrace, 2)} ha sans PR connu ne sont pas dessinés.`] : []), e.dates, e.sources, e.avis];
  const dossiers = [...new Set(objets.map((o) => o.m.route))].map((r) => `<Folder><name>${r}</name>${objets.filter((o) => o.m.route === r).map(({ m, l }) => `<Placemark><name>${r}${m.br ? ' bretelles' : ''}, PR ${m.debut} à ${m.fin}, ${m.cote === '?' ? 'côté inconnu' : `côté ${C.nomCote(m.cote)}`}</name><description>${echapper(dire(m).filter(Boolean).map(echapper).join('<br>'))}</description><styleUrl>#b</styleUrl><MultiGeometry>${l.map(polygone).join('')}</MultiGeometry></Placemark>`).join('')}</Folder>`);
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${echapper(`Débroussaillement · ${e.titre}`)}</name><description>${echapper(description.map(echapper).join('<br>'))}</description><Style id="b"><LineStyle><color>ff47e0fd</color><width>2</width></LineStyle><PolyStyle><color>6647e0fd</color></PolyStyle></Style>${dossiers.join('')}</Document></kml>`;
}
export const kmz = (texte) => archiver([['doc.kml', texte]]);

// ═════════ Impression ═════════
/** La carte de la sélection en SVG, sans fond : les axes en gris, les bandes en vert, les villes voisines. */
export function carteSvg(reseau, selection, ms, L = 720, H = 430) {
  const lignes = ms.flatMap((m) => C.trace(reseau.routes.get(m.route), m)), tous = [...selection.routes.keys()].flatMap((r) => reseau.routes.get(r).axes.map((x) => x.pts));
  const vus = (lignes.length ? lignes : tous).flat(); if (!vus.length) return '';
  const lats = vus.map((p) => p[0]), k = Math.cos((Math.min(...lats) + Math.max(...lats)) / 2 * Math.PI / 180), X = (p) => p[1] * k, xs = vus.map(X);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...lats), Math.max(...lats)]; const e = Math.max((x1 - x0) / (L - 90), (y1 - y0) / (H - 60), 0.00002), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P = (p) => [L / 2 + (X(p) - cx) / e, H / 2 - (p[0] - cy) / e], ecran = ([x, y], m = 0) => x > -m && x < L + m && y > -m && y < H + m, n = (v) => v.toFixed(1);
  const d = (l) => { const s = []; for (const p of l.map(P)) if (!s.length || Math.hypot(p[0] - s.at(-1)[0], p[1] - s.at(-1)[1]) > 0.7) s.push(p); return s.some((p) => ecran(p, 200)) ? `M${s.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}` : ''; };
  const axes = [...reseau.routes.values()].flatMap((r) => r.axes.map((x) => d(x.pts))).join(''), bandes = lignes.map(d).join('');
  const pose = [], libre = (x, y, w) => pose.every((q) => Math.abs(q[1] - y) > 13 || q[0] + q[2] < x || q[0] > x + w), etiquettes = [];
  const ecrire = (t, x, y, gras) => { const w = t.length * (gras ? 7.4 : 6.2); for (const [a, b] of [[x + 6, y - 5], [x - w - 6, y - 5], [x + 6, y + 13], [x - w - 6, y + 13]]) if (a > 2 && a + w < L - 2 && b > 12 && b < H - 4 && libre(a, b, w)) { pose.push([a, b, w]); etiquettes.push(`<text x="${n(a)}" y="${n(b)}" font-size="${gras ? 13 : 11}" font-weight="${gras ? 700 : 400}" fill="${gras ? '#0f172a' : '#475569'}">${echapper(t)}</text>`); return true; } return false; };
  for (const r of selection.routes.keys()) { const l = ms.filter((m) => m.route === r).sort((a, b) => b.total.soumis - a.total.soumis)[0], t = l && C.trace(reseau.routes.get(r), l)[0]; if (t) { const [x, y] = P(t[Math.floor(t.length / 2)]); ecrire(r, x, y, true); } }
  const villes = reseau.villes.map(([nom, lon, lat]) => { const [x, y] = P([lat, lon]); return ecran([x, y]) && ecrire(nom, x, y) ? `<circle cx="${n(x)}" cy="${n(y)}" r="2.5" fill="#475569"/>` : ''; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Carte de la sélection"><rect x=".5" y=".5" width="${L - 1}" height="${H - 1}" fill="#fff" stroke="#cbd5e1"/><path d="${axes}" fill="none" stroke="#94a3b8" stroke-width="1.2"/><path d="${bandes}" fill="none" stroke="#15803d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${villes}<g font-family="system-ui,sans-serif" paint-order="stroke" stroke="#fff" stroke-width="3">${etiquettes.join('')}</g></svg>`;
}
/** Le corps de la page à imprimer. Le détail par morceau n'est joint qu'à une sélection : pour tout le réseau, il est dans le tableur. */
export function impression(reseau, selection, lignes, nom) {
  const retenues = C.retenir(reseau, selection), tot = C.total(retenues), e = entete(reseau, lignes, nom, tot), ms = C.morceaux(reseau, selection, retenues), avec = e.veg !== 'absent', h = echapper;
  const nb = (x) => `<td class="n">${C.ha(x.soumis, 2)}</td>${avec ? ((t) => `<td class="n">${t ? `${t.valeur}${t.sur ? `<small>${t.sur}</small>` : ''}` : C.inconnu(tot, x)}</td>`)(C.traiterFr(x, 2)) : ''}`, tetes = `<th class="n">Soumise (ha)</th>${avec ? '<th class="n">À traiter (ha)</th>' : ''}`;
  const table = (titre, t, l, vides) => `<section><h2>${titre}</h2><table><thead><tr>${t}${tetes}</tr></thead><tbody>${l.join('')}<tr class="tot"><td colspan="${vides}">Total</td>${nb(tot)}</tr></tbody></table></section>`;
  const routes = C.parRoutes(reseau, selection, retenues).sort((a, b) => b.total.soumis - a.total.soumis), communes = C.parCommunes(reseau, retenues).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return `<header><p class="marque">InfraCarto</p><h1>${h(e.titre)}</h1><p>${h(e.sousTitre)}</p></header>
<p class="nombres">${e.veg === 'complet' ? `<b>${e.traiter}</b> à traiter, ${C.dontFr(tot)}, sur <b>${e.soumis}</b> de surface soumise` : `<b>${e.soumis}</b> de surface soumise`}</p><p><b>${h(e.phrase)}</b></p>
<ul>${e.lignes.map((x) => `<li>${h(x)}</li>`).join('')}</ul>${carteSvg(reseau, selection, ms)}<p class="petit">En vert, les bandes à débroussailler. En gris, le reste des routes.</p>
${table('Par route', '<th>Route</th><th>PR</th>', routes.map((x) => `<tr><td><b>${x.route}</b></td><td>${h(x.pr)}</td>${nb(x.total)}</tr>`), 2)}
${selection.tout ? '' : table('Par morceau', '<th>Route</th><th>Côté</th><th>Du PR</th><th>Au PR</th>', ms.map((m) => `<tr><td>${m.route}${m.br ? ' bretelles' : ''}</td><td>${C.nomCote(m.cote)}</td><td>${m.debut || 'non connu'}</td><td>${m.fin}</td>${nb(m.total)}</tr>`), 4)}
${table('Par commune', '<th>Commune</th><th>Routes</th>', communes.map((c) => `<tr><td>${h(c.nom)}</td><td>${c.routes.join(', ')}</td>${nb(c.total)}</tr>`), 2)}
<footer><p>${h(e.vegetation)} ${h(e.dates)}</p><p>${h(e.sources)}</p><p>${h(e.avis)}</p></footer>`;
}
