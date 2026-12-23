// Maquette « Rédiger et publier un arrêté de voirie » : schémas de principe de la signalisation temporaire, joints en
// annexe d'un arrêté de l'État (18/12/2026). Pur (aucun accès au DOM ni au réseau) : renvoie des chaînes SVG.
//
// DROITS : ces schémas sont DESSINÉS ICI, trait par trait, par InfraCarto, d'après les principes publics de la
// signalisation temporaire (instruction interministérielle sur la signalisation routière, huitième partie : annonce
// du chantier, réduction de la vitesse, biseau de rabattement balisé par des cônes et signalé par une flèche
// lumineuse, zone balisée, fin de prescription). Aucune image ni planche d'un guide ou d'un tiers n'est copiée, et
// les schémas ne portent pas les numéros des schémas des guides. Les panneaux sont figurés de façon simplifiée et
// nommés par leur code du code de la route (AK5, B14, B3a, B31, K8, K5a, K2…).
//
// Ce sont des schémas DE PRINCIPE, sans échelle : les distances (d1, d2…) sont à fixer par le service d'après
// l'instruction et la vitesse pratiquée, comme le nombre de voies, la gamme des panneaux et leur répétition à gauche.
// La circulation va du bas vers le haut de la feuille.

export const L = 360, H = 600;  // viewBox ; la forme « 0 0 L H » est lue par la page pour la conversion en PNG
export const POLICE = 'font-family="Arial, Helvetica, sans-serif"';
export const t = (x, y, txt, { taille = 11, ancre = 'start', gras = false, couleur = '#0f172a', halo = false } = {}) =>
  `<text x="${x}" y="${y}" ${POLICE} font-size="${taille}" text-anchor="${ancre}"${gras ? ' font-weight="700"' : ''} fill="${couleur}"${halo ? ' stroke="#fff" stroke-width="3" paint-order="stroke"' : ''}>${txt}</text>`;

