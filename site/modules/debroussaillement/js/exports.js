// Exports : GeoJSON, CSV pour Excel (« ; », UTF-8 avec BOM), KML pour Google Earth, courrier aux riverains.

import { RESPONSABLES, LIBELLES_CATEGORIES } from './moteur.js';
import { libelleSource, libelleDroit, texteNoms, riverains as listeRiverains, GROUPES, NON_IDENTIFIE } from './proprietaires.js';
import { leLongDe, deCommune, estLaCommune } from './noms-de-voies.js';

// Noms des propriétaires dans les exports : seulement si l'utilisateur les veut (case de la page), chacun avec sa
// source. noms = { parIdu: Map(idu → [{ nom, droit, siren, forme, groupe, adresse, adresseSource, source }]),
// millesime, fichier (vrai si un fichier de la commune est chargé), inclure }.
const avecNoms = n => !!(n && n.inclure && n.parIdu && n.parIdu.size);
const sourcesDe = (l, n) => [...new Set((l || []).map(r => libelleSource(r.source, n.millesime)))].join(' | ');
const nonIdentifie = n => (n.fichier ? NON_IDENTIFIE.commune : NON_IDENTIFIE.pm);
const adressesDe = l => [...new Set((l || []).filter(r => r.adresse).map(r => `${r.adresse}${r.adresseSource ? ` (${r.adresseSource})` : ''}`))].join(' | ');

export const COULEURS = {
  commune: '#2563eb', commune_voisine: '#60a5fa', departement: '#16a34a', etat: '#9333ea', concessionnaire: '#db2777', sncf: '#ea580c',
  dfci: '#0d9488', proprietaire: '#ca8a04', tiers: '#a16207', desservi: '#57534e', prive_voie: '#78716c', a_identifier: '#dc2626',
  a_confirmer: '#7f1d1d',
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

/** Les réglages d'un calcul : la commune et ce que lit l'écran. Deux textes égaux : même résultat (la façon dont la case des bâtiments a été cochée ne compte pas). */
export const reglagesDe = (insee, params) => JSON.stringify([insee, { ...params, batiments: params.batiments !== 'non' }]);

/** « n° 2025-102 du 25/09/2025 » ; ce que nous n'avons pas pu lire reste à compléter par l'agent, jamais nos notes de lecture. */
export function referenceArrete(a) {
  if (!a) return null;
  const n = String(a.numero || '').trim(), j = /^(\d{4})-(\d{2})-(\d{2})/.exec(a.date || '');
  return `n° ${/\d/.test(n) && !/^non\b/i.test(n) ? n : '[numéro à compléter]'} du ${j ? `${j[3]}/${j[2]}/${j[1]}` : '[date à compléter]'}`;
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
    m2_voie_privee: Math.round(p.m2_voie_privee), gestionnaires: p.gestionnaires, regles: p.regles, mention: p.mention || null } }));
  return JSON.stringify({ type: 'FeatureCollection', metadata: meta, features: [...surfaces, ...parcelles] });
}

// M12 : une cellule qui commence par =, +, -, @ (ou une tabulation) serait une formule dans Excel : on la neutralise.
const cellule = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([,.]\d+)?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function csv(res, meta, noms) {
  const n = avecNoms(noms);
  const ent = ['Commune', 'Code INSEE', 'Identifiant parcelle', 'Section', 'Numéro', 'Contenance (m²)', 'Zone U du PLU',
    'Surface soumise sur la parcelle (m²)', 'À la charge du gestionnaire de voie (m²)',
    'À la charge du propriétaire de la parcelle (m²)', "À la charge d'un voisin (rayon de ses constructions) (m²)",
    'À la charge du propriétaire de la voie privée ou de la construction desservie (m²)', 'Gestionnaires de voie', 'Règles appliquées',
    "Parcelles d'origine des voisins", 'Mention'];
  if (n) ent.push('Propriétaire(s)', 'Droit(s)', 'SIREN', 'Adresse(s) connue(s)', 'Source des noms');
  const lignes = [ent.map(cellule).join(';')];
  for (const p of res.parcelles) {
    lignes.push([meta.commune, meta.insee, p.idu, p.section, p.numero, p.contenance ?? '', p.zoneU ? 'oui' : 'non',
      nombreFr(p.m2_total, 0), nombreFr(p.m2_gestionnaire, 0), nombreFr(p.m2_proprietaire, 0), nombreFr(p.m2_voisin, 0),
      nombreFr(p.m2_voie_privee, 0), p.gestionnaires, p.regles, p.parcelles_voisines_origine, p.mention || '',
      ...(n ? colonnesNoms(noms.parIdu.get(p.idu), noms) : [])].map(cellule).join(';'));
  }
  return '﻿' + lignes.join('\r\n') + '\r\n';
}
function colonnesNoms(l, n) {
  if (!l?.length) return [nonIdentifie(n), '', '', '', ''];
  return [l.map(r => r.nom).join(' | '), l.map(r => libelleDroit(r.droit)).join(' | '), l.map(r => r.siren).filter(Boolean).join(' | '),
    adressesDe(l), sourcesDe(l, n)];
}

