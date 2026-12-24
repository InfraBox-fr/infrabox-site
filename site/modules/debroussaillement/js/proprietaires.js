// Noms des propriétaires des parcelles touchées : deux sources, jamais mêlées sans être dites.
//
//  A. Personnes morales, automatique : précalcul de l'open data de la DGFiP (outils/personnes_morales.py), un petit
//     JSON par commune sous donnees/personnes-morales/<dep>/<insee>.json.
//  B. Fichier que la commune tient de la DGFiP, lu dans le navigateur (Web Worker), jamais envoyé ni gardé :
//     - fichiers fonciers du Cerema en CSV (table des parcelles « idpar, idprocpte » et table des droits
//       « idprocpte, ddenom, dlign3…6 »), ou une table déjà jointe (idpar + ddenom) ;
//     - fichiers MAJIC bruts à largeur fixe : « propriétaires » (PROP, 700 caractères) et « propriétés non bâties »
//       (NBAT, 200 caractères), positions du descriptif DGFiP « fichier foncier standard » ;
//     - le CSV des personnes morales de la DGFiP lui-même ;
//     - tout autre CSV, colonnes choisies par l'utilisateur (identifiant de parcelle, ou section et numéro ; nom ;
//       adresse).
// Module pur (aucun accès au DOM) : utilisé par la page, par le Worker et par les essais sous node.

export const DROITS = {
  P: 'propriétaire', U: 'usufruitier', N: 'nu-propriétaire', B: 'bailleur à construction', R: 'preneur à construction',
  F: 'foncier', T: 'tenuyer', D: 'domanier', V: 'bailleur d’un bail à réhabilitation', W: 'preneur d’un bail à réhabilitation',
  A: 'locataire-attributaire', E: 'emphytéote', K: 'antichrésiste', L: 'fonctionnaire logé', G: 'gérant, mandataire, gestionnaire',
  S: 'syndic de copropriété', H: 'associé (société en transparence fiscale)', O: 'autorisation d’occupation temporaire',
  J: 'jeune agriculteur', Q: 'gestionnaire taxe sur les bureaux', X: 'La Poste, occupant et propriétaire',
  Y: 'La Poste, occupant non propriétaire', C: 'fiduciaire', M: 'occupant (Mayotte)', Z: 'gestion d’un bien de l’État',
};
// Groupes de personne morale de la DGFiP ; 1 à 4 et 9 : personnes publiques.
export const GROUPES = { 0: 'personne morale', 1: 'État', 2: 'région', 3: 'département', 4: 'commune', 5: 'office HLM',
  6: 'société d’économie mixte', 7: 'copropriétaires', 8: 'associés', 9: 'établissement public' };
export const estPublique = r => ['1', '2', '3', '4', '9'].includes(String(r?.groupe ?? ''));
// Jamais « particulier » par déduction : l'open data exclut aussi sociétés unipersonnelles et entrepreneurs individuels.
export const NON_IDENTIFIE = { pm: 'propriétaire non identifié dans les données ouvertes', commune: 'non trouvé dans le fichier chargé' };
export const SOURCES = { pm: 'open data DGFiP personnes morales', commune: 'fichier de la commune' };
export const libelleSource = (s, millesime) => (s === 'pm' ? `${SOURCES.pm}${millesime ? `, millésime ${millesime}` : ''}` : SOURCES.commune);

// ---------------------------------------------------------------------------------------------------------------
// Identifiants de parcelle
// ---------------------------------------------------------------------------------------------------------------
// Format du Parcellaire Express (et du moteur) : département (2) + commune (3, code d'arrondissement à Marseille,
// Lyon, Paris) + préfixe (3, commune absorbée, « 000 » sinon) + section (2, complétée à gauche par « 0 ») + numéro (4).
// Les fichiers de la DGFiP écrivent la section « ␣A » et laissent le préfixe vide : on complète par des zéros.
export function normaliserIdu(s) {
  const t = String(s ?? '').toUpperCase().replace(/[^0-9A-Z ]/g, '');
  if (t.trim().length < 9) return null;
  if (t.length === 14) return t.replace(/ /g, '0');
  const c = t.replace(/ /g, '');
  if (c.length === 14) return c;
  // Sans préfixe (11 caractères + section d'une lettre…) : on ne devine pas.
  return null;
}
export function iduDe(dep, com, prefixe, section, numero) {
  const pre = String(prefixe ?? '').trim().replace(/ /g, '0').padStart(3, '0');
  return `${String(dep).slice(0, 2)}${String(com).trim().padStart(3, '0')}${pre}${cleSection(section)}${String(numero ?? '').trim().padStart(4, '0')}`;
}
const cleSection = s => String(s ?? '').trim().toUpperCase().replace(/ /g, '0').padStart(2, '0');
export const cleSectionNumero = (section, numero) => {
  const n = String(numero ?? '').trim().replace(/^0+/, '');
  if (!String(section ?? '').trim() || !/^\d{1,4}$/.test(n || '0')) return null;
  return `${cleSection(section)}${(n || '0').padStart(4, '0')}`;
};

