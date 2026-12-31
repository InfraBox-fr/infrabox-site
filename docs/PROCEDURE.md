# Travailler à deux sur le site InfraCarto

Procédure pour Alix et Matthieu, écrite pour quelqu'un qui n'a jamais utilisé git.
Vos assistants IA suivent `CLAUDE.md`, à la racine du dépôt : Claude Code le lit tout seul.

## En deux phrases

Le code du site vit sur GitHub, dans le dépôt public **InfraBox-fr/infrabox-site**. Netlify publie
automatiquement ce qui est sur la branche `main` : on ne touche donc jamais `main` directement, on passe par une
« branche » de travail, dont Netlify fait un aperçu, avant de la fusionner. Depuis le 31/12/2026, GitHub refuse tout envoi direct sur `main`.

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
2. **Envoyer son nom d'utilisateur GitHub à Matthieu**, qui vous invite sur le dépôt du site.
   Accepter l'invitation reçue par mail (ou sur github.com/InfraBox-fr/infrabox-site/invitations).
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
   Il ne s'ouvre que dans un navigateur connecté à notre équipe Netlify.
8. **Fusionner** : bouton *Merge pull request* sur GitHub. Netlify met le site en ligne à jour tout seul en une minute.
   Une correction de bug peut être fusionnée par celui qui l'a faite, après avoir regardé l'aperçu. Ce qui touche à la partie de
   l'autre, ou change la présentation, attend son oui. Chaque mise en ligne consomme des crédits : regroupez.

## 3. Les règles pour ne pas s'écraser

- **Jamais de modification directe sur `main`**, ni de dépôt par glisser-déposer dans Netlify (Netlify Drop) :
  le prochain envoi depuis GitHub l'effacerait sans prévenir.
- **Les zones de chacun** : Matthieu décide des évolutions du site (17/12/2026) ; Alix corrige les bugs et retravaille la
  rubrique Documentation (31/12/2026), entre les balises `DOCUMENTATION:DEBUT` et `DOCUMENTATION:FIN` de `index.html`. Ce qui est entre
  `INVENTAIRE:DEBUT` et `INVENTAIRE:FIN` et le dossier `netlify/` restent à Matthieu. Détail : `CLAUDE.md`.
- **`netlify.toml` est commun** : il évolue sur décision de Matthieu ; toute modification est signalée dans le
  message de dépôt.
- **Aucun secret dans le dépôt** (clé, mot de passe, adresse mail personnelle) : ils se règlent dans
  Netlify → Site configuration → Environment variables.
- **Avant de commencer, toujours *Pull*** pour partir de la dernière version.
- **Si GitHub Desktop parle de « conflict »** : ne rien forcer, prévenir l'autre ; c'est que vous avez
  changé la même ligne tous les deux.

## 4. Pour vos assistants IA

Claude Code lit `CLAUDE.md` tout seul à l'ouverture du dossier. Avec un autre assistant, commencez votre demande par :

> Lis `CLAUDE.md` à la racine du dépôt et suis-le à la lettre.

## 5. Une seule fois : relier Netlify à GitHub (fait en décembre 2026, gardé pour mémoire)

1. Netlify → le site → **Site configuration → Build & deploy → Continuous deployment → Link repository**.
2. Choisir **GitHub**, autoriser l'application Netlify **sur l'organisation InfraBox-fr seulement**, et sur le
   seul dépôt `infrabox-site`.
3. Branche de production : `main`. Commande de build et dossier publié : ceux de `netlify.toml`.
4. Vérifier que **Deploy Previews** est sur *Any pull request*.
