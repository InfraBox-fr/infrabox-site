// Les objets d'un thème, en clair : ce que dit la bulle d'un objet, le fichier pour Google Earth, et ce que l'inventaire
// InfraCarto ajoute aux données publiques. Aucun appel réseau, aucun accès à la page (essais : outils/essais-themes.mjs).
//
// La bulle se lit en français courant : elle part des étiquettes d'origine (OSM_TAGS), traduit celles qu'un agent peut
// utiliser et tait les autres. Une valeur inconnue du dictionnaire ne s'affiche pas : mieux vaut une ligne en moins qu'un
// mot de technicien. Les noms de colonnes des fichiers, eux, ne changent pas.
(function (racine) {
    "use strict";
    const echapper = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
    const lienWeb = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || "")) ? String(u) : null);
    const nombre = n => Number(n).toLocaleString("fr-FR");

    // ---------- Lire une valeur ----------
    const texte = v => { const s = String(v ?? "").trim(); return !s || s === "Non renseigné" ? null : s.length > 90 ? s.slice(0, 88) + "…" : s; };
    const dit = dico => v => [...new Set(String(v ?? "").split(";").map(x => dico[x.trim()]).filter(Boolean))].join(", ") || null;
    const ouiNon = dit({ yes: "oui", no: "non" });
    const mesure = unite => v => { const m = /^\s*(\d+(?:[.,]\d+)?)\s*([a-z]*)\s*$/i.exec(String(v ?? "")); return m && (!m[2] || m[2].toLowerCase() === unite) ? `${m[1].replace(".", ",")} ${unite}` : null; };
    const jour = v => {
        let s = String(v ?? "").trim(), m;
        if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s)) || (m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s))) s = `${m[1]}-${m[2]}-${m[3]}`;
        else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) s = `${m[3]}-${m[2]}-${m[1]}`;
        else return /^\d{4}$/.test(s) ? s : null;
        const d = new Date(`${s}T12:00:00Z`);
        return isNaN(d) ? null : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/^1 /, "1er ");
    };
    // « Mo-Fr 08:00-18:00; PH off » → « lundi à vendredi 8 h à 18 h ; jours fériés fermé ». Une syntaxe que l'on ne sait pas dire en entier est tue.
    const JOURS = { Mo: "lundi", Tu: "mardi", We: "mercredi", Th: "jeudi", Fr: "vendredi", Sa: "samedi", Su: "dimanche", PH: "jours fériés" };
    const horaires = v => {
        const s = String(v ?? "").trim();
        if (!s) return null;
        if (/^(Mo-Su )?(24\/7|00:00-24:00)$/.test(s)) return "24 h sur 24, 7 jours sur 7";
        if (!/^[\w\s:;,\-]+$/.test(s) || !/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b|^\d{2}:\d{2}-/.test(s)) return texte(s);   // écrit à la main, en français
        const dit = s.replace(/(\d{2}):(\d{2})/g, (x, h, m) => `${+h} h${m === "00" ? "" : ` ${m}`}`).replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, j => JOURS[j]).replace(/\boff\b/g, "fermé").replace(/\s*-\s*/g, " à ").replace(/\s*,\s*/g, ", ").replace(/\s*;\s*/g, " ; ");
        return /\b[A-Z][a-z]{1,2}\b/.test(dit) || dit === "lundi à dimanche fermé" ? null : dit;
    };
    const essence = v => { const s = texte(String(v ?? "").replace(/^\s*[a-z]{2}\s*:\s*/, "")); return s && s[0].toUpperCase() + s.slice(1); };   // « fr:Micocoulier » → « Micocoulier »
    const cap = v => { const s = String(v ?? "").trim(), n = { N: "nord", NE: "nord-est", E: "est", SE: "sud-est", S: "sud", SW: "sud-ouest", SO: "sud-ouest", W: "ouest", O: "ouest", NW: "nord-ouest", NO: "nord-ouest" }[s]; return n || (/^\d{1,3}$/.test(s) && +s <= 360 ? `${+s}°` : null); };

    const MATIERES = { concrete: "béton", wood: "bois", metal: "métal", steel: "acier", iron: "fer", cast_iron: "fonte", stone: "pierre", plastic: "plastique", brick: "brique", masonry: "maçonnerie", granite: "granit", aluminium: "aluminium", composite: "composite", glass: "verre", "reinforced_concrete": "béton armé", "prestressed_concrete": "béton précontraint" };
    const SOLS = { asphalt: "enrobé", concrete: "béton", paving_stones: "pavés ou dalles", sett: "pavés", cobblestone: "pavés", unhewn_cobblestone: "pavés", compacted: "grave compactée", gravel: "gravier", fine_gravel: "gravillon", wood: "bois", metal: "métal", ground: "terre", unpaved: "non revêtu", paved: "revêtu", grass: "herbe" };
    const VOIES = { motorway: "autoroute", motorway_link: "bretelle d'autoroute", trunk: "voie rapide", trunk_link: "bretelle de voie rapide", primary: "route principale", primary_link: "bretelle", secondary: "route secondaire", secondary_link: "bretelle", tertiary: "route locale", tertiary_link: "bretelle", unclassified: "petite route", residential: "rue", living_street: "zone de rencontre", service: "voie de desserte", track: "chemin d'exploitation", footway: "allée piétonne", path: "sentier", cycleway: "voie cyclable", steps: "escalier", pedestrian: "rue piétonne", bridleway: "chemin cavalier", construction: "voie en travaux" };
    const RAILS = { rail: "voie ferrée", tram: "tramway", light_rail: "métro léger", subway: "métro", narrow_gauge: "voie étroite", disused: "voie ferrée hors service", abandoned: "ancienne voie ferrée", preserved: "chemin de fer touristique" };
    const COULEURS = { red: "rouge", blue: "bleu", yellow: "jaune", green: "vert", white: "blanc", black: "noir", grey: "gris", gray: "gris", orange: "orange", brown: "marron", silver: "gris métal" };
    const DECHETS = { trash: "ordures", waste: "ordures", household: "ordures ménagères", recycling: "tri", glass: "verre", glass_bottles: "bouteilles en verre", paper: "papier", cardboard: "carton", cartons: "briques alimentaires", beverage_cartons: "briques alimentaires", cans: "canettes", plastic: "plastique", plastic_bottles: "bouteilles en plastique", pet_drink_bottles: "bouteilles en plastique", plastic_packaging: "emballages en plastique", scrap_metal: "ferraille", clothes: "vêtements", shoes: "chaussures", batteries: "piles", green_waste: "déchets verts", compost: "compost", food_waste: "déchets alimentaires", organic: "déchets alimentaires", alimentaire: "déchets alimentaires", composte: "compost", dog_excrement: "déjections canines", cigarettes: "mégots", low_energy_bulbs: "ampoules", electrical_appliances: "appareils électriques", small_appliances: "petits appareils", wood: "bois" };

    // Une ligne : [étiquettes lues, la première remplie gagne ; mot affiché ; lecture]
    const NOM = [["name"], "Nom", texte], GESTIONNAIRE = [["operator"], "Gestionnaire", v => (/^(public|private|yes|no)$/i.test(v) ? null : texte(v))], VU = [["check_date", "survey:date"], "Vu sur place le", jour], POSE = [["start_date"], "Mis en service", jour];
    const LIGNES = {
        candelabres: [
            [["lamp_mount", "support"], "Fixation", dit({ pole: "sur mât", bent_mast: "mât à crosse", straight_mast: "mât droit", wall: "en façade", wall_mounted: "en façade", building: "en façade", suspended: "suspendu", ceiling: "au plafond", power_pole: "poteau électrique", utility_pole: "poteau", ground: "au sol", bollard: "borne" })],
            [["light:method", "lamp_type"], "Lampe", dit({ LED: "LED", led: "LED", sodium: "sodium", high_pressure_sodium: "sodium haute pression", low_pressure_sodium: "sodium basse pression", metal_halide: "iodures métalliques", "metal-halide": "iodures métalliques", mercury: "vapeur de mercure", fluorescent: "fluorescente", halogen: "halogène", incandescent: "à incandescence", discharge: "à décharge", electric: "électrique", gas: "gaz" })],
            [["light_source"], "Source lumineuse", dit({ lantern: "lanterne", floodlight: "projecteur", spotlight: "projecteur", bulb: "ampoule", luminous_bollard: "borne lumineuse", in_ground: "encastrée au sol", flood_light: "projecteur" })],
            [["height"], "Hauteur", mesure("m")], [["lamp_power"], "Puissance", mesure("w")], [["ref"], "Numéro", texte], GESTIONNAIRE, POSE, VU],
        arbres: [
            NOM, [["species:fr", "genus:fr", "taxon:fr"], "Essence", essence], [["species", "taxon", "genus"], "Nom botanique", essence],
            [["leaf_type"], "Feuillage", dit({ broadleaved: "feuillu", needleleaved: "conifère", mixed: "feuillus et conifères", leafless: "sans feuilles" })], [["leaf_cycle"], "En hiver", dit({ evergreen: "garde ses feuilles", deciduous: "perd ses feuilles", semi_evergreen: "garde une partie de ses feuilles", semi_deciduous: "perd une partie de ses feuilles", mixed: "mélange" })],
            [["height"], "Hauteur", mesure("m")], [["circumference"], "Tour du tronc", mesure("m")], [["diameter_crown"], "Largeur de la couronne", mesure("m")],
            [["denotation"], "Emplacement", dit({ street: "le long d'une rue", avenue: "alignement", park: "parc", garden: "jardin", urban: "en ville", agricultural: "terrain agricole", landmark: "arbre repère", natural_monument: "arbre remarquable", cluster: "bosquet" })],
            [["start_date"], "Planté en", jour], GESTIONNAIRE, VU],
        poubelles_bancs: [
            NOM, [["material"], "Matière", dit(MATIERES)], [["backrest"], "Dossier", ouiNon], [["seats"], "Places", v => (/^\d{1,2}$/.test(v) ? v : null)], [["covered"], "Couvert", ouiNon],
            [["recycling_type"], "Point de tri", dit({ container: "conteneur", centre: "déchèterie" })], [["location"], "Pose", dit({ underground: "enterré", overground: "hors sol" })], [["waste"], "Reçoit", dit(DECHETS)], [["ref"], "Numéro", texte], GESTIONNAIRE, POSE, VU],
        ponts: [
            [["name", "bridge:name"], "Nom", texte], [["ref"], "Numéro de la voie", texte], [["highway"], "Voie portée", dit(VOIES)], [["railway"], "Voie portée", dit(RAILS)],
            [["bridge:structure"], "Structure", dit({ beam: "poutres", arch: "arc", suspension: "suspendu", "cable-stayed": "haubané", truss: "treillis", floating: "flottant", "simple-suspension": "suspendu", humpback: "dos d'âne" })], [["bridge"], "Forme", dit({ viaduct: "viaduc", boardwalk: "passerelle en bois", movable: "pont mobile", aqueduct: "aqueduc", covered: "pont couvert", cantilever: "en porte-à-faux", low_water_crossing: "passage submersible" })],
            [["surface"], "Revêtement", dit(SOLS)], [["maxheight"], "Hauteur limitée à", mesure("m")], [["maxweight"], "Poids limité à", mesure("t")], [["maxspeed"], "Vitesse limitée à", v => (/^\d+$/.test(v) ? `${v} km/h` : null)], GESTIONNAIRE, [["start_date"], "Construit en", jour], VU],
        panneaux: [
            [["name"], "Inscription", texte],
            [["traffic_sign"], "Panneau", v => dit({ city_limit: "entrée ou sortie d'agglomération", maxspeed: "limitation de vitesse", stop: "stop", give_way: "cédez le passage", hazard: "danger", overtaking: "interdiction de dépasser", maxheight: "hauteur limitée", maxweight: "poids limité", maxwidth: "largeur limitée", no_entry: "sens interdit", sens_interdit: "sens interdit", variable_message: "message variable", zone: "zone", parking: "stationnement", pedestrian_crossing: "passage piéton" })(v) || (/^FR:[A-Z][\w,.;:\[\] -]*$/.test(v) ? `code ${v.replace(/FR:/g, "")}` : null)],
            [["maxspeed"], "Vitesse", v => (/^\d+$/.test(v) ? `${v} km/h` : null)], [["direction"], "Tourné vers", cap], [["distance", "pk"], "Point de repère", texte], [["ref"], "Numéro", texte], GESTIONNAIRE, VU],
        bouches_incendie: [
            [["ref"], "Numéro", texte], [["fire_hydrant:diameter"], "Diamètre", mesure("mm")], [["fire_hydrant:pressure"], "Pression", mesure("bar")], [["fire_hydrant:position"], "Emplacement", dit({ sidewalk: "trottoir", lane: "chaussée", street: "chaussée", green: "espace vert", parking_lot: "parking", underground: "enterré" })],
            [["couplings"], "Raccords", v => (/^\d$/.test(v) ? v : null)], [["water_source"], "Alimentation", dit({ main: "réseau d'eau", water_tank: "citerne", pond: "bassin", stream: "ruisseau", river: "rivière", groundwater: "nappe", swimming_pool: "piscine", cistern: "citerne" })], [["water_tank:volume", "water_volume"], "Volume", v => (/^\d+$/.test(v) ? `${nombre(v)} (unité non précisée)` : null)],
            [["colour"], "Couleur", dit(COULEURS)], GESTIONNAIRE, VU],
        grilles_avaloirs: [
            NOM, [["waterway"], "Écoulement", dit({ ditch: "fossé", drain: "drain ou caniveau", stream: "ruisseau", canal: "canal", river: "rivière" })], [["tunnel"], "Passage couvert", dit({ culvert: "buse sous une voie", yes: "souterrain" })], [["intermittent"], "En eau", dit({ yes: "par moments", no: "toute l'année" })],
            [["manhole", "utility", "substance"], "Réseau", dit({ drain: "eaux pluviales", stormwater: "eaux pluviales", rainwater: "eaux pluviales", sewer: "assainissement", sewerage: "assainissement", sewage: "eaux usées", water: "eau potable", telecom: "télécoms", telecoms: "télécoms", communication: "télécoms", gas: "gaz", electricity: "électricité", power: "électricité", heating: "chauffage urbain" })],
            [["material"], "Matière", dit(MATIERES)], [["diameter"], "Diamètre", mesure("mm")], [["width"], "Largeur", mesure("m")], [["ref"], "Numéro", texte], GESTIONNAIRE, VU],
        signalisation_horizontale: [
            [["crossing"], "Traversée", dit({ uncontrolled: "sans feu", marked: "marquée", zebra: "marquée, sans feu", traffic_signals: "avec feu", unmarked: "sans marquage" })], [["crossing:markings"], "Marquage au sol", dit({ yes: "oui", no: "non", zebra: "bandes blanches", dashes: "tirets", dots: "points", surface: "revêtement différent", lines: "lignes", "zebra:paired": "bandes blanches" })],
            [["tactile_paving"], "Bandes d'éveil", dit({ yes: "oui", no: "non", incorrect: "mal posées", partial: "en partie" })], [["kerb"], "Bordure", dit({ lowered: "abaissée", flush: "à niveau", raised: "haute", rolled: "arrondie" })], [["crossing:island"], "Îlot au milieu", ouiNon], [["wheelchair"], "En fauteuil roulant", dit({ yes: "accessible", no: "non accessible", limited: "accès difficile" })],
            [["lit"], "Éclairé", ouiNon], [["surface"], "Revêtement", dit(SOLS)], VU],
    };
    /** Ce qu'un bénévole a noté, ligne par ligne ; « Reçoit » réunit les étiquettes « recycling:… » d'un point de tri. */
    function lignesOsm(key, tags) {
        const t = { ...tags }, tri = Object.keys(t).filter(k => /^recycling:/.test(k) && t[k] === "yes").map(k => k.slice(10));
        if (tri.length) t.waste = tri.join(";");
        const l = [];
        for (const [cles, mot, lire] of LIGNES[key] || []) {
            const k = cles.find(c => t[c] !== undefined && lire(t[c]) !== null);
            if (k && !l.some(x => x[0] === mot)) l.push([mot, lire(t[k])]);
        }
        const latin = l.findIndex(x => x[0] === "Nom botanique");   // « fr:Micocoulier » rangé dans « species » : c'est l'essence, pas du latin
        if (latin >= 0 && !l.some(x => x[0] === "Essence") && (/^\s*fr\s*:/.test(t.species || t.taxon || t.genus || "") || !/^[A-Z][a-z]+( |$)/.test(t.species || t.taxon || t.genus || ""))) l[latin][0] = "Essence";
        return l;
    }

    // Servitudes d'utilité publique : les catégories de la nomenclature nationale qu'une commune rencontre
    const SERVITUDES = { A1: "Bois et forêts soumis au régime forestier", A4: "Passage le long des cours d'eau non domaniaux", A5: "Canalisations d'eau et d'assainissement", A7: "Forêts de protection", A9: "Zone agricole protégée", AC1: "Monument historique", AC2: "Site inscrit ou classé", AC3: "Réserve naturelle", AC4: "Site patrimonial remarquable", AS1: "Captage d'eau potable", EL2: "Zone submersible", EL3: "Halage et marchepied", EL5: "Visibilité sur les voies publiques", EL7: "Alignement des voies publiques", EL9: "Passage des piétons sur le littoral", EL11: "Route express ou déviation : accès interdit", I1: "Canalisations de transport : maîtrise de l'urbanisation", I3: "Canalisation de gaz", I4: "Ligne électrique", I6: "Mines et carrières", INT1: "Voisinage d'un cimetière", PM1: "Plan de prévention des risques naturels", PM2: "Installation classée : terrains concernés", PM3: "Plan de prévention des risques technologiques", PT1: "Télécommunications : protection contre les perturbations", PT2: "Télécommunications : protection contre les obstacles", PT3: "Câbles de télécommunication", T1: "Voie ferrée", T4: "Aérodrome : balisage", T5: "Aérodrome : dégagement", T7: "Navigation aérienne : installations hautes, hors aérodrome" };
    const ZONES = [[/^AU/i, "à urbaniser"], [/^U/i, "urbaine"], [/^A/i, "agricole"], [/^N/i, "naturelle et forestière"]];
    const vrai = v => v === true || /^(t|true|oui|1)$/i.test(String(v ?? "")), faux = v => v === false || /^(f|false|non|0)$/i.test(String(v ?? ""));
    const propre = v => texte(String(v ?? "").replace(/[{}"]/g, "").replace(/,(?=\S)/g, ", "));

    /** La fiche d'un objet public : { titre, lignes: [[mot, valeur]], notes: [], liens: [[adresse, texte]] }, sans une majuscule de colonne. */
    function fiche(key, p) {
        const f = { titre: "", lignes: [], notes: [], liens: [] }, ligne = (mot, v) => { if (v) f.lignes.push([mot, v]); }, lien = (u, t) => { if (lienWeb(u)) f.liens.push([lienWeb(u), t]); };
        if (key === "plans_risques") {
            const c = p.CATEGORIE_RISQUE, plan = { PPRT: "Plan de prévention des risques technologiques", PPRI: "Plan de prévention des risques d'inondation", AUTRE_RISQUE: "Autre risque ou plan recensé" }[c];
            f.titre = plan || { "PPRT / ICPE": "Installation classée", ZONAGE_PPRN: "Zone d'un plan de prévention des risques naturels", ZONAGE_PPRT: "Zone d'un plan de prévention des risques technologiques", CAVITE: "Cavité souterraine", MOUVEMENT_TERRAIN: "Mouvement de terrain" }[c] || "Risque recensé";
            if (texte(p.NOM_PROCEDURE) && p.NOM_PROCEDURE !== p.TYPE_ALEA) ligne(c === "PPRT / ICPE" ? "Établissement" : c === "MOUVEMENT_TERRAIN" ? "Lieu" : "Nom", texte(p.NOM_PROCEDURE));
            if (c === "PPRT / ICPE") { if (!/^Installation Classée/.test(p.TYPE_ALEA || "")) ligne("Régime", texte(p.TYPE_ALEA)); ligne("Activité", texte(p.ETAT_PROCEDURE)); }
            else if (c === "CAVITE" || c === "MOUVEMENT_TERRAIN") { ligne("Nature", texte(p.TYPE)); ligne("Date", jour(p.DATE)); ligne("Numéro", texte(p.IDENTIFIANT)); }
            else if (plan) { ligne("État", texte(p.ETAT_PROCEDURE)); ligne("Approuvé le", jour(p.DATE_APPROBATION)); f.notes.push("Posé au centre de la commune : il concerne un territoire, pas ce point."); lien(p.LIEN_DOCUMENT, /rapport2\?/.test(p.LIEN_DOCUMENT || "") ? "Voir le rapport Géorisques de la commune" : "Ouvrir le document"); }
        } else if (key === "urbanisme") {
            const c = String(p.COUCHE_GPU || "");
            if (c === "Zone PLU") { const t = ZONES.find(([re]) => re.test(p.TYPE_ZONE || "")); f.titre = `Zone ${texte(p.LIBELLE) || texte(p.TYPE_ZONE) || "du plan local d'urbanisme"}`; ligne("Zone", t && t[1]); ligne("Précision", texte(p.LIBELLE_LONG)); ligne("Validée le", jour(p.DATE_VALIDATION)); lien(p.URL_REGLEMENT, "Ouvrir le règlement"); }
            else if (c === "Secteur carte communale") { f.titre = `Secteur ${texte(p.LIBELLE) || "de la carte communale"}`; ligne("Secteur", { ZC: "constructible", ZCA: "constructible, réservé aux activités", ZNC: "non constructible" }[String(p.TYPE_SECTEUR || "").toUpperCase()]); ligne("Précision", texte(p.LIBELLE_LONG)); }
            else if (c.startsWith("Servitude")) { const s = SERVITUDES[p.CATEGORIE_SUP]; f.titre = `Servitude : ${s ? s[0].toLowerCase() + s.slice(1) : "autre"}`; ligne("Nom", /^\S*_\S*$/.test(p.NOM_SERVITUDE || "") ? null : texte(p.NOM_SERVITUDE)); ligne("Catégorie", texte(p.CATEGORIE_SUP)); }
            else { f.titre = c.startsWith("Prescription") ? "Prescription du plan d'urbanisme" : "Information du plan d'urbanisme"; ligne("Objet", texte(p.LIBELLE)); lien(p.URL_DOCUMENT, "Ouvrir le document"); }
        } else if (key === "defibrillateurs") {
            f.titre = "Défibrillateur";
            ligne("Nom", texte(p.NOM)); ligne("Adresse", texte(p.ADRESSE)); ligne("Emplacement", vrai(p.DAE_MOBILE) ? "mobile" : /ext/i.test(p.ACCES || "") ? "à l'extérieur" : /int/i.test(p.ACCES || "") ? "à l'intérieur" : null); ligne("Étage", texte(p.ETAGE)); ligne("Où exactement", propre(p.COMPLEMENT_ACCES));
            ligne("Accès libre", vrai(p.ACCES_LIBRE) ? "oui" : faux(p.ACCES_LIBRE) ? "non" : null); ligne("Horaires", horaires(p.DISPONIBILITE)); ligne("État", texte(p.ETAT_FONCTIONNEMENT)); ligne("Dernière maintenance", jour(p.DERNIERE_MAINTENANCE)); ligne("Exploitant", texte(p.EXPLOITANT));
            if (p.MAINTENANCE_A_VERIFIER) f.notes.push(p.MOIS_DEPUIS_MAINTENANCE == null ? "Date de maintenance inconnue : à vérifier." : "Maintenance de plus de deux ans : à vérifier.");
        } else {
            f.titre = p.SOUS_OBJET || "Objet"; f.lignes = lignesOsm(key, p.OSM_TAGS || {});
            if (!f.lignes.length) f.notes.push("Aucun détail noté pour cet objet.");
            lien(p.URL_OSM, "Voir ou corriger sur OpenStreetMap");
        }
        return f;
    }
    /** Une fiche en HTML : tout est échappé, les données viennent du monde entier. */
    const bulle = f => `<strong>${echapper(f.titre)}</strong>${f.lignes.length ? `<table class="rb-bulle"><tbody>${f.lignes.map(([m, v]) => `<tr><td>${echapper(m)}</td><td>${echapper(v)}</td></tr>`).join("")}</tbody></table>` : ""}`
        + f.notes.map(n => `<p class="rb-bulle">${echapper(n)}</p>`).join("") + f.liens.map(([u, t]) => `<p class="rb-bulle"><a href="${echapper(u)}" target="_blank" rel="noopener">${echapper(t)}</a></p>`).join("");

    // ---------- Les types d'un objet ----------
    // Un objet peut répondre à deux types (une buse sur un fossé) : on relit les sélecteurs de chaque type, ceux du fichier de la
    // commune et d'Overpass, au lieu de s'arrêter au premier.
    const GENRES = { node: ["node"], way: ["way"], relation: ["relation"], nwr: ["node", "way", "relation"] }, regles = {};
    function regle(selecteur) {
        if (regles[selecteur]) return regles[selecteur];
        const m = /^(node|way|relation|nwr)((?:\[[^\]]+\])+)$/.exec(selecteur);
        if (!m) throw new Error(`Sélecteur illisible : ${selecteur}`);
        const tests = [...m[2].matchAll(/\["([^"]+)"(?:(=|!=|~|!~)"([^"]*)")?\]/g)].map(([, k, op, v]) => {
            const re = op && op.endsWith("~") ? new RegExp(v) : null;
            return t => { const x = t[k]; return !op ? x !== undefined : op === "=" ? x === v : op === "!=" ? x !== v : op === "~" ? x !== undefined && re.test(x) : x === undefined || !re.test(x); };
        });
        return (regles[selecteur] = (type, t) => GENRES[m[1]].includes(type) && tests.every(f => f(t)));
    }
    const typesDe = (subs, type, tags) => subs.filter(s => s.selectors.some(x => regle(x)(type, tags || {}))).map(s => s.id);

    // ---------- Ce que l'inventaire InfraCarto ajoute ----------
    // Un objet de l'inventaire est « ajouté » si aucun objet public du même genre n'est à moins de « metres ». Les distances ont été
    // mesurées à Pertuis le 30/12/2026, entre chaque objet de l'inventaire et l'objet public le plus proche :
    //  - arbres, 8 m : l'inventaire donne le haut de la couronne, la carte publique le pied du tronc (couronnes de 2 à 7 m de rayon).
    //    Plus loin que 8 m, on tombe sur l'arbre d'à côté : deux arbres voisins sont à 7 ou 9 m l'un de l'autre ;
    //  - candélabres, 15 m : leur place vient des photos de rue, à plusieurs mètres près. Dans une rue, deux candélabres sont à 25 m ;
    //  - passages piétons, 8 m : deux passages d'un même carrefour sont rarement à moins de 8 m ; au-delà, on confondrait les deux ;
    //  - panneaux, 15 m : le point public est souvent posé sur l'axe de la rue, à la ligne d'arrêt, et non au pied du panneau.
    // « connu » dit quels objets publics comptent ; un seuil plus court ajouterait des doublons, un plus long en cacherait de vrais.
    const AJOUTS = {
        arbres: { fichier: "arbres", metres: 8, nom: "arbres", sans: "arbre connu", connu: types => types.includes("arbre") || types.includes("alignement") },
        candelabres: { fichier: "candelabres", metres: 15, nom: "candélabres", sans: "candélabre connu", connu: () => true },
        signalisation_horizontale: { fichier: "passages-pietons", metres: 8, nom: "passages piétons", sans: "passage connu", connu: types => types.includes("pieton") },
        panneaux: { fichier: "panneaux", metres: 15, nom: "panneaux", sans: "panneau connu", connu: (types, code) => types.includes("panneau") || (types.includes("stop") && code === "AB4") || (types.includes("cedez") && /^AB3/.test(code || "")) }
    };
    const phraseAjout = def => `${def.nom} sans ${def.sans} à moins de ${def.metres}\u00a0m`;

    /** Les objets de l'inventaire sans objet public proche. « publics » : éléments au format d'Overpass, avec leurs « types ». */
    function ajoutes(inventaire, publics, def) {
        const code = inventaire.champs.indexOf("code"), lat0 = inventaire.objets.length ? inventaire.objets[0][1] / 1e6 : 0, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 111132, pas = def.metres, cases = new Map();
        const ranger = s => { for (let i = Math.floor(Math.min(s[0], s[2]) / pas); i <= Math.floor(Math.max(s[0], s[2]) / pas); i++) for (let j = Math.floor(Math.min(s[1], s[3]) / pas); j <= Math.floor(Math.max(s[1], s[3]) / pas); j++) { const c = `${i},${j}`; if (cases.has(c)) cases.get(c).push(s); else cases.set(c, [s]); } };
        const tous = code < 0 ? [null] : [...new Set(inventaire.objets.map(o => o[code]))];
        for (const el of publics) {
            if (!tous.some(c => def.connu(el.types, c))) continue;
            const lignes = el.type === "node" ? [[el]] : el.geometry ? [el.geometry] : (el.members || []).map(m => m.geometry || []);   // une emprise seule (un bois) n'a pas de tracé
            for (const l of lignes) { const p = l.filter(Boolean).map(q => [q.lon * kx, q.lat * ky]); p.forEach((q, i) => { if (i || p.length === 1) { const a = p[Math.max(0, i - 1)]; ranger([a[0], a[1], q[0], q[1], el.types]); } }); }
        }
        const loin = (x, y, [ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0; return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
        return inventaire.objets.filter(o => {
            const x = o[0] / 1e6 * kx, y = o[1] / 1e6 * ky, i = Math.floor(x / pas), j = Math.floor(y / pas);
            for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const s of cases.get(`${a},${b}`) || []) if (def.connu(s[4], code < 0 ? null : o[code]) && loin(x, y, s) <= def.metres) return false;
            return true;
        });
    }
    /** La fiche d'un objet de l'inventaire InfraCarto. */
    function ficheInventaire(inventaire, o) {
        const v = Object.fromEntries(inventaire.champs.map((c, i) => [c, o[i]])), f = { titre: { arbres: "Arbre", candelabres: "Candélabre", "passages-pietons": "Passage piéton", panneaux: "Panneau" }[inventaire.theme] || "Objet", lignes: [], notes: [], liens: [] };
        if (v.code) { f.titre = `Panneau ${v.code}`; f.lignes.push(["Panneau", inventaire.libelles[v.code] || v.code]); }
        if (v.hauteur_m) f.lignes.push(["Hauteur", `environ ${Math.round(v.hauteur_m)} m`]);
        if (v.terrain >= 0) f.lignes.push(["Terrain (présumé)", inventaire.terrains[v.terrain]]);
        if (v.voie >= 0) f.lignes.push(["Voie la plus proche", inventaire.voies[v.voie]]);
        if (v.longueur_m) f.lignes.push(["Longueur", `environ ${Math.round(v.longueur_m)} m`]);
        if (inventaire.vol) { const [a, b] = inventaire.vol.split(" au ").map(jour); f.lignes.push(b ? ["Vu", `entre le ${a} et le ${b}`] : ["Vu le", a]); }
        f.notes.push("Repéré automatiquement par InfraCarto : à vérifier sur place.");
        if (v.photo) { const [id, cap] = v.photo.split("/"); f.liens.push([`https://api.panoramax.xyz/#focus=pic&pic=${id}${cap ? `&xyz=${cap}/0.0/60` : ""}`, "Voir la photo de rue"]); }
        return f;
    }

    // ---------- Le fichier pour Google Earth ----------
    // Mêmes objets, mêmes colonnes et mêmes valeurs que le CSV : « table » vient de la même fonction de la page.
    const couleurKml = (hex, alpha) => alpha + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);
    const suite = l => l.map(c => `${c[0]},${c[1]}`).join(" ");
    function geometrie(g) {
        const poly = c => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${suite(c[0])}</coordinates></LinearRing></outerBoundaryIs>${c.slice(1).map(t => `<innerBoundaryIs><LinearRing><coordinates>${suite(t)}</coordinates></LinearRing></innerBoundaryIs>`).join("")}</Polygon>`;
        const trait = c => `<LineString><tessellate>1</tessellate><coordinates>${suite(c)}</coordinates></LineString>`, point = c => `<Point><coordinates>${c[0]},${c[1]}</coordinates></Point>`, multi = (l, f) => `<MultiGeometry>${l.map(f).join("")}</MultiGeometry>`;
        if (!g) return "";
        return { Point: () => point(g.coordinates), LineString: () => trait(g.coordinates), Polygon: () => poly(g.coordinates), MultiPoint: () => multi(g.coordinates, point), MultiLineString: () => multi(g.coordinates, trait), MultiPolygon: () => multi(g.coordinates, poly),
            GeometryCollection: () => `<MultiGeometry>${(g.geometries || []).map(geometrie).join("")}</MultiGeometry>` }[g.type]?.() || "";
    }
    /** { titre, mentions: [], table: { colonnes, lignes: [{ f, valeurs }] }, key, couleur: f => "#…" } → texte KML, un dossier par type d'objet. */
    function kml({ titre, mentions, table, key, couleur }) {
        const styles = new Map(), dossiers = new Map();
        for (const { f, valeurs } of table.lignes) {
            const p = f.properties || {}, x = fiche(key, p), c = couleur(p), nom = p.SOUS_OBJET || x.titre;
            styles.set(c, `c${c.slice(1)}`);
            if (!dossiers.has(nom)) dossiers.set(nom, []);
            const detail = x.lignes.map(([m, v]) => `${echapper(m)} : ${echapper(v)}`).concat(x.notes.map(echapper), x.liens.map(([u, t]) => `<a href="${echapper(u)}">${echapper(t)}</a>`)).join("<br>");
            const propre = (x.lignes.find(([m]) => ["Nom", "Numéro", "Inscription", "Établissement", "Essence"].includes(m)) || [])[1];
            dossiers.get(nom).push(`<Placemark><name>${echapper(propre ? `${x.titre} : ${propre}` : x.titre)}</name><Snippet maxLines="0"></Snippet><description>${echapper(`<b>${echapper(x.titre)}</b>${detail ? `<br>${detail}` : ""}`)}</description><styleUrl>#${styles.get(c)}</styleUrl><ExtendedData>`
                + table.colonnes.map((k, i) => (valeurs[i] === "" ? "" : `<Data name="${echapper(k)}"><value>${echapper(valeurs[i])}</value></Data>`)).join("") + `</ExtendedData>${geometrie(f.geometry)}</Placemark>`);
        }
        return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${echapper(titre)}</name><open>1</open><Snippet maxLines="0"></Snippet><description>${echapper(mentions.map(echapper).join("<br>"))}</description>`
            + [...styles].map(([c, id]) => `<Style id="${id}"><IconStyle><color>${couleurKml(c, "ff")}</color><scale>0.7</scale><Icon><href>https://maps.google.com/mapfiles/kml/shapes/shaded_dot.png</href></Icon></IconStyle><LabelStyle><scale>0</scale></LabelStyle><LineStyle><color>${couleurKml(c, "ff")}</color><width>3</width></LineStyle><PolyStyle><color>${couleurKml(c, "55")}</color></PolyStyle></Style>`).join("")
            + [...dossiers].map(([nom, l]) => `<Folder><name>${echapper(`${nom} (${nombre(l.length)})`)}</name>${l.join("")}</Folder>`).join("") + "</Document></kml>";
    }

    racine.ObjetsEnClair = { AJOUTS, phraseAjout, ajoutes, bulle, echapper, fiche, ficheInventaire, jour, kml, typesDe };
})(typeof window !== "undefined" ? window : globalThis);
