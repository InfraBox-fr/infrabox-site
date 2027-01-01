// Profil du service routier, reprise d'un arrêté et modèles du district (lot « ergonomie », 22/12/2026). Pur.
//
// Profil : ce qu'un district écrit à l'identique dans tous ses arrêtés (en-tête, image en tête, références des
// délégations, signataire et formule, visas du district, diffusion et ampliation, intervenants, signalisation). Saisi
// une fois, gardé dans le navigateur, exporté en .json pour le passer aux autres agents du district, appliqué d'un
// geste à un arrêté neuf. Le fichier n'est relu qu'à travers le lecteur strict des projets (projet.mjs) : un profil qui
// ne passerait pas dans un projet est refusé entier.
//
// Reprise : un projet enregistré (.json) devient le point de départ d'un arrêté nouveau qui l'annule et le remplace,
// le prolonge, ou reprend son dispositif pour une nouvelle opération.
//
// Modèles du district : des arrêtés-types GÉNÉRIQUES par type d'opération, rédigés d'après la typologie des arrêtés
// d'exploitation (aucune copie d'acte, valeurs inventées : route « A00 », villes « Ville-Nord », « Ville-Sud »).
import { nouvelleSaisie } from './modeles.mjs';
import { nouvelleMesure as mes, nouvelleSequence } from './exploitation.mjs';
import { nouvellePlage } from './calendrier.mjs';
import { projetVersJSON, lireProjet } from './projet.mjs';

export const CLE_PROFIL = 'infrabox-publication-arretes-profil-v1';
export const FORMAT_PROFIL = 'infrabox-profil-service';
export const VERSION_PROFIL = 1;
export const TAILLE_PROFIL = 2 * 1024 * 1024;   // l'image en tête compte pour l'essentiel
// Champs de l'exploitation portés par le profil, et champs de la saisie.
export const CHAMPS_PROFIL_EX = ['service', 'prefet', 'fait_a', 'proposition', 'tribunal', 'signature', 'references', 'visas_liste',
  'diffusion', 'intervenants', 'tableaux_intervenants', 'guide', 'gamme', 'classe', 'crs', 'responsabilite', 'departements'];
export const CHAMPS_PROFIL = ['nom', 'exploitation', 'signataire', 'visas_libres', 'image'];

