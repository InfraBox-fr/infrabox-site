// Bloc « schémas de signalisation à joindre » (23/12/2026), le même pour une commune (étape 4) et pour un service routier
// (étape 5) : les schémas proposés et ceux déjà joints en vue, les autres rangés par famille, dessinés à l'ouverture seulement
// (téléphone) ; une carte par schéma, dont le dessin s'agrandit au toucher. Rien n'est coché d'office.
import { esc } from './acte.mjs';

/**
 * parent : élément stable qui reçoit les écouteurs ; racine : sélecteur de l'élément à remplir, qui peut être recréé.
 * d : { familles: [{ id, titre, schemas }], svg(id), cle(id) : ce dont dépend le dessin, etat() : { proposes, variantes?, joints },
 *       basculer(id, coche) : false si l'arrêté en porte déjà trois,
 *       materiel?() : adresse de l'outil « Matériel de balisage » sur les schémas joints, '' s'il n'y en a pas }
 */
export function blocSchemas(parent, racine, d) {
  const catalogue = new Map(d.familles.flatMap(f => f.schemas).map(x => [x.id, x]));
  const dessins = new Map(), ouvertes = new Set();
  let montre = null, enVue = [];
  const zone = () => parent.querySelector(racine);
  const dessin = id => { const k = `${id} ${d.cle(id)}`; if (!dessins.has(k)) dessins.set(k, d.svg(id)); return dessins.get(k); };

  function carte(id, e) {
    const x = catalogue.get(id), marque = e.proposes.includes(id) ? 'proposé' : e.variantes?.includes(id) ? 'variante' : '';
    return `<div class="schema-carte"><button type="button" class="schema-dessin" data-schema-voir="${esc(id)}" aria-expanded="false" aria-label="Agrandir le dessin : ${esc(x.titre)}"><span aria-hidden="true">${dessin(id)}</span><span class="loupe" aria-hidden="true">Agrandir</span></button>
  <div><label><input type="checkbox" data-schema="${esc(id)}" ${e.joints.includes(id) ? 'checked' : ''}> <span>${esc(x.titre)}${marque ? ` <span class="badge ${marque === 'proposé' ? 'haute' : 'arrete'}">${marque}</span>` : ''}</span></label><p class="petit">${esc(x.resume)}</p></div></div>`;
  }
  const autres = f => f.schemas.map(x => x.id).filter(id => !enVue.includes(id));
  const message = n => (n ? `${n} schéma${n > 1 ? 's' : ''} joint${n > 1 ? 's' : ''} à l’arrêté${n > 3 ? ' : tous sont gardés' : ''}.` : '');
  // Lien discret vers la liste à charger pour les schémas joints ; dans un nouvel onglet, la saisie de l'arrêté reste ouverte.
  const materiel = () => { const a = d.materiel?.(); return a ? `<a href="${esc(a)}" target="_blank" rel="noopener">Voir le matériel à prévoir<span class="cache-visuel"> (nouvel onglet)</span></a>` : ''; };
  const majMateriel = z => { const p = d.materiel && z.querySelector('.schemas-materiel'); if (p) p.innerHTML = materiel(); };
  function html() {
    const e = d.etat();
    enVue = [...new Set([...e.proposes, ...(e.variantes || []), ...e.joints])];
    const familles = d.familles.map(f => [f, autres(f)]).filter(([, l]) => l.length);
    return `<div class="schemas-cartes">${enVue.map(id => carte(id, e)).join('') || '<p class="petit">Aucun schéma n’est proposé d’office pour ce cas.</p>'}</div>
  <p class="petit schemas-message" role="status">${message(e.joints.length)}</p>${d.materiel ? `<p class="petit schemas-materiel">${materiel()}</p>` : ''}
  ${familles.length ? '<h4>Autres schémas</h4>' : ''}${familles.map(([f, l]) => `<details class="schemas-famille" data-famille="${esc(f.id)}" ${ouvertes.has(f.id) ? 'open' : ''}><summary><span>${esc(f.titre)} <span class="petit">(${l.length})</span></span></summary><div class="schemas-cartes">${ouvertes.has(f.id) ? l.map(id => carte(id, e)).join('') : ''}</div></details>`).join('')}`;
  }
  // Redessiné quand une proposition ou un dessin change ; une case cochée ne déplace pas sa carte. force : à l'arrivée sur l'étape.
  function rendre(force = false) {
    const z = zone();
    if (!z) return;
    const e = d.etat(), cle = JSON.stringify([e.proposes, e.variantes, [...catalogue.keys()].map(d.cle)]);
    if (!force && cle === montre && z.innerHTML) { majMateriel(z); return; }
    montre = cle;
    z.innerHTML = html();
  }

  function agrandir(c, grand) {
    const b = c.querySelector('.schema-dessin');
    c.classList.toggle('agrandie', grand);
    b.setAttribute('aria-expanded', String(grand));
    b.setAttribute('aria-label', `${grand ? 'Réduire' : 'Agrandir'} le dessin : ${catalogue.get(b.dataset.schemaVoir).titre}`);
    b.querySelector('.loupe').textContent = grand ? 'Réduire' : 'Agrandir';
  }
  // « toggle » ne remonte pas : écouté à la descente
  parent.addEventListener('toggle', ev => {
    const f = ev.target, id = f.dataset?.famille;
    if (!id || !zone()?.contains(f)) return;
    if (!f.open) { ouvertes.delete(id); return; }
    ouvertes.add(id);
    const c = f.querySelector('.schemas-cartes'), e = d.etat();
    if (!c.innerHTML) c.innerHTML = autres(d.familles.find(x => x.id === id)).map(x => carte(x, e)).join('');
  }, true);
  parent.addEventListener('click', ev => {
    const b = ev.target.closest('[data-schema-voir]');
    if (!b || !zone()?.contains(b)) return;
    const c = b.closest('.schema-carte'), grand = !c.classList.contains('agrandie');
    for (const x of zone().querySelectorAll('.schema-carte.agrandie')) agrandir(x, false);
    agrandir(c, grand);
    c.scrollIntoView({ block: grand ? 'start' : 'nearest' });
  });
  parent.addEventListener('keydown', ev => {
    const c = ev.key === 'Escape' ? zone()?.querySelector('.schema-carte.agrandie') : null;
    if (c) { agrandir(c, false); c.querySelector('.schema-dessin').focus(); }
  });
  parent.addEventListener('input', ev => {
    const t = ev.target, id = t.dataset.schema, z = zone();
    if (!id || !z?.contains(t)) return;
    z.querySelector('.schema-refus')?.remove();
    const n = d.etat().joints.length;
    if (d.basculer(id, t.checked)) { z.querySelector('.schemas-message').textContent = message(d.etat().joints.length); majMateriel(z); return; }
    // le refus se lit sous la case touchée, même loin dans la liste
    t.checked = false;
    t.closest('label').insertAdjacentHTML('afterend', `<p class="schema-refus" role="alert">Trois schémas au plus par arrêté : décochez-en ${n > 3 ? n - 2 : 'un'} pour choisir celui-ci.</p>`);
  });
  return { rendre };
}
