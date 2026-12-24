// Objets OpenStreetMap pré-extraits chaque mois, commune par commune (outils/releves_nationaux/objets_osm.py).
// Le bouton « Extraire & prévisualiser » lit d'abord donnees/objets/<dep>/<insee>.json ; il ne passe par Overpass que si
// le fichier manque, ne se lit pas, ou a été fait avec d'autres sélecteurs que ceux de la page (empreinte).
//
// Fichier : { _meta: { format: 1, commune, date, source, mentions, empreintes: {famille: "fnv1a"} … },
//             familles: { <famille>: { n, e: [élément…] } | { n, fichier: "<insee>-<famille>.json" } } }
// Élément : [masque, "n"|"w"|"r", id, étiquettes, géométrie] ; bit k du masque = l'élément répond aux sélecteurs du
// k-ième sous-objet de la famille (ordre de SUB_OBJECTS). Coordonnées en entiers (1e-7 degré) ; une way est une suite
// [x0, y0, dx1, dy1, …] ; une relation { b: [xmin, ymin, xmax, ymax], l: [way « outer » ou sans rôle, …] } ; un bois
// (way ou relation) réduit à son emprise { b: […] } : la page en fait un point, le centre de l'emprise.
// Les éléments sont rendus au format d'Overpass (out geom) : le reste de la page les traite comme en direct.
(function (racine) {
    "use strict";
    const FORMAT = 1;
    const DOSSIER = "donnees/objets";
    const fichiers = {};

    function depDe(insee) { return /^9[78]/.test(insee) ? insee.slice(0, 3) : insee.slice(0, 2); }

    // Même calcul que empreinte() dans objets_osm.py (FNV-1a 32 bits)
    function empreinte(subs) {
        const texte = subs.map(s => s.id + ":" + s.selectors.join(";")).join("|");
        let h = 0x811c9dc5;
        for (let i = 0; i < texte.length; i++) { h ^= texte.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
        return h.toString(16).padStart(8, "0");
    }

    function ligne(d) {
        const pts = [];
        let x = 0, y = 0;
        for (let i = 0; i + 1 < d.length; i += 2) { x += d[i]; y += d[i + 1]; pts.push({ lat: y / 1e7, lon: x / 1e7 }); }
        return pts;
    }
    function bornes(pts) {
        const b = { minlat: Infinity, minlon: Infinity, maxlat: -Infinity, maxlon: -Infinity };
        pts.forEach(p => { b.minlat = Math.min(b.minlat, p.lat); b.maxlat = Math.max(b.maxlat, p.lat); b.minlon = Math.min(b.minlon, p.lon); b.maxlon = Math.max(b.maxlon, p.lon); });
        return b;
    }
    function versOverpass(e) {
        const [, type, id, tags, g] = e;
        if (type === "n") return { type: "node", id, lat: g[1] / 1e7, lon: g[0] / 1e7, tags };
        if (type === "w" && Array.isArray(g)) { const geometry = ligne(g); return { type: "way", id, bounds: bornes(geometry), geometry, tags }; }
        const bounds = { minlat: g.b[1] / 1e7, minlon: g.b[0] / 1e7, maxlat: g.b[3] / 1e7, maxlon: g.b[2] / 1e7 };
        // Emprise seule (bois réduits à un point) : sans géométrie, overpassGeometry prend le centre de l'emprise
        if (!g.l) return { type: type === "w" ? "way" : "relation", id, bounds, tags };
        return { type: "relation", id, bounds, members: g.l.map(l => ({ type: "way", role: "outer", geometry: ligne(l) })), tags };
    }

    async function lireJson(url, lecteur) {
        const r = await lecteur(url);
        if (!r || !r.ok) throw new Error(`HTTP ${r ? r.status : "?"} (${url})`);
        return r.json();
    }

    // Renvoie, comme fetchOverpassFamily, { ok, elements, mode, osmBase, truncated, preExtrait } ; null si le fichier
    // manque ou ne convient pas (la page passe alors par Overpass).
    async function famille(key, insee, subs, selIds, max, options = {}) {
        const lecteur = options.fetch || ((u) => racine.fetch(u));
        const dep = depDe(insee);
        try {
            if (!fichiers[insee]) fichiers[insee] = lireJson(`${DOSSIER}/${encodeURIComponent(dep)}/${encodeURIComponent(insee)}.json`, lecteur);
            const f = await fichiers[insee];
            const meta = f._meta || {};
            let fam = (f.familles || {})[key];
            if (meta.format !== FORMAT || !fam || !meta.empreintes || meta.empreintes[key] !== empreinte(subs)) return null;
            if (fam.fichier) fam = await lireJson(`${DOSSIER}/${encodeURIComponent(dep)}/${encodeURIComponent(fam.fichier)}`, lecteur);
            if (!Array.isArray(fam.e)) return null;
            let masque = 0;
            subs.forEach((s, k) => { if (selIds.has(s.id)) masque |= 1 << k; });
            const retenus = fam.e.filter(e => e[0] & masque);
            const truncated = retenus.length >= max;
            // Le nombre de chaque type, coché seul ; les traits de passage piéton à part (la page les ajoute ou non)
            const traits = fam.e.filter(e => estTrait(e[1], e[3])), parType = { traits: traits.length };
            subs.forEach((s, k) => { parType[s.id] = fam.e.filter(e => e[0] & (1 << k)).length - traits.filter(e => e[0] & (1 << k)).length; });
            return {
                ok: true, elements: retenus.slice(0, max).map(versOverpass), endpoint: null, mode: "fichier pré-extrait",
                osmBase: meta.date || null, truncated,
                preExtrait: { date: meta.date || null, source: meta.source || "", extrait: meta.extrait || "", mentions: meta.mentions || "", parType }
            };
        } catch (err) {
            delete fichiers[insee];
            if (racine.console) racine.console.warn("Fichier OpenStreetMap pré-extrait indisponible, passage par Overpass :", err);
            return null;
        }
    }

    // Passage piéton dessiné en trait, d'un trottoir à l'autre : le même que le point posé sur la rue
    function estTrait(type, tags) { return (type === "w" || type === "way") && !!tags && tags.footway === "crossing" && !tags.traffic_calming; }

    function dateFr(iso) {
        const d = new Date(iso);
        return isNaN(d) ? String(iso || "") : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
    }

    racine.OsmPreExtrait = { famille, empreinte, versOverpass, estTrait, dateFr, depDe, _fichiers: fichiers };
})(typeof window !== "undefined" ? window : globalThis);