// Profil d'après la saisie en cours (et le choix d'image en tête de l'État).
export function profilDepuisSaisie(s, { nom = '', image = null } = {}) {
  const ex = s?.exploitation || {};
  const p = { nom: String(nom || '').slice(0, 120), exploitation: {}, signataire: s?.signataire || 'etat-chef', visas_libres: structuredClone(s?.visas?.libres || []), image: null };
  for (const k of CHAMPS_PROFIL_EX) if (Object.hasOwn(ex, k)) p.exploitation[k] = structuredClone(ex[k]);
  if (image && image.mode === 'depose') p.image = { mode: 'depose', dataUrl: image.dataUrl, largeur: image.largeur, hauteur: image.hauteur, nom: String(image.nom || '').slice(0, 120) };
  else if (image && image.mode === 'retire') p.image = { mode: 'retire' };
  return p;
}
// Applique le profil à une saisie de l'État (en place) : rend la liste des champs changés.
export function appliquerProfil(s, p) {
  if (!s?.exploitation || !p) return [];
  const faits = [];
  for (const k of CHAMPS_PROFIL_EX) if (p.exploitation && Object.hasOwn(p.exploitation, k)) {
    if (JSON.stringify(s.exploitation[k]) !== JSON.stringify(p.exploitation[k])) faits.push(k);
    s.exploitation[k] = structuredClone(p.exploitation[k]);
  }
  if (p.signataire && p.signataire !== s.signataire) { s.signataire = p.signataire; faits.push('signataire'); }
  if (Array.isArray(p.visas_libres) && p.visas_libres.length) { s.visas = { ...(s.visas || {}), libres: structuredClone(p.visas_libres) }; faits.push('visas'); }
  return faits;
}
// Le profil se vérifie en passant par un projet complet, relu par le lecteur strict des projets.
function verifier(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, message: 'Profil illisible.' };
  const inconnus = Object.keys(p).filter(k => !CHAMPS_PROFIL.includes(k));
  if (inconnus.length) return { ok: false, message: `Champ inconnu dans le profil : « ${inconnus[0].slice(0, 40)} ».` };
  const ex = p.exploitation;
  if (!ex || typeof ex !== 'object' || Array.isArray(ex)) return { ok: false, message: 'Profil sans partie « exploitation ».' };
  const horsListe = Object.keys(ex).filter(k => !CHAMPS_PROFIL_EX.includes(k));
  if (horsListe.length) return { ok: false, message: `Champ inconnu dans le profil : « ${horsListe[0].slice(0, 40)} ».` };
  if (typeof p.nom !== 'string' || p.nom.length > 120) return { ok: false, message: 'Nom du profil illisible.' };
  const s = nouvelleSaisie('etat-chantier');
  try { appliquerProfil(s, p); } catch { return { ok: false, message: 'Profil illisible.' }; }
  const r = lireProjet(projetVersJSON(s, { commune: { insee: '00000', nom: 'profil' } }));
  if (!r.ok) return { ok: false, message: 'Profil refusé : une valeur est inattendue. Le profil en place n’est pas modifié.', erreurs: r.erreurs };
  // image : la même garde que le choix d'image en tête (logos.mjs) ; une image refusée laisse le reste
  let image = null;
  const i = p.image;
  if (i && i.mode === 'retire') image = { mode: 'retire' };
  else if (i && i.mode === 'depose' && typeof i.dataUrl === 'string' && i.dataUrl.length <= 1_500_000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(i.dataUrl)
    && Number(i.largeur) > 0 && Number(i.hauteur) > 0 && Number(i.largeur) <= 4096 && Number(i.hauteur) <= 4096) image = { mode: 'depose', dataUrl: i.dataUrl, largeur: Number(i.largeur), hauteur: Number(i.hauteur), nom: String(i.nom || '').slice(0, 120) };
  else if (i) return { ok: false, message: 'Image en tête du profil illisible (PNG ou JPEG attendu).' };
  return { ok: true, profil: { ...profilDepuisSaisie(r.saisie, { nom: p.nom, image }), signataire: r.saisie.signataire } };
}
export function profilVersJSON(p, date = new Date()) {
  return JSON.stringify({ format: FORMAT_PROFIL, version: VERSION_PROFIL, avertissement: 'Profil du service enregistré par la maquette InfraCarto (sans valeur juridique) : en-tête, délégations, signataire, visas, diffusion, intervenants.', enregistre_le: date.toISOString(), profil: p }, null, 2);
}
export function lireProfil(texte) {
  if (typeof texte !== 'string' || texte.length > TAILLE_PROFIL) return { ok: false, message: 'Fichier trop gros ou illisible : ce n’est pas un profil de service.' };
  let doc;
  try { doc = JSON.parse(texte.replace(/^﻿/, '')); } catch { return { ok: false, message: 'Ce fichier n’est pas un profil lisible : il est abîmé ou incomplet.' }; }
  if (!doc || doc.format !== FORMAT_PROFIL) return { ok: false, message: 'Ce fichier n’est pas un profil de service InfraCarto : il vient d’un autre outil.' };
  if (!Number.isInteger(doc.version) || doc.version < 1 || doc.version > VERSION_PROFIL) return { ok: false, message: `Version du profil non lue (n° ${String(doc.version).slice(0, 10)}).` };
  const inconnus = Object.keys(doc).filter(k => !['format', 'version', 'avertissement', 'enregistre_le', 'profil'].includes(k));
  if (inconnus.length) return { ok: false, message: `Champ inconnu dans le fichier : « ${inconnus[0].slice(0, 40)} ».` };
  return verifier(doc.profil);
}
// Stockage dans le navigateur (localStorage ou équivalent : getItem, setItem, removeItem).
export function lireProfilStocke(stock) {
  try { const t = stock?.getItem(CLE_PROFIL); if (!t) return null; const r = lireProfil(t); return r.ok ? r.profil : null; } catch { return null; }
}
export function ecrireProfil(stock, p) {
  try { stock.setItem(CLE_PROFIL, profilVersJSON(p)); return true; } catch { return false; }
}
export function effacerProfil(stock) { try { stock.removeItem(CLE_PROFIL); } catch { /* rien */ } }

