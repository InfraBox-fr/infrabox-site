// Module « Arrêtés de voirie » : tout ce que DiaLog publie (25/12/2026, outils/arretes/releve_dialog.py).
// Pur (aucun accès au DOM ni au réseau) : la page (app.mjs, terrain.mjs), l'accueil du site (site/accueil/) et les essais
// (outils/essais-arretes-dialog.mjs) l'emploient tels quels.
//
//  1. Les fichiers de donnees/dialog/ sont allégés (clés courtes, tracés encodés) : `completer` les remet au format
//     `infrabox-arretes/1` que le reste du module connaît.
//  2. Un arrêté de DiaLog se dit avec d'autres mots qu'un acte lu sur le site d'une mairie : « en vigueur au 25/12/2026 »,
//     « échu », « hors période ». Les états du calcul (regles.mjs) ne changent pas ; seuls leurs noms affichés changent.
//  3. L'index : 384 organisations et 2 452 communes au 25/12/2026. On y cherche en tapant ; aucune liste n'est déroulée.
// DiaLog n'a pas de valeur juridique et n'est pas complet : chaque vue le dit (mention).

export const DOSSIER = 'donnees/dialog/';
const ADRESSE = 'https://dialog.beta.gouv.fr/regulations/';
export const FAMILLES = Object.freeze({ i: 'circulation interdite / fermeture', v: 'limitation de vitesse', s: 'interdiction de stationner', a: 'circulation alternée',
  d: 'interdiction de dépasser', u: 'sens unique / sens interdit', t: 'poids lourds / tonnage', g: 'gabarit (hauteur, largeur, longueur)', x: '(autre mesure)' });
const DIT = { i: 'Circulation interdite', v: 'Vitesse limitée', s: 'Stationnement interdit', a: 'Circulation alternée', d: 'Dépassement interdit', u: 'Sens unique', x: 'Autre mesure (voir l’arrêté)' };
const TYPE = { p: 'permanent', t: 'temporaire' };
const PORTEE = { e: 'emplacement', p: 'portion' };
const STRUCTURE = 'donnée structurée';

// ---------------------------------------------------------------------------------------------------------------
// 1. Remise en forme
// ---------------------------------------------------------------------------------------------------------------
// Tracé encodé (« polyline », 5 décimales) → [[lon, lat], …].
export function decoder(texte) {
  const out = [];
  let i = 0, x = 0, y = 0;
  const lire = () => {
    let r = 0, d = 0, c;
    do { c = texte.charCodeAt(i++) - 63; r |= (c & 0x1f) << d; d += 5; } while (c >= 0x20);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < texte.length) { y += lire(); x += lire(); out.push([Math.round(x) / 1e5, Math.round(y) / 1e5]); }
  return out;
}
export function geometrie(g) {
  if (!g) return null;
  const lignes = (g.L || []).map(decoder), points = g.P ? decoder(g.P) : [];
  const L = lignes.length > 1 ? { type: 'MultiLineString', coordinates: lignes } : lignes.length ? { type: 'LineString', coordinates: lignes[0] } : null;
  if (L && !points.length) return L;
  if (!L && points.length === 1) return { type: 'Point', coordinates: points[0] };
  return { type: 'GeometryCollection', geometries: [...(L ? [L] : []), ...points.map(p => ({ type: 'Point', coordinates: p }))] };
}
export const estAllege = doc => !!doc?.releve?.allege;