// Panneaux, figurés simplement (centre x, y)
export const mat = (x, y) => `<line x1="${x}" y1="${y + 10}" x2="${x}" y2="${y + 26}" stroke="#475569" stroke-width="2"/>`;
export const PANNEAUX = {
  // danger « travaux » : triangle à bord rouge sur fond jaune (signalisation temporaire), silhouette stylisée
  AK5: (x, y) => `${mat(x, y)}<path d="M${x} ${y - 14} L${x + 14} ${y + 11} L${x - 14} ${y + 11} Z" fill="#facc15" stroke="#dc2626" stroke-width="3" stroke-linejoin="round"/>`
    + `<circle cx="${x + 1}" cy="${y - 2}" r="2" fill="#111"/><path d="M${x - 1} ${y + 1} l-3 7 M${x - 1} ${y + 1} l4 6 M${x - 5} ${y + 3} l7 -1" stroke="#111" stroke-width="1.6" fill="none"/>`,
  // limitation de vitesse : disque blanc à couronne rouge
  B14: (x, y, v = '') => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="#fff" stroke="#dc2626" stroke-width="3.5"/>${t(x, y + 4, v, { taille: 10, ancre: 'middle', gras: true })}`,
  // dépassement interdit aux poids lourds : disque à couronne rouge, deux silhouettes
  B3a: (x, y) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="#fff" stroke="#dc2626" stroke-width="3.5"/><rect x="${x - 8}" y="${y - 3}" width="7" height="6" fill="#dc2626"/><rect x="${x + 1}" y="${y - 3}" width="7" height="6" fill="#111"/>`,
  // fin de toutes les interdictions : disque blanc, barres obliques grises
  B31: (x, y) => `${mat(x, y)}<circle cx="${x}" cy="${y}" r="12" fill="#fff" stroke="#64748b" stroke-width="1.5"/><path d="M${x - 7} ${y + 7} L${x + 7} ${y - 7} M${x - 4} ${y + 9} L${x + 9} ${y - 4} M${x - 9} ${y + 4} L${x + 4} ${y - 9}" stroke="#64748b" stroke-width="1.5"/>`,
  // panneau d'information temporaire (fond jaune), texte libre
  KC: (x, y, txt = '') => `${mat(x, y + 4)}<rect x="${x - 30}" y="${y - 10}" width="60" height="24" rx="2" fill="#facc15" stroke="#111" stroke-width="1"/>${t(x, y + 6, txt, { taille: 8, ancre: 'middle', gras: true })}`,
};
// Flèche lumineuse de rabattement (K8), sens « vers la gauche » (-1) ou « vers la droite » (1)
export const K8 = (x, y, sens) => `<rect x="${x - 14}" y="${y - 9}" width="28" height="18" fill="#111" rx="2"/><path d="M${x - 8 * sens} ${y} l${14 * sens} 0 m${-5 * sens} -5 l${5 * sens} 5 l${-5 * sens} 5" stroke="#facc15" stroke-width="2.4" fill="none"/>`;
// Cônes (K5a) le long d'un segment, n intervalles
export function cones(x1, y1, x2, y2, n) {
  let s = '';
  for (let i = 0; i <= n; i++) {
    const x = x1 + (x2 - x1) * i / n, y = y1 + (y2 - y1) * i / n;
    s += `<path d="M${x.toFixed(1)} ${(y - 4).toFixed(1)} l3.2 7 l-6.4 0 Z" fill="#f97316" stroke="#fff" stroke-width=".6"/>`;
  }
  return s;
}
// Barrière (K2) : barre à bandes rouges et blanches
export const barriere = (x1, x2, y) => {
  let s = `<rect x="${x1}" y="${y - 3}" width="${x2 - x1}" height="6" fill="#fff" stroke="#b91c1c" stroke-width="1"/>`;
  for (let x = x1; x < x2 - 6; x += 12) s += `<rect x="${x}" y="${y - 3}" width="6" height="6" fill="#dc2626"/>`;
  return s;
};
// Zone de travaux hachurée. Hachures tracées une à une (pas de motif à identifiant : plusieurs schémas, l'aperçu et
// l'acte imprimé coexistent dans la page, et un motif d'un bloc masqué ne s'affiche pas ailleurs).
function hachures(x1, y1, x2, y2, pas = 9) {
  let d = '';
  for (let k = x1 - (y2 - y1); k < x2; k += pas) {
    // segment de (k, y2) à (k + h, y1), coupé au rectangle
    const h = y2 - y1, ta = Math.max(0, (x1 - k) / h), tb = Math.min(1, (x2 - k) / h);
    if (tb <= ta) continue;
    d += `M${(k + ta * h).toFixed(1)} ${(y2 - ta * h).toFixed(1)}L${(k + tb * h).toFixed(1)} ${(y2 - tb * h).toFixed(1)}`;
  }
  return `<path d="${d}" stroke="#b45309" stroke-width="1.6"/>`;
}
export const zone = (x1, y1, x2, y2) => `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="#fde68a"/>${hachures(x1, y1, x2, y2)}<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="none" stroke="#b45309" stroke-width="1"/>`
  + (x2 - x1 < 45 ? '' : t((x1 + x2) / 2, (y1 + y2) / 2, 'zone de', { taille: 9, ancre: 'middle', couleur: '#7c2d12', halo: true }) + t((x1 + x2) / 2, (y1 + y2) / 2 + 11, 'travaux', { taille: 9, ancre: 'middle', couleur: '#7c2d12', halo: true }));
// Repère de distance sur la marge de gauche
export const distance = (y1, y2, nom, x = 14) => `<path d="M${x} ${y1} L${x} ${y2} M${x - 4} ${y1} L${x + 4} ${y1} M${x - 4} ${y2} L${x + 4} ${y2}" stroke="#334155" stroke-width="1"/>${t(x + 4, (y1 + y2) / 2 + 4, nom, { taille: 10, couleur: '#334155' })}`;
export const fleche = (x, y) => `<path d="M${x} ${y + 26} L${x} ${y} m-5 8 l5 -8 l5 8" stroke="#fff" stroke-width="2.5" fill="none" opacity=".9"/>`;
// Chaussée à n voies (largeur 50 chacune), bande dérasée de gauche (10) et BAU (30) ; x0 : bord gauche de la chaussée
function chaussee(x0, n = 2, { bau = true, y1 = 0, y2 = H - 30, terreplein = true } = {}) {
  const xg = x0 + 10, xd = xg + 50 * n, xb = xd + (bau ? 30 : 0);
  let s = terreplein ? `<rect x="${x0 - 18}" y="${y1}" width="18" height="${y2 - y1}" fill="#bbf7d0"/><line x1="${x0 - 2}" y1="${y1}" x2="${x0 - 2}" y2="${y2}" stroke="#64748b" stroke-width="2"/>` : '';
  s += `<rect x="${x0}" y="${y1}" width="${xb - x0}" height="${y2 - y1}" fill="#9ca3af"/>`;
  s += `<line x1="${xg}" y1="${y1}" x2="${xg}" y2="${y2}" stroke="#fff" stroke-width="2"/><line x1="${xd}" y1="${y1}" x2="${xd}" y2="${y2}" stroke="#fff" stroke-width="2"/>`;
  for (let i = 1; i < n; i++) s += `<line x1="${xg + 50 * i}" y1="${y1}" x2="${xg + 50 * i}" y2="${y2}" stroke="#fff" stroke-width="2" stroke-dasharray="14 10"/>`;
  return { svg: s, xg, xd, xb };
}
const PIED = `<rect x="0" y="${H - 30}" width="${L}" height="30" fill="#fff"/>`
  + t(6, H - 17, 'Schéma de principe InfraCarto, sans échelle ; circulation du bas vers le haut.', { taille: 9, couleur: '#475569' })
  + t(6, H - 5, 'd1, d2… : distances à fixer selon l’IISR (8e partie) et la vitesse.', { taille: 9, couleur: '#475569' });