// ------------------------------------------------------------------------------------------------------------
// Repartir d'un arrêté
// ------------------------------------------------------------------------------------------------------------
export const REPRISES = Object.freeze({
  'annule-remplace': { libelle: 'Annule et remplace', aide: 'corrige un arrêté signé : même dispositif, n° nouveau, l’ancien est annulé et remplacé' },
  prolongation: { libelle: 'Prolongation', aide: 'prolonge un arrêté en cours : même dispositif, la fin est repoussée' },
  nouvelle: { libelle: 'Nouvelle opération', aide: 'reprend le dispositif (routes, mesures, visas) pour une autre opération : dates et n° vidés' },
});
const plusJ = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// s : saisie relue d'un projet (lireProjet) ; rend une saisie nouvelle (copie), prête à compléter. numero : n° du
// nouvel arrêté. L'ancien n° rejoint les arrêtés annulés, abrogés ou prolongés (s.abroge) pour annule-remplace et
// prolongation.
export function reprendre(s, mode, { numero = '' } = {}) {
  if (!REPRISES[mode]) throw new Error(`reprise inconnue : ${mode}`);
  const t = structuredClone(s);
  const ancien = String(s.numero || '').trim();
  t.numero = numero;
  t.verifie = false;
  if (mode === 'nouvelle') {
    t.abroge = [];
    Object.assign(t.periode, { debut: '', fin: '', date_effet: '', dates: [] });
    if (t.exploitation) {
      for (const p of t.exploitation.plages || []) p.fenetres = [{ du: '', au: '' }];
      for (const q of t.exploitation.sequences || []) Object.assign(q, { debut: '', fin: '' });
      t.exploitation.abrogation = 'abroge-remplace';
      if (t.exploitation.report) t.exploitation.report.jusqu_au = '';
    }
    return t;
  }
  t.abroge = ancien ? [ancien] : [];
  if (t.exploitation) t.exploitation.abrogation = mode === 'annule-remplace' ? 'annule-remplace' : 'prolonge-remplace';
  // prolongation : la nouvelle fin se saisit (prolongerJusquau) ; rien n'est inventé ici
  return t;
}
// Prolongation : repousse la fin (période et dernière fenêtre de chaque plage qui finissait à l'ancienne fin).
export function prolongerJusquau(s, fin) {
  const ancienne = s.periode.fin;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fin || ''))) return false;
  s.periode.fin = fin;
  for (const p of s.exploitation?.plages || []) {
    const f = (p.fenetres || [])[p.fenetres.length - 1];
    if (!f) continue;
    // nuits : « au » est le dernier soir, la dernière nuit finit le lendemain matin
    const finPlage = p.type === 'nuits' ? plusJ(f.au, 1) : f.au;
    if (finPlage === ancienne || f.au === ancienne) f.au = p.type === 'nuits' ? plusJ(fin, -1) : fin;
  }
  return true;
}

