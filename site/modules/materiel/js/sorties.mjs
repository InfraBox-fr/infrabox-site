// Sorties de la liste : tableau pour Excel, texte à copier (24/12/2026). Pur : ni page, ni réseau.
import { NOMS_GROUPES, ORDRE_GROUPES } from './libelles.mjs';
import { STATUTS } from './valeurs.mjs';
import { fr } from './calcul.mjs';

export const quantiteDite = l => (l.code === 'lestInconnu' ? 'à demander' : `${l.quantite ? fr(l.quantite) : ''}${l.quantite && l.plus ? ' ' : ''}${l.plus ? `+ ${fr(l.plus)}` : ''}${l.unite ? ` ${l.unite}` : ''}`);
export const explication = l => [l.detail, l.detailPlus && `selon le besoin : ${l.detailPlus}`].filter(Boolean).join(' ; ');
export const parGroupe = lignes => ORDRE_GROUPES.map(g => [g, NOMS_GROUPES[g], lignes.filter(l => l.groupe === g)]).filter(([, , l]) => l.length);
const reglagesDits = c => [c.reglages.longueur ? `${fr(c.reglages.longueur)} m` : '', c.reglages.vitesses ? `${c.reglages.vitesses.split(',').join(' puis ')} km/h` : '', c.reglages.nuit ? 'nuit' : ''].filter(Boolean).join(', ');
export const titreDit = (c, i, n) => `${n > 1 ? `${String.fromCharCode(65 + i)} : ` : ''}${c.titre}${reglagesDits(c) ? ` (${reglagesDits(c)})` : ''}`;

// Excel en français : points-virgules, virgule décimale, fins de ligne Windows, marque d'encodage en tête pour les accents.
// Une cellule qui commencerait par = + - @ serait prise pour une formule : elle reçoit une apostrophe.
const cellule = x => { let t = String(x ?? '').replace(/[\u00a0\u202f]/g, ' '); if (/^[=+\-@\t]/.test(t)) t = `'${t}`; return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const nombre = x => (x ? String(x).replace('.', ',') : '');
export function csv(calculs, lignes) {
  const rangs = [['Groupe', 'Matériel', 'Quantité', 'En plus, selon le besoin', 'Unité', 'Comment', 'Statut', 'Source']];
  for (const [, nom, l] of parGroupe(lignes)) for (const x of l) rangs.push([nom, x.libelle, x.code === 'lestInconnu' ? '' : nombre(x.quantite), nombre(x.plus), x.unite, explication(x), STATUTS[x.statut], x.source]);
  rangs.push([], ['Schémas'], ...calculs.map((c, i) => ['', titreDit(c, i, calculs.length)]), ['', AIDE]);
  return `\ufeff${rangs.map(r => r.map(cellule).join(';')).join('\r\n')}\r\n`;
}
// À l'écran et sur l'imprimé, une seule étiquette : ce que l'équipe doit régler. Les autres statuts vont dans le tableau et
// dans « D'où viennent ces chiffres ? » (ici : une ligne par source, avec ce qu'elle fonde).
export const aRegler = l => l.statut === 'equipe';
export function sourcesDites(calculs, lignes) {
  const t = new Map(), mettre = (nom, { statut, source }) => { if (!source) return; const k = `${STATUTS[statut]}, ${source}`; t.has(k) || t.set(k, new Set()); t.get(k).add(nom); };
  for (const l of lignes) mettre(l.libelle.replace(/, \d.*$/, '').replace(/^[A-Z](?=[a-zà-ÿ])/, x => x.toLowerCase()), l);
  for (const b of calculs.flatMap(c => c.bases)) mettre(b.nom, b);
  return [...t].map(([k, noms]) => { const n = [...noms].join(', '); return [n[0].toUpperCase() + n.slice(1), k]; });
}
export const AIDE = 'Aide au chargement, à ajuster par le responsable du chantier.';
export function texte(calculs, lignes) {
  const u = l => (l.unite ? ` ${l.unite}` : ''), une = l => (l.code === 'lestInconnu' ? `- ${l.libelle} : à demander au fournisseur` : l.quantite ? `- ${fr(l.quantite)}${u(l)}  ${l.libelle}${l.plus ? ` (+ ${fr(l.plus)}${u(l)} selon le besoin)` : ''}` : `- selon le besoin : ${fr(l.plus)}${u(l)}  ${l.libelle}`);
  const aussi = [...new Set(calculs.flatMap(c => [...c.alertes, ...c.aussi]))];
  return ['MATÉRIEL DE BALISAGE', ...calculs.map((c, i) => titreDit(c, i, calculs.length)), ...parGroupe(lignes).flatMap(([, nom, l]) => ['', nom.toUpperCase(), ...l.map(une)]),
    ...(aussi.length ? ['', 'À PRÉVOIR AUSSI', ...aussi.map(x => `- ${x}`)] : []), '', AIDE].join('\n');
}
// Nom de fichier simple, sans rien du chantier que le schéma
export const nomDeFichier = calculs => `materiel-${calculs.map(c => c.id).join('+')}.csv`;
