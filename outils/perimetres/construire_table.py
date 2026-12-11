#!/usr/bin/env python3
"""Construit la table « qui gère quoi » (format `TablePerimetres`, netlify/lib/inventaire-perimetres.mts) qui limite
l'accès gratuit de chaque gestionnaire public à son périmètre.

Sources publiques (voir LISEZ-MOI.md) :
  - API Géo (geo.api.gouv.fr) : communes (code INSEE, SIREN, EPCI), EPCI à fiscalité propre, départements ;
  - BANATIC (banatic.interieur.gouv.fr, export « France » prégénéré) : syndicats, leurs membres et leurs compétences ;
  - Annuaire de l'administration (api-lannuaire.service-public.fr) : domaines des sites internet des départements et
    des EPCI que les courriels de l'Annuaire ne rattachent pas, et corrections fiche par fiche.

Usage :
  python3 -I construire_table.py --brut DOSSIER_BRUT --sortie perimetres.json --rapport rapport.md \
      [--telecharger [--banatic-zone France|93]] [--site DEPOT_DU_SITE] [--syndicats-departements 13,84] [--menage]

  --telecharger  télécharge les sources dans DOSSIER_BRUT (sinon : les fichiers déjà présents sont relus) ;
  --site         dépôt du site : les listes d'exclusion de domaines y sont relues et ajoutées à celles du script ;
  --syndicats-departements  restreint les syndicats aux départements de siège donnés (par défaut : toute la France) ;
  --menage       supprime l'export BANATIC brut une fois son extrait écrit ;
  --banatic-zone France (défaut) ou code de région INSEE (93 = Provence-Alpes-Côte d'Azur) pour l'export BANATIC.

Python standard seulement (3.9+). Aucune adresse électronique n'est écrite : seulement des domaines.
"""
from __future__ import annotations

import argparse
import collections
import datetime
import json
import os
import re
import shutil
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

AGENT = "client-generique/1.0"
TAILLE_MAX = 300 * 1024 * 1024          # aucun téléchargement au-dessus de 300 Mo
DISQUE_MIN = 1 * 1024 * 1024 * 1024     # marge exigée après téléchargement

URL_GEO = "https://geo.api.gouv.fr"
URL_BANATIC = "https://www.banatic.interieur.gouv.fr/consultation/api/export/pregenere/telecharger/{zone}"
URL_ANNUAIRE = ("https://api-lannuaire.service-public.fr/api/explore/v2.1/catalog/datasets/"
                "api-lannuaire-administration/exports/json"
                "?select=id,nom,adresse_courriel,pivot,code_insee_commune,siren,site_internet")

# ------------------------------------------------------------------ compétences BANATIC → couches du site
# Correspondance PRUDENTE : seule la valeur « OUI » compte (« avec intérêt communautaire » = partiel, écarté).
# Couches du site : panneaux, candelabres, passages, ralentisseurs, feux, incendie, avaloirs, arbres, bancs, ponts…
COMPETENCES = [
    # (début du libellé de colonne BANATIC, nom court, couches)
    ("Eclairage public", "eclairage_public", ["candelabres"]),
    ("Création, aménagement, entretien de la voirie communale", "voirie", ["passages", "ralentisseurs"]),
    ("Signalisation, abris de voyageurs, parcs et aires de stationnement", "signalisation", ["panneaux", "feux"]),
    ("Service public de défense extérieure contre l'incendie", "defense_incendie", ["incendie"]),
    ("Gestion des eaux pluviales urbaines", "eaux_pluviales", ["avaloirs"]),
]
NATURES_SYNDICATS = {"SIVU", "SIVOM", "SMF", "SMO"}
NATURES_EPCI_FP = {"CC", "CA", "CU", "METRO", "MET69"}

