// Module « Arrêtés de voirie » : état de chaque arrêté et règles de signalement R1 à R14.
// Pur (aucun accès au DOM ni au réseau) : la page et les essais (outils/essais-arretes.mjs) l'emploient tels quels.
//
// Cadre : CADRE-JURIDIQUE.md de l'équipe (12/12/2026), § 2.3 (les trois états) et § 3.2 (les règles).
//  - Trois états seulement : « vivant présumé », « échu constaté », « inconnu ». « Vivant » n'est jamais certain : il
//    s'entend « d'après les actes publiés consultés à la date du relevé ».
//  - Les règles SIGNALENT, avec un niveau de certitude ; aucune ne tranche. Formulations prudentes : « aucune abrogation
//    trouvée », « date de fin dépassée », « incompatibilité possible avec n° … ». Jamais « illégal », « caduc »,
//    « obsolète » (les essais le vérifient sur tous les messages).
//  - Une valeur lue par OCR douteuse ne suffit pas à constater : l'état reste « inconnu » tant que l'agent ne l'a pas
//    confirmée (fiabilité « OCR douteux » ou « titre seul »).

export const ETATS = Object.freeze({ VIVANT: 'vivant présumé', ECHU: 'échu constaté', INCONNU: 'inconnu' });
export const FIABLES = new Set(['texte natif', 'donnée structurée', 'OCR sûr', "confirmé par l'agent", "corrigé par l'agent"]);
export const NIVEAUX = ['texte natif', 'donnée structurée', 'OCR sûr', 'OCR douteux', 'titre seul', "confirmé par l'agent", "corrigé par l'agent", 'à corriger'];
export const CHAMPS = ['numero', 'type', 'debut', 'fin', 'mesure', 'voies', 'abroge'];

export const REGLES = Object.freeze({
  R1: { titre: 'Temporaire dont la date de fin est dépassée', certitude: 'élevée' },
  R2: { titre: 'Abrogé par un arrêté postérieur, encore publié', certitude: 'élevée' },
  R3: { titre: 'Même voie, même mesure, valeurs différentes', certitude: 'moyenne' },
  R4: { titre: 'Sens de circulation contradictoire', certitude: 'moyenne' },
  R5: { titre: 'Interdiction et autorisation sur la même voie', certitude: 'faible' },
  R6: { titre: 'Doublon possible', certitude: 'élevée sur le constat' },
  R7: { titre: 'Arrêté permanent ancien', certitude: 'constat certain, statut inconnu' },
  R8: { titre: 'Temporaire sans date de fin', certitude: 'élevée sur le constat' },
  R9: { titre: 'Temporaires qui se chevauchent sur une même voie', certitude: 'moyenne' },
  R10: { titre: 'Compétence à vérifier', certitude: 'faible' },
  R11: { titre: 'Base légale à vérifier', certitude: 'moyenne' },
  R12: { titre: 'Voie non rattachée aux référentiels', certitude: 'faible' },
  R13: { titre: 'Arrêté sans panneau correspondant relevé', certitude: 'faible à moyenne' },
  R14: { titre: 'Ordre chronologique à vérifier', certitude: 'élevée (constat)' },
});

// Paires de familles de mesures qui peuvent s'exclure sur une même voie (R5). Les régimes complémentaires (horaires,
// catégories d'usagers) ne sont pas connus : la certitude est faible.
export const INCOMPATIBLES = [
  ['interdiction de stationner', 'stationnement réglementé'],
  ['circulation interdite / fermeture', 'sens unique / sens interdit'],
  ['circulation interdite / fermeture', 'limitation de vitesse'],
  ['piétonnisation / aire piétonne', 'stationnement réglementé'],
];
// Mesures et codes des panneaux qui les portent (R13 ; codes de l'IISR, famille seulement).
export const PANNEAUX_DE_MESURE = {
  'limitation de vitesse': ['B14', 'B30', 'B33'],
  'interdiction de stationner': ['B6a1', 'B6d', 'B6'],
  'stationnement réglementé': ['B6b', 'B6', 'C1', 'C18'],
  'sens unique / sens interdit': ['B1', 'C12', 'C24'],
  'circulation interdite / fermeture': ['B0', 'B1', 'B7', 'B9'],
  'poids lourds / tonnage': ['B8', 'B13', 'B12'],
  'priorité / stop / cédez': ['AB3', 'AB4', 'AB6', 'AB7'],
  'interdiction de tourner': ['B2'],
  'interdiction de dépasser': ['B3'],
};

