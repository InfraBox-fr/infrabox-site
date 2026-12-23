// GET /api/inventaire/admin — liste des inscriptions, pour que les fondateurs « vérifient les adresses » (décision
// du 06/12), des adresses hors Annuaire à vérifier à la main sous 24 h (décision du 07/12) et, depuis le 09/12, des
// droits de chaque inscrit, des territoires déclarés et des demandes d'extension.
// POST {revoquer: id} retire une inscription ;
// POST {valider: id, perimetres?: ["commune:84089" | "epci:<siren>" | "departement:13" | "reseau:rrn" | "syndicat:<siren>"],
//       verifie_par?: "initiales"} envoie le lien d'accès à une adresse vérifiée, avec le territoire retenu ;
// POST {ecarter: id} efface une adresse à vérifier sans suite (aucun mail : on n'enseigne pas le contournement) ;
// POST {accorder_extension: id, perimetres: [...], remplacer?: true, verifie_par?} ajoute (ou, motif « changement de
//       poste », remplace) les droits de l'inscrit, et le prévient ;
// POST {refuser_extension: id} : mail neutre, sans le détail du motif ;
// POST {suspendre_droit: {inscrit, droit}} suspend un droit (fiche disparue, erreur constatée).
// Relecture du 09/12 : à la révocation, à la suspension d'un droit et au remplacement (changement de poste), les
// demandes en file que plus aucun droit actif ne couvre sont retirées (de l'inscrit et des files) ; un droit
// révoqué ou suspendu ici n'est jamais rétabli par une réinscription (`fusionnerDroits`), et le lien de confirmation
// déjà envoyé ne peut pas être rejoué (usage unique).
// Protégé par INFRABOX_CLE_ADMIN (en-tête Authorization: Bearer …). PROPOSITION, NON DÉPLOYÉE. Les mails internes
// ne portent que le lien vers cette liste.
import type { Config } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import {
  type AVerifier, type Extension, type Inscrit, droitsDe, droitsDesCles, empreinte, envoyerLienDAcces, envoyerMail, json,
  magasin, modifierJSON, retirerDeLaFile, tablePerimetres, texteSur, traiter, variable,
} from "../lib/inventaire.mts";
import { type Droit, droitCouvre, fusionnerDroits, produitDe } from "../lib/inventaire-perimetres.mts";

/** Pose de nouveaux droits par une écriture conditionnelle, et retrait des demandes en file qu'ils ne couvrent plus. */
async function poserDroits(id: string, f: (droits: Droit[]) => Droit[]): Promise<Inscrit | null> {
  const table = await tablePerimetres();
  let retirees: Inscrit["en_attente"] = [];
  const i = await modifierJSON<Inscrit, Inscrit | null>("inventaire-inscrits", id, (frais) => {
    if (!frais) return { valeur: null, resultat: null };
    frais.droits = f(frais.droits ?? []);
    retirees = frais.en_attente.filter((e) => !droitCouvre(frais.droits, produitDe(e), table).couvre);
    frais.en_attente = frais.en_attente.filter((e) => !retirees.includes(e));
    return { valeur: frais, resultat: frais };
  });
  if (i) for (const e of retirees) await retirerDeLaFile(produitDe(e), e.motif === "photos", id);
  return i;
}

