// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Icsezer Consulting
(function () {
'use strict';
const { normalize, validity, verifySigned } = globalThis.OpioidDataset;
const { createEngine, fmt, fmtRange, unitLabel } = globalThis.OpioidCalc;
const TRUSTED_KEYS = globalThis.OPIOID_TRUSTED_KEYS || {};

const $ = (id) => document.getElementById(id);
const STORE = 'opioid-umrechner:v1';
const STORE_DS = 'opioid-umrechner:dataset';   // signierte Datensatz-Datei (Text)
const STORE_ABO = 'opioid-umrechner:abo';       // Abo-Zugang: { url, user, pass, lastCheck, lastOk, lastError }
const ABO_INTERVAL = 12 * 3600 * 1000;           // automatische Prüfung höchstens alle 12 h

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const factorText = (f) => f[0] === f[1] ? fmt(f[0]) : `${fmt(f[0])}–${fmt(f[1])}`;
const dateDe = (iso) => iso ? iso.split('-').reverse().join('.') : '';

// Aktueller Datensatz
let engine = null, model = null, srcKeys = [], state = 'none'; // state: 'signed' | 'demo' | 'none'
const srcNo = (k) => srcKeys.indexOf(k) + 1;
const refs = (keys) => keys && keys.length
  ? '<sup>' + [...new Set(keys)].map(k => `<a href="#q${srcNo(k)}" aria-label="Quelle ${srcNo(k)}">${srcNo(k)}</a>`).join(',') + '</sup>'
  : '';

// --- Datensatz laden ------------------------------------------------------
async function loadDataset() {
  // 1. importierter, signierter Datensatz
  let stored = null;
  try { stored = localStorage.getItem(STORE_DS); } catch { /* Speicher nicht verfügbar */ }
  if (stored) {
    const v = await verifySigned(stored, TRUSTED_KEYS);
    if (v.ok) return use(normalize(v.dataset), 'signed');
    showImportError('Der gespeicherte Datensatz wurde nicht verwendet: ' + v.error);
  }
  // 2. Demo-Datensatz der App
  try {
    const res = await fetch('data/demo.json', { cache: 'no-cache' });
    if (res.ok) return use(normalize(await res.json()), 'demo');
  } catch { /* z. B. file:// */ }
  // 3. kein Datensatz
  return use(null, 'none');
}

function use(m, st) {
  model = m; state = st; engine = m ? createEngine(m) : null;
  srcKeys = m ? Object.keys(m.sources) : [];
  buildUi();
  render();
}

async function importFile(file) {
  showImportError('');
  if (!file) return;
  if (file.size > 2_000_000) return showImportError('Die Datei ist zu groß für einen Datensatz.');
  const text = await file.text();
  const v = await verifySigned(text, TRUSTED_KEYS);
  if (!v.ok) return showImportError(v.error);
  try { localStorage.setItem(STORE_DS, text); } catch {
    showImportError('Hinweis: Der Datensatz konnte nicht dauerhaft gespeichert werden und gilt nur bis zum Schließen.');
  }
  use(normalize(v.dataset), 'signed');
  $('dataDlg').close();
}

function resetToDemo() {
  try { localStorage.removeItem(STORE_DS); } catch { /* ignorieren */ }
  showImportError('');
  loadDataset();
  $('dataDlg').close();
}

function showImportError(msg) {
  const el = $('importErr');
  el.hidden = !msg;
  el.textContent = msg;
}

// --- Oberfläche aus dem Datensatz -----------------------------------------
function fillSelect(sel, placeholder) {
  const prev = sel.value;
  sel.innerHTML = '';
  sel.append(new Option(placeholder, ''));
  if (!model) return;
  for (const o of model.opioids) sel.append(new Option(o.verified ? o.name : `${o.name} (nicht verifiziert)`, o.id));
  if (model.hintOnly.length) {
    const g = document.createElement('optgroup');
    g.label = 'Ohne Umrechnung, nur Hinweis';
    for (const h of model.hintOnly) g.append(new Option(h.name, h.id));
    sel.append(g);
  }
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function segment(group, name, values, label, def) {
  group.querySelector('.opts')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'opts';
  wrap.innerHTML = values.map(v =>
    `<label><input type="radio" name="${name}" value="${v}"${v === def ? ' checked' : ''}><span>${label(v)}</span></label>`).join('');
  group.append(wrap);
}

function buildUi() {
  const has = !!model;
  $('form').hidden = !has;
  for (const id of ['cur1', 'cur2', 'target']) fillSelect($(id), 'Opioid wählen');
  if (has) {
    segment($('redGroup'), 'red', model.rules.reductionOptions, v => `${v} %`, model.rules.reductionDefault);
    segment($('bolGroup'), 'bol', model.rules.bolusDivisors, v => `1/${v}`, model.rules.bolusDefault);
  }
  $('sources').innerHTML = srcKeys.map((k, i) => {
    const s = model.sources[k];
    const text = s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : esc(s.label);
    return `<li id="q${i + 1}" data-key="${esc(k)}">${text}</li>`;
  }).join('');
  $('srcCount').textContent = `${srcKeys.length} Einträge`;
  restoreForm();
  renderStatus();
}

function renderStatus() {
  const box = $('dsStatus');
  const info = $('dsInfo');
  if (!model) {
    box.className = 'ds ds-alert';
    box.innerHTML = 'Kein Datensatz geladen. Bitte einen Datensatz importieren.';
    info.innerHTML = '<p>Es ist kein Datensatz geladen.</p>';
    return;
  }
  const m = model.meta;
  const exp = validity(m);
  const line = `${esc(m.name)}, Version ${esc(m.version)}`;
  if (state === 'demo' || m.demo) {
    box.className = 'ds ds-alert';
    box.innerHTML = `<strong>Demo-Daten</strong>: nur zum Ausprobieren der Software, nicht für die Patientenversorgung.`;
  } else if (exp === 'expired') {
    box.className = 'ds ds-alert';
    box.innerHTML = `<strong>Datensatz abgelaufen</strong> (gültig bis ${dateDe(m.validUntil)}). Bitte aktuellen Datensatz importieren.`;
  } else {
    box.className = 'ds';
    box.innerHTML = `Datensatz: ${line}${m.validUntil ? `, gültig bis ${dateDe(m.validUntil)}` : ''}`;
  }
  info.innerHTML = `
    <dl>
      <dt>Name</dt><dd>${esc(m.name)}</dd>
      <dt>Version</dt><dd>${esc(m.version)}</dd>
      <dt>Herausgeber</dt><dd>${esc(m.curator)}</dd>
      ${m.validUntil ? `<dt>Gültig bis</dt><dd>${dateDe(m.validUntil)}${exp === 'expired' ? ' (abgelaufen)' : ''}</dd>` : ''}
      <dt>Herkunft</dt><dd>${state === 'signed' ? (getAbo() ? 'Abo-Zugang, Signatur geprüft' : 'importiert, Signatur geprüft') : 'mit der App ausgeliefert (Demo)'}</dd>
      ${m.license ? `<dt>Lizenz</dt><dd>${esc(m.license)}</dd>` : ''}
    </dl>`;
  $('resetDemo').hidden = state !== 'signed';
}

// --- Formularzustand ------------------------------------------------------
const radio = (name) => Number(document.querySelector(`input[name="${name}"]:checked`)?.value);
const setRadio = (name, v) => { const el = document.querySelector(`input[name="${name}"][value="${v}"]`); if (el) el.checked = true; };

function save() {
  if (!model) return;
  try {
    const s = { red: radio('red'), bol: radio('bol'), row2: !$('row2').hidden };
    for (const k of ['cur1', 'dose1', 'cur2', 'dose2', 'target']) s[k] = $(k).value;
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch { /* Speicher nicht verfügbar */ }
}
function restoreForm() {
  if (!model) return;
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!s) return;
    for (const k of ['dose1', 'dose2']) if (s[k] != null) $(k).value = s[k];
    for (const k of ['cur1', 'cur2', 'target']) {
      if (s[k] && [...$(k).options].some(o => o.value === s[k])) $(k).value = s[k];
    }
    setRadio('red', s.red); setRadio('bol', s.bol);
    showRow2(!!s.row2);
  } catch { /* ignorieren */ }
}
function showRow2(on) {
  $('row2').hidden = !on; $('add2').hidden = on;
  if (!on) { $('cur2').value = ''; $('dose2').value = ''; }
}

// --- Ergebnis -------------------------------------------------------------
function markUsed(keys) {
  for (const li of $('sources').children) li.classList.toggle('used', keys.includes(li.dataset.key));
}

function render(animate = false) {
  const out = $('result');
  if (!engine) { out.innerHTML = ''; markUsed([]); return; }
  const { byId, hintById } = model;
  for (const n of [1, 2]) { const op = byId[$(`cur${n}`).value]; $(`unit${n}`).textContent = op ? unitLabel(op) : ''; }
  save();

  const current = [{ id: $('cur1').value, dose: $('dose1').value }];
  if (!$('row2').hidden && $('cur2').value) current.push({ id: $('cur2').value, dose: $('dose2').value });

  const curHint = current.some(c => hintById[c.id]);
  if (!current[0].id || (!curHint && (!$('dose1').value.trim() || !$('target').value))) {
    out.innerHTML = '<p class="empty">Aktuelles Opioid mit Tagesdosis und ein Zielopioid wählen, dann erscheint hier die Umrechnung.</p>';
    markUsed([]);
    return;
  }

  const r = engine.convert({ current, targetId: $('target').value, reductionPct: radio('red'), bolusDivisor: radio('bol') });
  if (!r.ok) { out.innerHTML = `<p class="err">${r.errors.map(esc).join('<br>')}</p>`; markUsed([]); return; }
  markUsed(r.sources);

  // Datensatz-Warnungen stehen immer im Ergebnis, nicht nur oben
  const dsWarn = [];
  if (state === 'demo' || model.meta.demo) dsWarn.push('Demo-Daten: nicht für die Patientenversorgung.');
  if (validity(model.meta) === 'expired') dsWarn.push(`Datensatz abgelaufen (gültig bis ${dateDe(model.meta.validUntil)}).`);
  const all = [...dsWarn, ...r.warnings];
  const warn = all.length ? `<ul class="warn">${all.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
  const factors = r.factors ? `<ul class="factors">${r.factors.map(f =>
    `<li>${esc(f.name)}: Faktor ${factorText(f.factor)} zu Morphin p.o.${refs(f.src)}</li>`).join('')}</ul>` : '';
  const origin = `<p class="rx-origin">Datensatz: ${esc(model.meta.name)}, Version ${esc(model.meta.version)}</p>`;

  if (r.hintOnly) {
    const mmeRow = r.mme ? `<dl><dt>Morphinäquivalent bisher</dt><dd>${fmtRange(r.mme)} mg/d</dd></dl>` : '';
    out.innerHTML = r.hints.map(h => `
      <article class="rx${animate ? ' fresh' : ''}">
        <div class="rx-head">
          <p class="rx-drug">${esc(h.name)}</p>
          <p class="rx-dose rx-dose-text">Keine Umrechnung</p>
          <p class="rx-note">Hinweis statt Dosis${refs(h.src)}</p>
        </div>
        <div class="rx-body">
          <p>${esc(h.text)}</p>
          ${mmeRow}
          ${factors}
          ${origin}
        </div>
        ${warn}
      </article>`).join('');
    return;
  }

  const u = r.target.unit;
  const bolus = r.bolus.map(b => `<li><span>${esc(b.name)}</span><b>${fmtRange(b.range)} mg</b></li>`).join('');
  out.innerHTML = `
    <article class="rx${animate ? ' fresh' : ''}">
      <div class="rx-head">
        <p class="rx-drug">${esc(r.target.name)}</p>
        <p class="rx-dose">${fmtRange(r.reduced)}<small>${u}</small></p>
        <p class="rx-note">${r.reductionPct ? `Tagesdosis nach ${r.reductionPct} % Reduktion` : 'Tagesdosis ohne Reduktion'}${refs(r.reductionSrc)}</p>
      </div>
      <div class="rx-body">
        <dl>
          <dt>Äquivalent ohne Reduktion</dt><dd>${fmtRange(r.equiv)} ${u}</dd>
          <dt>Morphinäquivalent bisher</dt><dd>${fmtRange(r.mme)} mg/d</dd>
        </dl>
        ${bolus ? `<h3>Bedarfsdosis, 1/${r.bolusDivisor} der Tagesdosis${refs(r.bolusSrc)}</h3><ul class="bolus">${bolus}</ul>` : ''}
        ${factors}
        ${origin}
      </div>
      ${warn}
    </article>`;
}

// --- Ereignisse -----------------------------------------------------------
$('add2').addEventListener('click', () => { showRow2(true); $('cur2').focus(); render(); });
$('rm2').addEventListener('click', () => { showRow2(false); $('add2').focus(); render(true); });
$('form').addEventListener('input', (e) => render(e.target.tagName !== 'INPUT' || e.target.type === 'radio'));
$('form').addEventListener('submit', e => e.preventDefault());
$('infoBtn').addEventListener('click', () => $('info').showModal());
$('dataBtn').addEventListener('click', () => $('dataDlg').showModal());
$('dsStatus').addEventListener('click', () => $('dataDlg').showModal());
$('importFile').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
$('resetDemo').addEventListener('click', resetToDemo);
// Verweis im Ergebnis: Quellenverzeichnis aufklappen und zur Quelle springen
$('result').addEventListener('click', (e) => {
  const a = e.target.closest('sup a');
  if (!a) return;
  e.preventDefault();
  const li = document.querySelector(a.getAttribute('href'));
  if (!li) return;
  $('srcBox').open = true;
  for (const x of $('sources').children) x.classList.toggle('hit', x === li);
  li.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
});


// --- Abo-Zugang: Datensatz per HTTPS abrufen --------------------------------
function getAbo() { try { return JSON.parse(localStorage.getItem(STORE_ABO) || 'null'); } catch { return null; } }
function setAbo(a) { try { a ? localStorage.setItem(STORE_ABO, JSON.stringify(a)) : localStorage.removeItem(STORE_ABO); } catch { /* ignorieren */ } }

/** Versionen wie 2026.12.1 numerisch vergleichen: <0, 0, >0 */
function versionCmp(a, b) {
  const pa = String(a).split(/[.\-]/), pb = String(b).split(/[.\-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0', y = pb[i] ?? '0';
    const nx = Number(x), ny = Number(y);
    const d = (Number.isFinite(nx) && Number.isFinite(ny)) ? nx - ny : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}

function aboUrlOk(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname));
  } catch { return false; }
}

const basicAuth = (user, pass) => 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${pass}`)));

