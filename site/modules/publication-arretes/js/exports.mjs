// Maquette « Rédiger et publier un arrêté de voirie » : données structurées exportables.
// Pur (aucun accès au DOM ni au réseau). Rien n'est envoyé : ces fonctions préparent des fichiers à télécharger.
//
//  1. exportInfraBox : le format complet de la maquette, PROVISOIRE (aucun schéma national des arrêtés municipaux de
//     circulation n'existe sur schema.data.gouv.fr ; seul CEREMA/schema-arrete-circulation-marchandises v0.9.2 couvre
//     les arrêtés permanents de circulation des marchandises).
//  2. chargeUtileDiaLog : la même décision dans le modèle d'écriture de DiaLog (DGITM), `POST /api/regulations`,
//     d'après la spécification OpenAPI https://dialog.beta.gouv.fr/api/doc.json lue le 15/12/2026. Jamais éprouvée par
//     un dépôt réel : correspondance à confirmer sur l'environnement d'essai de DiaLog.
//  3. versReleve : l'arrêté au format `infrabox-arretes/1` du module « Arrêtés de voirie », pour que les contrôles de
//     cohérence (js/regles.mjs) le comparent aux actes déjà publiés.
import { EXCEPTIONS, JOURS_DIALOG, dateValide, heureValide, ajouterMois } from './modeles.mjs';

export const FORMAT = 'infrabox-arrete-redige/0.1';
export const REFERENCE_DIALOG = {
  nom: 'DiaLog (DGITM) — création d’un arrêté de circulation, POST /api/regulations',
  documentation: 'https://dialog.beta.gouv.fr/api/doc',
  specification: 'https://dialog.beta.gouv.fr/api/doc.json',
  guide: 'https://doc.dialog.beta.gouv.fr/integrer-des-donnees/import-darretes-via-lapi-dialog',
  lu_le: '2026-12-15',
  etat: 'correspondance établie sur la spécification ; aucun dépôt réel ni essai sur la plateforme de DiaLog',
};
export const SCHEMAS_CONSULTES = [
  { nom: 'DiaLog, modèle d’écriture (POST /api/regulations)', url: REFERENCE_DIALOG.documentation, lu_le: REFERENCE_DIALOG.lu_le, usage: 'correspondance fournie dans correspondances.dialog' },
  { nom: 'CEREMA/schema-arrete-circulation-marchandises v0.9.2 (schema.data.gouv.fr)', url: 'https://schema.data.gouv.fr/CEREMA/schema-arrete-circulation-marchandises/', lu_le: REFERENCE_DIALOG.lu_le, usage: 'non retenu : limité aux arrêtés permanents de circulation des marchandises' },
];

// Énumérations de la spécification DiaLog (lue le 15/12/2026), reprises pour les essais.
export const DIALOG_ENUMS = {
  status: ['draft', 'published'],
  category: ['temporaryRegulation', 'permanentRegulation'],
  subject: ['roadMaintenance', 'incident', 'event', 'winterMaintenance', 'zfe', 'permanentRegulation', 'other'],
  measureType: ['alternateRoad', 'noEntry', 'speedLimitation', 'parkingProhibited', 'noOvertaking', 'oneWay'],
  restrictedTypes: ['heavyGoodsVehicle', 'dimensions', 'critair', 'hazardousMaterials', 'passengerCar', 'lightCommercialVehicle', 'bus', 'motorcycle', 'other'],
  exemptedTypes: ['commercial', 'emergencyServices', 'bicycle', 'pedestrians', 'taxi', 'carSharing', 'roadMaintenanceOrConstruction', 'cityLogistics', 'police', 'desserteLocale', 'localResident', 'other'],
  roadType: ['lane', 'departmentalRoad', 'nationalRoad', 'rawGeoJSON', 'zone', 'wholeCity'],
  direction: ['BOTH', 'A_TO_B', 'B_TO_A'],
  recurrenceType: ['everyDay', 'certainDays'],
  applicableDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  pointType: ['houseNumber', 'intersection'],
};

// ---------------------------------------------------------------------------------------------------------------
// Fuseau : décalage de Paris (+01:00 ou +02:00) pour une date et une heure locales.
// ---------------------------------------------------------------------------------------------------------------
export function decalageParis(iso, heure = '12:00') {
  const d = new Date(`${iso}T${heure}:00Z`);
  if (Number.isNaN(d.getTime())) return '+01:00';
  const t = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' }).formatToParts(d).find(x => x.type === 'timeZoneName')?.value || '';
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(t);
  return m ? `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}` : '+00:00';
}
const dateHeure = (iso, h = '00:00') => `${iso}T${h}:00${decalageParis(iso, h)}`;

