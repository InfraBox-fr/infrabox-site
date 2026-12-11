# infratrafic/models/alternat.py
# Alternat à deux sens : réglage des feux et capacité de chaque sens selon
# la demande des deux sens. Propre à InfraTrafic ; l'application de bureau
# d'origine garde une correction à un seul sens (même vert dans les deux sens).
#
# Méthode (documentation/03_methodologie, § 2.4) :
#   rouge intégral   RI = 2 + L / 10                 (IISR art. 127, NF P 98-590)
#   cycle            C  = J1 + J2 + 2 × RI            (J = vert + jaune d'un sens)
#   capacité         Qi = 1 800 × (Ji − 5) / C        (UVP/h)
#   attente au rouge RTi = 2 × RI + Jj ≤ 150 s        (Sétra, 2000)
# En réglage sur la demande, le cycle est celui de Webster et le vert se
# partage au prorata des demandes.

from dataclasses import dataclass, field
from datetime import time

from infratrafic.models.restriction import (
    ATTENTE_MAX_ALTERNAT_S,
    DEBIT_SATURATION_ALTERNAT,
    JAUNE_ALTERNAT_S,
    LONGUEUR_MAX_ALTERNAT_M,
    rouge_integral_alternat,
)
from infratrafic.models.temps import heure_en_minutes, plage_contient


MODES_ALTERNAT: dict[str, str] = {
    "feux_optimises": "Feux tricolores réglés sur la demande",
    "feux_fixes":     "Feux tricolores à temps fixes",
    "k10":            "Piquets K10 tenus par des agents",
}

# Plus court vert utile admis pour un sens (s).
VERT_UTILE_MIN_S: float = 7.0

# Vitesse de traversée du sas (km/h), guide Sétra des déviations, annexe 1.
VITESSE_SAS_KMH: float = 36.0


@dataclass
class ReglageAlternat:
    cycle_s:    float
    vert1_s:    float   # vert + jaune du sens 1
    vert2_s:    float
    capacite1:  float   # UVP/h
    capacite2:  float
    attente1_s: float   # rouge vu par un usager du sens 1
    attente2_s: float

    def vert_utile(self, sens: int) -> float:
        vert = self.vert1_s if sens == 1 else self.vert2_s
        return max(0.0, vert - JAUNE_ALTERNAT_S)


@dataclass
class AlternatDeuxSens:
    longueur_m:   int   = 200
    mode:         str   = "feux_optimises"
    vert_sens1_s: int   = 60      # temps fixes seulement
    vert_sens2_s: int   = 60
    heure_debut:  time  = field(default_factory=lambda: time(8, 0))
    heure_fin:    time  = field(default_factory=lambda: time(17, 0))

    def est_active(self, t_minutes: int) -> bool:
        return plage_contient(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
            t_minutes,
        )

    def rouge_integral(self) -> float:
        return rouge_integral_alternat(self.longueur_m)

    def vert_max_s(self) -> float:
        """Vert + jaune le plus long qu'un sens peut recevoir sans que
        l'autre attende plus de 150 s au rouge."""
        return ATTENTE_MAX_ALTERNAT_S - 2 * self.rouge_integral()

    def reglage(self, q1: float, q2: float) -> ReglageAlternat:
        """Réglage et capacités pour des demandes q1, q2 (UVP/h)."""
        ri = self.rouge_integral()
        if self.mode == "feux_fixes":
            j1, j2 = float(self.vert_sens1_s), float(self.vert_sens2_s)
        else:
            # Feux réglés sur la demande, ou agents K10 qui adaptent les
            # temps : même calcul, sans gain de capacité forfaitaire.
            j1, j2 = self._verts_optimises(q1, q2, ri)
        cycle = j1 + j2 + 2 * ri
        s = DEBIT_SATURATION_ALTERNAT
        return ReglageAlternat(
            cycle_s    = cycle,
            vert1_s    = j1,
            vert2_s    = j2,
            capacite1  = s * max(0.0, j1 - JAUNE_ALTERNAT_S) / cycle,
            capacite2  = s * max(0.0, j2 - JAUNE_ALTERNAT_S) / cycle,
            attente1_s = 2 * ri + j2,
            attente2_s = 2 * ri + j1,
        )

    def _verts_optimises(self, q1: float, q2: float, ri: float) -> tuple[float, float]:
        perdu  = 2 * ri + 2 * JAUNE_ALTERNAT_S          # temps perdu par cycle
        g_max  = max(VERT_UTILE_MIN_S, self.vert_max_s() - JAUNE_ALTERNAT_S)
        cycle_max = 2 * g_max + perdu
        y = (q1 + q2) / DEBIT_SATURATION_ALTERNAT        # taux de charge

        if y < 1 - perdu / cycle_max:
            cycle = (1.5 * perdu + 5) / (1 - y)          # cycle de Webster
            cycle = min(max(cycle, perdu + 2 * VERT_UTILE_MIN_S), cycle_max)
        else:
            cycle = cycle_max                            # alternat saturé

        utile = cycle - perdu
        part1 = q1 / (q1 + q2) if q1 + q2 > 0 else 0.5
        g1 = min(g_max, max(VERT_UTILE_MIN_S, utile * part1))
        g2 = min(g_max, max(VERT_UTILE_MIN_S, utile - g1))
        return g1 + JAUNE_ALTERNAT_S, g2 + JAUNE_ALTERNAT_S

    def avertissements(self) -> list[str]:
        messages = []
        if self.longueur_m > LONGUEUR_MAX_ALTERNAT_M:
            messages.append(
                f"Alternat de {self.longueur_m} m : au-delà de 500 m, le chantier "
                f"n'est plus « courant » (note technique du 14 avril 2016), et "
                f"les feux comme les piquets K10 deviennent exceptionnels (Sétra)."
            )
        if self.mode == "feux_fixes":
            attente = 2 * self.rouge_integral() + max(self.vert_sens1_s, self.vert_sens2_s)
            if attente > ATTENTE_MAX_ALTERNAT_S:
                messages.append(
                    f"Attente au rouge jusqu'à {attente:.0f} s : au-delà des "
                    f"2 min 30 admises pour des feux d'alternat (Sétra)."
                )
        nuit = [t for t in range(0, 24 * 60, 15) if t < 6 * 60 or t >= 22 * 60]
        if self.mode == "k10" and any(self.est_active(t) for t in nuit):
            messages.append(
                "Piquets K10 la nuit : à éviter (IISR, 8e partie, art. 127)."
            )
        return messages
