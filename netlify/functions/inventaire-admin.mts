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
// 23/12 (bêta-test ; page : site/modules/inventaire-admin/, où la clé se tape, jamais dans l'adresse) :
// POST {inviter: "adresse", perimetres?: [...], verifie_par?} crée un lien d'invitation à copier (14 jours, une seule
//       fois ; sans `perimetres`, les communes ouvertes ; une liste vide donne InfraTrafic seul) ;
// POST {annuler_invitation: id} : le lien ne marche plus ; POST {rafraichir_annuaire: true} relit l'Annuaire.
// `valider` rend le lien à copier (`lien_a_copier`) quand aucun mail ne part. Seuls les périmètres ouverts à
// l'inscription se donnent. GET rend aussi les liens pas encore ouverts et l'état des réglages (jamais leur valeur).
// Protégé par INFRABOX_CLE_ADMIN (en-tête Authorization: Bearer …) : comparaison à temps constant, et 15 minutes
// d'attente après 10 clés fausses depuis le même poste (`refusAdmin`). Les mails internes ne portent que le lien vers la page.
import type { Config, Context } from "@netlify/functions";
import {
  type Acces, type AVerifier, type Extension, type Inscrit, type Invitation, cleLienAEnvoyer, creerInvitation, droitsDe, droitsDesCles,
  effacerAttentesDe, empreinte, envoyerLienDAcces, json, magasin, mailsRegles, modifierJSON, normaliserAdresse, refusAdmin, retirerDeLaFile, tablePerimetres,
  tenterMail, texteSur, traiter, urlDuSite,
} from "../lib/inventaire.mts";
import { type EtatAnnuaire, lancerRafraichissement } from "../lib/annuaire-rafraichir.mts";
import { cleOuverte, communesOuvertes, listeOuverte } from "../lib/inventaire-beta.mts";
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

const RE_CLE = /^(?:commune:(?:\d{5}|2[AB]\d{3})|epci:\d{9}|syndicat:\d{9}|departement:(?:\d{2}|2[AB]|97\d)|reseau:rrn)$/;
// 23/12 : jamais un périmètre hors des communes ouvertes à l'inscription, même demandé par la page des fondateurs
const cles = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string" && RE_CLE.test(c) && cleOuverte(c)) : []);
const initiales = (v: unknown) => (typeof v === "string" ? v.replace(/[^A-Za-zÀ-ÿ.-]/g, "").slice(0, 8) : "") || "équipe";

/** Envoie le lien d'accès, ou à défaut (pas de prestataire, envoi refusé) rend un lien à copier. */
async function donnerLeLien(a: Acces, origine: Invitation["origine"]) {
  const parti = mailsRegles() && await envoyerLienDAcces(a.adresse, a.regle, a.fiche, a.prospection_refusee, a.perimetres, a.verifie_par, a.poste_partage)
    .catch((e: unknown) => { console.error("[lien non envoyé]", e instanceof Error ? e.message : String(e)); return false; });
  return parti ? { statut: "lien_envoye" as const } : creerInvitation(a, origine);
}

