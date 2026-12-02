import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/dataset.js';
import '../src/calc.js';
import { fixture } from './fixture.js';

const { normalize } = globalThis.OpioidDataset;
const { createEngine, parseDose, fmt, fmtRange } = globalThis.OpioidCalc;
const eng = createEngine(normalize(fixture()));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const conv = (id, dose, targetId, extra = {}) => eng.convert({ current: [{ id, dose }], targetId, reductionPct: 0, ...extra });

test('parseDose: Komma, Punkt, ungültig', () => {
  assert.equal(parseDose('12,5'), 12.5);
  assert.equal(parseDose('12.5'), 12.5);
  assert.ok(Number.isNaN(parseDose('1,2,3')));
  assert.ok(Number.isNaN(parseDose('')));
  assert.ok(Number.isNaN(parseDose('-5')));
});

test('MME als Spanne aus min/max-Faktoren', () => {
  const [lo, hi] = eng.mmeRange([{ id: 'a_po', dose: 30 }]);
  near(lo, 45); near(hi, 60);
});

test('Pflaster: µg/h -> mg/d (×24/1000)', () => {
  near(eng.mmeRange([{ id: 'patch', dose: 25 }])[0], 60);
  const r = conv('ref_po', 60, 'patch');
  near(r.equiv[0], 25); near(r.equiv[1], 25);
  assert.equal(r.target.unit, 'µg/h');
});

test('Zielspanne ist die weiteste Spanne [MMEmin/Zielmax, MMEmax/Zielmin]', () => {
  const r = conv('a_po', 60, 'b_po'); // MME 90–120
  near(r.equiv[0], 90 / 7.5); near(r.equiv[1], 120 / 5);
});

test('Reduktion auf beide Grenzen', () => {
  const r = eng.convert({ current: [{ id: 'ref_po', dose: 100 }], targetId: 'a_po', reductionPct: 30 });
  near(r.reduced[0], 50 * 0.7); near(r.reduced[1], 100 / 1.5 * 0.7);
});

test('Zwei aktuelle Opioide werden addiert', () => {
  const r = eng.convert({ current: [{ id: 'patch', dose: 25 }, { id: 'ref_po', dose: 20 }], targetId: 'ref_po', reductionPct: 0 });
  near(r.equiv[0], 80);
});

test('Bedarf: 1/n der reduzierten Dosis, im Ziel und in den Alternativen', () => {
  const r = eng.convert({ current: [{ id: 'ref_po', dose: 120 }], targetId: 'b_po', reductionPct: 30, bolusDivisor: 6 });
  const b = r.bolus.find(x => x.id === 'b_po');
  near(b.range[0], r.reduced[0] / 6); near(b.range[1], r.reduced[1] / 6);
  near(r.bolus.find(x => x.id === 'ref_po').range[0], 120 * 0.7 / 6);
  assert.ok(r.bolus.some(x => x.id === 'ref_sc'));
});

test('Bedarf bei Pflaster-Ziel nur in den Alternativen', () => {
  const r = conv('ref_po', 60, 'patch');
  assert.ok(!r.bolus.some(x => x.id === 'patch'));
  assert.ok(r.bolus.some(x => x.id === 'ref_po'));
});

test('Warnungen: Höchstdosis, nicht verifiziert, Spezialist, hohe MME, Hinweistext', () => {
  assert.ok(conv('a_po', 450, 'ref_po').warnings.some(w => /höchstdosis/i.test(w)));
  assert.ok(conv('ref_po', 60, 'c_unv').warnings.some(w => /nicht gegen aktuelle Leitlinie/.test(w)));
  assert.ok(conv('ref_po', 60, 'spec').warnings.some(w => /Palliativ-Spezialisten/.test(w)));
  const hi = eng.convert({ current: [{ id: 'ref_po', dose: 200 }], targetId: 'a_po', reductionPct: 30 });
  assert.ok(hi.warnings.some(w => /50 %/.test(w)));
  assert.ok(hi.sources.includes('S1'));
  assert.ok(conv('ref_po', 60, 'patch').warnings.some(w => /Wirkbeginn/.test(w)));
});

test('Hinweis-Einträge: als Ziel mit MME, als aktuelles Opioid ohne Dosis', () => {
  const t = conv('ref_po', 60, 'hint_x');
  assert.equal(t.hintOnly, true); assert.equal(t.reduced, undefined); near(t.mme[0], 60);
  assert.match(t.hints[0].text, /Titration/);
  const c = eng.convert({ current: [{ id: 'hint_x', dose: '' }], targetId: 'ref_po' });
  assert.equal(c.ok, true); assert.equal(c.hintOnly, true); assert.match(c.hints[0].text, /keine Umrechnung/);
});

test('Quellen und Faktorliste ohne Dubletten', () => {
  const r = eng.convert({ current: [{ id: 'a_po', dose: 60 }, { id: 'patch', dose: 25 }], targetId: 'patch', reductionPct: 30 });
  assert.equal(r.factors.length, 2);
  for (const s of ['S1', 'S2', 'S3']) assert.ok(r.sources.includes(s), s);
});

test('Validierung der Eingaben, nur Optionen aus dem Datensatz', () => {
  assert.equal(conv('ref_po', '', 'a_po').ok, false);
  assert.equal(conv('ref_po', 60, 'ref_po').ok, false);
  assert.equal(eng.convert({ current: [{ id: 'a_po', dose: 10 }, { id: 'a_po', dose: 10 }], targetId: 'b_po' }).ok, false);
  assert.equal(eng.convert({ current: [{ id: 'a_po', dose: 10 }], targetId: 'b_po', reductionPct: 40 }).ok, false);
  assert.equal(eng.convert({ current: [{ id: 'a_po', dose: 10 }], targetId: 'b_po', bolusDivisor: 12 }).ok, false);
  assert.equal(conv('unbekannt', 10, 'b_po').ok, false);
});

test('Formatierung deutsch', () => {
  assert.equal(fmt(0.625), '0,63');
  assert.equal(fmt(7.25), '7,3');
  assert.equal(fmt(46.67), '47');
  assert.equal(fmtRange([25, 25]), '25');
});
