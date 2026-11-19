'use strict';

/**
 * Comprobación READ ONLY. Rechaza migraciones sobre esquemas históricos cuyo
 * historial todavía no ha sido conciliado y auditado con su estructura real.
 * Diseñado para conectarse antes de TypeORM migration:run.
 */
const fs = require('node:fs');
const path = require('node:path');
// Comparte la configuración de conexión .env que usa data-source.ts, incluido
// DB_SSL=true para las ramas PostgreSQL de Neon.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const manifest = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'migration-map.json'), 'utf8'),
);
// El mapa registra la conciliación histórica inicial. Desde entonces se han
// incorporado migraciones nuevas. La verificación debe seguir el mismo orden
// que TypeORM (timestamp), incluyendo esas migraciones sin alterar el mapa.
const migrationsDirectory = path.join(__dirname, '..', 'src', 'database', 'migrations');
const manifestByFilename = new Map(
  manifest.migrations.map((entry) => [entry.corrected_filename, entry.corrected_class]),
);
const expected = fs.readdirSync(migrationsDirectory)
  .filter((filename) => /^\d{13}-.*\.ts$/.test(filename))
  .map((filename) => {
    const source = fs.readFileSync(path.join(migrationsDirectory, filename), 'utf8');
    const exportedClass = source.match(/export\s+class\s+(\w+)/)?.[1];
    const timestamp = Number(filename.slice(0, 13));
    const canonicalClass = manifestByFilename.get(filename) || exportedClass;
    if (!canonicalClass || !canonicalClass.endsWith(String(timestamp))) {
      throw new Error(`Migración sin nombre TypeORM válido: ${filename}`);
    }
    if (exportedClass !== canonicalClass) {
      throw new Error(`La clase de ${filename} no coincide con el mapa de migraciones`);
    }
    return { name: canonicalClass, timestamp };
  })
  .sort((left, right) => left.timestamp - right.timestamp);

if (manifestByFilename.size > expected.length ||
    [...manifestByFilename.keys()].some((filename) =>
      !fs.existsSync(path.join(migrationsDirectory, filename)))) {
  throw new Error('El mapa contiene migraciones que faltan en el código fuente');
}

async function inspect(client) {
  const tables = (await client.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema()
    ORDER BY tablename
  `)).rows.map((r) => r.tablename);

  const hasMigrationsTable = tables.includes('migrations');
  const history = hasMigrationsTable
    ? (await client.query('SELECT name, timestamp FROM "migrations" ORDER BY id ASC')).rows
    : [];

  const enumRows = (await client.query(`
    SELECT e.enumlabel AS label
    FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = current_schema()
      AND t.typname = 'inventory_reservations_status_enum'
    ORDER BY e.enumsortorder
  `)).rows.map((r) => r.label);

  const applicationTables = tables.filter(
    (t) => !['migrations', 'typeorm_metadata', 'schema_version'].includes(t),
  );

  const historyIsCanonicalPrefix = history.every((row, i) =>
    i < expected.length && row.name === expected[i].name &&
    Number(row.timestamp) === expected[i].timestamp,
  );

  const hasCoreTables = ['districts', 'categories', 'products', 'orders', 'users']
    .every((t) => tables.includes(t));

  const fresh = history.length === 0 && applicationTables.length === 0;
  const canonicalResume = history.length > 0 && historyIsCanonicalPrefix && hasCoreTables;
  const permitted = fresh || canonicalResume;

  return {
    permitted,
    scenario: fresh ? 'FRESH_EMPTY' : canonicalResume ? 'CANONICAL_CONTINUATION' : 'UNKNOWN_OR_HISTORICAL',
    actualMigrationCount: history.length,
    expectedMigrationCount: expected.length,
    history,
    applicationTables,
    reservationStatusEnumValues: enumRows,
  };
}

async function main() {
  const mode = process.argv[2] || 'audit';
  if (mode === 'deny-revert') {
    console.error('ROLLBACK BLOQUEADO: revisar cada migración down() y aprobar una estrategia respaldada.');
    process.exitCode = 2;
    return;
  }
  if (!['audit', 'preflight'].includes(mode)) {
    console.error('Uso: node scripts/migration-safety.cjs [audit|preflight|deny-revert]');
    process.exitCode = 2;
    return;
  }
  if (!process.env.DB_NAME || !process.env.DB_USERNAME || !process.env.DB_HOST) {
    console.error('Faltan DB_NAME, DB_USERNAME o DB_HOST. Revisa .env sin compartir sus valores.');
    process.exitCode = 2;
    return;
  }

  const { Client } = require('pg');
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'true',
    connectionTimeoutMillis: 8000,
  });

  try {
    await client.connect();
    const result = await inspect(client);
    if (mode === 'audit') {
      // No incluye usuarios, valores sensibles ni credenciales.
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (!result.permitted) {
      console.error('MIGRACIONES DETENIDAS: base histórica, esquema parcial o historial no reconocido.');
      console.error('No se han modificado datos ni marcado migraciones como ejecutadas.');
      console.error('Ejecuta pnpm migration:audit sobre una copia y concilia el historial antes de continuar.');
      process.exitCode = 3;
      return;
    }
    console.log(`Preflight OK: ${result.scenario}; ${result.actualMigrationCount}/${result.expectedMigrationCount} migraciones registradas.`);
  } catch (error) {
    console.error(`Preflight no completado: ${error.code || error.message || 'error desconocido'}`);
    process.exitCode = 2;
  } finally {
    try { await client.end(); } catch { /* no-op */ }
  }
}

if (require.main === module) {
  main().catch(() => { process.exitCode = 2; });
}

module.exports = { inspect, expected };
