// Carte « Je valorise mon domaine public » : du lot de données d'une commune aux objets de la carte et à la synthèse.
// Pur (ni réseau ni DOM) : la page (carte-app.mjs) et les mesures sous Node appellent le même code.
//
// Entrées (GeoJSON en WGS84, tels que servis par le WFS de la Géoplateforme) :
//   commune     : une Feature de BDTOPO_V3:commune ;
//   pm          : parcelles des personnes publiques de la commune (donnees/parcelles-publiques), ou null (fichier absent) ;
//   parcelles   : FeatureCollection du PCI, toutes les parcelles de la commune (idu, section, numero, contenance) : elles
//                 disent ce qui est cadastré ; seules les parcelles des personnes publiques deviennent des objets ;
//   troncons, eau, zones, equipements, terrains, cimetieres : FeatureCollections de la BD TOPO sur l'emprise.
//
// « Non cadastré » se lit point par point : un point de l'axe d'une route (tous les 4 m) ou de l'intérieur d'une surface
// est « dans le vide cadastral » s'il n'est dans aucune parcelle, ou s'il est à moins de TOLERANCE_BORD mètres du bord
// d'une parcelle non publique (décalage habituel de 1 à 2 m entre le plan cadastral et la BD TOPO).
import * as G from './carte-geometrie.mjs';
import * as RG from './carte-regles.mjs';

const PAS_AXE = 4;              // m : pas de lecture des axes de route (surface = longueur × largeur)
export const TOLERANCE_BORD = 2; // m
export const PART_VIDE_MIN = 0.5; // un tronçon ou une surface dont moins de la moitié est hors cadastre privé est écarté

export function preparer(commune) {
  const polysDeg = G.polygonesDe(commune?.geometry);
  if (!polysDeg.length) throw new Error('Contour de la commune introuvable.');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polysDeg) for (const [lon, lat] of p[0]) { x0 = Math.min(x0, lon); x1 = Math.max(x1, lon); y0 = Math.min(y0, lat); y1 = Math.max(y1, lat); }
  const proj = G.projectionLocale((x0 + x1) / 2, (y0 + y1) / 2);
  const polys = G.projeterAnneaux(polysDeg, proj);
  return { proj, polys, index: G.indexPolygone(polys), surface: G.aire(polys), emprise: [x0, y0, x1, y1] };
}

function placesEtParkings(zones, equipements) {
  return [
    ...(zones?.features || []).filter(f => f.properties?.nature === 'Espace public'),
    ...(equipements?.features || []).filter(f => f.properties?.nature === 'Parking'),
  ];
}

/** Distance au carré d'un point au bord le plus proche de polygones projetés. */
function distance2Bord(x, y, polys) {
  let d = Infinity;
  for (const p of polys) for (const a of p) for (let i = 1; i < a.length; i++) {
    const v = G.distance2Segment(x, y, a[i - 1][0], a[i - 1][1], a[i][0], a[i][1]);
    if (v < d) d = v;
  }
  return d;
}

