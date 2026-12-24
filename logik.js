// Rechenteil der App, ohne Zugriff auf die Seite. Wird von app.js und test.html benutzt.

export const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const LANG_AB = 180; // Minuten: laengere Angebote gelten nicht als feste Termine

export const wochentag = (tag) => WOCHENTAGE[new Date(Date.UTC(2027, 0, tag)).getUTCDay()];
export const minuten = (zeit) => Number(zeit.slice(0, 2)) * 60 + Number(zeit.slice(3));
export const dauer = (e) => (e.bis ? minuten(e.bis) - minuten(e.von) : 0);
export const istLang = (e) => dauer(e) >= LANG_AB;

export const falte = (text) => text.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const suchtexte = new WeakMap();
function suchtext(e, kategorien) {
  if (!suchtexte.has(e)) {
    suchtexte.set(e, falte([e.titel, e.text, e.von_wem, e.ort, e.zusatz, ...e.kat.map((k) => kategorien[k].name)].join(' ')));
  }
  return suchtexte.get(e);
}

export const istFach = (e, kategorien) => e.kat.some((k) => kategorien[k].gruppe === 'fach');

// Alle Punkte eines Tages (doppelt eingetragene nur einmal), Reihenfolge wie in den Daten: nach Beginn
export const punkteAmTag = (daten, tag) => daten.events.filter((e) => e.tage.includes(tag) && !e.doppelt);

// filter: { arten: [], halle: '', suche: '', ab: '', fach: false }
export function filtere(daten, tag, filter) {
  const kat = daten.kategorien;
  const worte = falte(filter.suche || '').split(/\s+/).filter(Boolean);
  return punkteAmTag(daten, tag).filter((e) =>
    (filter.fach || !istFach(e, kat)) &&
    (!filter.arten?.length || filter.arten.some((a) => e.kat.includes(a))) &&
    (!filter.halle || e.halle === filter.halle) &&
    // Punkte, die zur gewaehlten Zeit noch mindestens 10 Minuten laufen, bleiben sichtbar
    (!filter.ab || e.von >= filter.ab || (e.bis && minuten(e.bis) >= minuten(filter.ab) + 10)) &&
    worte.every((w) => suchtext(e, kat).includes(w)));
}

export const sortiere = (liste) => [...liste].sort((a, b) =>
  a.von.localeCompare(b.von) || (a.bis || a.von).localeCompare(b.bis || b.von) || a.titel.localeCompare(b.titel, 'de'));

// Paare fester Termine, die sich zeitlich ueberschneiden
export function ueberschneidungen(liste) {
  const fest = sortiere(liste).filter((e) => !istLang(e));
  const paare = [];
  fest.forEach((a, i) => fest.slice(i + 1).forEach((b) => {
    const gleich = a.von === b.von;
    if (gleich || (a.bis && a.bis > b.von)) paare.push([a, b]);
  }));
  return paare;
}

// ------------------------------------------------------------ Laufwege

const abstand = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function baueNetz(karte) {
  const raeume = new Map(); // Raum-ID -> Uebergaenge in diesem Raum
  const zu = (id, eintrag) => { if (!raeume.has(id)) raeume.set(id, []); raeume.get(id).push(eintrag); };
  karte.kanten.forEach(([a, b, pa, pb]) => {
    zu(a, { hier: pa, nach: b, dort: pb });
    zu(b, { hier: pb, nach: a, dort: pa });
  });
  const namen = new Map(karte.hallen.map((h) => [h.id, h.label]));
  karte.eingaenge.forEach((e) => namen.set(e.id, e.name));
  return { raeume, namen, eingaenge: new Map(karte.eingaenge.map((e) => [e.id, e.ort])) };
}

