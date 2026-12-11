// Client du Worker de calcul : une promesse par message. Le Worker part dès l'ouverture de la page, pendant que
// l'usager remplit l'étape 1 (EPREUVE.md, § 1). Tout échec de démarrage porte un code court (voir calcul-worker.mjs) :
//   IT-WORKER  le navigateur refuse les Workers de type module (navigateur trop ancien ou bridé)
//   IT-DELAI   le moteur n'a pas fini de se télécharger en 3 minutes (réseau lent ou filtré)
const DELAI_PREPARATION_MS = 180000;
let worker = null;
let suivant = 1;
let preparation = null;
const attentes = new Map();
const ecouteurs = new Set();

function erreur(code, message) { const e = new Error(message); e.code = code; return e; }

function toutRejeter(e) {
  attentes.forEach((a) => a.rejeter(e));
  attentes.clear();
}

export function demarrer() {
  if (worker) return;
  if (typeof WebAssembly !== "object") throw erreur("IT-WASM", "WebAssembly absent de ce navigateur");
  try {
    worker = new Worker(new URL("./calcul-worker.mjs", import.meta.url), { type: "module" });
  } catch (e) {
    throw erreur("IT-WORKER", e.message);
  }
  worker.onmessage = (ev) => {
    const m = ev.data || {};
    if (m.etape) { ecouteurs.forEach((f) => f(m)); return; }
    const a = attentes.get(m.id);
    if (!a) return;
    attentes.delete(m.id);
    m.ok ? a.resoudre(m.valeur) : a.rejeter(erreur(m.code || "", m.erreur));
  };
  // Un Worker module refusé (ou son script introuvable) ne parle jamais : seule cette erreur arrive.
  worker.onerror = (e) => {
    e.preventDefault?.();
    const err = erreur("IT-WORKER", e.message || "le Worker de calcul n'a pas pu démarrer");
    toutRejeter(err);
    arreter();
  };
}

/** Arrête le Worker (avant un nouvel essai). */
export function arreter() {
  if (worker) worker.terminate();
  worker = null;
  preparation = null;
  toutRejeter(erreur("IT-MOTEUR", "moteur arrêté"));
}

export function appeler(action, args) {
  try { demarrer(); } catch (e) { return Promise.reject(e); }
  return new Promise((resoudre, rejeter) => {
    const id = suivant++;
    attentes.set(id, { resoudre, rejeter });
    worker.postMessage({ id, action, args });
  });
}

/** Démarre le moteur une fois ; rejette avec un code si le téléchargement échoue ou dépasse le délai. */
export function preparer() {
  preparation ||= Promise.race([
    appeler("preparer"),
    new Promise((_, rejeter) => setTimeout(() => rejeter(erreur("IT-DELAI", "délai de préparation dépassé")), DELAI_PREPARATION_MS)),
  ]).catch((e) => { arreter(); throw e; });
  return preparation;
}

export const surEtape = (f) => ecouteurs.add(f);