// ------------------------------------------------------------------------------------------------------------
// Modèles du district : arrêtés-types génériques par type d'opération (valeurs inventées, à adapter)
// ------------------------------------------------------------------------------------------------------------
const seqP = (route, sens, plage, mesures, extra = {}) => ({ ...nouvelleSequence(route, mesures), sens, plage, ...extra });
const m = (type, pr_de, pr_a, valeur, precision = '', o = {}) => ({ ...mes(type), pr_de, pr_a, ...(valeur !== undefined ? { valeur } : {}), precision, echangeur: '', deviation: '', ...o });
const plage = (type, de, a, o = {}) => ({ ...nouvellePlage(type), de, a, ...o });
export const MODELES_DISTRICT = Object.freeze([
  {
    id: 'district-nuit', libelle: 'Chantier de nuit', modele: 'etat-fermeture', cadre: 'travaux',
    aide: 'coupure d’une section la nuit, sens par sens, avec déviation et réouverture le matin',
    objet: 'les travaux de réfection de la chaussée',
    plages: () => [plage('nuits', '21:00', '06:00', { id: 'P1' })],
    sequences: () => [
      seqP('A00', 'pr-croissants', 'P1', [m('coupure', '10+000', '14+500', undefined, '', { echangeur: 'bretelle d’accès de l’échangeur n° 00', deviation: 'la sortie n° 00, la RN 000 et l’échangeur n° 01' })]),
      seqP('A00', 'pr-decroissants', 'P1', [m('coupure', '14+500', '10+000', undefined, '', { echangeur: 'bretelle d’accès de l’échangeur n° 01', deviation: 'la sortie n° 01, la RN 000 et l’échangeur n° 00' })]),
    ],
  },
  {
    id: 'district-fauchage', libelle: 'Fauchage et entretien', modele: 'etat-chantier', cadre: 'travaux',
    aide: 'neutralisation de la voie de droite par chantier mobile, de jour, hors week-end et jours fériés',
    objet: 'les travaux de fauchage des accotements et du terre-plein central',
    plages: () => [plage('jours', '09:00', '16:30', { id: 'P1', jours: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'], hors_feries: true })],
    sequences: () => [
      seqP('A00', 'deux', 'P1', [m('neutralisation', '0+000', '20+000', 'voie de droite (voie lente)', 'par chantier mobile'), m('vitesse', '0+000', '20+000', 90, 'au droit du chantier'), m('depassement', '0+000', '20+000', 3.5)]),
    ],
  },
  {
    id: 'district-bretelle', libelle: 'Fermeture de bretelle', modele: 'etat-fermeture', cadre: 'travaux',
    aide: 'fermeture d’une bretelle d’échangeur, de nuit, avec déviation par l’échangeur voisin',
    objet: 'les travaux de réparation de la bretelle',
    plages: () => [plage('nuits', '21:00', '05:00', { id: 'P1' })],
    sequences: () => [
      seqP('A00', 'pr-croissants', 'P1', [m('bretelle', '12+300', '', 'de sortie', '', { echangeur: 'échangeur n° 00', deviation: 'la sortie de l’échangeur n° 01 et la RD 000' })]),
    ],
  },
  {
    id: 'district-basculement', libelle: 'Basculement de chaussée', modele: 'etat-chantier', cadre: 'travaux',
    aide: 'circulation basculée sur la chaussée opposée, à double sens, en continu, par phase',
    objet: 'les travaux de renouvellement de la chaussée',
    plages: () => [plage('continu', '08:00', '18:00', { id: 'P1' })],
    sequences: () => [
      seqP('A00', 'pr-croissants', 'P1', [m('schema', '20+000', '', 'F000', 'adapté'), m('basculement', '20+200', '23+800'), m('vitesse', '19+500', '24+000', 70), m('depassement_tous', '19+500', '24+000'), m('fin', '24+000', '', 'B31 (fin de toutes les interdictions)')], { titre: 'Phase 1' }),
      seqP('A00', 'pr-decroissants', 'P1', [m('neutralisation', '23+800', '20+200', 'voie de gauche (voie rapide)'), m('vitesse', '24+000', '19+500', 70)], { titre: 'Phase 1' }),
    ],
  },
  {
    id: 'district-evenement', libelle: 'Événement', modele: 'etat-evenement', cadre: 'evenement',
    aide: 'fermeture de bretelles et vitesse abaissée pendant un événement, information des usagers',
    objet: 'la manifestation sportive',
    plages: () => [plage('continu', '06:00', '20:00', { id: 'P1' })],
    sequences: () => [
      seqP('A00', 'deux', 'P1', [m('bretelle', '5+400', '', 'd’accès', '', { echangeur: 'échangeur n° 00' }), m('vitesse', '4+000', '7+000', 70)]),
    ],
  },
  {
    id: 'district-convoi', libelle: 'Convoi exceptionnel', modele: 'etat-convoi', cadre: 'convoi',
    aide: 'coupure brève au passage d’un transport exceptionnel, de nuit',
    objet: 'un convoi exceptionnel',
    plages: () => [plage('nuits', '22:00', '05:00', { id: 'P1' })],
    sequences: () => [
      seqP('A00', 'pr-croissants', 'P1', [m('coupure', '30+000', '31+200', undefined, 'au passage du convoi', { deviation: 'la sortie n° 00 et la RN 000' })]),
    ],
  },
]);
// Saisie neuve d'après un modèle du district (avec le profil, s'il y en a un).
export function saisieDistrict(id, { numero = '', profil = null } = {}) {
  const d = MODELES_DISTRICT.find(x => x.id === id);
  if (!d) throw new Error(`modèle du district inconnu : ${id}`);
  const s = nouvelleSaisie(d.modele, { numero });
  const ex = s.exploitation;
  ex.cadre = d.cadre;
  ex.objet = d.objet;
  ex.routes = [{ route: 'A00', de: 'Ville-Nord', vers: 'Ville-Sud' }];
  ex.plages = d.plages();
  ex.sequences = d.sequences();
  if (profil) appliquerProfil(s, profil);
  return s;
}
