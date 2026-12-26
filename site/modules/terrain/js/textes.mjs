// InfraCarto — mouvements de terrain : tous les mots de la page. Une mesure ne dit jamais la cause : on écrit « la hauteur a changé »,
// jamais « le sol a bougé » ; « à regarder sur place », jamais « danger ». Fonctions pures.
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const nombre = (v, d = 0) => Number(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u202f/g, '\u00a0');
export const annee = (d) => String(d).slice(0, 4);
export const jourTexte = (d) => { const [a, m, j] = String(d).slice(0, 10).split('-').map(Number); return `${j === 1 ? '1er' : j} ${MOIS[m - 1]} ${a}`; };
/** La date d'un inventaire, sans promettre plus qu'il ne sait : un 1er janvier y veut souvent dire « dans l'année », un 1er du mois « dans le mois ». */
export const dateSure = (d) => { const t = String(d); return t.length < 6 || /-01-01$/.test(t) ? annee(t) : t.length < 9 || /-01$/.test(t) ? `${MOIS[+t.slice(5, 7) - 1]} ${annee(t)}` : jourTexte(t); };
/** « octobre à décembre 2014 », « septembre 2021 à juillet 2022 », « avril 2022 ». */
export function periode([a, b]) {
  const [p, q] = [a, b].map((d) => [MOIS[+d.slice(5, 7) - 1], d.slice(0, 4)]);
  return p[1] === q[1] ? (p[0] === q[0] ? `${p[0]} ${p[1]}` : `${p[0]} à ${q[0]} ${p[1]}`) : `${p[0]} ${p[1]} à ${q[0]} ${q[1]}`;
}
export const annees = ([a, b]) => (annee(a) === annee(b) ? annee(a) : `${annee(a)}-${annee(b)}`);
/** « Entre avril 2013 et mai 2021 », ou, quand un relevé s'étale : « Entre le relevé de 2014 (octobre à décembre) et celui de 2022 (mai) ». */
export function entre({ avant, apres }) {
  const un = ([a, b]) => a.slice(0, 7) === b.slice(0, 7); if (un(avant) && un(apres)) return `Entre ${periode(avant)} et ${periode(apres)}`;
  const dire = (d) => { const p = periode(d); return `${annees(d)} (${d[0].slice(0, 4) === d[1].slice(0, 4) ? p.replace(/ \d{4}$/, '') : p})`; }; return `Entre le relevé de ${dire(avant)} et celui de ${dire(apres)}`;
}
/** 2,2 m ; 85 cm (au plus près de 5 cm). */
export const hauteur = (m) => { const h = Math.abs(m); return h >= 0.975 ? `${nombre(h, 1)} m` : `${Math.max(5, Math.round(h * 20) * 5)} cm`; };
const arrondi = (v) => { const p = v >= 10000 ? 1000 : v >= 1000 ? 100 : 10; return Math.max(p, Math.round(v / p) * p); };
export const surface = (m2) => `${nombre(arrondi(m2))} m²`;
export const volume = (m3) => `${nombre(arrondi(Math.abs(m3)))} m³`;
export const distance = (d) => (d < 1 ? 'au contact' : `à ${nombre(d < 20 ? Math.round(d) : Math.round(d / 10) * 10)} m`);

