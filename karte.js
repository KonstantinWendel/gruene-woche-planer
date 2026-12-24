// Interaktiver Hallenplan als SVG: Welt-Ebene in Metern (skaliert mit), Schilder-Ebene in Bildpunkten (bleibt gleich gross).

const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const neu = (name, attribute = {}, text) => {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attribute)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};
const punkte = (liste) => liste.map((p) => p.join(',')).join(' ');
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');

export function baueKarte(d, { beiHalle, beiStation, beiLeer, hallenName }) {
  const svg = $('plan');
  const welt = neu('g', { class: 'welt' });
  const schilder = neu('g', { class: 'schilder' });
  svg.append(welt, schilder);
  let blick = null; // { x, y, s }: Weltpunkt in der Bildmitte und Bildpunkte je Meter
  let breite = 0;
  let hoehe = 0;
  let stationen = [];
  let pfeile = [];
  let strecken = [];
  let knoepfe = []; // Flaechen der Bedienelemente ueber der Karte
  let hervor = null;
  let vorBlatt = null;
  let unberuehrt = true; // solange niemand die Karte bewegt hat, passt sie sich dem Platz an
  let auftrag = null; // Ausschnitt, der gezeigt wird, sobald die Karte sichtbar ist
  const ebenen = { wc: false, essen: false, garderobe: false };

  // ---------------------------------------------------------- feste Teile
  d.deko.forEach((p) => welt.append(neu('polygon', { points: punkte(p), class: 'deko' })));
  const hallen = new Map();
  const nummern = [];
  for (const h of d.hallen) {
    const g = neu('g', { class: `halle t-${h.thema}`, tabindex: 0, role: 'button', 'data-halle': h.id, 'aria-label': `${hallenName(h.id)}: ${h.info}` });
    g.append(neu('polygon', { points: punkte(h.form) }));
    welt.append(g);
    hallen.set(h.id, g);
    const xs = h.form.map((p) => p[0]);
    const b = Math.max(...xs) - Math.min(...xs);
    const text = neu('text', { class: 'nummer' }, h.label);
    nummern.push({ el: text, form: h.form, mitte: h.mitte, zeichen: h.label.length, gross: Math.min(30, (b * 1.3) / h.label.length) });
  }
  const wegRand = neu('path', { class: 'weg-rand' });
  const wegLinie = neu('path', { class: 'weg-linie' });
  welt.append(wegRand, wegLinie);

  nummern.forEach((n) => schilder.append(n.el));
  const feste = []; // { el, ort }
  const schild = (el, ort) => { feste.push({ el, ort }); schilder.append(el); };
  const ESSEN = 'M-5 -7 V-2 Q-5 0 -3 0 Q-1 0 -1 -2 V-7 M-3 -7 V7 M5 7 V-7 Q2 -5 2 0 L5 1';
  const BUEGEL = 'M-2 -5 Q-2 -7 0 -7 Q2 -7 2 -5 Q2 -3 0 -2 L8 4 Q8 5 7 5 H-7 Q-8 5 -8 4 L0 -2';
  for (const [art, name] of [['wc', 'Toiletten'], ['essen', 'Essen und Trinken'], ['garderobe', 'Garderobe']]) {
    d[art].forEach((ort) => {
      const g = neu('g', { class: `poi p-${art}`, role: 'img', 'aria-label': name });
      const b = art === 'wc' ? 28 : 24;
      g.append(neu('rect', { x: -b / 2, y: -11, width: b, height: 22, rx: 3 }), art === 'wc' ? neu('text', { y: 0.5 }, 'WC') : neu('path', { d: art === 'essen' ? ESSEN : BUEGEL }));
      schild(g, ort);
      Object.assign(feste.at(-1), { art });
    });
  }
  const eingaenge = [];
  for (const e of d.eingaenge) {
    const g = neu('g', { class: 'eingang' });
    const text = neu('text', {}, e.name);
    g.append(neu('path', { d: 'M0 -9 L8 6 L-8 6 Z' }), text);
    eingaenge.push({ text, ort: e.ort, oben: e.id === 'nord', breit: e.name.length * 7.2 });
    schild(g, e.ort);
  }
  // Bahnhoefe liegen ausserhalb: ihr Schild steht in festem Abstand am Rand des Gelaendes, mit Entfernung vom Eingang.
  // ort in Metern, dx/dy in Bildpunkten, box = Flaeche des Schilds um diesen Punkt
  const BAHN = {
    'U Theodor-Heuss-Platz': { ort: [47, -397], dx: -100, dy: -80, box: [-71, -13, 71, 45] },
    'U Kaiserdamm': { ort: [47, -397], dx: 14, dy: -80, box: [-38, -13, 38, 45] },
    'S Messe Nord/ZOB': { ort: [47, -397], dx: 113, dy: -80, box: [-55, -13, 55, 45] },
    'S Messe Süd': { ort: [247, 424], dx: 10, dy: 17, box: [-126, -13, 13, 13], seite: true },
  };
  d.bahn.forEach((b) => {
    const { ort, seite, ...lage } = BAHN[b.name];
    const g = neu('g', { class: 'bahn' });
    g.append(neu('circle', { r: 11 }), neu('text', { class: 'zeichen', y: 0.5 }, b.art));
    if (seite) g.append(neu('text', { x: -17, y: 0.5, style: 'text-anchor:end' }, `${b.name.slice(2)} ↓ ${b.luftlinie} m`));
    else g.append(neu('text', { y: 23 }, b.name.slice(2)), neu('text', { class: 'fern', y: 38 }, `↑ ${b.luftlinie} m`));
    schild(g, ort);
    Object.assign(feste.at(-1), lage);
  });
  const bus = neu('g', { class: 'bahn bus', role: 'img', 'aria-label': 'Haltestelle Shuttlebus zum Olympiastadion' });
  bus.append(neu('circle', { r: 11 }), neu('text', { class: 'zeichen', y: 0.5 }, 'B'));
  schild(bus, d.bus);
  Object.assign(feste.at(-1), { box: [-12, -12, 12, 12] });

  const kompass = neu('g', { class: 'kompass', role: 'img', 'aria-label': 'Nordpfeil' });
  kompass.append(neu('path', { d: 'M0 -15 L5 3 L0 0 L-5 3 Z', transform: `rotate(${(Math.atan2(d.nord[0], -d.nord[1]) * 180) / Math.PI})` }),
    neu('text', { y: 16 }, 'N'));
  svg.append(kompass);
  const beweglich = neu('g');
  schilder.append(beweglich);

  // ---------------------------------------------------------- Ausschnitt
  const rahmen = (liste, rand = 0) => {
    const xs = liste.map((p) => p[0]);
    const ys = liste.map((p) => p[1]);
    return [Math.min(...xs) - rand, Math.min(...ys) - rand, Math.max(...xs) + rand, Math.max(...ys) + rand];
  };
  const alleHallen = d.hallen.flatMap((h) => h.form);
  const GELAENDE = rahmen([...alleHallen, ...d.eingaenge.map((e) => e.ort)]);
  // mehr: zusaetzlicher Platz in Bildpunkten [oben, unten], z. B. fuer die Bahnhofsschilder
  const passend = ([x0, y0, x1, y1], groesste = 3, mehr = [24, 12]) => {
    // Oben liegen die Knoepfe, unten die Infozeile
    const blatt = $('blatt');
    const seitlich = blatt.offsetWidth < breite; // PC: Blatt rechts, Handy: Blatt unten
    const oben = $('k-oben').offsetHeight + 14 + mehr[0];
    const unten = !blatt.hidden && !seitlich ? blatt.offsetHeight : $('k-info').offsetHeight + $('k-knoepfe').offsetHeight + 28 + mehr[1];
    const rechts = !blatt.hidden && seitlich ? blatt.offsetWidth : 0;
    const s = Math.max(0.2, Math.min((breite - rechts - 28) / (x1 - x0), (hoehe - oben - unten) / (y1 - y0), groesste));
    return { s, x: (x0 + x1) / 2 + rechts / 2 / s, y: (y0 + y1) / 2 + (unten - oben) / 2 / s };
  };
  let kleinsteStufe = 0.2;
  const kleinste = () => kleinsteStufe;

  let bewegung = 0;
  function setze(ziel, sanft) {
    unberuehrt = false;
    cancelAnimationFrame(bewegung);
    ziel.s = Math.min(6, Math.max(kleinste(), ziel.s));
    ziel.x = Math.min(GELAENDE[2], Math.max(GELAENDE[0], ziel.x));
    ziel.y = Math.min(GELAENDE[3], Math.max(GELAENDE[1], ziel.y));
    if (!sanft || !blick || ruhig.matches) { blick = ziel; zeichne(); return; }
    const von = { ...blick };
    const start = performance.now();
    const schritt = (jetzt) => {
      const t = Math.min(1, (jetzt - start) / 350);
      const k = 1 - (1 - t) ** 3;
      blick = { x: von.x + (ziel.x - von.x) * k, y: von.y + (ziel.y - von.y) * k, s: von.s * (ziel.s / von.s) ** k };
      zeichne();
      if (t < 1) bewegung = requestAnimationFrame(schritt);
    };
    bewegung = requestAnimationFrame(schritt);
  }
  const aufBild = ([x, y]) => [(x - blick.x) * blick.s + breite / 2, (y - blick.y) * blick.s + hoehe / 2];
  const aufWelt = (px, py) => [(px - breite / 2) / blick.s + blick.x, (py - hoehe / 2) / blick.s + blick.y];

  function zeige(bereich, groesste, mehr) {
    if (!breite) { auftrag = [bereich, groesste, mehr]; return; }
    setze(passend(bereich, groesste, mehr), true);
  }

  function zoomeUm(faktor, px = breite / 2, py = hoehe / 2, sanft = false) {
    if (!blick) return;
    const [wx, wy] = aufWelt(px, py);
    const s = Math.min(6, Math.max(kleinste(), blick.s * faktor));
    setze({ s, x: wx - (px - breite / 2) / s, y: wy - (py - hoehe / 2) / s }, sanft);
  }

  function zeichne() {
    const [ox, oy] = aufBild([0, 0]);
    welt.setAttribute('transform', `translate(${ox.toFixed(2)} ${oy.toFixed(2)}) scale(${blick.s.toFixed(4)})`);
    svg.classList.toggle('fern', blick.s < 0.5);
    const marken = zeichneBewegliche();
    const dreiecke = eingaenge.map((e) => { const [x, y] = aufBild(e.ort); return [x - 9, y - 10, x + 9, y + 7]; });
    const gezeigt = [];
    const belegt = [];
    for (const { el, ort, art, box, dx = 0, dy = 0 } of feste) {
      let [x, y] = aufBild(ort);
      x += dx;
      y += dy;
      if (art && svg.classList.contains(`mit-${art}`)) {
        // gleiche Schilder nicht uebereinander, beim Vergroessern erscheinen alle. Verschiedene ruecken nebeneinander
        const doppelt = gezeigt.some((q) => q.art === art && Math.abs(q.x - x) < 30 && Math.abs(q.y - y) < 24);
        el.classList.toggle('verdeckt', doppelt);
        if (!doppelt) {
          const flaeche = ([p, q]) => [x + p - 15, y + q - 12, x + p + 15, y + q + 12];
          const fremd = [...gezeigt.map((q) => q.k), ...marken, ...dreiecke];
          const platz = [[0, 0], [0, 24], [0, -24], [30, 0], [-30, 0], [30, 24], [-30, 24], [30, -24], [-30, -24], [0, 36], [0, -36], [40, 0], [-40, 0]];
          const [p, q] = platz.reduce((b, c) => (summe(flaeche(c), fremd) < summe(flaeche(b), fremd) - 20 ? c : b));
          const k = flaeche([p, q]);
          gezeigt.push({ art, x, y, k });
          belegt.push(k);
          x += p;
          y += q;
        }
      }
      if (box) { // Bahnhoefe und Bus nur zeigen, wenn das ganze Schild frei liegt
        const k = [x + box[0], y + box[1], x + box[2], y + box[3]];
        const frei = k[0] >= 0 && k[1] >= 0 && k[2] <= breite && k[3] <= hoehe && !knoepfe.some((q) => ueberdeckung(k, q));
        el.classList.toggle('verdeckt', !frei);
        if (frei && getComputedStyle(el).display !== 'none') belegt.push(k);
      }
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    }
    beschrifte(belegt, marken, dreiecke);
  }

  // Flaechen als [links, oben, rechts, unten] in Bildpunkten
  const ueberdeckung = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const summe = (k, liste) => liste.reduce((s, q) => s + ueberdeckung(k, q), 0);
  const imVieleck = (x, y, v) => v.reduce((drin, [ax, ay], i) => {
    const [bx, by] = v[(i + 1) % v.length];
    return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !drin : drin;
  }, false);
  const schneidet = ([a, b], k) => { // grob: Punkte auf der Strecke alle 5 Bildpunkte
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5) || 1;
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n;
      const y = a[1] + ((b[1] - a[1]) * i) / n;
      if (x > k[0] - 2 && x < k[2] + 2 && y > k[1] - 1 && y < k[3] + 1) return true;
    }
    return false;
  };

  // Hallennummern und Eingangsnamen suchen sich einen Platz neben Marken, Laufweg und Knoepfen
  function beschrifte(bahnhoefe, marken, dreiecke) {
    const wege = strecken.map(([a, b]) => [aufBild(a), aufBild(b)]);
    const belegt = [...bahnhoefe, ...marken];
    const flaechen = nummern.map((n) => rahmen(n.form.map(aufBild)));
    nummern.forEach((n, nr) => {
      const form = n.form.map(aufBild);
      const [mx, my] = aufBild(n.mitte);
      const gross = Math.min(44, Math.max(14, n.gross * blick.s));
      const b = (n.zeichen * gross * 0.58) / 2;
      const h = gross * 0.4;
      const [x0, y0, x1, y1] = rahmen(form);
      const spalten = [mx, x0 + b + 2, x1 - b - 2, x0 + b - 5, x1 - b + 5, (mx + x0 + b) / 2, (mx + x1 - b) / 2];
      const zeilen = [my, y0 + h + 3, y1 - h - 3, (my + y0 + h) / 2, (my + y1 - h) / 2];
      let bester = null;
      const plaetze = spalten.flatMap((x) => zeilen.map((y) => [x, y, 0]));
      // notfalls neben der Halle, aber nicht in einer anderen
      for (const [x, y] of [[x0 - b - 3, my], [x1 + b + 3, my], [mx, y0 - h - 3], [mx, y1 + h + 3], [mx, y0 - h - 9], [x1 + b + 9, my]]) plaetze.push([x, y, 110]);
      for (const [x, y, extra] of plaetze) {
        const k = [x - b, y - h, x + b, y + h];
        const aussen = [[k[0], k[1]], [k[2], k[1]], [k[2], k[3]], [k[0], k[3]]].filter(([p, q]) => !imVieleck(p, q, form)).length;
        const preis = summe(k, belegt) * 8 + (extra ? extra + summe(k, flaechen.filter((_, i) => i !== nr)) * 8 : (imVieleck(x, y, form) ? 0 : 400) + aussen * 12)
          + (wege.some((w) => schneidet(w, k)) ? 90 : 0) + Math.hypot(x - mx, y - my) * 0.3;
        if (!bester || preis < bester.preis) bester = { preis, x, y, k };
      }
      n.el.setAttribute('transform', `translate(${bester.x.toFixed(1)} ${bester.y.toFixed(1)})`);
      // am Bildrand abgeschnittene Nummern ganz weglassen
      n.el.classList.toggle('verdeckt', bester.k[0] < -6 || bester.k[2] > breite + 6);
      n.el.style.fontSize = `${gross.toFixed(1)}px`;
      belegt.push(bester.k);
    });
    for (const e of eingaenge) {
      const [x, y] = aufBild(e.ort);
      const b = e.breit / 2;
      const seiten = [[0, -21], [0, 21], [b + 13, 0], [-b - 13, 0], [b - 12, 21], [12 - b, 21], [b - 12, -21], [12 - b, -21], [-b / 4, 21], [b / 4, 21], [-b / 2, 21], [b / 2, 21], [-b, 21], [b, 21], [0, 34], [-b / 2, 34]];
      if (!e.oben) [seiten[0], seiten[1]] = [seiten[1], seiten[0]];
      let bester = null;
      seiten.forEach(([dx, dy], i) => {
        const k = [x + dx - b, y + dy - 9, x + dx + b, y + dy + 9];
        const rand = k[0] < 2 || k[2] > breite - 2 || k[1] < 0 || k[3] > hoehe;
        const zu = rand || knoepfe.some((q) => ueberdeckung(k, q));
        const preis = (zu ? 1e6 : 0) + (summe(k, belegt) + summe(k, dreiecke)) * 10 + summe(k, flaechen) + (wege.some((w) => schneidet(w, k)) ? 60 : 0) + i * 8;
        if (!bester || preis < bester.preis) bester = { preis, dx, dy, k, zu };
      });
      e.text.setAttribute('x', bester.dx.toFixed(1));
      e.text.setAttribute('y', bester.dy);
      e.text.classList.toggle('verdeckt', bester.zu);
      if (!bester.zu) belegt.push(bester.k);
    }
    // Der Nordpfeil weicht, wenn an seiner Stelle etwas beschriftet ist
    const unten = hoehe - $('k-info').offsetHeight;
    kompass.classList.toggle('verdeckt', summe([10, unten - 68, 48, unten], belegt) > 0);
  }

  function zeichneBewegliche() {
    const fokus = document.activeElement?.dataset?.nummern; // die Marken werden neu gebaut, der Fokus soll bleiben
    beweglich.replaceChildren();
    const marken = [];
    const klein = blick.s < 0.5 ? 0.8 : 1;
    for (const p of pfeile) {
      if (p.laenge * blick.s < 34) continue;
      const [x, y] = aufBild(p.ort);
      beweglich.append(neu('path', { class: 'richtung', d: 'M-1.5 -2.5 L1.5 0 L-1.5 2.5', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${p.winkel.toFixed(0)})` }));
    }
    // Stationen, die sich auf dem Bild ueberdecken, bekommen eine gemeinsame Marke
    const gruppen = [];
    let getroffen = false;
    stationen.forEach((s) => {
      const [x, y] = aufBild(s.ort);
      const g = gruppen.find((q) => Math.hypot(q.x - x, q.y - y) < 27);
      if (g) g.nummern.push(s.nr); else gruppen.push({ x, y, nummern: [s.nr] });
    });
    for (const g of gruppen) {
      const text = g.nummern.length > 3 ? `${g.nummern[0]}, ${g.nummern[1]} …` : g.nummern.join(', ');
      const b = Math.max(28, text.length * 8.5 + 14);
      const aktiv = hervor && stationen.some((s) => g.nummern.includes(s.nr) && s.ort[0] === hervor[0] && s.ort[1] === hervor[1]);
      getroffen ||= aktiv;
      const el = neu('g', { class: `station-marke${aktiv ? ' aktiv' : ''}`, role: 'button', tabindex: 0, 'data-nummern': g.nummern.join(' '), 'aria-label': `Station ${g.nummern.join(', ')}`, transform: `translate(${g.x.toFixed(1)} ${g.y.toFixed(1)}) scale(${klein})` });
      const [w, h] = [(b / 2 + 2) * klein, 16 * klein];
      marken.push([g.x - w, g.y - h, g.x + w, g.y + h]);
      const f = 22 / klein; // Tippflaeche von 44 Bildpunkten
      el.append(neu('rect', { class: 'tipp', x: -Math.max(f, b / 2), y: -f, width: 2 * Math.max(f, b / 2), height: 2 * f }), neu('rect', { x: -b / 2, y: -14, width: b, height: 28, rx: 14 }), neu('text', { y: 0.5 }, text));
      beweglich.append(el);
      if (fokus === el.dataset.nummern) el.focus({ preventScroll: true });
    }
    if (hervor && !getroffen) {
      const [x, y] = aufBild(hervor);
      const g = neu('g', { class: 'hervor', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
      g.append(neu('path', { d: 'M0 0 C-5 -12 -15 -17 -15 -28 A15 15 0 1 1 15 -28 C15 -17 5 -12 0 0 Z' }), neu('circle', { class: 'loch', cy: -28, r: 6 }));
      beweglich.append(g);
      marken.push([x - 17, y - 45, x + 17, y + 2]);
    }
    return marken;
  }

  // ---------------------------------------------------------- Bedienung
  const finger = new Map();
  let start = null;
  let gezogen = false;
  const lage = (ev) => { const r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  const griff = () => {
    const f = [...finger.values()];
    const mitte = [f.reduce((s, p) => s + p[0], 0) / f.length, f.reduce((s, p) => s + p[1], 0) / f.length];
    return { mitte, weite: f.length > 1 ? Math.hypot(f[0][0] - f[1][0], f[0][1] - f[1][1]) : 0, blick: { ...blick } };
  };
  svg.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0 || !blick) return;
    cancelAnimationFrame(bewegung);
    if (!finger.size) gezogen = false;
    finger.set(ev.pointerId, lage(ev));
    start = griff();
  });
  svg.addEventListener('pointermove', (ev) => {
    if (!finger.has(ev.pointerId)) return;
    finger.set(ev.pointerId, lage(ev));
    const jetzt = griff();
    const dx = jetzt.mitte[0] - start.mitte[0];
    const dy = jetzt.mitte[1] - start.mitte[1];
    if (!gezogen && Math.hypot(dx, dy) < 8 && Math.abs(jetzt.weite - start.weite) < 8) return;
    if (!gezogen) { gezogen = true; try { svg.setPointerCapture(ev.pointerId); } catch { /* Zeiger schon weg */ } }
    const s = Math.min(6, Math.max(kleinste(), start.blick.s * (start.weite && jetzt.weite ? jetzt.weite / start.weite : 1)));
    // Weltpunkt unter der Griffmitte bleibt unter der Griffmitte
    const wx = (start.mitte[0] - breite / 2) / start.blick.s + start.blick.x;
    const wy = (start.mitte[1] - hoehe / 2) / start.blick.s + start.blick.y;
    setze({ s, x: wx - (jetzt.mitte[0] - breite / 2) / s, y: wy - (jetzt.mitte[1] - hoehe / 2) / s });
  });
  const los = (ev) => { finger.delete(ev.pointerId); if (finger.size) start = griff(); };
  svg.addEventListener('pointerup', los);
  svg.addEventListener('pointercancel', los);
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !svg.hasPointerCapture(ev.pointerId)) los(ev); });
  svg.addEventListener('click', (ev) => {
    if (gezogen) { gezogen = false; return; }
    const m = ev.target.closest('.station-marke');
    const h = ev.target.closest('.halle');
    if (m) beiStation(m.dataset.nummern.split(' ').map(Number));
    else if (h) beiHalle(h.dataset.halle);
    else beiLeer();
  });
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const [x, y] = lage(ev);
    zoomeUm(Math.exp(-ev.deltaY * (ev.deltaMode ? 0.05 : 0.0022) * (ev.ctrlKey ? 4 : 1)), x, y);
  }, { passive: false });
  svg.addEventListener('keydown', (ev) => {
    const m = ev.target.closest('.station-marke');
    if (m && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); beiStation(m.dataset.nummern.split(' ').map(Number)); return; }
    const h = ev.target.closest('.halle');
    if (h && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); beiHalle(h.dataset.halle); return; }
    const schub = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[ev.key];
    if (schub) setze({ s: blick.s, x: blick.x + schub[0] / blick.s, y: blick.y + schub[1] / blick.s });
    else if (ev.key === '+') zoomeUm(1.4);
    else if (ev.key === '-') zoomeUm(1 / 1.4);
    else return;
    ev.preventDefault();
  });
  $('k-plus').onclick = () => zoomeUm(1.5, undefined, undefined, true);
  $('k-minus').onclick = () => zoomeUm(1 / 1.5, undefined, undefined, true);
  $('k-alles').onclick = () => {
    const mitBahn = [96, 34];
    // Auf sehr kleinen Bildschirmen haben die Hallen Vorrang vor den Bahnhofsschildern
    zeige(GELAENDE, undefined, breite && passend(GELAENDE, 3, mitBahn).s < 0.28 ? undefined : mitBahn);
  };

  // ---------------------------------------------------------- Schalter und Legende
  $('k-oben').innerHTML = `<button type="button" id="k-legende" aria-expanded="false" aria-controls="legende">Legende</button>
    ${[['wc', 'WC'], ['essen', 'Essen'], ['garderobe', 'Garderobe']].map(([k, n]) => `<button type="button" data-ebene="${k}" aria-pressed="false">${n}</button>`).join('')}`;
  $('k-oben').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.id === 'k-legende') {
      const l = $('legende');
      l.hidden = !l.hidden;
      b.setAttribute('aria-expanded', !l.hidden);
      return;
    }
    const k = b.dataset.ebene;
    ebenen[k] = !ebenen[k];
    b.setAttribute('aria-pressed', ebenen[k]);
    svg.classList.toggle(`mit-${k}`, ebenen[k]);
    zeichne();
  });
  const hallenVon = (thema) => d.hallen.filter((h) => h.thema === thema).map((h) => h.label)
    .sort((a, b) => parseFloat(a) - parseFloat(b) || a.localeCompare(b)).join(', ');
  $('legende').innerHTML = `<ul>${d.themen.map(([k, n]) => `<li><i class="t-${k}"></i><span><b>${n}</b><br>${hallenVon(k)}</span></li>`).join('')}
    <li><i class="l-weg"></i><span><b>Laufweg</b><br>ungefähr, entlang benachbarter Hallen. Kein vermessener Fußweg.</span></li>
    <li><i class="l-eingang">▲</i><span><b>Eingang</b></span></li>
    <li><i class="l-bahn">U</i><span><b>U- oder S-Bahnhof</b><br>Meter vom nächsten Eingang, Luftlinie</span></li>
    <li><i class="l-bahn l-bus">B</i><span><b>Shuttlebus</b><br>zum Parkplatz am Olympiastadion</span></li>
    <li><i class="l-poi p-wc">WC</i><span><b>Toiletten</b></span></li>
    <li><i class="l-poi p-essen"><svg viewBox="-12 -11 24 22" aria-hidden="true"><path d="${ESSEN}"/></svg></i><span><b>Essen und Trinken</b></span></li>
    <li><i class="l-poi p-garderobe"><svg viewBox="-12 -11 24 22" aria-hidden="true"><path d="${BUEGEL}"/></svg></i><span><b>Garderobe</b></span></li>
    <li><i class="l-punkt">1</i><span><b>Gemerkte Punkte</b><br>in zeitlicher Reihenfolge</span></li></ul>
    <p>Halle 23a gehört zur Landwirtschaft. Der Pfeil „N“ zeigt nach Norden.</p>`;

  return {
    // Nach dem Einblenden oder einer Groessenaenderung aufrufen
    sichtbar() {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      knoepfe = [...document.querySelectorAll('#k-oben, .k-knoepfe, #k-info')].map((el) => {
        const q = el.getBoundingClientRect();
        return [q.left - r.left - 2, q.top - r.top - 2, q.right - r.left + 2, q.bottom - r.top + 2];
      });
      kompass.setAttribute('transform', `translate(28 ${(r.height - $('k-info').offsetHeight - 48).toFixed(0)})`);
      if ((r.width === breite && r.height === hoehe && blick && !unberuehrt)) { zeichne(); return; }
      const erstes = !blick || unberuehrt;
      breite = r.width;
      hoehe = r.height;
      kleinsteStufe = Math.min(breite / (GELAENDE[2] - GELAENDE[0]), hoehe / (GELAENDE[3] - GELAENDE[1])) * 0.4;
      if (auftrag) { const a = auftrag; auftrag = null; setze(passend(...a)); } else if (erstes) { setze(passend(GELAENDE)); unberuehrt = true; } else setze({ ...blick });
    },
    route(plan) {
      stationen = plan.schritte.map((s, i) => ({ nr: i + 1, ort: s.e.punkt })).filter((s) => s.ort);
      const linien = plan.schritte.filter((s) => s.weg).map((s) => s.weg.linie);
      const pfad = linien.map((l) => `M${l.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`).join('');
      wegRand.setAttribute('d', pfad);
      wegLinie.setAttribute('d', pfad);
      pfeile = linien.flatMap((l) => l.slice(1).map((b, i) => {
        const a = l[i];
        return { ort: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], laenge: Math.hypot(b[0] - a[0], b[1] - a[1]), winkel: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
      }));
      this.streckenPunkte = linien.flat();
      strecken = linien.flatMap((l) => l.slice(1).map((b, i) => [l[i], b]));
      if (blick) zeichne();
    },
    zurRoute() {
      if (this.streckenPunkte?.length) zeige(rahmen(this.streckenPunkte, 45), 2.2); else zeige(GELAENDE);
    },
    // Ort in den sichtbaren Teil schieben, falls Knoepfe oder Infozeile ihn verdecken
    freiMachen(ort) {
      if (!blick) return;
      const [x, y] = aufBild(ort);
      const unten = hoehe - $('k-info').offsetHeight - 110;
      const dx = x - Math.min(breite - 40, Math.max(40, x));
      const dy = y - Math.min(unten, Math.max(90, y));
      if (dx || dy) setze({ s: blick.s, x: blick.x + dx / blick.s, y: blick.y + dy / blick.s }, true);
    },
    waehleHalle(id) { hallen.forEach((g, k) => g.classList.toggle('gewaehlt', k === id)); },
    fokusHalle(id) { hallen.get(id)?.focus({ preventScroll: true }); },
    hebeHervor(e) { hervor = e?.punkt || null; if (blick) zeichne(); },
    zuPunkt(e) {
      const h = d.hallen.find((x) => x.id === e.halle);
      if (h) zeige(rahmen([...h.form, e.punkt], 70), 2);
    },
    zuHalle(id) {
      const h = d.hallen.find((x) => x.id === id);
      zeige(rahmen(h.form, $('blatt').offsetWidth < breite ? 90 : 20), 1.6);
    },
    // Halle auf der Karte angetippt: am Handy ueber das Blatt schieben, beim Schliessen zurueck
    halleOeffnen(id) {
      if ($('blatt').offsetWidth < breite) return;
      vorBlatt ||= { ...blick };
      const h = d.hallen.find((x) => x.id === id);
      zeige(rahmen(h.form, 12), blick.s);
    },
    halleSchliessen() {
      if (vorBlatt) setze(vorBlatt, true);
      vorBlatt = null;
    },
  };
}
