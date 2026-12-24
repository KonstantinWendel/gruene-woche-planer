import {
  wochentag, istLang, istFach, punkteAmTag, filtere, sortiere, ueberschneidungen, baueNetz, tagesplan, rundeMeter,
  planZuText, textZuPlan, fuegeZusammen, originalLink,
  pruefeKarten, textZuKarten, bitsZuRaster, rasterPfad,
} from './logik.js';
import { baueKarte } from './karte.js';

const $ = (id) => document.getElementById(id);
const TAGE = [15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
const ANSICHTEN = ['programm', 'meintag', 'karte', 'infos', 'tickets'];
const BREIT = matchMedia('(min-width: 1000px)');
const RUHIG = matchMedia('(prefers-reduced-motion: reduce)');

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const symbol = (name, klasse = '') => `<svg class="i ${klasse}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const datumLang = (t) => `${wochentag(t)}, ${t}.\u00a0Januar`;
const datumKurz = (t) => `${wochentag(t).slice(0, 2)}\u00a0${t}.01.`;
const schluss = (t) => (t === 22 ? 20 : 18);

const TAGESHINWEISE = {
  15: ['Bundeshengstschau der Sportponys'],
  16: ['Bundeshengstschau der Sportponys', 'Reiterstaffel der Bundespolizei', 'Gefährdete Nutztierrasse des Jahres im Vorführring (Halle 25)'],
  17: ['Bundeshengstschau der Sportponys', 'Reiterstaffel der Bundespolizei'],
  22: ['Heute bis 20 Uhr geöffnet', 'Reitturnier Hippologica, im Ticket enthalten'],
  23: ['Heute fährt kein Shuttlebus vom Parkplatz am Olympiastadion', 'Reitturnier Hippologica, im Ticket enthalten'],
  24: ['Reitturnier Hippologica, im Ticket enthalten'],
};

// ------------------------------------------------------------ Speicher auf dem Geraet

const speicher = {
  geht: true,
  lies(name, sonst) {
    try { return JSON.parse(localStorage.getItem(name)) ?? sonst; } catch { return sonst; }
  },
  schreib(name, wert) {
    try { localStorage.setItem(name, JSON.stringify(wert)); this.geht = true; } catch { this.geht = false; }
  },
};

// ------------------------------------------------------------ Zustand

let daten;
let karteDaten;
let netz;
let karte;
let nachK;
let plan = {};
let fremd = 0; // gemerkte Punkte, die es im Programm nicht mehr gibt
// punkt: Kennung des gezeigten Programmpunkts, gruppe: mehrere Punkte an derselben Stelle der Karte
const z = {
  tag: 15, ansicht: 'programm', start: 'sued', halle: null, punkt: null, gruppe: [], filter: null,
};
const leererFilter = () => ({ arten: [], halle: '', suche: '', ab: '', fach: false });
z.filter = leererFilter();
const rollen = {}; // Scrollstand je Ansicht

const gemerkt = (tag = z.tag) => sortiere((plan[tag] || []).map((k) => nachK.get(k)).filter(Boolean));
const istGemerkt = (e) => (plan[z.tag] || []).includes(e.k);
const hallenName = (id) => {
  const label = netz.namen.get(id);
  return /^\d/.test(label) ? `Halle ${label}` : label;
};

function ladePlan() {
  const roh = speicher.lies('gw27-plan', {});
  plan = {};
  fremd = 0;
  for (const t of TAGE) {
    if (!Array.isArray(roh?.[t])) continue;
    plan[t] = [...new Set(roh[t])].filter((k) => nachK.get(k)?.tage.includes(t));
    fremd += roh[t].length - plan[t].length;
  }
}

function planGeaendert() {
  speicher.schreib('gw27-plan', plan);
  z.gruppe = [];
  zeigeZahlen();
  zeigeMeinTag();
  karte.route(planHeute());
  zeigeKartenInfo();
}

const planHeute = () => tagesplan(netz, gemerkt(), z.start);

function setzePunkt(k, an, tag = z.tag) {
  const liste = (plan[tag] || []).filter((x) => x !== k);
  plan[tag] = an ? [...liste, k] : liste;
  planGeaendert();
  if (tag !== z.tag) return;
  document.querySelectorAll(`[data-merken="${CSS.escape(k)}"]`).forEach((b) => setzeMerkKnopf(b, an));
  document.querySelectorAll(`.punkt[data-k="${CSS.escape(k)}"]`).forEach((p) => p.classList.toggle('gemerkt', an));
}

function entferne(k) {
  const { tag } = z;
  setzePunkt(k, false);
  $('meintag-titel').focus({ preventScroll: true });
  melde(`Entfernt: ${titelTeile(nachK.get(k))[1]}`, 'Rückgängig', () => setzePunkt(k, true, tag));
}

// ------------------------------------------------------------ Adresse (#tag=...&ansicht=...)

function adresse() {
  const p = new URLSearchParams();
  p.set('tag', `2027-01-${z.tag}`);
  p.set('ansicht', z.ansicht);
  if (z.halle) p.set('halle', z.halle);
  if (z.punkt) p.set('punkt', z.punkt);
  return `#${p}`;
}
const schreibeAdresse = (neu) => history[neu ? 'pushState' : 'replaceState'](null, '', adresse());

function liesAdresse() {
  const p = new URLSearchParams(location.hash.slice(1));
  const tag = Number(/^2027-01-(\d\d)$/.exec(p.get('tag') || '')?.[1]);
  if (TAGE.includes(tag)) z.tag = tag;
  if (ANSICHTEN.includes(p.get('ansicht'))) z.ansicht = p.get('ansicht');
  const halle = p.get('halle');
  z.halle = karteDaten.hallen.some((h) => h.id === halle) ? halle : null;
  const e = nachK.get(p.get('punkt'));
  z.punkt = e?.tage.includes(z.tag) ? e.k : null;
  return p.get('plan');
}

// ------------------------------------------------------------ Wechsel von Tag und Ansicht

function geheZu(ansicht, { neu = true, oben = true } = {}) {
  rollen[z.ansicht] = scrollY;
  z.ansicht = ansicht;
  z.gruppe = [];
  meldungWeg();
  if (ansicht !== 'karte' && !BREIT.matches) { z.halle = null; }
  if (neu) schreibeAdresse(true);
  zeigeAnsicht();
  if (ansicht === 'karte' && !BREIT.matches) scrollTo(0, 0);
  else scrollTo(0, oben ? 0 : rollen[ansicht] || 0);
}

function waehleTag(tag) {
  if (!TAGE.includes(tag) || tag === z.tag) return;
  z.tag = tag;
  z.punkt = null;
  z.gruppe = [];
  z.filter.halle = '';
  speicher.schreib('gw27-tag', tag);
  schreibeAdresse(false);
  zeigeAlles();
  if (!['infos', 'tickets'].includes(z.ansicht)) scrollTo(0, 0);
}

