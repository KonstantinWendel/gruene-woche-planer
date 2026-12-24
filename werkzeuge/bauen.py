#!/usr/bin/env python3
"""Erzeugt daten/programm.json und daten/karte.json aus werkzeuge/roh/ und werkzeuge/zusammenfassungen.json.

Start: python3 -I werkzeuge/bauen.py
Nur Standardbibliothek, beliebig oft wiederholbar. Aus dem Messeprogramm werden bewusst nur Titel, Zeiten, Ort,
Veranstalter und Kategorien uebernommen, keine Originaltexte, Personen oder Logos.
"""
import json
import math
import os
import re
import sys
from collections import Counter
from urllib.parse import quote

HIER = os.path.dirname(os.path.abspath(__file__))
ROH = os.path.join(HIER, "roh")
ZIEL = os.path.join(os.path.dirname(HIER), "daten")
TAGE = [f"2027-01-{t}" for t in range(15, 25)]
GEVIERT = chr(0x2014)  # langer Strich, wird in allen Texten durch den kurzen ersetzt

# ---------------------------------------------------------------- Hallen

# Polygon-ID im Messeplan -> eigene Hallen-ID, Beschriftung, Themenwelt, Kurztext
HALLEN = {
    "012": ("1", "1.2", "garten", "Blumenhalle mit dem Motto „Blooming Holidays“ (Halle 1.2a)"),
    "022": ("2", "2.2", "garten", "Markthalle mit Streetfood und vielen Sitzplätzen (Halle 2.2a). Halle 2.1 liegt eine Etage tiefer."),
    "032": ("3", "3.2", "land", "ErlebnisBauernhof"),
    "042": ("4", "4.2", "welt", "World Tour"),
    "052": ("5", "5.2", "regionen", "Baden-Württemberg, Mecklenburg-Vorpommern, Nordrhein-Westfalen, Schleswig-Holstein"),
    "062": ("6", "6.2", "garten", "Garten und Markt. Der Raum Panorama (Halle 6.3) liegt eine Etage höher."),
    "072A": ("7a", "7.2a", "welt", "Rheinland-Pfalz"),
    "072B": ("7b", "7.2b", "welt", "World Tour"),
    "072C": ("7c", "7.2c", "welt", "World Tour"),
    "082": ("8", "8.2", "welt", "World Tour"),
    "102": ("10", "10.2", "welt", "World Tour"),
    "112": ("11", "11.2", "welt", "World Tour"),
    "18": ("18", "18", "welt", "World Tour"),
    "19": ("19", "19", "sonst", "Eingang Nord"),
    "PALAIS": ("palais", "Palais", "sonst", "Palais am Funkturm"),
    "20": ("20", "20", "regionen", "Niedersachsen (Partnerland) und Thüringen"),
    "21": ("21", "21", "regionen", "21a: Brandenburg, 21b: Hessen und Sachsen"),
    "22": ("22", "22", "regionen", "22a: Berlin und Bio-Halle, 22b: Bayern"),
    "23": ("23", "23", "regionen", "23a: Landwirtschaft, 23b: Sachsen-Anhalt"),
    "25": ("25", "25", "tiere", "Tierhalle mit Vorführring"),
    "27": ("27", "27", "land", "hub27: grünerleben und Erlebniswelt Heimtiere"),
}

THEMEN = [
    ["regionen", "Deutsche Regionen"],
    ["welt", "World Tour (Länder der Welt)"],
    ["land", "Landwirtschaft"],
    ["garten", "Blumen, Garten, Markthalle"],
    ["tiere", "Tiere"],
    ["sonst", "Sonstiges"],
]

# ---------------------------------------------------------------- Wegenetz

GRENZE = 50.0  # Meter: naeher beieinander liegende Hallen gelten als benachbart
# Nur ueber Eck benachbart oder quer ueber Sommergarten/Palais: keine eigene Verbindung
KEINE_KANTE = {frozenset(p) for p in [
    ("1", "4"), ("2", "3"), ("3", "6"), ("4", "5"), ("5", "23"), ("4", "7a"), ("6", "7b"),
    ("palais", "18"), ("palais", "20"), ("20", "18"),
]}
ZUSATZ_KANTE = [("10", "11")]  # Abstand rund 68 m, einzige Verbindung an der Ostseite
EINGANG_KANTE = [("sued", "1"), ("sued", "2"), ("nord", "19"), ("e27", "27"), ("e7", "7a"),
                 ("sued", "citycube"), ("e7", "citycube")]
