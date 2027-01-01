// Page de la maquette « Rédiger et publier un arrêté de voirie » : parcours en 6 étapes, carte des voies, contrôles en
// direct, aperçu de l'acte, et ses deux produits : le PDF (impression du navigateur) et la version modifiable (.docx).
// Le projet en cours s'enregistre à toute étape dans un fichier JSON et se reprend plus tard (js/projet.mjs).
// Rien n'est envoyé ni publié : la signature et la mise en ligne restent faites par la commune.
// Commune (23/12/2026) : Pertuis par défaut, avec ses données embarquées (donnees/, même origine) ; une autre commune se
// choisit par son nom ou par ?commune=<insee> (js/commune.mjs). Réseau : geo.api.gouv.fr (nom, code et contour de la
// commune), Géoplateforme de l'IGN (fond de carte, voies de la commune : js/voies-wfs.mjs) ; rien de l'arrêté n'y part.
// La saisie commence sans attendre les données : les voies (carte) et les arrêtés existants (contrôles de cohérence)
// se chargent en arrière-plan ; tant qu'ils manquent, un indicateur et un point « à vérifier » le disent.
import * as M from './modeles.mjs';
import * as G from './geo.mjs';
import * as X from './exports.mjs';
import * as B from './brouillon.mjs';
import { controler, compter, telechargeable, numeroDit } from './controles.mjs';
import { rendreActe, contenuActe, esc } from './acte.mjs';
import { docxDeLActe } from './docx.mjs';
import * as P from './projet.mjs';
import * as E from './exploitation.mjs';
import * as SR from './schemas-routes.mjs';
import { blocSchemas } from './bloc-schemas.mjs';
import { adresseMateriel, blocMateriel } from './lien-materiel.mjs';
import * as SCO from './schemas-communes.mjs';
import * as RP from './reseau-pr.mjs';
import * as RG from './rgc.mjs';
import * as DP from './departements.mjs';
import * as DE from './deviation-etat.mjs';
import { cleVoie, evaluer, ETATS, cleNum } from './regles.mjs';
import { nettoyerAuRetour } from './impression.mjs';
import { poserMin, poserValeur } from './champs-date.mjs';
import { initLogos, logosDeLaCommune, logoCourant, rendreLogos } from './logos-page.mjs';
import * as CAL from './calendrier.mjs';
import * as TM from './tableau-mesures.mjs';
import * as PF from './profil.mjs';
import { lireChoix, ecrireChoix } from './logos.mjs';
import * as CO from './commune.mjs';
import * as VW from './voies-wfs.mjs';
import { OCCUPATIONS, occupationPossible, lienOccupation } from './occupation.mjs';

// Commune dont on rédige l'arrêté : Pertuis par défaut (js/commune.mjs) ; CONTOUR : celui d'une autre commune, une fois lu.
let COMMUNE = CO.PERTUIS, CONTOUR = null;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const aujourdhui = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const DERNIERE = 6;

const STOCK = B.stockageNavigateur();
let RELEVE = null, IDX = null, CATALOGUE = [], S = null, A = null, C = [], ETAPE = 1;
let CARTE = null, COUCHES = {}, LIGNES = new Map(), TRACE = [], MODE = 'voie', POINTS_BAN = false;
let ETAT_ANNEXE = '';  // message du dépôt d'une image jointe (arrêté de l'État, lot « fond »)
// État des deux chargements en arrière-plan (« en cours », « pret », « echec » ; arrêtés : aussi « aucun », pas de relevé
// pour cette commune) et leurs durées, en millisecondes. CHARGEMENT : interrompu au changement de commune.
const CHARGE = { voies: 'en cours', arretes: 'en cours', erreur_voies: '', erreur_arretes: '', avancement: '' };
let CHARGEMENT = new AbortController(), ARRETES_PRETS = Promise.resolve();
let VOIES_PRETES = Promise.resolve();
// L'agent a-t-il commencé à saisir ? Avant, rien ne s'affiche en rouge : il n'a encore rien manqué.
let COMMENCE = false;
let MONTRE = null, CADRER = false, EN_ATTENTE = null;  // arrêté existant montré sur la carte ; cadrage à refaire ; projet lu à confirmer

// ------------------------------------------------------------------------------------------------------------
// Démarrage et chargement en arrière-plan
// ------------------------------------------------------------------------------------------------------------
/**
 * « ?parcours=service » ou « ?parcours=mairie » (page d'accueil) : le parcours est déjà choisi ; il se change toujours dans la
 * page. Le service routier et la commune pilote gardent leur brouillon sous la même clé : un lien n'efface pas un acte
 * commencé dans l'autre parcours. Rend alors la phrase qui le dit.
 */
function parcoursDeLAdresse() {
  const u = new URL(location.href), p = u.searchParams.get('parcours');
  if (p === null) return '';
  u.searchParams.delete('parcours'); history.replaceState(null, '', u);
  if (!['mairie', 'service'].includes(p) || lireStock(CLE_PARCOURS) === p) return '';
  const memeCle = p === 'service' || B.cleBrouillon(u.searchParams.get('commune')) === B.CLE_BROUILLON, b = memeCle ? B.lireBrouillon(STOCK) : null;
  const commence = b && (b.modele || b.nature || b.voies?.length || b.exploitation?.routes?.some(x => x.route));
  if (commence && M.estEtat(b) !== (p === 'service'))
    return `Un arrêté ${M.estEtat(b) ? 'du service routier' : 'du maire'} est commencé dans ce navigateur. Enregistrez-le (.json) avant de changer de parcours.`;
  if (b && M.estEtat(b) !== (p === 'service')) B.effacerBrouillon(STOCK);   // vierge : rien à perdre
  ecrireStock(CLE_PARCOURS, p);
  return '';
}
// Le parcours du service routier ne dépend d'aucune commune : il garde les données et le brouillon d'avant.
const parcoursService = () => lireStock(CLE_PARCOURS) === 'service';
const cleBrouillon = () => (parcoursService() ? B.CLE_BROUILLON : B.cleBrouillon(COMMUNE.insee));
// Brouillon trouvé à l'ouverture : { saisie, le, parcours }, tant que l'agent n'a pas dit « Reprendre » ou « Nouvel arrêté ».
// D'ici là l'acte affiché est vierge, ses étapes sont cachées et rien n'est écrit par-dessus le brouillon.
let BROUILLON = null;
const garderBrouillon = () => BROUILLON ? true : B.ecrireBrouillon(STOCK, S, cleBrouillon());
// Saisie neuve, telle que la page la complète d'elle-même : ce qui en diffère a été écrit par l'agent.
function saisieNeuve(autorite) {
  const s = nouvelle(autorite);
  if (!M.estEtat(s)) return s;
  const p = parcoursService() ? PF.lireProfilStocke(STOCK) : null;
  if (p) PF.appliquerProfil(s, p);
  completerEx(s.exploitation); CAL.appliquerCalendrier(s);
  return s;
}
function ouvrirBrouillon(parcours = null) {
  const b = B.lireBrouillon(STOCK, cleBrouillon());
  BROUILLON = B.brouillonCommence(b, saisieNeuve(b?.autorite)) ? { saisie: b, le: B.dateDuBrouillon(STOCK, cleBrouillon()), parcours } : null;
  document.body.classList.toggle('brouillon-a-choisir', !!BROUILLON);
  S = BROUILLON ? nouvelle() : b || nouvelle();
  if (!S.numero) S.numero = numeroLibre();
}
function proposerBrouillon(avant = '') {
  if (!BROUILLON) return;
  const { saisie, le } = BROUILLON;
  messageProjet('orange', `${avant}Vous avez un brouillon${le ? ` du ${le}` : ' (date inconnue)'} : ${B.resumeBrouillon(saisie)}. « Nouvel arrêté » l’efface.`, [], [['reprendre', 'Reprendre'], ['nouveau', 'Nouvel arrêté']]);
}
function choisirBrouillon(reprendre) {
  const { saisie, parcours } = BROUILLON;
  BROUILLON = null;
  document.body.classList.remove('brouillon-a-choisir');
  if (!reprendre) {
    B.effacerBrouillon(STOCK, cleBrouillon());
    if (parcours) { ecrireStock(CLE_PARCOURS, parcours); location.reload(); return; }   // celui que demandait l'adresse
  }
  S = reprendre ? saisie : service() ? nouvelleService() : nouvelle();
  if (!S.numero) S.numero = numeroLibre();
  TRACE = []; MONTRE = null; CADRER = reprendre;
  messageProjet(null);
  allerA(1); dessinerSelection(); dessinerExistant(); maj(true);
}
function demarrer() {
  const voulu = new URL(location.href).searchParams.get('parcours'), commence = parcoursDeLAdresse();
  const adresse = parcoursService() ? {} : CO.communeDeLAdresse(location.search);
  COMMUNE = (!parcoursService() && CO.lireCommuneChoisie(STOCK)) || CO.PERTUIS;
  if (adresse.code === CO.PERTUIS.insee) { COMMUNE = CO.PERTUIS; CO.garderCommune(STOCK, COMMUNE); }
  ouvrirBrouillon(commence ? voulu : null);
  initParcours();  // lot « ergonomie » : mairie ou service routier (habillage, arrêté de l'État d'office)
  initLogos({ stock: STOCK, commune: COMMUNE, autorite: () => (etat() ? 'etat' : 'commune'), quandChange: () => { if (ETAPE === 6) rendre6(); } });  // image de l'en-tête (js/logos-page.mjs)
  allerA(1);
  maj(true);
  // commune refusée : le message reste jusqu'au choix du parcours (qui recharge la page), puis l'adresse est remise d'accord
  const refuser = t => { etatCommune(t); if (PARCOURS) adresseAJour(); };
  if (adresse.refus !== undefined) refuser(`Le code de commune de l’adresse (« ${adresse.refus} ») n’est pas un code INSEE : ${COMMUNE.nom} reste ouverte.`);
  if (adresse.code && adresse.code !== COMMUNE.insee) {
    // Commune demandée par l'adresse : son nom d'abord ; si le service ne répond pas, la commune d'avant reste ouverte.
    etatCommune(`Ouverture de la commune ${adresse.code}…`);
    // Son brouillon à elle sera proposé : celui de la commune d'avant attend, sauf si l'ouverture échoue.
    ouvrirCommune(adresse.code).then(() => etatCommune('')).catch(e => { refuser(`Commune ${adresse.code} non ouverte (${e.message}) : ${COMMUNE.nom} reste ouverte.`); proposerBrouillon(); lancerChargements(); });
  } else { proposerBrouillon(commence ? `${commence} ` : ''); lancerChargements(); }
}
// Les données partent ensemble, sans bloquer la saisie.
function lancerChargements() {
  CHARGEMENT = new AbortController();
  ARRETES_PRETS = chargerArretes();
  VOIES_PRETES = chargerVoies();
}
// Pourquoi un chargement a échoué, dit simplement (ni code de réponse, ni message anglais du navigateur).
const PANNE = 'le service ne répond pas pour le moment', ILLISIBLE = 'fichier reçu illisible';
const panneDite = e => (e instanceof TypeError ? 'connexion interrompue' : e instanceof SyntaxError ? ILLISIBLE : e.message);
// Lecture d'un service public (GeoJSON ou JSON) : délai, une nouvelle tentative si le service peine ; un refus (403,
// 429) ne se contourne pas.
async function lireService(url, { signal, delai = 20000, essais = 2 } = {}) {
  for (let i = 1; ; i++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), delai), arreter = () => c.abort();
    signal?.addEventListener('abort', arreter, { once: true });
    let definitif = false;
    try {
      const r = await fetch(url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) { definitif = r.status < 500; throw new Error(r.status === 404 ? 'commune inconnue du service' : PANNE); }
      return await r.json();
    } catch (e) {
      if (signal?.aborted) throw new DOMException('interrompu', 'AbortError');
      if (definitif || i >= essais) throw definitif ? e : new Error(c.signal.aborted ? `pas de réponse en ${Math.round(delai / 1000)} s` : e.message === PANNE ? PANNE : 'service injoignable');
      await new Promise(ok => setTimeout(ok, 1500));
    } finally { clearTimeout(t); signal?.removeEventListener('abort', arreter); }
  }
}
// Ouvre une commune par son code : fiche (nom) et contour lus dans geo.api.gouv.fr. secours : fiche déjà connue (projet
// repris), employée si le service ne répond pas.
async function ouvrirCommune(insee, secours = null) {
  if (insee === COMMUNE.insee) return;
  if (insee === CO.PERTUIS.insee) { changerCommune(CO.PERTUIS); return; }
  try {
    const j = await lireService(CO.adresseCommune(insee, true), { delai: 10000 });
    const f = CO.ficheCommune(String(j?.code || ''), String(j?.nom || ''));
    if (f?.insee !== insee) throw new Error('réponse illisible du service');
    changerCommune(f, j.contour);
  } catch (e) { if (!secours) throw e; changerCommune(secours); }
}
// L'adresse dit toujours la commune ouverte (rien pour Pertuis).
function adresseAJour() {
  const u = new URL(location.href);
  if (COMMUNE.insee === CO.PERTUIS.insee) u.searchParams.delete('commune'); else u.searchParams.set('commune', COMMUNE.insee);
  history.replaceState(null, '', u);
}
// Passe à une autre commune sans recharger la page : le brouillon de chacune est gardé à part.
function changerCommune(fiche, contour = null) {
  if (fiche.insee === COMMUNE.insee) return;
  garderBrouillon();
  CHARGEMENT.abort();
  COMMUNE = fiche; CONTOUR = contour;
  CO.garderCommune(STOCK, COMMUNE);
  RELEVE = IDX = MONTRE = EN_ATTENTE = null; CATALOGUE = []; PARTIEL = {}; TRACE = []; POINTS_BAN = CADRER = false;
  Object.assign(CHARGE, { voies: 'en cours', arretes: 'en cours', erreur_voies: '', erreur_arretes: '', avancement: '' });
  if (CARTE) { CARTE.remove(); CARTE = null; COUCHES = {}; LIGNES = new Map(); }
  ouvrirBrouillon();
  logosDeLaCommune(COMMUNE);
  adresseAJour();
  messageProjet(null);
  choisirMode('voie');
  allerA(1); maj(true);
  proposerBrouillon();
  lancerChargements();
}
// Fichier de données de la commune : même origine ; format et commune vérifiés.
async function lireDonnees(url, format) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(PANNE);
  const d = await r.json();
  if (!String(d?.format || '').startsWith(format) || d?.commune?.insee !== COMMUNE.insee || !d.voies || typeof d.voies !== 'object') throw new Error(ILLISIBLE);
  return d;
}
async function chargerVoies() {
  const { signal } = CHARGEMENT, commune = COMMUNE;
  let idx = null, erreur = '';
  CHARGE.voies = 'en cours'; CHARGE.erreur_voies = CHARGE.avancement = '';
  try {
    if (commune.insee === CO.PERTUIS.insee) {
      idx = await lireDonnees(`donnees/voies-${commune.insee}.json`, 'infrabox-voies/');
      if (!idx.troncons || typeof idx.troncons !== 'object') throw new Error(ILLISIBLE);
    } else {
      // BD TOPO par la Géoplateforme, dans le contour de la commune ; le relevé d'abord, pour y relier les voies citées
      if (!CONTOUR) { const j = await lireService(CO.adresseCommune(commune.insee, true), { signal, delai: 15000 }); if (signal.aborted) return; CONTOUR = j?.contour || null; }
      if (ETAPE === 2) afficherCarte();
      await ARRETES_PRETS;
      if (signal.aborted) return;
      idx = await VW.chargerVoiesCommune(commune, CONTOUR, { signal, releve: RELEVE, collecte: aujourdhui(),
        lire: async (url, sig) => { const d = await lireService(url, { signal: sig }); if (d?.type !== 'FeatureCollection' || !Array.isArray(d.features)) throw new Error('réponse illisible du service'); return d; },
        ceder: () => new Promise(ok => setTimeout(ok)),
        avancement: ({ recus, total }) => { if (signal.aborted) return; CHARGE.avancement = ` ${recus.toLocaleString('fr-FR')} tronçons sur ${total.toLocaleString('fr-FR')}`; rendreEtatDonnees(); etatCarte(); } });
    }
  } catch (e) { idx = null; erreur = e instanceof VW.TropGrande ? `commune trop étendue pour cette page, ${e.message}` : panneDite(e); }
  if (signal.aborted) return;  // une autre commune a été choisie entre-temps
  IDX = idx;
  Object.assign(CHARGE, IDX ? { voies: 'pret' } : { voies: 'echec', erreur_voies: erreur });
  if (CARTE && IDX) CADRER = true;  // carte ouverte avant l'arrivée des voies : recadrée sur celles qui sont choisies
  construireCatalogue();
  if (ETAPE === 2) { rendre2(); afficherCarte(); }
  maj(true);
}
// Relevé des arrêtés publiés : celui du module « Arrêtés de voirie », si la commune y est relevée (Pertuis l'est, son
// index n'est pas lu ; une seule copie depuis le 23/12/2026). Sans relevé, l'état « aucun » le dit : la cohérence n'est pas contrôlée.
async function chargerArretes() {
  const { signal } = CHARGEMENT, commune = COMMUNE;
  CHARGE.arretes = 'en cours'; CHARGE.erreur_arretes = '';
  rendreEtatDonnees();
  let releve = null, etatA = 'pret', erreur = '';
  try {
    let url = `../arretes/donnees/${commune.insee}.json`;
    if (commune.insee !== CO.PERTUIS.insee) {
      const r = await fetch('../arretes/donnees/index.json');
      if (!r.ok) throw new Error(PANNE);
      const d = await r.json();
      if (!Array.isArray(d?.communes)) throw new Error(ILLISIBLE);
      if (!d.communes.some(c => c?.insee === commune.insee)) url = '';
    }
    if (!url) etatA = 'aucun';
    else {
      releve = await lireDonnees(url, 'infrabox-arretes/');
      if (!Array.isArray(releve.arretes)) throw new Error(ILLISIBLE);
    }
  } catch (e) { releve = null; etatA = 'echec'; erreur = panneDite(e); }
  if (signal.aborted) return;
  RELEVE = releve;
  Object.assign(CHARGE, { arretes: etatA, erreur_arretes: erreur });
  construireCatalogue();
  ajouterPointsBAN();
  // n° proposé avant l'arrivée des n° relevés : changé s'il s'avère déjà pris
  if (RELEVE && /^MAQ-/.test(S.numero || '') && RELEVE.arretes.some(a => cleNum(a.numero) === cleNum(S.numero))) S.numero = numeroLibre();
  if (ETAPE === 5) rendre5();
  maj(true);
}
// Catalogue des voies : celles de la BD TOPO, puis celles du relevé qui n'y sont pas reliées (point BAN, ou sans tracé).
function construireCatalogue() {
  const voies = IDX?.voies || {};
  const relies = new Set(Object.entries(voies).flatMap(([k, v]) => [k, ...(v.cles_releve || [])]));
  CATALOGUE = Object.entries(voies).map(([k, v]) => ({ cle: k, nom: M.joliNom(v.nom), origine: 'BD TOPO', classement: v.classement, urbain: v.urbain, cles_releve: v.cles_releve || [], recherche: cleVoie(v.nom) }));
  if (CHARGE.voies !== 'en cours') for (const [k, v] of Object.entries(RELEVE?.voies || {})) if (!relies.has(k))
    CATALOGUE.push({ cle: k, nom: M.joliNom(v.nom), origine: v.geom?.type === 'Point' ? 'relevé (point BAN)' : 'relevé (sans tracé)', classement: v.classement || null, urbain: v.urbain ?? null, cles_releve: [], recherche: cleVoie(v.nom) });
  CATALOGUE.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  $('#noms-voies').innerHTML = CATALOGUE.map(v => `<option value="${esc(v.nom)}">`).join('');
}
// D'où vient une voie : les mots de l'écran (les valeurs, elles, vont dans le projet enregistré : js/projet.mjs, ORIGINES).
const ORIGINES_DITES = { 'BD TOPO': 'carte de l’IGN', 'relevé (point BAN)': 'citée par un arrêté, placée d’après une adresse', 'relevé (sans tracé)': 'citée par un arrêté, pas sur la carte', tracé: 'tracée à la main' };
const origineDite = o => ORIGINES_DITES[o] || o;
// Ligne de la commune (en haut) et indicateur des contrôles (colonne de droite).
function rendreEtatDonnees() {
  const voies = { 'en cours': `voies en cours de chargement${CHARGE.avancement ? ` (${CHARGE.avancement.trim()})` : ''}`, pret: `${Object.keys(IDX?.voies || {}).length} voies sur la carte`, echec: 'voies non chargées (à tracer à la main)' }[CHARGE.voies];
  const arretes = { 'en cours': 'arrêtés existants en cours de chargement', pret: `${RELEVE?.arretes.length} arrêtés publiés relevés le ${M.dateCourte(RELEVE?.releve?.date)}`, echec: 'arrêtés existants non chargés', aucun: 'aucun relevé d’arrêtés publiés' }[CHARGE.arretes];
  $('#commune-pilote').innerHTML = `Commune : <strong>${esc(COMMUNE.nom)}</strong> (${COMMUNE.insee}) — ${esc(arretes)} ; ${esc(voies)}.`;
  $('#etat-arretes').className = `ch-encadre indicateur ${{ pret: 'ch-fait', echec: COMMENCE ? 'ch-bloquant' : 'ch-a-verifier', aucun: COMMENCE ? 'ch-bloquant' : 'ch-a-verifier' }[CHARGE.arretes] || ''}`;
  // L'état est annoncé (région « status ») seulement s'il change.
  const etat = CHARGE.arretes === 'en cours' ? 'Contrôles en attente : chargement des arrêtés existants de la commune… La saisie continue.'
    : CHARGE.arretes === 'echec' ? `Arrêtés existants non chargés (${esc(CHARGE.erreur_arretes)}) : la cohérence avec eux n’est pas contrôlée. <button type="button" id="recharger-arretes">Réessayer</button>`
      : CHARGE.arretes === 'aucun' ? 'Aucun relevé d’arrêtés pour cette commune : la cohérence avec les arrêtés existants n’est pas contrôlée. À vérifier au registre de la commune.'
      : service() ? 'Contrôles du projet prêts.' : `${RELEVE.arretes.length} arrêtés existants chargés : votre projet leur est comparé à chaque saisie.${COMMUNE.insee !== CO.PERTUIS.insee && RELEVE.releve?.perimetre ? ` Périmètre du relevé : ${esc(RELEVE.releve.perimetre)}. Les autres arrêtés de la commune ne sont pas contrôlés.` : ''}`;
  if ($('#etat-arretes-texte').innerHTML !== etat) $('#etat-arretes-texte').innerHTML = etat;
}
$('#etat-arretes').addEventListener('click', ev => { if (ev.target.closest('#recharger-arretes')) chargerArretes(); });
function numeroLibre() { return B.prochainNumero(aujourdhui().slice(0, 4), new Set((RELEVE?.arretes || []).map(a => a.numero))); }
function nouvelle(autorite = null) { return M.nouvelleSaisie(null, { numero: numeroLibre(), autorite }); }
const etat = () => M.estEtat(S);

// Réseau à PR (arrêté de l'État) : référentiel des PR de la BD TOPO, un fichier par département
// (donnees/reseau-pr/<dép>.json, tous les départements où une DIR gère des routes, 18/12/2026) et un index (routes de
// chaque département). L'index se lit au premier arrêté de l'État ; le fichier d'un département quand il est choisi à
// l'étape 2 (les PR se numérotent par département). Le plan se dresse d'après la route, les PR et le sens.
let RESEAU = null, RESEAU_ETAT = 'absent', RESEAU_DEPS = [], RESEAU_INDEX = null, RESEAU_CLE = null;
const RESEAU_LOTS = new Map();  // département → sections | 'en cours' | 'echec'
function chargerReseau() {
  if (RESEAU_ETAT === 'absent') {
    RESEAU_ETAT = 'en cours';
    fetch('donnees/reseau-pr/index.json').then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(d => {
      if (d?.format !== 'infrabox-reseau-pr-index/1' || !d.departements || typeof d.departements !== 'object') throw new Error('fichier inattendu');
      RESEAU_INDEX = d; RESEAU_ETAT = 'pret';
    }).catch(() => { RESEAU_INDEX = null; RESEAU_ETAT = 'echec'; }).finally(() => { if (ETAPE === 2 && etat()) rendreReseau(); maj(true); });
    return;
  }
  if (RESEAU_ETAT !== 'pret') return;
  for (const d of S.exploitation?.departements || []) {
    if (!RESEAU_INDEX.departements[d] || RESEAU_LOTS.has(d)) continue;
    RESEAU_LOTS.set(d, 'en cours');
    fetch(`donnees/reseau-pr/${encodeURIComponent(d)}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(x => {
      if (x?.format !== 'infrabox-reseau-pr/1' || !Array.isArray(x.sections) || !(x.departements || []).includes(d)) throw new Error('fichier inattendu');
      RESEAU_LOTS.set(d, x.sections);
    }).catch(() => RESEAU_LOTS.set(d, 'echec')).finally(() => { RESEAU_CLE = null; if (ETAPE === 2 && etat()) rendrePlanReseau(); maj(true); });
  }
  // Référentiel des départements choisis et chargés (refait seulement quand cette liste change)
  const deps = (S.exploitation?.departements || []).filter(d => Array.isArray(RESEAU_LOTS.get(d)));
  if (deps.join(',') !== RESEAU_CLE) {
    RESEAU_CLE = deps.join(',');
    RESEAU = deps.length ? new RP.Reseau({ sections: deps.flatMap(d => RESEAU_LOTS.get(d)) }) : null;
    RESEAU_DEPS = deps;
  }
}
// Départements où la route saisie est au réseau des DIR (index), pour les proposer quand aucun n'est choisi.
function departementsDeLaRoute(route) {
  const r = RP.normaliserRoute(route);
  return r && RESEAU_INDEX ? Object.entries(RESEAU_INDEX.departements).filter(([, x]) => (x.routes || []).some(y => RP.normaliserRoute(y) === r)).map(([d]) => d) : [];
}
// Le plan de l'arrêté de l'État : { place, svg } ; svg vide si rien n'a pu être placé.
function planEtat() {
  if (!etat() || !RESEAU) return { place: null, svg: '' };
  const place = RP.placerArrete(RESEAU, S.exploitation);
  return { place, svg: place.pret ? RP.planReseauSVG(RESEAU, place) : '' };
}
const planEtatJoint = () => (S.exploitation?.plan_joint === false ? '' : planEtat().svg);

// Routes à grande circulation (18/12/2026) : listes départementales publiées sur data.gouv.fr (Licence Ouverte),
// extraites par outils/routes_grande_circulation.py ; index (~5 Ko) lu au premier arrêté de l'État, puis le lot de chaque
// département de la section, à la demande. Sans lot pour un département, la case reste à cocher à la main.
let RGC_INDEX = null, RGC_INDEX_ETAT = 'absent';
const RGC_LOTS = new Map();
function chargerRGC() {
  if (RGC_INDEX_ETAT === 'absent') {
    RGC_INDEX_ETAT = 'en cours';
    fetch('donnees/rgc/index.json').then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(d => {
      if (d?.format !== 'infrabox-rgc-index/1' || !d.departements || typeof d.departements !== 'object') throw new Error('fichier inattendu');
      RGC_INDEX = d; RGC_INDEX_ETAT = 'pret';
    }).catch(() => { RGC_INDEX = null; RGC_INDEX_ETAT = 'echec'; }).finally(() => { if (ETAPE === 2 && etat()) rendreReseau(); maj(); });
    return;
  }
  if (RGC_INDEX_ETAT !== 'pret') return;
  for (const d of S.exploitation?.departements || []) {
    if (!RGC_INDEX.departements[d] || RGC_LOTS.has(d)) continue;
    RGC_LOTS.set(d, 'en cours');
    fetch(`donnees/rgc/${encodeURIComponent(d)}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(x => {
      const lot = RG.lireLot(x);
      RGC_LOTS.set(d, lot && lot.departement === d ? lot : 'echec');
    }).catch(() => RGC_LOTS.set(d, 'echec')).finally(() => { if (ETAPE === 2 && etat()) rendreReseau(); maj(); });
  }
}
// Statut de chaque route de l'arrêté (clé : la route telle que saisie) ; la section placée par ses PR sert au contrôle.
function statutsRGC() {
  const ex = S.exploitation, out = new Map();
  if (!ex) return out;
  const place = RESEAU ? planEtat().place : null;
  for (const r of ex.routes || []) {
    const k = String(r.route || '').trim();
    if (!k || out.has(k)) continue;
    const geoms = place ? [...place.arrete, ...place.mesures].filter(p => RG.normeRoute(p.route) === RG.normeRoute(k)).map(p => p.geom) : null;
    out.set(k, RG.statutRoute(k, { deps: ex.departements || [], index: RGC_INDEX_ETAT === 'pret' ? RGC_INDEX : null, lots: RGC_LOTS, geoms: geoms?.length ? geoms : null }));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------
// Mise à jour : arrêté construit, contrôles, aperçus, brouillon
// ------------------------------------------------------------------------------------------------------------
const ctxArrete = () => ({ commune: COMMUNE, aujourdhui: aujourdhui(), datesAbroges: new Map((RELEVE?.arretes || []).filter(a => a?.numero).map(a => [a.numero, a.date || a.date_publication])) });
let minuteur = null;
function maj(immediat = false) {
  let statuts = null;
  if (etat()) {
    chargerReseau(); chargerRGC();
    completerEx(S.exploitation);
    CAL.appliquerCalendrier(S);  // lot « ergonomie » : période de l'arrêté calculée d'après les plages
    statuts = statutsRGC();
    S.exploitation.rgc = RG.proposerRGC(S.exploitation, statuts);
  }
  A = S.modele ? M.construireArrete(S, ctxArrete()) : null;
  const garde = garderBrouillon();
  if (etat() && $('#etat-annexe')) {
    const note = garde === 'sans-images' ? 'Images trop lourdes pour le brouillon du navigateur : elles restent dans la page et dans le projet enregistré (.json), pas dans le brouillon.' : '';
    if (note && !ETAT_ANNEXE.includes(note)) { ETAT_ANNEXE = note; $('#etat-annexe').textContent = note; }
  }
  clearTimeout(minuteur);
  const f = () => {
    COMMENCE = !!S.modele || B.brouillonCommence(S, saisieNeuve(S.autorite));
    C = controler(S, A, { releve: RELEVE, voiesIdx: IDX, aujourdhui: aujourdhui(), commune: COMMUNE, etatReleve: CHARGE.arretes,
      reseauPR: RESEAU, etatReseauPR: RESEAU_ETAT, departementsPR: RESEAU_DEPS, arretesReseau: ARRETES_RESEAU, statutsRGC: statuts });
    rendreControles();
    rendreDerives();
    rendreEtatDonnees();
    majCasesRGC();
  };
  if (immediat) f(); else { rendreDerives(true); minuteur = setTimeout(f, 180); }
}

// ------------------------------------------------------------------------------------------------------------
// Choix de la commune : recherche par nom ou code postal (geo.api.gouv.fr), comme dans le module « Arrêtés de voirie »
// ------------------------------------------------------------------------------------------------------------
function etatCommune(t) { const e = $('#etat-commune'); e.textContent = t; e.classList.toggle('cache', !t); }
const champCommune = $('#recherche-commune'), listeCommunes = $('#liste-communes');
let COMMUNES = [], COMMUNE_I = -1, COMMUNE_T = null;
function ouvrirChoixCommune(ouvert) {
  $('#bloc-commune').classList.toggle('cache', !ouvert);
  $('#changer-commune').setAttribute('aria-expanded', String(ouvert));
  if (ouvert) { champCommune.value = ''; montrerCommunes([]); champCommune.focus(); }
}
$('#changer-commune').addEventListener('click', () => { etatCommune(''); ouvrirChoixCommune($('#bloc-commune').classList.contains('cache')); });
function montrerCommunes(l, i = 0) {
  COMMUNES = l; COMMUNE_I = l.length ? i : -1;
  listeCommunes.innerHTML = l.map((c, k) => `<li role="option" id="sc-${k}" aria-selected="${k === COMMUNE_I}"><button type="button" data-k="${k}">${esc(c.fiche.nom)} <span class="petit gris">${esc(c.fiche.departement)} (${esc(c.fiche.code_departement)})${c.cp ? ` · ${esc(c.cp)}` : ''}</span></button></li>`).join('');
  listeCommunes.classList.toggle('cache', !l.length);
  champCommune.setAttribute('aria-expanded', String(!!l.length));
  if (COMMUNE_I >= 0) champCommune.setAttribute('aria-activedescendant', `sc-${COMMUNE_I}`); else champCommune.removeAttribute('aria-activedescendant');
}
function choisirCommune(c) { montrerCommunes([]); ouvrirChoixCommune(false); etatCommune(''); changerCommune(c.fiche); }
champCommune.addEventListener('input', () => {
  clearTimeout(COMMUNE_T);
  const q = champCommune.value.trim(), url = CO.adresseRecherche(q);
  if (!url) { montrerCommunes([]); return; }
  COMMUNE_T = setTimeout(async () => {
    try {
      const l = CO.lireSuggestions(await lireService(url, { delai: 10000, essais: 1 }));
      if (champCommune.value.trim() !== q) return;
      montrerCommunes(l); etatCommune(l.length ? '' : `Aucune commune trouvée pour « ${q} ».`);
    } catch (e) { montrerCommunes([]); etatCommune(`Recherche de commune indisponible (${e.message}) : ${COMMUNE.nom} reste ouverte.`); }
  }, 200);
});
champCommune.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!COMMUNES.length) return; ev.preventDefault(); montrerCommunes(COMMUNES, (COMMUNE_I + (ev.key === 'ArrowDown' ? 1 : -1) + COMMUNES.length) % COMMUNES.length); }
  else if (ev.key === 'Enter') { ev.preventDefault(); if (COMMUNES.length) choisirCommune(COMMUNES[Math.max(0, COMMUNE_I)]); }
  else if (ev.key === 'Escape') { if (COMMUNES.length) montrerCommunes([]); else { ouvrirChoixCommune(false); $('#changer-commune').focus(); } }
});
champCommune.addEventListener('blur', () => setTimeout(() => montrerCommunes([]), 150));
listeCommunes.addEventListener('mousedown', ev => { const b = ev.target.closest('button[data-k]'); if (b) { ev.preventDefault(); choisirCommune(COMMUNES[Number(b.dataset.k)]); } });

