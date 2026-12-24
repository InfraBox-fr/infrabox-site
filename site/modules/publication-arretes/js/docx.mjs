// Maquette « Rédiger et publier un arrêté de voirie » : la version modifiable de l'acte, au format Word (.docx),
// fabriquée dans le navigateur SANS bibliothèque.
// Pur (aucun accès au DOM ni au réseau) : renvoie des octets (Uint8Array) ; la page en fait un fichier à télécharger.
//
// Un .docx est une archive zip (Office Open XML, ECMA-376) de quelques fichiers XML. Ici :
//  - un assembleur de zip « stocké » (méthode 0, sans compression) avec le CRC32 de chaque fichier, noms en UTF-8 ;
//  - le WordprocessingML minimal : [Content_Types].xml, _rels/.rels, word/document.xml, word/styles.xml,
//    word/_rels/document.xml.rels, docProps/core.xml, et word/media/plan.png si le plan est fourni en PNG.
// Le texte vient de contenuActe (js/acte.mjs) : le même que celui de l'acte imprimé en PDF.
import { contenuActe } from './acte.mjs';
import { octetsDeDataUrl, typeImage } from './logos.mjs';

// Images jointes par l'utilisateur (lot « fond », 22/12/2026) : figures des articles puis de l'annexe, dans l'ordre de
// l'acte ; octets PNG ou JPEG tirés de leur data URL (word/media/figure-n.png|jpg) ; illisibles : la légende seule.
export function figuresDuDocx(k) {
  const l = [...k.articles.flatMap(x => x.figures || []), ...(k.annexe?.images || [])];
  return l.map((f, i) => {
    const o = octetsDeDataUrl(f.src), t = o && typeImage(o);
    return { f, n: i + 1, octets: t ? o : null, ext: t === 'jpeg' ? 'jpg' : 'png' };
  });
}
// largeur utile (17,4 cm) ou moins, pour que la hauteur ne dépasse pas 21 cm
const cmFigure = (w, h) => { const l = Math.min(UTILE / 567, 21 * w / h); return { largeur: l, hauteur: l * h / w }; };
const figureXML = (x, idDessin) => [
  ...(x.octets ? [paragraphe(image(`rIdFig${x.n}`, x.f.largeur, x.f.hauteur, { id: idDessin, nom: x.f.titre, descr: x.f.titre, fichier: `figure-${x.n}.${x.ext}`, cm: cmFigure(x.f.largeur, x.f.hauteur) }), { jc: 'center', garderAvecSuivant: true })] : []),
  paragraphe(run(x.f.titre), { style: 'Note', jc: 'center' })];

// ---------------------------------------------------------------------------------------------------------------
// CRC32 (polynôme 0xEDB88320, celui du zip)
// ---------------------------------------------------------------------------------------------------------------
const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(octets) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Zip « stocké » : en-tête local + données pour chaque fichier, puis répertoire central et fin de répertoire.
// fichiers : [{ nom, donnees: Uint8Array | chaîne (UTF-8) }] ; date : date de modification inscrite (heure locale).
// ---------------------------------------------------------------------------------------------------------------
const UTF8 = new TextEncoder();
function dateDOS(d) {
  const an = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return { heure: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), jour: ((an - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
export function zipStocke(fichiers, date = new Date(2026, 0, 1)) {
  const { heure, jour } = dateDOS(date);
  const morceaux = [], central = [];
  let decalage = 0;
  for (const f of fichiers) {
    const nom = UTF8.encode(f.nom);
    const d = typeof f.donnees === 'string' ? UTF8.encode(f.donnees) : f.donnees;
    const crc = crc32(d);
    const l = new DataView(new ArrayBuffer(30));
    l.setUint32(0, 0x04034b50, true);   // signature de l'en-tête local
    l.setUint16(4, 20, true);           // version nécessaire (2.0)
    l.setUint16(6, 0x0800, true);       // drapeau : noms en UTF-8
    l.setUint16(8, 0, true);            // méthode 0 : stocké
    l.setUint16(10, heure, true); l.setUint16(12, jour, true);
    l.setUint32(14, crc, true); l.setUint32(18, d.length, true); l.setUint32(22, d.length, true);
    l.setUint16(26, nom.length, true); l.setUint16(28, 0, true);
    morceaux.push(new Uint8Array(l.buffer), nom, d);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);   // signature du répertoire central
    c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, heure, true); c.setUint16(14, jour, true);
    c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true);
    c.setUint16(28, nom.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true);
    c.setUint16(34, 0, true); c.setUint16(36, 0, true); c.setUint32(38, 0, true);
    c.setUint32(42, decalage, true);    // position de l'en-tête local
    central.push(new Uint8Array(c.buffer), nom);
    decalage += 30 + nom.length + d.length;
  }
  const tailleCentral = central.reduce((n, x) => n + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);     // fin du répertoire central
  e.setUint16(4, 0, true); e.setUint16(6, 0, true);
  e.setUint16(8, fichiers.length, true); e.setUint16(10, fichiers.length, true);
  e.setUint32(12, tailleCentral, true); e.setUint32(16, decalage, true); e.setUint16(20, 0, true);
  const tout = [...morceaux, ...central, new Uint8Array(e.buffer)];
  const sortie = new Uint8Array(tout.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of tout) { sortie.set(x, i); i += x.length; }
  return sortie;
}

