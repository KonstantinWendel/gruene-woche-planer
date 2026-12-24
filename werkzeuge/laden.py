#!/usr/bin/env python3
"""Laedt das oeffentliche Programm der Gruenen Woche ueber dieselbe Schnittstelle wie das Programm-Widget.

Start:            python3 -I laden.py
Mit Volltexten:   python3 -I laden.py --details   (ein Aufruf je Event, rund 1.050 Aufrufe)
Ziel ist der Ordner roh/ neben diesem Skript. Geschrieben wird erst, wenn alles vollstaendig geladen ist.
"""
import gzip
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta

BASIS = "https://live.messebackend.aws.corussoft.de/webservice/"
STATISCH = "https://static.event-cloud.com/2023_IGW/"
TOPIC = "2023_IGW"  # so heisst das Thema in der Widget-Konfiguration, auch fuer 2027
VON, BIS = date(2027, 1, 11), date(2027, 1, 24)
PAUSE = 0.3
ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "roh")
KOPF = {
    "User-Agent": "Mozilla/5.0",
    "Accept": "application/json",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "EC-Client": "WebWidgets/1.17.5[52]",
}
GRUND = {
    "topic": TOPIC, "os": "web", "appUrl": "https://www.gruenewoche.de",
    "clientVersion": "1.17.5", "apiVersion": "52", "browserLang": "de-DE", "lang": "de",
}


def ssl_kontext():
    kontext = ssl.create_default_context()
    if not kontext.get_ca_certs() and os.path.exists("/etc/ssl/cert.pem"):
        kontext.load_verify_locations("/etc/ssl/cert.pem")  # python.org-Python auf dem Mac
    return kontext


SSL = ssl_kontext()


def hole(anfrage):
    for versuch in range(3):
        time.sleep(PAUSE * (1 + 5 * versuch))
        try:
            with urllib.request.urlopen(anfrage, timeout=60, context=SSL) as antwort:
                rohtext = antwort.read()
                if rohtext[:2] == b"\x1f\x8b":
                    rohtext = gzip.decompress(rohtext)
                return json.loads(rohtext)
        except urllib.error.HTTPError as fehler:
            if fehler.code < 500 or versuch == 2:
                raise
        except (urllib.error.URLError, TimeoutError):
            if versuch == 2:
                raise


def frage(pfad, **felder):
    daten = urllib.parse.urlencode({**GRUND, **felder}).encode()
    return hole(urllib.request.Request(BASIS + pfad, daten, KOPF))


def suche(filterliste, **felder):
    """Alle Seiten einer Suche; bricht ab, wenn die Anzahl nicht zur Angabe des Servers passt."""
    treffer, start = {}, 0
    while True:
        seite = frage("search", filterlist=filterliste, order="chrono",
                      numresultrows=100, startresultrow=start, **felder)
        treffer.update((e["id"], e) for e in seite["entities"])
        if not seite.get("hasMore"):
            break
        if seite["nextStartIndex"] <= start:
            raise SystemExit("Seitenwechsel kommt nicht voran")
        start = seite["nextStartIndex"]
    if len(treffer) != seite["count"]:
        raise SystemExit(f"Unvollstaendig: {len(treffer)} von {seite['count']} ({filterliste} {felder})")
    return list(treffer.values())


def schreibe(name, inhalt):
    pfad = os.path.join(ZIEL, name)
    with open(pfad + ".neu", "w", encoding="utf-8") as datei:
        json.dump(inhalt, datei, ensure_ascii=False, indent=1)
    os.replace(pfad + ".neu", pfad)
    print("geschrieben:", pfad)


def main():
    os.makedirs(ZIEL, exist_ok=True)
    basisfilter = "entity_evtd,cur_curated"
    # Mehrtaegige Events liefert der Server an jedem ihrer Tage: einmal speichern, Tage in tage merken.
    events, tage, tag = {}, {}, VON
    while tag <= BIS:
        des_tages = suche(basisfilter, day=tag.isoformat())
        print(tag, len(des_tages))
        events.update((e["id"], e) for e in des_tages)
        tage[tag.isoformat()] = [e["id"] for e in des_tages]
        tag += timedelta(days=1)
    # Zusaetzlich ohne Tagesfilter: faengt Events mit fehlerhaftem Datum (Ende vor Beginn) auf.
    alle = suche(basisfilter)
    gesamt = len(alle)
    for event in alle:
        if event["id"] not in events and VON.isoformat() <= event["date"] <= BIS.isoformat():
            print("ueber Tagesfilter nicht gefunden:", event["name"], event["dateTimeStart"], event["dateTimeEnd"])
            events[event["id"]] = event
            tage[event["date"]].append(event["id"])
    print("Verschiedene Events:", len(events), "| Server gesamt ohne Tagesfilter:", gesamt)
    events = list(events.values())

    gruppen = [
        {"id": "location", "type": "location", "msc": 0},
        {"id": "kategorie", "type": "cat", "msc": 0, "catId": "kategorie"},
        {"id": "formats", "type": "cat", "msc": 0, "catId": "formats"},
    ]
    filterlisten = frage("suggest", filterlist=basisfilter, groupconfig=json.dumps(gruppen))
    karte = {}
    for pfad in ["de/hallsAndStands.json"] + [f"infocontent/geodata/{n}.geojson"
                                              for n in ("venue", "hall", "level", "stand", "poi", "unit")]:
        karte[pfad] = hole(urllib.request.Request(STATISCH + pfad, headers={"User-Agent": "Mozilla/5.0"}))

    schreibe("events_roh.json", {"geladen": datetime.now().isoformat(timespec="seconds"),
                                 "gesamt_server": gesamt, "tage": tage, "events": events})
    schreibe("filter_kategorien_locations.json", filterlisten)
    for pfad, inhalt in karte.items():
        schreibe("karte_" + pfad.rsplit("/", 1)[1], inhalt)

    if "--details" in sys.argv[1:]:
        details = []
        for nr, event in enumerate(events, 1):
            details.append(frage("eventdatedetails", id=event["id"], showCategoryHierarchy="true"))
            if nr % 50 == 0:
                print("Details", nr, "/", len(events))
        schreibe("details_roh.json", details)


if __name__ == "__main__":
    main()
