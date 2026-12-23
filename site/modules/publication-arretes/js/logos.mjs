// Maquette « Rédiger et publier un arrêté de voirie » : image de l'en-tête de l'acte (18/12/2026).
// Pur (aucun accès au DOM ni au réseau ; stockage injecté) : la page (js/logos-page.mjs) charge les fichiers et gère
// le dépôt d'une image ; js/acte.mjs et js/docx.mjs la placent dans l'acte.
//
// Décision de l'utilisateur : InfraCarto propose l'image (blason ou logo de la commune quand une image sous licence libre
// existe sur Wikimedia Commons ; bloc-marque « République française » pour un arrêté de l'État) ; l'agent peut la
// remplacer par la sienne (gardée dans son navigateur, jamais envoyée) ou la retirer. La valeur de l'acte tient à la
// signature, pas à l'image.
//
// Images servies par le site (donnees/logos/), préparées par outils/logos_communes.py : aucun autre hôte appelé.

export const FORMAT_LOGOS = 'infrabox-logos/1';
export const DOSSIER = 'donnees/logos';
// Licences retenues à la préparation ; toute autre est écartée (et comptée dans la fiche du département).
export const LICENCES_LIBRES = Object.freeze(['domaine public', 'CC0', 'CC BY', 'CC BY-SA']);

// Bloc-marque de l'État : Marianne et devise du Système de design de l'État (DSFR), texte « République française ».
export const BLOC_MARQUE = Object.freeze({
  svg: `${DOSSIER}/etat/bloc-marque.svg`,
  png: `${DOSSIER}/etat/bloc-marque.png`,
  largeur: 480, hauteur: 366,
  alt: 'République française. Liberté, Égalité, Fraternité',
  source: 'Bloc-marque de l’État composé par InfraCarto d’après le Système de design de l’État (Marianne et devise, dépôt public GouvernementFR/dsfr).',
});

// Place dans l'en-tête, en centimètres (aperçu, PDF et .docx) : blason ou logo de la commune, bloc-marque de l'État.
export const CADRE = Object.freeze({ commune: { largeur: 4, hauteur: 2.4 }, etat: { largeur: 3.2, hauteur: 2.6 } });
export function dimensionsCm(largeurPx, hauteurPx, cadre) {
  if (!(largeurPx > 0 && hauteurPx > 0)) return null;
  const k = Math.min(cadre.largeur / largeurPx, cadre.hauteur / hauteurPx);
  return { largeur: Math.round(largeurPx * k * 100) / 100, hauteur: Math.round(hauteurPx * k * 100) / 100 };
}

// ---------------------------------------------------------------------------------------------------------------
// Fiche d'un département (donnees/logos/communes/<dép>.json)
// ---------------------------------------------------------------------------------------------------------------
export const estInsee = c => typeof c === 'string' && /^\d[\dAB]\d{3}$/.test(c);
export const departementDeLInsee = c => (!estInsee(c) ? '' : /^97/.test(c) ? c.slice(0, 3) : c.slice(0, 2));
const CHEMIN_IMAGE = /^\d[\dAB]\d?\/\d[\dAB]\d{3}\.(png|jpg)$/;