function autorise(req: Request): boolean {
  const recu = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  const attendu = Buffer.from(variable("INFRABOX_CLE_ADMIN"));
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

const RE_CLE = /^(?:commune:(?:\d{5}|2[AB]\d{3})|epci:\d{9}|syndicat:\d{9}|departement:(?:\d{2}|2[AB]|97\d)|reseau:rrn)$/;
const cles = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string" && RE_CLE.test(c)) : []);
const initiales = (v: unknown) => (typeof v === "string" ? v.replace(/[^A-Za-zÀ-ÿ.-]/g, "").slice(0, 8) : "") || "équipe";

export default traiter(async (req: Request) => {
  if (!autorise(req)) return json({ erreur: "non_autorise" }, 401);
  const inscrits = magasin("inventaire-inscrits");
  const aVerifier = magasin("inventaire-a-verifier");
  const extensions = magasin("inventaire-extensions");
  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (req.method === "POST") {
    const corps = await req.json().catch(() => ({}));
    const { revoquer, valider, ecarter, accorder_extension, refuser_extension, suspendre_droit } = corps;
    const cle = typeof valider === "string" ? valider : typeof ecarter === "string" ? ecarter : null;
    if (cle) {
      const v = (await aVerifier.get(cle, { type: "json" })) as AVerifier | null;
      if (!v) return json({ erreur: "introuvable" }, 404);
      if (valider) {
        const parti = await envoyerLienDAcces(v.adresse, "verification_manuelle", `vérifiée à la main le ${aujourdhui}`,
          v.prospection_refusee, cles(corps.perimetres), initiales(corps.verifie_par));
        // mail non parti (prestataire non réglé) : l'adresse reste dans la liste, rien n'est perdu
        if (!parti) return json({ statut: "lien_non_envoye" }, 503);
      }
      await aVerifier.delete(cle);
      return json({ statut: valider ? "lien_envoye" : "ecartee" });
    }
    const idExt = typeof accorder_extension === "string" ? accorder_extension : typeof refuser_extension === "string" ? refuser_extension : null;
    if (idExt) {
      const e = (await extensions.get(idExt, { type: "json" })) as Extension | null;
      const i = e && ((await inscrits.get(e.inscrit, { type: "json" })) as Inscrit | null);
      if (!e || !i || e.decision) return json({ erreur: "introuvable" }, 404);
      if (accorder_extension) {
        const nouveaux = droitsDesCles(cles(corps.perimetres), await tablePerimetres(),
          { regle: "extension", lue_le: new Date().toISOString(), verifie_par: initiales(corps.verifie_par), motif: e.motif });
        if (!nouveaux.length) return json({ erreur: "perimetres_requis" }, 400);
        await droitsDe(i); // reprise d'un inscrit d'avant, avant de poser
        // T7 précisé : « changement de poste » remplace l'ancien droit ; une convention, une mutualisation l'ajoutent.
        await poserDroits(i.id, (anciens) => corps.remplacer === true
          ? [...anciens.map((d) => ({ ...d, statut: "revoque" as const })), ...nouveaux] : fusionnerDroits(anciens, nouveaux));
        await envoyerMail(i.adresse, "InfraCarto : votre accès est étendu",
          `Bonjour,\n\nVotre demande pour « ${texteSur(e.territoire, 120)} » est accordée. Retrouvez-la dans « Mon accès » sur ${variable("INFRABOX_URL_SITE")}/#mon-acces.\n\nInfraCarto`);
      } else {
        await envoyerMail(i.adresse, "InfraCarto : votre demande d'extension",
          `Bonjour,\n\nNous n'avons pas pu accorder votre demande pour « ${texteSur(e.territoire, 120)} ». Votre accès actuel reste ouvert. ` +
          `Vous pouvez répondre à ce message pour nous en dire plus.\n\nInfraCarto`);
      }
      e.decision = { statut: accorder_extension ? "accordee" : "refusee", le: new Date().toISOString() };
      await extensions.setJSON(e.id, e);
      return json({ statut: e.decision.statut });
    }
    if (suspendre_droit && typeof suspendre_droit === "object") {
      const i = (await inscrits.get(String(suspendre_droit.inscrit), { type: "json" })) as Inscrit | null;
      if (!i) return json({ erreur: "introuvable" }, 404);
      await droitsDe(i);
      await poserDroits(i.id, (droits) => droits.map((d) => (d.id === suspendre_droit.droit && d.statut !== "revoque"
        ? { ...d, statut: "suspendu" as const, suspendu_pour: "decision" as const } : d)));
      return json({ statut: "suspendu" });
    }
    const i = typeof revoquer === "string" ? ((await inscrits.get(revoquer, { type: "json" })) as Inscrit | null) : null;
    if (!i) return json({ erreur: "introuvable" }, 404);
    for (const e of i.en_attente) await retirerDeLaFile(produitDe(e), e.motif === "photos", i.id);
    await inscrits.delete(`adresse:${empreinte(i.adresse)}`);
    await inscrits.delete(i.id);
    return json({ statut: "revoque" });
  }
  const liste = [];
  for (const { key } of (await inscrits.list()).blobs) {
    if (key.startsWith("adresse:")) continue;
    const i = (await inscrits.get(key, { type: "json" })) as Inscrit | null;
    if (i) liste.push({ id: i.id, adresse: i.adresse, inscrit_le: i.inscrit_le, preuve: i.preuve,
      droits: (i.droits ?? []).map((d) => ({ id: d.id, libelle: d.libelle, type: d.type, statut: d.statut, regle: d.source.regle })),
      revalidation: i.revalidation ?? null,
      communes: i.historique.length, en_attente: i.en_attente.length, prospection_refusee: i.prospection_refusee });
  }
  const attente = [];
  for (const { key } of (await aVerifier.list()).blobs) {
    const v = (await aVerifier.get(key, { type: "json" })) as AVerifier | null;
    if (v) attente.push({ id: v.id, adresse: v.adresse, demande_le: v.demande_le, declaration: v.declaration ?? null,
      perimetres_a_verifier: v.perimetres_a_verifier ?? [] });
  }
  const ext = [];
  for (const { key } of (await extensions.list()).blobs) {
    const e = (await extensions.get(key, { type: "json" })) as Extension | null;
    if (e && !e.decision) ext.push(e);
  }
  return json({
    a_verifier: attente.sort((a, b) => a.demande_le.localeCompare(b.demande_le)),
    extensions: ext.sort((a, b) => a.demande_le.localeCompare(b.demande_le)),
    inscrits: liste.sort((a, b) => b.inscrit_le.localeCompare(a.inscrit_le)),
  });
});

export const config: Config = { path: "/api/inventaire/admin", method: ["GET", "POST"] };