// ------------------------------------------------------------------------------------------------------------
// Étapes
// ------------------------------------------------------------------------------------------------------------
function allerA(n) {
  ETAPE = Math.max(1, Math.min(DERNIERE, n));
  for (let k = 1; k <= DERNIERE; k++) document.body.classList.toggle(`etape-${k}`, k === ETAPE);
  $$('.etape').forEach(e => e.classList.toggle('active', Number(e.dataset.etape) === ETAPE));
  $$('#etapes button').forEach(b => b.toggleAttribute('aria-current', false));
  const b = $(`#etapes button[data-etape="${ETAPE}"]`);
  b?.setAttribute('aria-current', 'step');
  $('#precedent').disabled = ETAPE === 1;
  $('#suivant').disabled = ETAPE === DERNIERE;
  rendreEtape();
  if (ETAPE === 2) setTimeout(afficherCarte, 30);
}
// Ligne d'état au-dessus de la carte : chargement des voies (avancement) ou échec, avec « Réessayer ».
function etatCarte() {
  if (etat()) return;
  const e = $('#carte-etat');
  e.classList.toggle('cache', !!IDX);
  const t = IDX ? '' : CHARGE.voies === 'echec'
    ? `Voies de la commune non chargées (${esc(CHARGE.erreur_voies)}). Tracez la voie à la main (« tracer une voie absente ») et nommez-la. <button type="button" class="ch-b2" id="recharger-voies">Réessayer</button>`
    : `Chargement des voies de la commune…${CHARGE.avancement}`;
  if (e.innerHTML !== t) e.innerHTML = t;
}
$('#carte-etat').addEventListener('click', ev => { if (ev.target.closest('#recharger-voies')) { VOIES_PRETES = chargerVoies(); etatCarte(); } });
// La carte de l'étape 2, dès que les voies sont chargées.
function afficherCarte() {
  if (ETAPE !== 2 || etat()) return;
  etatCarte();
  // Sans les voies (chargement en cours ou service muet), la carte s'ouvre sur la commune : le tracé à la main reste possible.
  if (!IDX && CHARGE.voies !== 'echec' && !CONTOUR) return;
  const premiere = !CARTE;
  carte(); CARTE.invalidateSize(); dessinerTroncons(); dessinerSelection();
  const existant = dessinerExistant();
  // À la première ouverture (ou après la reprise d'un projet), cadrer sur les voies choisies ; un arrêté existant
  // montré depuis les contrôles est cadré avec elles.
  const l = [...S.voies, ...(S.deviation || []), ...(parSens() ? S.deviation_retour || [] : [])].flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)).flat();
  const cadre = existant.length ? [...existant, ...l] : (premiere || CADRER) ? l : [];
  if (cadre.length) CARTE.fitBounds(window.L.latLngBounds(cadre.map(p => [p[1], p[0]])), { maxZoom: 17, padding: [30, 30] });
  CADRER = false;
}
$('#etapes').addEventListener('click', ev => { const b = ev.target.closest('button[data-etape]'); if (b) allerA(Number(b.dataset.etape)); });
// « Précédent » / « Suivant » : on arrive en haut de l'étape (sa barre de progression), pas en haut de la page.
const allerEnHautDeLEtape = () => $('#etapes').scrollIntoView({ block: 'start' });
$('#precedent').addEventListener('click', () => { allerA(ETAPE - 1); allerEnHautDeLEtape(); });
$('#suivant').addEventListener('click', () => { allerA(ETAPE + 1); allerEnHautDeLEtape(); });

function rendreEtape() {
  // Encadré « Avant de publier » (décision du 18/12/2026) : recueil des actes de la préfecture pour un arrêté de l'État
  if (!S) return;
  $('#aide-commune').classList.toggle('cache', etat()); $('#aide-etat').classList.toggle('cache', !etat());
  ({ 1: rendre1, 2: rendre2, 3: rendre3, 4: rendre4, 5: rendre5, 6: rendre6 })[ETAPE]();
}
// Ce qui dépend des données sans reconstruire les champs (pour ne pas perdre la saisie en cours).
function rendreDerives(rapide = false) {
  if (!S) return;
  if (ETAPE === 1) rendreDuree1();
  if (ETAPE === 3) { $('#apercu-periode').textContent = S.type === 'temporaire' ? `Période : ${M.periodeTexte(S)}.` : apercuEffet(); rendreFinJours(); majPeriodeCalculee(); }
  if (ETAPE === 4) $('#apercu-article').textContent = !A ? 'Choisissez un modèle à l’étape 1.' : etat() ? (A.articles.find(x => !/^(Dispositions|Description|Champ|Objet)/.test(x.intitule || '')) || A.articles[0]).texte : A.articles[0].texte;
  if (ETAPE === 4) rendreSchemasCommune();
  if (ETAPE === 6 && !rapide) rendre6();
}
const apercuEffet = () => (S.periode.effet === 'date' ? `Prise d’effet le ${M.dateLongue(S.periode.date_effet)}, après publication.` : 'Prise d’effet dès la publication.')
  + ((S.periode.jours || []).length || (S.periode.plages || []).length ? ` Jours et heures : ${M.horairesTexte(S.periode.jours, S.periode.plages)}.` : '');

// 1. Nature, modèle, et « temporaire » (case indépendante du modèle) ------------------------------------------
const naturesDe = () => (etat() ? E.NATURES_ETAT : M.NATURES);
const modelesDe = () => (etat() ? E.MODELES_ETAT : M.MODELES);
function rendre1() {
  // Autorité (17/12/2026) : la commune (arrêté du maire) ou l'État (arrêté du préfet sur une route à PR)
  $('#bloc-autorite').setAttribute('aria-label', 'Autorité qui prend l’arrêté');
  $('#autorites').innerHTML = Object.entries(E.AUTORITES).map(([k, a]) => `<label class="ch-choix"><input type="radio" name="autorite" value="${k}" ${(etat() ? 'etat' : 'commune') === k ? 'checked' : ''}><span class="t">${esc(a.libelle)}</span><span class="d">${esc(a.description)}</span></label>`).join('');
  $('#natures').innerHTML = naturesDe().map(n => `<label class="ch-choix"><input type="radio" name="nature" value="${n.id}" ${S.nature === n.id ? 'checked' : ''}><span class="t">${esc(n.libelle)}</span><span class="d">${esc(n.description)}</span></label>`).join('');
  const mods = modelesDe().filter(m => m.nature === S.nature);
  $('#bloc-modeles').classList.toggle('cache', !mods.length);
  $('#modeles').innerHTML = mods.map(m => `<label class="ch-choix"><input type="radio" name="modele" value="${m.id}" ${S.modele === m.id ? 'checked' : ''}><span class="t">${esc(m.libelle)}</span><span class="d">${esc(m.description)}</span></label>`).join('');
  rendreDistrict();
  rendreDuree1();
}
// Commune : fin non datée (« jusqu'à la fin des travaux »), avec une date butoir conseillée
const finNonDatee = () => !etat() && S.type === 'temporaire' && S.periode.mode === 'evenement';
function libelleFin(champ, m, ouverte) {
  champ.closest('label').firstChild.textContent = `${m?.finSeule ? 'Nouvelle date de fin' : ouverte ? 'Au plus tard le (conseillé)' : 'Fin (obligatoire)'} `;
  champ.required = !ouverte; champ.setAttribute('aria-required', String(!ouverte));
}
const finAuPlusTot = () => (M.dateValide(S.periode.debut) ? S.periode.debut : aujourdhui());
// La case « temporaire », et les dates de début et de fin juste à côté quand elle est cochée.
function rendreDuree1() {
  const temp = S.type === 'temporaire', m = M.modele(S.modele), jours = S.periode.mode === 'jours';
  $('#temporaire').checked = temp;
  // modèles à type imposé (prolonger, abroger) : rien à cocher ; une prorogation ne demande que la nouvelle fin
  const ouverte = finNonDatee();
  $('#temporaire').closest('label').classList.toggle('cache', !!m?.typeFixe);
  $('#debut-1').closest('label').classList.toggle('cache', !!m?.finSeule);
  libelleFin($('#fin-1'), m, ouverte);
  if (m?.typeFixe) $('#etat-type').textContent = m.finSeule ? 'L’arrêté visé garde ses mesures ; seule sa date de fin change.' : 'L’abrogation est définitive : aucune date de fin.';
  else $('#etat-type').textContent = `${temp ? (etat() ? 'Arrêté temporaire : date de fin, ou fin liée à un événement (étape 3).' : ouverte ? 'Arrêté temporaire sans date de fin précise (étape 3) : une date butoir est conseillée.' : 'Arrêté temporaire : date de fin obligatoire, ou « jusqu’à la fin des travaux » (étape 3).') : 'Arrêté permanent (case non cochée).'}${m && !S.type_choisi ? ` Proposé par le modèle « ${m.libelle} », modifiable.` : ''}`;
  $('#dates-1').classList.toggle('cache', !temp || jours);
  $('#jours-1').classList.toggle('cache', !temp || !jours);
  if (temp && !jours) {
    poserValeur($('#debut-1'), S.periode.debut); poserValeur($('#fin-1'), S.periode.fin);
    poserMin($('#debut-1'), aujourdhui()); poserMin($('#fin-1'), finAuPlusTot());
  }
  if (temp && jours) {
    const d = M.joursPrecis(S.periode);
    $('#jours-1').textContent = d.length ? `Jours précis : ${M.listeDatesTexte(d)} (fin : ${M.dateCourte(d[d.length - 1])}). À modifier à l’étape 3.` : 'Jours précis : aucun jour choisi (étape 3).';
  }
}
$('#autorites').addEventListener('change', ev => {
  if (ev.target.name !== 'autorite' || ev.target.value === (etat() ? 'etat' : 'commune')) return;
  S = M.nouvelleSaisie(null, { numero: S.numero, autorite: ev.target.value });
  rendre1(); maj();
});
$('#natures').addEventListener('change', ev => {
  S.nature = ev.target.value;
  const mods = modelesDe().filter(m => m.nature === S.nature);
  if (!mods.some(m => m.id === S.modele)) S = mods.length === 1 ? M.changerModele(S, mods[0].id) : { ...S, modele: null };
  if (!S.modele) S.nature = ev.target.value;
  rendre1(); maj();
});
$('#modeles').addEventListener('change', ev => { S = M.changerModele(S, ev.target.value); rendre1(); maj(); });
// Lot « fond » (22/12/2026), arrêté de l'État : décocher « temporaire » garde le début (date et heure) comme prise
// d'effet, et le recocher le rend ; un contrôle « à vérifier » signale un permanent pour une opération qui a une fin.
$('#temporaire').addEventListener('change', ev => {
  const p = S.periode;
  if (M.modele(S.modele)?.typeFixe) { rendreDuree1(); return; }
  if (etat() && !ev.target.checked && M.dateValide(p.debut)) Object.assign(p, { effet: 'date', date_effet: p.debut, heure_effet: p.heure_debut || '' });
  if (etat() && ev.target.checked && !M.dateValide(p.debut) && p.effet === 'date' && M.dateValide(p.date_effet)) Object.assign(p, { debut: p.date_effet, heure_debut: p.heure_effet || p.heure_debut });
  S.type = ev.target.checked ? 'temporaire' : 'permanent'; S.type_choisi = true; rendreDuree1(); maj();
});
$('#debut-1').addEventListener('input', ev => { S.periode.debut = ev.target.value; poserMin($('#fin-1'), finAuPlusTot()); maj(); });
$('#fin-1').addEventListener('input', ev => { S.periode.fin = ev.target.value; maj(); });

// 2. Voies --------------------------------------------------------------------------------------------------
const AIDES_VOIES = {
  priorite: 'Choisissez ici la voie qui s’arrête ou cède le passage ; la voie prioritaire se dit à l’étape 4.',
  pietons: 'Pour un espace qui n’est pas une voie (plage, parc, place), passez à l’étape 4 et nommez-le.',
  'stat-reserve': 'Plusieurs emplacements ? Passez à l’étape 4 et remplissez la liste annexée : aucune voie n’est alors à choisir ici.',
  prorogation: 'Facultatif : les voies de l’arrêté à prolonger. L’acte peut se contenter de son n° et de sa date.',
  abrogation: 'Facultatif : les voies de l’arrêté à abroger. L’acte peut se contenter de son n° et de sa date.',
  derogation: 'Facultatif : sans voie choisie, la dérogation vaut pour toutes les voies de la commune où l’interdiction s’applique.',
};
function rendre2() {
  const m = M.modele(S.modele);
  $('section[data-etape="2"]').classList.toggle('etat', etat());
  $('#bloc-reseau').classList.toggle('cache', !etat());
  $('#t2-texte').textContent = etat() ? 'Sur quelle route, entre quels PR ?' : 'Sur quelles voies ?';
  if (etat()) { rendreReseau(); return; }
  etatCarte();
  const aide = AIDES_VOIES[m?.id] || '';
  $('#aide-voies').textContent = aide; $('#aide-voies').classList.toggle('cache', !aide);
  const puce = (v, i, cls) => `<li class="puce ${cls}">${esc(M.joliNom(v.nom))}${v.troncons ? ` <span class="petit">(${v.troncons.length} tronçon${v.troncons.length > 1 ? 's' : ''})</span>` : ''}${v.origine && v.origine !== 'BD TOPO' ? ` <span class="petit">· ${esc(origineDite(v.origine))}</span>` : ''}<button type="button" data-retirer="${cls}:${i}" aria-label="Retirer ${esc(M.joliNom(v.nom))}">×</button></li>`;
  $('#voies-choisies').innerHTML = S.voies.length ? S.voies.map((v, i) => puce(v, i, '')).join('') : '<li class="petit gris">Aucune voie choisie.</li>';
  const dev = m?.id === 'trav-barree';
  $('#bloc-deviation').classList.toggle('cache', !dev);
  $('#mode-deviation').classList.toggle('cache', !dev);
  rendreDeviation(dev);
  $$('input[name=portee]').forEach(r => { r.checked = r.value === S.portee; r.disabled = !!m?.portee && r.value !== m.portee; });
  $('#bloc-portion').classList.toggle('cache', S.portee !== 'portion');
  $('#bloc-emplacement').classList.toggle('cache', S.portee !== 'emplacement');
  $('#mode-emplacement').classList.toggle('cache', S.portee !== 'emplacement');
  $('#portion-de').value = S.portion.de || '';
  $('#portion-a').value = S.portion.a || '';
  rendrePortionCarrefours();
  $('#emplacement-repere').value = S.emplacement.repere || '';
  $('#emplacement-etat').textContent = S.emplacement.point ? `Emplacement placé sur la carte (${S.emplacement.point[1].toFixed(5)}, ${S.emplacement.point[0].toFixed(5)}).` : 'Emplacement non placé : choisissez « placer l’emplacement » et cliquez sur la carte.';
  if ((MODE === 'deviation' && !dev) || (MODE === 'retour' && !(dev && parSens())) || (MODE === 'emplacement' && S.portee !== 'emplacement')) choisirMode('voie');
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-retirer]');
  if (!b) return;
  const [cls, i] = b.dataset.retirer.split(':');
  (cls === 'deviation' ? S.deviation : cls === 'retour' ? S.deviation_retour : S.voies).splice(Number(i), 1);
  apresChangementVoies();
});
$('#portees').addEventListener('change', ev => {
  if (ev.target.name !== 'portee') return;
  S.portee = ev.target.value;
  if (S.portee !== 'portion') for (const v of S.voies) if (v.troncons && v.origine === 'BD TOPO') v.troncons = null;
  rendre2(); dessinerSelection(); maj();
});
for (const [id, f] of [['#portion-de', v => { S.portion.de = v; }], ['#portion-a', v => { S.portion.a = v; }], ['#emplacement-repere', v => { S.emplacement.repere = v; }]])
  $(id).addEventListener('input', ev => { f(ev.target.value); maj(); });
$$('input[name=mode-carte]').forEach(r => r.addEventListener('change', () => choisirMode(r.value)));
function choisirMode(m) {
  MODE = m;
  $$('input[name=mode-carte]').forEach(r => { r.checked = r.value === m; });
  $('#bloc-trace').classList.toggle('cache', m !== 'trace');
  if (m !== 'trace') { TRACE = []; dessinerTrace(); }
  if (CARTE) CARTE.getContainer().style.cursor = m === 'trace' || m === 'emplacement' ? 'crosshair' : '';
}

// Recherche d'une voie par son nom
let SUGG = [], SUGG_I = -1;
const champVoie = $('#recherche-voie'), listeVoies = $('#liste-voies');
champVoie.addEventListener('input', () => {
  const q = cleVoie(champVoie.value);
  SUGG = q.length < 2 ? [] : CATALOGUE.filter(v => v.recherche.includes(q) || v.cle.includes(q)).slice(0, 12);
  montrerSugg(0);
});
champVoie.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!SUGG.length) return; ev.preventDefault(); montrerSugg((SUGG_I + (ev.key === 'ArrowDown' ? 1 : -1) + SUGG.length) % SUGG.length); }
  else if (ev.key === 'Enter') { ev.preventDefault(); if (SUGG.length) prendreSugg(SUGG[Math.max(0, SUGG_I)]); }
  else if (ev.key === 'Escape') { SUGG = []; montrerSugg(); }
});
champVoie.addEventListener('blur', () => setTimeout(() => { SUGG = []; montrerSugg(); }, 150));
listeVoies.addEventListener('mousedown', ev => { const b = ev.target.closest('button[data-k]'); if (b) { ev.preventDefault(); prendreSugg(SUGG[Number(b.dataset.k)]); } });
function montrerSugg(i = 0) {
  SUGG_I = SUGG.length ? i : -1;
  listeVoies.innerHTML = SUGG.map((v, k) => `<li role="option" id="sv-${k}" aria-selected="${k === SUGG_I}"><button type="button" data-k="${k}">${esc(v.nom)} <span class="petit gris">${esc([v.origine !== 'BD TOPO' && origineDite(v.origine), v.classement === 'Départementale' && 'départementale'].filter(Boolean).join(' · '))}</span></button></li>`).join('');
  listeVoies.classList.toggle('cache', !SUGG.length);
  champVoie.setAttribute('aria-expanded', String(!!SUGG.length));
  if (SUGG_I >= 0) champVoie.setAttribute('aria-activedescendant', `sv-${SUGG_I}`); else champVoie.removeAttribute('aria-activedescendant');
}
function prendreSugg(v) {
  SUGG = []; montrerSugg(); champVoie.value = '';
  ajouterVoie(v.cle, MODE === 'deviation' || MODE === 'retour' ? MODE : 'voies', null, true);
  const l = LIGNES_DE(v.cle);
  if (l.length && CARTE) CARTE.fitBounds(L.latLngBounds(l.flat().map(p => [p[1], p[0]])), { maxZoom: 17, padding: [30, 30] });
}
const LIGNES_DE = cle => G.lignesDeVoie({ cle }, IDX, RELEVE);

// Fiche d'une voie d'après les référentiels (la même que celle d'un projet repris, js/projet.mjs).
function entreeVoie(cle, troncons = null) {
  return P.ficheVoie(cle, troncons, IDX, RELEVE)
    || { cle, nom: M.joliNom(cle), troncons: null, trace: null, origine: 'relevé (sans tracé)', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'mixte' };
}
function ajouterVoie(cle, liste = 'voies', troncon = null, depuisRecherche = false) {
  const l = liste === 'deviation' ? (S.deviation ||= []) : liste === 'retour' ? (S.deviation_retour ||= []) : S.voies;
  const i = l.findIndex(v => v.cle === cle);
  if (troncon && liste === 'voies') {
    const tous = IDX?.voies[cle]?.troncons || [];
    if (i < 0) l.push(entreeVoie(cle, [troncon]));
    else {
      const v = l[i];
      const cour = new Set(v.troncons || tous);
      if (cour.has(troncon)) cour.delete(troncon); else cour.add(troncon);
      if (!cour.size) l.splice(i, 1);
      else v.troncons = cour.size === tous.length ? null : [...cour];
    }
    const v = l.find(x => x.cle === cle);
    if (v?.troncons && S.voies.length === 1 && S.portee !== 'emplacement') {
      S.portee = 'portion';
      const x = G.voiesCroisees(v.troncons, IDX);
      if (x?.de && !S.portion.de) S.portion.de = M.joliNom(x.de);
      if (x?.a && !S.portion.a) S.portion.a = M.joliNom(x.a);
    }
  } else if (i < 0) l.push(entreeVoie(cle));
  else if (!depuisRecherche) l.splice(i, 1);
  apresChangementVoies();
}
function apresChangementVoies() { reproposerItineraires(); rendre2(); dessinerSelection(); maj(); }

// Déviations (17/12/2026) ------------------------------------------------------------------------------------
// Itinéraire dans l'ordre des voies touchées ; chaque voie de la BD TOPO entière ou « entre deux carrefours ». La partie
// utile est proposée d'elle-même : le plus court chemin dans la voie entre ses deux voisines de l'itinéraire (la voie
// fermée pour la première et la dernière), calculé dans la page sur les tronçons (js/geo.mjs). Choisir un carrefour la
// fixe (entre.auto = false) ; « partie proposée » revient à la proposition. Un itinéraire par sens, en option.
const parSens = () => !!S?.deviation_sens?.deux_sens;
const listeDev = type => (type === 'retour' ? (S.deviation_retour ||= []) : type === 'deviation' ? (S.deviation ||= []) : S.voies);
let PARTIEL = {};  // choix « entre … et … » à moitié faits (un seul carrefour choisi), non enregistrés
const lignesFermees = () => S.voies.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE));
// Nom de la voie fermée la plus proche d'un nœud (bout d'une voie de déviation qui la rejoint).
function fermeeProche(k) {
  const p = k.split(',').map(Number);
  let mieux = null, dmin = Infinity;
  for (const v of S.voies) for (const l of G.lignesDeVoie(v, IDX, RELEVE)) for (const q of l) {
    const d = ((q[0] - p[0]) * Math.cos(p[1] * Math.PI / 180)) ** 2 + (q[1] - p[1]) ** 2;
    if (d < dmin) { dmin = d; mieux = v.nom; }
  }
  return M.joliNom(mieux || '');
}
function reproposerItineraire(l) {
  const ferme = lignesFermees();
  l.forEach((v, i) => {
    if (v.origine !== 'BD TOPO' || v.entre?.auto === false) return;
    const voisin = j => (j < 0 || j >= l.length ? { lignes: ferme, nom: null } : { lignes: LIGNES_DE(l[j].cle), nom: M.joliNom(l[j].nom) });
    const av = voisin(i - 1), ap = voisin(i + 1);
    const p = av.lignes.length && ap.lignes.length ? G.proposerPortion(v.cle, av.lignes, ap.lignes, IDX) : null;
    if (p) { v.troncons = p.troncons; v.entre = { de: av.nom || fermeeProche(p.de), a: ap.nom || fermeeProche(p.a), auto: true }; }
    else { v.troncons = null; delete v.entre; }
  });
}
function reproposerItineraires() {
  if (!IDX || M.modele(S.modele)?.id !== 'trav-barree') return;
  reproposerItineraire(S.deviation || []);
  reproposerItineraire(S.deviation_retour || []);
}
// Carrefours d'une voie pour les listes « entre … et … » : une option par voie croisée (valeur « nœud#nom »).
// idx : les voies de la commune (IDX) ou, pour la déviation de l'État, celles chargées de la BD TOPO (IDX_E).
const CARREFOURS = new WeakMap();
function optionsCarrefours(cle, idx = IDX) {
  if (!CARREFOURS.has(idx)) CARREFOURS.set(idx, new Map());
  const cache = CARREFOURS.get(idx);
  if (cache.has(cle)) return cache.get(cle);
  const cs = G.carrefoursDeVoie(cle, idx);
  const pts = cs.map(c => c.p), cx = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1), cy = pts.reduce((s, p) => s + p[1], 0) / (pts.length || 1);
  const cote = p => { const dx = (p[0] - cx) * Math.cos(cy * Math.PI / 180), dy = p[1] - cy; return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'est' : 'ouest') : (dy > 0 ? 'nord' : 'sud'); };
  const o = cs.flatMap(c => (c.noms.length
    ? c.noms.map(n => ({ valeur: `${c.cle}#${M.joliNom(n)}`, libelle: `${M.joliNom(n)}${c.nombre > 1 ? ` (${c.rang === 1 ? '1er' : `${c.rang}e`} croisement)` : ''}` }))
    : [{ valeur: `${c.cle}#${M.BOUT_DE_VOIE}`, libelle: `bout de la voie, côté ${cote(c.p)}` }]));
  cache.set(cle, o);
  return o;
}
// Valeurs courantes des deux listes d'une voie : bouts de sa portion et noms écrits dans l'acte.
function valeursEntre(cleVoieSaisie, troncons, noms, partiel, idx = IDX) {
  if (partiel) return partiel;
  if (!troncons?.length) return { de: '', a: '' };
  const b = G.boutsDePortion(cleVoieSaisie, troncons, idx);
  if (!b) return { de: '?', a: '?' };
  let { de, a } = b;
  const ici = k => G.nomsAuNoeud(k, cleVoieSaisie, idx).map(M.joliNom);
  // un seul tronçon : orientation d'après les noms
  if (troncons.length === 1 && ((noms.de && !ici(de).includes(noms.de) && ici(a).includes(noms.de)) || (noms.a && ici(de).includes(noms.a) && !ici(a).includes(noms.a)))) [de, a] = [a, de];
  return { de: `${de}#${noms.de || ''}`, a: `${a}#${noms.a || ''}` };
}
function listeEntre(attr, cleVoieSaisie, valeur, libelle, idx = IDX) {
  const o = optionsCarrefours(cleVoieSaisie, idx);
  const plus = valeur && valeur !== '?' && !o.some(x => x.valeur === valeur)
    ? [{ valeur, libelle: valeur.split('#').slice(1).join('#') || 'carrefour choisi' }] : [];
  const opts = [{ valeur: '', libelle: 'toute la voie' }, ...(valeur === '?' ? [{ valeur: '?', libelle: 'tronçons choisis sur la carte' }] : []), ...plus, ...o];
  return `<label>${libelle} <select ${attr} aria-label="${esc(libelle)}">${opts.map(x => `<option value="${esc(x.valeur)}" ${x.valeur === valeur ? 'selected' : ''}>${esc(x.libelle)}</option>`).join('')}</select></label>`;
}
function itemItineraire(type, v, i) {
  const nom = M.joliNom(v.nom), cle = `${type}:${v.cle}`;
  const etat = v.troncons?.length ? (v.entre?.auto ? 'partie proposée' : 'partie choisie') : 'toute la voie';
  const val = valeursEntre(v.cle, v.troncons, { de: v.entre?.de || '', a: v.entre?.a || '' }, PARTIEL[cle]);
  return `<li class="voie-iti ${type}"><div class="voie-iti-tete"><span class="rang" aria-hidden="true">${i + 1}</span><strong>${esc(nom)}</strong>
    <span class="petit etat-portion">${etat}${v.origine !== 'BD TOPO' ? ` · ${esc(origineDite(v.origine))}` : ''}</span>
    <span class="outils-iti">${i > 0 ? `<button type="button" data-monter="${type}:${i}" aria-label="Monter ${esc(nom)} d’un rang">↑</button>` : ''}<button type="button" data-retirer="${type}:${i}" aria-label="Retirer ${esc(nom)}">×</button></span></div>
    ${v.origine === 'BD TOPO' && IDX ? `<div class="entre-carrefours">${listeEntre(`data-entre="${type}:${i}:de"`, v.cle, val.de, 'entre')}${listeEntre(`data-entre="${type}:${i}:a"`, v.cle, val.a, 'et')}${v.entre?.auto === false ? `<button type="button" class="ch-b2" data-proposer="${type}:${i}">partie proposée</button>` : ''}</div>` : ''}</li>`;
}
function rendreDeviation(dev) {
  if (!dev) return;
  const ds = S.deviation_sens || (S.deviation_sens = { deux_sens: false, de: '', a: '' });
  $('#deviation-deux-sens').checked = !!ds.deux_sens;
  $('#bloc-sens').classList.toggle('cache', !ds.deux_sens);
  $('#bloc-retour').classList.toggle('cache', !ds.deux_sens);
  $('#mode-retour').classList.toggle('cache', !ds.deux_sens);
  $('#mode-deviation-libelle').textContent = ds.deux_sens ? 'déviation, premier sens' : 'déviation';
  if (document.activeElement !== $('#sens-de')) $('#sens-de').value = ds.de || '';
  if (document.activeElement !== $('#sens-a')) $('#sens-a').value = ds.a || '';
  rendreTitresSens();
  const vide = t => `<li class="petit gris vide">Choisissez le mode « ${t} » au-dessus de la carte, puis touchez les voies dans l’ordre de l’itinéraire.</li>`;
  $('#voies-deviation').innerHTML = S.deviation.length ? S.deviation.map((v, i) => itemItineraire('deviation', v, i)).join('') : vide(ds.deux_sens ? 'déviation, premier sens' : 'déviation');
  $('#voies-retour').innerHTML = (S.deviation_retour || []).length ? S.deviation_retour.map((v, i) => itemItineraire('retour', v, i)).join('') : vide('déviation, second sens');
}
function rendreTitresSens() {
  const ds = S.deviation_sens;
  $('#titre-itineraire-1').classList.toggle('cache', !ds.deux_sens);
  $('#titre-itineraire-1').textContent = `Premier sens : ${M.sensDeviationTexte(ds.de, ds.a)}`;
  $('#titre-itineraire-2').textContent = `Second sens : ${M.sensDeviationTexte(ds.a, ds.de)}`;
}
const etatDeviation = t => { $('#deviation-etat').textContent = t; };
// Sens proposés : les bornes de la portion fermée, sinon les voies qui aboutissent aux deux bouts de la voie fermée.
function proposerSens() {
  if (S.portee === 'portion' && String(S.portion.de || '').trim() && String(S.portion.a || '').trim()) return { de: S.portion.de.trim(), a: S.portion.a.trim() };
  const ab = IDX ? G.extremites(lignesFermees()) : null;
  if (!ab) return { de: '', a: '' };
  const fermees = new Set(S.voies.map(v => v.cle));
  const nom = p => M.joliNom(G.nomsAuNoeud(G.cleNoeud(p), fermees, IDX)[0] || '');
  return { de: nom(ab.A), a: nom(ab.B) };
}
$('#deviation-deux-sens').addEventListener('change', ev => {
  const ds = S.deviation_sens;
  ds.deux_sens = ev.target.checked;
  if (ds.deux_sens) {
    if (!ds.de.trim() && !ds.a.trim()) Object.assign(ds, proposerSens());
    // second sens prérempli à l'envers du premier : en général il n'en diffère que par quelques voies
    if (!(S.deviation_retour || []).length && S.deviation.length) {
      S.deviation_retour = S.deviation.slice().reverse().map(v => ({ ...structuredClone(v), troncons: v.troncons ? v.troncons.slice().reverse() : null, ...(v.entre ? { entre: { ...v.entre, de: v.entre.a, a: v.entre.de } } : {}) }));
      etatDeviation('Second sens prérempli : le premier itinéraire parcouru à l’envers. Retirez, ajoutez (mode « déviation, second sens ») ou remontez les voies qui diffèrent.');
    } else etatDeviation('');
  } else { etatDeviation(''); if (MODE === 'retour') choisirMode('deviation'); }
  apresChangementVoies();
});
for (const [id, k] of [['#sens-de', 'de'], ['#sens-a', 'a']])
  $(id).addEventListener('input', ev => { S.deviation_sens[k] = ev.target.value; rendreTitresSens(); maj(); });
