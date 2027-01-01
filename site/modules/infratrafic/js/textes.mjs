// Les mots de l'écran (02/01/2027). Le moteur écrit des phrases de technicien : elles vont telles quelles dans le PDF,
// l'Excel et le CSV, qui ne changent pas. Ici, les mêmes phrases sont redites en mots simples, pour l'écran seulement :
// mêmes chiffres, mêmes limites, mêmes prudences. Une phrase inconnue passe sans être touchée. Fonctions pures, sans DOM.

const REDITES = [
  // ── Comptage retenu (étape 2)
  [/^TMJA(?: \d{4})? réparti heure par heure selon le profil de repli \(note Sétra n° 77\), faute de profil horaire observé\.$/, ""],   // dit par phraseProfil
  [/^Pas de profil « (.+) » pour cette station : profil « (.+) » utilisé\.$/,
    "Ce comptage n'a pas de détail heure par heure pour « $1 » : nous prenons celui de « $2 »."],
  [/^Station à un seul sens : son profil est recopié sur l'autre sens\. Préférez la station du sens opposé si elle existe\.$/,
    "Ce comptage ne couvre qu'un seul sens : nous l'avons recopié sur l'autre. S'il existe un comptage pour l'autre sens, préférez-le."],
  [/^TMJA d'un seul sens doublé pour obtenir les deux sens \(trafic supposé équilibré\)\.$/,
    "Ce comptage ne couvre qu'un seul sens : nous l'avons doublé, en supposant autant de trafic dans l'autre."],
  [/^Part de poids lourds inconnue à cette station : celle du scénario est gardée\.$/,
    "Ce comptage ne donne pas la part de poids lourds : nous gardons celle de vos réglages (5 % à défaut)."],
  [/^Ce TMJA est reconstitué à (\d+) % par le modèle de la source : préférez une station mieux mesurée si elle existe\.$/,
    "$1 % de ce chiffre est recalculé par le producteur du comptage, pas mesuré : préférez un comptage mieux mesuré s'il existe."],
  [/^TMJA médian de (\d+) stations (.+)$/, "D'après $1 comptages $2 (la valeur du milieu)"],
  // ── Avertissements du résultat (étape 4)
  [/^Trafic estimé par typologie : TMJA médian de (\d+) stations (.+)\. C'est une estimation, pas une mesure : à remplacer par un comptage\.$/,
    "Trafic estimé d'après $1 comptages $2. C'est une estimation, pas une mesure : à remplacer par un comptage."],
  [/^TMJA de (.+) véh\/j hors du domaine de validité de la note Sétra n° 77 \((.+) à (.+) véh\/j\) : profil indicatif\.$/,
    "La répartition du trafic sur les 24 heures est seulement indicative : la méthode employée vaut de $2 à $3 véhicules par jour, et vous en avez $1."],
  [/^Profil horaire interurbain appliqué à une voie urbaine : à remplacer par un comptage dès que possible\.$/,
    "La répartition du trafic sur les 24 heures est celle d'une route de campagne, appliquée ici à une rue : à remplacer par un comptage dès que possible."],
  [/^(.+) : la demande dépasse la capacité \((.+ %)\)\.$/,
    "$1 : au pire moment, il arrive plus de véhicules que les travaux ne peuvent en laisser passer ($2)."],
  [/^(.+) : la file ne se résorbe pas d'un jour à l'autre ; la mesure ne peut pas être maintenue plusieurs jours en l'état\.$/,
    "$1 : la file ne se vide pas d'un jour à l'autre. Ces travaux ne peuvent pas durer plusieurs jours avec ces réglages."],
  [/^Le coefficient de réduction de capacité selon la largeur n'a pas de source française publiée : c'est une hypothèse\.$/,
    "L'effet de la largeur sur le nombre de véhicules qui passent est une hypothèse : aucune source française ne l'a publié."],
  [/^Basculement : coefficient de cohabitation de 0,80 sans source publiée ; un basculement partiel rend le chantier non courant\.$/,
    "Circulation basculée sur l'autre chaussée : la baisse du nombre de véhicules qui passent (coefficient 0,80) est une hypothèse, sans source publiée. Si une partie seulement du trafic est basculée, le chantier n'est plus « courant »."],
  [/^Coupure par bretelle : capacité de la bretelle et coefficients de déviation sans source publiée, à lire comme des hypothèses\.$/,
    "Sortie par la bretelle : le nombre de véhicules qu'elle laisse passer et la part de trafic déviée sont des hypothèses, sans source publiée."],
  [/^Attente au rouge jusqu'à (\d+) s : au-delà des 2 min 30 admises pour des feux d'alternat \(Sétra\)\.$/,
    "Attente au rouge jusqu'à $1 secondes : c'est plus que les 2 min 30 admises pour des feux de chantier."],
  [/^Piquets K10 la nuit : à éviter \(IISR, 8e partie, art\. 127\)\.$/,
    "Agents avec panneaux (piquets K10) la nuit : à éviter, selon les règles nationales de signalisation (IISR, 8e partie, article 127)."],
  // ── Motifs d'une gêne (verdict et frise)
  [/demande supérieure à la capacité \((.+? %)\)/, "plus de véhicules que les travaux ne peuvent en laisser passer ($1)"],
  [/file qui ne se résorbe pas d'un jour à l'autre/, "file qui ne se vide pas d'un jour à l'autre"],
];

/** Une phrase du moteur, en mots simples. Rend "" quand l'écran le dit déjà ailleurs. */
export function enClair(phrase) {
  let t = String(phrase ?? "");
  for (const [motif, redite] of REDITES) t = t.replace(motif, redite);
  return t;
}
export const toutesEnClair = (phrases) => (phrases || []).map(enClair).filter(Boolean);

/** Étape 2 : d'où vient la répartition du trafic sur la journée. */
export const phraseProfil = (profilObserve) => (profilObserve
  ? "Le trafic de chaque heure a été mesuré."
  : "Ce comptage donne un total par jour, pas le trafic de chaque heure : nous l'avons réparti sur la journée comme sur une route ordinaire, avec une pointe le matin et une le soir.");

/** « … (Vaucluse) (Licence Ouverte 2.0 (Etalab)) » → « … (Vaucluse), Licence Ouverte 2.0 (Etalab) » */
export const sourceEnClair = (mention) => String(mention || "").replace(/ \((Licence [^()]*(?:\([^()]*\))?)\)$/, ", $1");

/** Pourquoi un comptage est proposé. */
const RAISONS = { "même axe": "même route", "même type de réseau": "même genre de route", "profil horaire": "trafic connu heure par heure" };
export const raisonEnClair = (raison) => RAISONS[raison] || raison;

/** Conseil d'horaires : quand toutes les heures de début essayées conviennent, on le dit, plutôt que « commencez entre
 *  0 h 00 et 23 h 30 ». */
export function conseilEnClair(creneaux, conseil, duree) {
  if (creneaux.length && creneaux.every((x) => x.statut === "recommande")) {
    return `Pour ${duree} de travaux, toute heure de début convient : la gêne reste faible, de jour comme de nuit.`;
  }
  return `Pour ${duree} de travaux, ${conseil}.`;
}
