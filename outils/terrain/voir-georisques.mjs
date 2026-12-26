// À lancer une fois le service rouvert : dit si Géorisques répond comme site/modules/terrain/js/georisques.mjs l'attend. N'écrit rien.
// Usage : node outils/terrain/voir-georisques.mjs [code INSEE]      (Pertuis par défaut : 4 mouvements dans la copie publique de 2024)
import { adresse, fermeJusquAu, lire } from '../../site/modules/terrain/js/georisques.mjs';
const insee = process.argv[2] || '84089', ferme = fermeJusquAu(); if (!/^\d[\dAB]\d{3}$/.test(insee)) { console.error('code INSEE attendu'); process.exit(2); }
if (ferme) { console.error(`Service fermé jusqu'au ${ferme} : rien n'a été demandé.`); process.exit(3); }
const r = await fetch(adresse(insee), { headers: { 'User-Agent': 'client-generique/1.0', Origin: 'https://example.org' }, signal: AbortSignal.timeout(30000) }), t = await r.text();
console.log('code', r.status, '| type', r.headers.get('content-type'), '| lisible depuis un navigateur', r.headers.get('access-control-allow-origin') || 'NON');
try { const j = JSON.parse(t); console.log('champs de la réponse :', Object.keys(j).join(', '), '\nchamps d’un mouvement :', Object.keys(j.data?.[0] || {}).join(', ')); const l = lire(j); console.log(`FORMAT CONFORME : ${l.total} mouvements, ${l.pages} page(s). Reste à relire la licence avant de mettre BRANCHE à true.`); }
catch (e) { console.log(`FORMAT DIFFÉRENT (${e.message}) : corriger « lire » avant de brancher.\n`, t.slice(0, 600)); process.exit(1); }