$('#bloc-deviation').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-monter], button[data-proposer]');
  if (!b) return;
  const [type, i] = (b.dataset.monter || b.dataset.proposer).split(':'), l = listeDev(type), n = Number(i);
  if (b.dataset.monter) { [l[n - 1], l[n]] = [l[n], l[n - 1]]; }
  else { delete l[n].entre; delete PARTIEL[`${type}:${l[n].cle}`]; }
  apresChangementVoies();
});
// Choix d'un carrefour dans une liste « entre … et … » (voie de déviation, ou voie fermée prise en partie).
function choisirEntre(type, i, bout, valeur) {
  const l = listeDev(type), v = l[i];
  if (!v) return;
  const k = `${type}:${v.cle}`;
  const noms = type === 'voies' ? S.portion : { de: v.entre?.de || '', a: v.entre?.a || '' };
  const cour = { ...valeursEntre(v.cle, v.troncons, noms, PARTIEL[k]) };
  cour[bout] = valeur;
  const message = type === 'voies' ? t => { $('#portion-carrefours-etat').textContent = t; } : etatDeviation;
  if (!valeur) {  // « toute la voie »
    delete PARTIEL[k];
    v.troncons = null;
    if (type === 'voies') { S.portee = 'voie'; } else v.entre = { de: '', a: '', auto: false };
    message('');
    apresChangementVoies();
    return;
  }
  if (!cour.de || !cour.a || cour.de === '?' || cour.a === '?') { PARTIEL[k] = { de: cour.de === '?' ? '' : cour.de, a: cour.a === '?' ? '' : cour.a }; message(`${M.joliNom(v.nom)} : choisissez l’autre carrefour.`); return; }
  const [nd, nomDe] = [cour.de.split('#')[0], cour.de.split('#').slice(1).join('#')], [na, nomA] = [cour.a.split('#')[0], cour.a.split('#').slice(1).join('#')];
  const chemin = nd === na ? [] : G.cheminDansVoie(v.cle, nd, na, IDX);
  if (!chemin?.length) { PARTIEL[k] = cour; message(`${M.joliNom(v.nom)} : ${nd === na ? 'les deux carrefours sont au même endroit' : 'ces deux carrefours ne sont pas reliés par la voie elle-même'} ; choisissez-en un autre.`); rendre2(); return; }
  delete PARTIEL[k];
  v.troncons = chemin;
  if (type === 'voies') { S.portee = 'portion'; S.portion.de = nomDe; S.portion.a = nomA; } else v.entre = { de: nomDe, a: nomA, auto: false };
  message('');
  apresChangementVoies();
}
document.addEventListener('change', ev => {
  const sel = ev.target.closest('select[data-entre]');
  if (!sel) return;
  const [type, i, bout] = sel.dataset.entre.split(':');
  choisirEntre(type, Number(i), bout, sel.value);
});
// Voie fermée prise en partie (portée « une portion », une seule voie de la BD TOPO) : les mêmes listes.
function rendrePortionCarrefours() {
  const v = S.voies[0], ok = S.portee === 'portion' && S.voies.length === 1 && v.origine === 'BD TOPO' && !!IDX;
  const e = $('#portion-carrefours');
  e.classList.toggle('cache', !ok);
  if (!ok) { e.innerHTML = ''; return; }
  const val = valeursEntre(v.cle, v.troncons, S.portion, PARTIEL[`voies:${v.cle}`]);
  e.innerHTML = `<p class="petit">Ou sur la voie elle-même : la portion est alors tracée seule sur la carte et le plan.</p>${listeEntre('data-entre="voies:0:de"', v.cle, val.de, 'entre')}${listeEntre('data-entre="voies:0:a"', v.cle, val.a, 'et')}<p class="petit gris" id="portion-carrefours-etat" role="status"></p>`;
}

// La carte
function carte() {
  if (CARTE) return;
  const Lf = window.L;
  // Un seul rendu canvas pour toutes les couches : avec deux canvas, seul celui du dessus recevrait les clics.
  const rendu = Lf.canvas({ tolerance: 6 });
  CARTE = Lf.map('carte', { preferCanvas: true, renderer: rendu });
  CARTE.attributionControl.setPrefix(false);
  const wmts = (couche, fmt = 'image/png') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
  const plan = Lf.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE);
  const ortho = Lf.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
  COUCHES.troncons = Lf.layerGroup().addTo(CARTE);
  COUCHES.rendu = rendu;
  COUCHES.existant = Lf.layerGroup().addTo(CARTE);
  COUCHES.selection = Lf.layerGroup().addTo(CARTE);
  COUCHES.trace = Lf.layerGroup().addTo(CARTE);
  Lf.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }, { 'Voies de la commune': COUCHES.troncons }).addTo(CARTE);
  const e = IDX ? null : VW.empriseDe(VW.polygonesDe(CONTOUR));
  if (IDX) CARTE.fitBounds(Lf.latLngBounds(Object.values(IDX.troncons).flatMap(t => [t.c[0], t.c[t.c.length - 1]]).map(p => [p[1], p[0]])));
  else CARTE.fitBounds(e ? [[e[1], e[0]], [e[3], e[2]]] : [[42.3, -4.8], [51.1, 8.2]]);  // à défaut de contour : la métropole
  dessinerTroncons();
  CARTE.on('click', ev => {
    const p = [Number(ev.latlng.lng.toFixed(6)), Number(ev.latlng.lat.toFixed(6))];
    if (MODE === 'trace') { TRACE.push(p); dessinerTrace(); }
    else if (MODE === 'emplacement') {
      S.emplacement.point = p;
      if (!S.voies.length) { const k = voieLaPlusProche(p); if (k) S.voies.push(entreeVoie(k)); }
      apresChangementVoies();
    }
  });
}
// Les voies de la commune sur la carte ; une grande commune se dessine par lots, pour ne pas figer la page.
const LOT_TRONCONS = 4000;
function dessinerTroncons() {
  if (!CARTE || !IDX || LIGNES.size) return;
  const l = Object.entries(IDX.troncons), carteIci = CARTE;
  const lot = i => {
    if (CARTE !== carteIci) return;
    dessinerLot(l.slice(i, i + LOT_TRONCONS));
    if (i + LOT_TRONCONS < l.length) setTimeout(() => lot(i + LOT_TRONCONS));
    else { ajouterPointsBAN(); if (i) { dessinerSelection(); dessinerExistant(); dessinerTrace(); } }  // au-dessus des voies
  };
  lot(0);
}
function dessinerLot(l0) {
  const Lf = window.L, rendu = COUCHES.rendu;
  for (const [id, t] of l0) {
    const l = Lf.polyline(t.c.map(p => [p[1], p[0]]), { renderer: rendu, color: '#475569', weight: 3, opacity: 0.45 }).addTo(COUCHES.troncons);
    l.bindTooltip(() => esc(M.joliNom(IDX.voies[t.v]?.nom || '')), { sticky: true });
    l.on('click', ev => {
      if (MODE === 'trace' || MODE === 'emplacement') return;  // le clic va à la carte
      Lf.DomEvent.stopPropagation(ev);
      if (MODE === 'deviation' || MODE === 'retour') ajouterVoie(t.v, MODE);
      else ajouterVoie(t.v, 'voies', MODE === 'troncon' ? id : null);
    });
    l.on('mouseover', () => l.setStyle({ opacity: 0.9 }));
    l.on('mouseout', () => l.setStyle({ opacity: 0.45 }));
    LIGNES.set(id, l);
  }
}
// Voies du relevé placées par un point (BAN) : cliquables aussi (une fois la carte ouverte et le relevé chargé).
function ajouterPointsBAN() {
  if (!CARTE || !RELEVE || !IDX || POINTS_BAN) return;
  POINTS_BAN = true;
  const Lf = window.L;
  for (const [k, v] of Object.entries(RELEVE.voies || {})) if (v.geom?.type === 'Point' && !IDX.voies[k]) {
    const m = Lf.circleMarker([v.geom.coordinates[1], v.geom.coordinates[0]], { renderer: COUCHES.rendu, radius: 5, color: '#475569', fillOpacity: 0.4 }).addTo(COUCHES.troncons);
    m.bindTooltip(`${esc(M.joliNom(v.nom))} (placée d’après une adresse, sans tracé)`);
    m.on('click', ev => { if (MODE === 'trace' || MODE === 'emplacement') return; Lf.DomEvent.stopPropagation(ev); ajouterVoie(k, MODE === 'deviation' || MODE === 'retour' ? MODE : 'voies'); });
  }
}
// Un arrêté existant montré depuis les contrôles (« Voir le n° … sur la carte ») : ses voies en rouge pointillé, et
// une ligne sous la carte. Renvoie les points à cadrer.
function dessinerExistant() {
  const x = MONTRE && RELEVE ? RELEVE.arretes.find(a => a.id === MONTRE) : null;
  $('#arrete-montre').classList.toggle('cache', !x);
  if (CARTE) COUCHES.existant.clearLayers();
  if (!x) return [];
  const Lf = window.L, cadre = [], sansTrace = [];
  let premier = null;
  for (const v of x.voies || []) {
    const ls = G.lignesDeVoie({ cle: v.cle }, IDX, RELEVE), p = ls.length ? null : G.pointDeVoie({ cle: v.cle }, RELEVE);
    if (!ls.length && !p) { sansTrace.push(M.joliNom(RELEVE.voies?.[v.cle]?.nom || v.cle)); continue; }
    if (!CARTE) continue;
    for (const l of ls) {
      cadre.push(...l);
      const ligne = Lf.polyline(l.map(q => [q[1], q[0]]), { renderer: COUCHES.rendu, color: '#b91c1c', weight: 6, opacity: 0.85, dashArray: '3 9', interactive: false }).addTo(COUCHES.existant);
      premier ||= ligne;
    }
    if (p) { cadre.push(p); premier ||= Lf.circleMarker([p[1], p[0]], { renderer: COUCHES.rendu, radius: 9, color: '#b91c1c', weight: 3, fillOpacity: 0.2, interactive: false }).addTo(COUCHES.existant); }
  }
  // Étiquette du n° : un nœud texte (jamais du HTML venu des données)
  if (premier) {
    const etiquette = document.createElement('span');
    etiquette.textContent = numeroDit(x);
    premier.bindTooltip(etiquette, { permanent: true, direction: 'top', className: 'etiquette-existant' }).openTooltip();
  }
  const debut = x.debut || x.date, fin = x.fin;
  const quand = x.type === 'permanent' ? `permanent, ${M.dateCourte(x.date || x.date_publication)}` : `${x.type === 'temporaire' ? 'temporaire' : 'type non lu'}, ${fin ? `du ${M.dateCourte(debut)} au ${M.dateCourte(fin)}` : `le ${M.dateCourte(debut)}, date de fin non relevée`}`;
  const voies = (x.voies || []).map(v => M.joliNom(RELEVE.voies?.[v.cle]?.nom || v.cle));
  $('#arrete-montre-texte').textContent = `En rouge pointillé : arrêté ${numeroDit(x)} (${quand}) — ${(x.mesures || []).filter(m => !m.startsWith('(')).join(', ') || 'mesure non lue'} — ${voies.length ? voies.join(', ') : 'aucune voie lue'}.${sansTrace.length ? ` Sans tracé connu : ${sansTrace.join(', ')}.` : ''}`;
  return cadre;
}
$('#masquer-existant').addEventListener('click', () => { MONTRE = null; dessinerExistant(); });
function montrerArrete(id) {
  if (!RELEVE?.arretes.some(a => a.id === id)) return;
  MONTRE = id;
  if (ETAPE === 2) afficherCarte(); else allerA(2);
  $('#carte').scrollIntoView({ block: 'center' });
}
function voieLaPlusProche(p) {
  const kx = Math.cos(p[1] * Math.PI / 180);
  let best = null, dmin = Infinity;
  for (const t of Object.values(IDX?.troncons || {})) for (const q of t.c) {
    const d = ((q[0] - p[0]) * kx) ** 2 + (q[1] - p[1]) ** 2;
    if (d < dmin) { dmin = d; best = t.v; }
  }
  return Math.sqrt(dmin) * 111320 < 60 ? best : null;
}
function dessinerSelection() {
  if (!CARTE) return;
  const Lf = window.L;
  COUCHES.selection.clearLayers();
  const pts = l => l.map(p => [p[1], p[0]]);
  for (const v of S.deviation || []) for (const l of G.lignesDeVoie(v, IDX, RELEVE)) Lf.polyline(pts(l), { color: '#f97316', weight: 6, dashArray: '8 6', interactive: false }).addTo(COUCHES.selection);
  if (parSens()) for (const v of S.deviation_retour || []) for (const l of G.lignesDeVoie(v, IDX, RELEVE)) Lf.polyline(pts(l), { color: '#7c3aed', weight: 5, dashArray: '1 9', lineCap: 'round', interactive: false }).addTo(COUCHES.selection);
  // bouts des portions de voies de déviation (carrefours « entre … et … »)
  for (const v of [...(S.deviation || []), ...(parSens() ? S.deviation_retour || [] : [])]) {
    const b = v.troncons?.length && IDX ? G.boutsDePortion(v.cle, v.troncons, IDX) : null;
    if (b) for (const k of [b.de, b.a]) { const [x, y] = k.split(',').map(Number); Lf.circleMarker([y, x], { radius: 6, color: '#7c2d12', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(COUCHES.selection); }
  }
  const toutes = [];
  for (const v of S.voies) {
    const ls = G.lignesDeVoie(v, IDX, RELEVE);
    toutes.push(...ls);
    for (const l of ls) Lf.polyline(pts(l), { color: '#1d4ed8', weight: 7, opacity: 0.9, interactive: false }).addTo(COUCHES.selection);
    const p = G.pointDeVoie(v, RELEVE);
    if (p && !ls.length) Lf.circleMarker([p[1], p[0]], { radius: 9, color: '#1d4ed8', fillOpacity: 0.6, interactive: false }).addTo(COUCHES.selection);
  }
  if (S.emplacement.point && S.portee === 'emplacement') Lf.circleMarker([S.emplacement.point[1], S.emplacement.point[0]], { radius: 9, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1, interactive: false }).addTo(COUCHES.selection);
  const ab = M.modele(S.modele)?.parametres.includes('sens') ? G.extremites(toutes) : null;
  if (ab) for (const [t, p] of [['A', ab.A], ['B', ab.B]]) Lf.marker([p[1], p[0]], { interactive: false, icon: Lf.divIcon({ className: 'repere-ab', html: t, iconSize: [22, 22] }) }).addTo(COUCHES.selection);
}
function dessinerTrace() {
  if (!CARTE) return;
  COUCHES.trace.clearLayers();
  if (TRACE.length) window.L.polyline(TRACE.map(p => [p[1], p[0]]), { color: '#7c3aed', weight: 5, dashArray: '4 4' }).addTo(COUCHES.trace);
  for (const p of TRACE) window.L.circleMarker([p[1], p[0]], { radius: 4, color: '#7c3aed' }).addTo(COUCHES.trace);
  $('#trace-aide').textContent = TRACE.length ? `${TRACE.length} point(s) posé(s). Nommez la voie puis terminez.` : 'Cliquez sur la carte pour poser les points du tracé.';
}
$('#trace-fin').addEventListener('click', () => {
  const nom = $('#trace-nom').value.trim();
  if (TRACE.length < 2 || !nom) { $('#trace-aide').textContent = 'Il faut au moins deux points et un nom de voie.'; return; }
  const cle = cleVoie(nom) || `trace ${S.voies.length + 1}`;
  S.voies.push({ cle, nom, troncons: null, trace: { type: 'LineString', coordinates: TRACE.slice() }, origine: 'tracé', classement: null, urbain: null, cles_releve: [], sens_bdtopo: 'mixte' });
  $('#trace-nom').value = '';
  choisirMode('voie');
  apresChangementVoies();
});
$('#trace-annuler').addEventListener('click', () => { $('#trace-nom').value = ''; choisirMode('voie'); });

// 3. Période ------------------------------------------------------------------------------------------------
function rendre3() {
  const temp = S.type === 'temporaire', jours = temp && S.periode.mode === 'jours', evt = temp && S.periode.mode === 'evenement';
  // fin liée à un événement : État (lot « fond »), et commune depuis le 23/12/2026, avec une date butoir ; heure d'effet : État
  const m = M.modele(S.modele), ouverte = finNonDatee(), finSeule = !!m?.finSeule;
  $('#choix-evenement').classList.remove('cache');
  $('#choix-evenement').lastChild.textContent = etat() ? ' fin liée à un événement (« jusqu’au retrait des eaux »)' : ' fin non datée (« jusqu’à la fin des travaux »)';
  $('#fin-evenement').placeholder = etat() ? 'au retrait des eaux ; à la fin de l’intervention' : 'à la fin des travaux';
  libelleFin($('#fin'), m, ouverte);
  // prorogation : la nouvelle fin, rien d'autre
  for (const e of [$('#periode-temporaire > .cases'), $('#debut').closest('label'), $('#heure-debut').closest('label'), $('#motif-periode').closest('.formulaire'), $('#motif-periode').closest('.formulaire').nextElementSibling]) e.classList.toggle('cache', finSeule);
  $('#bloc-jours-heures').classList.toggle('cache', !!m?.typeFixe);
  $('#bloc-heure-effet').classList.toggle('cache', !etat());
  $('#bloc-fin').classList.toggle('cache', evt && etat()); $('#bloc-heure-fin').classList.toggle('cache', evt && etat());
  $('#bloc-fin-evenement').classList.toggle('cache', !evt);
  $('#fin-evenement').value = S.periode.fin_evenement || '';
  poserValeur($('#heure-effet'), S.periode.heure_effet);
  $('#rappel-type').textContent = finSeule ? 'La nouvelle date de fin de l’arrêté prolongé ; l’heure est facultative.' : m?.typeFixe ? 'L’abrogation prend effet à la publication, ou à partir d’une date.'
    : ouverte ? 'Arrêté temporaire (étape 1), sans date de fin précise : une date butoir est conseillée.' : temp ? 'Arrêté temporaire (étape 1) : la date de fin est obligatoire.' : 'Arrêté permanent (étape 1 : cochez « temporaire » pour une mesure limitée dans le temps).';
  $('#periode-permanent').classList.toggle('cache', temp);
  $('#periode-temporaire').classList.toggle('cache', !temp);
  $('#periode-continue').classList.toggle('cache', jours);
  $('#periode-jours').classList.toggle('cache', !jours);
  $('#bloc-jours-semaine').classList.toggle('cache', jours);
  $$('input[name=mode-periode]').forEach(r => { r.checked = r.value === (jours ? 'jours' : evt ? 'evenement' : 'continu'); });
  $$('input[name=effet]').forEach(r => { r.checked = r.value === (S.periode.effet || 'publication'); });
  // dates et heures : jamais écrites pendant la frappe (js/champs-date.mjs)
  for (const [id, k] of [['#date-effet', 'date_effet'], ['#debut', 'debut'], ['#fin', 'fin'], ['#heure-debut', 'heure_debut'], ['#heure-fin', 'heure_fin']]) poserValeur($(id), S.periode[k]);
  for (const id of ['#date-effet', '#debut', '#jour-precis']) poserMin($(id), aujourdhui());
  poserMin($('#fin'), finAuPlusTot());
  $('#motif-periode').value = S.periode.motif || '';
  $('#jours').innerHTML = M.JOURS.map(j => `<label><input type="checkbox" value="${j}" ${(S.periode.jours || []).includes(j) ? 'checked' : ''}> ${j}</label>`).join('')
    + '<span class="petit gris">(aucun coché : tous les jours)</span>';
  $('#plages').innerHTML = (S.periode.plages || []).map((p, i) => `<li>de <input type="time" data-plage="${i}" data-bout="de" value="${esc(p.de)}"> à <input type="time" data-plage="${i}" data-bout="a" value="${esc(p.a)}"> <span class="outils"><button type="button" data-retirer-plage="${i}">retirer</button></span></li>`).join('');
  rendreJoursPrecis();
  rendreCalendrier();
  rendreDerives();
}
$('#fin-evenement').addEventListener('input', ev => { S.periode.fin_evenement = ev.target.value; maj(); });
$('#heure-effet').addEventListener('input', ev => { S.periode.heure_effet = ev.target.value; maj(); });
function rendreJoursPrecis() {
  const d = M.joursPrecis(S.periode);
  $('#liste-jours').innerHTML = d.length
    ? d.map(j => `<li class="puce">${esc(M.dateLongue(j, true))}<button type="button" data-retirer-jour="${j}" aria-label="Retirer le ${esc(M.dateLongue(j))}">×</button></li>`).join('')
    : '<li class="petit gris">Aucun jour choisi.</li>';
}
// En jours précis, la fin est le dernier jour : affichée, non saisie.
function rendreFinJours() {
  const d = M.joursPrecis(S.periode);
  $('#fin-jours').textContent = d.length ? `Début : ${M.dateLongue(d[0], true)} ; fin de l’arrêté : ${M.dateLongue(d[d.length - 1], true)} (dernier jour choisi).` : 'Ajoutez au moins un jour : la fin de l’arrêté sera le dernier jour choisi.';
}
$$('input[name=mode-periode]').forEach(r => r.addEventListener('change', () => {
  S.periode.mode = r.value;
  if (r.value === 'jours') S.periode.jours = [];  // les jours de la semaine n'ont pas de sens avec des dates précises
  rendre3(); maj();
}));
function ajouterJour() {
  const v = $('#jour-precis').value;
  if (!M.dateValide(v)) { $('#jour-precis').focus(); return; }
  S.periode.dates = M.joursPrecis({ dates: [...(S.periode.dates || []), v] });
  $('#jour-precis').value = '';
  rendreJoursPrecis(); maj();
}
$('#ajouter-jour').addEventListener('click', ajouterJour);
$('#jour-precis').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ajouterJour(); } });
$('#liste-jours').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-retirer-jour]');
  if (!b) return;
  S.periode.dates = (S.periode.dates || []).filter(d => d !== b.dataset.retirerJour);
  rendreJoursPrecis(); maj();
});
$('#motif-periode').addEventListener('input', ev => { S.periode.motif = ev.target.value; maj(); });
$$('input[name=effet]').forEach(r => r.addEventListener('change', () => { S.periode.effet = r.value; maj(); }));
for (const [id, k] of [['#date-effet', 'date_effet'], ['#debut', 'debut'], ['#fin', 'fin'], ['#heure-debut', 'heure_debut'], ['#heure-fin', 'heure_fin']])
  $(id).addEventListener('input', ev => {
    S.periode[k] = ev.target.value;
    if (k === 'date_effet' && ev.target.value) { S.periode.effet = 'date'; $$('input[name=effet]').forEach(r => { r.checked = r.value === 'date'; }); }
    if (k === 'debut') poserMin($('#fin'), finAuPlusTot());
    maj();
  });
$('#jours').addEventListener('change', () => { S.periode.jours = $$('#jours input:checked').map(x => x.value); maj(); });
$('#plages').addEventListener('input', ev => { const i = ev.target.dataset.plage; if (i !== undefined) { S.periode.plages[Number(i)][ev.target.dataset.bout] = ev.target.value; maj(); } });
$('#plages').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-plage]'); if (b) { S.periode.plages.splice(Number(b.dataset.retirerPlage), 1); rendre3(); maj(); } });
$('#ajouter-plage').addEventListener('click', () => { if ((S.periode.plages ||= []).length < P.LIMITES.plages) S.periode.plages.push({ de: '08:00', a: '12:00' }); rendre3(); maj(); });

