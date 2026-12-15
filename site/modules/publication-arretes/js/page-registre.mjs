// Page du registre public SIMULÉ : liste des actes « publiés » depuis la maquette, gardés dans ce navigateur.
// Aucun appel réseau sortant : seul le fichier des voies (même origine) est lu, pour redessiner le plan annexé.
import * as R from './registre.mjs';
import * as G from './geo.mjs';
import { rendreActe, esc } from './acte.mjs';
import { dateCourte } from './modeles.mjs';
import { nomFichier } from './exports.mjs';

const $ = s => document.querySelector(s);
const STOCK = R.stockageNavigateur();
const COMMUNE = { insee: '84089', nom: 'Pertuis', departement: 'Vaucluse' };
const aujourdhui = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
let IDX = null;
const heure = iso => String(iso || '').slice(11, 16).replace(':', ' h ');

function rendre() {
  const l = R.lire(STOCK).sort((a, b) => String(b.mis_en_ligne_le).localeCompare(String(a.mis_en_ligne_le)));
  $('#resume').textContent = l.length
    ? `${l.length} acte(s) dans le registre simulé de ce navigateur${STOCK.memoire ? ' (stockage local indisponible : registre en mémoire, perdu au rechargement)' : ''}.`
    : 'Aucun acte pour l’instant : rédigez un arrêté et publiez-le dans le registre simulé (dernière étape).';
  $('#table-registre tbody').innerHTML = l.map((e, i) => {
    const et = R.etatEntree(e, aujourdhui());
    return `<tr>
      <td>${esc(dateCourte(String(e.mis_en_ligne_le).slice(0, 10)))}<br><span class="petit">${esc(heure(e.mis_en_ligne_le))}</span></td>
      <td><strong>${esc(e.numero)}</strong></td><td>${esc(e.intitule)}</td><td>${esc((e.voies || []).join(', '))}</td>
      <td class="petit">${esc(e.periode_texte || '')}</td><td class="petit">${esc(e.signataire || '')}</td>
      <td>${esc(dateCourte(e.en_ligne_au_moins_jusqu_au))}</td>
      <td><span class="etat ${et.etat === 'en vigueur' ? 'vivant' : et.etat === 'à venir' ? 'inconnu' : 'echu'}">${esc(et.etat)}</span><br><span class="petit">${esc(et.detail)}</span></td>
      <td><button type="button" class="bouton secondaire" data-voir="${i}">Voir l’acte</button>
        <button type="button" class="bouton secondaire" data-json="${i}">Données (JSON)</button>
        <button type="button" class="bouton secondaire" data-retirer="${i}">Retirer de la maquette</button></td></tr>`;
  }).join('');
  return l;
}

function acteHTML(e) {
  const a = e.export?.arrete;
  if (!a) return '<p class="alerte rouge">Acte illisible dans le stockage local.</p>';
  let plan = '';
  try {
    const p = e.plan || {};
    const nombres = l => Array.isArray(l) && l.every(x => Array.isArray(x) && x.every(q => Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite)));
    const point = q => (Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite) ? q : null);
    if (nombres(p.selection || []) && nombres(p.deviation || []))
      plan = G.planSVG({ selection: p.selection || [], deviation: p.deviation || [], point: point(p.point), A: point(p.A), B: point(p.B), contexte: IDX, legende: '© IGN — BD TOPO' });
  } catch { plan = ''; }
  return rendreActe(a, { plan, misEnLigne: e.mis_en_ligne_le, commune: COMMUNE });
}

let LISTE = [], COURANT = null;
document.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.voir !== undefined) {
    COURANT = LISTE[Number(b.dataset.voir)];
    $('#acte').innerHTML = acteHTML(COURANT);
    $('#s-acte').classList.remove('cache');
    $('#s-acte').scrollIntoView({ behavior: 'smooth' });
  } else if (b.dataset.json !== undefined) {
    const e = LISTE[Number(b.dataset.json)];
    const url = URL.createObjectURL(new Blob([JSON.stringify(e.export, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nomFichier(e.numero, 'infrabox') });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (b.dataset.retirer !== undefined) {
    R.retirer(STOCK, LISTE[Number(b.dataset.retirer)].numero);
    $('#s-acte').classList.add('cache');
    LISTE = rendre();
  } else if (b.id === 'vider') $('#vider-confirmer').classList.remove('cache');
  else if (b.id === 'vider-confirmer') { R.vider(STOCK); $('#vider-confirmer').classList.add('cache'); $('#s-acte').classList.add('cache'); LISTE = rendre(); }
  else if (b.id === 'fermer') $('#s-acte').classList.add('cache');
  else if (b.id === 'imprimer' && COURANT) {
    $('#zone-impression').innerHTML = acteHTML(COURANT);
    document.body.classList.add('impression-acte');
    window.print();
  }
});
window.addEventListener('afterprint', () => { document.body.classList.remove('impression-acte'); $('#zone-impression').innerHTML = ''; });

(async () => {
  try { const r = await fetch('donnees/voies-84089.json'); IDX = r.ok ? await r.json() : null; } catch { IDX = null; }
  LISTE = rendre();
  if (!LISTE.length) return;
  // Lien direct vers un acte : registre.html#n=<numéro>
  const n = decodeURIComponent((location.hash.match(/n=([^&]+)/) || [])[1] || '');
  const e = n && LISTE.find(x => x.numero === n);
  if (e) { COURANT = e; $('#acte').innerHTML = acteHTML(e); $('#s-acte').classList.remove('cache'); }
})();
