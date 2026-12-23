// Maquette « Rédiger et publier un arrêté de voirie » : image de l'en-tête dans la page (18/12/2026).
// Charge l'image proposée (fichiers du module, même origine : donnees/logos/), garde le choix de l'agent dans son
// navigateur (localStorage), ramène l'image déposée en PNG (toile du navigateur) : rien n'est envoyé.
// Les règles (fiche, choix, validation) sont dans js/logos.mjs, pur et essayé sans navigateur.
import * as L from './logos.mjs';

let ctx = null;                       // { stock, commune, autorite(), quandChange() }
const fiches = new Map();             // dép → fiche lue | 'echec' | Promise
const images = new Map();             // url → { src, octets } | 'echec' | Promise
const $ = s => document.querySelector(s);

async function lireOctets(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
function charger(table, cle, travail) {
  if (table.has(cle)) return;
  table.set(cle, travail().then(v => { table.set(cle, v); }, () => { table.set(cle, 'echec'); }).finally(() => ctx?.quandChange()));
}
const pret = (table, cle) => { const v = table.get(cle); return v && v !== 'echec' && !(v instanceof Promise) ? v : null; };
const etatDe = (table, cle) => { const v = table.get(cle); return v === 'echec' ? 'echec' : v instanceof Promise || v === undefined ? 'en cours' : 'pret'; };

const autorite = () => (ctx?.autorite() === 'etat' ? 'etat' : 'commune');
const cle = () => L.cleChoix(autorite(), ctx.commune.insee);
const choix = () => L.lireChoix(ctx.stock, cle());

// Image proposée (sans ses octets) et état de son chargement.
function propose() {
  if (autorite() === 'etat') {
    const p = L.blocMarquePropose();
    charger(images, p.url, async () => {
      const svg = await lireOctets(p.url), png = await lireOctets(p.urlPNG);
      if (L.typeImage(png) !== 'png' || !/<svg[\s>]/.test(new TextDecoder().decode(svg.subarray(0, 400)))) throw new Error('fichier inattendu');
      return { src: `data:image/svg+xml;base64,${L.versBase64(svg)}`, octets: png };
    });
    return { p, charge: etatDe(images, p.url) };
  }
  const dep = L.departementDeLInsee(ctx.commune.insee);
  charger(fiches, dep, async () => {
    // hors du Vaucluse (Pertuis), la liste des départements préparés d'abord : pas de demande d'un fichier absent
    if (dep !== '84') {
      const i = await fetch(`${L.DOSSIER}/communes/index.json`);
      if (i.ok && !Object.hasOwn((await i.json())?.departements || {}, dep)) return { format: L.FORMAT_LOGOS, departement: dep, communes: {} };
    }
    const r = await fetch(`${L.DOSSIER}/communes/${encodeURIComponent(dep)}.json`);
    if (r.status === 404) return { format: L.FORMAT_LOGOS, departement: dep, communes: {} };
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    if (L.defautsFiche(d, dep).length) throw new Error('fiche inattendue');
    return d;
  });
  const fiche = pret(fiches, dep);
  if (!fiche) return { p: null, charge: etatDe(fiches, dep) };
  const p = L.logoPropose(fiche, ctx.commune.insee);
  if (!p) return { p: null, charge: 'pret', attente: L.logoEnAttente(fiche, ctx.commune.insee) };
  charger(images, p.url, async () => {
    const o = await lireOctets(p.url);
    if (!L.typeImage(o)) throw new Error('image inattendue');
    return { src: L.dataUrl(o), octets: o };
  });
  return { p, charge: etatDe(images, p.url) };
}

// L'image de l'en-tête pour l'acte (aperçu, PDF, .docx), ou null.
export function logoCourant() {
  if (!ctx) return null;
  const c = choix();
  if (c.mode !== 'propose') return L.logoRetenu({ autorite: autorite(), choix: c });
  const { p } = propose();
  const im = p && pret(images, p.url);
  return im ? L.logoRetenu({ autorite: autorite(), propose: { ...p, src: im.src, octets: im.octets }, choix: c }) : null;
}

// Le bloc « Image en tête de l'acte » de l'étape 6.
export function rendreLogos() {
  if (!ctx) return;
  const c = choix();
  const { p, charge, attente = null } = c.mode === 'propose' ? propose() : { p: null, charge: '' };
  const l = logoCourant();
  const vue = $('#logo-vue');
  vue.innerHTML = '';
  if (l) vue.appendChild(Object.assign(document.createElement('img'), { src: l.src, alt: l.alt }));
  vue.classList.toggle('vide', !l);
  $('#logo-etat').textContent = L.etatLogo({ autorite: autorite(), propose: p, choix: c, chargement: charge, attente });
  $('#logo-titre').textContent = autorite() === 'etat' ? 'Bloc-marque en tête de l’acte' : 'Logo ou blason en tête de l’acte';
  $('#logo-retirer').classList.toggle('cache', c.mode === 'retire' || (c.mode === 'propose' && !l));
  $('#logo-reprendre').classList.toggle('cache', c.mode === 'propose');
  $('#logo-message').textContent = '';
}

// Image déposée → PNG d'au plus L.MAX_COTE de côté (toile du navigateur), en data URL.
async function versPNG(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    let l = img.naturalWidth || 600, h = img.naturalHeight || 600;
    const k = Math.min(1, L.MAX_COTE / Math.max(l, h));
    l = Math.max(1, Math.round(l * k)); h = Math.max(1, Math.round(h * k));
    const toile = Object.assign(document.createElement('canvas'), { width: l, height: h });
    toile.getContext('2d').drawImage(img, 0, 0, l, h);
    return { dataUrl: toile.toDataURL('image/png'), largeur: l, hauteur: h };
  } finally { URL.revokeObjectURL(url); }
}

// Autre commune choisie (23/12/2026) : son image à elle, ou aucune.
export function logosDeLaCommune(commune) { if (ctx) ctx.commune = commune; }

export function initLogos({ stock, commune, autorite: aut, quandChange }) {
  ctx = { stock, commune, autorite: aut, quandChange };
  const message = t => { $('#logo-message').textContent = t; };
  $('#logo-fichier').addEventListener('change', async ev => {
    const f = ev.target.files?.[0];
    ev.target.value = '';
    const refus = L.refusDepot(f);
    if (refus) { message(`Image non prise : ${refus}.`); return; }
    try {
      const png = await versPNG(f);
      if (!L.ecrireChoix(stock, cle(), { mode: 'depose', ...png, nom: f.name })) { message('Image non gardée : le navigateur refuse de l’enregistrer (stockage plein ou navigation privée).'); return; }
      quandChange();
    } catch { message('Image illisible par le navigateur.'); }
  });
  $('#logo-retirer').addEventListener('click', () => { L.ecrireChoix(stock, cle(), { mode: 'retire' }); quandChange(); });
  $('#logo-reprendre').addEventListener('click', () => { L.ecrireChoix(stock, cle(), { mode: 'propose' }); quandChange(); });
}
