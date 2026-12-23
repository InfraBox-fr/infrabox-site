// Message à l'usager quand le moteur de calcul ne démarre pas (demande de l'utilisateur du 11/12/2026 : les postes et
// réseaux de mairie peuvent bloquer le téléchargement du moteur). Texte simple, un code court, de quoi transmettre au
// service informatique, et un bouton « Réessayer ».

const CAUSES = {
  "IT-WASM": "Ce navigateur ou ce poste n'autorise pas WebAssembly, la technique qui fait tourner le moteur de calcul.",
  "IT-WORKER": "Ce navigateur refuse de lancer le calcul en arrière-plan (navigateur trop ancien ou bridé).",
  "IT-DELAI": "Le téléchargement du moteur de calcul n'a pas abouti en 3 minutes.",
  "IT-MOTEUR": "Le téléchargement du moteur de calcul a été refusé ou interrompu.",
  "IT-NOYAU": "Les fichiers d'InfraTrafic n'ont pas pu être lus sur notre site.",
  "IT-EXPORT": "Les éléments nécessaires au PDF ou à l'Excel n'ont pas pu être téléchargés.",
};

export function messageDeBlocage(e) {
  const code = (e && e.code) || "IT-MOTEUR";
  const hote = location.host || "le site InfraCarto";
  const chemin = location.pathname.replace(/[^/]*$/, "");
  return `
  <div class="alerte rouge" role="alert">
    <p style="margin:0 0 .4rem"><strong>Le calcul n'a pas pu démarrer.</strong> Le réseau de votre collectivité bloque
      peut-être le téléchargement du moteur de calcul (jusqu'à 14 Mo, 6,4 Mo compressés). ${CAUSES[code] || ""}</p>
    <p style="margin:0 0 .4rem">Essayez depuis un autre réseau (partage de connexion d'un téléphone, par exemple) ou un
      autre navigateur récent, ou transmettez ce message à votre service informatique.</p>
    <details><summary>Pour le service informatique (code <strong>${code}</strong>)</summary>
      <ul class="petit" style="margin:.4rem 0">
        <li>Autoriser <code>${location.protocol}//${hote}${chemin}</code> et tout ce qu'il contient, en particulier
          <code>${chemin}pyodide/</code> : fichiers <code>.wasm</code> (type <code>application/wasm</code>),
          <code>.mjs</code>, <code>.zip</code>, <code>.whl</code> et <code>.json</code>.</li>
        <li>À défaut, source de secours : <code>https://cdn.jsdelivr.net/pyodide/v314.0.8/full/</code> (mêmes types de fichiers).</li>
        <li>Le navigateur doit autoriser WebAssembly et les Web Workers de type module (Firefox, Chrome, Edge ou
          Safari des trois dernières années).</li>
        <li>Carte et recherche d'adresse : <code>https://data.geopf.fr</code> (Géoplateforme de l'IGN).</li>
        <li>Détail technique : <code>${String((e && e.message) || "").replace(/[<>&]/g, "").slice(0, 300)}</code></li>
      </ul>
    </details>
    <div class="boutons" style="margin-top:.5rem"><button type="button" class="bouton secondaire" data-reessayer>Réessayer</button></div>
  </div>`;
}
