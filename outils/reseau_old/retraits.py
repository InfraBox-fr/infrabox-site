"""Étape facultative : ce qui n'est pas compté, en pixels → des surfaces, ôtées des contours dessinés sur la carte et dans Google Earth.

  python retraits.py <pixels.npz> <sortie.geojson.gz>
    pixels.npz    « lig » et « col » des pixels à ôter (bâtiments, chaussées, parkings, terre-plein central, terrain au-delà de la bande) :
                  grille de 0,5 m en Lambert-93, col = plancher(x / 0,5), lig = plancher(−y / 0,5).

Les traits d'un seul pixel et les taches de moins de 20 m² restent dessinés : la carte serait illisible. Les surfaces chiffrées, elles, viennent des tranches.
"""
import gzip
import json
import sys

import numpy as np
import shapely

from preparer import wgs84

MINI, PAS = 20, 0.5


def surfaces(lig, col):
    o = np.lexsort((col, lig)); l, c = lig[o].astype(np.int64), col[o].astype(np.int64)
    d = np.nonzero(np.r_[True, (l[1:] != l[:-1]) | (c[1:] != c[:-1] + 1)])[0]; f = np.r_[d[1:], len(l)] - 1      # suites de pixels d'une même ligne
    boites = shapely.box(c[d] * PAS, -(l[d] + 1) * PAS, (c[f] + 1) * PAS, -l[d] * PAS)
    ouvert = shapely.buffer(shapely.union_all(boites), -0.3, join_style='mitre').buffer(0.3, join_style='mitre')
    r = [g for g in shapely.get_parts(ouvert) if g.area >= MINI]
    r = shapely.simplify([shapely.Polygon(g.exterior, [t for t in g.interiors if shapely.Polygon(t).area >= MINI]) for g in r], 0.8)
    return [g for g in shapely.get_parts(shapely.make_valid(r)) if g.geom_type == 'Polygon']


if __name__ == '__main__':
    z = np.load(sys.argv[1]); s = surfaces(z['lig'], z['col'])
    traits = [{'type': 'Feature', 'properties': {}, 'geometry': {'type': 'Polygon', 'coordinates': [np.round(wgs84(np.array(a.coords)), 7).tolist() for a in [g.exterior, *g.interiors]]}} for g in s]
    with gzip.open(sys.argv[2], 'wt', encoding='utf-8') as fh: json.dump({'type': 'FeatureCollection', 'features': traits}, fh)
    print(len(z['lig']) / 4e4, 'ha de pixels ;', len(s), 'surfaces,', round(sum(g.area for g in s) / 1e4, 2), 'ha')
