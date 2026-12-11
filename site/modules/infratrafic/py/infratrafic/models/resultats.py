# app/models/resultats.py

from dataclasses import dataclass, field


@dataclass
class PasDeTemps:
    """Résultat pour un pas de temps — mode simple."""

    temps_minutes:    int   = 0
    debit_demande:    float = 0.0   # demande, avant report d'itinéraire (UVP/h)
    capacite:         float = 0.0   # UVP/h
    surplus:          float = 0.0
    stock:            float = 0.0
    longueur_bouchon: float = 0.0
    vitesse_estimee:  float = 0.0
    en_congestion:    bool  = False
    debit_reporte:    float = 0.0   # part de la demande reportée (UVP/h)

    def heure_formatee(self) -> str:
        h = self.temps_minutes // 60
        m = self.temps_minutes % 60
        return f"{h:02d}:{m:02d}"


@dataclass
class PasDeTempsSerie:
    """
    Résultat pour un pas de temps — mode série (deux goulots).

    Convention métier (sens de circulation A → B) :
      amont = restriction rencontrée en premier (la plus proche de A) ;
      aval  = restriction rencontrée en second  (la plus proche de B).
    """

    temps_minutes:       int   = 0
    debit_demande:       float = 0.0   # avant report d'itinéraire (UVP/h)
    debit_reporte:       float = 0.0   # part reportée (UVP/h)

    # Goulot amont (rencontré en premier)
    capacite_amont:      float = 0.0
    stock_amont:         float = 0.0
    longueur_amont:      float = 0.0
    vitesse_amont:       float = 0.0
    en_congestion_amont: bool  = False

    # Goulot aval (rencontré en second)
    capacite_aval:       float = 0.0
    stock_aval:          float = 0.0
    longueur_aval:       float = 0.0
    vitesse_aval:        float = 0.0
    en_congestion_aval:  bool  = False

    # État global
    bouchons_fusionnes:  bool  = False
    longueur_totale:     float = 0.0  # longueur visible depuis l'amont

    def heure_formatee(self) -> str:
        h = self.temps_minutes // 60
        m = self.temps_minutes % 60
        return f"{h:02d}:{m:02d}"


@dataclass
class ResultatsCalcul:
    """Résultats du mode simple (un goulot)."""

    pas_de_temps:            list[PasDeTemps] = field(default_factory=list)
    capacite_nominale:       float = 0.0   # UVP/h
    capacite_residuelle:     float = 0.0   # UVP/h
    heure_debut_restriction: int   = 0
    heure_fin_restriction:   int   = 0
    pas_minutes:             int   = 5
    # Le calcul enchaîne deux journées identiques et restitue la seconde :
    # la file d'un chantier de nuit franchit ainsi minuit.
    stock_report_veille:     float = 0.0   # file présente à 00:00 (UVP)
    file_non_resorbee:       bool  = False # la file grossit d'un jour à l'autre
    vitesse_onde:            float = 0.0   # remontée des files (km/h)

    def est_vide(self) -> bool:
        return len(self.pas_de_temps) == 0

    def longueur_max(self) -> float:
        if self.est_vide():
            return 0.0
        return max(p.longueur_bouchon for p in self.pas_de_temps)

    def stock_max(self) -> float:
        if self.est_vide():
            return 0.0
        return max(p.stock for p in self.pas_de_temps)

    def duree_congestion_minutes(self) -> int:
        return sum(
            self.pas_minutes for p in self.pas_de_temps if p.en_congestion
        )

    def heure_debut_congestion(self) -> str | None:
        for p in self.pas_de_temps:
            if p.en_congestion:
                return p.heure_formatee()
        return None

    def heure_fin_congestion(self) -> str | None:
        derniere = None
        for p in self.pas_de_temps:
            if p.en_congestion:
                derniere = p
        return derniere.heure_formatee() if derniere else None


@dataclass
class ResultatsCalculSerie:
    """Résultats du mode série (deux goulots, convention amont/aval métier)."""

    pas_de_temps:              list[PasDeTempsSerie] = field(default_factory=list)
    capacite_nominale:         float = 0.0   # UVP/h
    capacite_residuelle_amont: float = 0.0   # UVP/h
    capacite_residuelle_aval:  float = 0.0   # UVP/h
    distance_entre_goulots:    float = 0.0
    pas_minutes:               int   = 5
    stock_report_veille:       float = 0.0
    file_non_resorbee:         bool  = False
    vitesse_onde:              float = 0.0

    # Horaires des deux restrictions
    heure_debut_amont: int = 0
    heure_fin_amont:   int = 0
    heure_debut_aval:  int = 0
    heure_fin_aval:    int = 0

    def est_vide(self) -> bool:
        return len(self.pas_de_temps) == 0

    def longueur_max_amont(self) -> float:
        if self.est_vide():
            return 0.0
        return max(p.longueur_amont for p in self.pas_de_temps)

    def longueur_max_aval(self) -> float:
        if self.est_vide():
            return 0.0
        return max(p.longueur_aval for p in self.pas_de_temps)

    def longueur_totale_max(self) -> float:
        if self.est_vide():
            return 0.0
        return max(p.longueur_totale for p in self.pas_de_temps)

    def duree_congestion_amont(self) -> int:
        return sum(
            self.pas_minutes
            for p in self.pas_de_temps if p.en_congestion_amont
        )

    def duree_congestion_aval(self) -> int:
        return sum(
            self.pas_minutes
            for p in self.pas_de_temps if p.en_congestion_aval
        )

    def fusion_detectee(self) -> bool:
        return any(p.bouchons_fusionnes for p in self.pas_de_temps)

    def heure_debut_fusion(self) -> str | None:
        """Heure à laquelle les deux files fusionnent pour la première fois
        dans la journée, ou None sans fusion.

        La journée restituée est la seconde de deux journées identiques : le
        pas qui précède 00:00 est donc le dernier de la journée. Une fusion
        déjà en cours à minuit a commencé la veille au soir : elle est datée
        de son début réel, et non de 00:00. Une fusion qui dure toute la
        journée n'a pas de début : on rend 00:00.
        """
        pas = self.pas_de_temps
        debuts = [
            p for i, p in enumerate(pas)
            # i = 0 : pas[-1] est le dernier pas de la journée, la veille au soir.
            if p.bouchons_fusionnes and not pas[i - 1].bouchons_fusionnes
        ]
        if debuts:
            return debuts[0].heure_formatee()
        if any(p.bouchons_fusionnes for p in pas):
            return pas[0].heure_formatee()
        return None