// 4. Mesures ------------------------------------------------------------------------------------------------
const LIBELLES = {
  vitesse: 'Vitesse maximale', cotes: 'Côté de la chaussée', duree_min: 'Durée maximale (minutes)', usage: 'Usage de l’emplacement', places: 'Nombre d’emplacements',
  sens: 'Sens autorisé', cycles: 'Double sens cyclable', exceptions: 'Sauf pour', tonnage: 'Poids total autorisé en charge au-delà duquel la voie est interdite (t)',
  gabarit_type: 'Limite', gabarit: 'Valeur (m)', motif_travaux: 'Nature des travaux (sans nom d’entreprise)', regulation: 'Régulation de l’alternat',
  stationnement: 'Stationnement interdit au droit du chantier', intitule: 'Intitulé de la manifestation (sans nom d’organisateur)', fermeture: 'Fermeture à la circulation',
  feries: 'Jours fériés exceptés', disque: 'Rappeler l’obligation du disque de contrôle',
  // modèles du 23/12/2026 (lot « modèles »)
  regime: 'Régime de priorité', voie_prioritaire: 'Voie prioritaire (plusieurs : séparez-les par « ; »)', cede_de: 'Cèdent la priorité : les véhicules venant de', cede_vers: 'et se dirigeant vers',
  neutralisation: 'Partie neutralisée', largeur: 'Largeur maintenue par voie, en m (facultatif)', depassement: 'Dépassement interdit au droit du chantier',
  marche_type: 'Événement', stat_de: 'Stationnement interdit de (si différent de l’étape 3)', stat_a: 'à',
  usage_supprime: 'Emplacement supprimé', depose: 'Dire que le panneau et le marquage sont supprimés aussi',
  espace: 'Espace interdit, s’il n’est pas une voie (facultatif)', cheminement: 'Cheminement des piétons dévié par (facultatif)',
  liste_emplacements: 'Une ligne par emplacement : voie ; repère ; nombre',
  acte_numero: 'N° de l’arrêté visé', acte_date: 'Date de l’arrêté visé', acte_objet: 'Objet de l’arrêté visé (facultatif)', acte_partie: 'Partie abrogée seulement (facultatif)', motif_acte: 'En raison de',
  beneficiaire: 'Bénéficiaire, par sa qualité (sans nom)', interdiction_visee: 'Interdiction à laquelle l’arrêté déroge', vehicules: 'Véhicules autorisés (sans immatriculation)', usage_derogation: 'Seulement pour (facultatif)',
};
const EXEMPLES = {
  voie_prioritaire: 'Ex. : avenue du Moulin', cede_de: 'Ex. : le chemin du Lavoir', cede_vers: 'Ex. : le centre', espace: 'Ex. : la plage du lac', cheminement: 'Ex. : le trottoir opposé',
  acte_numero: 'Ex. : 2026-114', acte_objet: 'Ex. : réglementation de la circulation', acte_partie: 'Ex. : l’article 2', motif_acte: 'Ex. : la prolongation des travaux',
  beneficiaire: 'Ex. : l’entreprise chargée des livraisons', vehicules: 'Ex. : un véhicule de 19 tonnes', usage_derogation: 'Ex. : la livraison des commerces',
  liste_emplacements: 'Rue Haute ; devant l’école ; 2\nPlace du Marché ; au droit du n° 4 ; 1',
};
const OPTIONS = {
  vitesse: M.VITESSES.map(v => [v, `${v} km/h`]), cotes: [['deux', 'des deux côtés'], ['pair', 'côté des numéros pairs'], ['impair', 'côté des numéros impairs']],
  usage: [['livraison', 'livraisons'], ['pmr', 'personnes handicapées'], ['recharge', 'recharge électrique'], ['taxi', 'taxis']],
  gabarit_type: [['hauteur', 'hauteur'], ['largeur', 'largeur']], regulation: [['feux', 'feux tricolores de chantier'], ['piquets', 'piquets K10'], ['priorite', 'panneaux B15 et C18']],
  regime: [['stop', 'stop'], ['cedez', 'cédez-le-passage'], ['giratoire', 'cédez-le-passage à un giratoire'], ['droite', 'priorité à droite'], ['etroit', 'passage étroit (B15 et C18)']],
  neutralisation: [['retrecie', 'chaussée rétrécie'], ['droite', 'voie de droite'], ['gauche', 'voie de gauche'], ['centrale', 'voie centrale'], ['bus', 'couloir de bus']],
  marche_type: [['marche', 'marché'], ['foire', 'foire']],
  usage_supprime: [['pmr', 'personnes handicapées'], ['livraison', 'livraisons'], ['recharge', 'recharge électrique'], ['taxi', 'taxis'], ['ordinaire', 'place ordinaire']],
  interdiction_visee: [['tonnage', 'limitation de tonnage'], ['gabarit', 'limitation de hauteur ou de largeur'], ['circulation', 'interdiction de circuler'], ['stationnement', 'interdiction de stationner']],
};
// Seconde mesure du même arrêté : repliée tant qu'elle est vide ; seulement ce que le modèle ne porte pas déjà.
function blocPlus(m) {
  const l = M.plusPossibles(m), v = { ...M.plusVide(), ...S.mesures_plus };
  if (!l.length) return '';
  const cocher = (k, t) => (l.includes(k) ? `<label class="case"><input type="checkbox" data-plus="${k}" ${v[k] ? 'checked' : ''}> ${t}</label>` : '');
  const choisir = (k, t, o) => (l.includes(k) ? `<label>${t}<select data-plus="${k}">${o.map(([x, n]) => `<option value="${x}" ${String(v[k]) === String(x) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : '');
  return `<details class="options-rares pleine-largeur" ${l.some(k => v[k]) ? 'open' : ''}><summary>Ajouter une autre mesure au même arrêté</summary>
    <p class="petit">Aux mêmes lieux et pendant la même période que la première.</p>
    ${cocher('stationnement', 'Stationnement interdit')}${cocher('depassement', 'Dépassement interdit')}
    ${choisir('vitesse', 'Vitesse limitée', [['', 'non'], ...OPTIONS.vitesse])}${choisir('pietons', 'Piétons', [['', 'aucune mesure'], ['interdite', 'circulation interdite'], ['retrecie', 'cheminement rétréci']])}</details>`;
}
// Champs qui n'ont de sens qu'avec certaines valeurs (« affiche » du modèle) : montrés ou masqués sans refaire l'étape.
function montrerChamps() {
  const m = M.modele(S.modele), p = S.parametres;
  if (m?.affiche) for (const k of m.parametres) $(k === 'exceptions' ? '#parametres [data-exception]' : `#parametres [data-param="${k}"]`)?.closest(k === 'exceptions' ? 'fieldset' : 'label').classList.toggle('cache', !m.affiche(k, p));
  const e = $('#etat-liste');
  if (e) { const l = M.lireEmplacements(p.liste_emplacements); e.textContent = l.lignes.length ? `${l.lignes.length} ligne${l.lignes.length > 1 ? 's' : ''}, ${l.total} emplacement${l.total > 1 ? 's' : ''} : tableau annexé à l’acte.` : 'Liste vide : l’emplacement est celui de l’étape 2.'; }
}
function rendre4() {
  const m = M.modele(S.modele);
  rendreSchemasCommune(true);
  $('#parametres').classList.toggle('sequences-etat', !!m && etat());
  if (!(m && etat())) $('#bloc-tableau').classList.add('cache');
  const devCachee = $('#bloc-deviation-etat').classList.contains('cache');
  $('#bloc-deviation-etat').classList.toggle('cache', !(m && etat()));
  if (devCachee && m && etat()) requestAnimationFrame(montrerCarteE);
  if (m && etat()) {
    rendreTableau();
    rendreSequences();
    // section et PR ont pu changer à l'étape 2 : partie utile, PR et libellé de la déviation recalculés
    if (IDX_E) { reproposerE(dcE().voies); reproposerE(dcE().retour); completerVoiesE(); majLibelleE(); dessinerSelectionE(); }
    rendreDeviationE(); rendreDerives(); return;
  }
  if (!m) { $('#parametres').innerHTML = '<p class="petit">Choisissez d’abord un modèle (étape 1).</p>'; rendreDerives(); return; }
  const p = S.parametres;
  // paramètres rares du modèle et pose de la signalisation : repliés (ouverts s'ils s'écartent de l'habitude)
  const champ = k => {
    const lib = esc(m.libelles?.[k] || LIBELLES[k] || k);
    if (k === 'deviation') return '<p class="petit">Itinéraire de déviation : choisi sur la carte (étape 2).</p>';
    if (OPTIONS[k]) return `<label>${lib}<select data-param="${k}">${[...(m.facultatifs?.includes(k) ? [['', k === 'vitesse' ? 'pas de limitation écrite' : 'non précisée']] : []), ...OPTIONS[k]].map(([v, t]) => `<option value="${esc(v)}" ${String(p[k]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    if (k === 'sens') return `<fieldset><legend>${lib}</legend><div class="cases"><label><input type="radio" name="p-sens" data-param="sens" value="A_TO_B" ${p.sens !== 'B_TO_A' ? 'checked' : ''}> de A vers B</label><label><input type="radio" name="p-sens" data-param="sens" value="B_TO_A" ${p.sens === 'B_TO_A' ? 'checked' : ''}> de B vers A</label></div><p class="petit">A et B sont marqués sur la carte (étape 2) et sur le plan annexé ; avec une portion « entre … et … », le sens se lit de la première voie vers la seconde.</p></fieldset>`;
    if (k === 'liste_emplacements') return `<details class="options-rares pleine-largeur" ${p[k] ? 'open' : ''}><summary>Plusieurs emplacements : liste en annexe</summary><label class="liste-emplacements">${lib}<textarea data-param="${k}" maxlength="${P.LIMITES[k]}" placeholder="${esc(EXEMPLES[k])}">${esc(p[k] || '')}</textarea></label><p class="petit">Trois colonnes copiées d’un tableur conviennent aussi. <span id="etat-liste" aria-live="polite"></span></p></details>`;
    if (k === 'acte_date' || k === 'stat_de' || k === 'stat_a') return `<label>${lib}<input type="${k === 'acte_date' ? 'date' : 'time'}" data-param="${k}" value="${esc(p[k] || '')}"></label>`;
    if (['cycles', 'stationnement', 'fermeture', 'feries', 'disque', 'depassement', 'depose'].includes(k)) return `<label class="case"><input type="checkbox" data-param="${k}" ${p[k] !== false ? 'checked' : ''}> ${lib}</label>`;
    if (k === 'exceptions') return `<fieldset><legend>${lib}</legend><div class="cases">${Object.entries(M.EXCEPTIONS).map(([e, x]) => `<label><input type="checkbox" data-exception="${e}" ${(p.exceptions || []).includes(e) ? 'checked' : ''}> ${esc(x.libelle)}</label>`).join('')}</div></fieldset>`;
    const num = ['duree_min', 'places', 'tonnage', 'gabarit', 'largeur'].includes(k);
    return `<label>${lib}<input type="${num ? 'number' : 'text'}" data-param="${k}" value="${esc(p[k] ?? '')}" ${num ? `step="${k === 'tonnage' ? 0.5 : k === 'gabarit' || k === 'largeur' ? 0.1 : 1}" min="0"` : `maxlength="${P.LIMITES[k] || 200}"`}${EXEMPLES[k] ? ` placeholder="${esc(EXEMPLES[k])}"` : ''}${['voie_prioritaire', 'cede_de', 'cede_vers'].includes(k) ? ' list="noms-voies"' : ''}></label>`;
  };
  const rares = m.rares || [], defaut = M.POSEURS[m.signalisation];
  const ouvert = !!S.signalisation_par || rares.some(k => p[k] !== undefined && p[k] !== m.defauts[k]);
  $('#parametres').innerHTML = (m.parametres.filter(k => !rares.includes(k)).map(champ).join('') || '<p class="petit">Ce modèle n’a pas de paramètre.</p>')
    + blocPlus(m) + `<details class="options-rares" ${ouvert ? 'open' : ''}><summary>Options : ${rares.length ? 'jours fériés, disque, ' : ''}qui pose la signalisation</summary>${rares.map(champ).join('')}
      <label>Signalisation posée par<select data-saisie="signalisation_par"><option value="">${esc(defaut)} (proposé par le modèle)</option>${Object.entries(M.POSEURS).filter(([k]) => k !== m.signalisation).map(([k, t]) => `<option value="${k}" ${S.signalisation_par === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label id="bloc-signalisation-texte" class="${S.signalisation_par === 'autre' ? '' : 'cache'}">Par qui, sans nom de personne<input type="text" data-saisie="signalisation_texte" maxlength="${P.LIMITES.signalisation_texte}" value="${esc(S.signalisation_texte || '')}" placeholder="Ex. : le gestionnaire du réseau d’eau"></label></details>`;
  montrerChamps();
  rendreDerives();
}
$('#parametres').addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.saisie) { S[t.dataset.saisie] = t.value; $('#bloc-signalisation-texte').classList.toggle('cache', S.signalisation_par !== 'autre'); }
  else if (t.dataset.plus) S.mesures_plus = { ...M.plusVide(), ...S.mesures_plus, [t.dataset.plus]: t.type === 'checkbox' ? t.checked : t.dataset.plus === 'vitesse' && t.value ? Number(t.value) : t.value };
  else if (t.dataset.exception) S.parametres.exceptions = $$('#parametres input[data-exception]:checked').map(x => x.dataset.exception);
  else if (t.dataset.param) {
    const k = t.dataset.param;
    S.parametres[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' || k === 'vitesse' ? (t.value === '' ? '' : Number(t.value)) : t.value;
    montrerChamps();
  } else return;
  if (t.dataset.param === 'sens') dessinerSelection();
  maj();
});

// Schémas de signalisation à joindre (23/12/2026, js/bloc-schemas.mjs) : proposés d'après l'arrêté, jamais cochés d'office.
// Commune, étape 4 : le modèle et ses réglages (js/schemas-communes.mjs) ; vitesse et interdiction de dépasser sont celles de l'arrêté.
const BLOC_COMMUNE = blocSchemas($('#bloc-schemas-commune'), '#schemas-commune-choix', {
  familles: SCO.FAMILLES_SCHEMAS,
  svg: id => SCO.svgSchemaCommune(id, SCO.optionsSchemas(S)),
  cle: () => Object.values(SCO.optionsSchemas(S)).join(' '),
  etat: () => ({ proposes: SCO.schemasCommuneProposes(S), joints: SCO.schemasJoints(S) }),
  basculer: (id, coche) => poserSchemas(S, SCO.basculerSchema(S.schemas_joints, id, coche)),
  materiel: () => lienMateriel(SCO.schemasJoints(S), () => SCO.optionsSchemas(S)),
});
// Service routier, étape 5 : les mesures de l'acte (js/schemas-routes.mjs) ; chaque dessin prend celles de la séquence qui le propose.
const BLOC_ROUTE = blocSchemas($('#bloc-etat'), '#schemas-route-choix', {
  familles: SR.FAMILLES_SCHEMAS_ROUTES,
  svg: id => SR.svgSchemaRoute(id, SR.optionsSchemaRoute(id, S.exploitation)),
  cle: id => JSON.stringify(SR.optionsSchemaRoute(id, S.exploitation)),
  // la signalisation dessinée est temporaire : rien n'est proposé pour un arrêté permanent
  etat: () => ({ ...(S.type === 'temporaire' ? SR.propositionsRoute(S.exploitation) : { proposes: [], variantes: [] }), joints: SR.schemasRouteJoints(S.exploitation) }),
  basculer: (id, coche) => poserSchemas(S.exploitation, SR.basculerSchemaRoute(S.exploitation, id, coche)),
  materiel: () => lienMateriel(SR.schemasRouteJoints(S.exploitation), id => SR.optionsSchemaRoute(id, S.exploitation)),
});
// Liste du matériel à charger (modules/materiel/) : schémas joints (trois au plus) et vitesses de l'acte, rien d'autre de l'arrêté
function lienMateriel(ids, options) { return ids.length ? adresseMateriel(ids.slice(0, 3).map(id => blocMateriel(id, options(id))), '../materiel/') : ''; }
function poserSchemas(ou, l) {
  if (!l) return false;
  ou.schemas_joints = l;
  maj();
  return true;
}
function rendreSchemasCommune(force = false) {
  const montre = SCO.accepteSchemas(S);
  $('#bloc-schemas-commune').classList.toggle('cache', !montre);
  if (!montre) return;
  BLOC_COMMUNE.rendre(force);
  if (!force) return;
  $('#schemas-commune-legende').textContent = SCO.legendeSchemasCommune();
  poserValeur($('#schema-guide'), S.schema_guide || '');
}
$('#schema-guide').addEventListener('input', ev => { S.schema_guide = ev.target.value; maj(); });

// 5. Visas, considérants, signataire ----------------------------------------------------------------------------
function rendre5() {
  $('#numero').value = S.numero || '';
  $('#bloc-etat').classList.toggle('cache', !etat());
  rendreProfil();
  if (etat()) rendreEtat5();
  $('#signataire').innerHTML = Object.entries(etat() ? E.SIGNATAIRES_ETAT : M.SIGNATAIRES).map(([k, v]) => `<option value="${k}" ${S.signataire === k ? 'selected' : ''}>${esc(v.formule ? `${v.formule} ${v.fonction}` : v.fonction)}</option>`).join('');
  const vg = M.visasGeneres(S, { commune: COMMUNE });
  if (etat()) { rendreVisasEtat(vg); } else
  $('#visas').innerHTML = vg.map(v => `<li><label><input type="checkbox" data-visa="${v.id}" ${(S.visas.retires || []).includes(v.id) ? '' : 'checked'}> <span class="${(S.visas.retires || []).includes(v.id) ? 'retire' : ''}">${esc(v.texte)}</span></label></li>`).join('')
    + (S.visas.libres || []).map((t, i) => `<li><textarea data-visa-libre="${i}" maxlength="${P.LIMITES.visa}" aria-label="Visa ajouté ${i + 1}">${esc(t)}</textarea><span class="outils"><button type="button" data-retirer-visa="${i}">retirer</button></span></li>`).join('')
    || '<li class="petit">Choisissez un modèle.</li>';
  const cg = M.considerantsGeneres(S);
  $('#considerants').innerHTML = cg.map((t, i) => {
    const retire = (S.considerants.retires || []).includes(i), modifie = S.considerants.modifies?.[i] !== undefined;
    return `<li><textarea data-considerant="${i}" maxlength="${P.LIMITES.considerant}" aria-label="Considérant ${i + 1}" ${retire ? 'disabled' : ''}>${esc(modifie ? S.considerants.modifies[i] : t)}</textarea><span class="outils">
      <button type="button" data-basculer-considerant="${i}">${retire ? 'rétablir' : 'retirer'}</button>${modifie ? `<button type="button" data-modele-considerant="${i}">texte du modèle</button>` : ''}</span></li>`;
  }).join('') + (S.considerants.ajoutes || []).map((t, i) => `<li><textarea data-considerant-ajoute="${i}" maxlength="${P.LIMITES.considerant}" aria-label="Considérant ajouté ${i + 1}">${esc(t)}</textarea><span class="outils"><button type="button" data-retirer-considerant="${i}">retirer</button></span></li>`).join('');
  $('#article-libre').value = S.article_libre || '';
  $('#bloc-tribunal').classList.toggle('cache', etat());
  $('#tribunal').value = S.tribunal || COMMUNE.tribunal || '';
  rendreAbrogeables();
}
// Visas de l'État (lot « fond ») : dans l'ordre de l'acte, chacun modifiable et déplaçable ; visas du modèle décochables,
// visas du district (VISAS_DISTRICT) ajoutés d'un geste à leur place, visas ajoutés retirables.
function rendreVisasEtat(vg) {
  const ex = completerEx(S.exploitation), retires = S.visas.retires || [];
  const l = E.visasOrdonnes(vg, ex.visas_liste, []), genere = new Set(vg.map(v => v.id));
  const manque = E.VISAS_DISTRICT.some(d => !l.some(v => v.id === d.id));
  $('#visas').innerHTML = l.map((v, i) => {
    const off = genere.has(v.id) && retires.includes(v.id);
    return `<li>${genere.has(v.id) ? `<label class="case"><input type="checkbox" data-visa="${esc(v.id)}" ${off ? '' : 'checked'} aria-label="Garder le visa ${i + 1}"></label>` : ''}
      <textarea data-visa-etat="${esc(v.id)}" maxlength="${P.LIMITES.visa}" aria-label="Visa ${i + 1}" ${off ? 'disabled' : ''}>${esc(v.texte)}</textarea>
      <span class="outils">${i ? `<button type="button" data-monter-visa="${i}" aria-label="Monter le visa ${i + 1}">↑</button>` : ''}${i < l.length - 1 ? `<button type="button" data-descendre-visa="${i}" aria-label="Descendre le visa ${i + 1}">↓</button>` : ''}
      ${!genere.has(v.id) ? `<button type="button" data-retirer-visa-etat="${esc(v.id)}">retirer</button>` : !v.modele ? `<button type="button" data-modele-visa="${esc(v.id)}">texte du modèle</button>` : ''}</span></li>`;
  }).join('') + (S.visas.libres || []).map((t, i) => `<li><textarea data-visa-libre="${i}" maxlength="${P.LIMITES.visa}" aria-label="Visa ajouté ${i + 1}">${esc(t)}</textarea><span class="outils"><button type="button" data-retirer-visa="${i}">retirer</button></span></li>`).join('')
    + (manque ? `<li class="boutons-ex"><button type="button" class="ch-b2" data-visas-district>Ajouter les visas du district (décret de 1982, décret de 2010, arrêtés de 2006 et d’organisation)</button></li>` : '');
}
// La liste ordonnée de l'utilisateur, créée au premier geste (ordre du modèle).
function listeVisas() {
  const ex = S.exploitation, vg = M.visasGeneres(S, { commune: COMMUNE });
  if (!Array.isArray(ex.visas_liste)) ex.visas_liste = vg.map(v => ({ id: v.id, texte: '' }));
  // un visa du modèle apparu depuis (autoroute, subdélégation…) prend sa place dans la liste
  const l = E.visasOrdonnes(vg, ex.visas_liste, []);
  ex.visas_liste = l.map(v => ({ id: v.id, texte: v.modele ? '' : v.texte })).slice(0, E.MAX_VISAS_LISTE);
  return ex.visas_liste;
}
$('#visas').addEventListener('input', ev => {
  const id = ev.target.dataset.visaEtat;
  if (id === undefined || !etat()) return;
  const l = listeVisas(), x = l.find(v => v.id === id), g = M.visasGeneres(S, { commune: COMMUNE }).find(v => v.id === id);
  if (x) x.texte = g && ev.target.value.trim() === g.texte ? '' : ev.target.value;
  maj();
});
$('#visas').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b || !etat()) return;
  const d = b.dataset;
  if (d.visasDistrict !== undefined) S.exploitation.visas_liste = E.ajouterVisasDistrict(S.exploitation, M.visasGeneres(S, { commune: COMMUNE }));
  else if (d.monterVisa !== undefined || d.descendreVisa !== undefined) {
    const l = listeVisas(), i = Number(d.monterVisa ?? d.descendreVisa), j = d.monterVisa !== undefined ? i - 1 : i + 1;
    if (l[i] && l[j]) [l[i], l[j]] = [l[j], l[i]];
  } else if (d.retirerVisaEtat !== undefined) { const l = listeVisas(); S.exploitation.visas_liste = l.filter(v => v.id !== d.retirerVisaEtat); }
  else if (d.modeleVisa !== undefined) { const x = listeVisas().find(v => v.id === d.modeleVisa); if (x) x.texte = ''; }
  else return;
  rendre5(); maj();
});
function actesPublies() {
  return evaluer(RELEVE, { aujourdhui: aujourdhui() }).arretes.filter(a => a.voirie !== false);
}
function rendreAbrogeables() {
  if (!RELEVE || etat()) {
    // État (lot « fond ») : formule choisie (abroge, abroge et remplace, annule…), plusieurs n° d'un coup (« ; »)
    $('#abrogeables').innerHTML = etat() ? `<span class="petit gris">Arrêté de l’État : saisissez ci-dessous le ou les n° des arrêtés concernés (séparés par « ; »).</span>
      <label class="large">Formule <select id="abrogation-formule">${Object.entries(E.ABROGATIONS).map(([k, x]) => `<option value="${k}" ${(S.exploitation.abrogation || 'abroge-remplace') === k ? 'selected' : ''}>le présent arrêté ${esc(x.libelle)}</option>`).join('')}</select></label>`
      : `<span class="petit gris">${CHARGE.arretes === 'en cours' ? 'Arrêtés existants en cours de chargement…' : 'Arrêtés existants non chargés : saisissez le n° à abroger ci-dessous.'}</span>`;
    $('#abroges').innerHTML = (S.abroge || []).map(n => `<li class="puce">n° ${esc(n)}<button type="button" data-retirer-abroge="${esc(n)}" aria-label="Ne plus abroger le n° ${esc(n)}">×</button></li>`).join('');
    return;
  }
  const cles = new Set(S.voies.flatMap(v => [v.cle, ...(v.cles_releve || [])]));
  const l = actesPublies().filter(a => a.etat === ETATS.VIVANT && a.type === 'permanent' && (a.voies || []).some(v => cles.has(v.cle)));
  $('#abrogeables').innerHTML = l.length
    ? l.map(a => `<label><input type="checkbox" data-abroge="${esc(a.numero)}" ${(S.abroge || []).map(cleNum).includes(cleNum(a.numero)) ? 'checked' : ''}> ${esc(numeroDit(a))} (${esc(M.dateCourte(a.date || a.date_publication))}) — ${esc((a.mesures || []).join(', ') || 'mesure non lue')}</label>`).join('')
    : '<span class="petit gris">Aucun arrêté permanent en vigueur relevé sur les voies choisies.</span>';
  const libres = (S.abroge || []).filter(n => !l.some(a => cleNum(a.numero) === cleNum(n)));
  $('#abroges').innerHTML = libres.map(n => `<li class="puce">n° ${esc(n)}<button type="button" data-retirer-abroge="${esc(n)}" aria-label="Ne plus abroger le n° ${esc(n)}">×</button></li>`).join('');
}
$('#numero').addEventListener('input', ev => { S.numero = ev.target.value; maj(); });
$('#signataire').addEventListener('change', ev => { S.signataire = ev.target.value; rendre5(); maj(); });
$('#visas').addEventListener('change', ev => {
  const id = ev.target.dataset.visa;
  if (!id) return;
  S.visas.retires = ev.target.checked ? S.visas.retires.filter(x => x !== id) : [...new Set([...S.visas.retires, id])];
  ev.target.nextElementSibling?.classList.toggle('retire', !ev.target.checked);
  maj();
});
$('#visas').addEventListener('input', ev => { const i = ev.target.dataset.visaLibre; if (i !== undefined) { S.visas.libres[Number(i)] = ev.target.value; maj(); } });
$('#visas').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-visa]'); if (b) { S.visas.libres.splice(Number(b.dataset.retirerVisa), 1); rendre5(); maj(); } });
$('#ajouter-visa').addEventListener('click', () => { if (S.visas.libres.length < P.LIMITES.visas_libres) S.visas.libres.push('Vu '); rendre5(); maj(); });
$('#considerants').addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.considerant !== undefined) {
    const i = Number(t.dataset.considerant), g = M.considerantsGeneres(S)[i];
    if (t.value === g) delete S.considerants.modifies[i]; else S.considerants.modifies[i] = t.value;
  } else if (t.dataset.considerantAjoute !== undefined) S.considerants.ajoutes[Number(t.dataset.considerantAjoute)] = t.value;
  else return;
  maj();
});
$('#considerants').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.basculerConsiderant !== undefined) {
    const i = Number(b.dataset.basculerConsiderant);
    S.considerants.retires = S.considerants.retires.includes(i) ? S.considerants.retires.filter(x => x !== i) : [...S.considerants.retires, i];
  } else if (b.dataset.modeleConsiderant !== undefined) delete S.considerants.modifies[Number(b.dataset.modeleConsiderant)];
  else if (b.dataset.retirerConsiderant !== undefined) S.considerants.ajoutes.splice(Number(b.dataset.retirerConsiderant), 1);
  else return;
  rendre5(); maj();
});
$('#ajouter-considerant').addEventListener('click', () => { if (S.considerants.ajoutes.length < P.LIMITES.considerants_ajoutes) S.considerants.ajoutes.push('Considérant que '); rendre5(); maj(); });
// Vide ou inchangé : le tribunal du département de la commune (js/tribunaux.mjs) ; sinon, celui que l'agent a écrit.
$('#tribunal').addEventListener('input', ev => { const v = ev.target.value.trim(); S.tribunal = v === COMMUNE.tribunal ? '' : v; maj(); });
$('#article-libre').addEventListener('input', ev => { S.article_libre = ev.target.value; maj(); });
$('#abrogeables').addEventListener('change', ev => {
  const n = ev.target.dataset.abroge;
  if (!n) return;
  S.abroge = ev.target.checked ? [...new Set([...S.abroge, n])] : S.abroge.filter(x => cleNum(x) !== cleNum(n));
  maj();
});
$('#abroge-libre').addEventListener('keydown', ev => {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  // plusieurs n° d'un coup, séparés par « ; » ou une fin de ligne (lot « fond »)
  for (const n of ev.target.value.split(/[;\n]/).map(x => x.trim()).filter(Boolean))
    if (!S.abroge.map(cleNum).includes(cleNum(n)) && S.abroge.length < P.LIMITES.abroge) S.abroge.push(n.slice(0, P.LIMITES.abroge_numero));
  ev.target.value = '';
  rendreAbrogeables(); maj();
});
$('#abroge-libre').addEventListener('change', ev => ev.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
$('#abrogeables').addEventListener('change', ev => { if (ev.target.id === 'abrogation-formule' && etat()) { S.exploitation.abrogation = ev.target.value; maj(); } });
$('#abroges').addEventListener('click', ev => { const b = ev.target.closest('button[data-retirer-abroge]'); if (b) { S.abroge = S.abroge.filter(x => x !== b.dataset.retirerAbroge); rendreAbrogeables(); maj(); } });

// 6. Aperçu et téléchargement -------------------------------------------------------------------------------
function donneesPlan() {
  const sel = S.voies.flatMap(v => G.lignesDeVoie(v, IDX, RELEVE));
  const ab = M.modele(S.modele)?.parametres.includes('sens') ? G.extremites(sel) : null;
  const ds = parSens() ? S.deviation_sens : null;
  return { selection: sel, deviation: (S.deviation || []).flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)),
    retour: ds ? (S.deviation_retour || []).flatMap(v => G.lignesDeVoie(v, IDX, RELEVE)) : [],
    libelles: ds ? { deviation: `Déviation ${M.sensDeviationTexte(ds.de, ds.a)}`, retour: `Déviation ${M.sensDeviationTexte(ds.a, ds.de)}` } : null,
    point: S.portee === 'emplacement' ? S.emplacement.point : null, A: ab?.A || null, B: ab?.B || null };
}
// ni voie ni point (arrêté visé, dérogation, liste annexée) : pas de plan de situation
const planCommune = () => (etat() || A?.sans_plan ? '' : plan(donneesPlan()));
const plan = d => G.planSVG({ ...d, contexte: IDX, legende: '© IGN — BD TOPO' });
function rendre6() {
  rendreLogos();
  $('#apercu-acte').innerHTML = rendreActe(A, { plan: A ? planCommune() : '', commune: COMMUNE, planEtat: A && etat() ? planEtatJoint() : '', planDeviation: A && etat() ? planDeviationE() : '', logo: logoCourant() });
  const occupe = !!A && occupationPossible(S);
  $('#bloc-occupation').classList.toggle('cache', !occupe);
  $('#liens-occupation').innerHTML = occupe ? Object.entries(OCCUPATIONS).map(([k, l]) => `<a class="ch-b2" target="_blank" rel="noopener" href="${esc(lienOccupation(S, COMMUNE, k))}">${esc(l)}</a>`).join('') : '';
  const n = compter(C);
  $('#bloc-verifie').classList.toggle('cache', !n['à vérifier']);
  $('#verifie').checked = !!S.verifie;
  const ok = !!A && telechargeable(C, S.verifie);
  $('#imprimer').disabled = !ok;
  $('#telecharger-docx').disabled = !ok;
  const msg = !A ? 'Choisissez un modèle (étape 1).'
    : n.bloquant ? `${n.bloquant} point(s) bloquant(s) à corriger avant le PDF et la version modifiable (voir les contrôles).`
      : n['à vérifier'] && !S.verifie ? `${n['à vérifier']} point(s) à vérifier : cochez la case après les avoir lus.` : '';
  $('#etat-telechargement').textContent = msg;
  $('#etat-telechargement').classList.toggle('cache', !msg);
}
$('#verifie').addEventListener('change', ev => { S.verifie = ev.target.checked; garderBrouillon(); rendre6(); });
const pret = () => !!A && telechargeable(C, S.verifie);

// PDF : l'acte seul passe à l'impression du navigateur (« Enregistrer au format PDF ») ; le titre de la page sert de
// nom de fichier proposé.
// Correctif du 17/12/2026 (iPhone) : la mise en page de l'acte n'est plus défaite à « afterprint », qui arrive sur
// Safari iOS avant que le PDF soit fait, mais au premier geste sur la page (js/impression.mjs).
let titrePage = document.title;
let finImpression = null;
$('#imprimer').addEventListener('click', () => {
  if (!pret()) return;
  if (finImpression) finImpression();
  $('#zone-impression').innerHTML = rendreActe(A, { plan: planCommune(), commune: COMMUNE, planEtat: etat() ? planEtatJoint() : '', planDeviation: etat() ? planDeviationE() : '', logo: logoCourant() });
  document.body.classList.add('impression-acte');
  titrePage = document.title;
  document.title = X.nomFichier(A.numero, 'arrete', 'pdf').replace(/\.pdf$/, '');
  window.print();
  finImpression = nettoyerAuRetour(document, () => { finImpression = null; document.body.classList.remove('impression-acte'); $('#zone-impression').innerHTML = ''; document.title = titrePage; });
});

// Plan annexé en PNG pour le .docx (Word lit mal le SVG seul) ; null si le navigateur ne sait pas le convertir :
// l'annexe porte alors la mention « plan joint ».
async function planPNG(svg, largeur = 1280) {
  try {
    const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    const hauteur = Math.round(largeur * (vb ? Number(vb[2]) / Number(vb[1]) : 0.625));
    const url = URL.createObjectURL(new Blob([svg.replace('<svg ', `<svg width="${largeur}" height="${hauteur}" `)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
      const toile = Object.assign(document.createElement('canvas'), { width: largeur, height: hauteur });
      const g = toile.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, largeur, hauteur);
      g.drawImage(img, 0, 0, largeur, hauteur);
      const blob = await new Promise(ok => toile.toBlob(ok, 'image/png'));
      return blob ? { png: new Uint8Array(await blob.arrayBuffer()), largeur, hauteur } : null;
    } finally { URL.revokeObjectURL(url); }
  } catch { return null; }
}
function telecharger(nom, blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('#telecharger-docx').addEventListener('click', async () => {
  if (!pret()) return;
  const b = $('#telecharger-docx');
  b.disabled = true;
  try {
    const image = etat() || A.sans_plan ? null : await planPNG(planCommune());
    // plans du service routier, puis schémas joints, en PNG (tous ou aucun ; sinon l'annexe le dit)
    const pe = etat() ? planEtatJoint() : '', pd = etat() ? planDeviationE() : '';
    const svgs = [...(pe ? [[pe, 1280]] : []), ...(pd ? [[pd, 1280]] : []), ...(contenuActe(A, { commune: COMMUNE }).annexe_schemas?.schemas || []).map(x => [x.svg, 1000])];
    const schemas = svgs.length ? await Promise.all(svgs.map(([svg, l]) => planPNG(svg, l))) : null;
    const octets = docxDeLActe(A, { commune: COMMUNE, plan: image, schemas: schemas && schemas.every(Boolean) ? schemas : null, planEtat: pe, planDeviation: pd, logo: logoCourant(), date: new Date() });
    const nom = X.nomFichier(A.numero, 'arrete', 'docx');
    telecharger(nom, new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  } finally { b.disabled = !pret(); }
});
$('#nouveau').addEventListener('click', () => {
  B.effacerBrouillon(STOCK, cleBrouillon());
  S = nouvelle(S?.autorite);
  TRACE = []; MONTRE = null; EN_ATTENTE = null;
  messageProjet(null);
  allerA(1); dessinerSelection(); dessinerExistant(); maj(true);
});

// Projet en JSON : enregistré à toute étape, repris plus tard (js/projet.mjs) ----------------------------------------
// Message sous la barre du projet : texte échappé, éventuelle liste de raisons, boutons [action, libellé].
const ENCADRE = { orange: 'ch-a-verifier', rouge: 'ch-bloquant', verte: 'ch-fait', bleue: 'ch-conseil' };
function messageProjet(classe, texte = '', raisons = [], boutons = []) {
  const e = $('#etat-projet');
  e.classList.toggle('cache', !classe);
  if (!classe) { e.innerHTML = ''; return; }
  e.className = `ch-encadre ${ENCADRE[classe]} petit`;
  e.innerHTML = esc(texte)
    + (raisons.length ? `<details><summary>Voir le détail technique</summary><ul>${raisons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>` : '')
    + (boutons.length ? `<span class="boutons">${boutons.map(([a, l]) => `<button type="button" class="ch-b2" data-projet="${esc(a)}">${esc(l)}</button>`).join('')}</span>` : '');
}
// Projet d'un arrêté de l'État : la commune notée dans le fichier n'y joue aucun rôle ; il se lit quelle qu'elle soit.
function lireProjetEtat(texte) {
  const r = P.lireProjet(texte, { commune: COMMUNE });
  if (r.ok || !r.autre_commune) return r;
  const x = P.lireProjet(texte, { commune: r.autre_commune });
  return x.ok && x.saisie.autorite !== 'etat' ? r : x;
}
function enregistrerProjet() {
  const texte = P.projetVersJSON(S, { etape: ETAPE, commune: COMMUNE, date: new Date() });
  const nom = X.nomFichier(S.numero, 'projet', 'json');
  telecharger(nom, new Blob([texte], { type: 'application/json' }));
  // Relecture du fichier produit : il doit se reprendre tel quel.
  const r = P.lireProjet(texte, { commune: COMMUNE });
  if (r.ok) messageProjet('verte', `Projet enregistré : « ${nom} » (étape ${ETAPE}). Gardez ce fichier ; pour reprendre la rédaction plus tard : « Reprendre un projet (.json) ».`);
  else messageProjet('orange', `Projet enregistré : « ${nom} », mais sa relecture signale un problème : le fichier ne pourra peut-être pas être repris.`, r.erreurs.length ? r.erreurs : [r.message]);
}
const resume = r => {
  const m = M.modele(r.saisie.modele), n = r.saisie.autorite === 'etat' ? (r.saisie.exploitation?.routes || []).filter(x => x.route).length : r.saisie.voies.length;
  const quand = r.enregistre_le && !Number.isNaN(Date.parse(r.enregistre_le)) ? `, enregistré le ${new Date(r.enregistre_le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : '';
  const quoi = r.saisie.autorite === 'etat' ? 'route' : 'voie';
  return `n° ${r.saisie.numero || '(sans n°)'}, ${m ? `« ${m.libelle} »` : 'modèle non choisi'}, ${r.saisie.type}, ${n} ${quoi}${n > 1 ? 's' : ''}, étape ${r.etape}${quand}`;
};
const projetEnCours = () => !!(S.modele || S.voies.length || (S.deviation || []).length || (S.deviation_retour || []).length);
function appliquerProjet(r) {
  S = r.saisie; EN_ATTENTE = null; TRACE = []; MONTRE = null; CADRER = true;
  choisirMode('voie');
  garderBrouillon();
  allerA(r.etape); dessinerSelection(); dessinerExistant(); maj(true);
  const sansRef = [CHARGE.voies !== 'pret' ? 'voies de la commune non chargées' : '', !['pret', 'aucun'].includes(CHARGE.arretes) ? 'arrêtés existants non chargés' : ''].filter(Boolean);
  messageProjet('verte', `Projet repris : ${resume(r)}. ${r.etape > 1 ? `Reprise à l’étape ${r.etape}. ` : ''}La case « J’ai pris connaissance des points à vérifier » est à recocher.${sansRef.length ? ` (${sansRef.join(', ')} : voies du projet reprises telles quelles, sans revérification.)` : ''}`);
  window.scrollTo({ top: 0 });
}
$('#enregistrer-projet').addEventListener('click', enregistrerProjet);
$('#telecharger-projet').addEventListener('click', enregistrerProjet);
$('#reprendre-projet').addEventListener('click', () => $('#fichier-projet').click());
$('#fichier-projet').addEventListener('change', async ev => {
  const f = ev.target.files?.[0];
  ev.target.value = '';  // le même fichier pourra être rechoisi
  if (!f) return;
  if (!/\.json$/i.test(f.name) && !/json/i.test(f.type)) { messageProjet('rouge', `« ${f.name} » n’est pas un projet enregistré depuis cette page (son nom finit par « .json »). Le projet en cours n’est pas modifié.`); return; }
  if (f.size > P.TAILLE_MAX) { messageProjet('rouge', `Fichier trop gros : ce n’est pas un projet enregistré depuis cette page. Le projet en cours n’est pas modifié.`); return; }
  let texte;
  try { texte = await f.text(); } catch { messageProjet('rouge', 'Lecture du fichier impossible. Le projet en cours n’est pas modifié.'); return; }
  messageProjet('bleue', 'Lecture du projet…');
  let r = service() ? lireProjetEtat(texte) : P.lireProjet(texte, { commune: COMMUNE });
  if (!service() && r.autre_commune) {
    // Projet d'une autre commune : le fichier est d'abord vérifié, puis sa commune est ouverte (le brouillon de la
    // commune quittée reste dans le navigateur) et ses voies chargées.
    const a = r.autre_commune, fiche = CO.ficheCommune(a.insee, a.nom), x = P.lireProjet(texte, { commune: a });
    if (!x.ok || !fiche) { messageProjet('rouge', x.ok ? r.message : x.message, x.ok ? [] : x.erreurs); return; }
    messageProjet('bleue', `Projet de ${fiche.nom} (${fiche.insee}) : ouverture de la commune et chargement de ses voies…`);
    await ouvrirCommune(fiche.insee, fiche);
    messageProjet('bleue', `Projet de ${COMMUNE.nom} (${COMMUNE.insee}) : chargement des voies de la commune…`);
  }
  await ARRETES_PRETS; await VOIES_PRETES;  // les voies du projet sont revérifiées contre celles de la commune (en général déjà chargées)
  if (!service()) r = P.lireProjet(texte, { commune: COMMUNE, idx: IDX, releve: RELEVE });
  if (!r.ok) { messageProjet('rouge', r.message, r.erreurs); return; }
  if (!projetEnCours()) { appliquerProjet(r); return; }
  EN_ATTENTE = r;
  messageProjet('orange', `Projet lu : ${resume(r)}. Il remplacera le projet en cours, qui ne sera pas gardé (enregistrez-le d’abord si besoin).`, [], [['remplacer', 'Remplacer le projet en cours'], ['annuler', 'Annuler']]);
});
$('#etat-projet').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-projet]');
  if (!b) return;
  if (BROUILLON) choisirBrouillon(b.dataset.projet === 'reprendre');
  else if (b.dataset.projet === 'remplacer' && EN_ATTENTE) appliquerProjet(EN_ATTENTE);
  else { EN_ATTENTE = null; messageProjet('bleue', 'Reprise annulée : le projet en cours n’est pas modifié.'); }
});

// Arrêté de l'État sur une route à PR (17/12/2026, js/exploitation.mjs) -------------------------------------------
// Les champs portent data-ex="chemin" dans S.exploitation (« sequences.0.mesures.1.pr_de ») ; un seul écouteur les
// range. Les boutons data-ex-action ajoutent, retirent, dupliquent ou déplacent un élément, puis l'étape est redessinée.
const LX = P.LIMITES;
const champEx = (chemin, valeur, { libelle, type = 'text', max = LX.ex_court, place = '', classe = '' } = {}) =>
  `<label class="${classe}">${esc(libelle)} <input type="${type}" data-ex="${chemin}" value="${esc(valeur ?? '')}" ${['text', 'tel'].includes(type) ? `maxlength="${max}"` : ''} ${type === 'number' ? 'data-nombre step="any" min="0"' : ''} placeholder="${esc(place)}"></label>`;
const listeEx = (chemin, valeur, options, libelle, attr = 'data-ex') => `<label>${esc(libelle)} <select ${attr}="${chemin}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(valeur) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const texteEx = (chemin, valeur, libelle, place = '') => `<label class="large">${esc(libelle)} <textarea data-ex="${chemin}" maxlength="${LX.ex_long}" placeholder="${esc(place)}">${esc(valeur ?? '')}</textarea></label>`;
const boutonEx = (action, libelle, aria = '') => `<button type="button" class="ch-b2" data-ex-action="${esc(action)}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${esc(libelle)}</button>`;
function rendreReseau() {
  const ex = completerEx(S.exploitation);
  const c = E.CADRES[ex.cadre] || E.CADRES.travaux;
  $('#bloc-reseau').innerHTML = `<p class="petit">Arrêté de l’État : la route se désigne par son numéro, ses PR (points de repère, « 12+500 ») et son sens. Un plan de situation est dressé d’après les PR de la carte de l’IGN, pour les routes gérées par une DIR (direction des routes de l’État).</p>
    <h3>Opération</h3><div class="formulaire">
      ${['reglementation', 'modification'].includes(ex.cadre) ? '' : listeEx('cadre', ex.cadre, Object.entries(E.CADRES).filter(([k]) => !['reglementation', 'modification'].includes(k)).map(([k, x]) => [k, x.libelle]), 'Cadre')}
      ${ex.cadre === 'reglementation' ? '' : champEx('objet', ex.objet, { libelle: ex.cadre === 'modification' ? 'Objet de la modification (facultatif, sans nom d’entreprise)' : 'Objet (sans nom d’entreprise)', max: LX.ex_moyen, place: `Ex. : ${c.exemple}`, classe: 'large' })}</div>
    ${service() && !['reglementation', 'modification'].includes(ex.cadre) ? `<p class="apercu-article" id="apercu-objet">${esc(phraseObjet(ex))}</p>` : ''}
    <h3>Département de la section</h3>${rendreDepartements(ex)}
    <h3>Routes</h3><ul class="liste-editable">${ex.routes.map((r, i) => `<li class="formulaire">${champEx(`routes.${i}.route`, r.route, { libelle: 'Route', place: 'A00, N000…' })}
      ${champEx(`routes.${i}.de`, r.de, { libelle: 'Sens 1 : de', place: 'ville ou lieu' })}${champEx(`routes.${i}.vers`, r.vers, { libelle: 'vers', place: 'ville ou lieu' })}
      ${service() ? `${champEx(`routes.${i}.pr_de`, r.pr_de, { libelle: 'Du PR', max: LX.ex_pr, place: '10+000' })}${champEx(`routes.${i}.pr_a`, r.pr_a, { libelle: 'au PR', max: LX.ex_pr, place: '14+500' })}
        ${listeEx(`routes.${i}.sens`, r.sens || 'deux', optionsSens(r.route, r.sens || 'deux', r), 'Sens')}<p class="petit alerte-sens" id="alerte-sens-${i}" role="status">${esc(alerteSensRoute(r))}</p>`
    : ex.routes.length > 1 ? `${champEx(`routes.${i}.pr_de`, r.pr_de, { libelle: 'PR de la route : du', max: LX.ex_pr, place: '(section)' })}${champEx(`routes.${i}.pr_a`, r.pr_a, { libelle: 'au', max: LX.ex_pr, place: '(section)' })}` : ''}
      ${caseRGC(ex, r, i)}
      ${ex.routes.length > 1 ? `<span class="outils">${boutonEx(`retirer:routes.${i}`, 'retirer', `Retirer la route ${r.route}`)}</span>` : ''}</li>`).join('')}</ul>
    ${ex.routes.length < LX.ex_routes ? boutonEx('ajouter-route', 'Ajouter une route') : ''}
    ${service() ? '<h3>Communes traversées</h3><div class="formulaire">' : `<h3>Section</h3>${ex.routes.length > 1 ? '<p class="petit">Plusieurs routes : indiquez les PR de chacune ci-dessus ; la section ci-dessous vaut pour les routes sans PR propres.</p>' : ''}<div class="formulaire">
      ${champEx('pr_de', ex.pr_de, { libelle: 'Du PR', max: LX.ex_pr, place: '10+000' })}${champEx('pr_a', ex.pr_a, { libelle: 'au PR', max: LX.ex_pr, place: '12+500' })}
      ${listeEx('sens', ex.sens, Object.entries(E.SENS), 'Sens')}`}
      ${champEx('communes', ex.communes, { libelle: 'Communes (séparées par des virgules)', max: LX.ex_moyen, classe: 'large' })}</div>
    <p class="apercu-article" id="apercu-lieu">${esc(`Lieu : ${E.lieuEtat(ex)}.`)}</p>
    <div id="plan-reseau"></div>
    <h3>Autres arrêtés du réseau <span class="petit">(facultatif)</span></h3>
    <p class="petit">Chargez les projets (fichiers .json enregistrés depuis cette page) d’autres arrêtés de l’État sur ces routes : les recoupements (même route, PR, sens et période) et les valeurs différentes sont contrôlés. Les fichiers sont lus dans la page seulement, ni envoyés ni gardés.</p>
    <div class="boutons-ex"><button type="button" class="ch-b2" id="choisir-reseau">Charger des projets…</button><input type="file" id="arretes-reseau" accept=".json,application/json" multiple class="cache" aria-label="Projets d’arrêtés du réseau">
      ${ARRETES_RESEAU.length ? `<button type="button" class="ch-b2" id="vider-reseau">Retirer les ${ARRETES_RESEAU.length} projet${ARRETES_RESEAU.length > 1 ? 's' : ''}</button>` : ''}</div>
    <p class="petit" role="status" id="etat-arretes-reseau">${esc(ARRETES_RESEAU_ETAT)}</p>`;
  rendrePlanReseau();
}
// Départements de la section (18/12/2026) : choisissent la liste RGC publiée (et les PR) chargées à la demande.
function rendreDepartements(ex) {
  const deps = ex.departements || [];
  return `<div id="propositions-dep">${propositionsDep(ex)}</div><div class="formulaire departements-ex">${deps.map(d => `<span class="puce-dep">${esc(DP.departementTexte(d))} ${boutonEx(`retirer-dep:${d}`, 'retirer', `Retirer le département ${DP.nomDepartement(d)}`)}</span>`).join('')}
    ${deps.length < DP.MAX_DEPARTEMENTS ? `<label>${deps.length ? 'Autre département' : 'Département'} <select data-ex-dep-ajout><option value="">choisir…</option>${DP.CODES_DEPARTEMENTS.filter(c => !deps.includes(c)).map(c => `<option value="${esc(c)}">${esc(DP.departementTexte(c))}</option>`).join('')}</select></label>` : ''}</div>
    <p class="petit">Les PR se numérotent par département. La liste des routes à grande circulation publiée pour ce département (data.gouv.fr, Licence Ouverte) est chargée s’il y en a une${RGC_INDEX ? ` (${Object.keys(RGC_INDEX.departements).length} départements au ${String(RGC_INDEX.extrait_le || '').split('-').reverse().join('/')})` : ''} ; sinon le classement se déclare à la main.</p>`;
}
function propositionsDep(ex) {
  if ((ex.departements || []).length) return '';
  const l = departementsDeLaRoute(ex.routes?.[0]?.route).slice(0, DP.MAX_DEPARTEMENTS);
  return l.length ? `<div class="boutons-ex"><span class="petit">${esc(String(ex.routes[0].route).trim())} est au réseau des DIR dans :</span>${l.map(d => boutonEx(`ajouter-dep:${d}`, DP.departementTexte(d))).join('')}</div>` : '';
}
function caseRGC(ex, r, i) {
  const k = String(r.route || '').trim();
  const st = k ? statutsRGC().get(k) : null;
  return `<div class="rgc-route large" id="rgc-${i}"><label class="case"><input type="checkbox" data-ex-rgc="${i}" ${k && (ex.rgc || []).includes(k) ? 'checked' : ''}> route à grande circulation${st ? '' : ' (indiquez la route)'}</label>
      ${st ? `<p class="petit statut-rgc statut-${esc(st.statut)}">${esc(RG.texteStatut(st))}${st.sources?.[0]?.page ? ` <a href="${esc(st.sources[0].page)}" target="_blank" rel="noopener">Voir le lot</a>` : ''}</p>` : ''}</div>`;
}
// Après chaque saisie (route, PR, département chargé) : cases et statuts redessinés sans toucher aux autres champs.
function majCasesRGC() {
  if (ETAPE !== 2 || !etat()) return;
  const p = document.getElementById('propositions-dep');
  if (p) { const h = propositionsDep(S.exploitation); if (p.dataset.h !== h) { p.dataset.h = h; p.innerHTML = h; } }
  for (const [i, r] of (S.exploitation.routes || []).entries()) {
    const e = document.getElementById(`rgc-${i}`);
    if (e) { const h = caseRGC(S.exploitation, r, i).replace(/^<div[^>]*>|<\/div>$/g, ''); if (e.innerHTML !== h) e.innerHTML = h; }
  }
}
// Projets d'arrêtés du réseau chargés par l'utilisateur pour le contrôle de cohérence (mémoire de la page seulement).
let ARRETES_RESEAU = [], ARRETES_RESEAU_ETAT = '';
async function chargerArretesReseau(fichiers) {
  let refus = 0, communes = 0;
  for (const f of [...fichiers].slice(0, 50)) {
    const r = lireProjetEtat(await f.text());
    if (!r.ok) refus++;
    else if (r.saisie.autorite !== 'etat') communes++;
    else ARRETES_RESEAU.push({ saisie: r.saisie });
  }
  ARRETES_RESEAU = ARRETES_RESEAU.slice(-50);
  ARRETES_RESEAU_ETAT = `${ARRETES_RESEAU.length} projet${ARRETES_RESEAU.length > 1 ? 's' : ''} d’arrêté du réseau chargé${ARRETES_RESEAU.length > 1 ? 's' : ''}${refus ? ` ; ${refus} fichier${refus > 1 ? 's' : ''} illisible${refus > 1 ? 's' : ''} écarté${refus > 1 ? 's' : ''}` : ''}${communes ? ` ; ${communes} arrêté${communes > 1 ? 's' : ''} communal${communes > 1 ? 'aux' : ''} écarté${communes > 1 ? 's' : ''}` : ''}.`;
  rendreReseau(); maj();
}
document.addEventListener('change', ev => { if (ev.target.id === 'arretes-reseau' && ev.target.files?.length) chargerArretesReseau(ev.target.files); });
document.addEventListener('click', ev => { if (ev.target.id === 'choisir-reseau') $('#arretes-reseau')?.click(); });
document.addEventListener('click', ev => { if (ev.target.id === 'vider-reseau') { ARRETES_RESEAU = []; ARRETES_RESEAU_ETAT = 'Projets du réseau retirés.'; rendreReseau(); maj(); } });
// Aperçu du plan sur le réseau à PR (étape 2), redessiné à chaque saisie de la route, des PR ou du sens.
function rendrePlanReseau() {
  const e = $('#plan-reseau');
  if (!e || !etat()) return;
  const { place, svg } = planEtat();
  const deps = S.exploitation.departements || [], attente = deps.some(d => RESEAU_LOTS.get(d) === 'en cours');
  const sansReseau = deps.filter(d => RESEAU_INDEX && !RESEAU_INDEX.departements[d]);
  const etatTexte = RESEAU_ETAT === 'en cours' || RESEAU_ETAT === 'absent' || attente ? 'Chargement des points de repère (PR) du département…'
    : RESEAU_ETAT === 'echec' || deps.some(d => RESEAU_LOTS.get(d) === 'echec') ? 'Points de repère (PR) non chargés : pas de plan (l’arrêté se rédige sans).'
    : !deps.length ? 'Plan non dressé : choisissez le département de la section (les PR se numérotent par département).'
    : !RESEAU ? `Plan non dressé : aucune route gérée par une DIR dans ${sansReseau.map(DP.departementTexte).join(', ') || 'ce département'} dans nos données (l’arrêté se rédige sans).`
      : !place?.pret ? `Plan non dressé : ${String(place?.notes?.[0] || 'indiquez la route et les PR (forme « 12+500 »)').replace(/\.$/, '')}${RESEAU_DEPS.length ? ` ; routes des DIR chargées : ${RESEAU_DEPS.map(DP.departementTexte).join(', ')}` : ''}.`
        : `Placé d’après les PR de la carte de l’IGN : ${place.arrete.map(p => `${p.route}, PR ${p.de} → ${p.a}, ${RP.CHAUSSEES[p.cote] || `chaussée ${p.cote}`}, ${(p.longueur / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} km`).join(' ; ') || 'mesures seulement'}${place.notes.length ? ` (${place.notes.join(' ')})` : ''}.`;
  e.innerHTML = `<p class="petit" role="status">${esc(etatTexte)}</p>${svg ? `<div class="acte-plan plan-reseau">${svg}</div>
    ${caseEx('plan_joint', S.exploitation.plan_joint !== false, 'Joindre ce plan de situation en annexe de l’arrêté')}` : ''}`;
}
function optionsValeur(chemin, m) {
  const d = E.MESURES[m.type] || E.MESURES.libre;
  if (Array.isArray(d.valeur)) return listeEx(chemin, m.valeur, d.valeur.map(v => [v, v]), 'Valeur');
  if (d.valeur === 'nombre') return `${champEx(chemin, m.valeur, { libelle: d.unite || (m.type === 'vitesse' ? 'km/h' : 'tonnes'), type: 'number' })}${d.poids
    ? listeEx(chemin.replace(/valeur$/, 'poids'), m.poids || '', [['', 'PTAC (défaut)'], ...Object.entries(E.POIDS).filter(([k]) => k !== 'ptac').map(([k, x]) => [k, x.libelle])], 'Poids visé') : ''}`;
  if (d.valeur === 'texte') return champEx(chemin, m.valeur, { libelle: 'Valeur', max: LX.ex_long, place: d.exemple || '' });
  return '';
}
const caseEx = (chemin, coche, libelle) => `<label class="case"><input type="checkbox" data-ex="${chemin}" ${coche ? 'checked' : ''}> ${esc(libelle)}</label>`;
// Champs facultatifs ajoutés depuis (brouillon ou projet plus ancien) : posés à leur valeur neuve avant l'affichage.
function completerEx(ex) {
  for (const [k, v] of Object.entries(E.nouvelleExploitation())) if (!Object.hasOwn(ex, k)) ex[k] = structuredClone(v);
  for (const q of ex.sequences || []) for (const [k, v] of Object.entries(E.nouvelleSequence())) if (!Object.hasOwn(q, k)) q[k] = structuredClone(v);
  // lot « fond » (22/12/2026) : PR par route, poids et cellules des mesures, responsable des intervenants, plusieurs
  // arrêtés modifiés ; signature et références complètes
  for (const r of ex.routes || []) for (const k of ['pr_de', 'pr_a', 'sens']) if (!Object.hasOwn(r, k)) r[k] = '';
  for (const q of ex.sequences || []) for (const m of q.mesures || []) for (const [k, v] of [['poids', ''], ['cellules', []], ['echangeur', ''], ['deviation', '']]) if (!Object.hasOwn(m, k)) m[k] = structuredClone(v);
  for (const i of ex.intervenants || []) for (const k of ['responsable', 'telephone']) if (!Object.hasOwn(i, k)) i[k] = '';
  if (ex.modificatif) { ex.modificatif.autres ||= []; for (const x of ex.modificatif.modifications || []) if (!Object.hasOwn(x, 'cible')) x.cible = 0; }
  ex.signature = { ...E.nouvelleSignature(), ...(ex.signature || {}) };
  ex.references = { ...E.nouvellesReferences(), ...(ex.references || {}) };
  return ex;
}
function rendreSequences() {
  const ex = completerEx(S.exploitation);
  const routes = ex.routes.map(r => r.route).filter(Boolean);
  const types = Object.entries(E.MESURES).map(([k, x]) => [k, x.libelle]);
  const tab = vueTableau();
  const plages = ex.plages || [];
  $('#parametres').innerHTML = `${ex.cadre === 'modification' ? `${rendreModificatif(ex)}<h3>Mesures à PR <span class="petit">(facultatif : s’il y en a, elles forment l’article « Réglementation »)</span></h3>` : ''}${tab ? '' : `<p class="petit">Une séquence = une route, un sens, une période (celle de l’arrêté si vide) et ses mesures. Pour des phases, donnez-leur un titre (« Phase 1 ») et leurs dates ; « copie pour l’autre sens » reprend les mesures en inversant le sens et les PR.</p>
    ${ex.sequences.map((q, i) => `<fieldset class="sequence"><legend>Séquence ${i + 1}</legend><div class="formulaire">
      ${champEx(`sequences.${i}.titre`, q.titre, { libelle: 'Titre ou phase (facultatif)', place: 'Phase 1' })}
      ${listeEx(`sequences.${i}.route`, q.route || routes[0] || '', (routes.length ? routes : ['']).map(r => [r, r || '(route à indiquer, étape 2)']), 'Route')}
      ${listeEx(`sequences.${i}.sens`, q.sens, optionsSens(q.route, q.sens), 'Sens')}
      ${plages.length || q.plage ? listeEx(`sequences.${i}.plage`, q.plage || '', [['', '(dates ci-contre ou période de l’arrêté)'], ...plages.map(p => [p.id, CAL.plageResume(p)])], 'Plage du calendrier') : ''}
      ${champEx(`sequences.${i}.debut`, q.debut, { libelle: 'Du', type: 'date' })}${champEx(`sequences.${i}.heure_debut`, q.heure_debut, { libelle: 'à', type: 'time' })}
      ${champEx(`sequences.${i}.fin`, q.fin, { libelle: 'au', type: 'date' })}${champEx(`sequences.${i}.heure_fin`, q.heure_fin, { libelle: 'à', type: 'time' })}
      ${champEx(`sequences.${i}.nuit_de`, q.nuit_de, { libelle: 'Chaque jour ou nuit, de', type: 'time' })}${champEx(`sequences.${i}.nuit_a`, q.nuit_a, { libelle: 'à', type: 'time' })}</div>
      <fieldset class="jours-sequence"><legend class="petit">Jours de la semaine (aucun coché : tous)</legend><div class="cases">${M.JOURS.map(j => `<label><input type="checkbox" data-ex-jour="${i}" value="${j}" ${(q.jours || []).includes(j) ? 'checked' : ''}> ${j.slice(0, 3)}.</label>`).join('')}
        <label><input type="checkbox" data-ex="sequences.${i}.hors_feries" ${q.hors_feries ? 'checked' : ''}> hors jours fériés</label></div></fieldset>
      <ol class="mesures-ex">${q.mesures.map((m, j) => `<li class="formulaire">${listeEx(`sequences.${i}.mesures.${j}.type`, m.type, types, 'Mesure', 'data-ex-type')}
        ${champEx(`sequences.${i}.mesures.${j}.pr_de`, m.pr_de, { libelle: 'PR', max: LX.ex_pr, place: '10+000' })}${champEx(`sequences.${i}.mesures.${j}.pr_a`, m.pr_a, { libelle: 'au PR', max: LX.ex_pr, place: '(facultatif)' })}
        ${optionsValeur(`sequences.${i}.mesures.${j}.valeur`, m)}
        ${champEx(`sequences.${i}.mesures.${j}.precision`, m.precision, { libelle: m.type === 'libre' ? 'Texte de la mesure' : 'Précision (facultatif)', max: LX.ex_long, classe: 'large' })}
        ${q.tableau ? (q.colonnes || []).map((c, k) => c.source === 'libre' ? k : -1).filter(k => k >= 0).map((k, n) => `<label>${esc(String(q.colonnes[k].titre || '').trim() || `Colonne ${k + 1}`)} <input type="text" data-ex-cellule="${i}.${j}.${n}" value="${esc((m.cellules || [])[n] ?? '')}" maxlength="${LX.ex_moyen}"></label>`).join('') : ''}
        <span class="outils">${j ? boutonEx(`monter:sequences.${i}.mesures.${j}`, '↑', `Monter la mesure ${j + 1}`) : ''}${boutonEx(`retirer:sequences.${i}.mesures.${j}`, '×', `Retirer la mesure ${j + 1}`)}</span></li>`).join('')}</ol>
      ${caseEx(`sequences.${i}.tableau`, q.tableau, 'Présenter ces mesures en tableau dans l’acte (liste de bretelles, de sections…)')}
      ${q.tableau ? rendreColonnes(q, i) : ''}
      <div class="boutons-ex">${q.mesures.length < LX.ex_mesures ? boutonEx(`ajouter-mesure:${i}`, 'Ajouter une mesure') : ''}
        ${ex.sequences.length < LX.ex_sequences ? `${boutonEx(`dupliquer:${i}`, 'Dupliquer')}${boutonEx(`autre-sens:${i}`, 'Copie pour l’autre sens')}` : ''}
        ${i ? boutonEx(`monter:sequences.${i}`, '↑ Monter', `Monter la séquence ${i + 1}`) : ''}${ex.sequences.length > 1 ? boutonEx(`retirer:sequences.${i}`, 'Retirer la séquence') : ''}</div></fieldset>`).join('')}
    ${ex.sequences.length < LX.ex_sequences ? boutonEx('ajouter-sequence', 'Ajouter une séquence') : ''}`}
    ${ex.cadre === 'reglementation' && ex.sequences.length < LX.ex_sequences ? `<div class="boutons-ex"><span class="petit">Blocs types du règlement (formules à adapter) :</span>${[...E.RUBRIQUES_REGLEMENT, ...E.BLOCS_TYPES].map(b => boutonEx(`bloc-type:${b.id}`, `+ ${b.libelle}`)).join('')}</div>` : ''}
    ${ex.cadre === 'convoi' ? rendreProcedure(ex) : ''}
    ${S.type === 'temporaire' ? rendreReport(ex) : ''}
    <h3>Information des usagers <span class="petit">(facultatif)</span></h3><div class="formulaire">
    ${texteEx('information', ex.information, 'Information des usagers', 'Ex. : l’information des usagers est assurée par panneaux à messages variables.')}</div>`;
  // la déviation (texte et tracé) a son bloc fixe, sous les séquences (#bloc-deviation-etat, 18/12/2026)
}
// Colonnes du tableau d'une séquence (lot « fond ») : vides, les colonnes proposées (« Mesure | PR | Précision ») ;
// sinon celles de l'utilisateur, chacune d'une source (texte de la mesure, PR, valeur, précision, texte saisi).
function rendreColonnes(q, i) {
  const sources = Object.entries(E.SOURCES_COLONNE);
  return `<fieldset class="colonnes-ex"><legend class="petit">Colonnes du tableau ${q.colonnes.length ? '' : '(proposées : Mesure, PR, Précision)'}</legend>
    <ol class="mesures-ex">${q.colonnes.map((c, k) => `<li class="formulaire">${champEx(`sequences.${i}.colonnes.${k}.titre`, c.titre, { libelle: 'Titre', place: E.SOURCES_COLONNE[c.source] })}
      ${listeEx(`sequences.${i}.colonnes.${k}.source`, c.source, sources, 'Contenu')}
      <span class="outils">${k ? boutonEx(`monter:sequences.${i}.colonnes.${k}`, '↑', `Monter la colonne ${k + 1}`) : ''}${boutonEx(`retirer:sequences.${i}.colonnes.${k}`, '×', `Retirer la colonne ${k + 1}`)}</span></li>`).join('')}</ol>
    <div class="boutons-ex">${q.colonnes.length < E.MAX_COLONNES ? boutonEx(`ajouter-colonne:${i}`, q.colonnes.length ? 'Ajouter une colonne' : 'Définir les colonnes') : ''}</div></fieldset>`;
}
// Arrêté modificatif (18/12/2026) : l'arrêté modifié, puis les modifications (une par article de l'acte), dans l'ordre.
function rendreModificatif(ex) {
  ex.modificatif ||= E.nouveauModificatif();
  const m = ex.modificatif, ops = Object.entries(E.OPERATIONS).map(([k, x]) => [k, x.libelle]);
  return `<h3>Arrêté modifié</h3><div class="formulaire">
      ${champEx('modificatif.autorite', m.autorite, { libelle: 'Nature', place: 'préfectoral' })}${champEx('modificatif.numero', m.numero, { libelle: 'N° (facultatif)' })}
      ${champEx('modificatif.date', m.date, { libelle: 'Du', type: 'date' })}
      ${champEx('modificatif.objet', m.objet, { libelle: 'Portant (objet de l’arrêté modifié)', max: LX.ex_moyen, classe: 'large', place: 'réglementation de la circulation sur la route nationale 000' })}</div>
    ${(m.autres || []).map((x, k) => `<h4>Arrêté modifié n° ${k + 2}</h4><div class="formulaire">
      ${champEx(`modificatif.autres.${k}.autorite`, x.autorite, { libelle: 'Nature', place: 'préfectoral' })}${champEx(`modificatif.autres.${k}.numero`, x.numero, { libelle: 'N° (facultatif)' })}
      ${champEx(`modificatif.autres.${k}.date`, x.date, { libelle: 'Du', type: 'date' })}
      ${champEx(`modificatif.autres.${k}.objet`, x.objet, { libelle: 'Portant (facultatif)', max: LX.ex_moyen, classe: 'large' })}
      <span class="outils">${boutonEx(`retirer-modifie:${k}`, 'retirer', `Retirer l’arrêté modifié n° ${k + 2}`)}</span></div>`).join('')}
    <div class="boutons-ex">${E.arretesModifies(m).length < E.MAX_ARRETES_MODIFIES ? boutonEx('ajouter-modifie', 'Ajouter un arrêté modifié') : ''}</div>
    <h3>Modifications</h3>
    <ol class="mesures-ex">${m.modifications.map((x, i) => `<li class="formulaire">${listeEx(`modificatif.modifications.${i}.operation`, x.operation, ops, 'Opération')}
      ${(m.autres || []).length ? listeEx(`modificatif.modifications.${i}.cible`, x.cible || 0, E.arretesModifies(m).map((y, k) => [k, `${k + 1}. ${String(y.numero || '').trim() ? `n° ${y.numero}` : 'arrêté'}${M.dateValide(y.date) ? ` du ${M.dateCourte(y.date)}` : ''}`]), 'De l’arrêté') : ''}
      ${champEx(`modificatif.modifications.${i}.article`, x.article, { libelle: 'Article n°', max: 20, place: '3' })}
      ${E.OPERATIONS[x.operation]?.ancien ? champEx(`modificatif.modifications.${i}.ancien`, x.ancien, { libelle: 'Mots remplacés', max: LX.ex_long, classe: 'large' }) : ''}
      ${E.OPERATIONS[x.operation]?.texte ? `<label class="large">${x.operation === 'mots' ? 'Mots nouveaux' : 'Texte nouveau'} <textarea data-ex="modificatif.modifications.${i}.texte" maxlength="${LX.ex_long}">${esc(x.texte)}</textarea></label>` : ''}
      <p class="apercu-article large">${esc(E.modificationTexte(m, x))}</p>
      <span class="outils">${i ? boutonEx(`monter:modificatif.modifications.${i}`, '↑', `Monter la modification ${i + 1}`) : ''}${boutonEx(`retirer:modificatif.modifications.${i}`, '×', `Retirer la modification ${i + 1}`)}</span></li>`).join('')}</ol>
    <div class="boutons-ex">${m.modifications.length < E.MAX_MODIFICATIONS ? boutonEx('ajouter-modif', 'Ajouter une modification') : ''}</div>`;
}
// Convoi exceptionnel : étapes de la procédure de passage (types, valeur, précision), dans l'ordre.
function rendreProcedure(ex) {
  const types = Object.entries(E.ETAPES_CONVOI).map(([k, x]) => [k, x.libelle]);
  const valeur = (e, i) => {
    const d = E.ETAPES_CONVOI[e.type] || E.ETAPES_CONVOI.libre;
    if (Array.isArray(d.valeur)) return listeEx(`procedure.${i}.valeur`, e.valeur, d.valeur.map(v => [v, v]), 'Valeur');
    if (d.valeur === 'nombre') return champEx(`procedure.${i}.valeur`, e.valeur, { libelle: d.unite, type: 'number' });
    return '';
  };
  return `<h3>Procédure de passage du convoi</h3>
    <ol class="mesures-ex">${ex.procedure.map((e, i) => `<li class="formulaire">${listeEx(`procedure.${i}.type`, e.type, types, 'Étape', 'data-ex-etape')}${valeur(e, i)}
      ${champEx(`procedure.${i}.precision`, e.precision, { libelle: e.type === 'libre' ? 'Texte de l’étape' : 'Précision (facultatif)', max: LX.ex_moyen, classe: 'large' })}
      <span class="outils">${i ? boutonEx(`monter:procedure.${i}`, '↑', `Monter l’étape ${i + 1}`) : ''}${boutonEx(`retirer:procedure.${i}`, '×', `Retirer l’étape ${i + 1}`)}</span></li>`).join('')}</ol>
    <div class="boutons-ex">${ex.procedure.length < E.MAX_ETAPES_CONVOI ? boutonEx('ajouter-etape', 'Ajouter une étape') : ''}${boutonEx('etapes-types', ex.procedure.length ? 'Remettre les étapes types' : 'Étapes types')}</div>`;
}
// Réglage facultatif ou déjà rempli : replié derrière son titre, pour que « Suivant » arrive plus vite. Il reste ouvert s'il l'a
// été (l'étape se redessine à chaque ajout) ou s'il porte une saisie.
const OUVERTS = new Set();
const plie = (cle, titre, ouvert, contenu) => `<details class="schemas-ex" data-plie="${cle}" ${ouvert || OUVERTS.has(cle) ? 'open' : ''}><summary>${titre}</summary>${contenu}</details>`;
document.addEventListener('toggle', ev => { const k = ev.target.dataset?.plie; if (k) OUVERTS[ev.target.open ? 'add' : 'delete'](k); }, true);
// Visa de la demande d'une personne morale nommée (exception, 18/12/2026) : déclaration, raison sociale, forme, date.
function rendreDemande(ex) {
  const d = ex.demande;
  return plie('demande', 'Visa de la demande d’une personne morale <span class="petit">(facultatif)</span>', d.personne_morale || d.raison_sociale || d.date, `
    <p class="petit">Seule exception à la règle « aucun nom » : la raison sociale d’une <strong>personne morale</strong> (société, association, établissement public), dans ce visa seulement. Jamais une personne physique ni un entrepreneur individuel : laissez alors le champ vide.</p>
    <label class="case"><input type="checkbox" data-ex="demande.personne_morale" ${d.personne_morale ? 'checked' : ''}> Le demandeur est une personne morale</label>
    <div class="formulaire">${champEx('demande.raison_sociale', d.raison_sociale, { libelle: 'Raison sociale (telle que déclarée)', max: LX.ex_court, classe: 'large' })}
      ${listeEx('demande.forme', d.forme, [['', '(non indiquée)'], ...Object.entries(E.FORMES_PM).map(([k, v]) => [k, `${v}${k.length <= 5 && k !== 'EP' ? ` (${k})` : ''}`])], 'Forme juridique (facultatif)')}
      ${champEx('demande.date', d.date, { libelle: 'Date de la demande (facultatif)', type: 'date' })}</div>
    <p class="apercu-article" id="apercu-demande">${esc(E.visaDemande(d))}</p>`);
}
// Report en cas d'intempéries (arrêté temporaire) : case, date limite, aléas de chantier, qui décide.
function rendreReport(ex) {
  const r = ex.report;
  return `<fieldset class="schemas-ex"><legend>Report en cas d’intempéries <span class="petit">(facultatif)</span></legend>
    <label class="case"><input type="checkbox" data-ex="report.actif" ${r.actif ? 'checked' : ''}> Permettre le report de l’opération en cas de conditions météorologiques défavorables</label>
    ${r.actif ? `<div class="formulaire">${champEx('report.jusqu_au', r.jusqu_au, { libelle: 'Report possible jusqu’au', type: 'date' })}
      ${champEx('report.decision', r.decision, { libelle: 'Décidé par (service ; vide : le service gestionnaire)', max: LX.ex_moyen, classe: 'large' })}</div>
    <label class="case"><input type="checkbox" data-ex="report.aleas" ${r.aleas ? 'checked' : ''}> Aussi en cas d’aléa de chantier</label>` : ''}</fieldset>`;
}
function rendreEtat5() {
  const ex = completerEx(S.exploitation);
  const roles = Object.entries(E.ROLES).map(([k, r]) => [k, r.libelle]);
  const lignes = (k, libelle) => `<label class="large">${esc(libelle)} <textarea data-ex-lignes="diffusion.${k}" maxlength="${LX.ex_diffusion * (LX.ex_moyen + 1)}" rows="5">${esc((ex.diffusion?.[k] || []).join('\n'))}</textarea></label>`;
  $('#bloc-etat').innerHTML = `<h3>En-tête et autorité</h3><div class="formulaire">
      ${champEx('service', ex.service, { libelle: 'Service (en-tête)', max: LX.ex_long, classe: 'large' })}
      ${champEx('prefet', ex.prefet, { libelle: 'Autorité', max: LX.ex_moyen, classe: 'large', place: 'Le préfet de …,' })}
      ${champEx('proposition', ex.proposition, { libelle: 'Sur proposition', max: LX.ex_moyen, place: 'du directeur interdépartemental des routes' })}
      ${champEx('fait_a', ex.fait_a, { libelle: 'Fait à' })}
      ${champEx('tribunal', ex.tribunal, { libelle: 'Recours devant le', max: LX.ex_moyen })}
      ${champEx('dossier', ex.dossier, { libelle: 'Dossier ou demande visé (facultatif)', max: LX.ex_moyen, classe: 'large', place: 'le dossier d’exploitation sous chantier n° … du …' })}</div>
    ${rendreSignature(ex)}
    ${rendreDemande(ex)}
    <label class="case"><input type="checkbox" data-ex="crs" ${ex.crs ? 'checked' : ''}> Considérant : police de l’autoroute exercée par la compagnie républicaine de sécurité autoroutière</label>
    <h3>Intervenants <span class="petit">(organismes, services ou entreprises ; le responsable se nomme dans son champ)</span></h3>
    <ul class="liste-editable">${ex.intervenants.map((x, i) => `<li class="formulaire">${listeEx(`intervenants.${i}.role`, x.role, roles, 'Rôle')}
      ${champEx(`intervenants.${i}.denomination`, x.denomination, { libelle: 'Dénomination (raison sociale permise)', max: LX.ex_moyen })}${champEx(`intervenants.${i}.coordonnees`, x.coordonnees, { libelle: 'Coordonnées du service (facultatif)', max: LX.ex_moyen })}
      ${champEx(`intervenants.${i}.responsable`, x.responsable, { libelle: 'Responsable ou interlocuteur (facultatif)', max: LX.ex_court })}${champEx(`intervenants.${i}.telephone`, x.telephone, { libelle: 'Téléphone (facultatif)', max: 30, type: 'tel' })}
      <span class="outils">${boutonEx(`retirer:intervenants.${i}`, 'retirer', `Retirer l’intervenant ${i + 1}`)}</span></li>`).join('')}</ul>
    ${ex.intervenants.length < LX.ex_intervenants ? boutonEx('ajouter-intervenant', 'Ajouter un intervenant') : ''}
    ${caseEx('tableaux_intervenants', ex.tableaux_intervenants, 'Présenter les intervenants en tableau dans l’acte (dénomination, coordonnées)')}
    <h3>Signalisation</h3><div class="formulaire">
      ${champEx('signalisation', ex.signalisation, { libelle: 'Posée et entretenue par', max: LX.ex_moyen, classe: 'large', place: 'le centre d’exploitation, l’entreprise chargée de la signalisation…' })}
      ${champEx('schemas', ex.schemas, { libelle: 'Schémas (facultatif)', max: LX.ex_moyen, place: 'CF 00, F000' })}
      ${champEx('guide', ex.guide, { libelle: 'du', max: LX.ex_moyen })}
      ${listeEx('gamme', ex.gamme, [['', '(gamme non précisée)'], ...Object.entries(E.GAMMES).map(([k, v]) => [k, v.replace(/^la /, '')])], 'Gamme des panneaux')}
      ${listeEx('classe', ex.classe, [['', '(classe non précisée)'], ...Object.entries(E.CLASSES)], 'Rétroréflexion')}
      <label>Article « Signalisation » <select data-ex-signal><option value="" ${ex.signalisation_article === null ? 'selected' : ''}>selon l’opération</option><option value="oui" ${ex.signalisation_article === true ? 'selected' : ''}>toujours</option><option value="non" ${ex.signalisation_article === false ? 'selected' : ''}>jamais</option></select></label></div>
    ${cadreSchemas()}
    ${rendreAnnexes(ex)}
    <label class="case"><input type="checkbox" data-ex="responsabilite" ${ex.responsabilite ? 'checked' : ''}> Article « Responsabilité » (prise d’effet à la pose, responsabilité de l’intervenant)</label>
    <label class="case"><input type="checkbox" data-ex="formulaire" ${ex.formulaire ? 'checked' : ''}> Gabarit court : l’acte en cinq articles (objet et période, mesures, signalisation, recours, exécution), mêmes textes regroupés</label>
    ${plie('diffusion', 'Diffusion <span class="petit">(déjà remplie, modifiable ; une fonction par ligne, sans nom de personne)</span>', false, `<div class="formulaire">
      ${lignes('execution', 'Pour exécution')}${lignes('information', 'Pour information (les maires des communes indiquées s’y ajoutent)')}</div>`)}
    ${rendreTitres(ex)}`;
  BLOC_ROUTE.rendre(true);
}
// Signature (lot « fond ») : fonction libre, accord, formule « par délégation » ou « par subdélégation », respectée
// dans le bloc de signature et les visas ; références des arrêtés visés (remplacent les mentions « [à compléter] »).
function rendreSignature(ex) {
  const g = ex.signature, r = ex.references, sig = E.signataireEtat(S);
  return `<fieldset class="schemas-ex" id="signature-ex"><legend>Signature</legend><div class="formulaire">
      ${champEx('signature.fonction', g.fonction, { libelle: 'Fonction (texte libre, facultatif)', max: LX.ex_moyen, classe: 'large', place: E.SIGNATAIRES_ETAT[S.signataire]?.fonction || '' })}
      ${listeEx('signature.genre', g.genre, [['', 'Le …'], ['f', 'La … (féminin)']], 'Accord')}
      ${listeEx('signature.formule', g.formule, [['', '(selon le signataire)'], ...Object.entries(E.FORMULES).map(([k, x]) => [k, x.libelle])], 'Formule')}</div>
    <p class="apercu-article" id="apercu-signature">${esc([sig.formule, sig.fonction].filter(Boolean).join(' '))}</p></fieldset>
    <fieldset class="schemas-ex"><legend>Références des arrêtés visés <span class="petit">(remplacent les mentions « [à compléter] »)</span></legend><div class="formulaire">
      ${champEx('references.departement', r.departement, { libelle: 'Département, avec son article', max: LX.ex_moyen, place: 'du Département-Fictif' })}
      ${champEx('references.nomination', r.nomination, { libelle: 'Décret de nomination du préfet : date', max: LX.ex_moyen, place: '1er janvier 2026' })}
      ${champEx('references.reseau', r.reseau, { libelle: 'Arrêté confiant l’exploitation : n° et date', max: LX.ex_moyen, place: 'n° 0000-00 du 1er janvier 2026' })}
      ${champEx('references.delegation', r.delegation, { libelle: 'Délégation de signature : n° et date', max: LX.ex_moyen, place: 'n° 0000-00 du …' })}
      ${champEx('references.subdelegation', r.subdelegation, { libelle: 'Subdélégation : n° et date', max: LX.ex_moyen, place: 'n° 0000-00 du …' })}
      ${champEx('references.organisation', r.organisation, { libelle: 'Organisation de la DIR : n° et date', max: LX.ex_moyen, place: 'n° 0000-00 du …' })}</div></fieldset>`;
}
// Images jointes (lot « fond ») : schéma de signalisation, plan de balisage, extrait du dossier d'exploitation ;
// réduites dans le navigateur, gardées dans la saisie, jamais envoyées. Place : après un article, ou en annexe.
function rendreAnnexes(ex) {
  const places = [['annexe', 'en annexe'], ...(A?.articles || []).map(x => [cleArticle(x), `après l’article ${x.numero === 1 ? '1er' : x.numero} (${x.intitule})`])];
  return `<fieldset class="schemas-ex" id="annexes-ex"><legend>Images jointes <span class="petit">(schéma de signalisation, plan de balisage, dossier d’exploitation ; ${E.MAX_ANNEXES} au plus)</span></legend>
    <p class="petit">Image PNG ou JPEG, réduite dans le navigateur ; elle n’est envoyée nulle part. Elle figure dans l’aperçu, le PDF et le .docx, avec sa légende.</p>
    <ol class="mesures-ex">${ex.annexes.map((x, i) => `<li class="formulaire annexe-ex">${E.annexeValide(x) ? `<img src="${esc(x.donnees)}" alt="" class="vignette-annexe">` : '<span class="petit">image illisible</span>'}
      ${champEx(`annexes.${i}.legende`, x.legende, { libelle: 'Légende', max: LX.ex_moyen, classe: 'large', place: 'Schéma de signalisation : neutralisation de la voie de droite' })}
      ${listeEx(`annexes.${i}.place`, places.some(([k]) => k === x.place) ? x.place : 'annexe', places, 'Place')}
      <span class="outils">${i ? boutonEx(`monter:annexes.${i}`, '↑', `Monter l’image ${i + 1}`) : ''}${boutonEx(`retirer:annexes.${i}`, '×', `Retirer l’image ${i + 1}`)}</span></li>`).join('')}</ol>
    ${ex.annexes.length < E.MAX_ANNEXES ? `<div class="boutons-ex"><button type="button" class="ch-b2" id="choisir-annexe">Joindre une image…</button><input type="file" id="fichier-annexe" accept="image/png,image/jpeg" class="cache" aria-label="Image à joindre"></div>` : ''}
    <p class="petit" role="status" id="etat-annexe">${esc(ETAT_ANNEXE)}</p>
    ${SR.schemasGuidePour(ex).length ? `<p class="petit">Schémas du guide proposés : ${esc(SR.schemasGuidePour(ex).map(x => x.titre).join(' ; '))}</p>` : ''}</fieldset>`;
}
// Intitulés des articles (lot « fond ») : chacun modifiable ; vide, l'intitulé proposé.
function rendreTitres(ex) {
  if (!A?.articles?.length) return '';
  return `<details class="schemas-ex"><summary>Intitulés des articles <span class="petit">(modifiables)</span></summary><div class="formulaire">
    ${A.articles.map(x => `<label>${esc(`Article ${x.numero === 1 ? '1er' : x.numero}`)} <input type="text" data-ex-titre="${esc(cleArticle(x))}" value="${esc(ex.titres?.[cleArticle(x)] || '')}" maxlength="${LX.ex_court}" placeholder="${esc(cleArticle(x))}"></label>`).join('')}</div></details>`;
}
const cleArticle = x => A?.cles_articles?.[x.numero - 1] || x.intitule;
// Réduction d'une image déposée : côté le plus long ramené à E.LARGEUR_ANNEXE, JPEG pour une photo, PNG sinon ; la
// qualité baisse jusqu'à tenir dans E.MAX_ANNEXE_DATA_URL.
async function reduireImage(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible')); i.src = url; });
    let k = Math.min(1, E.LARGEUR_ANNEXE / Math.max(img.naturalWidth, img.naturalHeight));
    for (let essai = 0; essai < 6; essai++) {
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
      const png = fichier.type === 'image/png' ? c.toDataURL('image/png') : '';
      const d = png && png.length <= E.MAX_ANNEXE_DATA_URL ? png : c.toDataURL('image/jpeg', 0.85 - essai * 0.1);
      if (d.length <= E.MAX_ANNEXE_DATA_URL) return { donnees: d, largeur: w, hauteur: h };
      k *= 0.75;
    }
    throw new Error('image trop lourde');
  } finally { URL.revokeObjectURL(url); }
}
document.addEventListener('click', ev => { if (ev.target.id === 'choisir-annexe') $('#fichier-annexe')?.click(); });
document.addEventListener('change', async ev => {
  if (ev.target.id !== 'fichier-annexe' || !etat()) return;
  const f = ev.target.files?.[0];
  ev.target.value = '';
  if (!f) return;
  if (!['image/png', 'image/jpeg'].includes(f.type)) { ETAT_ANNEXE = 'Image refusée : PNG ou JPEG seulement.'; rendre5(); return; }
  if (f.size > 20 * 1024 * 1024) { ETAT_ANNEXE = 'Image refusée : 20 Mo au plus avant réduction.'; rendre5(); return; }
  try {
    const r = await reduireImage(f), ex = completerEx(S.exploitation);
    if (ex.annexes.length < E.MAX_ANNEXES) ex.annexes.push({ ...E.nouvelleAnnexe(), nom: f.name.slice(0, LX.ex_court), ...r });
    ETAT_ANNEXE = `Image jointe ; légende et place à indiquer.`;
  } catch (e) { ETAT_ANNEXE = `Image refusée : ${e.message}.`; }
  maj(); rendre5();
});
// Schémas de principe dessinés par InfraCarto (js/schemas-routes.mjs), joints en annexe : même bloc que pour une commune.
const cadreSchemas = () => `<div class="schemas-bloc" role="group" aria-labelledby="t-schemas-route"><h4 id="t-schemas-route">Schémas de signalisation à joindre <span class="petit">(facultatif)</span></h4>
    <p class="petit">Un schéma montre quels panneaux poser, et dans quel ordre. Ceux qui vont avec les mesures sont marqués «&nbsp;proposé&nbsp;» ; «&nbsp;variante&nbsp;» : à prendre si la route est faite autrement. Cochez ceux qui conviennent, trois au plus : ils seront ajoutés à la fin de l’arrêté. Touchez un dessin pour l’agrandir.</p>
    <div id="schemas-route-choix"></div>
    <p class="petit">${esc(SR.legendeSchemasRoute())}</p></div>`;
function cheminEx(chemin) {
  const k = chemin.split('.').map(x => (/^\d+$/.test(x) ? Number(x) : x));
  let o = S.exploitation;
  for (const x of k.slice(0, -1)) o = o?.[x];
  return o && typeof o === 'object' && Object.hasOwn(o, k[k.length - 1]) ? [o, k[k.length - 1]] : [null, null];
}
function redessinerEx() { if (ETAPE === 2) rendreReseau(); if (ETAPE === 4) rendreSequences(); if (ETAPE === 5) rendre5(); }
function saisieEx(ev) {
  if (!etat()) return;
  const t = ev.target;
  if (t.dataset.exLignes) {
    const [o, k] = cheminEx(t.dataset.exLignes);
    if (o) o[k] = t.value.split('\n').map(x => x.trim().slice(0, LX.ex_moyen)).filter(Boolean).slice(0, LX.ex_diffusion);
    maj(); return;
  }
  if (t.dataset.exRgc !== undefined) {
    const ex = S.exploitation, r = String(ex.routes[Number(t.dataset.exRgc)]?.route || '').trim();
    if (!r) { t.checked = false; return; }
    ex.rgc = t.checked ? [...new Set([...(ex.rgc || []), r])] : (ex.rgc || []).filter(x => x !== r);
    // décochée : la proposition d'après la liste ne la recoche pas ; recochée : plus de refus gardé
    ex.rgc_non = t.checked ? (ex.rgc_non || []).filter(x => x !== r) : [...new Set([...(ex.rgc_non || []), r])];
    maj(); return;
  }
  if (t.dataset.exDepAjout !== undefined) {
    const ex = completerEx(S.exploitation), d = t.value;
    if (DP.estDepartement(d) && !ex.departements.includes(d) && ex.departements.length < DP.MAX_DEPARTEMENTS) ex.departements.push(d);
    maj(); rendreReseau(); return;
  }
  if (t.dataset.exJour !== undefined) {
    const q = S.exploitation.sequences[Number(t.dataset.exJour)];
    if (q && M.JOURS.includes(t.value)) q.jours = M.JOURS.filter(j => (j === t.value ? t.checked : (q.jours || []).includes(j)));
    maj(); return;
  }
  if (t.dataset.exCellule) {
    const [i, j, n] = t.dataset.exCellule.split('.').map(Number), m = S.exploitation.sequences[i]?.mesures[j];
    if (m) { m.cellules ||= []; while (m.cellules.length < n) m.cellules.push(''); m.cellules[n] = t.value.slice(0, LX.ex_moyen); m.cellules = m.cellules.slice(0, E.MAX_COLONNES); }
    maj(); return;
  }
  if (t.dataset.exTitre !== undefined) {
    const ex = S.exploitation, k = t.dataset.exTitre;
    ex.titres = { ...(ex.titres || {}) };
    if (t.value.trim()) ex.titres[k] = t.value.slice(0, LX.ex_court); else delete ex.titres[k];
    maj(); return;
  }
  if (t.dataset.exSignal !== undefined) { S.exploitation.signalisation_article = t.value === 'oui' ? true : t.value === 'non' ? false : null; maj(); return; }
  if (t.dataset.exEtape) {
    const [o] = cheminEx(t.dataset.exEtape);
    if (o && E.ETAPES_CONVOI[t.value]) Object.assign(o, E.nouvelleEtape(t.value), { precision: o.precision });
    rendreSequences(); maj(); return;
  }
  if (t.dataset.exType) {
    const [o] = cheminEx(t.dataset.exType);
    if (o && E.MESURES[t.value]) { o.type = t.value; o.valeur = E.nouvelleMesure(t.value).valeur; }
    rendreSequences(); maj(); return;
  }
  if (!t.dataset.ex) return;
  const [o, k] = cheminEx(t.dataset.ex);
  if (!o) return;
  o[k] = t.type === 'checkbox' ? t.checked : t.dataset.nombre !== undefined ? (t.value === '' ? '' : Number(t.value)) : k === 'cible' ? Number(t.value) : t.value;
  if (t.dataset.ex.startsWith('signature.') && $('#apercu-signature')) { const g = E.signataireEtat(S); $('#apercu-signature').textContent = [g.formule, g.fonction].filter(Boolean).join(' '); }
  // Route renommée ou saisie à l'étape 2 : une séquence dont la route n'est plus dans la liste prend la première route
  if (k === 'route' && t.closest('#bloc-reseau')) {
    const noms = S.exploitation.routes.map(r => r.route).filter(Boolean);
    for (const q of S.exploitation.sequences) if (!noms.includes(q.route)) q.route = noms[0] || '';
  }
  if (['cadre'].includes(k)) rendreReseau();
  // lot « ergonomie » : sens d'une route à sens unique déduit de l'ordre de ses PR ; alerte s'il le contredit
  {
    const mr = /^routes\.(\d+)\.(pr_de|pr_a|sens|de|vers)$/.exec(t.dataset.ex);
    if (mr) {
      const r = S.exploitation.routes[Number(mr[1])];
      if (mr[2] !== 'sens' && E.SENS_PR[r.sens]) { const d = E.sensDesPR(r.pr_de, r.pr_a); if (d && d !== r.sens) { r.sens = d; const sel = $(`select[data-ex="routes.${mr[1]}.sens"]`); if (sel) sel.value = d; } }
      if (['de', 'vers'].includes(mr[2]) && t.closest('#bloc-reseau')) { const sel = $(`select[data-ex="routes.${mr[1]}.sens"]`); if (sel) sel.innerHTML = optionsSens(r.route, r.sens || 'deux', r).map(([v, x]) => `<option value="${esc(v)}" ${(r.sens || 'deux') === v ? 'selected' : ''}>${esc(x)}</option>`).join(''); }
      const al = $(`#alerte-sens-${mr[1]}`); if (al) al.textContent = alerteSensRoute(r);
    }
    if ((k === 'objet' || k === 'cadre') && $('#apercu-objet')) $('#apercu-objet').textContent = phraseObjet(S.exploitation);
  }
  if (ETAPE === 2 && $('#apercu-lieu')) $('#apercu-lieu').textContent = `Lieu : ${E.lieuEtat(S.exploitation)}.`;
  if (ETAPE === 2 && k !== 'plan_joint') rendrePlanReseau();
  if (t.dataset.ex === 'report.actif' || /^modificatif\.modifications\.\d+\.(operation|cible)$/.test(t.dataset.ex) || /^sequences\.\d+\.(tableau|colonnes\.\d+\.source)$/.test(t.dataset.ex)) { rendreSequences(); maj(); return; }
  if (t.dataset.ex.startsWith('demande.') && $('#apercu-demande')) $('#apercu-demande').textContent = E.visaDemande(S.exploitation.demande);
  maj();
}
for (const id of ['#bloc-reseau', '#parametres', '#bloc-etat']) {
  $(id).addEventListener('input', saisieEx);
  $(id).addEventListener('change', ev => { if (ev.target.tagName === 'SELECT' || ev.target.type === 'checkbox') saisieEx(ev); });
  $(id).addEventListener('click', ev => {
    const b = ev.target.closest('button[data-ex-action]');
    if (!b || !etat()) return;
    const ex = S.exploitation, [action, arg] = b.dataset.exAction.split(':');
    if (action === 'ajouter-route') ex.routes.push({ route: '', de: '', vers: '' });
    else if (action === 'ajouter-modif') (ex.modificatif ||= E.nouveauModificatif()).modifications.push(E.nouvelleModification());
    else if (action === 'ajouter-dep') { if (DP.estDepartement(arg) && !(ex.departements ||= []).includes(arg) && ex.departements.length < DP.MAX_DEPARTEMENTS) ex.departements.push(arg); }
    else if (action === 'retirer-dep') ex.departements = (ex.departements || []).filter(d => d !== arg);
    else if (action === 'bloc-type') E.ajouterBlocType(ex, arg);
    else if (action === 'ajouter-etape') ex.procedure.push(E.nouvelleEtape());
    else if (action === 'etapes-types') ex.procedure = E.procedureType();
    else if (action === 'ajouter-sequence') ex.sequences.push(E.nouvelleSequence(ex.routes[0]?.route || '', [E.nouvelleMesure()]));
    else if (action === 'ajouter-mesure') ex.sequences[Number(arg)]?.mesures.push(E.nouvelleMesure());
    else if (action === 'ajouter-intervenant') ex.intervenants.push(E.nouvelIntervenant());
    else if (action === 'ajouter-colonne') { const q = ex.sequences[Number(arg)]; if (q && (q.colonnes ||= []).length < E.MAX_COLONNES) q.colonnes.push(...(q.colonnes.length ? [{ titre: '', source: 'libre' }] : [{ titre: 'Mesure', source: 'mesure' }, { titre: 'PR', source: 'pr' }, { titre: 'Précision', source: 'precision' }])); }
    else if (action === 'ajouter-modifie') { const m = (ex.modificatif ||= E.nouveauModificatif()); if (E.arretesModifies(m).length < E.MAX_ARRETES_MODIFIES) (m.autres ||= []).push(E.nouvelArreteModifie()); }
    else if (action === 'retirer-modifie') {
      const m = ex.modificatif, k = Number(arg) + 1;
      if (m?.autres?.[k - 1]) { m.autres.splice(k - 1, 1); for (const x of m.modifications || []) x.cible = (x.cible || 0) === k ? 0 : (x.cible || 0) > k ? x.cible - 1 : (x.cible || 0); }
    }
    else if (action === 'dupliquer' || action === 'autre-sens') {
      const q = structuredClone(ex.sequences[Number(arg)]);
      if (action === 'autre-sens') {
        q.sens = { 1: '2', 2: '1', croissants: 'decroissants', decroissants: 'croissants', 'pr-croissants': 'pr-decroissants', 'pr-decroissants': 'pr-croissants' }[q.sens] || q.sens;
        for (const m of q.mesures) [m.pr_de, m.pr_a] = m.pr_a ? [m.pr_a, m.pr_de] : [m.pr_de, m.pr_a];
      }
      ex.sequences.splice(Number(arg) + 1, 0, q);
    } else if (action === 'retirer' || action === 'monter') {
      const k = arg.split('.'), i = Number(k.pop());
      const [o, c] = cheminEx(k.join('.') ? `${k.join('.')}.${i}` : String(i));
      const l = o?.[c] !== undefined ? o : null;
      if (l && Array.isArray(l)) { if (action === 'retirer') l.splice(i, 1); else if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]]; }
    }
    redessinerEx(); maj();
  });
}

// Déviation de l'État tracée sur la carte (18/12/2026, js/deviation-etat.mjs) ---------------------------------------
// Le même outil que pour la commune (voies touchées dans l'ordre, partie utile proposée entre ses voisines, listes
// « entre … et … », un itinéraire par sens, plan annexé), sur les routes de la BD TOPO demandées au WFS de la
// Géoplateforme pour l'emprise de la carte, à l'ouverture du bloc seulement. Le libellé de l'article est proposé
// d'après le tracé et reste modifiable ; le texte libre d'avant reste possible (sans tracé, il s'écrit à la main).
let IDX_E = null, CARTE_E = null, MODE_E = 'voies', CHARGE_E = null, MINUTEUR_E = null, PARTIEL_E = {};
const COUCHES_E = {}, LIGNES_E = new Map(), WFS_TRONCONS = new Map(), WFS_CARREFOURS = new Map(), CHARGEES_E = [];
const MAX_OBJETS_PAGE = 60000;  // objets gardés dans la page ; au-delà, on repart de la zone affichée
const dcE = () => (completerEx(S.exploitation).deviation_carte ||= DE.nouvelleDeviationCarte());
const listeE = type => (type === 'retour' ? dcE().retour : dcE().voies);
const parSensE = () => !!dcE().deux_sens;
const voiesE = () => [...dcE().voies, ...(parSensE() ? dcE().retour : [])];
const etatChargementE = t => { const e = $('#dev-etat-chargement'); if (e && e.textContent !== t) e.textContent = t; };
const messageE = t => { $('#dev-etat-message').textContent = t; };
// La section concernée : placée d'après les PR (étape 2) ; à défaut, la route de l'arrêté parmi les routes chargées.
function sectionPlaceeE() {
  const p = RESEAU ? planEtat().place : null;
  return (p?.arrete || []).map(x => (x.geom.type === 'LineString' ? x.geom.coordinates : [x.geom.coordinates, x.geom.coordinates]));
}
function lignesFermeesE() {
  const l = sectionPlaceeE();
  if (l.length || !IDX_E) return l;
  return (S.exploitation.routes || []).map(r => DE.numeroRoute(r.route)).filter(Boolean).flatMap(k => G.lignesDeVoie({ cle: k }, IDX_E));
}
const routeFermeeE = () => DE.routeCourte((S.exploitation.routes || []).map(r => DE.numeroRoute(r.route)).find(Boolean) || '') || 'la route fermée';
const lignesVoieE = v => (IDX_E?.voies?.[v.cle] ? G.lignesDeVoie({ cle: v.cle }, IDX_E) : v.lignes || []);

// Chargement des routes de la zone affichée (WFS de la Géoplateforme, BD TOPO)
async function lireWFS(url, signal) {
  const r = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(PANNE);
  const d = await r.json();
  if (d?.type !== 'FeatureCollection' || !Array.isArray(d.features)) throw new Error('réponse illisible du service');
  return d;
}
async function chargerZoneE() {
  if (!CARTE_E) return;
  const z = CARTE_E.getZoom(), b = CARTE_E.getBounds();
  const emprise = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(x => Math.round(x * 1e5) / 1e5);
  if (z < DE.ZOOM_MIN || !DE.emprisePermise(emprise)) { etatChargementE('Rapprochez la carte de la zone de la déviation pour charger les routes.'); return; }
  if (DE.dejaCouverte(CHARGEES_E, emprise, z)) return;
  CHARGE_E?.abort();
  const ctrl = new AbortController();
  CHARGE_E = ctrl;
  etatChargementE('Chargement des routes de la zone…');
  try {
    const [tr, ca] = await Promise.all([lireWFS(DE.adresseTroncons(emprise, z), ctrl.signal), lireWFS(DE.adresseCarrefours(emprise), ctrl.signal)]);
    if (WFS_TRONCONS.size + tr.features.length > MAX_OBJETS_PAGE) { WFS_TRONCONS.clear(); WFS_CARREFOURS.clear(); CHARGEES_E.length = 0; COUCHES_E.troncons.clearLayers(); LIGNES_E.clear(); }
    for (const f of tr.features) if (f?.properties?.cleabs) WFS_TRONCONS.set(String(f.properties.cleabs), f);
    for (const f of ca.features) if (f?.properties?.cleabs) WFS_CARREFOURS.set(String(f.properties.cleabs), f);
    const partiel = tr.features.length >= DE.MAX_OBJETS || Number(tr.numberMatched) > tr.features.length;
    if (!partiel) CHARGEES_E.push({ emprise, niveau: DE.importances(z).length });
    IDX_E = DE.construireIndex([...WFS_TRONCONS.values()], [...WFS_CARREFOURS.values()], M.joliNom);
    dessinerTronconsE(); nomsE();
    chargerCommunesE(ctrl.signal);
    apresChangementE(false);
    etatChargementE(`${Object.keys(IDX_E.voies).length} routes et voies chargées${partiel ? ' : zone trop chargée, une partie seulement ; rapprochez la carte' : z < 14 ? ' ; rapprochez la carte pour voir les petites routes' : ''}.`);
  } catch (e) {
    if (e.name !== 'AbortError') etatChargementE(`Routes non chargées (${panneDite(e)}) : déplacez la carte pour réessayer. Le libellé s’écrit aussi à la main.`);
  } finally { if (CHARGE_E === ctrl) CHARGE_E = null; }
}
// Noms des communes traversées : n° INSEE des tronçons chargés → nom officiel (BD TOPO, couche « commune »).
const NOMS_COMMUNES = new Map();
async function chargerCommunesE(signal) {
  const manquants = [...new Set(Object.values(IDX_E?.troncons || {}).flatMap(t => t.i || []))].filter(c => !NOMS_COMMUNES.has(c));
  for (let i = 0; i < manquants.length; i += 200) {
    try {
      const d = await lireWFS(DE.adresseCommunes(manquants.slice(i, i + 200)), signal);
      for (const f of d.features) { const p = f?.properties || {}; if (/^\d[\dAB]\d{3}$/.test(String(p.code_insee)) && typeof p.nom_officiel === 'string') NOMS_COMMUNES.set(String(p.code_insee), p.nom_officiel.slice(0, DE.LIMITES_DEV.nom)); }
    } catch (e) { if (e.name !== 'AbortError') messageE(`Noms des communes non chargés (${panneDite(e)}) : le libellé ne les cite pas.`); return; }
  }
  if (manquants.length) apresChangementE(false);
}
const STYLE_E = { autoroute: ['#b91c1c', 4], nationale: ['#c2410c', 3.5], echangeur: ['#9a3412', 3], bretelle: ['#9a3412', 3], departementale: ['#a16207', 3], metropolitaine: ['#a16207', 3], giratoire: ['#475569', 2.5], communale: ['#475569', 2.5], voie: ['#475569', 2.5] };
function dessinerTronconsE() {
  const Lf = window.L;
  for (const [id, t] of Object.entries(IDX_E.troncons)) {
    if (LIGNES_E.has(id)) continue;
    const [couleur, ep] = STYLE_E[IDX_E.voies[t.v]?.genre] || STYLE_E.voie;
    const l = Lf.polyline(t.c.map(p => [p[1], p[0]]), { renderer: COUCHES_E.rendu, color: couleur, weight: ep, opacity: 0.5 }).addTo(COUCHES_E.troncons);
    l.bindTooltip(() => esc(IDX_E.voies[IDX_E.troncons[id]?.v]?.nom || ''), { sticky: true });
    l.on('click', ev => { window.L.DomEvent.stopPropagation(ev); const v = IDX_E.troncons[id]?.v; if (v) ajouterVoieE(v, MODE_E); });
    l.on('mouseover', () => l.setStyle({ opacity: 0.95 }));
    l.on('mouseout', () => l.setStyle({ opacity: 0.5 }));
    LIGNES_E.set(id, l);
  }
}
function carteE() {
  if (CARTE_E) return;
  const Lf = window.L, rendu = Lf.canvas({ tolerance: 8 });
  CARTE_E = Lf.map('carte-dev-etat', { preferCanvas: true, renderer: rendu });
  CARTE_E.attributionControl.setPrefix(false);
  const wmts = (couche, fmt = 'image/png') => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
  const plan = Lf.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 19, attribution: '© IGN — Plan IGN, Géoplateforme' }).addTo(CARTE_E);
  const ortho = Lf.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { maxZoom: 19, attribution: '© IGN — Photographies aériennes' });
  COUCHES_E.rendu = rendu;
  COUCHES_E.fermee = Lf.layerGroup().addTo(CARTE_E);
  COUCHES_E.troncons = Lf.layerGroup().addTo(CARTE_E);
  COUCHES_E.selection = Lf.layerGroup().addTo(CARTE_E);
  Lf.control.layers({ 'Plan IGN': plan, 'Photographies aériennes': ortho }, { 'Routes à choisir': COUCHES_E.troncons }).addTo(CARTE_E);
  CARTE_E.on('moveend', () => { clearTimeout(MINUTEUR_E); MINUTEUR_E = setTimeout(chargerZoneE, 450); });
  cadrerE();
}
// Cadrage : la section placée et la déviation déjà tracée ; sinon la France (rapprocher la carte pour charger).
function cadrerE() {
  const pts = [...sectionPlaceeE(), ...voiesE().flatMap(v => v.lignes || [])].flat();
  if (pts.length) CARTE_E.fitBounds(window.L.latLngBounds(pts.map(p => [p[1], p[0]])), { maxZoom: 14, padding: [24, 24] });
  else CARTE_E.setView([46.6, 2.5], 6);
}
// Carte ouverte d'office (décision du 18/12/2026) : elle se crée quand le bloc devient visible (étape 4 de l'État),
// et se recadre sur la section tant que la déviation est vide ; repliée par l'agent, elle ne charge plus rien.
function montrerCarteE() {
  if (!$('#dev-etat-carte-bloc').open || !etat() || $('#bloc-deviation-etat').classList.contains('cache')) return;
  const neuve = !CARTE_E;
  carteE(); CARTE_E.invalidateSize();
  if (!neuve && !voiesE().length) cadrerE();
  dessinerSelectionE();
  if (!sectionPlaceeE().length && !voiesE().length) etatChargementE('Placez la section à l’étape 2 (route, PR, département) pour cadrer la carte, ou rapprochez-la de la zone de la déviation.');
  chargerZoneE();
}
$('#dev-etat-carte-bloc').addEventListener('toggle', ev => { if (ev.target.open) montrerCarteE(); });
$$('input[name=mode-dev-etat]').forEach(r => r.addEventListener('change', () => { MODE_E = r.value; }));