EINGAENGE = {
    "entrance_1": ("sued", "Eingang Süd"),
    "entrance_4": ("nord", "Eingang Nord"),
    "entrance_2": ("e27", "Eingang Halle 27"),
    "entrance_3": ("e7", "Eingang Halle 7"),
}

# ---------------------------------------------------------------- Orte

# Freitext im Programm -> (Hallen-ID, Hallenname, Zusatz, Stand-ID im Plan oder None, genau?)
ORTE = {
    "Bühne Sachsen | Hall 21b": ("21", "Halle 21b", "Bühne Sachsen", "21__295", True),
    "Bühne Brandenburg | Halle 21a": ("21", "Halle 21a", "Bühne Brandenburg", "21__180", True),
    "Bühne Niedersachsen | Halle 20": ("20", "Halle 20", "Bühne Niedersachsen", "20__121", True),
    "Bühne Sachsen-Anhalt | Halle 23b": ("23", "Halle 23b", "Bühne Sachsen-Anhalt", "23__270", False),
    "Bühne BMLEH-Halle | Halle 23a": ("23", "Halle 23a", "Bühne der BMLEH-Halle", None, False),
    "Hall 21b | Booth number 258": ("21", "Halle 21b", "Stand 258", "21__260", False),
    "Halle 22 | rbb Bühne": ("22", "Halle 22", "rbb-Bühne", "22__152", False),
    "Halle 25 | Vorführring": ("25", "Halle 25", "Vorführring", "25__150", True),
    "Halle 6.3 | Raum Panorama": ("6", "Halle 6.3", "Raum Panorama, eine Etage über Halle 6.2", None, False),
}
AUSSERHALB = {
    "Columbiahalle, Columbiadamm 13-21, Berlin": "Columbiahalle, Columbiadamm 13-21",
    "DoubleTree by Hilton": "DoubleTree by Hilton",
    "Kaiser-Wilhelm-Gedächtniskirche": "Kaiser-Wilhelm-Gedächtniskirche",
}
BUEHNEN = {"NRW": "Nordrhein-Westfalen", "MV": "Mecklenburg-Vorpommern", "BW": "Baden-Württemberg", "TH": "Thüringen",
           "NI": "Niedersachsen", "BB": "Brandenburg", "S": "Sachsen", "H": "Hessen", "B": "Berlin",
           "BY1": "Bayern 1", "BY2": "Bayern 2"}

# ---------------------------------------------------------------- Kategorien

KATEGORIEN = {  # Kennung: (Name in der App, Gruppe)
    "koch": ("Kochshow", "art"), "musik": ("Musikshow", "art"), "familie": ("Für Familien", "art"),
    "tier": ("Tierschauen", "art"), "workshop": ("Workshop", "art"), "buehne": ("Bühnenprogramm", "art"),
    "star": ("Star-Alarm", "art"), "hippo": ("Hippologica", "art"),
    "fach": ("Fachprogramm", "fach"), "politik": ("Politik", "fach"), "presse": ("Presse", "fach"),
    "k1": ("Klasse 1-6", "fach"), "k7": ("Klasse 7-10", "fach"), "k11": ("Klasse 11-13", "fach"),
    "kita": ("Kita", "fach"), "young": ("young generation", "fach"), "startup": ("Startup-Days", "fach"),
    "anmeldung": ("Anmeldepflichtig", "hinweis"), "kosten": ("Kostenpflichtig", "hinweis"),
}
KAT_VON_NAME = {
    "Kochshow": "koch", "Musikshow": "musik", "Für Familien": "familie", "Tierschauen": "tier", "Workshop": "workshop",
    "Bühnenprogramm": "buehne", "Star-Alarm": "star", "Hippologica": "hippo", "Fachprogramm": "fach",
    "Politik": "politik", "Presse Events": "presse", "Klasse 1 - 6": "k1", "Klasse 7 - 10": "k7",
    "Klasse 11 - 13": "k11", "Kita": "kita", "young generation": "young", "Startup-Days": "startup",
    "Anmeldepflichtig": "anmeldung", "Kostenpflichtig/Teilnahmegebühr": "kosten",
}