// ---------------------------------------------------------------------------------------------------------------
// XML : échappement, et retrait des caractères interdits en XML 1.0 (une saisie collée d'ailleurs peut en porter).
// ---------------------------------------------------------------------------------------------------------------
export const xmlEsc = s => String(s ?? '')
  .replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// Page A4, marges de 1,6 cm (haut, bas) et 1,8 cm (côtés), en vingtièmes de point ; largeur utile 9 864.
const PAGE = { largeur: 11906, hauteur: 16838, haut: 907, bas: 907, cote: 1021 };
const UTILE = PAGE.largeur - 2 * PAGE.cote;
const MOITIE = Math.round(UTILE / 2);

// Une suite de textes ; « \n » devient un saut de ligne dans le même paragraphe.
const texte = t => String(t ?? '').split('\n').map((l, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(l)}</w:t>`).join('');
const run = (t, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${texte(t)}</w:r>`;
// Paragraphe ; pPr dans l'ordre du schéma : pStyle, keepNext, pageBreakBefore, tabs, spacing, ind, jc.
function paragraphe(contenu, { style = '', garderAvecSuivant = false, sautDePage = false, tabs = '', ind = '', jc = '' } = {}) {
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${garderAvecSuivant ? '<w:keepNext/>' : ''}${sautDePage ? '<w:pageBreakBefore/>' : ''}${tabs ? `<w:tabs>${tabs}</w:tabs>` : ''}${ind}${jc ? `<w:jc w:val="${jc}"/>` : ''}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${contenu}</w:p>`;
}
// Champ à compléter : « Prénom : » suivi d'une ligne de points jusqu'à la marge droite (taquet à points de conduite).
const champ = (libelle, retrait = 0) => paragraphe(`${run(`${libelle} :`)}<w:r><w:tab/></w:r>`, {
  style: 'Champ', tabs: `<w:tab w:val="right" w:leader="dot" w:pos="${UTILE}"/>`, ind: retrait ? `<w:ind w:left="${retrait}"/>` : '',
});

// Image en ligne (DrawingML) : largeur utile de la page, hauteur à l'échelle ; 1 cm = 360 000 EMU, 1 vingtième de point = 635 EMU.
// (18/12/2026) : plusieurs images (schémas annexés) : n° de dessin propre, nom, et part de la largeur utile.
// (18/12/2026) : image de l'en-tête (logo, blason, bloc-marque) : taille donnée en centimètres (cm), description propre.
function image(idRel, largeurPx, hauteurPx, { id = 1, nom = 'Plan de situation', fichier = 'plan.png', part = 1, cm = null, descr = null } = {}) {
  const cx = cm ? Math.round(cm.largeur * 360000) : Math.round(UTILE * part) * 635, cy = cm ? Math.round(cm.hauteur * 360000) : Math.round(cx * hauteurPx / largeurPx);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${xmlEsc(nom)}" descr="${xmlEsc(descr ?? `${nom} annexé`)}"/>`
    + '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
    + `<pic:nvPicPr><pic:cNvPr id="0" name="${xmlEsc(fichier)}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${idRel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

// Tableau (18/12/2026) : bordures fines, ligne d'en-tête grisée et répétée en haut de page, cellules en style
// « Cellule » ; largeurs des colonnes selon la longueur de leurs textes (racine carrée, 1 200 au moins), sur la
// largeur utile. Ordre du schéma : tblPr (tblW, tblBorders, tblLayout, tblCellMar), tblGrid, tr (trPr, tc).
export function tableauXML(t) {
  const n = t.colonnes.length;
  const poids = t.colonnes.map((c, i) => Math.sqrt(Math.max(String(c).length, ...t.lignes.map(l => String(l[i] ?? '').length), 4)));
  const somme = poids.reduce((x, y) => x + y, 0);
  let larg = poids.map(p => Math.max(1200, Math.round(UTILE * p / somme)));
  const exces = larg.reduce((x, y) => x + y, 0) - UTILE;
  if (exces > 0) { const i = larg.indexOf(Math.max(...larg)); larg[i] -= exces; }
  if (n * 1200 > UTILE) larg = t.colonnes.map(() => Math.floor(UTILE / n));
  const bord = c => `<w:${c} w:val="single" w:sz="4" w:space="0" w:color="64748B"/>`;
  const cellule = (txt, i, entete) => `<w:tc><w:tcPr><w:tcW w:w="${larg[i]}" w:type="dxa"/>${entete ? '<w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/>' : ''}</w:tcPr>`
    + `${paragraphe(run(txt, entete ? '<w:b/>' : ''), { style: 'Cellule' })}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${UTILE}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(bord).join('')}</w:tblBorders>`
    + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>'
    + `<w:tblGrid>${larg.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
    + `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${t.colonnes.map((c, i) => cellule(c, i, true)).join('')}</w:tr>`
    + t.lignes.map(l => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${t.colonnes.map((_, i) => cellule(l[i] ?? '', i, false)).join('')}</w:tr>`).join('')
    + '</w:tbl>';
}
// Schéma de signalisation joint (23/12/2026) : un par page, 20 cm de haut avec son titre dessous ; largeur à l'échelle.
const HAUTEUR_SCHEMA_CM = 20;
const tailleSchema = x => ({ hauteur: HAUTEUR_SCHEMA_CM, largeur: HAUTEUR_SCHEMA_CM * x.largeur / x.hauteur });
const blocXML = b => (b.tableau ? tableauXML(b.tableau) : paragraphe(run(b.texte)));

/**
 * word/document.xml de l'acte. options : { commune, plan: { largeur, hauteur } | null (image word/media/plan.png) }
 */
// logo (18/12/2026) : image de l'en-tête (js/logos.mjs) ; insérée si ses octets PNG ou JPEG sont là (word/media/logo.*).
export function documentXML(a, { commune = null, plan = null, schemas = null, planEtat = '', planDeviation = '', logo = null } = {}) {
  const k = contenuActe(a, { commune, planEtat, planDeviation, logo });
  const ind = `<w:ind w:left="${MOITIE}"/>`;
  const figs = figuresDuDocx(k);
  let fi = 0;
  const suivante = () => figs[fi++];
  const corps = [
    paragraphe(run(k.avertissement), { style: 'Avertissement' }),
    ...(k.logo?.octets ? [paragraphe(image('rIdLogo', k.logo.largeur, k.logo.hauteur, { id: 100, nom: k.logo.alt, descr: k.logo.alt, fichier: `logo.${extLogo(k.logo)}`, cm: k.logo.cm }), { jc: 'left', garderAvecSuivant: true })] : []),
    paragraphe(`${run(k.commune, '<w:b/>')}<w:r><w:tab/></w:r>${run(k.reference, '<w:b/>')}`, { tabs: `<w:tab w:val="right" w:pos="${UTILE}"/>` }),
    ...(k.departement ? [paragraphe(run(k.departement))] : []),
    paragraphe(run(k.titre), { style: 'Titre' }),
    paragraphe(run(k.autorite, '<w:b/>')),
    ...k.visas.map(v => paragraphe(run(v))),
    ...k.considerants.map(v => paragraphe(run(v))),
    ...(k.proposition ? [paragraphe(run(k.proposition))] : []),
    paragraphe(run(k.arrete), { style: 'Arrete' }),
    ...k.articles.flatMap(x => [paragraphe(run(x.titre), { style: 'ArticleTitre', garderAvecSuivant: true }), ...(x.blocs || [{ texte: x.texte }]).map(blocXML),
      ...(x.figures || []).flatMap(() => { const f = suivante(); return figureXML(f, 200 + f.n); })]),
    paragraphe(run(k.faitA), { style: 'Signature', garderAvecSuivant: true, ind }),
    ...(k.formule ? [paragraphe(run(k.formule), { style: 'Signature', garderAvecSuivant: true, ind })] : []),
    paragraphe(run(k.fonction, '<w:b/>'), { style: 'Signature', garderAvecSuivant: true, ind }),
    ...k.champs.map(c => champ(c, MOITIE)),
    paragraphe(run(k.noteSignataire), { style: 'Note', ind }),
    champ(k.miseEnLigne),
    paragraphe(run(k.noteMiseEnLigne), { style: 'Note' }),
    ...(k.credit ? [paragraphe(run(k.credit), { style: 'Note' })] : []),
    ...(k.liste ? [paragraphe(run(k.liste.titre), { style: 'ArticleTitre', sautDePage: true, garderAvecSuivant: true }), blocXML({ tableau: k.liste.tableau }), paragraphe(run(k.liste.total))] : []),
    ...(k.annexe ? [
      paragraphe(run(k.annexe.titre), { style: 'ArticleTitre', sautDePage: true, garderAvecSuivant: true }),
      ...(k.annexe.schemas?.length
        ? (schemas ? k.annexe.schemas.flatMap((x, i) => [
          paragraphe(image(`rIdSchema${i + 1}`, schemas[i].largeur, schemas[i].hauteur, { id: i + 2, nom: x.titre, fichier: `schema-${i + 1}.png` }), { jc: 'center', garderAvecSuivant: true }),
          paragraphe(run(x.titre), { style: 'Note', jc: 'center' })])
          : [paragraphe(run(k.annexe.joint)), ...k.annexe.schemas.map(x => paragraphe(run(x.titre), { style: 'Note' }))])
        : [plan ? paragraphe(image('rIdPlan', plan.largeur, plan.hauteur), { jc: 'center' }) : k.annexe.joint ? paragraphe(run(k.annexe.joint)) : '']),
      ...(k.annexe.images || []).flatMap(() => { const f = suivante(); return figureXML(f, 200 + f.n); }),
      ...(k.annexe.legende ? [paragraphe(run(k.annexe.legende), { style: 'Note' })] : []),
    ] : []),
    ...(k.annexe_schemas ? [
      paragraphe(run(k.annexe_schemas.titre), { style: 'ArticleTitre', sautDePage: true, garderAvecSuivant: true }),
      // numérotés à la suite des plans du service routier
      ...(schemas ? k.annexe_schemas.schemas.map((x, i) => [x, i + (k.annexe?.schemas?.length || 0)]).flatMap(([x, i]) => [
        paragraphe(image(`rIdSchema${i + 1}`, schemas[i].largeur, schemas[i].hauteur, { id: i + 2, nom: x.titre, fichier: `schema-${i + 1}.png`, cm: tailleSchema(schemas[i]) }), { jc: 'center', garderAvecSuivant: true }),
        paragraphe(run(x.titre), { style: 'Note', jc: 'center' })])
        : [paragraphe(run(k.annexe_schemas.joint)), ...k.annexe_schemas.schemas.map(x => paragraphe(run(x.titre), { style: 'Note' }))]),
      paragraphe(run(k.annexe_schemas.legende), { style: 'Note' }),
    ] : []),
  ];
  return `${ENTETE_XML}<w:document ${NS}><w:body>${corps.join('')}`
    + `<w:sectPr><w:pgSz w:w="${PAGE.largeur}" w:h="${PAGE.hauteur}"/><w:pgMar w:top="${PAGE.haut}" w:right="${PAGE.cote}" w:bottom="${PAGE.bas}" w:left="${PAGE.cote}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`
    + '</w:body></w:document>';
}

// Styles : texte en Times New Roman 11,5 pt, français ; titres, « ARRÊTE », articles, notes, avertissement.
// rPr dans l'ordre du schéma : rFonts, b, color, sz, u, lang.
export const STYLES_XML = `${ENTETE_XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`
  + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="23"/><w:szCs w:val="23"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault>'
  + '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="27"/><w:szCs w:val="27"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Arrete"><w:name w:val="Arrete"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:spacing w:val="60"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="ArticleTitre"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="40"/><w:jc w:val="left"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:u w:val="single"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Signature"><w:name w:val="Signature"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:jc w:val="left"/></w:pPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Champ"><w:name w:val="Champ"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="120" w:after="40"/><w:jc w:val="left"/></w:pPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Cellule"><w:name w:val="Cellule"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120"/><w:jc w:val="left"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:color w:val="475569"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Avertissement"><w:name w:val="Avertissement"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="2" w:color="F59E0B"/><w:left w:val="single" w:sz="6" w:space="4" w:color="F59E0B"/><w:bottom w:val="single" w:sz="6" w:space="2" w:color="F59E0B"/><w:right w:val="single" w:sz="6" w:space="4" w:color="F59E0B"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FFFBEB"/><w:spacing w:after="240"/><w:jc w:val="left"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:color w:val="92400E"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr></w:style>'
  + '</w:styles>';

const extLogo = l => (l.type === 'jpeg' ? 'jpg' : 'png');
const typesDeContenu = (avecImage, avecJpeg = false) => `${ENTETE_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + (avecImage ? '<Default Extension="png" ContentType="image/png"/>' : '')
  + (avecJpeg ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : '')
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';
const RELS_PAQUET = `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
const relsDocument = (avecImage, nbSchemas = 0, logo = null, figures = []) => `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + (logo ? `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${extLogo(logo)}"/>` : '')
  + (avecImage ? '<Relationship Id="rIdPlan" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/plan.png"/>' : '')
  + Array.from({ length: nbSchemas }, (_, i) => `<Relationship Id="rIdSchema${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/schema-${i + 1}.png"/>`).join('')
  + figures.filter(x => x.octets).map(x => `<Relationship Id="rIdFig${x.n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/figure-${x.n}.${x.ext}"/>`).join('')
  + '</Relationships>';
const proprietes = (titre, quand) => `${ENTETE_XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
  + `<dc:title>${xmlEsc(titre)}</dc:title><dc:creator>InfraCarto (maquette, sans valeur juridique)</dc:creator><dc:language>fr-FR</dc:language>`
  + `<dcterms:created xsi:type="dcterms:W3CDTF">${quand.toISOString().replace(/\.\d{3}Z$/, 'Z')}</dcterms:created></cp:coreProperties>`;

/**
 * Le .docx complet. options : { commune, plan: { png: Uint8Array, largeur, hauteur } | null, date: Date }
 * Sans PNG, l'annexe porte la mention « plan de situation joint ».
 */
// schemas (18/12/2026) : images PNG des plans du service routier, puis des schémas joints, dans l'ordre des annexes ; toutes ou
// aucune (sinon l'annexe porte la mention « images non insérées » et le titre de chaque schéma).
// planEtat : le SVG du plan de l'arrêté de l'État (sa présence ajoute une figure ; son PNG est le premier de schemas).
// logo (18/12/2026) : { src, octets (PNG ou JPEG), largeur, hauteur, alt, credit } (js/logos.mjs) ; sans octets valides,
// pas d'image dans le .docx (la mention reste si elle est donnée).
export function docxDeLActe(a, { commune = null, plan = null, schemas = null, planEtat = '', planDeviation = '', logo = null, date = new Date() } = {}) {
  const avecImage = !!(plan?.png?.length && plan.largeur > 0 && plan.hauteur > 0);
  const annexes = contenuActe(a, { commune, planEtat, planDeviation });
  const attendus = (annexes.annexe?.schemas?.length || 0) + (annexes.annexe_schemas?.schemas.length || 0);      // plans du service routier, puis schémas joints
  const S = attendus && Array.isArray(schemas) && schemas.length === attendus && schemas.every(x => x?.png?.length && x.largeur > 0 && x.hauteur > 0) ? schemas : null;
  const K = contenuActe(a, { commune, planEtat, planDeviation, logo });
  const L = K.logo;
  const logoImage = L?.octets ? L : null;
  const figs = figuresDuDocx(K).filter(x => x.octets);
  const fichiers = [
    { nom: '[Content_Types].xml', donnees: typesDeContenu(avecImage || !!S || logoImage?.type === 'png' || figs.some(x => x.ext === 'png'), logoImage?.type === 'jpeg' || figs.some(x => x.ext === 'jpg')) },
    { nom: '_rels/.rels', donnees: RELS_PAQUET },
    { nom: 'word/document.xml', donnees: documentXML(a, { commune, plan: avecImage ? plan : null, schemas: S, planEtat, planDeviation, logo }) },
    { nom: 'word/styles.xml', donnees: STYLES_XML },
    { nom: 'word/_rels/document.xml.rels', donnees: relsDocument(avecImage, S ? S.length : 0, logoImage, figs) },
    { nom: 'docProps/core.xml', donnees: proprietes(a.intitule, date) },
    ...(avecImage ? [{ nom: 'word/media/plan.png', donnees: plan.png }] : []),
    ...(S ? S.map((x, i) => ({ nom: `word/media/schema-${i + 1}.png`, donnees: x.png })) : []),
    ...(logoImage ? [{ nom: `word/media/logo.${extLogo(logoImage)}`, donnees: logoImage.octets }] : []),
    ...figs.map(x => ({ nom: `word/media/figure-${x.n}.${x.ext}`, donnees: x.octets })),
  ];
  return zipStocke(fichiers, date);
}
