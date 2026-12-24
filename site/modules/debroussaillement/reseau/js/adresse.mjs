// InfraCarto — débroussaillement d'un réseau : la sélection dans l'adresse de la page (et dans le navigateur).
//   #reseau=dir-mediterranee&routes=A51,A55~5.300~12~sb,N85~35-05~20-04&nom=Secteur%20nord
// Une ligne : route, PR de début, PR de fin, « sb » sans les bretelles. « 5.300 » vaut 5+300, « 35-05 » le PR 35 des Hautes-Alpes.
// Un PR mal écrit y reste tel quel : la ligne garde son erreur, elle ne devient pas « depuis le début de la route ».
// Que des caractères qu'une messagerie laisse intacts. Fonctions pures.
import { lirePR, nouvelleLigne } from './calcul.mjs';

/** Les réseaux déjà calculés : un fichier donnees/<id>.json pour chacun (comparé par les essais). */
export const RESEAUX = ['dir-mediterranee'];

const versPR = (texte, dep) => { const p = lirePR(texte); return !p ? String(texte ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12).replace(/^\d+$/, 'x$&') || (String(texte ?? '').trim() ? 'x' : '') : `${p.n}${p.d ? `.${String(p.d).padStart(3, '0')}` : ''}${dep ? `-${dep}` : ''}`; };
const dePR = (t = '') => { const m = /^(\d{1,3})(?:\.(\d{1,4}))?(?:-(\d[\dAB]))?$/.exec(t); return m ? [m[1] + (m[2] ? `+${m[2]}` : ''), m[3] || ''] : [t.slice(0, 13), '']; };

export const ecrireLignes = (lignes) => lignes.map((l) => { const a = versPR(l.debut, l.depDebut), b = versPR(l.fin, l.depFin); return [l.route, ...(a || b ? [a, b] : []), ...(l.bretelles ? [] : ['sb'])].join('~'); }).join(',');
export function lireLignes(texte) {
  return String(texte || '').split(',').slice(0, 60).map((x) => {
    const [route, ...reste] = x.split('~'), sb = reste.at(-1) === 'sb', [a, b] = sb ? reste.slice(0, -1) : reste;
    if (!/^[A-Z]{1,2}\d{1,4}[A-Z]{0,2}$/.test(route)) return null;
    const [debut, depDebut] = dePR(a), [fin, depFin] = dePR(b); return nouvelleLigne(route, { debut, fin, depDebut, depFin, bretelles: !sb });
  }).filter(Boolean);
}
/** { reseau, lignes, nom } → « #reseau=… » */
export const ecrireAdresse = ({ reseau, lignes = [], nom = '' }) => `#reseau=${reseau}${lignes.length ? `&routes=${ecrireLignes(lignes)}` : ''}${nom.trim() && lignes.length ? `&nom=${encodeURIComponent(nom.trim())}` : ''}`;
export function lireAdresse(hash) {
  const q = {}; for (const x of String(hash || '').replace(/^#/, '').split('&')) { const i = x.indexOf('='); if (i > 0) { try { q[x.slice(0, i)] = decodeURIComponent(x.slice(i + 1)); } catch { /* adresse abîmée : ce champ est ignoré */ } } }
  return { reseau: /^[a-z0-9-]{1,40}$/.test(q.reseau || '') ? q.reseau : null, lignes: lireLignes(q.routes), nom: (q.nom || '').slice(0, 60) };
}
