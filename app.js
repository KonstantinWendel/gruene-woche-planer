import {
  wochentag, istLang, istFach, punkteAmTag, filtere, sortiere, ueberschneidungen, baueNetz, tagesplan, rundeMeter,
  planZuText, textZuPlan, fuegeZusammen, originalLink,
} from './logik.js';
import { baueKarte } from './karte.js';

const $ = (id) => document.getElementById(id);
const TAGE = [15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
const ANSICHTEN = ['programm', 'meintag', 'karte', 'infos'];
const BREIT = matchMedia('(min-width: 1000px)');

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const datumLang = (t) => `${wochentag(t)}, ${t}. Januar`;
const schluss = (t) => (t === 22 ? 20 : 18);

const TAGESHINWEISE = {
  15: ['Bundeshengstschau der Sportponys'],
  16: ['Bundeshengstschau der Sportponys', 'Reiterstaffel der Bundespolizei', 'Gefährdete Nutztierrasse des Jahres im Vorführring (Halle 25)'],
  17: ['Bundeshengstschau der Sportponys', 'Reiterstaffel der Bundespolizei'],
  22: ['Heute bis 20 Uhr geöffnet', 'Reitturnier Hippologica, im Ticket enthalten'],
  23: ['Reitturnier Hippologica, im Ticket enthalten', 'Heute fährt kein Shuttlebus vom Parkplatz am Olympiastadion'],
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
const z = {
  tag: 15, ansicht: 'programm', start: 'sued', halle: null, punkt: null, filterOffen: false,
  filter: { arten: [], halle: '', suche: '', ab: '', fach: false },
};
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
  zeigeZahlen();
  zeigeMeinTag();
  karte.route(planHeute());
  zeigeKartenInfo();
}

const planHeute = () => tagesplan(netz, gemerkt(), z.start);

function merke(k, an) {
  const e = nachK.get(k);
  const liste = plan[z.tag] || [];
  plan[z.tag] = an ? [...new Set([...liste, k])] : liste.filter((x) => x !== k);
  planGeaendert();
  document.querySelectorAll(`[data-merken="${CSS.escape(k)}"]`).forEach((b) => setzeMerkKnopf(b, an));
  if (an) melde(`Gemerkt für ${wochentag(z.tag).slice(0, 2)}, ${z.tag}.01.`, 'Mein Tag ansehen', () => geheZu('meintag'));
  else melde(`Entfernt: ${titelTeile(e)[1]}`, 'Rückgängig', () => merke(k, true));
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
  $('meldung').hidden = true;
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
  z.filter.halle = '';
  speicher.schreib('gw27-tag', tag);
  schreibeAdresse(false);
  zeigeAlles();
  if (z.ansicht !== 'infos') scrollTo(0, 0);
}

function zeigeAnsicht() {
  document.body.dataset.ansicht = z.ansicht;
  // Am PC ist die Karte immer sichtbar, links steht dann das Programm
  const links = z.ansicht === 'karte' ? 'programm' : z.ansicht;
  for (const a of ['programm', 'meintag', 'infos']) $(`v-${a}`).hidden = a !== links;
  document.querySelectorAll('.bereiche button').forEach((b) => {
    const an = b.dataset.ansicht === (BREIT.matches ? links : z.ansicht);
    if (an) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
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
  $('tage').innerHTML = TAGE.map((t) => `
    <button type="button" class="tag" data-tag="${t}"${t === z.tag ? ' aria-current="date"' : ''}>
      <span class="wt" aria-hidden="true">${wochentag(t).slice(0, 2)}</span><b aria-hidden="true">${t}.01.</b>
      <span class="nur-vorlesen">${datumLang(t)}</span><span class="abzeichen" hidden></span>
    </button>`).join('');
  zeigeZahlen();
  const leiste = $('tage');
  const an = leiste.querySelector('[aria-current]');
  leiste.scrollLeft = an.offsetLeft - (leiste.clientWidth - an.offsetWidth) / 2;
  $('tag-zurueck').disabled = z.tag === TAGE[0];
  $('tag-vor').disabled = z.tag === TAGE.at(-1);
}

function zeigeZahlen() {
  document.querySelectorAll('.tag').forEach((b) => {
    const n = (plan[b.dataset.tag] || []).length;
    const a = b.querySelector('.abzeichen');
    a.hidden = !n;
    a.innerHTML = `${n}<span class="nur-vorlesen"> gemerkt</span>`;
  });
  const n = (plan[z.tag] || []).length;
  $('zahl-meintag').hidden = !n;
  $('zahl-meintag').textContent = n;
}

// ------------------------------------------------------------ Bausteine

// "Sachsen präsentiert | Titel" -> ["Sachsen präsentiert", "Titel"]
function titelTeile(e) {
  const m = /^(.{3,60}?präsentiert)\s*(?:\||:|I(?= ))\s*(.+)$/i.exec(e.titel);
  return m ? [m[1], m[2]] : ['', e.titel];
}

const zeitText = (e) => (e.bis ? `${e.von} bis ${e.bis} Uhr` : `ab ${e.von} Uhr`);
const ortText = (e) => `<b>${esc(e.ort)}</b>${e.zusatz ? `, ${esc(e.zusatz)}` : ''}`;
const merkText = (an) => (an ? '✓ Gemerkt' : 'Merken');
function setzeMerkKnopf(b, an) {
  b.textContent = merkText(an);
  b.setAttribute('aria-pressed', an);
}
const merkKnopf = (e) => `<button type="button" class="merken" data-merken="${esc(e.k)}" aria-pressed="${istGemerkt(e)}" aria-describedby="t-${esc(e.k)}">${merkText(istGemerkt(e))}</button>`;

function abzeichen(e) {
  const hatShow = e.kat.some((k) => k === 'koch' || k === 'musik');
  return e.kat.filter((k) => !(k === 'buehne' && hatShow))
    .map((k) => `<li class="g-${daten.kategorien[k].gruppe}">${esc(daten.kategorien[k].name)}</li>`).join('');
}

function eintrag(e, extra = '') {
  const [rubrik, titel] = titelTeile(e);
  const marken = abzeichen(e);
  return `<article class="punkt" data-k="${esc(e.k)}">
    <p class="zeit">${zeitText(e)}${e.bis ? '' : ' <small>(Ende im Messeprogramm unklar)</small>'}</p>
    ${rubrik ? `<p class="rubrik">${esc(rubrik)}</p>` : ''}
    <h4 id="t-${esc(e.k)}">${esc(titel)}</h4>
    <p class="ort">${ortText(e)}</p>
    <p class="text">${esc(e.text)}</p>
    ${e.von_wem && !e.ersatz ? `<p class="wer">Veranstalter: ${esc(e.von_wem)}</p>` : ''}
    ${marken ? `<ul class="marken" aria-label="Art">${marken}</ul>` : ''}
    ${extra}
    <div class="knoepfe">
      ${merkKnopf(e)}
      ${e.punkt ? `<button type="button" data-zeige="${esc(e.k)}">Auf Karte zeigen</button>` : ''}
      <a href="${esc(originalLink(e))}" target="_blank" rel="noopener noreferrer">Im Messeprogramm ansehen<span class="nur-vorlesen"> (öffnet eine neue Seite)</span></a>
    </div>
  </article>`;
}

// ------------------------------------------------------------ Programm

function zeigeProgramm() {
  const hallen = new Map();
  for (const e of punkteAmTag(daten, z.tag)) if (e.halle && (z.filter.fach || !istFach(e, daten.kategorien))) hallen.set(e.halle, (hallen.get(e.halle) || 0) + 1);
  if (z.filter.halle && !hallen.has(z.filter.halle)) hallen.set(z.filter.halle, 0);
  const heute = new Date();
  const istHeute = heute.getFullYear() === 2027 && heute.getMonth() === 0 && heute.getDate() === z.tag;
  const jetzt = `${String(heute.getHours()).padStart(2, '0')}:${String(heute.getMinutes()).padStart(2, '0')}`;
  const zeiten = Array.from({ length: schluss(z.tag) - 10 }, (_, i) => `${10 + i}:00`).slice(1);
  const f = z.filter;
  const arten = Object.entries(daten.kategorien).filter(([, k]) => k.gruppe === 'art');
  const wahl = (wert, text, an) => `<option value="${esc(wert)}"${an ? ' selected' : ''}>${esc(text)}</option>`;
  const hinweise = TAGESHINWEISE[z.tag] || [];

  $('v-programm').innerHTML = `
    <h2 id="programm-titel">${datumLang(z.tag)}</h2>
    <p class="oeffnung">Geöffnet von 10 bis ${schluss(z.tag)} Uhr</p>
    ${hinweise.length ? `<ul class="tageshinweise">${hinweise.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    <div class="filter" role="search">
      <label class="nur-vorlesen" for="f-suche">Programm durchsuchen</label>
      <div class="suchzeile">
        <input id="f-suche" type="search" placeholder="Suchen, z. B. Wein" value="${esc(f.suche)}" autocomplete="off" enterkeyhint="search">
        <button type="button" id="f-auf" aria-expanded="${z.filterOffen}" aria-controls="f-feld">Filter</button>
      </div>
      <div id="f-feld"${z.filterOffen ? '' : ' hidden'}>
        <fieldset><legend>Was interessiert?</legend><div class="chips">
          ${arten.map(([k, a]) => `<label class="chip"><input type="checkbox" name="art" value="${k}"${f.arten.includes(k) ? ' checked' : ''}><span>${esc(a.name)}</span></label>`).join('')}
        </div></fieldset>
        <div class="paar">
          <label>Halle<select id="f-halle">${wahl('', 'Alle Hallen', !f.halle)}${karteDaten.hallen.filter((h) => hallen.has(h.id))
            .sort((a, b) => parseFloat(a.label) - parseFloat(b.label) || a.label.localeCompare(b.label)).map((h) => wahl(h.id, `${hallenName(h.id)} (${hallen.get(h.id)})`, h.id === f.halle)).join('')}</select></label>
          <label>Uhrzeit<select id="f-ab">${wahl('', 'Ganzer Tag', !f.ab)}${istHeute ? wahl(jetzt, 'Ab jetzt', f.ab && !zeiten.includes(f.ab)) : ''}${zeiten.map((t) => wahl(t, `Ab ${t} Uhr`, t === f.ab)).join('')}</select></label>
        </div>
        <label class="schalter"><input type="checkbox" id="f-fach"${f.fach ? ' checked' : ''}><span>Auch Fach- und Schulprogramm zeigen</span></label>
      </div>
    </div>
    <div id="treffer"></div>`;
  zeigeTreffer();
}

const filterAktiv = () => z.filter.arten.length + !!z.filter.halle + !!z.filter.ab;

function zeigeTreffer() {
  const liste = filtere(daten, z.tag, z.filter);
  const n = filterAktiv();
  $('f-auf').textContent = n ? `Filter (${n})` : 'Filter';
  const zurueck = n || z.filter.suche ? '<button type="button" data-tat="filter-weg">Filter zurücksetzen</button>' : '';
  if (!liste.length) {
    $('treffer').innerHTML = `<div class="leer" role="status"><h3>Nichts gefunden</h3><p>Zu dieser Auswahl gibt es am ${datumLang(z.tag)} keinen Programmpunkt.</p>${zurueck}</div>`;
    return;
  }
  let stunde = '';
  let html = `<div class="trefferzeile"><p role="status">${liste.length === 1 ? '1 Programmpunkt' : `${liste.length} Programmpunkte`}</p>${zurueck}</div>`;
  for (const e of liste) {
    const s = Number(e.von.slice(0, 2));
    if (s !== stunde) { html += `<h3 class="stunde">Ab ${s} Uhr</h3>`; stunde = s; }
    html += eintrag(e);
  }
  $('treffer').innerHTML = html;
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
  const hinweisSpeicher = speicher.geht ? '' : '<p class="hinweis warn">Dieser Browser speichert den Plan nicht dauerhaft. Tipp: Mit „Plan teilen“ den Link sichern.</p>';
  const hinweisFremd = fremd ? `<p class="hinweis">${fremd === 1 ? 'Ein gemerkter Punkt steht' : `${fremd} gemerkte Punkte stehen`} nicht mehr im Messeprogramm und ${fremd === 1 ? 'wurde' : 'wurden'} entfernt.</p>` : '';
  const teilen = '<button type="button" data-tat="teilen">Plan teilen</button>';
  let html = `<h2 id="meintag-titel">Mein Tag</h2><p class="oeffnung">${datumLang(z.tag)}, geöffnet von 10 bis ${schluss(z.tag)} Uhr</p>${hinweisSpeicher}${hinweisFremd}`;
  if (!t.schritte.length) {
    html += `<div class="leer"><h3>Für diesen Tag ist noch nichts gemerkt</h3><p>Im Programm bei jedem Punkt, der gefällt, auf „Merken“ tippen. Er erscheint dann hier in der richtigen Reihenfolge.</p>
      <button type="button" class="haupt" data-gehe="programm">Programm ansehen</button></div>`;
  } else {
    html += `<div class="knoepfe plan-knoepfe"><button type="button" class="haupt" data-tat="route">Auf der Karte ansehen</button><button type="button" data-tat="drucken">Drucken</button>${teilen}</div>`;
    if (paare.length) {
      html += `<div class="hinweis warn"><b>${paare.length === 1 ? 'Zwei Punkte überschneiden sich' : 'Einige Punkte überschneiden sich'}:</b><ul>${paare.map(([a, b]) => `<li>${a.von} Uhr „${esc(titelTeile(a)[1])}“ und ${b.von} Uhr „${esc(titelTeile(b)[1])}“</li>`).join('')}</ul></div>`;
    }
    html += `<label class="startwahl">Start der Runde<select id="start">${startWahl()}</select></label><ol class="ablauf">`;
    t.schritte.forEach((s, i) => {
      const [art, urteil] = zeitUrteil(s);
      const w = wegText(s) || (i || !s.e.punkt ? 'Für diesen Weg fehlt ein genauer Ort.' : '');
      html += `<li><div class="weg ${art}"><p>${esc(w)}</p>${urteil ? `<p class="urteil">${esc(urteil)}</p>` : ''}</div>
        <div class="station"><span class="nr" aria-label="Station ${i + 1}">${i + 1}</span>${eintrag(s.e, istLang(s.e) ? `<p class="lang">Längeres Angebot, läuft bis ${s.e.bis} Uhr.</p>` : '')}</div></li>`;
    });
    html += `</ol>${t.meter ? `<p class="klein">Laufweg insgesamt etwa ${rundeMeter(t.meter)} m. Alle Wege sind ungefähr und entlang benachbarter Hallen berechnet, bei gemütlichem Tempo (etwa 3 km/h).</p>` : ''}`;
  }
  if (andere.length) {
    html += `<h3>Weitere geplante Tage</h3><div class="knoepfe">${andere.map((x) => `<button type="button" data-tag="${x}">${wochentag(x)}, ${x}.01. (${plan[x].length})</button>`).join('')}${t.schritte.length ? '' : teilen}</div>`;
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

function kleinerEintrag(e) {
  return `<li><p class="zeit">${zeitText(e)}</p><p class="name" id="t-${esc(e.k)}-b">${esc(titelTeile(e)[1])}</p>
    <p class="ort">${ortText(e)}</p><div class="knoepfe">${merkKnopf(e).replace(/aria-describedby="[^"]*"/, `aria-describedby="t-${esc(e.k)}-b"`)}<button type="button" data-lies="${esc(e.k)}">Beschreibung</button></div>
    <p class="text" hidden>${esc(e.text)}</p></li>`;
}

function zeigeBlatt() {
  const blatt = $('blatt');
  karte.waehleHalle(z.halle);
  if (!z.halle) { blatt.hidden = true; blatt.innerHTML = ''; return; }
  const h = karteDaten.hallen.find((x) => x.id === z.halle);
  const alle = punkteAmTag(daten, z.tag).filter((e) => e.halle === h.id);
  const fach = alle.filter((e) => istFach(e, daten.kategorien));
  const frei = alle.filter((e) => !fach.includes(e));
  blatt.innerHTML = `<div class="blatt-kopf"><div><h2 id="blatt-titel" tabindex="-1">${esc(hallenName(h.id))}</h2><p>${esc(h.info)}</p></div>
      <button type="button" data-tat="blatt-zu">Schließen</button></div>
    <div class="blatt-inhalt"><h3>${datumLang(z.tag)}</h3>
    ${frei.length ? `<ul>${frei.map(kleinerEintrag).join('')}</ul>` : `<p>An diesem Tag stehen für diese Halle keine ${fach.length ? 'allgemeinen ' : ''}Programmpunkte im Kalender.${h.thema === 'sonst' ? '' : ' Die Stände können trotzdem besucht werden.'}</p>`}
    ${fach.length ? `<h3>Fach- und Schulprogramm</h3><ul>${fach.map(kleinerEintrag).join('')}</ul>` : ''}</div>`;
  blatt.hidden = false;
  blatt.scrollTop = 0;
}

function oeffneHalle(id) {
  z.halle = id;
  z.punkt = null;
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
  if (BREIT.matches) { schreibeAdresse(false); zeigeAnsicht(); } else geheZu('karte');
  karte.zuPunkt(nachK.get(k));
}

function zeigeHalleAufKarte(id) {
  z.punkt = null;
  z.halle = id;
  if (BREIT.matches) { schreibeAdresse(false); zeigeAnsicht(); } else geheZu('karte');
  karte.zuHalle(id);
}

function zeigeKartenInfo() {
  const e = z.punkt && nachK.get(z.punkt);
  if (e) {
    $('k-info').innerHTML = `<p><b>${e.von} Uhr: ${esc(titelTeile(e)[1])}</b><br>${ortText(e)}${e.genau === 1 ? ' <small>(Punkt auf der Karte ungefähr)</small>' : ''}</p>
      <div class="knoepfe">${merkKnopf(e).replace(/ aria-describedby="[^"]*"/, '')}<button type="button" data-tat="punkt-weg">${BREIT.matches ? 'Schließen' : 'Zurück'}</button></div>`;
    return;
  }
  const t = planHeute();
  const mitOrt = t.schritte.filter((s) => s.e.punkt).length;
  $('k-info').innerHTML = mitOrt
    ? `<p><b>Mein Tag, ${wochentag(z.tag).slice(0, 2)} ${z.tag}.01.:</b> ${mitOrt === 1 ? '1 Punkt' : `${mitOrt} Punkte`}, Weg etwa ${rundeMeter(t.meter)} m <small>(ungefähr<span class="nur-breit">, entlang benachbarter Hallen</span>)</small></p>`
    : `<p><b>${datumLang(z.tag)}</b><br>Eine Halle antippen zeigt, was dort stattfindet.</p>`;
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
  const zeige = (id, was) => `<button type="button" data-halle="${id}" aria-label="${esc(was)} auf Karte zeigen">Auf Karte zeigen</button>`;
  $('v-infos').innerHTML = `
    <h2 id="infos-titel">Infos zum Besuch</h2>
    <h3>Öffnungszeiten</h3>
    <p>Freitag, 15. Januar bis Sonntag, 24. Januar 2027, täglich von <b>10 bis 18 Uhr</b>.<br>Am Freitag, 22. Januar, von <b>10 bis 20 Uhr</b>.</p>
    <h3>Eingänge und Bahnhöfe</h3>
    <dl class="tafel">
      <div><dt>Eingang Süd</dt><dd>Hallen 1 bis 6. S-Bahn: Messe Süd. Mit Garderobe.</dd></div>
      <div><dt>Eingang Nord</dt><dd>Halle 19. U-Bahn: Theodor-Heuss-Platz oder Kaiserdamm. S-Bahn: Messe Nord.</dd></div>
      <div><dt>Eingang Halle 27</dt><dd>S-Bahn: Messe Süd.</dd></div>
      <div><dt>Eingang Halle 7</dt><dd>S-Bahn: Messe Süd.</dd></div>
    </dl>
    <h3>Mit dem Auto</h3>
    <p>Kostenlose Parkplätze gibt es am Olympiastadion. Von dort fährt ein kostenloser Shuttlebus zum Eingang Süd. <b>Am Samstag, 23. Januar, fährt kein Shuttlebus.</b></p>
    <h3>Besondere Tage</h3>
    <dl class="tafel">
      <div><dt>15. bis 17. Januar</dt><dd>Bundeshengstschau der Sportponys</dd></div>
      <div><dt>Erstes Wochenende</dt><dd>Reiterstaffel der Bundespolizei</dd></div>
      <div><dt>Samstag, 16. Januar</dt><dd>Gefährdete Nutztierrasse des Jahres im Vorführring (Halle 25)</dd></div>
      <div><dt>Freitag, 22. Januar</dt><dd>Bis 20 Uhr geöffnet</dd></div>
      <div><dt>22. bis 24. Januar</dt><dd>Reitturnier Hippologica, im Ticket enthalten</dd></div>
    </dl>
    <h3>Tipps für den Rundgang</h3>
    <ul class="tipps">${tipps.map(([id, n, h, t]) => `<li><p><b>${n}</b> (${h})<br>${t}</p>${zeige(id, n)}</li>`).join('')}</ul>
    <h3>Deutsche Regionen</h3>
    <ul class="tipps">${laender.map(([id, h, t]) => `<li><p><b>${h}</b><br>${t}</p>${zeige(id, h)}</li>`).join('')}</ul>
    <h3>World Tour</h3>
    <p>Spezialitäten aus aller Welt, am besten in dieser Reihenfolge: Hallen 18, 11, 10, 8, 7 und 4.</p>
    <div class="knoepfe">${['18', '11', '10', '8', '7b', '4'].map((id) => `<button type="button" data-halle="${id}">${hallenName(id)} zeigen</button>`).join('')}</div>
    <h3>Über diese Seite</h3>
    <p>Private, inoffizielle Planungshilfe. Das Programm wird von der Messe laufend ergänzt, maßgeblich ist <a href="https://www.gruenewoche.de/de/events/programm" target="_blank" rel="noopener noreferrer">gruenewoche.de/de/events/programm</a>.</p>
    <p>Stand der Daten: ${standText()}. Programm- und Plandaten: gruenewoche.de. Kurzbeschreibungen in eigenen Worten.</p>
    <p>Der eigene Plan wird nur auf diesem Gerät gespeichert. Mit „Plan teilen“ in „Mein Tag“ lässt er sich auf ein anderes Gerät übertragen.</p>
    <div class="knoepfe"><button type="button" data-tat="willkommen">Kurze Anleitung zeigen</button></div>`;
}

// ------------------------------------------------------------ Meldung und Dialoge

let meldungsUhr;
function melde(text, knopf, tat) {
  const m = $('meldung');
  m.innerHTML = `<span>${esc(text)}</span>${knopf ? `<button type="button">${esc(knopf)}</button>` : ''}`;
  if (knopf) m.querySelector('button').onclick = () => { m.hidden = true; tat(); };
  m.hidden = false;
  clearTimeout(meldungsUhr);
  meldungsUhr = setTimeout(() => { m.hidden = true; }, 6000);
}

const oeffne = (d) => (d.showModal ? d.open || d.showModal() : d.setAttribute('open', ''));
const schliesse = (d) => (d.close ? d.close() : d.removeAttribute('open'));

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
    speicher.schreib('gw27-begruesst', true);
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
  'filter-weg': () => { z.filter = { arten: [], halle: '', suche: '', ab: '', fach: z.filter.fach }; zeigeProgramm(); $('f-suche').focus({ preventScroll: true }); },
  teilen: oeffneTeilen,
  drucken: () => { fuelleDruck(); print(); },
  route: () => { z.punkt = z.halle = null; if (BREIT.matches) zeigeAnsicht(); else geheZu('karte'); karte.zurRoute(); },
  'blatt-zu': schliesseBlatt,
  'punkt-weg': () => {
    const k = z.punkt;
    z.punkt = null;
    if (BREIT.matches) { schreibeAdresse(false); zeigeAnsicht(); return; }
    geheZu(rollen.woher || 'programm', { oben: false });
    document.querySelector(`.ansicht:not([hidden]) [data-zeige="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  },
  willkommen: () => oeffne($('willkommen')),
};

function bediene() {
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.ansicht) { z.punkt = null; if (d.ansicht === z.ansicht) scrollTo(0, 0); else geheZu(d.ansicht); }
    else if (d.tag) waehleTag(Number(d.tag));
    else if (d.gehe) geheZu(d.gehe);
    else if (d.merken) merke(d.merken, b.getAttribute('aria-pressed') !== 'true');
    else if (d.zeige) { rollen.woher = z.ansicht; zeigeAufKarte(d.zeige); }
    else if (d.halle) zeigeHalleAufKarte(d.halle);
    else if (d.lies) {
      const t = b.closest('li').querySelector('.text');
      t.hidden = !t.hidden;
      b.setAttribute('aria-expanded', !t.hidden);
    } else if (d.tat) TATEN[d.tat]();
  });
  $('tag-zurueck').onclick = () => waehleTag(z.tag - 1);
  $('tag-vor').onclick = () => waehleTag(z.tag + 1);

  const prog = $('v-programm');
  prog.addEventListener('click', (ev) => {
    if (ev.target.id !== 'f-auf') return;
    z.filterOffen = !z.filterOffen;
    $('f-feld').hidden = !z.filterOffen;
    ev.target.setAttribute('aria-expanded', z.filterOffen);
  });
  prog.addEventListener('input', (ev) => {
    if (ev.target.id === 'f-suche') { z.filter.suche = ev.target.value; zeigeTreffer(); }
  });
  prog.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.name === 'art') z.filter.arten = [...prog.querySelectorAll('[name=art]:checked')].map((c) => c.value);
    else if (el.id === 'f-halle') z.filter.halle = el.value;
    else if (el.id === 'f-ab') z.filter.ab = el.value;
    else if (el.id === 'f-fach') { z.filter.fach = el.checked; zeigeProgramm(); $('f-fach').focus({ preventScroll: true }); return; } else return;
    zeigeTreffer();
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
  $('willkommen').addEventListener('close', () => speicher.schreib('gw27-begruesst', true));

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && z.halle && !document.querySelector('dialog[open]')) schliesseBlatt(); });
  addEventListener('beforeprint', fuelleDruck);
  addEventListener('popstate', () => { const p = liesAdresse(); zeigeAlles(); scrollTo(0, rollen[z.ansicht] || 0); if (p) frageUebernehmen(p); });
  BREIT.addEventListener('change', zeigeAlles);
  addEventListener('storage', (ev) => { if (ev.key === 'gw27-plan') { ladePlan(); zeigeAlles(); } });
  const masse = () => {
    document.documentElement.style.setProperty('--kopf', `${$('kopf').offsetHeight}px`);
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
  try {
    [daten, karteDaten] = await Promise.all([hole('daten/programm.json'), hole('daten/karte.json')]);
  } catch (fehler) {
    console.error(fehler);
    $('laden').className = 'hinweis warn';
    $('laden').innerHTML = `<b>Das Programm konnte nicht geladen werden.</b><br>${location.protocol === 'file:'
      ? 'Die Seite muss über eine Internetadresse geöffnet werden, nicht als Datei vom Rechner.'
      : 'Bitte die Internetverbindung prüfen und die Seite neu laden.'}<br><button type="button" onclick="location.reload()">Neu laden</button>`;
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
  karte = baueKarte(karteDaten, { beiHalle: oeffneHalle, hallenName });
  $('laden').remove();
  zeigeInfos();
  bediene();
  zeigeAlles();
  if (z.punkt) karte.zuPunkt(nachK.get(z.punkt));
  else if (z.halle) karte.zuHalle(z.halle);
  if (geteilt) frageUebernehmen(geteilt);
  else {
    schreibeAdresse(false);
    if (!speicher.lies('gw27-begruesst', false)) oeffne($('willkommen'));
  }
}

los();
