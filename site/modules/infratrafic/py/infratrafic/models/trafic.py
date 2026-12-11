# infratrafic/models/trafic.py

from dataclasses import dataclass, field
from datetime import time
from typing import Optional

from infratrafic.models.temps import (
    heure_en_minutes, plage_contient, duree_plage_minutes,
)


COEFF_UVP_PL_DEFAUT: float = 2.0
LONGUEUR_UVP_METRES: float = 7.5


@dataclass
class CreneauTrafic:
    """Représente un créneau horaire avec son débit associé."""

    heure_debut:         time            = field(default_factory=lambda: time(0, 0))
    heure_fin:           time            = field(default_factory=lambda: time(1, 0))
    debit:               int             = 0
    taux_pl_specifique:  Optional[float] = None
    # None = utiliser le taux global défini dans DonneesTrafic

    def duree_minutes(self) -> int:
        return duree_plage_minutes(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
        )

    def contient(self, t_minutes: int) -> bool:
        """True si le créneau couvre l'instant t (passage de minuit géré)."""
        return plage_contient(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
            t_minutes,
        )

    def libelle(self) -> str:
        return (
            f"{self.heure_debut.strftime('%H:%M')} — "
            f"{self.heure_fin.strftime('%H:%M')}"
        )

    def taux_pl_effectif(self, taux_global: float) -> float:
        """
        Retourne le taux de PL effectif pour ce créneau.
        Si un taux spécifique est défini, il prend le dessus.
        Sinon le taux global est utilisé.
        """
        if self.taux_pl_specifique is not None:
            return self.taux_pl_specifique
        return taux_global

    def debit_uvp(self, taux_pl: float, coeff_uvp_pl: float) -> float:
        """
        Convertit le débit en UVP/h.
        Utilise le taux PL effectif (spécifique ou global).
        """
        taux   = self.taux_pl_effectif(taux_pl)
        facteur = (1.0 - taux) + taux * coeff_uvp_pl
        return self.debit * facteur


@dataclass
class DonneesTrafic:
    """Ensemble des créneaux horaires et paramètres PL."""

    creneaux:     list[CreneauTrafic] = field(default_factory=list)
    taux_pl:      float = 0.05
    coeff_uvp_pl: float = COEFF_UVP_PL_DEFAUT

    def est_vide(self) -> bool:
        return len(self.creneaux) == 0

    def debit_max(self) -> int:
        if self.est_vide():
            return 0
        return max(c.debit for c in self.creneaux)

    def debit_max_uvp(self) -> float:
        if self.est_vide():
            return 0.0
        return max(
            c.debit_uvp(self.taux_pl, self.coeff_uvp_pl)
            for c in self.creneaux
        )

    def debit_moyen(self) -> float:
        if self.est_vide():
            return 0.0
        return sum(c.debit for c in self.creneaux) / len(self.creneaux)

    def taux_pl_au_creneau(self, index: int) -> float:
        """Retourne le taux PL effectif pour le créneau d'index donné."""
        if index >= len(self.creneaux):
            return self.taux_pl
        return self.creneaux[index].taux_pl_effectif(self.taux_pl)

    def facteur_uvp_global(self) -> float:
        """Facteur véh → UVP calculé avec le taux PL global :
        (1 − p) + p × coeff_uvp_pl."""
        return (1.0 - self.taux_pl) + self.taux_pl * self.coeff_uvp_pl

    def _anomalies_couverture(self) -> list[str]:
        """
        Contrôle minute par minute que la journée est couverte une fois
        et une seule. Un trou serait compté à 0 véh/h sans prévenir ;
        un chevauchement rendrait le débit dépendant de l'ordre de saisie.
        """
        couverture = [0] * (24 * 60)
        for creneau in self.creneaux:
            for t in range(24 * 60):
                if creneau.contient(t):
                    couverture[t] += 1

        def etat(t: int) -> str | None:
            if couverture[t] == 0:
                return "trou"
            return "chevauchement" if couverture[t] > 1 else None

        anomalies = []
        t = 0
        while t < 24 * 60:
            nature = etat(t)
            if nature is None:
                t += 1
                continue
            debut = t
            while t < 24 * 60 and etat(t) == nature:
                t += 1
            plage = (f"{debut // 60:02d}:{debut % 60:02d} à "
                     f"{t // 60 % 24:02d}:{t % 60:02d}")
            if nature == "trou":
                anomalies.append(
                    f"Aucun débit saisi de {plage} : le trafic y serait "
                    f"compté à zéro. Saisissez 0 si c'est voulu."
                )
            else:
                anomalies.append(f"Des créneaux se chevauchent de {plage}.")
        return anomalies

    def valider(self) -> list[str]:
        erreurs = []
        if self.est_vide():
            erreurs.append("Aucune donnée de trafic saisie.")
            return erreurs
        for i, creneau in enumerate(self.creneaux):
            if creneau.debit < 0:
                erreurs.append(
                    f"Créneau {i + 1} ({creneau.libelle()}) : "
                    f"le débit ne peut pas être négatif."
                )
            if creneau.debit > 10000:
                erreurs.append(
                    f"Créneau {i + 1} ({creneau.libelle()}) : "
                    f"débit de {creneau.debit} véh/h inhabituel — vérifiez."
                )
            if creneau.duree_minutes() <= 0:
                erreurs.append(
                    f"Créneau {i + 1} : l'heure de fin doit être "
                    f"postérieure à l'heure de début."
                )
            if creneau.taux_pl_specifique is not None:
                if not (0.0 <= creneau.taux_pl_specifique <= 1.0):
                    erreurs.append(
                        f"Créneau {i + 1} ({creneau.libelle()}) : "
                        f"le taux PL spécifique doit être compris entre 0 et 100 %."
                    )
        erreurs.extend(self._anomalies_couverture())
        return erreurs