// Itinéraire : ajout, retrait, ordre ; partie utile proposée ; lignes et PR gardés dans la saisie ; libellé
function ficheVoieE(cle) {
  const v = IDX_E.voies[cle];
  return { cle, nom: v.nom, genre: v.genre, numero: v.numero || '', troncons: null, entre: null, lignes: [], pr: { de: '', a: '' }, communes: [], contresens: false };
}
function ajouterVoieE(cle, type = 'voies') {
  const l = listeE(type === 'retour' && parSensE() ? 'retour' : 'voies'), i = l.findIndex(v => v.cle === cle);
  if (i >= 0) l.splice(i, 1);
  else if (l.length >= DE.LIMITES_DEV.voies) { messageE(`Au plus ${DE.LIMITES_DEV.voies} voies par itinéraire.`); return; }
  else l.push(ficheVoieE(cle));
  apresChangementE();
}
function apresChangementE(rendre = true) {
  if (!etat()) return;
  reproposerE(dcE().voies); reproposerE(dcE().retour);
  completerVoiesE(); majLibelleE();
  if (rendre || ETAPE === 4) rendreDeviationE();
  dessinerSelectionE(); maj();
}
function fermeeProcheE(k, ferme) {
  const p = k.split(',').map(Number);
  return ferme.some(l => l.some(q => DE.distanceMetres(p, q) < 60)) ? routeFermeeE() : '';
}
function reproposerE(l) {
  if (!IDX_E) return;
  const ferme = lignesFermeesE();
  l.forEach((v, i) => {
    if (!IDX_E.voies[v.cle] || v.entre?.auto === false) return;
    const voisin = j => (j < 0 || j >= l.length ? { lignes: ferme, nom: null } : { lignes: lignesVoieE(l[j]), nom: l[j].nom });
    const av = voisin(i - 1), ap = voisin(i + 1);
    const p = av.lignes.length && ap.lignes.length ? G.proposerPortion(v.cle, av.lignes, ap.lignes, IDX_E) : null;
    if (p) { v.troncons = p.troncons; v.entre = { de: av.nom || fermeeProcheE(p.de, ferme), a: ap.nom || fermeeProcheE(p.a, ferme), auto: true }; }
    else { v.troncons = null; v.entre = null; }
  });
}
const prArrondi = (pr, pas) => (pr ? RP.PRTexte([pr[0], Math.round(pr[1] / pas) * pas]) : '');
function completerVoiesE() {
  if (!IDX_E) return;
  const ferme = lignesFermeesE(), routes = (S.exploitation.routes || []).map(r => DE.numeroRoute(r.route)).filter(Boolean);
  const toutes = voiesE(), parVoie = Math.max(60, Math.floor(DE.LIMITES_DEV.points / Math.max(1, toutes.length + (parSensE() ? 0 : dcE().retour.length))));
  for (const v of [...dcE().voies, ...dcE().retour]) {
    if (!IDX_E.voies[v.cle]) continue;  // voie d'un projet repris, hors de la zone chargée : gardée telle quelle
    const brutes = v.troncons?.length ? v.troncons.map(id => IDX_E.troncons[id]?.c).filter(Boolean) : G.lignesDeVoie({ cle: v.cle }, IDX_E);
    v.lignes = DE.lignesPourProjet(brutes, parVoie);
    v.pr = { de: '', a: '' };
    // communes traversées (routes et voies ; décision du 18/12/2026), d'après les n° INSEE des tronçons de la BD TOPO
    v.communes = ['echangeur', 'bretelle', 'giratoire'].includes(v.genre) ? []
      : DE.communesDeTroncons(IDX_E, v.troncons?.length ? v.troncons : IDX_E.voies[v.cle].troncons).map(c => NOMS_COMMUNES.get(c)).filter(Boolean).slice(0, DE.LIMITES_DEV.communes);
    v.contresens = contresensE(v);
    if (!RESEAU) continue;
    if (['autoroute', 'nationale'].includes(v.genre) && v.troncons?.length) {
      const b = G.boutsDePortion(v.cle, v.troncons, IDX_E);
      const pt = k => k.split(',').map(Number);
      if (b) v.pr = { de: prArrondi(RESEAU.prDuPoint(v.numero, pt(b.de)), 10), a: prArrondi(RESEAU.prDuPoint(v.numero, pt(b.a)), 10) };
    } else if (v.genre === 'echangeur' && routes.length && ferme.length) {
      // PR de l'échangeur sur la route fermée : le point de ses bretelles le plus proche de la section
      let mieux = null, dmin = 300;
      for (const l of brutes) for (const p of l) for (const f of ferme) for (const q of f) { const d = DE.distanceMetres(p, q); if (d < dmin) { dmin = d; mieux = p; } }
      const pr = mieux ? routes.map(r => RESEAU.prDuPoint(r, mieux, 300)).find(Boolean) : null;
      v.pr = { de: prArrondi(pr, 100), a: '' };
    }
  }
}
// Bretelle parcourue à contresens (décision du 18/12/2026 : alerte, jamais refus) : la portion de l'échangeur ou de la
// bretelle, parcourue depuis son bout le plus proche de la voie précédente (la section fermée pour la première).
function contresensE(v) {
  if (!['echangeur', 'bretelle'].includes(v.genre) || !v.troncons?.length) return false;
  const b = G.boutsDePortion(v.cle, v.troncons, IDX_E);
  if (!b) return false;
  const l = [dcE().voies, dcE().retour].find(x => x.includes(v)) || [], i = l.indexOf(v);
  const pres = (k, lignes) => { const p = k.split(',').map(Number); return Math.min(Infinity, ...lignes.flat().map(q => DE.distanceMetres(p, q))); };
  const avant = i > 0 ? lignesVoieE(l[i - 1]) : lignesFermeesE(), apres = i < l.length - 1 ? lignesVoieE(l[i + 1]) : [];
  let depart;
  if (avant.length) depart = pres(b.de, avant) <= pres(b.a, avant) ? b.de : b.a;
  else if (apres.length) depart = pres(b.de, apres) >= pres(b.a, apres) ? b.de : b.a;
  else return false;
  return (DE.tronconsAContresens(IDX_E, v.troncons, depart) || []).length > 0;
}
const planJointE = () => dcE().plan_joint !== false && DE.nombrePoints(voiesE()) > 0;
const libelleProposeE = () => DE.libelleDeviation(dcE(), { plan: planJointE() });
function majLibelleE() {
  const d = dcE();
  if (d.libelle_auto) S.exploitation.deviation = libelleProposeE();
}
function itemVoieE(type, v, i) {
  const nom = v.nom, charge = !!IDX_E?.voies?.[v.cle];
  const etatV = v.troncons?.length ? (v.entre?.auto ? 'partie proposée' : 'partie choisie') : 'toute la voie';
  const val = charge ? valeursEntre(v.cle, v.troncons, { de: v.entre?.de || '', a: v.entre?.a || '' }, PARTIEL_E[`${type}:${v.cle}`], IDX_E) : null;
  const pr = [v.pr?.de, v.pr?.a].filter(Boolean);
  return `<li class="voie-iti ${type === 'retour' ? 'retour' : 'deviation'}"><div class="voie-iti-tete"><span class="rang" aria-hidden="true">${i + 1}</span><strong>${esc(nom)}</strong>
    <span class="petit etat-portion">${etatV}${v.entre?.de && v.entre?.a && v.troncons?.length ? ` : ${esc(v.entre.de)} → ${esc(v.entre.a)}` : ''}${pr.length ? ` · PR ${esc(pr.join(' → '))}` : ''}${charge ? '' : ' · zone non chargée'}</span>
    <span class="outils-iti">${i > 0 ? `<button type="button" data-monter-e="${type}:${i}" aria-label="Monter ${esc(nom)} d’un rang">↑</button>` : ''}<button type="button" data-retirer-e="${type}:${i}" aria-label="Retirer ${esc(nom)}">×</button></span></div>
    ${charge ? `<div class="entre-carrefours">${listeEntre(`data-entre-e="${type}:${i}:de"`, v.cle, val.de, 'entre', IDX_E)}${listeEntre(`data-entre-e="${type}:${i}:a"`, v.cle, val.a, 'et', IDX_E)}${v.entre?.auto === false ? `<button type="button" class="ch-b2" data-proposer-e="${type}:${i}">partie proposée</button>` : ''}</div>` : ''}</li>`;
}
function rendreDeviationE() {
  if (!etat() || !S.exploitation) return;
  const d = dcE(), vide = t => `<li class="petit gris vide">Ouvrez « Tracer la déviation sur la carte », choisissez « ${t} », puis touchez les routes dans l’ordre de l’itinéraire.</li>`;
  $('#dev-etat-deux-sens').checked = !!d.deux_sens;
  $('#dev-etat-sens').classList.toggle('cache', !d.deux_sens);
  $('#dev-etat-bloc-retour').classList.toggle('cache', !d.deux_sens);
  $('#dev-etat-mode-deux').classList.toggle('cache', !d.deux_sens);
  $('#dev-etat-mode-un').textContent = d.deux_sens ? 'déviation, premier sens' : 'déviation';
  if (!d.deux_sens && MODE_E === 'retour') { MODE_E = 'voies'; $$('input[name=mode-dev-etat]').forEach(r => { r.checked = r.value === 'voies'; }); }
  for (const [id, k] of [['#dev-etat-de', 'de'], ['#dev-etat-a', 'a']]) if (document.activeElement !== $(id)) $(id).value = d[k] || '';
  $('#dev-etat-titre-1').classList.toggle('cache', !d.deux_sens);
  $('#dev-etat-titre-1').textContent = `Premier sens : ${DE.sensTexte(d.de, d.a, 1)}`;
  $('#dev-etat-titre-2').textContent = `Second sens : ${DE.sensTexte(d.a, d.de, 2)}`;
  $('#dev-etat-voies').innerHTML = d.voies.length ? d.voies.map((v, i) => itemVoieE('voies', v, i)).join('') : vide(d.deux_sens ? 'déviation, premier sens' : 'déviation');
  $('#dev-etat-retour').innerHTML = d.retour.length ? d.retour.map((v, i) => itemVoieE('retour', v, i)).join('') : vide('déviation, second sens');
  if (document.activeElement !== $('#dev-etat-libelle')) $('#dev-etat-libelle').value = S.exploitation.deviation || '';
  const trace = voiesE().length > 0, propose = libelleProposeE();
  $('#dev-etat-auto').textContent = !trace ? 'Sans tracé, le libellé s’écrit librement (l’article « Déviation » le reprend tel quel).'
    : d.libelle_auto ? 'Libellé proposé d’après le tracé : il suit vos changements tant que vous ne le modifiez pas.'
      : String(S.exploitation.deviation || '').trim() === propose ? 'Libellé identique à la proposition.' : 'Libellé modifié à la main : il ne suit plus le tracé.';
  $('#dev-etat-reprendre').classList.toggle('cache', !trace || d.libelle_auto);
  $('#dev-etat-plan-case').classList.toggle('cache', !trace);
  $('#dev-etat-plan').checked = d.plan_joint !== false;
}
function dessinerSelectionE() {
  if (!CARTE_E) return;
  const Lf = window.L, pts = l => l.map(p => [p[1], p[0]]);
  COUCHES_E.selection.clearLayers(); COUCHES_E.fermee.clearLayers();
  for (const l of sectionPlaceeE()) Lf.polyline(pts(l), { color: '#1d4ed8', weight: 8, opacity: 0.85, interactive: false }).addTo(COUCHES_E.fermee);
  for (const v of dcE().voies) for (const l of v.lignes || []) Lf.polyline(pts(l), { color: '#f97316', weight: 6, dashArray: '8 6', interactive: false }).addTo(COUCHES_E.selection);
  if (parSensE()) for (const v of dcE().retour) for (const l of v.lignes || []) Lf.polyline(pts(l), { color: '#7c3aed', weight: 5, dashArray: '1 9', lineCap: 'round', interactive: false }).addTo(COUCHES_E.selection);
}
// Plan de la déviation (annexe) : section placée en bleu, itinéraire(s), routes chargées en gris.
function planDeviationE() {
  if (!etat() || !S.exploitation || !planJointE()) return '';
  const d = dcE(), lignes = l => l.flatMap(v => v.lignes || []);
  return G.planSVG({ selection: sectionPlaceeE(), deviation: lignes(d.voies), retour: d.deux_sens ? lignes(d.retour) : [],
    libelles: d.deux_sens ? { deviation: `Déviation ${DE.sensTexte(d.de, d.a, 1)}`, retour: `Déviation ${DE.sensTexte(d.a, d.de, 2)}` } : null,
    contexte: IDX_E, legende: '© IGN — BD TOPO', largeur: 800, hauteur: 500 });
}
$('#bloc-deviation-etat').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-monter-e], button[data-retirer-e], button[data-proposer-e]');
  if (!b || !etat()) return;
  const [type, i] = (b.dataset.monterE || b.dataset.retirerE || b.dataset.proposerE).split(':'), l = listeE(type), n = Number(i);
  if (!l[n]) return;
  if (b.dataset.monterE && n > 0) [l[n - 1], l[n]] = [l[n], l[n - 1]];
  else if (b.dataset.retirerE) l.splice(n, 1);
  else if (b.dataset.proposerE) { l[n].entre = null; delete PARTIEL_E[`${type}:${l[n].cle}`]; }
  apresChangementE();
});
$('#bloc-deviation-etat').addEventListener('change', ev => {
  const sel = ev.target.closest('select[data-entre-e]');
  if (sel) { const [type, i, bout] = sel.dataset.entreE.split(':'); choisirEntreE(type, Number(i), bout, sel.value); return; }
  if (ev.target.id === 'dev-etat-plan') { dcE().plan_joint = ev.target.checked; majLibelleE(); rendreDeviationE(); maj(); }
  if (ev.target.id === 'dev-etat-deux-sens') {
    const d = dcE();
    d.deux_sens = ev.target.checked;
    if (d.deux_sens) {
      const r0 = S.exploitation.routes?.[0] || {};
      if (!d.de.trim() && !d.a.trim()) { d.de = String(r0.de || '').trim(); d.a = String(r0.vers || '').trim(); }
      // second sens prérempli à l'envers du premier : il n'en diffère en général que par les bretelles
      if (!d.retour.length && d.voies.length) {
        d.retour = d.voies.slice().reverse().map(v => ({ ...structuredClone(v), troncons: v.troncons ? v.troncons.slice().reverse() : null, entre: v.entre ? { ...v.entre, de: v.entre.a, a: v.entre.de } : null }));
        messageE('Second sens prérempli : le premier itinéraire parcouru à l’envers. Remplacez les bretelles et les routes qui diffèrent (mode « déviation, second sens »).');
      }
    } else messageE('');
    apresChangementE();
  }
});
$('#bloc-deviation-etat').addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'dev-etat-libelle') {
    S.exploitation.deviation = t.value.slice(0, LX.ex_long);
    dcE().libelle_auto = voiesE().length > 0 && t.value === libelleProposeE();
    rendreDeviationE(); maj();
  } else if (t.id === 'dev-etat-de' || t.id === 'dev-etat-a') {
    dcE()[t.id === 'dev-etat-de' ? 'de' : 'a'] = t.value.slice(0, LX.ex_court);
    majLibelleE(); rendreDeviationE(); maj();
  }
});
// Ajout au clavier : une route chargée choisie par son nom (la plus proche de la fin de l'itinéraire si plusieurs).
function nomsE() {
  const noms = [...new Set(Object.values(IDX_E?.voies || {}).filter(v => !['giratoire', 'bretelle'].includes(v.genre) || v.nom !== v.genre).map(v => v.nom))].sort((x, y) => x.localeCompare(y, 'fr'));
  $('#dev-etat-noms').innerHTML = noms.slice(0, 1500).map(n => `<option value="${esc(n)}">`).join('');
}
function ajouterParNomE() {
  const q = $('#dev-etat-recherche').value.trim().toLowerCase().replace(/^(rd|rn|vc|a|m)\s+(?=\d)/, '$1');
  if (!q) return;
  if (!IDX_E) { messageE('Ouvrez la carte et laissez charger les routes de la zone avant d’en ajouter.'); return; }
  const cles = Object.entries(IDX_E.voies).filter(([, v]) => v.nom.toLowerCase() === q).map(([k]) => k);
  if (!cles.length) { messageE(`« ${$('#dev-etat-recherche').value.trim()} » n’est pas parmi les routes chargées : déplacez ou rapprochez la carte.`); return; }
  const type = MODE_E === 'retour' && parSensE() ? 'retour' : 'voies', l = listeE(type);
  const ech = (x, n) => x.filter((_, i) => i % Math.max(1, Math.ceil(x.length / n)) === 0);
  const repere = ech((l.length ? lignesVoieE(l[l.length - 1]) : lignesFermeesE()).flat(), 200);
  const dist = k => (repere.length ? Math.min(...ech(G.lignesDeVoie({ cle: k }, IDX_E).flat(), 300).map(p => Math.min(...repere.map(r => DE.distanceMetres(p, r))))) : 0);
  const cle = cles.filter(k => !l.some(v => v.cle === k)).sort((x, y) => dist(x) - dist(y))[0];
  if (!cle) { messageE('Cette route est déjà dans l’itinéraire.'); return; }
  $('#dev-etat-recherche').value = '';
  ajouterVoieE(cle, type);
}
$('#dev-etat-ajouter').addEventListener('click', ajouterParNomE);
$('#dev-etat-recherche').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ajouterParNomE(); } });
$('#dev-etat-reprendre').addEventListener('click', () => { dcE().libelle_auto = true; majLibelleE(); rendreDeviationE(); maj(); });
function choisirEntreE(type, i, bout, valeur) {
  const l = listeE(type), v = l[i];
  if (!v || !IDX_E?.voies?.[v.cle]) return;
  const k = `${type}:${v.cle}`;
  const cour = { ...valeursEntre(v.cle, v.troncons, { de: v.entre?.de || '', a: v.entre?.a || '' }, PARTIEL_E[k], IDX_E) };
  cour[bout] = valeur;
  if (!valeur) { delete PARTIEL_E[k]; v.troncons = null; v.entre = { de: '', a: '', auto: false }; messageE(''); apresChangementE(); return; }
  if (!cour.de || !cour.a || cour.de === '?' || cour.a === '?') { PARTIEL_E[k] = { de: cour.de === '?' ? '' : cour.de, a: cour.a === '?' ? '' : cour.a }; messageE(`${v.nom} : choisissez l’autre carrefour.`); return; }
  const [nd, nomDe] = [cour.de.split('#')[0], cour.de.split('#').slice(1).join('#')], [na, nomA] = [cour.a.split('#')[0], cour.a.split('#').slice(1).join('#')];
  const chemin = nd === na ? [] : G.cheminDansVoie(v.cle, nd, na, IDX_E);
  if (!chemin?.length) { PARTIEL_E[k] = cour; messageE(`${v.nom} : ${nd === na ? 'les deux carrefours sont au même endroit' : 'ces deux carrefours ne sont pas reliés par la voie elle-même'} ; choisissez-en un autre.`); rendreDeviationE(); return; }
  delete PARTIEL_E[k];
  v.troncons = chemin; v.entre = { de: nomDe, a: nomA, auto: false };
  messageE('');
  apresChangementE();
}

