// Maquette « Rédiger et publier un arrêté de voirie » : champs de date et d'heure (23/12/2026, lot « communes »).
//
// Pourquoi ce module : dans Chrome, écrire l'attribut `min` (même inchangé) ou la valeur d'un champ de date pendant que
// l'on y tape remet sa saisie à zéro. Le « 1 » de décembre se complétait en janvier, ou le champ se vidait, sans message.
// Toute écriture par la page dans un champ de date ou d'heure passe donc par ici :
//  - rien n'est écrit si rien ne change ;
//  - rien n'est écrit dans le champ où se trouve le curseur ; sa borne est posée quand on en sort, et sa valeur est
//    laissée à l'utilisateur (elle entre dans la saisie par l'événement « input »).
const bornesEnAttente = new WeakMap();  // champ → borne à poser à la sortie
const occupe = e => !!e && e.ownerDocument?.activeElement === e;

export function poserMin(e, min) {
  if (!e) return;
  const v = min || '';
  if (!occupe(e)) { bornesEnAttente.delete(e); if (e.min !== v) e.min = v; return; }
  if (e.min === v) { if (bornesEnAttente.has(e)) bornesEnAttente.set(e, v); return; }
  const deja = bornesEnAttente.has(e);
  bornesEnAttente.set(e, v);
  if (!deja) e.addEventListener('blur', () => {
    const b = bornesEnAttente.get(e);
    bornesEnAttente.delete(e);
    if (b !== undefined && e.min !== b) e.min = b;
  }, { once: true });
}
export function poserValeur(e, valeur) {
  if (!e || occupe(e)) return;
  const v = valeur || '';
  if (e.value !== v) e.value = v;
}
