"""
archive.py — archivage du brut avant normalisation.

Chaque récupération est écrite telle quelle dans
<dossier>/<source>/<AAAAMMJJ-HHMMSS>/, avec un manifeste. Une normalisation se
rejoue en relisant ce dossier, sans retélécharger ; la somme de contrôle
(SHA-256 de l'ensemble) va dans la ligne source_version.
"""

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

from infratrafic_donnees.contrat import Brut

_NOM_SUR = re.compile(r"[^A-Za-z0-9._-]+")


def somme_controle(brut: Brut) -> str:
    h = hashlib.sha256()
    for nom in sorted(brut.fichiers):
        h.update(nom.encode("utf-8"))
        h.update(b"\0")
        h.update(brut.fichiers[nom])
    return h.hexdigest()


def archiver(brut: Brut, source: str, dossier: Path) -> tuple[str, str]:
    """Écrit le brut ; renvoie (chemin relatif au dossier d'archive, somme de contrôle)."""
    horodatage = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    relatif = Path(_NOM_SUR.sub("_", source)) / horodatage
    cible = Path(dossier) / relatif
    cible.mkdir(parents=True, exist_ok=False)
    for nom, contenu in brut.fichiers.items():
        (cible / _NOM_SUR.sub("_", nom)).write_bytes(contenu)
    manifeste = {
        "source": source, "url": brut.url, "recupere_le": brut.recupere_le, "meta": brut.meta,
        "fichiers": {_NOM_SUR.sub("_", n): n for n in brut.fichiers},
    }
    (cible / "_manifeste.json").write_text(json.dumps(manifeste, ensure_ascii=False, indent=1),
                                           encoding="utf-8")
    return relatif.as_posix(), somme_controle(brut)


def relire(dossier: Path, relatif: str) -> Brut:
    """Brut archivé, pour rejouer une normalisation."""
    cible = Path(dossier) / relatif
    manifeste = json.loads((cible / "_manifeste.json").read_text(encoding="utf-8"))
    fichiers = {nom_origine: (cible / nom_disque).read_bytes()
                for nom_disque, nom_origine in manifeste["fichiers"].items()}
    return Brut(fichiers=fichiers, url=manifeste.get("url", ""),
                recupere_le=manifeste.get("recupere_le", ""), meta=manifeste.get("meta", {}))
