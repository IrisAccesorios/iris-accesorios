'use strict';

const { Client } = require('pg');

/**
 * Prepara únicamente la base de datos y muestra el estado del versionado.
 * La tabla schema_version pertenece a las migraciones y al flujo de baseline;
 * este script NO la crea, NO inserta versiones ni modifica el historial.
 */

function getDatabaseConfig() {
  const {
    DB_HOST = 'localhost',
    DB_PORT = '5432',
    DB_USERNAME = 'postgres',
    DB_PASSWORD,
    DB_NAME,
  } = process.env;

  if (!DB_NAME || !/^[a-zA-Z0-9_]+$/.test(DB_NAME)) {
    throw new Error('DB_NAME no está definido o contiene caracteres no permitidos');
  }

  const port = Number(DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT debe ser un número entre 1 y 65535');
  }

  return {
    host: DB_HOST,
    port,
    user: DB_USERNAME,
    password: DB_PASSWORD,
    databaseName: DB_NAME,
  };
}

async function ensureDatabase(config) {
  const adminClient = new Client({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: 'postgres',
  });

  try {
    console.log('🔍 Verificando base de datos...');
    await adminClient.connect();

    const result = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [config.databaseName],
    );
    if (result.rowCount > 0) {
      console.log(`✅ Base de datos "${config.databaseName}" disponible.`);
      return false;
    }

    await adminClient.query(`CREATE DATABASE "${config.databaseName}"`);
    console.log(`✅ Base de datos "${config.databaseName}" creada.`);
    return true;
  } finally {
    await adminClient.end();
  }
}

function createDatabaseClient(config) {
  return new Client({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.databaseName,
  });
}

/**
 * Soporta bases que aún no tienen schema_version o que conservan el esquema
 * heredado. Las consultas son estrictamente de solo lectura.
 */
async function readSchemaVersion(client) {
  const exists = await client.query(
    "SELECT to_regclass('public.schema_version') AS table_name",
  );

  if (!exists.rows[0]?.table_name) {
    return { state: 'missing', current: null };
  }

  const columnsResult = await client.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'schema_version'
  `);
  const columns = new Set(columnsResult.rows.map((row) => row.column_name));
  const required = [
    'id',
    'version',
    'status',
    'checksum',
    'applied_at',
    'is_current',
    'executed_by',
    'diagnostics',
  ];
  const missing = required.filter((column) => !columns.has(column));

  if (missing.length > 0) {
    return { state: 'legacy', missingColumns: missing, current: null };
  }

  const active = await client.query(`
    SELECT id, version, status, applied_at, is_current, diagnostics
    FROM public.schema_version
    WHERE is_current = TRUE
    ORDER BY applied_at DESC, id DESC
    LIMIT 1
  `);

  if (active.rowCount > 0) {
    return { state: 'current', current: active.rows[0] };
  }

  const latest = await client.query(`
    SELECT id, version, status, applied_at, is_current, diagnostics
    FROM public.schema_version
    ORDER BY applied_at DESC, id DESC
    LIMIT 1
  `);

  return { state: 'without_current', current: latest.rows[0] || null };
}

async function getTypeOrmMigrations(client) {
  const exists = await client.query(
    "SELECT to_regclass('public.migrations') AS table_name",
  );

  if (!exists.rows[0]?.table_name) {
    return { exists: false, migrations: [] };
  }

  const result = await client.query(`
    SELECT id, timestamp, name
    FROM public.migrations
    ORDER BY timestamp ASC, id ASC
  `);
  return { exists: true, migrations: result.rows };
}

function printDatabaseStatus(config, versionState, typeOrmMigrations) {
  console.log('\n============================================');
  console.log('          DATABASE VERSION STATUS');
  console.log('============================================');
  console.log(`📦 Database: ${config.databaseName}`);

  if (versionState.state === 'missing') {
    console.log('⚠️  schema_version todavía no existe; primero ejecute las migraciones.');
  } else if (versionState.state === 'legacy') {
    console.log('⚠️  schema_version aún tiene la estructura anterior.');
    console.log(`⚠️  Columnas canónicas pendientes: ${versionState.missingColumns.join(', ')}`);
  } else {
    const version = versionState.current;
    console.log(`🏷️  Version: ${version?.version ?? 'SIN BASELINE'}`);
    console.log(`📌 Status: ${version?.status ?? 'SIN REGISTRO'}`);
    if (versionState.state === 'without_current') {
      console.log('⚠️  No existe una versión marcada con is_current = TRUE.');
    }
  }

  if (!typeOrmMigrations.exists) {
    console.log('⚠️  TypeORM todavía no ha creado su tabla migrations.');
  } else {
    console.log(`✅ Migraciones TypeORM registradas: ${typeOrmMigrations.migrations.length}`);
    for (const migration of typeOrmMigrations.migrations) {
      console.log(`   ✓ ${migration.name}`);
    }
  }

  console.log('============================================\n');
}

async function bootstrapDatabase() {
  let databaseClient;

  try {
    console.log('\n🚀 Inicializando base de datos...');
    const config = getDatabaseConfig();
    const created = await ensureDatabase(config);

    databaseClient = createDatabaseClient(config);
    await databaseClient.connect();
    console.log(`🔗 Conectado a "${config.databaseName}".`);

    const versionState = await readSchemaVersion(databaseClient);
    const typeOrmMigrations = await getTypeOrmMigrations(databaseClient);
    printDatabaseStatus(config, versionState, typeOrmMigrations);

    if (created) {
      console.log('⚠️  La base es nueva. Ejecute pnpm db:setup antes de iniciar la API.');
    }
  } catch (error) {
    console.error('❌ Error inicializando la base de datos.');
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    if (databaseClient) {
      await databaseClient.end();
    }
  }
}

if (require.main === module) {
  bootstrapDatabase();
}

module.exports = {
  getDatabaseConfig,
  readSchemaVersion,
  getTypeOrmMigrations,
  printDatabaseStatus,
  bootstrapDatabase,
};
