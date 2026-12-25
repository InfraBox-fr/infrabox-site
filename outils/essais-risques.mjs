// Fiche des risques de l'accueil : un service qui ne répond pas ne s'affiche jamais « 0 » ni « aucun ».
// Constaté le 25/12/2026 : Géorisques fermé pour maintenance, la fiche disait « Arrêtés CatNat : 0, dernier : aucun ».
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(path.join(RACINE, 'site', 'index.html'), 'utf8');
let reussis = 0, echecs = 0;
const essai = (nom, f) => { try { f(); reussis++; console.log('  ok   ' + nom); } catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n' + e.message); } };
/** Une fonction de la page, lue telle quelle (de « function nom( » à l'accolade fermante de même retrait). */
const fonction = (nom) => { const m = page.match(new RegExp(`\\n( *)(function ${nom}\\([\\s\\S]*?\\n\\1\\})`)); assert.ok(m, nom); return m[2]; };
const P = new Function(['pickField', 'itemLabel', 'itemDate', 'compteOuIndisponible', 'buildRiskIndicators'].map(fonction).join('\n') + '\nreturn { compteOuIndisponible, buildRiskIndicators };')();
const CLES = ['catnat', 'dicrim', 'risques', 'azi', 'papi', 'tim', 'tri', 'radon', 'sismique', 'rga', 'old', 'cavites', 'mvt', 'sis'];
const reponses = (r) => Object.fromEntries(CLES.map((k) => [k, { items: [], raw: null, ...r }]));

essai('Géorisques fermé : « indisponible » partout, jamais 0 ni « aucun »', () => {
  const ind = P.buildRiskIndicators(reponses({ ok: false }));
  for (const k of ['sismicite', 'radon', 'rga', 'catnatCount', 'catnatLast', 'dicrim', 'old']) assert.equal(ind[k], 'indisponible', k);
});
essai('Géorisques répond et ne connaît rien : 0 et « aucun » restent permis', () => {
  const ind = P.buildRiskIndicators(reponses({ ok: true }));
  assert.equal(ind.catnatCount, 0); assert.equal(ind.catnatLast, 'aucun');
});
essai('Géorisques répond : le nombre et le dernier arrêté', () => {
  const e = reponses({ ok: true });
  e.catnat.items = [{ libelle_risque_jo: 'Inondation', date_debut_evt: '2003-12-01' }, { libelle_risque_jo: 'Sécheresse', date_debut_evt: '2022-04-01' }];
  const ind = P.buildRiskIndicators(e);
  assert.equal(ind.catnatCount, 2); assert.equal(ind.catnatLast, 'Sécheresse (2022-04-01)');
});
essai('un compte à plusieurs sources : une seule muette suffit pour « indisponible » ; une source non demandée ne gêne pas', () => {
  assert.equal(P.compteOuIndisponible(3, { ok: true }, { ok: false }), 'indisponible');
  assert.equal(P.compteOuIndisponible(3, { ok: true }, { ok: false, skipped: true }), 3);
  assert.equal(P.compteOuIndisponible(0, { ok: true }), 0);
  assert.equal(P.compteOuIndisponible(0, undefined), 'indisponible');
});
essai('la page n’affiche et n’exporte aucun de ces comptes sans passer par ce contrôle', () => {
  for (const cle of ['NB_PPRT', 'NB_PPRI', 'NB_ZONAGES_PPR_GPU', 'NB_ICPE', 'NB_CAVITES', 'NB_MOUVEMENTS_TERRAIN']) assert.match(page, new RegExp(`${cle}: (compteOuIndisponible\\(|nb\\w+Affiche,)`), cle);
  assert.ok(!/\[nbZonesPPR, "zones PPR|\[nbCavites \+ nbMvt, "cavit/.test(page));
  assert.match(page, /repondu\.ppr = true/); assert.match(page, /repondu\.icpe = true/);
});
console.log(`${reussis} réussis, ${echecs} en échec`);
process.exit(echecs ? 1 : 0);
