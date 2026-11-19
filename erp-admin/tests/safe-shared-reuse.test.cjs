const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, { exports, Intl });
  return exports;
}
const { normalizeWhitespace } = load('src/utils/normalizeWhitespace.ts');
const { createPublicationGate } = load('src/features/contenido/utils/createPublicationGate.ts');
const { readJson } = load('src/lib/http/read-json.ts');
const { formatCurrency } = load('src/utils/formatCurrency.ts');

test('currency preserves USD en-US display, rounding and grouping', () => {
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatCurrency(1234.567), '$1,234.57');
  assert.equal(formatCurrency(-12.345), '-$12.35');
});

test('whitespace normalization preserves accents, punctuation and case', () => {
  assert.equal(normalizeWhitespace(' \tNiño\n  Café 1-2\u00a0'), 'Niño Café 1-2');
  assert.equal(normalizeWhitespace(' \n\t '), '');
  assert.equal(normalizeWhitespace('a\u200bb'), 'a\u200bb');
});

test('publication gate rejects concurrent work and can be reused after completion', async () => {
  const gate = createPublicationGate();
  let finish;
  let calls = 0;
  const first = gate(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
  assert.equal(await gate(async () => { calls++; return 2; }), null);
  finish(1);
  assert.equal(await first, 1);
  assert.equal(calls, 1);
  assert.equal(await gate(async () => 3), 3);
});

test('publication gate propagates the original error and unlocks after rejection', async () => {
  const gate = createPublicationGate();
  const error = new Error('publish failed');
  await assert.rejects(gate(async () => { throw error; }), caught => caught === error);
  await assert.rejects(gate(() => { throw error; }), caught => caught === error);
  assert.equal(await gate(async () => 'retry'), 'retry');
});

test('publication gate instances remain independent', async () => {
  let finish;
  const pending = createPublicationGate()(() => new Promise(resolve => { finish = resolve; }));
  assert.equal(await createPublicationGate()(async () => 42), 42);
  finish(null);
  await pending;
});

test('JSON reader preserves objects, arrays, primitives and null', async () => {
  for (const value of [{ ok: true }, [1, 2], 'value', 12, false, null]) {
    assert.deepEqual(await readJson(Response.json(value)), value);
  }
});

test('JSON reader returns null for invalid, empty, 204 and already consumed bodies', async () => {
  const consumed = Response.json({ ok: true });
  await consumed.json();
  for (const response of [new Response('invalid'), new Response(''), new Response(null, { status: 204 }), consumed]) {
    assert.equal(await readJson(response), null);
  }
});

test('JSON reader preserves parsing behavior regardless of HTTP status', async () => {
  assert.deepEqual(await readJson(Response.json({ message: 'denied' }, { status: 403 })), { message: 'denied' });
  let reads = 0;
  assert.equal(await readJson({ status: 204, json: async () => { reads++; return null; } }), null);
  assert.equal(reads, 1);
});

test('JSON reader tolerates rejected and synchronously throwing readers', async () => {
  assert.equal(await readJson({ json: async () => { throw new Error('read failed'); } }), null);
  assert.equal(await readJson({ json: () => { throw new Error('read failed'); } }), null);
});