def lade(name):
    with open(os.path.join(ROH, name), encoding="utf-8") as datei:
        return json.load(datei)


def sauber(text):
    text = (text or "").replace(GEVIERT, "–").replace("Mecklenburg- Vorpommern", "Mecklenburg-Vorpommern")
    return re.sub(r"\s+", " ", text).strip()


# ---------------------------------------------------------------- Geometrie

LON0, LAT0 = 13.2717, 52.504
MX, MY = 111320 * math.cos(math.radians(LAT0)), 111250.0
DREH = math.radians(37.83)  # so liegen die Hallenkanten waagerecht/senkrecht und das Gelaende im Hochformat


def xy(koordinate):
    """Laenge/Breite -> Meter im gedrehten SVG-System (y nach unten)."""
    ost, nord = (koordinate[0] - LON0) * MX, (koordinate[1] - LAT0) * MY
    rechts = ost * math.cos(DREH) - nord * math.sin(DREH)
    hoch = ost * math.sin(DREH) + nord * math.cos(DREH)
    return (rechts, -hoch)


def rund(punkt):
    return [round(punkt[0], 1), round(punkt[1], 1)]


def lot(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    laenge = dx * dx + dy * dy
    t = 0 if laenge == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / laenge))
    return (a[0] + t * dx, a[1] + t * dy)


def naechster(p, polygon):
    return min((lot(p, polygon[i], polygon[i + 1]) for i in range(len(polygon) - 1)), key=lambda q: math.dist(p, q))


def randpunkte(polygon, schritt=1.0):
    punkte = []
    for a, b in zip(polygon, polygon[1:]):
        n = max(1, int(math.dist(a, b) / schritt))
        punkte += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    return punkte


def uebergang(a, b):
    """Abstand zweier Polygone und je ein Uebergangspunkt in der Mitte des gegenueberliegenden Randstuecks."""
    paare = [(math.dist(p, naechster(p, b)), p) for p in randpunkte(a)]
    abstand = min(d for d, _ in paare)
    nah = [p for d, p in paare if d <= abstand + 2.5]
    mitte = (sum(p[0] for p in nah) / len(nah), sum(p[1] for p in nah) / len(nah))
    pa = naechster(mitte, a)
    return abstand, pa, naechster(pa, b)


def vereinfache(punkte, toleranz):
    if len(punkte) < 3:
        return punkte
    a, b = punkte[0], punkte[-1]
    i, weite = max(((i, math.dist(p, lot(p, a, b))) for i, p in enumerate(punkte[1:-1], 1)), key=lambda t: t[1])
    if weite <= toleranz:
        return [a, b]
    return vereinfache(punkte[:i + 1], toleranz)[:-1] + vereinfache(punkte[i:], toleranz)


def polygon_von(feature, toleranz=1.0):
    roh = [xy(k) for k in feature["geometry"]["coordinates"][0]]
    halb = len(roh) // 2
    return vereinfache(roh[:halb + 1], toleranz)[:-1] + vereinfache(roh[halb:], toleranz)


def schwerpunkt(polygon):
    f = x = y = 0
    for a, b in zip(polygon, polygon[1:]):
        k = a[0] * b[1] - b[0] * a[1]
        f, x, y = f + k, x + (a[0] + b[0]) * k, y + (a[1] + b[1]) * k
    return (x / (3 * f), y / (3 * f))


def zusammenfassen(punkte, abstand):
    gruppen = []
    for p in punkte:
        for g in gruppen:
            if math.dist(p, g[0]) < abstand:
                g.append(p)
                break
        else:
            gruppen.append([p])
    return [rund((sum(p[0] for p in g) / len(g), sum(p[1] for p in g) / len(g))) for g in gruppen]


# ---------------------------------------------------------------- Karte