export function calculer({ commune, cadre = preparer(commune), pm = null, parcelles = null, troncons = null, eau = null, zones = null,
  equipements = null, terrains = null, cimetieres = null }) {
  const { proj, index: dansCommune } = cadre;
  const insee = String(commune?.properties?.code_insee || '');
  const publiques = RG.parcellesPubliques(pm);

  // --- Cadastre de la commune : toutes les parcelles (index), dont les publiques (objets de la carte) ---
  const toutes = [];             // { polys, boite, pub: index dans parc ou -1 }
  const parc = [];
  const vues = new Set();
  for (const f of parcelles?.features || []) {
    const pr = f.properties || {};
    if (vues.has(pr.idu)) continue;
    vues.add(pr.idu);
    const polys = G.projeterAnneaux(G.polygonesDe(f.geometry), proj);
    if (!polys.length) continue;
    const boite = G.boite(polys);
    const pub = publiques.get(pr.idu);
    let k = -1;
    if (pub) k = parc.push({ idu: pr.idu, section: pr.section, numero: pr.numero, contenance: Number(pr.contenance) || null, pub, polys, boite, surface: G.aire(polys), geometry: f.geometry }) - 1;
    toutes.push({ polys, boite, pub: k });
  }
  const grilleToutes = G.grilleBoites(toutes.map(p => p.boite), 100);
  const grilleParc = G.grilleBoites(parc.map(p => p.boite), 100);
  const parcelleEn = (x, y) => {
    for (const i of grilleParc.candidats(x, y)) {
      const b = parc[i].boite;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && G.dansPolygones(x, y, parc[i].polys)) return i;
    }
    return -1;
  };
  const tol2 = TOLERANCE_BORD * TOLERANCE_BORD;
  /** 'hors' (hors commune), 'publique' (parcelle publique), 'privee' (parcelle non publique, loin du bord), 'vide'. */
  const lire = (x, y) => {
    if (!dansCommune.contient(x, y)) return 'hors';
    let privee = false;
    for (const i of grilleToutes.candidats(x, y)) {
      const t = toutes[i], b = t.boite;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3] || !G.dansPolygones(x, y, t.polys)) continue;
      if (t.pub >= 0) return 'publique';
      if (distance2Bord(x, y, t.polys) > tol2) privee = true;
    }
    return privee ? 'privee' : 'vide';
  };

  // --- Tronçons de route ---
  const tron = [], voisins = [];  // voisins : hors de la commune, jamais montrés, mais leur emprise déborde sur ses parcelles
  for (const f of troncons?.features || []) {
    const p = f.properties || {};
    const classe = RG.classeRoute(p);
    if (!classe) continue;
    const lignes = G.lignesDe(f.geometry).map(l => l.map(c => proj.versMetres(c)));
    if (!lignes.length) continue;
    const l = RG.largeur(p);
    const L = { hors: 0, publique: 0, privee: 0, vide: 0 };
    G.parcourirLignes(lignes, PAS_AXE, (x, y, lp) => { L[lire(x, y)] += lp; });
    const dedans = L.publique + L.privee + L.vide;
    if (dedans <= 0) { voisins.push({ classe, props: p, largeur: l, lignes }); continue; }
    const nonCadastre = L.vide > 0 && L.vide >= PART_VIDE_MIN * (L.vide + L.privee);
    tron.push({ cleabs: p.cleabs, classe, props: p, largeur: l, lignes, longueur: dedans, longueurVide: L.vide, longueurPrivee: L.privee,
      nonCadastre, surface: nonCadastre ? L.vide * l : 0, geometry: f.geometry });
  }

  // --- Emprise des chaussées (exception routière) et indices des parcelles ---
  const chaussees = [...tron, ...voisins].filter(t => RG.NATURES_CHAUSSEE.includes(t.props.nature));
  const emprises = G.indexEmprises(chaussees.map((t, i) => ({ id: i, lignes: t.lignes, demiLargeur: t.largeur / 2 })));
  const sources = [
    ...(zones?.features || []).map(f => ({ type: 'zone', f })),
    ...(terrains?.features || []).map(f => ({ type: 'terrain', f })),
    ...(cimetieres?.features || []).map(f => ({ type: 'cimetiere', f })),
    ...(equipements?.features || []).filter(f => f.properties?.nature === 'Parking').map(f => ({ type: 'parking', f })),
  ].map(s => { const polys = G.projeterAnneaux(G.polygonesDe(s.f.geometry), proj); return { ...s, polys, boite: polys.length ? G.boite(polys) : null }; })
    .filter(s => s.polys.length);
  const grilleInd = G.grilleBoites(sources.map(s => s.boite), 100);
  // Couloirs (règle 2 de l'exception) : routes du gestionnaire qui possède la parcelle.
  const couloirs = {};
  for (const [groupe, c] of Object.entries(RG.SEUIL_EMPRISE.couloirs)) {
    const routes = chaussees.filter(t => t.classe.categorie === c.categorie);
    if (routes.length) couloirs[groupe] = { ...c, routes, index: G.indexEmprises(routes.map((t, i) => ({ id: i, lignes: t.lignes, demiLargeur: c.distance })), 60) };
  }

  const objetsParcelles = parc.map(pc => {
    const parTroncon = new Map(), parSource = new Map(), parCouloir = new Map();
    const cl = couloirs[pc.pub.groupe] || null;
    let couvert = 0, dansCouloir = 0;
    const { n, pas } = G.echantillonner(pc.polys, (x, y) => {
      if (cl) { const r = cl.index.couvre(x, y); if (r >= 0) { dansCouloir++; parCouloir.set(r, (parCouloir.get(r) || 0) + 1); } }
      const t = emprises.couvre(x, y);
      if (t >= 0) { couvert++; parTroncon.set(t, (parTroncon.get(t) || 0) + 1); }
      for (const i of grilleInd.candidats(x, y)) {
        const b = sources[i].boite;
        if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && G.dansPolygones(x, y, sources[i].polys)) parSource.set(i, (parSource.get(i) || 0) + 1);
      }
    }, { surface: pc.surface });
    const cellule = pas * pas, total = Math.max(n, 1);
    let couverture = null;
    if (couvert) {
      const [tid] = [...parTroncon.entries()].sort((a, b) => b[1] - a[1])[0];
      const t = chaussees[tid];
      couverture = { part: couvert / total, m2: couvert / total * pc.surface, gestionnaire: t.classe.gestionnaire, cle: t.classe.cle,
        detail: [t.classe.detail, nomVoie(t.props)].filter(Boolean).join(', '), categorieRoute: t.classe.categorie };
    }
    const indices = [];
    for (const [i, k] of parSource) {
      const m2 = k / total * pc.surface;
      if (m2 < 50 && k / total < 0.25) continue;
      const s = sources[i], pr = s.f.properties || {};
      indices.push({ type: s.type, categorie: pr.categorie || '', nature: pr.nature || '', m2 });
    }
    let couloir = null;
    if (dansCouloir) {
      const t = cl.routes[[...parCouloir.entries()].sort((a, b) => b[1] - a[1])[0][0]];
      const porte = [...parTroncon].reduce((s, [i, k]) => s + (chaussees[i].classe.categorie === cl.categorie ? k : 0), 0);
      couloir = { part: dansCouloir / total, m2Chaussee: porte / total * pc.surface, distance: cl.distance, gestionnaire: t.classe.gestionnaire, cle: t.classe.cle,
        detail: [t.classe.detail, nomVoie(t.props)].filter(Boolean).join(', ') };
    }
    const lecture = RG.lireParcelle(pc.pub, { indices, couverture, couloir });
    return {
      type: 'parcelle', idu: pc.idu, insee, section: pc.section, numero: pc.numero, contenance: pc.contenance, surface: pc.surface,
      groupe: pc.pub.groupe, proprietaire: pc.pub.proprietaire.denomination, droit: pc.pub.proprietaire.droitLibelle,
      autres: pc.pub.autres, couverture, couloir, indices: indices.map(texteIndice).filter(Boolean), lecture, geometry: pc.geometry,
      gestionnaireCle: lecture.regle === 'chaussee' ? couverture.cle : lecture.regle === 'couloir' ? couloir.cle : (RG.CLE_GROUPE[pc.pub.groupe] || null),
      gestionnaireRoute: lecture.regle === 'chaussee' ? couverture.gestionnaire : lecture.regle === 'couloir' ? couloir.gestionnaire : null,
    };
  });

  // --- Surfaces : cours d'eau, places et parkings non cadastrés ---
  const surfaces = [];
  const surfaceVide = (polys, cible = 3000) => {
    const k = { hors: 0, publique: 0, privee: 0, vide: 0 };
    const { n } = G.echantillonner(polys, (x, y) => { k[lire(x, y)]++; }, { cible, pasMin: 1, pasMax: 20 });
    const ok = n > 0 && k.vide > 0 && k.vide >= PART_VIDE_MIN * (k.vide + k.privee);
    return ok ? k.vide / n * G.aire(polys) : 0;                 // part des points × aire exacte (pas d'effet de grille)
  };
  for (const f of eau?.features || []) {
    const p = f.properties || {};
    if (!['Ecoulement naturel', 'Canal'].includes(p.nature)) continue;
    const s = surfaceVide(G.projeterAnneaux(G.polygonesDe(f.geometry), proj));
    if (s < 1) continue;
    surfaces.push({ type: 'eau', categorie: 'eau', cleabs: p.cleabs, nature: p.nature, nom: p.cpx_toponyme_de_cours_d_eau || null, surface: s, geometry: f.geometry,
      gestionnaire: 'État si cours d’eau domanial (domaine public fluvial), sinon riverains : à vérifier', cle: null, aVerifier: true });
  }
  for (const f of placesEtParkings(zones, equipements)) {
    const p = f.properties || {};
    const s = surfaceVide(G.projeterAnneaux(G.polygonesDe(f.geometry), proj), 1500);
    if (s < 1) continue;
    const parking = p.nature === 'Parking';
    surfaces.push({ type: parking ? 'parking' : 'place', categorie: 'place-parking', cleabs: p.cleabs, nature: parking ? 'Parking' : 'Place ou espace public',
      nom: null, surface: s, geometry: f.geometry, gestionnaire: parking ? 'Commune (parking public probable, à vérifier)' : 'Commune (place ou espace public)',
      cle: 'commune', aVerifier: parking });
  }

  const visibles = tron.filter(t => t.nonCadastre);
  return { insee, nom: commune?.properties?.nom_officiel || insee, surfaceCommune: cadre.surface, emprise: cadre.emprise, couverturePm: !!pm,
    parcellesCadastre: toutes.length, parcellesPubliquesListees: publiques.size, parcellesSansGeometrie: publiques.size - parc.length,
    tronconsCadastres: tron.length - visibles.length,
    parcelles: objetsParcelles, troncons: visibles.map(objetTroncon), surfaces, synthese: synthese(objetsParcelles, visibles, surfaces) };
}