// ---------------------------------------------------------------------------------------------------------------
// Au format du relevé (module « Arrêtés de voirie », infrabox-arretes/1)
// ---------------------------------------------------------------------------------------------------------------
const STRUCTURE = { niveau: 'donnée structurée' };
export function versReleve(a, { id = null, date_publication = null } = {}) {
  return {
    id: id || `maquette-${String(a.numero || 'projet').replace(/[^0-9A-Za-z.-]/g, '')}`,
    numero: a.numero || 'projet',
    date: a.date_signature || null,
    date_publication,
    type: a.type,
    mesures: [...a.mesures],
    valeurs: structuredClone(a.valeurs || {}),
    debut: a.debut || null,
    fin: a.fin || null,
    voies: a.voies.map(v => ({ cle: v.cle, fiabilite: 'donnée structurée' })),
    troncons: [...(a.troncons || [])],
    portee: a.portee || 'voie',
    abroge: [...(a.abroge || [])],
    voirie: true,
    lien: null,
    source: 'maquette InfraBox',
    lecture: 'donnée structurée',
    fiabilite: { numero: STRUCTURE, date: STRUCTURE, type: STRUCTURE, debut: STRUCTURE, fin: STRUCTURE, mesure: STRUCTURE, abroge: STRUCTURE },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Charge utile DiaLog
// ctx : { commune: {insee, nom}, geometries: {cle: GeoJSON}, point: [lon, lat] | null }
// Renvoie { charge, non_couvert: [{mesure, raison}], remarques: [texte] }.
// ---------------------------------------------------------------------------------------------------------------
const SUJETS = { travaux: 'roadMaintenance', manifestation: 'event' };

function exemptions(ex) {
  const l = (ex || []).filter(e => EXCEPTIONS[e]);
  const types = [...new Set(l.map(e => EXCEPTIONS[e].dialog))];
  const autres = l.filter(e => EXCEPTIONS[e].dialog === 'other').map(e => EXCEPTIONS[e].autre);
  return types.length ? { exemptedTypes: types, ...(autres.length ? { otherExemptedTypeText: autres.join(', ') } : {}) } : {};
}

function periodes(a) {
  const p = a.periode || {};
  const jours = (p.jours || []).filter(j => JOURS_DIALOG[j]);
  const certains = jours.length && jours.length < 7;
  const plages = (p.plages || []).filter(x => heureValide(x.de) && heureValide(x.a));
  const ref = a.type === 'temporaire' ? p.debut : a.debut;
  const commun = {
    recurrenceType: certains ? 'certainDays' : 'everyDay',
    ...(certains ? { dailyRange: { recurrenceType: 'certainDays', applicableDays: jours.map(j => JOURS_DIALOG[j]) } } : {}),
    ...(plages.length && dateValide(ref) ? { timeSlots: plages.map(x => ({ startTime: dateHeure(ref, x.de), endTime: dateHeure(ref, x.a) })) } : {}),
  };
  if (a.type === 'temporaire') {
    if (!dateValide(p.debut) || !dateValide(p.fin)) return [];
    return [{ startDate: dateHeure(p.debut), startTime: dateHeure(p.debut, p.heure_debut), endDate: dateHeure(p.fin), endTime: dateHeure(p.fin, p.heure_fin), isPermanent: false, ...commun }];
  }
  return dateValide(a.debut) ? [{ startDate: dateHeure(a.debut), isPermanent: true, ...commun }] : [];
}

function localisations(a, ctx, direction) {
  const L = [];
  const cityCode = ctx.commune?.insee || null, cityLabel = ctx.commune?.nom || null;
  const portionNoms = a.portee === 'portion' && a.troncons?.length ? a.troncons[0] : null;
  if (a.portee === 'emplacement' && ctx.point) {
    L.push({ roadType: 'rawGeoJSON', rawGeoJSON: { label: `${a.voies[0]?.nom || 'Emplacement'} (emplacement)`.slice(0, 255), geometry: JSON.stringify({ type: 'Point', coordinates: ctx.point }), direction: 'BOTH' } });
    return L;
  }
  for (const v of a.voies) {
    const g = ctx.geometries?.[v.cle];
    if (g && (g.type === 'LineString' || g.type === 'MultiLineString')) {
      L.push({ roadType: 'rawGeoJSON', rawGeoJSON: { label: `${v.nom}${portionNoms ? `, ${portionNoms}` : ''}`.slice(0, 255), geometry: JSON.stringify(g), direction } });
    } else if (a.portee === 'portion' && a.portion?.de && a.portion?.a) {
      L.push({ roadType: 'lane', namedStreet: { cityCode, cityLabel, roadName: v.nom, fromPointType: 'intersection', fromRoadName: a.portion.de, toPointType: 'intersection', toRoadName: a.portion.a, direction } });
    } else {
      L.push({ roadType: 'lane', namedStreet: { cityCode, cityLabel, roadName: v.nom, direction } });
    }
  }
  return L;
}

export function chargeUtileDiaLog(a, ctx = {}) {
  const non_couvert = [], remarques = [];
  const p = a.parametres || {};
  const sens = (a.valeurs?.sens || [])[0];
  const direction = a.mesures.includes('sens unique / sens interdit') && sens === 'unique' ? (p.sens === 'B_TO_A' ? 'B_TO_A' : 'A_TO_B') : 'BOTH';
  const per = periodes(a);
  const loc = localisations(a, ctx, direction);
  const base = () => ({ periods: structuredClone(per), locations: structuredClone(loc) });
  const tous = extra => ({ allVehicles: true, ...extra });
  const measures = [];
  for (const m of a.mesures) {
    if (m === 'interdiction de stationner') measures.push({ type: 'parkingProhibited', vehicleSet: tous({}), ...base() });
    else if (m === 'limitation de vitesse') measures.push({ type: 'speedLimitation', maxSpeed: Number(a.valeurs?.vitesse_kmh?.[0]) || null, vehicleSet: tous({}), ...base() });
    else if (m === 'circulation alternée') measures.push({ type: 'alternateRoad', vehicleSet: tous({}), ...base() });
    else if (m === 'circulation interdite / fermeture') measures.push({ type: 'noEntry', vehicleSet: tous(exemptions(p.exceptions)), ...base() });
    else if (m === 'poids lourds / tonnage') measures.push({ type: 'noEntry', vehicleSet: { allVehicles: false, restrictedTypes: ['heavyGoodsVehicle'], heavyweightMaxWeight: Number(a.valeurs?.tonnage_t?.[0]) || null, ...exemptions(p.exceptions) }, ...base() });
    else if (m === 'rétrécissement / restriction' && a.modele?.id === 'gabarit')
      measures.push({ type: 'noEntry', vehicleSet: { allVehicles: false, restrictedTypes: ['dimensions'], ...(p.gabarit_type === 'largeur' ? { maxWidth: Number(p.gabarit) } : { maxHeight: Number(p.gabarit) }) }, ...base() });
    else if (m === 'sens unique / sens interdit' && sens === 'unique') {
      measures.push({ type: 'oneWay', vehicleSet: tous(p.cycles ? { exemptedTypes: ['bicycle'] } : {}), ...base() });
      if (loc.some(l => l.rawGeoJSON && JSON.parse(l.rawGeoJSON.geometry).type === 'MultiLineString'))
        remarques.push('Sens unique sur un tracé en plusieurs morceaux : le sens A → B de DiaLog suit l’ordre des points de chaque morceau, à vérifier sur la carte.');
    } else if (m === 'sens unique / sens interdit' && sens === 'double')
      non_couvert.push({ mesure: 'retour au double sens', raison: 'DiaLog décrit des restrictions : le retour au double sens se traduit par la fin ou l’abrogation de la mesure « sens unique » qui y aurait été saisie.' });
    else if (m === 'stationnement réglementé' && a.modele?.id === 'stat-reserve' && p.usage === 'livraison') {
      measures.push({ type: 'parkingProhibited', vehicleSet: tous({ exemptedTypes: ['cityLogistics'] }), ...base() });
      remarques.push('Emplacement de livraison traduit en « stationnement interdit sauf logistique urbaine » : correspondance supposée, à confirmer avec l’équipe de DiaLog.');
    } else if (m === 'stationnement réglementé')
      non_couvert.push({ mesure: m, raison: 'pas de type de mesure DiaLog pour le stationnement à durée limitée ou les emplacements réservés (hors livraison), d’après la spécification lue le 15/12/2026' });
    else if (m === 'déviation')
      non_couvert.push({ mesure: m, raison: 'les déviations ne sont pas dans le modèle de DiaLog (à l’étude dans sa feuille de route) ; l’itinéraire reste dans l’acte et son plan' });
    else non_couvert.push({ mesure: m, raison: 'pas d’équivalent retenu dans le modèle de DiaLog' });
  }
  if (a.portee === 'emplacement') remarques.push('Emplacement envoyé comme un point GeoJSON (rawGeoJSON) : accepté par DiaLog ? à vérifier.');
  if (loc.some(l => l.namedStreet)) remarques.push('Voie sans tracé : DiaLog la géocoderait par son nom (voie nommée), ce qui peut échouer ; un tracé sur la carte est préférable.');
  remarques.push('Dates et heures au format ISO 8601 avec le décalage de Paris ; la lecture exacte de startDate / startTime par DiaLog est à confirmer sur son environnement d’essai.');
  const charge = {
    identifier: String(a.numero || '').slice(0, 60),
    status: 'published',
    category: a.type === 'temporaire' ? 'temporaryRegulation' : 'permanentRegulation',
    subject: SUJETS[a.nature] || (a.type === 'permanent' ? 'permanentRegulation' : 'other'),
    ...(SUJETS[a.nature] || a.type === 'permanent' ? {} : { otherCategoryText: 'Arrêté temporaire de circulation' }),
    title: String(a.intitule || '').slice(0, 255),
    measures,
  };
  return { charge, non_couvert, remarques };
}

// ---------------------------------------------------------------------------------------------------------------
// Les destinations et leur état (écran « Où sera envoyé l'acte »). Tout est simulé : aucune requête n'est faite.
// ---------------------------------------------------------------------------------------------------------------
export function destinations(a, { dialog = null, rd = false } = {}) {
  return [
    {
      id: 'registre', nom: 'Registre public de la commune (page « arrêtés » de son site)',
      etat: 'maquette : rien n’est envoyé', detail: 'Dans la maquette, l’acte est rangé dans un registre simulé, gardé dans ce navigateur seulement. En vrai : mise en ligne de l’acte intégral, sous un format non modifiable, avec la date de mise en ligne, pour deux mois au moins (CGCT, art. R. 2131-1, d’après les fiches préfectorales ; texte consolidé non relu).',
      contenu: 'acte intégral (PDF), date de mise en ligne',
    },
    {
      id: 'dialog', nom: 'DiaLog — base nationale de la réglementation de circulation (DGITM)',
      etat: 'à vérifier : dépôt par API non confirmé', detail: `L’API d’écriture est documentée (POST /api/regulations, clés créées par la collectivité dans son espace DiaLog) mais n’a jamais été éprouvée par InfraBox. Maquette : rien n’est envoyé. ${dialog ? `${dialog.charge.measures.length} mesure(s) traduite(s)${dialog.non_couvert.length ? `, ${dialog.non_couvert.length} non couverte(s)` : ''}.` : ''} Les restrictions de DiaLog n’ont pas de valeur juridique : seul l’arrêté fait foi.`,
      contenu: 'charge utile JSON (mesures, périodes, tracés), puis l’acte en pièce jointe',
    },
    {
      id: 'prefecture', nom: 'Préfecture (contrôle de légalité, @ctes)',
      etat: 'transmission préfecture : non prévue au départ', detail: 'Plusieurs fiches préfectorales indiquent que les décisions de police du maire relatives à la circulation et au stationnement sont exclues de la transmission obligatoire (CGCT, art. L. 2131-2, 2°) ; une autre liste préfectorale les range parmi les actes transmissibles : à vérifier auprès de la préfecture. InfraBox ne prévoit pas de transmission au départ.',
      contenu: '—',
    },
    ...(rd ? [{
      id: 'departement', nom: 'Conseil départemental (gestionnaire de la route départementale)',
      etat: 'maquette : rien n’est envoyé', detail: 'Une route départementale est concernée : l’avis ou l’information du gestionnaire est à recueillir avant la signature (consultation à vérifier selon la voie et l’agglomération).',
      contenu: 'projet d’arrêté pour avis',
    }] : []),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Export complet InfraBox (provisoire)
// ---------------------------------------------------------------------------------------------------------------
export function exportInfraBox(a, { controles = [], geometries = {}, point = null, commune = null, genere_le = null, mis_en_ligne_le = null } = {}) {
  const dialog = chargeUtileDiaLog(a, { commune, geometries, point });
  const rd = a.voies.some(v => v.classement === 'Départementale');
  return {
    format: FORMAT,
    statut_du_format: 'provisoire : format de la maquette InfraBox ; aucun schéma national des arrêtés municipaux de circulation n’a été trouvé (schema.data.gouv.fr, 15/12/2026)',
    avertissement: 'Maquette de démonstration InfraBox : aucune valeur juridique ; rien n’a été envoyé ni publié.',
    schemas_consultes: SCHEMAS_CONSULTES,
    genere_le,
    mis_en_ligne_le,
    en_ligne_au_moins_jusqu_au: mis_en_ligne_le ? ajouterMois(mis_en_ligne_le.slice(0, 10), 2) : null,
    arrete: { ...structuredClone(a), geometries: structuredClone(geometries), emplacement: point },
    controles: controles.map(c => ({ niveau: c.niveau, regle: c.regle || null, message: c.message })),
    destinations: destinations(a, { dialog, rd }).map(d => ({ id: d.id, nom: d.nom, etat: d.etat })),
    correspondances: {
      dialog: { reference: REFERENCE_DIALOG, charge_utile: dialog.charge, non_couvert: dialog.non_couvert, remarques: dialog.remarques },
      module_arretes: versReleve(a, { date_publication: mis_en_ligne_le ? mis_en_ligne_le.slice(0, 10) : null }),
    },
  };
}

// Téléchargement : nom de fichier sans caractère risqué.
export const nomFichier = (numero, suffixe) => `${String(numero || 'projet').replace(/[^0-9A-Za-z.-]+/g, '_')}-${suffixe}.json`;