const cadre = (titre, corps) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="${titre.replace(/"/g, '&quot;')}"><rect width="${L}" height="${H}" fill="#fff"/>${corps}${PIED}</svg>`;
// Légende des panneaux à droite (x), de bas en haut
const pose = (l, x) => l.map(([y, p, ...a]) => (typeof p === 'function' ? p(x, y, ...a.slice(0, -1)) : PANNEAUX[p](x, y, ...a.slice(0, -1))) + t(x + (p === 'KC' ? 34 : 18), y + 4, a[a.length - 1] ?? p, { taille: 9 })).join('');

// Neutralisation d'une voie (droite ou gauche) d'une chaussée à deux voies
function neutralisation(cote) {
  const c = chaussee(70, 2);
  const droite = cote === 'droite';
  const [xa, xb] = droite ? [c.xg + 50, c.xb] : [c.xg - 10, c.xg + 50];
  const bordFerme = droite ? c.xb - 4 : c.xg - 6;
  let s = c.svg + zone(xa + 4, 150, xb - 4, 330);
  // biseau de rabattement : du bord de la voie fermée à la ligne de séparation
  s += cones(bordFerme, 430, droite ? c.xg + 54 : c.xg + 46, 340, 6) + cones(droite ? c.xg + 54 : c.xg + 46, 330, droite ? c.xg + 54 : c.xg + 46, 150, 9);
  s += cones(droite ? c.xg + 54 : c.xg + 46, 140, bordFerme, 100, 3);
  s += K8(droite ? c.xd + 14 : c.xg + 6, 448, droite ? -1 : 1) + t(droite ? c.xd + 30 : c.xg + 24, 452, 'K8', { taille: 9 });
  s += fleche(droite ? c.xg + 25 : c.xg + 75, 470);
  s += pose([[530, 'AK5', 'AK5'], [490, 'B14', '90', 'B14'], [400, 'B14', '70', 'B14 + B3a'], [60, 'B31', 'B31']], 300);
  s += PANNEAUX.B3a(300, 372);
  s += distance(530, 490, 'd1') + distance(490, 430, 'd2') + distance(330, 150, 'zone') + distance(100, 60, 'd3');
  return s;
}
function neutralisationBAU() {
  const c = chaussee(70, 2);
  let s = c.svg + zone(c.xd + 4, 170, c.xb - 2, 320);
  s += cones(c.xb - 4, 400, c.xd + 2, 340, 5) + cones(c.xd + 2, 330, c.xd + 2, 170, 8) + cones(c.xd + 2, 160, c.xb - 4, 120, 3);
  s += fleche(c.xg + 25, 470) + fleche(c.xg + 75, 470);
  s += pose([[520, 'AK5', 'AK5'], [440, 'KC', 'BAU fermée', 'information'], [80, 'B31', 'B31 (si vitesse abaissée)']], 300);
  s += distance(520, 440, 'd1') + distance(440, 400, 'd2') + distance(320, 170, 'zone');
  return s;
}
// Fermeture d'une bretelle de sortie : la section courante reste ouverte
function bretelleSortie() {
  const c = chaussee(50, 2);
  let s = c.svg;
  // bretelle divergente vers la droite
  s += `<path d="M${c.xb} 330 C ${c.xb + 30} 260, ${c.xb + 70} 200, ${c.xb + 90} 40 L ${c.xb + 130} 40 C ${c.xb + 110} 200, ${c.xb + 70} 300, ${c.xb} 400 Z" fill="#9ca3af"/>`;
  s += cones(c.xb - 2, 400, c.xb + 32, 300, 6) + barriere(c.xb + 58, c.xb + 112, 210) + t(c.xb + 60, 200, 'K2', { taille: 9 });
  s += t(c.xb + 74, 150, 'bretelle', { taille: 9 }) + t(c.xb + 74, 161, 'fermée', { taille: 9 });
  s += fleche(c.xg + 25, 470) + fleche(c.xg + 75, 470);
  s += PANNEAUX.KC(c.xb + 60, 520, 'SORTIE FERMÉE') + t(c.xb + 20, 558, 'information (avant la sortie)', { taille: 9 });
  s += PANNEAUX.KC(c.xb + 60, 450, 'DÉVIATION') + t(c.xb + 20, 488, 'déviation par la sortie suivante', { taille: 9 });
  s += distance(520, 450, 'd1') + distance(450, 400, 'd2');
  return s;
}
// Fermeture d'une bretelle d'accès (18/12/2026, septième schéma) : la section courante reste ouverte ; la bretelle qui
// converge par la droite est barrée à son origine (K2), son raccordement est fermé par des cônes le long du bord de la
// chaussée, l'information et la déviation sont données sur la voie d'accès, en amont.
function bretelleAcces() {
  const c = chaussee(50, 2), xb = c.xb;
  let s = c.svg;
  // bretelle convergente : son bord gauche rejoint la chaussée au nez (y 330), son bord droit en fin d'insertion (y 200)
  s += `<path d="M${xb} 330 C ${xb + 40} 400, ${xb + 90} 480, ${xb + 90} 570 L ${xb + 130} 570 C ${xb + 130} 430, ${xb + 80} 280, ${xb} 200 Z" fill="#9ca3af"/>`;
  s += zone(xb + 74, 390, xb + 112, 440);
  s += cones(xb - 2, 340, xb - 2, 190, 10);
  s += barriere(xb + 80, xb + 130, 470) + t(xb + 84, 462, 'K2', { taille: 9 });
  s += fleche(c.xg + 25, 470) + fleche(c.xg + 75, 470);
  s += t(xb + 6, 150, 'bretelle d’accès', { taille: 9 }) + t(xb + 6, 161, 'fermée : raccordement', { taille: 9 }) + t(xb + 6, 172, 'balisé par des cônes', { taille: 9 });
  s += PANNEAUX.KC(xb + 104, 520, 'ACCÈS FERMÉ') + t(xb - 60, 556, 'information et déviation en amont,', { taille: 9 }) + t(xb - 60, 567 - 2, 'sur la voie d’accès', { taille: 9 });
  s += distance(520, 470, 'd1', xb + 150);
  return s;
}
// Coupure de la section courante : sortie obligatoire par la bretelle, déviation
function coupure() {
  const c = chaussee(50, 2);
  let s = c.svg;
  s += `<path d="M${c.xb} 330 C ${c.xb + 30} 260, ${c.xb + 70} 200, ${c.xb + 90} 40 L ${c.xb + 130} 40 C ${c.xb + 110} 200, ${c.xb + 70} 300, ${c.xb} 400 Z" fill="#9ca3af"/>`;
  // biseau en deux temps : voie de gauche puis voie de droite, vers la sortie
  s += cones(c.xg + 2, 470, c.xg + 50, 400, 5) + cones(c.xg + 50, 390, c.xb - 2, 320, 5);
  s += barriere(c.xg, c.xb, 290) + t(c.xg + 4, 282, 'K2 — section fermée', { taille: 9 });
  s += zone(c.xg + 6, 90, c.xb - 6, 270);
  s += K8(c.xg + 30, 488, 1) + K8(c.xg + 80, 410, 1);
  s += fleche(c.xg + 75, 530);
  s += PANNEAUX.KC(c.xb + 60, 540, 'SORTIE OBLIGATOIRE') + PANNEAUX.KC(c.xb + 100, 120, 'DÉVIATION');
  s += distance(540, 470, 'd1') + distance(470, 320, 'biseaux');
  return s;
}
// Basculement sur la chaussée opposée : mise à double sens d'une chaussée
function basculement() {
  const g = chaussee(40, 2, { bau: false, terreplein: false });
  const d = chaussee(190, 2, { bau: false, terreplein: false });
  let s = g.svg + d.svg + `<rect x="${g.xd}" y="0" width="${d.xg - 10 - g.xd}" height="${H - 30}" fill="#bbf7d0"/>`;
  // ouvertures du terre-plein central et trajectoire basculée
  s += `<rect x="${g.xd}" y="380" width="${d.xg - 10 - g.xd}" height="60" fill="#9ca3af"/><rect x="${g.xd}" y="70" width="${d.xg - 10 - g.xd}" height="60" fill="#9ca3af"/>`;
  s += `<path d="M${d.xg + 25} 520 L${d.xg + 25} 450 L${g.xg + 75} 380 L${g.xg + 75} 130 L${d.xg + 25} 70 L${d.xg + 25} 10" stroke="#2563eb" stroke-width="3" fill="none" stroke-dasharray="7 5"/>`;
  s += `<path d="M${g.xg + 25} 20 L${g.xg + 25} 520" stroke="#334155" stroke-width="2" fill="none" stroke-dasharray="3 6"/>`;
  s += cones(g.xg + 50, 380, g.xg + 50, 130, 12) + zone(d.xg + 4, 140, d.xd - 4, 370);
  s += cones(d.xd - 2, 470, d.xg + 52, 450, 3);
  s += t(g.xg + 2, 545, 'sens opposé', { taille: 9 }) + t(d.xg, 545, 'sens basculé', { taille: 9, couleur: '#1d4ed8' });
  s += pose([[500, 'AK5', 'AK5'], [460, 'B14', '70', 'B14 + B3a']], 312) + PANNEAUX.B3a(312, 432);
  s += distance(500, 450, 'd1') + distance(370, 140, 'zone');
  return s;
}

