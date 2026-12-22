// Maquette « Occupation du domaine public » (AOT) : reprendre un acte. Renouveler (nouvel acte qui cite le précédent en
// visa et prend la suite de ses dates), modifier (arrêté modificatif qui compare les articles), et projet .json
// rechargeable (la saisie entière, dans un fichier gardé par l'utilisateur ; rien n'est envoyé).
// Pur : aucune lecture du DOM, du réseau ni du stockage.
import { VERSION_SAISIE, nouvelleSaisie, normaliserSaisie, dateValide, decaler, anneesPleines, ecartJours, estDurable } from './modeles.mjs';

export const FORMAT_PROJET = 'infrabox-aot-projet';
const copie = s => normaliserSaisie(JSON.parse(JSON.stringify(s)));

// Fin d'une nouvelle période de même durée que la précédente (années pleines si c'en est), commençant à « debut ».
function finMemeDuree(ancienDebut, ancienneFin, debut, durable) {
  const n = anneesPleines(ancienDebut, ancienneFin);
  if (n) return decaler(decaler(debut, { ans: n }), { jours: -1 });
  // Nombre entier de mois (« six mois », du 1er janvier au 30 juin) : gardé en mois, pas en jours.
  for (let m = 1; m < 12 && dateValide(ancienDebut); m++) if (decaler(decaler(ancienDebut, { mois: m }), { jours: -1 }) === ancienneFin) return decaler(decaler(debut, { mois: m }), { jours: -1 });
  if (durable) return decaler(decaler(debut, { ans: 5 }), { jours: -1 });
  if (dateValide(ancienDebut) && dateValide(ancienneFin)) return decaler(debut, { jours: ecartJours(ancienDebut, ancienneFin) });
  return '';
}

/** Renouvellement : toutes les données reprises ; l'acte précédent est cité ; la période suit (lendemain de la fin). */
export function preparerRenouvellement(ancien, { numero = '' } = {}) {
  const a = copie(ancien);
  if (!a) return null;
  const s = copie(ancien);
  s.nature = 'renouvellement';
  s.actePrecedent = { numero: String(a.numero || '').trim(), date: a.dateActe || '', debut: a.debut || '', fin: a.fin || '' };
  s.origine = null; s.modifications = [];
  s.numero = numero; s.dateActe = ''; s.demandeDate = '';
  if (dateValide(a.fin)) { s.debut = decaler(a.fin, { jours: 1 }); s.fin = finMemeDuree(a.debut, a.fin, s.debut, estDurable(a)); }
  else { s.debut = ''; s.fin = ''; }
  // Un nouvel avis des finances publiques est à viser : l'ancien n'est pas repris (le montant l'est, à faire confirmer).
  if (a.autorite === 'etat') s.redevance.deliberation = '';
  if (s.renouvellement === 'aucun' && estDurable(a)) s.renouvellement = 'sur_demande';
  return s;
}

/** Modificatif : l'acte d'origine est gardé pour comparer ses articles à ceux de la saisie modifiée. */
export function preparerModificatif(ancien, { numero = '' } = {}) {
  const a = copie(ancien);
  if (!a) return null;
  const s = copie(ancien);
  s.nature = 'modificatif';
  s.actePrecedent = { numero: String(a.numero || '').trim(), date: a.dateActe || '', debut: a.debut || '', fin: a.fin || '' };
  a.origine = null; a.modifications = [];
  s.origine = a; s.modifications = [];
  s.numero = numero; s.dateActe = ''; s.demandeDate = '';
  return s;
}

// Ligne du registre (acte importé du tableau de suivi, sans saisie complète) → saisie de départ.
export function saisieDepuisEntree(e) {
  const s = nouvelleSaisie();
  Object.assign(s, { numero: e.numero || '', objet: e.objet || '', debut: e.debut || '', fin: e.fin || '', dateActe: e.dateSignature || '', axe: e.axe || '' });
  s.cadastre = 'non'; s.domanialite = e.domanialite || 'public';
  s.lieu.libelle = e.lieu || ''; s.lieu.commune = e.commune || '';
  if (e.autorite === 'etat') { s.autorite = 'etat'; s.signataire = 'prefet'; }
  if (e.petitionnaire) s.beneficiaire.denomination = e.petitionnaire;
  if (e.actePrecedent) s.actePrecedent.numero = e.actePrecedent;
  return s;
}

export function projetJSON(s, { maintenant = new Date() } = {}) {
  return JSON.stringify({ format: FORMAT_PROJET, version: VERSION_SAISIE, enregistre_le: maintenant.toISOString(), saisie: s }, null, 2);
}
// Texte d'un fichier .json → { saisie } ou { erreur } (message clair, jamais d'exception).
export function lireProjet(texte) {
  let o;
  try { o = JSON.parse(String(texte ?? '').replace(/^﻿/, '')); } catch { return { erreur: 'Ce fichier n’est pas un projet .json lisible.' }; }
  const brut = o && o.format === FORMAT_PROJET ? o.saisie : o && o.version === VERSION_SAISIE ? o : null;
  if (!brut) return { erreur: 'Ce fichier .json n’est pas un projet de l’assistant AOT.' };
  const s = normaliserSaisie(brut);
  return s ? { saisie: s } : { erreur: 'Projet d’une autre version de l’assistant : non relu.' };
}