// Correspondance avec les parcelles calculées : identifiant exact, ou section + numéro s'il est unique dans la
// commune (une commune absorbée peut répéter section et numéro sous un autre préfixe : alors « ambigu », rien n'est
// rattaché).
export function correspondance(parcelles) {
  const idus = new Set(), parSN = new Map();
  for (const p of parcelles) {
    idus.add(p.idu);
    const k = cleSectionNumero(p.section, p.numero) || (p.idu ? p.idu.slice(8) : null);
    if (k) { const l = parSN.get(k) || []; l.push(p.idu); parSN.set(k, l); }
  }
  return {
    idus,
    communes: new Set([...idus].map(i => String(i).slice(0, 5))),
    resoudre({ idu, section, numero }) {
      if (idu) { const n = normaliserIdu(idu); if (n && idus.has(n)) return n; if (n) return null; }
      const k = cleSectionNumero(section, numero);
      if (!k) return null;
      const l = parSN.get(k);
      if (!l) return null;
      return l.length === 1 ? l[0] : 'ambigu';
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Lecture CSV ligne à ligne (guillemets, séparateur deviné), et détection du format
// ---------------------------------------------------------------------------------------------------------------
export function separateurDe(entete) {
  const c = [';', ',', '\t', '|'].map(s => [s, entete.split(s).length]).sort((a, b) => b[1] - a[1]);
  return c[0][1] > 1 ? c[0][0] : ';';
}
// Découpe une ligne ; renvoie null si un guillemet reste ouvert (la ligne continue sur la suivante).
export function decouper(ligne, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < ligne.length; i++) {
    const ch = ligne[i];
    if (q) {
      if (ch === '"') { if (ligne[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (q) return null;
  out.push(cur);
  return out;
}
export const normaliserEntete = s => String(s ?? '').replace(/^\uFEFF/, '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const norm = normaliserEntete;

// Détection d'un fichier à partir de ses premières lignes.
export function detecter(lignes) {
  const l = lignes.filter(x => x && x.trim());
  if (!l.length) return { type: 'vide' };
  const premiere = l[0].replace(/^\uFEFF/, '');
  const sep = separateurDe(premiere);
  const cols = (decouper(premiere, sep) || []).map(norm);
  const a = n => cols.includes(n);
  if (cols.length > 3) {
    if (a('idpar') && (a('ddenom') || a('dnomus'))) return { type: 'ff-joint', sep, entetes: cols };
    if (a('idpar') && a('idprocpte')) return { type: 'ff-parcelle', sep, entetes: cols };
    if (a('idprocpte') && (a('ddenom') || a('dnomus'))) return { type: 'ff-proprietaire', sep, entetes: cols };
    if (cols.some(c => c.startsWith('denomination')) && a('section') && cols.some(c => c.startsWith('n° plan') || c.startsWith('no plan')))
      return { type: 'dgfip-pm', sep, entetes: cols };
    return { type: 'csv', sep, entetes: (decouper(premiere, sep) || []).map(s => s.trim()) };
  }
  // Largeur fixe (MAJIC) : longueur des lignes et code d'enregistrement.
  const longues = l.slice(0, 50);
  const lg = Math.max(...longues.map(x => x.length));
  if (lg >= 600 && lg <= 720) return { type: 'majic-prop' };
  if (lg >= 150 && lg <= 210 && longues.some(x => /^(10|21|30|36|40|50|60)$/.test(x.slice(19, 21)))) return { type: 'majic-nbat' };
  return { type: 'inconnu' };
}
export const LIBELLES_TYPES = {
  'ff-joint': 'fichiers fonciers (Cerema), table jointe parcelles et propriétaires',
  'ff-parcelle': 'fichiers fonciers (Cerema), table des parcelles',
  'ff-proprietaire': 'fichiers fonciers (Cerema), table des propriétaires (droits)',
  'dgfip-pm': 'fichier des parcelles des personnes morales (DGFiP)',
  'majic-prop': 'MAJIC, fichier des propriétaires (largeur fixe)',
  'majic-nbat': 'MAJIC, fichier des propriétés non bâties (largeur fixe)',
  csv: 'CSV à décrire (colonnes à choisir)', inconnu: 'format non reconnu', vide: 'fichier vide',
};

// ---------------------------------------------------------------------------------------------------------------
// Lecteurs : une ligne à la fois, dans une collecte commune
// ---------------------------------------------------------------------------------------------------------------
// Collecte : comptes (compte communal → parcelles retenues), propriétaires par compte, noms rattachés directement.
export function collecte(corr) {
  return { corr, comptes: new Map(), parCompte: new Map(), direct: new Map(), lignes: 0, ignorees: 0, ambigues: 0, horsCommune: 0 };
}
const ajouter = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const propre = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const nomMajic = s => propre(String(s ?? '').replace(/\//g, ' '));
const adresseDe = parts => parts.map(propre).filter(Boolean).join(', ');

function rattacherParcelle(C, idu, cle) {
  if (!C.corr.idus.has(idu)) return;
  ajouter(C.comptes, cle, idu);
}
function rattacherNom(C, cible, rec) {
  if (cible === 'ambigu') { C.ambigues++; return; }
  if (!cible) return;
  ajouter(C.direct, cible, rec);
}

export function lecteur(type, C, opts = {}) {
  const dansCommune = code => C.corr.communes.has(code);
  if (type === 'majic-nbat') {
    return { ligne(l) {
      if (l.slice(19, 21) !== '10') return;
      C.lignes++;
      const dep = l.slice(0, 2), com = l.slice(3, 6);
      if (!dansCommune(dep + com)) { C.horsCommune++; return; }
      rattacherParcelle(C, iduDe(dep, com, l.slice(6, 9), l.slice(9, 11), l.slice(11, 15)), dep + com + l.slice(31, 37));
    } };
  }
  if (type === 'majic-prop') {
    return { ligne(l) {
      const denom = l.slice(56, 116);
      if (!denom.trim() || l.length < 120) return; // en-têtes de direction et de commune
      C.lignes++;
      const dep = l.slice(0, 2), com = l.slice(3, 6);
      if (!dansCommune(dep + com)) { C.horsCommune++; return; }
      const g = l.slice(27, 28);
      ajouter(C.parCompte, dep + com + l.slice(6, 12), { nom: nomMajic(denom), droit: l.slice(24, 25).trim(),
        physique: g === '1' ? true : g === '2' ? false : null, siren: l.slice(466, 475).trim(), forme: l.slice(49, 53).trim(),
        groupe: l.slice(37, 39).trim().slice(0, 1),
        adresse: adresseDe([l.slice(120, 150), l.slice(150, 186), l.slice(186, 216), l.slice(216, 248)]), source: 'commune' });
    } };
  }
  // Formats CSV : la première ligne est l'en-tête.
  let entetes = null, attente = '';
  const sep = opts.sep || ';';
  const ligneCsv = traiter => ({ ligne(l) {
    const brut = attente ? `${attente}\n${l}` : l;
    const v = decouper(brut, sep);
    if (!v) { attente = brut; return; }
    attente = '';
    if (!entetes) { entetes = v.map(norm); return; }
    if (!v.some(x => x.trim())) return;
    C.lignes++;
    const r = {}; entetes.forEach((h, i) => { r[h] = v[i] ?? ''; });
    traiter(r, v);
  } });
  const recFF = r => {
    const g = r.gtoper;
    const nom = r.ddenom ? nomMajic(r.ddenom) : propre(`${r.dnomus || ''} ${r.dprnus || ''}`);
    return { nom, droit: propre(r.ccodro).slice(0, 1).toUpperCase(), physique: g === '1' ? true : g === '2' ? false : null,
      siren: propre(r.dsiren), forme: propre(r.dforme || r.dformjur), groupe: propre(r.ccogrm).slice(0, 1),
      adresse: adresseDe([r.dlign3, r.dlign4, r.dlign5, r.dlign6]), source: 'commune' };
  };
  if (type === 'ff-parcelle') return ligneCsv(r => {
    const idu = normaliserIdu(r.idpar);
    if (idu && C.corr.idus.has(idu)) rattacherParcelle(C, idu, propre(r.idprocpte).toUpperCase());
  });
  if (type === 'ff-proprietaire') return ligneCsv(r => {
    const cle = propre(r.idprocpte).toUpperCase();
    if (!dansCommune(cle.slice(0, 5))) { C.horsCommune++; return; }
    const rec = recFF(r);
    if (rec.nom) ajouter(C.parCompte, cle, rec);
  });
  if (type === 'ff-joint') return ligneCsv(r => {
    const rec = recFF(r);
    if (rec.nom) rattacherNom(C, C.corr.resoudre({ idu: r.idpar }), rec);
  });
  if (type === 'dgfip-pm') return ligneCsv((r, v) => {
    // Colonnes du fichier de la DGFiP (dans l'ordre) : 0 département, 2 commune, 4 préfixe, 5 section, 6 n° plan,
    // 17 code droit, 19 SIREN, 22 forme abrégée, 23 dénomination.
    if (v.length < 24) { C.ignorees++; return; }
    const idu = iduDe(v[0], v[2], v[4], v[5], v[6]);
    rattacherNom(C, C.corr.idus.has(idu) ? idu : null, { nom: propre(v[23]), droit: propre(v[17]).slice(0, 1), physique: false,
      siren: propre(v[19]), forme: propre(v[22]), groupe: propre(v[20]).slice(0, 1), adresse: '', source: 'commune' });
  });
  if (type === 'csv') {
    const m = opts.colonnes || {};
    const col = n => (n === undefined || n === null || n === '' ? null : Number(n));
    const [ci, cs, cn, cnom] = [col(m.idu), col(m.section), col(m.numero), col(m.nom)];
    const cad = (m.adresse || []).map(col).filter(x => x !== null);
    if (cnom === null || (ci === null && (cs === null || cn === null)))
      throw new Error('Choisissez la colonne du nom et celle de l’identifiant de parcelle (ou la section et le numéro).');
    return ligneCsv((r, v) => {
      const nom = propre(v[cnom]);
      if (!nom) { C.ignorees++; return; }
      const cible = C.corr.resoudre({ idu: ci !== null ? v[ci] : null, section: cs !== null ? v[cs] : null, numero: cn !== null ? v[cn] : null });
      rattacherNom(C, cible, { nom, droit: '', physique: null, siren: '', forme: '', groupe: '', adresse: adresseDe(cad.map(i => v[i])), source: 'commune' });
    });
  }
  throw new Error(`Format non pris en charge : ${LIBELLES_TYPES[type] || type}`);
}

// Rattache les propriétaires des comptes aux parcelles et rend idu → [noms] (sans doublons).
export function assembler(C) {
  const out = new Map();
  const pousser = (idu, rec) => {
    const l = out.get(idu) || [];
    if (!l.some(x => x.nom === rec.nom && x.droit === rec.droit && x.adresse === rec.adresse)) l.push(rec);
    out.set(idu, l);
  };
  for (const [cle, idus] of C.comptes) for (const idu of idus) for (const rec of C.parCompte.get(cle) || []) pousser(idu, rec);
  for (const [idu, recs] of C.direct) for (const rec of recs) pousser(idu, rec);
  const comptesSansProprio = [...C.comptes.keys()].filter(k => !C.parCompte.has(k)).length;
  return { noms: out, stats: { lignes: C.lignes, ignorees: C.ignorees, ambigues: C.ambigues, horsCommune: C.horsCommune,
    parcelles: out.size, comptesSansProprietaire: comptesSansProprio } };
}

// ---------------------------------------------------------------------------------------------------------------
// Lecture de fichiers (Blob / File) en flux : navigateur (Worker) et node ≥ 20
// ---------------------------------------------------------------------------------------------------------------
async function encodageDe(blob) {
  const b = new Uint8Array(await blob.slice(0, 1 << 16).arrayBuffer());
  try { new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: true }); return 'utf-8'; } catch { return 'windows-1252'; }
}
export async function premieresLignes(blob, n = 60) {
  const enc = await encodageDe(blob);
  const t = new TextDecoder(enc).decode(await blob.slice(0, 1 << 16).arrayBuffer());
  return t.split(/\r?\n/).slice(0, n);
}
export async function lignesDe(blob, rappel) {
  const enc = await encodageDe(blob);
  const dec = new TextDecoder(enc);
  const lecteurFlux = blob.stream().getReader();
  let reste = '';
  for (;;) {
    const { value, done } = await lecteurFlux.read();
    reste += done ? dec.decode() : dec.decode(value, { stream: true });
    const l = reste.split(/\r?\n/);
    reste = l.pop();
    for (const x of l) rappel(x);
    if (done) break;
  }
  if (reste) rappel(reste);
}

// fichiers : [{ blob, type, sep, colonnes }] ; parcelles : celles du calcul. Les tables de parcelles (comptes)
// et de propriétaires se lisent dans n'importe quel ordre.
export async function lireFichiers(fichiers, parcelles) {
  const C = collecte(correspondance(parcelles));
  for (const f of fichiers) {
    const L = lecteur(f.type, C, f);
    await lignesDe(f.blob, l => L.ligne(l));
  }
  return assembler(C);
}

// ---------------------------------------------------------------------------------------------------------------
// Open data des personnes morales (précalcul)
// ---------------------------------------------------------------------------------------------------------------
export function depuisPersonnesMorales(json) {
  const out = new Map();
  // Format du précalcul : « proprietaires » [[dénomination, SIREN, forme, groupe]] ; « parcelles » idu → [rang
  // (droit P) ou [rang, droit]].
  const props = json?.proprietaires || [];
  for (const [idu, l] of Object.entries(json?.parcelles || {})) {
    const recs = [];
    for (const e of l) {
      const [i, droit] = Array.isArray(e) ? e : [e, 'P'];
      const [nom, siren, forme, groupe] = props[i] || [];
      if (nom) recs.push({ nom, siren: siren || '', forme: forme || '', droit, groupe: groupe ?? '', physique: false, adresse: '', source: 'pm' });
    }
    if (recs.length) out.set(idu, recs);
  }
  return out;
}

// Fusion par parcelle : le fichier de la commune, complet, passe devant ; l'open data des personnes morales ne
// remplit que les parcelles que le fichier ne couvre pas.
export function fusionner(parcelles, pm, commune) {
  const out = new Map();
  for (const p of parcelles) {
    const l = commune?.get(p.idu)?.length ? commune.get(p.idu) : pm?.get(p.idu);
    if (l?.length) out.set(p.idu, l);
  }
  return out;
}

// Texte court d'une liste de noms (tableau, CSV, bulles).
export const libelleDroit = d => DROITS[d] || d || '';
export const texteNoms = l => (l || []).map(r => `${r.nom}${r.droit && r.droit !== 'P' ? ` (${libelleDroit(r.droit)})` : ''}`).join(' | ');

/** Nom retiré du fichier (personne physique) : rien ne dit que deux parcelles masquées ont le même propriétaire. */
export const estMasque = nom => /^propriétaire non nommé ici$|\(nom non affiché\)/i.test(String(nom || '').trim());

// Liste des riverains : un propriétaire par ligne, ses parcelles, ses surfaces. Un nom masqué fait une ligne par parcelle.
export function riverains(parcelles, noms) {
  const par = new Map();
  for (const p of parcelles) {
    for (const r of noms.get(p.idu) || []) {
      const k = `${r.siren || r.nom.toUpperCase()}|${r.adresse.toUpperCase()}${!r.siren && estMasque(r.nom) ? `|${p.idu}` : ''}`;
      let o = par.get(k);
      if (!o) par.set(k, o = { nom: r.nom, siren: r.siren, forme: r.forme, groupe: r.groupe, physique: r.physique, adresse: r.adresse,
        droits: new Set(), sources: new Set(), parcelles: [], m2_total: 0, m2_proprietaire: 0, m2_gestionnaire: 0, m2_voisin: 0, m2_voie_privee: 0 });
      if (r.droit) o.droits.add(r.droit);
      o.sources.add(r.source);
      if (!o.parcelles.includes(p)) {
        o.parcelles.push(p);
        for (const c of ['m2_total', 'm2_proprietaire', 'm2_gestionnaire', 'm2_voisin', 'm2_voie_privee']) o[c] += p[c] || 0;
      }
    }
  }
  return [...par.values()].sort((a, b) => b.m2_total - a.m2_total || a.nom.localeCompare(b.nom));
}
