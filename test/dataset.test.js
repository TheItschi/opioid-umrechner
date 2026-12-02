import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import '../src/dataset.js';
import { fixture } from './fixture.js';

const { validate, normalize, validity, verifySigned, SIGNED_FORMAT } = globalThis.OpioidDataset;
const clone = (o) => JSON.parse(JSON.stringify(o));

test('Test-Datensatz und Demo-Datensatz sind gültig', () => {
  assert.deepEqual(validate(fixture()), []);
  const demo = JSON.parse(readFileSync(new URL('../data/demo.json', import.meta.url)));
  assert.deepEqual(validate(demo), []);
  assert.equal(demo.dataset.demo, true);
});

test('Validierung lehnt fehlerhafte Datensätze ab', () => {
  const cases = [
    ['falsche Schema-Version', d => { d.schema = 2; }],
    ['factor min > max', d => { d.opioids[2].factor = [2, 1.5]; }],
    ['factor 0', d => { d.opioids[2].factor = [0, 1]; }],
    ['unbekannte Einheit', d => { d.opioids[2].unit = 'ml'; }],
    ['unbekannte Quelle', d => { d.opioids[2].src = ['X']; }],
    ['doppelte id', d => { d.opioids[3].id = 'a_po'; }],
    ['id kollidiert mit Hinweis', d => { d.hintOnly[0].id = 'a_po'; }],
    ['Default nicht in Optionen', d => { d.rules.reductionDefault = 40; }],
    ['Bedarf-Alternative unbekannt', d => { d.rules.bolusAlternatives = ['nix']; }],
    ['Bedarf-Alternative in µg/h', d => { d.rules.bolusAlternatives = ['patch']; }],
    ['http statt https', d => { d.sources.S1.url = 'http://example.org'; }],
    ['validUntil falsches Format', d => { d.dataset.validUntil = '30.06.2027'; }],
    ['Hinweistext fehlt', d => { delete d.hintOnly[0].asTarget; }],
  ];
  for (const [name, mutate] of cases) {
    const d = clone(fixture()); mutate(d);
    assert.ok(validate(d).length > 0, name);
    assert.throws(() => normalize(d), /Ungültiger Datensatz/, name);
  }
});

test('Ablaufdatum', () => {
  assert.equal(validity({}), 'none');
  assert.equal(validity({ validUntil: '2027-06-30' }, new Date('2027-06-30T12:00:00')), 'valid');
  assert.equal(validity({ validUntil: '2027-06-30' }, new Date('2027-07-01T00:00:01')), 'expired');
});

// --- Signatur -------------------------------------------------------------
const b64 = (u8) => Buffer.from(u8).toString('base64');
async function keypair() {
  const kp = await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pub = b64(new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey)));
  return { kp, pub };
}
async function sign(kp, keyId, ds) {
  const payload = JSON.stringify(ds);
  const sig = await webcrypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(payload));
  return JSON.stringify({ format: SIGNED_FORMAT, keyId, payload, signature: b64(new Uint8Array(sig)) });
}

test('Signierter Datensatz: gültig, manipuliert, fremder Schlüssel, falsches Format', async () => {
  const { kp, pub } = await keypair();
  const other = await keypair();
  const file = await sign(kp, 'k1', fixture());

  const ok = await verifySigned(file, { k1: pub });
  assert.equal(ok.ok, true); assert.equal(ok.keyId, 'k1'); assert.equal(ok.dataset.dataset.id, 'test');

  const env = JSON.parse(file);
  const tampered = JSON.stringify({ ...env, payload: env.payload.replace('"factor":[1.5,2]', '"factor":[15,20]') });
  assert.notEqual(tampered, file);
  assert.match((await verifySigned(tampered, { k1: pub })).error, /Signatur ungültig/);

  assert.match((await verifySigned(file, { k1: other.pub })).error, /Signatur ungültig/);
  assert.match((await verifySigned(file, {})).error, /Unbekannter Signaturschlüssel/);
  assert.match((await verifySigned('{"x":1}', { k1: pub })).error, /Keine signierte/);
  assert.match((await verifySigned('kein json', { k1: pub })).error, /kein gültiges JSON/);

  const bad = clone(fixture()); bad.opioids[0].factor = [0, 0];
  assert.match((await verifySigned(await sign(kp, 'k1', bad), { k1: pub })).error, /Datensatz fehlerhaft/);
});
