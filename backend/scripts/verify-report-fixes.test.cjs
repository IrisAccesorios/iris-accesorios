'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const orderMigration = read('src/database/migrations/1795100000000-AddOrderStatusHistoryCorrelationId.ts');
const seed = read('src/module/seeders/04-content.seed.ts');
const seedIndex = read('src/module/seeders/index.ts');
const top = read('src/module/dashboard/repositories/top-products.repository.ts');
const summary = read('src/module/dashboard/repositories/dashboard-summary.repository.ts');
const ensureDb = read('scripts/ensure-db.cjs');
const pkg = JSON.parse(read('package.json'));

test('migración nueva conserva el historial y agrega correlation_id nullable', () => {
  assert.match(orderMigration, /AddOrderStatusHistoryCorrelationId1795100000000/);
  assert.match(orderMigration, /ADD COLUMN IF NOT EXISTS "correlation_id" character varying\(100\)/);
  assert.match(orderMigration, /RAISE EXCEPTION/);
  assert.doesNotMatch(orderMigration.split('public async down')[0], /\bUPDATE\b|\bDELETE\b|\bNOT NULL\b/);
});

test('la migración nueva es posterior a la migración de outbox', () => {
  assert.ok(1795100000000 > 1795000000000);
  const migrationFiles = fs.readdirSync(path.join(root, 'src/database/migrations'));
  assert.ok(migrationFiles.includes('1795100000000-AddOrderStatusHistoryCorrelationId.ts'));
  assert.ok(migrationFiles.every((file) => !file.endsWith('.spec.ts')));
});

test('el CMS inicializa tres bloques obligatorios en una transacción', () => {
  assert.match(seed, /dataSource\.transaction/);
  assert.match(seed, /\['HISTORY', 'MISSION', 'VISION'\]/);
  assert.match(seed, /content_about_us_page/);
  assert.match(seed, /content_about_us_block/);
});

test('las inserciones del CMS son idempotentes y no sobrescriben contenido', () => {
  const insertCount = (seed.match(/\bINSERT INTO\b/g) || []).length;
  const conflictCount = (seed.match(/ON CONFLICT \([^)]*\) DO NOTHING/g) || []).length;
  assert.equal(insertCount, 4);
  assert.equal(conflictCount, insertCount);
  assert.doesNotMatch(seed, /\bUPDATE\s+public\.content_|\bDELETE\s+FROM\s+public\.content_/);
});

test('documentos legales nacen solo como borradores y no publicados', () => {
  assert.match(seed, /\{ type: 'TERMS'/);
  assert.match(seed, /\{ type: 'PRIVACY'/);
  assert.match(seed, /VALUES \(\$1, \$2::jsonb, 'DRAFT', NULL, NULL\)/);
  assert.match(seed, /content_footer_config/);
});

test('la semilla CMS está conectada al flujo habitual de seed', () => {
  assert.match(seedIndex, /import \{ seedInitialContent \}/);
  assert.match(seedIndex, /await seedInitialContent\(dataSource\)/);
  assert.match(pkg.scripts['db:setup'], /pnpm seed/);
  assert.match(pkg.scripts['seed:content'], /seed-content\.ts/);
});

test('topProducts usa columnas reales en ventas y reembolsos', () => {
  assert.match(top, /oi\."orderId"/);
  assert.match(top, /oi\."productId" AS product_id/);
  assert.match(top, /refunded_items_cte AS/);
  assert.doesNotMatch(top, /oi\.order_id|oi\.product_id/);
});

test('dashboard financiero conserva el alias pero usa orderId físico', () => {
  assert.match(summary, /oi\."orderId" AS order_id/);
  assert.match(summary, /GROUP BY oi\."orderId"/);
  assert.doesNotMatch(summary, /oi\.order_id/);
});

test('migraciones vuelven a ejecutarse por separado', () => {
  assert.match(pkg.scripts['migration:run'], /--transaction each/);
});

test('ensure-db ya no escribe en schema_version heredado', () => {
  assert.doesNotMatch(ensureDb, /(?:INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE IF NOT EXISTS)\s+(?:public\.)?schema_version\b/i);
  assert.match(ensureDb, /readSchemaVersion/);
});