function zeigeAnsicht() {
  document.body.dataset.ansicht = z.ansicht;
  // Am PC ist die Karte immer sichtbar, links steht dann das Programm
  const links = z.ansicht === 'karte' ? 'programm' : z.ansicht;
  for (const a of ['programm', 'meintag', 'infos', 'tickets']) $(`v-${a}`).hidden = a !== links;
  document.querySelectorAll('.bereiche button').forEach((b) => {
    const an = b.dataset.ansicht === (BREIT.matches ? links : z.ansicht);
    if (an) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  groessen();
  zeigeBlatt();
  zeigeKartenInfo();
  karte.sichtbar();
  karte.hebeHervor(z.punkt ? nachK.get(z.punkt) : null);
}

function zeigeAlles() {
  zeigeTage();
  zeigeProgramm();
  zeigeMeinTag();
  karte.route(planHeute());
  zeigeAnsicht();
}

function zeigeTage() {
  const leiste = $('tage');
  if (!leiste.children.length) {
    leiste.innerHTML = TAGE.map((t) => `<button type="button" class="tag" data-tag="${t}">
      <span class="wt" aria-hidden="true">${wochentag(t).slice(0, 2)}</span><b aria-hidden="true">${t}</b>
      <span class="nur-vorlesen">${datumLang(t)}</span><span class="zaehler" hidden></span></button>`).join('');
  }
  leiste.querySelectorAll('.tag').forEach((b) => {
    if (Number(b.dataset.tag) === z.tag) b.setAttribute('aria-current', 'date'); else b.removeAttribute('aria-current');
  });
  zeigeZahlen();
  const an = leiste.querySelector('[aria-current]');
  leiste.scrollTo({ left: an.offsetLeft - (leiste.clientWidth - an.offsetWidth) / 2, behavior: RUHIG.matches ? 'auto' : 'smooth' });
}

function zeigeZahlen() {
  document.querySelectorAll('.tag').forEach((b) => {
    const n = (plan[b.dataset.tag] || []).length;
    const a = b.querySelector('.zaehler');
    a.hidden = !n;
    a.innerHTML = `${n}<span class="nur-vorlesen"> gemerkt</span>`;
  });
  const n = (plan[z.tag] || []).length;
  $('zahl-meintag').hidden = !n;
  $('zahl-meintag').innerHTML = `${n}<span class="nur-vorlesen"> gemerkt</span>`;
  if ($('leiste')) {
    $('leiste').hidden = !n;
    $('leiste-text').textContent = n ? `${n === 1 ? '1 Punkt' : `${n} Punkte`} für ${datumKurz(z.tag)} gemerkt` : '';
  }
}

// ------------------------------------------------------------ Bausteine

// "Sachsen präsentiert | Titel" -> ["Sachsen präsentiert", "Titel"]
// Nur fuer die Anzeige: gerade Anfuehrungszeichen aus den Daten werden typografisch
const anfuehrung = (t) => t.replace(/"([^"]*)"/g, '„$1“');
function titelTeile(e) {
  const m = /^(.{3,60}?präsentiert)\s*(?:\||:|I(?= ))\s*(.+)$/i.exec(e.titel);
  return (m ? [m[1], m[2]] : ['', e.titel]).map(anfuehrung);
}

const zeitText = (e) => (e.bis ? `${e.von} bis ${e.bis}\u00a0Uhr` : `ab ${e.von}\u00a0Uhr`);
const ortText = (e) => `<b>${esc(e.ort).replace('Halle ', 'Halle&nbsp;')}</b>${e.zusatz ? ` · ${esc(e.zusatz)}` : ''}`;
const uhr = (e) => `<p class="uhr"><b>${e.von}</b> ${e.bis ? `bis ${e.bis}` : 'Ende offen'}</p>`;
const merkText = (an) => `${symbol('merken')}${an ? 'Gemerkt' : 'Merken'}`;
function setzeMerkKnopf(b, an) {
  b.innerHTML = merkText(an);
  b.setAttribute('aria-pressed', an);
}
const merkKnopf = (e, titelId = '') => `<button type="button" class="merken" data-merken="${esc(e.k)}" aria-pressed="${istGemerkt(e)}"${titelId ? ` aria-describedby="${titelId}"` : ''}>${merkText(istGemerkt(e))}</button>`;

const KURZ = { musik: 'Musik', familie: 'Familie', tier: 'Tiere', buehne: 'Bühne' };
const artName = (k) => KURZ[k] || daten.kategorien[k].name;
const ARTEN = () => Object.keys(daten.kategorien).filter((k) => daten.kategorien[k].gruppe === 'art');
function arten(e) {
  const hatShow = e.kat.some((k) => k === 'koch' || k === 'musik');
  return e.kat.filter((k) => !(k === 'buehne' && hatShow) && daten.kategorien[k].gruppe !== 'hinweis').map(artName).join(' · ');
}
function bedingung(e) {
  const t = [e.kat.includes('anmeldung') && 'Anmeldung nötig', e.kat.includes('kosten') && 'kostet extra'].filter(Boolean).join(', ');
  return t && `<p class="bedingung">${t[0].toUpperCase()}${t.slice(1)}</p>`;
}

// Inhalt einer Zeile. wo: eindeutiger Zusatz fuer die Kennungen. Ersatztexte aus den Daten (e.ersatz)
// wiederholen nur Art und Veranstalter und entfallen deshalb
function inhalt(e, wo, warnung = '') {
  const [rubrik, titel] = titelTeile(e);
  const id = `${wo}-${esc(e.k)}`;
  return `<div class="eintrag">
    <h4><button type="button" class="titel" id="t-${id}" data-klapp aria-expanded="false" aria-controls="m-${id}"><span>${esc(titel)}</span>${symbol('runter')}</button></h4>
    <p class="ort">${ortText(e)}</p>
    ${warnung}
    ${e.ersatz ? '' : `<p class="kurz">${esc(anfuehrung(e.text))}</p>`}
    ${bedingung(e)}
    <div class="mehr" id="m-${id}" hidden>
      ${rubrik ? `<p>${esc(rubrik)}</p>` : ''}
      ${e.von_wem ? `<p>Veranstalter: ${esc(e.von_wem)}</p>` : ''}
      ${e.bis ? '' : '<p>Das Ende steht nicht eindeutig im Messeprogramm.</p>'}
      <div class="links">
        ${e.punkt ? `<button type="button" data-zeige="${esc(e.k)}">Auf der Karte</button>` : ''}
        <a href="${esc(originalLink(e))}" target="_blank" rel="noopener noreferrer">Im Messeprogramm<span class="nur-vorlesen"> ansehen (öffnet eine neue Seite)</span></a>
      </div>
    </div>
    <div class="fuss"><p class="arten">${esc(arten(e))}</p>${wo === 'm'
      ? `<button type="button" data-entferne="${esc(e.k)}" aria-describedby="t-${id}">Entfernen</button>` : merkKnopf(e, `t-${id}`)}</div>
  </div>`;
}

const eintrag = (e, wo = 'p') => `<article class="punkt${istGemerkt(e) ? ' gemerkt' : ''}" data-k="${esc(e.k)}">${uhr(e)}${inhalt(e, wo)}</article>`;

function klappe(k) {
  const b = k.querySelector('[data-klapp]');
  const auf = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', auf);
  k.classList.toggle('offen', auf);
  k.querySelector('.mehr').hidden = !auf;
}

// ------------------------------------------------------------ Programm

function hinweise() {
  const liste = TAGESHINWEISE[z.tag] || [];
  if (liste.length < 2) return liste.map((h) => `<p class="unterzeile">${esc(h)}</p>`).join('');
  return `<details class="besonders"><summary><span>${esc(liste[0])}</span><b></b></summary>
    <ul>${liste.slice(1).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></details>`;
}

// Einmal je Tag: Geruest mit Suche und Schnellfiltern. Zahlen und Liste kommen aus zeigeTreffer
function zeigeProgramm() {
  $('v-programm').innerHTML = `
    <h2 id="programm-titel" tabindex="-1">${datumLang(z.tag)}</h2>
    <p class="unterzeile">Geöffnet von 10 bis ${schluss(z.tag)}&nbsp;Uhr</p>
    ${hinweise()}
    ${speicher.lies('gw27-begruesst', false) ? '' : '<div class="einstieg"><p>Tag wählen, Punkte merken, auf der Karte ansehen.</p><button type="button" data-tat="einstieg-weg">Ausblenden</button></div>'}
    <div role="search">
      <div class="suche">${symbol('suche')}<label class="nur-vorlesen" for="f-suche">Programm durchsuchen</label>
        <input id="f-suche" type="search" placeholder="Suchen, z. B. Wein" value="${esc(z.filter.suche)}" autocomplete="off" enterkeyhint="search"></div>
      <div class="reiter" id="arten" role="group" aria-label="Art des Programms">
        ${['', ...ARTEN()].map((k) => `<button type="button" data-art="${k}">${k ? esc(artName(k)) : 'Alle'} <small></small></button>`).join('')}
      </div>
      <div class="trefferzeile"><p id="f-zahl" role="status"></p>
        <button type="button" id="f-auf" aria-haspopup="dialog">Mehr Filter</button></div>
      <div class="aktiv" id="f-aktiv" hidden></div>
    </div>
    <div id="treffer"></div>
    <div class="leiste" id="leiste" hidden><p id="leiste-text" role="status"></p><button type="button" data-gehe="meintag">Mein Tag</button></div>`;
  zeigeTreffer();
  zeigeZahlen();
}

const zahlText = (n) => (n === 1 ? '1 Programmpunkt' : `${n} Programmpunkte`);

function zeigeTreffer() {
  const f = z.filter;
  const liste = filtere(daten, z.tag, f);
  document.querySelectorAll('#arten button').forEach((b) => {
    const { art } = b.dataset;
    const n = filtere(daten, z.tag, { ...f, arten: art ? [art] : [] }).length;
    const an = art ? f.arten.includes(art) : !f.arten.length;
    b.setAttribute('aria-pressed', an);
    b.querySelector('small').textContent = n;
    b.hidden = !!art && !n && !an;
  });
  $('f-zahl').textContent = zahlText(liste.length);
  $('f-zeigen').textContent = liste.length ? `${liste.length === 1 ? '1 Punkt' : `${liste.length} Punkte`} zeigen` : 'Schließen';
  const marken = [
    f.arten.length > 1 && ['arten', f.arten.map(artName).join(', ')],
    f.halle && ['halle', hallenName(f.halle)],
    f.ab && ['ab', `Ab ${f.ab}\u00a0Uhr`],
    f.fach && ['fach', 'Mit Fachprogramm'],
  ].filter(Boolean);
  $('f-auf').textContent = marken.length ? `Mehr Filter (${marken.length})` : 'Mehr Filter';
  $('f-aktiv').hidden = !marken.length;
  $('f-aktiv').innerHTML = marken.map(([k, t]) => `<button type="button" data-ohne="${k}" aria-label="Filter entfernen: ${esc(t)}">${esc(t)}${symbol('zu')}</button>`).join('');
  if (!liste.length) {
    $('treffer').innerHTML = `<div class="leer"><h3>Nichts gefunden</h3><p>Zu dieser Auswahl gibt es am ${datumLang(z.tag)} keinen Programmpunkt.</p>
      <button type="button" class="haupt" data-tat="filter-weg">Filter zurücksetzen</button></div>`;
    return;
  }
  const stunden = new Map();
  for (const e of liste) {
    const s = Number(e.von.slice(0, 2));
    if (!stunden.has(s)) stunden.set(s, []);
    stunden.get(s).push(e);
  }
  $('treffer').innerHTML = [...stunden].map(([s, punkte]) => `<section><h3 class="stunde">Ab ${s}&nbsp;Uhr</h3>${punkte.map((e) => eintrag(e)).join('')}</section>`).join('');
}

// Auswahl im Blatt "Mehr Filter" passend zum Tag
function fuelleFilter() {
  const f = z.filter;
  const hallen = new Map();
  for (const e of punkteAmTag(daten, z.tag)) if (e.halle && (f.fach || !istFach(e, daten.kategorien))) hallen.set(e.halle, (hallen.get(e.halle) || 0) + 1);
  if (f.halle && !hallen.has(f.halle)) hallen.set(f.halle, 0);
  const heute = new Date();
  const istHeute = heute.getFullYear() === 2027 && heute.getMonth() === 0 && heute.getDate() === z.tag;
  const jetzt = `${String(heute.getHours()).padStart(2, '0')}:${String(heute.getMinutes()).padStart(2, '0')}`;
  const zeiten = Array.from({ length: schluss(z.tag) - 10 }, (_, i) => `${10 + i}:00`).slice(1);
  const wahl = (wert, text, an) => `<option value="${esc(wert)}"${an ? ' selected' : ''}>${esc(text)}</option>`;
  $('f-halle').innerHTML = wahl('', 'Alle Hallen', !f.halle) + karteDaten.hallen.filter((h) => hallen.has(h.id))
    .sort((a, b) => parseFloat(a.label) - parseFloat(b.label) || a.label.localeCompare(b.label)).map((h) => wahl(h.id, `${hallenName(h.id)} (${hallen.get(h.id)})`, h.id === f.halle)).join('');
  $('f-ab').innerHTML = wahl('', 'Ganzer Tag', !f.ab) + (istHeute ? wahl(jetzt, 'Ab jetzt', f.ab && !zeiten.includes(f.ab)) : '') + zeiten.map((t) => wahl(t, `Ab ${t} Uhr`, t === f.ab)).join('');
  $('f-fach').checked = f.fach;
  $('f-arten').innerHTML = ARTEN().map((k) => `<label class="haken"><input type="checkbox" name="art" value="${k}"${f.arten.includes(k) ? ' checked' : ''}>${esc(artName(k))}</label>`).join('');
}

// ------------------------------------------------------------ Mein Tag

const wegText = (s) => {
  if (!s.weg) return '';
  const r = s.weg.raeume;
  if (r.length === 1) return s.weg.meter < 15 ? 'Am selben Ort, kein Weg nötig.' : `In derselben Halle, etwa ${rundeMeter(s.weg.meter)} m.`;
  const ueber = r.slice(1, -1).map((id) => netz.namen.get(id));
  const nurHallen = ueber.length && ueber.every((n) => /^\d/.test(n));
  const mit = (id, bei, sonst) => `${/^Halle/.test(hallenName(id)) ? bei : sonst} ${hallenName(id)}`;
  return `${mit(r[0], 'Von', 'Vom')} ${mit(r.at(-1), 'nach', 'zum')}${ueber.length ? `: über ${nurHallen ? `Halle ${ueber.join(', ')}` : ueber.join(', ')}` : ''}. Etwa ${rundeMeter(s.weg.meter)} m, rund ${s.minuten} ${s.minuten === 1 ? 'Minute' : 'Minuten'}.`;
};

// Kurzfassung fuer die Zeitachse, der ganze Satz steht im Ausdruck
function wegKurz(s) {
  if (!s.weg) return '';
  const r = s.weg.raeume;
  const meter = `etwa ${rundeMeter(s.weg.meter)}\u00a0m`;
  if (r.length === 1) return s.weg.meter < 15 ? 'Am selben Ort' : `In derselben Halle · ${meter}`;
  const ueber = r.slice(1, -1).map((id) => netz.namen.get(id));
  return `${s.minuten}\u00a0Min. · ${meter}${ueber.length ? ` · über ${ueber.every((n) => /^\d/.test(n)) ? 'Halle\u00a0' : ''}${ueber.join(', ')}` : ''}`;
}

const luftText = (s) => {
  if (s.status === 'offen') return 'Zeit frei einteilbar';
  if (s.status !== 'gut') return '';
  if (!s.luft) return 'Es geht direkt weiter';
  const std = Math.floor(s.luft / 60);
  return `${std ? `${std} Std.${s.luft % 60 ? ` ${s.luft % 60} Min.` : ''}` : `${s.luft} Min.`} Zeit dazwischen`;
};

function zeitUrteil(s) {
  if (s.status === 'ueberschneidung') return ['warn', 'Achtung: Dieser Punkt beginnt, bevor der vorige zu Ende ist.'];
  if (s.status === 'knapp') return ['warn', s.luft ? `Das wird knapp: nur ${s.luft} Minuten Zeit dazwischen.` : 'Das wird knapp: Der nächste Punkt beginnt sofort danach.'];
  if (s.status === 'gut') return ['gut', s.luft ? `${s.luft >= 60 ? `${Math.floor(s.luft / 60)} Std.${s.luft % 60 ? ` ${s.luft % 60} Min.` : ''}` : `${s.luft} Minuten`} Zeit dazwischen, das reicht.` : 'Es geht direkt weiter.'];
  if (s.status === 'offen') return ['', 'Mindestens einer der beiden Punkte läuft länger. Die Zeit dafür lässt sich frei einteilen.'];
  return ['', ''];
}

const startWahl = () => karteDaten.eingaenge.map((e) => `<option value="${e.id}"${e.id === z.start ? ' selected' : ''}>${esc(e.name)}</option>`).join('');

function zeigeMeinTag() {
  const t = planHeute();
  const andere = TAGE.filter((x) => x !== z.tag && plan[x]?.length);
  const paare = ueberschneidungen(gemerkt());
  const hinweisSpeicher = speicher.geht ? '' : '<p class="hinweis warn">Dieser Browser speichert den Plan nicht dauerhaft. Mit „Plan teilen“ lässt sich der Link sichern.</p>';
  const hinweisFremd = fremd ? `<p class="hinweis">${fremd === 1 ? 'Ein gemerkter Punkt steht' : `${fremd} gemerkte Punkte stehen`} nicht mehr im Messeprogramm und ${fremd === 1 ? 'wurde' : 'wurden'} entfernt.</p>` : '';
  const teilen = '<button type="button" data-tat="teilen">Plan teilen</button>';
  const n = t.schritte.length;
  let html = `<h2 id="meintag-titel" tabindex="-1">Mein Tag</h2><p class="unterzeile">${datumLang(z.tag)}${n ? `<br>${n === 1 ? '1 Punkt' : `${n} Punkte`}${t.meter ? `, Laufweg etwa ${rundeMeter(t.meter)}&nbsp;m` : ''}` : ''}</p>${hinweisSpeicher}${hinweisFremd}`;
  if (!n) {
    html += `<div class="leer"><h3>Noch nichts gemerkt</h3><p>Im Programm bei einem Punkt auf „Merken“ tippen. Er steht dann hier, mit Uhrzeit und Laufweg.</p>
      <button type="button" class="haupt" data-gehe="programm">Zum Programm</button></div>`;
  } else {
    html += `<div class="aktionen"><button type="button" class="haupt" data-tat="route">Auf der Karte</button><button type="button" data-tat="drucken">Drucken</button>${teilen}</div>`;
    const warnung = t.schritte.map((s) => {
      const vor = paare.filter(([, b]) => b === s.e).map(([a]) => a);
      if (vor.length) return vor.map((a) => (a.von === s.e.von ? `Beginnt zur selben Zeit wie „${titelTeile(a)[1]}“.` : `Beginnt, bevor „${titelTeile(a)[1]}“ um ${a.bis}\u00a0Uhr endet.`)).join(' ');
      return s.status === 'knapp' ? zeitUrteil(s)[1] : '';
    });
    if (paare.length) {
      const erste = t.schritte.findIndex((s) => paare.some(([, b]) => b === s.e));
      html += `<button type="button" class="warnzeile" data-hin="${erste + 1}">${symbol('achtung')}${paare.length === 1 ? 'Zwei Punkte überschneiden sich' : 'Einige Punkte überschneiden sich'}</button>`;
    }
    html += `<ol class="ablauf"><li class="startpunkt"><label for="start">Start</label><div><select id="start">${startWahl()}</select></div></li>`;
    t.schritte.forEach((s, i) => {
      const luft = luftText(s);
      html += `<li class="weg">${symbol('gehen')}<div><p><span class="nur-vorlesen">Laufweg: </span>${wegKurz(s) || 'Für diesen Weg fehlt ein genauer Ort.'}</p>${luft ? `<p>${luft}</p>` : ''}</div></li>
        <li class="station" id="station-${i + 1}">${uhr(s.e)}<span class="nr"><span class="nur-vorlesen">Station </span>${i + 1}</span>${inhalt(s.e, 'm', warnung[i] ? `<p class="achtung">${symbol('achtung')}<span>${esc(warnung[i])}</span></p>` : '')}</li>`;
    });
    html += `</ol>${t.meter ? '<p class="klein">Die Laufwege sind ungefähr, entlang benachbarter Hallen und bei gemütlichem Tempo (etwa 3&nbsp;km/h).</p>' : ''}`;
  }
  if (andere.length) {
    html += `<h3 class="weitere">Weitere geplante Tage</h3><div class="links">${andere.map((x) => `<button type="button" data-tag="${x}">${datumKurz(x)} (${plan[x].length})</button>`).join('')}${n ? '' : teilen}</div>`;
  }
  $('v-meintag').innerHTML = html;
}

function fuelleDruck() {
  const t = planHeute();
  $('druck').innerHTML = `<h1>Grüne Woche 2027: Unser Tag am ${datumLang(z.tag)}</h1>
    <p>Messe Berlin, geöffnet von 10 bis ${schluss(z.tag)} Uhr. Start: ${esc(netz.namen.get(z.start))}.</p>
    ${t.schritte.length ? t.schritte.map((s, i) => {
      const [rubrik, titel] = titelTeile(s.e);
      const [art, urteil] = zeitUrteil(s);
      const w = wegText(s);
      return `<div class="d-punkt">${w ? `<p class="d-weg">Weg: ${esc(w)}${art === 'warn' ? ` ${esc(urteil)}` : ''}</p>` : ''}
        <div class="d-zeile"><p class="d-zeit">${s.e.von}${s.e.bis ? `<br>bis ${s.e.bis}` : ''}</p><div><h2>${i + 1}. ${esc(titel)}</h2>
        <p>${ortText(s.e)}${rubrik ? ` · ${esc(rubrik)}` : ''}</p><p>${esc(s.e.text)}</p></div></div></div>`;
    }).join('') : '<p>Für diesen Tag ist noch nichts gemerkt.</p>'}
    <p class="d-fuss">Private, inoffizielle Planungshilfe, Stand ${standText()}. Laufwege ungefähr. Maßgeblich ist gruenewoche.de/de/events/programm.</p>`;
}

const standText = () => {
  const [d, u] = daten.stand.split('T');
  return `${d.split('-').reverse().join('.')}, ${u.slice(0, 5)} Uhr`;
};

// ------------------------------------------------------------ Karte: Hallen-Blatt und Infozeile

function zeigeBlatt() {
  const blatt = $('blatt');
  karte.waehleHalle(z.halle);
  blatt.style.transform = '';
  if (!z.halle) { blatt.hidden = true; blatt.innerHTML = ''; return; }
  const h = karteDaten.hallen.find((x) => x.id === z.halle);
  const alle = punkteAmTag(daten, z.tag).filter((e) => e.halle === h.id);
  const fach = alle.filter((e) => istFach(e, daten.kategorien));
  const frei = alle.filter((e) => !fach.includes(e));
  blatt.innerHTML = `<div class="blatt-kopf"><div><h2 id="blatt-titel" tabindex="-1">${esc(hallenName(h.id))}</h2><p>${esc(h.info)}</p></div>
      <button type="button" data-tat="blatt-zu">Schließen</button></div>
    <div class="blatt-inhalt"><h3 class="stunde">${datumLang(z.tag)}</h3>
    ${frei.length ? frei.map((e) => eintrag(e, 'h')).join('') : `<p>An diesem Tag stehen für diese Halle keine ${fach.length ? 'allgemeinen ' : ''}Programmpunkte im Kalender.${h.thema === 'sonst' ? '' : ' Die Stände können trotzdem besucht werden.'}</p>`}
    ${fach.length ? `<h3 class="stunde">Fach- und Schulprogramm</h3>${fach.map((e) => eintrag(e, 'h')).join('')}` : ''}</div>`;
  blatt.hidden = false;
}

function oeffneHalle(id) {
  z.halle = id;
  z.punkt = null;
  z.gruppe = [];
  schreibeAdresse(false);
  zeigeBlatt();
  karte.hebeHervor(null);
  zeigeKartenInfo();
  karte.halleOeffnen(id);
  $('blatt-titel').focus({ preventScroll: true });
}

function schliesseBlatt() {
  const id = z.halle;
  z.halle = null;
  schreibeAdresse(false);
  zeigeBlatt();
  karte.halleSchliessen();
  karte.fokusHalle(id);
}

function zeigeAufKarte(k) {
  z.punkt = k;
  z.halle = null;
  z.gruppe = [];
  if (BREIT.matches) { schreibeAdresse(false); zeigeAnsicht(); } else geheZu('karte');
  karte.zuPunkt(nachK.get(k));
}

function zeigeHalleAufKarte(id) {
  z.punkt = null;
  z.halle = id;
  if (BREIT.matches) { schreibeAdresse(false); zeigeAnsicht(); } else geheZu('karte');
  karte.zuHalle(id);
}

// Nummer auf der Karte angetippt. Liegen mehrere Punkte an einer Stelle, kommt erst eine Auswahl
function zeigeStation(nummern) {
  const schritte = planHeute().schritte;
  const punkte = nummern.map((n) => schritte[n - 1].e.k);
  z.halle = null;
  z.gruppe = punkte.length > 1 ? punkte : [];
  z.punkt = punkte.length > 1 ? null : punkte[0];
  rollen.woher = null;
  schreibeAdresse(false);
  zeigeBlatt();
  zeigeKartenInfo();
  karte.hebeHervor(nachK.get(punkte[0]));
  karte.freiMachen(nachK.get(punkte[0]).punkt);
}

function zeigeKartenInfo() {
  const e = z.punkt && nachK.get(z.punkt);
  const t = planHeute();
  const nummer = (k) => t.schritte.findIndex((s) => s.e.k === k) + 1;
  if (e) {
    const nr = nummer(e.k);
    const zurueck = rollen.woher && !BREIT.matches;
    $('k-info').innerHTML = `<div class="k-punkt"><div>${uhr(e)}${nr ? `<span class="nr"><span class="nur-vorlesen">Station </span>${nr}</span>` : ''}</div>
      <div><h3>${esc(titelTeile(e)[1])}</h3><p class="ort">${ortText(e)}${e.genau === 1 ? ' (Stelle ungefähr)' : ''}</p>
      <div class="links">${merkKnopf(e)}<button type="button" data-tat="punkt-weg">${zurueck ? 'Zurück' : 'Schließen'}</button></div></div></div>`;
    return;
  }
  if (z.gruppe.length) {
    $('k-info').innerHTML = `<div class="k-liste">${z.gruppe.map((k) => `<button type="button" class="k-zeile" data-station="${nummer(k)}"><span class="nr">${nummer(k)}</span><span>${esc(titelTeile(nachK.get(k))[1])}<small>${zeitText(nachK.get(k))}</small></span>${symbol('rechts')}</button>`).join('')}</div>`;
    return;
  }
  $('k-info').innerHTML = t.schritte.length
    ? `<button type="button" class="k-zeile" data-gehe="meintag"><span>Mein Tag, ${datumKurz(z.tag)}<small>${t.schritte.length === 1 ? '1 Punkt' : `${t.schritte.length} Punkte`}, Laufweg etwa ${rundeMeter(t.meter)}&nbsp;m</small></span>${symbol('rechts')}</button>`
    : '<p>Halle antippen: Programm der Halle</p>';
}

// ------------------------------------------------------------ Infos

function zeigeInfos() {
  const tipps = [
    ['1', 'Blumenhalle', 'Halle 1.2a', 'Blumen und Gärten, Motto 2027: „Blooming Holidays“'],
    ['3', 'ErlebnisBauernhof', 'Halle 3.2', 'Landwirtschaft zum Anfassen'],
    ['2', 'Markthalle', 'Halle 2.2a', 'Streetfood und viele Sitzplätze, gut für eine Pause'],
    ['25', 'Tierhalle', 'Halle 25', 'Nutztiere und Vorführring'],
    ['27', 'grünerleben und Erlebniswelt Heimtiere', 'Halle 27', 'Natur und Haustiere'],
    ['22', 'Bio-Halle', 'Halle 22a', 'Alles rund um Bio'],
  ];
  const laender = [
    ['20', 'Halle 20', 'Niedersachsen (Partnerland), Thüringen'],
    ['5', 'Halle 5.2', 'Baden-Württemberg, Mecklenburg-Vorpommern, Nordrhein-Westfalen, Schleswig-Holstein'],
    ['7a', 'Halle 7.2a', 'Rheinland-Pfalz'],
    ['21', 'Halle 21a', 'Brandenburg'],
    ['21', 'Halle 21b', 'Hessen, Sachsen'],
    ['22', 'Halle 22a', 'Berlin'],
    ['22', 'Halle 22b', 'Bayern'],
    ['23', 'Halle 23b', 'Sachsen-Anhalt'],
  ];
  const liste = (zeilen) => `<ul class="tafel">${zeilen.map(([id, halle, titel, text]) => `<li><button type="button" data-halle="${id}"><b>${halle.replace(' ', '&nbsp;')}</b>
    <span>${titel ? `<b>${titel}</b>` : ''}<span>${text}</span></span><span class="zeig">Auf der Karte</span></button></li>`).join('')}</ul>`;
  const tafel = (zeilen) => `<dl class="tafel">${zeilen.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
  $('v-infos').innerHTML = `
    <h2 id="infos-titel">Infos zum Besuch</h2>
    <h3>Öffnungszeiten</h3>
    ${tafel([['15. bis 24.&nbsp;Januar', '10 bis 18&nbsp;Uhr'], ['Freitag, 22.&nbsp;Januar', '10 bis 20&nbsp;Uhr']])}
    <h3>Eingänge und Bahnhöfe</h3>
    ${tafel([['Eingang Süd', 'Hallen 1 bis 6, mit Garderobe. S-Bahn Messe Süd'], ['Eingang Nord', 'Halle 19. U-Bahn Theodor-Heuss-Platz oder Kaiserdamm, S-Bahn Messe Nord'],
    ['Eingang Halle 27', 'S-Bahn Messe Süd'], ['Eingang Halle 7', 'S-Bahn Messe Süd']])}
    <h3>Mit dem Auto</h3>
    ${tafel([['Parken', 'Kostenlos am Olympiastadion'], ['Shuttlebus', 'Kostenlos vom Parkplatz zum Eingang Süd'], ['Samstag, 23.&nbsp;Januar', 'Kein Shuttlebus']])}
    <h3>Besondere Tage</h3>
    ${tafel([['15. bis 17.&nbsp;Januar', 'Bundeshengstschau der Sportponys'], ['Erstes Wochenende', 'Reiterstaffel der Bundespolizei'],
    ['Samstag, 16.&nbsp;Januar', 'Gefährdete Nutztierrasse des Jahres im Vorführring (Halle&nbsp;25)'], ['22. bis 24.&nbsp;Januar', 'Reitturnier Hippologica, im Ticket enthalten']])}
    <h3>Tipps für den Rundgang</h3>
    ${liste(tipps.map(([id, n, h, t]) => [id, h, n, t]))}
    <h3>Deutsche Regionen</h3>
    ${liste(laender.map(([id, h, t]) => [id, h, '', t]))}
    <h3>World Tour</h3>
    <p>Spezialitäten aus aller Welt, am besten in dieser Reihenfolge:</p>
    <div class="links">${['18', '11', '10', '8', '7b', '4'].map((id) => `<button type="button" data-halle="${id}" aria-label="${hallenName(id)} auf der Karte">${hallenName(id)}</button>`).join('')}</div>
    <h3>Bedienung</h3>
    ${tafel([['Tag wählen', 'Oben im Kalenderstreifen'], ['Punkte merken', 'Mit „Merken“ im Programm. Sie stehen dann in „Mein Tag“'], ['Karte ansehen', 'Zeigt den Weg von Punkt zu Punkt. Eine Halle antippen zeigt ihr Programm']])}
    <h3>Über diese Seite</h3>
    <div class="absatz"><p>Private, inoffizielle Planungshilfe. Das Programm wird von der Messe laufend ergänzt, maßgeblich ist <a href="https://www.gruenewoche.de/de/events/programm" target="_blank" rel="noopener noreferrer">gruenewoche.de/de/events/programm</a>.</p>
    <p>Stand der Daten: ${standText()}. Programm- und Plandaten: gruenewoche.de. Kurzbeschreibungen in eigenen Worten.</p>
    <p>Der eigene Plan wird nur auf diesem Gerät gespeichert. Mit „Plan teilen“ in „Mein Tag“ lässt er sich auf ein anderes Gerät übertragen.</p></div>`;
}

// ------------------------------------------------------------ Tickets
// Alle Texte stammen aus dem Link und werden nur als Text gesetzt, nie als HTML

let tickets = pruefeKarten(speicher.lies('gw27-karten', null)); // { fuer, karten } oder null
let vollNr = 0;

// Liest karten=... aus der Adresse, entfernt es dort sofort und liefert die Meldung dazu ('' = war nicht da)
function holeTickets() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('karten')) return '';
  const neu = textZuKarten(p.get('karten'));
  p.delete('karten');
  if (neu) p.set('ansicht', 'tickets');
  history.replaceState(null, '', `${location.pathname}${location.search}#${p}`);
  if (!neu) return 'Der Ticket-Link ist unvollständig oder ungültig. Es wurde nichts gespeichert.';
  tickets = neu;
  speicher.schreib('gw27-karten', neu);
  zeigeTickets();
  const n = neu.karten.length;
  return speicher.geht ? `${n === 1 ? '1 Ticket' : `${n} Tickets`} auf diesem Gerät gespeichert.` : 'Dieser Browser speichert die Tickets nicht dauerhaft. Bitte den Link behalten.';
}

function element(art, klasse, text) {
  const e = document.createElement(art);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
}

function codeBild(k) {
  const neu = (art, werte) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', art);
    for (const [name, wert] of Object.entries(werte)) e.setAttribute(name, wert);
    return e;
  };
  const seite = k.n + 8; // Ruhezone: 4 helle Module rundum
  const svg = neu('svg', { class: 'code', viewBox: `0 0 ${seite} ${seite}`, 'shape-rendering': 'crispEdges', 'aria-hidden': true });
  svg.append(neu('rect', { width: seite, height: seite, fill: '#fff' }), neu('path', { d: rasterPfad(bitsZuRaster(k)), fill: '#000' }));
  svg.dataset.module = seite;
  return svg;
}