// Lot « ergonomie » des arrêtés d'un district (22/12/2026) ----------------------------------------------------------
// Deux parcours, choisis à l'entrée du module et gardés dans le navigateur : « Mairie » (le parcours d'avant) et
// « Service routier (État, département) » : arrêté de l'État d'office, vocabulaire du métier (opération, itinéraire,
// calendrier), modèles du district par type d'opération, reprise d'un arrêté, mesures en tableau, profil du service.
// Changer de parcours recharge la page : la barre des étapes du téléphone (js/mobile.mjs) relit ses libellés.
const CLE_PARCOURS = 'infrabox-publication-arretes-parcours-v1';
const CLE_VUE = 'infrabox-publication-arretes-vue-mesures-v1';
const lireStock = k => { try { return STOCK.getItem(k); } catch { return null; } };
const ecrireStock = (k, v) => { try { STOCK.setItem(k, v); } catch { /* stockage plein ou fermé */ } };
let PARCOURS = null;
const service = () => PARCOURS === 'service';
const ETAPES_SERVICE = { 1: 'Opération et modèle', 2: 'Itinéraire', 3: 'Calendrier', 4: 'Mesures', 5: 'Signature, visas, diffusion', 6: 'Aperçu et téléchargement' };
const TITRES_SERVICE = { 1: 'Quelle opération ?', 3: 'Quand ? Le calendrier', 4: 'Les mesures', 5: 'Signature, visas, diffusion' };
function initParcours() {
  const p = lireStock(CLE_PARCOURS);
  PARCOURS = ['mairie', 'service'].includes(p) ? p : null;
  document.body.classList.toggle('parcours-a-choisir', !PARCOURS);
  document.body.classList.toggle('parcours-service', service());
  $('#entree-parcours').classList.toggle('cache', !!PARCOURS);
  if (!service()) return;
  // habillage du service routier : titre, libellés des étapes, rien de la commune pilote ni des n° de règles
  document.title = 'Rédiger un arrêté d’exploitation de la route (maquette) — InfraCarto';
  const h1 = $('h1'); if (h1?.firstChild) h1.firstChild.textContent = 'Rédiger un arrêté d’exploitation de la route ';
  $('#presentation').textContent = 'Le service routier rédige l’arrêté d’exploitation de sa route pas à pas : itinéraire et points de repère (PR), calendrier des nuits et des jours, mesures en tableau. InfraCarto vérifie sa cohérence et met l’acte en page (le PDF à faire relire, puis à signer, et la version modifiable). Le projet s’enregistre à toute étape (fichier .json).';
  for (const b of $$('#etapes button[data-etape]')) { const n = b.querySelector('.ch-num'); b.textContent = ''; b.append(n, ETAPES_SERVICE[b.dataset.etape]); }
  for (const [k, t] of Object.entries(TITRES_SERVICE)) { const h = $(`#t${k}`); if (h) { const n = h.querySelector('.ch-num'); h.textContent = ''; h.append(n, ` ${t}`); } }
  $('section[data-etape="1"] > p.petit').textContent = 'Arrêté déjà signé à corriger ou à prolonger : « Repartir d’un arrêté », ci-dessous. Projet en cours enregistré plus tôt : « Reprendre un projet (.json) », en haut de la page. Sans compte ni base de données : le fichier se garde sur le poste de l’agent ou dans l’espace partagé du service.';
  $('#note-regles').textContent = 'Points relevés sur le projet : cohérence des PR, des sens et des dates, mentions à compléter, recoupements avec les projets d’arrêtés du réseau chargés. Ils signalent et ne tranchent jamais.';
  if (!etat()) S = nouvelleService();
}
// Arrêté neuf du service routier : arrêté de l'État, avec le profil du service s'il y en a un.
function nouvelleService(modeleId = null) {
  const t = modeleId ? M.nouvelleSaisie(modeleId, { numero: S?.numero || numeroLibre() }) : nouvelle('etat');
  const p = PF.lireProfilStocke(STOCK);
  if (p) { PF.appliquerProfil(t, p); if (!BROUILLON) appliquerImageProfil(p); }
  return t;
}
function appliquerImageProfil(p) { if (p?.image) ecrireChoix(STOCK, 'etat', p.image); }
$('#entree-parcours').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-parcours]');
  if (!b) return;
  // Le service routier et la commune pilote ont le même brouillon : l'arrêté du maire commencé ne s'efface pas sans le dire.
  const avant = b.dataset.parcours === 'service' ? B.lireBrouillon(STOCK) : null;
  if (avant && !M.estEtat(avant)) {
    if (B.brouillonCommence(avant) && !confirm(`Un arrêté du maire est commencé dans ce navigateur : ${B.resumeBrouillon(avant)}. Le parcours du service routier l’efface. Continuer ?`)) return;
    B.effacerBrouillon(STOCK);
  }
  ecrireStock(CLE_PARCOURS, b.dataset.parcours);
  location.reload();
});
$('#changer-parcours').addEventListener('click', () => {
  try { STOCK.removeItem(CLE_PARCOURS); } catch { /* rien */ }
  initParcours(); window.scrollTo({ top: 0 });
});