function voieComplete(v) {
  const w = { nom: v.nom, rattachement: 'DiaLog', geom: geometrie(v.geom) };
  if (v.g) w.groupe = v.g;
  if (Number.isInteger(v.p)) w.p = v.p;
  return w;
}
// Un arrêté : les clés courtes redeviennent celles du module. Sans n° lisible, un repère tiré de l'identifiant de DiaLog.
function arreteComplet(a, organisations) {
  const o = organisations?.[a.o] || null;
  const f = { niveau: STRUCTURE };
  return { id: `dialog-${a.u}`, numero: a.n || `DiaLog-${a.u.replaceAll('-', '').slice(-10)}`, sans_numero: !a.n, date: a.d || null, date_publication: null, type: TYPE[a.t] || 'inconnu',
    mesures: [...(a.m || '')].map(c => FAMILLES[c] || FAMILLES.x).filter((m, i, l) => l.indexOf(m) === i), valeurs: a.x || {}, debut: a.d || null, fin: a.f || null,
    voies: (a.v || []).map(k => ({ cle: String(k), fiabilite: STRUCTURE })), troncons: a.r || [], portee: PORTEE[a.q] || 'voie', abroge: [], voirie: true,
    lien: a.l || null, lien_page: false, lien_dialog: ADRESSE + a.u, source: 'dialog', lecture: 'DiaLog', organisation: o?.nom || null, organisation_siret: o?.siret || null,
    prolonge: !!a.h, detail: a.z || null, fiabilite: { numero: f, type: f, debut: f, fin: f, mesure: f }, pages: {}, extraits: {} };
}
// Tête d'un relevé, ou fichier des échus (`organisations` : celles de la tête). Rend le même objet, au format du module.
export function completer(doc, organisations = doc?.organisations) {
  if (!doc) return doc;
  doc.voies = Object.fromEntries(Object.entries(doc.voies || {}).map(([k, v]) => [k, voieComplete(v)]));
  doc.arretes = (doc.arretes || []).map(a => arreteComplet(a, organisations));
  if (doc.releve?.allege) doc.releve.perimetre ||= doc.reseau ? 'Arrêtés publiés dans DiaLog par cette organisation' : 'Arrêtés publiés dans DiaLog dont le tracé touche la commune, quel que soit leur auteur';
  return doc;
}
// Un paquet de tracés exacts.
export function completerPaquet(p) {
  return { ...p, voies: Object.fromEntries(Object.entries(p?.voies || {}).map(([k, g]) => [k, geometrie(g)])) };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Les mots
// ---------------------------------------------------------------------------------------------------------------
const fr = iso => (iso ? String(iso).split('-').reverse().join('/') : '?');
export const estDialog = a => a?.source === 'dialog';
// Sans n° lisible, `numero` est un repère interne (« DiaLog-d32eb232af », ou « doc-3702 » : le n° du fichier sur le site de la
// mairie). Il sert au calcul, jamais à l'écran, où l'on dit « sans numéro ».
export const sansNumero = a => !!a?.sans_numero || /^doc-\d+$/.test(a?.numero || '');
export const numeroDit = a => (sansNumero(a) ? 'sans numéro' : `n° ${a.numero}`);
// Le même, pour une liste où plusieurs arrêtés sans numéro se suivent : avec sa date. Et pour une colonne « N° ».
export const numeroDate = a => { const d = a.date || a.date_publication || a.debut; return sansNumero(a) && d ? `sans numéro, du ${fr(d)}` : numeroDit(a); };
export const numeroSeul = a => (sansNumero(a) ? 'sans numéro' : a.numero);
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const heure = m => { const h = Math.floor((m % 1440) / 60), r = m % 60; return m >= 1439 ? '24 h' : r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`; };

// Jours 1 (lundi) à 7 (dimanche) → « du lundi au vendredi », « les samedis et dimanches ».
export function joursDits(j) {
  if (!j?.length || j.length === 7) return '';
  if (j.length === 1) return `le ${JOURS[j[0] - 1]}`;
  if (j.length > 2 && j.every((x, i) => !i || x === j[i - 1] + 1)) return `du ${JOURS[j[0] - 1]} au ${JOURS[j.at(-1) - 1]}`;
  const n = j.map(x => JOURS[x - 1]);
  return `les ${n.slice(0, -1).join(', ')} et ${n.at(-1)}`;
}
export function periodeDite(p) {
  const h = (p.h || []).map(([a, b]) => `de ${heure(a)} à ${heure(b)}`).join(' et ');
  const d = p.d && p.f ? (p.d === p.f ? `le ${fr(p.d)}` : `du ${fr(p.d)} au ${fr(p.f)}`) : p.d ? `à partir du ${fr(p.d)}` : p.f ? `jusqu’au ${fr(p.f)}` : '';
  return [d, joursDits(p.j), h].filter(Boolean).join(', ');
}
// Une mesure en clair : « Circulation interdite aux véhicules de plus de 3,5 t ; sauf riverains, secours ; du lundi au vendredi, de 8 h à 21 h ».
export function mesureDite(z) {
  const t = DIT[z.m] || DIT.x;
  const quoi = z.m === 'v' && z.k ? `${t} à ${[z.k].flat().join(' ou ')} km/h` : t;
  const x = (z.x || []).map(v => (/^(?:véhicules|poids|bus|cycles|piétons|camping|remorques|certains)/.test(v) ? `aux ${v.replace(/^certains /, '')}` : `au ${v}`));
  const p = (z.p || []).map(periodeDite).filter(Boolean);
  return [quoi + (x.length ? ` ${x.join(', ')}` : ''), z.s?.length ? `sauf ${z.s.join(', ')}` : '', p.slice(0, 4).join(' ; ') + (p.length > 4 || z.pn ? ' ; et d’autres dates (voir l’arrêté)' : '')].filter(Boolean).join(' ; ');
}
// Les mesures d'un arrêté, une phrase chacune, avec leurs voies quand elles diffèrent.
export function mesuresDites(a) {
  if (a.detail) return a.detail.map(z => ({ texte: mesureDite(z), voies: z.v ? z.v.map(i => a.voies[i]?.cle).filter(k => k !== undefined) : null }));
  const code = Object.entries(FAMILLES);
  return (a.mesures || []).map(m => { const c = code.find(([, f]) => f === m)?.[0] || 'x'; return { texte: mesureDite({ m: c === 't' || c === 'g' ? 'i' : c, k: a.valeurs?.vitesse_kmh?.length ? a.valeurs.vitesse_kmh : null }), voies: null }; });
}
// La mesure s'applique-t-elle ce jour-là ? Seuls les jours comptent, pas l'heure ; dans le doute (périodes trop nombreuses pour
// être toutes publiées, mesure sans période) : oui.
export function sAppliqueLe(a, jour) {
  const z = a.detail || [];
  if (!z.length || z.some(m => !m.p?.length || m.pn)) return true;
  const n = (new Date(`${jour}T12:00:00Z`).getUTCDay() + 6) % 7 + 1;
  return z.some(m => m.p.some(p => (!p.d || p.d <= jour) && (!p.f || p.f >= jour) && (!p.j || p.j.includes(n))));
}
// Un acte lu sur le site d'une mairie : les mots de l'écran pour chaque état du calcul (js/regles.mjs, ETATS). « En vigueur » ne
// se dit jamais seul : ce n'est que ce que disent les dates publiées.
export const MOTS_ETATS = Object.freeze({ 'vivant présumé': 'en vigueur, d’après les dates', 'échu constaté': 'échu', 'échu présumé': 'échu, à confirmer', inconnu: 'état inconnu' });
// Le nom de l'état affiché.
export function etatDit(a, jour, ETATS) {
  if (!estDialog(a)) return a.etat === ETATS.INCONNU && /^pas encore en vigueur/.test(a.motif || '') ? 'pas encore commencé' : MOTS_ETATS[a.etat] || a.etat;
  if (a.etat === ETATS.VIVANT) return sAppliqueLe(a, jour) ? `en vigueur au ${fr(jour)}` : 'en vigueur, hors période ce jour';
  if (a.etat === ETATS.ECHU || a.etat === ETATS.ECHU_PRESUME) return 'échu';
  return a.debut && a.debut > jour ? `hors période : dès le ${fr(a.debut)}` : a.fin ? 'sans date de début' : 'sans date de fin';
}
// Pourquoi cet état : les dates de DiaLog, rien d'autre.
export function motifDit(a, ETATS) {
  if (a.etat === ETATS.ECHU || a.etat === ETATS.ECHU_PRESUME) return `date de fin dépassée (${fr(a.fin)})`;
  if (a.etat === ETATS.VIVANT) return a.type === 'permanent' ? `permanent depuis le ${fr(a.debut)}, sans date de fin dans DiaLog` : `temporaire, du ${fr(a.debut)} au ${fr(a.fin)}`;
  return a.fin || !a.debut ? `commence le ${fr(a.debut)}` : `temporaire, depuis le ${fr(a.debut)}, sans date de fin dans DiaLog`;
}
// Le nom d'un état dans les filtres, la légende et les chiffres d'une vue DiaLog.
export function etatFiltre(etat, jour, ETATS) {
  return { [ETATS.VIVANT]: `en vigueur au ${fr(jour)}`, [ETATS.ECHU]: 'échu', [ETATS.ECHU_PRESUME]: 'échu, à confirmer', [ETATS.INCONNU]: 'hors période ou sans date de fin' }[etat] || etat;
}
export const MENTION = 'DiaLog n’a pas de valeur juridique et n’est pas complet : il ne contient que ce que chaque collectivité y a saisi. Seul l’arrêté fait foi.';

// ---------------------------------------------------------------------------------------------------------------
// 3. L'index
// ---------------------------------------------------------------------------------------------------------------
export const GENRES = Object.freeze({ commune: 'Commune', intercommunalité: 'Intercommunalité', département: 'Département', DIR: 'Direction interdépartementale des routes',
  préfecture: 'Préfecture', DDT: 'Direction départementale des territoires', région: 'Région', autre: 'Autre organisme' });
const VIDE = Object.freeze({ releve: null, organisations: [], communes: {}, totaux: null });
export const indexValide = x => (x && x.releve && Array.isArray(x.organisations) && x.communes && typeof x.communes === 'object' ? x : VIDE);
export const simple = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Les nombres d'une commune, [en vigueur, hors période, échus] à la date du relevé ; null si DiaLog n'a rien pour elle.
export const nombresCommune = (index, insee) => (Array.isArray(index?.communes?.[insee]) ? index.communes[insee] : null);
// Le relevé du site de la mairie, s'il existe. Une commune relevée autrefois dans DiaLog (Bouc-Bel-Air, Salon-de-Provence ; ces
// deux fichiers servent encore à la rédaction d'un arrêté) suit maintenant donnees/dialog/, sauf si celui-ci manque.
export const releveDeMairie = (site, dialog, insee) => (site?.communes || []).find(x => x.insee === insee && !(dialog?.releve && String(x.lecteurs) === 'dialog')) || null;
// L'organisation d'un SIRET (ou de l'un de ses autres SIRET).
export const organisation = (index, siret) => (index?.organisations || []).find(o => o.siret === siret || o.alias?.includes(siret)) || null;
// Une intercommunalité par son SIREN, un département par son n°, une commune par son code INSEE.
export const organisationDe = (index, genre, code) => (index?.organisations || []).find(o => o.genre === genre && o.code === code) || null;

// Recherche dans les organisations qui ont leur propre vue (les communes viennent de l'API géographique). Tous les mots tapés
// doivent commencer un mot du nom ; les noms qui commencent par la frappe d'abord, puis les plus fournis.
export function chercher(index, q, max = 6) {
  const mots = simple(q).split(' ').filter(Boolean);
  if (!mots.length || simple(q).length < 2) return [];
  const debut = simple(q);
  return (index?.organisations || []).filter(o => o.genre !== 'commune').map(o => {
    const nom = simple(`${o.nom} ${GENRES[o.genre] || ''} ${o.genre}`), ses = nom.split(' ');
    return mots.every(m => ses.some(x => x.startsWith(m))) ? { o, rang: nom.startsWith(debut) || simple(o.nom.replace(/^.*? : /, '')).startsWith(debut) ? 0 : 1 } : null;
  }).filter(Boolean).sort((a, b) => a.rang - b.rang || b.o.n[0] - a.o.n[0] || b.o.n[2] - a.o.n[2]).slice(0, max).map(x => x.o);
}
// L'ordre des propositions : la commune du nom exact, celles qui commencent par la frappe et ont des arrêtés, les organisations,
// puis les autres communes. Une commune sans arrêté reste proposée : la page lui dit où chercher.
export function ranger(communes, orgs, q, pleine, max = 9) {
  const t = simple(q), rang = c => (simple(c.nom) === t ? 0 : simple(c.nom).startsWith(t) && pleine(c) ? 1 : 3);
  return [...communes.map(c => [rang(c), c]), ...orgs.map(o => [2, o])].sort((a, b) => a[0] - b[0]).slice(0, max).map(x => x[1]);
}
const pl = (n, mot) => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;
// « 12 en vigueur, 3 hors période, 40 échus » : sans les zéros.
export function nombresDits(n) {
  if (!n) return '';
  const [v, a, e] = n;
  return [v ? `${v.toLocaleString('fr-FR')} en vigueur` : '', a ? `${a.toLocaleString('fr-FR')} hors période` : '', e ? pl(e, 'échu') : ''].filter(Boolean).join(', ') || 'aucun arrêté';
}
// Ce qu'on dit d'une commune sans rien dans DiaLog : jamais une impasse. `autour` : organisations qui la couvrent et publient.
export function phraseVide(nom, index) {
  return index?.releve
    ? `Au ${fr(index.releve)}, DiaLog ne contient aucun arrêté pour ${nom}. Cela ne veut pas dire qu’il n’y en a pas : ils peuvent être publiés ailleurs (site de la mairie, affichage, registre).`
    : `Les arrêtés publiés dans DiaLog ne répondent pas pour le moment.`;
}