// Même clé de voie que le relevé (outils/arretes/extraction.py, cle).
const ABREV = { av: 'avenue', bd: 'boulevard', ch: 'chemin', che: 'chemin', r: 'rue', rle: 'ruelle', rpt: 'rondpoint', imp: 'impasse',
  pl: 'place', rte: 'route', all: 'allee', trav: 'traverse', crs: 'cours', fg: 'faubourg', sq: 'square', mte: 'montee', rd: 'route departementale' };
const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'st', 'saint', 'ste', 'sainte']);
export function cleVoie(v) {
  let k = String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x00-\x7f]/g, '');
  k = k.replace(/rond[- ]point/g, 'rondpoint').replace(/[^a-z0-9 ]/g, ' ');
  return k.split(/\s+/).filter(Boolean).map(x => ABREV[x] || x).filter(x => !MOTS_VIDES.has(x)).join(' ');
}
export const cleNum = n => String(n || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

const fr = iso => (iso ? iso.split('-').reverse().join('/') : '?');
const fiable = (a, champ) => FIABLES.has(a.fiabilite?.[champ]?.niveau ?? 'texte natif');
const dateEffet = a => a.debut || a.date || null;
const nomArrete = a => `n° ${a.numero}`;

// ---------------------------------------------------------------------------------------------------------------
// Confirmations de l'agent : appliquées avant tout calcul. confirmations = { idArrete: { champ: {statut, valeur, le} } }
// statut « juste » : la valeur devient fiable ; « a_corriger » avec une valeur : la valeur la remplace (n°, type, dates),
// sans valeur (ou pour les autres champs) : le champ est marqué « à corriger » et ne permet plus de constater.
// ---------------------------------------------------------------------------------------------------------------
export function appliquerConfirmations(a, conf) {
  if (!conf) return a;
  const b = { ...a, fiabilite: { ...(a.fiabilite || {}) } };
  for (const [champ, c] of Object.entries(conf)) {
    if (!c) continue;
    if (c.statut === 'juste') b.fiabilite[champ] = { niveau: "confirmé par l'agent", le: c.le };
    else if (c.statut === 'a_corriger') {
      const v = (c.valeur ?? '').trim();
      if (v && ['numero', 'type', 'debut', 'fin'].includes(champ)) {
        b[champ] = v;
        b.fiabilite[champ] = { niveau: "corrigé par l'agent", le: c.le };
      } else b.fiabilite[champ] = { niveau: 'à corriger', note: v || null, le: c.le };
    }
  }
  if (conf.voies?.statut === 'juste') b.voies = (b.voies || []).map(v => ({ ...v, fiabilite: "confirmé par l'agent" }));
  return b;
}

// Index des abrogations : n° abrogé → arrêtés qui l'abrogent.
export function indexAbrogations(arretes) {
  const idx = new Map();
  for (const a of arretes) for (const x of a.abroge || []) {
    const k = cleNum(x);
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(a);
  }
  return idx;
}

// ---------------------------------------------------------------------------------------------------------------
// État d'un arrêté au jour `aujourdhui` (AAAA-MM-JJ). Renvoie { etat, motif }.
// ---------------------------------------------------------------------------------------------------------------
// Arrêtés qui abrogent `a` : un autre acte, qui le cite, et qui n'est pas antérieur à lui.
export function abrogeants(a, abrogations) {
  return (abrogations.get(cleNum(a.numero)) || []).filter(b => b.id !== a.id && cleNum(b.numero) !== cleNum(a.numero)
    && !(a.date && b.date && b.date < a.date));
}

export function etat(a, aujourdhui, abrogations = new Map()) {
  const par = abrogeants(a, abrogations);
  if (par.length) {
    const surs = par.filter(b => FIABLES.has(b.fiabilite?.abroge?.niveau ?? 'texte natif'));
    if (surs.length) return { etat: ETATS.ECHU, motif: `abrogé par ${surs.map(nomArrete).join(', ')}` };
    return { etat: ETATS.INCONNU, motif: `abrogation possible par ${par.map(nomArrete).join(', ')}, lue par OCR : à confirmer` };
  }
  const t = a.type;
  if (a.fin && a.fin < aujourdhui && t !== 'permanent') {
    if (fiable(a, 'fin')) return { etat: ETATS.ECHU, motif: `date de fin dépassée (${fr(a.fin)})` };
    return { etat: ETATS.INCONNU, motif: `date de fin dépassée (${fr(a.fin)}) d'après une lecture à confirmer` };
  }
  if (t === 'temporaire' || (t !== 'permanent' && a.fin)) {
    if (!a.fin) return { etat: ETATS.INCONNU, motif: 'temporaire sans date de fin' };
    if (a.debut && a.debut > aujourdhui) return { etat: ETATS.INCONNU, motif: `pas encore en vigueur (début le ${fr(a.debut)})` };
    if (!a.debut && !a.date) return { etat: ETATS.INCONNU, motif: 'date de début absente' };
    return { etat: ETATS.VIVANT, motif: `temporaire en cours jusqu'au ${fr(a.fin)}, aucune abrogation trouvée` };
  }
  if (t === 'permanent') {
    const e = dateEffet(a);
    if (!e) return { etat: ETATS.INCONNU, motif: "date d'effet absente" };
    if (e > aujourdhui) return { etat: ETATS.INCONNU, motif: `pas encore en vigueur (effet le ${fr(e)})` };
    return { etat: ETATS.VIVANT, motif: 'permanent : aucune abrogation trouvée parmi les actes publiés consultés' };
  }
  return { etat: ETATS.INCONNU, motif: 'type (permanent ou temporaire) non trouvé' };
}

// ---------------------------------------------------------------------------------------------------------------
// Signalements. doc = { arretes, voies } du relevé (voir LISEZ-MOI.md) ; les arrêtés portent déjà leur état.
// options : { aujourdhui, ancienneteAns (R7, 10 par défaut), panneaux (R13 : Map cleVoie → [codes]) }.
// Renvoie [{ regle, titre, certitude, message, ids: [id…], voie }].
// ---------------------------------------------------------------------------------------------------------------
const chevauche = (a, b) => {
  const da = a.debut || a.date, fa = a.fin || da, db = b.debut || b.date, fb = b.fin || db;
  return !!(da && db && da <= fb && db <= fa);
};
const egal = (x, y) => JSON.stringify(x ?? {}) === JSON.stringify(y ?? {});
const ensemble = l => [...new Set(l || [])].sort();

export function signalements(arretes, voies = {}, options = {}) {
  const aujourdhui = options.aujourdhui;
  const anciennete = options.ancienneteAns ?? 10;
  const S = [];
  const ajouter = (regle, message, ids, voie = null, extra = {}) => S.push({ regle, titre: REGLES[regle].titre, certitude: extra.certitude || REGLES[regle].certitude, message, ids, voie, ...extra });
  const nomVoie = k => voies[k]?.nom || k;
  const vivants = arretes.filter(a => a.etat === ETATS.VIVANT && a.voirie !== false);

  for (const a of arretes) {
    if (a.voirie === false) continue;
    // R1 : temporaire échu
    if (a.type !== 'permanent' && a.fin && a.fin < aujourdhui) {
      ajouter('R1', `${nomArrete(a)} : date de fin dépassée (${fr(a.fin)})${fiable(a, 'fin') ? '' : ", d'après une lecture à confirmer"} ; l'arrêté reste publié.`, [a.id], null,
        fiable(a, 'fin') ? {} : { certitude: 'à confirmer (date lue par OCR)' });
    }
    // R8 : temporaire sans terme
    if (a.type === 'temporaire' && !a.fin) ajouter('R8', `${nomArrete(a)} : temporaire sans date de fin trouvée ; statut inconnu.`, [a.id]);
  }
  // R2 : abrogé encore publié
  const abro = indexAbrogations(arretes);
  for (const a of arretes) {
    const par = abrogeants(a, abro);
    if (par.length) ajouter('R2', `${nomArrete(a)} (${fr(a.date)}) est encore publié ; ${par.map(b => `${nomArrete(b)} (${fr(b.date)})`).join(', ')} l'abroge${par.length > 1 ? 'nt' : ''} explicitement. Aucune mention sur la page de publication.`,
      [a.id, ...par.map(b => b.id)]);
  }
  // R7 : permanent ancien ; R12 : voie non rattachée ; R10, R11 : selon la voie
  for (const a of vivants) {
    const e = dateEffet(a);
    if (a.type === 'permanent' && e && aujourdhui && Number(aujourdhui.slice(0, 4)) - Number(e.slice(0, 4)) > anciennete)
      ajouter('R7', `${nomArrete(a)} : permanent pris en ${e.slice(0, 4)}, aucune abrogation trouvée ; à confirmer sur le terrain.`, [a.id]);
    for (const v of a.voies || []) {
      const vo = voies[v.cle] || {};
      if (vo.rattachement === 'aucun') ajouter('R12', `${nomArrete(a)} : la voie « ${nomVoie(v.cle)} » n'est retrouvée ni dans la BD TOPO ni dans la BAN (nom mal lu, voie renommée ou déclassée ?).`, [a.id], v.cle);
      if (['Départementale', 'Nationale', 'Autoroute'].includes(vo.classement) && a.source !== 'dialog-departement')
        ajouter('R10', `${nomArrete(a)} porte sur ${nomVoie(v.cle)}, route ${vo.classement.toLowerCase()} : hors agglomération, l'autorité compétente est le président du conseil départemental (ou le préfet) ; sur une route à grande circulation, l'avis du préfet est requis. Compétence à vérifier.`, [a.id], v.cle);
      const vmax = Math.max(0, ...(a.valeurs?.vitesse_kmh || []));
      if (a.mesures?.includes('limitation de vitesse') && vmax > 50 && (vo.urbain ?? 0) >= 0.5)
        ajouter('R11', `${nomArrete(a)} : ${vmax} km/h sur ${nomVoie(v.cle)}, voie surtout en agglomération (BD TOPO) ; au-delà de 50 km/h en agglomération, base légale à vérifier (article R413-3 du code de la route).`, [a.id], v.cle);
    }
  }
  // Paires sur une même voie : R3, R4, R5, R6, R9, R14
  const parVoie = new Map();
  for (const a of arretes) {
    if (a.voirie === false) continue;
    for (const v of a.voies || []) {
      if (!parVoie.has(v.cle)) parVoie.set(v.cle, []);
      parVoie.get(v.cle).push(a);
    }
  }
  const vues = new Set();
  for (const [k, l] of parVoie) {
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      let a = l[i], b = l[j];
      if (cleNum(a.numero) === cleNum(b.numero)) continue; // même arrêté publié deux fois
      if ((a.date || '') > (b.date || '')) [a, b] = [b, a]; // a : le plus ancien
      const paire = `${a.id}|${b.id}`;
      const deuxVivants = a.etat === ETATS.VIVANT && b.etat === ETATS.VIVANT;
      const perm = a.type === 'permanent' && b.type === 'permanent';
      const communes = (a.mesures || []).filter(m => (b.mesures || []).includes(m) && !m.startsWith('('));
      let contradiction = null;
      if (deuxVivants && perm) {
        // R3 : valeurs différentes pour une même mesure
        for (const [mesure, champ, unite] of [['limitation de vitesse', 'vitesse_kmh', 'km/h'], ['poids lourds / tonnage', 'tonnage_t', 't']]) {
          const va = ensemble(a.valeurs?.[champ]), vb = ensemble(b.valeurs?.[champ]);
          if (communes.includes(mesure) && va.length && vb.length && !egal(va, vb) && !vues.has(`R3${paire}`)) {
            vues.add(`R3${paire}`);
            contradiction = 'R3';
            ajouter('R3', `${nomVoie(k)} : ${mesure} à ${va.join(', ')} ${unite} par ${nomArrete(a)} (${fr(a.date)}) et à ${vb.join(', ')} ${unite} par ${nomArrete(b)} (${fr(b.date)}). Incompatibilité possible ; le plus récent l'emporte peut-être, sauf si le plus ancien vise un tronçon ou des usagers particuliers.`, [a.id, b.id], k);
          }
        }
        // R4 : sens
        const sa = a.valeurs?.sens || [], sb = b.valeurs?.sens || [];
        if (((sa.includes('unique') && sb.includes('double')) || (sa.includes('double') && sb.includes('unique'))) && !vues.has(`R4${paire}`)) {
          vues.add(`R4${paire}`);
          contradiction = contradiction || 'R4';
          ajouter('R4', `${nomVoie(k)} : sens unique d'après l'un, double sens d'après l'autre (${nomArrete(a)}, ${nomArrete(b)}). Contradiction possible sur le sens ; tronçons à comparer.`, [a.id, b.id], k);
        }
        // R5 : interdiction et autorisation
        for (const [x, y] of INCOMPATIBLES) {
          const ax = a.mesures?.includes(x), ay = a.mesures?.includes(y), bx = b.mesures?.includes(x), by = b.mesures?.includes(y);
          if (((ax && !ay && by && !bx) || (ay && !ax && bx && !by)) && !vues.has(`R5${paire}${x}${y}`)) {
            vues.add(`R5${paire}${x}${y}`);
            contradiction = contradiction || 'R5';
            ajouter('R5', `${nomVoie(k)} : « ${ax ? x : y} » par ${nomArrete(a)} et « ${bx ? x : y} » par ${nomArrete(b)}. Incompatibilité possible avec n° ${b.numero}, à vérifier (horaires, catégories d'usagers, tronçons).`, [a.id, b.id], k);
          }
        }
      }
      // R6 : doublon (contenu identique) ou même mesure sur la même voie (à confronter)
      if (deuxVivants && a.type === b.type && communes.length && !vues.has(`R6${paire}`)) {
        const identique = egal(ensemble(a.mesures), ensemble(b.mesures)) && egal(a.valeurs, b.valeurs)
          && (a.type !== 'temporaire' || (a.debut === b.debut && a.fin === b.fin));
        if (identique || (perm && !contradiction)) {
          vues.add(`R6${paire}`);
          const tr = [a, b].some(x => x.troncons?.length) ? ` Tronçons : ${[a, b].map(x => `${nomArrete(x)} ${x.troncons?.length ? x.troncons.join(' ; ') : 'toute la voie'}`).join(' / ')}.` : '';
          ajouter('R6', identique
            ? `${nomVoie(k)} : ${nomArrete(a)} (${fr(a.date)}) et ${nomArrete(b)} (${fr(b.date)}) ont le même contenu (${communes.join(', ')}). Doublon possible : abroger l'un laisserait l'autre en vigueur.${tr}`
            : `${nomVoie(k)} : ${nomArrete(a)} (${fr(a.date)}) et ${nomArrete(b)} (${fr(b.date)}) portent la même mesure (${communes.join(', ')}). Doublon ou version successive possible, à confronter.${tr}`,
          [a.id, b.id], k, identique ? {} : { certitude: 'faible (même mesure, contenu différent)' });
        }
      }
      // R9 : temporaires qui se chevauchent
      if (a.type === 'temporaire' && b.type === 'temporaire' && chevauche(a, b) && !vues.has(`R9${paire}`)
          && [a, b].some(x => !x.fin || x.fin >= aujourdhui)) {
        const fermDev = (a.mesures?.includes('circulation interdite / fermeture') && b.mesures?.includes('déviation'))
          || (b.mesures?.includes('circulation interdite / fermeture') && a.mesures?.includes('déviation'));
        if (communes.length || fermDev) {
          vues.add(`R9${paire}`);
          ajouter('R9', `${nomVoie(k)} : ${nomArrete(a)} (${fr(a.debut)} → ${fr(a.fin)}) et ${nomArrete(b)} (${fr(b.debut)} → ${fr(b.fin)}) se chevauchent (${fermDev ? 'fermeture et déviation' : communes.join(', ')}). Chevauchement à vérifier.`, [a.id, b.id], k);
        }
      }
      // R14 : l'acte le plus ancien prend effet après la signature du plus récent qui le contredit
      if (contradiction && !vues.has(`R14${paire}`)) {
        const ea = dateEffet(a);
        if (ea && b.date && ea > b.date) {
          vues.add(`R14${paire}`);
          ajouter('R14', `${nomArrete(a)} est signé le ${fr(a.date)} mais prend effet le ${fr(ea)}, après la signature de ${nomArrete(b)} (${fr(b.date)}) qui le contredit peut-être (${contradiction}). Ordre chronologique à vérifier.`, [a.id, b.id], k);
        }
      }
    }
  }
  // R13 : arrêté sans panneau correspondant (seulement si un inventaire des panneaux est fourni)
  if (options.panneaux instanceof Map) {
    for (const a of vivants) {
      if (a.type !== 'permanent') continue;
      for (const m of a.mesures || []) {
        const codes = PANNEAUX_DE_MESURE[m];
        if (!codes) continue;
        for (const v of a.voies || []) {
          const releves = options.panneaux.get(v.cle);
          if (!releves) continue; // voie non parcourue : on ne sait rien
          if (!releves.some(c => codes.some(x => String(c).toUpperCase().startsWith(x.toUpperCase()))))
            ajouter('R13', `${nomArrete(a)} (${m}) : aucun panneau ${codes.join(' / ')} relevé sur ${nomVoie(v.cle)}. Mesure peut-être non opposable aux usagers (article R411-25 du code de la route), ou panneau non vu.`, [a.id], v.cle);
        }
      }
    }
  }
  return S;
}

