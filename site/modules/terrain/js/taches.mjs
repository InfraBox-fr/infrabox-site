// InfraCarto — mouvements de terrain : les deux travaux longs, faits dans un fil à part (travailleur.mjs) pour que la page reste vive ;
// la page peut aussi les appeler elle-même si le navigateur refuse ce fil.
import { lireCarre, lireHauteurs } from './lecture.mjs';
import { mesurer, profil } from './mesure.mjs';
import { alentoursDe } from './public.mjs';

export async function executer(d, dire = () => {}, o = {}) {
  if (d.type === 'carre') {
    const e = await lireCarre(d.carre, { ...o, etape: (cle, part) => dire({ type: 'etape', cle, part }) });
    if (e.arret) return { x0: d.carre.x0, y0: d.carre.y0, n: d.carre.n, m: d.carre.m, dates: d.dates, etat: 'refus', raisons: [e.arret], avertissements: [], zones: [] };
    dire({ type: 'etape', cle: 'calcul', part: 0 }); return { ...mesurer({ ...e, dates: d.dates, departement: d.departement, alentours: alentoursDe(e, d.departement, d.publiques) }), sansCadastre: !e.cadastre };
  }
  if (d.type === 'profil') { const e = await lireHauteurs(d.fenetre, o); return profil(e, d.zone, d.decalage, d.groupe); }
  throw new Error('travail inconnu');
}
