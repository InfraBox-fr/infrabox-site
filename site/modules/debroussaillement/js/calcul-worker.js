// Web Worker du calcul : téléchargement des données publiques puis calcul GEOS, sans figer la page.
// Un Worker neuf par calcul : la mémoire de GEOS est rendue en entier à la fin.

import initGeosJs from '../lib/geos-wasm-3.1.1/geos.esm.js';
import proj4 from '../lib/proj4-2.23.0/proj4.esm.js';
import { telecharger } from './sources.js';
import { calculer } from './moteur.js';

const progres = e => postMessage({ type: 'progres', ...e });

self.onmessage = async ev => {
  const { commune, params } = ev.data;
  try {
    progres({ etape: 'moteur', pct: 0, message: 'Chargement du moteur géométrique (GEOS)' });
    const geosPromesse = initGeosJs();
    const donnees = await telecharger(commune, params, progres);
    const geos = await geosPromesse;
    progres({ etape: 'moteur', pct: 100, message: 'Moteur prêt' });
    const res = await calculer({ geos, proj4, donnees, params, commune, progres });
    res.temps.telechargement = donnees.temps;
    res.compteurs = donnees.compteurs;
    postMessage({ type: 'resultat', res });
  } catch (e) {
    postMessage({ type: 'erreur', message: e && e.message ? e.message : String(e) });
  }
};