// Vérifie une fiche lue ; rend la liste des défauts (vide si elle est bonne).
export function defautsFiche(d, dep = null) {
  const def = [];
  if (!d || typeof d !== 'object') return ['fiche illisible'];
  if (d.format !== FORMAT_LOGOS) def.push(`format ${d.format}`);
  if (dep && d.departement !== dep) def.push(`département ${d.departement} au lieu de ${dep}`);
  if (!d.communes || typeof d.communes !== 'object') return [...def, 'communes absentes'];
  for (const [insee, x] of Object.entries(d.communes)) {
    const ou = `${insee}`;
    if (!estInsee(insee) || departementDeLInsee(insee) !== d.departement) def.push(`${ou} : code INSEE`);
    if (!x || typeof x !== 'object') { def.push(`${ou} : fiche`); continue; }
    if (!CHEMIN_IMAGE.test(String(x.fichier)) || !String(x.fichier).startsWith(`${d.departement}/${insee}.`)) def.push(`${ou} : fichier ${x.fichier}`);
    if (!(x.largeur > 0 && x.hauteur > 0)) def.push(`${ou} : dimensions`);
    if (!['armoiries', 'logo'].includes(x.type)) def.push(`${ou} : type ${x.type}`);
    if (!LICENCES_LIBRES.includes(x.licence?.famille)) def.push(`${ou} : licence ${x.licence?.famille}`);
    if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(String(x.commons?.page))) def.push(`${ou} : page Commons`);
    if (typeof x.credit !== 'string' || !x.credit.includes(x.licence?.famille === 'domaine public' ? 'domaine public' : String(x.licence?.nom)) || !x.credit.includes('Wikimedia Commons')) def.push(`${ou} : crédit`);
  }
  return def;
}

// « de Pertuis », « d’Apt », « du Thor », « des Taillades » (même règle que outils/logos_communes.py).
export const deNom = n => (/^Les /.test(n) ? `des ${n.slice(4)}` : /^Le /.test(n) ? `du ${n.slice(3)}` : /^[aeiouyàâäéèêëîïôöùûü]/i.test(n) ? `d’${n}` : `de ${n}`);

// Image proposée pour une commune, ou null.
export function logoPropose(fiche, insee) {
  const x = fiche?.communes?.[insee];
  if (!x || !Object.hasOwn(fiche.communes, insee)) return null;
  return {
    origine: 'commons',
    url: `${DOSSIER}/communes/${x.fichier}`,
    type: x.fichier.endsWith('.jpg') ? 'jpeg' : 'png',
    largeur: x.largeur, hauteur: x.hauteur,
    alt: `${x.type === 'armoiries' ? 'Blason' : 'Logo'} ${deNom(x.nom)}`,
    credit: x.credit,
    page: x.commons.page,
    licence: x.licence.famille === 'domaine public' ? 'domaine public' : x.licence.nom,
  };
}
// Image libre repérée (licence lue) mais pas encore téléchargée par InfraCarto (refus du serveur d'images à la
// préparation du 18/12/2026) : la page le dit, sans rien charger d'ailleurs.
export function logoEnAttente(fiche, insee) {
  const x = fiche?.en_attente_image?.[insee];
  return x && Object.hasOwn(fiche.en_attente_image, insee) ? { alt: `${x.type === 'armoiries' ? 'Blason' : 'Logo'} ${deNom(x.nom)}`, licence: x.licence?.famille === 'domaine public' ? 'domaine public' : x.licence?.nom || '', page: x.commons?.page || '' } : null;
}
export function blocMarquePropose() {
  return { origine: 'etat', url: BLOC_MARQUE.svg, urlPNG: BLOC_MARQUE.png, type: 'png', largeur: BLOC_MARQUE.largeur, hauteur: BLOC_MARQUE.hauteur, alt: BLOC_MARQUE.alt, credit: '' };
}