// Objet lu dans sa phrase, et sens des routes -----------------------------------------------------------------------
const phraseObjet = ex => `Se lit dans l’acte : « ${E.cadreTexte(ex)}, des mesures particulières d’exploitation sont mises en œuvre… »`;
// Options du sens : les deux sens, ou un sens nommé par les bouts de la route (ordre des PR) ; les sens d'avant (1, 2,
// PR croissants) restent proposés quand la saisie les porte.
function optionsSens(route, actuel, r = null) {
  const x = r || (S.exploitation.routes || []).find(y => y.route === route) || {};
  const de = String(x.de || '').trim(), vers = String(x.vers || '').trim();
  const l = [['deux', 'les deux sens'],
    ['pr-croissants', de && vers ? `${de} → ${vers} (PR croissants)` : 'PR croissants'],
    ['pr-decroissants', de && vers ? `${vers} → ${de} (PR décroissants)` : 'PR décroissants']];
  if (!service() || !['deux', 'pr-croissants', 'pr-decroissants'].includes(actuel)) for (const [k, t] of Object.entries(E.SENS)) if (k !== 'deux' && (!service() || k === actuel)) l.push([k, t]);
  return l;
}
function alerteSensRoute(r) {
  const d = E.sensDesPR(r.pr_de, r.pr_a);
  if (d && E.SENS_PR[r.sens] && d !== r.sens) return `Attention : PR ${r.pr_de} → ${r.pr_a} dans l’ordre ${d === 'pr-croissants' ? 'croissant' : 'décroissant'}, sens choisi contraire. Vérifiez l’un ou l’autre.`;
  if (E.SENS_PR[r.sens] && d) return 'Sens déduit de l’ordre des PR.';
  return '';
}

