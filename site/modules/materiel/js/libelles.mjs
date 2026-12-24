// Ce que chaque code veut dire, en clair : le chef d'équipe ne connaît pas forcément les codes. Pur : ni page, ni réseau.
// groupe : panneaux | balisage | feux ; plaque : panonceau, fixé sous son panneau (ni pied ni lest).
const P = (nom, o = {}) => ({ groupe: 'panneaux', nom, ...o }), B = (nom, o = {}) => ({ groupe: 'balisage', nom, ...o }), F = (nom, o = {}) => ({ groupe: 'feux', nom, ...o }), S = (nom, o = {}) => ({ groupe: 'supports', nom, sansCode: true, ...o });
export const CODES = {
  AK5: P('travaux'), AK3: P('chaussée rétrécie'), AK14: P('danger'), AK17: P('feux tricolores'),
  KC1: P(v => `panneau « ${v} »`),
  B14: P(v => `vitesse limitée à ${v}`), B3: P('interdiction de dépasser'), B3a: P('interdiction de dépasser aux poids lourds'), B31: P('fin des interdictions'),
  B15: P('cédez le passage au sens opposé'), AB3a: P('cédez le passage'), C18: P('priorité sur le sens opposé'),
  B0: P('circulation interdite dans les deux sens'), B1: P('sens interdit'), B8: P('interdit aux poids lourds'), B9a: P('interdit aux piétons'),
  B6a1: P('stationnement interdit (ou B6d : arrêt et stationnement interdits)'), B6d: P('arrêt et stationnement interdits (ou B6a1 : stationnement interdit)'), C20a: P('passage pour piétons'),
  B21a1: P('passer à droite (flèche)'), B21a2: P('passer à gauche (flèche)'),
  KD8: P('changement de voie ou de chaussée'), KD9: P('circulation à double sens'), KD10a: P('une voie en moins'),
  KD21: P('direction à suivre, avec le nom de la ville'), KD22: P('flèche « Déviation »'), KD22b: P('flèche « Déviation » poids lourds'),
  KD42: P('annonce de la déviation, avec le croquis du carrefour'), KD42b: P('annonce de la déviation des poids lourds, avec croquis'),
  KD43: P('« Déviation », annonce du changement de direction'), KD43b: P('rappel « Déviation » poids lourds'), KD69: P('« Fin de déviation »'),
  KM1: P(v => `plaque de distance « ${v} »`, { plaque: true }), KM9: P(v => `plaque « ${v} »`, { plaque: true }),
  KM2: P('plaque de la longueur à double sens', { plaque: true }), M9c: P('plaque « CÉDEZ LE PASSAGE »', { plaque: true }),
  M1: P(v => `plaque de distance « ${v} »`, { plaque: true }), M4f: P('plaque du tonnage', { plaque: true }), M6f: P('plaque des dates et des heures', { plaque: true }),
  M8a: P('plaque « début » (flèche vers le haut)', { plaque: true }), M8b: P('plaque « fin » (flèche vers le bas)', { plaque: true }), M8c: P('plaque « rappel » (deux flèches)', { plaque: true }), M9z: P(v => `plaque « ${v} »`, { plaque: true }),
  K8: B(v => `barrière à chevrons, face aux véhicules${v ? `, ${v}` : ''}`), K8c: B('panneau à un chevron, sur pied', { surPied: true }), K2: B(v => `barrière rouge et blanche${v ? `, ${v}` : ''}`),
  K5a: B(v => `cônes${v ? ` de ${v}` : ''}`), K5b: B('piquets'), K5c: B('balises (alignement)'), K16: B(v => `séparateurs${v ? ` de ${v}` : ''}, à lester`),
  garde: B('barrières pour protéger les piétons', { sansCode: true }), rampe: B('rampes entre trottoir et chaussée', { sansCode: true }),
  passage: B('passage piéton provisoire, bandes jaunes', { sansCode: true }), marquage: B('bande jaune de marquage provisoire', { sansCode: true, unite: 'm' }),
  KR11: F('feux tricolores de chantier'), K10: F('piquets « passez / arrêtez », un par agent'), KR2: F('feux jaunes clignotants'),
  KR41: F('rampe lumineuse, sur le véhicule'), KR42: F('flèche lumineuse, sur le véhicule'), FLR: F('flèche lumineuse de rabattement, sur remorque ou véhicule'),
  biseauFeux: F('feux à défilement pour le biseau, la nuit', { sansCode: true }), frontFeux: F('feux au passage d’une chaussée à l’autre, la nuit', { sansCode: true }),
  telecommande: F('télécommande des feux', { sansCode: true }), radio: F('radios', { sansCode: true }),
  vehicule: F('véhicules du chantier', { sansCode: true }), agent: F('agents pour régler la circulation', { sansCode: true }),
  support: S('supports de panneau'), pied: S('pieds de barrière, pour K2 et K8'), socle: S('socles de balise K5c'),
  blocPanneau: S(v => `blocs de lest : ${v} par panneau`), blocPied: S(v => `blocs de lest : ${v} par pied de K2 ou de K8`),
  lestInconnu: S(v => `lest pour ${v}`, { unite: 'à demander' }), lestTotal: S('total de lest à charger', { unite: 'kg' }),
};
export const NOMS_GROUPES = { panneaux: 'Panneaux', supports: 'Supports et lests', balisage: 'Balisage', feux: 'Feux, véhicules et agents' };
export const ORDRE_GROUPES = Object.keys(NOMS_GROUPES);
const majuscule = x => x[0].toUpperCase() + x.slice(1);
export const nomSeul = (code, valeur = '') => { const c = CODES[code]; return typeof c.nom === 'function' ? c.nom(valeur) : c.nom; };
// « AK5 : travaux » ; « Rampes entre trottoir et chaussée » quand il n'y a pas de code
export const libelle = (code, valeur) => (CODES[code].sansCode ? majuscule(nomSeul(code, valeur)) : `${code === 'K8c' ? 'K8' : code} : ${nomSeul(code, valeur)}`);
