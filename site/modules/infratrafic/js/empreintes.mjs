// Empreintes SHA-256 du moteur, relevées sur les fichiers de Pyodide 314.0.8 servis par ce site (pyodide/314.0.8/) et
// identiques à ceux du CDN jsDelivr à la même version. Chaque fichier est vérifié avant usage, quelle que soit
// sa provenance (site ou CDN) : un fichier qui ne correspond pas est refusé et le moteur ne démarre pas.
// Les roues de la distribution (micropip, pillow, charset_normalizer) sont vérifiées par Pyodide lui-même
// contre pyodide-lock.json, dont l'empreinte est vérifiée ici ; les roues servies avec le module (roues/) sont
// vérifiées ici avant installation.
// À refaire à chaque changement de version, dans un nouveau dossier pyodide/<version>/ (cache d'un an : un dossier
// ne change jamais de contenu) : shasum -a 256 pyodide/<version>/* roues/*.whl
export const EMPREINTES_MOTEUR = {
  "pyodide.mjs": "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
  "pyodide.asm.mjs": "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
  "pyodide.asm.wasm": "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
  "python_stdlib.zip": "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
  "pyodide-lock.json": "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010",
};
export const EMPREINTES_ROUES = {
  "et_xmlfile-2.0.0-py3-none-any.whl": "7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa",
  "openpyxl-3.1.5-py2.py3-none-any.whl": "5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2",
  "reportlab-5.1.3-py3-none-any.whl": "1e2f6879aa1c62c329620f2658204a2bf48dd4203d03d2b221b43aa466deb372",
};

/** SHA-256 hexadécimal d'un ArrayBuffer (ou d'une vue). */
export async function sha256(octets) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", octets));
  return [...h].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Rejette si l'empreinte ne correspond pas. */
export async function verifier(nom, octets, attendue) {
  const vue = await sha256(octets);
  if (!attendue || vue !== attendue) throw new Error(`${nom} : empreinte inattendue (${vue.slice(0, 12)}…), fichier refusé`);
  return octets;
}