# ------------------------------------------------------------------ domaines jamais acceptés dans la table
# Copie des listes du site (inventaire-reconnaissance.mts, inventaire-perimetres.mts, 09/12/2026) ; avec --site, les
# listes du dépôt sont relues et ajoutées (le site garde de toute façon sa propre garde, `domaineExcluDeLaTable`).
MESSAGERIES = {
    "gmail.com", "googlemail.com", "wanadoo.fr", "orange.fr", "laposte.net", "free.fr", "sfr.fr", "neuf.fr",
    "hotmail.fr", "hotmail.com", "outlook.fr", "outlook.com", "live.fr", "live.com", "msn.com", "yahoo.fr", "yahoo.com",
    "icloud.com", "me.com", "mac.com", "aol.com", "aol.fr", "bbox.fr", "numericable.fr", "gmx.fr", "gmx.com", "gmx.net",
    "protonmail.com", "proton.me", "pm.me", "nordnet.fr", "tutanota.com", "mailo.com", "netcourrier.com", "lavache.com",
    "club-internet.fr", "aliceadsl.fr", "alicepro.fr", "infonie.fr", "voila.fr", "cario.fr", "noos.fr", "9online.fr",
    "dartybox.com", "evhr.net", "sfr.net", "red.fr", "bouyguestelecom.fr",
    "ozone.net", "cegetel.net", "akeonet.com", "west-telecom.com", "mcom.fr", "9business.fr", "wibox.fr", "tubeo.eu",
    "k-net.fr", "adeli.biz", "nerim.net", "oleane.com", "magic.fr",
    "mail.pf", "canl.nc", "lagoon.nc", "mls.nc", "outremer.com", "wanadoo.re", "orange.re", "only.fr",
}
NATIONAUX_SANS_VOIRIE = {
    "interieur.gouv.fr", "finances.gouv.fr", "justice.fr", "justice.gouv.fr", "culture.gouv.fr", "defense.gouv.fr",
    "intradef.gouv.fr", "education.gouv.fr", "enseignementsup-recherche.gouv.fr", "sante.gouv.fr", "ars.sante.fr",
    "social.gouv.fr", "travail.gouv.fr", "francetravail.fr", "pole-emploi.fr", "caf.fr", "msa.fr", "urssaf.fr",
    "assurance-maladie.fr", "france-services.gouv.fr", "laposte.fr", "diplomatie.gouv.fr", "insee.fr", "pref.gouv.fr",
    "ccomptes.fr", "conseil-etat.fr", "juradm.fr", "ofii.fr", "ofpra.gouv.fr",
}
NATIONAUX_PARTAGES = {
    "developpement-durable.gouv.fr", "equipement.gouv.fr", "i-carre.net", "agriculture.gouv.fr",
    "equipement-agriculture.gouv.fr", "onf.fr", "vnf.fr", "ofb.gouv.fr", "cerema.fr", "mer.gouv.fr",
}
HEBERGEURS_ET_RESEAUX = {
    "facebook.com", "fb.com", "instagram.com", "twitter.com", "x.com", "linkedin.com", "youtube.com", "tiktok.com",
    "google.com", "sites.google.com", "wixsite.com", "wix.com", "wordpress.com", "blogspot.com", "blogspot.fr",
    "over-blog.com", "over-blog.fr", "e-monsite.com", "jimdo.com", "jimdofree.com", "webnode.fr", "webnode.com",
    "canalblog.com", "pagesperso-orange.fr", "free.fr", "site-solocal.com", "squarespace.com", "github.io",
    "netlify.app", "weebly.com", "mairie.fr", "mairie.com", "annuaire-mairie.fr", "service-public.fr",
    # ajouts du script (hébergeurs, portails et plateformes vus dans les sites de fiches)
    "sitew.com", "sitew.fr", "kalisport.com", "monsite-orange.fr", "fr.gd", "simplesite.com", "ovh.net", "ovh.com",
    "business.site", "page.link", "bit.ly", "linktr.ee", "gouv.fr", "data.gouv.fr", "calameo.com", "issuu.com",
    "panneaupocket.com", "illiwap.com", "intramuros.org", "centrolign.fr", "campagnol.fr", "mairie-en-ligne.fr",
    "lacommune.fr", "communes.com", "cms.fr", "eolas.fr", "vimeo.com", "dailymotion.com", "pinterest.com",
}
ACADEMIE = re.compile(r"^ac-[a-z-]+\.fr$")
FORME_DOMAINE = re.compile(r"^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,3}[a-z]{2,24}$")


def dans_liste(d: str, liste: set) -> bool:
    if d in liste:
        return True
    i = d.find(".")
    while i >= 0:
        if d[i + 1:] in liste:
            return True
        i = d.find(".", i + 1)
    return False


def domaine_exclu(d: str) -> str | None:
    """Motif d'exclusion d'un domaine, ou None s'il peut entrer dans la table."""
    if not FORME_DOMAINE.match(d):
        return "forme"
    if dans_liste(d, MESSAGERIES):
        return "messagerie ou fournisseur d'accès"
    if dans_liste(d, NATIONAUX_SANS_VOIRIE) or ACADEMIE.match(d):
        return "national sans voirie"
    if dans_liste(d, NATIONAUX_PARTAGES):
        return "national partagé"
    if d.endswith(".gouv.fr") or d == "gouv.fr":
        return "domaine de l'État"
    if dans_liste(d, HEBERGEURS_ET_RESEAUX):
        return "hébergeur ou réseau social"
    return None


def relire_listes_du_site(depot: str, rapport: list) -> None:
    """Ajoute aux listes d'exclusion celles du dépôt du site (`new Set([...])` des fichiers .mts)."""
    fichiers = {
        "netlify/lib/inventaire-reconnaissance.mts": {"MESSAGERIES_GRAND_PUBLIC": MESSAGERIES,
                                                      "NATIONAUX_SANS_VOIRIE": NATIONAUX_SANS_VOIRIE,
                                                      "NATIONAUX_PARTAGES": NATIONAUX_PARTAGES},
        "netlify/lib/inventaire-perimetres.mts": {"HEBERGEURS_ET_RESEAUX": HEBERGEURS_ET_RESEAUX},
    }
    for rel, listes in fichiers.items():
        chemin = os.path.join(depot, rel)
        if not os.path.exists(chemin):
            rapport.append(f"- listes du site : `{rel}` absent, copie du script seule")
            continue
        texte = open(chemin, encoding="utf-8").read()
        for nom, cible in listes.items():
            m = re.search(nom + r"\s*=\s*new Set\(\[(.*?)\]\)", texte, re.S)
            if not m:
                rapport.append(f"- listes du site : `{nom}` introuvable dans `{rel}`")
                continue
            lus = set(re.findall(r'"([^"]+)"', re.sub(r"//[^\n]*", "", m.group(1))))
            nouveaux = lus - cible
            cible |= lus
            rapport.append(f"- listes du site : `{nom}` relue ({len(lus)} domaines, {len(nouveaux)} ajoutés à la copie du script)")


