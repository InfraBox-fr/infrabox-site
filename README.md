# Site InfraCarto

Le site public d'InfraCarto, publié par Netlify.

- `CLAUDE.md` : les consignes pour toute IA qui modifie le dépôt, à lire en premier.
- `site/` : les pages publiées. `index.html` porte l'accueil et les rubriques, `modules/` un dossier par outil.
- `netlify.toml` : les réglages de Netlify, dont la commande de build (`npm run build`) et les en-têtes de cache.
- Build (Netlify) : `npm install`, puis `npm run build` = Tailwind compilé en `site/commun/tailwind.css` (hors Git,
  configuration dans `outils/build/`), puis les objets OpenStreetMap pré-extraits (`outils/build/recuperer_objets_osm.sh`)
  et les parcelles des personnes publiques (`outils/build/recuperer_parcelles_publiques.sh`).
- Aperçu local sans build : servir `site/` tel quel (`python3 -m http.server --bind 127.0.0.1 --directory site`) ;
  la feuille compilée manque alors et la page charge Tailwind depuis son CDN, comme avant. Pour voir exactement ce que
  Netlify publiera : `npm install && npm run construire:css`.
- Fichiers gardés un an par les navigateurs (Pyodide, GEOS, proj4, Leaflet des modules) : leur dossier porte leur
  version ; une autre version va dans un autre dossier (essai : `node outils/essais-cache-et-icones.mjs`).
- `docs/` : la procédure pour travailler à deux et les règles de partage du fichier.

Règle d'or : on ne travaille jamais directement sur `main`, et GitHub le refuse. Chacun crée une branche, Netlify en fait un
aperçu, on le regarde, puis on fusionne. Voir `docs/PROCEDURE.md`.
