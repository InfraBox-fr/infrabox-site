// Web Worker : lecture du fichier des propriétaires de la commune, dans le navigateur, sans figer la page.
// Aucun accès réseau ici : le fichier n'est lu que localement (File → flux → lignes), rien n'est envoyé ni gardé.

import { lireFichiers } from './proprietaires.js';

self.onmessage = async ev => {
  const { fichiers, parcelles } = ev.data;
  try {
    const { noms, stats } = await lireFichiers(fichiers, parcelles);
    postMessage({ type: 'resultat', noms: [...noms], stats });
  } catch (e) {
    postMessage({ type: 'erreur', message: e && e.message ? e.message : String(e) });
  }
};