def baue_karte():
    formen, hallen, deko = {}, [], []
    for f in lade("karte_hall.geojson")["features"]:
        if f["id"] in HALLEN:
            kennung, label, thema, info = HALLEN[f["id"]]
            formen[kennung] = polygon_von(f)
            hallen.append({"id": kennung, "label": label, "thema": thema, "info": info})
        elif f["id"] == "21E":  # Verbindungsbau zwischen Halle 21 und 20, nur zur Orientierung gezeichnet
            deko.append([rund(p) for p in polygon_von(f, 2.5)])

    # Der CityCube fehlt im Hallenplan: Lage suedlich vor dem Eingang Sued, von Hand gesetzt
    cx, cy = xy((LON0 - 40 / MX, LAT0 - 455 / MY))
    formen["citycube"] = [(cx - 45, cy - 40), (cx + 45, cy - 40), (cx + 45, cy + 40), (cx - 45, cy + 40), (cx - 45, cy - 40)]
    hallen.append({"id": "citycube", "label": "CityCube", "thema": "sonst", "ungefaehr": True,
                   "info": "Kongresshaus südlich der Hallen. Die Lage auf dieser Karte ist nur ungefähr."})
    for h in hallen:
        h["form"] = [rund(p) for p in formen[h["id"]][:-1]]
        h["mitte"] = rund(schwerpunkt(formen[h["id"]]))

    pois = {f["id"]: f for f in lade("karte_poi.geojson")["features"]}
    ort = lambda i: xy(pois[i]["geometry"]["coordinates"])
    eingaenge = [{"id": k, "name": n, "ort": rund(ort(i))} for i, (k, n) in EINGAENGE.items()]
    eingang = {e["id"]: e["ort"] for e in eingaenge}

    kanten = []
    ids = [h["id"] for h in hallen if h["id"] != "citycube"]
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            if frozenset((a, b)) in KEINE_KANTE:
                continue
            abstand, pa, pb = uebergang(formen[a], formen[b])
            if abstand <= GRENZE or (a, b) in ZUSATZ_KANTE or (b, a) in ZUSATZ_KANTE:
                kanten.append([a, b, rund(pa), rund(pb)])
    for e, h in EINGANG_KANTE:
        kanten.append([e, h, eingang[e], rund(naechster(eingang[e], formen[h]))])

    def art(praefix):
        return [ort(i) for i, f in pois.items() if i.lower().startswith(praefix) and f["properties"]["level"] == "2"]

    nah = lambda p, e: int(round(math.dist(p, eingang[e]) / 10) * 10)
    bahn = []
    for i, name, e in [("train_1", "S Messe Süd", "sued"), ("subway_1", "U Theodor-Heuss-Platz", "nord"),
                       ("subway_2", "U Kaiserdamm", "nord"), ("train_2", "S Messe Nord/ZOB", "nord")]:
        p = ort(i)
        bahn.append({"name": name, "art": name[0], "ort": rund(p), "eingang": e, "luftlinie": nah(p, e)})
    karte = {
        "hallen": hallen, "deko": deko, "eingaenge": eingaenge, "kanten": kanten,
        "themen": THEMEN, "bahn": bahn, "bus": rund(ort("other_shuttle-bus_olympia_1")),
        "nord": [round(-math.sin(DREH), 3), round(-math.cos(DREH), 3)],
        "wc": zusammenfassen(art("wc_"), 30), "essen": zusammenfassen(art("gastro_"), 15),
        "garderobe": zusammenfassen(art("cloakroom_"), 15),
    }
    # Netz muss zusammenhaengend sein
    nachbarn = {}
    for a, b, *_ in kanten:
        nachbarn.setdefault(a, set()).add(b)
        nachbarn.setdefault(b, set()).add(a)
    gesehen, offen = {"sued"}, ["sued"]
    while offen:
        for n in nachbarn[offen.pop()] - gesehen:
            gesehen.add(n)
            offen.append(n)
    alle = {h["id"] for h in hallen} | set(eingang)
    if gesehen != alle:
        sys.exit(f"Wegenetz nicht zusammenhaengend, nicht erreichbar: {sorted(alle - gesehen)}")
    return karte


# ---------------------------------------------------------------- Orte zuordnen