const nomVoie = p => p.nom_collaboratif_gauche || p.nom_collaboratif_droite || p.cpx_toponyme_route_nommee || null;

function objetTroncon(t) {
  const p = t.props;
  return { type: 'troncon', cleabs: t.cleabs, categorie: t.classe.categorie, gestionnaire: t.classe.gestionnaire, cle: t.classe.cle, aVerifier: t.classe.aVerifier,
    nature: p.nature, detail: t.classe.detail, nom: nomVoie(p), numero: p.cpx_numero || null, largeur: t.largeur,
    largeurLue: Number(p.largeur_de_chaussee) > 0, longueur: t.longueur, longueurHorsCadastre: t.longueurVide, surface: t.surface, geometry: t.geometry };
}

function texteIndice(i) {
  const s = RG.formaterSurface(i.m2);
  if (i.type === 'zone') return `${i.nature || i.categorie} (zone d’activité ou d’intérêt de la BD TOPO, ${i.categorie || 'catégorie inconnue'}) sur ${s}`;
  if (i.type === 'terrain') return `Terrain de sport (BD TOPO) sur ${s}`;
  if (i.type === 'cimetiere') return `Cimetière (BD TOPO) sur ${s}`;
  if (i.type === 'parking') return `Parking (BD TOPO) sur ${s}`;
  return null;
}

