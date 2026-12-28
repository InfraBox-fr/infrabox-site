// Dit si Géorisques répond comme site/modules/terrain/js/georisques.mjs l'attend. N'écrit rien.
// Usage : node outils/terrain/voir-georisques.mjs [longitude,latitude] [rayon en mètres]      (Pertuis par défaut : 3 mouvements ou plus)
import { adresse, fermeJusquAu, lire } from '../../site/modules/terrain/js/georisques.mjs';
const point = (process.argv[2] || '5.52,43.67').split(',').map(Number), rayon = Number(process.argv[3] || 5000), ferme = fermeJusquAu(); if (point.length !== 2 || ![...point, rayon].every(Number.isFinite)) { console.error('longitude,latitude attendues'); process.exit(2); }
if (ferme) { console.error(`Service fermé jusqu'au ${ferme} : rien n'a été demandé.`); process.exit(3); }
const r = await fetch(adresse(point, rayon), { headers: { 'User-Agent': 'client-generique/1.0', Origin: 'https://example.org' }, signal: AbortSignal.timeout(30000) }), t = await r.text();
console.log('code', r.status, '| type', r.headers.get('content-type'), '| lisible depuis un navigateur', r.headers.get('access-control-allow-origin') || 'NON');
try { const j = JSON.parse(t); console.log('champs de la réponse :', Object.keys(j).join(', '), '\nchamps d’un mouvement :', Object.keys(j.data?.[0] || {}).join(', ')); const l = lire(j); console.log(`FORMAT CONFORME : ${l.total} mouvements, ${l.pages} page(s).`); }
catch (e) { console.log(`FORMAT DIFFÉRENT (${e.message}) : corriger « lire », ou mettre BRANCHE à false.\n`, t.slice(0, 600)); process.exit(1); }
