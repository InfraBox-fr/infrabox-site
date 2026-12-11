"""
adaptateurs — un module par source ou par portail.

Chaque module définit une classe dérivée de contrat.Adaptateur, décorée par
contrat.enregistrer. Ce fichier importe tous les modules du dossier : ajouter
un adaptateur, c'est ajouter un fichier, sans rien modifier ici.

Un module qui ne s'importe pas n'empêche pas les autres de servir : l'erreur
est gardée dans ERREURS_IMPORT (affichée par le catalogue, vérifiée par les
tests).
"""

import importlib
import pkgutil

ERREURS_IMPORT: dict[str, str] = {}

for _module in pkgutil.iter_modules(__path__):
    if not _module.name.startswith("_"):
        try:
            importlib.import_module(f"{__name__}.{_module.name}")
        except Exception as exc:          # noqa: BLE001 — on isole le module fautif
            ERREURS_IMPORT[_module.name] = f"{type(exc).__name__} : {exc}"