export const SCHEMAS = [
  { id: 'neutralisation-droite', titre: 'Neutralisation de la voie de droite d’une chaussée à deux voies', mesures: [['neutralisation', /droite/]], dessin: () => neutralisation('droite') },
  { id: 'neutralisation-gauche', titre: 'Neutralisation de la voie de gauche d’une chaussée à deux voies', mesures: [['neutralisation', /gauche|médiane/]], dessin: () => neutralisation('gauche') },
  { id: 'neutralisation-bau', titre: 'Neutralisation de la bande d’arrêt d’urgence', mesures: [['neutralisation', /arrêt d’urgence|dérasée/]], dessin: neutralisationBAU },
  { id: 'bretelle-sortie', titre: 'Fermeture d’une bretelle de sortie, section courante ouverte', mesures: [['bretelle', /sortie/]], dessin: bretelleSortie },
  { id: 'bretelle-acces', titre: 'Fermeture d’une bretelle d’accès, section courante ouverte', mesures: [['bretelle', /accès|entrée/]], dessin: bretelleAcces },
  { id: 'coupure-sortie', titre: 'Fermeture de la section courante, sortie obligatoire et déviation', mesures: [['coupure']], dessin: coupure },
  { id: 'basculement', titre: 'Basculement de la circulation sur la chaussée opposée', mesures: [['basculement']], dessin: basculement },
];
export const schema = id => SCHEMAS.find(x => x.id === id) || null;
export const MAX_SCHEMAS = 7;
export const svgSchema = id => { const x = schema(id); return x ? cadre(x.titre, x.dessin()) : ''; };
// Schémas proposés d'après les mesures de la saisie (type et valeur), dans l'ordre du catalogue.
export function schemasProposes(ex) {
  const mesures = (ex?.sequences || []).flatMap(q => q.mesures || []);
  return SCHEMAS.filter(x => x.mesures.some(([type, motif]) => mesures.some(m => m.type === type && (!motif || motif.test(String(m.valeur ?? '')))))).map(x => x.id);
}
export const LEGENDE_SCHEMAS = 'Schémas de principe dessinés par InfraCarto d’après les principes publics de la signalisation temporaire (instruction interministérielle sur la signalisation routière, huitième partie), sans échelle ; distances, nombre de voies, gamme des panneaux et répétition à gauche à adapter au site par le service.';

// Schémas du guide du Cerema (lot « fond », 22/12/2026) : PROPOSÉS par type de mesure quand l'utilisateur fournira le
// guide. Crochet seulement : table vide, aucune image ni texte du guide ici. Forme attendue d'une entrée :
//   coupure: [{ id: 'guide-…', titre: '…', fichier: 'donnees/schemas-guide/….png' }]
export const SCHEMAS_GUIDE_PAR_MESURE = Object.freeze({});
// Schémas du guide proposés pour les mesures de la saisie (sans doublon, dans l'ordre des mesures) ; vide aujourd'hui.
export function schemasGuidePour(ex) {
  const vus = new Set(), out = [];
  for (const q of ex?.sequences || []) for (const m of q.mesures || []) for (const x of SCHEMAS_GUIDE_PAR_MESURE[m.type] || [])
    if (!vus.has(x.id)) { vus.add(x.id); out.push(x); }
  return out;
}