// Jedes Modul bekommt gleich viele ganze Bildpunkte des Geraets
function setzeKante(svg, platz) {
  const dichte = devicePixelRatio || 1;
  const kante = (Math.max(1, Math.floor((platz * dichte) / svg.dataset.module)) / dichte) * svg.dataset.module;
  svg.style.width = svg.style.height = `${kante}px`;
}
function groessen() {
  const breite = $('v-tickets').clientWidth;
  if (breite) $('v-tickets').querySelectorAll('.code').forEach((c) => setzeKante(c, Math.min(breite, 344)));
  const feld = $('voll-feld');
  if ($('voll').open && feld.firstChild) setzeKante(feld.firstChild, Math.min(feld.clientWidth, feld.clientHeight, 720));
  const h1 = document.querySelector('h1');
  h1.classList.remove('eng');
  h1.classList.toggle('eng', h1.scrollWidth > h1.clientWidth);
}

function zeigeTickets() {
  const v = $('v-tickets');
  $('nav-tickets').hidden = !tickets;
  $('nav-tickets').parentNode.classList.toggle('fuenf', !!tickets);
  $('untertitel').textContent = tickets?.fuer ? `für ${tickets.fuer}` : 'Tagesplaner';
  const titel = element('h2', '', 'Tickets');
  titel.id = 'tickets-titel';
  titel.tabIndex = -1;
  v.replaceChildren(titel);
  if (!tickets) {
    const leer = element('div', 'leer');
    const zurueck = element('button', 'haupt', 'Zum Programm');
    zurueck.type = 'button';
    zurueck.dataset.gehe = 'programm';
    leer.append(element('h3', '', 'Keine Tickets gespeichert'), element('p', '', 'Auf diesem Gerät sind keine Tickets hinterlegt.'), zurueck);
    v.append(leer);
    return;
  }
  v.append(element('p', 'unterzeile', 'Am Einlass zusammen mit dem Personalausweis zeigen. Bildschirm hell stellen.'));
  tickets.karten.forEach((k, i) => {
    const a = element('article', 'ticket');
    a.append(element('h3', '', k.name));
    const art = [k.art, k.gilt].filter(Boolean).join(' · ');
    if (art) a.append(element('p', '', art));
    a.append(element('p', 'ticket-nr', `Nr. ${k.nr}`));
    const b = element('button', 'code-knopf');
    b.type = 'button';
    b.append(codeBild(k), element('span', '', 'Groß zeigen'), element('span', 'nur-vorlesen', `: QR-Code von ${k.name}`));
    b.onclick = () => oeffneVoll(i);
    a.append(b);
    v.append(a);
  });
  const weg = element('button', 'tickets-weg', 'Tickets von diesem Gerät entfernen');
  weg.type = 'button';
  weg.onclick = () => oeffne($('karten-weg'));
  v.append(weg);
}

