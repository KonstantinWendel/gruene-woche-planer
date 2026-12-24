# Grüne Woche 2027 · Tagesplaner

Private, inoffizielle Planungshilfe für einen Besuch der Grünen Woche in Berlin (15. bis 24. Januar 2027): Tag wählen, Programmpunkte merken, Ort und Laufweg auf einer Karte ansehen, Tagesplan drucken oder teilen. Die Seite gehört nicht zur Messe Berlin. Maßgeblich ist immer das [offizielle Programm](https://www.gruenewoche.de/de/events/programm).

Die App besteht nur aus statischen Dateien, ohne Anmeldung, Server, Tracker oder fremde Bibliotheken. Der eigene Plan bleibt im Browser des Geräts.

## Lokal starten

```
python3 -m http.server 8000
```

Im Projektordner ausführen und dann <http://localhost:8000> öffnen. Ein Doppelklick auf `index.html` reicht nicht, weil der Browser die Daten dann nicht laden darf. Der Selbsttest liegt unter <http://localhost:8000/test.html>.

## Über GitHub Pages veröffentlichen

1. Auf GitHub ein neues, leeres Repository anlegen, zum Beispiel `gruene-woche`. Mit einem kostenlosen Konto muss es öffentlich sein.
2. Im Projektordner:
   ```
   git add .
   git commit -m "Tagesplaner Grüne Woche 2027"
   git remote add origin https://github.com/<name>/gruene-woche.git
   git push -u origin main
   ```
3. Im Repository auf **Settings → Pages** gehen, unter **Source** „Deploy from a branch“ wählen, dann Branch **main** und Ordner **/ (root)**, speichern.
4. Nach ein bis zwei Minuten ist die Seite unter `https://<name>.github.io/gruene-woche/` erreichbar.

Die Seite bittet Suchmaschinen, sie nicht aufzunehmen (`noindex`). Wer die Adresse kennt, kann sie aber öffnen.

## Daten aktualisieren

Die Messe ergänzt das Programm laufend. So kommt der neue Stand in die App:

```
python3 -I werkzeuge/laden.py
python3 -I werkzeuge/bauen.py
git add . && git commit -m "Programm aktualisiert" && git push
```

`bauen.py` meldet am Ende, wie viele Punkte es je Tag gibt und welche neuen Ortsangaben es nicht zuordnen konnte. Diese lassen sich in der Tabelle `ORTE` im Skript ergänzen. Kurzbeschreibungen stehen in `werkzeuge/zusammenfassungen.json`. Fehlt eine, erscheint eine neutrale Zeile aus Art und Veranstalter. Bereits gemerkte Punkte bleiben erhalten, solange es sie im Programm noch gibt.

## Direkte Adressen

Alles nach dem `#` ist optional: `#tag=2027-01-16&ansicht=karte`

| Angabe | Werte |
|---|---|
| `tag` | `2027-01-15` bis `2027-01-24` |
| `ansicht` | `programm`, `meintag`, `karte`, `infos` |
| `halle` | öffnet eine Halle auf der Karte, z. B. `5`, `7a`, `25`, `citycube` |
| `punkt` | Kennung eines Programmpunkts, wird auf der Karte hervorgehoben |
| `plan` | geteilter Plan, z. B. `16.a1b2c3.d4e5f6_17.0a1b2c`, wird erst nach Rückfrage übernommen |

## Tickets

Eintrittskarten kommen über einen privaten Link mit dem Zusatz `karten=…` hinter dem `#`. Die App speichert sie nur im Browser des Geräts (`gw27-karten`), entfernt den Zusatz sofort aus der Adresse und zeigt sie unter „Tickets“. In dieses öffentliche Repository gehören weder Ticketdaten noch solche Links. Wer den Link hat, hat auch die Tickets.

## Quelle und Urheberrecht

Programm- und Plandaten: gruenewoche.de. Übernommen sind nur Titel, Zeiten, Orte, Veranstalter und Kategorien. Die Originaltexte, Bilder und Logos der Messe sind bewusst nicht enthalten, die Kurzbeschreibungen sind in eigenen Worten geschrieben, die Karte ist selbst gezeichnet. Die geladenen Rohdaten in `werkzeuge/roh/` bleiben lokal und kommen durch `.gitignore` nicht ins Repository.

## Bekannte Grenzen

- Laufwege sind ungefähr: Sie führen entlang benachbarter Hallen, nicht entlang vermessener Gänge. Gerechnet wird mit etwa 3 km/h.
- Bei rund 12 % der Punkte ist der Ort nur auf Hallenebene oder ungefähr bekannt. Die Lage des CityCube ist von Hand gesetzt.
- Bei mehrtägigen Angeboten nimmt die App an, dass die Uhrzeit für jeden Tag gilt.
- Hallen und Eingänge können sich kurzfristig ändern.

## Schriften

Überschriften in Fira Sans Bold (Copyright The Mozilla Foundation und Telefonica S.A.), Fließtext in Open Sans (Copyright The Open Sans Project Authors). Beide stehen unter der [SIL Open Font License 1.1](https://openfontlicense.org) und liegen in `schrift/`, sie werden nicht von fremden Servern geladen.
