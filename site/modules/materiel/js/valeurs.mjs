// Valeurs employées par le calcul (24/12/2026), chacune avec son statut et sa source. SEUL fichier à changer quand une valeur change.
//
// statut : 'regle'    écrit dans l'instruction interministérielle sur la signalisation routière (IISR), article cité ;
//          'usage'    pratique attestée par au moins un document public, cité ;
//          'fabricant' valeur haute d'un catalogue public : un maximum prudent, pas ce que les équipes chargent d'habitude ;
//          'terrain'  usage de terrain : ce que font des équipes, sans texte officiel ;
//          'equipe'   valeur de départ, sans source suffisante : à régler par l'équipe.
// L'instruction ne chiffre AUCUN espacement de cônes : « suffisamment rapprochés pour former écran » (art. 133 D). Aucun
// espacement n'est donc présenté comme une règle, et tous se changent en un geste dans la page.
const v = (valeur, statut, source = '') => ({ valeur, statut, source });
const IISR = a => `instruction officielle (IISR), ${a}`, OPPBTP = 'OPPBTP, ouvrage « Signalisation temporaire », 2022', FABRICANT = 'catalogue public d’un fabricant, 2019', GESTIONNAIRES = 'documents publics de gestionnaires de voies rapides';

export const STATUTS = {
  schema: 'compté sur le schéma', regle: 'règle officielle', usage: 'usage courant', fabricant: 'valeur haute d’un fabricant', terrain: 'usage de terrain', equipe: 'à régler par l’équipe', reglage: 'votre réglage',
};

// Espacement des cônes et des balises, selon la limite de vitesse de la route AVANT les travaux. Le même dans le biseau et le
// long du chantier : resserrer dans le biseau est attesté comme principe, sans valeur ; la page permet de le régler à part.
export const PALIERS = [
  { id: 'autoroute', min: 110, route: 'voie rapide à 110 ou 130 km/h', ...v(20, 'terrain') },
  { id: 'route', min: 80, route: 'route à 80 ou 90 km/h', ...v(15, 'terrain') },
  { id: 'ville', min: 50, route: 'rue ou route à 50 ou 70 km/h', ...v(10, 'terrain') },
  { id: 'zone30', min: 0, route: 'rue à 30 km/h', ...v(5, 'terrain') },
];

export const VALEURS = {
  // longueurs, en mètres
  biseauSeparees: v(150, 'regle', IISR('art. 133 D')),
  biseauBande: v(50, 'regle', IISR('art. 133 D : 150 m, réductible à 50 m')),
  penteBiseau: v(30, 'regle', IISR('art. 124 B : de 30 à 40 fois la largeur fermée')),
  biseauVille: v(30, 'usage', `${OPPBTP} : 30 m conseillés, 15 m au moins`),
  entreBiseaux: v(400, 'regle', IISR('art. 133 D : au moins')),
  zoneLibre: v(50, 'usage', `${GESTIONNAIRES} : 50 m au moins entre le biseau et le chantier`),
  flecheAuChantier: v(150, 'regle', IISR('art. 133 F : au plus')),
  rappel: v(2000, 'regle', IISR('art. 125 C : tous les 2 km environ')),
  ouverture: v(150, 'equipe'),                                     // ligne de cônes d'un côté d'une entrée ou d'une sortie laissée ouverte : 150 m sur le schéma, à adapter
  passage: v(50, 'equipe'),                                        // bord d'un passage d'une chaussée à l'autre, dans un basculement
  place: v(5, 'equipe'),                                           // un cône par place de stationnement en long
  alternatPanneaux: v(50, 'regle', IISR('4e partie, art. 64')), alternatFeux: v(500, 'usage', OPPBTP), alternatPiquets: v(1200, 'usage', OPPBTP),
  // matériel, en mètres
  barrierePietons: v(1.5, 'usage', FABRICANT), separateur: v(1.2, 'usage', FABRICANT),
  // nombres
  barrage: v(1, 'terrain'),                                        // une K2 et une K8 par barrage : elles signalent la fermeture
  fermeture: v(1, 'equipe'),                                       // fermer toute la largeur, K2 bout à bout : hypothèse
  parVoie: v(1, 'usage', `${OPPBTP} : une K8 par voie fermée`), finChantier: v(1, 'usage', OPPBTP),
  pieds: v(2, 'usage', FABRICANT), support: v(1, 'usage', `${FABRICANT} ; ${OPPBTP}`),
  agents: v(1, 'usage', `${OPPBTP} : 2 agents, 1 de plus par rue qui débouche`), radio: v(1, 'usage', `${OPPBTP} ; l’instruction exige une liaison si les agents ne se voient pas (art. 127 B)`), telecommande: v(1, 'usage', FABRICANT),
  feuxMobile: v(3, 'regle', IISR('art. 131 C : trois feux sur l’AK5 porté, de jour aussi')), feuxPlats: v(2, 'regle', IISR('art. 122 A et 128 B : facultatifs, deux feux si on en met')),
  feuxNuit: v(3, 'regle', IISR('art. 129 A et 133 C : trois feux sur le premier panneau de danger')),
  feuxBiseau: v(10, 'usage', `${GESTIONNAIRES} : 10 feux ; l’instruction les exige sans dire combien (art. 129 A)`),
  feuxFront: v(4, 'usage', `${GESTIONNAIRES} : 4 au moins`),
  // lest : l'équipe compte des blocs. Deux par panneau, deux par pied de barrière : usage de terrain.
  // Le même bloc sert de socle aux balises K5c.
  blocs: v(2, 'terrain'), blocsPied: v(2, 'terrain'), poidsBloc: v(28, 'fabricant', `${FABRICANT} : 15 kg (petit modèle) à 28 kg (modèle courant)`),
};

// Gammes : dimensions officielles (IISR, annexes II et V), en mètres : longueur du K2, longueurs du K8.
export const GAMMES = {
  petite: { nom: 'petite', k2: 1.4, k8: [1, 1.5, 2, 2.5] },
  normale: { nom: 'normale', k2: 1.75, k8: [1, 1.5, 2, 2.5] },
  grande: { nom: 'grande', k2: 2.45, k8: [1.8, 2.7, 3.6, 4.5] },
};
// Jusqu'où aller, en kilos : les lests les plus lourds d'un catalogue public, en grande gamme. Ils ne font pas la liste.
export const LEST_HAUT = { panneau: 108, barriere: 144, ...v(null, 'fabricant', `${FABRICANT} : grande gamme`) };
export const POIDS_DES_BLOCS = [[15, 'petit modèle'], [28, 'modèle courant']];
export const GAMME_DU_MILIEU = { rue: 'normale', route: 'normale', separees: 'grande' };   // IISR, art. 122 A, 132 A et 133 C
export const HAUTEUR_CONE = '75 cm';                               // partout, sans réglage : par analogie avec les panneaux