# ------------------------------------------------------------------ téléchargements

def disque_libre(chemin: str) -> int:
    return shutil.disk_usage(chemin).free


def telecharger(url: str, chemin: str) -> None:
    libre = disque_libre(os.path.dirname(chemin))
    if libre < TAILLE_MAX + DISQUE_MIN:
        sys.exit(f"disque trop plein ({libre / 2**30:.1f} Go libres) : téléchargement de {url} refusé")
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    tmp = chemin + ".partiel"
    with urllib.request.urlopen(req, timeout=300) as r, open(tmp, "wb") as f:
        n = 0
        while True:
            bloc = r.read(1 << 20)
            if not bloc:
                break
            n += len(bloc)
            if n > TAILLE_MAX:
                f.close()
                os.remove(tmp)
                sys.exit(f"{url} dépasse {TAILLE_MAX >> 20} Mo : arrêt")
            f.write(bloc)
    os.replace(tmp, chemin)
    print(f"  {os.path.basename(chemin)} : {n / 2**20:.1f} Mo", file=sys.stderr)


def tout_telecharger(brut: str, zone: str) -> None:
    os.makedirs(brut, exist_ok=True)
    telecharger(f"{URL_GEO}/communes?fields=nom,code,codeEpci,codeDepartement,siren&format=json",
                os.path.join(brut, "geo-communes.json"))
    telecharger(f"{URL_GEO}/epcis?fields=nom,code&format=json", os.path.join(brut, "geo-epcis.json"))
    telecharger(f"{URL_GEO}/departements?fields=nom,code", os.path.join(brut, "geo-departements.json"))
    telecharger(URL_ANNUAIRE, os.path.join(brut, "annuaire.json"))
    telecharger(URL_BANATIC.format(zone=zone), os.path.join(brut, "banatic.xlsx"))
    with open(os.path.join(brut, "lu_le.txt"), "w") as f:
        f.write(datetime.date.today().isoformat() + "\n")
    with open(os.path.join(brut, "banatic-zone.txt"), "w") as f:
        f.write(zone + "\n")


# ------------------------------------------------------------------ BANATIC : extrait en flux de l'export xlsx

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def lettres(ref: str) -> str:
    i = 0
    while i < len(ref) and ref[i].isalpha():
        i += 1
    return ref[:i]


def domaine_de_courriel(v: str | None) -> list:
    out = []
    for a in re.split(r"[;,\s]+", (v or "").strip().lower()):
        if "@" in a:
            d = a.rsplit("@", 1)[1].strip(".")
            if d and d not in out:
                out.append(d)
    return out


def domaine_de_site(v: str | None) -> list:
    out = []
    for s in re.split(r"[;,\s]+", (v or "").strip().lower()):
        h = re.sub(r"^https?://", "", s).split("/")[0].split("?")[0].split(":")[0]
        h = re.sub(r"^www\d?\.", "", h).strip(".")
        if h and "." in h and h not in out:
            out.append(h)
    return out


def extraire_banatic(xlsx: str, sortie: str) -> dict:
    """Une ligne de l'export = (groupement × membre × adhésion). On garde par groupement : nom, nature, département,
    « à la carte », domaines (jamais l'adresse), compétences utiles, membres. Ni président ni autre donnée nominative."""
    z = zipfile.ZipFile(xlsx)
    flux = z.open("xl/worksheets/sheet1.xml")
    entete: dict = {}
    col: dict = {}
    groupements: dict = {}
    n = 0
    racine = None
    for ev, el in ET.iterparse(flux, events=("start", "end")):
        if ev == "start":
            if racine is None:
                racine = el
            continue
        if el.tag != NS + "row":
            continue
        ligne = {}
        for c in el:
            t = c.find(NS + "is/" + NS + "t")
            v = t.text if t is not None else (c.findtext(NS + "v"))
            ligne[lettres(c.get("r", ""))] = (v or "").strip()
        racine.clear()
        n += 1
        if n == 1:
            entete = ligne
            inverse = {v: k for k, v in entete.items()}

            def trouve(debut: str) -> str:
                for nom, lettre in inverse.items():
                    if nom.startswith(debut):
                        return lettre
                raise SystemExit(f"BANATIC : colonne « {debut} » introuvable (format changé ?)")
            for cle, debut in [("dep", "Département"), ("siren", "N° SIREN"), ("nom", "Nom du groupement"),
                               ("nature", "Nature juridique"), ("carte", "Syndicat à la carte"),
                               ("interdep", "Groupement interdépartemental"), ("courriel", "Courriel du siège"),
                               ("site", "Site internet du siège"), ("m_siren", "Siren membre"),
                               ("m_nom", "Nom membre"), ("m_cat", "Catégorie des membres du groupement")]:
                col[cle] = trouve(debut)
            for debut, court, _ in COMPETENCES:
                col["c:" + court] = trouve(debut)
            continue
        s = ligne.get(col["siren"], "")
        if not s:
            continue
        g = groupements.get(s)
        if g is None:
            g = groupements[s] = {
                "nom": ligne.get(col["nom"], ""), "nature": ligne.get(col["nature"], ""),
                "dep": ligne.get(col["dep"], "").split(" - ")[0].strip(),
                "a_la_carte": ligne.get(col["carte"], "") == "OUI",
                "interdep": ligne.get(col["interdep"], "") == "OUI",
                "domaines_courriel": domaine_de_courriel(ligne.get(col["courriel"])),
                "domaines_site": domaine_de_site(ligne.get(col["site"])),
                "competences": {court: ligne.get(col["c:" + court], "") for _, court, _ in COMPETENCES},
                "membres": {},
            }
        ms = ligne.get(col["m_siren"], "")
        if ms and ms not in g["membres"]:
            g["membres"][ms] = [ligne.get(col["m_nom"], ""), ligne.get(col["m_cat"], "")]
    resultat = {"lignes": n - 1, "groupements": groupements}
    with open(sortie, "w", encoding="utf-8") as f:
        json.dump(resultat, f, ensure_ascii=False)
    return resultat