/** « RTE DE L'EPONNET » devient « route de l’Eponnet » ; « D28 » reste « D28 ». */
const ABREGES = { IMP: 'impasse', RTE: 'route', CHE: 'chemin', CHEM: 'chemin', R: 'rue', AV: 'avenue', BD: 'boulevard', PL: 'place', ALL: 'allée', LOT: 'lotissement', MTE: 'montée', TRA: 'traverse', PAS: 'passage', SQ: 'square', QUA: 'quartier', HAM: 'hameau', VOI: 'voie', VC: 'voie communale', CR: 'chemin rural', PROM: 'promenade', RPT: 'rond-point', ROC: 'rocade' };
const TYPES = /^(rue|ruelle|route|chemin|avenue|boulevard|place|placette|impasse|allée|allee|lotissement|montée|montee|traverse|passage|square|quartier|hameau|voie|cours|quai|sentier|promenade|rond-point|esplanade|côte|cote|descente|pont|faubourg|cité|cite|résidence|residence|villa|draille|calade|clos|parc|grande|grand|petite|petit|vieux|vieille|ancienne|ancien|rocade|chaussée|chaussee|digue|parvis|venelle|zone)$/;
const PETITS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'aux', 'au', 'sur', 'sous', 'en']);
export function nomVoie(n) {
  const t = String(n || '').trim(); if (!t || /sans nom$/.test(t)) return t || 'route sans nom'; if (/^[A-Z]{1,2} ?\d/.test(t)) return t.replace(' ', '');
  const mots = t.toLowerCase().replace(/'/g, '’').split(/\s+/), debut = ABREGES[mots[0].toUpperCase()] || mots[0];
  const beau = [debut, ...mots.slice(1).map((m) => (PETITS.has(m) ? m : m.replace(/^(?:([dl]’))?(.)/, (_, a, b) => (a || '') + b.toUpperCase())))].join(' ');
  return TYPES.test(debut) ? beau : `voie « ${beau[0].toUpperCase()}${beau.slice(1)} »`;
}
const article = (voie) => (/^A\d/.test(voie) ? `l’${voie}` : /^[A-Z]{1,2}\d/.test(voie) ? `la ${voie}` : /^route sans/.test(voie) ? 'une route sans nom' : /^chemin sans/.test(voie) ? 'un chemin sans nom' : /^[aeéiou]/.test(voie) ? `l’${voie}` : /^(chemin|boulevard|passage|square|quai|lotissement|hameau|quartier|rond|sentier|cours|pont|faubourg|clos|parc|parvis|grand |petit |vieux)/.test(voie) ? `le ${voie}` : `la ${voie}`);
/** « de la D28 », « du chemin des Prés », « de l’impasse de Buaz », « d’une route sans nom ». */
export const deVoie = (n) => `de ${article(nomVoie(n))}`.replace(/^de le /, 'du ').replace(/^de un/, 'd’un');
/** Pour une liste : « touche la D28 », « à 190 m de l’impasse de Buaz » ; vide s'il n'y a ni route ni chemin. */
export function ouEst(z) {
  const v = z.route || z.chemin; if (!v) return ''; if (z.touche) return `touche ${article(nomVoie(z.route.nom))} ou son talus`;
  return `${v.distance < 1 ? 'au contact' : distance(v.distance)} ${deVoie(v.nom)}`;
}
/** La route la plus proche, en une phrase ; null s'il n'y en a pas dans le carré. */
export function phraseRoute(z) {
  const r = z.route, c = z.chemin; if (!r && !c) return null;
  const dire = (v) => `${article(nomVoie(v.nom))}, ${distance(v.distance)}`; if (!r) return `Pas de route dans le carré. Chemin le plus proche : ${dire(c)}.`;
  return z.touche ? `La zone touche ${article(nomVoie(r.nom))} ou son talus.` : `Route la plus proche${r.sure === false ? ' trouvée dans le carré' : ''} : ${dire(r)}.`;
}

/** En titre d'une zone, et dans la liste. */
export const titreZone = (z) => `Terrain plus ${z.sens === 'gain' ? 'haut' : 'bas'} de ${hauteur(z.hauteur)}`;
export const CAUSES = 'Causes possibles : travaux, dépôt ou enlèvement de terre, mouvement du sol, végétation, erreur de mesure.';
/** Quand la moitié de la zone ou plus est sous la végétation ; et quand on ne le sait pas. */
/** Dit partout où il y a une liste : une mesure n'est pas un changement prouvé, même à découvert. */
export const DOUTE = 'Une bonne part peut être fausse, surtout à cause de la végétation : buissons, cultures, arbres.';
export const RIEN = 'Cela ne veut pas dire que rien n’est arrivé. La page ne cherche que les changements d’au moins 30 cm de haut et 50 m² d’un seul tenant, et elle en manque, même de plus grands. Une fissure ou une chute de pierres ne se voient pas ici.';
export const SOUS_ARBRES = 'Sous les arbres, le relevé voit mal le sol : à vérifier sur place avant toute conclusion.';
export const ARBRES_INCONNUS = 'Nous ne savons pas si cet endroit est sous les arbres. Sous les arbres, la mesure est moins sûre.';
/** La phrase de mesure, toujours en premier. */
export function phraseMesure(z, dates) {
  const pm = Math.max(5, Math.round(z.incertitude * 20) * 5);
  return `${entre(dates)}, la hauteur mesurée du terrain ${z.confiance === 'faible' ? 'semble avoir' : 'a'} ${z.sens === 'gain' ? 'augmenté' : 'baissé'} de ${hauteur(z.hauteur)} (à ± ${pm} cm près) sur environ ${surface(z.surface)}.`;
}
/** Ce que la carte montre autour, sans en tirer de cause. */
export const INDICES = {
  carriere: 'La carte indique une carrière à cet endroit.', eau: 'La zone est au bord de l’eau ou dans un lit de rivière : l’eau déplace la terre et gêne la mesure.',
  'bati-neuf': 'Un bâtiment est entré dans la carte après l’ancien relevé, juste à côté : pensez d’abord à un chantier.', bati: 'La zone touche un bâtiment.',
  champ: 'La zone est dans une parcelle agricole.', route: 'La zone est au bord d’une route : pensez aussi à des travaux sur la route ou son talus.',
};
/** Les mêmes, en trois mots, pour une liste. */
export const EN_BREF = { carriere: 'dans une carrière', eau: 'au bord de l’eau', 'bati-neuf': 'près d’un bâtiment récent', bati: 'contre un bâtiment', champ: 'dans un champ' };

// ── Quand on ne peut pas répondre : une raison, en clair ──
export const REFUS = {
  'meme-vol': 'Les deux relevés viennent du même vol, ou de vols à moins d’un an d’écart. Les comparer dirait « rien n’a changé », à tort.',
  'sans-lidar': 'L’ancien relevé n’a pas été fait au laser, mais avec des photos ou un radar. Il est trop peu précis pour être comparé.',
  'pas-encore': 'Le relevé récent de l’IGN (LiDAR HD) n’est pas encore publié à cet endroit.',
  dates: 'La date de l’ancien relevé n’est pas sûre à cet endroit : la version en ligne de l’IGN n’est pas toujours celle que décrit sa fiche. Sans date sûre, la comparaison ne voudrait rien dire.',
  'couche-en-retard': 'Dans ce département, l’ancien relevé affiché par l’IGN est souvent plus vieux que sa fiche ne le dit. Sa date n’est pas sûre.',
  'sans-fiche': 'Nous n’avons pas la date des relevés à cet endroit : en mer, à l’étranger, ou dans un département que nous n’avons pas encore lu.',
  edition: 'L’ancien relevé affiché par l’IGN à cet endroit n’est pas celui que décrit sa fiche. Nous ne savons donc pas de quand il date.',
  'meme-surface': 'Les deux relevés sont identiques au centimètre près : c’est sans doute le même, servi deux fois.',
  vide: 'Un des deux relevés est vide à cet endroit.',
  'peu-mesure': 'Sous les arbres ou les bâtiments, l’ancien relevé a trop peu touché le sol pour que l’on puisse conclure.',
};
export const refus = (codes) => { const l = [...new Set(codes)].map((c) => REFUS[c]).filter(Boolean); return l.length ? l : ['Un des deux relevés ne peut pas être lu à cet endroit.']; };
export const PANNES = {
  reseau: 'La lecture n’a pas abouti. Vérifiez votre connexion, puis recommencez.', service: 'Le service de l’IGN n’a pas répondu comme prévu. Recommencez dans quelques minutes.',
  calcul: 'Le calcul s’est interrompu. Rechargez la page, puis recommencez.',
};
export const VOLS_MELANGES = 'L’ancien relevé mêle des vols de plusieurs années : le changement a pu avoir lieu à tout moment depuis le premier.';

// ── La réponse pour une commune ──
const ETATS = { laser: 'sans-lidar', vol: 'meme-vol', encore: 'pas-encore' };
/**
 * ligne : [état, part à deux relevés %, année avant, année après, LiDAR HD %, part comparable en ligne %, part incertaine %, même vol %].
 * Rend { ton: 'oui' | 'partie' | 'non', titre, phrase }.
 */
export function reponseCommune(ligne) {
  const non = (phrase) => ({ ton: 'non', titre: 'Nous ne pouvons pas comparer ici.', phrase });
  if (!ligne) return non('Cette commune n’est pas dans notre relevé. Son code a peut-être changé récemment.');
  const [etat, part, avant, apres, hd, ici, , vol] = ligne;
  if (etat === 5) return non('Nous n’avons pas encore étudié les relevés de l’outre-mer.');
  if (etat === 4) return non('Nous n’avons pas encore lu les dates de l’ancien relevé dans ce département.');
  if (ici >= 10) {
    const ou = ici >= 95 ? 'sur toute la commune' : ici >= 75 ? 'sur presque toute la commune' : ici >= 50 ? `sur une grande partie de la commune (${ici} %)` : `sur une partie seulement de la commune (${ici} %)`;
    return { ton: ici >= 75 ? 'oui' : 'partie', titre: `Deux relevés : ${avant} et ${apres}, ${ou}.`, phrase: ici >= 95 ? 'La hauteur du terrain peut être comparée entre ces deux dates.' : 'Sur la carte, les parties grisées ne peuvent pas être comparées.' };
  }
  if (part >= 10) return non(avant === apres ? 'Les deux relevés sont trop proches dans le temps, et l’ancien n’est pas lisible en ligne.' : `Deux relevés existent (${avant} et ${apres}), mais l’ancien n’est pas lisible en ligne avec une date sûre.`);
  const manque = 100 - (hd ?? 0), [cause] = Object.entries({ laser: 100 - manque - (vol || 0), vol: vol || 0, encore: manque }).sort((a, b) => b[1] - a[1])[0];
  return non(REFUS[ETATS[cause]].replaceAll('à cet endroit', 'dans cette commune'));
}

// ── Que faire, et qui prévenir ──
/** Le service à qui en parler : d'après le nom de la route, sinon la mairie. */
export function quiPrevenir(z) {
  const n = z.touche && z.route ? nomVoie(z.route.nom) : '';
  if (/^D\d/.test(n)) return `le service des routes du département, qui gère le plus souvent la ${n}`;
  if (/^N\d/.test(n)) return `la direction des routes de l’État, qui gère le plus souvent la ${n}`;
  if (/^A\d/.test(n)) return `le service ou la société qui exploite l’${n}`;
  return z.touche ? 'la mairie, qui gère le plus souvent les rues et les routes sans numéro' : 'la mairie';
}
export const QUE_FAIRE = 'Cherchez des fissures, un affaissement, un mur penché, des pierres tombées, ou la trace d’un chantier.';
export const AVIS = 'Pour un avis : direction départementale des territoires ou bureau d’études géotechniques. Danger immédiat : 112.';

/** À la vue d'une commune entière : ce que les listes ne savent pas. */
export const PAS_COMPRIS = 'Ces listes ne tiennent compte que des mouvements recensés par l’ONF, dans les Alpes et les Pyrénées. Ceux que recense le BRGM n’y sont pas : ils sont consultés seulement quand vous ouvrez une fiche.';

// ── Les creux : les dernières photos comparées au relevé laser ──
export const CREUX = {
  quoi: 'Les endroits dégagés où le terrain a baissé d’au moins 1 m sur au moins 100 m².',
  sol: 'Sol creusé ou emporté', tas: 'Tas enlevés ou déplacés', doute: 'Doutes',
  noteSol: 'Le terrain lui-même est plus bas. Première cause à vérifier : des travaux ; au bord d’une rivière, l’eau.', noteTas: 'De la terre, des graviers ou un autre dépôt étaient là au moment du laser. Il n’y en a plus, ou moins.', noteDoute: 'Les photos ne permettent pas de trancher.',
  ecartes: 'Le calcul y voyait une baisse, mais les photos ne montrent ni sol creusé ni tas enlevé. Ces endroits ne sont pas sur la carte.',
  libre: 'Cette vue ne se mesure pas en direct : elle est préparée et relue à l’avance.',
};
/** Qui a relu, et combien de fois : « un » pour la fiche d'un seul creux. Deux programmes d'accord peuvent se tromper ensemble : on ne dit jamais que c'est sûr. */
export const relecture = (fois, un = false) => `${un ? 'Relu' : 'Relus'} sur photos par ${fois === 2 ? 'deux programmes, l’un sans connaître les réponses de l’autre' : 'un programme'} ; pas par une personne, ni sur place.`;
export const NATURE = { sol: 'Sol creusé ou emporté', tas: 'Tas enlevé ou déplacé', doute: 'Doute' };
/** « Entre le relevé laser de juin à juillet 2021 et la photo du 13 juin 2024, … ». */
export function phraseCreux(z) {
  const pm = z.incertitude ? ` (à ± ${Math.max(5, Math.round(z.incertitude * 20) * 5)} cm près)` : '';
  return `Entre le relevé laser (${periode(z.laser)}) et les photos ${z.derniere ? `du ${jourTexte(z.derniere.date)}` : 'les plus récentes'}, la hauteur mesurée du terrain ${z.verdict === 'doute' ? 'semble avoir' : 'a'} baissé de ${hauteur(z.hauteur)} en moyenne${pm} sur environ ${surface(z.surface)}.`;
}

// ── Ce que le public ne voit pas (public.mjs) : seulement le nombre ──
const PRIVES = (n) => (n > 1 ? 'sur des terrains privés, ou que nous n’avons pas su classer' : 'sur un terrain privé, ou que nous n’avons pas su classer');
/** Dans une commune mesurée en entier. */
export const reserves = (n) => `${nombre(n)} ${n > 1 ? 'autres endroits sont' : 'autre endroit est'} ${PRIVES(n)}. La liste complète est réservée à la commune.`;
/** Dans le carré que l'on vient de mesurer ; « autres » : la page en montre déjà un. */
export const reservesIci = (n, autres = true) => `${nombre(n)} ${autres ? (n > 1 ? 'autres ' : 'autre ') : ''}${n > 1 ? 'endroits de ce carré ne sont pas montrés : ils sont' : 'endroit de ce carré n’est pas montré : il est'} ${PRIVES(n)}. Si c’est chez vous, touchez-le sur la carte.`;
export const PRIVE = 'Cet endroit est sur un terrain privé, ou que nous n’avons pas su classer. Vous le voyez parce que vous l’avez touché : il n’est dans aucune liste, et aucun lien n’y mène.';
export const PAS_ICI = 'À l’endroit touché : pas de changement mesurable.';
/** Un lien ne répond jamais pour un terrain privé ; il dit la même chose, qu'il y ait quelque chose ou non. */
export const LIEN = 'Un lien ne montre que les bords de route et le domaine public. Pour le point exact, touchez-le vous-même sur la carte.';
export const SANS_CADASTRE = 'Le cadastre n’a pas répondu : nous ne savons pas à qui est le sol, donc nous ne montrons pas les autres endroits de ce carré.';

/** L'exemple guidé : un lieu du domaine public où les photos montrent ce qui s'est passé. */
export const GUIDE = {
  titre: 'Exemple : une route neuve, à Pertuis',
  etapes: ['Lisez la mesure : le terrain est plus haut de près de 5 m.', 'Comparez les deux photos : avant, des champs ; après, une route.', 'Regardez la coupe : la route est posée sur un remblai.'],
  fin: 'Ici, les photos montrent la cause : des travaux. La mesure seule ne la dirait pas.',
};
