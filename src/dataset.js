// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Icsezer Consulting
// Datensätze: Format prüfen, normalisieren, Signatur verifizieren.
// Klassisches Script (läuft auch per file://) und in Node (Tests).
(function () {
'use strict';

const SCHEMA_VERSION = 1;
const SIGNED_FORMAT = 'opioid-dataset-signed';
const UNITS = ['mg', 'ugh'];
const ID_RE = /^[a-z0-9_]{1,40}$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v, max = 2000) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Prüft einen (entpackten) Datensatz. Gibt eine Liste von Fehlern zurück; leer = gültig.
 * Bewusst streng: Ein fehlerhafter Datensatz darf nie zum Rechnen verwendet werden.
 */
function validate(ds) {
  const e = [];
  if (!isObj(ds)) return ['Datensatz ist kein Objekt.'];
  if (ds.schema !== SCHEMA_VERSION) e.push(`Nicht unterstützte Schema-Version: ${ds.schema} (erwartet ${SCHEMA_VERSION}).`);

  const m = ds.dataset;
  if (!isObj(m)) e.push('Feld "dataset" fehlt.');
  else {
    if (!isStr(m.id, 80)) e.push('dataset.id fehlt.');
    if (!isStr(m.name, 120)) e.push('dataset.name fehlt.');
    if (!isStr(m.version, 40)) e.push('dataset.version fehlt.');
    if (!isStr(m.curator, 120)) e.push('dataset.curator fehlt.');
    if (m.validUntil != null && !/^\d{4}-\d{2}-\d{2}$/.test(m.validUntil)) e.push('dataset.validUntil muss JJJJ-MM-TT sein.');
    if (m.demo != null && typeof m.demo !== 'boolean') e.push('dataset.demo muss true/false sein.');
  }

  const r = ds.rules;
  if (!isObj(r)) e.push('Feld "rules" fehlt.');
  else {
    const okList = (a, lo, hi) => Array.isArray(a) && a.length > 0 && a.every(x => Number.isInteger(x) && x >= lo && x <= hi);
    if (!okList(r.reductionOptions, 0, 75)) e.push('rules.reductionOptions: Liste ganzer Zahlen 0–75.');
    if (!Number.isInteger(r.reductionDefault) || !(r.reductionOptions || []).includes(r.reductionDefault)) e.push('rules.reductionDefault muss in reductionOptions enthalten sein.');
    if (!okList(r.bolusDivisors, 2, 24)) e.push('rules.bolusDivisors: Liste ganzer Zahlen 2–24.');
    if (!Number.isInteger(r.bolusDefault) || !(r.bolusDivisors || []).includes(r.bolusDefault)) e.push('rules.bolusDefault muss in bolusDivisors enthalten sein.');
    if (r.highMme != null && !(isNum(r.highMme) && r.highMme > 0)) e.push('rules.highMme muss > 0 sein.');
    if (r.highMmeReduction != null && !(Number.isInteger(r.highMmeReduction) && r.highMmeReduction > 0 && r.highMmeReduction <= 75)) e.push('rules.highMmeReduction muss 1–75 sein.');
    if (r.bolusAlternatives != null && !Array.isArray(r.bolusAlternatives)) e.push('rules.bolusAlternatives muss eine Liste sein.');
  }

  const src = ds.sources;
  if (!isObj(src)) e.push('Feld "sources" fehlt.');
  else for (const [k, s] of Object.entries(src)) {
    if (!ID_RE.test(k.toLowerCase())) e.push(`Quelle "${k}": ungültiger Schlüssel.`);
    if (!isObj(s) || !isStr(s.label, 400)) e.push(`Quelle "${k}": label fehlt.`);
    else if (s.url != null && !/^https:\/\//.test(s.url)) e.push(`Quelle "${k}": url muss mit https:// beginnen.`);
  }
  const srcOk = (list, where) => {
    if (!Array.isArray(list)) { e.push(`${where}: src muss eine Liste sein.`); return; }
    for (const s of list) if (!isObj(src) || !src[s]) e.push(`${where}: unbekannte Quelle "${s}".`);
  };
  if (isObj(r) && isObj(r.ruleSources)) {
    if (r.ruleSources.reduction) srcOk(r.ruleSources.reduction, 'rules.ruleSources.reduction');
    if (r.ruleSources.bolus) srcOk(r.ruleSources.bolus, 'rules.ruleSources.bolus');
    if (r.ruleSources.highMme) srcOk(r.ruleSources.highMme, 'rules.ruleSources.highMme');
  }

  const ids = new Set();
  const checkId = (id, where) => {
    if (!isStr(id, 40) || !ID_RE.test(id)) e.push(`${where}: ungültige id.`);
    else if (ids.has(id)) e.push(`${where}: id "${id}" doppelt.`);
    else ids.add(id);
  };

  if (!Array.isArray(ds.opioids) || ds.opioids.length === 0) e.push('Feld "opioids" fehlt oder ist leer.');
  else ds.opioids.forEach((o, i) => {
    const w = `opioids[${i}]${o && o.id ? ` (${o.id})` : ''}`;
    if (!isObj(o)) { e.push(`${w}: kein Objekt.`); return; }
    checkId(o.id, w);
    if (!isStr(o.name, 120)) e.push(`${w}: name fehlt.`);
    if (!UNITS.includes(o.unit)) e.push(`${w}: unit muss ${UNITS.join(' oder ')} sein.`);
    if (!Array.isArray(o.factor) || o.factor.length !== 2 || !o.factor.every(f => isNum(f) && f > 0) || o.factor[0] > o.factor[1]) {
      e.push(`${w}: factor muss [min, max] mit 0 < min ≤ max sein.`);
    }
    if (typeof o.rapid !== 'boolean') e.push(`${w}: rapid muss true/false sein.`);
    if (typeof o.verified !== 'boolean') e.push(`${w}: verified muss true/false sein.`);
    if (o.specialist != null && typeof o.specialist !== 'boolean') e.push(`${w}: specialist muss true/false sein.`);
    if (o.maxDaily != null && !(isNum(o.maxDaily) && o.maxDaily > 0)) e.push(`${w}: maxDaily muss > 0 sein.`);
    if (o.maxSrc != null) srcOk([o.maxSrc], w);
    if (o.note != null && !isStr(o.note, 400)) e.push(`${w}: note zu lang oder leer.`);
    srcOk(o.src, w);
  });

  if (ds.hintOnly != null && !Array.isArray(ds.hintOnly)) e.push('Feld "hintOnly" muss eine Liste sein.');
  else (ds.hintOnly || []).forEach((h, i) => {
    const w = `hintOnly[${i}]${h && h.id ? ` (${h.id})` : ''}`;
    if (!isObj(h)) { e.push(`${w}: kein Objekt.`); return; }
    checkId(h.id, w);
    if (!isStr(h.name, 120)) e.push(`${w}: name fehlt.`);
    if (!isStr(h.asTarget, 1500)) e.push(`${w}: asTarget fehlt.`);
    if (!isStr(h.asCurrent, 1500)) e.push(`${w}: asCurrent fehlt.`);
    srcOk(h.src, w);
  });

  if (isObj(r) && Array.isArray(r.bolusAlternatives) && Array.isArray(ds.opioids)) {
    for (const id of r.bolusAlternatives) {
      const o = ds.opioids.find(x => x && x.id === id);
      if (!o) e.push(`rules.bolusAlternatives: unbekanntes Opioid "${id}".`);
      else if (o.unit !== 'mg') e.push(`rules.bolusAlternatives: "${id}" muss in mg dosiert werden.`);
    }
  }

  return e;
}

/** Aus einem gültigen Datensatz das Modell für Rechenkern und Oberfläche bauen. */
function normalize(ds) {
  const errors = validate(ds);
  if (errors.length) throw new Error('Ungültiger Datensatz:\n' + errors.join('\n'));
  const hintOnly = ds.hintOnly || [];
  return {
    meta: { ...ds.dataset, demo: !!ds.dataset.demo },
    rules: {
      reductionOptions: ds.rules.reductionOptions,
      reductionDefault: ds.rules.reductionDefault,
      bolusDivisors: ds.rules.bolusDivisors,
      bolusDefault: ds.rules.bolusDefault,
      highMme: ds.rules.highMme ?? null,
      highMmeReduction: ds.rules.highMmeReduction ?? null,
      bolusAlternatives: ds.rules.bolusAlternatives || [],
      ruleSources: { reduction: [], bolus: [], highMme: [], ...(ds.rules.ruleSources || {}) },
    },
    sources: ds.sources,
    opioids: ds.opioids,
    hintOnly,
    byId: Object.fromEntries(ds.opioids.map(o => [o.id, o])),
    hintById: Object.fromEntries(hintOnly.map(h => [h.id, h])),
  };
}

/** Ablaufdatum: 'valid' | 'expired' | 'none' */
function validity(meta, today = new Date()) {
  if (!meta.validUntil) return 'none';
  const end = new Date(meta.validUntil + 'T23:59:59');
  return today > end ? 'expired' : 'valid';
}

// --- Signatur (Ed25519 über die exakten UTF-8-Bytes von "payload") -------------
const b64ToBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/**
 * Prüft eine signierte Datensatz-Datei.
 * @param {string} text  Dateiinhalt
 * @param {Object<string,string>} trustedKeys  keyId -> öffentlicher Schlüssel (Ed25519, raw, Base64)
 * @returns {Promise<{ok:true, dataset:object, keyId:string} | {ok:false, error:string}>}
 */
async function verifySigned(text, trustedKeys) {
  let env;
  try { env = JSON.parse(text); } catch { return { ok: false, error: 'Die Datei ist kein gültiges JSON.' }; }
  if (!isObj(env) || env.format !== SIGNED_FORMAT) return { ok: false, error: 'Keine signierte Datensatz-Datei (Feld "format" fehlt oder ist falsch).' };
  if (!isStr(env.keyId, 80) || !isStr(env.signature, 200) || typeof env.payload !== 'string') {
    return { ok: false, error: 'Signierte Datei unvollständig (keyId, signature oder payload fehlt).' };
  }
  const pub = trustedKeys && trustedKeys[env.keyId];
  if (!pub) return { ok: false, error: `Unbekannter Signaturschlüssel "${env.keyId}". Datensatz wird nicht verwendet.` };

  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) return { ok: false, error: 'Dieser Browser kann Signaturen nicht prüfen (WebCrypto fehlt; HTTPS erforderlich).' };
  let valid = false;
  try {
    const key = await subtle.importKey('raw', b64ToBytes(pub), { name: 'Ed25519' }, false, ['verify']);
    valid = await subtle.verify({ name: 'Ed25519' }, key, b64ToBytes(env.signature), new TextEncoder().encode(env.payload));
  } catch (err) {
    return { ok: false, error: 'Signatur konnte nicht geprüft werden (Browser unterstützt Ed25519 evtl. nicht): ' + (err && err.message || err) };
  }
  if (!valid) return { ok: false, error: 'Signatur ungültig: Die Datei wurde verändert oder stammt nicht vom Herausgeber.' };

  let ds;
  try { ds = JSON.parse(env.payload); } catch { return { ok: false, error: 'Signierter Inhalt ist kein gültiges JSON.' }; }
  const errors = validate(ds);
  if (errors.length) return { ok: false, error: 'Datensatz fehlerhaft:\n' + errors.join('\n') };
  return { ok: true, dataset: ds, keyId: env.keyId };
}

globalThis.OpioidDataset = { SCHEMA_VERSION, SIGNED_FORMAT, validate, normalize, validity, verifySigned };
})();
