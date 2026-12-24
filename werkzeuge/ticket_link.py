#!/usr/bin/env python3
"""Erzeugt aus einem Ticket-PDF der Messe den privaten Link für die Ansicht "Tickets".

Aufruf:
    python3 -I werkzeuge/ticket_link.py <ticket.pdf> --adresse <Adresse der App> [--fuer "Vorname und Vorname"]

Der Link enthält die QR-Codes als Punktraster. Er ist so viel wert wie die Tickets
selbst: nur an die Personen geben, denen die Tickets gehören, und nie in dieses
Repo schreiben. Braucht die Programme pdftoppm, pdftotext und pdfinfo (Poppler).
"""
import argparse
import base64
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

DPI = 600
# Bereich des QR-Codes auf dem A4-Ticket, in Punkten (1/72 Zoll): links, oben, Breite, Hoehe
BEREICH = (378.0, 324.0, 102.0, 96.0)


def b64(daten: bytes) -> str:
    return base64.urlsafe_b64encode(daten).decode().rstrip("=")


def lies_pgm(pfad: Path):
    roh = pfad.read_bytes()
    teile = roh.split(None, 4)
    if teile[0] != b"P5":
        raise ValueError("kein PGM")
    breite, hoehe = int(teile[1]), int(teile[2])
    return breite, hoehe, teile[4][-breite * hoehe:]


def raster(pfad: Path):
    """Liest das Punktraster eines QR-Codes aus einem Graustufenbild."""
    breite, hoehe, d = lies_pgm(pfad)

    def dunkel(x, y):
        return d[y * breite + x] < 128

    punkte = [(x, y) for y in range(hoehe) for x in range(breite) if dunkel(x, y)]
    if not punkte:
        raise ValueError("kein QR-Code im erwarteten Bereich")
    x0 = min(p[0] for p in punkte)
    x1 = max(p[0] for p in punkte)
    y0 = min(p[1] for p in punkte)
    y1 = max(p[1] for p in punkte)
    seite = x1 - x0 + 1
    if abs(seite - (y1 - y0 + 1)) > 3:
        raise ValueError("Bereich ist nicht quadratisch, liegt der QR-Code woanders?")
    lauf = 0
    while dunkel(x0 + lauf, y0 + 2):
        lauf += 1
    n = round(seite / (lauf / 7.0))
    if n < 21 or n > 177 or (n - 17) % 4:
        raise ValueError(f"unplausible Rastergroesse {n}")
    m = seite / n
    zeilen = [[1 if dunkel(int(x0 + (c + 0.5) * m), int(y0 + (r + 0.5) * m)) else 0
               for c in range(n)] for r in range(n)]
    pruefe(n, zeilen)
    return n, zeilen


def pruefe(n, z):
    """Suchmuster in drei Ecken und Taktlinien muessen stimmen."""
    muster = ["1111111", "1000001", "1011101", "1011101", "1011101", "1000001", "1111111"]
    for r0, c0 in ((0, 0), (0, n - 7), (n - 7, 0)):
        for r in range(7):
            for c in range(7):
                if z[r0 + r][c0 + c] != int(muster[r][c]):
                    raise ValueError("Suchmuster stimmt nicht")
    for i in range(8, n - 8):
        if z[6][i] != (i + 1) % 2 or z[i][6] != (i + 1) % 2:
            raise ValueError("Taktlinie stimmt nicht")


def bits(n, z) -> str:
    flach = [b for zeile in z for b in zeile]
    flach += [0] * (-len(flach) % 8)
    daten = bytes(int("".join(map(str, flach[i:i + 8])), 2) for i in range(0, len(flach), 8))
    return b64(daten)


# Textfelder auf dem Ticket, in Punkten: links, oben, Breite, Hoehe
FELD_ART = (300, 236, 255, 22)
FELD_NAME = (300, 296, 255, 22)
FELD_NR = (480, 388, 80, 22)


def feld(pdf: Path, seite: int, kasten) -> str:
    x, y, w, h = kasten
    aus = subprocess.run(["pdftotext", "-f", str(seite), "-l", str(seite), "-r", "72",
                          "-x", str(x), "-y", str(y), "-W", str(w), "-H", str(h), str(pdf), "-"],
                         check=True, capture_output=True, text=True).stdout
    return " ".join(aus.split())


def texte(pdf: Path, seite: int):
    nr, name, art = feld(pdf, seite, FELD_NR), feld(pdf, seite, FELD_NAME), feld(pdf, seite, FELD_ART)
    if not re.fullmatch(r"[A-Z0-9]{4,8}-\d+", nr):
        raise ValueError(f"Seite {seite}: Kartennummer nicht gefunden ({nr!r})")
    if not name or len(name) > 80 or not art or len(art) > 80:
        raise ValueError(f"Seite {seite}: Name oder Kartenart nicht lesbar")
    return nr, name, art


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("pdf", type=Path)
    p.add_argument("--adresse", required=True, help="Adresse der App, z. B. https://name.github.io/repo/")
    p.add_argument("--fuer", default="", help='Anrede im Kopf, z. B. "Vorname und Vorname"')
    p.add_argument("--gilt", default="An allen Messetagen, einmal täglich ab 10 Uhr")
    p.add_argument("--seiten", default="", help="nur diese Seiten, z. B. 2 oder 1,2")
    a = p.parse_args()

    info = subprocess.run(["pdfinfo", str(a.pdf)], check=True, capture_output=True, text=True).stdout
    anzahl = int(re.search(r"Pages:\s+(\d+)", info).group(1))
    seiten = [int(s) for s in a.seiten.split(",")] if a.seiten else list(range(1, anzahl + 1))
    f = DPI / 72.0
    x, y, w, h = (round(v * f) for v in BEREICH)
    karten = []
    with tempfile.TemporaryDirectory() as tmp:
        for s in seiten:
            ziel = Path(tmp) / f"s{s}"
            subprocess.run(["pdftoppm", "-f", str(s), "-l", str(s), "-r", str(DPI), "-gray",
                            "-x", str(x), "-y", str(y), "-W", str(w), "-H", str(h),
                            str(a.pdf), str(ziel)], check=True)
            bild = next(Path(tmp).glob(f"s{s}*.pgm"))
            n, z = raster(bild)
            nr, name, art = texte(a.pdf, s)
            karten.append({"name": name, "nr": nr, "art": art, "gilt": a.gilt, "n": n, "bits": bits(n, z)})
            print(f"Seite {s}: {nr}, {n} x {n} Module", file=sys.stderr)

    paket = {"v": 1, "karten": karten}
    if a.fuer:
        paket["fuer"] = a.fuer
    wert = b64(json.dumps(paket, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    adresse = a.adresse.split("#")[0]
    print(f"{adresse}#ansicht=tickets&karten={wert}")


if __name__ == "__main__":
    main()
