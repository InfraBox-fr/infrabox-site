// Adresse de l'outil « Matériel de balisage » (modules/materiel/) ouvert sur des schémas choisis (24/12/2026). Écrite ici une
// seule fois : la rédaction d'un arrêté y met les schémas joints et les vitesses de l'acte, l'outil y remet ses propres réglages.
// Rien de personnel ni rien de l'arrêté : des identifiants de schémas et des nombres, après le « # », donc jamais envoyés à un serveur.
//
// Un bloc par schéma, qui commence par « schema » :  #schema=alternat-feux&longueur=120&vitesses=50&schema=trottoir-protege&longueur=30
//   vitesses     « 110,90 », dans l'ordre rencontré ; « aucune » si l'arrêté ne limite pas la vitesse ; absent : celles du dessin ;
//   depassement  « tous », « pl » (poids lourds) ou « non » ; absent : « selon le besoin ».
export const adresseMateriel = (blocs, base = '') => `${base}#${blocs.map(b => Object.entries(b).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`).join('&')).join('&')}`;
const vitesses = l => (l.length ? l.join(',') : 'aucune');
// o : ce que le dessin prend à l'acte (optionsSchemas d'une commune, optionsSchemaRoute d'un service routier)
export function blocMateriel(schema, o = {}) {
  const dep = o.depassement === true ? 'tous' : o.depassement === false || o.depassement === '' ? 'non' : o.depassement;
  return { schema, vitesses: vitesses(Array.isArray(o.vitesses) ? o.vitesses : [o.vitesse].filter(Boolean)), depassement: dep };
}
