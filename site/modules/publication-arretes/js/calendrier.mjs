// Calendrier des plages d'un arrêté de l'État (lot « ergonomie », 22/12/2026) : nuits, jours, période continue, en
// une ou plusieurs fenêtres (« du 12 au 16 et du 19 au 23 mai »), première ou deuxième partie de nuit, jours de la
// semaine et jours fériés exclus. Chaque mesure (ligne du tableau) se rattache à une plage ; la période de l'arrêté
// se CALCULE à partir des plages (plus d'heure par défaut). Pur : la page, la reprise d'un projet et les essais
// l'emploient tels quels.
//
// Une plage : { id: 'P1', type: 'nuits' | 'jours' | 'continu', fenetres: [{ du, au }], de: 'hh:mm', a: 'hh:mm',
//   jours: ['lundi', …], hors_feries: bool, partie: '' | '1' | '2' }.
//  - nuits : chaque soir d (du … au, bornes comprises, « au » = DERNIER SOIR) ; la nuit va de d à « de » jusqu'au
//    lendemain à « a » (une heure de fin avant l'heure de début passe minuit). Deuxième partie de nuit (« de » avant
//    midi) : elle commence le lendemain. Jours de la semaine et jours fériés : ceux du soir.
//  - jours : chaque jour d, de « de » à « a » (le même jour).
//  - continu : de « du » à « de » jusqu'à « au » à « a » ; « au » vide : « à compter du … » (jusqu'à la fin de l'arrêté).
//
// Sans import : les petites fonctions de dates sont reprises de modeles.mjs (mêmes résultats), pour que ce module se
// charge seul, sans cycle avec exploitation.mjs et modeles.mjs.
export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const enumerer = (l, et = 'et') => { const x = l.filter(Boolean); return x.length <= 1 ? x.join('') : `${x.slice(0, -1).join(', ')} ${et} ${x[x.length - 1]}`; };
const dateValide = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) && !Number.isNaN(dUTC(x).getTime()) && dUTC(x).toISOString().slice(0, 10) === x;
const heureValide = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));
const dateLongue = x => (dateValide(x) ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(dUTC(x)).replace(/^1 /, '1er ') : '…');
const heureTexte = h => { if (!heureValide(h)) return '…'; const [hh, mm] = h.split(':'); return `${Number(hh)} h${mm === '00' ? '' : ` ${mm}`}`; };

export const TYPES_PLAGE = Object.freeze({
  nuits: { libelle: 'Nuits', aide: 'chaque nuit, de … à … le lendemain' },
  jours: { libelle: 'Jours', aide: 'chaque jour, de … à …' },
  continu: { libelle: 'Période continue', aide: 'du … à … h au … à … h' },
});
export const PARTIES = Object.freeze({ '': 'nuit entière', 1: 'première partie de nuit', 2: 'deuxième partie de nuit' });
export const MAX_PLAGES = 40;
export const MAX_FENETRES = 20;
export const MAX_INTERVALLES = 800;   // nuits ou jours développés, toutes plages comprises
export const CHAMPS_PLAGE = ['id', 'type', 'fenetres', 'de', 'a', 'jours', 'hors_feries', 'partie'];
const DEFAUTS = { nuits: { de: '21:00', a: '06:00' }, jours: { de: '', a: '' }, continu: { de: '', a: '' } };

// Identifiant libre suivant : P1, P2…
export function idLibre(plages) {
  const pris = new Set((plages || []).map(p => p.id));
  for (let n = 1; ; n++) if (!pris.has(`P${n}`)) return `P${n}`;
}
// Plage neuve. Nuits : 21 h → 6 h proposées (le type le dit : ce n'est pas un défaut caché dans le titre) ; jours et
// période continue : heures VIDES, à saisir.
export function nouvellePlage(type = 'nuits', plages = []) {
  const t = TYPES_PLAGE[type] ? type : 'nuits';
  return { id: idLibre(plages), type: t, fenetres: [{ du: '', au: '' }], de: DEFAUTS[t].de, a: DEFAUTS[t].a, jours: [], hors_feries: false, partie: '' };
}

