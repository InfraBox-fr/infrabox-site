// Essais de la reconnaissance des adresses (correctif de la faille du 09/12/2026), sans cadriciel ni dépendance.
// Lancer depuis la racine du dépôt :  node outils/essais-reconnaissance.mjs
// Node ≥ 22.18 (ou 23.6) lit directement les fichiers .mts (suppression des types). Les fiches ci-dessous imitent
// l'export de l'Annuaire (champs id, nom, adresse_courriel, pivot en texte JSON, siren) ; les adresses sont des
// adresses de service génériques ou fictives (example.org), aucune n'est celle d'une personne.
import assert from "node:assert/strict";
import {
  construireIndex, reconnaitreDans, normaliserAdresse, dansListe, MESSAGERIES_GRAND_PUBLIC,
} from "../netlify/lib/inventaire-reconnaissance.mts";

let reussis = 0, echecs = 0;
function essai(nom, f) {
  try { f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n       ${e.message.split("\n").join("\n       ")}`); }
}
const pivot = (type, insee) => JSON.stringify([{ type_service_local: type, code_insee_commune: insee ? [insee] : [] }]);

export const FICHES = [
  // Département des Bouches-du-Rhône : la fiche « cg » n'a pas de courriel ; les Archives (même SIREN) en ont un.
  // Elles sont lues AVANT la mairie fictive qui emploie aussi le domaine, pour reproduire l'ordre défavorable.
  { id: "f-archives-13", nom: "Archives départementales des Bouches-du-Rhône", adresse_courriel: "archives@departement13.fr",
    pivot: pivot("archives_departementales", "13055"), siren: "221300015" },
  { id: "f-cg-13", nom: "Conseil départemental des Bouches-du-Rhône", adresse_courriel: null, pivot: pivot("cg", "13055"), siren: "221300015" },
  { id: "f-musee-13", nom: "Musée départemental", adresse_courriel: "musee@departement13.fr", pivot: pivot("musee", "13004") },
  // Une mairie en domaine propre (fictif) et sa bibliothèque, lue d'abord
  { id: "f-biblio-pertuis", nom: "Médiathèque de Pertuis", adresse_courriel: "mediatheque@mairie-pertuis.example.org", pivot: pivot("bibliotheque", "84089") },
  { id: "f-mairie-pertuis", nom: "Mairie - Pertuis", adresse_courriel: "accueil@mairie-pertuis.example.org", pivot: pivot("mairie", "84089"), siren: "218400893" },
  // Une petite mairie chez un fournisseur d'accès (cas réel : ozone.net, 28 communes) et une autre chez Wanadoo
  { id: "f-mairie-ozone", nom: "Mairie - Village-Exemple", adresse_courriel: "mairie.village-exemple@ozone.net", pivot: pivot("mairie", "99001") },
  { id: "f-mairie-wanadoo", nom: "Mairie - Hameau-Exemple", adresse_courriel: "mairie.hameau-exemple@wanadoo.fr", pivot: pivot("mairie", "99002") },
  // La DIR Méditerranée (adresse générique publiée dans l'Annuaire) et une DREAL sur le même domaine ministériel
  { id: "f-dreal", nom: "DREAL Provence-Alpes-Côte d'Azur", adresse_courriel: "dreal-paca@developpement-durable.gouv.fr", pivot: pivot("dreal", "13055") },
  { id: "f-dirmed", nom: "Direction interdépartementale des routes (DIR) - Méditerranée", adresse_courriel: "dirmed@developpement-durable.gouv.fr",
    pivot: pivot("did_routes", "13203"), siren: "130001761" },
  // Services sans voirie : gendarmerie et finances publiques
  { id: "f-gendarmerie", nom: "Brigade de gendarmerie", adresse_courriel: "bta.exemple@gendarmerie.interieur.gouv.fr", pivot: pivot("gendarmerie", "84089") },
  { id: "f-sip", nom: "Service des impôts", adresse_courriel: "sip.exemple@dgfip.finances.gouv.fr", pivot: pivot("sip", "84089") },
  // DDTM et préfecture sur le domaine départemental de l'État
  { id: "f-prefecture-13", nom: "Préfecture des Bouches-du-Rhône", adresse_courriel: "contact@bouches-du-rhone.gouv.fr", pivot: pivot("prefecture", "13055") },
  { id: "f-ddtm-13", nom: "DDTM des Bouches-du-Rhône", adresse_courriel: "ddtm@bouches-du-rhone.gouv.fr", pivot: pivot("ddt", "13055"), siren: "130010135" },
];

const index = construireIndex(FICHES, "2026-12-09T00:00:00.000Z");
const r = (a) => reconnaitreDans(index, normaliserAdresse(a));

console.log("Étape 1 — reconnaissance des adresses");

essai("l'index garde toutes les fiches d'un domaine (plus de « première fiche »)", () => {
  assert.deepEqual(index.domaines["departement13.fr"].sort(), ["f-archives-13", "f-musee-13"]);
  assert.deepEqual(index.domaines["mairie-pertuis.example.org"].sort(), ["f-biblio-pertuis", "f-mairie-pertuis"]);
});
essai("un service au SIREN du département est classé « département » (Archives)", () => {
  assert.equal(index.fiches["f-archives-13"].categorie, "departement");
  assert.equal(index.fiches["f-musee-13"].categorie, "autre");
});
essai("departement13.fr : la fiche retenue est le département, pas le musée", () => {
  assert.deepEqual(r("prenom.nom@departement13.fr"), { regle: "domaine", fiche: "f-archives-13", fiches: ["f-archives-13", "f-musee-13"] });
});
essai("domaine de mairie : la mairie l'emporte sur la médiathèque lue avant elle", () => {
  assert.equal(r("prenom.nom@mairie-pertuis.example.org").fiche, "f-mairie-pertuis");
});
essai("fournisseur d'accès (ozone.net) : un abonné quelconque n'est PAS reconnu", () => {
  assert.equal(r("quelquun@ozone.net"), null);
  assert.equal(index.domaines["ozone.net"], undefined);
});
essai("fournisseur d'accès : l'adresse exacte de la fiche reste reconnue", () => {
  assert.deepEqual(r("Mairie.Village-Exemple@ozone.net"), { regle: "adresse_exacte", fiche: "f-mairie-ozone", fiches: ["f-mairie-ozone"] });
});
essai("messagerie grand public (wanadoo.fr) : adresse exacte seulement", () => {
  assert.equal(r("autre.personne@wanadoo.fr"), null);
  assert.equal(r("mairie.hameau-exemple@wanadoo.fr").regle, "adresse_exacte");
});
essai("liste des fournisseurs complétée (cegetel, akeonet, west-telecom, sous-domaines)", () => {
  for (const d of ["cegetel.net", "akeonet.com", "west-telecom.com", "orange.fr", "gmail.com", "hotmail.fr", "outlook.com", "yahoo.fr", "free.fr", "sfr.fr", "neuf.fr", "laposte.net"])
    assert.ok(MESSAGERIES_GRAND_PUBLIC.has(d), d);
  assert.ok(dansListe("smtp.orange.fr", MESSAGERIES_GRAND_PUBLIC));
  assert.ok(!dansListe("orange-exemple.fr", MESSAGERIES_GRAND_PUBLIC));
});
essai("domaines nationaux sans voirie : ni le domaine ni l'adresse exacte", () => {
  assert.equal(r("bta.exemple@gendarmerie.interieur.gouv.fr"), null);
  assert.equal(r("sip.exemple@dgfip.finances.gouv.fr"), null);
  assert.equal(r("agent@justice.fr"), null);
  assert.equal(r("agent@ac-aix-marseille.fr"), null);
});
essai("domaine ministériel partagé : une adresse nominative n'est pas reconnue par le domaine", () => {
  assert.equal(r("prenom.nom@developpement-durable.gouv.fr"), null);
});
essai("domaine ministériel partagé : l'adresse générique de la DIR l'est, par sa fiche", () => {
  assert.deepEqual(r("dirmed@developpement-durable.gouv.fr"), { regle: "adresse_exacte", fiche: "f-dirmed", fiches: ["f-dirmed"] });
});
essai("domaine départemental de l'État : reconnu (le périmètre décidera « libre accès »)", () => {
  const x = r("prenom.nom@bouches-du-rhone.gouv.fr");
  assert.equal(x.regle, "domaine");
  assert.deepEqual(x.fiches.sort(), ["f-ddtm-13", "f-prefecture-13"]);
});
essai("domaine absent de l'Annuaire : vérification à la main (null)", () => {
  assert.equal(r("agent@inconnu.example.org"), null);
});
essai("ancien index (une fiche par clé) encore lisible jusqu'au rafraîchissement", () => {
  const ancien = { domaines: { "departement13.fr": "f-archives-13", "ozone.net": "f-mairie-ozone" }, adresses: { "dirmed@developpement-durable.gouv.fr": "f-dirmed" } };
  assert.deepEqual(reconnaitreDans(ancien, "x@departement13.fr"), { regle: "domaine", fiche: "f-archives-13", fiches: ["f-archives-13"] });
  assert.equal(reconnaitreDans(ancien, "x@ozone.net"), null); // l'ancien index contenait le fournisseur : refusé quand même
  assert.equal(reconnaitreDans(ancien, "dirmed@developpement-durable.gouv.fr").regle, "adresse_exacte");
});
essai("normalisation : casse, point final, adresses multiples dans une fiche", () => {
  const i = construireIndex([{ id: "x", nom: "Mairie - X", adresse_courriel: "Accueil@Ville-X.example.org; dgs@ville-x.example.org.", pivot: pivot("mairie", "99003") }], "t");
  assert.deepEqual(Object.keys(i.adresses).sort(), ["accueil@ville-x.example.org", "dgs@ville-x.example.org"]);
});

essai("adresses non ASCII refusées (signe Kelvin, espace sans chasse)", () => {
  assert.equal(normaliserAdresse("x@\u212Aelvin.fr"), null);
  assert.equal(normaliserAdresse("maire\u200b@mairie-pertuis.example.org"), null);
  assert.equal(normaliserAdresse("  Accueil@Mairie-Pertuis.example.org "), "accueil@mairie-pertuis.example.org");
});

console.log(`\n${reussis} réussis, ${echecs} en échec`);
if (echecs) process.exit(1);
