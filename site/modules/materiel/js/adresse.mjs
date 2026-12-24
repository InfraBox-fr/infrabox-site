// L'adresse de la page garde la liste : schémas et réglages, rien d'autre (24/12/2026). Pur : ni page, ni réseau.
// Forme : voir publication-arretes/js/lien-materiel.mjs, écrite une seule fois pour l'outil et pour la rédaction des arrêtés.
import { adresseMateriel } from '../../publication-arretes/js/lien-materiel.mjs';
import { SCHEMAS } from './plans.mjs';
import { reglagesDe } from './calcul.mjs';

export const SCHEMAS_MAX = 3;
export const REGLAGES = ['longueur', 'vitesses', 'depassement', 'nuit', 'largeur', 'sens', 'tournants', 'rues', 'long', 'gamme', 'espacement', 'espacementBiseau', 'biseau', 'reserve', 'blocs', 'blocsPied', 'poidsBloc'];

// « #schema=…&longueur=…&vitesses=… » → [{ schema, longueur, … }] : chaque « schema » ouvre un bloc ; ce qui n'est pas connu est laissé
export function lireAdresse(hash) {
  const blocs = [];
  for (const [k, v] of new URLSearchParams(String(hash || '').replace(/^#/, ''))) {
    if (k === 'schema') blocs.push({ schema: v });
    else if (blocs.length && REGLAGES.includes(k)) blocs.at(-1)[k] = v === 'aucune' && k === 'vitesses' ? '' : v;
  }
  return blocs.filter((b, i) => SCHEMAS.has(b.schema) && blocs.findIndex(x => x.schema === b.schema) === i).slice(0, SCHEMAS_MAX);
}
// La longueur et la vitesse toujours, quand elles comptent ; le reste seulement s'il diffère de ce que l'outil propose
export function ecrireAdresse(blocs, base = '') {
  if (!blocs.length) return base;
  return adresseMateriel(blocs.map(({ schema, ...b }) => {
    const r = reglagesDe(schema, b), o = { schema };
    for (const k of REGLAGES) {
      const propose = reglagesDe(schema, { ...b, [k]: undefined })[k];
      if (k === 'longueur' ? r.longueur !== propose || r.longueur > 0 : k === 'vitesses' ? true : r[k] !== propose) o[k] = k === 'nuit' ? '1' : k === 'vitesses' ? r.vitesses || 'aucune' : r[k];
    }
    return o;
  }), base);
}