function fuelleVoll(i) {
  const { karten } = tickets;
  vollNr = i % karten.length;
  const k = karten[vollNr];
  $('voll-name').textContent = k.name;
  $('voll-nr').textContent = `Nr. ${k.nr}`;
  $('voll-feld').replaceChildren(codeBild(k));
  $('voll-fuss').hidden = karten.length < 2;
  $('voll-zahl').textContent = `${vollNr + 1} von ${karten.length}`;
  groessen();
}

// Ein eigener Eintrag im Verlauf, damit auch "Zurueck" am Handy nur den Code schliesst
function oeffneVoll(i) {
  history.pushState({ voll: true }, '', location.href);
  oeffne($('voll'));
  fuelleVoll(i);
}

function bedieneTickets() { // geht auch, wenn das Programm nicht geladen werden konnte
  let selbst = false;
  $('voll-zu').onclick = () => schliesse($('voll'));
  $('voll-weiter').onclick = () => fuelleVoll(vollNr + 1);
  $('voll').addEventListener('close', () => { if (history.state?.voll) { selbst = true; history.back(); } });
  addEventListener('popstate', (ev) => {
    const eigen = selbst;
    selbst = false;
    if (!eigen && !$('voll').open) return;
    schliesse($('voll'));
    if (!location.hash.includes('karten=')) ev.stopImmediatePropagation(); // dieselbe Ansicht, nichts neu zeichnen
  });
  $('kw-nein').onclick = () => schliesse($('karten-weg'));
  $('kw-ja').onclick = () => {
    schliesse($('karten-weg'));
    try { localStorage.removeItem('gw27-karten'); } catch { /* war nicht gespeichert */ }
    tickets = null;
    zeigeTickets();
    if (!karte) return;
    geheZu('programm');
    melde('Die Tickets sind von diesem Gerät entfernt.');
  };
  addEventListener('resize', groessen);
  document.fonts?.ready.then(groessen);
}

