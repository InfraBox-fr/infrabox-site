// InfraCarto — mouvements de terrain : le fil à part. On l'arrête en le fermant : les lectures en cours s'arrêtent avec lui.
import { executer } from './taches.mjs';

self.onmessage = async ({ data }) => {
  try { self.postMessage({ type: 'fini', resultat: await executer(data, (m) => self.postMessage(m)) }); } catch (e) { self.postMessage({ type: 'panne', code: ['reseau', 'service'].includes(e?.code) ? e.code : 'calcul' }); }
};
