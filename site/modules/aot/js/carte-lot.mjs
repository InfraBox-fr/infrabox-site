// Carte « Je valorise mon domaine public » : enchaînement du chargement et du calcul d'une commune (page et mesures).
import * as D from './carte-donnees.mjs';
import * as C from './carte-calcul.mjs';

/**
 * → { modele (sortie de calculer), donnees, temps: { etape: ms } }.
 * etape(texte, part) : avancement (part entre 0 et 1).
 */
export async function chargerEtCalculer(insee, { etape = () => {}, maintenant = () => Date.now(), ...options } = {}) {
  const temps = {};
  let t = maintenant();
  const top = nom => { const m = maintenant(); temps[nom] = m - t; t = m; };

  etape('Contour de la commune (BD TOPO de l’IGN)…', 0.05);
  const commune = await D.lireCommune(insee, options);
  const cadre = C.preparer(commune);
  const cql = D.cqlEmprise(cadre.emprise);
  top('commune');

  etape('Propriétaires publics (fichier des personnes morales de la DGFiP, précalcul du site)…', 0.1);
  const pm = await D.lirePersonnesMorales(insee, options).catch(() => null);
  top('personnesMorales');

  etape('Cadastre de la commune (Parcellaire Express) et objets de la BD TOPO…', 0.15);
  const [parcelles, troncons, eau, zones, equipements, terrains, cimetieres] = await Promise.all([
    D.lireCadastre(insee, options),
    D.lireCouche('troncons', cql, options),
    D.lireCouche('eau', cql, options),
    D.lireCouche('zones', cql, options),
    D.lireCouche('equipements', cql, options),
    D.lireCouche('terrains', cql, options),
    D.lireCouche('cimetieres', cql, options),
  ]);
  top('reseau');

  etape('Calcul des surfaces et de l’exception routière…', 0.9);
  const modele = C.calculer({ commune, cadre, pm, parcelles, troncons, eau, zones, equipements, terrains, cimetieres });
  top('calcul');
  return { modele, temps, volumes: { troncons: troncons.features.length, parcelles: parcelles.features.length, eau: eau.features.length,
    zones: zones.features.length, parkings: equipements.features.length } };
}