// ------------------------------------------------------------ Meldung und Dialoge

let meldungsUhr;
function meldungWeg() {
  clearTimeout(meldungsUhr);
  $('meldung').replaceChildren();
}
// Bleibt stehen, solange der Knopf darin den Fokus oder die Maus hat
function melde(text, knopf, tat) {
  meldungWeg();
  const m = $('meldung');
  m.innerHTML = `<div><p>${esc(text)}</p>${knopf ? `<button type="button">${esc(knopf)}</button>` : ''}</div>`;
  if (knopf) m.querySelector('button').onclick = () => { meldungWeg(); tat(); };
  const pruefe = () => {
    if (m.querySelector(':focus-visible') || m.matches(':hover')) meldungsUhr = setTimeout(pruefe, 2000); else meldungWeg();
  };
  meldungsUhr = setTimeout(pruefe, 8000);
}

const oeffne = (d) => (d.showModal ? d.open || d.showModal() : d.setAttribute('open', ''));
const schliesse = (d) => (d.close ? d.close() : d.removeAttribute('open'));

// Blatt am Handy: am oberen Rand nach unten wischen schliesst es
function wischbar(blatt, zu) {
  let von = null;
  let weg = 0;
  blatt.addEventListener('pointerdown', (ev) => {
    const oben = ev.clientY - blatt.getBoundingClientRect().top;
    if (BREIT.matches || ev.target.closest('button, input, select') || (oben > 32 && !ev.target.closest('.blatt-kopf'))) return;
    von = ev.clientY;
    weg = 0;
    blatt.setPointerCapture(ev.pointerId);
  });
  blatt.addEventListener('pointermove', (ev) => {
    if (von == null) return;
    weg = Math.max(0, ev.clientY - von);
    blatt.style.transform = `translateY(${weg}px)`;
  });
  const los = () => {
    if (von == null) return;
    von = null;
    blatt.style.transform = '';
    if (weg > 80) zu();
  };
  blatt.addEventListener('pointerup', los);
  blatt.addEventListener('pointercancel', los);
}

