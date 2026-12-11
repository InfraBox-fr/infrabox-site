"""
departements — les sources départementales branchées par paramétrage.

Un module par département, nommé d'après son code : `d11.py`, `d2a.py`,
`d974.py`. Chacun définit `SOURCES`, un tuple de `SourceParametree`
(sources_parametrees.py), dans l'ordre de branchement. Un département qui
publie un jeu par année a une source par jeu, ou une seule si le portail les
réunit.

sources_parametrees.SOURCES les ajoute à la suite des sources nationales.
Un module en erreur est écarté sans casser le catalogue : son message est
gardé dans ERREURS_IMPORT, que les tests veulent vide.

Échantillons, sans réseau : tests/echantillons/departements/<code>/ (fiche
du jeu et quelques enregistrements) ; contrôles communs :
tests/test_departements.py.
"""

import importlib
import pkgutil

ERREURS_IMPORT: dict[str, str] = {}


def modules() -> list[str]:
    """Noms des modules de département, triés."""
    return sorted(m.name for m in pkgutil.iter_modules(__path__)
                  if m.name.startswith("d") and not m.ispkg)


def sources() -> tuple:
    """Les sources de tous les modules de département, module par module."""
    resultat = []
    for nom in modules():
        try:
            module = importlib.import_module(f"{__name__}.{nom}")
            resultat.extend(module.SOURCES)
        except Exception as exc:          # noqa: BLE001 — un module cassé n'arrête pas les autres
            ERREURS_IMPORT[nom] = f"{type(exc).__name__} : {exc}"
    return tuple(resultat)
