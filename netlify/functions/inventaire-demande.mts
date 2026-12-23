// POST /api/inventaire/demande {produit, nom, motif} — inscrit seulement.
// 23/12 : {produit, annuler: true} retire une demande en file ; un produit hors des communes ouvertes du bêta-test :
// `403 commune_pas_ouverte`. Un mail refusé par le prestataire n'annule plus la demande déjà notée.
// `produit` : « commune:84089 », « reseau:rrn », « reseau:rd:13 » ; `insee` reste accepté (= commune:<insee>).
// Produit prêt : note l'historique (avec la version obtenue) et rend l'adresse du téléchargement. Sinon : file
// d'attente, mail « sous 15 jours ». motif « photos » (décision du 07/12) : couverture Panoramax insuffisante,
// l'inscrit veut seulement être prévenu ; le motif est écrit dans la file.
// 09/12 (R1, R2, R8) : le périmètre est vérifié à CHAQUE demande, même pour un produit déjà en file (relecture :
// une demande en file ne vaut pas droit) : `403 hors_perimetre` ; droits suspendus faute de revalidation :
// `403 revalidation_requise` ; une intercommunalité a au plus 3 inventaires EN PRÉPARATION à la fois (absents du
// catalogue, hors « photos ») : `409 limite_preparation`. Le contrôle et l'ajout se font dans une écriture
// conditionnelle de l'inscrit (`modifierJSON`) : deux demandes simultanées ne dépassent pas la limite.
// Règle de fraîcheur (décision du 09/12, `DUREE_DE_FRAICHEUR_MS`, un an) : une version de moins d'un an est
// redonnée telle quelle à tout agent dont le périmètre la couvre (pas de nouvelle préparation, rien dans la limite) ;
// plus vieille, elle est servie quand même et la demande lance une nouvelle préparation (file, motif
// « mise_a_jour », qui compte dans la limite des intercommunalités ; limite atteinte : l'ancienne est servie, la
// mise à jour n'est pas lancée et la réponse le dit). La réponse et le mail portent la note de version
// (`noteDeVersion`) ; le mail ne part qu'à la première obtention d'une version donnée.
import type { Config } from "@netlify/functions";
import {
  DELAI_ANNONCE, type EntreeFile, type Inscrit, codeInseeValide, droitsDe, empreinte, inscritDeLaSession, json, limiteAtteinte,
  modifierJSON, notifierLesFondateurs, refusPasOuverte, retirerDeLaFile, tablePerimetres, tenterMail, texteSur, traiter, urlDuSite,
} from "../lib/inventaire.mts";
import { cleOuverte } from "../lib/inventaire-beta.mts";
import { lireCatalogue } from "../lib/inventaire-catalogue.mts";
import {
  MAX_EN_PREPARATION_EPCI, cleDeFile, dateDEtablissement, droitCouvre, entreeCatalogue, inseeDuProduit,
  limitePreparationAtteinte, noteDeVersion, produitDe, produitValide, versionFraiche,
} from "../lib/inventaire-perimetres.mts";

type Issue = "pret" | "en_file" | "deja_en_file" | "limite" | "hors_perimetre" | "absent";
/** Pour une version servie mais trop vieille : la nouvelle préparation lancée, déjà en cours, ou pas lancée (limite). */
type MiseAJour = "lancee" | "deja_en_preparation" | "limite";

