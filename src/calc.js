// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Icsezer Consulting
// Rechenkern ohne eingebaute Daten und ohne DOM. Klassisches Script (läuft auch per file://), testbar mit node --test.
// Alle Faktoren, Hinweise und Regeln kommen aus einem Datensatz (siehe src/dataset.js, schema/dataset.schema.json).
(function () {
'use strict';

/** "12,5" | "12.5" -> 12.5 ; leer/ungültig -> NaN */
function parseDose(s) {
  if (typeof s === 'number') return s;
  const t = String(s ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

/** Eingabedosis -> mg/d */
function toMgPerDay(op, dose) {
  return op.unit === 'ugh' ? dose * 24 / 1000 : dose;
}

/** mg/d -> Einheit des Opioids (mg/d bzw. µg/h) */
function fromMgPerDay(op, mg) {
  return op.unit === 'ugh' ? mg * 1000 / 24 : mg;
}

function unitLabel(op) {
  return op.unit === 'ugh' ? 'µg/h' : 'mg/d';
}

/** MME-Spanne -> Dosisspanne des Zielopioids (in dessen Einheit). Weiteste Spanne. */
function mmeToTarget(target, [lo, hi]) {
  return [
    fromMgPerDay(target, lo / target.factor[1]),
    fromMgPerDay(target, hi / target.factor[0]),
  ];
}

/**
 * Rechenkern für einen Datensatz.
 * @param {object} model  Ergebnis von OpioidDataset.normalize(datensatz)
 */
function createEngine(model) {
  const { byId, hintById, rules } = model;
  rules.bolusAlternatives = rules.bolusAlternatives || [];

  /** Summe der Morphinäquivalente als Spanne [min, max] in mg/d */
  function mmeRange(current) {
    let lo = 0, hi = 0;
    for (const { id, dose } of current) {
      const op = byId[id];
      if (!op) throw new Error(`Unbekanntes Opioid: ${id}`);
      const mg = toMgPerDay(op, dose);
      lo += mg * op.factor[0];
      hi += mg * op.factor[1];
    }
    return [lo, hi];
  }


  /**
   * @param {object} p
   * @param {{id:string, dose:number|string}[]} p.current  1–2 aktuelle Opioide
   * @param {string} p.targetId   Zielopioid oder ein HINT_ONLY-Eintrag (z. B. 'levomethadon')
   * @param {number} p.reductionPct  0–75
   * @param {number} p.bolusDivisor  6–10
   */
  function convert({ current, targetId, reductionPct = rules.reductionDefault, bolusDivisor = rules.bolusDefault }) {
    const errors = [];
    const warnings = [];

    const cur = current
      .filter(c => c && c.id)
      .map(c => ({ id: c.id, dose: parseDose(c.dose) }));

    if (cur.length === 0) errors.push('Bitte aktuelles Opioid wählen.');

    // Aktuelles Opioid ohne mögliche Umrechnung -> nur Hinweis
    const curHints = cur.filter(c => hintById[c.id]).map(c => hintById[c.id]);
    if (curHints.length) {
      return {
        ok: true, hintOnly: true,
        hints: curHints.map(h => ({ name: h.name, text: h.asCurrent, src: h.src })),
        sources: [...new Set(curHints.flatMap(h => h.src))], warnings: [],
      };
    }

    for (const c of cur) {
      if (!byId[c.id]) errors.push(`Unbekanntes Opioid: ${c.id}`);
      else if (!(c.dose > 0)) errors.push(`Bitte gültige Dosis für ${byId[c.id].name} eingeben.`);
    }
    if (cur.length === 2 && cur[0].id === cur[1].id) errors.push('Dasselbe Opioid wurde zweimal angegeben.');
    if (!targetId) errors.push('Bitte Zielopioid wählen.');
    if (!rules.reductionOptions.includes(reductionPct)) errors.push(`Reduktion ${reductionPct} % ist im Datensatz nicht vorgesehen.`);
    if (!rules.bolusDivisors.includes(bolusDivisor)) errors.push(`Bedarfsanteil 1/${bolusDivisor} ist im Datensatz nicht vorgesehen.`);
    if (errors.length) return { ok: false, errors };

    // Warnungen zur aktuellen Medikation
    for (const c of cur) {
      const op = byId[c.id];
      if (op.maxDaily && c.dose > op.maxDaily) {
        warnings.push(`${op.name}: ${c.dose} ${unitLabel(op)} über Tageshöchstdosis ${op.maxDaily} ${unitLabel(op)}.`);
      }
      if (!op.verified) warnings.push(`${op.name}: Faktor nicht gegen aktuelle Leitlinie verifiziert.`);
      if (op.specialist) warnings.push(`${op.name}: nur nach Rücksprache mit Palliativ-Spezialisten.`);
    }

    const mme = mmeRange(cur);
    const used = new Set();
    const factorInfo = (op) => {
      op.src.forEach(s => used.add(s));
      if (op.maxDaily && op.maxSrc) used.add(op.maxSrc);
      return { id: op.id, name: op.name, factor: op.factor, unit: unitLabel(op), src: op.src, verified: op.verified };
    };
    const factors = cur.map(c => factorInfo(byId[c.id]));

    const th = hintById[targetId];
    if (th) {
      th.src.forEach(s => used.add(s));
      return { ok: true, hintOnly: true, mme, factors, warnings, sources: [...used],
        hints: [{ name: th.name, text: th.asTarget, src: th.src }] };
    }

    const target = byId[targetId];
    if (!target) return { ok: false, errors: [`Unbekanntes Zielopioid: ${targetId}`] };
    if (cur.length === 1 && cur[0].id === targetId) {
      return { ok: false, errors: ['Aktuelles und Zielopioid sind identisch.'] };
    }
    if (!factors.some(f => f.id === target.id)) factors.push(factorInfo(target));
    rules.ruleSources.reduction.forEach(s => used.add(s));
    rules.ruleSources.bolus.forEach(s => used.add(s));
    if (target.specialist) warnings.push(`${target.name}: nur nach Rücksprache mit Palliativ-Spezialisten.`);
    if (!target.verified) warnings.push(`${target.name}: Faktor nicht gegen aktuelle Leitlinie verifiziert.`);
    if (rules.highMme && rules.highMmeReduction && mme[1] > rules.highMme && reductionPct < rules.highMmeReduction) {
      warnings.push(`Vortherapie > ${rules.highMme} mg MME/d: empfohlen ist eine Reduktion um ${rules.highMmeReduction} % (ebenso bei älteren/multimorbiden Patienten).`);
      (rules.ruleSources.highMme || []).forEach(s => used.add(s));
    }

    const keep = 1 - reductionPct / 100;
    const equiv = mmeToTarget(target, mme);
    const reduced = [equiv[0] * keep, equiv[1] * keep];
    const reducedMme = [mme[0] * keep, mme[1] * keep];

    if (target.maxDaily && reduced[0] > target.maxDaily) {
      warnings.push(`Zieldosis überschreitet Tageshöchstdosis ${target.name} (${target.maxDaily} ${unitLabel(target)}) – anderes Zielopioid wählen.`);
    } else if (target.maxDaily && reduced[1] > target.maxDaily) {
      warnings.push(`Obere Spanne über Tageshöchstdosis ${target.name} (${target.maxDaily} ${unitLabel(target)}).`);
    }
    if (target.note) warnings.push(`${target.name}: ${target.note}`);

    // Bedarfsmedikation: 1/n der (reduzierten) Tagesdosis
    const bolusMme = [reducedMme[0] / bolusDivisor, reducedMme[1] / bolusDivisor];
    const bolus = [];
    const asDose = (op) => {
      const [lo, hi] = mmeToTarget(op, bolusMme);
      // Einzeldosis: mg (bei 'ugh'-Ziel nicht sinnvoll – wird oben ausgeschlossen)
      return { id: op.id, name: op.name, range: [lo, hi] };
    };
    if (target.rapid && target.unit === 'mg') bolus.push(asDose(target));
    for (const alt of rules.bolusAlternatives) {
      if (alt !== target.id && byId[alt]) bolus.push(asDose(byId[alt]));
    }

    return {
      ok: true,
      target: { id: target.id, name: target.name, unit: unitLabel(target) },
      mme,
      equiv,
      reduced,
      reductionPct,
      bolusDivisor,
      bolusMme,
      bolus,
      factors,
      reductionSrc: rules.ruleSources.reduction,
      bolusSrc: rules.ruleSources.bolus,
      sources: [...used],
      warnings,
    };
  }


  return { model, mmeRange, convert };
}
/** Zahl deutsch formatieren mit sinnvoller Genauigkeit */
function fmt(n) {
  if (!Number.isFinite(n)) return '–';
  const d = n < 1 ? 2 : n < 10 ? 1 : 0;
  return n.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d });
}

function fmtRange([lo, hi]) {
  const a = fmt(lo), b = fmt(hi);
  return a === b ? a : `${a}–${b}`;
}

globalThis.OpioidCalc = { createEngine, parseDose, toMgPerDay, fromMgPerDay, unitLabel, mmeToTarget, fmt, fmtRange };
})();
