// Maquette « Occupation du domaine public » (AOT) : la version modifiable de l'acte (.docx), fabriquée dans le
// navigateur, sans bibliothèque. Pur : renvoie des octets (Uint8Array).
// Réutilise par import les briques du module de rédaction des arrêtés (zip « stocké » avec CRC32, échappement XML,
// styles Word : titre, « ARRÊTE », articles, signature, champs à pointillés, notes, avertissement) ; seul le corps du
// document est propre à l'AOT. Le texte vient de contenuActe (js/acte.mjs), comme l'aperçu et le texte à copier.
import { zipStocke, xmlEsc, STYLES_XML } from '../../publication-arretes/js/docx.mjs';
import { CHAMPS_SIGNATAIRE } from './acte.mjs';

const ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
// A4, marges de 1,6 cm et 1,8 cm (vingtièmes de point), comme le module des arrêtés.
const PAGE = { largeur: 11906, hauteur: 16838, haut: 907, bas: 907, cote: 1021 };
const UTILE = PAGE.largeur - 2 * PAGE.cote;
const MOITIE = Math.round(UTILE / 2);

const texte = s => String(s ?? '').split('\n').map((l, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(l)}</w:t>`).join('');
const run = (s, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${texte(s)}</w:r>`;
function paragraphe(contenu, { style = '', garder = false, tabs = '', ind = '', jc = '' } = {}) {
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${garder ? '<w:keepNext/>' : ''}${tabs ? `<w:tabs>${tabs}</w:tabs>` : ''}${ind}${jc ? `<w:jc w:val="${jc}"/>` : ''}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${contenu}</w:p>`;
}
const champ = (libelle, retrait) => paragraphe(`${run(`${libelle} :`)}<w:r><w:tab/></w:r>`, {
  style: 'Champ', tabs: `<w:tab w:val="right" w:leader="dot" w:pos="${UTILE}"/>`, ind: retrait ? `<w:ind w:left="${retrait}"/>` : '',
});

export function documentXML(k) {
  const deux = k.signatures.length > 1;
  const corps = [
    paragraphe(run(k.avertissement), { style: 'Avertissement' }),
    paragraphe(`${run(k.entete, '<w:b/>')}<w:r><w:tab/></w:r>${run(k.reference, '<w:b/>')}`, { tabs: `<w:tab w:val="right" w:pos="${UTILE}"/>` }),
    paragraphe(run(k.titre), { style: 'Titre' }),
    paragraphe(run(k.objetLigne), { jc: 'center' }),
    ...k.intro.map(x => paragraphe(run(x, '<w:b/>'))),
    ...k.visas.map(v => paragraphe(run(v.texte))),
    ...k.considerants.map(x => paragraphe(run(x))),
    ...(k.preambule.length ? [paragraphe(run(k.preambuleTitre), { style: 'ArticleTitre', garder: true }), ...k.preambule.map(x => paragraphe(run(x)))] : []),
    ...(k.proposition ? [paragraphe(run(k.proposition))] : []),
    ...(k.decision ? [paragraphe(run(k.decision), { style: 'Arrete' })] : []),
    ...k.articles.flatMap(a => [paragraphe(run(a.titre), { style: 'ArticleTitre', garder: true }), paragraphe(run(a.texte))]),
    paragraphe(run(k.faitA), { style: 'Signature', garder: true, ind: deux ? '' : `<w:ind w:left="${MOITIE}"/>` }),
    ...k.signatures.flatMap(sg => {
      const ind = deux ? '' : `<w:ind w:left="${MOITIE}"/>`;
      return [
        ...(sg.role ? [paragraphe(run(sg.role), { style: 'Signature', garder: true, ind })] : []),
        paragraphe(run(sg.fonction, '<w:b/>'), { style: 'Signature', garder: true, ind }),
        ...CHAMPS_SIGNATAIRE.map(c => champ(c, deux ? 0 : MOITIE)),
      ];
    }),
    paragraphe(run(`Annexes : ${k.annexes.join(' ; ')}.`), { style: 'Note' }),
    ...k.notes.map(n => paragraphe(run(`Note : ${n}`), { style: 'Note' })),
  ];
  return `${ENTETE_XML}<w:document ${NS}><w:body>${corps.join('')}`
    + `<w:sectPr><w:pgSz w:w="${PAGE.largeur}" w:h="${PAGE.hauteur}"/><w:pgMar w:top="${PAGE.haut}" w:right="${PAGE.cote}" w:bottom="${PAGE.bas}" w:left="${PAGE.cote}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`
    + '</w:body></w:document>';
}

const TYPES = `${ENTETE_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';
const RELS = `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
const RELS_DOC = `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
const proprietes = (titre, quand) => `${ENTETE_XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
  + `<dc:title>${xmlEsc(titre)}</dc:title><dc:creator>InfraCarto (maquette, sans valeur juridique)</dc:creator><dc:language>fr-FR</dc:language>`
  + `<dcterms:created xsi:type="dcterms:W3CDTF">${quand.toISOString().replace(/\.\d{3}Z$/, 'Z')}</dcterms:created></cp:coreProperties>`;

// Le .docx complet. Le nom du bénéficiaire n'est pas mis dans les propriétés du fichier : seulement dans le texte.
export function docxDeLActe(k, { date = new Date() } = {}) {
  return zipStocke([
    { nom: '[Content_Types].xml', donnees: TYPES },
    { nom: '_rels/.rels', donnees: RELS },
    { nom: 'word/document.xml', donnees: documentXML(k) },
    { nom: 'word/styles.xml', donnees: STYLES_XML },
    { nom: 'word/_rels/document.xml.rels', donnees: RELS_DOC },
    { nom: 'docProps/core.xml', donnees: proprietes(`${k.titre} ${k.reference}`, date) },
  ], date);
}