// ------------------------------------------------------------------------------------------------------------
// Dates (UTC, sans fuseau)
// ------------------------------------------------------------------------------------------------------------
const dUTC = iso => { const [a, m, j] = String(iso).split('-').map(Number); return new Date(Date.UTC(a, m - 1, j)); };
const iso = d => d.toISOString().slice(0, 10);
export const plusJours = (x, n) => { const d = dUTC(x); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const jourSemaine = x => JOURS[(dUTC(x).getUTCDay() + 6) % 7];
// Jours fériés de l'année (métropole) : fêtes fixes et fêtes mobiles d'après Pâques (calcul de Meeus).
const FERIES = new Map();
export function joursFeries(annee) {
  if (FERIES.has(annee)) return FERIES.get(annee);
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  const paques = iso(new Date(Date.UTC(annee, mois - 1, jour)));
  const s = new Set([`${annee}-01-01`, `${annee}-05-01`, `${annee}-05-08`, `${annee}-07-14`, `${annee}-08-15`, `${annee}-11-01`, `${annee}-11-11`, `${annee}-12-25`,
    plusJours(paques, 1), plusJours(paques, 39), plusJours(paques, 50)]);
  FERIES.set(annee, s);
  return s;
}
export const estFerie = x => dateValide(x) && joursFeries(Number(x.slice(0, 4))).has(x);

// ------------------------------------------------------------------------------------------------------------
// Développement d'une plage : ses intervalles concrets { debut: 'AAAA-MM-JJThh:mm', fin } (fin '' : ouverte)
// ------------------------------------------------------------------------------------------------------------
export const fenetresValides = p => (p?.fenetres || []).filter(f => dateValide(f.du) && (p.type === 'continu' ? !f.au || dateValide(f.au) : dateValide(f.au) && f.au >= f.du));
// Jours (ou soirs) retenus d'une plage nuits ou jours : fenêtres développées, filtrées par jour de la semaine et fériés.
export function joursDePlage(p) {
  if (!p || p.type === 'continu') return [];
  const out = [];
  for (const f of fenetresValides(p)) {
    for (let d = f.du; d <= f.au && out.length < MAX_INTERVALLES; d = plusJours(d, 1)) {
      if ((p.jours || []).length && !(p.jours || []).includes(jourSemaine(d))) continue;
      if (p.hors_feries && estFerie(d)) continue;
      out.push(d);
    }
  }
  return [...new Set(out)].sort();
}
export function intervallesPlage(p) {
  if (!p || !TYPES_PLAGE[p.type]) return [];
  const h = (x, d) => `${x}T${heureValide(d) ? d : '00:00'}`;
  if (p.type === 'continu') return fenetresValides(p).map(f => ({ debut: h(f.du, p.de), fin: f.au ? h(f.au, heureValide(p.a) ? p.a : '23:59') : '' }));
  if (!heureValide(p.de) || !heureValide(p.a)) return joursDePlage(p).map(d => ({ debut: `${d}T00:00`, fin: `${d}T23:59`, incomplet: true }));
  return joursDePlage(p).map(d => {
    // nuits : une heure de début avant midi est celle d'une deuxième partie de nuit (le lendemain du soir d)
    const d0 = p.type === 'nuits' && p.de < '12:00' ? plusJours(d, 1) : d;
    const d1 = p.a > p.de ? d0 : plusJours(d0, 1);
    return { debut: `${d0}T${p.de}`, fin: `${d1}T${p.a}` };
  });
}
// Période couverte par les plages : premier début, dernière fin (les fins ouvertes ne comptent pas). null sans plage datée.
export function periodeDesPlages(plages) {
  const l = (plages || []).flatMap(intervallesPlage);
  if (!l.length) return null;
  const debut = l.map(x => x.debut).sort()[0], fins = l.map(x => x.fin).filter(Boolean).sort();
  const fin = fins.length ? fins[fins.length - 1] : '';
  return { debut: debut.slice(0, 10), heure_debut: debut.slice(11), fin: fin ? fin.slice(0, 10) : '', heure_fin: fin ? fin.slice(11) : '' };
}
export const nombreIntervalles = plages => (plages || []).reduce((n, p) => n + intervallesPlage(p).length, 0);

// ------------------------------------------------------------------------------------------------------------
// Textes
// ------------------------------------------------------------------------------------------------------------
const MOIS = d => dateLongue(d).replace(/^(1er|\d+) /, '');            // « avril 2027 »
const jourNum = d => (Number(d.slice(8)) === 1 ? '1er' : String(Number(d.slice(8))));
// « du 12 au 16 mai 2027 », « du 30 mai au 2 juin 2027 », « du 30 décembre 2027 au 2 janvier 2028 »
export function intervalleDates(a, b) {
  if (a === b) return `le ${dateLongue(a)}`;
  if (a.slice(0, 7) === b.slice(0, 7)) return `du ${jourNum(a)} au ${dateLongue(b)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `du ${dateLongue(a).replace(/ \d{4}$/, '')} au ${dateLongue(b)}`;
  return `du ${dateLongue(a)} au ${dateLongue(b)}`;
}
// « la nuit du 7 au 8 avril 2027 »
const uneNuit = d => { const e = plusJours(d, 1); return `la nuit ${intervalleDates(d, e)}`; };
// « du 7 au 8, du 8 au 9 et du 9 au 10 avril 2027 » (même mois de fin pour toutes : mois écrit une fois)
function nuitsListees(l) {
  const fins = l.map(d => plusJours(d, 1));
  if (new Set(fins.map(x => x.slice(0, 7))).size === 1 && l.every(d => d.slice(0, 7) === fins[0].slice(0, 7)))
    return `les nuits ${enumerer(l.map(d => `du ${jourNum(d)} au ${jourNum(plusJours(d, 1))}`))} ${MOIS(fins[0])}`;
  return `les nuits ${enumerer(l.map(d => intervalleDates(d, plusJours(d, 1))))}`;
}
const filtreTexte = p => {
  const j = JOURS.filter(x => (p.jours || []).includes(x));
  const t = !j.length || j.length === 7 ? '' : j.length > 2 && JOURS.indexOf(j[j.length - 1]) - JOURS.indexOf(j[0]) === j.length - 1 ? `du ${j[0]} au ${j[j.length - 1]}` : j.length === 1 ? `le ${j[0]}` : `les ${enumerer(j.map(x => `${x}s`))}`;
  return [t, p.hors_feries ? 'hors jours fériés' : ''].filter(Boolean).join(', ');
};
const heures = p => (heureValide(p.de) && heureValide(p.a) ? `de ${heureTexte(p.de)} à ${heureTexte(p.a)}` : 'de … à …');
const partieTexte = p => (p.type === 'nuits' && PARTIES[p.partie] && p.partie ? `en ${PARTIES[p.partie]}` : '');
// La plage en toutes lettres, telle qu'elle paraît une seule fois dans l'acte.
export function plageTexte(p) {
  if (!p || !TYPES_PLAGE[p.type]) return '';
  const f = fenetresValides(p);
  if (!f.length) return p.type === 'nuits' ? `de nuit, ${heures(p)} (dates à indiquer)` : '(dates à indiquer)';
  if (p.type === 'continu') return enumerer(f.map(x => (x.au ? `du ${dateLongue(x.du)}${heureValide(p.de) ? ` à ${heureTexte(p.de)}` : ''} au ${dateLongue(x.au)}${heureValide(p.a) ? ` à ${heureTexte(p.a)}` : ''}`
    : `à compter du ${dateLongue(x.du)}${heureValide(p.de) ? ` à ${heureTexte(p.de)}` : ''}`)));
  const filtre = filtreTexte(p), j = joursDePlage(p);
  if (p.type === 'nuits') {
    // sans filtre, trois nuits au plus : chacune nommée ; sinon les bornes de chaque fenêtre (premier soir, dernier matin)
    if (!filtre && j.length === 1) return [uneNuit(j[0]), partieTexte(p), heures(p)].filter(Boolean).join(', ');
    if (!filtre && j.length <= 3 && j.length) return [nuitsListees(j), partieTexte(p), heures(p)].filter(Boolean).join(', ');
    // bornes d'une fenêtre : début de sa première nuit retenue, fin de sa dernière (« du 12 mai 2027 à 20 h au 17 mai
    // 2027 à 6 h ») : le lecteur n'a pas à deviner si la nuit du dernier jour est comprise
    const iv = intervallesPlage(p), quand = x => `${dateLongue(x.slice(0, 10))} à ${heureTexte(x.slice(11))}`;
    const bornes = f.map(x => iv.filter(v => v.debut.slice(0, 10) >= x.du && v.debut.slice(0, 10) <= plusJours(x.au, 1))).filter(l => l.length)
      .map(l => `du ${quand(l[0].debut)} au ${quand(l[l.length - 1].fin)}`);
    return [`chaque nuit${filtre ? ` ${filtre}` : ''}`, partieTexte(p), heures(p), enumerer(bornes)].filter(Boolean).join(', ');
  }
  if (f.length === 1 && f[0].du === f[0].au && !filtre) return `le ${dateLongue(f[0].du)}, ${heures(p)}`;
  return [`chaque jour${filtre ? ` ${filtre}` : ''}`, heures(p), enumerer(f.map(x => intervalleDates(x.du, x.au)))].filter(Boolean).join(', ');
}
// Résumé court pour les listes de la page : « P1 · nuits du 15/07 au 18/07 · 21:00 → 06:00 »
export function plageResume(p) {
  const f = fenetresValides(p), c = x => x.split('-').reverse().slice(0, 2).join('/');
  const dates = f.length ? f.map(x => (x.au && x.au !== x.du ? `${c(x.du)}→${c(x.au)}` : x.au ? c(x.du) : `dès ${c(x.du)}`)).join(', ') : 'dates à indiquer';
  return `${p.id} · ${(TYPES_PLAGE[p.type]?.libelle || '').toLowerCase()} ${dates}${heureValide(p.de) || heureValide(p.a) ? ` · ${p.de || '…'} → ${p.a || '…'}` : ''}${p.partie ? ` · ${p.partie === '1' ? '1re' : '2e'} partie` : ''}`;
}

// ------------------------------------------------------------------------------------------------------------
// Gestes
// ------------------------------------------------------------------------------------------------------------
// Scinder une nuit en première et deuxième partie (à l'heure de coupure) : la plage devient la première partie, une
// plage nouvelle (même soirs) porte la deuxième. Rend l'identifiant de la nouvelle plage, ou null.
export function scinderNuit(plages, id, coupure = '01:00') {
  const i = plages.findIndex(p => p.id === id), p = plages[i];
  if (!p || p.type !== 'nuits' || !heureValide(coupure) || plages.length >= MAX_PLAGES) return null;
  const q = { ...structuredClone(p), id: idLibre(plages), de: coupure, partie: '2' };
  Object.assign(p, { a: coupure, partie: '1' });
  plages.splice(i + 1, 0, q);
  return q.id;
}
// Saisie de l'État : la période de l'arrêté calculée d'après les plages (sauf si l'agent la fixe à la main). Rend la
// période calculée, ou null (pas de plage datée, période fixée à la main, arrêté permanent).
export function appliquerCalendrier(s) {
  const ex = s?.exploitation;
  if (!ex || s.type !== 'temporaire' || ex.periode_manuelle || !(ex.plages || []).length) return null;
  const p = periodeDesPlages(ex.plages);
  if (!p) return null;
  Object.assign(s.periode, { mode: 'continu', debut: p.debut, heure_debut: p.heure_debut, fin: p.fin, heure_fin: p.heure_fin });
  return p;
}
// Contrôles propres au calendrier : [{ id, niveau, message }].
export function controlesCalendrier(ex, per = {}) {
  const out = [], ajouter = (id, niveau, message) => out.push({ id, niveau, message });
  const plages = ex?.plages || [];
  if (plages.length > MAX_PLAGES) ajouter('cal-nombre', 'bloquant', `${MAX_PLAGES} plages au plus.`);
  const ids = new Set();
  for (const p of plages) {
    const n = `Plage ${p.id}`;
    if (ids.has(p.id)) ajouter(`cal-id-${p.id}`, 'bloquant', `${n} : identifiant en double.`);
    ids.add(p.id);
    if (!fenetresValides(p).length) ajouter(`cal-dates-${p.id}`, 'bloquant', `${n} : indiquez ses dates (du … au …).`);
    for (const [k, f] of (p.fenetres || []).entries())
      if ((f.du || f.au) && !(dateValide(f.du) && (p.type === 'continu' ? !f.au || dateValide(f.au) : dateValide(f.au)))) ajouter(`cal-fenetre-${p.id}-${k}`, 'bloquant', `${n}, fenêtre ${k + 1} : date incomplète.`);
      else if (dateValide(f.du) && dateValide(f.au) && f.au < f.du) ajouter(`cal-ordre-${p.id}-${k}`, 'bloquant', `${n}, fenêtre ${k + 1} : la fin précède le début.`);
    if (p.type !== 'continu' && (!heureValide(p.de) || !heureValide(p.a))) ajouter(`cal-heures-${p.id}`, 'bloquant', `${n} : indiquez les heures (de … à …).`);
    else if (p.type === 'continu' && (!heureValide(p.de) || (fenetresValides(p).some(f => f.au) && !heureValide(p.a)))) ajouter(`cal-heures-${p.id}`, 'bloquant', `${n} : indiquez l’heure de début et l’heure de fin.`);
    // une nuit qui ne passe pas minuit, un jour qui le passe : saisie probablement inversée
    if (p.type === 'nuits' && heureValide(p.de) && heureValide(p.a) && p.a > p.de && !p.partie)
      ajouter(`cal-nuit-${p.id}`, 'à vérifier', `${n} : nuit de ${heureTexte(p.de)} à ${heureTexte(p.a)}, qui ne passe pas minuit ; pour une nuit, l’heure de fin (6 h) précède l’heure de début (21 h).`);
    if (p.type === 'jours' && heureValide(p.de) && heureValide(p.a) && p.a <= p.de)
      ajouter(`cal-jour-${p.id}`, 'à vérifier', `${n} : jour de ${heureTexte(p.de)} à ${heureTexte(p.a)} : la fin précède le début, la plage passe minuit. Choisissez « nuits » si c’est une nuit.`);
    if (p.type === 'continu' && fenetresValides(p).some(f => f.au === f.du) && heureValide(p.de) && heureValide(p.a) && p.a <= p.de)
      ajouter(`cal-continu-${p.id}`, 'bloquant', `${n} : même jour, l’heure de fin doit suivre l’heure de début.`);
    if (fenetresValides(p).length && p.type !== 'continu' && !joursDePlage(p).length) ajouter(`cal-vide-${p.id}`, 'bloquant', `${n} : aucun jour retenu (jours de la semaine ou fériés exclus).`);
  }
  if (nombreIntervalles(plages) >= MAX_INTERVALLES) ajouter('cal-trop', 'à vérifier', `Plus de ${MAX_INTERVALLES} nuits ou jours : vérifiez les dates.`);
  // période fixée à la main : elle doit couvrir les plages
  const c = periodeDesPlages(plages);
  if (ex?.periode_manuelle && c && dateValide(per.debut) && dateValide(per.fin) && (`${c.debut}T${c.heure_debut}` < `${per.debut}T${per.heure_debut || '00:00'}` || (c.fin && `${c.fin}T${c.heure_fin}` > `${per.fin}T${per.heure_fin || '23:59'}`)))
    ajouter('cal-hors-periode', 'à vérifier', 'Les plages débordent de la période fixée à la main : rien ne s’applique hors de la période de l’arrêté.');
  // mesures et plages : une mesure rattachée à une plage absente ; des mesures sans plage quand il y en a
  const seqs = ex?.sequences || [];
  for (const [i, q] of seqs.entries()) {
    if (q.plage && !plages.some(p => p.id === q.plage)) ajouter(`cal-ref-${i}`, 'bloquant', `Mesures de la séquence ${i + 1} : plage ${q.plage} introuvable ; choisissez-en une autre.`);
    else if (plages.length && !q.plage && !(q.debut || q.nuit_de) && (q.mesures || []).length) ajouter(`cal-sans-${i}`, 'à vérifier', `Séquence ${i + 1} (${(q.mesures || []).length} mesure${(q.mesures || []).length > 1 ? 's' : ''}) sans plage : la période entière de l’arrêté s’applique.`);
  }
  // plage qui commence après la fin de l'arrêté, ou plage sans mesure
  for (const p of plages) {
    if (!seqs.some(q => q.plage === p.id)) ajouter(`cal-inutile-${p.id}`, 'information', `Plage ${p.id} : aucune mesure ne s’y rattache.`);
  }
  return out;
}