function frageUebernehmen(text) {
  const { plan: neu, anzahl, fehlend } = textZuPlan(text, daten);
  schreibeAdresse(false);
  if (!anzahl) { melde('Der Link enthält keine gültigen Programmpunkte.'); return; }
  const tage = Object.keys(neu).map(Number);
  const eigener = Object.values(plan).some((l) => l.length);
  $('u-text').textContent = `Der Link enthält ${anzahl === 1 ? 'einen gemerkten Punkt' : `${anzahl} gemerkte Punkte`} für ${tage.map(datumLang).join(' und ')}.`
    + (fehlend ? ` ${fehlend} weitere gibt es im Programm nicht mehr.` : '') + (eigener ? ' Auf diesem Gerät gibt es schon einen eigenen Plan.' : '');
  $('u-dazu').textContent = eigener ? 'Zum eigenen Plan hinzufügen' : 'Plan übernehmen';
  $('u-ersetzen').hidden = !eigener;
  const nimm = (wert) => {
    schliesse($('uebernehmen'));
    plan = wert;
    if (!neu[z.tag]) z.tag = tage[0];
    z.ansicht = 'meintag';
    z.halle = z.punkt = null;
    planGeaendert();
    zeigeAlles();
    schreibeAdresse(false);
    melde('Der Plan ist übernommen.');
  };
  $('u-dazu').onclick = () => nimm(fuegeZusammen(plan, neu));
  $('u-ersetzen').onclick = () => nimm(neu);
  $('u-nein').onclick = () => schliesse($('uebernehmen'));
  oeffne($('uebernehmen'));
}