/**
 * Datensatz vom Abo-Endpunkt holen, Signatur prüfen und übernehmen.
 * @returns {Promise<{ok:boolean, changed?:boolean, msg:string}>}
 */
async function fetchAbo(abo) {
  let res;
  try {
    res = await fetch(abo.url, { headers: { Authorization: basicAuth(abo.user, abo.pass) }, cache: 'no-cache', credentials: 'omit', mode: 'cors' });
  } catch {
    return { ok: false, msg: 'Server nicht erreichbar. Es wird mit dem zuletzt geladenen Datensatz gerechnet.' };
  }
  if (res.status === 401) return { ok: false, msg: 'Zugang abgelehnt: Benutzer oder Passwort falsch, oder das Abo ist abgelaufen.' };
  if (res.status === 429) return { ok: false, msg: 'Zu viele Abrufe. Bitte später erneut versuchen.' };
  if (!res.ok) return { ok: false, msg: `Abruf fehlgeschlagen (HTTP ${res.status}).` };
  const text = await res.text();
  if (text.length > 2_000_000) return { ok: false, msg: 'Antwort zu groß für einen Datensatz.' };
  const v = await verifySigned(text, TRUSTED_KEYS);
  if (!v.ok) return { ok: false, msg: v.error };

  const cur = state === 'signed' ? model.meta : null;
  const neu = v.dataset.dataset;
  if (cur && cur.id === neu.id) {
    const d = versionCmp(neu.version, cur.version);
    if (d < 0) return { ok: false, msg: `Server liefert ältere Version ${neu.version} – aktuelle Version ${cur.version} bleibt aktiv.` };
    if (d === 0) return { ok: true, changed: false, msg: `Datensatz ist aktuell (Version ${cur.version}).` };
  }
  try { localStorage.setItem(STORE_DS, text); } catch { /* nur für diese Sitzung */ }
  use(normalize(v.dataset), 'signed');
  return { ok: true, changed: true, msg: `Datensatz übernommen: Version ${neu.version}.` };
}