export default traiter(async (req: Request, contexte: Context) => {
  const refus = await refusAdmin(req, contexte);
  if (refus) return refus;
  const inscrits = magasin("inventaire-inscrits");
  const aVerifier = magasin("inventaire-a-verifier");
  const invitations = magasin("inventaire-invitations");
  const extensions = magasin("inventaire-extensions");
  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (req.method === "POST") {
    const corps = (await req.json().catch(() => null)) ?? {};
    if (corps.rafraichir_annuaire === true) {
      return (await lancerRafraichissement()) ? json({ statut: "annuaire_en_cours" }, 202) : json({ erreur: "annuaire_non_lance" }, 502);
    }
    if (corps.inviter !== undefined) {
      const adresse = normaliserAdresse(corps.inviter);
      if (!adresse) return json({ erreur: "adresse_invalide" }, 400);
      const ouvertes = communesOuvertes();
      const perimetres = Array.isArray(corps.perimetres) ? cles(corps.perimetres) : ouvertes === "toutes" ? [] : ouvertes.map((c) => `commune:${c}`);
      if (Array.isArray(corps.perimetres) && perimetres.length !== corps.perimetres.length) return json({ erreur: "commune_pas_ouverte" }, 400);
      const r = await creerInvitation({ adresse, regle: "verification_manuelle", fiche: `invitée par l'équipe le ${aujourdhui}`,
        prospection_refusee: true, perimetres, verifie_par: initiales(corps.verifie_par) }, "invitation");
      await aVerifier.delete(cleLienAEnvoyer(adresse)); // la demande en attente de cette adresse est servie par ce lien
      return json(r);
    }
    if (typeof corps.annuler_invitation === "string") {
      for (const { key } of (await invitations.list()).blobs) {
        const i = (await invitations.get(key, { type: "json" })) as Invitation | null;
        if (i?.id === corps.annuler_invitation) { await invitations.delete(key); return json({ statut: "invitation_annulee" }); }
      }
      return json({ erreur: "introuvable" }, 404);
    }
    const { revoquer, valider, ecarter, accorder_extension, refuser_extension, suspendre_droit } = corps;
    const cle = typeof valider === "string" ? valider : typeof ecarter === "string" ? ecarter : null;
    if (cle) {
      const v = (await aVerifier.get(cle, { type: "json" })) as AVerifier | null;
      if (!v) return json({ erreur: "introuvable" }, 404);
      if (!valider) { await aVerifier.delete(cle); return json({ statut: "ecartee" }); }
      const commun = { adresse: v.adresse, prospection_refusee: v.prospection_refusee, verifie_par: initiales(corps.verifie_par),
        ...(v.poste_partage ? { poste_partage: true } : {}) };
      // Adresse reconnue par l'Annuaire (mail non parti) : sa preuve et ses périmètres, pas ceux de la page.
      const r = await donnerLeLien(v.lien_a_envoyer
        ? { ...commun, regle: v.lien_a_envoyer.regle, fiche: v.lien_a_envoyer.fiche, perimetres: v.lien_a_envoyer.perimetres }
        : { ...commun, regle: "verification_manuelle", fiche: `vérifiée à la main le ${aujourdhui}`, perimetres: cles(corps.perimetres) }, "demande");
      await aVerifier.delete(cle);
      return json(r);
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
        await tenterMail(i.adresse, "InfraCarto : votre accès est étendu",
          `Bonjour,\n\nVotre demande pour « ${texteSur(e.territoire, 120)} » est accordée. Retrouvez-la dans « Mon accès » sur ${urlDuSite()}/#mon-acces.\n\nInfraCarto`);
      } else {
        await tenterMail(i.adresse, "InfraCarto : votre demande d'extension",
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
    await effacerAttentesDe(i.adresse); // un lien créé et pas encore ouvert ne doit pas rouvrir l'accès retiré (23/12)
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
      perimetres_a_verifier: v.perimetres_a_verifier ?? [], lien_a_envoyer: !!v.lien_a_envoyer });
  }
  const liens = [];
  for (const { key } of (await invitations.list()).blobs) {
    const i = (await invitations.get(key, { type: "json" })) as Invitation | null;
    if (i && i.exp > Date.now()) liens.push(i);
  }
  const ext = [];
  for (const { key } of (await extensions.list()).blobs) {
    const e = (await extensions.get(key, { type: "json" })) as Extension | null;
    if (e && !e.decision) ext.push(e);
  }
  const etatAnnuaire = (await magasin("inventaire-annuaire").get("etat", { type: "json" })) as EtatAnnuaire | null;
  return json({
    reglages: {
      communes_ouvertes: listeOuverte(), mails: mailsRegles(), annuaire: etatAnnuaire,
      // de quoi avertir l'équipe d'une clé tapée à la main ; ni la clé ni sa longueur exacte ne sont rendues
      cles_courtes: ["INFRABOX_CLE_SIGNATURE", "INFRABOX_SEL_EMPREINTES", "INFRABOX_CLE_ADMIN"].filter((n) => (process.env[n] || "").length < 32),
    },
    invitations: liens.sort((a, b) => b.cree_le.localeCompare(a.cree_le)),
    a_verifier: attente.sort((a, b) => a.demande_le.localeCompare(b.demande_le)),
    extensions: ext.sort((a, b) => a.demande_le.localeCompare(b.demande_le)),
    inscrits: liste.sort((a, b) => b.inscrit_le.localeCompare(a.inscrit_le)),
  });
});

export const config: Config = { path: "/api/inventaire/admin", method: ["GET", "POST"] };