// Liste des riverains : un propriétaire par ligne, ses parcelles et les surfaces de ces parcelles.
export function riverainsCsv(res, meta, noms) {
  if (!avecNoms(noms)) return null;
  const l = listeRiverains(res.parcelles, noms.parIdu);
  const ent = ['Propriétaire', 'Nature', 'SIREN', 'Forme juridique', 'Droit(s)', 'Adresse connue', 'Source du nom',
    'Nombre de parcelles', 'Parcelles (section numéro)', 'Bande sur ses parcelles (m²)',
    'dont à sa charge, propriétaire tenu (m²)', 'dont à la charge du gestionnaire de voie (m²)',
    "dont à la charge d'un voisin (m²)", 'dont voie privée ou construction desservie (m²)'];
  const lignes = [
    `${cellule(`Liste à usage interne : ni publication, ni affichage, ni transmission à un tiers. ${meta.commune} (${meta.insee}). Situation cadastrale au 1er janvier de l'année du fichier : vérifiez les changements de propriétaire.`)}`,
    ent.map(cellule).join(';')];
  for (const o of l) {
    const nature = o.groupe && GROUPES[o.groupe] ? `personne morale : ${GROUPES[o.groupe]}`
      : o.physique === true ? 'personne physique' : o.physique === false ? 'personne morale' : '';
    lignes.push([o.nom, nature, o.siren, o.forme, [...o.droits].map(libelleDroit).join(' | '),
      o.adresse ? `${o.adresse}${o.adresseSource ? ` (${o.adresseSource})` : ''}` : '', [...o.sources].map(s => libelleSource(s, noms.millesime)).join(' | '),
      o.parcelles.length, o.parcelles.map(p => `${p.section} ${p.numero}`).join(', '), nombreFr(o.m2_total, 0),
      nombreFr(o.m2_proprietaire, 0), nombreFr(o.m2_gestionnaire, 0), nombreFr(o.m2_voisin, 0), nombreFr(o.m2_voie_privee, 0)].map(cellule).join(';'));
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
export function kml(res, meta, noms) {
  const n = avecNoms(noms);
  const proprio = p => {
    if (!n) return '';
    const l = noms.parIdu.get(p.idu);
    return l?.length ? ` ; propriétaire(s) : ${texteNoms(l)} (source : ${sourcesDe(l, noms)})` : ` ; ${nonIdentifie(noms)}`;
  };
  const styles = Object.entries(COULEURS).map(([k, c]) => `<Style id="${k}"><LineStyle><color>${kmlCouleur(c, 'ff')}</color><width>1</width></LineStyle><PolyStyle><color>${kmlCouleur(c, '99')}</color></PolyStyle></Style>`).join('')
    + '<Style id="zonage"><LineStyle><color>ff0066cc</color><width>2</width></LineStyle><PolyStyle><color>330066cc</color></PolyStyle></Style>'
    + '<Style id="parcelle"><LineStyle><color>ff333333</color><width>1</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>';
  const parResp = {};
  for (const f of res.carte.features) (parResp[f.properties.responsable] ||= []).push(f);
  const dossiers = Object.entries(parResp).map(([resp, fs]) => `<Folder><name>${xml(RESPONSABLES[resp])}</name>${fs.map(f =>
    `<Placemark><name>${xml(LIBELLES_CATEGORIES[f.properties.categorie])}</name><description>${xml(`${RESPONSABLES[resp]} — ${f.properties.m2} m² — règle ${f.properties.regle}${f.properties.voie_voisine ? ` — voie voisine : ${f.properties.voie_voisine}` : ''}${f.properties.mention ? ` — ${f.properties.mention}` : ''}`)}</description><styleUrl>#${resp}</styleUrl>${kmlPolys(f.geometry)}</Placemark>`).join('')}</Folder>`).join('');
  const parcelles = `<Folder><name>Parcelles concernées</name><visibility>0</visibility>${res.parcelles.map(p =>
    `<Placemark><name>${xml(`${p.section} ${p.numero}`)}</name><visibility>0</visibility><description>${xml(
      `Bande : ${Math.round(p.m2_total)} m² ; gestionnaire de voie : ${Math.round(p.m2_gestionnaire)} m² ; propriétaire : ${Math.round(p.m2_proprietaire)} m² ; voisin : ${Math.round(p.m2_voisin)} m² ; voie privée : ${Math.round(p.m2_voie_privee)} m²${p.mention ? ` ; ${p.mention}` : ''}${proprio(p)}`)}</description><styleUrl>#parcelle</styleUrl>${kmlPolys(p.geometry)}</Placemark>`).join('')}</Folder>`;
  const libZonage = res.zonage?.source === 'reconstruit'
    ? 'Zonage des OLD reconstruit (BD Forêt v2 + 200 m, estimation)'
    : 'Zonage indicatif des OLD de l’IGN (massifs + 200 m)';
  const zonage = res.zonage?.geometry ? `<Folder><name>${xml(libZonage)}</name><Placemark><name>${xml(libZonage)}</name><description>${xml(
    'Couche informative, découpée sur la commune : ce qui fait foi est la carte de l’arrêté préfectoral et l’annexe du PLU.')}</description><styleUrl>#zonage</styleUrl>${kmlPolys(res.zonage.geometry)}</Placemark></Folder>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(`Débroussaillement le long des voies — ${meta.commune} (${meta.insee})`)}</name><description>${xml(meta.avertissement)}</description>${styles}${zonage}${dossiers}${parcelles}</Document></kml>`;
}

// Modèle de courrier d'information aux riverains (R131-15 : avis au moins 10 jours avant les travaux).
// dest (facultatif) : { nom, adresse, parcelles: [{ section, numero, m2, voies }], m2, voies, sansNom, millesime } pour un courrier
// pré-rempli ; sans dest, le modèle garde ses champs entre crochets.
export function courrier(meta, dest) {
  const L = meta.largeurs;
  const lignesLargeurs = Object.entries(L).filter(([, v]) => v !== null && v !== undefined)
    .map(([c, v]) => `   - ${LIBELLES_CATEGORIES[c].split(' (')[0]} : ${String(v).replace('.', ',')} m de part et d'autre`).join('\n');
  const decale = t => String(t).split(/,\s*/).map(x => `                                                   ${x}`).join('\n');
  const destinataire = dest
    ? `${decale(dest.nom)}\n${dest.adresse ? decale(dest.adresse) : '                                                   [Adresse]'}`
    : '                                                   À [Nom du propriétaire]\n                                                   [Adresse]';
  const objetParcelles = dest
    ? (dest.parcelles.length === 1 ? `Parcelle cadastrée section ${dest.parcelles[0].section} n° ${dest.parcelles[0].numero}`
      : `Parcelles cadastrées ${dest.parcelles.map(p => `${p.section} ${p.numero}`).join(', ')}`)
    : 'Parcelle cadastrée section [section] n° [numéro]';
  const leLong = dest ? leLongDe(dest.voies || [], { sansNom: dest.sansNom, plusieurs: dest.parcelles.length > 1 }) : 'le long de la voie [nom de la voie]';
  const surface = dest ? `${Math.round(dest.m2).toLocaleString('fr-FR')}` : '[surface]';
  const detail = dest && dest.parcelles.length > 1
    ? `\n${dest.parcelles.map(p => `   - section ${p.section} n° ${p.numero} : environ ${Math.round(p.m2).toLocaleString('fr-FR')} m²${p.voies?.length ? `, ${p.voies.map(v => `« ${v} »`).join(' et ')}` : ''}`).join('\n')}` : '';
  const millesime = dest?.millesime || '[année]';
  return `${meta.commune.toUpperCase()}
[Service — adresse — téléphone — courriel]

${destinataire}

Lettre recommandée avec accusé de réception (ou remise contre signature)

Objet : avis de travaux de débroussaillement ${leLong}
        ${objetParcelles}, commune ${deCommune(meta.commune)}

Madame, Monsieur,

En application de l'article L134-10 du code forestier et de l'arrêté préfectoral ${meta.arrete || '[référence de l’arrêté préfectoral]'},
${dest ? `la commune ${deCommune(meta.commune)}` : '[le gestionnaire de la voie]'} est tenu${dest ? 'e' : ''} de débroussailler et de maintenir en état débroussaillé une bande
le long des voies ouvertes à la circulation publique situées dans les bois et forêts ou à moins de 200 mètres
de ceux-ci. Les largeurs fixées par l'arrêté sont les suivantes :
${lignesLargeurs || '   - [largeurs à compléter]'}

Votre ${dest && dest.parcelles.length > 1 ? 'propriété est concernée' : 'parcelle est concernée'} sur une surface d'environ ${surface} m², ${leLong}.${detail}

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

Information sur vos données personnelles (article 14 du RGPD) — [à compléter et faire relire]
- Responsable de traitement : [la commune, adresse] ; délégué à la protection des données : [contact du DPO].
- Finalité et base légale : aviser les propriétaires des travaux de débroussaillement (code forestier, L134-10
  et R131-15) ; mission d'intérêt public (article 6.1 e du RGPD).
- Source des données : documentation cadastrale de la DGFiP, situation au 1er janvier ${millesime}.
- Durée de conservation : [durée].
- Vos droits : accès, rectification, limitation et opposition (article 21), auprès de [contact] ; réclamation
  possible auprès de la CNIL.

---
Document préparé avec l’outil « Débroussaillement (OLD) » d’InfraCarto.
Les surfaces sont une estimation à partir des données publiques (IGN, DGFiP) : à vérifier sur place
et sur la carte de l'arrêté préfectoral avant envoi. Situation cadastrale au 1er janvier ${millesime} : un
propriétaire a pu changer depuis, vérifiez-le avant l'envoi.
`;
}

/** Ceux à qui la commune écrit, pour ses propres bandes : avec ou sans adresse connue ; `aElle` : ses propres parcelles. L'écran compte avec la même fonction. */
export function destinataires(res, nomCommune, parIdu) {
  const aLaCommune = p => (p.par_responsable?.commune || 0) >= 1;
  const parcelles = res.parcelles.filter(aLaCommune).map(p => ({ ...p, m2_commune: p.par_responsable.commune }));
  const tous = listeRiverains(parcelles, parIdu);
  const l = tous.filter(o => !estLaCommune(o.nom, nomCommune)), aElle = tous.filter(o => !l.includes(o)); // la commune ne s'écrit pas à elle-même
  return { parcelles, aElle, avec: l.filter(o => o.adresse), sans: l.filter(o => !o.adresse) };
}

// Un courrier par propriétaire, en un seul fichier (saut de page entre deux courriers), pour les seules bandes à
// la charge de la commune elle-même : ses fichiers cadastraux ne servent qu'à ses propres avis, pas à ceux du
// département, de l'État, d'un concessionnaire ou d'un propriétaire de voie privée. Seuls les propriétaires dont
// l'adresse est connue reçoivent un courrier pré-rempli ; les autres sont listés à la fin.
export function courriers(res, meta, noms) {
  if (!avecNoms(noms)) return null;
  const { parcelles, aElle, avec, sans } = destinataires(res, meta.commune, noms.parIdu);
  const pages = avec.map(o => courrier(meta, {
    nom: o.nom, adresse: o.adresse, millesime: noms.millesime,
    parcelles: o.parcelles.map(p => ({ section: p.section, numero: p.numero, m2: p.m2_commune, voies: (p.voies_commune || []).filter(Boolean) })),
    m2: o.parcelles.reduce((a, p) => a + p.m2_commune, 0),
    voies: [...new Set(o.parcelles.flatMap(p => p.voies_commune || []))].filter(Boolean),
    sansNom: o.parcelles.some(p => !p.voies_commune?.length || p.voies_commune.includes('')),
  }));
  const fin = `RÉCAPITULATIF (à ne pas envoyer)
${pages.length} courrier(s) pré-rempli(s), pour les bandes à la charge de la commune ${deCommune(meta.commune)} seulement.
${sans.length ? `Propriétaires sans adresse connue (${sans.length}), courrier à faire à la main :\n${sans.map(o => `   - ${o.nom} : ${o.parcelles.map(p => `${p.section} ${p.numero}`).join(', ')}`).join('\n')}\n` : ''}${parcelles.length - parcelles.filter(p => noms.parIdu.get(p.idu)?.length).length} parcelle(s) à la charge de la commune sans propriétaire identifié.
${aElle.length ? `${new Set(aElle.flatMap(o => o.parcelles)).size} parcelle(s) appartiennent à la commune elle-même : pas de courrier.\n` : ''}Liste à usage interne : ni publication, ni affichage, ni transmission à un tiers.
`;
  return [...pages, fin].join('\n\f\n');
}
