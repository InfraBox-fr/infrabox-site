"""
export_csv.py — détail du calcul au pas de 5 minutes, pour un tableur.

Séparateur « ; » et virgule décimale : le fichier s'ouvre tel quel dans un
tableur réglé en français.

Deux chantiers en série : capacité et file de chaque chantier, et fusion des
files, en colonnes de plus pour chaque sens. Plusieurs phases : la phase en
place à chaque pas, et la fenêtre horaire déclarée sans objet.
"""

import csv
import io

from infratrafic_web import scenario as sc


def _n(x, decimales=1) -> str:
    if x is None:
        return ""
    if isinstance(x, (int,)) or decimales == 0:
        return str(int(round(x)))
    return f"{x:.{decimales}f}".replace(".", ",")


def produire(projet: dict, s: dict) -> str:
    r, d = s["resultats"], s["donnees"]
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";", lineterminator="\n")
    w.writerow(["InfraTrafic — détail du calcul"])
    w.writerow(["Projet", projet["nom"]])
    w.writerow(["Scénario", s["nom"]])
    w.writerow(["Lieu", " — ".join(x for x in (projet.get("commune"), projet.get("voie"),
                                                projet.get("localisation")) if x)])
    w.writerow(["Calculé le", r["calcule_le"]])
    w.writerow([])
    for bloc, titre in (("voie", "Voie"), ("mesure", "Mesure"), ("trafic", "Trafic")):
        w.writerow([titre])
        for libelle, valeur in r["parametres"][bloc]:
            w.writerow(["", libelle, valeur])
    w.writerow([])
    w.writerow(["Indicateurs"])
    for sens in r["sens"]:
        i = sens["indicateurs"]
        w.writerow(["", sens["libelle"], "file maximale (m)", _n(i["file_max_m"], 0),
                    "à", i["heure_file_max"] or "", "retard maximal (min)", _n(i["retard_max_min"]),
                    "gêne (véh·h)", _n(i["gene_vh"])])
        for c in i.get("chantiers", []):
            w.writerow(["", f"{sens['libelle']}, {c['nom'].lower()}", "file maximale (m)",
                        _n(c["file_max_m"], 0), "à", c["heure_file_max"] or ""])
        if "chantiers" in i:
            w.writerow(["", sens["libelle"], "ordre de passage", i["ordre"], "fusion des files",
                        f"dès {i['fusion']}, {i['duree_fusion_min']} min" if i["fusion"] else "non"])
        for p in i.get("phases", []):
            w.writerow(["", f"{sens['libelle']}, {p['nom']}", "file maximale pendant la phase (m)",
                        _n(p["file_max_m"], 0), "saturation maximale (%)",
                        _n(p["saturation_max"] * 100, 0)])
    w.writerow([])
    phases = {k: p["nom"] for k, p in enumerate(r["global"].get("phases", []), start=1)}
    entetes = ["Heure"]
    for serie in r["series"]["sens"]:
        nom = serie["libelle"]
        entetes += [f"{nom} — mesure active", f"{nom} — demande (UVP/h)",
                    f"{nom} — capacité (UVP/h)", f"{nom} — file (m)", f"{nom} — retard (min)"]
        for c in serie.get("chantiers", []):
            entetes += [f"{nom} — {c['nom'].lower()}, capacité (UVP/h)",
                        f"{nom} — {c['nom'].lower()}, file (m)"]
        if "fusion" in serie:
            entetes.append(f"{nom} — files fusionnées")
        if "phase" in serie:
            entetes.append(f"{nom} — phase en place")
    w.writerow(entetes)
    for k, heure in enumerate(r["series"]["heures"]):
        ligne = [heure]
        for serie in r["series"]["sens"]:
            ligne += ["oui" if serie["actif"][k] else "non", _n(serie["demande"][k], 0),
                      _n(serie["capacite"][k], 0), _n(serie["file_m"][k], 0),
                      _n(serie["retard_min"][k])]
            for c in serie.get("chantiers", []):
                ligne += [_n(c["capacite"][k], 0), _n(c["file_m"][k], 0)]
            if "fusion" in serie:
                ligne.append("oui" if serie["fusion"][k] else "non")
            if "phase" in serie:
                ligne.append(phases.get(serie["phase"][k], ""))
        w.writerow(ligne)
    w.writerow([])
    statuts = {"recommande": "recommandé", "limite": "à la limite", "deconseille": "déconseillé"}
    if r["fenetre"].get("sans_objet"):
        prevu = r["fenetre"]["prevu"]
        w.writerow(["Fenêtre horaire", "sans objet : les phases fixent leurs horaires"])
        w.writerow(["Horaire prévu", prevu["libelle"], statuts.get(prevu["statut"], prevu["statut"]),
                    _n(prevu["file_max_m"], 0), _n(prevu["retard_max_min"]),
                    " ; ".join(prevu["motifs"])])
    else:
        w.writerow(["Fenêtre horaire", f"intervention de {r['fenetre']['duree_min']} min"])
        w.writerow(["Début", "Fin", "Statut", "File max (m)", "Retard max (min)", "Motifs"])
    for c in r["fenetre"]["creneaux"]:
        w.writerow([sc.heure_texte(sc.lire_heure(f"{c['debut'] // 60}:{c['debut'] % 60}")),
                    sc.heure_texte(sc.lire_heure(f"{c['fin'] // 60}:{c['fin'] % 60}")),
                    statuts.get(c["statut"], c["statut"]), _n(c["file_max_m"], 0),
                    _n(c["retard_max_min"]), " ; ".join(c["motifs"])])
    w.writerow([])
    w.writerow(["Hypothèses"])
    for h in r["hypotheses"]:
        w.writerow(["", h])
    if r["avertissements"]:
        w.writerow(["Avertissements"])
        for a in r["avertissements"]:
            w.writerow(["", a])
    return sortie.getvalue()
