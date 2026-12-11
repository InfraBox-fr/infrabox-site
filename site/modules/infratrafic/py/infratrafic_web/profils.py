"""
profils.py — du TMJA aux débits horaires, faute de comptage horaire.

C'est le **repli** de la méthode retenue au lot 0
(documentation/03_methodologie, § 3.3, point 4). Aucun profil horaire
français heure par heure n'est publié (même document, § 12, question 5) :

1. Débit moyen de chaque période (6-18 h, 18-22 h, 22-6 h), VL et PL à part,
   selon la note d'information Sétra n° 77 (avril 2007) : TMJA de la
   catégorie divisé par un coefficient. Les coefficients publiés, arrondis,
   donnent 97 à 98 % du TMJA sur 24 h : on ramène le total au TMJA.
2. Heures de pointe à 10 % du TMJA deux sens (règle d'usage du manuel de
   la Drôme, sans étude publiée à l'appui), placées à 7 h et à 17 h ; les
   autres heures de la période 6-18 h baissent d'autant, pour que la
   période garde son volume.
3. Répartition entre les sens constante sur la journée, saisie par
   l'utilisateur (50 % par défaut) : aucune valeur publiée.

Le profil vaut pour les routes interurbaines à fonction régionale, routes
départementales et voies communales comprises, de 2 500 à 22 000 véh/j.
Hors de ce domaine, ou en ville, un avertissement l'accompagne jusque dans
la note de calcul.
"""

# Coefficients de la note Sétra n° 77 : débit horaire moyen de la période
# = TMJA de la catégorie / coefficient.
COEFFICIENTS: dict[str, dict[str, tuple[float, float, float]]] = {
    "regional": {"VL": (17, 19, 120), "PL": (16, 34, 73)},
    "longue_distance": {"VL": (17, 19, 110), "PL": (17, 27, 51)},
}

FONCTIONS = {
    "regional": "Route interurbaine à fonction régionale (routes départementales, voies communales)",
    "longue_distance": "Route interurbaine à fonction de transit longue distance",
}

POINTES = {
    "matin_soir": "Pointes du matin (7 h) et du soir (17 h)",
    "matin": "Pointe du matin seulement (7 h)",
    "soir": "Pointe du soir seulement (17 h)",
    "aucune": "Aucune pointe : débits moyens par période",
}

HEURES_POINTE = {"matin_soir": (7, 17), "matin": (7,), "soir": (17,), "aucune": ()}
PART_POINTE = 0.10            # du TMJA deux sens
DOMAINE_TMJA = (2500, 22000)  # domaine de validité de la note n° 77

SOURCE = ("Note d'information Sétra n° 77 (avril 2007) pour les débits moyens par période ; "
          "heure de pointe à 10 % du TMJA (règle d'usage) ; répartition entre les sens "
          "constante, saisie par l'utilisateur.")


def _periode(h: int) -> int:
    """0 = 6-18 h, 1 = 18-22 h, 2 = 22-6 h."""
    if 6 <= h < 18:
        return 0
    if 18 <= h < 22:
        return 1
    return 2


def _profil_categorie(coefficients: tuple[float, float, float]) -> list[float]:
    """Part de chaque heure dans le trafic journalier de la catégorie (somme = 1)."""
    brut = [1.0 / coefficients[_periode(h)] for h in range(24)]
    total = sum(brut)
    return [b / total for b in brut]


def estimer(tmja: float, part_pl: float, part_sens1: float = 0.5,
            pointes: str = "matin_soir", fonction: str = "regional") -> dict:
    """
    tmja : trafic moyen journalier annuel, deux sens (véh/j) ;
    part_pl, part_sens1 : fractions (0 à 1).
    Renvoie {"sens": [[24 débits], [24 débits]], "pl": [24 parts de PL],
             "total": [24 débits deux sens], "avertissements": [...]}.
    """
    if tmja <= 0:
        raise ValueError("Le TMJA doit être positif.")
    if not 0 <= part_pl < 1:
        raise ValueError("La part de poids lourds doit être comprise entre 0 et 100 %.")
    if not 0 <= part_sens1 <= 1:
        raise ValueError("La part du sens 1 doit être comprise entre 0 et 100 %.")
    coeffs = COEFFICIENTS.get(fonction, COEFFICIENTS["regional"])
    vl = [tmja * (1 - part_pl) * p for p in _profil_categorie(coeffs["VL"])]
    pl = [tmja * part_pl * p for p in _profil_categorie(coeffs["PL"])]

    heures_pointe = HEURES_POINTE.get(pointes, ())
    if heures_pointe:
        jour = [h for h in range(6, 18)]
        volume_jour = sum(vl[h] + pl[h] for h in jour)
        cible = PART_POINTE * tmja
        reste = volume_jour - cible * len(heures_pointe)
        autres = [h for h in jour if h not in heures_pointe]
        volume_autres = sum(vl[h] + pl[h] for h in autres)
        if reste > 0 and volume_autres > 0:
            for h in jour:
                total_h = vl[h] + pl[h]
                facteur = (cible / total_h) if h in heures_pointe else (reste / volume_autres)
                vl[h] *= facteur
                pl[h] *= facteur

    total = [vl[h] + pl[h] for h in range(24)]
    parts_pl = [round(pl[h] / total[h], 4) if total[h] > 0 else 0.0 for h in range(24)]
    sens1 = [int(round(t * part_sens1)) for t in total]
    sens2 = [int(round(t * (1 - part_sens1))) for t in total]

    avertissements = []
    if not DOMAINE_TMJA[0] <= tmja <= DOMAINE_TMJA[1]:
        avertissements.append(
            f"TMJA de {tmja:,.0f} véh/j hors du domaine de validité de la note Sétra n° 77 "
            f"({DOMAINE_TMJA[0]:,} à {DOMAINE_TMJA[1]:,} véh/j) : profil indicatif.".replace(",", " "))
    return {"sens": [sens1, sens2], "pl": parts_pl, "total": [round(t) for t in total],
            "avertissements": avertissements}
