"""Garde des données personnelles du relevé (CADRE-JURIDIQUE.md, § 4 ; CRPA L312-1-2, RGPD art. 5).

Ce qui est publié ne garde que : n°, dates, type, mesure, valeurs, voie(s), tronçon (arrêtés permanents seulement),
arrêtés abrogés, lien vers l'acte officiel, fiabilité, date du relevé. Jamais le titre, l'objet, les considérants,
le demandeur, le bénéficiaire, ni une adresse de particulier au-delà de la voie.

Le même motif est employé par la page (site/modules/arretes/js/personnes.mjs) et par ses essais : toute chaîne publiée
qui le déclenche est retirée ici avant l'écriture, et les essais échouent s'il en reste une.
"""
import re

# Civilités et formes de personnes (physiques, ou morales qui portent souvent un nom de famille) suivies d'un nom.
MOTIF_PERSONNE = re.compile(
    r"\b(?:M|MM|Mme|Mmes|Mlle|Mr|Dr|Me)\.?\s+[A-ZÉÈ][\w'-]+"
    r"|\b(?i:monsieur|madame|mademoiselle|messieurs|mesdames|maître|docteur)\s+[A-ZÉÈ][\w'-]+"
    r"|\b(?i:soci[ée]t[ée]|entreprise|[ée]tablissements?|ets|sarl|sas|sasu|eurl|sci|snc)\s+[A-ZÉÈ][\w'&-]+"
    r"|\b(?i:d[ée]m[ée]nagements?)\s+(?i:de|du|des|pour)?\s*[A-ZÉÈ][\w'-]+"
    r"|\b(?i:demandeur|demanderesse|pétitionnaire|bénéficiaire|requérant)\b")

# Champs interdits dans un objet publié, quel que soit leur contenu.
CHAMPS_INTERDITS = {"titre", "objet", "considerants", "demandeur", "beneficiaire", "petitionnaire", "texte", "adresse",
                    "nom_fichier", "_titre", "_meta"}


def contient_personne(s):
    """Vrai si la chaîne semble nommer une personne (civilité, forme de société ou mot « demandeur »)."""
    if not isinstance(s, str):
        return False
    return bool(MOTIF_PERSONNE.search(s.replace(" ", " ")))


def nettoyer(obj, chemin="", exemptes=frozenset(), retraits=None):
    """Parcourt un objet JSON à publier : retire les champs interdits, vide les chaînes qui nomment une personne.
    `exemptes` : chaînes reconnues comme noms officiels de voie (BD TOPO, BAN, DiaLog), p. ex. « Avenue Madame de
    Sévigné ». `retraits` (liste) reçoit le chemin de chaque retrait, pour le journal."""
    retraits = [] if retraits is None else retraits
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k in CHAMPS_INTERDITS:
                retraits.append(f"{chemin}.{k} (champ interdit)")
                continue
            out[k] = nettoyer(v, f"{chemin}.{k}", exemptes, retraits)
        return out
    if isinstance(obj, list):
        return [x for x in (nettoyer(v, f"{chemin}[{i}]", exemptes, retraits) for i, v in enumerate(obj)) if x is not None]
    if isinstance(obj, str) and obj not in exemptes and contient_personne(obj):
        retraits.append(f"{chemin} (nom de personne possible)")
        return None
    return obj
