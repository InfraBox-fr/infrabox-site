// Carte « Je valorise mon domaine public » : chargement et calcul d'une commune dans un fil de travail (module), pour que
// la page reste fluide (Pertuis : 2 à 3 s de calcul au bureau). Même code que dans la page (carte-lot.mjs).
import { chargerEtCalculer } from './carte-lot.mjs';
import { compteur } from './carte-donnees.mjs';

self.onmessage = async (e) => {
  const insee = String(e.data?.insee || '');
  try {
    compteur.raz();
    const r = await chargerEtCalculer(insee, { etape: (texte, part) => self.postMessage({ type: 'etape', texte, part }) });
    self.postMessage({ type: 'fini', ...r, octets: compteur.octets, requetes: compteur.requetes, fil: 'fil de travail' });
  } catch (err) {
    self.postMessage({ type: 'erreur', message: err?.message || String(err) });
  }
};