async function checkAbo(force = false) {
  const abo = getAbo();
  if (!abo) return;
  if (!force && abo.lastCheck && Date.now() - abo.lastCheck < ABO_INTERVAL && state === 'signed') return;
  const r = await fetchAbo(abo);
  const now = Date.now();
  setAbo({ ...abo, lastCheck: now, ...(r.ok ? { lastOk: now, lastError: null } : { lastError: r.msg }) });
  renderAbo(r.msg);
  if (r.changed) toast(r.msg);
  else if (!r.ok && force) toast(r.msg);
  return r;
}

function renderAbo(msg) {
  const abo = getAbo();
  $('aboForm').hidden = !!abo;
  $('aboActive').hidden = !abo;
  const when = (t) => t ? new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–';
  if (!abo) { $('aboStatus').textContent = 'Mit einem Abo-Zugang lädt die App neue Datensätze automatisch. Adresse und Zugangsdaten erhalten Sie vom Herausgeber.'; return; }
  const host = (() => { try { return new URL(abo.url).host; } catch { return abo.url; } })();
  $('aboStatus').textContent = `Verbunden als ${abo.user} (${host}). Letzte erfolgreiche Prüfung: ${when(abo.lastOk)}.` +
    (abo.lastError ? ` Letzter Fehler: ${abo.lastError}` : '') + (msg && msg !== abo.lastError ? ` ${msg}` : '');
}

