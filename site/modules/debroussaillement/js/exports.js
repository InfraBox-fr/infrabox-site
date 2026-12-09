// Exports : GeoJSON, CSV pour Excel (« ; », UTF-8 avec BOM), KML pour Google Earth, courrier aux riverains.

import { RESPONSABLES, LIBELLES_CATEGORIES } from './moteur.js';

export const COULEURS = {
  commune: '#2563eb', departement: '#16a34a', etat: '#9333ea', concessionnaire: '#db2777', sncf: '#ea580c',
  dfci: '#0d9488', proprietaire: '#ca8a04', tiers: '#a16207', desservi: '#57534e', prive_voie: '#78716c', a_identifier: '#dc2626',
};

export function telechargerFichier(nom, contenu, type) {
  const blob = contenu instanceof Blob ? contenu : new Blob([contenu], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const m2ha = v => (v / 1e4);
const nombreFr = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '');

export function geojson(res, meta) {
  const surfaces = res.carte.features.map(f => ({ ...f, properties: { ...f.properties, type: 'surface',
    responsable_libelle: RESPONSABLES[f.properties.responsable], categorie_libelle: LIBELLES_CATEGORIES[f.properties.categorie] } }));
  const parcelles = res.parcelles.map(p => ({ type: 'Feature', geometry: p.geometry, properties: {
    type: 'parcelle', idu: p.idu, section: p.section, numero: p.numero, zone_U: p.zoneU,
    m2_bande: Math.round(p.m2_total), m2_gestionnaire_voie: Math.round(p.m2_gestionnaire),
    m2_proprietaire: Math.round(p.m2_proprietaire), m2_voisin: Math.round(p.m2_voisin),
    m2_voie_privee: Math.round(p.m2_voie_privee), gestionnaires: p.gestionnaires, regles: p.regles } }));
  return JSON.stringify({ type: 'FeatureCollection', metadata: meta, features: [...surfaces, ...parcelles] });
}

// M12 : une cellule qui commence par =, +, -, @ (ou une tabulation) serait une formule dans Excel : on la neutralise.
const cellule = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([,.]\d+)?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function csv(res, meta) {
  const ent = ['Commune', 'Code INSEE', 'Identifiant parcelle', 'Section', 'Numéro', 'Contenance (m²)', 'Zone U du PLU',
    'Bande à débroussailler sur la parcelle (m²)', 'À la charge du gestionnaire de voie (m²)',
    'À la charge du propriétaire de la parcelle (m²)', "À la charge d'un voisin (rayon de ses constructions) (m²)",
    'À la charge du propriétaire de la voie privée ou de la construction desservie (m²)', 'Gestionnaires de voie', 'Règles appliquées',
    "Parcelles d'origine des voisins"];
  const lignes = [ent.map(cellule).join(';')];
  for (const p of res.parcelles) {
    lignes.push([meta.commune, meta.insee, p.idu, p.section, p.numero, p.contenance ?? '', p.zoneU ? 'oui' : 'non',
      nombreFr(p.m2_total, 0), nombreFr(p.m2_gestionnaire, 0), nombreFr(p.m2_proprietaire, 0), nombreFr(p.m2_voisin, 0),
      nombreFr(p.m2_voie_privee, 0), p.gestionnaires, p.regles, p.parcelles_voisines_origine].map(cellule).join(';'));
  }
  return '﻿' + lignes.join('\r\n') + '\r\n';
}

const xml = s => String(s ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const kmlCouleur = (hex, alpha = 'a0') => `${alpha}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;
const anneau = r => r.map(c => `${c[0]},${c[1]}`).join(' ');
const kmlPolys = geom => {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  return `<MultiGeometry>${polys.map(p => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${anneau(p[0])}</coordinates></LinearRing></outerBoundaryIs>${
    p.slice(1).map(h => `<innerBoundaryIs><LinearRing><coordinates>${anneau(h)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`).join('')}</MultiGeometry>`;
};
export function kml(res, meta) {
  const styles = Object.entries(COULEURS).map(([k, c]) => `<Style id="${k}"><LineStyle><color>${kmlCouleur(c, 'ff')}</color><width>1</width></LineStyle><PolyStyle><color>${kmlCouleur(c, '99')}</color></PolyStyle></Style>`).join('')
    + '<Style id="zonage"><LineStyle><color>ff0066cc</color><width>2</width></LineStyle><PolyStyle><color>330066cc</color></PolyStyle></Style>'
    + '<Style id="parcelle"><LineStyle><color>ff333333</color><width>1</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>';
  const parResp = {};
  for (const f of res.carte.features) (parResp[f.properties.responsable] ||= []).push(f);
  const dossiers = Object.entries(parResp).map(([resp, fs]) => `<Folder><name>${xml(RESPONSABLES[resp])}</name>${fs.map(f =>
    `<Placemark><name>${xml(LIBELLES_CATEGORIES[f.properties.categorie])}</name><description>${xml(`${RESPONSABLES[resp]} — ${f.properties.m2} m² — règle ${f.properties.regle}`)}</description><styleUrl>#${resp}</styleUrl>${kmlPolys(f.geometry)}</Placemark>`).join('')}</Folder>`).join('');
  const parcelles = `<Folder><name>Parcelles concernées</name><visibility>0</visibility>${res.parcelles.map(p =>
    `<Placemark><name>${xml(`${p.section} ${p.numero}`)}</name><visibility>0</visibility><description>${xml(
      `Bande : ${Math.round(p.m2_total)} m² ; gestionnaire de voie : ${Math.round(p.m2_gestionnaire)} m² ; propriétaire : ${Math.round(p.m2_proprietaire)} m² ; voisin : ${Math.round(p.m2_voisin)} m² ; voie privée : ${Math.round(p.m2_voie_privee)} m²`)}</description><styleUrl>#parcelle</styleUrl>${kmlPolys(p.geometry)}</Placemark>`).join('')}</Folder>`;
  const libZonage = res.zonage?.source === 'reconstruit'
    ? 'Zonage des OLD reconstruit (BD Forêt v2 + 200 m, estimation)'
    : 'Zonage indicatif des OLD de l’IGN (massifs + 200 m)';
  const zonage = res.zonage?.geometry ? `<Folder><name>${xml(libZonage)}</name><Placemark><name>${xml(libZonage)}</name><description>${xml(
    'Couche informative, découpée sur la commune : ce qui fait foi est la carte de l’arrêté préfectoral et l’annexe du PLU.')}</description><styleUrl>#zonage</styleUrl>${kmlPolys(res.zonage.geometry)}</Placemark></Folder>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(`Débroussaillement le long des voies — ${meta.commune} (${meta.insee})`)}</name><description>${xml(meta.avertissement)}</description>${styles}${zonage}${dossiers}${parcelles}</Document></kml>`;
}

// Modèle de courrier d'information aux riverains (R131-15 : avis au moins 10 jours avant les travaux).
export function courrier(meta) {
  const L = meta.largeurs;
  const lignesLargeurs = Object.entries(L).filter(([, v]) => v !== null && v !== undefined)
    .map(([c, v]) => `   - ${LIBELLES_CATEGORIES[c]} : ${String(v).replace('.', ',')} m de part et d'autre`).join('\n');
  return `${meta.commune.toUpperCase()}
[Service — adresse — téléphone — courriel]

                                                   À [Nom du propriétaire]
                                                   [Adresse]

Lettre recommandée avec accusé de réception (ou remise contre signature)

Objet : avis de travaux de débroussaillement le long de la voie [nom de la voie]
        Parcelle cadastrée section [section] n° [numéro], commune de ${meta.commune}

Madame, Monsieur,

En application de l'article L134-10 du code forestier et de l'arrêté préfectoral ${meta.arrete || '[référence de l’arrêté préfectoral]'},
[le gestionnaire de la voie] est tenu de débroussailler et de maintenir en état débroussaillé une bande
le long des voies ouvertes à la circulation publique situées dans les bois et forêts ou à moins de 200 mètres
de ceux-ci. Les largeurs fixées par l'arrêté sont les suivantes :
${lignesLargeurs || '   - [largeurs à compléter]'}

Votre parcelle est concernée sur une surface d'environ [surface] m², le long de [nom de la voie].

Conformément à l'article R131-15 du code forestier, nous vous informons que les travaux débuteront
le [date, au moins 10 jours après la réception de ce courrier], par [point de départ des travaux],
et se dérouleront sans interruption. Cet avis deviendra caduc si les travaux ne commencent pas dans
le mois qui suit cette date.

Les propriétaires ne peuvent s'opposer à ce débroussaillement dans la limite de la bande fixée par
l'arrêté (article L134-10). Les bois de plus de 7 cm de diamètre restent votre propriété : vous disposez
d'un mois pour les enlever (article L131-16 du code forestier). Le débroussaillement ne restreint pas
votre droit d'exploiter votre fonds.

Si votre parcelle est déjà soumise à une obligation de débroussaillement qui vous est propre (abords
de vos constructions dans un rayon de ${meta.rayon || 50} m, terrain en zone urbaine du PLU), la partie commune
reste à votre charge (article L131-13 du code forestier). Nous vous invitons à nous le signaler.

Pour toute question : [contact].

Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.

[Signature, nom et qualité]

---
Document préparé avec le module « Obligations de débroussaillement en bord de voirie » (InfraBox).
Les surfaces sont une estimation à partir des données publiques (IGN, DGFiP) : à vérifier sur place
et sur la carte de l'arrêté préfectoral avant envoi.
`;
}
