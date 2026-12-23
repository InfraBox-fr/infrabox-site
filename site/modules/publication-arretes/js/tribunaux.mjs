// Tribunal administratif compétent d'après le département de la commune (23/12/2026). Pur.
//
// Source : Conseil d'État, « La carte des juridictions administratives », tableau « Tribunal / Départements concernés »
//   https://www.conseil-etat.fr/qui-sommes-nous/les-tribunaux-et-cours/la-carte-des-juridictions-administratives
//   lue le 23/12/2026. Sièges recoupés le même jour avec l'annuaire de l'administration (service-public.gouv.fr, DILA) :
//   40 tribunaux y ont une fiche ; Saint-Barthélemy et Saint-Martin n'en ont pas de séparée.
// Ce n'est qu'une proposition : le nom reste modifiable dans l'acte (étape 5), et l'outil AOT s'en sert pour préremplir.
//
// « nom » s'emploie après « tribunal administratif de » : il porte son article outre-mer (« la Guadeloupe »).
const RESSORTS = {
  Amiens: '02 60 80', Bastia: '2A 2B', Besançon: '25 39 70 90', Bordeaux: '24 33 47', Caen: '14 50 61', 'Cergy-Pontoise': '92 95',
  'Châlons-en-Champagne': '08 10 51 52', 'Clermont-Ferrand': '03 15 43 63', Dijon: '21 58 71 89', Grenoble: '26 38 73 74',
  Lille: '59 62', Limoges: '19 23 36 87', Lyon: '01 07 42 69', Marseille: '04 05 13', Melun: '77 94', Montpellier: '11 34 66',
  Montreuil: '93', Nancy: '54 55 88', Nantes: '44 49 53 72 85', Nice: '06', Nîmes: '30 48 84', Orléans: '18 28 37 41 45',
  Paris: '75', Pau: '32 40 64 65', Poitiers: '16 17 79 86', Rennes: '22 29 35 56', Rouen: '27 76', Strasbourg: '57 67 68',
  Toulon: '83', Toulouse: '09 12 31 46 81 82', Versailles: '78 91',
  'la Guadeloupe': '971', 'la Martinique': '972', 'la Guyane': '973', 'La Réunion': '974', 'Saint-Pierre-et-Miquelon': '975',
  Mayotte: '976', 'Saint-Barthélemy': '977', 'Saint-Martin': '978', 'Wallis-et-Futuna': '986', 'la Polynésie française': '987',
  'la Nouvelle-Calédonie': '988',
};
export const TRIBUNAUX = Object.freeze(Object.fromEntries(Object.entries(RESSORTS).flatMap(([n, l]) => l.split(' ').map(d => [d, n]))));
export const SOURCE_TRIBUNAUX = 'Conseil d’État, carte des juridictions administratives, lue le 23/12/2026';
// Tribunaux sans fiche séparée dans l'annuaire de l'administration : le greffe est à confirmer avant de l'écrire.
export const TRIBUNAUX_A_CONFIRMER = Object.freeze(['977', '978']);

export const nomTribunal = departement => (Object.hasOwn(TRIBUNAUX, String(departement)) ? TRIBUNAUX[departement] : '');
// « tribunal administratif de Nîmes », « tribunal administratif d'Amiens » ; '' si le département n'est pas dans la table.
export const complementTribunal = (nom, apostrophe = "'") => (/^[AEIOUÉ]/.test(nom) ? `d${apostrophe}${nom}` : `de ${nom}`);
export function tribunalDuDepartement(departement) {
  const n = nomTribunal(departement);
  return n ? `tribunal administratif ${complementTribunal(n)}` : '';
}