// Étape 1 : repartir d'un arrêté, modèles du district -----------------------------------------------------------------
let REPRISE = { mode: 'annule-remplace', message: '', prolonger: false };
function rendreDistrict() {
  const b = $('#bloc-district');
  b.classList.toggle('cache', !service());
  $('#bloc-autorite').classList.toggle('cache', service());
  if (!service()) return;
  b.innerHTML = `<fieldset><legend>Modèles du district</legend>
      <p class="petit">Un arrêté-type par opération, à adapter : routes, PR, calendrier et mesures sont préremplis avec des valeurs d’exemple (route A00, Ville-Nord, Ville-Sud).</p>
      <div class="boutons-ex modeles-district">${PF.MODELES_DISTRICT.map(d => `<button type="button" class="ch-b2" data-district="${esc(d.id)}" title="${esc(d.aide)}">${esc(d.libelle)}</button>`).join('')}</div></fieldset>
    <fieldset><legend>Repartir d’un arrêté</legend>
      <div class="cases" role="radiogroup" aria-label="Forme de la reprise">${Object.entries(PF.REPRISES).map(([k, x]) => `<label><input type="radio" name="reprise" value="${k}" ${REPRISE.mode === k ? 'checked' : ''}> ${esc(x.libelle)} <span class="petit">(${esc(x.aide)})</span></label>`).join('')}</div>
      <div class="boutons-ex"><button type="button" class="ch-b2" id="choisir-reprise">Choisir le projet (.json) de l’arrêté</button><input type="file" id="fichier-reprise" accept=".json,application/json" class="cache" aria-label="Projet de l’arrêté à reprendre"></div>
      ${REPRISE.prolonger ? `<div class="formulaire"><label>Prolonger jusqu’au <input type="date" id="fin-prolongation" value="${esc(S.periode.fin || '')}"></label></div>` : ''}
      <p class="petit" role="status" id="etat-reprise">${esc(REPRISE.message)}</p></fieldset>`;
}
$('#bloc-district').addEventListener('click', ev => {
  const d = ev.target.closest('button[data-district]');
  if (d) {
    S = PF.saisieDistrict(d.dataset.district, { numero: S.numero || numeroLibre(), profil: PF.lireProfilStocke(STOCK) });
    appliquerImageProfil(PF.lireProfilStocke(STOCK));
    REPRISE = { ...REPRISE, prolonger: false, message: `Modèle « ${PF.MODELES_DISTRICT.find(x => x.id === d.dataset.district).libelle} » appliqué : adaptez l’itinéraire (étape 2), le calendrier (étape 3) et les mesures (étape 4).` };
    rendre1(); maj(); return;
  }
  if (ev.target.closest('#choisir-reprise')) $('#fichier-reprise').click();
});
$('#bloc-district').addEventListener('change', async ev => {
  const t = ev.target;
  if (t.name === 'reprise') { REPRISE.mode = t.value; return; }
  if (t.id === 'fin-prolongation') { if (PF.prolongerJusquau(S, t.value)) { REPRISE.message = `Fin repoussée au ${M.dateLongue(t.value)} : vérifiez le calendrier (étape 3).`; $('#etat-reprise').textContent = REPRISE.message; maj(); } return; }
  if (t.id !== 'fichier-reprise') return;
  const f = t.files?.[0];
  t.value = '';
  if (!f) return;
  let texte = '';
  try { texte = await f.text(); } catch { REPRISE.message = 'Lecture du fichier impossible.'; rendreDistrict(); return; }
  const r = P.lireProjet(texte, {});
  if (!r.ok) { REPRISE.message = `${r.message}${r.erreurs?.length ? ` (${r.erreurs.slice(0, 2).join(' ; ')})` : ''}`; rendreDistrict(); return; }
  if (r.saisie.autorite !== 'etat') { REPRISE.message = 'Ce projet est un arrêté du maire : la reprise du service routier ne lit que les arrêtés de l’État.'; rendreDistrict(); return; }
  const ancien = r.saisie.numero;
  S = PF.reprendre(r.saisie, REPRISE.mode, { numero: numeroLibre() });
  REPRISE.prolonger = REPRISE.mode === 'prolongation';
  REPRISE.message = `${PF.REPRISES[REPRISE.mode].libelle} de l’arrêté n° ${ancien || '(sans n°)'} : nouveau n° ${S.numero}${REPRISE.mode === 'nouvelle' ? ', dates à saisir (étape 3)' : REPRISE.mode === 'prolongation' ? ', indiquez la nouvelle fin ci-dessous' : ', corrigez ce qui doit l’être'}.`;
  rendre1(); maj();
});

// Étape 3 : calendrier des plages -------------------------------------------------------------------------------------
function rendreCalendrier() {
  const b = $('#bloc-calendrier'), ex = etat() ? completerEx(S.exploitation) : null;
  const montre = service() && S.type === 'temporaire';
  b.classList.toggle('cache', !montre);
  const calcule = montre && ex.plages.length && !ex.periode_manuelle;
  $('#periode-temporaire').classList.toggle('masque-calendrier', !!calcule);
  $('#bloc-jours-heures').classList.toggle('masque-calendrier', !!(montre));
  if (!montre) return;
  const jours = (p, i) => `<div class="cases jours-plage">${M.JOURS.map(j => `<label><input type="checkbox" data-cal-jour="${i}" value="${j}" ${(p.jours || []).includes(j) ? 'checked' : ''}> ${j.slice(0, 3)}.</label>`).join('')}<label><input type="checkbox" data-cal="${i}.hors_feries" ${p.hors_feries ? 'checked' : ''}> hors jours fériés</label></div>`;
  b.innerHTML = `<p class="petit">Une plage = des nuits, des jours ou une période continue, en une ou plusieurs fenêtres de dates. Chaque mesure (étape 4) se rattache à une plage ; la période de l’arrêté se calcule d’après les plages. Une nuit se saisit par son premier soir et son dernier soir : 21 h → 6 h passe minuit.</p>
    <ol class="plages-cal">${ex.plages.map((p, i) => `<li class="plage-cal"><fieldset><legend>Plage ${esc(p.id)}</legend><div class="formulaire">
      <label>Type <select data-cal="${i}.type">${Object.entries(CAL.TYPES_PLAGE).map(([k, x]) => `<option value="${k}" ${p.type === k ? 'selected' : ''}>${esc(x.libelle)}</option>`).join('')}</select></label>
      <label>${p.type === 'continu' ? 'De' : p.type === 'nuits' ? 'Chaque nuit de' : 'Chaque jour de'} <input type="time" data-cal="${i}.de" value="${esc(p.de)}"></label><label>à <input type="time" data-cal="${i}.a" value="${esc(p.a)}"></label>
      ${p.type === 'nuits' ? `<label>Partie de nuit <select data-cal="${i}.partie">${Object.entries(CAL.PARTIES).map(([k, x]) => `<option value="${k}" ${p.partie === k ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : ''}</div>
      <ul class="fenetres-cal">${p.fenetres.map((f, k) => `<li class="formulaire"><label>${p.type === 'nuits' ? 'Du soir du' : 'Du'} <input type="date" data-cal="${i}.fenetres.${k}.du" value="${esc(f.du)}"></label><label>${p.type === 'nuits' ? 'au soir du' : 'au'} <input type="date" data-cal="${i}.fenetres.${k}.au" value="${esc(f.au)}"></label>${p.fenetres.length > 1 ? `<span class="outils"><button type="button" data-cal-action="retirer-fenetre:${i}.${k}" aria-label="Retirer la fenêtre ${k + 1}">×</button></span>` : ''}</li>`).join('')}</ul>
      ${p.type !== 'continu' ? jours(p, i) : ''}
      <p class="apercu-article">${esc(CAL.plageTexte(p))}</p>
      <div class="boutons-ex">${p.fenetres.length < CAL.MAX_FENETRES ? `<button type="button" class="ch-b2" data-cal-action="ajouter-fenetre:${i}">Ajouter des dates</button>` : ''}
        ${p.type === 'nuits' && !p.partie ? `<button type="button" class="ch-b2" data-cal-action="scinder:${i}">Scinder en deux parties de nuit</button>` : ''}
        <button type="button" class="ch-b2" data-cal-action="dupliquer:${i}">Dupliquer</button>
        <button type="button" class="ch-b2" data-cal-action="retirer:${i}">Retirer</button></div></fieldset></li>`).join('')}</ol>
    ${ex.plages.length < CAL.MAX_PLAGES ? `<div class="boutons-ex"><span class="petit">Ajouter une plage :</span>${Object.entries(CAL.TYPES_PLAGE).map(([k, x]) => `<button type="button" class="ch-b2" data-cal-action="ajouter:${k}">+ ${esc(x.libelle)}</button>`).join('')}</div>` : ''}
    ${ex.plages.length ? `<p class="apercu-article" id="periode-calculee"></p><label class="case"><input type="checkbox" data-cal-manuelle ${ex.periode_manuelle ? 'checked' : ''}> Fixer la période de l’arrêté à la main</label>` : ''}`;
  majPeriodeCalculee();
}
function majPeriodeCalculee() {
  const el = $('#periode-calculee');
  if (!el || !etat()) return;
  const p = CAL.periodeDesPlages(S.exploitation.plages);
  el.classList.toggle('cache', !!p && !S.exploitation.periode_manuelle);  // calculée : l'aperçu « Période : … » la dit déjà
  el.textContent = !p ? 'Période de l’arrêté : indiquez les dates des plages.' : S.exploitation.periode_manuelle ? `Période d’après les plages : ${M.periodeTexte({ ...S, periode: { ...S.periode, mode: 'continu', ...p } })} (fixée à la main ci-dessous).` : `Période de l’arrêté, calculée d’après les plages : ${M.periodeTexte(S)}.`;
}
function cheminCal(chemin) {
  const k = chemin.split('.').map(x => (/^\d+$/.test(x) ? Number(x) : x));
  let o = S.exploitation.plages;
  for (const x of k.slice(0, -1)) o = o?.[x];
  return o && typeof o === 'object' && Object.hasOwn(o, k[k.length - 1]) ? [o, k[k.length - 1]] : [null, null];
}
function saisieCal(ev) {
  if (!etat()) return;
  const t = ev.target, ex = S.exploitation;
  if (t.dataset.calManuelle !== undefined) { ex.periode_manuelle = t.checked; rendre3(); maj(); return; }
  if (t.dataset.calJour !== undefined) {
    const p = ex.plages[Number(t.dataset.calJour)];
    if (p && M.JOURS.includes(t.value)) p.jours = M.JOURS.filter(j => (j === t.value ? t.checked : (p.jours || []).includes(j)));
    maj(); rendreApercusCal(); return;
  }
  if (!t.dataset.cal) return;
  const [o, k] = cheminCal(t.dataset.cal);
  if (!o) return;
  o[k] = t.type === 'checkbox' ? t.checked : t.value;
  if (k === 'type' && o.type !== 'nuits') o.partie = '';
  if (k === 'type' || k === 'partie') { rendre3(); maj(); return; }
  maj(); rendreApercusCal();
}
// Les phrases de chaque plage, sans redessiner les champs (la saisie en cours garde la main).
function rendreApercusCal() {
  $$('#bloc-calendrier .plage-cal').forEach((li, i) => { const p = S.exploitation.plages[i], el = li.querySelector('.apercu-article'); if (p && el) el.textContent = CAL.plageTexte(p); });
  majPeriodeCalculee();
}
$('#bloc-calendrier').addEventListener('input', ev => { if (ev.target.type !== 'checkbox' && ev.target.tagName !== 'SELECT') saisieCal(ev); });
$('#bloc-calendrier').addEventListener('change', ev => { if (ev.target.type === 'checkbox' || ev.target.tagName === 'SELECT') saisieCal(ev); });
$('#bloc-calendrier').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-cal-action]');
  if (!b || !etat()) return;
  const ex = S.exploitation, [action, arg] = b.dataset.calAction.split(':');
  const [i, k] = String(arg).split('.').map(Number);
  if (action === 'ajouter') {
    const p = CAL.nouvellePlage(arg, ex.plages);
    // premières dates proposées : celles de la plage précédente, ou la période déjà saisie
    const prec = ex.plages[ex.plages.length - 1];
    if (prec) p.fenetres = structuredClone(prec.fenetres);
    else if (M.dateValide(S.periode.debut)) p.fenetres = [{ du: S.periode.debut, au: p.type === 'nuits' && M.dateValide(S.periode.fin) && S.periode.fin > S.periode.debut ? CAL.plusJours(S.periode.fin, -1) : S.periode.fin || '' }];
    ex.plages.push(p);
    // la première plage : les séquences sans plage ni dates propres s'y rattachent
    if (ex.plages.length === 1) for (const q of ex.sequences) if (!q.plage && !q.debut && !q.nuit_de) q.plage = p.id;
  } else if (action === 'retirer') {
    const id = ex.plages[i]?.id;
    ex.plages.splice(i, 1);
    for (const q of ex.sequences) if (q.plage === id) q.plage = ex.plages[0]?.id || '';
  } else if (action === 'dupliquer') { if (ex.plages[i]) ex.plages.splice(i + 1, 0, { ...structuredClone(ex.plages[i]), id: CAL.idLibre(ex.plages) }); }
  else if (action === 'scinder') CAL.scinderNuit(ex.plages, ex.plages[i]?.id);
  else if (action === 'ajouter-fenetre') ex.plages[i]?.fenetres.push({ du: '', au: '' });
  else if (action === 'retirer-fenetre') ex.plages[i]?.fenetres.splice(k, 1);
  rendre3(); maj();
});

// Étape 4 : les mesures en tableau ------------------------------------------------------------------------------------
// Au bureau, un tableau (une ligne par mesure) ; au téléphone, une carte repliable par ligne. Le formulaire d'avant
// (séquences) reste au choix.
const ecranEtroit = window.matchMedia('(max-width: 639.98px)');
const vueTableau = () => etat() && (lireStock(CLE_VUE) || (service() ? 'tableau' : 'formulaire')) === 'tableau';
ecranEtroit.addEventListener?.('change', () => { if (ETAPE === 4 && vueTableau()) rendreTableau(); });
let NOTES_COLLAGE = [], COLLAGE_OUVERT = false;
function cellule(k, l, cle) {
  const ex = S.exploitation, m = l.m, routes = (ex.routes || []).map(r => r.route).filter(Boolean);
  const nom = `Ligne ${k + 1}, ${TM.COLONNES.find(c => c.cle === cle)?.libelle || cle}`;
  const sel = (opts, v) => `<select data-tm="${k}.${cle}" aria-label="${esc(nom)}">${opts.map(([x, t]) => `<option value="${esc(x)}" ${String(v) === String(x) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const txt = (v, max, place = '', classe = '') => `<input type="text" data-tm="${k}.${cle}" value="${esc(v ?? '')}" maxlength="${max}" placeholder="${esc(place)}" aria-label="${esc(nom)}"${classe ? ` class="${classe}"` : ''}>`;
  if (cle === 'plage') return sel([['', '(période)'], ...(ex.plages || []).map(p => [p.id, p.id])], l.plage);
  if (cle === 'route') return sel((routes.length ? routes : ['']).map(r => [r, r || '(étape 2)']), l.route);
  if (cle === 'sens') return sel(optionsSens(l.route, l.sens), l.sens);
  if (cle === 'type') return sel(Object.entries(E.MESURES).map(([x, d]) => [x, d.libelle]), m.type);
  if (cle === 'pr_de' || cle === 'pr_a') return txt(m[cle], LX.ex_pr, cle === 'pr_de' ? '10+000' : '(facultatif)', 'pr');
  if (cle === 'valeur') {
    const d = E.MESURES[m.type] || E.MESURES.libre;
    if (Array.isArray(d.valeur)) return sel(d.valeur.map(v => [v, v]), m.valeur);
    if (d.valeur === 'nombre') return `<input type="number" data-tm="${k}.valeur" value="${esc(m.valeur ?? '')}" step="any" min="0" aria-label="${esc(nom)} (${esc(d.unite || '')})" class="nombre"> <span class="petit">${esc(d.unite || '')}</span>${d.poids
      ? ` <select data-tm="${k}.poids" aria-label="Ligne ${k + 1}, poids visé" class="poids">${[['', 'PTAC'], ...Object.entries(E.POIDS).filter(([x]) => x !== 'ptac').map(([x, p]) => [x, p.libelle])].map(([x, t]) => `<option value="${esc(x)}" ${String(m.poids || '') === x ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}`;
    if (d.valeur === 'texte') return txt(m.valeur, LX.ex_long, d.exemple || '');
    return '<span class="petit gris">—</span>';
  }
  if (cle === 'echangeur') return txt(m.echangeur, LX.ex_court, 'échangeur n° 00');
  if (cle === 'deviation') return txt(m.deviation, LX.ex_moyen, m.type === 'coupure' || m.type === 'bretelle' ? 'par la sortie n° 00…' : '');
  if (cle === 'precision') return txt(m.precision, LX.ex_long, m.type === 'libre' ? 'texte de la mesure' : '');
  if (cle === 'titre') return txt(l.titre, LX.ex_court, 'Phase 1');
  return '';
}
function rendreTableau() {
  const b = $('#bloc-tableau');
  const montre = etat() && !!S.modele;
  b.classList.toggle('cache', !montre);
  if (!montre) return;
  const ex = completerEx(S.exploitation), tab = vueTableau();
  const choix = `<div class="cases vue-mesures" role="radiogroup" aria-label="Présentation de la saisie des mesures"><label><input type="radio" name="vue-mesures" value="tableau" ${tab ? 'checked' : ''}> Tableau (une ligne par mesure)</label><label><input type="radio" name="vue-mesures" value="formulaire" ${tab ? '' : 'checked'}> Formulaire par séquence</label></div>`;
  if (!tab) { b.innerHTML = choix; return; }
  const lignes = TM.lignesDe(ex), phases = lignes.some(l => l.titre);
  const cles = [...(phases ? ['titre'] : []), ...TM.COLONNES.map(c => c.cle)];
  const libelle = c => (c === 'titre' ? 'Phase' : TM.COLONNES.find(x => x.cle === c).libelle);
  const alerte = new Set(TM.controlesSens(ex).map(c => c.id).filter(id => id.startsWith('sens-pr-')).map(id => Number(id.slice(8))));
  const outils = k => `<span class="outils">${k ? `<button type="button" data-tm-action="monter:${k}" aria-label="Monter la ligne ${k + 1}">↑</button>` : ''}${k < lignes.length - 1 ? `<button type="button" data-tm-action="descendre:${k}" aria-label="Descendre la ligne ${k + 1}">↓</button>` : ''}<button type="button" data-tm-action="dupliquer:${k}" aria-label="Dupliquer la ligne ${k + 1}">⧉</button><button type="button" data-tm-action="retirer:${k}" aria-label="Retirer la ligne ${k + 1}">×</button></span>`;
  const resume = (l, k) => `${k + 1}. ${[l.plage, l.route, [l.m.pr_de, l.m.pr_a].filter(Boolean).join(' → '), (E.MESURES[l.m.type] || E.MESURES.libre).libelle].filter(Boolean).join(' · ')}`;
  const corps = ecranEtroit.matches
    ? `<ol class="cartes-mesures">${lignes.map((l, k) => `<li><details class="carte-mesure${alerte.has(k) ? ' alerte' : ''}" data-ligne="${k}"><summary>${esc(resume(l, k))}${alerte.has(k) ? ' <span class="petit">(sens à vérifier)</span>' : ''}</summary>
        <div class="formulaire">${cles.map(c => `<label>${esc(libelle(c))} ${cellule(k, l, c)}</label>`).join('')}</div>${outils(k)}</details></li>`).join('')}</ol>`
    : (() => {
      // au bureau : la ligne de la mesure, puis, dessous, ses compléments (échangeur, déviation, précision) : le tableau
      // tient dans la colonne sans défilement de côté
      const haut = cles.filter(c => !['echangeur', 'deviation', 'precision'].includes(c)), bas = ['echangeur', 'deviation', 'precision'];
      return `<div class="defile-tableau"><table class="tableau-mesures"><thead><tr><th scope="col">N°</th>${haut.map(c => `<th scope="col">${esc(libelle(c))}</th>`).join('')}<th scope="col"><span class="cache-visuel">Actions</span></th></tr></thead>
        ${lignes.map((l, k) => `<tbody class="ligne-mesure${alerte.has(k) ? ' alerte' : ''}"><tr><th scope="row" rowspan="2">${k + 1}</th>${haut.map(c => `<td class="c-${c}">${cellule(k, l, c)}</td>`).join('')}<td rowspan="2">${outils(k)}</td></tr>
          <tr class="complements"><td colspan="${haut.length}"><div class="complements-mesure">${bas.map(c => `<label class="c-${c}">${esc(libelle(c))} ${cellule(k, l, c)}</label>`).join('')}</div></td></tr></tbody>`).join('')}</table></div>`;
    })();
  b.innerHTML = `${choix}<p class="petit">Une ligne par mesure. Le sens se déduit de l’ordre des PR (PR de début puis de fin) ; une ligne dont le sens contredit les PR est signalée. Les lignes voisines de même plage, route, sens${phases ? ' et phase' : ''} forment un paragraphe de l’acte.</p>
    ${corps}
    <div class="boutons-ex"><button type="button" class="ch-b2" data-tm-action="ajouter">Ajouter une ligne</button>
      <button type="button" class="ch-b2" data-tm-action="coller-ouvrir" aria-expanded="${COLLAGE_OUVERT}">Coller depuis un tableur</button>
      ${phases ? '' : '<button type="button" class="ch-b2" data-tm-action="phases">Ajouter une colonne « Phase »</button>'}</div>
    <div class="collage${COLLAGE_OUVERT ? '' : ' cache'}"><label class="large">Lignes copiées d’un tableur (colonnes séparées par des tabulations ou des « ; » ; en-tête facultatif : ${esc(TM.COLONNES.map(c => c.libelle).join(', '))})
      <textarea id="zone-collage" rows="5" maxlength="60000"></textarea></label>
      <div class="boutons-ex"><button type="button" class="ch-b1" data-tm-action="coller">Ajouter ces lignes</button></div></div>
    <ul class="petit notes-collage" role="status">${NOTES_COLLAGE.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
}
function saisieTableau(ev) {
  const t = ev.target;
  if (t.name === 'vue-mesures') { ecrireStock(CLE_VUE, t.value); rendre4(); return; }
  if (!t.dataset.tm || !etat()) return;
  const [k, cle] = t.dataset.tm.split('.'), ex = S.exploitation;
  const l = TM.modifierLigne(ex, Number(k), cle, t.value);
  if (!l) return;
  if (['type', 'route', 'sens', 'plage', 'titre'].includes(cle) && ev.type === 'change') { maj(); rendreTableau(); return; }
  if (cle === 'pr_de' || cle === 'pr_a') {
    const sel = $(`#bloc-tableau select[data-tm="${k}.sens"]`); if (sel && sel.value !== l.sens) sel.value = l.sens;
    const alerte = TM.controlesSens(ex).some(c => c.id === `sens-pr-${k}`);
    t.closest('tbody.ligne-mesure, details')?.classList.toggle('alerte', alerte);
  }
  maj();
}
$('#bloc-tableau').addEventListener('input', ev => { if (ev.target.tagName !== 'SELECT' && ev.target.type !== 'radio' && ev.target.id !== 'zone-collage') saisieTableau(ev); });
$('#bloc-tableau').addEventListener('change', ev => { if (ev.target.tagName === 'SELECT' || ev.target.type === 'radio') saisieTableau(ev); });
$('#bloc-tableau').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-tm-action]');
  if (!b || !etat()) return;
  const ex = S.exploitation, [action, arg] = b.dataset.tmAction.split(':'), k = Number(arg);
  let focus = null;
  if (action === 'ajouter') focus = TM.ajouterLigne(ex);
  else if (action === 'dupliquer') focus = TM.dupliquerLigne(ex, k);
  else if (action === 'retirer') TM.retirerLigne(ex, k);
  else if (action === 'monter') TM.deplacerLigne(ex, k, -1);
  else if (action === 'descendre') TM.deplacerLigne(ex, k, 1);
  else if (action === 'phases') { const l = TM.lignesDe(ex); if (l.length) TM.modifierLigne(ex, 0, 'titre', 'Phase 1'); }
  else if (action === 'coller-ouvrir') { COLLAGE_OUVERT = !COLLAGE_OUVERT; rendreTableau(); if (COLLAGE_OUVERT) $('#zone-collage')?.focus(); return; }
  else if (action === 'coller') {
    const r = TM.collerLignes(ex, $('#zone-collage').value);
    NOTES_COLLAGE = [`${r.ajoutees} ligne${r.ajoutees > 1 ? 's' : ''} ajoutée${r.ajoutees > 1 ? 's' : ''}${r.remplace ? ' (elles remplacent la ligne vide du modèle)' : ''}.`, ...r.notes.slice(0, 12)];
    if (r.ajoutees) COLLAGE_OUVERT = false;
  }
  rendreTableau(); rendreSequences(); maj();
  if (focus !== null && focus >= 0) {
    const d = $(`#bloc-tableau details[data-ligne="${focus}"]`); if (d) d.open = true;
    $(`#bloc-tableau [data-tm^="${focus}."]`)?.focus();
  }
});

// Étape 5 : profil du service -----------------------------------------------------------------------------------------
let ETAT_PROFIL = '';
function rendreProfil() {
  const b = $('#bloc-profil');
  b.classList.toggle('cache', !(service() && etat()));
  if (!(service() && etat())) return;
  const p = PF.lireProfilStocke(STOCK);
  b.innerHTML = `<fieldset class="schemas-ex"><legend>Profil du service</legend>
    <p class="petit">En-tête, image en tête, références des délégations, signataire, visas du district, diffusion et ampliation, intervenants : saisis une fois, gardés dans ce navigateur et appliqués à chaque arrêté neuf. Exportez le profil (.json) pour le passer aux autres agents du district.</p>
    <p class="petit">${p ? `Profil gardé : <strong>${esc(p.nom || 'sans nom')}</strong>.` : 'Aucun profil gardé dans ce navigateur.'}</p>
    <div class="formulaire"><label>Nom du profil <input type="text" id="nom-profil" maxlength="120" value="${esc(p?.nom || '')}" placeholder="District de Ville-Nord"></label></div>
    <div class="boutons-ex"><button type="button" class="ch-b2" data-profil="retenir">Retenir ces réglages comme profil</button>
      ${p ? '<button type="button" class="ch-b2" data-profil="appliquer">Appliquer le profil à cet arrêté</button><button type="button" class="ch-b2" data-profil="exporter">Exporter le profil (.json)</button>' : ''}
      <button type="button" class="ch-b2" data-profil="importer">Importer un profil (.json)</button><input type="file" id="fichier-profil" accept=".json,application/json" class="cache" aria-label="Profil du service à importer">
      ${p ? '<button type="button" class="ch-b2" data-profil="oublier">Oublier le profil</button>' : ''}</div>
    <p class="petit" role="status" id="etat-profil">${esc(ETAT_PROFIL)}</p></fieldset>`;
}
$('#bloc-profil').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-profil]');
  if (!b || !etat()) return;
  const a = b.dataset.profil;
  if (a === 'retenir') {
    const p = PF.profilDepuisSaisie(S, { nom: $('#nom-profil').value.trim(), image: lireChoix(STOCK, 'etat') });
    ETAT_PROFIL = PF.ecrireProfil(STOCK, p) ? 'Profil retenu : il sera appliqué aux prochains arrêtés de ce navigateur.' : 'Profil non gardé : le navigateur refuse de l’enregistrer (mémoire pleine ou navigation privée). Utilisez « Exporter le profil ».';
  } else if (a === 'appliquer') {
    const p = PF.lireProfilStocke(STOCK);
    const faits = p ? PF.appliquerProfil(S, p) : [];
    appliquerImageProfil(p);
    ETAT_PROFIL = faits.length ? `Profil appliqué (${faits.length} rubrique${faits.length > 1 ? 's' : ''} mise${faits.length > 1 ? 's' : ''} à jour).` : 'Profil appliqué : rien ne changeait.';
    rendre5(); maj(); return;
  } else if (a === 'exporter') {
    const p = PF.lireProfilStocke(STOCK);
    if (p) telecharger(`profil-${(p.nom || 'service').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'service'}.json`, new Blob([PF.profilVersJSON(p)], { type: 'application/json' }));
    ETAT_PROFIL = 'Profil exporté.';
  } else if (a === 'importer') { $('#fichier-profil').click(); return; }
  else if (a === 'oublier') { PF.effacerProfil(STOCK); ETAT_PROFIL = 'Profil oublié dans ce navigateur (l’arrêté en cours n’est pas modifié).'; }
  rendreProfil();
});
$('#bloc-profil').addEventListener('change', async ev => {
  if (ev.target.id !== 'fichier-profil') return;
  const f = ev.target.files?.[0];
  ev.target.value = '';
  if (!f) return;
  if (f.size > PF.TAILLE_PROFIL) { ETAT_PROFIL = 'Fichier trop gros : ce n’est pas un profil de service.'; rendreProfil(); return; }
  let texte = '';
  try { texte = await f.text(); } catch { ETAT_PROFIL = 'Lecture du fichier impossible.'; rendreProfil(); return; }
  const r = PF.lireProfil(texte);
  if (!r.ok) { ETAT_PROFIL = `${r.message}${r.erreurs?.length ? ` (${r.erreurs.slice(0, 2).join(' ; ')})` : ''}`; rendreProfil(); return; }
  ETAT_PROFIL = PF.ecrireProfil(STOCK, r.profil) ? `Profil « ${r.profil.nom || 'sans nom'} » importé et gardé ; « Appliquer le profil » le porte sur cet arrêté.` : 'Profil lu, mais le navigateur refuse de le garder (mémoire pleine ou navigation privée).';
  rendreProfil();
});

// Contrôles (colonne de droite) ---------------------------------------------------------------------------------
const CLASSE = { bloquant: 'ch-bloquant', 'à vérifier': 'ch-a-verifier', information: 'ch-conseil' };
function rendreControles() {
  const n = compter(C);
  $('#compteurs').innerHTML = !COMMENCE ? '<span class="petit">Saisie pas encore commencée</span>' : `<span class="compteur bloquant">${n.bloquant} bloquant${n.bloquant > 1 ? 's' : ''}</span><span class="compteur verifier">${n['à vérifier']} à vérifier</span><span class="compteur info">${n.information} information${n.information > 1 ? 's' : ''}</span>`;
  const ordre = { bloquant: 0, 'à vérifier': 1, information: 2 };
  $('#liste-controles').innerHTML = [...C].sort((a, b) => ordre[a.niveau] - ordre[b.niveau] || a.etape - b.etape).map((c, i) => `<div class="ch-encadre controle ${CLASSE[COMMENCE ? c.niveau : 'information']}">
    ${c.regle === 'Recoupement' ? '<span class="regle">Même lieu, même période</span> ' : ''}${esc(c.message)}
    <div>${(c.actions || []).map(a => `<button type="button" data-action="${esc(a.type)}" data-numero="${esc(a.numero)}" data-id="${esc(a.id || '')}">${esc(a.libelle)}</button>`).join('')}
    <button type="button" class="aller" data-aller="${c.etape}">étape ${c.etape}</button></div></div>`).join('') || '<p class="petit">Aucun point relevé.</p>';
  $$('#etapes button').forEach(b => { b.dataset.etat = b.classList.toggle('a-des-blocages', COMMENCE && C.some(c => c.niveau === 'bloquant' && c.etape === Number(b.dataset.etape))) ? 'manque' : ''; });
}
$('#liste-controles').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.aller) allerA(Number(b.dataset.aller));
  else if (b.dataset.action === 'abroger') {
    if (!S.abroge.map(cleNum).includes(cleNum(b.dataset.numero))) S.abroge.push(b.dataset.numero);
    if (ETAPE === 5) rendreAbrogeables();
    maj(true);
  } else if (b.dataset.action === 'voir') montrerArrete(b.dataset.id);
});

demarrer();