// ---------------------------------------------------------------------------------------------------------------
// Choix de l'agent : image proposée, la sienne, ou aucune. Gardé dans le navigateur, par commune ou pour l'État.
// ---------------------------------------------------------------------------------------------------------------
export const CLE_LOGO = 'infrabox-publication-arretes-logo-v1';
export const cleChoix = (autorite, insee) => (autorite === 'etat' ? 'etat' : `commune-${insee}`);
export const MAX_DEPOT = 2 * 1024 * 1024;        // fichier choisi par l'agent
export const MAX_COTE = 800;                      // côté de l'image ramenée en PNG par la page
export const MAX_DATA_URL = 1_500_000;            // image gardée dans le navigateur
export const TYPES_DEPOT = Object.freeze(['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'image/gif']);

// Motif du refus d'un fichier choisi, ou '' s'il est accepté.
export function refusDepot(f) {
  if (!f) return 'aucun fichier';
  if (!TYPES_DEPOT.includes(f.type)) return 'format non pris : PNG, JPEG, SVG, WebP ou GIF';
  if (!(f.size > 0)) return 'fichier vide';
  if (f.size > MAX_DEPOT) return `fichier trop lourd (${Math.round(f.size / 1024)} Ko, 2 Mo au plus)`;
  return '';
}

const DATA_URL = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;
// Choix enregistré ; tout contenu inattendu vaut « image proposée ».
export function lireChoix(stock, cle) {
  let brut = null;
  try { brut = JSON.parse(stock.getItem(`${CLE_LOGO}:${cle}`) || 'null'); } catch { brut = null; }
  if (brut?.mode === 'retire') return { mode: 'retire' };
  if (brut?.mode === 'depose' && typeof brut.dataUrl === 'string' && brut.dataUrl.length <= MAX_DATA_URL && DATA_URL.test(brut.dataUrl)
    && brut.largeur > 0 && brut.hauteur > 0 && brut.largeur <= 4096 && brut.hauteur <= 4096) {
    return { mode: 'depose', dataUrl: brut.dataUrl, largeur: brut.largeur, hauteur: brut.hauteur, nom: String(brut.nom || '').slice(0, 120) };
  }
  return { mode: 'propose' };
}
// Enregistre un choix ; rend false si le stockage le refuse (plein, navigation privée).
export function ecrireChoix(stock, cle, choix) {
  try {
    if (!choix || choix.mode === 'propose') { stock.removeItem(`${CLE_LOGO}:${cle}`); return true; }
    if (choix.mode === 'retire') { stock.setItem(`${CLE_LOGO}:${cle}`, JSON.stringify({ mode: 'retire' })); return true; }
    if (choix.mode === 'depose' && DATA_URL.test(choix.dataUrl) && choix.dataUrl.length <= MAX_DATA_URL) {
      stock.setItem(`${CLE_LOGO}:${cle}`, JSON.stringify({ mode: 'depose', dataUrl: choix.dataUrl, largeur: choix.largeur, hauteur: choix.hauteur, nom: String(choix.nom || '').slice(0, 120) }));
      return true;
    }
  } catch { /* stockage plein ou fermé */ }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Octets d'image : signature, dimensions, data URL
// ---------------------------------------------------------------------------------------------------------------
export function typeImage(o) {
  if (!o || o.length < 24) return null;
  if (o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4E && o[3] === 0x47 && o[4] === 0x0D && o[5] === 0x0A && o[6] === 0x1A && o[7] === 0x0A) return 'png';
  if (o[0] === 0xFF && o[1] === 0xD8 && o[2] === 0xFF) return 'jpeg';
  return null;
}
export function dimensionsImage(o) {
  const t = typeImage(o);
  if (t === 'png') {
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    return { largeur: dv.getUint32(16), hauteur: dv.getUint32(20) };
  }
  if (t === 'jpeg') {
    let i = 2;
    while (i + 9 < o.length) {
      if (o[i] !== 0xFF) { i++; continue; }
      const m = o[i + 1];
      if (m >= 0xC0 && m <= 0xC3) return { largeur: (o[i + 7] << 8) | o[i + 8], hauteur: (o[i + 5] << 8) | o[i + 6] };
      i += 2 + ((o[i + 2] << 8) | o[i + 3]);
    }
  }
  return null;
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function versBase64(o) {
  let s = '';
  for (let i = 0; i < o.length; i += 3) {
    const n = (o[i] << 16) | ((o[i + 1] ?? 0) << 8) | (o[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < o.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < o.length ? B64[n & 63] : '=');
  }
  return s;
}
export function depuisBase64(s) {
  const t = s.replace(/=+$/, '');
  const o = new Uint8Array(Math.floor(t.length * 3 / 4));
  let j = 0;
  for (let i = 0; i < t.length; i += 4) {
    const n = (B64.indexOf(t[i]) << 18) | (B64.indexOf(t[i + 1]) << 12) | ((B64.indexOf(t[i + 2] ?? 'A') & 63) << 6) | (B64.indexOf(t[i + 3] ?? 'A') & 63);
    if (j < o.length) o[j++] = (n >> 16) & 255;
    if (j < o.length) o[j++] = (n >> 8) & 255;
    if (j < o.length) o[j++] = n & 255;
  }
  return o;
}
export const dataUrl = (o, type = typeImage(o)) => `data:image/${type};base64,${versBase64(o)}`;
export function octetsDeDataUrl(u) {
  const m = DATA_URL.exec(String(u));
  return m ? depuisBase64(u.slice(u.indexOf(',') + 1)) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// L'image de l'en-tête telle que l'acte la reçoit (js/acte.mjs, js/docx.mjs) :
//   { src (data URL ou chemin du module : HTML), octets (PNG ou JPEG : .docx), type, largeur, hauteur (px), alt,
//     credit (mention à porter sur l'acte, '' pour l'image de l'agent et le bloc-marque), etat (bloc-marque) }
// ---------------------------------------------------------------------------------------------------------------
// src sûr pour un attribut HTML : data URL d'image matricielle ou de SVG, ou fichier du dossier des logos.
export const srcSur = s => typeof s === 'string' && (DATA_URL.test(s) || /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/.test(s)
  || /^donnees\/logos\/(communes\/\d[\dAB]\d?\/\d[\dAB]\d{3}\.(png|jpg)|etat\/bloc-marque\.(svg|png))$/.test(s));

// Logo valable pour l'acte, ou null : dimensions positives, src sûr ; octets PNG ou JPEG s'ils sont donnés.
export function logoValide(l) {
  if (!l || !(l.largeur > 0 && l.hauteur > 0) || !srcSur(l.src)) return null;
  const octets = l.octets && typeImage(l.octets) ? l.octets : null;
  return { src: l.src, octets, type: octets ? typeImage(octets) : null, largeur: l.largeur, hauteur: l.hauteur,
    alt: String(l.alt || 'Logo').slice(0, 160), credit: String(l.credit || '').slice(0, 400), etat: !!l.etat };
}

// L'image retenue d'après le choix de l'agent : proposée (avec ses octets chargés), la sienne, ou aucune.
export function logoRetenu({ autorite, propose = null, choix = { mode: 'propose' } }) {
  if (choix?.mode === 'retire') return null;
  const etat = autorite === 'etat';
  if (choix?.mode === 'depose') {
    return logoValide({ src: choix.dataUrl, octets: octetsDeDataUrl(choix.dataUrl), largeur: choix.largeur, hauteur: choix.hauteur,
      alt: etat ? 'Bloc-marque du service' : 'Logo de la commune', credit: '', etat: false });
  }
  if (!propose) return null;
  return logoValide({ ...propose, etat });
}

// Mention d'état sous l'aperçu de l'image (page) : d'où vient l'image et ce que l'agent peut faire.
export function etatLogo({ autorite, propose, choix, chargement = '', attente = null }) {
  if (choix?.mode === 'retire') return 'Aucune image en tête de l’acte (retirée). « Reprendre l’image proposée » la remet.';
  if (choix?.mode === 'depose') return `Votre image${choix.nom ? ` (${choix.nom})` : ''}, gardée dans ce navigateur, jamais envoyée.`;
  if (chargement === 'en cours') return 'Chargement de l’image proposée…';
  if (autorite === 'etat') return 'Bloc-marque de l’État proposé par InfraCarto. Remplacez-le par celui de votre service, ou retirez-le.';
  if (propose) return `${propose.alt} proposé par InfraCarto (Wikimedia Commons, ${propose.licence}) ; la mention de l’auteur et de la licence est portée en bas de l’acte.`;
  if (chargement === 'echec') return 'L’image proposée n’a pas pu être chargée : déposez la vôtre si vous le souhaitez.';
  if (attente) return `${attente.alt} repéré sous licence libre (${attente.licence}), pas encore fourni par InfraCarto : déposez-le si vous le souhaitez.`;
  return 'Aucune image libre trouvée pour cette commune : déposez son blason ou son logo si vous le souhaitez.';
}
