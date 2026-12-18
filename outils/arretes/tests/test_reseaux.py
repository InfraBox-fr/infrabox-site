"""Essais sans réseau des briques des réseaux (découpage, garde du débord des PR, PR des arrêtés communaux)."""
import os
import sys

ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ICI)

import decoupe_reseau as D  # noqa: E402
import extraction as X  # noqa: E402
import pr as P  # noqa: E402
import rattacher as R  # noqa: E402


def test_localisations_pr():
    assert X.localisations_pr("interdite sur la RD 7 du PR 12+300 au PR 12+800.") == [
        {"route": "D7", "debut": [12, 300], "fin": [12, 800]}]
    assert X.localisations_pr("Route Départementale 58f dite : Route du stade du PR 0 + 180 au PR 0 + 200")[0]["route"] == "D58F"
    assert X.localisations_pr("RD 6 au PR 4+200 : alternat")[0]["fin"] == [4, 200]
    # une autre route entre la RD et les PR, ou une liste de routes : rien n'est lu (précision d'abord)
    assert X.localisations_pr("RD 7 et RN 96 du PR 1+0 au PR 2+0") == []
    assert X.localisations_pr("routes départementales RD58j et RD7n dites : Route de Valbrillant du PR 2 + 682 au PR 2 + 750") == []
    assert X.texte_pr({"debut": [3, 50], "fin": [3, 50]}) == "au PR 3+050"
    assert X.sans_numero_de_maison(X.texte_pr({"debut": [12, 300], "fin": [12, 800]}))


def test_libelle_ambigu_non_lu():
    assert P.analyser("D2  7 du PR 1+1127  au PR 1+0988") is None
    assert P.analyser("D27 du PR 1+100 au PR 2+0")["route"] == "D27"


def test_garde_du_debord():
    s = {"cum": [0.0, 1000.0, 2000.0]}
    soi = type("S", (), {"MARGE_DEBORD_M": R.Reseau.MARGE_DEBORD_M})()
    g = R.Reseau.dans_section
    assert g(soi, s, 0) and g(soi, s, 2000) and g(soi, s, 2000 + R.Reseau.MARGE_DEBORD_M)
    assert not g(soi, s, 2000 + R.Reseau.MARGE_DEBORD_M + 1) and not g(soi, s, -R.Reseau.MARGE_DEBORD_M - 1)
    assert not g(soi, s, None)


def test_decoupe_et_reassemblage():
    voies, arretes = {}, []
    for i in range(400):
        x = 0.5 + (i % 20) * 0.3
        voies[f"v{i}"] = {"nom": f"D{i}", "geom": {"type": "LineString", "coordinates": [[x + j * 1e-4, 45 + (i // 20) * 0.2 + ((j * 7) % 3) * 1e-4] for j in range(120)]}}
        echu = i % 3 == 0
        arretes.append({"id": f"a{i}", "type": "temporaire", "debut": "2026-01-01", "fin": "2026-02-01" if echu else "2027-01-01",
                        "fiabilite": {"fin": {"niveau": "donnée structurée"}, "type": {"niveau": "donnée structurée"}}, "voies": [{"cle": f"v{i}"}]})
    doc = {"format": "infrabox-arretes/1", "releve": {"date": "2026-12-18"}, "voies": voies, "arretes": arretes}
    tete, fichiers = D.decouper(doc, "22000000000000")
    assert len(tete["arretes"]) == 266 and tete["releve"]["decoupe"]["echus"]["arretes"] == 134
    assert all(len(__import__("json").dumps(c).encode()) <= (D.PAQUET_KO + 10) * 1024 for c in fichiers.values())
    lire = lambda f: fichiers[f]
    entier = D.reassembler(tete, lire)
    assert sorted(a["id"] for a in entier["arretes"]) == sorted(a["id"] for a in arretes)
    assert entier["voies"] == voies
