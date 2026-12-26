// InfraCarto — mouvements de terrain : la photo aérienne d'avant et celle d'après, dans les couches datées de l'IGN.
import { WFS, lireJson } from './lecture.mjs';

export const EPOQUES = ['2011-2015', '2016-2020', '2021-2023'];
const champ = (e) => (e === '2021-2023' ? 'st_snaptogrid' : 'geom');           // le nom du champ change d'une époque à l'autre
export const adresseDate = (e, x, y) => `${WFS}?${new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: `ORTHOIMAGERY.ORTHOPHOTOS.GRAPHE.${e}:graphe_bdortho`, COUNT: '3', OUTPUTFORMAT: 'application/json', PROPERTYNAME: 'date_vol', CQL_FILTER: `INTERSECTS(${champ(e)},SRID=2154;POINT(${Math.round(x)} ${Math.round(y)}))` })}`;
export const couche = (e) => `ORTHOIMAGERY.ORTHOPHOTOS${e}`;
export const adressePhoto = (nom, [x0, y0, x1, y1], px) => `https://data.geopf.fr/wms-r?${new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: nom, STYLES: '', FORMAT: 'image/jpeg', CRS: 'EPSG:2154', BBOX: [x0, y0, x1, y1].join(), WIDTH: String(px), HEIGHT: String(Math.round(px * (y1 - y0) / (x1 - x0))) })}`;

/** Les dates des trois époques en un point ; null pour celle qui manque ou ne répond pas. */
export async function datesPhotos(x, y, o = {}) {
  const l = []; for (const e of EPOQUES) { let date = null; try { date = (await lireJson(adresseDate(e, x, y), o)).features.map((f) => String(f.properties.date_vol).slice(0, 10)).filter((d) => /^\d{4}-/.test(d)).sort().at(-1) || null; } catch (err) { if (o.signal?.aborted) throw err; } l.push({ epoque: e, date }); } return l;
}
/** Avant : la dernière photo prise avant la fin de l'ancien relevé, à défaut la première. Après : la première prise depuis le début du nouveau, à défaut la dernière. */
export function choisirPhotos(liste, dates) {
  const l = liste.filter((p) => p.date).sort((a, b) => (a.date < b.date ? -1 : 1)); if (l.length < 2) return null;
  const avant = l.filter((p) => p.date <= dates.avant[1]).at(-1) || l[0], apres = l.find((p) => p.date >= dates.apres[0]) || l.at(-1); if (avant === apres) return null;
  return { avant: { ...avant, tard: avant.date > dates.avant[1] }, apres: { ...apres, tot: apres.date < dates.apres[0] } };
}
/** Un cadre carré autour de points (Lambert 93) : 60 m au moins, la zone au milieu. */
export function cadre(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), d = Math.max(60, Math.max(x1 - x0, y1 - y0) * 1.35) / 2, x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  return [x - d, y - d, x + d, y + d].map(Math.round);
}