# ------------------------------------------------------------------ Annuaire : catégories (même règle que le site)

DEPARTEMENTAUX_ETAT = {"ddt", "dml", "prefecture", "sous_pref", "ddpp", "ddcspp", "ddets", "ddetspp", "sdis"}
REGIONAUX_ETAT = {"dreal", "dreal_ut", "drieat", "drieat_ut", "deal", "prefecture_region", "sgar"}


def pivot(f: dict) -> list:
    p = f.get("pivot")
    if isinstance(p, str):
        try:
            p = json.loads(p)
        except ValueError:
            return []
    return p if isinstance(p, list) else []


def types_de(f: dict) -> list:
    return [e.get("type_service_local") for e in pivot(f) if e.get("type_service_local")]


def insee_de(f: dict) -> list:
    out = []
    for e in pivot(f):
        for c in e.get("code_insee_commune") or []:
            if c not in out:
                out.append(c)
    if not out and f.get("code_insee_commune"):
        out.append(f["code_insee_commune"])
    return out


def dep_de(insee: str | None) -> str | None:
    if not insee:
        return None
    return insee[:3] if insee.startswith("97") else insee[:2]


def categorie(types: list, siren: str | None, sirens_dep: set) -> str:
    t = set(types)
    if any(x.startswith("mairie") for x in t):
        return "commune"
    if "epci" in t:
        return "epci"
    if "cg" in t or (siren and siren in sirens_dep):
        return "departement"
    if "did_routes" in t:
        return "dir"
    if t & {"cr", "mr"}:
        return "region"
    if t & DEPARTEMENTAUX_ETAT:
        return "etat_departement"
    if t & REGIONAUX_ETAT:
        return "etat_region"
    return "autre"


def cle_de_fiche(cat: str, f: dict) -> str | None:
    """Clé de GESTION de la fiche selon le site (cleDeFiche), None pour un service « libre »."""
    ins = insee_de(f)
    if cat == "commune":
        return f"commune:{ins[0]}" if ins else None
    if cat == "epci":
        return f"epci:{f['siren']}" if f.get("siren") else None
    if cat == "departement":
        return f"departement:{dep_de(ins[0])}" if ins else None
    if cat == "dir":
        return "reseau:rrn"
    return None


def sites_de(f: dict) -> list:
    s = f.get("site_internet")
    if isinstance(s, str):
        try:
            s = json.loads(s)
        except ValueError:
            return []
    out = []
    for x in s if isinstance(s, list) else []:
        for d in domaine_de_site(x.get("valeur") if isinstance(x, dict) else str(x)):
            if d not in out:
                out.append(d)
    return out


# ------------------------------------------------------------------ tables tenues à la main (relire chaque année)

# Collectivités à statut particulier dont le domaine ne se rattache pas proprement par l'Annuaire.
# Le script vérifie que chaque domaine figure bien sur une fiche de l'Annuaire au SIREN indiqué.
DOMAINES_A_LA_MAIN = {
    "alsace.eu": (["departement:67", "departement:68"], "200094332", "Collectivité européenne d'Alsace (67 + 68)"),
    "isula.corsica": (["departement:2A", "departement:2B"], "200076958", "Collectivité de Corse (2A + 2B ; fiche « cr » dans l'Annuaire)"),
    "collectivitedemartinique.mq": (["departement:972"], "200055507", "Collectivité territoriale de Martinique (fiche « cr »)"),
    "ctguyane.fr": (["departement:973"], "200052678", "Collectivité territoriale de Guyane (fiche « cr »)"),
    "grandlyon.com": (["epci:200046977"], "200046977", "Métropole de Lyon (EPCI dans l'API Géo, compétences départementales)"),
    "ampmetropole.fr": (["epci:200054807"], "200054807", "Métropole d'Aix-Marseille-Provence (fiche sans courriel)"),
}
# Collectivités à plusieurs départements : leurs services ne sont pas recalés sur le département du siège.
SIRENS_MULTI_DEPARTEMENTS = {"200094332", "200076958"}


# ------------------------------------------------------------------ construction