function oeffneTeilen() {
  $('t-link').value = `${location.href.split('#')[0]}#tag=2027-01-${z.tag}&ansicht=meintag&plan=${planZuText(plan)}`;
  $('t-status').textContent = '';
  $('t-senden').hidden = !navigator.share;
  oeffne($('teilen'));
}

// ------------------------------------------------------------ Bedienung

const TATEN = {
  'filter-weg': () => { z.filter = leererFilter(); $('f-suche').value = ''; fuelleFilter(); zeigeTreffer(); if (!$('filter').open) $('f-zahl').scrollIntoView({ block: 'center' }); },
  'dialog-zu': () => document.querySelectorAll('dialog[open]').forEach(schliesse),
  teilen: oeffneTeilen,
  drucken: () => { fuelleDruck(); print(); },
  route: () => { z.punkt = z.halle = null; z.gruppe = []; if (BREIT.matches) zeigeAnsicht(); else geheZu('karte'); karte.zurRoute(); },
  'blatt-zu': schliesseBlatt,
  'punkt-weg': () => {
    const k = z.punkt;
    z.punkt = null;
    if (BREIT.matches || !rollen.woher) { schreibeAdresse(false); zeigeAnsicht(); $('plan').focus({ preventScroll: true }); return; }
    geheZu(rollen.woher, { oben: false });
    document.querySelector(`.ansicht:not([hidden]) [data-zeige="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  },
  'einstieg-weg': () => { speicher.schreib('gw27-begruesst', true); document.querySelector('.einstieg')?.remove(); document.querySelector('#v-programm h2').focus({ preventScroll: true }); },
};

function bediene() {
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) { // Karte eines Programmpunkts irgendwo antippen klappt sie auf und zu
      const k = ev.target.closest('.eintrag');
      if (k && !ev.target.closest('a, .mehr') && !String(getSelection())) klappe(k);
      return;
    }
    const d = b.dataset;
    if (d.ansicht) { z.punkt = null; if (d.ansicht === z.ansicht) scrollTo(0, 0); else geheZu(d.ansicht); }
    else if (d.tag) waehleTag(Number(d.tag));
    else if (d.gehe) geheZu(d.gehe);
    else if (d.merken) {
      setzePunkt(d.merken, b.getAttribute('aria-pressed') !== 'true');
      if (!b.isConnected) $('k-info').querySelector('[data-merken]')?.focus({ preventScroll: true });
    }
    else if (d.entferne) entferne(d.entferne);
    else if ('klapp' in d) klappe(b.closest('.eintrag'));
    else if (d.zeige) { rollen.woher = z.ansicht === 'karte' ? null : z.ansicht; zeigeAufKarte(d.zeige); }
    else if (d.station) zeigeStation([Number(d.station)]);
    else if (d.hin) $(`station-${d.hin}`).scrollIntoView({ block: 'center', behavior: RUHIG.matches ? 'auto' : 'smooth' });
    else if ('art' in d) {
      const nur = z.filter.arten.length === 1 && z.filter.arten[0] === d.art;
      z.filter.arten = !d.art || nur ? [] : [d.art]; // mehrere Arten zugleich gehen unter "Mehr Filter"
      zeigeTreffer();
    } else if (d.ohne) {
      z.filter[d.ohne] = { fach: false, arten: [] }[d.ohne] ?? '';
      zeigeTreffer();
      $('f-auf').focus({ preventScroll: true });
    } else if (b.id === 'f-auf') { fuelleFilter(); oeffne($('filter')); }
    else if (d.halle) zeigeHalleAufKarte(d.halle);
    else if (d.tat) TATEN[d.tat]();
  });

  $('v-programm').addEventListener('input', (ev) => {
    if (ev.target.id === 'f-suche') { z.filter.suche = ev.target.value; zeigeTreffer(); }
  });
  $('filter').addEventListener('change', () => {
    z.filter.halle = $('f-halle').value;
    z.filter.ab = $('f-ab').value;
    z.filter.fach = $('f-fach').checked;
    z.filter.arten = [...$('f-arten').querySelectorAll(':checked')].map((c) => c.value);
    const fokus = document.activeElement?.value;
    fuelleFilter();
    if (!document.activeElement?.id) $('f-arten').querySelector(`[value="${fokus}"]`)?.focus({ preventScroll: true });
    zeigeTreffer();
  });
  $('filter').addEventListener('close', () => $('f-auf')?.focus({ preventScroll: true }));
  document.querySelectorAll('dialog').forEach((d) => {
    wischbar(d, () => schliesse(d));
    d.addEventListener('click', (ev) => { // neben das Blatt getippt
      const r = d.getBoundingClientRect();
      if (ev.target === d && (ev.clientY < r.top || ev.clientY > r.bottom || ev.clientX < r.left || ev.clientX > r.right)) schliesse(d);
    });
  });
  wischbar($('blatt'), schliesseBlatt);
  $('blatt').addEventListener('keydown', (ev) => { // Am Handy liegt das Blatt ueber der Karte: der Fokus bleibt darin
    if (ev.key !== 'Tab' || BREIT.matches) return;
    const ziele = [...$('blatt').querySelectorAll('button, a')].filter((x) => x.offsetParent);
    const ende = ev.shiftKey ? ziele[0] : ziele.at(-1);
    if (document.activeElement === ende || (ev.shiftKey && document.activeElement === $('blatt-titel'))) { ev.preventDefault(); (ev.shiftKey ? ziele.at(-1) : ziele[0]).focus(); }
  });
  $('v-meintag').addEventListener('change', (ev) => {
    if (ev.target.id !== 'start') return;
    z.start = ev.target.value;
    speicher.schreib('gw27-start', z.start);
    planGeaendert();
    $('start').focus({ preventScroll: true });
  });

  $('t-senden').onclick = () => navigator.share({ title: 'Grüne Woche 2027: unser Plan', url: $('t-link').value }).catch(() => {});
  $('t-kopieren').onclick = async () => {
    $('t-link').select();
    try { await navigator.clipboard.writeText($('t-link').value); $('t-status').textContent = 'Der Link ist kopiert.'; }
    catch { $('t-status').textContent = 'Der Link ist markiert und kann jetzt von Hand kopiert werden.'; }
  };
  $('t-zu').onclick = () => schliesse($('teilen'));

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && z.halle && !document.querySelector('dialog[open]')) schliesseBlatt(); });
  addEventListener('beforeprint', fuelleDruck);
  const ausAdresse = () => {
    const meldung = holeTickets();
    const p = liesAdresse();
    zeigeAlles();
    scrollTo(0, meldung ? 0 : rollen[z.ansicht] || 0);
    if (meldung) { schreibeAdresse(false); melde(meldung); }
    if (p) frageUebernehmen(p);
  };
  addEventListener('popstate', ausAdresse);
  addEventListener('hashchange', () => { if (location.hash.includes('karten=')) ausAdresse(); });
  BREIT.addEventListener('change', zeigeAlles);
  addEventListener('storage', (ev) => { if (ev.key === 'gw27-plan') { ladePlan(); zeigeAlles(); }
    if (ev.key === 'gw27-karten') { tickets = pruefeKarten(speicher.lies('gw27-karten', null)); schliesse($('voll')); zeigeTickets(); groessen(); }
  });
  const masse = () => {
    document.documentElement.style.setProperty('--kopf', `${$('kopf').offsetHeight}px`);
    document.documentElement.style.setProperty('--titel', BREIT.matches ? '0px' : `${$('kopf-zeile').offsetHeight}px`);
    karte.sichtbar();
  };
  new ResizeObserver(masse).observe($('kopf'));
  new ResizeObserver(() => karte.sichtbar()).observe($('v-karte'));
  new ResizeObserver(() => {
    $('v-karte').style.setProperty('--info', `${$('k-info').offsetHeight}px`);
    karte.sichtbar();
  }).observe($('k-info'));
  masse();
}

async function hole(pfad) {
  const antwort = await fetch(pfad, { cache: 'no-cache' });
  if (!antwort.ok) throw new Error(`${pfad}: ${antwort.status}`);
  return antwort.json();
}

async function los() {
  const meldung = holeTickets(); // zuerst, damit die Daten nicht in der Adresse stehen bleiben
  zeigeTickets();
  bedieneTickets();
  try {
    [daten, karteDaten] = await Promise.all([hole('daten/programm.json'), hole('daten/karte.json')]);
  } catch (fehler) {
    console.error(fehler);
    $('laden').className = 'hinweis warn';
    $('laden').innerHTML = `<b>Das Programm konnte nicht geladen werden.</b><br>${location.protocol === 'file:'
      ? 'Die Seite muss über eine Internetadresse geöffnet werden, nicht als Datei vom Rechner.'
      : 'Bitte die Internetverbindung prüfen und die Seite neu laden.'}<br><button type="button" onclick="location.reload()">Neu laden</button>`;
    if (tickets) { $('v-tickets').hidden = false; groessen(); } // die Eintrittskarten gehen auch ohne Programm
    return;
  }
  nachK = new Map(daten.events.map((e) => [e.k, e]));
  netz = baueNetz(karteDaten);
  z.start = netz.eingaenge.has(speicher.lies('gw27-start')) ? speicher.lies('gw27-start') : 'sued';
  const heute = new Date();
  const messeHeute = heute.getFullYear() === 2027 && heute.getMonth() === 0 && TAGE.includes(heute.getDate()) ? heute.getDate() : null;
  const zuletzt = speicher.lies('gw27-tag');
  z.tag = messeHeute || (TAGE.includes(zuletzt) ? zuletzt : 15);
  ladePlan();
  const geteilt = liesAdresse();
  karte = baueKarte(karteDaten, { beiHalle: oeffneHalle, beiStation: zeigeStation, beiLeer: () => { if (z.halle) schliesseBlatt(); }, hallenName });
  $('laden').remove();
  zeigeInfos();
  bediene();
  zeigeAlles();
  if (z.punkt) karte.zuPunkt(nachK.get(z.punkt));
  else if (z.halle) karte.zuHalle(z.halle);
  if (geteilt) frageUebernehmen(geteilt);
  else schreibeAdresse(false);
  if (meldung) melde(meldung);
}

los();