// ---------------------------------------------------------------------------------------------------------------
// Tout le calcul d'une commune : confirmations appliquées, états, signalements.
// ---------------------------------------------------------------------------------------------------------------
export function evaluer(doc, { aujourdhui, confirmations = {}, panneaux = null, ancienneteAns = 10 } = {}) {
  const arretes = (doc.arretes || []).map(a => appliquerConfirmations(a, confirmations[a.id]));
  const abro = indexAbrogations(arretes);
  for (const a of arretes) Object.assign(a, etat(a, aujourdhui, abro));
  const sig = signalements(arretes, doc.voies || {}, { aujourdhui, panneaux, ancienneteAns });
  const parArrete = new Map();
  for (const s of sig) for (const id of s.ids) {
    if (!parArrete.has(id)) parArrete.set(id, []);
    parArrete.get(id).push(s);
  }
  return { arretes, signalements: sig, parArrete };
}

// Fiabilité globale d'un arrêté (filtre de la liste) : la plus faible de ses champs utiles.
export function fiabiliteGlobale(a) {
  const n = ch => a.fiabilite?.[ch]?.niveau;
  const champs = ['numero', 'debut', 'fin', 'type', 'mesure'].filter(ch => n(ch));
  const niveaux = champs.map(n).concat((a.voies || []).map(v => v.fiabilite));
  if (niveaux.includes('à corriger')) return 'à corriger';
  if (niveaux.includes('titre seul')) return 'titre seul';
  if (niveaux.includes('OCR douteux')) return 'à confirmer';
  if (niveaux.includes('OCR sûr')) return 'OCR sûr';
  if (niveaux.length && niveaux.every(x => x === "confirmé par l'agent" || x === "corrigé par l'agent")) return "confirmé par l'agent";
  return niveaux.includes('donnée structurée') ? 'donnée structurée' : 'texte natif';
}
