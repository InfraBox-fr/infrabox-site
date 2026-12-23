// GET  /api/inventaire/etat — public, sans donnée personnelle (23/12/2026). La page s'en sert pour choisir entre les vraies
//      routes et la démonstration : {mode: "demonstration"} tant que les variables ne sont pas réglées ; sinon {mode: "reel",
//      communes_ouvertes: [{insee, nom}] | null (null : tout est ouvert), mails: vrai si un prestataire de mails est réglé}.
//      Aucune valeur de variable n'est rendue. Gardé 5 minutes par le réseau de Netlify, qui l'oublie à chaque déploiement.
// POST /api/inventaire/deconnexion — « Me déconnecter » : le cookie de session est HttpOnly, seul le serveur l'efface.
import type { Config } from "@netlify/functions";
import { cookieEfface, json, mailsRegles, serveurRegle, traiter } from "../lib/inventaire.mts";
import { listeOuverte } from "../lib/inventaire-beta.mts";

export default traiter(async (req: Request) => {
  if (new URL(req.url).pathname === "/api/inventaire/deconnexion") {
    return req.method === "POST" ? json({ statut: "deconnecte" }, 200, { "set-cookie": cookieEfface }) : json({ erreur: "methode" }, 405);
  }
  if (req.method !== "GET") return json({ erreur: "methode" }, 405);
  return json(serveurRegle() ? { mode: "reel", communes_ouvertes: listeOuverte(), mails: mailsRegles() } : { mode: "demonstration" }, 200,
    { "cache-control": "public, max-age=60", "netlify-cdn-cache-control": "public, max-age=300" });
});

export const config: Config = { path: ["/api/inventaire/etat", "/api/inventaire/deconnexion"], method: ["GET", "POST"] };
