'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inspect, expected } = require('./migration-safety.cjs');

function fakeClient(tables, history) {
  return {
    async query(sql) {
      if (sql.includes('FROM pg_tables')) {
        return { rows: tables.map((tablename) => ({ tablename })) };
      }
      if (sql.includes('SELECT name, timestamp FROM "migrations"')) {
        return { rows: history };
      }
      if (sql.includes('FROM pg_type t')) return { rows: [] };
      throw new Error(`Consulta no esperada: ${sql}`);
    },
  };
}

const core = ['migrations', 'districts', 'categories', 'products', 'orders', 'users'];

test('base nueva acepta la instalación', async () => {
  const result = await inspect(fakeClient([], []));
  assert.equal(result.permitted, true);
  assert.equal(result.scenario, 'FRESH_EMPTY');
});

test('base con tablas y sin historial es bloqueada', async () => {
  const result = await inspect(fakeClient(core, []));
  assert.equal(result.permitted, false);
});

test('historial original de 28 migraciones es bloqueado', async () => {
  const result = await inspect(fakeClient(core, [
    { name: 'InitialSchema1790873923138', timestamp: 1790873923138 },
    { name: 'AddUniqueNormalizedCategoryName1760000000000', timestamp: 1760000000000 },
  ]));
  assert.equal(result.permitted, false);
});

test('reintento de una migración canónica tras rollback es aceptado', async () => {
  const result = await inspect(fakeClient(core, expected.slice(0, 3)));
  assert.equal(result.permitted, true);
  assert.equal(result.scenario, 'CANONICAL_CONTINUATION');
});

test('historial canónico incompleto o fuera de orden es bloqueado', async () => {
  const result = await inspect(fakeClient(core, [expected[0], expected[3]]));
  assert.equal(result.permitted, false);
});

test('historial canónico sin tablas esenciales es bloqueado', async () => {
  const result = await inspect(fakeClient(['migrations'], expected.slice(0, 1)));
  assert.equal(result.permitted, false);
});