// Kuerzester Weg zwischen zwei Orten { raum, punkt }. Ergebnis: { meter, linie, raeume } oder null
export function weg(netz, von, nach) {
  if (!netz.raeume.has(von.raum) || !netz.raeume.has(nach.raum)) return null;
  if (von.raum === nach.raum) {
    return { meter: abstand(von.punkt, nach.punkt), linie: [von.punkt, nach.punkt], raeume: [von.raum] };
  }
  const draussen = von.raum === 'citycube' || nach.raum === 'citycube';
  const beste = new Map();
  let offen = [{ raum: von.raum, punkt: von.punkt, meter: 0, linie: [von.punkt], raeume: [von.raum] }];
  while (offen.length) {
    offen.sort((a, b) => a.meter - b.meter);
    const jetzt = offen.shift();
    if (jetzt.ziel) return { meter: jetzt.meter, linie: jetzt.linie, raeume: jetzt.raeume };
    const schluessel = jetzt.raum + jetzt.punkt;
    if (beste.has(schluessel)) continue;
    beste.set(schluessel, jetzt.meter);
    if (jetzt.raum === nach.raum) {
      offen.push({ ...jetzt, ziel: true, meter: jetzt.meter + abstand(jetzt.punkt, nach.punkt), linie: [...jetzt.linie, nach.punkt] });
      continue;
    }
    for (const u of netz.raeume.get(jetzt.raum)) {
      if (jetzt.raeume.includes(u.nach)) continue;
      // Durch Eingaenge nach draussen fuehrt der Weg nur zum oder vom CityCube
      if (!draussen && netz.eingaenge.has(u.nach) && u.nach !== nach.raum) continue;
      if (u.nach === 'citycube' && nach.raum !== 'citycube') continue;
      offen.push({
        raum: u.nach, punkt: u.dort, raeume: [...jetzt.raeume, u.nach],
        meter: jetzt.meter + abstand(jetzt.punkt, u.hier) + abstand(u.hier, u.dort),
        linie: [...jetzt.linie, u.hier, u.dort],
      });
    }
  }
  return null;
}

// Aufgerundet, damit eher zu viel als zu wenig Zeit eingeplant ist
export const rundeMeter = (m) => (m <= 100 ? Math.max(10, Math.ceil(m / 10) * 10) : Math.ceil(m / 50) * 50);
export const gehzeit = (meter) => Math.max(1, Math.ceil(rundeMeter(meter) / 50)); // 3 km/h = 50 m je Minute

// Tagesplan mit Wegen: [{ punkt: e, weg, minuten, luft, status }], Weg jeweils vom vorigen Ort zu diesem Punkt
export function tagesplan(netz, liste, startId) {
  let ort = netz.eingaenge.has(startId) ? { raum: startId, punkt: netz.eingaenge.get(startId) } : null;
  let vorher = null;
  let gesamt = 0;
  const schritte = sortiere(liste).map((e) => {
    const hier = e.halle && e.punkt ? { raum: e.halle, punkt: e.punkt } : null;
    const w = ort && hier ? weg(netz, ort, hier) : null;
    const s = { e, weg: w, minuten: w ? gehzeit(w.meter) : null, luft: null, status: '' };
    if (w) gesamt += w.meter;
    if (vorher) {
      if (istLang(vorher) || istLang(e) || !vorher.bis) s.status = 'offen';
      else {
        s.luft = minuten(e.von) - minuten(vorher.bis);
        s.status = s.luft < 0 ? 'ueberschneidung' : w && s.minuten > 1 && s.luft < s.minuten ? 'knapp' : 'gut';
      }
    }
    if (hier) ort = hier;
    vorher = e;
    return s;
  });
  return { schritte, meter: gesamt };
}

// ------------------------------------------------------------ Plan teilen
// Plan: { 16: ['a1b2c3', ...], ... }  <->  "16.a1b2c3.d4e5f6_17.0a1b2c"

export const planZuText = (plan) => Object.entries(plan)
  .filter(([, ids]) => ids.length)
  .map(([tag, ids]) => [tag, ...ids].join('.')).join('_');

