"""
http.py — client HTTP poli pour la collecte.

- User-Agent explicite : certains services répondent 406 sans lui
  (Overpass) ; tous doivent pouvoir identifier le client.
- Quota par hôte : un intervalle minimal entre deux requêtes au même hôte,
  partagé par tous les clients du processus (AVATAR : 5 requêtes par minute
  sans compte, soit une toutes les 12 s, d'où 12,5 s par prudence).
- Reprises sur 429 et 5xx, en respectant Retry-After, puis ErreurSource
  « réessayable ».
- Hors ligne : INFRATRAFIC_HORS_LIGNE=1 interdit tout appel réseau (tests).
- Interactif : quand un utilisateur attend la page (profil téléchargé à la
  demande), `with interactif():` borne chaque appel à un essai et 20 s.
- Proxy : urllib lit HTTPS_PROXY, HTTP_PROXY et NO_PROXY, mais pas les
  scripts de configuration automatique (PAC) des postes d'entreprise : sur un
  tel réseau, HTTPS_PROXY doit être défini avant le lancement (LISEZ-MOI).

Bibliothèque standard seulement : urllib, rien à installer.
"""

import contextlib
import contextvars
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from infratrafic_donnees.contrat import ErreurSource

USER_AGENT = "InfraTrafic/0.4 (suite InfraCarto ; estimation de la gene des chantiers)"

# Intervalle minimal entre deux requêtes au même hôte (s).
QUOTAS: dict[str, float] = {
    "avatar.cerema.fr": 12.5,
}
INTERVALLE_DEFAUT = 1.0

_derniere_requete: dict[str, float] = {}
_verrou = threading.Lock()

# Mode interactif : un seul essai, délai d'attente borné.
DELAI_INTERACTIF_S = 20.0
_interactif = contextvars.ContextVar("infratrafic_http_interactif", default=False)


@contextlib.contextmanager
def interactif():
    """Borne les appels du bloc à un essai et DELAI_INTERACTIF_S : un
    utilisateur attend la réponse, mieux vaut un échec rapide et expliqué."""
    jeton = _interactif.set(True)
    try:
        yield
    finally:
        _interactif.reset(jeton)


def _motif_reseau(exc: BaseException) -> str:
    raison = getattr(exc, "reason", exc)
    if isinstance(raison, (TimeoutError,)) or "timed out" in str(raison).lower():
        return "le service n'a pas répondu à temps"
    return ("connexion au service impossible (réseau coupé, ou proxy à déclarer : "
            "variable HTTPS_PROXY)")


def _motif_http(code: int) -> str:
    if code == 429:
        return "quota du service atteint : réessayez dans une minute"
    if code >= 500:
        return f"service momentanément indisponible (HTTP {code})"
    return f"requête refusée par le service (HTTP {code})"


@dataclass
class Reponse:
    url: str
    statut: int
    contenu: bytes
    entetes: dict

    def texte(self, encodage: str | None = None) -> str:
        if encodage:
            return self.contenu.decode(encodage)
        for essai in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                return self.contenu.decode(essai)
            except UnicodeDecodeError:
                continue
        return self.contenu.decode("utf-8", errors="replace")


def hors_ligne() -> bool:
    return os.environ.get("INFRATRAFIC_HORS_LIGNE", "").strip().lower() in ("1", "true", "oui")


def _attendre_tour(hote: str) -> None:
    intervalle = QUOTAS.get(hote, INTERVALLE_DEFAUT)
    with _verrou:
        maintenant = time.monotonic()
        attente = _derniere_requete.get(hote, -1e9) + intervalle - maintenant
        _derniere_requete[hote] = maintenant + max(0.0, attente)
    if attente > 0:
        time.sleep(attente)


def obtenir(url: str, params: dict | None = None, entetes: dict | None = None,
            essais: int = 3, delai_s: float = 60.0) -> Reponse:
    """GET avec quota, reprises et erreurs explicites."""
    if hors_ligne():
        raise ErreurSource(f"Mode hors ligne : appel refusé ({url}).", reessayable=False,
                           motif="mode hors ligne")
    if _interactif.get():
        essais, delai_s = 1, min(delai_s, DELAI_INTERACTIF_S)
    if params:
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params, doseq=True)
    hote = urllib.parse.urlparse(url).hostname or ""
    tous_entetes = {"User-Agent": USER_AGENT, "Accept": "*/*", **(entetes or {})}
    derniere_erreur = ""
    for essai in range(1, essais + 1):
        _attendre_tour(hote)
        requete = urllib.request.Request(url, headers=tous_entetes)
        try:
            with urllib.request.urlopen(requete, timeout=delai_s) as r:
                return Reponse(r.geturl(), r.status, r.read(), dict(r.headers.items()))
        except urllib.error.HTTPError as exc:
            derniere_erreur = f"HTTP {exc.code} sur {url}"
            try:
                # Le service explique souvent son refus dans le corps de la réponse.
                explication = exc.read()[:400].decode("utf-8", errors="replace").strip()
            except Exception:             # noqa: BLE001
                explication = ""
            if explication:
                derniere_erreur += f" : {explication}"
            if exc.code == 429 or exc.code >= 500:
                pause = exc.headers.get("Retry-After") if exc.headers else None
                try:
                    pause_s = float(pause) if pause else 5.0 * essai
                except ValueError:
                    pause_s = 5.0 * essai
                if essai < essais:
                    time.sleep(min(pause_s, 120.0))
                    continue
                raise ErreurSource(derniere_erreur, reessayable=True,
                                   motif=_motif_http(exc.code)) from exc
            raise ErreurSource(derniere_erreur, reessayable=False,
                               motif=_motif_http(exc.code)) from exc
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            derniere_erreur = f"{type(exc).__name__} sur {url} : {exc}"
            if essai < essais:
                time.sleep(3.0 * essai)
                continue
            raise ErreurSource(derniere_erreur, reessayable=True,
                               motif=_motif_reseau(exc)) from exc
    raise ErreurSource(derniere_erreur or f"Échec sur {url}", reessayable=True)