/** Synthèse : hectares par catégorie (domaine public / privé supposés) et parcelles par propriétaire public. */
export function synthese(parcelles, troncons, surfaces) {
  const cats = {};
  const ajouter = (c, m2, n = 1) => { const o = cats[c] || (cats[c] = { m2: 0, n: 0 }); o.m2 += m2; o.n += n; };
  for (const t of troncons) ajouter(t.classe ? t.classe.categorie : t.categorie, t.surface);
  for (const s of surfaces) ajouter(s.categorie, s.surface);
  const proprietaires = new Map();
  let alertesService = 0, alertesVoirie = 0;
  for (const p of parcelles) {
    ajouter(p.lecture.categorie, p.surface);
    const k = p.proprietaire;
    const o = proprietaires.get(k) || { nom: k, groupe: p.groupe, n: 0, m2: 0, exceptions: 0 };
    o.n++; o.m2 += p.surface; if (p.lecture.exception) o.exceptions++;
    proprietaires.set(k, o);
    if (p.lecture.alertes.includes(RG.ALERTE_SERVICE)) alertesService++;
    if (p.lecture.alertes.includes(RG.ALERTE_VOIRIE)) alertesVoirie++;
  }
  let publicM2 = 0, priveM2 = 0;
  for (const [c, o] of Object.entries(cats)) { if (RG.CATEGORIES[c]?.domaine === 'prive') priveM2 += o.m2; else publicM2 += o.m2; }
  return {
    categories: cats, publicM2, priveM2,
    proprietaires: [...proprietaires.values()].sort((a, b) => b.n - a.n || b.m2 - a.m2),
    parcelles: parcelles.length, exceptions: parcelles.filter(p => p.lecture.exception).length, alertesService, alertesVoirie,
  };
}