let toastTimer = null;
function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 5000);
}

$('aboForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const abo = { url: $('aboUrl').value.trim(), user: $('aboUser').value.trim(), pass: $('aboPass').value };
  if (!aboUrlOk(abo.url)) { $('aboStatus').textContent = 'Die Adresse muss mit https:// beginnen.'; return; }
  $('aboStatus').textContent = 'Verbinde …';
  const r = await fetchAbo(abo);
  if (!r.ok) { $('aboStatus').textContent = r.msg; return; }
  const now = Date.now();
  setAbo({ ...abo, lastCheck: now, lastOk: now, lastError: null });
  $('aboPass').value = '';
  renderAbo(r.msg);
  toast(r.msg);
});
$('aboNow').addEventListener('click', () => { $('aboStatus').textContent = 'Prüfe …'; checkAbo(true); });
$('aboRemove').addEventListener('click', () => { setAbo(null); renderAbo(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkAbo(); });

loadDataset().then(() => { renderAbo(); checkAbo(); });

try {
  if (!localStorage.getItem(STORE + ':ack')) { $('info').showModal(); localStorage.setItem(STORE + ':ack', '1'); }
} catch { /* ignorieren */ }

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Neuer Service Worker übernimmt -> einmal neu laden, damit die neue Version sofort sichtbar ist
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
}
})();