def construire(brut: str, sortie: str, chemin_rapport: str, site: str | None, deps_syndicats: set | None,
               menage: bool) -> None:
    R: list = []           # rapport (markdown)
    douteux: list = []
    lu_le = open(os.path.join(brut, "lu_le.txt")).read().strip() if os.path.exists(os.path.join(brut, "lu_le.txt")) \
        else datetime.date.today().isoformat()
    if site:
        relire_listes_du_site(site, R)

    # --- API Géo
    communes = json.load(open(os.path.join(brut, "geo-communes.json"), encoding="utf-8"))
    epcis_geo = json.load(open(os.path.join(brut, "geo-epcis.json"), encoding="utf-8"))
    deps_geo = json.load(open(os.path.join(brut, "geo-departements.json"), encoding="utf-8"))
    nom_commune = {c["code"]: c["nom"] for c in communes}
    insee_par_siren = {c["siren"]: c["code"] for c in communes if c.get("siren")}
    departements = {d["code"]: d["nom"] for d in deps_geo}
    epci = {e["code"]: {"libelle": e["nom"], "communes": {}} for e in epcis_geo}
    sans_epci = []
    for c in communes:
        e = c.get("codeEpci")
        if e and e in epci:
            epci[e]["communes"][c["code"]] = c["nom"]
        elif e:
            douteux.append(f"commune {c['code']} ({c['nom']}) : EPCI {e} absent de la liste des EPCI de l'API Géo")
        else:
            sans_epci.append(f"{c['code']} {c['nom']}")
    for e in epci.values():
        e["communes"] = dict(sorted(e["communes"].items()))

    # --- BANATIC
    extrait = os.path.join(brut, "banatic-extrait.json")
    xlsx = os.path.join(brut, "banatic.xlsx")
    zf = os.path.join(brut, "banatic-zone.txt")
    zone = open(zf).read().strip() if os.path.exists(zf) else "France"
    if os.path.exists(xlsx) and (not os.path.exists(extrait) or os.path.getmtime(extrait) < os.path.getmtime(xlsx)):
        print("extraction de BANATIC (quelques minutes)…", file=sys.stderr)
        ban = extraire_banatic(xlsx, extrait)
    else:
        ban = json.load(open(extrait, encoding="utf-8"))
    G = ban["groupements"]
    if menage and os.path.exists(xlsx):
        os.remove(xlsx)
        R.append("- export BANATIC brut supprimé après extraction (`--menage`)")
    natures = collections.Counter(g["nature"] for g in G.values())

    # Contrôle croisé des EPCI : API Géo contre BANATIC (membres « commune »).
    ecarts_epci = []
    absents_banatic = []
    for s, e in epci.items():
        g = G.get(s)
        if not g:
            absents_banatic.append(s)
            continue
        ban_insee = {insee_par_siren.get(ms) for ms, (_, cat) in g["membres"].items() if cat == "commune"}
        ban_insee.discard(None)
        geo = set(e["communes"])
        if ban_insee != geo:
            ecarts_epci.append((s, e["libelle"], len(geo), len(ban_insee), sorted(geo - ban_insee)[:5], sorted(ban_insee - geo)[:5]))

    # Syndicats retenus : nature syndicale et au moins une compétence utile à « OUI ».
    def communes_de(siren: str, profondeur: int, vus: set) -> tuple:
        """(communes directes, communes par un EPCI ou un syndicat membre, membres non résolus)."""
        directes, indirectes, perdus = {}, {}, []
        g = G.get(siren)
        if not g or siren in vus:
            return directes, indirectes, perdus
        vus = vus | {siren}
        for ms, (mnom, cat) in g["membres"].items():
            if cat == "commune":
                i = insee_par_siren.get(ms)
                if i:
                    directes[i] = nom_commune[i]
                else:
                    perdus.append(f"{ms} {mnom}")
            elif cat == "groupement" and ms in epci:
                indirectes.update(epci[ms]["communes"])
            elif cat == "groupement" and ms in G and profondeur > 0:
                d2, i2, p2 = communes_de(ms, profondeur - 1, vus)
                indirectes.update(d2)
                indirectes.update(i2)
                perdus += p2
            else:
                perdus.append(f"{ms} {mnom} ({cat or 'catégorie vide'})")
        return directes, indirectes, perdus

    syndicats = {}
    sans_couche = 0
    hors_zone = 0
    vides = []
    a_la_carte = 0
    perdus_total = 0
    par_competence = collections.Counter()
    for s, g in sorted(G.items()):
        if g["nature"] not in NATURES_SYNDICATS:
            continue
        couches, comp = [], []
        for _, court, cs in COMPETENCES:
            if g["competences"].get(court) == "OUI":
                comp.append(court)
                for c in cs:
                    if c not in couches:
                        couches.append(c)
        if not couches:
            sans_couche += 1
            continue
        if deps_syndicats and g["dep"] not in deps_syndicats:
            hors_zone += 1
            continue
        directes, indirectes, perdus = communes_de(s, 2, set())
        tout = dict(directes)
        tout.update(indirectes)
        perdus_total += len(perdus)
        if not tout:
            vides.append(f"{s} {g['nom']} ({', '.join(comp)}) : {len(g['membres'])} membres, aucun résolu en commune")
            continue
        for c in comp:
            par_competence[c] += 1
        entree = {"libelle": g["nom"], "communes": dict(sorted(tout.items())), "couches": couches,
                  "competences": comp, "nature": g["nature"]}
        if g["a_la_carte"]:
            entree["a_la_carte"] = True
            a_la_carte += 1
        if indirectes:
            entree["communes_par_groupements_membres"] = len(set(indirectes) - set(directes))
        syndicats[s] = entree

    # --- Annuaire : domaines et corrections
    F = json.load(open(os.path.join(brut, "annuaire.json"), encoding="utf-8"))
    sirens_dep = {f["siren"] for f in F if f.get("siren") and "cg" in types_de(f)}
    dep_du_siren = {}
    for f in F:
        if f.get("siren") and "cg" in types_de(f):
            ins = insee_de(f)
            if ins:
                dep_du_siren[f["siren"]] = dep_de(ins[0])
    sites_mairies = set()
    fiches_correction = {}
    cat_de = {}
    for f in F:
        cat_de[f["id"]] = categorie(types_de(f), f.get("siren"), sirens_dep)
        if cat_de[f["id"]] == "commune":
            sites_mairies.update(sites_de(f))
    # Corrections fiche par fiche :
    #  (a) service d'un département situé hors de son département (siège d'une antenne) → département du SIREN ;
    #  (b) fiche au SIREN d'un département mais au courriel d'un domaine tenu à la main pour un autre gestionnaire
    #      (54 maisons de la Métropole de Lyon au SIREN du Rhône, @grandlyon.com) → ce gestionnaire.
    corr_a, corr_b = 0, 0
    for f in F:
        if cat_de[f["id"]] != "departement" or not domaine_de_courriel(f.get("adresse_courriel")):
            continue
        doms = domaine_de_courriel(f.get("adresse_courriel"))
        main = [DOMAINES_A_LA_MAIN[d][0] for d in doms if d in DOMAINES_A_LA_MAIN and DOMAINES_A_LA_MAIN[d][0][0].startswith("epci:")]
        if main and "cg" not in types_de(f):
            fiches_correction[f["id"]] = main[0][0]
            corr_b += 1
            continue
        s = f.get("siren")
        ins = insee_de(f)
        if s in dep_du_siren and s not in SIRENS_MULTI_DEPARTEMENTS and ins and dep_de(ins[0]) != dep_du_siren[s]:
            fiches_correction[f["id"]] = f"departement:{dep_du_siren[s]}"
            corr_a += 1
    # Pour chaque domaine de courriel : clés de gestion que le site en tire déjà, corrections comprises (ou « libre »).
    cles_courriel = collections.defaultdict(set)
    for f in F:
        k = fiches_correction.get(f["id"]) or cle_de_fiche(cat_de[f["id"]], f)
        for d in domaine_de_courriel(f.get("adresse_courriel")):
            cles_courriel[d].add(k or "libre")

    domaines: dict = {}
    laisses = []
    origine: dict = {}
    exclus = collections.Counter()
    conflits = []

    def proposer(d: str, cles: list, source: str) -> None:
        motif = domaine_exclu(d)
        if motif:
            exclus[motif] += 1
            return
        deja = cles_courriel.get(d, set())
        gestion = {k for k in deja if k != "libre"}
        if gestion and gestion <= set(cles):
            return  # l'Annuaire le rattache déjà au même gestionnaire : inutile
        if gestion & set(cles):
            # domaine de mutualisation (EPCI et communes membres) : l'Annuaire le connaît déjà, le site tranche
            laisses.append(d)
            return
        if gestion - set(cles):
            conflits.append(f"`{d}` ({source}) proposé pour {', '.join(cles)} ; l'Annuaire le donne déjà à {', '.join(sorted(gestion))} : écarté")
            return
        if d in sites_mairies and source != "table à la main":
            conflits.append(f"`{d}` ({source}) proposé pour {', '.join(cles)} : c'est aussi le site d'une mairie : écarté")
            return
        if d in domaines and set(domaines[d]) != set(cles):
            conflits.append(f"`{d}` proposé pour {', '.join(cles)} ({source}) et pour {', '.join(domaines[d])} ({origine[d]}) : écarté des deux")
            domaines[d] = None
            return
        if d in domaines:
            return
        domaines[d] = list(cles)
        origine[d] = source

    # 1. table à la main, vérifiée contre l'Annuaire
    verif_main = []
    for d, (cles, siren, libelle) in DOMAINES_A_LA_MAIN.items():
        vu = any(f.get("siren") == siren and (d in sites_de(f) or d in domaine_de_courriel(f.get("adresse_courriel"))) for f in F)
        verif_main.append(f"- `{d}` → {', '.join(cles)} : {libelle} ; {'vu sur une fiche au SIREN ' + siren if vu else 'NON VU dans l’Annuaire au SIREN ' + siren + ' (à revoir)'}")
        motif = domaine_exclu(d)
        if motif:
            douteux.append(f"domaine à la main `{d}` exclu par la garde ({motif})")
            continue
        domaines[d] = list(cles)
        origine[d] = "table à la main"
    # 2. site internet des fiches « cg » (département) et « epci »
    for f in F:
        t = set(types_de(f))
        s = f.get("siren")
        if "cg" in t and s not in SIRENS_MULTI_DEPARTEMENTS:
            ins = insee_de(f)
            dep = dep_de(ins[0]) if ins else None
            if dep in departements:
                for d in sites_de(f):
                    if d not in DOMAINES_A_LA_MAIN:
                        proposer(d, [f"departement:{dep}"], "site de la fiche du département")
        elif "epci" in t and s in epci:
            for d in sites_de(f):
                if d not in DOMAINES_A_LA_MAIN:
                    proposer(d, [f"epci:{s}"], "site de la fiche de l'EPCI")
    # 3. BANATIC : courriel et site des EPCI et des syndicats retenus
    domaines_banatic = collections.defaultdict(set)
    for s, g in G.items():
        for d in g["domaines_courriel"] + g["domaines_site"]:
            domaines_banatic[d].add(s)
    for d, sirens in sorted(domaines_banatic.items()):
        if d in DOMAINES_A_LA_MAIN:
            continue
        if len(sirens) > 1:
            if any(x in epci or x in syndicats for x in sirens) and not domaine_exclu(d):
                conflits.append(f"`{d}` (BANATIC) partagé par {len(sirens)} groupements : écarté")
            continue
        s = next(iter(sirens))
        if s in epci:
            proposer(d, [f"epci:{s}"], "BANATIC (EPCI)")
        elif s in syndicats:
            proposer(d, [f"syndicat:{s}"], "BANATIC (syndicat)")
    domaines = {d: v for d, v in sorted(domaines.items()) if v}
    origines = collections.Counter(origine[d] for d in domaines)

    # --- table
    table = {
        "_note": ("Table « qui gère quoi » (format TablePerimetres). Produite par outils/perimetres/construire_table.py. "
                  "Syndicats : champs « competences », « nature », « a_la_carte », « communes_par_groupements_membres » "
                  "donnés pour la vérification à la main (le site ne lit que libelle, communes, couches)."),
        "_sources": {
            "api_geo": f"geo.api.gouv.fr (communes, EPCI, départements), lu le {lu_le}, Licence Ouverte 2.0",
            "banatic": f"BANATIC, DGCL, export « France » prégénéré, lu le {lu_le}, Licence Ouverte 2.0",
            "annuaire": f"Annuaire de l'administration, DILA, lu le {lu_le}, Licence Ouverte 2.0 (« Service-Public.gouv.fr/DILA »)",
        },
        "version": lu_le,
        "epci": dict(sorted(epci.items())),
        "syndicats": syndicats,
        "departements": dict(sorted(departements.items())),
        "domaines": domaines,
        "fiches": dict(sorted(fiches_correction.items())),
    }

    # --- contrôles
    erreurs = []
    codes = set(nom_commune)
    for s, e in table["epci"].items():
        if not e["communes"]:
            erreurs.append(f"EPCI {s} {e['libelle']} sans commune")
        for c in e["communes"]:
            if c not in codes:
                erreurs.append(f"EPCI {s} : commune {c} inconnue")
    for s, e in syndicats.items():
        for c in e["communes"]:
            if c not in codes:
                erreurs.append(f"syndicat {s} : commune {c} inconnue")
    for d, cles in domaines.items():
        for k in cles:
            genre, ident = k.split(":", 1)
            ok = (genre == "epci" and ident in epci) or (genre == "syndicat" and ident in syndicats) or \
                 (genre == "departement" and ident in departements)
            if not ok:
                erreurs.append(f"domaine {d} : clé {k} inconnue de la table")
            if domaine_exclu(d):
                erreurs.append(f"domaine {d} exclu mais présent")
    for i, k in fiches_correction.items():
        genre, ident = k.split(":", 1)
        if not ((genre == "epci" and ident in epci) or (genre == "departement" and ident in departements)):
            erreurs.append(f"correction de fiche {i} : clé {k} inconnue")
    texte = json.dumps(table, ensure_ascii=False, separators=(",", ":"))
    if "@" in texte:
        erreurs.append("un « @ » figure dans la table (adresse électronique ?)")
    nb_communes_epci = sum(len(e["communes"]) for e in epci.values())
    if len(epci) < 1200 or nb_communes_epci < 34000 or len(departements) < 101:
        erreurs.append(f"vraisemblance : {len(epci)} EPCI, {nb_communes_epci} communes, {len(departements)} départements")

    os.makedirs(os.path.dirname(os.path.abspath(sortie)), exist_ok=True)
    with open(sortie, "w", encoding="utf-8") as f:
        f.write(texte)

    # --- rapport
    L = [f"# Table des périmètres : rapport de contrôle ({lu_le})", ""]
    L.append(f"Sortie : `{sortie}` ({len(texte.encode()) / 2**20:.2f} Mo).")
    L.append("")
    L.append("## Comptes")
    L.append(f"- communes de l'API Géo : {len(communes)} ; dans un EPCI : {nb_communes_epci} ; sans EPCI : {len(sans_epci)}")
    L.append(f"- EPCI à fiscalité propre : {len(epci)} (sans commune : {sum(1 for e in epci.values() if not e['communes'])})")
    L.append(f"- départements : {len(departements)}")
    L.append(f"- BANATIC : {ban['lignes']} lignes, {len(G)} groupements ; natures : " +
             ", ".join(f"{k or '?'} {v}" for k, v in natures.most_common()))
    L.append(f"- syndicats retenus : {len(syndicats)}" + (f" (sièges dans {', '.join(sorted(deps_syndicats))} seulement)" if deps_syndicats else (" (France entière)" if zone == "France" else f" (export BANATIC de la zone « {zone} » seulement)")) +
             f" ; écartés faute de compétence utile : {sans_couche}" + (f" ; hors zone : {hors_zone}" if deps_syndicats else "") +
             f" ; sans commune résolue : {len(vides)}")
    L.append("- syndicats par compétence retenue : " + ", ".join(f"{k} {v}" for k, v in par_competence.most_common()))
    L.append(f"- syndicats « à la carte » (la compétence peut ne valoir que pour une partie des membres) : {a_la_carte}")
    L.append(f"- syndicats dont des communes viennent d'un EPCI ou d'un syndicat membre : "
             f"{sum(1 for e in syndicats.values() if e.get('communes_par_groupements_membres'))}")
    L.append(f"- membres de syndicats non résolus en commune (personnes morales, départements, SIREN disparus) : {perdus_total}")
    L.append(f"- domaines dans la table : {len(domaines)} (" + ", ".join(f"{k} {v}" for k, v in origines.most_common()) + ")")
    L.append("- domaines écartés par la garde : " + (", ".join(f"{k} {v}" for k, v in exclus.most_common()) or "aucun"))
    L.append(f"- corrections de fiches : {len(fiches_correction)} (antenne hors du département du SIREN : {corr_a} ; "
             f"domaine d'un autre gestionnaire : {corr_b})")
    L.append("")
    L.append("## Syndicats retenus (vérification à la main avant tout droit, décision T4)")
    for s_, e in list(syndicats.items())[:150]:
        L.append(f"- {s_} {e['libelle']} ({e['nature']}) : {len(e['communes'])} communes"
                 + (f" dont {e['communes_par_groupements_membres']} par un groupement membre" if e.get("communes_par_groupements_membres") else "")
                 + f" ; {', '.join(e['competences'])} → {', '.join(e['couches'])}" + (" ; À LA CARTE" if e.get("a_la_carte") else ""))
    if len(syndicats) > 150:
        L.append(f"- … et {len(syndicats) - 150} autres")
    energie = [f"{s_} {g['nom']}" for s_, g in sorted(G.items()) if g["nature"] in NATURES_SYNDICATS and s_ not in syndicats
               and re.search(r"nergie|lectri", g["nom"], re.I) and (not deps_syndicats or g["dep"] in deps_syndicats)]
    L.append(f"- syndicats d'énergie SANS compétence utile dans BANATIC (non retenus) : {len(energie)}"
             + (" : " + " ; ".join(energie[:30]) if energie else ""))
    L.append("")
    L.append("## Correspondance compétence BANATIC → couches (prudente : seule la valeur « OUI » compte)")
    for debut, court, cs in COMPETENCES:
        L.append(f"- {debut} → {', '.join(cs)}")
    L.append("")
    L.append("## Contrôles")
    L.append(f"- erreurs bloquantes : {len(erreurs)}")
    for e in erreurs[:50]:
        L.append(f"  - {e}")
    L.append(f"- export BANATIC lu : zone « {zone} »" + ("" if zone == "France" else " (syndicats et contrôle croisé des EPCI limités à cette zone)"))
    L.append(f"- EPCI de l'API Géo absents de l'export BANATIC : {len(absents_banatic)}" + (" (attendu hors de la zone lue)" if zone != "France" else (" : " + ", ".join(absents_banatic[:10]) if absents_banatic else "")))
    L.append(f"- EPCI dont les communes diffèrent entre l'API Géo (retenue) et BANATIC : {len(ecarts_epci)}")
    for s, nom, ng, nb, moins, plus in ecarts_epci[:30]:
        L.append(f"  - {s} {nom} : API Géo {ng}, BANATIC {nb} ; seulement API Géo {moins} ; seulement BANATIC {plus}")
    L.append("")
    L.append("## Domaines tenus à la main")
    L += verif_main
    L.append("")
    L.append("## Cas douteux")
    for x in douteux[:40]:
        L.append(f"- {x}")
    L.append(f"- communes sans EPCI (îles mono-communales, Paris…) : {len(sans_epci)} : " + ", ".join(sans_epci[:20]))
    L.append(f"- syndicats sans commune résolue (non mis dans la table) : {len(vides)}")
    for x in vides[:20]:
        L.append(f"  - {x}")
    L.append(f"- domaines de mutualisation laissés à l'Annuaire (il les rattache déjà au même gestionnaire et à "
             f"d'autres, le site les traite en « à vérifier ») : {len(laisses)}")
    L.append(f"- domaines en conflit, écartés : {len(conflits)}")
    for x in conflits[:80]:
        L.append(f"  - {x}")
    L += [""] + (["## Listes d'exclusion"] + R if R else [])
    with open(chemin_rapport, "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")
    print("\n".join(L[:30]), file=sys.stderr)
    if erreurs:
        sys.exit(f"{len(erreurs)} erreurs bloquantes : voir {chemin_rapport}")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--brut", required=True)
    p.add_argument("--sortie", required=True)
    p.add_argument("--rapport", required=True)
    p.add_argument("--telecharger", action="store_true")
    p.add_argument("--site")
    p.add_argument("--syndicats-departements")
    p.add_argument("--menage", action="store_true")
    p.add_argument("--banatic-zone", default="France",
                   help="export BANATIC prégénéré : France (défaut, 80 Mo compressé, 1,5 Go de XML) ou code de région INSEE (93 = PACA)")
    a = p.parse_args()
    if a.telecharger:
        tout_telecharger(a.brut, a.banatic_zone)
    deps = set(x.strip() for x in a.syndicats_departements.split(",")) if a.syndicats_departements else None
    construire(a.brut, a.sortie, a.rapport, a.site, deps, a.menage)


if __name__ == "__main__":
    main()
