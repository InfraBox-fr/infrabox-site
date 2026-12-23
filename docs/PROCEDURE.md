# Travailler à deux sur le site InfraCarto

Procédure pour Alix et Matthieu, écrite pour quelqu'un qui n'a jamais utilisé git.
À donner telle quelle à vos assistants IA, avec `docs/COORDINATION-SITE.md`.

## En deux phrases

Le code du site vit sur GitHub, dans le dépôt privé **InfraBox-fr/infrabox-site**. Netlify publie
automatiquement ce qui est sur la branche `main` : on ne touche donc jamais `main` directement, on passe par une
« branche » de travail que l'autre regarde avant de la fusionner.

## Le vocabulaire (5 mots suffisent)

| Mot | Ce que c'est |
|---|---|
| **Dépôt** (repository) | Le dossier du site, avec tout son historique. Il existe en ligne (GitHub) et en copie sur chaque ordinateur. |
| **Commit** | Une sauvegarde nommée : « j'ai changé ceci ». On peut toujours revenir à un commit précédent. |
| **Branche** | Une version parallèle du site, pour travailler sans toucher à celle qui est en ligne. `main` = le site en ligne. |
| **Push / Pull** | Envoyer ses commits vers GitHub / récupérer ceux de l'autre. |
| **Pull request** (PR) | La demande « regarde ma branche et fusionne-la dans `main` ». Netlify y ajoute un lien d'aperçu. |

## 1. Une seule fois : s'installer

1. **Créer un compte GitHub** sur github.com/signup (offre Free), puis activer la double vérification :
   photo en haut à droite → Settings → Password and authentication → Enable two-factor authentication.
   **Garder les codes de secours.**
2. **Envoyer son nom d'utilisateur GitHub à Matthieu**, qui vous invite dans l'organisation InfraBox-fr.
   Accepter l'invitation reçue par mail (ou sur github.com/InfraBox-fr).
3. **Installer GitHub Desktop** (desktop.github.com), s'y connecter avec son compte GitHub.
   Si vous travaillez avec un assistant IA qui sait utiliser git (Claude Code, Cursor…), il peut le faire
   à votre place : donnez-lui ce fichier.
4. **Récupérer le site** : dans GitHub Desktop, File → Clone repository → `InfraBox-fr/infrabox-site` → Clone.
   Un dossier `infrabox-site` apparaît sur votre ordinateur.

## 2. À chaque modification : le cycle

1. **Mettre sa copie à jour** : GitHub Desktop → bouton *Fetch origin* puis *Pull origin*, sur `main`.
2. **Créer une branche** : menu Branch → New branch → un nom court qui dit ce que vous faites
   (`alix-page-contact`, `inventaire-texte-volet`…).
3. **Modifier les fichiers** (dans `site/`) avec votre éditeur ou votre IA. Pour voir le résultat, ouvrez
   `site/index.html` dans votre navigateur.
4. **Faire un commit** : dans GitHub Desktop, écrire en bas à gauche une phrase qui dit ce qui a changé →
   *Commit to <votre branche>*.
5. **Envoyer** : bouton *Publish branch* (la première fois) puis *Push origin*.
6. **Ouvrir une pull request** : bouton *Create Pull Request*, qui ouvre GitHub. Décrire en deux lignes.
7. **Regarder l'aperçu** : au bout d'une minute, Netlify ajoute dans la pull request un lien
   *Deploy Preview*. C'est le site complet avec vos changements, **sans toucher au site en ligne**.
   Envoyez ce lien à l'autre.
8. **Fusionner** : quand l'autre a dit oui, bouton *Merge pull request* sur GitHub. Netlify met le site
   en ligne à jour tout seul en une minute.

## 3. Les règles pour ne pas s'écraser

- **Jamais de modification directe sur `main`**, ni de dépôt par glisser-déposer dans Netlify (Netlify Drop) :
  le prochain envoi depuis GitHub l'effacerait sans prévenir.
- **Les zones de chacun** : tout ce qui est entre `INVENTAIRE:DEBUT` et `INVENTAIRE:FIN` dans `index.html`,
  le dossier `netlify/` et `package.json` relèvent de Matthieu (l'inventaire de ma commune) ; tout le reste
  relève d'Alix. On peut proposer un changement dans la zone de l'autre, mais par une pull request qu'il
  valide. Depuis le 17/12/2026, Matthieu décide de toutes les évolutions conceptuelles du site ; Alix corrige
  surtout des bugs. Détail : `docs/COORDINATION-SITE.md`.
- **`netlify.toml` est commun** : il évolue sur décision de Matthieu ; toute modification est signalée dans le
  message de dépôt.
- **Aucun secret dans le dépôt** (clé, mot de passe, adresse mail personnelle) : ils se règlent dans
  Netlify → Site configuration → Environment variables.
- **Avant de commencer, toujours *Pull*** pour partir de la dernière version.
- **Si GitHub Desktop parle de « conflict »** : ne rien forcer, prévenir l'autre ; c'est que vous avez
  changé la même ligne tous les deux.

## 4. Pour vos assistants IA

Copiez ceci au début de votre demande :

> Le site est dans le dépôt git InfraBox-fr/infrabox-site. Lis `docs/PROCEDURE.md` et
> `docs/COORDINATION-SITE.md` avant toute modification. Travaille sur une nouvelle branche, jamais sur `main`,
> et ne pousse pas sur `main`. Ne modifie pas les zones `INVENTAIRE:DEBUT` / `INVENTAIRE:FIN`, le dossier
> `netlify/` ni `netlify.toml` sans le signaler. N'écris aucun secret ni aucune adresse personnelle dans les
> fichiers. Termine par une pull request.

## 5. Une seule fois : relier Netlify à GitHub (déjà fait ou à faire par Matthieu)

1. Netlify → le site → **Site configuration → Build & deploy → Continuous deployment → Link repository**.
2. Choisir **GitHub**, autoriser l'application Netlify **sur l'organisation InfraBox-fr seulement**, et sur le
   seul dépôt `infrabox-site`.
3. Branche de production : `main`. Commande de build : vide. Dossier publié : `site` (déjà écrit dans
   `netlify.toml`).
4. Vérifier que **Deploy Previews** est sur *Any pull request*.

`main` contient exactement le site tel qu'il était en ligne le 06/12/2026 : le relier ne change rien
au site public. La première vraie modification passera par une pull request.
