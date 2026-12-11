# app/models/infrastructure.py

from dataclasses import dataclass


CAPACITE_PAR_VOIE: dict[str, int] = {
    "bidirectionnelle":   900,
    "nationale_separee": 1600,
    "voie_rapide_urbaine": 1800,
    "autoroute":         2000,
}

# Vitesse libre par défaut selon le type d'infrastructure (km/h)
VITESSE_LIBRE_PAR_TYPE: dict[str, float] = {
    "bidirectionnelle":     80.0,
    "nationale_separee":   110.0,
    "voie_rapide_urbaine":  90.0,
    "autoroute":           110.0,
}

COEFFICIENT_URBAIN:    float = 0.85
COEFFICIENT_PENTE:     float = 0.90
COEFFICIENT_ECHANGEUR: float = 0.90


@dataclass
class Infrastructure:
    type_chaussee:      str  = "autoroute"
    nombre_voies:       int  = 2
    capacite_par_voie:  int  = 2000
    milieu_urbain:      bool = False
    pente_significative: bool = False
    echangeur_proche:   bool = False
    vitesse_libre:      float = 110.0

    def capacite_theorique(self) -> int:
        capacite = self.capacite_par_voie * self.nombre_voies
        if self.milieu_urbain:
            capacite = int(capacite * COEFFICIENT_URBAIN)
        if self.pente_significative:
            capacite = int(capacite * COEFFICIENT_PENTE)
        if self.echangeur_proche:
            capacite = int(capacite * COEFFICIENT_ECHANGEUR)
        return capacite

    def mettre_a_jour_capacite_par_voie(self) -> None:
        self.capacite_par_voie = CAPACITE_PAR_VOIE.get(
            self.type_chaussee, 2000
        )