def baue_ortfinder(karte):
    staende = {f["id"]: xy(f["properties"]["display_point"]["coordinates"]) for f in lade("karte_stand.geojson")["features"]}
    plan = {}
    for h in lade("karte_hallsAndStands.json")["halls"]:
        for s in h["s"]:
            plan.setdefault(s["ln"], s["id"])
    mitte = {h["id"]: h["mitte"] for h in karte["hallen"]}
    offen = Counter()

    def finde(text):
        """-> Hallen-ID, Hallenname, Zusatz, Punkt, Genauigkeit (0 genau, 1 ungefaehr, 2 ohne Punkt)"""
        if not text:
            return None, "Ort offen", "im Messeprogramm nicht angegeben", None, 2
        if text in AUSSERHALB:
            return None, "Außerhalb des Messegeländes", AUSSERHALB[text], None, 2
        if text in ("Messe Berlin", "Messegelände"):
            return None, "Messegelände", "genauer Ort nicht angegeben", None, 2
        if text in ORTE:
            halle, name, zusatz, stand, genau = ORTE[text]
            return halle, name, zusatz, rund(staende[stand]) if stand else mitte[halle], 0 if genau else 1
        if re.match(r"city ?cube", text, re.I):
            teil = sauber(text.partition("|")[2])
            if re.match(r"[AM]\d", teil):
                teil = "Raum " + teil
            return "citycube", "CityCube", teil.replace("M-Ebene", "Ebene M"), mitte["citycube"], 1
        if re.match(r"hub ?27", text, re.I):
            teil = sauber(text.partition("|")[2])
            return "27", "Halle 27 (hub27)", f"Raum {teil}" if teil else "", mitte["27"], 1
        if text in plan and plan[text] in staende:
            halle, zusatz = [t.strip() for t in text.split("|", 1)]
            buehne = re.fullmatch(r"Bühne (\w+)", zusatz)
            if buehne:
                zusatz = "Bühne " + BUEHNEN.get(buehne[1], buehne[1])
            elif re.fullmatch(r"\d+[a-z]?", zusatz):
                zusatz = "Stand " + zusatz
            return HALLEN[plan[text].split("__")[0]][0], halle, zusatz, rund(staende[plan[text]]), 0
        treffer = re.search(r"Hall[e]? (\d+)(?:\.\d)?([a-c])?", text)
        if treffer:
            for kennung in (treffer[1] + (treffer[2] or ""), treffer[1]):
                if kennung in mitte:
                    offen[text] += 1
                    return kennung, treffer[0].replace("Hall ", "Halle "), sauber(text.replace(treffer[0], "").strip(" |")), mitte[kennung], 1
        offen[text] += 1
        return None, "Ort", sauber(text), None, 2

    return finde, offen


# ---------------------------------------------------------------- Programm

def ersatztext(kats, veranstalter):
    namen = [KATEGORIEN[k][0] for k in kats if KATEGORIEN[k][1] != "hinweis"]
    if len(namen) > 1 and "Bühnenprogramm" in namen and any(n in namen for n in ("Kochshow", "Musikshow")):
        namen.remove("Bühnenprogramm")
    namen = [n.replace("Für ", "für ") if i else n for i, n in enumerate(namen)]
    text = (", ".join(namen) or "Programmpunkt") + "."
    return text + (f" Veranstalter: {veranstalter}" + ("" if veranstalter.endswith(".") else ".") if veranstalter else "")


def slug(name):
    return quote(name.replace(" ", "-"), safe="!~*'()")


