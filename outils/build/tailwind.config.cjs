// Tailwind compilé au build (passe mobile, lot 5, T9) : même version majeure (3.4.17, celle que servait
// cdn.tailwindcss.com) et même configuration que le script du CDN, c'est-à-dire aucune (la page ne déclarait pas de
// `tailwind.config`) : thème par défaut, sans extension ni greffon.
//
// Le CDN compilait dans le navigateur les classes présentes dans la page. Ici, on les cherche d'avance dans tous les
// fichiers qui écrivent du HTML : les .html, et les .js / .mjs, où beaucoup de classes sont écrites dans des chaînes
// (gabarits `${}`), modules compris. Une classe fabriquée par morceaux (« "bg-" + couleur ») ne serait pas trouvée :
// l'écrire toujours en entier (essai : outils/essais-tailwind.mjs).
module.exports = {
  content: {
    relative: true,
    files: [
      '../../site/**/*.{html,js,mjs}',
      // Données et bibliothèques tierces : pas de classes du site, et des milliers de fichiers
      '!../../site/donnees/**',
      '!../../site/modules/*/donnees/**',
      '!../../site/modules/*/lib/**',
      '!../../site/modules/infratrafic/pyodide/**',
    ],
  },
  theme: { extend: {} },
  plugins: [],
};