export function textZuPlan(text, daten) {
  const bekannt = new Map(daten.events.map((e) => [e.k, e]));
  const plan = {};
  let anzahl = 0;
  let fehlend = 0;
  for (const teil of String(text).slice(0, 20000).split('_')) {
    const [tagText, ...ids] = teil.split('.');
    const tag = Number(tagText);
    if (!Number.isInteger(tag) || tag < 15 || tag > 24) continue;
    for (const k of new Set(ids)) {
      if (!/^[0-9a-z-]{1,40}$/.test(k)) continue;
      if (bekannt.get(k)?.tage.includes(tag)) { (plan[tag] ||= []).includes(k) || (plan[tag].push(k), anzahl++); } else fehlend++;
    }
  }
  return { plan, anzahl, fehlend };
}

export function fuegeZusammen(a, b) {
  const neu = {};
  for (const tag of new Set([...Object.keys(a), ...Object.keys(b)])) neu[tag] = [...new Set([...(a[tag] || []), ...(b[tag] || [])])];
  return neu;
}

export function originalLink(e) {
  const name = e.slug || encodeURIComponent(e.titel.replaceAll(' ', '-'));
  return `https://www.gruenewoche.de/de/events/programm/#eventdate--${name}--${encodeURIComponent(e.id)}`;
}

// ------------------------------------------------------------ Tickets
// Kommen einmalig ueber den Link (karten=...) und bleiben auf dem Geraet. In den Projektdateien stehen keine.
// { v: 1, fuer, karten: [{ name, nr, art, gilt, n, bits }] }, bits: n * n Module zeilenweise, 1 = dunkel, Base64url

const zuBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function vonBase64(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('kein Base64url');
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (z) => z.charCodeAt(0));
}

export function rasterZuBits(raster) { // raster: Zeilen aus 0 und 1
  const alle = raster.flat();
  const bytes = new Uint8Array(Math.ceil(alle.length / 8));
  alle.forEach((an, i) => { if (an) bytes[i >> 3] |= 128 >> (i & 7); });
  return zuBase64(bytes);
}

export function bitsZuRaster({ n, bits }) {
  const bytes = vonBase64(bits);
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => (bytes[(y * n + x) >> 3] >> (7 - ((y * n + x) & 7))) & 1));
}

// Saubere Kopie nur mit den bekannten Feldern, oder null, sobald etwas nicht stimmt
export function pruefeKarten(roh) {
  const text = (t, pflicht) => (t === undefined && !pflicht) || (typeof t === 'string' && t.length <= 80 && (!pflicht || t.trim() !== ''));
  if (roh?.v !== 1 || !text(roh.fuer) || !Array.isArray(roh.karten) || !roh.karten.length || roh.karten.length > 6) return null;
  const karten = [];
  for (const k of roh.karten) {
    if (!k || !text(k.name, true) || !text(k.nr, true) || !text(k.art) || !text(k.gilt)) return null;
    if (!Number.isInteger(k.n) || k.n < 21 || k.n > 177 || (k.n - 17) % 4) return null;
    try { if (vonBase64(k.bits).length !== Math.ceil((k.n * k.n) / 8)) return null; } catch { return null; }
    karten.push({ name: k.name.trim(), nr: k.nr.trim(), art: (k.art || '').trim(), gilt: (k.gilt || '').trim(), n: k.n, bits: k.bits });
  }
  return { v: 1, fuer: (roh.fuer || '').trim(), karten };
}

export const kartenZuText = (wert) => zuBase64(new TextEncoder().encode(JSON.stringify(wert)));
export function textZuKarten(text) {
  try {
    if (text.length > 60000) return null;
    return pruefeKarten(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(vonBase64(text))));
  } catch { return null; }
}

// SVG-Pfad: je Zeile ein Rechteck pro Folge dunkler Module, mit rand hellen Modulen rundum
export function rasterPfad(raster, rand = 4) {
  let pfad = '';
  raster.forEach((zeile, y) => {
    for (let x = 0; x < zeile.length; x++) {
      if (!zeile[x]) continue;
      const von = x;
      while (zeile[x + 1]) x++;
      pfad += `M${von + rand} ${y + rand}h${x - von + 1}v1h-${x - von + 1}z`;
    }
  });
  return pfad;
}