export default traiter(async (req: Request) => {
  const session = await inscritDeLaSession(req);
  if (!session) return json({ erreur: "inscription_requise" }, 401);
  let corps: { produit?: string; insee?: string; nom?: string; motif?: string; annuler?: boolean };
  try { corps = await req.json(); } catch { return json({ erreur: "requete_invalide" }, 400); }
  const produit = produitValide(corps.produit) ? corps.produit : codeInseeValide(corps.insee) ? `commune:${corps.insee}` : null;
  if (!produit) return json({ erreur: "produit_invalide" }, 400);
  const insee = inseeDuProduit(produit);
  if (await limiteAtteinte(`demandes:${empreinte(session.id)}`, 20, 24 * 3600_000)) return json({ erreur: "trop_de_demandes" }, 429);

  if (corps.annuler === true) {
    const retiree = await modifierJSON<Inscrit, boolean>("inventaire-inscrits", session.id, (i) => {
      if (!i || !i.en_attente.some((x) => produitDe(x) === produit)) return { valeur: null, resultat: false };
      i.en_attente = i.en_attente.filter((x) => produitDe(x) !== produit);
      return { valeur: i, resultat: true };
    });
    if (retiree) await retirerDeLaFile(produit, false, session.id);
    return json({ statut: "annulee" });
  }
  if (session.revalidation?.suspendu_le) return json({ erreur: "revalidation_requise" }, 403);
  if (!cleOuverte(produit)) return refusPasOuverte();
  const droits = await droitsDe(session);
  const table = await tablePerimetres();
  const catalogue = await lireCatalogue();
  const maintenantMs = Date.now();
  // « prêt » pour la limite : au catalogue ET frais (une version périmée en cours de mise à jour est en préparation)
  const estPret = (p: string) => { const x = entreeCatalogue(catalogue, p); return !!x && versionFraiche(x, maintenantMs); };
  // Droit restreint à des couches (syndicat) : le fichier complet n'est pas donné, le fichier de ses couches est
  // préparé à la demande (file d'attente, comme une commune pas encore relevée).
  const couverture = droitCouvre(droits, produit, table);
  const e = couverture.couches ? undefined : entreeCatalogue(catalogue, produit);
  const nom = texteSur(corps.nom, 80) || produit;
  const photos = corps.motif === "photos";
  const maintenant = new Date().toISOString();

  const fraiche = !!e && versionFraiche(e, maintenantMs);
  let miseAJour: MiseAJour | undefined;
  let premiereObtention = false;
  const issue = await modifierJSON<Inscrit, Issue>("inventaire-inscrits", session.id, (i) => {
    miseAJour = undefined;
    if (!i) return { valeur: null, resultat: "absent" };
    const d = i.droits ?? droits;
    if (i.revalidation?.suspendu_le || !droitCouvre(d, produit, table).couvre) return { valeur: null, resultat: "hors_perimetre" };
    i.derniere_action = maintenant;
    delete i.avertissement_inactivite;
    if (e) {
      premiereObtention = !i.historique.some((h) => produitDe(h) === produit && h.version === e.version);
      i.historique.push({ produit, ...(insee ? { insee } : {}), nom: e.nom, service: "inventaire", version: e.version, le: maintenant });
      if (fraiche) {
        i.en_attente = i.en_attente.filter((x) => produitDe(x) !== produit);
      } else if (i.en_attente.some((x) => produitDe(x) === produit)) {
        miseAJour = "deja_en_preparation";
      } else if (limitePreparationAtteinte(d, i.en_attente, produit, table, estPret)) {
        miseAJour = "limite";
      } else {
        i.en_attente.push({ produit, ...(insee ? { insee } : {}), nom: e.nom, demande_le: maintenant, motif: "mise_a_jour" });
        miseAJour = "lancee";
      }
      return { valeur: i, resultat: "pret" };
    }
    if (i.en_attente.some((x) => produitDe(x) === produit)) return { valeur: i, resultat: "deja_en_file" };
    if (!photos && limitePreparationAtteinte(d, i.en_attente, produit, table, estPret)) return { valeur: null, resultat: "limite" };
    i.en_attente.push({ produit, ...(insee ? { insee } : {}), nom, demande_le: maintenant, ...(photos ? { motif: "photos" as const } : {}) });
    return { valeur: i, resultat: "en_file" };
  });

  if (issue === "absent") return json({ erreur: "inscription_requise" }, 401);
  if (issue === "hors_perimetre") {
    return json({ erreur: "hors_perimetre", perimetres: droits.filter((d) => d.statut === "actif").map((d) => d.libelle) }, 403);
  }
  if (issue === "limite") return json({ erreur: "limite_preparation", max: MAX_EN_PREPARATION_EPCI }, 409);
  if (issue === "pret" && e) {
    const q = `produit=${encodeURIComponent(produit)}`;
    const note = noteDeVersion(e);
    if (miseAJour === "lancee") {
      await modifierJSON<EntreeFile[], null>("inventaire-file", cleDeFile(produit), (v) => ({
        valeur: [...(v ?? []).filter((x) => x.inscrit !== session.id), { inscrit: session.id, le: maintenant, motif: "mise_a_jour" as const }],
        resultat: null,
      }));
      await notifierLesFondateurs("mise_a_jour", produit);
    }
    const suite = miseAJour === "lancee" || miseAJour === "deja_en_preparation"
      ? `Cette version a plus d'un an : une nouvelle est en préparation, nous vous écrirons ${DELAI_ANNONCE}.\n\n`
      : miseAJour === "limite"
        ? `Cette version a plus d'un an. Trois inventaires de votre intercommunalité sont déjà en préparation : la mise à jour pourra être demandée dès que l'un d'eux sera prêt.\n\n`
        : "";
    if (premiereObtention) {
      await tenterMail(session.adresse, "InfraCarto : votre inventaire",
        `Bonjour,\n\nL'inventaire de ${e.nom} est disponible dans « Mon accès » : ${urlDuSite()}/#mon-acces\n\n` +
        `${note}\n\n${suite}InfraCarto`);
    }
    return json({
      statut: "pret", telechargement: `/api/inventaire/fichier?${q}`, tableau: `/api/inventaire/fichier?${q}&format=csv`,
      version: { version: e.version, etabli_le: dateDEtablissement(e), fraiche }, note,
      ...(miseAJour ? { mise_a_jour: miseAJour, ...(miseAJour !== "limite" ? { delai: DELAI_ANNONCE } : {}) } : {}),
    });
  }
  if (issue === "en_file") {
    await modifierJSON<EntreeFile[], null>("inventaire-file", cleDeFile(produit), (v) => ({
      valeur: [...(v ?? []).filter((x) => x.inscrit !== session.id), { inscrit: session.id, le: maintenant, ...(photos ? { motif: "photos" as const } : {}) }],
      resultat: null,
    }));
    // le nom saisi n'entre ni dans l'objet des mails ni dans le journal : seul le code du produit y figure
    await notifierLesFondateurs(photos ? "attente_photos" : "file_attente", produit);
    await tenterMail(session.adresse, photos ? "InfraCarto : nous vous préviendrons" : "InfraCarto : demande d'inventaire enregistrée",
      photos
        ? `Bonjour,\n\nIl n'y a pas encore assez de photos de rue de ${nom} sur Panoramax pour un inventaire. ` +
          `Nous vous écrirons dès qu'elles le permettront.\n\nInfraCarto`
        : `Bonjour,\n\nL'inventaire de ${nom} n'est pas encore prêt. Nous le préparons et vous écrivons ${DELAI_ANNONCE}.\n\nInfraCarto`);
  }
  return json(photos ? { statut: "prevenu" } : { statut: "en_attente", delai: DELAI_ANNONCE });
});

export const config: Config = { path: "/api/inventaire/demande", method: "POST" };