def baue_programm(karte):
    roh = lade("events_roh.json")
    texte = {}
    pfad = os.path.join(HIER, "zusammenfassungen.json")
    if os.path.exists(pfad):
        try:
            with open(pfad, encoding="utf-8") as datei:
                texte = json.load(datei)
        except ValueError as fehler:
            print(f"Hinweis: zusammenfassungen.json ist nicht lesbar ({fehler}), nutze Ersatztexte")
    tage_von = {}
    for tag in TAGE:
        for i in roh["tage"][tag]:
            tage_von.setdefault(i, []).append(tag)

    kern = {e["id"]: e["id"].partition("_")[2] for e in roh["events"]}  # kurze Kennung fuer Speichern und Teilen
    stellen = next((n for n in range(6, 40) if len({k[:n] for k in kern.values()}) == len(kern)), 40)

    finde, offen = baue_ortfinder(karte)
    events, gesehen, unbekannt, eigene = [], {}, Counter(), 0
    for e in sorted(roh["events"], key=lambda e: (e["start"], e["end"], e["name"], e["id"])):
        if e["id"] not in tage_von:
            continue
        halle, hallenname, zusatz, punkt, genau = finde(e.get("location"))
        kats = set()
        for k in e["categories"]:
            if k["id"].startswith("_A_GW_Event_Import-location"):
                continue
            kennung = KAT_VON_NAME.get(k["nameDe"])
            if kennung:
                kats.add(kennung)
            else:
                unbekannt[k["nameDe"]] += 1
        kats = [k for k in KATEGORIEN if k in kats]
        veranstalter = sauber(e.get("organizationName"))
        titel = sauber(e["name"])
        eintrag = {"k": kern[e["id"]][:stellen], "id": e["id"], "titel": titel,
                   "tage": [int(t[-2:]) for t in tage_von[e["id"]]], "von": e["start"], "bis": e["end"],
                   "halle": halle, "ort": hallenname, "zusatz": zusatz, "punkt": punkt, "genau": genau, "kat": kats}
        if e["end"] <= e["start"]:
            eintrag["bis"] = None  # Ende liegt im Messeprogramm vor dem Beginn
        if slug(e["name"]) != slug(titel):
            eintrag["slug"] = slug(e["name"])
        if veranstalter:
            eintrag["von_wem"] = veranstalter
        text = sauber(texte.get(e["id"]) if isinstance(texte.get(e["id"]), str) else "")
        if text:
            eintrag["text"] = text
            eigene += 1
        else:
            eintrag["text"], eintrag["ersatz"] = ersatztext(kats, veranstalter), 1
        doppelt = (titel, e["start"], e["end"], hallenname, zusatz)
        if set(eintrag["tage"]) <= gesehen.get(doppelt, set()):
            eintrag["doppelt"] = 1  # im Messeprogramm zweimal gleich eingetragen
        gesehen.setdefault(doppelt, set()).update(eintrag["tage"])
        events.append(eintrag)
    if offen:
        print("Orte ohne eigene Zuordnung (Hallenmitte oder ohne Punkt):", dict(offen))
    if unbekannt:
        print("Unbekannte Kategorien:", dict(unbekannt))
    programm = {"stand": roh["geladen"], "tage": TAGE,
                "kategorien": {k: {"name": n, "gruppe": g} for k, (n, g) in KATEGORIEN.items()}, "events": events}
    return programm, eigene, roh


def schreibe(name, daten):
    os.makedirs(ZIEL, exist_ok=True)
    text = json.dumps(daten, ensure_ascii=False, separators=(",", ":"))
    text = text.replace('{"k":', '\n{"k":')  # eine Zeile je Programmpunkt, damit Aenderungen in Git lesbar bleiben
    if GEVIERT in text:
        sys.exit("Langer Strich in den Daten")
    with open(os.path.join(ZIEL, name), "w", encoding="utf-8") as datei:
        datei.write(text + "\n")
    print(f"daten/{name}: {len(text.encode()) // 1024} KB")


def main():
    karte = baue_karte()
    programm, eigene, roh = baue_programm(karte)
    schreibe("karte.json", karte)
    schreibe("programm.json", programm)
    ev = programm["events"]
    print(f"Stand der Daten: {programm['stand']}, Programmpunkte: {len(ev)} (nur Vortage, weggelassen: {len(roh['events']) - len(ev)})")
    fach = {k for k, (_, g) in KATEGORIEN.items() if g == "fach"}
    for tag in TAGE:
        heute = [e for e in ev if int(tag[-2:]) in e["tage"]]
        sicht = sum(1 for e in heute if not fach & set(e["kat"]) and not e.get("doppelt"))
        print(f"  {tag}: {len(heute):4d} Punkte, davon in der Standardansicht {sicht}")
    g = Counter(e["genau"] for e in ev)
    print("Kartenpunkte: " + ", ".join(f"{n} {g[i]} ({g[i] / len(ev):.1%})" for i, n in enumerate(["genau", "ungefähr", "ohne"])))
    print(f"Eigene Kurzbeschreibungen: {eigene}, Ersatztexte: {len(ev) - eigene}, doppelt eingetragen: {sum(1 for e in ev if e.get('doppelt'))}, "
          f"Ende unklar: {sum(1 for e in ev if not e['bis'])}")
    print(f"Wegenetz: {len(karte['hallen'])} Hallen, {len(karte['eingaenge'])} Eingänge, {len(karte['kanten'])} Verbindungen, zusammenhängend")


if __name__ == "__main__":
    main()
